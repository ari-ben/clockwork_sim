// A minimal flat graph with no nesting and NO trace. Exists to exercise the
// "layout-only example -> playback controls disabled" path, and as the
// simplest possible thing the renderer can draw.
import type { GraphData } from "../types";
import type { Example } from "./types";

const src = (line: number) => ({ file: "demo/flat.py", line });

const graph: GraphData = {
    nodes: [
        { id: "a", label: "producer", class_name: "Producer", parent_id: null,
          write_signal_names: ["x"], read_signal_names: [], source_location: src(1), children: [] },
        { id: "b", label: "worker", class_name: "Worker", parent_id: null,
          write_signal_names: ["y"], read_signal_names: ["x"], source_location: src(2), children: [] },
        { id: "c", label: "sink", class_name: "Sink", parent_id: null,
          write_signal_names: [], read_signal_names: ["y"], source_location: src(3), children: [] },
    ],
    edges: [
        { signal_name: "x", writer_id: "a", reader_ids: ["b"], latency: 1, class_name: "Signal", source_location: src(4) },
        { signal_name: "y", writer_id: "b", reader_ids: ["c"], latency: 1, class_name: "Signal", source_location: src(5) },
    ],
};

export const flatExample: Example = {
    id: "flat",
    title: "Flat chain",
    blurb: "Three units, no nesting, no trace (playback controls disabled).",
    graph,
    trace: null,
};
