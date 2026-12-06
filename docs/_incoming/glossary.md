# Glossary

## 1. Structural Terms

| Term | Definition |
| --- | --- |
| **SimContext** | Owns all simulation state — clocks, signals, modules. Registration is phase-enforced. |
| **Module** | Unit of behaviour. Abstract base exposing a single `process()` method called once per cycle. May hold arbitrary internal state. Subclasses must declare `__slots__`. |
| **Signal** | Typed, latency-parameterized directed connection between modules. Single writer, multiple readers. Carries a value only. |
| **SignalWriter** | Port token granting write access to a signal. Exposes only `write(value: T) -> None`. |
| **SignalReader** | Port token granting read access to a signal. Exposes only `read() -> T`. |
| **Port** | Collective term for `SignalWriter` and `SignalReader`. Ports are unforgeable tokens: possession of a port is what confers access. |
| **Clock** | Time source and domain identity. Every signal registers with exactly one clock at construction. |
| **Orchestrator** | Builds the dependency graph from signal connectivity and determines execution order by topological sort. Signal advancement moves to it under ADR-009; the clock performs it today. |
| **Simulation** | User-facing lifecycle manager. |
| **Hierarchy** | Parent/child nesting of modules, used for naming and organisation. Modules are registered flat with the orchestrator; hierarchy does not determine execution order. |

<!-- SRC: prompts.md § Architecture Summary; wooozard/sim_infra/requirements.md FR-7..FR-13, FR-18..FR-20; worklog § 4 (A4, A5, B1, B2) -->

## 2. Timing and Execution Terms

| Term | Definition |
| --- | --- |
| **Cycle** | The unit of time. Time advances in discrete, synchronous cycles. |
| **Latency** | Static, non-negative integer property of a signal, fixed before simulation starts. |
| **Wired signal** | A signal of latency 0. Propagates within the cycle; topological ordering enforces writer-before-reader. |
| **Registered signal** | A signal of latency ≥ 1. Implemented as a shift buffer; read and write order within a cycle is irrelevant. |
| **Delta-cycle semantics** | Write-to-read timing rule: a write is staged, not immediately visible. |
| **Topological order** | Execution order derived from the latency-0 dependency subgraph, computed once at initialization. |
| **Level** | A group of modules in the topological order that may execute before advancement occurs. |
| **Advancement** | Moving staged writes into readable state. Performed by the orchestrator: wired signals between levels, registered signals after all levels. |
| **Value retention** | If no write occurs in a cycle, a signal retains its last value. An initial value is visible before any write. |
| **Combinational loop** | A cycle in the latency-0 subgraph. Detected and raised as an error before simulation starts. |
| **Clock domain** | The set of signals registered to one clock. A single global domain for now; multi-clock and clock-domain crossing are deferred but not precluded. |

<!-- SRC: wooozard/sim_infra/README.md §§ 1, 3; wooozard/sim_infra/requirements.md FR-1..FR-6, FR-13, FR-22..FR-24; prompts.md § Architecture Summary; steps.md Step 2; kimi_through_gemini.md § Execution Model; worklog § 4 (B2) -->

## 3. Observability Terms

| Term | Definition |
| --- | --- |
| **Recorder** | Event capture for tracing and visualization. An instance owned by `SimContext`. |
| **Trace** | The recorded output of a simulation run. |
| **CycleFrame** | A per-cycle snapshot. Carries signal values and per-node state. |
| **Node state** | State held inside a module rather than on a wire — for example a queue's occupancy. Distinct from signal values. |
| **Schema-as-data** | Node state is described by a schema that user code generates and the visualization reads. The generic layer knows that node state carries a schema, not what the schema is. The static schema travels in the side-car; per-cycle records travel in the trace. |

<!-- SRC: prompts.md § Architecture Summary; steps.md § DEF-1, § Unit tests; viz_steps.md Step 8 § B; clockwork_examples_roadmap.md § Recorder to Pandas -->

## 4. Visualization Terms

| Term | Definition |
| --- | --- |
| **Renderer** | The TypeScript layer that draws a positioned graph and animates it. |
| **Bridge** | The transport between Python and the renderer. AnyWidget in Jupyter, Solara for the web application, the Webview API in VS Code. |
| **Side-car** | Domain data carried alongside geometry and joined to it by identifier, so that geometry stays free of domain concerns. |
| **Topology** | The logical structure emitted by Python — units, ports and signals — before any geometry is applied. |

<!-- SRC: clockwork_viz_architecture.md § Stack table, § Architecture Layers; viz_steps.md G1, Step 8 § B; worklog § 5.3 -->

## 5. Layout and Geometry Terms

| Term | Definition |
| --- | --- |
| **PositionedGraph** | The neutral geometry type the renderer consumes, independent of any layout engine. Absolute coordinates, a flat node list with `parentId`, absolute edge polylines, port boxes. Geometry only — no domain data. |
| **Mode 1 — automatic** | Placement and routing both by ELK. |
| **Mode 2 — interactive** | Placement seeded manually, routing by ELK. ELK may move nodes. |
| **Mode 3 — manual** | Placement authored by us, routing by MSAGL. |
| **Compound** | A node that contains other nodes. Strictly hierarchical: one parent per node. |
| **Rail** | A shared horizontal path along which edges run. |
| **Track** | A horizontal lane in the track-based rendering mode, along which data items travel. |
| **Hull** | An overlay drawn behind positioned nodes to show group membership, independent of containment. |

<!-- SRC: viz_steps.md G1, G3, Steps 1-2, § (untitled G-preamble); viz_reqs_addendum.md S8, S12; worklog § 5.1 -->

## 6. Superseded Terms

| Term | Replaced by | Decision |
| --- | --- | --- |
| Channel | Signal | A5 |
| Unit | Module | A5 |
| `run_cycle()` | `process()` | B1 |
| `compute()` | `process()` | B1 |
| `Signal(value, valid)` | Separate signals for data and control | A4 |
| `clock.tick()` advances signals | Orchestrator advances signals | B2 |
| Cytoscape | ELK / D3 renderer stack | B3 |

<!-- SRC: worklog § 4 -->
