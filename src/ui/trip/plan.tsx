/**
 * The lazy "Como chegar" chunk: planner (src/plan), plan index, trip views and their styles.
 * Loaded by `loadTrip` (src/state/trip.ts) when a destination is first set or a `para` URL opens;
 * the entry renders these parts once `tripModule` is set.
 */
import '../styles/plan.css';

export { TripView } from './TripView';
export { ChooseView, MapPickPanel, MapPressCard, PickCrosshair } from './Choose';
export { NearDest, StopDest } from './StopFirst';
export { DestinationBar } from './shared';
export { tripTitle } from './title';
