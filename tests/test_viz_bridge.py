"""Tests for clockwork.viz_bridge — topology serialization for JS renderer."""

import json

from clockwork.core import Clock, Signal, Module, SimContext
from clockwork.topology import build_topology, Topology
from clockwork.viz_bridge import topology_to_json, _node_to_dict, _edge_to_dict # pyright: ignore[reportPrivateUsage]


# ---------------------------------------------------------------------------
# Minimal module subclasses
# ---------------------------------------------------------------------------

class Producer(Module):
    __slots__ = ("_out",)

    def __init__(
        self, name: str, clock: Clock, ctx: SimContext,
        out: Signal[int],
    ) -> None:
        super().__init__(name, clock, ctx)
        self._out = out.create_writer_port(self)

    def process(self) -> None:
        self._out.write(0)


class Forwarder(Module):
    __slots__ = ("_in", "_out")

    def __init__(
        self, name: str, clock: Clock, ctx: SimContext,
        inp: Signal[int], out: Signal[int],
    ) -> None:
        super().__init__(name, clock, ctx)
        self._in = inp.create_reader_port(self)
        self._out = out.create_writer_port(self)

    def process(self) -> None:
        self._out.write(self._in.read())


class Consumer(Module):
    __slots__ = ("_in",)

    def __init__(
        self, name: str, clock: Clock, ctx: SimContext,
        inp: Signal[int],
    ) -> None:
        super().__init__(name, clock, ctx)
        self._in = inp.create_reader_port(self)

    def process(self) -> None:
        self._in.read()


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

def _build_pipeline() -> Topology:
    """A→B→C pipeline with latency=1."""
    ctx = SimContext()
    clk = Clock(name="sys", ctx=ctx)
    a2b = Signal[int](name="A_to_B", latency=1, initial=0, clock=clk, ctx=ctx)
    b2c = Signal[int](name="B_to_C", latency=1, initial=0, clock=clk, ctx=ctx)
    Producer(name="A", clock=clk, ctx=ctx, out=a2b)
    Forwarder(name="B", clock=clk, ctx=ctx, inp=a2b, out=b2c)
    Consumer(name="C", clock=clk, ctx=ctx, inp=b2c)
    return build_topology(ctx)


def _build_fanout() -> Topology:
    """A writes to a signal read by both B and C."""
    ctx = SimContext()
    clk = Clock(name="sys", ctx=ctx)
    sig = Signal[int](name="broadcast", latency=0, initial=0, clock=clk, ctx=ctx)
    Producer(name="A", clock=clk, ctx=ctx, out=sig)
    Consumer(name="B", clock=clk, ctx=ctx, inp=sig)
    Consumer(name="C", clock=clk, ctx=ctx, inp=sig)
    return build_topology(ctx)


# ---------------------------------------------------------------------------
# topology_to_json — structure tests
# ---------------------------------------------------------------------------

class TestTopologyToJsonStructure:
    def test_returns_dict_with_nodes_and_edges(self) -> None:
        topo = _build_pipeline()
        result = topology_to_json(topo)
        assert "nodes" in result
        assert "edges" in result

    def test_json_serializable(self) -> None:
        """Result must survive json.dumps without error."""
        topo = _build_pipeline()
        result = topology_to_json(topo)
        serialized = json.dumps(result)
        assert len(serialized) > 0

    def test_roundtrip_through_json(self) -> None:
        """Serialize → dumps → loads produces identical structure."""
        topo = _build_pipeline()
        result = topology_to_json(topo)
        roundtripped = json.loads(json.dumps(result))
        assert roundtripped == result

    def test_empty_topology(self) -> None:
        ctx = SimContext()
        topo = build_topology(ctx)
        result = topology_to_json(topo)
        assert result["nodes"] == []
        assert result["edges"] == []


# ---------------------------------------------------------------------------
# Node serialization
# ---------------------------------------------------------------------------

class TestNodeSerialization:
    def test_node_count(self) -> None:
        topo = _build_pipeline()
        result = topology_to_json(topo)
        nodes = result["nodes"]
        assert isinstance(nodes, list)
        assert len(nodes) == 3  # pyright: ignore[reportUnknownArgumentType] # A, B, C — all root level

    def test_node_fields(self) -> None:
        topo = _build_pipeline()
        result = topology_to_json(topo)
        nodes = result["nodes"]
        assert isinstance(nodes, list)
        node_a = next(n for n in nodes if n["id"] == "A")  # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType, reportUnknownMemberType]
        assert node_a["label"] == "A"  # pyright: ignore[reportUnknownMemberType]
        assert node_a["class_name"] == "Producer"  # pyright: ignore[reportUnknownMemberType]
        assert node_a["parent_id"] is None  # pyright: ignore[reportUnknownMemberType]

    def test_node_has_source_location(self) -> None:
        topo = _build_pipeline()
        result = topology_to_json(topo)
        nodes = result["nodes"]
        assert isinstance(nodes, list)
        node_a = next(n for n in nodes if n["id"] == "A")  # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType, reportUnknownMemberType]
        src = node_a["source_location"]  # pyright: ignore[reportUnknownMemberType, reportUnknownVariableType]
        assert isinstance(src, dict)
        assert "file" in src
        assert "line" in src
        assert isinstance(src["line"], int)

    def test_node_has_signal_names(self) -> None:
        topo = _build_pipeline()
        result = topology_to_json(topo)
        nodes = result["nodes"]
        assert isinstance(nodes, list)
        node_a = next(n for n in nodes if n["id"] == "A")  # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType, reportUnknownMemberType]
        assert "A_to_B" in node_a["write_signal_names"]  # pyright: ignore[reportUnknownMemberType]

    def test_node_has_no_object_ref(self) -> None:
        topo = _build_pipeline()
        result = topology_to_json(topo)
        nodes = result["nodes"]
        assert isinstance(nodes, list)
        for node in nodes: # pyright: ignore[reportUnknownVariableType]
            assert isinstance(node, dict)
            assert "object_ref" not in node


# ---------------------------------------------------------------------------
# Edge serialization
# ---------------------------------------------------------------------------

class TestEdgeSerialization:
    def test_edge_count(self) -> None:
        topo = _build_pipeline()
        result = topology_to_json(topo)
        edges = result["edges"]
        assert isinstance(edges, list)
        assert len(edges) == 2  # pyright: ignore[reportUnknownArgumentType] # A_to_B, B_to_C

    def test_edge_fields(self) -> None:
        topo = _build_pipeline()
        result = topology_to_json(topo)
        edges = result["edges"]
        assert isinstance(edges, list)
        edge = next(e for e in edges if e["signal_name"] == "A_to_B")  # pyright: ignore[reportUnknownArgumentType, reportUnknownVariableType, reportUnknownMemberType]
        assert edge["writer_id"] == "A"  # pyright: ignore[reportUnknownMemberType]
        assert edge["reader_ids"] == ["B"]  # pyright: ignore[reportUnknownMemberType]
        assert edge["latency"] == 1  # pyright: ignore[reportUnknownMemberType]
        assert edge["class_name"] == "Signal"  # pyright: ignore[reportUnknownMemberType]

    def test_edge_has_source_location(self) -> None:
        topo = _build_pipeline()
        result = topology_to_json(topo)
        edges = result["edges"]
        assert isinstance(edges, list)
        edge = edges[0] # pyright: ignore[reportUnknownVariableType]
        assert isinstance(edge, dict)
        src = edge["source_location"] # pyright: ignore[reportUnknownVariableType]
        assert isinstance(src, dict)
        assert "file" in src
        assert "line" in src

    def test_edge_has_no_object_ref(self) -> None:
        topo = _build_pipeline()
        result = topology_to_json(topo)
        edges = result["edges"]
        assert isinstance(edges, list)
        for edge in edges: # pyright: ignore[reportUnknownVariableType]
            assert isinstance(edge, dict)
            assert "object_ref" not in edge


# ---------------------------------------------------------------------------
# Fan-out
# ---------------------------------------------------------------------------

class TestFanOut:
    def test_fanout_preserved_as_reader_ids(self) -> None:
        """Fan-out is one edge with multiple reader_ids, not expanded."""
        topo = _build_fanout()
        result = topology_to_json(topo)
        edges = result["edges"]
        assert isinstance(edges, list)
        assert len(edges) == 1  # pyright: ignore[reportUnknownArgumentType] # One signal, one edge
        edge = edges[0] # pyright: ignore[reportUnknownVariableType]
        assert isinstance(edge, dict)
        reader_ids = edge["reader_ids"] # pyright: ignore[reportUnknownVariableType]
        assert isinstance(reader_ids, list)
        assert set(reader_ids) == {"B", "C"} # pyright: ignore[reportUnknownArgumentType]


# ---------------------------------------------------------------------------
# Hierarchy / nesting
# ---------------------------------------------------------------------------

class TestHierarchyNesting:
    def test_flat_nodes_are_roots(self) -> None:
        """Pipeline with no parent-child — all nodes at root level."""
        topo = _build_pipeline()
        result = topology_to_json(topo)
        nodes = result["nodes"]
        assert isinstance(nodes, list)
        assert len(nodes) == 3 # pyright: ignore[reportUnknownArgumentType]
        for node in nodes: # pyright: ignore[reportUnknownVariableType]
            assert isinstance(node, dict)
            assert node.get("children") == [] # pyright: ignore[reportUnknownMemberType]

    def test_children_ids_removed(self) -> None:
        """The flat 'children_ids' field is replaced with nested 'children'."""
        topo = _build_pipeline()
        result = topology_to_json(topo)
        nodes = result["nodes"]
        assert isinstance(nodes, list)
        for node in nodes: # pyright: ignore[reportUnknownVariableType]
            assert isinstance(node, dict)
            assert "children_ids" not in node
            assert "children" in node


# ---------------------------------------------------------------------------
# _node_to_dict / _edge_to_dict unit tests
# ---------------------------------------------------------------------------

class TestNodeToDict:
    def test_excludes_object_ref(self) -> None:
        topo = _build_pipeline()
        node = topo.nodes["A"]
        d = _node_to_dict(node)
        assert "object_ref" not in d

    def test_includes_all_fields(self) -> None:
        topo = _build_pipeline()
        node = topo.nodes["A"]
        d = _node_to_dict(node)
        expected_keys = {
            "id", "label", "class_name", "parent_id",
            "children_ids", "write_signal_names", "read_signal_names",
            "source_location",
        }
        assert set(d.keys()) == expected_keys


class TestEdgeToDict:
    def test_excludes_object_ref(self) -> None:
        topo = _build_pipeline()
        edge = topo.edges[0]
        d = _edge_to_dict(edge)
        assert "object_ref" not in d

    def test_includes_all_fields(self) -> None:
        topo = _build_pipeline()
        edge = topo.edges[0]
        d = _edge_to_dict(edge)
        expected_keys = {
            "signal_name", "writer_id", "reader_ids",
            "latency", "class_name", "source_location",
        }
        assert set(d.keys()) == expected_keys
