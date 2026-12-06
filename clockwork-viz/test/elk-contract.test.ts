// @vitest-environment node
// ===========================================================================
// ELK COORDINATE CONTRACT
//
// Purpose: pin down what elkjs actually does, so our renderer can trust it.
// This tests the LIBRARY, not our code. No D3, no DOM, no browser.
//
// THE CONTRACT (established by these tests):
//
//   1. NODE coordinates are PARENT-relative.
//        A child's x/y is measured inside its parent's box.
//
//   2. EDGE coordinates are relative to the LOWEST COMMON ANCESTOR (LCA)
//      of the edge's two endpoints -- REGARDLESS of which container the
//      edge was *declared* in.
//
//   3. A wire attaches at the port's OUTER FACE:
//        EAST out-port: node.x + port.x + PORT_SIZE
//        WEST in-port:  node.x + port.x        (port.x is negative)
//
// Consequence for the renderer:
//   draw each edge with the ABSOLUTE offset of its LCA -- at whatever depth
//   that LCA sits. "Parent or root" is NOT sufficient (see CASE 0).
// ===========================================================================
import { describe, it, expect } from "vitest";
import ELK from "elkjs/lib/elk.bundled.js";
import type {
    ElkNode,
    ElkPort,
    ElkExtendedEdge,
    ElkEdgeSection,
    ElkPoint,
} from "elkjs/lib/elk-api";

const elk = new ELK();

const W = 150; // leaf width
const H = 56;  // leaf height
const P = 8;   // port size

// --- builders --------------------------------------------------------------

function leaf(id: string, outs: string[] = [], ins: string[] = []): ElkNode {
    const ports: ElkPort[] = [
        ...outs.map((s) => ({
            id: `${id}::out::${s}`,
            width: P,
            height: P,
            layoutOptions: { "elk.port.side": "EAST" },
        })),
        ...ins.map((s) => ({
            id: `${id}::in::${s}`,
            width: P,
            height: P,
            layoutOptions: { "elk.port.side": "WEST" },
        })),
    ];
    return {
        id,
        width: W,
        height: H,
        layoutOptions: { "elk.portConstraints": "FIXED_SIDE" },
        ports,
    };
}

function compound(
    id: string,
    children: ElkNode[],
    edges: ElkExtendedEdge[] = [],
): ElkNode {
    return {
        id,
        layoutOptions: {
            "elk.algorithm": "layered",
            "elk.direction": "RIGHT",
            "elk.padding": "[top=36,left=16,bottom=16,right=16]",
        },
        children,
        edges,
    };
}

function edge(id: string, fromPort: string, toPort: string): ElkExtendedEdge {
    return { id, sources: [fromPort], targets: [toPort] };
}

function root(children: ElkNode[], edges: ElkExtendedEdge[] = []): ElkNode {
    return {
        id: "root",
        layoutOptions: {
            "elk.algorithm": "layered",
            "elk.direction": "RIGHT",
            "elk.edgeRouting": "ORTHOGONAL",
            "elk.hierarchyHandling": "INCLUDE_CHILDREN",
        },
        children,
        edges,
    };
}

// --- navigation ------------------------------------------------------------

function tryFindNode(node: ElkNode, id: string): ElkNode | null {
    for (const c of node.children ?? []) {
        if (c.id === id) return c;
        const hit = tryFindNode(c, id);
        if (hit) return hit;
    }
    return null;
}

function findNode(node: ElkNode, id: string): ElkNode {
    const hit = tryFindNode(node, id);
    if (!hit) throw new Error(`node not found: ${id}`);
    return hit;
}

/** Absolute position of a node = sum of its ancestors' x/y. */
function absPos(rootNode: ElkNode, id: string): ElkPoint {
    function walk(nodes: ElkNode[], ox: number, oy: number): ElkPoint | null {
        for (const n of nodes) {
            const nx = ox + (n.x ?? 0);
            const ny = oy + (n.y ?? 0);
            if (n.id === id) return { x: nx, y: ny };
            const hit = walk(n.children ?? [], nx, ny);
            if (hit) return hit;
        }
        return null;
    }
    const hit = walk(rootNode.children ?? [], 0, 0);
    if (!hit) throw new Error(`node not found: ${id}`);
    return hit;
}

interface FoundEdge {
    edge: ElkExtendedEdge;
    /** id of the node whose .edges array holds it, or "root". */
    container: string;
}

function findEdge(rootNode: ElkNode, id: string): FoundEdge {
    for (const e of rootNode.edges ?? []) {
        if (e.id === id) return { edge: e, container: "root" };
    }
    function walk(nodes: ElkNode[]): FoundEdge | null {
        for (const n of nodes) {
            for (const e of n.edges ?? []) {
                if (e.id === id) return { edge: e, container: n.id };
            }
            const hit = walk(n.children ?? []);
            if (hit) return hit;
        }
        return null;
    }
    const hit = walk(rootNode.children ?? []);
    if (!hit) throw new Error(`edge not found: ${id}`);
    return hit;
}

/** The routed section of an edge. Throws if ELK produced no route. */
function section(e: ElkExtendedEdge): ElkEdgeSection {
    const s = e.sections?.[0];
    if (!s) throw new Error(`edge ${e.id} has no routed section`);
    return s;
}

// --- expected geometry -----------------------------------------------------

function findPort(layout: ElkNode, nodeId: string, dir: "in" | "out"): ElkPort {
    const n = findNode(layout, nodeId);
    const port = n.ports?.find((p) => p.id.includes(`::${dir}::`));
    if (!port) throw new Error(`${dir}-port not found on ${nodeId}`);
    return port;
}

/** Origin of a coordinate space: a node's absolute pos, or (0,0) for root. */
function spaceOrigin(layout: ElkNode, space: string): ElkPoint {
    return space === "root" ? { x: 0, y: 0 } : absPos(layout, space);
}

/** Where an EAST out-port's wire attaches, expressed in `space` coords. */
function expectedOutPoint(layout: ElkNode, nodeId: string, space: string): ElkPoint {
    const port = findPort(layout, nodeId, "out");
    const abs = absPos(layout, nodeId);
    const o = spaceOrigin(layout, space);
    return {
        x: abs.x - o.x + (port.x ?? 0) + P,
        y: abs.y - o.y + (port.y ?? 0) + P / 2,
    };
}

/** Where a WEST in-port's wire attaches, in `space` coords. (port.x is negative.) */
function expectedInPoint(layout: ElkNode, nodeId: string, space: string): ElkPoint {
    const port = findPort(layout, nodeId, "in");
    const abs = absPos(layout, nodeId);
    const o = spaceOrigin(layout, space);
    return {
        x: abs.x - o.x + (port.x ?? 0),
        y: abs.y - o.y + (port.y ?? 0) + P / 2,
    };
}

const near = (a: number, b: number, tol = 1.5): boolean => Math.abs(a - b) <= tol;

// ===========================================================================
// CASE 1 — intra-compound edge.  LCA = parent.
//   This is the bug we hit: coords are parent-relative, but we drew at (0,0).
// ===========================================================================

describe("CASE 1 — intra-compound edge (LCA = parent)", () => {
    const build = (declareAt: "root" | "parent"): ElkNode => {
        const e = edge("e1", "p.a::out::s", "p.b::in::s");
        return root(
            [
                compound(
                    "p",
                    [leaf("p.a", ["s"]), leaf("p.b", [], ["s"])],
                    declareAt === "parent" ? [e] : [],
                ),
            ],
            declareAt === "root" ? [e] : [],
        );
    };

    it("coords are PARENT-relative even when the edge is declared at root", async () => {
        const L = await elk.layout(build("root"));
        const found = findEdge(L, "e1");
        const sec = section(found.edge);

        expect(found.container).toBe("root"); // ELK does NOT relocate it

        expect(near(sec.startPoint.x, expectedOutPoint(L, "p.a", "p").x)).toBe(true);
        expect(near(sec.startPoint.x, expectedOutPoint(L, "p.a", "root").x)).toBe(false);
    });

    it("coords are PARENT-relative when declared at the LCA", async () => {
        const L = await elk.layout(build("parent"));
        const found = findEdge(L, "e1");
        const sec = section(found.edge);

        expect(found.container).toBe("p");
        expect(near(sec.startPoint.x, expectedOutPoint(L, "p.a", "p").x)).toBe(true);
        expect(near(sec.endPoint.x, expectedInPoint(L, "p.b", "p").x)).toBe(true);
    });

    it("declaring at root vs LCA yields IDENTICAL coordinates", async () => {
        const A = await elk.layout(build("root"));
        const B = await elk.layout(build("parent"));
        expect(section(findEdge(A, "e1").edge).startPoint).toEqual(
            section(findEdge(B, "e1").edge).startPoint,
        );
        expect(section(findEdge(A, "e1").edge).endPoint).toEqual(
            section(findEdge(B, "e1").edge).endPoint,
        );
    });
});

// ===========================================================================
// CASES 2 & 3 — edge crosses a compound boundary.  LCA = root.
//   These are the edges that already render correctly today.
// ===========================================================================

describe("CASE 2 — inner -> outer (LCA = root)", () => {
    it("coords are ROOT-relative", async () => {
        const L = await elk.layout(
            root(
                [compound("p", [leaf("p.a", ["s"])]), leaf("out", [], ["s"])],
                [edge("e1", "p.a::out::s", "out::in::s")],
            ),
        );
        const sec = section(findEdge(L, "e1").edge);
        expect(near(sec.startPoint.x, expectedOutPoint(L, "p.a", "root").x)).toBe(true);
        expect(near(sec.startPoint.x, expectedOutPoint(L, "p.a", "p").x)).toBe(false);
    });
});

describe("CASE 3 — outer -> inner (LCA = root)", () => {
    it("coords are ROOT-relative", async () => {
        const L = await elk.layout(
            root(
                [leaf("out", ["s"]), compound("p", [leaf("p.b", [], ["s"])])],
                [edge("e1", "out::out::s", "p.b::in::s")],
            ),
        );
        const sec = section(findEdge(L, "e1").edge);
        expect(near(sec.startPoint.x, expectedOutPoint(L, "out", "root").x)).toBe(true);
        expect(near(sec.endPoint.x, expectedInPoint(L, "p.b", "root").x)).toBe(true);
    });
});

// ===========================================================================
// CASES 4 & 5 — across two sibling compounds.  LCA = root.
// ===========================================================================

describe("CASE 4 — sibling compounds, inner -> inner (LCA = root)", () => {
    it("coords are ROOT-relative", async () => {
        const L = await elk.layout(
            root(
                [
                    compound("p1", [leaf("p1.a", ["s"])]),
                    compound("p2", [leaf("p2.b", [], ["s"])]),
                ],
                [edge("e1", "p1.a::out::s", "p2.b::in::s")],
            ),
        );
        const sec = section(findEdge(L, "e1").edge);
        expect(near(sec.startPoint.x, expectedOutPoint(L, "p1.a", "root").x)).toBe(true);
        expect(near(sec.endPoint.x, expectedInPoint(L, "p2.b", "root").x)).toBe(true);
    });
});

describe("CASE 5 — sibling compounds, reversed (back-edge)", () => {
    it("still routes, with ROOT-relative coords", async () => {
        const L = await elk.layout(
            root(
                [
                    compound("p1", [leaf("p1.a", [], ["s"])]),
                    compound("p2", [leaf("p2.b", ["s"])]),
                ],
                [edge("e1", "p2.b::out::s", "p1.a::in::s")],
            ),
        );
        const sec = section(findEdge(L, "e1").edge);
        expect(near(sec.startPoint.x, expectedOutPoint(L, "p2.b", "root").x)).toBe(true);
        expect(near(sec.endPoint.x, expectedInPoint(L, "p1.a", "root").x)).toBe(true);
    });
});

// ===========================================================================
// CASE 6 — SELF-LOOP on a leaf.  LCA = the node's PARENT (not the node).
//   ELK routes it around the node with bend points. Nothing is dropped.
// ===========================================================================

describe("CASE 6 — self-loop on a leaf", () => {
    const build = (): ElkNode =>
        root([
            compound(
                "p",
                [leaf("p.a", ["s"], ["s"])], // both an out-port and an in-port
                [edge("e1", "p.a::out::s", "p.a::in::s")],
            ),
        ]);

    it("ELK produces a real route (does not silently drop it)", async () => {
        const L = await elk.layout(build());
        const sec = section(findEdge(L, "e1").edge); // throws if no section
        expect(sec.bendPoints?.length ?? 0).toBeGreaterThan(0); // wraps around the node
    });

    it("coords are PARENT-relative", async () => {
        const L = await elk.layout(build());
        const sec = section(findEdge(L, "e1").edge);
        expect(near(sec.startPoint.x, expectedOutPoint(L, "p.a", "p").x)).toBe(true);
        expect(near(sec.endPoint.x, expectedInPoint(L, "p.a", "p").x)).toBe(true);
    });
});

// ===========================================================================
// CASE 7 — SELF-LOOP on a compound node.  LCA = root.
// ===========================================================================

describe("CASE 7 — self-loop on a compound", () => {
    it("ELK routes it", async () => {
        const p = compound("p", [leaf("p.a")]);
        p.ports = [
            { id: "p::out::s", width: P, height: P, layoutOptions: { "elk.port.side": "EAST" } },
            { id: "p::in::s", width: P, height: P, layoutOptions: { "elk.port.side": "WEST" } },
        ];
        p.layoutOptions = { ...p.layoutOptions, "elk.portConstraints": "FIXED_SIDE" };

        const L = await elk.layout(root([p], [edge("e1", "p::out::s", "p::in::s")]));
        const sec = section(findEdge(L, "e1").edge);
        expect(sec.bendPoints?.length ?? 0).toBeGreaterThan(0);
    });
});

// ===========================================================================
// CASE 0 — DEEP NESTING.  LCA is TWO levels down (p.q), not root, not p.
//   This case kills any "parent or root" shortcut.
// ===========================================================================

describe("CASE 0 — deep nesting, LCA two levels down", () => {
    it("coords are relative to the LCA (p.q) -- not to p, not to root", async () => {
        const inner = compound(
            "p.q",
            [leaf("p.q.a", ["s"]), leaf("p.q.b", [], ["s"])],
            [edge("e1", "p.q.a::out::s", "p.q.b::in::s")],
        );
        const L = await elk.layout(root([compound("p", [inner])]));

        const found = findEdge(L, "e1");
        expect(found.container).toBe("p.q");

        const sec = section(found.edge);
        expect(near(sec.startPoint.x, expectedOutPoint(L, "p.q.a", "p.q").x)).toBe(true);
        expect(near(sec.startPoint.x, expectedOutPoint(L, "p.q.a", "p").x)).toBe(false);
        expect(near(sec.startPoint.x, expectedOutPoint(L, "p.q.a", "root").x)).toBe(false);
    });
});

// ===========================================================================
// NODE COORDINATES — parent-relative.
// ===========================================================================

describe("node coordinates are PARENT-relative", () => {
    it("a child's x/y is measured inside its parent", async () => {
        const L = await elk.layout(
            root([
                compound(
                    "p",
                    [leaf("p.a", ["s"]), leaf("p.b", [], ["s"])],
                    [edge("e1", "p.a::out::s", "p.b::in::s")],
                ),
            ]),
        );
        const p = findNode(L, "p");
        const a = findNode(L, "p.a");

        expect(a.x ?? 0).toBeLessThan(p.width ?? 0); // a sits inside p
        expect(absPos(L, "p.a").x).toBe((p.x ?? 0) + (a.x ?? 0));
    });
});
