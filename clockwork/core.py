"""
Core simulation infrastructure: Clock, Signal, and advancement control.

This module provides the foundation for cycle-accurate digital hardware simulation.
All components require an explicit SimContext passed at construction.

Example:
    >>> from clockwork import Clock, Signal, SimContext
    >>>
    >>> ctx = SimContext()
    >>> clk = Clock(name="sys", ctx=ctx)
    >>> data = Signal(name="data", latency=0, initial=42, clock=clk, ctx=ctx)
    >>> # ports created from modules that also receive the same ctx ...
"""
# TODO(ariben): Improve error reporting for unreferenced simulation objects.
# Problem: Objects (Signal, Clock, Module) created without storing a reference
# are garbage collected, causing silent failures in lint/orchestration.
# Options:
#   A. __del__ warning: Detect premature GC of unsealed objects
#   B. Strong hold until seal: Keep _pending list, release after seal()
#   C. Require explicit registration: Objects must attach to parent to be valid
#   D. Lint count check: Compare expected vs actual counts at prepare()

# Use the following line after the file is cleaned up, to avoid pyright warnings about private usage.
# This is because this entire module is treated as one unit and internally it is okay to use private members..
# pyright: reportPrivateUsage=false

# Ignore unnecessary isinstance checks in this file, as they are used for type safety in public APIs.
# pyright: reportUnnecessaryIsInstance=false

from __future__ import annotations
from abc import ABC, abstractmethod
from collections import deque
from enum import Enum, auto
from typing import Generic, Sequence, TypeVar, final, Final, Any, TypeAlias
from .recorder import Recorder


# Type variables
T = TypeVar('T')


# DRY aliases for type-erased signals. Forward references so wrapped in quotes.
AnySignal: TypeAlias = "Signal[Any]"
AnySignalWriter: TypeAlias = "SignalWriter[Any]"
AnySignalReader: TypeAlias = "SignalReader[Any]"


class SimState(Enum):
    """
    Lifecycle states of a single simulation context.

    Transitions are one-way:
    ELABORATE → SIMULATE → FINAL
    """
    ELABORATE = auto()
    """Construction phase: clocks, signals, and modules may be created and wired."""

    SIMULATE = auto()
    """Execution phase: prepare() has been called; run_cycles() is the only permitted mutation."""

    FINAL = auto()
    """Post-simulation: read-only access to traces and metrics; no further simulation allowed."""


@final
class SimContext:
    """
    Container that tracks every simulation object (clocks, signals, modules)
    belonging to one simulation run.

    Registration is explicit and idempotent; the context guarantees
    unique names within each category and provides read-only,
    deterministic iteration order.
    """
    # TODO(ariben): Use these collections to check user preferences as "lint", e.g. no dangling signal.

    __slots__ = ("_clocks", "_signals", "_modules", "_state")

    def __init__(self) -> None:
        self._clocks: set[Clock] = set()
        self._signals: set[AnySignal] = set()
        self._modules: set[Module] = set()
        self._state = SimState.ELABORATE

    # ---------- explicit registration ----------
    def _register_clock(self, clock: Clock) -> None:
        """Add a clock to this context; enforces unique names and idempotency."""
        if self._state is not SimState.ELABORATE:
            raise RuntimeError(f"Cannot register new Clock outside of SimState.ELABORATE state, current state '{self._state}'")
        if clock in self._clocks:
            return
        if any(c.name == clock.name for c in self._clocks):
            raise ValueError(f"Clock name '{clock.name}' already exists")
        self._clocks.add(clock)

    def _register_signal(self, signal: AnySignal) -> None:
        """Add a signal to this context; enforces unique names and idempotency."""
        if self._state is not SimState.ELABORATE:
            raise RuntimeError(f"Cannot register new Signal outside of SimState.ELABORATE state, current state '{self._state}'")
        if signal in self._signals:
            return
        if any(s.name == signal.name for s in self._signals):
            raise ValueError(f"Signal name '{signal.name}' already exists")
        self._signals.add(signal)

    def _register_module(self, module: Module) -> None:
        """Add a module to this context; enforces unique names and idempotency."""
        if self._state is not SimState.ELABORATE:
            raise RuntimeError(f"Cannot register new Module outside of SimState.ELABORATE state, current state '{self._state}'")
        if module in self._modules:
            return
        if any(m.name == module.name for m in self._modules):
            raise ValueError(f"Module name '{module.name}' already exists")
        self._modules.add(module)

    # ---------- read-only access ----------
    @property
    def clocks(self) -> Sequence[Clock]:
        """All registered clocks, sorted by name."""
        return sorted(self._clocks, key=lambda c: c.name)

    @property
    def signals(self) -> Sequence[Signal[Any]]:
        """All registered signals, sorted by name."""
        return sorted(self._signals, key=lambda s: s.name)

    @property
    def modules(self) -> Sequence[Module]:
        """All registered modules, sorted by name."""
        return sorted(self._modules, key=lambda m: m.name)
    
    # ---------- sim state mgmt ------------
    @property
    def state(self) -> SimState:
        """Current lifecycle state of this context."""
        return self._state
    
    def prepare(self) -> None:
        """
        Leave ELABORATE and enter SIMULATE.
        """
        # TODO(ariben) turn this private and waiver for Simulation
        if self._state is not SimState.ELABORATE:
            raise RuntimeError(f"Can only prepare from ELABORATE state, current state '{self._state}'")
        self._state = SimState.SIMULATE

    def finalize(self) -> None:
        """
        Leave SIMULATE and enter FINAL.
        After this call the context is read-only and no further
        simulation cycles are allowed.
        """
        # TODO(ariben) turn this private and waiver for Simulation
        if self._state is not SimState.SIMULATE:
            raise RuntimeError(f"Can only finalize from SIMULATE state, current state '{self._state}'")
        self._state = SimState.FINAL


@final
class Clock:
    """Central time source. One tick() advances all registered signals atomically."""
    # TODO(ariben): Multiple ticks per cycle for multiple clock domains, if needed.

    __slots__ = (
        "_cycle",
        "_advancers",
        "_name",
        "_ctx",
    )

    def __init__(self, *, name: str, ctx: SimContext) -> None:
        """Create a new clock starting at cycle 0."""
        if not isinstance(name, str) or not name.strip():
            raise ValueError("Clock name must be a non-empty string and non-whitespace")
        
        self._cycle: int = 0
        self._advancers: list[_Advancer] = []  # unforgeable tokens
        self._name = name

        self._ctx = ctx
        if ctx.state is not SimState.ELABORATE:
            raise RuntimeError(f"Cannot create new Clock outside of SimState.ELABORATE state, current state '{ctx.state}'")
        ctx._register_clock(clock=self)
    
    def _register_advancer_for_testing(self, advancer: Any) -> None:
        """Register an advancer for testing purposes only."""
        if not callable(getattr(advancer, "advance", None)):
            raise TypeError("Advancer must have a callable .advance() method")
        self._advancers.append(advancer)

    def _accept_advancer(self, advancer: _Advancer) -> None:
        """Internal: register an advancer (called by Signal only)."""
        if self._ctx.state is not SimState.ELABORATE:
            raise RuntimeError(f"Cannot register advancer outside SimState.ELABORATE, current state '{self._ctx.state}'")
        assert advancer.clock is self, "Advancer registered with wrong clock"
        self._advancers.append(advancer)

    def tick(self) -> None:
        """Advance all registered signals by one cycle."""
        if self._ctx.state is not SimState.SIMULATE:
            raise RuntimeError(f"Clock cannot tick outside SimState.SIMULATE, current state '{self._ctx.state}'")
        for adv in self._advancers:
            adv.advance()
        self._cycle += 1
        Recorder.record(
            event_source=self.name,
            event_type="clock_tick",
            cycle=self.cycle
        )

    @property
    def sim_ctx(self) -> SimContext:
        return self._ctx

    @property
    def cycle(self) -> int:
        """Current simulation cycle (starts at 0, increments after each tick)."""
        return self._cycle
    
    @property
    def name(self) -> str:
        """Name of the clock."""
        return self._name


@final
class _Advancer:
    """Unforgeable token granting Clock permission to advance a Signal."""
    __slots__ = ("_signal", "_clock")

    def __init__(self, signal: Signal[Any], clock: Clock) -> None:
        """Create advancer tied to signal and its clock (internal use only)."""
        self._signal = signal
        self._clock = clock

    def advance(self) -> None:
        """Trigger the signal's internal update (called by Clock.tick only)."""
        self._signal._advance()

    @property
    def clock(self) -> Clock:
        """Get the associated clock."""
        return self._clock


class _SignalToken:
    """
    Unforgeable token granting permission to create SignalWriter/SignalReader.
    
    Internal use only. Only Signal.create_writer_port() and 
    Signal.create_reader_port() should instantiate this token.
    """
    __slots__ = ()


@final
class Signal(Generic[T]):
    """Wire or register carrying a value of type T across simulation cycles."""

    __slots__ = (
        "_name",
        "_latency",
        "_ctx",
        "_init",
        "_shift_buffer",
        "_staged_value",
        "_writer",
        "_readers",
        "_clock",
        "_advancer",
    )

    def __init__(self, *, name: str, latency: int, initial: T, clock: Clock, ctx: SimContext) -> None:
        """
        Create a signal.

        Args:
            name : str.
            latency: Delay in cycles (0 = combinational wire, ≥1 = registered).
            initial: Initial value.
            clock: the clock that either drives the signal (if latency > 0). Required also for latency=0 so we evaluate once per duty cycle.
        """
        if latency < 0:
            raise ValueError("latency must be >= 0")
        if not isinstance(name, str) or not name.strip():
            raise ValueError("Signal name must be a non-empty string and non-whitespace")

        self._name = name
        self._latency: Final[int] = latency  # TODO(ariben): do the same Final thingy to all fields that are set once in init!
        self._init = initial
        self._shift_buffer: deque[T] = deque([initial] * latency, maxlen=latency)
        self._staged_value = initial
        self._writer: Any | None = None
        self._readers: list[Any] = []
        self._clock = clock
        self._advancer: _Advancer | None = None
        self._ctx = ctx

        if ctx.state is not SimState.ELABORATE:
            raise RuntimeError(f"Cannot create new Signal outside of SimState.ELABORATE state, current state '{ctx.state}'")
        
        # ctx is intentionally explicit (not derived from clock.sim_ctx) so that
        # construction callsites are self-documenting. The cross-check below catches accidental mismatches.
        if ctx != clock.sim_ctx:
            raise ValueError("Signal and its clock must belong to the same SimContext")
        
        ctx._register_signal(signal=self)
        
        # Only clocked signals get an advancer
        if latency > 0:
            self._advancer = _Advancer(self, clock)
            clock._accept_advancer(self._advancer)

    # --- Public API ---
    @property
    def sim_ctx(self) -> SimContext:
        return self._ctx
    
    def create_writer_port(self, owner: Any) -> SignalWriter[T]:
        """Create a write port owned by given module."""
        if self._ctx.state is not SimState.ELABORATE:
            raise RuntimeError(f"Cannot create new writer port outside of SimState.ELABORATE state, current state '{self._ctx.state}'")
        if self._writer is not None:
            raise RuntimeError("Signal already has a writer")
        self._writer = owner
        writer = SignalWriter(self, owner, _SignalToken())
        owner._register_writer(writer)
        # TODO(ariben): Enforce that the clock of the owner is this signal's clock. wait until owner is changed from Any to Module.
        return writer

    def create_reader_port(self, owner: Any) -> SignalReader[T]:
        """Create a read port owned by given module."""
        if self._ctx.state is not SimState.ELABORATE:
            raise RuntimeError(f"Cannot create new reader port outside of SimState.ELABORATE state, current state '{self._ctx.state}'")
        if owner in self._readers:
            raise RuntimeError(f"Module {owner} already reads this signal")
        self._readers.append(owner)
        reader = SignalReader(self, owner, _SignalToken())
        owner._register_reader(reader)
        # TODO(ariben): Enforce that the clock of the owner is this signal's clock. wait until owner is changed from Any to Module.
        return reader

    @property
    def writer(self) -> Any:
        # TODO(ariben): should we check that this query is called only after ELABORATE is complete?
        #   if we call it before we see partial image that may change and that may signal a bug.
        return self._writer

    @property
    def readers(self) -> tuple[Any, ...]:
        # TODO(ariben): should we check that this query is called only after ELABORATE is complete?
        #   if we call it before we see partial image that may change and that may signal a bug.
        return tuple(self._readers)  # immutable copy

    @property
    def name(self) -> str:
        return self._name
    
    @property
    def latency(self) -> int:
        return self._latency

    @property
    def clock(self) -> Clock:
        return self._clock
    
    @property
    def cycle(self) -> int:
        return self.clock.cycle
    
    @property
    def initial_value(self) -> T:
        return self._init

    # --- Internal methods (called only by _Advancer or SignalReader) ---
    def _advance(self) -> None:
        """Shift staged value to current (called by Clock via _Advancer)."""
        # TODO(ariben): protect this by ctx state or specific clock taht is ticking or move to _Advancer.advance or rely on Clock?
        # TODO(ariben): delta cycle advance as well
        if self._ctx.state is not SimState.SIMULATE:
            raise RuntimeError(f"Cannot advance signal outside of SimState.SIMULATE state, current state '{self._ctx.state}'")
        self._shift_buffer.append(self._staged_value)

    def _write(self, value: T) -> None:
        """Stage a new value for next cycle (called by SignalWriter)."""
        # TODO(ariben): verify that the write owner is the current active module via ctx.
        if self._ctx.state is not SimState.SIMULATE:
            raise RuntimeError(f"Cannot write to signal outside of SimState.SIMULATE state, current state '{self._ctx.state}'")
        self._staged_value = value

    def _read(self, owner: Any) -> T:
        """Read current or next value based on latency (called by SignalReader)."""
        # TODO (ADR-010): Currently, latency=0 reads _next because wired signals
        # are not advanced during simulation. In the future, after topological
        # scheduling of combinational logic, we will call _advance() on wired
        # signals in execution order, and this will always return self._curr.
        # TODO(ariben): verify that the read owner is the current active module via ctx.
        if self._ctx.state is not SimState.SIMULATE:
            raise RuntimeError(f"Cannot read from signal outside of SimState.SIMULATE state, current state '{self._ctx.state}'")
        val = self._staged_value if self._latency == 0 else self._shift_buffer[0]
        return val


# --- Port Classes ---
class SignalWriter(Generic[T]):
    """Write endpoint for a Signal, owned by a single module."""
    # TODO(ariben): should we add context protections here as well?
    __slots__ = ("_signal", "_owner")

    def __init__(self, signal: Signal[T], owner: Any, _token: _SignalToken) -> None:
        """Internal use only. Obtain via Signal.create_writer_port()."""
        if not isinstance(_token, _SignalToken):
            raise RuntimeError("SignalWriter can only be created by Signal")
        self._signal = signal
        self._owner = owner

    def write(self, value: T) -> None:
        """Stage a new value for this signal (effective next cycle or immediately)."""
        self._signal._write(value)
        self._record(value)

    @property
    def signal(self) -> Signal[T]:
        """Get the underlying Signal."""
        return self._signal
    
    @property
    def owner(self) -> Any:
        """Get the owning module."""
        # TODO(ariben): Use a Module type instead of Any? How do we handle mock modules in tests?
        return self._owner

    def _record(self, value: T) -> None:
        """Internal: record a write (called by write)."""
        # Should be module name
        owner_name = getattr(self._owner, 'name', type(self._owner).__name__)
        
        signal_name = self._signal.name
        clock_name = self._signal.clock.name
        clock_cycle = self._signal.cycle
        
        Recorder.record(
            event_source=owner_name,
            event_type="signal_write",
            cycle=clock_cycle,
            signal_name=signal_name,
            clock_name=clock_name,
            writer=owner_name,
            value=value,
        )


# TODO(ariben): Should we merge SignalWriter and SignalReader into a single SignalPort class with read/write methods?
#                   Or create a SignalPort class and use it as composition or inheritance to reduce code duplication?
class SignalReader(Generic[T]):
    """Read endpoint for a Signal, owned by a single module."""
    # TODO(ariben): should we add context protections here as well?
    __slots__ = ("_signal", "_owner")

    def __init__(self, signal: Signal[T], owner: Any, _token: _SignalToken) -> None:
        """Internal use only. Obtain via Signal.create_reader_port()."""
        if not isinstance(_token, _SignalToken):
            raise RuntimeError("SignalReader can only be created by Signal")
        self._signal = signal
        self._owner = owner

    def read(self) -> T:
        """Read current value of the signal."""
        value = self._signal._read(self._owner)
        self._record(value)
        return value
    
    @property
    def signal(self) -> Signal[T]:
        """Get the underlying Signal."""
        return self._signal
    
    @property
    def owner(self) -> Any:
        """Get the owning module."""
        # TODO(ariben): Use a Module type instead of Any? How do we handle mock modules in tests?
        return self._owner
    
    def _record(self, value: T) -> None:
        """Internal: record a read (called by read)."""
        # Should be module name
        owner_name = getattr(self._owner, 'name', type(self._owner).__name__)
        
        signal_name = self._signal.name
        clock_name = self._signal.clock.name
        clock_cycle = self._signal.cycle

        Recorder.record(
            event_source=owner_name,
            event_type="signal_read",
            cycle=clock_cycle,
            signal_name=signal_name,
            clock_name=clock_name,
            reader=owner_name,
            value=value,
        )
    


# --- Module ---
class Module(ABC):
    """
    Base class for all architectural components (e.g., Fetch, Decode, Core).

    Supports hierarchical design via parent/child relationships.
    All modules are registered in their SimContext at construction.

    Subclassing rules:
        - Subclasses MUST declare their own ``__slots__`` for any new
          instance attributes.  Omitting ``__slots__`` silently adds a
          ``__dict__``, negating the memory savings of the base class.
        - Subclasses MUST implement ``process()`` to define per-cycle behavior.
        - Subclasses should call ``super().__init__(name, clock, ctx, parent)``
          as the first line of their ``__init__``.

    Example::

        class Decoder(Module):
            __slots__ = ("_opcode_in",)

            def __init__(self, ctx: SimContext, clock: Clock, ...) -> None:
                super().__init__("decode", clock, ctx)
                self._opcode_in = opcode_signal.create_reader_port(self)

            def process(self) -> None:
                opcode = self._opcode_in.read()
                ...
    """

    __slots__ = (
        "_ctx",
        "_name",
        "_clock",
        "_parent",
        "_children",
        "_owned_writers",
        "_owned_readers",
    )

    def __init__(self, name: str, clock: Clock, ctx: SimContext, parent: Module | None = None) -> None:
        """
        Create a named module.

        Args:
            name: Unique identifier within its parent scope.
            parent: Optional parent module in hierarchy (None = root).
        """
        if not isinstance(name, str) or not name.strip():
            raise ValueError("Module name must be a non-empty string and non-whitespace")
        
        self._name = name
        self._clock = clock
        self._parent: Module | None = None    # set by calling parent's _add_child
        self._children: list[Module] = []
        self._owned_writers: list[SignalWriter[Any]] = []
        self._owned_readers: list[SignalReader[Any]] = []
        self._ctx = ctx

        if ctx.state is not SimState.ELABORATE:
            raise RuntimeError(f"Cannot create new Module outside of SimState.ELABORATE state, current state '{ctx.state}'")
        
        # ctx is intentionally explicit (not derived from clock.sim_ctx) so that
        # construction callsites are self-documenting. The cross-check below catches accidental mismatches.
        if ctx != clock.sim_ctx:
            raise ValueError("Module's clock must belong to the same SimContext as the module itself")
        if parent is not None and parent._ctx != ctx:
            raise ValueError("Parent module must belong to the same SimContext as the child")
        
        ctx._register_module(module=self)

        if parent is not None:
            parent._add_child(self)

    # --- User API ---
    @property
    def name(self) -> str:
        """Full hierarchical name (e.g., 'core.decode')."""
        # TODO(ariben): maybe split into full name and name methods?
        return self._name if self._parent is None else f"{self._parent.name}.{self._name}"
    
    @property
    def clock(self) -> Clock:
        return self._clock
    
    @property
    def cycle(self) -> int:
        return self.clock.cycle
    
    @property
    def parent(self) -> Module | None:
        """Parent module in hierarchy (None = root)."""
        return self._parent

    @property
    def children(self) -> tuple[Module, ...]:
        """Immediate child modules."""
        # TODO(ariben): should we protect this call and make sure it was called after `SimState.ELABORATE` is done
        return tuple(self._children)
    
    def get_driven_signals(self) -> tuple[Signal[Any], ...]:
        """Return all signals written by this module."""
        # TODO(ariben): should we protect this call and make sure it was called after `SimState.ELABORATE` is done
        return tuple(w.signal for w in self._owned_writers)

    def get_read_signals(self) -> tuple[Signal[Any], ...]:
        """Return all signals read by this module."""
        # TODO(ariben): should we protect this call and make sure it was called after `SimState.ELABORATE` is done
        return tuple(r.signal for r in self._owned_readers)
    
    def add_submodule(self, child: Module) -> None:
        """
        Attach a submodule to this module.

        Establishes parent-child relationship.
        Typically called during elaboration.
        """
        if self._ctx.state is not SimState.ELABORATE:
            raise RuntimeError(f"Cannot add sub Module outside of SimState.ELABORATE state, current state '{self._ctx.state}'")
        self._add_child(child)

    @abstractmethod
    def process(self) -> None:
        """
        Must be implemented in subclasses to define per-cycle behavior.

        Called by Orchestrator in topological order.
        May read inputs, write outputs, and inspect state.
        """
        ...

    # --- Internal methods ---
    def _add_child(self, child: Module) -> None:
        """Internal: register child and set parent link."""
        if self._ctx.state is not SimState.ELABORATE:
            raise RuntimeError(f"Cannot add child Module outside of SimState.ELABORATE state, current state '{self._ctx.state}'")
        if child._parent is not None:
            raise RuntimeError(f"Module {child.name} already has a parent")
        if child in self._children:
            raise RuntimeError(f"Module {child.name} is already a child of {self.name}")
        child._parent = self
        self._children.append(child)

    def _register_writer(self, writer: SignalWriter[Any]) -> None:
        """Internal: called by Signal when this module creates a writer port."""
        if self._ctx.state is not SimState.ELABORATE:
            raise RuntimeError(f"Cannot add a writer port outside of SimState.ELABORATE state, current state '{self._ctx.state}'")
        if writer in self._owned_writers:
            raise RuntimeError(f"Module {self.name} already owns this writer")
        self._owned_writers.append(writer)

    def _register_reader(self, reader: SignalReader[Any]) -> None:
        """Internal: called by Signal when this module creates a reader port."""
        if self._ctx.state is not SimState.ELABORATE:
            raise RuntimeError(f"Cannot add a reader port outside of SimState.ELABORATE state, current state '{self._ctx.state}'")
        if reader in self._owned_readers:
            raise RuntimeError(f"Module {self.name} already owns this reader")
        self._owned_readers.append(reader)
