# Clockwork Viz

## Deferred refactor: entity model & typed ids

Status: AGREED, DEFERRED. Do not do now. Revisit after we dump real
`topology_to_json()` output (see NOTES_FOR_ARI.md item A2) — the entity model
should be shaped by the real Python boundary data, not by invented fixtures.

---

### The core defect

Composite ids are **stringly-typed**. `outPortId()` builds
`"core.decode::out::instr"`; `endpoint()` reconstructs the same string to look
it up. The trio `(unit, dir, signal)` is the actual truth, but it exists only as
a *formatting convention shared between two functions*. Drift between them fails
silently (falls through to the node-id fallback, no warning).

Same story for edges: the trio `(writer, reader, signal)` is the identity, but
after `buildElkGraph` it survives only as strings smuggled through untyped
`properties: Record<string, unknown>` bags.

### Ari's proposed entity model

Three entities, each with a primary id + secondary refs:

- **Unit** — id: `unit_id`. Secondary: in/out signal lists, children.
- **Signal** — id: `signal_name`. Secondary: writer id, reader ids.
- **Port** — id: trio `(unit, dir, signal)`.
- **Edge** (flattened signal) — id: trio `(writer, reader, signal)`.
  Secondary: refs to its two ports.

Make the composite ids first-class:

    interface PortRef { unit: string; dir: Direction; signal: string; }
    interface EdgeRef { writer: string; reader: string; signal: string; }

Derive the string form (`portKey(ref)`) ONLY at the ELK boundary, since ELK
insists on string ids. Everywhere else, pass the structured ref.

### Three existing smells that share this root cause

1. **`animate.ts` sniffs a CSS class to recover latency**
   (`el.classList.contains("cw-edge--wired")` → latency 0). Reading
   *presentation* to recover *semantics*. Should look up the real latency from
   a typed edge record.

2. **`render.ts` smuggles `signal`/`latency` through `properties` bags**, which
   come back out as `unknown` and get cast.

3. **`buildElkGraph` returns `drawEdges` but nobody consumes it** (only the test
   uses `expandEdges` directly). It's the half-built version of exactly the
   typed lookup that would fix (1) and (2).

### Likely concrete shape of the fix

Keep a parallel typed lookup — e.g. `Map<string, DrawEdge>` keyed by ELK edge
id — so downstream code (render, animate, click handling) reads structured data
instead of untyped `properties`. This is what `drawEdges` is already
half-positioned to become. The `properties` bags then mostly disappear.

### Forward-compatibility note

This interacts with **S6 (signals-as-nodes)**. If a signal becomes a node, the
Signal entity needs its own id and box, and an `EdgeRef` trio becomes two edges
through a junction. Modelling Signal as a first-class entity with an id now
(rather than a mere edge label) makes that transition cheap.

### Also noted while reading elk-graph.ts

- **No signal-nodes today.** Signals are lines, not boxes. Consequences:
  a signal with no writer produces no edge (invisible), and fan-out to N readers
  is drawn as N *parallel duplicate lines*, not one branching wire. Acceptable
  under current reqs (S3 says "fan-out", not "junction rendering"); S6 would fix
  both properly.
- **`endpoint()` fallback is silent.** If a port id isn't found it quietly
  attaches to the bare node id. Should `console.warn` — that fallback firing is
  exactly the signal of Python-side drift between `read/write_signal_names` and
  edge `reader_ids`.
- **Guards vs boundary validation.** Internal code should trust its own types
  (no `if (n.children)` in every recursive helper). Instead validate/normalize
  ONCE where `graph_data` crosses from Python — ensure every node has
  `children: []`, never a missing key. Then all downstream iteration is safe.

---

## Visual / interaction defects found after the LCA + paint-order fixes

Status: DEFERRED. Found by inspecting the rendered graph in the browser once
edges were correctly anchored to ports. None of these are correctness bugs in
the layout; they are rendering and interaction polish.

### V1 — compound label overflows its rectangle (small)

The "core" label sits at a hardcoded offset inside the compound rect
(`render.ts`: `.attr("x", 10).attr("y", 22)`), and the leading letter overlaps
the rect's outline. The compound's top padding
(`"elk.padding": "[top=36,...]"` in `elk-graph.ts`) reserves the space, but the
label is positioned by hand rather than by ELK.

Two possible fixes:

- quick: nudge the hardcoded x/y until it clears the stroke.
- proper: give the compound node an ELK **label** and use the ELK-computed
  label position (this is requirement R1, already done for *edge* labels but
  not for compound/node labels). Needs `elk.nodeLabels.placement` configured.

The proper fix is preferable — hardcoded offsets break as soon as padding,
font size, or stroke width change.

### V2 — edge labels sit ON the edge line, not above it (small)

The arrow passes *through* its own label. Currently `renderEdges` draws the
label text at the ELK-computed label position with no offset and no background.

Options (probably combine):

- offset the label perpendicular to the edge (above a horizontal segment).
- give the label a background rect / `paint-order: stroke` halo so the line is
  masked behind the text.
- configure ELK's edge-label placement options
  (`elk.edgeLabels.placement`, `elk.edgeLabels.inline`) so ELK reserves space
  for the label rather than putting it on the wire.

### V3 — repeat edge labels at BOTH ends of long edges (harder)

With many edges, and some very long (e.g. the `pc` feedback edge wrapping the
whole graph), a single mid-edge label is hard to associate with its endpoints.

Desired: show the signal name near the START of the edge and again near the
END, so you can identify a wire from either side without tracing it.

Implementation sketch: we already have the full point list for each edge
(`edgePoints(section)`). Place two label instances at a fixed arc-length from
each end (e.g. 12% and 88% along the path via `getPointAtLength`), rather than
one at ELK's midpoint. Needs care to avoid clutter on SHORT edges -- probably
only duplicate the label when the path length exceeds some threshold.

Interacts with V2 (both are about label placement) and with the entity-model
refactor (the label should come from a typed edge record, not from
`edge.labels[0].text`).

### I5 — ports are not clickable / do not show in the detail panel

Clicking a port square does nothing. Currently only `g.cw-node` and
`g.cw-edge-group` have click handlers (`render.ts`); the port `<rect
class="cw-port">` is drawn *inside* the node's `<g>`, so a click on a port
bubbles up and is reported as a click on the NODE, not the port.

Wanted: clicking a port selects that port and shows it in the detail panel --
i.e. "port `instr` (in) on `core.decode`".

This is a natural place to use the entity model from this document: the port
already knows its trio `(unit, dir, signal)`. Give the port rect its own click
handler with `ev.stopPropagation()` and emit a `PortRef` to the host.

Requirement note: this extends I1 ("clickable everything") -- the original reqs
say modules and signals; ports were not called out but clearly belong.

---

## ELK ordering findings (prerequisite probe for the bitonic-sort example)

Established by test/elk-ordering.test.ts (elkjs 0.11.1):

- No edges -> ELK preserves declaration order exactly.
- Edges create crossing pressure -> ELK reorders nodes to straighten wires.
- The documented "force node model order" recipe
  (considerModelOrder.strategy=NODES_AND_EDGES + forceNodeModelOrder=true +
  crossingMinimization.strategy=NONE + greedySwitch.type=OFF) does NOT enforce
  order in this build. Captured as an `it.fails` test; will flip to passing if a
  future elkjs version fixes it.
- Comparator networks: ELK's natural wire-straightening already yields canonical
  track order for comparators and outputs WITHOUT forcing. Only inputs feeding a
  SHARED comparator get swapped within the pair.

### Consequence for the bitonic example (step 5) — UPDATED

SUPERSEDED by the RESOLVED section below. We CAN pin node positions via
INTERACTIVE strategies (see "RESOLVED — node placement IS controllable").
For bitonic: author each comparator's x/y so tracks are horizontal and stages
are left-to-right, use distinct FIXED_SIDE ports (a/b in, hi/lo out), and let
ELK route. Natural layout is the fallback for topology dumps, not the mechanism
for authored diagrams.

### OPEN QUESTION (probe before step 5 IF needed)

Can port order WITHIN a side be pinned? Candidate options:
  elk.layered.considerModelOrder.portModelOrder = true
  +
  port declaration order on the node.
Only investigate if the bitonic example visibly swaps input pairs in a way that
breaks the "watch values move along tracks" affordance. Otherwise leave it.

### Port "role" gap (surfaced by bitonic naming)

A comparator's two inputs are NOT interchangeable (a vs b), but our model
identifies a port purely by (unit, dir, signal) -- there is no "slot/role"
field. The bitonic example needs a/b/hi/lo roles distinct from the signal name.
Add a `role?: string` (or ordered port index) when we do the entity-model
refactor.

---

## RESOLVED — node placement IS controllable via ELK (INTERACTIVE strategies)

Status: RESOLVED. The earlier conclusion ("serious limitation, ELK reshuffles
nodes") was correct about ONE mechanism (`forceNodeModelOrder`) but WRONG as a
general claim. A different mechanism works: **INTERACTIVE layout driven by input
coordinates**. We CAN preserve an authored arrangement AND keep ELK's routing.

Established by test/elk-interactive-placement.test.ts (elkjs 0.11.1).

### The working recipe

    elk.algorithm                             = layered
    elk.direction                             = RIGHT        (or as desired)
    elk.edgeRouting                           = ORTHOGONAL
    elk.layered.layering.strategy             = INTERACTIVE  -> X controls LAYER
    elk.layered.nodePlacement.strategy        = INTERACTIVE  -> Y controls position
    elk.layered.crossingMinimization.strategy = INTERACTIVE  -> Y controls WITHIN-LAYER ORDER

Author each node's input x/y. Then ELK:

- assigns LAYERS by X (nodes at similar X share a layer),
- preserves WITHIN-LAYER vertical ORDER by Y (verified exact across three
    different input arrangements: s0,s1,s2 / s2,s1,s0 / s1,s0,s2),
- STILL routes edges orthogonally (verified: produces sections + bend points).

So it is the "own the placement, ELK routes" architecture -- achieved THROUGH
ELK, not around it. No need to drop ELK or hand-roll a router.

### Confirmed dead ends (do NOT waste time here again)

- `forceNodeModelOrder` recipe (considerModelOrder=NODES_AND_EDGES +
  forceNodeModelOrder=true + crossingMinimization=NONE + greedySwitch=OFF):
  does NOT lock order in 0.11.1. See test/elk-ordering.test.ts (it.fails case).
- `algorithm=fixed`: KEEPS node positions but produces NO edge routes
  (no sections). Under POLYLINE/SPLINES it THROWS
  "The edge needs to have exactly one edge section. Found: 0". Not usable as a
  router. INTERACTIVE is the mechanism, not `fixed`.

### Gotcha that caused a false negative during probing

INTERACTIVE assigns layers by X. If a test/graph has edges that pull nodes into
DIFFERENT layers than intended, reading "within-layer order" by Y across a
scrambled set is meaningless -- the nodes are not in the same layer. To test or
reason about within-layer order, ensure the nodes are genuinely in ONE layer
(same resulting x) and that no edge forces a re-layering. (A malformed test that
ignored this produced a spurious "INTERACTIVE isn't an absolute lock" reading;
the clean test shows it IS exact.)

### What this unblocks

- Author's arrangement requirement: SATISFIED (datapath order, pipeline
  direction, floorplan all authorable via input coordinates).
- S10 (stable layout): compute positions once, hand them to ELK, reuse on
  re-render.
- S8 (overlap ordering): place `X-only | X∩Y | Y-only` in authored order so
  groups read as contiguous bands.
- Bitonic example (step 5): comparator/track order is enforceable.

### Consequence for the data model

Nodes may carry OPTIONAL authored coordinates. When present -> INTERACTIVE
strategies honor them. When absent -> fall back to ELK automatic placement.
"Preserve my arrangement" becomes opt-in per node/subtree, exactly as the
earlier design-implication note anticipated.

### Still open (minor, probe only if needed)

- Port order WITHIN a node side (considerModelOrder.portModelOrder + port
  declaration order). Not yet tested. Investigate only if a real example shows
  input pairs swapping in a way that matters.
