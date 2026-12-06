# Core Architecture — Simulation Engine

This document describes the architecture **as implemented**. Changes that have
been decided but not yet built are marked *Planned* and appear at the end of the
section they affect.

## 1. Design Philosophy

- Idiomatic Python 3.12+. No C extensions, no DSLs. Code that reads like a
  textbook on hardware simulation.
- Explicit over implicit: `read` and `write`, not callbacks; no event queue, no
  sensitivity lists, no hidden control flow.
- Defensively programmed: a phase-enforced lifecycle, unforgeable tokens,
  explicit ownership of simulation state, and cross-context guards.
- Correctness and visibility over speed.

<!-- SRC: prompts.md § Project Scope & Philosophy; adr/0008-event-driven-scheduling.md; requirements-core.md § 3 -->

## 2. Component Overview

| Component | Responsibility |
| --- | --- |
| `SimContext` | Owns every simulation object — clocks, signals, modules — and holds the lifecycle state |
| `Clock` | Time source and domain identity. Holds the cycle counter and currently drives advancement |
| `Signal[T]` | Typed connection between modules, with a latency in cycles |
| `SignalWriter[T]` / `SignalReader[T]` | Single-capability ports onto a signal, owned by a module |
| `Module` | Abstract base for user components. One `process()` per cycle |
| `Orchestrator` | Builds the dependency graph, computes the execution schedule, runs a cycle |
| `Simulation` | User-facing lifecycle controller; owns a context and an orchestrator |
| `Recorder` | Structured event capture |
| `Topology` | A visualization-oriented graph extracted from a context |
| `Trace` | Tabular query layer over recorded events |

Each object is registered with its context at construction, and every
construction path checks that the context is in `ELABORATE`.

**Planned.** A registry of microarchitectural structures — FIFOs and similar
inspectable state held inside a module — is intended but not yet present.

<!-- SRC: clock_core/__init__.py; clock_core/core.py; clock_core/orchestrator.py; clock_core/simulation.py; clock_core/recorder.py; clock_core/topology.py; clock_core/trace.py; worklog.md § 4 (A5.2) -->

## 3. Lifecycle

A context moves one way through three states:

```text
ELABORATE ──prepare()──> SIMULATE ──finalize()──> FINAL
```

| State | What is permitted |
| --- | --- |
| `ELABORATE` | Construction: clocks, signals and modules may be created and wired |
| `SIMULATE` | Execution: `run_cycle()` and `run_cycles()` are the only permitted mutation |
| `FINAL` | Read-only access to traces and metrics; no further simulation |

The state is not advisory. Construction, port creation, hierarchy changes, reads
and writes each assert the state they require and raise `RuntimeError` naming
the current state. Construction outside `ELABORATE` fails; reads and writes
outside `SIMULATE` fail.

`Simulation.prepare()` validates that at least one module exists, constructs the
orchestrator, builds the schedule, and only then transitions the context.

<!-- SRC: clock_core/core.py § SimState, § SimContext; clock_core/simulation.py § prepare; prompts.md § Project Scope & Philosophy -->

## 4. Ownership and Registration

`SimContext` holds three sets — clocks, signals, modules. Registration is
explicit, idempotent, and enforces unique names within each category. Read
access is through properties that return sequences sorted by name, so iteration
order is deterministic.

Cross-context mixing is rejected at construction: a signal must share its
clock's context, a module must share its clock's context, and a child module
must share its parent's.

The context is passed explicitly at every construction site rather than being
derived from the clock, so that call sites are self-documenting; the cross-check
catches mismatches.

**Planned.** `Recorder` is global class-level state rather than a
per-context object, and a comment in the source proposes making it
per-simulation when concurrent simulations are supported.

<!-- SRC: clock_core/core.py § SimContext, § Signal.__init__, § Module.__init__; clock_core/recorder.py; clock_core/simulation.py -->

## 5. Timing Model

Latency is a construction parameter, fixed for the life of the signal.

### 5.1 Registered signals — latency ≥ 1

Implemented as a `deque` of length `latency`, plus a staged value. A write
stages; advancement appends the staged value to the buffer; a read returns the
oldest entry. Read and write order within a cycle is therefore irrelevant, and
the value crosses `latency` cycle boundaries before a reader sees it.

### 5.2 Wired signals — latency 0

A read returns the **staged value directly** — the value written this cycle, not
a buffered one. There is no delay and no staging boundary, which is what makes
execution order load-bearing: the writer must run before the reader within the
cycle, and the orchestrator's topological order guarantees it.

Wired signals are not advanced during simulation. They are given no advancer at
construction, and their value is read straight from the staging slot. This is a
known interim mechanism; see § 6.3.

### 5.3 Consequence

Module code is written without regard to latency. A multi-cycle path can be
collapsed to a single cycle by changing a signal's latency from 1 to 0, with no
change to any module.

<!-- SRC: clock_core/core.py § Signal; requirements-core.md § 2.1; wooozard/sim_infra/README.md § 5 -->

## 6. Execution Model

### 6.1 Schedule construction

`Orchestrator.build()` runs once, during `ELABORATE`, and may only be called
once. It:

1. Takes the flat module list from the context, sorted by hierarchical name for
   determinism.
2. Maps each signal to its writing module.
3. Builds a dependency graph in which an edge `A → B` means B reads a
   **latency-0** signal written by A. Registered signals contribute no edges,
   since their values are latched from a previous cycle and safe to read at any
   time.
4. Runs Kahn's algorithm, recording the modules of each level as it goes.
5. Reports any module left with a non-zero in-degree as a combinational loop,
   raising `OrchestrationError` naming every module involved.

The result is a tuple of levels. Modules within a level have no combinational
dependency on one another.

Module hierarchy plays no part in this. Nesting is for naming and organisation;
the schedule comes from signal connectivity over the flat list.

### 6.2 Running a cycle

`Simulation.run_cycle()` performs two phases:

1. **Combinational phase** — `Orchestrator.run_cycle()` walks the levels in
   order and calls `process()` on each module, recording a `module_process`
   event per call.
2. **Clock phase** — every clock in the context ticks. A tick walks that clock's
   advancers, advancing each registered signal, then increments the cycle
   counter and records a `clock_tick` event.

`run_cycles(n)` repeats this. Both require the context to be in `SIMULATE`.

### 6.3 Planned — advancement moves to the orchestrator

Two related changes are decided but not yet implemented.

**Per-level advancement of wired signals.** After each level executes, the
latency-0 signals driven by that level are advanced, before the next level runs.
This gives wired signals the same staged-then-advanced treatment as registered
ones, and removes the interim mechanism in § 5.2 whereby a wired read returns
the staged value directly.

**The orchestrator owns all advancement.** Today `Clock.tick()` advances
registered signals while the orchestrator would advance wired ones — the same
concern split across two actors. The orchestrator takes both, and the clock is
reduced to a time source and domain identity. See ADR-009.

The resulting cycle: for each level, execute the modules, then advance the
latency-0 signals driven by that level; after all levels, advance the
registered signals; then increment the cycle counter.

**Finer-grained control.** The orchestrator runs only within `SIMULATE` and
offers the user a spectrum of granularity: `run_cycles(n)`, run until a
condition holds, `run_cycle()`, and — planned — run a single topological level.
Level-at-a-time stepping is what `requirements-viz.md` I2 calls a simulation
tick.

<!-- SRC: clock_core/orchestrator.py; clock_core/simulation.py; clock_core/core.py § Clock.tick; adr/0009-orchestrator-owns-advancement.md; worklog.md § 5.11, § 6 (C1x) -->

## 7. Access Control

Access to internal operations is granted by possession of an object, never by
convention. Three tokens exist.

| Token | Grants | Held by |
| --- | --- | --- |
| `_Advancer` | Permission to advance one signal | `Clock`, one per registered signal |
| `_SignalToken` | Permission to construct a port | Passed by `Signal.create_*_port()` at the moment of construction |
| `SignalWriter` / `SignalReader` | Write or read access to a signal | The owning module |

A signal creates its own `_Advancer` and hands it to its clock, which accepts it
only during `ELABORATE` and only if it names that clock. The clock's list of
advancers is therefore its allow-list: it can advance exactly the signals that
gave it a token. Wired signals create no advancer.

`SignalWriter` and `SignalReader` raise if constructed without a `_SignalToken`,
so ports can only originate from `Signal.create_writer_port()` and
`create_reader_port()`. A signal accepts one writer port and rejects a second;
it rejects a duplicate reader from the same owner.

Ports are single-capability by construction: a writer exposes `write()` and a
reader exposes `read()`. Neither exposes the other, so a module holding a reader
cannot write.

**Three layers, not four.** The predecessor design specified a fourth
protection: a descriptor comparing the caller's source file against the defining
file, so that calling a signal's internal advance method from outside the module
would raise. That was never implemented. What guards those methods instead is
the lifecycle check — they require `SIMULATE` — together with the advancer
allow-list above. See `design-core.md` § 6.4.

<!-- SRC: clock_core/core.py § _Advancer, § _SignalToken, § SignalWriter, § SignalReader -->

## 8. Modules

A module is constructed with a name, a clock, a context and an optional parent.
Every module therefore belongs to a clock domain.

Subclasses must declare `__slots__` — the base class uses them throughout, and
omitting them in a subclass silently reintroduces a `__dict__` — and must
implement `process()`.

A module tracks the ports it owns, which is what lets the orchestrator ask it
for the signals it drives and reads. `name` returns the full hierarchical path,
composed from the parent chain.

**Planned.** Ports are typed against `Any` rather than `Module`, which currently
blocks two checks noted in the source: that a port owner shares the signal's
clock, and — as a consequence — that all modules reading or writing a wired
signal share its clock domain.

<!-- SRC: clock_core/core.py § Module; requirements-core.md § 2.3 -->

## 9. Observability

Recording is structured rather than textual. A `Record` carries an id, an event
source, an event type, a cycle and a payload dictionary. Four event types are
emitted by the core: `signal_write`, `signal_read`, `module_process` and
`clock_tick`.

The recorder has three modes — disabled, record only, record and log — and is a
no-op when disabled, which is what allows recording calls to sit on the hot path
of every read and write.

Two layers sit above the raw event list:

- **`Topology`** — a graph extracted from a context for visualization. Modules
  become nodes and signals become edges, with precomputed adjacency indices, and
  every node and edge carries a `SourceRef` giving the file and line of its
  class definition.

  This is **not** the orchestrator's dependency graph of § 6.1. The two are
  built over the same modules for different purposes and differ in their edge
  sets: the dependency graph has edges for latency-0 signals only, since
  registered signals impose no within-cycle ordering, while `Topology` carries
  every signal, or a display would lose most of its wires. The dependency graph
  is consumed at build time and retains nothing; `Topology` retains its nodes,
  edges and object references.
- **`Trace`** — a query layer over recorded events, exposing them as tables and
  as cycle-indexed frames.

Export formats are VCD and WaveDrom.

<!-- SRC: clock_core/recorder.py; clock_core/topology.py; clock_core/trace.py; clock_core/export_vcd.py; clock_core/export_wavedrom.py -->

## 10. Validation

| Check | When |
| --- | --- |
| Unique names within each category | At registration |
| Context consistency — signal/clock, module/clock, child/parent | At construction |
| Lifecycle state, on every mutating and observing operation | Throughout |
| One writer port per signal; no duplicate reader per owner | At port creation |
| Combinational loops | At `build()`, before simulation |
| At least one module exists | At `prepare()` |

**Planned.** Detection of orphaned modules; a clock-domain check on port owners;
and lint over the context's collections — the source names dangling signals as
an example, and notes that objects created without being stored are garbage
collected, causing silent failures.

<!-- SRC: clock_core/core.py; clock_core/orchestrator.py § build; clock_core/simulation.py § prepare; requirements-core.md § 2.6 -->

## 11. Clock Domains

A clock is a named time source holding a cycle counter. Every signal and every
module names one at construction. In practice a model uses a single clock;
`Simulation.run_cycle()` ticks every clock in the context, once per cycle.

**Planned.** Multiple clock domains, with each clock defined relative to a root
system clock and derived clocks specifying a period and a phase offset in
system-clock ticks. Clock domain crossing is never implicit and must be handled
by explicit, specialized structures. The API is undecided.

<!-- SRC: clock_core/core.py § Clock; clock_core/simulation.py § run_cycle; steps.md Step 2; requirements-core.md § 5.3 -->
