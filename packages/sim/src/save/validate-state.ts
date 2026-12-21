/**
 * `validateState` (ADR-007 section 4, step 5): the structural checks a loaded state must pass
 * before its hash is compared. A hash cannot tell a self-consistent but impossible state from a
 * real one (a file edited and re-hashed), so these catch the states the sim could not reach:
 * bad ids and layers, positions outside their layer or inside rock, negative amounts, nest rows
 * that disagree with their entrances, carried entities without a living carrier.
 */
import type { Colony } from '../scenario.ts';
import { MAX_ENTRANCES_PER_NEST } from '../world.ts';
import { MAX_ENTITY_GEN, Flag, Kind, idIndex, NO_NEST, idGen } from '../store.ts';
import { NO_ENTRANCE, ZONE_CELL_SHIFT } from '../nest.ts';
import { SOIL_HEADROOM } from '../soil.ts';
import { Carried } from '../tasks.ts';
import { validatePredators } from '../predators/validate.ts';

const MAX_AMOUNT = Number.MAX_SAFE_INTEGER;

/** The first problem of the colony's state as a short message, or null when it is consistent. */
export function validateState(colony: Colony): string | null {
  const { sim, tables, nests } = colony;
  const ants = sim.world.ants;
  const c = ants.cols;
  const shift = ZONE_CELL_SHIFT;
  const soil = nests.soil;

  if (ants.hwm > ants.capacity) return 'hwm is over the capacity';
  let live = 0;
  for (let i = 0; i < ants.hwm; i++) {
    const flags = c.flags[i] as number;
    if ((flags & Flag.ALIVE) === 0) continue;
    live++;
    const gen = c.gen[i] as number;
    if (gen < 1 || gen > MAX_ENTITY_GEN) return `entity ${i}: generation ${gen} is out of range`;
    const kind = c.kind[i] as number;
    if (kind === Kind.NONE || kind > Kind.CORPSE) return `entity ${i}: bad kind ${kind}`;
    const layer = c.layer[i] as number;
    const x = c.posX[i] as number;
    const y = c.posY[i] as number;
    if (layer === 0) {
      if (x < 0 || y < 0 || x >= tables.widthPu || y >= tables.heightPu)
        return `entity ${i}: position is outside the surface`;
    } else {
      const nest = nests.nestOfLayer(layer);
      if (nest < 0) return `entity ${i}: layer ${layer} is not a nest layer`;
      if (nests.active[nest] === 0)
        return `entity ${i}: layer ${layer} belongs to an inactive nest`;
      const cx = x >> shift;
      const cy = y >> shift;
      if (
        x < 0 ||
        cx >= (nests.sectionW[nest] as number) ||
        cy < -SOIL_HEADROOM ||
        cy >= (nests.sectionD[nest] as number)
      )
        return `entity ${i}: position is outside nest ${nest}`;
      if (soil.soil(nest)[(cy + SOIL_HEADROOM) * soil.stride + cx] !== 0)
        return `entity ${i}: position is inside rock of nest ${nest}`;
    }
    const nestCol = c.nest[i] as number;
    if (nestCol !== NO_NEST && nestCol >= nests.count) return `entity ${i}: bad nest ${nestCol}`;
    if ((flags & Flag.DYING) !== 0) return `entity ${i}: dying at a tick boundary`;
    if ((flags & Flag.CARRIED) !== 0) {
      if (kind !== Kind.CORPSE && kind !== Kind.BROOD)
        return `entity ${i}: carried but neither a corpse nor brood`;
      // a carried item holds its carrier's id in `taskTarget` (undertaker and nurse claims)
      const itemId = ants.idOf(i);
      const carrierId = c.taskTarget[i] as number;
      const carrier = idIndex(carrierId);
      if (carrier >= ants.hwm || !ants.isAlive(carrierId) || idGen(carrierId) !== c.gen[carrier])
        return `entity ${i}: carried by an entity that is not alive`;
      if (kind === Kind.BROOD) {
        // the nurse holds the item both ways: `carriedAmount` is the item's id (ADR-006 10.3)
        if (
          c.kind[carrier] !== Kind.WORKER ||
          c.carriedType[carrier] !== Carried.BROOD ||
          c.carriedAmount[carrier] !== itemId ||
          c.taskTarget[carrier] !== itemId
        )
          return `entity ${i}: carried brood that its carrier does not hold`;
      }
    }
    const carriedType = c.carriedType[i] as number;
    if (carriedType > Carried.SOIL) return `entity ${i}: bad carried type ${carriedType}`;
  }
  if (live !== ants.liveCount)
    return `live count ${ants.liveCount} disagrees with the flags (${live})`;

  for (let p = 0; p < tables.pileCount; p++) {
    const stock = tables.pileStock[p] as number;
    if (!(stock >= 0 && stock <= MAX_AMOUNT)) return `pile ${p}: stock is out of range`;
  }
  for (let n = 0; n < nests.count; n++) {
    for (const store of [nests.storeSugar, nests.storePrey]) {
      const v = store[n] as number;
      if (!(v >= 0 && v <= MAX_AMOUNT) || !Number.isInteger(v))
        return `nest ${n}: store is out of range`;
    }
    for (let k = 0; k < MAX_ENTRANCES_PER_NEST; k++) {
      const e = nests.entranceList[n * MAX_ENTRANCES_PER_NEST + k] as number;
      if (e === NO_ENTRANCE) continue;
      if (e >= tables.entranceCount || tables.entranceNest[e] !== n)
        return `nest ${n}: entrance ${e} is not an entrance of this nest`;
    }
  }
  for (let e = 0; e < tables.entranceCount; e++) {
    const n = tables.entranceNest[e] as number;
    if (n !== 255 && n >= nests.count) return `entrance ${e}: bad nest ${n}`;
  }
  return validatePredators(colony);
}
