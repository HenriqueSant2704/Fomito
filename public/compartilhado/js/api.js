/* ==========================================================================
   FOMITO · CONVERSA COM O SERVIDOR
   --------------------------------------------------------------------------
   Este arquivo é o primeiro de toda tela. Ele:
     1. baixa o estado do sistema (GET /api/estado) antes de a tela montar;
     2. carrega os scripts da tela, na ordem;
     3. pede o estado de novo a cada 3 segundos (o "tempo real": o cliente
        pede no celular e o painel, o garçom e o motoboy veem na hora);
     4. faz as ações (Fomito.acao), que sempre passam pelo servidor;
     5. cuida da conexão (Lote 3A): prazos, uma busca por vez, recuo nas
        falhas, vigia do aviso em tempo real e a faixa "Sem conexão" no topo.
        As regras puras ficam em rede.js (carregado antes deste arquivo).

   As telas leem tudo de Fomito.estado de forma imediata (sem esperar),
   como no protótipo. Só as ações esperam o servidor responder.
   ========================================================================== */

window.Fomito = window.Fomito || {};

(() => {
  const R = Fomito.rede; // rede.js: uma linha <script> antes desta em cada index.html
  const tela = location.pathname.split("/").filter(Boolean)[0] || "cliente";
  document.documentElement.setAttribute("data-fomito-tela", tela); // a faixa da conexão desloca o topo de cada tela
  /* Cardápio do cliente (não é painel, garçom, motoboy nem portal). Vai em cada chamada como "X-Tela: cliente":
     com a equipe logada no mesmo navegador, o pedido feito pelo cardápio continua sendo do CLIENTE */
  const telaDoCliente = !["painel", "garcom", "motoboy", "portal"].includes(location.pathname.split("/").filter(Boolean)[0]);

  /* Cada aparelho do cliente ganha um identificador próprio (fica só nele).
     Assim ele vê os próprios pedidos e a comanda da mesa, e mais ninguém. */
  let dispositivo = "";
  try {
    dispositivo = localStorage.getItem("fomito.dispositivo") || "";
    if (!dispositivo) { dispositivo = crypto.randomUUID(); localStorage.setItem("fomito.dispositivo", dispositivo); }
  } catch { dispositivo = crypto.randomUUID ? crypto.randomUUID() : `d${Date.now()}${String(Math.random()).slice(2, 10)}`; }

  /* Código da mesa vindo do QR Code (?m=abc123) */
  /* Fica lembrado por 6 horas: se o cliente recarregar ou abrir sem o ?m=, continua na mesma mesa.
     Quando a comanda dele é fechada, o celular esquece a mesa na hora (Fomito.esquecerMesa). */
  let codigoMesa = (() => {
    const daUrl = new URLSearchParams(location.search).get("m") || "";
    try {
      if (daUrl) { localStorage.setItem("fomito.mesaQR", JSON.stringify({ codigo: daUrl, em: Date.now() })); return daUrl; }
      const salvo = JSON.parse(localStorage.getItem("fomito.mesaQR"));
      return salvo && Date.now() - salvo.em < 6 * 3600 * 1000 ? salvo.codigo : "";
    } catch { return daUrl; }
  })();

  Fomito.estado = {
    sessao: null, cliente: null, versao: null, config: null, cardapio: null, mesaQR: null,
    pedidos: [], comandas: { abertas: [], fechadas: [] }, caixa: { aberto: null },
    clientes: [], usuarios: [], mesas: [], relatorio: null, estoque: [],
  };
  Fomito.codigoMesa = codigoMesa;
  Fomito.esquecerMesa = () => {
    codigoMesa = "";
    Fomito.codigoMesa = "";
    Fomito.estado.mesaQR = null;
    try { localStorage.removeItem("fomito.mesaQR"); } catch { /* sem armazenamento */ }
    /* Tira o ?m= do endereço: recarregar a página não volta para a mesa */
    const url = new URL(location.href);
    /* history.state fica: com o leitor do QR aberto, a entrada dele no histórico continua dele */
    if (url.searchParams.has("m")) { url.searchParams.delete("m"); history.replaceState(history.state, "", url); }
  };
  /* Leitor do QR dentro do cardápio (cliente/leitor-qr.js): o código lido segue o mesmo caminho do ?m= do link,
     sem recarregar a página (a sacola e a tela de finalizar continuam). A próxima busca do estado leva o código
     e o servidor diz qual é a mesa (ou nenhuma, se o código não for desta loja).
     Código fora do formato do servidor (src/loja.js, mesaDoCodigo) é ignorado: devolve false e nada muda. */
  Fomito.usarMesa = (codigo) => {
    const c = String(codigo ?? "");
    if (!/^[a-z0-9]{4,12}$/.test(c)) return false;
    codigoMesa = c;
    Fomito.codigoMesa = codigoMesa;
    try { localStorage.setItem("fomito.mesaQR", JSON.stringify({ codigo: codigoMesa, em: Date.now() })); } catch { /* sem armazenamento */ }
    /* O endereço fica igual ao do QR: recarregar a página continua na mesa, como quem abriu o link */
    const url = new URL(location.href);
    url.searchParams.set("m", codigoMesa);
    history.replaceState(history.state, "", url);
    return true;
  };

  /** Chamada à API. Erro do servidor vira um Error com a mensagem para mostrar na tela. */
  /* Envios (POST/PUT/DELETE) em andamento: o mesmo envio clicado de novo espera o primeiro,
     em vez de ir duas vezes para o servidor (ex.: duplo clique em "Enviar no WhatsApp"). */
  const emAndamento = new Map();
  let ocupadas = 0;
  const travar = () => { ocupadas++; document.body?.classList.add("ocupado"); };
  const destravar = () => { if (--ocupadas === 0) document.body?.classList.remove("ocupado"); };

  /* Saúde da conexão ("ok", "instavel" ou "sem"), alimentada pelas buscas do estado */
  const saude = R.criarSaude();
  const semInternet = () => typeof navigator !== "undefined" && navigator.onLine === false;
  const erroRede = (mensagem, marcas) => Object.assign(new Error(mensagem), marcas);
  const erroSemResposta = (metodo, extra, comChave = false) => erroRede(
    metodo === "GET" ? R.MENSAGENS.leituraFalhou : comChave ? R.MENSAGENS.semRespostaComChave : R.MENSAGENS.semResposta, { semResposta: true, ...extra });

  /**
   * Chamada à API. opcoes:
   *   semTravar → não trava os botões da tela enquanto espera (ex.: reserva da Frente de caixa);
   *   manter    → o envio continua mesmo se a página fechar (keepalive, sem prazo);
   *   prazo     → prazo próprio em ms (tempo: o mesmo, nome usado pela Frente de caixa).
   * Erros: naoEnviado (nada saiu do aparelho), semResposta (saiu, mas a resposta não veio a tempo),
   * status (o servidor respondeu com erro) e respondeu (a mensagem é do NOSSO servidor, não do proxy).
   */
  function api(metodo, url, corpo, opcoes = {}) {
    if (metodo === "GET") return chamar(metodo, url, corpo, opcoes);
    const chave = `${metodo} ${url} ${corpo === undefined ? "" : JSON.stringify(corpo)}`;
    if (emAndamento.has(chave)) return emAndamento.get(chave);
    /* Enquanto o servidor não responde, os botões ficam travados (sem envio em dobro) */
    const trava = !opcoes.semTravar;
    if (trava) travar();
    const envio = enviar(metodo, url, corpo, opcoes).finally(() => { emAndamento.delete(chave); if (trava) destravar(); });
    emAndamento.set(chave, envio);
    return envio;
  }

  /* Envio (POST/PUT/DELETE): sem internet nada sai; rota crítica com a conexão caída confere antes.
     O aparelho dizer "sem internet" não basta (o Chrome às vezes erra): confere o servidor antes de recusar. */
  async function enviar(metodo, url, corpo, opcoes) {
    if (semInternet() && !(await servidorResponde())) {
      perdeuRede();
      throw erroRede(R.MENSAGENS.semInternet, { naoEnviado: true });
    }
    if (saude.estado === "sem" && R.rotaCritica(metodo, url) && !(await servidorResponde())) {
      throw erroRede(semInternet() ? R.MENSAGENS.semInternet : R.MENSAGENS.semServidor, { naoEnviado: true });
    }
    try {
      return await chamar(metodo, url, corpo, opcoes);
    } catch (err) {
      if (err.semResposta) buscarJa(0); // a operação pode ter sido registrada: a tela mostra o que o servidor tem
      throw err;
    }
  }

  /* Prazo de reserva para navegador sem AbortController: a espera desiste sozinha (a resposta, se vier, é ignorada) */
  function reservaDePrazo(ms, aoEsgotar) {
    let relogio = null;
    const promessa = new Promise((_, erro) => { relogio = setTimeout(() => { aoEsgotar?.(); erro(new Error("prazo")); }, ms); });
    promessa.catch(() => {});
    return { correr: (p) => Promise.race([p, promessa]), cancelar: () => clearTimeout(relogio) };
  }

  /* Busca rápida (5 s) antes de um envio crítico quando a conexão está caída */
  async function servidorResponde() {
    const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const reserva = ctl ? null : reservaDePrazo(R.PRAZOS.rapida);
    const relogio = ctl ? setTimeout(() => ctl.abort(), R.PRAZOS.rapida) : null;
    try {
      const pedido = fetch("/saude", { cache: "no-store", credentials: "same-origin", ...(ctl ? { signal: ctl.signal } : {}) });
      const r = await (reserva ? reserva.correr(pedido) : pedido);
      if (!r.ok) return false;
      buscarJa(0); // respondeu: o estado da tela é atualizado em seguida
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(relogio);
      reserva?.cancelar();
    }
  }

  async function chamar(metodo, url, corpo, opcoes = {}) {
    const texto = corpo === undefined ? undefined : JSON.stringify(corpo);
    const manter = !!opcoes.manter;
    const prazo = opcoes.prazo || opcoes.tempo || R.prazoDe(metodo, url, texto ? texto.length : 0);
    const ctl = !manter && typeof AbortController !== "undefined" ? new AbortController() : null;
    let esgotou = false;
    const relogio = ctl ? setTimeout(() => { esgotou = true; ctl.abort(); }, prazo) : null;
    const reserva = !manter && !ctl ? reservaDePrazo(prazo, () => { esgotou = true; }) : null;
    const correr = (p) => (reserva ? reserva.correr(p) : p);
    let r;
    let dados = null;
    try {
      r = await correr(fetch(`/api${url}`, {
        method: metodo,
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-Dispositivo": dispositivo, ...(telaDoCliente ? { "X-Tela": "cliente" } : {}) },
        body: texto,
        ...(manter ? { keepalive: true } : {}),
        ...(ctl ? { signal: ctl.signal } : {}),
      }));
      dados = await correr(r.json().catch(() => null));
    } catch {
      throw erroSemResposta(metodo, {}, opcoes.comChave);
    } finally {
      clearTimeout(relogio);
      reserva?.cancelar();
    }
    if (esgotou) throw erroSemResposta(metodo, {}, opcoes.comChave); // o prazo acabou enquanto lia a resposta
    if (!r.ok) {
      if (r.status === 401 && Fomito.estado.sessao) setTimeout(() => location.replace("../portal/"), 1200);
      /* 5xx sem a mensagem do nosso servidor: é o proxy (Render reiniciando). O envio pode ter sido registrado. */
      if (r.status >= 500 && !dados?.error) throw erroSemResposta(metodo, { status: r.status, respondeu: false }, opcoes.comChave);
      throw Object.assign(new Error(dados?.error || "Não foi possível concluir a operação. Tente novamente."), { status: r.status, codigo: dados?.codigo, respondeu: !!dados?.error });
    }
    return dados ?? {};
  }

  /* Texto digitado por clientes e pela equipe (nomes, endereços, observações) nunca vira código na tela:
     tira "<" e ">" de tudo que vem dos pedidos, comandas, clientes e caixa (o servidor também não grava mais)
     e troca a aspa reta (") pela tipográfica (”), para o texto não fechar um atributo como title="..." */
  const semTags = (v) => {
    if (typeof v === "string") return /[<>"]/.test(v) ? v.replace(/[<>]/g, "").replace(/"/g, "”") : v;
    if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) v[i] = semTags(v[i]); return v; }
    if (v && typeof v === "object") { for (const k of Object.keys(v)) v[k] = semTags(v[k]); return v; }
    return v;
  };
  let iniciado = false;
  function aplicar(novo) {
    const e = Fomito.estado;
    /* sessao e usuarios também: os nomes da equipe são comparados com os dos pedidos (ex.: p.motoboy === eu) */
    ["sessao", "usuarios", "cliente", "pedidos", "comandas", "caixa", "clientes", "relatorio", "maisPedidos"].forEach((k) => { if (novo[k]) semTags(novo[k]); });
    ["sessao", "cliente", "versao", "mesaQR", "pedidos", "comandas", "caixa", "clientes", "usuarios", "mesas", "relatorio", "maisPedidos", "loja", "estoque", "formas"]
      .forEach((k) => { if (k in novo) e[k] = novo[k]; });
    if (novo.config) e.config = novo.config;
    if (novo.cardapio) {
      /* Troca o conteúdo do mesmo objeto: as telas guardam a referência em "dados" */
      if (e.cardapio) { Object.keys(e.cardapio).forEach((k) => delete e.cardapio[k]); Object.assign(e.cardapio, novo.cardapio); }
      else e.cardapio = novo.cardapio;
    }
    if (iniciado && (novo.config || novo.cardapio)) {
      Fomito.config?.aplicarMarca();
      document.dispatchEvent(new CustomEvent("fomito:loja"));
    }
    /* Versão do sistema publicada: mudou com a tela aberta → a faixa oferece "Atualizar" */
    if (novo.sistema) {
      if (!versaoSistema) versaoSistema = novo.sistema;
      else if (novo.sistema !== versaoSistema && !versaoNova) { versaoNova = true; desenharFaixa(); }
    }
  }
  let versaoSistema = null;
  let versaoNova = false;

  /* Painel, garçom e motoboy: a sessão caiu com a tela aberta (senha trocada em outro aparelho, "Sair de todos
     os aparelhos", acesso removido): a tela volta ao Portal. Antes confere de novo, 1,5 s depois: uma resposta
     atrasada, de um pedido feito com o cookie velho logo antes de trocar a senha NESTE aparelho, não conta. */
  const telaDaEquipe = ["painel", "garcom", "motoboy"].includes(location.pathname.split("/").filter(Boolean)[0]);
  let conferindoSessao = false;
  async function sessaoCaiu() {
    if (conferindoSessao) return true;
    conferindoSessao = true;
    try {
      await new Promise((ok) => setTimeout(ok, 1500));
      const denovo = await api("GET", "/estado?v=").catch(() => null);
      if (denovo && !denovo.sessao) { location.replace("../portal/"); return true; }
      return false;
    } finally { conferindoSessao = false; }
  }

  /* Uma busca do estado por vez. Pedidos feitos durante uma busca viram UMA próxima busca, que sai quando
     a atual termina (a resposta reflete o que mudou no meio). Cada busca leva um número: resposta de uma
     busca mais antiga que a última aplicada é descartada. */
  const fila = R.criarFila();
  const sequencia = R.criarSequencia();

  async function buscarEstado(opcoes) {
    /* Até 3 voltas: quando a sessão parece ter caído e não caiu, busca de novo AQUI, dentro da mesma vez da fila.
       (Chamar sincronizar() daqui esperaria a própria busca terminar: a tela travaria para sempre.) */
    for (let volta = 0; volta < 3; volta++) {
      const n = sequencia.proximo();
      const q = new URLSearchParams({ v: Fomito.estado.versao ?? "" });
      if (codigoMesa) q.set("m", codigoMesa);
      if (telaDoCliente) q.set("tela", "cliente"); // cardápio: sempre a visão do cliente, mesmo com a equipe logada neste navegador
      const novo = await chamar("GET", `/estado?${q}`, undefined, opcoes);
      if (telaDaEquipe && iniciado && Fomito.estado.sessao && !novo.sessao) {
        if (await sessaoCaiu()) return;
        continue; // a sessão continua (cookie novo deste aparelho): busca de novo, normalmente
      }
      if (!sequencia.aceitar(n)) return; // resposta antiga: já foi aplicada uma mais nova
      aplicar(novo);
      if (iniciado) document.dispatchEvent(new CustomEvent("fomito:estado")); // as telas conferem o que mudou na hora
      return;
    }
  }

  /** Baixa o estado atual do servidor. */
  function sincronizar(opcoes) {
    return fila.pedir(async () => {
      try {
        await buscarEstado(opcoes);
        conexaoOk();
      } catch (err) {
        /* Só "sem resposta" é falha de rede. Erro do servidor (respondeu) ou da tela ao aplicar o estado
           (revisão: um erro de JavaScript não pode virar "Sem conexão") deixa a conexão como boa. */
        if (err.semResposta) conexaoFalhou();
        else conexaoOk();
        throw err;
      }
    });
  }

  /* ---------- Conexão: saúde, agenda das buscas e faixa no topo ---------- */
  /* A agenda marca a próxima busca: normal (3 s, ou 20 s com o aviso em tempo real ligado) ou com recuo nas falhas */
  const agenda = R.criarAgenda({ executar: () => sincronizar(), cardapio: telaDoCliente });
  const buscarJa = (ms = 40) => agenda.agora(ms);

  function conexaoOk() {
    agenda.sucesso();
    mudouConexao(saude.sucesso(Date.now()));
  }
  function conexaoFalhou() {
    agenda.falha();
    mudouConexao(saude.falha({ semInternet: semInternet() }));
  }
  function perdeuRede() { mudouConexao(saude.foraDoAr()); }

  let restabelecidaAte = 0;
  let apagarRestabelecida = null;
  function mudouConexao({ antes, depois, mudou }) {
    if (!mudou) return;
    document.documentElement.setAttribute("data-conexao", depois);
    if (depois === "ok") {
      restabelecidaAte = Date.now() + 5000;
      clearTimeout(apagarRestabelecida);
      apagarRestabelecida = setTimeout(desenharFaixa, 5100);
    }
    document.dispatchEvent(new CustomEvent("fomito:conexao", { detail: { estado: depois, antes, ultimaAtualizacao: saude.ultimoSucesso } }));
    desenharFaixa();
  }
  document.documentElement.setAttribute("data-conexao", "ok");

  /* Faixa fixa no topo: "Conexão instável", "Sem conexão" (com "Tentar agora"), "Conexão restabelecida"
     ou "Nova versão do sistema". O conteúdo da tela desce o tamanho da faixa (--faixa-altura). */
  let faixa = null;
  function criarFaixa() {
    const estilo = document.createElement("style");
    estilo.textContent = `
      .faixa-conexao { position:fixed; top:0; left:0; right:0; z-index:900; display:flex; align-items:center; justify-content:center;
        flex-wrap:wrap; gap:6px 12px; padding:8px 16px; padding-top:max(8px, env(safe-area-inset-top, 0px));
        font:600 13px/1.35 Inter, system-ui, sans-serif; text-align:center;
        background:var(--amarelo-claro, #FFF4D6); color:var(--creme-texto, #6B4A1F); border-bottom:1px solid var(--amarelo-borda, #F3D99B); box-shadow:0 4px 12px -8px rgba(27,21,48,.35); }
      .faixa-conexao[data-situacao="nenhuma"] { position:fixed; width:1px; height:1px; padding:0; margin:-1px; overflow:hidden;
        clip:rect(0 0 0 0); border:0; box-shadow:none; }
      .faixa-conexao[data-situacao="sem"] { background:var(--vermelho-claro, #FDECEC); color:var(--vermelho-escuro, #8A1C1C); border-color:var(--vermelho-borda, #F5C2C2); }
      .faixa-conexao[data-situacao="restabelecida"] { background:var(--verde-claro, #E7F6EC); color:var(--verde-escuro, #1E6B3A); border-color:var(--verde-borda, #BFE5CB); }
      .faixa-conexao[data-situacao="versao"] { background:var(--roxo-claro, #EFE9FA); color:var(--roxo, #3B2275); border-color:var(--roxo-medio, #D6CAF0); }
      .faixa-conexao__botao { height:30px; padding:0 12px; border-radius:8px; border:1px solid currentColor; background:#fff;
        color:inherit; font:inherit; cursor:pointer; }
      .faixa-conexao__botao[hidden] { display:none; }
      body.ocupado .faixa-conexao__botao { pointer-events:auto; }
      html[data-faixa] { padding-top:var(--faixa-altura, 0px); }
      html[data-faixa] .barra, html[data-faixa] .topo-moto, html[data-faixa] .barra-menu,
      html[data-faixa] .categorias, html[data-faixa] .cabecalho, html[data-faixa] .pagina-avaliar__topo { top:var(--faixa-altura, 0px); }
      html[data-faixa] .toast { top:calc(14px + var(--faixa-altura, 0px)); }
      html[data-faixa] .sobreposicao { top:var(--faixa-altura, 0px); }
      html[data-faixa][data-fomito-tela="painel"] .menu { top:var(--faixa-altura, 0px); height:calc(100vh - var(--faixa-altura, 0px)); }
      html[data-faixa][data-fomito-tela="garcom"] .comanda { top:calc(64px + var(--faixa-altura, 0px)); height:calc(100vh - 64px - var(--faixa-altura, 0px)); }
      @media (max-width: 860px) { html[data-faixa][data-fomito-tela="garcom"] .comanda { top:var(--faixa-altura, 0px); height:auto; } }`;
    document.head.appendChild(estilo);
    /* Sempre na página (vazia e fora da vista quando está tudo bem): o leitor de tela só anuncia
       mudanças de uma região "aria-live" que já existia antes (revisão) */
    const el = document.createElement("div");
    el.className = "faixa-conexao";
    el.dataset.situacao = "nenhuma";
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.innerHTML = `<span class="faixa-conexao__texto"></span><button type="button" class="faixa-conexao__botao" hidden></button>`;
    el.querySelector(".faixa-conexao__botao").addEventListener("click", () => {
      if (el.dataset.situacao === "versao") location.reload();
      else tentarAgora();
    });
    document.body.appendChild(el);
    const medir = () => document.documentElement.style.setProperty("--faixa-altura", `${el.dataset.situacao === "nenhuma" ? 0 : el.offsetHeight || 0}px`);
    if (typeof ResizeObserver !== "undefined") new ResizeObserver(medir).observe(el);
    else window.addEventListener("resize", medir);
    faixa = { el, medir };
    return faixa;
  }
  function situacaoDaFaixa() {
    if (saude.estado !== "ok") return saude.estado;
    if (Date.now() < restabelecidaAte) return "restabelecida";
    if (versaoNova) return "versao";
    return null;
  }
  function desenharFaixa() {
    if (!iniciado) return;
    const situacao = situacaoDaFaixa();
    const { el, medir } = faixa || criarFaixa();
    if (!situacao) {
      el.dataset.situacao = "nenhuma";
      el.querySelector(".faixa-conexao__texto").textContent = "";
      el.querySelector(".faixa-conexao__botao").hidden = true;
      document.documentElement.removeAttribute("data-faixa");
      medir();
      return;
    }
    /* Painel no computador (sem tela de toque): "Atualize a página" em vez de "Toque para atualizar" */
    const toque = tela !== "painel" || (() => { try { return matchMedia("(pointer: coarse)").matches; } catch { return true; } })();
    const { texto, botao } = R.textoFaixa(situacao, saude.ultimoSucesso, { toque });
    el.dataset.situacao = situacao;
    el.querySelector(".faixa-conexao__texto").textContent = texto;
    const b = el.querySelector(".faixa-conexao__botao");
    b.hidden = !botao;
    b.textContent = botao || "";
    document.documentElement.setAttribute("data-faixa", situacao);
    medir();
  }

  /* ---------- Aviso em tempo real (SSE) ----------
     O servidor avisa na hora quando algo muda (pedido novo, pronto, conta...) e manda um "oi" a cada 20 s.
     Com o aviso ligado, a busca de 3 em 3 s vira só uma reserva (a cada 20 s). A vigia recria a conexão
     quando ela fecha de vez (ex.: 502 durante a publicação) ou fica muda por mais de 45 s. */
  let fonte = null;
  let ultimoSinal = 0;
  let tentativasAviso = 0;
  let proximaRecriacao = 0;
  function ouvirServidor() {
    if (!("EventSource" in window)) return;
    try { fonte?.close(); } catch { /* já fechada */ }
    ultimoSinal = Date.now();
    const f = new EventSource("/api/eventos");
    fonte = f;
    const sinal = () => { if (fonte === f) ultimoSinal = Date.now(); };
    f.addEventListener("mudou", () => { sinal(); buscarJa(); });
    f.addEventListener("oi", sinal);
    f.onopen = () => {
      sinal();
      tentativasAviso = 0;
      if (!agenda.avisoLigado) { agenda.avisoLigado = true; buscarJa(); }
    };
    /* O navegador tenta reconectar sozinho; se fechar de vez, a vigia recria. Enquanto isso, a reserva volta a 3 s. */
    f.onerror = () => {
      if (fonte !== f || !agenda.avisoLigado) return;
      agenda.avisoLigado = false;
      if (!agenda.falhas) buscarJa(R.INTERVALO.normal);
    };
  }
  function vigiarAviso() {
    if (!fonte) return;
    const agora = Date.now();
    if (!R.avisoPrecisaRecriar({ estado: fonte.readyState, ultimoSinal, agora })) return;
    if (agora < proximaRecriacao) return;
    tentativasAviso++;
    proximaRecriacao = agora + R.recuo(tentativasAviso, { cardapio: telaDoCliente });
    agenda.avisoLigado = false;
    ouvirServidor();
  }

  /** "Tentar agora" (faixa) e a volta da rede: busca na hora e reabre o aviso em tempo real se ele fechou. */
  function tentarAgora() {
    buscarJa(0);
    if (fonte && fonte.readyState === R.SSE.fechado) { proximaRecriacao = 0; vigiarAviso(); }
  }

  /* Voltou para a tela (desbloqueou o celular, trocou de aba), a rede voltou ou a página voltou do histórico: busca na hora */
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible" || !iniciado) return;
    buscarJa(0);
    vigiarAviso();
  });
  window.addEventListener("online", () => { if (iniciado) tentarAgora(); });
  window.addEventListener("offline", () => perdeuRede());
  window.addEventListener("pageshow", (ev) => {
    if (!iniciado || !ev.persisted) return;
    buscarJa(0);
    ouvirServidor(); // a página guardada pelo navegador volta com a conexão do aviso fechada
  });

  /**
   * Faz uma ação no servidor e já atualiza o estado.
   * Enquanto espera, os botões ficam travados (evita pedido em dobro).
   * Se der erro, a mensagem aparece sozinha (veja "unhandledrejection" abaixo).
   * No erro, a tela também é atualizada: o servidor pode ter recusado porque outro aparelho já fez.
   */
  async function acao(metodo, url, corpo, opcoes = {}) {
    const trava = !opcoes.semTravar;
    if (trava) travar();
    let resposta;
    try {
      resposta = await api(metodo, url, corpo, opcoes);
    } catch (err) {
      if (!err.naoEnviado && !err.semResposta) sincronizar().catch(() => {}); // sem resposta: o envio já pediu a busca
      throw err;
    } finally {
      if (trava) destravar(); // revisão: os botões voltam assim que o servidor responde, sem esperar a busca do estado
    }
    await sincronizar().catch(() => {}); // a busca segue sem travar a tela; quem chamou recebe o estado já atualizado
    return resposta;
  }

  /* Qualquer ação que falhar mostra a mensagem do servidor */
  window.addEventListener("unhandledrejection", (ev) => {
    const msg = ev.reason?.message;
    if (!msg) return;
    ev.preventDefault();
    if (Fomito.toast) Fomito.toast(msg, "info");
    else alert(msg);
  });

  function carregarScript(src) {
    return new Promise((ok, falha) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = false;
      s.onload = ok;
      s.onerror = () => falha(new Error(`Não foi possível carregar ${src}. Verifique a internet e tente novamente.`));
      document.body.appendChild(s);
    });
  }

  /* Velocidade (07/12): antes cada arquivo só começava a baixar depois que o anterior chegava (40 idas e voltas
     ao servidor no painel, uns 9 segundos no Render). Agora todos começam a baixar juntos, já enquanto o estado
     chega (preload). Revisão (07/12): rodam um de cada vez, na ordem da lista (o laço em iniciar); como já estão
     baixados, cada um entra na hora, e se um falhar os seguintes nem rodam (não ficam sem as dependências por
     baixo da tela de erro). */
  function adiantarScripts(scripts) {
    try {
      for (const src of scripts) {
        const l = document.createElement("link");
        l.rel = "preload";
        l.as = "script";
        l.href = src;
        document.head.appendChild(l);
      }
    } catch { /* navegador sem preload: os arquivos baixam na hora de rodar, como antes */ }
  }

  /* ---------- Tela de carregamento ----------
     Aparece na hora, com a marca do restaurante (guardada da última visita),
     e some suave quando a tela está pronta. */
  const TEXTOS = { cliente: "Preparando o cardápio", painel: "Abrindo o painel", garcom: "Carregando as mesas", motoboy: "Buscando as entregas", portal: "Abrindo o Portal" };
  const textoDaTela = TEXTOS[location.pathname.split("/").filter(Boolean)[0] || "cliente"] || "Carregando";
  const marcaGuardada = () => { try { return JSON.parse(localStorage.getItem("fomito.marca")) || null; } catch { return null; } };
  const escapar = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  function desenharMarca(el, m) {
    const marca = { nome: "Fomito", corPrincipal: "#4B2B8F", corDestaque: "#FF8A00", logo: "", ...(m || {}) };
    el.style.setProperty("--cp", marca.corPrincipal);
    el.style.setProperty("--cd", marca.corDestaque);
    const inicial = escapar((marca.nome.trim()[0] || "F").toUpperCase());
    const fomito = !marca.logo && marca.nome.trim().toLowerCase() === "fomito"; // logo do Fomito (chapéu de chef, 16/12)
    el.querySelector(".carregando__simbolo").style.borderRadius = fomito ? "14px" : ""; // cantos menos redondos: não cortam as ondas da arte
    el.querySelector(".carregando__simbolo").innerHTML = marca.logo || fomito
      ? `<img src="${marca.logo ? escapar(marca.logo) : "/compartilhado/img/fomito-simbolo.png"}" alt="">`
      : `<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="18" fill="var(--cd)"/>
           <text x="31" y="45" text-anchor="middle" font-family="Nunito, system-ui, sans-serif" font-weight="900" font-size="36" fill="#fff">${inicial}</text>
           <g class="carregando__vapor" stroke="#fff" stroke-opacity=".7" stroke-width="3.2" stroke-linecap="round"><path d="M46 8.5l.8 4.4"/><path d="M53.5 11.8l-3 3.2"/><path d="M56.5 19.5l-4.3.6"/></g></svg>`;
    el.querySelector(".carregando__nome").textContent = marca.nome;
  }

  let carregando = null;
  function mostrarCarregando() {
    const estilo = document.createElement("style");
    estilo.textContent = `
      .carregando { --cp:#4B2B8F; --cd:#FF8A00; position:fixed; inset:0; z-index:1000; display:grid; place-items:center;
        background: radial-gradient(120% 80% at 50% 30%, #fff 0%, #FFF7ED 55%, color-mix(in srgb, var(--cd) 10%, #FFF7ED) 100%);
        transition: opacity .4s ease, visibility .4s ease; font-family: Inter, system-ui, sans-serif; }
      .carregando.saindo { opacity:0; visibility:hidden; }
      .carregando__caixa { display:flex; flex-direction:column; align-items:center; gap:14px; transform:translateY(-4%); }
      .carregando__marca { position:relative; width:84px; height:84px; margin-bottom:10px; }
      .carregando__anel { position:absolute; inset:-14px; border-radius:50%;
        background: conic-gradient(from 0deg, transparent 0 55%, color-mix(in srgb, var(--cp) 25%, transparent) 70%, var(--cp) 100%);
        -webkit-mask: radial-gradient(farthest-side, transparent calc(100% - 3.5px), #000 calc(100% - 3px));
                mask: radial-gradient(farthest-side, transparent calc(100% - 3.5px), #000 calc(100% - 3px));
        animation: carregando-girar 1.1s linear infinite; }
      .carregando__simbolo { width:84px; height:84px; border-radius:24px; overflow:hidden; display:grid; place-items:center;
        box-shadow: 0 14px 34px color-mix(in srgb, var(--cd) 38%, transparent), 0 2px 6px rgba(27,21,48,.08);
        animation: carregando-respirar 1.8s ease-in-out infinite; background:#fff; }
      .carregando__simbolo svg, .carregando__simbolo img { width:100%; height:100%; display:block; object-fit:cover; }
      .carregando__vapor path { animation: carregando-vapor 1.8s ease-in-out infinite; }
      .carregando__vapor path:nth-child(2) { animation-delay:.2s } .carregando__vapor path:nth-child(3) { animation-delay:.4s }
      .carregando__nome { font: 800 21px/1.1 Nunito, system-ui, sans-serif; color: var(--cp); letter-spacing:-.01em; text-align:center; max-width:80vw; }
      .carregando__texto { display:flex; align-items:center; gap:2px; font-size:13.5px; font-weight:500; color:#6B6480; }
      .carregando__texto i { width:4px; height:4px; margin-left:3px; border-radius:50%; background: var(--cd); animation: carregando-ponto 1.2s ease-in-out infinite; }
      .carregando__texto i:nth-child(2) { animation-delay:.15s } .carregando__texto i:nth-child(3) { animation-delay:.3s }
      .carregando__rodape { position:absolute; bottom:28px; font-size:11.5px; color:#A39DB3; letter-spacing:.02em; }
      @keyframes carregando-girar { to { transform: rotate(360deg); } }
      @keyframes carregando-respirar { 0%,100% { transform: scale(1); } 50% { transform: scale(1.045); } }
      @keyframes carregando-vapor { 0%,100% { opacity:.25; transform:translateY(1px); } 50% { opacity:1; transform:translateY(-1.5px); } }
      @keyframes carregando-ponto { 0%,80%,100% { opacity:.25; transform:translateY(0); } 40% { opacity:1; transform:translateY(-3px); } }
      @media (prefers-reduced-motion: reduce) { .carregando *, .carregando { animation:none !important; transition:none !important; } }`;
    document.head.appendChild(estilo);
    carregando = document.createElement("div");
    carregando.className = "carregando";
    carregando.setAttribute("role", "status");
    carregando.setAttribute("aria-live", "polite");
    carregando.innerHTML = `
      <div class="carregando__caixa">
        <div class="carregando__marca"><span class="carregando__anel"></span><div class="carregando__simbolo"></div></div>
        <div class="carregando__nome"></div>
        <div class="carregando__texto">${textoDaTela}<i></i><i></i><i></i></div>
      </div>
      <span class="carregando__rodape">Pedidos com Fomito</span>`;
    desenharMarca(carregando, marcaGuardada());
    document.body.appendChild(carregando);
  }

  function esconderCarregando() {
    if (!carregando) return;
    const el = carregando;
    carregando = null;
    el.classList.add("saindo");
    setTimeout(() => el.remove(), 450);
  }

  /* Guarda a marca para a próxima visita já abrir com ela */
  function guardarMarca() {
    const m = Fomito.estado.config?.marca;
    if (!m) return;
    const resumo = { nome: m.nome, corPrincipal: m.corPrincipal, corDestaque: m.corDestaque, logo: m.logo || "" };
    try { localStorage.setItem("fomito.marca", JSON.stringify(resumo)); } catch { /* sem armazenamento */ }
    if (carregando) desenharMarca(carregando, resumo);
  }

  function telaDeErro(mensagem) {
    esconderCarregando();
    document.body.insertAdjacentHTML("beforeend", `
      <div style="position:fixed;inset:0;z-index:999;display:grid;place-items:center;background:#FFF7ED;padding:24px;font-family:system-ui,sans-serif">
        <div style="max-width:360px;text-align:center;display:flex;flex-direction:column;gap:12px;color:#1B1530">
          <strong style="font-size:18px">Não foi possível abrir agora</strong>
          <span style="color:#5b5470">${mensagem}</span>
          <button onclick="location.reload()" style="height:46px;border:0;border-radius:12px;background:#4B2B8F;color:#fff;font-weight:700;font-size:15px;cursor:pointer">Tentar novamente</button>
        </div>
      </div>`);
    window.addEventListener("online", () => location.reload(), { once: true }); // a rede voltou: abre sozinha
  }

  /* Texto da tela de carregamento (ex.: "Sem conexão com o servidor. Tentando novamente…") */
  function textoCarregando(texto) {
    const t = carregando?.querySelector(".carregando__texto");
    if (t?.firstChild) t.firstChild.nodeValue = texto;
  }

  /* Abertura: sem resposta, tenta de novo sozinha (2, 4, 8 e 15 s) antes de mostrar a tela de erro */
  async function abrirComTentativas() {
    for (let tentativa = 1; ; tentativa++) {
      try {
        return await sincronizar();
      } catch (err) {
        if (!err.semResposta || tentativa >= 5) throw err; // o servidor respondeu com erro: insistir não adianta
        textoCarregando(R.MENSAGENS.abrindo);
        await new Promise((ok) => setTimeout(ok, R.recuo(tentativa, { cardapio: telaDoCliente })));
      }
    }
  }

  /**
   * Abre a tela: baixa o estado, carrega os scripts em ordem e liga a atualização.
   * Uso no HTML: Fomito.iniciar(["../compartilhado/js/icones.js", ..., "cliente.js"])
   */
  async function iniciar(scripts) {
    mostrarCarregando();
    adiantarScripts(scripts);
    try {
      await abrirComTentativas();
      guardarMarca();
      for (const src of scripts) await carregarScript(src); // um de cada vez: se um falhar, os seguintes não rodam (revisão 07/12)
    } catch (err) {
      return telaDeErro(err.message);
    }
    Fomito.aplicarIcones?.();
    esconderCarregando();
    iniciado = true;
    if (!faixa) criarFaixa(); // vazia: a região "aria-live" existe antes do primeiro aviso
    ouvirServidor();
    agenda.iniciar(); // próxima busca: 3 s (20 s com o aviso ligado); nas falhas, recuo de 2, 4, 8 e 15 s
    setInterval(vigiarAviso, 5000);
    desenharFaixa();
  }

  Fomito.api = api;
  Fomito.semTags = semTags; // o que vem de fora do estado (ex.: "Pagamentos do dia") passa pela mesma limpeza
  Fomito.acao = acao;
  Fomito.sincronizar = sincronizar;
  /* Conexão: estado ("ok", "instavel", "sem"), hora da última atualização e "Tentar agora".
     Mudanças chegam também pelo evento "fomito:conexao" e pelo atributo data-conexao do <html>. */
  Fomito.conexao = {
    get estado() { return saude.estado; },
    get ultimaAtualizacao() { return saude.ultimoSucesso; },
    tentarAgora,
  };
  Fomito.iniciar = iniciar;
  Fomito.dispositivo = dispositivo;

  /* ---------- Chave de envio (Lote 3C) ----------
     Pedido, rodada da mesa e recebimento do convênio levam uma chave. Enquanto o conteúdo não muda, a tela guarda a
     MESMA chave: depois de "sem resposta", tocar de novo reenvia a mesma e o servidor devolve o que já gravou, sem
     registrar em dobro. A chave é descartada depois do sucesso e quando o servidor RESPONDEU que não gravou
     (4xx com a mensagem dele); qualquer outra falha mantém a chave. Mesmo modelo da venda da Frente de caixa. */
  /* Letras, números e traço, 8 a 80 (o servidor confere): crypto.randomUUID só existe em https/localhost */
  function novaChave() {
    if (crypto.randomUUID) { try { return crypto.randomUUID(); } catch { /* endereço sem https */ } }
    const b = crypto.getRandomValues(new Uint8Array(16));
    return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  }
  /* A chave morre com o formulário: depois do sucesso, num 4xx do servidor ou quando a janela fecha
     (Fomito.esquecerChave). Segunda revisão: com o formulário aberto ela NÃO vence (antes vencia em 3 minutos e um
     reenvio depois disso duplicava). Passados 10 minutos, quem recusa é o servidor ("Já foi registrado há mais de 10
     minutos…"), e a tela descarta a chave. Fica também no sessionStorage: um recarregar da página logo depois de "sem
     resposta" ainda reenvia a mesma; ao abrir a página, as guardadas há mais de 10 minutos não voltam. */
  const RECENTE_CHAVE = 10 * 60 * 1000;
  const GUARDA_CHAVES = "fomito.chavesDeEnvio";
  const chavesDeEnvio = new Map(); // nome do envio → { conteudo, chave, em (última tentativa) }
  const emUso = new Set(); // nomes com um envio no ar: esquecerChave não apaga a chave deles
  try {
    for (const [nome, g] of Object.entries(JSON.parse(sessionStorage.getItem(GUARDA_CHAVES) || "{}"))) {
      if (g?.chave && Date.now() - (g.em || 0) < RECENTE_CHAVE) chavesDeEnvio.set(nome, g);
    }
  } catch { /* sem armazenamento: fica só na memória */ }
  const salvarChaves = () => {
    try { sessionStorage.setItem(GUARDA_CHAVES, JSON.stringify(Object.fromEntries(chavesDeEnvio))); } catch { /* sem armazenamento */ }
  };
  /** A chave deste envio: a mesma enquanto o conteúdo for o mesmo (e o formulário não fechou). */
  function chaveDeEnvio(nome, conteudo) {
    const texto = JSON.stringify(conteudo ?? null);
    const guardada = chavesDeEnvio.get(nome);
    if (guardada && guardada.conteudo === texto) { guardada.em = Date.now(); salvarChaves(); return guardada.chave; }
    const chave = novaChave();
    chavesDeEnvio.set(nome, { conteudo: texto, chave, em: Date.now() });
    salvarChaves();
    return chave;
  }
  const apagarChave = (nome) => { if (chavesDeEnvio.delete(nome)) salvarChaves(); };
  /**
   * Descarta a chave guardada (o formulário fechou, o carrinho foi limpo, trocou de mesa). Segunda revisão: uma chave
   * com envio no ar NÃO é apagada; ela sai sozinha no sucesso ou no 4xx (ou fica, se a resposta se perder).
   */
  function esquecerChave(nome) {
    if (emUso.has(nome)) return;
    apagarChave(nome);
  }
  /** Há um envio com esta chave no ar? (as janelas não fecham enquanto isso) */
  const enviandoChave = (nome) => emUso.has(nome);
  /**
   * Envia com a chave. nome: o tipo do envio (ex.: "pedido", "rodada-4"); enviar(corpoComChave, opcoes) faz a chamada
   * (Fomito.acao ou Fomito.api) e recebe { comChave: true } para a mensagem de "sem resposta" certa.
   * comparar: o conteúdo que decide se é o MESMO envio (padrão: o corpo). Campos que a tela pode mudar sem mudar o
   * envio (nome e celular da mesa já aberta, palavra-chave, caixa e valor recebido do "Já foi pago") ficam de fora.
   */
  async function comChave(nome, corpo, enviar, { comparar = corpo } = {}) {
    const chave = chaveDeEnvio(nome, comparar);
    emUso.add(nome);
    try {
      const resposta = await enviar({ ...corpo, chave }, { comChave: true });
      apagarChave(nome);
      return resposta;
    } catch (err) {
      if (err.status >= 400 && err.status < 500 && err.respondeu) apagarChave(nome); // o servidor disse que não gravou (ou o envio é antigo)
      throw err; // sem resposta: a mesma chave fica para o próximo toque
    } finally {
      emUso.delete(nome);
    }
  }
  /**
   * Aviso de reenvio: o servidor devolveu o que JÁ estava gravado (pedido, rodada da mesa ou recebimento do convênio).
   * Devolve o texto para mostrar no lugar de "enviado"/"lançado", ou null se o envio era novo.
   */
  function textoRepetido(r) {
    if (!r || !(r.repetido || r.repetida)) return null;
    const quando = (ms) => (ms ? ` às ${R.hora(ms)}` : "");
    const qual = r.repetida
      ? `${r.repetidaPedido ? `${r.repetidaPedido}º pedido da ` : ""}mesa ${String(r.mesa).padStart(2, "0")}${quando(r.repetidaEm)}`
      : r.num ? `#${r.num}${quando(r.criadoEm)}` : `recebimento #${r.id}${quando(r.em)}`;
    /* "Já foi pago": em qual caixa o pagamento ficou (sugestão da segunda revisão) */
    const caixa = r.pagoNoCaixa ? `; pagamento registrado no caixa ${r.pagoNoCaixa}` : "";
    return `Já estava registrado (${qual}${caixa}). Confira antes de lançar de novo.`;
  }
  Fomito.novaChave = novaChave;
  Fomito.comChave = comChave;
  Fomito.esquecerChave = esquecerChave;
  Fomito.enviandoChave = enviandoChave;
  Fomito.textoRepetido = textoRepetido;

  /* Foto escolhida no celular ou no computador: diminui antes de enviar (máx. 1400px, JPG) */
  Fomito.lerImagem = (arquivo, max = 1400) => new Promise((ok, falha) => {
    const leitor = new FileReader();
    leitor.onerror = () => falha(new Error("Não foi possível ler a imagem. Tente novamente."));
    leitor.onload = () => {
      const img = new Image();
      img.onerror = () => falha(new Error("O arquivo selecionado não é uma imagem. Escolha um arquivo de imagem."));
      img.onload = () => {
        const escala = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * escala);
        c.height = Math.round(img.height * escala);
        const ctx = c.getContext("2d");
        const png = arquivo.type === "image/png";
        if (!png) { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height); }
        ctx.drawImage(img, 0, 0, c.width, c.height);
        ok(c.toDataURL(png ? "image/png" : "image/jpeg", 0.85));
      };
      img.src = leitor.result;
    };
    leitor.readAsDataURL(arquivo);
  });
})();
