/** Heap in use, for the allocation-counter tests (the package has no Node types). */
export function heapUsed(): number {
  const p = (globalThis as unknown as { process: { memoryUsage(): { heapUsed: number } } }).process;
  return p.memoryUsage().heapUsed;
}

/**
 * Median heap growth over `trials` runs of `iterations` calls. A call that allocates grows the heap
 * in every trial; a collection inside one trial makes that trial read low (or negative), so the
 * minimum would let one lucky trial hide a real allocation. The median ignores a few such trials and
 * a few load bursts alike.
 */
export function minHeapGrowth(run: () => void, iterations: number, trials = 9): number {
  for (let i = 0; i < 50; i++) run(); // warm up the JIT
  const grown: number[] = [];
  for (let t = 0; t < trials; t++) {
    const before = heapUsed();
    for (let i = 0; i < iterations; i++) run();
    grown.push(heapUsed() - before);
  }
  grown.sort((a, b) => a - b);
  return Math.max(0, grown[grown.length >> 1] as number);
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
 * Typical (median) new+old space growth per `iterations` calls, sampler cost subtracted, after a
 * long warm-up. The growth of a chunk is NOT clamped at 0: a scavenge inside a chunk makes that
 * chunk read low (or negative), and a minimum over chunks (or clamping each to 0 first) would let
 * one lucky chunk hide a leak that allocates in every call. A per-call allocation shows in every
 * chunk, a scavenge in a few, so the median is the leak and ignores both the scavenges (low
 * outliers) and JIT or GC bursts under load (high outliers). The zero-alloc.test.ts probe takes the
 * median of its per-tick samples for the same reason. The warm-up is long because V8 can need up to ten
 * thousand calls (concurrent Turbofan; a run that was still boxing about 80 bytes per call after 8,000 calls
 * failed one in twenty) before a function stops boxing doubles.
 */
export function typicalYoungOldGrowth(
  run: () => void,
  iterations: number,
  chunks = 21,
  warmup = 30_000,
): number {
  for (let i = 0; i < warmup; i++) run();
  const cost = samplerCost();
  const growth: number[] = [];
  for (let w = 0; w < chunks; w++) {
    const before = youngOldBytes();
    for (let i = 0; i < iterations; i++) run();
    growth.push(youngOldBytes() - before - cost);
  }
  growth.sort((x, y) => x - y);
  return Math.max(0, growth[growth.length >> 1] as number);
}
