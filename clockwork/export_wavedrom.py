"""
WaveDrom export for Clockwork simulation traces.

Converts signal traces into WaveJSON format for rendering as hardware
timing diagrams. WaveDrom is a standard for digital waveform rendering
used in hardware documentation.

The output is a JSON-serializable dict (WaveJSON) that can be:
- Rendered inline in Jupyter via the ``wavedrom`` Python package.
- Passed to any WaveJSON-compatible renderer.
- Serialized with ``json.dumps()`` for file export.

Example::

    from clockwork.trace import Trace, SignalTraceSource
    from clockwork.export_wavedrom import trace_to_wavedrom

    trace = Trace(Recorder.get_events())
    wavejson = trace_to_wavedrom(trace, title="Pipeline Latency=1")

    # Render in Jupyter (notebook-specific, not part of this module):
    import wavedrom, json
    from IPython.display import SVG, display
    svg = wavedrom.render(json.dumps(wavejson))
    display(SVG(svg.tostring()))
"""

from __future__ import annotations

import pandas as pd

from .trace import Trace, SignalTraceSource


# ---------------------------------------------------------------------------
# WaveDrom wave character tokens
# ---------------------------------------------------------------------------

_WAVE_POSEDGE_CLK = "p"
"""Positive-edge clock: high on first half, low on second half."""

_WAVE_HOLD = "."
"""Hold previous value (no change this cycle)."""

_WAVE_NEW_DATA = "="
"""New data value — the corresponding entry in ``"data"`` provides the value."""

_WAVE_UNKNOWN = "x"
"""Unknown / uninitialized signal (no prior value to hold)."""


# ---------------------------------------------------------------------------
# Public API
# ---------------------------------------------------------------------------

def trace_to_wavedrom(
    trace: Trace,
    *,
    clock_name: str = "clk",
    title: str | None = None,
    source: SignalTraceSource = SignalTraceSource.READS,
) -> dict[str, object]:
    """Convert a Trace to WaveJSON format for WaveDrom rendering.

    Each signal becomes a row in the timing diagram. Values are shown
    where they change; held values are indicated with continuation
    markers. A clock signal is automatically added as the first row.

    Parameters
    ----------
    trace : Trace
        Simulation trace containing signal events.
    clock_name : str
        Display name for the clock signal row.
    title : str | None
        Optional title displayed above the diagram.
    source : SignalTraceSource
        Which events to use:
        - ``READS`` (default): what consumers observed (post-latency).
        - ``WRITES``: what producers staged (pre-latency).
        - ``BOTH``: **not supported** — raises ``ValueError``.

    Returns
    -------
    dict[str, object]
        WaveJSON dict. Keys:
        - ``"signal"``: list of signal dicts with ``"name"``,
          ``"wave"`` (character string), and optional ``"data"``
          (list of value strings).
        - ``"head"``: optional ``{"text": title}`` if title is given.

    Raises
    ------
    ValueError
        If ``source`` is ``SignalTraceSource.BOTH``.

    Notes
    -----
    WaveDrom renders one value per signal per cycle. ``BOTH`` mode
    produces MultiIndex columns that don't map cleanly to this format.

    .. todo::
        A future permissive option could accept ``BOTH`` and produce
        two rows per signal with suffixed names (e.g.,
        ``"A_to_B.read"`` and ``"A_to_B.write"``), showing write vs
        read timing side by side in the same diagram.
    """
    if source is SignalTraceSource.BOTH:
        raise ValueError(
            "BOTH is not supported for WaveDrom export. "
            "Use READS or WRITES. See docstring for future plans."
        )

    df_trace = trace.signal_trace(source=source)

    if df_trace.empty:
        result: dict[str, object] = {"signal": []}
        if title:
            result["head"] = {"text": title}
        return result

    n_cycles = len(df_trace)
    signals: list[dict[str, object]] = []

    # Clock signal — positive edge repeating
    clock_wave = _WAVE_POSEDGE_CLK + _WAVE_HOLD * (n_cycles - 1)
    signals.append({"name": clock_name, "wave": clock_wave})

    # Data signals
    for col in df_trace.columns:
        wave_chars: list[str] = []
        data_values: list[str] = []
        prev_val: object = None

        for val in df_trace[col]:
            if pd.isna(val):  # pyright: ignore[reportUnknownMemberType, reportUnknownArgumentType]
                # No value this cycle — hold or unknown
                wave_chars.append(
                    _WAVE_HOLD if prev_val is not None else _WAVE_UNKNOWN,
                )
            elif val != prev_val:
                # Value changed — emit new data marker
                wave_chars.append(_WAVE_NEW_DATA)
                val_int = int(round(float(val)))  # pyright: ignore[reportCallIssue]
                data_values.append(str(val_int))
                prev_val = val
            else:
                # Same value as previous cycle — hold
                wave_chars.append(_WAVE_HOLD)

        sig: dict[str, object] = {
            "name": str(col),
            "wave": "".join(wave_chars),
        }
        if data_values:
            sig["data"] = data_values
        signals.append(sig)

    result = {"signal": signals}
    if title:
        result["head"] = {"text": title}
    return result
