import * as d3 from "d3";
import type { GraphData, GraphNode } from "./types";
import type { DrawEdge } from "./elk-graph";
import {
    type PositionedGraph,
    type GeoNode,
    type GeoPoint,
    paintOrder,
    isCompound,
    nodesById,
} from "./geometry";
import { lens } from "./lens";

/** Colour palette keyed by module class name, with a stable fallback. */
const PALETTE = d3.schemeTableau10;
export function colorForClass(className: string): string {
    let h = 0;
    for (let i = 0; i < className.length; i++) h = (h * 31 + className.charCodeAt(i)) | 0;
    return PALETTE[Math.abs(h) % PALETTE.length];
}

export type NodeClickHandler = (nodeId: string) => void;
export type EdgeClickHandler = (signalName: string) => void;

export function addArrowDef(
    svg: d3.Selection<SVGSVGElement, unknown, null, undefined>,
): void {
    const defs = svg.append("defs");
    defs.append("marker")
        .attr("id", "cw-arrow")
        .attr("viewBox", "0 0 10 10")
        .attr("refX", 9)
        .attr("refY", 5)
        .attr("markerWidth", 7)
        .attr("markerHeight", 7)
        .attr("orient", "auto-start-reverse")
        .append("path")
        .attr("d", "M0,0 L10,5 L0,10 Z")
        .attr("class", "cw-arrowhead");
}

/** Flatten the nested GraphData node tree into an id → GraphNode map. */
function domainNodesById(nodes: GraphNode[], acc = new Map<string, GraphNode>()): Map<string, GraphNode> {
    for (const n of nodes) {
        acc.set(n.id, n);
        if (n.children.length > 0) domainNodesById(n.children, acc);
    }
    return acc;
}

/**
 * SVG has no z-index: paint order IS document order. Compound rects span their
 * whole subtree, so if they are painted after the edges routed inside them they
 * cover those edges (and swallow their clicks).
 *
 * Correct layering, and therefore call order:
 *      1. renderNodes(..., "compound")   -- containers, underneath
 *      2. renderEdges(...)               -- wires, on top of containers
 *      3. renderNodes(..., "leaf")       -- leaf boxes, on top of wires
 */
export type NodeLayer = "compound" | "leaf" | "all";

export function renderNodes(
    container: d3.Selection<SVGGElement, unknown, null, undefined>,
    geometry: PositionedGraph,
    graphData: GraphData,
    onNodeClick?: NodeClickHandler,
    layer: NodeLayer = "all",
): void {
    const domain = domainNodesById(graphData.nodes);
    // paintOrder already yields ancestors before descendants.
    const ordered = paintOrder(geometry);
    // Index once. isCompound() scans every node, so calling it inside this loop
    // made drawing O(nodes^2).
    const view = lens(geometry);

    for (const node of ordered) {
        const compound = view.node(node.id)?.isCompound ?? false;

        if (layer === "compound" && !compound) continue;
        if (layer === "leaf" && compound) continue;

        const domainNode = domain.get(node.id);
        const className = domainNode?.class_name ?? "";
        const label = domainNode?.label ?? node.id;

        const g = container
            .append("g")
            .attr("transform", `translate(${node.x}, ${node.y})`)
            .attr("class", compound ? "cw-node cw-node--compound" : "cw-node cw-node--leaf")
            .attr("data-node", node.id);

        const rect = g
            .append("rect")
            .attr("width", node.width)
            .attr("height", node.height)
            .attr("rx", 7)
            .attr("ry", 7)
            .attr("class", compound ? "cw-node-rect cw-node-rect--compound" : "cw-node-rect");

        if (!compound) {
            rect.style("fill", colorForClass(className));
        }

        // Labels. Compound nodes get a header label at top; leaves get centred.
        if (compound) {
            g.append("text")
                .attr("x", 10)
                .attr("y", 22)
                .attr("class", "cw-node-label cw-node-label--compound")
                .attr("text-anchor", "start")
                .text(label);
        } else {
            g.append("text")
                .attr("x", node.width / 2)
                .attr("y", node.height / 2 - 4)
                .attr("class", "cw-node-label")
                .text(label);
            g.append("text")
                .attr("x", node.width / 2)
                .attr("y", node.height / 2 + 13)
                .attr("class", "cw-node-type")
                .text(className);
        }

        // Ports as small squares on the node outline (R2 visual).
        // Port coords in GDL are absolute; convert to node-local for the
        // translate() already applied on the group.
        for (const p of node.ports) {
            g.append("rect")
                .attr("x", p.x - node.x)
                .attr("y", p.y - node.y)
                .attr("width", p.width)
                .attr("height", p.height)
                .attr("class", "cw-port")
                .attr("data-port", p.id);
        }

        if (onNodeClick) {
            g.style("cursor", "pointer").on("click", (ev: MouseEvent) => {
                ev.stopPropagation();
                onNodeClick(node.id);
            });
        }
    }
}

export function renderEdges(
    container: d3.Selection<SVGGElement, unknown, null, undefined>,
    geometry: PositionedGraph,
    drawEdges: DrawEdge[],
    onEdgeClick?: EdgeClickHandler,
): void {
    const line = d3
        .line<GeoPoint>()
        .x((p) => p.x)
        .y((p) => p.y)
        .curve(d3.curveLinear); // honor exact orthogonal bend points (R4)

    const byId = new Map(drawEdges.map((d) => [d.id, d]));

    for (const edge of geometry.edges) {
        const domain = byId.get(edge.id);
        const signal = domain?.signal_name ?? "";
        const latency = domain?.latency ?? 1;
        const pts = edge.points;
        if (pts.length < 2) continue;

        const g = container.append("g").attr("class", "cw-edge-group").attr("data-signal", signal);

        g.append("path")
            .attr("d", line(pts))
            .attr("class", latency === 0 ? "cw-edge cw-edge--wired" : "cw-edge")
            .attr("marker-end", "url(#cw-arrow)")
            .attr("data-signal", signal);

        // Label near path midpoint (GDL carries no precomputed label positions;
        // R1/V2 will revisit placement later).
        const mid = pts[Math.floor(pts.length / 2)];
        if (signal) {
            g.append("text")
                .attr("x", mid.x)
                .attr("y", mid.y - 6)
                .attr("class", "cw-edge-label")
                .text(signal);
        }

        if (onEdgeClick) {
            g.style("cursor", "pointer").on("click", (ev: MouseEvent) => {
                ev.stopPropagation();
                onEdgeClick(signal);
            });
        }
    }
}
