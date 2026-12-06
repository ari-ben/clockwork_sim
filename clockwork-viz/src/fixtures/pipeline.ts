import type { GraphData, CycleFrame, TraceSource } from "../types";

const src = (line: number) => ({ file: "demo/pipeline.py", line });

/**
 * Hand-crafted fixture: a 3-stage pipeline with a compound "core" containing
 * fetch/decode/execute, plus an external regfile that fans out to decode and
 * execute. Exercises compound nodes (R5/S2), fan-out (S3), cross-hierarchy
 * edges (S4), and mixed latency (wired vs registered).
 */
export const pipelineGraph: GraphData = {
    nodes: [
        {
            id: "core",
            label: "core",
            class_name: "Core",
            parent_id: null,
            write_signal_names: [],
            read_signal_names: [],
            source_location: src(10),
            children: [
                {
                    id: "core.fetch",
                    label: "fetch",
                    class_name: "FetchStage",
                    parent_id: "core",
                    write_signal_names: ["instr"],
                    read_signal_names: ["pc"],
                    source_location: src(20),
                    children: [],
                },
                {
                    id: "core.decode",
                    label: "decode",
                    class_name: "DecodeStage",
                    parent_id: "core",
                    write_signal_names: ["uop"],
                    read_signal_names: ["instr", "regval"],
                    source_location: src(30),
                    children: [],
                },
                {
                    id: "core.execute",
                    label: "execute",
                    class_name: "ExecuteStage",
                    parent_id: "core",
                    write_signal_names: ["result", "pc"],
                    read_signal_names: ["uop", "regval"],
                    source_location: src(40),
                    children: [],
                },
            ],
        },
        {
            id: "regfile",
            label: "regfile",
            class_name: "RegFile",
            parent_id: null,
            write_signal_names: ["regval"],
            read_signal_names: ["result"],
            source_location: src(50),
            children: [],
        },
    ],
    edges: [
        { signal_name: "pc", writer_id: "core.execute", reader_ids: ["core.fetch"], latency: 1, class_name: "Signal", source_location: src(60) },
        { signal_name: "instr", writer_id: "core.fetch", reader_ids: ["core.decode"], latency: 1, class_name: "Signal", source_location: src(61) },
        { signal_name: "uop", writer_id: "core.decode", reader_ids: ["core.execute"], latency: 1, class_name: "Signal", source_location: src(62) },
        { signal_name: "result", writer_id: "core.execute", reader_ids: ["regfile"], latency: 1, class_name: "Signal", source_location: src(63) },
        // fan-out + cross-hierarchy: regfile → decode AND execute (latency 0 wired)
        { signal_name: "regval", writer_id: "regfile", reader_ids: ["core.decode", "core.execute"], latency: 0, class_name: "Signal", source_location: src(64) },
    ],
};

/** A simple in-memory trace source (array-backed). */
export class ArrayTrace implements TraceSource {
    constructor(private frames: CycleFrame[]) {}
    length(): number {
        return this.frames.length;
    }
    frame(cycle: number): CycleFrame | null {
        return this.frames[cycle] ?? null;
    }
}

/** Fabricated trace: values stepping through the pipeline over 8 cycles. */
export const pipelineTrace = new ArrayTrace(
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
