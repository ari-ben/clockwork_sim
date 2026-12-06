"""Tests for clockwork.trace — Trace, SignalTraceSource, CyclesFrames."""

import builtins
import pytest
import pandas as pd

from clockwork.recorder import Recorder, RecorderMode, Record
from clockwork.trace import Trace, SignalTraceSource, CyclesFrames, _RESERVED_NAMES # pyright: ignore[reportPrivateUsage] we want to test the reserved names logic


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

def _make_events() -> list[Record]:
    """Create a realistic set of simulation events."""
    Recorder.clear()
    Recorder.set_mode(RecorderMode.RECORD_ONLY)

    # Simulate: tick, write, write, tick, read, read, write, tick, read
    Recorder.record(event_source="sys", event_type="clock_tick", cycle=0)
    Recorder.record(
        event_source="A", event_type="signal_write", cycle=0,
        signal_name="A_to_B", clock_name="sys", writer="A", value=10,
    )
    Recorder.record(
        event_source="B", event_type="signal_write", cycle=0,
        signal_name="B_to_C", clock_name="sys", writer="B", value=0,
    )
    Recorder.record(event_source="sys", event_type="clock_tick", cycle=1)
    Recorder.record(
        event_source="B", event_type="signal_read", cycle=1,
        signal_name="A_to_B", clock_name="sys", reader="B", value=10,
    )
    Recorder.record(
        event_source="A", event_type="signal_write", cycle=1,
        signal_name="A_to_B", clock_name="sys", writer="A", value=20,
    )
    Recorder.record(
        event_source="B", event_type="signal_write", cycle=1,
        signal_name="B_to_C", clock_name="sys", writer="B", value=10,
    )
    Recorder.record(
        event_source="C", event_type="signal_read", cycle=1,
        signal_name="B_to_C", clock_name="sys", reader="C", value=0,
    )
    Recorder.record(event_source="sys", event_type="clock_tick", cycle=2)
    Recorder.record(
        event_source="B", event_type="signal_read", cycle=2,
        signal_name="A_to_B", clock_name="sys", reader="B", value=20,
    )
    Recorder.record(
        event_source="C", event_type="signal_read", cycle=2,
        signal_name="B_to_C", clock_name="sys", reader="C", value=10,
    )

    events = Recorder.get_events()
    Recorder.set_mode(RecorderMode.DISABLED)
    return events


@pytest.fixture
def events() -> list[Record]:
    return _make_events()


@pytest.fixture
def trace(events: list[Record]) -> Trace:
    return Trace(events)


# ---------------------------------------------------------------------------
# Recorder record_id tests
# ---------------------------------------------------------------------------

class TestRecorderId:
    def test_ids_are_sequential(self, events: list[Record]) -> None:
        ids = [e.record_id for e in events]
        assert ids == list(range(len(events)))

    def test_clear_resets_id_counter(self) -> None:
        Recorder.clear()
        Recorder.set_mode(RecorderMode.RECORD_ONLY)
        Recorder.record(event_source="x", event_type="test", cycle=0)
        first = Recorder.get_events()[0]
        assert first.record_id == 0

        Recorder.clear()
        Recorder.record(event_source="x", event_type="test", cycle=0)
        second = Recorder.get_events()[0]
        assert second.record_id == 0
        Recorder.set_mode(RecorderMode.DISABLED)


# ---------------------------------------------------------------------------
# Trace built-in views
# ---------------------------------------------------------------------------

class TestTraceBuiltinViews:
    def test_writes(self, trace: Trace) -> None:
        df = trace.writes
        assert isinstance(df, pd.DataFrame)
        assert not df.empty
        assert (df["event"] == "signal_write").all()
        assert "signal_name" in df.columns
        assert "writer" in df.columns
        assert "value" in df.columns
        assert "record_id" in df.columns

    def test_reads(self, trace: Trace) -> None:
        df = trace.reads
        assert isinstance(df, pd.DataFrame)
        assert not df.empty
        assert (df["event"] == "signal_read").all()
        assert "reader" in df.columns

    def test_ticks(self, trace: Trace) -> None:
        df = trace.ticks
        assert isinstance(df, pd.DataFrame)
        assert not df.empty
        assert (df["event"] == "clock_tick").all()

    def test_processes_empty(self, trace: Trace) -> None:
        # Our fixture has no module_process events
        df = trace.processes
        assert isinstance(df, pd.DataFrame)
        assert df.empty

    def test_all(self, trace: Trace) -> None:
        df = trace.all
        assert isinstance(df, pd.DataFrame)
        assert len(df) == len(trace.events)
        assert "record_id" in df.columns

    def test_all_has_no_missing_record_ids(self, trace: Trace) -> None:
        df = trace.all
        assert df["record_id"].is_unique
        assert df["record_id"].min() == 0
        assert df["record_id"].max() == len(df) - 1

    def test_write_count(self, trace: Trace) -> None:
        # 4 writes in fixture: cycle 0: A_to_B=10, B_to_C=0; cycle 1: A_to_B=20, B_to_C=10
        assert len(trace.writes) == 4

    def test_read_count(self, trace: Trace) -> None:
        # 4 reads: cycle 1: A_to_B=10, B_to_C=0; cycle 2: A_to_B=20, B_to_C=10
        assert len(trace.reads) == 4

    def test_tick_count(self, trace: Trace) -> None:
        assert len(trace.ticks) == 3


# ---------------------------------------------------------------------------
# Caching
# ---------------------------------------------------------------------------

class TestTraceCaching:
    def test_returns_copy_not_same_object(self, trace: Trace) -> None:
        w1 = trace.writes
        w2 = trace.writes
        assert w1 is not w2
        pd.testing.assert_frame_equal(w1, w2)

    def test_all_returns_copy(self, trace: Trace) -> None:
        a1 = trace.all
        a2 = trace.all
        assert a1 is not a2
        pd.testing.assert_frame_equal(a1, a2)

    def test_mutation_does_not_affect_source(self, trace: Trace) -> None:
        w1 = trace.writes
        original_len = len(w1)
        w1.drop(w1.index, inplace=True)
        assert len(w1) == 0
        w2 = trace.writes
        assert len(w2) == original_len

    def test_custom_view_returns_copy(self, trace: Trace) -> None:
        trace.register("ticks_custom", predicate=lambda r: r.event_type == "clock_tick")
        t1 = trace.ticks_custom
        t2 = trace.ticks_custom
        assert t1 is not t2
        pd.testing.assert_frame_equal(t1, t2)


# ---------------------------------------------------------------------------
# signal_trace
# ---------------------------------------------------------------------------

class TestSignalTrace:
    def test_reads_pivot(self, trace: Trace) -> None:
        st = trace.signal_trace()
        assert isinstance(st, pd.DataFrame)
        # Should have signal names as columns
        assert "A_to_B" in st.columns
        assert "B_to_C" in st.columns
        # Index is cycle
        assert st.index.name == "cycle"

    def test_reads_values(self, trace: Trace) -> None:
        st = trace.signal_trace()
        # At cycle 1: B reads A_to_B=10, C reads B_to_C=0
        assert st.loc[1, "A_to_B"] == 10
        assert st.loc[1, "B_to_C"] == 0
        # At cycle 2: B reads A_to_B=20, C reads B_to_C=10
        assert st.loc[2, "A_to_B"] == 20
        assert st.loc[2, "B_to_C"] == 10

    def test_writes_pivot(self, trace: Trace) -> None:
        st = trace.signal_trace(source=SignalTraceSource.WRITES)
        assert isinstance(st, pd.DataFrame)
        assert "A_to_B" in st.columns
        # At cycle 0: A writes A_to_B=10
        assert st.loc[0, "A_to_B"] == 10

    def test_both_pivot(self, trace: Trace) -> None:
        st = trace.signal_trace(source=SignalTraceSource.BOTH)
        assert isinstance(st, pd.DataFrame)
        # MultiIndex columns: (signal_name, 'read'|'write')
        assert isinstance(st.columns, pd.MultiIndex)
        assert ("A_to_B", "read") in st.columns
        assert ("A_to_B", "write") in st.columns

    def test_both_values(self, trace: Trace) -> None:
        st = trace.signal_trace(source=SignalTraceSource.BOTH)
        # Cycle 1: A wrote A_to_B=20, B read A_to_B=10 (latency shows difference)
        assert st.loc[1, ("A_to_B", "write")] == 20
        assert st.loc[1, ("A_to_B", "read")] == 10

    def test_both_access_signal_group(self, trace: Trace) -> None:
        st = trace.signal_trace(source=SignalTraceSource.BOTH)
        # df["A_to_B"] gives both read and write columns for that signal
        sub = st["A_to_B"]
        assert "read" in sub.columns
        assert "write" in sub.columns

    def test_default_is_reads(self, trace: Trace) -> None:
        default = trace.signal_trace()
        explicit = trace.signal_trace(source=SignalTraceSource.READS)
        pd.testing.assert_frame_equal(default, explicit)

    def test_empty_trace(self) -> None:
        trace = Trace([])
        assert trace.signal_trace().empty
        assert trace.signal_trace(source=SignalTraceSource.WRITES).empty
        assert trace.signal_trace(source=SignalTraceSource.BOTH).empty

    def test_invalid_source_raises(self, trace: Trace) -> None:
        with pytest.raises(ValueError, match="Unknown source"):
            trace.signal_trace(source="garbage")  # type: ignore[arg-type]


# ---------------------------------------------------------------------------
# Custom views (register + __getattr__)
# ---------------------------------------------------------------------------

class TestCustomViews:
    def test_register_and_access(self, trace: Trace) -> None:
        trace.register("writes_to_b", predicate=lambda r: r.data_dict.get("signal_name") == "A_to_B")
        df = trace.writes_to_b
        assert isinstance(df, pd.DataFrame)
        assert not df.empty
        assert (df["signal_name"] == "A_to_B").all()

    def test_custom_view_cached(self, trace: Trace) -> None:
        trace.register("ticks_custom", predicate=lambda r: r.event_type == "clock_tick")
        t1 = trace.ticks_custom
        t2 = trace.ticks_custom
        assert t1 is not t2
        pd.testing.assert_frame_equal(t1, t2)

    def test_reregister_clears_cache(self, trace: Trace) -> None:
        trace.register("custom", predicate=lambda r: r.event_type == "clock_tick")
        t1 = trace.custom
        assert len(t1) == 3

        trace.register("custom", predicate=lambda r: r.event_type == "signal_write")
        t2 = trace.custom
        assert t2 is not t1
        assert len(t2) == 4

    def test_reserved_name_raises(self, trace: Trace) -> None:
        for name in _RESERVED_NAMES:
            with pytest.raises(ValueError, match="reserved"):
                trace.register(name, predicate=lambda r: True)

    def test_unregistered_raises_attributeerror(self, trace: Trace) -> None:
        with pytest.raises(AttributeError, match="no attribute"):
            _ = trace.nonexistent  # type: ignore[attr-defined]

    def test_empty_predicate(self, trace: Trace) -> None:
        trace.register("nothing", predicate=lambda r: False)
        df = trace.nothing
        assert isinstance(df, pd.DataFrame)
        assert df.empty


# ---------------------------------------------------------------------------
# Edge cases
# ---------------------------------------------------------------------------

class TestEdgeCases:
    def test_empty_events(self) -> None:
        trace = Trace([])
        assert trace.writes.empty
        assert trace.reads.empty
        assert trace.ticks.empty
        assert trace.all.empty
        assert trace.signal_trace().empty

    def test_user_data_dict_keys_preserved(self) -> None:
        """User-added keys in data_dict become DataFrame columns."""
        Recorder.clear()
        Recorder.set_mode(RecorderMode.RECORD_ONLY)
        Recorder.record(
            event_source="A", event_type="signal_write", cycle=0,
            signal_name="x", value=42,
            instruction_id=7, uop_id=(7, 1),
        )
        events = Recorder.get_events()
        Recorder.set_mode(RecorderMode.DISABLED)

        trace = Trace(events)
        df = trace.writes
        assert "instruction_id" in df.columns
        assert "uop_id" in df.columns
        assert df.iloc[0]["instruction_id"] == 7
        assert df.iloc[0]["uop_id"] == (7, 1)

    def test_non_numeric_values(self) -> None:
        """Non-numeric signal values are preserved as object dtype."""
        Recorder.clear()
        Recorder.set_mode(RecorderMode.RECORD_ONLY)
        Recorder.record(
            event_source="A", event_type="signal_read", cycle=0,
            signal_name="data", reader="B",
            value={"opcode": 1, "entity_id": (7, 1)},
        )
        events = Recorder.get_events()
        Recorder.set_mode(RecorderMode.DISABLED)

        trace = Trace(events)
        df = trace.reads
        val = df.iloc[0]["value"]
        assert isinstance(val, dict)
        assert val["opcode"] == 1

    def test_record_id_is_join_key(self) -> None:
        """record_id appears in all views and is consistent."""
        events = _make_events()
        trace = Trace(events)

        all_ids = set(trace.all["record_id"])
        write_ids = set(trace.writes["record_id"])
        read_ids = set(trace.reads["record_id"])
        tick_ids = set(trace.ticks["record_id"])

        # All typed view IDs are subsets of all IDs
        assert write_ids <= all_ids
        assert read_ids <= all_ids
        assert tick_ids <= all_ids

        # No overlap between different event types
        assert write_ids.isdisjoint(read_ids)
        assert write_ids.isdisjoint(tick_ids)
        assert read_ids.isdisjoint(tick_ids)

        # Union covers everything
        assert write_ids | read_ids | tick_ids == all_ids



# ===========================================================================
# CyclesFrames — unit tests (independent of Trace)
# ===========================================================================

class TestCyclesFramesConstruction:
    def test_start_and_end_cycle(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(start_cycle=5, frames=[{}, {}, {}])
        assert cf.start_cycle == 5
        assert cf.end_cycle == 8

    def test_len(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(start_cycle=0, frames=[{}, {}, {}, {}])
        assert len(cf) == 4

    def test_empty(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(start_cycle=0, frames=[])
        assert len(cf) == 0
        assert cf.end_cycle == 0

    def test_frames_property(self) -> None:
        frames: list[dict[str, object]] = [{"a": 1}, {"a": 2}]
        cf = CyclesFrames(start_cycle=0, frames=frames)
        assert cf.frames is frames

    def test_generic_with_list_record(self) -> None:
        """CyclesFrames works with list[Record] frame type."""
        r = Record(record_id=0, event_source="A", event_type="tick", cycle=0, data_dict={})
        cf: CyclesFrames[list[Record]] = CyclesFrames(start_cycle=0, frames=[[r]])
        assert len(cf) == 1
        assert cf[0] == [r]


class TestCyclesFramesGetitemInt:
    def test_access_by_cycle(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(
            start_cycle=10,
            frames=[{"a": 100}, {"a": 200}, {"a": 300}],
        )
        assert cf[10] == {"a": 100}
        assert cf[11] == {"a": 200}
        assert cf[12] == {"a": 300}

    def test_zero_based(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(start_cycle=0, frames=[{"x": 1}])
        assert cf[0] == {"x": 1}

    def test_out_of_range_low(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(start_cycle=10, frames=[{}])
        with pytest.raises(IndexError, match="Cycle 9"):
            cf[9]

    def test_out_of_range_high(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(start_cycle=10, frames=[{}, {}])
        with pytest.raises(IndexError, match="Cycle 12"):
            cf[12]

    def test_empty_raises(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(start_cycle=0, frames=[])
        with pytest.raises(IndexError):
            cf[0]


class TestCyclesFramesGetitemSlice:
    def test_full_range(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(
            start_cycle=5,
            frames=[{"a": 1}, {"a": 2}, {"a": 3}],
        )
        assert cf[5:8] == [{"a": 1}, {"a": 2}, {"a": 3}]

    def test_partial_range(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(
            start_cycle=0,
            frames=[{"v": i} for i in range(10)],
        )
        assert cf[3:6] == [{"v": 3}, {"v": 4}, {"v": 5}]

    def test_open_start(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(
            start_cycle=5, frames=[{"a": 1}, {"a": 2}, {"a": 3}],
        )
        assert cf[:7] == [{"a": 1}, {"a": 2}]

    def test_open_end(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(
            start_cycle=5, frames=[{"a": 1}, {"a": 2}, {"a": 3}],
        )
        assert cf[6:] == [{"a": 2}, {"a": 3}]

    def test_open_both(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(
            start_cycle=5, frames=[{"a": 1}, {"a": 2}],
        )
        assert cf[:] == [{"a": 1}, {"a": 2}]

    def test_range_beyond_bounds_clamps(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(
            start_cycle=5, frames=[{"a": 1}, {"a": 2}],
        )
        assert cf[0:100] == [{"a": 1}, {"a": 2}]

    def test_range_no_overlap_returns_empty(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(start_cycle=5, frames=[{"a": 1}])
        assert cf[100:200] == []

    def test_step_raises(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(start_cycle=0, frames=[{}, {}, {}])
        with pytest.raises(TypeError, match="step"):
            cf[0:3:2]

    def test_empty_data_slice(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(start_cycle=0, frames=[])
        assert cf[0:10] == []


class TestCyclesFramesTypeErrors:
    def test_string_key_raises(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(start_cycle=0, frames=[{}])
        with pytest.raises(TypeError, match="str"):
            cf["foo"]  # pyright: ignore[reportArgumentType, reportCallIssue, reportIndexIssue]

    def test_float_key_raises(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(start_cycle=0, frames=[{}])
        with pytest.raises(TypeError, match="float"):
            cf[1.5]  # pyright: ignore[reportArgumentType, reportCallIssue, reportIndexIssue]


class TestCyclesFramesIter:
    def test_iter_yields_all_frames(self) -> None:
        frames: list[dict[str, object]] = [{"a": 1}, {"a": 2}, {"a": 3}]
        cf = CyclesFrames(start_cycle=5, frames=frames)
        assert list(cf) == frames

    def test_iter_empty(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(start_cycle=0, frames=[])
        assert list(cf) == []

    def test_iter_preserves_order(self) -> None:
        frames: list[dict[str, object]] = [{"v": i} for i in range(5)]
        cf = CyclesFrames(start_cycle=10, frames=frames)
        for i, frame in builtins.enumerate(cf):
            assert frame == {"v": i}

    def test_iter_with_list_record(self) -> None:
        """Iter works with list[Record] frame type."""
        r0 = Record(record_id=0, event_source="A", event_type="tick", cycle=0, data_dict={})
        r1 = Record(record_id=1, event_source="A", event_type="tick", cycle=1, data_dict={})
        cf: CyclesFrames[list[Record]] = CyclesFrames(start_cycle=0, frames=[[r0], [r1]])
        result = list(cf)
        assert result == [[r0], [r1]]

    def test_multiple_iterations(self) -> None:
        """Can iterate multiple times over the same CyclesFrames."""
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(
            start_cycle=0, frames=[{"a": 1}, {"a": 2}],
        )
        assert list(cf) == list(cf)


class TestCyclesFramesEnumerate:
    def test_enumerate_yields_cycle_and_frame(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(
            start_cycle=5, frames=[{"a": 1}, {"a": 2}, {"a": 3}],
        )
        result = list(cf.enumerate())
        assert result == [(5, {"a": 1}), (6, {"a": 2}), (7, {"a": 3})]

    def test_enumerate_zero_based(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(
            start_cycle=0, frames=[{"x": 10}, {"x": 20}],
        )
        result = list(cf.enumerate())
        assert result == [(0, {"x": 10}), (1, {"x": 20})]

    def test_enumerate_empty(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(start_cycle=0, frames=[])
        assert list(cf.enumerate()) == []

    def test_enumerate_large_offset(self) -> None:
        cf: CyclesFrames[dict[str, object]] = CyclesFrames(
            start_cycle=1_000_000, frames=[{"v": 1}, {"v": 2}],
        )
        result = list(cf.enumerate())
        assert result[0] == (1_000_000, {"v": 1})
        assert result[1] == (1_000_001, {"v": 2})

    def test_enumerate_with_list_record(self) -> None:
        r = Record(record_id=0, event_source="A", event_type="tick", cycle=3, data_dict={})
        cf: CyclesFrames[list[Record]] = CyclesFrames(start_cycle=3, frames=[[r]])
        result = list(cf.enumerate())
        assert result == [(3, [r])]


# ===========================================================================
# Trace.signals_by_cycle() — hand-crafted records
# ===========================================================================

def _make_signal_events() -> list[Record]:
    """Hand-crafted read/write events for signals_by_cycle testing.

    Simulates: signal 'data' written with values [10, 20, 30] at cycles 0, 1, 2.
    Reads at cycles 0, 1, 2 with values [0, 10, 20] (latency=1 behavior).
    """
    Recorder.clear()
    Recorder.set_mode(RecorderMode.RECORD_ONLY)

    for cycle, val in [(0, 10), (1, 20), (2, 30)]:
        Recorder.record(
            event_source="P", event_type="signal_write", cycle=cycle,
            signal_name="data", clock_name="sys", writer="P", value=val,
        )

    for cycle, val in [(0, 0), (1, 10), (2, 20)]:
        Recorder.record(
            event_source="C", event_type="signal_read", cycle=cycle,
            signal_name="data", clock_name="sys", reader="C", value=val,
        )

    for cycle in [0, 1, 2]:
        Recorder.record(event_source="sys", event_type="clock_tick", cycle=cycle)

    return Recorder.get_events()


class TestSignalsByCycleEmpty:
    def test_empty_trace(self) -> None:
        trace = Trace([])
        cf = trace.signals_by_cycle()
        assert len(cf) == 0
        assert cf.start_cycle == 0


class TestSignalsByCycleReads:
    def test_values_from_reads(self) -> None:
        """Default source (READS) returns consumer-observed values."""
        trace = Trace(_make_signal_events())
        cf = trace.signals_by_cycle()
        assert cf[0]["data"] == 0
        assert cf[1]["data"] == 10
        assert cf[2]["data"] == 20

    def test_frame_keys_are_signal_names(self) -> None:
        trace = Trace(_make_signal_events())
        cf = trace.signals_by_cycle()
        assert "data" in cf[0]

    def test_start_and_end_cycle(self) -> None:
        trace = Trace(_make_signal_events())
        cf = trace.signals_by_cycle()
        assert cf.start_cycle == 0
        assert cf.end_cycle == 3

    def test_values_are_python_ints(self) -> None:
        """signals_by_cycle converts numpy types to Python int."""
        trace = Trace(_make_signal_events())
        cf = trace.signals_by_cycle()
        val = cf[1]["data"]
        assert type(val) is int  # noqa: E721 — strict type check
        assert val == 10


class TestSignalsByCycleWrites:
    def test_writes_source(self) -> None:
        """WRITES source shows values on the cycle they were written."""
        trace = Trace(_make_signal_events())
        cf = trace.signals_by_cycle(source=SignalTraceSource.WRITES)
        assert cf[0]["data"] == 10
        assert cf[1]["data"] == 20
        assert cf[2]["data"] == 30


class TestSignalsByCycleSlice:
    def test_slice_returns_correct_frames(self) -> None:
        trace = Trace(_make_signal_events())
        cf = trace.signals_by_cycle(source=SignalTraceSource.WRITES)
        frames = cf[1:3]
        assert len(frames) == 2
        assert frames[0]["data"] == 20
        assert frames[1]["data"] == 30


class TestSignalsByCycleMultipleSignals:
    def test_multiple_signals(self) -> None:
        """Two signals in the same trace appear in the same frame."""
        Recorder.clear()
        Recorder.set_mode(RecorderMode.RECORD_ONLY)
        Recorder.record(
            event_source="C", event_type="signal_read", cycle=0,
            signal_name="alpha", clock_name="sys", reader="C", value=100,
        )
        Recorder.record(
            event_source="C", event_type="signal_read", cycle=0,
            signal_name="beta", clock_name="sys", reader="C", value=200,
        )
        trace = Trace(Recorder.get_events())
        cf = trace.signals_by_cycle()
        assert cf[0]["alpha"] == 100
        assert cf[0]["beta"] == 200


# ===========================================================================
# Trace.records_by_cycle() — hand-crafted records
# ===========================================================================

class TestRecordsByCycleEmpty:
    def test_empty_trace(self) -> None:
        trace = Trace([])
        cf = trace.records_by_cycle()
        assert len(cf) == 0
        assert cf.start_cycle == 0


class TestRecordsByCycle:
    def test_groups_by_cycle(self) -> None:
        trace = Trace(_make_signal_events())
        cf = trace.records_by_cycle()
        for cycle in range(3):
            assert len(cf[cycle]) > 0

    def test_frame_contains_records(self) -> None:
        trace = Trace(_make_signal_events())
        cf = trace.records_by_cycle()
        for record in cf[0]:
            assert isinstance(record, Record)

    def test_all_events_accounted_for(self) -> None:
        events = _make_signal_events()
        trace = Trace(events)
        cf = trace.records_by_cycle()
        total = sum(len(cf[c]) for c in range(cf.start_cycle, cf.end_cycle))
        assert total == len(events)

    def test_event_types_present(self) -> None:
        """Each cycle's records preserve the original event types."""
        trace = Trace(_make_signal_events())
        cf = trace.records_by_cycle()
        types_at_0 = {r.event_type for r in cf[0]}
        assert "signal_write" in types_at_0
        assert "signal_read" in types_at_0
        assert "clock_tick" in types_at_0

    def test_events_preserve_order(self) -> None:
        """Events within a cycle maintain their original order."""
        trace = Trace(_make_signal_events())
        cf = trace.records_by_cycle()
        cycle_0_ids = [r.record_id for r in cf[0]]
        assert cycle_0_ids == sorted(cycle_0_ids)

    def test_start_and_end_cycle(self) -> None:
        trace = Trace(_make_signal_events())
        cf = trace.records_by_cycle()
        assert cf.start_cycle == 0
        assert cf.end_cycle == 3

    def test_sparse_cycles_filled(self) -> None:
        """Cycles with no events get empty lists."""
        Recorder.clear()
        Recorder.set_mode(RecorderMode.RECORD_ONLY)
        Recorder.record(event_source="A", event_type="clock_tick", cycle=0)
        Recorder.record(event_source="A", event_type="clock_tick", cycle=5)
        trace = Trace(Recorder.get_events())
        cf = trace.records_by_cycle()
        assert cf.start_cycle == 0
        assert cf.end_cycle == 6
        assert len(cf[0]) == 1
        assert len(cf[3]) == 0  # gap cycle
        assert len(cf[5]) == 1

    def test_slice(self) -> None:
        trace = Trace(_make_signal_events())
        cf = trace.records_by_cycle()
        frames = cf[0:2]
        assert len(frames) == 2
        assert all(isinstance(f, list) for f in frames)
