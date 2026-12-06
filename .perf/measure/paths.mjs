import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PERF = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const ROOT = path.resolve(PERF, '..');
export const DIST = path.join(PERF, '.dist');
/** Measurement-only build with the dev fakes compiled in (VITE_PARADA_FAKES=1), for the runtime group. */
export const DIST_FAKES = path.join(PERF, '.dist-fakes');
/** Production build for the data group only, so a parallel run of the other groups cannot swap it. */
export const DIST_DATA = path.join(PERF, '.dist-data');
