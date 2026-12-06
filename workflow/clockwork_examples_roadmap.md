# Clockwork — Examples Roadmap

## Recorder to Pandas DataFrames and Their Usage

1. **Primary dimensions** (always present): sys-clock tick number, module source, signal source.
2. **User-added key-value pairs**: the Recorder preserves arbitrary `key: value` pairs attached to events. Users can add domain-specific keys (e.g., instruction ID, micro-op ID, packet ID) during simulation. Post-simulation, user code can promote these into proper relational keys and foreign keys for entity tracking. Example: CPU instruction #7 spawns micro-ops #7.0, #7.1, #7.2 — each event carries the relevant IDs, and analysis code can build the entity tree from them.
3. **Separation of concerns**: Recorder collects `list[Record]` with zero pandas dependency. Conversion to DataFrames is a separate trace utility layer. This keeps simulation infrastructure testable independently from analysis tooling.
4. **Traceback to Python elements**: each Record can carry a reference to the Python element (Module, Signal) that produced it, and optionally the source file and line of code. Useful for Jupyter click-to-source navigation. Design TBD: always-on for element references, opt-in for stack capture (expensive).

---

## Examples

### Dataflow / Compute

1. **DFG expression evaluator** — operators as modules, operands as signals. Edges `lat=0` (combinational), nodes can be stateless (pure function) or stateful (accumulators).
2. **DFG with conditional select** — introduce muxing as the hardware equivalent of branching. Both paths compute simultaneously; the select signal picks which result to propagate. Chains into priority encoders, ALU output muxes, and speculative execution.
3. **Systolic array** — matrix multiply with a grid of MAC units. Data wavefronts flow diagonally through the array. Visually striking.
4. **FIR filter** — chain of multiply-accumulate modules with delayed taps.

### Magical Expression Evaluator

> **Open question**: Can we create classes for HW n-bit values (0/1 only, no Z/X for now) with operator overloads, so the user writes a Python expression and we auto-generate modules and signals from it?

This would be a DSL layer on top of Clockwork — similar in spirit to how MyHDL or Amaranth let you write Python that describes hardware. The expression `y = (a + b) * (c - d)` would automatically create: two input signals (`a`, `b`, `c`, `d`), an adder module, a subtractor module, a multiplier module, intermediate signals, and an output signal `y`. Feasible with Python operator overloading on a custom `HWBits` class that records the computation graph during construction, then materializes it into Clockwork modules and signals.

Key design questions:

- How deep does this go? Just combinational expressions, or also sequential (registers, FSMs)?
- Does it compose with manually-built modules (e.g., auto-generated datapath + hand-written controller)?
- Is it a separate layer that emits Clockwork primitives, or integrated into the core?

### Control Flow in Hardware

> **Open question**: How to model control flow flattened into a static hardware layout?

Hardware doesn't have `if/else` — it has enable/disable signals on always-present blocks. A Clockwork example would show:

- All blocks exist in the topology at all times
- Control signals (from a decoder or FSM) enable/disable specific blocks per cycle
- Disabled blocks are grayed out in visualization, enabled ones are active
- Data flows through the enabled path, is gated on the disabled path

This directly connects to the conditional select (mux) example — the "else" path still computes, you just don't use its result. Visualization makes the "waste" visible, teaching why hardware predication and speculative execution exist.

### Sorting Networks

1. **Bitonic sort** — fixed topology of compare-and-swap modules with the characteristic butterfly pattern. Topology *is* the proof of correctness. Color-code values by magnitude and watch them sort.
2. **Batcher's odd-even mergesort** — Side-by-side comparison to Bitonic sort, of comparator count vs depth is the standard teaching moment.
3. **Odd-even merge sort** — different wiring pattern, same compare-and-swap building block. Place side by side with bitonic to compare depth (latency) vs width (area).

### More Algos

1. **Carry-lookahead adder (CLA)** — Tree-structured generate/propagate. Ripple-carry is a chain; CLA is a tree. Your framework can show why logarithmic depth matters.Highlight the "fast" paths vs slow ripple; tree geometry vs linear chain.
2. **Wallace tree / Dadda multiplier** — Partial product reduction tree. Array multiplier is grid; Wallace tree is irregular tree of compressors. Density comparison: silicon area vs speed tradeoff made visceral.
3. **Lock-free queue (Michael-Scott)** — the standard CPU-to-NIC ring buffer structure. Split head/tail pointers, ABA problem visible in traces. Producer/consumer race conditions visible as pointer chase patterns.
4. **Read-copy-update (RCU)** — Grace-period detection, quiescent states. Linux kernel's favorite; hardware analog in TLB shootdown, cache coherency. "When is it safe to free?" — global state machine visible across cores.
5. **B-tree traversal engine** — Pointer-chasing accelerator. Each node fetch triggers next; memory latency exposed directly. Latency hiding via prefetch, node caching — the "memory wall" made visible.
6. **Conservative vs optimistic parallel discrete event simulation**? — Your own simulation infrastructure, turned inward. Show why Clockwork uses conservative (no lookahead) vs optimistic (Time Warp) alternatives. Meta, but powerful: students see why their simulator behaves as it does.

### Hardware Cells Examples

1. **Content-addressable memory (CAM)** — Parallel match lines, priority encoder for multiple hits. Classic hardware structure with no software equivalent. Show the "parallel search" — all rows active simultaneously, match lines lighting up.
2. **SRAM Cell** — 6T structure: Two cross-coupled inverters (4 transistors) + two access transistors. Components: Inverter pair, Access transistors, Wordline, Bitlines.
3. **SRAM array** — with decoder and sense amp.
4. **SR D latch** — Level-sensitive, transparent when enabled. The "racing" demo: output follows input continuously while open.
5. **Flip-flops** — Edge-triggered: D (data), T (toggle), JK (universal). Master-slave or edge-triggered topology.
6. **Shift register** — Chain of D-flops. Serial-in-serial-out vs parallel-out.
7. **Counters** — Ripple counter (chain of T-flops, clock ripples through) vs synchronous counter (all bits toggle on same clock edge, logic determines which flip).
8. **Multiplexer** — 2:1, 4:1, tree-structured. Selector as control signal; gray-out unselected inputs to visualize "wasted" compute.

### Pipeline Management

*Already discussed in architecture design:*

1. **Stall entry + drain** — upstream stalls, pipeline drains remaining work.
2. **Back-pressure stage by stage** — ready/valid handshake propagating backward.
3. **Freeze all** — global stall signal, all stages hold state simultaneously.

### Pipeline / Processor

1. **Simple RISC pipeline** — fetch → decode → execute → writeback. Show data hazards (RAW), stalls, and forwarding/bypass.
2. **Tomasulo's algorithm** — reservation stations, wakeup broadcast (CDB), writeback broadcast, ROB, issue/dispatch/complete/retire. Entity tracking showcase: instruction → micro-ops → RS entries → ROB entries.
3. **Scoreboard** — simpler than Tomasulo, extension of the simple pipeline for minimal ILP. Good stepping stone.

### Network / Communication

1. **Round-robin arbiter** — extend existing demo with weights, and dynamic priority (e.g., writer is low priority to cache until its buffer high-watermark is hit, then priority escalates).
2. **Crossbar switch** — N inputs × M outputs with arbitration and routing. Can also model multi-stage interconnects (e.g., Clos network or Beneš network — *this is likely what was meant by "layers where each layer chooses one node from the next layer for routing"*).
3. **Ring buffer / FIFO** — producer-consumer with backpressure via ready/valid handshake. Data structure visualization: head/tail pointers, wrap-around, full/empty conditions.
4. **Network-on-chip router** — input buffers, routing logic, crossbar, output ports. Building block for mesh examples.
5. **Mesh — dimension-ordered routing (X-Y)** — deadlock-free by construction. Packets route X first, then Y.
6. **Mesh — virtual channels** — adaptive routing restored, escape VC breaks circular dependency.
7. **Mesh — naive routing with deadlock** — craft stimulus that creates circular buffer dependency. Visualization freezes, making the deadlock visible.

### Networking — NIC

1. **RX path**: PHY → MAC → parser → classifier (RSS hash, flow steering) → DMA engine → host ring buffer.
2. **TX path**: host ring buffer → DMA engine → segmentation (TSO) → MAC → PHY.

Notes:

- Ring buffers are data structure visualizations — head/tail pointers, wrap-around, full/empty.
- Classifier is a fan-out decision point — demonstrates signal routing based on packet content.
- DMA shows the boundary between device memory and host memory — different clock domains, different address spaces.

### Memory

1. **Cache controller** — state machine (MESI/MOESI), tag lookup, data array, bus interface. Show hit/miss/eviction flows.
2. **Memory controller** — request queuing, bank interleaving, refresh scheduling. Show bank conflicts and reordering.
3. **Coherency** — snoop, ownership, invalidation, flush. Minimal setup: few cores + shared directory on a mesh. Show false sharing as a performance pathology.

#### Memory — Virtualization

1. **VA to PA translation with nested page walks** — model the full horror: guest VA → 4-level guest walk → each guest level needs 4-level host walk → up to 24 memory accesses for one translation. Show the fast path (TLB hit, 1 cycle) vs the slow path (recursive walks, dozens of cycles).
2. **MMU and TLB modeling** — TLB as a cache of translations, show ASID/VPID tags and why context switches are expensive without them.
3. **Page walk with varying page sizes** — show how large pages (2MB, 1GB) skip levels in the walk, visually shorter path = fewer memory accesses.
4. **EPT violations** — when a guest accesses a page that the hypervisor hasn't mapped in the EPT (Extended Page Table, Intel's nested paging), the hardware triggers a VM exit: control transfers from the guest to the hypervisor. The hypervisor handles the fault (allocates a page, updates EPT), then resumes the guest. In Clockwork, this would show the MMU module detecting the violation, a signal crossing the guest/hypervisor boundary, the hypervisor module responding, and the MMU retrying the walk. Visually: a clean translation flow suddenly detours through a completely different part of the machine.

### Cool Algorithmic Examples

1. **Hardware prefix sum (parallel scan)** — tree of adders with log-depth. Used everywhere in GPUs for stream compaction, scan operations, address generation. The tree structure is the algorithm.
2. **CRC computation** — LFSR (linear feedback shift register) with XOR taps. Visually elegant: data shifts through, XOR gates tap specific positions, CRC emerges at the end.
3. **AES round** — SubBytes → ShiftRows → MixColumns → AddRoundKey as a 4-stage pipeline. Each stage is a module with distinct transformation logic. Chain multiple rounds for full AES.
4. **Huffman encoder** — tree traversal in hardware with a priority queue. Show symbol frequencies driving tree construction, then encoding as tree path lookup.
5. **Bloom filter** — parallel hash functions feeding into a bit array. Show insertion (set bits) and query (check bits, possible false positive). Demonstrate false positive rate increasing as the filter fills. Simple modules (hash → index → bit array read/write) with fan-out from input to multiple hash units.

---

## Open Questions

1. **Magical expression evaluator scope**: combinational only, or sequential too? Separate DSL layer or integrated into core?
2. **Control flow modeling**: do we need a first-class "enable/disable" mechanism on modules, or is it purely user logic with a `valid` signal?
3. **Multi-stage interconnects**: confirm the intended topology for the crossbar "layers" example — Clos network? Beneš network? Fat tree?
4. **Entity tree API**: how do we expose the parent-child entity relationship for the Recorder? User-managed IDs in data_dict? A separate entity registry?
5. **Clock domain crossings**: NIC and memory controller examples may need multiple clocks. Does Clockwork support multiple Clock instances driving different parts of the design?
