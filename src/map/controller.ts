/**
 * MapLibre map and its layers. Lives in the lazy map chunk together with maplibre-gl.
 * Reacts to signals directly; per-frame vehicle updates go straight to the GeoJSON source.
 */
import { computed, effect } from '@preact/signals';
import { MAP_BOUNDS, MAP_CENTER } from '../core/config';
import {
  following,
  getEngine,
  mapScope,
  motion,
  network,
  pageHidden,
  selectedLineId,
} from '../state/app';
import { displayStateOf, vehicleLine, vehicleSentido } from '../state/vehicles';
import type { Network, Sentido, VehicleView } from '../core/types';
import {
  mapCommand,
  mapVisible,
  isWide,
  mapCardPx,
  navSpacePx,
  mapPadding,
  reducedMotion,
  sheetVisiblePx,
  safeTop,
} from '../state/layout';
import { adjusting, locPhase, userPos } from '../state/location';
import { MARK, markOnce } from '../state/marks';
import { otherDirection, stopsOnMap } from '../state/prefs';
import { saverOn } from '../state/saver';
import { navigate, route, type Route } from '../state/router';
import { mapBridge, pressedAt, tripDraw, tripFrame, type TripDraw } from '../state/trip';
import { mapStyleUrl } from '../state/theme';
import { BASEMAP_AREA_NAMES, muteStyle } from './basemap';
import { loadBairros } from './bairros';
import {
  BUS_FILLS,
  BUS_SHAPES,
  busIconId,
  drawBeam,
  drawBus,
  drawChevron,
  drawRing,
  drawSelected,
  type BusFill,
  type BusShape,
  type SelectedBus,
} from './busIcon';
import {
  activeTrajetoId,
  dirKey,
  emptyFC,
  lineBounds,
  routeFC,
  routeStopsFC,
  routeStopsMinZoom,
  stopsFC,
  trajetoOf,
  travelledFC,
  vehiclesFC,
  type VehicleProps,
} from './layers';
import * as ml from './maplibre';
import { DIR_KEYS, readPalette, type MapPalette } from './palette';

/** From this zoom on the tiles name every street, not only the avenues. */
const STREET_NAMES_ZOOM = 14;

const SRC = {
  bairros: 'parada-bairros',
  veh: 'parada-veh',
  stops: 'parada-stops',
  route: 'parada-route',
  done: 'parada-route-done',
  open: 'parada-open',
  routeStops: 'parada-route-stops',
  trip: 'parada-trip',
  tripPts: 'parada-trip-pts',
};
const L = {
  bairros: 'parada-bairros',
  routeOther: 'parada-route-other',
  routeCasing: 'parada-route-casing',
  route: 'parada-route-line',
  routeDone: 'parada-route-done',
  routeArrows: 'parada-route-arrows',
  routeKeepOut: 'parada-route-keep-out',
  routeStops: 'parada-route-stops',
  routeEnds: 'parada-route-ends',
  stops: 'parada-stops',
  stopLabels: 'parada-stop-labels',
  stopSelHalo: 'parada-stop-sel-halo',
  stopSel: 'parada-stop-sel',
  vehOff: 'parada-veh-off',
  vehPing: 'parada-veh-ping',
  vehBeam: 'parada-veh-beam',
  veh: 'parada-veh',
  vehOpen: 'parada-veh-open',
  vehLabel: 'parada-veh-label',
  tripWalk: 'parada-trip-walk',
  tripWalkEst: 'parada-trip-walk-est',
  tripCasing: 'parada-trip-casing',
  tripRide: 'parada-trip-ride',
  tripArrows: 'parada-trip-arrows',
  tripStops: 'parada-trip-stops',
  tripBoard: 'parada-trip-board',
  tripAlight: 'parada-trip-alight',
  tripDest: 'parada-trip-dest',
  tripOrigin: 'parada-trip-origin',
  tripLabels: 'parada-trip-labels',
};

/** The open itinerary (or the destination and its stops) as two GeoJSON collections. */
function tripFC(d: TripDraw | null): { lines: unknown; pts: unknown } {
  const pairs = (flat: readonly number[]) => {
    const out: [number, number][] = [];
    for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i]!, flat[i + 1]!]);
    return out;
  };
  const lines = (d?.legs ?? []).map((l) => ({
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: pairs(l.shape) },
    properties:
      l.kind === 'ride' ? { k: 'ride', dir: l.sentido } : { k: l.routed ? 'walk' : 'walk-est' },
  }));
  const pts = (d?.points ?? []).map((p) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
    properties: { k: p.kind, id: p.id ?? '', dir: p.sentido ?? 'none', label: p.label ?? '' },
  }));
  return {
    lines: { type: 'FeatureCollection', features: lines },
    pts: { type: 'FeatureCollection', features: pts },
  };
}
const FONT = ['Noto Sans Bold'];
/**
 * From this zoom on, on the home map, buses with a line carry their number wherever it does not
 * collide with another label (higher priority first). With a line selected only the selected
 * bus is labelled, with its fleet number, always.
 */
// Measured: from 11.5 the home map's 450 labels enter collision placement at the start zoom (12)
// and panning there costs ~7 long tasks per 10 s (pnpm perf, runtime); from 12.5 it costs none.
const LABEL_ZOOM = 12.5;
/** Buses with no line show "Carro <n>" from here, after every line number has had its place. */
const FLEET_LABEL_ZOOM = 14;
/** Below this zoom buses use the small drawing (no windows or roof boxes). */
const SMALL_ZOOM = 12;
const CHEVRON = 'parada-chevron';
/** A clear square laid along the open route: place names below it are placed clear of the route. */
const KEEP_OUT = 'parada-keep-out';
const SELECTED = 'parada-bus-open';
const BEAM = 'parada-beam';
/** The camera's flight to a chosen bus, the ring around it and a new direction's route. */
const FLIGHT_MS = 950;
const PING_MS = 600;
const TRACE_MS = 750;
/** The open bus is redrawn only when its heading changes by this much. */
const REDRAW_DEG = 3;
const RING = 'parada-ring';
const FLAG = 'parada-flag';
/** Room around a framed trip; the trailing side clears the zoom and location controls. */
const TRIP_FIT_PAD = { top: 40, bottom: 40, left: 40, right: 72 };
/**
 * Room around a framed line, inside the map padding (which already clears the map card, the
 * sheet and the tab bar): a bus marker or terminal dot at the route's end stays whole.
 */
const LINE_FIT_PAD = 28;
/** Ordinary stops from this zoom; terminals (`t` 1, TERMINAL_LINES or more lines) from 11. */
const STOPS_ZOOM = 14;
const TERMINALS_ZOOM = 11;

/**
 * Which stops the stops layer and its labels draw. Terminals no longer come early (owner, 2026-12): every stop from
 * `fromZoom` ("Pontos no mapa" on) or terminals only (off). A view about one line, bus or trip
 * keeps other lines' terminals out until `fromZoom` too: 125 of the network's 3 022 stops have
 * 8+ lines, and at city zoom they crowded the open line.
 */
function stopsFilter(all: boolean, fromZoom: number, early: boolean): ml.FilterSpecification {
  const t: ml.FilterSpecification = ['==', ['get', 't'], 1];
  const z: ml.FilterSpecification = ['>=', ['zoom'], fromZoom];
  if (early) return all ? ['any', t, z] : t;
  return all ? z : ['all', t, z];
}
/** The destination's ink flag on a casing outline. */
function drawFlag(ink: string, casing: string, ratio: number): ImageData {
  const size = Math.round(24 * ratio);
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d')!;
  g.scale(ratio, ratio);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  const path = () => {
    g.beginPath();
    g.moveTo(4, 22);
    g.lineTo(4, 3);
    g.lineTo(18, 3);
    g.lineTo(15, 8);
    g.lineTo(18, 13);
    g.lineTo(4, 13);
  };
  path();
  g.strokeStyle = casing;
  g.lineWidth = 5;
  g.stroke();
  path();
  g.fillStyle = ink;
  g.fill();
  g.strokeStyle = ink;
  g.lineWidth = 2;
  g.stroke();
  return g.getImageData(0, 0, size, size);
}

/** A colour per direction key, for paint expressions: the bus hues, or the route's deeper ones. */
const byDir = (
  p: MapPalette,
  key: 'dir' | 'c',
  set: 'dir' | 'route' = 'dir',
): ml.ExpressionSpecification => [
  'match',
  ['get', key],
  'ida',
  p[set].ida,
  'volta',
  p[set].volta,
  'none',
  p[set].none,
  p[set].unico,
];

/**
 * The open line's route (and a trip's ridden legs): 6 px at zoom 13, the width of a main avenue
 * there, so it reads over the street names and beside a bus. The casing adds 1.75 px each side.
 */
const ROUTE_WIDTH: ml.ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['zoom'],
  11,
  4.5,
  13,
  6,
  16,
  8.5,
];
const ROUTE_CASING_WIDTH: ml.ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['zoom'],
  11,
  8,
  13,
  9.5,
  16,
  12,
];

/** Sprite density: at least 2× so a bus stays crisp when MapLibre scales it up. */
const spriteRatio = () => Math.min(3, Math.max(2, Math.ceil(globalThis.devicePixelRatio || 1)));

export function mountMap(container: HTMLElement): () => void {
  const map = new ml.Map({
    container,
    style: mapStyleUrl.peek(),
    center: [MAP_CENTER.lng, MAP_CENTER.lat],
    zoom: 12,
    minZoom: 10,
    maxZoom: 18,
    maxBounds: MAP_BOUNDS,
    attributionControl: false,
    dragRotate: false,
    pitchWithRotate: false,
    fadeDuration: 0,
    // Greyscale basemap: the route, the stops and the buses are the only saturated things.
    transformStyle: (_prev, next) => muteStyle(next),
  });
  // Dev builds only (the e2e suite runs on them): the map, so a spec can project what it draws.
  if (import.meta.env.DEV) (globalThis as { __paradaMap?: unknown }).__paradaMap = map;
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.addControl(new ml.AttributionControl({ compact: true }), 'top-right');

  let styleReady = false;
  let disposed = false;
  const disposers: (() => void)[] = [];
  const dur = (ms: number) => (reducedMotion.peek() ? 0 : ms);
  const geo = (id: string) => map.getSource(id) as ml.GeoJSONSource | undefined;

  // ------------------------------------------------------------ layers

  function addLayers(): void {
    const p = readPalette();
    for (const id of Object.values(SRC)) {
      // The route measures its own length, so a new direction can be traced along it.
      if (!map.getSource(id))
        map.addSource(id, {
          type: 'geojson',
          data: emptyFC() as never,
          lineMetrics: id === SRC.route,
          // Bairro names are points: tiles cut at zoom 12 serve every closer zoom, so a zoom
          // past 12 lays no name out again.
          ...(id === SRC.bairros ? { maxzoom: 12 } : {}),
        });
    }
    const pr = spriteRatio();
    const image = (id: string, img: ImageData) => {
      if (map.hasImage(id)) map.removeImage(id);
      map.addImage(id, img, { pixelRatio: pr });
    };
    // Drawn once per style load, only the images a bus can use (33): a grey bus is never
    // "provável" (an inferred line is a line), and the token has no small variant (it has no
    // details to drop). Each image is heap and atlas memory: perf's heap_journey_mb counts them.
    for (const dir of DIR_KEYS)
      for (const shape of BUS_SHAPES)
        for (const fill of BUS_FILLS) {
          if (dir === 'none' && fill === 'p') continue;
          const id = busIconId(dir, shape, fill);
          const spec = { color: p.dir[dir], dir, shape, fill, small: false };
          image(id, drawBus(p, spec, pr));
          if (shape === 'h') image(`${id}-s`, drawBus(p, { ...spec, small: true }, pr));
        }
    image(RING, drawRing(p, pr));
    image(CHEVRON, drawChevron(p.casing, pr));
    const side = Math.round(14 * pr);
    image(KEEP_OUT, new ImageData(side, side));
    image(FLAG, drawFlag(p.selected, p.casing, pr));
    // Blue light by day (white would not show on the light map), warm white by night.
    const night = getComputedStyle(document.documentElement).colorScheme.includes('dark');
    image(BEAM, drawBeam(night ? '#fff0c8' : p.dir.ida, pr));
    palette = p;
    openKey = '';
    image(SELECTED, drawSelected(p, openBus, pr));

    const add = (layer: ml.LayerSpecification) => {
      if (!map.getLayer(layer.id)) map.addLayer(layer);
    };
    // Bairro names (bairros.ts): under the basemap's road and town names, which are placed first
    // and keep their room (avenues and highways stay named), and under all of Parada's layers, so
    // the route, stops and buses draw over them and a name never covers a bus or the line. Most
    // important first where two collide.
    const roadNames = map
      .getStyle()
      .layers.find(
        (l) => (l as { 'source-layer'?: string })['source-layer'] === 'transportation_name',
      );
    if (!map.getLayer(L.bairros))
      map.addLayer(
        {
          id: L.bairros,
          type: 'symbol',
          source: SRC.bairros,
          layout: {
            'text-field': ['get', 'nome'],
            'text-font': ['Noto Sans Regular'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 11, 11.5, 13, 13, 16, 14],
            'text-max-width': 8,
            'text-padding': 6,
            'symbol-sort-key': ['get', 'k'],
          },
          paint: {
            'text-color': p.place,
            'text-halo-color': p.halo,
            'text-halo-width': 1.6,
            'text-halo-blur': 0.5,
          },
        },
        roadNames?.id,
      );
    const routeWidth = ROUTE_WIDTH;
    add({
      id: L.routeCasing,
      type: 'line',
      source: SRC.route,
      filter: ['==', ['get', 'active'], 1],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.casing,
        'line-width': ROUTE_CASING_WIDTH,
      },
    });
    // The other direction (owner, 2026-12-05): only the selected one is emphasised, so the
    // other is a thin neutral line under it, with no direction colour, casing, chevrons or offset.
    add({
      id: L.routeOther,
      type: 'line',
      source: SRC.route,
      filter: ['==', ['get', 'active'], 0],
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
        visibility: otherDirection.peek() ? 'visible' : 'none',
      },
      paint: {
        'line-color': p.dir.none,
        'line-opacity': 0.55,
        'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 16, 2.5],
      },
    });
    add({
      id: L.route,
      type: 'line',
      source: SRC.route,
      filter: ['==', ['get', 'active'], 1],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': byDir(p, 'dir', 'route'), 'line-width': routeWidth },
    });
    // Travel direction along the selected line: the second cue beside colour.
    add({
      id: L.routeArrows,
      type: 'symbol',
      source: SRC.route,
      filter: ['==', ['get', 'active'], 1],
      minzoom: 12,
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': ['interpolate', ['linear'], ['zoom'], 12, 70, 16, 110],
        'icon-image': CHEVRON,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.7, 16, 1],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    });
    // The route keeps place names off itself (brief of 2026-12-14: names never cover the route):
    // clear squares every 12 px along it, always placed and claiming their room, so the bairro
    // and basemap names under them land beside the line instead of being cut by it.
    add({
      id: L.routeKeepOut,
      type: 'symbol',
      source: SRC.route,
      filter: ['==', ['get', 'active'], 1],
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': 12,
        'icon-image': KEEP_OUT,
        'icon-allow-overlap': true,
        'icon-ignore-placement': false,
      },
      paint: { 'icon-opacity': 0 },
    });
    // Every stop from STOPS_ZOOM (Ajustes "Pontos no mapa"); terminals bigger and from zoom 11,
    // whatever the switch says (owner: "terminals always").
    const term = (on: number, off: number): ml.ExpressionSpecification => [
      'case',
      ['==', ['get', 't'], 1],
      on,
      off,
    ];
    add({
      id: L.stops,
      type: 'circle',
      source: SRC.stops,
      // In a focused view the layer starts at STOPS_ZOOM, so its source is not tiled below it
      // (measured: from zoom 11 there, panning a line doubled the long tasks).
      minzoom: STOPS_ZOOM,
      filter: stopsFilter(stopsOnMap.peek(), STOPS_ZOOM, false),
      paint: {
        'circle-radius': [
          'interpolate',
          ['linear'],
          ['zoom'],
          TERMINALS_ZOOM,
          term(3, 2),
          STOPS_ZOOM,
          term(5, 3),
          17,
          term(8, 6),
        ],
        'circle-color': p.stopFill,
        'circle-stroke-color': p.stopStroke,
        'circle-stroke-width': term(2, 1.5),
      },
    });
    // The open line's stops: the middle ones only from the zoom where they leave the route
    // readable (routeStopsMinZoom, set per trajeto in syncStatic), the first and last always.
    add({
      id: L.routeStops,
      type: 'circle',
      source: SRC.routeStops,
      minzoom: 12,
      filter: ['!=', ['get', 'end'], 1],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 2.5, 16, 6],
        'circle-color': p.casing,
        'circle-stroke-color': byDir(p, 'dir', 'route'),
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 12, 1.5, 16, 2.5],
      },
    });
    // The selected direction's terminals: 1.6x a route stop with a thicker ring, at every zoom.
    add({
      id: L.routeEnds,
      type: 'circle',
      source: SRC.routeStops,
      filter: ['==', ['get', 'end'], 1],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 4, 16, 9.6],
        'circle-color': p.casing,
        'circle-stroke-color': byDir(p, 'dir', 'route'),
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 10, 2.5, 16, 4],
      },
    });
    add({
      id: L.stopLabels,
      type: 'symbol',
      source: SRC.stops,
      // Terminal names from zoom 14, every name from 16.
      minzoom: STOPS_ZOOM,
      filter: stopsFilter(stopsOnMap.peek(), 16, true),
      layout: {
        'text-field': ['get', 'nome'],
        'text-font': FONT,
        'text-size': 12,
        'text-anchor': 'top',
        'text-offset': [0, 0.8],
        'text-max-width': 9,
        'text-optional': true,
      },
      paint: { 'text-color': p.text, 'text-halo-color': p.halo, 'text-halo-width': 1.5 },
    });
    // Selected stop: an ink target with a soft ring, unlike any route stop.
    add({
      id: L.stopSelHalo,
      type: 'circle',
      source: SRC.stops,
      filter: ['==', ['get', 'id'], ''],
      paint: { 'circle-radius': 18, 'circle-color': p.selected, 'circle-opacity': 0.16 },
    });
    add({
      id: L.stopSel,
      type: 'circle',
      source: SRC.stops,
      filter: ['==', ['get', 'id'], ''],
      paint: {
        'circle-radius': 8,
        'circle-color': p.selected,
        'circle-stroke-color': p.casing,
        'circle-stroke-width': 3,
      },
    });
    // "Como chegar": walking legs (dashed when routed, dotted when estimated, never coloured),
    // ridden slices in their direction colour over the casing, board and alight stops, the
    // destination flag and the chosen origin.
    const isK = (k: string): ml.FilterSpecification => ['==', ['get', 'k'], k];
    add({
      id: L.tripWalk,
      type: 'line',
      source: SRC.trip,
      filter: isK('walk'),
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: { 'line-color': p.walk, 'line-width': 3, 'line-dasharray': [2, 1.5] },
    });
    add({
      id: L.tripWalkEst,
      type: 'line',
      source: SRC.trip,
      filter: isK('walk-est'),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': p.walk, 'line-width': 3, 'line-dasharray': [0.1, 1.6] },
    });
    add({
      id: L.tripCasing,
      type: 'line',
      source: SRC.trip,
      filter: isK('ride'),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.casing,
        'line-width': ROUTE_CASING_WIDTH,
      },
    });
    add({
      id: L.tripRide,
      type: 'line',
      source: SRC.trip,
      filter: isK('ride'),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': byDir(p, 'dir', 'route'), 'line-width': routeWidth },
    });
    add({
      id: L.tripArrows,
      type: 'symbol',
      source: SRC.trip,
      filter: isK('ride'),
      minzoom: 12,
      layout: {
        'symbol-placement': 'line',
        'symbol-spacing': ['interpolate', ['linear'], ['zoom'], 12, 70, 16, 110],
        'icon-image': CHEVRON,
        'icon-size': ['interpolate', ['linear'], ['zoom'], 12, 0.7, 16, 1],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    });
    add({
      id: L.tripStops,
      type: 'circle',
      source: SRC.tripPts,
      filter: isK('stop'),
      minzoom: 11,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 16, 6],
        'circle-color': p.casing,
        'circle-stroke-color': byDir(p, 'dir', 'route'),
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 16, 2.5],
      },
    });
    // Boarding: white fill, thick ring in the leg's colour, 1.6× a route stop.
    add({
      id: L.tripBoard,
      type: 'circle',
      source: SRC.tripPts,
      filter: isK('board'),
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 4, 16, 9.6],
        'circle-color': p.casing,
        'circle-stroke-color': byDir(p, 'dir', 'route'),
        'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 11, 3, 16, 4.5],
      },
    });
    // Alighting: an ink dot with a casing ring, no halo.
    add({
      id: L.tripAlight,
      type: 'circle',
      source: SRC.tripPts,
      filter: isK('alight'),
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 5, 16, 8],
        'circle-color': p.selected,
        'circle-stroke-color': p.casing,
        'circle-stroke-width': 3,
      },
    });
    add({
      id: L.tripOrigin,
      type: 'circle',
      source: SRC.tripPts,
      filter: isK('origin'),
      paint: {
        'circle-radius': 7,
        'circle-color': 'rgba(0,0,0,0)',
        'circle-stroke-color': p.selected,
        'circle-stroke-width': 3,
      },
    });
    add({
      id: L.tripDest,
      type: 'symbol',
      source: SRC.tripPts,
      filter: isK('dest'),
      layout: {
        'icon-image': FLAG,
        'icon-anchor': 'bottom-left',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    });
    add({
      id: L.tripLabels,
      type: 'symbol',
      source: SRC.tripPts,
      filter: [
        'any',
        ['in', ['get', 'k'], ['literal', ['board', 'alight', 'origin']]],
        ['all', ['==', ['get', 'k'], 'dest'], ['>=', ['zoom'], 14]],
      ],
      layout: {
        'text-field': ['get', 'label'],
        'text-font': FONT,
        'text-size': 12,
        'text-anchor': 'left',
        'text-offset': [1, 0],
        'text-max-width': 10,
        'text-optional': true,
      },
      paint: { 'text-color': p.text, 'text-halo-color': p.halo, 'text-halo-width': 1.5 },
    });
    const sel = (on: unknown, off: unknown): ml.ExpressionSpecification =>
      ['case', ['==', ['get', 'sel'], 1], on, off] as ml.ExpressionSpecification;
    // Ordinary buses are BUS_LEN (42 px) long at zoom 13, 34 px at zoom 11 and 48 px at 16; the
    // open line's other direction stays as small as before (19 to 27 px). The open bus has its own
    // image; its off-route ring is sized here.
    const sized = (on: number, off: number, dim: number): ml.ExpressionSpecification =>
      sel(on, ['case', ['==', ['get', 'dim'], 1], dim, off]);
    const busSize: ml.ExpressionSpecification = [
      'interpolate',
      ['linear'],
      ['zoom'],
      10,
      sized(0.97, 0.7, 0.45),
      13,
      sized(1.3, 1, 0.57),
      16,
      sized(1.54, 1.15, 0.65),
    ];
    // Off its trajeto: a dashed ring under the bus, sized with it (no fade, no colour of its own).
    add({
      id: L.vehOff,
      type: 'symbol',
      source: SRC.veh,
      filter: ['==', ['get', 'o'], 1],
      layout: {
        'icon-image': RING,
        'icon-size': busSize,
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    });
    add({
      id: L.veh,
      type: 'symbol',
      source: SRC.veh,
      filter: ['!=', ['get', 'sel'], 1],
      layout: {
        // Below SMALL_ZOOM a long bus switches to its small drawing; the token has only one.
        // The other direction's buses keep the small drawing at every zoom.
        'icon-image': [
          'step',
          ['zoom'],
          ['case', ['>=', ['get', 'b'], 0], ['concat', ['get', 'i'], '-s'], ['get', 'i']],
          SMALL_ZOOM,
          [
            'case',
            ['all', ['==', ['get', 'dim'], 1], ['>=', ['get', 'b'], 0]],
            ['concat', ['get', 'i'], '-s'],
            ['get', 'i'],
          ],
        ],
        'icon-size': busSize,
        'icon-rotate': ['case', ['>=', ['get', 'b'], 0], ['get', 'b'], 0],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    });
    // Competing labels, placed by priority (lower `lp` first) and dropped where they would
    // collide: line numbers from LABEL_ZOOM, buses with no line from FLEET_LABEL_ZOOM. With a
    // line selected none is labelled (vehiclesFC leaves `n` empty): the open bus carries its
    // fleet number on its roof.
    add({
      id: L.vehLabel,
      type: 'symbol',
      source: SRC.veh,
      filter: ['all', ['!=', ['get', 'sel'], 1], ['!=', ['get', 'n'], '']],
      layout: {
        'text-field': [
          'step',
          ['zoom'],
          '',
          LABEL_ZOOM,
          ['case', ['==', ['get', 'u'], 1], '', ['get', 'n']],
          FLEET_LABEL_ZOOM,
          ['get', 'n'],
        ],
        'text-font': FONT,
        'text-size': 12,
        'text-anchor': 'top',
        // Just past the bus's half-length at each zoom.
        'text-offset': [
          'interpolate',
          ['linear'],
          ['zoom'],
          10,
          ['literal', [0, 1.4]],
          13,
          ['literal', [0, 2]],
          16,
          ['literal', [0, 2.25]],
        ],
        'text-padding': 3,
        'symbol-sort-key': ['get', 'lp'],
      },
      paint: {
        'text-opacity': ['case', ['==', ['get', 's'], 1], 0.75, ['==', ['get', 'u'], 1], 0.75, 1],
        'text-color': p.text,
        'text-halo-color': p.halo,
        'text-halo-width': 2,
      },
    });
  }

  // ------------------------------------------------------------ the open bus and its motion

  let palette: MapPalette | null = null;

  /**
   * The open bus's layers (its ring, beam and drawing, over a source of one feature) and the
   * travelled part of its route. Added when a bus is first opened, so a map that never opens one
   * (and the home map's 450-bus pan) pays for none of them.
   */
  let openLayers = false;
  function ensureOpenLayers(): void {
    if (openLayers || !palette) return;
    openLayers = true;
    const p = palette;
    const openSize: ml.ExpressionSpecification = [
      'interpolate',
      ['linear'],
      ['zoom'],
      11,
      0.7,
      14,
      1,
    ];
    const add = (layer: ml.LayerSpecification, before: string) => {
      if (!map.getLayer(layer.id)) map.addLayer(layer, before);
    };
    // The part of the open bus's trajeto already behind it, washed toward the casing.
    add(
      {
        id: L.routeDone,
        type: 'line',
        source: SRC.done,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: {
          'line-color': p.casing,
          'line-opacity': 0.6,
          'line-width': ROUTE_WIDTH,
        },
      },
      L.routeArrows,
    );
    // One ring that opens around a bus as it is chosen (`ping`); invisible the rest of the time.
    add(
      {
        id: L.vehPing,
        type: 'circle',
        source: SRC.open,
        paint: {
          'circle-color': 'rgba(0,0,0,0)',
          'circle-stroke-color': byDir(p, 'c'),
          'circle-stroke-opacity': 0,
        },
      },
      L.veh,
    );
    add(
      {
        id: L.vehBeam,
        type: 'symbol',
        source: SRC.open,
        filter: ['==', ['get', 'mv'], 1],
        layout: {
          'icon-image': BEAM,
          'icon-size': openSize,
          'icon-rotate': ['get', 'b'],
          'icon-rotation-alignment': 'map',
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      },
      L.veh,
    );
    add(
      {
        id: L.vehOpen,
        type: 'symbol',
        source: SRC.open,
        layout: {
          'icon-image': SELECTED,
          'icon-size': openSize,
          'icon-allow-overlap': true,
          'icon-ignore-placement': true,
        },
      },
      L.vehLabel,
    );
  }
  /** What the open bus's image shows now: redrawn only when this or its heading changes. */
  let openKey = '';
  let openBus: SelectedBus = {
    dir: 'unico',
    shape: 'n',
    fill: 'f',
    heading: 0,
    numero: '',
    brake: false,
  };

  function paintOpen(props: VehicleProps, numero: string, brake: boolean): void {
    if (!palette) return;
    // `parada-bus-<dir>-<shape>-<fill>` (busIconId).
    const [, , dir, shape, fill] = props.i.split('-') as [
      string,
      string,
      SelectedBus['dir'],
      BusShape,
      BusFill,
    ];
    const heading = props.b < 0 ? 0 : props.b;
    const key = `${props.i}|${numero}|${brake}`;
    const turned = Math.abs(((heading - openBus.heading + 540) % 360) - 180);
    if (key === openKey && turned < REDRAW_DEG) return;
    openKey = key;
    openBus = { dir, shape, fill, heading, numero, brake };
    map.updateImage(SELECTED, drawSelected(palette, openBus, spriteRatio()));
  }

  /** Runs `step` with 0..1 over `ms`; returns a stop function. */
  function tween(ms: number, step: (t: number) => void): () => void {
    let id = 0;
    const t0 = performance.now();
    const tick = () => {
      const t = Math.min(1, (performance.now() - t0) / ms);
      step(t);
      if (t < 1) id = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(id);
  }

  let stopPing = () => {};
  function ping(): void {
    stopPing();
    if (reducedMotion.peek()) return;
    stopPing = tween(PING_MS, (t) => {
      map.setPaintProperty(L.vehPing, 'circle-radius', 14 + 64 * t);
      map.setPaintProperty(L.vehPing, 'circle-stroke-width', 5 * (1 - t) + 0.5);
      map.setPaintProperty(L.vehPing, 'circle-stroke-opacity', 0.8 * (1 - t));
    });
  }

  let stopTrace = () => {};
  /** Draws the chosen direction's route from its start to its end. */
  function trace(color: string, casing: string): void {
    stopTrace();
    if (reducedMotion.peek()) return;
    stopTrace = tween(TRACE_MS, (t) => {
      const e = Math.max(0.001, t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
      // At the end the gradient goes, and the layer is back to its flat paint.
      const upTo = (c: string): ml.ExpressionSpecification | undefined =>
        t === 1 ? undefined : ['step', ['line-progress'], c, e, 'rgba(0,0,0,0)'];
      map.setPaintProperty(L.route, 'line-gradient', upTo(color));
      map.setPaintProperty(L.routeCasing, 'line-gradient', upTo(casing));
    });
  }

  /** The travelled slice, rewritten only when the bus has gone another 10 m. */
  let doneKey = '';
  function putTravelled(net: Network, v: VehicleView | undefined): void {
    const m = v && displayStateOf(v) !== 'off-route' ? v.match : null;
    const key = m ? `${m.trajetoId}|${Math.round(m.distM / 10)}` : '';
    if (key === doneKey) return;
    doneKey = key;
    if (m) ensureOpenLayers();
    put(SRC.done, m ? travelledFC(net, m.trajetoId, m.distM) : emptyFC());
  }

  /** Pushes the non-animated sources (stops, route, user, selection) from current state. */
  let stopsFor: unknown = null;
  /** The line view's drawn line and trajeto, to tell a change of direction. */
  let shownRoute = ['', ''];
  /** The last line or bus opened, still drawn on Ajustes and Linhas. */
  let kept: { lineId: string; tId: string | null } | null = null;
  // Fire-and-forget: the next sync overwrites the source, and MapLibre reports failures on 'error'.
  const put = (id: string, data: unknown): void => {
    void geo(id)?.setData(data as never);
  };
  function syncStatic(): void {
    if (!styleReady) return;
    const net = network.peek();
    const r = route.peek();
    if (stopsFor !== net) {
      stopsFor = net;
      put(SRC.stops, net ? stopsFC(net) : emptyFC());
    }
    // Line view draws its line; vehicle view draws the followed vehicle's line.
    const lineId =
      r.view === 'line' ? r.lineId : r.view === 'vehicle' ? selectedLineId.peek() : null;
    // Ajustes (where the theme lives) and Linhas keep the last line or bus drawn until another
    // line is chosen; any other view lets it go.
    if (lineId) kept = { lineId, tId: null };
    else if (r.view !== 'settings' && r.view !== 'lines') kept = null;
    if (net && (lineId || kept)) {
      // The followed bus's own trajeto: the engine's, which corrects a mislabelled direction.
      const fv = r.view === 'vehicle' ? getEngine()?.view(r.vehicleId, Date.now()) : null;
      const tId = !lineId
        ? kept!.tId
        : r.view === 'line'
          ? activeTrajetoId(net, lineId, r.trajetoId)
          : fv
            ? trajetoOf(fv)
            : null;
      if (kept && lineId) kept.tId = tId;
      if (r.view === 'line' && lineId && tId) {
        if (palette && shownRoute[0] === lineId && shownRoute[1] !== tId)
          trace(palette.route[dirKey(net.trajetoById.get(tId)?.sentido)], palette.casing);
        shownRoute = [lineId, tId];
      }
      put(SRC.route, routeFC(net, lineId ?? kept!.lineId, tId));
      put(SRC.routeStops, routeStopsFC(net, tId));
      map.setLayerZoomRange(L.routeStops, routeStopsMinZoom(net, tId), 24);
    } else {
      put(SRC.route, emptyFC());
      put(SRC.routeStops, emptyFC());
    }
    // The trip views and the place view (its pin and the stops around it) draw `tripDraw`.
    const trip = tripFC(r.view === 'trip' || r.view === 'place' ? tripDraw.peek() : null);
    put(SRC.trip, trip.lines);
    put(SRC.tripPts, trip.pts);
    const selStop: ml.FilterSpecification = [
      '==',
      ['get', 'id'],
      r.view === 'stop' ? r.stopId : '',
    ];
    map.setFilter(L.stopSel, selStop);
    map.setFilter(L.stopSelHalo, selStop);
    draw();
  }

  map.on('style.load', () => {
    stopsFor = null; // a new style has empty sources
    doneKey = '';
    openLayers = false;
    addLayers();
    styleReady = true;
    syncStatic();
    showBairros();
  });

  // Bairro names: fetched once the first buses are drawn (or after 3 s, when there are none to
  // show), unless "Economia de dados" is on: positions come before names. While they are drawn,
  // the basemap's own few neighbourhood names are hidden, so none shows twice.
  let bairros: unknown = null;
  let fleetDrawn: () => void = () => {};
  const namesMayLoad = new Promise<void>((go) => {
    fleetDrawn = go;
    setTimeout(go, 3000);
  });
  function showBairros(): void {
    if (!styleReady) return;
    const on = !!bairros && !saverOn.peek();
    put(SRC.bairros, on ? bairros : emptyFC());
    for (const l of map.getStyle().layers)
      if (BASEMAP_AREA_NAMES.test(l.id) && l.type === 'symbol')
        map.setLayoutProperty(l.id, 'visibility', on ? 'none' : 'visible');
  }
  disposers.push(
    effect(() => {
      if (saverOn.value || bairros) return showBairros();
      void namesMayLoad.then(loadBairros).then(
        (fc) => {
          if (disposed) return;
          bairros = fc;
          showBairros();
        },
        () => {}, // the basemap's own names stay; turning the saver on and off retries
      );
    }),
  );

  // ------------------------------------------------------------ vehicles render loop

  const fast = computed(() => {
    const v = route.value.view;
    return (v === 'line' || v === 'vehicle') && mapVisible.value;
  });
  let raf = 0;
  let timeout: ReturnType<typeof setTimeout> | null = null;
  let easingToVehicle = false;
  let followedId = '';
  /** The bus brought into view once with follow off; reset when no bus is open. */
  let shownOnceId = '';
  let pingedId = '';
  let openShown = false;

  // The first non-empty fleet: once the worker has it, the first frame rendered with the vehicle
  // source loaded sets the "vehicles drawn" mark (src/state/marks.ts). Later frames use put().
  let vehiclesDrawn = false;
  function markVehiclesDrawn(fc: unknown): void {
    const src = geo(SRC.veh);
    if (!src) return;
    vehiclesDrawn = true;
    const onRender = () => {
      if (!map.isSourceLoaded(SRC.veh)) return;
      map.off('render', onRender);
      markOnce(MARK.vehicles);
      fleetDrawn();
    };
    src.setData(fc as never).then(
      () => {
        map.on('render', onRender);
        map.triggerRepaint();
      },
      () => {
        vehiclesDrawn = false; // MapLibre already reported it on 'error'; the next frame retries
      },
    );
  }

  /**
   * What the map draws, on the container for tests and devtools (`data-onibus`, `data-linhas`).
   * Recomputed at most once a second, not per frame, and written only when it changes.
   */
  let shownKey = '';
  let shownAt = 0;
  function noteShown(net: Network, shown: readonly VehicleView[], now: number): void {
    if (now - shownAt < 1000 && shownKey !== '') return;
    shownAt = now;
    const lines = new Set<string>();
    for (const v of shown) lines.add(vehicleLine(net, v).lineId ?? '-');
    const key = `${shown.length}|${[...lines].sort().join(',')}`;
    if (key === shownKey) return;
    shownKey = key;
    const el = map.getContainer();
    el.dataset.onibus = String(shown.length);
    el.dataset.linhas = key.slice(key.indexOf('|') + 1);
  }

  /** The emphasised direction: the line view's selected trajeto, or the followed bus's own. */
  function emphasisFor(net: Network, r: Route): Sentido | null {
    if (r.view === 'line') {
      const t = activeTrajetoId(net, r.lineId, r.trajetoId);
      return (t && net.trajetoById.get(t)?.sentido) || null;
    }
    if (r.view === 'vehicle') {
      const v = getEngine()?.view(r.vehicleId, Date.now());
      return v ? vehicleSentido(net, v) : null;
    }
    return null;
  }

  function draw(): void {
    const eng = getEngine();
    if (!styleReady || !eng) return;
    const now = Date.now();
    const r = route.peek();
    const selId = r.view === 'vehicle' ? r.vehicleId : null;
    const views = eng.views(now);
    const net = network.peek();
    if (net) {
      const stopId = r.view === 'stop' ? r.stopId : null;
      // Only the screen's lines and buses (src/state/interest.ts): no fleet with nothing selected.
      const scope = mapScope.peek();
      const shown = views.filter((v) => {
        if (scope.ids.has(v.fix.id)) return true;
        if (scope.trajetos) {
          const t = trajetoOf(v);
          return t !== null && scope.trajetos.has(t);
        }
        const l = vehicleLine(net, v).lineId;
        return l !== null && scope.lines.has(l);
      });
      noteShown(net, shown, now);
      const fc = vehiclesFC(net, shown, selectedLineId.peek(), selId, stopId, emphasisFor(net, r));
      const open = selId ? shown.find((v) => v.fix.id === selId) : undefined;
      const openFeature = open && fc.features.find((f) => f.properties.id === selId);
      const props = openFeature?.properties;
      if (open && props) {
        const { speedKmh, id } = open.fix;
        const moved = motion.moved(id);
        // Upstream never sends 0: no speed on a bus that did not move means stopped.
        const stopped = speedKmh === 0 || (speedKmh === null && moved === false);
        const silent = props.s === 1;
        const going = !stopped && (speedKmh !== null || moved === true);
        props.mv = going && !silent && props.b >= 0 ? 1 : 0;
        paintOpen(props, open.fix.prefixo, stopped && !silent);
      }
      if (openFeature) {
        ensureOpenLayers();
        put(SRC.open, { type: 'FeatureCollection', features: [openFeature] });
        openShown = true;
      } else if (openShown) {
        put(SRC.open, emptyFC());
        openShown = false;
      }
      putTravelled(net, open);
      // "Mostrar o outro sentido" off: the other direction's buses go with its line.
      if (!otherDirection.peek()) fc.features = fc.features.filter((f) => f.properties.dim !== 1);
      if (vehiclesDrawn || fc.features.length === 0) put(SRC.veh, fc);
      else markVehiclesDrawn(fc);
    }

    // The ring opens once per chosen bus.
    if (selId && pingedId !== selId && views.some((v) => v.fix.id === selId)) {
      pingedId = selId;
      ping();
    }
    const flyToBus = (v: VehicleView) =>
      map.flyTo({
        center: [v.lng, v.lat],
        zoom: Math.max(map.getZoom(), 15),
        duration: dur(FLIGHT_MS),
      });
    // Follow off when the bus opens (Ajustes "Seguir o ônibus ao abrir"): bring it into the
    // visible area once, then leave the camera to the rider.
    if (selId && !following.peek() && shownOnceId !== selId && !easingToVehicle) {
      const v = views.find((x) => x.fix.id === selId);
      if (v) {
        shownOnceId = selId;
        followedId = selId;
        flyToBus(v);
      }
    }
    if (selId && following.peek() && !easingToVehicle) {
      const v = views.find((x) => x.fix.id === selId);
      if (v) {
        if (followedId !== selId) {
          followedId = selId;
          easingToVehicle = true;
          // Registered first: with no duration the move ends inside the call.
          map.once('moveend', () => (easingToVehicle = false));
          flyToBus(v);
        } else if (map.isZooming()) {
          // Let a zoom (double tap, +/-, pinch) finish; centring resumes on the next frame.
        } else if (!reducedMotion.peek() || !inMiddleHalf(v.lng, v.lat)) {
          // Under reduced motion the map holds still and recentres only when the bus nears an edge.
          map.jumpTo({ center: [v.lng, v.lat] });
        }
      }
    }
    if (!selId) {
      followedId = '';
      shownOnceId = '';
      pingedId = '';
    }
  }

  /** True when the point is inside the middle half (each axis) of the padded, visible map. */
  function inMiddleHalf(lng: number, lat: number): boolean {
    const el = map.getContainer();
    const pad = map.getPadding();
    const x0 = pad.left ?? 0,
      x1 = el.clientWidth - (pad.right ?? 0),
      y0 = pad.top ?? 0,
      y1 = el.clientHeight - (pad.bottom ?? 0);
    const pt = map.project([lng, lat]);
    const qx = (x1 - x0) / 4,
      qy = (y1 - y0) / 4;
    return pt.x >= x0 + qx && pt.x <= x1 - qx && pt.y >= y0 + qy && pt.y <= y1 - qy;
  }

  function cancel(): void {
    if (raf) cancelAnimationFrame(raf);
    if (timeout) clearTimeout(timeout);
    raf = 0;
    timeout = null;
  }
  function frame(): void {
    raf = 0;
    timeout = null;
    draw();
    schedule();
  }
  function schedule(): void {
    if (disposed || raf || timeout || pageHidden.peek()) return;
    // Per-frame motion only when motion is welcome; reduced motion moves buses 4 times a second.
    if (fast.peek() && !reducedMotion.peek()) raf = requestAnimationFrame(frame);
    else timeout = setTimeout(frame, 250);
  }

  // ------------------------------------------------------------ reactions

  disposers.push(
    effect(() => {
      void fast.value;
      void reducedMotion.value;
      if (pageHidden.value) cancel();
      else {
        cancel();
        schedule();
      }
    }),
  );

  let lastStyle = mapStyleUrl.peek();
  disposers.push(
    effect(() => {
      const url = mapStyleUrl.value;
      if (url === lastStyle) return;
      lastStyle = url;
      styleReady = false;
      map.setStyle(url, { diff: false });
    }),
  );

  disposers.push(
    effect(() => {
      void network.value;
      void route.value;
      void selectedLineId.value;
      void tripDraw.value;
      syncStatic();
    }),
  );

  // Ajustes map switches (src/state/prefs.ts). The layers also read them when a style loads.
  disposers.push(
    effect(() => {
      const all = stopsOnMap.value;
      const early = false;
      if (!styleReady) return;
      map.setFilter(L.stops, stopsFilter(all, STOPS_ZOOM, early));
      map.setLayerZoomRange(L.stops, STOPS_ZOOM, 24);
      map.setFilter(L.stopLabels, stopsFilter(all, 16, false));
    }),
    effect(() => {
      const on = otherDirection.value;
      if (!styleReady) return;
      map.setLayoutProperty(L.routeOther, 'visibility', on ? 'visible' : 'none');
      draw();
    }),
    // Follow turned on (the toggle, or "Centralizar"): ease to the bus first, then keep it centred.
    effect(() => {
      if (following.value) followedId = '';
    }),
  );

  // The sheet's snap, a resize or the switch to the wide layout changes the padding. Applied
  // alone, MapLibre would move the centre to the middle of the new padded area in one frame (the
  // whole map jumps ~130 px), so the map is kept still: the new centre is whatever already sits at
  // the new padded middle. A subject the camera framed (line, stop, trip) and the rider has not
  // moved away from is then framed again inside the new visible area, and a followed bus is eased
  // back to its middle; kept still alone, a stop could end up under the panel or off screen. The
  // first padding is applied as is, so the start view centres in the visible area.
  let padded = false;
  /** Re-runs the last framing while the rider has not moved the map since; null otherwise. */
  let reframe: (() => void) | null = null;
  // A drag, pinch, wheel or key move is the rider's; MapLibre's own resize also carries an event.
  map.on('movestart', (e) => {
    const o = (e as { originalEvent?: Event }).originalEvent;
    if (o && o.type !== 'resize') reframe = null;
  });
  disposers.push(
    effect(() => {
      const padding = mapPadding({
        wide: isWide.value,
        sheetPx: sheetVisiblePx.value,
        navPx: navSpacePx.value,
        safeTop: safeTop.value,
        cardPx: mapCardPx.value,
      });
      const el = map.getContainer();
      const x = (padding.left + el.clientWidth - padding.right) / 2;
      const y = (padding.top + el.clientHeight - padding.bottom) / 2;
      // The pick crosshair marks the map's centre, the point "Confirmar este local" takes.
      const root = document.documentElement.style;
      root.setProperty('--pick-x', `${x}px`);
      root.setProperty('--pick-y', `${y}px`);
      if (!padded) {
        padded = true;
        map.setPadding(padding);
        return;
      }
      // A resize reaches this effect before MapLibre's own resize observer: measure first, or a
      // fit would use the old size (and fail to fit when the new padding is wider than it).
      if (
        el.clientWidth !== map.getCanvas().clientWidth ||
        el.clientHeight !== map.getCanvas().clientHeight
      )
        map.resize();
      const center = map.unproject([x, y]);
      map.jumpTo({ center, padding });
      if (reframe) reframe();
      else if (route.peek().view === 'vehicle' && following.peek()) followedId = '';
    }),
  );

  /** Frames the current selection: the whole line, the stop, or the followed bus. */
  function frameSelection(): void {
    const r = route.peek();
    const net = network.peek();
    if (!net) return;
    if (r.view === 'line') {
      // The drawn trajetos: the selected one, plus the other when "Mostrar o outro sentido" is on.
      const tId = activeTrajetoId(net, r.lineId, r.trajetoId);
      const b = lineBounds(net, r.lineId, otherDirection.peek() || !tId ? undefined : [tId]);
      if (b) map.fitBounds(b, { padding: LINE_FIT_PAD, maxZoom: 15, duration: dur(700) });
      reframe = frameSelection;
    } else if (r.view === 'stop') {
      const s = net.stopById.get(r.stopId);
      reframe = frameSelection;
      if (s)
        map.easeTo({
          center: [s.lng, s.lat],
          zoom: Math.max(map.getZoom(), 15.5),
          duration: dur(600),
        });
    } else if (r.view === 'vehicle') {
      followedId = ''; // the next frame eases to the bus, then keeps it centred
      following.value = true;
    }
  }

  // Camera moves when the selection changes (not on every route update).
  let lastCamKey = '';
  disposers.push(
    effect(() => {
      const r = route.value;
      const net = network.value;
      if (!net) return;
      // With the other direction hidden, only the selected one is framed: a new direction reframes.
      const key =
        r.view === 'line'
          ? `l:${r.lineId}${otherDirection.value ? '' : `:${activeTrajetoId(net, r.lineId, r.trajetoId) ?? ''}`}`
          : r.view === 'stop'
            ? `s:${r.stopId}`
            : '';
      // A view with no framed subject leaves the camera where the rider puts it.
      if (r.view !== 'line' && r.view !== 'stop' && r.view !== 'trip') reframe = null;
      if (key === lastCamKey) return;
      lastCamKey = key;
      // Deferred one task so the sheet snap triggered by the same route change has updated the map padding.
      setTimeout(() => {
        if (!disposed && key) frameSelection();
      }, 0);
    }),
  );

  // "Como chegar": fit the trip above the sheet (the map's padding already holds it).
  let lastTripFrame = 0;
  disposers.push(
    effect(() => {
      const f = tripFrame.value;
      if (!f || f.n === lastTripFrame) return;
      lastTripFrame = f.n;
      const fit = () => {
        const [w, s0, e, n] = f.box;
        map.fitBounds(
          [
            [w, s0],
            [e, n],
          ],
          { padding: TRIP_FIT_PAD, maxZoom: 16, duration: dur(600) },
        );
        reframe = fit;
      };
      setTimeout(() => {
        if (!disposed) fit();
      }, 0);
    }),
  );
  mapBridge.center = () => {
    const c = map.getCenter();
    return { lat: c.lat, lng: c.lng };
  };
  mapBridge.streets = () => {
    if (map.getZoom() < STREET_NAMES_ZOOM) return [];
    const vector = Object.entries(map.getStyle().sources).filter(([, s]) => s.type === 'vector');
    return vector.flatMap(([id]) =>
      map.querySourceFeatures(id, { sourceLayer: 'transportation_name' }).flatMap((f) => {
        const name: unknown = f.properties.name;
        const g = f.geometry;
        if (typeof name !== 'string') return [];
        if (g.type === 'LineString') return [{ name, line: g.coordinates.flat() }];
        if (g.type !== 'MultiLineString') return [];
        return g.coordinates.map((c: number[][]) => ({ name, line: c.flat() }));
      }),
    );
  };
  disposers.push(() => {
    mapBridge.center = () => null;
    mapBridge.streets = () => [];
  });

  let lastCommand = 0;
  disposers.push(
    effect(() => {
      const c = mapCommand.value;
      if (!c || c.n === lastCommand) return;
      lastCommand = c.n;
      if (c.kind === 'zoomIn' || c.kind === 'zoomOut') reframe = null;
      if (c.kind === 'zoomIn') map.zoomIn({ duration: dur(250) });
      else if (c.kind === 'zoomOut') map.zoomOut({ duration: dur(250) });
      else frameSelection();
    }),
  );

  // The rider's dot, accuracy circle, drag to correct and the locate camera (docs/localizacao.md):
  // its module loads the first time there is a location to show or to ask for.
  let detachLocation: (() => void) | null = null;
  let mapGone = false;
  let locationAsked = false;
  const stopLocationWait = effect(() => {
    if (!adjusting.value && !userPos.value && locPhase.value === 'idle') return;
    if (locationAsked) return;
    locationAsked = true;
    queueMicrotask(() => stopLocationWait());
    void import('../ui/location/mapLocation').then((m) => {
      if (!mapGone) detachLocation = m.attachLocation(map, dur);
    });
  });
  disposers.push(() => {
    mapGone = true;
    stopLocationWait();
    detachLocation?.();
  });

  // ------------------------------------------------------------ interaction

  map.on('dragstart', () => {
    if (route.peek().view === 'vehicle') following.value = false;
  });

  const tappable = [
    L.vehOpen,
    L.veh,
    L.routeEnds,
    L.routeStops,
    L.stops,
    L.tripStops,
    L.tripBoard,
    L.tripAlight,
  ];
  const isBus = (id: string) => id === L.veh || id === L.vehOpen;
  map.on('click', (e) => {
    if (!styleReady) return;
    const { x, y } = e.point;
    const feats = map.queryRenderedFeatures(
      [
        [x - 16, y - 16],
        [x + 16, y + 16],
      ],
      { layers: tappable.filter((id) => map.getLayer(id)) },
    );
    // The bus under the finger, not the first one in the box: a dim bus of the other direction a
    // few pixels away used to win, so tapping the open line's own bus switched direction instead.
    let veh: (typeof feats)[number] | undefined;
    let best = Infinity;
    for (const f of feats) {
      if (!isBus(f.layer.id) || f.geometry.type !== 'Point') continue;
      const pt = map.project(f.geometry.coordinates as [number, number]);
      // A highlighted bus wins a near tie against a dim one (4 px, about a marker's rim).
      const d = Math.hypot(pt.x - x, pt.y - y) + (f.properties?.dim === 1 ? 4 : 0);
      if (d < best) {
        best = d;
        veh = f;
      }
    }
    const id = veh?.properties?.id as string | undefined;
    const cur0 = route.peek();
    // A bus of the open line's other direction switches the line view to that direction.
    if (veh && cur0.view === 'line' && veh.properties?.dim === 1 && veh.properties.t) {
      navigate(
        { view: 'line', lineId: cur0.lineId, trajetoId: String(veh.properties.t) },
        { replace: true },
      );
      return;
    }
    if (veh && id) {
      navigate({ view: 'vehicle', vehicleId: id }, { replace: route.peek().view === 'vehicle' });
      return;
    }
    const stop = feats.find((f) => !isBus(f.layer.id));
    const sid = stop?.properties?.id as string | undefined;
    if (!sid) return;
    // With a destination, the stop view keeps it ("does this stop take me there?").
    const cur = route.peek();
    const to =
      cur.view === 'trip' || cur.view === 'stop' || cur.view === 'near' ? cur.to : undefined;
    navigate(to ? { view: 'stop', stopId: sid, to } : { view: 'stop', stopId: sid }, {
      replace: cur.view === 'stop',
    });
  });
  // Long press (touch, 500 ms) or right click: the card with "Ir para cá" and "Sair daqui".
  map.on('contextmenu', (e) => {
    e.preventDefault();
    pressedAt.value = { lat: e.lngLat.lat, lng: e.lngLat.lng };
  });
  let pressTimer: ReturnType<typeof setTimeout> | null = null;
  const cancelPress = () => {
    if (pressTimer) clearTimeout(pressTimer);
    pressTimer = null;
  };
  map.on('touchstart', (e) => {
    cancelPress();
    if (e.points.length !== 1) return;
    const at = e.lngLat;
    pressTimer = setTimeout(() => {
      pressTimer = null;
      pressedAt.value = { lat: at.lat, lng: at.lng };
    }, 500);
  });
  map.on('touchend', cancelPress);
  map.on('touchcancel', cancelPress);
  map.on('movestart', cancelPress);
  for (const id of tappable) {
    map.on('mouseenter', id, () => (map.getCanvas().style.cursor = 'pointer'));
    map.on('mouseleave', id, () => (map.getCanvas().style.cursor = ''));
  }
  // Start the compact attribution collapsed; the (i) button keeps it one tap away. MapLibre opens it
  // the first time the attribution text arrives (its own 'data' handler runs before this one), so
  // collapse it on the first data event that finds it compact, once.
  const collapseAttribution = () => {
    const el = container.querySelector('.maplibregl-ctrl-attrib');
    if (!el?.classList.contains('maplibregl-compact')) return;
    el.classList.remove('maplibregl-compact-show');
    map.off('data', collapseAttribution);
  };
  map.on('data', collapseAttribution);
  map.on('error', (e) => console.warn('map error', e.error?.message ?? e));

  return () => {
    disposed = true;
    cancel();
    stopPing();
    stopTrace();
    for (const d of disposers) d();
    map.remove();
  };
}
