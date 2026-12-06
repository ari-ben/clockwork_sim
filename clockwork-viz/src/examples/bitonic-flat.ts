// ===========================================================================
// Bitonic sorting network (8 inputs) — FLAT variant (no stage compounds).
//
// Same network as bitonic.ts, but WITHOUT the L0..Lk stage compound nodes.
// Every comparator and passthrough is a TOP-LEVEL leaf with an ABSOLUTE
// authored position (x = stage column, y = track row).
//
// Why this variant exists — the spike finding (test/elk-fixed-position-spike
// .test.ts): stage compounds + INTERACTIVE placement create an unavoidable
// tension — you get EITHER aligned stage baselines OR clean cross-compound
// routing, never both (see test/elk-compound-baseline.test.ts). Flattening
// removes the compounds, which removes THAT tension: stage columns align and
// most edges route flat.
//
// BUT flattening exposes the OTHER half of the same underlying limitation:
// freed from the compound's vertical constraint, ELK's BRANDES_KOEPF placement
// SCATTERS the boxes in y — the authored grid (8 track rows, ~490px tall)
// becomes ~18 scattered rows spread over ~1300px. So neither the compound nor
// the flat version yields a clean fixed grid, because in BOTH cases ELK is
// choosing y and we cannot pin it (algorithm=fixed pins y but refuses to route).
//
// CONCLUSION: a clean, fixed, uniform track grid is NOT achievable in ELK today.
// It needs a real router over fixed obstacles (libavoid) or the dedicated track
// renderer (S12). This flat variant is kept as the honest demonstration of the
// limitation and as the better-of-two within ELK (aligned columns, mostly-flat
// routing), NOT as a finished sorting-network visual.
// ===========================================================================
import type { GraphData, GraphNode, GraphEdge, CycleFrame, TraceSource } from "../types";
import type { Example } from "./types";
import { bitonicSchedule, buildTrace, BITONIC_N } from "./bitonic";

const src = (line: number) => ({ file: "demo/bitonic_flat.py", line });

const COL_W = 220;
const ROW_H = 70;

/**
 * Build the flat graph: comparators + passthroughs as top-level leaves with
 * absolute positions, no stage compounds. Wiring is identical to bitonic.ts.
 */
function buildFlatGraph(schedule: ReturnType<typeof bitonicSchedule>): GraphData {
    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];

    const wireInto = (s: number, t: number) => `t${t}@s${s}`;

    // writer of the value on track t ENTERING stage s (populated as we go)
    const writerOf = new Map<string, string>();
    const wireKey = (s: number, t: number) => `${s}:${t}`;
    const prevWriter = (s: number, t: number) => writerOf.get(wireKey(s, t)) ?? `INPUT_${t}`;

    schedule.forEach((stage, s) => {
        const x = s * COL_W;
        const touched = new Set<number>();
        stage.forEach((c) => { touched.add(c.lo); touched.add(c.hi); });

        stage.forEach((c, ci) => {
            const id = `s${s}_c${ci}`;
            const inLo = wireInto(s, c.lo);
            const inHi = wireInto(s, c.hi);
            const outLo = wireInto(s + 1, c.lo);
            const outHi = wireInto(s + 1, c.hi);

            nodes.push({
                id,
                label: `${c.lo}\u2195${c.hi}`,
                class_name: "Comparator",
                parent_id: null,                       // FLAT: no stage parent
                write_signal_names: [outHi, outLo],
                read_signal_names: [inLo, inHi],
                source_location: src(100 + s * 10 + ci),
                children: [],
                position: { x, y: c.lo * ROW_H },       // absolute grid position
            });

            if (s > 0) {
                edges.push({ signal_name: inLo, writer_id: prevWriter(s, c.lo), reader_ids: [id], latency: 1, class_name: "Wire", source_location: src(500 + s) });
                edges.push({ signal_name: inHi, writer_id: prevWriter(s, c.hi), reader_ids: [id], latency: 1, class_name: "Wire", source_location: src(501 + s) });
            }
            writerOf.set(wireKey(s + 1, c.lo), id);
            writerOf.set(wireKey(s + 1, c.hi), id);
        });

        for (let t = 0; t < BITONIC_N; t++) {
            if (touched.has(t)) continue;
            const id = `s${s}_p${t}`;
            const inW = wireInto(s, t);
            const outW = wireInto(s + 1, t);
            nodes.push({
                id,
                label: `\u00b7${t}`,
                class_name: "Passthrough",
                parent_id: null,                       // FLAT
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
    });

    return { nodes, edges };
}

const schedule = bitonicSchedule(BITONIC_N);
const graph = buildFlatGraph(schedule);
const inputs = [5, 2, 8, 1, 7, 3, 6, 4];
const { trace } = buildTrace(schedule, inputs);

export const bitonicFlatExample: Example = {
    id: "bitonic-flat",
    title: "Bitonic sort (flat)",
    blurb: "Bitonic network without stage compounds — clean routing, aligned columns, grid placement.",
    graph,
    trace,
};

export { buildFlatGraph };
