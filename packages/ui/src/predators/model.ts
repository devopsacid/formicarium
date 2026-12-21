/**
 * Predator UI logic with no DOM (ADR-015 section 9 and addendum I): the kinds the tool offers,
 * when the tool is usable, the refusal texts, daylight, the text of the inspect card of an animal
 * and the hit test that picks one. Reads the snapshot's animal block and the predator panel
 * through the protocol only.
 */
import {
  ANIMAL_ROWS,
  ANIMAL_ROW_WORDS,
  AnimalKind,
  AnimalRowFlag,
  BirdState,
  PU_PER_CM,
  PlaceRefusal,
  TICKS_PER_DAY,
  readAnimalRow,
  type AnimalRow,
  type PredatorPanel,
} from '@formicarium/protocol';
import { en } from '../i18n/en.ts';
import { formatNumber, t, type MessageKey } from '../i18n/index.ts';
import type { InspectRow } from '../inspect/inspect-format.ts';

export interface PlaceKindDef {
  /** `AnimalKind`, also the `animal` of `placePredator`. */
  kind: number;
  /** The field-guide and `predator.kind.<id>` id. */
  id: 'wolf_spider' | 'jumping_spider' | 'ground_beetle' | 'bird';
  name: MessageKey;
}

/** The kinds the tool offers, in picker order (D 6.2: all four). */
export const PLACE_KINDS: readonly PlaceKindDef[] = [
  { kind: AnimalKind.WOLF_SPIDER, id: 'wolf_spider', name: 'predator.kind.wolf_spider' },
  { kind: AnimalKind.JUMPING_SPIDER, id: 'jumping_spider', name: 'predator.kind.jumping_spider' },
  { kind: AnimalKind.GROUND_BEETLE, id: 'ground_beetle', name: 'predator.kind.ground_beetle' },
  { kind: AnimalKind.BIRD, id: 'bird', name: 'predator.kind.bird' },
];

export const kindDef = (kind: number): PlaceKindDef | undefined =>
  PLACE_KINDS.find((k) => k.kind === kind);

/** The run's predators state as the UI sees it: no switch in this world, switch off, or on. */
export type PredatorsMode = 'hidden' | 'off' | 'on';

/** The text of a refusal word (`PRED_PLACE_REFUSED_WHY`); null for none and for an id this UI does not know. */
export function refusalKey(why: number): MessageKey | null {
  switch (why) {
    case PlaceRefusal.GROUND:
      return 'predator.refused.ground';
    case PlaceRefusal.LIMIT:
      return 'predator.refused.limit';
    case PlaceRefusal.BIRD_ACTIVE:
    case PlaceRefusal.BIRD_COOLDOWN:
      return 'predator.refused.bird';
    case PlaceRefusal.NIGHT:
      return 'predator.refused.night';
    default:
      return null;
  }
}

/**
 * Daylight from the tick of the day and the biome's `light.nightFraction` (ADR-015 addendum A):
 * from `round(3600 x nightFraction)` to `7200 - that`; 0.49 gives 05:53 to 18:07.
 */
export function isDaylight(tick: number, nightFraction: number): boolean {
  const start = Math.round((TICKS_PER_DAY / 2) * nightFraction);
  const tod = ((tick % TICKS_PER_DAY) + TICKS_PER_DAY) % TICKS_PER_DAY;
  return tod >= start && tod < TICKS_PER_DAY - start;
}

export interface PredatorToolInput {
  predators: PredatorsMode;
  viewLayer: number;
  tick: number;
  nightFraction: number;
}

export interface PredatorToolState {
  /** The tool is offered at all (the world has the switch). */
  visible: boolean;
  /** Offered but cannot be used now: `reason` says why. */
  disabled: boolean;
  reason: MessageKey | null;
  /** Kinds that cannot be picked now, with the reason (the bird at night). */
  kindDisabled: Readonly<Record<number, MessageKey>>;
}

export function predatorToolState(input: PredatorToolInput): PredatorToolState {
  if (input.predators === 'hidden')
    return { visible: false, disabled: true, reason: null, kindDisabled: {} };
  if (input.predators === 'off')
    return { visible: true, disabled: true, reason: 'predator.tool.off', kindDisabled: {} };
  if (input.viewLayer !== 0)
    return { visible: true, disabled: true, reason: 'predator.tool.nest', kindDisabled: {} };
  return {
    visible: true,
    disabled: false,
    reason: null,
    kindDisabled: isDaylight(input.tick, input.nightFraction)
      ? {}
      : { [AnimalKind.BIRD]: 'predator.refused.night' },
  };
}

/**
 * Turns the 4 Hz predator panel into the texts the player should see once: a drop that did
 * nothing (and why), the bird landing on the colony, and the first drop while the colony is
 * too small. The first panel only sets the baseline, so a loaded game says nothing at once.
 */
export class PredatorWatch {
  private seen = false;
  private refused = 0;
  private bird: number = BirdState.NONE;
  private small = false;
  private smallShown = false;

  reset(): void {
    this.seen = false;
    this.smallShown = false;
  }

  update(p: PredatorPanel): MessageKey[] {
    const out: MessageKey[] = [];
    if (this.seen) {
      if (p.placeRefusedCum > this.refused) {
        const key = refusalKey(p.placeRefusedWhy);
        if (key !== null) out.push(key);
      }
      if (p.birdState === BirdState.STRIKING && this.bird !== BirdState.STRIKING)
        out.push('predator.bird.landed');
    }
    this.seen = true;
    this.refused = p.placeRefusedCum;
    this.bird = p.birdState;
    this.small = p.colonySmall;
    return out;
  }

  /** The player let a predator loose. */
  noteDrop(): MessageKey[] {
    if (!this.small || this.smallShown) return [];
    this.smallShown = true;
    return ['predator.colonySmall'];
  }
}

export interface AnimalView {
  title: string;
  /** Field-guide entry of the kind (`guide.predator.<id>`). */
  guide: PlaceKindDef['id'] | null;
  rows: InspectRow[];
}

const exists = (key: string): boolean => Object.hasOwn(en, key);

/** m:ss from ticks (10 per second). */
function clock(ticks: number): string {
  const s = Math.max(0, Math.round(ticks / 10));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Title and rows of the inspect card of one animal row. */
export function animalView(row: AnimalRow): AnimalView {
  const def = kindDef(row.kind);
  const stateKey = `predator.state.${row.state}`;
  const rows: InspectRow[] = [
    {
      id: 'doing',
      label: t('predator.card.doing'),
      value: exists(stateKey) ? t(stateKey as MessageKey) : '',
      raw: row.state,
    },
    {
      id: 'kills',
      label: t('predator.card.kills'),
      value: formatNumber(row.kills),
      raw: row.kills,
    },
    {
      id: 'origin',
      label: t('predator.card.origin'),
      value: t(
        (row.flags & AnimalRowFlag.PLACED) !== 0
          ? 'predator.card.origin.placed'
          : 'predator.card.origin.wild',
      ),
    },
  ];
  if (row.timer > 0)
    rows.push({
      id: 'timer',
      label: t('predator.card.timer'),
      value: clock(row.timer),
      raw: row.timer,
    });
  return { title: def === undefined ? '' : t(def.name), guide: def?.id ?? null, rows };
}

/**
 * The nearest living animal row within `radiusCm` of a point (cm), by position. `words` is the
 * slot's animal block, `hwm` the rows in use (`PRED_HWM`). Returns the row and its generation so
 * the card can tell a freed row from the one it picked.
 */
export function pickAnimal(
  words: Int32Array,
  hwm: number,
  xCm: number,
  yCm: number,
  radiusCm: number,
): { slot: number; gen: number } | null {
  let best: { slot: number; gen: number } | null = null;
  let bestD = radiusCm * radiusCm;
  const n = Math.min(Math.max(0, hwm), ANIMAL_ROWS, Math.floor(words.length / ANIMAL_ROW_WORDS));
  for (let i = 0; i < n; i++) {
    const r = readAnimalRow(words, i);
    if ((r.flags & AnimalRowFlag.ALIVE) === 0) continue;
    const dx = r.posX / PU_PER_CM - xCm;
    const dy = r.posY / PU_PER_CM - yCm;
    const d = dx * dx + dy * dy;
    if (d <= bestD) {
      bestD = d;
      best = { slot: i, gen: r.gen };
    }
  }
  return best;
}
