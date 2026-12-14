/**
 * The rider's dot on the map: a DOM marker with the accuracy circle drawn to scale (metres at the
 * current zoom), the facing direction when it is reliable, drag to correct, and "Ajustar no mapa"
 * (the dot stays at the map's centre while the rider pans). Lives in the lazy map chunk; mounted
 * once by src/map/controller.ts, the first time there is a location to show.
 */
import '../styles/location.css';
import { effect } from '@preact/signals';
import {
  adjusting,
  fixesHeard,
  inArea,
  locateRequest,
  locPhase,
  locRefining,
  setManualLocation,
  userHeading,
  userPos,
} from '../../state/location';
import { mapCommand } from '../../state/layout';
import { route } from '../../state/router';
import { pickMode } from '../../state/trip';
import * as ml from '../../map/maplibre';
import { accuracyLabel } from './locationCopy';

const DEG = Math.PI / 180;
/** Past this radius in pixels the circle covers the screen anyway; a bigger element costs memory. */
const MAX_CIRCLE_PX = 3000;

/** Metres per CSS pixel at `lat` and `zoom` with MapLibre's 512 px tiles. */
export function metresPerPx(lat: number, zoom: number): number {
  return (40_075_016.686 * Math.cos(lat * DEG)) / (512 * 2 ** zoom);
}

export function attachLocation(map: ml.Map, dur: (ms: number) => number): () => void {
  const el = document.createElement('div');
  el.className = 'loc-dot';
  el.setAttribute('role', 'img');
  el.innerHTML =
    '<span class="loc-acc" aria-hidden="true"></span><span class="loc-cone" aria-hidden="true"></span><span class="loc-core" aria-hidden="true"></span>';
  const circle = el.firstElementChild as HTMLElement;
  const marker = new ml.Marker({ element: el, draggable: true, anchor: 'center' });
  let shown = false;
  let dragging = false;

  function sizeCircle(): void {
    const u = userPos.peek();
    if (!u || u.source === 'manual' || dragging || adjusting.peek()) {
      circle.style.display = 'none';
      return;
    }
    const r = Math.min(MAX_CIRCLE_PX, u.accuracyM / metresPerPx(u.lat, map.getZoom()));
    circle.style.display = '';
    circle.style.width = circle.style.height = `${(2 * r).toFixed(1)}px`;
  }

  function render(): void {
    const u = userPos.value;
    const adj = adjusting.value;
    const heading = userHeading.value;
    void locPhase.value;
    const visible = adj || (!!u && inArea(u));
    if (!visible) {
      if (shown) marker.remove();
      shown = false;
      return;
    }
    const at = adj ? map.getCenter() : new ml.LngLat(u!.lng, u!.lat);
    marker.setLngLat(at);
    if (!shown) marker.addTo(map);
    shown = true;
    el.dataset.source = adj ? 'adjusting' : u!.source;
    el.dataset.heading = heading === null || adj ? 'none' : 'yes';
    el.style.setProperty('--loc-heading', `${heading ?? 0}deg`);
    el.setAttribute(
      'aria-label',
      adj
        ? 'Sua localização: mova o mapa para ajustar'
        : u!.source === 'manual'
          ? 'Sua localização, escolhida por você'
          : `Sua localização, ${accuracyLabel(u!.accuracyM)}`,
    );
    marker.setDraggable(!adj);
    sizeCircle();
  }

  // Camera: the rider asked to see where they are, so the device's answers from then on are framed,
  // never the position held at the tap, until they move the map themselves or the refining ends.
  // The map chunk can mount after the rider asked (a slow phone): a request in the last 30 s counts.
  let follow = Date.now() - locateRequest.peek() < 30_000;
  function frame(): void {
    const u = userPos.peek();
    if (!u || !inArea(u) || route.peek().view === 'trip' || pickMode.peek()) return;
    if (u.accuracyM <= 100) {
      map.easeTo({
        center: [u.lng, u.lat],
        zoom: Math.max(map.getZoom(), 16),
        duration: dur(600),
      });
      return;
    }
    const dLat = u.accuracyM / 111_195;
    const dLng = dLat / Math.cos(u.lat * DEG);
    map.fitBounds(
      [
        [u.lng - dLng, u.lat - dLat],
        [u.lng + dLng, u.lat + dLat],
      ],
      { padding: 24, maxZoom: 16, duration: dur(600) },
    );
  }

  const offs: (() => void)[] = [];
  const on = (type: string, fn: (e: never) => void) => {
    map.on(type as never, fn);
    offs.push(() => map.off(type as never, fn));
  };
  on('zoom', sizeCircle);
  on('move', () => {
    if (adjusting.peek()) marker.setLngLat(map.getCenter());
  });
  on('movestart', (e: { originalEvent?: Event }) => {
    const o = e.originalEvent;
    if (o && o.type !== 'resize') follow = false;
  });
  // A mouse wheel's zoom and the zoom buttons start their move with no originalEvent: still the rider's.
  on('wheel', () => {
    follow = false;
  });
  marker.on('dragstart', () => {
    dragging = true;
    follow = false;
    sizeCircle();
  });
  marker.on('dragend', () => {
    dragging = false;
    const p = marker.getLngLat();
    setManualLocation(p.lat, p.lng);
  });

  let lastRequest = locateRequest.peek();
  let lastCommand = mapCommand.peek()?.n ?? 0;
  let refiningNow = locRefining.peek();
  // The position last framed for this request: hearing it again moves nothing.
  let framed: typeof userPos.value = null;
  const disposers = [
    effect(render),
    effect(() => {
      const at = locateRequest.value;
      if (at !== lastRequest) {
        lastRequest = at;
        follow = true;
        framed = null;
      }
    }),
    effect(() => {
      const c = mapCommand.value;
      if (!c || c.n === lastCommand) return;
      lastCommand = c.n;
      if (c.kind === 'zoomIn' || c.kind === 'zoomOut') follow = false;
    }),
    effect(() => {
      const heard = fixesHeard.value;
      const u = userPos.peek();
      if (!follow || !heard || !u || u.source !== 'device') return;
      if (u !== framed) frame();
      framed = u;
      if (!locRefining.peek()) follow = false;
    }),
    effect(() => {
      const still = locRefining.value;
      if (refiningNow && !still) follow = false;
      refiningNow = still;
    }),
    effect(() => {
      if (!adjusting.value) return;
      follow = false;
      const u = userPos.peek();
      if (u && inArea(u)) {
        map.easeTo({
          center: [u.lng, u.lat],
          zoom: Math.max(map.getZoom(), 17),
          duration: dur(400),
        });
      }
    }),
  ];

  return () => {
    for (const d of disposers) d();
    for (const off of offs) off();
    marker.remove();
  };
}
