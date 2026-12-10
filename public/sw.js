// התראות על המסך – גם כשהאתר סגור או כשעובדים בתוכנה אחרת
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
// נדרש כדי שהדפדפן יציע להתקין את האתר כאפליקציה (לא שומר כלום – הכל עובר רגיל לאינטרנט)
self.addEventListener('fetch', () => {});

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: 'הודעה חדשה', body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || '📞 הודעה קולית חדשה', {
    body: d.body || '', dir: 'rtl', lang: 'he', icon: '/favicon.ico', badge: '/favicon.ico',
    tag: d.tag, renotify: true, requireInteraction: true, data: { url: d.url || '/#/voice' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/#/voice', self.location.origin).href;
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(self.location.origin)) { await c.focus(); try { await c.navigate(url); } catch (_) { c.postMessage({ go: url }); } return; }
    }
    await self.clients.openWindow(url);
  })());
});
