# Visualization Requirements

## 1. Target Environments

| # | Environment | Priority |
| --- | --- | --- |
| 1 | **Jupyter Notebook** — inline in VS Code or browser-based Jupyter | Must |
| 2 | **Standalone web application** — Solara wrapping AnyWidget | Must |
| 3 | **Embeddable component** — reusable in other contexts | Nice to have |
| 4 | **VS Code extension** — via the Webview API | Nice to have |

Environments 1 and 2 are both required; the numbering is not a build order. The
standalone webapp is being built first, because the renderer could not be
iterated on through a notebook round trip — see `architecture-viz.md` § 3.
Jupyter remains the environment the project is ultimately for.

Note that "inline in VS Code" means Jupyter hosted inside VS Code, which is
distinct from environment 4.

<!-- SRC: viz_reqs.md § Target Environments; clockwork_viz_architecture.md § Deployment Path; worklog.md § 4 (B3, B8) -->

## 2. Static Structure (S)

| ID | Requirement | Description | Priority |
| --- | --- | --- | --- |
| S1 | Module nodes with state | Modules are nodes displaying name, type and current internal state — a counter value, buffer contents | Must |
| S2 | Module hierarchy / nesting | Modules may contain sub-modules. Parent modules are shown as containers with children inside, over multiple nesting levels | Must |
| S3 | Directed signal edges | Signals are directed edges from writer to reader, including fan-out from one writer to several readers | Must |
| S4 | Cross-hierarchy signal routing | Signals may cross hierarchy boundaries — from module A directly into B.B1, a child of B | Must |
| S5 | Signal bundling | Group related signals visually — data, valid and backward-ready as a bus or bundle | Should |
| S5a | Collapsible bundles | A bundle may be collapsed and expanded | Nice to have |
| S5b | Interface backbone rendering | A bundle may be drawn as one thick path with its member signals docking on and off it, rather than as parallel wires | Nice to have |
| S6 | Signals as nodes | Signals may optionally be drawn as a distinct kind of node between writer and readers, rather than as pure edges, where this improves clarity for fan-out or bus display | Nice to have |
| S7 | Data structure visualization | Render internal data structures within module nodes — a reorder buffer as a table or queue with entries, head and tail pointers, and per-entry state | Should |

<!-- SRC: viz_reqs.md § Static Structure; viz_reqs_addendum.md § S5 (existing); worklog.md § 5.10 -->

### S8 — Overlapping / intersecting node groupings

Priority: Nice to have — conditional on implementation difficulty.

A node may belong to more than one group, and groups may intersect: node `a` is
in group `X` and also in group `Y`, where `X` and `Y` are not nested.

This is distinct from S2. Module hierarchy is a strict tree with exactly one
parent per node; this is set membership, not containment.

**Hard constraint.** Compound and containment models are strictly hierarchical
— a node lives in exactly one parent — so intersecting groups cannot be
expressed as containment. Two approaches:

- Draw group membership as an **overlay** — hulls or tinted regions behind
  nodes, computed after layout and independent of containment. Groups become a
  rendering concern rather than a layout concern.
- Convex-hull or bubble-set style visualization over positioned nodes.

**S8a — region decomposition (fallback).** Where true overlapping membership
proves too costly, decompose the overlapping groups into disjoint regions
`X-only`, `X∩Y`, `Y-only`. Each node then lives in exactly one region,
satisfying the one-parent rule, and `X∩Y` is its own compound. Selecting group
`X` is the union of `X-only` and `X∩Y`; selecting `Y` is the union of `Y-only`
and `X∩Y`, so membership arithmetic stays exact. See S10 for the placement
constraint this imposes.

<!-- SRC: viz_reqs_addendum.md § S8, § Cross-cutting note; worklog.md § 4 (A3), § 5.2, § 5.10 -->

### S9 — Generic pivot-table element

Priority: Should.

A reusable table primitive with changing values and per-cell styling, which can
be rendered standalone **and** attached to or embedded within a graph node.

Related to but broader than S7. S7 is one specific in-node structure; S9 is a
generic, reusable, independently placeable table element that can also attach
to the graph.

It should animate value and colour changes across cycles, which ties it to D2
and D3.

#### S9a — Data structure as a node inside its unit

Priority: Should, same as S9.

The most-wanted concrete form of S9: a data structure, typically a
pivot-table-like display, wrapped as a node living **inside** its owning unit —
a reorder-buffer table inside the reorder-buffer unit, a scoreboard inside
issue, a reservation-station table inside the scheduler.

This is the composition of three requirements that none of them states alone:
S9 supplies the generic table primitive, S7 supplies a data structure rendered
inside a node, and the dynamic requirements supply retention and transitions.

Behaviour wanted: older values are **retained** rather than blanked, and
changes animate as transitions rather than jumps, so a viewer can see both what
changed and what it was before.

**Layout implication.** "As a node" means it participates in layout: it has a
size, it sits inside a parent, and it is an obstacle for edge routing. This is
a clean fit rather than a special case — a table-node is a node with a special
renderer, and the geometry type already carries parent and child relationships.

**Open question**, to decide when implementing: does a table-node have ports?
If a wire can terminate on a specific entry — "this instruction is written to
ROB slot 5" — then the table needs ports and entries become addressable
entities. Otherwise wires terminate on the owning unit and the table is purely
presentational. This affects the entity model.

<!-- SRC: viz_reqs_addendum.md § S9, § S9a -->

### S10 — Stable layout, presentation as a separate pass

Priority: Must.

Compute layout **once**, then treat visibility, emphasis and grouping as a
presentation pass over fixed coordinates. Never re-layout in order to filter.

**Use cases.**

1. **Partial views.** The full graph is often too large, or the user wants to
   consider a few aspects. They render the full graph, keep that layout, and
   then select what is shown, hidden or greyed — rather than switching to a
   smaller graph and getting a different arrangement.
2. **Focus and dimming** (I3). Only useful if the underlying layout stays put.
3. **Group selection** (S8a). "Show all of X" is the same operation as a
   partial view.
4. **Comparing aspects.** Toggle between overlays on the same positioned graph
   — latencies, then bus widths, then a group boundary — without anything
   moving.

**Why stability is required.** Re-running layout on a changed node set produces
a different arrangement: fewer nodes give a different crossing solution, and
nodes jump. That destroys the user's spatial memory — "the ROB was over there"
— and makes exploration disorienting. Layout stability is a first-class
requirement, not a nicety.

**Consequence — separate layout from presentation.**

- **Layout pass**, once: compute node positions and edge routes for the full
  graph. Expensive, deterministic, cached.
- **Presentation pass**, many times and cheaply: given fixed geometry, decide
  per element what is visible, hidden, dimmed, highlighted or grouped. Pure
  styling and show-hide, with no geometry recomputation.

This unifies I3, S8a, partial views and aspect comparison into one mechanism: a
visibility and style layer over frozen coordinates.

**Interaction with S8a.** For the decomposed bands to read as continuous, the
regions must be *placed* in the order `X-only | X∩Y | Y-only`, adjacent, so
that `X` looks like one contiguous band with the intersection on the seam.
Automatic layout will not produce this ordering, so it requires authored
placement.

*Motivating example.* In an out-of-order machine the **RENAME** stage is the
exact in-order to out-of-order transition, so it belongs to both the front-pipe
and mid-pipe groups. Placed as `front-only | front∩mid(RENAME) | mid-only`, the
intersection sits on the seam — which is also physically true, since the
transition happens inside RENAME. Visualization and hardware reality coincide.

**Convergence.** S10, S8, I3 and partial views all push the same architectural
direction: own the layout, compute it once, and make presentation a separate,
cheap, geometry-preserving pass.

<!-- SRC: viz_reqs_addendum.md § S10; worklog.md § 5.1, § 5.2, § 5.10 -->

### S11 — Focus with compaction

Priority: Nice to have.

Refines S10. S10 keeps layout frozen and filters by visibility, but hiding a
large element leaves a hole: if `a,b,c,d` sit inside `X` and the user hides `d`
to focus on `a,b,c`, and `d` occupied a large region, then `a,b,c` are left
marooned around empty space.

**The tension.** Two goals conflict directly: stability, which preserves
spatial memory by not moving things, and compactness, which does not waste
screen space on hidden elements. Both cannot be had fully. Pure hiding
maximizes stability but wastes space; fresh re-layout maximizes compactness but
scrambles the mental map.

**A known problem.** In graph drawing this is *preservation of the mental map*
(Misue, Eades, Lai, 1995), within the broader field of dynamic or online graph
layout: changing a layout while keeping it recognizably related to the previous
one. Standard objectives are to minimize node displacement, preserve orthogonal
ordering — if `A` was left of `B`, keep it so — and preserve relative positions.
Things may move, but minimally and monotonically. The same problem appears as
*stable treemaps* in the treemap literature.

**Solution spectrum**, in increasing power and cost:

1. **Pure hide** — S10 as written. Maximum stability, wastes space. Adequate
   when hidden things are small or sparse.
2. **Collapse to placeholder.** The hidden element becomes a small stub that
   still occupies a spot, so neighbours barely move while most of its space is
   reclaimed. The everyday version is tree collapse or code folding. Likely the
   pragmatic sweet spot.
3. **Constrained, animated re-layout.** Recompute, but constrain the new layout
   to minimize displacement from the old, and animate the transition so the eye
   tracks what moved. Best result, most complex. This is not a fresh
   independent layout run, which would scramble everything.
4. **Focus and context** — fisheye, semantic zoom, degree-of-interest. Never
   remove the element; shrink or distort it so its neighbours gain room while
   it remains as compressed context. Powerful, but a larger UI commitment and
   capable of being disorienting in its own way.

Start with options 1 and 2; options 3 and 4 are later.

**Refinement to S10.** S10 does not claim layout is immutable. Layout is
*stable by default*, with an optional compaction mode for the
large-hidden-element case, and that compaction is a constrained, animated,
mental-map-preserving re-layout — started from the previous positions and
perturbed minimally — not a fresh run.

A minimal-displacement re-layout must start from the previous positions and
perturb them, which a black-box "lay this out from scratch" call cannot do. S11
therefore reinforces the same direction as S8 and S10 rather than contradicting
it: it requires owned coordinates.

<!-- SRC: viz_reqs_addendum.md § S11; worklog.md § 5.1, § 5.2, § 5.10 -->

### S12 — Track-based rendering mode

Priority: Nice to have.

Some diagrams are not naturally node-and-port graphs. A sorting network is the
clearest case: it is best drawn as **horizontal tracks**, one per value or
wire, with **comparators as vertical connectors** that swap or replace the two
values riding on the tracks they join. The value continues horizontally along
its track; a comparator is a switch between two tracks, not a box with output
ports.

**Why the graph model does not suffice.** Forcing this into the
compound/port/edge model has one fundamental consequence: there are no
persistent tracks. A value's on-screen position is wherever its current
comparator box sits, so a value moving from a box in one grid row to a box in
another means the wire moves between rows. Comparators spanning distant tracks
therefore have wires that jog between rows. The wire *is* the value's path, and
it is diagonal or jogging by nature. In a true track drawing the two outputs
simply continue along their two horizontal tracks, with no routing at all.

**Two things that are not reasons for S12**, both already resolved in the box
model and not to be conflated with it: comparator bunching, which was a
fixture-placement bug fixed by placing each box on its lower track row; and
up-and-over routing escape, which was a separate layout-option bug. S12 is
motivated only by the inherent jogging above, and by value-tracking
legibility — a value's journey cannot easily be followed when its path jogs
between arbitrary grid rows, whereas on a persistent track it can.

**The mode itself.**

- Tracks are horizontal lines, one per wire or value, at fixed `y`.
- A comparator is a vertical connector at a given `x` joining two tracks,
  visually swapping or relabelling the two values — minimum to one track,
  maximum to the other — with no up-and-over routing.
- Values animate by sliding horizontally along their track; a comparator is
  where two values adjacent in time may switch tracks.

This is a different renderer from the graph renderer, sharing the trace and
animation machinery but not the node, port and edge layout. It relates to S9,
in that a track lane is such a reusable element, and to the general theme that
the graph-and-port model does not fit every diagram class — some need
purpose-built visual modes.

**Interim status.** The box model is in place and usable. The remaining
box-model wire jogging for distant-track comparators is inherent and left as
is; it is what S12 removes. No further effort should go into making the box
model resemble a track diagram — that effort belongs in the dedicated mode.

<!-- SRC: viz_reqs_addendum.md § S12 (partial: implementation approaches → design-layout.md); worklog.md § 5.10 -->

## 3. Dynamic — Animation (D)

| ID | Requirement | Description | Priority |
| --- | --- | --- | --- |
| D1 | Signal data flow animation | Animate data tokens flowing along signal edges from writer to reader, showing propagation. For latency greater than 0, show the value in flight for the appropriate number of cycles | Must |
| D2 | Module state change animation | When a module's internal state changes — a counter increments, a buffer fills — animate the transition by highlight, colour change or value update | Must |
| D3 | Data structure state animation | Animate changes within data structures — a new entry added to a reorder buffer, an entry retired, a pointer advancing | Should |
| D4 | Value retention | A value at rest stays visible. A register holding a value across N cycles shows it held, rather than showing nothing between writes | Must |
| D5 | Retention with fading | When a value moves, the previous value does not vanish instantly: it stays and decays over a step or two. This is what makes a sorting network legible — where each value came from and where it went is visible in the motion itself | Should |
| D6 | Playback speed control | The duration of a single step is under user control. A step at default speed is too fast to follow | Should |

**Bit vectors are not bundles.** A multi-bit signal — `data[63:0]` — is a single
edge whose width is conveyed by thickness or a label; it is never drawn bit by
bit. Bundling in S5 concerns *related but distinct* signals travelling together,
such as data with valid and ready. The two look similar on screen and are
different requirements.

**On D4 and D5.** Both refine the token-on-a-wire model, which shows a value
only while it is in transit. Retention is two distinct things: holding a value
at rest, and leaving a fading trace of a value that has moved.

**Not yet expressible.** The current animation model cannot show: retention at
rest (D4); a value in flight across the several cycles a latency ≥ 1 signal
implies (D1's second clause); the difference between a value consumed by its
reader and one still present; node-internal state changes (D2); or structural
change within a data structure (D3). D2 and D3 depend on node state reaching the
trace, which the engine does not yet record.

<!-- SRC: viz_reqs.md § Dynamic — Animation; viz_steps.md Step 8 (token-on-a-wire limits, playback controls) -->

## 4. Dynamic — Interactive Controls (I)

| ID | Requirement | Description | Priority |
| --- | --- | --- | --- |
| I1 | Clickable elements | All elements are clickable — modules, signals, **ports**, data values in flight, internal state. A click reveals a detail panel or triggers an action. Selecting a port selects the port itself, identified as a port on a unit, rather than reporting a click on its parent node | Must |
| I2 | Step-based playback | Step forward by N simulation ticks — orchestrator levels within a cycle — or by N full cycles, with play, pause and step controls | Must |
| I3 | Selective dimming / hiding | Select which static elements to grey out or hide, to focus on specific modules or signal paths | Nice to have |
| I4 | Zoom, pan, drag | Standard graph navigation: scroll to zoom, drag to pan, drag nodes to rearrange | Must |

<!-- SRC: viz_reqs.md § Dynamic — Interactive Controls; DEFERRED_entity_model_refactor.md § I5 -->

## 5. Priority Summary

| Priority | Requirements |
| --- | --- |
| Must | S1, S2, S3, S4, S10, D1, D2, D4, I1, I2, I4 |
| Should | S5, S7, S9, S9a, D3, D5, D6 |
| Nice to have | S5a, S5b, S6, S8, S11, S12, I3 |

S10 is ranked Must and is also a prerequisite: S8's overlays, S9's attachment
of a table to a node, and I3's dimming all assume coordinates that do not move.
It therefore lands before its dependants regardless of their own priorities.

<!-- SRC: worklog.md § 5.10 -->

## 6. Deferred and Out of Scope

- **S12 implementation approaches.** Two approaches for building the track
  model out of the existing box, port and edge renderer are design detail
  rather than requirement, and belong with the layout design.
- **S11 options 3 and 4** — constrained animated re-layout, and focus-plus-
  context — are later work. Start with options 1 and 2.
- **Ports on a table-node** (S9a) is an open question, to be decided when S9a
  is implemented.

<!-- SRC: viz_reqs_addendum.md § S11, § S12; worklog.md § 6 -->
