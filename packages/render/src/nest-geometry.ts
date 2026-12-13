/**
 * Pure geometry of the nest side view (ADR-008 b.1): the chamber, the soil margin and the
 * tunnel stub around it, zone rectangles with their tints, and the store gauges. All in cm in the
 * nest frame (origin top-left of the chamber, y down). No Pixi, no DOM.
 */
import { PU_PER_CM, ZoneKind, type Nest, type WorldObjects } from '@formicarium/protocol';
import { COLORS } from './tokens.ts';

export interface RectCmXY {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Where the nest frame sits inside the camera's world, and the pieces drawn in it. */
export interface NestFrame {
  /** Camera world = nest frame shifted by (offX, offY): world point = nest point + off. */
  offX: number;
  offY: number;
  /** Camera world size in cm (chamber plus soil margins plus the surface strip on top). */
  worldW: number;
  worldH: number;
  /** Chamber rectangle in the nest frame. */
  chamber: RectCmXY;
  /** y (nest frame, negative) of the surface line above the chamber. */
  surfaceY: number;
  /** Portal point, nest frame. */
  portalX: number;
  portalY: number;
  /** A soil section (protocol 5): soil chunks fill the frame, `offY` is the headroom. */
  soil?: boolean;
}

const MIN_MARGIN_CM = 6;
const MARGIN_SHARE = 0.15;
const MIN_STUB_CM = 7;
const STUB_SHARE = 0.18;

export function nestFrame(nest: Nest): NestFrame {
  const w = nest.widthPu / PU_PER_CM;
  const h = nest.heightPu / PU_PER_CM;
  const margin = Math.max(MIN_MARGIN_CM, MARGIN_SHARE * Math.max(w, h));
  const stub = Math.max(MIN_STUB_CM, STUB_SHARE * h);
  return {
    offX: margin,
    offY: stub,
    worldW: w + 2 * margin,
    worldH: stub + h + margin,
    chamber: { x0: 0, y0: 0, x1: w, y1: h },
    surfaceY: -stub * 0.6,
    portalX: nest.portalX / PU_PER_CM,
    portalY: nest.portalY / PU_PER_CM,
  };
}

/** Zone tints: Okabe-Ito hues, so that no pair relies on red against green. */
export const ZONE_COLORS: Readonly<Record<number, number>> = {
  [ZoneKind.QUEEN]: COLORS.zoneQueen,
  [ZoneKind.BROOD]: COLORS.zoneBrood,
  [ZoneKind.STORE]: COLORS.zoneStore,
  [ZoneKind.MIDDEN]: COLORS.zoneMidden,
  [ZoneKind.ENTRY]: COLORS.zoneEntry,
  [ZoneKind.PUPA]: COLORS.zonePupa,
  [ZoneKind.GUARD]: COLORS.zoneGuard,
  [ZoneKind.GRANARY]: COLORS.zoneGranary,
};

/** i18n key suffix of a zone kind (`nest.zone.<name>`). */
export const ZONE_NAMES: Readonly<Record<number, string>> = {
  [ZoneKind.QUEEN]: 'queen',
  [ZoneKind.BROOD]: 'brood',
  [ZoneKind.STORE]: 'store',
  [ZoneKind.MIDDEN]: 'midden',
  [ZoneKind.ENTRY]: 'entry',
  [ZoneKind.PUPA]: 'pupa',
  [ZoneKind.GUARD]: 'guard',
  [ZoneKind.GRANARY]: 'granary',
};

export interface ZoneRect {
  kind: number;
  color: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Zones to draw: general space (kind 0) and empty slots are left out. */
export function zoneRects(nest: Nest): ZoneRect[] {
  const out: ZoneRect[] = [];
  for (const z of nest.zones) {
    const color = ZONE_COLORS[z.kind];
    const w = (z.x1 - z.x0) / PU_PER_CM;
    const h = (z.y1 - z.y0) / PU_PER_CM;
    if (color === undefined || w <= 0 || h <= 0) continue;
    out.push({ kind: z.kind, color, x: z.x0 / PU_PER_CM, y: z.y0 / PU_PER_CM, w, h });
  }
  return out;
}

export interface StoreLevel {
  /** Stock as a share of the gauge scale, 0..1. */
  fill: number;
  /** The colony's target as a share of the same scale, 0..1. */
  target: number;
}

/**
 * Gauge level of a store. The sim has no store capacity, so the scale is twice the colony's
 * target (the target tick sits at half height), or the stock when that is larger.
 */
export function storeLevel(stockUg: number, targetUg: number): StoreLevel {
  const stock = Math.max(0, stockUg);
  const target = Math.max(0, targetUg);
  const scale = Math.max(2 * target, stock, 1);
  return { fill: Math.min(1, stock / scale), target: Math.min(1, target / scale) };
}

export interface GaugeRect {
  /** The gauge's full-height outline. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Filled part, from the bottom. */
  fillY: number;
  fillH: number;
  /** y of the target tick. */
  targetY: number;
}

/** Two gauges (sugar left, prey right) inside a store zone, with a margin and a gap. */
export function storeGauges(
  zone: ZoneRect,
  sugar: StoreLevel,
  prey: StoreLevel,
): [GaugeRect, GaugeRect] {
  const pad = Math.min(zone.w, zone.h) * 0.12;
  const top = zone.y + pad + Math.min(2.2, zone.h * 0.2); // room for the zone label
  const h = Math.max(0, zone.y + zone.h - pad - top);
  const gap = pad;
  const w = Math.max(0, (zone.w - 2 * pad - gap) / 2);
  const make = (x: number, l: StoreLevel): GaugeRect => ({
    x,
    y: top,
    w,
    h,
    fillY: top + h * (1 - l.fill),
    fillH: h * l.fill,
    targetY: top + h * (1 - l.target),
  });
  return [make(zone.x + pad, sugar), make(zone.x + pad + w + gap, prey)];
}

/** Layer of the first nest owned by `colony`, or null (toy scenarios have no nest). */
export function nestLayerOf(world: WorldObjects | null, colony: number): number | null {
  return world?.nests?.find((n) => n.colony === colony)?.layer ?? null;
}
