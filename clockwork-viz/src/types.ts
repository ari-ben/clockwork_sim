// ===========================================================================
// Clockwork visualization — type contracts
//
// The "graph data" types mirror Python's `topology_to_json()` output exactly,
// so the eventual AnyWidget bridge is a no-op pass-through. See
// clockwork/viz_bridge.py for the producing side.
//
// The renderer is data-source agnostic: it consumes GraphData + a TraceSource.
// Standalone (fixtures) and AnyWidget (traitlets) are just two adapters that
// supply the same shapes.
// ===========================================================================

// ---------------------------------------------------------------------------
// Topology data (Python topology_to_json → JS)  — the wire contract
// ---------------------------------------------------------------------------

/** Source file + line for click-to-source navigation. */
export interface SourceRef {
    file: string;
    line: number;
}

/**
 * A module node. Hierarchy is expressed by nesting: a node's `children`
 * array holds full child node dicts (compound nodes). Root nodes have
 * `parent_id === null`.
 */
export interface GraphNode {
    id: string;                      // full_id, e.g. "core.decode"
    label: string;                   // local_name, e.g. "decode"
    class_name: string;              // Python class, e.g. "DecodeStage"
    parent_id: string | null;
    write_signal_names: string[];    // signals this module drives
    read_signal_names: string[];     // signals this module reads
    source_location: SourceRef;
    children: GraphNode[];           // nested compound children
    /** Optional per-node runtime state for S1/S7 (filled from trace). */
    state?: Record<string, unknown>;
    /**
     * Optional authored position. When present on the nodes of a graph, the
     * renderer switches ELK to INTERACTIVE placement: x controls layer
     * assignment, y controls within-layer order, and ELK only routes edges
     * (verified in test/elk-interactive-placement.test.ts). When absent, ELK
     * places nodes automatically. "Preserve my arrangement" is thus opt-in.
     */
    position?: { x: number; y: number };
}

/**
 * A signal edge. Single writer, multiple readers (fan-out preserved in
 * `reader_ids`). The renderer expands fan-out into one drawn edge per reader.
 */
export interface GraphEdge {
    signal_name: string;
    writer_id: string;
    reader_ids: string[];            // fan-out: one writer → many readers
    latency: number;                 // 0 = combinational/wired
    class_name: string;
    source_location: SourceRef;
    /** Optional bus width for R6 styling. */
    bus_width?: number;
}

/** Top-level graph payload — exactly Python's topology_to_json() result. */
export interface GraphData {
    nodes: GraphNode[];              // roots; children nested recursively
    edges: GraphEdge[];
}

// ---------------------------------------------------------------------------
// Trace data + the data-source seam (push vs pull decided later)
// ---------------------------------------------------------------------------

/** Signal values at one cycle, keyed by signal_name. */
export interface CycleFrame {
    cycle: number;
    values: Record<string, number | string | boolean | null>;
}

/**
 * The seam between renderer and trace transport. Standalone supplies an
 * in-memory implementation; the AnyWidget bridge can later supply a
 * pull-model (request slice) or push-model (traitlet stream) impl without
 * the renderer caring.
 */
export interface TraceSource {
    /** Total number of cycles available (may grow for streaming). */
    length(): number;
    /** Frame at a cycle index, or null if unavailable. */
    frame(cycle: number): CycleFrame | null;
}

// ---------------------------------------------------------------------------
// ELK layout types (input to and output from elkjs)
// ---------------------------------------------------------------------------

export interface ElkPoint {
    x: number;
    y: number;
}

export interface ElkLabel {
    text: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
}

export interface ElkPort {
    id: string;
    width?: number;
    height?: number;
    x?: number;
    y?: number;
    layoutOptions?: Record<string, string>;
    properties?: Record<string, string>;
}

export interface ElkEdgeSection {
    startPoint: ElkPoint;
    endPoint: ElkPoint;
    bendPoints?: ElkPoint[];
}

// ELK is recursive: a layout node may contain children + edges of its own.
export interface ElkLayoutNode {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
    labels?: ElkLabel[];
    ports?: ElkPort[];
    children?: ElkLayoutNode[];
    edges?: ElkLayoutEdge[];
    properties?: Record<string, unknown>;
}

export interface ElkLayoutEdge {
    id: string;
    sources?: string[];
    targets?: string[];
    sections?: ElkEdgeSection[];
    labels?: ElkLabel[];
    properties?: Record<string, unknown>;
}

export interface ElkLayout {
    id: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    children: ElkLayoutNode[];
    edges: ElkLayoutEdge[];
}

export interface ElkInputNode {
    id: string;
    x?: number;
    y?: number;
    width?: number;
    height?: number;
    labels?: ElkLabel[];
    ports?: ElkPort[];
    children?: ElkInputNode[];
    edges?: ElkInputEdge[];
    layoutOptions?: Record<string, string>;
    properties?: Record<string, unknown>;
}

export interface ElkInputEdge {
    id: string;
    sources: string[];
    targets: string[];
    labels?: ElkLabel[];
    properties?: Record<string, unknown>;
}

export interface ElkInputGraph {
    id: string;
    layoutOptions: Record<string, string>;
    children: ElkInputNode[];
    edges: ElkInputEdge[];
}

// ---------------------------------------------------------------------------
// AnyWidget model interface (used only by the AnyWidget adapter)
// ---------------------------------------------------------------------------

export interface WidgetModel {
    get(key: "graph_data"): GraphData;
    get(key: "trace_data"): CycleFrame[];
    get(key: "selected_node"): string;
    set(key: "selected_node", value: string): void;
    save_changes(): void;
    on(event: string, cb: () => void): void;
}

export interface RenderContext {
    model: WidgetModel;
    el: HTMLElement;
}
