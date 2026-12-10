import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

  it('leaves the R3D spike page and its three.js chunk out of the production build', async () => {
    const out = await emit(false);
    expect(existsSync(join(out, 'view3d-spike.html'))).toBe(false);
    expect(bundleText(out)).not.toContain('THREE.WebGLRenderer');
  });

  it('copies _headers next to the build', async () => {
    const out = await emit(false);
    expect(readFileSync(join(out, '_headers'), 'utf8')).toContain('Content-Security-Policy');
  });
});
