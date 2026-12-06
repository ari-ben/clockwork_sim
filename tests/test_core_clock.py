"""
Unit tests for the Clock class.

Tests cover lifecycle, sealing, uniqueness, global tracking, and tick behavior.
"""


import pytest
from unittest.mock import Mock
from clockwork import Clock


@pytest.fixture(autouse=True)
def reset_clocks():
    """Ensure Clock starts fresh for every test."""
    # Clock._reset_for_testing()  # pyright: ignore[reportPrivateUsage] using private "for_testing" method
    pass


def test_clock_requires_non_empty_name() -> None:
    """Clock construction fails if name is empty or whitespace-only."""
    with pytest.raises(ValueError, match="non-empty"):
        Clock("")

    with pytest.raises(ValueError, match="non-empty"):
        Clock("   ")


def test_clock_name_is_readable() -> None:
    """Clock.name returns the name given at construction."""
    clk = Clock("sys")
    assert clk.name == "sys"


def test_clock_rejects_duplicate_names() -> None:
    """Creating two clocks with the same name raises ValueError."""
    clk1 = Clock("clk1")   # keep first one alive
    with pytest.raises(ValueError, match="already exists"):
        Clock("clk1")
    assert clk1.name == "clk1"


def test_clock_seal_is_idempotent() -> None:
    """Calling seal() multiple times is safe."""
    clk = Clock("test")
    clk.seal()
    clk.seal()  # Should not raise
    assert clk.cycle == 0


def test_clock_starts_at_cycle_0() -> None:
    """New clock has cycle 0 before any tick."""
    clk = Clock("test")
    assert clk.cycle == 0


def test_clock_tick_raises_before_seal() -> None:
    """Calling tick() before seal() raises RuntimeError."""
    clk = Clock("test")
    with pytest.raises(RuntimeError, match="tick clock before it is sealed"):
        clk.tick()


def test_clock_tick_increments_cycle_by_one_after_seal() -> None:
    """After seal(), tick() increments cycle by exactly 1."""
    clk = Clock("test")
    clk.seal()
    clk.tick()
    assert clk.cycle == 1


def test_clock_tick_is_monotonic() -> None:
    """Repeated tick() calls produce strictly increasing cycles."""
    clk = Clock("test")
    clk.seal()
    # Test several iterations to catch off-by-one errors
    for i in range(1, 6):
        clk.tick()
        assert clk.cycle == i


# TODO(ariben): Handle global state better in tests.
def test_clock_tracks_all_instances() -> None:
    """Clock.get_all_instances() returns all live clocks."""
    clk1 = Clock("a")
    clk2 = Clock("b")
    instances = Clock.get_all_instances()
    assert len(instances) == 2
    assert clk1 in instances
    assert clk2 in instances


def test_clock_instances_are_independent() -> None:
    """Ticking one clock does not affect another."""
    clk1 = Clock("a")
    clk2 = Clock("b")
    clk1.seal()
    clk2.seal()
    clk1.tick()
    assert clk1.cycle == 1
    assert clk2.cycle == 0


def test_clock_creation_fails_after_global_seal() -> None:
    """Creating a clock after Clock.seal_globally() raises RuntimeError."""
    Clock.seal_globally()
    with pytest.raises(RuntimeError, match="global seal"):
        Clock("new")


def test_clock_accepts_advancer() -> None:
    """Clock accepts advancers. via test hook."""
    clk = Clock("test")
    
    # Create a mock advancer (duck-typed)
    mock_adv = Mock()
    
    # Register using test-only method (minimal private access)
    clk._register_advancer_for_testing(mock_adv)  # pyright: ignore[reportPrivateUsage] using private "for_testing" method
    
    # Seal and tick
    clk.seal()
    clk.tick()
    
    # Verify .advance() was called
    mock_adv.advance.assert_called_once()


def test_clock_allows_multiple_advancers() -> None:
    """Clock can register and call multiple advancers."""
    clk = Clock("test")
    
    # Create two mock advancers
    adv1 = Mock()
    adv2 = Mock()
    
    # Register both before seal
    clk._register_advancer_for_testing(adv1)  # pyright: ignore[reportPrivateUsage] using private "for_testing" method
    clk._register_advancer_for_testing(adv2)  # pyright: ignore[reportPrivateUsage] using private "for_testing" method
    
    clk.seal()
    clk.tick()
    
    # Both should be called exactly once
    adv1.advance.assert_called_once()
    adv2.advance.assert_called_once()


def test_clock_tick_calls_all_advancers_in_order() -> None:
    """Clock.tick() calls advancers in registration order."""
    clk = Clock("test")
    
    call_order: list[str] = []
    
    adv1 = Mock()
    adv1.advance.side_effect = lambda: call_order.append("adv1")
 
    adv2 = Mock()
    adv2.advance.side_effect = lambda: call_order.append("adv2")
    
    # Register in this order
    clk._register_advancer_for_testing(adv1)  # pyright: ignore[reportPrivateUsage] using private "for_testing" method
    clk._register_advancer_for_testing(adv2)  # pyright: ignore[reportPrivateUsage] using private "for_testing" method
    
    clk.seal()
    clk.tick()
    
    # Verify both were called and in correct order
    assert call_order == ["adv1", "adv2"]
