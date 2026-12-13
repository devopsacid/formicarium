/**
 * Deopt counter for the sim hot path (diagnostic, not part of any gate).
 *
 *   node --import tsx --trace-deopt packages/tools/src/deopt-count.ts run <scenario> <ticks> [ants] [seed] > log
 *   node --import tsx packages/tools/src/deopt-count.ts report <log> [fromTick]
 *
 * `run` steps the sim and writes `@@TICK n` marker lines every 500 ticks into the same stdout
 * stream V8 prints its `bailout` lines to. `report` counts deopts per function and reason after
 * `fromTick` (default: the second half of the run), so start-up and warm-up deopts are left out.
 */
import { readFileSync, writeSync } from 'node:fs';
import { createScenarioSim } from '@formicarium/sim';

const [mode, a, b, c, d] = process.argv.slice(2);
if (mode === 'run' && a !== undefined && b !== undefined) {
  const ticks = Number(b);
  const sim = createScenarioSim({
    seed: d === undefined ? 1 : Number(d),
    scenario: a,
    ...(c === undefined || c === '' ? {} : { antCount: Number(c) }),
  });
  for (let t = 0; t < ticks; t++) {
    if (t % 500 === 0) writeSync(1, `@@TICK ${t}\n`);
    sim.sim.step();
  }
  writeSync(1, `@@TICK ${ticks}\n`);
} else if (mode === 'report' && a !== undefined) {
  const lines = readFileSync(a, 'utf8').split('\n');
  const marks = lines.filter((l) => l.startsWith('@@TICK ')).map((l) => Number(l.slice(7)));
  const last = marks[marks.length - 1] ?? 0;
  const from = b === undefined ? Math.floor(last / 2) : Number(b);
  let tick = -1;
  const counts = new Map<string, number>();
  let total = 0;
  for (const l of lines) {
    if (l.startsWith('@@TICK ')) {
      tick = Number(l.slice(7));
      continue;
    }
    if (tick < from) continue;
    const m =
      /bailout \(kind: [a-z-]+, reason: ([^)]*)\): begin\. deoptimizing 0x[0-9a-f]+ <JSFunction ([^ (>]*)/.exec(
        l,
      );
    if (m === null) continue;
    const key = `${m[2] === '' ? '(anonymous)' : m[2]} | ${m[1]}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
    total++;
  }
  console.log(`deopts after tick ${from} (run to ${last}): ${total}`);
  for (const [k, n] of [...counts].sort((x, y) => y[1] - x[1]).slice(0, 40))
    console.log(`${String(n).padStart(5)} ${k}`);
} else {
  console.error(
    'usage: deopt-count.ts run <scenario> <ticks> [ants] [seed] | report <log> [fromTick]',
  );
  process.exit(2);
}
