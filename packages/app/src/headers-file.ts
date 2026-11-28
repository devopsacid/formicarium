/** One block of a Cloudflare Pages `_headers` file: a path pattern and its header lines. */
export interface HeaderRule {
  pattern: string;
  headers: Record<string, string>;
}

/**
 * Parse the Cloudflare Pages `_headers` format: an unindented line is a path pattern, the
 * indented `Name: value` lines below it are its headers; `#` starts a comment line. Pure
 * (no file access) so that vite.config.ts and the unit test share it.
 */
export function parseHeadersFile(text: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  let current: HeaderRule | null = null;
  for (const raw of text.split(/\r?\n/)) {
    if (raw.trim() === '' || raw.trimStart().startsWith('#')) continue;
    if (!/^\s/.test(raw)) {
      current = { pattern: raw.trim(), headers: {} };
      rules.push(current);
      continue;
    }
    if (current === null) throw new Error(`_headers: header before any path: ${raw.trim()}`);
    const colon = raw.indexOf(':');
    if (colon < 0) throw new Error(`_headers: not a header line: ${raw.trim()}`);
    current.headers[raw.slice(0, colon).trim()] = raw.slice(colon + 1).trim();
  }
  return rules;
}

/** Headers that apply to every path (the `/*` rule): what dev and preview servers send. */
export function globalHeaders(rules: readonly HeaderRule[]): Record<string, string> {
  const all: Record<string, string> = {};
  for (const r of rules) if (r.pattern === '/*') Object.assign(all, r.headers);
  return all;
}
