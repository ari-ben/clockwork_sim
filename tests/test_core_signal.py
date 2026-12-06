from clockwork import Clock, Signal, Module, Simulation


def test_signal_zero_latency():
    class MockMod(Module):
        def process(self) -> None: pass

    sim = Simulation()
    ctx = sim.sim_ctx
    clock = Clock(name="clock", ctx=ctx)
    sig = Signal(latency=0, initial=42, clock=clock, name="signal", ctx=ctx)
    mod = MockMod(name="mock_mod", clock=clock, ctx=ctx)

    writer = sig.create_writer_port(owner=mod)
    reader = sig.create_reader_port(owner=mod)
    
    assert reader.read() == 42
    writer.write(100)
    assert reader.read() == 100

