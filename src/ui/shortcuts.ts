/**
 * Track 1A. Keyboard shortcuts (LACUNAS-PONTOOS.md 3.b): "/" focuses the open view's search field,
 * Esc goes back. Ajustes lists them on desktop only, from `SHORTCUTS`.
 *
 * Neither fires while the rider types in a field (except Esc on an empty one), with a modifier key,
 * or when the key was already handled. Esc leaves a map-pick or location-adjust mode through that
 * mode's own handler, and does nothing on a tab's root with no entry of ours below it, where Back
 * would switch tabs instead of going back.
 */
import { goBack, isTabRoot, navDepth, route } from '../state/router';

export const SHORTCUTS: readonly { key: string; label: string }[] = [
  { key: '/', label: 'Buscar' },
  { key: 'Esc', label: 'Voltar' },
];

/** Modes with an Esc of their own (src/ui/trip/Choose.tsx, src/ui/location/LocationCard.tsx). */
const OWN_ESC = '#painel .pick-confirm, .loc-confirm';

const isField = (el: Element | null): el is HTMLElement =>
  !!el &&
  (el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement ||
    (el instanceof HTMLElement && el.isContentEditable));

function onKey(e: KeyboardEvent): void {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  const active = document.activeElement;
  if (e.key === '/') {
    if (isField(active)) return;
    const field = document.querySelector<HTMLInputElement>('#painel input[type="search"]');
    if (!field) return;
    e.preventDefault(); // the "/" is not typed into the field
    field.focus();
    field.select();
    return;
  }
  if (e.key !== 'Escape') return;
  // A field with text: Esc clears it first (the browser's own behaviour for search fields).
  if (isField(active) && 'value' in active && (active as HTMLInputElement).value) return;
  if (document.querySelector(OWN_ESC)) return;
  if (navDepth() === 0 && isTabRoot(route.peek())) return;
  e.preventDefault();
  goBack();
}

let started = false;
export function startShortcuts(): void {
  if (started || typeof document === 'undefined') return;
  started = true;
  document.addEventListener('keydown', onKey);
}
