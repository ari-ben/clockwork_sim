"""
Visualization bridge for Clockwork.

Serializes Topology into JSON-compatible dicts for the JS rendering
engine (D3 + ELK). This is the boundary where the Python world ends
and the JS world begins.

Data flows **one-way** (Python → JS) for rendering. When the user
interacts with the visualization (clicks a node, scrubs to a cycle),
JS sends back an **identifier** (e.g., ``full_id``, ``signal_name``),
and Python resolves it against the live Topology:

    node = topo.nodes[clicked_id]
    node.object_ref          # live Module instance
    node.source_location     # SourceRef(file, line)

This module does NOT:
- Reconstruct Topology from JSON (not needed).
- Create new graph types (Topology's NamedTuples are the source of truth).
- Transform signals into nodes (deferred; see architecture doc).

.. note:: Object identity verification

    Currently, the serialized JSON does not include a fingerprint for
    ``object_ref``. If the Topology is rebuilt (e.g., after re-running
    elaboration), the JS-side IDs may refer to stale objects. A future
    improvement is to add monotonic unique IDs in SimContext so that
    staleness can be detected reliably. Python's ``id()`` is not
    suitable because the allocator aggressively reuses addresses,
    especially for same-typed objects.

Example::

    from clockwork.topology import build_topology
    from clockwork.viz_bridge import topology_to_json

    topo = build_topology(ctx)
    graph_json = topology_to_json(topo)
    # Pass graph_json to AnyWidget traitlet → JS renderer
"""

from __future__ import annotations

from .topology import Topology, TopoNode, TopoEdge


def _node_to_dict(node: TopoNode) -> dict[str, object]:
    """Serialize a TopoNode, excluding object_ref."""
    return {
        "id": node.full_id,
        "label": node.local_name,
        "class_name": node.class_name,
        "parent_id": node.parent_id,
        "children_ids": node.children_ids,
        "write_signal_names": node.write_signal_names,
        "read_signal_names": node.read_signal_names,
        "source_location": {
            "file": node.source_location.file,
            "line": node.source_location.line,
        },
    }


def _edge_to_dict(edge: TopoEdge) -> dict[str, object]:
    """Serialize a TopoEdge, excluding object_ref."""
    return {
        "signal_name": edge.signal_name,
        "writer_id": edge.writer_id,
        "reader_ids": edge.reader_ids,
        "latency": edge.latency,
        "class_name": edge.class_name,
        "source_location": {
            "file": edge.source_location.file,
            "line": edge.source_location.line,
        },
    }


def _nest_nodes(
    flat_nodes: dict[str, dict[str, object]],
) -> list[dict[str, object]]:
    """Build a nested hierarchy from flat node dicts.

    Root nodes (parent_id is None) are top-level entries.
    Children are nested under their parent's "children" key.
    The original "children_ids" field is replaced with the
    nested "children" list containing full node dicts.

    Parameters
    ----------
    flat_nodes : dict[str, dict[str, object]]
        Node dicts keyed by full_id. Each has a "parent_id" and
        "children_ids" field from _node_to_dict.

    Returns
    -------
    list[dict[str, object]]
        Root nodes with children nested recursively.
    """
    def _attach_children(node_dict: dict[str, object]) -> dict[str, object]:
        child_ids = node_dict.get("children_ids", [])
        assert isinstance(child_ids, list)
        children = []
        for cid in child_ids: # pyright: ignore[reportUnknownVariableType]
            assert isinstance(cid, str)
            if cid in flat_nodes:
                children.append(_attach_children(flat_nodes[cid])) # pyright: ignore[reportUnknownMemberType]
        # Replace children_ids with nested children
        result = {k: v for k, v in node_dict.items() if k != "children_ids"}
        result["children"] = children
        return result

    roots: list[dict[str, object]] = []
    for node_dict in flat_nodes.values():
        if node_dict.get("parent_id") is None:
            roots.append(_attach_children(node_dict))
    return roots


def topology_to_json(topo: Topology) -> dict[str, object]:
    """Serialize a Topology to a JSON-compatible dict.

    Produces a nested graph structure for the JS renderer (D3 + ELK).
    Modules become nodes with nested hierarchy for compound nodes.
    Signals become edges, preserving fan-out as ``reader_ids`` lists.

    Fields excluded from serialization:
    - ``object_ref`` on nodes and edges (live Python objects, not
      serializable; resolved via ID lookup against the live Topology).

    Fields included:
    - ``source_location`` as ``{"file": str, "line": int}`` for
      "click → jump to source" in IDE integration.

    Parameters
    ----------
    topo : Topology
        The topology to serialize.

    Returns
    -------
    dict[str, object]
        JSON-serializable dict with keys:
        - ``"nodes"``: nested list of module nodes (root nodes at
          top level, children nested recursively).
        - ``"edges"``: flat list of signal edges with fan-out
          preserved in ``reader_ids``.
    """
    # Serialize nodes flat first, then nest
    flat_nodes: dict[str, dict[str, object]] = {}
    for full_id, node in topo.nodes.items():
        flat_nodes[full_id] = _node_to_dict(node)

    return {
        "nodes": _nest_nodes(flat_nodes),
        "edges": [_edge_to_dict(e) for e in topo.edges],
    }
