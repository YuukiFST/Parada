// The ratchet's metrics: id, unit, direction, and the floor under the tolerance.
//
// Tolerance of a metric = max(run-to-run range of the baseline's 5 rounds, floor). A run regresses a
// metric when its median is worse than the baseline median by more than that tolerance.
// Deterministic metrics (build bytes, engine precision on a fixed recording) have range 0, so their
// floor is the tolerance: 0 bytes, and the precision a report prints (1 m, 1 s).
// `record: true`: measured, printed and written by --update, never a regression (not ratcheted yet).
// `machine: true` (and every load.*, runtime.* and ttu.* metric) depends on the machine: it is gated only
// against a baseline measured on the same machine.
/**
 * Recordings whose rider-visible invariants (scripts/eval/invariants.ts, the `invariants` block of
 * `replay.ts --json`) are ratcheted, by metric label. Adding a recording here needs an `--update`.
 */
export const INVARIANT_RECORDINGS = [
  { label: 'a', file: 'fixtures/live/vehicles-2026-12-05.ndjson' },
  { label: 'b', file: 'fixtures/live/vehicles-2026-12-05-b.ndjson' },
];
/**
 * The invariants, each lower-is-better and deterministic on a fixed recording (tolerance 0).
 * Shares are reported in percent (0.42 = 0.42 % of samples), so the ratchet's 0.01 rounding keeps
 * them; counts and seconds as printed.
 */
export const INVARIANTS = [
  { key: 'reverse_steps', path: 'reverse.steps', unit: 'n' },
  { key: 'heading_matched_share90_pct', path: 'heading.matched.share90', unit: '%', pct: true },
  { key: 'wrong_direction_share_pct', path: 'wrong_direction.share', unit: '%', pct: true },
  { key: 'wrong_direction_switch_p90_s', path: 'wrong_direction.switch_p90_s', unit: 's' },
  { key: 'held_while_wrong', path: 'wrong_direction.held_while_wrong', unit: 'n' },
  { key: 'off_route_share_pct', path: 'off_route.share', unit: '%', pct: true },
  { key: 'far_share_pct', path: 'far.share', unit: '%', pct: true },
];

/** Bytes one extra feed poll can add to a data session (response plus headers), with headroom. */
const DATA_BYTES_FLOOR = 3000;

export const METRICS = [
  // build — bytes of the production build
  { id: 'build.entry_js_bytes', unit: 'B', better: 'lower', floor: 0 },
  { id: 'build.entry_js_gzip_bytes', unit: 'B', better: 'lower', floor: 0 },
  { id: 'build.app_js_gzip_bytes', unit: 'B', better: 'lower', floor: 0 },
  { id: 'build.map_js_gzip_bytes', unit: 'B', better: 'lower', floor: 0 },
  { id: 'build.css_gzip_bytes', unit: 'B', better: 'lower', floor: 0 },
  { id: 'build.network_json_gzip_bytes', unit: 'B', better: 'lower', floor: 0 },
  { id: 'build.precache_bytes', unit: 'B', better: 'lower', floor: 0 },
  { id: 'build.precache_entries', unit: 'n', better: 'lower', floor: 0 },
  { id: 'build.plan_js_gzip_bytes', unit: 'B', better: 'lower', floor: 0 },
  { id: 'build.places_js_gzip_bytes', unit: 'B', better: 'lower', floor: 0 },
  { id: 'build.places_json_gzip_bytes', unit: 'B', better: 'lower', floor: 0 },
  // load — CPU 4x, per network profile
  ...['unthrottled', '10mbit', '1_6mbit'].flatMap((p) => [
    { id: `load.${p}.shell_ms`, unit: 'ms', better: 'lower', floor: 10 },
    { id: `load.${p}.interactive_ms`, unit: 'ms', better: 'lower', floor: 10 },
    { id: `load.${p}.vehicles_ms`, unit: 'ms', better: 'lower', floor: 20 },
  ]),
  { id: 'load.requests_to_shell', unit: 'n', better: 'lower', floor: 0 },
  // ttu — time to usable, CPU 4x and slow 4G, first visit (measure/browser.mjs). Recorded, not
  // gated (`record: true`): the ratchet comes with phase 2 (LACUNAS-PONTOOS.md §4).
  { id: 'ttu.first_panel_ms', unit: 'ms', better: 'lower', floor: 50, record: true },
  { id: 'ttu.search_ms', unit: 'ms', better: 'lower', floor: 50, record: true },
  // runtime — CPU 4x, 450 fake buses (measurement-only build), 10 s of pan and zoom
  { id: 'runtime.longtasks_count', unit: 'n', better: 'lower', floor: 2 },
  { id: 'runtime.longtasks_ms', unit: 'ms', better: 'lower', floor: 100 },
  { id: 'runtime.frame_gap_p95_ms', unit: 'ms', better: 'lower', floor: 4 },
  { id: 'runtime.heap_load_mb', unit: 'MB', better: 'lower', floor: 1 },
  { id: 'runtime.heap_journey_mb', unit: 'MB', better: 'lower', floor: 1 },
  // runtime — the same pan per scenario (measure/browser.mjs RUNTIME_SCENARIOS): on a phone
  ...['phone'].flatMap((s) => [
    { id: `runtime.${s}.longtasks_count`, unit: 'n', better: 'lower', floor: 2 },
    { id: `runtime.${s}.longtasks_ms`, unit: 'ms', better: 'lower', floor: 100 },
    { id: `runtime.${s}.frame_gap_p95_ms`, unit: 'ms', better: 'lower', floor: 4 },
  ]),
  // engine — precision on the committed recording (scripts/eval/replay.ts) and the sim (vitest)
  { id: 'engine.position_p50_m', unit: 'm', better: 'lower', floor: 1 },
  { id: 'engine.position_p90_m', unit: 'm', better: 'lower', floor: 1 },
  { id: 'engine.eta_2min_p90_s', unit: 's', better: 'lower', floor: 1 },
  { id: 'engine.eta_5min_p90_s', unit: 's', better: 'lower', floor: 1 },
  { id: 'engine.eta_10min_p90_s', unit: 's', better: 'lower', floor: 1 },
  { id: 'engine.sim_position_p90_m', unit: 'm', better: 'lower', floor: 1 },
  { id: 'engine.sim_eta_2min_p90_s', unit: 's', better: 'lower', floor: 1 },
  { id: 'engine.sim_eta_5min_p90_s', unit: 's', better: 'lower', floor: 1 },
  { id: 'engine.sim_eta_10min_p90_s', unit: 's', better: 'lower', floor: 1 },
  { id: 'engine.vitest_failed', unit: 'n', better: 'lower', floor: 0 },
  { id: 'engine.views_450_ms', unit: 'ms', better: 'lower', floor: 0.05, machine: true },
  // engine — line attribution of buses without a reported line, night of 2026-12-05
  // (scripts/eval/linha.ts against fixtures/live/2026-12-05-noite/labels.json): share of labelled
  // bus-snapshots with the operator's line, with another line, and share of running
  // line-snapshots our line view counts at zero. Deterministic.
  { id: 'engine.infer_night_same_line_pct', unit: '%', better: 'higher', floor: 0 },
  { id: 'engine.infer_night_wrong_line_pct', unit: '%', better: 'lower', floor: 0 },
  { id: 'engine.infer_night_zero_line_pct', unit: '%', better: 'lower', floor: 0 },
  // The same three by day (fixtures/live/2026-12-10-dia, half the reported lines hidden and
  // scored against them, with that morning's /api/memoria).
  { id: 'engine.infer_day_same_line_pct', unit: '%', better: 'higher', floor: 0 },
  { id: 'engine.infer_day_wrong_line_pct', unit: '%', better: 'lower', floor: 0 },
  { id: 'engine.infer_day_zero_line_pct', unit: '%', better: 'lower', floor: 0 },
  // data — bytes over the wire per five-minute rider session (measure/data.mjs). One sample per
  // invocation; the floor absorbs one poll more or less landing inside the five minutes.
  ...[
    'cold_nofav',
    'warm_nofav',
    'warm_2fav',
    'tab_lines',
    'tab_stops',
    'category',
    'place',
    'line',
    'stop',
    'saver_line',
    'trip_warm',
    'trip_follow',
  ].flatMap((s) => [
    { id: `data.${s}.bytes`, unit: 'B', better: 'lower', floor: DATA_BYTES_FLOOR },
    { id: `data.${s}.requests`, unit: 'n', better: 'lower', floor: 2 },
  ]),
  // engine — rider-visible invariants on each committed recording (engine.inv_<label>.<key>)
  ...INVARIANT_RECORDINGS.flatMap((r) =>
    INVARIANTS.map((i) => ({
      id: `engine.inv_${r.label}.${i.key}`,
      unit: i.unit,
      better: 'lower',
      floor: 0,
    })),
  ),
];
