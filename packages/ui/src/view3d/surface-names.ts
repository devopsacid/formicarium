import type { MessageKey } from '../i18n/index.ts';

/**
 * Message key of each terrain feature kind, indexed by the kind id of the protocol's `FeatureKind`
 * (ids 0 to 18, `surfaces.json`). For the inspect card of the ground.
 */
export const SURFACE_KEYS: readonly MessageKey[] = [
  'surface.bare',
  'surface.short_grass',
  'surface.tall_grass',
  'surface.leaf_litter',
  'surface.needle_litter',
  'surface.moss',
  'surface.stone',
  'surface.gravel',
  'surface.sand',
  'surface.log',
  'surface.root',
  'surface.plant',
  'surface.paving',
  'surface.crack',
  'surface.wall',
  'surface.floor',
  'surface.water',
  'surface.dry_crust',
  'surface.trunk',
];

/** The message key of a feature kind id, or null for an id that is not defined. */
export function surfaceKey(kind: number): MessageKey | null {
  return SURFACE_KEYS[kind] ?? null;
}
