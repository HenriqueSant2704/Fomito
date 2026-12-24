/* ==========================================================================
   FOMITO · CONTAS DO CAIXA (um arquivo só para o servidor e as telas)
   --------------------------------------------------------------------------
   O servidor (src/regras.js) e o painel usam esta MESMA conta, então o que a
   tela mostra é sempre o que o servidor confere no fechamento.

   Duas partes (fase C, P6):
     • resumoVendas: vendas, formas, vendas rápidas, ajustes e convênio recebido. Vale para qualquer dia.
     • gavetaEBolsas: LEGADO dos dias antes de 01/12 (gaveta do balcão e bolsas por nome, abaixo).
       Desde os caixas do restaurante, o dinheiro de cada caixa vem do caixa novo.

   Para onde ia cada pagamento (legado):
     • Entrega                 → bolsa do MOTOBOY que entregou (dinheiro e maquininha dele)
     • Mesa fechada por garçom → bolsa do GARÇOM, se ele trabalha com bolsa própria
                                 (pochete + maquininha). Sem bolsa, vai para o caixa.
     • Balcão, retirada, mesa fechada pelo atendente e convênio recebido → CAIXA
     • Pedido pago antes (entrega ou retirada, "antecipado") → CAIXA de quem recebeu
       (gaveta do dinheiro + maquininha do balcão)

     • Venda rápida (bala, chiclete, refri, ajuste 75) → CAIXA, mas SEPARADA das vendas
       de lanches: fica em r.rapidas e não entra em "Total de vendas"

   Deveria ter na gaveta (dinheiro) =
     dinheiro inicial + vendas em dinheiro do caixa + convênios recebidos em dinheiro
     + vendas rápidas em dinheiro + dinheiro colocado − dinheiro tirado
   Deveria ter na maquininha = crédito e débito que caíram no caixa, com os das vendas
     rápidas (o extrato sai separado)
   Pix cai direto na conta: fica só como registro, sem conferência.

   Desconto ou valor a mais no recebimento (item 20): o movimento já vem com o valor que foi
   cobrado de verdade, então a gaveta e as bolsas esperam esse valor. O "ajuste" do movimento
   ({ total, diferenca, motivo }) só conta quanto foi dado de desconto (ou cobrado a mais) e por quê.
   ========================================================================== */
(function (raiz) {
  const VENDAS = ["comanda", "entrega", "balcao"];
  const arred = (v) => Math.round(v * 100) / 100;

  const novaRapidas = () => ({ total: 0, qtd: 0, porForma: { dinheiro: 0, pix: 0, credito: 0, debito: 0 }, recebido: 0, troco: 0, desfeitas: 0 });
  const novaBolsa = (tipo) => ({ tipo, fundo: 0, recebido: 0, troco: 0, dinheiro: 0, credito: 0, debito: 0, pix: 0, convenio: 0, descontos: 0, acrescimos: 0, qtd: 0, entregas: 0, mesas: 0, comandas: [], ultima: 0, fechamento: null });

  /** Para onde foi o pagamento: { tipo: "motoboy" | "garcom", nome } ou null (caixa) */
  function destino(caixa, m) {
    /* Entrega paga antes (na loja, ex.: Pix por telefone): quem recebeu foi a loja, não o motoboy */
    if (m.tipo === "entrega" && !m.antecipado) return { tipo: "motoboy", nome: m.por };
    if (m.tipo === "comanda") {
      const g = (caixa.garcons || {})[m.por];
      if (g && m.hora >= (g.definidoEm || 0)) return { tipo: "garcom", nome: m.por };
    }
    return null;
  }

  /** Pagamentos que as telas mostram num cartão só: a mesma comanda (conta dividida) ou o mesmo pedido de entrega */
  function grupo(m) {
    const comanda = m.tipo === "comanda" ? (m.comanda || Number(/comanda #(\d+)/.exec(m.ref || "")?.[1]) || null) : null;
    return { chave: comanda ? `c${comanda}` : m.tipo === "entrega" && m.pedido ? `e${m.pedido}` : m.id, comanda };
  }
  /** Quantos cartões de pagamento o dia tem ("Pagamentos do dia"): sem as entradas e saídas da gaveta */
  const qtdPagamentos = (movimentos) => new Set((movimentos || []).filter((m) => m.tipo !== "sangria" && m.tipo !== "suprimento").map((m) => grupo(m).chave)).size;

  /**
   * Resumo das VENDAS: só a lista de pagamentos, sem gaveta nem bolsas. Vale para qualquer dia
   * (o servidor manda pronto para o Caixa do dia; a página do dia e o fechamento usam o mesmo).
   */
  function resumoVendas(movimentos) {
    const r = {
      vendas: 0, qtdVendas: 0, porForma: { dinheiro: 0, pix: 0, credito: 0, debito: 0 },
      recebidoDinheiro: 0, troco: 0, sangrias: 0, suprimentos: 0, recebidoConvenio: 0, convenioDinheiro: 0,
      rapidas: novaRapidas(),
      ajustes: { descontos: 0, qtdDescontos: 0, acrescimos: 0, qtdAcrescimos: 0 }, // recebido a menos / a mais, com motivo
    };
    for (const m of movimentos || []) {
      if (m.tipo === "sangria") { r.sangrias += m.valor; continue; }
      if (m.tipo === "suprimento") { r.suprimentos += m.valor; continue; }
      if (m.tipo === "rapida") {
        /* Venda rápida: entra no caixa (gaveta ou maquininha do balcão), à parte dos lanches. Desfeita não conta. */
        const q = r.rapidas;
        if (m.desfeita) { q.desfeitas++; continue; }
        q.total += m.valor; q.qtd++;
        q.porForma[m.forma] = (q.porForma[m.forma] || 0) + m.valor;
        if (m.forma === "dinheiro") { q.recebido += m.recebido ?? m.valor; q.troco += m.troco || 0; }
        continue;
      }
      const venda = VENDAS.includes(m.tipo);
      if (venda && m.desfeita) continue; // pagamento estornado (pedido pago antes e cancelado): não conta
      if (venda) {
        r.vendas += m.valor;
        r.qtdVendas++;
        r.porForma[m.forma] = (r.porForma[m.forma] || 0) + m.valor;
        r.troco += m.troco || 0;
        if (m.forma === "dinheiro") r.recebidoDinheiro += m.recebido ?? m.valor;
      } else if (m.tipo === "convenio") {
        /* Cliente pagou o convênio: entra no caixa do dia em que pagou, mas não é venda nova */
        r.recebidoConvenio += m.valor;
        if (m.forma === "dinheiro") r.convenioDinheiro += m.valor;
      } else continue;
      if (m.ajuste && m.ajuste.diferenca) {
        const desc = m.ajuste.diferenca < 0;
        r.ajustes[desc ? "descontos" : "acrescimos"] += Math.abs(m.ajuste.diferenca);
        r.ajustes[desc ? "qtdDescontos" : "qtdAcrescimos"]++;
      }
    }
    r.vendas = arred(r.vendas);
    /* 07/12 (revisão final): por forma, recebido em dinheiro e troco também arredondados (0,1 + 0,2 não vira 0,30000000000000004 no fechamento) */
    Object.keys(r.porForma).forEach((k) => { r.porForma[k] = arred(r.porForma[k]); });
    r.recebidoDinheiro = arred(r.recebidoDinheiro);
    r.troco = arred(r.troco);
    r.convenioDinheiro = arred(r.convenioDinheiro);
    const q = r.rapidas;
    ["total", "recebido", "troco"].forEach((k) => { q[k] = arred(q[k]); });
    Object.keys(q.porForma).forEach((k) => { q.porForma[k] = arred(q.porForma[k]); });
    r.recebidoConvenio = arred(r.recebidoConvenio);
    r.ajustes.descontos = arred(r.ajustes.descontos);
    r.ajustes.acrescimos = arred(r.ajustes.acrescimos);
    return r;
  }

  /**
   * LEGADO (só dias antigos, antes dos caixas do restaurante em 01/12): a gaveta do balcão e as bolsas
   * POR NOME do motoboy ou garçom, calculadas a partir dos pagamentos. Hoje o dinheiro de cada caixa vem do caixa novo.
   * r = resumoVendas do mesmo dia (a gaveta usa o convênio, as vendas rápidas, a sangria e o suprimento dele).
   */
  function gavetaEBolsas(caixa, r) {
    const gaveta = { dinheiro: 0, recebido: 0, troco: 0, credito: 0, debito: 0, pix: 0 };
    const bolsas = { motoboy: {}, garcom: {} };
    const bolsa = (tipo, nome) => (bolsas[tipo][nome] ||= novaBolsa(tipo));
    Object.entries(caixa.motoboys || {}).forEach(([nome, b]) => Object.assign(bolsa("motoboy", nome), { fundo: b.fundo || 0, fechamento: b.fechamento || null }));
    Object.entries(caixa.garcons || {}).forEach(([nome, b]) => Object.assign(bolsa("garcom", nome), { fundo: b.fundo || 0, fechamento: b.fechamento || null }));

    for (const m of caixa.movimentos || []) {
      const venda = VENDAS.includes(m.tipo);
      if (venda ? m.desfeita : m.tipo !== "convenio") continue; // só as vendas que contam e o convênio recebido
      const d = venda ? destino(caixa, m) : null;
      const alvo = d ? bolsa(d.tipo, d.nome) : gaveta;
      if (d && m.ajuste && m.ajuste.diferenca) alvo[m.ajuste.diferenca < 0 ? "descontos" : "acrescimos"] += Math.abs(m.ajuste.diferenca);
      if (d) {
        alvo.qtd++;
        if (d.tipo === "motoboy") alvo.entregas++;
        /* Mesa dividida vira vários pagamentos: conta a mesa uma vez só */
        if (d.tipo === "garcom" && m.comanda != null && !alvo.comandas.includes(m.comanda)) { alvo.comandas.push(m.comanda); alvo.mesas = alvo.comandas.length; }
        alvo.ultima = Math.max(alvo.ultima, m.hora || 0);
      }
      if (m.forma === "dinheiro") {
        if (d || venda) { alvo.dinheiro += m.valor; alvo.recebido += m.recebido ?? m.valor; alvo.troco += m.troco || 0; }
      } else if (alvo[m.forma] !== undefined) alvo[m.forma] += m.valor;
    }

    const pendentes = [];
    for (const tipo of ["motoboy", "garcom"]) {
      for (const [nome, b] of Object.entries(bolsas[tipo])) {
        ["recebido", "troco", "dinheiro", "credito", "debito", "pix", "convenio", "descontos", "acrescimos"].forEach((k) => { b[k] = arred(b[k]); });
        b.esperado = arred(b.fundo + b.dinheiro);
        b.esperadoCartao = arred(b.credito + b.debito);
        /* Precisa conferir: tem troco ou recebeu algo, e não foi conferida depois do último recebimento */
        b.pendente = (b.fundo > 0 || b.qtd > 0) && (!b.fechamento || b.ultima > b.fechamento.em);
        if (b.pendente) pendentes.push({ tipo, nome });
      }
    }
    ["dinheiro", "recebido", "troco", "credito", "debito", "pix"].forEach((k) => { gaveta[k] = arred(gaveta[k]); });
    const q = r.rapidas;
    return {
      gaveta,
      bolsas: bolsas.motoboy, // motoboys (nome antigo, usado em várias telas)
      bolsasGarcons: bolsas.garcom,
      bolsasPendentes: pendentes,
      dinheiroEntregas: arred(Object.values(bolsas.motoboy).reduce((s, b) => s + b.dinheiro, 0)),
      dinheiroGarcons: arred(Object.values(bolsas.garcom).reduce((s, b) => s + b.dinheiro, 0)),
      /* Gaveta: só o dinheiro que ficou no caixa (vendas do caixa já vêm sem o troco) */
      esperado: arred((caixa.fundo || 0) + gaveta.dinheiro + r.convenioDinheiro + q.porForma.dinheiro + r.suprimentos - r.sangrias),
      cartoesEsperado: { credito: arred(gaveta.credito + q.porForma.credito), debito: arred(gaveta.debito + q.porForma.debito) },
      /* Pix de tudo (caixa, bolsas e vendas rápidas): cai direto na conta, só registro */
      pixTotal: arred(gaveta.pix + q.porForma.pix + [...Object.values(bolsas.motoboy), ...Object.values(bolsas.garcom)].reduce((t, b) => t + b.pix, 0)),
    };
  }

  /** O resumo completo de um dia: as vendas e, dos dias antigos, a gaveta e as bolsas por nome */
  function resumo(caixa) {
    const r = resumoVendas(caixa.movimentos);
    return Object.assign(r, gavetaEBolsas(caixa, r));
  }

  /**
   * Correções de valor de pagamento em "Descontos e acréscimos" (decisão do dono de 07/12; revisão R1 e R2): uma linha por
   * venda (mesa ou pedido), somando as correções de valor de todas as partes dela:
   *   • a redivisão da mesa só reparte (a soma não muda) e sai com diferença zero;
   *   • mais de uma forma no lugar de uma, ou o contrário (24/12), também só reparte: diferença zero;
   *   • pagamento desfeito ou estornado não conta, e a venda rápida não entra (o valor dela é o digitado);
   *   • a mesma correção regravada numa versão seguinte (serviço da conta refeito, lote 10c) conta uma vez.
   * O efeito nos totais compara a venda com o valor dela (base): a correção para cima abate primeiro o desconto da venda,
   * e só o que passar da base vira acréscimo (e vice-versa). O desconto dado na venda (o "ajuste") continua na linha dele;
   * efeito = o que muda em relação a ele, então a soma das duas linhas dá o desconto (ou acréscimo) final, sem dobrar.
   * Devolve [{ venda (chave), m (a parte com a última correção de valor), correcao (a última de valor), base, antes (pago
   * antes das correções), depois (pago agora), diferenca (depois − antes), efeito: { descontos, acrescimos } }].
   */
  const chaveDaVenda = (m) => (m.tipo === "comanda" ? `c${grupo(m).comanda || m.id}` : m.pedido ? `p${m.pedido}` : `m${m.id}`);
  function correcoesDeValor(movimentos) {
    const porVenda = new Map();
    for (const m of movimentos || []) {
      if (!VENDAS.includes(m.tipo) || (m.desfeita && !m.desfeita.juntada)) continue;
      const k = chaveDaVenda(m);
      const v = porVenda.get(k) || { venda: k, m: null, correcao: null, pago: 0, ajuste: 0, baseAjuste: null, mudou: 0 };
      if (m.desfeita) {
        /* Parte juntada numa forma só (24/12): o valor dela passou para outra parte da venda; a soma não mudou */
        v.mudou -= Number(m.correcoes?.length ? m.correcoes[0].antes?.valor ?? 0 : m.valor) || 0;
        porVenda.set(k, v);
        continue;
      }
      v.pago += Number(m.valor) || 0;
      if (m.ajuste?.diferenca) { v.ajuste += Number(m.ajuste.diferenca); if (v.baseAjuste == null) v.baseAjuste = Number(m.ajuste.total); }
      const vistas = new Set();
      let primeira = null, ultima = null;
      for (const c of m.correcoes || []) {
        const id = `${c.em}|${c.motivo}`;
        if (vistas.has(id)) continue;
        vistas.add(id);
        primeira ||= c;
        ultima = c;
        const d = Number(c.depois?.valor ?? 0) - Number(c.antes?.valor ?? 0);
        if (Math.abs(d) >= 0.005 && (!v.correcao || c.em >= v.correcao.em)) Object.assign(v, { correcao: c, m });
      }
      if (primeira) v.mudou += Number(ultima.depois?.valor ?? 0) - Number(primeira.antes?.valor ?? 0);
      porVenda.set(k, v);
    }
    const lista = [];
    for (const v of porVenda.values()) {
      const diferenca = arred(v.mudou);
      if (!v.correcao || Math.abs(diferenca) < 0.005) continue;
      const depois = arred(v.pago), antes = arred(depois - diferenca);
      const base = arred(v.baseAjuste ?? antes); // sem desconto nem acréscimo na venda, antes da correção pagou o valor dela
      const descontoAntes = Math.max(0, -v.ajuste), acrescimoAntes = Math.max(0, v.ajuste);
      const efeito = { descontos: arred(Math.max(0, base - depois) - descontoAntes), acrescimos: arred(Math.max(0, depois - base) - acrescimoAntes) };
      lista.push({ venda: v.venda, m: v.m, correcao: v.correcao, base, antes, depois, diferenca, efeito });
    }
    return lista;
  }

  /** Descontos do dia com as correções de valor (revisão R3): os descontos dados nas vendas (o "ajuste") mais o efeito das
      correções. É a conta do bloco "Descontos e acréscimos", do card Total de vendas e da linha "Vendas do dia" (Caixas). */
  function descontosComCorrecoes(movimentos) {
    const dados = (movimentos || []).filter((m) => !m.desfeita && m.ajuste?.diferenca < 0).reduce((s, m) => s - Number(m.ajuste.diferenca), 0);
    return arred(Math.max(0, dados + correcoesDeValor(movimentos).reduce((s, v) => s + v.efeito.descontos, 0)));
  }

  const contas = { resumo, resumoVendas, gavetaEBolsas, grupo, qtdPagamentos, destino, correcoesDeValor, descontosComCorrecoes, chaveDaVenda, VENDAS };
  if (typeof module === "object" && module.exports) module.exports = contas;
  else { raiz.Fomito = raiz.Fomito || {}; raiz.Fomito.contasCaixa = contas; }
})(typeof window !== "undefined" ? window : globalThis);
