import { EntityFlag } from '@formicarium/protocol';
import { COLORS } from './tokens.ts';

/**
 * Colony identity in a war scenario (ADR-011 section 6): one tint per colony, picked from the
 * Okabe-Ito set so the colonies stay apart under protan, deutan and tritan vision, and a body
 * mark so the colonies also differ in outline, not only in hue. The UI mirrors `css` as the
 * custom properties `--war-a` .. `--war-d`.
 */

/** Colonies a war can have in the slice (ADR-011 section 2.2: 2 to 4). */
export const WAR_COLONY_MAX = 4;

/** Body mark that tells colonies apart without colour: nothing, a gaster band, a head ring, a thorax dot. */
export type ColonyMark = 'plain' | 'banded' | 'ringed' | 'dotted';

export interface ColonyStyle {
  /** Halo and density colour (0xRRGGBB) of the active theme: the tint a colony is known by. */
  tint: number;
  /** Dark body inside the halo. */
  readonly body: number;
  readonly mark: ColonyMark;
  /** Letter shown on the canvas and in the panel. */
  readonly letter: string;
  /** CSS custom property that carries `tint` (`--war-a`...). */
  readonly cssVar: string;
}

/** Dark body: the same ant, so a war ant still reads as an ant. */
const WAR_BODY = 0x1a1208;

/**
 * Palette P2 (tokens.ts): A amber with a circle mark and a plain body, B blue with a triangle
 * mark and a banded body; C and D are provisional until more than two colonies ship.
 * `applyCanvasTheme` rewrites the tints in place.
 */
export const COLONY_STYLES: readonly ColonyStyle[] = [
  { tint: COLORS.colonyA, body: WAR_BODY, mark: 'plain', letter: 'A', cssVar: '--war-a' },
  { tint: COLORS.colonyB, body: WAR_BODY, mark: 'banded', letter: 'B', cssVar: '--war-b' },
  { tint: COLORS.colonyC, body: WAR_BODY, mark: 'ringed', letter: 'C', cssVar: '--war-c' },
  { tint: COLORS.colonyD, body: WAR_BODY, mark: 'dotted', letter: 'D', cssVar: '--war-d' },
];

/** Style of colony `colony`; an id beyond the table uses the last style. */
export function colonyStyle(colony: number): ColonyStyle {
  const i = Math.min(Math.max(Math.trunc(colony) || 0, 0), COLONY_STYLES.length - 1);
  return COLONY_STYLES[i] as ColonyStyle;
}

/** Linear mix of two 0xRRGGBB colours, `t` 0 = `a`, 1 = `b`. */
export function mixRgb(a: number, b: number, t: number): number {
  const ch = (shift: number): number => {
    const x = (a >> shift) & 255;
    const y = (b >> shift) & 255;
    return Math.round(x + (y - x) * t) & 255;
  };
  return (ch(16) << 16) | (ch(8) << 8) | ch(0);
}

/** Share of the ground mixed into an injured ant: dimmed, not hidden. */
export const INJURED_DIM = 0.55;

/** The injured look of a colony: the same tint dimmed towards the ground. */
export function injuredTint(style: ColonyStyle): number {
  return mixRgb(style.tint, COLORS.ground, INJURED_DIM);
}

export interface WarAntState {
  fighting: boolean;
  injured: boolean;
}

/** War bits of an entity's flags (layout 5: FIGHTING 16, INJURED 32). */
export function warAntState(flags: number): WarAntState {
  return {
    fighting: (flags & EntityFlag.FIGHTING) !== 0,
    injured: (flags & EntityFlag.INJURED) !== 0,
  };
}

/** WCAG relative luminance of a 0xRRGGBB colour. */
export function luminance(rgb: number): number {
  const lin = (v: number): number => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin((rgb >> 16) & 255) + 0.7152 * lin((rgb >> 8) & 255) + 0.0722 * lin(rgb & 255);
}

/** WCAG contrast ratio of two colours. */
export function contrastRatio(a: number, b: number): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
