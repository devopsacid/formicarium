import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { WORK_MARK_COLORS, WORK_MARK_PLATE, WORK_MARK_RIM, cssColor } from '@formicarium/render';

/** The HUD legend badge draws the colours the canvas draws (work marks, nest-detail-view 3.2). */
const css = readFileSync(
  fileURLToPath(new URL('../../ui/src/styles/tokens.css', import.meta.url)),
  'utf8',
);
const blocks = css.split(/\n(?=[^\s}][^{]*\{)/).filter((b) => b.includes('--work-0'));

describe('work mark tokens', () => {
  it('are defined once, in :root, because the badge looks the same in both themes', () => {
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toMatch(/^:root \{/);
  });
  it('equal the canvas colours', () => {
    const b = blocks[0] as string;
    const get = (name: string): string =>
      new RegExp(`${name}:\\s*(#[0-9a-f]{6})`).exec(b)?.[1] ?? '';
    WORK_MARK_COLORS.forEach((c, task) => expect(get(`--work-${task}`)).toBe(cssColor(c)));
    expect(get('--work-plate')).toBe(cssColor(WORK_MARK_PLATE));
    expect(get('--work-rim')).toBe(cssColor(WORK_MARK_RIM));
  });
});
