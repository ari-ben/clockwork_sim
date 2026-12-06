"""
Backpressure-aware arbiter with coupled starvation.

This example extends the simple arbiter pattern with upstream flow control
and demonstrates how shared-bus backpressure can cause head-of-line blocking.

A RootSource broadcasts data items to two Requesters over registered channels
(latency=1), using per-requester valid/ready handshake signals. Critically,
RootSource advances to the next data item only after ALL requesters have
acknowledged receipt (valid=True AND ready=True observed for each). This means
a single slow or full requester stalls the entire broadcast — the other
requester is starved even if it has buffer space available.

Each Requester has a finite internal buffer and asserts backpressure
(ready=False) when full. Requesters forward buffered data one item at a time
to a central Arbiter, which selects one per cycle via round-robin or
fixed-priority policy and broadcasts the winner ID back on a combinational
grant signal (latency=0).

Topology:
    RootSource ──(data+valid/ready)──► RequesterA ──(data+valid)──► Arbiter
                                                                      │
    RootSource ──(data+valid/ready)──► RequesterB ──(data+valid)──►   │
                                                                      │
               ◄────────────────── grant (broadcast) ─────────────────┘

Key behavior: RootSource blocks until BOTH requesters ACK. If RequesterA's
buffer fills (e.g., it keeps losing arbitration), RequesterB also stops
receiving new data — even with empty buffer space. This coupled starvation
is the central phenomenon this demo illustrates.
"""

from clockwork import Clock, Signal, Module, Simulation, RecorderMode, SimContext
from clockwork.core import SignalReader, SignalWriter
from examples.utils import setup_example_logging
from enum import Enum
from typing import NamedTuple
import rich
import typer
from typing_extensions import Annotated
from queue import Queue


class RequestToArbiterInterface(NamedTuple):
    """
    Requester→Arbiter request interface.
    
    Each requester has a unique ID used by the arbiter to broadcast grant.
    """
    data_signal: Signal[int]   # Requester → Arbiter
    valid_signal: Signal[bool] # Requester → Arbiter
    requester_id: int          # Static ID for grant matching


class RootToRequesterHandshake(NamedTuple):
    """
    Per-requester handshake signals for RootSource→Requester flow control.
    
    Excludes data (which is broadcast separately).

    Protocol expectation:
    - valid_signal should be initialized to False
    - ready_signal should be initialized to True
    """
    valid_signal: Signal[bool]
    ready_signal: Signal[bool]


class RootSource(Module):
    """
    Broadcasts data items to multiple requesters with per-requester flow control.

    Data is sent on a shared broadcast bus (single writer, multiple readers).
    Each requester has independent valid/ready handshake signals. RootSource
    advances to the next data item only when ALL requesters have received
    the current item (valid=True AND ready=True observed for each).

    Handshake semantics:
    - Transfer completes when valid=True AND ready=True in the same cycle
    - Ready asserted at cycle N is visible to RootSource at cycle N+1 (registered)
    """
    __slots__ = (
        "_data_out_port",
        "_handshake_ports",
        "_requests_to_send",
        "_waitings",
    )

    class RootToRequesterPort(NamedTuple):
        """
        Per-requester signal ports held by RootSource.
        
        Immutable structure for the valid/ready handshake endpoints.
        Mutable waiting state is tracked separately in RootSource._waitings.
        """
        valid_out: SignalWriter[bool]
        ready_in: SignalReader[bool]

    def __init__(
            self,
            clock: Clock,
            ctx: SimContext,
            data_out: Signal[int],
            root_to_requesters_handshakes: list[RootToRequesterHandshake],
            predefined_requests: list[int],
    ) -> None:
        """
        Initialize RootSource.

        Parameters
        ----------
        data_out : Signal[int]
            Broadcast data bus (single writer, multiple readers).
        root_to_requesters_handshakes : list[RootToRequesterHandshake]
            Per-requester (valid, ready) signal pairs.
        predefined_requests : list[int]
            Data items to send in FIFO order.
        """
        super().__init__(name="RootSource", clock=clock, ctx=ctx)
        self._data_out_port = data_out.create_writer_port(owner=self)
        self._handshake_ports: list[RootSource.RootToRequesterPort] = []
        for handshake in root_to_requesters_handshakes:
            self._handshake_ports.append(RootSource.RootToRequesterPort(
                valid_out=handshake.valid_signal.create_writer_port(owner=self),
                ready_in=handshake.ready_signal.create_reader_port(owner=self),
            ))
        self._waitings = [False] * len(self._handshake_ports)
        self._requests_to_send = predefined_requests.copy()
        # TODO(ariben): assert that valid signal is initilized to False.

    def process(self) -> None:
        """
        Handle per-requester handshakes and send next data when all have received.

        Each cycle:
        1. For each requester: if was_waiting AND ready → handshake complete
        2. If any requester still waiting → hold current data
        3. If none waiting AND data available → broadcast next item, set all waiting
        """
        # Check if we have a waiting stream element pending reception by a requester
        has_a_waiting = False
        for idx, handshake in enumerate(self._handshake_ports):
            is_ready = handshake.ready_in.read()
            self._waitings[idx] = self._waitings[idx] and not is_ready
            if self._waitings[idx]:
                has_a_waiting = True
            else:
                handshake.valid_out.write(False)
        # Send a request if we have no waitings and we have anything to send
        if self._requests_to_send and not has_a_waiting:
            data = self._requests_to_send.pop(0)
            self._data_out_port.write(data)
            self._waitings = [True] * len(self._handshake_ports)
            for handshake in self._handshake_ports:
                handshake.valid_out.write(True)


class Requester(Module):
    """
    Receives data from RootSource (with backpressure) and forwards to Arbiter.

    Has a finite buffer for incoming data. Asserts ready=False when buffer
    is full (backpressure). Sends buffered data to Arbiter one at a time,
    waiting for grant before sending next request.

    Each requester has a unique static ID for grant matching.
    """
    __slots__ = (
        "_buffer",
        "_data_from_root",
        "_data_to_arbiter",
        "_grant_from_arbiter",
        "_has_open_request",
        "_id",
        "_ready_to_root",
        "_sent_ready_to_root",
        "_valid_from_root",
        "_valid_to_arbiter",
    )

    def __init__(
        self,
        clock: Clock,
        ctx: SimContext,
        name: str,
        data_from_root: Signal[int],
        handshake_from_root: RootToRequesterHandshake,
        request_to_arbiter: RequestToArbiterInterface,
        grant_from_arbiter: Signal[int],
        buffer_size: int
    ) -> None:
        """
        Initialize a Requester.

        Parameters
        ----------
        name : str
            Module name (e.g., "RequesterA").
        data_from_root : Signal[int]
            Broadcast data bus from RootSource (read-only).
        handshake_from_root : RootToRequesterHandshake
            This requester's valid/ready signals for RootSource handshake.
        request_to_arbiter : RequestToArbiterInterface
            Output interface to Arbiter (data, valid, requester_id).
        grant_from_arbiter : Signal[int]
            Grant signal from Arbiter (broadcast, read-only).
        buffer_size : int
            Maximum items in internal buffer. Must be positive.
        """
        super().__init__(name=name, clock=clock, ctx=ctx)
        # Root -> Requester interface
        self._data_from_root = data_from_root.create_reader_port(owner=self)
        self._valid_from_root = handshake_from_root.valid_signal.create_reader_port(owner=self)
        self._ready_to_root = handshake_from_root.ready_signal.create_writer_port(owner=self)
        # Requester -> Arbiter interface
        self._data_to_arbiter = request_to_arbiter.data_signal.create_writer_port(owner=self)
        self._valid_to_arbiter = request_to_arbiter.valid_signal.create_writer_port(owner=self)
        self._grant_from_arbiter = grant_from_arbiter.create_reader_port(owner=self)
        self._id = request_to_arbiter.requester_id
        # TODO(ariben): Throw if `buffer_size` is not positive.
        # TODO(ariben): Check that ready_to_root has initial value True? or False if we allow buffer size 0?
        self._buffer = Queue[int](maxsize=buffer_size) if buffer_size > 0 else None
        self._has_open_request = False
        self._sent_ready_to_root = True

    def process(self) -> None:
        """Receive from RootSource, send to Arbiter, with zero-bubble flow control."""
        # 1. Check grant and update open request status accordingly
        granted = self._grant_from_arbiter.read() == self._id
        self._has_open_request = self._has_open_request and not granted
        
        # 2. Check if receiving from root
        valid_in = self._valid_from_root.read()
        receiving = valid_in and self._sent_ready_to_root
        data_in = self._data_from_root.read() if receiving else None
        
        # 3. Determine what to send to arbiter
        send_value = None
        
        if not self._has_open_request:
            if not self._buffer_empty():
                send_value = self._buffer_get()
            elif receiving:
                send_value = data_in
                data_in = None
        
        # 4. Send to arbiter
        if send_value is not None:
            self._data_to_arbiter.write(send_value)
            self._valid_to_arbiter.write(True)
            self._has_open_request = True
        else:
            # No new value, but keep valid if waiting for grant
            self._valid_to_arbiter.write(self._has_open_request)
        
        # 5. Buffer received data if not sent directly
        if receiving and data_in is not None:
            self._buffer_put(data_in)
        
        # 6. Update ready: have space OR can send next cycle (freeing space)
        self._sent_ready_to_root = not self._buffer_full() or not self._has_open_request
        self._ready_to_root.write(self._sent_ready_to_root)

    # Helper methods:
    def _buffer_empty(self) -> bool:
        return self._buffer is None or self._buffer.empty()

    def _buffer_full(self) -> bool:
        return self._buffer is None or self._buffer.full()

    def _buffer_get(self) -> int:
        if self._buffer is None:
            raise RuntimeError("Cannot get from zero-size buffer")
        return self._buffer.get_nowait()

    def _buffer_put(self, value: int) -> None:
        if self._buffer is None:
            raise RuntimeError("Cannot put into zero-size buffer")
        self._buffer.put_nowait(value)


class ArbiterPolicy(Enum):
    """Arbitration policy for selecting among competing requesters."""
    ROUND_ROBIN = "round_robin"
    PRIORITY = "priority"


class Arbiter(Module):
    """
    Central arbiter that selects one requester per cycle.

    Supports two policies:
    - round_robin: fair, rotating selection
    - priority: fixed order by requester_id (lowest first)

    Grant is broadcast via combinational signal (latency=0).
    """
    __slots__ = ("_reqs", "_grant_out", "_policy", "_granted_requests", "_next_index_for_round_robin")
    
    class Grant(NamedTuple):
        """Record of a granted request for observability."""
        requester_id: int
        data: int
        cycle: int
    

    class RequestPortIn(NamedTuple):
        """Per-requester input ports held by Arbiter."""
        data_read_in: SignalReader[int]
        valid_read_in: SignalReader[bool]
        requester_id: int

    
    def __init__(
        self,
        clock: Clock,
        ctx: SimContext,
        request_ports: list[RequestToArbiterInterface],
        grant_out: Signal[int],
        policy: ArbiterPolicy,
    ) -> None:
        """
        Initialize the arbiter.

        Parameters
        ----------
        request_ports : list[RequestToArbiterInterface]
            Request interfaces from each requester (data, valid, id).
        grant_out : Signal[int]
            Combinational signal broadcasting the selected requester ID.
        policy : ArbiterPolicy
            Arbitration policy to use.
        """
        super().__init__(name="Arbiter", clock=clock, ctx=ctx)
        self._reqs: list[Arbiter.RequestPortIn] = []
        for request_port in request_ports:
            self._reqs.append(Arbiter.RequestPortIn(
                data_read_in=request_port.data_signal.create_reader_port(owner=self),
                valid_read_in=request_port.valid_signal.create_reader_port(owner=self),
                requester_id=request_port.requester_id
            ))
        # Sort requesters by ID. This defines a simple default for priority order.
        self._reqs.sort(key=lambda r: r.requester_id)
        
        self._grant_out = grant_out.create_writer_port(owner=self)
        self._policy = policy
        self._granted_requests: list[Arbiter.Grant] = []
        self._next_index_for_round_robin = 0
        
    def process(self) -> None:
        """
        Select one requester and broadcast its ID.

        Round-robin policy rotates the search pointer every cycle, regardless of
        whether a grant occurred. This ensures fairness under sparse requests.
        """
        if not self._reqs:
            return
        
        # Read all valid signals first (deterministic, observable)
        requests_with_state = [
            (req, req.valid_read_in.read(), req.data_read_in.read())
            for req in self._reqs
        ]

        # Order the requests by policy.
        match self._policy:
            case ArbiterPolicy.PRIORITY:
                # Order was set at init.
                ordered = requests_with_state
            case ArbiterPolicy.ROUND_ROBIN:
                idx = self._next_index_for_round_robin
                ordered = requests_with_state[idx:] + requests_with_state[:idx]
                self._next_index_for_round_robin = (idx + 1) % len(self._reqs)
            case _:
                raise ValueError(f"Unsupported arbitration policy: {self._policy}")

        # Select first valid (if any).
        selected = next(((req, data) for req, valid, data in ordered if valid), None)
        if not selected:
            return
        
        req, request_data = selected
        self._grant_out.write(req.requester_id)

        # Collect granted requests
        self._granted_requests.append(Arbiter.Grant(
            requester_id=req.requester_id,
            data=request_data,
            cycle=self.cycle,
        ))
    
    @property
    def granted(self) -> list[Grant]:
        """Return a copy of all granted requests for observability."""
        return self._granted_requests.copy()


class TopLevel:
    """Complete simulation setup with RootSource, Requesters, and Arbiter."""

    def __init__(
        self,
        policy: ArbiterPolicy,
        buffer_size: int,
        source_data: list[int],
    ) -> None:
        """
        Initialize the simulation topology.

        Parameters
        ----------
        policy : ArbiterPolicy
            Arbitration policy for selecting among requesters.
        buffer_size : int
            Buffer size per requester (controls backpressure).
        source_data : list[int]
            Data items for RootSource to broadcast (FIFO order).
        """
        self._sim = Simulation()
        ctx = self._sim.sim_ctx
        self._clk = Clock(name="sys", ctx=ctx)

        # --- RootSource → Requesters: broadcast data + per-requester handshakes ---
        self._broadcast_data = Signal[int](name="broadcast_data", latency=1, initial=0, clock=self._clk, ctx=ctx)

        self._handshake_a = RootToRequesterHandshake(
            valid_signal=Signal[bool](name="handshake_a_valid", latency=1, initial=False, clock=self._clk, ctx=ctx),
            ready_signal=Signal[bool](name="handshake_a_ready", latency=1, initial=True, clock=self._clk, ctx=ctx),
        )
        self._handshake_b = RootToRequesterHandshake(
            valid_signal=Signal[bool](name="handshake_b_valid", latency=1, initial=False, clock=self._clk, ctx=ctx),
            ready_signal=Signal[bool](name="handshake_b_ready", latency=1, initial=True, clock=self._clk, ctx=ctx),
        )

        # --- Requesters → Arbiter: per-requester request interfaces ---
        self._request_iface_a = RequestToArbiterInterface(
            data_signal=Signal[int](name="requester_a_data", latency=1, initial=0, clock=self._clk, ctx=ctx),
            valid_signal=Signal[bool](name="requester_a_valid", latency=1, initial=False, clock=self._clk, ctx=ctx),
            requester_id=1,
        )
        self._request_iface_b = RequestToArbiterInterface(
            data_signal=Signal[int](name="requester_b_data", latency=1, initial=0, clock=self._clk, ctx=ctx),
            valid_signal=Signal[bool](name="requester_b_valid", latency=1, initial=False, clock=self._clk, ctx=ctx),
            requester_id=2,
        )

        # --- Arbiter → Requesters: broadcast grant ---
        self._grant = Signal[int](name="arbiter_grant", latency=0, initial=0, clock=self._clk, ctx=ctx)

        # --- Modules ---
        self._root_source = RootSource(
            clock=self._clk,
            ctx=ctx,
            data_out=self._broadcast_data,
            root_to_requesters_handshakes=[self._handshake_a, self._handshake_b],
            predefined_requests=source_data,
        )

        self._requester_a = Requester(
            clock=self._clk,
            ctx=ctx,
            name="RequesterA",
            data_from_root=self._broadcast_data,
            handshake_from_root=self._handshake_a,
            request_to_arbiter=self._request_iface_a,
            grant_from_arbiter=self._grant,
            buffer_size=buffer_size,
        )

        self._requester_b = Requester(
            clock=self._clk,
            ctx=ctx,
            name="RequesterB",
            data_from_root=self._broadcast_data,
            handshake_from_root=self._handshake_b,
            request_to_arbiter=self._request_iface_b,
            grant_from_arbiter=self._grant,
            buffer_size=buffer_size,
        )

        self._arbiter = Arbiter(
            clock=self._clk,
            ctx=ctx,
            request_ports=[self._request_iface_a, self._request_iface_b],
            grant_out=self._grant,
            policy=policy,
        )

        self._source_data = source_data.copy()
    
    def run(self, cycles: int) -> None:
        """Prepare and run simulation for given number of cycles."""
        self._sim.prepare()
        self._sim.recording_mode = RecorderMode.RECORD_AND_LOG
        self._sim.run_cycles(cycles)

    @property
    def granted(self) -> list[Arbiter.Grant]:
        """Return all granted requests for observability."""
        return self._arbiter.granted


app = typer.Typer(rich_markup_mode="rich")


@app.command()
def main(
    policy: Annotated[ArbiterPolicy, typer.Option(
        help="Arbitration policy: 'round_robin' (fair) or 'priority' (by ID).",
        case_sensitive=False,
    )] = ArbiterPolicy.ROUND_ROBIN,
    buffer_size: Annotated[int, typer.Option(
        help="Buffer size per requester (controls backpressure).",
        min=0,
        max=10,
    )] = 2,
    cycles: Annotated[int, typer.Option(
        help="Number of simulation cycles to run.",
        min=1,
        max=100,
    )] = 15,
    verbose: Annotated[bool, typer.Option(
        help="Enable detailed event logging.",
    )] = False,
) -> None:
    """
    [bold]Demonstrate backpressure-aware arbitration.[/bold]

    RootSource broadcasts data to two Requesters (A, B) with flow control.
    Each Requester has a finite buffer and exerts backpressure when full.
    Requesters forward buffered data to an Arbiter for selection.

    Usage:
        python choking_arbiter_demo.py                          # defaults
        python choking_arbiter_demo.py --buffer-size=1          # aggressive backpressure
        python choking_arbiter_demo.py --policy=priority        # fixed priority
    """
    if verbose:
        setup_example_logging()

    rich.print(f"Policy: [bold cyan]{policy.name}[/bold cyan]")
    rich.print(f"Buffer size: [bold cyan]{buffer_size}[/bold cyan]")
    rich.print(f"Cycles: [bold cyan]{cycles}[/bold cyan]")
    rich.print(f"Verbosity: [bold cyan]{verbose}[/bold cyan]")
    rich.print("-" * 50)

    source_data = [10, 20, 30, 40, 50, 60]
    top = TopLevel(policy=policy, buffer_size=buffer_size, source_data=source_data)

    # Print initial request values per requester
    rich.print("[bold]Initial request values:[/bold]")
    rich.print("-" * 50)
    
    top.run(cycles=cycles)

    rich.print("-" * 50)
    rich.print("[bold]Granted requests:[/bold]")
    for grant in top.granted:
        rich.print(f"  {grant}")


if __name__ == "__main__":
    app()
