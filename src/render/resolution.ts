// Time measurement on the graphics card, and the quality level "auto" that
// changes the resolution until the picture arrives in time.

import type { WebGLRenderer } from 'three';

/** Milliseconds the graphics card needs per frame, if the browser tells. */
export class GpuClock {
  /** Newest result, null while there is none. */
  last: number | null = null;
  private readonly gl: WebGL2RenderingContext;
  private readonly ext: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private readonly open: WebGLQuery[] = [];
  private readonly free: WebGLQuery[] = [];
  private running = false;

  constructor(renderer: WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.ext = this.gl.getExtension('EXT_disjoint_timer_query_webgl2') as typeof this.ext;
  }

  get available(): boolean {
    return this.ext !== null;
  }

  begin(): void {
    if (!this.ext || this.open.length > 6) return;
    const q = this.free.pop() ?? this.gl.createQuery();
    if (!q) return;
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, q);
    this.open.push(q);
    this.running = true;
  }

  /** Closes the frame and returns the results that have arrived meanwhile. */
  end(out: number[]): void {
    const { gl, ext } = this;
    if (!ext) return;
    if (this.running) { gl.endQuery(ext.TIME_ELAPSED_EXT); this.running = false; }
    const broken = gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean;
    while (this.open.length > 0 && gl.getQueryParameter(this.open[0]!, gl.QUERY_RESULT_AVAILABLE)) {
      const q = this.open.shift()!;
      const ms = (gl.getQueryParameter(q, gl.QUERY_RESULT) as number) / 1e6;
      this.free.push(q);
      if (!broken && ms > 0) { this.last = ms; out.push(ms); }
    }
  }
}

const MIN = 0.55;
const STEP = 0.05;
/** One frame at 60 fps, and the share of it the graphics card may use. */
const FRAME = 1000 / 60;
const GOAL = FRAME * 0.78;
const IDLE = FRAME * 0.62;

const middle = (list: number[]): number => [...list].sort((a, b) => a - b)[list.length >> 1]!;

/**
 * Picks the share of the full resolution. Every change makes the graphics
 * memory new, so it changes rarely and in one jump instead of many small ones.
 */
export class AutoResolution {
  scale: number;
  private readonly frames: number[] = [];
  private readonly gpu: number[] = [];
  private readonly changed: (scale: number) => void;
  private span = 0;
  private rest = 0;
  private calm = 0;
  private patience = 6000;

  constructor(start: number, changed: (scale: number) => void) {
    this.scale = Math.min(1, Math.max(MIN, start));
    this.changed = changed;
  }

  /** `gpu` holds the measurements that arrived in this frame. */
  frame(ms: number, gpu: number[], measured: boolean): void {
    if (this.rest > 0) { this.rest -= ms; return; }
    this.frames.push(ms);
    this.gpu.push(...gpu);
    this.span += ms;
    // 40 frames, or fewer when the picture is really slow.
    const few = this.frames.length < 40;
    if (few && (this.span < 1500 || this.frames.length < 4)) return;
    if (measured && this.gpu.length < this.frames.length / 2) { if (this.frames.length > 400) this.frames.length = this.gpu.length = this.span = 0; return; }
    const time = middle(this.frames);
    const cost = measured ? middle(this.gpu) : null;
    const late = time > FRAME * 1.08 || (!few && this.frames.filter((f) => f > FRAME * 1.6).length > this.frames.length * 0.08);
    const took = this.span;
    this.frames.length = this.gpu.length = this.span = 0;

    if (cost !== null) {
      // Work on the card grows with the number of pixels, the square of the scale.
      // A long time alone means nothing: a card with little to do clocks down.
      // Late frames with a short time come from elsewhere, less pixels would not help.
      if (late && cost > IDLE) this.go(Math.min(this.scale - STEP, this.scale * Math.sqrt(GOAL / cost)));
      else if (!late && cost < IDLE) this.go(Math.min(this.scale + 0.15, this.scale * Math.sqrt(GOAL / cost)));
      return;
    }
    if (late) {
      // The last step up was too much: wait longer before the next try.
      if (this.calm < 0) this.patience = Math.min(60000, this.patience * 2);
      this.calm = 0;
      this.go(this.scale * Math.max(0.75, Math.sqrt(FRAME / time)) - STEP / 2);
    } else {
      this.calm = Math.max(0, this.calm) + took;
      if (this.calm > this.patience) { this.go(this.scale + STEP * 2); this.calm = -1; }
    }
  }

  private go(to: number): void {
    const next = Math.min(1, Math.max(MIN, Math.round(to / STEP) * STEP));
    if (Math.abs(next - this.scale) < STEP / 2) return;
    this.scale = next;
    this.rest = 700;
    this.changed(next);
  }
}
