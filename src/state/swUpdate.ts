/**
 * Picks up a deploy without a manual reload. A returning rider's first load comes from the previous
 * precache; the new service worker installs behind it, skips waiting and takes control
 * (`skipWaiting`, vite.config.ts). The page then reloads once: at once when it is
 * hidden or opened (or brought back to the screen) under 5 s ago, else the next time it is hidden.
 * Coming back to the screen also asks for the new version: a phone's recent apps keep the page.
 * No loop: a page that such a reload brought reloads again only after the rider leaves or returns.
 */
import { screenNotice } from './notice';

const FRESH_MS = 5000;
const CHECK_EVERY_MS = 60_000;
/** Set just before the reload; the page it brings waits for the rider before another. */
const RELOADED_KEY = 'parada:atualizou';

const typing = (): boolean =>
  !!document.activeElement?.matches('input, textarea, select, [contenteditable]');
/** "Acompanhar viagem" lives in the open page: a reload would silently drop the get-off cue. */
const followingTrip = (): boolean => !!document.querySelector('.follow-btn[aria-pressed="true"]');

export function startSwUpdate(): void {
  const sw = navigator.serviceWorker as ServiceWorkerContainer | undefined;
  if (!sw) return;
  let justReloaded: boolean;
  try {
    justReloaded = !!sessionStorage.getItem(RELOADED_KEY);
    sessionStorage.removeItem(RELOADED_KEY);
  } catch {
    return; // no storage, no guard against a reload loop
  }
  let controlled = !!sw.controller;
  let pending = false;
  let shownAt = 0; // performance.now() of the last return to the screen
  let checkedAt = -Infinity;
  const reload = () => {
    // Offline, the new version's on-demand chunks could not be fetched.
    if (!pending || justReloaded || typing() || followingTrip() || !navigator.onLine) return;
    try {
      sessionStorage.setItem(RELOADED_KEY, '1');
    } catch {
      return;
    }
    pending = false;
    location.reload();
  };
  sw.addEventListener('controllerchange', () => {
    // The first visit's worker claiming the page is not an update.
    if (!controlled) {
      controlled = true;
      return;
    }
    pending = true;
    if (
      document.visibilityState === 'hidden' ||
      (!justReloaded && (performance.now() < FRESH_MS || performance.now() - shownAt < FRESH_MS))
    )
      return reload();
    // A slow download lands after the window: tell the rider, the switch comes when they leave.
    screenNotice.value = {
      title: 'Versão nova do Parada',
      body: 'Ela entra quando você sair do app.',
      at: Date.now(),
    };
  });
  // The new version dropped a chunk this page still asks for: the view opens after the reload.
  addEventListener('vite:preloadError', reload);
  document.addEventListener('visibilitychange', () => {
    justReloaded = false;
    // Also on return: the version may have landed behind a page that reloaded while hidden.
    if (document.visibilityState === 'hidden' || pending) return reload();
    shownAt = performance.now();
    if (shownAt - checkedAt < CHECK_EVERY_MS || !navigator.onLine) return;
    checkedAt = shownAt;
    void sw
      .getRegistration()
      .then((r) => r?.update())
      .catch(() => {});
  });
}
