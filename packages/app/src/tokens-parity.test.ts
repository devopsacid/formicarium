import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  PALETTES,
  contrastRatio,
  cssColor,
  type CanvasPalette,
  type CanvasTheme,
} from '@formicarium/render';

/**
 * UX-S1: the HUD tokens (packages/ui/src/styles/tokens.css) against the canvas palette
 * (render/src/tokens.ts), their AA contrast in both themes, and no raw colours in the CSS.
 */
const THEMES: CanvasTheme[] = ['dark', 'light'];
const UI_SRC = fileURLToPath(new URL('../../ui/src/', import.meta.url));
const APP_SRC = fileURLToPath(new URL('./', import.meta.url));
const tokensCss = readFileSync(join(UI_SRC, 'styles/tokens.css'), 'utf8');

/** Custom properties of the first block whose selector is exactly `selector`. */
function block(selector: string): Record<string, string> {
  const at = tokensCss.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no block ${selector}`);
  const body = tokensCss.slice(tokensCss.indexOf('{', at) + 1, tokensCss.indexOf('}', at));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/g))
    out[m[1] as string] = (m[2] as string).trim();
  return out;
}
const CSS: Record<CanvasTheme, Record<string, string>> = {
  dark: block(':root'),
  light: block(":root[data-theme='light']"),
};
const LIGHT_MEDIA = block(":root:not([data-theme='dark'])");

/** CSS custom property → canvas palette key: the meanings both draw. */
const SHARED: Record<string, keyof CanvasPalette> = {
  '--ph-food': 'phFood',
  '--ph-home': 'phHome',
  '--ph-noentry': 'phNoEntry',
  '--ph-alarm': 'phAlarm',
  '--food-sugar': 'food',
  '--food-prey': 'prey',
  '--dept-queen': 'zoneQueen',
  '--dept-brood': 'zoneBrood',
  '--dept-store': 'zoneStore',
  '--dept-midden': 'zoneMidden',
  '--dept-entry': 'zoneEntry',
  '--dept-pupa': 'zonePupa',
  '--dept-guard': 'zoneGuard',
  '--dept-granary': 'zoneGranary',
  '--war-a': 'colonyA',
  '--war-b': 'colonyB',
  '--war-c': 'colonyC',
  '--war-d': 'colonyD',
};

describe('tokens.css parity', () => {
  it.each(THEMES)('%s: the HUD meaning colours equal the canvas palette', (theme) => {
    for (const [prop, key] of Object.entries(SHARED)) {
      expect(CSS[theme][prop], `${theme} ${prop}`).toBe(cssColor(PALETTES[theme][key]));
    }
  });

  it('the light block under prefers-color-scheme equals the [data-theme=light] block', () => {
    expect(LIGHT_MEDIA).toEqual(CSS.light);
  });

  it('both themes define the same colour tokens', () => {
    expect(Object.keys(CSS.light).sort()).toEqual(
      Object.keys(CSS.dark)
        // the work badge colours are the same in both themes, so only :root defines them
        .filter(
          (k) =>
            !/^--(fs|sp|r|dur|font|lh|ui-scale|gutter|target|left-w|colony-w|ease|work)/.test(k),
        )
        .sort(),
    );
  });
});

/** WCAG contrast of two `#rrggbb` strings. */
const hex = (s: string): number => Number.parseInt(s.slice(1), 16);
describe('tokens.css contrast (AA)', () => {
  it.each(THEMES)('%s: text 4.5:1 on panel and button, control edges and focus 3:1', (theme) => {
    const t = CSS[theme];
    const c = (a: string, b: string): number => contrastRatio(hex(t[a]!), hex(t[b]!));
    for (const bg of ['--surface-panel', '--surface-raised', '--surface-page']) {
      expect(c('--ink', bg), `ink on ${bg}`).toBeGreaterThanOrEqual(4.5);
      expect(c('--ink-muted', bg), `muted on ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(c('--ink', '--surface-selected')).toBeGreaterThanOrEqual(4.5);
    expect(c('--on-accent', '--accent')).toBeGreaterThanOrEqual(4.5);
    for (const fg of ['--danger', '--warn', '--ok'])
      expect(c(fg, '--surface-panel'), fg).toBeGreaterThanOrEqual(4.5);
    expect(c('--line-strong', '--surface-panel')).toBeGreaterThanOrEqual(3);
    expect(c('--line-strong', '--surface-raised')).toBeGreaterThanOrEqual(3);
    expect(c('--accent-line', '--surface-selected')).toBeGreaterThanOrEqual(3);
    expect(c('--accent-line', '--surface-panel')).toBeGreaterThanOrEqual(3);
    expect(c('--focus', '--surface-panel')).toBeGreaterThanOrEqual(3);
    expect(c('--focus', '--surface-selected')).toBeGreaterThanOrEqual(3);
  });
});

describe('CSS uses tokens', () => {
  function cssFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((n: string) => {
      const p = join(dir, n);
      if (statSync(p).isDirectory()) return cssFiles(p);
      return p.endsWith('.css') ? [p] : [];
    });
  }
  it('no raw hex colour outside tokens.css', () => {
    const files = [...cssFiles(UI_SRC), ...cssFiles(APP_SRC)].filter(
      (f) => !f.endsWith('tokens.css'),
    );
    expect(files.length).toBeGreaterThan(5);
    for (const f of files) {
      const body = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      expect(body.match(/#[0-9a-fA-F]{3,8}\b/g), f).toBeNull();
    }
  });
});
