import { PU_PER_CM } from '@formicarium/protocol';

/** How long a settled preview takes to fade into the real field (ms). */
export const PREVIEW_FADE_MS = 700;
/** Unacknowledged previews are dropped after this long (a rejected intent never settles). */
export const PREVIEW_UNACKED_MS = 10_000;
/** Opacity of a fresh preview. */
export const PREVIEW_ALPHA = 0.6;
/** Most previews kept at once; the oldest go first. */
export const PREVIEW_MAX = 64;

export interface Preview {
  readonly id: number;
  /** Polyline in cm: x0, y0, x1, y1, ... */
  readonly pointsCm: Float32Array;
  readonly radiusCm: number;
  readonly color: number;
  readonly type: number;
  readonly bornMs: number;
  /** Tick the worker stamped the intent with, once acknowledged. */
  ackTick: number | null;
  /** When the real field caught up and the fade began. */
  settledMs: number | null;
}

/**
 * Client-side stroke previews. A brush intent is stamped for the next tick and only changes the
 * field when that tick runs, so while the sim is paused (or between field updates) the stroke
 * would be invisible. The preview shows it at once, keeps showing it until a field update
 * from after the stamped tick arrived (the real overlay then carries the stroke), and fades out
 * from there. It never feeds back into the sim.
 */
export class StrokePreviews {
  private items: Preview[] = [];
  private nextId = 1;

  constructor(private readonly reducedMotion: () => boolean = () => false) {}

  get list(): readonly Preview[] {
    return this.items;
  }

  add(pointsPu: Int32Array, radiusCm: number, color: number, type: number, nowMs: number): number {
    const pts = new Float32Array(pointsPu.length);
    for (let i = 0; i < pointsPu.length; i++) pts[i] = (pointsPu[i] as number) / PU_PER_CM;
    const id = this.nextId++;
    this.items.push({
      id,
      pointsCm: pts,
      radiusCm,
      color,
      type,
      bornMs: nowMs,
      ackTick: null,
      settledMs: null,
    });
    if (this.items.length > PREVIEW_MAX) this.items.splice(0, this.items.length - PREVIEW_MAX);
    return id;
  }

  /** The worker acknowledged the oldest unacknowledged brush intent (acks arrive in order). */
  ack(tick: number): void {
    const p = this.items.find((x) => x.ackTick === null);
    if (p) p.ackTick = tick;
  }

  /** The worker refused the oldest unacknowledged brush intent: drop its preview. */
  reject(): void {
    const i = this.items.findIndex((x) => x.ackTick === null);
    if (i >= 0) this.items.splice(i, 1);
  }

  /** A field update posted at sim tick `tick` arrived: previews stamped before it are real now. */
  fieldsArrived(tick: number, nowMs: number): void {
    for (const p of this.items) {
      if (p.settledMs === null && p.ackTick !== null && p.ackTick < tick) p.settledMs = nowMs;
    }
  }

  /** Opacity of `p` at `nowMs`; 0 when it has faded out. */
  alpha(p: Preview, nowMs: number): number {
    if (p.settledMs === null)
      return nowMs - p.bornMs > PREVIEW_UNACKED_MS && p.ackTick === null ? 0 : PREVIEW_ALPHA;
    if (this.reducedMotion()) return 0;
    const f = (nowMs - p.settledMs) / PREVIEW_FADE_MS;
    return f >= 1 ? 0 : PREVIEW_ALPHA * (1 - f);
  }

  /** Drop faded previews; true if the list changed. */
  prune(nowMs: number): boolean {
    const before = this.items.length;
    this.items = this.items.filter((p) => this.alpha(p, nowMs) > 0);
    return this.items.length !== before;
  }

  clear(): void {
    this.items = [];
  }
}
