import {
  ColonyFlag,
  Nutrient,
  readColonyPanel,
  type ColonyPanel,
  type Nest,
  type WorldObjects,
} from '@formicarium/protocol';

/** One food pile as the panel shows it: stock against capacity, by nutrient. */
export interface PilePanel {
  index: number;
  /** `Nutrient` id: 0 sugar, 1 prey. */
  nutrient: number;
  stockUg: number;
  capUg: number;
  /** Position in cm on the surface. */
  xCm: number;
  yCm: number;
}

/**
 * Everything a colony panel needs, decoded from aggregates layout 2 and world objects format 2
 * (ADR-008 i.2 and i.5). A fresh object per message: panels may keep it.
 */
export interface ColonyPanelData {
  /** Sim tick of the status message that carried the aggregates. */
  tick: number;
  /** The living colony model is running (flag bit 0). False for toy scenarios: the panel words are 0. */
  living: boolean;
  /** Typed view of aggregate words 27 to 159 (see `ColonyPanel` in the protocol package). */
  panel: ColonyPanel;
  piles: PilePanel[];
  nests: Nest[];
}

const PU_PER_CM = 256;

/** Decode aggregates (valid only for the call) and the latest world objects into panel data. */
export function buildColonyPanelData(
  agg: Int32Array,
  tick: number,
  world: WorldObjects | null,
): ColonyPanelData {
  const panel = readColonyPanel(agg);
  const piles: PilePanel[] = (world?.piles ?? []).map((p, index) => ({
    index,
    nutrient: p.nutrient ?? Nutrient.SUGAR,
    stockUg: p.amount,
    capUg: p.capUg ?? p.amount,
    xCm: p.x / PU_PER_CM,
    yCm: p.y / PU_PER_CM,
  }));
  return {
    tick,
    living: (panel.flags & ColonyFlag.LIVING_MODEL) !== 0,
    panel,
    piles,
    nests: world?.nests ?? [],
  };
}
