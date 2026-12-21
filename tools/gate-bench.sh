#!/usr/bin/env bash
# The three benchmark gates CI and `pnpm verify` both run. Prints each result; when
# GITHUB_STEP_SUMMARY is set it also appends them to the job summary.
set -euo pipefail
cd "$(dirname "$0")/.."
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT

summary() { # title file
  [ -n "${GITHUB_STEP_SUMMARY:-}" ] || return 0
  { echo "### $1"; echo '```'; cat "$2"; echo '```'; } >>"$GITHUB_STEP_SUMMARY"
}

# Plan threshold 10 ms on the reference machine; shared runners are slower, so the gate is 25 ms.
pnpm fm bench bench-20k --gate --max-ms 25 | tee "$out/bench.txt"
summary 'Benchmark' "$out/bench.txt"
pnpm fm bench bench-20k-nest --ants 20000 --gate --max-ms 25 | tee "$out/nest.txt"
summary 'Nest benchmark' "$out/nest.txt"
# ADR-012 section 7 and the 2026-12-11 budget ruling: terrain systems off then on, paired ABBA.
# Fails only over +3.0 ms (three times the accepted idle-host miss).
pnpm fm bench-pair bench-20k-terrain bench-20k-terrain --baseline-no-terrain --rounds 3 | tee "$out/pair.txt"
summary 'Terrain cost (paired, terrain off then on)' "$out/pair.txt"
delta=$(sed -n 's/.*delta \(-\{0,1\}[0-9.]*\) ms;.*/\1/p' "$out/pair.txt")
echo "total delta ${delta} ms (bound 3.0)"
test -n "$delta"
awk -v d="$delta" 'BEGIN { exit (d > 3.0) ? 1 : 0 }'
# ADR-015 section 7: the predators flag off then on, paired ABBA on the same terrain scenario.
# Target +0.3 ms mean; fails only over +1.0 ms. Measure on an idle host (the load average is printed).
pnpm fm bench-pair bench-20k-terrain bench-20k-terrain --predators on --rounds 3 | tee "$out/pair-predators.txt"
summary 'Predator cost (paired, flag off then on)' "$out/pair-predators.txt"
pdelta=$(sed -n 's/.*delta \(-\{0,1\}[0-9.]*\) ms;.*/\1/p' "$out/pair-predators.txt")
echo "predators delta ${pdelta} ms (target 0.3, bound 1.0)"
test -n "$pdelta"
awk -v d="$pdelta" 'BEGIN { exit (d > 1.0) ? 1 : 0 }'
