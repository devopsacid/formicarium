import { ESLint } from 'eslint';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const eslint = new ESLint({ cwd: new URL('..', import.meta.url).pathname });
// Lint under a virtual path inside packages/sim so the sim-specific config block applies.
const SIM_PATH = new URL('../packages/sim/src/__fixture__.ts', import.meta.url).pathname;

async function lint(name: string, filePath = SIM_PATH) {
  const code = readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
  const [result] = await eslint.lintText(code, { filePath });
  if (!result) throw new Error('no lint result');
  return result.messages;
}

describe('packages/sim lint rules', () => {
  it('flags every forbidden construct in the violations fixture', async () => {
    const messages = await lint('sim-violations.ts');
    const text = messages.map((m) => m.message).join('\n');
    for (const needle of [
      'Math.random',
      'Math.sin',
      'Math.cos',
      'Math.tan',
      'Math.atan ',
      'Math.atan2',
      'Math.pow',
      'Math.exp ',
      'Math.log ',
      'Math.hypot',
      'Math.cbrt',
      "'performance'",
      "'window'",
      "'document'",
      "'Date'",
      'Exponentiation',
      'Do not alias',
      'Dynamic import',
      "'node:fs'",
      "'some-package'",
    ]) {
      expect(text, `expected a message containing ${needle}`).toContain(needle);
    }
    // The allowed @formicarium/data import must not be reported.
    expect(text).not.toContain("'@formicarium/data'");
  });

  it('accepts allowed Math functions and imports', async () => {
    expect(await lint('sim-clean.ts')).toEqual([]);
  });

  it('does not apply the sim rules outside packages/sim', async () => {
    const outside = new URL('../packages/tools/src/__fixture__.ts', import.meta.url).pathname;
    const messages = await lint('sim-violations.ts', outside);
    expect(messages.some((m) => m.message.includes('Math.random'))).toBe(false);
  });
});
