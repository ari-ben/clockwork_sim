// @vitest-environment jsdom
import { describe, it, expect, beforeAll } from "vitest";
import { renderGraph } from "../src/renderer";
import { bitonicExample, alignStageBaselines, layoutBitonic } from "../src/examples/bitonic";
import { layoutWithElk } from "../src/elk-adapter";

beforeAll(() => {
    const proto = (globalThis as unknown as { SVGElement?: { prototype: Record<string, unknown> } }).SVGElement?.prototype;
    if (proto) {
        proto.getTotalLength ??= () => 100;
        proto.getPointAtLength ??= () => ({ x: 0, y: 0 });
    }
});

describe("bitonic renders", () => {
    it("produces an SVG with comparator nodes and routed edges", async () => {
        const el = document.createElement("div");
        document.body.appendChild(el);
        const { layout, player } = await renderGraph(
            el, bitonicExample.graph, bitonicExample.trace, {},
            { layout: bitonicExample.layout },
        );

        expect(el.querySelector("svg.cw-graph")).not.toBeNull();
        const nodes = el.querySelectorAll(".cw-node--leaf");
        expect(nodes.length).toBeGreaterThan(8);           // many comparators+passthroughs
        const edges = el.querySelectorAll("path.cw-edge");
        expect(edges.length).toBeGreaterThan(8);
        expect(layout.width).toBeGreaterThan(0);
        expect(player?.total).toBe(bitonicExample.trace!.length());
    });

    it("stages are laid out left-to-right (X increases with stage)", async () => {
        const el = document.createElement("div");
        document.body.appendChild(el);
        const { layout } = await renderGraph(
            el, bitonicExample.graph, null, {},
            { layout: bitonicExample.layout },
        );

        // Top-level stage compounds L0..Lk (parentId === null); their absolute
        // x should increase monotonically with stage index.
        const stageX = layout.nodes
            .filter((n) => n.parentId === null && /^L\d+$/.test(n.id))
            .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))
            .map((n) => n.x);
        for (let i = 1; i < stageX.length; i++) {
            expect(stageX[i]).toBeGreaterThan(stageX[i - 1]);
        }
    });
});

describe("bitonic G3.2 — stage baseline align + MSAGL", () => {
    it("alignStageBaselines makes every stage share the same y", async () => {
        const { geometry } = await layoutWithElk(bitonicExample.graph);
        const stagesBefore = geometry.nodes.filter(
            (n) => n.parentId === null && /^L\d+$/.test(n.id),
        );
        // Precondition: ELK still scatters baselines (documents why we align).
        const spreadBefore =
            Math.max(...stagesBefore.map((s) => s.y)) -
            Math.min(...stagesBefore.map((s) => s.y));
        expect(spreadBefore).toBeGreaterThan(0);

        const aligned = alignStageBaselines(geometry);
        const stagesAfter = aligned.nodes.filter(
            (n) => n.parentId === null && /^L\d+$/.test(n.id),
        );
        const ys = new Set(stagesAfter.map((s) => Math.round(s.y)));
        expect(ys.size).toBe(1);
    });

    it("layoutBitonic keeps stage baselines aligned after MSAGL route", async () => {
        const { geometry } = await layoutBitonic(bitonicExample.graph);
        const stages = geometry.nodes.filter(
            (n) => n.parentId === null && /^L\d+$/.test(n.id),
        );
        expect(stages.length).toBeGreaterThan(1);
        const ys = stages.map((s) => Math.round(s.y));
        expect(Math.max(...ys) - Math.min(...ys)).toBe(0);

        // Edges still present and routed
        expect(geometry.edges.length).toBeGreaterThan(8);
        for (const e of geometry.edges) {
            expect(e.points.length).toBeGreaterThanOrEqual(2);
        }
    });

    it("children and ports move with their stage", async () => {
        const { geometry } = await layoutWithElk(bitonicExample.graph);
        const aligned = alignStageBaselines(geometry);

        // Pick a stage that actually moved (if any)
        const beforeStages = new Map(
            geometry.nodes
                .filter((n) => n.parentId === null && /^L\d+$/.test(n.id))
                .map((n) => [n.id, n.y]),
        );
        for (const [id, y0] of beforeStages) {
            const after = aligned.nodes.find((n) => n.id === id)!;
            const dy = after.y - y0;
            if (dy === 0) continue;
            const children = aligned.nodes.filter((n) => n.parentId === id);
            const beforeChildren = geometry.nodes.filter((n) => n.parentId === id);
            for (const c of children) {
                const b = beforeChildren.find((x) => x.id === c.id)!;
                expect(c.y).toBeCloseTo(b.y + dy, 5);
                for (let i = 0; i < c.ports.length; i++) {
                    expect(c.ports[i].y).toBeCloseTo(b.ports[i].y + dy, 5);
                }
            }
        }
    });
});
