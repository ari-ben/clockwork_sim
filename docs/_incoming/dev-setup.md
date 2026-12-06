# Development Setup

Setting up a development environment on **Ubuntu** for Clockwork — Python plus
the TypeScript visualization.

## 1. Git

```bash
sudo apt update
sudo apt install -y git
git --version
```

Identity, set once globally — it appears in every commit:

```bash
git config --global user.name
git config --global user.email

git config --global user.name "Your Full Name"
git config --global user.email "you@example.com"
```

Basics:

```bash
git init                              # once per project
git status
git add .
git commit -m "feat: initial impl"
git log --oneline
```

Always write meaningful commit messages.

<!-- SRC: dev-setup.md § 1 -->

## 2. Poetry

```bash
curl -sSL https://install.python-poetry.org | python3 -

echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc
source ~/.bashrc

poetry --version
```

Keep virtualenvs inside the project, so that `.venv/` sits next to the code and
VS Code finds it without configuration:

```bash
poetry config virtualenvs.in-project true
```

<!-- SRC: dev-setup.md § 2 -->

## 3. Node.js and npm

Required for the visualization project, `clockwork-viz/`.

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

node --version    # v20.x
npm --version     # 10.x
```

Alternatively, via `nvm`, which is useful when different projects need
different Node versions:

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc
nvm install 20
nvm use 20
```

<!-- SRC: dev-setup.md § 4 -->

## 4. Python Project

```bash
cd ~/projects/clockwork
poetry install                     # dependencies + virtualenv
eval "$(poetry env activate)"      # activate in the current shell
```

Jupyter kernel:

```bash
poetry run python -m ipykernel install --user \
    --name clockwork --display-name "Clockwork (Python)"
```

Dependencies beyond the core library, grouped by what needs them:

| Group | Packages | Needed for |
| --- | --- | --- |
| Examples | `typer`, `rich`, `typing_extensions` | Command-line examples and their formatted output |
| Analysis | `pandas` | The trace layer |
| Notebooks | `anywidget`, `wavedrom`, `pyvcd`, `ipykernel` | The widget, WaveDrom rendering, VCD export |
| Development | `pytest`, `pyright`, `ruff` | Tests, type checking, linting |

Everyday commands, inside the activated environment:

```bash
pytest tests/
pyright .
ruff check .
deactivate
```

If the environment breaks, remove and reinstall it:

```bash
poetry env remove python3.12
poetry install
```

<!-- SRC: dev-setup.md § 3, § 8 -->

## 5. TypeScript Project

```bash
cd ~/projects/clockwork/clockwork-viz
npm install
```

### 5.1 Dependencies

```bash
# dev
npm install -D vite@7           # build tool and dev server
npm install -D vitest           # unit test runner, integrates with Vite
npm install -D jsdom            # DOM environment for vitest
npm install -D typescript       # compiler, for the typecheck script
npm install -D @types/d3
npm install -D @anywidget/vite  # notebook HMR — see § 6.2

# runtime
npm install d3                  # SVG rendering
npm install elkjs               # graph layout engine
npm install @msagl/core         # edge router, layout mode 3
```

> **Vite 7, not 8.** `@anywidget/vite` did not support Vite 8 when this was
> written. **To be rechecked** before any upgrade:
> `npm info @anywidget/vite peerDependencies`

### 5.2 Commands

```bash
npm run dev        # vite — dev server with HMR, serving the standalone harness
npm run build      # vite build — library build of the widget bundle
npm run test       # vitest run
npm run test:watch # vitest, watch mode
npm run typecheck  # tsc --noEmit
```

Note that `npm run dev` starts the **dev server**, not a watching build. It
serves `index.html` and `src/standalone.ts` with hot module replacement, which
is the webapp loop of § 6.1. The watching build used by the paused notebook loop
in § 6.2 is `vite build --watch`, which is not bound to a script.

<!-- SRC: dev-setup.md § 5; viz package.json, vite.config.ts; worklog V5.9 -->

## 6. Development Loops

There are two, because there are two deployment targets. The webapp is the
current focus; the notebook path is paused. See the visualization architecture
for why.

### 6.1 Webapp — current

The standalone webapp is developed with npm and Vite directly. No Python link
is involved, so there is no kernel and nothing to restart.

```bash
cd clockwork-viz
npm run dev        # http://localhost:5173/
```

The dev server serves `index.html` and `src/standalone.ts` with hot module
replacement: edit renderer code, save, and the page updates.

### 6.2 Notebook — paused

Two approaches, neither in active use.

**A — `vite build --watch`.** Vite watches sources and rebuilds
`dist/index.js` on save; `widget.py` points at that file. Reliable, but the
Jupyter kernel must be restarted to pick up each rebuild.

Terminal 1:

```bash
cd clockwork-viz
npx vite build --watch   # leave running while working on renderer code
```

Terminal 2:

```bash
cd ~/projects/clockwork
eval "$(poetry env activate)"
jupyter notebook   # or work in VS Code with the Jupyter extension
```

**B — `@anywidget/vite` HMR.** The plugin connects Vite's dev server directly
to AnyWidget: edit a `.ts` file, save, and the widget updates live with no
kernel restart. `widget.py` would point at `src/index.ts`, with the dev server
serving compiled JS.

```bash
npx vite           # dev server on http://localhost:5173/
```

*Status: installed, not working, to be rechecked.* AnyWidget read the raw `.ts`
file from disk instead of fetching from the Vite dev server, and the browser
cannot parse TypeScript — `SyntaxError: Unexpected token '{'`. The plugin
therefore needs a TypeScript-to-JavaScript compilation step on the JS/TS/CSS
side, or a `widget.py` that references the dev server URL rather than a file
path.

This remains the preferred notebook loop once it works.

**Switching between the two is a source edit.** `widget.py` holds both pairs of
paths, one pair commented out:

```python
# Development: point at source; the Vite dev server handles HMR
# _esm = _VIZ_SRC / "index.ts"
# _css = _VIZ_SRC / "styles.css"

# Production
_esm = _VIZ_DIST / "index.js"
_css = _VIZ_DIST / "index.css"
```

It currently ships configured for production. Note that the module docstring
still recommends approach B and advises against A; that text predates the
failure above and should not be followed until B works.

For distribution, always `npm run build` and leave `widget.py` pointing at
`dist/index.js`.

<!-- SRC: dev-setup.md § 5, § 8; architecture-viz.md § 3; worklog.md § 5.14 -->

## 7. VS Code

| Extension | ID | Purpose |
| --- | --- | --- |
| Python | `ms-python.python` | Python language support |
| Pylance | `ms-python.vscode-pylance` | Type checking (pyright) |
| Ruff | `charliermarsh.ruff` | Python linting and formatting |
| Jupyter | `ms-toolsai.jupyter` | Notebook support |
| ESLint | `dbaeumer.vscode-eslint` | JS/TS linting |
| Prettier | `esbenp.prettier-vscode` | JS/TS/CSS formatting |
| Surfer | `surfer-project.surfer` | VCD waveform viewer |

```bash
code --install-extension ms-python.python
code --install-extension ms-python.vscode-pylance
code --install-extension charliermarsh.ruff
code --install-extension ms-toolsai.jupyter
code --install-extension dbaeumer.vscode-eslint
code --install-extension esbenp.prettier-vscode
code --install-extension surfer-project.surfer
```

Point the workspace at the Poetry virtualenv, in `.vscode/settings.json`:

```json
{
    "python.defaultInterpreterPath": ".venv/bin/python",
    "python.terminal.activateEnvironment": true
}
```

Or `Ctrl+Shift+P` → "Python: Select Interpreter" → the Poetry venv path from
`which python`. The status bar shows the active environment; VS Code remembers
it per workspace.

<!-- SRC: dev-setup.md § 6 -->

## 8. `.gitignore`

Never commit generated files, secrets, binaries, or environment-specific paths.

Ignore at least:

- virtual environments — `.venv/`, `venv/`
- Python bytecode — `__pycache__/`, `*.pyc`
- IDE files — `.vscode/`, `.idea/`
- Node artifacts — `node_modules/`, `dist/`
- coverage artifacts — `.coverage`, `htmlcov/`
- local config overrides

<!-- SRC: dev-setup.md § 7 -->

## 9. Verify the Setup

```bash
# Python
pytest tests/
pyright .
ruff check .

# TypeScript
cd clockwork-viz
npm run build
npm run test
```

For the notebook path: run `npm run build` in `clockwork-viz/` (or leave
`npm run dev` running), open the notebook, restart the kernel, and run all
cells.

<!-- SRC: dev-setup.md § 3, § 8 -->
