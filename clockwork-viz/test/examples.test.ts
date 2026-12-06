// @vitest-environment jsdom
import { describe, it, expect, beforeAll } from "vitest";
import { renderGraph } from "../src/renderer";
import { EXAMPLES, exampleById } from "../src/examples";

beforeAll(() => {
    const proto = (globalThis as unknown as { SVGElement?: { prototype: Record<string, unknown> } }).SVGElement?.prototype;
    if (proto) {
        proto.getTotalLength ??= () => 100;
        proto.getPointAtLength ??= () => ({ x: 0, y: 0 });
    }
});

describe("example registry", () => {
    it("every example renders to an SVG with nodes and edges", async () => {
        for (const ex of EXAMPLES) {
            const el = document.createElement("div");
            document.body.appendChild(el);
            const { player } = await renderGraph(
                el, ex.graph, ex.trace, {}, { layout: ex.layout },
            );
            expect(el.querySelector("svg.cw-graph"), `${ex.id}: no svg`).not.toBeNull();
            expect(el.querySelectorAll(".cw-node").length, `${ex.id}: no nodes`).toBeGreaterThan(0);
            // player exists iff the example has a trace
            expect(player === null).toBe(ex.trace === null);
        }
    });

    it("exampleById falls back to the first example for unknown ids", () => {
        expect(exampleById("does-not-exist").id).toBe(EXAMPLES[0].id);
        expect(exampleById(null).id).toBe(EXAMPLES[0].id);
        expect(exampleById("flat").id).toBe("flat");
    });

    it("the flat example has no trace (controls-disabled path)", () => {
        expect(exampleById("flat").trace).toBeNull();
    });
});
