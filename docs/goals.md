# Goals, audience and non-goals

What Clockwork is for, who it serves, and what it deliberately does not try to
be. Agreed with the maintainer in issue #32 (M0). Other documents, ADRs and
milestones are judged against it; where they disagree, this document wins
until it is changed by a pull request.

## Purpose

Engineers who work on microarchitecture, such as CPU cores, CGRAs or memory
subsystems, spend a lot of effort explaining mechanisms to each other. A
newcomer to a team, or a team reviewing a proposed feature, gets diagrams,
tables, waveforms, pages of text and face-to-face sessions, all made by hand.
A register renamer or a CGRA memory subsystem typically takes all of these.

Clockwork turns such an explanation into a runnable, visual model. An engineer
describes the gist of a mechanism in short, readable Python, drives it with
stimuli, and gets a laid-out, animated view of its structure and of its
behaviour cycle by cycle, which others can step through, query and change.

## Audience

In order of priority. When their needs conflict, the earlier one wins.

1. **Learners.** Engineers, architects and modellers who need to understand a
   mechanism: a newcomer to a team, or a team evaluating a feature. Two roles:
   - the **author**, who explains or presents: writes the model and its
     stimuli, and adjusts the layout;
   - the **viewer**, who learns: runs, steps, queries and changes the model.
     Some viewers only use the visualization; most can read simple Python.
2. **Model authors** building larger models on Clockwork, starting with the
   maintainer and Wooozard (CPU core pipeline modelling). They decide what the
   kernel must be able to express.
3. **Reimplementers** of the successor project (see below), who use the
   documents, ADRs and conformance traces rather than the Python code.

University students are a welcome by-product, not a target that drives
decisions.

## Goals

- **Explanations as models.** A model captures the gist of a mechanism at the
  level of detail the author wants to emphasize. Large designs (Tomasulo,
  coherency, nested page walks) are shown through small, focused models.
- **Authoring is cheap.** Writing a model and its stimuli must cost less than
  drawing the diagrams and tables it replaces: small models, explicit wiring,
  easy stimuli, automatic layout with manual control.
- **Structure and behaviour are both visible.** The visualization shows the
  structure of a model (modules, nesting, signals, latency) and a run of it
  with stimuli. Tables and data structures inside modules, and waveforms, are
  first-class, since many mechanisms are explained with them.
- **Interactive.** A viewer can step forward and query any element of the
  model.
- **Back-annotated.** A viewer can move between an element in the
  visualization and the code that defines it, change the code, and see the
  effect.
- **Cycle-accurate, single clock.** Time advances in cycles of one clock.
  Signals are combinational (latency 0) or registered (latency 1 or more);
  combinational propagation within a cycle follows a static topological order,
  and combinational loops are rejected.
- **Circuits with feedback are modelled with sub-cycles.** Latches,
  master-slave flip-flops and ripple counters are built from ordinary modules
  by treating a core cycle as a phase, N cycles making up the example's own
  clock. They need no support in the kernel.
- **Timing semantics map cleanly onto RTL.** Latency 0 is a wire, latency 1 or
  more is a register, every signal has one writer, and the kernel has no hidden
  latches or silently lost writes. A model can therefore serve as the
  reference for an RTL implementation of the same block.
- **A small kernel with optional layers.** Conveniences such as interfaces
  (bundles of signals with directions) and statistics are layers on the
  kernel's public API, which a model need not use. A layer belongs in
  Clockwork if a flagship example or the visualization needs it; otherwise it
  belongs elsewhere, for example in Wooozard.

## Flagship examples

These define what the kernel and the visualization must handle. Each is small
and visual. Other examples form a backlog with no commitment.

- **Configurable-latency pipeline:** one three-stage pipeline run at latency
  0, 1 and 3 with the module code unchanged.
- **Expression evaluator:** an expression such as `(a + b) * (c - d)` with
  operators as modules and operands as signals, showing data flowing through
  the graph.
- **Bitonic sorting network:** a fixed topology of compare-and-swap modules.
- **Ready/valid FIFO with back-pressure:** head and tail pointers, full and
  empty.
- **Choking arbiter:** requesters with buffers, back-pressure and starvation.
- **Register renamer:** map table, free list and their changes per cycle.
- **Simple RISC pipeline:** hazards, stalls and forwarding.

## Quality goals

- **Readable first.** Idiomatic Python 3.12 or newer, standard library only in
  the core, explicit APIs, error messages that name the module, signal and
  cycle.
- **Viewing is decoupled from simulation.** The visualization reads a
  documented, language-neutral recording (structure plus a run); viewing a
  recorded run needs no Python. A viewer bundled with the simulator would be a
  design smell.
- **Runs locally.** Teams model proprietary designs, so nothing depends on a
  hosted service.
- **Easy to navigate and contribute to.** The repository is easy to read,
  use and contribute to.

## The successor

A later project, in Rust or C#, is expected to redo Clockwork with different
goals. Its central one is *lowering*: a block is first defined as a runnable
microarchitecture model (functional or performance, cycle-accurate or not),
then refined step by step into RTL, with each earlier level serving as the
reference and as a stub for neighbouring blocks. RTL may come from hand
writing, HLS or other tools. It would generate readable, back-annotated
SystemVerilog and could import existing SystemVerilog through Verilator.

That project is not Clockwork's goal. What Clockwork hands over is its
modelling vocabulary with exact semantics (module, signal, latency, interface,
cycle) fixed in ADRs, the conformance traces (#25), and the flagship examples.

## Future goals

Not planned in a milestone, but the design must not rule them out.

- **Multiple clocks**, each derived from a root system clock by period and
  phase, with crossings only through explicit clock-domain-crossing elements.
- **Parallel execution of a single-clock simulation**, using static, and
  possibly dynamic, analysis of the dependency graph.

## Non-goals

- Not a production or high-performance simulator; it does not compete with
  Verilator, SystemC or gem5.
- No RTL language, synthesis, Verilog generation or lowering: those belong to
  the successor.
- No gate-, transistor- or analog-level modelling, and no real combinational
  loops.
- No implicit clock domain crossing.
- No event-driven or change-driven scheduling: the schedule is static, and
  each module runs once per cycle.
- No transaction-driven activation, in which a transaction decides which parts
  of a model run. Untimed or transaction-level models built on the cycle model
  are fine where they can be expressed.
- No DSL in the core. Generating modules from Python expressions is kept as an
  idea for an optional layer.
- No hosted service.

## Open questions

- **Changing a run from the visualization.** Does "change" mean editing the
  code and re-running, or changing a value or stimulus live from the
  visualization? The latter needs a running Python process behind the viewer,
  so it would be a later, notebook-only feature.
- **A shared visualization.** Whether the TypeScript visualization also serves
  the successor. With a language-neutral recording format between them, it
  can.

## Differences from earlier documents

Found by comparing this document with `docs/_incoming/` and the "Direction"
section of `HANDOFF.md`. They are resolved when the documents are curated
(M2), unless noted otherwise.

- **Audience.** The earlier README names "a student or an engineer" and aims
  for code that "reads like a textbook on hardware simulation". Here the
  primary audience is engineers explaining mechanisms to each other, and
  students are a by-product.
- **Delta cycles.** The earlier README says the kernel "mirrors the delta-cycle
  model used by SystemC and RTL simulators". It does not: the schedule is
  static, with no re-evaluation within a cycle.
- **Example catalogue.** The earlier catalogue says every entry is intended
  for implementation. Here a short flagship list commits and the rest is a
  backlog. Within the catalogue: latches, flip-flops, SRAM cells and ripple
  counters are sub-cycle models, not kernel features; "Batcher's odd-even
  mergesort" and "Odd-even merge sort" are the same network; the parallel
  discrete-event simulation entry assumes a scheduling model Clockwork does
  not have; the expression evaluator is an example, and the DSL layer an idea.
- **Visualization priorities.** The earlier viz requirements rate in-node data
  structures (S7) and the generic table element (S9) *Should*. The goals here
  make tables and data structures central.
- **Visualization targets.** The earlier docs make Jupyter the primary target.
  Here the visualization is decoupled from the simulator by a recording
  format, so a recorded run can be viewed without Python.
- **Parallelism.** The earlier roadmap covers independent simulations running
  in parallel, not parallel execution of one simulation, which is added here
  as a future goal.
- **Successor.** `HANDOFF.md` calls the Python implementation an executable
  spec for a production implementation in Rust, C++ or C#. Here the successor
  is a separate project (Rust or C#) with its own goals; Clockwork hands it
  semantics, conformance traces and examples. `HANDOFF.md` is updated in the
  same pull request as this document.
- **Not covered.** The earlier README's compliance note (open, free of
  problematic dependencies, Chinese regulatory guidelines) is not addressed
  here; it is decided during curation.
- **Prototype review.** Finding C4 in `docs/prototype-review.md` says the
  arbiter examples rely on undriven wires holding their value. A probe on the
  `legacy` branch showed that driving the grant wire to 0 in idle cycles gives
  identical grants for both policies and buffer sizes 0 to 4. The probe also
  confirmed C5: `RootSource` writes a handshake `valid` twice in one cycle, 12
  times per run.
