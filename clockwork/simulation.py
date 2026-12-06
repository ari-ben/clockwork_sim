"""
Top-level simulation controller.

The Simulation class coordinates the full lifecycle of a cycle-accurate hardware model:
from elaboration through sealing, orchestration, and cycle execution.
It enforces correct phase ordering and encapsulates global state management.
"""

from .core import SimContext, SimState
from .orchestrator import Orchestrator
from .recorder import Record, Recorder, RecorderMode


class Simulation:
    """
    Coordinates the execution of a cycle-accurate hardware simulation.

    This class ensures proper sequencing of simulation phases:
    1. User builds module hierarchy and connects signals
    2. User calls ``prepare()`` to seal, validate, and schedule
    3. User repeatedly calls ``run_cycle()`` to advance simulation

    After ``prepare()``, no new modules, signals, or connections may be created.
    """
    # TODO: Replace global Recorder with per-simulation instance
    # when concurrent simulation support is added.

    __slots__ = ("_orchestrator", "_recording_mode", "_ctx")

    def __init__(self) -> None:
        """Create a new simulation instance."""
        self._orchestrator: Orchestrator | None = None
        self._ctx = SimContext()
        self._recording_mode: RecorderMode = RecorderMode.DISABLED
    
    @property
    def recording_mode(self) -> RecorderMode:
        """Get the current recording mode for this simulation."""
        return self._recording_mode
    
    @property
    def sim_ctx(self) -> SimContext:
        return self._ctx
    
    @recording_mode.setter
    def recording_mode(self, mode: RecorderMode) -> None:
        """Set the recording mode for this simulation."""
        self._recording_mode = mode
        Recorder.set_mode(mode)

    def clear_recorder(self) -> None:
        """Clear all recorded events in the global recorder."""
        Recorder.clear()
    
    def get_recorded_events(self) -> list[Record]:
        """Retrieve all recorded events from the global recorder."""
        return Recorder.get_events()

    def prepare(self) -> None:
        """
        Finalize the simulation model and prepare for execution.

        This method:
        - Seals all modules (prevents further submodule addition)
        - Seals and lints all signals (validates connectivity)
        - Builds a topological execution schedule via Orchestrator

        Must be called exactly once before ``run_cycle()``.
        """
        if self._ctx.state is not SimState.ELABORATE:
            raise RuntimeError(f"Cannot prepare outside of SimState.ELABORATE state, current state '{self._ctx.state}'")
        
        # Validate at least one module exists
        if not self._ctx.modules:
            raise RuntimeError("No modules to simulate. Add at least one module before preparing.")

        # Build execution schedule
        orchestrator = Orchestrator(ctx=self._ctx)
        orchestrator.build()
        self._orchestrator = orchestrator

        self._ctx.prepare()

    def run_cycle(self) -> None:
        """
        Execute one full simulation cycle.

        Performs two phases in order:
        1. Combinational phase: All modules process() level-by-level,
            in topological order. Combinational logic settles.
        2. Clock phase: All clocks tick(), capturing registered signal values.

        Raises:
            RuntimeError: if called before ``prepare()``
        """
        if self._ctx.state is not SimState.SIMULATE:
            raise RuntimeError(f"Cannot run cycle outside of SimState.SIMULATE state, current state '{self._ctx.state}'")
        
        assert self._orchestrator is not None

        # Phase 1: combinational + registered logic evaluation
        self._orchestrator.run_cycle()

        # Phase 2: clock edges → capture registered values
        for clock in self._ctx.clocks:
            clock.tick()

    def run_cycles(self, num_cycles: int) -> None:
        """
        Execute multiple full simulation cycles.

        Parameters
        ----------
        num_cycles : int
            Number of cycles to execute.

        Raises:
            RuntimeError: if called before ``prepare()``
        """
        for _ in range(num_cycles):
            self.run_cycle()

    def _reset_for_testing(self) -> None:
        """
        Reset internal state for unit testing purposes.

        Internal use only. Clears the prepared state to allow re-preparation.
        Used exclusively by test fixtures.
        """
        self._orchestrator = None
        # TODO(ariben): reset the context
        self._recording_mode = RecorderMode.DISABLED

        # Reset global state
        Recorder.clear()
        # TODO(ariben): Reset Module, Signal, Clock global registries as well

