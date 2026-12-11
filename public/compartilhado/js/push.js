/* ==========================================================================
   FOMITO · NOTIFICAÇÕES PUSH (11/12, decisão do Miguel)
   --------------------------------------------------------------------------
   O aviso chega no celular (ou no computador) mesmo com o Fomito fechado, igual às notificações do YouTube e do
   Mercado Livre. O servidor manda (src/push.js); aqui o aparelho liga, desliga e testa.

   • Cliente: andamento do pedido (recebido, em preparo, saiu, pronto para retirar, entregue, cancelado) e o convite
     para avaliar. Liga logo depois de fazer o pedido ou na tela do pedido. Os avisos vão para a conta (celular).
   • Equipe: cada pessoa liga no próprio aparelho (menu da conta › Notificações neste aparelho; no garçom e no
     entregador, também pelo quadro de avisos). Os avisos são os da pessoa logada.
   • iPhone e iPad (iOS 16.4 ou mais novo): só com o site na Tela de Início (Compartilhar › Adicionar à Tela de Início)
     e aberto por lá. Fora disso, a tela explica o passo a passo.

   Depende de api.js (Fomito.api). O Service Worker é o /sw.js, com o escopo da tela (./).
   ========================================================================== */

window.Fomito = window.Fomito || {};

(() => {
  const nav = typeof navigator !== "undefined" ? navigator : {};
  const ehIphone = /iPhone|iPad|iPod/.test(nav.userAgent || "") || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
  const instalado = () => { try { return matchMedia("(display-mode: standalone)").matches || nav.standalone === true; } catch { return false; } };
  const temSuporte = () => typeof window !== "undefined" && "serviceWorker" in nav && "PushManager" in window && "Notification" in window && window.isSecureContext;
  const tela = () => `/${(location.pathname.split("/").filter(Boolean)[0] || "cliente")}/`;
  const CHAVE_NAO = "fomito.push.agoraNao"; // o cliente tocou "Agora não": não pergunta de novo por 3 dias

  /**
   * Situação neste aparelho:
   *   "ligado"      → permitido e inscrito
   *   "desligado"   → pode ligar (falta tocar em Ativar)
   *   "bloqueado"   → a pessoa bloqueou as notificações do site (só nas configurações do navegador)
   *   "iphone"      → iPhone/iPad fora da Tela de Início: precisa adicionar à Tela de Início
   *   "indisponivel"→ navegador sem notificações (antigo, ou iPhone com iOS antigo)
   */
  async function situacao() {
    if (!temSuporte()) return ehIphone && !instalado() ? "iphone" : "indisponivel";
    if (Notification.permission === "denied") return "bloqueado";
    if (Notification.permission !== "granted") return "desligado";
    const insc = await inscricaoAtual().catch(() => null);
    return insc ? "ligado" : "desligado";
  }

  let registro = null;
  async function registrar() {
    if (registro) return registro;
    registro = await nav.serviceWorker.register("../sw.js", { scope: "./" });
    /* Espera ficar ativo (o pushManager.subscribe exige um Service Worker ativo) */
    if (!registro.active) {
      await new Promise((ok) => {
        const sw = registro.installing || registro.waiting;
        if (!sw) return ok();
        sw.addEventListener("statechange", () => { if (sw.state === "activated") ok(); });
        setTimeout(ok, 4000);
      });
    }
    return registro;
  }
  async function inscricaoAtual() {
    const reg = await registrar();
    return reg.pushManager.getSubscription();
  }

  /* A chave pública do servidor vem em base64url; o navegador quer os bytes */
  const bytes = (b64) => {
    const s = atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  };

  /**
   * Liga as notificações (precisa vir de um toque: o navegador pergunta "Permitir notificações?").
   * quem: "cliente" ou "equipe". Devolve a situação depois.
   */
  async function ativar(quem = "cliente") {
    if (!temSuporte()) return situacao();
    let permissao = Notification.permission;
    if (permissao === "default") {
      try { permissao = await Notification.requestPermission(); } catch { permissao = "denied"; }
    }
    if (permissao !== "granted") return permissao === "denied" ? "bloqueado" : "desligado";
    const reg = await registrar();
    let insc = await reg.pushManager.getSubscription();
    if (!insc) {
      const { chave } = await Fomito.api("GET", "/push/chave");
      insc = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(chave) });
    }
    await Fomito.api("POST", "/push/inscrever", { quem, inscricao: insc.toJSON() }, { semTravar: true });
    try { localStorage.removeItem(CHAVE_NAO); } catch { /* sem armazenamento */ }
    return "ligado";
  }

  /** Desliga neste aparelho (o servidor esquece este aparelho) */
  async function desativar() {
    if (!temSuporte()) return;
    const insc = await inscricaoAtual().catch(() => null);
    if (!insc) return;
    await Fomito.api("POST", "/push/sair", { endpoint: insc.endpoint }, { semTravar: true }).catch(() => {});
    await insc.unsubscribe().catch(() => {});
  }

  /** Já permitido: confirma a inscrição no servidor (ex.: entrou na conta, ou o navegador trocou a inscrição) */
  async function sincronizar(quem = "cliente") {
    if (!temSuporte() || Notification.permission !== "granted") return;
    try { await ativar(quem); } catch { /* fica para a próxima abertura */ }
  }

  /** Saiu da conta neste aparelho: os avisos da conta param aqui (o cliente) ou o aparelho é esquecido (equipe) */
  async function aoSair(quem = "cliente") {
    if (!temSuporte()) return;
    const insc = await inscricaoAtual().catch(() => null);
    if (!insc) return;
    if (quem === "equipe") return desativar();
    await Fomito.api("POST", "/push/soltar-conta", { endpoint: insc.endpoint }, { semTravar: true }).catch(() => {});
  }

  async function testar() {
    const insc = await inscricaoAtual();
    if (!insc) throw new Error("As notificações não estão ligadas neste aparelho.");
    return Fomito.api("POST", "/push/teste", { endpoint: insc.endpoint, tela: tela() });
  }

  const agoraNao = () => { try { localStorage.setItem(CHAVE_NAO, String(Date.now())); } catch { /* sem armazenamento */ } };
  const disseAgoraNao = () => { try { return Date.now() - Number(localStorage.getItem(CHAVE_NAO) || 0) < 3 * 86400000; } catch { return false; } };

  /* ---------- Textos para qualquer pessoa entender ---------- */
  const PASSOS_IPHONE = [
    "Toque no botão <b>Compartilhar</b> do Safari (o quadrado com a seta para cima, embaixo da tela).",
    "Role a lista e toque em <b>Adicionar à Tela de Início</b>. Depois toque em <b>Adicionar</b>.",
    "Feche o Safari e abra o <b>ícone novo</b> que apareceu na tela do celular.",
    "Entre com o seu celular e senha e toque em <b>Ativar notificações</b>.",
  ];
  const textoBloqueado = () => (ehIphone
    ? "As notificações foram bloqueadas. Para liberar: Ajustes do iPhone › Notificações › escolha este app › Permitir Notificações."
    : /Android/.test(nav.userAgent || "")
      ? "As notificações foram bloqueadas. Para liberar: toque no cadeado ao lado do endereço do site › Permissões › Notificações › Permitir. Depois recarregue a página."
      : "As notificações foram bloqueadas. Para liberar: clique no cadeado ao lado do endereço do site › Notificações › Permitir. Depois recarregue a página.");

  Fomito.push = { situacao, ativar, desativar, sincronizar, aoSair, testar, temSuporte, ehIphone, instalado, agoraNao, disseAgoraNao, PASSOS_IPHONE, textoBloqueado };
})();
