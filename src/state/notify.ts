/**
 * Notifications for "Me avise" at a stop (track 1C) and the trip leave-time (track 1H)
 * (docs/design/r4/LACUNAS-PONTOOS.md, 3.a and 3.e). Owner decisions, 2026-12-05:
 *
 * - The permission is asked only when the rider turns an alert on (`requestNotify`), never before.
 * - With Parada open and visible, the app-wide watch fires the alert (src/state/alertWatch.ts). With
 *   it closed, the server's push does (src/state/push.ts, docs/avisos.md) when the alert was
 *   registered there (`servidor`); otherwise the alert needs the app open, and the UI says so.
 *   Without permission, `notify` falls back to vibration and an on-screen notice.
 * - Alerts are kept on the device (localStorage `parada:avisos`) for `ALERT_TTL_MS` and end when the
 *   bus arrives (the caller cancels them) or at the end of that time.
 *
 * When to fire is the caller's decision: an alert fires on a "confiável" prediction, says "pode
 * variar" on "aproximada" and says "linha provável" on a bus whose line the engine inferred.
 */
import { signal } from '@preact/signals';
import { screenNotice } from './notice';

export { screenNotice, type ScreenNotice } from './notice';

export const ALERTS_KEY = 'parada:avisos';
/** An alert nobody cancelled ends after 2 h, as the server's does (src/aviso/protocolo.ts). */
export const ALERT_TTL_MS = 2 * 60 * 60_000;
/** The trip's leave-time alert (session only, Parada open) is offered up to an hour ahead. */
export const LEAVE_TTL_MS = 60 * 60_000;
/** "Avisar quando faltar" choices, in minutes; 5 is preselected. */
export const ALERT_LEADS = [3, 5, 10] as const;
export type AlertLead = (typeof ALERT_LEADS)[number];

export type NotifyPermission = 'default' | 'granted' | 'denied' | 'unsupported';

/**
 * When an alert fires: as the bus passes a stop of the line before the rider's (`ponto`, the
 * default) or when `leadMin` minutes are left (`minutos`).
 */
export type AlertTrigger = 'ponto' | 'minutos';

/** A "Me avise" alert: one (line, trajeto) group at one stop. */
export interface StopAlert {
  /** Letters and digits: it is also the alert's name on the server. */
  id: string;
  stopId: string;
  lineId: string;
  trajetoId: string;
  /** Minutes before arrival for `minutos`; kept on a `ponto` alert as the lead it replaces. */
  leadMin: AlertLead;
  trigger: AlertTrigger;
  /** The stop of the trajeto, before `stopId`, where a `ponto` alert fires. */
  triggerStopId?: string;
  /** Registered on the server: it fires with Parada closed. */
  server?: boolean;
  /** Epoch ms; the alert ends at `createdAt + ALERT_TTL_MS`. */
  createdAt: number;
  /** Set once it fired, so it fires once. */
  firedAt?: number;
}

/**
 * The trip's leave-time alert ("Me avise" in the trip detail): one at a time, for the session's
 * memory only. The trip detail keeps `atMs` current while it is open; the app-wide watch fires it.
 */
export interface LeaveAlert {
  /** The trip it belongs to (its URL), so another trip does not show it as set. */
  key: string;
  atMs: number;
  lineNumber: string;
  /** The prediction is not "confiável": the notice says it may vary. */
  vary: boolean;
  firedAt?: number;
}
export const leaveAlert = signal<LeaveAlert | null>(null);

/** What `notify` did. */
export type NotifyChannel = 'notification' | 'vibrate' | 'screen';

const supported = (): boolean => typeof Notification !== 'undefined';
const readPermission = (): NotifyPermission =>
  supported() ? (Notification.permission as NotifyPermission) : 'unsupported';

export const notifyPermission = signal<NotifyPermission>(readPermission());

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function readAlerts(now: number): StopAlert[] {
  try {
    const raw = storage()?.getItem(ALERTS_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(list)) return [];
    return list
      .filter(
        (a): a is StopAlert =>
          !!a &&
          typeof a === 'object' &&
          typeof (a as StopAlert).id === 'string' &&
          typeof (a as StopAlert).stopId === 'string' &&
          typeof (a as StopAlert).lineId === 'string' &&
          typeof (a as StopAlert).trajetoId === 'string' &&
          (ALERT_LEADS as readonly number[]).includes((a as StopAlert).leadMin) &&
          typeof (a as StopAlert).createdAt === 'number' &&
          now - (a as StopAlert).createdAt < ALERT_TTL_MS,
      )
      .map((a) => ({
        ...a,
        trigger: a.trigger === 'ponto' && a.triggerStopId ? 'ponto' : 'minutos',
      }));
  } catch {
    return [];
  }
}

export const alerts = signal<readonly StopAlert[]>(readAlerts(Date.now()));
/** The alerts set at one stop (the stop view lists them as "Aviso: … · Cancelar"); reads `alerts`. */
export const alertsAt = (stopId: string): StopAlert[] =>
  alerts.value.filter((a) => a.stopId === stopId);

function save(next: readonly StopAlert[]): void {
  alerts.value = next;
  try {
    storage()?.setItem(ALERTS_KEY, JSON.stringify(next));
  } catch {
    /* the alert still works in memory */
  }
}

/** Asks for the notification permission; call it only from the rider turning an alert on. */
export async function requestNotify(): Promise<NotifyPermission> {
  if (!supported()) return (notifyPermission.value = 'unsupported');
  if (Notification.permission !== 'default')
    return (notifyPermission.value = Notification.permission as NotifyPermission);
  try {
    notifyPermission.value = (await Notification.requestPermission()) as NotifyPermission;
  } catch {
    notifyPermission.value = readPermission();
  }
  return notifyPermission.value;
}

const newId = (now: number): string =>
  now.toString(36) + crypto.getRandomValues(new Uint32Array(2)).join('');

export function addAlert(a: Omit<StopAlert, 'id' | 'createdAt' | 'firedAt'>): StopAlert {
  const now = Date.now();
  const alert: StopAlert = { ...a, id: newId(now), createdAt: now };
  // One alert per group at a stop: setting it again replaces the old one.
  save([
    ...alerts.peek().filter((x) => !(x.stopId === a.stopId && x.trajetoId === a.trajetoId)),
    alert,
  ]);
  return alert;
}

export function cancelAlert(id: string): void {
  save(alerts.peek().filter((a) => a.id !== id));
}

export function markFired(id: string, at = Date.now()): void {
  save(alerts.peek().map((a) => (a.id === id ? { ...a, firedAt: at } : a)));
}

/** Records that the server holds (or no longer holds) the alert. */
export function setServer(id: string, server: boolean): void {
  save(alerts.peek().map((a) => (a.id === id ? { ...a, server } : a)));
}

/** Drops alerts older than `ALERT_TTL_MS`; the caller runs it on its clock tick. */
export function expireAlerts(now = Date.now()): void {
  const keep = alerts.peek().filter((a) => now - a.createdAt < ALERT_TTL_MS);
  if (keep.length !== alerts.peek().length) save(keep);
}

/** How long `notify` waits for the service worker before it falls back. */
const SW_READY_MS = 1000;

async function showFromServiceWorker(
  title: string,
  body: string,
  opts: { tag?: string; url?: string },
): Promise<boolean> {
  try {
    const sw = typeof navigator === 'undefined' ? undefined : navigator.serviceWorker;
    if (!sw) return false;
    const reg = await Promise.race([
      sw.ready,
      new Promise<null>((r) => setTimeout(() => r(null), SW_READY_MS)),
    ]);
    if (!reg) return false;
    await reg.showNotification(title, {
      body,
      icon: 'icons/icon-192-1d342980.png',
      ...(opts.tag ? { tag: opts.tag } : {}),
      data: { url: opts.url ?? './' },
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Tells the rider now: a system notification when allowed, else vibration plus the on-screen
 * notice (the notice is shown in every fallback case, since vibration alone may go unnoticed).
 * Phones refuse `new Notification()`, so the service worker's `showNotification` comes first; its
 * tap opens `opts.url` (public/sw-notify.js).
 */
export async function notify(
  title: string,
  body: string,
  opts: { tag?: string; url?: string } = {},
): Promise<NotifyChannel> {
  if (supported() && Notification.permission === 'granted') {
    if (await showFromServiceWorker(title, body, opts)) return 'notification';
    try {
      new Notification(title, { body, ...(opts.tag ? { tag: opts.tag } : {}) });
      return 'notification';
    } catch {
      /* neither route worked: fall back */
    }
  }
  screenNotice.value = { title, body, at: Date.now() };
  try {
    if (navigator.vibrate?.([200, 100, 200])) return 'vibrate';
  } catch {
    /* no vibration */
  }
  return 'screen';
}
