# Design — Core

Detailed design of the Python core: `SimContext`, `Clock`, `Signal`, ports,
`Module`, `Orchestrator` and `Topology`.

Describes the implementation as it stands. Decided but unbuilt changes are
marked *Planned*. Where the predecessor design document specified a mechanism
that is not present in the code, this is stated rather than described as
current.

## 1. Design Principles

| Principle | How it is enforced |
| --- | --- |
| Type safety | `Signal[T]`, `SignalWriter[T]`, `SignalReader[T]` are generic |
| Ownership isolation | Unforgeable tokens — the object-capability pattern |
| Fixed layout | `__slots__` on every class, including user subclasses |
| Readability | A small public API; internals are private and prefixed |
| Explicit construction | Context and clock are passed at every construction site, then cross-checked |

<!-- SRC: wooozard/sim_infra/signal_module_design.md § 2; clock_core/core.py -->

## 2. Public API Surface

| Class | Public methods |
| --- | --- |
| `SimContext` | `prepare()`, `finalize()`, `clocks`, `signals`, `modules`, `state` |
| `Clock` | `tick()`, `cycle`, `name`, `sim_ctx` |
| `Signal[T]` | `create_writer_port(owner)`, `create_reader_port(owner)`, plus read-only properties |
| `SignalWriter[T]` | `write(value: T) -> None` |
| `SignalReader[T]` | `read() -> T` |
| `Module` | `process()`, `add_submodule(child)`, `name`, `clock`, `cycle`, `parent`, `children`, `get_driven_signals()`, `get_read_signals()` |

```python
ctx = SimContext()
clk = Clock(name="main", ctx=ctx)
sig = Signal(name="data", latency=1, initial=0, clock=clk, ctx=ctx)

w = sig.create_writer_port(module_a)
r = sig.create_reader_port(module_b)

w.write(42)
val = r.read()
```

Construction is keyword-only for `Clock` and `Signal`. Every constructor takes
the context explicitly rather than deriving it from another argument, so that
call sites are self-documenting; a cross-check catches mismatches.

<!-- SRC: clock_core/core.py; wooozard/sim_infra/signal_module_design.md § 3 -->

## 3. SimContext

Owns three collections — clocks, signals, modules — and the lifecycle state.

`__slots__ = ("_clocks", "_signals", "_modules", "_state")`

Registration is private (`_register_clock`, `_register_signal`,
`_register_module`), called by each object's constructor. It is idempotent: an
object already registered is ignored. Names must be unique within a category;
a duplicate raises `ValueError`.

Read access is through properties returning sequences sorted by name, so
iteration order is deterministic regardless of construction order.

`prepare()` and `finalize()` move the state machine; both reject a transition
from the wrong state. See § 4.

<!-- SRC: clock_core/core.py § SimContext -->

## 4. Lifecycle Enforcement

`SimState` is a three-valued enum with one-way transitions:

```text
ELABORATE ──prepare()──> SIMULATE ──finalize()──> FINAL
```

The state is checked at every boundary, not merely documented:

| Operation | Required state |
| --- | --- |
| Constructing a clock, signal or module | `ELABORATE` |
| Creating a port | `ELABORATE` |
| `add_submodule()` | `ELABORATE` |
| `_read()`, `_write()`, `_advance()` | `SIMULATE` |
| `Clock.tick()` | `SIMULATE` |

Each raises `RuntimeError` naming the current state.

<!-- SRC: clock_core/core.py § SimState, § SimContext, § Signal, § Module -->

## 5. Signal

### 5.1 Internal state

```python
__slots__ = ("_name", "_latency", "_init", "_shift_buffer", "_staged_value",
             "_writer", "_readers", "_clock", "_advancer", "_ctx")
```

- `_shift_buffer` — `deque([initial] * latency, maxlen=latency)`. Empty for
  latency 0.
- `_staged_value` — the value most recently written, initialised to `initial`.
- `_advancer` — an `_Advancer`, or `None` for latency 0.

`latency` is `Final`; a negative latency raises `ValueError`, as does an empty
or whitespace name.

### 5.2 Write, read, advance

All three are private and reached only through a port or an advancer.

```python
def _write(self, value):    self._staged_value = value
def _advance(self):         self._shift_buffer.append(self._staged_value)
def _read(self, owner):     return (self._staged_value if self._latency == 0
                                    else self._shift_buffer[0])
```

The `maxlen` on the deque makes advancement a single append: the oldest entry
is discarded automatically. A read takes `[0]`, the oldest, so a value traverses
`latency` boundaries before it is visible.

Value retention follows from this. `_write` overwrites `_staged_value` and
nothing resets it, so a signal not written this cycle keeps its last value.
Multiple writes in one cycle overwrite silently — see § 5.4.

### 5.3 Wired signals

For latency 0 the deque is empty and `_read` returns `_staged_value` directly —
the value written this cycle. There is no staging boundary, which is why
execution order matters and why the orchestrator's topological sort is
load-bearing.

Wired signals are given no advancer at construction, so nothing advances them.
The source records this as the interim state:

> Currently, latency=0 reads `_next` [the staging slot, named `_staged_value`
> in the code] because wired signals are not advanced
> during simulation. In the future, after topological scheduling of
> combinational logic, we will call `_advance()` on wired signals in execution
> order, and this will always return `self._curr`.

*Planned.* Per-level advancement of wired signals, after which a wired read
returns the advanced value like any other. See ADR-009.

### 5.4 Divergence from the requirements

`SignalWriter.write()` does not raise on a second call within a cycle;
`_write` overwrites. No `MultipleWriteError` exists in the code. What **is**
enforced is one writer *port* per signal — `create_writer_port` raises if a
writer is already registered. ADR-004 and FR-11 therefore describe an intended
behaviour that is not yet implemented.

<!-- SRC: clock_core/core.py § Signal; adr/0003-value-retention.md; adr/0004-multiple-write-behaviour.md; worklog.md § 6 (C1x.2, C1x.3) -->

## 6. Access Control

Three tokens, all unforgeable in the object-capability sense: possession is the
permission.

### 6.1 `_Advancer`

`__slots__ = ("_signal", "_clock")`. A signal creates exactly one and hands it
to its clock, which accepts it only during `ELABORATE` and only if the advancer
names that clock. The clock's advancer list is therefore its allow-list — it can
advance exactly those signals that gave it a token, and no runtime caller check
is needed for clock-to-signal isolation.

Only registered signals get an advancer.

### 6.2 `_SignalToken`

`__slots__ = ()`. A marker whose only purpose is to gate port construction:
`SignalWriter` and `SignalReader` raise `RuntimeError` unless handed one, and
only `Signal.create_writer_port()` and `create_reader_port()` pass it. Ports
therefore cannot be constructed directly.

### 6.3 Ports as capabilities

A port is itself a capability. `SignalWriter` exposes `write()`, `SignalReader`
exposes `read()`, and neither exposes the other, so a module holding a reader
cannot write. Both are `@final` and hold `("_signal", "_owner")`.

`create_writer_port` rejects a second writer. `create_reader_port` rejects a
duplicate reader from the same owner, while permitting fan-out to different
owners.

### 6.4 Not implemented — method privacy

The predecessor design specified a third protection layer: a `_PrivateMethod`
descriptor comparing the caller's file against the defining file, with the real
body in `_real_advance`, so that `sig._advance()` from outside the module raised.

This is **not present**. `_advance` is an ordinary private method. What guards
it instead is the lifecycle check — advancement outside `SIMULATE` raises — and
the `_Advancer` allow-list. A source comment questions whether further
protection should come from the context state, the ticking clock, or
`_Advancer.advance` itself.

<!-- SRC: clock_core/core.py § _Advancer, § _SignalToken, § SignalWriter, § SignalReader; wooozard/sim_infra/signal_module_design.md §§ 4-6 -->

## 7. Clock

A named time source holding a cycle counter, an advancer list and its context.

`tick()` requires `SIMULATE`, walks the advancers calling `advance()` on each,
then increments the cycle counter and records a `clock_tick` event. Signals are
therefore advanced atomically with respect to the cycle boundary.

*Planned.* Advancement moves to the orchestrator and the clock reduces to a time
source and domain identity (ADR-009); multiple clock domains, with derived
clocks specifying period and phase offset against a root system clock.

<!-- SRC: clock_core/core.py § Clock; adr/0009-orchestrator-owns-advancement.md -->

## 8. Module

Abstract base class. Constructed with a name, a clock, a context and an optional
parent, so every module belongs to a clock domain.

```python
class Decoder(Module):
    __slots__ = ("_opcode_in",)

    def __init__(self, ctx, clock, ...):
        super().__init__("decoder", clock, ctx)
        self._opcode_in = opcode_signal.create_reader_port(self)

    def process(self) -> None:
        ...
```

Two obligations on a subclass: declare `__slots__` for any new attribute —
omitting it silently reintroduces a `__dict__`, since the base class uses slots
throughout — and implement `process()`, which is abstract.

A module tracks the ports it owns, which is what lets `get_driven_signals()` and
`get_read_signals()` answer for the orchestrator. `name` returns the full
hierarchical path, composed from the parent chain.

`add_submodule()` builds the tree explicitly; there is no automatic discovery.
Hierarchy is for naming and organisation only — the orchestrator schedules a
flat list, and children are never traversed for execution.

*Planned.* A port's `owner` is typed `Any` rather than `Module`, which blocks
two checks noted in the source: that a port owner shares the signal's clock, and
that the active module is the one performing a read or write.

<!-- SRC: clock_core/core.py § Module; wooozard/sim_infra/signal_module_design.md § 10; adr/0001-modules-as-execution-units.md -->

## 9. Orchestrator

Builds the execution schedule once and runs cycles against it.

`build()` may be called only once, and only during `ELABORATE`:

1. Take the flat module list from the context, sorted by hierarchical name for
   determinism.
2. Map each signal to its writing module.
3. Build a dependency graph — an edge `A → B` means B reads a **latency-0**
   signal written by A. Registered signals contribute no edges, since their
   values are latched from a previous cycle and may be read in any order.
4. Run Kahn's algorithm, recording the modules of each level.
5. Any module left with a non-zero in-degree is part of a combinational loop;
   raise `OrchestrationError` naming every module involved.

The result is a tuple of levels. Modules within a level have no combinational
dependency on one another, which is what would permit parallel execution later.

`run_cycle()` walks the levels in order, calling `process()` on each module and
recording a `module_process` event per call.

*Planned.* Advance the latency-0 signals driven by each level, after that level
executes and before the next runs; take over advancement of registered signals
from the clock; and offer level-at-a-time stepping alongside `run_cycle()` and
`run_cycles(n)`.

<!-- SRC: clock_core/orchestrator.py; clock_core/simulation.py; adr/0009-orchestrator-owns-advancement.md -->

## 10. Topology

A second graph over the same context, built for display rather than scheduling.
The two differ in their edge sets and must not be confused:

| | Orchestrator dependency graph | `Topology` |
| --- | --- | --- |
| Edges | latency-0 signals only | all signals |
| Purpose | execution order | structure for display |
| Output | levels | adjacency indices |
| Retained | nothing after `build()` | nodes, edges, object references |

`build_topology(ctx)` produces `TopoNode` and `TopoEdge` records with O(1)
lookup by id and precomputed adjacency: `edges_by_source`, `edges_by_target`,
`children`.

A `TopoNode` carries `local_name`, `parent_id`, `class_name`,
`source_location`, `object_ref`, `children_ids`, `write_signal_names` and
`read_signal_names`. It holds no geometry — placement and routing are the
renderer's concern.

`source_location` is a `SourceRef(file, line)` obtained through `inspect`,
giving the definition site of the node's class. This is what allows a diagram
element to be traced back to the user code that produced it.

<!-- SRC: clock_core/topology.py; worklog.md § 5.13 -->

## 11. Memory and Cost

`__slots__` on every internal class gives a fixed layout with no `__dict__`,
which is why subclasses must declare their own — see § 8.

An `_Advancer` holds two references, so the per-signal cost of the token pattern
is negligible, and only registered signals carry one.

The public API — creating ports, reading, writing — adds no checks of its own.
Access control is established at construction: a port cannot be built without a
token, and a clock will not accept an advancer that does not name it. Nothing is
re-verified per call.

Recording is the one cost on the hot path. `Signal._write()` and `_read()` each
emit a record, so a run with recording disabled and one with it enabled differ
measurably. The recorder returns immediately when disabled, which is what makes
leaving the calls in place acceptable.

<!-- SRC: wooozard/sim_infra/signal_module_design.md § 7; clock_core/core.py; clock_core/recorder.py -->

## 12. Planned — Signal Bundles

Bundling signals into a logical, hardware-like interface. Decided in outline,
not designed.

- Each signal in a bundle carries a direction tag, `FORWARD` or `BACKWARD`.
- `create_sender(owner)` creates writers for forward signals and readers for
  backward ones; `create_receiver(owner)` does the reverse. Ports for both sides
  are therefore derived from the direction tags.
- Explicit Producer and Consumer roles, after SystemVerilog modports.
- Guarded logical constraints on the interface — "data must not be overwritten",
  "data must be rewritten every cycle" — according to the role represented.
- A semantic taxonomy: Stream, Bundle, Transaction, Array, Message.
- Lineage from SystemVerilog, SystemC TLM, Chisel and gem5, with Pythonic
  readability taking priority.

See ADR-002, whose deferred `ValidatedSignal` wrapper is the ancestor of this,
and ADR-011 for the guards.

<!-- SRC: steps.md Step 11; requirements-core.md § 5.2; adr/0002-signal-validity-semantics.md; adr/0011-no-transport-level-guarantees.md -->

## 13. Module Layout

```text
clock_core/
├── __init__.py       exports Clock, Signal, SimContext, Module, ports
├── core.py           SimContext, Clock, Signal, _Advancer, _SignalToken, ports, Module
├── orchestrator.py   dependency graph, Kahn levels, cycle execution
├── simulation.py     lifecycle controller
├── recorder.py       event capture
├── topology.py       display graph extraction
├── trace.py          tabular query layer
├── export_vcd.py     VCD writer
├── export_wavedrom.py WaveDrom writer
└── viz_bridge.py     renderer bridge
```

The predecessor design proposed splitting `Clock` and `Signal` into separate
modules and adding an `errors.py`. Neither happened: the core classes live
together in `core.py`, and errors are raised as built-in exception types plus
`OrchestrationError`.

<!-- SRC: clock_core/; wooozard/sim_infra/signal_module_design.md § 8 -->
