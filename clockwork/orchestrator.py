"""
Orchestration of module execution order based on combinational dataflow.

The orchestrator computes a deterministic, cycle-accurate execution schedule
for all modules in the simulation. Only combinational (latency=0) signals
contribute to intra-cycle dependencies; registered (latency≥1) signals are
excluded from the dependency graph since their values are stable across a cycle.
"""

from __future__ import annotations
from collections import defaultdict, deque
from typing import final, TypeAlias, Any
from .core import Module, Signal, SimContext, SimState
from .recorder import Recorder


# DRY aliases for type-erased signals.
AnySignal: TypeAlias = Signal[Any]


class OrchestrationError(RuntimeError):
    """Raised when orchestration fails (e.g., combinational loop detected)."""
    pass


@final
class Orchestrator:
    """
    Coordinates execution order of modules based on combinational signal flow.

    After all modules and signals are sealed, the orchestrator builds a
    directed acyclic graph (DAG) where an edge A → B means "A must execute
    before B within the same simulation cycle" because B reads a combinational
    signal written by A.

    Registered signals (latency ≥ 1) do not create edges, as their values
    are latched from the previous cycle and safe to read at any time.
    """

    __slots__ = ("_levels", "_ctx", "_built")

    def __init__(self, ctx: SimContext) -> None:
        """Create an uninitialized orchestrator."""
        self._levels: tuple[tuple[Module, ...], ...] = ()
        self._built = False
        self._ctx = ctx
        if ctx.state is not SimState.ELABORATE:
            raise RuntimeError(f"Cannot create new Orchestrator outside of SimState.ELABORATE state, current state '{ctx.state}'")

    # --- Public API ---
    def build(self) -> None:
        """
        Analyze the signal graph and compute a leveled execution schedule.

        This method:
        - Collects all live modules via ``Module.get_all_instances()``
        - Builds a dependency graph using only latency=0 signals
        - Performs a Kahn's topological sort with level assignment
        - Detects combinational loops and raises ``OrchestrationError`` if found

        Must be called after all modules and signals are sealed.
        Can only be called once.
        """
        if self._ctx.state is not SimState.ELABORATE:
            raise RuntimeError(f"Cannot build outside of SimState.ELABORATE state, current state '{self._ctx.state}'")
        if (self._built):
            raise RuntimeError("Orchestrator can only be built once")
        self._built = True

        # TODO(ariben):
        # Verify all modules and signals are sealed before building schedule.
        # This prevents orchestrating partially-configured module hierarchies and signals.

        modules = list(self._ctx.modules)
        if not modules:
            self._levels = ()
            return

        # Ensure deterministic order by sorting modules by hierarchical name
        modules.sort(key=lambda m: m.name)
        all_mods_set = set(modules)

        # Map each signal to its writer module
        writer_of: dict[AnySignal, Module] = {}
        for mod in modules:
            for sig in mod.get_driven_signals():
                writer_of[sig] = mod

        # Build dependency graph: only combinational (latency=0) signals
        graph: dict[Module, list[Module]] = defaultdict(list)
        indegree = {m: 0 for m in modules}

        for consumer in modules:
            for sig in consumer.get_read_signals():
                if sig.latency > 0:
                    continue  # skip registered signals
                producer = writer_of.get(sig)
                if producer is not None and producer != consumer and producer in all_mods_set:
                    graph[producer].append(consumer)
                    indegree[consumer] += 1

        # Kahn's algorithm with level tracking
        queue: deque[Module] = deque([m for m in modules if indegree[m] == 0])
        levels: list[tuple[Module, ...]] = []

        while queue:
            level_nodes = list(queue)
            levels.append(tuple(level_nodes))
            next_queue: deque[Module] = deque()

            for node in level_nodes:
                for neighbor in graph[node]:
                    indegree[neighbor] -= 1
                    if indegree[neighbor] == 0:
                        next_queue.append(neighbor)

            queue = next_queue

        # Detect and report cycle
        # Note that this reports all remaining modules, a more complex analysis
        # would be needed to show the cyclic paths.
        remaining = [m for m in modules if indegree[m] > 0]
        if remaining:
            cycle_names = [m.name for m in remaining]
            cycle_names.sort()
            raise OrchestrationError(
                f"Combinational loop detected involving modules: {', '.join(cycle_names)}. "
                f"These {len(remaining)} modules form a cycle of interdependencies."
            )

        self._levels = tuple(levels)

        # TODO(ariben): Implement per-level combinational signal advancement.
        # Currently: modules execute level-by-level, but combinational signals aren't
        # explicitly advanced between levels (only registered signals advance).
        # 
        # Future: For each level, after all modules execute:
        #   1. Collect all latency=0 signals driven by modules in that level
        #   2. Call sig._advance() on them before proceeding to next level
        #   3. This enables true combinational scheduling with per-phase visibility
        #
        # Implementation sketch:
        #   for level in self._levels:
        #       for mod in level: mod.process()
        #       for sig in signals_driven_by_level(level):
        #           if sig.latency == 0: sig._advance()

    def run_cycle(self) -> None:
        """
        Execute one full simulation cycle.

        Modules are executed level-by-level in topological order.
        Within each level, modules execute in deterministic order (by name).

        Requires build() to have been called first.
        """
        if self._ctx.state is not SimState.SIMULATE:
            raise RuntimeError(f"Cannot run cycle outside of SimState.SIMULATE state, current state '{self._ctx.state}'")
        if not self._built:
            raise RuntimeError("Orchestrator must be built before running cycles")
        
        # TODO(ariben): Advance combinational signals between levels as per above plan.
        # TODO(ariben): Create per-level "run_level()" and call that here for all levels.
        for level in self._levels:
            for module in level:
                Recorder.record(
                    event_source=module.name,
                    event_type="module_process",
                    cycle=module.cycle
                )
                module.process()

    @property
    def levels(self) -> tuple[tuple[Module, ...], ...]:
        """
        Return the computed execution levels (topological sort result).

        Each inner tuple represents a group of modules that can be executed
        in parallel (no combinational dependencies between them).
        The outer tuple defines the sequential order of levels.
        """
        return self._levels
    
    @property
    def is_built(self) -> bool:
        """Return True if the orchestrator has been built and is ready to run."""
        return self._built

    def _reset_for_testing(self) -> None:
        """
        Reset internal state for unit testing purposes.

        Internal use only. Clears the computed schedule and allows build()
        to be called again. Used exclusively by test fixtures.
        """
        self._levels = ()
        self._built = False
