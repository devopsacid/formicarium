import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const UI_SRC = fileURLToPath(new URL('../../ui/src/', import.meta.url));
const css = (f: string): string => readFileSync(join(UI_SRC, f), 'utf8');

/** z-index of the first rule whose selector list contains `selector`. */
function z(source: string, selector: string): number {
  const re = new RegExp(`(^|\\n)${selector.replace(/[.]/g, '\\.')}[^{]*\\{([^}]*)\\}`);
  const m = re.exec(source);
  const v = m === null ? null : /z-index:\s*(\d+)/.exec(m[2] ?? '');
  if (v === null) throw new Error(`no z-index for ${selector}`);
  return Number(v[1]);
}

describe('layer order', () => {
  it('hint bubbles, coach rings and pins sit below the top bar, menu and saves layer', () => {
    const guide = css('styles/guide.css');
    const tut = css('tutorial/tutorial.css');
    const saves = z(css('saves/saves.css'), '#saves-root');
    const topbar = z(css('menu/menu.css'), '.hud-topbar');
    for (const n of [
      z(guide, '.hint'),
      z(guide, '.coach-ring'),
      z(tut, '.hint-region'),
      z(tut, '.coach-pin'),
      z(tut, '.ghost-dot'),
    ]) {
      expect(n).toBeLessThan(saves);
      expect(n).toBeLessThan(topbar);
    }
  });
});

describe('key-hint chips', () => {
  it('use the full ink colour (12 px text needs 4.5:1 on raised and pressed buttons)', () => {
    const app = readFileSync(fileURLToPath(new URL('./style.css', import.meta.url)), 'utf8');
    const rule = /\nkbd \{([^}]*)\}/.exec(app);
    expect(rule?.[1]).toMatch(/color:\s*var\(--ink\)\s*;/);
  });
});
