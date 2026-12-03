"""The simulation core must import with the standard library only.

Guards requirements-core § 4.1. Third-party packages are allowed only in the
optional layers, the subpackages ``clockwork_sim.analysis`` and
``clockwork_sim.export``, installed through the extras of the same names. The
core must not import those layers either, so it never pulls in their
dependencies indirectly. The previous codebase broke this by importing the
trace layer (pandas, numpy) from the package ``__init__``.

The test needs no editing as the package grows:

- core modules are discovered by walking the package, so a new module is
  checked as soon as it exists;
- the allowlist is the interpreter's own ``sys.stdlib_module_names`` plus
  ``clockwork_sim``, so a new dependency in an extra needs no change here.

Each module is imported in a fresh interpreter, so modules already imported by
pytest or by other tests cannot hide a violation.
"""

import subprocess
import sys
from pathlib import Path

import pytest

import clockwork_sim

PACKAGE = "clockwork_sim"

# Subpackages that may use third-party packages. The core must not import them.
OPTIONAL_LAYERS = (f"{PACKAGE}.analysis", f"{PACKAGE}.export")

# Installed in the child interpreter before the module under test is imported.
# It refuses every top-level module that is neither in the standard library nor
# the package itself, and every optional layer of the package.
_GUARD = """
import importlib.abc
import sys

ALLOWED = set(sys.stdlib_module_names) | {{{package!r}}}
OPTIONAL_LAYERS = {optional_layers!r}


class StdlibOnly(importlib.abc.MetaPathFinder):
    def find_spec(self, name, path=None, target=None):
        if name.split(".")[0] not in ALLOWED:
            raise ImportError(f"core imported non-stdlib module {{name!r}}")
        if name in OPTIONAL_LAYERS or name.startswith(
            tuple(layer + "." for layer in OPTIONAL_LAYERS)
        ):
            raise ImportError(f"core imported optional layer {{name!r}}")
        return None


sys.meta_path.insert(0, StdlibOnly())
import {module}
"""


def is_optional(name: str, optional_layers: tuple[str, ...]) -> bool:
    """True if ``name`` is an optional layer or a module inside one."""
    return any(name == layer or name.startswith(layer + ".") for layer in optional_layers)


def discover_core_modules(
    package: str, package_dir: Path, optional_layers: tuple[str, ...]
) -> list[str]:
    """Every module of ``package`` outside the optional layers, sorted.

    Reads the source tree instead of using ``pkgutil.walk_packages``, which
    imports each subpackage to look inside it and so would import the optional
    layers (and their dependencies) into the test process.
    """
    found: list[str] = []
    for path in package_dir.rglob("*.py"):
        parts = path.relative_to(package_dir).with_suffix("").parts
        if parts[-1] == "__init__":
            parts = parts[:-1]
        name = ".".join((package, *parts))
        if not is_optional(name, optional_layers):
            found.append(name)
    return sorted(found)


def import_in_guarded_interpreter(
    module: str, package: str, optional_layers: tuple[str, ...], pythonpath: str | None = None
) -> subprocess.CompletedProcess[str]:
    code = _GUARD.format(package=package, optional_layers=optional_layers, module=module)
    env = None if pythonpath is None else {"PYTHONPATH": pythonpath}
    return subprocess.run(
        [sys.executable, "-c", code], capture_output=True, text=True, check=False, env=env
    )


# ----------------------------------------------------------------------------
# The real package


@pytest.mark.parametrize(
    "module",
    discover_core_modules(PACKAGE, Path(clockwork_sim.__file__).parent, OPTIONAL_LAYERS),
)
def test_core_module_imports_stdlib_only(module: str) -> None:
    result = import_in_guarded_interpreter(module, PACKAGE, OPTIONAL_LAYERS)
    assert result.returncode == 0, result.stderr


def test_package_declares_no_runtime_dependencies() -> None:
    from importlib.metadata import requires

    runtime = [r for r in (requires(PACKAGE) or []) if "extra ==" not in r]
    assert runtime == []


def test_version_matches_package_metadata() -> None:
    from importlib.metadata import version

    assert clockwork_sim.__version__ == version(PACKAGE)


# ----------------------------------------------------------------------------
# The guard itself, on a throwaway package built per test


def _write(root: Path, files: dict[str, str]) -> None:
    for relative, text in files.items():
        path = root / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)


FAKE = "fakepkg"
FAKE_LAYERS = (f"{FAKE}.analysis", f"{FAKE}.export")


def test_discovery_skips_optional_layers(tmp_path: Path) -> None:
    _write(
        tmp_path,
        {
            f"{FAKE}/__init__.py": "",
            f"{FAKE}/core.py": "",
            f"{FAKE}/sub/__init__.py": "",
            f"{FAKE}/sub/deep.py": "",
            f"{FAKE}/analysis/__init__.py": "",
            f"{FAKE}/analysis/trace.py": "",
            f"{FAKE}/export/vcd.py": "",
            f"{FAKE}/analysis_helpers.py": "",  # shares a prefix, but is core
        },
    )
    found = discover_core_modules(FAKE, tmp_path / FAKE, FAKE_LAYERS)
    assert found == [
        FAKE,
        f"{FAKE}.analysis_helpers",
        f"{FAKE}.core",
        f"{FAKE}.sub",
        f"{FAKE}.sub.deep",
    ]


@pytest.mark.parametrize(
    ("core_source", "expected_error"),
    [
        ("import json\n", None),
        ("import thirdparty\n", "non-stdlib module 'thirdparty'"),
        (f"import {FAKE}.analysis\n", f"optional layer '{FAKE}.analysis'"),
        (f"from {FAKE}.export import vcd\n", f"optional layer '{FAKE}.export'"),
    ],
)
def test_guard_blocks_non_stdlib_and_optional_layers(
    tmp_path: Path, core_source: str, expected_error: str | None
) -> None:
    _write(
        tmp_path,
        {
            "thirdparty.py": "",
            f"{FAKE}/__init__.py": "",
            f"{FAKE}/core.py": core_source,
            f"{FAKE}/analysis/__init__.py": "",
            f"{FAKE}/export/__init__.py": "",
            f"{FAKE}/export/vcd.py": "",
        },
    )
    result = import_in_guarded_interpreter(
        f"{FAKE}.core", FAKE, FAKE_LAYERS, pythonpath=str(tmp_path)
    )
    if expected_error is None:
        assert result.returncode == 0, result.stderr
    else:
        assert result.returncode != 0
        assert expected_error in result.stderr
