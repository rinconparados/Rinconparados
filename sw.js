self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('notificationclick', (event) => {
  const data = event.notification.data || {};
  event.notification.close();

  // Si el usuario respondió directo desde la notificación (Android / Chrome)
  if (event.action === 'reply' && event.reply) {
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
        if (clients.length > 0) {
          clients[0].postMessage({
            type: 'NOTIF_REPLY',
            friendUid: data.friendUid,
            friendName: data.friendName,
            friendUsername: data.friendUsername,
            text: event.reply
          });
          return clients[0].focus();
        }
        return self.clients.openWindow(data.url || './');
      })
    );
    return;
  }

  // Si tocó la notificación para abrir el chat o la partida
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          if (data.friendUid) {
            client.postMessage({
              type: 'OPEN_CHAT',
              friendUid: data.friendUid,
              friendName: data.friendName,
              friendUsername: data.friendUsername
            });
          } else if (data.url && data.url !== './') {
            client.navigate(data.url).catch(() => {});
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(data.url || './');
      }
    })
  );
});
