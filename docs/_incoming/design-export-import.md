# Design — Export and Import

The data boundary between the core and everything that consumes it. Recording,
tabular views, waveform export, geometry for rendering, and the requests that
come back.

Describes the implementation as it stands. Decided but unbuilt work is marked
*Planned*.

## 1. Consumers

The export layer is not a single pipeline to the renderer. It serves several
consumers from one recording:

| Consumer | Consumes |
| --- | --- |
| Geometry renderer | GDL, plus per-cycle frames for animation |
| Waveform viewers | trace data — VCD today, viewed for example in a VS Code VCD-viewer extension; also WaveDrom |
| Analysis and notebooks | recorded events as tables |

Geometry concerns only the first. The waveform and analysis paths never touch
GDL.

<!-- SRC: worklog.md § 5.12; clock_core/export_vcd.py; clock_core/export_wavedrom.py; clock_core/trace.py -->

## 2. The Pipeline

```text
core model ──┬──> static:  GDL — nodes, ports, edges, geometry
             │            + functional side-car — node X is Python module T,
             │              defined by the user in file Y
             │            + user viz constraints — placement, ordering,
             │              grouping; form undecided, see § 9
             │
             └──> dynamic: recording ──┬──> trace ──> waveform, tables
                                       └──> frames ──> animation over the GDL
```

1. The user defines their architecture and microarchitecture with the core
   library.
2. The user may add viz constraints.
3. Output is produced automatically: a GDL document describing the graph, the
   functional side-car, and the user's viz constraints. Whether the constraints
   travel inside the GDL or alongside it is undecided — see § 6.1 and § 9.
4. The user runs the model with stimuli.
5. A recording is produced automatically.
6. The recording can become a trace, for the waveform view.
7. It can also become content accompanying the GDL, for animation.

The static and dynamic halves join on a **shared id space**: animation works
only because a recorded event names the same node the GDL does. Ids come from
the module's hierarchical name and the signal's name, both unique within a
context by construction.

### 2.1 Where GDL comes from

The serialized topology — the description of the entities the user defined
through the core library — plays two roles. It **is** the functional side-car,
and it is the **originator of the GDL**: the representation the GDL is derived
from, and which transformer passes then further transform.

It is not itself geometry. Nodes carry `class_name`, `parent_id`,
`children_ids`, signal name lists and `source_location`; nothing positional.

*Current state.* One payload serves both roles. The separation described above —
GDL and side-car as distinct documents joined by id — is the intended state, not
today's.

<!-- SRC: worklog.md § 5.12, § 6 (V1.2); clock_core/viz_bridge.py -->

## 3. Recording

### 3.1 Event model

```python
class Record(NamedTuple):
    record_id: int
    event_source: str
    event_type: str
    cycle: int
    data_dict: dict[str, Any]
```

Four event types are emitted by the core:

| Type | Source | Payload |
| --- | --- | --- |
| `signal_write` | writing module | `signal_name`, `clock_name`, `writer`, `value` |
| `signal_read` | reading module | `signal_name`, `clock_name`, `reader`, `value` |
| `module_process` | module | — |
| `clock_tick` | clock | — |

Every record carries the cycle, so the recording is ordered by construction and
needs no separate timestamp.

### 3.2 Modes and overhead

`RecorderMode` has three values, set per simulation through
`simulation.recording_mode`:

| Mode | Behaviour |
| --- | --- |
| `DISABLED` | Neither record nor log. `record()` returns immediately |
| `RECORD_ONLY` | Record to internal storage; no output |
| `RECORD_AND_LOG` | Record, and emit each event through the standard logging module |

The disabled case returns before doing any work, which is what allows
`Recorder.record()` to sit on the hot path of every read and write.

### 3.3 Logging

Logging is not a separate facility: it is the third recorder mode. The same
event that is appended to storage is also emitted, so a log line and a trace row
describe the same thing and cannot drift apart.

Events are emitted through the standard library's `logging`, under a logger
named for the emitting component within a `clockwork` hierarchy — the recorder
logs to `clockwork.recorder`. That naming is the whole configuration surface: an
application attaches handlers, sets levels or silences a subtree by addressing
`clockwork` or any node beneath it, using ordinary logging configuration. The
library attaches no handler of its own and imposes no format on the host
application.

Events are logged at **debug** level, one line per event, carrying the cycle,
the source, the event type and the payload. Debug is the correct level: an event
per signal read and write is diagnostic volume, not operational.

Turning logging on therefore requires two things — the recorder in
`RECORD_AND_LOG`, and a handler attached to the `clockwork` logger with debug
level enabled. Setting only the mode produces no visible output, which is a
common first surprise.

### 3.4 Extensibility

The payload is an open dictionary, and this is deliberate. Beyond the primary
dimensions — cycle, module source, signal source — a user attaches arbitrary
key-value pairs during simulation: an instruction id, a micro-op id, a packet
id. Analysis code then promotes those into relational keys and reconstructs
entity trees — instruction #7 spawning micro-ops #7.0, #7.1, #7.2, each event
carrying the relevant ids.

*Planned.* A record may carry a reference to the Python element that produced
it, and optionally the source file and line, for click-to-source navigation.
Element references would be always-on; stack capture is expensive and would be
opt-in.

### 3.5 Ownership

`Recorder` is class-level state — mode, event list and id counter are
`ClassVar`. A single global recorder is adequate for a single-threaded
simulation.

*Planned.* Make the recorder per-simulation, so that concurrent simulations do
not share an event stream.

<!-- SRC: clock_core/recorder.py; clock_core/core.py; clock_core/orchestrator.py; clockwork_examples_roadmap.md § Recorder to Pandas; worklog.md § 6 (V4.5) -->

## 4. Trace

A query layer over a recording. `Trace(Recorder.get_events())` wraps
`list[Record]` and exposes lazily-built, cached pandas DataFrames.

The separation is deliberate: the recorder collects records with no pandas
dependency, and conversion is a separate utility layer, so simulation
infrastructure stays testable independently of analysis tooling.

### 4.1 Views

| View | Contents |
| --- | --- |
| `writes`, `reads`, `processes`, `ticks` | one event type each |
| `all` | every event, flat |
| `signal_trace()` | pivot: cycle × signal name → value |
| `signals_by_cycle()` | the same, as per-cycle frames |
| `records_by_cycle()` | raw records, grouped by cycle |

`signal_trace()` takes a `SignalTraceSource`: `READS` (default) gives values as
observed by consumers, so latency is reflected; `WRITES` gives values as staged
by producers, before latency; `BOTH` returns a MultiIndex of
`(signal_name, 'read' | 'write')`.

The distinction matters for a waveform. A registered signal written at cycle T
is read at T+1, so the two sources produce different pictures of the same run —
the producer's intent against the consumer's observation.

### 4.2 Custom views

`trace.register(name, predicate)` adds a view built from any predicate over
records, resolved through `__getattr__`. This is the mechanism for
domain-specific analysis — tracking a micro-op through a pipeline, for example —
without extending the trace class.

### 4.3 Cycle-indexed frames

`CyclesFrames[T]` is a generic sequence indexed by **absolute cycle number**
rather than by position, supporting integer and slice access, iteration, and
`enumerate()` yielding `(cycle, frame)`. It is what makes a per-cycle animation
or scrub-bar straightforward: the consumer asks for cycle 47, not for element
12.

<!-- SRC: clock_core/trace.py; steps.md Step 6; clockwork_examples_roadmap.md § Recorder to Pandas -->

## 5. Waveform Export

Two formats, both built from a `Trace` and a `Topology`.

**VCD** — for waveform viewers such as Surfer, GTKWave, and VS Code VCD-viewer
extensions. `export_vcd(VcdRun(name, trace, topo), stream)` writes to any text
stream. `export_vcd_multi()` writes several runs into one file under distinct
scope names, which is how two latency configurations of the same model are
compared side by side.

**WaveDrom** — `trace_to_wavedrom(trace, title=...)` returns a WaveJSON dict,
renderable inline in Jupyter or by any WaveJSON-compatible renderer, and
serializable to file.

Neither format involves GDL.

<!-- SRC: clock_core/export_vcd.py; clock_core/export_wavedrom.py -->

## 6. GDL — Geometry Description Language

Our own language, defining the topology for geometry and rendering.

### 6.1 Structure

The base document is the DAG or tree: **nodes, ports, edges**. Transformers then
enrich it — a placement transformer adds geometric placement, and a routing
transformer adds polylines.

GDL carries today:

- the graph — nodes, ports, edges, with containment as `parentId`;
- geometric placement;
- routing polylines.

**Not carried:** styling, layout hints, and manual settings. Authored placement
currently lives on the **domain** type instead, as a node's optional `position`;
grouping and ordering have no representation at all.

Whether hints and constraints eventually belong inside GDL or attached alongside
it is **undecided** — they may be carried as references by id to separate hint
and constraint objects. Recorded here so the question is not lost; the
implementation detail is in the layout design.

`PositionedGraph`, the type the renderer consumes, is GDL after the placement
and routing transformers have run — not a separate format.

**Flat, deliberately.** GDL does not nest. Containment is expressed by
`parentId`, from which the node DAG is derived, because that form sits naturally
in JSON and moves between Python and TypeScript deterministically. An in-memory
object graph is built from it on the consuming side for code that wants a more
accessible representation.

### 6.2 Transformers and layout modes

The transformer chain is where the three layout modes differ:

| Mode | Placement transformer | Routing transformer |
| --- | --- | --- |
| 1 — automatic | ELK | ELK |
| 2 — interactive | ELK, seeded manually | ELK |
| 3 — manual | authored | MSAGL |

Because every mode is a chain over one document, an engine is swappable without
changing what the renderer consumes. The transformers themselves are specified
in the layout design.

*Current gap.* The first stage is not yet a transformer: the ELK path takes the
domain graph and produces geometry in one step, so no pre-placement GDL document
exists to enrich. A stage that converts the domain graph into an initial GDL —
carrying the original definitions as a side-car plus hints — is what closes it,
after which every stage is GDL to GDL.

### 6.3 Schema

GDL is defined by a **JSON Schema**, authored via TypeBox on the TypeScript side
and Pydantic on the Python side, and validated at runtime by `ajv` and
`jsonschema` respectively.

*Planned.* The schema itself is not yet written. The need is concrete rather
than theoretical: the widget currently accepts hand-written dicts in a shape
that appears in no specification, and a field it ignores (`parent`, for
hierarchy) passes silently rather than failing validation.

<!-- SRC: worklog.md § 5.12, § 6 (V2.2); viz_steps.md G1, G2 -->

## 7. Functional Side-Car

GDL is geometry. The functional description of what a node *is* travels
alongside it, joined by id — and, per § 2.1, is also what the GDL is derived
from.

The core already produces this as `Topology` — for each node: `local_name`,
`parent_id`, `class_name`, `source_location`, `object_ref`, `children_ids`,
`write_signal_names`, `read_signal_names`.

**Divergence to reconcile.** The side-car the renderer actually consumes today
is not this one. During the standalone-TypeScript phase the ELK adapter began
returning its own, edge-oriented side-car alongside the geometry — the domain
attributes needed to draw an edge, joined by edge id — because GDL deliberately
carries no signal name or latency. So there are two side-cars: a node-oriented
one from Python, and an edge-oriented one produced in TypeScript. Reconciling
them is part of reconnection.

**Intended direction.** Emit the domain definitions **flattened and id-only**
from Python, rather than nested. One output then serves twice: as the side-car
for getting back to the domain definitions, and as the input from which the
initial GDL is generated.

`source_location` is a `SourceRef(file, line)` recovered through `inspect`,
giving the definition site of the node's class. This is what lets a rendered
element be traced back to the user code that produced it — node X is Python
module T, defined in file Y at line Z.

`object_ref` holds the live instance, so a resolved id gives back a real
`Module`. It is not serialized.

### 7.1 Serialization, and where fan-out is expanded

`topology_to_json(topo)` serializes a topology for the renderer. Two structural
decisions matter for the GDL derived from it:

- **Nodes are nested, edges are flat.** Hierarchy is expressed by containment,
  so compound nodes arrive pre-structured. Edges are a flat list.
- **Fan-out stays folded.** A signal with several readers is one edge carrying
  `reader_ids: [...]`, not one edge per reader. This mirrors the user's model,
  which is what this representation is for.

Expanding fan-out into per-reader edges is a **transformer's job**, at or after
the GDL boundary — not part of this serialization.

*Current state.* That expansion exists, but not as a transformer: a helper
defined in a notebook flattens the topology into `{id, label, type}` nodes and
one edge per reader-pair, discarding the domain fields, and passes the result
straight to the widget. Two serializations of the same topology therefore
circulate, one in the library and one in a notebook cell. Consolidating them
into the transformer pipeline is outstanding.

<!-- SRC: clock_core/viz_bridge.py; clock_core/topology.py; worklog.md § 6 (V1.2, V2.1) -->

## 8. Node-State Schema

Node state — a queue's occupancy, a reorder buffer's entries — is not a wire
value, and its shape varies per user module. The generic layer must therefore
know that a node carries state of *some* shape without knowing which, so that a
single `render(schema, record)` walker can draw any user-defined structure.

**Schema-as-data.** The static schema travels in the GDL side-car; the per-cycle
records travel in the trace.

The schema format is **JSON Schema**, authored via TypeBox and Pydantic — the
same decision as § 6.3, and for the same reasons: a published spec, validators
that already exist on both sides, and no bespoke algebra to maintain.

**Render intent** — "draw `Foo` as buffer slots" — is a thin annotation layer on
top of the schema. No off-the-shelf schema language carries visualization
intent, so this part is ours regardless of the underlying format.

*Planned.* Neither the schema nor the render-intent annotation is implemented.
Node state is not currently recorded; the four core event types are signal and
control events only.

**The consuming side is ready.** The renderer's domain node type already carries
an optional per-node state map, described there as filled from the trace and
intended for S1 and S7. So the slot exists in TypeScript and the producer does
not exist in Python — a gap to close from the Python end, not a design question.

<!-- SRC: viz_steps.md Step 8 § B; worklog.md § 5.12; viz src/types.ts -->

## 9. Viz Constraints

User-supplied constraints on how a model should be drawn — authored placement,
grouping, ordering. They are the input to mode 3 and the seed for mode 2.

*Planned.* Not implemented. Two things are undecided: the form the user writes
them in, and whether they travel inside the GDL or alongside it, joined by id —
see § 6.1. What is settled is that GDL does not carry them today.

### 9.1 Proposed form — hints and annotations

A design exploration proposed splitting user input in two, by whether it affects
layout:

- **Hints** are constraints for the layout engine. They change where things go.
- **Annotations** are for the renderer only. They change how things look and
  never move anything.

The separation is what makes § 6's transformer chain re-runnable: re-running
layout must honour the hints and must not lose the annotations, and a single
undifferentiated bag of user input cannot give both.

**Grid semantics for hints.** Positions are expressed in abstract integer grid
cells rather than pixels, because hardware is drawn on grids — a sorting network
is column-per-stage and row-per-track, a pipeline column-per-stage and
row-per-unit. Cell size then becomes a rendering parameter, so the same hints
survive a zoom change. The proposed vocabulary:

| Hint | Meaning |
| --- | --- |
| grid position | Column and row for a node |
| span | How many cells a node occupies, in each axis |
| relative | A position expressed as an offset from another node |
| alignment | Align a node with another on a named axis |
| fixed or soft | Whether the engine may adjust the position |

The fixed-or-soft distinction maps directly onto the layout modes of § 6.2: all
fixed is mode 3, a mix is mode 2, none is mode 1.

**Annotation kinds.** Visual grouping of a named node set, colour or style
overrides, and highlight markers.

### 9.2 Where annotations come from, and how they merge

Four kinds of visual element, distinguished by origin:

| Kind | Origin | Example |
| --- | --- | --- |
| Domain-derived | Computed from the model | Stage grouping, spacing by bit width |
| Computed visual | Produced by layout | Node positions, edge routes |
| User-created | Added by the user | Highlight this path, group these nodes |
| Style override | Added by the user | Make every ALU blue |

The first two are regenerated on every layout run. The last two must **survive**
it, which is the whole difficulty: they are keyed to elements by id and merged
over the computed result at render time, rather than being baked into it.

Annotations may be created in three places — in the GUI by direct manipulation,
in a Python script alongside the model, or in a notebook cell against a live
render — and each implies a different home for the state. Where user annotations
persist is undecided.

Not implemented.

The one piece that exists is authored placement, and it arrives on the domain
type rather than as a constraint: a node may carry an optional position, and
when positions are present the ELK path switches to its interactive strategies.
Preserving an arrangement is therefore opt-in, node by node.

<!-- SRC: worklog.md § 5.12; requirements-viz.md § S10 -->

## 10. Trace Transport Seam

The renderer does not read a trace directly. It reads through a small interface
— how many cycles there are, and the frame for a given cycle — so that the
transport can change without the animation layer changing.

A frame is a cycle number together with the values of the signals at that cycle,
keyed by signal name.

**Undecided: push or pull.** The interface admits either — the renderer asking
for a cycle when it needs one, or the transport delivering frames as they are
produced. The standalone harness holds every frame in memory, which makes the
question moot there; a live notebook or a long run would not.

This seam is declared in the renderer's types and has no counterpart in the
Python export layer, which is a shortcoming: the two ends of the trace path are
specified independently. Settle push versus pull at reconnection, and specify
the frame payload once for both sides.

<!-- SRC: viz src/types.ts; worklog V5.8 -->

## 11. Import — Requests Back from the Viz

The current bridge is one-way for data, and resolves identifiers on the way
back.

In the notebook target, that bridge is an AnyWidget subclass exposing three
synced traitlets — the whole Python↔TypeScript interface as it stands:

| Traitlet | Type | Direction | Payload |
| --- | --- | --- | --- |
| `graph_data` | `Dict` | Python → renderer | the serialized topology of § 7 |
| `trace_data` | `List` | Python → renderer | per-cycle frames, for animation |
| `selected_node` | `Unicode` | **renderer → Python** | node id, set on click |

The import half is therefore exactly one traitlet carrying one string, observed
from Python with `widget.observe(handler, names=["selected_node"])`.

When the user clicks a node, the renderer sends an **identifier** — a node's
`full_id` — and Python resolves it against the live topology:

```python
node = topo.nodes[clicked_id]
node.object_ref          # the live Module instance
node.source_location     # SourceRef(file, line)
```

The bridge deliberately does **not** reconstruct a topology from JSON, define
new graph types, or transform signals into nodes.

*Planned — back-annotation.* Layout edits made in the renderer travel back as
GDL transforms: a moved node, an adjusted route, a group boundary. This is what
makes the import half real rather than nominal, and it is why the eventual
Python-side layout ownership needs a round-trip rather than a one-way emit.

### 11.1 Known issue — stale identifiers

The serialized JSON carries no fingerprint for `object_ref`. If the topology is
rebuilt — after re-running elaboration, for instance — identifiers held by the
renderer may resolve to stale objects.

The proposed fix is monotonic unique ids issued by `SimContext`, so staleness
can be detected reliably. Python's `id()` is unsuitable: the allocator reuses
addresses aggressively, especially for same-typed objects.

<!-- SRC: clock_core/viz_bridge.py; clock_core/viz/widget.py; worklog.md § 5.3, § 6 (V1.1) -->

## 12. Payload Encoding

JSON throughout. A binary encoding — MessagePack or CBOR — is parked until
trace size becomes a problem in practice.

<!-- SRC: viz_steps.md Step 8 § B -->
