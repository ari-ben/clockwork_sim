"""
Demonstration of configurable signal latency in a modular pipeline.

This example shows how changing the `latency` parameter of a Signal
controls the propagation delay between modules, while module logic
remains unchanged. Three configurations are demonstrated:
- Zero-cycle (combinational) path
- One-cycle registered path
- Three-cycle registered path

The same module classes are reused across all configurations,
highlighting the separation between functional behavior and timing.
"""

import rich
from clockwork import Clock, Signal, Module, Simulation, RecorderMode, SimContext
from examples.utils import setup_example_logging
import typer
from typing_extensions import Annotated


class ModuleA(Module):
    """
    Input injector module.

    On each cycle, emits the next value from a predefined list.
    After exhausting the list, emits zero.
    """
    __slots__ = ("_out", "_values", "_index")

    def __init__(self, clock: Clock, out_signal: Signal[int], values: list[int], name: str, ctx: SimContext) -> None:
        """
        Initialize ModuleA.

        Parameters
        ----------
        out_signal : Signal
            Output signal to write values to.
        values : list[int]
            Sequence of values to inject, one per cycle.
        """
        super().__init__(name=name, clock=clock, ctx=ctx)
        self._out = out_signal.create_writer_port(owner=self)
        self._values = values
        self._index = 0

    def process(self) -> None:
        """Emit next value or zero if sequence is exhausted."""
        if self._index < len(self._values):
            self._out.write(self._values[self._index])
            self._index += 1
        else:
            self._out.write(0)


class ModuleB(Module):
    """
    Transparent forwarding module.

    Reads a value from its input signal and writes it unchanged
    to its output signal on every cycle.
    """
    __slots__ = ("_in", "_out")

    def __init__(self, clock: Clock, in_signal: Signal[int], out_signal: Signal[int], name: str, ctx: SimContext) -> None:
        """
        Initialize ModuleB.

        Parameters
        ----------
        in_signal : Signal
            Input signal to read from.
        out_signal : Signal
            Output signal to write to.
        """
        super().__init__(name=name, clock=clock, ctx=ctx)
        self._in = in_signal.create_reader_port(owner=self)
        self._out = out_signal.create_writer_port(owner=self)

    def process(self) -> None:
        """Forward input value to output."""
        val = self._in.read()
        self._out.write(val)


class ModuleC(Module):
    """
    Output collector module.

    Records every value read from its input signal into a list.
    """
    __slots__ = ("_in", "collected")

    def __init__(self, clock: Clock, in_signal: Signal[int], name: str, ctx: SimContext) -> None:
        """
        Initialize ModuleC.

        Parameters
        ----------
        in_signal : Signal
            Input signal to read from.
        """
        super().__init__(name=name, clock=clock, ctx=ctx)
        self._in = in_signal.create_reader_port(owner=self)
        self.collected: list[int] = []

    def process(self) -> None:
        """Record current input value."""
        val = self._in.read()
        self.collected.append(val)


def run_pipeline(latency: int, values_to_inject: list[int], reverse_order: bool, recorder_mode: RecorderMode) -> list[int]:
    """
    Execute a three-stage pipeline with uniform signal latency.

    Builds and runs a simulation with modules A → B → C,
    where both inter-stage signals use the specified latency.

    Parameters
    ----------
    latency : int
        Latency (in cycles) for both A→B and B→C signals.
        Must be non-negative.
    values_to_inject : list[int]
        Values that ModuleA will emit, one per cycle.
    recorder_mode : RecorderMode
        Recording mode for the simulation's event recorder.

    Returns
    -------
    list[int]
        Values collected by ModuleC over the simulation run.
    """
    total_cycles = len(values_to_inject) + latency * 2 + 1
    sim = Simulation()
    ctx = sim.sim_ctx
    clk = Clock(name="sys", ctx=ctx)

    A_to_B = Signal(latency=latency, initial=0, clock=clk, name="A_to_B", ctx=ctx)
    B_to_C = Signal(latency=latency, initial=0, clock=clk, name="B_to_C", ctx=ctx)

    if reverse_order:
        mod_a_name, mod_b_name, mod_c_name = "3.ModuleA", "2.ModuleB", "1.ModuleC"
    else:
        mod_a_name, mod_b_name, mod_c_name = "1.ModuleA", "2.ModuleB", "3.ModuleC"

    (mod_a, mod_b, mod_c) = ( # pyright: ignore[reportUnusedVariable]  # noqa: F841
        ModuleA(clock=clk, name=mod_a_name, out_signal=A_to_B, values=values_to_inject, ctx=ctx),
        ModuleB(clock=clk, name=mod_b_name, in_signal=A_to_B, out_signal=B_to_C, ctx=ctx),
        ModuleC(clock=clk, name=mod_c_name, in_signal=B_to_C, ctx=ctx)
    )
    
    sim.prepare()

    sim.recording_mode = recorder_mode

    # Run sufficient cycles to observe full propagation
    for _ in range(total_cycles):
        sim.run_cycle()

    return mod_c.collected


app = typer.Typer(rich_markup_mode="rich") # Enables [bold] etc. in help

@app.command()
def main(
    latency: Annotated[int, typer.Option(
        help="Signal latency in cycles (non-negative integer). Default: 1. Use 0 for wired signals.",
        min=0,
        max=10,
    )] = 1,
    reverse: Annotated[bool, typer.Option(
        help="Change names of modules, so that they are put in reversed order, to test execution order independence (latency>0) or forced order (latency=0).",
    )] = False,
    verbose: Annotated[bool, typer.Option(
        help="Enable detailed event logging.",
    )] = False,
) -> None:
    """
    [bold]demonstrate configurable signal latency in a 3-stage pipeline.[/bold]

    Run the latency demonstration pipeline with a user-specified signal delay.
    The pipe has three stages: A → B → C.
    `latency` controls the delay of both inter-stage signals.

    Use --reverse to test sensitivity to modules' order (by name).

    Usage:
        python pipe_latency_demo.py                         # uses latency=1
        python pipe_latency_demo.py --latency=3             # uses latency=3
        python pipe_latency_demo.py --latency=0             # uses latency=0 (combinational)
        python pipe_latency_demo.py --reverse               # reverses module naming order, with latency=1
        python pipe_latency_demo.py --latency=0 --reverse   # combinational with reversed names
    """

    if verbose:
        setup_example_logging()

    values_to_inject = [10, 20, 30, 40]

    rich.print(f"Latency: [bold cyan]{latency} cycle(s)[/bold cyan].")
    rich.print(f"Reverse order: [bold cyan]{reverse}[/bold cyan].")
    rich.print(f"Verbosity: [bold cyan]{verbose}[/bold cyan].")
    rich.print(f"Values injected by stage A: [bold cyan]{values_to_inject}[/bold cyan].")

    result = run_pipeline(
        latency=latency,
        values_to_inject=values_to_inject,
        reverse_order=reverse,
        recorder_mode=RecorderMode.RECORD_AND_LOG
    )

    rich.print(f"Output collected by ModuleC: [bold cyan]{result}[/bold cyan]")


if __name__ == "__main__":
    app()
