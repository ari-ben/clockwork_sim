# Roadmap

Planned work, known issues and parked ideas, grouped by area.

**This document ages fastest.** It is a snapshot of a moving target, and status
claims here are only as fresh as the last review.

**Scope of status claims.** Where an item is marked done, the evidence is the
`clock_core/` snapshot. Everything outside that module — the TypeScript
renderer, notebooks, tests, examples — is reported as the notes describe it, and
should be re-verified against the working tree.

## 1. Status

Confirmed present in `clock_core/`:

| Area | State |
| --- | --- |
| `SimContext`, lifecycle enforcement, registration | Built |
| `Clock`, `Signal`, ports, the three tokens | Built |
| `Module` base, hierarchy, port tracking | Built |
| `Orchestrator` — dependency graph, Kahn levels, loop detection | Built |
| `Simulation` — lifecycle, `run_cycle`, `run_cycles` | Built |
| `Recorder` — four event types, three modes | Built |
| `Topology` extraction, `SourceRef` | Built |
| `Trace` — DataFrame views, cycle frames, custom views | Built |
| VCD and WaveDrom export | Built |
| `viz_bridge` — topology serialization, id resolution | Built |

Reported by the notes, not verifiable here: the TypeScript renderer with the
neutral geometry type, the ELK adapter and MSAGL routing; the example set; the
test suites.

<!-- SRC: clock_core/ -->

## 2. Core Engine

### 2.1 Hardening

- Make `prepare()` and `finalize()` private, with an access waiver for
  `Simulation`.
- Add an `_active_module` slot to `SimContext`, and have the orchestrator set it
  around each `process()` call, so that `Signal._write()` and `_read()` can
  assert the caller is the module currently executing.
- Type port owners as `Module` rather than `Any`, and use `Module` throughout
  including for the top level of a model, which is currently a plain class.
  Tests are accommodated by shared fixtures supplying the modules they need,
  rather than by leaving the type open. Resolves STRUCT-3.
- Enforce that a port owner shares the signal's clock, and that all modules
  reading or writing a wired signal share its clock domain.
- Detect orphaned modules — no inputs and no outputs.
- Lint the context's collections; dangling signals are the motivating case.
  Objects created without being stored are garbage collected, which fails
  silently.
- Audit `assert` against `raise`: asserts are for internal invariants only, and
  any user-facing violation must raise.
- Verify that every module in `Orchestrator.build()` belongs to the context.
  Resolves DEF-3.

### 2.2 Advancement

- Advance the latency-0 signals driven by each topological level, after that
  level executes and before the next runs. Removes the interim path where a
  wired read returns the staged value directly, and resolves BUG-3's underlying
  awkwardness.
- Move advancement of registered signals from `Clock` to `Orchestrator`, leaving
  the clock as a time source and domain identity. See ADR-009.
- Add level-at-a-time stepping, alongside `run_cycle()` and `run_cycles(n)`.
  This is what the visualization requirements call a simulation tick.
- Expose which signals each level drives — `signals_driven_by_level()` or
  similar — so that a caller can show "level 0 runs A, which drives A_to_B".
  The logic belongs in the orchestrator rather than in caller code, and it is
  gated on the advancement work above.
- Implement the multiple-write error required by ADR-004 — currently a second
  write in one cycle overwrites silently.

### 2.3 Parallel and multi-threaded runs

Replace the remaining class-level globals with state injected through the
context, so that independent simulations can run in parallel without sharing
anything. The per-simulation recorder of § 4 is the first step rather than the
whole of it; the target is that two runs in one process are fully isolated.

### 2.4 Clock domains

Multiple domains, each clock defined relative to a root system clock, with
derived clocks specifying a period and a phase offset in system-clock ticks.
Clock domain crossing is never implicit and must go through explicit,
specialized structures. The API is undecided.

### 2.5 Signal bundles

Composition of signals into a logical interface with `FORWARD` and `BACKWARD`
direction tags; sender and receiver port sets derived from those tags; guarded
logical constraints on the interface; and a semantic taxonomy of Stream,
Bundle, Transaction, Array and Message. See `design-core.md` § 11.

### 2.6 Structure registry

A registry of inspectable state held inside modules. Needed, not yet designed.
Two shapes: **proper data structures** — FIFOs, reorder buffers, reservation
stations — rendered by a generic table element; and a **key-value holder** for
loose module state, so that a module's state is visible alongside its
structures. The second has no component behind it yet.

<!-- SRC: steps.md § Deferred Issues, Step 1, Step 2, Step 3, Step 4, Step 11; clock_core/; worklog.md § 4 (A5.2) -->

## 3. Visualization

### 3.1 Layout and routing

- Decide whether automatic placement is needed at all. A solver earns its place
  only for arbitrary topology dumps with no authored arrangement, or for
  constraint-style hints. cola.js is the candidate if one is needed.
- Routing: keep MSAGL or build. The classic channel router is roughly 200 lines
  of textbook material. See `design-layout.md` § 5.7.
- Virtual-lane routing for arbitrary graphs. Rail interleaving works only when
  each rail carries one edge per gutter, which holds for sorting networks;
  fan-out, skip-level and intra-stage edges need virtual lanes. Build it when a
  non-sorting-network example forces it.
- Performance at real scale is unmeasured. The current example is small; a
  synthetic probe at 4× and 8× the size has not been run.

### 3.2 Rendering

- Orthogonal edge routing for hardware-style diagrams.
- Ports for proper edge anchoring on node outlines.
- Compound nodes for module hierarchy.
- Bus-width edge styling, derived from signal metadata.
- Pipe-style hollow edges with data flowing through them.
- Layout-driven label positions rather than manual midpoints.
- Autosize the canvas to the layout.

### 3.3 Entity model

The typed entity model and typed identifiers — Unit, Signal, Port and their
references. See `design-layout.md` § 7.2.

### 3.4 Views

- Waveform view: element on the Y axis, cycle on the X axis, value changes as
  transitions. Trace-driven.
- Structural view: module state and data items as they flow, with timing
  expressions and driver/load annotations.
- Track-based rendering mode, for diagrams that are not node-and-port graphs.
  See `requirements-viz.md` S12.
- A self-contained interactive HTML report, with the renderer embedded and no
  server.

### 3.5 ELK

ELK is retained for automatic and interactive placement. Removal is deferred —
pending a better algorithm, not pending a single example being ported. Two
consequences carried until then: the ELK contract tests, whose fate as
historical signposts is undecided, and fractional port rails, which are
cosmetic.

<!-- SRC: steps.md Step 10; viz_steps.md G4, G5, § Parked; design-layout.md; worklog.md § 4 (A1), § 6 (A1.3) -->

## 4. Export and Import

- **Record node state.** The four event types are signal and control events
  only; nothing carries module-internal state. Several visualization
  requirements depend on it. This is the largest gap between the two sides.
- **GDL** — the language, its JSON Schema, and the tooling that validates it.
- **Node-state schema** and the render-intent annotation layer.
- **Viz constraints** — the form in which a user expresses authored placement,
  grouping and ordering is undecided.
- **Back-annotation** — layout edits travelling back from the renderer as GDL
  transforms.
- **Per-simulation recorder**, replacing the class-level state. Resolves
  STRUCT-1.
- **Source references on records** — the element that produced an event, and
  optionally file and line, for click-to-source. Element references always on,
  stack capture opt-in.
- **`print_cycle_timeline`** — the one notebook utility not yet extracted. It
  lives in `pipe_latency_exploration.ipynb`, built on `records_by_cycle()`,
  formatting each cycle's events by type.
- **A reads view on `Trace`** — the cycle × (signal, reader) pivot currently
  built inline in a notebook, showing what each module saw on each cycle. A
  fifth view alongside `writes`, `reads`, `processes` and `ticks`.
- **Binary payload encoding**, if trace size becomes a problem.

<!-- SRC: design-export-import.md; steps.md Step X, § Deferred Issues; worklog.md § 6 (C2x) -->

## 5. Examples

The catalogue is in `examples.md`. Larger threads from it:

- **Pipeline backpressure modes** — drainage, where the blocking stage blocks
  pipe entry and existing data drains; stall-back, propagating the stall
  upstream stage by stage; and freeze, a combinational pause broadcast to all
  stages.
- **Dataflow graphs** — pure combinational compute, and mixed timing combining
  combinational, registered and backpressured paths in one graph.
- **A notebook pipeline demo** — an integration test in human-readable form, and
  the iteration environment for the view work.

<!-- SRC: steps.md Step 7, Step 8, Step 12; examples.md -->

## 6. Test Coverage

Coverage is currently inverted: the periphery is well tested and the kernel is
not.

| Well covered | Barely or not covered |
| --- | --- |
| `trace`, `topology`, `viz_bridge`, both exporters | `Signal` — one test, latency 0 only |
| | `Module` — none |
| | `Orchestrator` — none |
| | `SimContext` lifecycle guards — none |
| | Core integration — none |

Specific gaps: latency ≥ 1 shift-buffer behaviour, value retention, token
enforcement on port construction, single-writer and duplicate-reader rejection,
topological sort and loop detection.

One test file targets a superseded `Clock` API — a global registry with per-object
and global sealing, replaced by `SimContext`. It needs rewriting against the
current design, not repairing.

<!-- SRC: ref-core-test/; worklog.md § 6 (V3.1, V3.2) -->

## 7. Tooling

- **Ruff automation.** Currently all automatic actions are off. Decide whether
  to enable format-on-save — safe, since it touches only whitespace, line length
  and trailing commas — and whether to enable fix-all and organize-imports on
  save, which can change semantics. Add a `[tool.ruff]` section for line length,
  rule selection and per-file ignores; defaults are in use today. Suggested
  starting point: format-on-save yes, the other two no.
- **Coverage measurement**, across both languages, with the target percentage
  decided against real data.
- **Mutation testing**, once coverage is high.
- **CI**: type checking, tests with coverage, and linting.
- **Notebook HMR** — `@anywidget/vite` needs a TypeScript compilation step on
  the JS/TS/CSS side, or a widget configuration pointing at the dev server. The
  preferred notebook loop once it works.

### 7.1 Project infrastructure

A later phase will redo the project with proper Git and CI/CD. At that point the
options — GitLab, Codeberg, Gitee — should be evaluated together with their
CI/CD pipelines and how coherently they fit the project, alongside the option of
running locally.

Within that phase:

- **A local Git server** for private code review and CI/CD.
- **Local ticketing** and a refined commit process.
- **Privacy-first backup** to a private server.

<!-- SRC: steps.md § Tooling; testing.md; dev-setup.md § 6.2; kimi_through_gemini.md § 3, § 4 -->

## 8. Known Issues

| Id | Issue | State |
| --- | --- | --- |
| BUG-3 | A latency-0 signal creates `deque([], maxlen=0)`, dead weight that silently discards anything appended | Resolved. The current design uses a staging slot with an empty buffer for wired signals, and `_read()` bypasses the buffer explicitly |
| STRUCT-1 | `Recorder` is class-level state; two simulations clobber each other's traces | Open. See § 4 |
| STRUCT-3 | `owner: Any` throughout the port system — no static guarantee that a port owner is a `Module`, forcing defensive attribute access when recording | Open, but unblocked: the design question it waited on is settled. See § 2.1 |
| DEF-3 | `Orchestrator.build()` does not verify that every module belongs to its context | Open. Low risk, since modules self-register at construction |
| — | Renderer-held identifiers can go stale if the topology is rebuilt; the serialized form carries no fingerprint. Python's `id()` is unsuitable, as the allocator reuses addresses | Open. Proposed fix: monotonic ids issued by `SimContext` |

<!-- SRC: steps.md § Deferred Issues; clock_core/core.py; clock_core/viz_bridge.py -->

## 9. Parked

Recorded so they are not lost. None is scheduled.

- **Generic instance-tree view of node state** — debugger-style, like a
  variable or watch tree, for when state is composite. A flat key-value map
  suffices for a buffer depth; a tree is far easier to read once the data has
  nesting and repetition.
- **Live mode** — driving the visualization from a running simulation rather
  than from a completed recording.
- **Bitonic min/max colour coding** — one colour for a comparator's maximum
  output, another for its minimum. Needs a port "role" concept, since the
  distinction belongs to the comparator rather than the edge.
- **Real topology dump** — a prerequisite for both the entity model and the
  trace-model probe.
- **Merging or keeping apart** the two bitonic examples, as a documented
  contrast.
- **`basic_pipes.py`** — created empty to be filled later, then abandoned in
  favour of the configurable-latency pipeline. Remove or repurpose.
- **Surfer WCP integration** — programmatic control of the Surfer waveform
  viewer from a future Clockwork webapp, over its WCP protocol. The waveform
  path already has a viewer; this would make it drivable rather than only fed.

<!-- SRC: viz_steps.md § Parked, Step 8 -->

## 10. Larger Proposals

Two entries from the example catalogue are bigger than examples and may become
features. Both are described in `examples.md` § 4: an **expression evaluator**
that generates modules and signals from a Python expression, and **control flow
in hardware**, showing enable and disable rather than branching.

<!-- SRC: examples.md § 4 -->

## 11. Review and Far Future

- **Prior art.** Review SystemC, SystemVerilog, Chisel, gem5 and other
  simulation frameworks; extract ideas for API design and abstraction patterns
  to adopt or deliberately reject. Feed the findings into the bundle and clock
  work.
- **Debug utilities.** Signal value inspection, module execution tracing,
  breakpoint-like cycle stopping.
- **Hybrid systems.** Extend Clockwork beyond synchronous digital modelling,
  learning from SysML.

<!-- SRC: steps.md Step 13, Step 14, Step Infinite -->
