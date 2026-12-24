/* ==========================================================================
   FOMITO · PAINEL › CAIXA
   --------------------------------------------------------------------------
   Carregado antes do painel.js. Usa compartilhado/js/caixa.js.
     1. Página Caixas (os caixas em lista) e Histórico de fechamentos (a Frente de caixa fica no frente.js)
     2. Janelas: abrir caixas, desfazer venda rápida (as antigas) e da Frente de caixa, corrigir, fechar um caixa
        (a janela "Nova movimentação" fica no financeiro.js)
     3. Cliques

   Caixas do restaurante (01/12): cada caixa (os que o restaurante criou) abre e fecha sozinho; o
   DINHEIRO vem do caixa novo (Fomito.estado.caixa.novo, em centavos). O caixa do dia de antes
   continua como o DIA da loja e o registro das vendas (correções, página do dia).
   Etapa 1 (05/12/2026): a lista "Pagamentos do dia" saiu da página Caixas. Corrigir um pagamento,
   refazer a divisão e desfazer a venda rápida ficam no detalhe do lançamento, em Movimentações.

   De onde vêm as entradas:
     • conta da mesa fechada pelo garçom (com recebido e troco)
     • entrega finalizada pelo motoboy (com recebido e troco)
     • venda rápida no balcão (bala, chiclete, refri): à parte dos lanches

   Correções: se o garçom ou o motoboy lançou errado (ex.: cartão, mas foi
   Pix), o responsável corrige aqui. Fica registrado quem lançou, quem
   corrigiu, quando, o motivo e o antes/depois. Nada é apagado.
   ========================================================================== */

let diaCaixa = null; // fechamento anterior aberto na página do dia: { id, dados, erro }
let filtroDia = "todos";
const formatoDinheiro = (texto) => Fomito.valor(texto); // aceita "50,00" e "50.00"
const horaCaixa = (ts) => new Date(ts).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
/* Quantas entregas (motoboy) ou mesas (garçom; mesa dividida conta uma vez) */
const qtdBolsa = (tipo, b) => (tipo === "garcom" ? (b.mesas ?? b.qtd) : b.qtd);

const dataCaixa = (ts) => new Date(ts).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
/* Caixa que juntou mais de um dia (ajuste 61): "2 dias juntos" */
const tagDiasJuntos = (cx) => (cx?.dias?.length > 1 ? `<span class="tag tag--roxo" title="Caixa de um dia anterior juntado com o seguinte e fechado de uma vez">${cx.dias.length} dias juntos</span>` : "");
const diasDoCaixa = (cx) => (cx?.dias || []).map((d) => { const [, m, dd] = d.split("-"); return `${dd}/${m}`; }).join(" e ");

/* "Faltou R$ 4,00" → "faltou R$ 4,00" (só a primeira letra: o "R$" continua maiúsculo) */
const minusculaInicial = (t) => t.charAt(0).toLowerCase() + t.slice(1);

/* Etiqueta da diferença entre o contado e o esperado */
function tagDiferenca(contado, esperado) {
  const d = Math.round((contado - esperado) * 100) / 100;
  if (Math.abs(d) < 0.005) return `<span class="tag tag--verde">Sem diferença</span>`;
  return d < 0 ? `<span class="tag tag--vermelho">Faltou ${moeda(-d)}</span>` : `<span class="tag tag--amarelo">Sobrou ${moeda(d)}</span>`;
}

/* O que mudou numa correção, em frases curtas: "Forma: Crédito → Pix" */
function mudancas(c) {
  const curtas = Fomito.NOMES_FORMAS; // lote 8: pelo cadastro
  const valor = (v) => (v == null ? "-" : moeda(v));
  /* Pagamento que nasceu numa correção (uma forma virou duas, 24/12; pessoa nova na divisão): só o que entrou */
  if (c.antes.forma == null && c.antes.valor == null) return [`Incluído: <b>${curtas[c.depois.forma] || "-"} ${valor(c.depois.valor)}</b>`];
  const linhas = [];
  if (c.antes.forma !== c.depois.forma) linhas.push(`Forma: <s>${curtas[c.antes.forma] || "-"}</s> → <b>${curtas[c.depois.forma] || "-"}</b>`);
  if (c.antes.valor !== c.depois.valor) linhas.push(`Valor: <s>${valor(c.antes.valor)}</s> → <b>${valor(c.depois.valor)}</b>`);
  if (c.antes.recebido !== c.depois.recebido) linhas.push(`Valor recebido: <s>${valor(c.antes.recebido)}</s> → <b>${valor(c.depois.recebido)}</b>`);
  if (c.antes.troco !== c.depois.troco) linhas.push(`Troco: <s>${valor(c.antes.troco)}</s> → <b>${valor(c.depois.troco)}</b>`);
  if (c.antes.ref !== c.depois.ref) linhas.push(`Descrição: <s>${c.antes.ref}</s> → <b>${c.depois.ref}</b>`);
  if (c.depois.caixaNome && c.antes.caixaNome !== c.depois.caixaNome) linhas.push(`Caixa: <s>${escDia(c.antes.caixaNome || "-")}</s> → <b>${escDia(c.depois.caixaNome)}</b>`);
  return linhas;
}
/* Correção de quantas formas a conta teve (24/12): "Dividido em 2 formas" ou "Juntado em uma forma só"; as outras, "" */
const correcaoDeFormas = (c) => (c.emPartes ? `Pagamento dividido em ${c.emPartes} formas` : c.juntou ? "Pagamento juntado em uma forma só" : "");
const resumoCorrecao = (c) => `Corrigido por ${c.por} às ${horaCaixa(c.em)}: ${mudancas(c).join(" · ").replace(/<[^>]+>/g, "")}`;

/* ---------- 1. PÁGINA CAIXAS ---------- */
function renderCaixa() {
  $('[data-secao="caixa"].secao').innerHTML = paginaCaixas();
}

/* ---------- 1a. HISTÓRICO DE FECHAMENTOS (sem item no menu: abre pela página Caixas) ----------
   A lista dos caixas já fechados; tocar num dia abre a página dele (1b). */
function renderFechamentos() {
  const secao = $('[data-secao="fechamentos"].secao');
  if (diaCaixa) { secao.innerHTML = paginaDia(); return; }
  /* A lista com os filtros, os números do topo e a trava do mês ficam no fechamentos.js.
     No topo: "‹ Caixas" à esquerda e, para o administrador, o botão "Travar mês" à direita */
  secao.innerHTML = `
    <div class="entre fech-topo"><button class="link link-voltar" data-ir-secao="caixa">‹ Caixas</button>${botaoTravasFech()}</div>
    ${paginaFechamentos()}`;
}

/* Redesenha a página do caixa que estiver aberta (Caixas, Histórico de fechamentos ou Movimentações,
   onde o detalhe de um lançamento também corrige o pagamento) */
function renderTelasCaixa() {
  if (!$('[data-secao="caixa"].secao').hidden) renderCaixa();
  if (!$('[data-secao="fechamentos"].secao').hidden) renderFechamentos();
  if (!$('[data-secao="movimentacoes"].secao').hidden) atualizarFin();
}

/* "Deveria ter R$ 220,65 · Contado R$ 220,65 [Bateu]" numa célula */
function linhaConferida(esperado, contado, onde) {
  return `<div class="conferida"><span class="pequeno"><span class="fraco">Esperado</span> <b class="num">${moeda(esperado)}</b></span><span class="pequeno"><span class="fraco">Contado ${onde}</span> <b class="num">${moeda(contado)}</b></span>${tagDiferenca(contado, esperado)}</div>`;
}

/* Iniciais para o círculo do nome: "João Pereira" → "JP" */
const iniciaisCaixa = (nome) => String(nome || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("");
const escAttr = (t) => String(t).replace(/"/g, "&quot;");
/* Etapa 5 · lote 8: os nomes curtos de antes nas 4 formas antigas; as outras pelo nome e pelo ícone do cadastro */
const CURTAS_ANTIGAS = { dinheiro: "Dinheiro", pix: "Pix", credito: "Crédito", debito: "Débito", convenio: "Convênio" };
const ICONE_FORMA = new Proxy({}, { get: (_, k) => (typeof k === "string" ? Fomito.iconeForma(k) : undefined) });
const CURTAS = new Proxy(CURTAS_ANTIGAS, { get: (o, k) => (k in o ? o[k] : typeof k === "string" ? Fomito.nomeForma(k) : undefined) });

/* ---------- Bolsas: motoboys e garçons ----------
   Cada um com o seu dinheiro (troco + o que recebeu) e a sua maquininha, separados da gaveta.
   O garçom só tem bolsa se a loja quiser: sem bolsa, as mesas dele entram no caixa. */
const TIPO_BOLSA = {
  motoboy: { titulo: "Bolsas dos motoboys", perfil: "motoboy", icone: "entrega", texto: "O troco, o dinheiro e a maquininha das entregas ficam com cada motoboy, separados da gaveta.", unidade: ["entrega", "entregas"] },
  garcom: { titulo: "Bolsas dos garçons", perfil: "garcom", icone: "mesa", texto: "Garçom com pochete e maquininha própria: as mesas que ele fecha ficam na bolsa dele. Sem bolsa, entram no caixa.", unidade: ["mesa", "mesas"] },
};
const doTipo = (r, tipo) => (tipo === "garcom" ? r.bolsasGarcons : r.bolsas) || {};
const chaveBolsa = (tipo, nome) => escAttr(`${tipo}|${nome}`);

/* Diferença entre o contado e o esperado, na hora em que digita */
function blocoDiferenca(contado, esperado, vazio) {
  if (contado == null) return `<div class="troco-painel">${icone("info", "ic--sm")} ${vazio}</div>`;
  const d = Math.round((contado - esperado) * 100) / 100;
  return Math.abs(d) < 0.005
    ? `<div class="diferenca diferenca--ok"><span>Sem diferença</span><strong>${moeda(0)}</strong></div>`
    : `<div class="diferenca ${d < 0 ? "diferenca--falta" : "diferenca--sobra"}"><span>${d < 0 ? "Falta" : "Sobra"}</span><strong>${moeda(Math.abs(d))}</strong></div>`;
}
const valorCampo = (el) => (el && el.value.trim() !== "" ? formatoDinheiro(el.value) : null);

/* Bloco "Maquininha": crédito e débito do extrato, comparados com o que o sistema registrou */
const blocoMaquininha = (esp, prefixo, titulo, semEsperado = false) => `
  <div class="conferir-bloco">
    <div class="entre"><span class="conferir-bloco__titulo">${icone("cartao", "ic--sm")} ${titulo}</span>${semEsperado ? "" : `<span class="pequeno suave">esperado ${moeda(esp.credito + esp.debito)}</span>`}</div>
    <div class="duas-entradas">
      <div class="campo"><label for="${prefixo}Credito">Crédito no extrato ${semEsperado ? "" : `<span class="fraco">(esperado ${moeda(esp.credito)})</span>`}</label><div class="campo-moeda"><span>R$</span><input id="${prefixo}Credito" class="input" inputmode="decimal" placeholder="0,00"></div></div>
      <div class="campo"><label for="${prefixo}Debito">Débito no extrato ${semEsperado ? "" : `<span class="fraco">(esperado ${moeda(esp.debito)})</span>`}</label><div class="campo-moeda"><span>R$</span><input id="${prefixo}Debito" class="input" inputmode="decimal" placeholder="0,00"></div></div>
    </div>
    <div id="${prefixo}DifCartao"></div>
  </div>`;
function diferencaMaquininha(c, esp, prefixo) {
  const cr = valorCampo($(`#${prefixo}Credito`, c)), db = valorCampo($(`#${prefixo}Debito`, c));
  if (cr == null && db == null) return blocoDiferenca(null, 0, "Emita o extrato da maquininha e informe os valores de crédito e débito.");
  return blocoDiferenca((cr || 0) + (db || 0), esp.credito + esp.debito);
}

/* ---------- Movimentações agrupadas ----------
   Os pagamentos da mesma comanda (conta dividida) ou do mesmo pedido viram um só cartão,
   que abre para mostrar cada pagamento. Tirar e colocar dinheiro ficam sozinhos. */
const TIPOS_MOV = {
  comanda: { nome: "Mesa", icone: "mesa", cor: "roxo" },
  entrega: { nome: "Entrega", icone: "entrega", cor: "laranja" },
  balcao: { nome: "Retirada", icone: "loja", cor: "azul" }, // 07/12: "Balcão" virou "Retirada", como no resto do sistema
  sangria: { nome: "Saída da gaveta", icone: "menos", cor: "vermelho" },
  suprimento: { nome: "Entrada na gaveta", icone: "mais", cor: "verde" },
  convenio: { nome: "Convênio recebido", icone: "convenio", cor: "verde" },
  rapida: { nome: "Venda rápida", icone: "doces", cor: "ciano" },
};
const abertosCaixa = new Set(); // cartões de movimentação abertos (continuam abertos ao atualizar a tela)

/* ---------- Pagamentos do dia sob demanda (fase C, P6) ----------
   A lista de pagamentos do dia não vem a cada atualização do tempo real: o servidor manda só o resumo
   (cx.resumo: as vendas, quantos pagamentos e a versão da lista). A lista é pedida (GET /caixa/pagamentos) quando
   uma janela precisa dela (corrigir, refazer a divisão, desfazer, ou o detalhe de uma venda em Movimentações),
   e de novo só quando a versão muda. pedidaEm: a versão do resumo que motivou o último pedido. */
const pagDia = { turno: null, versao: null, lista: null, pedidoTurno: null, pedidaEm: null, pedido: null, erro: "" };
/** A lista que a tela já tem do dia aberto (pode estar uma versão atrás enquanto a nova chega), ou null */
const pagamentosCarregados = (cx = Fomito.caixa.aberto()) => (cx && pagDia.turno === cx.id ? pagDia.lista : null);
const pagamentosEmDia = (cx) => !!cx && pagDia.pedidoTurno === cx.id && (pagDia.versao === cx.resumo?.versao || pagDia.pedidaEm === cx.resumo?.versao);
/** Pede a lista ao servidor (um pedido por vez) e devolve a lista do dia aberto */
function carregarPagamentosDia() {
  const cx = Fomito.caixa.aberto();
  if (!cx) return Promise.resolve([]);
  if (pagamentosCarregados(cx) && pagamentosEmDia(cx)) return Promise.resolve(pagDia.lista);
  if (!pagDia.pedido) {
    Object.assign(pagDia, { pedidoTurno: cx.id, pedidaEm: cx.resumo?.versao ?? null });
    pagDia.pedido = Fomito.api("GET", `/caixa/pagamentos?turno=${cx.id}`)
      .then((r) => { Object.assign(pagDia, { turno: r.turno, versao: r.versao, lista: Fomito.semTags(r.pagamentos), erro: "" }); return pagDia.lista; })
      .catch((err) => { pagDia.erro = err.message; throw err; })
      .finally(() => { pagDia.pedido = null; });
  }
  return pagDia.pedido;
}

function gruposMovimentos(movimentos, cx = Fomito.caixa.aberto() || { garcons: {} }) {
  /* Pagamento com caixaNome (todos desde os caixas do restaurante, e todos do turno marcado) já diz onde entrou:
     a conta antiga das bolsas por nome (contasCaixa.destino) só vale para os dias antigos, sem caixaNome */
  const destino = (m) => (m.caixaNome ? null : Fomito.contasCaixa.destino(cx, m));
  const grupos = [];
  const porChave = {};
  movimentos.forEach((m) => {
    const { chave, comanda: numComanda } = Fomito.contasCaixa.grupo(m);
    let g = porChave[chave];
    if (!g) { g = porChave[chave] = { chave, tipo: m.tipo, comanda: numComanda, movs: [], hora: m.hora }; grupos.push(g); }
    g.movs.push(m);
    g.hora = Math.max(g.hora, m.hora);
  });
  grupos.forEach((g) => {
    g.desfeita = g.movs.every((m) => m.desfeita);
    g.total = g.movs.reduce((s, m) => s + (m.desfeita ? 0 : m.valor), 0);
    g.corrigido = g.movs.some((m) => m.correcoes?.length);
    g.ajuste = g.movs.find((m) => m.ajuste?.diferenca && !m.desfeita)?.ajuste || null; // desconto ou valor a mais (item 20)
    g.formas = [...new Set(g.movs.map((m) => m.forma))];
    /* O que esse cartão mudou na gaveta do balcão */
    g.gaveta = g.movs.reduce((s, m) => s + (m.desfeita ? 0 : m.tipo === "sangria" ? -m.valor : m.tipo === "suprimento" ? m.valor : m.forma === "dinheiro" && !destino(m) ? m.valor : 0), 0);
    g.bolsa = destino(g.movs[0]); // dias antigos: entrega → motoboy; mesa de garçom com bolsa → garçom
  });
  return grupos.sort((a, b) => b.hora - a.hora);
}

/* Resumo das correções de um cartão: "Divisão refeita: 3 → 4 pessoas" ou "Corrigido por…" */
function avisoCorrecao(g) {
  const lotes = {};
  g.movs.forEach((m) => (m.correcoes || []).forEach((c) => { (lotes[`${c.em}|${c.motivo}`] ||= { ...c, qtd: 0, novos: 0 }).qtd++; if (c.antes.forma == null && c.antes.valor == null) lotes[`${c.em}|${c.motivo}`].novos++; }));
  const lista = Object.values(lotes).sort((a, b) => a.em - b.em);
  if (!lista.length) return "";
  return lista.map((l) => {
    const deFormas = correcaoDeFormas(l);
    const redivisao = !deFormas && g.tipo === "comanda" && (l.qtd > 1 || l.novos);
    return `<div class="mov__aviso">${icone("editar", "ic--sm")}<span><b>${deFormas || (redivisao ? `Divisão refeita${l.novos ? ` (+${l.novos} pessoa${l.novos > 1 ? "s" : ""})` : ""}` : "Pagamento corrigido")}</b> por ${l.por} às ${horaCaixa(l.em)}<br><span class="fraco">“${l.motivo}”</span></span></div>`;
  }).join("");
}

/* Desconto ou valor a mais no recebimento (item 20): quanto era, quanto foi cobrado e o motivo */
function avisoAjuste(g) {
  const a = g.ajuste;
  if (!a) return "";
  const m = g.movs.find((x) => x.ajuste) || g.movs[0];
  const convenio = m.tipo === "convenio";
  const cobrado = a.total + a.diferenca;
  return `<div class="mov__aviso mov__aviso--${a.diferenca < 0 ? "desconto" : "amais"}">${icone("editar", "ic--sm")}<span><b>${Fomito.ajusteValor.rotulo(a.diferenca)}</b> ${convenio ? `· devido ${moeda(a.total)}, pago ${moeda(cobrado)}, quitado` : `· ${g.tipo === "comanda" ? "conta" : "pedido"} ${moeda(a.total)}, cobrado ${moeda(cobrado)}`} · por ${escDia(m.por)} às ${horaCaixa(m.hora)}<br><span class="fraco">“${escDia(a.motivo)}”</span></span></div>`;
}

/* Lista de todos os descontos e valores a mais de um caixa (aberto ou de um dia anterior) */
const movsComAjuste = (cx) => (cx?.movimentos || []).filter((m) => m.ajuste?.diferenca && !m.desfeita).sort((a, b) => a.hora - b.hora);
function linhaAjuste(m) {
  const a = m.ajuste;
  const [titulo, detalhe] = String(m.ref || "").split(" · ");
  const cobrado = a.total + a.diferenca;
  const base = m.tipo === "convenio" ? `Devido ${moeda(a.total)} · pago ${moeda(cobrado)}` : `${m.tipo === "comanda" ? "Conta" : "Pedido"} ${moeda(a.total)} · cobrado ${moeda(cobrado)}`;
  return `
    <div class="ajuste-linha">
      <span class="pilha min-0" style="gap:1px">
        <span><b>${escDia(titulo)}</b>${detalhe ? ` <span class="fraco">${escDia(detalhe)}</span>` : ""}</span>
        <span class="pequeno">${base} · ${CURTAS[m.forma] || m.forma} · ${escDia(m.por)} às ${horaCaixa(m.hora)}</span>
        <span class="pequeno fraco">“${escDia(a.motivo)}”</span>
      </span>
      <strong class="num ${a.diferenca < 0 ? "texto-desconto" : "texto-amais"}">${a.diferenca < 0 ? "−" : "+"} ${moeda(Math.abs(a.diferenca))}</strong>
    </div>`;
}
/* Decisão do dono de 07/12: a correção de valor de pagamento entra aqui, uma linha por venda, com a origem escrita
   (Fomito.contasCaixa.correcoesDeValor; a mesma conta do relatório de descontos). A linha mostra o que a correção mudou;
   os totais usam o efeito (revisão R1: a correção para cima abate primeiro o desconto da venda) */
function linhaCorrecaoValor(v) {
  const m = v.m, c = v.correcao;
  const [titulo, detalhe] = String(m.ref || "").split(" · ");
  return `
    <div class="ajuste-linha">
      <span class="pilha min-0" style="gap:1px">
        <span><b>${escDia(titulo)}</b>${detalhe ? ` <span class="fraco">${escDia(detalhe)}</span>` : ""} <span class="tag tag--amarelo">Correção de pagamento</span></span>
        <span class="pequeno">${m.tipo === "comanda" ? "Conta" : "Pedido"} ${moeda(v.base)} · pago ${moeda(v.antes)} · corrigido para ${moeda(v.depois)} · ${escDia(c.por)} às ${horaCaixa(c.em)}</span>
        <span class="pequeno fraco">“${escDia(c.motivo)}”</span>
      </span>
      <strong class="num ${v.diferenca < 0 ? "texto-desconto" : "texto-amais"}">${v.diferenca < 0 ? "−" : "+"} ${moeda(Math.abs(v.diferenca))}</strong>
    </div>`;
}
const totaisAjuste = (lista, correcoes = []) => ({
  descontos: Math.max(0, lista.filter((m) => m.ajuste.diferenca < 0).reduce((s, m) => s - m.ajuste.diferenca, 0) + correcoes.reduce((s, v) => s + v.efeito.descontos, 0)),
  acrescimos: Math.max(0, lista.filter((m) => m.ajuste.diferenca > 0).reduce((s, m) => s + m.ajuste.diferenca, 0) + correcoes.reduce((s, v) => s + v.efeito.acrescimos, 0)),
});
/* Revisão R3: o "já com R$ … de desconto" do card Total de vendas usa a mesma conta do bloco Descontos e acréscimos */
const descontosDoDia = (cx) => Fomito.contasCaixa.descontosComCorrecoes(cx?.movimentos || []);
const tagsAjuste = ({ descontos, acrescimos }) => `${descontos ? `<span class="tag tag--vermelho">Descontos ${moeda(descontos)}</span>` : ""}${acrescimos ? `<span class="tag tag--verde">Acréscimos ${moeda(acrescimos)}</span>` : ""}`;
function blocoAjustes(cx) {
  const lista = movsComAjuste(cx);
  const correcoes = Fomito.contasCaixa.correcoesDeValor(cx?.movimentos || []);
  if (!lista.length && !correcoes.length) return "";
  return `
    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha gap-2"><h3>Descontos e acréscimos</h3><span class="pequeno fraco">O caixa e as bolsas já consideram o valor cobrado.</span></div><span class="linha gap-6 quebra">${tagsAjuste(totaisAjuste(lista, correcoes))}</span></div>
      <div class="ajustes-lista">${lista.map(linhaAjuste).join("")}${correcoes.map(linhaCorrecaoValor).join("")}</div>
    </div>`;
}

function efeitoGrupo(g) {
  const m = g.movs[0];
  if (g.tipo === "sangria") return `<span class="valor-saida">− ${moeda(g.total)} da gaveta</span>`;
  if (g.tipo === "suprimento") return `<span class="valor-entrada">+ ${moeda(g.total)} na gaveta</span>`;
  if (g.desfeita) return "desfeita · não contabilizada";
  /* Caixas do restaurante: o pagamento diz em qual caixa entrou */
  const caixas = [...new Set(g.movs.map((x) => x.caixaNome).filter(Boolean))];
  if (caixas.length && !g.formas.every((f) => f === "convenio")) return `em ${caixas.map(escDia).join(" e ")}`;
  if (g.tipo === "rapida" && m.forma !== "dinheiro") return m.forma === "pix" ? "entra na conta" : "na maquininha do caixa";
  if (g.formas.every((f) => f === "convenio")) return "no convênio do cliente";
  if (g.bolsa && g.formas.some((f) => f !== "pix")) return `na bolsa do ${String(g.bolsa.nome).split(" ")[0]}`;
  if (g.gaveta) return `<span class="valor-entrada">+ ${moeda(g.gaveta)} na gaveta</span>`;
  return "entra na conta";
}

/* Cartão de um pagamento (ou de vários da mesma mesa/pedido) na página de um dia do Histórico: só consulta.
   As correções do dia aberto ficam no detalhe do lançamento, em Movimentações (Etapa 1). */
function cartaoMovimento(g) {
  const t = TIPOS_MOV[g.tipo] || TIPOS_MOV.balcao;
  /* Parte juntada numa forma só (24/12): aparece riscada e não conta entre os pagamentos */
  const ativos = g.desfeita ? g.movs : g.movs.filter((m) => !m.desfeita);
  const m0 = ativos[0];
  const gaveta = g.tipo === "sangria" || g.tipo === "suprimento";
  const [titulo, detalhe] = gaveta ? [t.nome, m0.ref] : String(m0.ref).split(" · ");
  const divisao = g.tipo === "comanda" ? m0.divisao ?? ativos.length : 0; // em quantas pessoas (em mais de uma forma não é divisão)
  const aberto = abertosCaixa.has(g.chave);
  const sub = [horaCaixa(g.hora), m0.por, ativos.length > 1 ? `${ativos.length} pagamentos` : (gaveta ? "" : CURTAS[m0.forma]), divisao > 1 ? `dividida em ${divisao}` : ""].filter(Boolean).join(" · ");
  return `
    <details class="mov mov--${t.cor}" data-mov="${g.chave}" ${aberto ? "open" : ""}>
      <summary>
        <span class="mov__icone">${icone(t.icone, "ic--sm")}</span>
        <span class="mov__texto">
          <span class="mov__titulo">${titulo}${detalhe ? ` <span class="mov__detalhe">${detalhe}</span>` : ""}${g.corrigido ? ` <span class="tag tag--amarelo">Corrigido</span>` : ""}${g.ajuste ? ` <span class="tag ${g.ajuste.diferenca < 0 ? "tag--vermelho" : "tag--verde"}">${g.ajuste.diferenca < 0 ? "Desconto" : "Acréscimo"}</span>` : ""}${g.desfeita ? ` <span class="tag tag--cinza">Desfeita</span>` : ""}</span>
          <span class="mov__sub">${sub}</span>
        </span>
        <span class="mov__valor"><strong class="${g.tipo === "sangria" ? "valor-saida" : ""}">${g.tipo === "sangria" ? "− " : ""}${g.desfeita ? `<s class="fraco">${moeda(m0.valor)}</s>` : moeda(g.total)}</strong><span>${efeitoGrupo(g)}</span></span>
        <span class="mov__seta">${icone("baixo", "ic--sm")}</span>
      </summary>
      <div class="mov__corpo">
        ${g.desfeita ? `<div class="mov__aviso">${icone("fechar", "ic--sm")}<span><b>${textoDesfeita(m0)}</b> por ${escDia(m0.desfeita.por)} às ${horaCaixa(m0.desfeita.em)}<br><span class="fraco">“${escDia(m0.desfeita.motivo)}”</span></span></div>` : ""}
        ${avisoAjuste(g)}
        ${avisoCorrecao(g)}
        ${[...ativos, ...g.movs.filter((m) => !ativos.includes(m))].map((m, i) => `
          <div class="mov-pag">
            <span class="mov-pag__forma">${icone(gaveta ? "dinheiro" : ICONE_FORMA[m.forma], "ic--sm")}</span>
            <span class="mov-pag__texto">
              <span class="forte">${ativos.length > 1 && i < ativos.length ? `${divisao > 1 ? "Pessoa" : "Pagamento"} ${i + 1} · ` : ""}${gaveta ? "Dinheiro" : escDia(Fomito.caixa.FORMAS_TODAS[m.forma] || m.forma || "-")}${m.forma === "convenio" && m.cliente ? ` · ${m.cliente}` : ""}</span>
              <span class="pequeno fraco">${m.forma === "dinheiro" && !gaveta ? `Recebido ${moeda(m.recebido ?? m.valor)} · troco ${moeda(m.troco || 0)} · ` : ""}${horaCaixa(m.hora)} · ${m.por}${m.caixaNome ? ` · ${icone("dinheiro", "ic--sm")} ${escDia(m.caixaNome)}` : ""}${i >= ativos.length ? ` · ${textoDesfeita(m).toLowerCase()}` : ""}</span>
            </span>
            <span class="num forte">${i >= ativos.length ? `<s class="fraco">${moeda(m.valor)}</s>` : moeda(m.valor)}</span>
          </div>`).join("")}
        ${acoesMovimentoDia(g)}
      </div>
    </details>`;
}

/* Registro de correções em cartões: quem corrigiu, o que mudou (antes → depois) e o motivo.
   As correções feitas juntas (ex.: refazer a divisão) aparecem num cartão só. */
function blocoCorrecoes(correcoes) {
  if (!correcoes.length) return "";
  const lotes = [];
  correcoes.forEach((c) => {
    const alvo = c.movimento.comanda ? `c${c.movimento.comanda}` : c.emPartes && c.movimento.pedido ? `p${c.movimento.pedido}` : c.movimento.id;
    const chave = `${c.em}|${c.motivo}|${alvo}`;
    let l = lotes.find((x) => x.chave === chave);
    if (!l) { l = { chave, em: c.em, por: c.por, motivo: c.motivo, itens: [] }; lotes.push(l); }
    l.itens.push(c);
  });
  const linhaMudanca = (c) => {
    const novo = c.antes.forma == null && c.antes.valor == null;
    if (novo) return `<div class="corr-mud"><span class="tag tag--verde">Novo</span> ${CURTAS[c.depois.forma] || "-"} <b>${moeda(c.depois.valor)}</b></div>`;
    return `<div class="corr-mud"><span class="corr-mud__forma">${CURTAS[c.depois.forma] || "-"}</span> ${mudancas(c).join(`<span class="fraco"> · </span>`)}</div>`;
  };
  return `
    <div class="card painel-card">
      <div class="painel-card__topo"><h3>Registro de correções</h3><span class="tag tag--amarelo">${lotes.length} ${lotes.length > 1 ? "correções" : "correção"}</span></div>
      <div class="corr-lista">
        ${lotes.map((l) => {
          const m = l.itens[0].movimento;
          const deFormas = l.itens[0].emPartes ? "dividiu em mais de uma forma o pagamento de" : l.itens[0].juntou ? "juntou em uma forma só o pagamento de" : "";
          const redivisao = l.itens.length > 1 || l.itens.some((c) => c.antes.forma == null && c.antes.valor == null);
          const alvo = String(m.ref).replace(" · ", " · ");
          return `
            <div class="corr">
              <span class="avatar-mini">${iniciaisCaixa(l.por)}</span>
              <div class="corr__corpo">
                <div class="entre alinha-topo gap-8"><span><b>${l.por}</b> ${deFormas || (redivisao ? "refez a divisão de" : "corrigiu")} <b>${alvo}</b></span><span class="pequeno fraco num sem-quebra">${horaCaixa(l.em)}</span></div>
                <div class="corr__motivo">“${l.motivo}”</div>
                <div class="corr__mudancas">${l.itens.map(linhaMudanca).join("")}</div>
                <span class="pequeno fraco">Lançado por ${m.por} às ${horaCaixa(m.hora)}</span>
              </div>
            </div>`;
        }).join("")}
      </div>
    </div>`;
}

/* ---------- 1b. PÁGINA DE UM DIA (Fechamentos anteriores → clicar no dia) ----------
   Tudo daquele caixa, só para consulta: a conferência da gaveta e da maquininha,
   as bolsas com a conferência de cada uma, as movimentações, as correções e
   todos os pedidos e mesas do dia (com o detalhe ao tocar). Não muda o caixa de hoje. */
const escDia = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
/* "Pagamento estornado" ou "Venda desfeita". O estorno do cancelamento de pedido pago feito em produção antes da junção
   (Miguel, 02 a 05/12) não tem "estorno: true", mas só venda rápida se desfaz: pagamento de pedido desfeito é estorno.
   Etapa 3: a venda da Frente de caixa (frente) também se desfaz ("Venda desfeita"). */
const foiEstorno = (m) => !!m.desfeita?.estorno || (m.tipo !== "rapida" && !m.frente && m.pedido != null);
const textoDesfeita = (m) => (m.desfeita?.juntada ? "Pagamento juntado em uma forma só" : foiEstorno(m) ? "Pagamento estornado" : "Venda desfeita");
const diaLongo = (ts) => { const t = new Date(ts).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" }); return t[0].toUpperCase() + t.slice(1); };
const duracaoDia = (de, ate) => { const min = Math.max(0, Math.round((ate - de) / 60000)); return min >= 60 ? `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}` : `${min} min`; };
const bateu = (contado, esperado) => Math.abs(contado - esperado) < 0.005;

async function abrirDia(id) {
  const atual = (diaCaixa = { id, dados: null });
  filtroDia = "todos";
  renderFechamentos();
  window.scrollTo({ top: 0 });
  try {
    const [dados, sessoes] = await Promise.all([
      Fomito.api("GET", `/caixa/fechamentos/${id}`),
      Fomito.api("GET", `/financeiro/sessoes?turno=${id}`).catch(() => ({ fechamentos: [] }))]);
    atual.dados = dados;
    atual.sessoes = sessoes.fechamentos || []; // cada caixa fechado neste dia (caixa novo)
  } catch (err) { atual.erro = err.message; }
  if (diaCaixa === atual) renderFechamentos();
}

/* Uma linha de conta: rótulo à esquerda, valor à direita */
const linhaConta = (rotulo, valor, classe = "") => `<div class="entre"><span>${rotulo}</span><span class="num ${classe}">${valor}</span></div>`;

/* Uma conferência da bolsa: o nome e o resultado em cima, deveria × contado embaixo.
   Em duas linhas para caber no cartão (numa linha só o selo "Bateu" saía para fora do cartão). */
const linhaConfDia = (rotulo, esperado, contado) => `
          <div class="dia-conf__linha">
            <div class="entre"><span class="forte">${rotulo}</span>${tagDiferenca(contado, esperado)}</div>
            <span class="pequeno fraco">Esperado <span class="num">${moeda(esperado)}</span> · Contado <b class="num dia-conf__contado">${moeda(contado)}</b></span>
          </div>`;

function cartaoBolsaDia(tipo, nome, b) {
  const t = TIPO_BOLSA[tipo];
  const f = b.fechamento;
  const cartoes = b.credito + b.debito;
  const cartaoF = f?.cartao ? { esperado: f.cartao.esperado.credito + f.cartao.esperado.debito, contado: f.cartao.contado.credito + f.cartao.contado.debito } : null;
  const ok = f && bateu(f.contado, f.esperado) && (!cartaoF || bateu(cartaoF.contado, cartaoF.esperado));
  const status = !f ? `<span class="tag tag--cinza">Não conferida</span>` : ok ? `<span class="tag tag--verde">Conferida</span>` : `<span class="tag tag--amarelo">Conferida com diferença</span>`;
  return `
    <div class="bolsa-card">
      <div class="bolsa-card__topo">
        <span class="avatar-mini">${iniciaisCaixa(nome)}</span>
        <div class="pilha gap-0 flex-1 min-0"><span class="forte">${escDia(nome)}</span><span class="pequeno fraco">${qtdBolsa(tipo, b)} ${t.unidade[qtdBolsa(tipo, b) === 1 ? 0 : 1]}</span></div>
        ${status}
      </div>
      <div class="bolsa-card__duas">
        <div class="bolsa-mini"><span class="bolsa-mini__rotulo">${icone("dinheiro", "ic--sm")} Dinheiro</span><strong class="num">${moeda(b.esperado)}</strong><span class="pequeno fraco">troco ${moeda(b.fundo)}<br>recebido ${moeda(b.dinheiro)}</span></div>
        <div class="bolsa-mini"><span class="bolsa-mini__rotulo">${icone("cartao", "ic--sm")} Maquininha</span><strong class="num">${moeda(cartoes)}</strong><span class="pequeno fraco">crédito ${moeda(b.credito)}<br>débito ${moeda(b.debito)}</span></div>
      </div>
      ${b.recebido ? `<span class="pequeno fraco">Notas dos clientes ${moeda(b.recebido)} · troco devolvido ${moeda(b.troco)}</span>` : ""}
      ${b.pix ? `<span class="pequeno fraco">${icone("pix", "ic--sm")} Pix ${moeda(b.pix)}: creditado diretamente na conta</span>` : ""}
      ${b.descontos || b.acrescimos ? `<span class="pequeno ${b.descontos ? "texto-desconto" : "texto-amais"}">${icone("editar", "ic--sm")} ${[b.descontos ? `Desconto de ${moeda(b.descontos)}` : "", b.acrescimos ? `acréscimo de ${moeda(b.acrescimos)}` : ""].filter(Boolean).join(" · ")}</span>` : ""}
      ${f ? `
        <div class="dia-conf">
          ${linhaConfDia("Dinheiro", f.esperado, f.contado)}
          ${cartaoF ? linhaConfDia("Maquininha", cartaoF.esperado, cartaoF.contado) : ""}
          <span class="pequeno fraco">Conferida por ${escDia(f.por)} às ${horaCaixa(f.em)}${f.ficaParaAmanha ? ` · ${moeda(f.ficaParaAmanha)} mantido como troco` : ""}${f.obs ? ` · “${escDia(f.obs)}”` : ""}</span>
        </div>` : ""}
    </div>`;
}

function bolsasDia(r, tipo) {
  const bolsas = Object.entries(doTipo(r, tipo));
  if (!bolsas.length) return "";
  const t = TIPO_BOLSA[tipo];
  return `
    <div class="card painel-card">
      <div class="painel-card__topo"><h3>${t.titulo}</h3></div>
      <div class="bolsas">${bolsas.map(([nome, b]) => cartaoBolsaDia(tipo, nome, b)).join("")}</div>
    </div>`;
}

/* Botões dentro do cartão de movimentação do dia: ver o pedido ou a comanda */
function acoesMovimentoDia(g) {
  const m = g.movs[0];
  if (g.tipo === "comanda" && g.comanda && diaCaixa?.dados?.comandas.some((c) => c.numero === g.comanda)) return `<div class="mov__acoes"><button class="btn btn--contorno btn--sm" data-dia-comanda="${g.comanda}">${icone("conta", "ic--sm")} Ver a comanda</button></div>`;
  if (m.pedido && diaCaixa?.dados?.pedidos.some((p) => p.num === m.pedido)) return `<div class="mov__acoes"><button class="btn btn--contorno btn--sm" data-dia-pedido="${m.pedido}">${icone("pedidos", "ic--sm")} Ver o pedido</button></div>`;
  return "";
}

/* Pedidos e mesas do dia numa lista só, do mais recente para o mais antigo */
function vendasDoDia({ pedidos, comandas, caixa }) {
  const formaDaComanda = (c) => {
    const formas = [...new Set((c.pagamentos || []).map((p) => p.forma))];
    return formas.length ? formas.map((f) => CURTAS[f] || f).join(" + ") : "-";
  };
  const linhas = [
    ...pedidos.map((p) => {
      const entrega = p.modo === "entrega";
      const forma = p.pagoCom || p.pag;
      return {
        chave: `p${p.num}`, attr: `data-dia-pedido="${p.num}"`, num: `#${p.num}`, hora: p.criadoEm,
        tipo: entrega ? "entrega" : "balcao", tipoNome: entrega ? "Entrega" : p.origem === "frente" ? "Frente de caixa" : "Retirada",
        quem: p.cliente || "-", sub: entrega && p.motoboy ? `com ${p.motoboy}` : p.origem === "frente" && p.vendidoPor ? `vendido por ${p.vendidoPor}` : p.retiradoPor ? `entregue por ${p.retiradoPor}` : "",
        itens: (p.itens || []).map((i) => `${i[1]}× ${i[5] || Fomito.produto(i[0])?.nome || "Item"}`),
        /* Etapa 3: venda ou retirada em várias formas ("misto"): "Dinheiro + Pix" */
        forma: p.pagamentos?.length > 1 ? [...new Set(p.pagamentos.map((x) => CURTAS[x.forma] || x.forma))].join(" + ") : forma ? (CURTAS[forma] || Fomito.formaPag(forma)?.nome || forma) : "-",
        cancelado: p.status === "cancelado", status: tagStatus(p.status, p.modo), total: p.status === "cancelado" ? 0 : p.ajusteValor?.cobrado ?? (Number(p.total) || 0), totalOriginal: Number(p.total) || 0, ajuste: p.ajusteValor || null,
      };
    }),
    ...comandas.map((c) => {
      const liberada = !!c.cancelada;
      const tirados = (c.cancelamentos || []).reduce((s, x) => s + x.item.qtd, 0);
      return {
        chave: `c${c.numero || c.mesa}`, attr: c.numero ? `data-dia-comanda="${c.numero}"` : `data-dia-comanda-mesa="${c.mesa}|${c.abertaEm}"`, num: c.numero ? `#${c.numero}` : "-", hora: c.fechadaEm || c.abertaEm,
        tipo: "comanda", tipoNome: Fomito.comandas.mesaTexto(c.mesa),
        quem: c.nome || "Sem nome", sub: c.por ? `conta fechada por ${c.por}` : "",
        itens: (liberada ? (c.cancelamentos || []).map((x) => x.item) : (c.rodadas || []).flatMap((r) => r.itens)).map((i) => `${i.qtd}× ${i.nome || Fomito.produto(i.id)?.nome || "Item"}`),
        tirados, forma: liberada ? "-" : `${formaDaComanda(c)}${(c.divisao || 1) > 1 ? ` · ${c.divisao} pessoas` : ""}`,
        cancelado: liberada, status: liberada ? `<span class="tag tag--cinza">Liberada sem conta</span>` : `<span class="tag tag--verde">Paga</span>`, total: liberada ? 0 : c.ajusteValor?.cobrado ?? (Number(c.total) || 0), ajuste: c.ajusteValor || null, totalOriginal: liberada ? (c.cancelamentos || []).reduce((s, x) => s + (x.item.preco || 0) * x.item.qtd, 0) : Number(c.total) || 0,
      };
    }),
  ];
  return linhas.sort((a, b) => b.hora - a.hora);
}

function paginaDia() {
  const voltar = `<button class="btn btn--contorno btn--sm" data-voltar-caixa>${icone("voltar", "ic--sm")} Voltar aos fechamentos</button>`;
  if (!diaCaixa.dados) return `
    <div class="card painel-card dia-carregando">${voltar}${diaCaixa.erro ? `<p class="suave">${escDia(diaCaixa.erro)}</p>` : Fomito.carregando("Carregando o fechamento…")}</div>`;
  const { caixa: f0, pedidos, comandas } = diaCaixa.dados;
  const r = Fomito.contasCaixa.resumo(f0);
  const descontoDia = descontosDoDia(f0); // R3: com as correções de valor, igual ao bloco Descontos e acréscimos
  /* Caixas do restaurante (01/12): cada caixa fechou sozinho; o resultado do dia junta todos.
     Dia de antes da troca: a gaveta (papel gaveta) com as bolsas, como era. */
  const sessoesDia = diaCaixa.sessoes || [];
  const novos = !!f0.caixasNovos;
  const sg = novos ? null : sessoesDia.find((s) => s.papel === "gaveta") || null;
  const f = sg ? { ...f0, esperado: sg.esperado / 100, contado: sg.contado / 100 } : f0;
  const todasBolsas = [...Object.values(r.bolsas), ...Object.values(r.bolsasGarcons)];
  const dinheiroBolsas = todasBolsas.reduce((s, b) => s + b.dinheiro, 0);
  const cartoesBolsas = todasBolsas.reduce((s, b) => s + b.credito + b.debito, 0);
  const pix = f.pix ?? r.pixTotal;
  const esperado = novos ? sessoesDia.reduce((t, s) => t + (s.esperado || 0), 0) / 100 : f.esperado ?? r.esperado;
  if (novos) f.contado = sessoesDia.reduce((t, s) => t + (s.contado || 0), 0) / 100;
  const cartao = novos ? null : f.cartao || null;
  const maqEsperado = cartao ? cartao.esperado.credito + cartao.esperado.debito : r.cartoesEsperado.credito + r.cartoesEsperado.debito;
  const maqContado = cartao ? cartao.contado.credito + cartao.contado.debito : null;
  /* Cartão dos caixas novos: o que entrou × o extrato que cada caixa conferiu */
  const cartaoNovo = sessoesDia.reduce((t, s) => t + (s.credito || 0) + (s.debito || 0), 0) / 100; // líquido: já sem as devoluções
  const devCartaoDia = sessoesDia.reduce((t, s) => t + (s.devolucoes?.credito || 0) + (s.devolucoes?.debito || 0), 0) / 100;
  const extratoNovo = sessoesDia.filter((s) => s.cartao).reduce((t, s) => t + s.cartao.contado.credito + s.cartao.contado.debito, 0);
  const okDinheiro = novos ? sessoesDia.every((s) => !s.diferenca) : bateu(f.contado, esperado);
  const okMaq = novos ? sessoesDia.every((s) => !s.cartao || bateu(s.cartao.contado.credito + s.cartao.contado.debito, s.cartao.esperado.credito + s.cartao.esperado.debito)) : !cartao || bateu(maqContado, maqEsperado);
  /* Ajuste da diferença (fechamentos.js): a falta continua registrada, mas a gaveta bateu com o ajuste */
  const ajusteGaveta = !!(sg?.diferenca && sg.ajustado);
  const gavetaOk = novos ? sessoesDia.every((s) => !(s.restante ?? s.diferenca)) : okDinheiro || (ajusteGaveta && !(sg.diferenca + sg.ajustado));
  const tagsResultado = novos
    ? sessoesDia.map((s) => tagDifFech(s.diferenca, s.ajustado, `${escDia(nomeSessao(s))}: `)).join("")
    : `${ajusteGaveta ? tagDifFech(sg.diferenca, sg.ajustado, "Gaveta: ") : tagDiferenca(f.contado, esperado).replace(">", ">Gaveta: ")}${cartao ? tagDiferenca(maqContado, maqEsperado).replace(">", ">Maquininha: ") : ""}`;
  const ticket = r.qtdVendas ? r.vendas / r.qtdVendas : 0;
  const somaTipo = (tipos) => f.movimentos.filter((m) => tipos.includes(m.tipo) && !m.desfeita?.juntada).reduce((s, m) => s + m.valor, 0);
  const contaTipo = (tipos) => new Set(f.movimentos.filter((m) => tipos.includes(m.tipo)).map((m) => m.comanda || m.pedido || m.id)).size;
  const vendas = vendasDoDia(diaCaixa.dados);
  const cancelados = vendas.filter((v) => v.cancelado);
  const filtros = { todos: () => true, entrega: (v) => v.tipo === "entrega" && !v.cancelado, balcao: (v) => v.tipo === "balcao" && !v.cancelado, comanda: (v) => v.tipo === "comanda" && !v.cancelado, cancelados: (v) => v.cancelado };
  if (!filtros[filtroDia]) filtroDia = "todos";
  const lista = vendas.filter(filtros[filtroDia]);
  const nomesFiltro = [["todos", "Todos"], ["entrega", "Entregas"], ["balcao", "Retirada"], ["comanda", "Mesa"], ["cancelados", "Cancelados"]].filter(([id]) => id === "todos" || vendas.some(filtros[id]));
  const grupos = gruposMovimentos(f.movimentos, f);
  const correcoes = Fomito.caixa.correcoes(f);

  return `
    <div class="card dia-topo">
      <div class="dia-topo__linha">${voltar}<span class="tag tag--cinza">${icone("cadeado", "ic--sm")} ${novos ? "Dia fechado" : "Caixa fechado"}</span></div>
      <div class="dia-topo__titulo">
        <div class="pilha gap-4 min-0">
          <span class="dia-topo__sobre">${novos ? "Dia da loja · cada caixa fechado separadamente" : "Fechamento do caixa"}</span>
          <h2 class="dia-topo__dia">${diaLongo(f.abertoEm)}${f.dias?.length > 1 ? ` <span class="dia-topo__juntos">a ${diaLongo(f.fechadoEm).toLowerCase()}</span>` : ""}</h2>
          ${f.dias?.length > 1 ? `<span class="linha gap-6">${tagDiasJuntos(f)}<span class="pequeno suave">O caixa de um dia não foi fechado e foi unido ao do dia seguinte: os dias ${diasDoCaixa(f)} foram fechados em uma única conferência.</span></span>` : ""}
          <span class="pequeno suave">Aberto às ${horaCaixa(f.abertoEm)} por ${escDia(f.por || "-")} · fechado às ${horaCaixa(f.fechadoEm)} por ${escDia(f.fechadoPor || "-")}${f.fechadoEm - f.abertoEm >= 60000 ? ` · ${duracaoDia(f.abertoEm, f.fechadoEm)} de caixa` : ""}</span>
        </div>
        <div class="dia-topo__resultado ${gavetaOk && okMaq ? "dia-topo__resultado--ok" : "dia-topo__resultado--dif"}">
          <span class="pequeno">Resultado do fechamento</span>
          <strong>${okDinheiro && okMaq ? "Sem diferenças" : gavetaOk && okMaq ? "Conferido com ajuste" : "Fechado com diferença"}</strong>
          <span class="linha gap-6 quebra">${tagsResultado}</span>
        </div>
      </div>
      ${f.obs ? `<div class="dia-obs">${icone("info", "ic--sm")}<span><b>Observação do fechamento:</b> “${escDia(f.obs)}”</span></div>` : ""}
      ${sg?.revisoes?.length ? `<div class="dia-obs">${icone("editar", "ic--sm")}<span><b>Diferença revisada depois do fechamento</b> (${sg.revisoes.length} ${sg.revisoes.length > 1 ? "vezes" : "vez"}): no fechamento foram contados ${moedaFech(sg.contadoOriginal)}. Veja as versões em Caixas do dia.</span></div>` : ""}
    </div>

    ${cartaoSessoesDia(novos ? sessoesDia : sg)}

    ${novos ? `
    <div class="kpis kpis--caixa">
      <div class="card kpi"><div class="kpi__rotulo">Total de vendas${icone("moeda", "ic--sm")}</div><div class="kpi__valor num">${moeda(r.vendas)}</div><span class="variacao">todas as formas · ${r.qtdVendas} pagamentos · ticket ${moeda(ticket)}</span>${descontoDia ? `<span class="variacao kpi__desconto">já com ${moeda(descontoDia)} de desconto</span>` : ""}${r.rapidas.qtd ? `<span class="variacao kpi__rapidas">+ vendas rápidas ${moeda(r.rapidas.total)} à parte</span>` : ""}</div>
      <div class="card kpi kpi--destaque"><div class="kpi__rotulo">Dinheiro nos caixas${icone("dinheiro", "ic--sm")}</div><div class="kpi__valor num">${moeda(f.contado)}</div><span class="variacao">contado em ${sessoesDia.length} ${sessoesDia.length === 1 ? "caixa" : "caixas"} · esperado ${moeda(esperado)}</span></div>
      <div class="card kpi kpi--destaque"><div class="kpi__rotulo">Cartão${icone("cartao", "ic--sm")}</div><div class="kpi__valor num">${moeda(cartaoNovo)}</div><span class="variacao">${cartaoNovo || devCartaoDia ? `extrato conferido ${moeda(extratoNovo)}` : "nenhum cartão"}</span>${devCartaoDia ? `<span class="variacao">já descontadas ${moeda(devCartaoDia)} de devoluções</span>` : ""}</div>
      <div class="card kpi"><div class="kpi__rotulo">Pix${icone("pix", "ic--sm")}</div><div class="kpi__valor num">${moeda(pix)}</div><span class="variacao">creditado na conta · apenas registro</span></div>
    </div>` : `
    <div class="kpis kpis--caixa">
      <div class="card kpi"><div class="kpi__rotulo">Total de vendas${icone("moeda", "ic--sm")}</div><div class="kpi__valor num">${moeda(r.vendas)}</div><span class="variacao">todas as formas · ${r.qtdVendas} pagamentos · ticket ${moeda(ticket)}</span>${descontoDia ? `<span class="variacao kpi__desconto">já com ${moeda(descontoDia)} de desconto</span>` : ""}${r.rapidas.qtd ? `<span class="variacao kpi__rapidas">+ vendas rápidas ${moeda(r.rapidas.total)} à parte</span>` : ""}</div>
      <div class="card kpi kpi--destaque"><div class="kpi__rotulo">Dinheiro na gaveta${icone("dinheiro", "ic--sm")}</div><div class="kpi__valor num">${moeda(f.contado)}</div><span class="variacao">contado · esperado ${moeda(esperado)}</span></div>
      <div class="card kpi kpi--destaque"><div class="kpi__rotulo">Maquininha do caixa${icone("cartao", "ic--sm")}</div><div class="kpi__valor num">${cartao ? moeda(maqContado) : "—"}</div><span class="variacao">${cartao ? `extrato · esperado ${moeda(maqEsperado)}` : `não conferida · esperado ${moeda(maqEsperado)}`}</span></div>
      <div class="card kpi"><div class="kpi__rotulo">Nas bolsas${icone("entrega", "ic--sm")}</div><div class="kpi__valor num">${moeda(dinheiroBolsas + cartoesBolsas)}</div><span class="variacao">dinheiro ${moeda(dinheiroBolsas)} · maquininhas ${moeda(cartoesBolsas)}</span></div>
      <div class="card kpi"><div class="kpi__rotulo">Pix${icone("pix", "ic--sm")}</div><div class="kpi__valor num">${moeda(pix)}</div><span class="variacao">creditado na conta · apenas registro</span></div>
    </div>`}

    <div class="grade-caixa">
      ${novos ? "" : `      <div class="card painel-card">
        <h3>Conferência do caixa</h3>
        <div class="conferir-bloco">
          <span class="conferir-bloco__titulo">${icone("dinheiro", "ic--sm")} Dinheiro na gaveta</span>
          <div class="conferencia">
            ${linhaConta("Dinheiro inicial", moeda(f.fundo || 0))}
            ${linhaConta("+ Dinheiro recebido dos clientes", moeda(r.gaveta.recebido))}
            ${linhaConta("− Troco devolvido", moeda(r.gaveta.troco), "valor-saida")}
            ${r.convenioDinheiro ? linhaConta("+ Convênios recebidos em dinheiro", moeda(r.convenioDinheiro)) : ""}
            ${linhaRapidasDinheiro(r)}
            ${linhaConta("+ Entradas na gaveta", moeda(r.suprimentos))}
            ${linhaConta("− Saídas da gaveta", moeda(r.sangrias), "valor-saida")}
            <div class="entre conferencia__total"><span>Saldo esperado em dinheiro</span><span class="num">${moeda(esperado)}</span></div>
            ${linhaConta("Contado na gaveta", `<b>${moeda(f.contado)}</b>`)}
            <div class="entre"><span>Resultado</span>${tagDiferenca(f.contado, esperado)}</div>
          </div>
        </div>
        <div class="conferir-bloco">
          <span class="conferir-bloco__titulo">${icone("cartao", "ic--sm")} Maquininha do caixa</span>
          <div class="conferencia">
            ${cartao ? `
              <div class="dia-maq"><span></span><span class="fraco">Esperado</span><span class="fraco">Extrato</span></div>
              <div class="dia-maq"><span>Crédito</span><span class="num">${moeda(cartao.esperado.credito)}</span><span class="num forte">${moeda(cartao.contado.credito)}</span></div>
              <div class="dia-maq"><span>Débito</span><span class="num">${moeda(cartao.esperado.debito)}</span><span class="num forte">${moeda(cartao.contado.debito)}</span></div>
              ${notaRapidasCartao(r)}
              <div class="entre conferencia__total"><span>Resultado</span>${tagDiferenca(maqContado, maqEsperado)}</div>`
            : `${linhaConta("Crédito", moeda(r.cartoesEsperado.credito))}${linhaConta("Débito", moeda(r.cartoesEsperado.debito))}<span class="pequeno fraco">Este caixa foi fechado antes da conferência da maquininha.</span>`}
          </div>
        </div>
      </div>`}
      <div class="card painel-card">
        <h3>Por forma de pagamento</h3>
        ${Object.entries(r.porForma).filter(([, v]) => v).map(([forma, valor]) => `
          <div class="barra-cat">
            <div class="entre pequeno"><span>${Fomito.caixa.FORMAS_TODAS[forma] || forma}</span><span class="num">${moeda(valor)} <span class="fraco">${r.vendas ? Math.round((valor / r.vendas) * 100) : 0}%</span></span></div>
            <div class="barra-cat__trilho"><span style="width:${r.vendas ? (valor / r.vendas) * 100 : 0}%"></span></div>
          </div>`).join("") || `<span class="pequeno suave">Nenhuma venda neste caixa.</span>`}
        <div class="conferir-bloco">
          <span class="conferir-bloco__titulo">${icone("sacola", "ic--sm")} Origem das vendas</span>
          <div class="conferencia">
            ${linhaConta(`Mesa <span class="fraco">(${contaTipo(["comanda"])})</span>`, moeda(somaTipo(["comanda"])))}
            ${linhaConta(`Retirada <span class="fraco">(${contaTipo(["balcao"])})</span>`, moeda(somaTipo(["balcao"])))}
            ${linhaConta(`Entregas <span class="fraco">(${contaTipo(["entrega"])})</span>`, moeda(somaTipo(["entrega"])))}
            ${r.rapidas.qtd ? linhaConta(`Vendas rápidas <span class="fraco">(${r.rapidas.qtd}, à parte dos lanches)</span>`, moeda(r.rapidas.total)) : ""}
            ${r.recebidoConvenio ? linhaConta("Convênios recebidos (não é venda nova)", moeda(r.recebidoConvenio)) : ""}
            ${cancelados.length ? linhaConta(`Cancelados <span class="fraco">(${cancelados.length}, não contabilizados)</span>`, moeda(cancelados.reduce((s, v) => s + v.totalOriginal, 0)), "fraco") : ""}
          </div>
        </div>
      </div>
    </div>

    ${novos ? "" : bolsasDia(r, "motoboy")}
    ${novos ? "" : bolsasDia(r, "garcom")}
    ${blocoVendasRapidas(f, r)}
    ${blocoAjustes(f)}

    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha gap-2"><h3>Pedidos e mesas do dia</h3><span class="pequeno suave">${lista.length} de ${vendas.length}</span></div></div>
      <div class="filtros-forma" role="group" aria-label="Filtrar pedidos e mesas do dia">${nomesFiltro.map(([id, nome]) => `<button class="chip-forma ${filtroDia === id ? "ativo" : ""}" data-filtro-dia="${id}" aria-pressed="${filtroDia === id}">${nome}<span class="chip-forma__n">${vendas.filter(filtros[id]).length}</span></button>`).join("")}</div>
      <div class="tabela-rolagem">
        <table class="tabela tabela--dia">
          <thead><tr><th>Nº</th><th>Hora</th><th>Tipo</th><th>Cliente</th><th>Itens</th><th>Pagamento</th><th>Situação</th><th class="dir">Total</th></tr></thead>
          <tbody>
            ${lista.map((v) => `
              <tr class="linha-clicavel ${v.cancelado ? "linha-cancelada" : ""}" ${v.attr} title="Ver o detalhe">
                <td class="num forte">${v.num}</td>
                <td class="num suave">${horaCaixa(v.hora)}</td>
                <td><span class="tipo-dia tipo-dia--${v.tipo}">${icone(v.tipo === "entrega" ? "entrega" : v.tipo === "comanda" ? "mesa" : v.tipoNome === "Frente de caixa" ? "registradora" : "loja", "ic--sm")} ${escDia(v.tipoNome)}</span></td>
                <td><span class="forte">${escDia(v.quem)}</span>${v.sub ? `<br><span class="pequeno fraco">${escDia(v.sub)}</span>` : ""}</td>
                <td class="pequeno dia-itens">${escDia(v.itens.slice(0, 3).join(", "))}${v.itens.length > 3 ? ` <span class="fraco">+${v.itens.length - 3}</span>` : ""}${v.tirados ? `<br><span class="tag tag--amarelo">${v.tirados} ${v.tirados > 1 ? "itens removidos" : "item removido"}</span>` : ""}</td>
                <td class="pequeno">${escDia(v.forma)}</td>
                <td>${v.status}</td>
                <td class="dir num forte">${v.cancelado ? `<s class="fraco">${moeda(v.totalOriginal)}</s>` : moeda(v.total)}${!v.cancelado && v.ajuste ? `<br><span class="pequeno ${v.ajuste.diferenca < 0 ? "texto-desconto" : "texto-amais"}">${v.ajuste.diferenca < 0 ? "desconto" : "acréscimo"} ${moeda(Math.abs(v.ajuste.diferenca))}</span>` : ""}</td>
              </tr>`).join("") || `<tr><td colspan="8" class="suave centro" style="padding:24px">Nenhum registro neste filtro.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha gap-2"><h3>Movimentações do caixa</h3><span class="pequeno suave">${grupos.length}</span></div></div>
      <div class="movs">${grupos.map((g) => cartaoMovimento(g)).join("") || `<div class="suave pequeno centro" style="padding:24px">Nenhuma movimentação.</div>`}</div>
    </div>
    ${blocoCorrecoes(correcoes)}
    <div class="dia-rodape">${voltar}</div>`;
}

/* ---------- 1c. VENDAS RÁPIDAS (bala, chiclete, refri: fora dos lanches) ----------
   Entram na gaveta (dinheiro) ou na maquininha do caixa (cartão); Pix é só registro.
   Ficam à parte do "Total de vendas" e aparecem com a descrição em todo lugar. */
const rapidasDoCaixa = (cx, comDesfeitas = false) => (cx?.movimentos || []).filter((m) => m.tipo === "rapida" && (comDesfeitas || !m.desfeita)).sort((a, b) => a.hora - b.hora);
const resumoFormasRapidas = (r) => Object.entries(r.rapidas.porForma).filter(([, v]) => v).map(([f, v]) => `${CURTAS[f]} ${moeda(v)}`).join(" · ");

/* Na conta da gaveta: "+ Vendas rápidas em dinheiro" (o que ficou, já sem o troco) */
function linhaRapidasDinheiro(r) {
  const q = r.rapidas;
  if (!q.porForma.dinheiro) return "";
  return `<div class="entre"><span>+ Vendas rápidas em dinheiro${q.troco ? ` <span class="fraco pequeno">(recebido ${moeda(q.recebido)}, troco ${moeda(q.troco)})</span>` : ""}</span><span class="num">${moeda(q.porForma.dinheiro)}</span></div>`;
}
/* Na maquininha: quanto do crédito e do débito veio das vendas rápidas */
function notaRapidasCartao(r) {
  const p = r.rapidas.porForma;
  if (!p.credito && !p.debito) return "";
  return `<span class="pequeno fraco">${icone("doces", "ic--sm")} Já inclui vendas rápidas: ${[p.credito ? `crédito ${moeda(p.credito)}` : "", p.debito ? `débito ${moeda(p.debito)}` : ""].filter(Boolean).join(" · ")}</span>`;
}

/* Cartão com a lista das vendas rápidas de um fechamento anterior (página do dia: só consulta) */
function blocoVendasRapidas(cx, r) {
  const lista = rapidasDoCaixa(cx, true).reverse();
  if (!lista.length) return "";
  const q = r.rapidas;
  return `
    <div class="card painel-card rapidas">
      <div class="painel-card__topo">
        <div class="pilha gap-2"><h3>Vendas rápidas</h3><span class="pequeno fraco">Entram no caixa, mas ficam separadas do total de vendas.</span></div>
      </div>
        <div class="rapidas__resumo">
          <div class="rapidas__total"><span class="pequeno suave">Total</span><strong class="num">${moeda(q.total)}</strong><span class="pequeno fraco">${q.qtd} ${q.qtd === 1 ? "venda" : "vendas"}${q.desfeitas ? ` · ${q.desfeitas} desfeita${q.desfeitas > 1 ? "s" : ""}` : ""}</span></div>
          ${[...new Set(["dinheiro", "pix", "credito", "debito", ...Object.keys(q.porForma)])].map((f) => `<div class="rapidas__forma ${q.porForma[f] ? "" : "rapidas__forma--zero"}"><span class="pequeno suave">${icone(ICONE_FORMA[f], "ic--sm")} ${CURTAS[f]}</span><strong class="num">${moeda(q.porForma[f])}</strong><span class="pequeno fraco">${f === "dinheiro" ? "na gaveta" : f === "pix" ? "apenas registro" : "na maquininha"}</span></div>`).join("")}
        </div>
        <div class="tabela-rolagem">
          <table class="tabela tabela--rapidas">
            <thead><tr><th>Hora</th><th>Descrição</th><th>Pagamento</th><th>Lançado por</th><th class="dir">Valor</th></tr></thead>
            <tbody>
              ${lista.map((m) => `
                <tr class="${m.desfeita ? "linha-cancelada" : ""}">
                  <td class="num suave">${horaCaixa(m.hora)}</td>
                  <td><span class="forte">${escDia(m.descricao)}</span>${m.correcoes?.length ? ` <span class="tag tag--amarelo">Corrigida</span>` : ""}${m.desfeita ? ` <span class="tag tag--cinza">Desfeita</span><br><span class="pequeno fraco">“${escDia(m.desfeita.motivo)}” · ${escDia(m.desfeita.por)}</span>` : ""}</td>
                  <td class="pequeno"><span class="linha gap-6">${icone(ICONE_FORMA[m.forma], "ic--sm")} ${CURTAS[m.forma]}</span>${m.forma === "dinheiro" && m.recebido ? `<span class="fraco">recebido ${moeda(m.recebido)} · troco ${moeda(m.troco || 0)}</span>` : ""}</td>
                  <td class="suave">${escDia(m.por)}</td>
                  <td class="dir num forte">${m.desfeita ? `<s class="fraco">${moeda(m.valor)}</s>` : moeda(m.valor)}</td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>
    </div>`;
}

/* Desfazer uma venda rápida lançada errado: fica riscada no caixa, com o motivo (não apaga) */
async function janelaDesfazerRapida(id) {
  const m = (await carregarPagamentosDia()).find((x) => x.id === id); // a lista do dia, pedida ao servidor se estiver desatualizada
  if (!m) return;
  janelaCaixa("Desfazer venda rápida", `
    <div class="conferencia"><div class="entre"><span class="forte">${escDia(m.descricao)}</span><span class="num forte">${moeda(m.valor)}</span></div><div class="pequeno suave">${CURTAS[m.forma]} · lançada por ${escDia(m.por)} às ${horaCaixa(m.hora)}</div></div>
    <div class="campo"><label for="motivoRapida">Motivo <span class="obrigatorio">*</span></label><input id="motivoRapida" class="input" placeholder="Ex.: registrada em duplicidade"></div>
    <div class="aviso">${icone("cadeado", "ic--sm")}<span>A venda deixa de contar no caixa, mas continua visível, riscada, com o seu nome e o motivo.</span></div>
    <p class="form-erro" id="erroCaixa" hidden></p>
    <button class="btn btn--perigo btn--bloco" data-ok>${icone("fechar", "ic--sm")} Desfazer venda</button>`,
  async (c) => {
    const erro = (t) => { $("#erroCaixa", c).textContent = t; $("#erroCaixa", c).hidden = false; return false; };
    const motivo = $("#motivoRapida", c).value.trim();
    if (!motivo) return erro("Informe o motivo.");
    try { await Fomito.caixa.desfazerRapida(id, motivo); } catch (err) { return erro(err.message); }
    toast("Venda rápida desfeita", "fechar");
  });
}

/* Desfazer uma venda da Frente de caixa (Etapa 3): o estoque volta e o pedido fica cancelado.
   • Dia da venda aberto: todas as formas saem do caixa (ficam riscadas, com o motivo).
   • Dia da venda já fechado (decisão do dono, 06/12, "igual ao pedido pago"): a devolução entra HOJE como saída
     "Estorno da venda #N", uma por forma, cada uma no caixa escolhido em "Devolver de" (com o saldo na forma);
     o fechamento do dia da venda não muda. Quem abre a janela é o servidor (GET /frente/:num/desfazer). */
const GRUPO_DEV_FRENTE = { dinheiro: "dinheiro", cartao: "cartão", pix: "Pix" };
async function janelaDesfazerFrente(num) {
  let op;
  try { op = await Fomito.api("GET", `/frente/${num}/desfazer`); } catch (err) { return toast(err.message, "info"); }
  if (op.semCaixa) return toast(op.mensagem, "info");
  const semOpcao = (op.devolver || []).find((d) => !d.caixas.length);
  if (semOpcao) {
    const g = GRUPO_DEV_FRENTE[semOpcao.grupo] || "essa forma";
    return toast(pode("caixa.todos")
      ? `Nenhum caixa aberto guarda ${g} para devolver a venda #${num}. Abra o caixa ou faça um repasse antes de desfazer.`
      : `Nenhum caixa que você pode usar guarda ${g} para devolver a venda #${num}. Peça ao administrador para desfazer a venda.`, "info");
  }
  const campoDevolver = (d) => `
    <div class="campo"><label for="devolverFrente-${d.forma}">Devolver de · ${CURTAS[d.forma] || escDia(d.forma)} ${moeda(d.valor)} <span class="obrigatorio">*</span></label>
      <select id="devolverFrente-${d.forma}" class="input" data-devolver-forma="${escDia(d.forma)}">${d.caixas.map((k) => `<option value="${k.id}" ${k.id === d.padrao ? "selected" : ""}>${escDia(k.nome)} · ${moeda(k.saldo / 100)} em ${GRUPO_DEV_FRENTE[d.grupo]}</option>`).join("")}</select>
      <span class="pequeno fraco">${d.trocado ? `${d.grupo === "dinheiro" ? "A sua gaveta" : `O caixa ${escDia(d.trocado.de)}`} não tem ${moeda(d.valor)} em ${GRUPO_DEV_FRENTE[d.grupo]}; foi sugerido o caixa ${escDia(d.trocado.para)}. ` : ""}Sem saldo suficiente, escolha outro caixa ou faça um repasse antes.</span></div>`;
  janelaCaixa(`Desfazer venda #${num}`, `
    <div class="conferencia"><div class="entre"><span class="forte">${escDia(op.cliente)}</span><span class="num forte">${moeda(op.valor)}</span></div><div class="pequeno suave">${op.formas.map((x) => `${CURTAS[x.forma] || escDia(x.forma)} ${moeda(x.valor)}`).join(" · ")}</div></div>
    <div class="campo"><label for="motivoFrente">Motivo <span class="obrigatorio">*</span></label><input id="motivoFrente" class="input" placeholder="Ex.: registrada em duplicidade"></div>
    ${op.hoje
      ? `<div class="aviso">${icone("cadeado", "ic--sm")}<span>Todas as formas de pagamento desta venda deixam de contar no caixa, mas continuam visíveis, riscadas, com o seu nome e o motivo. Devolva o valor ao cliente, se for o caso.</span></div>`
      : `<div class="aviso aviso--perigo">${icone("dinheiro", "ic--sm")}<span>Esta venda é de um <b>dia já fechado</b>. Ao desfazer, a devolução entra hoje como saída “Estorno da venda #${num}”, uma por forma, no caixa escolhido abaixo; o fechamento do dia da venda não muda. O estoque volta. A devolução do valor ao cliente deve ser feita pela loja.</span></div>
         ${op.devolver.map(campoDevolver).join("")}`}
    <p class="form-erro" id="erroCaixa" hidden></p>
    <button class="btn btn--perigo btn--bloco" data-ok>${icone("fechar", "ic--sm")} ${op.hoje ? "Desfazer venda" : "Desfazer e devolver hoje"}</button>`,
  async (c) => {
    const erro = (t) => { $("#erroCaixa", c).textContent = t; $("#erroCaixa", c).hidden = false; return false; };
    const motivo = $("#motivoFrente", c).value.trim();
    if (!motivo) return erro("Informe o motivo.");
    const caixas = Object.fromEntries([...c.querySelectorAll("[data-devolver-forma]")].map((s) => [s.dataset.devolverForma, Number(s.value)]));
    try { await Fomito.caixa.desfazerFrente(num, motivo, op.hoje ? null : caixas, !!op.hoje); } catch (err) { return erro(err.message); }
    toast(op.hoje ? `Venda #${num} desfeita` : `Venda #${num} desfeita: devolução registrada no caixa de hoje`, "fechar");
  });
}

/* ---------- Página Caixas: os caixas do restaurante em lista (Etapa 1, 05/12/2026) ----------
   Quem monta os caixas é o restaurante (Configurações › Caixas): um caixa só, um por atendente, por
   motoboy, por maquininha, o cofre... Aqui cada caixa é uma linha, com o que tem, e ABRE e FECHA sozinho.
   O dia da loja abre com o primeiro caixa aberto e fecha quando o último caixa fecha.
   Os números vêm do caixa novo (Fomito.estado.caixa.novo), em centavos. "Saldo" das gavetas e bolsas é só
   o DINHEIRO (o que deve estar no caixa); o cartão e o Pix aparecem numa linha menor e se conferem à parte
   no fechamento. Troco e repasse sempre DE um caixa PARA outro. */
const reaisC = (c) => moeda((Number(c) || 0) / 100);
const novoCaixa = () => {
  const n = Fomito.caixa.estado().novo || {};
  return { caixas: n.caixas || [], hoje: n.hoje || {} };
};
const dinheiroDe = (k) => k?.saldos?.dinheiro ?? k?.saldo ?? 0;
/* Etapa 4: sem "Ver saldos dos caixas", a pessoa abre e fecha às cegas (o servidor nem manda o saldo, o esperado e os
   totais do caixa aberto). Até a 3ª contagem que não bate, ela pode contar de novo ou confirmar com o motivo; depois,
   só com o motivo (respostas recontar_ou_motivo e motivo do servidor). */
const cego = () => !pode("caixa.saldos");
/* Caixa que pode dar ou receber dinheiro agora: aberto ou que fica sempre aberto (cofre, banco) */
const caixaDisponivel = (k) => !k.controlaSessao || k.aberto;
const nomesQuemUsa = (k) => ((k.usuarios || []).length ? (k.usuarios || []).map(escDia).join(", ") : "todos");

/* Os três grupos da lista, pelo tipo e pela sessão (o comerciante dá o nome que quiser aos caixas):
   gavetas e bolsas (dinheiro que abre e fecha, e as bolsas dos entregadores), cofre (dinheiro que fica sempre aberto)
   e o resto (banco, maquininhas, apps). Nos dois primeiros, o saldo mostrado é o dinheiro. */
const GRUPOS_CAIXAS = [
  ["gavetas", "Dinheiro · gavetas e bolsas", (k) => (k.tipo === "dinheiro_fisico" && k.controlaSessao) || k.tipo === "entregador"],
  ["cofre", "Cofre", (k) => k.tipo === "dinheiro_fisico" && !k.controlaSessao],
  ["contas", "Contas e maquininhas", (k) => k.tipo !== "dinheiro_fisico" && k.tipo !== "entregador"],
];
const grupoDoCaixa = (k) => GRUPOS_CAIXAS.find(([, , doGrupo]) => doGrupo(k))[0];
const ehCaixaDeDinheiro = (k) => grupoDoCaixa(k) !== "contas";
/* O valor grande da coluna Saldo: o dinheiro nas gavetas, bolsas e cofre; o saldo inteiro nas contas (o total do rodapé soma o saldo inteiro de todos) */
const saldoMostrado = (k) => (ehCaixaDeDinheiro(k) ? dinheiroDe(k) : Number(k.saldo) || 0);
/* "07:30" se abriu hoje; "04/12 às 22:10" se abriu em outro dia (dia de ontem ainda aberto ou juntado) */
const desdeCaixa = (ms) => (new Date(ms).toDateString() === new Date().toDateString() ? horaCaixa(ms) : `${new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${horaCaixa(ms)}`);

/* Situação: a etiqueta e, no caixa aberto, "desde 07:30" embaixo, em letra pequena (como o tipo embaixo do nome).
   A etiqueta inteira "Aberto desde 04/12 às 22:10" alargava a coluna e apertava a tabela no notebook (05/12/2026) */
function situacaoCaixa(k) {
  if (!k.controlaSessao) return `<span class="tag tag--verde">Sempre aberto</span>`;
  if (k.sessao) return `<span class="caixas-situacao" title="Aberto por ${escDia(k.sessao.abertaPor || "-")}"><span class="tag tag--verde">Aberto</span><span class="caixas-nome__tipo">desde ${desdeCaixa(k.sessao.abertaEm)}</span></span>`;
  return `<span class="tag tag--cinza">Fechado</span>`;
}

/* Resumo de hoje, em no máximo duas linhas curtas (o cartão e o Pix ficam só na coluna Saldo):
   aberto → abertura / entradas e saídas em dinheiro; fechado → quando e por quem / o resultado;
   sempre aberto → entradas e saídas do dia em todas as formas (campo "hoje"; num dia juntado, dos dias juntos) */
function resumoHojeCaixa(k) {
  const duas = (l1, l2 = "") => `<span class="caixas-resumo__1">${l1}</span>${l2 ? `<span class="caixas-resumo__2">${l2}</span>` : ""}`;
  /* Às cegas: só o que não dá o saldo (quantos lançamentos; no fechado, a diferença) */
  if (cego()) {
    if (!k.controlaSessao) return `<span class="caixas-resumo__2">Sempre aberto</span>`;
    if (k.sessao) return `<span class="caixas-resumo__2">${k.sessao.qtd || 0} ${k.sessao.qtd === 1 ? "lançamento" : "lançamentos"} desde a abertura</span>`;
    if (!k.ultima) return `<span class="caixas-resumo__2">Ainda não foi aberto</span>`;
    return duas(`Fechado ${diaHoraCurta(k.ultima.em)} por ${escDia(k.ultima.por || "-")}`, k.ultima.diferenca ? `${k.ultima.diferenca < 0 ? "Falta de" : "Sobra de"} ${reaisC(Math.abs(k.ultima.diferenca))}` : "Sem diferença");
  }
  /* Cada pedaço fica inteiro (rótulo junto do valor): numa coluna estreita a linha quebra só entre os pedaços */
  const p = (t) => `<span class="caixas-resumo__peca">${t}</span>`;
  const es = (ent, sai) => `${p(`Entradas <b class="num">${reaisC(ent)}</b> ·`)} ${p(`Saídas <b class="num">${reaisC(sai)}</b>`)}`;
  const s = k.sessao;
  if (!k.controlaSessao) {
    const h = k.hoje || { entradas: 0, saidas: 0 };
    return h.entradas || h.saidas ? duas(es(h.entradas, h.saidas)) : `<span class="caixas-resumo__2">Sem movimentação hoje</span>`;
  }
  if (s) return duas(p(`Abertura <b class="num">${reaisC(s.abriuCom)}</b>`), es(s.entrou, s.saiu));
  const u = k.ultima;
  if (!u) return `<span class="caixas-resumo__2">Ainda não foi aberto</span>`;
  /* Nomes de pessoa e de caixa (até 60 letras) ficam fora dos pedaços: podem quebrar como texto normal */
  return duas(`${p(`Fechado ${diaHoraCurta(u.em)}`)} por ${escDia(u.por || "-")}`,
    `${p(`${u.diferenca ? `${u.diferenca < 0 ? "Falta de" : "Sobra de"} ${reaisC(Math.abs(u.diferenca))}` : "Sem diferença"}${u.levou ? " ·" : ""}`)}${u.levou ? ` ${p(`repasse de ${reaisC(u.levou)}`)} para ${escDia(u.levouPara || "outro caixa")}` : ""}`);
}

/* Saldo: o valor grande; embaixo, numa linha pequena, o cartão e o Pix (gavetas e bolsas), "a receber" (maquininha)
   ou a divisão por forma (conta que guarda mais de uma) */
function saldoCaixa(k) {
  /* Cada forma inteira ("Cartão R$ 10,00"): se a coluna ficar estreita, quebra entre uma forma e outra */
  const linhaMenor = (partes) => partes.map(([f, t], i) => `<span class="caixas-resumo__peca">${t} ${reaisC(k.saldos[f])}${i < partes.length - 1 ? " ·" : ""}</span>`).join(" ");
  let menor = "";
  if (ehCaixaDeDinheiro(k)) menor = linhaMenor([["cartao", "Cartão"], ["pix", "Pix"]].filter(([f]) => k.saldos?.[f]));
  else if (k.tipo === "carteira_digital") menor = "a receber";
  else {
    const partes = [["dinheiro", "Dinheiro"], ["cartao", "Cartão"], ["pix", "Pix"], ["outros", "Outros"]].filter(([f]) => k.saldos?.[f]);
    if (partes.length > 1) menor = linhaMenor(partes);
  }
  /* Etapa 5 · lote 4: o que as vendas com prazo ainda vão depositar ("A receber R$ X · próximo R$ Y em dd/mm") */
  const ar = k.aReceber;
  if (ar?.total > 0) menor = `${menor && k.tipo !== "carteira_digital" ? `${menor} · ` : ""}<span class="caixas-resumo__peca">A receber ${reaisC(ar.total)}${ar.proximo ? ` · próximo ${reaisC(ar.proximo.valor)} em ${ar.proximo.data.slice(8, 10)}/${ar.proximo.data.slice(5, 7)}` : ""}</span>`;
  const v = saldoMostrado(k);
  return `<b class="num caixas-saldo__valor ${v < 0 ? "valor-saida" : ""}">${reaisC(v)}</b>${menor ? `<span class="caixas-saldo__menor num">${menor}</span>` : ""}`;
}

const botaoEditarCaixa = (k) => `<button class="btn btn--contorno btn--sm caixas-acoes__editar" data-editar-caixa="${k.id}" aria-label="Editar ${escDia(k.nome)}" title="Editar ${escDia(k.nome)}">${icone("editar", "ic--sm")}<span class="caixas-acoes__texto">Editar</span></button>`;

function acoesCaixa(k) {
  /* Etapa 4: abrir e fechar pedem "Abrir e fechar caixa"; o atalho para Movimentações, a tela de Movimentações */
  const principal = !k.controlaSessao || !pode("caixa.abrir_fechar") ? ""
    : k.sessao ? `<button class="btn btn--primario btn--sm" data-fechar-um="${k.id}">${icone("cadeado", "ic--sm")} Fechar caixa</button>`
    : `<button class="btn btn--primario btn--sm" data-abrir-um="${k.id}">${icone("dinheiro", "ic--sm")} Abrir caixa</button>`;
  return `
    <div class="caixas-acoes">
      ${podeVer("movimentacoes") ? `<button class="btn btn--contorno btn--sm" data-mov-caixa="${k.id}">Movimentações</button>` : ""}
      ${pode("tela.configuracoes") ? botaoEditarCaixa(k) : ""}
      ${principal}
    </div>`;
}

const linhaCaixa = (k) => `
  <tr class="${k.sessao ? "caixas-linha--aberto" : ""}">
    <td data-rotulo="Caixa"><div class="caixas-nome"><span class="caixa-cx__icone">${icone(iconeConta(k), "ic--sm")}</span>
      <span class="pilha gap-0 min-0"><b class="caixas-nome__titulo">${escDia(k.nome)}</b><span class="caixas-nome__tipo">${k.papel === "cofre" ? "Cofre" : TIPOS_CAIXA[k.tipo] || "Outro"}</span></span></div></td>
    <td data-rotulo="Situação">${situacaoCaixa(k)}</td>
    <td data-rotulo="Resumo de hoje"><span class="caixas-resumo">${resumoHojeCaixa(k)}</span></td>
    ${cego() ? "" : `<td class="dir" data-rotulo="Saldo"><span class="caixas-saldo">${saldoCaixa(k)}</span></td>`}
    <td class="dir" data-rotulo="Ações">${acoesCaixa(k)}</td>
  </tr>`;

/* Saldo total (decisão do dono): a soma do saldo inteiro de cada caixa que a pessoa vê (dinheiro, Pix, cartão e outros),
   inclusive contas e maquininhas. Centavos inteiros: a soma não arredonda. */
const saldoTotalDosCaixas = (lista) => lista.reduce((s, k) => s + (Number(k.saldo) || 0), 0);

/* Caixas desativados (pedido do dono, 06/12/2026): só o administrador vê, num grupo "Desativados" no fim da lista,
   escondido até "Mostrar desativados (N)". O estado do painel traz só os ativos; os desativados vêm da lista do
   cadastro (financeiro.js, fin.contas), carregada uma vez ao abrir a página e de novo ao mostrar. Para o atendente nada muda. */
let mostrarDesativadosCaixas = false;
let pediuDesativadosCaixas = false;
function caixasDesativados(ativos) {
  if (!pode("tela.configuracoes")) return [];
  if (!fin.contas && !pediuDesativadosCaixas) {
    pediuDesativadosCaixas = true;
    carregarBaseFin().then(() => { if (fin.contas && !$('[data-secao="caixa"].secao').hidden) renderCaixa(); });
  }
  const ids = new Set(ativos.map((k) => k.id));
  return finContas().filter((k) => !k.ativo && k.papel !== "historico" && !ids.has(k.id));
}
const linhaDesativado = (k) => `
  <tr class="caixas-linha--desativado">
    <td data-rotulo="Caixa"><div class="caixas-nome"><span class="caixa-cx__icone">${icone(iconeConta(k), "ic--sm")}</span>
      <span class="pilha gap-0 min-0"><b class="caixas-nome__titulo">${escDia(k.nome)}</b><span class="caixas-nome__tipo">${k.papel === "cofre" ? "Cofre" : TIPOS_CAIXA[k.tipo] || "Outro"}</span></span></div></td>
    <td data-rotulo="Situação"><span class="tag tag--cinza">Desativado</span></td>
    <td data-rotulo="Resumo de hoje"><span class="caixas-resumo"><span class="caixas-resumo__2">Fora das opções; histórico mantido</span></span></td>
    <td class="dir" data-rotulo="Saldo"><span class="caixas-saldo"><b class="num caixas-saldo__valor">${reaisC(k.saldo)}</b></span></td>
    <td class="dir" data-rotulo="Ações"><div class="caixas-acoes">
      <button class="btn btn--contorno btn--sm" data-mov-caixa="${k.id}">Movimentações</button>
      ${botaoEditarCaixa(k)}
      <button class="btn btn--primario btn--sm" data-ativar-caixa="${k.id}">${icone("check", "ic--sm")} Ativar</button>
    </div></td>
  </tr>`;

function tabelaCaixas() {
  const { caixas } = novoCaixa();
  if (!caixas.length) return `<div class="card painel-card"><p class="suave">Nenhum caixa disponível para você. ${pode("tela.configuracoes") ? "Crie um caixa em Configurações › Caixas." : "Solicite ao administrador a liberação de um caixa para o seu usuário."}</p></div>`;
  const grupos = GRUPOS_CAIXAS.map(([id, titulo, doGrupo]) => ({ id, titulo, lista: caixas.filter(doGrupo) })).filter((g) => g.lista.length);
  const desativados = caixasDesativados(caixas);
  if (!desativados.length) mostrarDesativadosCaixas = false;
  const comDesativados = mostrarDesativadosCaixas && desativados.length;
  return `
    <div class="card painel-card caixas-card">
      <div class="tabela-rolagem">
        <table class="tabela tabela--caixas">
          <thead><tr><th>Caixa</th><th>Situação</th><th>Resumo de hoje</th>${cego() ? "" : '<th class="dir">Saldo</th>'}<th class="dir">Ações</th></tr></thead>
          <tbody>${grupos.map((g) => `<tr class="caixas-grupo"><td colspan="5">${g.titulo}</td></tr>${g.lista.map(linhaCaixa).join("")}`).join("")}${comDesativados ? `<tr class="caixas-grupo"><td colspan="5">Desativados</td></tr>${desativados.map(linhaDesativado).join("")}` : ""}</tbody>
          ${cego() ? "" : `<tfoot>
            <tr class="caixas-total">
              <td colspan="3">${comDesativados ? "Saldo total dos caixas ativos" : "Saldo total dos caixas"}</td>
              <td class="dir"><span class="caixas-saldo"><b class="num caixas-saldo__valor">${reaisC(saldoTotalDosCaixas(caixas))}</b></span></td>
              <td></td>
            </tr>
          </tfoot>`}
        </table>
      </div>
      ${desativados.length ? `<div class="caixas-desativados"><button type="button" class="link pequeno" data-mostrar-desativados>${comDesativados ? "Ocultar desativados" : `Mostrar desativados (${desativados.length})`}</button></div>` : ""}
    </div>`;
}

/* "Mostrar desativados" e "Ativar" (sem confirmação: só volta o caixa às opções). Ativar manda só nome, tipo e
   ativo: o resto do cadastro fica como estava (contas.salvar). */
document.addEventListener("click", async (e) => {
  if (!e.target.closest?.('[data-secao="caixa"].secao')) return;
  if (e.target.closest("[data-mostrar-desativados]")) {
    mostrarDesativadosCaixas = !mostrarDesativadosCaixas;
    if (mostrarDesativadosCaixas) await carregarBaseFin(true);
    return renderCaixa();
  }
  const ativar = e.target.closest("[data-ativar-caixa]");
  if (!ativar || ativar.disabled) return;
  const k = finConta(ativar.dataset.ativarCaixa);
  if (!k) return toast("Este caixa não foi encontrado. Atualize a página.", "info");
  ativar.disabled = true;
  try {
    await Fomito.api("PUT", `/financeiro/contas/${k.id}`, { nome: k.nome, tipo: k.tipo, ativo: true });
  } catch (err) { ativar.disabled = false; return toast(err.message, "info"); }
  toast(`${k.nome} ativado`, "check");
  await carregarBaseFin(true);
  await Fomito.sincronizar().catch(() => {});
  renderCaixa();
});

/* Topo: só as ações (unir ao dia de hoje e abrir caixas, quando cabem) e os atalhos da página.
   A explicação do dia fechado ou atrasado fica na faixa do topo do painel (painel.js).
   "Novo caixa" fica só em Configurações › Caixas, o cadastro (07/12, pedido do dono: um lugar só). Editar e Ativar continuam aqui. */
function topoCaixas() {
  const cx = Fomito.caixa.aberto();
  const comSessao = novoCaixa().caixas.filter((k) => k.controlaSessao);
  const fechados = pode("caixa.abrir_fechar") && comSessao.some((k) => !k.aberto);
  return `
    <div class="pagina-acoes">
      ${cx && pode("caixa.abrir_fechar") && Fomito.turno.situacao().caixa === "atrasado" ? `<button class="btn btn--contorno btn--sm" data-turno="juntar">${icone("mais", "ic--sm")} Unir ao dia de hoje</button>` : ""}
      ${fechados ? `<button class="btn ${cx ? "btn--contorno" : "btn--primario"} btn--sm" data-abrir-caixa>${icone("dinheiro", "ic--sm")} Abrir caixas</button>` : ""}
      ${podeVer("fechamentos") ? `<button class="btn btn--contorno btn--sm" data-ir-secao="fechamentos">${icone("relogio", "ic--sm")} Histórico de fechamentos</button>` : ""}
    </div>`;
}

function paginaCaixas() {
  const cx = Fomito.caixa.aberto();
  const n = novoCaixa();
  /* O resumo das vendas vem pronto do servidor (cx.resumo) */
  const r = cx ? cx.resumo || Fomito.contasCaixa.resumoVendas([]) : null;
  const abertas = Fomito.comandas.abertas();
  return `
    ${topoCaixas()}
    ${tabelaCaixas()}
    ${r && cego() ? `<div class="caixa-dia-linha pequeno"><span><b>Vendas do dia</b> ${r.qtdVendas || 0}${r.rapidas?.qtd ? ` <span class="fraco">+ ${r.rapidas.qtd} vendas rápidas</span>` : ""}</span></div>` : ""}
    ${r && !cego() ? `
    <div class="caixa-dia-linha pequeno">
      <span><b>Vendas do dia</b> ${moeda(r.vendas)}${r.rapidas.qtd ? ` <span class="fraco">+ vendas rápidas ${moeda(r.rapidas.total)}</span>` : ""}</span>
      <span>${icone("dinheiro", "ic--sm")} Dinheiro ${reaisC(n.hoje.dinheiro)}</span>
      <span>${icone("cartao", "ic--sm")} Cartão ${reaisC(n.hoje.cartao)}</span>
      <span>${icone("pix", "ic--sm")} Pix ${reaisC(n.hoje.pix)}</span>
      ${(r.descontosDoDia ?? r.ajustes.descontos) ? `<span class="texto-desconto">${icone("editar", "ic--sm")} ${moeda(r.descontosDoDia ?? r.ajustes.descontos)} de desconto</span>` : ""}
    </div>` : ""}
    ${cx && abertas.length ? `<div class="aviso" title="Entram no caixa quando a conta for fechada.">${icone("mesa", "ic--sm")}<span>${abertas.length} ${abertas.length > 1 ? "mesas com comanda aberta" : "mesa com comanda aberta"} (${moeda(abertas.reduce((t, c) => t + Fomito.comandas.totalComServico(c), 0))})</span></div>` : ""}`;
}

/* A página se redesenha quando os caixas mudam (venda, abertura, fechamento, lançamento), sem esperar outra mudança */
let versaoCaixasTela = "";
document.addEventListener("fomito:estado", () => {
  const n = Fomito.caixa.estado().novo || {};
  const cx = Fomito.caixa.aberto();
  const versao = JSON.stringify([n.caixas, n.hoje, cx?.id, cx?.resumo?.versao]);
  if (versao === versaoCaixasTela) return;
  versaoCaixasTela = versao;
  if (!$('[data-secao="caixa"].secao').hidden) renderCaixa();
});

/* "hoje às 02:40", "ontem às 23:10" ou "29/11 às 23:10" */
function diaHoraCurta(ms) {
  const d = new Date(ms), h = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const dias = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 864e5);
  return dias === 0 ? `hoje às ${h}` : dias === 1 ? `ontem às ${h}` : `em ${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${h}`;
}

/* ---------- Corrigir pagamento pelas Movimentações (Etapa 1, decisão do dono) ----------
   O lançamento de uma venda guarda o pagamento de origem (detalhes.ref) e o dia da loja (detalhes.turno).
   Com esse dia ainda aberto, o detalhe do lançamento mostra as ações que ficavam em "Pagamentos do dia":
   corrigir o pagamento, ver a correção, refazer a divisão da mesa e desfazer a venda rápida.
   As regras são as mesmas de antes (só o dia aberto; convênio e venda desfeita não se corrigem). */
/* Venda sem a ligação com o pagamento (lançamento antigo) ou cujo pagamento não está na lista do dia: uma linha explica */
const SEM_ACAO_PAGAMENTO = `<p class="pequeno fraco">Esta venda é corrigida pelo pagamento do pedido ou da mesa.</p>`;
async function acoesPagamentoMov(m) {
  if (m.origem !== "venda" || m.status !== "ativo" || !pode("pagamentos.corrigir")) return ""; // Etapa 4: Corrigir ou estornar pagamento
  const cx = Fomito.caixa.aberto();
  if (!m.detalhes?.ref) return SEM_ACAO_PAGAMENTO;
  if (!cx || String(m.detalhes.turno) !== String(cx.id)) {
    /* Venda da Frente de caixa de um dia já fechado (decisão do dono, 06/12): desfaz com a devolução de hoje */
    const frente = m.detalhes?.frente && m.pedido != null && m.forma !== "convenio" && cx
      ? `<div class="linha gap-8 quebra"><button type="button" class="btn btn--contorno btn--sm" data-pag-desfazer-frente="${Number(m.pedido)}">${icone("fechar", "ic--sm")} Desfazer venda (devolver hoje)</button></div>` : "";
    return `<p class="pequeno fraco">Venda de um dia já fechado: o pagamento não pode mais ser corrigido. Os detalhes do dia estão em Caixas › Histórico de fechamentos.</p>${frente}`;
  }
  let p;
  try { p = (await carregarPagamentosDia()).find((x) => x.id === m.detalhes.ref); } catch (err) { return `<p class="form-erro">${escDia(err.message)}</p>`; }
  if (!p) return SEM_ACAO_PAGAMENTO;
  const botao = (attr, ic, texto) => `<button type="button" class="btn btn--contorno btn--sm" ${attr}>${icone(ic, "ic--sm")} ${texto}</button>`;
  const comanda = p.tipo === "comanda" && p.comanda;
  /* Dinheiro final (07/12, A3): mesa recebida junto com outras contas não refaz a divisão (uma passada só por forma) */
  const junto = comanda && Fomito.comandas.fechadas().find((f) => f.numero === p.comanda)?.recebidoJunto;
  const botoes = p.desfeita ? [] : [
    p.forma !== "convenio" && p.tipo !== "convenio" ? botao(`data-pag-corrigir="${escDia(p.id)}"`, "editar", "Corrigir pagamento") : "",
    p.correcoes?.length ? botao(`data-pag-historico="${escDia(p.id)}"`, "relogio", "Ver a correção") : "",
    comanda && !junto ? botao(`data-pag-redividir="${Number(p.comanda)}"`, "equipe", "Refazer a divisão") : "",
    comanda && Fomito.comandas.fechadas().some((f) => f.numero === p.comanda) ? botao(`data-pag-comanda="${Number(p.comanda)}"`, "conta", "Ver a comanda") : "",
    p.tipo === "rapida" ? botao(`data-pag-desfazer="${escDia(p.id)}"`, "fechar", "Desfazer venda rápida") : "",
    /* Venda da Frente de caixa (Etapa 3): desfaz a venda inteira (todas as formas), com motivo. Convênio: pela página Convênios */
    p.frente && p.pedido && p.forma !== "convenio" ? botao(`data-pag-desfazer-frente="${Number(p.pedido)}"`, "fechar", "Desfazer venda") : "",
  ].filter(Boolean);
  return `
    <div class="pilha fin-pagamento gap-8">
      <span class="pequeno forte">Pagamento</span>
      <span class="pequeno suave">${escDia(String(p.ref ?? "").replace(/ · pagamento antecipado$/, ""))} · ${CURTAS[p.forma] || escDia(p.forma)} ${moeda(p.valor)} · registrado por ${escDia(p.por)} às ${horaCaixa(p.hora)}${p.caixaNome ? ` · em ${escDia(p.caixaNome)}` : ""}</span>
      ${p.desfeita ? `<span class="pequeno fraco">${textoDesfeita(p)} por ${escDia(p.desfeita.por)} às ${horaCaixa(p.desfeita.em)}.</span>` : ""}
      ${botoes.length ? `<div class="linha gap-8 quebra">${botoes.join("")}</div>` : ""}
      <p class="pequeno fraco">A correção não apaga registros: o lançamento incorreto fica cancelado, com o motivo, e o lançamento correto o substitui.</p>
    </div>`;
}
/** Liga os botões do bloco "Pagamento" na janela do detalhe: fecha o detalhe e abre a janela da ação */
function ligarAcoesPagamentoMov(camada) {
  camada.addEventListener("click", (e) => {
    const b = e.target.closest("[data-pag-corrigir], [data-pag-historico], [data-pag-redividir], [data-pag-comanda], [data-pag-desfazer], [data-pag-desfazer-frente]");
    if (!b) return;
    camada.remove();
    const d = b.dataset;
    if (d.pagDesfazerFrente) return janelaDesfazerFrente(Number(d.pagDesfazerFrente));
    if (d.pagCorrigir) return janelaCorrigir(d.pagCorrigir);
    if (d.pagHistorico) return janelaHistorico(d.pagHistorico);
    if (d.pagRedividir) return janelaRedividir(Number(d.pagRedividir));
    if (d.pagComanda) return abrirComandaFechada(Number(d.pagComanda));
    if (d.pagDesfazer) return janelaDesfazerRapida(d.pagDesfazer);
  });
}

/* Resultado da conferência na hora em que digita: Bateu / Está faltando / Está sobrando (centavos) */
function blocoResultado(contadoC, esperadoC, vazio) {
  if (contadoC == null) return `<div class="troco-painel">${icone("info", "ic--sm")} ${vazio}</div>`;
  const d = contadoC - esperadoC;
  return !d
    ? `<div class="diferenca diferenca--ok"><span>Sem diferença</span><strong>${reaisC(0)}</strong></div>`
    : `<div class="diferenca ${d < 0 ? "diferenca--falta" : "diferenca--sobra"}"><span>${d < 0 ? "Falta" : "Sobra"}</span><strong>${reaisC(Math.abs(d))}</strong></div>`;
}
const centCampo = (el) => (el && el.value.trim() !== "" ? Math.round(formatoDinheiro(el.value) * 100) : null);
const campoC = (c) => ((Number(c) || 0) / 100).toFixed(2).replace(".", ",");

/* Contagem por cédula (opcional): soma e preenche o contado */
const FACES = [["200", "R$ 200"], ["100", "R$ 100"], ["50", "R$ 50"], ["20", "R$ 20"], ["10", "R$ 10"], ["5", "R$ 5"], ["2", "R$ 2"], ["1", "R$ 1"], ["0.5", "R$ 0,50"], ["0.25", "R$ 0,25"], ["0.1", "R$ 0,10"], ["0.05", "R$ 0,05"]];
const blocoCedulas = () => `
  <details class="cedulas" data-cedulas>
    <summary class="pequeno" title="Informe a quantidade de cada cédula e moeda. O total é lançado no valor contado.">${icone("dinheiro", "ic--sm")} Contar por cédula e moeda <span class="fraco">(opcional)</span></summary>
    <div class="cedulas__grade">${FACES.map(([f, nome]) => `<label class="cedula"><span>${nome}</span><input class="input" inputmode="numeric" data-face="${f}" placeholder="0" aria-label="Quantidade de ${nome}"></label>`).join("")}</div>
    <span class="pequeno fraco" data-soma-cedulas></span>
  </details>`;
function lerCedulas(c) {
  const lista = {};
  let soma = 0;
  c.querySelectorAll("[data-face]").forEach((i) => {
    const q = parseInt(i.value, 10);
    if (q > 0) { lista[i.dataset.face] = q; soma += Math.round(Number(i.dataset.face) * 100) * q; }
  });
  return Object.keys(lista).length ? { lista, soma } : null;
}

const opcoesCaixas = (lista, sel, comSaldo = true) => lista.map((k) => `<option value="${k.id}" ${k.id === sel ? "selected" : ""}>${escDia(k.nome)}${comSaldo ? ` · ${reaisC(dinheiroDe(k))} em dinheiro` : ""}</option>`).join("");

/**
 * Abrir caixas: a pessoa escolhe QUAIS abrir. Cada um com o dinheiro contado (deveria ter o que ficou no
 * último fechamento) e, se precisar, o troco que recebe agora e DE QUAL caixa ele sai.
 */
function janelaAbrir(preId = null) {
  const { caixas } = novoCaixa();
  const fechados = caixas.filter((k) => k.controlaSessao && !k.aberto);
  if (!fechados.length) return toast(caixas.some((k) => k.controlaSessao) ? "Todos os caixas já estão abertos." : "Não há caixas com abertura e fechamento. Crie um em Configurações › Caixas.", "info");
  const origens = caixas.filter((k) => caixaDisponivel(k));
  const origemPadrao = (origens.find((k) => k.papel === "cofre") || origens[0])?.id;
  const marcado = (k) => (preId ? k.id === Number(preId) : fechados.length === 1 || !(k.usuarios || []).length);
  const linha = (k) => `
    <div class="abrir-cx ${marcado(k) ? "" : "abrir-cx--off"}" data-abrir-linha="${k.id}">
      <label class="abrir-cx__topo"><input type="checkbox" data-abrir-id="${k.id}" ${marcado(k) ? "checked" : ""}>
        <span class="pilha gap-0 min-0 flex-1"><span class="forte">${escDia(k.nome)}</span><span class="pequeno fraco">Usuários: ${nomesQuemUsa(k)}</span></span>
        ${cego() ? "" : `<span class="pilha gap-0 a-direita"><span class="pequeno fraco">Saldo esperado</span><b class="num">${reaisC(dinheiroDe(k))}</b></span>`}</label>
      <div class="abrir-cx__corpo">
        <div class="campo"><label>Dinheiro contado agora <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input class="input" inputmode="decimal" placeholder="0,00" data-contado="${k.id}"></div></div>
        <div data-resultado="${k.id}">${cego() ? "" : blocoResultado(null, 0, "Conte o dinheiro e informe o valor.")}</div>
        <div class="campo" data-motivo-campo="${k.id}" hidden><label>Motivo da diferença <span class="obrigatorio">*</span></label><input class="input" maxlength="200" data-motivo="${k.id}" placeholder="Ex.: reforço de troco deixado pelo proprietário"></div>
        ${origens.length ? `
        <div class="form-grade">
          <div class="campo"><label>Troco recebido na abertura <span class="fraco">(opcional)</span></label><div class="campo-moeda"><span>R$</span><input class="input" inputmode="decimal" placeholder="0,00" data-troco-valor="${k.id}"></div></div>
          <div class="campo"><label>Caixa de origem do troco</label><select class="input" data-troco-de="${k.id}">${opcoesCaixas(origens, origemPadrao, !cego())}</select></div>
        </div>` : ""}
      </div>
    </div>`;
  janelaCaixa("Abrir caixas", `
    <p class="suave pequeno">Selecione os caixas que serão abertos agora. Cada caixa abre com o dinheiro que já contém. O troco é um repasse de outro caixa (ex.: o cofre), com origem e destino registrados.</p>
    <div class="pilha gap-10">${fechados.map(linha).join("")}</div>
    <p class="form-erro" id="erroCaixa" hidden></p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} Abrir caixas</button>`,
  async (c) => {
    const erro = (t) => { $("#erroCaixa", c).textContent = t; $("#erroCaixa", c).hidden = false; return false; };
    const lista = [];
    for (const k of fechados) {
      if (!$(`[data-abrir-id="${k.id}"]`, c).checked) continue;
      const contado = centCampo($(`[data-contado="${k.id}"]`, c));
      if (contado == null) return erro(`Informe o valor contado em ${k.nome} (pode ser R$ 0,00).`);
      const motivo = $(`[data-motivo="${k.id}"]`, c).value.trim();
      if (!cego() && contado !== dinheiroDe(k) && !motivo) return erro(`${k.nome}: o valor contado difere do saldo esperado. Informe o motivo.`);
      const troco = centCampo($(`[data-troco-valor="${k.id}"]`, c)) || 0;
      const de = Number($(`[data-troco-de="${k.id}"]`, c)?.value) || null;
      if (troco > 0 && !de) return erro(`Selecione o caixa de origem do troco de ${k.nome}.`);
      lista.push({ id: k.id, contado: contado / 100, motivo, troco: troco > 0 ? { de, valor: troco / 100 } : null });
    }
    if (!lista.length) return erro("Selecione pelo menos um caixa.");
    try { await Fomito.caixa.abrir({ caixas: lista }); } catch (err) {
      /* Às cegas, não bateu: a mensagem diz o caixa e a tentativa; o motivo aparece para confirmar (ou contar de novo) */
      if (err.codigo === "recontar_ou_motivo" || err.codigo === "motivo") lista.forEach((x) => { $(`[data-motivo-campo="${x.id}"]`, c).hidden = false; });
      return erro(err.message);
    }
    toast(lista.length === 1 ? `${fechados.find((k) => k.id === lista[0].id).nome} aberto` : `${lista.length} caixas abertos`, "dinheiro");
  },
  (c, e) => {
    const check = e?.target?.closest?.("[data-abrir-id]");
    if (check) check.closest("[data-abrir-linha]").classList.toggle("abrir-cx--off", !check.checked);
    if (cego()) return; // às cegas: sem a diferença na hora (o motivo aparece se o servidor pedir)
    for (const k of fechados) {
      const contado = centCampo($(`[data-contado="${k.id}"]`, c));
      $(`[data-resultado="${k.id}"]`, c).innerHTML = blocoResultado(contado, dinheiroDe(k), "Conte o dinheiro e informe o valor.");
      $(`[data-motivo-campo="${k.id}"]`, c).hidden = contado == null || contado === dinheiroDe(k);
    }
  }, { largura: 560 });
}

/**
 * Fechar UM caixa: conta o dinheiro (deveria ter: abriu com + entrou − saiu), confere o cartão com o
 * extrato da maquininha, diz para onde vão o cartão e o Pix e, se quiser, tira dinheiro para outro caixa.
 * O último caixa a fechar fecha o dia (antes: nenhum pedido nem mesa aberta).
 */
function janelaFechar(id = null) {
  const { caixas } = novoCaixa();
  const abertos = caixas.filter((k) => k.controlaSessao && k.aberto);
  if (id == null && abertos.length === 1) id = abertos[0].id;
  if (id == null) { abrirSecao("caixa"); return toast("Selecione o caixa a ser fechado.", "info"); }
  const k = abertos.find((x) => x.id === Number(id));
  if (!k) return toast("Este caixa já está fechado.", "info");
  const ultimo = abertos.length === 1;
  if (ultimo && janelaPendentesDoCaixa()) return;
  const s = k.sessao;
  const esperado = dinheiroDe(k);
  const esp = { credito: (s.credito || 0) / 100, debito: (s.debito || 0) / 100 };
  /* Com devolução em cartão no dia (terceira revisão), o bloco aparece mesmo com o esperado zero ou negativo: a pessoa
     confere o extrato e, se não bater, informa o motivo que o servidor pede */
  /* Às cegas, o extrato da maquininha é pedido sempre (sem o esperado, a pessoa não sabe se entrou cartão) */
  const temCartao = cego() || esp.credito + esp.debito > 0 || !!(s.devolucoes?.credito || s.devolucoes?.debito);
  /* Lote 9c (revisão): o vale e o app (grupo "outros") também vão para o destino no fechamento (ponte.outrosDoCaixa).
     Às cegas os saldos não vêm (Etapa 4): o destino não aparece, como antes */
  const valorOutros = (k.saldos?.cartao || 0) + (k.saldos?.pix || 0) + (k.saldos?.outros || 0);
  const temOutros = valorOutros > 0;
  const destinos = caixas.filter((x) => x.id !== k.id && caixaDisponivel(x));
  const sempre = caixas.filter((x) => x.id !== k.id && !x.controlaSessao);
  const levarPadrao = (destinos.find((x) => x.papel === "cofre") || sempre[0] || destinos[0])?.id;
  const cx = Fomito.caixa.aberto();
  const turno = Fomito.turno.situacao();
  janelaCaixa(`Fechar ${escDia(k.nome)}`, `
    ${ultimo ? `<div class="aviso aviso--convenio">${icone("info", "ic--sm")}<span>Este é o último caixa aberto: ao fechá-lo, ${cx?.dias?.length > 1 ? `os dias <b>${diasDoCaixa(cx)}</b> também serão fechados` : "o dia da loja será fechado"}.</span></div>` : ""}
    ${ultimo && turno.caixa === "atrasado" ? `<div class="aviso">${icone("info", "ic--sm")}<span>Este dia é de <b>${turno.diaDoCaixa}</b>. Depois de fechar, abra os caixas de hoje para aceitar os pedidos.</span></div>` : ""}
    <div class="conferir-bloco">
      <span class="conferir-bloco__titulo">${icone("dinheiro", "ic--sm")} Dinheiro em ${escDia(k.nome)}</span>
      ${cego() ? "" : `<div class="conferencia">
        <div class="entre"><span>Abertura</span><span class="num">${reaisC(s.abriuCom)}</span></div>
        <div class="entre"><span>+ Entradas</span><span class="num">${reaisC(s.entrou)}</span></div>
        <div class="entre"><span>− Saídas</span><span class="num valor-saida">${reaisC(s.saiu)}</span></div>
        <div class="entre conferencia__total"><span>Saldo esperado</span><span class="num">${reaisC(esperado)}</span></div>
      </div>`}
      <div class="campo"><label for="contado">Dinheiro contado <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="contado" class="input" inputmode="decimal" placeholder="0,00"></div></div>
      ${blocoCedulas()}
      <div id="diferencaCaixa">${cego() ? "" : blocoResultado(null, 0, "Conte o dinheiro e informe o valor.")}</div>
    </div>
    ${temCartao ? blocoMaquininha(esp, "caixa", "Cartão (extrato da maquininha)", cego()) : `<p class="pequeno fraco">${icone("cartao", "ic--sm")} Nenhum pagamento em cartão neste caixa desde a abertura.</p>`}
    ${!cego() && (s.pix || s.devolucoes?.pix) ? `<p class="pequeno fraco">${icone("pix", "ic--sm")} Pix ${reaisC(s.pix)}: apenas registro (creditado diretamente na conta${s.devolucoes?.pix ? ", já sem as devoluções" : ""}).</p>` : ""}
    ${!cego() && s.devolucoes ? `<p class="pequeno fraco">${icone("info", "ic--sm")} Devoluções de pedidos pagos em outro dia (“Estorno do pedido”): ${[["credito", "crédito"], ["debito", "débito"], ["pix", "Pix"]].filter(([f]) => s.devolucoes[f]).map(([f, n]) => `${n} ${reaisC(s.devolucoes[f])}`).join(" · ")}. Já descontadas do cartão e do Pix acima.</p>` : ""}
    ${cego() ? `<p class="pequeno fraco">${icone("info", "ic--sm")} O cartão e o Pix seguem para o destino definido pelo administrador.</p>` : ""}
    ${!cego() && s.taxas ? `<p class="pequeno fraco">${icone("info", "ic--sm")} Taxas descontadas: ${reaisC(s.taxas)}.${temOutros && sempre.length ? " O destino recebe o valor já sem as taxas." : ""}</p>` : ""}
    ${temOutros && sempre.length ? `
    <div class="campo"><label for="outrosPara">Destino do cartão, do Pix e dos vales (${reaisC(valorOutros)})</label>
      <select id="outrosPara" class="input"><option value="">Manter em ${escDia(k.nome)}</option>${opcoesCaixas(sempre, k.destinoOutros, false)}</select></div>` : ""}
    <div class="campo"><label for="obsCaixa">Motivo <span class="fraco">(obrigatório em caso de diferença)</span></label><input id="obsCaixa" class="input" maxlength="300" placeholder="Ex.: troco incorreto na mesa 5"></div>
    ${destinos.length ? `
    <div class="conferir-bloco">
      <span class="conferir-bloco__titulo">${icone("seta", "ic--sm")} Repasse agora <span class="fraco">(opcional)</span></span>
      <div class="form-grade">
        <div class="campo"><label for="levarValor">Valor</label><div class="campo-moeda"><span>R$</span><input id="levarValor" class="input" inputmode="decimal" placeholder="0,00"></div></div>
        <div class="campo"><label for="levarPara">Destino</label><select id="levarPara" class="input">${opcoesCaixas(destinos, levarPadrao, false)}</select></div>
      </div>
      <div id="ficaCaixa" class="pequeno fraco">O valor que permanecer no caixa será o troco da próxima abertura.</div>
    </div>` : ""}
    <p class="form-erro" id="erroCaixa" hidden></p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("cadeado", "ic--sm")} Fechar ${escDia(k.nome)}</button>`,
  async (c) => {
    const erro = (t) => { $("#erroCaixa", c).textContent = t; $("#erroCaixa", c).hidden = false; return false; };
    const contado = centCampo($("#contado", c));
    if (contado == null) return erro("Informe o valor em dinheiro contado no caixa.");
    const notas = lerCedulas(c);
    if (notas && notas.soma !== contado) return erro(`A contagem das cédulas totaliza ${reaisC(notas.soma)}, mas o valor contado informado é ${reaisC(contado)}.`);
    /* Às cegas, crédito e débito em branco valem 0 (sem o esperado, não dá para saber se entrou cartão) */
    const credito = temCartao ? valorCampo($("#caixaCredito", c)) ?? (cego() ? 0 : null) : 0;
    const debito = temCartao ? valorCampo($("#caixaDebito", c)) ?? (cego() ? 0 : null) : 0;
    if (temCartao && (credito == null || debito == null)) return erro("Informe o crédito e o débito do extrato da maquininha (pode ser 0,00).");
    const levar = centCampo($("#levarValor", c)) || 0;
    if (levar > contado) return erro("O valor do repasse não pode ser maior que o valor contado no caixa.");
    const obs = $("#obsCaixa", c).value.trim();
    const bateu = contado === esperado && Math.abs(credito - esp.credito) < 0.005 && Math.abs(debito - esp.debito) < 0.005;
    if (!cego() && !bateu && !obs) return erro("Há diferença na conferência. Informe o motivo.");
    const corpo = { caixa: k.id, contado: contado / 100, credito, debito, obs, cedulas: notas?.lista || null, levar: levar ? { destino: Number($("#levarPara", c).value), valor: levar / 100 } : null };
    if ($("#outrosPara", c)) corpo.outrosPara = Number($("#outrosPara", c).value) || null;
    let r;
    try { r = await Fomito.caixa.fechar(corpo); } catch (err) {
      /* Às cegas, não bateu: "Conte de novo (tentativa N de 3) ou confirme com o motivo" (recontar_ou_motivo) ou,
         depois da 3ª, só com o motivo. O campo Motivo fica em destaque; a pessoa reconta ou escreve o motivo. */
      if (err.codigo === "recontar_ou_motivo" || err.codigo === "motivo") {
        $("#obsCaixa", c).closest(".campo").querySelector("label").innerHTML = `Motivo da diferença ${err.codigo === "motivo" ? '<span class="obrigatorio">*</span>' : '<span class="fraco">(para confirmar sem contar de novo)</span>'}`;
        $("#obsCaixa", c).focus();
      }
      return erro(err.message);
    }
    /* A diferença aparece depois de confirmar (às cegas, a do servidor: o esperado não vem para a tela) */
    const dif = cego() ? Number(r?.diferenca) || 0 : contado - esperado;
    toast(`${k.nome} fechado${!dif ? " sem diferença" : `: ${dif < 0 ? "falta de" : "sobra de"} ${reaisC(Math.abs(dif))}`}${r?.fechouDia ? " · dia fechado" : ""}`, "cadeado");
    if (r?.fechouDia) setTimeout(oferecerContagem, 400); // estoque: contagem opcional no fim do dia (ajuste 80)
  },
  (c, e) => {
    /* Contou por cédula: o total vai para o contado */
    if (e?.target?.dataset?.face !== undefined) {
      const notas = lerCedulas(c);
      $("[data-soma-cedulas]", c).textContent = notas ? `Total das cédulas e moedas: ${reaisC(notas.soma)}` : "";
      if (notas) $("#contado", c).value = campoC(notas.soma);
    }
    const contado = centCampo($("#contado", c));
    if (!cego()) $("#diferencaCaixa", c).innerHTML = blocoResultado(contado, esperado, "Conte o dinheiro e informe o valor.");
    if (temCartao && !cego()) $("#caixaDifCartao", c).innerHTML = diferencaMaquininha(c, esp, "caixa");
    const levar = centCampo($("#levarValor", c)) || 0;
    if (contado != null && $("#ficaCaixa", c)) $("#ficaCaixa", c).innerHTML = levar > contado ? `<span class="valor-saida">O valor do repasse não pode ser maior que o valor contado no caixa.</span>` : `Permanece em ${escDia(k.nome)} para a próxima abertura: <b>${reaisC(contado - levar)}</b>.`;
    $("#erroCaixa", c).hidden = true;
  }, { largura: 480 });
}

/* ---------- 2. JANELAS ---------- */
function janelaCaixa(titulo, conteudo, aoConfirmar, aoDigitar, { largura = 440 } = {}) {
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.innerHTML = `
    <div class="folha" style="--largura:${largura}px;display:flex;flex-direction:column;gap:16px">
      <div class="folha__topo"><h2>${titulo}</h2><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
      ${conteudo}
    </div>`;
  document.body.appendChild(camada);
  camada.querySelector("input")?.focus();
  camada.addEventListener("click", async (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return camada.remove();
    if (!e.target.closest("[data-ok]")) return;
    /* Espera o servidor: se der erro, a janela continua aberta e a mensagem aparece */
    if ((await aoConfirmar(camada)) !== false) { camada.remove(); renderTelasCaixa(); }
  });
  camada.addEventListener("input", (e) => { $("#erroCaixa", camada).hidden = true; aoDigitar?.(camada, e); });
  return camada;
}


/* Corrigir um pagamento lançado errado. Motivo obrigatório; tudo fica registrado.
   "Como a conta foi paga?" (Miguel, 24/12): o garçom recebeu em duas formas e registrou uma só, ou o contrário.
     uma     corrige a forma, o valor, o dinheiro ou o caixa deste pagamento (como sempre)
     partes  este pagamento foi em mais de uma forma: Fomito.emPartes, a mesma lista da janela de receber
     juntar  a conta está em partes, mas foi paga de uma vez só
   Em partes e juntar o total não muda: não é desconto, e quem só corrige a forma também pode. */
async function janelaCorrigir(id) {
  const doDia = await carregarPagamentosDia(); // a lista do dia, pedida ao servidor se estiver desatualizada
  const m = doDia.find((x) => x.id === id);
  if (!m) return;
  const venda = !["sangria", "suprimento"].includes(m.tipo);
  const temPartes = ["comanda", "entrega", "balcao"].includes(m.tipo);
  /* Valor de venda de pedido ou mesa: só o administrador muda (é desconto). O servidor confere de novo. */
  const valorTravado = temPartes && !Fomito.ajusteValor.permitido();
  const EP = Fomito.emPartes;
  const CR = Fomito.caixasReceber;
  const comCaixa = venda && m.forma !== "convenio";
  const dinheiro = (n) => (n === "" || n == null ? "" : Number(n).toFixed(2).replace(".", ","));

  /* As partes da mesma venda. Juntar: só partes recebidas juntas, pela mesma pessoa, sem convênio nem conta dividida
     entre pessoas (o servidor confere de novo) */
  const partes = temPartes ? doDia.filter((x) => !x.desfeita && x.tipo === m.tipo && (m.tipo === "comanda" ? x.comanda === m.comanda : x.pedido === m.pedido)) : [];
  const emPartes = partes.length > 1;
  const podeJuntar = emPartes && partes.every((x) => x.forma !== "convenio" && !!x.antecipado === !!m.antecipado && x.por === m.por && !(m.tipo === "comanda" && x.divisao > 1));
  const totalVenda = Math.round(partes.reduce((t, x) => t + x.valor, 0) * 100) / 100;

  /* Lote 8: as formas ligadas do canal da venda e a forma atual (corrigir na mesma forma vale mesmo desligada) */
  const canalCorr = { comanda: "mesa", entrega: "entrega", balcao: "balcao", rapida: "balcao" }[m.tipo] || "balcao";
  /* Lote 9c (revisão): "Pago no app" só no pagamento antecipado de pedido lançado pela loja no painel (o servidor confere) */
  const doPainel = !!m.antecipado && !!Fomito.pedidos?.doNumero?.(m.pedido)?.painel;
  const nomes = Object.fromEntries([...Fomito.formasDoCanal(canalCorr, { antecipado: doPainel }).map((f) => [f.id, f.nome]), ...(m.forma && m.forma !== "convenio" ? [[m.forma, Fomito.nomeForma(m.forma)]] : [])]);

  let modo = "uma";
  let ep = null; // as partes já informadas (modo "partes")
  let r = {};
  const mudarModo = (novo) => {
    modo = novo;
    ep = modo === "partes" ? EP.novo(m.valor) : null;
    r = modo === "partes" ? { forma: "", valor: "", recebido: "" }
      : modo === "juntar" ? { forma: m.forma, valor: totalVenda, recebido: "" }
        : { forma: m.forma, valor: m.valor, recebido: m.recebido ?? (m.forma === "dinheiro" ? m.valor : "") };
    /* Entrou no caixa errado (ex.: era a maquininha do colega)? Troca aqui. Começa no caixa em que entrou. */
    r.caixa = modo === "partes" ? null : CR.acertar(m.caixa, r.forma, m.por);
  };
  mudarModo("uma");

  const opcoesModo = !temPartes || !comCaixa ? [] : emPartes
    ? [["uma", "editar", "Corrigir só este pagamento", `${nomes[m.forma]} ${moeda(m.valor)}`],
      ["partes", "moeda", "Este pagamento foi em mais de uma forma", `Divide só estes ${moeda(m.valor)}`],
      ...(podeJuntar ? [["juntar", "check", "Foi tudo em uma forma só", `Junta os ${partes.length} pagamentos em um de ${moeda(totalVenda)}`]] : [])]
    : [["uma", "check", "Uma forma só", "Tudo no Pix, no cartão ou em dinheiro"],
      ["partes", "moeda", "Mais de uma forma", "Ex.: uma parte no Pix e o resto no cartão"]];
  const blocoModo = () => !opcoesModo.length ? "" : `
    <div class="campo"><span class="rotulo-campo">Como ${emPartes ? "corrigir" : "a conta foi paga"}?</span>
      ${emPartes ? `<span class="pequeno suave">Esta conta está registrada em ${partes.length} pagamentos: ${partes.map((x) => `${escDia(Fomito.nomeForma(x.forma))} ${moeda(x.valor)}`).join(" + ")}.</span>` : ""}
      <div class="corr-modos ${opcoesModo.length > 2 ? "corr-modos--lista" : ""}">
        ${opcoesModo.map(([x, ic, titulo, texto]) => `<button type="button" class="opcao ${modo === x ? "ativa" : ""}" data-modo-corr="${x}" aria-pressed="${modo === x}"><span class="opcao__icone">${icone(ic, "ic--sm")}</span><span class="pilha gap-0 min-0"><span class="opcao__titulo pequeno">${titulo}</span><span class="pequeno fraco">${escDia(texto)}</span></span></button>`).join("")}
      </div>
    </div>`;
  const blocoForma = () => !venda ? "" : `
    <div class="campo"><span class="rotulo-campo">${!ep ? "Forma de pagamento" : ep.partes.length ? "E o resto, em qual forma?" : "Qual foi a primeira forma?"}</span>
      <div class="formas-painel">
        ${Object.entries(nomes).map(([id, nome]) => `<button type="button" class="opcao ${r.forma === id ? "ativa" : ""}" data-forma-corr="${id}"><span class="opcao__icone">${icone(Fomito.iconeForma(id), "ic--sm")}</span><span class="opcao__titulo pequeno">${escDia(nome)}</span></button>`).join("")}
      </div>
    </div>`;
  const blocoCaixa = () => (comCaixa && r.forma ? CR.html(r.forma, m.por, r.caixa) : "");
  const campoRecebido = () => `<div class="campo"><label for="corrRecebido">Valor recebido em dinheiro <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="corrRecebido" class="input" inputmode="decimal" value="${escDia(typeof r.recebido === "number" ? dinheiro(r.recebido) : r.recebido)}"></div></div>`;
  const blocoTroco = () => {
    if (ep) return EP.blocoDinheiro(ep, r);
    const valor = formatoDinheiro(r.valor), deu = formatoDinheiro(r.recebido);
    if (r.recebido === "") return "";
    return deu < valor ? `<div class="diferenca diferenca--falta"><span>Faltam</span><strong>${moeda(valor - deu)}</strong></div>` : `<div class="diferenca diferenca--ok"><span>Troco</span><strong>${moeda(deu - valor)}</strong></div>`;
  };
  const campoValor = () => {
    const travado = valorTravado || modo === "juntar";
    return `<div class="campo"><label for="corrValor">Valor ${venda ? "do pagamento" : ""} <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="corrValor" class="input" inputmode="decimal" value="${escDia(typeof r.valor === "number" ? dinheiro(r.valor) : r.valor)}" ${travado ? "readonly" : ""}></div>${modo === "juntar" ? `<span class="pequeno fraco">A soma dos ${partes.length} pagamentos. O total da conta não muda.</span>` : valorTravado ? `<span class="pequeno fraco">A alteração do valor de um pedido ou mesa é um desconto e só pode ser feita pelo administrador.</span>` : ""}</div>`;
  };
  /* Mais de uma forma: "Adicionar R$ 77,00 e continuar" enquanto a parte digitada não fecha a conta */
  const botaoAdicionar = () => (EP.coberto(ep) || EP.fecha(ep, r) || !r.forma ? ""
    : `<button type="button" class="btn btn--contorno btn--bloco" data-parte-adicionar ${EP.problema(ep, r, CR, m.por) ? "disabled" : ""}>${icone("mais", "ic--sm")} ${EP.rotulo(ep, r, "")}</button>`);
  const corpo = () => (ep ? `
    ${EP.html(ep, { titulo: `Pagamento de ${moeda(m.valor)}`, sair: "", rotuloFalta: "Falta informar" })}
    ${EP.coberto(ep) ? "" : `${blocoForma()}
      ${blocoCaixa()}
      ${r.forma === "dinheiro" ? campoRecebido() : EP.campoValor(ep, r, { ajuda: ep.partes.length ? "" : "Quanto foi pago nesta forma. O resto você informa em seguida." })}
      <div id="corrTroco">${r.forma === "dinheiro" ? blocoTroco() : ""}</div>
      <div id="corrAdicionar">${botaoAdicionar()}</div>`}` : `
    ${blocoForma()}
    ${campoValor()}
    ${venda && r.forma === "dinheiro" ? `${campoRecebido()}<div id="corrTroco">${blocoTroco()}</div>` : ""}
    ${blocoCaixa()}`);
  const pronto = () => !ep || EP.fecha(ep, r);

  /** O que vai para o servidor, ou { erro } com o que falta */
  const montar = () => {
    if (ep) {
      if (!pronto()) return { erro: `Falta informar ${moeda(EP.falta(ep))}.` };
      const problema = EP.problema(ep, r, CR, m.por);
      if (problema) return { erro: problema };
      const ultima = EP.coberto(ep) ? [] : [{ forma: r.forma, valor: EP.daForma(ep, r), caixa: r.caixa, ...(r.forma === "dinheiro" ? { recebido: formatoDinheiro(r.recebido) } : {}) }];
      const pagamentos = [...EP.paraEnviar(ep), ...ultima];
      return pagamentos.length < 2 ? { erro: `Digite só a parte paga nesta forma: ela precisa ser menor que ${moeda(m.valor)}.` } : { novo: { pagamentos } };
    }
    const valor = formatoDinheiro(r.valor);
    if (valor <= 0) return { erro: "Informe o valor." };
    if (!venda) return { novo: { valor } };
    const parte = { forma: r.forma };
    if (comCaixa) {
      const semCaixa = CR.problema(r.forma, r.caixa, m.por);
      if (semCaixa) return { erro: semCaixa };
      parte.caixa = r.caixa;
    }
    if (r.forma === "dinheiro") {
      if (r.recebido === "") return { erro: "Informe o valor recebido em dinheiro." };
      const deu = formatoDinheiro(r.recebido);
      if (deu < valor) return { erro: "O valor recebido é menor que o valor do pagamento." };
      Object.assign(parte, { recebido: deu, troco: Math.round((deu - valor) * 100) / 100 });
    }
    return { novo: modo === "juntar" ? { juntar: parte } : { valor, ...parte } };
  };

  const camada = janelaCaixa(venda ? "Corrigir pagamento" : "Corrigir valor", `
    <div class="conferencia">
      <div class="forte">${escDia(m.ref)}</div>
      <div class="pequeno suave">Lançado por ${escDia(m.por)} às ${horaCaixa(m.hora)}${m.caixaNome ? ` · registrado em ${escDia(m.caixaNome)}` : ""} · ${venda ? `${escDia(nomes[m.forma])} ${moeda(m.valor)}${m.recebido ? `, valor recebido ${moeda(m.recebido)}` : ""}` : moeda(m.valor)}</div>
    </div>
    <div id="corrModo">${blocoModo()}</div>
    <div id="corrCorpo" class="pilha gap-16">${corpo()}</div>
    ${m.correcoes?.length ? `<div class="historico-corr"><span class="rotulo">Correções anteriores</span>${m.correcoes.map((c) => `<div class="pequeno"><b>${horaCaixa(c.em)} · ${escDia(c.por)}:</b> ${mudancas(c).join(" · ")}<div class="fraco">“${escDia(c.motivo)}”</div></div>`).join("")}</div>` : ""}
    <div class="aviso">${icone("cadeado", "ic--sm")}<span>A correção fica registrada com o seu nome, a hora e o motivo. O valor original não é apagado.</span></div>
    <div class="corr-rodape">
      <div class="campo"><label for="corrMotivo">Motivo da correção <span class="obrigatorio">*</span></label><input id="corrMotivo" class="input" placeholder="Ex.: registrado como cartão, mas o cliente pagou com Pix"></div>
      <p class="form-erro" id="erroCaixa" hidden></p>
      <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} Salvar correção</button>
    </div>`,
  async (c) => {
    const erro = (t) => { $("#erroCaixa", c).textContent = t; $("#erroCaixa", c).hidden = false; return false; };
    const { novo, erro: falta } = montar();
    if (falta) return erro(falta);
    const motivo = $("#corrMotivo", c).value;
    /* O servidor guarda o antes e o depois e corrige também o pedido ou a comanda */
    const feito = await Fomito.caixa.corrigir(m.id, novo, { motivo });
    if (typeof feito === "string") return erro(feito);
    toast(novo.pagamentos ? `Correção registrada: pagamento em ${novo.pagamentos.length} formas` : "Correção registrada", "editar");
  },
  (c, e) => {
    /* Só os quadros de baixo mudam: o campo em que a pessoa digita não é redesenhado */
    if (e.target.id === "corrValor") r.valor = e.target.value;
    else if (e.target.id === "corrRecebido") r.recebido = e.target.value;
    else if (e.target.id === "valorParte") ep.valor = e.target.value;
    else return;
    if ($("#corrTroco", c)) $("#corrTroco", c).innerHTML = r.forma === "dinheiro" ? blocoTroco() : "";
    if ($("#corrAdicionar", c)) $("#corrAdicionar", c).innerHTML = botaoAdicionar();
    mostrarSalvar();
  });
  /* Mais de uma forma: o motivo e o "Salvar correção" só aparecem quando as partes fecham o valor */
  const mostrarSalvar = () => { $(".corr-rodape", camada).hidden = !pronto(); };
  const desenhar = () => { $("#corrModo", camada).innerHTML = blocoModo(); $("#corrCorpo", camada).innerHTML = corpo(); $("#erroCaixa", camada).hidden = true; mostrarSalvar(); };
  camada.addEventListener("click", (e) => {
    const alvo = (seletor) => e.target.closest(seletor);
    const escolha = alvo("[data-modo-corr]"), cx = alvo("[data-caixa-receber]"), f = alvo("[data-forma-corr]"), tirar = alvo("[data-parte-remover]");
    if (escolha) { if (escolha.dataset.modoCorr !== modo) { mudarModo(escolha.dataset.modoCorr); desenhar(); } return; }
    if (cx) { r.caixa = Number(cx.dataset.caixaReceber); return desenhar(); }
    if (tirar) { ep.partes.splice(Number(tirar.dataset.parteRemover), 1); return desenhar(); }
    if (alvo("[data-parte-adicionar]")) {
      if (EP.problema(ep, r, CR, m.por)) return;
      EP.adicionar(ep, r, CR.agora().find((k) => k.id === r.caixa)?.nome);
      r.caixa = null;
      return desenhar();
    }
    if (!f) return;
    r.forma = f.dataset.formaCorr;
    r.caixa = CR.acertar(r.caixa, r.forma, m.por);
    if (!ep && r.forma === "dinheiro" && r.recebido === "") r.recebido = formatoDinheiro(r.valor);
    desenhar();
    if (ep) $("#valorParte, #corrRecebido", camada)?.focus();
  });
  camada.querySelector("[data-modo-corr].ativa")?.focus();
}

/* Histórico de um movimento corrigido */
async function janelaHistorico(id) {
  const m = (await carregarPagamentosDia()).find((x) => x.id === id);
  if (!m) return;
  janelaCaixa("Histórico da correção", `
    <div class="conferencia"><div class="forte">${m.ref}</div><div class="pequeno suave">Lançado por ${m.por} às ${horaCaixa(m.hora)}</div></div>
    <div class="historico-corr lista-rolagem">
      ${m.correcoes.map((c) => `<div class="pequeno"><b>${horaCaixa(c.em)} · corrigido por ${c.por}</b>${mudancas(c).map((t) => `<div>${t}</div>`).join("")}<div class="fraco">Motivo: “${c.motivo}”</div></div>`).join("")}
    </div>
    <button class="btn btn--contorno btn--bloco" data-fechar>Fechar</button>`, () => {});
}

/* Pedidos (entrega, retirada, balcão) e mesas que ainda não foram encerrados. Com algum, o caixa não fecha:
   mostra a lista com "Ver" para finalizar ou cancelar cada um. Devolve true se travou. */
function janelaPendentesDoCaixa() {
  const STATUS = { novo: "Novo, aguardando aceite", preparo: "Em preparo", pronto: "Pronto, aguardando finalização", rota: "Em rota com o motoboy" };
  const pedidos = Fomito.pedidos.lista().filter((p) => STATUS[p.status]).sort((a, b) => a.criadoEm - b.criadoEm);
  const mesas = Fomito.comandas.abertas();
  if (!pedidos.length && !mesas.length) return false;
  const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const qtd = pedidos.length + mesas.length;
  janelaCaixa("Fechar caixa", `
    <div class="aviso aviso--bolsas">${icone("info", "ic--sm")}<span><b>${qtd > 1 ? `Ainda há ${qtd} pedidos em aberto.` : "Ainda há 1 pedido em aberto."}</b> O caixa só pode ser fechado quando todos os pedidos estiverem finalizados ou cancelados e não houver mesas abertas. Assim, nenhum valor recebido fica fora da conferência.</span></div>
    <div class="pilha lista-rolagem gap-8">
      ${pedidos.map((p) => `<div class="pendente-linha"><div class="pilha gap-2 flex-1 min-0"><span class="forte">#${p.num} · ${esc(nomeDoCliente(p))}</span><span>${seloDoPedido(p)}</span><span class="pequeno fraco">${STATUS[p.status]} · ${idadePedido(p)} · ${moeda(p.total)}</span></div><button class="btn btn--primario btn--sm" data-pendente-pedido="${p.num}">Ver</button></div>`).join("")}
      ${mesas.map((m) => `<div class="pendente-linha"><div class="pilha gap-2 flex-1 min-0"><span class="forte">${Fomito.comandas.mesaTexto(m.mesa)}${m.nome ? ` · ${esc(m.nome)}` : ""}</span><span>${seloTipo("local")}</span><span class="pequeno fraco">Mesa aberta, conta pendente de fechamento · ${moeda(m.total)}</span></div><button class="btn btn--primario btn--sm" data-pendente-mesa="${m.mesa}">Ver</button></div>`).join("")}
    </div>
    <button class="btn btn--primario btn--bloco" disabled>${icone("cadeado", "ic--sm")} Fechar caixa</button>`, () => false)
    .addEventListener("click", (e) => {
      const ped = e.target.closest("[data-pendente-pedido]");
      const mesa = e.target.closest("[data-pendente-mesa]");
      if (!ped && !mesa) return;
      e.target.closest(".sobreposicao").remove();
      if (ped) abrirPedido(Number(ped.dataset.pendentePedido));
      else abrirComandaPainel(Number(mesa.dataset.pendenteMesa));
    });
  return true;
}

/* Refazer a divisão de uma comanda paga (ex.: dividiram por 3, mas eram 4). Só pelo caixa, com motivo. */
async function janelaRedividir(numero) {
  const movs = (await carregarPagamentosDia()).filter((m) => m.tipo === "comanda" && m.comanda === numero && !m.desfeita);
  const total = movs.reduce((s, m) => s + m.valor, 0);
  const atual = movs[0]?.divisao || movs.length;
  const r = await Fomito.dialogo({
    titulo: `Refazer a divisão · comanda #${numero}`,
    texto: `Total de <b>${moeda(total)}</b>, dividido hoje por <b>${atual}</b>: ${movs.map((m) => `${escDia(Fomito.nomeForma(m.forma))} ${moeda(m.valor)}`).join(" · ")}. Cada pagamento passa a ter o novo valor da parte; cada pessoa incluída na divisão gera um novo pagamento.${movs.some((m) => m.forma === "convenio") ? " A parte do convênio fica como está: o resto é dividido entre as outras pessoas." : ""}`, // lote 10c
    campos: [
      { id: "pessoas", rotulo: "Número de pessoas", valor: String(atual + 1), tipo: "inteiro", obrigatorio: true, max: 2,
        validar: (v) => (Number(v) >= movs.length ? null : `Informe no mínimo ${movs.length} (já existe${movs.length > 1 ? "m" : ""} ${movs.length} pagamento${movs.length > 1 ? "s" : ""}).`) },
      { id: "forma", rotulo: "Forma de pagamento das novas pessoas", tipo: "select", valor: "pix", opcoes: Fomito.formasDoCanal("mesa").map((f) => [f.id, f.nome]) }, // lote 8: as formas da mesa no cadastro
      { id: "motivo", rotulo: "Motivo", obrigatorio: true, placeholder: "Ex.: mais uma pessoa entrou na divisão", max: 200 },
    ],
    confirmar: "Refazer a divisão",
  });
  if (!r) return;
  const feito = await Fomito.acao("POST", "/caixa/redividir", { comanda: numero, pessoas: Number(r.pessoas), forma: r.forma, motivo: r.motivo });
  renderTelasCaixa();
  toast(`Comanda #${numero} dividida por ${feito.divisao}: ${feito.valores.map(moeda).join(" + ")}`, "check");
}

/* ---------- 3. CLIQUES ---------- */
document.addEventListener("click", (e) => {
  if (!e.target.closest?.('[data-secao="caixa"].secao, [data-secao="fechamentos"].secao, [data-secao="frente"].secao')) return;
  /* Atalhos entre as páginas: Caixas ⇄ Histórico de fechamentos (a lista, não um dia aberto antes) */
  const ir = e.target.closest("[data-ir-secao]");
  if (ir) {
    if (ir.dataset.irSecao === "fechamentos") { diaCaixa = null; fech.sessoes = null; }
    abrirSecao(ir.dataset.irSecao);
    return window.scrollTo({ top: 0 });
  }
  /* Página Caixas: cada linha */
  const movCaixa = e.target.closest("[data-mov-caixa]");
  if (movCaixa) return verMovimentacoesDoCaixa(Number(movCaixa.dataset.movCaixa));
  const editarCaixa = e.target.closest("[data-editar-caixa]");
  if (editarCaixa) return editarCaixaPelaPagina(Number(editarCaixa.dataset.editarCaixa));
  /* Página de um dia anterior */
  const dia = e.target.closest("[data-ver-dia]");
  if (dia) return abrirDia(Number(dia.dataset.verDia));
  if (e.target.closest("[data-voltar-caixa]")) { diaCaixa = null; renderFechamentos(); return window.scrollTo({ top: 0 }); }
  const filtroD = e.target.closest("[data-filtro-dia]");
  if (filtroD) { filtroDia = filtroD.dataset.filtroDia; return renderFechamentos(); }
  const pedidoDia = e.target.closest("[data-dia-pedido]");
  if (pedidoDia && diaCaixa?.dados) return abrirPedido(null, diaCaixa.dados.pedidos.find((p) => p.num === Number(pedidoDia.dataset.diaPedido)));
  const comandaDia = e.target.closest("[data-dia-comanda], [data-dia-comanda-mesa]");
  if (comandaDia && diaCaixa?.dados) {
    const [mesa, aberta] = (comandaDia.dataset.diaComandaMesa || "").split("|").map(Number);
    const c = diaCaixa.dados.comandas.find((x) => (comandaDia.dataset.diaComanda ? x.numero === Number(comandaDia.dataset.diaComanda) : x.mesa === mesa && x.abertaEm === aberta));
    return c && abrirComandaFechada(c.numero, c, diaCaixa.dados.caixa.movimentos);
  }
  if (e.target.closest("[data-abrir-caixa]")) return janelaAbrir();
  const abrirUm = e.target.closest("[data-abrir-um]");
  if (abrirUm) return janelaAbrir(Number(abrirUm.dataset.abrirUm));
  const fecharUm = e.target.closest("[data-fechar-um]");
  if (fecharUm) return janelaFechar(Number(fecharUm.dataset.fecharUm));
});

/* Lembra quais cartões de movimentação estão abertos (a tela se atualiza sozinha) */
document.addEventListener("toggle", (e) => {
  const d = e.target;
  if (!d.matches?.("details.mov")) return;
  if (d.open) abertosCaixa.add(d.dataset.mov); else abertosCaixa.delete(d.dataset.mov);
}, true);
