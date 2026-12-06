// ===========================================================================
// Bitonic sorting network (8 inputs).
//
// A comparator takes two values on two tracks and emits max on one track, min
// on the other. Comparators are arranged in stages; after all stages the tracks
// hold the input values in sorted order. This is a classic oblivious sorting
// network — the comparator schedule is fixed regardless of the data.
//
// Why this example: the DATA is the point. You watch values move between tracks
// through the stages until the final tracks are sorted, and you can verify
// correctness by eye. It exercises INTERACTIVE placement (authored positions so
// tracks stay horizontal and stages left-to-right) and dense orthogonal routing.
//
// Topology: each comparator is a leaf node with two WEST inputs (a, b) and two
// EAST outputs (hi, lo). Wires connect one comparator's output to exactly one
// downstream comparator's input (no fan-out). Stages are grouped into compounds
// L0..Lk. Nodes carry authored positions: x = stage column, y = track row.
//
// G3.2 layout: ELK still places (and routes, temporarily). We then realign every
// stage compound to a shared baseline y (children + ports move with it) and
// re-route with MSAGL so edges match the fixed boxes. That policy lives HERE;
// the engines are generic (elk-adapter / msagl-adapter).
// ===========================================================================
import type { GraphData, GraphNode, GraphEdge, CycleFrame, TraceSource } from "../types";
import type { PositionedGraph, GeoNode } from "../geometry";
import { layoutWithElk } from "../elk-adapter";
import { routeWithMsagl } from "../msagl-adapter";
import { interleaveRails } from "../rail-interleave";
import { lens } from "../lens";
import type { Example, ExampleLayout } from "./types";

const N = 8; // number of tracks (power of two)

const src = (line: number) => ({ file: "demo/bitonic.py", line });

// --- 1. Derive the comparator schedule for a bitonic sort of N tracks -------
//
// Each comparator compares tracks (i, j) at some stage. We record the schedule
// as a list of stages; each stage is a list of (i, j) pairs with i < j. The
// classic bitonic sort has stages grouped by (k, j) loops; we flatten them into
// sequential visual stages, one per (k,j) substep.

interface Comparator {
    stage: number;
    lo: number; // track index that receives min
    hi: number; // track index that receives max
}

function bitonicSchedule(n: number): Comparator[][] {
    const stages: Comparator[][] = [];
    for (let k = 2; k <= n; k <<= 1) {
        for (let j = k >> 1; j > 0; j >>= 1) {
            const stage: Comparator[] = [];
            for (let i = 0; i < n; i++) {
                const l = i ^ j;
                if (l > i) {
                    // ascending if (i & k) == 0, else descending
                    const ascending = (i & k) === 0;
                    // min goes to the lower-priority track per direction
                    if (ascending) stage.push({ stage: stages.length, lo: i, hi: l });
                    else stage.push({ stage: stages.length, lo: l, hi: i });
                }
            }
            if (stage.length) stages.push(stage);
        }
    }
    return stages;
}

// --- 2. Build the graph (nodes + edges + authored positions) ----------------

const COL_W = 220; // horizontal spacing between stages
const ROW_H = 70;  // vertical spacing between tracks

interface Built {
    graph: GraphData;
    /** signal name carrying track `t` OUT of stage `s` (into stage s+1). */
    wireOut: (s: number, t: number) => string;
    stages: Comparator[][];
}

function buildGraph(schedule: Comparator[][]): Built {
    const stageNodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];

    // wire name for the value on track t entering stage s (0 = primary inputs).
    const wireInto = (s: number, t: number) => `t${t}@s${s}`;
    const wireOut = (s: number, t: number) => wireInto(s + 1, t);

    schedule.forEach((stage, s) => {
        const children: GraphNode[] = [];
        const x = s * COL_W;

        // which tracks are touched by a comparator this stage
        const touched = new Set<number>();
        stage.forEach((c) => { touched.add(c.lo); touched.add(c.hi); });

        stage.forEach((c, ci) => {
            const id = `L${s}.c${ci}`;
            // inputs: track lo and hi from the previous stage
            const inLo = wireInto(s, c.lo);
            const inHi = wireInto(s, c.hi);
            // outputs: min -> track lo, max -> track hi (next stage's inputs)
            const outLo = wireOut(s, c.lo);
            const outHi = wireOut(s, c.hi);

            children.push({
                id,
                label: `${c.lo}\u2195${c.hi}`, // e.g. "0↕4"
                class_name: "Comparator",
                parent_id: `L${s}`,
                write_signal_names: [outHi, outLo],
                read_signal_names: [inLo, inHi],
                source_location: src(100 + s * 10 + ci),
                children: [],
                // Track-aligned placement: sit the comparator on its LOWER
                // track row (c.lo). Its hi output jogs to the c.hi track; the
                // lo output stays on this row. This keeps every box aligned to
                // one of the N track rows -> a regular grid, not a midpoint
                // bunch. (A dedicated track renderer — S12 — would remove the
                // remaining jogs entirely.)
                position: { x, y: c.lo * ROW_H },
            });

            // edges from previous stage's outputs into this comparator's inputs
            if (s > 0) {
                edges.push({ signal_name: inLo, writer_id: prevWriter(s, c.lo), reader_ids: [id], latency: 1, class_name: "Wire", source_location: src(500 + s) });
                edges.push({ signal_name: inHi, writer_id: prevWriter(s, c.hi), reader_ids: [id], latency: 1, class_name: "Wire", source_location: src(501 + s) });
            }
            // record who drives each output track leaving this stage
            writerOf.set(wireKey(s + 1, c.lo), id);
            writerOf.set(wireKey(s + 1, c.hi), id);
        });

        // pass-through tracks (not touched this stage) keep their value: model
        // as a tiny pass node so the wire stays continuous and on-track.
        for (let t = 0; t < N; t++) {
            if (touched.has(t)) continue;
            const id = `L${s}.p${t}`;
            const inW = wireInto(s, t);
            const outW = wireOut(s, t);
            children.push({
                id,
                label: `·${t}`,
                class_name: "Passthrough",
                parent_id: `L${s}`,
                write_signal_names: [outW],
                read_signal_names: [inW],
                source_location: src(200 + s * 10 + t),
                children: [],
                position: { x, y: t * ROW_H },
            });
            if (s > 0) {
                edges.push({ signal_name: inW, writer_id: prevWriter(s, t), reader_ids: [id], latency: 1, class_name: "Wire", source_location: src(600 + s) });
            }
            writerOf.set(wireKey(s + 1, t), id);
        }

        stageNodes.push({
            id: `L${s}`,
            label: `stage ${s}`,
            class_name: "Stage",
            parent_id: null,
            write_signal_names: [],
            read_signal_names: [],
            source_location: src(50 + s),
            children,
            position: { x, y: 0 },
        });
    });

    return {
        graph: { nodes: stageNodes, edges },
        wireOut,
        stages: schedule,
    };
}

// writerOf maps wireKey(stage-entering, track) -> node id that drives it.
const writerOf = new Map<string, string>();
const wireKey = (s: number, t: number) => `${s}:${t}`;
function prevWriter(s: number, t: number): string {
    return writerOf.get(wireKey(s, t)) ?? `INPUT_${t}`;
}

// --- 3. Run the real sort to derive the trace -------------------------------
//
// We simulate the network: start with input values on the N tracks, apply each
// stage's comparators, and record the value on every wire at every stage. The
// trace's per-cycle "values" map signal_name -> value. Cycle s shows the values
// entering stage s.

class ArrayTrace implements TraceSource {
    constructor(private frames: CycleFrame[]) {}
    length(): number { return this.frames.length; }
    frame(cycle: number): CycleFrame | null { return this.frames[cycle] ?? null; }
}

function buildTrace(schedule: Comparator[][], inputs: number[]): { trace: ArrayTrace; sorted: number[] } {
    const frames: CycleFrame[] = [];
    let track = [...inputs];

    // stage 0 entry = raw inputs
    const wireInto = (s: number, t: number) => `t${t}@s${s}`;

    for (let s = 0; s <= schedule.length; s++) {
        const values: Record<string, number> = {};
        for (let t = 0; t < N; t++) values[wireInto(s, t)] = track[t];
        frames.push({ cycle: s, values });

        if (s < schedule.length) {
            const next = [...track];
            for (const c of schedule[s]) {
                const a = track[c.lo], b = track[c.hi];
                next[c.lo] = Math.min(a, b);
                next[c.hi] = Math.max(a, b);
            }
            track = next;
        }
    }
    return { trace: new ArrayTrace(frames), sorted: track };
}

// --- 4. G3.2 layout: ELK → align stage baselines → MSAGL re-route -----------

/**
 * Shift every stage compound (id matching /^L\d+$/, parentId null) so they all
 * share the same top y (= the minimum stage y after ELK). Descendants and their
 * ports move by the same Δy. Edge polylines are left alone — routeWithMsagl
 * replaces them from the updated port positions.
 *
 * Bitonic-only policy; not a generic GDL helper.
 */
export function alignStageBaselines(geometry: PositionedGraph): PositionedGraph {
    const view = lens(geometry);
    const stages = view.roots.filter((n) => /^L\d+$/.test(n.id));
    if (stages.length === 0) {
        return geometry;
    }

    const targetY = Math.min(...stages.map((s) => s.y));
    const dyByStage = new Map<string, number>();
    for (const s of stages) {
        dyByStage.set(s.id, targetY - s.y);
    }

    // Self-or-nearest-ancestor that is a stage.
    const stageRootOf = (id: string): string | null => {
        const n = view.node(id);
        if (!n) return null;
        if (dyByStage.has(n.id)) return n.id;
        return n.ancestors.find((a) => dyByStage.has(a.id))?.id ?? null;
    };

    const nodes: GeoNode[] = geometry.nodes.map((n) => {
        const root = stageRootOf(n.id);
        const dy = root ? (dyByStage.get(root) ?? 0) : 0;
        if (dy === 0) {
            return { ...n, ports: n.ports.map((p) => ({ ...p })) };
        }
        return {
            ...n,
            y: n.y + dy,
            ports: n.ports.map((p) => ({ ...p, y: p.y + dy })),
        };
    });

    // Connectivity only; points are discarded by MSAGL re-route.
    const edges = geometry.edges.map((e) => ({
        ...e,
        points: e.points.map((p) => ({ ...p })),
    }));

    // Recompute bounds after shifts (stages only move up or stay).
    let maxX = 0;
    let maxY = 0;
    for (const n of nodes) {
        maxX = Math.max(maxX, n.x + n.width);
        maxY = Math.max(maxY, n.y + n.height);
    }

    return { nodes, edges, width: maxX, height: maxY };
}

/**
 * Bitonic layout pipeline: ELK place → align stage Y → interleave rails →
 * MSAGL route. Attached to the example so the renderer stays engine-agnostic.
 *
 * The interleave step is what makes the stock orthogonal router usable here.
 * With out ports and in ports on the same 8 rails, a comparator swap pair is
 * FORCED to overlap (see the proof in src/rail-interleave.ts) and MSAGL leaves
 * 20 collinear segment pairs. Splitting them onto even/odd rails takes that to
 * 0, at the cost of one extra jog per edge.
 */
export const layoutBitonic: ExampleLayout = async (graph) => {
    const { geometry, drawEdges } = await layoutWithElk(graph);
    const aligned = alignStageBaselines(geometry);
    const interleaved = interleaveRails(aligned);
    const routed = await routeWithMsagl(interleaved);
    return { geometry: routed, drawEdges };
};

// --- 5. Assemble the example ------------------------------------------------

const schedule = bitonicSchedule(N);
const built = buildGraph(schedule);
const inputs = [5, 2, 8, 1, 7, 3, 6, 4];
const { trace } = buildTrace(schedule, inputs);

export const bitonicExample: Example = {
    id: "bitonic",
    title: "Bitonic sort (8)",
    blurb: "Comparator network sorting 8 values; watch values move between tracks each stage.",
    graph: built.graph,
    trace,
    layout: layoutBitonic,
};

// Exposed for tests: the schedule + a pure sort so tests can assert correctness.
export { bitonicSchedule, buildTrace, N as BITONIC_N };
