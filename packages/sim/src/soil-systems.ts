/**
 * Installation of the M2-G systems on a living colony with a soil block (ADR-006 sections 7, 9):
 * the moisture class, collapse and its triggers (rain and vibration events). Called once from
 * `installLivingSystems`; legacy scenarios have no rain clock and never get here.
 */
import { DeathCause } from '@formicarium/protocol';
import { CollapseSystem } from './collapse.ts';
import { Moisture } from './climate.ts';
import { Field } from './flowfield.ts';
import { DigSystem } from './dig.ts';
import { FoundingSystem, foundingSection } from './founding.ts';
import { NestMode } from './runtime/scenario.ts';
import type { NestWalker } from './nest-walk.ts';
import type { Colony } from './scenario.ts';
import { SoilMoisture, WaterSystem } from './water.ts';

export function installSoilSystems(c: Colony, walker: NestWalker): void {
  const living = c.living;
  const rt = c.runtime;
  const rain = living?.rain ?? null;
  if (living === null || rt === null || rain === null || c.nav === null) return;
  const nav = c.nav;
  const nests = c.nests;
  const tuning = rt.tuning.nest;
  const nestM2 = rt.scenario.nestM2;
  const baseClass =
    nestM2 !== null && nestM2.soil.moistureBaseQ8 < tuning.collapse.moistThresholdQ8
      ? Moisture.DRY
      : Moisture.MOIST;
  const moisture = new SoilMoisture({
    nests,
    rain,
    wetDepthCells: tuning.collapse.rainWetDepthCells,
    baseClass,
    exitCost: (row, cx, cy) => nav.fields.cost(row, Field.EXIT, cx, cy),
  });
  const death = c.death;
  let dig: DigSystem | null = null;
  const species = rt.species[rt.scenario.speciesIndex];
  const collapse = new CollapseSystem({
    nests,
    materials: rt.materials,
    moisture,
    ceilingSpanQ8: species === undefined ? 256 : species.ceilingSpanQ8,
    vibrationSpanQ8: tuning.collapse.vibrationSpanQ8,
    ants: c.sim.world.ants,
    bury: (i) => {
      // the corpse of a buried adult is under the debris: it is removed, not left inside rock
      death?.die(i, DeathCause.BURIED);
      c.sim.world.ants.kill(i);
    },
  });
  living.collapse = collapse;
  living.moisture = moisture;
  const nestsM2 = rt.scenario.nestM2;
  const water = new WaterSystem({
    nests,
    nav,
    materials: rt.materials,
    rain,
    tuning: tuning.water,
    envPeriodTicks: tuning.climate.environmentPeriodTicks,
    physiologyPeriodTicks: rt.tuning.colony.physiologyPeriodTicks,
    baseGroundwaterPu: nestsM2 === null ? 0 : nestsM2.soil.groundwaterDepth * 256,
    ants: c.sim.world.ants,
    drown: (i) => void death?.die(i, DeathCause.DROWNING),
    ...(c.terrain === null ? {} : { puddles: c.terrain }),
  });
  living.water = water;
  c.sim.register('physiology', water);
  const allocation = c.allocation;
  const tasks = c.tasks;
  if (allocation !== null && tasks !== null) {
    dig = new DigSystem({
      ants: c.sim.world.ants,
      nests,
      nav,
      registry: tasks,
      rt,
      walker,
      moisture,
      collapse,
      entranceRadiusPu: c.tuning.ant.entranceRadiusPu,
      book: living.book,
    });
    c.sim.register('colony', dig);
    living.dig = dig;
    allocation.dig = dig;
    c.sim.setIntentHandler('blueprint', (intent) => void dig?.applyBlueprint(intent));
    // a carrier's grain goes back on the mound whatever kills it (every caller reaches `die` by property)
    if (death !== null) {
      const die = death.die.bind(death);
      death.die = (i, cause) => {
        dig?.release(i);
        return die(i, cause);
      };
    }
  }
  if (dig !== null && death !== null && nestM2 !== null && nestM2.mode === NestMode.FOUNDING) {
    // M2-F: the founding phase of every colony of a founding scenario (ADR-006 section 8)
    const founding = new FoundingSystem({
      ants: c.sim.world.ants,
      rt,
      nests,
      ledger: living.ledger,
      brood: living.brood,
      dig,
      seed: c.sim.world.seed,
      die: (i, cause) => death.die(i, cause),
      clock: () => c.sim.nextTick,
      terrain: c.terrain,
    });
    living.founding = founding;
    c.sim.registerHashSection(foundingSection(founding.ledger));
    c.sim.register('physiology', founding);
    living.queen.foundingGate = founding;
    living.physiology.queenRestScaleQ8 = founding.restScaleQ8;
    living.physiology.naniticRest = founding.naniticRest();
    c.sim.setIntentHandler('nestSite', (intent) => void founding.applyNestSite(intent));
    // the cause of the last death is the cause the run ends with
    const die = death.die.bind(death);
    death.die = (i, cause) => {
      const gone = die(i, cause);
      if (gone) founding.noteDeath(i, cause);
      return gone;
    };
  }
  const events = c.events;
  if (events !== null) {
    events.onRainStart = (t) => void collapse.triggerAll(t);
    events.onRainCheck = (t) => void collapse.triggerAll(t);
    events.onVibration = (nest, t) => void collapse.trigger(nest, t, true);
  }
}
