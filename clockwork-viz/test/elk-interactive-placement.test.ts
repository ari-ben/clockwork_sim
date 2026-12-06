// @vitest-environment node
// ===========================================================================
// ELK INTERACTIVE PLACEMENT CONTRACT
//
// Resolves the node-placement question (see DEFERRED_entity_model_refactor.md,
// "SERIOUS LIMITATION — node placement"). The requirement: the author's chosen
// spatial arrangement must be preserved, because in hardware, arrangement
// carries meaning (datapath order, pipeline direction, floorplan).
//
// FINDING: elkjs's `forceNodeModelOrder` recipe does NOT lock order (see
// elk-ordering.test.ts). But INTERACTIVE strategies DO, when the author
// supplies input coordinates:
//
//   elk.layered.layering.strategy            = INTERACTIVE   (X -> layer)
//   elk.layered.nodePlacement.strategy       = INTERACTIVE   (Y -> position)
//   elk.layered.crossingMinimization.strategy = INTERACTIVE  (Y -> order)
//
// With these, ELK reads each node's input x/y and:
//   - assigns layers by X (nodes at similar X share a layer),
//   - preserves within-layer vertical ORDER by Y,
//   - STILL routes edges orthogonally.
//
// This is the "own the layout, ELK routes" architecture: we compute/author
// node positions, ELK honors the arrangement and only routes the wires.
// It unblocks S8 (overlap ordering), S10 (stable layout), and the bitonic
// example (track order).
//
// NOTE: `algorithm=fixed` keeps positions but does NOT route edges (no
// sections produced) under any edgeRouting value — so it is NOT usable.
// INTERACTIVE is the mechanism.
// ===========================================================================
import { describe, it, expect } from "vitest";
import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkNode } from "elkjs/lib/elk-api";

const elk = new ELK();

const INTERACTIVE = {
    "elk.algorithm": "layered",
    "elk.direction": "RIGHT",
    "elk.edgeRouting": "ORTHOGONAL",
    "elk.layered.layering.strategy": "INTERACTIVE",
    "elk.layered.nodePlacement.strategy": "INTERACTIVE",
    "elk.layered.crossingMinimization.strategy": "INTERACTIVE",
};

const node = (id: string, x: number, y: number): ElkNode => ({
    id, x, y, width: 60, height: 30,
});

function ids(layout: ElkNode): Record<string, { x: number; y: number }> {
    return Object.fromEntries(
        (layout.children ?? []).map((m) => [m.id, { x: m.x ?? 0, y: m.y ?? 0 }]),
    );
}

describe("INTERACTIVE placement preserves authored arrangement", () => {
    /**
     * Three sources in one layer feeding one target. No edges among the three,
     * so nothing re-layers them: their vertical order must follow input Y.
     */
    async function orderFor(inputY: [number, number, number]): Promise<string> {
        const L = await elk.layout({
            id: "root",
            layoutOptions: INTERACTIVE,
            children: [
                node("s0", 0, inputY[0]),
                node("s1", 0, inputY[1]),
                node("s2", 0, inputY[2]),
                node("t", 300, 50),
            ],
            edges: [
                { id: "e0", sources: ["s0"], targets: ["t"] },
                { id: "e1", sources: ["s1"], targets: ["t"] },
                { id: "e2", sources: ["s2"], targets: ["t"] },
            ],
        });
        const p = ids(L);
        // all three must be in the same layer (same x)
        expect(p.s0.x).toBe(p.s1.x);
        expect(p.s1.x).toBe(p.s2.x);
        return ["s0", "s1", "s2"].sort((a, b) => p[a].y - p[b].y).join(",");
    }

    it("keeps input order s0,s1,s2", async () => {
        expect(await orderFor([0, 100, 200])).toBe("s0,s1,s2");
    });

    it("keeps reversed input order s2,s1,s0", async () => {
        expect(await orderFor([200, 100, 0])).toBe("s2,s1,s0");
    });

    it("keeps arbitrary input order s1,s0,s2", async () => {
        expect(await orderFor([100, 0, 200])).toBe("s1,s0,s2");
    });
});

describe("INTERACTIVE placement: X controls layer assignment", () => {
    it("nodes at similar X share a layer; smaller X is left", async () => {
        const L = await elk.layout({
            id: "root",
            layoutOptions: INTERACTIVE,
            children: [
                node("a", 0, 0), node("b", 0, 60),      // left layer
                node("c", 200, 0), node("d", 200, 60),  // right layer
            ],
            edges: [
                { id: "e0", sources: ["a"], targets: ["c"] },
                { id: "e1", sources: ["b"], targets: ["d"] },
            ],
        });
        const p = ids(L);
        expect(p.a.x).toBe(p.b.x);       // a,b same layer
        expect(p.c.x).toBe(p.d.x);       // c,d same layer
        expect(p.a.x).toBeLessThan(p.c.x); // left before right
    });
});

describe("INTERACTIVE placement still routes edges orthogonally", () => {
    it("produces edge sections with bend points", async () => {
        const L = await elk.layout({
            id: "root",
            layoutOptions: INTERACTIVE,
            children: [node("a", 0, 0), node("b", 200, 120)],
            edges: [{ id: "e1", sources: ["a"], targets: ["b"] }],
        });
        const sec = (L.edges?.[0] as { sections?: Array<{ bendPoints?: unknown[] }> })
            ?.sections?.[0];
        expect(sec, "no route produced").toBeDefined();
        // an L-shaped orthogonal route between offset nodes has bend points
        expect(sec!.bendPoints?.length ?? 0).toBeGreaterThan(0);
    });
});

describe("algorithm=fixed keeps positions but does NOT route (why we use INTERACTIVE)", () => {
    it("fixed keeps node positions", async () => {
        const L = await elk.layout({
            id: "root",
            layoutOptions: { "elk.algorithm": "fixed" },
            children: [node("a", 0, 0), node("b", 200, 100)],
            edges: [{ id: "e1", sources: ["a"], targets: ["b"] }],
        });
        // positions are preserved exactly...
        expect(ids(L).a).toEqual({ x: 0, y: 0 });
        expect(ids(L).b).toEqual({ x: 200, y: 100 });
        // ...but no edge route is produced (fixed does not route).
        const sec = (L.edges?.[0] as { sections?: unknown[] })?.sections?.[0];
        expect(sec, "fixed unexpectedly produced a route").toBeUndefined();
    });
});

// ===========================================================================
// COMPOUND-CROSSING ROUTING: the nodePlacement=INTERACTIVE gotcha
//
// Found via the bitonic example: an edge from box A's right port to box B's
// left port, both at the SAME height but in different sibling COMPOUNDS, was
// routed with its midsection yanked up to the container's top padding — a flat
// A->B hop turned into a giant inverted-V.
//
// Isolated cause: elk.layered.nodePlacement.strategy = INTERACTIVE breaks
// orthogonal routing across compound boundaries. layering=INTERACTIVE alone is
// fine; crossingMinimization=INTERACTIVE alone is fine; only nodePlacement is
// the culprit.
//
// Fix: keep layering + crossingMinimization INTERACTIVE (they preserve layer +
// within-layer order), but use nodePlacement = BRANDES_KOEPF. It respects the
// order the other two established, picks clean coordinates, AND routes across
// compounds correctly.
// ===========================================================================

/** A sibling-compound graph: L0 (with an out-port comparator) -> L1 (in-port). */
function siblingCompoundGraph(nodePlacement: string): ElkNode {
    const inner = {
        "elk.algorithm": "layered",
        "elk.direction": "RIGHT",
        "elk.edgeRouting": "ORTHOGONAL",
        "elk.padding": "[top=36,left=16,bottom=16,right=16]",
        "elk.layered.layering.strategy": "INTERACTIVE",
        "elk.layered.crossingMinimization.strategy": "INTERACTIVE",
        "elk.layered.nodePlacement.strategy": nodePlacement,
    };
    const leafWith = (id: string, out: boolean): ElkNode => ({
        id, x: 0, y: 100, width: 100, height: 40,
        layoutOptions: { "portConstraints": "FIXED_SIDE" },
        ports: [{
            id: out ? `${id}.hi` : `${id}.in`,
            width: 8, height: 8,
            layoutOptions: { "port.side": out ? "EAST" : "WEST" },
        }],
    });
    const stage = (id: string, x: number, out: boolean): ElkNode => ({
        id, x, y: 0,
        layoutOptions: inner,
        children: [leafWith(`${id}.c`, out)],
        edges: [],
    });
    return {
        id: "root",
        layoutOptions: { ...inner, "elk.hierarchyHandling": "INCLUDE_CHILDREN" },
        children: [stage("L0", 0, true), stage("L1", 400, false)],
        edges: [{ id: "e1", sources: ["L0.c.hi"], targets: ["L1.c.in"] }],
    };
}

/** True if any point on the route rises more than `tol` above both endpoints. */
function routeEscapesUp(layout: ElkNode, tol = 20): boolean {
    const e = layout.edges?.[0] as { sections?: Array<{
        startPoint: { y: number }; endPoint: { y: number };
        bendPoints?: Array<{ y: number }>;
    }> } | undefined;
    const sec = e?.sections?.[0];
    if (!sec) return false;
    const ys = [sec.startPoint.y, ...(sec.bendPoints ?? []).map((p) => p.y), sec.endPoint.y];
    const endpointMinY = Math.min(sec.startPoint.y, sec.endPoint.y);
    return Math.min(...ys) < endpointMinY - tol;
}

describe("compound-crossing routing under INTERACTIVE", () => {
    it("FAILS with nodePlacement=INTERACTIVE: route escapes up to container top", async () => {
        const L = await elk.layout(siblingCompoundGraph("INTERACTIVE"));
        // Documents the bug: the flat cross-compound edge balloons upward.
        expect(routeEscapesUp(L)).toBe(true);
    });

    it("SUCCEEDS with nodePlacement=BRANDES_KOEPF: route stays flat", async () => {
        const L = await elk.layout(siblingCompoundGraph("BRANDES_KOEPF"));
        expect(routeEscapesUp(L)).toBe(false);
    });

    it("the fix (BRANDES_KOEPF) still preserves within-layer order", async () => {
        // layering + crossingMinimization INTERACTIVE keep order; nodePlacement
        // only sets exact coordinates. Confirm order is still authored-driven.
        const order = async (inputY: [number, number, number]): Promise<string> => {
            const L = await elk.layout({
                id: "root",
                layoutOptions: {
                    "elk.algorithm": "layered",
                    "elk.direction": "RIGHT",
                    "elk.edgeRouting": "ORTHOGONAL",
                    "elk.layered.layering.strategy": "INTERACTIVE",
                    "elk.layered.crossingMinimization.strategy": "INTERACTIVE",
                    "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
                },
                children: [
                    node("s0", 0, inputY[0]),
                    node("s1", 0, inputY[1]),
                    node("s2", 0, inputY[2]),
                    node("t", 300, 50),
                ],
                edges: [
                    { id: "e0", sources: ["s0"], targets: ["t"] },
                    { id: "e1", sources: ["s1"], targets: ["t"] },
                    { id: "e2", sources: ["s2"], targets: ["t"] },
                ],
            });
            const p = ids(L);
            return ["s0", "s1", "s2"].sort((a, b) => p[a].y - p[b].y).join(",");
        };
        expect(await order([0, 100, 200])).toBe("s0,s1,s2");
        expect(await order([200, 100, 0])).toBe("s2,s1,s0");
        expect(await order([100, 0, 200])).toBe("s1,s0,s2");
    });
});
