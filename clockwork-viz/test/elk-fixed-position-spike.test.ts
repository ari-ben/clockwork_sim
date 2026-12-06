// @vitest-environment node
// ===========================================================================
// SPIKE: "can we control box positions and rent ONLY ports + routing from ELK?"
//
// Motivation: our requirements repeatedly want to OWN node placement (authored
// arrangement, S8 overlaps, S10 stability, S12 tracks, stage baselines) while
// KEEPING ELK's orthogonal edge routing. This spike tests whether ELK can act
// as a pure router over fixed box positions.
//
// VERDICT (elkjs 0.11.1): NO. ELK forces "exact positions XOR routing":
//   - layered + any nodePlacement (BRANDES/INTERACTIVE/SIMPLEX): routes cleanly,
//     but ELK CHOOSES/REPACKS the y of every box — positions are not preserved
//     exactly. INTERACTIVE preserves relative ORDER but still repacks coords.
//   - algorithm=fixed: preserves positions EXACTLY, but does NOT route — under
//     ORTHOGONAL it THROWS ("edge needs exactly one edge section"), and with no
//     routing option it emits no sections at all.
//
// Consequence: true "own placement, rent routing" is NOT achievable within ELK
// today. It needs either a dedicated router (libavoid — fixed obstacles + route
// around) or a diagram-specific renderer where routing is trivial (S12 tracks).
//
// SILVER LINING measured here: FLATTENING the graph (removing stage compounds)
// removes the compound-baseline tension — routing is clean and stage columns
// align — even though boxes still don't land on perfectly uniform track rows.
// That is what src/examples/bitonic-flat.ts uses.
// ===========================================================================
import { describe, it, expect } from "vitest";
import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkNode } from "elkjs/lib/elk-api";
import { bitonicFlatExample } from "../src/examples/bitonic-flat";

const elk = new ELK();

const LEAF_W = 76, LEAF_H = 40;

/** Build a flat ELK graph from the flat bitonic example's authored positions. */
function flatElkGraph(useFixedAlgo: boolean): ElkNode {
    const producer = new Map<string, string>();
    for (const n of bitonicFlatExample.graph.nodes) {
        for (const s of n.write_signal_names) producer.set(s, n.id);
    }
    const children: ElkNode[] = bitonicFlatExample.graph.nodes.map((n) => ({
        id: n.id,
        x: n.position!.x,
        y: n.position!.y,
        width: LEAF_W,
        height: LEAF_H,
        layoutOptions: { "portConstraints": "FIXED_SIDE" },
        ports: [
            ...n.write_signal_names.map((s) => ({
                id: `${n.id}::${s}`, width: 6, height: 6,
                layoutOptions: { "port.side": "EAST" },
            })),
            ...n.read_signal_names.map((s) => ({
                id: `${n.id}::in::${s}`, width: 6, height: 6,
                layoutOptions: { "port.side": "WEST" },
            })),
        ],
    }));
    const edges: Array<{ id: string; sources: string[]; targets: string[] }> = [];
    for (const n of bitonicFlatExample.graph.nodes) {
        for (const s of n.read_signal_names) {
            const srcId = producer.get(s);
            if (srcId) {
                edges.push({
                    id: `${srcId}->${n.id}::${s}`,
                    sources: [`${srcId}::${s}`],
                    targets: [`${n.id}::in::${s}`],
                });
            }
        }
    }
    const base: Record<string, string> = {
        "elk.algorithm": useFixedAlgo ? "fixed" : "layered",
        "elk.direction": "RIGHT",
        "elk.edgeRouting": "ORTHOGONAL",
    };
    if (!useFixedAlgo) {
        base["elk.layered.layering.strategy"] = "INTERACTIVE";
        base["elk.layered.crossingMinimization.strategy"] = "INTERACTIVE";
        base["elk.layered.nodePlacement.strategy"] = "BRANDES_KOEPF";
    }
    return { id: "root", layoutOptions: base, children, edges };
}

function countEscapes(layout: ElkNode, tol = 30): { escaped: number; total: number } {
    let escaped = 0, total = 0;
    for (const e of (layout.edges ?? []) as Array<{ sections?: Array<{
        startPoint: { y: number }; endPoint: { y: number };
        bendPoints?: Array<{ y: number }>;
    }> }>) {
        const s = e.sections?.[0];
        if (!s) continue;
        total++;
        const ys = [s.startPoint.y, ...(s.bendPoints ?? []).map((p) => p.y), s.endPoint.y];
        if (Math.min(...ys) < Math.min(s.startPoint.y, s.endPoint.y) - tol) escaped++;
    }
    return { escaped, total };
}

describe("spike: layered placement routes cleanly but does NOT preserve exact positions", () => {
    it("flat + INTERACTIVE/BRANDES: clean routing, but boxes are repacked", async () => {
        const g = flatElkGraph(false);
        const orig = new Map(g.children!.map((c) => [c.id, { x: c.x!, y: c.y! }]));
        const L = await elk.layout(g);

        // routing is clean (this is the win from flattening: no compound tension)
        const { escaped, total } = countEscapes(L);
        expect(total).toBeGreaterThan(0);
        expect(escaped).toBe(0);

        // but ELK moved the boxes (did not preserve exact authored positions)
        const moved = (L.children ?? []).filter((n) => {
            const o = orig.get(n.id)!;
            return Math.round(n.x ?? 0) !== Math.round(o.x) ||
                   Math.round(n.y ?? 0) !== Math.round(o.y);
        }).length;
        expect(moved).toBeGreaterThan(0);
    });

    it("flat + layered: each stage's boxes still share an x (columns align)", async () => {
        const L = await elk.layout(flatElkGraph(false));
        const pos = new Map((L.children ?? []).map((n) => [n.id, Math.round(n.x ?? 0)]));
        // group node ids by stage prefix sN_
        const byStage = new Map<string, number[]>();
        for (const [id, x] of pos) {
            const m = /^s(\d+)_/.exec(id);
            if (!m) continue;
            const k = m[1];
            (byStage.get(k) ?? byStage.set(k, []).get(k)!).push(x);
        }
        for (const [stage, xs] of byStage) {
            expect(new Set(xs).size, `stage ${stage} not column-aligned`).toBe(1);
        }
    });
});

describe("spike: algorithm=fixed preserves positions but cannot route", () => {
    it("fixed + ORTHOGONAL throws (needs pre-existing edge sections)", async () => {
        await expect(elk.layout(flatElkGraph(true))).rejects.toThrow();
    });
});

// NOTE: the vertical-scatter consequence of flattening is measured properly in
// test/grid-quality.test.ts (which compares FLAT vs COMPOUND on spacing
// uniformity, baseline alignment, and row count). It is not duplicated here.
