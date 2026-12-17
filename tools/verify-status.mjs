// Prints the `pnpm verify` record (git note, ref "verify") for a commit and says whether every
// step passed for that exact commit. Usage: pnpm verify:status [sha]. Exit 0 only when it did.
import { execFileSync } from 'node:child_process';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const sha = git('rev-parse', process.argv[2] ?? 'HEAD');
let raw;
try {
  raw = git('notes', '--ref=verify', 'show', sha);
} catch {
  console.log(`${sha}: no verify record`);
  process.exit(1);
}
const rec = JSON.parse(raw);
for (const s of rec.steps) {
  console.log(
    `${s.status.padEnd(5)} ${String(s.seconds).padStart(6)} s  load ${s.load_start}  ${s.name}`,
  );
}
console.log(
  `commit ${rec.commit}, ${rec.total_seconds} s total, node ${rec.node}, ${rec.finished}`,
);
for (const n of rec.notes ?? []) console.log(`note: ${n}`);
const ok = rec.commit === sha && rec.steps.every((s) => s.status === 'pass');
console.log(ok ? `PASS: every step passed for ${sha}` : `NOT VERIFIED: ${sha}`);
process.exit(ok ? 0 : 1);
