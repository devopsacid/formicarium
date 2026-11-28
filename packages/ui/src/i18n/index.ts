import { en, type MessageKey } from './en.ts';

export type { MessageKey } from './en.ts';
export type Catalog = Record<MessageKey, string>;

let catalog: Catalog = en;

/** Replace the active catalog (a language switch). Missing keys fall back to English. */
export function setCatalog(next: Partial<Catalog>): void {
  catalog = { ...en, ...next };
}

export function t(key: MessageKey, vars?: Readonly<Record<string, string | number>>): string {
  const text = catalog[key];
  if (vars === undefined) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in vars ? String(vars[name]) : whole,
  );
}
