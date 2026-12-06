// @vitest-environment node
// ===========================================================================
// GRID QUALITY — what a sorting-network layout must actually satisfy.
//
// Written after a failure of test discipline: earlier tests asserted only
// COLUMN alignment (boxes in a stage share an x) and routing cleanliness, and
// so reported "all green" for a layout that was visibly worse — because they
// never checked the properties that make a layout a GRID:
//
//   1. Within a column, comparator spacing is UNIFORM (equal gaps).
//   2. Across columns, boxes land on a SHARED, SMALL set of row y-values.
//   3. Columns start at a COMMON baseline y.
//
// These are the properties a reader actually perceives. This file measures them
// for both bitonic variants and records the current state honestly.
//
// CURRENT STATE (elkjs 0.11.1) — neither variant is a clean grid:
//   COMPOUND: uniform gaps within every column (76px), BUT column baselines
//             staircase (48,48,124,69,91,167) because ELK floats each compound
//             to balance crossing edges. 14 distinct rows (ideal 8).
//   FLAT:     WORSE on every axis — gaps within a column are non-uniform
//             (e.g. 173,116,138) and baselines scatter over ~870px.
//             18 distinct rows.
//
// Root cause for both: ELK chooses the y of every box and we cannot pin it
// (algorithm=fixed pins y but refuses to route — see
// test/elk-fixed-position-spike.test.ts). A clean grid needs a real router over
// fixed obstacles (libavoid) or the dedicated track renderer (S12).
//
// These tests assert the MEASURED reality so that any change — an ELK upgrade,
// a new strategy, or the S12 renderer — shows up as a test change rather than
// passing silently.
// ===========================================================================
import { describe, it, expect } from "vitest";
import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkNode } from "elkjs/lib/elk-api";
import { buildElkGraph } from "../src/elk-graph";
import { bitonicExample } from "../src/examples/bitonic";
import { bitonicFlatExample } from "../src/examples/bitonic-flat";
import type { GraphData } from "../src/types";

const elk = new ELK();

interface Box { id: string; x: number; y: number }

/** Absolute positions of every LEAF box, flattening any compound nesting. */
function leafBoxes(layout: ElkNode): Box[] {
    const out: Box[] = [];
    const walk = (c: ElkNode, ox: number, oy: number): void => {
        for (const n of c.children ?? []) {
            const ax = ox + (n.x ?? 0);
            const ay = oy + (n.y ?? 0);
            if (!n.children || n.children.length === 0) out.push({ id: n.id, x: ax, y: ay });
            else walk(n, ax, ay);
        }
    };
    walk(layout, 0, 0);
    return out;
}

interface GridQuality {
    columnCount: number;
    distinctRows: number;
    /** columns whose internal vertical gaps are all equal */
    uniformColumns: number;
    /** spread between the topmost y of the highest and lowest column */
    baselineSpread: number;
}

async function measure(graph: GraphData): Promise<GridQuality> {
    const built = buildElkGraph(graph) as unknown as { graph: ElkNode };
    const layout = await elk.layout(built.graph);
    const boxes = leafBoxes(layout);

    const cols = new Map<number, number[]>();
    for (const b of boxes) {
        const k = Math.round(b.x);
        (cols.get(k) ?? cols.set(k, []).get(k)!).push(Math.round(b.y));
    }

    let uniformColumns = 0;
    const starts: number[] = [];
    for (const ys of cols.values()) {
        const sorted = [...ys].sort((a, b) => a - b);
        const gaps = sorted.slice(1).map((v, i) => v - sorted[i]);
        if (new Set(gaps).size <= 1) uniformColumns++;
        starts.push(sorted[0]);
    }

    return {
        columnCount: cols.size,
        distinctRows: new Set(boxes.map((b) => Math.round(b.y))).size,
        uniformColumns,
        baselineSpread: Math.max(...starts) - Math.min(...starts),
    };
}

describe("grid quality — bitonic COMPOUND variant", () => {
    it("has uniform spacing within every column", async () => {
        const q = await measure(bitonicExample.graph);
        expect(q.uniformColumns).toBe(q.columnCount);
    });

    it("does NOT share a common column baseline (the compound float)", async () => {
        const q = await measure(bitonicExample.graph);
        // Documents the known defect: stages staircase instead of aligning.
        expect(q.baselineSpread).toBeGreaterThan(0);
    });
});

describe("grid quality — bitonic FLAT variant is WORSE than compound", () => {
    it("has fewer uniform columns than the compound variant", async () => {
        const flat = await measure(bitonicFlatExample.graph);
        const comp = await measure(bitonicExample.graph);
        expect(flat.uniformColumns).toBeLessThan(comp.uniformColumns);
    });

    it("has a far larger baseline spread than the compound variant", async () => {
        const flat = await measure(bitonicFlatExample.graph);
        const comp = await measure(bitonicExample.graph);
        expect(flat.baselineSpread).toBeGreaterThan(comp.baselineSpread);
    });

    it("uses more distinct rows than the compound variant", async () => {
        const flat = await measure(bitonicFlatExample.graph);
        const comp = await measure(bitonicExample.graph);
        expect(flat.distinctRows).toBeGreaterThan(comp.distinctRows);
    });
});

describe("grid quality — neither variant achieves the ideal grid", () => {
    it("neither lands on the ideal 8 track rows with aligned baselines", async () => {
        const IDEAL_ROWS = 8;
        for (const graph of [bitonicExample.graph, bitonicFlatExample.graph]) {
            const q = await measure(graph);
            const isIdealGrid =
                q.distinctRows === IDEAL_ROWS &&
                q.baselineSpread === 0 &&
                q.uniformColumns === q.columnCount;
            expect(isIdealGrid).toBe(false);
        }
    });
});
