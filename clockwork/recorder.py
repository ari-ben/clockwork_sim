"""
Structured event recording for simulation observability.

This module provides a global recorder that captures structured events
during simulation (e.g., clock ticks, signal reads/writes, module processing).
Events are stored as (event_type: str, data: dict) tuples and can be:
- Recorded silently
- Recorded and logged in real time
- Retrieved later for analysis, visualization, or export

The recorder is designed to be:
- Low overhead (no-op when disabled)
- Thread-safe for single-threaded simulation (which is the current model)
- Easy to enable/disable per simulation run
"""

from enum import Enum, auto
from typing import ClassVar, List, Any, final, NamedTuple
import logging

logger = logging.getLogger("clockwork.recorder")


class RecorderMode(Enum):
    """
    Defines the operating mode of the global Recorder.

    Modes control whether events are recorded and/or logged immediately.
    """
    DISABLED = auto()
    """Do not record or log any events. `record()` is a no-op."""

    RECORD_ONLY = auto()
    """Record events to internal storage. No logging output."""

    RECORD_AND_LOG = auto()
    """Record events and emit each one via the standard logging module."""


class Record(NamedTuple):
    record_id: int
    event_source: str
    event_type: str
    cycle: int
    data_dict: dict[str,Any]


@final
class Recorder:
    """
    Global event recorder for simulation infrastructure.

    This class uses class-level state to provide a simple, zero-config
    recording interface. It is intended to be used as follows:

    1. Call `Recorder.clear()` to reset (optional but recommended)
    2. Call `Recorder.set_mode()` to enable recording
    3. Run simulation — components automatically call `Recorder.record()`
    4. Call `Recorder.get_events()` to retrieve structured trace data
    5. (Optional) Call `Recorder.set_mode(RecorderMode.DISABLED)` to stop

    The recorder is **not** thread-safe for concurrent simulations,
    but this is acceptable for single-process, cycle-accurate simulation.
    """

    _mode: ClassVar[RecorderMode] = RecorderMode.DISABLED
    """Current operating mode of the recorder."""

    _events: ClassVar[List[Record]] = []
    """Internal storage for recorded events. Each event is (type, data)."""

    _next_id: ClassVar[int] = 0
    """Auto-incrementing record ID counter."""

    @classmethod
    def set_mode(cls, mode: RecorderMode) -> None:
        """
        Set the recorder's operating mode.

        This method does **not** clear existing events. To start with a clean
        slate, call `clear()` before or after changing mode.

        Parameters
        ----------
        mode : RecorderMode
            The new mode. Use `RecorderMode.DISABLED` to stop recording.
        """
        cls._mode = mode

    @classmethod
    def record(cls, *, event_source: str, event_type: str, cycle: int, **data: Any) -> None:
        """
        Record a structured event.

        If the current mode is `DISABLED`, this method returns immediately.
        If mode is `RECORD_AND_LOG`, the event is also emitted via logging.

        Events are stored as `(event_type, data)` where `data` is a dict
        of arbitrary key-value pairs describing the event.

        Parameters
        ----------
        event_type : str
            A short, consistent identifier for the event kind
            (e.g., "clock_tick", "signal_write").
        **data : Any
            Key-value pairs describing the event context.
        """
        if cls._mode == RecorderMode.DISABLED:
            return
        
        record_id = cls._next_id
        cls._next_id += 1

        cls._events.append(Record(
            record_id=record_id,
            event_source=event_source,
            event_type=event_type,
            cycle=cycle,
            data_dict=data,
        ))
        
        if cls._mode == RecorderMode.RECORD_AND_LOG:
            logger.debug(f"[cycle={cycle}]:[{event_source}]:[{event_type}]: {data}")

    @classmethod
    def get_events(cls) -> List[Record]:
        """
        Retrieve all recorded events.

        Returns a **copy** of the internal event list to prevent accidental
        mutation of the recorder's state.

        Returns
        -------
        List[Record]
            A list of (event_type, data_dict) tuples in chronological order.
        """
        return cls._events.copy()

    @classmethod
    def clear(cls) -> None:
        """
        Clear all recorded events.

        This does not change the current mode — recording will continue
        if the mode is not DISABLED.
        """
        cls._events.clear()
        cls._next_id = 0
