"""
Export utilities for Clockwork simulation data.

Provides functions to export simulation traces and topologies to standard
formats for viewing in external tools.

Supported formats:
- **VCD** (Value Change Dump): For waveform viewers like Surfer and GTKWave.

Example::

    from clockwork.export_vcd import export_vcd, export_vcd_multi, VcdRun

    # To file
    with open("pipeline.vcd", "w") as f:
        export_vcd(VcdRun("top", trace, topo), f)

    # Multiple runs
    with open("combined.vcd", "w") as f:
        export_vcd_multi(
            [
                VcdRun("top.lat0", trace_0, topo_0),
                VcdRun("top.lat1", trace_1, topo_1),
            ],
            f,
        )

    # In-memory (e.g., for testing)
    import io
    buf = io.StringIO()
    export_vcd(VcdRun("top", trace, topo), buf)
    content = buf.getvalue()
"""

from __future__ import annotations

from typing import IO, Any, NamedTuple

import numpy as np
import pandas as pd
import vcd  # pyright: ignore[reportMissingTypeStubs]

from .trace import Trace
from .topology import Topology


class VcdRun(NamedTuple):
    """A single simulation run for VCD export.

    Attributes
    ----------
    scope : str
        VCD scope path (e.g., "top", "top.lat0"). Dots create nested
        scopes in the VCD hierarchy.
    trace : Trace
        Simulation trace containing signal events.
    topology : Topology
        Topology providing signal metadata (names, clocks).
    """
    scope: str
    trace: Trace
    topology: Topology


def export_vcd(
    run: VcdRun,
    output: IO[str],
    *,
    timescale: str = "1 ns",
) -> None:
    """Export a single simulation run to VCD format.

    Convenience wrapper around :func:`export_vcd_multi` for the common
    single-run case.

    Parameters
    ----------
    run : VcdRun
        The simulation run to export (scope, trace, topology).
    output : IO[str]
        Writable text stream (file handle or ``io.StringIO``).
        Must be empty (position 0).
    timescale : str
        VCD timescale string (e.g., ``"1 ns"``, ``"1 ps"``).
    """
    export_vcd_multi([run], output, timescale=timescale)


def export_vcd_multi(
    runs: list[VcdRun],
    output: IO[str],
    *,
    timescale: str = "1 ns",
) -> None:
    """Export one or more simulation runs to a single VCD stream.

    Each run gets its own scope in the VCD hierarchy. All runs share
    the same cycle timeline. Runs with fewer cycles than the maximum
    simply stop emitting value changes after their last cycle.

    Each simulation cycle maps to two VCD timestamps (rising + falling
    clock edge), so the VCD timebase is 2× the cycle count.

    Parameters
    ----------
    runs : list[VcdRun]
        Simulation runs to export. Each must have a unique scope name.
    output : IO[str]
        Writable text stream (file handle or ``io.StringIO``).
        Must be empty (position 0).
    timescale : str
        VCD timescale string (e.g., ``"1 ns"``, ``"1 ps"``).

    Raises
    ------
    ValueError
        If no runs are provided, if duplicate scope names are found,
        or if the output stream is not at position 0.
    """
    if not runs:
        raise ValueError("At least one VcdRun is required.")

    # Validate output is empty (stream must be at position 0)
    if output.tell() != 0:
        raise ValueError(
            "Output must be at position 0. "
            f"Current position: {output.tell()}."
        )

    # Validate unique scope names
    scopes = [r.scope for r in runs]
    if len(scopes) != len(set(scopes)):
        dupes = {s for s in scopes if scopes.count(s) > 1}
        raise ValueError(f"Duplicate scope names: {sorted(dupes)}")

    # Pivot each trace into cycle × signal_name DataFrames
    run_traces: list[tuple[str, pd.DataFrame]] = []
    for run in runs:
        df_trace = run.trace.signal_trace()
        run_traces.append((run.scope, df_trace))

    # Global cycle range across all runs
    all_cycles: set[int] = set()
    for _, df_trace in run_traces:
        all_cycles.update(int(c) for c in df_trace.index)

    if not all_cycles:
        # No data — write an empty VCD with just headers
        with vcd.VCDWriter(output, timescale=timescale) as writer:  # pyright: ignore[reportUnknownMemberType]
            pass
        return

    min_cycle = min(all_cycles)
    max_cycle = max(all_cycles)

    with vcd.VCDWriter(output, timescale=timescale) as writer:  # pyright: ignore[reportUnknownMemberType]
        # --- Register all variables across all scopes ---
        scope_clocks: dict[str, Any] = {}
        scope_vars: dict[str, dict[str, Any]] = {}

        for scope_name, df_trace in run_traces:
            scope_clocks[scope_name] = writer.register_var(  # pyright: ignore[reportUnknownMemberType]
                scope_name, "clk", "wire", size=1,
            )
            vcd_vars: dict[str, Any] = {}
            for col in df_trace.columns:
                vcd_vars[str(col)] = writer.register_var(  # pyright: ignore[reportUnknownMemberType]
                    scope_name, str(col), "integer", size=32,
                )
            scope_vars[scope_name] = vcd_vars

        # --- Emit value changes per cycle ---
        for cycle in range(min_cycle, max_cycle + 1):
            t_rise = cycle * 2
            t_fall = t_rise + 1

            # Rising edge: all clocks high + signal values
            for scope_name, df_trace in run_traces:
                writer.change(scope_clocks[scope_name], t_rise, 1)  # pyright: ignore[reportUnknownMemberType]
                if cycle in df_trace.index:
                    for col in df_trace.columns:
                        val = df_trace.loc[cycle, col]  # pyright: ignore[reportUnknownMemberType]
                        if pd.notna(val):  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType]
                            assert isinstance(
                                val, (int, float, np.integer, np.floating),
                            ), f"Expected numeric value, got {type(val)}"
                            writer.change(  # pyright: ignore[reportUnknownMemberType]
                                scope_vars[scope_name][str(col)],
                                t_rise,
                                int(round(val)),
                            )

            # Falling edge: all clocks low
            for scope_name, _ in run_traces:
                writer.change(scope_clocks[scope_name], t_fall, 0)  # pyright: ignore[reportUnknownMemberType]
