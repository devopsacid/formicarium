/** Log kind 6 `nestSite` (ADR-006 section 8, ADR-009 6.3): the sim's writer and reader, and the bounds. */
import { describe, expect, it } from 'vitest';
import { LogKind } from '@formicarium/protocol';
import type { Intent } from '@formicarium/protocol';
import { InputLogWriter, readInputLog } from './input-log.ts';
import { GENERIC_BOUNDS, validateIntent } from './validate-intent.ts';

const header = { seed: 1, dataHash: 2, capacity: 64, antCount: 0, scenario: 'm2-founding' };
const site = (over: Partial<Extract<Intent, { kind: 'nestSite' }>> = {}): Intent => ({
  kind: 'nestSite',
  colony: 0,
  x: 128 * 256,
  y: -5,
  tick: 7,
  seq: 1,
  ...over,
});

describe('nestSite log records', () => {
  it('round-trips through the writer and the reader as kind 6 with a 12 byte payload', () => {
    const w = new InputLogWriter(header);
    const before = w.byteLength;
    w.appendIntent(site());
    w.appendIntent(site({ x: 4_000_000, y: 3_000_000, seq: 2, tick: 9 }));
    expect(w.byteLength - before).toBe(2 * (12 + 12));
    const bytes = w.finishWithEnd(9, 1, 2);
    expect(bytes[before + 8]).toBe(LogKind.NestSite);
    const got = readInputLog(bytes).records.filter((r) => r.kind === 'nestSite');
    expect(got).toHaveLength(2);
    expect(got[0]).toMatchObject({ colony: 0, x: 128 * 256, y: -5, tick: 7, seq: 1 });
    expect(got[1]).toMatchObject({ x: 4_000_000, y: 3_000_000, tick: 9, seq: 2 });
  });

  it('validates colony and world bounds', () => {
    const bounds = { widthPu: 600 * 256, heightPu: 600 * 256, colonyCount: 1 };
    expect(validateIntent(site({ y: 300 * 256 }), bounds)).toBeNull();
    expect(validateIntent(site({ x: 601 * 256, y: 5 }), bounds)).not.toBeNull();
    expect(validateIntent(site({ x: -1, y: 5 }), bounds)).not.toBeNull();
    expect(validateIntent(site({ y: 600 * 256 + 1 }), bounds)).not.toBeNull();
    expect(validateIntent(site({ colony: 1, y: 5 }), bounds)).not.toBeNull();
    expect(validateIntent(site({ x: 1.5, y: 5 }), bounds)).not.toBeNull();
    expect(validateIntent(site({ y: 5 }), GENERIC_BOUNDS)).toBeNull();
  });
});
