/* ==========================================================================
   FOMITO · SERVICE WORKER MÍNIMO (Lote 3B)
   --------------------------------------------------------------------------
   Existe só para o celular mostrar a notificação do garçom e do motoboy:
   o Chrome do Android não aceita "new Notification()" na página, apenas
   registration.showNotification(). Registrado pelo alertas.js com escopo
   /garcom/ e /motoboy/ (não controla o cardápio nem o painel).

   De propósito NÃO tem "fetch": nada fica guardado no aparelho, toda tela
   continua vindo do servidor. Também não tem Web Push (fica no backlog).

   Para remover de todos os aparelhos no futuro: publicar este arquivo com
   "self.registration.unregister()" no activate (o navegador busca o sw.js
   de novo a cada abertura e troca sozinho).
   ========================================================================== */

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (ev) => ev.waitUntil(self.clients.claim()));

/* Tocou na notificação: volta para a tela que avisou (ou abre a do garçom/motoboy) */
self.addEventListener("notificationclick", (ev) => {
  ev.notification.close();
  const destino = new URL(ev.notification.data?.url || self.registration.scope, self.location.origin);
  ev.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const mesma = janelas.find((j) => new URL(j.url).pathname === destino.pathname)
      || janelas.find((j) => new URL(j.url).pathname.startsWith(new URL(self.registration.scope).pathname));
    if (mesma) return mesma.focus();
    return self.clients.openWindow(destino.href);
  })());
});
