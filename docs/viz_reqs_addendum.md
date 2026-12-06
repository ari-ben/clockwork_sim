# Clockwork Viz — Requirements Addendum

New requirements raised after the original `docs/viz_reqs.md` (which defines
S1–S7, D1–D3, I1–I4). File these against that scheme. IDs continued below.

---

## S8 — Overlapping / intersecting node groupings (NEW, hard)

A node may belong to MORE THAN ONE group, and groups may intersect: node `a`
is in group `X` and also in group `Y`, where X and Y are not nested.

Distinct from S2 (module hierarchy), which is a strict tree — exactly one
parent per node. This is set membership, not containment.

**Hard constraint with ELK.** ELK compound nodes are strictly hierarchical: a
node lives in exactly one parent. Intersecting groups CANNOT be expressed as
ELK compounds. Options to explore later:

- draw group membership as an OVERLAY (hulls / tinted regions behind nodes)
    computed after layout, independent of ELK's containment. Groups become a
    rendering concern, not a layout concern.
- convex-hull / bubble-set style visualization over positioned nodes.

This interacts with the node-placement decision. UPDATE: placement control is
now CONFIRMED possible via ELK INTERACTIVE strategies + authored input
coordinates (see DEFERRED_entity_model_refactor.md, "RESOLVED — node placement
IS controllable", and test/elk-interactive-placement.test.ts). So we DO own the
node coordinates and CAN place `X-only | X∩Y | Y-only` regions in authored order
and/or draw arbitrary group hulls over positioned nodes.

Priority: TBD (Ari to set).

## S9 — Generic pivot-table element (NEW)

A reusable table primitive with changing values and per-cell styling
(colors etc.), that can be:

- rendered standalone, AND
- attached to / embedded within a graph node.

Related to but broader than S7 (data-structure-in-a-node, e.g. ROB). S7 is a
specific in-node structure; S9 is a GENERIC, reusable, independently-placeable
table element that can ALSO attach to the graph (e.g. inside a node).

Should animate value/color changes over cycles (ties to D2/D3).

### S9a — Data-structure widget AS A NODE inside its unit (refinement)

The most wanted concrete form of S9: wrap a data structure (typically a
pivot-table-like display) as a NODE living INSIDE its owning unit — e.g. a ROB
table inside the reorder-buffer unit, a scoreboard inside issue, a
reservation-station table inside the scheduler.

This is the COMPOSITION of three requirements that none of them states alone:

- S9 supplies the generic, reusable table primitive,
- S7 supplies "a data structure rendered inside a node",
- step 8 (dynamic) supplies retention + transitions.

Behaviour wanted: older values are RETAINED (not blanked) and changes animate
as nice transitions rather than jumps — so you can see what changed and what it
was before.

Layout implications (settled by the geometry work):

- "As a node" means it PARTICIPATES IN LAYOUT: it has a size, it sits inside a
  parent, and it is an OBSTACLE for edge routing.
- This is a clean fit, not a special case: MSAGL's router is natively
  containment-aware (verified in test/router-comparison.test.ts — an edge from
  an inner box may cross its own container's boundary, while edges outside must
  not intrude). So a table-node is just a node with a special RENDERER; the
  geometry type carries parent/child and everything else follows.

OPEN QUESTION (decide when implementing): does a table-node have PORTS?
If a wire can terminate on a specific entry ("this instruction is written to ROB
slot 5"), the table needs ports and entries become addressable entities.
Otherwise wires terminate on the owning unit and the table is purely
presentational. This affects the entity model (see
DEFERRED_entity_model_refactor.md).

Priority: TBD (Ari to set).

## S5 (existing) — signal grouping / bundling

Ari's "group signals" requirement is essentially the existing **S5 — Signal
bundling** ("group related signals visually, e.g. data + valid + backward-ready
as a bus/bundle", priority Should). NOT new — cross-reference S5. Confirm
whether Ari's intent matches S5 or extends it (e.g. collapsible bundles,
named groups spanning multiple writer/reader pairs).

---

## Cross-cutting note

S8 (overlapping groups) and node placement are linked: owning node positions
makes arbitrary group overlays (S8) and precise element attachment (S9) much
easier. UPDATE: placement IS now resolved — ELK INTERACTIVE strategies +
authored coordinates give us owned, controllable positions WITH routing intact
(see DEFERRED_entity_model_refactor.md "RESOLVED" section). So the coordinate
space is ours; S8/S9/S10/S11 can build on that.

---

## S10 — Stable layout with presentation as a separate pass (NEW, architectural)

**Principle: compute layout ONCE, then treat visibility / emphasis / grouping
as a presentation pass over FIXED coordinates. Never re-layout to filter.**

### Use cases

1. **Partial views.** The full graph is often too big, or the user wants to
   consider a few options / aspects. They should render the full graph, keep
   that layout, and then SELECT what is shown vs hidden vs greyed — not switch
   to a smaller graph and get a different layout.
2. **Focus / dimming (existing I3).** Grey out or hide elements to focus on a
   module or signal path. Only useful if the underlying layout stays put.
3. **Group selection (S8a).** "Show all of X" = choose which nodes are
   emphasized/visible. Same operation as a partial view.
4. **Comparing aspects.** Toggle between different overlays/annotations on the
   SAME positioned graph (e.g. show latencies, then show bus widths, then show
   a group boundary) without anything moving.

### Why layout must be stable

Re-running layout on a changed node set produces a DIFFERENT arrangement
(fewer nodes → different crossing solution → nodes jump). This destroys the
user's spatial memory ("the ROB was over there") and makes exploration
disorienting. Layout stability is therefore a first-class requirement, not a
nicety.

### Consequence: separate LAYOUT from PRESENTATION

- **Layout pass** (once): compute node positions + edge routes for the FULL
  graph. Expensive, deterministic, cached.
- **Presentation pass** (many, cheap): given fixed geometry, decide per element
  what is visible / hidden / dimmed / highlighted / grouped. Pure styling +
  show-hide. No geometry recomputation.

This unifies I3 (dimming), S8a (group selection), partial views, and
aspect-comparison into ONE mechanism: a visibility/style layer over frozen
coordinates.

### Interaction with S8 overlaps and the intersect "hack"

The region-decomposition hack for overlapping groups (S8a) needs layout
control to look right:

- Decompose overlapping groups X, Y into disjoint regions: `X-only`,
  `Y-only`, `X∩Y`. Each node lives in exactly one region → satisfies ELK's
  one-parent rule.
- The `X∩Y` region is its OWN compound. Selecting group X = union of regions
  {`X-only`, `X∩Y`}; selecting Y = {`Y-only`, `X∩Y`}. Membership math is exact.
- BUT for the bands to READ as continuous, the regions must be PLACED in order:
  `X-only` | `X∩Y` | `Y-only` adjacent, so "X" looks like one contiguous band
  with the intersection on the seam. ELK won't do this ordering on its own →
  needs placement control (the node-layout / ELK-as-router-only decision).

Motivating real example: in an OOO machine, the **RENAME** stage is the exact
in-order → out-of-order transition, so it belongs to BOTH "front pipe" and
"mid pipe" groups. Placed as `front-only | front∩mid(RENAME) | mid-only`, the
intersection sits on the seam — which is ALSO physically true (the transition
happens inside RENAME). Visualization and hardware reality coincide.

### Convergence

S10 (stable layout), S8 (overlaps), I3 (dimming), partial views, and the
node-placement limitation ALL push the same architectural direction:
**own the layout, compute it once, and make presentation a separate,
cheap, geometry-preserving pass.** This is the strongest cumulative argument
for owning the layout via ELK INTERACTIVE placement (authored coordinates +
routing) — now CONFIRMED viable (test/elk-interactive-placement.test.ts): we can
control AND freeze coordinates, and only re-route/re-style, never re-place.

Priority: TBD (Ari to set) — but likely foundational, since I3 (Nice-to-have)
and S8/partial-views depend on it.

---

## S11 — Focus with compaction (mental-map-preserving re-layout) (NEW, deferred)

Refines S10. S10 keeps layout frozen and filters by visibility. But hiding a
large element leaves a hole: if `a,b,c,d` sit inside `X` and the user hides `d`
to focus on `a,b,c`, and `d` occupied a big region, then `a,b,c` are left
marooned around empty space. Showing the survivors in the *exact* frozen layout
is uncomfortable when the hidden thing was large.

### The tension

Two goals that directly conflict:

- **Stability** (S10): don't move things; preserve the user's spatial memory.
- **Compactness**: don't waste screen space on hidden elements.

You cannot fully have both. Pure-hide maximizes stability but wastes space;
fresh re-layout maximizes compactness but scrambles the mental map.

### This is a known, studied problem

In graph drawing this is **"preservation of the mental map"** (Misue, Eades,
Lai, 1995) and the broader field of **dynamic / online graph layout**: changing
a layout while keeping it *recognizably related* to the previous one. Standard
objectives: minimize node displacement, preserve **orthogonal ordering** (if A
was left of B, keep A left of B), preserve relative positions / topology. You
may move things, but minimally and monotonically. The same problem appears as
**"stable treemaps"** in the treemap literature.

### Solution spectrum (increasing power and cost)

1. **Pure hide** (S10 as written). Max stability, wastes space. Fine when
   hidden things are small/sparse.
2. **Collapse to placeholder.** The hidden element becomes a small stub that
   still occupies *a* spot, so neighbours barely move but most of its space is
   reclaimed. Everyday version: tree collapse / code folding. Likely the
   pragmatic sweet spot.
3. **Constrained, animated re-layout.** Actually recompute, but constrain the
   new layout to minimize displacement from the old, and ANIMATE the transition
   so the eye tracks what moved. Best result, most complex. NOT a fresh
   independent layout run (which would scramble everything — the exact thing
   we are avoiding).
4. **Focus + context / fisheye / semantic zoom / degree-of-interest (DOI).**
   Never remove `d`; shrink/distort it so `a,b,c` get room while `d` stays
   present as compressed context. Powerful but a bigger UI commitment and can
   be disorienting in its own way.

### Refinement to S10

S10 should NOT claim layout is *immutable*. Layout is **stable by default**,
with an OPTIONAL compaction mode for the large-hidden-element case. That
compaction is a *constrained, animated, mental-map-preserving* re-layout —
started from the previous positions and perturbed minimally — not a fresh run.

### Still needs owned coordinates

A minimal-displacement re-layout must start from the *previous* positions and
perturb them. A black-box "lay this out from scratch" call cannot do that. So
S11 reinforces the same architectural direction as S8/S10/node-placement:
own the coordinates. It does not contradict "own the layout" — it requires it.

Priority: TBD (Ari to set) — deferred; more advanced than S10. Start with
options 1–2 (hide, collapse-to-placeholder); options 3–4 are later.

---

## S12 — Track-based rendering mode for flow/network diagrams (NEW)

Status: NEW, deferred. Surfaced by the bitonic-sort example (step 5).

### The problem it addresses

Some diagrams are NOT naturally node-and-port graphs. A sorting network is the
clearest case: it is best drawn as **horizontal tracks** (one per value/wire)
with **comparators as vertical connectors** that swap/replace the two values
riding on the two tracks they join. The value continues HORIZONTALLY along its
track; a comparator is a switch between two tracks, not a box with output ports.

Forcing this into the compound/port/edge graph model (comparator = box with
EAST hi/lo output ports) has one FUNDAMENTAL consequence in the bitonic example:

- There are no persistent tracks. A value's on-screen position is just wherever
  its current comparator box sits, so a value moving from a box in one grid row
  to a box in a different row means the WIRE moves between rows. Comparators
  spanning distant tracks (e.g. 0↔4) therefore have wires that JOG between rows.
  The wire IS the value's path, and it is diagonal/jogging by nature. In a true
  track drawing the two outputs simply CONTINUE on their two horizontal tracks
  with no routing at all.

NOTE — two things that are NOT reasons for S12 (both already resolved in the box
model, do not conflate):

- Comparator bunching: was a fixture-placement bug (midpoint placement); fixed
    by placing each box on its lower track row → regular grid.
- Up-and-over routing escape: was a separate ELK option bug
    (nodePlacement=INTERACTIVE breaking cross-compound routing); fixed with
    BRANDES_KOEPF. Nothing to do with box-vs-track.
S12 is motivated ONLY by the inherent jogging above and by value-tracking
legibility (you cannot easily follow a value's journey when its path jogs
between arbitrary grid rows; on a persistent track you can).

### The better approach (to build later)

A dedicated **track-based rendering mode**:

- Tracks = horizontal lines, one per wire/value, at fixed y.
- A comparator = a vertical connector at a given x joining two tracks; it
  visually swaps/relabels the two values (min goes to one track, max to the
  other) with NO up-and-over routing.
- Values animate by sliding horizontally along their track; a comparator is
  where two adjacent-in-time values may switch tracks.

This is a different renderer from the graph renderer, sharing the trace/
animation machinery but not the ELK node/port/edge layout. It relates to:

- S9 (generic reusable elements) — a "track lane" is such an element.
- The general theme that the graph-and-port model does not fit every diagram
  class; some need purpose-built visual modes.

### Interim (step 5, box model) — status

The box model is in place and usable: regular comparator grid (done), clean
cross-compound routing (done). Remaining box-model wire jogging for distant-track
comparators is inherent and left as-is; it is what S12 removes. Do NOT invest
further in making the box model look like a track diagram — that effort belongs
in the dedicated modes below.

### Implementation approaches for the track mode

Two hacks that build the track model out of the EXISTING box/port/edge renderer,
so no brand-new primitive is needed to start. Listed simplest first.

#### Approach A — rows as tracks, comparators as vertical connectors

1. A dense, fully-regular grid of boxes: one box per (track row, column). Every
   track has a box in every column (pass-through columns included), which keeps
   each track continuous.
2. Each box has exactly ONE left-in port and ONE right-out port, so data flows
   strictly HORIZONTALLY box→box along its row. The row IS the track; it never
   jogs.
3. A comparator is a VERTICAL CONNECTOR between the two boxes (in the same
   column) whose tracks it compares. Both boxes receive their horizontal input
   from the left; the connector carries the cross-information (each box needs
   both values); each box then computes its own result (one does min, the other
   max) and emits it horizontally to the right. So it is two-in / two-out with
   min on one track and max on the other — the comparator semantics — expressed
   as a vertical link plus per-box min/max.

TODO (crossing notation): a comparator connecting DISTANT tracks (0↔4) spans
intermediate rows, so its vertical connector visually crosses those rows' tracks
without connecting to them. Add the classic circuit-diagram "hop" — a small
half-circle jump-over at the crossing point — to denote "crossing, not
connecting". Apply wherever two lines cross without a junction.

#### Approach B — comparators as boxes on invisible inter-track rows (refinement)

Like A, but the comparator is a real VISIBLE BOX rather than a bare connector:

1. Keep the regular grid of track-row boxes (as in A), flowing horizontally.
2. Between every pair of visible track rows there is an INVISIBLE row. When a
   column needs a comparator between two tracks, place a comparator box on the
   invisible row at that column.
3. The two pass-through boxes A and B (on the real track rows for that column)
   feed their values INTO the comparator box; it does the compare and returns
   values to A and B — either straight (A→A, B→B, no swap) or crossed
   (A→B, B→A, swap).

The advantage over A: the comparison logic lives in ONE visible object (matching
how people think — "a comparator is a thing that takes two and swaps or not"),
rather than being split across boxes A and B.

Open question for B (distant tracks): where does a distant comparator's box sit
(which invisible row), and how do the feed lines from A and B reach it across
intermediate tracks — using the same "hop" crossing notation from A's TODO.

Both A and B are implementable on the current renderer (boxes, ports, edges) and
do not require the eventual purpose-built track primitive; they are the pragmatic
path to a track look before a from-scratch track renderer.

Priority: TBD (Ari to set).
