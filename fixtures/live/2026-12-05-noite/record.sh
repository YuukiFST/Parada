#!/usr/bin/env bash
# Records our proxy and the upstream every 16 s for 15 min. Usage: bash record.sh <outdir>
out="$1"; end=$(( $(date +%s) + 900 ))
while [ "$(date +%s)" -lt "$end" ]; do
  t=$(date +%s)
  p=$(curl -s -m 12 http://localhost:5180/api/vehicles)
  printf '{"fetchedAt":%s000,"payload":%s}\n' "$t" "${p:-null}" >> "$out/proxy.ndjson"
  u=$(curl -s -m 12 -A "Mozilla/5.0" https://mapamtu.hopto.org/api/vehicles)
  printf '{"fetchedAt":%s000,"payload":%s}\n' "$t" "${u:-null}" >> "$out/upstream.ndjson"
  s=$(( 16 - ($(date +%s) - t) )); [ $s -gt 0 ] && sleep $s
done
