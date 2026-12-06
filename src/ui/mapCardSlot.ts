/**
 * Where the phone map card renders: `MapCard` (src/ui/MapCard.tsx, in the views' chunks) writes
 * it, the shell's top bar reads it. Kept apart so the entry carries only the slot.
 */
import { signal } from '@preact/signals';
import type { JSX } from 'preact';

export const mapCardSlot = signal<JSX.Element | null>(null);

/** Shell only: the phone card, in the top bar. */
export function MapCardSlot() {
  return mapCardSlot.value;
}

/** Whether a phone map card is on screen (the status chip hides). */
export const mapCardShown = (): boolean => mapCardSlot.value !== null;
