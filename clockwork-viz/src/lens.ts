// ===========================================================================
// LENS — an in-memory, object-graph VIEW over a PositionedGraph.
//
// GDL is flat by design: a node list plus ids, absolute coordinates, no
// back-references (see the DESIGN RULES in geometry.ts). That is the right
// shape for a serialization boundary and for cheap immutable rebuilds — every
// transformer returns a NEW graph, and a flat list is trivial to rebuild.
//
// It is the wrong shape for reading. Every consumer that wants "this edge's
// source node" or "this stage's children" rebuilds the same indices, and the
// result is code that reasons about ids instead of about geometry. Measured on
// this codebase before the lens existed:
//
//     25  ad-hoc index rebuilds (nodesById / portsById / bespoke Maps)
//     26  linear `.find(x => x.id === ...)` scans, several inside loops
//     49  `parentId` references, every "children" query written inline as
//         `nodes.filter(k => k.parentId === id)` because GDL stores only the
//         upward link
//
// This file removes that duplication ONCE. The lens is:
//
//   DERIVED     — GDL remains the single source of truth and the only thing
//                 serialized. A lens is built from a graph and thrown away; it
//                 is never authored, never persisted, never diffed.
//   READ-ONLY   — nothing here mutates, and the views expose readonly types.
//                 Transformers still produce output by building a new GDL
//                 graph, which keeps the immutability the pipeline relies on.
//   CHEAP       — one pass to index, O(1) lookups after. Build it at the top of
//                 a function and use it; do not cache it across a transform,
//                 because the graph it points at is about to be replaced.
//
// WHAT IT DOES NOT DO. It does not add data. Everything here is recoverable
// from the graph alone — that is the definition of a lens and the reason it
// cannot drift from the truth. If you find yourself wanting to store something
// on a view that is not derivable, it belongs in GDL or in a side-car, not
// here.
// ===========================================================================

import type { PositionedGraph, GeoNode, GeoPort, GeoEdge, GeoPoint } from "./geometry";

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

/** A port, with the node it belongs to resolved. */
export interface PortView {
    readonly id: string;
    readonly port: GeoPort;
    /** The node this port sits on. */
    readonly node: NodeView;
    /** Absolute centre of the port box — the routing attachment point. */
    readonly center: GeoPoint;
    /** Which face of its node the port sits on, by nearest edge. */
    readonly side: "left" | "right" | "top" | "bottom";
    /** Edges whose source is this port. */
    readonly outgoing: readonly EdgeView[];
    /** Edges whose target is this port. */
    readonly incoming: readonly EdgeView[];
}

/** A node, with containment and incident edges resolved. */
export interface NodeView {
    readonly id: string;
    readonly node: GeoNode;
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    /** Absolute centre of the node box. */
    readonly center: GeoPoint;
    /** Containing node, or null at top level. */
    readonly parent: NodeView | null;
    /**
     * Nodes naming this one as their parent. GDL stores only the upward link,
     * so before the lens every caller filtered the whole node list for this.
     */
    readonly children: readonly NodeView[];
    /** Ancestors nearest-first: parent, grandparent, ... */
    readonly ancestors: readonly NodeView[];
    /** True when this node has children — i.e. it is a compound/cluster. */
    readonly isCompound: boolean;
    readonly ports: readonly PortView[];
    /** Edges leaving any port of this node. */
    readonly outgoing: readonly EdgeView[];
    /** Edges arriving at any port of this node. */
    readonly incoming: readonly EdgeView[];
}

/** An edge, with both endpoints resolved to ports and nodes. */
export interface EdgeView {
    readonly id: string;
    readonly edge: GeoEdge;
    readonly points: readonly GeoPoint[];
    readonly source: PortView;
    readonly target: PortView;
    /** Shorthand for source.node — the single most-used lookup in routing code. */
    readonly sourceNode: NodeView;
    /** Shorthand for target.node. */
    readonly targetNode: NodeView;
}

/** The whole graph, indexed. */
export interface GraphLens {
    /** The graph this lens was built from. Unmodified. */
    readonly graph: PositionedGraph;
    readonly nodes: readonly NodeView[];
    readonly edges: readonly EdgeView[];
    /** Every port on every node. */
    readonly ports: readonly PortView[];
    /** Top-level nodes (parentId === null). */
    readonly roots: readonly NodeView[];
    /** Nodes with children. */
    readonly compounds: readonly NodeView[];
    /** Nodes without children. */
    readonly leaves: readonly NodeView[];
    node(id: string): NodeView | undefined;
    port(id: string): PortView | undefined;
    edge(id: string): EdgeView | undefined;
    /**
     * Flat id → GeoPort map, identical to geometry.portsById(). Exposed so
     * callers that must hand a plain Map to an existing API (mkGeoEdge) do not
     * have to build a second index alongside the lens.
     */
    readonly portMap: ReadonlyMap<string, GeoPort>;
    readonly width: number;
    readonly height: number;
}

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------

function sideOf(port: GeoPort, node: GeoNode): PortView["side"] {
    const cx = port.x + port.width / 2;
    const cy = port.y + port.height / 2;
    const dLeft = Math.abs(cx - node.x);
    const dRight = Math.abs(cx - (node.x + node.width));
    const dTop = Math.abs(cy - node.y);
    const dBottom = Math.abs(cy - (node.y + node.height));
    const min = Math.min(dLeft, dRight, dTop, dBottom);
    if (min === dLeft) return "left";
    if (min === dRight) return "right";
    if (min === dTop) return "top";
    return "bottom";
}

/**
 * Build a lens over a graph.
 *
 * One indexing pass; every accessor afterwards is O(1) or a prebuilt array.
 * The lens holds references INTO the graph — it does not copy geometry — so it
 * is only valid while that graph is. Build a fresh one after each transform.
 *
 * Dangling references (an edge naming a node or port that does not exist) throw
 * here rather than surfacing later as an undefined deep in a router. That check
 * is the reason to build a lens early even in code that only needs one lookup.
 */
export function lens(graph: PositionedGraph): GraphLens {
    // --- mutable scaffolding; frozen into the readonly views at the end ------
    interface NodeScaffold {
        view: NodeView;
        children: NodeView[];
        ports: PortView[];
        outgoing: EdgeView[];
        incoming: EdgeView[];
    }
    interface PortScaffold {
        view: PortView;
        outgoing: EdgeView[];
        incoming: EdgeView[];
    }

    const nodeScaffolds = new Map<string, NodeScaffold>();
    const portScaffolds = new Map<string, PortScaffold>();

    // Pass 1: node and port shells, without cross-links.
    for (const n of graph.nodes) {
        const children: NodeView[] = [];
        const ports: PortView[] = [];
        const outgoing: EdgeView[] = [];
        const incoming: EdgeView[] = [];

        const view: NodeView = {
            id: n.id,
            node: n,
            x: n.x,
            y: n.y,
            width: n.width,
            height: n.height,
            center: { x: n.x + n.width / 2, y: n.y + n.height / 2 },
            // parent and ancestors are filled in pass 2 via defineProperty
            parent: null,
            children,
            ancestors: [],
            get isCompound(): boolean {
                return children.length > 0;
            },
            ports,
            outgoing,
            incoming,
        };

        if (nodeScaffolds.has(n.id)) {
            throw new Error(`lens: duplicate node id ${n.id}`);
        }
        nodeScaffolds.set(n.id, { view, children, ports, outgoing, incoming });

        for (const p of n.ports) {
            const pOut: EdgeView[] = [];
            const pIn: EdgeView[] = [];
            const pv: PortView = {
                id: p.id,
                port: p,
                node: view,
                center: { x: p.x + p.width / 2, y: p.y + p.height / 2 },
                side: sideOf(p, n),
                outgoing: pOut,
                incoming: pIn,
            };
            if (portScaffolds.has(p.id)) {
                throw new Error(`lens: duplicate port id ${p.id} (on node ${n.id})`);
            }
            portScaffolds.set(p.id, { view: pv, outgoing: pOut, incoming: pIn });
            ports.push(pv);
        }
    }

    // Pass 2: containment. parent/ancestors are assigned here because they
    // cannot exist until every node shell does.
    for (const n of graph.nodes) {
        const self = nodeScaffolds.get(n.id)!;
        if (n.parentId === null) continue;
        const parent = nodeScaffolds.get(n.parentId);
        if (!parent) {
            throw new Error(
                `lens: node ${n.id} names parent ${n.parentId}, which does not exist`,
            );
        }
        Object.defineProperty(self.view, "parent", {
            value: parent.view,
            enumerable: true,
        });
        parent.children.push(self.view);
    }

    // Ancestors, walking up.
    //
    // TWO independent guards, deliberately. A containment cycle makes this walk
    // non-terminating, and a non-terminating SYNCHRONOUS loop cannot be
    // interrupted by a test timeout — vitest only reports the overrun once the
    // loop yields, so a true infinite loop wedges the run rather than failing
    // it. Verified: a 3s sync spin under a 1s timeout is reported at 3009ms,
    // i.e. after it finishes. So the bound must live here, not in the test.
    //
    //   1. `seen` catches a cycle reachable from this node and names it.
    //   2. `steps` bounds the walk unconditionally, so even a malformed
    //      structure the visited-set logic fails to catch still terminates.
    for (const { view } of nodeScaffolds.values()) {
        const chain: NodeView[] = [];
        const seen = new Set<string>([view.id]);
        let cur = view.parent;
        let steps = 0;
        while (cur) {
            if (seen.has(cur.id)) {
                throw new Error(`lens: containment cycle through node ${cur.id}`);
            }
            if (++steps > nodeScaffolds.size) {
                // Unreachable via `seen` alone; belt-and-braces against a hang.
                throw new Error(
                    `lens: containment chain from ${view.id} exceeds the node count `
                    + `(${nodeScaffolds.size}) — the graph is malformed`,
                );
            }
            seen.add(cur.id);
            chain.push(cur);
            cur = cur.parent;
        }
        Object.defineProperty(view, "ancestors", { value: chain, enumerable: true });
    }

    // Pass 3: edges.
    const edgeViews: EdgeView[] = [];
    const edgeById = new Map<string, EdgeView>();
    for (const e of graph.edges) {
        const sp = portScaffolds.get(e.sourcePortId);
        const tp = portScaffolds.get(e.targetPortId);
        if (!sp) {
            throw new Error(`lens: edge ${e.id} names source port ${e.sourcePortId}, which does not exist`);
        }
        if (!tp) {
            throw new Error(`lens: edge ${e.id} names target port ${e.targetPortId}, which does not exist`);
        }

        const ev: EdgeView = {
            id: e.id,
            edge: e,
            points: e.points,
            source: sp.view,
            target: tp.view,
            sourceNode: sp.view.node,
            targetNode: tp.view.node,
        };

        if (edgeById.has(e.id)) {
            throw new Error(`lens: duplicate edge id ${e.id}`);
        }
        edgeById.set(e.id, ev);
        edgeViews.push(ev);

        sp.outgoing.push(ev);
        tp.incoming.push(ev);
        nodeScaffolds.get(sp.view.node.id)!.outgoing.push(ev);
        nodeScaffolds.get(tp.view.node.id)!.incoming.push(ev);
    }

    const nodeViews = [...nodeScaffolds.values()].map((s) => s.view);
    const portViews = [...portScaffolds.values()].map((s) => s.view);
    const portMap = new Map<string, GeoPort>(portViews.map((p) => [p.id, p.port]));

    return {
        graph,
        nodes: nodeViews,
        edges: edgeViews,
        ports: portViews,
        roots: nodeViews.filter((n) => n.parent === null),
        compounds: nodeViews.filter((n) => n.isCompound),
        leaves: nodeViews.filter((n) => !n.isCompound),
        node: (id) => nodeScaffolds.get(id)?.view,
        port: (id) => portScaffolds.get(id)?.view,
        edge: (id) => edgeById.get(id),
        portMap,
        width: graph.width,
        height: graph.height,
    };
}
