# Clockwork — Visualization Requirements

## Context

Clockwork is a cycle-accurate hardware simulation framework in pure Python for educational purposes. It models modules (processing units), signals (directed connections with configurable latency), and clocks. Simulations proceed cycle-by-cycle with an orchestrator executing modules in topological order.

The visualization must serve as the primary interactive exploration and debugging tool for Clockwork simulations, suitable for both education and development.

## Target Environments

1. **Jupyter Notebook** (primary, immediate need) — inline in VS Code or browser-based Jupyter
2. **Standalone web app** (future) — served by FastAPI/Dash, full-featured
3. **Embeddable component** (future) — reusable in other contexts

---

## Requirements

### Static Structure

| ID | Requirement | Description | Priority |
| -- | ----------- | ----------- | -------- |
| S1 | **Module nodes with state** | Modules are nodes displaying name, type, and current internal state (e.g., counter value, buffer contents) | Must |
| S2 | **Module hierarchy / nesting** | Modules can contain sub-modules. Visual representation must show parent modules as containers with child modules inside them (compound/group nodes). Multiple nesting levels. | Must |
| S3 | **Directed signal edges** | Signals are directed edges from writer module to reader module(s), including fan-out (one writer → multiple readers) | Must |
| S4 | **Cross-hierarchy signal routing** | Signals can cross hierarchy boundaries — e.g., from Module A directly into Module B.B1 (a child of B) | Must |
| S5 | **Signal bundling** | Group related signals visually (e.g., data + valid + backward-ready as a bus/bundle) | Should |
| S6 | **Signal as nodes (optional)** | Signals may optionally be represented as a different type of node (between writer and readers) rather than pure edges, if this improves clarity for fan-out or bus visualization | Nice to have |
| S7 | **Data structure visualization** | Ability to render internal data structures within module nodes — e.g., a CPU reorder buffer (ROB) as a table/queue with entries, head/tail pointers, and per-entry state | Should |

### Dynamic — Animation

| ID | Requirement | Description | Priority |
| -- | ----------- | ----------- | -------- |
| D1 | **Signal data flow animation** | Animate data tokens/values flowing along signal edges from writer to reader, visually showing propagation. For latency > 0, show the value "in flight" for the appropriate number of cycles. | Must |
| D2 | **Module state change animation** | When a module's internal state changes (e.g., counter increments, buffer fills), animate the transition — highlight, color change, value update | Must |
| D3 | **Data structure state animation** | Animate changes within data structures — e.g., new entry added to ROB, entry retired, pointer advancement | Should |

### Dynamic — Interactive Controls

| ID | Requirement | Description | Priority |
| -- | ----------- | ----------- | -------- |
| I1 | **Clickable elements** | All elements are clickable — modules, signals, data values in flight, internal state. Click reveals detail panel or triggers action. | Must |
| I2 | **Step-based playback** | User can step forward by N simulation ticks (orchestrator levels within a cycle) or N full cycles. Play/pause/step controls. | Must |
| I3 | **Selective dimming/greying** | User can select which static elements to grey out or hide, to focus on specific modules or signal paths | Nice to have |
| I4 | **Zoom, pan, drag** | Standard graph navigation: scroll to zoom, click-drag to pan, drag nodes to rearrange | Must |

---
