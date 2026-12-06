# Development Setup Guide

This guide covers setting up a development environment on Ubuntu for
Python + TypeScript projects. Written for `clockwork` but the general
sections (1–6) apply to any project.

---

## 1. Install Git

```bash
sudo apt update
sudo apt install -y git
```

### Verify Git installation

```bash
git --version
```

### Configure identity (once, global)

```bash
# Check current config
git config --global user.name
git config --global user.email

# Set if missing
git config --global user.name "Your Full Name"
git config --global user.email "you@example.com"
```

These appear in every commit you make.

### Git basics

```bash
git init                              # Initialize repo (once per project)
git status                            # Check status
git add .                             # Stage all changes
git commit -m "feat: initial impl"    # Commit
git log --oneline                     # View history
```

Always write meaningful commit messages.

---

## 2. Install Poetry (Python package manager)

Recommended method (official installer):

```bash
curl -sSL https://install.python-poetry.org | python3 -
```

### Add to Poetry PATH

```bash
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc
source ~/.bashrc
```

### Verify Poetry installation

```bash
poetry --version
```

### Configure for in-project virtualenvs

```bash
poetry config virtualenvs.in-project true
```

If you had already a virtual env, remove it:

```bash
poetry env remove python3.12
```

Now install poetry env:

```bash
poetry install
```

This creates `.venv/` inside the project directory instead of in a
global cache. Makes it easier for VS Code to find and for CI to cache.

---

## 3. Python Project Workflow

Inside any Poetry-managed project:

```bash
# Install dependencies + create virtual env
poetry install

# Activate the virtual environment in current shell
eval "$(poetry env activate)"

# Run tests
pytest tests/

# Type check (if pyright is configured)
pyright .

# Lint (if ruff is configured)
ruff check .

# Deactivate
deactivate
```

### Reset virtualenv (if something breaks)

```bash
poetry env remove python3.12
poetry install
```

---

## 4. Install Node.js and npm

Required for the TypeScript/CSS visualization project (`clockwork-viz/`).

### Install Node.js via NodeSource (recommended for Ubuntu)

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
```

### Verify the Node and NPM installation

```bash
node --version    # should be v20.x
npm --version     # should be 10.x
```

### Alternative — install via nvm (Node Version Manager)

```bash
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.3/install.sh | bash
source ~/.bashrc
nvm install 20
nvm use 20
```

`nvm` is useful if you need multiple Node versions across projects.

---

## 5. TypeScript / Vite Project Setup

For projects with a separate TS/CSS directory (e.g., `clockwork-viz/`):

### Install TS project dependencies

```bash
cd clockwork-viz
npm install
```

### Key dev dependencies

```bash
npm install -D vite@7         # Build tool + dev server (v7, not v8 — see note)
npm install -D vitest         # Unit test runner (integrates with Vite)
npm install -D @types/d3      # Type declarations for d3
npm install -D @anywidget/vite  # AnyWidget HMR plugin (not working yet — see below)
```

> **Note on Vite version:** `@anywidget/vite` does not yet support Vite 8
> (released March 2026). Use Vite 7 until the plugin is updated. Check
> compatibility before upgrading: `npm info @anywidget/vite peerDependencies`

### Key runtime dependencies

```bash
npm install d3                # SVG rendering
npm install elkjs             # Graph layout engine
```

### Development workflow — two options

**Option A: `vite build --watch` (current, working)**

Vite watches source files and rebuilds `dist/index.js` on every save.
`widget.py` points at `dist/index.js`. You need to restart the Jupyter
kernel to pick up the rebuilt bundle. Not instant, but reliable.

```bash
npm run dev       # runs: vite build --watch
npm run build     # runs: vite build (one-off production build)
npm run test      # runs: vitest run
```

**Option B: `@anywidget/vite` HMR plugin (goal, not yet working)**

The `@anywidget/vite` plugin connects Vite's dev server directly to
AnyWidget, enabling true HMR — edit `.ts`, save, widget updates live
in the notebook without kernel restart. `widget.py` would point at
`src/index.ts` and the Vite dev server serves the compiled JS.

```bash
npx vite          # starts Vite dev server at http://localhost:5173/
```

**Status:** Installed but not working. AnyWidget reads the raw `.ts`
file from disk instead of fetching from the Vite dev server, causing
`SyntaxError: Unexpected token '{'` (browser can't parse TypeScript).
Needs investigation — likely requires a different widget configuration
or a specific `@anywidget/vite` setup we're missing.

**TODO:** Debug the HMR plugin setup. Check if `widget.py` needs to
reference the dev server URL instead of a file path, or if there's
an additional configuration step in `vite.config.ts`.

For production (distribution without dev server), always use
`npm run build` and point `widget.py` at `dist/index.js`.

---

## 6. VS Code Setup

### Extensions (recommended for Python + TS projects)

| Extension | ID | Purpose |
| --- | --- | --- |
| Python | `ms-python.python` | Python language support |
| Pylance | `ms-python.vscode-pylance` | Type checking (pyright) |
| Ruff | `charliermarsh.ruff` | Python linting + formatting |
| Jupyter | `ms-toolsai.jupyter` | Notebook support |
| ESLint | `dbaeumer.vscode-eslint` | JS/TS linting |
| Prettier | `esbenp.prettier-vscode` | JS/TS/CSS formatting |
| Surfer | `surfer-project.surfer` | VCD waveform viewer |

Install from command line:

```bash
code --install-extension ms-python.python
code --install-extension ms-python.vscode-pylance
code --install-extension charliermarsh.ruff
code --install-extension ms-toolsai.jupyter
code --install-extension dbaeumer.vscode-eslint
code --install-extension esbenp.prettier-vscode
code --install-extension surfer-project.surfer
```

### Python interpreter (per project)

Add to the project's `.vscode/settings.json`:

```json
{
    "python.defaultInterpreterPath": ".venv/bin/python",
    "python.terminal.activateEnvironment": true
}
```

Or manually: `Ctrl+Shift+P` → "Python: Select Interpreter" → choose the
Poetry venv path from `which python`.

The status bar (bottom-left) should show the venv name. Verify:

```python
python -c "from clockwork import Signal; print('OK')"
```

Once set, VS Code remembers this per-workspace.

---

## 7. `.gitignore`

Always include a `.gitignore` to avoid committing generated files.

Key things to ignore:

- Virtual environments (`.venv/`, `venv/`)
- Python bytecode (`__pycache__/`, `*.pyc`)
- IDE files (`.vscode/`, `.idea/`)
- Node artifacts (`node_modules/`, `dist/`)
- Test coverage artifacts (`.coverage`, `htmlcov/`)
- Local config overrides

Never commit secrets, binaries, or environment-specific paths.

---

## 8. Clockwork-Specific Setup

This section is specific to the `clockwork` project.

### Install Python dependencies

```bash
cd ~/projects/clockwork
poetry install
```

### Install Jupyter kernel

```bash
poetry run python -m ipykernel install --user --name clockwork --display-name "Clockwork (Python)"
```

### Install viz dependencies

```bash
cd ~/projects/clockwork/clockwork-viz
npm install
```

### Run the full dev environment

Terminal 1 — Vite build watch (rebuilds renderer on save):

```bash
cd clockwork-viz
npm run dev
# Watches .ts files, rebuilds dist/index.js on save
# Leave running while working on renderer code
```

Terminal 2 — Jupyter / Python work:

```bash
cd ~/projects/clockwork
eval "$(poetry env activate)"
jupyter notebook
# or just work in VS Code with the Jupyter extension
```

> **Note:** After Vite rebuilds, you need to restart the Jupyter kernel
> to pick up the new `dist/index.js`. This is a known limitation until
> the `@anywidget/vite` HMR plugin is debugged (see section 5).

### Verify everything works

```bash
# Python
pytest tests/
pyright .

# TypeScript — production build
cd clockwork-viz
npm run build
npm run test

# Notebook
# 1. Run `npm run build` in clockwork-viz/ (or have `npm run dev` running)
# 2. Open notebooks/viz_test.ipynb
# 3. Restart kernel, run all cells
# 4. Verify widgets render correctly
```
