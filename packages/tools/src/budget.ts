/**
 * `fm budget`: the food and forager balance of a living scenario (ADR-008 a.4, ADR-005 section 10).
 *
 * For several colony sizes it computes the sugar and prey a fed colony eats per game day (the
 * N5.3 table, with the brood pipeline of a colony growing at `colony.budget.growthRatePerGameDay`),
 * turns that into trips at the load of the scenario (real load x k) and into the foragers those
 * trips need at the trip time of the scenario's geometry. It fails when the forager share needed
 * exceeds the share of workers that are old enough to forage and not idle:
 *
 *     foragersNeeded / workers <= share older than forageBiasStart x (1 - idle share)
 */
import { DATA_FILES, type DataFiles, type ScenarioDef, type SpeciesDef } from '@formicarium/data';
import { TICKS_PER_DAY, timeBasis } from '@formicarium/sim';

export interface NutrientTrip {
  /** Mean load multiplier of the foods the scenario's piles of this nutrient hold. */
  k: number;
  /** Load per trip, ug: real load x k. */
  loadUg: number;
  piles: number;
  /** Mean distance from the entrance to the edge of those piles, cm. */
  meanDistanceCm: number;
  tripSeconds: number;
  tripsPerForagerPerGameDay: number;
  /** Renewal of those piles, ug per game day (informational). */
  supplyUgPerGameDay: number;
}

export interface BudgetRow {
  workers: number;
  larvae: number;
  eggsPerGameDay: number;
  sugarUgPerGameDay: number;
  preyUgPerGameDay: number;
  sugarTrips: number;
  preyTrips: number;
  foragersNeeded: number;
  neededShare: number;
  availableShare: number;
  /** Colonies below `budget.gatedFromWorkersCount` are reported, not gated. */
  gated: boolean;
  ok: boolean;
}

export interface BudgetReport {
  scenario: string;
  species: string;
  sugar: NutrientTrip;
  prey: NutrientTrip;
  rows: BudgetRow[];
  ok: boolean;
}

export function livingScenarioIds(files: DataFiles = DATA_FILES): string[] {
  return files.scenarios.filter((s) => s.colonyModel === 'living').map((s) => s.id);
}

function nutrientTrip(
  files: DataFiles,
  s: ScenarioDef,
  sp: SpeciesDef,
  nutrient: 'sugar' | 'prey',
): NutrientTrip {
  const t = files.tuning.colony;
  const piles = (s.piles ?? []).filter((p) => files.foods.foods[p.food].nutrient === nutrient);
  const e = s.entrances[0];
  if (e === undefined) throw new Error(`scenario(${s.id}): no entrance`);
  const ks = piles.map((p) => t.loadMultiplier[`${p.food}Ratio` as keyof typeof t.loadMultiplier]);
  const k = piles.length === 0 ? 1 : ks.reduce((a, b) => a + b, 0) / piles.length;
  const realLoad =
    nutrient === 'sugar' ? sp.castes.worker.sugarLoadUgSugar : sp.castes.worker.preyLoadUgPrey;
  const meanDistanceCm =
    piles.length === 0
      ? 0
      : piles.reduce(
          (a, p) => a + Math.max(0, Math.hypot(p.xCm - e.xCm, p.yCm - e.yCm) - p.radiusCm),
          0,
        ) / piles.length;
  const tripSeconds =
    (2 * meanDistanceCm * t.budget.tortuosityRatio) / sp.castes.worker.speedCmS +
    t.sourceFeedS +
    t.budget.unloadS +
    t.budget.searchLossS;
  return {
    k,
    loadUg: realLoad * k,
    piles: piles.length,
    meanDistanceCm,
    tripSeconds,
    tripsPerForagerPerGameDay: piles.length === 0 ? 0 : TICKS_PER_DAY / 10 / tripSeconds,
    supplyUgPerGameDay: piles.reduce((a, p) => a + (p.renewUgPerGameDay ?? 0), 0),
  };
}

export function computeBudget(
  files: DataFiles,
  scenarioId: string,
  sizes?: readonly number[],
): BudgetReport {
  const s = files.scenarios.find((x) => x.id === scenarioId);
  if (s === undefined) throw new Error(`unknown scenario ${scenarioId}`);
  if (s.colonyModel !== 'living') throw new Error(`scenario ${scenarioId} is not a living colony`);
  const sp = files.species.find((x) => x.id === s.species);
  if (sp === undefined) throw new Error(`scenario ${scenarioId}: unknown species`);
  const t = files.tuning.colony;
  const Y = timeBasis().daysPerYear;
  const realToGame = 365 / Y; // life-history rate: per real day -> per game day
  const gameDays = (realDays: number): number => (realDays * Y) / 365;
  const q = sp.castes.queen;
  const b = sp.brood;
  const growth = t.budget.growthRatePerGameDay;
  const eggGd = gameDays(b.eggDurationRealDays);
  const larvaGd = gameDays(b.larvaDurationRealDays);
  // Larvae present per egg laid per game day, for eggs laid at a rate growing as e^(growth x t).
  const larvaePerEggRate =
    growth === 0
      ? larvaGd
      : (Math.exp(-growth * eggGd) - Math.exp(-growth * (eggGd + larvaGd))) / growth;
  const proteinPerEggGameUg = (q.proteinPerEggUgPrey * Y) / 365;
  const larvaSugarPerDay = b.larvaSugarPerWorkerRaisedRealUgSugar / b.larvaDurationRealDays;
  const larvaPreyPerDay = b.proteinPerWorkerRaisedRealUgPrey / b.larvaDurationRealDays;
  // Share of workers older than the forager age, in a colony growing exponentially.
  const growthPerRealDay = growth * (Y / 365);
  const olderShare = Math.exp(-growthPerRealDay * sp.castes.worker.forageBiasStartRealDays);
  const availableShare = olderShare * (1 - t.budget.idleShareTargetFraction);

  const sugar = nutrientTrip(files, s, sp, 'sugar');
  const prey = nutrientTrip(files, s, sp, 'prey');
  const target = Math.floor(s.capacityAnts / 2.5);
  const list = [...(sizes ?? [10, 100, 300, 1000, target])];
  if (sizes === undefined) list.sort((x, y) => x - y);

  const rows: BudgetRow[] = [...new Set(list)].map((workers) => {
    const eggsPerGameDay =
      Math.min(
        q.eggMaxRatePerRealDay,
        q.eggBaseRatePerRealDay + q.eggsPerWorkerPerRealDay * workers,
      ) * realToGame;
    const larvae = eggsPerGameDay * larvaePerEggRate;
    const sugarUgPerGameDay =
      workers * t.budget.avgMetabolismUgSugarPerRealDay +
      q.metabolismRestUgSugarPerRealDay +
      larvae * larvaSugarPerDay;
    const preyUgPerGameDay = larvae * larvaPreyPerDay + eggsPerGameDay * proteinPerEggGameUg;
    const sugarTrips = sugarUgPerGameDay / sugar.loadUg;
    const preyTrips = preyUgPerGameDay / prey.loadUg;
    const foragersNeeded =
      (sugar.tripsPerForagerPerGameDay === 0
        ? Infinity
        : sugarTrips / sugar.tripsPerForagerPerGameDay) +
      (prey.tripsPerForagerPerGameDay === 0
        ? Infinity
        : preyTrips / prey.tripsPerForagerPerGameDay);
    const neededShare = foragersNeeded / workers;
    const gated = workers >= t.budget.gatedFromWorkersCount;
    return {
      workers,
      larvae,
      eggsPerGameDay,
      sugarUgPerGameDay,
      preyUgPerGameDay,
      sugarTrips,
      preyTrips,
      foragersNeeded,
      neededShare,
      availableShare,
      gated,
      ok: !gated || neededShare <= availableShare,
    };
  });
  return {
    scenario: s.id,
    species: sp.id,
    sugar,
    prey,
    rows,
    ok: rows.every((r) => r.ok),
  };
}

const f1 = (v: number): string => (Number.isFinite(v) ? v.toFixed(1) : 'inf');
const pct = (v: number): string => (Number.isFinite(v) ? `${(v * 100).toFixed(1)}%` : 'inf');

export function formatBudget(r: BudgetReport): string {
  const out: string[] = [];
  out.push(`scenario ${r.scenario} (${r.species}): ${r.ok ? 'OK' : 'FAIL'}`);
  for (const [name, n] of [['sugar', r.sugar] as const, ['prey', r.prey] as const])
    out.push(
      `  ${name}: k=${n.k} load ${f1(n.loadUg)} ug, ${n.piles} piles at ${f1(n.meanDistanceCm)} cm, trip ${f1(n.tripSeconds)} s = ${f1(n.tripsPerForagerPerGameDay)} trips per forager per game day, supply ${f1(n.supplyUgPerGameDay / 1000)} mg per game day`,
    );
  out.push(
    '  workers  larvae  eggs/gd  sugar mg  prey mg  sugarTrips  preyTrips  foragers  needed  available',
  );
  for (const x of r.rows)
    out.push(
      `  ${String(x.workers).padStart(7)}  ${f1(x.larvae).padStart(6)}  ${f1(x.eggsPerGameDay).padStart(7)}  ${f1(x.sugarUgPerGameDay / 1000).padStart(8)}  ${f1(x.preyUgPerGameDay / 1000).padStart(7)}  ${f1(x.sugarTrips).padStart(10)}  ${f1(x.preyTrips).padStart(9)}  ${f1(x.foragersNeeded).padStart(8)}  ${pct(x.neededShare).padStart(6)}  ${pct(x.availableShare).padStart(9)}${x.gated ? (x.ok ? '' : '  FAIL') : '  (below gate, reported)'}`,
    );
  return out.join('\n');
}

/** `fm budget [scenario]`: every living scenario, or one. Exit 0 ok, 1 a budget fails, 2 bad input. */
export function budgetCommand(
  args: readonly string[],
  files: DataFiles = DATA_FILES,
): { code: number; lines: string[] } {
  const living = livingScenarioIds(files);
  // the bench scenario is a size for the tick benchmark, not a colony to balance
  const ids = args.length === 0 ? living.filter((id) => !id.startsWith('bench-')) : [...args];
  const lines: string[] = [];
  let code = 0;
  for (const id of ids) {
    if (!living.includes(id)) {
      lines.push(`not a living scenario: ${id} (living: ${living.join(', ')})`);
      return { code: 2, lines };
    }
    const r = computeBudget(files, id);
    lines.push(formatBudget(r));
    if (!r.ok) code = 1;
  }
  return { code, lines };
}
