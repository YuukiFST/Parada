#!/usr/bin/env bash
# Records the competitor's full vehicle feed (subs=*:*:*) every 16 s for 15 min. Usage: bash record-competitor.sh <outdir>
out="$1"; end=$(( $(date +%s) + 900 ))
while [ "$(date +%s)" -lt "$end" ]; do
  t=$(date +%s)
  c=$(curl -s -m 12 -D "$out/.h" -A "Mozilla/5.0" -H "Origin: https://pontoos.com.br" -H "Referer: https://pontoos.com.br/" "https://api.pontoos.com.br/api/veiculos?subs=*:*:*")
  f=$(grep -i '^x-ponto-fonte' "$out/.h" | tr -d '\r' | cut -d' ' -f2)
  printf '{"fetchedAt":%s000,"fonte":"%s","payload":%s}\n' "$t" "$f" "${c:-null}" >> "$out/competitor.ndjson"
  s=$(( 16 - ($(date +%s) - t) )); [ $s -gt 0 ] && sleep $s
done
