import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { build } from 'vite';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { STUB_BACKEND_MARKER } from './worker/stub-backend.ts';

vi.setConfig({ testTimeout: 120_000 });

// Builds the app twice into temp folders and looks inside the emitted files: the production
// build must not contain the stub backend (it is test tooling), the e2e build must.
const root = new URL('..', import.meta.url).pathname;
const dirs: string[] = [];

async function emit(e2eStub: boolean): Promise<string> {
  const outDir = mkdtempSync(join(tmpdir(), 'fm-bundle-'));
  dirs.push(outDir);
  const before = process.env['VITE_FM_E2E_STUB'];
  const nodeEnv = process.env['NODE_ENV'];
  process.env['NODE_ENV'] = 'production'; // vitest runs with 'test'; a build must see production
  if (e2eStub) process.env['VITE_FM_E2E_STUB'] = '1';
  else delete process.env['VITE_FM_E2E_STUB'];
  try {
    await build({
      root,
      mode: 'production',
      logLevel: 'silent',
      build: { outDir, emptyOutDir: true, reportCompressedSize: false },
    });
  } finally {
    process.env['NODE_ENV'] = nodeEnv as string;
    if (before === undefined) delete process.env['VITE_FM_E2E_STUB'];
    else process.env['VITE_FM_E2E_STUB'] = before;
  }
  return outDir;
}

function bundleText(outDir: string): string {
  const assets = join(outDir, 'assets');
  return readdirSync(assets)
    .filter((f) => f.endsWith('.js'))
    .map((f) => readFileSync(join(assets, f), 'utf8'))
    .join('\n');
}

afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

describe('stub backend in the bundle', () => {
  it('is absent from the production build and present in the e2e build', async () => {
    const prod = bundleText(await emit(false));
    expect(prod).not.toContain(STUB_BACKEND_MARKER);
    const e2e = bundleText(await emit(true));
    expect(e2e).toContain(STUB_BACKEND_MARKER);
  });

  it('keeps the spike page out of the production build and three.js in a lazy chunk (ADR-012 4.1)', async () => {
    const out = await emit(false);
    expect(existsSync(join(out, 'view3d-spike.html'))).toBe(false);
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    const entryFile = /<script[^>]*src="\/assets\/([^"]+\.js)"/.exec(html)?.[1];
    expect(entryFile).toBeDefined();
    const files = readdirSync(join(out, 'assets')).filter((f) => f.endsWith('.js'));
    const text = (f: string): string => readFileSync(join(out, 'assets', f), 'utf8');
    const holders = files.filter((f) => text(f).includes('THREE.WebGLRenderer'));
    // the 3D chunk exists, is not the entry and is not preloaded by it
    expect(holders.length).toBeGreaterThan(0);
    expect(holders).not.toContain(entryFile);
    expect(html).not.toContain(holders[0] as string);
    // no eval or new Function in it (CSP, ADR-012 6.1)
    for (const f of holders) expect(text(f)).not.toMatch(/\bnew Function\(|\beval\(/);
    // and it stays inside the budget of the spike gate: 250 KB gzip
    const chunkGz = holders.reduce((n, f) => n + gzipSync(text(f), { level: 9 }).length, 0);
    expect(chunkGz).toBeLessThan(250 * 1024);
  });

  it('copies _headers next to the build', async () => {
    const out = await emit(false);
    expect(readFileSync(join(out, '_headers'), 'utf8')).toContain('Content-Security-Policy');
  });
});
