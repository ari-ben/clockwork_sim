# Design — Layout, Routing and Rendering

The TypeScript side: the geometry document, the transformers that enrich it,
and the renderer that draws it.

Describes the implementation as it stands. Decided but unbuilt work is marked
*Planned*.

## 1. Standing Position on Layout Engines

Three findings frame every engine choice below.

**No library meets our needs.** The probes and trials established that no
library is good enough for all our layout requirements, and that hardly any
implement the basic algorithms we need — even though those algorithms are well
known and their pseudocode is widely available. The expectation is therefore
that we implement them ourselves, part by part.

**ELK is temporary but may stay long.** It solves automatic and semi-automatic
placement of nodes and ports, which comes together with routing of edges. The
intent is to replace it, either with our own implementation or with a library
offering better control and support for constraints. There is no schedule, and
removal waits on a replacement rather than on any single example being ported.

**Full control means not using ELK** — or using it and then changing the
resulting layout.

<!-- SRC: worklog.md § 5.16 -->

## 2. The Geometry Document

GDL — the Geometry Description Language — is the single document the renderer
consumes. It is defined in `src/geometry.ts` as a set of types and
id-based relations.

### 2.1 Pipeline shape — intended and current

**Intended.** Every stage is a transformer over GDL: `GDL → GDL`. A placement
transformer adds coordinates; a routing transformer adds polylines. Because
every stage shares one document type, an engine can be swapped without the
renderer knowing.

**Current.** The entry stage is not yet a transformer.
`layoutWithElk(graphData) → PositionedGraph` takes the **domain** type and
produces geometry in one step, so there is no pre-placement GDL document to
enrich. Everything after that stage already has the intended shape:
`routeWithMsagl`, `interleaveRails` and the bitonic baseline alignment all take
a `PositionedGraph` and return one.

**The gap.** A stage is needed that converts `GraphData` into an initial GDL,
carrying the original definitions as a side-car plus hints, after which
`layoutWithElk` becomes `GDL → GDL` like the rest. The same stage is wanted from
the Python end: emit the domain definitions flattened and id-only, so that one
output serves both as the side-car back to the domain and as the initial GDL
generator. Not scheduled.

### 2.2 Shape

Implemented in `src/geometry.ts`.

- **Absolute coordinates everywhere** — a flat node list with `parentId`, rather
  than nested children; absolute edge polylines; absolute port boxes.
- **Containment** through `parentId: string | null`.
- **Ports** carry a `PortDirection` — `in`, `out` or `inout` — and sit on box
  faces.
- **Geometry only, no domain.** No label text, class name, signal or latency.
  The renderer joins a domain side-car by id.

Helpers: `paintOrder`, `nodesById`, `portsById`, `edgesByNode`, `isCompound`,
and `mkGeoEdge`, which enforces the endpoint-on-port invariants.

Label positions are not yet part of the document; they are additive later.

**Nothing speculative.** The document deliberately carries no discriminator for
node kinds, no virtual flag, no grid coordinates and no overlays. It also
carries no layout hints and no manual settings: authored placement lives on the
**domain** type as `GraphNode.position`, and grouping and ordering have no
representation at all.

Whether hints and constraints eventually live inside GDL or are attached
alongside it is **undecided**. They may be carried as references by id to
separate hint and constraint objects. See § 4.1 for how authored placement
reaches the engine today.

### 2.3 Why it exists

The geometry type is the seam that makes engines swappable. It was introduced
before any engine changed — the ELK adapter was put behind it first and the
suite proven green, and only then was a second engine added. Every engine
adapter converts to this one type, so the renderer never knows which engine ran.

### 2.4 Lens

**Flat for transfer, object graph for use.** GDL does not nest: containment is
expressed by `parentId`, from which the node DAG is derived. That form is chosen
so the document sits naturally in JSON and moves between Python and TypeScript
deterministically. Code, however, wants a more accessible representation, so an
in-memory hierarchy is built from the flat form.

`src/lens.ts` is that view — derived, read-only, an object graph over GDL:
`edge.source.node`, `node.children`, `node.ancestors`, `port.center`,
`l.compounds`. It removed roughly 25 ad-hoc index rebuilds and an O(n²)
`isCompound`-in-a-loop in the renderer.

Derived only, never persisted. It throws on malformed input — dangling
references, containment cycles, duplicate ids — which makes it the de facto
validator for a GDL document.

<!-- SRC: viz_steps.md G1, G2, G3; worklog.md § 5.12 -->

## 3. Layout Modes

| Mode | Placement | Routing | Engines |
| --- | --- | --- | --- |
| 1 — automatic | ELK | ELK | ELK |
| 2 — interactive | seeded manually; **ELK may move nodes** | ELK | ELK |
| 3 — manual | authored by us | MSAGL | MSAGL |

Mode 2 is partial control by definition: positions are suggested, and the engine
is free to adjust them while routing.

Mode 3 exists because the combination of full placement control and routing is
not available from ELK: once node positions are forced, ELK refuses to route.

An interim hybrid also exists: ELK produces an initial `PositionedGraph`, a
layout edit is applied as a GDL transform, and MSAGL re-routes.

<!-- SRC: worklog.md § 5.1, § 5.16; viz_steps.md § (untitled G-thread preamble), G3 -->

## 4. Placement

### 4.1 Authored placement

For structured diagrams — sorting networks, pipelines — positions are computed
analytically. No solver is required.

### 4.2 Automatic placement

ELK, through `src/elk-adapter.ts`: `layoutWithElk` runs `buildElkGraph` and
`elk.layout`, and `elkToPositioned` converts ELK's nested, LCA-relative output
into an absolute `PositionedGraph`.

### 4.3 What ELK does and does not preserve

Established by contract tests against elkjs 0.11.1:

- With no edges, ELK preserves declaration order exactly.
- Edges create crossing pressure, and ELK reorders nodes to straighten wires.
- The documented recipe for forcing node model order —
  `considerModelOrder.strategy=NODES_AND_EDGES`, `forceNodeModelOrder=true`,
  `crossingMinimization.strategy=NONE`, `greedySwitch.type=OFF` — does **not**
  enforce order in this build. Captured as an expected-failure test, which will
  flip to passing if a future elkjs release fixes it.
- For comparator networks, ELK's natural wire-straightening already yields
  canonical track order for comparators and outputs. Only inputs feeding a
  shared comparator are swapped within the pair.

INTERACTIVE strategies preserve **within-layer ordering** from input
coordinates. That is control of ordering, not of placement: the coordinates
remain ELK's.

**Which strategies are actually set.** Production uses INTERACTIVE for
`layering.strategy` and `crossingMinimization.strategy` — x selects the layer,
y selects the position within it — but keeps `nodePlacement.strategy` at
`BRANDES_KOEPF`, because INTERACTIVE node placement breaks orthogonal routing
across compound boundaries.

Note a discrepancy to be resolved: `test/elk-interactive-placement.test.ts`
states the contract as all three strategies together, including
`nodePlacement.strategy = INTERACTIVE` with "y maps to position". The shipped
path does not use that, so the test header overstates what production does. The
test's own findings are otherwise sound; the header is the problem.

**Positions or routing, never both.** A dedicated spike established the limit:
every layered `nodePlacement` strategy routes cleanly but repacks the y of every
box, and INTERACTIVE preserves relative order while still repacking coordinates.
`algorithm=fixed` preserves positions exactly but does not route — under
ORTHOGONAL it raises an error about edge sections, and otherwise emits none.
Own-placement with rented routing is therefore not achievable within ELK, which
is why mode 3 exists.

**Why these limits exist.** ELK is a Sugiyama-style pipeline — cycle breaking,
layering, crossing minimization, node placement, edge routing — run as one unit.
The phases cannot be composed or invoked separately, which is why "fix the nodes
and route around them" is not expressible: routing is a phase of a pipeline that
also places. The engine optimizes for arbitrary graphs rather than structured
hardware grids, and offers tuning parameters rather than constraints, so there
is no way to state *this node at column 2, that one at column 4*. ELK's own
scope statement is that it computes coordinates and sizes for rectangles and
routes lines, and nothing else.

Each limitation above is a consequence of that architecture rather than a bug,
which is why probing options does not escape them.

**Aligned compound baselines and clean routing are mutually exclusive.** With
crossing edges between sibling compounds, one ELK option governs both, so the
two cannot be had together. Probed against priority, `considerModelOrder`,
`contentAlignment`, `alignment` and node size; the limit is structural, not a
missing option.

### 4.4 Known limitation — grid alignment

ELK cannot hold boxes in a clean grid. The sorting-network case is where this
surfaced, and it is why that example moved to authored placement.

A grid-quality test records the failure as measured numbers, against ELK's
placement rather than against any router. For bitonic-8, where a clean grid
would be 8 rows:

| Variant | Rows | Within-column gaps | Baseline spread |
| --- | --- | --- | --- |
| Compound | 14 | uniform, 76px | staircase: 48, 48, 124, 69, 91, 167 |
| Flat | 18 | non-uniform | scattered over roughly 870px |

The test exists because earlier tests asserted only column alignment, and so
reported green on a visibly worse layout. It asserts the measured reality
deliberately, so that an ELK upgrade or a strategy change shows up as a test
change rather than passing silently.

This is expected mode-1 and mode-2 behaviour, not a live defect.

### 4.5 Planned — automatic placement beyond ELK

The question is first whether a solver is needed at all. It earns its place only
for arbitrary topology dumps with no authored arrangement, or for
constraint-style hints — align these, separate those, keep A left of B.

If one is needed, cola.js is the candidate: constraint-based, from the
Adaptagrams family, and a better fit for mixed fixed and free positions with
alignment constraints than a fixed algorithm. A simple left-to-right topological
fallback for empty position sets may be enough.

**The ELK adapter is not deprecated.** ELK and its adapter are what we have, and
they serve modes 1 and 2. A comment in `src/elk-adapter.ts` says the adapter can
be deleted once cola supplies placement; that predates the position in § 1 and
should not be read as a plan. Cola may later be evaluated and used instead of
ELK, or alongside it as an alternative — removal waits on a replacement being
chosen and proven, not on any single example being ported.

<!-- SRC: viz_steps.md G4, G5; DEFERRED_entity_model_refactor.md § ELK ordering findings, § RESOLVED (claim narrowed per worklog § 4 A1.2); worklog.md § 5.16 -->

## 5. Routing

### 5.1 MSAGL

`src/msagl-adapter.ts` takes a `PositionedGraph` and returns a new one with
fresh absolute edge polylines. Placement is ours; MSAGL only routes.
`routeRectilinearEdges` is a standalone call — no layout engine runs.

Pure TypeScript, no WebAssembly, MIT licensed. A packaging caveat applies: the
ESM entry is broken, so the adapter imports the IIFE bundle plus a local type
declaration, confined to the adapter.

Measured on the authored bitonic grid: no boxes moved, every edge routed, no
escapes, no box crossings, about 1.1 bends per edge.

Hierarchical obstacles work natively — an edge from an inner box crosses its own
container's boundary while edges outside do not intrude. This is the case that
broke ELK.

### 5.2 Port placement policy

Port placement is ours: `placePortsEvenly` and `clampPortsToFaces`.

MSAGL pins an exact port point through a floating port, but the pin is fragile —
a port centre more than about 3px outside its node face, when the node is inside
a cluster, loses its departure direction and the route leaves as a short vertical
stub. `clampPortsToFaces`, on by default in the adapter, snaps port centres onto
the face before routing.

### 5.3 Rail interleaving

A routing-support technique for the manual mode, not a layout mode.

The basic constraint on polyline edges is that no edge runs over another, except
where a vertical crosses a horizontal. That constraint cannot be held when the
rails are determined solely by port locations, because the left ports sit at the
same heights as the right ports. The fix is to move the right ports slightly.

`src/rail-interleave.ts` implements this: for N rows use 2N rails, with out-ports
on even rails and in-ports on odd ones. No edge's source rail is any edge's
target rail, so the forced overlap has nowhere to occur. Measured 20 collinear
pairs down to 0, at a cost of roughly one extra jog per edge. Fully orthogonal,
stock MSAGL.

**Why the fix is forced, not chosen.** When out-ports and in-ports share rails,
overlap is unavoidable — this is a proof, not a heuristic. Take rails `a` and
`b`, edge `x` going `a → b` and edge `y` going `b → a`. If both change rows in
the same column, the two vertical runs span `a..b` identically. If they change
in different columns, then between those columns `x` already sits on `b` while
`y` still sits on `b`. There is no third case, so no assignment of corridors
escapes it. Measured on bitonic-8 across every grouping strategy, the best case
was 14 overlapping pairs. Interleaving removes the premise rather than
optimizing within it.

**Measured.** Shared rails give 20 overlapping pairs; interleaved at an offset
of 5 or 8, zero. Segments per edge rise from 3.85 to 4.15 — the one extra jog.
Sweeping the offset from 2 to 30 leaves no shared rails at any value; offsets 10
and 30 leave a couple of collinear pairs, attributable to routing noise. The
default of 8 is a measured value, not a free parameter.

**It is a placement change, not a routing one.** This is why it lives outside
the engine adapters, and why stock MSAGL suffices with no custom router.

**It is a special case.** It relies on each rail carrying exactly one edge per
gutter, which sorting networks give and arbitrary graphs do not. Fan-out,
skip-level and intra-stage edges break it. Do not apply it to an arbitrary graph
and expect zero overlaps; the general form is virtual lanes — one extra rail per
concurrent rail switch.

### 5.4 Exact segment conversion

The adapter originally read MSAGL's route by sampling the curve and keeping
mid-arc points as corners, which drifted every corner by up to 1.3px: the
drawing looked subtly non-orthogonal even though MSAGL's own output was exact.

It now walks the segment list and reconstructs each corner from its straight
neighbours. Zero drift, and average segments per edge fell from 4.15 to 2.90.

This also corrected an earlier finding: raising edge separation appeared to buy
bends, but that was a resampling artefact. With exact geometry the knob does
nothing.

### 5.5 Known limitation — no channel capacity

MSAGL does not distribute routes across an open channel. On bitonic-8 it packs
six vertical runs into 14px of a 238px gutter, and stacks two at the same x. No
routing parameter changes this — edge separation and padding are inert on this
graph. It is not a tuning problem: the router has no notion of channel capacity.

### 5.6 Open — performance at scale

The measured case is 24 boxes and 40 edges. A real microarchitecture dump is much
larger. MSAGL's own C# source falls back to straight-line routing above 2000
nodes. A scale probe is deferred.

### 5.7 Planned — interface backbone routing

An interface is a set of related signals travelling together — an AXI write-
address channel carrying address, length, size, burst, valid and ready, for
instance. Drawn as individual wires they are visual noise; drawn as a single
line they lose their members.

The proposed treatment routes the **backbone first**, as one thick
obstacle-avoiding path, and docks the members onto it:

1. Compute the backbone route, thick and obstacle-avoiding.
2. For each source cluster, find the nearest point on the backbone — its entry.
3. For the target, find the nearest point on the backbone — its exit.
4. Route each member as two short hops: source to entry, exit to target.

The interface needs a record of its own alongside the geometry: an id, its
member signals, the backbone path, and the entry and exit points. There is no
representation for any of that in the geometry document today.

This is the visual form of S5 and S5b. Not implemented.

### 5.8 Planned — routing we expect to implement

Consistent with § 1: no mature library does orthogonal routing into fixed nodes
with ports, in TypeScript, Python, Rust or C#. The only C# option is MSAGL
itself; libavoid has the right pin model but is C++ and therefore ruled out. So
the choice is genuinely to keep MSAGL or to build.

The classic channel router is roughly 200 lines and entirely textbook:

- **Left-edge algorithm** (Hashimoto & Stevens, 1971) — track assignment. Treat
  each horizontal wire span as an interval, sort by left end, scan tracks and
  drop each interval into the first track with no overlap. Greedy and optimal
  for the acyclic case.
- **Vertical constraint graph** — ordering. Where two wires share a column, the
  one whose pin is on top must take the upper track. Encode these as a DAG; the
  track assignment must respect a topological order of it. Left-edge plus VCG is
  the full classic router.
- **A cyclic VCG is the swap-pair impossibility.** A comparator pair produces a
  two-cycle: each wire's pin ordering demands it be above the other. A cyclic
  VCG has no valid track assignment — the algorithm reporting that the layout is
  unroutable as authored, rather than a bug.
- **Doglegs are the fix.** Break a cyclic wire into two segments on different
  tracks joined by a vertical jog. This is the general form of rail
  interleaving: interleaving is the special case where one extra lane per port
  row suffices.

The failure mode is therefore a named, documented condition with a named,
documented fix — a materially better position than inventing corridor
heuristics.

**Acceptance criterion for any replacement router — fan-out bundling.** MSAGL
routes a fan-out well once it is expanded into one edge per reader, because all
the expanded edges share the same source port: they leave from one point and the
common initial stretch is bundled, so the fan-out reads as a single line that
splits. Shared *ports* are good, which is the opposite of the shared-*rail*
problem. Any replacement must preserve this — edges sharing a source port must
not be split into divergent routes from the port.

<!-- SRC: viz_steps.md G3, § (untitled G-thread preamble); worklog.md § 5.16 -->

## 6. Grouping and Overlays

Containment is strictly hierarchical — one parent per node — so intersecting
groups cannot be expressed as containment.

Group membership is therefore a **presentation-layer overlay**: hulls or tinted
regions drawn behind positioned nodes, computed after layout and independent of
containment. Overlays never affect geometry.

The fallback, where true overlapping membership proves too costly, is region
decomposition — `X-only`, `X∩Y`, `Y-only` — with each node in exactly one
region. For the decomposed bands to read as continuous, the regions must be
*placed* in that order, adjacent, which requires authored placement.

<!-- SRC: requirements-viz.md § S8, § S10; viz_steps.md G1 -->

## 7. Entity Model and Identifiers

### 7.1 Current defect

Composite ids are stringly-typed. A port id is built by formatting
`unit::dir::signal` and looked up by rebuilding the same string. The trio is the
actual identity, but it exists only as a formatting convention shared between two
functions, and drift between them fails silently — the lookup falls through to a
node-id fallback with no warning.

Edges have the same problem: the trio of writer, reader and signal is the
identity, but after the graph is built it survives only as strings smuggled
through untyped property bags.

### 7.2 Planned — typed entity model

Four entities, each with a primary id and secondary references:

| Entity | Id | Secondary |
| --- | --- | --- |
| Unit | `unit_id` | in/out signal lists, children |
| Signal | `signal_name` | writer id, reader ids |
| Port | `(unit, dir, signal)` | — |
| Edge | `(writer, reader, signal)` | references to its two ports |

Composite ids become first-class — `PortRef` and `EdgeRef` — with the string form
derived only at the ELK boundary, since ELK insists on string ids. Everywhere
else the structured reference is passed.

Three existing problems share this root cause: the animation layer sniffs a CSS
class to recover latency, reading presentation to recover semantics; the renderer
smuggles signal and latency through property bags that come back as `unknown`;
and a typed edge record is already half-built but unconsumed.

**Port role.** A comparator's two inputs are not interchangeable, but a port is
identified purely by `(unit, dir, signal)` — there is no slot or role field. A
`role` field, or an ordered port index, is added with this refactor. The
min/max colour-coding of a comparator's outputs depends on it: the distinction
lives in the comparator, not the edge.

**Forward compatibility.** This interacts with signals-as-nodes (S6). If a signal
becomes a node it needs its own id and box, and an edge trio becomes two edges
through a junction. Modelling Signal as a first-class entity now makes that
transition cheap.

### 7.3 Boundary validation

Internal code should trust its own types rather than guarding at every recursive
helper. Validation and normalisation happen **once**, where the data crosses from
Python — every node has a children array, never a missing key — after which all
downstream iteration is safe.

The silent endpoint fallback should warn: that fallback firing is precisely the
signal of drift between the Python-side signal lists and the edge reader ids.

<!-- SRC: DEFERRED_entity_model_refactor.md § The core defect, § Ari's proposed entity model, § Three existing smells, § Likely concrete shape of the fix, § Forward-compatibility note, § Also noted while reading elk-graph.ts, § Port role gap -->

## 8. Rendering

`src/render.ts` draws from a `PositionedGraph` plus a domain side-car;
`src/animate.ts` animates over the same geometry.

**Paint order** is computed by the geometry helper, so compound containers are
drawn behind their children.

**No signal nodes today.** Signals are lines, not boxes. Two consequences: a
signal with no writer produces no edge and is invisible, and fan-out to N readers
is drawn as N parallel duplicate lines rather than one branching wire. This is
acceptable under the current requirements — S3 asks for fan-out, not junction
rendering — and S6 would fix both properly.

### 8.1 Known label defects

Four observed while reviewing rendered output. All concern labels, and all are
open.

| # | Defect | Direction |
| --- | --- | --- |
| V1 | A compound's label overflows its rectangle | Give the compound node a real label in the layout document and use the engine-computed label position, rather than a hardcoded offset |
| V2 | Edge labels sit *on* the edge line rather than above it | Offset the label perpendicular to the segment, and give it a background rectangle or a stroke halo so the line does not run through the text |
| V3 | On long edges, one mid-edge label is hard to associate with either endpoint | Place two label instances at a fixed arc length from each end — say 12% and 88% along the path — instead of one at the midpoint. Only duplicate above a path-length threshold, or short edges become cluttered |

V1 and V2 are small. V3 is harder, and interacts with V2 since both are label
placement, and with the entity model: the label should come from a typed edge
record rather than being read out of the raw layout structure.

All three are blocked on the same gap — **labels are not yet part of the
geometry document** (§ 2.2), so there is nowhere for a computed label position
to live.

<!-- SRC: DEFERRED_entity_model_refactor.md § Visual / interaction defects (V1-V3) -->

### 8.2 Residual coupling

A domain type still lives in an ELK-named module for
historical reasons. Moving it to a neutral module leaves the renderer importing
only geometry and domain types, with zero ELK imports, and keeps the ELK adapter
modules the only ELK-aware code.

<!-- SRC: viz_steps.md G1, G2, G2b; DEFERRED_entity_model_refactor.md § Also noted while reading elk-graph.ts -->

## 9. Alternative Rendering Modes

### 9.1 Planned — track-based mode

Some diagrams are not node-and-port graphs. A sorting network is best drawn as
horizontal tracks, one per value, with comparators as vertical connectors between
two tracks. The requirement is S12.

Two implementation approaches were sketched, both building the track model out of
the existing box, port and edge renderer:

**A — rows as tracks, comparators as vertical connectors.** A dense, fully
regular grid of boxes: one box per track row and column, including pass-through
columns, so that every track is continuous. Each box has exactly one left-in and
one right-out port, so data flows strictly horizontally along its row — the row
*is* the track and never jogs. A comparator is a vertical connector between the
two boxes, in the same column, whose tracks it compares: both receive their
horizontal input, and the connector carries the swap.

**B — comparators as boxes on invisible inter-track rows.** As A, but the
comparator is a real visible box rather than a bare connector. Between every
pair of visible track rows sits an invisible row; where a column needs a
comparator, a comparator box is placed on the invisible row at that column. The
two pass-through boxes on the real track rows feed their values into it, and it
returns them either straight or crossed.

B's advantage over A is that the comparison lives in **one visible object**,
matching how people think of a comparator — a thing that takes two values and
swaps them or does not — rather than splitting that logic across two boxes.

**Open for B:** with distant tracks, which invisible row does the comparator box
sit on, and how do the feed lines reach it across the intervening tracks?

Both are implementable on the current box, port and edge renderer and need no
purpose-built track primitive. They are the pragmatic route to a track *look*
before a from-scratch track renderer, which remains the eventual target: a
different renderer sharing the trace and animation machinery but not the node,
port and edge layout.

**Interim status.** The box model is in place and usable. Its remaining wire
jogging for distant-track comparators is inherent to the model and is what a
track mode removes. No further effort should go into making the box model
resemble a track diagram.

<!-- SRC: viz_reqs_addendum.md § S12 approaches A and B; requirements-viz.md § S12 -->

## 10. Rendering Enhancements

Recorded against the earlier ELK-only renderer. Several are now superseded by
the geometry document and the MSAGL path; the rest remain wanted.

| Item | Status |
| --- | --- |
| Label positions from the engine, rather than a computed edge midpoint | Wanted. Labels are not yet in the geometry document at all — § 2.2 |
| Ports as anchor points on node outlines, so multiple edges do not overlap at a node centre | **Done**, and now ours: § 5.2 |
| Auto-size the canvas to the layout | **Done** |
| Orthogonal edge routing, honouring exact bend points rather than smoothing them into splines | **Done** via MSAGL, with exact segment conversion: § 5.4 |
| Compound nodes for module hierarchy | **Done**; containment is in the geometry document: § 2.2 |
| Bus-width edge styling — stroke width proportional to signal width | Wanted. Needs bus-width metadata in the domain side-car |
| Pipe-style edges — hollow conduits with tokens moving along them, several in flight for a latency > 1 signal | Wanted, large. The animation substrate exists; the pipe rendering does not |

The two remaining items are both styling, which GDL does not carry today.

<!-- SRC: clockwork_viz_architecture.md § Renderer Implementation Roadmap R1-R7 -->

## 11. Known Limitations

| Limitation | Status |
| --- | --- |
| ELK cannot hold a clean grid | Expected mode-1/2 behaviour; authored placement is the answer |
| ELK ignores the documented force-node-order recipe | Expected-failure test against elkjs 0.11.1 |
| ELK produces fractional port rails — 56/3 = 18.667 | Cosmetic. Better to leave slack at the end of a face and keep ports on integer coordinates; resolves when ELK goes |
| MSAGL has no notion of channel capacity | Inherent; a self-implemented channel router is the answer |
| MSAGL performance above roughly 2000 nodes | Open; scale probe deferred |
| Rail interleaving works only where each rail carries one edge per gutter | By design; virtual lanes are the general form |
| Wire jogging for distant-track comparators in the box model | Inherent to the graph model; the track mode removes it |

<!-- SRC: viz_steps.md G3, G4, § Parked; requirements-viz.md § S12 -->
