"""
Arbiter demonstration: multiple requesters competing for a shared resource.

This example models a classic microarchitectural arbiter, such as those used
in L1 cache port access. Three requesters (A, B, C) send requests over
registered channels (latency=1) to a central arbiter (D). Each request is
accompanied by a valid signal. The arbiter selects one requester per cycle
using either round-robin or fixed-priority policy and broadcasts the winner ID
back via a combinational signal (latency=0). Each requester checks if it was
selected using its static topological ID.
"""

from clockwork import Clock, Signal, Module, Simulation, RecorderMode, SimContext
from clockwork.core import SignalReader
from examples.utils import setup_example_logging
from enum import Enum
from typing import NamedTuple
import rich
import typer
from typing_extensions import Annotated


class RequestInterface(NamedTuple):
    data_signal: Signal[int]
    valid_signal: Signal[bool]
    requester_id: int


class Requester(Module):
    """
    A module that issues requests to a shared arbiter.

    Each requester has a unique static ID bound to its interface at construction.
    It sends a data request and a valid signal each cycle, and checks the
    broadcast grant to see if it was selected.
    """
    __slots__ = ("_req_data", "_req_valid", "_id", "_grant", "_values", "_has_open_request")

    def __init__(
        self,
        clock: Clock,
        ctx: SimContext,
        name: str,
        request_port: RequestInterface,
        grant_in: Signal[int],
        values: list[int],
    ) -> None:
        """
        Initialize a requester.

        Parameters
        ----------
        name : str
            Module name (e.g., "A").
        request_port : RequestInterface
            Tuple of (data_sig, valid_sig, requester_id), where
            data_sig is the output signal for request payload,
            valid_sig is the output signal indicating request validity,
            and requester_id is the static ID assigned at construction.
        grant_in : Signal
            Input signal receiving broadcast winner ID.
        values : list[int]
            Data values to send as requests.
        """
        super().__init__(name=name, clock=clock, ctx=ctx)
        self._req_data = request_port.data_signal.create_writer_port(owner=self)
        self._req_valid = request_port.valid_signal.create_writer_port(owner=self)
        self._id = request_port.requester_id
        self._grant = grant_in.create_reader_port(owner=self)
        self._values = values.copy()
        self._has_open_request = False

    def process(self) -> None:
        """Send next request (with valid) and record if granted this cycle."""
        # Check if granted last cycle. It may be stale if no request was sent.
        granted = self._grant.read() == self._id

        # Clear open request if we were granted
        self._has_open_request = self._has_open_request and not granted
        
        # If still waiting, hold off new request.
        # Previous request is pending and retained automatically at signals.
        if self._has_open_request:
            return
        
        # Issue new request if values remain
        if self._values:
            value = self._values.pop(0)
            self._req_data.write(value)
            self._req_valid.write(True)
            self._has_open_request = True
        else:
            self._req_valid.write(False)


class ArbiterPolicy(Enum):
    ROUND_ROBIN = "round_robin"
    PRIORITY = "priority"


class Arbiter(Module):
    """
    Central arbiter that selects one requester per cycle.

    Maintains a list of (request_port, valid_port, requester_id) tuples.
    Supports two policies:
    - 'round_robin': fair, stateful selection
    - 'priority': fixed order based on requester_id
    """
    __slots__ = ("_reqs", "_grant_out", "_policy", "_granted_requests", "_next_index_for_round_robin")
    
    class Grant(NamedTuple):
        requester_id: int
        data: int
        cycle: int
    

    class RequestPortIn(NamedTuple):
        data_read_in: SignalReader[int]
        valid_read_in: SignalReader[bool]
        requester_id: int

    
    def __init__(
        self,
        clock: Clock,
        ctx: SimContext,
        request_ports: list[RequestInterface],
        grant_out: Signal[int],
        policy: ArbiterPolicy,
    ) -> None:
        """
        Initialize the arbiter.

        Parameters
        ----------
        request_ports : list of (data_sig, valid_sig, id)
            Registered request inputs from each requester.
        grant_out : Signal
            Combinational output broadcasting the selected requester ID.
        policy : {'round_robin', 'priority'}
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
        return self._granted_requests.copy()


class TopLevel:
    def __init__(self, policy: ArbiterPolicy) -> None:
        self._policy = policy
        self._sim = Simulation()
        ctx = self._sim.sim_ctx
        self._clk = Clock(name="sys", ctx=ctx)

        # Per-requester signals (latency=1)
        self._req_a_data = Signal[int](latency=1, initial=0, clock=self._clk, name="req_a_data", ctx=ctx)
        self._req_a_valid = Signal[bool](latency=1, initial=False, clock=self._clk, name="req_a_valid", ctx=ctx)
        self._req_b_data = Signal[int](latency=1, initial=0, clock=self._clk, name="req_b_data", ctx=ctx)
        self._req_b_valid = Signal[bool](latency=1, initial=False, clock=self._clk, name="req_b_valid", ctx=ctx)
        self._req_c_data = Signal[int](latency=1, initial=0, clock=self._clk, name="req_c_data", ctx=ctx)
        self._req_c_valid = Signal[bool](latency=1, initial=False, clock=self._clk, name="req_c_valid", ctx=ctx)
        # Grant signal (latency=0)
        self._grant = Signal[int](latency=0, initial=0, clock=self._clk, name="arbiter_grant", ctx=ctx)

        # Requesters' Interfaces
        requester_a_interface = RequestInterface(data_signal=self._req_a_data,
                                                 valid_signal=self._req_a_valid,
                                                 requester_id=6)
        requester_b_interface = RequestInterface(data_signal=self._req_b_data,
                                                 valid_signal=self._req_b_valid,
                                                 requester_id=42)
        requester_c_interface = RequestInterface(data_signal=self._req_c_data,
                                                 valid_signal=self._req_c_valid,
                                                 requester_id=7)
        # Lists of values to request
        self._mod_a_requests = [1, 2, 3, 4]
        self._mod_b_requests = [11, 12, 13]
        self._mod_c_requests = [21, 22, 23, 24, 25]

        # Modules
        self._mod_a = Requester(
            name="RequesterA",
            clock=self._clk,
            ctx=ctx,
            request_port=requester_a_interface,
            grant_in=self._grant,
            values=self._mod_a_requests,
        )
        self._mod_b = Requester(
            name="RequesterB",
            clock=self._clk,
            ctx=ctx,
            request_port=requester_b_interface,
            grant_in=self._grant,
            values=self._mod_b_requests,
        )
        self._mod_c = Requester(
            name="RequesterC",
            clock=self._clk,
            ctx=ctx,
            request_port=requester_c_interface,
            grant_in=self._grant,
            values=self._mod_c_requests,
        )
        self._arbiter = Arbiter(
            clock=self._clk,
            ctx=ctx,
            request_ports=[
                requester_a_interface,
                requester_b_interface,
                requester_c_interface,
            ],
            grant_out=self._grant,
            policy=self._policy,
        )
    
    def run(self, cycles: int) -> None:
        self._sim.prepare()
        self._sim.recording_mode = RecorderMode.RECORD_AND_LOG
        for _ in range(cycles):
            self._sim.run_cycle()

    @property
    def granted(self) -> list[Arbiter.Grant]:
        return self._arbiter.granted
    
    @property
    def a_requests(self) -> list[int]:
        return self._mod_a_requests.copy()

    @property
    def b_requests(self) -> list[int]:
        return self._mod_b_requests.copy()

    @property
    def c_requests(self) -> list[int]:
        return self._mod_c_requests.copy()


app = typer.Typer(rich_markup_mode="rich")


@app.command()
def main(
    policy: Annotated[ArbiterPolicy, typer.Option(
        help="Arbitration policy: 'round_robin' (fair) or 'priority' (by ID).",
        case_sensitive=False,
    )] = ArbiterPolicy.ROUND_ROBIN,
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
    [bold]Demonstrate arbitration policies with multiple requesters.[/bold]

    Three requesters (A, B, C) compete for access to a shared resource.
    The arbiter selects one per cycle based on the chosen policy.

    Usage:
        python arbiter_demo.py                              # round-robin, 15 cycles
        python arbiter_demo.py --policy=priority            # fixed priority
        python arbiter_demo.py --cycles=20                  # longer run
    """
    if verbose:
        setup_example_logging()

    rich.print(f"Policy: [bold cyan]{policy.name}[/bold cyan]")
    rich.print(f"Cycles: [bold cyan]{cycles}[/bold cyan]")
    rich.print(f"Verbosity: [bold cyan]{verbose}[/bold cyan]")
    rich.print("-" * 50)

    top = TopLevel(policy=policy)

    # Print initial request values per requester
    rich.print("[bold]Initial request values:[/bold]")
    rich.print(f"  RequesterA: {top.a_requests}")
    rich.print(f"  RequesterB: {top.b_requests}")
    rich.print(f"  RequesterC: {top.c_requests}")
    rich.print("-" * 50)
    
    top.run(cycles=cycles)

    rich.print("-" * 50)
    rich.print("[bold]Granted requests:[/bold]")
    for grant in top.granted:
        rich.print(f"  {grant}")


if __name__ == "__main__":
    app()
