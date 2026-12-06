// @vitest-environment node
// ===========================================================================
// MSAGL adapter (G3) — routeWithMsagl over PositionedGraph
//
// Contract: nodes/ports are inputs and must not move; every edge is re-routed
// to an absolute orthogonal polyline whose endpoints sit on the declared ports.
// ===========================================================================
import { describe, it, expect } from "vitest";
import { layoutWithElk } from "../src/elk-adapter";
import { routeWithMsagl, placePortsEvenly } from "../src/msagl-adapter";
import { pipelineGraph } from "../src/fixtures/pipeline";
import {
    type PositionedGraph,
    type GeoNode,
    type GeoEdge,
    portsById,
    isCompound,
} from "../src/geometry";
import type { GraphData } from "../src/types";
import { bitonicExample, alignStageBaselines } from "../src/examples/bitonic";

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

function snapshotBoxes(g: PositionedGraph): Map<string, string> {
    const m = new Map<string, string>();
    for (const n of g.nodes) {
        m.set(n.id, `${n.x},${n.y},${n.width},${n.height}`);
    }
    return m;
}

describe("routeWithMsagl — pipeline (via ELK bootstrap)", () => {
    it("does not move any node box", async () => {
        const { geometry } = await layoutWithElk(pipelineGraph);
        const before = snapshotBoxes(geometry);
        const routed = await routeWithMsagl(geometry);
        expect(snapshotBoxes(routed)).toEqual(before);
    });

    it("preserves node ids, parentId, and port ids", async () => {
        const { geometry } = await layoutWithElk(pipelineGraph);
        const routed = await routeWithMsagl(geometry);
        expect(routed.nodes.map((n) => n.id).sort()).toEqual(
            geometry.nodes.map((n) => n.id).sort(),
        );
        for (const n of geometry.nodes) {
            const r = routed.nodes.find((x) => x.id === n.id)!;
            expect(r.parentId).toBe(n.parentId);
            expect(r.ports.map((p) => p.id).sort()).toEqual(
                n.ports.map((p) => p.id).sort(),
            );
        }
    });

    it("routes every edge and preserves edge ids + endpoint refs", async () => {
        const { geometry } = await layoutWithElk(pipelineGraph);
        const routed = await routeWithMsagl(geometry);
        expect(routed.edges.length).toBe(geometry.edges.length);
        const byId = new Map(routed.edges.map((e) => [e.id, e]));
        for (const e of geometry.edges) {
            const r = byId.get(e.id);
            expect(r, `missing edge ${e.id}`).toBeTruthy();
            expect(r!.sourceNodeId).toBe(e.sourceNodeId);
            expect(r!.targetNodeId).toBe(e.targetNodeId);
            expect(r!.sourcePortId).toBe(e.sourcePortId);
            expect(r!.targetPortId).toBe(e.targetPortId);
            expect(r!.points.length).toBeGreaterThanOrEqual(2);
        }
    });

    it("edge endpoints sit on the declared ports", async () => {
        const { geometry } = await layoutWithElk(pipelineGraph);
        const routed = await routeWithMsagl(geometry);
        const ports = portsById(routed.nodes);
        const near = (
            pt: { x: number; y: number },
            port: { x: number; y: number; width: number; height: number },
        ) => {
            const cx = port.x + port.width / 2;
            const cy = port.y + port.height / 2;
            return (
                Math.abs(pt.x - cx) <= port.width / 2 + 2.5 &&
                Math.abs(pt.y - cy) <= port.height / 2 + 2.5
            );
        };
        for (const e of routed.edges) {
            const sp = ports.get(e.sourcePortId)!;
            const tp = ports.get(e.targetPortId)!;
            expect(near(e.points[0], sp)).toBe(true);
            expect(near(e.points[e.points.length - 1], tp)).toBe(true);
        }
    });

    it("keeps compound containment", async () => {
        const { geometry } = await layoutWithElk(pipelineGraph);
        const routed = await routeWithMsagl(geometry);
        expect(isCompound(routed, "core")).toBe(true);
        const decode = routed.nodes.find((n) => n.id === "core.decode")!;
        expect(decode.parentId).toBe("core");
    });
});

describe("routeWithMsagl — nested compound", () => {
    it("routes an intra-compound edge without moving the parent", async () => {
        const { geometry } = await layoutWithElk(nested);
        const parentBefore = geometry.nodes.find((n) => n.id === "p")!;
        const routed = await routeWithMsagl(geometry);
        const parentAfter = routed.nodes.find((n) => n.id === "p")!;
        expect(parentAfter.x).toBe(parentBefore.x);
        expect(parentAfter.y).toBe(parentBefore.y);
        expect(parentAfter.width).toBe(parentBefore.width);
        expect(parentAfter.height).toBe(parentBefore.height);
        expect(routed.edges.length).toBe(1);
        expect(routed.edges[0].points.length).toBeGreaterThanOrEqual(2);
    });
});

describe("routeWithMsagl — empty edges", () => {
    it("returns nodes unchanged when there are no edges", async () => {
        const g: PositionedGraph = {
            nodes: [
                {
                    id: "a", x: 0, y: 0, width: 40, height: 20,
                    parentId: null, ports: [],
                },
            ],
            edges: [],
            width: 40,
            height: 20,
        };
        const routed = await routeWithMsagl(g);
        expect(routed.nodes).toHaveLength(1);
        expect(routed.edges).toHaveLength(0);
        expect(routed.nodes[0].x).toBe(0);
    });
});

describe("placePortsEvenly", () => {
    it("puts in ports on the west face and out ports on the east face", () => {
        const nodes: GeoNode[] = [
            {
                id: "n",
                x: 100,
                y: 50,
                width: 80,
                height: 40,
                parentId: null,
                ports: [
                    { id: "n::in::a", dir: "in", x: 0, y: 0, width: 8, height: 8 },
                    { id: "n::in::b", dir: "in", x: 0, y: 0, width: 8, height: 8 },
                    { id: "n::out::c", dir: "out", x: 0, y: 0, width: 8, height: 8 },
                ],
            },
        ];
        const placed = placePortsEvenly(nodes, 8);
        const ins = placed[0].ports.filter((p) => p.dir === "in");
        const outs = placed[0].ports.filter((p) => p.dir === "out");
        expect(ins).toHaveLength(2);
        expect(outs).toHaveLength(1);
        // west face: port center x ≈ node.x
        for (const p of ins) {
            expect(p.x + p.width / 2).toBeCloseTo(100, 0);
            expect(p.y).toBeGreaterThanOrEqual(50 - 4);
            expect(p.y + p.height).toBeLessThanOrEqual(50 + 40 + 4);
        }
        // east face
        expect(outs[0].x + outs[0].width / 2).toBeCloseTo(100 + 80, 0);
    });
});

describe("hand-built GDL → MSAGL (no ELK)", () => {
    it("routes a simple two-box edge from authored positions", async () => {
        let nodes: GeoNode[] = [
            {
                id: "A",
                x: 0,
                y: 100,
                width: 80,
                height: 40,
                parentId: null,
                ports: [
                    { id: "A::out::s", dir: "out", x: 0, y: 0, width: 8, height: 8 },
                ],
            },
            {
                id: "B",
                x: 300,
                y: 100,
                width: 80,
                height: 40,
                parentId: null,
                ports: [
                    { id: "B::in::s", dir: "in", x: 0, y: 0, width: 8, height: 8 },
                ],
            },
        ];
        nodes = placePortsEvenly(nodes);
        const edges: GeoEdge[] = [
            {
                id: "e0",
                sourceNodeId: "A",
                sourcePortId: "A::out::s",
                targetNodeId: "B",
                targetPortId: "B::in::s",
                // placeholder points — will be replaced
                points: [
                    { x: 0, y: 0 },
                    { x: 1, y: 1 },
                ],
            },
        ];
        const g: PositionedGraph = { nodes, edges, width: 400, height: 200 };
        const routed = await routeWithMsagl(g);
        expect(routed.nodes[0].x).toBe(0);
        expect(routed.nodes[1].x).toBe(300);
        expect(routed.edges[0].points.length).toBeGreaterThanOrEqual(2);
        // roughly left-to-right
        const pts = routed.edges[0].points;
        expect(pts[0].x).toBeLessThan(pts[pts.length - 1].x);
    });
});

// ===========================================================================
// REGRESSION: the vertical-stub bug on the real bitonic pipeline.
//
// Guards the fix derived in test/msagl-contract.test.ts finding 4. Before the
// fix, 24 of 40 edges left their source port vertically in a degenerate ~1px
// stub, and 5 vertical corridors carried more than one edge (visible overplot).
// ===========================================================================
describe("vertical-stub regression (contract finding 4)", () => {
    /** Which axis does the route move along first, leaving the source port? */
    const departureAxis = (pts: ReadonlyArray<{ x: number; y: number }>): "H" | "V" | "-" => {
        const p0 = pts[0];
        for (const p of pts) {
            const dx = Math.abs(p.x - p0.x);
            const dy = Math.abs(p.y - p0.y);
            if (dx > 0.5 || dy > 0.5) return dx > dy ? "H" : "V";
        }
        return "-";
    };

    /**
     * Vertical runs as (x, y0, y1) spans. Segments are NOT exactly axis-aligned
     * (MSAGL leaves ~1px of x drift), so "vertical" means dy>4 && dx<=4 — an
     * exact dx<1 test finds nothing.
     */
    const verticalRuns = (
        edges: ReadonlyArray<{ id: string; points: ReadonlyArray<{ x: number; y: number }> }>,
    ): Array<{ id: string; x: number; y0: number; y1: number }> => {
        const out: Array<{ id: string; x: number; y0: number; y1: number }> = [];
        for (const e of edges) {
            for (let k = 1; k < e.points.length; k++) {
                const a = e.points[k - 1];
                const b = e.points[k];
                if (Math.abs(b.y - a.y) > 4 && Math.abs(b.x - a.x) <= 4) {
                    out.push({
                        id: e.id,
                        x: (a.x + b.x) / 2,
                        y0: Math.min(a.y, b.y),
                        y1: Math.max(a.y, b.y),
                    });
                }
            }
        }
        return out;
    };

    /**
     * Pairs of vertical runs closer than `tol` in x whose y-spans overlap —
     * i.e. that a reader cannot tell apart. This supersedes an earlier
     * "distinct corridor x" count, which passed at zero while the rendered
     * picture still showed lines on top of each other: two runs 2px apart are
     * two distinct x values but one visual line.
     */
    const collidingRuns = (
        edges: ReadonlyArray<{ id: string; points: ReadonlyArray<{ x: number; y: number }> }>,
        tol: number,
    ): number => {
        const rs = verticalRuns(edges);
        let pairs = 0;
        for (let i = 0; i < rs.length; i++) {
            for (let j = i + 1; j < rs.length; j++) {
                const a = rs[i];
                const b = rs[j];
                if (Math.abs(a.x - b.x) <= tol && a.y0 < b.y1 - 1 && b.y0 < a.y1 - 1) pairs++;
            }
        }
        return pairs;
    };

    const buildAligned = async () => {
        const { geometry } = await layoutWithElk(bitonicExample.graph);
        return alignStageBaselines(geometry);
    };

    it("every edge leaves its source port horizontally", async () => {
        const routed = await routeWithMsagl(await buildAligned());
        const axes = routed.edges.map((e) => departureAxis(e.points));
        expect(axes.length).toBe(40);
        expect(
            axes.filter((a) => a === "V").length,
            "no edge should leave a port with a vertical stub",
        ).toBe(0);
    });

    it("no two vertical runs are visually indistinguishable", async () => {
        // MEASURED: separation is real but tight. At 6px no pair collides; at
        // 12px, 23 pairs do. So routes are legible only at high zoom — the
        // renderer's stroke width and the reader's zoom decide whether this
        // reads as clean. Tightening this bound is a routing-quality task, not
        // a correctness one; see the note in the bitonic example.
        const routed = await routeWithMsagl(await buildAligned());
        expect(collidingRuns(routed.edges, 6), "runs within 6px must not overlap").toBe(0);
    });

    it("documents the current 12px crowding (tighten as routing improves)", async () => {
        const routed = await routeWithMsagl(await buildAligned());
        expect(collidingRuns(routed.edges, 12)).toBeLessThanOrEqual(23);
    });

    it("clampPorts:false still reproduces the original bug", async () => {
        // Pins the CAUSE, not just the symptom: if this ever stops failing,
        // MSAGL's port-attachment behaviour changed and the fix may be moot.
        const routed = await routeWithMsagl(await buildAligned(), { clampPorts: false });
        const vs = routed.edges.filter((e) => departureAxis(e.points) === "V").length;
        expect(vs, "unclamped ports should still produce vertical stubs").toBeGreaterThan(0);
    });

    it("clamping does not move any node box", async () => {
        const aligned = await buildAligned();
        const routed = await routeWithMsagl(aligned);
        for (const before of aligned.nodes) {
            const after = routed.nodes.find((n) => n.id === before.id)!;
            expect(after.x).toBe(before.x);
            expect(after.y).toBe(before.y);
            expect(after.width).toBe(before.width);
            expect(after.height).toBe(before.height);
        }
    });
});
