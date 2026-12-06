// @vitest-environment node
import { describe, it, expect } from "vitest";
import { bitonicSchedule, buildTrace, BITONIC_N } from "../src/examples/bitonic";
import { bitonicExample } from "../src/examples/bitonic";

describe("bitonic sort — correctness of the derived trace", () => {
    it("the network actually sorts", () => {
        const schedule = bitonicSchedule(BITONIC_N);
        const inputs = [5, 2, 8, 1, 7, 3, 6, 4];
        const { sorted } = buildTrace(schedule, inputs);
        expect(sorted).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    });

    it("sorts several random permutations", () => {
        const schedule = bitonicSchedule(BITONIC_N);
        for (let trial = 0; trial < 20; trial++) {
            const inputs = [...Array(BITONIC_N).keys()].sort(() => Math.random() - 0.5);
            const { sorted } = buildTrace(schedule, inputs);
            expect(sorted).toEqual([...Array(BITONIC_N).keys()]);
        }
    });

    it("has one trace frame per stage boundary (stages + 1)", () => {
        const schedule = bitonicSchedule(BITONIC_N);
        const { trace } = buildTrace(schedule, [5, 2, 8, 1, 7, 3, 6, 4]);
        expect(trace.length()).toBe(schedule.length + 1);
    });
});

describe("bitonic graph structure", () => {
    it("every comparator has 2 inputs and 2 outputs", () => {
        for (const stage of bitonicExample.graph.nodes) {
            for (const child of stage.children) {
                if (child.class_name !== "Comparator") continue;
                expect(child.read_signal_names.length).toBe(2);
                expect(child.write_signal_names.length).toBe(2);
            }
        }
    });

    it("every node carries an authored position (interactive placement)", () => {
        for (const stage of bitonicExample.graph.nodes) {
            expect(stage.position).toBeDefined();
            for (const child of stage.children) {
                expect(child.position).toBeDefined();
            }
        }
    });

    it("every edge's writer_id refers to a real node", () => {
        const ids = new Set<string>();
        for (const stage of bitonicExample.graph.nodes) {
            ids.add(stage.id);
            for (const c of stage.children) ids.add(c.id);
        }
        for (const e of bitonicExample.graph.edges) {
            expect(ids.has(e.writer_id), `dangling writer ${e.writer_id} for ${e.signal_name}`).toBe(true);
            for (const r of e.reader_ids) {
                expect(ids.has(r), `dangling reader ${r} for ${e.signal_name}`).toBe(true);
            }
        }
    });
});
