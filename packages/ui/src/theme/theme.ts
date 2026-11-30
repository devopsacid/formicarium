/**
 * Colour theme (UX-S1): dark ("night soil") or light ("paper notebook"). By default the page
 * follows `prefers-color-scheme`; a saved choice overrides it.
 *
 * The CSS does the work: `tokens.css` holds the dark values on `:root`, the light values under
 * `:root[data-theme='light']`, and the same light values under `prefers-color-scheme: light`
 * guarded by `:root:not([data-theme='dark'])`. So "system" is the absence of the attribute, and a
 * manual choice is the attribute. `public/theme-boot.js` sets it before first paint (an external
 * classic script: the CSP forbids inline script), and this module keeps it in step afterwards.
 */

export type ThemePref = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

export const THEME_PREFS: readonly ThemePref[] = ['system', 'light', 'dark'];
/** localStorage key of the choice. `public/theme-boot.js` reads the same key (a test checks it). */
export const THEME_KEY = 'formicarium.theme.v1';
/** Attribute on `<html>` that carries a manual choice. */
export const THEME_ATTR = 'data-theme';
export const LIGHT_QUERY = '(prefers-color-scheme: light)';

/** The part of `Storage` the choice uses; `localStorage` may be missing or throw. */
export interface ThemeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function isThemePref(x: unknown): x is ThemePref {
  return x === 'system' || x === 'light' || x === 'dark';
}

/** The saved choice; "system" when nothing valid is saved or storage is unavailable. */
export function readThemePref(storage: () => ThemeStorage | null): ThemePref {
  try {
    const v = storage()?.getItem(THEME_KEY) ?? null;
    return isThemePref(v) ? v : 'system';
  } catch {
    return 'system';
  }
}

/** Remember the choice; silently does nothing when storage is unavailable or full. */
export function writeThemePref(storage: () => ThemeStorage | null, pref: ThemePref): void {
  try {
    storage()?.setItem(THEME_KEY, pref);
  } catch {
    // private mode or quota: the choice lasts for this visit only
  }
}

/** The theme shown for a choice: "system" follows the media query (dark when it is unknown). */
export function resolveTheme(pref: ThemePref, systemLight: boolean): Theme {
  if (pref === 'system') return systemLight ? 'light' : 'dark';
  return pref;
}

/** The part of an element the theme writes (`document.documentElement`). */
export interface ThemeRoot {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
}

/** Mark the root for a choice: an attribute for light or dark, none for system. */
export function applyThemePref(root: ThemeRoot, pref: ThemePref): void {
  if (pref === 'system') root.removeAttribute(THEME_ATTR);
  else root.setAttribute(THEME_ATTR, pref);
}

/** The part of `MediaQueryList` the controller reads. */
export interface ThemeMedia {
  readonly matches: boolean;
  addEventListener(type: 'change', listener: () => void): void;
  removeEventListener(type: 'change', listener: () => void): void;
}

export interface ThemeController {
  readonly pref: ThemePref;
  /** The theme on screen now. */
  readonly theme: Theme;
  /** Choose, save and apply. */
  set(pref: ThemePref): void;
  /** Called with the theme on screen whenever it changes (a choice or the system setting). */
  subscribe(listener: (theme: Theme, pref: ThemePref) => void): () => void;
  dispose(): void;
}

export interface ThemeDeps {
  storage: () => ThemeStorage | null;
  root: ThemeRoot;
  /** `matchMedia(LIGHT_QUERY)`, or null where there is no `matchMedia`. */
  media: ThemeMedia | null;
}

/** One controller per page: reads the saved choice, applies it, and tracks the system setting. */
export function createThemeController(deps: ThemeDeps): ThemeController {
  let pref = readThemePref(deps.storage);
  const systemLight = (): boolean => deps.media?.matches === true;
  let theme = resolveTheme(pref, systemLight());
  const listeners = new Set<(theme: Theme, pref: ThemePref) => void>();
  applyThemePref(deps.root, pref);

  const update = (): void => {
    const next = resolveTheme(pref, systemLight());
    const changed = next !== theme;
    theme = next;
    if (changed) for (const l of [...listeners]) l(theme, pref);
  };
  const onMedia = (): void => update();
  deps.media?.addEventListener('change', onMedia);

  return {
    get pref() {
      return pref;
    },
    get theme() {
      return theme;
    },
    set(next: ThemePref) {
      if (!isThemePref(next)) return;
      const prefChanged = next !== pref;
      pref = next;
      writeThemePref(deps.storage, pref);
      applyThemePref(deps.root, pref);
      const before = theme;
      update();
      // the toggle shows the choice, so a choice that keeps the same theme still notifies
      if (prefChanged && before === theme) for (const l of [...listeners]) l(theme, pref);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      deps.media?.removeEventListener('change', onMedia);
      listeners.clear();
    },
  };
}

let shared: ThemeController | null = null;

/**
 * The page's controller, created on first use from `localStorage`, `<html>` and `matchMedia`.
 * `main.ts` calls it early so the attribute is right before the HUD mounts.
 */
export function themeController(): ThemeController {
  if (shared === null) {
    shared = createThemeController({
      storage: () => {
        try {
          return globalThis.localStorage;
        } catch {
          return null;
        }
      },
      root: document.documentElement,
      media:
        typeof globalThis.matchMedia === 'function' ? globalThis.matchMedia(LIGHT_QUERY) : null,
    });
  }
  return shared;
}
