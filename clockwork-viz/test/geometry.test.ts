// @vitest-environment node
import { describe, it, expect } from "vitest";
import {
    paintOrder, nodesById, isCompound, portsById, edgesByNode, mkGeoEdge,
    type PositionedGraph, type GeoNode, type GeoEdge,
} from "../src/geometry";

const port = (id: string, dir: "in" | "out" | "inout", x: number, y: number) => ({
    id, dir, x, y, width: 8, height: 8,
});

const nodes: GeoNode[] = [
    { id: "leaf", x: 500, y: 0, width: 50, height: 20, parentId: null,
      ports: [port("leaf.in", "in", 496, 6)] },
    { id: "inner", x: 20, y: 20, width: 50, height: 20, parentId: "outer",
      ports: [port("inner.out", "out", 66, 26), port("inner.bidi", "inout", 16, 26)] },
    { id: "outer", x: 0, y: 0, width: 100, height: 60, parentId: null, ports: [] },
    { id: "deep", x: 25, y: 25, width: 20, height: 10, parentId: "inner", ports: [] },
];

const g: PositionedGraph = {
    nodes,
    edges: [{
        id: "e1",
        sourceNodeId: "inner", sourcePortId: "inner.out",
        targetNodeId: "leaf", targetPortId: "leaf.in",
        points: [{ x: 70, y: 30 }, { x: 300, y: 30 }, { x: 500, y: 10 }],
    }],
    width: 600, height: 100,
};

describe("GDL structure helpers", () => {
    it("paintOrder places every node after its ancestors", () => {
        const order = paintOrder(g).map((n) => n.id);
        expect(order).toHaveLength(4);
        expect(order.indexOf("outer")).toBeLessThan(order.indexOf("inner"));
        expect(order.indexOf("inner")).toBeLessThan(order.indexOf("deep"));
    });

    it("nodesById indexes every node", () => {
        expect(nodesById(g).size).toBe(4);
        expect(nodesById(g).get("deep")!.x).toBe(25);
    });

    it("isCompound detects nodes that have children", () => {
        expect(isCompound(g, "outer")).toBe(true);
        expect(isCompound(g, "inner")).toBe(true);
        expect(isCompound(g, "deep")).toBe(false);
        expect(isCompound(g, "leaf")).toBe(false);
    });
});

describe("ports carry a direction", () => {
    it("indexes ports by id across all nodes", () => {
        const p = portsById(g.nodes);
        expect(p.size).toBe(3);
        expect(p.get("inner.out")!.dir).toBe("out");
        expect(p.get("leaf.in")!.dir).toBe("in");
    });

    it("supports bidirectional ports (why dir is a field, not two arrays)", () => {
        expect(portsById(g.nodes).get("inner.bidi")!.dir).toBe("inout");
    });
});

describe("edges name their endpoint nodes and ports", () => {
    it("edgesByNode indexes edges from both ends", () => {
        const idx = edgesByNode(g);
        expect(idx.get("inner")!.map((e) => e.id)).toEqual(["e1"]);
        expect(idx.get("leaf")!.map((e) => e.id)).toEqual(["e1"]);
        expect(idx.has("outer")).toBe(false);
    });

    it("counts a self-loop only once for its node", () => {
        const selfLoop: GeoEdge = {
            id: "self",
            sourceNodeId: "leaf", sourcePortId: "leaf.in",
            targetNodeId: "leaf", targetPortId: "leaf.in",
            points: [{ x: 500, y: 10 }, { x: 520, y: 10 }],
        };
        const idx = edgesByNode({ ...g, edges: [selfLoop] });
        expect(idx.get("leaf")).toHaveLength(1);
    });
});

describe("mkGeoEdge enforces the invariants the type cannot express", () => {
    const ports = portsById(g.nodes);

    it("accepts a well-formed edge", () => {
        expect(() => mkGeoEdge(g.edges[0], ports)).not.toThrow();
    });

    it("rejects an edge with fewer than 2 points", () => {
        expect(() => mkGeoEdge(
            { ...g.edges[0], points: [{ x: 70, y: 30 }] }, ports,
        )).toThrow(/at least 2 points/);
    });

    it("rejects an endpoint that is not on its declared port", () => {
        expect(() => mkGeoEdge(
            { ...g.edges[0], points: [{ x: 0, y: 0 }, { x: 500, y: 10 }] }, ports,
        )).toThrow(/not on port/);
    });

    it("rejects an unknown port id", () => {
        expect(() => mkGeoEdge(
            { ...g.edges[0], sourcePortId: "nope" }, ports,
        )).toThrow(/unknown source port/);
    });

    it("skips endpoint checks when no port index is supplied", () => {
        expect(() => mkGeoEdge({ ...g.edges[0], sourcePortId: "nope" })).not.toThrow();
    });
});
