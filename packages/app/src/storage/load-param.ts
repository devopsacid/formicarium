import { ALL_SLOT_IDS, PENDING_LOAD_ID } from './slots.ts';

/** `?load=<slot id>` (or `pending-load`, a file the player picked) boots the saved run. */
export function parseLoadParam(search: string): string | null {
  const v = new URLSearchParams(search).get('load');
  if (v === null) return null;
  return v === PENDING_LOAD_ID || ALL_SLOT_IDS.includes(v) ? v : null;
}

/** True when `?load=` is present but is not an id we know (shown as a refusal, nothing starts). */
export function loadParamRejected(search: string): boolean {
  return new URLSearchParams(search).has('load') && parseLoadParam(search) === null;
}

/** Query string that loads `id`: the world parameters go, unrelated ones (bridge mode) stay. */
export function loadSearch(current: string, id: string): string {
  const p = new URLSearchParams(current);
  for (const key of ['scenario', 'seed', 'ants', 'dots', 'replay']) p.delete(key);
  p.set('load', id);
  return `?${p.toString()}`;
}

/** `search` without `load` (a new world must not be shadowed by it). */
export function withoutLoad(search: string): string {
  const p = new URLSearchParams(search);
  p.delete('load');
  const s = p.toString();
  return s === '' ? '' : `?${s}`;
}
