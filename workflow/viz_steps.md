# Clockwork Viz — Work Plan (current step order)

This supersedes the old "4a / 4b / 5 / 6" numbering. The order below reflects
what we actually build next and why. Completed foundational work (ELK contract,
LCA + paint-order fixes, example registry + URL routing, INTERACTIVE placement
probe) is done and not re-listed here.

Rationale for the order: prove layout/placement on a real authored example
(bitonic) BEFORE freezing any catalog screenshots, so we don't baseline
throwaway layouts.

NOTE: there are now TWO threads. Steps 5-8 are the FEATURE thread (examples,
tests, catalog, animation). Steps G1–G5 are a REFACTOR thread (neutral geometry
type, and migrating routing from ELK to MSAGL). G1–G5 exist because ELK was
proven unable to preserve authored placement while routing; MSAGL was proven
able to. See the G-section below.

Status: **G1, G2, and G3 are DONE.** G4 (remove ELK) is DEFERRED — ELK is still
used by the "cpu pipe" example, so the "own placement, rent routing" migration
keeps ELK behind the G2 adapter for now. Optional housekeeping G2b (neutralize
`DrawEdge`) can land anytime before G4.

---

## Step 5 — Bitonic sort example (NEXT)

A comparator-network example: boxes that each take two inputs (a, b) and emit
two outputs max(a,b) and min(a,b), layered into a sorting network that sorts
x1..xn. Send an input group in and watch values advance through the boxes,
changing tracks, until the final stage is fully sorted.

Why this example:

- The DATA is the point — you can watch the sort happen and verify correctness
  by eye. First fixture where animation is load-bearing, not decorative.
- Dense crossing edges at volume — stresses ELK routing far harder than the
  5-node pipeline.
- Self-verifying — a test can assert the final stage is sorted.
- No fan-out (each comparator output feeds exactly one downstream input), so it
  isolates dense routing + track order WITHOUT confounding fan-out.

Design decisions (from the placement probe):

- Use INTERACTIVE placement: author each comparator's x/y so tracks are
  horizontal and stages are left-to-right. X -> stage/layer, Y -> track order.
  (See DEFERRED_entity_model_refactor.md "RESOLVED — node placement".)
- Each comparator: distinct FIXED_SIDE ports — a/b in (WEST), hi/lo out (EAST).
- Naming: compounds L0..L5 (stage); comparators like L2.c3; wires carry a
  track+stage identity, e.g. w4@L2. Signal names must be globally unique; the
  a/b/hi/lo distinction is a port ROLE, not the signal name.
- The trace is DERIVED: implement a real bitonic sort in TS, record each stage's
  wire values; the trace falls out. Assert the last stage is sorted.

Open item surfaced by this example (deferred to the entity-model refactor):

- Port "role" gap — a comparator's two inputs are not interchangeable (a vs b),
  but our model IDs a port purely by (unit, dir, signal); there is no slot/role
  field. Add role?: string or an ordered port index later.
- Possibly probe port order WITHIN a side (considerModelOrder.portModelOrder)
  IF input pairs visibly swap in a way that matters.

Post-render feedback (bitonic, box model):

1. Grid fix — DONE. Comparators were placed at the MIDPOINT of the two tracks
   they span, which bunched them toward the middle. Now each sits on its LOWER
   track row (c.lo) → a regular, evenly-spaced grid (verified: every stage is
   c0@36 c1@112 c2@188 c3@264).
2. Up-and-over routing — DONE (separate ELK bug, NOT a box/track-model issue).
   nodePlacement.strategy=INTERACTIVE broke orthogonal routing across compound
   boundaries (a flat A→B edge escaped up to the container's top padding). Fixed
   by using BRANDES_KOEPF for nodePlacement while keeping layering +
   crossingMinimization INTERACTIVE. See test/elk-interactive-placement.test.ts
   ("compound-crossing routing"). This was unrelated to the box-vs-track
   question below.
3. STILL OPEN — stage compounds do not share a common top baseline: each
   stage's 4-comparator block starts at a different y (the blocks are the same
   internally but vertically offset). To diagnose later.
4. Inherent box-model jogging (NOT a bug): comparators spanning distant tracks
   (e.g. 0↔4) sit on one track row but read from / write to another, so those
   wires necessarily jog between rows. There are no persistent tracks in the box
   model, so a value's path IS the (jogging) wire. This is fundamental to the box
   model and is exactly what the track-based mode (S12) removes. Do NOT try to
   make the box model look like a track diagram; that belongs in S12.

---

## Step 5b — Arbiter "choking" example (priority) — NEXT after bitonic

A backpressure / coupled-starvation example. Contrast with bitonic: the topology
is TRIVIAL (5 boxes) but the DATA is the whole point, and — unlike bitonic — it
is NOT a layered feed-forward graph. It is the first example that stresses
routing on an irregular topology.

Reference only (pure TS, NO Python bridge yet): modelled on
`examples/choking_arbiter_demo.py`. We lift the topology, the signal names, and
ONE cycle's signal values from that demo's `--verbose` trace; we do not call
Python.

Topology:

    RootSource ──broadcast_data──► RequesterA ──req_a(data,valid)──► Arbiter
         │  ◄─handshake_a(valid/ready)─┘                               │
         └──broadcast_data──► RequesterB ──req_b(data,valid)──►        │
            ◄─handshake_b(valid/ready)─┘                               │
                                                                       │
    RequesterA ◄──────────── arbiter_grant (broadcast, combinational) ─┤
    RequesterB ◄──────────── arbiter_grant (broadcast, combinational) ─┘

The phenomenon (priority policy, small buffer): RequesterB keeps LOSING
arbitration, so its finite buffer fills, so it asserts backpressure
(`ready_b=False`). Because RootSource advances only after BOTH requesters ACK, a
full B stalls the whole broadcast — RequesterA is starved even though
`ready_a=True` and it has buffer space. Coupled starvation: A is blocked by B's
state, not its own.

What is actually built NOW (no animation, no S8 model needed):

- Authored placement (our own x/y, NOT ELK — this is the "own placement" path).
- Per-edge signal-value labels for ONE chosen cycle, via the existing domain
  side-car (same shape as name labels — `edge -> current value`, exactly like
  `edge -> name`). NO time-series, so this does NOT touch the S8 dynamic-data
  model.
- Chosen frame: the choke cycle from the real trace (priority, buffer=1). At
  that cycle `ready_b=False` (B full/backpressuring), `ready_a=True` (A ready but
  idle), `arbiter_grant` pinned to R1, broadcast stalled. The labels themselves
  tell the story — you read `ready=False` sitting on B's handshake edge and see
  the choke, statically.

Why this is worth doing before the router question is settled:

- It has a RIGHT-TO-LEFT combinational feedback edge (the grant broadcast, back
  from Arbiter to both Requesters), which is NOT stage-to-adjacent-stage. So
  `interleaveRails` does NOT apply (it assumes one edge per rail per gutter,
  feed-forward). This is the first concrete case that exercises MSAGL's
  obstacle avoidance on a non-layered graph — and the motivating case for the
  parked virtual-lane router if MSAGL's routing of the feedback edge is poor.
- Expect the first render of the feedback edge to possibly need iteration; that
  is the useful thing we learn here.

POSITIVE ROUTING FINDING (from building this) — broadcast fan-out bundles nicely.
`broadcast_data` and `arbiter_grant` each fan out to both requesters. Expanded
into one 1->1 edge per reader (via `reader_ids`), MSAGL routes them CLEANLY
because they share the same source PORT — they leave one point and MSAGL bundles
the common stretch, reading as a single line that splits. This is the opposite of
the shared-RAIL overlap problem: shared ports are good, shared rails are bad. Two
takeaways, both recorded in the G3 routing-algorithm block: the `reader_ids`
fan-out model is right and needs no special routing, and any alternative router
(left-edge/VCG, virtual-lane) MUST preserve port-sharing bundling as an
acceptance criterion.

WANTED LATER (not now):

- The ROUND-ROBIN data-set on the SAME layout, as the contrast: fair
  alternation, both `ready` signals staying True, grants alternating R1/R2/R1/R2.
  Same geometry, second label-set; the round-robin-vs-priority contrast IS the
  lesson. Round-robin never triggers the choke, so it is the "healthy" baseline.
- ANIMATION across cycles (watch B fill → backpressure → stall → clear). THIS is
  the piece that needs the S8 dynamic-data model; it is deferred to that design,
  and this example is a motivating case FOR it, not a place to improvise it.

---

## Step 6 — GUI tests (Playwright)

End-to-end tests in a real browser, against the example pages by URL.

Three testing layers (all wanted):

- unit (vitest, node) — library/logic contracts. DONE for ELK.
- component/DOM (vitest + jsdom) — "did the renderer emit the right elements at
  the right coordinates?" DONE for the offset bug (render-geometry.test.ts).
- end-to-end (Playwright, real Chromium) — clicks, screenshots, screenshot-diff
  for visual regressions, animation. THIS STEP.

Setup:
    npm install -D @playwright/test
    npx playwright install chromium
(Playwright's Chromium download works on a normal machine; it was blocked in the
build sandbox, which is why earlier visual checks used jsdom + emitted SVG.)

What to test:

- navigate to `?example=<id>`, screenshot, baseline each example.
- interactions: click a node -> detail panel updates; click an edge -> signal
  shown; play/step advances the cycle counter; controls disabled when no trace.
- the standalone.ts UI glue that jsdom can't cover (dropdown changes URL and
  re-renders).

Do this AFTER step 5 so the bitonic layout is stable before baselining, and
ideally after any visual polish we choose to do, so screenshots aren't churned.

---

## Step 7 — Test-case catalog (was 4b)

A SEPARATE registry from the human-facing examples: the frozen corpus of ELK
contract cases, rendered for visual baselining.

Why separate from examples:

- examples grow and change freely; test cases are FROZEN (changing one
  invalidates a screenshot baseline).
- a human browsing the example dropdown shouldn't see "CASE 3 — outer->inner".

Structure:
    src/examples/     -> human-facing (dropdown): pipeline, bitonic, ...
    src/test-cases/   -> test-facing (frozen): the 8 ELK contract graphs
Both are GraphData, both render via the same renderGraph. A catalog page
(?catalog=1 or catalog.html) renders the test-cases registry — all cases
stacked, labeled, each addressable by data-case="case-N" — and THAT is what
Playwright (step 6) screenshots.

Note: step 6 (Playwright) and step 7 (catalog) are somewhat entangled — the
catalog exists to be screenshotted. Build the catalog page as part of, or just
before, wiring up the Playwright screenshot tests.

---

## Step 8 — Dynamic data & animation (was "new step 7")

Everything so far is the STATIC substrate (nodes, edges, placement, routing,
ports, paint order). The dynamic layer is a separate problem with its own hard
questions, and is currently a placeholder: a token slides along an edge and
vanishes — the simplest fraction of D1 only.

The requirements name D1, D2, D3; current code barely touches D1.

### What the token-on-a-wire CANNOT currently express

- Retention — a value held in a register across N cycles should PERSIST visibly
  at rest, not vanish.
- Latency > 1 in flight — D1 says show a value in-flight for the appropriate
  number of cycles; a multi-cycle wire should show the token mid-edge across
  several frames, not teleport.
- Consumption vs persistence — did the reader consume it (gone) or is it still
  driven (stays)? The data model doesn't distinguish.
- Node-internal state (D2) — a counter incrementing, a buffer filling. Not edge
  animation at all; node-internal. Connects to S7 (data-structure in a node) and
  S9 (pivot-table element).
- Structural change (D3) — ROB entry added / retired, pointer advancing.

So token-on-a-wire is roughly one-fifth of the dynamic story, and the easy fifth.

### Playback controls (from bitonic feedback)

- **Speed control (step-duration).** Animation of a single step is currently too
  fast to follow. Need a user control for the duration of ONE step (a speed
  slider / input driving Player.setSpeed). Small feature; belongs to playback.
- **Retention with fading (very clear in the sorting network).** When a value
  moves, the OLD value should not vanish instantly. Keep it visible and let it
  FADE (e.g. grey out and decay over a step or two). In the bitonic example this
  is what makes the sort legible — you can see where each value came from and
  where it went. This is the "retention" bullet above, made concrete: retention
  is not just "hold a register value at rest", it is also "leave a fading ghost
  of the previous value so motion is readable". Ties to D2/D3 and to S12
  (track diagrams make the before/after switch obvious).

### The core design question: what is the dynamic data model?

Two candidate framings:

1. Frame-based (what we have) — each cycle is a snapshot of values; animation
   interpolates between snapshots. Simple, but "in-flight for 3 cycles" and
   "retained in a register" are DURATIONS, awkward to express as snapshots.
2. Event-based — the trace is a stream of events (value produced, in-flight,
   latched, consumed, retired) with timestamps. Richer; maps naturally to
   retention / latency / consumption. More to build; more for Python to emit.

This choice ripples back into the Python bridge (what trace_to_animation_data
emits) and into the TraceSource interface we deliberately left as a seam.

### Dependencies / interactions

- Depends on frozen layout (S10) — animation happens OVER fixed coordinates:
  tokens move along fixed edge paths; node-state renders inside fixed node
  boxes. The static/dynamic split is clean BECAUSE we can now freeze the layout
  (placement work: DONE). So step 8 is unblocked by that.
- Depends on the real-trace dump (parked question A2) — step 8 should probably
  get its own contract-probe-then-build cycle, like the ELK work: "what does the
  trace need to express?" answered against real topology_to_json + a real
  simulation trace, BEFORE designing the animation.

### Size

Sizable — its own probe-then-build cycle. Do LAST of the currently-planned
steps.

### Requirements surfaced by the arbiter example (Step 5b)

The choking-arbiter example (Step 5b) is a concrete driver for S8: it needs
several things the token-on-a-wire model cannot express. Recording them here so
the S8 design answers real needs rather than speculation.

**A. Two viz capabilities: choose-trace and choose-config (distinct).**

1. **Choose trace** — pick which recorded trace plays over the SAME layout. The
   layout is computed once from `graph`; only the `TraceSource` swaps. Concrete
   use: record the arbiter under round-robin and under priority, then switch
   between the two recordings in the viz to compare. This is a pure record-and-
   replay capability and is buildable now (the `{graph, trace}` seam already
   exists; it is just a trace selector in the UI).
2. **Choose config** — a MODEL-CONFIG knob (e.g. "round_robin" vs "priority")
   that changes the modelled behaviour. TODAY this cheats: the knob just loads a
   pre-recorded trace for that config, so under the hood it is identical to (1).
   It becomes genuinely different only under LIVE mode (parked), where the knob
   re-runs Python and streams a fresh trace rather than replaying a recording.
   Documented as its own capability because the USER-FACING meaning differs
   ("I am choosing a recording" vs "I am configuring the model"), and because
   the live-mode version is a real future divergence, not a relabel.

These two share a mechanism now (both end in "play a trace") but are two
capabilities, and the doc should keep them separate so live mode does not
retrofit a trace-picker into a config-knob by accident.

**B. Node inner state — extend `CycleFrame`.**

The arbiter's requesters have internal BUFFERS that fill and drain (B fills as it
loses arbitration, then drains when it wins). That is NODE state, not a wire
value. `GraphNode` already has an unused `state?: Record<string, unknown>`, but
the TRACE has no per-cycle node-state channel — `CycleFrame.values` is keyed by
signal_name (edge-oriented) only.

DECISION: extend `CycleFrame` to carry per-node state alongside signal values, so
one per-cycle container holds both. Minimum useful form: a per-node key-value map
rendered inside (or beside) the node box — enough to show `buffer_depth: 1`
filling to full and back. This is the first thing in the trace that is not a wire
value.

Parked, not now (stated so it is not forgotten): a GENERIC INSTANCE-TREE view of
node state — debugger-style, like a GUI debugger's variable/watch tree — for when
state is composite (nested structs, arrays, repeated values). A flat key-value map
is fine for a buffer depth; a tree is far easier to read once the data has
composites and repetition. Connects to S7 (data-structure in a node) and S9
(pivot-table element). Decision deferred; noted only.

*How the state SHAPE is described (schema-as-data).* The generic GDL layer must
stay agnostic: it knows "node-state goes here with a schema attached," not the
schema itself. User code (hand-authored now, Python-emitted later) GENERATES the
schema; the viz reads it and renders records against it. This is schema-as-data
(the schema is itself JSON content, read at runtime), NOT compile-time codegen —
a protobuf/`.proto` approach would force codegen at model-load, coupling the viz
to a build toolchain for every new state shape, and is rejected for that reason.
The static SCHEMA lives in the GDL side-car; the per-cycle RECORDS live in the
`CycleFrame`; a single generic `render(schema, record)` walker (written once)
handles any user-defined shape. Tradeoff accepted: schema-as-data gives up
compile-time types for the state (you cannot statically type a schema you do not
know at compile time anyway) in exchange for a build-step-free data flow with
runtime validation.

Three options for the schema vocabulary, to decide when this is built. The
authoring ergonomics turned out to reorder them — see below.

- **Option A — JSON Schema, authored via TypeBox (TS) / Pydantic (Python).
  LEANING THIS.** JSON Schema is itself JSON data, ingested and validated at
  runtime by mature validators (`ajv` in TS, `jsonschema` in Python) — no
  toolchain. Raw JSON Schema is miserable to hand-write, BUT TypeBox and
  Pydantic let you author schemas as NATIVE CODE in each language and export
  JSON Schema as runtime data. That directly serves "user code generates the
  schema": Python/Pydantic emits it, the browser reads it. PRO: dual-language
  native authoring for free, huge validator ecosystem, schema-as-data at the
  wire. CON: JSON Schema is a VALIDATION language, so a 6-deep buffer is
  `{type: array, items: {type: integer}, minItems: 6, maxItems: 6}` rather than
  a clean `array<int>[6]`. But that verbosity is COSMETIC — the generic
  `render(schema, record)` walker reads `minItems`/`maxItems` once and draws six
  slots; it is a two-line normalization, not a design problem. If the diff from
  a clean algebra is "min/max instead of size," that is acceptable.
- **Option B — trimmed algebra of our own.** scalar (int/bool/string/enum) |
  array(of, size) | struct(fields), nullability as a flag, no evolution rules.
  PRO: cleanest to READ — `array<int>[6]` directly. CON: the hidden cost — no
  TypeBox/Pydantic equivalent exists for a bespoke algebra, so WE build the
  authoring ergonomics in both languages ourselves. Worth it only if a
  human reading the raw schema by eye matters a lot; for a format that is mostly
  machine-generated and machine-consumed, it does not.
- **Option C — Avro schema JSON, as-is.** Avro's schema language (its JSON form)
  without its binary encoding/library. Avro's ONE edge was "named standard with
  off-the-shelf emitters, so we do not build authoring ourselves" — but
  TypeBox/Pydantic hand that same edge to JSON Schema (Option A), so Avro's
  advantage shrinks to near-zero while its baggage remains: `["null","int"]`
  union-nullability, schema-evolution/resolution rules we never use, and thinner
  tooling than JSON Schema in a TS/browser world. Demoted: weakest once TypeBox
  is in play.

LEAN: Option A (JSON Schema via TypeBox/Pydantic). Once TypeBox removes the
hand-authoring pain and the min/max-vs-size difference is accepted as cosmetic,
A gets the standard-plus-emitters edge that was Avro's whole case, without Avro's
baggage, and without building our own authoring layer (Option B's hidden cost).
Keep Option B on the table ONLY if human-readable raw schema becomes a real
requirement.

Separately, PAYLOAD ENCODING (MessagePack / CBOR) is a KNOWN future option for
shrinking the per-cycle records on the wire — schemaless binary, as dynamic as
JSON, pipes through the same validators. NOT now: frames are JSON in a browser
and there is no size/speed bottleneck yet. Park under "if trace size ever bites."

Either way, the RENDER-INTENT layer ("draw Foo as buffer slots, GG as a label")
is a thin annotation on top of the schema and is ours regardless — no off-the-
shelf format (JSON Schema, Avro, or ours) carries visualization intent.

**C. Animation issues (observed on the flowing-data animation).**

Renderer-STATE problems (no GDL/trace change needed — the animation layer just
has to remember across frames; ties to the "retention with fading" item above):

1. **Retain last value at ports** — a port (source, target, or both) should hold
   its last non-null value at rest instead of blanking between events.
2. **Show the transition from the last value** — animate old -> new, which needs
   the previous frame at render time (`TraceSource` already allows
   `frame(cycle-1)`).
3. **Do not re-fire an unchanged value** — trigger animation on CHANGE only;
   holding the same value should not replay the token every cycle. Same
   frame-to-frame diff as (2).

Data-MODEL problem (changes what a frame is — coordinate with B above, same
`CycleFrame` extension):

4. **Combinational sub-steps / time boundaries.** Some data moves at CYCLE
   boundaries (registered, latency>=1) and some moves WITHIN a cycle
   (combinational, latency 0). To show combinational settling, a cycle is sliced
   into N sub-steps where N is the combinational topo depth (Python does the
   topo-sort and the slicing). SIMPLIFIED DESIGN (agreed): the trace hands the
   viz BOTH the sub-frames AND the whole-frame structure, so the renderer can
   show the combinational sub-steps and the cycle boundary without inferring
   anything. Generic controls: "step sub-frame" and "step full frame" (increment
   one combinational sub-step vs advance a whole cycle). The renderer stays
   simple; the producer supplies the structure.

**Coordinated model change.** B and C4 BOTH change what a `CycleFrame` is — B adds
node state, C4 adds sub-frame structure (sub-frame index + combinational depth).
Treat them as ONE coordinated S8 data-model revision: a frame carries {signal
values, node state, sub-frame position within the cycle}. The renderer-state
animation items (C1–C3) sit ON TOP of that model and need no model change. Design
the frame once with both extensions rather than letting two notes pull the type in
two directions.



Context / why this exists now. A long investigation established that ELK CANNOT
do what our requirements need: it forces "exact positions XOR routing"
(algorithm=fixed pins positions but refuses to route; every layered
nodePlacement strategy moves boxes). See test/elk-fixed-position-spike.test.ts,
test/elk-compound-baseline.test.ts, test/grid-quality.test.ts.

MSAGL (@msagl/core) was then proven to do exactly what we need — pure
TypeScript, NO WASM, MIT — see test/router-comparison.test.ts:

- routeRectilinearEdges(...) is a STANDALONE routing call; no layout engine runs.
- Over our authored bitonic grid: boxesMoved=0/24, routed=40/40, escaped=0,
  boxCrossings=0, avgBends≈1.1, ~180ms.
- Hierarchical obstacles work NATIVELY: an edge from an inner box crosses its
  own container's boundary, while edges outside do not intrude. (This is the
  exact case that broke ELK.)

So the architecture becomes: **WE OWN PLACEMENT, WE RENT ROUTING.**

Interim operating mode (until cola / pure authored placement fully replaces
ELK): ELK may still produce an initial `PositionedGraph` via the G2 adapter;
any layout edit is a GDL transform, then MSAGL re-routes. No permanent ELK
fallback — once G3 is solid and placement is authored or cola-driven, ELK goes
in G4.

This sequence runs alongside/ahead of steps 6–8; it is a refactor thread, not a
feature thread. Order matters: strangler-fig migration — introduce the
abstraction with ELK behind it FIRST (G1–G2, done), prove nothing broke, then
swap the engine (G3).

---

### G1 — Define our own geometry type — **DONE**

A neutral `PositionedGraph` that the renderer consumes, independent of any
layout/routing engine. This is the seam that makes engines swappable.

Landed in `src/geometry.ts` + `test/geometry.test.ts`.

Design points settled and implemented:

- **ABSOLUTE coordinates everywhere.** Flat node list + `parentId` (not nested
  children). Absolute edge polylines. Absolute port boxes.
- **Containment** via `parentId: string | null`.
- **Ports** with `PortDirection` (`in` | `out` | `inout`) on box faces.
- **Geometry only — no domain** (no label text, class_name, signal, latency).
  Renderer joins `GraphData` / draw-edge side-car by id (S10).
- **No label positions yet** (additive later for V1/V2).
- Helpers: `paintOrder`, `nodesById`, `portsById`, `edgesByNode`, `isCompound`,
  `mkGeoEdge` (endpoint-on-port invariants).

Open questions from the original write-up are answered in the code comments
(polyline shape; labels deferred; S8 overlays stay presentation-layer).

### G2 — ELK adapter + refactor, prove nothing broke — **DONE**

Put ELK behind the geometry type: `src/elk-adapter.ts` runs today’s
`buildElkGraph` + `elk.layout`, converts nested parent-/LCA-relative output to
absolute `PositionedGraph`. Renderer / render / animate consume only GDL for
geometry.

Landed:

| File   | Role   |

| ------ | ------ |
| `src/elk-adapter.ts` | `layoutWithElk` + `elkToPositioned` |
| `src/renderer.ts` | engine entry → `PositionedGraph` → draw |
| `src/render.ts` | draws from `PositionedGraph` + domain side-car |
| `src/animate.ts` | `PositionedGraph` (DOM path indexing unchanged) |
| `test/elk-adapter.test.ts` | conversion invariants |

Safety net: full suite green (geometry absolute; paint order; bitonic;
render-geometry port attachment, etc.). Behaviour unchanged.

**Resolved open question:** do **not** keep ELK as a permanent auto-layout
fallback. Temporary hybrid only: ELK initial place → optional GDL edit → MSAGL
re-route (G3). ELK deleted in G4 once placement is authored or cola-driven.

**Known residual coupling (not a geometry leak):** `render.ts` still
`import type { DrawEdge } from "./elk-graph"`. `DrawEdge` is domain (fan-out
expansion: signal_name, latency, …), not ELK layout data — it only lives in
`elk-graph.ts` historically. Tracked as G2b below.

### G2b — Neutralize domain side-car (cleanup, anytime before G4)

**Status: TODO.** Small housekeeping; no behaviour change.

Move `DrawEdge` and `expandEdges` out of `elk-graph.ts` into a neutral module
(e.g. `src/draw-edges.ts` or `types.ts`) so that:

- `render.ts` imports only `./geometry` + domain types — **zero** `elk-*` imports
- `elk-graph.ts` / `elk-adapter.ts` remain the only ELK-aware modules
- `renderer.ts` stays the single place that selects an engine

Optional but nice: same pass can rename call sites for clarity. Do before or as
part of G4 so the “delete ELK” diff is not mixed with a type move.

### G3 — MSAGL adapter + own port placement; DECISION POINT — **DONE**

`src/msagl-adapter.ts` accepts a `PositionedGraph` and returns a new one with
fresh absolute edge polylines. Placement is ours; MSAGL only routes. Packaging
caveat held: the broken ESM entry means importing the IIFE `dist.min.js` plus
`src/msagl.d.ts`, confined to the adapter.

DECISION-POINT MEASURES — all passed on the interleaved bitonic path: uniform
spacing within columns, boxes unmoved (0/24), all edges routed (40/40), no box
crossings, exact orthogonal geometry, and zero collinear overlaps.

OPEN QUESTIONS — resolved (see the contract test for the derivations):

- Does MSAGL pin the exact port POINT? YES — `FloatingPort` pins it, but the
  pin is FRAGILE: a port centre more than ~3px outside its node face, when the
  node is inside a cluster, loses its departure direction and the route leaves
  the port vertically in a ~1px stub. This is contract **finding 4**. Fix:
  `clampPortsToFaces` (default on in the adapter) snaps port centres onto the
  face before routing.
- Port placement policy: ours now. `placePortsEvenly` / `clampPortsToFaces`,
  plus `interleaveRails` (below). The port "role" concept (a/b/hi/lo) is still
  open and is what the min/max colour-coding parked item needs.
- Does MSAGL distribute routes across an open channel? NO — contract
  **finding 5**. On bitonic-8 it packs 6 vertical runs into 14px of a 238px
  gutter and stacks two at the same x; NO routing parameter changes this
  (`edgeSeparation` and `padding` are inert on this graph). Not a knob problem —
  the router has no notion of channel capacity.
- Performance at real scale: **STILL OPEN — deferred.** bitonic-8 is 24 boxes /
  40 edges; a real uarch dump is much larger. Partial answer from MSAGL's own
  C# source: it falls back to straight-line routing above 2000 nodes. Scale
  probe (synthesize bitonic-32/64, time the MSAGL path) is deferred.

WHAT ELSE LANDED IN THIS THREAD (beyond the original G3 scope):

- **The legibility problem and its resolution.** Shared rails make a comparator
  swap pair provably overlap (two-edge proof: rails a,b with edges a->b and
  b->a can share neither turn column nor track). Confirmed empirically — every
  corridor-grouping strategy left >=14 collinear pairs. RESOLVED by
  `interleaveRails` (`src/rail-interleave.ts`): for N rows use 2N rails, out
  ports on even rails, in ports on odd. No edge's source rail is any edge's
  target rail, so the forced overlap has nowhere to occur. Measured 20 -> 0
  collinear pairs, cost ~one extra jog per edge. Fully orthogonal, stock MSAGL.
- **rail-interleave is a SPECIAL CASE.** It relies on each rail carrying exactly
  one edge per gutter, which sorting networks give and arbitrary graphs do not.
  Fan-out, skip-level, or intra-stage edges break it; those need virtual lanes
  (one extra rail per concurrent rail-switch), which is the general form. Do not
  apply interleave to an arbitrary graph and expect zero overlaps.
- **Exact segment conversion.** The adapter read MSAGL's route by SAMPLING the
  curve and keeping mid-arc points as corners, drifting every corner up to
  1.3px — the drawing looked subtly non-orthogonal though MSAGL's own output was
  exact. Replaced by walking the segment list and reconstructing each corner
  from its straight neighbours: 0px drift, and avg segments/edge dropped
  4.15 -> 2.90. Note this ALSO corrected finding 5's history: the old "raising
  edgeSeparation buys bends" was a resampling artifact; with exact geometry the
  knob does nothing at all.
- **Lens** (`src/lens.ts`): a derived, read-only object-graph VIEW over GDL —
  `edge.source.node`, `node.children`, `node.ancestors`, `port.center`,
  `l.compounds`. Removes ~25 ad-hoc index rebuilds and the O(nodes^2)
  `isCompound`-in-a-loop in `render.ts`. Derived only, never persisted; throws
  on malformed input (dangling refs, containment cycles, duplicate ids).

DECISION-POINT SIGN-OFF — **DEFERRED.** `grid-quality.test.ts` still fails its
ideal-rows assertion (the pre-existing `expected fail`), but that defect is
ELK's placement, not MSAGL's routing. Whether that counts as the argument FOR
removing ELK, or as a blocker, is the sign-off call — deferred, because we still
use ELK for the "cpu pipe" example.

ROUTING-ALGORITHM QUESTION (parallel track, not blocking G4):

Keep MSAGL, or implement channel routing ourselves. Constraint established by
search: NO mature library does orthogonal routing into fixed nodes with ports in
TS, Python, Rust, or C#. C# is just MSAGL; libavoid (C++) has the right pin model
but C++ is ruled out. So it is genuinely build-or-keep-MSAGL.

THE ALGORITHM, if we build it (~200 lines total, textbook VLSI channel routing,
pseudocode in every lecture PDF):

- **LEFT-EDGE algorithm** (Hashimoto & Stevens, 1971) — TRACK ASSIGNMENT. Treat
  each horizontal wire span as an interval [x_start, x_end]; sort by left end;
  scan tracks top-to-bottom and drop each interval into the first track with no
  overlap. This is exactly the interval-colouring already written and deleted
  earlier in the refactor thread. It assigns non-overlapping tracks greedily and
  optimally for the acyclic case.
- **VERTICAL CONSTRAINT GRAPH (VCG)** — ORDERING CONSTRAINT. Where two wires
  share a column, the one whose pin is on top MUST get the upper track. Encode
  those "must be above" relations as a DAG; the track assignment must respect a
  topological order of it. Left-edge alone ignores this; left-edge + VCG is the
  full classic channel router.
- **VCG CYCLE = the swap-pair impossibility.** A comparator swap pair (a->b and
  b->a) creates a 2-cycle in the VCG: each wire's pin ordering demands it be
  above the other. A cyclic VCG has NO valid track assignment — which is the
  same impossibility already proven here for shared rails. It is not a bug in
  the approach; it is the approach telling you the layout is unroutable as-is.
- **DOGLEGS / VIRTUAL LANES = the fix.** Break a cyclic wire into two segments
  on different tracks joined by a vertical jog (a dogleg), so no single wire
  needs to be both above and below. This is the general form of the
  `interleaveRails` trick: interleave is the special case where one extra lane
  per port row suffices (feed-forward, one edge per rail per gutter); doglegs /
  virtual lanes are what an arbitrary graph needs. Same direction, more general.

So if we self-implement, the failure mode is NOT a mystery to debug — it is a
NAMED, documented condition (cyclic VCG) with a NAMED, documented fix (doglegs).
That is a materially better position than inventing corridor heuristics, which
is what the early refactor-thread attempts were.

REQUIREMENT ON ANY ALTERNATIVE ROUTER — broadcast/fan-out bundling. MSAGL routes
a fan-out (one writer, many readers) NICELY once it is expanded into one 1->1
edge per reader, BECAUSE all the expanded edges share the SAME source port: they
leave from one point and MSAGL bundles the common initial stretch, so the fan-out
reads as a single line that splits. This is the OPPOSITE of the shared-*rail*
problem (which forces overlap) — shared *ports* are good. Verified on the arbiter
example's `broadcast_data` and `arbiter_grant` (each fans out to both requesters).
Two consequences:
  1. The fan-out expansion in `GraphEdge.reader_ids` is the right model and needs
     no special routing.
  2. Any replacement router (left-edge/VCG, virtual-lane) MUST preserve this —
     edges sharing a source port must not be split into divergent routes from the
     port. Record as an acceptance criterion for a hand-rolled router.

Sequencing: best decided AFTER G4, when placement is owned end-to-end and it is
clear whether left-edge is even needed.

### G4 — Cleanup — **DEFERRED**

DEFERRED for now: ELK is still in use for the "cpu pipe" example, so it cannot
be removed yet. Revisit once that example is either authored or cola-driven.

Items, each deferred:

- **DEFERRED** — Remove ELK dependency, `elk-adapter.ts`, most of
  `elk-graph.ts`. (Blocked: cpu pipe still uses ELK. Removing ELK is also what
  would kill the fractional 1/3 port rails and give us integer coordinates.)
- **DEFERRED** — Which ELK contract tests survive as historical signposts vs get
  deleted.
- **DEFERRED** — Whether bitonic and bitonic-flat merge or stay as a documented
  contrast.
- Finish G2b if not done (`DrawEdge` already neutral) — small, can slot in
  anywhere before ELK removal.

### G5 — Only if needed: automatic placement (evaluate cola.js)

Reframed deliberately: the question is FIRST "do we need auto-placement at all?"
For structured diagrams (sorting networks, pipelines) positions are computed
analytically — no solver required. A constraint solver earns its place only for
(a) arbitrary topology dumps with no authored arrangement, or (b) constraint-style
hints ("align these", "separate those", "keep A left of B").

If needed, evaluate cola.js (constraint-based, Adaptagrams family) — it fits the
"mixed fixed/free positions + alignment constraints" shape better than a fixed
algorithm would. **Not** a reason to keep ELK.

OPEN QUESTIONS:

- Is auto-placement needed at all, or is "author it, or fall back to a simple
  built-in heuristic" enough?
- Scope of cola vs a 5-line topological/left-to-right fallback for empty
  position sets.

---

## Parked (not in the numbered sequence)

- Entity-model & typed-ids refactor (DEFERRED_entity_model_refactor.md).
- Visual/interaction polish V1–V3, I5 (same doc).
- Requirements S8, S9, S10, S11, S12 (viz_reqs_addendum.md).
- Dump real topology_to_json() output (prerequisite for entity model AND for
  step 8's trace-model probe).
- Python bridge (AnyWidget) — after the standalone renderer is solid.
- Bitonic min/max colour coding — one colour for the max output of a comparator,
  one for the min. Needs the port "role" concept (which output is which); the
  distinction lives in the comparator, not the edge. Fits alongside G4 since the
  port model gets touched there anyway.
- Virtual-lane routing for arbitrary graphs — `interleaveRails` only works when
  each rail carries one edge per gutter (sorting networks). Fan-out / skip-level
  / intra-stage edges need virtual lanes (one extra rail per concurrent
  rail-switch). This is the general form; build it when a non-sorting-network
  example forces it.
- ELK produces fractional port rails (56/3 = 18.667) — better to leave slack at
  the end of a face and keep ports on integer coordinates. Resolves naturally
  when ELK is removed in G4. Cosmetic until then.
