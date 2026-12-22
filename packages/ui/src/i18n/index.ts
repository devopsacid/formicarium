import { en, type MessageKey as CoreKey } from './en.ts';
import type { PredatorKey } from './predators-en.ts';
import { sk } from './sk.ts';

export type { PredatorKey } from './predators-en.ts';
/** Every message key: the core catalogs plus the lazily added sets (predators). */
export type MessageKey = CoreKey | PredatorKey;
export type Catalog = Record<CoreKey, string>;

export type Locale = 'en' | 'sk';

/** Languages the game ships. `label` is the short switch text, `name` the endonym (read aloud). */
export const LOCALES: readonly { id: Locale; label: string; name: string }[] = [
  { id: 'en', label: 'EN', name: 'English' },
  { id: 'sk', label: 'SK', name: 'Slovenčina' },
];

const CATALOGS: Record<Locale, Catalog> = { en, sk };

/**
 * Message sets that arrive after startup (a lazy chunk registers its own, see `addMessages`).
 * They are looked up after the core catalog, so a core key is never shadowed. A set that has not
 * arrived yet answers with the key itself; callers only render such text once their chunk is in.
 */
const EXTRA: Record<Locale, Record<string, string>> = { en: {}, sk: {} };

/** Register a lazily loaded message set for both languages and redraw subscribers. */
export function addMessages(sets: Record<Locale, Readonly<Record<string, string>>>): void {
  Object.assign(EXTRA.en, sets.en);
  Object.assign(EXTRA.sk, sets.sk);
  for (const l of [...listeners]) l(current);
}

function lookup(key: MessageKey): string {
  return (
    (catalog as Record<string, string | undefined>)[key] ??
    EXTRA[current][key] ??
    EXTRA.en[key] ??
    key
  );
}

/** The part of `Storage` the locale choice uses; `localStorage` may be missing or throw. */
export interface LocaleStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const LOCALE_KEY = 'formicarium.locale.v1';

export function isLocale(x: unknown): x is Locale {
  return typeof x === 'string' && Object.prototype.hasOwnProperty.call(CATALOGS, x);
}

/**
 * Locale at startup: the saved choice, else the first of the browser's languages that has a
 * catalog (matched on the primary subtag, so `sk-SK` is `sk`; `cs` has no catalog and is skipped,
 * it is not read as Slovak), else English.
 */
export function detectLocale(saved: string | null, languages: readonly string[]): Locale {
  if (isLocale(saved)) return saved;
  for (const tag of languages) {
    const primary = tag.toLowerCase().split(/[-_]/)[0];
    if (isLocale(primary)) return primary;
  }
  return 'en';
}

/** The saved locale, or null when nothing is saved or storage is unavailable. */
export function savedLocale(storage: () => LocaleStorage | null): Locale | null {
  try {
    const v = storage()?.getItem(LOCALE_KEY) ?? null;
    return isLocale(v) ? v : null;
  } catch {
    return null;
  }
}

/** Remember the choice; silently does nothing when storage is unavailable or full. */
export function rememberLocale(storage: () => LocaleStorage | null, locale: Locale): void {
  try {
    storage()?.setItem(LOCALE_KEY, locale);
  } catch {
    // private mode or quota: the choice lasts for this visit only
  }
}

let current: Locale = 'en';
let catalog: Catalog = en;
const listeners = new Set<(locale: Locale) => void>();

export function getLocale(): Locale {
  return current;
}

/** Switch the language: every later `t()` answers in it and subscribers redraw. */
export function setLocale(next: Locale): void {
  if (next === current && catalog === CATALOGS[next]) return;
  current = next;
  catalog = CATALOGS[next];
  for (const l of [...listeners]) l(next);
}

export function onLocaleChange(listener: (locale: Locale) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Replace the active catalog (tests). Missing keys fall back to English. */
export function setCatalog(next: Partial<Catalog>): void {
  catalog = { ...en, ...next };
}

const formats = new Map<string, Intl.NumberFormat>();

/** A number in the active locale: "1,234.5" in English, "1 234,5" (no-break space) in Slovak. */
export function formatNumber(value: number, fractionDigits = 0): string {
  const key = `${current}:${fractionDigits}`;
  let f = formats.get(key);
  if (f === undefined) {
    f = new Intl.NumberFormat(current, {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    });
    formats.set(key, f);
  }
  return f.format(value);
}

export type Vars = Readonly<Record<string, string | number>>;

function fill(text: string, vars: Vars | undefined): string {
  if (vars === undefined) return text;
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => {
    if (!(name in vars)) return whole;
    const v = vars[name] as string | number;
    return typeof v === 'number' ? formatNumber(v, Number.isInteger(v) ? 0 : 1) : v;
  });
}

export function t(key: MessageKey, vars?: Vars): string {
  return fill(lookup(key), vars);
}

/** True when the primary pointer is a finger (phones, tablets): copy that names a click or a key has a `.touch` twin. */
export function isCoarsePointer(): boolean {
  return (
    typeof globalThis.matchMedia === 'function' &&
    globalThis.matchMedia('(pointer: coarse)').matches
  );
}

/**
 * `t()` for wording that names a mouse action or a key: with a coarse pointer the `<key>.touch`
 * message is used when the catalog has one, else the plain key.
 */
export function tt(key: MessageKey, vars?: Vars, coarse: boolean = isCoarsePointer()): string {
  const touch = `${key}.touch` as MessageKey;
  return coarse && touch in catalog ? fill(lookup(touch), vars) : fill(lookup(key), vars);
}

/**
 * Index of the plural form for a count. English has 2 forms (1 / other); Slovak has 3
 * (1 / 2 to 4 / 0 and 5+, and fractions).
 */
export function pluralIndex(locale: Locale, n: number): number {
  if (locale === 'sk') {
    if (n === 1) return 0;
    if (Number.isInteger(n) && n >= 2 && n <= 4) return 1;
    return 2;
  }
  return n === 1 ? 0 : 1;
}

/** Number of plural forms a locale's `a|b|c` messages carry. */
export const PLURAL_FORMS: Record<Locale, number> = { en: 2, sk: 3 };

/**
 * A message with plural forms (`one|few|other`, see `pluralIndex`), `{n}` replaced by the count
 * in the locale's number format. Further placeholders come from `vars`.
 */
export function plural(key: MessageKey, n: number, vars?: Vars): string {
  const forms = lookup(key).split('|');
  const form = forms[Math.min(pluralIndex(current, n), forms.length - 1)] ?? '';
  return fill(form, { ...vars, n });
}

/** A percent value, e.g. "50 %", through the catalog so the spacing follows the language. */
export function formatPercent(n: number): string {
  return t('num.percent', { n });
}
