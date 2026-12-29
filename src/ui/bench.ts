// ?bench=1: the first 30 seconds of a race with eight cars, then the results stand on the
// screen, ready to copy.

import { CAMERA_LABEL, type CameraName } from '../render/cameras.ts';

const PLAN: { camera: CameraName; seconds: number }[] = [
  { camera: 'chase', seconds: 10 }, { camera: 'track', seconds: 10 }, { camera: 'hood', seconds: 5 }, { camera: 'cockpit', seconds: 5 },
];
/** The cars get up to speed; reported on its own line. */
const LEAD = 3;

interface Sample { ms: number; cpu: number; draws: number; triangles: number; camera: CameraName; at: number }

export interface BenchInfo { quality: string; resolution: string; gpu: string; programs: () => number; scale: () => number | null }

export class Bench {
  camera: CameraName = PLAN[0]!.camera;
  done = false;
  /** How long the start was held back, and whether that helped. */
  waited: { waited: number; smooth: boolean } | null = null;
  private time = -LEAD;
  private readonly lead: number[] = [];
  private readonly samples: Sample[] = [];
  private readonly gpu: number[] = [];
  private readonly programsBefore: number;
  private scaleSum = 0;
  private readonly info: BenchInfo;
  private readonly box: HTMLElement;
  private readonly label = document.createElement('div');

  constructor(parent: HTMLElement, info: BenchInfo) {
    this.info = info;
    this.box = parent;
    this.programsBefore = info.programs();
    this.label.className = 'note on';
    parent.append(this.label);
  }

  /** Call once per frame, after drawing. */
  frame(ms: number, cpu: number, gpu: number[], draws: number, triangles: number): void {
    if (this.done) return;
    this.time += ms / 1000;
    if (this.time < 0) { this.lead.push(ms); this.label.textContent = 'Performance test: eight cars, 30 seconds'; return; }
    this.samples.push({ ms, cpu, draws, triangles, camera: this.camera, at: this.time });
    this.gpu.push(...gpu);
    this.scaleSum += this.info.scale() ?? 1;
    let until = 0;
    const part = PLAN.find((p) => (until += p.seconds) > this.time);
    if (!part) { this.finish(); return; }
    this.camera = part.camera;
    const left = Math.ceil(PLAN.reduce((a, p) => a + p.seconds, 0) - this.time);
    const text = `Performance test: ${left} s left`;
    if (this.label.textContent !== text) this.label.textContent = text;
  }

  /** The browser stops drawing hidden tabs, the numbers would mean nothing. */
  hidden(): void {
    if (this.done) return;
    this.done = true;
    this.label.remove();
    this.panel('The tab was hidden, so there is no result. Keep it in front for 33 seconds.', false);
  }

  private finish(): void {
    this.done = true;
    this.label.remove();
    this.panel(this.report(), true);
  }

  report(): string {
    const mean = (l: number[]): number => l.reduce((a, b) => a + b, 0) / Math.max(1, l.length);
    const top = (l: number[], share: number): number => [...l].sort((a, b) => b - a)[Math.max(0, Math.ceil(l.length * share) - 1)] ?? 0;
    const s = this.samples;
    const ms = s.map((x) => x.ms);
    const worst = s.reduce((a, b) => (b.ms > a.ms ? b : a));
    const m = (v: number): string => `${(v / 1e6).toFixed(2)} M`;
    const scale = this.info.scale();
    return [
      'DIRTLINE performance test',
      `average     ${(1000 / mean(ms)).toFixed(1)} fps over ${(mean(ms) * ms.length / 1000).toFixed(0)} s, 8 cars`,
      `1% low      ${(1000 / top(ms, 0.01)).toFixed(0)} fps`,
      `slowest     ${worst.ms.toFixed(1)} ms (${CAMERA_LABEL[worst.camera]}, second ${worst.at.toFixed(0)})`,
      `hitches     ${ms.filter((v) => v > 25).length} frames over 25 ms, ${ms.filter((v) => v > 50).length} over 50 ms`,
      `start       ${this.waited ? `waited ${(this.waited.waited / 1000).toFixed(1)} s, ${this.waited.smooth ? 'then smooth' : 'still not smooth'}` : 'not held'}`,
      `lead-in     slowest ${Math.max(0, ...this.lead).toFixed(1)} ms`,
      `cameras     ${PLAN.map((p) => `${CAMERA_LABEL[p.camera]} ${(1000 / mean(s.filter((x) => x.camera === p.camera).map((x) => x.ms))).toFixed(1)}`).join(', ')} fps`,
      `cpu         ${mean(s.map((x) => x.cpu)).toFixed(1)} ms average, ${top(s.map((x) => x.cpu), 0.01).toFixed(1)} ms 1% high`,
      `gpu         ${this.gpu.length > 20 ? `${mean(this.gpu).toFixed(1)} ms average, ${top(this.gpu, 0.01).toFixed(1)} ms 1% high` : 'not reported by this browser'}`,
      `draw calls  ${mean(s.map((x) => x.draws)).toFixed(0)} average, ${Math.max(...s.map((x) => x.draws))} most`,
      `triangles   ${m(mean(s.map((x) => x.triangles)))} average, ${m(Math.max(...s.map((x) => x.triangles)))} most`,
      `quality     ${this.info.quality}${scale === null ? '' : `, resolution ${(100 * this.scaleSum / s.length).toFixed(0)} % on average, ${(100 * scale).toFixed(0)} % at the end`}`,
      `resolution  ${this.info.resolution}`,
      `shaders     ${this.info.programs() - this.programsBefore} compiled during the test`,
      `graphics    ${this.info.gpu}`,
      `browser     ${/(Edg|OPR|Firefox|Chrome|Version)\/[\d.]+/.exec(navigator.userAgent)?.[0] ?? 'unknown'}`,
    ].join('\n');
  }

  private panel(text: string, copy: boolean): void {
    const panel = document.createElement('div');
    panel.className = 'sheet result';
    const pre = document.createElement('pre');
    pre.textContent = text;
    pre.tabIndex = 0;
    const row = document.createElement('div');
    const button = (label: string, run: (b: HTMLButtonElement) => void): HTMLButtonElement => {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = () => run(b);
      row.append(b);
      return b;
    };
    const select = (): void => { const r = document.createRange(); r.selectNodeContents(pre); const g = getSelection(); g?.removeAllRanges(); g?.addRange(r); };
    const go = (change: (p: URLSearchParams) => void): void => { const u = new URL(location.href); change(u.searchParams); location.href = u.href; };
    let first: HTMLButtonElement | null = null;
    if (copy) {
      first = button('Copy results', (b) => {
        const failed = (): void => { select(); b.textContent = 'Selected, press Ctrl+C'; };
        if (!navigator.clipboard) failed();
        else navigator.clipboard.writeText(text).then(() => { b.textContent = 'Copied'; }, failed);
      });
    }
    const again = button('Run again', () => location.reload());
    button('Play', () => go((p) => { p.delete('bench'); p.delete('q'); }));
    const title = document.createElement('h1');
    title.textContent = 'Test finished';
    panel.append(title, pre, row);
    this.box.append(panel);
    (first ?? again).focus();
  }
}
