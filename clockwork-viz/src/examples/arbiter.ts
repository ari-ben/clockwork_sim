// ===========================================================================
// Step 5b — Arbiter "choking" example (priority policy).
//
// Contrast with bitonic: the topology is trivial (5 boxes) but the DATA is the
// point, and this is NOT a layered feed-forward graph — it has a right-to-left
// combinational feedback edge (the grant broadcast). It is the first example
// that stresses routing on an irregular topology.
//
// PURE TS. Reference only: examples/choking_arbiter_demo.py. The topology, the
// signal names, and the one cycle of values below are lifted from that demo's
// `--verbose` trace (priority policy, buffer-size=1). We do not call Python.
//
// THE PHENOMENON — coupled starvation. RootSource broadcasts to RequesterA and
// RequesterB but advances only after BOTH ACK. Under priority policy RequesterB
// keeps losing arbitration, so its 1-deep buffer fills and it asserts
// backpressure (ready_b=False). Because the source waits for both, a full B
// stalls the whole broadcast — RequesterA is starved even though ready_a=True
// and it has space. A is blocked by B's state, not its own.
//
// THE TRACE below is the full run (cycles 0-13). Press Play and watch the
// cycle repeat: RequesterB gets served, then loses arbitration under priority,
// its 1-deep buffer fills, it backpressures (handshake_b_ready=False), and the
// shared all-ack broadcast stalls — so RequesterA is starved too, even with
// handshake_a_ready=True. Then B wins, drains, recovers, and it happens again.
//
// This uses the existing CycleFrame / TraceSource types (values keyed by
// signal_name) — the SAME model the pipeline example uses. No new S8 machinery.
//
// WANTED LATER (see workflow/viz_steps.md Step 5b): the round-robin data-set on
// this same layout (fair alternation, both readys True) as the healthy
// contrast, so the two policies can be compared side by side.
// ===========================================================================

import type { GraphData, CycleFrame, TraceSource } from "../types";
import type { Example } from "./types";

const src = (line: number) => ({ file: "examples/choking_arbiter_demo.py", line });

// --- Authored placement. x = column (dataflow left→right), y = row. ----------
// RootSource | RequesterA/B | Arbiter. The grant edge runs Arbiter→Requesters,
// i.e. right→left, against this flow — that is the interesting routing case.
const COL = { root: 0, req: 260, arb: 560 };
const ROW = { a: 40, b: 220 };

const graph: GraphData = {
    nodes: [
        {
            id: "RootSource", label: "RootSource", class_name: "RootSource", parent_id: null,
            write_signal_names: ["broadcast_data", "handshake_a_valid", "handshake_b_valid"],
            read_signal_names: ["handshake_a_ready", "handshake_b_ready"],
            source_location: src(60), children: [],
            position: { x: COL.root, y: (ROW.a + ROW.b) / 2 },
        },
        {
            id: "RequesterA", label: "RequesterA", class_name: "Requester", parent_id: null,
            write_signal_names: ["requester_a_data", "requester_a_valid", "handshake_a_ready"],
            read_signal_names: ["broadcast_data", "handshake_a_valid", "arbiter_grant"],
            source_location: src(100), children: [],
            position: { x: COL.req, y: ROW.a },
        },
        {
            id: "RequesterB", label: "RequesterB", class_name: "Requester", parent_id: null,
            write_signal_names: ["requester_b_data", "requester_b_valid", "handshake_b_ready"],
            read_signal_names: ["broadcast_data", "handshake_b_valid", "arbiter_grant"],
            source_location: src(100), children: [],
            position: { x: COL.req, y: ROW.b },
        },
        {
            id: "Arbiter", label: "Arbiter", class_name: "Arbiter", parent_id: null,
            write_signal_names: ["arbiter_grant"],
            read_signal_names: ["requester_a_valid", "requester_a_data", "requester_b_valid", "requester_b_data"],
            source_location: src(140), children: [],
            position: { x: COL.arb, y: (ROW.a + ROW.b) / 2 },
        },
    ],
    edges: [
        // Broadcast + flow control: RootSource ↔ each Requester.
        { signal_name: "broadcast_data", writer_id: "RootSource", reader_ids: ["RequesterA", "RequesterB"], latency: 1, class_name: "Signal", source_location: src(70) },
        { signal_name: "handshake_a_valid", writer_id: "RootSource", reader_ids: ["RequesterA"], latency: 1, class_name: "Signal", source_location: src(71) },
        { signal_name: "handshake_b_valid", writer_id: "RootSource", reader_ids: ["RequesterB"], latency: 1, class_name: "Signal", source_location: src(72) },
        // Backpressure: Requester → RootSource (this is where ready=False lives).
        { signal_name: "handshake_a_ready", writer_id: "RequesterA", reader_ids: ["RootSource"], latency: 0, class_name: "Signal", source_location: src(73) },
        { signal_name: "handshake_b_ready", writer_id: "RequesterB", reader_ids: ["RootSource"], latency: 0, class_name: "Signal", source_location: src(74) },
        // Requests: Requester → Arbiter.
        { signal_name: "requester_a_data", writer_id: "RequesterA", reader_ids: ["Arbiter"], latency: 1, class_name: "Signal", source_location: src(110) },
        { signal_name: "requester_a_valid", writer_id: "RequesterA", reader_ids: ["Arbiter"], latency: 1, class_name: "Signal", source_location: src(111) },
        { signal_name: "requester_b_data", writer_id: "RequesterB", reader_ids: ["Arbiter"], latency: 1, class_name: "Signal", source_location: src(110) },
        { signal_name: "requester_b_valid", writer_id: "RequesterB", reader_ids: ["Arbiter"], latency: 1, class_name: "Signal", source_location: src(111) },
        // Grant broadcast: Arbiter → both Requesters. Combinational (latency 0),
        // and RIGHT-TO-LEFT against the dataflow — the routing stress case.
        { signal_name: "arbiter_grant", writer_id: "Arbiter", reader_ids: ["RequesterA", "RequesterB"], latency: 0, class_name: "Signal", source_location: src(150) },
    ],
};

class ArrayTrace implements TraceSource {
    constructor(private frames: CycleFrame[]) {}
    length(): number { return this.frames.length; }
    frame(cycle: number): CycleFrame | null { return this.frames[cycle] ?? null; }
}

// The full run: cycles 0-13 of `--policy=priority --buffer-size=1`, verbatim
// from the demo's verbose recorder (last write per signal per cycle). After
// cycle 13 everything has drained, so the trace stops there.
//
// The story, readable in handshake_b_ready and arbiter_grant:
//   0-1  both healthy, buffers filling
//   2    grant=1 (R1 wins); B loses, its 1-deep buffer fills → ready_b=False
//   2-4  B backpressuring; because RootSource waits for BOTH acks, A is also
//        starved (valid_a=False) even though ready_a=True — coupled starvation
//   5    grant=2 (B finally wins), drains → ready_b recovers
//   6-7  both healthy again
//   8    grant=1; B chokes again → ready_b=False (the cycle repeats)
//   11   grant=2, B recovers; 12-13 drain out
const frames: CycleFrame[] = [
    { cycle: 0, values: { broadcast_data: 10, handshake_a_valid: true, handshake_b_valid: true, handshake_a_ready: true, handshake_b_ready: true, requester_a_data: null, requester_a_valid: false, requester_b_data: null, requester_b_valid: false, arbiter_grant: null } },
    { cycle: 1, values: { broadcast_data: 20, handshake_a_valid: true, handshake_b_valid: true, handshake_a_ready: true, handshake_b_ready: true, requester_a_data: 10, requester_a_valid: true, requester_b_data: 10, requester_b_valid: true, arbiter_grant: null } },
    { cycle: 2, values: { broadcast_data: 30, handshake_a_valid: true, handshake_b_valid: true, handshake_a_ready: true, handshake_b_ready: false, requester_a_data: 20, requester_a_valid: true, requester_b_data: null, requester_b_valid: true, arbiter_grant: 1 } },
    { cycle: 3, values: { broadcast_data: null, handshake_a_valid: false, handshake_b_valid: null, handshake_a_ready: true, handshake_b_ready: false, requester_a_data: 30, requester_a_valid: true, requester_b_data: null, requester_b_valid: true, arbiter_grant: 1 } },
    { cycle: 4, values: { broadcast_data: null, handshake_a_valid: false, handshake_b_valid: null, handshake_a_ready: true, handshake_b_ready: false, requester_a_data: null, requester_a_valid: false, requester_b_data: null, requester_b_valid: true, arbiter_grant: 1 } },
    { cycle: 5, values: { broadcast_data: null, handshake_a_valid: false, handshake_b_valid: null, handshake_a_ready: true, handshake_b_ready: true, requester_a_data: null, requester_a_valid: false, requester_b_data: 20, requester_b_valid: true, arbiter_grant: 2 } },
    { cycle: 6, values: { broadcast_data: 40, handshake_a_valid: true, handshake_b_valid: true, handshake_a_ready: true, handshake_b_ready: true, requester_a_data: null, requester_a_valid: false, requester_b_data: 30, requester_b_valid: true, arbiter_grant: 2 } },
    { cycle: 7, values: { broadcast_data: 50, handshake_a_valid: true, handshake_b_valid: true, handshake_a_ready: true, handshake_b_ready: true, requester_a_data: 40, requester_a_valid: true, requester_b_data: 40, requester_b_valid: true, arbiter_grant: 2 } },
    { cycle: 8, values: { broadcast_data: 60, handshake_a_valid: true, handshake_b_valid: true, handshake_a_ready: true, handshake_b_ready: false, requester_a_data: 50, requester_a_valid: true, requester_b_data: null, requester_b_valid: true, arbiter_grant: 1 } },
    { cycle: 9, values: { broadcast_data: null, handshake_a_valid: false, handshake_b_valid: null, handshake_a_ready: true, handshake_b_ready: false, requester_a_data: 60, requester_a_valid: true, requester_b_data: null, requester_b_valid: true, arbiter_grant: 1 } },
    { cycle: 10, values: { broadcast_data: null, handshake_a_valid: false, handshake_b_valid: null, handshake_a_ready: true, handshake_b_ready: false, requester_a_data: null, requester_a_valid: false, requester_b_data: null, requester_b_valid: true, arbiter_grant: 1 } },
    { cycle: 11, values: { broadcast_data: null, handshake_a_valid: false, handshake_b_valid: null, handshake_a_ready: true, handshake_b_ready: true, requester_a_data: null, requester_a_valid: false, requester_b_data: 50, requester_b_valid: true, arbiter_grant: 2 } },
    { cycle: 12, values: { broadcast_data: null, handshake_a_valid: false, handshake_b_valid: false, handshake_a_ready: true, handshake_b_ready: true, requester_a_data: null, requester_a_valid: false, requester_b_data: 60, requester_b_valid: true, arbiter_grant: 2 } },
    { cycle: 13, values: { broadcast_data: null, handshake_a_valid: false, handshake_b_valid: false, handshake_a_ready: true, handshake_b_ready: true, requester_a_data: null, requester_a_valid: false, requester_b_data: null, requester_b_valid: false, arbiter_grant: 2 } },
];

const trace = new ArrayTrace(frames);

export const arbiterChokingExample: Example = {
    id: "arbiter-choking",
    title: "Arbiter (choking, priority)",
    blurb: "Coupled starvation: RequesterB backpressures and stalls the shared "
        + "broadcast, starving RequesterA. Play through the run to watch it repeat.",
    graph,
    trace,
};
