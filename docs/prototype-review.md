# Prototype review

A review of the earlier Clockwork prototype, made on 2026-10-23 before the
rebuild started. It covers the core Python code, its tests and examples, and
how its documentation compares with the code. The UI, the TypeScript viz and
the notebooks were out of scope.

- **Code** references point at the `legacy` branch, e.g. `clockwork/core.py:575`
  (`git show origin/legacy:clockwork/core.py`).
- **Docs** references name files in the prototype's documentation set, now in
  `docs/_incoming/`.
- Findings marked **reproduced** were confirmed by running a small probe
  against the prototype, not only by reading the code.
- The last column says where the rebuild addresses each finding: a milestone,
  an issue, or *docs* for the curation in M2.

## State of the prototype

- Tests: 176 passed, 15 failed. Fourteen failures were in
  `tests/test_core_clock.py`, which targets an older API; the fifteenth was
  `tests/test_core_signal.py`, which calls `read()` before `prepare()`.
  `tests/test_core.py` and `tests/test_core_module.py` were empty.
- No tests at all for `Orchestrator`, `Simulation`, the context's state
  checks, module hierarchy, or registered signals with latency 2 or more. The
  well-tested parts were the outer layers: trace, topology, exporters and the
  viz bridge.
- No test ran the examples.

## Core bugs

| # | Finding | Where | Reproduced | Addressed in |
| --- | --- | --- | --- | --- |
| C1 | **Registers break for mutable values, and results depend on module names.** `_advance` stores a reference to the written object, not a copy. A latency-1 reader of a list that the writer keeps changing saw `[[], [0, 1], [0, 1, 2]]` instead of `[[], [0], [0, 1]]`; with the reader's name sorting first, the result was correct. | `clockwork/core.py:383` | yes | M3 (value contract), M4 |
| C2 | **A combinational self-loop is not detected.** The orchestrator skips the producer-equals-consumer case, so a module reading its own latency-0 signal gets last cycle's value (a hidden latch), and `build()` succeeds. | `clockwork/orchestrator.py:98` | yes | M5 |
| C3 | **Module name uniqueness is checked against the short name**, because the module registers itself (line 575) before its parent is attached (line 578). A top-level `alu` blocks a child `core.alu` (false collision), and a top-level module named `core.alu` plus a child `alu` of `core` both end up as `core.alu`, one silently dropped from the topology. `add_submodule()` also renames a module after registration. Fix: forbid `.` in names and check the full name once the parent is set. | `clockwork/core.py:113`, `575`, `578` | yes | M5 |
| C4 | **An undriven latency-0 signal keeps its old value** (latch behaviour): a writer that wrote only in cycle 0 was read as `[7, 7, 7]`. The arbiter examples rely on it: `arbiter_grant` has no valid bit, and the initial grant value 0 would match a requester with ID 0. | `clockwork/core.py` (`Signal`) | yes | M3 |
| C5 | **A second write in the same cycle silently wins.** The choking-arbiter example depends on it: `RootSource` writes `valid=False` and then `valid=True` in one cycle, so making double writes an error (prototype ADR-004) breaks that example. | `clockwork/core.py:421`; `examples/choking_arbiter_demo.py` | yes | M3 |
| C6 | **Multiple clocks are accepted unchecked.** All clocks tick once per cycle in lockstep, and a module on clock `a` can write a signal on clock `b`, although the docs declare a single clock domain. | `clockwork/simulation.py:84` | yes | M3 |
| C7 | **The recorder is global** (class state), while `Simulation.recording_mode` looks per-simulation: a new simulation whose mode reads `DISABLED` still recorded events left on by an earlier one. Tests left the recorder on, so results depended on test order. | `clockwork/recorder.py:66` | yes | M6 |
| C8 | **Lifecycle gaps.** `FINAL` is unreachable because `Simulation` never calls `finalize()`; `run_cycles(-3)` silently does nothing; `create_writer_port` sets `_writer` (line 326) before calling `owner._register_writer` (line 328), so an invalid owner leaves the signal marked as driven. Reader registration has the same problem. | `clockwork/simulation.py:108`; `clockwork/core.py:326`, `328`, `338` | yes | M4, M5 |
| C9 | **`import clockwork` pulls in pandas and numpy**, because the package `__init__` imports the trace layer. pandas was only a dev dependency, numpy was undeclared, and typer (examples only) was a runtime dependency. | `clockwork/__init__.py:5` | yes | done: dependency guard in `tests/` |
| C10 | **Topology fails for classes defined in a REPL or via `exec`**: `inspect.getsourcelines` raises `TypeError`. Every edge's source location points at the `Signal` class definition, so it carries no information. | `clockwork/topology.py:68`, `69` | yes | M7 |
| C11 | **Clock-tick events are stamped after the increment**, so in per-cycle views frame N starts with the tick that ended cycle N−1. | `clockwork/core.py:205`, `206` | yes | M6 |

## Trace and export issues

| # | Finding | Where | Reproduced | Addressed in |
| --- | --- | --- | --- | --- |
| T1 | **Waveforms show what was read, not what a signal held.** VCD and WaveDrom are built from read events: a signal nobody reads disappears, and a module that returns early leaves gaps. A per-cycle snapshot of every signal is needed. | `clockwork/trace.py`, both exporters | no | M6, M7 |
| T2 | **WaveDrom drops gaps between cycles**: it counts rows, not cycles, so reads at cycles 0 and 5 became a 2-step wave. | `clockwork/export_wavedrom.py:122` | yes | M7 |
| T3 | **VCD declares every variable as a 32-bit integer**: 2⁴⁰ raises an error and booleans become 32-bit values. The `topology` argument is never used (`None` works), there is one synthetic clock per scope, and module hierarchy is not reflected in scopes. | `clockwork/export_vcd.py:168` | yes | M7, #6 |
| T4 | **Per-cycle signal views accept numbers only**: values are asserted numeric and rounded, so 2.7 becomes 3 and a string crashes, while `signal_trace()` explicitly supports any object. | `clockwork/trace.py:384`, `387` | yes | M7 |
| T5 | **`CyclesFrames` rejects numpy integers**, which pandas indexes produce. Use `operator.index`. | `clockwork/trace.py` (`CyclesFrames`) | yes | M7 |
| T6 | **The recorder builds its log message with an f-string even when debug logging is off.** Use `%s`-style arguments. | `clockwork/recorder.py:124` | no | M6 |
| T7 | **The `[export]` extra lacks pandas**, which the VCD exporter needs through `Trace`. Preferred: exporters on the standard library only. | `pyproject.toml` (new) | n/a | #2 |

## Design suggestions

| # | Suggestion | Addressed in |
| --- | --- | --- |
| D1 | A per-cycle "written" flag on each signal: enables double-write errors, undriven-wire detection and unknown values (X) in waveforms. | M3 |
| D2 | Track the module currently running, so a port can only be used by its owner. | M4 |
| D3 | Type port owners as `Module`, not `Any`; shared minimal modules in `tests/conftest.py`; an autouse fixture that resets recorder state. | M4 |
| D4 | Lint in `prepare()`: undriven and unread signals, modules without ports, a port owner on a different clock than its signal, more than one clock, duplicate full names. | M5 |
| D5 | A debug mode that shuffles execution order within a level, to expose order dependence such as C1. | M5 |
| D6 | Enforce `__slots__` on subclasses in `__init_subclass__`, or drop the claim. | M4 |
| D7 | Error messages that name the module, signal and cycle (prototype requirement NFR-2). | M4, M5 |
| D8 | Round-robin arbitration should move its pointer past the winner, not by one each cycle; otherwise fairness depends on timing and a requester can starve. | M8 |

## Examples

- Every item was delivered exactly once to each requester in the choking
  arbiter, for both policies and buffer sizes 0 to 4.
- The choking demo does not show the starvation it describes: it prints grants
  only, with no buffer or ready trace.
- `examples/basic_pipes.py` is empty.
- The pipeline demo records whatever `--verbose` says, and doesn't follow the
  top-level-class convention from the examples doc.
- Plan: examples become tested programs that return their results (M8).

## Docs versus code

To apply while curating `docs/_incoming/` into `docs/` (M2).

**Claims that were wrong:**

- The docs describe a package `clock_core/`; the package was `clockwork/`.
- Python version: the docs said 3.12+, `pyproject.toml` said `^3.11`, and a
  comment said `^3.10`. The rebuild requires 3.12 or newer.
- Glossary: the recorder is described as owned by the context (it is global);
  advancement by the orchestrator is stated as done (it is not implemented);
  `CycleFrame` is said to carry per-node state (the class is `CyclesFrames`,
  with no node state); the topology is said to hold "units" and "ports" (it
  holds modules and signals); every signal is said to register with a clock
  (latency-0 signals don't); the delta-cycle definition contradicts latency 0.
- `design-core.md`: §6.3 says the port classes are `@final` (they aren't);
  §1 says `__slots__` is enforced on user subclasses (it isn't); the §2
  snippet writes and reads during elaboration, which raises; §11 says nothing
  is re-checked per call, contradicting §4.
- `architecture-core.md` §10 says the state is checked on every observing
  operation; the getters don't check it.
- Name uniqueness is described as guaranteed by construction
  (`architecture-core.md` §4, `design-export-import.md` §2); it isn't for
  modules (C3).
- `design-export-import.md`: recording is "set per simulation" (it is global,
  C7); users attach arbitrary data "during simulation" (no API for that); both
  formats are "built from a Trace and a Topology" (WaveDrom takes no topology,
  VCD ignores it).
- ADR-001 calls gem5 module-based with `tick()`; ADR-008 says it uses an event
  queue. gem5 is event-driven.
- ADR-002's code sample uses the pre-port API.
- `roadmap.md` refers to `design-core.md` §11 for bundles (it is §12);
  `testing.md` describes a `conftest.py` that didn't exist.

**Requirements not marked as unimplemented:** FR-25 (orphan modules not
detected), NFR-2 (error messages without module, signal and cycle), NFR-4 (no
per-reader read counts), FR-13 (wired signals don't register with a clock),
NFR-5 (type safety is static only). FR-11, FR-14 and FR-27 were marked
correctly.

**Contradictions within the docs:**

- The example catalogue lists designs the model cannot express under FR-23
  (no combinational loops) and a single clock: the SR/D latch, the 6T SRAM
  cell (cross-coupled inverters), the ripple counter, master-slave flip-flops.
  They need an iterative settle mode, or must be labelled behavioural models.
- "Delta-cycle model as in SystemC/RTL": Clockwork is a cycle-based simulator
  with a static schedule; delta cycles are what ADR-008 rejects.
- "Conservative vs optimistic PDES": Clockwork is not a parallel
  discrete-event simulator.
- ADR-003 rejects a per-cycle "written" flag as too complex; ADR-004
  (accepted) requires exactly that flag (see D1).
- ADR-009's rationale is weak: with topological ordering, advancing wires
  level by level is observationally the same as reading the staged slot. Its
  real value is level-by-level stepping and undriven-wire detection.
- The single-clock non-goal versus code that accepts any number of clocks (C6).
- `run_cycle()` is listed as superseded but was a live method name.
- "Token" means both a port and the separate `_SignalToken` class.

**Missing from the docs:** that signal values must be immutable (C1); what
an undriven latency-0 signal holds (C4); the policy on a module reading its
own wire (C2); when tick events are stamped (C11); that waveforms show reads,
not state (T1); the exporters' limits (T3, T4); an API reference for
`Simulation`, `Orchestrator` and `Trace`; the split between core and optional
dependencies.
