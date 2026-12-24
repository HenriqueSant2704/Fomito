/* ==========================================================================
   FOMITO · PAINEL › COMANDAS DAS MESAS
   --------------------------------------------------------------------------
   Carregado antes do painel.js. Usa compartilhado/js/comandas.js, o mesmo
   que o cliente (QR Code da mesa) e o garçom usam.
     1. Rodadas das comandas no quadro de Pedidos (cozinha)
     2. Seção Comandas: mesas, comandas fechadas e QR Codes
     3. Ficha da comanda (painel lateral)
   ========================================================================== */

/* ---------- 1. RODADAS NO QUADRO DE PEDIDOS ----------
   Cada vez que a mesa pede, a rodada entra na coluna da cozinha:
   recebido → Novos · preparo → Em preparo · pronto → Pronto
   Quando fica pronta, o garçom é avisado e ele marca "servido" na tela dele.
   Servida, a mesa vai para "Aguardando pagamento" até a conta ser fechada. */
const colunaDaRodada = { recebido: "novo", preparo: "preparo", pronto: "pronto" };
const acaoDaRodada = { recebido: "Iniciar", preparo: "Marcar pronto" };

function rodadasDaColuna(colunaId) {
  return Fomito.comandas.abertas()
    .flatMap((c) => c.rodadas.map((r, i) => ({ c, r, i })))
    .filter(({ r }) => colunaDaRodada[r.status] === colunaId);
}

function cardRodada({ c, r, i }) {
  const cmd = Fomito.comandas;
  const atraso = marcaAtraso(colunaDaRodada[r.status] ? minutosAtraso(r.hora) : 0); // pedido atrasado: painel.js
  return `
    <div class="card pedido pedido--comanda ${r.status === "recebido" ? "pedido--novo" : ""} ${atraso.classe}"${atraso.estilo} data-ver-rodada="${c.mesa},${i}" role="button" tabindex="0" title="Ver detalhes do pedido da mesa">
      <div class="entre"><span class="forte">${cmd.mesaTexto(c.mesa)}</span><span class="pequeno fraco">${cmd.rotuloPedido(c, i)} · ${cmd.hora(r.hora)}</span></div>
      <div class="entre pedido__cliente"><span class="forte">${cmd.esc(c.nome || "Comanda")}</span>${seloTipo("local")}</div>
      ${atraso.aviso}
      <span class="quem-pediu pequeno">${icone(r.por === "qr" ? "grade" : "usuario", "ic--sm")}<span>${r.por === "qr" ? `Pedido de <b>${cmd.esc(r.nome || "cliente")}</b> pelo QR da mesa` : `Lançado por <b>${cmd.esc(r.quem || "garçom")}</b>`}</span></span>
      <div class="pedido__itens">${r.itens.map((it) => `<div class="pedido__item"><span class="pedido__item-nome"><b class="num">${it.qtd}×</b> ${cmd.esc(it.nome || Fomito.produto(it.id).nome)}</span>${Fomito.ajustesItemHtml(it)}</div>`).join("")}</div>
      ${veValores() ? `<div class="pedido__pag">${icone("mesa", "ic--sm")}<span>Comanda aberta: ${moeda(cmd.totalComServico(c))} até o momento${cmd.servico(c)?.valor ? " (com serviço)" : ""}${c.pediuConta ? "<br><b>Conta solicitada</b>" : ""}</span></div>` : ""}
      ${r.status === "pronto" ? `<div class="pedido__situacao pedido__situacao--pronto">${icone("relogio", "ic--sm")}<span>Aguardando o garçom servir</span></div>` : ""}
      <div class="entre">${veValores() ? `<span class="preco">${moeda(cmd.totalRodada(r))}</span>` : qtdItensTexto(r.itens.reduce((s, it) => s + it.qtd, 0))}
        <span class="linha gap-6">
          <button class="btn-icone" data-cupom-rodada="${c.mesa},${i}" aria-label="Imprimir a comanda da ${cmd.mesaTexto(c.mesa)}" title="Imprimir para a cozinha">${icone("impressora", "ic--sm")}</button>
          ${acaoDaRodada[r.status] ? `<button class="btn ${r.status === "recebido" ? "btn--primario" : "btn--contorno"} btn--sm" data-rodada="${c.mesa},${i}">${acaoDaRodada[r.status]}</button>` : ""}
        </span></div>
    </div>`;
}

/* Aguardando pagamento: mesa com pedido já servido pelo garçom e a conta ainda aberta.
   O pedido não some do quadro: fica aqui até alguém fechar a conta (aí vai para Concluídos).
   Uma ficha por mesa; quem pediu a conta vem primeiro, depois quem foi servido há mais tempo. */
function mesasAguardandoPagamento() {
  const servidoEm = (c) => Math.max(...c.rodadas.filter((r) => r.status === "servido").map((r) => r.servidoEm || r.hora || 0));
  return Fomito.comandas.abertas()
    .filter((c) => c.rodadas.some((r) => r.status === "servido"))
    .sort((a, b) => (b.pediuConta ? 1 : 0) - (a.pediuConta ? 1 : 0) || servidoEm(a) - servidoEm(b));
}

/* Lote 10: quem mandou a conta para o caixa (garçom ou equipe), ou "" quando foi o cliente pelo celular */
const contaEnviadaPor = (c) => (c?.pediuConta && c.contaPedidaPor && c.contaPedidaPor.tipo !== "cliente" ? c.contaPedidaPor.quem || "a equipe" : "");

function cardMesaAguardando(c) {
  const cmd = Fomito.comandas;
  const servidas = c.rodadas.filter((r) => r.status === "servido");
  const naCozinha = c.rodadas.length - servidas.length;
  const ultimo = Math.max(...servidas.map((r) => r.servidoEm || r.hora || 0));
  /* Junta os itens já servidos: "2× X-Bacon" */
  const itens = {};
  servidas.forEach((r) => r.itens.forEach((it) => {
    const nome = it.nome || Fomito.produto(it.id)?.nome || "Item";
    itens[nome] = (itens[nome] || 0) + it.qtd;
  }));
  const linhas = Object.entries(itens);
  const situacao = c.pediuConta
    ? `<div class="pedido__situacao pedido__situacao--conta">${icone("conta", "ic--sm")}<span><b>${contaEnviadaPor(c) ? `Enviada ao caixa por ${cmd.esc(contaEnviadaPor(c))}` : "Pediu a conta"}</b>${c.contaPedidaEm ? ` às ${cmd.hora(c.contaPedidaEm)}` : ""}</span></div>`
    : `<div class="pedido__situacao pedido__situacao--pagamento">${icone("check", "ic--sm")}<span>Servido${ultimo ? ` às ${cmd.hora(ultimo)}` : ""} · aguardando o cliente pedir a conta</span></div>`;
  return `
    <div class="card pedido pedido--comanda pedido--aguardando" data-ver-mesa="${c.mesa}" role="button" tabindex="0" title="Abrir a mesa">
      <div class="entre"><span class="forte">${cmd.mesaTexto(c.mesa)}</span><span class="pequeno fraco">aberta às ${cmd.hora(c.abertaEm)}</span></div>
      <div class="entre pedido__cliente"><span class="forte">${cmd.esc(c.nome || "Comanda")}</span>${seloTipo("local")}</div>
      <div class="pedido__itens">${linhas.slice(0, 4).map(([nome, qtd]) => `<div class="pedido__item"><span class="pedido__item-nome"><b class="num">${qtd}×</b> ${cmd.esc(nome)}</span></div>`).join("")}${linhas.length > 4 ? `<span class="pequeno fraco">+ ${linhas.length - 4} ${linhas.length - 4 > 1 ? "itens" : "item"}</span>` : ""}</div>
      ${situacao}
      ${naCozinha ? `<span class="pequeno suave">${naCozinha > 1 ? `Mais ${naCozinha} pedidos ainda na cozinha` : "Mais 1 pedido ainda na cozinha"}</span>` : ""}
      ${!veValores() ? `<div class="entre">${qtdItensTexto(cmd.qtdItens(c))}</div>` : `<div class="entre">
        <span class="pilha gap-0"><span class="pequeno fraco">${cmd.jaPagoAntes(c) ? "Falta pagar" : "Total da mesa"}${cmd.servico(c) ? ` · ${cmd.servico(c).aplicado ? `com ${cmd.textoServico(cmd.servico(c)).toLowerCase()}` : "sem serviço"}` : ""}</span><span class="preco">${moeda(cmd.totalComServico(c) - cmd.jaPagoAntes(c))}</span>${cmd.jaPagoAntes(c) ? `<span class="pequeno suave">Já pagou ${moeda(cmd.jaPagoAntes(c))} antes · conta ${moeda(cmd.totalComServico(c))}</span>` : ""}</span>
        ${cmd.servico(c) && !cmd.jaPagoAntes(c) ? `<button class="btn btn--contorno btn--sm" data-servico-mesa="${c.mesa}" data-aplicar="${cmd.servico(c).aplicado ? 0 : 1}">${cmd.servico(c).aplicado ? "Retirar serviço" : "Incluir serviço"}</button>` : ""}
        <button class="btn btn--primario btn--sm" data-fechar-conta-mesa="${c.mesa}">Fechar conta</button>
      </div>`}
    </div>`;
}

/* 18/12 (Miguel): a mensagem da mesa fechada no mesmo desenho do pedido (painel.js blocoSituacao):
   "Conta fechada às 21:40", quem fechou, a listinha do pagamento e "Recebida junto com…" */
function situacaoMesaFechada(f) {
  const pags = Array.isArray(f.pagamentos) ? f.pagamentos : [];
  const soma = Math.round(pags.reduce((s, x) => s + (Number(x.valor) || 0), 0) * 100) / 100;
  const conta = pags.length
    ? { pagamentos: pags, total: soma, pag: f.forma === "convenio" ? "convenio" : null, status: "concluido" }
    : { pagoCom: f.forma, total: f.ajusteValor?.cobrado ?? f.total, pag: f.forma === "convenio" ? "convenio" : null, status: "concluido" };
  const junto = Fomito.pedidos.textoJunto(f.recebidoJunto, { tipo: "mesa", numero: f.numero });
  return blocoSituacao({
    titulo: `${f.parteDe ? "Parte paga" : "Conta fechada"} às ${Fomito.comandas.hora(f.fechadaEm)}`,
    quem: f.por ? `por ${Fomito.esc(f.por)}` : "",
    lista: veValores() && (pags.length || f.forma) ? Fomito.pedidos.listaPago(conta) : "",
    notas: [notaAjuste(f), junto ? Fomito.esc(junto) : ""],
  });
}

/* Comanda com a conta fechada: entra em "Concluídos" no quadro de Pedidos, marcada como Mesa */
function cardComandaFechada(f) {
  const cmd = Fomito.comandas;
  /* Junta os itens de todas as rodadas: "2× X-Bacon" */
  const itens = {};
  f.rodadas.forEach((r) => r.itens.forEach((it) => {
    const nome = it.nome || Fomito.produto(it.id).nome;
    itens[nome] = (itens[nome] || 0) + it.qtd;
  }));
  const linhas = Object.entries(itens);
  return `
    <div class="card pedido pedido--comanda pedido--fechada" data-ver-comanda="${f.numero}" role="button" tabindex="0" title="Ver os detalhes da comanda">
      <div class="entre"><span class="forte">${cmd.mesaTexto(f.mesa)}</span><span class="pequeno fraco">comanda #${f.numero}</span></div>
      <div class="entre pedido__cliente"><span class="forte">${f.nome || "Comanda"}</span>${seloTipo("local")}</div>
      <div class="pedido__itens">${linhas.slice(0, 4).map(([nome, qtd]) => `${qtd}× ${nome}`).join("<br>")}${linhas.length > 4 ? `<br><span class="fraco">+ ${linhas.length - 4} ${linhas.length - 4 > 1 ? "itens" : "item"}</span>` : ""}</div>
      ${situacaoMesaFechada(f)}
      <div class="entre">${veValores() ? `<span class="preco">${moeda(f.total)}</span>` : qtdItensTexto(cmd.qtdItens(f))}<span class="pequeno fraco">${f.rodadas.length} ${f.rodadas.length > 1 ? "pedidos" : "pedido"}</span></div>
    </div>`;
}

/* Comanda cancelada (todos os itens tirados, mesa liberada sem conta): fica em Concluídos com o motivo, sem valor */
function cardComandaCancelada(f) {
  const cmd = Fomito.comandas;
  const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const itens = {};
  (f.cancelamentos || []).forEach((t) => (t.itens || (t.item ? [t.item] : [])).forEach((it) => {
    const nome = it.nome || Fomito.produto(it.id).nome;
    itens[nome] = (itens[nome] || 0) + (it.qtd || 1);
  }));
  const linhas = Object.entries(itens);
  const c = f.cancelada || {};
  return `
    <div class="card pedido pedido--comanda pedido--fechada">
      <div class="entre"><span class="forte">${cmd.mesaTexto(f.mesa)}</span><span class="pequeno fraco">${f.numero ? `comanda #${f.numero}` : "comanda"}</span></div>
      <div class="entre pedido__cliente"><span class="forte">${esc(f.nome) || "Comanda"}</span>${seloTipo("local")}</div>
      ${linhas.length ? `<div class="pedido__itens"><s class="fraco">${linhas.slice(0, 4).map(([nome, qtd]) => `${qtd}× ${esc(nome)}`).join("<br>")}</s></div>` : ""}
      <div class="pedido__situacao pedido__situacao--cancelado">${icone("fechar", "ic--sm")}<span>Comanda cancelada${c.por ? ` por <b>${esc(c.por)}</b>` : ""} às ${cmd.hora(f.fechadaEm)}${c.motivo ? ` · ${esc(c.motivo)}` : ""}</span></div>
      <div class="entre">${veValores() ? `<span class="preco">${moeda(0)}</span>` : "<span></span>"}${tagStatus("cancelado")}</div>
    </div>`;
}

document.addEventListener("click", async (e) => {
  const cupom = e.target.closest("[data-cupom-rodada]");
  if (cupom) {
    const [mesa, i] = cupom.dataset.cupomRodada.split(",").map(Number);
    return mostrarCupomComanda(mesa, i, false);
  }
  const botao = e.target.closest("[data-rodada]");
  if (botao) {
    const [mesa, i] = botao.dataset.rodada.split(",").map(Number);
    const r = Fomito.comandas.daMesa(mesa)?.rodadas[i];
    if (!r || !acaoDaRodada[r.status]) return;
    const novo = Fomito.comandas.PROXIMO[r.status];
    if (!Fomito.turno.conferir({ novo: novo === "preparo" })) return;
    await Fomito.comandas.statusRodada(mesa, i, novo);
    renderPedidos();
    versaoComandasPainel = JSON.stringify(Fomito.comandas.abertas());
    /* Aceitou a rodada: sai a notinha para a cozinha (como no pedido de entrega) */
    if (novo === "preparo" && Fomito.config.ler().impressao.aoAceitar) return mostrarCupomComanda(mesa, i, true);
    if (novo === "pronto") return toast(`${Fomito.comandas.mesaTexto(mesa)}: pedido pronto. O garçom foi avisado para servir.`, "sino");
    return toast(`${Fomito.comandas.mesaTexto(mesa)}: ${Fomito.comandas.rotuloPedido(Fomito.comandas.daMesa(mesa), i)} ${Fomito.comandas.STATUS[novo].nome.toLowerCase()}`, Fomito.comandas.STATUS[novo].icone);
  }
  /* Comandas: toque na mesa abre a comanda ali mesmo (lançar itens e fechar conta) */
  const mesa = e.target.closest(".mini-mesa[data-abrir-mesa]");
  if (mesa) return abrirComandaPainel(Number(mesa.dataset.abrirMesa));
  const cancelarRodada = e.target.closest("[data-cancelar-rodada]");
  if (cancelarRodada) {
    const [m, i] = cancelarRodada.dataset.cancelarRodada.split(",").map(Number);
    return cancelarNaMesa({ mesa: m, rodada: i });
  }
  /* Aguardando pagamento: "Fechar conta" abre a mesa já na janela de fechar a conta */
  const fecharConta = e.target.closest("[data-fechar-conta-mesa]");
  if (fecharConta) return abrirComandaPainel(Number(fecharConta.dataset.fecharContaMesa), { fecharConta: true });
  /* Serviço da mesa (Etapa 5 · lote 9): retirar ou incluir, sem motivo (o servidor registra quem fez) */
  const servico = e.target.closest("[data-servico-mesa]");
  if (servico) {
    return Fomito.comandas.servicoNaConta(Number(servico.dataset.servicoMesa), servico.dataset.aplicar === "1")
      .then(() => toast(servico.dataset.aplicar === "1" ? "Serviço incluído na conta" : "Serviço retirado da conta", "check"));
  }
  const verMesa = e.target.closest("[data-ver-mesa]");
  if (verMesa) return abrirComandaPainel(Number(verMesa.dataset.verMesa));
  if (e.target.closest("button, a, input, label")) return;
  const rodada = e.target.closest("[data-ver-rodada]");
  if (rodada) { const [m, i] = rodada.dataset.verRodada.split(",").map(Number); return abrirRodada(m, i); }
  const fechada = e.target.closest("[data-ver-comanda]");
  if (fechada) return abrirComandaFechada(Number(fechada.dataset.verComanda));
});

/* Detalhe de um pedido da mesa (toque no cartão do quadro): itens, quem lançou, andamento
   e as ações: aceitar/pronto, imprimir, cancelar este pedido e abrir a mesa. */
function abrirRodada(mesa, i) {
  const cmd = Fomito.comandas;
  const c = cmd.daMesa(mesa);
  const r = c?.rodadas[i];
  if (!r) return;
  const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  /* Parte sem cozinha (Lote 10): nasce pronta, sem "em preparo" */
  const etapas = r.semCozinha
    ? [["recebido", "Pedido recebido", r.hora], ["sino", "Aceito · pronto · garçom avisado", r.prontoEm], ["check", "Servido na mesa", r.servidoEm]]
    : [["recebido", "Pedido recebido", r.hora], ["chama", "Aceito e em preparo", r.preparoEm], ["sino", "Pronto · garçom avisado", r.prontoEm], ["check", "Servido na mesa", r.servidoEm]];
  const passo = (r.semCozinha ? ["recebido", "pronto", "servido"] : ["recebido", "preparo", "pronto", "servido"]).indexOf(r.status);
  const acao = acaoDaRodada[r.status];
  const valores = veValores(); // sem valores (perfil Cozinha, 07/12): itens e andamento, sem preço nem a conta
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--lado";
  camada.innerHTML = `
    <div class="folha folha--lado">
      <div class="folha__topo">
        <div class="pilha gap-4">
          <h2>${cmd.mesaTexto(mesa)} · ${cmd.rotuloPedido(c, i)}</h2>
          <span class="linha gap-6"><span class="tag tag--${cmd.STATUS[r.status].cor}">${cmd.STATUS[r.status].nome}</span>${seloTipo("local")}<span class="pequeno fraco">às ${cmd.hora(r.hora)}</span></span>
        </div>
        <button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button>
      </div>
      <div class="ficha-bloco">
        <span class="rotulo">Comanda</span>
        <span class="forte">${esc(c.nome || "Sem nome")}</span>
        ${c.telefone ? `<span class="linha pequeno suave gap-8">${icone("telefone", "ic--sm")}${Fomito.mascaraTelefone(c.telefone)}</span>` : ""}
        <span class="pequeno suave">${r.por === "qr" ? `Pedido de <b>${esc(r.nome || "cliente")}</b> pelo QR Code da mesa` : r.por === "caixa" ? `Lançado pelo caixa${r.quem ? ` (${esc(r.quem)})` : ""}` : `Lançado por ${esc(r.quem || "garçom")}`} · ${c.rodadas.length} ${c.rodadas.length > 1 ? "pedidos" : "pedido"} na mesa${valores ? ` · conta até o momento ${moeda(cmd.totalComServico(c))}${cmd.servico(c)?.valor ? " com serviço" : ""}` : ""}</span>
      </div>
      <div class="ficha-bloco">
        <span class="rotulo">Itens</span>
        ${r.itens.map((it) => {
          const prod = Fomito.produto(it.id);
          return `
            <div class="item-pedido">
              ${prod ? Fomito.foto(prod, 40) : ""}
              <div class="pilha flex-1 min-0" style="gap:1px">
                <span class="forte">${it.qtd}× ${esc(it.nome || prod?.nome || "Item")}</span>
                ${Fomito.ajustesItemHtml(it, { completo: true, semValores: !valores })}
              </div>
              ${valores ? `<span class="num">${moeda(cmd.precoItem(it))}</span>` : ""}
            </div>`;
        }).join("")}
        ${valores ? `<div class="totais"><div class="entre"><span class="forte">Total deste pedido</span><span class="preco">${moeda(cmd.totalRodada(r))}</span></div></div>` : ""}
      </div>
      <div class="ficha-bloco">
        <span class="rotulo">Andamento</span>
        <div class="andamento">
          ${etapas.map(([ic, titulo, quando], k) => `
            <div class="andamento__etapa ${k <= passo ? "feita" : ""}">
              <span class="andamento__ponto">${icone(k <= passo ? "check" : ic, "ic--sm")}</span>
              <span class="flex1">${titulo}</span><span class="pequeno fraco num">${k <= passo && quando ? cmd.hora(quando) : "-"}</span>
            </div>`).join("")}
        </div>
      </div>
      <div class="acoes-pedido">
        <button class="btn btn--contorno" data-fechar data-cupom-rodada="${mesa},${i}">${icone("impressora", "ic--sm")} Imprimir</button>
        ${pode("pedidos.cancelar") ? `<button class="btn btn--contorno btn--perigo-texto" data-fechar data-cancelar-rodada="${mesa},${i}">Cancelar pedido</button>` : ""}
        ${acao ? `<button class="btn btn--primario" data-fechar data-rodada="${mesa},${i}" style="flex:1">${acao}</button>` : ""}
      </div>
      <button class="btn btn--secundario btn--bloco" data-fechar data-ver-mesa="${mesa}" title="${valores ? "Remover item, lançar itens e fechar a conta" : "Ver todos os pedidos da mesa"}">${icone("mesa", "ic--sm")} ${valores ? "Abrir a mesa" : "Ver a mesa"}</button>
    </div>`;
  document.body.appendChild(camada);
  const fechar = () => { camada.remove(); document.removeEventListener("keydown", tecla); };
  const tecla = (e) => e.key === "Escape" && fechar();
  document.addEventListener("keydown", tecla);
  camada.addEventListener("click", (e) => { if (e.target === camada || e.target.closest("[data-fechar]")) fechar(); });
}

/* Cancelar um pedido da mesa ou a comanda toda (com motivo). Não mexe no caixa. */
async function cancelarNaMesa(alvo) {
  try {
    const r = await Fomito.comandas.cancelar(alvo);
    if (!r) return;
    renderPedidos();
    if ($(".secao:not([hidden])")?.dataset.secao === "comandas") renderComandas();
    versaoComandasPainel = JSON.stringify(Fomito.comandas.abertas());
    toast(r.liberada ? `${Fomito.comandas.mesaTexto(alvo.mesa)} liberada: a comanda foi cancelada` : `Pedido da ${Fomito.comandas.mesaTexto(alvo.mesa)} cancelado`, "check");
  } catch (err) { toast(err.message, "info"); }
}

/* ---------- 2. SEÇÃO COMANDAS ---------- */
function renderComandas() {
  const cmd = Fomito.comandas;
  const abertas = cmd.abertas();
  const fechadas = cmd.fechadas();
  const valores = veValores(); // sem valores (perfil Cozinha, 07/12): as mesas e os pedidos, sem a conta nem o pagamento
  const emAberto = valores ? abertas.reduce((s, c) => s + cmd.totalComServico(c), 0) : 0;
  const conta = abertas.filter((c) => c.pediuConta).length;
  /* Design (lote 2): a mesa pronta para pagar é "Pediu a conta", em azul, igual em Pedidos, no garçom e na Frente de caixa */
  const texto = { livre: "Livre", ocupada: "Ocupada", conta: "Pediu a conta" };
  const cor = { livre: "cinza", ocupada: "roxo", conta: "azul" };
  const formas = Fomito.NOMES_FORMAS; // lote 8

  $('[data-secao="comandas"].secao').innerHTML = `
    <div class="kpis">
      <div class="card kpi"><div class="kpi__rotulo">Mesas ocupadas${icone("mesa", "ic--sm")}</div><div class="kpi__valor num">${abertas.length} de ${cmd.totalMesas()}</div>
        ${valores ? `<div class="qtd-mesas"><span class="pequeno suave">Mesas no salão</span><div class="qtd"><button data-mesas="-1" aria-label="Remover uma mesa">${icone("menos", "ic--sm")}</button><span>${cmd.totalMesas()}</span><button data-mesas="1" aria-label="Adicionar uma mesa">${icone("mais", "ic--sm")}</button></div></div>` : ""}</div>
      <div class="card kpi"><div class="kpi__rotulo">Contas solicitadas${icone("conta", "ic--sm")}</div><div class="kpi__valor num">${conta}</div></div>
      ${valores ? `<div class="card kpi"><div class="kpi__rotulo">Em aberto no salão${icone("moeda", "ic--sm")}</div><div class="kpi__valor num">${moeda(emAberto)}</div></div>
      <div class="card kpi"><div class="kpi__rotulo">Fechadas hoje${icone("concluido", "ic--sm")}</div><div class="kpi__valor num">${moeda(fechadas.reduce((s, f) => s + f.total, 0))}</div></div>`
        : `<div class="card kpi"><div class="kpi__rotulo">Fechadas hoje${icone("concluido", "ic--sm")}</div><div class="kpi__valor num">${fechadas.length}</div></div>`}
    </div>

    <div class="mini-mesas">
      ${Array.from({ length: cmd.totalMesas() }, (_, i) => {
        const c = cmd.daMesa(i + 1);
        const s = !c ? "livre" : c.pediuConta ? "conta" : "ocupada";
        return `
          <button class="card mini-mesa ${s}" data-abrir-mesa="${i + 1}" title="${c ? "Ver a comanda" : "Mesa livre: lançar itens"}">
            <div class="entre"><span class="pequeno fraco">Mesa</span><span class="tag tag--${cor[s]}">${texto[s]}</span></div>
            <strong>${String(i + 1).padStart(2, "0")}</strong>
            <span class="preco pequeno">${!c ? "—" : valores ? moeda(cmd.totalComServico(c)) : `${cmd.qtdItens(c)} ${cmd.qtdItens(c) === 1 ? "item" : "itens"}`}</span>
            ${c?.rodadas.some((r) => r.por === "qr") ? `<span class="pequeno fraco linha gap-4">${icone("grade", "ic--sm")}Pedido pelo QR</span>` : ""}
          </button>`;
      }).join("")}
    </div>

    <div class="${valores ? "duas-colunas" : ""}">
      <div class="card painel-card">
        <div class="painel-card__topo"><h3>Comandas fechadas hoje</h3></div>
        <div class="tabela-rolagem">
          <table class="tabela">
            <thead><tr><th>Nº</th><th>Mesa</th><th>Período</th><th>Itens</th>${valores ? `<th>Pagamento</th><th class="dir">Total</th>` : ""}</tr></thead>
            <tbody>
              ${fechadas.map((f) => `
                <tr class="linha-clicavel" data-ver-comanda="${f.numero}" title="Ver os detalhes da comanda">
                  <td class="num forte">#${f.numero}</td>
                  <td style="white-space:nowrap">${cmd.mesaTexto(f.mesa)}${f.nome ? `<div class="pequeno fraco">${cmd.esc(f.nome)}${f.parteDe ? " · pagou separado" : ""}</div>` : f.parteDe ? `<div class="pequeno fraco">pagou separado</div>` : ""}</td>
                  <td class="num suave sem-quebra">${cmd.hora(f.abertaEm)} – ${cmd.hora(f.fechadaEm)}</td>
                  <td class="num">${cmd.qtdItens(f)} <span class="fraco">em ${f.rodadas.length} ${f.rodadas.length > 1 ? "pedidos" : "pedido"}</span></td>
                  ${valores ? `<td>${formas[f.forma] || (f.forma === "misto" ? "Mais de uma forma" : "-")}</td>
                  <td class="dir preco">${moeda(f.total)}</td>` : ""}
                </tr>`).join("") || `<tr><td colspan="${valores ? 6 : 4}" class="suave centro" style="padding:24px">Nenhuma comanda fechada hoje.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>

      ${valores ? `<div class="card painel-card">
        <h3>QR Code das mesas</h3>
        ${blocoQrMesa()}
      </div>` : ""}
    </div>`;
}

/* QR Code de verdade de cada mesa: leva um código difícil de adivinhar (?m=abc123),
   então ninguém pede em nome de outra mesa só trocando o número. */
let qrMesa = 1;
function blocoQrMesa() {
  const mesas = Fomito.estado.mesas || [];
  if (!mesas.length) return `<p class="pequeno suave">Informe o número de mesas em "Mesas no salão".</p>`;
  const m = mesas.find((x) => x.numero === qrMesa) || mesas[0];
  qrMesa = m.numero;
  const endereco = `${location.origin}/?m=${m.codigo}`;
  return `
    <div class="qr-mesa">
      <div class="qr-mesa__cartao"><img src="/api/mesas/${m.numero}/qr.svg" width="132" height="132" alt="QR Code da ${Fomito.comandas.mesaTexto(m.numero)}"><b>${Fomito.comandas.mesaTexto(m.numero)}</b><span>Aponte a câmera para fazer o pedido</span></div>
      <div class="pilha gap-8">
        <select class="input" id="qrMesa" aria-label="Escolher a mesa">${mesas.map((x) => `<option value="${x.numero}" ${x.numero === m.numero ? "selected" : ""}>${Fomito.comandas.mesaTexto(x.numero)}</option>`).join("")}</select>
        <code class="qr-mesa__link">${endereco}</code>
        <a class="btn btn--contorno btn--sm" href="../cliente/?m=${m.codigo}" target="_blank" rel="noopener">${icone("externo", "ic--sm")} Testar como cliente</a>
        <a class="btn btn--primario btn--sm" href="/api/mesas/imprimir" target="_blank" rel="noopener">${icone("impressora", "ic--sm")} Imprimir QR das ${mesas.length} mesas</a>
      </div>
    </div>`;
}
/* Número de mesas do salão (aqui nas Comandas): muda na hora, com os QR Codes de cada mesa */
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-mesas]");
  if (!b) return;
  const novo = Fomito.comandas.totalMesas() + Number(b.dataset.mesas);
  if (novo < 1) return;
  const ocupada = Fomito.comandas.abertas().find((c) => c.mesa > novo);
  if (ocupada) return toast(`A ${Fomito.comandas.mesaTexto(ocupada.mesa)} está com a comanda aberta. Feche a comanda antes de remover a mesa.`, "info");
  await Fomito.acao("POST", "/loja/mesas", { mesas: novo });
  renderComandas();
  toast(`Salão com ${novo} mesas`, "mesa");
});

document.addEventListener("change", (e) => {
  if (e.target.id !== "qrMesa") return;
  qrMesa = Number(e.target.value);
  renderComandas();
});

/* ---------- Detalhe de uma comanda fechada ----------
   Os pedidos de cada rodada (com o que tirou e as observações), quem atendeu,
   abertura e fechamento, em quantas pessoas dividiu (e se o caixa refez a
   divisão, com o motivo) e cada pagamento com a forma, o valor e o troco. */
/* "comanda" vem quando é de um dia anterior (Caixa → Fechamentos anteriores) */
function abrirComandaFechada(numero, comanda, movimentosDoDia) {
  const cmd = Fomito.comandas;
  const f = comanda || cmd.fechadas().find((x) => x.numero === numero);
  if (!f) return toast("Comanda não encontrada.", "info");
  const nomeForma = Fomito.NOMES_FORMAS; // lote 8
  const nomeItem = (it) => it.nome || Fomito.produto(it.id)?.nome || "Item";
  const valorItem = (it) => (it.preco != null ? it.preco * it.qtd : cmd.precoItem(it));
  const valores = veValores() && !f.semValores; // sem valores (perfil Cozinha, 07/12): os pedidos da mesa, sem a conta nem o pagamento
  /* Pagamentos e correções: os que o servidor mantém na própria comanda (f.pagamentos, já com as correções,
     e f.correcoes). Página de um dia anterior: os pagamentos daquele dia, como foram guardados (movimentosDoDia). */
  const movs = (movimentosDoDia || []).filter((m) => m.tipo === "comanda" && !m.desfeita && (m.comanda === numero || String(m.ref || "").endsWith(`comanda #${numero}`)));
  const pagamentos = movs.length ? movs : (f.pagamentos || []);
  const atendentes = [...new Set(f.rodadas.map((r) => r.quem).filter(Boolean))];
  const divisao = f.divisao || pagamentos.length || 1;
  const historico = f.historicoDivisao || [];
  const correcoes = movimentosDoDia ? movs.flatMap((m) => m.correcoes || []) : (f.correcoes || []);
  /* Uma forma virou mais de uma, ou o contrário (24/12): partes = [{ forma, valor }] */
  const umLado = (x) => (x?.partes || [x]).map((p) => `${nomeForma[p?.forma] || "-"} ${p?.valor != null ? moeda(p.valor) : ""}`).join(" + ");
  const textoCorrecao = (c) => (c.antes?.forma == null && c.antes?.valor == null
    ? `corrigiu um pagamento: incluiu ${umLado(c.depois)}` : `corrigiu um pagamento: ${umLado(c.antes)} → ${umLado(c.depois)}`);
  const dataHora = (t) => t ? new Date(t).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "-";

  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.innerHTML = `
    <div class="folha folha--detalhe-comanda">
      <div class="folha__topo"><div class="pilha gap-0"><h2>${f.numero ? `Comanda #${f.numero}` : "Mesa liberada sem conta"}</h2><span class="linha pequeno suave gap-8 quebra">${seloTipo("local")}<span>${cmd.mesaTexto(f.mesa)}${f.nome ? ` · ${f.nome}` : ""}${f.telefone ? ` · ${Fomito.mascaraTelefone(f.telefone)}` : ""}</span></span></div><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>

      <div class="detalhe-grade">
        <div><span class="pequeno fraco">Aberta</span><span class="forte">${dataHora(f.abertaEm)}</span></div>
        <div><span class="pequeno fraco">Fechada</span><span class="forte">${dataHora(f.fechadaEm)}</span></div>
        <div><span class="pequeno fraco">Atendimento</span><span class="forte">${atendentes.length ? atendentes.join(", ") : (f.rodadas.every((r) => r.por === "qr") ? "Pelo QR da mesa" : "-")}</span></div>
        ${valores ? `<div><span class="pequeno fraco">Conta fechada por</span><span class="forte">${f.por || "-"}</span></div>` : ""}
        ${Fomito.pedidos.textoJunto(f.recebidoJunto, { tipo: "mesa", numero: f.numero }) ? `<div style="grid-column:1/-1"><span class="pequeno fraco">Recebimento conjunto</span><span class="forte">${cmd.esc(Fomito.pedidos.textoJunto(f.recebidoJunto, { tipo: "mesa", numero: f.numero }))}</span></div>` : ""}
        ${f.parteDe ? `<div style="grid-column:1/-1"><span class="pequeno fraco">Conta separada por pessoa</span><span class="forte">${cmd.esc(f.pessoa || "Uma pessoa")} pagou só o que consumiu${f.parteDe.nome && f.parteDe.nome !== f.pessoa ? ` (mesa de ${cmd.esc(f.parteDe.nome)})` : ""}</span></div>` : ""}
        ${(f.partesPagas || []).length ? `<div style="grid-column:1/-1"><span class="pequeno fraco">Pagaram separado antes</span><span class="forte">${f.partesPagas.map((x) => `${cmd.esc(x.pessoa || "Uma pessoa")}${valores ? ` ${moeda(x.valor)}` : ""} (#${x.numero})`).join(", ")}</span></div>` : ""}
        ${cmd.integrantes(f).length > 1 ? `<div style="grid-column:1/-1"><span class="pequeno fraco">Pediram nesta comanda</span><span class="forte">${cmd.integrantes(f).map(cmd.esc).join(", ")}</span></div>` : ""}
      </div>

      <div class="detalhe-bloco">
        <span class="rotulo">Pedidos</span>
        <div class="lista-rolagem pilha gap-8">${f.rodadas.map((r, i) => `
          <div class="detalhe-rodada">
            <div class="entre pequeno"><span class="forte">${cmd.rotuloPedido(f, i)} · ${cmd.hora(r.hora)}</span><span class="fraco">${r.por === "qr" ? `Pedido de <b>${cmd.esc(r.nome || "cliente")}</b> pelo QR` : (r.quem ? `Lançado por ${cmd.esc(r.quem)}` : "Garçom")}</span></div>
            ${r.itens.map((it) => {
              return `<div class="entre pequeno alinha-topo"><span style="min-width:0">${it.qtd}× ${nomeItem(it)}${Fomito.ajustesItemHtml(it)}</span>${valores ? `<span class="num">${moeda(valorItem(it))}</span>` : ""}</div>`;
            }).join("")}
          </div>`).join("")}</div>
        ${valores ? `${f.servico ? `<div class="entre pequeno"><span class="suave">Consumo</span><span class="num">${moeda(f.total - f.servico)}</span></div>
        <div class="entre pequeno"><span class="suave">${cmd.textoServico({ bp: f.servicoBp || 1000 })}</span><span class="num">${moeda(f.servico)}</span></div>` : ""}
        <div class="entre"><span class="forte">Total</span><span class="preco">${moeda(f.total)}</span></div>
        ${f.ajusteValor ? `<div class="entre"><span class="forte">Cobrado</span><span class="preco">${moeda(f.ajusteValor.cobrado)}</span></div>${Fomito.ajusteValor.detalhe(f.ajusteValor, { compacto: true })}` : ""}` : ""}
      </div>
      ${(f.cancelamentos || []).length ? `
      <div class="detalhe-bloco">
        <span class="rotulo">Itens retirados da conta</span>
        ${f.cancelamentos.map((x) => `<div class="entre pequeno"><span><s>${x.item.qtd}× ${nomeItem(x.item)}</s><br><span class="fraco">${x.por} às ${cmd.hora(x.em)} · ${String(x.motivo).replace(/</g, "&lt;")}</span></span>${valores ? `<span class="num fraco">− ${moeda(valorItem(x.item))}</span>` : ""}</div>`).join("")}
      </div>` : ""}

      ${valores ? `<div class="detalhe-bloco">
        <div class="entre"><span class="rotulo">Pagamento</span><span class="tag tag--roxo">${divisao > 1 ? `Dividida em ${divisao} pessoas` : "Sem divisão"}</span></div>
        ${pagamentos.map((p, i) => `
          <div class="entre pequeno">
            <span>${pagamentos.length > 1 && divisao > 1 ? `Pessoa ${i + 1} · ` : ""}<b>${nomeForma[p.forma] || p.forma}</b>${p.forma === "dinheiro" && p.recebido ? `<br><span class="fraco">Recebido ${moeda(p.recebido)} · troco ${moeda(p.troco || 0)}</span>` : ""}</span>
            <span class="num">${moeda(p.valor)}</span>
          </div>`).join("") || `<span class="pequeno suave">Nenhum pagamento registrado.</span>`}
      </div>` : ""}

      ${valores && (historico.length || correcoes.some((c) => !historico.some((h) => h.em === c.em))) ? `
      <div class="detalhe-bloco detalhe-bloco--aviso">
        <span class="rotulo">Correções no caixa</span>
        ${historico.map((h) => `<div class="pequeno">${dataHora(h.em)} · <b>${h.por || "-"}</b> refez a divisão de ${h.de} para ${h.para} pessoas<br><span class="fraco">Motivo: ${h.motivo || "-"}</span></div>`).join("")}
        ${correcoes.filter((c) => !historico.some((h) => h.em === c.em)).map((c) => `<div class="pequeno">${dataHora(c.em)} · <b>${c.por || "-"}</b> ${textoCorrecao(c)}<br><span class="fraco">Motivo: ${c.motivo || "-"}</span></div>`).join("")}
      </div>` : ""}

      <button class="btn btn--contorno btn--bloco" data-fechar>Fechar</button>
    </div>`;
  document.body.appendChild(camada);
  const fechar = () => { camada.remove(); document.removeEventListener("keydown", tecla); };
  const tecla = (e) => e.key === "Escape" && fechar();
  document.addEventListener("keydown", tecla);
  camada.addEventListener("click", (e) => { if (e.target === camada || e.target.closest("[data-fechar]")) fechar(); });
}

/* ---------- 3. FICHA DA COMANDA ---------- */
function abrirComandaPainel(mesa, { fecharConta = false } = {}) {
  /* Sem valores (perfil Cozinha, 07/12): a mesa só para ver os pedidos (sem lançar, tirar item nem fechar a conta) */
  if (!veValores()) return abrirMesaSemValores(mesa);
  /* A mesa abre aqui mesmo, igual à tela do garçom: pedidos, Lançar itens e Fechar conta */
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.innerHTML = `
    <div class="folha folha--mesa">
      <div class="folha__topo"><h2>${Fomito.comandas.mesaTexto(mesa)}</h2><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
      <iframe class="mesa-embutida" src="../garcom/?embutido=1&mesa=${mesa}${fecharConta ? "&conta=1" : ""}" title="Comanda da ${Fomito.comandas.mesaTexto(mesa)}"></iframe>
    </div>`;
  document.body.appendChild(camada);
  const fechar = () => { camada.remove(); document.removeEventListener("keydown", tecla); };
  const tecla = (e) => e.key === "Escape" && !e.defaultPrevented && !$("#lancarPedido") && fechar();
  document.addEventListener("keydown", tecla);
  camada.addEventListener("click", (e) => { if (e.target === camada || e.target.closest("[data-fechar]")) fechar(); });
}

/* A mesa para quem não vê valores (perfil Cozinha): cada pedido com os itens, as observações, a hora e o andamento,
   com Iniciar e Marcar pronto e a impressão para a cozinha. Sem conta, serviço, lançar itens nem fechar a conta. */
function abrirMesaSemValores(mesa) {
  const cmd = Fomito.comandas;
  const c = cmd.daMesa(mesa);
  if (!c) return toast(`A ${cmd.mesaTexto(mesa)} não tem comanda aberta.`, "info");
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--lado";
  camada.innerHTML = `
    <div class="folha folha--lado">
      <div class="folha__topo">
        <div class="pilha gap-4">
          <h2>${cmd.mesaTexto(mesa)}</h2>
          <span class="linha gap-6">${seloTipo("local")}<span class="pequeno fraco">${cmd.esc(c.nome || "Comanda")} · aberta às ${cmd.hora(c.abertaEm)}</span></span>
        </div>
        <button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button>
      </div>
      ${c.rodadas.map((r, i) => `
        <div class="ficha-bloco">
          <div class="entre"><span class="forte">${cmd.rotuloPedido(c, i)} · ${cmd.hora(r.hora)}</span><span class="tag tag--${cmd.STATUS[r.status].cor}">${cmd.STATUS[r.status].nome}</span></div>
          <span class="pequeno suave">${cmd.esc(cmd.origem(r))}</span>
          ${r.itens.map((it) => `<div class="pedido__item"><span class="pedido__item-nome"><b class="num">${it.qtd}×</b> ${cmd.esc(it.nome || Fomito.produto(it.id).nome)}</span>${Fomito.ajustesItemHtml(it)}</div>`).join("")}
          <span class="linha gap-6">
            ${r.semCozinha ? "" : `<button class="btn btn--contorno btn--sm" data-fechar data-cupom-rodada="${mesa},${i}">${icone("impressora", "ic--sm")} Imprimir</button>`}
            ${acaoDaRodada[r.status] ? `<button class="btn ${r.status === "recebido" ? "btn--primario" : "btn--contorno"} btn--sm" data-fechar data-rodada="${mesa},${i}">${acaoDaRodada[r.status]}</button>` : ""}
          </span>
        </div>`).join("")}
      <button class="btn btn--contorno btn--bloco" data-fechar>Fechar</button>
    </div>`;
  document.body.appendChild(camada);
  const fechar = () => { camada.remove(); document.removeEventListener("keydown", tecla); };
  const tecla = (e) => e.key === "Escape" && fechar();
  document.addEventListener("keydown", tecla);
  camada.addEventListener("click", (e) => { if (e.target === camada || e.target.closest("[data-fechar]")) fechar(); });
}

/* O cliente pede pelo celular, o garçom serve e o motoboy entrega em outros
   aparelhos: o painel confere as comandas e os pedidos a cada 3 segundos */
let versaoComandasPainel = JSON.stringify(Fomito.comandas.abertas());
const resumoPedidos = (lista) => JSON.stringify(lista.map(({ num, status, motoboy, editadoEm, pagoEm, ajustePedido }) => [num, status, motoboy, editadoEm || 0, pagoEm || 0, ajustePedido?.em || 0])); // editado, pago ou com desconto em outro aparelho também redesenha
let versaoPedidosPainel = resumoPedidos(Fomito.pedidos.lista());
/** Chamado depois que o próprio painel muda um pedido, para não avisar de novo */
const pedidosSincronizados = () => { versaoPedidosPainel = resumoPedidos(Fomito.pedidos.lista()); };
const verificarMudancasPainel = () => {
  const agora = JSON.stringify(Fomito.comandas.abertas());
  const pedidosAgora = Fomito.pedidos.lista();
  const versaoPedidos = resumoPedidos(pedidosAgora);
  if (agora === versaoComandasPainel && versaoPedidos === versaoPedidosPainel) return;

  /* Rodada nova de uma mesa. Não avisam a cozinha: a do caixa ("Acrescentar item" da Frente de caixa, já servida) e a parte
     sem cozinha (Lote 10: bebidas, já pronta para o garçom servir) */
  const rodadas = (lista) => lista.reduce((s, c) => s + c.rodadas.filter((r) => r.por !== "caixa" && !r.semCozinha).length, 0);
  const cozinhaNova = rodadas(Fomito.comandas.abertas()) > rodadas(JSON.parse(versaoComandasPainel));
  /* Revisão do lote 10: bebidas pedidas pelo QR (parte sem cozinha) não passam pela cozinha, mas alguém precisa servir */
  const chavesQr = (lista) => new Set(lista.flatMap((c) => c.rodadas.filter((r) => r.por === "qr" && r.semCozinha).map((r) => `${c.mesa}|${r.hora}`)));
  const qrAntes = chavesQr(JSON.parse(versaoComandasPainel));
  const bebidasQr = [...new Set(Fomito.comandas.abertas().filter((c) => c.rodadas.some((r) => r.por === "qr" && r.semCozinha && !qrAntes.has(`${c.mesa}|${r.hora}`))).map((c) => c.mesa))];
  if (cozinhaNova || bebidasQr.length) {
    alertas.tocarAlerta();
    toast(cozinhaNova ? "Novo pedido de mesa (QR Code)" : `${bebidasQr.map((m) => Fomito.comandas.mesaTexto(m)).join(", ")} pediu bebidas: pronto para servir`, "mesa");
  }
  /* Pedido novo do cardápio, ou o motoboy saiu / entregou */
  const antes = Object.fromEntries(JSON.parse(versaoPedidosPainel).map(([num, status]) => [num, status]));
  pedidosAgora.forEach((p) => {
    if (!antes[p.num] && p.status === "novo") avisarPedidoNovo(`Novo pedido #${p.num} de ${p.cliente}`);
    else if (antes[p.num] && antes[p.num] !== p.status && p.status === "rota") toast(`${p.motoboy} saiu com o pedido #${p.num}${p.bairro ? ` (${p.bairro})` : ""}`, "entrega");
    else if (antes[p.num] && antes[p.num] !== p.status && p.status === "concluido") {
      /* Retirada (balcão ou Frente de caixa) não tem motoboy: "retirado", com quem entregou se houver */
      toast(p.motoboy ? `Pedido #${p.num} entregue por ${p.motoboy}` : `Pedido #${p.num} retirado${p.retiradoPor ? `, entregue por ${p.retiradoPor}` : ""}`, "check");
    }
  });
  versaoComandasPainel = agora;
  versaoPedidosPainel = versaoPedidos;

  const aberta = $(".secao:not([hidden])")?.dataset.secao;
  if (aberta === "pedidos") renderPedidos();
  if (aberta === "comandas") renderComandas();
  if (aberta === "caixa") renderCaixa();
  if (aberta === "fechamentos" && !diaCaixa) conferirNovoFechamento();
  if (aberta === "dashboard") renderDashboard();
  atualizarBadge();
};
setInterval(verificarMudancasPainel, 3000);
/* O servidor avisa na hora quando algo muda (pedido novo, pronto, conta...): confere sem esperar os 3 s */
document.addEventListener("fomito:estado", verificarMudancasPainel);
