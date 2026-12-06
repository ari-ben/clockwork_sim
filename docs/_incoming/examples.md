# Examples

The catalogue of examples to be built. Every entry here is intended for
implementation; none is speculative.

Status and priority are deliberately **not** recorded here. This document is the
list of what the examples are; the roadmap carries which are built, which are in
progress, and in what order.

## 1. Two Kinds of Example

Examples exist on both sides of the project, and the two sets are not the same.

| | Core library examples | Visualization examples |
| --- | --- | --- |
| Language | Python | TypeScript |
| What they exercise | modelling — modules, signals, latency, the cycle | rendering — layout, routing, animation |
| Written as | a model that runs and records | a graph that draws |
| Located | the examples package | `src/examples/`, the human-facing dropdown |

An example may exist on one side and not the other. Bitonic sort is the case in
point: it is implemented in the standalone TypeScript renderer, where it serves
as both an excellent demonstration and a layout stress test, and has not yet
been implemented as a core library example.

A second, separate registry is **planned** on the visualization side: the frozen
contract graphs used for visual regression. Those would not be examples —
examples grow and change freely, whereas a test case is frozen because changing
it invalidates a screenshot baseline. Both are graph data and both render
through the same entry point, but a human browsing the example dropdown should
not see them.

Not yet built. Today there is one registry, `src/examples/`, described in § 3.
See `testing.md` § 4.3 for what the frozen registry is for and what else has to
be frozen alongside it.

<!-- SRC: clockwork_examples_roadmap.md; viz_steps.md Step 5, 7; worklog V5.13 -->

## 2. Core Library Examples

### 2.1 Dataflow and compute

- **DFG expression evaluator** — operators as modules, operands as signals.
  Latency-0 edges; nodes either stateless (a pure function) or stateful (an
  accumulator).
- **DFG with conditional select** — muxing as the hardware equivalent of
  branching. Both paths compute simultaneously and the select signal picks which
  result propagates. Chains into priority encoders, ALU output muxes and
  speculative execution.
- **Systolic array** — matrix multiply over a grid of MAC units, with data
  wavefronts flowing diagonally.
- **FIR filter** — a chain of multiply-accumulate modules with delayed taps.

### 2.2 Sorting networks

- **Bitonic sort** — a fixed topology of compare-and-swap modules in the
  characteristic butterfly pattern. The topology *is* the proof of correctness;
  colour-code values by magnitude and watch them sort.
- **Batcher's odd-even mergesort** — side by side with bitonic, comparator count
  against depth is the standard teaching moment.
- **Odd-even merge sort** — a different wiring pattern over the same
  compare-and-swap building block. Placed beside bitonic to compare depth
  (latency) against width (area).

### 2.3 Algorithms

- **Carry-lookahead adder** — tree-structured generate/propagate. Ripple-carry
  is a chain, CLA is a tree; shows why logarithmic depth matters. Highlights the
  fast paths against the slow ripple, and tree geometry against a linear chain.
- **Wallace tree / Dadda multiplier** — partial-product reduction. An array
  multiplier is a grid, a Wallace tree an irregular tree of compressors. Makes
  the silicon-area against speed trade-off visceral.
- **Lock-free queue (Michael-Scott)** — the standard CPU-to-NIC ring buffer.
  Split head and tail pointers, the ABA problem visible in traces,
  producer/consumer races visible as pointer-chase patterns.
- **Read-copy-update** — grace-period detection and quiescent states. The
  hardware analogue is TLB shootdown and cache coherency; "when is it safe to
  free?" as a global state machine visible across cores.
- **B-tree traversal engine** — a pointer-chasing accelerator where each node
  fetch triggers the next, exposing memory latency directly. Latency hiding by
  prefetch and node caching — the memory wall made visible.
- **Conservative against optimistic parallel discrete event simulation** — the
  simulation infrastructure turned inward, showing why Clockwork uses
  conservative scheduling rather than optimistic (Time Warp).

### 2.4 Hardware cells

- **Content-addressable memory** — parallel match lines with a priority encoder
  for multiple hits. A classic structure with no software equivalent: every row
  is active at once and the match lines light up.
- **SRAM cell** — the 6T structure: two cross-coupled inverters and two access
  transistors, with wordline and bitlines.
- **SRAM array** — with decoder and sense amplifier.
- **SR D latch** — level-sensitive, transparent when enabled. The racing demo:
  the output follows the input continuously while the latch is open.
- **Flip-flops** — edge-triggered D, T and JK, in master-slave or edge-triggered
  topology.
- **Shift register** — a chain of D flip-flops; serial-in-serial-out against
  parallel-out.
- **Counters** — a ripple counter (a chain of T flip-flops, the clock rippling
  through) against a synchronous counter (all bits toggling on the same edge,
  with logic deciding which flip).
- **Multiplexer** — 2:1, 4:1 and tree-structured. The selector is a control
  signal; grey out unselected inputs to visualise the wasted compute.

### 2.5 Pipeline management

- **Configurable latency** — one three-stage pipeline, A → B → C, run at
  latency 0, 1 and 3 with the module code untouched. It demonstrates three
  things:

  - *Reversibility at latency > 0.* The activation order of stages may change
    without changing propagation. If A produces at cycle N, B consumes at N+1
    for latency 1, whether A runs before B or after.
  - *Forced order at latency 0.* Activation order is forced, so that
    zero-latency data propagates within the cycle: A must run before B for B to
    see A's value at cycle N.
  - *Collapse and stretch.* Latency between stages is a parameter, not a
    property of the modules, so a pipeline can be collapsed to combinational or
    stretched across more cycles and the timing effect observed — without
    rewriting a module.

  A flag reverses the module names, and therefore their sort order, which is
  what makes the first two visible.

- **Stall entry and drain** — an upstream stall, with the pipeline draining its
  remaining work.
- **Back-pressure stage by stage** — a ready/valid handshake propagating
  backward.
- **Freeze all** — a global stall signal holding every stage simultaneously.

### 2.6 Pipelines and processors

- **Simple RISC pipeline** — fetch, decode, execute, writeback, showing RAW
  hazards, stalls and forwarding.
- **Tomasulo's algorithm** — reservation stations, wakeup broadcast on the CDB,
  writeback broadcast, reorder buffer, and the issue/dispatch/complete/retire
  sequence. The showcase for entity tracking: instruction to micro-ops to
  reservation-station entries to reorder-buffer entries.
- **Scoreboard** — simpler than Tomasulo and a good stepping stone; the simple
  pipeline extended for minimal instruction-level parallelism.

### 2.7 Network and communication

- **Round-robin arbiter** — with weights and dynamic priority, where a writer is
  low priority to the cache until its buffer passes a high-watermark, at which
  point priority escalates.
- **Crossbar switch** — N inputs by M outputs with arbitration and routing, and
  as a basis for multi-stage interconnects.
- **Ring buffer / FIFO** — producer and consumer with backpressure over a
  ready/valid handshake. A data-structure visualization: head and tail pointers,
  wrap-around, full and empty conditions.
- **Network-on-chip router** — input buffers, routing logic, crossbar and output
  ports. The building block for the mesh examples.
- **Mesh, dimension-ordered routing** — X then Y, deadlock-free by construction.
- **Mesh, virtual channels** — adaptive routing restored, with an escape virtual
  channel breaking the circular dependency.
- **Mesh, naive routing with deadlock** — stimulus crafted to create a circular
  buffer dependency. The visualization freezes, which is what makes the deadlock
  visible.

### 2.8 Networking — NIC

- **Receive path** — PHY, MAC, parser, classifier (RSS hash and flow steering),
  DMA engine, host ring buffer.
- **Transmit path** — host ring buffer, DMA engine, segmentation, MAC, PHY.

Three things these exercise: ring buffers as data-structure visualizations; the
classifier as a fan-out decision point, demonstrating signal routing by packet
content; and DMA as the boundary between device and host memory, with different
clock domains and address spaces.

### 2.9 Memory

- **Cache controller** — a MESI or MOESI state machine, tag lookup, data array
  and bus interface, showing hit, miss and eviction flows.
- **Memory controller** — request queuing, bank interleaving and refresh
  scheduling, showing bank conflicts and reordering.
- **Coherency** — snoop, ownership, invalidation and flush, over a few cores and
  a shared directory on a mesh. False sharing appears as a performance pathology.

### 2.10 Memory — virtualization

- **Guest-to-host address translation** — the full nested walk: a guest virtual
  address, a four-level guest walk, each guest level requiring its own four-level
  host walk, up to 24 memory accesses for one translation. The fast path (a TLB
  hit, one cycle) against the slow path (recursive walks, dozens of cycles).
- **MMU and TLB modelling** — the TLB as a cache of translations, with ASID and
  VPID tags showing why context switches are expensive without them.
- **Page walk with varying page sizes** — how large pages skip levels, so a
  visually shorter path means fewer memory accesses.
- **Nested-paging violations** — a guest accesses a page the hypervisor has not
  mapped, the hardware exits to the hypervisor, the hypervisor allocates and
  updates the tables, and the guest resumes. The MMU detects the violation, a
  signal crosses the guest/hypervisor boundary, the hypervisor responds and the
  walk retries: a clean translation flow suddenly detouring through a completely
  different part of the machine.

### 2.11 Algorithmic

- **Hardware prefix sum** — a tree of adders with logarithmic depth, used
  throughout GPUs for stream compaction, scan operations and address generation.
  The tree structure is the algorithm.
- **CRC computation** — a linear-feedback shift register with XOR taps. Data
  shifts through, the taps sit at specific positions, and the CRC emerges at the
  end.
- **AES round** — SubBytes, ShiftRows, MixColumns and AddRoundKey as a four-stage
  pipeline, each stage a module with a distinct transformation. Chain rounds for
  full AES.
- **Huffman encoder** — tree traversal in hardware with a priority queue. Symbol
  frequencies drive tree construction, then encoding becomes a tree-path lookup.
- **Bloom filter** — parallel hash functions feeding a bit array. Insertion sets
  bits, query checks them with a possible false positive, and the false-positive
  rate rises as the filter fills. Simple modules with fan-out from the input to
  several hash units.

<!-- SRC: clockwork_examples_roadmap.md § Examples -->

### 2.12 How core examples are built and run

Each is a runnable command-line program: `typer` for options, `rich` for
output, a `main()` entry point, and its parameters exposed as documented flags —
latency, arbitration policy, buffer size, verbosity. Running one with different
options is a parameterised integration test a reader can also follow.

Two shared conventions:

- A model is assembled by a **top-level class** owning the `Simulation`, which
  constructs the clock, the signals and the modules, and exposes a `run()`.
- `utils.py` holds helpers common to the examples — currently logging setup,
  attaching a stdout handler to the `clockwork` logger, idempotently.

<!-- SRC: ref-core-examples/; worklog.md § 6 (V4.1, V4.5) -->

## 3. Visualization Examples

Human-facing examples in the renderer's dropdown, each a graph rendered through
the common entry point. Five are registered, in dropdown order: `pipeline`,
`bitonic`, `bitonic-flat`, `arbiter-choking`, `flat`.

- **Pipeline** — the collapsible pipeline: collapsing means configuring the
  delay between stages to zero, so the same model draws as a multi-cycle
  pipeline or as a single combinational stage.
- **Bitonic sort** — the layout stress test. Authored placement on a grid with
  MSAGL routing and rail interleaving, and the case that drove most of the
  geometry work.
- **Choking arbiter** — the counterpart to bitonic: a trivial topology of five
  boxes where the data is the whole point. Backpressure and coupled starvation,
  with requesters holding internal buffers that fill and drain. It is the
  concrete driver for requirement S8.
- **Bitonic flat** — the same network without compound nodes, kept alongside
  the compound version so the two layouts can be compared.
- **Flat** — a three-node producer/worker/sink graph, the smallest case.

<!-- SRC: viz_steps.md Step 5, Step 5b, Step 7; viz src/examples/ -->

## 4. Larger Proposals

Two entries from the catalogue are larger than an example and may become
features in their own right.

### 4.1 Expression evaluator

A layer that lets a user write a Python expression and generates the modules and
signals from it — `y = (a + b) * (c - d)` creating input signals, an adder, a
subtractor, a multiplier, the intermediate signals and an output. Feasible
through operator overloading on a bit-vector class that records the computation
graph during construction, then materializes it into modules and signals. Values
are two-valued for now, with no high-impedance or unknown states.

This is a DSL layer over Clockwork, in the spirit of MyHDL or Amaranth.

Open: how deep it goes — combinational expressions only, or sequential
constructs (registers, state machines) as well; whether it composes with
hand-built modules, such as an auto-generated datapath driven by a hand-written
controller; and whether it is a separate layer emitting core primitives or is
integrated into the core.

### 4.2 Control flow in hardware

Hardware has no `if`/`else` — it has enable and disable signals on blocks that
are always present. The example shows every block present in the topology at all
times, control signals from a decoder or state machine enabling and disabling
blocks per cycle, disabled blocks greyed out and enabled ones active, and data
flowing through the enabled path while being gated on the disabled one.

This connects directly to the conditional-select example: the "else" path still
computes, its result is simply unused. The visualization makes the waste
visible, which is what teaches why hardware predication and speculative
execution exist.

Open: whether this needs a first-class enable/disable mechanism on modules, or
is purely user logic with a valid signal. The answer decides whether this is an
example or a core feature.

<!-- SRC: clockwork_examples_roadmap.md § Magical Expression Evaluator, § Control Flow in Hardware, § Open Questions -->

## 5. Open Questions

1. **Expression evaluator scope** — combinational only or sequential too; a
   separate DSL layer or integrated into the core. See § 4.1.
2. **Control-flow modelling** — a first-class enable/disable mechanism on
   modules, or purely user logic with a valid signal. See § 4.2.
3. **Multi-stage interconnects** — the intended topology for the crossbar
   layered example: Clos network, Beneš network, or fat tree.

<!-- SRC: clockwork_examples_roadmap.md § Open Questions -->
