/**
 * Every tunable threshold of the precision engine. Calibrated on the simulator, then on a
 * 45-min real recording (fixtures/live, scripts/eval/replay.ts): fixes every 30 s per bus,
 * 30-90 s old when shown. Values marked "real" were changed by that replay.
 */

// ── Map-matching ────────────────────────────────────────────────────────────
/** A fix further than this from the shape is not matched (caller shows the raw GPS point). */
export const MATCH_MAX_OFFSET_M = 60;
/** Backward tolerance from the previous match, absorbing along-track GPS noise. */
export const MATCH_BACK_TOL_M = 30;
/** Forward search window of the exported `matchToTrajeto` when no elapsed time is known. */
export const MATCH_DEFAULT_AHEAD_M = 2000;
/** Engine forward window = max(MIN, dt × MATCH_MAX_SPEED_MPS + SLACK). */
export const MATCH_MIN_AHEAD_M = 300;
export const MATCH_AHEAD_SLACK_M = 150;
export const MATCH_MAX_SPEED_MPS = 25;
/** Cost added (metres) per metre of distance between a candidate and the expected position. */
export const MATCH_EXPECTED_WEIGHT = 0.02;
/** Cost (metres) for a candidate segment pointing opposite to the reported heading. */
export const MATCH_HEADING_PENALTY_M = 60;
/** Heading is trusted only above this speed. */
export const MATCH_HEADING_MIN_SPEED_KMH = 4;
/** Whether the heading is used when the fix reports no speed (speedKmh null). */
export const MATCH_HEADING_UNKNOWN_SPEED = true;
/** Cost (metres) for a candidate far from the operator's progressPct hint. */
export const MATCH_PROGRESS_PENALTY_M = 40;
/** Progress mismatch (fraction of trajeto length) that earns the full progress penalty. */
export const MATCH_PROGRESS_TOL_FRAC = 0.2;
/** A previous match this close to the end may restart at the beginning (new trip). */
export const MATCH_END_ZONE_M = 400;
export const MATCH_START_ZONE_M = 400;
/** Extra cost of a new-trip candidate, so a bus waiting at the closing point of a loop stays put. */
export const MATCH_RESTART_MARGIN_M = 15;
/** Consecutive windowed misses after which a backward fresh match is accepted as a reset. */
export const MATCH_RESET_AFTER_MISSES = 2;
/** Spatial index cell size. */
export const INDEX_CELL_M = 100;

// ── Feed heading convention (heading.ts) ───────────────────────────────────
/** Fix pairs at most this far apart in time, and at least this far apart in space, score it. */
export const HEADING_CAL_MAX_DT_S = 60;
export const HEADING_CAL_MIN_DISP_M = 80;
/** Pairs needed before the math convention may be adopted. */
export const HEADING_CAL_MIN_N = 20;
/** The math convention is adopted when it costs less than this share of the compass one. */
export const HEADING_CAL_RATIO = 0.5;

// ── Fix sanity ──────────────────────────────────────────────────────────────
/** A fix this far (m) from the last good one, at an implied speed above FIX_MAX_KMH, is held. */
export const FIX_JUMP_MIN_M = 300;
export const FIX_MAX_KMH = 120;

// ── Direction evidence (direction.ts) ──────────────────────────────────────
/** A fix this far behind the previous match (m) is movement against the trajeto… */
export const DIR_NOISE_M = 25;
/** …when the two fixes are at most this far apart in time (s). */
export const DIR_MAX_DT_S = 120;
/** One step back longer than this (m), or this many consecutive steps back, re-evaluate. */
export const DIR_BIG_STEP_M = 60;
export const DIR_BACK_STEPS = 2;
/** A heading this far from the matched segment, while moving at least this fast, is against it. */
export const DIR_AGAINST_HEADING_DEG = 120;
export const DIR_HEADING_MIN_SPEED_KMH = 10;
/** Another pass of the shape at least this far along (m) makes a first fix ambiguous. */
export const AMBIG_MIN_SEP_M = 200;

// ── Prediction ──────────────────────────────────────────────────────────────
/** Full estimated speed is applied up to this fix age… */
export const PREDICT_FULL_SPEED_S = 45;
/** …then speed ramps linearly to zero over this many seconds (a silent bus stops). */
export const PREDICT_DECAY_S = 45;
/** The vehicle's own speed drives this many seconds of prediction; the learned profile the rest. */
export const PREDICT_OWN_SPEED_S = 20; // real: 5 → 20
/**
 * A bus reporting speed 0 (ignition on) is held this long, then resumes at the learned
 * profile. Holding it forever ("stays put") measured p90 151 m vs 114 m in the simulator.
 */
export const PREDICT_STOPPED_HOLD_S = 8;
/**
 * A bus reporting no speed (null: the upstream omits zero, so mostly stopped or slow) is held
 * this long before following the learned profile.
 */
export const PREDICT_NULL_HOLD_S = 0;
/**
 * Unmatched buses (no trajeto, or off the shape) are dead-reckoned along their heading at their
 * reported speed for up to this many seconds of fix age; 0 shows the raw fix.
 */
export const PREDICT_DEAD_RECKON_S = 0;
/** A bus is never drawn further than this (m) along its shape past its last fix. */
export const PREDICT_MAX_AHEAD_M = 1000;
/** Weight of the along-shape speed (between last fixes) versus the instantaneous speedKmh. */
export const SPEED_ALONG_WEIGHT = 0.5;
/** Along-shape speed uses matched fixes no older than this (relative to the newest). */
export const SPEED_HISTORY_S = 90;
export const SPEED_HISTORY_N = 4;
/** Below this time span the along-shape speed is too noisy and is ignored. */
export const SPEED_MIN_SPAN_S = 3;
export const SPEED_MAX_MPS = 22;
/** Visual convergence after a correction. */
export const CONVERGE_MS = 1000;
/** Corrections larger than this jump instead of animating. */
export const TELEPORT_M = 400;
/** A marker never moves back along the shape for a correction smaller than this. */
export const NOISE_TOL_M = 25;
/**
 * A fix that lands behind the displayed marker makes it wait in place (never move backwards)
 * until the prediction catches up, for at most DISPLAY_HOLD_MAX_S; a gap beyond
 * DISPLAY_HOLD_MAX_M is a wrong match and is resolved by a jump.
 */
export const DISPLAY_HOLD_MAX_M = 400;
export const DISPLAY_HOLD_MAX_S = 600;
/** Displayed bearing on a trajeto: shape chord from this far behind to this far ahead (m). */
export const BEARING_BACK_M = 100;
export const BEARING_AHEAD_M = 30;
/** A displacement between fixes at least this far apart counts as movement evidence… */
export const BEARING_MOVE_MIN_M = 40;
/** …and at most this far apart in time. */
export const BEARING_MOVE_MAX_DT_S = 120;
/** VehicleView.offsetM of a bus off its shape is searched up to this distance (m). */
export const OFFSET_SEARCH_M = 2000;
/** View flagged stale beyond this fix age. */
export const STALE_AFTER_S = 180;

// ── ETA model ───────────────────────────────────────────────────────────────
export const MODEL_SEGMENT_M = 200;
export const DEFAULT_SPEED_KMH = 18;
/** Schedule-derived prior speeds outside this range are ignored. */
/** Weight of the schedule pace versus DEFAULT_SPEED_KMH in the cold-start prior. */
export const PRIOR_SCHEDULE_WEIGHT = 1;
export const PRIOR_MIN_KMH = 6;
export const PRIOR_MAX_KMH = 45;
/** EWMA weight of one full traversal of a segment. */
export const MODEL_ALPHA = 0.25;
/** Trajeto-wide EWMA: one "observation" is this many metres travelled. */
export const MODEL_TRAJ_EWMA_M = 5000;
/** Prior strength of the trajeto average inside a segment, in traversals. */
export const MODEL_SEG_PRIOR_N = 0.5;
/** Prior strength of the default speed inside the trajeto average, in metres. */
export const MODEL_TRAJ_PRIOR_M = 12000; // real: 1000 → 12000
/** Learned entries lose half their weight per this age. */
export const MODEL_HALF_LIFE_MS = 24 * 3600 * 1000;
/** Fix pairs further apart than this are not used for learning. */
export const MODEL_MAX_OBS_DT_S = 150;
/** Stationary time longer than this per observation is not attributed (layover, breakdown). */
export const MODEL_MAX_DWELL_S = 120;
/** Stationary time inside the terminal zones is layover, not travel. */
export const MODEL_TERMINAL_ZONE_M = 150;

/**
 * Network-wide factor (observed / expected travel time, all trajetos) scaling the cold-start
 * prior. Prior strength in seconds of evidence; 0 disables the factor.
 */
export const MODEL_FLEET_PRIOR_S = 300;
/**
 * The factor a timetable pace starts from, before the phone has seen any bus move: buses run faster
 * than the timetable, and starting at 1 made riders who had just opened the app miss buses. Chosen on
 * one recording and checked on two others (docs/avaliacao-previsoes.md, "App recém-aberto").
 */
export const MODEL_FLEET_START = 0.85;
/** The fleet factor forgets half its evidence per this much wall time (traffic changes by hour). */
export const MODEL_FLEET_HALF_LIFE_MS = 30 * 60 * 1000;
export const MODEL_FLEET_MIN = 0.5;
export const MODEL_FLEET_MAX = 2;
/**
 * Per-vehicle pace ratio (observed / model time over its recent fixes) applied to its prediction
 * and ETAs. Prior strength in seconds; 0 disables it.
 */
export const VEHICLE_RATIO_PRIOR_S = 600;
/** Evidence kept for the vehicle ratio: each observation keeps exp(-dt / this) of the old. */
export const VEHICLE_RATIO_MEMORY_S = 300;
export const VEHICLE_RATIO_MIN = 0.8;
export const VEHICLE_RATIO_MAX = 1.25;

/**
 * Learned times per stretch (stretch.ts): passages the profile is worth against the recent pace, and
 * the age at which a recent pace is dropped. Not measured yet: tune on the scoreboard before use.
 */
export const RECENT_PACE_PRIOR_N = 3;
export const RECENT_PACE_MAX_AGE_MS = 30 * 60 * 1000;

// ── Arrivals ────────────────────────────────────────────────────────────────
/** A stop up to this far behind the predicted position still counts as "not passed". */
export const STOP_PASSED_TOL_M = 10;
/** A silent bus (no longer moved on the map) gives no arrival time either. */
export const ARRIVAL_MAX_AGE_S = STALE_AFTER_S;
/** Model weight in the blend = n / (n + this), n = learned traversals of the stretch. */
export const BLEND_HALF_N = 0.5;
export const BLEND_MAX_MODEL_WEIGHT = 0.95;
/** Below this learned weight with an operator forecast, the source is `operadora`. */
export const BLEND_MIN_MODEL_N = 0.05;

// ── Trajeto inference (buses the feed reports without a trajeto, or with a wrong one) ──────
/** Candidate trajetos are those whose shape passes within this distance of the fix. */
export const INFER_CAND_RADIUS_M = 40;
/** Cell size of the network-wide trajeto index. */
export const INFER_INDEX_CELL_M = 100;
/** Fixes kept per vehicle to score a candidate that appears late (backfill). */
export const INFER_HISTORY_N = 8;
/** Evidence is gathered only after the bus moved this far since the last scored fix. */
export const INFER_MOVE_MIN_M = 20;
/** Each scored fix keeps this share of the older evidence (window of about 1 / (1 - x) fixes). */
export const INFER_DECAY = 0.9;
/** Lateral GPS noise (m) of the offset term −½(offset/σ)². */
export const INFER_OFFSET_SIGMA_M = 12;
/** Cap of any single quadratic term, so one outlier fix cannot decide alone. */
export const INFER_TERM_CAP = 8;
/** Penalty of a fix with no match in the candidate's forward window and none anywhere. */
export const INFER_MISS = 10;
/** Penalty of a fix that matches the candidate only outside its forward window (re-anchor). */
export const INFER_REANCHOR = 6;
/** Along-shape progress may differ from the straight-line displacement by TOL + FRAC × it. */
export const INFER_PROG_TOL_M = 25;
export const INFER_PROG_TOL_FRAC = 0.35;
export const INFER_PROG_SIGMA_M = 30;
/**
 * Weight of the reported heading's disagreement with the shape, (1 − cos Δ) / 2. Weak: the
 * upstream bearing is sometimes 180° off while the bus moves (seen on the recording).
 */
export const INFER_HEADING_W = 1;
/** Weight of the displacement direction versus the matched shape chord, (1 − cos Δ) / 2… */
export const INFER_DIR_W = 4;
/** …used once the bus moved at least this far between scored fixes. */
export const INFER_DIR_MIN_M = 30;
/** Cost per scored fix of the "on no trajeto" hypothesis (deadheading, garage). */
export const INFER_NONE_COST = 4;
/** A candidate this far behind the leader is dropped. */
export const INFER_DROP_GAP = 25;
/** After this long without a scored fix the inference starts over. */
export const INFER_STALE_MS = 10 * 60 * 1000;
/** A dropped candidate is not re-added (re-scored on the history) for this many scored fixes. */
export const INFER_BAN_FIXES = 8;
/** Consecutive misses (no match at all) after which a candidate is dropped. */
export const INFER_DROP_MISSES = 2;
/** Acceptance: leader ahead of the runner-up (and of "none") by this margin… */
export const INFER_ACCEPT_MARGIN = 12;
/** …on this many consecutive scored fixes… */
export const INFER_ACCEPT_STREAK = 2;
/** …after this much forward travel along its shape. */
export const INFER_ACCEPT_TRAVEL_M = 600;
/**
 * Patience: a leader that keeps at least this margin, with this much forward travel along its
 * shape, is accepted although it never reached INFER_ACCEPT_MARGIN.
 */
export const INFER_PATIENT_MARGIN = 9;
export const INFER_PATIENT_TRAVEL_M = 3000;
/**
 * Unique stretch: a moving fix within UNIQ_OFFSET_M of a line's shape, with no other public
 * line's shape within INFER_CAND_RADIUS_M, adds UNIQ_BONUS to that line's candidates, up to
 * UNIQ_CAP, kept (not decayed) while the candidate stays continuous: a bus that came along one
 * line's own streets keeps that line through the streets it shares.
 */
export const INFER_UNIQ_BONUS = 3;
export const INFER_UNIQ_CAP = 9;
export const INFER_UNIQ_OFFSET_M = 25;
/** An accepted trajeto is released when another candidate leads it by this margin. */
export const INFER_RELEASE_MARGIN = 4;
/**
 * Bonus for the line this bus last had in the feed (same session, persisted table or the proxy's
 * /api/memoria), while the feed labels almost nobody (INFER_QUIET_SHARE). Above
 * INFER_ACCEPT_MARGIN, so in a street 16 to 53 lines share the remembered line can win once the
 * movement fits it (night of 2026-12-05: 8 could not).
 */
export const INFER_LINE_PRIOR = 14;
/** The same bonus by day, when about half the fleet is labelled (the replay's value). */
export const INFER_DAY_LINE_PRIOR = 8;
/**
 * The night rules (INFER_LINE_PRIOR, patience, unique stretches, line variants) apply while
 * fewer than this share of recent fixes carry a feed line (none did at 23 h, about half by day).
 * Hold and carry over stay night-only in the app (`dayHoldCarry` in src/engine/infer.ts).
 * Counts decay with INFER_QUIET_TAU_MS; at least INFER_QUIET_MIN_FIXES are needed.
 */
export const INFER_QUIET_SHARE = 0.1;
export const INFER_QUIET_TAU_MS = 10 * 60 * 1000;
export const INFER_QUIET_MIN_FIXES = 20;
/** The line prior is full for a memory this recent, half when older (from an earlier day). */
export const INFER_LINE_PRIOR_FULL_MS = 12 * 3600 * 1000;
/**
 * By day (feed not quiet), an unlabelled bus takes the line it last reported in this service day
 * once it travels this far along it since the feed last reported a line for it, without the margin
 * over other lines: the remembered line is right far more often than the margin can prove it on
 * streets many lines share. The collector having seen it travel this far (/api/memoria) counts the
 * same, in the direction it followed only.
 */
export const INFER_MEM_ASSIGN_M = 200;
/** A service day starts at 03:00 local: a bus can change lines overnight, so older memory is only a prior. */
export const INFER_SERVICE_DAY_START_MS = 3 * 3600 * 1000;
/** Extra bonus for the trajeto that should follow the one the feed last reported (recent). */
export const INFER_NEXT_PRIOR = 5;
/** "Recent" for INFER_NEXT_PRIOR. */
export const INFER_RECENT_MS = 30 * 60 * 1000;
/** A feed trajeto left beyond this share of its length counts as finished (next = sibling). */
export const INFER_FINISHED_FRAC = 0.75;
/** The id → line table forgets entries older than this. */
export const INFER_MEMORY_MAX_AGE_MS = 14 * 24 * 3600 * 1000;
/** Bonus of the feed's own trajeto against its siblings (wrong-pattern repair). */
export const INFER_FEED_PRIOR = 6;
/** Bonus when stopped within this distance of one of the candidate's stops. */
export const INFER_STOP_TOL_M = 25;
export const INFER_STOP_BONUS = 0.5;
/**
 * An accepted inference survives this many consecutive fixes that match nowhere on its shape (a
 * detour, a stretch the shape gets wrong) before it is released; meanwhile the bus is drawn at
 * its fix, off-route, and stays out of arrivals.
 */
export const INFER_HOLD_MISSES = 2;
/**
 * By day, an accepted inferred trajeto that is re-anchored is kept only when the re-anchor puts
 * the bus back where it was before a forward jump along the shape this recent (progress far beyond
 * the fix's own displacement, as on a looping route: the 604 at 07:00 on 2026-12-15, 1257 m for
 * about 220 m, undone at 07:01). A bus that really runs the other way is released as before.
 */
export const INFER_JUMP_UNDO_MS = 3 * 60 * 1000;
/**
 * ...and lands within the straight-line displacement since the jump times this (a looping route
 * runs further than the crow flies: 631 m along the shape for 379 m on the 604) of where it was.
 */
export const INFER_JUMP_UNDO_STRETCH = 2;
/**
 * After a trip the engine attributed (accepted over twice INFER_ACCEPT_TRAVEL_M), the same line
 * keeps the line prior for INFER_RECENT_MS and the trip that should follow (the other direction
 * after a finished trip, the same trajeto after a mid-trip loss) needs only this share of
 * INFER_ACCEPT_TRAVEL_M to be accepted again.
 */
export const INFER_CONT_TRAVEL_FRAC = 0.4;
/**
 * The line this bus last reported (today, full INFER_LINE_PRIOR) is accepted after this share of
 * INFER_ACCEPT_TRAVEL_M when the timetable has a trip of it that could be there now (without
 * schedules loaded, the full travel: a wrong memory would otherwise be acted on too soon).
 */
export const INFER_MEM_TRAVEL_FRAC = 0.33;

// ── Timetable evidence (schedules.json, when the app has loaded it) ─────────────────────────
/** Cuiabá is UTC−4 all year (no daylight saving since 2019): local time of the timetable. */
export const TIMETABLE_UTC_OFFSET_MS = -4 * 3600 * 1000;
/**
 * Penalty for a candidate trajeto with no planned trip that could be at the bus's point now:
 * departure + planned share of the trip time, early by at most EARLY_S + EARLY_FRAC × that share
 * (night buses run ahead of the timetable), late by at most LATE_S + LATE_FRAC × it.
 */
export const INFER_TT_OFF = 8;
export const INFER_TT_EARLY_S = 240;
export const INFER_TT_EARLY_FRAC = 0.35;
export const INFER_TT_LATE_S = 900;
export const INFER_TT_LATE_FRAC = 0.5;
/**
 * Bonus for a candidate the bus left from its first stop (seen within START_M of the start, then
 * beyond) between DEP_EARLY_S before and DEP_LATE_S after one of its planned departures.
 */
export const INFER_TT_DEP_BONUS = 6;
export const INFER_TT_START_M = 300;
export const INFER_TT_DEP_EARLY_S = 180;
export const INFER_TT_DEP_LATE_S = 480;
