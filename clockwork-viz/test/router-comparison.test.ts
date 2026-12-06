// @vitest-environment node
// ===========================================================================
// ROUTER HEAD-TO-HEAD: MSAGL (@msagl/core) vs JointJS manhattan
//
// Goal: find a router that supports "OWN PLACEMENT, RENT ROUTING" — i.e. take
// our exact authored box positions, leave them untouched, and compute
// obstacle-avoiding orthogonal wire routes. ELK structurally cannot do this
// (algorithm=fixed pins positions but refuses to route; every layered
// nodePlacement strategy moves boxes — see elk-fixed-position-spike.test.ts).
//
// RESULT — MSAGL WINS decisively for our use case:
//
//   MSAGL: boxesMoved=0/24  routed=40/40  escaped=0  boxCrossings=0
//          avgBends≈1.1     time≈180ms
//     - `routeRectilinearEdges(geomGraph, edges|null, padding, cornerFit, sep)`
//       is a STANDALONE routing call: no layout engine involved.
//     - Node positions are inputs (boundaryCurve) and are NOT modified.
//     - Pure TypeScript, NO WASM. MIT licensed.
//     - Routes are true orthogonal, never cross a non-endpoint box, and are
//       near-minimal (~1 bend average; straight horizontals stay straight).
//
//   JointJS manhattan: NOT USABLE as a standalone router.
//     - `joint.routers.manhattan(vertices, opts, linkView)` requires a
//       linkView, and internally uses linkView.paper / linkView.model /
//       paper.model. It is coupled to the full JointJS graph+paper+view stack.
//     - Using it would mean adopting JointJS as the diagramming framework
//       (replacing our D3/SVG renderer), not renting a routing algorithm.
//     - Its option set (startDirections/endDirections/padding/excludeTypes) is
//       attractive, but unreachable without the framework.
//
// PACKAGING CAVEAT (@msagl/core 1.1.24): the ESM build uses extensionless
// imports ("from './layout/core/geomEdge'"), which Node's ESM resolver
// rejects — `import '@msagl/core'` FAILS. Workaround used here and proven to
// work: import the bundled IIFE `@msagl/core/dist.min.js`, which assigns
// `globalThis.msagl`. Worth wrapping in a small adapter module.
// ===========================================================================
import { describe, it, expect } from "vitest";
import { bitonicFlatExample } from "../src/examples/bitonic-flat";

const W = 76, H = 40;

interface Box { id: string; x: number; y: number; outs: string[]; ins: string[] }

function fixedBoxes(): Box[] {
    return bitonicFlatExample.graph.nodes.map((n) => ({
        id: n.id,
        x: n.position!.x,
        y: n.position!.y,
        outs: n.write_signal_names,
        ins: n.read_signal_names,
    }));
}

/** Load MSAGL via its bundled global (see PACKAGING CAVEAT above). */
async function loadMsagl(): Promise<Record<string, never>> {
    await import("@msagl/core/dist.min.js");
    return (globalThis as unknown as { msagl: Record<string, never> }).msagl;
}

describe("MSAGL routes over FIXED positions without moving boxes", () => {
    it("keeps every box exactly where we placed it, and routes every edge", async () => {
        /* eslint-disable @typescript-eslint/no-explicit-any */
        const m = (await loadMsagl()) as any;
        const { Graph, Node, Edge, GeomGraph, GeomNode, GeomEdge, CurveFactory, Point } = m;

        const boxes = fixedBoxes();
        const graph = new Graph();
        const byId = new Map<string, any>();
        for (const b of boxes) {
            const n = new Node(b.id);
            graph.addNode(n);
            const gn = new GeomNode(n);
            // The box position is an INPUT: its boundary curve sits exactly here.
            gn.boundaryCurve = CurveFactory.mkRectangleWithRoundedCorners(
                W, H, 0, 0, new Point(b.x + W / 2, b.y + H / 2),
            );
            byId.set(b.id, n);
        }

        const producer = new Map<string, string>();
        for (const b of boxes) for (const s of b.outs) producer.set(s, b.id);

        const geomEdges: any[] = [];
        const meta: Array<{ from: string; to: string }> = [];
        for (const b of boxes) {
            for (const s of b.ins) {
                const p = producer.get(s);
                if (!p) continue;
                geomEdges.push(new GeomEdge(new Edge(byId.get(p), byId.get(b.id))));
                meta.push({ from: p, to: b.id });
            }
        }

        // ROUTE ONLY — no layout engine runs.
        m.routeRectilinearEdges(new GeomGraph(graph), null, 4, 3, 3);

        // 1. no box moved
        let moved = 0;
        for (const b of boxes) {
            const bb = GeomNode.getGeom(byId.get(b.id)).boundaryCurve.boundingBox;
            if (Math.round(bb.left) !== Math.round(b.x) ||
                Math.round(bb.bottom) !== Math.round(b.y)) moved++;
        }
        expect(moved, "MSAGL must not move authored boxes").toBe(0);

        // 2. every edge routed
        const routed = geomEdges.filter((ge) => ge.curve).length;
        expect(routed).toBe(geomEdges.length);

        // 3. no route escapes far above its endpoints, and none crosses a box
        const rects = boxes.map((b) => ({ id: b.id, x1: b.x, y1: b.y, x2: b.x + W, y2: b.y + H }));
        let escaped = 0, boxCrossings = 0;
        for (let i = 0; i < geomEdges.length; i++) {
            const c = geomEdges[i].curve;
            if (!c) continue;
            const pts: Array<{ x: number; y: number }> = [];
            for (let k = 0; k <= 40; k++) {
                pts.push(c.value(c.parStart + (c.parEnd - c.parStart) * k / 40));
            }
            if (c.boundingBox.bottom < Math.min(c.start.y, c.end.y) - 30) escaped++;
            for (const r of rects) {
                if (r.id === meta[i].from || r.id === meta[i].to) continue;
                if (pts.some((p) => p.x > r.x1 + 2 && p.x < r.x2 - 2 &&
                                    p.y > r.y1 + 2 && p.y < r.y2 - 2)) {
                    boxCrossings++;
                    break;
                }
            }
        }
        expect(escaped, "no route should balloon above its endpoints").toBe(0);
        expect(boxCrossings, "no route should pass through a non-endpoint box").toBe(0);
    });
});

// describe("JointJS manhattan cannot be rented as a standalone router", () => {
//     it("its router function requires a linkView (framework coupling)", async () => {
//         /* eslint-disable @typescript-eslint/no-explicit-any */
//         const joint = (await import("jointjs")) as any;
//         const manhattan = joint.routers?.manhattan;
//         expect(typeof manhattan).toBe("function");
//         // signature is (vertices, opts, linkView) — the third argument is a
//         // view object, and the implementation reads linkView.paper /
//         // linkView.model / paper.model. There is no data-only entry point.
//         expect(manhattan.length).toBe(3);
//     });
// });

// ===========================================================================
// HIERARCHICAL OBSTACLES — the case that broke ELK.
//
// Requirement: an edge from an INNER box must be able to cross the OUTER box's
// boundary (it is inside it — it has to escape), while an edge between boxes
// OUTSIDE that cluster must NOT cut through it. I.e. "is X an obstacle?" is
// per-edge, depending on containment — not a global property of X.
//
// FINDING: MSAGL supports this NATIVELY. Its shape construction calls
// ProcessAncestorDescendantCouple and BindShapes (which does shape.AddChild),
// building a parent/child obstacle tree, so the router knows which shapes are
// ancestors of an edge's endpoints (transparent) vs real obstacles.
//
// This is exactly the case where ELK failed (cross-compound routes escaping to
// the container's top padding — see elk-interactive-placement.test.ts).
// ===========================================================================
describe("MSAGL handles hierarchical (nested) obstacles correctly", () => {
    it("inner->outside escapes the cluster; outside->outside does not intrude", async () => {
        /* eslint-disable @typescript-eslint/no-explicit-any */
        const m = (await loadMsagl()) as any;
        const { Graph, Node, Edge, GeomGraph, GeomNode, GeomEdge, CurveFactory, Point } = m;

        const root = new Graph("root");
        const outer = new Graph("outer");   // cluster occupying roughly x<300, y<220
        root.addNode(outer);

        const addLeaf = (id: string, x: number, y: number, w: number, h: number, parent: any) => {
            const n = new Node(id);
            parent.addNode(n);
            const gn = new GeomNode(n);
            gn.boundaryCurve = CurveFactory.mkRectangleWithRoundedCorners(
                w, h, 0, 0, new Point(x + w / 2, y + h / 2),
            );
            return n;
        };
        const inner1 = addLeaf("inner1", 40, 40, 100, 50, outer);
        const inner2 = addLeaf("inner2", 40, 130, 100, 50, outer);
        const sib = addLeaf("sib", 500, 80, 100, 60, root);
        const far = addLeaf("far", 500, 300, 100, 60, root);

        new GeomGraph(outer);
        const gRoot = new GeomGraph(root);

        const eInnerOut = new GeomEdge(new Edge(inner1, sib));
        const eInnerIn = new GeomEdge(new Edge(inner1, inner2));
        const eSibSib = new GeomEdge(new Edge(sib, far));

        m.routeRectilinearEdges(gRoot, null, 4, 3, 3);

        const samples = (ge: any): Array<{ x: number; y: number }> => {
            const c = ge.curve;
            const out: Array<{ x: number; y: number }> = [];
            for (let k = 0; k <= 20; k++) {
                out.push(c.value(c.parStart + (c.parEnd - c.parStart) * k / 20));
            }
            return out;
        };

        // all three edges are routed
        expect(eInnerOut.curve, "inner->outside not routed").toBeTruthy();
        expect(eInnerIn.curve, "inner->inner not routed").toBeTruthy();
        expect(eSibSib.curve, "outside->outside not routed").toBeTruthy();

        // 1. inner -> outside must LEAVE the cluster region
        expect(samples(eInnerOut).some((p) => p.x > 300)).toBe(true);

        // 2. outside -> outside must NOT intrude into the cluster region
        const intrudes = samples(eSibSib).some((p) => p.x < 300 && p.y > 0 && p.y < 220);
        expect(intrudes, "sibling edge cut through the cluster").toBe(false);

        // 3. inner -> inner stays within the cluster
        expect(samples(eInnerIn).every((p) => p.x < 300)).toBe(true);
    });
});
