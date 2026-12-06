// @vitest-environment node
// ===========================================================================
// MSAGL BEHAVIOURAL CONTRACT — what the router guarantees about obstacles and
// cluster (compound) geometry.
//
// These are the facts the geometry adapter (G1-G3) is built on. Each was
// established by probing @msagl/core 1.1.24 and is asserted here so that an
// upgrade or a wrong assumption surfaces as a test failure.
//
// SUMMARY OF FINDINGS
//
// 1. OBSTACLES ARE GLOBAL TO A ROUTING PASS.
//    Every node present in the graph handed to routeRectilinearEdges() acts as
//    an obstacle for every edge in that pass — INCLUDING nodes with no edges of
//    their own. There is no per-edge obstacle argument.
//    => Per-edge obstacle policy = one routing pass per obstacle set (or the
//       containment tree, below). Caveat: edges only nudge/separate against each
//       other WITHIN a pass, so prefer one pass.
//    => Useful hack: an unconnected "virtual" node reserves a keep-out region
//       and steers routes, without being drawn.
//
// 2. AN AUTHORED CLUSTER BOX IS RESPECTED AND NOT SHRUNK BY ROUTING.
//    Setting GeomGraph.boundingBox gives a compound an exact position+size, and
//    routeRectilinearEdges() leaves it untouched. Recomputation happens ONLY if
//    we explicitly call pumpTheBoxToTheGraphWithMargins(), which fits the box to
//    the children (it both GROWS and SHRINKS).
//    => Cluster geometry is authored-or-derived, our choice, per cluster. This
//       is what lets us give sibling clusters identical sizes and a common
//       baseline — precisely what ELK's compound placement refused to do.
//    => NOTE the factory is Rectangle.mkLeftBottomSize(left, bottom, Size);
//       mkLeftBottomTopRight does NOT exist.
//
// 3. HIERARCHY AND GEOMETRY ARE INDEPENDENT — NOTHING IS AUTO-CORRECTED.
//    A child may be positioned entirely OUTSIDE its declared parent's authored
//    box. MSAGL does not complain, does not move the child, and does not resize
//    the parent; routing proceeds from the child's real position.
//    => Keeping children visually inside their parent is OUR discipline, not an
//       invariant MSAGL enforces. If we derive the box (pump) it always fits; if
//       we author it, we must place children consistently ourselves.
// ===========================================================================
import { describe, it, expect } from "vitest";
import { layoutWithElk } from "../src/elk-adapter";
import { bitonicExample, alignStageBaselines } from "../src/examples/bitonic";
import { routeWithMsagl } from "../src/msagl-adapter";

/** Load MSAGL via its bundled global (the ESM entry of 1.1.24 is broken). */
async function loadMsagl(): Promise<any> {
    /* eslint-disable @typescript-eslint/no-explicit-any */
    await import("@msagl/core/dist.min.js");
    return (globalThis as unknown as { msagl: any }).msagl;
}

/** Sample N points along a routed edge's curve. */
function samplePoints(geomEdge: any, n = 40): Array<{ x: number; y: number }> {
    const c = geomEdge.curve;
    const out: Array<{ x: number; y: number }> = [];
    for (let k = 0; k <= n; k++) {
        out.push(c.value(c.parStart + (c.parEnd - c.parStart) * k / n));
    }
    return out;
}

describe("1. obstacles are global to a routing pass", () => {
    it("an unconnected node still deflects an unrelated edge", async () => {
        const m = await loadMsagl();
        const { Graph, Node, Edge, GeomGraph, GeomNode, GeomEdge, CurveFactory, Point, FloatingPort } = m;

        /** Route A->B, optionally with an unconnected wall sitting between them. */
        const routeWithWall = (includeWall: boolean): Array<{ x: number; y: number }> => {
            const g = new Graph("g");
            const mk = (id: string, x: number, y: number, w: number, h: number): any => {
                const n = new Node(id);
                g.addNode(n);
                const gn = new GeomNode(n);
                gn.boundaryCurve = CurveFactory.mkRectangleWithRoundedCorners(
                    w, h, 0, 0, new Point(x + w / 2, y + h / 2));
                return n;
            };
            const A = mk("A", 0, 100, 80, 40);
            // The wall has NO edges — it is purely an obstacle.
            if (includeWall) mk("WALL", 200, 0, 60, 190);
            const B = mk("B", 450, 100, 80, 40);

            const ge = new GeomEdge(new Edge(A, B));
            ge.sourcePort = new FloatingPort(GeomNode.getGeom(A).boundaryCurve, new Point(80, 120));
            ge.targetPort = new FloatingPort(GeomNode.getGeom(B).boundaryCurve, new Point(450, 120));

            m.routeRectilinearEdges(new GeomGraph(g), null, 4, 3, 3);
            return samplePoints(ge);
        };

        const clear = routeWithWall(false);
        const blocked = routeWithWall(true);

        // With no wall the route is a single flat line at the port height.
        const clearYs = new Set(clear.map((p) => Math.round(p.y)));
        expect(clearYs.size, "unobstructed route should be flat").toBe(1);

        // With the (edgeless) wall present the route is forced to deviate.
        const blockedYs = new Set(blocked.map((p) => Math.round(p.y)));
        expect(blockedYs.size, "wall should deflect the route").toBeGreaterThan(1);
    });
});

describe("2. an authored cluster box is respected and not shrunk by routing", () => {
    it("keeps an explicitly-set cluster box across a routing pass", async () => {
        const m = await loadMsagl();
        const { Graph, Node, Edge, GeomGraph, GeomNode, GeomEdge, CurveFactory, Point, Rectangle, Size } = m;

        const root = new Graph("root");
        const outer = new Graph("outer");
        root.addNode(outer);
        const mk = (id: string, x: number, y: number, w: number, h: number, parent: any): any => {
            const n = new Node(id);
            parent.addNode(n);
            const gn = new GeomNode(n);
            gn.boundaryCurve = CurveFactory.mkRectangleWithRoundedCorners(
                w, h, 0, 0, new Point(x + w / 2, y + h / 2));
            return n;
        };
        // A deliberately TINY child inside a deliberately LARGE authored parent.
        const child = mk("child", 10, 10, 1, 1, outer);
        const sib = mk("sib", 300, 50, 80, 40, root);

        const gOuter = new GeomGraph(outer);
        const gRoot = new GeomGraph(root);
        gOuter.boundingBox = Rectangle.mkLeftBottomSize(5, 5, new Size(100, 100));

        const box = () => {
            const b = gOuter.boundingBox;
            return {
                left: Math.round(b.left), bottom: Math.round(b.bottom),
                w: Math.round(b.width), h: Math.round(b.height),
            };
        };
        expect(box()).toEqual({ left: 5, bottom: 5, w: 100, h: 100 });

        new GeomEdge(new Edge(child, sib));
        m.routeRectilinearEdges(gRoot, null, 4, 3, 3);

        // Routing must NOT have resized or moved the cluster.
        expect(box(), "routing changed the authored cluster box").toEqual({
            left: 5, bottom: 5, w: 100, h: 100,
        });
    });

    it("pumpTheBoxToTheGraphWithMargins() recomputes the box (and can SHRINK it)", async () => {
        const m = await loadMsagl();
        const { Graph, Node, GeomGraph, GeomNode, CurveFactory, Point, Rectangle, Size } = m;

        const root = new Graph("root");
        const outer = new Graph("outer");
        root.addNode(outer);
        const n = new Node("child");
        outer.addNode(n);
        const gn = new GeomNode(n);
        gn.boundaryCurve = CurveFactory.mkRectangleWithRoundedCorners(1, 1, 0, 0, new Point(10.5, 10.5));

        const gOuter = new GeomGraph(outer);
        new GeomGraph(root);
        gOuter.boundingBox = Rectangle.mkLeftBottomSize(5, 5, new Size(100, 100));
        expect(Math.round(gOuter.boundingBox.width)).toBe(100);

        // Explicitly deriving the box fits it to the children — here, shrinking.
        gOuter.pumpTheBoxToTheGraphWithMargins();
        expect(Math.round(gOuter.boundingBox.width)).toBeLessThan(100);
    });
});

describe("3. hierarchy and geometry are independent — nothing is auto-corrected", () => {
    it("a child positioned OUTSIDE its authored parent is left alone, and routing still works", async () => {
        const m = await loadMsagl();
        const { Graph, Node, Edge, GeomGraph, GeomNode, GeomEdge, CurveFactory, Point, Rectangle, Size } = m;

        const root = new Graph("root");
        const outer = new Graph("outer");
        root.addNode(outer);
        const mk = (id: string, x: number, y: number, w: number, h: number, parent: any): any => {
            const nd = new Node(id);
            parent.addNode(nd);
            const gn = new GeomNode(nd);
            gn.boundaryCurve = CurveFactory.mkRectangleWithRoundedCorners(
                w, h, 0, 0, new Point(x + w / 2, y + h / 2));
            return nd;
        };
        // "outer" is authored at (0,0) 100x100 but its child sits far away.
        const child = mk("child", 400, 400, 60, 40, outer);
        const sib = mk("sib", 700, 100, 60, 40, root);

        const gOuter = new GeomGraph(outer);
        const gRoot = new GeomGraph(root);
        gOuter.boundingBox = Rectangle.mkLeftBottomSize(0, 0, new Size(100, 100));

        const ge = new GeomEdge(new Edge(child, sib));
        // No throw, no correction.
        expect(() => m.routeRectilinearEdges(gRoot, null, 4, 3, 3)).not.toThrow();

        expect({
            left: Math.round(gOuter.boundingBox.left),
            w: Math.round(gOuter.boundingBox.width),
            h: Math.round(gOuter.boundingBox.height),
        }, "parent was auto-adjusted to contain the stray child").toEqual({ left: 0, w: 100, h: 100 });

        // The edge routed from the child's REAL position, not from the parent box.
        expect(ge.curve).toBeTruthy();
        const pts = samplePoints(ge);
        expect(pts[0].x, "route should start near the child's actual position").toBeGreaterThan(300);
    });
});

// ===========================================================================
// 4. MIXED CONTAINMENT: a parent P with one child INSIDE its box and one child
//    positioned OUTSIDE it. An edge between the two children must route without
//    error, crossing P's boundary.
//
//    This is the scenario where declared hierarchy and actual geometry disagree
//    for one endpoint. MSAGL handles it: no throw, P's authored box is left
//    untouched, and the edge routes from B's real position into A.
//
//    HONEST SCOPE NOTE: this asserts that the mixed case WORKS. It does not
//    demonstrate that the declared hierarchy is what grants passage through P —
//    a probe comparing "B declared inside P" against "B declared as a root
//    sibling" produced identical routes, because A being inside P already makes
//    P an ancestor (hence transparent) for any edge touching A. Isolating the
//    hierarchy effect would need a case where NEITHER endpoint is inside P.
// ===========================================================================
describe("4. mixed containment: one child inside P, one outside", () => {
    it("routes B->A across P's boundary without error, leaving P's box intact", async () => {
        const m = await loadMsagl();
        const { Graph, Node, Edge, GeomGraph, GeomNode, GeomEdge, CurveFactory, Point, Rectangle, Size } = m;

        const root = new Graph("root");
        const P = new Graph("P");
        root.addNode(P);
        const mk = (id: string, x: number, y: number, w: number, h: number, parent: any): any => {
            const n = new Node(id);
            parent.addNode(n);
            const gn = new GeomNode(n);
            gn.boundaryCurve = CurveFactory.mkRectangleWithRoundedCorners(
                w, h, 0, 0, new Point(x + w / 2, y + h / 2));
            return n;
        };

        // P is authored at (0,0) 200x200.
        //   A is a child of P and sits INSIDE  (40,40).
        //   B is a child of P but sits OUTSIDE (500,500).
        const A = mk("A", 40, 40, 60, 40, P);
        const B = mk("B", 500, 500, 60, 40, P);

        const gP = new GeomGraph(P);
        const gRoot = new GeomGraph(root);
        gP.boundingBox = Rectangle.mkLeftBottomSize(0, 0, new Size(200, 200));

        const ge = new GeomEdge(new Edge(B, A));
        expect(() => m.routeRectilinearEdges(gRoot, null, 4, 3, 3)).not.toThrow();

        // the edge is routed
        expect(ge.curve, "B->A was not routed").toBeTruthy();

        // P's authored box is untouched by the stray child and by routing
        expect({
            left: Math.round(gP.boundingBox.left),
            bottom: Math.round(gP.boundingBox.bottom),
            w: Math.round(gP.boundingBox.width),
            h: Math.round(gP.boundingBox.height),
        }).toEqual({ left: 0, bottom: 0, w: 200, h: 200 });

        // the route genuinely spans from B's real position into P's region
        const pts = samplePoints(ge, 60);
        const startsAtB = pts[0].x > 400 && pts[0].y > 400;
        const endsInsideP = pts.some((p) => p.x >= 0 && p.x <= 200 && p.y >= 0 && p.y <= 200);
        expect(startsAtB, "route should start at B's actual position").toBe(true);
        expect(endsInsideP, "route should reach into P's region to meet A").toBe(true);
    });
});

// ===========================================================================
// 5. FAN-OUT: one source port driving several targets.
//
// The common hardware case (one driver, many readers). In the domain model a
// GraphEdge has one writer and MANY reader_ids; the adapter expands that into
// one GeoEdge per reader, all sharing a source port.
//
// FINDING: MSAGL accepts many edges attached to the SAME source point without
// complaint, routes all of them, and each honours the exact shared origin.
// There is no "one edge per port" constraint.
//
// It also produces a naturally bus-like shape: routes leaving a shared origin
// run together along the common horizontal, then branch at a shared trunk x
// (measured: two of three fan-out edges both turned at x=240). That trunk x did
// NOT change with the edgeSeparation parameter (tried 3 / 15 / 30) — the shared
// leg is a consequence of shortest orthogonal paths from a common origin, not
// of a bundling feature. Good news for fan-out legibility, but note it means
// the shared segment is drawn by several overlapping polylines: if fan-out
// wires need distinct styling or hit-testing along that leg, the renderer must
// handle the overlap itself (this is the S5/S6 signal-bundling question).
// ===========================================================================
describe("5. fan-out: many edges may share one source port", () => {
    it("routes every fan-out edge from the exact shared origin", async () => {
        const m = await loadMsagl();
        const { Graph, Node, Edge, GeomGraph, GeomNode, GeomEdge, CurveFactory, Point, FloatingPort } = m;

        const g = new Graph("g");
        const mk = (id: string, x: number, y: number): any => {
            const n = new Node(id);
            g.addNode(n);
            const gn = new GeomNode(n);
            gn.boundaryCurve = CurveFactory.mkRectangleWithRoundedCorners(
                80, 40, 0, 0, new Point(x + 40, y + 20));
            return n;
        };
        const A = mk("A", 0, 200);
        const targets = [mk("T1", 400, 0), mk("T2", 400, 200), mk("T3", 400, 400)];

        const sourceCurve = GeomNode.getGeom(A).boundaryCurve;
        const SHARED = new Point(80, 220);   // ONE origin for all three edges

        const edges = targets.map((T: any, i: number) => {
            const ge = new GeomEdge(new Edge(A, T));
            ge.sourcePort = new FloatingPort(sourceCurve, SHARED);
            ge.targetPort = new FloatingPort(
                GeomNode.getGeom(T).boundaryCurve, new Point(400, 20 + i * 200));
            return ge;
        });

        expect(() => m.routeRectilinearEdges(new GeomGraph(g), null, 4, 3, 3)).not.toThrow();

        // every fan-out branch is routed...
        expect(edges.every((ge: any) => ge.curve), "not all fan-out edges routed").toBe(true);

        // ...and each starts exactly at the shared source point
        for (const ge of edges) {
            expect(ge.curve.start.x).toBeCloseTo(80, 1);
            expect(ge.curve.start.y).toBeCloseTo(220, 1);
        }

        // each reaches its own distinct target
        const endYs = edges.map((ge: any) => Math.round(ge.curve.end.y));
        expect(new Set(endYs).size, "fan-out branches should end at distinct targets").toBe(3);
    });
});


// ===========================================================================
// 4. A PORT POINT MORE THAN ~3px OUTSIDE ITS NODE FACE LOSES ITS DEPARTURE
//    DIRECTION — BUT ONLY WHEN THE NODE IS INSIDE A CLUSTER.
//    ("the vertical stub bug", found while debugging G3 on bitonic-8)
//
//    SYMPTOM. After ELK placement + alignStageBaselines() + routeWithMsagl(),
//    24 of 40 edges left their source port VERTICALLY and immediately, turning
//    inside a ~1px-wide band at the port before running east. Rendered, this is
//    a pile of overlapping stubs — unreadable. Measured on bitonic-8:
//        H=16  V=24   overplotted vertical corridors=5
//
//    ROOT CAUSE. NOT padding, NOT dy, NOT edgeSeparation, NOT the port API
//    (FloatingPort and RelativeFloatingPort behave identically here). It is the
//    interaction of two things, and BOTH are required:
//
//      (a) the port CENTER lies outside the node's boundary curve, and
//      (b) the node sits inside a cluster (compound) whose wall is a routing
//          obstacle between that port and the target.
//
//    With (a) alone the router still departs horizontally. With (b) alone it
//    also departs horizontally. Only together does it emit the stub: the port
//    point is in the gap between the node face and the cluster wall, MSAGL can
//    no longer attach it to a face of the obstacle, and the derived departure
//    direction collapses to the perpendicular.
//
//    HOW WE HIT (a): placePortsEvenly() (and ELK's own port boxes) center a
//    portSize=8 box ON the face — x = face - portSize/2 — so the box straddles
//    the face and its CENTER is exactly on it. That is correct. But the ELK
//    adapter emits port boxes whose centers sit portSize/2 = 4px OUTSIDE the
//    face (box right face x=186, port box x=186..194, center 190).
//
//    THRESHOLD IS ~3px AND IS INDEPENDENT OF THE PADDING ARGUMENT. Sweeping
//    routeRectilinearEdges padding over {0,2,4,8} moves it not at all:
//        overhang 0,1,2 -> H      overhang 3,4,5,6 -> V
//    So this is MSAGL's internal port-to-boundary snapping tolerance, not a
//    consequence of obstacle inflation. Do not try to tune padding around it.
//
//    FIX (validated on the real bitonic graph): clamp every port CENTER onto
//    its node's face before routing. Before -> after:
//        H=16 V=24 overplot=5 avgSeg=1.98
//        H=40 V= 0 overplot=0 avgSeg=3.85
//    Zero vertical stubs and zero overplotted corridors. avgSeg rises because
//    the routes now make their real turns out in the gutter, where they belong,
//    instead of degenerately at the port.
//
//    NOTE also measured: raising edgeSeparation does NOT fix this and costs a
//    lot of bends (sep 3 -> 1.98 seg/edge; sep 12 -> 6.67, V unchanged at 24).
// ===========================================================================
describe("4. a port center outside the node face loses its departure direction", () => {
    /** Which axis does the route move along first, leaving the source port? */
    const departureAxis = (pts: Array<{ x: number; y: number }>): "H" | "V" | "-" => {
        const p0 = pts[0];
        for (const p of pts) {
            const dx = Math.abs(p.x - p0.x);
            const dy = Math.abs(p.y - p0.y);
            if (dx > 0.5 || dy > 0.5) return dx > dy ? "H" : "V";
        }
        return "-";
    };

    /**
     * Two comparator-sized boxes facing each other, ports off-centre in y (as
     * in a real sorting network, so the route genuinely has to change row).
     *
     * `overhang` pushes each port CENTER that many px beyond its node face.
     * `cluster` wraps each node in a stage box with slack around it.
     * `padding` is the routeRectilinearEdges padding argument.
     */
    const routePair = async (
        overhang: number,
        cluster: boolean,
        padding = 4,
    ): Promise<"H" | "V" | "-"> => {
        const m = await loadMsagl();
        const { Graph, Node, Edge, GeomGraph, GeomNode, GeomEdge,
            CurveFactory, Point, Rectangle, Size, FloatingPort } = m;

        const root = new Graph("root");
        let parentL: any = root;
        let parentR: any = root;
        let clL: any = null;
        let clR: any = null;
        if (cluster) {
            clL = new Graph("L"); root.addNode(clL); parentL = clL;
            clR = new Graph("R"); root.addNode(clR); parentR = clR;
        }

        const mk = (id: string, x: number, y: number, parent: any): any => {
            const n = new Node(id);
            parent.addNode(n);
            const gn = new GeomNode(n);
            gn.boundaryCurve = CurveFactory.mkRectangleWithRoundedCorners(
                150, 56, 0, 0, new Point(x + 75, y + 28));
            return n;
        };

        // Same numbers as the real bitonic stage 0 / stage 1 comparators.
        const A = mk("A", 36, 48, parentL);
        const B = mk("B", 424, 48, parentR);

        if (cluster) {
            const gL = new GeomGraph(clL);
            gL.boundingBox = Rectangle.mkLeftBottomSize(12, 12, new Size(198, 336));
            const gR = new GeomGraph(clR);
            gR.boundingBox = Rectangle.mkLeftBottomSize(400, 12, new Size(198, 336));
        }

        const ge = new GeomEdge(new Edge(A, B));
        // A's right face is x=186; B's left face is x=424. Ports are off-centre
        // in y (65.33 vs 86.67) exactly like real comparator tracks.
        ge.sourcePort = new FloatingPort(
            GeomNode.getGeom(A).boundaryCurve, new Point(186 + overhang, 65.33));
        ge.targetPort = new FloatingPort(
            GeomNode.getGeom(B).boundaryCurve, new Point(424 - overhang, 86.67));

        m.routeRectilinearEdges(new GeomGraph(root), null, padding, 3, 3);
        return departureAxis(samplePoints(ge, 200));
    };

    it("departs horizontally when the port center is ON the face (inside a cluster)", async () => {
        expect(await routePair(0, true)).toBe("H");
    });

    it("departs VERTICALLY when the port center overhangs the face inside a cluster", async () => {
        // This is the bitonic bug reduced to two boxes: 4px is exactly what the
        // ELK adapter produces for a portSize=8 port box.
        expect(await routePair(4, true)).toBe("V");
    });

    it("needs BOTH conditions — overhang alone, with no cluster, is harmless", async () => {
        for (const overhang of [0, 2, 4, 8]) {
            expect(
                await routePair(overhang, false),
                `overhang ${overhang} without a cluster should still depart horizontally`,
            ).toBe("H");
        }
    });

    it("trips at ~3px of overhang, and the threshold ignores the padding argument", async () => {
        // If this ever becomes padding-dependent, the assumption behind the fix
        // (clamp ports to the face) has changed and should be re-derived.
        for (const padding of [0, 2, 4, 8]) {
            expect(await routePair(2, true, padding),
                `padding ${padding}: 2px overhang should be safe`).toBe("H");
            expect(await routePair(3, true, padding),
                `padding ${padding}: 3px overhang should trip`).toBe("V");
        }
    });
});

// ===========================================================================
// 5. THE RECTILINEAR ROUTER DOES NOT DISTRIBUTE ROUTES ACROSS AN OPEN CHANNEL.
//    It bunches every vertical run into a narrow band and will stack two runs
//    at the SAME x. No routing parameter changes this.
//
//    WHY THIS MATTERS. Finding 4 removed the degenerate vertical stubs at the
//    ports, but the bitonic drawing was still unreadable: parallel edges in the
//    gutter between two stages are not separable to the eye. That is a ROUTER
//    limitation, not a placement or renderer problem — measured below.
//
//    MEASURED on bitonic-8, gutter between stage 0 and stage 1:
//        available gutter (child box right -> next child box left): 238px
//        horizontal span MSAGL uses for its 6 vertical runs:          14px
//        two of those 6 runs share one x (e4_0 and e6_0 both at x=302.4)
//    i.e. it uses ~6% of the free width and still doubles up. There is no
//    crowding here to relieve: the space is simply unused.
//
//    NO KNOB FIXES IT. Sweeping routeRectilinearEdges over the whole aligned
//    bitonic graph, the routes do not change AT ALL:
//        edgeSeparation  3 -> minGap 7.00  avgSeg 2.90
//        edgeSeparation  6 -> minGap 7.00  avgSeg 2.90
//        edgeSeparation 10 -> minGap 7.00  avgSeg 2.90
//        edgeSeparation 16 -> minGap 7.00  avgSeg 2.90
//        edgeSeparation 24 -> minGap 7.00  avgSeg 2.90
//        padding 4/10/20/40 -> identical too
//
//    HISTORICAL NOTE, worth keeping. This block used to report that raising
//    edgeSeparation bought no separation but cost a lot of bends (3.85 -> 18.30
//    segments/edge). That bend explosion was NOT MSAGL — it was an artifact of
//    the adapter resampling the route curve and mistaking mid-arc samples for
//    corners. Once the adapter began reading MSAGL's segment list exactly, the
//    bend counts collapsed to a flat 2.90 and the knobs turned out to do
//    nothing whatsoever on this graph. The conclusion is unchanged and in fact
//    stronger; only the reason for avoiding the knobs is different.
//    The router snaps to an internal visibility grid derived from obstacle
//    corners; edgeSeparation nudges routes within that grid but expresses no
//    "spread across the available channel" intent. Do not tune these knobs to
//    chase legibility — the cost is bends, and the gap does not move.
//
//    NOTE this does NOT contradict the G3 evaluation in workflow/viz_steps.md.
//    router-comparison.test.ts measured boxesMoved / routed / escaped /
//    boxCrossings / avgBends, and every one of those still holds. Channel
//    UTILIZATION was never measured, so this passed silently.
//
//    => CONSEQUENCE FOR THE ARCHITECTURE ("we own placement, we rent routing"):
//       corridor assignment belongs on our side of that line too. For regular
//       structures (sorting networks, pipelines) assign each edge its own
//       corridor x and emit the polyline directly; keep MSAGL for irregular
//       topologies where obstacle avoidance actually earns its keep.
// ===========================================================================
describe("5. the router does not distribute routes across an open channel", () => {
    /**
     * Vertical runs as (x, y0, y1). Segments are not exactly axis-aligned —
     * MSAGL leaves ~1px of x drift — so "vertical" is dy>4 && dx<=4.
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

    /** Smallest x-distance between two vertical runs whose y-spans overlap. */
    const minOverlappingGap = (
        edges: ReadonlyArray<{ id: string; points: ReadonlyArray<{ x: number; y: number }> }>,
    ): number => {
        const rs = verticalRuns(edges);
        let min = Infinity;
        for (let i = 0; i < rs.length; i++) {
            for (let j = i + 1; j < rs.length; j++) {
                const a = rs[i];
                const b = rs[j];
                if (a.y0 < b.y1 - 1 && b.y0 < a.y1 - 1) {
                    min = Math.min(min, Math.abs(a.x - b.x));
                }
            }
        }
        return min === Infinity ? -1 : min;
    };

    const aligned = async () => {
        const { geometry } = await layoutWithElk(bitonicExample.graph);
        return alignStageBaselines(geometry);
    };

    it("uses only a sliver of the available gutter", async () => {
        const geo = await aligned();
        const byId = new Map(geo.nodes.map((n) => [n.id, n]));
        const k0 = geo.nodes.filter((n) => n.parentId === "L0");
        const k1 = geo.nodes.filter((n) => n.parentId === "L1");
        const childRight = Math.max(...k0.map((k) => k.x + k.width));
        const childLeft = Math.min(...k1.map((k) => k.x));
        const gutter = childLeft - childRight;
        expect(byId.get("L0"), "fixture sanity: stage L0 exists").toBeTruthy();
        expect(gutter, "fixture sanity: there is a wide gutter").toBeGreaterThan(200);

        const routed = await routeWithMsagl(geo);
        const inGutter = verticalRuns(routed.edges)
            .filter((r) => r.x > childRight - 20 && r.x < childLeft + 20)
            .map((r) => r.x);
        expect(inGutter.length, "several edges cross this gutter").toBeGreaterThan(4);

        const span = Math.max(...inGutter) - Math.min(...inGutter);
        // ~14px of ~238px. Assert it stays under a tenth of what is available:
        // if MSAGL ever starts spreading, this fails and the workaround can go.
        expect(span).toBeLessThan(gutter / 10);
    });

    it("puts two runs at the SAME x inside a single gutter", async () => {
        // In the stage-0 gutter, e4_0 and e6_0 both run at x=302.4. Their
        // y-spans do NOT overlap, so a global y-overlap test misses this — but
        // to a reader they are one line, and any future edge between them has
        // nowhere to go. Measured as: the 6 gutter runs occupy fewer than 6
        // distinct x positions.
        const routed = await routeWithMsagl(await aligned());
        const geo = await aligned();
        const childRight = Math.max(
            ...geo.nodes.filter((n) => n.parentId === "L0").map((k) => k.x + k.width));
        const childLeft = Math.min(
            ...geo.nodes.filter((n) => n.parentId === "L1").map((k) => k.x));
        const xs = verticalRuns(routed.edges)
            .filter((r) => r.x > childRight - 20 && r.x < childLeft + 20)
            .map((r) => Math.round(r.x * 10) / 10);
        const distinct = new Set(xs).size;
        expect(xs.length, "6 edges cross the stage-0 gutter").toBe(6);
        expect(distinct, "but they do not get 6 distinct corridors").toBeLessThan(xs.length);
    });

    it("edgeSeparation changes nothing on this graph", async () => {
        const geo = await aligned();
        const tight = await routeWithMsagl(geo, { edgeSeparation: 3 });
        const loose = await routeWithMsagl(geo, { edgeSeparation: 16 });

        const bends = (r: { edges: ReadonlyArray<{ points: ReadonlyArray<unknown> }> }): number =>
            r.edges.reduce((acc, e) => acc + e.points.length - 1, 0) / r.edges.length;

        // Same bends and the same worst-case separation: the knob is inert here.
        expect(bends(loose)).toBeCloseTo(bends(tight), 5);
        expect(minOverlappingGap(loose.edges))
            .toBeCloseTo(minOverlappingGap(tight.edges), 5);
    });

    it("padding does not affect separation at all", async () => {
        const geo = await aligned();
        const a = await routeWithMsagl(geo, { padding: 4, edgeSeparation: 10 });
        const b = await routeWithMsagl(geo, { padding: 40, edgeSeparation: 10 });
        expect(minOverlappingGap(a.edges)).toBeCloseTo(minOverlappingGap(b.edges), 1);
    });
});
