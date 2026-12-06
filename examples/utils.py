import logging
import sys

def setup_example_logging() -> None:
    """Configure clockwork logger for examples (idempotent)."""
    # Configure clockwork logger to output to stdout
    clockwork_logger = logging.getLogger("clockwork")
    clockwork_logger.setLevel(logging.DEBUG)

    # Avoid duplicate logs if already configured
    if not clockwork_logger.handlers:
        handler = logging.StreamHandler(sys.stdout)
        formatter = logging.Formatter("[%(name)s] %(message)s")
        handler.setFormatter(formatter)
        clockwork_logger.addHandler(handler)
