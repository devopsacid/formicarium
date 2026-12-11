/** Constants of the terrain layer (ADR-012 sections 2.1 and 2.6). */

/** Terrain cell = field cell, 2 cm = 512 pu: `tx = x >> 9`. */
export const TERRAIN_CELL_SHIFT = 9;
export const TERRAIN_CELL_PU = 512;
/** Environment cell = 16 cm = 8 x 8 terrain cells: `ex = x >> 12`. */
export const ENV_CELL_SHIFT = 12;
export const ENV_CELLS = 8;
/** Environment cell edge in pu (`1 << ENV_CELL_SHIFT`). */
export const ENV_CELL_PU = 4096;
/** Terrain cells per environment cell edge, as a shift. */
export const ENV_CELL_TERRAIN_SHIFT = 3;

/** Entity-key base of every terrain generation draw (cannot meet soil or pile keys). */
export const TERRAIN_KEY = 0x40000000;
/** Draw stages of the key `TERRAIN_KEY + stage * 2^24 + index` (ADR-012 2.6, G3, G9). */
export const TerrainStage = {
  RELIEF: 1,
  BASINS: 2,
  RULES: 3,
  STEPS: 6,
  VARIANT: 7,
} as const;
export const STAGE_SPAN = 0x1000000;

/** Feature kind ids (surfaces.json, fixed forever). */
export const Feature = {
  BARE: 0,
  SHORT_GRASS: 1,
  TALL_GRASS: 2,
  LEAF_LITTER: 3,
  NEEDLE_LITTER: 4,
  MOSS: 5,
  STONE: 6,
  GRAVEL: 7,
  SAND: 8,
  LOG: 9,
  ROOT: 10,
  PLANT: 11,
  PAVING: 12,
  CRACK: 13,
  WALL: 14,
  FLOOR: 15,
  WATER: 16,
  DRY_CRUST: 17,
  TRUNK: 18,
} as const;

/** Slots of every per-kind table (kind ids are 6 bits). */
export const FEATURE_SLOTS = 64;

/** Most objects the generator records (protocol `MAX_TERRAIN_OBJECTS`). */
export const MAX_TERRAIN_OBJECTS = 4096;
/** Words per object: kind, x, y, x2, y2, radiusPu, heightHq, variant. */
export const OBJECT_WORDS = 8;

/** The runoff pass runs on this tick modulo the environment period (ADR-012 2.4 item 5). */
export const RUNOFF_OFFSET_TICKS = 25;
/** Cadences per game hour (a cadence is 50 ticks, a game hour 300). */
export const CADENCES_PER_GAME_HOUR = 6;
/** Period of the stateless per-cadence amounts (`m = n % 6000`, addendum "S-TER pre-build rulings" 3). */
export const AMOUNT_PERIOD = 6000;
/** Milli-hq per mm (a hq is a quarter of a mm). */
export const MILLI_HQ_PER_MM = 4000;

/** Step of the rings of the nest-site search (`nearestSite`): 8 cm, in pu (256 pu per cm). */
export const NEAREST_SITE_RING_STEP_PU = 2048;
/** Step of the rings of the `nearKind` pile search (`piles.ts`): 8 cm, in pu. */
export const PILE_RING_STEP_PU = 2048;
