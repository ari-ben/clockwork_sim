import { describe, it, expect, beforeAll } from "vitest";
import { renderGraph } from "../src/renderer";
import { buildElkGraph, expandEdges } from "../src/elk-graph";
import { pipelineGraph, pipelineTrace } from "../src/fixtures/pipeline";

// getTotalLength / getPointAtLength don't exist in jsdom's SVG; stub them so
// the Player can index edge paths without throwing.
beforeAll(() => {
    const proto = (globalThis as any).SVGElement?.prototype;
    if (proto) {
        if (!proto.getTotalLength) proto.getTotalLength = () => 100;
        if (!proto.getPointAtLength) proto.getPointAtLength = () => ({ x: 0, y: 0 });
    }
});

describe("buildElkGraph", () => {
    it("expands fan-out into one edge per reader", () => {
        const draw = expandEdges(pipelineGraph.edges);
        // regval fans out to 2 readers; 4 other signals have 1 reader each → 6
        expect(draw.length).toBe(6);
        const regval = draw.filter((d) => d.signal_name === "regval");
        expect(regval.length).toBe(2);
        expect(regval.map((d) => d.reader_id).sort()).toEqual(["core.decode", "core.execute"]);
    });

    it("nests compound children and declares ports", () => {
        const { graph } = buildElkGraph(pipelineGraph);
        const core = graph.children.find((n) => n.id === "core");
        expect(core?.children?.length).toBe(3);
        const decode = core?.children?.find((n) => n.id === "core.decode");
        // decode reads instr+regval (2 in ports), writes uop (1 out port)
        expect(decode?.ports?.length).toBe(3);
    });
});

describe("renderGraph (jsdom)", () => {
    it("renders nodes, edges, ports and compound containers", async () => {
        const el = document.createElement("div");
        document.body.appendChild(el);

        const { layout, player } = await renderGraph(el, pipelineGraph, pipelineTrace, {});

        const svg = el.querySelector("svg.cw-graph");
        expect(svg).toBeTruthy();

        // 4 leaf nodes (fetch/decode/execute/regfile) + 1 compound (core)
        const leaves = el.querySelectorAll(".cw-node--leaf");
        const compounds = el.querySelectorAll(".cw-node--compound");
        expect(leaves.length).toBe(4);
        expect(compounds.length).toBe(1);

        // 6 drawn edges (fan-out expanded)
        const edges = el.querySelectorAll("path.cw-edge");
        expect(edges.length).toBe(6);

        // 1 wired edge (regval latency 0) — but fan-out makes 2 wired paths
        const wired = el.querySelectorAll("path.cw-edge--wired");
        expect(wired.length).toBe(2);

        // ports rendered (total signals across nodes)
        const ports = el.querySelectorAll(".cw-port");
        expect(ports.length).toBeGreaterThan(0);

        // ELK actually produced a layout with positive dimensions
        expect(layout.width).toBeGreaterThan(0);
        expect(layout.height).toBeGreaterThan(0);

        // Player bound to the 8-cycle trace
        expect(player?.total).toBe(8);
    });

    it("player steps and clamps at bounds", async () => {
        const el = document.createElement("div");
        const { player } = await renderGraph(el, pipelineGraph, pipelineTrace, {});
        expect(player).toBeTruthy();
        expect(player!.cycle).toBe(0);
        player!.stepBack(); // clamp at 0
        expect(player!.cycle).toBe(0);
        player!.stepForward();
        expect(player!.cycle).toBe(1);
        player!.seek(999); // clamp at last
        expect(player!.cycle).toBe(7);
    });
});
