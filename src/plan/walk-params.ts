/** Walking constants, shared by the router (no DOM or Vite types: scripts/eval runs it in Node). */

/**
 * Default walking speed, m/s: the pedestrian reference speed of CONTRAN's Manual Brasileiro de
 * Sinalização de Trânsito, Vol. V (semafórica), item 4.2.3 [d], as quoted in CET-SP Nota Técnica
 * 285. The manual allows lower values where riders walk slower; so does `speedMps`.
 */
export const WALK_SPEED_MPS = 1.2;

/**
 * Route length over straight-line distance, median of 40 stop → landmark pairs (150–1200 m) on
 * the OSRM foot profile in Cuiabá and Várzea Grande: p50 1.36, p75 1.68, p90 2.65.
 */
export const DETOUR_FACTOR = 1.36;
