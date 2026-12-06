// @vitest-environment jsdom
import { describe, it, expect, beforeAll } from "vitest";
import { renderGraph } from "../src/renderer";
import { bitonicFlatExample } from "../src/examples/bitonic-flat";
import { bitonicExample } from "../src/examples/bitonic";

beforeAll(() => {
    const proto = (globalThis as unknown as { SVGElement?: { prototype: Record<string, unknown> } }).SVGElement?.prototype;
    if (proto) { proto.getTotalLength ??= () => 100; proto.getPointAtLength ??= () => ({ x: 0, y: 0 }); }
});

describe("bitonic-flat structure", () => {
    it("has NO compound nodes (all leaves, parent_id null)", () => {
        for (const n of bitonicFlatExample.graph.nodes) {
            expect(n.parent_id).toBeNull();
            expect(n.children.length).toBe(0);
        }
    });

    it("every node carries an absolute authored position", () => {
        for (const n of bitonicFlatExample.graph.nodes) {
            expect(n.position).toBeDefined();
        }
    });

    it("has the same comparator + edge count as the compound version", () => {
        // count comparators in the compound version (nested)
        let compComparators = 0, compEdges = bitonicExample.graph.edges.length;
        for (const stage of bitonicExample.graph.nodes) {
            for (const c of stage.children) if (c.class_name === "Comparator") compComparators++;
        }
        const flatComparators = bitonicFlatExample.graph.nodes.filter(n => n.class_name === "Comparator").length;
        expect(flatComparators).toBe(compComparators);
        expect(bitonicFlatExample.graph.edges.length).toBe(compEdges);
    });

    it("still sorts (trace derived from the same schedule)", () => {
        // the flat example reuses buildTrace; final frame should be sorted
        const t = bitonicFlatExample.trace!;
        const last = t.frame(t.length() - 1)!;
        const finalTrackVals = Object.entries(last.values)
            .filter(([k]) => k.includes(`@s${t.length() - 1}`))
            .map(([, v]) => v as number);
        const sorted = [...finalTrackVals].sort((a, b) => a - b);
        expect(finalTrackVals).toEqual(sorted);
    });
});

// NOTE: these tests check RENDERING and ROUTING only. They deliberately do NOT
// claim the layout is a good grid — see test/grid-quality.test.ts, which
// measures row consistency / spacing uniformity / baseline alignment and
// records that this FLAT variant is WORSE than the compound one.
describe("bitonic-flat renders (routing only — see grid-quality.test.ts for layout quality)", () => {
    it("renders; most edges route flat (flattening removes the compound tension)", async () => {
        const el = document.createElement("div");
        document.body.appendChild(el);
        await renderGraph(el, bitonicFlatExample.graph, null, {});
        expect(el.querySelector("svg.cw-graph")).not.toBeNull();
        let escaped = 0, total = 0;
        el.querySelectorAll('path.cw-edge').forEach(p => {
            const pts = [...p.getAttribute('d')!.matchAll(/(-?[\d.]+)[,\s]+(-?[\d.]+)/g)].map(m => ({ x: +m[1], y: +m[2] }));
            if (pts.length < 2) return; total++;
            if (Math.min(...pts.map(p => p.y)) < Math.min(pts[0].y, pts[pts.length - 1].y) - 30) escaped++;
        });
        expect(total).toBeGreaterThan(0);
        // Flattening removes the compound-baseline tension; through the full
        // render path (which adds ELK spacing options) a few edges still take a
        // small detour, but the large majority route flat. Assert < 25%.
        // (A pure-ELK build with no spacing options gives 0 — see the spike
        // test; the residual here is spacing-driven, not the compound bug.)
        expect(escaped / total).toBeLessThan(0.25);
    });
});
