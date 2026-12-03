import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Whole-colony runs take seconds, and the test files run in parallel workers.
vi.setConfig({ testTimeout: 120_000 });

const home = process.env['HOME'] ?? '.';
const root = join(home, '.tmp', 'formicarium-m0-3');
let dir = '';
beforeAll(() => {
  mkdirSync(root, { recursive: true });
  dir = mkdtempSync(join(root, 'cli-'));
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const cli = new URL('./cli.ts', import.meta.url).pathname;
const tsx = new URL('../../../node_modules/.bin/tsx', import.meta.url).pathname;
function fm(...args: string[]) {
  const r = spawnSync(tsx, [cli, ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

describe('fm CLI', () => {
  it('run writes a log that replay verifies, and a tampered copy fails', () => {
    const log = join(dir, 'a.flg');
    const run = fm(
      'run',
      '--seed',
      '9',
      '--ticks',
      '250',
      '--ants',
      '100',
      '--capacity',
      '256',
      '--log',
      log,
    );
    expect(run.code).toBe(0);
    expect(run.out).toMatch(/^tick 99 [0-9a-f]{16}$/m);
    expect(run.out).toMatch(/^end 250 [0-9a-f]{16}$/m);

    const ok = fm('replay', log);
    expect(ok.code).toBe(0);
    expect(ok.out).toMatch(/replay ok/);

    const bytes = readFileSync(log);
    bytes[bytes.length - 3] = (bytes[bytes.length - 3] ?? 0) ^ 0xff; // corrupt the end record's hash
    const bad = join(dir, 'bad.flg');
    writeFileSync(bad, bytes);
    const fail = fm('replay', bad);
    expect(fail.code).toBe(1);
    expect(fail.out).toMatch(/replay FAILED/);
  });

  it('bench --gate compares the 20,000-ant mean tick with --max-ms (default 10)', () => {
    const args = ['bench', 'bench-20k', '--ants', '20000', '--ticks', '3', '--warmup', '3'];
    expect(fm(...args, '--gate', '--max-ms', '100000').code).toBe(0);
    const over = fm(...args, '--gate', '--max-ms', '0');
    expect(over.code).toBe(1);
    expect(over.out).toMatch(/over the 0 ms/);
    expect(fm(...args, '--max-ms', '0').code).toBe(0); // no --gate: report only
    expect(fm(...args, '--gate', '--max-ms', 'x').code).toBe(2);
  });

  it('prints usage and exits 2 on bad arguments', () => {
    expect(fm().code).toBe(2);
    expect(fm('run', '--ticks', 'abc').code).toBe(2);
    expect(fm('replay').code).toBe(2);
  });

  it('budget prints the forager balance of the living scenarios and exits 0; a toy scenario exits 2', () => {
    const ok = fm('budget');
    expect(ok.code).toBe(0);
    expect(ok.out).toMatch(/scenario m1-colony \(lasius_niger\): OK/);
    expect(fm('budget', 'trail-toy').code).toBe(2);
  });

  it('data-report prints the review list', () => {
    const r = fm('data-report');
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/values by confidence: Ln 6,/);
    expect(r.out).toMatch(/values to review \(\d+\):/);
  });
});
