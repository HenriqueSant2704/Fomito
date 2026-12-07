/* ==========================================================================
   FOMITO · LEITOR DO QR CODE DA MESA (cardápio do cliente)
   --------------------------------------------------------------------------
   Pedido do dono (06/12): no Finalizar › Comer no local, sem ter lido o QR Code,
   faltava um botão para ler o QR da mesa. Este arquivo:
     1. desenha o botão "Ler o QR Code da mesa" (botao(), usado no blocoLocal do cliente.js);
     2. abre uma janela com a câmera traseira e um quadro de mira (abrir());
     3. lê o QR com o BarcodeDetector do navegador (Chrome no Android) ou, sem ele
        (Safari do iPhone), com o jsQR copiado no projeto (compartilhado/js/vendor/),
        baixado só quando o leitor abre;
     4. aceita só o link do cardápio desta loja com o código da mesa (codigoDoLink()):
        QR de outro site nunca é aberto;
     5. desliga a câmera ao fechar (✕, Esc, toque fora) e ao ler.
   O código lido segue o mesmo caminho do ?m= do link (Fomito.usarMesa, em api.js):
   quem confere a mesa é o servidor, e a sacola continua como estava.
   ========================================================================== */

window.Fomito = window.Fomito || {};

(() => {
  const MENSAGENS = {
    semCamera: "Sem acesso à câmera. Libere a câmera para este site ou aponte a câmera do celular para o QR Code da mesa.",
    outraLoja: "Este QR Code não é de uma mesa desta loja.",
    semLeitor: "Não foi possível abrir o leitor de QR Code. Verifique a conexão e tente novamente.",
    falhou: "Não foi possível concluir a operação. Tente novamente.",
    abrindo: "Abrindo a câmera…",
    aponte: "Aponte a câmera para o QR Code da mesa.",
    conferindo: "Conferindo a mesa…",
  };
  /* O mesmo formato que o servidor aceita (src/loja.js, mesaDoCodigo) */
  const CODIGO = /^[a-z0-9]{4,12}$/;
  /* Endereços do cardápio: o QR do painel leva "/?m=", que o servidor manda para "/cliente/?m=" */
  const CAMINHOS = ["/", "/index.html", "/cliente", "/cliente/", "/cliente/index.html"];
  const BIBLIOTECA = "../compartilhado/js/vendor/jsQR.min.js";
  const INTERVALO = 250; // ms entre uma procura e outra (poupa a bateria e a memória do celular)
  const ESPERA_ERRO = 2000; // depois de um erro de conexão, espera um pouco antes de conferir de novo

  /* Ícone de QR Code (linha, 24x24), no mesmo desenho dos outros de icones.js */
  if (Fomito.icones && !Fomito.icones.qrcode) {
    Fomito.icones.qrcode = '<rect x="3.5" y="3.5" width="6.5" height="6.5" rx="1.2"/><rect x="14" y="3.5" width="6.5" height="6.5" rx="1.2"/><rect x="3.5" y="14" width="6.5" height="6.5" rx="1.2"/><path d="M14 14h2.5v2.5H14zM18.5 14h2M20.5 16.5v4h-4M14 19v1.5"/>';
  }

  /**
   * Conteúdo lido no QR → código da mesa, ou null se não for o link do cardápio DESTA loja.
   * Aceita só http(s), da mesma origem (ou de uma das origens dadas), no endereço do cardápio
   * e com UM parâmetro "m" no formato do servidor. Recusa outro site, "javascript:", link sem "m",
   * "m" vazio ou com caracteres estranhos.
   * Com a página em https, aceita também o http do MESMO host: o QR impresso vem do servidor com
   * req.protocol (src/rotas.js), que sai http se o proxy não avisar o https. É seguro porque o
   * leitor nunca abre o endereço lido: usa só o código, e quem confere a mesa é o servidor.
   */
  function codigoDoLink(texto, origens) {
    const bruto = String(texto ?? "").trim();
    if (!bruto || bruto.length > 500) return null;
    let url;
    try { url = new URL(bruto); } catch { return null; }
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    const aceitas = [].concat(origens || []).map((o) => { try { return new URL(o); } catch { return null; } }).filter(Boolean);
    const daLoja = aceitas.some((o) => o.origin === url.origin || (o.protocol === "https:" && url.protocol === "http:" && o.host === url.host));
    if (!daLoja) return null;
    if (url.username || url.password) return null;
    if (!CAMINHOS.includes(url.pathname)) return null;
    const m = url.searchParams.getAll("m");
    return m.length === 1 && CODIGO.test(m[0]) ? m[0] : null;
  }

  /* getUserMedia só existe em página segura: HTTPS ou o localhost do computador */
  const podeUsarCamera = () => !!(window.isSecureContext && navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === "function");

  /** O botão do bloco "Sua mesa" (Finalizar › Comer no local, sem ter lido o QR) */
  function botao() {
    return `
      <button type="button" class="btn btn--primario btn--bloco leitor-qr__botao" data-ler-qr-mesa>${Fomito.icone("qrcode")}Ler o QR Code da mesa</button>
      <div class="aviso aviso--erro leitor-qr__aviso" data-leitor-aviso role="alert" hidden></div>`;
  }

  /* Aviso embaixo do botão (sem câmera, permissão negada...). Sem o bloco na tela, vira um aviso rápido. */
  function mostrarAviso(texto) {
    const el = document.querySelector("[data-leitor-aviso]");
    if (!el) return Fomito.toast?.(texto, "info");
    el.innerHTML = `${Fomito.icone("info", "ic--sm")}<span></span>`;
    el.querySelector("span").textContent = texto;
    el.hidden = false;
  }
  function limparAviso() {
    const el = document.querySelector("[data-leitor-aviso]");
    if (el) el.hidden = true;
  }

  /* jsQR: só para navegador sem BarcodeDetector, e só depois que a câmera abre */
  let baixando = null;
  function carregarBiblioteca() {
    if (typeof window.jsQR === "function") return Promise.resolve();
    baixando = baixando || new Promise((ok, erro) => {
      const s = document.createElement("script");
      s.src = BIBLIOTECA;
      s.async = true;
      s.onload = () => (typeof window.jsQR === "function" ? ok() : erro(new Error("jsQR")));
      s.onerror = () => { baixando = null; s.remove(); erro(new Error("jsQR")); };
      document.head.appendChild(s);
    });
    return baixando;
  }

  /* Devolve uma função (video) → lista de textos lidos no quadro atual */
  async function criarDetector() {
    if (typeof window.BarcodeDetector === "function") {
      try {
        const formatos = await window.BarcodeDetector.getSupportedFormats?.();
        if (!formatos || formatos.includes("qr_code")) {
          const d = new window.BarcodeDetector({ formats: ["qr_code"] });
          return async (video) => (await d.detect(video)).map((c) => c.rawValue);
        }
      } catch { /* sem leitura nativa de QR: usa o jsQR */ }
    }
    await carregarBiblioteca();
    const quadro = document.createElement("canvas");
    const ctx = quadro.getContext("2d", { willReadFrequently: true });
    return async (video) => {
      const w = video.videoWidth;
      const h = video.videoHeight;
      if (!w || !h) return [];
      const escala = Math.min(1, 640 / Math.max(w, h)); // imagem menor: lê mais rápido e gasta menos memória
      quadro.width = Math.round(w * escala);
      quadro.height = Math.round(h * escala);
      ctx.drawImage(video, 0, 0, quadro.width, quadro.height);
      const img = ctx.getImageData(0, 0, quadro.width, quadro.height);
      const r = window.jsQR(img.data, img.width, img.height, { inversionAttempts: "dontInvert" });
      return r ? [r.data] : [];
    };
  }

  /**
   * Abre o leitor. opcoes:
   *   usarCodigo(codigo) → Promise de null (deu certo: a janela fecha) ou do texto do erro (a janela continua lendo);
   *   origens            → endereços aceitos no QR (padrão: o desta página).
   * Resolve com { lido: codigo }, { fechado: true } ou { erro: texto } (o texto também aparece embaixo do botão).
   */
  let aberto = null;
  function abrir({ usarCodigo, origens = [location.origin] } = {}) {
    if (aberto) return aberto; // um leitor por vez (duplo toque no botão)
    limparAviso();
    if (!podeUsarCamera()) {
      mostrarAviso(MENSAGENS.semCamera);
      return Promise.resolve({ erro: MENSAGENS.semCamera });
    }
    aberto = new Promise((resolver) => {
      const camada = document.createElement("div");
      camada.className = "sobreposicao sobreposicao--centro leitor-qr";
      camada.innerHTML = `
        <div class="folha leitor-qr__folha" role="dialog" aria-modal="true" aria-labelledby="leitorQrTitulo">
          <div class="folha__topo"><h2 id="leitorQrTitulo">Ler o QR Code da mesa</h2><button type="button" class="btn-icone" data-fechar aria-label="Fechar">${Fomito.icone("fechar")}</button></div>
          <div class="leitor-qr__visor">
            <video class="leitor-qr__video" playsinline muted autoplay aria-hidden="true"></video>
            <span class="leitor-qr__mira" aria-hidden="true"></span>
          </div>
          <p class="leitor-qr__status" data-leitor-status role="status" aria-live="polite">${MENSAGENS.abrindo}</p>
          <button type="button" class="btn btn--contorno btn--bloco" data-fechar>Fechar</button>
        </div>`;
      document.body.appendChild(camada);
      const video = camada.querySelector("video");
      const status = camada.querySelector("[data-leitor-status]");
      /* playsinline e muted também como propriedade: o Safari do iPhone só mostra a câmera na página assim */
      Object.assign(video, { playsInline: true, muted: true, autoplay: true });

      let fluxo = null;
      let fechado = false;
      let relogio = null;
      let detectar = null;
      let recusado = ""; // último QR de outra loja (ou de mesa desconhecida): não confere de novo enquanto estiver na frente

      const mostrar = (texto, erro = false) => {
        status.textContent = texto;
        status.classList.toggle("leitor-qr__status--erro", erro);
      };
      const pararCamera = (f) => { try { f?.getTracks().forEach((t) => t.stop()); } catch { /* já parada */ } };
      /* O voltar do celular (Android) fecha a janela em vez de sair do cardápio: o mesmo padrão da janela de
         avaliar (cliente.js), com uma entrada a mais no histórico e o mesmo endereço */
      const marca = `leitorQR-${Date.now()}`;
      let comHistorico = false;
      try { history.pushState({ leitorQR: marca }, "", location.href); comHistorico = true; } catch { /* sem histórico: só o ✕ e o Esc */ }
      /* Fechar pelo ✕, pelo Esc ou ao ler tira a entrada do histórico; só depois a tela segue (o endereço volta a ser
         o do cardápio antes de quem abriu mexer nele, ex.: o ?m= da mesa) */
      const tirarDoHistorico = () => new Promise((ok) => {
        if (!comHistorico || history.state?.leitorQR !== marca) return ok();
        let reserva = null;
        const pronto = () => { window.removeEventListener("popstate", pronto); clearTimeout(reserva); ok(); };
        reserva = setTimeout(pronto, 600); // o navegador não avisou a volta: segue assim mesmo
        window.addEventListener("popstate", pronto);
        history.back();
      });
      function fechar(resultado, { saindo = false } = {}) {
        if (fechado) return;
        fechado = true;
        clearTimeout(relogio);
        pararCamera(fluxo);
        fluxo = null;
        try { video.pause?.(); video.srcObject = null; } catch { /* vídeo já descartado */ }
        document.removeEventListener("keydown", tecla, true);
        document.removeEventListener("visibilitychange", aoEsconder);
        window.removeEventListener("pagehide", aoSair);
        window.removeEventListener("popstate", aoVoltar);
        camada.remove(); // foco.js devolve o foco ao botão que abriu
        if (resultado.erro) mostrarAviso(resultado.erro);
        if (saindo) return resolver(resultado); // a página está indo embora: não mexe no histórico
        tirarDoHistorico().then(() => resolver(resultado));
      }
      /* A página some (outro app, aba trocada, celular bloqueado) ou vai embora: a câmera desliga na hora */
      function aoEsconder() { if (document.hidden) fechar({ fechado: true }); }
      function aoSair() { fechar({ fechado: true }, { saindo: true }); }
      function aoVoltar() { fechar({ fechado: true }); }
      document.addEventListener("visibilitychange", aoEsconder);
      window.addEventListener("pagehide", aoSair);
      window.addEventListener("popstate", aoVoltar);
      function tecla(e) {
        if (e.key === "Escape") { e.stopPropagation(); e.preventDefault?.(); fechar({ fechado: true }); }
        else Fomito.prenderFoco?.(e, camada);
      }
      document.addEventListener("keydown", tecla, true);
      camada.addEventListener("click", (e) => {
        if (e.target === camada || e.target.closest?.("[data-fechar]")) fechar({ fechado: true });
      });
      camada.querySelector("[data-fechar]").focus?.();

      async function usar(codigo, texto) {
        mostrar(MENSAGENS.conferindo);
        let erro = null;
        try { erro = (await usarCodigo?.(codigo)) || null; } catch (err) { erro = err?.message || MENSAGENS.falhou; }
        if (fechado) return;
        if (!erro) return fechar({ lido: codigo });
        /* Só o QR que não é desta loja fica recusado. Erro de conexão: o mesmo QR é conferido de novo, com uma pausa */
        const deOutraLoja = erro === MENSAGENS.outraLoja;
        if (deOutraLoja) recusado = texto;
        mostrar(erro, true);
        relogio = setTimeout(procurar, deOutraLoja ? INTERVALO : ESPERA_ERRO);
      }

      async function procurar() {
        if (fechado) return;
        let textos = [];
        try { textos = await detectar(video); } catch { textos = []; } // quadro ainda sem imagem
        if (fechado) return;
        for (const texto of textos) {
          if (!texto || texto === recusado) continue;
          const codigo = codigoDoLink(texto, origens);
          if (codigo) return usar(codigo, texto);
          recusado = texto;
          mostrar(MENSAGENS.outraLoja, true); // não navega para o QR de fora
        }
        relogio = setTimeout(procurar, INTERVALO);
      }

      (async () => {
        let f;
        try {
          f = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" } }, audio: false });
        } catch {
          return fechar({ erro: MENSAGENS.semCamera }); // permissão negada, sem câmera ou câmera em uso
        }
        if (fechado) return pararCamera(f); // fechou enquanto pedia a permissão
        fluxo = f;
        video.srcObject = fluxo;
        try { await video.play?.(); } catch { /* o autoplay mudo segue sozinho */ }
        detectar = await criarDetector().catch(() => null); // o jsQR só é baixado com a câmera aberta
        if (fechado) return;
        if (!detectar) return fechar({ erro: MENSAGENS.semLeitor });
        mostrar(MENSAGENS.aponte);
        procurar();
      })();
    }).finally(() => { aberto = null; });
    return aberto;
  }

  Fomito.leitorQR = { abrir, botao, codigoDoLink, podeUsarCamera, MENSAGENS };
})();
