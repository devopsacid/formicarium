import { BRUSH_POINTS_MAX, PU_PER_CM } from '@formicarium/protocol';

/** Minimum spacing between stroke points in cm (half a field cell). */
export const STROKE_MIN_SPACING_CM = 1;

/**
 * Collects pointer samples (world cm) of one brush stroke and hands them out as quantised
 * pu batches, one per animation frame. The first batch of a stroke may hold a single point
 * (a click); later batches start with the previous batch's last point so strokes join up.
 */
export class StrokeBuffer {
  active = false;
  private pending: number[] = []; // pu pairs not yet taken
  private lastCm: { x: number; y: number } | null = null;
  private lastTaken: { x: number; y: number } | null = null;

  constructor(private readonly minSpacingCm: number = STROKE_MIN_SPACING_CM) {}

  begin(xCm: number, yCm: number): void {
    this.active = true;
    this.pending = [];
    this.lastTaken = null;
    this.lastCm = { x: xCm, y: yCm };
    this.pending.push(q(xCm), q(yCm));
  }

  add(xCm: number, yCm: number): void {
    if (!this.active || this.lastCm === null) return;
    if (Math.hypot(xCm - this.lastCm.x, yCm - this.lastCm.y) < this.minSpacingCm) return;
    this.lastCm = { x: xCm, y: yCm };
    this.pending.push(q(xCm), q(yCm));
  }

  end(): void {
    this.active = false;
  }

  /** Next batch (1..256 points) or null when nothing new is pending. */
  take(): Int32Array | null {
    if (this.pending.length === 0) return null;
    const max = BRUSH_POINTS_MAX * 2;
    const head = this.lastTaken ? [this.lastTaken.x, this.lastTaken.y] : [];
    const room = max - head.length;
    const chunk = this.pending.splice(0, Math.min(room, this.pending.length));
    this.lastTaken = { x: chunk[chunk.length - 2] as number, y: chunk[chunk.length - 1] as number };
    return Int32Array.from([...head, ...chunk]);
  }
}

function q(cm: number): number {
  return Math.round(cm * PU_PER_CM);
}
