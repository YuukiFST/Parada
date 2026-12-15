/**
 * "Me avise" with Parada closed (docs/avisos.md, ROTEIRO A3 and A5): the device's half. It subscribes
 * to Web Push, sends the server the alert's fence, keeps the alert's text where the service worker
 * can read it (public/sw-notify.js), and reports what this phone can and cannot do so the form can
 * say so before the rider trusts it.
 *
 * The server pushes no content: when the push arrives, the worker asks the server which alert fired
 * and shows the text saved here. Everything is optional: with no push support, no server or no
 * permission the alert still works with Parada open (src/state/alertWatch.ts).
 */
import { effect, signal, untracked } from '@preact/signals';
import type { Cerca } from '../aviso/cerca';
import type { Network } from '../core/types';
import { fromBase64url } from '../aviso/vapid';
import { network } from './app';
import { fenceFor, savedText, type SavedText } from './avisoCerca';
import {
  alerts,
  cancelledOnServer,
  markFired,
  requestNotify,
  setServer,
  type StopAlert,
} from './notify';

const API = `${import.meta.env.BASE_URL}api/aviso`;
const CACHE = 'parada-avisos';
const CACHE_KEY = '/__avisos';

/**
 * What this phone can do for an alert with Parada closed.
 * `ok`: it can. The others are the reasons it cannot, each with its own sentence in the form.
 */
export type PushSupport =
  'verificando' | 'ok' | 'ios-instalar' | 'ios-antigo' | 'sem-suporte' | 'negada' | 'servidor';

export const pushSupport = signal<PushSupport>('verificando');

interface ServerInfo {
  disponivel: boolean;
  chave: string | null;
}
let info: Promise<ServerInfo> | null = null;

function serverInfo(): Promise<ServerInfo> {
  info ??= (async (): Promise<ServerInfo> => {
    try {
      const res = await fetch(API, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
      const body = (await res.json()) as Partial<ServerInfo>;
      const disponivel = !!body.disponivel && !!body.chave;
      if (!disponivel) info = null; // only a yes is remembered: the next look asks again
      return { disponivel, chave: body.chave ?? null };
    } catch {
      info = null;
      return { disponivel: false, chave: null };
    }
  })();
  return info;
}

const isIos = (): boolean =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const isInstalled = (): boolean =>
  (navigator as { standalone?: boolean }).standalone === true ||
  matchMedia('(display-mode: standalone)').matches;

/** iOS delivers Web Push from 16.4, to apps on the Home Screen only. */
function iosTooOld(): boolean {
  const m = /OS (\d+)[_.](\d+)/.exec(navigator.userAgent);
  return !!m && (Number(m[1]) < 16 || (Number(m[1]) === 16 && Number(m[2]) < 4));
}

async function computeSupport(): Promise<PushSupport> {
  if (typeof navigator === 'undefined') return 'sem-suporte';
  if (isIos()) {
    if (iosTooOld()) return 'ios-antigo';
    if (!isInstalled()) return 'ios-instalar';
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
    return 'sem-suporte';
  if (Notification.permission === 'denied') return 'negada';
  return (await serverInfo()).disponivel ? 'ok' : 'servidor';
}

/** Looks at the phone and the server, and sets `pushSupport`. Cheap; the form calls it when it opens. */
export async function checkPushSupport(): Promise<PushSupport> {
  const state = await computeSupport();
  pushSupport.value = state;
  return state;
}

async function readyRegistration(): Promise<ServiceWorkerRegistration | null> {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<null>((r) => setTimeout(() => r(null), 4000)),
  ]);
}

const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array): boolean => {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
};

/** The push endpoint of this phone, subscribing first if it has none for the server's key. */
async function endpoint(chave: string): Promise<string | null> {
  try {
    const reg = await readyRegistration();
    if (!reg) return null;
    const key = fromBase64url(chave);
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub.options.applicationServerKey, key)) {
      await sub.unsubscribe();
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key as BufferSource,
    });
    return sub.endpoint;
  } catch {
    return null;
  }
}

async function readSaved(): Promise<SavedText[]> {
  try {
    const hit = await (await caches.open(CACHE)).match(CACHE_KEY);
    const list: unknown = hit ? await hit.json() : [];
    return Array.isArray(list) ? (list as SavedText[]) : [];
  } catch {
    return [];
  }
}

async function writeSaved(list: readonly SavedText[]): Promise<void> {
  try {
    await (await caches.open(CACHE)).put(CACHE_KEY, new Response(JSON.stringify(list)));
  } catch {
    /* without it the lock screen says only that an alert may have arrived */
  }
}

/** Saves one alert's text for the worker, replacing the one with its id. */
async function saveText(text: SavedText): Promise<void> {
  await writeSaved([...(await readSaved()).filter((t) => t.id !== text.id), text]);
}

export type RegisterResult = 'ok' | 'indisponivel' | 'limite' | 'erro';
export type RegisterFailure = Exclude<RegisterResult, 'ok'>;

/** Alerts being put on the server now: their row says so instead of "Só com o Parada aberto". */
export const registering = signal<ReadonlySet<string>>(new Set());
/** Why the last try to put each alert on the server failed; its row says so, with "Tentar de novo". */
export const registerFailed = signal<Readonly<Record<string, RegisterFailure>>>({});

/**
 * Waits before each automatic new try after a failure. After the last one, the next return to
 * Parada, the connection coming back or "Tentar de novo" starts a new round.
 */
const RETRY_MS = [3_000, 10_000, 30_000];
const failures = new Map<string, number>();
const retryTimers = new Map<string, ReturnType<typeof setTimeout>>();

function setRegistering(id: string, on: boolean): void {
  const next = new Set(registering.peek());
  if (on) next.add(id);
  else next.delete(id);
  registering.value = next;
}

function setFailure(id: string, r: RegisterFailure | null): void {
  const { [id]: had, ...rest } = registerFailed.peek();
  if (r === null && had === undefined) return;
  registerFailed.value = r === null ? rest : { ...rest, [id]: r };
}

/** Drops an alert's pending try and failure: it is on the server, or gone. */
function forget(id: string): void {
  clearTimeout(retryTimers.get(id));
  retryTimers.delete(id);
  failures.delete(id);
  setFailure(id, null);
}

/**
 * Registers an alert on the server so it fires with Parada closed. Never throws: the alert it
 * leaves unregistered still works with Parada open, its row says so, and it is tried again on its
 * own (`RETRY_MS`, then on each return to Parada) until it is on the server, fires or ends.
 */
export async function registerOnServer(
  net: Network,
  a: StopAlert,
  cerca: Cerca,
): Promise<RegisterResult> {
  clearTimeout(retryTimers.get(a.id));
  retryTimers.delete(a.id);
  setRegistering(a.id, true);
  const r = await registerOnce(net, a, cerca);
  setRegistering(a.id, false);
  const still = alerts.peek().some((x) => x.id === a.id);
  if (r === 'ok') {
    forget(a.id);
    // Cancelled while its request was on the way: the server must not keep it.
    if (!still) void deleteOnServer(a.id);
    return r;
  }
  if (!still) return r;
  setFailure(a.id, r);
  const n = failures.get(a.id) ?? 0;
  failures.set(a.id, n + 1);
  const wait = RETRY_MS[n];
  if (wait !== undefined)
    retryTimers.set(
      a.id,
      setTimeout(() => {
        retryTimers.delete(a.id);
        void retry(a.id);
      }, wait),
    );
  return r;
}

/** Tries again to put one alert on the server, when it still waits, is not there and could be. */
async function retry(id: string): Promise<void> {
  const net = network.peek();
  const a = alerts.peek().find((x) => x.id === id);
  if (!net || !a || a.server || a.firedAt || registering.peek().has(id)) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const fence = fenceFor(net, a);
  if (!fence?.servidor) return;
  // A server that does not answer is a failed try like any other, so the round goes on.
  const support = await checkPushSupport();
  if (support !== 'ok' && support !== 'servidor') return;
  // Looked at again: the form may have registered this alert, or failed and set its next try.
  const now = alerts.peek().find((x) => x.id === id);
  if (!now || now.server || now.firedAt) return;
  if (registering.peek().has(id) || retryTimers.has(id)) return;
  await registerOnServer(net, now, fence.cerca);
}

/** "Tentar de novo" on an alert that is not on the server: a new round of tries. */
export function retryRegistration(id: string): void {
  clearTimeout(retryTimers.get(id));
  retryTimers.delete(id);
  failures.delete(id);
  void retry(id);
}

/** Every alert that could be on the server and is not, with no try already waiting. */
function retryAll(): void {
  for (const a of alerts.peek())
    if (!a.server && !a.firedAt && !retryTimers.has(a.id)) retryRegistration(a.id);
}

async function registerOnce(net: Network, a: StopAlert, cerca: Cerca): Promise<RegisterResult> {
  const text = savedText(net, a);
  if (!text) return 'erro';
  const server = await serverInfo();
  if (!server.disponivel || !server.chave) return 'indisponivel';
  const to = await endpoint(server.chave);
  if (!to) return 'erro';
  await saveText(text);
  try {
    const res = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: a.id, endpoint: to, cerca }),
    });
    if (res.ok) {
      setServer(a.id, true);
      return 'ok';
    }
    console.warn('aviso: o servidor recusou o registro', res.status);
    return res.status === 429 ? 'limite' : res.status === 503 ? 'indisponivel' : 'erro';
  } catch {
    return 'erro';
  }
}

async function deleteOnServer(id: string): Promise<void> {
  try {
    await fetch(`${API}?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
  } catch {
    /* the server's own 2 h end covers it */
  }
}

/** Marks as fired the alerts the server fired while Parada was closed. */
export async function reconcile(): Promise<void> {
  const ids = alerts.peek().flatMap((a) => (a.server && !a.firedAt ? [a.id] : []));
  if (ids.length === 0) return;
  try {
    const res = await fetch(`${API}?ids=${ids.join(',')}`, { cache: 'no-store' });
    if (!res.ok) return;
    const body = (await res.json()) as { disparados?: { id: string }[] };
    for (const d of body.disparados ?? []) markFired(d.id);
  } catch {
    /* offline: the next look asks again */
  }
}

/** The state of "Testar aviso": what the form shows beside the button. */
export type TestState =
  | 'parado'
  | 'enviando'
  | 'esperando'
  | 'chegou'
  | 'nao-chegou'
  | 'sem-permissao'
  | 'indisponivel'
  | 'muito-rapido'
  | 'erro';
export const testState = signal<TestState>('parado');

/** How long "Testar aviso" waits for the notification before it says nothing arrived. */
const TEST_WAIT_MS = 20_000;
let testId: string | null = null;

/**
 * "Testar aviso": asks the server for a push now, the same way a real alert reaches the phone.
 * The rider sees it arrive (or not) in the notification and on the form.
 */
export async function testAlert(): Promise<void> {
  if (testState.peek() === 'enviando' || testState.peek() === 'esperando') return;
  startPush();
  testState.value = 'enviando';
  if ((await requestNotify()) !== 'granted') {
    testState.value = 'sem-permissao';
    return;
  }
  const server = await serverInfo();
  if (!server.disponivel || !server.chave) {
    testState.value = 'indisponivel';
    return;
  }
  const to = await endpoint(server.chave);
  if (!to) {
    testState.value = 'erro';
    return;
  }
  const id = `t${Date.now().toString(36)}${crypto.getRandomValues(new Uint32Array(1))[0]}`;
  testId = id;
  const text = 'É assim que o Parada avisa com o app fechado.';
  await saveText({
    id,
    title: 'Aviso de teste',
    body: text,
    titleProbable: 'Aviso de teste',
    bodyProbable: text,
    url: './',
  });
  try {
    const res = await fetch(`${API}/teste`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, endpoint: to }),
    });
    if (!res.ok) {
      testState.value =
        res.status === 429 ? 'muito-rapido' : res.status === 503 ? 'indisponivel' : 'erro';
      return;
    }
  } catch {
    testState.value = 'erro';
    return;
  }
  testState.value = 'esperando';
  setTimeout(() => {
    if (testState.peek() === 'esperando' && testId === id) testState.value = 'nao-chegou';
  }, TEST_WAIT_MS);
}

let started = false;
const known = new Map<string, boolean>();

function syncWithServer(list: readonly StopAlert[]): void {
  const now = new Set(list.map((a) => a.id));
  for (const [id, onServer] of known) {
    if (now.has(id)) continue;
    forget(id);
    if (onServer) void deleteOnServer(id);
  }
  known.clear();
  for (const a of list) {
    // Told here (Parada open) or by the server: either way it is over, and the server forgets it.
    if (a.server && a.firedAt) {
      void deleteOnServer(a.id);
      queueMicrotask(() => setServer(a.id, false));
    }
    known.set(a.id, !!a.server && !a.firedAt);
  }
  void readSaved().then((saved) => {
    const keep = saved.filter((t) => now.has(t.id) || t.id === testId);
    if (keep.length !== saved.length) void writeSaved(keep);
  });
}

/** Starts what the server alerts need on the device; called when one is set and on boot when any is saved. */
export function startPush(): void {
  if (started) return;
  started = true;
  for (const id of cancelledOnServer.splice(0)) void deleteOnServer(id);
  effect(() => {
    const list = alerts.value;
    untracked(() => syncWithServer(list));
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    void reconcile();
    retryAll();
  });
  addEventListener('online', retryAll);
  // After a reload, an alert left off the server is tried again once the network is known.
  effect(() => {
    if (network.value) untracked(retryAll);
  });
  navigator.serviceWorker?.addEventListener(
    'message',
    (e: MessageEvent<{ type?: string; ids?: string[] }>) => {
      if (e.data?.type !== 'aviso-mostrado') return;
      if (testId && e.data.ids?.includes(testId)) testState.value = 'chegou';
      void reconcile();
    },
  );
  void reconcile();
  void checkPushSupport();
}
