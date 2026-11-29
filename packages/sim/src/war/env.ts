/** What the war systems share: columns, world tables, fields, hash and the war state. */
import type { FieldSet } from '../fields.ts';
import type { LayeredSpatialHash } from '../spatial-hash.ts';
import type { AntColumns, AntStore } from '../store.ts';
import type { ColonyStats, WorldTables } from '../world.ts';
import type { RuntimeTuning } from '../runtime/tuning.ts';
import type { WarRuntime } from './runtime.ts';
import type { WarState } from './state.ts';

export const ID_SCALE = 262_144; // 2^18, see makeId

export interface WarEnv {
  readonly ants: AntStore;
  readonly cols: AntColumns;
  readonly hash: LayeredSpatialHash;
  readonly fields: FieldSet;
  readonly tables: WorldTables;
  readonly stats: ColonyStats;
  readonly tuning: RuntimeTuning;
  readonly rt: WarRuntime;
  readonly state: WarState;
  /** Field index per colony of Home, Alarm and NoEntry (-1 when absent). */
  readonly homeField: Int32Array;
  readonly alarmField: Int32Array;
  readonly noEntryField: Int32Array;
  /** First entrance index of each colony. */
  readonly colonyEntrance: Int32Array;
  readonly seed: number;
}
