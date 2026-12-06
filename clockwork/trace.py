"""
Trace analysis utilities for Clockwork simulations.

Provides the Trace class which wraps a list of Record events and exposes
typed, lazy-cached pandas DataFrames for analysis. Built-in views include
writes, reads, processes, and ticks. Users can register custom views via
predicates for domain-specific analysis (e.g., entity tracking).

Example::

    from clockwork.recorder import Recorder
    from clockwork.trace import Trace

    # After simulation...
    trace = Trace(Recorder.get_events())

    trace.writes      # DataFrame of signal write events
    trace.reads       # DataFrame of signal read events
    trace.all         # Everything in one flat DataFrame

    # Pivot: cycle × signal_name value table
    trace.signal_trace()

    # Custom view
    trace.register("uops", predicate=lambda r: "uop_id" in r.data_dict)
    trace.uops        # DataFrame of uop-related events
"""

from __future__ import annotations
import builtins
from enum import Enum, auto
from typing import Callable, Generic, Iterator, TypeVar, overload
import numpy as np
import pandas as pd
from .recorder import Record

T = TypeVar("T")


class SignalTraceSource(Enum):
    """Which signal events to include in a signal_trace pivot."""

    READS = auto()
    """Values as observed by consumers (default, reflects latency)."""

    WRITES = auto()
    """Values as staged by producers (before latency)."""

    BOTH = auto()
    """Both reads and writes, with a MultiIndex column: (signal_name, 'read'|'write')."""


class CyclesFrames(Generic[T]):
    """Cycle-indexed frames with offset support.

    A contiguous array of per-cycle data, indexed by absolute cycle
    number. Supports O(1) lookup by cycle and slicing in cycle space
    (not array space).

    The frame type ``T`` varies by use case:

    - ``CyclesFrames[dict[str, object]]`` from ``signals_by_cycle()`` —
      each frame maps signal names to values.
    - ``CyclesFrames[list[Record]]`` from ``records_by_cycle()`` —
      each frame is a list of raw events for that cycle.

    Parameters
    ----------
    start_cycle : int
        The first cycle in the data.
    frames : list[T]
        Per-cycle data. ``frames[0]`` corresponds to ``start_cycle``,
        ``frames[1]`` to ``start_cycle + 1``, etc.

    Example::

        signals = trace.signals_by_cycle()
        signals[0]        # signal values at cycle 0
        signals[10:20]    # signal values for cycles 10–19 (half-open)

        records = trace.records_by_cycle()
        records[0]        # list of Record events at cycle 0
    """

    __slots__ = ("_start_cycle", "_frames")

    def __init__(self, start_cycle: int, frames: list[T]) -> None:
        self._start_cycle = start_cycle
        self._frames = frames

    @property
    def start_cycle(self) -> int:
        """First cycle in the data (inclusive)."""
        return self._start_cycle

    @property
    def end_cycle(self) -> int:
        """One past the last cycle (exclusive, like ``range``)."""
        return self._start_cycle + len(self._frames)

    @property
    def frames(self) -> list[T]:
        """The raw per-cycle frames (read-only reference)."""
        return self._frames

    def __len__(self) -> int:
        return len(self._frames)

    @overload
    def __getitem__(self, cycle: int) -> T: ...
    @overload
    def __getitem__(self, cycle: slice) -> list[T]: ...

    def __getitem__(
        self, cycle: int | slice,
    ) -> T | list[T]:
        """Access by absolute cycle number.

        Parameters
        ----------
        cycle : int | slice
            An integer returns a single frame. A slice returns a list
            of frames. Slice start/stop are in **cycle space**, not
            array space. Step is not supported.

        Raises
        ------
        IndexError
            If the cycle is outside ``[start_cycle, end_cycle)``.
        TypeError
            If a slice step is provided.
        """
        if isinstance(cycle, int):
            idx = cycle - self._start_cycle
            if not 0 <= idx < len(self._frames):
                raise IndexError(
                    f"Cycle {cycle} not in range "
                    f"[{self._start_cycle}, {self.end_cycle})."
                )
            return self._frames[idx]

        if isinstance(cycle, slice): # pyright: ignore[reportUnnecessaryIsInstance]
            if cycle.step is not None:
                raise TypeError("CyclesFrames slicing does not support step.")
            start = cycle.start if cycle.start is not None else self._start_cycle
            stop = cycle.stop if cycle.stop is not None else self.end_cycle
            lo = max(start - self._start_cycle, 0)
            hi = min(stop - self._start_cycle, len(self._frames))
            return self._frames[lo:hi]

        raise TypeError(f"Expected int or slice, got {type(cycle).__name__}.")

    def __iter__(self) -> Iterator[T]:
        """Iterate over frames in cycle order."""
        return iter(self._frames)

    def enumerate(self) -> Iterator[tuple[int, T]]:
        """Iterate over (cycle_number, frame) pairs.

        Yields
        ------
        tuple[int, T]
            ``(absolute_cycle, frame)`` for each cycle in order.

        Example::

            for cycle, records in trace.records_by_cycle().enumerate():
                print(f"Cycle {cycle}: {len(records)} events")
        """
        for i, frame in builtins.enumerate(self._frames):
            yield self._start_cycle + i, frame


# Reserved attribute names that cannot be used for custom views.
_RESERVED_NAMES = frozenset({
    "events", "writes", "reads", "processes", "ticks", "all",
    "signal_trace", "signals_by_cycle", "records_by_cycle", "register",
})


def _records_to_dataframe(records: list[Record]) -> pd.DataFrame:
    """Convert a list of Records into a flat DataFrame.

    Each Record's data_dict entries are flattened into top-level columns.
    The record_id is preserved as the first column for join operations.
    """
    if not records:
        return pd.DataFrame()

    rows: list[dict[str, object]] = []
    for r in records:
        row: dict[str, object] = {
            "record_id": r.record_id,
            "cycle": r.cycle,
            "source": r.event_source,
            "event": r.event_type,
        }
        row.update(r.data_dict)
        rows.append(row)
    return pd.DataFrame(rows)


def _filter_records(
    events: list[Record],
    event_type: str,
) -> list[Record]:
    """Filter records by event_type string."""
    return [e for e in events if e.event_type == event_type]


class Trace:
    """Lazy, cached analysis wrapper around simulation Records.

    Constructed from a list of Record events (typically from
    ``Recorder.get_events()``). Exposes typed DataFrames as cached
    properties and supports user-defined custom views via ``register()``.

    Parameters
    ----------
    events : list[Record]
        The raw simulation events. Stored as-is (not copied) for
        efficiency; callers should not mutate the list after passing it.
    """

    __slots__ = ("_events", "_cache", "_custom_predicates")

    def __init__(self, events: list[Record]) -> None:
        self._events = events
        self._cache: dict[str, pd.DataFrame] = {}
        self._custom_predicates: dict[str, Callable[[Record], bool]] = {}

    # ------------------------------------------------------------------
    # Built-in views (lazy, cached)
    # ------------------------------------------------------------------

    @property
    def events(self) -> list[Record]:
        """The raw event list (read-only reference)."""
        return self._events

    @property
    def writes(self) -> pd.DataFrame:
        """DataFrame of signal_write events.

        Columns: record_id, cycle, source, event, signal_name, clock_name,
        writer, value, plus any user-added keys from data_dict.
        """
        return self._get_or_build("writes", "signal_write")

    @property
    def reads(self) -> pd.DataFrame:
        """DataFrame of signal_read events.

        Columns: record_id, cycle, source, event, signal_name, clock_name,
        reader, value, plus any user-added keys from data_dict.
        """
        return self._get_or_build("reads", "signal_read")

    @property
    def processes(self) -> pd.DataFrame:
        """DataFrame of module_process events."""
        return self._get_or_build("processes", "module_process")

    @property
    def ticks(self) -> pd.DataFrame:
        """DataFrame of clock_tick events."""
        return self._get_or_build("ticks", "clock_tick")

    @property
    def all(self) -> pd.DataFrame:
        """All events in one flat DataFrame.

        Useful for ad-hoc queries, but has NaN in columns that don't
        apply to every event type. Use typed views (writes, reads, etc.)
        for cleaner analysis.
        """
        if "all" not in self._cache:
            self._cache["all"] = _records_to_dataframe(self._events)
        return self._cache["all"].copy()  # Return a copy to prevent accidental mutation

    # ------------------------------------------------------------------
    # Derived views
    # ------------------------------------------------------------------

    def signal_trace(
        self,
        source: SignalTraceSource = SignalTraceSource.READS,
    ) -> pd.DataFrame:
        """Pivot signal events into a cycle × signal_name value table.

        Parameters
        ----------
        source : SignalTraceSource
            Which events to pivot:
            - ``READS`` (default): what consumers observed (post-latency).
            - ``WRITES``: what producers staged (pre-latency).
            - ``BOTH``: both, with MultiIndex columns ``(signal_name, 'read'|'write')``.

        Returns
        -------
        pd.DataFrame
            Index = cycle, columns = signal names (or MultiIndex for BOTH).
            Non-numeric values are preserved as-is (object dtype).
        """
        match source:
            case SignalTraceSource.READS:
                return self._pivot_signals(self.reads)
            case SignalTraceSource.WRITES:
                return self._pivot_signals(self.writes)
            case SignalTraceSource.BOTH:
                read_pivot = self._pivot_signals(self.reads, "read")
                write_pivot = self._pivot_signals(self.writes, "write")
                if read_pivot.empty and write_pivot.empty:
                    return pd.DataFrame()
                return pd.concat([read_pivot, write_pivot], axis=1).sort_index(axis=1)
            case _:
                raise ValueError(f"Unknown source: {source}")

    @staticmethod
    def _pivot_signals(
        df: pd.DataFrame,
        level_label: str | None = None,
    ) -> pd.DataFrame:
        """Pivot a reads or writes DataFrame into cycle × signal_name.

        Parameters
        ----------
        df : pd.DataFrame
            A typed DataFrame (from self.reads or self.writes).
        level_label : str | None
            If provided, adds a second column level with this label,
            producing a MultiIndex suitable for BOTH mode.
        """
        if df.empty:
            return pd.DataFrame()
        pivot = df.pivot_table(
            index="cycle",
            columns="signal_name",
            values="value",
            aggfunc="last",
        )
        if level_label is not None:
            pivot.columns = pd.MultiIndex.from_tuples(
                [(col, level_label) for col in pivot.columns],
                names=["signal_name", "source"],
            )
        return pivot

    def signals_by_cycle(
        self,
        source: SignalTraceSource = SignalTraceSource.READS,
    ) -> CyclesFrames[dict[str, object]]:
        """Signal values grouped by cycle.

        Each frame is a dict mapping signal names to their values for
        that cycle. Only non-NaN values are included. Numpy types are
        converted to Python ``int``.

        Parameters
        ----------
        source : SignalTraceSource
            Which events to use (same as ``signal_trace``).

        Returns
        -------
        CyclesFrames[dict[str, object]]
            Cycle-indexed signal frames. Access via
            ``data[cycle]`` or ``data[start:stop]``.
        """
        df = self.signal_trace(source=source)
        if df.empty:
            return CyclesFrames(start_cycle=0, frames=[])

        start_cycle = int(df.index.min())
        end_cycle = int(df.index.max())

        frames: list[dict[str, object]] = []
        for cycle in range(start_cycle, end_cycle + 1):
            frame: dict[str, object] = {}
            if cycle in df.index:
                for col in df.columns:
                    val = df.loc[cycle, col]  # pyright: ignore[reportUnknownMemberType]
                    if pd.notna(val):  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType]
                        assert isinstance(
                            val, (int, float, np.integer, np.floating),
                        ), f"Expected numeric value, got {type(val)}"
                        frame[str(col)] = int(round(val))
            frames.append(frame)

        return CyclesFrames(start_cycle=start_cycle, frames=frames)

    def records_by_cycle(self) -> CyclesFrames[list[Record]]:
        """Raw events grouped by cycle.

        Each frame is a list of :class:`Record` objects for that cycle,
        preserving the original event order. All event types are included
        (ticks, writes, reads, processes).

        Returns
        -------
        CyclesFrames[list[Record]]
            Cycle-indexed record frames. Access via
            ``data[cycle]`` or ``data[start:stop]``.
        """
        if not self._events:
            return CyclesFrames(start_cycle=0, frames=[])

        # Group events by cycle
        by_cycle: dict[int, list[Record]] = {}
        for e in self._events:
            by_cycle.setdefault(e.cycle, []).append(e)

        start_cycle = min(by_cycle)
        end_cycle = max(by_cycle)

        frames: list[list[Record]] = []
        for cycle in range(start_cycle, end_cycle + 1):
            frames.append(by_cycle.get(cycle, []))

        return CyclesFrames(start_cycle=start_cycle, frames=frames)

    # ------------------------------------------------------------------
    # Extensibility
    # ------------------------------------------------------------------

    def register(
        self,
        name: str,
        predicate: Callable[[Record], bool],
    ) -> None:
        """Register a custom view accessible as ``trace.<name>``.

        Parameters
        ----------
        name : str
            Attribute name for the custom view. Must not collide with
            built-in attributes.
        predicate : Callable[[Record], bool]
            Filter function applied to each Record. Records for which
            the predicate returns True are included in the view.

        Raises
        ------
        ValueError
            If name collides with a reserved attribute.
        """
        if name in _RESERVED_NAMES:
            raise ValueError(
                f"Cannot register custom view '{name}': "
                f"name is reserved. Reserved names: {sorted(_RESERVED_NAMES)}"
            )
        # Clear cached result if re-registering with a new predicate
        self._cache.pop(f"custom_{name}", None)
        self._custom_predicates[name] = predicate

    def __getattr__(self, name: str) -> pd.DataFrame:
        """Dynamic attribute access for registered custom views."""
        # __getattr__ is only called when normal attribute lookup fails,
        # so built-in properties are not affected.
        if name.startswith("_"):
            raise AttributeError(name)
        predicates = object.__getattribute__(self, "_custom_predicates")
        if name in predicates:
            cache = object.__getattribute__(self, "_cache")
            cache_key = f"custom_{name}"
            if cache_key not in cache:
                events = object.__getattribute__(self, "_events")
                filtered = [e for e in events if predicates[name](e)]
                cache[cache_key] = _records_to_dataframe(filtered)
            return cache[cache_key].copy()  # Return a copy to prevent accidental mutation
        raise AttributeError(
            f"'{type(self).__name__}' has no attribute '{name}'. "
            f"Did you forget to call trace.register('{name}', predicate=...)?"
        )

    # ------------------------------------------------------------------
    # Internal helpers
    # ------------------------------------------------------------------

    def _get_or_build(self, cache_key: str, event_type: str) -> pd.DataFrame:
        """Return cached DataFrame or build from filtered events."""
        if cache_key not in self._cache:
            filtered = _filter_records(self._events, event_type)
            self._cache[cache_key] = _records_to_dataframe(filtered)
        return self._cache[cache_key].copy()  # Return a copy to prevent accidental mutation
