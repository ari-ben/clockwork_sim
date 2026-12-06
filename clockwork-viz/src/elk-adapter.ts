// ===========================================================================
// ELK → GDL adapter (G2)
//
// Runs today's ELK pipeline (buildElkGraph + elk.layout) and converts the
// nested, parent-relative ELK output into an absolute PositionedGraph.
//
// This is the temporary placement+routing engine behind the GDL seam. G3 will
// add an MSAGL router that takes a PositionedGraph (possibly after a GDL
// transform) and rewrites only the edges. Once cola.js supplies placement,
// this adapter can be deleted.
// ===========================================================================

import ELK from "elkjs/lib/elk.bundled.js";
import type { GraphData, ElkLayout, ElkLayoutNode, ElkLayoutEdge, ElkEdgeSection } from "./types";
import { buildElkGraph, type DrawEdge } from "./elk-graph";
import {
    type PositionedGraph,
    type GeoNode,
    type GeoEdge,
    type GeoPort,
    type GeoPoint,
    type PortDirection,
    mkGeoEdge,
    portsById,
} from "./geometry";

export interface ElkLayoutResult {
    /** Absolute, engine-neutral geometry for the renderer. */
    geometry: PositionedGraph;
    /**
     * Domain side-car: one entry per drawn edge (fan-out already expanded).
     * GDL deliberately carries no signal/latency; the renderer joins by edge id.
     */
    drawEdges: DrawEdge[];
}

const PORT_SIZE = 8;

/** Ordered points of an ELK edge section: start → bends → end. */
function sectionPoints(section: ElkEdgeSection): GeoPoint[] {
    return [
        section.startPoint,
        ...(section.bendPoints ?? []),
        section.endPoint,
    ];
}

/**
 * Port id format from elk-graph.ts: `${nodeId}::out::${signal}` or
 * `${nodeId}::in::${signal}`. Node ids may contain dots, so split on `::`.
 */
function parsePortId(portId: string): { nodeId: string; dir: PortDirection } | null {
    const parts = portId.split("::");
    if (parts.length >= 3) {
        const dir = parts[1];
        if (dir === "in" || dir === "out" || dir === "inout") {
            return { nodeId: parts[0], dir };
        }
    }
    return null;
}

function portDirFromElk(port: { id: string; properties?: Record<string, unknown> }): PortDirection {
    const prop = port.properties?.dir;
    if (prop === "in" || prop === "out" || prop === "inout") return prop;
    const parsed = parsePortId(port.id);
    return parsed?.dir ?? "inout";
}

/**
 * Convert a fully-laid-out ELK tree into an absolute PositionedGraph.
 * Exported for unit tests that want to feed a hand-built ElkLayout.
 */
export function elkToPositioned(layout: ElkLayout): PositionedGraph {
    const nodes: GeoNode[] = [];
    const edges: GeoEdge[] = [];

    const convertEdge = (e: ElkLayoutEdge, ox: number, oy: number): void => {
        const section = e.sections?.[0];
        if (!section) return;

        const points = sectionPoints(section).map((p) => ({
            x: p.x + ox,
            y: p.y + oy,
        }));

        const sourceRef = e.sources?.[0] ?? "";
        const targetRef = e.targets?.[0] ?? "";
        const srcParsed = parsePortId(sourceRef);
        const tgtParsed = parsePortId(targetRef);

        edges.push({
            id: e.id,
            sourceNodeId: srcParsed?.nodeId ?? sourceRef,
            sourcePortId: sourceRef,
            targetNodeId: tgtParsed?.nodeId ?? targetRef,
            targetPortId: targetRef,
            points,
        });
    };

    const walk = (
        elkNodes: ElkLayoutNode[],
        parentAbsX: number,
        parentAbsY: number,
        parentId: string | null,
    ): void => {
        for (const n of elkNodes) {
            const ax = parentAbsX + (n.x ?? 0);
            const ay = parentAbsY + (n.y ?? 0);

            const ports: GeoPort[] = (n.ports ?? []).map((p) => ({
                id: p.id,
                dir: portDirFromElk(p),
                x: ax + (p.x ?? 0),
                y: ay + (p.y ?? 0),
                width: p.width ?? PORT_SIZE,
                height: p.height ?? PORT_SIZE,
            }));

            nodes.push({
                id: n.id,
                x: ax,
                y: ay,
                width: n.width,
                height: n.height,
                parentId,
                ports,
            });

            // Edges declared on this node are in this node's coordinate space.
            for (const e of n.edges ?? []) {
                convertEdge(e, ax, ay);
            }

            if (n.children && n.children.length > 0) {
                walk(n.children, ax, ay, n.id);
            }
        }
    };

    // Root-level edges are in root coordinates (offset 0,0).
    for (const e of layout.edges ?? []) {
        convertEdge(e, 0, 0);
    }
    walk(layout.children ?? [], 0, 0, null);

    // Validate endpoints sit on their ports (tolerance for ELK rounding).
    const portIndex = portsById(nodes);
    const checked = edges.map((e) => mkGeoEdge(e, portIndex, 2.0));

    return {
        nodes,
        edges: checked,
        width: layout.width ?? 0,
        height: layout.height ?? 0,
    };
}

/**
 * LayoutEngine implementation for ELK.
 * Preserves today's placement + routing behaviour; only the coordinate
 * representation changes (absolute GDL instead of nested ELK).
 */
export async function layoutWithElk(graphData: GraphData): Promise<ElkLayoutResult> {
    const elk = new ELK();
    const { graph, drawEdges } = buildElkGraph(graphData);
    const layout = (await elk.layout(graph)) as ElkLayout;
    const geometry = elkToPositioned(layout);
    return { geometry, drawEdges };
}
