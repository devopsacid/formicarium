import type { Intent } from '@formicarium/protocol';

/**
 * Stamped intents waiting to be applied, ordered by (tick, seq). The sim applies every intent
 * with `tick === current` in phase 1 in `seq` order (ADR-004 section 7). Intents may be
 * preloaded far ahead, as a replay does. Allocation happens when an intent arrives (a user
 * event), never inside the per-tick path.
 */
export class IntentQueue {
  #items: Intent[] = [];
  #head = 0;

  get size(): number {
    return this.#items.length - this.#head;
  }

  /** The waiting intents in (tick, seq) order (a copy; a save writes them as PENDING). */
  pending(): Intent[] {
    return this.#items.slice(this.#head);
  }

  /** Insert an intent; false if it is stamped for a tick that already ran. */
  add(intent: Intent, nextTick: number): boolean {
    if (intent.tick < nextTick) return false;
    const items = this.#items;
    // Binary search for the first item that sorts after the new one: stable for equal keys.
    let lo = this.#head;
    let hi = items.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      const m = items[mid] as Intent;
      if (m.tick < intent.tick || (m.tick === intent.tick && m.seq <= intent.seq)) lo = mid + 1;
      else hi = mid;
    }
    items.splice(lo, 0, intent);
    return true;
  }

  /** Remove and return the next intent stamped exactly `tick`, or undefined. */
  take(tick: number): Intent | undefined {
    const items = this.#items;
    if (this.#head >= items.length) return undefined;
    const next = items[this.#head] as Intent;
    if (next.tick !== tick) return undefined;
    this.#head++;
    if (this.#head === items.length) {
      items.length = 0;
      this.#head = 0;
    } else if (this.#head >= 1024) {
      items.splice(0, this.#head);
      this.#head = 0;
    }
    return next;
  }
}
