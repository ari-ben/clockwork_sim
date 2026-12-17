# Example: bitonic sorting network

*Planned.* No code exists yet. This page specifies the example that slice S1
builds (`docs/plans/s1.md`). The slice's last step updates this page to match
the code and removes this line.

Statements are required unless marked **Free:** or **Open:** (see "Where things
live" in CONTRIBUTING.md).

## What a learner takes away

- A sorting network is a fixed wiring of compare-and-swap units. The same units
  compare the same lanes whatever the input, so the topology alone sorts any
  input.
- Depth is latency. A network of 2^k lanes has k(k+1)/2 stages, and with one
  stage per cycle a vector takes that many cycles to come out sorted.
- A pipelined network holds one vector per stage. A new vector can enter every
  cycle, and vectors in flight do not interfere.

## The network

The network sorts n = 2^k integer values, one per *lane*. Lanes are numbered 0
to n - 1, and the output is sorted ascending: lane 0 gets the smallest value.

A *compare-and-swap unit* (CAS) reads the values of two lanes, a lower lane and
a higher one, and writes both lanes back: the smaller value and the larger
value, each to one of them. An *ascending* CAS writes the smaller value to the
lower lane; a *descending* CAS writes it to the higher lane.

A *stage* is a column of n/2 CAS units that together cover every lane exactly
once. The stages are grouped into k *phases*. Phase p turns pairs of sorted runs
of length 2^(p-1), sorted in opposite directions (a *bitonic* sequence), into
sorted runs of length 2^p, again in alternating directions. The last phase
leaves one ascending run.

### Schedule

For phase p = 1, ..., k, and within it for step q = p, p - 1, ..., 1, there is
one stage. In that stage, for every lane i whose bit q - 1 is 0, a CAS compares
lane i with lane i + 2^(q-1). It is ascending if bit p of i is 0, and
descending otherwise. In the last phase every CAS is ascending.

Within a stage, CAS units are numbered from 0 in the order of their lower lane.

| k | Lanes | Stages, k(k+1)/2 | CAS units, n/2 per stage |
| --- | --- | --- | --- |
| 1 | 2 | 1 | 1 |
| 2 | 4 | 3 | 6 |
| 3 | 8 | 6 | 24 |
| 4 | 16 | 10 | 80 |

The 4-lane network, with one vector worked through it:

| Stage | Phase, step | CAS units (lower, higher, direction) | Lanes 0-3 after it |
| --- | --- | --- | --- |
| input | | | 7, 3, 2, 9 |
| 1 | 1, 1 | (0, 1, asc), (2, 3, desc) | 3, 7, 9, 2 |
| 2 | 2, 2 | (0, 2, asc), (1, 3, asc) | 3, 2, 9, 7 |
| 3 | 2, 1 | (0, 1, asc), (2, 3, asc) | 2, 3, 7, 9 |

### Form: textbook, with descending units

The example uses the textbook form above, with ascending and descending CAS
units. The diagrams in this section use the textbook notation: lanes run left
to right and each CAS is an arrow between its two lanes, pointing at the lane
that receives the larger value. They explain the network; the viewer draws it
with boxes for units (see "What the viewer shows").

**This is what we go with:**

![The 8-lane bitonic network in textbook form: six stages in three phases.
Blue arrows point down (ascending), red arrows point up
(descending).](bitonic-8-textbook.svg)

The same network with one vector, 5 2 7 3 8 1 6 4, worked through it. The boxes
show the value on each lane between stages:

![The vector 5 2 7 3 8 1 6 4 passing through the six stages of the 8-lane
network and leaving as 1 2 3 4 5 6 7 8.](bitonic-8-example.svg)

**This was decided against:** the all-ascending form. Every CAS is ascending;
instead, the first step of each phase compares lane i with its mirror in its
block of 2^p lanes. It sorts the same inputs with the same number of stages and
units, but the bitonic sequences are hidden in the wiring. The textbook form
is the one most references draw, and its CAS direction is visible.

![The 8-lane bitonic network in the all-ascending form: all arrows point down,
and the first stage of each phase pairs mirrored
lanes.](bitonic-8-all-ascending.svg)

## Parameters

- **k**, an integer of at least 1, giving n = 2^k lanes. A k below 1 is an
  error at construction.
- **Free:** the largest k supported.
- The end-to-end test runs k = 2 and k = 3 (4 and 8 lanes).

## Structure

Everything in the model is a unit:

- a **source**, which writes the n input lanes every cycle;
- the **network**, which holds the S = k(k+1)/2 **stage** units, each holding
  n/2 **CAS** units;
- a **sink**, which reads the n output lanes every cycle and writes nothing.

```mermaid
flowchart LR
    source[source] --> network
    subgraph network[network]
        direction LR
        subgraph stage1[stage 1]
            c10[CAS 0]
            c11[CAS 1]
        end
        subgraph stage2[stage 2]
            c20[CAS 0]
            c21[CAS 1]
        end
        subgraph stage3[stage 3]
            c30[CAS 0]
            c31[CAS 1]
        end
        stage1 --> stage2 --> stage3
    end
    network --> sink[sink]
```

Lane signals connect them. There are S + 1 sets of n lane signals:

| Lane signals | Written by | Read by |
| --- | --- | --- |
| set 0, the network's inputs | the source | the CAS units of stage 1 |
| set s, for 1 <= s < S | the CAS units of stage s | the CAS units of stage s + 1 |
| set S, the network's outputs | the CAS units of stage S | the sink |

Each lane signal has exactly one writer: the CAS of that stage that covers the
lane, or the source.

- **Open:** how signals reach the units inside the network and stages, which
  ports each unit has, whether the network and stage units do anything beyond
  holding their children, and the ids of units and signals. ADR 0002 decides
  them, following the hierarchy decision in `docs/plans/s1.md`. The names on
  this page are for reading only.

## Values

- Lane values are integers. The network sorts the values themselves: there is
  nothing else attached to a value.
- Every lane signal has the initial value 0.
- **Open:** the range of values, and whether a signal checks it. ADR 0003
  decides it (#6).

## Behaviour over time

Every lane signal has latency 1: a value written in one cycle is read in the
next. The source writes a vector every cycle; each stage reads the previous set
of lanes and writes its own. A vector the source writes in cycle c is therefore
on the network's outputs, sorted, in cycle c + S, and the sink reads it in
cycle c + S + 1.

There is no valid signal. A cycle with nothing to sort sends the *idle vector*:
every lane at its initial value, 0. Since every signal starts at 0, the
network's state before the first write looks as if idle vectors had been sent,
so from the first cycle on, the outputs in cycle t are the sorted vector the
source wrote in cycle t - S. The first S cycles of output are idle vectors.

The tables below number cycles from 0; ADR 0001 fixes the numbering. What this
page requires is the offset of one cycle per stage.

### Stimulus patterns

The source supports two named patterns, each taking one vector:

- **single:** the vector in cycle c, and the idle vector in every other cycle.
  The vector moves one column per cycle through the idle background.
- **repeated:** the same vector in every cycle. Once the network is full, each
  stage holds the vector at a different point of the sort, so one cycle shows
  the whole sort, and a value's colour traces its route across the columns.

Demonstration vectors avoid 0, since a 0 would look like part of the idle
vector. The test also feeds the source a different vector in every cycle.

**Free:** how a stimulus is written in code. A general stimuli API is S2 scope.

The 4-lane network (S = 3) with the vector 7 3 2 9, showing the lanes each unit
writes in each cycle:

**single**, with c = 1:

| Cycle | Source | Stage 1 | Stage 2 | Stage 3 (outputs) |
| --- | --- | --- | --- | --- |
| 0 | 0 0 0 0 | 0 0 0 0 | 0 0 0 0 | 0 0 0 0 |
| 1 | 7 3 2 9 | 0 0 0 0 | 0 0 0 0 | 0 0 0 0 |
| 2 | 0 0 0 0 | 3 7 9 2 | 0 0 0 0 | 0 0 0 0 |
| 3 | 0 0 0 0 | 0 0 0 0 | 3 2 9 7 | 0 0 0 0 |
| 4 | 0 0 0 0 | 0 0 0 0 | 0 0 0 0 | 2 3 7 9 |
| 5 | 0 0 0 0 | 0 0 0 0 | 0 0 0 0 | 0 0 0 0 |

**repeated:**

| Cycle | Source | Stage 1 | Stage 2 | Stage 3 (outputs) |
| --- | --- | --- | --- | --- |
| 0 | 7 3 2 9 | 0 0 0 0 | 0 0 0 0 | 0 0 0 0 |
| 1 | 7 3 2 9 | 3 7 9 2 | 0 0 0 0 | 0 0 0 0 |
| 2 | 7 3 2 9 | 3 7 9 2 | 3 2 9 7 | 0 0 0 0 |
| 3 | 7 3 2 9 | 3 7 9 2 | 3 2 9 7 | 2 3 7 9 |

## What the viewer shows

The viewer draws the recording of a run with the *lanes* layout policy. Every
lane is a straight row, and each unit sits where its signals are:

- each stage is a column, with the network and its stages drawn as boxes
  around their children;
- each port sits on the row of the lane its signal runs on, so a CAS box spans
  from its lower lane to its higher lane;
- inside a stage, CAS boxes whose lanes overlap are placed side by side in
  sub-columns, with room between them for the values and the port markers.
  The policy places the children in the order the model declares them, each in
  the leftmost sub-column where it overlaps no box already there. That is why
  stage 4 of the 8-lane network becomes a staircase of four boxes. **Free:** the
  exact placement rule, settled in the lanes layout step; an author can adjust
  it later through the layout overrides proposed in #43;
- the source to the left of the network and the sink to its right;
- the value of every lane signal in the current cycle, kept in view at the
  writer's port or at the readers' ports until the next write replaces it.
  **Open:** which of the two. Other aids, such as the value written above the
  middle of the wire, can come later;
- each value coloured by a function of the value alone, ordered by magnitude,
  so that equal values share a colour and a sorted column reads as a smooth
  gradient. Each wire takes the colour of the value it carries. **Free:** the
  palette;
- the current cycle, with steps forward and back.

Nothing in the drawing is specific to this example. Every rule above applies
to any model drawn with the lanes policy:

- every unit is drawn in the same box style, with its label: text the model
  gives the unit, here `0↓1` for an ascending CAS of lanes 0 and 1 and `2↑3`
  for a descending one;
- an output port is drawn as a small square, an input port as an arrowhead, so
  every wire runs from a square to an arrowhead;
- wires are drawn first and boxes on top of them, opaque. A lane that passes a
  CAS box without connecting to it runs under the box;
- since every wire runs along its lane, no routing is needed.

A mock-up of the lanes view, for one cycle of **repeated** once the network is
full. It shows what the viewer is meant to show, not the final sizes or
palette:

![Mock-up of the lanes view of the 8-lane network: eight horizontal lanes from
a source box to a sink box, and six stage columns of CAS boxes, each box
spanning the two lanes it compares, with each value shown at its writer's port
and each wire coloured by its value.](bitonic-8-lanes-view.svg)

What a learner sees:

- with **single**, a coloured vector entering on the left and moving one column
  per cycle, its colours ending up in order on the right;
- with **repeated**, the whole sort at once: every column holds the vector at
  its own stage, and each colour can be followed across the columns.

**Open:** highlighting the CAS units that swapped in the current cycle. It needs
either the units' state in the recording or a comparison in the viewer; the
recording format decides it (#43).

**Open:** stepping within a cycle: first the units run and write their ports,
then the written values travel along the wires to the readers' ports. It
depends on how the kernel schedules a cycle (ADR 0001) and on the recording
format (#43), and is tracked in #57.

The viewer scope above is a first cut. Once the example runs in the viewer,
this page, the requirements and the code get a second pass for what is
missing.

## How it is tested

The end-to-end test runs 4 and 8 lanes:

- the source writes a different vector in every cycle, including repeated
  values and negative ones; the outputs in each cycle t >= S are the sorted
  vector the source wrote in cycle t - S;
- the outputs of the first S cycles are idle vectors;
- with **single**, the outputs are the sorted vector in exactly one cycle and
  the idle vector in all others;
- the network has S stages of n/2 CAS units each, and each stage covers every
  lane exactly once.

## Related networks

Not part of S1:

- **Batcher's odd-even mergesort** builds a sorting network from the same CAS
  unit with the same depth and fewer units (19 instead of 24 at 8 lanes).
  Placed beside this example, it shows that two wirings can sort with the same
  latency at different cost. It is a backlog issue (#54).
- **The all-ascending form** of the bitonic network, shown above, was decided
  against for this example.
