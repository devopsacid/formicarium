/**
 * Wire format 4 (ADR-006 section 11.3, protocol 5) is written by the encoder. Entrance records
 * are 7 words `x, y, layer, colony, nest, flags, moundCells` (`MAX_ENTRANCES` is 64; `flags` are
 * `EntranceFlag`: bit0 open, bit1 sealed, bit2 main; `nest` is the nest row, 255 = none).
 * Nest records keep 51 words; `widthPu` and `heightPu` are the section width and depth in pu,
 * `portalX` is the main entrance cell x in pu, `portalY` 0, and word 10 flags gain bit2 founding
 * and bit3 sealed (`NestWorldFlag`). Zone slots carry legacy rectangles only (count 0 for M2
 * nests; tags travel in `soil`). Header, piles and the order of the blocks are as in format 3.
 * Formats 3, 2 and 1 are still decoded; their entrances get `nest` = the nest row whose
 * `entrance` index names them (255 if none), `flags` = OPEN, plus MAIN for that nest's entrance,
 * and `moundCells` 0 (decision, ADR silent). The encoder fills the same defaults for an
 * `Entrance` without the three fields, so M1-era callers compile and round-trip unchanged.
 * `encodeWorldObjectsV3` writes format 3 for the frozen snapshot-v3 fixtures.
 *
 * World objects message: world size, nest entrances, food piles and nests. They are rows of sim
 * tables (ADR-003 section 3), not entities, so they travel outside the snapshot. The worker sends
 * the message after `ready` and again whenever its content changes (checked at the status rate,
 * 4 Hz), so pile amounts shrink on screen as ants carry food away.
 *
 * Wire format 3 (ADR-009 section 8.1, protocol 4) is written by the encoder. It differs from
 * format 2 only in content: `MAX_NESTS` is 16; piles are 8 words `x, y, layer, radiusPu, stockUg,
 * storeKind, capUg, food` (`storeKind` replaces `nutrient` with the same values 0 and 1, `food`
 * is the food index, 0 without a food table); nest word 10 is `flags` (bit0 active, bit1 mobile,
 * reserved) and zone kinds GRANARY 8, GARDEN 9 and WASTE 10 exist. Format 2 and 1 are still
 * decoded: format 2 gives `food` 0 and nest `flags` ACTIVE. In `FoodPile`, `nutrient` is kept as
 * the alias of `storeKind` for callers written against format 2: the encoder writes
 * `storeKind ?? nutrient ?? 0` and a decoded pile has both set to the same value.
 *
 * Wire format 2 (ADR-008 section i.5): Int32 little-endian words. Header 8 words: [0 format (2),
 * 1 widthPu, 2 heightPu, 3 entrance count, 4 pile count, 5 nest count, 6..7 reserved 0]; then, in
 * this order (the ADR names the blocks but not their order; decided here), entrances (x, y,
 * layer, colony), piles (x, y, layer, radiusPu, stockUg, nutrient, capUg) and nests (51 words:
 * layer, colony, entrance index, w, h, portalX, portalY, middenX, middenY, zoneCount, 0, then
 * 8 zones x kind, x0, y0, x1, y1). Positions and sizes are pu (1/256 cm); nest coordinates are in
 * the nest frame (origin top-left of the chamber, y down). Unused zone slots are zero.
 *
 * Format 1 (M0: piles of 5 words, no nests, `amount` in sim fixed point) is still decoded and
 * is upgraded: nutrient SUGAR, capUg = the amount, no nests. The encoder always writes format 2.
 * In `FoodPile`, `amount` is the stock in ug for format 2 (the ADR's `stockUg`); the name is kept
 * so M0 callers compile unchanged. `nutrient` and `capUg` are optional on input (defaults SUGAR
 * and `amount`) and always set on decoded values.
 */
export const MAX_ENTRANCES = 64;
export const MAX_FOOD_PILES = 64;
export const MAX_NESTS = 16;
export const MAX_NEST_ZONES = 8;
export const WORLD_OBJECTS_FORMAT = 4;
const HEADER_WORDS = 8;
const ENTRANCE_WORDS_V3 = 4;
const ENTRANCE_WORDS = 7;
const PILE_WORDS_V1 = 5;
const PILE_WORDS_V2 = 7;
const PILE_WORDS = 8;
export const NEST_ZONE_WORDS = 5;
export const NEST_WORDS = 11 + MAX_NEST_ZONES * NEST_ZONE_WORDS; // 51

/** Nest zone kinds (ADR-008 section b.1), fixed forever. 0 is "general" (not stored). */
export const ZoneKind = {
  GENERAL: 0,
  QUEEN: 1,
  BROOD: 2,
  STORE: 3,
  MIDDEN: 4,
  ENTRY: 5,
  PUPA: 6,
  GUARD: 7,
  /** Format 3. GARDEN and WASTE are reserved (1.2). */
  GRANARY: 8,
  GARDEN: 9,
  WASTE: 10,
  /** Format 4. Reserved for M3.8 (ADR-006 section 4.1). */
  WINTER: 11,
} as const;

/** Nest `flags` bits (format 3). */
export const NestWorldFlag = { ACTIVE: 1, MOBILE: 2, FOUNDING: 4, SEALED: 8 } as const;

/** Entrance `flags` bits (format 4). */
export const EntranceFlag = { OPEN: 1, SEALED: 2, MAIN: 4 } as const;
/** `Entrance.nest` value for an entrance that belongs to no nest row. */
export const ENTRANCE_NO_NEST = 255;
export type ZoneKind = (typeof ZoneKind)[keyof typeof ZoneKind];

export interface Entrance {
  x: number;
  y: number;
  layer: number;
  colony: number;
  /** Nest row (format 4); default: the nest naming this entrance, else `ENTRANCE_NO_NEST`. */
  nest?: number;
  /** `EntranceFlag` bits (format 4); default OPEN, plus MAIN for the entrance a nest names. */
  flags?: number;
  /** Mound cells built at this entrance (format 4); default 0. */
  moundCells?: number;
}
export interface FoodPile {
  x: number;
  y: number;
  layer: number;
  radiusPu: number;
  /** Stock: ug in format 2 (sim fixed point in format 1). */
  amount: number;
  /** `Nutrient` id (0 sugar, 1 prey); default 0. Alias of `storeKind` (see the header). */
  nutrient?: number;
  /** Store kind of the pile's stock (format 3; same values as `nutrient` for 0 and 1). */
  storeKind?: number;
  /** Food index (format 3; 0 default). */
  food?: number;
  /** Stock cap in ug; default `amount`. */
  capUg?: number;
}
export interface NestZone {
  kind: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
export interface Nest {
  layer: number;
  colony: number;
  /** Index into `entrances`. */
  entrance: number;
  widthPu: number;
  heightPu: number;
  portalX: number;
  portalY: number;
  /** Midden point, surface frame (pu). */
  middenX: number;
  middenY: number;
  zones: NestZone[];
  /** `NestWorldFlag` bits (format 3); default ACTIVE. */
  flags?: number;
}
export interface WorldObjects {
  widthPu: number;
  heightPu: number;
  entrances: Entrance[];
  piles: FoodPile[];
  /** Absent or empty in M0 worlds. */
  nests?: Nest[];
}
/** Decoded form: `nutrient`, `capUg` and `nests` are always present. */
export interface DecodedWorldObjects extends WorldObjects {
  entrances: (Entrance & { nest: number; flags: number; moundCells: number })[];
  piles: (FoodPile & { nutrient: number; capUg: number; storeKind: number; food: number })[];
  nests: (Nest & { flags: number })[];
}

function entranceDefaults(nests: readonly Nest[], index: number): { nest: number; flags: number } {
  for (let n = 0; n < nests.length; n++) {
    if ((nests[n] as Nest).entrance === index) {
      return { nest: n, flags: EntranceFlag.OPEN | EntranceFlag.MAIN };
    }
  }
  return { nest: ENTRANCE_NO_NEST, flags: EntranceFlag.OPEN };
}

/** Encode in the current format (4). */
export function encodeWorldObjects(world: WorldObjects): ArrayBuffer {
  return encodeFormat(world, 4);
}

/** Encode in format 3 (4-word entrances, at most 16): for the frozen snapshot-v3 fixtures. */
export function encodeWorldObjectsV3(world: WorldObjects): ArrayBuffer {
  return encodeFormat(world, 3);
}

function encodeFormat(world: WorldObjects, format: 3 | 4): ArrayBuffer {
  const entranceWords = format === 4 ? ENTRANCE_WORDS : ENTRANCE_WORDS_V3;
  const nests = world.nests ?? [];
  const ne = Math.min(world.entrances.length, format === 4 ? MAX_ENTRANCES : 16);
  const np = Math.min(world.piles.length, MAX_FOOD_PILES);
  const nn = Math.min(nests.length, MAX_NESTS);
  const words = new Int32Array(
    HEADER_WORDS + ne * entranceWords + np * PILE_WORDS + nn * NEST_WORDS,
  );
  words[0] = format;
  words[1] = world.widthPu;
  words[2] = world.heightPu;
  words[3] = ne;
  words[4] = np;
  words[5] = nn;
  let at = HEADER_WORDS;
  for (let i = 0; i < ne; i++) {
    const e = world.entrances[i] as Entrance;
    words[at++] = e.x;
    words[at++] = e.y;
    words[at++] = e.layer;
    words[at++] = e.colony;
    if (format === 4) {
      const d = entranceDefaults(nests, i);
      words[at++] = e.nest ?? d.nest;
      words[at++] = e.flags ?? d.flags;
      words[at++] = e.moundCells ?? 0;
    }
  }
  for (let i = 0; i < np; i++) {
    const p = world.piles[i] as FoodPile;
    words[at++] = p.x;
    words[at++] = p.y;
    words[at++] = p.layer;
    words[at++] = p.radiusPu;
    words[at++] = p.amount;
    words[at++] = p.storeKind ?? p.nutrient ?? 0;
    words[at++] = p.capUg ?? p.amount;
    words[at++] = p.food ?? 0;
  }
  for (let i = 0; i < nn; i++) {
    const n = nests[i] as Nest;
    const zc = Math.min(n.zones.length, MAX_NEST_ZONES);
    words[at++] = n.layer;
    words[at++] = n.colony;
    words[at++] = n.entrance;
    words[at++] = n.widthPu;
    words[at++] = n.heightPu;
    words[at++] = n.portalX;
    words[at++] = n.portalY;
    words[at++] = n.middenX;
    words[at++] = n.middenY;
    words[at++] = zc;
    words[at++] = n.flags ?? NestWorldFlag.ACTIVE;
    for (let z = 0; z < MAX_NEST_ZONES; z++) {
      const zone = z < zc ? (n.zones[z] as NestZone) : null;
      words[at++] = zone?.kind ?? 0;
      words[at++] = zone?.x0 ?? 0;
      words[at++] = zone?.y0 ?? 0;
      words[at++] = zone?.x1 ?? 0;
      words[at++] = zone?.y1 ?? 0;
    }
  }
  return words.buffer;
}

export function decodeWorldObjects(buffer: ArrayBuffer): DecodedWorldObjects {
  if (buffer.byteLength < HEADER_WORDS * 4 || buffer.byteLength % 4 !== 0) {
    throw new Error('bad world objects message');
  }
  const w = new Int32Array(buffer);
  const format = w[0] as number;
  const ne = w[3] as number;
  const np = w[4] as number;
  const nn = format === 1 ? 0 : (w[5] as number);
  const entranceWords = format === 4 ? ENTRANCE_WORDS : ENTRANCE_WORDS_V3;
  const pileWords = format === 1 ? PILE_WORDS_V1 : format === 2 ? PILE_WORDS_V2 : PILE_WORDS;
  if (
    (format !== 1 && format !== 2 && format !== 3 && format !== 4) ||
    ne < 0 ||
    np < 0 ||
    nn < 0 ||
    ne > (format === 4 ? MAX_ENTRANCES : 16) ||
    np > MAX_FOOD_PILES ||
    nn > MAX_NESTS ||
    w.length !== HEADER_WORDS + ne * entranceWords + np * pileWords + nn * NEST_WORDS
  ) {
    throw new Error('bad world objects message');
  }
  const entrances: DecodedWorldObjects['entrances'] = [];
  const piles: DecodedWorldObjects['piles'] = [];
  const nests: DecodedWorldObjects['nests'] = [];
  let at = HEADER_WORDS;
  const entranceStart = at;
  at += ne * entranceWords;
  for (let i = 0; i < np; i++) {
    const amount = w[at + 4] as number;
    piles.push({
      x: w[at] as number,
      y: w[at + 1] as number,
      layer: w[at + 2] as number,
      radiusPu: w[at + 3] as number,
      amount,
      nutrient: format === 1 ? 0 : (w[at + 5] as number),
      storeKind: format === 1 ? 0 : (w[at + 5] as number),
      capUg: format === 1 ? amount : (w[at + 6] as number),
      food: format >= 3 ? (w[at + 7] as number) : 0,
    });
    at += pileWords;
  }
  for (let i = 0; i < nn; i++) {
    const zc = w[at + 9] as number;
    if (zc < 0 || zc > MAX_NEST_ZONES) throw new Error('bad world objects message');
    const zones: NestZone[] = [];
    for (let z = 0; z < zc; z++) {
      const b = at + 11 + z * NEST_ZONE_WORDS;
      zones.push({
        kind: w[b] as number,
        x0: w[b + 1] as number,
        y0: w[b + 2] as number,
        x1: w[b + 3] as number,
        y1: w[b + 4] as number,
      });
    }
    nests.push({
      layer: w[at] as number,
      colony: w[at + 1] as number,
      entrance: w[at + 2] as number,
      widthPu: w[at + 3] as number,
      heightPu: w[at + 4] as number,
      portalX: w[at + 5] as number,
      portalY: w[at + 6] as number,
      middenX: w[at + 7] as number,
      middenY: w[at + 8] as number,
      zones,
      flags: format >= 3 ? (w[at + 10] as number) : NestWorldFlag.ACTIVE,
    });
    at += NEST_WORDS;
  }
  for (let i = 0; i < ne; i++) {
    const b = entranceStart + i * entranceWords;
    const d = entranceDefaults(nests, i);
    entrances.push({
      x: w[b] as number,
      y: w[b + 1] as number,
      layer: w[b + 2] as number,
      colony: w[b + 3] as number,
      nest: format === 4 ? (w[b + 4] as number) : d.nest,
      flags: format === 4 ? (w[b + 5] as number) : d.flags,
      moundCells: format === 4 ? (w[b + 6] as number) : 0,
    });
  }
  return { widthPu: w[1] as number, heightPu: w[2] as number, entrances, piles, nests };
}

/** Value comparison via the wire form (cheap: at most a few hundred bytes). */
export function worldObjectsEqual(a: WorldObjects, b: WorldObjects): boolean {
  const x = new Uint8Array(encodeWorldObjects(a));
  const y = new Uint8Array(encodeWorldObjects(b));
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}
