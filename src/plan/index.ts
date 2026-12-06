/** "Como chegar" transit router: public entry points. See src/plan/README.md. */
export {
  buildPlanIndex,
  planIndexFor,
  KNOWN_SUSPECT_TRAJETOS,
  type PlanIndex,
  type PlanIndexOptions,
} from './index-build';
export { planTrips, DEFAULT_LIMIT, DEFAULT_MAX_TRANSFERS, DEFAULT_MAX_WALK_M } from './router';
export { stopsServing } from './router-stops';
export { enrichWithLive } from './router-live';
export { DEFAULT_ROUTER_PARAMS, DEFAULT_WALK, type RouterParams } from './router-time';
export type * from './types';
