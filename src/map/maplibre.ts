// Everything MapLibre lives behind this module so it ships as its own lazy chunk.
import 'maplibre-gl/dist/maplibre-gl.css';
import { setWorkerUrl } from 'maplibre-gl';
// MapLibre 6 resolves its worker relative to its own module URL, which neither the Vite dev
// optimiser nor the production bundle provides. Emit the worker as an asset and point at it.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';

setWorkerUrl(workerUrl);

export * from 'maplibre-gl';
