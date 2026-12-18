/* ==========================================================================
   FOMITO · PEDIDOS DE ENTREGA E BALCÃO
   --------------------------------------------------------------------------
   Os pedidos das mesas ficam nas comandas (comandas.js). Aqui ficam os
   pedidos de ENTREGA e de BALCÃO, os mesmos para:
     • o cliente, que pediu pelo cardápio e acompanha o status;
     • o painel, onde o atendente ACEITA e marca PRONTO;
     • o motoboy, que SAI PARA ENTREGA, recebe o pagamento e FINALIZA.

   Caminho do pedido de entrega:
     novo → preparo → pronto → rota → concluido
     (painel)  (painel)  (motoboy) (motoboy, com o pagamento)

   Os pedidos ficam no banco (tabela "pedidos"). As telas leem de
   Fomito.estado.pedidos, que o servidor atualiza a cada 3 segundos.
   Preço e total são calculados no servidor, com o cardápio de lá.
   ========================================================================== */

window.Fomito = window.Fomito || {};

(() => {
  /* ---------- Contas ----------
     Cada item guarda o preço da hora do pedido: [id, qtd, extras, obs, preço unitário, nome] */
  const precoItem = ([id, qtd, extras = [], , preco]) => {
    if (preco != null) return preco * qtd;
    const p = Fomito.produto(id);
    return (p.preco + Fomito.somaAdicionais(p, extras)) * qtd;
  };
  /* Pedido sem valores (perfil Cozinha, 07/12: o servidor manda semValores, sem preço nem total): nada de somar pelo cardápio de agora */
  const total = (p) => (p.semValores ? null : p.total ?? p.itens.reduce((s, item) => s + precoItem(item), 0) + (p.modo === "entrega" ? Fomito.dados.lanchonete.taxaEntrega : 0));
  const qtdItens = (p) => p.itens.reduce((s, [, qtd]) => s + qtd, 0);
  /** Endereço numa linha: "Rua Pará, 77, Casa 2, Centro" */
  const textoEndereco = (p) => [p.rua, p.compl, p.bairro].filter(Boolean).join(", ");

  /* Desconto ou acréscimo dado pelo administrador (botão "Pagamento" do cartão): diferença e valor que o cliente paga */
  const difAjuste = (p) => (p.ajustePedido ? (p.ajustePedido.tipo === "acrescimo" ? 1 : -1) * p.ajustePedido.valor : 0);
  const aCobrar = (p) => (p.semValores ? null : Math.round((total(p) + difAjuste(p)) * 100) / 100);
  /** Pago antes do fim (botão "Pagamento" ou "Já foi pago" do Lançar pedido): na entrega ou na retirada não se cobra de novo */
  const pagoAntes = (p) => !!(p.pagoAntecipado || p.pagoAntes) && p.status !== "cancelado";
  /** Quanto o cliente pagou de verdade (ou vai pagar): o "outro valor" do pagamento (ajusteValor), senão o valor a cobrar.
      Use em toda tela que mostra o valor pago (cartão, detalhe, motoboy, cupom, app do cliente). */
  /* Pago só uma parte antes (Miguel, 18/12): ex.: R$ 80 no Pix antes e os R$ 20 que faltam na entrega ou na retirada.
     O pedido guarda adiantado { valor, pagamentos, em, por }. temParte: ainda não foi concluído (na conclusão, as partes de
     antes e as de agora vão para pagamentos[]); parteAberta: o valor já pago que sai da cobrança (aReceber). */
  const temParte = (p) => !!p.adiantado && p.status !== "concluido" && !p.pagamentos?.length;
  const parteAberta = (p) => (temParte(p) && p.status !== "cancelado" ? Number(p.adiantado.valor) || 0 : 0);
  /** O que falta cobrar (motoboy, retirada, Registrar pagamento): o valor a cobrar menos a parte paga antes */
  const aReceber = (p) => (p.semValores ? null : Math.round((aCobrar(p) - parteAberta(p)) * 100) / 100);
  const valorPago = (p) => (temParte(p) ? Number(p.adiantado.valor) || 0 : p.ajusteValor?.cobrado ?? aCobrar(p));

  /* Etapa 3: as formas do pagamento já recebido. A venda da Frente de caixa e a retirada paga em várias formas guardam
     pagamentos[] (pagoCom = "misto" com mais de uma); as outras, só a forma em pagoCom. [{ forma, nome, valor, recebido, troco }] */
  const nomeForma = (id) => (id === "convenio" ? "Convênio" : Fomito.formaPag(id)?.nome || Fomito.caixa?.FORMAS_TODAS?.[id] || id);
  const formasPagas = (p) => (Array.isArray(p.pagamentos) && p.pagamentos.length
    ? p.pagamentos
    : temParte(p) ? p.adiantado.pagamentos || []
    : p.pagoCom && p.pagoCom !== "misto" ? [{ forma: p.pagoCom, valor: valorPago(p), recebido: p.recebido, troco: p.trocoDado }] : [])
    .map((x) => ({ ...x, nome: nomeForma(x.forma) }));
  /** Texto curto: "pix", "cartão de crédito" ou "misto (dinheiro R$ 20,00 · Pix R$ 15,00)" */
  const textoFormas = (p) => {
    const lista = formasPagas(p);
    const min = (n) => n.toLowerCase().replace(/^pix$/, "Pix");
    if (lista.length > 1) return `misto (${lista.map((x) => `${min(x.nome)} ${Fomito.moeda(Number(x.valor) || 0)}`).join(" · ")})`;
    return lista[0] ? min(lista[0].nome) : "";
  };
  /** Já pago (18/12, pedido do Miguel: "Total 50 / Pix 25 / Dinheiro 25"): a listinha do valor pago, uma linha por forma.
      HTML (pedido__situacao do painel): Total em negrito; no dinheiro, "recebeu X, troco Y" pequeno embaixo. */
  const listaPago = (p, { curto = false } = {}) => { // curto: no cartão, sem o "recebeu / troco"
    const esc = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const linhas = formasPagas(p).map((x) => `<div class="pago-lista__linha"><span>${esc(x.nome)}${!curto && x.forma === "dinheiro" && x.recebido != null && Number(x.troco) > 0 ? `<small>recebeu ${Fomito.moeda(Number(x.recebido))}, troco ${Fomito.moeda(Number(x.troco))}</small>` : ""}</span><span class="num">${Fomito.moeda(Number(x.valor) || 0)}</span></div>`).join("");
    return `<div class="pago-lista"><div class="pago-lista__linha pago-lista__total"><span>${p.pag === "convenio" ? "Total no convênio" : "Total pago"}</span><span class="num">${Fomito.moeda(valorPago(p))}</span></div>${linhas}${parteAberta(p) > 0 ? `<div class="pago-lista__linha pago-lista__falta"><span>Falta cobrar</span><span class="num">${Fomito.moeda(aReceber(p))}</span></div>` : ""}</div>`;
  };
  /** Pago em mais de uma forma (18/12): "Pix R$ 17,00 + dinheiro R$ 100,00"; uma forma só: null */
  const textoPartes = (p) => {
    const lista = formasPagas(p);
    if (lista.length < 2) return null;
    return lista.map((x, i) => `${i ? x.nome.toLowerCase().replace(/^pix$/, "Pix") : x.nome} ${Fomito.moeda(Number(x.valor) || 0)}`).join(" + ");
  };

  /** Pagamento em listinha (18/12, pedido do Miguel: "Total 50 / Pix 25 / Dinheiro 25"): Total pago e uma linha por forma.
      HTML (pedido__situacao do painel); no dinheiro, "Recebeu X, troco Y" pequeno numa linha inteira embaixo. */
  const listaPago = (p, { curto = false } = {}) => { // curto: sem o "recebeu / troco"
    const esc = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
    const linhas = formasPagas(p).map((x) => `<div class="pago-lista__linha"><span>${esc(x.nome)}</span><span class="num">${Fomito.moeda(Number(x.valor) || 0)}</span>${!curto && x.forma === "dinheiro" && x.recebido != null && Number(x.troco) > 0 ? `<small>Recebeu ${Fomito.moeda(Number(x.recebido))}, troco ${Fomito.moeda(Number(x.troco))}</small>` : ""}</div>`).join("");
    return `<div class="pago-lista"><div class="pago-lista__linha pago-lista__total"><span>${p.pag === "convenio" ? "Total no convênio" : "Total pago"}</span><span class="num">${Fomito.moeda(valorPago(p))}</span></div>${linhas}</div>`;
  };

  /* Cada pedido sai com os campos calculados que as telas usam */
  const completar = (p) => {
    const c = { modo: "entrega", ...p, min: Math.max(0, Math.round((Date.now() - p.criadoEm) / 60000)), endereco: p.rua ? textoEndereco(p) : p.endereco || "", total: total({ modo: "entrega", ...p }) };
    /* Pedido pago antes pelo caminho de produção de 02/12 (só "pagoAntes"): as telas leem também quem recebeu e quando */
    if (c.pagoAntes && !c.pagoAntecipado) Object.assign(c, { pagoAntecipado: true, pagoPor: c.pagoAntes.por, pagoEm: c.pagoAntes.em });
    /* ...e o contrário (pagos pelo botão "Pagamento" antes da junção): as telas do Miguel leem "pagoAntes" */
    if (c.pagoAntecipado && !c.pagoAntes) c.pagoAntes = { em: c.pagoEm, por: c.pagoPor, ...(c.estorno ? { devolver: true, saiuDoCaixa: true } : {}) };
    c.aCobrar = aCobrar(c);
    c.aReceber = aReceber(c); // 18/12: menos a parte paga antes (igual a aCobrar sem ela)
    return c;
  };

  /* ---------- Consultas ---------- */
  const lista = () => (Fomito.estado.pedidos || []).map(completar).sort((a, b) => b.criadoEm - a.criadoEm);
  const doNumero = (num) => lista().find((p) => p.num === Number(num)) || null;
  /** Pedidos de entrega por status, ex.: entregas("pronto") */
  const entregas = (...status) => lista().filter((p) => p.modo === "entrega" && status.includes(p.status));

  /** Agrupa por bairro, com os bairros de mais pedidos primeiro */
  const porBairro = (pedidos) => {
    const grupos = {};
    pedidos.forEach((p) => (grupos[p.bairro || "Sem bairro"] ||= []).push(p));
    return Object.entries(grupos)
      .map(([bairro, lista]) => ({ bairro, pedidos: lista.sort((a, b) => a.criadoEm - b.criadoEm) }))
      .sort((a, b) => b.pedidos.length - a.pedidos.length || a.bairro.localeCompare(b.bairro));
  };

  /* ---------- Ações (todas passam pelo servidor) ---------- */
  /** Cria um pedido novo (entrega ou balcão). Retorna o pedido completo. */
  /* Lote 3C: com chave de envio (a mesma chave no reenvio depois de "sem resposta": sem pedido em dobro) */
  /* Revisão: no "Já foi pago", o caixa e o valor recebido ficam fora da comparação. Trocar um deles depois de "sem
     resposta" reenvia o MESMO pedido (o servidor devolve o que gravou) em vez de lançar outro com outra chave. */
  const criar = async (dados) => {
    /* Pago em partes (18/12): as formas e os valores de cada parte também (o caixa e o recebido ficam de fora) */
    const comparar = dados.pagoAntes ? { ...dados, pagoAntes: { forma: dados.pagoAntes.forma, ajuste: dados.pagoAntes.ajuste ?? null, esperado: dados.pagoAntes.esperado,
      ...(dados.pagoAntes.pagamentos ? { pagamentos: dados.pagoAntes.pagamentos.map((x) => [x.forma, x.valor]) } : {}) } } : dados;
    const r = await Fomito.comChave("pedido", dados, (corpo, op) => Fomito.acao("POST", "/pedidos", corpo, op), { comparar });
    return { ...completar(r), ...(r.repetido ? { repetido: true, ...(r.pagoNoCaixa ? { pagoNoCaixa: r.pagoNoCaixa } : {}) } : {}) };
  };

  /** Painel: aceitar → em preparo → pronto (e, no balcão, cliente retirou) */
  /** Avança o pedido. No "Cliente retirou" do balcão vai junto o pagamento: { forma, recebido }
      "de" é o status que a tela mostrava: se outro aparelho já avançou, o servidor recusa em vez de pular uma etapa */
  const avancar = async (num, pagamento, de) => completar(await Fomito.acao("POST", `/pedidos/${num}/avancar`, { ...(pagamento || {}), de }));

  /** Administrador: { tipo: "desconto" | "acrescimo", modo: "valor" | "percentual", valor, motivo } ou { remover: true } */
  const ajustar = async (num, corpo) => completar(await Fomito.acao("POST", `/pedidos/${num}/ajuste`, corpo));
  /** Administrador ou atendente: registra o pagamento antes do fim (o cliente já pagou), { forma, recebido, ajuste, caixa } */
  const pagar = async (num, corpo) => completar(await Fomito.acao("POST", `/pedidos/${num}/pagar`, corpo));

  /** Painel: troca os itens (e o pagamento) de um pedido que ainda está em Novos */
  const editar = async (num, dados) => completar(await Fomito.acao("POST", `/pedidos/${num}/editar`, dados));

  /** Painel: mescla dois pedidos do mesmo cliente num só (Miguel, 11/12). { com, pag, troco }. Volta o pedido que ficou. */
  const mesclar = async (num, dados) => completar(await Fomito.acao("POST", `/pedidos/${num}/mesclar`, dados));

  /** Painel: cancela o pedido com o motivo (vai para o cliente na notificação e em Meus pedidos; fica registrado quem cancelou) */
  /* caixa: de onde sai a devolução de hoje, quando o pedido foi pago num caixa que já fechou ("Devolver de") */
  /* caixa: o "Devolver de"; pago em partes (18/12): um objeto { forma: id do caixa } */
  const cancelar = (num, motivo, caixa = null) => Fomito.acao("POST", `/pedidos/${num}/cancelar`, { motivo, ...(caixa && typeof caixa === "object" ? { caixas: caixa } : caixa ? { caixa } : {}) });

  /** O motoboy sai com um ou mais pedidos prontos */
  const sairParaEntrega = async (nums) => (await Fomito.acao("POST", "/pedidos/sair", { nums })).map(completar);

  /**
   * O motoboy entregou e recebeu: o pedido vira concluído e o pagamento
   * entra no caixa com o valor recebido e o troco (calculado no servidor).
   */
  /* pagamentos (17/12, receber em partes): [{ forma, valor, recebido, caixa }] no lugar de forma/recebido/caixa */
  const concluirEntrega = async (num, { forma, recebido, ajuste = null, caixa = null, pagamentos = null }) => completar(await Fomito.acao("POST", `/pedidos/${num}/entregar`, pagamentos ? { pagamentos, ajuste } : { forma, recebido, ajuste, caixa }));

  const STATUS = {
    novo:      { nome: "Novo", cor: "laranja", icone: "recebido" },
    preparo:   { nome: "Em preparo", cor: "amarelo", icone: "chama" },
    pronto:    { nome: "Pronto", cor: "roxo", icone: "sino" },
    rota:      { nome: "Em rota", cor: "roxo", icone: "entrega" },
    concluido: { nome: "Concluído", cor: "verde", icone: "check" }, // Design (lote 1): "Entregue" só na entrega com motoboy (nomeStatus)
    cancelado: { nome: "Cancelado", cor: "vermelho", icone: "fechar" },
  };
  /* Receber várias contas juntas (07/12): "Recebida junto com Pedido #12 e Mesa 03 (comanda #5)", sem a própria conta.
     propria: { tipo: "pedido", id } ou { tipo: "mesa", numero }. Só a equipe recebe a marca (o app do cliente, não). */
  const textoJunto = (j, propria = {}) => {
    if (!Array.isArray(j?.contas)) return "";
    const outras = j.contas.filter((x) => !(x.tipo === propria.tipo && (x.tipo === "mesa" ? x.numero === propria.numero : x.id === propria.id)));
    const nomes = outras.map((x) => (x.tipo === "mesa" && x.numero ? `${x.rotulo} (comanda #${x.numero})` : x.rotulo));
    if (!nomes.length) return "";
    return `Recebida junto com ${nomes.length > 1 ? `${nomes.slice(0, -1).join(", ")} e ${nomes.at(-1)}` : nomes[0]}`;
  };
  const hora = (ts) => (ts ? new Date(ts).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "-");
  /* Design (lote 1): nome do status para a equipe. Pedido finalizado é "Concluído"; "Entregue" só na entrega com motoboy */
  const nomeStatus = (status, modo) => (status === "concluido" && modo === "entrega" ? "Entregue" : STATUS[status]?.nome || "");

  Fomito.pedidos = { lista, doNumero, completar, entregas, porBairro, criar, editar, mesclar, avancar, ajustar, pagar, cancelar, sairParaEntrega, concluirEntrega, total, aCobrar, aReceber, parteAberta, temParte, valorPago, formasPagas, textoFormas, textoPartes, listaPago, difAjuste, pagoAntes, precoItem, qtdItens, textoEndereco, STATUS, nomeStatus, hora, textoJunto };
})();
