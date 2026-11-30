import type { KeyValueStore } from '../hud-store.ts';
import type { ChapterId, Outcome, StepId, StepStatus, TutorialStatus } from './types.ts';

export const TUTORIAL_KEY = 'formicarium.tutorial.v1';

export interface TutorialRecord {
  status: TutorialStatus;
  chapter: ChapterId;
  step: StepId;
  steps: Partial<Record<StepId, StepStatus>>;
  duelSeed: number;
  outcome?: Outcome;
  updatedAt: number;
}

const STATUSES: readonly TutorialStatus[] = [
  'never',
  'running',
  'done-meadow',
  'done',
  'left',
  'suspended',
];
const STEP_STATUSES: readonly StepStatus[] = ['pending', 'active', 'done', 'skipped', 'missed'];
const STEP_RE = /^(?:m(?:[1-9]|10)|d[1-3])$/;

export const isStepId = (x: unknown): x is StepId => typeof x === 'string' && STEP_RE.test(x);
export const isChapterId = (x: unknown): x is ChapterId => x === 'meadow' || x === 'duel';

export function emptyRecord(now: number): TutorialRecord {
  return { status: 'never', chapter: 'meadow', step: 'm1', steps: {}, duelSeed: 1, updatedAt: now };
}

/** The stored record, validated; a missing, unreadable or malformed one reads as "never". */
export function readRecord(storage: () => KeyValueStore | null, now: number): TutorialRecord {
  try {
    const raw = storage()?.getItem(TUTORIAL_KEY);
    if (raw === null || raw === undefined) return emptyRecord(now);
    const v = JSON.parse(raw) as Partial<TutorialRecord> | null;
    if (v === null || typeof v !== 'object') return emptyRecord(now);
    const steps: Partial<Record<StepId, StepStatus>> = {};
    for (const [k, val] of Object.entries(v.steps ?? {}))
      if (isStepId(k) && STEP_STATUSES.includes(val as StepStatus)) steps[k] = val as StepStatus;
    const outcome = v.outcome;
    return {
      status: STATUSES.includes(v.status as TutorialStatus)
        ? (v.status as TutorialStatus)
        : 'never',
      chapter: isChapterId(v.chapter) ? v.chapter : 'meadow',
      step: isStepId(v.step) ? v.step : 'm1',
      steps,
      duelSeed:
        typeof v.duelSeed === 'number' && Number.isSafeInteger(v.duelSeed) && v.duelSeed >= 1
          ? v.duelSeed
          : 1,
      ...(typeof outcome === 'string' ? { outcome: outcome as Outcome } : {}),
      updatedAt: typeof v.updatedAt === 'number' ? v.updatedAt : now,
    };
  } catch {
    return emptyRecord(now);
  }
}

/** Write the record; silently does nothing when storage is unavailable or full. */
export function writeRecord(storage: () => KeyValueStore | null, record: TutorialRecord): void {
  try {
    storage()?.setItem(TUTORIAL_KEY, JSON.stringify(record));
  } catch {
    // private mode or quota: the URL carries the chapter, the rest lasts for this visit
  }
}
