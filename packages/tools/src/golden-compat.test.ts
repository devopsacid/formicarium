/**
 * ADR-015 section 7: the committed golden logs are written by the current build (log 6, protocol 9,
 * snapshot layout 6, world flags 0). A log written by the build before (log 5, protocol 8,
 * snapshot layout 5) differs only in those three header words and must replay to the same hashes:
 * flag off is today's run. The sidecars give the expected final hashes.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { replayCommand } from './run.ts';

vi.setConfig({ testTimeout: 240_000 });

const dir = new URL('../fixtures/golden/', import.meta.url);
const sidecar = (name: string): { finalHash: string; ticks: number } =>
  JSON.parse(readFileSync(new URL(`${name}.flg.json`, dir), 'utf8')) as {
    finalHash: string;
    ticks: number;
  };
const asLog5 = (name: string): Uint8Array => {
  const bytes = new Uint8Array(readFileSync(new URL(`${name}.flg`, dir)));
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  v.setUint16(4, 5, true); // log version
  v.setUint16(6, 8, true); // protocol
  v.setUint16(30, 5, true); // snapshot layout
  return bytes;
};

describe('golden logs, flag off', () => {
  for (const name of ['trail-toy', 'war-duel', 'env-garden']) {
    const meta = sidecar(name);
    it(`${name}: the committed log (log 6) replays to the sidecar hash`, () => {
      const r = replayCommand(new Uint8Array(readFileSync(new URL(`${name}.flg`, dir))));
      expect(r.code).toBe(0);
      expect(r.lines.join('\n')).toContain(`final hash ${meta.finalHash}`);
    });
    it(`${name}: the same log with log 5, protocol 8, layout 5 header words replays to the same hash`, () => {
      const r = replayCommand(asLog5(name));
      expect(r.code).toBe(0);
      expect(r.lines.join('\n')).toContain(`final hash ${meta.finalHash}`);
    });
  }
});
