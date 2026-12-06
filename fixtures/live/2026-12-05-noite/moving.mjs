// Per competitor-labelled bus over the recording: fix age, displacement, and whether it is "running".
// node fixtures/live/2026-12-05-noite/moving.mjs [prefixo]
import { readFileSync } from 'node:fs';
const dir = new URL('.', import.meta.url);
const rows = (f) => readFileSync(new URL(f, dir), 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.payload);
const hav = (a, b, c, d) => { const R = 6371e3, r = Math.PI / 180; const x = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const comp = rows('competitor.ndjson');
const bus = new Map();
for (const r of comp) {
  const T = Date.parse(r.payload.geradoEm);
  for (const v of r.payload.data ?? []) {
    const s = v.sinotico; if (!s?.numeroLinha) continue;
    const b = bus.get(v.prefixoVeiculo) ?? { linha: s.numeroLinha, pts: [] };
    b.pts.push({ T, tx: Date.parse(v.dataTransmissao), lat: v.gps.latitude, lng: v.gps.longitude, pct: s.percentTrajeto, sent: s.sentidoTrajeto, linha: s.numeroLinha, spd: v.velocidadeAtual });
    bus.set(v.prefixoVeiculo, b);
  }
}
const one = process.argv[2];
if (one) {
  const up = rows('upstream.ndjson');
  console.log('competitor view of', one);
  let last = null;
  for (const p of bus.get(one)?.pts ?? []) {
    const k = `${p.tx}`; if (k === last) continue; last = k;
    console.log(new Date(p.T - 4 * 3600e3).toISOString().slice(11, 19), 'age', ((p.T - p.tx) / 1000).toFixed(0) + 's', p.linha, p.sent, p.pct + '%', p.spd + 'km/h', p.lat.toFixed(5), p.lng.toFixed(5));
  }
  console.log('upstream view of', one);
  last = null;
  for (const r of up) { const T = Date.parse(r.payload.updatedAt); const v = r.payload.vehicles.find((x) => x.label === one); if (!v || v.ts === last) continue; last = v.ts;
    console.log(new Date(T - 4 * 3600e3).toISOString().slice(11, 19), 'age', (T / 1000 - v.ts).toFixed(0) + 's', 'route', v.routeId, 'speed', v.speed, v.lat.toFixed(5), v.lon.toFixed(5)); }
} else {
  let running = 0, still = 0, stale = 0;
  const lines = [];
  for (const [pref, b] of bus) {
    const a = b.pts[0], z = b.pts.at(-1);
    const span = (z.T - a.T) / 60000, disp = hav(a.lat, a.lng, z.lat, z.lng), maxAge = Math.max(...b.pts.map((p) => (p.T - p.tx) / 1000));
    let path = 0; for (let i = 1; i < b.pts.length; i++) path += hav(b.pts[i - 1].lat, b.pts[i - 1].lng, b.pts[i].lat, b.pts[i].lng);
    const pctUp = z.pct - a.pct;
    const cls = z.T - z.tx > 180e3 ? 'stale' : path > 300 || pctUp > 0 ? 'running' : 'still';
    if (cls === 'running') running++; else if (cls === 'still') still++; else stale++;
    lines.push(`${pref} ${b.linha} ${cls} span ${span.toFixed(1)}min path ${path.toFixed(0)}m pct ${a.pct}->${z.pct} maxAge ${maxAge.toFixed(0)}s`);
  }
  console.log({ buses: bus.size, running, still, stale });
  console.log(lines.filter((l) => !l.includes(' running ')).join('\n'));
}
