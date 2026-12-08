// Service worker do painel: só recebe os avisos (Web Push) e abre a tela certa ao tocar. Não guarda páginas em cache.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let a = {};
  try { a = event.data ? event.data.json() : {}; } catch { a = { titulo: event.data?.text() }; }
  const titulo = a.titulo || "Painel @lourivaltpneto";
  event.waitUntil((async () => {
    await self.registration.showNotification(titulo, {
      body: a.corpo || "",
      icon: "/icone-192.png",
      badge: "/icone-badge.png",
      tag: a.id ? `aviso-${a.id}` : undefined,
      data: { url: a.url || "/", id: a.id },
      lang: "pt-BR",
    });
    // painel aberto: o sino atualiza na hora
    for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage({ tipo: "aviso", aviso: a });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const destino = new URL(event.notification.data?.url || "/", self.location.origin);
  if (destino.origin !== self.location.origin) return; // só abre telas do próprio painel
  event.waitUntil((async () => {
    const abertas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const c of abertas) {
      if (new URL(c.url).origin === destino.origin && "focus" in c) {
        await c.focus();
        if ("navigate" in c) await c.navigate(destino.href).catch(() => {});
        return;
      }
    }
    await self.clients.openWindow(destino.href);
  })());
});
