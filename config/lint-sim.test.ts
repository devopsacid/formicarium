import { ESLint } from 'eslint';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';

const root = new URL('..', import.meta.url).pathname;
const eslint = new ESLint({ cwd: root });
// Lint under a virtual path inside packages/sim so the sim-specific config block applies.
const SIM_PATH = `${root}packages/sim/src/__fixture__.ts`;
const PROTOCOL_PATH = `${root}packages/protocol/src/__fixture__.ts`;

function fixture(name: string): string {
  return readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
}

async function lintCode(code: string, filePath: string) {
  const [result] = await eslint.lintText(code, { filePath });
  if (!result) throw new Error('no lint result');
  return result.messages;
}

async function lint(name: string, filePath = SIM_PATH) {
  return lintCode(fixture(name), filePath);
}

/** Lines of a fixture marked `// expect: <needle>`, keyed by 1-based line number. */
function expectations(name: string): Map<number, string> {
  const map = new Map<number, string>();
  fixture(name)
    .split('\n')
    .forEach((line, i) => {
      const m = /\/\/ expect: (.+)$/.exec(line);
      if (m?.[1]) map.set(i + 1, m[1]);
    });
  return map;
}

// Linting with the type-aware sim config is slow when the machine is loaded.
vi.setConfig({ testTimeout: 60_000 });

describe('packages/sim lint rules', () => {
  it('flags exactly the marked lines of the violations fixture', async () => {
    const messages = await lint('sim-violations.ts');
    const expected = expectations('sim-violations.ts');
    expect(expected.size).toBeGreaterThan(40);
    for (const [line, needle] of expected) {
      const onLine = messages.filter((m) => m.line === line).map((m) => m.message);
      expect(
        onLine.some((text) => text.includes(needle)),
        `line ${line}: expected a message containing ${needle}, got ${JSON.stringify(onLine)}`,
      ).toBe(true);
    }
    const unexpected = messages.filter((m) => !expected.has(m.line));
    expect(unexpected.map((m) => `${m.line}: ${m.message}`)).toEqual([]);
  });

  it('accepts allowed Math functions, BigInt, sort with comparator and imports', async () => {
    expect(await lint('sim-clean.ts')).toEqual([]);
  });

  it('does not apply the sim rules outside packages/sim', async () => {
    const outside = `${root}packages/tools/src/__fixture__.ts`;
    const messages = await lint('sim-violations.ts', outside);
    expect(messages.some((m) => m.message.includes('Math allow-list'))).toBe(false);
  });

  it('applies the determinism rules to packages/protocol, which the sim imports', async () => {
    const code = [
      'export const a = Math.random();',
      'export const b = Date.now();',
      "export const c = Math['sin'](1);",
      'export const d = 2 ** 3;',
      'for (const k in {}) { void k; }',
      'export const e = [1].sort();',
    ].join('\n');
    const messages = await lintCode(code, PROTOCOL_PATH);
    const lines = new Set(messages.map((m) => m.line));
    expect([...lines].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('lets protocol name SharedArrayBuffer in message types and import only relative files', async () => {
    const ok = 'export type Sab = SharedArrayBuffer;\nexport const x = Math.floor(1.5);\n';
    expect(await lintCode(ok, PROTOCOL_PATH)).toEqual([]);
    const bad = "import { z } from 'zod';\nexport const y = z;\n";
    const messages = await lintCode(bad, PROTOCOL_PATH);
    expect(messages.some((m) => m.message.includes("'zod'"))).toBe(true);
  });

  it('leaves protocol test files free to use any Math or operator', async () => {
    const path = `${root}packages/protocol/src/__fixture__.test.ts`;
    const code = 'export const a = 2 ** 3 + Math.sin(1);\n';
    expect(await lintCode(code, path)).toEqual([]);
  });
});

describe('main-thread import boundary', () => {
  const code =
    "import { createScenarioSim } from '@formicarium/sim';\nexport const x = createScenarioSim;\n";
  const data = "import { SCENARIOS } from '@formicarium/data';\nexport const x = SCENARIOS;\n";
  const at = (p: string): string => `${root}packages/${p}`;

  it('rejects sim and data imports in render, ui and the app outside the worker path', async () => {
    for (const file of [
      'render/src/__fixture__.ts',
      'ui/src/__fixture__.tsx',
      'app/src/main.ts',
      'app/src/client/__fixture__.ts',
    ]) {
      expect((await lintCode(code, at(file))).map((m) => m.message).join(), file).toMatch(
        /main thread must not import the sim/,
      );
      expect((await lintCode(data, at(file))).length, file).toBeGreaterThan(0);
    }
  });

  it('allows them in the worker entry and worker directory', async () => {
    for (const file of ['app/src/worker.ts', 'app/src/worker/__fixture__.ts']) {
      expect(await lintCode(code, at(file)), file).toEqual([]);
    }
  });
});
