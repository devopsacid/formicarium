/**
 * `fm save`, `fm load --continue` and `fm replay --base` (ADR-007 sections 2.4 and 9), driven
 * through `main` in-process.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { InputLogWriter, hex16, readInputLog } from '@formicarium/sim';
import { main } from './cli.ts';
import { loadSaveFile } from './load.ts';
import { buildColony } from './run.ts';

vi.setConfig({ testTimeout: 120_000 });

const root = join(process.env['HOME'] ?? '.', '.tmp', 'formicarium-m2-s');
let dir = '';
beforeAll(() => {
  mkdirSync(root, { recursive: true });
  dir = mkdtempSync(join(root, 'cli-'));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

async function fm(...args: string[]): Promise<{ code: number; out: string; err: string }> {
  let out = '';
  let err = '';
  const code = await main(args, { out: (t) => void (out += t), err: (t) => void (err += t) });
  return { code, out, err };
}

describe('fm save and fm load --continue', () => {
  it('a save of 600 ticks continued for 700 prints the checkpoints of a 1300-tick run', async () => {
    const file = join(dir, 'a.fmsave');
    const saved = await fm(
      'save',
      '--scenario',
      'm2-nest',
      '--seed',
      '4',
      '--ticks',
      '600',
      '--out',
      file,
    );
    expect(saved.code).toBe(0);
    expect(saved.out).toMatch(/^saved m2-nest seed 4 tick 600 hash [0-9a-f]{16}/m);

    const cont = await fm('load', file, '--continue', '700');
    expect(cont.code).toBe(0);
    const direct = await fm('run', '--scenario', 'm2-nest', '--seed', '4', '--ticks', '1300');
    const after = (text: string): string[] =>
      text.split('\n').filter((l) => /^tick (\d+) /.test(l) && Number(l.split(' ')[1]) >= 600);
    expect(after(cont.out)).toEqual(after(direct.out));
    expect(cont.out.split('\n').find((l) => l.startsWith('end '))).toBe(
      direct.out.split('\n').find((l) => l.startsWith('end ')),
    );
  });

  it('refuses a damaged file with exit code 2 and a reason', async () => {
    const file = join(dir, 'b.fmsave');
    await fm(
      'save',
      '--scenario',
      'trail-toy',
      '--seed',
      '2',
      '--ticks',
      '150',
      '--ants',
      '60',
      '--capacity',
      '256',
      '--out',
      file,
    );
    const bytes = readFileSync(file);
    const bad = join(dir, 'bad.fmsave');
    const tampered = bytes.slice();
    tampered[tampered.length - 5] = (tampered[tampered.length - 5] ?? 0) ^ 0x55;
    writeFileSync(bad, tampered);
    const r = await fm('load', bad, '--continue', '10');
    expect(r.code).toBe(2);
    expect(r.out + r.err).toMatch(/refused \((corrupt|checksum)\)/);
    const notSave = join(dir, 'x.fmsave');
    writeFileSync(notSave, new Uint8Array(100));
    expect((await fm('load', notSave)).out).toMatch(/refused \(magic\)/);
  });

  it('writes a sidecar when --continue-ticks is given, with the hash after continuing', async () => {
    const file = join(dir, 'c.fmsave');
    const r = await fm(
      'save',
      '--scenario',
      'm1-colony',
      '--seed',
      '3',
      '--ticks',
      '300',
      '--continue-ticks',
      '200',
      '--out',
      file,
    );
    expect(r.code).toBe(0);
    const side = JSON.parse(readFileSync(`${file}.json`, 'utf8')) as Record<string, unknown>;
    expect(side).toMatchObject({ scenario: 'm1-colony', seed: 3, tick: 300, continueTicks: 200 });
    const loaded = loadSaveFile(new Uint8Array(readFileSync(file)));
    loaded.colony.sim.run(200);
    const l = loaded.colony.sim.hash();
    expect(side['finalHash']).toBe(hex16(l[0] as number, l[1] as number));
  });
});

describe('fm replay --base', () => {
  it('a rebased log needs its save as the base; the log of a continued load replays from the start', async () => {
    const colony = buildColony({ seed: 4, scenario: 'trail-toy', antCount: 80, capacity: 256 });
    const log = new InputLogWriter({
      seed: 4,
      dataHash: colony.sim.world.dataHash,
      capacity: 256,
      antCount: 80,
      scenario: 'trail-toy',
    });
    colony.sim.onCheckpoint = (t, a, b) => log.appendCheckpoint(t, a, b);
    colony.sim.run(400);
    void log;
    // save through the CLI at tick 400 (rebased: the CLI records no log of its own beyond the run)
    const file = join(dir, 'd.fmsave');
    const saved = await fm(
      'save',
      '--scenario',
      'trail-toy',
      '--seed',
      '4',
      '--ticks',
      '400',
      '--ants',
      '80',
      '--capacity',
      '256',
      '--out',
      file,
      '--max-log-bytes',
      '16',
    );
    expect(saved.out).toMatch(/log rebased/);

    // continue 300 ticks and write the log: it starts at tick 400, so it needs the base
    const logFile = join(dir, 'd.flg');
    const cont = await fm('load', file, '--continue', '300', '--log', logFile);
    expect(cont.code).toBe(0);
    const parsed = readInputLog(new Uint8Array(readFileSync(logFile)));
    expect(parsed.header.startTick).toBe(400);

    const without = await fm('replay', logFile);
    expect(without.code).toBe(2);
    expect(without.out + without.err).toMatch(/startTick|saved state/);

    const based = await fm('replay', logFile, '--base', file);
    expect(based.code).toBe(0);
    expect(based.out).toMatch(/replay ok: 3 checkpoints, 700 ticks/);

    // the wrong base is refused, not silently replayed
    const other = join(dir, 'e.fmsave');
    await fm(
      'save',
      '--scenario',
      'trail-toy',
      '--seed',
      '5',
      '--ticks',
      '400',
      '--ants',
      '80',
      '--capacity',
      '256',
      '--out',
      other,
    );
    const wrong = await fm('replay', logFile, '--base', other);
    expect(wrong.code).not.toBe(0);
  });

  it('a save whose log is not rebased replays from tick 0 without a base', async () => {
    const file = join(dir, 'f.fmsave');
    await fm(
      'save',
      '--scenario',
      'trail-toy',
      '--seed',
      '6',
      '--ticks',
      '250',
      '--ants',
      '60',
      '--capacity',
      '256',
      '--out',
      file,
    );
    const logFile = join(dir, 'f.flg');
    const cont = await fm('load', file, '--continue', '150', '--log', logFile);
    expect(cont.code).toBe(0);
    expect(readInputLog(new Uint8Array(readFileSync(logFile))).header.startTick).toBe(0);
    const r = await fm('replay', logFile);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/replay ok: 4 checkpoints, 400 ticks/);
  });
});
