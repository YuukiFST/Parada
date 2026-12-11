// Tap on a Parada system notification: focus an open tab on the notification's page, or open it.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (all) => {
      const open = all.find((c) => c.url.startsWith(self.registration.scope));
      if (open && 'navigate' in open) {
        try {
          await open.navigate(target);
          return open.focus();
        } catch {
          /* fall through to a new window */
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});

// A push from the server carries no content (docs/avisos.md): the text of each alert was saved here by
// the app (src/state/push.ts, the cache below), and the server says which alert fired. A push is
// always answered with a notification: Safari revokes a subscription that is not.
const AVISOS_CACHE = 'parada-avisos';
const AVISOS_KEY = '/__avisos';
const ICON = 'icons/icon-192-1d342980.png';
const BADGE = 'icons/badge-96-49ff4bae.png';

async function readSaved() {
  try {
    const hit = await (await caches.open(AVISOS_CACHE)).match(AVISOS_KEY);
    const list = hit ? await hit.json() : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

async function writeSaved(list) {
  try {
    await (await caches.open(AVISOS_CACHE)).put(AVISOS_KEY, new Response(JSON.stringify(list)));
  } catch {
    /* the text is lost: the next push shows the general one */
  }
}

/** The ids the server says fired, with whether the bus's line was only inferred; null when it did not answer. */
async function askFired(ids) {
  if (ids.length === 0) return [];
  try {
    const url = new URL(`api/aviso?ids=${ids.join(',')}`, self.registration.scope);
    const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const body = await res.json();
    return Array.isArray(body.disparados) ? body.disparados : null;
  } catch {
    return null;
  }
}

async function showPush() {
  const saved = await readSaved();
  const fired = await askFired(saved.map((a) => a.id).slice(0, 6));
  // Without an answer nothing says which alert fired, or whether its bus's line was only inferred:
  // the general text claims neither.
  const hits = (fired ?? []).flatMap((f) => {
    const a = saved.find((x) => x.id === f.id);
    return a ? [{ a, probable: !!f.provavel }] : [];
  });
  if (hits.length === 0) {
    await self.registration.showNotification('Parada', {
      body: 'Um aviso seu pode ter chegado. Abra o Parada para ver os ônibus.',
      icon: ICON,
      badge: BADGE,
      tag: 'parada-aviso-geral',
      data: { url: './' },
    });
  }
  for (const { a, probable } of hits) {
    await self.registration.showNotification(
      probable && a.titleProbable ? a.titleProbable : a.title,
      {
        body: probable && a.bodyProbable ? a.bodyProbable : a.body,
        icon: ICON,
        badge: BADGE,
        tag: a.id,
        data: { url: a.url || './' },
      },
    );
  }
  if (hits.length) {
    const shown = new Set(hits.map((h) => h.a.id));
    await writeSaved(saved.filter((a) => !shown.has(a.id)));
    for (const c of await self.clients.matchAll({ includeUncontrolled: true })) {
      c.postMessage({ type: 'aviso-mostrado', ids: [...shown] });
    }
  }
}

self.addEventListener('push', (event) => event.waitUntil(showPush()));
