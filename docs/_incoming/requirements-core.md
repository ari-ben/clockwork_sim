# Core Requirements — Simulation Engine

Requirement identifiers are stable. Where a requirement's content has changed,
the identifier is kept and the change is noted in place, so that external
references remain valid.

## 1. Definitions

- **Signal** — a typed, latency-configurable communication object. Carries a
  value only.
- **Clock** — time source and domain identity.
- **Module** — a user class with a single `process()` entry point, called once
  every cycle.
- **Port** — a type-safe view onto a signal: `SignalWriter` (write-only) or
  `SignalReader` (read-only).
- **SimContext** — owner of all simulation state: clocks, signals and modules.
- **Orchestrator** — determines module execution order, and runs each cycle.
  Advancement moves to it under FR-14; today the clock performs it.

<!-- SRC: wooozard/sim_infra/requirements.md § 2 Glossary; prompts.md § Architecture Summary; worklog.md § 4 (A4, B1, B2) -->

## 2. Functional Requirements

### 2.1 Timing and Cycle Semantics

Time advances in discrete, synchronous cycles within a single global clock
domain.

| Latency | Behaviour | Use case |
| --- | --- | --- |
| 0 | Combinational, zero delay | Wires, combinational paths |
| ≥ 1 | Shift register with N stages | Pipelines, registers |

**FR-1** A single `Signal[T]` class SHALL support any latency ≥ 0.
**FR-2** For latency ≥ 1, write-to-read timing SHALL obey delta-cycle semantics
via a staging buffer.
**FR-2a** For latency 0, a read SHALL return the value written in the same
cycle. There is no staging boundary, which is why execution order is
significant — see FR-4.
**FR-3** For latency ≥ 1, the order of `read()` and `write()` within a cycle
SHALL be irrelevant.
**FR-4** For latency 0, topological ordering SHALL enforce writer-before-reader.

All wiring — writer, readers and latency — SHALL be declared before simulation
starts. No dynamic modification is permitted.

*Informative:* because latency is a construction parameter and module code is
independent of it, a multi-cycle path can be collapsed to a single cycle by
changing a latency from 1 to 0 without altering any module.

<!-- SRC: wooozard/sim_infra/requirements.md § 3.1, § 7.2; wooozard/sim_infra/README.md § 1 (Core Timing & Structural Model), § 5 (Pipeline collapse) -->

### 2.2 Signals

#### 2.2.1 Value Retention

**FR-5** If no `write()` occurs in a cycle, the signal SHALL retain its last
value, as a flip-flop does.
**FR-6** An initial value SHALL be visible before any `write()` call.

A signal provides no protection against data being overwritten before it is
read. A reader may miss a value entirely. Optional guards against this are
future work — see § 5.1.

<!-- SRC: wooozard/sim_infra/requirements.md § 3.2; worklog.md § 5.9 -->

#### 2.2.2 Writer and Reader Discipline

**FR-7** Each signal SHALL have exactly one writer, registered at port creation.
**FR-8** Multiple readers SHALL be supported (fan-out).
**FR-9** `SignalWriter` SHALL expose only `write(value: T) -> None`.
**FR-10** `SignalReader` SHALL expose only `read() -> T`.
**FR-11** Multiple `write()` calls in the same cycle SHALL raise
`MultipleWriteError`.
*Not implemented.* A second write currently overwrites the staged value
silently. What is enforced today is one writer **port** per signal: a second
call to `create_writer_port` on the same signal raises.
**FR-12** Readers MAY call `read()` zero or more times per cycle; access count
MAY be logged.

<!-- SRC: wooozard/sim_infra/requirements.md § 3.3 -->

#### 2.2.3 Data and Control

**FR-16** Data and control (valid, ready) SHALL be separate `Signal` instances.
**FR-17** A data signal SHALL NOT carry a built-in validity flag.

<!-- SRC: wooozard/sim_infra/requirements.md § 3.5; worklog.md § 4 (A4) -->

### 2.3 Modules

**FR-18** Each module SHALL expose a single `process()` method, called once per
cycle. *(Changed: previously `compute()`.)*
**FR-19** Modules MAY hold arbitrary internal state — registers, arrays and so
on.
**FR-20** All modules SHALL be registered in a flat list with the orchestrator
before simulation.

Modules MAY nest for naming and organisation. Nesting does not affect execution
order, which is derived from signal connectivity alone.

<!-- SRC: wooozard/sim_infra/requirements.md § 4; worklog.md § 4 (B1) -->

### 2.4 Clock and Cycle Management

**FR-13** Signals SHALL register with exactly one `Clock` instance at
construction.
**FR-14** The orchestrator SHALL advance all registered signals atomically.
*(Changed: advancement was previously driven by `clock.tick()`.)*
*Not yet implemented.* `Clock.tick()` advances registered signals today, walking
the advancer list its signals registered with it. See ADR-009.
**FR-15** Modules SHALL NOT trigger advancement; only the orchestrator does.

<!-- SRC: wooozard/sim_infra/requirements.md § 3.4; worklog.md § 4 (B2) -->

### 2.5 Orchestration and Execution Order

**FR-21** A dependency graph SHALL be built once at initialization, with
instantiated modules as nodes and latency-0 signals as edges, directed from
writer to reader.
**FR-22** A topological sort SHALL determine execution order.
**FR-23** Combinational loops SHALL raise an error at initialization time.
**FR-24** Modules with no latency-0 edges MAY appear anywhere in the order.

A structure that appears to be a combinational loop at module level need not be
a real loop once module-internal state is taken into account. The topological
sort runs over the flat module list and detects only real loops.

<!-- SRC: wooozard/sim_infra/requirements.md § 5.1, § 5.2, § 7.3; wooozard/sim_infra/README.md § 3 (Combinational paths, Apparent loops, Flopped propagation) -->

### 2.6 Validation

Before simulation starts:

**FR-23** (above) Combinational loops SHALL be detected.
**FR-25** Orphaned modules — those with no inputs and no outputs — SHALL be
detected.
**FR-27** Every signal SHALL be connected to the correct clock, and all modules
reading or writing a **wired** signal SHALL share that signal's clock domain.
*Not yet implemented:* a port's owner is typed loosely, which blocks the check.

<!-- SRC: wooozard/sim_infra/README.md § 4 (Static validation) -->

### 2.7 Observability and Traceability

**FR-26** Cycle-accurate logging of data flow SHALL be supported for debugging.
Logging SHALL be a recording mode rather than a separate facility, so that a log
line and a trace entry describe the same event.
**FR-28** The library SHALL emit through the standard logging module under a
named logger hierarchy, attaching no handler of its own, so that a host
application controls output by ordinary logging configuration.

<!-- SRC: wooozard/sim_infra/README.md § 4 (Traceability) -->

## 3. Non-Functional Requirements

### 3.1 Clarity and Readability

**NFR-1** APIs SHALL be explicit — `read` and `write`, not callbacks.
**NFR-2** Error messages SHALL name the offending module, signal and cycle.

### 3.2 Debugging and Visibility

**NFR-3** Writer and reader identities SHALL be trackable.
**NFR-4** Logging of write attempts and per-reader read counts SHALL be
available as an option.

### 3.3 Safety

**NFR-5** Type-safe writer and reader views SHALL prevent misuse.
**NFR-6** Combinational loops SHALL be detected before simulation starts.

### 3.4 Performance

**NFR-7** Correctness takes priority over speed. Logging overhead is
acceptable.

<!-- SRC: wooozard/sim_infra/requirements.md § 6 -->

## 4. Implementation Constraints

### 4.1 Language and Dependencies

- Pure Python. No required external binaries, no C extensions, no DSLs.
- **Minimal dependencies.** The simulation core — context, clock, signal,
  module, orchestrator, recorder — depends on the standard library only.
  Third-party packages appear solely in the analysis and export layers:
  `pandas` for the tabular trace views, plus `numpy` and `pyvcd` for VCD
  export. Graph analysis is implemented directly rather than taken from a
  library.

### 4.2 Deployment and Compliance

- On-prem friendly: no external network calls, no telemetry, no SaaS
  dependencies.
- License: OSI-approved.
- Core content neutral.
- Suitable for adoption in China, including support for domestic infrastructure
  such as a Gitee mirror and PyPI alternatives.

<!-- SRC: wooozard/sim_infra/README.md § 6 -->

## 5. Deferred and Out of Scope

### 5.1 Optional guards on signals

A signal currently has no protection against misuse of its value. Optional
guards are planned. Their exact form depends on the role a given signal plays
and is to be designed carefully later. Candidates include:

- log, warn or error when data that was not consumed is overwritten;
- prevention of the write;
- other behaviours, according to the role of the signal.

### 5.2 Signal bundles and abstraction

Bundling of signals is planned, providing abstraction in three respects:

1. **Composition** — bundle signals together into a logical, hardware-like
   interface, with each signal annotated as *forward* or *backward*.
2. **Port generation** — use the bundle to produce the in and out ports for each
   side, derived from the direction annotations.
3. **Guarded logical constraints** — enforce interface-level rules such as "data
   must not be overwritten" or "data must be rewritten every cycle", according
   to the role of the interface represented.
4. **A suggested grouping for visualization** — an interface definition states
   which signals belong together, which is exactly the grouping the
   visualization requires for bundled display. Emitting it from the interface
   is better than inferring it from the graph.

The need is already visible in the examples, where interfaces are hand-rolled as
tuples of related signals passed as a unit, without direction tags or generated
ports.

### 5.3 Other extensions

- Multiple clock domains. Clock domain crossing is never implicit and must be
  handled by explicit, specialized structures.
- Configurable rewrite behaviour, such as last-write-wins.
- Optional read-discipline enforcement, such as at-most-once.

### 5.4 Open

- **Microarchitectural structures.** Inspectable state held inside modules is a
  core concept, and a registry for it is required. Deferred; not yet designed.
  It has two shapes, which need different treatment:

  - **Proper data structures** — a reorder buffer, a reservation station, a
    load/store queue, a FIFO. Rendered by a generic table element.
  - **Loose module state** — a key-value or dictionary-like holder, so that a
    module's state can be held and displayed alongside its structures.

<!-- SRC: wooozard/sim_infra/requirements.md § 8; wooozard/sim_infra/README.md § 8; kimi_through_gemini.md § 2; worklog.md § 5.9, § 6 (A5.1) -->

## 6. Traceability

TODO — populated once the decision records exist.

| Requirement | ADR | Design |
| --- | --- | --- |
