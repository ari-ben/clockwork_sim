"""
Topology extraction for Clockwork simulations.

Extracts a visualization-oriented graph from a SimContext. Modules become
nodes, signals become edges. The resulting Topology provides O(1) lookups
by id and precomputed adjacency indices for efficient traversal.

Example::

    from clockwork.topology import build_topology

    topo = build_topology(ctx)

    topo.nodes["core.decode"]              # lookup node by full id
    topo.edges_by_source["A"]              # signals written by module A
    topo.edges_by_target["C"]              # signals read by module C
    topo.children["core"]                  # child module ids of core

    # Back-references to source
    node = topo.nodes["core.decode"]
    node.source_location                   # SourceRef(file=..., line=...)
    node.object_ref                        # the Module instance itself
"""

from __future__ import annotations

import inspect
from collections import defaultdict
from typing import Any, NamedTuple

from .core import Module, Signal, SimContext


class SourceRef(NamedTuple):
    """Location of a class definition in source code.

    Attributes
    ----------
    file : str
        Absolute or relative path to the source file.
    line : int
        Line number of the class definition.
    """
    file: str
    line: int


def _get_source_ref(obj: object) -> SourceRef:
    """Extract source file and line for an object's class definition.

    Parameters
    ----------
    obj : object
        Any Python object. The source location of its class is returned.

    Returns
    -------
    SourceRef
        File path and line number of the class definition.

    Raises
    ------
    OSError
        If the source file cannot be determined (e.g., built-in types,
        dynamically generated classes).
    """
    cls = type(obj)
    file = inspect.getfile(cls)
    _, line = inspect.getsourcelines(cls)
    return SourceRef(file=file, line=line)


class TopoNode(NamedTuple):
    """A module in the topology graph.

    Attributes
    ----------
    local_name : str
        Short name within parent scope (e.g., "decode").
    parent_id : str | None
        Full hierarchical id of parent module. None for root modules.
    class_name : str
        Python class name of the module (e.g., "Decoder").
    source_location : SourceRef
        Source file and line of the class definition.
    object_ref : Module
        Direct reference to the Module instance.
    children_ids : list[str]
        Full ids of direct child modules. Empty for leaf modules.
    write_signal_names : list[str]
        Names of signals this module writes.
    read_signal_names : list[str]
        Names of signals this module reads.
    """
    local_name: str
    parent_id: str | None
    class_name: str
    source_location: SourceRef
    object_ref: Module
    children_ids: list[str]
    write_signal_names: list[str]
    read_signal_names: list[str]

    @property
    def full_id(self) -> str:
        """Full hierarchical id (e.g., 'core.decode')."""
        return f"{self.parent_id}.{self.local_name}" if self.parent_id else self.local_name


class TopoEdge(NamedTuple):
    """A signal connecting modules in the topology graph.

    Attributes
    ----------
    writer_id : str
        Full hierarchical id of the writing module.
    reader_ids : list[str]
        Full hierarchical ids of all reading modules (fan-out).
    signal_name : str
        Name of the signal.
    latency : int
        Signal latency in cycles (0 = combinational).
    class_name : str
        Python class name of the signal (e.g., "Signal").
    source_location : SourceRef
        Source file and line where the signal class is defined.
    object_ref : Signal[Any]
        Direct reference to the Signal instance.
    """
    writer_id: str
    reader_ids: list[str]
    signal_name: str
    latency: int
    class_name: str
    source_location: SourceRef
    object_ref: Signal[Any]


class Topology(NamedTuple):
    """Complete topology graph with precomputed indices.

    Attributes
    ----------
    nodes : dict[str, TopoNode]
        All modules, keyed by full hierarchical id.
    edges : list[TopoEdge]
        All signals as edges (one per signal, with fan-out in reader_ids).
    edges_by_source : dict[str, list[TopoEdge]]
        Signals written by each module, keyed by module full id.
    edges_by_target : dict[str, list[TopoEdge]]
        Signals read by each module, keyed by module full id.
        A single TopoEdge may appear under multiple target keys.
    children : dict[str, list[str]]
        Child module full ids, keyed by parent module full id.
        Root modules do not appear as keys.
    """
    nodes: dict[str, TopoNode]
    edges: list[TopoEdge]
    edges_by_source: dict[str, list[TopoEdge]]
    edges_by_target: dict[str, list[TopoEdge]]
    children: dict[str, list[str]]


def build_topology(ctx: SimContext) -> Topology:
    """Extract a visualization graph from a SimContext.

    Walks all modules and signals registered in the context and builds
    a Topology with precomputed indices. Must be called after elaboration
    (i.e., after all modules and signals are registered).

    Parameters
    ----------
    ctx : SimContext
        The simulation context containing all registered modules and signals.

    Returns
    -------
    Topology
        Complete topology graph with nodes, edges, and adjacency indices.
    """
    # --- Build nodes ---
    nodes: dict[str, TopoNode] = {}
    for mod in ctx.modules:
        full_id = mod.name  # Module.name returns full hierarchical name
        # Extract local name: last segment of the dotted path
        local_name = full_id.rsplit(".", 1)[-1]
        parent_id = mod.parent.name if mod.parent is not None else None

        node = TopoNode(
            local_name=local_name,
            parent_id=parent_id,
            class_name=type(mod).__name__,
            source_location=_get_source_ref(mod),
            object_ref=mod,
            children_ids=[child.name for child in mod.children],
            write_signal_names=[s.name for s in mod.get_driven_signals()],
            read_signal_names=[s.name for s in mod.get_read_signals()],
        )
        nodes[full_id] = node

    # --- Build edges ---
    edges: list[TopoEdge] = []
    edges_by_source: dict[str, list[TopoEdge]] = defaultdict(list)
    edges_by_target: dict[str, list[TopoEdge]] = defaultdict(list)

    for sig in ctx.signals:
        writer = sig.writer
        if writer is None:
            continue  # Undriven signal — skip

        writer_id = writer.name if hasattr(writer, "name") else str(writer)
        reader_ids = [
            r.name if hasattr(r, "name") else str(r)
            for r in sig.readers
        ]

        edge = TopoEdge(
            writer_id=writer_id,
            reader_ids=reader_ids,
            signal_name=sig.name,
            latency=sig.latency,
            class_name=type(sig).__name__,
            source_location=_get_source_ref(sig),
            object_ref=sig,
        )
        edges.append(edge)
        edges_by_source[writer_id].append(edge)
        for rid in reader_ids:
            edges_by_target[rid].append(edge)

    # --- Build children index ---
    children: dict[str, list[str]] = defaultdict(list)
    for full_id, node in nodes.items():
        if node.parent_id is not None:
            children[node.parent_id].append(full_id)

    return Topology(
        nodes=nodes,
        edges=edges,
        edges_by_source=dict(edges_by_source),
        edges_by_target=dict(edges_by_target),
        children=dict(children),
    )
