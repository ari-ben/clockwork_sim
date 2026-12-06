# From Gemini and Kimi

## **Project "Clockwork" Technical Summary**

**Project Goal:** To create a high-performance infrastructure for microarchitectural and performance modeling. Unlike standard RTL simulators, "Clockwork" prioritizes **human-centric design**: maximum readability, adherence to modern **idiomatic Python** (3.12+), and defensive coding. A core objective is high-fidelity observability, specifically targeting **interactive REPL workflows** via Jupyter Notebooks and dynamic visualizations using **Dash Cytoscape**. These tools will visualize data flow and state changes across nested structural units and connections in both web and notebook environments.

---

### **1. Current Architecture & Evaluation**

* **Kernel Abstractions:** A coherent trio of `Clock`, `Signal`, and `Module`.
* **Execution Model:** A two-phase "combinational then clock" schedule, mirroring SystemC/RTL simulator mental models (e.g., Delta-cycles).
* **Tooling:** Modern Python gold standard using `Poetry`, `pyproject.toml`, and strict static analysis (`ruff`, `mypy`).
* **Observability:** Integrated `Recorder` for structured, low-overhead tracing, optimized through real-world debug sessions (e.g., the "choking arbiter" case).
* **Maturity:** Proof-of-concept achieved; API surface is frozen enough to begin expansion into complex CPU modeling (Project *Wooozard*).

---

### **2. Development Philosophy & Constraints**

Based on user requirements, the following principles guide the project's evolution:

* **Usage-Driven Abstraction:** High-level abstractions (like Signal Bundles/Interfaces) must **not** be implemented prematurely. They will be derived from pattern recognition across multiple examples and dependent projects (*Wooozard*).
* **Structural Rigidity:** * Modules and Signals are strictly bound to a single clock domain.
* CDC (Clock Domain Crossing) is never implicit; it must be handled by explicit, specialized structures.

* **Non-Linear Implementation:** Functionality precedes full documentation, but testing keeps pace with each feature merge, and the kernel is designed for  testability.

---

### **3. Planned Expansions (The Roadmap)**

| Feature | Implementation Strategy |
| --- | --- |
| **Simulation Context** | Elimination of all `ClassVar` globals. Replace with an injected context to support multi-threaded simulation and independent parallel runs. |
| **Multi-Clock Domains** | Single "system clock" base with individual clocks defining `duty_cycle` and `shift` (phase). |
| **Delta-Cycle Model** | Enhance `Orchestrator` to yield between levels, allowing wired/combinational signals to converge in zero-time. Exposes ‘run up to level N’ for GUI single-stepping. This also enables "fractional cycle" stepping for the GUI. |
| **Interactive Visualization** | Export JSON traces ready for Dash-Cytoscape to visualize the fixed layout of nested units and state changes. |

---

### **4. Operational Backlog**

#### **Phase 1: Stabilization**

1. Apply minor bug fixes and "foot-gun" removals identified in the audit.
1. Incorporate insights from "choking arbiter" debug sessions to improve `Recorder` output.
1. Map and implement a comprehensive unit/integration test suite (current coverage ~5%).

#### **Phase 2: Infrastructure**

Beyond the code, the project requires a robust local infrastructure:

1. **Local Dev-Ops:** Establishment of a local commits structures and of Git server (GitLab/Codeberg style) for private code reviews and CI/CD.
1. **Project Management:** Implementation of local ticketing and a refined Git commit process.
1. **Privacy-First Backup:** Synchronization to a secure, private-first server.
1. **Testing:** Transition from  coverage to a comprehensive suite using `hypothesis` for latency and cycle-accuracy edge cases.

#### **Phase 3: Documentation**

* Populate `README.md`.
* Formalize requirements (`reqs.md`), Architectural Decision Records (ADRs), and design docs.

---
