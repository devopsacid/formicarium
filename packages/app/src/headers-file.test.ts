import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { globalHeaders, parseHeadersFile } from './headers-file.ts';

const real = readFileSync(new URL('../public/_headers', import.meta.url), 'utf8');

describe('parseHeadersFile', () => {
  it('reads patterns, headers and skips comments', () => {
    const rules = parseHeadersFile('# c\n/*\n  A: b: c\n\n/x\n  D: e\n');
    expect(rules).toEqual([
      { pattern: '/*', headers: { A: 'b: c' } },
      { pattern: '/x', headers: { D: 'e' } },
    ]);
  });
  it('rejects a header before any path', () => {
    expect(() => parseHeadersFile('  A: b')).toThrow(/before any path/);
  });
});

describe('public/_headers', () => {
  const h = globalHeaders(parseHeadersFile(real));
  it('keeps cross-origin isolation and the basic hardening headers', () => {
    expect(h['Cross-Origin-Opener-Policy']).toBe('same-origin');
    expect(h['Cross-Origin-Embedder-Policy']).toBe('require-corp');
    expect(h['X-Content-Type-Options']).toBe('nosniff');
    expect(h['Referrer-Policy']).toBe('same-origin');
  });
  it('denies powerful browser features', () => {
    const p = h['Permissions-Policy'] ?? '';
    for (const f of ['camera', 'microphone', 'geolocation', 'payment', 'usb']) {
      expect(p).toContain(`${f}=()`);
    }
  });
  it('has an enforcing, strict Content-Security-Policy', () => {
    const csp = h['Content-Security-Policy'] ?? '';
    const directives = new Map(
      csp
        .split(';')
        .map((d) => d.trim().split(/\s+/))
        .map(([name, ...values]) => [name as string, values] as const),
    );
    expect(directives.get('default-src')).toEqual(["'self'"]);
    expect(directives.get('script-src')).toEqual(["'self'"]);
    expect(directives.get('object-src')).toEqual(["'none'"]);
    expect(directives.get('base-uri')).toEqual(["'none'"]);
    expect(directives.get('frame-ancestors')).toEqual(["'none'"]);
    expect(directives.get('form-action')).toEqual(["'none'"]);
    expect(csp).not.toMatch(/unsafe-eval|unsafe-inline|\*|https?:/);
    expect(h['Content-Security-Policy-Report-Only']).toBeUndefined();
  });
  it('sets cache headers only per path, not globally', () => {
    expect(h['Cache-Control']).toBeUndefined();
  });
});
