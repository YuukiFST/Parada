/**
 * How far is the "depois HH:MM programado" beside a live bus from the bus that really came next,
 * next to the same miss of the stop screen's timetable list (trajetos with no live bus)?
 *
 *   node scripts/eval/depois.ts recording.ndjson[.gz] ...
 *
 * Once a minute, at every stop: "depois" is scored against the first passage of that trajeto after
 * the last live bus announced there passed; a list row against the first passage from now. A
 * passage is read from two fixes of a bus with a reported line around the stop (60 s apart at
 * most), so a bus without a line or a gap is not seen. A sample with no passage seen before the
 * recording ends is left out; "until Nmin" keeps only samples with N minutes of recording left.
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import {
  createEngine,
  createFeedSteps,
  dayTypeSwitch,
  isInferred,
  localTime,
  pacePriorFor,
  parsePayload,
  world,
} from './previsoes/app.ts';
import type { RecordedLine } from './invariants';

const { net, schedules } = world;
const { hourAfterLive, passesFrom } = (await import(
  '../../src/state/schedule.ts' as string
)) as typeof import('../../src/state/schedule');

interface Sample {
  kind: 'depois' | 'lista';
  now: number;
  key: string;
  /** Epoch ms of the timetable hour shown. */
  shown: number;
  /** Buses the hour is after; [] for a list row. */
  after: string[];
}
interface Passage {
  at: number;
  bus: string;
}

const errors = { depois: [] as [number, number][], lista: [] as [number, number][] };
const total = { depois: 0, lista: 0 };

for (const path of process.argv.slice(2)) {
  const raw = readFileSync(path);
  const lines = (path.endsWith('.gz') ? gunzipSync(raw) : raw)
    .toString('utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as RecordedLine);
  const engine = createEngine(net);
  engine.setTimetable(schedules);
  const switchDay = dayTypeSwitch((d) =>
    engine.setPacePrior(pacePriorFor(net, net.tripMinByTrajeto, d)),
  );
  const next = createFeedSteps(parsePayload);
  const last = new Map<string, { t: number; tid: string; d: number }>();
  const passages = new Map<string, Passage[]>();
  const samples: Sample[] = [];
  let sampleAt = 0;
  let end = 0;
  for (const line of lines) {
    line.fetchedAt ??= Date.parse((line.payload as { updatedAt: string }).updatedAt);
    const step = next(line);
    if (!step) continue;
    const T = (end = step.T);
    switchDay(T);
    if (step.snapshot) engine.ingestSnapshot(step.snapshot);
    else {
      if (step.removals.length) engine.remove(step.removals);
      engine.ingest(step.upserts);
    }
    for (const f of step.snapshot ?? step.upserts) {
      const v = engine.view(f.id, T);
      const m = engine.fixMatch(f.id);
      const prev = last.get(f.id);
      const t = v?.fix.transmittedAt ?? 0;
      if (!v?.fix.lineId || !m || v.displayState === 'uncertain' || t <= (prev?.t ?? 0)) continue;
      last.set(f.id, { t, tid: m.trajetoId, d: m.distM });
      if (prev?.tid !== m.trajetoId || t - prev.t > 60_000 || m.distM <= prev.d) continue;
      for (const s of net.trajetoById.get(m.trajetoId)!.stops) {
        if (s.distM <= prev.d || s.distM > m.distM) continue;
        const key = `${m.trajetoId}|${s.stopId}`;
        const at = prev.t + ((s.distM - prev.d) / (m.distM - prev.d)) * (t - prev.t);
        (passages.get(key) ?? passages.set(key, []).get(key)!).push({ at, bus: f.id });
      }
    }
    if (T < sampleAt) continue;
    sampleAt = T + 52_000;
    const now = T + 8000;
    const today = localTime(now);
    // Stops of the trajetos with a reported bus on the road now.
    const running = new Set<string>();
    for (const v of engine.views(now)) if (v.fix.lineId && v.match) running.add(v.match.trajetoId);
    const stops = new Set<string>();
    for (const tid of running) for (const s of net.trajetoById.get(tid)!.stops) stops.add(s.stopId);
    for (const stopId of stops) {
      const live = new Map<string, { bus: string; eta: number }[]>();
      for (const a of engine.arrivals(stopId, now)) {
        if (isInferred(engine.view(a.vehicleId, now)) || !net.lineById.has(a.lineId)) continue;
        const list = live.get(a.trajetoId) ?? live.set(a.trajetoId, []).get(a.trajetoId)!;
        list.push({ bus: a.vehicleId, eta: a.etaSec });
      }
      for (const tid of net.stopById.get(stopId)!.trajetoIds) {
        const t = net.trajetoById.get(tid);
        const ts = t?.stops.find((x) => x.stopId === stopId);
        if (!t || !ts) continue;
        const buses = (live.get(tid) ?? []).sort((a, b) => a.eta - b.eta);
        const shown = buses.length
          ? hourAfterLive(
              net,
              schedules,
              t,
              ts,
              today.date,
              today.secOfDay,
              buses.map((x) => x.eta),
            )?.secOfDay
          : passesFrom(net, schedules, t, ts, today.date, today.secOfDay)[0]?.secOfDay;
        if (shown === undefined) continue;
        samples.push({
          kind: buses.length ? 'depois' : 'lista',
          now,
          key: `${tid}|${stopId}`,
          shown: now + (shown - today.secOfDay) * 1000,
          after: buses.map((b) => b.bus),
        });
      }
    }
  }
  for (const s of samples) {
    total[s.kind]++;
    const seen = passages.get(s.key) ?? [];
    let from = s.now;
    let known = true;
    for (const bus of s.after) {
      const p = seen.find((x) => x.bus === bus && x.at >= s.now - 60_000);
      if (!p) known = false;
      else from = Math.max(from, p.at + 1);
    }
    const real = known ? seen.find((x) => x.at >= from && !s.after.includes(x.bus)) : undefined;
    if (real) errors[s.kind].push([(s.shown - real.at) / 1000, (end - s.now) / 60_000]);
  }
}

const min = (sec: number) => Math.round(sec / 6) / 10;
const at = (a: number[], p: number) => min(a[Math.floor(p * (a.length - 1))]!);
for (const left of [0, 20, 40])
  for (const kind of ['depois', 'lista'] as const) {
    const e = errors[kind].filter((x) => x[1] >= left).map((x) => x[0]);
    const abs = e.map(Math.abs).sort((a, b) => a - b);
    const signed = [...e].sort((a, b) => a - b);
    console.log(
      `until ${left}min ${kind.padEnd(6)} n ${String(e.length).padStart(6)} of ${total[kind]}` +
        (e.length
          ? `  miss p50 ${at(abs, 0.5)} p75 ${at(abs, 0.75)} p90 ${at(abs, 0.9)} min  signed p50 ${at(signed, 0.5)}`
          : ''),
    );
  }
