# Testing Strategy

Premises and practice. **Not a status report**: what has been built and what
remains is the roadmap's business, and specific figures and tool choices are
deliberately deferred.

## 1. Premises

- Every code path is covered. There are no optimization paths to exempt.
- Coverage and mutation testing apply to **all** languages in the project,
  Python and TypeScript alike.
- A test exercises one scenario. Many small scenarios beat one large one.
- Testability is a design input, not something retrofitted.
- I/O is avoided wherever possible.

## 2. Testability as a Design Concern

Testing needs are considered when designing library code, not after it is
written.

The two are complementary in both directions: reviewing a design for
defensiveness and writing its tests find the same gaps, so they are done
together.

An example of the influence running from tests back into the design: the port
classes currently type their `owner` as `Any` rather than `Module`, and the
source records the open question directly — how mock modules in tests would be
handled if the type were narrowed. A typing decision in the library is being
held open by a testing consideration.

<!-- SRC: steps.md Step 5; clock_core/core.py -->

### 2.1 Access to internals

A test may need what production code must not have. The order of preference:

1. **Test through the public API.** Always preferred.
2. **A dedicated affordance on the class**, named `_for_testing`, with a
   docstring stating it is internal and used only by test fixtures.
3. **Calling a private method directly** — only where no other plausible route
   exists.

The `_for_testing` affordance is preferred over reaching into privates because
it is explicit, greppable, and can validate what it accepts rather than
bypassing a guard wholesale. The core already uses the pattern:

| Affordance | Purpose |
| --- | --- |
| `Clock._register_advancer_for_testing()` | Registers a duck-typed advancer, bypassing the `_Advancer` token path. Still checks that the object has a callable `advance()` |
| `Orchestrator._reset_for_testing()` | Clears the computed schedule so `build()` may be called again |
| `Simulation._reset_for_testing()` | Clears prepared state and resets the recorder |

Note the first: it opens a hole in the token pattern, but a narrowed one. That
is the standard to hold — an affordance concedes as little as the test needs.

<!-- SRC: clock_core/core.py § Clock, orchestrator.py, simulation.py -->

### 2.2 Scenario minimality and test utilities

Each scenario is written as small as it can be. Where setup repeats across
scenarios without explaining anything about them, it moves into a test utility.

The distinction is whether the code carries meaning for the reader of that
test. Setup that *is* the scenario stays inline; setup that is merely the price
of reaching the scenario is bloat, and belongs in a helper.

Prefer many small scenarios over few large ones: a failure then names the
behaviour that broke.

**Where shared utilities live.** `conftest.py` — pytest discovers it
automatically for every test module in its directory and below. Two cases
belong there:

- **Minimal module subclasses** used by more than one test module. A
  `Producer`, a `Forwarder`, a `Consumer` — enough to build a topology, no more.
  These are also what allows library types to be narrowed from `Any` to
  `Module`: a test needing a module uses a real one from the fixtures rather
  than a mock that forces the type open.
- **Per-test reset of global state.** An autouse fixture clearing the recorder
  around each test, rather than a `Recorder.clear()` call repeated in every test
  that needs one. Scattered resets are a cross-test coupling that is easy to
  forget.

The distinction above still governs what moves: setup that *is* the scenario
stays inline.

### 2.3 I/O

Avoid I/O in tests as far as possible.

Where the subject is a string, test the string rather than writing a file — the
exporters already accept any text stream for this reason. Where a file is
genuinely the subject, use an in-memory filesystem rather than touching disk.

<!-- SRC: clock_core/export_vcd.py -->

## 3. Python

### 3.1 Unit tests

**File organisation.** `test_core_<entity>.py` unit-tests one entity of the
`core` module, leaving out anything that involves another entity;
`test_core.py` integration-tests the interaction between them. The entities are
tied to each other, which is why they share a module in the first place, and
that is the seam the two kinds of file follow.

Per class, covering the guards as well as the behaviour:

| Class | Coverage |
| --- | --- |
| `SimContext` | Registration, state transitions, name uniqueness, rejection of every registration method from the wrong state |
| `Clock` | Creation, tick, cycle counting, state guards |
| `Signal` | Latency 0 and latency ≥ 1 paths separately — staged value for wired, shift buffer for registered — plus port creation and read/write guards |
| `SignalWriter` / `SignalReader` | Token enforcement, recording, owner identity |
| `Module` | Hierarchy, name composition, port registration, subclass `__slots__` compliance |
| `Orchestrator` | Topological sort correctness, loop detection, level assignment, deterministic ordering, and — once implemented — wired advancement between levels and registered advancement after all levels |
| `Simulation` | Full lifecycle, multi-cycle runs, errors on wrong-phase calls |
| `Recorder` | Mode switching, event capture, clear, copy semantics of `get_events()` |

### 3.2 Integration tests

| Scenario | Verifies |
| --- | --- |
| Three-stage pipeline — fetch, decode, execute | Data propagation across cycles with correct latency behaviour |
| Diamond dependency — A drives B and C, both drive D | Topological ordering and wired propagation |
| Combinational loop | `OrchestrationError` is raised, with a useful message |
| Mixed latency | Values at each cycle boundary, with wired and registered signals in one pipeline |

Usage examples serve as tests in their own right: an integration test in
human-readable form.

They are runnable command-line programs, built with `typer` for argument
parsing and `rich` for output, each exposing its parameters as documented
options — latency, policy, buffer size, verbosity. Running an example with
different options is therefore a parameterised integration test that a reader
can also follow.

<!-- SRC: steps.md Step 5 -->

### 3.3 Property-based testing — planned

Rather than asserting one case at a time, state a property that must hold for
all inputs and let the library generate cases trying to falsify it, shrinking
any failure to a minimal example. This suits the timing model, where the
interesting cases are boundaries nobody thinks to write by hand.

**`hypothesis`** is the proposed library. Candidate properties:

- for any latency N and any sequence of writes, a reader sees the value written
  N cycles earlier;
- for any acyclic graph, the topological order places every writer before its
  latency-0 readers;
- running M cycles and then N more leaves the same state as running M + N at
  once.

Not yet in use.

<!-- SRC: kimi_through_gemini.md § 4 Phase 2; worklog W2 -->

## 4. Visualization and Layout

### 4.1 Layout tests stand alone

Layout is tested **independently of the core library and independently of
rendering**.

- The input is generated by the test, not produced by a Python simulation run.
  A layout test must not require the core library to construct a graph for it.
- The assertion is on geometry, not on rendered output. A layout test must not
  need a GUI to decide whether it passed.

This keeps the layout suite fast, deterministic and debuggable, and it keeps a
layout regression from being masked by an unrelated failure in the core or the
renderer.

*Side note.* This implies a fixture format — hand-written GDL documents used as
layout inputs, independent of anything the core emits. Worth considering when
the GDL schema is written, since the same schema would validate the fixtures.

### 4.2 GUI testing

Two layers below the browser, plus the browser itself:

| Layer | Tests | Status |
| --- | --- | --- |
| Component / DOM | Did the renderer emit the right elements at the right coordinates? | In use |
| End-to-end | Clicks, screenshots, screenshot diffing for visual regression, animation | **Not built** |

**Component / DOM — in use.** `vitest` with `jsdom`, configured as the default
environment, with per-file `// @vitest-environment node` overrides for tests
that need no DOM.

**End-to-end — future.** An end-to-end test drives the real application in a
real browser: launch the page, click a node, scrub the timeline, and assert on
what the user actually sees. This is distinct from jsdom, which simulates a DOM
in Node with no layout, no paint and no real event pipeline — enough to check
that an element was created with the right attributes, not that it is visible or
correctly positioned.

**Playwright** is the proposed tool. It is not installed and no end-to-end layer
exists. Note that this is also the layer that would produce and compare the
screenshot baselines of § 4.4, so § 4.4 depends on it.

### 4.3 Separating library-contract tests from our own

Some test modules exist to pin **what ELK and MSAGL do**, under the specific
scenarios we depend on. They test third-party behaviour, not our code, and they
should be kept apart from the rest — by a separate subdirectory or a distinct
filename prefix.

The categories:

| Category | What it establishes |
| --- | --- |
| **Library contract** | What elkjs and MSAGL actually do, so the adapters can rely on it. Includes the measured negatives of § 4.1 |
| **Our code** | Adapters, geometry helpers, the lens, rail interleaving |
| **Layout quality** | Measured properties of produced layouts — row counts, gap uniformity, baseline spread |
| **Rendering / GUI** | DOM output, under jsdom |

Library contract is currently the largest group. Keeping it separate matters
because those tests fail for a different reason than the others: a library
upgrade changes them, and that is the signal they exist to give.

<!-- SRC: viz package.json, vitest.config.ts, test/; worklog V5.14 -->

### 4.4 Frozen test-case catalog

Planned; not built.

Visual regression requires inputs that do not change: altering a case
invalidates its screenshot baseline. The frozen contract graphs would therefore
be kept in a registry separate from the human-facing examples, which grow and
change freely.

A catalog page would render that registry — every case stacked, labelled and
individually addressable — and it is that page which is screenshotted. See
`examples.md` § 1 for the split between the two registries.

**The producer must be frozen too.** A frozen baseline is only meaningful if the
tests that produce the screenshots are themselves frozen and run continuously,
reproducing the same output exactly. If the producer drifts, a passing
comparison proves nothing and a failing one does not say which side moved.
Freezing the input graphs is therefore necessary but not sufficient: the render
path, the layout parameters and the capture step have to be pinned alongside
them.

**Starting set.** A manual notebook harness already carries eleven such cases,
each with a written expected result: smoke, pipeline, fan-out, mixed latency,
hierarchy, click, four edge cases — empty graph, single node, no trace data,
diamond — and an arbiter. Those scenarios carry across; its premise does not.
Testing the whole widget by eye in one place is neither of the layers above:
most of the eleven are layout-shaped and belong in the standalone tests of
§ 4.1, and click belongs in the GUI layer of § 4.2.

Two renderer expectations recorded there and nowhere else, to be preserved
wherever the cases land: latency-0 edges are dashed red and latency ≥ 1 solid
grey; and trace values appear on their edge, then fade.

<!-- SRC: viz_steps.md Step 6, Step 7; worklog.md § 6 (V2.3), § 7 (V5.13) -->

## 5. Full-Pipeline Integration

Integration across the whole pipe — core library usage in Python, through
export, to the rendered GUI — is wanted.

**How it is tested is unknown, and deciding now would be premature.** The
scenarios extend well beyond a one-way check: there are feedback loops to
cover, where an action travels Python → TypeScript → GUI → user → TypeScript →
Python and back again, and the set of such loops is not yet known because the
import half is not yet built.

The approach for now is best effort, revisited once back-annotation exists and
the loops can be enumerated.

<!-- SRC: design-export-import.md § 10 -->

## 6. Coverage

Every code path is covered, in every language. There are no optimization paths
to exempt.

The target percentage is deliberately not fixed here; it is decided later,
against real coverage data.

## 7. Mutation Testing

Mutation testing is standard practice for this project, in every language. It
catches tests that pass without verifying behaviour — the failure mode ordinary
coverage cannot see.

Suggested tooling: **`mutmut`** for Python, **Stryker** for TypeScript.

Worth running once coverage is high, since mutation testing on a
poorly-covered codebase mostly reports what is already known.

<!-- SRC: steps.md Step 5, § Pytest & coverage -->

## 8. Static Analysis

Static analysis runs alongside the test suite rather than as a separate
activity:

| Language | Checks |
| --- | --- |
| Python | `pyright --strict` type checking; `ruff` linting and formatting |
| TypeScript | The compiler in strict mode; lint |

<!-- SRC: steps.md § Pytest & coverage; dev-setup.md -->

## 9. Continuous Integration

A local CI pipeline runs type checking, the test suite with coverage, and
linting.

<!-- SRC: steps.md § Pytest & coverage -->
