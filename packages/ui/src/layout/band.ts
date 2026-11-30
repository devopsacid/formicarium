import { useEffect, useState } from 'preact/hooks';

/**
 * Layout bands (ux-mobile 2.1). P: phone portrait, L: phone landscape and any short window, D:
 * tablets and desktops. The CSS uses the same media queries, so markup and styles agree.
 */
export type Band = 'P' | 'L' | 'D';

/** Short windows (landscape phones, 200 % zoom) are band L at any width. */
export const SHORT_QUERY = '(max-height: 500px)';
/** Narrow and tall: band P. */
export const NARROW_QUERY = '(max-width: 599px)';
/** Bands P and L: the phone layout (dock with tools, sheets instead of drawers). */
export const PHONE_QUERY = `${NARROW_QUERY}, ${SHORT_QUERY}`;

export function bandOf(width: number, height: number): Band {
  if (height <= 500) return 'L';
  if (width <= 599) return 'P';
  return 'D';
}

/** `matchMedia(query).matches`, false where there is no matchMedia. */
export function matchesQuery(query: string): boolean {
  return typeof globalThis.matchMedia === 'function' && globalThis.matchMedia(query).matches;
}

/** The current band, from the viewport. */
export function currentBand(): Band {
  if (matchesQuery(SHORT_QUERY)) return 'L';
  if (matchesQuery(NARROW_QUERY)) return 'P';
  return 'D';
}

/** The band as a hook: re-renders when the viewport crosses a boundary. */
export function useBand(): Band {
  const [band, setBand] = useState<Band>(currentBand);
  useEffect(() => {
    if (typeof globalThis.matchMedia !== 'function') return undefined;
    const lists = [SHORT_QUERY, NARROW_QUERY].map((q) => globalThis.matchMedia(q));
    const update = (): void => setBand(currentBand());
    for (const l of lists) l.addEventListener('change', update);
    update();
    return () => {
      for (const l of lists) l.removeEventListener('change', update);
    };
  }, []);
  return band;
}

/** True in the phone layout (bands P and L). */
export function usePhone(): boolean {
  return useBand() !== 'D';
}
