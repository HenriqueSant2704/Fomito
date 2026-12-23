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
  /* Sem valores (perfil Cozinha, 07/12): os itens, as observações e o andamento, sem preço, total nem o bloco Pagamento */
  const valores = veValores();
  const subtotalPedido = valores ? p.itens.reduce((s, item) => s + precoItem(item), 0) : 0;
  const passo = ["novo", "preparo", "pronto", "rota", "concluido"].indexOf(p.status);
  /* [ícone, etapa, quando, já aconteceu?] */
  const frenteCaixa = p.origem === "frente"; // venda direta da Frente de caixa (Etapa 3): já nasce concluída
  const etapas = frenteCaixa ? [["loja", `Venda na Frente de caixa${p.vendidoPor ? ` por ${escPed(p.vendidoPor)}` : ""}`, p.criadoEm, passo >= 4]] : [
    ["recebido", "Pedido recebido", p.criadoEm, true],
    /* Lote 10: pedido só com itens sem cozinha, aceito já pronto: "Aceito · pronto", sem "em preparo" */
    ...(p.semCozinha
      ? [["sino", entrega ? "Aceito · pronto · motoboys avisados" : "Aceito · pronto para retirada", p.prontoEm, passo >= 2]]
      : [["chama", "Aceito e em preparo", null, passo >= 1], ["sino", entrega ? "Pronto · motoboys avisados" : "Pronto para retirada", p.prontoEm, passo >= 2]]),
    ...(entrega ? [["entrega", `Saiu para entrega${p.motoboy ? ` com ${p.motoboy}` : ""}`, p.saiuEm, passo >= 3]] : []),
    ["concluido", entrega ? "Entregue e pago" : "Retirado pelo cliente", p.entregueEm, passo >= 4],
  ];
  const acao = acaoDoPedido(p);
  const cadastro = p.telefone && Fomito.clientes.buscar(p.telefone);
  /* O servidor guarda em p.whats a última mensagem e, desde 10/12, em p.whatsSit se ela chegou ao cliente (whatsErro: o motivo de não chegar) */
  /* 12/12 (decisão do Miguel): o andamento vai por notificação (push), não pelo WhatsApp. Pedido antigo que ainda
     guarda a última mensagem não mostra mais o bloco (volta se MOSTRAR_MENSAGENS_PEDIDO for religado em painel.js) */
  const mensagens = MOSTRAR_MENSAGENS_PEDIDO && p.whats && p.status !== "cancelado" ? [textoWhatsPedido(p)] : [];
  /* Venda da Frente de caixa (revisão da Etapa 3): "Desfazer venda" também no detalhe. Com o dia da venda já fechado,
     a janela pede "Devolver de" e a devolução entra no caixa de hoje (decisão do dono, 06/12). Convênio: página Convênios. */
  const desfazerFrente = pode("pagamentos.corrigir") && frenteCaixa && p.status === "concluido" && p.pag !== "convenio" && Fomito.caixa.aberto()
    ? `<button class="btn btn--contorno btn--perigo-texto" data-fechar data-desfazer-frente="${p.num}">Desfazer venda</button>` : "";

  /* Mesclar pedidos (11/12): só aparece quando há outro pedido em aberto que pode entrar neste */
  const candidatos = antigo ? { mesmo: [], semCelular: [] } : candidatosMesclar(p);
  const mesclavel = candidatos.mesmo.length + candidatos.semCelular.length > 0;

  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--lado";
  camada.innerHTML = `
    <div class="folha folha--lado">
      <div class="folha__topo">
        <div class="pilha gap-4">
          <h2 class="num">Pedido #${p.num}</h2>
          <span class="linha gap-6">${tagStatus(p.status, p.modo)}${seloDoPedido(p)}<span class="pequeno fraco">${antigo ? new Date(p.criadoEm).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).replace(",", " às") : `às ${hora(p.criadoEm)}`}</span></span>
        </div>
        <button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button>
      </div>

      ${p.status === "cancelado" ? `
        <div class="ficha-bloco">
          <span class="rotulo">${p.juntadoNo ? "Pedido mesclado" : "Cancelamento"}</span>
          ${motivoCancelado(p)}
          ${MOSTRAR_MENSAGENS_PEDIDO && p.whats === "Pedido cancelado" ? `<span class="linha pequeno texto-verde gap-8">${icone("whatsapp", "ic--sm")}O cliente recebeu o motivo no WhatsApp</span>` : ""}
        </div>` : ""}

      <div class="ficha-bloco">
        <span class="rotulo">Cliente</span>
        <div class="entre"><span class="forte">${nomeDoCliente(p)}</span>${cadastro ? `<button class="link" data-ver-cliente="${cadastro.telefone}">Ver cadastro</button>` : ""}</div>
        ${p.telefone ? `<span class="linha pequeno suave gap-8">${icone("telefone", "ic--sm")}${p.telefone}</span>` : ""}
        ${p.endereco ? `<span class="linha pequeno suave gap-8 alinha-topo">${icone("pin", "ic--sm")}${p.endereco}</span>` : ""}
        ${p.ref ? `<span class="pequeno suave" style="padding-left:24px">Referência: ${p.ref}</span>` : ""}
        ${!entrega ? `<span class="linha pequeno suave gap-8">${icone(frenteCaixa ? "registradora" : "loja", "ic--sm")}${frenteCaixa ? "Frente de caixa" : "Retirada"}</span>` : ""}
      </div>

      <div class="ficha-bloco">
        <span class="rotulo">Itens</span>
        ${p.itens.map((item) => {
          const [id, qtd] = item;
          const prod = Fomito.produto(id);
          return `
            <div class="item-pedido">
              ${prod ? Fomito.foto(prod, 40) : ""}
              <div class="pilha flex-1 min-0" style="gap:1px">
                <span class="forte">${qtd}× ${item[5] || prod?.nome || "Item"}</span>
                ${Fomito.ajustesItemHtml(item, { completo: true, semValores: !valores })}
              </div>
              ${valores ? `<span class="num">${moeda(precoItem(item))}</span>` : ""}
            </div>`;
        }).join("")}
        ${valores ? `<div class="totais">
          <div class="entre pequeno"><span class="suave">Subtotal</span><span class="num">${moeda(subtotalPedido)}</span></div>
          ${entrega ? `<div class="entre pequeno"><span class="suave">Taxa de entrega</span><span class="num">${Fomito.taxaTexto(p.taxa ?? dados.lanchonete.taxaEntrega)}</span></div>` : ""}
          <div class="entre"><span class="forte">Total</span><span class="preco">${moeda(totalPedido(p))}</span></div>
          ${p.ajustePedido && emAberto(p) ? `<div class="entre pequeno ${p.ajustePedido.tipo === "desconto" ? "texto-desconto" : "texto-amais"}"><span>${textoAjuste(p.ajustePedido)} · ${Fomito.esc(p.ajustePedido.motivo)} (${Fomito.esc(p.ajustePedido.por)})</span><span class="num">${p.ajustePedido.tipo === "desconto" ? "−" : "+"} ${moeda(p.ajustePedido.valor)}</span></div>
            <div class="entre"><span class="forte">Valor a cobrar</span><span class="preco">${moeda(Fomito.pedidos.aCobrar(p))}</span></div>` : ""}
          ${Fomito.pedidos.parteAberta(p) > 0 ? `<div class="entre pequeno texto-verde"><span>Já pago antes</span><span class="num">− ${moeda(Fomito.pedidos.parteAberta(p))}</span></div>
            <div class="entre"><span class="forte">Falta cobrar</span><span class="preco">${moeda(Fomito.pedidos.aReceber(p))}</span></div>` : ""}
          ${podePagamento(p) ? `<button class="btn btn--contorno btn--sm" data-pagamento="${p.num}">${icone("moeda", "ic--sm")} Pagamento</button>` : ""}
        </div>` : ""}
        ${p.editadoEm ? avisoEditado(p) : ""}
        ${p.juntados?.length ? avisoJuntados(p) : ""}
      </div>

      ${valores ? `<div class="ficha-bloco">
        <span class="rotulo">Pagamento</span>
        ${p.pagoAntes ? blocoPagoAntes(p) : `${Fomito.pedidos.parteAberta(p) > 0 ? blocoParteAntes(p) : ""}${entrega
          ? `<span class="linha gap-8">${icone(forma.icone, "ic--sm")}${forma.nome} na entrega</span>
             ${p.pag === "dinheiro" && p.troco && !p.pagoAntecipado ? `<div class="troco-painel">Troco para <b>${moeda(p.troco)}</b> · levar <b>${moeda(p.troco - Fomito.pedidos.aCobrar(p))}</b></div>` : ""}
             ${p.pagoCom ? caixaPago(p, p.pag === "convenio" ? "No convênio · o cliente paga no fechamento" : "Pago na entrega", p.pag === "convenio" ? "" : p.pagoAntecipado ? `Recebido por ${escPed(p.pagoPor)}` : p.motoboy ? `${parteAntesTexto(p)}${p.adiantado ? "O resto recebido" : "Recebido"} por ${escPed(p.motoboy)}` : "") : ""}
             ${Fomito.ajusteValor.detalhe(p.ajusteValor)}`
          : p.pagamentos?.length ? blocoFormasPagas(p)
          :`<span class="linha gap-8">${icone(p.pag ? forma.icone : "usuario", "ic--sm")}${p.pag ? `${forma.nome} na retirada` : "Pagamento na retirada"}</span>
             ${p.pagoCom ? caixaPago(p, p.pag === "convenio" ? "No convênio · o cliente paga no fechamento" : "Pago na retirada", p.retiradoPor && p.pag !== "convenio" ? `Recebido por ${escPed(p.retiradoPor)}` : "") : ""}
             ${Fomito.ajusteValor.detalhe(p.ajusteValor)}`}`}
        ${Fomito.pedidos.textoJunto(p.recebidoJunto, { tipo: "pedido", id: p.num }) ? `<span class="pequeno suave">${escPed(Fomito.pedidos.textoJunto(p.recebidoJunto, { tipo: "pedido", id: p.num }))}, num pagamento só.</span>` : ""}
      </div>` : ""}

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
          ${mensagens.map((m) => `<div class="linha pequeno ${p.whatsSit === "falhou" ? "texto-vermelho" : "texto-verde"} gap-8">${icone("whatsapp", "ic--sm")}<span>${m}</span></div>`).join("")}
        </div>` : ""}

      ${antigo ? (desfazerFrente ? `<div class="acoes-pedido">${desfazerFrente}<button class="btn btn--contorno flex-1" data-fechar>Fechar</button></div>` : `<button class="btn btn--contorno btn--bloco" data-fechar>Fechar</button>`) : `<div class="acoes-pedido">
        <button class="btn btn--contorno" data-fechar data-cupom="${p.num}">${icone("impressora", "ic--sm")} Imprimir</button>
        ${desfazerFrente}
        ${mesclavel ? `<button class="btn btn--contorno" data-fechar data-mesclar="${p.num}" title="Juntar com outro pedido do mesmo cliente, num valor só">${icone("mesclar", "ic--sm")} Mesclar pedido</button>` : ""}
        ${p.status === "novo" && !Fomito.pedidos.pagoAntes(p) && valores ? `<button class="btn btn--contorno" data-fechar data-editar-pedido="${p.num}" title="Remover, trocar ou adicionar itens antes de iniciar o preparo">${icone("editar", "ic--sm")} Editar pedido</button>` : ""}
        ${pode("pedidos.cancelar") && !["concluido", "cancelado"].includes(p.status) ? `<button class="btn btn--contorno btn--perigo-texto" data-fechar data-cancelar-pedido="${p.num}">Cancelar pedido</button>` : ""}
        ${acao ? `<button class="btn btn--primario" data-fechar data-avancar="${p.num}" style="flex:1">${acao.texto}</button>` : ""}
      </div>`}
    </div>`;
  document.body.appendChild(camada);
  camada.addEventListener("click", (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) camada.remove();
    const verCliente = e.target.closest("[data-ver-cliente]");
    if (verCliente) { camada.remove(); abrirCliente(verCliente.dataset.verCliente); }
    const desfazer = e.target.closest("[data-desfazer-frente]");
    if (desfazer) janelaDesfazerFrente(Number(desfazer.dataset.desfazerFrente)); // caixa.js
  });
}

/* "Mesclado por Ana às 21:30: o pedido #1051 (1× Coca-Cola) entrou neste. Antes era R$ 30,00." */
function avisoJuntados(p) {
  return p.juntados.map((j) => `<div class="pedido-editado">${icone("mesclar", "ic--sm")}<span>Pedido mesclado${j.por ? ` por <b>${escPed(j.por)}</b>` : ""} às ${hora(j.em)}: o pedido <b>#${j.num}</b> (${(j.itens || []).map((i) => `${i[1]}× ${escPed(i[5] || Fomito.produto(i[0])?.nome || "Item")}`).join(", ")}) entrou neste.${j.antes ? ` Antes era <b>${moeda(j.antes.total)}</b>.` : ""}${j.taxa > 0 ? ` A taxa de entrega do #${j.num} (${moeda(j.taxa)}) não foi cobrada de novo.` : ""}</span></div>`).join("");
}

/* "Editado por Ana às 23:10 · antes era R$ 16,99 (1× Hambúrguer Caseiro)" */
function avisoEditado(p) {
  const antes = (p.edicoes || []).slice(-1)[0];
  const lista = antes ? antes.itens.map((i) => `${i[1]}× ${escPed(i[5] || Fomito.produto(i[0])?.nome || "Item")}`).join(", ") : "";
  return `<div class="pedido-editado">${icone("editar", "ic--sm")}<span>Pedido editado${p.editadoPor ? ` por <b>${escPed(p.editadoPor)}</b>` : ""} às ${hora(p.editadoEm)}.${antes ? ` Antes era <b>${moeda(antes.total)}</b>: ${lista}.` : ""}</span></div>`;
}

/* "de 07/12 às 19:40": o dia em que a devolução entrou no caixa (d.dia, AAAA-MM-DD) e a hora em que a venda foi desfeita */
const diaDaDevolucao = (desfeita) => {
  const dia = desfeita.devolucoes?.[0]?.dia;
  const data = dia ? `${dia.slice(8, 10)}/${dia.slice(5, 7)}` : new Date(desfeita.em).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  return `de ${data} às ${hora(desfeita.em)}`;
};

/* Detalhe (Etapa 3): pago na hora em uma ou mais formas (venda da Frente de caixa, retirada em várias formas):
   cada forma com o valor e, no dinheiro, o recebido e o troco; "misto" quando há mais de uma */
/* Concluído depois de pagar só uma parte antes (18/12): "Pix R$ 17,00 pago antes na loja." no rodapé da listinha */
const parteAntesTexto = (p) => (p.adiantado?.pagamentos?.length && p.status === "concluido"
  ? `${p.adiantado.pagamentos.map((x) => `${escPed(Fomito.formaPag(x.forma)?.nome || x.forma)} ${moeda(Number(x.valor) || 0)}`).join(" + ")} pago antes na loja. ` : "");
function blocoFormasPagas(p) {
  const formas = Fomito.pedidos.formasPagas(p);
  const titulo = p.pag === "convenio" ? "No convênio · o cliente paga no fechamento" : formas.length > 1 ? `Pago em ${formas.length} formas` : "Pago";
  return `
    ${caixaPago(p, titulo, `${parteAntesTexto(p)}${p.vendidoPor ? `Recebido por ${escPed(p.vendidoPor)}` : p.retiradoPor ? `${p.adiantado ? "O resto recebido" : "Recebido"} por ${escPed(p.retiradoPor)}` : ""}`)}
    ${p.desfeita ? `<div class="pedido__situacao pedido__situacao--cancelado">${icone("info", "ic--sm")}<span>Venda desfeita${p.desfeita.por ? ` por <b>${escPed(p.desfeita.por)}</b>` : ""} às ${hora(p.desfeita.em)}${p.desfeita.motivo ? `: “${escPed(p.desfeita.motivo)}”` : ""}.${p.desfeita.devolucoes?.length ? ` Devolução registrada como saída no caixa ${diaDaDevolucao(p.desfeita)}: ${p.desfeita.devolucoes.map((d) => `${escPed(Fomito.formaPag(d.forma)?.nome || d.forma)} ${moeda(d.valor)}${d.caixaNome ? ` em ${escPed(d.caixaNome)}` : ""}`).join(" · ")}. Devolva o valor ao cliente.` : ""}</span></div>` : ""}
    ${Fomito.ajusteValor.detalhe(p.ajusteValor)}`;
}

/* Detalhe (18/12, Miguel: "Total 50 / Pix 25 / Dinheiro 25"): o quadro verde do pagamento em todas as formas (Pix, cartão,
   dinheiro, convênio, em partes): um título curto, a listinha (Total pago e uma linha por forma) e quem recebeu */
function caixaPago(p, titulo, rodape = "") {
  return `<div class="pedido__situacao pedido__situacao--concluido">${icone("check", "ic--sm")}<div class="pilha gap-6 min-0" style="flex:1">
    <b>${titulo}</b>${Fomito.pedidos.listaPago(p)}${rodape ? `<span class="pequeno">${rodape}</span>` : ""}</div></div>`;
}

/* Detalhe: pedido pago antes (quem recebeu, quando, a forma e o valor) */
function blocoPagoAntes(p) {
  const entrega = p.modo === "entrega";
  const valor = Fomito.pedidos.valorPago(p); // o que entrou no caixa ("outro valor" ou o valor a cobrar)
  const aberto = !["concluido", "cancelado"].includes(p.status);
  return `
    ${caixaPago(p, aberto ? (entrega ? "Já pago · o motoboy não cobra nada" : "Já pago · não cobrar na retirada") : Fomito.pedidos.temParte(p) ? "Parte paga antes" : "Já pago antes", `Recebido${p.pagoAntes.por ? ` por <b>${escPed(p.pagoAntes.por)}</b>` : ""} às ${hora(p.pagoAntes.em)}`)}
    ${Fomito.ajusteValor.detalhe(p.ajusteValor)}
    ${p.status === "cancelado" && p.pagoAntes.devolver ? `<div class="pedido__situacao pedido__situacao--cancelado">${icone("info", "ic--sm")}<span>O pedido foi cancelado depois de pago: devolva <b>${moeda(p.estorno?.valor ?? valor)}</b> ao cliente.${p.estorno?.devolucao ? ` A devolução foi registrada como saída${p.estorno.partes?.some((x) => x.caixaNome) ? ` (${p.estorno.partes.map((x) => `${escPed(Fomito.formaPag(x.forma)?.nome || x.forma)} ${moeda(x.valor)} em ${escPed(x.caixaNome)}`).join(" · ")})` : p.estorno.caixaNome ? ` em ${escPed(p.estorno.caixaNome)}` : " no caixa"} às ${hora(p.estorno.em)}.` : p.pagoAntes.saiuDoCaixa ? " O pagamento foi estornado no caixa." : ""}</span></div>` : ""}`;
}

/* Detalhe: pago só uma parte antes (Miguel, 18/12): a listinha do que foi pago e quanto falta cobrar na entrega ou na retirada */
function blocoParteAntes(p) {
  const a = p.adiantado;
  return `<div class="pedido__situacao pedido__situacao--pronto">${icone("dinheiro", "ic--sm")}<div class="pilha gap-6 min-0" style="flex:1">
    <b>Pago só uma parte · ${p.modo === "entrega" ? "o motoboy cobra" : "cobrar na retirada"} ${moeda(Fomito.pedidos.aReceber(p))}</b>${Fomito.pedidos.listaPago(p)}
    <span class="pequeno">Recebido${a.por ? ` por <b>${escPed(a.por)}</b>` : ""} às ${hora(a.em)}${a.ultimoEm ? ` (a última parte às ${hora(a.ultimoEm)})` : ""}</span></div></div>`;
}

/* ---------- Cancelar com motivo ----------
   O motivo fica no pedido: no painel (Concluídos e detalhe) e em Meus pedidos do cliente. Desde 12/12 (decisão do Miguel)
   não vai mais pelo WhatsApp: o cliente que ativou as notificações recebe "Pedido #N cancelado · Motivo: ..." (src/push.js).
   A prévia do WhatsApp só volta com MOSTRAR_MENSAGENS_PEDIDO = true em painel.js (e SO_CONTA = false em src/whatsapp.js). */
const MOTIVOS_RAPIDOS = ["Produto esgotado", "Fora da área de entrega", "Alta demanda no momento", "Encerramento antecipado do atendimento hoje", "Pedido repetido", "Cancelamento solicitado pelo cliente"];
const ESGOTADO = "Produto esgotado";
/** Nome da forma no campo "Devolver de" (o grupo do caixa: crédito e débito são cartão) */
const GRUPO_DEVOLVER = { dinheiro: "dinheiro", cartao: "cartão", pix: "Pix" };
const escPed = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

async function cancelarComMotivo(num) {
  const p = Fomito.pedidos.doNumero(num);
  const cfg = Fomito.config.ler();
  const modelo = cfg.whatsapp.modelos.cancelado;
  /* Um botão por produto do pedido: "Acabou: X-Burguer" vira "Produto esgotado: X-Burguer" */
  const produtos = [...new Set(p.itens.map((item) => nomeItem(item)))].slice(0, 4);
  const vaiNoWhats = MOSTRAR_MENSAGENS_PEDIDO && modelo?.ativo && p.telefone;
  const previa = (motivo) => Fomito.config.montarMensagem(modelo.texto, {
    nome: String(p.cliente || "").split(" ")[0], pedido: p.num, loja: cfg.marca.nome, total: moeda(totalPedido(p)),
    motivo: escPed(String(motivo || "…").replace(/[.!\s]+$/, "")),
  });
  const aviso = !MOSTRAR_MENSAGENS_PEDIDO
    ? `<div class="aviso">${icone("info", "ic--sm")}<span>O motivo fica registrado no pedido e aparece para o cliente em <b>Meus pedidos</b>.${p.telefone ? " Se ele ativou as notificações do app, recebe o aviso no celular." : ""}</span></div>`
    : !vaiNoWhats
    ? `<div class="aviso">${icone("info", "ic--sm")}<span>${p.telefone ? "A mensagem de cancelamento está desativada em Configurações → WhatsApp." : "Pedido sem celular informado: o cliente não receberá mensagem."}</span></div>`
    : !cfg.whatsapp.conectado
      ? `<div class="aviso">${icone("info", "ic--sm")}<span>O WhatsApp da loja está desconectado: o motivo será registrado no pedido, mas a mensagem não será enviada.</span></div>`
      : "";
  /* Já pago antes (botão "Pagamento" ou "Já foi pago"): avisa que o pagamento é estornado no caixa e que a loja devolve ao cliente.
     Junção com a main: um aviso só (o do Miguel dizia o mesmo, com a forma de pagamento, que passou para este). */
  /* Pedido pago num caixa que JÁ FECHOU ("Cancelar e devolver hoje", decisão do dono, 05/12): a devolução sai hoje do caixa
     escolhido em "Devolver de" (os que a pessoa pode usar e que guardam a forma do pagamento, com o saldo nela).
     Pago no turno aberto: o pagamento é estornado no próprio lançamento, sem escolher caixa. */
  let dev = { precisa: false };
  const pagoAlgo = Fomito.pedidos.pagoAntes(p) || Fomito.pedidos.parteAberta(p) > 0; // 18/12: pago só uma parte também volta
  if (pagoAlgo) {
    try { dev = await Fomito.api("GET", `/pedidos/${num}/devolucao`); } catch (err) { return toast(err.message, "info"); }
    if (dev.precisa && dev.semCaixa) return toast(dev.mensagem, "info");
    /* Pago em partes (18/12): cada forma precisa de um caixa que a guarde */
    const semCaixa = !dev.precisa ? null : dev.partes ? dev.partes.find((x) => !x.caixas.length) : !dev.caixas.length ? dev : null;
    if (semCaixa) {
      const nomeForma = GRUPO_DEVOLVER[semCaixa.grupo] || "essa forma";
      return toast(pode("caixa.todos")
        ? `Nenhum caixa aberto guarda ${nomeForma} para devolver o pedido #${num}. Abra o caixa ou faça um repasse antes de cancelar.`
        : `Nenhum caixa que você pode usar guarda ${nomeForma} para devolver o pedido #${num}. Peça ao administrador para cancelar o pedido.`, "info");
    }
  }
  const partesPagas = Fomito.pedidos.textoPartes(p); // 18/12: pago em mais de uma forma
  const formaUnica = dev.forma || p.pagoCom || Fomito.pedidos.formasPagas(p)[0]?.forma; // pago só uma parte (18/12): a forma da parte
  const pagoFormaTexto = partesPagas ? "" : (Fomito.formaPag(formaUnica)?.nome || formaUnica || "").toLowerCase().replace(/^pix$/, "Pix");
  const valorPagoTexto = `${moeda(dev.precisa ? dev.valor : Fomito.pedidos.valorPago(p))}${partesPagas ? ` em partes: ${escPed(partesPagas)}` : ""}`;
  const nomeDaForma = (f) => (Fomito.formaPag(f)?.nome || f);
  /* Pago em partes num caixa que já fechou: um "Devolver de" para cada forma */
  const campoDevolver = dev.precisa && dev.partes ? dev.partes.map((x, i) => ({
    id: `devolverDe${i}`, rotulo: `${nomeDaForma(x.forma)} (${moeda(x.valor)}): devolver de qual caixa?`, tipo: "select", obrigatorio: true, valor: String(x.padrao ?? x.caixas[0].id),
    opcoes: x.caixas.map((k) => [String(k.id), `${k.nome} · ${moeda(k.saldo / 100)} em ${GRUPO_DEVOLVER[x.grupo] || nomeDaForma(x.forma)}`]),
    ajuda: `${x.trocado ? `${x.grupo === "dinheiro" ? "A sua gaveta" : `O caixa ${escPed(x.trocado.de)}`} não tem ${moeda(x.valor)} em ${GRUPO_DEVOLVER[x.grupo] || nomeDaForma(x.forma)}; foi sugerido o caixa ${escPed(x.trocado.para)}. ` : ""}Saldo de cada caixa em ${GRUPO_DEVOLVER[x.grupo] || nomeDaForma(x.forma)}.`,
  })) : dev.precisa ? [{
    id: "devolverDe", rotulo: "Devolver de", tipo: "select", obrigatorio: true, valor: String(dev.padrao ?? dev.caixas[0].id),
    opcoes: dev.caixas.map((k) => [String(k.id), `${k.nome} · ${moeda(k.saldo / 100)} em ${GRUPO_DEVOLVER[dev.grupo]}`]),
    ajuda: `${dev.trocado ? `${dev.grupo === "dinheiro" ? "A sua gaveta" : `O caixa ${escPed(dev.trocado.de)}`} não tem ${moeda(dev.valor)} em ${GRUPO_DEVOLVER[dev.grupo]}; foi sugerido o caixa ${escPed(dev.trocado.para)}. ` : ""}Saldo de cada caixa em ${GRUPO_DEVOLVER[dev.grupo]}. Sem saldo suficiente, escolha outro caixa ou faça um repasse antes.`,
  }] : [];
  const r = await Fomito.dialogo({
    titulo: `Cancelar o pedido #${num}?`,
    topo: `
      ${!pagoAlgo ? "" : dev.precisa
        ? `<div class="aviso aviso--perigo">${icone("dinheiro", "ic--sm")}<span><b>${Fomito.pedidos.pagoAntes(p) ? "Este pedido já foi pago" : "Uma parte deste pedido já foi paga"}</b> (${valorPagoTexto}${pagoFormaTexto ? ` no ${pagoFormaTexto}` : ""}) num caixa que <b>já foi fechado</b>. Ao cancelar, a devolução entra hoje como saída “Estorno do pedido #${num}” no caixa escolhido abaixo; o fechamento do dia do pagamento não muda. A devolução do valor ao cliente deve ser feita pela loja.</span></div>`
        : `<div class="aviso aviso--perigo">${icone("dinheiro", "ic--sm")}<span><b>${Fomito.pedidos.pagoAntes(p) ? "Este pedido já foi pago" : "Uma parte deste pedido já foi paga"}</b> (${valorPagoTexto}${pagoFormaTexto ? ` no ${pagoFormaTexto}` : ""}). Ao cancelar, o pagamento será <b>estornado no caixa</b>. A devolução do valor ao cliente deve ser feita pela loja.</span></div>`}
      <p class="suave dialogo__texto">Selecione um motivo ou informe outro.${vaiNoWhats ? ` ${escPed(String(p.cliente).split(" ")[0])} receberá a mensagem no WhatsApp.` : ""}</p>
      <div class="pilha gap-6">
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
    campos: [{ id: "motivo", rotulo: "Motivo do cancelamento", tipo: "textarea", obrigatorio: true, max: 200, placeholder: "Ex.: hambúrguer esgotado hoje" }, ...campoDevolver],
    confirmar: "Cancelar pedido", cancelar: "Cancelar", perigo: true,
    aoDigitar: (v, camada) => {
      const bolha = camada.querySelector("[data-previa-cancelado]");
      if (bolha) bolha.innerHTML = previa(v.motivo);
      camada.querySelectorAll("[data-motivo-rapido]").forEach((b) => b.classList.toggle("ativo", b.dataset.motivoRapido === v.motivo));
      camada.querySelectorAll("[data-motivo-esgotado]").forEach((b) => b.classList.toggle("ativo", v.motivo.startsWith(ESGOTADO + ":") && v.motivo.includes(b.dataset.motivoEsgotado)));
    },
  }, (camada) => {
    /* Prévia da mensagem logo abaixo do campo, como no WhatsApp */
    const campo = camada.querySelector(".campo");
    campo.insertAdjacentHTML("afterend", `${vaiNoWhats ? `<div class="pilha previa-whats gap-6"><span class="rotulo">Mensagem para o cliente</span><div class="bolha" data-previa-cancelado>${previa("")}</div></div>` : ""}${aviso}`);
  });
  if (!r) return;
  try {
    await Fomito.pedidos.cancelar(num, r.motivo, !dev.precisa ? null
      : dev.partes ? Object.fromEntries(dev.partes.map((x, i) => [x.forma, Number(r[`devolverDe${i}`])])) // 18/12: um caixa por forma
        : Number(r.devolverDe));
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
  const editar = e.target.closest("[data-editar-pedido]");
  if (editar) return abrirEditarPedido(Number(editar.dataset.editarPedido));
  const mesclar = e.target.closest("[data-mesclar]");
  if (mesclar) return janelaMesclar(Number(mesclar.dataset.mesclar), mesclar.dataset.mesclarCom || null);
  if (e.target.closest("button, a, input, label")) return;
  const card = e.target.closest("[data-pedido]");
  if (card) abrirPedido(Number(card.dataset.pedido));
});

/* ---------- 1b. MESCLAR PEDIDOS (Miguel, 11/12) ----------
   O cliente fez um pedido, esqueceu a Coca e fez outro só com ela: "Mesclar pedido" junta os dois num pedido só, com um
   valor só. Fica o pedido de entrega (se um for entrega) ou o mais antigo; o outro é encerrado ("Juntado ao #N").
   A taxa de entrega entra uma vez só. As mesmas regras do servidor (mesclarPedidos em src/servicos.js). */
const ORDEM_MESCLAR = { novo: 0, preparo: 1, pronto: 2 };
/** Por que o pedido não pode ser mesclado (null = pode) */
function motivoNaoMescla(p) {
  if (!p || p.origem === "frente") return "venda da Frente de caixa";
  if (!(p.status in ORDEM_MESCLAR)) return "finalizado";
  if (Fomito.pedidos.pagoAntes(p) || p.pagoCom) return "já pago";
  if (Fomito.pedidos.parteAberta(p) > 0) return "com parte paga";
  if (p.ajustePedido) return "com desconto ou acréscimo";
  return null;
}
const foneMesclar = (p) => String(p?.telefone || "").replace(/\D/g, "");
/** Outros pedidos que podem entrar neste: { mesmo: do mesmo celular, semCelular: um dos dois sem celular } */
function candidatosMesclar(p) {
  if (!pode("tela.pedidos") || !veValores() || motivoNaoMescla(p)) return { mesmo: [], semCelular: [] };
  const fone = foneMesclar(p);
  const outros = Fomito.pedidos.lista().filter((o) => o.num !== p.num && !motivoNaoMescla(o) && (o.pag === "convenio") === (p.pag === "convenio"));
  return {
    mesmo: fone ? outros.filter((o) => foneMesclar(o) === fone) : [],
    semCelular: outros.filter((o) => !fone || !foneMesclar(o)), // pedido lançado pela loja sem celular
  };
}
/** Qual fica: entrega antes de retirada; entre dois iguais, o mais antigo (número menor) */
const ordemMesclar = (a, b) => ((a.modo === "entrega") !== (b.modo === "entrega") ? (a.modo === "entrega" ? [a, b] : [b, a]) : a.num < b.num ? [a, b] : [b, a]);
const taxaMesclar = (p) => (p.modo === "entrega" ? Number(p.taxa ?? dados.lanchonete.taxaEntrega) || 0 : 0);
const vaiCozinhaMesclar = (p) => p.itens.some((i) => { const prod = Fomito.produto(i[0]); return !prod || prod.cozinha !== false; });
/** Como vai ficar: o pedido que fica, o que sai, total, taxa e o status */
function previaMesclar(a, b) {
  const [fica, sai] = ordemMesclar(a, b);
  const taxa = taxaMesclar(fica);
  const total = Math.round((Number(fica.total) - taxa + Number(sai.total) - taxaMesclar(sai) + taxa) * 100) / 100;
  const aceito = (p) => p.status !== "novo";
  let status;
  if (!aceito(fica) && !aceito(sai)) status = "novo";
  else if (aceito(fica) && aceito(sai)) status = ORDEM_MESCLAR[fica.status] <= ORDEM_MESCLAR[sai.status] ? fica.status : sai.status;
  else { const ja = aceito(fica) ? fica : sai; const nao = aceito(fica) ? sai : fica; status = ja.status === "pronto" && !vaiCozinhaMesclar(nao) ? "pronto" : "preparo"; }
  return { fica, sai, taxa, total, status, novosNaCozinha: status !== "novo" && [fica, sai].some((p) => p.status === "novo") };
}
/** Troco sugerido: os dois no dinheiro com troco → a soma; senão o que já cobre o total */
function trocoMesclar(fica, sai, total) {
  const tf = fica.pag === "dinheiro" && fica.troco ? Number(fica.troco) : null;
  const ts = sai.pag === "dinheiro" && sai.troco ? Number(sai.troco) : null;
  if (tf != null && ts != null && tf + ts >= total) return tf + ts;
  if (tf != null && tf >= total) return tf;
  if (ts != null && ts >= total) return ts;
  return null;
}
const tipoMesclar = (p) => (p.modo === "entrega" ? "Entrega" : "Retirada");
const itensTextoMesclar = (p) => p.itens.map((i) => `${i[1]}× ${escPed(nomeItem(i))}`).join(", ");

function janelaMesclar(num, comNum = null) {
  const p = Fomito.pedidos.doNumero(num);
  const { mesmo, semCelular } = candidatosMesclar(p);
  const lista = [...mesmo, ...semCelular];
  if (!lista.length) return toast("Nenhum outro pedido em aberto deste cliente para mesclar.", "info");
  let escolhido = lista.find((o) => o.num === Number(comNum)) || (lista.length === 1 ? lista[0] : mesmo[0] || null);
  let pag = null;
  let troco = "";
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro dialogo";
  const opcao = (o) => `
    <label class="mesclar-opcao ${escolhido?.num === o.num ? "ativo" : ""}">
      <input type="radio" name="mesclarCom" value="${o.num}" ${escolhido?.num === o.num ? "checked" : ""}>
      <span class="pilha gap-2 flex-1 min-0">
        <span class="entre"><span class="forte num">#${o.num} · ${tipoMesclar(o)}</span><span class="num forte">${moeda(o.total)}</span></span>
        <span class="pequeno suave">${escPed(nomeDoCliente(o))} · ${Fomito.pedidos.STATUS[o.status]?.nome || ""} · feito às ${hora(o.criadoEm)}</span>
        <span class="pequeno">${itensTextoMesclar(o)}</span>
      </span>
    </label>`;
  const formasPara = (fica, sai) => {
    const canal = Fomito.formasDoCanal(fica.modo === "entrega" ? "entrega" : "balcao");
    const extra = [fica.pag, sai.pag].filter((id) => id && id !== "convenio" && !canal.some((f) => f.id === id)).map((id) => Fomito.formaPag(id) || { id, nome: id });
    return [...canal, ...extra];
  };
  const desenharPrevia = () => {
    const alvo = camada.querySelector("[data-mesclar-previa]");
    if (!escolhido) { alvo.innerHTML = `<p class="pequeno fraco">Escolha acima o pedido que vai ser juntado.</p>`; return; }
    const r = previaMesclar(p, escolhido);
    const { fica, sai } = r;
    const convenio = fica.pag === "convenio";
    if (pag === null) {
      pag = convenio ? "convenio" : fica.pag || sai.pag || "";
      const t = trocoMesclar(fica, sai, r.total);
      troco = t != null ? Fomito.moeda(t).replace(/^R\$\s?/, "") : "";
    }
    const formas = convenio || !pag ? [] : formasPara(fica, sai);
    const subtotal = r.total - r.taxa;
    const nomeStatus = { novo: "Novos (ainda não foi aceito)", preparo: "Em preparo", pronto: "Pronto" }[r.status];
    const zap = Fomito.config.ler().whatsapp;
    const vaiZap = MOSTRAR_MENSAGENS_PEDIDO && (fica.telefone || sai.telefone) && zap.modelos?.mesclado?.ativo;
    alvo.innerHTML = `
      <div class="mesclar-resumo">
        <div class="pedido__situacao pedido__situacao--concluido">${icone("check", "ic--sm")}<span>Fica o pedido <b>#${fica.num}</b> (${tipoMesclar(fica).toLowerCase()}${fica.modo === "entrega" && fica.endereco ? `: ${escPed(fica.endereco)}` : ""}). Os itens do <b>#${sai.num}</b> entram nele e o #${sai.num} sai do quadro.</span></div>
        <div class="pilha gap-4">
          ${[...fica.itens, ...sai.itens].map((i, k) => `<div class="entre pequeno"><span><b class="num">${i[1]}×</b> ${escPed(nomeItem(i))}${k >= fica.itens.length ? ` <span class="tag tag--azul">do #${sai.num}</span>` : ""}</span><span class="num">${moeda(precoItem(i))}</span></div>`).join("")}
        </div>
        <div class="totais">
          <div class="entre pequeno"><span class="suave">Subtotal</span><span class="num">${moeda(subtotal)}</span></div>
          ${fica.modo === "entrega" ? `<div class="entre pequeno"><span class="suave">Taxa de entrega (uma vez só)</span><span class="num">${Fomito.taxaTexto(r.taxa)}</span></div>` : ""}
          <div class="entre"><span class="forte">Total do pedido #${fica.num}</span><span class="preco">${moeda(r.total)}</span></div>
          ${sai.modo === "entrega" && taxaMesclar(sai) > 0 ? `<span class="pequeno fraco">A taxa de entrega do #${sai.num} (${moeda(taxaMesclar(sai))}) não é cobrada de novo: é uma entrega só.</span>` : ""}
        </div>
        <span class="pequeno suave">${icone("chama", "ic--sm")} Situação: <b>${nomeStatus}</b>.${r.novosNaCozinha ? (r.status === "pronto" ? " Os itens novos não vão para a cozinha." : " Os itens que ainda não tinham sido aceitos vão para a cozinha.") : ""}${r.status !== "novo" ? " Depois de mesclar, imprima a notinha nova (ela abre sozinha)." : ""}</span>
        ${convenio ? `<span class="pequeno">Pagamento: <b>no convênio</b> (o cliente não paga agora).</span>`
          : !pag ? `<span class="pequeno">Pagamento: o cliente paga na retirada.</span>`
          : `<div class="campo"><label for="mesclarPag">Pagamento ${fica.modo === "entrega" ? "na entrega" : "na retirada"}</label>
              <select id="mesclarPag" class="input">${formas.map((f) => `<option value="${escPed(f.id)}" ${f.id === pag ? "selected" : ""}>${escPed(f.nome)}</option>`).join("")}</select></div>
             ${pag === "dinheiro" ? `<div class="campo"><label for="mesclarTroco">Troco para quanto?</label><div class="campo-moeda"><span>R$</span><input id="mesclarTroco" class="input num" inputmode="decimal" placeholder="Sem troco" value="${escPed(troco)}"></div>
               <span class="pequeno fraco">${fica.troco || sai.troco ? `Antes: ${[fica, sai].filter((x) => x.pag === "dinheiro" && x.troco).map((x) => `#${x.num} troco para ${moeda(x.troco)}`).join(" · ")}. ` : ""}Deixe vazio se não precisa de troco.</span></div>` : ""}`}
        ${vaiZap ? `<span class="linha pequeno texto-verde gap-8">${icone("whatsapp", "ic--sm")}O cliente recebe uma mensagem no WhatsApp avisando que os pedidos viraram um só.</span>`
          : fica.telefone || sai.telefone ? `<span class="linha pequeno suave gap-8">${icone("sino", "ic--sm")}Se o cliente ativou as notificações do app, ele recebe um aviso de que os pedidos viraram um só.</span>` : ""}
      </div>`;
    const sel = alvo.querySelector("#mesclarPag");
    if (sel) sel.onchange = () => { pag = sel.value; if (pag !== "dinheiro") troco = ""; desenharPrevia(); };
    const tr = alvo.querySelector("#mesclarTroco");
    if (tr) tr.oninput = () => { troco = tr.value; camada.querySelector(".form-erro").hidden = true; };
    camada.querySelector("[type=submit]").disabled = false;
  };
  camada.innerHTML = `
    <form class="folha dialogo__folha folha--mesclar" novalidate>
      <div class="folha__topo"><h2>Mesclar pedidos</h2><button type="button" class="btn-icone" data-cancelar aria-label="Fechar">${icone("fechar")}</button></div>
      <p class="suave dialogo__texto">Junta dois pedidos do mesmo cliente num pedido só, com um valor só. Ex.: o cliente esqueceu a bebida e fez outro pedido só com ela.</p>
      <div class="pilha gap-6">
        <span class="rotulo">Juntar o pedido #${p.num} com</span>
        ${mesmo.map(opcao).join("")}
        ${semCelular.length ? `<span class="pequeno fraco">${mesmo.length ? "Outros pedidos sem celular (confira o nome):" : "Pedidos sem celular informado (confira o nome):"}</span>${semCelular.map(opcao).join("")}` : ""}
      </div>
      <div class="pilha gap-6"><span class="rotulo">Como vai ficar</span><div data-mesclar-previa></div></div>
      <p class="form-erro" hidden></p>
      <div class="dialogo__acoes">
        <button type="button" class="btn btn--contorno" data-cancelar>Cancelar</button>
        <button type="submit" class="btn btn--primario" ${escolhido ? "" : "disabled"}>Mesclar em um pedido só</button>
      </div>
    </form>`;
  document.body.appendChild(camada);
  const form = camada.querySelector("form");
  const fechar = () => { document.removeEventListener("keydown", tecla, true); camada.remove(); };
  const tecla = (e) => { if (e.key === "Escape") { e.stopPropagation(); fechar(); } else Fomito.prenderFoco(e, camada); };
  document.addEventListener("keydown", tecla, true);
  camada.addEventListener("click", (e) => { if (e.target === camada || e.target.closest("[data-cancelar]")) fechar(); });
  form.addEventListener("change", (e) => {
    if (e.target.name !== "mesclarCom") return;
    escolhido = lista.find((o) => o.num === Number(e.target.value)) || null;
    pag = null; // forma e troco voltam ao sugerido do novo par
    form.querySelectorAll(".mesclar-opcao").forEach((l) => l.classList.toggle("ativo", l.querySelector("input").checked));
    desenharPrevia();
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!escolhido) return;
    const erro = form.querySelector(".form-erro");
    const corpo = { com: escolhido.num };
    if (pag && pag !== "convenio") Object.assign(corpo, { pag, troco: pag === "dinheiro" ? Fomito.valor(troco) || null : null });
    const botao = form.querySelector("[type=submit]");
    botao.disabled = true;
    let r;
    try { r = await Fomito.pedidos.mesclar(p.num, corpo); }
    catch (err) { erro.textContent = err.message; erro.hidden = false; botao.disabled = false; return; }
    fechar();
    pedidosSincronizados();
    renderPedidos();
    const saiu = r.mesclou || escolhido.num;
    toast(`Pedidos mesclados: o #${saiu} entrou no #${r.num}. Total agora: ${moeda(r.total)}.`, "check");
    /* Já aceito: a notinha que saiu não tem os itens novos. Abre a notinha nova para imprimir. */
    if (r.status !== "novo") mostrarCupom(Fomito.pedidos.doNumero(r.num) || r, false);
  });
  desenharPrevia();
  (form.querySelector("input[name=mesclarCom]:checked") || form.querySelector("input[name=mesclarCom]"))?.focus();
}

/* Cartão do quadro (11/12, pedido do Miguel): botão só com o ícone de mesclar junto do Pagamento e do Iniciar, quando o mesmo cliente
   (mesmo celular) tem outro pedido aberto. Com um só, a janela já abre com ele escolhido. */
function botaoMesclar(p) {
  const { mesmo } = candidatosMesclar(p);
  if (!mesmo.length) return "";
  const nums = mesmo.map((o) => `#${o.num}`).join(", ");
  return `<button class="btn-icone btn-mesclar" data-mesclar="${p.num}" data-mesclar-com="${mesmo.length === 1 ? mesmo[0].num : ""}" aria-label="Mesclar o pedido ${p.num} com ${nums}" title="Este cliente tem outro pedido aberto (${nums}). Juntar num pedido só">${icone("mesclar", "ic--sm")}</button>`;
}

/* ---------- 2. LANÇAR PEDIDO (entrega, retirada ou mesa) ----------
   Os itens são LINHAS, como a sacola do cliente (Fomito.personalizar):
     • na lista de produtos, "Adicionar" põe UM item SEPARADO no pedido a cada clique
       (sem contador ali), para cada um poder ser personalizado à parte;
     • "Personalizar" fica SÓ em "Itens do pedido", no item já adicionado (Miguel, 02/12):
       tirar ingrediente, adicionais e observação daquele item;
     • em "Itens do pedido", o − / + de cada item repete a MESMA personalização dele. */
let novo = null; // rascunho do pedido sendo lançado
/* Lote 3C (segunda revisão): as chaves do Lançar pedido morrem com a janela (fechar, Esc ou abrir de novo). A que tem
   envio no ar não é apagada (Fomito.esquecerChave respeita), e a janela não fecha enquanto o envio está no ar. */
const enviandoNovo = () => Fomito.enviandoChave("pedido") || (!!novo?.mesa && Fomito.enviandoChave(`rodada-${Number(novo.mesa)}`));
const esquecerChavesNovo = () => {
  Fomito.esquecerChave("pedido");
  if (novo?.mesa) Fomito.comandas.esquecerRodada(novo.mesa);
};
const AGUARDE_ENVIO = "Aguarde: o pedido ainda está sendo enviado.";
const P = () => Fomito.personalizar;

/* { mesa }: aberto pelo "Lançar itens" de uma mesa (Comandas → mesa): a mesma janela,
   já na mesa, sem trocar para entrega/retirada nem de mesa.
   { modo: "balcao" }: aberto pela Frente de caixa, já começa em Retirada (sem nada, começa em Entrega, como antes) */
function abrirLancarPedido({ mesa = null, modo = null } = {}) {
  /* A loja só lança pedido com o caixa de hoje aberto */
  if (!Fomito.turno.conferir({ novo: true })) return;
  if (enviandoNovo()) return toast(AGUARDE_ENVIO, "info");
  esquecerChavesNovo(); // janela nova: envio novo
  if ($("#lancarPedido")) $("#lancarPedido").remove();
  novo = { mesaFixa: !!mesa, modo: mesa ? "mesa" : modo || "entrega", telefone: "", buscaCli: "", buscou: false, cliente: null, enderecoId: null, novoEnd: null, mesa: "1", nome: "", telMesa: "", telBalcao: "", cpf: "", end: { rua: "", numero: "", bairro: "", compl: "", ref: "" }, linhas: [], pag: Fomito.formasDoCanal(modo === "local" || modo === "balcao" ? "balcao" : "entrega")[0]?.id || "dinheiro", troco: "", convBalcao: false, convTel: "", cat: Fomito.categoriasDoLancar()[0]?.id || "", busca: "" };
  if (mesa) novo.mesa = String(mesa);
  carregarConveniados();
  montarJanelaLancar();
}

function montarJanelaLancar() {
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.id = "lancarPedido";
  camada.innerHTML = `<div class="folha folha--larga"></div>`;
  document.body.appendChild(camada);
  renderLancarPedido();
  camada.addEventListener("click", cliqueLancar);
  camada.addEventListener("input", digitacaoLancar);
  camada.addEventListener("keydown", teclaSugCli);
  /* Clicar numa sugestão não tira o foco do campo (a lista não fecha antes do clique) */
  camada.addEventListener("mousedown", (e) => { if (e.target.closest("[data-sug-cli]")) e.preventDefault(); });
  /* Clicou fora do campo e da lista: a lista de clientes fecha */
  camada.addEventListener("focusout", () => setTimeout(() => {
    const campo = campoSugCli();
    if (campo && document.activeElement !== campo && sugCli.lista.length) { sugCli.lista = []; sugCli.ativo = -1; pintarSugCli(campo); }
  }, 150));
}

/* ---------- 3. EDITAR PEDIDO (Miguel, 02/12) ----------
   Só enquanto o pedido está em NOVOS (depois do aceite a notinha já foi para a cozinha).
   Abre a MESMA janela do Lançar pedido, já com os itens do cliente: tirar (− até a lixeira), trocar
   (tira um e adiciona outro), adicionar e personalizar. O cliente e o endereço não mudam aqui;
   na entrega dá para trocar a forma de pagamento e o troco. */
function abrirEditarPedido(num) {
  const p = Fomito.pedidos.doNumero(num);
  if (!p) return toast(`Pedido #${num} não encontrado. A tela será atualizada.`, "info");
  if (p.status !== "novo") return toast(`O pedido #${num} já foi iniciado e não pode mais ser editado.`, "info");
  if (Fomito.pedidos.pagoAntes(p)) return toast(`O pedido #${num} já foi pago. Para mudar os itens, cancele o pedido e lance novamente.`, "info");
  if (Fomito.pedidos.parteAberta(p) > 0) return toast(`O pedido #${num} já tem uma parte paga. Para mudar os itens, cancele o pedido e lance novamente.`, "info");
  if (enviandoNovo()) return toast(AGUARDE_ENVIO, "info"); // Lote 3C: a janela de lançar está com um envio no ar
  if ($("#lancarPedido")) $("#lancarPedido").remove();
  const linhas = p.itens.map(linhaDoItem);
  const fora = p.itens.filter((_, i) => !linhas[i]).map((i) => i[5] || "Item");
  novo = {
    editando: p.num, pedido: p, modo: p.modo === "entrega" ? "entrega" : "balcao",
    linhas: linhas.filter(Boolean), pag: p.pag || null, troco: p.troco ? String(p.troco).replace(".", ",") : "",
    cat: Fomito.categoriasDoLancar()[0]?.id || "", busca: "", nome: "", end: {},
  };
  montarJanelaLancar();
  if (fora.length) toast(`${fora.join(", ")} saiu do cardápio e ficou fora do pedido`, "info");
}

/* Item guardado no pedido ([id, qtd, adicionais, observação, preço, nome, tirados]) volta a ser
   uma linha da janela ({ id, qtd, extras, sem, obs, escolha, tam }), como se tivesse acabado de ser lançado.
   O servidor junta "SEM cebola · INCLUSO Espeto de Frango · bem passado" na observação: aqui separa de novo. */
function linhaDoItem(item) {
  const [id, qtd, extras = [], obsBruta = "", , nome = "", semGuardado] = item;
  const p = Fomito.produto(id);
  if (!p) return null; // o produto saiu do cardápio
  let partes = String(obsBruta || "").split(" · ");
  let sem = [];
  const primeira = partes[0].split(", ");
  if (partes[0] && primeira.every((x) => /^SEM /.test(x))) { sem = primeira.map((x) => x.slice(4)); partes = partes.slice(1); }
  if (Array.isArray(semGuardado) && semGuardado.length) sem = semGuardado;
  const podeTirar = (p.ingredientes || []).filter((x) => !(p.fixos || []).includes(x));
  sem = podeTirar.filter((x) => sem.some((t) => String(t).toLowerCase() === x.toLowerCase()));
  let escolha = null;
  if (/^INCLUSO /.test(partes[0] || "")) {
    const n = partes[0].slice(8);
    escolha = dados.produtos.find((x) => x.cat === p.escolha?.cat && x.nome === n)?.id || null;
    partes = partes.slice(1);
  }
  const tam = Fomito.todosTamanhosDo(p).find((t) => `${p.nome} ${t.nome}` === nome)?.id || null;
  return { id: p.id, qtd, extras: [...(extras || [])], sem, obs: partes.join(" · ").trim(), ...(escolha ? { escolha } : {}), ...(tam ? { tam } : {}) };
}

/* Coluna da esquerda ao editar: o cliente (só para conferir) e o pagamento */
function blocoEditando() {
  const p = novo.pedido;
  const entrega = p.modo === "entrega";
  return `
    <div class="pedido-editando">
      <span class="rotulo">Cliente</span>
      <span class="forte">${escNovo(nomeDoCliente(p))}</span>
      ${p.telefone ? `<span class="linha pequeno suave gap-8">${icone("telefone", "ic--sm")}${escNovo(p.telefone)}</span>` : ""}
      ${entrega ? `<span class="linha pequeno suave gap-8 alinha-topo">${icone("pin", "ic--sm")}${escNovo(p.endereco)}</span>` : `<span class="linha pequeno suave gap-8">${icone("loja", "ic--sm")}Retirada na loja</span>`}
      <span class="pequeno fraco">Aqui você muda só os itens${p.pag && p.pag !== "convenio" ? " e o pagamento" : ""}. ${entrega ? "O cliente e o endereço continuam os mesmos" : "O cliente continua o mesmo"}.</span>
    </div>
    ${p.pag === "convenio"
      ? `<div class="aviso">${icone("info", "ic--sm")}<span>Pedido no <b>convênio</b>: o novo total vai para a conta do convênio do cliente.</span></div>`
      : p.pag ? blocoPagamentoNovo(entrega ? "Pagamento na entrega" : "Pagamento na retirada")
      : `<span class="pequeno fraco">O cliente paga na retirada, no balcão.</span>`}`;
}

/* Lote 9c (revisão): trocou entre entrega e retirada e a forma escolhida não vale no canal novo → a primeira do canal
   (senão a lista mostrava a primeira, mas o pedido ia com a forma antiga e o servidor recusava) */
function acertarPagNovo() {
  if (novo.editando) return;
  const formas = Fomito.formasDoCanal(novo.modo === "entrega" ? "entrega" : "balcao");
  if (formas.some((f) => f.id === novo.pag)) return;
  if (novo.pag === "convenio" && novo.modo === "entrega" && novo.cliente?.convenio) return; // cliente conveniado (09/12)
  novo.pag = formas[0]?.id || "dinheiro";
  novo.troco = "";
}

/* Forma de pagamento (e troco no dinheiro). Ao editar, a forma que o cliente escolheu aparece mesmo se a loja desligou depois. */
function blocoPagamentoNovo(rotulo) {
  const formas = Fomito.formasDoCanal(novo.modo === "entrega" ? "entrega" : "balcao"); // lote 8: o canal do pedido
  const original = novo.editando && novo.pedido.pag && !formas.some((f) => f.id === novo.pedido.pag) ? [Fomito.formaPag(novo.pedido.pag) || { id: novo.pedido.pag, nome: novo.pedido.pag }] : [];
  /* Cliente com convênio (09/12): o Lançar pedido da entrega oferece "Convênio" (o servidor confere o convênio e o limite) */
  const convenio = !novo.editando && novo.modo === "entrega" && novo.cliente?.convenio ? [Fomito.FORMA_CONVENIO] : [];
  return `
    <div class="campo"><label for="nPag">${rotulo}</label>
      <select id="nPag" class="input">${[...formas, ...original, ...convenio].map((f) => `<option value="${f.id}" ${f.id === novo.pag ? "selected" : ""}>${escNovo(f.nome)}</option>`).join("")}</select></div>
    ${novo.pag === "convenio" ? avisoConvenioNovo("O motoboy não cobra nada na entrega.") : ""}
    ${novo.pag === "dinheiro" ? `<div class="campo"><label for="nTroco">Troco para quanto?</label><div class="campo-moeda"><span>R$</span><input id="nTroco" class="input" inputmode="decimal" placeholder="Sem troco" value="${escNovo(novo.troco)}"></div></div>` : ""}`;
}

/* Salvar a edição: o servidor confere de novo se o pedido ainda está em Novos e refaz os preços */
async function salvarEdicao() {
  const p = novo.pedido;
  const corpo = { itens: itensNovo() };
  if (p.pag && p.pag !== "convenio") {
    const troco = novo.pag === "dinheiro" ? Fomito.valor(novo.troco) || null : null; // aceita "50,00", "50.00" e "1.500,00" (lote 2)
    Object.assign(corpo, { pag: novo.pag, troco });
  }
  let editado;
  try {
    editado = await Fomito.pedidos.editar(p.num, corpo);
  } catch (err) {
    toast(err.message, "info");
    /* Aceito em outro aparelho enquanto editava: fecha a janela */
    if (Fomito.pedidos.doNumero(p.num)?.status !== "novo") { $("#lancarPedido")?.remove(); renderPedidos(); }
    return;
  }
  pedidosSincronizados();
  $("#lancarPedido").remove();
  renderPedidos();
  toast(`Pedido #${p.num} atualizado. Total agora: ${moeda(editado.total)}`, "check");
}

const itensNovo = () => P().paraEnviar(novo.linhas);
/* Taxa de entrega: ao editar, a que o pedido já tinha (não muda se a loja mudou a taxa depois) */
const taxaNovo = () => (novo.editando
  ? (novo.pedido.modo === "entrega" ? Number(novo.pedido.taxa ?? dados.lanchonete.taxaEntrega) || 0 : 0)
  : (novo.modo === "entrega" ? dados.lanchonete.taxaEntrega : 0));
const totalNovo = () => novo.linhas.reduce((s, l) => s + P().preco(l), 0) + taxaNovo();
/** Põe um item separado no fim do pedido (nunca soma com outro) */
const novaLinha = (l) => novo.linhas.push({ id: l.id, qtd: l.qtd || 1, extras: [...(l.extras || [])], sem: [...(l.sem || [])], obs: String(l.obs || "").trim(), ...(l.escolha ? { escolha: l.escolha } : {}), ...(l.tam ? { tam: l.tam } : {}) });

function renderLancarPedido() {
  const modos = [["entrega", "entrega", "Entrega"], ["balcao", "loja", "Retirada"], ["mesa", "mesa", "Mesa"]];
  novo.cat = Fomito.abaDoLancar(novo.cat); // promoção (07/12): a aba Promoções some quando a promoção é desligada
  $("#lancarPedido .folha").innerHTML = `
    <div class="folha__topo">
      ${novo.editando
        ? `<h2>Editar pedido #${novo.editando}</h2>`
        : novo.mesaFixa
        ? `<h2>Lançar itens · ${Fomito.comandas.mesaTexto(novo.mesa)}</h2>`
        : `<h2>Lançar pedido</h2>`}
      <span class="linha gap-6">
        ${novo.editando ? "" : `<button class="btn-icone" data-minimizar-lancar title="Minimizar: guarda este pedido no canto de baixo da tela, do jeito que está, para lançar outro. Depois é só clicar nele para continuar." aria-label="Minimizar">${icone("minimizar")}</button>`}
        <button class="btn-icone" data-fechar-lancar aria-label="Fechar">${icone("fechar")}</button>
      </span>
    </div>
    <div class="lancar">
      <div class="lancar__coluna">
        ${novo.editando ? blocoEditando() : `
        ${novo.mesaFixa ? "" : `<nav class="filtros largura-total">${modos.map(([id, ic, nome]) => `<button class="filtro ${novo.modo === id ? "ativo" : ""}" data-modo-novo="${id}" style="flex:1;justify-content:center">${icone(ic, "ic--sm")}${nome}</button>`).join("")}</nav>`}
        ${blocoClienteNovo()}
        ${novo.modo === "entrega" ? blocoPagamentoNovo("Pagamento na entrega") : ""}`}
      </div>

      <div class="lancar__coluna">
        <div class="entre"><nav class="filtros-forma filtros-forma--rolar" aria-label="Categorias">${Fomito.categoriasDoLancar().map((c) => `<button class="chip-forma ${novo.cat === c.id ? "ativo" : ""}" aria-pressed="${novo.cat === c.id}" data-cat-novo="${Fomito.esc(c.id)}">${Fomito.esc(c.nome)}</button>`).join("")}</nav></div>
        <label class="busca-painel largura-total">${icone("busca", "ic--sm")}<input id="nBusca" placeholder="Buscar produto" value="${novo.busca}"></label>
        <div class="seletor-produtos" id="seletorProdutos">${seletorProdutos()}</div>
      </div>

      <!-- Itens do pedido: no computador ficam à esquerda, embaixo do cliente (produtos e itens à vista juntos) -->
      <div class="pilha lancar__itens gap-6" id="itensNovo">${itensDoNovo()}</div>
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
      ${novo.mesaFixa ? `<div class="campo"><label>Mesa</label><div class="input alinha-centro" style="display:flex">${esc(novo.mesa)}</div></div>`
        : `<div class="campo"><label for="nMesa">Mesa</label><select id="nMesa" class="input">${Array.from({ length: Fomito.comandas.totalMesas() }, (_, i) => `<option ${String(i + 1) === novo.mesa ? "selected" : ""}>${i + 1}</option>`).join("")}</select></div>`}
      ${aberta?.nome ? `<div class="campo"><label>Comanda</label><div class="input alinha-centro" style="display:flex">${esc(aberta.nome)}</div></div>`
        : `<div class="campo"><label for="nNome">Nome do cliente</label><input id="nNome" class="input" maxlength="60" placeholder="Ex.: Lucas" value="${esc(novo.nome)}"></div>`}
    </div>
    ${aberta?.nome ? `<span class="pequeno fraco">A mesa já possui comanda aberta. Os itens serão incluídos nela.</span>`
      : `<div class="campo"><label for="nTelMesa">Celular <span class="fraco">(opcional)</span></label><input id="nTelMesa" class="input" inputmode="tel" placeholder="(17) 90000-0000" value="${esc(novo.telMesa)}"></div>`}
    </div>`;
  }
  if (novo.modo === "balcao") return `
    <div class="duas-campos">
      <div class="campo"><label for="nNome">Nome de quem fará a retirada</label><input id="nNome" class="input" value="${escNovo(novo.nome)}" placeholder="Nome ou celular do cliente" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="sugCli"></div>
      <div class="campo"><label for="nTelBalcao">Celular <span class="fraco">(opcional)</span></label><input id="nTelBalcao" class="input" inputmode="tel" placeholder="(17) 90000-0000" value="${escNovo(novo.telBalcao)}"></div>
    </div>
    <ul class="sug-cliente" id="sugCli" role="listbox" aria-label="Clientes cadastrados" hidden></ul>
    ${blocoConvenioBalcao()}`;

  const c = novo.cliente;
  /* Busca do cliente (Miguel, 17/12): um campo só, pelo nome OU pelo celular. Os cadastrados vão aparecendo
     (nome e celular) enquanto digita; quem não tem cadastro ganha o botão "Cadastrar cliente novo". */
  if (!novo.buscou) return `
    <div class="campo"><label for="nCli">Cliente</label>
      <label class="busca-painel largura-total busca-cliente">${icone("busca", "ic--sm")}<input id="nCli" placeholder="Buscar pelo nome ou pelo celular" value="${escNovo(novo.buscaCli)}" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="sugCli"></label>
    </div>
    <ul class="sug-cliente" id="sugCli" role="listbox" aria-label="Clientes cadastrados" hidden></ul>`;
  const trocar = c ? `<button class="btn btn--contorno btn--sm" data-trocar-cliente>${icone("trocar", "ic--sm")} Trocar cliente</button>`
    : `<button class="btn btn--contorno btn--sm" data-trocar-cliente>${icone("busca", "ic--sm")} Voltar à busca</button>`;
  return `
    ${c ? `
      <div class="cliente-escolhido">
        <span class="cliente-escolhido__icone">${icone("usuario", "ic--sm")}</span>
        <span class="pilha gap-0 min-0"><b class="corta">${escNovo(c.nome)}</b><span class="pequeno suave">${Fomito.clientes.formatarTelefone(c.telefone)} · ${pedidosAnteriores(c.telefone)}</span></span>
        ${trocar}
      </div>
      <div class="pilha gap-6">
        ${c.enderecos.map((e) => `
          <button class="opcao ${e.id === novo.enderecoId && !novo.novoEnd ? "ativa" : ""}" data-end-novo="${e.id}">
            <span class="opcao__texto"><span class="opcao__titulo">${escNovo(e.apelido)}</span><span class="opcao__sub">${escNovo(Fomito.clientes.textoEndereco(e))}${e.ref ? ` · Ref.: ${escNovo(e.ref)}` : ""}</span></span><span class="opcao__radio"></span>
          </button>`).join("")}
        ${novo.novoEnd ? formNovoEndereco(c) : `<button class="btn btn--contorno novo-endereco-btn" data-abrir-novo-end>${icone("mais", "ic--sm")} Novo endereço</button>`}
      </div>` : `
      <div class="cliente-escolhido cliente-escolhido--novo">
        <span class="cliente-escolhido__icone">${icone("mais", "ic--sm")}</span>
        <span class="pilha gap-0 min-0"><b>Cadastrar cliente novo</b><span class="pequeno suave">O cadastro é feito junto com o pedido.</span></span>
        ${trocar}
      </div>
      <div class="duas-campos"><div class="campo"><label for="nTel">Celular</label><input id="nTel" class="input" inputmode="tel" placeholder="(17) 90000-0000" value="${Fomito.clientes.formatarTelefone(novo.telefone)}"></div><div class="campo"><label for="nNome">Nome</label><input id="nNome" class="input" maxlength="60" placeholder="Ex.: Maria Souza" value="${escNovo(novo.nome)}"></div></div>
      <div class="duas-campos"><div class="campo"><label for="nRua">Rua</label><input id="nRua" class="input" placeholder="Ex.: Rua das Flores" value="${escNovo(novo.end.rua)}"></div><div class="campo"><label for="nNumero">Número</label><input id="nNumero" class="input" inputmode="numeric" placeholder="120" value="${escNovo(novo.end.numero)}"></div></div>
      <div class="duas-campos"><div class="campo"><label for="nBairro">Bairro</label><input id="nBairro" class="input" value="${escNovo(novo.end.bairro)}"></div><div class="campo"><label for="nCpf">CPF <span class="fraco">(opcional)</span></label><input id="nCpf" class="input" inputmode="numeric" data-mascara="cpf" maxlength="14" placeholder="000.000.000-00" value="${escNovo(novo.cpf)}"></div></div>
      <div class="duas-campos"><div class="campo"><label for="nCompl">Complemento <span class="fraco">(opcional)</span></label><input id="nCompl" class="input" maxlength="60" placeholder="Ex.: Casa 2, fundos" value="${escNovo(novo.end.compl)}"></div><div class="campo"><label for="nRef">Ponto de referência <span class="fraco">(opcional)</span></label><input id="nRef" class="input" maxlength="120" placeholder="Ex.: ao lado da farmácia" value="${escNovo(novo.end.ref)}"></div></div>`}`;
}

const pedidosAnteriores = (tel) => {
  const n = Fomito.clientes.buscar(tel)?.pedidos ?? 0;
  return n ? `${n} ${n === 1 ? "pedido anterior" : "pedidos anteriores"}` : "nenhum pedido ainda";
};

/* ---------- Sugestões de cliente (Miguel, 17/12) ----------
   Entrega: o campo "Cliente" procura pelo nome (cada palavra, sem acento) ou pelo celular (3 números ou mais).
   Retirada: o mesmo, no "Nome de quem fará a retirada" (escolher preenche o nome e o celular; sem cadastro, segue digitando).
   A lista vem do cadastro que o painel já tem (Fomito.clientes.lista). */
const sugCli = { lista: [], ativo: -1 };
function clientesParecidos(texto) {
  const t = String(texto || "").trim();
  if (!t) return [];
  const digitos = t.replace(/\D/g, "");
  const porCelular = digitos.length >= 3 && !/[a-zà-ú]/i.test(t);
  const palavras = t.split(/\s+/).map(Fomito.paraBusca).filter(Boolean);
  const achados = Fomito.clientes.lista().filter((c) => (porCelular
    ? String(c.telefone).includes(Fomito.clientes.soDigitos(digitos) || digitos)
    : palavras.every((p) => Fomito.paraBusca(c.nome).includes(p))));
  /* Quem começa com o que foi digitado vem primeiro, depois a ordem do cadastro (por nome) */
  const comeca = (c) => (porCelular ? String(c.telefone).startsWith(digitos) : Fomito.paraBusca(c.nome).startsWith(palavras[0] || ""));
  return [...achados.filter(comeca), ...achados.filter((c) => !comeca(c))].slice(0, 6);
}
function opcoesCliente(texto) {
  const t = String(texto || "").trim();
  if (!t) return [];
  const achados = clientesParecidos(t);
  const op = achados.map((c) => {
    const end = c.enderecos?.[0];
    return {
      tel: c.telefone,
      html: `<span class="sug-cliente__icone">${icone("usuario", "ic--sm")}</span>
        <span class="sug-cliente__texto"><b>${escNovo(c.nome)}</b><span class="pequeno suave">${Fomito.clientes.formatarTelefone(c.telefone)}${end && novo.modo === "entrega" ? ` · ${escNovo(Fomito.clientes.textoEndereco(end))}` : ""}</span></span>
        ${c.bloqueio || c.bloqueado ? `<span class="tag tag--vermelho">Bloqueado</span>` : c.convenio?.ativo ? `<span class="tag tag--azul">Convênio</span>` : ""}`,
    };
  });
  if (novo.modo !== "entrega") return op;
  const digitos = Fomito.clientes.soDigitos(t);
  const celularCompleto = !/[a-zà-ú]/i.test(t) && (digitos.length === 10 || digitos.length === 11);
  /* Celular completo que não está na lista: confere no servidor (pode ter sido cadastrado agora pelo app) */
  if (celularCompleto && !achados.some((c) => c.telefone === digitos)) {
    op.push({ procurar: digitos, html: `<span class="sug-cliente__icone">${icone("busca", "ic--sm")}</span><span class="sug-cliente__texto"><b>${Fomito.clientes.formatarTelefone(digitos)}</b><span class="pequeno suave">Procurar este celular no cadastro</span></span>` });
  }
  op.push({ novo: true, html: `<span class="sug-cliente__icone sug-cliente__icone--novo">${icone("mais", "ic--sm")}</span><span class="sug-cliente__texto"><b>Cadastrar cliente novo</b><span class="pequeno suave">${achados.length ? "Não é nenhum destes? Faça o cadastro" : "Nenhum cliente encontrado com esse nome ou celular"}</span></span>` });
  return op;
}
function pintarSugCli(campo) {
  const ul = $("#sugCli");
  if (!ul || !campo) return;
  const texto = campo.value.trim();
  if (!texto || !sugCli.lista.length) { ul.hidden = true; ul.innerHTML = ""; campo.setAttribute("aria-expanded", "false"); campo.removeAttribute("aria-activedescendant"); return; }
  ul.innerHTML = sugCli.lista.map((o, i) => `<li class="sug-cliente__item ${i === sugCli.ativo ? "ativa" : ""} ${o.novo ? "sug-cliente__item--novo" : ""}" role="option" id="sugCli-${i}" data-sug-cli="${i}" aria-selected="${i === sugCli.ativo}">${o.html}</li>`).join("");
  ul.hidden = false;
  campo.setAttribute("aria-expanded", "true");
  if (sugCli.ativo >= 0) { campo.setAttribute("aria-activedescendant", `sugCli-${sugCli.ativo}`); ul.querySelector(".ativa")?.scrollIntoView({ block: "nearest" }); }
  else campo.removeAttribute("aria-activedescendant");
}
function digitouSugCli(campo) {
  sugCli.lista = opcoesCliente(campo.value);
  sugCli.ativo = sugCli.lista.length ? 0 : -1;
  pintarSugCli(campo);
}
const campoSugCli = () => $("#nCli") || (novo?.modo === "balcao" ? $("#nNome") : null);
function escolherSugCli(i) {
  const o = sugCli.lista[i];
  if (!o) return;
  sugCli.lista = []; sugCli.ativo = -1;
  if (novo.modo === "balcao") {
    const c = Fomito.clientes.buscar(o.tel);
    if (!c) return;
    novo.nome = c.nome;
    novo.telBalcao = Fomito.clientes.formatarTelefone(c.telefone);
    $("#nNome").value = novo.nome;
    $("#nTelBalcao").value = novo.telBalcao;
    return pintarSugCli($("#nNome"));
  }
  if (o.novo) return abrirCadastroNovo();
  return escolherClienteNovo(o.tel || o.procurar, { cadastrarSeNaoAchar: !!o.procurar });
}
/* "Cadastrar cliente novo": o que foi digitado na busca já vai para o celular ou para o nome */
function abrirCadastroNovo() {
  const t = String(novo.buscaCli || "").trim();
  const temLetra = /[a-zà-ú]/i.test(t);
  novo.cliente = null;
  novo.buscou = true;
  novo.telefone = temLetra ? "" : Fomito.clientes.soDigitos(t);
  if (temLetra && !novo.nome.trim()) novo.nome = t.replace(/\s+/g, " ");
  novo.enderecoId = null;
  novo.novoEnd = null;
  renderLancarPedido();
  (temLetra || !novo.telefone ? $("#nTel") : $("#nNome"))?.focus();
}
function teclaSugCli(e) {
  const campo = e.target;
  if (campo !== campoSugCli()) return;
  const aberta = !$("#sugCli")?.hidden && sugCli.lista.length;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    if (!aberta) return;
    e.preventDefault();
    sugCli.ativo = Math.max(0, Math.min(sugCli.lista.length - 1, sugCli.ativo + (e.key === "ArrowDown" ? 1 : -1)));
    return pintarSugCli(campo);
  }
  if (e.key === "Enter") {
    if (!aberta) return;
    e.preventDefault();
    return escolherSugCli(Math.max(0, sugCli.ativo));
  }
  if (e.key === "Escape" && aberta) {
    /* Esc fecha só a lista (a janela continua aberta) */
    e.preventDefault();
    e.stopPropagation();
    sugCli.lista = []; sugCli.ativo = -1;
    pintarSugCli(campo);
  }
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
        <span class="pequeno suave">${semNenhum ? "Este cliente ainda não possui endereço salvo." : "O endereço fica salvo no cadastro do cliente."}</span>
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
  /* Promoção (07/12): a aba "Promoções" (automática) primeiro, com a etiqueta e o preço promocional */
  return (termo ? dados.produtos.filter((p) => !p.esgotado && Fomito.vendeSozinho(p) && Fomito.paraBusca(`${p.nome} ${p.desc || ""}`).includes(termo)) : Fomito.produtosDoLancar(Fomito.abaDoLancar(novo.cat)))
    .map((p) => {
      /* Só mostra quantos já estão no pedido; quem mexe na quantidade é a lista "Itens do pedido" */
      const noPedido = novo.linhas.filter((l) => l.id === p.id).reduce((s, l) => s + l.qtd, 0);
      /* Com tamanhos (ex.: suco 300 ml / 1 litro): um botão por tamanho, já com o preço dele */
      const tamanhos = Fomito.escolheTamanho(p) ? Fomito.tamanhosDo(p) : [];
      return `
        <div class="produto-seletor ${noPedido ? "ativo" : ""} ${tamanhos.length ? "produto-seletor--tamanhos" : ""}">
          ${Fomito.foto(p, 40)}
          <div class="pilha gap-0 flex-1 min-0"><span class="forte">${p.nome}${Fomito.etiquetaPromocao(p)}</span>
            <span class="pequeno suave">${Fomito.temTamanhos(p) && !tamanhos.length ? `${Fomito.textoTamanhos(p)} · ` : ""}${Fomito.precoVitrine(p)}${noPedido ? ` · <span class="personalizados">${noPedido} no pedido</span>` : ""}</span></div>
          ${tamanhos.length ? "" : `<div class="produto-seletor__acoes"><button class="btn btn--contorno btn--sm" data-adicionar-novo="${p.id}" title="Cada clique adiciona mais um item ao pedido">${icone("mais", "ic--sm")} Adicionar</button></div>`}
          ${tamanhos.length ? `<div class="produto-seletor__tamanhos">${tamanhos.map((t) => `
            <button class="btn btn--contorno btn--sm" data-adicionar-novo="${p.id}" data-tam="${t.id}" title="Cada clique adiciona mais um ${Fomito.nomeComTamanho(p, t.id)} ao pedido">${icone("mais", "ic--sm")} ${Fomito.nomeTamanho(t)} <span class="num suave">${moeda(Fomito.precoDoTamanho(p, t))}</span></button>`).join("")}</div>` : ""}
        </div>`;
    }).join("") || `<p class="pequeno fraco centro" style="padding:16px 0">Nenhum produto encontrado.</p>`;
}

/* Itens do pedido: cada item com a foto, o que foi mudado, o preço e − / +.
   O mesmo lanche pode estar em vários itens; o + repete a personalização daquele item. */
function itensDoNovo() {
  if (!novo.linhas.length && novo.editando) return `<span class="rotulo">Itens do pedido</span><p class="pequeno fraco itens-novo__vazio">Todos os itens foram removidos.</p>`;
  if (!novo.linhas.length) return `<span class="rotulo">Itens do pedido</span><p class="pequeno fraco itens-novo__vazio">Nenhum item ainda.</p>`;
  return `
    <span class="rotulo">Itens do pedido</span>
    <div class="itens-novo">
      ${novo.linhas.map((l, i) => `
        <div class="item-novo" data-item-novo="${i}">
          ${Fomito.foto(Fomito.comFotoDoTamanho(Fomito.produto(l.id), l.tam), 44)}
          <div class="pilha gap-0 flex-1 min-0">
            <span class="forte">${Fomito.nomeComTamanho(Fomito.produto(l.id), l.tam)}</span>
            ${Fomito.ajustesItemHtml(l, { completo: true })}
            <button class="link pequeno link-editar" data-editar-linha="${i}" aria-label="${P().simples(l) ? "Personalizar" : "Editar"} ${escNovo(Fomito.nomeComTamanho(Fomito.produto(l.id), l.tam))}">${icone("editar", "ic--sm")}${P().simples(l) ? "Personalizar" : "Editar"}</button>
          </div>
          <div class="pilha gap-6 alinha-fim">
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
   Editar muda só aquele item, no mesmo lugar (não junta com outro igual na tela; paraEnviar junta ao lançar).
   A janela abre já preenchida e o botão vira "Salvar alterações · R$ X" (07/12); Cancelar, ✕ ou Esc não mudam nada.
   Vale no Lançar pedido, no Lançar itens da mesa e no Editar pedido (só em Novos e com os valores). */
async function personalizarNovo({ id, indice = null, tam = null }) {
  const atual = indice != null ? novo.linhas[indice] : tam ? { qtd: 1, tam } : null; // tam: tocou num tamanho e ainda falta escolher (ex.: o espeto)
  /* Esgotou depois de entrar no pedido: não abre a janela; fica só remover. No Editar pedido, o que o cliente já tinha
     pedido continua valendo mesmo esgotado (o servidor aceita: aceitarEsgotados), e aí a janela abre. */
  const produto = indice != null && Fomito.produto(atual.id);
  if (produto?.esgotado && !(novo.editando && novo.pedido.itens.some((i) => Number(i[0]) === produto.id))) return toast(Fomito.avisoEsgotado(produto), "info");
  const r = await P().abrir(indice != null ? atual.id : id, atual);
  if (!r || !novo || !$("#lancarPedido")) return;
  if (indice != null) novo.linhas[indice] = r;
  else novaLinha(r);
  atualizarItensNovo(indice != null ? null : novo.linhas.length - 1);
}

/* Etapa 5 · lote 5b: a taxa de entrega que o rodapé MOSTROU (novo.taxaMostrada) é a que vai no taxaVista.
   Se a loja mudar a taxa com a janela aberta, o total passa a mostrar a nova com um aviso (fica até lançar). */
function avisoTaxaDoRodape() {
  if (novo.editando || novo.modo !== "entrega") return "";
  const taxa = taxaNovo();
  if (novo.taxaMostrada != null && Math.round(novo.taxaMostrada * 100) !== Math.round(taxa * 100)) novo.avisoTaxa = { de: novo.taxaMostrada, para: taxa };
  novo.taxaMostrada = taxa;
  const a = novo.avisoTaxa;
  return a && Math.round(a.para * 100) === Math.round(taxa * 100)
    ? `<span class="form-erro" style="flex-basis:100%">A taxa de entrega mudou de ${a.de > 0 ? moeda(a.de) : "frete grátis"} para ${taxa > 0 ? moeda(taxa) : "frete grátis"}. Confira o total.</span>`
    : "";
}

function rodapeLancar() {
  const itens = itensNovo();
  const avisoTaxa = avisoTaxaDoRodape();
  return `
    <div class="pilha gap-2 flex-1 min-0">
      <span class="pequeno suave corta">${itens.length ? resumoNovo() : "Nenhum item adicionado"}</span>
      <span class="linha gap-8 quebra"><span class="forte">Total</span><span class="preco">${moeda(totalNovo())}</span>${novo.modo === "entrega" ? `<span class="pequeno fraco">${taxaNovo() > 0 ? `com taxa de ${moeda(taxaNovo())}` : "sem taxa de entrega"}</span>` : ""}${novo.editando && Math.abs(totalNovo() - novo.pedido.total) > 0.005 ? `<span class="pequeno suave">· antes era ${moeda(novo.pedido.total)}</span>` : ""}${avisoTaxa}</span>
    </div>
    <span class="lancar__botoes">
      ${novo.editando ? `<button class="btn btn--contorno" data-fechar-lancar>Cancelar</button>` : novo.modo === "mesa" || noConvenioNovo() ? "" : `<button class="btn btn--contorno" data-confirmar-novo data-ja-pago ${itens.length ? "" : "disabled"} title="O cliente já pagou (ex.: Pix por telefone): o motoboy ou a retirada não cobra">${icone("dinheiro", "ic--sm")} Já foi pago</button>`}
      <button class="btn btn--primario" data-confirmar-novo ${itens.length ? "" : "disabled"}>${icone("check", "ic--sm")} ${novo.editando ? "Salvar mudanças" : novo.mesaFixa ? "Enviar para a cozinha" : "Lançar pedido"}</button>
    </span>`;
}

/** Resumo do rodapé por produto: "3× X-Burger, 1× Coca" (mesmo com itens separados) */
function resumoNovo() {
  const porProduto = new Map(); // por produto e tamanho: "2× Suco de laranja 300 ml"
  novo.linhas.forEach((l) => { const nome = Fomito.nomeComTamanho(Fomito.produto(l.id), l.tam); porProduto.set(nome, (porProduto.get(nome) || 0) + l.qtd); });
  return [...porProduto].map(([nome, q]) => `${q}× ${nome}`).join(", ");
}

/* ---------- Convênio no Lançar pedido (Miguel, 09/12) ----------
   Entrega: cliente buscado pelo telefone e com convênio → "Convênio" na forma de pagamento.
   Retirada: "Pagamento" → "No convênio" e escolhe o cliente conveniado na lista (o nome e o celular vêm dele).
   Nada é cobrado: o valor vai para a conta do convênio do cliente (o servidor confere o convênio e o limite). */
let conveniados = null;
function carregarConveniados() {
  Fomito.api("GET", "/convenios/nomes").then((l) => {
    conveniados = l || [];
    if (novo?.modo === "balcao" && $("#lancarPedido") && !novo.editando) renderLancarPedido();
  }).catch(() => { conveniados = conveniados || []; });
}
const avisoConvenioNovo = (extra) => `<div class="aviso aviso--convenio">${icone("convenio", "ic--sm")}<span><b>Convênio:</b> não cobre o cliente. O valor vai para a conta do convênio dele. ${extra}</span></div>`;
function blocoConvenioBalcao() {
  if (!conveniados?.length) return "";
  const opcoes = conveniados.map((c) => `<option value="${escNovo(c.telefone)}" ${c.telefone === novo.convTel ? "selected" : ""}>${escNovo(c.nome)}${c.empresa ? ` · ${escNovo(c.empresa)}` : ""}</option>`).join("");
  return `
    <div class="campo"><label for="nPagBalcao">Pagamento</label>
      <select id="nPagBalcao" class="input"><option value="" ${novo.convBalcao ? "" : "selected"}>Na retirada</option><option value="convenio" ${novo.convBalcao ? "selected" : ""}>No convênio</option></select></div>
    ${novo.convBalcao ? `
    <div class="campo"><label for="nConvTel">Cliente do convênio</label>
      <select id="nConvTel" class="input"><option value="" ${novo.convTel ? "" : "selected"}>Escolha o cliente</option>${opcoes}</select></div>
    ${avisoConvenioNovo("Na retirada, só confirme a entrega.")}` : ""}`;
}
/** O pedido vai no convênio (para esconder o "Já foi pago") */
const noConvenioNovo = () => !novo.editando && ((novo.modo === "entrega" && novo.pag === "convenio") || (novo.modo === "balcao" && novo.convBalcao));

const END_VAZIO = { apelido: "", rua: "", numero: "", bairro: "", compl: "", ref: "" };
/* Escolheu um cliente na busca: os endereços e o convênio vêm do servidor (sempre atualizados).
   cadastrarSeNaoAchar: celular completo digitado que não está no cadastro → abre o cadastro já com ele */
async function escolherClienteNovo(telefone, { cadastrarSeNaoAchar = false } = {}) {
  const tel = Fomito.clientes.soDigitos(telefone);
  if (!Fomito.clientes.telefoneValido(tel)) return toast("Digite o celular com DDD", "info");
  const achado = await Fomito.clientes.buscarRemoto(tel);
  if (!novo || !$("#lancarPedido")) return;
  if (!achado) {
    if (!cadastrarSeNaoAchar) return toast("Este cliente não foi encontrado. A tela será atualizada.", "info");
    novo.buscaCli = tel;
    toast("Celular sem cadastro. Preencha os dados para cadastrar o cliente.", "info");
    return abrirCadastroNovo();
  }
  novo.telefone = tel;
  novo.cliente = achado;
  novo.buscou = true;
  /* Cliente bloqueado no menu Clientes (11/12): a loja pode lançar, mas fica sabendo */
  if (novo.cliente?.bloqueado) toast(`Atenção: ${novo.cliente.nome} está bloqueado para pedidos pelo app. Motivo: ${novo.cliente.bloqueado.motivo}`, "info");
  if (novo.pag === "convenio" && !novo.cliente?.convenio) { novo.pag = ""; acertarPagNovo(); }
  novo.enderecoId = novo.cliente?.enderecos[0]?.id ?? null;
  /* Cadastro sem endereço (feito pela mesa ou pelo menu Clientes): o formulário já abre */
  novo.novoEnd = novo.cliente && !novo.cliente.enderecos.length ? { ...END_VAZIO } : null;
  renderLancarPedido();
}

/* "Já foi pago": o cliente pagou antes (ex.: Pix por telefone, ou pagou no balcão antes de ficar pronto).
   Abre a mesma janela de pagamento do painel (forma, dinheiro com troco, cobrar outro valor e caixa). */
function janelaJaPagoNovo(total) {
  return janelaPagamento({
    titulo: "Lançar pedido já pago",
    subtitulo: novo.modo === "entrega" ? "Entrega" : "Retirada",
    total,
    combinado: novo.modo === "entrega" ? "O motoboy só entrega: não cobra nada." : "Na retirada, o cliente não paga novamente.",
    canal: novo.modo === "entrega" ? "entrega" : "balcao", antecipado: true, // lote 8: "Pago no app" só aqui (pedido de outro app lançado pela loja)
    forma: novo.modo === "entrega" ? novo.pag : "",
    botao: "Lançar pedido pago",
    ajuste: true,
    partes: true, // 18/12: pago em mais de uma forma (ex.: R$ 17 no Pix e o resto em dinheiro)
    restoDepois: novo.modo === "entrega" ? "a entrega" : "a retirada", // 18/12: pagou só uma parte (o resto na entrega ou na retirada)
  });
}

async function confirmarNovo(jaPago = false) {
  if (novo.editando) return salvarEdicao();
  const base = { itens: itensNovo() };
  if (novo.modo === "entrega") {
    if (!novo.buscou) return toast("Escolha o cliente: busque pelo nome ou pelo celular", "info");
    let c = novo.cliente;
    if (!c) {
      novo.telefone = Fomito.clientes.soDigitos($("#nTel").value);
      if (!Fomito.clientes.telefoneValido(novo.telefone)) return toast("Digite o celular do cliente com DDD", "info");
      /* O celular já tem cadastro: usa o cadastro que existe (não cria outro nem mistura os dados) */
      const jaTem = await Fomito.clientes.buscarRemoto(novo.telefone);
      if (!$("#lancarPedido")) return;
      if (jaTem) {
        toast(`Este celular já está cadastrado em nome de ${jaTem.nome}. Confira o endereço e lance o pedido.`, "info");
        return escolherClienteNovo(novo.telefone);
      }
      const nome = $("#nNome").value.trim(), rua = $("#nRua").value.trim(), numero = $("#nNumero").value.trim(), bairro = $("#nBairro").value.trim();
      const cpf = $("#nCpf").value.replace(/\D/g, "");
      if (!nome || !rua || !numero || !bairro) return toast("Preencha o nome, a rua, o número e o bairro do cliente", "info");
      if (cpf && cpf.length !== 11) return toast("O CPF deve ter 11 dígitos. Confira o número ou deixe o campo em branco (é opcional).", "info");
      const compl = ($("#nCompl")?.value || "").trim(), ref = ($("#nRef")?.value || "").trim();
      c = await Fomito.clientes.cadastrar({ telefone: novo.telefone, nome, cpf, endereco: { apelido: "Casa", rua, numero, bairro, compl, ref } });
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
    if (novo.pag === "convenio" && !c.convenio) return toast("Este cliente não tem convênio. Escolha outra forma de pagamento.", "info");
    const troco = novo.pag === "dinheiro" ? Fomito.valor(novo.troco) || null : null;
    Object.assign(base, { cliente: c.nome, modo: "entrega", telefone: Fomito.clientes.formatarTelefone(c.telefone), rua: e.rua, numero: e.numero, compl: e.compl, bairro: e.bairro, ref: e.ref, pag: novo.pag, troco });
  } else if (novo.modo === "mesa") {
    /* Mesa não vira pedido solto: entra na comanda da mesa */
    const aberta = Fomito.comandas.daMesa(novo.mesa);
    const tel = String(novo.telMesa || "").replace(/\D/g, "");
    if (!aberta?.nome && novo.nome.trim().length < 2) return toast("Informe o nome do cliente para abrir a comanda", "info");
    if (tel && ![10, 11].includes(tel.length)) return toast("Celular inválido. Informe o DDD e o número ou deixe o campo em branco", "info");
    /* Comanda aberta pelo cliente: o atendente pergunta a palavra-chave a ele antes de lançar */
    if (aberta?.palavraTrancada && !(await Fomito.comandas.liberarEquipe(novo.mesa))) return;
    const c = await Fomito.comandas.lancar(novo.mesa, itensNovo(), aberta?.nome ? {} : { nome: novo.nome.trim(), telefone: tel });
    $("#lancarPedido")?.remove();
    renderPedidos();
    if (c?.repetida) return toast(Fomito.textoRepetido(c), "info"); // Lote 3C: a rodada JÁ estava lançada (reenvio)
    return toast(`Itens lançados na comanda da ${Fomito.comandas.mesaTexto(novo.mesa)}`, "mesa");
  } else {
    const tel = String(novo.telBalcao || "").replace(/\D/g, "");
    if (novo.convBalcao) {
      /* Retirada no convênio: o nome e o celular são os do cliente conveniado (o nome digitado vale, se houver) */
      const conv = (conveniados || []).find((c) => c.telefone === novo.convTel);
      if (!conv) return toast("Escolha o cliente do convênio", "info");
      Object.assign(base, { cliente: novo.nome.trim() || conv.nome, modo: "local", pag: "convenio", telefone: conv.telefone });
    } else {
    if (tel && ![10, 11].includes(tel.length)) return toast("Celular inválido. Informe o DDD e o número ou deixe o campo em branco", "info");
    Object.assign(base, { cliente: novo.nome.trim() || "Retirada", modo: "local", pag: null, ...(tel ? { telefone: tel } : {}) });
    }
  }
  let pago = null;
  if (jaPago && base.pag !== "convenio") {
    const totalMostrado = Math.round(totalNovo() * 100) / 100; // o total da janela "Já foi pago" (esperado: o servidor confere)
    pago = await janelaJaPagoNovo(totalMostrado);
    if (!pago || !$("#lancarPedido")) return;
    base.pagoAntes = pago.parcial
      ? { parcial: true, pagamentos: pago.pagamentos, esperado: totalMostrado } // 18/12: só uma parte agora; o resto na entrega ou na retirada
      : pago.emPartes
      ? { pagamentos: pago.pagamentos, ajuste: pago.ajuste, esperado: totalMostrado } // 18/12: em partes (um lançamento por forma)
      : { forma: pago.forma, recebido: pago.recebido, ajuste: pago.ajuste, caixa: pago.caixa, esperado: totalMostrado };
    /* o combinado passa a ser a forma que pagou; pago só uma parte: fica a forma escolhida para o resto (sem troco: o motoboy vê na hora) */
    if (base.modo === "entrega") Object.assign(base, { pag: pago.parcial ? base.pag : pago.emPartes ? pago.pagamentos[0].forma : pago.forma, troco: null });
  }
  /* taxaVista (Etapa 5 · lote 5): a taxa que o rodapé mostrou; se a loja mudou, o servidor recusa com 409 */
  if (base.modo === "entrega") base.taxaVista = novo.taxaMostrada ?? taxaNovo();
  let criado;
  try {
    criado = await Fomito.pedidos.criar({ ...base, painel: true }); // com a chave do envio (Etapa 4, Lote 3C)
  } catch (err) {
    if (err.codigo !== "taxa_mudou") throw err;
    /* A taxa mudou com a janela aberta: busca o cardápio de novo, atualiza o total e pede a confirmação */
    await Fomito.sincronizar().catch(() => {});
    if (!$("#lancarPedido")) return;
    renderLancarPedido();
    const taxa = taxaNovo();
    const texto = `${taxa > 0 ? `A taxa de entrega agora é ${moeda(taxa)}` : "A entrega agora é grátis"}. O novo total do pedido é ${moeda(totalNovo())}.${jaPago ? " Registre o pagamento novamente com o valor atualizado." : ""}`;
    if (!(await Fomito.confirmar("Taxa de entrega atualizada", texto, "Lançar pedido", false)) || !$("#lancarPedido")) return;
    novo.taxaMostrada = taxa; // a pessoa confirmou o total com a taxa nova
    return confirmarNovo(jaPago);
  }
  const { num } = criado;
  pedidosSincronizados();
  $("#lancarPedido")?.remove();
  renderPedidos();
  if (criado.repetido) return toast(Fomito.textoRepetido(criado), "info"); // Lote 3C: o pedido JÁ estava lançado (reenvio)
  toast(pago ? `Pedido #${num} lançado em Novos · já pago no ${(Fomito.formaPag(pago.forma)?.nome || pago.forma).toLowerCase().replace(/^pix$/, "Pix")}` : `Pedido #${num} lançado em Novos`, "check");
}

/* A loja mudou o cardápio (ex.: a taxa de entrega) com a janela aberta: o rodapé redesenha o total na hora */
document.addEventListener("fomito:loja", () => {
  if (novo && !novo.editando && $("#rodapeLancar")) $("#rodapeLancar").innerHTML = rodapeLancar();
});

function cliqueLancar(e) {
  const alvo = (sel) => e.target.closest(sel);
  if (e.target.id === "lancarPedido" || alvo("[data-fechar-lancar]")) {
    if (enviandoNovo()) return toast(AGUARDE_ENVIO, "info"); // não fecha com o envio no ar
    esquecerChavesNovo(); // fechou a janela: as chaves guardadas do pedido e da rodada (Lote 3C) vão junto
    return $("#lancarPedido").remove();
  }
  if (alvo("[data-minimizar-lancar]")) return minimizarLancar();
  if (alvo("[data-modo-novo]")) { novo.modo = alvo("[data-modo-novo]").dataset.modoNovo; acertarPagNovo(); return renderLancarPedido(); }
  if (alvo("[data-sug-cli]")) return escolherSugCli(Number(alvo("[data-sug-cli]").dataset.sugCli));
  if (alvo("[data-trocar-cliente]")) {
    Object.assign(novo, { buscou: false, cliente: null, enderecoId: null, novoEnd: null, telefone: "" });
    if (novo.pag === "convenio") { novo.pag = ""; acertarPagNovo(); }
    renderLancarPedido();
    const campo = $("#nCli");
    if (campo) { campo.focus(); campo.select(); digitouSugCli(campo); }
    return;
  }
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
    const p = Fomito.produto(id);
    const tam = alvo("[data-adicionar-novo]").dataset.tam || Fomito.tamanhoQueSobrou(p); // botão do tamanho (ex.: suco 300 ml)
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
  if (alvo("[data-confirmar-novo]")) return confirmarNovo(!!alvo("[data-ja-pago]"));
}

function digitacaoLancar(e) {
  const t = e.target;
  if (t.id === "nTel") { t.value = Fomito.clientes.formatarTelefone(t.value); novo.telefone = Fomito.clientes.soDigitos(t.value); }
  if (t.id === "nCli") { novo.buscaCli = t.value; digitouSugCli(t); }
  if (t.id === "nNome") { novo.nome = t.value; if (novo.modo === "balcao") digitouSugCli(t); }
  if (t.id === "nTelMesa") novo.telMesa = t.value;
  if (t.id === "nTelBalcao") novo.telBalcao = t.value;
  /* Cliente novo da entrega: guarda o que foi digitado (trocar o pagamento redesenha a janela) */
  if (t.id === "nCpf") novo.cpf = t.value;
  if (t.id === "nRua") novo.end.rua = t.value;
  if (t.id === "nNumero") novo.end.numero = t.value;
  if (t.id === "nBairro") novo.end.bairro = t.value;
  if (t.id === "nCompl") novo.end.compl = t.value;
  if (t.id === "nRef") novo.end.ref = t.value;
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
  if (t.id === "nPagBalcao") { novo.convBalcao = t.value === "convenio"; renderLancarPedido(); }
  if (t.id === "nConvTel") novo.convTel = t.value;
  if (t.id === "nBusca") { novo.busca = t.value; $("#seletorProdutos").innerHTML = seletorProdutos(); }
}

document.addEventListener("click", (e) => {
  if (e.target.closest("[data-lancar-pedido]")) abrirLancarPedido();
});

/* Esc fecha o painel lateral ou a janela de lançar pedido */
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (document.querySelector(".folha.receber")) return; // a janela de pagamento por cima fecha sozinha
  const aberta = [...document.querySelectorAll(".sobreposicao--lado, #lancarPedido")].pop();
  if (!aberta) return;
  if (aberta.id === "lancarPedido") {
    if (enviandoNovo()) { e.preventDefault(); return toast(AGUARDE_ENVIO, "info"); } // não fecha com o envio no ar
    esquecerChavesNovo();
  }
  aberta.remove();
  e.preventDefault(); // a janela da mesa (atrás) continua aberta
});

/* ---------- 4. MINIMIZAR O LANÇAR PEDIDO (Miguel, 11/12: pedido do 3 Irmãos) ----------
   A atendente está lançando um pedido (ex.: o cliente foi ver o que mais quer), chega outro no telefone:
   "Minimizar" guarda a janela do jeito que está (tipo, cliente, endereço, itens com a personalização, pagamento e troco)
   numa ficha no canto de baixo da tela. Ela lança o outro pedido e depois clica na ficha para continuar o primeiro.
   • Pode haver vários minimizados ao mesmo tempo (até MAX_MINIMIZADOS).
   • Trocar de tela no painel não perde nada, e recarregar a página também não (ficam guardados neste computador,
     para o usuário que entrou, por até 12 horas).
   • Abrir uma ficha com outro pedido aberto: o aberto é minimizado sozinho (se já tiver algo), e a ficha abre.
   • Editar pedido (Novos) não minimiza: é uma mudança rápida num pedido que já existe. */
const MAX_MINIMIZADOS = 8;
const VALIDADE_MINIMIZADO = 12 * 60 * 60 * 1000;
let minimizados = [];
const chaveMinimizados = () => `fomito.lancarMinimizados.${usuarioLogado?.usuario || usuarioLogado?.nome || ""}`;
const salvarMinimizados = () => {
  try { minimizados.length ? localStorage.setItem(chaveMinimizados(), JSON.stringify(minimizados)) : localStorage.removeItem(chaveMinimizados()); } catch { /* sem armazenamento: fica só na memória */ }
};
/** Chamado pelo painel.js ao abrir: traz de volta o que ficou minimizado antes de recarregar a página */
function iniciarMinimizados() {
  try { minimizados = JSON.parse(localStorage.getItem(chaveMinimizados()) || "[]").filter((m) => m?.novo && Date.now() - (m.em || 0) < VALIDADE_MINIMIZADO); } catch { minimizados = []; }
  salvarMinimizados();
  renderMinimizados();
}

/** O pedido aberto já tem alguma coisa (item, telefone, nome)? Vazio não vira ficha. */
const temAlgoNoNovo = (n) => !!(n && (n.linhas.length || n.buscou || String(n.telefone || "").trim() || String(n.buscaCli || "").trim() || String(n.nome || "").trim() || String(n.telMesa || "").trim() || String(n.telBalcao || "").trim()));

/* Guarda a janela aberta como ficha. silencioso: troca de ficha (não mostra aviso) */
function minimizarLancar({ silencioso = false } = {}) {
  if (!novo || novo.editando) return false;
  if (enviandoNovo()) { toast(AGUARDE_ENVIO, "info"); return false; }
  /* O celular do cadastro novo e o que foi digitado na busca também voltam */
  const tel = $("#nTel");
  if (tel) novo.telefone = Fomito.clientes.soDigitos(tel.value);
  const busca = $("#nCli");
  if (busca) novo.buscaCli = busca.value;
  if (!temAlgoNoNovo(novo)) {
    if (!silencioso) toast("Este pedido ainda está vazio: não há o que minimizar.", "info");
    return false;
  }
  if (minimizados.length >= MAX_MINIMIZADOS) {
    toast(`Já há ${MAX_MINIMIZADOS} pedidos minimizados. Termine ou descarte algum antes de minimizar outro.`, "info");
    return false;
  }
  minimizados.push({ id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, em: Date.now(), novo: JSON.parse(JSON.stringify(novo)) });
  salvarMinimizados();
  esquecerChavesNovo();
  $("#lancarPedido")?.remove();
  novo = null;
  renderMinimizados();
  if (!silencioso) toast("Pedido minimizado. Ele ficou no canto de baixo da tela: clique nele para continuar.", "check");
  return true;
}

/* Clicou numa ficha: volta o pedido com tudo como estava */
function voltarMinimizado(id) {
  const m = minimizados.find((x) => x.id === id);
  if (!m) return;
  if (!Fomito.turno.conferir({ novo: true })) return; // como o Lançar pedido: só com o caixa de hoje aberto
  if (enviandoNovo()) return toast(AGUARDE_ENVIO, "info");
  if ($("#lancarPedido")) {
    if (novo?.editando) return toast("Termine ou feche a edição do pedido antes de abrir um pedido minimizado.", "info");
    if (temAlgoNoNovo(novo) && !minimizarLancar({ silencioso: true })) return;
    esquecerChavesNovo();
    $("#lancarPedido")?.remove();
  }
  minimizados = minimizados.filter((x) => x.id !== id);
  salvarMinimizados();
  esquecerChavesNovo();
  novo = m.novo;
  /* Um produto que saiu do cardápio enquanto o pedido estava minimizado fica de fora */
  const fora = novo.linhas.filter((l) => !Fomito.produto(l.id));
  novo.linhas = novo.linhas.filter((l) => Fomito.produto(l.id));
  carregarConveniados();
  montarJanelaLancar();
  renderMinimizados();
  if (fora.length) toast(`${fora.length === 1 ? "Um item saiu" : `${fora.length} itens saíram`} do cardápio e ficou fora do pedido`, "info");
}

async function descartarMinimizado(id) {
  const m = minimizados.find((x) => x.id === id);
  if (!m) return;
  const { titulo } = resumoMinimizado(m.novo);
  if (!(await Fomito.confirmar("Descartar este pedido?", `O pedido minimizado (${titulo}) será apagado, com os itens que já estavam nele. Nada foi enviado para a cozinha.`, "Descartar pedido"))) return;
  minimizados = minimizados.filter((x) => x.id !== id);
  salvarMinimizados();
  renderMinimizados();
}

/* Texto da ficha: "Entrega · Maria" / "3 itens · R$ 45,00" */
function resumoMinimizado(n) {
  const linhas = n.linhas.filter((l) => Fomito.produto(l.id));
  const qtd = linhas.reduce((s, l) => s + l.qtd, 0);
  const taxa = n.modo === "entrega" ? Number(dados.lanchonete.taxaEntrega) || 0 : 0;
  const total = linhas.reduce((s, l) => s + P().preco(l), 0) + (qtd ? taxa : 0);
  const quem = n.modo === "entrega"
    ? (n.cliente?.nome || (n.buscou ? String(n.nome || "").trim() : "") || (n.telefone ? Fomito.clientes.formatarTelefone(n.telefone) : "") || String(n.buscaCli || "").trim() || "sem cliente ainda")
    : n.modo === "mesa" ? (Fomito.comandas.daMesa(n.mesa)?.nome || String(n.nome || "").trim())
    : (String(n.nome || "").trim() || "sem nome");
  const tipo = n.modo === "entrega" ? "Entrega" : n.modo === "mesa" ? Fomito.comandas.mesaTexto(n.mesa) : "Retirada";
  return {
    icone: n.modo === "entrega" ? "entrega" : n.modo === "mesa" ? "mesa" : "loja",
    titulo: quem ? `${tipo} · ${quem}` : tipo,
    sub: qtd ? `${qtd} ${qtd === 1 ? "item" : "itens"} · ${moeda(total)}` : "Nenhum item ainda",
  };
}

function renderMinimizados() {
  let barra = $("#lancarMinimizados");
  document.body.classList.toggle("tem-minimizados", minimizados.length > 0);
  if (!minimizados.length) return barra?.remove();
  if (!barra) {
    barra = document.createElement("div");
    barra.id = "lancarMinimizados";
    barra.className = "minimizados";
    barra.setAttribute("aria-label", "Pedidos minimizados");
    document.body.appendChild(barra);
    barra.addEventListener("click", (e) => {
      const descartar = e.target.closest("[data-descartar-minimizado]");
      if (descartar) return descartarMinimizado(descartar.dataset.descartarMinimizado);
      const voltar = e.target.closest("[data-voltar-minimizado]");
      if (voltar) voltarMinimizado(voltar.dataset.voltarMinimizado);
    });
  }
  barra.innerHTML = `
    <span class="minimizados__titulo">${icone("minimizar", "ic--sm")}${minimizados.length === 1 ? "Pedido minimizado" : `${minimizados.length} pedidos minimizados`}</span>
    ${minimizados.map((m) => {
      const r = resumoMinimizado(m.novo);
      return `
      <div class="minimizado">
        <button class="minimizado__abrir" data-voltar-minimizado="${escNovo(m.id)}" title="Continuar este pedido (minimizado às ${hora(m.em)})">
          <span class="minimizado__icone">${icone(r.icone, "ic--sm")}</span>
          <span class="pilha gap-0 min-0"><span class="forte corta">${escNovo(r.titulo)}</span><span class="pequeno suave corta">${r.sub}</span></span>
        </button>
        <button class="minimizado__descartar" data-descartar-minimizado="${escNovo(m.id)}" title="Descartar este pedido" aria-label="Descartar o pedido ${escNovo(r.titulo)}">${icone("fechar", "ic--sm")}</button>
      </div>`;
    }).join("")}`;
}

/* O cardápio mudou (preço, produto que saiu): as fichas refazem o total */
document.addEventListener("fomito:loja", () => { if (minimizados.length) renderMinimizados(); });

/** A última mensagem do WhatsApp do pedido e se ela chegou (10/12) */
function textoWhatsPedido(p) {
  const t = Fomito.esc(p.whats);
  if (p.whatsSit === "falhou") return `A mensagem "${t}" não chegou ao cliente: ${Fomito.esc(p.whatsErro || "o WhatsApp recusou")}.`;
  if (p.whatsSit === "lida") return `Última mensagem: ${t} (o cliente leu)`;
  if (p.whatsSit === "entregue") return `Última mensagem: ${t} (chegou ao cliente)`;
  if (p.whatsSit === "enviada") return `Última mensagem enviada: ${t} (o celular do cliente ainda não confirmou)`;
  return `Última mensagem enviada: ${t}`;
}
