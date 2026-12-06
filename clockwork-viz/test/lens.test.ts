// @vitest-environment node
// ===========================================================================
// LENS — derived object-graph view over GDL.
//
// Two things are asserted: that the views resolve correctly, and that the lens
// stays a LENS — derived, read-only, and never a second source of truth.
// ===========================================================================
import { describe, it, expect } from "vitest";
import { lens } from "../src/lens";
import { layoutWithElk } from "../src/elk-adapter";
import { routeWithMsagl } from "../src/msagl-adapter";
import { interleaveRails } from "../src/rail-interleave";
import { bitonicExample, alignStageBaselines } from "../src/examples/bitonic";
import { isCompound, portsById, type PositionedGraph } from "../src/geometry";

const routed = async (): Promise<PositionedGraph> => {
    const { geometry } = await layoutWithElk(bitonicExample.graph);
    return routeWithMsagl(interleaveRails(alignStageBaselines(geometry)));
};

describe("lens — resolution", () => {
    it("resolves every edge to its ports and nodes", async () => {
        const g = await routed();
        const l = lens(g);
        expect(l.edges.length).toBe(g.edges.length);
        for (const e of l.edges) {
            expect(e.source.id).toBe(e.edge.sourcePortId);
            expect(e.target.id).toBe(e.edge.targetPortId);
            expect(e.sourceNode.id).toBe(e.edge.sourceNodeId);
            expect(e.targetNode.id).toBe(e.edge.targetNodeId);
        }
    });

    it("resolves containment both ways", async () => {
        const g = await routed();
        const l = lens(g);
        for (const n of l.nodes) {
            expect(n.parent?.id ?? null).toBe(n.node.parentId);
            for (const c of n.children) expect(c.parent!.id).toBe(n.id);
        }
        const childCount = l.nodes.reduce((acc, n) => acc + n.children.length, 0);
        expect(childCount + l.roots.length).toBe(l.nodes.length);
    });

    it("agrees with the flat helpers it replaces", async () => {
        const g = await routed();
        const l = lens(g);
        for (const n of l.nodes) {
            expect(n.isCompound).toBe(isCompound(g, n.id));
        }
        const flat = portsById(g.nodes);
        expect(l.ports.length).toBe(flat.size);
        for (const p of l.ports) {
            expect(flat.get(p.id)).toBe(p.port);
        }
    });

    it("indexes incident edges per node and per port", async () => {
        const g = await routed();
        const l = lens(g);
        const outTotal = l.nodes.reduce((a, n) => a + n.outgoing.length, 0);
        const inTotal = l.nodes.reduce((a, n) => a + n.incoming.length, 0);
        expect(outTotal).toBe(g.edges.length);
        expect(inTotal).toBe(g.edges.length);
        for (const n of l.nodes) {
            for (const e of n.outgoing) expect(e.sourceNode.id).toBe(n.id);
            for (const e of n.incoming) expect(e.targetNode.id).toBe(n.id);
        }
        for (const p of l.ports) {
            for (const e of p.outgoing) expect(e.source.id).toBe(p.id);
            for (const e of p.incoming) expect(e.target.id).toBe(p.id);
        }
    });

    it("computes ancestors nearest-first", async () => {
        const g = await routed();
        const l = lens(g);
        for (const n of l.nodes) {
            if (n.ancestors.length === 0) {
                expect(n.parent).toBeNull();
                continue;
            }
            expect(n.ancestors[0].id).toBe(n.parent!.id);
            for (let i = 1; i < n.ancestors.length; i++) {
                expect(n.ancestors[i].id).toBe(n.ancestors[i - 1].parent!.id);
            }
            expect(n.ancestors[n.ancestors.length - 1].parent).toBeNull();
        }
    });

    it("reports the side each port sits on", async () => {
        const g = await routed();
        const l = lens(g);
        for (const p of l.ports) {
            if (p.node.isCompound) continue;
            if (p.port.dir === "in") expect(p.side).toBe("left");
            if (p.port.dir === "out") expect(p.side).toBe("right");
        }
    });

    it("gives centers matching the underlying boxes", async () => {
        const g = await routed();
        const l = lens(g);
        for (const n of l.nodes) {
            expect(n.center.x).toBeCloseTo(n.node.x + n.node.width / 2, 9);
            expect(n.center.y).toBeCloseTo(n.node.y + n.node.height / 2, 9);
        }
        for (const p of l.ports) {
            expect(p.center.x).toBeCloseTo(p.port.x + p.port.width / 2, 9);
            expect(p.center.y).toBeCloseTo(p.port.y + p.port.height / 2, 9);
        }
    });
});

describe("lens — stays a lens", () => {
    it("does not modify the graph it views", async () => {
        const g = await routed();
        const before = JSON.stringify(g);
        const l = lens(g);
        void l.compounds.map((n) => n.children.length);
        void l.edges.map((e) => e.sourceNode.center);
        void l.nodes.map((n) => n.ancestors.length);
        expect(JSON.stringify(g)).toBe(before);
    });

    it("holds references into the graph rather than copies", async () => {
        const g = await routed();
        const l = lens(g);
        expect(l.node(g.nodes[0].id)!.node).toBe(g.nodes[0]);
        expect(l.edge(g.edges[0].id)!.edge).toBe(g.edges[0]);
        expect(l.graph).toBe(g);
    });

    it("is derivable purely from the graph — two lenses agree", async () => {
        const g = await routed();
        const a = lens(g);
        const b = lens(g);
        expect(a.nodes.map((n) => n.id)).toEqual(b.nodes.map((n) => n.id));
        expect(a.compounds.map((n) => n.id)).toEqual(b.compounds.map((n) => n.id));
        expect(a.edges.map((e) => e.sourceNode.id)).toEqual(b.edges.map((e) => e.sourceNode.id));
    });
});

describe("lens — rejects malformed graphs early", () => {
    const empty: PositionedGraph = { nodes: [], edges: [], width: 0, height: 0 };

    it("handles an empty graph", () => {
        const l = lens(empty);
        expect(l.nodes).toEqual([]);
        expect(l.edges).toEqual([]);
        expect(l.roots).toEqual([]);
    });

    it("throws on an edge naming a port that does not exist", async () => {
        const g = await routed();
        const broken: PositionedGraph = {
            ...g,
            edges: g.edges.map((e, i) => (i === 0 ? { ...e, sourcePortId: "nope" } : e)),
        };
        expect(() => lens(broken)).toThrow(/source port nope/);
    });

    it("throws on a node naming a parent that does not exist", async () => {
        const g = await routed();
        const broken: PositionedGraph = {
            ...g,
            nodes: g.nodes.map((n, i) => (i === 0 ? { ...n, parentId: "ghost" } : n)),
        };
        expect(() => lens(broken)).toThrow(/parent ghost/);
    });

    // The timeout here is a backstop, not the guard. A containment cycle makes
    // the ancestor walk synchronous-infinite, and vitest cannot interrupt a
    // sync loop — measured: a 3s spin under a 1s timeout is reported at 3009ms,
    // i.e. only once it finishes. The real bound is inside lens(); this asserts
    // it is doing its job, and the timeout means a regression fails loudly.
    it("throws on a 2-cycle rather than hanging", { timeout: 5000 }, () => {
        const cyclic: PositionedGraph = {
            nodes: [
                { id: "a", x: 0, y: 0, width: 1, height: 1, parentId: "b", ports: [] },
                { id: "b", x: 0, y: 0, width: 1, height: 1, parentId: "a", ports: [] },
            ],
            edges: [],
            width: 1,
            height: 1,
        };
        expect(() => lens(cyclic)).toThrow(/cycle/);
    });

    it("throws on a longer cycle rather than hanging", { timeout: 5000 }, () => {
        const box = { x: 0, y: 0, width: 1, height: 1, ports: [] };
        const cyclic: PositionedGraph = {
            nodes: [
                { id: "a", ...box, parentId: "c" },
                { id: "b", ...box, parentId: "a" },
                { id: "c", ...box, parentId: "b" },
            ],
            edges: [],
            width: 1,
            height: 1,
        };
        expect(() => lens(cyclic)).toThrow(/cycle/);
    });

    it("throws on a self-parent rather than hanging", { timeout: 5000 }, () => {
        const cyclic: PositionedGraph = {
            nodes: [{ id: "a", x: 0, y: 0, width: 1, height: 1, parentId: "a", ports: [] }],
            edges: [],
            width: 1,
            height: 1,
        };
        expect(() => lens(cyclic)).toThrow(/cycle/);
    });

    it("throws on duplicate ids", () => {
        const dup: PositionedGraph = {
            nodes: [
                { id: "a", x: 0, y: 0, width: 1, height: 1, parentId: null, ports: [] },
                { id: "a", x: 0, y: 0, width: 1, height: 1, parentId: null, ports: [] },
            ],
            edges: [],
            width: 1,
            height: 1,
        };
        expect(() => lens(dup)).toThrow(/duplicate node id a/);
    });
});
