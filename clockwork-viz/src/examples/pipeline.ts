// A 3-stage CPU pipeline: compound "core" wrapping fetch/decode/execute, plus
// an external regfile. Exercises compound nesting (S2/R5), fan-out (S3),
// cross-hierarchy edges (S4), mixed latency (wired vs registered), and a
// feedback edge (execute -> fetch).
import type { GraphData, CycleFrame, TraceSource } from "../types";
import type { Example } from "./types";

const src = (line: number) => ({ file: "demo/pipeline.py", line });

const graph: GraphData = {
    nodes: [
        {
            id: "core", label: "core", class_name: "Core", parent_id: null,
            write_signal_names: [], read_signal_names: [],
            source_location: src(10),
            children: [
                {
                    id: "core.fetch", label: "fetch", class_name: "FetchStage", parent_id: "core",
                    write_signal_names: ["instr"], read_signal_names: ["pc"],
                    source_location: src(20), children: [],
                },
                {
                    id: "core.decode", label: "decode", class_name: "DecodeStage", parent_id: "core",
                    write_signal_names: ["uop"], read_signal_names: ["instr", "regval"],
                    source_location: src(30), children: [],
                },
                {
                    id: "core.execute", label: "execute", class_name: "ExecuteStage", parent_id: "core",
                    write_signal_names: ["result", "pc"], read_signal_names: ["uop", "regval"],
                    source_location: src(40), children: [],
                },
            ],
        },
        {
            id: "regfile", label: "regfile", class_name: "RegFile", parent_id: null,
            write_signal_names: ["regval"], read_signal_names: ["result"],
            source_location: src(50), children: [],
        },
    ],
    edges: [
        { signal_name: "pc", writer_id: "core.execute", reader_ids: ["core.fetch"], latency: 1, class_name: "Signal", source_location: src(60) },
        { signal_name: "instr", writer_id: "core.fetch", reader_ids: ["core.decode"], latency: 1, class_name: "Signal", source_location: src(61) },
        { signal_name: "uop", writer_id: "core.decode", reader_ids: ["core.execute"], latency: 1, class_name: "Signal", source_location: src(62) },
        { signal_name: "result", writer_id: "core.execute", reader_ids: ["regfile"], latency: 1, class_name: "Signal", source_location: src(63) },
        { signal_name: "regval", writer_id: "regfile", reader_ids: ["core.decode", "core.execute"], latency: 0, class_name: "Signal", source_location: src(64) },
    ],
};

class ArrayTrace implements TraceSource {
    constructor(private frames: CycleFrame[]) {}
    length(): number { return this.frames.length; }
    frame(cycle: number): CycleFrame | null { return this.frames[cycle] ?? null; }
}

const trace = new ArrayTrace(
    Array.from({ length: 8 }, (_, c) => ({
        cycle: c,
        values: {
            pc: 0x1000 + c * 4,
            instr: 0xa0 + c,
            uop: c > 0 ? 0xb0 + c - 1 : null,
            regval: 100 + c,
            result: c > 1 ? c - 2 : null,
        },
    })),
);

export const pipelineExample: Example = {
    id: "pipeline",
    title: "CPU pipeline",
    blurb: "3-stage core + regfile; compound nesting, fan-out, feedback, mixed latency.",
    graph,
    trace,
};
