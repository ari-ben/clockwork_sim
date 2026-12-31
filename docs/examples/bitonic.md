# Example: bitonic sorting network

*Planned.* No code exists yet. This page specifies the example that slice S1
builds (`docs/plans/s1.md`). The slice's last step updates this page to match
the code and removes this line.

## What a learner takes away

- A sorting network is a fixed wiring of compare-and-swap units. The same
  units compare the same lanes whatever the input, so the topology alone sorts
  any input.
- Depth is latency. A network of 2^k lanes has k(k+1)/2 stages, and with one
  stage per cycle a vector takes that many cycles to come out sorted.
- A pipelined network holds one vector per stage. A new vector can enter every
  cycle, and vectors in flight do not interfere.

## The network

The network sorts n = 2^k integer values, one per *lane*. Lanes are numbered 0
to n - 1, and the output is sorted ascending: lane 0 gets the smallest value.

A *compare-and-swap unit* (CAS) reads the values of two lanes, a lower lane and
a higher one. It writes the smaller value to one of them and the larger value
to the other. An *ascending* CAS writes the smaller value to the lower lane; a
*descending* CAS writes it to the higher lane.

A *stage* is a column of n/2 CAS units that together cover every lane exactly
once.

| k | Lanes, n = 2^k | Stages, k(k+1)/2 | CAS units per stage, n/2 | CAS units in all, n/2 · k(k+1)/2 |
| --- | --- | --- | --- | --- |
| 1 | 2 | 1 | 1 | 1 |
| 2 | 4 | 3 | 2 | 6 |
| 3 | 8 | 6 | 4 | 24 |
| 4 | 16 | 10 | 8 | 80 |

Which lanes a stage pairs, and in which direction, is up to the stage. The two
stages below are both valid stages of 8 lanes, though neither is from the
bitonic network:

![Two stages of 8 lanes, each in its own coloured column, each with four CAS
arrows that together cover every lane once.](bitonic-8-stage.svg)

The number of stages, k(k+1)/2, comes from the phases. A *phase* is a run of
stages, and the network has k of them. Phase p takes pairs of sorted runs of
length 2^(p-1), sorted in opposite directions (together, a *bitonic*
sequence), and turns them into sorted runs of length 2^p, again in alternating
directions. Phase p has p stages, so the k phases give 1 + 2 + ... + k =
k(k+1)/2 stages. The last phase leaves one ascending run.

### Schedule

For phase p = 1, ..., k, and within it for step q = p, p - 1, ..., 1, there is
one stage. In that stage, for every lane i whose bit q - 1 is 0, a CAS compares
lane i with lane i + 2^(q-1). It is ascending if bit p of i is 0, and
descending otherwise. Bits are numbered from 0, the least significant. In the
last phase every CAS is ascending.

Within a stage, CAS units are numbered from 0 in the order of their lower lane.

The 4-lane network, with one vector worked through it:

| Stage | Phase, step | CAS units (lower, higher, direction) | Lanes 0-3 after it |
| --- | --- | --- | --- |
| input | | | 7, 3, 2, 9 |
| 1 | 1, 1 | (0, 1, asc), (2, 3, desc) | 3, 7, 9, 2 |
| 2 | 2, 2 | (0, 2, asc), (1, 3, asc) | 3, 2, 9, 7 |
| 3 | 2, 1 | (0, 1, asc), (2, 3, asc) | 2, 3, 7, 9 |

### Form

The example uses the textbook form described above, with ascending and
descending CAS units. The diagrams use the textbook notation: lanes run left to
right, and each CAS is an arrow between its two lanes, pointing at the lane that
receives the larger value. They explain the network; the viewer draws it with
boxes for units (see "What the viewer shows").

**This is what we go with:**

![The 8-lane bitonic network in textbook form: six stages in three phases.
Blue arrows point down (ascending), red arrows point up
(descending).](bitonic-8-textbook.svg)

The same network with one vector, 5 2 7 3 8 1 6 4, worked through it. The boxes
show the value on each lane between stages:

![The vector 5 2 7 3 8 1 6 4 passing through the six stages of the 8-lane
network and leaving as 1 2 3 4 5 6 7 8.](bitonic-8-example.svg)

At 16 lanes, the pattern is easier to see. In each phase, the ascending and
descending blocks double in size, and the first stage of each phase spans
twice as many lanes as before:

![The 16-lane bitonic network in textbook form: ten stages in four phases,
with ascending and descending blocks of 2, 4 and 8 lanes, and one ascending
block of 16 in the last phase.](bitonic-16-textbook.svg)

**This was decided against:** the all-ascending form. Every CAS is ascending;
instead, the first step of each phase compares lane i with its mirror in its
block of 2^p lanes. It sorts the same inputs with the same number of stages and
units, but the bitonic sequences are hidden in the wiring. The textbook form is
the one most references draw, and its CAS direction is visible.

![The 8-lane bitonic network in the all-ascending form: all arrows point down,
and the first stage of each phase pairs mirrored
lanes.](bitonic-8-all-ascending.svg)

## Parameters

- **k**, an integer of at least 1, giving n = 2^k lanes. A k below 1 is an
  error when the network is built.
- **Free:** the largest k supported.
- The end-to-end test runs k = 2, 3 and 4 (4, 8 and 16 lanes). At 16 lanes the
  pattern is easiest to see: the ascending and descending blocks double in size
  from one phase to the next (see "Form").

## Structure

Everything in the model is a unit:

- a **source**, which writes the n input lanes every cycle;
- the **network**, which holds the k **phase** units; phase p holds p
  **stage** units, and each stage holds n/2 **CAS** units;
- a **sink**, which reads the n output lanes every cycle and writes nothing.

Units are named by their place in the hierarchy. Phases are numbered from 1,
stages from 1 within their phase, and CAS units from 0 within their stage, in
the order of their lower lane. So *stage 2.1* is the first stage of phase 2,
and *CAS 2.1.0* is the first CAS of that stage. Where only the order through
the network matters, as in the tables on this page, stages are also numbered 1
to S in that order: stage 2.1 of the 4-lane network is its stage 2.

![The 4-lane example: a source, a network holding phase 1 (stage 1.1) and
phase 2 (stages 2.1 and 2.2), each stage holding two CAS units, and a
sink.](bitonic-4-structure.svg)

The diagram shows only which unit holds which. It is not how the viewer draws
the network: there, each lane stays a straight row, and each CAS is a box
stretched between its two lanes, like the vertical connectors in the textbook
diagrams above (see "What the viewer shows").

Lane signals connect the units. There are S + 1 sets of n lane signals, where
S = k(k+1)/2 is the number of stages:

| Lane signals | Written by | Read by |
| --- | --- | --- |
| set 0, the network's inputs | the source | the CAS units of stage 1 |
| set s, for 1 <= s < S | the CAS units of stage s | the CAS units of stage s + 1 |
| set S, the network's outputs | the CAS units of stage S | the sink |

Each lane signal has exactly one writer: the source, for set 0, or else the CAS
of its stage that covers the lane.

- **Open:** how signals reach the units inside the network, phases and stages,
  which ports each unit has, whether the network, phase and stage units do
  anything beyond holding their children, and the ids of units and signals.
  ADR 0002 decides these, following the hierarchy decision in
  `docs/plans/s1.md`. The names on this page are for reading only.

## Values

- Lane values are integers. The network sorts the values themselves; nothing
  else is attached to a value.
- Every lane signal has the initial value 0.
- **Open:** the range of values, and whether a signal checks it. ADR 0003
  decides this (#6).

## Behaviour over time

Every lane signal has latency 1: a value written in one cycle is read in the
next. The source writes a vector every cycle; each stage reads the previous set
of lanes and writes its own. So a vector the source writes in cycle c is on the
network's outputs, sorted, in cycle c + S, and the sink reads it in cycle
c + S + 1.

There is no valid signal. A cycle with nothing to sort sends the *idle vector*:
every lane at its initial value, 0. Since every signal starts at 0, the
network's state before the first write looks as if idle vectors had been sent.
So from the first cycle on, the outputs in cycle t are the sorted vector the
source wrote in cycle t - S, and the first S cycles of output are idle vectors.

A run lasts a fixed number of cycles, set when the run is started by the
script or test that runs the model. By default it is just long enough for the
last vector that is not idle to reach the sink: c + S + 2 cycles for **single**
(see "Stimulus patterns"), and S + 2 for **repeated**, which leaves the full
network one cycle to spare. The model never stops a run by itself.
**Free:** how the number of cycles is given.

The tables below number cycles from 0; ADR 0001 fixes the numbering. What this
page requires is the offset of one cycle per stage.

### Stimulus patterns

The source supports two named patterns, each taking one vector:

- **single:** the vector in cycle c, and the idle vector in every other cycle.
  The vector moves one column per cycle through the idle background.
- **repeated:** the same vector in every cycle. Once the network is full, each
  stage holds the vector at a different point of the sort, so one cycle shows
  the whole sort, and a value's colour traces its route across the columns.

In the viewer, **repeated** is easier to follow than the tables below: the
vector fills the network one stage per cycle, and each stage it has reached
then keeps the same values in every cycle. The picture holds still, and the eye
can follow each value as the CAS units move it from lane to lane.

Demonstration vectors avoid 0, since a 0 would look like part of the idle
vector. The test also feeds the source a different vector in every cycle.

**Free:** how a stimulus is written in code. A general stimuli API is S2 scope.

The 4-lane network (S = 3) with the vector 7 3 2 9, showing the lanes each unit
writes in each cycle:

**single**, with c = 1:

| Cycle | Source | Stage 1 (1.1) | Stage 2 (2.1) | Stage 3 (2.2), outputs |
| --- | --- | --- | --- | --- |
| 0 | 0 0 0 0 | 0 0 0 0 | 0 0 0 0 | 0 0 0 0 |
| 1 | 7 3 2 9 | 0 0 0 0 | 0 0 0 0 | 0 0 0 0 |
| 2 | 0 0 0 0 | 3 7 9 2 | 0 0 0 0 | 0 0 0 0 |
| 3 | 0 0 0 0 | 0 0 0 0 | 3 2 9 7 | 0 0 0 0 |
| 4 | 0 0 0 0 | 0 0 0 0 | 0 0 0 0 | 2 3 7 9 |
| 5 | 0 0 0 0 | 0 0 0 0 | 0 0 0 0 | 0 0 0 0 |

**repeated:**

| Cycle | Source | Stage 1 (1.1) | Stage 2 (2.1) | Stage 3 (2.2), outputs |
| --- | --- | --- | --- | --- |
| 0 | 7 3 2 9 | 0 0 0 0 | 0 0 0 0 | 0 0 0 0 |
| 1 | 7 3 2 9 | 3 7 9 2 | 0 0 0 0 | 0 0 0 0 |
| 2 | 7 3 2 9 | 3 7 9 2 | 3 2 9 7 | 0 0 0 0 |
| 3 | 7 3 2 9 | 3 7 9 2 | 3 2 9 7 | 2 3 7 9 |

## What the viewer shows

The viewer draws the recording of a run with the *lanes* layout policy. Every
lane is a straight row, and each unit sits where its signals are:

- each stage is a column, and the network, its phases and its stages are drawn
  as boxes around their children;
- each port sits on the row of the lane its signal runs on, so a CAS box spans
  from its lower lane to its higher lane;
- inside a stage, CAS boxes whose lanes overlap are placed side by side in
  sub-columns, with room between them for the values and the port markers.
  The policy places the children in the order the model declares them, each in
  the leftmost sub-column where it overlaps no box already there. That is why
  stage 3.1 of the 8-lane network becomes a staircase of four boxes. **Free:**
  the exact placement rule, which the lanes layout step settles; an author can
  adjust it later through the layout overrides proposed in #43;
- the source to the left of the network and the sink to its right;
- the value of every lane signal in the current cycle, kept in view at the
  writer's port or at the readers' ports until the next write replaces it.
  **Open:** which of the two. Other aids, such as the value written above the
  middle of the wire, can come later;
- each value coloured by a function of the value alone, ordered by magnitude,
  so that equal values share a colour and a sorted column reads as a smooth
  gradient. Only the values are coloured; wires are drawn in one neutral
  colour, since a lane stays where it is while the values move across lanes.
  **Free:** the palette.

Nothing in the drawing is specific to this example. Every rule above applies
to any model drawn with the lanes policy:

- every unit is drawn in the same box style, with its label: text the model
  gives the unit, here `0↓1` for an ascending CAS of lanes 0 and 1 and `2↑3`
  for a descending one;
- an output port is drawn as a small square and an input port as an
  arrowhead, so every wire runs from a square to an arrowhead;
- wires are drawn first, with opaque boxes on top. A lane that passes a CAS
  box without connecting to it runs under the box;
- since every wire runs along its lane, no routing is needed.

**This is what we go with:** a mock-up of the lanes view for one cycle of
**repeated**, once the network is full. It shows what the viewer is meant to
show, not the final sizes or palette.

![Mock-up of the lanes view of the 8-lane network: eight grey horizontal lanes
from a source box to a sink box, three phase boxes holding six stage columns of
CAS boxes, each box spanning the two lanes it compares, and each value shown as
a coloured token at its writer's port.](bitonic-8-lanes-view.svg)

**This was decided against:** a grid of boxes, with each unit as an ordinary
box and wires routed between them. In the bitonic network nearly every wire
changes lane between stages, so in a grid nearly every wire bends, and a
learner cannot follow them. A box view with a router comes in S2, for the
examples that need it.

![Rejected mock-up of a grid view of the 8-lane network: CAS boxes on a regular
grid, one column per stage and one row per CAS, with nearly every wire bending
between columns.](bitonic-8-grid-view.svg)

What a learner sees:

- with **single**, a coloured vector entering on the left and moving one
  column per cycle, its colours ending up in order on the right;
- with **repeated**, the whole sort at once: every column holds the vector at
  its own stage, and each colour can be followed across the columns.

### Stepping

The viewer shows one cycle at a time, with steps forward and back and a play
control. It steps through the cycles of the recording, from cycle 0 to the
last one. At the last cycle, stepping forward and play are disabled; stepping
back works from every cycle after the first. Extending a run is backlog work
(#68).

**Open:** highlighting the CAS units that swapped in the current cycle. It
needs either the units' state in the recording or a comparison in the viewer;
the recording format decides it (#43).

**Open:** stepping within a cycle: first the units run and write their ports,
then the written values travel along the wires to the readers' ports. It
depends on how the kernel schedules a cycle (ADR 0001) and on the recording
format (#43), and is tracked in #57.

The viewer scope above is a first cut. Once the example runs in the viewer,
this page, the requirements and the code get a second pass for what is
missing.

## How it is tested

The tests cover the model, the layout, the recording and the viewer.

**The model.** The end-to-end test runs 4, 8 and 16 lanes (k = 2, 3 and 4):

- the source writes a different vector in every cycle, including repeated
  values and negative ones; the outputs in each cycle t ≥ S are the sorted
  vector the source wrote in cycle t − S;
- the outputs of the first S cycles are idle vectors;
- with **single**, the outputs are the sorted vector in exactly one cycle and
  the idle vector in all others;
- by default, a run lasts long enough for the last vector that is not idle to
  reach the sink, and no longer;
- the network has k phases, phase p has p stages, each stage has n/2 CAS
  units, and each stage covers every lane exactly once;
- a broken variant, with one CAS moved to other lanes, fails to sort at least
  one input the test gives it. This shows that the topology alone does the
  sorting.

**The layout**, at 4, 8 and 16 lanes, checked on the geometry the lanes policy
computes:

- every port of a lane signal lies on that lane's row, and every wire is one
  straight horizontal segment, so nothing is routed;
- each CAS box spans exactly from its lower lane to its higher lane;
- boxes in one sub-column never overlap; stage 3.1 of the 8-lane network takes
  four sub-columns;
- each CAS box lies inside its stage box, each stage inside its phase, and
  each phase inside the network; stages run left to right in order, with the
  source on the left and the sink on the right;
- each CAS label is worked out from its wiring: `0↓1` when the smaller value
  goes to lane 0.

**The recording.** A run's recording holds the value of every lane signal in
every cycle, equal to what the model computed, for as many cycles as the run
lasted.

**The viewer**, on the recording of a run:

- it draws one box per unit and one value per lane signal, showing the value
  of the current cycle;
- equal values get the same colour, colours follow the order of the values,
  and wires all share one neutral colour;
- stepping forward and back changes the cycle shown, one cycle at a time. At
  the last cycle, stepping forward and play are disabled; at cycle 0, stepping
  back is disabled. Play advances one cycle at a time and stops at the end;
- **Free:** how the viewer is tested (DOM checks, screenshots compared with a
  committed reference, or both), chosen in the viewer setup step (#88).

The points this page leaves **Open:**, the swap highlight and stepping within
a cycle, get their tests once they are decided.

## Related networks

Not part of S1:

- **Batcher's odd-even mergesort** builds a sorting network from the same CAS
  unit, with the same depth and fewer units (19 instead of 24 at 8 lanes).
  Placed beside this example, it shows that two wirings can sort with the same
  latency at different cost. It is a backlog issue (#54).
- **The all-ascending form** of the bitonic network, shown above, was decided
  against for this example.
