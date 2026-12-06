import * as d3 from "d3";
import type { GraphData, TraceSource } from "./types";
import type { PositionedGraph } from "./geometry";
import type { DrawEdge } from "./elk-graph";
import { layoutWithElk } from "./elk-adapter";
import { addArrowDef, renderEdges, renderNodes } from "./render";
import { Player } from "./animate";

export interface RenderHandlers {
    onNodeClick?: (nodeId: string) => void;
    onEdgeClick?: (signalName: string) => void;
    onCycleChange?: (cycle: number, total: number) => void;
}

/** Optional overrides; examples pass `layout` for custom pipelines (G3.2). */
export interface RenderOptions {
    /**
     * Custom layout. When set, replaces the default `layoutWithElk` call.
     * Signature matches ExampleLayout in examples/types.ts.
     */
    layout?: (graph: GraphData) => Promise<{
        geometry: PositionedGraph;
        drawEdges: DrawEdge[];
    }>;
}

export interface RenderResult {
    player: Player | null;
    /** Absolute engine-neutral geometry (GDL). */
    layout: PositionedGraph;
    svg: d3.Selection<SVGSVGElement, unknown, null, undefined>;
}

const PADDING = 24;

/**
 * Pure renderer: lay out `graphData` (default ELK adapter, or options.layout),
 * draw into `el`, wire zoom/pan (I4) and click handlers (I1), and return a
 * Player bound to `trace` (or null if no trace given).
 *
 * Data-source agnostic — used by both the standalone and AnyWidget adapters.
 * The renderer consumes ONLY PositionedGraph geometry; engine details stay
 * behind adapters (see viz_steps.md G1–G5).
 */
export async function renderGraph(
    el: HTMLElement,
    graphData: GraphData,
    trace: TraceSource | null,
    handlers: RenderHandlers = {},
    options: RenderOptions = {},
): Promise<RenderResult> {
    const { geometry, drawEdges } = options.layout
        ? await options.layout(graphData)
        : await layoutWithElk(graphData);

    const w = geometry.width + PADDING * 2;
    const h = geometry.height + PADDING * 2;

    el.innerHTML = "";
    el.classList.add("cw-root");

    const svg = d3
        .select(el)
        .append("svg")
        .attr("class", "cw-graph")
        .attr("width", "100%")
        .attr("viewBox", `0 0 ${w} ${h}`)
        .attr("preserveAspectRatio", "xMidYMid meet");

    addArrowDef(svg);

    // Zoom/pan layer (I4): scroll to zoom, drag background to pan.
    const viewport = svg.append("g").attr("class", "cw-viewport");
    const container = viewport
        .append("g")
        .attr("transform", `translate(${PADDING}, ${PADDING})`);

    const zoom = d3
        .zoom<SVGSVGElement, unknown>()
        .scaleExtent([0.2, 4])
        .on("zoom", (ev) => viewport.attr("transform", ev.transform.toString()));
    svg.call(zoom);

    // Click on empty background clears selection.
    svg.on("click", () => handlers.onNodeClick?.(""));

    // ---- PAINT ORDER (SVG has no z-index: document order == paint order) ----
    // Compound rects span their whole subtree. If painted after the edges routed
    // inside them, they cover those edges and swallow their clicks. So:
    //   1. compounds (underneath)
    //   2. edges     (on top of compounds)
    //   3. leaves    (on top of edges)
    renderNodes(container, geometry, graphData, handlers.onNodeClick, "compound");
    renderEdges(container, geometry, drawEdges, handlers.onEdgeClick);
    renderNodes(container, geometry, graphData, handlers.onNodeClick, "leaf");

    const player = trace
        ? new Player(svg, container, geometry, trace, handlers.onCycleChange)
        : null;

    return { player, layout: geometry, svg };
}

export type { GraphData, TraceSource } from "./types";
export { Player } from "./animate";
