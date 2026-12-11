import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { main } from './cli.ts';
import { formatTerrain, terrainReport } from './terrain.ts';

describe('fm terrain (ADR-012 9)', () => {
  it('reports the digest, the soil variant and a storm ledger that closes exactly, per biome', () => {
    for (const sc of ['env-garden', 'env-forest', 'env-steppe', 'env-urban']) {
      const r = terrainReport(sc, 7);
      expect(r.digest).toMatch(/^[0-9a-f]{16}$/);
      expect(r.storm.ledgerExact).toBe(true);
      expect(r.storm.rainedHq).toBeGreaterThan(0);
      expect(r.features.length).toBeGreaterThan(2);
      expect(formatTerrain(r).join('\n')).toContain(sc);
    }
  });
  it('is deterministic and prints the same numbers twice', () => {
    expect(terrainReport('env-garden', 3)).toEqual({
      ...terrainReport('env-garden', 3),
      generateMs: expect.any(Number),
    });
  });
  it('the CLI prints the report and writes the height and feature PGM dumps', () => {
    const dir = mkdtempSync(join(tmpdir(), 'fm-terrain-'));
    try {
      const out: string[] = [];
      const code = main(['terrain', 'env-urban', '--seed', '2', '--pgm', join(dir, 'u')], {
        out: (s) => void out.push(s),
        err: () => undefined,
      });
      expect(code).toBe(0);
      expect(out.join('')).toContain('digest');
      expect(readFileSync(join(dir, 'u.height.pgm')).subarray(0, 2).toString()).toBe('P5');
      expect(readFileSync(join(dir, 'u.feature.pgm')).subarray(0, 2).toString()).toBe('P5');
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});
