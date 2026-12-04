"""Import one module and report every non-stdlib module it pulled in.

Run as a script in a fresh, isolated interpreter by
``tests/test_dependencies.py``::

    python -I tests/stdlib_guard.py clockwork_sim.core \\
        --package clockwork_sim \\
        --optional-layer clockwork_sim.analysis \\
        --optional-layer clockwork_sim.export

It records which modules are already loaded, imports the module, and looks at
what is new in ``sys.modules``. Each new module must be in the standard library
or in the package itself, and must not be one of the package's optional
layers. Every violation is printed to stderr and the script exits with 1.

A fresh interpreter is required: inside the pytest process, modules already
imported by pytest or by other tests would hide a violation.
"""

import argparse
import importlib
import sys
from collections.abc import Iterable, Sequence


def optional_layer_of(name: str, optional_layers: Sequence[str]) -> str | None:
    """The optional layer that is or contains module ``name``, or None.

    Layers never nest, so at most one matches.
    """
    for layer in optional_layers:
        if name == layer or name.startswith(layer + "."):
            return layer
    return None


def is_stdlib(top_level: str) -> bool:
    """True if ``top_level`` is a standard-library module.

    ``sys.stdlib_module_names`` omits ``_sysconfigdata_*``, a platform-specific
    module generated at build time that ``sysconfig`` loads.
    """
    return top_level in sys.stdlib_module_names or top_level.startswith("_sysconfigdata_")


def violation(name: str, package: str, optional_layers: Sequence[str]) -> str | None:
    """Why the core may not import module ``name``, or None if it may."""
    top_level = name.split(".")[0]
    if not is_stdlib(top_level) and top_level != package:
        return f"core imported non-stdlib module {top_level!r}"
    layer = optional_layer_of(name, optional_layers)
    if layer is not None:
        return f"core imported optional layer {layer!r}"
    return None


def violations(names: Iterable[str], package: str, optional_layers: Sequence[str]) -> list[str]:
    """The distinct violations among ``names``, sorted."""
    found = {violation(name, package, optional_layers) for name in names}
    return sorted(message for message in found if message is not None)


def check(module: str, package: str, optional_layers: Sequence[str]) -> list[str]:
    """Import ``module`` and return the violations it caused."""
    already_loaded = set(sys.modules)
    problems: list[str] = []
    try:
        importlib.import_module(module)
    except ModuleNotFoundError as error:
        # A forbidden module that is not installed: report it in the guard's
        # terms. Anything else (e.g. a typo in the package's own module names)
        # is a real error and keeps Python's message.
        missing = error.name
        reason = None if missing is None else violation(missing, package, optional_layers)
        if reason is None:
            raise
        problems.append(f"{reason} (could not be imported)")
    newly_loaded = set(sys.modules) - already_loaded
    problems += violations(newly_loaded, package, optional_layers)
    return sorted(set(problems))


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Import one module and report every non-stdlib module it pulled in."
    )
    parser.add_argument("module", help="module to import, e.g. clockwork_sim.core")
    parser.add_argument("--package", required=True, help="the package's own name")
    parser.add_argument(
        "--optional-layer",
        action="append",
        default=[],
        dest="optional_layers",
        help="subpackage the core must not import; repeatable",
    )
    parser.add_argument(
        "--path",
        action="append",
        default=[],
        help="directory to put on sys.path first; repeatable (used by the guard's own tests)",
    )
    args = parser.parse_args(argv)

    sys.path[:0] = args.path
    problems = check(args.module, args.package, args.optional_layers)
    for problem in problems:
        print(problem, file=sys.stderr)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
