#!/usr/bin/env bash
# Local full gate: everything the dispatched GitHub "Full" workflow runs, on this host.
# Refuses a dirty tree, takes the host lock, runs every step (no early stop), writes a JSON record
# to a local git note (ref "verify", never pushed) and exits non-zero if any step failed.
# Read the record with `pnpm verify:status [sha]`.
set -uo pipefail
cd "$(dirname "$0")/.."

if [ -n "$(git status --porcelain --untracked-files=normal -- . ':!.codegraph')" ]; then
  echo "verify: the working tree is dirty; commit or stash first" >&2
  exit 2
fi

if [ -z "${FM_HOST_LOCKED:-}" ]; then
  mkdir -p "$HOME/.tmp"
  exec flock -x "$HOME/.tmp/formicarium-host.lock" env FM_HOST_LOCKED=1 bash "$0" "$@"
fi

unset CI
export PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1
sha=$(git rev-parse HEAD)
work="$HOME/.tmp/formicarium-verify-${sha:0:8}"
mkdir -p "$work"
: >"$work/steps.tsv"
PW='pnpm exec playwright test -c e2e/playwright.config.ts'
t_all=$(date +%s)
fail=0

step() { # name command...
  local name=$1
  shift
  local load t0 rc
  load=$(cut -d' ' -f1 /proc/loadavg)
  t0=$(date +%s)
  echo "=== verify: $name (load $load)"
  "$@" >"$work/$name.log" 2>&1
  rc=$?
  tail -n 15 "$work/$name.log"
  local status=pass
  [ "$rc" -eq 0 ] || { status=fail; fail=1; }
  printf '%s\t%s\t%s\t%s\n' "$name" "$status" "$(($(date +%s) - t0))" "$load" >>"$work/steps.tsv"
  echo "=== verify: $name $status"
}

step check pnpm check
step e2e-build pnpm --filter @formicarium/app run build:e2e
step e2e-chromium $PW --project=chromium --grep-invert @golden
step e2e-firefox $PW --project=firefox --grep-invert @golden
step e2e-webkit $PW --project=webkit --grep-invert @golden
step e2e-perf $PW --project=perf --no-deps
step e2e-perf-save $PW --project=perf-save --no-deps
step build pnpm build
for b in chromium firefox webkit; do step "golden-$b" $PW --project=$b --grep @golden; done
step golden-node pnpm gate:golden
step emergence pnpm test:emergence
step war pnpm gate:war
step disease pnpm gate:disease
step living pnpm gate:living
step bench pnpm gate:bench

nvm_major=$(tr -d 'v \n' <.nvmrc | cut -d. -f1)
node_note=""
[ "$(node -p 'process.versions.node.split(".")[0]')" = "$nvm_major" ] || node_note="Node $(node -v) differs from .nvmrc major $nvm_major (push CI runs Node $nvm_major): results are from a different Node line."

node - "$work/steps.tsv" "$sha" "$t_all" "$node_note" >"$work/record.json" <<'JS'
const fs = require('node:fs');
const [file, commit, t0, nodeNote] = process.argv.slice(2);
const steps = fs
  .readFileSync(file, 'utf8')
  .trim()
  .split('\n')
  .map((l) => {
    const [name, status, seconds, load] = l.split('\t');
    return { name, status, seconds: Number(seconds), load_start: Number(load) };
  });
console.log(
  JSON.stringify({
    commit,
    node: process.version,
    finished: new Date().toISOString(),
    total_seconds: Math.round(Date.now() / 1000) - Number(t0),
    steps,
    notes: [
      ...(nodeNote ? [nodeNote] : []),
      'Firefox has no WebGL on this host: its 3D tests skip.',
      'Run on the local host; the emergence step is the gate only (the report-only garden run is not included).',
    ],
  }),
);
JS
git notes --ref=verify add -f -F "$work/record.json" HEAD
echo "verify: record written (git notes --ref=verify show HEAD); logs in $work"
column -t -s$'\t' "$work/steps.tsv"
exit "$fail"
