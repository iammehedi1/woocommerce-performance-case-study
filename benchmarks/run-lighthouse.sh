#!/usr/bin/env bash
# Lighthouse CI, mobile emulation, simulated throttling. Runs are interleaved
# (before/after alternate, order flips each round) so drift on the runner
# affects both variants equally. Usage: benchmarks/run-lighthouse.sh [runs]
set -euo pipefail
cd "$(dirname "$0")/.."
RUNS="${1:-${LH_RUNS:-7}}"
URL="$(node -p 'require("./.tmp/seeded.json").product_url')"
OUT=.tmp/lhr
rm -rf "$OUT" && mkdir -p "$OUT/before" "$OUT/after"

for i in $(seq 1 "$RUNS"); do
  if (( i % 2 )); then order="before after"; else order="after before"; fi
  for variant in $order; do
    bash scripts/set-variant.sh "$variant"
    curl -fsS -o /dev/null "$URL"   # warm PHP opcache / object state equally for both
    rm -rf .lighthouseci
    npx lhci collect --config=benchmarks/lighthouserc.json --url="$URL" >/dev/null
    mv .lighthouseci/lhr-*.json "$OUT/$variant/run-$i.json"
    echo "round $i: $variant done"
  done
done
bash scripts/set-variant.sh before
