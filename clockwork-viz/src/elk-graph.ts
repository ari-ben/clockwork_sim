import type {
    GraphData,
    GraphNode,
    GraphEdge,
    ElkInputGraph,
    ElkInputNode,
    ElkInputEdge,
    ElkPort,
} from "./types";

// Node sizing. Leaf nodes get a fixed box; compound (parent) nodes are sized
// by ELK around their children, so we only hint a minimum.
const LEAF_W = 150;
const LEAF_H = 56;
const PORT_SIZE = 8;

/** A drawn edge: one writer→reader pair (fan-out already expanded). */
export interface DrawEdge {
    id: string;
    signal_name: string;
    writer_id: string;
    reader_id: string;
    latency: number;
    class_name: string;
}

/**
 * Expand fan-out (reader_ids) into one DrawEdge per reader. A single signal
 * with N readers becomes N edges sharing the same signal_name/latency.
 */
export function expandEdges(edges: GraphEdge[]): DrawEdge[] {
    const out: DrawEdge[] = [];
    edges.forEach((e, i) => {
        e.reader_ids.forEach((reader, j) => {
            out.push({
                id: `e${i}_${j}`,
                signal_name: e.signal_name,
                writer_id: e.writer_id,
                reader_id: reader,
                latency: e.latency,
                class_name: e.class_name,
            });
        });
    });
    return out;
}

/**
 * Port id helpers. A port is anchored to a node and identified by
 * `${nodeId}::out::${signal}` or `${nodeId}::in::${signal}`. Edges connect
 * port-to-port so ELK can route them to distinct anchor points (R2).
 */
export function outPortId(nodeId: string, signal: string): string {
    return `${nodeId}::out::${signal}`;
}
export function inPortId(nodeId: string, signal: string): string {
    return `${nodeId}::in::${signal}`;
}

function buildPorts(node: GraphNode): ElkPort[] {
    const ports: ElkPort[] = [];
    const base: Partial<ElkPort> = { width: PORT_SIZE, height: PORT_SIZE, };
    for (const sig of node.write_signal_names) {
        ports.push({
            ...base,
            id: outPortId(node.id, sig),
            layoutOptions: { "port.side": "EAST" },
            properties: { signal: sig, dir: "out" },
        });
    }
    for (const sig of node.read_signal_names) {
        ports.push({
            ...base,
            id: inPortId(node.id, sig),
            layoutOptions: { "port.side": "WEST" },
            properties: { signal: sig, dir: "in" },
        });
    }
    return ports;
}

/** Recursively convert a GraphNode (with nested children) into an ELK node. */
function toElkNode(node: GraphNode, interactive: boolean): ElkInputNode {
    const hasChildren = Boolean(node.children) && node.children.length > 0;
    const ports = buildPorts(node);
    const elk: ElkInputNode = {
        id: node.id,
        labels: [{ text: node.label }],
        ports,
        properties: { class_name: node.class_name },
        layoutOptions: {
            // Ports are explicitly placed on sides; let ELK use them.
            "portConstraints": "FIXED_SIDE",
        },
    };
    if (node.position) {
        elk.x = node.position.x;
        elk.y = node.position.y;
    }
    if (hasChildren) {
        elk.children = node.children.map((c) => toElkNode(c, interactive));
        // Compound node: give children their own layered pass. ELK requires the
        // SAME crossing-minimization processor across the hierarchy, so when the
        // root uses INTERACTIVE we must too here.
        elk.layoutOptions = {
            ...elk.layoutOptions,
            "elk.algorithm": "layered",
            "elk.direction": "RIGHT",
            "elk.padding": "[top=36,left=16,bottom=16,right=16]",
            ...(interactive
                ? {
                      "elk.layered.layering.strategy": "INTERACTIVE",
                      "elk.layered.crossingMinimization.strategy": "INTERACTIVE",
                      // NOT INTERACTIVE — see buildElkGraph note (breaks routing).
                      "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
                  }
                : {}),
        };
    } else {
        elk.width = LEAF_W;
        elk.height = LEAF_H;
    }
    return elk;
}

/** True if ANY node in the (nested) graph carries an authored position. */
function hasAuthoredPositions(nodes: GraphNode[]): boolean {
    for (const n of nodes) {
        if (n.position) return true;
        if (hasAuthoredPositions(n.children)) return true;
    }
    return false;
}

/**
 * Resolve the ELK endpoint id for a draw-edge end. Prefer a port on the node;
 * if the node isn't a known leaf (e.g. edge targets a parent), fall back to
 * the bare node id.
 */
function endpoint(
    nodeId: string,
    signal: string,
    dir: "out" | "in",
    portOwners: Set<string>,
): string {
    const portId = dir === "out" ? outPortId(nodeId, signal) : inPortId(nodeId, signal);
    // return portOwners.has(portId) ? portId : nodeId;
    if (portOwners.has(portId)) {
        return portId;
    }
    console.warn("PORT FALLBACK:", { nodeId, signal, dir, wanted: portId });
    return nodeId;
}

/** Collect every declared port id across the whole (nested) node tree. */
function collectPortIds(nodes: GraphNode[]): Set<string> {
    const acc = new Set<string>();
    for (const n of nodes) {
        for (const s of n.write_signal_names) acc.add(outPortId(n.id, s));
        for (const s of n.read_signal_names) acc.add(inPortId(n.id, s));
        for (const id of collectPortIds(n.children)) acc.add(id);   // merge child results
    }
    return acc;
}

// ---------------------------------------------------------------------------
// Lowest common ancestor (LCA)
//
// ELK reports an edge's route in the coordinate space of the LCA of its two
// endpoints -- regardless of where the edge was declared (verified in
// test/elk-contract.test.ts). By declaring each edge in its true LCA, the
// renderer gets the right offset for free: it just applies the absolute
// position of whichever node *contains* the edge.
// ---------------------------------------------------------------------------

/** Map every node id -> its parent id (null for roots). */
function buildParentMap(nodes: GraphNode[], parent: string | null = null,
                        acc = new Map<string, string | null>()): Map<string, string | null> {
    for (const n of nodes) {
        acc.set(n.id, parent);
        buildParentMap(n.children, n.id, acc);
    }
    return acc;
}

/** Chain from a node up to the root: [node, parent, grandparent, ...]. */
function ancestorChain(id: string, parents: Map<string, string | null>): string[] {
    const chain: string[] = [];
    let cur: string | null | undefined = id;
    while (cur != null) {
        chain.push(cur);
        cur = parents.get(cur);
    }
    return chain;
}

/**
 * The container an edge must be declared in: the lowest common ancestor of
 * writer and reader. Returns null for "the root graph".
 *
 * Self-loops (writer === reader) resolve to the node's PARENT, not the node
 * itself -- a node's `edges` array holds edges *between its children*, so a
 * self-loop declared on the node itself would be malformed.
 */
export function lcaContainer(
    writerId: string,
    readerId: string,
    parents: Map<string, string | null>,
): string | null {
    if (writerId === readerId) {
        return parents.get(writerId) ?? null;   // self-loop -> parent
    }
    const readerAncestors = new Set(ancestorChain(readerId, parents));
    // Walk up from the writer's PARENT: the LCA is a container, never an endpoint.
    let cur = parents.get(writerId) ?? null;
    while (cur != null) {
        if (readerAncestors.has(cur)) return cur;
        cur = parents.get(cur) ?? null;
    }
    return null;   // no shared ancestor -> root
}

/** Find an ELK node by id anywhere in the (nested) tree. */
function findElkNode(nodes: ElkInputNode[], id: string): ElkInputNode | null {
    for (const n of nodes) {
        if (n.id === id) return n;
        if (n.children) {
            const hit = findElkNode(n.children, id);
            if (hit) return hit;
        }
    }
    return null;
}

/**
 * Convert Clockwork graph_data into an ELK input graph:
 *  - nested compound nodes (R5)
 *  - ports per signal (R2)
 *  - fan-out expanded to one edge per reader (S3)
 *  - orthogonal routing (R4)
 *  - each edge declared in the LCA of its endpoints (S4)
 */
export function buildElkGraph(graphData: GraphData): {
    graph: ElkInputGraph;
    drawEdges: DrawEdge[];
} {
    const portOwners = collectPortIds(graphData.nodes);
    const parents = buildParentMap(graphData.nodes);
    const drawEdges = expandEdges(graphData.edges);
    const interactive = hasAuthoredPositions(graphData.nodes);

    const children = graphData.nodes.map((n) => toElkNode(n, interactive));
    const rootEdges: ElkInputEdge[] = [];

    for (const de of drawEdges) {
        const elkEdge: ElkInputEdge = {
            id: de.id,
            sources: [endpoint(de.writer_id, de.signal_name, "out", portOwners)],
            targets: [endpoint(de.reader_id, de.signal_name, "in", portOwners)],
            labels: [{ text: de.signal_name }],
            properties: { latency: de.latency, signal: de.signal_name },
        };

        // Declare the edge in the LCA of its endpoints, so ELK's coordinate
        // space matches the container the renderer will offset by.
        const containerId = lcaContainer(de.writer_id, de.reader_id, parents);
        if (containerId === null) {
            rootEdges.push(elkEdge);
        } else {
            const container = findElkNode(children, containerId);
            if (!container) {
                console.warn("LCA container not found, falling back to root:", containerId);
                rootEdges.push(elkEdge);
            } else {
                (container.edges ??= []).push(elkEdge);
            }
        }
    }

    const baseLayout: Record<string, string> = {
            "elk.algorithm": "layered",
            "elk.direction": "RIGHT",
            "elk.edgeRouting": "ORTHOGONAL",
            "elk.spacing.nodeNode": "60",
            "elk.layered.spacing.nodeNodeBetweenLayers": "90",
            "elk.spacing.edgeNode": "25",
            "elk.spacing.edgeEdge": "15",
            "elk.layered.spacing.edgeEdgeBetweenLayers": "15",
            "elk.hierarchyHandling": "INCLUDE_CHILDREN",
    };

    // When the author supplied node positions, honor them: X -> layer,
    // Y -> within-layer order, ELK only routes. Otherwise let ELK place
    // automatically. (See test/elk-interactive-placement.test.ts.)
    //
    // IMPORTANT: nodePlacement stays BRANDES_KOEPF, NOT INTERACTIVE.
    // INTERACTIVE nodePlacement breaks orthogonal routing across compound
    // boundaries (edges escape up to the container's top padding instead of
    // routing straight across). layering + crossingMinimization INTERACTIVE
    // already preserve layer + within-layer order; BRANDES_KOEPF then picks
    // clean coordinates for that order AND routes correctly.
    // See test/elk-interactive-placement.test.ts ("compound-crossing" cases).
    const placementLayout: Record<string, string> = interactive
        ? {
              "elk.layered.layering.strategy": "INTERACTIVE",
              "elk.layered.crossingMinimization.strategy": "INTERACTIVE",
              "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
          }
        : {
              "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
          };

    const graph: ElkInputGraph = {
        id: "root",
        layoutOptions: { ...baseLayout, ...placementLayout },
        children,
        edges: rootEdges,
    };

    return { graph, drawEdges };
}
