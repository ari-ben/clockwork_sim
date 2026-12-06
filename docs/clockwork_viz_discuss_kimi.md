Clockwork Visualization Architecture: Design Document

Date: 2026-07-18
Project: clockwork
Status: Design exploration & decision record

---

1. Executive Summary

This document captures the design exploration for the visualization layer of clockwork, a Python-based hardware microarchitecture modeling framework. The core tension is between domain-driven layout (Python) and interactive rendering (GUI).

---

2. Problem Statement

2.1 What clockwork needs to visualize

- Processor pipelines: In-order front-end, out-of-order back-end, memory subsystem
- Sorting networks: Bitonic sort, Batcher networks, comparator-based structures
- Arbitrary hardware graphs: Functional units, registers, muxes, wires, interfaces
- Multiple abstraction levels: Transaction-level, interface-level (AXI, APB), signal-level
- Multiple structural views: Pipeline view, floorplan view, dataflow view, track view

2.2 User interaction requirements

- Auto layout: User defines hardware in Python, gets automatic sensible layout
- Hint-based placement: User can guide layout with simple constraints (grid positions, relative placement)
- Interactive manipulation: Drag nodes, resize, collapse/expand groups, hide/show elements
- View switching: Switch between pipeline view, floorplan view, etc.
- Annotation: User can add visual-only constructs (groupings, colors, markers, comments)
- Dual deployment: Webapp and Jupyter Notebook

2.3 The core tension

Hardware uarch diagrams have strong geometric regularity that generic graph layout algorithms do not know about. Generic tools (ELK, Dagre) fight the user because they optimize for arbitrary graphs, not structured hardware.

---

3. Architectural Approaches Explored

3.1 Approach A: Python Layout Engine + TS GUI

Python (clockwork) owns domain model and layout engine. Emits Layout JSON. TS GUI renders and handles interaction, sends change requests back to Python.

Pros: Python has native access to domain model; Jupyter support natural; libavoid available natively.
Cons: Round-trip latency for layout changes; requires Python backend running.

3.2 Approach B: All-in-TypeScript

TS GUI receives domain model JSON, computes layout client-side with ELKjs/Dagre/Cola.js and routing with elkjs-libavoid/reactflow-edge-routing/msagljs.

Pros: Fully client-side, works offline; no round-trip latency.
Cons: Domain model must be serialized; bundle size larger; Jupyter support requires JS runtime in notebook.

3.3 Approach C: Hybrid (Recommended)

Python owns: Domain model, view definitions, initial layout computation, complex re-layout, grid-based placement solver.
TS owns: Rendering, interaction, local edge routing during drag, simple layout adjustments, view caching.

Communication: Initial Python sends full layout; during interaction TS handles locally; on significant change TS sends polish request to Python.

---

4. Layout Engine Details

4.1 Why ELK is problematic for hardware

ELK is a Sugiyama-style pipeline (cycle breaking, layering, crossing minimization, node placement, edge routing). Key limitations:
- Monolithic: Cannot compose phases. Cannot fix nodes and route edges around them.
- Fixed nodes break edge routing: GitHub issue #355 (2018) and #786 (2022) confirm this is a known architectural limitation.
- Generic assumptions: Optimizes for arbitrary graphs, not structured hardware grids.
- No true constraint solving: 140+ tuning parameters, but no place this at x=2, that at x=4.

ELK's own words: ELK does not support colors, fonts, and non-rectangular forms but only computes coordinates and sizes for rectangles and routes lines.

4.2 libavoid for edge routing

libavoid is the recommended solution for obstacle-avoiding edge routing with fixed node positions.

Python side: Native C++ library with Python bindings (Adaptagrams). Used by Inkscape, Graphviz, and ELK itself.

JavaScript side:
- elkjs-libavoid: WASM wrapper, clean API, supports incremental updates.
- reactflow-edge-routing / avoid-edge-routing: Pure TypeScript port, no WASM, no asset loading issues.
- msagljs: Microsoft's pure TS graph library with sleeve routing.

Recommendation: Use reactflow-edge-routing (pure TS) for client-side routing during drag. Use Python libavoid for canonical layout computation.

4.3 Cola.js for constraint-based placement

Cola.js is a constraint-based layout engine (part of the Adaptagrams family). Handles explicit constraints: A is left of B, these align vertically. Iterative solver, can mix fixed and free positions. Good for user hints: pin some nodes, let others adjust.

4.4 Grid-based placement (recommended for clockwork)

Instead of pixel coordinates, use abstract grid cells:

```python
cpu.hint("fetch", grid=(0, 0))
cpu.hint("decode", grid=(2, 0))
cpu.hint("execute", grid=(4, 0))
cpu.hint("mem", grid=(6, 1))
```

Why this works for hardware:
- Hardware designers think in grids (standard cell rows, track-based layouts)
- Sorting networks: column = stage, row = track
- Pipelines: column = stage, row = unit type
- Resilient to zoom: grid stays the same, pixel mapping changes

Rendering: Grid cell size is a rendering parameter (e.g., 40px per cell).

---

5. Views and Projections

5.1 The view concept

A view is a structural projection of the same underlying hardware graph. Different views have different geometric semantics.

```python
pipeline_view = View(
    name="pipeline",
    grid=Grid(x_axis="stage_index", y_axis="unit_type")
)

floorplan_view = View(
    name="floorplan",
    grid=Grid(x_axis="physical_x", y_axis="physical_y")
)

track_view = View(
    name="track",
    grid=Grid(x_axis="stage_index", y_axis="track_index")
)
```

5.2 Mutually exclusive views (pragmatic hack)

Instead of overlapping groups (which breaks tree hierarchy), define distinct views:
- frontpipe_only: fetch, decode, renamer
- midpipe_only: renamer, issue, execute, commit
- front_and_mid: full pipeline, renamer at boundary

Trade-off: Renamer cannot be in both simultaneously. It is at the boundary in the full view. This loses some expressiveness but keeps implementation manageable.

Future: Could add composite views that merge multiple trees with shared nodes. But that is v2.

5.3 Abstraction levels

Level	What you see	Layout implications	
Transaction	Read burst #42, addr=0x1000	Fewer edges, meta-nodes	
Interface	AXI AW group (thick backbone)	Backbone routing, member docking	
Signal	Individual wires	Maximum edges, individual routing	

The abstraction level is a property of the view, not a separate view object.

---

6. Edge Routing and Interface Grouping

6.1 The interface backbone problem

An interface (e.g., AXI AW) is a collection of related signals. In hybrid view:

```
AW =====================>
  |-- AWADDR  -------->
  |-- AWLEN   -------->
  |-- AWSIZE  -------->
  |-- AWBURST -------->
  |-- AWVALID -------->
  |-- AWREADY <--------
```

The thick backbone is routed first (obstacle-avoiding). Members dock to it at entry/exit points.

Data model:

```python
interface = {
    "id": "AW",
    "type": "interface",
    "signals": {...},
    "route": [...],  # backbone path
    "entry_points": {...},
    "exit_points": {...}
}
```

Routing algorithm:
1. Compute backbone route (thick, obstacle-avoiding)
2. For each source cluster, find nearest point on backbone -> entry
3. For target, find nearest point on backbone -> exit
4. Route members: source -> entry (short), exit -> target (short)

6.2 Bit vectors vs. interfaces

Concept	Example	Representation	
Bit vector	data[63:0]	Single edge, thickness or label indicates width	
Interface	AXI AW	Multiple signals grouped with backbone	

Bit vectors are never shown bit-by-bit. Interfaces are the grouping concern.

---

7. User Interaction Model

7.1 Three interaction modes

Mode	Who places nodes	Who routes edges	Trigger	
Auto	Python (from domain model)	Python (libavoid)	Initial load, reset layout	
Hybrid	Python initially, user tweaks	TS local during drag, Python polishes after	User drags a box	
Free	User (drag, drop, resize)	TS (local router)	Manual mode	

7.2 The drag interaction pattern

User drags box -> GUI moves box + simple edge update (60fps, local TS router)
User pauses (500ms) -> auto-trigger or manual apply
Python receives: alu moved to (x,y), please re-route with obstacle avoidance
Python returns polished layout
GUI animates from draft -> polished (smooth transition, 200-300ms)

Key insight: The GUI must always be able to own everything (for Free mode), even if it usually does not. This means the TS renderer needs a local layout engine and edge router.

7.3 Triggers for Python re-layout

- Auto-debounce: User stops moving for 500ms, Python recalcs automatically
- Manual apply: User clicks re-layout or presses a key
- Structural change: Collapse, expand, hide, show, view switch
- Mode change: Auto -> Hybrid -> Free and back

---

8. The Python API Design

8.1 Core model

```python
import clockwork as cw

# Define hardware
cpu = cw.Pipeline()
fetch = cpu.add_stage("fetch", units=[...])
decode = cpu.add_stage("decode", units=[...])
execute = cpu.add_stage("execute", units=[...])

# Connect
cpu.connect(fetch.out, decode.in)
cpu.connect(decode.out, execute.in)

# Layout hints (grid-based)
cpu.hint("stage_order", [fetch, decode, execute], direction="horizontal", spacing=2)
# Or explicit:
cpu.hint(fetch, grid=(0, 0))
cpu.hint(decode, grid=(2, 0))
cpu.hint(execute, grid=(4, 0))

# Viz-only annotations
cpu.viz.group("frontend", [fetch, decode], style={"stroke": "blue"})
cpu.viz.color("execute", fill="red")
cpu.viz.mark("critical_path", ["fetch", "decode", "execute"])

# Render
cpu.show()  # Jupyter
cpu.render()  # Emit JSON for webapp
```

8.2 The hint system

HintStore: Constraints for the layout engine. add(target, kwargs) adds a layout hint.

VizStore: Annotations for the renderer. Do not affect layout.
- group(name, nodes, style=None): Visual grouping
- color(target, style): Color override
- mark(name, nodes, style=None): Highlight marker

8.3 Grid semantics

```python
# Grid coordinates are abstract integers
cpu.hint("alu", grid=(2, 1))  # column 2, row 1

# Span: how many cells this node occupies
cpu.hint("cache", grid=(0, 0), span=(2, 3))  # 2 wide, 3 tall

# Relative placement
cpu.hint("decode", grid=relative("fetch", dx=2, dy=0))

# Alignment
cpu.hint("alu1", align_with="alu0", axis="y")

# Fixed vs. soft
cpu.hint("fetch", grid=(0, 0), fixed=True)  # hard constraint
cpu.hint("mem", grid=(6, 1))  # soft, engine can adjust
```

---

9. The JSON Schema (Python -> GUI)

9.1 Layout JSON

```json
{
  "view": {
    "name": "pipeline",
    "version": "v1",
    "grid": {"cell_size": 40}
  },
  "layout": {
    "nodes": {
      "alu_0": {
        "x": 100, "y": 200, "w": 80, "h": 60,
        "grid": {"x": 2, "y": 5, "span": [2, 1]},
        "label": "ALU[0]",
        "style": {"fill": "#e8f4f8", "stroke": "#2c5282"},
        "ports": [
          {"id": "in_a", "side": "WEST", "x": 100, "y": 140},
          {"id": "in_b", "side": "WEST", "x": 100, "y": 160},
          {"id": "out", "side": "EAST", "x": 180, "y": 150}
        ]
      }
    },
    "edges": {
      "e0": {
        "source": "stage1_mux.out",
        "target": "stage2_alu.in_a",
        "route": [[320, 150], [340, 150], [340, 140], [400, 140]],
        "style": {"stroke": "#e53e3e", "width": 2},
        "type": "signal"
      }
    },
    "interfaces": {
      "AW": {
        "signals": ["AWADDR", "AWLEN", "AWSIZE", "AWVALID", "AWREADY"],
        "route": [...],
        "entry_points": {...},
        "exit_points": {...}
      }
    },
    "groups": {
      "stage2": {
        "children": ["stage2_alu", "stage2_mux"],
        "x": 380, "y": 100, "w": 200, "h": 200,
        "label": "Stage 2",
        "style": {"fill": "#f0fff4", "stroke": "#276749"}
      }
    }
  },
  "meta": {
    "request_id": "req-42",
    "timestamp": "2026-07-18T11:00:00Z"
  }
}
```

9.2 Change request (GUI -> Python)

```json
{
  "request_id": "req-43",
  "based_on": "req-42",
  "change": {
    "type": "node_moved",
    "node": "alu",
    "from": {"x": 100, "y": 200},
    "to": {"x": 150, "y": 250}
  },
  "current_layout": {...}
}
```

---

10. Annotation and Viz-Only Constructs

10.1 Taxonomy of visual elements

Element	Source	Example	Belongs to	
Domain-derived	Computed from hardware model	Pipeline stage grouping, bit-width spacing	Python layout engine	
User-created	User adds in GUI or code	Highlight this path in red, Group these nodes	VizStore (persistent user state)	
Computed visual	Derived from layout algorithm	Edge routing, node positions	Layout engine	
Style overrides	User changes default appearance	Make all ALUs blue	VizStore	

10.2 The merge layer

The GUI merges domain-derived layout with user annotations. Domain says node alu_0 is at (100, 200), blue. User says override fill to red, add dashed box around alu_0 and mux_1. Result: alu_0 at (100, 200), red fill, dashed box around {alu_0, mux_1}.

10.3 Where annotations are created

Creation point	How	Stored	
GUI interaction	User clicks group, selects nodes, picks color	Browser localStorage, or synced to server	
Python script	cpu.viz.highlight_path(from='regfile', to='alu', color='red')	Passed to GUI as part of layout JSON	
Notebook cell	clockwork.show().add_comment(x=100, y=200, text="TODO")	Jupyter kernel state, synced to GUI widget	

---

11. Jupyter vs. Webapp Deployment

11.1 Jupyter

```python
# In notebook cell
cpu = cw.Pipeline()
# ... define hardware ...
cpu.show()  # Renders interactive widget inline
```

- Python kernel runs layout engine
- ipywidget or anywidget wraps JS renderer
- Communication via Jupyter comms
- Same JSON schema, different transport

11.2 Webapp

```python
# In Python script
cpu = cw.Pipeline()
# ... define hardware ...
cpu.render()  # Emits JSON, served via HTTP/WebSocket
```

- Python backend serves layout JSON
- TS frontend renders and handles interaction
- WebSocket for bidirectional communication

11.3 Shared components

- Layout JSON schema: Same for both
- JS renderer: Same for both (wrapped in ipywidget for Jupyter)
- Python layout engine: Same for both

---

12. Open Questions and Future Work

12.1 Open questions

1. Overlapping groups: The pragmatic hack (mutually exclusive views) loses the ability to show a node in multiple contexts simultaneously. Is this acceptable long-term?
2. Free mode: Do we need a true manual mode where GUI owns everything? Or is Hybrid sufficient?
3. Physical views: If clockwork does not have physical synthesis data, how accurate can floorplan views be?
4. Bundle size: For all-in-TS approach, is 1MB acceptable for the routing library?
5. Real-time collaboration: If multiple users edit the same diagram, how is state synchronized?

12.2 Future work

- Composite views: Merge multiple trees with shared nodes (v2)
- Animation: Smooth transitions between views, abstraction levels, layout changes
- Simulation integration: Show live signal values, transaction traces
- Export: SVG, PDF, PNG for documentation
- Search/filter: Find nodes, highlight paths, collapse unrelated regions

---

13. Technology Options Summary

13.1 Layout engines

Tool	Type	Best for	Notes	
ELK	Java/JS (elkjs)	Generic hierarchical graphs	Not suitable for hardware; monolithic, cannot fix nodes and route	
libavoid	C++ (Python/JS bindings)	Obstacle-avoiding edge routing	Recommended for routing; not for placement	
Cola.js	JS	Constraint-based placement	Good for mixed fixed/free positions	
Dagre	JS	Simple hierarchical layout	Lightweight, less control	
Custom Python	Python	Domain-specific placement	Recommended for hardware grid placement	

13.2 Edge routing libraries

Library	Type	WASM?	Notes	
libavoid (Python)	C++	N/A	Native Python bindings, stable	
elkjs-libavoid	JS	Yes	WASM wrapper, clean API	
reactflow-edge-routing	TS	No	Pure TS port, no WASM issues	
avoid-edge-routing	TS	No	Pure TS port, no WASM issues	
msagljs	TS	No	Microsoft's graph lib, sleeve routing	

13.3 Renderers

Technology	Best for	Notes	
SVG	Hardware diagrams	Sharp lines, zoom-independent, event listeners per element	
Canvas	Performance, many nodes	Faster rendering, harder interaction	
WebGL	Very large diagrams	Overkill for most hardware uarch	

---

14. Decision Log

Date	Decision	Rationale	
2026-07-18	Grid-based placement (not pixel)	Hardware designers think in grids; resilient to zoom	
2026-07-18	Mutually exclusive views (hack for overlapping groups)	Implementation simplicity; can revisit later	
2026-07-18	Hybrid architecture (Python + TS)	Python keeps domain knowledge, TS keeps responsiveness	
2026-07-18	TS local router during drag	Eliminates round-trip latency for interaction	
2026-07-18	Python polish on structural changes	Maintains layout quality for complex changes	
2026-07-18	Interface backbones as first-class objects	AXI and similar interfaces are domain concepts, not just visual	
2026-07-18	VizStore separate from HintStore	Clean separation: hints affect layout, viz affects rendering	

---

15. Appendix: Example Code

15.1 Sorting network (grid-based)

```python
import clockwork as cw

net = cw.SortingNetwork(n=8)

# Grid: columns are stages, rows are tracks
for stage_idx, stage in enumerate(net.stages):
    for track_idx, comp in enumerate(stage.comparators):
        net.hint(comp, grid=(stage_idx, track_idx))

net.show()
```

15.2 OOO pipeline (views)

```python
import clockwork as cw

cpu = cw.OOO()

# Define pipeline
cpu.add_stage("fetch")
cpu.add_stage("decode")
cpu.add_stage("renamer")
cpu.add_stage("issue")
cpu.add_stage("execute")
cpu.add_stage("commit")

# Pipeline view (default)
cpu.view("pipeline")

# Or floorplan view
cpu.view("floorplan")

# Add hints
cpu.hint("renamer", grid=(2, 0), span=(1, 2))
cpu.hint("execute", grid=(4, 0), span=(2, 3))

# Viz annotations
cpu.viz.group("frontend", ["fetch", "decode"], style={"stroke": "blue"})
cpu.viz.color("execute", fill="red")

cpu.show()
```

15.3 AXI interface (interface backbone)

```python
import clockwork as cw

axi = cw.Interface("AXI", protocol="AXI4")
axi.add_signal("AWADDR", width=64, direction="out")
axi.add_signal("AWLEN", width=8, direction="out")
axi.add_signal("AWVALID", width=1, direction="out")
axi.add_signal("AWREADY", width=1, direction="in")

# In visualization, this renders as:
# AW backbone with member signals docked
axi.show()
```

---

End of document
Compiled from discussion on 2026-07-17/18