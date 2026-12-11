/* ==========================================================================
   FOMITO · SERVICE WORKER (Lote 3B; notificações push em 11/12)
   --------------------------------------------------------------------------
   1. Notificação na tela: o Chrome do Android não aceita "new Notification()" na página, apenas
      registration.showNotification(). Registrado com o escopo da própria tela (/cliente/, /painel/, /garcom/, /motoboy/).
   2. Notificação PUSH (11/12): o servidor manda o aviso (src/push.js) e ele aparece mesmo com o Fomito fechado,
      igual às notificações do YouTube e do Mercado Livre. Cliente: andamento do pedido; equipe: pedido novo, mesa, entrega.
      Com a própria tela à vista, a notificação chega sem som (a tela já toca o dela).

   De propósito NÃO tem "fetch": nada fica guardado no aparelho, toda tela continua vindo do servidor.

   Para remover de todos os aparelhos no futuro: publicar este arquivo com
   "self.registration.unregister()" no activate (o navegador busca o sw.js
   de novo a cada abertura e troca sozinho).
   ========================================================================== */

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (ev) => ev.waitUntil(self.clients.claim()));

const ICONE = "/compartilhado/img/icone-192.png";
const SELO = "/compartilhado/img/icone-selo-96.png"; // ícone pequeno da barra de notificações do Android

/* Chegou um aviso do servidor: mostra a notificação (o navegador exige mostrar sempre) */
self.addEventListener("push", (ev) => {
  let aviso = {};
  try { aviso = ev.data ? ev.data.json() : {}; } catch { aviso = { titulo: "Fomito", texto: ev.data ? ev.data.text() : "" }; }
  ev.waitUntil((async () => {
    const escopo = new URL(self.registration.scope).pathname;
    const janelas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const aVista = janelas.some((j) => j.visibilityState === "visible" && new URL(j.url).pathname.startsWith(escopo));
    await self.registration.showNotification(aviso.titulo || "Fomito", {
      body: aviso.texto || "",
      tag: aviso.tag || undefined,
      renotify: !!aviso.tag && !aVista,
      silent: aVista,
      icon: ICONE,
      badge: SELO,
      vibrate: aVista ? undefined : [200, 100, 200, 100, 200],
      data: { url: aviso.url || escopo },
    });
  })());
});

/* Tocou na notificação: volta para a tela que avisou (ou abre). Com endereço próprio (ex.: avaliar o pedido), vai até ele. */
self.addEventListener("notificationclick", (ev) => {
  ev.notification.close();
  const destino = new URL(ev.notification.data?.url || self.registration.scope, self.location.origin);
  ev.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const mesma = janelas.find((j) => new URL(j.url).pathname === destino.pathname)
      || janelas.find((j) => new URL(j.url).pathname.startsWith(new URL(self.registration.scope).pathname));
    if (mesma) {
      if (destino.search && mesma.navigate && new URL(mesma.url).href !== destino.href) {
        try { const nova = await mesma.navigate(destino.href); if (nova) return nova.focus(); } catch { /* segue para o foco */ }
      }
      return mesma.focus();
    }
    return self.clients.openWindow(destino.href);
  })());
});
