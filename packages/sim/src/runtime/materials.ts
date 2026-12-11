/**
 * `materials.json` converted once at load (ADR-005 section 5, ADR-006 section 3.1): flat typed
 * arrays indexed by the material id of the soil byte (16 slots; ids 9-15 are reserved and inert).
 * Names carry the runtime unit.
 */
import {
  MATERIAL_NAMES,
  type MaterialDef,
  type MaterialsDef,
  type MaterialsEnvDef,
} from '@formicarium/data';
import { behaviourTicksOf, dielPerUpdatePerDay, q8 } from './convert.ts';

const SLOTS = 16;
const PU_PER_CM = 256;

export interface RuntimeMaterials {
  /** Ticks for one worker to loosen one grain at the reference size and temperature; 0 = nobody digs it. */
  grainDigTicks: Int32Array;
  /** Dig time factor (256 = x1) at `id * 3 + moisture` (0 dry, 1 moist, 2 wet). */
  digFactorQ8: Int32Array;
  /** Stable ceiling spans in cells, per moisture class. */
  spanDryCells: Uint8Array;
  spanMoistCells: Uint8Array;
  spanWetCells: Uint8Array;
  /** Groundwater recession and perched-water clearing, pu per climate update. */
  drainagePuPerUpdate: Int32Array;
  /** Heat store relative to topsoil, Q8. */
  heatStoreQ8: Int32Array;
  diggable: Uint8Array;
  passableWhenDug: Uint8Array;
  anchor: Uint8Array;
}

export function loadMaterials(
  m: MaterialsDef,
  envPeriodTicks: number,
  /** THATCH 9, LOESS 10 and GRAVEL 11, merged in for biome scenarios only (ADR-012 G8). */
  env?: MaterialsEnvDef,
): RuntimeMaterials {
  const out: RuntimeMaterials = {
    grainDigTicks: new Int32Array(SLOTS),
    digFactorQ8: new Int32Array(SLOTS * 3),
    spanDryCells: new Uint8Array(SLOTS),
    spanMoistCells: new Uint8Array(SLOTS),
    spanWetCells: new Uint8Array(SLOTS),
    drainagePuPerUpdate: new Int32Array(SLOTS),
    heatStoreQ8: new Int32Array(SLOTS),
    diggable: new Uint8Array(SLOTS),
    passableWhenDug: new Uint8Array(SLOTS),
    anchor: new Uint8Array(SLOTS),
  };
  const rows: [string, MaterialDef][] = MATERIAL_NAMES.map((n) => [n, m.materials[n]]);
  if (env !== undefined)
    for (const n of ['thatch', 'loess', 'gravel'] as const) rows.push([n, env.materials[n]]);
  for (const [name, x] of rows) {
    const id = x.materialId;
    const path = `materials.${name}`;
    out.grainDigTicks[id] =
      x.grainDigS === 0 ? 0 : behaviourTicksOf(`${path}.grainDigS`, x.grainDigS);
    out.digFactorQ8[id * 3] = x.moistureDigFactorDryQ8;
    out.digFactorQ8[id * 3 + 1] = x.moistureDigFactorMoistQ8;
    out.digFactorQ8[id * 3 + 2] = x.moistureDigFactorWetQ8;
    out.spanDryCells[id] = x.spanDryCm;
    out.spanMoistCells[id] = x.spanMoistCm;
    out.spanWetCells[id] = x.spanWetCm;
    out.drainagePuPerUpdate[id] = dielPerUpdatePerDay(
      x.drainageCmPerGameDay,
      PU_PER_CM,
      envPeriodTicks,
    );
    out.heatStoreQ8[id] = q8(x.heatStoreRatio);
    out.diggable[id] = x.diggableFlag ? 1 : 0;
    out.passableWhenDug[id] = x.passableWhenDugFlag ? 1 : 0;
    out.anchor[id] = x.anchorFlag ? 1 : 0;
  }
  return out;
}
