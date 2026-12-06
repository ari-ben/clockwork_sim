"""Tests for clockwork.topology."""

import pytest

from clockwork.core import Clock, Signal, Module, SimContext
from clockwork.topology import (
    build_topology,
    SourceRef,
    _get_source_ref, # pyright: ignore[reportPrivateUsage]
)


# ---------------------------------------------------------------------------
# Minimal module subclasses for testing
# ---------------------------------------------------------------------------

class Producer(Module):
    """Writes to one output signal."""
    __slots__ = ("_out",)

    def __init__(self, name: str, clock: Clock, ctx: SimContext, out: Signal[int]) -> None:
        super().__init__(name, clock, ctx)
        self._out = out.create_writer_port(self)

    def process(self) -> None:
        self._out.write(0)


class Forwarder(Module):
    """Reads one input, writes one output."""
    __slots__ = ("_in", "_out")

    def __init__(self, name: str, clock: Clock, ctx: SimContext, inp: Signal[int], out: Signal[int]) -> None:
        super().__init__(name, clock, ctx)
        self._in = inp.create_reader_port(self)
        self._out = out.create_writer_port(self)

    def process(self) -> None:
        self._out.write(self._in.read())


class Consumer(Module):
    """Reads from one input signal."""
    __slots__ = ("_in",)

    def __init__(self, name: str, clock: Clock, ctx: SimContext, inp: Signal[int]) -> None:
        super().__init__(name, clock, ctx)
        self._in = inp.create_reader_port(self)

    def process(self) -> None:
        self._in.read()


class ParentModule(Module):
    """A container module with no ports of its own."""
    __slots__ = ()

    def __init__(self, name: str, clock: Clock, ctx: SimContext) -> None:
        super().__init__(name, clock, ctx)

    def process(self) -> None:
        pass


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture
def pipeline_ctx() -> SimContext:
    """A → B → C pipeline with latency=1."""
    ctx = SimContext()
    clk = Clock(name="sys", ctx=ctx)
    a2b = Signal[int](name="A_to_B", latency=1, initial=0, clock=clk, ctx=ctx)
    b2c = Signal[int](name="B_to_C", latency=1, initial=0, clock=clk, ctx=ctx)
    Producer(name="A", clock=clk, ctx=ctx, out=a2b)
    Forwarder(name="B", clock=clk, ctx=ctx, inp=a2b, out=b2c)
    Consumer(name="C", clock=clk, ctx=ctx, inp=b2c)
    return ctx


@pytest.fixture
def fanout_ctx() -> SimContext:
    """A writes to sig, B and C both read from sig (fan-out)."""
    ctx = SimContext()
    clk = Clock(name="sys", ctx=ctx)
    sig = Signal[int](name="broadcast", latency=0, initial=0, clock=clk, ctx=ctx)
    Producer(name="A", clock=clk, ctx=ctx, out=sig)
    Consumer(name="B", clock=clk, ctx=ctx, inp=sig)
    Consumer(name="C", clock=clk, ctx=ctx, inp=sig)
    return ctx


@pytest.fixture
def hierarchy_ctx() -> SimContext:
    """Parent module 'core' with children 'core.decode' and 'core.execute'."""
    ctx = SimContext()
    clk = Clock(name="sys", ctx=ctx)
    sig = Signal[int](name="d2e", latency=1, initial=0, clock=clk, ctx=ctx)
    parent = ParentModule(name="core", clock=clk, ctx=ctx)
    decode = Producer(name="decode", clock=clk, ctx=ctx, out=sig)
    execute = Consumer(name="execute", clock=clk, ctx=ctx, inp=sig)
    parent.add_submodule(decode)
    parent.add_submodule(execute)
    return ctx


# ---------------------------------------------------------------------------
# SourceRef
# ---------------------------------------------------------------------------

class TestSourceRef:
    def test_get_source_ref_returns_file_and_line(self) -> None:
        ctx = SimContext()
        clk = Clock(name="sys", ctx=ctx)
        sig = Signal[int](name="x", latency=0, initial=0, clock=clk, ctx=ctx)
        ref = _get_source_ref(sig)
        assert isinstance(ref, SourceRef)
        assert ref.file.endswith(".py")
        assert ref.line > 0

    def test_module_source_ref(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        node = topo.nodes["A"]
        assert node.source_location.file.endswith(".py")
        assert "test_topology" in node.source_location.file
        assert node.source_location.line > 0


# ---------------------------------------------------------------------------
# Pipeline topology
# ---------------------------------------------------------------------------

class TestPipelineTopology:
    def test_node_count(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        assert len(topo.nodes) == 3

    def test_edge_count(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        assert len(topo.edges) == 2

    def test_node_lookup(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        assert "A" in topo.nodes
        assert "B" in topo.nodes
        assert "C" in topo.nodes

    def test_node_class_name(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        assert topo.nodes["A"].class_name == "Producer"
        assert topo.nodes["B"].class_name == "Forwarder"
        assert topo.nodes["C"].class_name == "Consumer"

    def test_node_local_name(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        assert topo.nodes["A"].local_name == "A"
        assert topo.nodes["B"].local_name == "B"

    def test_node_full_id(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        assert topo.nodes["A"].full_id == "A"
        assert topo.nodes["B"].full_id == "B"

    def test_root_nodes_have_no_parent(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        for node in topo.nodes.values():
            assert node.parent_id is None

    def test_root_nodes_have_no_children(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        for node in topo.nodes.values():
            assert node.children_ids == []

    def test_edge_signal_names(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        sig_names = {e.signal_name for e in topo.edges}
        assert sig_names == {"A_to_B", "B_to_C"}

    def test_edge_writer_and_readers(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        for edge in topo.edges:
            if edge.signal_name == "A_to_B":
                assert edge.writer_id == "A"
                assert edge.reader_ids == ["B"]
            elif edge.signal_name == "B_to_C":
                assert edge.writer_id == "B"
                assert edge.reader_ids == ["C"]

    def test_edge_latency(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        for edge in topo.edges:
            assert edge.latency == 1

    def test_edge_class_name(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        for edge in topo.edges:
            assert edge.class_name == "Signal"

    def test_write_signal_names(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        assert topo.nodes["A"].write_signal_names == ["A_to_B"]
        assert topo.nodes["B"].write_signal_names == ["B_to_C"]
        assert topo.nodes["C"].write_signal_names == []

    def test_read_signal_names(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        assert topo.nodes["A"].read_signal_names == []
        assert topo.nodes["B"].read_signal_names == ["A_to_B"]
        assert topo.nodes["C"].read_signal_names == ["B_to_C"]


# ---------------------------------------------------------------------------
# Adjacency indices
# ---------------------------------------------------------------------------

class TestAdjacencyIndices:
    def test_edges_by_source(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        a_edges = topo.edges_by_source.get("A", [])
        assert len(a_edges) == 1
        assert a_edges[0].signal_name == "A_to_B"

        b_edges = topo.edges_by_source.get("B", [])
        assert len(b_edges) == 1
        assert b_edges[0].signal_name == "B_to_C"

        assert topo.edges_by_source.get("C", []) == []

    def test_edges_by_target(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        assert topo.edges_by_target.get("A", []) == []

        b_edges = topo.edges_by_target.get("B", [])
        assert len(b_edges) == 1
        assert b_edges[0].signal_name == "A_to_B"

        c_edges = topo.edges_by_target.get("C", [])
        assert len(c_edges) == 1
        assert c_edges[0].signal_name == "B_to_C"


# ---------------------------------------------------------------------------
# Fan-out
# ---------------------------------------------------------------------------

class TestFanOut:
    def test_single_edge_multiple_readers(self, fanout_ctx: SimContext) -> None:
        topo = build_topology(fanout_ctx)
        assert len(topo.edges) == 1
        edge = topo.edges[0]
        assert edge.writer_id == "A"
        assert sorted(edge.reader_ids) == ["B", "C"]

    def test_edges_by_target_fanout(self, fanout_ctx: SimContext) -> None:
        topo = build_topology(fanout_ctx)
        # Both B and C should have the same edge in their target index
        b_edges = topo.edges_by_target["B"]
        c_edges = topo.edges_by_target["C"]
        assert len(b_edges) == 1
        assert len(c_edges) == 1
        assert b_edges[0] is c_edges[0]  # Same TopoEdge object


# ---------------------------------------------------------------------------
# Hierarchy
# ---------------------------------------------------------------------------

class TestHierarchy:
    def test_parent_id(self, hierarchy_ctx: SimContext) -> None:
        topo = build_topology(hierarchy_ctx)
        assert topo.nodes["core"].parent_id is None
        assert topo.nodes["core.decode"].parent_id == "core"
        assert topo.nodes["core.execute"].parent_id == "core"

    def test_full_id_hierarchical(self, hierarchy_ctx: SimContext) -> None:
        topo = build_topology(hierarchy_ctx)
        assert topo.nodes["core.decode"].full_id == "core.decode"
        assert topo.nodes["core.execute"].full_id == "core.execute"
        assert topo.nodes["core"].full_id == "core"

    def test_local_name(self, hierarchy_ctx: SimContext) -> None:
        topo = build_topology(hierarchy_ctx)
        assert topo.nodes["core.decode"].local_name == "decode"
        assert topo.nodes["core.execute"].local_name == "execute"
        assert topo.nodes["core"].local_name == "core"

    def test_children_ids_on_node(self, hierarchy_ctx: SimContext) -> None:
        topo = build_topology(hierarchy_ctx)
        assert sorted(topo.nodes["core"].children_ids) == ["core.decode", "core.execute"]
        assert topo.nodes["core.decode"].children_ids == []
        assert topo.nodes["core.execute"].children_ids == []

    def test_children_index(self, hierarchy_ctx: SimContext) -> None:
        topo = build_topology(hierarchy_ctx)
        assert sorted(topo.children["core"]) == ["core.decode", "core.execute"]
        assert "core.decode" not in topo.children
        assert "core.execute" not in topo.children


# ---------------------------------------------------------------------------
# Object references
# ---------------------------------------------------------------------------

class TestObjectRefs:
    def test_node_object_ref(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        for mod in pipeline_ctx.modules:
            node = topo.nodes[mod.name]
            assert node.object_ref is mod

    def test_edge_object_ref(self, pipeline_ctx: SimContext) -> None:
        topo = build_topology(pipeline_ctx)
        for sig in pipeline_ctx.signals:
            matching = [e for e in topo.edges if e.signal_name == sig.name]
            assert len(matching) == 1
            assert matching[0].object_ref is sig


# ---------------------------------------------------------------------------
# Edge cases
# ---------------------------------------------------------------------------

class TestEdgeCases:
    def test_empty_context(self) -> None:
        ctx = SimContext()
        topo = build_topology(ctx)
        assert topo.nodes == {}
        assert topo.edges == []
        assert topo.edges_by_source == {}
        assert topo.edges_by_target == {}
        assert topo.children == {}

    def test_undriven_signal_skipped(self) -> None:
        """A signal with no writer should not appear as an edge."""
        ctx = SimContext()
        clk = Clock(name="sys", ctx=ctx)
        Signal[int](name="orphan", latency=0, initial=0, clock=clk, ctx=ctx)
        Consumer(name="C", clock=clk, ctx=ctx, inp=ctx.signals[0])
        topo = build_topology(ctx)
        assert topo.edges == []

    def test_signal_with_no_readers(self) -> None:
        """A signal with a writer but no readers is still an edge."""
        ctx = SimContext()
        clk = Clock(name="sys", ctx=ctx)
        sig = Signal[int](name="dangling", latency=0, initial=0, clock=clk, ctx=ctx)
        Producer(name="A", clock=clk, ctx=ctx, out=sig)
        topo = build_topology(ctx)
        assert len(topo.edges) == 1
        assert topo.edges[0].reader_ids == []
        assert topo.edges[0].writer_id == "A"
