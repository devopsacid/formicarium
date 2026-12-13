/**
 * TaskHistory (ADR-014 section 4): a client-side ring buffer of the colony's task counts, one
 * sample per game hour (300 ticks, ADR-001), 672 samples (a 28-day year, 32 KB). Not saved: it is
 * cleared on a new run and on a load, and a page that reloads starts a new one. Pure; the page
 * feeds it from the colony panel updates (about 4 per second).
 */
export const TASK_HISTORY_TICKS_PER_SAMPLE = 300;
export const HISTORY_CAPACITY = 672;
/** Task ids 0..7 (`TASK_COUNT_WORDS`), then eggs, larvae, pupae, then the tick. */
const TASKS = 8;
const WORDS = TASKS + 4;

export interface HistoryInput {
  tasks: readonly number[];
  eggs: number;
  larvae: number;
  pupae: number;
}

export interface HistorySample {
  tick: number;
  /** Workers per task id 0..7. */
  tasks: number[];
  eggs: number;
  larvae: number;
  pupae: number;
}

export class TaskHistory {
  private readonly data = new Int32Array(HISTORY_CAPACITY * WORDS);
  private count = 0;
  private head = 0; // index of the oldest sample
  private nextSample = 0;
  private lastTick = -1;

  get length(): number {
    return this.count;
  }

  clear(): void {
    this.count = 0;
    this.head = 0;
    this.nextSample = 0;
    this.lastTick = -1;
  }

  /**
   * Offer the counts of a status round. Takes a sample on the first offer and then on the first
   * round of every game hour; a tick that goes backwards (a new run in the same page) starts over.
   * Returns true when a sample was stored.
   */
  offer(tick: number, input: HistoryInput): boolean {
    if (tick < this.lastTick) this.clear();
    this.lastTick = tick;
    if (this.count > 0 && tick < this.nextSample) return false;
    const slot = (this.head + this.count) % HISTORY_CAPACITY;
    let at = slot;
    if (this.count === HISTORY_CAPACITY) {
      at = this.head;
      this.head = (this.head + 1) % HISTORY_CAPACITY;
    } else this.count++;
    const o = at * WORDS;
    for (let i = 0; i < TASKS; i++) this.data[o + i] = input.tasks[i] ?? 0;
    this.data[o + TASKS] = input.eggs;
    this.data[o + TASKS + 1] = input.larvae;
    this.data[o + TASKS + 2] = input.pupae;
    this.data[o + TASKS + 3] = tick;
    this.nextSample =
      Math.floor(tick / TASK_HISTORY_TICKS_PER_SAMPLE) * TASK_HISTORY_TICKS_PER_SAMPLE +
      TASK_HISTORY_TICKS_PER_SAMPLE;
    return true;
  }

  /** Sample `i` (0 = the oldest). */
  at(i: number): HistorySample {
    if (!Number.isInteger(i) || i < 0 || i >= this.count) throw new RangeError('history index');
    const o = ((this.head + i) % HISTORY_CAPACITY) * WORDS;
    const d = this.data;
    return {
      tick: d[o + TASKS + 3] as number,
      tasks: Array.from(d.subarray(o, o + TASKS)),
      eggs: d[o + TASKS] as number,
      larvae: d[o + TASKS + 1] as number,
      pupae: d[o + TASKS + 2] as number,
    };
  }

  /** The newest `n` samples, oldest first. */
  recent(n: number): HistorySample[] {
    const from = Math.max(0, this.count - n);
    const out: HistorySample[] = [];
    for (let i = from; i < this.count; i++) out.push(this.at(i));
    return out;
  }
}
