// @vitest-environment jsdom
// ===========================================================================
// RENDER GEOMETRY
//
// The bug this exists to prevent:
//   Intra-compound edges were drawn at offset (0,0) while ELK reported their
//   route in the *parent's* coordinate space -- so every edge inside a compound
//   node was shifted by the compound's position and dangled in mid-air.
//
// After G2 the renderer consumes absolute PositionedGraph, so the offset bug
// class is gone at the type level. These tests still assert WHERE things are.
// ===========================================================================
import { describe, it, expect, beforeAll } from "vitest";
import { renderGraph } from "../src/renderer";
import type { GraphData } from "../src/types";

beforeAll(() => {
    // jsdom has no SVG geometry engine; the Player calls these when indexing paths.
    const proto = (globalThis as unknown as { SVGElement?: { prototype: Record<string, unknown> } })
        .SVGElement?.prototype;
    if (proto) {
        proto.getTotalLength ??= () => 100;
        proto.getPointAtLength ??= () => ({ x: 0, y: 0 });
    }
});

const src = (line: number) => ({ file: "test.py", line });

/** One compound with two leaves and one edge between them (LCA = the compound). */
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

/** Parse the first coordinate pair out of an SVG path `d` attribute. */
function firstPoint(d: string): { x: number; y: number } {
    const m = d.match(/M\s*(-?[\d.]+)[,\s]+(-?[\d.]+)/);
    if (!m) throw new Error(`cannot parse path: ${d}`);
    return { x: parseFloat(m[1]), y: parseFloat(m[2]) };
}

function lastPoint(d: string): { x: number; y: number } {
    const pts = [...d.matchAll(/(-?[\d.]+)[,\s]+(-?[\d.]+)/g)];
    const last = pts[pts.length - 1];
    return { x: parseFloat(last[1]), y: parseFloat(last[2]) };
}

const near = (a: number, b: number, tol = 2) => Math.abs(a - b) <= tol;

describe("edge geometry — intra-compound edges land on their ports", () => {
    it("the drawn path starts at the writer's port in ABSOLUTE coords", async () => {
        const el = document.createElement("div");
        document.body.appendChild(el);
        const { layout } = await renderGraph(el, nested, null, {});

        // GDL ports are already absolute.
        const a = layout.nodes.find((n) => n.id === "p.a")!;
        const outPort = a.ports.find((q) => q.id.includes("::out::"))!;
        // EAST port: wire attaches at the outer (right) face.
        const portFaceX = outPort.x + outPort.width;

        const path = el.querySelector('path.cw-edge[data-signal="s"]');
        expect(path, "no edge path rendered").not.toBeNull();
        const start = firstPoint(path!.getAttribute("d")!);

        expect(near(start.x, portFaceX)).toBe(true);
    });

    it("the drawn path ends at the reader's port in ABSOLUTE coords", async () => {
        const el = document.createElement("div");
        document.body.appendChild(el);
        const { layout } = await renderGraph(el, nested, null, {});

        const b = layout.nodes.find((n) => n.id === "p.b")!;
        const inPort = b.ports.find((q) => q.id.includes("::in::"))!;
        // WEST port: wire attaches at the outer (left) face.
        const portFaceX = inPort.x;

        const path = el.querySelector('path.cw-edge[data-signal="s"]')!;
        const end = lastPoint(path.getAttribute("d")!);

        expect(near(end.x, portFaceX)).toBe(true);
    });

    it("the edge is NOT at a parent-relative (buggy) position", async () => {
        const el = document.createElement("div");
        document.body.appendChild(el);
        const { layout } = await renderGraph(el, nested, null, {});

        const p = layout.nodes.find((n) => n.id === "p")!;
        const a = layout.nodes.find((n) => n.id === "p.a")!;
        const outPort = a.ports.find((q) => q.id.includes("::out::"))!;

        // The OLD, WRONG value: node-local port x as if the compound were at 0.
        // Absolute port x minus compound x is the local coordinate; drawing
        // there (without adding p.x) was the bug.
        const localPortX = (outPort.x - p.x) + outPort.width;

        const path = el.querySelector('path.cw-edge[data-signal="s"]')!;
        const start = firstPoint(path.getAttribute("d")!);

        expect(p.x).toBeGreaterThan(0);                    // the compound IS offset
        expect(near(start.x, localPortX)).toBe(false);     // and we did NOT draw there
    });
});

describe("paint order — compound rects must not cover their edges", () => {
    it("edges are painted AFTER compound rects and BEFORE leaves", async () => {
        const el = document.createElement("div");
        document.body.appendChild(el);
        await renderGraph(el, nested, null, {});

        // Document order == paint order in SVG.
        const all = [...el.querySelectorAll(
            "g.cw-node--compound, path.cw-edge, g.cw-node--leaf",
        )];
        const kindOf = (n: Element): string =>
            n.classList.contains("cw-node--compound") ? "compound"
                : n.classList.contains("cw-node--leaf") ? "leaf"
                    : "edge";
        const order = all.map(kindOf);

        const firstCompound = order.indexOf("compound");
        const firstEdge = order.indexOf("edge");
        const firstLeaf = order.indexOf("leaf");

        expect(firstCompound).toBeGreaterThanOrEqual(0);
        expect(firstEdge).toBeGreaterThanOrEqual(0);
        expect(firstLeaf).toBeGreaterThanOrEqual(0);
        expect(firstCompound).toBeLessThan(firstEdge);  // compounds under edges
        expect(firstEdge).toBeLessThan(firstLeaf);      // edges under leaves
    });
});
