/** `validateState` of the ANIMALS section (ADR-015 section 2.5): states the sim cannot reach. */
import { AnimalKind, BirdState, PredatorState } from '@formicarium/protocol';
import type { Colony } from '../scenario.ts';
import { AnimalFlag, ANIMAL_CAPACITY } from './store.ts';
import { BirdWord } from './world.ts';

export function validatePredators(colony: Colony): string | null {
  const p = colony.predators;
  if (p === null) return null;
  const a = p.animals.cols;
  if (p.animals.hwm > ANIMAL_CAPACITY) return 'animal hwm is over the capacity';
  const w = colony.tables.widthPu;
  const h = colony.tables.heightPu;
  for (let i = 0; i < p.animals.hwm; i++) {
    const f = a.flags[i] as number;
    if ((f & AnimalFlag.ALIVE) === 0) continue;
    const kind = a.kind[i] as number;
    if (kind < AnimalKind.WOLF_SPIDER || kind > AnimalKind.BIRD || p.rt.byKind[kind] === undefined)
      return `animal ${i}: bad kind ${kind}`;
    if (kind === AnimalKind.BIRD) return `animal ${i}: a bird is an event, not an animal`;
    if ((a.state[i] as number) > PredatorState.HIDE) return `animal ${i}: bad state ${a.state[i]}`;
    const x = a.posX[i] as number;
    const y = a.posY[i] as number;
    if (x < 0 || y < 0 || x >= w || y >= h) return `animal ${i}: position is outside the surface`;
    if (a.layer[i] !== 0) return `animal ${i}: not on the surface`;
  }
  const b = p.world.bird;
  const st = b[BirdWord.STATE] as number;
  if (st < BirdState.NONE || st > BirdState.LEAVING) return `bird state ${st} is out of range`;
  if (st !== BirdState.NONE) {
    const x = b[BirdWord.X] as number;
    const y = b[BirdWord.Y] as number;
    if (x < 0 || y < 0 || x >= w || y >= h) return 'bird disc is outside the surface';
  }
  for (let c = 0; c < p.world.budget.length; c++)
    if ((p.world.budget[c] as number) < -2000) return `colony ${c}: kill budget below the overdraw`;
  return null;
}
