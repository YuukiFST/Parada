/**
 * MapLibre map and its layers. Lives in the lazy map chunk together with maplibre-gl.
 * Reacts to signals directly; per-frame vehicle updates go straight to the GeoJSON source.
 */
import { computed, effect } from '@preact/signals';
import { MAP_BOUNDS, MAP_CENTER } from '../core/config';
import { following, getEngine, mapScope, network, pageHidden, selectedLineId } from '../state/app';
import { vehicleLine, vehicleSentido } from '../state/vehicles';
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
import { navigate, route, type Route } from '../state/router';
import { mapBridge, pressedAt, tripDraw, tripFrame, type TripDraw } from '../state/trip';
import { mapStyleUrl } from '../state/theme';
import { muteStyle } from './basemap';
import { BUS_FILLS, BUS_SHAPES, busIconId, drawBus, drawChevron, drawRing } from './busIcon';
import {
  activeTrajetoId,
  emptyFC,
  lineBounds,
  routeFC,
  routeStopsFC,
  routeStopsMinZoom,
  stopsFC,
  trajetoOf,
  vehiclesFC,
} from './layers';
import * as ml from './maplibre';
import { DIR_KEYS, readPalette, type MapPalette } from './palette';

/** From this zoom on the tiles name every street, not only the avenues. */
const STREET_NAMES_ZOOM = 14;

const SRC = {
  veh: 'parada-veh',
  stops: 'parada-stops',
  route: 'parada-route',
  routeStops: 'parada-route-stops',
  trip: 'parada-trip',
  tripPts: 'parada-trip-pts',
};
const L = {
  routeOther: 'parada-route-other',
  routeCasing: 'parada-route-casing',
  route: 'parada-route-line',
  routeArrows: 'parada-route-arrows',
  routeStops: 'parada-route-stops',
  routeEnds: 'parada-route-ends',
  stops: 'parada-stops',
  stopLabels: 'parada-stop-labels',
  stopSelHalo: 'parada-stop-sel-halo',
  stopSel: 'parada-stop-sel',
  vehOff: 'parada-veh-off',
  vehSel: 'parada-veh-sel',
  veh: 'parada-veh',
  vehLabel: 'parada-veh-label',
  vehLabelMust: 'parada-veh-label-must',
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
/** Below this zoom buses use the small drawing (no roof hatches). */
const SMALL_ZOOM = 12;
const CHEVRON = 'parada-chevron';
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
 * Which stops the stops layer and its labels draw. Tab views: terminals early, every stop from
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
/** Views about one subject, where other lines' terminals wait for STOPS_ZOOM. */
const isFocused = (r: Route): boolean =>
  r.view === 'line' || r.view === 'vehicle' || r.view === 'trip' || r.view === 'place';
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

/** A colour per direction key, for paint expressions. */
const byDir = (p: MapPalette, key: 'dir' | 'c'): ml.ExpressionSpecification => [
  'match',
  ['get', key],
  'ida',
  p.dir.ida,
  'volta',
  p.dir.volta,
  'none',
  p.dir.none,
  p.dir.unico,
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
      if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data: emptyFC() as never });
    }
    const pr = spriteRatio();
    const image = (id: string, img: ImageData) => {
      if (map.hasImage(id)) map.removeImage(id);
      map.addImage(id, img, { pixelRatio: pr });
    };
    // Drawn once per style load, only the images a bus can use (33): a grey bus is never
    // "provável" (an inferred line is a line), and the token has no small variant (it has no
    // hatches to drop). Each image is heap and atlas memory: perf's heap_journey_mb counts them.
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
    image(FLAG, drawFlag(p.selected, p.casing, pr));

    const add = (layer: ml.LayerSpecification) => {
      if (!map.getLayer(layer.id)) map.addLayer(layer);
    };
    const routeWidth: ml.ExpressionSpecification = [
      'interpolate',
      ['linear'],
      ['zoom'],
      11,
      3.5,
      16,
      7,
    ];
    add({
      id: L.routeCasing,
      type: 'line',
      source: SRC.route,
      filter: ['==', ['get', 'active'], 1],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': p.casing,
        'line-width': ['interpolate', ['linear'], ['zoom'], 11, 6.5, 16, 11],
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
      paint: { 'line-color': byDir(p, 'dir'), 'line-width': routeWidth },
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
      minzoom: isFocused(route.peek()) ? STOPS_ZOOM : TERMINALS_ZOOM,
      filter: stopsFilter(stopsOnMap.peek(), STOPS_ZOOM, !isFocused(route.peek())),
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
        'circle-stroke-color': byDir(p, 'dir'),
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
        'circle-stroke-color': byDir(p, 'dir'),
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
        'line-width': ['interpolate', ['linear'], ['zoom'], 11, 6.5, 16, 11],
      },
    });
    add({
      id: L.tripRide,
      type: 'line',
      source: SRC.trip,
      filter: isK('ride'),
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': byDir(p, 'dir'), 'line-width': routeWidth },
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
        'circle-stroke-color': byDir(p, 'dir'),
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
        'circle-stroke-color': byDir(p, 'dir'),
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
    // Far out a bus is a small drawing; it grows into the full one as you zoom in. The open
    // line's other direction stays at about the far-out size.
    const sized = (on: number, off: number, dim: number): ml.ExpressionSpecification =>
      sel(on, ['case', ['==', ['get', 'dim'], 1], dim, off]);
    const busSize: ml.ExpressionSpecification = [
      'interpolate',
      ['linear'],
      ['zoom'],
      10,
      sized(0.66, 0.44, 0.38),
      13,
      sized(0.94, 0.68, 0.5),
      16,
      sized(1.32, 1.05, 0.66),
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
      id: L.vehSel,
      type: 'circle',
      source: SRC.veh,
      filter: ['==', ['get', 'sel'], 1],
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 18, 16, 32],
        'circle-color': byDir(p, 'c'),
        'circle-opacity': 0.18,
        'circle-stroke-color': byDir(p, 'c'),
        'circle-stroke-width': 2.5,
      },
    });
    add({
      id: L.veh,
      type: 'symbol',
      source: SRC.veh,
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
        'symbol-sort-key': ['get', 'sel'],
      },
    });
    // Labels sit 3 px past the bus's half-length (or past the selected bus's halo) at each zoom.
    const labelLayout = (field: ml.ExpressionSpecification) =>
      ({
        'text-field': field,
        'text-font': FONT,
        'text-size': 12,
        'text-anchor': 'top',
        'text-offset': [
          'interpolate',
          ['linear'],
          ['zoom'],
          10,
          sel(['literal', [0, 1.75]], ['literal', [0, 1.02]]),
          13,
          sel(['literal', [0, 2.22]], ['literal', [0, 1.44]]),
          16,
          sel(['literal', [0, 2.92]], ['literal', [0, 2.09]]),
        ],
        'text-padding': 3,
      }) as ml.SymbolLayerSpecification['layout'];
    const labelPaint: ml.SymbolLayerSpecification['paint'] = {
      'text-opacity': ['case', ['==', ['get', 's'], 1], 0.75, ['==', ['get', 'u'], 1], 0.75, 1],
      'text-color': p.text,
      'text-halo-color': p.halo,
      'text-halo-width': 2,
    };
    // Competing labels, placed by priority (lower `lp` first) and dropped where they would
    // collide: line numbers from LABEL_ZOOM, buses with no line from FLEET_LABEL_ZOOM. With a
    // line selected only the selected bus is labelled (vehiclesFC leaves `n` empty).
    add({
      id: L.vehLabel,
      type: 'symbol',
      source: SRC.veh,
      filter: ['all', ['<=', ['get', 'must'], 1], ['!=', ['get', 'n'], '']],
      layout: {
        ...labelLayout([
          'step',
          ['zoom'],
          '',
          LABEL_ZOOM,
          ['case', ['==', ['get', 'u'], 1], '', ['get', 'n']],
          FLEET_LABEL_ZOOM,
          ['get', 'n'],
        ]),
        'symbol-sort-key': ['get', 'lp'],
      },
      paint: labelPaint,
    });
    // The selected bus's label: always drawn, and placed first so the others make room for it.
    add({
      id: L.vehLabelMust,
      type: 'symbol',
      source: SRC.veh,
      filter: ['all', ['==', ['get', 'must'], 2], ['!=', ['get', 'n'], '']],
      layout: {
        ...labelLayout(['get', 'n']),
        'text-allow-overlap': true,
        'symbol-sort-key': ['get', 'lp'],
      },
      paint: labelPaint,
    });
  }

  /** Pushes the non-animated sources (stops, route, user, selection) from current state. */
  let stopsFor: unknown = null;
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
    if (net && lineId) {
      // The followed bus's own trajeto: the engine's, which corrects a mislabelled direction.
      const fv = r.view === 'vehicle' ? getEngine()?.view(r.vehicleId, Date.now()) : null;
      const tId =
        r.view === 'line' ? activeTrajetoId(net, lineId, r.trajetoId) : fv ? trajetoOf(fv) : null;
      put(SRC.route, routeFC(net, lineId, tId));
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
    addLayers();
    styleReady = true;
    syncStatic();
  });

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
      // "Mostrar o outro sentido" off: the other direction's buses go with its line.
      if (!otherDirection.peek()) fc.features = fc.features.filter((f) => f.properties.dim !== 1);
      if (vehiclesDrawn || fc.features.length === 0) put(SRC.veh, fc);
      else markVehiclesDrawn(fc);
    }

    // Follow off when the bus opens (Ajustes "Seguir o ônibus ao abrir"): bring it into the
    // visible area once, then leave the camera to the rider.
    if (selId && !following.peek() && shownOnceId !== selId && !easingToVehicle) {
      const v = views.find((x) => x.fix.id === selId);
      if (v) {
        shownOnceId = selId;
        followedId = selId;
        map.easeTo({
          center: [v.lng, v.lat],
          zoom: Math.max(map.getZoom(), 15),
          duration: dur(600),
        });
      }
    }
    if (selId && following.peek() && !easingToVehicle) {
      const v = views.find((x) => x.fix.id === selId);
      if (v) {
        if (followedId !== selId) {
          followedId = selId;
          easingToVehicle = true;
          map.easeTo({
            center: [v.lng, v.lat],
            zoom: Math.max(map.getZoom(), 15),
            duration: dur(600),
          });
          map.once('moveend', () => (easingToVehicle = false));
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
  const focusedView = computed(() => isFocused(route.value));
  disposers.push(
    effect(() => {
      const all = stopsOnMap.value;
      const early = !focusedView.value;
      if (!styleReady) return;
      map.setFilter(L.stops, stopsFilter(all, STOPS_ZOOM, early));
      map.setLayerZoomRange(L.stops, early ? TERMINALS_ZOOM : STOPS_ZOOM, 24);
      map.setFilter(L.stopLabels, stopsFilter(all, 16, true));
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
    L.veh,
    L.routeEnds,
    L.routeStops,
    L.stops,
    L.tripStops,
    L.tripBoard,
    L.tripAlight,
  ];
  map.on('click', (e) => {
    if (!styleReady) return;
    const { x, y } = e.point;
    const feats = map.queryRenderedFeatures(
      [
        [x - 16, y - 16],
        [x + 16, y + 16],
      ],
      { layers: tappable },
    );
    // The bus under the finger, not the first one in the box: a dim bus of the other direction a
    // few pixels away used to win, so tapping the open line's own bus switched direction instead.
    let veh: (typeof feats)[number] | undefined;
    let best = Infinity;
    for (const f of feats) {
      if (f.layer.id !== L.veh || f.geometry.type !== 'Point') continue;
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
    const stop = feats.find((f) => f.layer.id !== L.veh);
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
    for (const d of disposers) d();
    map.remove();
  };
}
