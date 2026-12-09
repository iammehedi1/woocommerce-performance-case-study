#!/usr/bin/env bash
# Toggle the mu-plugin flag: before (0) or after (1). Same URL, same data.
set -euo pipefail
cd "$(dirname "$0")/.."
case "${1:-}" in before) v=0 ;; after) v=1 ;; *) echo "usage: $0 before|after" >&2; exit 2 ;; esac
docker compose run --rm -T wpcli wp option update wcpcs_optimize "$v" >/dev/null
echo "wcpcs_optimize=$v ($1)"
