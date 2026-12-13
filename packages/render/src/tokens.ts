/**
 * Renderer colour tokens (0xRRGGBB), one palette per UI theme (UX-S1).
 *
 * Palette P2 (owner decision 2026-11-30, `docs/design/ux-direction.md` section 2.3): sugar stays
 * sky blue, and every other meaning on the map gets a colour of its own, so one colour never
 * means two things. Each meaning also has a shape or mark (disc / diamond piles, glow fields,
 * circle / triangle nest marks, plain / banded colony bodies), so it reads without colour too.
 *
 * `COLORS` is the live palette the renderer draws with: `applyCanvasTheme` (canvas-theme.ts)
 * overwrites it in place, so modules that read `COLORS.x` at draw time follow a theme switch.
 * The meaning colours are mirrored in `packages/ui/src/styles/tokens.css` (`--ph-*`,
 * `--food-*`, `--war-*`); `canvas-theme.test.ts` keeps the two equal.
 */
export type CanvasTheme = 'dark' | 'light';

export interface CanvasPalette {
  background: number;
  ground: number;
  grid: number;
  border: number;
  /** Ant dot at mid zoom. */
  ant: number;
  /** Far-zoom density haze. */
  density: number;
  /** Sugar piles and crumbs (Okabe-Ito sky blue; a disc). */
  food: number;
  foodEdge: number;
  /** Prey piles and crumbs (Okabe-Ito vermillion; a diamond). */
  prey: number;
  preyEdge: number;
  queenBody: number;
  queenHalo: number;
  corpseBody: number;
  corpseHalo: number;
  egg: number;
  larva: number;
  larvaEdge: number;
  pupa: number;
  pupaEdge: number;
  markerStarving: number;
  markerHungry: number;
  markerStalled: number;
  entranceHole: number;
  entranceRing: number;
  /** Midden ring on the surface. */
  midden: number;
  /** Nest side view: soil, chamber, surface strip, tunnel (the same underground in both themes). */
  nestSoil: number;
  nestSoilDeep: number;
  nestSurface: number;
  nestSurfaceEdge: number;
  nestChamber: number;
  nestWall: number;
  /** Zone tints (Okabe-Ito): queen reddish purple, brood yellow, store sky blue, entry orange... */
  zoneQueen: number;
  zoneBrood: number;
  zoneStore: number;
  zoneMidden: number;
  zoneEntry: number;
  zonePupa: number;
  zoneGuard: number;
  zoneGranary: number;
  ring: number;
  ringOutline: number;
  /** Pheromone overlays (glow fields). */
  phFood: number;
  phHome: number;
  phNoEntry: number;
  /** War alarm: the extreme of the ground (white on dark soil, ink on paper). */
  phAlarm: number;
  /** Colony tints of a war: A circle and plain body, B triangle and banded body, C, D provisional. */
  colonyA: number;
  colonyB: number;
  colonyC: number;
  colonyD: number;
  /** Founding site marker. */
  siteMarker: number;
  /** Canvas text (nest name, colony names): fill and outline. */
  labelFill: number;
  labelStroke: number;
}

/** Shared by both themes: the nest cross-section is underground and keeps its colours. */
const NEST = {
  queenBody: 0x6b2d8c,
  queenHalo: 0xffd24a,
  corpseHalo: 0x1a1a1a,
  egg: 0xf5f5ee,
  larva: 0xf2d27a,
  larvaEdge: 0x7a5a1a,
  pupa: 0xc89a5a,
  pupaEdge: 0x4a3010,
  markerStarving: 0xe6550d,
  markerHungry: 0xf0e442,
  markerStalled: 0xcc79a7,
  entranceHole: 0x050403,
  nestSoil: 0x3b2b1a,
  nestSoilDeep: 0x33250f,
  nestSurface: 0x5a7a45,
  nestSurfaceEdge: 0x9bc27f,
  nestChamber: 0x1c140b,
  nestWall: 0xb08d57,
  zoneQueen: 0xcc79a7,
  zoneBrood: 0xf0e442,
  zoneStore: 0x56b4e9,
  zoneMidden: 0x999999,
  zoneEntry: 0xe69f00,
  zonePupa: 0x009e73,
  zoneGuard: 0xd55e00,
  zoneGranary: 0x0072b2,
} as const;

export const PALETTES: Readonly<Record<CanvasTheme, Readonly<CanvasPalette>>> = {
  /** "Night soil": light marks on dark ground. */
  dark: {
    ...NEST,
    background: 0x0f0c08,
    ground: 0x2a2216,
    grid: 0x4a3e28,
    border: 0x8a7650,
    ant: 0xe8d9b5,
    density: 0xffd27a,
    food: 0x56b4e9,
    foodEdge: 0xd6efff,
    prey: 0xd55e00,
    preyEdge: 0xffd9bf,
    corpseBody: 0xa8a8a8,
    entranceRing: 0xd9a066,
    midden: 0xa8a8a8,
    ring: 0xffffff,
    ringOutline: 0x000000,
    phFood: 0xf0e442,
    phHome: 0x009e73,
    phNoEntry: 0xcc79a7,
    phAlarm: 0xffffff,
    colonyA: 0xc27a00,
    colonyB: 0x2a7fc0,
    colonyC: 0x8c8676,
    colonyD: 0x8a76d0,
    siteMarker: 0xf0e442,
    labelFill: 0xffffff,
    labelStroke: 0x000000,
  },
  /** "Paper notebook": the same meanings, darker where they sit on light sand. */
  light: {
    ...NEST,
    background: 0xefe6d0,
    ground: 0xe3d8bd,
    grid: 0xc4b28a,
    border: 0x8a7650,
    ant: 0x2b2116,
    density: 0x6b4a10,
    food: 0x56b4e9,
    foodEdge: 0x0b3d5c,
    prey: 0xd55e00,
    preyEdge: 0x4a1c00,
    corpseBody: 0x6e6e6e,
    entranceRing: 0x8a5a20,
    midden: 0x6e6e6e,
    ring: 0x1d1a14,
    ringOutline: 0xfbf6ea,
    phFood: 0xc8ad00,
    phHome: 0x007a5a,
    phNoEntry: 0xb8518f,
    phAlarm: 0x1d1a14,
    colonyA: 0xa86200,
    colonyB: 0x0064a8,
    colonyC: 0x6e675a,
    colonyD: 0x6a52b8,
    siteMarker: 0x8a5a00,
    labelFill: 0x1d1a14,
    labelStroke: 0xfbf6ea,
  },
};

/** The live palette (dark until `applyCanvasTheme` says otherwise). */
export const COLORS: CanvasPalette = { ...PALETTES.dark };
