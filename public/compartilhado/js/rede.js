/* ==========================================================================
   FOMITO · REDE (regras puras da conexão)
   --------------------------------------------------------------------------
   Lote 3A. Tudo aqui é lógica sem tela e sem rede, para ser testado no Node
   (test/lote3-rede.test.js). Quem usa é o api.js:
     • prazos das chamadas (GET 10 s, envio 20 s, envio grande 90 s);
     • recuo nas falhas (2, 4, 8 e 15 s; 30 s no cardápio), com variação;
     • saúde da conexão: "ok", "instavel" ou "sem";
     • uma busca por vez (fila) e número de sequência (resposta antiga não vale);
     • agenda da próxima busca;
     • vigia do aviso em tempo real (SSE);
     • rotas críticas (busca rápida antes de enviar quando a saúde é "sem");
     • textos da faixa e das mensagens.
   No navegador fica em Fomito.rede; no Node, em module.exports.
   ========================================================================== */

(function (raiz) {
  /* ---------- Prazos ---------- */
  const PRAZOS = { leitura: 10000, envio: 20000, grande: 90000, rapida: 5000 };
  const TAMANHO_GRANDE = 200 * 1024; // corpo acima disso (fotos, cardápio inteiro) ganha o prazo grande
  /* Envios que costumam levar fotos ou o cardápio inteiro */
  const ROTAS_GRANDES = [/^\/cardapio$/, /^\/config$/, /\/anexos$/, /^\/estoque\/compras\/nota$/];

  /** Prazo (ms) de uma chamada. tamanho: quantos caracteres tem o corpo em JSON. */
  function prazoDe(metodo, url, tamanho = 0) {
    if (metodo === "GET") return PRAZOS.leitura;
    const caminho = String(url || "").split("?")[0];
    if (tamanho > TAMANHO_GRANDE || ROTAS_GRANDES.some((r) => r.test(caminho))) return PRAZOS.grande;
    return PRAZOS.envio;
  }

  /* ---------- Recuo nas falhas ---------- */
  const RECUO = [2000, 4000, 8000, 15000];
  const RECUO_CARDAPIO = [2000, 4000, 8000, 15000, 30000];
  const VARIACAO = 0.2; // ±20 %: muitos aparelhos não voltam todos no mesmo segundo

  /** Espera (ms) antes da próxima tentativa depois de "falhas" falhas seguidas (1, 2, 3...). */
  function recuo(falhas, { cardapio = false, sorteio = Math.random } = {}) {
    const lista = cardapio ? RECUO_CARDAPIO : RECUO;
    const base = lista[Math.min(Math.max(1, falhas), lista.length) - 1];
    return Math.round(base * (1 - VARIACAO + 2 * VARIACAO * sorteio()));
  }

  /* Intervalo normal: com o aviso em tempo real ligado, a busca é só uma reserva */
  const INTERVALO = { normal: 3000, comAviso: 20000 };

  /** Espera até a próxima busca: normal quando a última deu certo, recuo quando falhou. */
  function esperaAteProxima({ falhas = 0, avisoLigado = false, cardapio = false, sorteio = Math.random } = {}) {
    if (falhas > 0) return recuo(falhas, { cardapio, sorteio });
    return avisoLigado ? INTERVALO.comAviso : INTERVALO.normal;
  }

  /* ---------- Saúde da conexão ---------- */
  const LIMITES = { instavel: 2, sem: 3 }; // falhas seguidas: uma falha só (troca de Wi-Fi para 4G) não assusta ninguém

  /**
   * Saúde da conexão a partir das buscas.
   * sucesso() / falha() / foraDoAr() devolvem { antes, depois, mudou }.
   */
  function criarSaude({ limites = LIMITES, agora = Date.now } = {}) {
    let estado = "ok";
    let falhas = 0;
    let ultimoSucesso = agora();
    const trocar = (novo) => {
      const antes = estado;
      estado = novo;
      return { antes, depois: novo, mudou: antes !== novo };
    };
    return {
      get estado() { return estado; },
      get falhas() { return falhas; },
      get ultimoSucesso() { return ultimoSucesso; },
      sucesso(quando = agora()) {
        falhas = 0;
        ultimoSucesso = quando;
        return trocar("ok");
      },
      /** Uma busca falhou. semInternet: o aparelho diz que está sem rede (navigator.onLine === false). */
      falha({ semInternet = false } = {}) {
        falhas++;
        if (semInternet || falhas >= limites.sem) return trocar("sem");
        if (falhas >= limites.instavel) return trocar("instavel");
        return trocar(estado); // primeira falha: fica como está
      },
      /** O aparelho avisou que perdeu a rede (evento "offline"). */
      foraDoAr() {
        falhas = Math.max(falhas, limites.sem);
        return trocar("sem");
      },
    };
  }

  /* ---------- Uma busca por vez ---------- */
  /**
   * Fila de uma tarefa por vez. Pedido feito com uma tarefa em andamento não roda junto:
   * vira UMA próxima rodada (vários pedidos seguidos se juntam), que começa quando a atual termina.
   * Atenção: a tarefa não pode esperar (await) um pedido da própria fila, senão uma espera a outra
   * para sempre. Quem precisa repetir dentro da tarefa repete ali mesmo (ver buscarEstado no api.js).
   */
  function criarFila() {
    let atual = null;
    let proxima = null;
    let tarefaProxima = null;
    function comecar(tarefa) {
      const p = Promise.resolve().then(tarefa);
      atual = p;
      const fim = () => { if (atual === p) atual = null; };
      p.then(fim, fim);
      return p;
    }
    function pedir(tarefa) {
      if (!atual) return comecar(tarefa);
      tarefaProxima = tarefa; // vale a mais recente
      if (!proxima) {
        proxima = atual.then(() => {}, () => {}).then(() => {
          proxima = null;
          const t = tarefaProxima;
          tarefaProxima = null;
          return comecar(t);
        });
      }
      return proxima;
    }
    return { pedir, get ocupada() { return !!atual; } };
  }

  /* ---------- Número de sequência ---------- */
  /** Cada busca ganha um número; a resposta de uma busca mais antiga que a última aplicada não vale. */
  function criarSequencia() {
    let ultimo = 0;
    let aplicado = 0;
    return {
      proximo() { return ++ultimo; },
      /** true: pode aplicar (e passa a ser a última aplicada); false: resposta antiga, descartar. */
      aceitar(n) {
        if (n <= aplicado) return false;
        aplicado = n;
        return true;
      },
      get aplicado() { return aplicado; },
    };
  }

  /* ---------- Agenda da próxima busca ---------- */
  /**
   * Agenda a busca periódica. Quem busca informa o resultado com sucesso() ou falha(); a agenda
   * marca a próxima busca (normal ou com recuo). agora(): busca já (voltou para a tela, "Tentar agora"...).
   * relogio: { definir, cancelar } (setTimeout/clearTimeout; nos testes, os de mentira).
   */
  function criarAgenda({ executar, cardapio = false, sorteio = Math.random, relogio } = {}) {
    const definir = relogio?.definir || ((f, ms) => setTimeout(f, ms));
    const cancelar = relogio?.cancelar || ((t) => clearTimeout(t));
    let marcado = null;
    let urgente = false; // a busca marcada foi pedida por agora() ("mudou", volta para a tela, "Tentar agora")
    let falhas = 0;
    let avisoLigado = false;
    let parada = true; // só agenda depois de iniciar() (a abertura da tela busca por conta própria)
    function marcar(ms, comUrgencia = false) {
      if (parada) return;
      cancelar(marcado);
      urgente = comUrgencia;
      marcado = definir(rodar, ms);
    }
    /* Resultado de uma busca: marca a próxima, mas NÃO troca uma busca urgente ainda pendente (revisão:
       o "mudou" chegava enquanto outra busca terminava e a busca pedida virava a reserva de 20 s) */
    const seguirAgenda = () => { if (!(urgente && marcado)) marcar(esperaAteProxima({ falhas, avisoLigado, cardapio, sorteio })); };
    function rodar() {
      marcado = null;
      urgente = false;
      Promise.resolve().then(executar).catch(() => {}).then(() => {
        if (!marcado) marcar(esperaAteProxima({ falhas, avisoLigado, cardapio, sorteio })); // ninguém informou: segue a agenda
      });
    }
    return {
      sucesso() { falhas = 0; seguirAgenda(); },
      falha() { falhas++; seguirAgenda(); },
      agora(ms = 40) { marcar(ms, true); },
      iniciar() { parada = false; marcar(esperaAteProxima({ falhas, avisoLigado, cardapio, sorteio })); },
      parar() { parada = true; cancelar(marcado); marcado = null; urgente = false; },
      get urgente() { return urgente && !!marcado; },
      set avisoLigado(v) { avisoLigado = !!v; },
      get avisoLigado() { return avisoLigado; },
      get falhas() { return falhas; },
    };
  }

  /* ---------- Vigia do aviso em tempo real (SSE) ---------- */
  const SSE = { fechado: 2, silencioMax: 45000 }; // o servidor manda "oi" a cada 20 s

  /** true: recriar a conexão do aviso (fechou de vez ou ficou muda por mais de 45 s). */
  function avisoPrecisaRecriar({ estado, ultimoSinal, agora, silencioMax = SSE.silencioMax }) {
    if (estado === SSE.fechado) return true;
    return agora - ultimoSinal > silencioMax;
  }

  /* ---------- Rotas críticas ----------
     Com a saúde "sem", estes envios fazem antes uma busca rápida (5 s): se o servidor não responde,
     nada é enviado. São os que mexem em dinheiro, no caixa ou no andamento do pedido. */
  const ROTAS_CRITICAS = [
    /^\/pedidos$/,                                              // pedido novo (cardápio e painel)
    /^\/pedidos\/[^/]+\/(pagar|entregar|avancar|cancelar|ajuste|editar|mesclar)$/, // pagar, entregar, avançar, cancelar, ajuste, edição e mesclar
    /^\/pedidos\/sair$/,                                        // saída para entrega
    /^\/comandas\/lancar$/,                                     // rodada da mesa
    /^\/comandas\/[^/]+\/(fechar|receber-parte)$/,              // fechar conta (inteira ou a parte de uma pessoa)
    /^\/comandas\/[^/]+\/cancelar$/,
    /^\/comandas\/[^/]+\/rodadas\/[^/]+\/cancelar$/,
    /^\/comandas\/[^/]+\/rodadas\/[^/]+\/itens\/[^/]+\/tirar$/, // tirar item da rodada
    /^\/caixa\/(abrir|fechar|juntar|redividir|venda-rapida|venda-rapida\/desfazer|corrigir)$/,
    /^\/convenios\/[^/]+\/(receber|estornar)$/,                 // convênio
    /^\/financeiro\/movimentos$/,                               // movimentos do caixa
    /^\/financeiro\/movimentos\/[^/]+(\/cancelar)?$/,           // editar (PUT) e cancelar movimento
    /^\/financeiro\/sessoes\/[^/]+\/ajustar$/,                  // ajuste do caixa
    /^\/financeiro\/repasses$/,
    /^\/frente\/(vender|desfazer|acrescentar)$/,                // Frente de caixa
  ];

  /** true: envio crítico (ver acima). */
  function rotaCritica(metodo, url) {
    if (!metodo || metodo === "GET") return false;
    const caminho = String(url || "").split("?")[0];
    return ROTAS_CRITICAS.some((r) => r.test(caminho));
  }

  /* ---------- Textos ---------- */
  const MENSAGENS = {
    semInternet: "Sem conexão com a internet. Nada foi enviado. Confira a rede e tente novamente.",
    semServidor: "Sem conexão com o servidor. Nada foi enviado. Confira a rede e tente novamente.",
    semResposta: "Sem resposta do servidor. A operação pode ter sido registrada. Confira a tela antes de repetir.",
    /* Lote 3C: envio com chave (pedido, rodada da mesa, recebimento do convênio): repetir é seguro */
    semRespostaComChave: "Sem resposta do servidor. A operação pode ter sido registrada. Toque novamente para confirmar: ela não será registrada duas vezes.",
    leituraFalhou: "Sem conexão com o servidor. Verifique a internet e tente novamente.",
    abrindo: "Sem conexão com o servidor. Tentando novamente…",
    novaVersao: "Nova versão do sistema. Toque para atualizar.",
    novaVersaoComputador: "Nova versão do sistema. Atualize a página.", // painel no computador (sem toque)
  };

  /** Hora "19:40" de um instante (ms). */
  const hora = (ms) => new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

  /**
   * O que a faixa do topo mostra. situacao: "instavel", "sem" ou "restabelecida".
   * Devolve { texto, botao } (botao: rótulo do botão, ou null). toque: false no computador sem tela de toque.
   */
  function textoFaixa(situacao, ultimaAtualizacao, { toque = true } = {}) {
    const h = hora(ultimaAtualizacao);
    if (situacao === "instavel") return { texto: `Conexão instável. Tentando novamente… Última atualização às ${h}.`, botao: null };
    if (situacao === "sem") return { texto: `Sem conexão. As informações podem estar desatualizadas desde ${h}.`, botao: "Tentar agora" };
    if (situacao === "restabelecida") return { texto: `Conexão restabelecida. Informações atualizadas às ${h}.`, botao: null };
    if (situacao === "versao") return { texto: toque ? MENSAGENS.novaVersao : MENSAGENS.novaVersaoComputador, botao: "Atualizar" };
    return { texto: "", botao: null };
  }

  const rede = {
    PRAZOS, RECUO, RECUO_CARDAPIO, INTERVALO, LIMITES, SSE, MENSAGENS, ROTAS_CRITICAS,
    prazoDe, recuo, esperaAteProxima, criarSaude, criarFila, criarSequencia, criarAgenda,
    avisoPrecisaRecriar, rotaCritica, textoFaixa, hora,
  };

  if (typeof module !== "undefined" && module.exports) module.exports = rede;
  else { raiz.Fomito = raiz.Fomito || {}; raiz.Fomito.rede = rede; }
})(typeof window !== "undefined" ? window : globalThis);
