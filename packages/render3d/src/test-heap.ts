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
