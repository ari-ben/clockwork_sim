// @vitest-environment node
// ===========================================================================
// ELK ORDERING CONTRACT
//
// Question this answers (prerequisite for the bitonic-sort example, step 5):
//   Can we control the vertical order of nodes within a layer, so a sorting
//   network draws as canonical horizontal tracks instead of ELK-optimized
//   spaghetti?
//
// FINDINGS (elkjs 0.11.1):
//
//   1. With NO edges, ELK preserves declaration order exactly.
//
//   2. With edges creating crossing pressure, ELK reorders nodes to straighten
//      wires. The documented "force node model order" recipe
//        considerModelOrder.strategy = NODES_AND_EDGES
//        crossingMinimization.forceNodeModelOrder = true
//        crossingMinimization.strategy = NONE
//        crossingMinimization.greedySwitch.type = OFF
//      DID NOT enforce order in this build -- ELK still straightened the wires.
//      (Documented behavior, but apparently not effective in elkjs 0.11.1.
//       See test "documented force-order recipe" below, marked .fails.)
//
//   3. THE USEFUL RESULT: for a comparator network where wires stay on their
//      tracks, ELK's natural wire-straightening already produces track order
//      for comparators and outputs. Only the *inputs feeding a shared
//      comparator* get swapped -- which is a PORT-ORDER question, not a
//      node-order question.
//
// SEE ALSO test/elk-interactive-placement.test.ts: forceNodeModelOrder (tested
// here as .fails) is NOT the way to control placement -- but the INTERACTIVE
// strategies ARE. If you need authored node positions, use that recipe, not the
// force-order one this file documents as broken. This file remains as a signpost:
// "the forceNodeModelOrder path is a dead end -- don't rediscover it."
//
// OPEN QUESTION (deferred): can port order WITHIN a side be pinned, via
//   considerModelOrder.portModelOrder + port declaration order? Needs its own
//   probe before the bitonic example if input-track order turns out to matter
//   visually.
// ===========================================================================
import { describe, it, expect } from "vitest";
import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkNode } from "elkjs/lib/elk-api";

const elk = new ELK();

/** top-to-bottom order of the given ids, by laid-out y. */
function vOrder(layout: ElkNode, ids: string[]): string[] {
    const y = Object.fromEntries((layout.children ?? []).map((n) => [n.id, n.y ?? 0]));
    return [...ids].sort((a, b) => y[a] - y[b]);
}

describe("ELK ordering — established behavior", () => {
    it("preserves declaration order when no edges create pressure", async () => {
        // Declared scrambled: n2, n0, n1 -> should stay that way.
        const L = await elk.layout({
            id: "root",
            layoutOptions: { "elk.algorithm": "layered", "elk.direction": "RIGHT" },
            children: [
                { id: "n2", width: 60, height: 30 },
                { id: "n0", width: 60, height: 30 },
                { id: "n1", width: 60, height: 30 },
            ],
            edges: [],
        });
        expect(vOrder(L, ["n0", "n1", "n2"])).toEqual(["n2", "n0", "n1"]);
    });

    it("straightens wires by reordering when edges create pressure", async () => {
        // a0->b2, a1->b1, a2->b0 : ELK pulls b's to b2,b1,b0 to remove crossings.
        const L = await elk.layout({
            id: "root",
            layoutOptions: { "elk.algorithm": "layered", "elk.direction": "RIGHT" },
            children: ["a0", "a1", "a2", "b0", "b1", "b2"].map((id) => ({
                id, width: 60, height: 30,
            })),
            edges: [
                { id: "e0", sources: ["a0"], targets: ["b2"] },
                { id: "e1", sources: ["a1"], targets: ["b1"] },
                { id: "e2", sources: ["a2"], targets: ["b0"] },
            ],
        });
        expect(vOrder(L, ["b0", "b1", "b2"])).toEqual(["b2", "b1", "b0"]);
    });

    it("keeps comparator and output tracks in order naturally", async () => {
        // One comparator stage on 4 tracks. Comparators and outputs should stay
        // in track order without any order-forcing options.
        const box = (id: string): ElkNode => ({ id, width: 70, height: 44 });
        const L = await elk.layout({
            id: "root",
            layoutOptions: {
                "elk.algorithm": "layered",
                "elk.direction": "RIGHT",
                "elk.edgeRouting": "ORTHOGONAL",
            },
            children: [
                box("in0"), box("in1"), box("in2"), box("in3"),
                box("c01"), box("c23"),
                box("out0"), box("out1"), box("out2"), box("out3"),
            ],
            edges: [
                { id: "e0", sources: ["in0"], targets: ["c01"] },
                { id: "e1", sources: ["in1"], targets: ["c01"] },
                { id: "e2", sources: ["in2"], targets: ["c23"] },
                { id: "e3", sources: ["in3"], targets: ["c23"] },
                { id: "e4", sources: ["c01"], targets: ["out0"] },
                { id: "e5", sources: ["c01"], targets: ["out1"] },
                { id: "e6", sources: ["c23"], targets: ["out2"] },
                { id: "e7", sources: ["c23"], targets: ["out3"] },
            ],
        });
        // The result we rely on for the bitonic example:
        expect(vOrder(L, ["c01", "c23"])).toEqual(["c01", "c23"]);
        expect(vOrder(L, ["out0", "out1", "out2", "out3"])).toEqual([
            "out0", "out1", "out2", "out3",
        ]);
    });
});

// This documents a limitation: the recipe the ELK docs give for enforcing node
// model order does NOT take effect in elkjs 0.11.1. Marked `.fails` so the
// suite stays green while asserting the limitation is real; if a future elkjs
// version fixes it, this test will start passing and flag that we can rely on
// order-forcing.
describe("ELK ordering — documented limitation", () => {
    it.fails("documented force-order recipe enforces declaration order", async () => {
        const L = await elk.layout({
            id: "root",
            layoutOptions: {
                "elk.algorithm": "layered",
                "elk.direction": "RIGHT",
                "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
                "elk.layered.crossingMinimization.forceNodeModelOrder": "true",
                "elk.layered.crossingMinimization.strategy": "NONE",
                "elk.layered.crossingMinimization.greedySwitch.type": "OFF",
            },
            children: ["a0", "a1", "a2", "b0", "b1", "b2"].map((id) => ({
                id, width: 60, height: 30,
            })),
            edges: [
                { id: "e0", sources: ["a0"], targets: ["b2"] },
                { id: "e1", sources: ["a1"], targets: ["b1"] },
                { id: "e2", sources: ["a2"], targets: ["b0"] },
            ],
        });
        // If the recipe worked, b would stay in declaration order b0,b1,b2.
        // In 0.11.1 it does not, so this expectation FAILS (hence it.fails).
        expect(vOrder(L, ["b0", "b1", "b2"])).toEqual(["b0", "b1", "b2"]);
    });
});
