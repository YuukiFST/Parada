/**
 * Entry-side slots for the location card and note (./LocationCard.tsx, with its copy and styles):
 * nothing is fetched until the rider has asked for a position, set one by hand or opened "Ajustar
 * no mapa", so a first paint of Início carries none of it.
 */
import { signal } from '@preact/signals';
import { adjusting, locPhase, userPos } from '../../state/location';

type CardModule = Pick<typeof import('./LocationCard'), 'LocationCard' | 'LocationNote'>;
const mod = signal<CardModule | null>(null);
let loading: Promise<void> | undefined;

function wanted(): boolean {
  return adjusting.value || userPos.value !== null || locPhase.value !== 'idle';
}

function load(): null {
  // Named picks, not the namespace: a namespace object would pull a runtime helper into the entry.
  loading ??= import('./LocationCard').then(({ LocationCard, LocationNote }) => {
    mod.value = { LocationCard, LocationNote };
  });
  return null;
}

/** Over the map: see LocationCard. */
export function LocationCardSlot() {
  if (!wanted()) return null;
  const m = mod.value;
  return m ? <m.LocationCard /> : load();
}

/** Inline in a list that depends on the location: see LocationNote. */
export function LocationNoteSlot() {
  if (!wanted()) return null;
  const m = mod.value;
  return m ? <m.LocationNote /> : load();
}
