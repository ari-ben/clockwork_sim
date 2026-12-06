// ===========================================================================
// GDL — Geometry Description Layer
//
// The engine-neutral geometry contract. Any layout/routing engine (ELK today,
// MSAGL next) produces a PositionedGraph; the renderer consumes ONLY this.
// That seam is what makes engines swappable (see viz_steps.md, G1-G5).
//
// DESIGN RULES (deliberate, each one bought with a bug or a probe):
//
//  1. ABSOLUTE COORDINATES EVERYWHERE.
//     ELK mixes parent-relative node coords with LCA-relative edge coords; that
//     mismatch caused a real bug (the LCA edge-offset fix) and forced the
//     renderer to carry offset-accumulating flatten logic. MSAGL is absolute
//     natively. Absolute-everywhere deletes that whole bug class, and the
//     ELK adapter absorbs the conversion once.
//
//  2. FLAT NODE LIST + parentId, NOT NESTING.
//     The renderer needs the tree for paint order (compounds behind leaves) and
//     hit-testing; MSAGL needs containment for obstacle transparency. A flat
//     list keyed by id serves both and is far easier to consume than recursion.
//
//  3. GEOMETRY ONLY — NO DOMAIN.
//     No label text, class_name, signal, latency. The renderer already has
//     GraphData and joins by id. This keeps the type genuinely neutral and
//     preserves the layout/presentation split (S10).
//
//  4. NO LABEL POSITIONS (for now).
//     The renderer places labels itself today. Adding labelPos is additive when
//     V1/V2 (label placement defects) are fixed; leaving it out now avoids
//     committing every engine to computing it.
//
//  5. NOTHING SPECULATIVE.
//     No `kind` discriminator, no `virtual` flag, no grid coordinates, no
//     overlays. All are trivially additive; none is needed by G2 or G3.
// ===========================================================================

/** A point in absolute diagram coordinates. */
export interface GeoPoint {
    x: number;
    y: number;
}

/**
 * A port's absolute box. Ports are drawn as small rects on a node's face and
 * are the attachment points for edges.
 *
 * ELK computes these today. The MSAGL adapter will compute them itself (MSAGL
 * routes edges but does not place ports) — see viz_steps.md G3.
 */
/**
 * Which way data flows through a port.
 *
 * Kept as a FIELD rather than splitting GeoNode into inPorts/outPorts because
 * hardware genuinely has bidirectional pins ("inout": tri-state buses), which a
 * two-array split has no clean home for, and because most consumers (drawing,
 * hit-testing) iterate ALL ports and would immediately concatenate the arrays
 * back together. Consumers that care filter by this field.
 */
export type PortDirection = "in" | "out" | "inout";

/**
 * A port's absolute box. Ports are drawn as small rects on a node's face and
 * are the attachment points for edges.
 *
 * ELK computes these today. The MSAGL adapter computes them itself — MSAGL
 * routes edges but does NOT place ports; it takes an exact attachment point per
 * edge end (FloatingPort) and honours it precisely, verified in
 * test/msagl-contract.test.ts. So port placement is ours either way.
 */
export interface GeoPort {
    id: string;
    dir: PortDirection;
    /** absolute top-left */
    x: number;
    y: number;
    width: number;
    height: number;
}

/**
 * A positioned box. Covers both leaves and compounds; a compound is simply a
 * node that other nodes name as their parentId.
 *
 * NOTE on compounds: MSAGL lets a cluster box be either AUTHORED (set it, and
 * routing preserves it exactly) or DERIVED from children
 * (pumpTheBoxToTheGraphWithMargins). Either way it arrives here as a plain box.
 * See test/msagl-contract.test.ts.
 */
export interface GeoNode {
    id: string;
    /** absolute top-left */
    x: number;
    y: number;
    width: number;
    height: number;
    /** containment; null for top-level nodes */
    parentId: string | null;
    ports: GeoPort[];
}

/**
 * A routed edge: an absolute polyline from source port to target port.
 *
 * A bare polyline is all the renderer needs to emit an SVG path. Derived things
 * (arc-length label anchors for V3, crossing detection for the S12 "hop"
 * notation) are computed from these points in one pass, not stored per-edge —
 * crossings are a global property across edges, not a property of one edge.
 */
/**
 * A routed edge: an absolute polyline from its source port to its target port.
 *
 * ENDPOINT REFERENCES. The edge names both the nodes and the ports it joins.
 * Strictly, the node is derivable from the port (scan every node's port list) —
 * but that is O(nodes x ports) per query, and the adapter already knows the
 * answer for free from the domain model. Consumers need it constantly:
 * highlighting every edge touching a node (I1/I3), finding edges that cross a
 * compound boundary, and plain debuggability. Storing it beats making every
 * consumer re-derive it.
 *
 * NOT stored: the reverse direction (node -> its edges). That redundancy has to
 * be kept consistent under edits and is cheaply built as a Map index in one
 * pass when needed. Store forward, index reverse on demand.
 *
 * POINTS. A flat polyline rather than {start, mid[], end}, because every
 * consumer wants the whole path: D3's line generator, getPointAtLength for
 * arc-length label anchors (V3), crossing detection for the S12 "hop" notation,
 * bounding boxes. A split type would just be concatenated back together at each
 * use. The "at least 2 points" and "endpoints sit on their ports" invariants are
 * enforced by mkGeoEdge() instead of by the type's shape.
 */
export interface GeoEdge {
    id: string;
    sourceNodeId: string;
    sourcePortId: string;
    targetNodeId: string;
    targetPortId: string;
    /** at least 2 points, absolute, ordered source -> target */
    points: GeoPoint[];
}

/**
 * The complete geometry of one laid-out graph: what an engine adapter returns
 * and what the renderer draws.
 */
export interface PositionedGraph {
    /** FLAT — containment is expressed by GeoNode.parentId, not by nesting. */
    nodes: GeoNode[];
    edges: GeoEdge[];
    /** overall content bounds, for the SVG viewBox */
    width: number;
    height: number;
}

/**
 * The contract every engine adapter implements.
 *
 * G2 provides an ELK implementation (proving the abstraction is right against
 * the existing test suite); G3 provides an MSAGL one (we compute node
 * positions, MSAGL routes). The renderer depends on this signature, never on
 * an engine.
 */
export type LayoutEngine = (graph: GraphDataLike) => Promise<PositionedGraph>;

/**
 * Structural minimum an engine needs from the domain model. Kept as a local
 * shape rather than importing GraphData so GDL has no dependency on the domain
 * types; adapters accept the real GraphData, which satisfies this.
 */
export interface GraphDataLike {
    nodes: ReadonlyArray<unknown>;
    edges: ReadonlyArray<unknown>;
}

// --- small helpers the renderer and adapters both want --------------------

/** Index nodes by id for O(1) lookup. */
export function nodesById(g: PositionedGraph): Map<string, GeoNode> {
    return new Map(g.nodes.map((n) => [n.id, n]));
}

/**
 * Node ids in PAINT ORDER: every node appears after its ancestors, so drawing
 * in this order puts compounds behind their children (SVG has no z-index; the
 * paint-order bug was a real fix).
 */
export function paintOrder(g: PositionedGraph): GeoNode[] {
    const byParent = new Map<string | null, GeoNode[]>();
    for (const n of g.nodes) {
        const k = n.parentId;
        const list = byParent.get(k);
        if (list) list.push(n);
        else byParent.set(k, [n]);
    }
    const out: GeoNode[] = [];
    const walk = (parentId: string | null): void => {
        for (const n of byParent.get(parentId) ?? []) {
            out.push(n);
            walk(n.id);
        }
    };
    walk(null);
    return out;
}

/** True if any other node names this one as parent. */
export function isCompound(g: PositionedGraph, id: string): boolean {
    return g.nodes.some((n) => n.parentId === id);
}

// --- construction with invariant checks -----------------------------------

/**
 * Build a GeoEdge, enforcing the invariants the type cannot express.
 *
 * Adapters should construct edges through this rather than by object literal:
 * the redundancy between `points` and the port references is only safe if
 * something checks it, and construction is the one place where that check is
 * possible (a structural {start, mid[], end} split could guarantee "at least 2
 * points" but still could not verify that an endpoint sits on its port).
 *
 * `ports` is a lookup of every port in the graph, used to verify the endpoints.
 * Pass `tolerance` to allow for rounding in an engine's output.
 */
export function mkGeoEdge(
    edge: GeoEdge,
    ports?: ReadonlyMap<string, GeoPort>,
    tolerance = 1.0,
): GeoEdge {
    if (edge.points.length < 2) {
        throw new Error(
            `GeoEdge ${edge.id}: needs at least 2 points, got ${edge.points.length}`,
        );
    }
    if (ports) {
        const check = (portId: string, p: GeoPoint, which: string): void => {
            const port = ports.get(portId);
            if (!port) {
                throw new Error(`GeoEdge ${edge.id}: unknown ${which} port ${portId}`);
            }
            // the endpoint should lie within (or on) the port's box, allowing
            // for the engine's rounding
            const cx = port.x + port.width / 2;
            const cy = port.y + port.height / 2;
            const dx = Math.abs(p.x - cx);
            const dy = Math.abs(p.y - cy);
            if (dx > port.width / 2 + tolerance || dy > port.height / 2 + tolerance) {
                throw new Error(
                    `GeoEdge ${edge.id}: ${which} point (${p.x},${p.y}) is not on port ` +
                    `${portId} at (${port.x},${port.y}) ${port.width}x${port.height}`,
                );
            }
        };
        check(edge.sourcePortId, edge.points[0], "source");
        check(edge.targetPortId, edge.points[edge.points.length - 1], "target");
    }
    return edge;
}

/** Every port in the graph, indexed by id — for mkGeoEdge and for lookups. */
export function portsById(nodes: readonly GeoNode[]): Map<string, GeoPort> {
    const m = new Map<string, GeoPort>();
    for (const n of nodes) for (const p of n.ports) m.set(p.id, p);
    return m;
}

/** Edges touching each node, built on demand (see GeoEdge's note on reverse refs). */
export function edgesByNode(g: PositionedGraph): Map<string, GeoEdge[]> {
    const m = new Map<string, GeoEdge[]>();
    const add = (nodeId: string, e: GeoEdge): void => {
        const list = m.get(nodeId);
        if (list) list.push(e);
        else m.set(nodeId, [e]);
    };
    for (const e of g.edges) {
        add(e.sourceNodeId, e);
        if (e.targetNodeId !== e.sourceNodeId) add(e.targetNodeId, e);
    }
    return m;
}
