/* ==========================================================================
   FOMITO · COMANDAS DAS MESAS
   --------------------------------------------------------------------------
   Uma comanda é a "conta aberta" de uma mesa. Ela é a mesma para todos:
     • o cliente, que pediu pelo QR Code da mesa;
     • o garçom, que lança itens e fecha a conta;
     • o painel, que vê as rodadas chegando na cozinha.

   Cada vez que alguém pede, entra uma RODADA na comanda:
     recebido → preparo → pronto → servido
     (painel: aceita e marca pronto · garçom: é avisado e marca servido)

   Quando o garçom fecha a conta, a comanda sai das abertas e vira um
   pedido antigo no histórico (lista "fechadas").

   As comandas ficam no banco (tabela "comandas"). As telas leem de
   Fomito.estado.comandas, que o servidor atualiza a cada 3 segundos.
   ========================================================================== */

window.Fomito = window.Fomito || {};

(() => {
  /* ---------- Contas (cada item guarda o preço da hora do pedido) ---------- */
  /* Item da comanda sem valores (perfil Cozinha, 07/12: semValores, sem o preço): 0, sem somar pelo cardápio de agora */
  const precoItem = (item) => {
    if (item.preco != null) return item.preco * item.qtd;
    if (item.semValores) return 0;
    const p = Fomito.produto(item.id);
    return (Fomito.precoBase(p, item.tam) + Fomito.somaAdicionais(p, item.extras)) * item.qtd;
  };
  const totalRodada = (r) => r.itens.reduce((s, i) => s + (i.preco == null && r.semValores ? 0 : precoItem(i)), 0);
  /** Total dos itens (sem a taxa de serviço). Comanda sem valores (perfil Cozinha): null */
  const total = (c) => (c.semValores ? null : c.rodadas.reduce((s, r) => s + totalRodada(r), 0));
  const qtdItens = (c) => c.rodadas.reduce((s, r) => s + r.itens.reduce((t, i) => t + i.qtd, 0), 0);
  /* ---------- Serviço da mesa (Etapa 5 · lotes 6 e 9) ----------
     Com o serviço ligado na loja, a conta aberta vem com servicoConta = { bp, valor, aplicado } (o servidor calcula).
     totalComServico é o que se cobra (e o "esperado" que vai no fechamento). */
  const servico = (c) => c?.servicoConta || null;
  const totalComServico = (c) => (c?.semValores ? null : Math.round((total(c) + (servico(c)?.valor || 0)) * 100) / 100);
  const textoServico = (s) => `Serviço (${(Number(s?.bp || 0) / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%)`;
  /** Incluir (true) ou retirar (false) o serviço da conta aberta; sem motivo, o servidor registra quem fez */
  const servicoNaConta = (mesa, aplicar) => Fomito.acao("POST", `/comandas/${Number(mesa)}/servico`, { aplicar: !!aplicar });

  /* ---------- Consultas ---------- */
  const abertas = () => [...(Fomito.estado.comandas?.abertas || [])].sort((a, b) => a.mesa - b.mesa);
  const fechadas = () => [...(Fomito.estado.comandas?.fechadas || [])].sort((a, b) => b.fechadaEm - a.fechadaEm);
  const daMesa = (mesa) => abertas().find((c) => c.mesa === Number(mesa)) || null;

  /* ---------- Ações (todas passam pelo servidor) ---------- */
  /**
   * Lança uma rodada. Se a mesa não tem comanda aberta, abre uma.
   * O cliente manda o código do QR da mesa; o garçom e o painel mandam o número.
   */
  /* Lote 3C: com chave de envio (a mesma chave no reenvio depois de "sem resposta": sem rodada em dobro na cozinha).
     Ficam fora do conteúdo comparado a palavra-chave e, na revisão, o nome e o celular: a 1ª tentativa abre a comanda
     com eles e o reenvio vai sem (a mesa já tem nome), e precisa ser o MESMO envio. */
  const nomeDaRodada = (mesa) => `rodada-${Number(mesa) || Fomito.codigoMesa}`;
  /* subtotalVisto (promoção, 07/12): o subtotal que a tela do cliente mostrou; fora do conteúdo comparado, como o nome */
  const lancar = (mesa, itens, { nome = "", telefone = "", palavra = "", subtotalVisto = null } = {}) => {
    const corpo = {
      mesa: Number(mesa), codigo: Fomito.codigoMesa,
      itens: itens.map(({ id, qtd, extras = [], obs = "", sem = [], escolha = null, tam = null }) => ({ id, qtd, extras, obs, sem, ...(escolha ? { escolha } : {}), ...(tam ? { tam } : {}) })),
    };
    return Fomito.comChave(nomeDaRodada(mesa), corpo, (c, op) => Fomito.acao("POST", "/comandas/lancar", { ...c, nome, telefone, palavra, ...(subtotalVisto != null ? { subtotalVisto } : {}) }, op));
  };
  /** Fechou a janela de lançar ou trocou de mesa: a chave guardada da rodada vai junto */
  const esquecerRodada = (mesa) => Fomito.esquecerChave(nomeDaRodada(mesa));

  /** Muda o status de uma rodada (índice) da mesa */
  const statusRodada = (mesa, indice, status) => Fomito.acao("POST", `/comandas/${mesa}/rodadas/${indice}`, { status });

  const pedirConta = (mesa, sim = true) => Fomito.acao("POST", "/comandas/conta", { mesa: Number(mesa), codigo: Fomito.codigoMesa, sim });

  /**
   * Fecha a conta: a comanda vira um pedido antigo e cada pagamento
   * entra no caixa com o valor recebido e o troco.
   * pagamentos: [{ forma, valor, recebido? }]
   * esperado (Etapa 3): o total que a tela mostrava; se a conta mudou nesse meio tempo, o servidor recusa (409) para conferir.
   */
  /* Lote 3C: vai junto qual comanda a tela estava vendo (abertaEm): se a mesa foi fechada e reaberta, o servidor recusa (409).
     Revisão: o abertaEm vem de quem chama, capturado quando a janela de fechar ABRIU. Lido aqui, na hora do envio, um
     reenvio depois de a mesa reabrir mandaria o da comanda nova e fecharia a conta errada. */
  const fechar = (mesa, { pagamentos, pessoas = 1, ajuste = null, esperado, abertaEm }) => Fomito.acao("POST", `/comandas/${mesa}/fechar`, { pagamentos, pessoas, ajuste, esperado, abertaEm });
  /* Mesa: uma parte paga agora e o resto depois (Miguel, 18/12). A mesa continua aberta; a parte fica em c.parteAntes */
  const pagarParte = (mesa, { pagamentos, esperado, abertaEm }) => Fomito.acao("POST", `/comandas/${mesa}/pagar-parte`, { pagamentos, esperado, abertaEm });
  /** Quanto a mesa já pagou antes (0 se nada) */
  const jaPagoAntes = (c) => Math.round((c?.parteAntes?.pagamentos || []).reduce((s, p) => s + Number(p.valor), 0) * 100) / 100;

  /**
   * Conta separada por pessoa (11/12): recebe só os itens marcados (itens: [{ rodada, item, qtd, id }]). Esses itens saem
   * da conta da mesa e viram uma comanda própria, já paga; a mesa continua aberta com o resto. Marcar tudo o que falta
   * fecha a mesa. Com a chave de envio: se a resposta se perder, o reenvio devolve a parte já paga, sem cobrar de novo.
   * Resposta: { parte (a comanda paga), tudo (a mesa ficou livre), comanda (a mesa aberta, com o que falta) }
   */
  const receberParte = (mesa, { itens, pessoa = "", pagamentos, ajuste = null, esperado, abertaEm }) =>
    Fomito.comChave(`parte-${Number(mesa)}`, { itens, pessoa, pagamentos, ajuste, esperado, abertaEm },
      (c, op) => Fomito.acao("POST", `/comandas/${Number(mesa)}/receber-parte`, c, op), { comparar: { mesa: Number(mesa), itens, abertaEm } });
  /** Dividir um item entre pessoas (11/12): uma unidade vira N partes ("1/2 de Porção"), cada pessoa marca a sua */
  const dividirItem = (mesa, rodada, item, { partes, id, abertaEm }) =>
    Fomito.acao("POST", `/comandas/${Number(mesa)}/rodadas/${Number(rodada)}/itens/${Number(item)}/dividir`, { partes, id, abertaEm });
  /** O serviço de uma parte da conta (mesma conta do servidor: o percentual da mesa sobre o consumo desta parte) */
  const servicoDaParte = (c, consumo) => {
    const sv = servico(c);
    return sv?.aplicado ? Math.round((Math.round(consumo * 100) * Number(sv.bp || 0)) / 10000) / 100 : 0;
  };

  /**
   * Cancelar um pedido da mesa (rodada) ou a comanda inteira, com motivo (atendente e administrador).
   * Pergunta o motivo (rápidos ou escrito) e manda para o servidor. Devolve a resposta ou null se desistiu.
   *   alvo: { mesa, rodada } → só aquele pedido · { mesa } → a comanda toda
   */
  const MOTIVOS_CANCELAR = ["Lançado por engano", "Pedido repetido", "Cliente desistiu", "Item em falta na cozinha", "Mesa incorreta"];
  async function cancelar({ mesa, rodada = null }) {
    const c = daMesa(mesa);
    if (!c) return null;
    const inteira = rodada == null || c.rodadas.length === 1;
    const r = rodada != null ? c.rodadas[rodada] : null;
    const valor = c.semValores ? 0 : r ? totalRodada(r) : total(c); // sem valores (perfil Cozinha, 07/12): sem a linha do valor
    const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    const itens = (r ? [r] : c.rodadas).flatMap((x) => x.itens).map((it) => `${it.qtd}× ${esc(it.nome || Fomito.produto(it.id)?.nome || "Item")}`);
    const resp = await Fomito.dialogo({
      titulo: r ? `Cancelar o ${rotuloPedido(c, rodada)} da ${mesaTexto(mesa)}?` : `Cancelar a comanda da ${mesaTexto(mesa)}?`,
      topo: `
        <div class="cancelar-mesa">
          <div class="cancelar-mesa__itens">${itens.slice(0, 6).join("<br>")}${itens.length > 6 ? `<br><span class="fraco">+ ${itens.length - 6} itens</span>` : ""}</div>
          ${c.semValores ? "" : `<div class="entre"><span>Valor retirado da conta</span><strong class="num">− ${Fomito.moeda(valor)}</strong></div>`}
        </div>
        <p class="suave dialogo__texto">${inteira ? "A mesa fica <b>livre</b>, sem conta e sem venda no caixa." : "Os outros pedidos da mesa continuam na conta."} Ficam registrados quem cancelou, o horário e o motivo.</p>
        <div class="motivos-rapidos">${MOTIVOS_CANCELAR.map((m) => `<button type="button" class="motivo-rapido" data-motivo-mesa="${m}">${m}</button>`).join("")}</div>`,
      campos: [{ id: "motivo", rotulo: "Motivo", tipo: "textarea", obrigatorio: true, max: 200, placeholder: "Ex.: o garçom lançou na mesa errada" }],
      confirmar: r && !inteira ? "Cancelar pedido" : "Cancelar comanda", cancelar: "Cancelar", perigo: true,
      aoDigitar: (v, camada) => camada.querySelectorAll("[data-motivo-mesa]").forEach((b) => b.classList.toggle("ativo", b.dataset.motivoMesa === v.motivo)),
    }, (camada) => {
      camada.addEventListener("click", (e) => {
        const b = e.target.closest("[data-motivo-mesa]");
        if (!b) return;
        const campo = camada.querySelector('[data-campo-dialogo="motivo"]');
        campo.value = b.dataset.motivoMesa;
        campo.dispatchEvent(new Event("input", { bubbles: true }));
      });
    });
    if (!resp) return null;
    const url = r && !inteira ? `/comandas/${mesa}/rodadas/${rodada}/cancelar` : `/comandas/${mesa}/cancelar`;
    return Fomito.acao("POST", url, { motivo: resp.motivo });
  }
  /** Garçom, atendente e administrador: troca a palavra-chave da comanda (vazio = sorteia outra) */
  const trocarPalavra = (mesa, palavra = "") => Fomito.acao("POST", `/comandas/${mesa}/palavra`, { palavra });

  /**
   * Garçom e atendente: comanda que o CLIENTE abriu pede a palavra-chave (o cliente fala) antes de lançar itens.
   * Pergunta, confere no servidor e, se errar, avisa e pergunta de novo. Devolve true quando liberou.
   */
  async function liberarEquipe(mesa) {
    let erro = "";
    for (;;) {
      const r = await Fomito.dialogo({
        titulo: `Palavra-chave · ${mesaTexto(mesa)}`,
        topo: erro ? `<div class="aviso aviso--erro">${Fomito.icone("info", "ic--sm")}<span>${esc(erro)}</span></div>` : "",
        texto: "Esta comanda foi aberta pelo cliente por meio do QR Code. Solicite a palavra-chave ao cliente para lançar itens. Após a primeira confirmação correta, a palavra passa a ser exibida para você.",
        campos: [{ id: "palavra", rotulo: "Palavra-chave informada pelo cliente", placeholder: "Ex.: batata", obrigatorio: true, max: 20 }],
        confirmar: "Liberar", cancelar: "Cancelar", perigo: false,
      });
      if (!r) return false;
      try {
        await Fomito.acao("POST", `/comandas/${mesa}/liberar`, { palavra: r.palavra });
        Fomito.toast?.("Comanda liberada para lançamento", "check");
        return true;
      } catch (err) {
        erro = err.message || "Não foi possível liberar a comanda. Tente novamente.";
      }
    }
  }

  /* ---------- Quem pediu ----------
     A comanda tem um RESPONSÁVEL (o nome de quem abriu). Cada pedido (rodada) guarda quem fez:
     pelo QR, o nome que a pessoa escreveu; pelo garçom, quem lançou. */
  const esc = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  /** "Miguel" (pelo QR) ou "Garçom Ana" */
  /* Etapa 3: item acrescentado pela Frente de caixa (por: "caixa") aparece como "Caixa Ana" */
  const quemPediu = (r) => (r.por === "qr" ? (r.nome || "Cliente") : `${r.por === "caixa" ? "Caixa" : "Garçom"}${r.quem ? ` ${r.quem}` : ""}`);
  /** "Miguel · QR da mesa", "Lançado por Ana" ou, pela Frente de caixa, "Lançado pelo caixa (Ana)" */
  const origem = (r) => (r.por === "qr" ? `${r.nome || "Cliente"} · QR da mesa`
    : r.por === "caixa" ? `Lançado pelo caixa${r.quem ? ` (${r.quem})` : ""}`
    : (r.quem ? `Lançado por ${r.quem}` : "Garçom"));
  /** Quem fez pedido nesta comanda: o responsável primeiro, depois cada pessoa que pediu pelo QR */
  const integrantes = (c) => {
    const nomes = [];
    [c.nome, ...(c.rodadas || []).filter((r) => r.por === "qr").map((r) => r.nome)].forEach((n) => {
      const t = String(n || "").trim();
      if (t && !nomes.some((x) => x.toLowerCase() === t.toLowerCase())) nomes.push(t);
    });
    return nomes;
  };

  /* Lote 10 (revisão): a rodada dividida (cozinha + itens prontos) conta como UM pedido. A parte sem cozinha que nasceu
     junto (mesma hora e mesma origem, logo depois da parte da cozinha) é o complemento: "1º pedido · itens prontos".
     Assim a cozinha vê 1º, 2º, 3º sem pular número, e o garçom vê o mesmo número nas duas partes. */
  const ehComplemento = (c, i) => {
    const r = c?.rodadas?.[i];
    const a = c?.rodadas?.[i - 1];
    return !!(r?.semCozinha && a && !a.semCozinha && a.hora === r.hora && a.por === r.por);
  };
  const numeroPedido = (c, i) => (c?.rodadas || []).slice(0, i + 1).filter((_, j) => !ehComplemento(c, j)).length || i + 1;
  /** "2º pedido" ou "2º pedido · itens prontos" */
  const rotuloPedido = (c, i) => `${numeroPedido(c, i)}º pedido${ehComplemento(c, i) ? " · itens prontos" : ""}`;

  const STATUS = {
    recebido: { nome: "Recebido", cor: "laranja", icone: "recebido" },
    preparo:  { nome: "Em preparo", cor: "amarelo", icone: "chama" },
    pronto:   { nome: "Pronto", cor: "roxo", icone: "sino" },
    servido:  { nome: "Servido", cor: "verde", icone: "check" },
  };
  const PROXIMO = { recebido: "preparo", preparo: "pronto", pronto: "servido" };
  /* A conta da mesa só fecha com tudo servido (decisão do dono, 12/12; o servidor confere de novo): os pedidos que ainda
     não foram servidos (não aceito, em preparo ou pronto esperando o garçom levar) */
  const faltaServir = (c) => (c?.rodadas || []).map((r, i) => ({ r, i })).filter((x) => x.r.status !== "servido");
  const ESPERANDO = { recebido: "Ainda não aceito", preparo: "Em preparo na cozinha", pronto: "Pronto, falta levar à mesa" };
  const hora = (ts) => new Date(ts).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const mesaTexto = (n) => `Mesa ${String(n).padStart(2, "0")}`;
  /** Quantas mesas a loja tem (Configurações → Loja e entrega) */
  const totalMesas = () => Number(Fomito.dados?.lanchonete?.mesas) || 0;

  Fomito.comandas = { abertas, fechadas, daMesa, lancar, esquecerRodada, trocarPalavra, liberarEquipe, quemPediu, origem, integrantes, ehComplemento, numeroPedido, rotuloPedido, esc, statusRodada, pedirConta, fechar, pagarParte, jaPagoAntes, receberParte, servicoDaParte, dividirItem, cancelar, total, totalRodada, servico, totalComServico, textoServico, servicoNaConta, precoItem, qtdItens, STATUS, PROXIMO, faltaServir, ESPERANDO, hora, mesaTexto, totalMesas };
})();
