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
