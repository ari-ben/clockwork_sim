# Clockwork Visualization Architecture

## Core Principle: Write Once, Deploy Thrice

The rendering engine (D3 + ELK + TypeScript/CSS) is written once as a standalone project. It never changes based on where it's displayed. The only thing that changes between deployment targets is the **bridge** — the transport layer that connects Python state to the JS renderer.

## Tech Stack Matrix

| Component | Jupyter (VS Code / Browser) | Webapp (via Solara) | VS Code Extension (deferred) |
| --- | --- | --- | --- |
| **Visual Core (ELK + D3)** | Yes — same bundle | Yes — same bundle | Yes — same bundle |
| **TS/CSS Project** | Yes — compiled to `dist/index.js` | Yes — same compiled bundle | Yes — same compiled bundle |
| **Primary Bridge** | AnyWidget | Solara (wraps AnyWidget) | VS Code Webview API |
| **Control Logic** | Python (Trace, Topology) via traitlets | Python via FastAPI/Solara | Python via VS Code Extension API |
| **HMR / Dev Loop** | AnyWidget websocket — auto-syncs TS/CSS changes to Python | Vite / Solara dev server | Vite / VS Code webview hot-reload |
| **Host** | Jupyter cell (VS Code renders in webview) | Solara serves as standalone site | VS Code Webview panel |

## Data Flow (Bidirectional)

Data crosses the bridge in **both directions**, across three distinct flow types:

### Flow 1: Layout (Topology) — Python ↔ JS

**Python → JS**: `Topology` is serialized to graph JSON via `topology_to_graph_data()`. Contains nodes (modules with hierarchy, class names, signal lists), edges (signals with writer/readers, latency), and parent-child relationships for compound nodes. Sent once on build.

**JS → Python**: ELK computes the layout (node positions, edge routing, port assignments). The computed layout can be sent back to Python for persistence or export — e.g., saving a layout so reopening the same design doesn't re-layout from scratch, or exporting to static SVG with correct positions.

### Flow 2: Data (Trace) — Python → JS (streaming)

**Python → JS**: `Trace` is serialized to animation frames via `trace_to_animation_data()`. Contains signal values per cycle. Streamed per-cycle during playback. This is the performance-critical path — payloads must be small and JSON-serializable.

**JS → Python**: No data flows back. The trace is read-only from the JS perspective.

### Flow 3: Control (Interaction) — JS → Python

**JS → Python**: User interactions in the renderer:

- **Node/edge click** → selected element ID. Python resolves to actual `Module` or `Signal` instance via `Topology.nodes[id].object_ref`.
- **Source navigation** → `SourceRef(file, line)` on `TopoNode` and `TopoEdge` enables "click element in viz → jump to source code".
- **Playback controls** → play/pause/step/cycle selection. Python responds with the corresponding trace slice.
- **Cycle scrubbing** → user drags to a cycle, JS requests that cycle's data from Python.

**Python → JS**: Responses to control events — e.g., the trace slice for the requested cycle, or updated highlighting after a selection.

Keeping payloads small and JSON-serializable is the critical constraint. The topology is sent once; trace frames are streamed per-cycle; control messages are small event objects.

## HMR (Hot Module Replacement) — No npm in the Loop

AnyWidget's dev mode provides HMR via websocket. This means:

- Changes to TypeScript or CSS are **automatically reflected** in the running Python notebook without restarting the kernel or rebuilding with npm.
- The development loop is: edit TS/CSS → save → widget updates live in the notebook.
- npm is only needed for the **initial build** (compiling TS to `dist/index.js`) and for adding new dependencies. It is **not** in the runtime or iteration loop.
- This applies to Jupyter and Solara (which wraps AnyWidget). The VS Code extension path would use Vite's HMR instead.

## Deployment Path (Recommended Order)

### 1. Jupyter (Current Focus)

- AnyWidget as the bridge between Python traitlets and the D3+ELK renderer.
- VS Code already renders Jupyter cells inside webviews, so this provides an "IDE-integrated" experience with zero extra work.
- Bidirectional: traitlets sync state both ways. Node clicks propagate to Python, Python state changes push to JS.

### 2. Webapp via Solara (Low Effort)

- Solara wraps AnyWidget and serves it as a standalone website.
- The same widget code from Jupyter works without modification — Solara "tricks" AnyWidget into thinking it's still in a notebook.
- No need to learn React or FastAPI. The only addition is Solara's routing and layout.
- Good for sharing interactive visualizations with people who don't have Jupyter.

### 3. VS Code Extension (Deferred)

The rendering core (D3 + ELK + TS/CSS) is identical. What changes:

- **Bridge swap**: AnyWidget/traitlets → VS Code Webview API. The extension posts messages between a Python backend and the webview. This is more boilerplate but gives native IDE integration.
- **Source navigation**: Becomes native — `vscode.workspace.openTextDocument()` with line/column positioning. Click a module in the graph → editor opens at its class definition. This is the strongest argument for eventually building the extension.
- **State management**: VS Code Extension API replaces traitlets for state synchronization between Python and the webview.
- **When to build it**: Only when the Jupyter experience proves the concept and there's clear demand for tighter IDE integration (e.g., breakpoints in simulation, inline trace overlays on source code).

## Architecture Layers

```text
┌─────────────────────────────────────────────┐
│  Rendering Engine (write once)              │
│  D3.js + ELK + TypeScript + CSS             │
│  Compiled to dist/index.js                  │
│  Renders to SVG (exportable as static image)│
├─────────────────────────────────────────────┤
│  Bridge (swap per target)                   │
│  AnyWidget │ Solara │ VS Code Webview API   │
├─────────────────────────────────────────────┤
│  Python Layer (shared)                      │
│  Trace │ Topology │ Simulation              │
│  ┌─────────────────────────────────────┐    │
│  │ Serialization Bridge                │    │
│  │ topology_to_graph_data()            │    │
│  │ trace_to_animation_data()           │    │
│  └─────────────────────────────────────┘    │
│  ┌─────────────────────────────────────┐    │
│  │ Export                              │    │
│  │ VCD │ WaveDrom │ SVG │ HTML         │    │
│  └─────────────────────────────────────┘    │
└─────────────────────────────────────────────┘
```

The serialization bridge (`topology_to_graph_data`, `trace_to_animation_data`) is where the Python world ends and the JS world begins. These functions must produce clean, compact JSON. Everything above them is pure JS; everything below is pure Python.

## Export Formats

Clockwork supports multiple export targets from the same data:

| Format | Source | Tool | Purpose |
| --- | --- | --- | --- |
| **VCD** | `Trace` + `Topology` | `export_vcd()` | Waveform viewers (Surfer, GTKWave) |
| **WaveDrom** | `Trace` | `trace_to_wavedrom()` | Hardware timing diagrams in notebooks |
| **SVG** | `Topology` + ELK layout | D3 renders to SVG natively | Static topology diagrams for docs, papers, sharing. No JS runtime needed — just an image. |
| **HTML** | `Topology` + `Trace` | Future: `export_html()` | Interactive standalone report — embeds D3+ELK inline. No server, no widgets, just a file. |

SVG export is nearly free since D3 renders to SVG by default. The JS renderer already produces SVG DOM nodes — serializing them to a `.svg` file is one `outerHTML` call. This means every graph you see in the notebook can be saved as a publication-quality vector image.

## Renderer Implementation Roadmap

Current state: proof-of-concept renderer using ~10% of ELK's capabilities.
Flat node layout, basic spline edges, midpoint labels, simple token animation.
The items below are ordered by impact and dependency.

### R1: ELK-computed label positions

**Problem:** Edge labels are placed at the manually-computed midpoint of the
edge path, which overlaps with nodes when edges are short or curved.

**Fix:** ELK computes label positions as part of its layout output. Each edge
label gets `x` and `y` coordinates. Read `edge.labels[0].x/y` from ELK's
output instead of computing midpoints in D3. Small change, high impact.

### R2: ELK ports (anchor points on node outlines)

**Problem:** Edges connect to node centers. When multiple edges enter or leave
a node, they overlap at the same point.

**Fix:** ELK supports named ports on nodes — specific anchor points on the
node boundary. Each signal writer/reader becomes a port. Edges connect
port-to-port. ELK routes them to avoid overlap. Requires extending
`buildElkGraph()` to declare ports per node using the signal connectivity
data already available from the Python topology.

Similar to DrawIO's connection points on shape outlines.

### R3: Auto-size SVG to layout

**Status:** Done. SVG dimensions are computed from ELK's layout output with
padding. No longer a fixed 600×350 canvas.

### R4: Edge routing strategies

**Problem:** Current edges use D3 `curveBasis` splines regardless of ELK's
computed bend points, losing the precise routing ELK calculated.

**ELK `elk.edgeRouting` options:**

- `POLYLINE` — straight segments between bend points (default).
- `ORTHOGONAL` — only horizontal and vertical segments with 90° bends.
  Standard in hardware schematics and circuit diagrams. Preferred for
  Clockwork's structural view.
- `SPLINES` — smooth curves computed by ELK (not D3's approximation).

**Fix:** Set `"elk.edgeRouting": "ORTHOGONAL"` in layout options. In D3, use
`d3.curveLinear` (or raw `d3.line()`) to preserve ELK's exact bend points
instead of smoothing them with `curveBasis`. The rendering must honor what
ELK computed rather than re-interpreting the points.

### R5: Compound nodes (module hierarchy)

**Problem:** `buildElkGraph()` flattens all nodes to the root level. Modules
with parent-child relationships (e.g., `core.decode` inside `core`) render as
siblings.

**Fix:** ELK natively supports compound nodes — a node can contain children.
Extend `buildElkGraph()` to:

1. Identify parent nodes from the `GraphData` (needs a `parent` field or
   separate `children` list in the schema).
2. Nest child nodes inside parent nodes in the ELK input graph.
3. In D3, render parent nodes as larger containers with child nodes inside.

This is the feature that motivated choosing ELK over Dagre. Requires a schema
extension on the Python side (`topology_to_graph_data()` must include
hierarchy information).

### R6: Bus-width edge styling

**Problem:** All edges look the same regardless of the data they carry.

**Fix:** Set `stroke-width` proportional to signal bus width or data
significance. For example, a 32-bit data bus renders thicker than a 1-bit
valid signal. Pure D3 styling — no library changes needed. Requires bus width
metadata in the `GraphEdge` schema (or inferred from signal type).

### R7: Pipe-style edges (hollow conduits for data flow)

**Problem:** Edges are thin lines. Animated data tokens appear at the
midpoint and fade. There is no visual sense of data "flowing through" an edge.

**Design:** Render edges as hollow channels (two parallel paths or a thick
stroke with thinner inner stroke) creating a visual pipe. Animated data tokens
move along the pipe path using `getPointAtLength()` for smooth interpolation.
For latency>1 signals, multiple tokens can be "in flight" simultaneously at
different positions along the pipe, representing the shift register depth.

This is a significant rendering feature. D3 has the primitives (`path`,
`getPointAtLength()`, transitions), but the implementation is non-trivial.
Consider as a later enhancement after R1–R5 are solid.

### Implementation order

| Priority | Item | Effort | Blocked by |
| --- | --- | --- | --- |
| 1 | R1: ELK label positions | Small | — |
| 2 | R4: Orthogonal routing | Small | — |
| 3 | R2: ELK ports | Medium | — |
| 4 | R5: Compound nodes | Medium | Schema extension |
| 5 | R6: Bus-width styling | Small | Schema extension |
| 6 | R7: Pipe edges | Large | R2, R4 |

R1 and R4 are quick wins that improve the visual quality immediately.
R2 and R5 are the structural improvements that unlock hardware-quality
diagrams. R6 and R7 are polish.

---

## Key Design Decisions

- **ELK over Dagre**: ELK supports compound nodes (module hierarchy as parent/child), which Dagre does not. Essential for nested pipeline visualization.
- **AnyWidget over ipywidgets**: Lighter, better HMR, framework-agnostic JS. Works in both Jupyter and Solara without modification.
- **Traitlets for state sync**: Not the control logic itself — the control logic is Python (Trace, Topology, Simulation). Traitlets are the sync mechanism that ferries state to JS.
- **Separate TS/CSS project**: The renderer is a proper TypeScript project with its own build, not inline strings in Python. This enables IDE support, linting, and reuse across all three targets.
- **Static export**: D3 renders to SVG natively, so `export_svg(topo, layout)` is nearly free. For interactive sharing, `export_html(topo, trace, "report.html")` embeds D3+ELK inline — no server, no widgets, just a self-contained file. VCD export to Surfer/GTKWave is already implemented.

## Schema Contract: Python ↔ TypeScript Type Safety

The serialization bridge passes JSON between Python and TypeScript. Both sides need typed contracts to avoid field mismatches. Three options were evaluated:

### Considered: Protocol Buffers (Protobuf)

Protobuf provides a single `.proto` schema file that generates typed code for both Python and TypeScript, with built-in JSON serialization (`MessageToJson`/`JsonFormat`). However:

- Adds `protoc` compiler as a build dependency.
- Generated Python wrappers are verbose compared to native dataclasses/TypedDicts.
- The AnyWidget bridge speaks JSON natively — protobuf's binary wire format adds encoding/decoding overhead with no benefit.
- Overkill for a small schema (~4 types, 3-5 fields each).

**Decision**: Deferred. Would reconsider if the schema grows to 15+ types or if we add non-JSON consumers (e.g., gRPC for a simulation server).

### Considered: Pydantic + Auto-Generated TypeScript

Pydantic models as the single source of truth in Python, with `pydantic2ts` generating matching TypeScript interfaces automatically. Eliminates dual-definition entirely.

The concern: in the Jupyter target (our current focus), there is no Vite or npm running during development — AnyWidget's built-in HMR handles TS/CSS hot-reload via websocket. Introducing a file watcher or Vite plugin just for type generation would reintroduce the npm-in-the-loop complexity we chose AnyWidget to avoid.

**Decision**: Deferred to the Webapp/Extension phase. When Vite is already running (for Solara or VS Code Extension), adding `pydantic2ts` as a Vite watcher plugin is zero extra cost. At that point, the generation step becomes invisible in the dev loop.

### Current: TypedDict + TypeScript Interfaces + Canary Test

For the Jupyter phase:

**Python side** — `TypedDict` definitions give full pyright type checking:

```python
class GraphNode(TypedDict):
    id: str
    label: str
    type: str

class GraphEdge(TypedDict):
    source: str
    target: str
    label: str
    latency: int

class GraphData(TypedDict):
    nodes: list[GraphNode]
    edges: list[GraphEdge]
```

**TypeScript side** — matching interfaces (manually maintained):

```typescript
interface GraphNode {
    id: string;
    label: string;
    type: string;
}
```

**Drift protection** — a canary test that validates the Python schema hasn't changed without updating TS:

```python
def test_graph_node_schema():
    required = set(GraphNode.__required_keys__)
    optional = set(GraphNode.__optional_keys__)
    assert required == {"id", "label", "type"}
    assert optional == set()  # or {"parent", "state"} if you add them
```

Or go deeper — actually instantiate a sample object and verify it JSON-serializes without TypeError, which catches type mismatches too (e.g., latency: "0" vs latency: 0):

```python
def test_graph_data_roundtrip():
    sample: GraphData = {
        "nodes": [{"id": "m1", "label": "Module1", "type": "module"}],
        "edges": [{"source": "m1", "target": "m2", "label": "sig", "latency": 0}]
    }
    # Verifies: no missing required fields, no extra fields (if total=True), JSON serializable
    json.dumps(sample)
```

If a field is added to the Python TypedDict but not the TS interface, the canary test won't catch it directly — but the D3 renderer will crash immediately on the missing field, making mismatches visible during development.

### Migration Path

| Phase | Schema Approach | Reason |
| --- | --- | --- |
| **Now (Jupyter)** | TypedDict + TS interfaces + canary test | No build tooling, no npm in dev loop |
| **Later (Webapp/Extension)** | Pydantic + `pydantic2ts` via Vite watcher | Vite is already running, generation is free |
| **If needed (multi-language)** | Protobuf | Preferred long-term (mature tooling and strong C# ecosystem) — revisit with C# rewrite or gRPC. |
