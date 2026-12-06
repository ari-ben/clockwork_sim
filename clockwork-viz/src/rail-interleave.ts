// ===========================================================================
// RAIL INTERLEAVING — make orthogonal routing legible by separating the rails
// that out-ports and in-ports sit on.
//
// THE PROBLEM. A layered diagram like a sorting network has a fixed set of
// horizontal RAILS: bitonic-8 has exactly 8 port-centre rows, and BOTH the out
// ports and the in ports sit on those same 8 rows. An edge's horizontal y is
// pinned by its ports at both ends, so it runs along its source rail up to
// wherever it changes rows, then along its target rail.
//
// That makes overlap unavoidable, and the two-edge case proves it. Take rails
// a and b, edge x going a->b and edge y going b->a:
//
//   - if x and y change rows in the SAME column, both vertical runs span a..b
//     in that column — geometrically identical, drawn on top of each other;
//   - if they change in DIFFERENT columns, then between those two columns x is
//     already on b while y is still on b — both on rail b, overlapping.
//
// There is no third option. No corridor assignment can escape it, which was
// confirmed by measuring every grouping strategy on bitonic-8 (collinear
// overlapping pairs, vertical + horizontal):
//     one corridor per gutter      39 + 0
//     group by target comparator    3 + 11
//     group by source node         14 + 11
//     one corridor per edge         0 + 17
// Best case 14. A diagonal router reaches 0 by dropping orthogonality
// altogether, but that is a different drawing style; this file keeps Manhattan.
//
// THE FIX. The impossibility rests on one premise: that out-ports and in-ports
// share rails. Remove the premise. For N rows use 2N rails and put every OUT
// port on an even rail and every IN port on an odd rail. Then no edge's source
// rail is ever any edge's target rail, so no edge can inherit another's
// horizontal run, and the forced overlap has nowhere to occur.
//
// MEASURED on bitonic-8 routed by MSAGL (collinear overlapping segment pairs):
//     shared rails (before):   20
//     interleaved, offset 5:    0
//     interleaved, offset 8:    0
//     interleaved, offset 10:    2   <- see below
// Average segments per edge goes 3.85 -> 4.15: one extra jog per edge, which is
// the price of the separation.
//
// The separation itself is robust: sweeping the offset over 2..30 leaves ZERO
// rails shared by an in and an out port at every value (ports are 8px in a 56px
// node, so nothing clamps until 24). Most offsets give 0 collinear pairs; a few
// isolated values (10 -> 2, 30 -> 1) give a couple, which is MSAGL's own
// routing noise rather than a breakdown of the interleave. The default 8 is
// measured clean; if you change it, re-run test/rail-interleave.test.ts.
//
// This is a PLACEMENT change, not a routing one — which is why it belongs here
// rather than in an engine adapter, and why it lets the stock MSAGL router
// produce a clean orthogonal drawing with no custom router at all.
// ===========================================================================

import type { PositionedGraph, GeoNode, GeoPort } from "./geometry";
import { lens } from "./lens";

export interface RailInterleaveOptions {
    /**
     * How far to move each port from its current row, in px. Out ports move up
     * by this much, in ports move down, so two ports that shared a rail end up
     * 2*offset apart.
     *
     * Default 8, which is measured clean on bitonic-8. Ports are clamped inside
     * their node, so an offset larger than (nodeHeight - portHeight) / 2 simply
     * pins them to the node edge rather than escaping it. Not every offset is
     * equally good once the router runs — 10 and 30 each leave a stray overlap
     * on bitonic-8 — so treat this as a tuned value, not a free parameter.
     */
    offset?: number;
}

const DEFAULTS: Required<RailInterleaveOptions> = {
    offset: 8,
};

/** Is this port on the left (in) or right (out) face of its node? */
function isOutPort(port: GeoPort, node: GeoNode): boolean {
    if (port.dir === "out") return true;
    if (port.dir === "in") return false;
    // No direction recorded — fall back to which face it sits on.
    const cx = port.x + port.width / 2;
    return Math.abs(cx - (node.x + node.width)) < Math.abs(cx - node.x);
}

/**
 * Move every out port up and every in port down, so the two never share a rail.
 *
 * Ports stay inside their node: the shift is clamped to the node box. Node
 * boxes themselves are never moved — this only changes port positions, so it
 * composes with authored placement and can run just before any router.
 *
 * Returns a new graph; the input is not mutated.
 */
export function interleaveRails(
    geometry: PositionedGraph,
    options: RailInterleaveOptions = {},
): PositionedGraph {
    const opt = { ...DEFAULTS, ...options };

    const nodes: GeoNode[] = geometry.nodes.map((n) => ({
        ...n,
        ports: n.ports.map((p) => {
            const dy = isOutPort(p, n) ? -opt.offset : opt.offset;
            const shifted = p.y + dy;
            // Keep the port box within its node.
            const clamped = Math.max(n.y, Math.min(shifted, n.y + n.height - p.height));
            return { ...p, y: clamped };
        }),
    }));

    return {
        nodes,
        edges: geometry.edges.map((e) => ({ ...e, points: e.points.map((p) => ({ ...p })) })),
        width: geometry.width,
        height: geometry.height,
    };
}

/**
 * Diagnostic: rails (rounded port-centre y values) used by both an out port and
 * an in port. Interleaving should leave this empty — if it does not, the offset
 * is too large for the node height and ports have clamped.
 */
export function sharedRails(geometry: PositionedGraph): number[] {
    const outs = new Set<number>();
    const ins = new Set<number>();
    for (const p of lens(geometry).ports) {
        const rail = Math.round(p.center.y * 10) / 10;
        (isOutPort(p.port, p.node.node) ? outs : ins).add(rail);
    }
    return [...outs].filter((y) => ins.has(y)).sort((a, b) => a - b);
}
