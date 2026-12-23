/* ==========================================================================
   FOMITO · ALERTAS DO PAINEL: SOM, IMPRESSÃO DO CUPOM E WHATSAPP
   --------------------------------------------------------------------------
   Depende de config.js e utils.js.

   1. Som       → toca um "ding-dong" quando chega pedido novo (Web Audio)
   2. Impressão → monta o cupom de 80mm e chama a impressão do navegador
   3. WhatsApp  → monta a prévia da mensagem pelo modelo (quem envia de verdade
                  é o servidor, em src/whatsapp.js, conectado pelo QR Code)
   4. Avisos    → garçom e motoboy: som + vibração + notificação do celular
   ========================================================================== */

window.Fomito = window.Fomito || {};

(() => {
  const { moeda } = Fomito;

  /* ---------- 1. SOM ---------- */
  let audio;
  /* Navegadores só liberam som depois do primeiro clique na página */
  document.addEventListener("pointerdown", () => {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume?.();
  }, { once: true });

  /** Toca o alerta. volume (0,1 a 1) serve para testar antes de salvar. */
  function tocarAlerta(volume) {
    const { som } = Fomito.config.ler();
    if (!som.ativo && volume == null) return false;
    const nivel = Math.min(1, Math.max(0.05, Number(volume ?? som.volume) || 0.6));
    try {
      audio ||= new (window.AudioContext || window.webkitAudioContext)();
      const notas = [[988, 0], [1319, 0.16], [988, 0.5], [1319, 0.66]]; // si-mi, duas vezes
      notas.forEach(([freq, quando]) => {
        const osc = audio.createOscillator();
        const vol = audio.createGain();
        const t = audio.currentTime + quando;
        osc.type = "sine";
        osc.frequency.value = freq;
        vol.gain.setValueAtTime(0.0001, t);
        vol.gain.exponentialRampToValueAtTime(nivel * nivel * 0.9, t + 0.02); // ao quadrado: o ouvido percebe melhor a diferença
        vol.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
        osc.connect(vol).connect(audio.destination);
        osc.start(t);
        osc.stop(t + 0.42);
      });
      return audio.state === "running";
    } catch {
      return false;
    }
  }

  /* ---------- 2. CUPOM PARA IMPRESSORA TÉRMICA (80mm) ---------- */
  const linha = "-".repeat(42);
  const colunas = (esq, dir, largura = 42) => {
    const espacos = Math.max(1, largura - esq.length - dir.length);
    return esq + " ".repeat(espacos) + dir;
  };
  const valor = (n) => n.toFixed(2).replace(".", ",");
  /* Quebra o texto em linhas de até "largura" letras, sem cortar palavras (a impressora cortaria no meio).
     As linhas de continuação começam com "recuo". Palavra maior que a linha é partida. */
  const quebrar = (texto, largura = 42, recuo = "") => {
    const t = String(texto ?? "");
    const inicio = t.match(/^ */)[0]; // o recuo da primeira linha (ex.: "   + Cheddar") é mantido
    const linhas = [];
    let atual = "";
    const limite = () => largura - (linhas.length ? recuo.length : inicio.length);
    for (let palavra of t.split(/\s+/).filter(Boolean)) {
      while (palavra.length > limite() - (atual ? atual.length + 1 : 0)) {
        if (atual) { linhas.push(atual); atual = ""; continue; }
        linhas.push(palavra.slice(0, limite())); // palavra maior que a linha inteira: parte
        palavra = palavra.slice(limite());
      }
      if (!palavra) continue;
      atual = atual ? `${atual} ${palavra}` : palavra;
    }
    if (atual || !linhas.length) linhas.push(atual);
    return linhas.map((l, i) => (i ? recuo : inicio) + l);
  };

  /* Modelo da notinha (Configurações › Impressora): o dono edita o TOPO e o FIM direto na prévia.
     O meio (pedido, cliente, itens, quantidades, valores, total, pagamento) vem SEMPRE do pedido. */
  const centro1 = (t) => " ".repeat(Math.max(0, Math.floor((42 - String(t).length) / 2))) + t;
  /* Centraliza; linha comprida (ex.: endereço da loja) quebra em várias, cada uma centralizada */
  const centro = (t) => quebrar(t, 42).map(centro1).join("\n");
  const linhasDe = (lista) => (lista || []).map((l) => String(l).trimEnd());
  /** Topo e fim do modelo; se o dono nunca editou, usa o padrão com os dados da loja */
  function modeloDe(impressao) {
    const { marca } = Fomito.config.ler();
    const loja = Fomito.dados?.lanchonete || {};
    const m = impressao.modelo || {};
    /* Quem personalizou no modelo anterior (cabeçalho, mensagem, rodapé) não perde o que escreveu */
    const topo = m.topo ?? [marca.nome.toUpperCase(), ...String(m.cabecalho || "").split("\n").filter((l) => l.trim()), ...(m.mostrar?.endereco === false ? [] : [loja.endereco || ""]), ...(m.mostrar?.telefoneLoja && loja.telefone ? [`Tel.: ${loja.telefone}`] : [])].filter((l) => l !== "");
    const fim = m.fim ?? [...String(m.mensagem || "").split("\n").filter((l) => l.trim()), impressao.rodape || "", ...(m.mostrar?.fomito === false ? [] : ["Pedidos com Fomito"])].filter((l) => l !== "");
    return { topo: linhasDe(topo), fim: linhasDe(fim), rotulos: rotulosDe(m), mostrar: { telefoneCliente: true, enderecoCliente: true, observacoes: true, ...(m.mostrar || {}) } };
  }
  /* Embaixo do item: "+ Ovo" (adicional), "- SEM CEBOLA" (ingrediente tirado, sempre sai: a cozinha
     precisa saber) e "OBS: ..." (o que o cliente escreveu; o dono pode esconder na prévia) */
  /* total null (perfil Cozinha, 07/12: sem os valores): a linha do item sai sem o preço */
  const linhasItem = (qtd, nome, total, item, m) => {
    const { adicionais, sem, incluso, obs } = Fomito.ajustesDoItem(item);
    /* Nome inteiro: o que não cabe ao lado do valor desce para a linha de baixo (antes era cortado:
       "Porção de Nugget Frito c/ Bat") */
    const preco = total == null ? "" : valor(total);
    const nomeLinhas = quebrar(`${qtd}x ${nome}`, 42 - preco.length - (preco ? 1 : 0), "   ");
    return [
      preco ? colunas(nomeLinhas[0], preco) : nomeLinhas[0],
      ...nomeLinhas.slice(1),
      ...(incluso ? quebrar(`   * INCLUSO: ${incluso.toUpperCase()}`, 42, "     ") : []),
      ...adicionais.flatMap((a) => quebrar(`   + ${Fomito.nomeAdicional(a)}`, 42, "     ")), // "+ 2x Ovo"
      ...sem.flatMap((x) => quebrar(`   - SEM ${x.toUpperCase()}`, 42, "     ")),
      ...(obs && m.mostrar.observacoes ? quebrar(`   OBS: ${obs}`, 42, "        ") : []),
    ].join("\n");
  };
  /** Texto final: topo centralizado, meio automático, fim centralizado */
  /* Rótulos do meio da notinha: o dono pode trocar as PALAVRAS (ex.: "TOTAL" → "Subtotal").
     Os valores, itens e dados do pedido nunca são editáveis. */
  const ROTULOS = {
    pedido: "PEDIDO", entrega: "ENTREGA", retirada: "RETIRADA", cliente: "Cliente", tel: "Tel", end: "End",
    taxa: "Taxa de entrega", total: "TOTAL", pagamento: "Pagamento", naEntrega: "(na entrega)", naRetirada: "(na retirada)",
    pagBalcao: "Pagamento na retirada", trocoPara: "Troco para", levarTroco: "LEVAR DE TROCO",
    naoCobrar: "NAO COBRAR - fica no convenio", ref: "Ref", semTroco: "Sem troco (valor certo)",
    jaPago: "*** JA PAGO - NAO COBRAR ***",
  };
  const rotulosDe = (m) => {
    const r = { ...ROTULOS };
    for (const [k, v] of Object.entries(m.rotulos || {})) if (k in ROTULOS && typeof v === "string") r[k] = v.replace(/\s+/g, " ").slice(0, 24);
    return r;
  };
  /* Uma linha do meio é feita de pedaços: texto fixo do pedido ou { r: rótulo editável } */
  const resolver = (pedacos, rot) => pedacos.map((p) => (typeof p === "string" ? p : rot[p.r])).join("");
  const textoLinha = (x, rot) => (x.col ? colunas(resolver(x.col[0], rot), resolver(x.col[1], rot)) : x.p ? quebrar(resolver(x.p, rot), 42, "     ").join("\n") : x.t);
  const juntar = ({ topo, meio, fim }) => [
    ...topo.map((l) => (l.trim() ? centro(l.trim()) : "")),
    ...(topo.length ? [linha] : []),
    ...meio.map((x) => x.texto ?? x.t),
    ...(fim.length ? [linha, ...fim.map((l) => (l.trim() ? centro(l.trim()) : ""))] : []),
  ].join("\n");

  /**
   * Partes do cupom do pedido. "meio" é uma lista de linhas { t, ocultar? }: "ocultar" marca as que o
   * dono pode esconder na prévia (telefone e endereço do cliente). Nada do meio é editável.
   */
  function partesCupom(pedido, impressaoTeste) {
    const { impressao: salva } = Fomito.config.ler();
    const impressao = impressaoTeste || salva;
    const m = modeloDe(impressao);
    const loja = Fomito.dados.lanchonete;
    const agora = new Date(pedido.criadoEm || Date.now()); // hora do pedido (reimprimir mais tarde não muda a data)
    const data = agora.toLocaleDateString("pt-BR") + " " + agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const forma = Fomito.formaPag(pedido.pag);
    /* Cada item guarda o nome e o preço da hora do pedido: [id, qtd, extras, obs, preço unitário, nome] */
    const itens = pedido.itens.map((item) => {
      const [id, qtd, , , preco, nome] = item;
      const p = Fomito.produto(id);
      const unit = preco ?? p.preco + Fomito.ajustesDoItem(item).adicionais.reduce((s, a) => s + a.preco * a.qtd, 0);
      return linhasItem(qtd, nome || p.nome, pedido.semValores ? null : unit * qtd, item, m);
    }).join("\n");
    const total = pedido.total;
    const a = pedido.ajustePedido; // desconto ou acréscimo dado pelo administrador no pedido
    const cobrar = a ? Math.round((total + (a.tipo === "acrescimo" ? a.valor : -a.valor)) * 100) / 100 : total;
    const pago = !!(pedido.pagoAntecipado || pedido.pagoAntes); // pago antes da entrega ou da retirada
    /* O que entrou no caixa: o "outro valor" do pagamento, senão o valor a cobrar (igual a Fomito.pedidos.valorPago) */
    const valorPago = pedido.ajusteValor?.cobrado ?? cobrar;
    /* Pago só uma parte antes (Miguel, 18/12): a notinha mostra o que já foi pago e quanto falta cobrar */
    const parte = !pago && pedido.adiantado && !["concluido", "cancelado"].includes(pedido.status) && !(Array.isArray(pedido.pagamentos) && pedido.pagamentos.length) ? pedido.adiantado : null;
    const linhasParte = parte ? [
      { col: [["Pago antes"], ["- " + valor(Number(parte.valor) || 0)]] },
      ...(parte.pagamentos || []).map((x) => ({ col: [[`  ${Fomito.formaPag(x.forma)?.nome || x.forma}`], [valor(Number(x.valor) || 0)]] })),
      { col: [["A COBRAR"], ["R$ " + valor(Math.round((cobrar - (Number(parte.valor) || 0)) * 100) / 100)]] },
    ] : [];
    /* Etapa 3: pago na hora em uma ou mais formas (venda da Frente de caixa, retirada em várias formas): o cupom
       mostra o valor pago, cada forma e, no dinheiro, o recebido e o troco. O convênio continua com "NAO COBRAR". */
    const partesPagas = !pago && pedido.pag !== "convenio" && Array.isArray(pedido.pagamentos) && pedido.pagamentos.length ? pedido.pagamentos : null;
    const difPaga = partesPagas && pedido.ajusteValor?.diferenca ? pedido.ajusteValor.diferenca : 0;
    const linhasPagas = partesPagas ? [
      ...(difPaga ? [{ col: [[difPaga < 0 ? "Desconto" : "Acrescimo"], [(difPaga < 0 ? "- " : "+ ") + valor(Math.abs(difPaga))]] }] : []),
      { col: [["PAGO"], ["R$ " + valor(valorPago)]] },
      { t: linha },
      { p: [{ r: "pagamento" }, partesPagas.length > 1 ? ":" : ""] },
      ...partesPagas.flatMap((x) => [
        { col: [[`  ${Fomito.formaPag(x.forma)?.nome || x.forma}`], [valor(Number(x.valor) || 0)]] },
        ...(x.forma === "dinheiro" && x.recebido != null ? [{ col: [["    Recebido"], [valor(Number(x.recebido))]] }, { col: [["    Troco"], [valor(Number(x.troco) || 0)]] }] : []),
      ]),
    ] : null;
    const meio = [
      { col: [[{ r: "pedido" }, ` #${pedido.num}`], [pedido.origem === "frente" ? "FRENTE DE CAIXA" : { r: pedido.modo === "entrega" ? "entrega" : "retirada" }]] },
      { t: data },
      { t: linha },
      { p: [{ r: "cliente" }, `: ${pedido.cliente}`] },
      ...(pedido.telefone ? [{ p: [{ r: "tel" }, `: ${pedido.telefone}`], ocultar: "telefoneCliente" }] : []),
      ...(pedido.endereco ? [{ p: [{ r: "end" }, `: ${pedido.endereco}`], ocultar: "enderecoCliente" }] : []),
      ...(pedido.endereco && pedido.ref ? [{ p: [{ r: "ref" }, `: ${pedido.ref}`], ocultar: "enderecoCliente" }] : []),
      { t: linha },
      { t: itens },
      /* Sem valores (perfil Cozinha, 07/12): a notinha termina nos itens (sem taxa, total, pagamento nem troco) */
      ...(pedido.semValores ? [] : [
      { t: linha },
      ...(pedido.modo === "entrega" ? [{ col: [[{ r: "taxa" }], [(pedido.taxa ?? loja.taxaEntrega) > 0 ? valor(pedido.taxa ?? loja.taxaEntrega) : "Grátis"]] }] : []),
      { col: [[{ r: "total" }], ["R$ " + valor(total)]] },
      ...(linhasPagas || [
      /* Desconto ou acréscimo do pedido: a notinha mostra quanto cobrar de verdade */
      ...(a ? [{ col: [[a.tipo === "acrescimo" ? "Acrescimo" : "Desconto"], [(a.tipo === "acrescimo" ? "+ " : "- ") + valor(a.valor)]] }, ...(pago || parte ? [] : [{ col: [["A COBRAR"], ["R$ " + valor(cobrar)]] }])] : []),
      ...linhasParte,
      /* Pedido já pago: em vez de "A COBRAR", o valor que foi pago */
      ...(pago ? [{ col: [["PAGO"], ["R$ " + valor(valorPago)]] }] : []),
      { t: linha },
      /* Pago antes (botão "Pagamento" ou "Já foi pago", ex.: Pix por telefone): a notinha avisa para não cobrar na entrega/retirada.
         Junção com a main: uma marca só ("*** JA PAGO - NAO COBRAR ***", rótulo editável), com a forma de pagamento. */
      ...(pago
        ? [...(Array.isArray(pedido.pagamentos) && pedido.pagamentos.length > 1
          /* Pago antes em partes (18/12): cada forma com o valor */
          ? [{ p: [{ r: "pagamento" }, ":"] }, ...pedido.pagamentos.map((x) => ({ col: [[`  ${Fomito.formaPag(x.forma)?.nome || x.forma}`], [valor(Number(x.valor) || 0)]] }))]
          : [{ p: [{ r: "pagamento" }, `: ${Fomito.formaPag(pedido.pagoCom)?.nome || pedido.pagoCom}`] }]), { p: [{ r: "jaPago" }] }]
      /* Convênio: o cliente paga no fechamento, então a notinha avisa para não cobrar na entrega/retirada */
      : pedido.pag === "convenio"
        ? [{ p: [{ r: "pagamento" }, `: ${forma.nome}${pedido.convenio?.empresa ? ` ${pedido.convenio.empresa}` : ""}`] }, { p: [{ r: "naoCobrar" }] }]
        : [{ p: pedido.modo === "entrega" ? [{ r: "pagamento" }, `: ${forma?.nome || "-"} `, { r: "naEntrega" }] : forma ? [{ r: "pagamento" }, `: ${forma.nome} `, { r: "naRetirada" }] : [{ r: "pagBalcao" }] }]),
      ...(!pago && pedido.pag === "dinheiro" && pedido.troco ? [{ col: [[{ r: "trocoPara" }], [valor(pedido.troco)]] }, { col: [[{ r: "levarTroco" }], [valor(pedido.troco - cobrar)]] }] : []),
      /* Dinheiro sem "troco para": o cliente disse que tem o valor certo (o motoboy não precisa levar troco) */
      ...(!pago && pedido.pag === "dinheiro" && !pedido.troco && pedido.modo === "entrega" ? [{ p: [{ r: "semTroco" }] }] : []),
      ]),
      ]),
    ].filter((x) => !x.ocultar || m.mostrar[x.ocultar]).map((x) => ({ ...x, texto: textoLinha(x, m.rotulos) }));
    return { topo: m.topo, meio, fim: m.fim, rotulos: m.rotulos, mostrar: m.mostrar, ocultaveis: { telefoneCliente: !!pedido.telefone, enderecoCliente: !!pedido.endereco } };
  }

  /** Gera o texto do cupom (42 colunas = largura de uma POS-80). "impressaoTeste": prévia nas Configurações. */
  const textoCupom = (pedido, impressaoTeste) => juntar(partesCupom(pedido, impressaoTeste));

  /**
   * Notinha da cozinha de uma rodada da comanda da mesa (QR Code ou garçom).
   * Sai só com os itens daquela rodada, a mesa, quem pediu e as observações.
   */
  function textoCupomComanda(comanda, indice) {
    const { impressao } = Fomito.config.ler();
    const m = modeloDe(impressao);
    const r = comanda.rodadas[indice];
    const quando = new Date(r.hora);
    const data = quando.toLocaleDateString("pt-BR") + " " + quando.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const mesa = `MESA ${String(comanda.mesa).padStart(2, "0")}`;
    const itens = r.itens.map((it) => {
      const p = Fomito.produto(it.id);
      const unit = it.preco ?? p.preco;
      return linhasItem(it.qtd, it.nome || p.nome, comanda.semValores ? null : unit * it.qtd, it, m);
    }).join("\n");
    const totalRodada = comanda.semValores ? 0 : r.itens.reduce((s, it) => s + (it.preco ?? Fomito.produto(it.id).preco) * it.qtd, 0);
    /* Sem valores (perfil Cozinha, 07/12): a notinha termina nos itens */
    const valores = comanda.semValores ? [] : [
      linha,
      colunas("Total deste pedido", "R$ " + valor(totalRodada)),
      /* Lote 9c (revisão): com o serviço na conta, ele aparece e o total da comanda já o inclui (como nas telas) */
      ...(Fomito.comandas.servico?.(comanda)?.valor ? [colunas(`Servico (${(Number(Fomito.comandas.servico(comanda).bp || 0) / 100).toLocaleString("pt-BR")}%)`, "R$ " + valor(Fomito.comandas.servico(comanda).valor))] : []),
      colunas("Total da comanda", "R$ " + valor(Fomito.comandas.totalComServico ? Fomito.comandas.totalComServico(comanda) : Fomito.comandas.total(comanda))),
      linha,
      "Pagamento ao final, com o garçom",
    ];
    const meio = [
      centro("*** COMANDA DA MESA ***"),
      colunas(mesa, `${Fomito.comandas?.numeroPedido ? Fomito.comandas.numeroPedido(comanda, indice) : indice + 1}o PEDIDO`),
      data,
      ...(comanda.nome ? [`${m.rotulos.cliente}: ${comanda.nome}`] : []),
      ...(comanda.telefone && Fomito.mascaraTelefone ? [`Celular: ${Fomito.mascaraTelefone(comanda.telefone)}`] : []),
      `Pedido por: ${r.por === "qr" ? `${r.nome || "cliente"} (QR Code da mesa)` : `garçom${r.quem ? ` ${r.quem}` : ""}`}`,
      linha,
      itens,
      ...valores,
    ].map((t) => ({ t }));
    return juntar({ topo: m.topo, meio, fim: m.fim });
  }

  /**
   * Lote 10 (decisão do dono): comprovante da conta da mesa recebida na Frente de caixa. Recebe a comanda FECHADA
   * (a resposta de /comandas/:mesa/fechar): a mesa, os itens de todas as rodadas agrupados (iguais somam a quantidade),
   * o subtotal, o desconto ou acréscimo, o total, as formas de pagamento e, no dinheiro, o recebido e o troco.
   * Topo e fim são os do modelo da notinha (Configurações › Impressora).
   */
  function textoCupomConta(comanda) {
    const { impressao } = Fomito.config.ler();
    const m = modeloDe(impressao);
    const quando = new Date(comanda.fechadaEm || Date.now());
    const data = quando.toLocaleDateString("pt-BR") + " " + quando.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const grupos = new Map();
    for (const r of comanda.rodadas || []) {
      for (const it of r.itens || []) {
        const unit = it.preco ?? Fomito.produto(it.id).preco;
        const chave = JSON.stringify([it.id, it.nome, unit, it.extras || [], it.obs || "", it.sem || []]);
        const g = grupos.get(chave) || { item: it, qtd: 0, unit };
        g.qtd += Number(it.qtd) || 0;
        grupos.set(chave, g);
      }
    }
    const itens = [...grupos.values()].map((g) => linhasItem(g.qtd, g.item.nome || Fomito.produto(g.item.id).nome, g.unit * g.qtd, g.item, m)).join("\n");
    const subtotal = Number(comanda.total) || 0;
    /* Serviço da mesa (lote 9): consumo e serviço em linhas à parte (comanda.total já inclui o serviço) */
    const servico = Number(comanda.servico) || 0;
    const dif = comanda.ajusteValor?.diferenca || 0;
    const pago = comanda.ajusteValor?.cobrado ?? subtotal;
    const nomeForma = (f) => (f === "convenio" ? "Convenio" : Fomito.formaPag(f)?.nome || f);
    const pagamentos = (comanda.pagamentos || []).flatMap((x) => [
      colunas(`  ${nomeForma(x.forma)}${x.forma === "convenio" && x.cliente ? ` ${x.cliente}` : ""}`.slice(0, 30), valor(Number(x.valor) || 0)),
      ...(x.forma === "dinheiro" && x.recebido != null ? [colunas("    Recebido", valor(Number(x.recebido))), colunas("    Troco", valor(Number(x.troco) || 0))] : []),
    ]);
    const meio = [
      colunas(`MESA ${String(comanda.mesa).padStart(2, "0")}`, comanda.numero ? `COMANDA #${comanda.numero}` : ""),
      data,
      /* Conta separada por pessoa (11/12): a parte de quem pagou, não a mesa toda */
      ...(comanda.parteDe ? [centro("CONTA SEPARADA (PARTE DA MESA)"), ...(comanda.pessoa ? quebrar(`Pessoa: ${comanda.pessoa}`, 42, "     ") : [])]
        : comanda.nome ? quebrar(`${m.rotulos.cliente}: ${comanda.nome}`, 42, "     ") : []),
      linha,
      itens,
      linha,
      ...(servico > 0 ? [colunas("Consumo", "R$ " + valor(subtotal - servico)), colunas(`Servico (${(Number(comanda.servicoBp || 1000) / 100).toLocaleString("pt-BR")}%)`, "R$ " + valor(servico))] : []),
      /* Subtotal só com desconto ou acréscimo (sem ajuste é igual ao total); se o dono chamou o TOTAL de "Subtotal", a linha
         de cima vira "Consumo" (revisão do lote 10: nada de duas linhas com o mesmo nome) */
      ...(Math.abs(dif) >= 0.005 ? [
        /* Lote 9c (revisão): com o serviço, "Consumo" já é a linha de cima; esta vira "Total da conta" */
        colunas(/^\s*subtotal\s*$/i.test(m.rotulos.total) ? (servico > 0 ? "Total da conta" : "Consumo") : "Subtotal", "R$ " + valor(subtotal)),
        colunas(dif < 0 ? "Desconto" : "Acrescimo", (dif < 0 ? "- " : "+ ") + valor(Math.abs(dif))),
      ] : []),
      colunas(m.rotulos.total, "R$ " + valor(pago)),
      linha,
      `${m.rotulos.pagamento}:`,
      ...pagamentos,
    ].map((t) => ({ t }));
    return juntar({ topo: m.topo, meio, fim: m.fim });
  }

  /**
   * Receber várias contas juntas (07/12): o comprovante de cada conta incluída (o cupom do pedido ou o comprovante da mesa,
   * cada um com a sua parte do pagamento) e, no fim, o resumo do conjunto: as contas, o total, as formas e, no dinheiro, o
   * recebido e o troco. resposta: a de POST /frente/receber-juntas ({ contas: [{ tipo, pedido | comanda }], recebidoJunto }).
   */
  function textoCupomJuntas(resposta) {
    const { impressao } = Fomito.config.ler();
    const m = modeloDe(impressao);
    const j = resposta.recebidoJunto || {};
    const quando = new Date(j.em || Date.now());
    const data = quando.toLocaleDateString("pt-BR") + " " + quando.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
    const cadaConta = (resposta.contas || []).map((x) => (x.tipo === "mesa" ? textoCupomConta(x.comanda) : textoCupom(Fomito.pedidos.completar(x.pedido))));
    const nomeForma = (f) => Fomito.formaPag(f)?.nome || f;
    const meio = [
      centro("*** RECEBIMENTO CONJUNTO ***"),
      data,
      linha,
      ...(j.contas || []).map((x) => colunas(`${x.rotulo}${x.numero ? ` - comanda #${x.numero}` : ""}`.slice(0, 30), valor(Number(x.valor) || 0))),
      linha,
      colunas(m.rotulos.total, "R$ " + valor(Number(j.total) || 0)),
      linha,
      `${m.rotulos.pagamento}:`,
      ...(j.pagamentos || []).flatMap((x) => [
        colunas(`  ${nomeForma(x.forma)}`.slice(0, 30), valor(Number(x.valor) || 0)),
        ...(x.forma === "dinheiro" && x.recebido != null ? [colunas("    Recebido", valor(Number(x.recebido))), colunas("    Troco", valor(Number(x.troco) || 0))] : []),
      ]),
    ].map((t) => ({ t }));
    return [...cadaConta, juntar({ topo: m.topo, meio, fim: m.fim })].join("\n\n");
  }

  /** Manda um texto para a impressora térmica (pela impressão do navegador). */
  /* Conferência de 07/12: depois de imprimir, a área fica vazia (a notinha completa da cozinha não fica guardada na página) */
  /* 08/12 (Elgin i9): a impressora térmica, quando o Windows usa o driver de texto, troca acento por símbolo ("IRMÃOS" saiu
     "IRM|OS"). A notinha impressa sai sem acento e só com letras simples (o resto da notinha já era assim: "Servico",
     "Acrescimo"). A prévia na tela usa o mesmo texto. */
  const SIMPLES = { "º": "o", "ª": "a", "°": "o", "–": "-", "—": "-", "…": "...", "“": '"', "”": '"', "‘": "'", "’": "'", "×": "x", "·": "-", "•": "-", "\u00a0": " ", "\t": " " };
  const semAcento = (texto) => String(texto)
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\n\x20-\x7e]/g, (c) => SIMPLES[c] ?? "");

  /* ---------- Impressão direta (09/12, Elgin i9 do 3 Irmãos) ----------
     O navegador não deixa o site escolher a impressora nem o tamanho do papel (quem manda é o driver do Windows, e no
     restaurante ele só oferecia A4). Com o programa "Fomito Impressora" instalado no computador (public/impressora/
     instalar-fomito-impressora.cmd), a notinha vai por http://localhost:9123 direto para a impressora térmica, em
     ESC/POS: letra da própria impressora, largura da bobina e corte do papel, sem a janela do Chrome.
     Vale por computador (localStorage). Se o programa não responder, cai na impressão do navegador, como antes. */
  const DIRETA_CHAVE = "fomito-impressao-direta";
  const DIRETA_URL = "http://localhost:9123";
  const impressaoDireta = {
    ler() {
      try { return { ligada: false, impressora: "", ...JSON.parse(localStorage.getItem(DIRETA_CHAVE) || "{}") }; }
      catch { return { ligada: false, impressora: "" }; }
    },
    salvar(mudanca) { localStorage.setItem(DIRETA_CHAVE, JSON.stringify({ ...impressaoDireta.ler(), ...mudanca })); },
    /** { programa, versao, impressoras: [nomes] } ou erro, se o programa não está ligado neste computador */
    async status() {
      const r = await fetch(DIRETA_URL + "/status", { signal: AbortSignal.timeout(2500) });
      if (!r.ok) throw new Error("O programa Fomito Impressora não respondeu");
      return r.json();
    },
    async enviar(texto) {
      const { impressora } = impressaoDireta.ler();
      if (!impressora) throw new Error("escolha a impressora em Configurações › Impressora");
      const largura = Fomito.config.ler()?.impressao?.largura;
      const r = await fetch(DIRETA_URL + "/imprimir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto, impressora, colunas: largura === "58mm" ? 32 : 48, cortar: true }),
        signal: AbortSignal.timeout(10000),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.erro || "o programa Fomito Impressora não respondeu");
    },
  };

  function imprimirNoNavegador(texto) {
    let area = document.getElementById("areaImpressao");
    if (!area) {
      area = document.createElement("pre");
      area.id = "areaImpressao";
      document.body.appendChild(area);
      window.addEventListener("afterprint", () => { area.textContent = ""; });
    }
    area.textContent = texto;
    tamanhoDaPagina(texto);
    try { window.print(); } catch { /* alguns ambientes bloqueiam a janela de impressão */ }
  }

  /* 17/12 (3 Irmãos, pedido #1096): a notinha saiu com um pedaço grande em branco no meio. O "size: 80mm auto" do base.css
     não vale para o Chrome (ele ignora a regra inteira), então a página ficava do tamanho do papel escolhido na impressora
     e a notinha mais comprida era cortada em duas páginas, com papel em branco entre elas. Agora a página tem a altura
     exata da notinha (linhas de 16px, já contando as que passam de 42 colunas e descem), e ela sai sempre numa página só. */
  function tamanhoDaPagina(texto) {
    const linhas = String(texto).split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / 42)), 0);
    const alturaMm = Math.ceil(linhas * 16 * 25.4 / 96) + 6; // 16px por linha (96px = 1 polegada) + uma folguinha
    let estilo = document.getElementById("paginaImpressao");
    if (!estilo) {
      estilo = document.createElement("style");
      estilo.id = "paginaImpressao";
      document.head.appendChild(estilo);
    }
    /* 23/12 (3 Irmãos, pedido #1165): com margem na janela de impressão, o Chrome imprimia a data, o nome da página, o link do
       painel e "1/1". Quando a página diz o que vai na margem (aqui, nada), ele deixa de pôr os dele (Chrome 131 ou mais novo). */
    const semLink = '@top-center { content: ""; } @bottom-center { content: ""; }';
    estilo.textContent = `@media print { @page { size: 80mm ${alturaMm}mm; margin: 0; ${semLink} } }`;
  }

  function imprimirTexto(texto) {
    texto = semAcento(texto);
    if (impressaoDireta.ler().ligada) {
      impressaoDireta.enviar(texto).catch((err) => {
        Fomito.toast?.(`A impressão direta falhou (${err.message}). Abrindo a impressão do navegador.`, "info");
        imprimirNoNavegador(texto);
      });
    } else {
      imprimirNoNavegador(texto);
    }
    return texto;
  }

  /** Imprime o cupom do pedido. Retorna o texto para mostrar a prévia na tela. */
  const imprimirCupom = (pedido, impressaoTeste) => imprimirTexto(textoCupom(pedido, impressaoTeste));
  /** Imprime a notinha da cozinha de uma rodada da comanda. */
  const imprimirComanda = (comanda, indice) => imprimirTexto(textoCupomComanda(comanda, indice));
  /** Imprime o comprovante da conta da mesa recebida (Lote 10). */
  const imprimirConta = (comanda) => imprimirTexto(textoCupomConta(comanda));
  /** Imprime as contas recebidas juntas e o resumo do conjunto (07/12). */
  const imprimirJuntas = (resposta) => imprimirTexto(textoCupomJuntas(resposta));

  /* ---------- 3. WHATSAPP (prévia das mensagens) ---------- */
  /**
   * Monta a mensagem do status e "envia".
   * No sistema real, o backend Node.js faz:
   *   POST {apiUrl}/message/sendText/{instancia}
   *   headers: { apikey: <chave> }
   *   body:    { number: "5511999999999", text: "<mensagem>" }
   */
  function enviarWhatsApp(pedido, status) {
    const { whatsapp, marca } = Fomito.config.ler();
    const modelo = whatsapp.modelos[status];
    if (!modelo?.ativo || !pedido.telefone) return null;
    const forma = Fomito.formaPag(pedido.pag);
    const texto = Fomito.config.montarMensagem(modelo.texto, {
      nome: pedido.cliente.split(" ")[0],
      pedido: pedido.num,
      loja: marca.nome,
      total: moeda(pedido.total),
      previsao: Fomito.dados.lanchonete.tempoEntrega,
      pagamento: forma ? forma.nome + (pedido.pag === "dinheiro" && pedido.troco ? `, troco para ${moeda(pedido.troco)}` : "") : "-",
    });
    return { para: pedido.telefone, titulo: modelo.titulo, texto, simulado: !whatsapp.conectado };
  }

  /* ---------- 4. AVISOS PARA GARÇOM E MOTOBOY ----------
     Lote 3B (sem Web Push, que ficou no backlog por decisão do dono):
     • notificação pelo Service Worker (registration.showNotification): é o único jeito que o Chrome do
       Android aceita ("new Notification()" lança erro lá). new Notification fica só como reserva no computador;
     • cada aviso tem a própria tag (por pedido ou mesa) e renotify: o segundo aviso toca de novo, em vez de
       trocar o primeiro em silêncio; ícone em PNG (o Android não mostra SVG);
     • vibração direta só com a tela à vista (escondida, o Chrome ignora: quem vibra é a notificação);
     • som retomado ao voltar para a tela e "Manter a tela acesa" (Wake Lock), guardado no aparelho;
     • quadro honesto: o que funciona e o que não funciona neste aparelho, com "Enviar aviso de teste".
     Com a tela bloqueada, o celular congela a página: o aviso chega ao desbloquear. */
  const CHAVE_AVISOS = "fomito.avisos";
  const CHAVE_TELA_ACESA = "fomito.telaAcesa";
  const ICONE = "../compartilhado/img/icone-192.png";
  const SELO = "../compartilhado/img/icone-selo-96.png"; // ícone pequeno da barra de notificações do Android
  /* Sem location/navigator (ex.: o teste da Etapa 3 carrega este arquivo num contexto mínimo para o cupom): os avisos só ficam desligados */
  const nav = typeof navigator !== "undefined" ? navigator : {};
  const telaAtual = typeof location !== "undefined" ? location.pathname.split("/").filter(Boolean)[0] : "";
  const telaComAvisos = ["garcom", "motoboy"].includes(telaAtual);
  const ehIphone = /iPhone|iPad|iPod/.test(nav.userAgent || "") || (nav.platform === "MacIntel" && nav.maxTouchPoints > 1);
  const ehAndroid = /Android/.test(nav.userAgent || "");
  const nomeDoApp = { garcom: "Garçom", motoboy: "Entregas" }[telaAtual] || "Garçom (ou Entregas)";
  const instalado = () => { try { return matchMedia("(display-mode: standalone)").matches || navigator.standalone === true; } catch { return false; } };
  const podeNotificar = () => "Notification" in window;
  const notificacoesAtivas = () => podeNotificar() && Notification.permission === "granted";
  const guardado = (chave) => { try { return localStorage.getItem(chave) === "1"; } catch { return false; } };
  const guardar = (chave, sim) => { try { localStorage.setItem(chave, sim ? "1" : "0"); } catch { /* sem armazenamento */ } };
  /** Avisos ligados neste aparelho: o navegador liberou a notificação OU a pessoa já tocou em Ativar (som e vibração) */
  const avisosLigados = () => notificacoesAtivas() || guardado(CHAVE_AVISOS);

  /* Service Worker mínimo (../sw.js, sem cópia offline): só no garçom e no motoboy, com o escopo da própria tela */
  const comSW = telaComAvisos && "serviceWorker" in nav && window.isSecureContext;
  if (comSW) navigator.serviceWorker.register("../sw.js", { scope: "./" }).catch(() => { /* sem Service Worker: fica a reserva */ });
  const registroAtivo = () => (comSW
    ? Promise.race([navigator.serviceWorker.ready, new Promise((ok) => setTimeout(() => ok(null), 3000))])
    : Promise.resolve(null));

  /** Pede permissão para notificar. Retorna "granted", "denied", "default" ou "indisponivel". */
  async function ativarNotificacoes() {
    liberarSom();
    guardar(CHAVE_AVISOS, true);
    if (!podeNotificar()) return "indisponivel";
    let r;
    try { r = await Notification.requestPermission(); } catch { r = "denied"; }
    /* Notificações push (11/12): permitido, o aparelho também passa a receber os avisos com o app fechado */
    if (r === "granted" && Fomito.push) { try { await Fomito.push.ativar("equipe"); } catch { /* fica o aviso com a tela aberta */ } conferirPush(); }
    return r;
  }

  /* Push ligado neste aparelho (11/12): o servidor já manda a notificação de cada aviso; a tela não repete */
  let pushAqui = null;
  async function conferirPush() {
    if (!telaComAvisos || !Fomito.push) return;
    const antes = pushAqui;
    pushAqui = await Fomito.push.situacao().catch(() => "indisponivel");
    if (antes !== pushAqui) setTimeout(redesenharQuadros, 0);
  }

  /* O navegador só deixa tocar som depois de um toque na tela: o primeiro toque já libera.
     O estado do áudio muda DEPOIS do resume() (assíncrono): o quadro é redesenhado quando ele muda (revisão). */
  function vigiarAudio() {
    if (audio && !audio.onstatechange) audio.onstatechange = somMudou;
  }
  function liberarSom() {
    try {
      audio ||= new (window.AudioContext || window.webkitAudioContext)();
      vigiarAudio();
      const r = audio.resume?.();
      if (r?.then) r.then(somMudou, () => {});
    } catch { /* sem áudio */ }
  }
  /* Redesenhar o quadro entre o toque (pointerdown) e o clique trocaria o botão tocado e o clique se perderia
     (revisão): espera o clique terminar; sem clique (teclado, volta para a tela), redesenha em 1,5 s. */
  let somPendente = false;
  function somMudou() {
    if (somPendente) return;
    somPendente = true;
    const fazer = () => {
      if (!somPendente) return;
      somPendente = false;
      setTimeout(redesenharQuadros, 0);
    };
    document.addEventListener("click", fazer, { once: true, capture: true });
    setTimeout(fazer, 1500);
  }
  ["pointerdown", "keydown"].forEach((ev) => document.addEventListener(ev, liberarSom, { once: true, capture: true }));

  /** Mostra a notificação do sistema. true: o navegador aceitou mostrar. */
  async function notificar(titulo, texto, tag) {
    if (!notificacoesAtivas()) return false;
    const url = location.origin + location.pathname; // tocar na notificação volta para esta tela
    try {
      const reg = await registroAtivo();
      if (reg?.showNotification) {
        await reg.showNotification(titulo, { body: texto, tag, renotify: true, icon: ICONE, badge: SELO, vibrate: [200, 100, 200, 100, 200], data: { url } });
        return true;
      }
    } catch { /* segue para a reserva */ }
    try { new Notification(titulo, { body: texto, tag, icon: ICONE }); return true; } catch { return false; } // reserva: computador
  }

  /** Som + vibração + notificação. tag: um aviso por pedido ou mesa (o mesmo aviso não se repete). */
  function avisar(titulo, texto, tag) {
    const tocou = tocarAlerta();
    if (document.visibilityState === "visible") {
      try { navigator.vibrate?.([200, 100, 200]); } catch { /* sem vibração */ }
    } else if (pushAqui !== "ligado") {
      notificar(titulo, texto, tag); // com a tela à vista, o aviso na tela e o som bastam; com o push ligado, o servidor avisa
    }
    return tocou;
  }

  /** Aviso de teste do quadro: som, vibração e notificação, mesmo com a tela à vista. */
  async function avisoDeTeste() {
    const { som } = Fomito.config.ler();
    const tocou = tocarAlerta(som?.volume ?? 0.6);
    try { navigator.vibrate?.([200, 100, 200]); } catch { /* sem vibração */ }
    const notificou = await notificar("Aviso de teste", "Os avisos estão funcionando neste aparelho.", `teste-${Date.now()}`);
    const msg = notificou
      ? "Aviso de teste enviado. Confira a notificação na barra do celular."
      : tocou ? "Aviso de teste: o som tocou. A notificação não está liberada neste aparelho." : "Aviso de teste enviado. Toque na tela para liberar o som e tente novamente.";
    Fomito.toast?.(msg, notificou ? "sino" : "info");
    redesenharQuadros();
  }

  /* ---------- Manter a tela acesa (Wake Lock) ----------
     Desligado por padrão e guardado só neste aparelho. O celular solta a trava quando a tela some
     (outro app, bloqueio): ela é pedida de novo a cada volta para a tela.
     Revisão: um pedido por vez; se a caixa foi desmarcada enquanto o pedido estava no ar, a trava que
     chegar é solta na hora; o "release" de uma trava velha não apaga a atual. */
  let travaTela = null;
  let pedindoTela = null;
  const podeTelaAcesa = () => "wakeLock" in navigator;
  const querTelaAcesa = () => guardado(CHAVE_TELA_ACESA);
  function pedirTelaAcesa() {
    if (pedindoTela) return pedindoTela;
    if (!querTelaAcesa() || !podeTelaAcesa() || document.visibilityState !== "visible" || travaTela) return Promise.resolve();
    pedindoTela = (async () => {
      let trava = null;
      try { trava = await navigator.wakeLock.request("screen"); } catch { trava = null; }
      if (trava && (!querTelaAcesa() || document.visibilityState !== "visible")) {
        try { await trava.release(); } catch { /* já solta */ }
        trava = null;
      }
      if (trava) {
        travaTela = trava;
        trava.addEventListener("release", () => { if (travaTela === trava) { travaTela = null; redesenharQuadros(); } });
      }
    })().finally(() => { pedindoTela = null; redesenharQuadros(); });
    return pedindoTela;
  }
  async function manterTelaAcesa(ligar) {
    guardar(CHAVE_TELA_ACESA, ligar);
    if (ligar) return pedirTelaAcesa();
    const trava = travaTela;
    travaTela = null;
    try { await trava?.release(); } catch { /* já solta */ }
    redesenharQuadros();
  }
  /* Voltou para a tela: retoma o som (o celular suspende o áudio em segundo plano) e pede a tela acesa de novo */
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    try {
      vigiarAudio();
      if (audio && audio.state !== "running") { const r = audio.resume?.(); if (r?.then) r.then(somMudou, () => {}); }
    } catch { /* sem áudio */ }
    pedirTelaAcesa();
    redesenharQuadros(); // a permissão pode ter mudado nas configurações do celular
  });

  /* ---------- Quadro de avisos (garçom e motoboy) ----------
     Mostra o que funciona neste aparelho: som, notificação (permitida, bloqueada ou indisponível) e tela acesa. */
  const quadros = new Map(); // elemento → { quando }
  let quadroAberto = false;
  let estiloQuadro = false;
  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function colocarEstilo() {
    if (estiloQuadro) return;
    estiloQuadro = true;
    const s = document.createElement("style");
    s.textContent = `
      .quadro-avisos { border-radius: var(--raio-md); background: var(--verde-claro); color: var(--verde-escuro); font-size: 12.5px; }
      .quadro-avisos--atencao { background: var(--laranja-claro); color: var(--creme-texto); border: 1px solid var(--laranja-borda); }
      .quadro-avisos > summary { list-style: none; cursor: pointer; display: flex; align-items: center; gap: 8px; padding: 8px 12px; font-weight: 500; }
      .quadro-avisos > summary::-webkit-details-marker { display: none; }
      .quadro-avisos__ver { margin-left: auto; white-space: nowrap; font-weight: 700; text-decoration: underline; }
      .quadro-avisos__corpo { padding: 2px 12px 12px; display: flex; flex-direction: column; gap: 10px; color: var(--texto); }
      .quadro-avisos__lista { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 6px; }
      .quadro-avisos__lista li { display: flex; align-items: center; gap: 6px 10px; flex-wrap: wrap; background: var(--superficie); border: 1px solid var(--borda); border-radius: 10px; padding: 8px 10px; }
      .quadro-avisos__lista b { min-width: 92px; }
      .quadro-avisos__ok { color: var(--verde-escuro); font-weight: 700; }
      .quadro-avisos__alerta { color: var(--laranja-escuro); font-weight: 700; }
      .quadro-avisos__lista .btn { margin-left: auto; }
      .quadro-avisos__tela { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
      .quadro-avisos__nota { margin: 0; color: var(--texto-suave); line-height: 1.45; }
      .quadro-avisos__botoes { display: flex; gap: 8px; flex-wrap: wrap; }`;
    document.head.appendChild(s);
  }

  function htmlQuadro({ quando }) {
    if (!avisosLigados()) {
      return `
        <div class="ativar-avisos">
          ${Fomito.icone ? Fomito.icone("sino") : ""}
          <span>Ative os avisos para ser notificado quando ${esc(quando)}.</span>
          <button type="button" class="btn btn--destaque btn--sm" data-quadro="ativar">Ativar avisos</button>
        </div>`;
    }
    vigiarAudio();
    const somOk = !!audio && audio.state === "running";
    const notif = podeNotificar() ? Notification.permission : "indisponivel";
    const tela = !podeTelaAcesa() ? "indisponivel" : travaTela ? "ligada" : querTelaAcesa() ? "pedida" : "desligada";
    const atencao = !somOk || notif !== "granted";
    const estadoNotif = {
      granted: `<span class="quadro-avisos__ok">Permitida</span>`,
      denied: `<span class="quadro-avisos__alerta">Bloqueada</span>`,
      default: `<span class="quadro-avisos__alerta">Ainda não permitida</span><button type="button" class="btn btn--sm" data-quadro="permitir">Permitir notificação</button>`,
      indisponivel: `<span class="quadro-avisos__alerta">Indisponível neste navegador</span>`,
    }[notif];
    const estadoTela = tela === "indisponivel"
      ? `<span class="quadro-avisos__alerta">Indisponível neste navegador</span>`
      : `<label class="quadro-avisos__tela"><input type="checkbox" data-quadro="tela"${querTelaAcesa() ? " checked" : ""}> Manter a tela acesa</label>
         <span class="${tela === "ligada" ? "quadro-avisos__ok" : ""}">${tela === "ligada" ? "Ligada" : tela === "pedida" ? "Volta ao abrir esta tela" : "Desligada"}</span>`;
    /* Push (11/12): com ele ligado, o aviso chega com o app fechado ou a tela bloqueada */
    const estadoPush = {
      ligado: `<span class="quadro-avisos__ok">Recebe os avisos</span>`,
      desligado: notif === "granted" ? `<span class="quadro-avisos__alerta">Desligado</span><button type="button" class="btn btn--sm" data-quadro="push">Ligar</button>` : `<span class="quadro-avisos__alerta">Permita a notificação</span>`,
      bloqueado: `<span class="quadro-avisos__alerta">Bloqueado</span>`,
      iphone: `<span class="quadro-avisos__alerta">Adicione à Tela de Início</span>`,
    }[pushAqui] || `<span class="quadro-avisos__alerta">Indisponível neste navegador</span>`;
    /* Revisão: no iPhone a promessa é só a que se cumpre; a nota do Android só aparece no Android */
    const notas = pushAqui === "ligado"
      ? ["Os avisos chegam mesmo com o app fechado ou a tela bloqueada. Deixe a internet ligada."]
      : pushAqui === "iphone"
      ? ["No iPhone, para receber os avisos com o app fechado: toque em Compartilhar › Adicionar à Tela de Início, abra pelo ícone novo e ative os avisos por lá. Sem isso, os avisos chegam só com esta tela aberta."]
      : ehIphone
      ? ["No iPhone, os avisos chegam só com esta tela aberta. Com outro app aberto ou a tela bloqueada, não há aviso."]
      : ["Com a tela bloqueada, o celular pausa esta página: o aviso chega quando a tela for desbloqueada. Para receber na hora, mantenha esta tela aberta e a tela acesa (de preferência no carregador)."];
    notas.push(
      ...(notif === "denied" && ehAndroid ? [instalado()
        ? `Para liberar a notificação: Configurações › Apps › ${nomeDoApp} › Notificações.`
        : "Para liberar a notificação no Chrome: toque no ícone ao lado do endereço › Permissões › Notificações › Permitir e recarregue a página."] : []),
      ...(notif === "indisponivel" && !ehIphone ? ["Este navegador não mostra notificações. Use o Chrome atualizado."] : []),
      ...(tela === "indisponivel" ? ["Este navegador não mantém a tela acesa. Aumente o tempo de bloqueio da tela nas configurações do celular."] : []),
    );
    return `
      <details class="quadro-avisos${atencao ? " quadro-avisos--atencao" : ""}"${quadroAberto ? " open" : ""}>
        <summary>${Fomito.icone ? Fomito.icone(atencao ? "info" : "check", "ic--sm") : ""}<span>Avisos ativados${atencao ? " com limitações neste aparelho" : ""}. Você será avisado quando ${esc(quando)}.</span><span class="quadro-avisos__ver">Detalhes</span></summary>
        <div class="quadro-avisos__corpo">
          <ul class="quadro-avisos__lista">
            <li><b>Som</b>${somOk ? `<span class="quadro-avisos__ok">Liberado</span>` : `<span class="quadro-avisos__alerta">Toque em qualquer lugar da tela para liberar</span>`}</li>
            <li><b>Notificação</b>${estadoNotif}</li>
            <li><b>Tela acesa</b>${estadoTela}</li>
            ${Fomito.push ? `<li><b>App fechado</b>${estadoPush}</li>` : ""}
          </ul>
          ${notas.map((n) => `<p class="quadro-avisos__nota">${n}</p>`).join("")}
          <div class="quadro-avisos__botoes">
            <button type="button" class="btn btn--sm btn--destaque" data-quadro="teste">Enviar aviso de teste</button>
            ${ehIphone ? "" : `<button type="button" class="btn btn--sm" data-quadro="teste10">Testar em 10 segundos</button>`}
          </div>
        </div>
      </details>`;
  }

  function redesenharQuadros() {
    for (const [el, op] of quadros) {
      if (!el.isConnected) { quadros.delete(el); continue; }
      el.innerHTML = htmlQuadro(op);
    }
  }

  /**
   * Monta o quadro de avisos no elemento. quando: "um pedido ficar pronto" (completa a frase
   * "Você será avisado quando ..."). Os botões do quadro funcionam sozinhos.
   */
  function quadroAvisos(el, { quando }) {
    if (!el) return;
    colocarEstilo();
    quadros.set(el, { quando });
    el.innerHTML = htmlQuadro({ quando });
    if (el.dataset.quadroLigado) return;
    el.dataset.quadroLigado = "1";
    el.addEventListener("toggle", (e) => { if (e.target.matches?.(".quadro-avisos")) quadroAberto = e.target.open; }, true);
    el.addEventListener("change", (e) => { if (e.target.matches('[data-quadro="tela"]')) manterTelaAcesa(e.target.checked); });
    el.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-quadro]");
      if (!b || b.dataset.quadro === "tela") return;
      if (b.dataset.quadro === "ativar" || b.dataset.quadro === "permitir") {
        const r = await ativarNotificacoes();
        tocarAlerta(Fomito.config.ler().som?.volume ?? 0.6);
        Fomito.toast?.(r === "granted" ? "Avisos ativados" : "Som ativado. O navegador não liberou a notificação: mantenha esta tela aberta.", r === "granted" ? "sino" : "info");
        pedirTelaAcesa();
        return setTimeout(redesenharQuadros, 0); // depois do clique: o botão tocado não some no meio dele
      }
      if (b.dataset.quadro === "push") {
        try { await Fomito.push.ativar("equipe"); Fomito.toast?.("Avisos com o app fechado ligados", "sino"); } catch { Fomito.toast?.("Não foi possível ligar agora. Tente novamente.", "info"); }
        await conferirPush();
        return;
      }
      if (b.dataset.quadro === "teste") return avisoDeTeste();
      if (b.dataset.quadro === "teste10") {
        Fomito.toast?.("Saia desta tela ou abra outro aplicativo. O aviso de teste chega em 10 segundos.", "info");
        setTimeout(avisoDeTeste, 10000);
      }
    });
  }

  if (telaComAvisos) pedirTelaAcesa(); // escolha guardada neste aparelho: já pede ao abrir
  if (telaComAvisos) { conferirPush(); document.addEventListener("fomito:push", conferirPush); }

  Fomito.alertas = { semAcento, impressaoDireta, imprimirTexto, tocarAlerta, textoCupom, partesCupom, ROTULOS, imprimirCupom, textoCupomComanda, imprimirComanda, textoCupomConta, imprimirConta, textoCupomJuntas, imprimirJuntas, enviarWhatsApp, ativarNotificacoes, notificacoesAtivas, avisosLigados, podeNotificar, avisar, quadroAvisos, manterTelaAcesa };
})();
