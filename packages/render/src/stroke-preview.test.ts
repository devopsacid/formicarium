import { PU_PER_CM } from '@formicarium/protocol';
import { describe, expect, it } from 'vitest';
import {
  PREVIEW_ALPHA,
  PREVIEW_FADE_MS,
  PREVIEW_UNACKED_MS,
  StrokePreviews,
} from './stroke-preview.ts';

const pts = Int32Array.of(10 * PU_PER_CM, 20 * PU_PER_CM, 30 * PU_PER_CM, 20 * PU_PER_CM);

describe('StrokePreviews', () => {
  it('shows a stroke at once and converts pu to cm', () => {
    const s = new StrokePreviews();
    s.add(pts, 8, 0xf0e442, 0, 100);
    const p = s.list[0]!;
    expect([...p.pointsCm]).toEqual([10, 20, 30, 20]);
    expect(s.alpha(p, 100)).toBe(PREVIEW_ALPHA);
  });

  it('keeps the preview while paused: no field update, no fade, however long', () => {
    const s = new StrokePreviews();
    s.add(pts, 8, 1, 0, 0);
    s.ack(500); // stamped for tick 500; the sim is paused at 500
    s.fieldsArrived(500, 1000); // a field message at the same tick does not include the stroke
    expect(s.alpha(s.list[0]!, 60_000)).toBe(PREVIEW_ALPHA);
    expect(s.prune(60_000)).toBe(false);
  });

  it('fades out once a field update from after the stamped tick arrived', () => {
    const s = new StrokePreviews();
    s.add(pts, 8, 1, 0, 0);
    s.ack(500);
    s.fieldsArrived(501, 1000);
    const p = s.list[0]!;
    expect(s.alpha(p, 1000)).toBe(PREVIEW_ALPHA);
    expect(s.alpha(p, 1000 + PREVIEW_FADE_MS / 2)).toBeCloseTo(PREVIEW_ALPHA / 2, 5);
    expect(s.alpha(p, 1000 + PREVIEW_FADE_MS)).toBe(0);
    expect(s.prune(1000 + PREVIEW_FADE_MS)).toBe(true);
    expect(s.list).toHaveLength(0);
  });

  it('matches acknowledgements to strokes in order', () => {
    const s = new StrokePreviews();
    s.add(pts, 8, 1, 0, 0);
    s.add(pts, 8, 1, 0, 1);
    s.ack(10);
    s.ack(12);
    expect(s.list.map((p) => p.ackTick)).toEqual([10, 12]);
    s.fieldsArrived(11, 5);
    expect(s.list.map((p) => p.settledMs)).toEqual([5, null]);
  });

  it('drops the preview of a rejected intent, and unacknowledged ones after a timeout', () => {
    const s = new StrokePreviews();
    s.add(pts, 8, 1, 0, 0);
    s.reject();
    expect(s.list).toHaveLength(0);
    s.add(pts, 8, 1, 0, 0);
    expect(s.alpha(s.list[0]!, PREVIEW_UNACKED_MS + 1)).toBe(0);
  });

  it('skips the fade when the user prefers reduced motion', () => {
    const s = new StrokePreviews(() => true);
    s.add(pts, 8, 1, 0, 0);
    s.ack(1);
    s.fieldsArrived(2, 10);
    expect(s.alpha(s.list[0]!, 10)).toBe(0);
  });

  it('keeps at most 64 previews', () => {
    const s = new StrokePreviews();
    for (let i = 0; i < 100; i++) s.add(pts, 8, 1, 0, i);
    expect(s.list).toHaveLength(64);
    expect(s.list[0]!.bornMs).toBe(36);
  });
});
