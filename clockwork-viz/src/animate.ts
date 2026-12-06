import * as d3 from "d3";
import type { TraceSource } from "./types";
import type { PositionedGraph } from "./geometry";

/**
 * Playback engine. Owns the cycle cursor and play/pause/step controls (I2),
 * and animates per-cycle signal values as tokens flowing along edges (D1).
 *
 * Trace access goes through TraceSource — the seam where a later bridge can
 * swap in pull-model (request a slice) or push-model (streamed) transport
 * without touching this code.
 *
 * Geometry is accepted for future use (e.g. token spawning at port positions);
 * path indexing currently reads the already-rendered DOM.
 */

interface EdgePathInfo {
    signal: string;
    latency: number;
    pathEl: SVGPathElement;
    length: number;
}

export class Player {
    private cursor = 0;
    private timer: number | null = null;
    private stepMs = 1200;
    private edgePaths: EdgePathInfo[] = [];

    constructor(
        private svg: d3.Selection<SVGSVGElement, unknown, null, undefined>,
        private container: d3.Selection<SVGGElement, unknown, null, undefined>,
        _geometry: PositionedGraph,
        private trace: TraceSource,
        private onCycleChange?: (cycle: number, total: number) => void,
    ) {
        this.indexEdgePaths();
    }

    /** Map each rendered edge path to its signal + latency, for token motion. */
    private indexEdgePaths(): void {
        const self = this;
        this.container.selectAll<SVGPathElement, unknown>("path.cw-edge").each(function () {
            const el = this as SVGPathElement;
            const signal = el.getAttribute("data-signal") ?? "";
            const latency = el.classList.contains("cw-edge--wired") ? 0 : 1;
            self.edgePaths.push({ signal, latency, pathEl: el, length: el.getTotalLength() });
        });
    }

    get cycle(): number {
        return this.cursor;
    }
    get total(): number {
        return this.trace.length();
    }

    play(): void {
        if (this.timer !== null) return;
        const tick = (): void => {
            if (this.cursor >= this.trace.length() - 1) {
                this.pause();
                return;
            }
            this.stepForward();
            this.timer = window.setTimeout(tick, this.stepMs);
        };
        this.timer = window.setTimeout(tick, this.stepMs);
    }

    pause(): void {
        if (this.timer !== null) {
            window.clearTimeout(this.timer);
            this.timer = null;
        }
    }

    toggle(): void {
        this.timer !== null ? this.pause() : this.play();
    }

    stepForward(): void {
        if (this.cursor < this.trace.length() - 1) {
            this.cursor++;
            this.showCycle(this.cursor);
        }
    }

    stepBack(): void {
        if (this.cursor > 0) {
            this.cursor--;
            this.showCycle(this.cursor);
        }
    }

    seek(cycle: number): void {
        this.cursor = Math.max(0, Math.min(cycle, this.trace.length() - 1));
        this.showCycle(this.cursor);
    }

    setSpeed(ms: number): void {
        this.stepMs = ms;
    }

    /** Render one cycle: spawn a flowing token per active signal. */
    private showCycle(cycle: number): void {
        const frame = this.trace.frame(cycle);
        this.onCycleChange?.(cycle, this.trace.length());
        if (!frame) return;

        for (const ep of this.edgePaths) {
            if (!(ep.signal in frame.values)) continue;
            const val = frame.values[ep.signal];
            if (val === null || val === undefined) continue;
            this.flowToken(ep, val);
        }
    }

    /**
     * Animate a value token moving writer→reader along the edge path.
     * For wired (latency 0) signals motion is near-instant; for registered
     * signals the token traverses over the step duration (D1).
     */
    private flowToken(ep: EdgePathInfo, val: number | string | boolean): void {
        const pathEl = ep.pathEl;
        const len = ep.length;

        const token = this.container
            .append("g")
            .attr("class", "cw-token")
            .attr("data-signal", ep.signal);

        token.append("rect").attr("x", -16).attr("y", -10).attr("width", 32).attr("height", 20).attr("rx", 4);
        token.append("text").attr("text-anchor", "middle").attr("y", 4).text(String(val));

        const dur = ep.latency === 0 ? 350 : Math.min(this.stepMs * 0.8, 1000);

        token
            .transition()
            .duration(dur)
            .ease(d3.easeCubicInOut)
            .attrTween("transform", () => (t: number) => {
                const pt = pathEl.getPointAtLength(t * len);
                return `translate(${pt.x}, ${pt.y})`;
            })
            .transition()
            .duration(250)
            .style("opacity", 0)
            .remove();
    }
}
