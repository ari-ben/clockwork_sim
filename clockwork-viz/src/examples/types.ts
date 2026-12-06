// ===========================================================================
// Example registry — the human-facing catalog shown in the app's dropdown.
//
// An Example is just a named GraphData (+ optional trace). It is deliberately
// separate from the test-case corpus (src/test-cases/, step 4b): examples grow
// and change freely; test cases are frozen because screenshots baseline them.
//
// Optional `layout`: when set, the renderer uses this instead of the default
// ELK path. Bitonic (G3.2) supplies ELK → align stage Y → MSAGL re-route.
// ===========================================================================
import type { GraphData, TraceSource } from "../types";
import type { PositionedGraph } from "../geometry";
import type { DrawEdge } from "../elk-graph";

/** Optional per-example layout pipeline. Default in renderer is layoutWithElk. */
export type ExampleLayout = (graph: GraphData) => Promise<{
    geometry: PositionedGraph;
    drawEdges: DrawEdge[];
}>;

export interface Example {
    /** URL-safe id, used as ?example=<id>. */
    id: string;
    /** Human title shown in the selector. */
    title: string;
    /** One-line description shown under the title (optional). */
    blurb?: string;
    graph: GraphData;
    /** Playback trace, or null for a layout-only example (controls disabled). */
    trace: TraceSource | null;
    /**
     * Custom layout pipeline. When omitted, renderer uses layoutWithElk.
     * Keep example-specific geometry policy here (e.g. bitonic stage baseline
     * align); engines themselves stay in src/*.
     */
    layout?: ExampleLayout;
}
