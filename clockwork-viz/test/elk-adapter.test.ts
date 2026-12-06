// @vitest-environment node
// ===========================================================================
// ELK adapter (G2) — conversion invariants
//
// Asserts that layoutWithElk / elkToPositioned produce a well-formed absolute
// PositionedGraph: parentId tree, absolute ports on node faces, edge endpoints
// on declared ports, positive overall bounds.
// ===========================================================================
import { describe, it, expect } from "vitest";
import { layoutWithElk, elkToPositioned } from "../src/elk-adapter";
import { pipelineGraph } from "../src/fixtures/pipeline";
import { portsById, isCompound, paintOrder } from "../src/geometry";
import type { GraphData } from "../src/types";

const src = (line: number) => ({ file: "test.py", line });

const nested: GraphData = {
    nodes: [
        {
            id: "p", label: "p", class_name: "P", parent_id: null,
            write_signal_names: [], read_signal_names: [],
            source_location: src(1),
            children: [
                {
                    id: "p.a", label: "a", class_name: "A", parent_id: "p",
                    write_signal_names: ["s"], read_signal_names: [],
                    source_location: src(2), children: [],
                },
                {
                    id: "p.b", label: "b", class_name: "B", parent_id: "p",
                    write_signal_names: [], read_signal_names: ["s"],
                    source_location: src(3), children: [],
                },
            ],
        },
    ],
    edges: [
        {
            signal_name: "s", writer_id: "p.a", reader_ids: ["p.b"],
            latency: 1, class_name: "Signal", source_location: src(4),
        },
    ],
};

describe("layoutWithElk — pipeline fixture", () => {
    it("returns positive overall bounds", async () => {
        const { geometry } = await layoutWithElk(pipelineGraph);
        expect(geometry.width).toBeGreaterThan(0);
        expect(geometry.height).toBeGreaterThan(0);
    });

    it("emits one GeoNode per module (leaves + compounds)", async () => {
        const { geometry } = await layoutWithElk(pipelineGraph);
        // Fixture shape: core (compound) with decode/execute/fetch children + top-level regfile.
        expect(geometry.nodes.map((n) => n.id).sort()).toEqual(
            ["core", "core.decode", "core.execute", "core.fetch", "regfile"].sort(),
        );
    });

    it("records containment via parentId", async () => {
        const { geometry } = await layoutWithElk(pipelineGraph);
        const byId = new Map(geometry.nodes.map((n) => [n.id, n]));
        expect(byId.get("core")!.parentId).toBeNull();
        expect(byId.get("regfile")!.parentId).toBeNull();
        expect(byId.get("core.decode")!.parentId).toBe("core");
        expect(byId.get("core.execute")!.parentId).toBe("core");
        expect(byId.get("core.fetch")!.parentId).toBe("core");
        expect(isCompound(geometry, "core")).toBe(true);
        expect(isCompound(geometry, "regfile")).toBe(false);
    });

    it("expands fan-out into one GeoEdge per reader", async () => {
        const { geometry, drawEdges } = await layoutWithElk(pipelineGraph);
        // regval fans out to 2 readers; 4 other signals × 1 = 6
        expect(drawEdges.length).toBe(6);
        expect(geometry.edges.length).toBe(6);
        // edge ids match between geometry and side-car
        const geoIds = new Set(geometry.edges.map((e) => e.id));
        for (const d of drawEdges) {
            expect(geoIds.has(d.id)).toBe(true);
        }
    });

    it("ports are absolute and lie on their node box", async () => {
        const { geometry } = await layoutWithElk(pipelineGraph);
        for (const n of geometry.nodes) {
            for (const p of n.ports) {
                // port box should overlap the node box (on the boundary)
                const portCx = p.x + p.width / 2;
                const portCy = p.y + p.height / 2;
                expect(portCx).toBeGreaterThanOrEqual(n.x - p.width);
                expect(portCx).toBeLessThanOrEqual(n.x + n.width + p.width);
                expect(portCy).toBeGreaterThanOrEqual(n.y - p.height);
                expect(portCy).toBeLessThanOrEqual(n.y + n.height + p.height);
            }
        }
    });

    it("edge endpoints sit on the declared ports", async () => {
        const { geometry } = await layoutWithElk(pipelineGraph);
        const ports = portsById(geometry.nodes);
        for (const e of geometry.edges) {
            const sp = ports.get(e.sourcePortId);
            const tp = ports.get(e.targetPortId);
            expect(sp, `missing source port ${e.sourcePortId}`).toBeTruthy();
            expect(tp, `missing target port ${e.targetPortId}`).toBeTruthy();
            const s = e.points[0];
            const t = e.points[e.points.length - 1];
            // center of port, with a few px tolerance for ELK rounding
            const near = (pt: { x: number; y: number }, port: { x: number; y: number; width: number; height: number }) => {
                const cx = port.x + port.width / 2;
                const cy = port.y + port.height / 2;
                return Math.abs(pt.x - cx) <= port.width / 2 + 2
                    && Math.abs(pt.y - cy) <= port.height / 2 + 2;
            };
            expect(near(s, sp!)).toBe(true);
            expect(near(t, tp!)).toBe(true);
        }
    });

    it("paintOrder lists ancestors before descendants", async () => {
        const { geometry } = await layoutWithElk(pipelineGraph);
        const order = paintOrder(geometry).map((n) => n.id);
        expect(order.indexOf("core")).toBeLessThan(order.indexOf("core.decode"));
        expect(order.indexOf("core")).toBeLessThan(order.indexOf("core.execute"));
    });
});

describe("layoutWithElk — nested compound edge", () => {
    it("intra-compound edge endpoints are absolute (not parent-relative)", async () => {
        const { geometry } = await layoutWithElk(nested);
        const p = geometry.nodes.find((n) => n.id === "p")!;
        const a = geometry.nodes.find((n) => n.id === "p.a")!;
        expect(p.x).toBeGreaterThanOrEqual(0);
        // child absolute x should be >= parent absolute x (inside the compound)
        expect(a.x).toBeGreaterThanOrEqual(p.x);

        expect(geometry.edges.length).toBe(1);
        const e = geometry.edges[0];
        const outPort = a.ports.find((q) => q.dir === "out")!;
        const start = e.points[0];
        // start should be near the absolute port, not near a parent-relative 0
        expect(Math.abs(start.x - (outPort.x + outPort.width / 2))).toBeLessThanOrEqual(4);
    });
});
