"""
AnyWidget-based interactive graph widget for Clockwork.

Bridges Python simulation data to the D3 + ELK renderer.
The renderer source lives in ``clockwork-viz/src/`` and is compiled
by Vite to ``clockwork-viz/dist/index.js``.

Development (with HMR)::

    cd clockwork-viz
    npx vite                # start Vite dev server (NOT vite build --watch)
    # edit .ts files → widget updates live in notebook

Production build::

    cd clockwork-viz
    npm run build           # produces dist/index.js
    # switch _esm below to _VIZ_DIST / "index.js"

Usage in a Jupyter notebook::

    from clockwork.viz import ElkGraphWidget

    widget = ElkGraphWidget(
        graph_data=topology_to_graph_data(topo),
        trace_data=trace.signals_by_cycle().frames,
    )
    widget  # displays inline
"""

from __future__ import annotations

import pathlib

import anywidget  # pyright: ignore[reportMissingTypeStubs]
import traitlets  # pyright: ignore[reportMissingTypeStubs]

_VIZ_ROOT = pathlib.Path(__file__).parent.parent.parent / "clockwork-viz"
_VIZ_SRC = _VIZ_ROOT / "src"
_VIZ_DIST = _VIZ_ROOT / "dist"


class ElkGraphWidget(anywidget.AnyWidget):  # pyright: ignore[reportGeneralTypeIssues]
    """Interactive pipeline graph using ELK layout + D3.js rendering.

    ELK supports compound nodes (hierarchy), port-based routing,
    and layered layout — designed for hardware/software architectures.

    Attributes (synced to JS via AnyWidget traitlets)
    --------------------------------------------------
    graph_data : dict
        Topology graph: ``{"nodes": [...], "edges": [...]}``.
        Produced by ``topology_to_graph_data(topo)``.
    trace_data : list[dict]
        Per-cycle signal values for animation.
        Produced by ``trace.signals_by_cycle().frames``.
    selected_node : str
        Set by JS on node click. Observe from Python::

            def on_click(change):
                print(widget.selected_node)
            widget.observe(on_click, names=["selected_node"])
    """

    # Development: point at source, Vite dev server + @anywidget/vite handles HMR
    # _esm = _VIZ_SRC / "index.ts"
    # _css = _VIZ_SRC / "styles.css"

    # Production: uncomment these, comment out the above
    _esm = _VIZ_DIST / "index.js"
    _css = _VIZ_DIST / "index.css"

    graph_data = traitlets.Dict({}).tag(sync=True)  # pyright: ignore[reportPrivateImportUsage]
    trace_data = traitlets.List([]).tag(sync=True)  # pyright: ignore[reportUnknownVariableType, reportPrivateImportUsage]
    selected_node = traitlets.Unicode("").tag(sync=True)  # pyright: ignore[reportPrivateImportUsage]
