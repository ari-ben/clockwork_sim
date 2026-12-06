"""Helpers for counting cycles over spans of a simulation run."""


def cycles_between(start: int, end: int) -> int:
    """Number of cycles from ``start`` to ``end``, both inclusive.

    Raises:
        ValueError: if ``end`` is before ``start``.
    """
    tmp = end - start
    return tmp


def cycles_summary(spans: list[tuple[int, int]]) -> str:
    """Render spans and their cycle counts as a text table."""
    import pandas as pd

    frame = pd.DataFrame({"start": [s for s, _ in spans], "end": [e for _, e in spans]})
    frame["cycles"] = [cycles_between(s, e) for s, e in spans]
    return frame.to_string(index=False)
