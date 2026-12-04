"""Import one module while allowing only the standard library.

Run as a script in a fresh, isolated interpreter by
``tests/test_dependencies.py``::

    python -I tests/stdlib_guard.py clockwork_sim.core \\
        --package clockwork_sim \\
        --optional-layer clockwork_sim.analysis \\
        --optional-layer clockwork_sim.export

It installs an import hook that refuses every top-level module that is neither
in the standard library nor the package itself, and every optional layer of
the package, then imports the module. A refused import raises ``ImportError``
and the script exits non-zero with the traceback on stderr.

A fresh interpreter is required: inside the pytest process, modules already
imported by pytest or by other tests would hide a violation.
"""

import argparse
import importlib
import importlib.abc
import sys
from collections.abc import Sequence
from importlib.machinery import ModuleSpec
from types import ModuleType


def is_optional(name: str, optional_layers: Sequence[str]) -> bool:
    """True if ``name`` is an optional layer or a module inside one."""
    return any(name == layer or name.startswith(layer + ".") for layer in optional_layers)


class StdlibOnly(importlib.abc.MetaPathFinder):
    """Import hook that refuses non-stdlib modules and the optional layers."""

    def __init__(self, package: str, optional_layers: Sequence[str]) -> None:
        self.allowed = set(sys.stdlib_module_names) | {package}
        self.optional_layers = tuple(optional_layers)

    def find_spec(
        self,
        fullname: str,
        path: Sequence[str] | None,
        target: ModuleType | None = None,
    ) -> ModuleSpec | None:
        if fullname.split(".")[0] not in self.allowed:
            raise ImportError(f"core imported non-stdlib module {fullname!r}")
        if is_optional(fullname, self.optional_layers):
            raise ImportError(f"core imported optional layer {fullname!r}")
        return None  # Not refused: let the normal finders locate it.


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(
        description="Import one module while allowing only the standard library."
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
    sys.meta_path.insert(0, StdlibOnly(args.package, args.optional_layers))
    importlib.import_module(args.module)


if __name__ == "__main__":
    main()
