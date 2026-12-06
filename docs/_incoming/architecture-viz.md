# Visualization Architecture

Describes the architecture as it stands. Decided but unbuilt work is marked
*Planned*.

## 1. Core Principle

The rendering engine — TypeScript, CSS, D3 and the layout engines — is written
once as a standalone project. It does not change with where it is displayed.
What changes per target is the **bridge**: the transport connecting Python state
to the renderer.

<!-- SRC: clockwork_viz_architecture.md § Core Principle -->

## 2. Layers

```text
┌─────────────────────────────────────────────┐
│  Rendering engine — written once            │
│  TypeScript + CSS + D3, ELK, MSAGL          │
│  Compiled to dist/index.js; renders SVG     │
├─────────────────────────────────────────────┤
│  Bridge — swapped per target                │
│  npm/Vite │ AnyWidget │ Solara │ Webview    │
├─────────────────────────────────────────────┤
│  Python layer — shared                      │
│  Simulation │ Topology │ Trace              │
│  Serialization: topology_to_json()          │
│  Export: VCD │ WaveDrom                     │
└─────────────────────────────────────────────┘
```

Everything above the serialization boundary is TypeScript; everything below is
Python. The boundary must produce compact, JSON-serializable payloads.

**On export formats.** Python exports VCD and WaveDrom — `export_vcd.py` and
`export_wavedrom.py`, and nothing else. SVG and HTML are products further down
the pipe, in the TypeScript realm: SVG is what the renderer emits, and any HTML
packaging would wrap it there. Neither has a Python-side exporter.

<!-- SRC: clockwork_viz_architecture.md § Layers; clock_core/; worklog V5.17 -->

## 3. Current State — Deliberately Disconnected

Python and TypeScript are **not currently connected**. This is by design, not a
gap.

The notebook came first, with AnyWidget as the bridge. The work then moved to a
standalone webapp, where the layout and rendering problems could be clarified
and solved without a live Python link. Notebook support via AnyWidget is to be
resumed afterwards.

**What is paused, precisely.** Not the AnyWidget adapter: `src/index.ts` is
written and is the only file in the renderer that knows about AnyWidget. It
reads the `graph_data` and `trace_data` traitlets, wraps frames as a
`TraceSource`, calls the same entry point the standalone harness calls, and
writes `selected_node` back to the model.

What is paused is everything around it — and above all the renderer's own logic
and rendering work, which was very difficult to make progress on through a full
pipe from Python with AnyWidget in a notebook. Every iteration on layout or
drawing meant a round trip through serialization, a kernel, and a widget reload.
Moving to the standalone harness removed that loop.

Consequently:

- The standalone **webapp is the current target**; its development loop is npm
  and Vite.
- **AnyWidget is the notebook bridge**, and that path is paused — on the Python
  side and in the development loop (`dev-setup.md` § 6.2), not in the
  TypeScript adapter.
- The geometry work in the layout design — a neutral geometry type, an ELK
  adapter, MSAGL routing — is the direct consequence of this switch. Those are
  the problems that caused it.
- Reconnection will use JSON Schema on both sides, and the two ends will have to
  be reconciled at that point. Several known divergences are recorded in the
  export and import design.

**Alternatives considered.** Two other architectures were weighed before the
hybrid of § 4 was chosen. *Layout entirely in Python*, with TypeScript reduced
to rendering: natural for Jupyter and with direct access to the domain model,
but every layout change costs a round trip and a Python backend must be running.
*Everything in TypeScript*, computing layout and routing client-side: no
round-trip latency and it works offline, but the domain model must be serialized
across and the bundle grows.

Both were rejected in favour of the hybrid. Two notes worth keeping: the
round-trip cost predicted for the Python-only option is exactly what forced the
current standalone phase; and the all-TypeScript option, though rejected as a
target, describes where the work sits today.

<!-- SRC: worklog § 5.14, V5.5, V5.7, V5.8, V5.18; discuss_kimi.md § 3.1, § 3.2; viz src/index.ts, types.ts -->

## 4. Layout Ownership

### 4.1 Current

Python emits only the **logical** hierarchy — units, ports and signals.
TypeScript consumes it and performs the whole geometric layout: placement of
nodes and ports, routing of edges, and rendering. This is temporary.

### 4.2 Target

**Python owns the full layout.** TypeScript makes minor local adjustments so
that interaction stays responsive, and returns them to Python for polish.

The pattern, taking a node drag as the example:

1. The user drags a node. TypeScript moves it and updates the affected edges
   locally, at interactive frame rates, without consulting Python.
2. On a pause, or on an explicit apply, the change is sent to Python — **the
   edit together with the layout it was made against**, so that Python
   recomputes from a known baseline rather than inferring one.
3. Python re-runs the full layout engine and returns a polished result.
4. The renderer animates from its local draft to the polished layout, rather
   than cutting to it.

Sending the baseline alongside the edit is what makes the round trip safe: the
draft the user is looking at and the state Python computes against are the same
state, so a late reply cannot silently overwrite newer work.

Other triggers for a full re-layout: a structural change such as collapsing,
expanding, hiding or showing; or a change of view.

### 4.3 What TypeScript keeps

Enough for responsive interaction — moving a node and updating its edges while a
drag is in progress — and no more. TypeScript is **not** required to be able to
own the whole layout: a full local layout engine and edge router are not part of
the target. Local capability exists to hide latency, not to duplicate Python.

<!-- SRC: worklog § 5.3, § 5.4; discuss_kimi.md § 3.3, § 7.2, § 7.3 -->

## 5. Deployment Targets

| Order | Target | Bridge | Priority |
| --- | --- | --- | --- |
| 1 | Standalone webapp | npm / Vite; Solara wrapping AnyWidget for the Python-connected form | Must |
| 2 | Jupyter — in VS Code or in the browser | AnyWidget | Must |
| 3 | Embeddable component | — | Nice to have |
| 4 | VS Code extension | Webview API | Nice to have |

Order is sequencing, not priority: targets 1 and 2 are both required, and the
webapp is being built first for the reasons in § 3.

**Jupyter.** AnyWidget bridges Python traitlets and the renderer. VS Code
already renders Jupyter cells inside webviews, so this yields an IDE-integrated
experience with no extra work. Traitlets synchronise state in both directions.

The widget as it stands exposes three: `graph_data` and `trace_data` outbound,
and `selected_node` inbound, set by the renderer on click. See
`design-export-import.md` § 10 for the contract.

**Webapp.** Solara wraps AnyWidget and serves it as a standalone site; the same
widget code works unmodified, because Solara presents AnyWidget with a
notebook-like environment. It requires no React or FastAPI knowledge, only
Solara's routing and layout.

**VS Code extension.** The rendering core is identical; the bridge becomes the
Webview API, with the extension posting messages between a Python backend and
the webview, and the Extension API replacing traitlets. Source navigation
becomes native — `vscode.workspace.openTextDocument()` with line positioning, so
clicking a module opens its class definition. That is the strongest argument for
building it. Worth doing only once the notebook experience proves the concept
and there is demand for tighter integration, such as breakpoints in simulation
or inline trace overlays on source.

Note that a VS Code **VCD-viewer extension** is already used for waveforms
today. That is a different thing from a Clockwork extension hosting the graph
renderer.

<!-- SRC: clockwork_viz_architecture.md § Deployment Path, § Tech Stack Matrix; requirements-viz.md § 1; worklog.md § 4 (B8), § 5.14 -->

## 6. Data Flows

Three flows cross the bridge. The payload formats are specified in the
export/import design; what matters architecturally is their direction and cost.

| Flow | Direction | Frequency |
| --- | --- | --- |
| Topology | Python → TS, layout back to Python | once per build |
| Trace | Python → TS | per cycle, during playback |
| Control | TS → Python, response back | per interaction |

**Topology.** Serialized to JSON and sent once. The computed layout may travel
back to Python for persistence or export — so that reopening a design does not
re-layout it from scratch, and so that a static SVG can carry the right
positions.

**Trace.** Signal values per cycle, consumed during playback. This is the
performance-critical path: payloads must be small and JSON-serializable.
Whether frames are pushed as they are produced or pulled a cycle at a time is
undecided — see `design-export-import.md` § 10.

**Control.** Node and edge clicks resolve to an identifier which Python maps
back to the live object; source navigation uses the `SourceRef` carried by each
topology node and edge; playback and cycle scrubbing request a trace slice, and
Python responds with it.

Keeping payloads small and JSON-serializable is the governing constraint.

<!-- SRC: clockwork_viz_architecture.md § Data Flow; design-export-import.md §§ 2, 4, 7, 10 -->

## 7. Serialization Boundary

`topology_to_json(topo)` converts a topology into a nested JSON structure —
nodes with their children attached, edges, and the identifiers the renderer
sends back.

Data flows one way for rendering. On the return path the renderer sends an
**identifier**, which Python resolves against the live topology to recover the
`Module` instance and its `SourceRef`. The bridge deliberately does not
reconstruct a topology from JSON, define new graph types, or transform signals
into nodes.

**Unresolved.** The source architecture names two functions as this boundary:
`topology_to_graph_data()` and `trace_to_animation_data()`. Neither exists.
`topology_to_json()` is present and appears to be the first under a new name;
there is no trace serializer at all, consistent with node state not yet being
recorded. Whether the second was renamed, removed or never built is unknown.

<!-- SRC: clock_core/viz_bridge.py; clockwork_viz_architecture.md § Architecture Layers; worklog.md § 6 (A10) -->

## 8. Type Sharing Between Python and TypeScript

Both sides need typed contracts for the JSON crossing the boundary. **Open**;
four options are on record.

| Option | Assessment |
| --- | --- |
| **JSON Schema as data**, with verification tooling — TypeBox on the TS side, Pydantic on the Python side, `ajv` and `jsonschema` at runtime | **Leading candidate.** Types travel as data rather than as generated code |
| **TypedDict + TS interfaces + canary test** | Hand-maintained on both sides, with one test asserting the shapes agree. No build tooling and no npm in the loop; correctness rests on discipline |
| **Pydantic + auto-generated TypeScript** via `pydantic2ts` | Single source of truth, at the cost of a generation step. Nearly free once Vite is running |
| **Protocol Buffers** | Deferred. A `.proto` generates typed code for both languages, but it adds `protoc` as a build dependency, produces verbose Python, and its binary wire format buys nothing over a bridge that speaks JSON. Overkill at four types. Revisit at fifteen or more types, or with non-JSON consumers such as a gRPC simulation server |

The canary-test approach is worth describing, since it is what the source
records as current. Python `TypedDict` definitions give full type checking;
TypeScript interfaces are maintained to match; a test asserts that the Python
type's required and optional key sets are exactly as expected, so a field added
on one side without the other fails the test. A stronger variant instantiates a
sample payload and asserts it serializes, which also catches type mismatches
such as a latency of `"0"` against `0`.

Note this is a wider question than the schema *format* for GDL and node state,
which is settled as JSON Schema in the export/import design.

<!-- SRC: clockwork_viz_architecture.md § Schema Contract; worklog.md § 5.15 -->

## 9. Export Formats

| Format | Built from | Purpose |
| --- | --- | --- |
| VCD | trace + topology | Waveform viewers — Surfer, GTKWave, VS Code extensions |
| WaveDrom | trace | Timing diagrams in notebooks |
| SVG | topology + layout | Static diagrams for documents and papers. No JS runtime needed |
| HTML | topology + trace | *Planned.* A self-contained interactive report with the renderer embedded — no server, no widgets |

SVG export is nearly free: the renderer produces SVG DOM nodes already, so
serializing them is one `outerHTML` call. Every graph rendered can therefore be
saved as a vector image.

<!-- SRC: clockwork_viz_architecture.md § Export Formats; design-export-import.md § 5 -->

## 10. Key Design Decisions

- **ELK over Dagre.** ELK supports compound nodes — module hierarchy as
  parent/child — which Dagre does not.
- **AnyWidget over ipywidgets.** Lighter, framework-agnostic JavaScript, and it
  works in both Jupyter and Solara without modification.
- **Traitlets for state synchronisation, not for control logic.** Control logic
  is Python — simulation, topology, trace. Traitlets only ferry state.
- **A separate TypeScript project.** The renderer is a real project with its own
  build, not strings embedded in Python, which gives IDE support, linting and
  reuse across every target.
- **Static export as a first-class output.** SVG is nearly free; a standalone
  HTML report is planned.
- **SVG over Canvas or WebGL.** SVG gives sharp lines at any zoom and, more
  importantly, one event listener per element — which is what makes "every
  element is clickable" (I1) cheap rather than a hit-testing problem. Canvas
  renders faster with many nodes but interaction has to be rebuilt by hand;
  WebGL is overkill at these sizes. This choice is load-bearing: I1 and the
  frozen-layout presentation pass of S10 both assume per-element events, so a
  future move to Canvas under node-count pressure would cost both.

For the layout-engine decisions — the three layout modes, and which engine
performs placement and routing in each — see the layout design.

<!-- SRC: clockwork_viz_architecture.md § Key Design Decisions; discuss_kimi.md § 13.3; worklog.md § 5.1 -->
