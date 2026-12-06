"""Tests for clockwork.export_wavedrom — WaveDrom WaveJSON export."""

import json

import pytest

from clockwork.recorder import Recorder, RecorderMode
from clockwork.trace import Trace, SignalTraceSource
from clockwork.export_wavedrom import (
    trace_to_wavedrom,
    _WAVE_POSEDGE_CLK, # pyright: ignore[reportPrivateUsage]
    _WAVE_HOLD, # pyright: ignore[reportPrivateUsage]
    _WAVE_NEW_DATA, # pyright: ignore[reportPrivateUsage]
)


# ---------------------------------------------------------------------------
# Helpers — hand-crafted records
# ---------------------------------------------------------------------------

def _make_trace_lat1() -> Trace:
    """Signal 'data': writes [10, 20, 30] at cycles 0-2, reads [0, 10, 20] at cycles 0-2."""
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
    return Trace(Recorder.get_events())


def _make_trace_two_signals() -> Trace:
    """Two signals: 'alpha' and 'beta', reads at cycles 0-2."""
    Recorder.clear()
    Recorder.set_mode(RecorderMode.RECORD_ONLY)
    for cycle, val in [(0, 100), (1, 200), (2, 200)]:
        Recorder.record(
            event_source="C", event_type="signal_read", cycle=cycle,
            signal_name="alpha", clock_name="sys", reader="C", value=val,
        )
    for cycle, val in [(0, 5), (1, 5), (2, 10)]:
        Recorder.record(
            event_source="C", event_type="signal_read", cycle=cycle,
            signal_name="beta", clock_name="sys", reader="C", value=val,
        )
    return Trace(Recorder.get_events())


def _make_trace_held_value() -> Trace:
    """Signal 'data' holds the same value across all cycles."""
    Recorder.clear()
    Recorder.set_mode(RecorderMode.RECORD_ONLY)
    for cycle in [0, 1, 2]:
        Recorder.record(
            event_source="C", event_type="signal_read", cycle=cycle,
            signal_name="data", clock_name="sys", reader="C", value=42,
        )
    return Trace(Recorder.get_events())


# ---------------------------------------------------------------------------
# Structure tests
# ---------------------------------------------------------------------------

class TestWaveJsonStructure:
    def test_returns_dict_with_signal_key(self) -> None:
        trace = _make_trace_lat1()
        result = trace_to_wavedrom(trace)
        assert "signal" in result

    def test_json_serializable(self) -> None:
        trace = _make_trace_lat1()
        result = trace_to_wavedrom(trace)
        serialized = json.dumps(result)
        assert len(serialized) > 0

    def test_roundtrip_through_json(self) -> None:
        trace = _make_trace_lat1()
        result = trace_to_wavedrom(trace)
        assert json.loads(json.dumps(result)) == result

    def test_empty_trace(self) -> None:
        trace = Trace([])
        result = trace_to_wavedrom(trace)
        assert result["signal"] == []

    def test_empty_trace_with_title(self) -> None:
        trace = Trace([])
        result = trace_to_wavedrom(trace, title="Empty")
        assert result["signal"] == []
        assert result["head"] == {"text": "Empty"}


# ---------------------------------------------------------------------------
# Clock signal
# ---------------------------------------------------------------------------

class TestClockSignal:
    def test_clock_is_first_signal(self) -> None:
        trace = _make_trace_lat1()
        result = trace_to_wavedrom(trace)
        signals = result["signal"]
        assert isinstance(signals, list)
        assert signals[0]["name"] == "clk"

    def test_clock_custom_name(self) -> None:
        trace = _make_trace_lat1()
        result = trace_to_wavedrom(trace, clock_name="sys_clk")
        signals = result["signal"]
        assert isinstance(signals, list)
        assert signals[0]["name"] == "sys_clk"

    def test_clock_wave_pattern(self) -> None:
        """Clock starts with posedge, then holds."""
        trace = _make_trace_lat1()
        result = trace_to_wavedrom(trace)
        signals = result["signal"]
        assert isinstance(signals, list)
        wave = signals[0]["wave"] # pyright: ignore[reportUnknownVariableType]
        assert isinstance(wave, str)
        assert wave[0] == _WAVE_POSEDGE_CLK
        assert all(c == _WAVE_HOLD for c in wave[1:])

    def test_clock_wave_length_matches_cycles(self) -> None:
        trace = _make_trace_lat1()
        result = trace_to_wavedrom(trace)
        signals = result["signal"]
        assert isinstance(signals, list)
        wave = signals[0]["wave"] # pyright: ignore[reportUnknownVariableType]
        assert isinstance(wave, str)
        assert len(wave) == 3  # 3 cycles


# ---------------------------------------------------------------------------
# Data signals — wave characters
# ---------------------------------------------------------------------------

class TestWaveCharacters:
    def test_changing_values_use_new_data_marker(self) -> None:
        """Each new value produces '=' in the wave string."""
        trace = _make_trace_lat1()
        result = trace_to_wavedrom(trace)
        signals = result["signal"]
        assert isinstance(signals, list)
        data_sig = next(s for s in signals if s["name"] == "data") # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
        wave = data_sig["wave"] # pyright: ignore[reportUnknownVariableType]
        assert isinstance(wave, str)
        assert wave.count(_WAVE_NEW_DATA) == 3  # 0, 10, 20 all different

    def test_held_value_uses_hold_marker(self) -> None:
        """Same value across cycles produces '.' after the first."""
        trace = _make_trace_held_value()
        result = trace_to_wavedrom(trace)
        signals = result["signal"]
        assert isinstance(signals, list)
        data_sig = next(s for s in signals if s["name"] == "data") # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
        wave = data_sig["wave"] # pyright: ignore[reportUnknownVariableType]
        assert isinstance(wave, str)
        # First cycle: new data, next two: hold
        assert wave == f"{_WAVE_NEW_DATA}{_WAVE_HOLD}{_WAVE_HOLD}"

    def test_partial_hold(self) -> None:
        """Signal changes then holds."""
        trace = _make_trace_two_signals()
        result = trace_to_wavedrom(trace)
        signals = result["signal"]
        assert isinstance(signals, list)
        # beta: 5, 5, 10 → =, ., =
        beta_sig = next(s for s in signals if s["name"] == "beta") # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
        wave = beta_sig["wave"] # pyright: ignore[reportUnknownVariableType]
        assert isinstance(wave, str)
        assert wave == f"{_WAVE_NEW_DATA}{_WAVE_HOLD}{_WAVE_NEW_DATA}"


# ---------------------------------------------------------------------------
# Data values
# ---------------------------------------------------------------------------

class TestDataValues:
    def test_data_values_match_changes(self) -> None:
        """The data array has one entry per '=' in the wave string."""
        trace = _make_trace_lat1()
        result = trace_to_wavedrom(trace)
        signals = result["signal"]
        assert isinstance(signals, list)
        data_sig = next(s for s in signals if s["name"] == "data") # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
        wave = data_sig["wave"] # pyright: ignore[reportUnknownVariableType]
        data = data_sig["data"] # pyright: ignore[reportUnknownVariableType]
        assert isinstance(wave, str)
        assert isinstance(data, list)
        assert len(data) == wave.count(_WAVE_NEW_DATA) # pyright: ignore[reportUnknownArgumentType]

    def test_data_values_are_strings(self) -> None:
        trace = _make_trace_lat1()
        result = trace_to_wavedrom(trace)
        signals = result["signal"]
        assert isinstance(signals, list)
        data_sig = next(s for s in signals if s["name"] == "data") # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
        data = data_sig["data"] # pyright: ignore[reportUnknownVariableType]
        assert isinstance(data, list)
        assert all(isinstance(v, str) for v in data) # pyright: ignore[reportUnknownVariableType]

    def test_data_values_correct(self) -> None:
        """Reads: [0, 10, 20] — all different, so 3 data entries."""
        trace = _make_trace_lat1()
        result = trace_to_wavedrom(trace)
        signals = result["signal"]
        assert isinstance(signals, list)
        data_sig = next(s for s in signals if s["name"] == "data") # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
        data = data_sig["data"] # pyright: ignore[reportUnknownVariableType]
        assert isinstance(data, list)
        assert data == ["0", "10", "20"]

    def test_held_value_no_duplicate_data(self) -> None:
        """Held signal has only one data entry."""
        trace = _make_trace_held_value()
        result = trace_to_wavedrom(trace)
        signals = result["signal"]
        assert isinstance(signals, list)
        data_sig = next(s for s in signals if s["name"] == "data") # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
        data = data_sig["data"] # pyright: ignore[reportUnknownVariableType]
        assert isinstance(data, list)
        assert data == ["42"]


# ---------------------------------------------------------------------------
# Source selection
# ---------------------------------------------------------------------------

class TestSourceSelection:
    def test_reads_is_default(self) -> None:
        trace = _make_trace_lat1()
        reads = trace_to_wavedrom(trace)
        explicit = trace_to_wavedrom(trace, source=SignalTraceSource.READS)
        assert reads == explicit

    def test_writes_source(self) -> None:
        trace = _make_trace_lat1()
        result = trace_to_wavedrom(trace, source=SignalTraceSource.WRITES)
        signals = result["signal"]
        assert isinstance(signals, list)
        data_sig = next(s for s in signals if s["name"] == "data") # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType]
        data = data_sig["data"] # pyright: ignore[reportUnknownVariableType]
        assert isinstance(data, list)
        # Writes: 10, 20, 30
        assert data == ["10", "20", "30"]

    def test_both_raises(self) -> None:
        trace = _make_trace_lat1()
        with pytest.raises(ValueError, match="BOTH"):
            trace_to_wavedrom(trace, source=SignalTraceSource.BOTH)


# ---------------------------------------------------------------------------
# Title
# ---------------------------------------------------------------------------

class TestTitle:
    def test_no_title_by_default(self) -> None:
        trace = _make_trace_lat1()
        result = trace_to_wavedrom(trace)
        assert "head" not in result

    def test_title_in_head(self) -> None:
        trace = _make_trace_lat1()
        result = trace_to_wavedrom(trace, title="My Pipeline")
        assert result["head"] == {"text": "My Pipeline"}


# ---------------------------------------------------------------------------
# Multiple signals
# ---------------------------------------------------------------------------

class TestMultipleSignals:
    def test_signal_count(self) -> None:
        """Two data signals + clock = 3 signal entries."""
        trace = _make_trace_two_signals()
        result = trace_to_wavedrom(trace)
        signals = result["signal"]
        assert isinstance(signals, list)
        assert len(signals) == 3 # pyright: ignore[reportUnknownArgumentType]

    def test_signal_names(self) -> None:
        trace = _make_trace_two_signals()
        result = trace_to_wavedrom(trace)
        signals = result["signal"]
        assert isinstance(signals, list)
        names = [s["name"] for s in signals] # pyright: ignore[reportUnknownVariableType]
        assert "clk" in names
        assert "alpha" in names
        assert "beta" in names
