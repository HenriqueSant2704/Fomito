/* ==========================================================================
   FOMITO · PAINEL › DETALHE DO PEDIDO E LANÇAR PEDIDO
   --------------------------------------------------------------------------
   Carregado antes do painel.js (usa Fomito.pedidos, acaoDoPedido, totalPedido...).
     1. Detalhe do pedido: abre ao clicar num card do quadro
     2. Lançar pedido: entrega (por telefone), retirada ou mesa
   ========================================================================== */

const hora = (ts) => Fomito.pedidos.hora(ts);

/* ---------- 1. DETALHE DO PEDIDO ---------- */
/* "pedido" vem quando é de um dia anterior (Caixa → Fechamentos anteriores): só leitura, sem ações */
function abrirPedido(num, pedido) {
  const antigo = !!pedido;
  const p = antigo ? Fomito.pedidos.completar(pedido) : Fomito.pedidos.doNumero(num);
  const forma = Fomito.formaPag(p.pag) || { icone: "dinheiro", nome: "Pagamento" };
  const entrega = p.modo === "entrega";
  const subtotalPedido = p.itens.reduce((s, item) => s + precoItem(item), 0);
  const passo = ["novo", "preparo", "pronto", "rota", "concluido"].indexOf(p.status);
  /* [ícone, etapa, quando, já aconteceu?] */
  const etapas = [
    ["recebido", "Pedido recebido", p.criadoEm, true],
    ["chama", "Aceito e em preparo", null, passo >= 1],
    ["sino", entrega ? "Pronto · motoboys avisados" : "Pronto para retirada", p.prontoEm, passo >= 2],
    ...(entrega ? [["entrega", `Saiu para entrega${p.motoboy ? ` com ${p.motoboy}` : ""}`, p.saiuEm, passo >= 3]] : []),
    ["concluido", entrega ? "Entregue e pago" : "Retirado pelo cliente", p.entregueEm, passo >= 4],
  ];
  const acao = acaoDoPedido(p);
  const cadastro = p.telefone && Fomito.clientes.buscar(p.telefone);
  /* O servidor guarda em p.whats a última mensagem que o WhatsApp confirmou */
  const mensagens = entrega && p.whats && p.status !== "cancelado" ? [`Última mensagem enviada: ${p.whats}`] : [];
  const pagoCom = Fomito.formaPag(p.pagoCom);

  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--lado";
  camada.innerHTML = `
    <div class="folha folha--lado">
      <div class="folha__topo">
        <div class="pilha" style="gap:4px">
          <h2 class="num">Pedido #${p.num}</h2>
          <span class="linha" style="gap:6px">${tagStatus(p.status)}${seloDoPedido(p)}<span class="pequeno fraco">${antigo ? new Date(p.criadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às") : `às ${hora(p.criadoEm)}`}</span></span>
        </div>
        <button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button>
      </div>

      ${p.status === "cancelado" ? `
        <div class="ficha-bloco">
          <span class="rotulo">Cancelamento</span>
          ${motivoCancelado(p)}
          ${p.whats === "Pedido cancelado" ? `<span class="linha pequeno" style="gap:8px;color:#15803D">${icone("whatsapp", "ic--sm")}O cliente recebeu o motivo no WhatsApp</span>` : ""}
        </div>` : ""}

      <div class="ficha-bloco">
        <span class="rotulo">Cliente</span>
        <div class="entre"><span class="forte">${nomeDoCliente(p)}</span>${cadastro ? `<button class="link" data-ver-cliente="${cadastro.telefone}">Ver cadastro</button>` : ""}</div>
        ${p.telefone ? `<span class="linha pequeno suave" style="gap:8px">${icone("telefone", "ic--sm")}${p.telefone}</span>` : ""}
        ${p.endereco ? `<span class="linha pequeno suave" style="gap:8px;align-items:flex-start">${icone("pin", "ic--sm")}${p.endereco}</span>` : ""}
        ${p.ref ? `<span class="pequeno suave" style="padding-left:24px">Referência: ${p.ref}</span>` : ""}
        ${!entrega ? `<span class="linha pequeno suave" style="gap:8px">${icone("loja", "ic--sm")}Retirada</span>` : ""}
      </div>

      <div class="ficha-bloco">
        <span class="rotulo">Itens</span>
        ${p.itens.map((item) => {
          const [id, qtd] = item;
          const prod = Fomito.produto(id);
          return `
            <div class="item-pedido">
              ${prod ? Fomito.foto(prod, 40) : ""}
              <div class="pilha" style="gap:1px;flex:1;min-width:0">
                <span class="forte">${qtd}× ${item[5] || prod?.nome || "Item"}</span>
                ${Fomito.ajustesItemHtml(item, { completo: true })}
              </div>
              <span class="num">${moeda(precoItem(item))}</span>
            </div>`;
        }).join("")}
        <div class="totais">
          <div class="entre pequeno"><span class="suave">Subtotal</span><span class="num">${moeda(subtotalPedido)}</span></div>
          ${entrega ? `<div class="entre pequeno"><span class="suave">Taxa de entrega</span><span class="num">${Fomito.taxaTexto(p.taxa ?? dados.lanchonete.taxaEntrega)}</span></div>` : ""}
          <div class="entre"><span class="forte">Total</span><span class="preco">${moeda(totalPedido(p))}</span></div>
          ${p.ajustePedido && emAberto(p) ? `<div class="entre pequeno ${p.ajustePedido.tipo === "desconto" ? "texto-desconto" : "texto-amais"}"><span>${textoAjuste(p.ajustePedido)} · ${Fomito.esc(p.ajustePedido.motivo)} (${Fomito.esc(p.ajustePedido.por)})</span><span class="num">${p.ajustePedido.tipo === "desconto" ? "−" : "+"} ${moeda(p.ajustePedido.valor)}</span></div>
            <div class="entre"><span class="forte">Valor a cobrar</span><span class="preco">${moeda(Fomito.pedidos.aCobrar(p))}</span></div>` : ""}
          ${podePagamento(p) ? `<button class="btn btn--contorno btn--sm" data-pagamento="${p.num}">${icone("moeda", "ic--sm")} Pagamento</button>` : ""}
        </div>
      </div>

      <div class="ficha-bloco">
        <span class="rotulo">Pagamento</span>
        ${entrega
          ? `<span class="linha" style="gap:8px">${icone(forma.icone, "ic--sm")}${forma.nome} na entrega</span>
             ${p.pag === "dinheiro" && p.troco && !p.pagoAntecipado ? `<div class="troco-painel">Troco para <b>${moeda(p.troco)}</b> · levar <b>${moeda(p.troco - Fomito.pedidos.aCobrar(p))}</b></div>` : ""}
             ${pagoCom ? `<div class="pedido__situacao pedido__situacao--concluido">${icone("check", "ic--sm")}<span>${p.pagoAntecipado ? `Pagamento antecipado: ${escPed(p.pagoPor)}` : p.motoboy} recebeu ${p.ajusteValor ? `<b>${moeda(p.ajusteValor.cobrado)}</b> ` : ""}no ${pagoCom.nome.toLowerCase()}${p.recebido ? `: ${moeda(p.recebido)}, troco de ${moeda(p.trocoDado || 0)}` : ""}. Valor já registrado no caixa.</span></div>` : ""}
             ${Fomito.ajusteValor.detalhe(p.ajusteValor)}`
          :`<span class="linha" style="gap:8px">${icone(p.pag ? forma.icone : "usuario", "ic--sm")}${p.pag ? `${forma.nome} na retirada` : "Pagamento na retirada"}</span>
             ${pagoCom ? `<div class="pedido__situacao pedido__situacao--concluido">${icone("check", "ic--sm")}<span>Pago ${p.ajusteValor ? `<b>${moeda(p.ajusteValor.cobrado)}</b> ` : ""}no ${pagoCom.nome.toLowerCase()}${p.recebido ? `: recebido ${moeda(p.recebido)}, troco de ${moeda(p.trocoDado || 0)}` : ""}. Valor já registrado no caixa.</span></div>` : ""}
             ${Fomito.ajusteValor.detalhe(p.ajusteValor)}`}
      </div>

      <div class="ficha-bloco">
        <span class="rotulo">Andamento</span>
        <div class="andamento">
          ${etapas.map(([ic, titulo, quando, feita]) => `
            <div class="andamento__etapa ${feita ? "feita" : ""}">
              <span class="andamento__ponto">${icone(feita ? "check" : ic, "ic--sm")}</span>
              <span class="flex1">${titulo}</span><span class="pequeno fraco num">${feita && quando ? hora(quando) : "-"}</span>
            </div>`).join("")}
        </div>
      </div>

      ${mensagens.length ? `
        <div class="ficha-bloco">
          <span class="rotulo">WhatsApp enviado ao cliente</span>
          ${mensagens.map((m) => `<div class="linha pequeno" style="gap:8px;color:#15803D">${icone("whatsapp", "ic--sm")}${m}</div>`).join("")}
        </div>` : ""}

      ${antigo ? `<button class="btn btn--contorno btn--bloco" data-fechar>Fechar</button>` : `<div class="acoes-pedido">
        <button class="btn btn--contorno" data-fechar data-cupom="${p.num}">${icone("impressora", "ic--sm")} Imprimir</button>
        ${!["concluido", "cancelado"].includes(p.status) ? `<button class="btn btn--contorno" data-fechar data-cancelar-pedido="${p.num}" style="color:var(--vermelho-escuro)">Cancelar</button>` : ""}
        ${acao ? `<button class="btn btn--primario" data-fechar data-avancar="${p.num}" style="flex:1">${acao.texto}</button>` : ""}
      </div>`}
    </div>`;
  document.body.appendChild(camada);
  camada.addEventListener("click", (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) camada.remove();
    const verCliente = e.target.closest("[data-ver-cliente]");
    if (verCliente) { camada.remove(); abrirCliente(verCliente.dataset.verCliente); }
  });
}

/* ---------- Cancelar com motivo ----------
   O motivo vai para o cliente no WhatsApp ("Oi, Ana, tudo bem? Seu pedido #1042 foi cancelado. Motivo: ...")
   e fica no pedido: no painel (Concluídos e detalhe) e em Meus pedidos do cliente. */
const MOTIVOS_RAPIDOS = ["Produto esgotado", "Fora da área de entrega", "Alta demanda no momento", "Encerramento antecipado do atendimento hoje", "Pedido repetido", "Cancelamento solicitado pelo cliente"];
const ESGOTADO = "Produto esgotado";
const escPed = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

async function cancelarComMotivo(num) {
  const p = Fomito.pedidos.doNumero(num);
  const cfg = Fomito.config.ler();
  const modelo = cfg.whatsapp.modelos.cancelado;
  /* Um botão por produto do pedido: "Acabou: X-Burguer" vira "Produto esgotado: X-Burguer" */
  const produtos = [...new Set(p.itens.map((item) => nomeItem(item)))].slice(0, 4);
  const vaiNoWhats = modelo?.ativo && p.telefone;
  const previa = (motivo) => Fomito.config.montarMensagem(modelo.texto, {
    nome: String(p.cliente || "").split(" ")[0], pedido: p.num, loja: cfg.marca.nome, total: moeda(totalPedido(p)),
    motivo: escPed(String(motivo || "…").replace(/[.!\s]+$/, "")),
  });
  const aviso = !vaiNoWhats
    ? `<div class="aviso">${icone("info", "ic--sm")}<span>${p.telefone ? "A mensagem de cancelamento está desativada em Configurações → WhatsApp." : "Pedido sem celular informado: o cliente não receberá mensagem."}</span></div>`
    : !cfg.whatsapp.conectado
      ? `<div class="aviso">${icone("info", "ic--sm")}<span>O WhatsApp da loja está desconectado: o motivo será registrado no pedido, mas a mensagem não será enviada.</span></div>`
      : "";
  const r = await Fomito.dialogo({
    titulo: `Cancelar o pedido #${num}?`,
    topo: `
      ${Fomito.pedidos.pagoAntes(p) ? `<div class="aviso">${icone("info", "ic--sm")}<span>Este pedido já foi pago (${moeda(Fomito.pedidos.aCobrar(p))}). Ao cancelar, o pagamento será <b>estornado no caixa</b>. A devolução do valor ao cliente deve ser feita pela loja.</span></div>` : ""}
      <p class="suave dialogo__texto">Selecione um motivo ou informe outro.${vaiNoWhats ? ` ${escPed(String(p.cliente).split(" ")[0])} receberá a mensagem no WhatsApp.` : ""}</p>
      <div class="pilha" style="gap:6px">
        <span class="rotulo">Motivos rápidos</span>
        <div class="motivos-rapidos">
          ${MOTIVOS_RAPIDOS.map((m) => `<button type="button" class="motivo-rapido" data-motivo-rapido="${escPed(m)}">${escPed(m)}</button>`).join("")}
        </div>
        ${produtos.length ? `
          <span class="rotulo">Algum item esgotado?</span>
          <div class="motivos-rapidos">
            ${produtos.map((n) => `<button type="button" class="motivo-rapido" data-motivo-esgotado="${escPed(n)}">Esgotado: ${escPed(n)}</button>`).join("")}
          </div>` : ""}
      </div>`,
    campos: [{ id: "motivo", rotulo: "Motivo do cancelamento", tipo: "textarea", obrigatorio: true, max: 200, placeholder: "Ex.: hambúrguer esgotado hoje" }],
    confirmar: "Cancelar pedido", cancelar: "Voltar", perigo: true,
    aoDigitar: (v, camada) => {
      const bolha = camada.querySelector("[data-previa-cancelado]");
      if (bolha) bolha.innerHTML = previa(v.motivo);
      camada.querySelectorAll("[data-motivo-rapido]").forEach((b) => b.classList.toggle("ativo", b.dataset.motivoRapido === v.motivo));
      camada.querySelectorAll("[data-motivo-esgotado]").forEach((b) => b.classList.toggle("ativo", v.motivo.startsWith(ESGOTADO + ":") && v.motivo.includes(b.dataset.motivoEsgotado)));
    },
  }, (camada) => {
    /* Prévia da mensagem logo abaixo do campo, como no WhatsApp */
    const campo = camada.querySelector(".campo");
    campo.insertAdjacentHTML("afterend", `${vaiNoWhats ? `<div class="pilha previa-whats" style="gap:6px"><span class="rotulo">Mensagem para o cliente</span><div class="bolha" data-previa-cancelado>${previa("")}</div></div>` : ""}${aviso}`);
  });
  if (!r) return;
  try {
    await Fomito.pedidos.cancelar(num, r.motivo);
    pedidosSincronizados();
    renderPedidos();
    toast(`Pedido #${num} cancelado${vaiNoWhats && cfg.whatsapp.conectado ? ". Motivo enviado pelo WhatsApp" : ""}`, vaiNoWhats ? "whatsapp" : "info");
  } catch (err) { toast(err.message, "info"); }
}

/* Toque numa sugestão: preenche o motivo (e junta os itens que acabaram) */
document.addEventListener("click", (e) => {
  const rapido = e.target.closest("[data-motivo-rapido], [data-motivo-esgotado]");
  if (!rapido) return;
  const campo = rapido.closest("form").querySelector('[data-campo-dialogo="motivo"]');
  const item = rapido.dataset.motivoEsgotado;
  if (item) {
    const ja = campo.value.startsWith(ESGOTADO + ":") ? campo.value.slice(ESGOTADO.length + 1).split(",").map((x) => x.trim()).filter(Boolean) : [];
    const lista = ja.includes(item) ? ja.filter((x) => x !== item) : [...ja, item];
    campo.value = lista.length ? `${ESGOTADO}: ${lista.join(", ")}` : "";
  } else campo.value = rapido.dataset.motivoRapido;
  campo.dispatchEvent(new Event("input", { bubbles: true }));
  campo.focus();
});

document.addEventListener("click", async (e) => {
  const cancelar = e.target.closest("[data-cancelar-pedido]");
  if (cancelar) return cancelarComMotivo(Number(cancelar.dataset.cancelarPedido));
  if (e.target.closest("button, a, input, label")) return;
  const card = e.target.closest("[data-pedido]");
  if (card) abrirPedido(Number(card.dataset.pedido));
});

/* ---------- 2. LANÇAR PEDIDO (entrega, retirada ou mesa) ----------
   Os itens são LINHAS, como a sacola do cliente (Fomito.personalizar):
     • na lista de produtos, "Adicionar" põe UM item SEPARADO no pedido a cada clique
       (sem contador ali), para cada um poder ser personalizado à parte;
     • "Personalizar" fica SÓ em "Itens do pedido", no item já adicionado (Miguel, 02/12):
       tirar ingrediente, adicionais e observação daquele item;
     • em "Itens do pedido", o − / + de cada item repete a MESMA personalização dele. */
let novo = null; // rascunho do pedido sendo lançado
const P = () => Fomito.personalizar;

/* { mesa }: aberto pelo "Lançar itens" de uma mesa (Comandas → mesa): a mesma janela,
   já na mesa, sem trocar para entrega/retirada nem de mesa.
   { modo: "balcao" }: aberto pela Frente de caixa, já começa em Retirada (sem nada, começa em Entrega, como antes) */
function abrirLancarPedido({ mesa = null, modo = null } = {}) {
  /* A loja só lança pedido com o caixa de hoje aberto */
  if (!Fomito.turno.conferir({ novo: true })) return;
  if ($("#lancarPedido")) $("#lancarPedido").remove();
  novo = { mesaFixa: !!mesa, modo: mesa ? "mesa" : modo || "entrega", telefone: "", buscou: false, cliente: null, enderecoId: null, novoEnd: null, mesa: "1", nome: "", telMesa: "", telBalcao: "", cpf: "", end: { rua: "", numero: "", bairro: "" }, linhas: [], pag: Fomito.formasAtivas()[0]?.id || "dinheiro", troco: "", cat: dados.categorias[0]?.id || "", busca: "" };
  if (mesa) novo.mesa = String(mesa);
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.id = "lancarPedido";
  camada.innerHTML = `<div class="folha folha--larga"></div>`;
  document.body.appendChild(camada);
  renderLancarPedido();
  camada.addEventListener("click", cliqueLancar);
  camada.addEventListener("input", digitacaoLancar);
}

const itensNovo = () => P().paraEnviar(novo.linhas);
const totalNovo = () => novo.linhas.reduce((s, l) => s + P().preco(l), 0) + (novo.modo === "entrega" ? dados.lanchonete.taxaEntrega : 0);
/** Põe um item separado no fim do pedido (nunca soma com outro) */
const novaLinha = (l) => novo.linhas.push({ id: l.id, qtd: l.qtd || 1, extras: [...(l.extras || [])], sem: [...(l.sem || [])], obs: String(l.obs || "").trim(), ...(l.escolha ? { escolha: l.escolha } : {}), ...(l.tam ? { tam: l.tam } : {}) });

function renderLancarPedido() {
  const modos = [["entrega", "entrega", "Entrega"], ["balcao", "loja", "Retirada"], ["mesa", "mesa", "Mesa"]];
  $("#lancarPedido .folha").innerHTML = `
    <div class="folha__topo">
      ${novo.mesaFixa
        ? `<div class="pilha" style="gap:2px"><h2>Lançar itens · ${Fomito.comandas.mesaTexto(novo.mesa)}</h2><span class="pequeno suave">Selecione os itens. Eles serão enviados juntos para a cozinha, na comanda da mesa.</span></div>`
        : `<div class="pilha" style="gap:2px"><h2>Lançar pedido</h2><span class="pequeno suave">Para pedidos de entrega (por telefone), retirada na loja ou mesa.</span></div>`}
      <button class="btn-icone" data-fechar-lancar aria-label="Fechar">${icone("fechar")}</button>
    </div>
    <div class="lancar">
      <div class="lancar__coluna">
        ${novo.mesaFixa ? "" : `<nav class="filtros" style="width:100%">${modos.map(([id, ic, nome]) => `<button class="filtro ${novo.modo === id ? "ativo" : ""}" data-modo-novo="${id}" style="flex:1;justify-content:center">${icone(ic, "ic--sm")}${nome}</button>`).join("")}</nav>`}
        ${blocoClienteNovo()}
        ${novo.modo === "entrega" ? `
          <div class="campo"><label for="nPag">Pagamento na entrega</label>
            <select id="nPag" class="input">${Fomito.formasAtivas().map((f) => `<option value="${f.id}" ${f.id === novo.pag ? "selected" : ""}>${f.nome}</option>`).join("")}</select></div>
          ${novo.pag === "dinheiro" ? `<div class="campo"><label for="nTroco">Troco para quanto?</label><div class="campo-moeda"><span>R$</span><input id="nTroco" class="input" inputmode="decimal" placeholder="Sem troco" value="${novo.troco}"></div></div>` : ""}` : ""}
      </div>

      <div class="lancar__coluna">
        <div class="entre"><nav class="filtros">${dados.categorias.map((c) => `<button class="filtro ${novo.cat === c.id ? "ativo" : ""}" data-cat-novo="${c.id}">${c.nome}</button>`).join("")}</nav></div>
        <label class="busca-painel" style="width:100%">${icone("busca", "ic--sm")}<input id="nBusca" placeholder="Buscar produto" value="${novo.busca}"></label>
        <div class="seletor-produtos" id="seletorProdutos">${seletorProdutos()}</div>
      </div>

      <!-- Itens do pedido: no computador ficam à esquerda, embaixo do cliente (produtos e itens à vista juntos) -->
      <div class="pilha lancar__itens" style="gap:6px" id="itensNovo">${itensDoNovo()}</div>
    </div>
    <div class="lancar__rodape" id="rodapeLancar">${rodapeLancar()}</div>`;
}

const escNovo = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
function blocoClienteNovo() {
  if (novo.modo === "mesa") {
    /* Mesa sem comanda: o nome é obrigatório e o celular, opcional. Ficam só na comanda (não fazem cadastro). */
    const aberta = Fomito.comandas.daMesa(novo.mesa);
    const esc = (t) => String(t || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
    return `
    <div id="blocoMesaNovo">
    <div class="duas-campos">
      ${novo.mesaFixa ? `<div class="campo"><label>Mesa</label><div class="input" style="display:flex;align-items:center">${esc(novo.mesa)}</div></div>`
        : `<div class="campo"><label for="nMesa">Mesa</label><select id="nMesa" class="input">${Array.from({ length: Fomito.comandas.totalMesas() }, (_, i) => `<option ${String(i + 1) === novo.mesa ? "selected" : ""}>${i + 1}</option>`).join("")}</select></div>`}
      ${aberta?.nome ? `<div class="campo"><label>Comanda</label><div class="input" style="display:flex;align-items:center">${esc(aberta.nome)}</div></div>`
        : `<div class="campo"><label for="nNome">Nome do cliente</label><input id="nNome" class="input" maxlength="60" placeholder="Ex.: Lucas" value="${esc(novo.nome)}"></div>`}
    </div>
    ${aberta?.nome ? `<span class="pequeno fraco">A mesa já possui comanda aberta. Os itens serão incluídos nela.</span>`
      : `<div class="campo"><label for="nTelMesa">Celular <span class="fraco">(opcional)</span></label><input id="nTelMesa" class="input" inputmode="tel" placeholder="(17) 90000-0000" value="${esc(novo.telMesa)}"><span class="pequeno fraco">Para contato com o cliente, se necessário. Não gera cadastro.</span></div>`}
    </div>`;
  }
  if (novo.modo === "balcao") return `
    <div class="duas-campos">
      <div class="campo"><label for="nNome">Nome de quem fará a retirada</label><input id="nNome" class="input" value="${escNovo(novo.nome)}" placeholder="Ex.: Marcos"></div>
      <div class="campo"><label for="nTelBalcao">Celular <span class="fraco">(opcional)</span></label><input id="nTelBalcao" class="input" inputmode="tel" placeholder="(17) 90000-0000" value="${escNovo(novo.telBalcao)}"></div>
    </div>
    <span class="pequeno fraco">O celular é usado para contato, se necessário. Com o WhatsApp da loja conectado, o cliente também recebe os avisos do pedido (por exemplo, quando estiver pronto). Não gera cadastro.</span>`;

  const c = novo.cliente;
  return `
    <div class="campo"><label for="nTel">Telefone do cliente</label>
      <div class="busca-tel-painel"><input id="nTel" class="input" inputmode="tel" placeholder="(11) 90000-0000" value="${Fomito.clientes.formatarTelefone(novo.telefone)}"><button class="btn btn--secundario" data-buscar-novo>Buscar</button></div>
    </div>
    ${novo.buscou && c ? `
      <div class="cliente-achado">${icone("check", "ic--sm")}<span><b>${c.nome}</b> · ${Fomito.clientes.buscar(c.telefone)?.pedidos ?? 0} pedidos anteriores</span></div>
      <div class="pilha" style="gap:6px">
        ${c.enderecos.map((e) => `
          <button class="opcao ${e.id === novo.enderecoId && !novo.novoEnd ? "ativa" : ""}" data-end-novo="${e.id}">
            <span class="opcao__texto"><span class="opcao__titulo">${escNovo(e.apelido)}</span><span class="opcao__sub">${escNovo(Fomito.clientes.textoEndereco(e))}${e.ref ? ` · Ref.: ${escNovo(e.ref)}` : ""}</span></span><span class="opcao__radio"></span>
          </button>`).join("")}
        ${novo.novoEnd ? formNovoEndereco(c) : `<button class="btn btn--contorno novo-endereco-btn" data-abrir-novo-end>${icone("mais", "ic--sm")} Novo endereço</button>`}
      </div>` : ""}
    ${novo.buscou && !c ? `
      <div class="aviso">${icone("info", "ic--sm")}<span>Telefone sem cadastro. Preencha os dados para cadastrar o cliente.</span></div>
      <div class="campo"><label for="nNome">Nome</label><input id="nNome" class="input" value="${escNovo(novo.nome)}"></div>
      <div class="duas-campos"><div class="campo"><label for="nRua">Rua</label><input id="nRua" class="input" placeholder="Ex.: Rua das Flores" value="${escNovo(novo.end.rua)}"></div><div class="campo"><label for="nNumero">Número</label><input id="nNumero" class="input" inputmode="numeric" placeholder="120" value="${escNovo(novo.end.numero)}"></div></div>
      <div class="duas-campos"><div class="campo"><label for="nBairro">Bairro</label><input id="nBairro" class="input" value="${escNovo(novo.end.bairro)}"></div><div class="campo"><label for="nCpf">CPF <span class="fraco">(opcional)</span></label><input id="nCpf" class="input" inputmode="numeric" data-mascara="cpf" maxlength="14" placeholder="000.000.000-00" value="${escNovo(novo.cpf)}"></div></div>` : ""}`;
}

/* Novo endereço para um cliente que já tem cadastro (ex.: hoje ele quer receber no trabalho).
   Fica salvo na conta do cliente (aparece também no app dele) e já vem marcado para este pedido. */
const NOMES_ENDERECO = ["Trabalho", "Casa", "Casa de parente", "Outro"];
function formNovoEndereco(c) {
  const n = novo.novoEnd;
  const semNenhum = !c.enderecos.length;
  return `
    <div class="novo-endereco" id="formNovoEnd">
      <div class="novo-endereco__topo">
        <span class="forte">${semNenhum ? "Endereço de entrega" : "Novo endereço"}</span>
        <span class="pequeno suave">${semNenhum ? "Este cliente ainda não possui endereço salvo." : "Para entrega em outro local."} O endereço será salvo no cadastro do cliente e usado neste pedido.</span>
      </div>
      <div class="campo"><label for="neApelido">Nome do endereço</label>
        <input id="neApelido" class="input" maxlength="30" placeholder="Ex.: Trabalho" value="${escNovo(n.apelido)}">
        <div class="motivos-rapidos" style="margin-top:2px">${NOMES_ENDERECO.map((a) => `<button type="button" class="${a === n.apelido.trim() ? "ativo" : ""}" data-apelido-novo="${a}">${a}</button>`).join("")}</div>
      </div>
      <div class="duas-campos novo-endereco__rua"><div class="campo"><label for="neRua">Rua</label><input id="neRua" class="input" maxlength="120" placeholder="Ex.: Rua das Flores" value="${escNovo(n.rua)}"></div><div class="campo"><label for="neNumero">Número</label><input id="neNumero" class="input" inputmode="numeric" maxlength="12" placeholder="120" value="${escNovo(n.numero)}"></div></div>
      <div class="duas-campos"><div class="campo"><label for="neBairro">Bairro</label><input id="neBairro" class="input" maxlength="60" placeholder="Ex.: Centro" value="${escNovo(n.bairro)}"></div><div class="campo"><label for="neCompl">Complemento <span class="fraco">(opcional)</span></label><input id="neCompl" class="input" maxlength="60" placeholder="Ex.: Sala 3, fundos" value="${escNovo(n.compl)}"></div></div>
      <div class="campo"><label for="neRef">Ponto de referência <span class="fraco">(opcional)</span></label><input id="neRef" class="input" maxlength="120" placeholder="Ex.: ao lado da farmácia" value="${escNovo(n.ref)}"></div>
      <div class="novo-endereco__acoes">
        ${semNenhum ? "" : `<button class="btn btn--contorno btn--sm" data-cancelar-novo-end>Cancelar</button>`}
        <button class="btn btn--primario btn--sm" data-salvar-novo-end>${icone("check", "ic--sm")} Salvar endereço</button>
      </div>
    </div>`;
}

/* Salva o novo endereço na conta do cliente e marca para o pedido. Retorna false se faltou algo. */
async function salvarNovoEndereco() {
  const n = novo.novoEnd;
  const end = { apelido: n.apelido.trim() || "Outro", rua: n.rua.trim(), numero: n.numero.trim(), bairro: n.bairro.trim(), compl: n.compl.trim(), ref: n.ref.trim() };
  if (!end.rua || !end.numero || !end.bairro) { toast("Preencha a rua, o número e o bairro do novo endereço", "info"); return false; }
  const botao = $("[data-salvar-novo-end]");
  if (botao) botao.disabled = true;
  try {
    const r = await Fomito.clientes.adicionarEndereco(novo.cliente.telefone, end);
    novo.cliente = { ...novo.cliente, ...r };
    novo.enderecoId = r.enderecoId;
    novo.novoEnd = null;
    toast(`Endereço "${end.apelido}" salvo no cadastro de ${novo.cliente.nome}`, "check");
    return true;
  } catch (err) {
    toast(err.message, "info");
    if (botao) botao.disabled = false;
    return false;
  }
}

function seletorProdutos() {
  const termo = Fomito.paraBusca(novo.busca);
  return dados.produtos
    .filter((p) => !p.esgotado && (termo ? Fomito.paraBusca(`${p.nome} ${p.desc || ""}`).includes(termo) : p.cat === novo.cat))
    .map((p) => {
      /* Só mostra quantos já estão no pedido; quem mexe na quantidade é a lista "Itens do pedido" */
      const noPedido = novo.linhas.filter((l) => l.id === p.id).reduce((s, l) => s + l.qtd, 0);
      /* Com tamanhos (ex.: suco 300 ml / 1 litro): um botão por tamanho, já com o preço dele */
      const tamanhos = Fomito.escolheTamanho(p) ? Fomito.tamanhosDo(p) : [];
      return `
        <div class="produto-seletor ${noPedido ? "ativo" : ""} ${tamanhos.length ? "produto-seletor--tamanhos" : ""}">
          ${Fomito.foto(p, 40)}
          <div class="pilha" style="gap:0;flex:1;min-width:0"><span class="forte">${p.nome}</span>
            <span class="pequeno suave">${Fomito.temTamanhos(p) && !tamanhos.length ? `${Fomito.textoTamanhos(p)} · ` : ""}${Fomito.precoVitrine(p)}${noPedido ? ` · <span class="personalizados">${noPedido} no pedido</span>` : ""}</span></div>
          ${tamanhos.length ? "" : `<div class="produto-seletor__acoes"><button class="btn btn--contorno btn--sm" data-adicionar-novo="${p.id}" title="Cada clique adiciona mais um item ao pedido">${icone("mais", "ic--sm")} Adicionar</button></div>`}
          ${tamanhos.length ? `<div class="produto-seletor__tamanhos">${tamanhos.map((t) => `
            <button class="btn btn--contorno btn--sm" data-adicionar-novo="${p.id}" data-tam="${t.id}" title="Cada clique adiciona mais um ${Fomito.nomeComTamanho(p, t.id)} ao pedido">${icone("mais", "ic--sm")} ${Fomito.nomeTamanho(t)} <span class="num suave">${moeda(t.preco)}</span></button>`).join("")}</div>` : ""}
        </div>`;
    }).join("") || `<p class="pequeno fraco" style="padding:16px 0;text-align:center">Nenhum produto encontrado.</p>`;
}

/* Itens do pedido: cada item com a foto, o que foi mudado, o preço e − / +.
   O mesmo lanche pode estar em vários itens; o + repete a personalização daquele item. */
function itensDoNovo() {
  if (!novo.linhas.length) return `<span class="rotulo">Itens do pedido</span><p class="pequeno fraco itens-novo__vazio">Clique em <b>Adicionar</b> nos produtos: cada clique inclui um item aqui. Para retirar ingredientes, incluir adicionais ou registrar uma observação, clique em <b>Personalizar</b> no item.</p>`;
  return `
    <span class="rotulo">Itens do pedido</span>
    <div class="itens-novo">
      ${novo.linhas.map((l, i) => `
        <div class="item-novo" data-item-novo="${i}">
          ${Fomito.foto(Fomito.comFotoDoTamanho(Fomito.produto(l.id), l.tam), 44)}
          <div class="pilha" style="gap:0;flex:1;min-width:0">
            <span class="forte">${Fomito.nomeComTamanho(Fomito.produto(l.id), l.tam)}</span>
            ${Fomito.ajustesItemHtml(l, { completo: true })}
            <button class="link pequeno" data-editar-linha="${i}" style="align-self:flex-start;margin-top:2px">${P().simples(l) ? "Personalizar" : "Editar"}</button>
          </div>
          <div class="pilha" style="gap:6px;align-items:flex-end">
            <span class="num forte">${moeda(P().preco(l))}</span>
            <div class="qtd qtd--sm"><button data-linha-qtd="${i},-1" aria-label="${l.qtd === 1 ? "Remover item" : "Diminuir quantidade"}">${icone(l.qtd === 1 ? "lixo" : "menos", "ic--sm")}</button><span>${l.qtd}</span><button data-linha-qtd="${i},1" aria-label="Aumentar quantidade">${icone("mais", "ic--sm")}</button></div>
          </div>
        </div>`).join("")}
    </div>`;
}

/* Redesenha só a lista, os itens e o rodapé (não perde o que foi digitado nos campos
   nem a rolagem das listas). "mostrar": índice do item que acabou de entrar, para rolar até ele. */
function atualizarItensNovo(mostrar = null) {
  const rolProdutos = $("#seletorProdutos").scrollTop;
  const rolItens = $("#itensNovo .itens-novo")?.scrollTop || 0;
  $("#seletorProdutos").innerHTML = seletorProdutos();
  $("#seletorProdutos").scrollTop = rolProdutos;
  $("#itensNovo").innerHTML = itensDoNovo();
  const lista = $("#itensNovo .itens-novo");
  if (lista) lista.scrollTop = rolItens;
  $("#rodapeLancar").innerHTML = rodapeLancar();
  const item = mostrar != null && $(`#itensNovo [data-item-novo="${mostrar}"]`);
  if (item && lista) {
    const r = item.getBoundingClientRect(), caixa = lista.getBoundingClientRect();
    if (r.bottom > caixa.bottom) lista.scrollTop += r.bottom - caixa.bottom + 4;
    else if (r.top < caixa.top) lista.scrollTop -= caixa.top - r.top + 4;
    item.classList.add("item-novo--chegou");
  }
}

/* Personalizar: item novo (produto) ou editar um item que já está no pedido.
   Editar muda só aquele item, no mesmo lugar (não junta com outro igual). */
async function personalizarNovo({ id, indice = null, tam = null }) {
  const atual = indice != null ? novo.linhas[indice] : tam ? { qtd: 1, tam } : null; // tam: tocou num tamanho e ainda falta escolher (ex.: o espeto)
  const r = await P().abrir(indice != null ? atual.id : id, atual);
  if (!r || !novo || !$("#lancarPedido")) return;
  if (indice != null) novo.linhas[indice] = r;
  else novaLinha(r);
  atualizarItensNovo(indice != null ? null : novo.linhas.length - 1);
}

function rodapeLancar() {
  const itens = itensNovo();
  return `
    <div class="pilha" style="gap:2px;flex:1;min-width:0">
      <span class="pequeno suave corta">${itens.length ? resumoNovo() : "Nenhum item adicionado"}</span>
      <span class="linha" style="gap:8px"><span class="forte">Total</span><span class="preco">${moeda(totalNovo())}</span>${novo.modo === "entrega" ? `<span class="pequeno fraco">${dados.lanchonete.taxaEntrega > 0 ? `com taxa de ${moeda(dados.lanchonete.taxaEntrega)}` : "sem taxa de entrega"}</span>` : ""}</span>
    </div>
    <button class="btn btn--primario" data-confirmar-novo ${itens.length ? "" : "disabled"}>${icone("check", "ic--sm")} ${novo.mesaFixa ? "Enviar para a cozinha" : "Lançar pedido"}</button>`;
}

/** Resumo do rodapé por produto: "3× X-Burger, 1× Coca" (mesmo com itens separados) */
function resumoNovo() {
  const porProduto = new Map(); // por produto e tamanho: "2× Suco de laranja 300 ml"
  novo.linhas.forEach((l) => { const nome = Fomito.nomeComTamanho(Fomito.produto(l.id), l.tam); porProduto.set(nome, (porProduto.get(nome) || 0) + l.qtd); });
  return [...porProduto].map(([nome, q]) => `${q}× ${nome}`).join(", ");
}

const END_VAZIO = { apelido: "", rua: "", numero: "", bairro: "", compl: "", ref: "" };
async function buscarClienteNovo() {
  novo.telefone = Fomito.clientes.soDigitos($("#nTel").value);
  if (!Fomito.clientes.telefoneValido(novo.telefone)) return toast("Digite o telefone com DDD", "info");
  novo.cliente = await Fomito.clientes.buscarRemoto(novo.telefone);
  novo.buscou = true;
  novo.enderecoId = novo.cliente?.enderecos[0]?.id ?? null;
  /* Cadastro sem endereço (feito pela mesa ou pelo menu Clientes): o formulário já abre */
  novo.novoEnd = novo.cliente && !novo.cliente.enderecos.length ? { ...END_VAZIO } : null;
  renderLancarPedido();
}

async function confirmarNovo() {
  const base = { itens: itensNovo() };
  if (novo.modo === "entrega") {
    if (!novo.buscou) return toast("Busque o cliente pelo telefone", "info");
    let c = novo.cliente;
    if (!c) {
      const nome = $("#nNome").value.trim(), rua = $("#nRua").value.trim(), numero = $("#nNumero").value.trim(), bairro = $("#nBairro").value.trim();
      const cpf = $("#nCpf").value.replace(/\D/g, "");
      if (!nome || !rua || !numero || !bairro) return toast("Preencha o nome, a rua, o número e o bairro do cliente", "info");
      if (cpf && cpf.length !== 11) return toast("O CPF deve ter 11 dígitos. Confira o número ou deixe o campo em branco (é opcional).", "info");
      c = await Fomito.clientes.cadastrar({ telefone: novo.telefone, nome, cpf, endereco: { apelido: "Casa", rua, numero, bairro, compl: "", ref: "" } });
      novo.cliente = c;
      novo.enderecoId = c.enderecoId;
    }
    /* Preencheu o novo endereço e foi direto em "Lançar pedido": salva antes */
    if (novo.novoEnd) {
      if (!(await salvarNovoEndereco())) return;
      c = novo.cliente;
      renderLancarPedido();
    }
    const e = c.enderecos.find((x) => x.id === novo.enderecoId);
    if (!e) return toast("Escolha o endereço de entrega", "info");
    const troco = Fomito.valor(novo.troco) || null;
    Object.assign(base, { cliente: c.nome, modo: "entrega", telefone: Fomito.clientes.formatarTelefone(c.telefone), rua: e.rua, numero: e.numero, compl: e.compl, bairro: e.bairro, ref: e.ref, pag: novo.pag, troco });
  } else if (novo.modo === "mesa") {
    /* Mesa não vira pedido solto: entra na comanda da mesa */
    const aberta = Fomito.comandas.daMesa(novo.mesa);
    const tel = String(novo.telMesa || "").replace(/\D/g, "");
    if (!aberta?.nome && novo.nome.trim().length < 2) return toast("Informe o nome do cliente para abrir a comanda", "info");
    if (tel && ![10, 11].includes(tel.length)) return toast("Celular inválido. Informe o DDD e o número ou deixe o campo em branco", "info");
    /* Comanda aberta pelo cliente: o atendente pergunta a palavra-chave a ele antes de lançar */
    if (aberta?.palavraTrancada && !(await Fomito.comandas.liberarEquipe(novo.mesa))) return;
    await Fomito.comandas.lancar(novo.mesa, itensNovo(), aberta?.nome ? {} : { nome: novo.nome.trim(), telefone: tel });
    $("#lancarPedido").remove();
    renderPedidos();
    return toast(`Itens lançados na comanda da ${Fomito.comandas.mesaTexto(novo.mesa)}`, "mesa");
  } else {
    const tel = String(novo.telBalcao || "").replace(/\D/g, "");
    if (tel && ![10, 11].includes(tel.length)) return toast("Celular inválido. Informe o DDD e o número ou deixe o campo em branco", "info");
    Object.assign(base, { cliente: novo.nome.trim() || "Retirada", modo: "local", pag: null, ...(tel ? { telefone: tel } : {}) });
  }
  const { num } = await Fomito.pedidos.criar({ ...base, painel: true });
  pedidosSincronizados();
  $("#lancarPedido").remove();
  renderPedidos();
  toast(`Pedido #${num} lançado em Novos`, "check");
}

function cliqueLancar(e) {
  const alvo = (sel) => e.target.closest(sel);
  if (e.target.id === "lancarPedido" || alvo("[data-fechar-lancar]")) return $("#lancarPedido").remove();
  if (alvo("[data-modo-novo]")) { novo.modo = alvo("[data-modo-novo]").dataset.modoNovo; return renderLancarPedido(); }
  if (alvo("[data-buscar-novo]")) return buscarClienteNovo();
  if (alvo("[data-end-novo]")) {
    novo.enderecoId = Number(alvo("[data-end-novo]").dataset.endNovo);
    /* Escolheu um endereço salvo: fecha o novo (se ainda estiver vazio) */
    if (novo.novoEnd && !Object.values(novo.novoEnd).some((v) => v.trim())) novo.novoEnd = null;
    return renderLancarPedido();
  }
  if (alvo("[data-abrir-novo-end]")) {
    novo.novoEnd = { ...END_VAZIO };
    renderLancarPedido();
    $("#formNovoEnd")?.scrollIntoView({ block: "nearest", behavior: "smooth" }); // o quadro aparece inteiro, sem ficar atrás do rodapé
    return $("#neApelido")?.focus({ preventScroll: true });
  }
  if (alvo("[data-cancelar-novo-end]")) { novo.novoEnd = null; return renderLancarPedido(); }
  if (alvo("[data-apelido-novo]")) {
    novo.novoEnd.apelido = alvo("[data-apelido-novo]").dataset.apelidoNovo;
    $("#neApelido").value = novo.novoEnd.apelido;
    document.querySelectorAll("[data-apelido-novo]").forEach((b) => b.classList.toggle("ativo", b.dataset.apelidoNovo === novo.novoEnd.apelido));
    return $("#neRua").focus();
  }
  if (alvo("[data-salvar-novo-end]")) return salvarNovoEndereco().then((ok) => ok && renderLancarPedido());
  if (alvo("[data-cat-novo]")) { novo.cat = alvo("[data-cat-novo]").dataset.catNovo; novo.busca = ""; return renderLancarPedido(); }
  if (alvo("[data-adicionar-novo]")) {
    const id = Number(alvo("[data-adicionar-novo]").dataset.adicionarNovo);
    const tam = alvo("[data-adicionar-novo]").dataset.tam || null; // botão do tamanho (ex.: suco 300 ml)
    const p = Fomito.produto(id);
    if (Fomito.temEscolha(p) || (!tam && Fomito.escolheTamanho(p))) return personalizarNovo({ id, tam }); // ex.: jantinha: escolher o espeto
    novaLinha({ id, qtd: 1, ...(tam ? { tam } : {}) });
    return atualizarItensNovo(novo.linhas.length - 1);
  }
  if (alvo("[data-linha-qtd]")) {
    const [i, passo] = alvo("[data-linha-qtd]").dataset.linhaQtd.split(",").map(Number);
    P().mudarQtd(novo.linhas, i, passo);
    return atualizarItensNovo();
  }
  if (alvo("[data-editar-linha]")) return personalizarNovo({ indice: Number(alvo("[data-editar-linha]").dataset.editarLinha) });
  if (alvo("[data-confirmar-novo]")) return confirmarNovo();
}

function digitacaoLancar(e) {
  const t = e.target;
  if (t.id === "nTel") t.value = Fomito.clientes.formatarTelefone(t.value);
  if (t.id === "nNome") novo.nome = t.value;
  if (t.id === "nTelMesa") novo.telMesa = t.value;
  if (t.id === "nTelBalcao") novo.telBalcao = t.value;
  /* Cliente novo da entrega: guarda o que foi digitado (trocar o pagamento redesenha a janela) */
  if (t.id === "nCpf") novo.cpf = t.value;
  if (t.id === "nRua") novo.end.rua = t.value;
  if (t.id === "nNumero") novo.end.numero = t.value;
  if (t.id === "nBairro") novo.end.bairro = t.value;
  /* Novo endereço de cliente com cadastro */
  const campoNovoEnd = { neApelido: "apelido", neRua: "rua", neNumero: "numero", neBairro: "bairro", neCompl: "compl", neRef: "ref" }[t.id];
  if (campoNovoEnd && novo.novoEnd) {
    novo.novoEnd[campoNovoEnd] = t.value;
    if (campoNovoEnd === "apelido") document.querySelectorAll("[data-apelido-novo]").forEach((b) => b.classList.toggle("ativo", b.dataset.apelidoNovo === t.value.trim()));
  }
  if (t.id === "nMesa") {
    novo.mesa = t.value;
    const bloco = $("#blocoMesaNovo");
    if (bloco) { bloco.outerHTML = blocoClienteNovo(); }
  }
  if (t.id === "nTroco") novo.troco = t.value;
  if (t.id === "nPag") { novo.pag = t.value; renderLancarPedido(); }
  if (t.id === "nBusca") { novo.busca = t.value; $("#seletorProdutos").innerHTML = seletorProdutos(); }
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.id === "nTel") buscarClienteNovo();
});
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-lancar-pedido]")) abrirLancarPedido();
});

/* Esc fecha o painel lateral ou a janela de lançar pedido */
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  const aberta = [...document.querySelectorAll(".sobreposicao--lado, #lancarPedido")].pop();
  if (!aberta) return;
  aberta.remove();
  e.preventDefault(); // a janela da mesa (atrás) continua aberta
});
