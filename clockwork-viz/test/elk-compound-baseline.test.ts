// @vitest-environment node
// ===========================================================================
// ELK COMPOUND-BASELINE vs CROSSING-EDGE-ROUTING TENSION
//
// Finding (elkjs 0.11.1): when sibling COMPOUND nodes are connected by CROSSING
// edges (an edge from a high child in one compound to a low child in the next,
// and vice-versa — exactly bitonic's inter-stage wiring), you cannot get BOTH:
//   (a) the compounds aligned to a common top baseline, AND
//   (b) clean orthogonal routing (no edge escaping up to a container's top).
//
// The SAME option — elk.layered.nodePlacement.strategy — governs both, and each
// value sacrifices one goal:
//   - BRANDES_KOEPF at root: routes cleanly, but vertically FLOATS each compound
//     to balance its crossing edges -> compounds staircase to different y.
//   - INTERACTIVE at root: pins each compound to its authored y (aligned), but
//     re-introduces the cross-compound routing escape (edges balloon upward).
//
// Neither priority, considerModelOrder, contentAlignment, alignment, nor
// nodeSize constraints resolve it (all probed). This is a structural limitation
// of driving hierarchical placement + routing from one strategy, not a missing
// option.
//
// Consequence (see viz_reqs_addendum.md / the design discussion): stages as ELK
// COMPOUNDS is what creates the tension. Treating a "stage" as a post-layout
// visual OVERLAY over flat, track-placed leaves (grouping-as-overlay, per
// S8/S10) sidesteps it — or we post-process compound y after ELK routes.
//
// This test LOCKS IN the finding so it is not rediscovered, and will flag (by
// changing behavior) if a future elkjs version fixes the tension.
// ===========================================================================
import { describe, it, expect } from "vitest";
import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkNode } from "elkjs/lib/elk-api";

const elk = new ELK();

/** A compound "stage" with two children (upper `a`, lower `b`), authored y=0. */
function stage(id: string, x: number, nodePlacement: string): ElkNode {
    return {
        id, x, y: 0,
        layoutOptions: {
            "elk.algorithm": "layered",
            "elk.direction": "RIGHT",
            "elk.edgeRouting": "ORTHOGONAL",
            "elk.padding": "[top=36,left=16,bottom=16,right=16]",
            "elk.layered.layering.strategy": "INTERACTIVE",
            "elk.layered.crossingMinimization.strategy": "INTERACTIVE",
            "elk.layered.nodePlacement.strategy": nodePlacement,
        },
        children: [
            {
                id: `${id}.a`, x: 0, y: 0, width: 100, height: 40,
                layoutOptions: { "portConstraints": "FIXED_SIDE" },
                ports: [
                    { id: `${id}.a.o`, width: 8, height: 8, layoutOptions: { "port.side": "EAST" } },
                    { id: `${id}.a.i`, width: 8, height: 8, layoutOptions: { "port.side": "WEST" } },
                ],
            },
            {
                id: `${id}.b`, x: 0, y: 200, width: 100, height: 40,
                layoutOptions: { "portConstraints": "FIXED_SIDE" },
                ports: [
                    { id: `${id}.b.o`, width: 8, height: 8, layoutOptions: { "port.side": "EAST" } },
                    { id: `${id}.b.i`, width: 8, height: 8, layoutOptions: { "port.side": "WEST" } },
                ],
            },
        ],
        edges: [],
    };
}

/** Root graph of three stages wired with CROSSING inter-stage edges. */
function crossingGraph(rootNodePlacement: string): ElkNode {
    return {
        id: "root",
        layoutOptions: {
            "elk.algorithm": "layered",
            "elk.direction": "RIGHT",
            "elk.edgeRouting": "ORTHOGONAL",
            "elk.hierarchyHandling": "INCLUDE_CHILDREN",
            "elk.layered.layering.strategy": "INTERACTIVE",
            "elk.layered.crossingMinimization.strategy": "INTERACTIVE",
            "elk.layered.nodePlacement.strategy": rootNodePlacement,
        },
        children: [
            stage("L0", 0, "BRANDES_KOEPF"),
            stage("L1", 400, "BRANDES_KOEPF"),
            stage("L2", 800, "BRANDES_KOEPF"),
        ],
        // crossing: a->b and b->a between consecutive stages
        edges: [
            { id: "e0", sources: ["L0.a.o"], targets: ["L1.b.i"] },
            { id: "e1", sources: ["L0.b.o"], targets: ["L1.a.i"] },
            { id: "e2", sources: ["L1.a.o"], targets: ["L2.b.i"] },
            { id: "e3", sources: ["L1.b.o"], targets: ["L2.a.i"] },
        ],
    };
}

/** Are all stage compounds at the same top-y (aligned to a common baseline)? */
function stagesAligned(layout: ElkNode): boolean {
    const ys = (layout.children ?? [])
        .filter((n) => /^L\d+$/.test(n.id))
        .map((n) => Math.round(n.y ?? 0));
    return new Set(ys).size === 1;
}

/** Count edges (recursively) whose route escapes >tol above both endpoints. */
function countEscapes(layout: ElkNode, tol = 30): { escaped: number; total: number } {
    let escaped = 0, total = 0;
    const walk = (c: ElkNode): void => {
        for (const e of (c.edges ?? []) as Array<{ sections?: Array<{
            startPoint: { y: number }; endPoint: { y: number };
            bendPoints?: Array<{ y: number }>;
        }> }>) {
            const s = e.sections?.[0];
            if (!s) continue;
            total++;
            const ys = [s.startPoint.y, ...(s.bendPoints ?? []).map((p) => p.y), s.endPoint.y];
            if (Math.min(...ys) < Math.min(s.startPoint.y, s.endPoint.y) - tol) escaped++;
        }
        for (const k of c.children ?? []) walk(k);
    };
    walk(layout);
    return { escaped, total };
}

describe("compound baseline vs crossing-edge routing (the tension)", () => {
    it("root BRANDES_KOEPF: routes cleanly BUT stages float (not aligned)", async () => {
        const L = await elk.layout(crossingGraph("BRANDES_KOEPF"));
        const { escaped } = countEscapes(L);
        expect(escaped, "BRANDES should route cleanly").toBe(0);
        // NOTE: this small 3-stage/2-child repro is enough to show BRANDES floats
        // the compounds. (The routing half of the tension only appears at higher
        // density — see the real-bitonic test below.)
        expect(stagesAligned(L), "BRANDES is expected to FLOAT the stages").toBe(false);
    });
});

// The routing half of the tension needs bitonic's real density (many crossing
// inter-stage edges) to manifest. These tests drive the ACTUAL example graph
// through buildElkGraph and patch only the root nodePlacement strategy.
describe("the tension on the REAL bitonic graph", () => {
    async function layoutRealBitonic(rootNodePlacement: string) {
        const { buildElkGraph } = await import("../src/elk-graph");
        const { bitonicExample } = await import("../src/examples/bitonic");
        const built = buildElkGraph(bitonicExample.graph) as unknown as { graph: ElkNode };
        const g = built.graph;
        (g.layoutOptions as Record<string, string>)["elk.layered.nodePlacement.strategy"] =
            rootNodePlacement;
        const L = await elk.layout(g);
        return { aligned: stagesAligned(L), ...countEscapes(L) };
    }

    it("BRANDES_KOEPF: clean routing, floated stages", async () => {
        const r = await layoutRealBitonic("BRANDES_KOEPF");
        expect(r.escaped).toBe(0);      // clean
        expect(r.aligned).toBe(false);  // but floated
    });

    it("INTERACTIVE: aligned stages, broken routing", async () => {
        const r = await layoutRealBitonic("INTERACTIVE");
        expect(r.aligned).toBe(true);        // aligned
        expect(r.escaped).toBeGreaterThan(0); // but many edges escape
    });

    it("neither root strategy gives BOTH aligned AND clean on real bitonic", async () => {
        const brandes = await layoutRealBitonic("BRANDES_KOEPF");
        const interactive = await layoutRealBitonic("INTERACTIVE");
        const bothGoals = (r: { aligned: boolean; escaped: number }) =>
            r.aligned && r.escaped === 0;
        expect(bothGoals(brandes)).toBe(false);
        expect(bothGoals(interactive)).toBe(false);
    });
});

describe("probed options that do NOT resolve the tension (signposts)", () => {
    // Each keeps root BRANDES (clean routing) and tries to also align stages.
    // All are expected to FAIL to align — documented so they aren't retried.
    async function alignedUnder(extraRoot: Record<string, string>): Promise<boolean> {
        const g = crossingGraph("BRANDES_KOEPF");
        Object.assign(g.layoutOptions as Record<string, string>, extraRoot);
        return stagesAligned(await elk.layout(g));
    }

    it("contentAlignment=V_TOP does not align the compounds", async () => {
        expect(await alignedUnder({ "elk.contentAlignment": "V_TOP" })).toBe(false);
    });

    it("alignment=TOP does not align the compounds", async () => {
        expect(await alignedUnder({ "elk.alignment": "TOP" })).toBe(false);
    });

    it("considerModelOrder=NODES_AND_EDGES does not align the compounds", async () => {
        expect(await alignedUnder({
            "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
        })).toBe(false);
    });
});
