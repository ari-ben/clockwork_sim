// ===========================================================================
// AnyWidget adapter — thin wrapper over the pure renderer (renderer.ts).
// Reads graph_data / trace_data from the traitlet model and feeds the same
// renderGraph() the standalone harness uses. This is the *only* file that
// knows about AnyWidget; everything else is transport-agnostic.
// ===========================================================================
import type { RenderContext, GraphData, CycleFrame, TraceSource } from "./types";
import { renderGraph } from "./renderer";
import "./styles.css";

class ModelTrace implements TraceSource {
    constructor(private frames: CycleFrame[]) {}
    length(): number {
        return this.frames.length;
    }
    frame(cycle: number): CycleFrame | null {
        return this.frames[cycle] ?? null;
    }
}

async function render({ model, el }: RenderContext): Promise<void> {
    const graphData: GraphData = model.get("graph_data");
    const traceData: CycleFrame[] = model.get("trace_data") ?? [];
    const trace = traceData.length ? new ModelTrace(traceData) : null;

    await renderGraph(el, graphData, trace, {
        onNodeClick: (id) => {
            model.set("selected_node", id);
            model.save_changes();
        },
    });
}

export default { render };
