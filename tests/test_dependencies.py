"""The simulation core must import with the standard library only.

Guards requirements-core § 4.1. Third-party packages are allowed only in the
optional layers, the subpackages ``clockwork_sim.analysis`` and
``clockwork_sim.export``, installed through the extras of the same names. The
core must not import those layers either, so it never pulls in their
dependencies indirectly. The previous codebase broke this by importing the
trace layer (pandas, numpy) from the package ``__init__``.

The test needs no editing as the package grows:

- core modules are discovered from the source tree, so a new module is checked
  as soon as it exists;
- the allowlist is the interpreter's own ``sys.stdlib_module_names`` plus
  ``clockwork_sim``, so a new dependency in an extra needs no change here.

Each module is imported by ``tests/stdlib_guard.py`` in a fresh, isolated
interpreter, so modules already imported by pytest or by other tests cannot
hide a violation.
"""

import importlib.util
import subprocess
import sys
from pathlib import Path

import pytest

from stdlib_guard import optional_layer_of

PACKAGE = "clockwork_sim"

# Subpackages that may use third-party packages. The core must not import them.
OPTIONAL_LAYERS = (f"{PACKAGE}.analysis", f"{PACKAGE}.export")

# The import guard, run as a script in a fresh interpreter per module.
GUARD_SCRIPT = Path(__file__).with_name("stdlib_guard.py")


def package_dir(package: str) -> Path:
    """The package's source folder, found without importing the package.

    Importing it here would run its ``__init__`` inside pytest, so a forbidden
    import would fail test collection instead of being reported by the guard.
    """
    spec = importlib.util.find_spec(package)
    assert spec is not None
    assert spec.submodule_search_locations is not None
    return Path(next(iter(spec.submodule_search_locations)))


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
        if optional_layer_of(name, optional_layers) is None:
            found.append(name)
    return sorted(found)


def import_in_guarded_interpreter(
    module: str, package: str, optional_layers: tuple[str, ...], path: Path | None = None
) -> subprocess.CompletedProcess[str]:
    """Import ``module`` through ``stdlib_guard.py`` in a fresh, isolated interpreter."""
    command = [sys.executable, "-I", str(GUARD_SCRIPT), module, "--package", package]
    for layer in optional_layers:
        command += ["--optional-layer", layer]
    if path is not None:
        command += ["--path", str(path)]
    return subprocess.run(command, capture_output=True, text=True, check=False)


# ----------------------------------------------------------------------------
# The real package


@pytest.mark.parametrize(
    "module",
    discover_core_modules(PACKAGE, package_dir(PACKAGE), OPTIONAL_LAYERS),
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

    import clockwork_sim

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


def _guard_fake_core(tmp_path: Path, core_source: str) -> subprocess.CompletedProcess[str]:
    """Build the fake package with ``core_source`` as its core module and guard it."""
    _write(
        tmp_path,
        {
            "thirdparty.py": "",
            "otherparty.py": "",
            f"{FAKE}/__init__.py": "",
            f"{FAKE}/core.py": core_source,
            f"{FAKE}/analysis/__init__.py": "",
            f"{FAKE}/export/__init__.py": "",
            f"{FAKE}/export/vcd.py": "",
        },
    )
    return import_in_guarded_interpreter(f"{FAKE}.core", FAKE, FAKE_LAYERS, path=tmp_path)


@pytest.mark.parametrize(
    ("core_source", "expected"),
    [
        ("import json\nimport collections.abc\n", []),
        # sysconfig loads _sysconfigdata_*, which sys.stdlib_module_names omits.
        ("import sysconfig\nsysconfig.get_config_vars()\n", []),
        ("import thirdparty\n", ["core imported non-stdlib module 'thirdparty'"]),
        (f"import {FAKE}.analysis\n", [f"core imported optional layer '{FAKE}.analysis'"]),
        (f"from {FAKE}.export import vcd\n", [f"core imported optional layer '{FAKE}.export'"]),
        (
            "import notinstalled\n",
            ["core imported non-stdlib module 'notinstalled' (could not be imported)"],
        ),
        (
            # Every violation is reported, not just the first.
            f"import thirdparty\nimport otherparty\nimport {FAKE}.analysis\n",
            [
                "core imported non-stdlib module 'otherparty'",
                "core imported non-stdlib module 'thirdparty'",
                f"core imported optional layer '{FAKE}.analysis'",
            ],
        ),
        (
            # Violations found before a missing module are kept.
            "import thirdparty\nimport notinstalled\n",
            [
                "core imported non-stdlib module 'notinstalled' (could not be imported)",
                "core imported non-stdlib module 'thirdparty'",
            ],
        ),
    ],
)
def test_guard_reports_violations(tmp_path: Path, core_source: str, expected: list[str]) -> None:
    result = _guard_fake_core(tmp_path, core_source)
    assert result.stderr.splitlines() == expected
    assert result.returncode == (1 if expected else 0)


def test_guard_keeps_pythons_error_for_a_missing_own_module(tmp_path: Path) -> None:
    # A typo in the package's own module names is not a dependency violation.
    result = _guard_fake_core(tmp_path, f"import {FAKE}.typo\n")
    assert result.returncode != 0
    assert f"ModuleNotFoundError: No module named '{FAKE}.typo'" in result.stderr
