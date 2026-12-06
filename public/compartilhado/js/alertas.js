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
  const linhasItem = (qtd, nome, total, item, m) => {
    const { adicionais, sem, incluso, obs } = Fomito.ajustesDoItem(item);
    /* Nome inteiro: o que não cabe ao lado do valor desce para a linha de baixo (antes era cortado:
       "Porção de Nugget Frito c/ Bat") */
    const preco = valor(total);
    const nomeLinhas = quebrar(`${qtd}x ${nome}`, 42 - preco.length - 1, "   ");
    return [
      colunas(nomeLinhas[0], preco),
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
      return linhasItem(qtd, nome || p.nome, unit * qtd, item, m);
    }).join("\n");
    const total = pedido.total;
    const a = pedido.ajustePedido; // desconto ou acréscimo dado pelo administrador no pedido
    const cobrar = a ? Math.round((total + (a.tipo === "acrescimo" ? a.valor : -a.valor)) * 100) / 100 : total;
    const pago = !!(pedido.pagoAntecipado || pedido.pagoAntes); // pago antes da entrega ou da retirada
    /* O que entrou no caixa: o "outro valor" do pagamento, senão o valor a cobrar (igual a Fomito.pedidos.valorPago) */
    const valorPago = pedido.ajusteValor?.cobrado ?? cobrar;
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
      { t: linha },
      ...(pedido.modo === "entrega" ? [{ col: [[{ r: "taxa" }], [(pedido.taxa ?? loja.taxaEntrega) > 0 ? valor(pedido.taxa ?? loja.taxaEntrega) : "Grátis"]] }] : []),
      { col: [[{ r: "total" }], ["R$ " + valor(total)]] },
      ...(linhasPagas || [
      /* Desconto ou acréscimo do pedido: a notinha mostra quanto cobrar de verdade */
      ...(a ? [{ col: [[a.tipo === "acrescimo" ? "Acrescimo" : "Desconto"], [(a.tipo === "acrescimo" ? "+ " : "- ") + valor(a.valor)]] }, ...(pago ? [] : [{ col: [["A COBRAR"], ["R$ " + valor(cobrar)]] }])] : []),
      /* Pedido já pago: em vez de "A COBRAR", o valor que foi pago */
      ...(pago ? [{ col: [["PAGO"], ["R$ " + valor(valorPago)]] }] : []),
      { t: linha },
      /* Pago antes (botão "Pagamento" ou "Já foi pago", ex.: Pix por telefone): a notinha avisa para não cobrar na entrega/retirada.
         Junção com a main: uma marca só ("*** JA PAGO - NAO COBRAR ***", rótulo editável), com a forma de pagamento. */
      ...(pago
        ? [{ p: [{ r: "pagamento" }, `: ${Fomito.formaPag(pedido.pagoCom)?.nome || pedido.pagoCom}`] }, { p: [{ r: "jaPago" }] }]
      /* Convênio: o cliente paga no fechamento, então a notinha avisa para não cobrar na entrega/retirada */
      : pedido.pag === "convenio"
        ? [{ p: [{ r: "pagamento" }, `: ${forma.nome}${pedido.convenio?.empresa ? ` ${pedido.convenio.empresa}` : ""}`] }, { p: [{ r: "naoCobrar" }] }]
        : [{ p: pedido.modo === "entrega" ? [{ r: "pagamento" }, `: ${forma?.nome || "-"} `, { r: "naEntrega" }] : forma ? [{ r: "pagamento" }, `: ${forma.nome} `, { r: "naRetirada" }] : [{ r: "pagBalcao" }] }]),
      ...(!pago && pedido.pag === "dinheiro" && pedido.troco ? [{ col: [[{ r: "trocoPara" }], [valor(pedido.troco)]] }, { col: [[{ r: "levarTroco" }], [valor(pedido.troco - cobrar)]] }] : []),
      /* Dinheiro sem "troco para": o cliente disse que tem o valor certo (o motoboy não precisa levar troco) */
      ...(!pago && pedido.pag === "dinheiro" && !pedido.troco && pedido.modo === "entrega" ? [{ p: [{ r: "semTroco" }] }] : []),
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
      return linhasItem(it.qtd, it.nome || p.nome, unit * it.qtd, it, m);
    }).join("\n");
    const totalRodada = r.itens.reduce((s, it) => s + (it.preco ?? Fomito.produto(it.id).preco) * it.qtd, 0);
    const meio = [
      centro("*** COMANDA DA MESA ***"),
      colunas(mesa, `${Fomito.comandas?.numeroPedido ? Fomito.comandas.numeroPedido(comanda, indice) : indice + 1}o PEDIDO`),
      data,
      ...(comanda.nome ? [`${m.rotulos.cliente}: ${comanda.nome}`] : []),
      ...(comanda.telefone && Fomito.mascaraTelefone ? [`Celular: ${Fomito.mascaraTelefone(comanda.telefone)}`] : []),
      `Pedido por: ${r.por === "qr" ? `${r.nome || "cliente"} (QR Code da mesa)` : `garçom${r.quem ? ` ${r.quem}` : ""}`}`,
      linha,
      itens,
      linha,
      colunas("Total deste pedido", "R$ " + valor(totalRodada)),
      /* Lote 9c (revisão): com o serviço na conta, ele aparece e o total da comanda já o inclui (como nas telas) */
      ...(Fomito.comandas.servico?.(comanda)?.valor ? [colunas(`Servico (${(Number(Fomito.comandas.servico(comanda).bp || 0) / 100).toLocaleString("pt-BR")}%)`, "R$ " + valor(Fomito.comandas.servico(comanda).valor))] : []),
      colunas("Total da comanda", "R$ " + valor(Fomito.comandas.totalComServico ? Fomito.comandas.totalComServico(comanda) : Fomito.comandas.total(comanda))),
      linha,
      "Pagamento ao final, com o garçom",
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
      ...(comanda.nome ? quebrar(`${m.rotulos.cliente}: ${comanda.nome}`, 42, "     ") : []),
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

  /** Manda um texto para a impressora térmica (pela impressão do navegador). */
  function imprimirTexto(texto) {
    let area = document.getElementById("areaImpressao");
    if (!area) {
      area = document.createElement("pre");
      area.id = "areaImpressao";
      document.body.appendChild(area);
    }
    area.textContent = texto;
    try { window.print(); } catch { /* alguns ambientes bloqueiam a janela de impressão */ }
    return texto;
  }

  /** Imprime o cupom do pedido. Retorna o texto para mostrar a prévia na tela. */
  const imprimirCupom = (pedido, impressaoTeste) => imprimirTexto(textoCupom(pedido, impressaoTeste));
  /** Imprime a notinha da cozinha de uma rodada da comanda. */
  const imprimirComanda = (comanda, indice) => imprimirTexto(textoCupomComanda(comanda, indice));
  /** Imprime o comprovante da conta da mesa recebida (Lote 10). */
  const imprimirConta = (comanda) => imprimirTexto(textoCupomConta(comanda));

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
     Som + vibração sempre; notificação do navegador quando ele permite
     (aparece mesmo com a aba em segundo plano). Próximo passo: Web Push com
     Service Worker, para o celular avisar com a tela bloqueada. */
  const CHAVE_AVISOS = "fomito.avisos";
  const podeNotificar = () => "Notification" in window;
  const notificacoesAtivas = () => podeNotificar() && Notification.permission === "granted";
  /** Avisos ligados neste aparelho: o navegador liberou a notificação OU a pessoa já tocou em Ativar (som e vibração) */
  const avisosLigados = () => {
    if (notificacoesAtivas()) return true;
    try { return localStorage.getItem(CHAVE_AVISOS) === "1"; } catch { return false; }
  };

  /** Pede permissão para notificar. Retorna "granted", "denied", "default" ou "indisponivel". */
  async function ativarNotificacoes() {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume?.();
    try { localStorage.setItem(CHAVE_AVISOS, "1"); } catch { /* sem armazenamento */ }
    if (!podeNotificar()) return "indisponivel";
    try { return await Notification.requestPermission(); } catch { return "denied"; }
  }

  /* O navegador só deixa tocar som depois de um toque na tela: o primeiro toque já libera */
  const liberarSom = () => {
    try { audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume?.(); } catch { /* sem áudio */ }
  };
  ["pointerdown", "keydown"].forEach((ev) => document.addEventListener(ev, liberarSom, { once: true, capture: true }));

  /** Som + vibração + notificação. tag evita repetir o mesmo aviso. */
  function avisar(titulo, texto, tag) {
    const tocou = tocarAlerta();
    try { navigator.vibrate?.([200, 100, 200]); } catch { /* sem vibração */ }
    if (notificacoesAtivas() && document.visibilityState !== "visible") {
      try { new Notification(titulo, { body: texto, tag, icon: "../compartilhado/img/simbolo.svg" }); } catch { /* alguns celulares exigem Service Worker */ }
    }
    return tocou;
  }

  Fomito.alertas = { imprimirTexto, tocarAlerta, textoCupom, partesCupom, ROTULOS, imprimirCupom, textoCupomComanda, imprimirComanda, textoCupomConta, imprimirConta, enviarWhatsApp, ativarNotificacoes, notificacoesAtivas, avisosLigados, podeNotificar, avisar };
})();
