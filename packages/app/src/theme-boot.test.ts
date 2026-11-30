import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THEME_ATTR, THEME_KEY } from '@formicarium/ui';

const boot = readFileSync(new URL('../public/theme-boot.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

describe('theme boot script (UX-S1)', () => {
  it('reads the same storage key and writes the same attribute as the theme module', () => {
    expect(boot).toContain(`'${THEME_KEY}'`);
    expect(boot).toContain(`'${THEME_ATTR}'`);
    expect(boot).toMatch(/'light'/);
    expect(boot).toMatch(/'dark'/);
  });
  it('is an external classic script in <head>, before the module and with no inline code', () => {
    const head = html.slice(0, html.indexOf('</head>'));
    expect(head).toContain('<script src="/theme-boot.js"></script>');
    expect(html.indexOf('theme-boot.js')).toBeLessThan(html.indexOf('type="module"'));
    // every <script> has a src (the CSP forbids inline script)
    for (const tag of html.match(/<script[^>]*>/g) ?? []) expect(tag).toMatch(/src=/);
  });
});
