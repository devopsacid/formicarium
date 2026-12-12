/** Heap in use, for the allocation-counter tests (the package has no Node types). */
export function heapUsed(): number {
  const p = (globalThis as unknown as { process: { memoryUsage(): { heapUsed: number } } }).process;
  return p.memoryUsage().heapUsed;
}

/**
 * Smallest heap growth over `trials` runs of `iterations` calls. A call that allocates grows the
 * heap in every trial; a call that does not shows (almost) no growth in at least one, however
 * noisy the collector is on a loaded host.
 */
export function minHeapGrowth(run: () => void, iterations: number, trials = 5): number {
  for (let i = 0; i < 50; i++) run(); // warm up the JIT
  let best = Infinity;
  for (let t = 0; t < trials; t++) {
    const before = heapUsed();
    for (let i = 0; i < iterations; i++) run();
    best = Math.min(best, heapUsed() - before);
  }
  return best;
}

/**
 * Bytes in new_space + old_space, where JS objects and boxed doubles are allocated. Unlike
 * `heapUsed` it leaves out code_space and trusted_space, which grow when V8 installs compiled
 * code (JIT output, not a per-call allocation); same choice as packages/tools zero-alloc.test.ts.
 */
export function youngOldBytes(): number {
  const p = (
    globalThis as unknown as {
      process: {
        getBuiltinModule(id: 'node:v8'): {
          getHeapSpaceStatistics(): { space_name: string; space_used_size: number }[];
        };
      };
    }
  ).process;
  let n = 0;
  for (const s of p.getBuiltinModule('node:v8').getHeapSpaceStatistics())
    if (s.space_name === 'new_space' || s.space_name === 'old_space') n += s.space_used_size;
  return n;
}

/** What one `youngOldBytes()` call allocates itself (about 3.3 KB), measured on the running heap. */
function samplerCost(): number {
  const d: number[] = [];
  let prev = youngOldBytes();
  for (let i = 0; i < 101; i++) {
    const v = youngOldBytes();
    d.push(Math.max(0, v - prev)); // a scavenge in between reads 0 and is ignored by the median
    prev = v;
  }
  d.sort((a, b) => a - b);
  return d[d.length >> 1] as number;
}

/**
 * Quietest-window new+old space growth of `iterations` calls, sampler cost subtracted, after a long
 * warm-up. V8 can need a few thousand calls (concurrent Turbofan) before a function stops boxing
 * doubles, and a GC or JIT burst under load lands in one window, while a per-call allocation lands
 * in every window.
 */
export function quietestYoungOldGrowth(
  run: () => void,
  iterations: number,
  windows = 10,
  warmup = 8000,
): number {
  for (let i = 0; i < warmup; i++) run();
  const cost = samplerCost();
  let best = Infinity;
  for (let w = 0; w < windows; w++) {
    const before = youngOldBytes();
    for (let i = 0; i < iterations; i++) run();
    best = Math.min(best, Math.max(0, youngOldBytes() - before - cost));
  }
  return best;
}
