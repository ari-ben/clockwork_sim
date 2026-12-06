# Clockwork

## 1. Overview

Clockwork is a library and tool for describing hardware concepts and
microarchitecture in pure Python — an algorithm, a core, or anything in between
— in a form that is readable, maintainable, and easy to explore interactively.
Simulating a described model, and logging and tracing that simulation, are part
of Clockwork rather than the whole of it.

A description is built from modules (processing units), signals (directed
connections with configurable latency), and clocks. Simulations proceed cycle by
cycle, with an orchestrator executing modules in topological order. The kernel
is a coherent trio of `Clock`, `Signal` and `Module`, scheduled as a two-phase
"combinational then clock" cycle that mirrors the delta-cycle model used by
SystemC and RTL simulators.

<!-- SRC: worklog.md § 5.8; viz_reqs.md § Context; kimi_through_gemini.md § 1 Current Architecture & Evaluation -->

## 2. Goals

- **Readable first.** Idiomatic Python 3.12+, no C extensions, no DSLs. Code
  that reads like a textbook on hardware simulation.
- **Learn by seeing and playing.** A student or an engineer meeting a new
  concept or microarchitecture — a bitonic sorting network, the register
  renamer in an out-of-order core — can see it visually and experiment with it.
- **Visualization-native.** Graph views, waveform traces and structural views
  are first-class features, not afterthoughts.
- **REPL and notebook friendly.** Built for interactive exploration.
- **Separation of timing and logic.** A module's `process()` is written without
  regard to signal latency; changing a latency does not change module code.
- **Defensively programmed.** Phase-enforced lifecycle, unforgeable port
  tokens, explicit ownership of simulation state, cross-context guards, strict
  state transitions.
- **Explicit APIs.** `read` and `write`, not callbacks. Error messages name the
  offending module, signal and cycle.
- **Correctness over speed.** Logging and inspection overhead is acceptable.

<!-- SRC: prompts.md § Project Scope & Philosophy; kimi_through_gemini.md § Project Technical Summary, § 2; wooozard/sim_infra/requirements.md NFR-1, NFR-2, NFR-7; worklog.md § 5.8 -->

## 3. Non-Goals

- **Not a production simulator.** Clockwork does not compete with SystemC or
  Verilator.
- **Not high performance.** Model and simulation performance is a low-priority
  concern.
- **No implicit clock domain crossing.** A single clock domain for now;
  multi-clock support and CDC are deferred, handled only by explicit,
  specialized structures, and the architecture does not preclude them.
- **No premature abstraction.** Higher-level constructs such as signal bundles
  are derived from patterns observed across real examples, not designed up
  front.

<!-- SRC: prompts.md § Project Scope & Philosophy; kimi_through_gemini.md § 2 Development Philosophy & Constraints; worklog.md § 4 (A7), § 5.8 -->

## 4. Core Concepts

- **SimContext** — owns all simulation state: clocks, signals and modules.
  Registration is phase-enforced.
- **Module** — a unit of behaviour, with a single `process()` method called once
  per cycle. Modules nest for naming and organisation.
- **Signal** — a typed, latency-parameterized directed connection. One writer,
  many readers. Latency 0 is combinational; latency ≥ 1 is flopped.
- **Clock** — time source and domain identity.
- **Orchestrator** — derives execution order from signal connectivity by
  topological sort, and runs each cycle.
- **Simulation** — the user-facing lifecycle manager.
- **Recorder** — event capture for tracing and visualization.

<!-- SRC: prompts.md § Architecture Summary; worklog.md § 4 (B1, B2) -->

## 5. Visualization

Visualization is the primary interactive exploration and debugging tool for a
Clockwork model, suitable for both learning and development. It shows modules,
their nesting, signals, latency and data flow, and animates values as the model
advances cycle by cycle.

Jupyter is the primary target. A standalone web application is planned.

<!-- SRC: viz_reqs.md § Context, § Target Environments -->

## 6. Project Structure

TODO

## 7. Quick Start

TODO

## 8. Documentation Map

| Document | Contents |
| --- | --- |
| `requirements-core.md` | Requirements for the simulation engine |
| `requirements-viz.md` | Requirements for the visualization |
| `architecture-core.md` | Engine components, execution and timing model |
| `architecture-viz.md` | Visualization stack, bridge and deployment targets |
| `design-core.md` | Detailed design of the Python core |
| `design-export-import.md` | Recording, geometry export, and requests back |
| `design-layout.md` | Geometry, layout modes, placement and routing |
| `adr/` | Architecture decision records |
| `examples.md` | Example catalogue |
| `roadmap.md` | Planned work and deferred issues |
| `dev-setup.md` | Development environment setup |
| `testing.md` | Test strategy and tooling |

<!-- SRC: worklog.md § 3 -->

## 9. License and Compliance

Clockwork is intended to be fully open, free of problematic dependencies, and to
follow basic Chinese regulatory guidelines.

<!-- SRC: worklog.md § 4 (C5 discussion, 2026-07-29) -->
