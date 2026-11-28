import { en, type MessageKey } from './en.ts';

export type { MessageKey } from './en.ts';
export type Catalog = Record<MessageKey, string>;

let catalog: Catalog = en;

/** Replace the active catalog (a language switch). Missing keys fall back to English. */
export function setCatalog(next: Partial<Catalog>): void {
  catalog = { ...en, ...next };
}

export function t(key: MessageKey): string {
  return catalog[key];
}
