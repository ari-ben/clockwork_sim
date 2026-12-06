# Prompt

---

I'm working on **Clockwork**, a cycle-accurate hardware simulation infrastructure written in pure Python. I'd like to continue a code review and development session. Here's the context:

## Project Scope & Philosophy

Clockwork is an **educational and exploratory** project — not a production simulator competing with SystemC or Verilator. The goals are:

- **Pure Python, readable first.** No C extensions, no DSLs. The code should read like a textbook on hardware simulation. A hardware engineer or CS student should understand the architecture by reading core.py.
- **REPL and notebook friendly.** Designed for interactive exploration in Jupyter and IPython, not batch simulation scripts.
- **Visualization native.** Cytoscape graph views, waveform traces, and structural views are first-class features, not afterthoughts.
- **Defensively programmed.** Phase-enforced lifecycle (ELABORATE → SIMULATE → FINAL), unforgeable token patterns, explicit SimContext ownership, cross-context guards, strict state transitions. Bugs should be caught at construction time, not at cycle 10,000.
- **Separation of timing and logic.** Module behavior (`process()`) is independent of signal latency. The same module works with latency=0 (wired/combinational) and latency=N (registered) signals.
- **Single clock domain for now.** Multi-clock and CDC are deferred. The architecture should not preclude them.

## Architecture Summary

- **SimContext**: Owns all simulation state (clocks, signals, modules). Phase-enforced registration.
- **Clock**: Time source and domain identity. Currently also fires signal advancement (being moved to Orchestrator).
- **Signal[T]**: Typed, latency-parameterized. Latency=0 is wired (intra-cycle topo-ordered propagation), latency≥1 is registered (shift buffer). Single writer, multiple readers, enforced via unforgeable port tokens (SignalWriter/SignalReader).
- **Module**: Abstract base with `process()`. Hierarchical (parent/child). Subclasses MUST declare `__slots__`.
- **Orchestrator**: Kahn's topological sort for execution ordering. Builds dependency graph from signal connectivity.
- **Simulation**: User-facing lifecycle manager (prepare/run_cycle/finalize).
- **Recorder**: Event capture for tracing and visualization.

## Current State

I have a `steps.md` roadmap which I'll attach. The key files are core.py (~670 lines), simulation.py, orchestrator.py, recorder.py, and three example demos (pipe_latency, simple_arbiter, choking_arbiter). I've completed a thorough code review with bug fixes and am now on **Step 1** (finishing SimContext hardening). Steps 2-3 (wired signal advancement + active module verification) are next and are the major architectural changes.

## Working Style

I treat you as a peer reviewer and technical collaborator, not an assistant. Push back on my decisions if you disagree. Be direct. When reviewing code, identify bugs by severity, suggest fixes with rationale, and flag architectural concerns separately from cosmetic ones. I have ADHD — keep responses focused and structured, with clear action items.

---

In the next message I will put my project tree, and attach `steps.md` and we can strat working.
