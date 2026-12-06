// ===========================================================================
// MSAGL → GDL router (G3)
//
// Pure routing over an existing PositionedGraph: node boxes and ports are
// INPUTS and must not move. MSAGL computes obstacle-avoiding orthogonal edge
// polylines; we sample the curves back into absolute GeoEdge.points.
//
// Packaging: @msagl/core@1.1.24's ESM entry is broken (extensionless imports).
// Load the bundled IIFE (`dist.min.js` → globalThis.msagl). See
// test/router-comparison.test.ts and test/msagl-contract.test.ts.
//
// Hierarchy: GDL is a flat list + parentId. Compounds become nested MSAGL
// Graph clusters with authored bounding boxes; leaves are Nodes. That is what
// gives correct obstacle transparency (inner→outer may cross the cluster
// boundary; outer→outer must not cut through it).
// ===========================================================================

import type {
    PositionedGraph,
    GeoNode,
    GeoEdge,
    GeoPort,
    GeoPoint,
    PortDirection,
} from "./geometry";
import { mkGeoEdge, portsById, isCompound } from "./geometry";

export interface MsaglRouteOptions {
    /** Obstacle padding around boxes. Default 4. */
    padding?: number;
    /** Corner fitting / rounding parameter passed to MSAGL. Default 3. */
    cornerFit?: number;
    /** Edge-edge separation. Default 3. */
    edgeSeparation?: number;
    /**
     * @deprecated No longer used. The route is read from MSAGL's segment list
     * exactly (see "Curve → orthogonal polyline" below); there is nothing to
     * sample. Kept so existing callers keep compiling.
     */
    samples?: number;
    /**
     * Clamp port centers onto their node faces before routing. Default true.
     * Prevents the vertical-stub bug (contract finding 4). Set false only to
     * reproduce the old behaviour in tests.
     */
    clampPorts?: boolean;
}

const DEFAULTS: Required<MsaglRouteOptions> = {
    padding: 4,
    cornerFit: 3,
    edgeSeparation: 3,
    samples: 0,
    clampPorts: true,
};

// ---------------------------------------------------------------------------
// MSAGL load (IIFE global)
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Msagl = any;

let _msagl: Msagl | null = null;

/** Load MSAGL once via the bundled IIFE. */
export async function loadMsagl(): Promise<Msagl> {
    if (_msagl) return _msagl;
    await import("@msagl/core/dist.min.js");
    _msagl = (globalThis as unknown as { msagl: Msagl }).msagl;
    if (!_msagl) {
        throw new Error("msagl-adapter: @msagl/core/dist.min.js did not assign globalThis.msagl");
    }
    return _msagl;
}

// ---------------------------------------------------------------------------
// Port placement (we own ports; MSAGL only routes to points we give it)
// ---------------------------------------------------------------------------

/**
 * Place ports evenly on node faces: `in` → WEST, `out` → EAST, `inout` → SOUTH.
 * Returns new GeoNode objects (does not mutate input). Absolute coordinates.
 *
 * Use when building a skeleton GDL without ELK, or after moving nodes so old
 * port boxes are stale. ELK-produced ports are already placed — call this only
 * when you need to recompute.
 */
export function placePortsEvenly(
    nodes: readonly GeoNode[],
    portSize = 8,
): GeoNode[] {
    return nodes.map((n) => {
        const byDir: Record<PortDirection, GeoPort[]> = { in: [], out: [], inout: [] };
        for (const p of n.ports) byDir[p.dir].push(p);

        const place = (list: GeoPort[], side: "west" | "east" | "south"): GeoPort[] => {
            if (list.length === 0) return [];
            const nPorts = list.length;
            return list.map((p, i) => {
                const t = (i + 1) / (nPorts + 1);
                if (side === "west") {
                    return {
                        ...p,
                        x: n.x - portSize / 2,
                        y: n.y + t * n.height - portSize / 2,
                        width: portSize,
                        height: portSize,
                    };
                }
                if (side === "east") {
                    return {
                        ...p,
                        x: n.x + n.width - portSize / 2,
                        y: n.y + t * n.height - portSize / 2,
                        width: portSize,
                        height: portSize,
                    };
                }
                // south
                return {
                    ...p,
                    x: n.x + t * n.width - portSize / 2,
                    y: n.y + n.height - portSize / 2,
                    width: portSize,
                    height: portSize,
                };
            });
        };

        return {
            ...n,
            ports: [
                ...place(byDir.in, "west"),
                ...place(byDir.out, "east"),
                ...place(byDir.inout, "south"),
            ],
        };
    });
}

/**
 * Move every port box so its CENTER lies exactly on its node's nearest
 * vertical face, preserving y.
 *
 * WHY THIS EXISTS. MSAGL derives an edge's departure direction by attaching the
 * port point to the obstacle boundary. If the point sits more than ~3px OUTSIDE
 * the node face AND the node is inside a cluster, that attachment fails and the
 * route leaves the port perpendicular (vertically) in a ~1px stub — edges pile
 * up and the drawing is unreadable. See finding 4 in test/msagl-contract.test.ts
 * for the full derivation and the measured 3px threshold.
 *
 * The ELK adapter emits port boxes centered portSize/2 OUTSIDE the face, which
 * is exactly enough to trip it. placePortsEvenly() already centers ports on the
 * face; this brings ELK-produced geometry to the same invariant.
 */
export function clampPortsToFaces(nodes: readonly GeoNode[]): GeoNode[] {
    return nodes.map((n) => ({
        ...n,
        ports: n.ports.map((p) => {
            const cx = p.x + p.width / 2;
            const nearLeft = Math.abs(cx - n.x) <= Math.abs(cx - (n.x + n.width));
            const face = nearLeft ? n.x : n.x + n.width;
            return { ...p, x: face - p.width / 2 };
        }),
    }));
}

// ---------------------------------------------------------------------------
// Curve → orthogonal polyline
//
// MSAGL returns the route as a segment list, NOT as something to resample.
// A rectilinear route is a chain of straight segments joined by small arc
// fillets (cornerFit, default 3px):
//
//     line (190.00,133.33) -> (417.00,133.33)     exactly horizontal
//     arc  (417.00,133.33) -> (420.00,130.33)     the rounded corner
//     line (420.00,130.33) -> (420.00, 94.67)     exactly vertical
//
// The straight parts are already exact. The true corner is where the two
// straight neighbours would meet if extended — here (420.00, 133.33).
//
// AN EARLIER VERSION SAMPLED THE CURVE AT N POINTS AND DROPPED COLLINEAR ONES.
// That was wrong and it was visible: with 80 samples over a whole route, only
// one or two land inside each 3px arc, and the simplifier kept one of those
// MID-ARC points as if it were the corner. Every corner came out displaced by
// up to ~1.3px, so no segment was truly axis-aligned — the drawing looked
// subtly non-orthogonal even though MSAGL's own output was perfect. Raising the
// sample count only shrank the error (1.32px at 80 -> 1.05px at 400) because
// the arc is genuinely curved; no sample count makes a corner exact.
//
// Walking the segments is exact, cheaper, and needs no tuning knobs.
// ---------------------------------------------------------------------------

/**
 * A straight segment exposes `start`/`end` as own properties; an arc fillet
 * exposes `center`/`aAxis`/`bAxis` instead. Class names are minified in the
 * distributed bundle ("y", "F"), so they are not safe to match on — detect by
 * property shape.
 */
function isStraightSegment(seg: Msagl): boolean {
    return Object.prototype.hasOwnProperty.call(seg, "start")
        && Object.prototype.hasOwnProperty.call(seg, "end");
}

/** Intersection of two axis-aligned lines, one horizontal and one vertical. */
function cornerOf(
    aStart: GeoPoint, aEnd: GeoPoint,
    bStart: GeoPoint, bEnd: GeoPoint,
): GeoPoint | null {
    const aHorizontal = Math.abs(aEnd.y - aStart.y) < Math.abs(aEnd.x - aStart.x);
    const bHorizontal = Math.abs(bEnd.y - bStart.y) < Math.abs(bEnd.x - bStart.x);
    // A corner needs one of each; two parallel segments have no crossing point.
    if (aHorizontal === bHorizontal) return null;
    return aHorizontal
        ? { x: bStart.x, y: aStart.y }
        : { x: aStart.x, y: bStart.y };
}

/**
 * Convert an MSAGL route curve into an exact orthogonal polyline.
 *
 * Straight segments are taken verbatim; each arc fillet is replaced by the
 * exact corner its two straight neighbours define. If a fillet's neighbours are
 * not perpendicular (which a rectilinear route should never produce), the arc
 * endpoints are kept rather than inventing a corner.
 */
function curveToPolyline(curve: Msagl): GeoPoint[] {
    const segs: Msagl[] = (curve.segs as Msagl[] | undefined) ?? [curve];
    const pt = (p: Msagl): GeoPoint => ({ x: p.x, y: p.y });

    const out: GeoPoint[] = [];
    const push = (p: GeoPoint): void => {
        const last = out[out.length - 1];
        // Skip duplicates: consecutive segments share an endpoint, and an arc's
        // endpoints coincide with the straight runs on either side of it.
        if (last && Math.abs(last.x - p.x) < 1e-9 && Math.abs(last.y - p.y) < 1e-9) return;
        // Merge exactly-collinear runs. Replacing an arc with its corner leaves
        // the arc's two endpoints sitting mid-run; without this the polyline
        // carries redundant points (measured: 7.08 points/edge instead of 4.15)
        // and every consumer has to re-simplify. Exact comparison is right here
        // because the segments are exact — no tolerance, no judgement call.
        const prev = out[out.length - 2];
        if (last && prev) {
            const straightX = Math.abs(prev.x - last.x) < 1e-9 && Math.abs(last.x - p.x) < 1e-9;
            const straightY = Math.abs(prev.y - last.y) < 1e-9 && Math.abs(last.y - p.y) < 1e-9;
            if (straightX || straightY) out.pop();
        }
        out.push(p);
    };

    for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        if (isStraightSegment(seg)) {
            push(pt(seg.start));
            push(pt(seg.end));
            continue;
        }
        // An arc fillet. Replace it with the corner its neighbours imply.
        const prev = segs[i - 1];
        const next = segs[i + 1];
        if (prev && next && isStraightSegment(prev) && isStraightSegment(next)) {
            const corner = cornerOf(
                pt(prev.start), pt(prev.end),
                pt(next.start), pt(next.end),
            );
            if (corner) {
                push(corner);
                continue;
            }
        }
        // Not a corner we can reconstruct — keep the arc's own endpoints.
        push(pt(seg.start));
        push(pt(seg.end));
    }

    return out;
}

// ---------------------------------------------------------------------------
// routeWithMsagl
// ---------------------------------------------------------------------------

/**
 * Re-route every edge of `geometry` with MSAGL. Nodes and ports are preserved
 * exactly (boxesMoved = 0). Edge ids / endpoint port refs are preserved; only
 * `points` are replaced.
 *
 * Requires each edge to name ports that exist on the declared nodes. Empty
 * edge list → returns a shallow copy with the same nodes.
 */
export async function routeWithMsagl(
    geometry: PositionedGraph,
    options: MsaglRouteOptions = {},
): Promise<PositionedGraph> {
    const opt = { ...DEFAULTS, ...options };
    const m = await loadMsagl();

    // Ports must sit ON their node face or MSAGL loses the departure direction
    // for nodes inside clusters. See contract finding 4.
    if (opt.clampPorts) {
        geometry = { ...geometry, nodes: clampPortsToFaces(geometry.nodes) };
    }
    const {
        Graph, Node, Edge, GeomGraph, GeomNode, GeomEdge,
        CurveFactory, Point, Rectangle, Size, FloatingPort,
    } = m;

    if (geometry.edges.length === 0) {
        return {
            nodes: geometry.nodes.map((n) => ({ ...n, ports: n.ports.map((p) => ({ ...p })) })),
            edges: [],
            width: geometry.width,
            height: geometry.height,
        };
    }

    const compoundIds = new Set(
        geometry.nodes.filter((n) => isCompound(geometry, n.id)).map((n) => n.id),
    );

    // --- structural graph (nested by parentId) --------------------------------
    const root = new Graph("root");
    // id → MSAGL Node or Graph
    const struct = new Map<string, Msagl>();

    for (const n of geometry.nodes) {
        if (compoundIds.has(n.id)) {
            struct.set(n.id, new Graph(n.id));
        } else {
            struct.set(n.id, new Node(n.id));
        }
    }

    for (const n of geometry.nodes) {
        const obj = struct.get(n.id);
        const parent = n.parentId ? struct.get(n.parentId) : root;
        if (!parent) {
            throw new Error(`msagl-adapter: missing parent ${n.parentId} for node ${n.id}`);
        }
        parent.addNode(obj);
    }

    // --- geometry on every node / cluster ------------------------------------
    // GeomNode / GeomGraph must be constructed after the structural parent links
    // exist. Leaves get boundaryCurve; compounds get an authored boundingBox.
    const geomOf = new Map<string, Msagl>(); // id → GeomNode | GeomGraph

    for (const n of geometry.nodes) {
        const obj = struct.get(n.id);
        if (compoundIds.has(n.id)) {
            const gg = new GeomGraph(obj);
            gg.boundingBox = Rectangle.mkLeftBottomSize(
                n.x, n.y, new Size(n.width, n.height),
            );
            geomOf.set(n.id, gg);
        } else {
            const gn = new GeomNode(obj);
            gn.boundaryCurve = CurveFactory.mkRectangleWithRoundedCorners(
                n.width, n.height, 0, 0,
                new Point(n.x + n.width / 2, n.y + n.height / 2),
            );
            geomOf.set(n.id, gn);
        }
    }

    const gRoot = new GeomGraph(root);

    // --- edges with FloatingPort endpoints -----------------------------------
    const portIndex = portsById(geometry.nodes);
    // keep a parallel list so we can zip results back to GeoEdge metadata
    const pending: Array<{ edge: GeoEdge; geomEdge: Msagl }> = [];

    for (const e of geometry.edges) {
        const srcObj = struct.get(e.sourceNodeId);
        const tgtObj = struct.get(e.targetNodeId);
        if (!srcObj || !tgtObj) {
            throw new Error(
                `msagl-adapter: edge ${e.id} references unknown node ` +
                `${e.sourceNodeId} → ${e.targetNodeId}`,
            );
        }

        const srcPort = portIndex.get(e.sourcePortId);
        const tgtPort = portIndex.get(e.targetPortId);
        if (!srcPort || !tgtPort) {
            throw new Error(
                `msagl-adapter: edge ${e.id} references unknown port ` +
                `${e.sourcePortId} / ${e.targetPortId}`,
            );
        }

        // FloatingPort needs a boundary curve. Leaves have GeomNode.boundaryCurve;
        // if someone edges to a compound, fall back to the cluster box via a
        // synthetic rect curve on the GeomGraph if available — but our model
        // edges leaves. Require leaf GeomNode.
        const srcGeom = GeomNode.getGeom(srcObj);
        const tgtGeom = GeomNode.getGeom(tgtObj);
        if (!srcGeom?.boundaryCurve || !tgtGeom?.boundaryCurve) {
            throw new Error(
                `msagl-adapter: edge ${e.id} endpoints must be leaf nodes with boundary curves`,
            );
        }

        const geomEdge = new GeomEdge(new Edge(srcObj, tgtObj));
        geomEdge.sourcePort = new FloatingPort(
            srcGeom.boundaryCurve,
            new Point(srcPort.x + srcPort.width / 2, srcPort.y + srcPort.height / 2),
        );
        geomEdge.targetPort = new FloatingPort(
            tgtGeom.boundaryCurve,
            new Point(tgtPort.x + tgtPort.width / 2, tgtPort.y + tgtPort.height / 2),
        );
        pending.push({ edge: e, geomEdge });
    }

    // --- route ---------------------------------------------------------------
    m.routeRectilinearEdges(
        gRoot, null, opt.padding, opt.cornerFit, opt.edgeSeparation,
    );

    // --- collect polylines; assert boxes unmoved -----------------------------
    for (const n of geometry.nodes) {
        if (compoundIds.has(n.id)) {
            const gg = geomOf.get(n.id);
            const bb = gg.boundingBox;
            if (
                Math.round(bb.left) !== Math.round(n.x) ||
                Math.round(bb.bottom) !== Math.round(n.y) ||
                Math.round(bb.width) !== Math.round(n.width) ||
                Math.round(bb.height) !== Math.round(n.height)
            ) {
                throw new Error(
                    `msagl-adapter: compound ${n.id} moved/resized during routing ` +
                    `(was ${n.x},${n.y} ${n.width}x${n.height}, ` +
                    `now ${bb.left},${bb.bottom} ${bb.width}x${bb.height})`,
                );
            }
        } else {
            const obj = struct.get(n.id);
            const bb = GeomNode.getGeom(obj).boundaryCurve.boundingBox;
            if (
                Math.round(bb.left) !== Math.round(n.x) ||
                Math.round(bb.bottom) !== Math.round(n.y)
            ) {
                throw new Error(
                    `msagl-adapter: leaf ${n.id} moved during routing ` +
                    `(was ${n.x},${n.y}, now ${bb.left},${bb.bottom})`,
                );
            }
        }
    }

    const newEdges: GeoEdge[] = [];
    for (const { edge, geomEdge } of pending) {
        if (!geomEdge.curve) {
            throw new Error(`msagl-adapter: edge ${edge.id} was not routed`);
        }
        const points = curveToPolyline(geomEdge.curve);
        newEdges.push(
            mkGeoEdge(
                {
                    id: edge.id,
                    sourceNodeId: edge.sourceNodeId,
                    sourcePortId: edge.sourcePortId,
                    targetNodeId: edge.targetNodeId,
                    targetPortId: edge.targetPortId,
                    points,
                },
                portIndex,
                2.0,
            ),
        );
    }

    // bounds: keep at least the input size; expand if routes extend further
    let maxX = geometry.width;
    let maxY = geometry.height;
    for (const e of newEdges) {
        for (const p of e.points) {
            if (p.x > maxX) maxX = p.x;
            if (p.y > maxY) maxY = p.y;
        }
    }
    for (const n of geometry.nodes) {
        if (n.x + n.width > maxX) maxX = n.x + n.width;
        if (n.y + n.height > maxY) maxY = n.y + n.height;
    }

    return {
        nodes: geometry.nodes.map((n) => ({
            ...n,
            ports: n.ports.map((p) => ({ ...p })),
        })),
        edges: newEdges,
        width: maxX,
        height: maxY,
    };
}
