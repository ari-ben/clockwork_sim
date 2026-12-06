"""Tests for clockwork.export_vcd (VCD export)."""

import io
from pathlib import Path

import pytest
from vcdvcd import VCDVCD  # pyright: ignore[reportMissingTypeStubs]

from clockwork.core import Clock, Signal, Module, SimContext
from clockwork.recorder import Recorder, RecorderMode
from clockwork.simulation import Simulation
from clockwork.trace import Trace
from clockwork.topology import build_topology, Topology
from clockwork.export_vcd import export_vcd, export_vcd_multi, VcdRun


# ---------------------------------------------------------------------------
# Minimal module subclasses
# ---------------------------------------------------------------------------

class Producer(Module):
    """Writes a sequence of values to an output signal."""
    __slots__ = ("_out", "_values", "_index")

    def __init__(
        self, name: str, clock: Clock, ctx: SimContext,
        out: Signal[int], values: list[int],
    ) -> None:
        super().__init__(name, clock, ctx)
        self._out = out.create_writer_port(self)
        self._values = values
        self._index = 0

    def process(self) -> None:
        if self._index < len(self._values):
            self._out.write(self._values[self._index])
            self._index += 1
        else:
            self._out.write(0)


class Forwarder(Module):
    """Reads input, writes to output."""
    __slots__ = ("_in", "_out")

    def __init__(
        self, name: str, clock: Clock, ctx: SimContext,
        inp: Signal[int], out: Signal[int],
    ) -> None:
        super().__init__(name, clock, ctx)
        self._in = inp.create_reader_port(self)
        self._out = out.create_writer_port(self)

    def process(self) -> None:
        self._out.write(self._in.read())


class Consumer(Module):
    """Reads from input signal."""
    __slots__ = ("_in",)

    def __init__(
        self, name: str, clock: Clock, ctx: SimContext,
        inp: Signal[int],
    ) -> None:
        super().__init__(name, clock, ctx)
        self._in = inp.create_reader_port(self)

    def process(self) -> None:
        self._in.read()


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def build_and_run(
    latency: int,
    values: list[int],
) -> tuple[Trace, Topology]:
    """Build A→B→C pipeline, run simulation, return (Trace, Topology)."""
    Recorder.clear()
    sim = Simulation()
    ctx = sim.sim_ctx
    clk = Clock(name="sys", ctx=ctx)

    a2b = Signal[int](name="A_to_B", latency=latency, initial=0, clock=clk, ctx=ctx)
    b2c = Signal[int](name="B_to_C", latency=latency, initial=0, clock=clk, ctx=ctx)

    Producer(name="A", clock=clk, ctx=ctx, out=a2b, values=values)
    Forwarder(name="B", clock=clk, ctx=ctx, inp=a2b, out=b2c)
    Consumer(name="C", clock=clk, ctx=ctx, inp=b2c)

    sim.recording_mode = RecorderMode.RECORD_ONLY
    sim.prepare()
    sim.run_cycles(len(values) + latency * 2 + 1)

    trace = Trace(Recorder.get_events())
    topo = build_topology(ctx)
    return trace, topo


def export_to_string(run: VcdRun, **kwargs: str) -> str:
    """Export a VcdRun to an in-memory string."""
    buf = io.StringIO()
    export_vcd(run, buf, **kwargs)
    return buf.getvalue()


def export_multi_to_string(runs: list[VcdRun], **kwargs: str) -> str:
    """Export multiple VcdRuns to an in-memory string."""
    buf = io.StringIO()
    export_vcd_multi(runs, buf, **kwargs)
    return buf.getvalue()


def parse_vcd(content: str) -> VCDVCD:  # pyright: ignore[reportReturnType]
    """Parse VCD string into a VCDVCD object for inspection."""
    return VCDVCD(vcd_string=content)  # pyright: ignore[reportReturnType]


def vcd_signal_values(v: VCDVCD, signal_path: str) -> dict[int, int]:  # pyright: ignore[reportUnknownParameterType]
    """Extract {timestamp: integer_value} for a signal from parsed VCD.

    VCD stores integers as binary strings; this converts them to ints.
    """
    result: dict[int, int] = {}
    for t, val in v[signal_path].tv:  # pyright: ignore[reportAttributeAccessIssue, reportUnknownMemberType, reportUnknownVariableType]
        result[int(t)] = int(val, 2)  # pyright: ignore[reportUnknownArgumentType]
    return result


def vcd_clock_values(v: VCDVCD, clock_path: str) -> dict[int, int]:  # pyright: ignore[reportUnknownParameterType]
    """Extract {timestamp: 0|1} for a clock signal."""
    result: dict[int, int] = {}
    for t, val in v[clock_path].tv:  # pyright: ignore[reportAttributeAccessIssue, reportUnknownMemberType, reportUnknownVariableType]
        result[int(t)] = int(val)  # pyright: ignore[reportUnknownArgumentType]
    return result


# ---------------------------------------------------------------------------
# VcdRun
# ---------------------------------------------------------------------------

class TestVcdRun:
    def test_named_tuple_fields(self) -> None:
        trace, topo = build_and_run(latency=1, values=[10])
        run = VcdRun(scope="top", trace=trace, topology=topo)
        assert run.scope == "top"
        assert run.trace is trace
        assert run.topology is topo


# ---------------------------------------------------------------------------
# export_vcd — structure tests
# ---------------------------------------------------------------------------

class TestExportVcdStructure:
    def test_writes_to_stringio(self) -> None:
        trace, topo = build_and_run(latency=1, values=[10, 20])
        content = export_to_string(VcdRun("top", trace, topo))
        assert len(content) > 0

    def test_vcd_contains_scope(self) -> None:
        trace, topo = build_and_run(latency=1, values=[10])
        content = export_to_string(VcdRun("top", trace, topo))
        assert "$scope" in content
        assert "top" in content

    def test_vcd_contains_signals(self) -> None:
        trace, topo = build_and_run(latency=1, values=[10])
        v = parse_vcd(export_to_string(VcdRun("top", trace, topo)))
        signal_names = set(v.signals)  # pyright: ignore[reportUnknownVariableType, reportUnknownMemberType, reportUnknownArgumentType]
        assert "top.clk" in signal_names
        assert "top.A_to_B" in signal_names
        assert "top.B_to_C" in signal_names

    def test_custom_timescale(self) -> None:
        trace, topo = build_and_run(latency=1, values=[10])
        content = export_to_string(VcdRun("top", trace, topo), timescale="1 ps")
        assert "1 ps" in content

    def test_custom_scope_name(self) -> None:
        trace, topo = build_and_run(latency=1, values=[10])
        v = parse_vcd(export_to_string(VcdRun("my.pipeline", trace, topo)))
        # vcdvcd flattens scopes with dots
        assert any("my.pipeline" in s for s in v.signals)  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]


# ---------------------------------------------------------------------------
# export_vcd — value correctness tests
# ---------------------------------------------------------------------------

class TestExportVcdValues:
    def test_clock_alternates(self) -> None:
        """Clock should alternate 1/0 on rising/falling edges."""
        trace, topo = build_and_run(latency=1, values=[10, 20])
        v = parse_vcd(export_to_string(VcdRun("top", trace, topo)))
        clk = vcd_clock_values(v, "top.clk")
        # Even timestamps = rising (1), odd = falling (0)
        for ts, val in clk.items():
            if ts % 2 == 0:
                assert val == 1, f"Expected clk=1 at t={ts}, got {val}"
            else:
                assert val == 0, f"Expected clk=0 at t={ts}, got {val}"

    def test_latency1_signal_values(self) -> None:
        """With latency=1, A_to_B reads should be delayed by one cycle.

        A writes [10, 20] at cycles 0, 1.
        B reads A_to_B at cycles 1, 2 → values 10, 20 (one cycle delay).
        signal_trace (reads) shows: cycle 1→10, cycle 2→20.
        VCD timestamps: cycle N → t_rise = N*2.
        """
        trace, topo = build_and_run(latency=1, values=[10, 20])
        v = parse_vcd(export_to_string(VcdRun("top", trace, topo)))
        a2b = vcd_signal_values(v, "top.A_to_B")
        # t=2 (cycle 1 rise) → 10, t=4 (cycle 2 rise) → 20
        assert a2b.get(2) == 10
        assert a2b.get(4) == 20

    def test_latency0_signal_values(self) -> None:
        """With latency=0, values propagate within the same cycle.

        A writes 42, B reads it same cycle, B writes to B_to_C same cycle.
        """
        trace, topo = build_and_run(latency=0, values=[42])
        v = parse_vcd(export_to_string(VcdRun("top", trace, topo)))
        a2b = vcd_signal_values(v, "top.A_to_B")
        b2c = vcd_signal_values(v, "top.B_to_C")
        # Both should have value 42 at t=0 (cycle 0 rise)
        assert a2b.get(0) == 42
        assert b2c.get(0) == 42

    def test_initial_values_are_zero(self) -> None:
        """Signals initialized to 0 should show 0 at t=0."""
        trace, topo = build_and_run(latency=1, values=[10])
        v = parse_vcd(export_to_string(VcdRun("top", trace, topo)))
        a2b = vcd_signal_values(v, "top.A_to_B")
        b2c = vcd_signal_values(v, "top.B_to_C")
        # At cycle 0 (t=0), reads see initial value 0
        assert a2b.get(0) == 0
        assert b2c.get(0) == 0

    def test_multiple_values_sequence(self) -> None:
        """Verify full value sequence through the pipeline."""
        trace, topo = build_and_run(latency=1, values=[10, 20, 30, 40])
        v = parse_vcd(export_to_string(VcdRun("top", trace, topo)))
        a2b = vcd_signal_values(v, "top.A_to_B")
        # Reads: cycle 1→10, 2→20, 3→30, 4→40 (delayed by 1 from writes)
        assert a2b.get(2) == 10   # cycle 1 → t_rise=2
        assert a2b.get(4) == 20   # cycle 2 → t_rise=4
        assert a2b.get(6) == 30   # cycle 3 → t_rise=6
        assert a2b.get(8) == 40   # cycle 4 → t_rise=8


# ---------------------------------------------------------------------------
# export_vcd_multi — structure and values
# ---------------------------------------------------------------------------

class TestExportVcdMulti:
    def test_multiple_scopes_present(self) -> None:
        trace_0, topo_0 = build_and_run(latency=0, values=[10, 20])
        trace_1, topo_1 = build_and_run(latency=1, values=[10, 20])
        content = export_multi_to_string([
            VcdRun("top.lat0", trace_0, topo_0),
            VcdRun("top.lat1", trace_1, topo_1),
        ])
        v = parse_vcd(content)
        signal_names = set(v.signals)  # pyright: ignore[reportUnknownVariableType, reportUnknownMemberType, reportUnknownArgumentType]
        assert "top.lat0.A_to_B" in signal_names
        assert "top.lat1.A_to_B" in signal_names

    def test_both_scopes_have_all_signals(self) -> None:
        trace_0, topo_0 = build_and_run(latency=0, values=[10])
        trace_1, topo_1 = build_and_run(latency=1, values=[10])
        v = parse_vcd(export_multi_to_string([
            VcdRun("top.lat0", trace_0, topo_0),
            VcdRun("top.lat1", trace_1, topo_1),
        ]))
        for scope in ["top.lat0", "top.lat1"]:
            assert f"{scope}.clk" in v.signals  # pyright: ignore[reportUnknownMemberType]
            assert f"{scope}.A_to_B" in v.signals  # pyright: ignore[reportUnknownMemberType]
            assert f"{scope}.B_to_C" in v.signals  # pyright: ignore[reportUnknownMemberType]

    def test_multi_values_differ_by_latency(self) -> None:
        """lat0 and lat1 should show different timing for the same input."""
        trace_0, topo_0 = build_and_run(latency=0, values=[42])
        trace_1, topo_1 = build_and_run(latency=1, values=[42])
        v = parse_vcd(export_multi_to_string([
            VcdRun("top.lat0", trace_0, topo_0),
            VcdRun("top.lat1", trace_1, topo_1),
        ]))
        lat0_a2b = vcd_signal_values(v, "top.lat0.A_to_B")
        lat1_a2b = vcd_signal_values(v, "top.lat1.A_to_B")
        # lat0: value 42 appears at t=0 (cycle 0, same-cycle)
        assert lat0_a2b.get(0) == 42
        # lat1: value 42 appears at t=2 (cycle 1, one-cycle delay)
        assert lat1_a2b.get(2) == 42

    def test_single_run_list(self) -> None:
        trace, topo = build_and_run(latency=1, values=[10])
        content = export_multi_to_string([VcdRun("top", trace, topo)])
        v = parse_vcd(content)
        assert "top.A_to_B" in v.signals  # pyright: ignore[reportUnknownMemberType]


# ---------------------------------------------------------------------------
# Validation
# ---------------------------------------------------------------------------

class TestValidation:
    def test_empty_runs_raises(self) -> None:
        buf = io.StringIO()
        with pytest.raises(ValueError, match="At least one"):
            export_vcd_multi([], buf)

    def test_duplicate_scope_raises(self) -> None:
        trace, topo = build_and_run(latency=1, values=[10])
        buf = io.StringIO()
        with pytest.raises(ValueError, match="Duplicate scope"):
            export_vcd_multi(
                [VcdRun("top", trace, topo), VcdRun("top", trace, topo)],
                buf,
            )

    def test_non_empty_output_raises(self) -> None:
        trace, topo = build_and_run(latency=1, values=[10])
        buf = io.StringIO()
        buf.write("existing content")
        # Position is now past 0
        with pytest.raises(ValueError, match="position 0"):
            export_vcd(VcdRun("top", trace, topo), buf)

    def test_output_at_nonzero_position_raises(self) -> None:
        trace, topo = build_and_run(latency=1, values=[10])
        buf = io.StringIO()
        buf.write("stuff")
        with pytest.raises(ValueError, match="position 0"):
            export_vcd(VcdRun("top", trace, topo), buf)


# ---------------------------------------------------------------------------
# Edge cases
# ---------------------------------------------------------------------------

class TestEdgeCases:
    def test_empty_trace(self) -> None:
        """A trace with no events should produce a valid (minimal) VCD."""
        trace = Trace([])
        ctx = SimContext()
        topo = build_topology(ctx)
        buf = io.StringIO()
        export_vcd(VcdRun("top", trace, topo), buf)
        content = buf.getvalue()
        assert "$end" in content  # Valid VCD header at minimum

    def test_file_io(self, tmp_path: Path) -> None:
        """Verify it works with actual file handles too."""
        trace, topo = build_and_run(latency=1, values=[10])
        path = tmp_path / "test.vcd"
        with open(path, "w") as f:
            export_vcd(VcdRun("top", trace, topo), f)
        content = path.read_text()
        v = VCDVCD(vcd_string=content)
        assert "top.A_to_B" in v.signals  # pyright: ignore[reportUnknownMemberType]
