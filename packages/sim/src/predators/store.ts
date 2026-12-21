/**
 * The animal store (ADR-015 section 1.2): a second `ColumnStore` (storeId 1) with its own
 * registry. Version 1 of the ANIMALS section. Append-only; the order is the hash order.
 */
import { ColumnStore } from '../store.ts';

/** Rows of the animal block of a snapshot, and so the capacity of the store (a format bound). */
export const ANIMAL_CAPACITY = 64;

/** Animal `flags` bits. */
export const AnimalFlag = { ALIVE: 1, DYING: 2, PLACED: 4 } as const;

/**
 * The first columns of a `ColumnStore` registry are its core columns (`gen`, `flags`, `kind`,
 * `nextStepTick`, `posX`, `posY`, `layer`, `heading`, `speed`, `colony`, `nest`); the three the
 * animals do not use are scratch (not hashed, not saved).
 */
export const ANIMAL_COLUMNS = [
  { name: 'gen', type: 'u16' },
  { name: 'flags', type: 'u8' },
  { name: 'kind', type: 'u8' },
  { name: 'state', type: 'u8' },
  { name: 'posX', type: 'i32' },
  { name: 'posY', type: 'i32' },
  { name: 'layer', type: 'u8' },
  { name: 'heading', type: 'u16' },
  { name: 'speed', type: 'u16' },
  /** Ticks left in HANDLE, AMBUSH, AREA_SEARCH, HIDE; the wake-up wait of SHELTER is not stored. */
  { name: 'timer', type: 'u16' },
  { name: 'cooldown', type: 'u16' },
  /** Full ant id (with generation) of the stalked prey, 0 = none. */
  { name: 'target', type: 'u32' },
  /** The anchor: the spawn or drop point, re-chosen at the start of each active period. */
  { name: 'homeX', type: 'i32' },
  { name: 'homeY', type: 'i32' },
  /** A goal point: the wolf spider's relocation target, the beetle's kill site. */
  { name: 'siteX', type: 'i32' },
  { name: 'siteY', type: 'i32' },
  { name: 'kills', type: 'u16' },
  { name: 'killsToday', type: 'u8' },
  { name: 'bornTick', type: 'u32' },
  { name: 'nextStepTick', type: 'u32', scratch: true },
  { name: 'colony', type: 'u8', scratch: true },
  { name: 'nest', type: 'u8', scratch: true },
] as const;

export type AnimalStore = ColumnStore<typeof ANIMAL_COLUMNS>;
export type AnimalColumns = AnimalStore['cols'];

/** The ANIMALS section's `version` (the registry version). */
export const ANIMAL_REGISTRY_VERSION = 1;

export function createAnimalStore(): AnimalStore {
  return new ColumnStore(ANIMAL_COLUMNS, ANIMAL_CAPACITY, { spawnQueueCapacity: ANIMAL_CAPACITY });
}
