/**
 * World objects message (protocol 2): world size, nest entrances and food piles. They are rows
 * of sim tables (ADR-003 section 3), not entities, so they travel outside the snapshot. The
 * worker sends the message after `ready` and again whenever its content changes (checked at
 * the status rate, 4 Hz), so pile amounts shrink on screen as ants carry food away.
 *
 * Wire format: Int32 little-endian words. Header 8 words: [0 format (1), 1 widthPu, 2 heightPu,
 * 3 entrance count, 4 pile count, 5..7 reserved]; then entrances (x, y, layer, colony) and
 * piles (x, y, layer, radiusPu, amount). Positions and sizes in pu (1/256 cm); `amount` is the
 * sim's fixed-point amount (only ratios matter to the renderer).
 */
export const MAX_ENTRANCES = 16;
export const MAX_FOOD_PILES = 64;
export const WORLD_OBJECTS_FORMAT = 1;
const HEADER_WORDS = 8;
const ENTRANCE_WORDS = 4;
const PILE_WORDS = 5;

export interface Entrance {
  x: number;
  y: number;
  layer: number;
  colony: number;
}
export interface FoodPile {
  x: number;
  y: number;
  layer: number;
  radiusPu: number;
  amount: number;
}
export interface WorldObjects {
  widthPu: number;
  heightPu: number;
  entrances: Entrance[];
  piles: FoodPile[];
}

export function encodeWorldObjects(world: WorldObjects): ArrayBuffer {
  const ne = Math.min(world.entrances.length, MAX_ENTRANCES);
  const np = Math.min(world.piles.length, MAX_FOOD_PILES);
  const words = new Int32Array(HEADER_WORDS + ne * ENTRANCE_WORDS + np * PILE_WORDS);
  words[0] = WORLD_OBJECTS_FORMAT;
  words[1] = world.widthPu;
  words[2] = world.heightPu;
  words[3] = ne;
  words[4] = np;
  let at = HEADER_WORDS;
  for (let i = 0; i < ne; i++) {
    const e = world.entrances[i] as Entrance;
    words[at++] = e.x;
    words[at++] = e.y;
    words[at++] = e.layer;
    words[at++] = e.colony;
  }
  for (let i = 0; i < np; i++) {
    const p = world.piles[i] as FoodPile;
    words[at++] = p.x;
    words[at++] = p.y;
    words[at++] = p.layer;
    words[at++] = p.radiusPu;
    words[at++] = p.amount;
  }
  return words.buffer;
}

export function decodeWorldObjects(buffer: ArrayBuffer): WorldObjects {
  if (buffer.byteLength < HEADER_WORDS * 4 || buffer.byteLength % 4 !== 0) {
    throw new Error('bad world objects message');
  }
  const w = new Int32Array(buffer);
  const ne = w[3] as number;
  const np = w[4] as number;
  if (
    w[0] !== WORLD_OBJECTS_FORMAT ||
    ne < 0 ||
    np < 0 ||
    ne > MAX_ENTRANCES ||
    np > MAX_FOOD_PILES ||
    w.length !== HEADER_WORDS + ne * ENTRANCE_WORDS + np * PILE_WORDS
  ) {
    throw new Error('bad world objects message');
  }
  const entrances: Entrance[] = [];
  const piles: FoodPile[] = [];
  let at = HEADER_WORDS;
  for (let i = 0; i < ne; i++) {
    entrances.push({
      x: w[at] as number,
      y: w[at + 1] as number,
      layer: w[at + 2] as number,
      colony: w[at + 3] as number,
    });
    at += ENTRANCE_WORDS;
  }
  for (let i = 0; i < np; i++) {
    piles.push({
      x: w[at] as number,
      y: w[at + 1] as number,
      layer: w[at + 2] as number,
      radiusPu: w[at + 3] as number,
      amount: w[at + 4] as number,
    });
    at += PILE_WORDS;
  }
  return { widthPu: w[1] as number, heightPu: w[2] as number, entrances, piles };
}

/** Value comparison via the wire form (cheap: at most a few hundred bytes). */
export function worldObjectsEqual(a: WorldObjects, b: WorldObjects): boolean {
  const x = new Uint8Array(encodeWorldObjects(a));
  const y = new Uint8Array(encodeWorldObjects(b));
  if (x.length !== y.length) return false;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}
