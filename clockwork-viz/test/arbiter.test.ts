// @vitest-environment node
// ===========================================================================
// Step 5b — arbiter choking example.
//
// Two things this example exists to do, both asserted here:
//  1. It ROUTES on an irregular (non-layered) topology — specifically the
//     right-to-left combinational grant feedback edge, which is the first case
//     that does not fit the feed-forward / rail-interleave assumption.
//  2. Its single frame IS the choke: B backpressuring, A ready-but-starved.
// ===========================================================================
import { describe, it, expect } from "vitest";
import { arbiterChokingExample } from "../src/examples/arbiter";
import { layoutWithElk } from "../src/elk-adapter";
import { routeWithMsagl } from "../src/msagl-adapter";
import { lens } from "../src/lens";

describe("arbiter choking example", () => {
    it("lays out all nodes and routes every edge (incl. the feedback edge)", async () => {
        const { geometry } = await layoutWithElk(arbiterChokingExample.graph);
        const routed = await routeWithMsagl(geometry);
        const l = lens(routed);

        expect(l.nodes.length).toBe(4);
        // 10 declared edges; fan-out (broadcast_data, arbiter_grant to 2 readers
        // each) expands, so at least 10 drawn.
        expect(l.edges.length).toBeGreaterThanOrEqual(10);
        for (const e of l.edges) {
            expect(e.points.length, `${e.id} should be routed`).toBeGreaterThanOrEqual(2);
        }
    });

    it("routes the grant feedback edge right-to-left", async () => {
        // The grant broadcast goes Arbiter -> Requesters, i.e. from the
        // right-most column back toward the middle. Assert the geometry
        // actually reflects that (source x > target x), which is the property
        // that makes this a non-layered routing case.
        const { geometry } = await layoutWithElk(arbiterChokingExample.graph);
        const routed = await routeWithMsagl(geometry);
        const l = lens(routed);

        const grantEdges = l.edges.filter((e) => e.edge.sourcePortId.includes("arbiter_grant")
            || e.source.node.id === "Arbiter");
        expect(grantEdges.length, "grant edge(s) present").toBeGreaterThan(0);
        for (const e of grantEdges) {
            expect(e.sourceNode.id).toBe("Arbiter");
            expect(["RequesterA", "RequesterB"]).toContain(e.targetNode.id);
            // right-to-left: arbiter sits right of the requesters
            expect(e.sourceNode.x).toBeGreaterThan(e.targetNode.x);
        }
    });

    it("plays a multi-cycle trace showing the serve/starve/recover cycle", async () => {
        const trace = arbiterChokingExample.trace!;
        expect(trace.length()).toBe(14); // cycles 0..13

        // Cycles 0-1: both healthy (B has space, no backpressure).
        expect(trace.frame(0)!.values.handshake_b_ready).toBe(true);
        expect(trace.frame(1)!.values.handshake_b_ready).toBe(true);

        // Cycle 2: priority hands the grant to R1; B starts losing and its
        // buffer fills → backpressure.
        expect(trace.frame(2)!.values.arbiter_grant).toBe(1);
        expect(trace.frame(2)!.values.handshake_b_ready).toBe(false);

        // Choke: while B backpressures, A is starved too — ready but not served
        // (coupled via the shared all-ack broadcast).
        expect(trace.frame(3)!.values.handshake_a_ready).toBe(true);
        expect(trace.frame(3)!.values.handshake_a_valid).toBe(false);

        // Cycle 5: grant flips to R2, B drains, backpressure clears.
        expect(trace.frame(5)!.values.arbiter_grant).toBe(2);
        expect(trace.frame(5)!.values.handshake_b_ready).toBe(true);

        // Cycle 8: it happens again — the repeating starvation cycle.
        expect(trace.frame(8)!.values.arbiter_grant).toBe(1);
        expect(trace.frame(8)!.values.handshake_b_ready).toBe(false);
    });
});
