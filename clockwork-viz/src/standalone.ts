// ===========================================================================
// Standalone entry — the primary dev harness. Renders an example (chosen via
// ?example=<id>) in a plain browser page with no Python/AnyWidget.
//
// The chrome (selector, playback controls, detail panel) is SHARED across all
// examples: switching example re-renders the graph and rebinds the Player, but
// the surrounding UI persists. Controls disable when the example has no trace.
// ===========================================================================
import "./styles.css";
import { renderGraph } from "./renderer";
import { EXAMPLES, exampleById, type Example } from "./examples";
import type { Player } from "./animate";

const graphEl = document.getElementById("graph") as HTMLElement;
const detailEl = document.getElementById("detail") as HTMLElement;
const cycleLabel = document.getElementById("cycle-label") as HTMLElement;
const selectEl = document.getElementById("example-select") as HTMLSelectElement;
const controlBtns = ["btn-reset", "btn-back", "btn-play", "btn-step"].map(
    (id) => document.getElementById(id) as HTMLButtonElement,
);

let player: Player | null = null;

function showDetail(kind: string, id: string): void {
    detailEl.textContent = id ? `${kind}: ${id}` : "Nothing selected. Click a module or signal.";
}

function setControlsEnabled(enabled: boolean): void {
    for (const b of controlBtns) b.disabled = !enabled;
}

/** Populate the selector once from the registry. */
function buildSelector(current: string): void {
    selectEl.innerHTML = "";
    for (const ex of EXAMPLES) {
        const opt = document.createElement("option");
        opt.value = ex.id;
        opt.textContent = ex.title;
        if (ex.id === current) opt.selected = true;
        selectEl.appendChild(opt);
    }
    selectEl.onchange = () => selectExample(selectEl.value);
}

/** Change the URL (so the view is deep-linkable) and re-render. */
function selectExample(id: string): void {
    const url = new URL(window.location.href);
    url.searchParams.set("example", id);
    window.history.replaceState(null, "", url);
    void renderExample(exampleById(id));
}

async function renderExample(ex: Example): Promise<void> {
    document.title = `Clockwork Viz — ${ex.title}`;
    showDetail("", "");

    const result = await renderGraph(
        graphEl,
        ex.graph,
        ex.trace,
        {
        onNodeClick: (id) => showDetail("Module", id),
        onEdgeClick: (sig) => showDetail("Signal", sig),
        onCycleChange: (cycle, total) => {
            cycleLabel.textContent = `Cycle ${cycle} / ${total - 1}`;
        },
        },
        // Per-example layout pipeline (e.g. bitonic G3.2: ELK → align Y → MSAGL).
        { layout: ex.layout },
    );

    player = result.player;
    if (player) {
        setControlsEnabled(true);
        cycleLabel.textContent = `Cycle 0 / ${player.total - 1}`;
    } else {
        setControlsEnabled(false);
        cycleLabel.textContent = "— (no trace)";
    }
}

function wireControls(): void {
    document.getElementById("btn-play")?.addEventListener("click", () => player?.toggle());
    document.getElementById("btn-step")?.addEventListener("click", () => player?.stepForward());
    document.getElementById("btn-back")?.addEventListener("click", () => player?.stepBack());
    document.getElementById("btn-reset")?.addEventListener("click", () => player?.seek(0));
}

function main(): void {
    const initialId = new URL(window.location.href).searchParams.get("example");
    const ex = exampleById(initialId);
    buildSelector(ex.id);
    wireControls();
    void renderExample(ex);
}

main();
