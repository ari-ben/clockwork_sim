# Clockwork — Roadmap & Deferred Items

## Deferred Issues

### BUG-3: Zero-size shift register deque for latency=0 signals

`Signal.__init__` creates `deque([], maxlen=0)` when `latency=0`. The deque exists as dead weight —
`_advance()` appends into it and the value is silently discarded.
Not broken (code bypasses via `self._latency == 0` check in `_read()`),
but a trap for anyone extending the code.
**Will be resolved by Step 2** (wired signal advancement introduces a clean `_current`/`_staged` pair).

### STRUCT-1: Recorder is global mutable state

`Recorder` uses `ClassVar` storage. Two `Simulation` instances running
concurrently or sequentially without `clear()` will clobber each other's traces.
Fix: make `Recorder` an instance owned by `SimContext`, replace global
`Recorder.record(...)` calls with `self._ctx.recorder.record(...)`.

### STRUCT-3: `owner: Any` throughout the port system

`SignalWriter`, `SignalReader`, `Signal._writer`, `Signal._readers` all use `Any` for owners.
This forces defensive `getattr(self._owner, 'name', ...)` in `_record()` and provides
no static guarantee that a port owner is a `Module`. **Will be resolved by Step 3** —
once active-module verification exists, `owner` *must* be `Module`,
which is the forcing function to tighten the types.

### DEF-3: Orchestrator doesn't verify all modules share the same context

`Orchestrator.build()` uses `self._ctx.modules` but doesn't assert every module
actually belongs to this context. Low risk (modules self-register into
a context at construction), but worth a defensive check.

---

## Tooling

### Pyright (type checking)

Configured in `pyproject.toml` (`[tool.pyright]`, strict mode) and VS Code
(Pylance with `typeCheckingMode: strict`). Run from CLI: `pyright .`

### Ruff (formatting & linting)

Installed as dev dependency and set as VS Code's default Python formatter.
Currently all auto-actions are disabled (format-on-save off, fixAll never,
organizeImports never).

**TODO:** Decide on the right level of automation and configure:

- Determine whether to enable `editor.formatOnSave` (safe — only whitespace,
  line length, trailing commas).
- Determine whether to enable `source.fixAll.ruff` and
  `source.organizeImports.ruff` on save (can change semantics — e.g., remove
  imports it thinks are unused, rewrite conditionals).
- Add `[tool.ruff]` section to `pyproject.toml` to configure line length,
  rule selection, and per-file ignores (currently using ruff defaults).
- Recommended starting point: format-on-save yes, fixAll/organizeImports no.

### Pytest & coverage

`pytest` configured in VS Code project settings. `coverage` in dev deps.
**TODO (Step 5):** Add `pytest-cov` for line/branch coverage, target 95%+
on core.py. Consider `mutmut` for mutation testing once coverage is high.

### Git & CI

**TODO:** Set up git server (local or remote), practice branch/merge workflow,
local CI/CD pipeline running `pyright .` + `pytest --cov` + `ruff check .`
on every push. Consider a ticketing system (GitHub Issues, or even a local
TODO tracker) to replace this markdown roadmap.

---

## Steps

### Step X: Extract utils from Jupyter notebooks

1. `trace.py` is extracted.
2. `build_topology` + types `TopoNode`, `TopoEdge`, `Topology`. Done.
3. `export_vcd` + `export_vcd_multi`.
4. `trace_to_wavedrom` + `render_wavedrom`.
5. `topology_to_cytoscape` - removed, replaced by ELK (see viz architecture doc).
6. `print_cycle_timeline`.

### Step 1: Finish SimContext hardening

Almost done. Remaining:

- Make `prepare()` / `finalize()` private, with access waiver for `Simulation`.
- Add `_active_module: Module | None` slot (needed by Step 3).
- Resolve STRUCT-1: migrate Recorder to per-context instance.

### Step 2: Wired signal advancement & clock architecture

Implement proper intra-cycle propagation for latency=0 signals, and clarify the
role of Clock vs Orchestrator in signal advancement.

**Signal internal state — use a union, not one-size-fits-all deque:**

Latency≥1 signals are genuine shift registers (depth N), so `deque[T]` is the
right structure. Latency=0 signals are fundamentally different — just a
`_current`/`_staged` pair with no shifting. The Signal class already branches
on `self._latency == 0` in `_read()`, so the two execution paths are already
distinct; the internal storage should match:

```python
# Conceptual internal state:
#   latency=0:  _current: T, _staged: T           (two-slot, no deque)
#   latency≥1:  _shift_buffer: deque[T], _staged: T  (shift register)
#
# Implementation: a union, e.g.  _state: deque[T] | _WiredState[T]
# or simply two fields where one is None depending on latency.
```

Resolves BUG-3 (zero-size deque). Replaces the ADR-010 workaround in `Signal._read()`.

**Orchestrator owns all advancement (not Clock):**

Currently `Clock.tick()` both advances registered signals and increments the
cycle counter. With wired signal advancement also happening (from the
orchestrator between levels), this splits the same concern across two actors.

Proposed: the Orchestrator owns the full cycle lifecycle:

1. For each topo level: execute modules, then advance latency=0 signals driven by that level.
2. After all levels: advance latency≥1 (registered) signals.
3. Increment the cycle counter.

`Clock` becomes purely a time source and domain identity — it holds the cycle
counter and names the domain, but is no longer an execution actor that fires
`_advance()`. The `_Advancer` token mechanism may be retired or repurposed as
the orchestrator takes over direct advancement. This is also the right
foundation for multi-clock support later.

**Clock architecture — design notes:**

- **Single clock domain assumed.** CDC (clock domain crossing) is NOT supported
  in the core. For CDC, special bridge/synchronizer modules will transfer data
  between domains explicitly.

- **Root system clock.** Every clock is defined relative to a root system clock.
  Derived clocks specify `duty_cycles` (period) and `shift` (phase offset),
  both in system clock tick units. (TBD: exact API.)

- **Multiple clocks on the same logical domain** — e.g., splitting a large
  design into independently-schedulable regions that share a clock. This could
  enable simulation speedup via parallel level execution. TBD — needs design
  for how orchestrator handles cross-region wired signals.

- **Wired signals are NOT clockless.** Although latency=0 signals have no
  shift register, they are still bound to a clock domain. The clock defines
  the atomicity boundary (one `process()` call per module per cycle) and the
  topo-order schedule operates *within* that cycle. The signal's clock field
  determines which orchestrator schedule it participates in. This must be
  validated: even wired signals must be connected to the correct clock, and
  all modules reading/writing a wired signal must share that clock domain.

### Step 3: Active module verification

Verify that reads and writes happen only from the module that the orchestrator is currently executing.

**Design:**

- Add `_active_module: Module | None` to `SimContext`.
- Orchestrator sets it before `module.process()`, clears it after.
- `Signal._write()` and `Signal._read()` assert `self._ctx._active_module is owner`.
- This naturally resolves STRUCT-3: once the check exists, `owner` must be typed as `Module`.

Do together with Step 2 since both modify the orchestrator's `run_cycle` loop.

### Step 4: core.py architecture review

Full review of core.py after the step 2+3 changes settle. Three goals:
defensiveness, readability, and removing redundancy that the new architecture
makes obsolete.

**Key question: does `_Advancer` survive?**

`_Advancer` currently serves two purposes:

1. Unforgeable token — only `Signal` can create one, only `Clock` can call it.
   Prevents external code from advancing signals.
2. Discovery mechanism — `Clock.tick()` iterates its advancers to find which
   signals to advance.

If step 2 moves all advancement to the orchestrator, purpose (2) disappears —
the orchestrator already knows which signals exist (from `ctx.signals`) and
can filter by latency and by which modules drove them. Purpose (1) is still
valuable in principle, but the orchestrator is already a trusted internal
actor at the same privilege level as Clock was. So `_Advancer` likely gets
retired. The orchestrator replaces it as the single advancement authority.

**Other review targets:**

- Audit every `assert` vs `raise` — asserts are for internal invariants only,
  user-facing violations must be exceptions.
- Check for remaining `Any` types that can now be tightened (post step 3).
- Verify all TODOs are either resolved or tracked in this roadmap.
- Ensure error messages are precise and actionable (no copy-paste remnants).

**Update documentation artifacts:**

Rewrite the follwoing docs and find refs in code:

- Requirements.
- ADRs.
- Architecture.
- Design doc and impl considerations.

### Step 5: Comprehensive tests & code coverage

Complete unit and integration test suites with example of usage tests.
Do together with or immediately after Step 4 —
reviewing defensiveness and writing tests are complementary
(you find the gaps while writing the tests).

**Unit tests (per class):**

- `SimContext`: registration, state transitions, name uniqueness, cross-state
  rejection for all registration methods.

- `Clock`: creation, tick, cycle counting, state guards.

- `Signal`: latency=0 and latency≥1 paths separately, `_current`/`_staged`
  for wired, shift buffer for registered, port creation, write/read guards.

- `SignalWriter` / `SignalReader`: token enforcement, recording, owner
  identity.

- `Module`: hierarchy (parent/child), name composition, port registration,
  subclass `__slots__` compliance.

- `Orchestrator`: topological sort correctness, cycle detection, level
  assignment, deterministic ordering, wired signal advancement between levels,
  registered signal advancement after all levels.

- `Simulation`: full lifecycle (elaborate → prepare → simulate → finalize),
  multi-cycle runs, error on wrong-phase calls.

- `Recorder`: mode switching, event capture, clear, get_events copy semantics.

**Integration tests:**

- 3-stage pipeline (fetch → decode → execute): verify data propagation across
  cycles with correct latency behavior.
- Diamond dependency: A drives B and C, both drive D. Verify topo ordering
  and wired signal propagation.
- Combinational loop detection: verify `OrchestrationError` with useful
  message.
- Mixed latency: pipeline with both wired and registered signals, verify
  values at each cycle boundary.

**Tooling:**

- `pytest-cov` for line/branch coverage. Target: 95%+ on core.py.
- `pyright --strict` as a CI check (pragmas already in place).
- Consider `mutmut` (mutation testing) once coverage is high — catches tests
  that pass but don't actually verify behavior.

### Step 6: Trace export from Recorder

Lightweight DataFrame export from recorded events for downstream views.

- Build a `cycle × signal_name → value` tabular representation from Recorder events.
- This becomes the foundation for waveform, structural views, and notebook demos.

### Step 7: Jupyter notebook with pipeline demo

Integration test in human-readable form. Build a small pipeline (e.g.,
3-stage: fetch → decode → execute), run N cycles, show trace output. Proves
the trace export from Step 6. Also serves as the iteration environment for
Steps 8–10.

### Step 8: DFG examples

Add dataflow graph examples alongside existing collapsing pipe and arbiter
examples. Modules are stateless operators or accumulators, signals are
operands. Demonstrates Clockwork as a general dataflow simulation tool, not
just a CPU pipeline modeler.

### Step 9: Cytoscape visualization - Removed

Superceded by the ELK stack, see `../docs/clockwork_viz_architecture.md`.

### Step 10: Waveform & structural views

Two dimensions: cycle × element.

- **Waveform view**: element on Y axis, cycle on X axis, value changes as
  transitions. Trace-driven from Step 6 DataFrame.

- **Structural view**: module state and data items as they flow through the
  pipeline. Timing expressions, driver/load annotations.

- Built on top of the trace DataFrame from Step 6 and the notebook from Step 7.

**Renderer improvements** (see `docs/clockwork_viz_architecture.md` §Renderer
Implementation Roadmap for design details):

1. R1: Use ELK-computed label positions (not manual midpoints).
1. R4: Switch to orthogonal edge routing for hardware-style diagrams.
1. R2: Add ELK ports for proper edge anchoring on node outlines.
1. R5: Compound nodes for module hierarchy visualization.
1. R6: Bus-width edge styling (stroke-width from signal metadata).
1. R7: Pipe-style hollow edges with data flowing through them.
1. R3: Autosize the SVG to the layout.

**Viz project structure** (completed):

```text
clockwork-viz/              ← TS/CSS project (repo root sibling)
├── src/
│   ├── elk-d3-renderer.js  ← active renderer (plain JS for AnyWidget)
│   ├── elk-d3-renderer.d.ts← type declarations (editor only)
│   ├── index.ts            ← stub entry point (for Vite later)
│   └── styles.css          ← all styling, CSS custom properties
├── package.json            ← stub (no deps yet)
├── tsconfig.json           ← strict TS config
└── vite.config.ts          ← stub (commented out)

clockwork/viz/              ← Python bridge
├── __init__.py
└── widget.py               ← AnyWidget ElkGraphWidget → loads src/
```

**Testing:** `notebooks/viz_test.ipynb` is the manual test harness for the
renderer, decoupled from the simulation engine (hand-crafted data only).
Automated JS testing requires Vite + Vitest (deferred).

### Step 11: Signal bundles & abstraction layers

Bundle signals for common interface patterns (e.g., data + ready + valid).

- Each signal in a bundle has a direction tag: `FORWARD` or `BACKWARD`.
- `create_sender(owner)` creates writers for forward signals, readers for
  backward signals.

- `create_receiver(owner)` creates readers for forward signals, writers for
  backward signals.

- Simplified API for common handshake protocols (ready/valid, request/grant).

- Directional roles: explicit Producer/Consumer, similar to SystemVerilog
  modports for port-safety.

- Semantic taxonomy: meaningful class names like Stream, Bundle, Transaction.
Also Arrays and Messages.

- Standardized lineage: inherit proven concepts from SystemVerilog, SystemC
  TLM, Chisel, and GEM5 while prioritizing Pythonic readability.

### Step 12: More examples

Expand the example suite beyond the current pipe and arbiter demos.

**Pipeline backpressure modes** (A→B→C→D where D can block):

- **Drainage:** D blocks A; block pipe-entry, let existing data drain naturally.
- **Stall-back:** D blocks C; propagate stall upstream stage-by-stage.
- **Freeze:** D blocks A,B,C; combinational pause broadcast to all stages.

**DFG examples:**

- Pure combinational compute graph showing dataflow propagation.
- Mixed timing DFG: combine latency=0 (combinational ALU) + latency=1
  (register) + backpressure in one graph.

### Step 13: Review prior art

Review SystemC, SystemVerilog, Chisel, GEM5 and other simulation frameworks.
Extract ideas for API design, abstraction patterns, and features that
Clockwork should adopt or deliberately reject. Feed findings back into
Steps 11 (bundles) and Step 2 (clock architecture).

### Step 14: Debug utilities

Mine older chat thread with long debug session for patterns. Extract into
reusable debug utilities (signal value inspection, module execution tracing,
breakpoint-like cycle stopping, etc.).

### Step Inifinite: Far Future Topics

- Extend `clockwork` to address hibrid systems. Learn from SysML ideas and concepts.
