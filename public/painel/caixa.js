/* ==========================================================================
   FOMITO · PAINEL › CAIXA
   --------------------------------------------------------------------------
   Carregado antes do painel.js. Usa compartilhado/js/caixa.js.
     1. Página Caixas (os caixas em lista), Histórico de fechamentos e Frente de caixa (provisória)
     2. Janelas: abrir caixas, passar dinheiro, entrada ou saída, venda rápida, corrigir, fechar um caixa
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
  const curtas = { dinheiro: "Dinheiro", pix: "Pix", credito: "Crédito", debito: "Débito" };
  const valor = (v) => (v == null ? "-" : moeda(v));
  const linhas = [];
  if (c.antes.forma !== c.depois.forma) linhas.push(`Forma: <s>${curtas[c.antes.forma] || "-"}</s> → <b>${curtas[c.depois.forma] || "-"}</b>`);
  if (c.antes.valor !== c.depois.valor) linhas.push(`Valor: <s>${valor(c.antes.valor)}</s> → <b>${valor(c.depois.valor)}</b>`);
  if (c.antes.recebido !== c.depois.recebido) linhas.push(`Valor recebido: <s>${valor(c.antes.recebido)}</s> → <b>${valor(c.depois.recebido)}</b>`);
  if (c.antes.troco !== c.depois.troco) linhas.push(`Troco: <s>${valor(c.antes.troco)}</s> → <b>${valor(c.depois.troco)}</b>`);
  if (c.antes.ref !== c.depois.ref) linhas.push(`Descrição: <s>${c.antes.ref}</s> → <b>${c.depois.ref}</b>`);
  if (c.depois.caixaNome && c.antes.caixaNome !== c.depois.caixaNome) linhas.push(`Caixa: <s>${escDia(c.antes.caixaNome || "-")}</s> → <b>${escDia(c.depois.caixaNome)}</b>`);
  return linhas;
}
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
  /* A lista com os filtros, os números do topo e a trava do mês ficam no fechamentos.js */
  secao.innerHTML = `<button class="link link-voltar" data-ir-secao="caixa">‹ Caixas</button>${paginaFechamentos()}`;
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
const ICONE_FORMA = { dinheiro: "dinheiro", pix: "pix", credito: "cartao", debito: "cartao", convenio: "conta" };
const CURTAS = { dinheiro: "Dinheiro", pix: "Pix", credito: "Crédito", debito: "Débito", convenio: "Convênio" };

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
const blocoMaquininha = (esp, prefixo, titulo) => `
  <div class="conferir-bloco">
    <div class="entre"><span class="conferir-bloco__titulo">${icone("cartao", "ic--sm")} ${titulo}</span><span class="pequeno suave">esperado ${moeda(esp.credito + esp.debito)}</span></div>
    <div class="duas-entradas">
      <div class="campo"><label for="${prefixo}Credito">Crédito no extrato <span class="fraco">(esperado ${moeda(esp.credito)})</span></label><div class="campo-moeda"><span>R$</span><input id="${prefixo}Credito" class="input" inputmode="decimal" placeholder="0,00"></div></div>
      <div class="campo"><label for="${prefixo}Debito">Débito no extrato <span class="fraco">(esperado ${moeda(esp.debito)})</span></label><div class="campo-moeda"><span>R$</span><input id="${prefixo}Debito" class="input" inputmode="decimal" placeholder="0,00"></div></div>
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
  balcao: { nome: "Balcão", icone: "loja", cor: "azul" },
  sangria: { nome: "Saída da gaveta", icone: "menos", cor: "vermelho" },
  suprimento: { nome: "Entrada na gaveta", icone: "mais", cor: "verde" },
  convenio: { nome: "Convênio recebido", icone: "conta", cor: "verde" },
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
    const redivisao = g.tipo === "comanda" && (l.qtd > 1 || l.novos);
    return `<div class="mov__aviso">${icone("editar", "ic--sm")}<span><b>${redivisao ? `Divisão refeita${l.novos ? ` (+${l.novos} pessoa${l.novos > 1 ? "s" : ""})` : ""}` : "Pagamento corrigido"}</b> por ${l.por} às ${horaCaixa(l.em)}<br><span class="fraco">“${l.motivo}”</span></span></div>`;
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
      <span class="pilha" style="gap:1px;min-width:0">
        <span><b>${escDia(titulo)}</b>${detalhe ? ` <span class="fraco">${escDia(detalhe)}</span>` : ""}</span>
        <span class="pequeno">${base} · ${CURTAS[m.forma] || m.forma} · ${escDia(m.por)} às ${horaCaixa(m.hora)}</span>
        <span class="pequeno fraco">“${escDia(a.motivo)}”</span>
      </span>
      <strong class="num ${a.diferenca < 0 ? "texto-desconto" : "texto-amais"}">${a.diferenca < 0 ? "−" : "+"} ${moeda(Math.abs(a.diferenca))}</strong>
    </div>`;
}
const totaisAjuste = (lista) => ({
  descontos: lista.filter((m) => m.ajuste.diferenca < 0).reduce((s, m) => s - m.ajuste.diferenca, 0),
  acrescimos: lista.filter((m) => m.ajuste.diferenca > 0).reduce((s, m) => s + m.ajuste.diferenca, 0),
});
const tagsAjuste = ({ descontos, acrescimos }) => `${descontos ? `<span class="tag tag--vermelho">Descontos ${moeda(descontos)}</span>` : ""}${acrescimos ? `<span class="tag tag--verde">Acréscimos ${moeda(acrescimos)}</span>` : ""}`;
function blocoAjustes(cx) {
  const lista = movsComAjuste(cx);
  if (!lista.length) return "";
  return `
    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>Descontos e acréscimos</h3><span class="pequeno suave">Valores recebidos abaixo ou acima do total, com o motivo informado por quem recebeu. O caixa e as bolsas já consideram o valor cobrado.</span></div><span class="linha" style="gap:6px;flex-wrap:wrap">${tagsAjuste(totaisAjuste(lista))}</span></div>
      <div class="ajustes-lista">${lista.map(linhaAjuste).join("")}</div>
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
  const m0 = g.movs[0];
  const gaveta = g.tipo === "sangria" || g.tipo === "suprimento";
  const [titulo, detalhe] = gaveta ? [t.nome, m0.ref] : String(m0.ref).split(" · ");
  const divisao = g.tipo === "comanda" ? Math.max(g.movs[0].divisao || 1, g.movs.length) : 0;
  const aberto = abertosCaixa.has(g.chave);
  const sub = [horaCaixa(g.hora), m0.por, g.movs.length > 1 ? `${g.movs.length} pagamentos` : (gaveta ? "" : CURTAS[m0.forma]), divisao > 1 ? `dividida em ${divisao}` : ""].filter(Boolean).join(" · ");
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
        ${g.desfeita ? `<div class="mov__aviso">${icone("fechar", "ic--sm")}<span><b>${m0.desfeita.estorno ? "Pagamento estornado" : "Venda desfeita"}</b> por ${escDia(m0.desfeita.por)} às ${horaCaixa(m0.desfeita.em)}<br><span class="fraco">“${escDia(m0.desfeita.motivo)}”</span></span></div>` : ""}
        ${avisoAjuste(g)}
        ${avisoCorrecao(g)}
        ${g.movs.map((m, i) => `
          <div class="mov-pag">
            <span class="mov-pag__forma">${icone(gaveta ? "dinheiro" : ICONE_FORMA[m.forma], "ic--sm")}</span>
            <span class="mov-pag__texto">
              <span class="forte">${g.movs.length > 1 ? `${g.tipo === "comanda" ? "Pessoa" : "Pagamento"} ${i + 1} · ` : ""}${gaveta ? "Dinheiro" : Fomito.caixa.FORMAS_TODAS[m.forma]}${m.forma === "convenio" && m.cliente ? ` · ${m.cliente}` : ""}</span>
              <span class="pequeno fraco">${m.forma === "dinheiro" && !gaveta ? `Recebido ${moeda(m.recebido ?? m.valor)} · troco ${moeda(m.troco || 0)} · ` : ""}${horaCaixa(m.hora)} · ${m.por}${m.caixaNome ? ` · ${icone("dinheiro", "ic--sm")} ${escDia(m.caixaNome)}` : ""}</span>
            </span>
            <span class="num forte">${moeda(m.valor)}</span>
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
    const alvo = c.movimento.comanda ? `c${c.movimento.comanda}` : c.movimento.id;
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
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>Registro de correções</h3><span class="pequeno suave">Responsável, alteração e motivo de cada correção. Este registro não pode ser apagado.</span></div><span class="tag tag--amarelo">${lotes.length} ${lotes.length > 1 ? "correções" : "correção"}</span></div>
      <div class="corr-lista">
        ${lotes.map((l) => {
          const m = l.itens[0].movimento;
          const redivisao = l.itens.length > 1 || l.itens.some((c) => c.antes.forma == null && c.antes.valor == null);
          const alvo = String(m.ref).replace(" · ", " · ");
          return `
            <div class="corr">
              <span class="avatar-mini">${iniciaisCaixa(l.por)}</span>
              <div class="corr__corpo">
                <div class="entre" style="align-items:flex-start;gap:8px"><span><b>${l.por}</b> ${redivisao ? "refez a divisão de" : "corrigiu"} <b>${alvo}</b></span><span class="pequeno fraco num" style="white-space:nowrap">${horaCaixa(l.em)}</span></div>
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
        <div class="pilha" style="gap:0;flex:1;min-width:0"><span class="forte">${escDia(nome)}</span><span class="pequeno fraco">${qtdBolsa(tipo, b)} ${t.unidade[qtdBolsa(tipo, b) === 1 ? 0 : 1]}</span></div>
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
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>${t.titulo}</h3><span class="pequeno suave">Valores levados e devolvidos por cada um, com a conferência da bolsa.</span></div></div>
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
        tipo: entrega ? "entrega" : "balcao", tipoNome: entrega ? "Entrega" : p.retirada ? "Retirada" : "Balcão",
        quem: p.cliente || "-", sub: entrega && p.motoboy ? `com ${p.motoboy}` : p.retiradoPor ? `entregue por ${p.retiradoPor}` : "",
        itens: (p.itens || []).map((i) => `${i[1]}× ${i[5] || Fomito.produto(i[0])?.nome || "Item"}`),
        forma: forma ? (CURTAS[forma] || Fomito.formaPag(forma)?.nome || forma) : "-",
        cancelado: p.status === "cancelado", status: tagStatus(p.status), total: p.status === "cancelado" ? 0 : p.ajusteValor?.cobrado ?? (Number(p.total) || 0), totalOriginal: Number(p.total) || 0, ajuste: p.ajusteValor || null,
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
    <div class="card painel-card dia-carregando">${voltar}<p class="suave">${diaCaixa.erro ? escDia(diaCaixa.erro) : "Carregando o fechamento…"}</p></div>`;
  const { caixa: f0, pedidos, comandas } = diaCaixa.dados;
  const r = Fomito.contasCaixa.resumo(f0);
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
  const cartaoNovo = sessoesDia.reduce((t, s) => t + (s.credito || 0) + (s.debito || 0), 0) / 100;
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
  const somaTipo = (tipos) => f.movimentos.filter((m) => tipos.includes(m.tipo)).reduce((s, m) => s + m.valor, 0);
  const contaTipo = (tipos) => new Set(f.movimentos.filter((m) => tipos.includes(m.tipo)).map((m) => m.comanda || m.pedido || m.id)).size;
  const vendas = vendasDoDia(diaCaixa.dados);
  const cancelados = vendas.filter((v) => v.cancelado);
  const filtros = { todos: () => true, entrega: (v) => v.tipo === "entrega" && !v.cancelado, balcao: (v) => v.tipo === "balcao" && !v.cancelado, comanda: (v) => v.tipo === "comanda" && !v.cancelado, cancelados: (v) => v.cancelado };
  if (!filtros[filtroDia]) filtroDia = "todos";
  const lista = vendas.filter(filtros[filtroDia]);
  const nomesFiltro = [["todos", "Todos"], ["entrega", "Entregas"], ["balcao", "Balcão e retirada"], ["comanda", "Mesas"], ["cancelados", "Cancelados"]].filter(([id]) => id === "todos" || vendas.some(filtros[id]));
  const grupos = gruposMovimentos(f.movimentos, f);
  const correcoes = Fomito.caixa.correcoes(f);

  return `
    <div class="card dia-topo">
      <div class="dia-topo__linha">${voltar}<span class="tag tag--cinza">${icone("cadeado", "ic--sm")} ${novos ? "Dia fechado" : "Caixa fechado"}</span></div>
      <div class="dia-topo__titulo">
        <div class="pilha" style="gap:4px;min-width:0">
          <span class="dia-topo__sobre">${novos ? "Dia da loja · cada caixa fechado separadamente" : "Fechamento do caixa"}</span>
          <h2 class="dia-topo__dia">${diaLongo(f.abertoEm)}${f.dias?.length > 1 ? ` <span class="dia-topo__juntos">a ${diaLongo(f.fechadoEm).toLowerCase()}</span>` : ""}</h2>
          ${f.dias?.length > 1 ? `<span class="linha" style="gap:6px">${tagDiasJuntos(f)}<span class="pequeno suave">O caixa de um dia não foi fechado e foi unido ao do dia seguinte: os dias ${diasDoCaixa(f)} foram fechados em uma única conferência.</span></span>` : ""}
          <span class="pequeno suave">Aberto às ${horaCaixa(f.abertoEm)} por ${escDia(f.por || "-")} · fechado às ${horaCaixa(f.fechadoEm)} por ${escDia(f.fechadoPor || "-")}${f.fechadoEm - f.abertoEm >= 60000 ? ` · ${duracaoDia(f.abertoEm, f.fechadoEm)} de caixa` : ""}</span>
        </div>
        <div class="dia-topo__resultado ${gavetaOk && okMaq ? "dia-topo__resultado--ok" : "dia-topo__resultado--dif"}">
          <span class="pequeno">Resultado do fechamento</span>
          <strong>${okDinheiro && okMaq ? "Sem diferenças" : gavetaOk && okMaq ? "Conferido com ajuste" : "Fechado com diferença"}</strong>
          <span class="linha" style="gap:6px;flex-wrap:wrap">${tagsResultado}</span>
        </div>
      </div>
      ${f.obs ? `<div class="dia-obs">${icone("info", "ic--sm")}<span><b>Observação do fechamento:</b> “${escDia(f.obs)}”</span></div>` : ""}
      ${sg?.revisoes?.length ? `<div class="dia-obs">${icone("editar", "ic--sm")}<span><b>Diferença revisada depois do fechamento</b> (${sg.revisoes.length} ${sg.revisoes.length > 1 ? "vezes" : "vez"}): no fechamento foram contados ${moedaFech(sg.contadoOriginal)}. Veja as versões em Caixas do dia.</span></div>` : ""}
    </div>

    ${cartaoSessoesDia(novos ? sessoesDia : sg)}

    ${novos ? `
    <div class="kpis kpis--caixa">
      <div class="card kpi"><div class="kpi__rotulo">Total de vendas${icone("moeda")}</div><div class="kpi__valor">${moeda(r.vendas)}</div><span class="variacao">todas as formas · ${r.qtdVendas} pagamentos · ticket ${moeda(ticket)}</span>${r.ajustes.descontos ? `<span class="variacao kpi__desconto">já com ${moeda(r.ajustes.descontos)} de desconto</span>` : ""}${r.rapidas.qtd ? `<span class="variacao kpi__rapidas">+ vendas rápidas ${moeda(r.rapidas.total)} à parte</span>` : ""}</div>
      <div class="card kpi kpi--destaque"><div class="kpi__rotulo">Dinheiro nos caixas${icone("dinheiro")}</div><div class="kpi__valor">${moeda(f.contado)}</div><span class="variacao">contado em ${sessoesDia.length} ${sessoesDia.length === 1 ? "caixa" : "caixas"} · esperado ${moeda(esperado)}</span></div>
      <div class="card kpi kpi--destaque"><div class="kpi__rotulo">Cartão${icone("cartao")}</div><div class="kpi__valor">${moeda(cartaoNovo)}</div><span class="variacao">${cartaoNovo ? `extrato conferido ${moeda(extratoNovo)}` : "nenhum cartão"}</span></div>
      <div class="card kpi"><div class="kpi__rotulo">Pix${icone("pix")}</div><div class="kpi__valor">${moeda(pix)}</div><span class="variacao">creditado na conta · apenas registro</span></div>
    </div>` : `
    <div class="kpis kpis--caixa">
      <div class="card kpi"><div class="kpi__rotulo">Total de vendas${icone("moeda")}</div><div class="kpi__valor">${moeda(r.vendas)}</div><span class="variacao">todas as formas · ${r.qtdVendas} pagamentos · ticket ${moeda(ticket)}</span>${r.ajustes.descontos ? `<span class="variacao kpi__desconto">já com ${moeda(r.ajustes.descontos)} de desconto</span>` : ""}${r.rapidas.qtd ? `<span class="variacao kpi__rapidas">+ vendas rápidas ${moeda(r.rapidas.total)} à parte</span>` : ""}</div>
      <div class="card kpi kpi--destaque"><div class="kpi__rotulo">Dinheiro na gaveta${icone("dinheiro")}</div><div class="kpi__valor">${moeda(f.contado)}</div><span class="variacao">contado · esperado ${moeda(esperado)}</span></div>
      <div class="card kpi kpi--destaque"><div class="kpi__rotulo">Maquininha do caixa${icone("cartao")}</div><div class="kpi__valor">${cartao ? moeda(maqContado) : "—"}</div><span class="variacao">${cartao ? `extrato · esperado ${moeda(maqEsperado)}` : `não conferida · esperado ${moeda(maqEsperado)}`}</span></div>
      <div class="card kpi"><div class="kpi__rotulo">Nas bolsas${icone("entrega")}</div><div class="kpi__valor">${moeda(dinheiroBolsas + cartoesBolsas)}</div><span class="variacao">dinheiro ${moeda(dinheiroBolsas)} · maquininhas ${moeda(cartoesBolsas)}</span></div>
      <div class="card kpi"><div class="kpi__rotulo">Pix${icone("pix")}</div><div class="kpi__valor">${moeda(pix)}</div><span class="variacao">creditado na conta · apenas registro</span></div>
    </div>`}

    <div class="grade-caixa">
      ${novos ? "" : `      <div class="card painel-card">
        <div class="pilha" style="gap:2px"><h3>Conferência do caixa</h3><span class="pequeno suave">Composição dos valores calculados pelo sistema e do valor contado.</span></div>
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
            ${linhaConta(`Mesas <span class="fraco">(${contaTipo(["comanda"])})</span>`, moeda(somaTipo(["comanda"])))}
            ${linhaConta(`Balcão e retirada <span class="fraco">(${contaTipo(["balcao"])})</span>`, moeda(somaTipo(["balcao"])))}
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
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>Pedidos e mesas do dia</h3><span class="pequeno suave">${lista.length} de ${vendas.length} · toque para ver os detalhes</span></div></div>
      <nav class="filtros">${nomesFiltro.map(([id, nome]) => `<button class="filtro ${filtroDia === id ? "ativo" : ""}" data-filtro-dia="${id}">${nome} <small>${vendas.filter(filtros[id]).length}</small></button>`).join("")}</nav>
      <div class="tabela-rolagem">
        <table class="tabela tabela--dia">
          <thead><tr><th>Nº</th><th>Hora</th><th>Tipo</th><th>Cliente</th><th>Itens</th><th>Pagamento</th><th>Situação</th><th class="dir">Total</th></tr></thead>
          <tbody>
            ${lista.map((v) => `
              <tr class="linha-clicavel ${v.cancelado ? "linha-cancelada" : ""}" ${v.attr} title="Ver o detalhe">
                <td class="num forte">${v.num}</td>
                <td class="num suave">${horaCaixa(v.hora)}</td>
                <td><span class="tipo-dia tipo-dia--${v.tipo}">${icone(v.tipo === "entrega" ? "entrega" : v.tipo === "comanda" ? "mesa" : "loja", "ic--sm")} ${escDia(v.tipoNome)}</span></td>
                <td><span class="forte">${escDia(v.quem)}</span>${v.sub ? `<br><span class="pequeno fraco">${escDia(v.sub)}</span>` : ""}</td>
                <td class="pequeno dia-itens">${escDia(v.itens.slice(0, 3).join(", "))}${v.itens.length > 3 ? ` <span class="fraco">+${v.itens.length - 3}</span>` : ""}${v.tirados ? `<br><span class="tag tag--amarelo">${v.tirados} ${v.tirados > 1 ? "itens removidos" : "item removido"}</span>` : ""}</td>
                <td class="pequeno">${escDia(v.forma)}</td>
                <td>${v.status}</td>
                <td class="dir num forte">${v.cancelado ? `<s class="fraco">${moeda(v.totalOriginal)}</s>` : moeda(v.total)}${!v.cancelado && v.ajuste ? `<br><span class="pequeno ${v.ajuste.diferenca < 0 ? "texto-desconto" : "texto-amais"}">${v.ajuste.diferenca < 0 ? "desconto" : "acréscimo"} ${moeda(Math.abs(v.ajuste.diferenca))}</span>` : ""}</td>
              </tr>`).join("") || `<tr><td colspan="8" class="suave" style="text-align:center;padding:24px">Nenhum registro neste filtro.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>Movimentações do caixa</h3><span class="pequeno suave">${grupos.length} · pagamentos com valor recebido e troco, e entradas e saídas da gaveta</span></div></div>
      <div class="movs">${grupos.map((g) => cartaoMovimento(g)).join("") || `<div class="suave pequeno" style="text-align:center;padding:24px">Nenhuma movimentação.</div>`}</div>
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
        <div class="pilha" style="gap:2px"><h3>Vendas rápidas</h3><span class="pequeno suave">Balas, chicletes, refrigerantes e outros itens fora do cardápio de lanches. Entram no caixa, mas ficam separadas do total de vendas.</span></div>
      </div>
        <div class="rapidas__resumo">
          <div class="rapidas__total"><span class="pequeno suave">Total</span><strong class="num">${moeda(q.total)}</strong><span class="pequeno fraco">${q.qtd} ${q.qtd === 1 ? "venda" : "vendas"}${q.desfeitas ? ` · ${q.desfeitas} desfeita${q.desfeitas > 1 ? "s" : ""}` : ""}</span></div>
          ${["dinheiro", "pix", "credito", "debito"].map((f) => `<div class="rapidas__forma ${q.porForma[f] ? "" : "rapidas__forma--zero"}"><span class="pequeno suave">${icone(ICONE_FORMA[f], "ic--sm")} ${CURTAS[f]}</span><strong class="num">${moeda(q.porForma[f])}</strong><span class="pequeno fraco">${f === "dinheiro" ? "na gaveta" : f === "pix" ? "apenas registro" : "na maquininha"}</span></div>`).join("")}
        </div>
        <div class="tabela-rolagem">
          <table class="tabela tabela--rapidas">
            <thead><tr><th>Hora</th><th>Descrição</th><th>Pagamento</th><th>Lançado por</th><th class="dir">Valor</th></tr></thead>
            <tbody>
              ${lista.map((m) => `
                <tr class="${m.desfeita ? "linha-cancelada" : ""}">
                  <td class="num suave">${horaCaixa(m.hora)}</td>
                  <td><span class="forte">${escDia(m.descricao)}</span>${m.correcoes?.length ? ` <span class="tag tag--amarelo">Corrigida</span>` : ""}${m.desfeita ? ` <span class="tag tag--cinza">Desfeita</span><br><span class="pequeno fraco">“${escDia(m.desfeita.motivo)}” · ${escDia(m.desfeita.por)}</span>` : ""}</td>
                  <td class="pequeno"><span class="linha" style="gap:6px">${icone(ICONE_FORMA[m.forma], "ic--sm")} ${CURTAS[m.forma]}</span>${m.forma === "dinheiro" && m.recebido ? `<span class="fraco">recebido ${moeda(m.recebido)} · troco ${moeda(m.troco || 0)}</span>` : ""}</td>
                  <td class="suave">${escDia(m.por)}</td>
                  <td class="dir num forte">${m.desfeita ? `<s class="fraco">${moeda(m.valor)}</s>` : moeda(m.valor)}</td>
                </tr>`).join("")}
            </tbody>
          </table>
        </div>
    </div>`;
}

const SUGESTOES_RAPIDA = ["Bala", "Chiclete", "Pirulito", "Chocolate", "Doce", "Refrigerante", "Água", "Suco"];

function janelaVendaRapida() {
  const turno = Fomito.turno.situacao();
  if (turno.caixa === "atrasado") return toast("Este caixa é de outro dia. Feche-o ou una-o ao de hoje para registrar vendas rápidas.", "info");
  const r = { forma: "dinheiro", valor: "", recebido: "", itens: {}, descManual: false, valorManual: false, caixa: null };
  /* Em qual caixa entra (caixas do restaurante): o da pessoa já vem marcado */
  const CR = Fomito.caixasReceber;
  r.caixa = CR.acertar(null, r.forma, usuarioLogado.nome);
  const blocoCaixa = () => CR.html(r.forma, usuarioLogado.nome, r.caixa);
  const icones = { dinheiro: "dinheiro", pix: "pix", credito: "cartao", debito: "cartao" };
  /* Produtos de revenda do estoque (ajuste 80): escolhidos na lista com busca; saem do estoque ao lançar */
  const revenda = estItens().filter((i) => i.tipo === "revenda");
  const escolhidos = () => Object.entries(r.itens).filter(([, q]) => q > 0).map(([id, q]) => ({ it: estItem(id), q })).filter((x) => x.it);
  const blocoEstoque = () => {
    const lista = escolhidos();
    return `
      <select class="input" id="rapidaAdd" aria-label="Produto do estoque"><option value="">${lista.length ? "Adicionar outro produto" : "Escolher produto do estoque"}</option>${revenda.map((i) => `<option value="${i.id}">${estEsc(i.nome)} · ${i.precoVenda != null ? moeda(i.precoVenda) : "sem preço"} · estoque ${qtdTexto(i.atual, i.unidade)}</option>`).join("")}</select>
      ${lista.length ? `<div class="rapida-itens">${lista.map(({ it, q }) => `
        <div class="rapida-item rapida-item--ativo">
          <span class="rapida-item__nome"><span class="forte corta">${estEsc(it.nome)}</span><span class="pequeno fraco">${it.precoVenda != null ? `${moeda(it.precoVenda)} cada` : "sem preço cadastrado"} · estoque ${qtdTexto(it.atual, it.unidade)}</span></span>
          <span class="rapida-item__qtd"><button type="button" class="btn-icone btn-icone--sm" data-rapida-menos="${it.id}" aria-label="Diminuir quantidade">${icone("menos", "ic--sm")}</button><b>${q}</b><button type="button" class="btn-icone btn-icone--sm" data-rapida-mais="${it.id}" aria-label="Aumentar quantidade">${icone("mais", "ic--sm")}</button></span>
        </div>`).join("")}</div>` : ""}`;
  };
  /* Descrição e valor saem dos produtos escolhidos (dá para mudar à mão depois) */
  const preencherDosItens = (c) => {
    const lista = escolhidos();
    if (!r.descManual) $("#rapidaDesc", c).value = lista.map(({ it, q }) => `${q}x ${it.nome}`).join(", ");
    if (!r.valorManual && lista.length && lista.every(({ it }) => it.precoVenda != null)) {
      const v = lista.reduce((s, { it, q }) => s + it.precoVenda * q, 0);
      r.valor = v.toFixed(2).replace(".", ",");
      $("#rapidaValor", c).value = r.valor;
      const t = $("#rapidaTroco", c);
      if (t) t.innerHTML = trocoHtml();
    }
  };
  const blocoForma = () => `
    <div class="formas-painel">
      ${Object.entries(Fomito.caixa.FORMAS).map(([id, nome]) => `<button type="button" class="opcao ${r.forma === id ? "ativa" : ""}" data-forma-rapida="${id}"><span class="opcao__icone">${icone(icones[id], "ic--sm")}</span><span class="opcao__titulo pequeno">${nome}</span></button>`).join("")}
    </div>`;
  const blocoTroco = () => {
    if (r.forma !== "dinheiro") return `<p class="pequeno fraco">${r.forma === "pix" ? "O Pix é creditado diretamente na conta e fica apenas como registro." : "Entra na conferência da maquininha do caixa escolhido."}</p>`;
    return `
      <div class="campo"><label for="rapidaRecebido">Valor recebido do cliente <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="rapidaRecebido" class="input" inputmode="decimal" placeholder="0,00" value="${r.recebido}"></div></div>
      <div id="rapidaTroco">${trocoHtml()}</div>`;
  };
  const trocoHtml = () => {
    const valor = formatoDinheiro(r.valor), deu = formatoDinheiro(r.recebido);
    if (r.recebido === "" || !valor) return "";
    return deu < valor ? `<div class="diferenca diferenca--falta"><span>Faltam</span><strong>${moeda(valor - deu)}</strong></div>` : `<div class="diferenca diferenca--ok"><span>Troco</span><strong>${moeda(deu - valor)}</strong></div>`;
  };
  const camada = janelaCaixa("Venda rápida", `
    <p class="suave pequeno">Para itens fora do cardápio de lanches, como balas, chicletes ou refrigerantes. O valor entra no caixa escolhido e aparece separado no fechamento.</p>
    ${revenda.length ? `<div class="campo"><span class="rotulo-campo">Do estoque <span class="fraco">(baixa automática)</span></span><div id="rapidaEstoque" class="pilha" style="gap:8px">${blocoEstoque()}</div></div>` : ""}
    <div class="campo"><label for="rapidaDesc">Descrição da venda <span class="obrigatorio">*</span></label><input id="rapidaDesc" class="input" maxlength="80" placeholder="Ex.: 2 chicletes e 1 bala" autocomplete="off">
      <div class="sugestoes-rapida">${SUGESTOES_RAPIDA.map((t) => `<button type="button" class="chip-forma" data-sugestao-rapida="${t}">${t}</button>`).join("")}</div>
    </div>
    <div class="campo"><label for="rapidaValor">Valor <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="rapidaValor" class="input" inputmode="decimal" placeholder="0,00"></div></div>
    <div class="campo"><span class="rotulo-campo">Forma de pagamento <span class="obrigatorio">*</span></span><div id="rapidaForma">${blocoForma()}</div></div>
    <div id="rapidaCaixa">${blocoCaixa()}</div>
    <div id="rapidaDinheiro">${blocoTroco()}</div>
    <p class="form-erro" id="erroCaixa" hidden></p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} Registrar venda rápida</button>`,
  async (c) => {
    const erro = (t) => { $("#erroCaixa", c).textContent = t; $("#erroCaixa", c).hidden = false; return false; };
    const descricao = $("#rapidaDesc", c).value.trim();
    const valor = formatoDinheiro(r.valor);
    if (!descricao) return erro("Informe a descrição da venda.");
    if (valor <= 0) return erro("Informe o valor.");
    const semCaixa = CR.problema(r.forma, r.caixa, usuarioLogado.nome);
    if (semCaixa) return erro(semCaixa);
    const corpo = { descricao, valor, forma: r.forma, caixa: r.caixa, itens: escolhidos().map(({ it, q }) => ({ item: it.id, qtd: q })) };
    if (r.forma === "dinheiro") {
      if (r.recebido === "") return erro("Informe o valor recebido em dinheiro.");
      corpo.recebido = formatoDinheiro(r.recebido);
      if (corpo.recebido < valor) return erro("O valor recebido é menor que o valor da venda.");
    }
    try { await Fomito.caixa.vendaRapida(corpo); } catch (err) { return erro(err.message); }
    toast(`Venda rápida registrada: ${descricao} · ${moeda(valor)}`, "doces");
  },
  (c, e) => {
    if (e?.target?.id === "rapidaDesc") r.descManual = true;
    if (e?.target?.id === "rapidaValor") r.valorManual = true;
    r.valor = $("#rapidaValor", c).value;
    if ($("#rapidaRecebido", c)) r.recebido = $("#rapidaRecebido", c).value;
    const t = $("#rapidaTroco", c);
    if (t) t.innerHTML = trocoHtml();
  });
  camada.addEventListener("change", (e) => {
    if (e.target.id !== "rapidaAdd" || !e.target.value) return;
    r.itens[e.target.value] = (r.itens[e.target.value] || 0) + 1;
    $("#rapidaEstoque", camada).innerHTML = blocoEstoque();
    preencherDosItens(camada);
  });
  camada.addEventListener("click", (e) => {
    const passo = e.target.closest("[data-rapida-mais], [data-rapida-menos]");
    if (passo) {
      const id = passo.dataset.rapidaMais || passo.dataset.rapidaMenos;
      r.itens[id] = Math.max(0, (r.itens[id] || 0) + (passo.dataset.rapidaMais ? 1 : -1));
      $("#rapidaEstoque", camada).innerHTML = blocoEstoque();
      return preencherDosItens(camada);
    }
    const sug = e.target.closest("[data-sugestao-rapida]");
    if (sug) {
      const campo = $("#rapidaDesc", camada);
      campo.value = campo.value.trim() ? `${campo.value.trim()}, ${sug.dataset.sugestaoRapida.toLowerCase()}` : sug.dataset.sugestaoRapida;
      return campo.focus();
    }
    const cx = e.target.closest("[data-caixa-receber]");
    if (cx) { r.caixa = Number(cx.dataset.caixaReceber); $("#rapidaCaixa", camada).innerHTML = blocoCaixa(); return; }
    const f = e.target.closest("[data-forma-rapida]");
    if (!f) return;
    r.forma = f.dataset.formaRapida;
    r.caixa = CR.acertar(r.caixa, r.forma, usuarioLogado.nome);
    $("#rapidaCaixa", camada).innerHTML = blocoCaixa();
    $("#rapidaForma", camada).innerHTML = blocoForma();
    $("#rapidaDinheiro", camada).innerHTML = blocoTroco();
    $("#rapidaRecebido", camada)?.focus();
  });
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

/* ---------- Página Caixas: os caixas do restaurante em lista (Etapa 1, 05/12/2026) ----------
   Quem monta os caixas é o restaurante (Configurações › Caixa): um caixa só, um por atendente, por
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
const caixaDoDia = (id) => novoCaixa().caixas.find((k) => k.id === Number(id)) || null;
const dinheiroDe = (k) => k?.saldos?.dinheiro ?? k?.saldo ?? 0;
/* Caixa que pode dar ou receber dinheiro agora: aberto ou que fica sempre aberto (cofre, banco) */
const caixaDisponivel = (k) => !k.controlaSessao || k.aberto;
const nomesQuemUsa = (k) => ((k.usuarios || []).length ? (k.usuarios || []).map(escDia).join(", ") : "todos");
const RECEBE_CURTO = { dinheiro: "dinheiro", cartao: "cartão", pix: "Pix" };
const textoRecebeDia = (k) => ((k.recebe || []).length ? `recebe ${(k.recebe || []).map((f) => RECEBE_CURTO[f]).join(", ").replace(/, ([^,]*)$/, " e $1")}` : "apenas guarda valores");

/* Os dois grupos da lista: o dinheiro (gavetas, bolsas dos entregadores, cofre) e o resto (banco, maquininhas, apps) */
const GRUPOS_CAIXAS = [["Dinheiro · gavetas e bolsas", (k) => k.tipo === "dinheiro_fisico" || k.tipo === "entregador"], ["Contas e maquininhas", (k) => k.tipo !== "dinheiro_fisico" && k.tipo !== "entregador"]];
const ehCaixaDeDinheiro = (k) => GRUPOS_CAIXAS[0][1](k);
/* "07:30" se abriu hoje; "04/12 às 22:10" se abriu em outro dia (dia de ontem ainda aberto ou juntado) */
const desdeCaixa = (ms) => (new Date(ms).toDateString() === new Date().toDateString() ? horaCaixa(ms) : `${new Date(ms).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${horaCaixa(ms)}`);

function situacaoCaixa(k) {
  if (!k.controlaSessao) return `<span class="tag tag--verde">Sempre aberto</span>`;
  if (k.sessao) return `<span class="tag tag--verde">Aberto desde ${desdeCaixa(k.sessao.abertaEm)}</span><span class="pequeno fraco">por ${escDia(k.sessao.abertaPor || "-")}</span>`;
  return `<span class="tag tag--cinza">Fechado</span>`;
}

/* Resumo de hoje: aberto → abertura, entradas e saídas em dinheiro da sessão; fechado → o último fechamento;
   sempre aberto → entradas e saídas do dia em todas as formas (campo "hoje" do servidor) */
function resumoHojeCaixa(k) {
  const s = k.sessao;
  if (!k.controlaSessao) {
    const h = k.hoje || { entradas: 0, saidas: 0 };
    if (!h.entradas && !h.saidas) return `<span class="pequeno fraco">Nenhuma movimentação hoje.</span>`;
    return `<span class="caixas-resumo"><span>Entradas <b class="num valor-entrada">${reaisC(h.entradas)}</b></span><span>Saídas <b class="num valor-saida">${reaisC(h.saidas)}</b></span></span>
      <span class="pequeno fraco">Todas as formas de pagamento</span>`;
  }
  if (s) {
    const cartao = (s.credito || 0) + (s.debito || 0);
    const extras = [cartao ? `Cartão ${reaisC(cartao)}` : "", s.pix ? `Pix ${reaisC(s.pix)}` : "", s.vendas ? `${s.vendas} ${s.vendas === 1 ? "venda" : "vendas"}` : ""].filter(Boolean);
    return `<span class="caixas-resumo" title="Valores em dinheiro desde a abertura"><span>Abertura <b class="num">${reaisC(s.abriuCom)}</b></span><span>Entradas <b class="num valor-entrada">${reaisC(s.entrou)}</b></span><span>Saídas <b class="num valor-saida">${reaisC(s.saiu)}</b></span></span>
      ${extras.length ? `<span class="pequeno fraco">${extras.join(" · ")}</span>` : ""}
      ${s.troco ? `<span class="pequeno fraco">Troco: ${reaisC(s.troco.valor)} recebido de ${escDia(s.troco.deNome || "outro caixa")}</span>` : ""}
      ${s.diferencaAbertura ? `<span class="pequeno fraco">Na abertura: ${s.diferencaAbertura < 0 ? "falta de" : "sobra de"} ${reaisC(Math.abs(s.diferencaAbertura))}${s.motivoAbertura ? ` (${escDia(s.motivoAbertura)})` : ""}</span>` : ""}`;
  }
  const u = k.ultima;
  if (!u) return `<span class="pequeno fraco">Este caixa ainda não foi aberto.</span>`;
  return `<span class="pequeno">Fechado ${diaHoraCurta(u.em)} por ${escDia(u.por || "-")}</span>
    <span class="pequeno fraco">${u.diferenca ? `${u.diferenca < 0 ? "Falta de" : "Sobra de"} ${reaisC(Math.abs(u.diferenca))}` : "Sem diferença"}${u.levou ? ` · ${reaisC(u.levou)} transferidos para ${escDia(u.levouPara || "outro caixa")}` : ""}</span>`;
}

/* Saldo: gavetas e bolsas mostram o dinheiro (cartão e Pix embaixo); a maquininha, o que há "a receber" */
function saldoCaixa(k) {
  const valor = (c, rotulo, extra = "") => `<span class="caixas-saldo__rotulo">${rotulo}</span><b class="num caixas-saldo__valor ${c < 0 ? "valor-saida" : ""}">${reaisC(c)}</b>${extra}`;
  const linhaMenor = (partes) => (partes.length ? `<span class="pequeno fraco num">${partes.map(([f, t]) => `${t} ${reaisC(k.saldos[f])}`).join(" · ")}</span>` : "");
  if (ehCaixaDeDinheiro(k)) {
    const rotulo = k.controlaSessao && !k.sessao ? "Ficou no caixa" : "Saldo atual"; // fechado: o dinheiro que está nele (a data e quem fechou ficam no Resumo)
    return valor(dinheiroDe(k), rotulo, linhaMenor([["cartao", "Cartão"], ["pix", "Pix"]].filter(([f]) => k.saldos?.[f])));
  }
  const partes = [["dinheiro", "Dinheiro"], ["cartao", "Cartão"], ["pix", "Pix"], ["outros", "Outros"]].filter(([f]) => k.saldos?.[f]);
  return valor(k.saldo, k.tipo === "carteira_digital" ? "A receber" : "Saldo atual", partes.length > 1 ? linhaMenor(partes) : "");
}

function acoesCaixa(k) {
  const principal = !k.controlaSessao ? ""
    : k.sessao ? `<button class="btn btn--primario btn--sm" data-fechar-um="${k.id}">${icone("cadeado", "ic--sm")} Fechar caixa</button>`
    : `<button class="btn btn--primario btn--sm" data-abrir-um="${k.id}">${icone("dinheiro", "ic--sm")} Abrir caixa</button>`;
  return `
    <div class="caixas-acoes">
      <button class="btn btn--contorno btn--sm" data-mov-caixa="${k.id}">Movimentações</button>
      ${caixaDisponivel(k) ? `<button class="btn btn--contorno btn--sm" data-entrada-saida="${k.id}">Entrada ou saída</button>` : ""}
      ${principal}
    </div>`;
}

const linhaCaixa = (k) => `
  <tr class="${k.sessao ? "caixas-linha--aberto" : ""}">
    <td data-rotulo="Caixa"><div class="caixas-nome"><span class="caixa-cx__icone">${icone(iconeConta(k), "ic--sm")}</span>
      <span class="pilha" style="gap:0;min-width:0"><b>${escDia(k.nome)}</b><span class="pequeno fraco">${k.controlaSessao ? `Usuários: ${nomesQuemUsa(k)} · ` : ""}${textoRecebeDia(k)}</span></span></div></td>
    <td data-rotulo="Situação"><span class="pilha caixas-situacao">${situacaoCaixa(k)}</span></td>
    <td data-rotulo="Resumo de hoje"><span class="pilha" style="gap:3px">${resumoHojeCaixa(k)}</span></td>
    <td class="dir" data-rotulo="Saldo"><span class="pilha caixas-saldo">${saldoCaixa(k)}</span></td>
    <td class="dir" data-rotulo="Ações">${acoesCaixa(k)}</td>
  </tr>`;

function tabelaCaixas() {
  const { caixas } = novoCaixa();
  if (!caixas.length) return `<div class="card painel-card"><p class="suave">Nenhum caixa disponível para você. ${ehAdmin ? "Crie um caixa em Configurações › Caixa." : "Solicite ao administrador a liberação de um caixa para o seu usuário."}</p></div>`;
  const grupos = GRUPOS_CAIXAS.map(([titulo, doGrupo]) => [titulo, caixas.filter(doGrupo)]).filter(([, lista]) => lista.length);
  return `
    <div class="card painel-card caixas-card">
      <div class="tabela-rolagem">
        <table class="tabela tabela--caixas">
          <thead><tr><th>Caixa</th><th>Situação</th><th>Resumo de hoje</th><th class="dir">Saldo</th><th class="dir">Ações</th></tr></thead>
          <tbody>${grupos.map(([titulo, lista]) => `<tr class="caixas-grupo"><td colspan="5">${titulo}</td></tr>${lista.map(linhaCaixa).join("")}`).join("")}</tbody>
        </table>
      </div>
    </div>`;
}

/* Topo da página: a situação do dia em uma linha (unir ao dia de hoje, abrir caixas) e os atalhos da página */
function topoCaixas() {
  const cx = Fomito.caixa.aberto();
  const turno = Fomito.turno.situacao();
  const comSessao = novoCaixa().caixas.filter((k) => k.controlaSessao);
  const abertos = comSessao.filter((k) => k.aberto).length;
  const abrir = comSessao.length > abertos ? `<button class="btn ${cx ? "btn--contorno" : "btn--primario"} btn--sm" data-abrir-caixa>${icone("dinheiro", "ic--sm")} Abrir caixas</button>` : "";
  const dia = cx ? `
      <span class="linha" style="gap:8px;flex-wrap:wrap">${turno.caixa === "atrasado" ? `<span class="tag tag--vermelho">Dia de ${escDia(turno.diaDoCaixa)} aberto</span>` : `<span class="tag tag--verde">Dia aberto</span>`}${tagDiasJuntos(cx)}
        <span class="pequeno suave">Desde ${dataCaixa(cx.abertoEm)}, ${horaCaixa(cx.abertoEm)} · ${abertos} ${abertos === 1 ? "caixa aberto" : "caixas abertos"} · o dia fecha quando o último caixa fechar</span></span>
      ${turno.caixa === "atrasado" ? `<span class="pequeno" style="color:var(--vermelho-escuro)">Este dia não foi fechado. Para aceitar pedidos hoje, feche os caixas e abra-os novamente, ou una este dia ao de hoje.</span>` : ""}`
    : `
      <span class="linha" style="gap:8px;flex-wrap:wrap"><span class="tag tag--cinza">Dia fechado</span>
        <span class="pequeno suave">Abra os caixas que serão usados hoje. Enquanto nenhum caixa estiver aberto, a equipe não consegue aceitar, servir nem enviar pedidos.</span></span>`;
  return `
    <div class="caixas-topo">
      <div class="pilha caixas-topo__dia">${dia}</div>
      <div class="linha caixas-topo__botoes">
        ${cx && turno.caixa === "atrasado" ? `<button class="btn btn--contorno btn--sm" data-turno="juntar">${icone("mais", "ic--sm")} Unir ao dia de hoje</button>` : ""}
        ${abrir}
        <button class="btn btn--contorno btn--sm" data-ir-secao="fechamentos">${icone("relogio", "ic--sm")} Histórico de fechamentos</button>
        ${ehAdmin ? `<button class="btn btn--primario btn--sm" data-novo-caixa>${icone("mais", "ic--sm")} Novo caixa</button>` : ""}
      </div>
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
    ${r ? `
    <div class="caixa-dia-linha pequeno">
      <span><b>Vendas do dia</b> ${moeda(r.vendas)}${r.rapidas.qtd ? ` <span class="fraco">+ vendas rápidas ${moeda(r.rapidas.total)}</span>` : ""}</span>
      <span>${icone("dinheiro", "ic--sm")} Dinheiro ${reaisC(n.hoje.dinheiro)}</span>
      <span>${icone("cartao", "ic--sm")} Cartão ${reaisC(n.hoje.cartao)}</span>
      <span>${icone("pix", "ic--sm")} Pix ${reaisC(n.hoje.pix)}</span>
      ${r.ajustes.descontos ? `<span class="texto-desconto">${icone("editar", "ic--sm")} ${moeda(r.ajustes.descontos)} de desconto</span>` : ""}
    </div>` : ""}
    ${tabelaCaixas()}
    ${cx && abertas.length ? `<div class="aviso">${icone("mesa", "ic--sm")}<span>${abertas.length} ${abertas.length > 1 ? "mesas com comanda aberta" : "mesa com comanda aberta"} (${moeda(abertas.reduce((t, c) => t + Fomito.comandas.total(c), 0))}). Entram no caixa quando a conta for fechada.</span></div>` : ""}`;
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

/* ---------- Frente de caixa (provisória, Etapa 1) ----------
   A frente de caixa nova (busca no cardápio, várias formas de pagamento) chega na Etapa 3. Até lá, a página
   reúne a venda rápida e o pedido no balcão, com as mesmas janelas de antes. */
function renderFrente() {
  const opcao = (attr, ic, titulo, texto) => `<button type="button" class="opcao frente-opcao" ${attr}><span class="opcao__icone">${icone(ic)}</span><span class="opcao__texto"><span class="opcao__titulo">${titulo}</span><span class="opcao__sub">${texto}</span></span>${icone("seta", "ic--sm")}</button>`;
  $('[data-secao="frente"].secao').innerHTML = `
    <div class="aviso aviso--info">${icone("info", "ic--sm")}<span>A nova frente de caixa, com busca no cardápio e pagamento em várias formas, será disponibilizada na próxima etapa. Até lá, utilize as opções abaixo.</span></div>
    <div class="frente-opcoes">
      ${opcao("data-venda-rapida", "doces", "Venda rápida", "Itens avulsos fora do cardápio, como balas, chicletes e refrigerantes.")}
      ${opcao("data-pedido-balcao", "loja", "Registrar pedido no balcão", "Pedido do cardápio para retirada na loja, com o pagamento registrado no balcão.")}
    </div>`;
}

/* ---------- "Entrada ou saída de dinheiro" (provisório, Etapa 1) ----------
   A janela única, com origem e destino, chega na Etapa 2. Por enquanto, esta janela pergunta o que é e abre a de sempre:
   entrada ou saída (janelaLancarMov) ou passar para outro caixa (janelaPassar; em Movimentações, o administrador
   continua com a janelaRepasse, que aceita outras formas e comprovante). */
function janelaEntradaSaida(caixaId = null, { repasseCompleto = false } = {}) {
  const k = caixaId ? caixaDoDia(caixaId) : null;
  const opcao = (id, ic, titulo, texto) => `<button type="button" class="opcao" data-es="${id}"><span class="opcao__icone">${icone(ic, "ic--sm")}</span><span class="opcao__texto"><span class="opcao__titulo">${titulo}</span><span class="opcao__sub">${texto}</span></span></button>`;
  const camada = janelaCaixa("Entrada ou saída de dinheiro", `
    ${k ? `<p class="suave pequeno">Caixa: <b>${escDia(k.nome)}</b></p>` : `<p class="suave pequeno">Selecione o tipo de registro. Todo registro guarda quem fez, quando e o motivo.</p>`}
    <div class="pilha" style="gap:8px">
      ${opcao("entrada", "mais", "Entrada", "Valor que entrou no caixa sem ser venda, como outra receita.")}
      ${opcao("saida", "menos", "Saída", "Despesa ou retirada: compra, conta, pagamento de motoboy.")}
      ${opcao("passar", "seta", "Passar para outro caixa", "Transferência entre caixas, como troco do cofre ou envio de valores ao cofre.")}
    </div>
    <p class="form-erro" id="erroCaixa" hidden></p>`, () => false);
  camada.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-es]");
    if (!b) return;
    camada.remove();
    const qual = b.dataset.es;
    if (qual === "passar") return repasseCompleto ? janelaRepasse() : janelaPassar(caixaId);
    if (qual === "saida" && caixaId == null) return lancarDespesaNaGaveta(); // sem caixa escolhido: o caixa aberto da pessoa, como antes
    await carregarBaseFin(true);
    if (fin.erro) return toast(fin.erro, "info");
    janelaLancarMov(qual, caixaId);
  });
}

/* ---------- Corrigir pagamento pelas Movimentações (Etapa 1, decisão do dono) ----------
   O lançamento de uma venda guarda o pagamento de origem (detalhes.ref) e o dia da loja (detalhes.turno).
   Com esse dia ainda aberto, o detalhe do lançamento mostra as ações que ficavam em "Pagamentos do dia":
   corrigir o pagamento, ver a correção, refazer a divisão da mesa e desfazer a venda rápida.
   As regras são as mesmas de antes (só o dia aberto; convênio e venda desfeita não se corrigem). */
/* Venda sem a ligação com o pagamento (lançamento antigo) ou cujo pagamento não está na lista do dia: uma linha explica */
const SEM_ACAO_PAGAMENTO = `<p class="pequeno fraco">Esta venda é corrigida pelo pagamento do pedido ou da mesa.</p>`;
async function acoesPagamentoMov(m) {
  if (m.origem !== "venda" || m.status !== "ativo") return "";
  const cx = Fomito.caixa.aberto();
  if (!m.detalhes?.ref) return SEM_ACAO_PAGAMENTO;
  if (!cx || String(m.detalhes.turno) !== String(cx.id)) {
    return `<p class="pequeno fraco">Venda de um dia já fechado: o pagamento não pode mais ser corrigido. Os detalhes do dia estão em Caixas › Histórico de fechamentos.</p>`;
  }
  let p;
  try { p = (await carregarPagamentosDia()).find((x) => x.id === m.detalhes.ref); } catch (err) { return `<p class="form-erro">${escDia(err.message)}</p>`; }
  if (!p) return SEM_ACAO_PAGAMENTO;
  const botao = (attr, ic, texto) => `<button type="button" class="btn btn--contorno btn--sm" ${attr}>${icone(ic, "ic--sm")} ${texto}</button>`;
  const comanda = p.tipo === "comanda" && p.comanda;
  const botoes = p.desfeita ? [] : [
    p.forma !== "convenio" && p.tipo !== "convenio" ? botao(`data-pag-corrigir="${escDia(p.id)}"`, "editar", "Corrigir pagamento") : "",
    p.correcoes?.length ? botao(`data-pag-historico="${escDia(p.id)}"`, "relogio", "Ver a correção") : "",
    comanda ? botao(`data-pag-redividir="${Number(p.comanda)}"`, "equipe", "Refazer a divisão") : "",
    comanda && Fomito.comandas.fechadas().some((f) => f.numero === p.comanda) ? botao(`data-pag-comanda="${Number(p.comanda)}"`, "conta", "Ver a comanda") : "",
    p.tipo === "rapida" ? botao(`data-pag-desfazer="${escDia(p.id)}"`, "fechar", "Desfazer venda rápida") : "",
  ].filter(Boolean);
  return `
    <div class="pilha fin-pagamento" style="gap:8px">
      <span class="pequeno forte">Pagamento</span>
      <span class="pequeno suave">${escDia(p.ref)} · ${CURTAS[p.forma] || escDia(p.forma)} ${moeda(p.valor)} · registrado por ${escDia(p.por)} às ${horaCaixa(p.hora)}${p.caixaNome ? ` · em ${escDia(p.caixaNome)}` : ""}</span>
      ${p.desfeita ? `<span class="pequeno fraco">${p.desfeita.estorno ? "Pagamento estornado" : "Venda desfeita"} por ${escDia(p.desfeita.por)} às ${horaCaixa(p.desfeita.em)}.</span>` : ""}
      ${botoes.length ? `<div class="linha" style="gap:8px;flex-wrap:wrap">${botoes.join("")}</div>` : ""}
      <p class="pequeno fraco">A correção não apaga registros: o lançamento incorreto fica cancelado, com o motivo, e o lançamento correto o substitui.</p>
    </div>`;
}
/** Liga os botões do bloco "Pagamento" na janela do detalhe: fecha o detalhe e abre a janela da ação */
function ligarAcoesPagamentoMov(camada) {
  camada.addEventListener("click", (e) => {
    const b = e.target.closest("[data-pag-corrigir], [data-pag-historico], [data-pag-redividir], [data-pag-comanda], [data-pag-desfazer]");
    if (!b) return;
    camada.remove();
    const d = b.dataset;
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
    <summary class="pequeno">${icone("dinheiro", "ic--sm")} Contar por cédula e moeda <span class="fraco">(opcional)</span></summary>
    <div class="cedulas__grade">${FACES.map(([f, nome]) => `<label class="cedula"><span>${nome}</span><input class="input" inputmode="numeric" data-face="${f}" placeholder="0" aria-label="Quantidade de ${nome}"></label>`).join("")}</div>
    <span class="pequeno fraco" data-soma-cedulas>Informe a quantidade de cada cédula e moeda. O total é lançado no valor contado.</span>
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
  if (!fechados.length) return toast(caixas.some((k) => k.controlaSessao) ? "Todos os caixas já estão abertos." : "Não há caixas com abertura e fechamento. Crie um em Configurações › Caixa.", "info");
  const origens = caixas.filter((k) => caixaDisponivel(k));
  const origemPadrao = (origens.find((k) => k.papel === "cofre") || origens[0])?.id;
  const marcado = (k) => (preId ? k.id === Number(preId) : fechados.length === 1 || !(k.usuarios || []).length);
  const linha = (k) => `
    <div class="abrir-cx ${marcado(k) ? "" : "abrir-cx--off"}" data-abrir-linha="${k.id}">
      <label class="abrir-cx__topo"><input type="checkbox" data-abrir-id="${k.id}" ${marcado(k) ? "checked" : ""}>
        <span class="pilha" style="gap:0;min-width:0;flex:1"><span class="forte">${escDia(k.nome)}</span><span class="pequeno fraco">Usuários: ${nomesQuemUsa(k)}</span></span>
        <span class="pilha" style="gap:0;text-align:right"><span class="pequeno fraco">Saldo esperado</span><b class="num">${reaisC(dinheiroDe(k))}</b></span></label>
      <div class="abrir-cx__corpo">
        <div class="campo"><label>Dinheiro contado agora <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input class="input" inputmode="decimal" placeholder="0,00" data-contado="${k.id}"></div></div>
        <div data-resultado="${k.id}">${blocoResultado(null, 0, "Conte o dinheiro e informe o valor.")}</div>
        <div class="campo" data-motivo-campo="${k.id}" hidden><label>Motivo da diferença <span class="obrigatorio">*</span></label><input class="input" maxlength="200" data-motivo="${k.id}" placeholder="Ex.: reforço de troco deixado pelo proprietário"></div>
        ${origens.length ? `
        <div class="form-grade">
          <div class="campo"><label>Troco recebido na abertura <span class="fraco">(opcional)</span></label><div class="campo-moeda"><span>R$</span><input class="input" inputmode="decimal" placeholder="0,00" data-troco-valor="${k.id}"></div></div>
          <div class="campo"><label>Caixa de origem do troco</label><select class="input" data-troco-de="${k.id}">${opcoesCaixas(origens, origemPadrao)}</select></div>
        </div>` : ""}
      </div>
    </div>`;
  janelaCaixa("Abrir caixas", `
    <p class="suave pequeno">Selecione os caixas que serão abertos agora. Cada caixa abre com o dinheiro que já contém. O troco sai de outro caixa (ex.: o cofre), com origem e destino registrados.</p>
    <div class="pilha" style="gap:10px">${fechados.map(linha).join("")}</div>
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
      if (contado !== dinheiroDe(k) && !motivo) return erro(`${k.nome}: o valor contado difere do saldo esperado. Informe o motivo.`);
      const troco = centCampo($(`[data-troco-valor="${k.id}"]`, c)) || 0;
      const de = Number($(`[data-troco-de="${k.id}"]`, c)?.value) || null;
      if (troco > 0 && !de) return erro(`Selecione o caixa de origem do troco de ${k.nome}.`);
      lista.push({ id: k.id, contado: contado / 100, motivo, troco: troco > 0 ? { de, valor: troco / 100 } : null });
    }
    if (!lista.length) return erro("Selecione pelo menos um caixa.");
    try { await Fomito.caixa.abrir({ caixas: lista }); } catch (err) { return erro(err.message); }
    toast(lista.length === 1 ? `${fechados.find((k) => k.id === lista[0].id).nome} aberto` : `${lista.length} caixas abertos`, "dinheiro");
  },
  (c, e) => {
    const check = e?.target?.closest?.("[data-abrir-id]");
    if (check) check.closest("[data-abrir-linha]").classList.toggle("abrir-cx--off", !check.checked);
    for (const k of fechados) {
      const contado = centCampo($(`[data-contado="${k.id}"]`, c));
      $(`[data-resultado="${k.id}"]`, c).innerHTML = blocoResultado(contado, dinheiroDe(k), "Conte o dinheiro e informe o valor.");
      $(`[data-motivo-campo="${k.id}"]`, c).hidden = contado == null || contado === dinheiroDe(k);
    }
  }, { largura: 560 });
}

/** Passar dinheiro de um caixa para outro (troco, levar ao cofre, acerto): sempre com origem e destino */
function janelaPassar(deId = null) {
  const { caixas } = novoCaixa();
  const lista = caixas.filter(caixaDisponivel);
  if (lista.length < 2) return toast("São necessários dois caixas disponíveis para repassar dinheiro.", "info");
  const de = lista.find((k) => k.id === Number(deId)) || lista.find((k) => k.papel === "cofre") || lista[0];
  const para = lista.find((k) => k.id !== de.id && k.papel === "cofre") || lista.find((k) => k.id !== de.id);
  const chave = crypto.randomUUID ? crypto.randomUUID() : `p${Date.now()}${Math.random()}`;
  janelaCaixa("Repassar dinheiro", `
    <p class="suave pequeno">Transfere dinheiro entre caixas: o valor sai de um caixa e entra no outro ao mesmo tempo. Não é venda nem despesa. Ex.: troco do cofre para o caixa do motoboy, ou envio das cédulas de maior valor ao cofre.</p>
    <div class="form-grade">
      <div class="campo"><label for="passarDe">De <span class="obrigatorio">*</span></label><select id="passarDe" class="input">${opcoesCaixas(lista, de.id)}</select></div>
      <div class="campo"><label for="passarPara">Para <span class="obrigatorio">*</span></label><select id="passarPara" class="input">${opcoesCaixas(lista, para.id, false)}</select></div>
    </div>
    <div class="campo"><label for="passarValor">Valor em dinheiro <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="passarValor" class="input" inputmode="decimal" placeholder="0,00"></div></div>
    <div class="campo"><label for="passarDesc">Descrição <span class="fraco">(opcional)</span></label><input id="passarDesc" class="input" maxlength="120" placeholder="Ex.: troco para as entregas"></div>
    <p class="form-erro" id="erroCaixa" hidden></p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} Repassar dinheiro</button>`,
  async (c) => {
    const erro = (t) => { $("#erroCaixa", c).textContent = t; $("#erroCaixa", c).hidden = false; return false; };
    const valor = centCampo($("#passarValor", c));
    if (!(valor > 0)) return erro("Informe o valor.");
    const origem = caixaDoDia($("#passarDe", c).value), destino = caixaDoDia($("#passarPara", c).value);
    if (origem.id === destino.id) return erro("Selecione caixas diferentes.");
    if (valor > dinheiroDe(origem) && !origem.permiteNegativo) return erro(`${origem.nome} possui apenas ${reaisC(dinheiroDe(origem))} em dinheiro.`);
    try { await Fomito.acao("POST", "/financeiro/repasses", { origem: origem.id, destino: destino.id, valor, forma: "dinheiro", descricao: $("#passarDesc", c).value.trim(), chave }); }
    catch (err) { return erro(err.message); }
    toast(`${reaisC(valor)} repassado de ${origem.nome} para ${destino.nome}`, "dinheiro");
  });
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
  const temCartao = esp.credito + esp.debito > 0;
  const temOutros = (k.saldos?.cartao || 0) + (k.saldos?.pix || 0) > 0;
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
      <div class="conferencia">
        <div class="entre"><span>Abertura</span><span class="num">${reaisC(s.abriuCom)}</span></div>
        <div class="entre"><span>+ Entradas</span><span class="num">${reaisC(s.entrou)}</span></div>
        <div class="entre"><span>− Saídas</span><span class="num valor-saida">${reaisC(s.saiu)}</span></div>
        <div class="entre conferencia__total"><span>Saldo esperado</span><span class="num">${reaisC(esperado)}</span></div>
      </div>
      <div class="campo"><label for="contado">Dinheiro contado <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="contado" class="input" inputmode="decimal" placeholder="0,00"></div></div>
      ${blocoCedulas()}
      <div id="diferencaCaixa">${blocoResultado(null, 0, "Conte o dinheiro e informe o valor.")}</div>
    </div>
    ${temCartao ? blocoMaquininha(esp, "caixa", "Cartão (extrato da maquininha)") : `<p class="pequeno fraco">${icone("cartao", "ic--sm")} Nenhum pagamento em cartão neste caixa desde a abertura.</p>`}
    ${s.pix ? `<p class="pequeno fraco">${icone("pix", "ic--sm")} Pix ${reaisC(s.pix)}: apenas registro (creditado diretamente na conta).</p>` : ""}
    ${temOutros && sempre.length ? `
    <div class="campo"><label for="outrosPara">Destino do cartão e do Pix (${reaisC((k.saldos?.cartao || 0) + (k.saldos?.pix || 0))})</label>
      <select id="outrosPara" class="input"><option value="">Manter em ${escDia(k.nome)}</option>${opcoesCaixas(sempre, k.destinoOutros, false)}</select></div>` : ""}
    <div class="campo"><label for="obsCaixa">Motivo <span class="fraco">(obrigatório em caso de diferença)</span></label><input id="obsCaixa" class="input" maxlength="300" placeholder="Ex.: troco incorreto na mesa 5"></div>
    ${destinos.length ? `
    <div class="conferir-bloco">
      <span class="conferir-bloco__titulo">${icone("seta", "ic--sm")} Transferir dinheiro agora <span class="fraco pequeno">(opcional)</span></span>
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
    const credito = temCartao ? valorCampo($("#caixaCredito", c)) : 0;
    const debito = temCartao ? valorCampo($("#caixaDebito", c)) : 0;
    if (temCartao && (credito == null || debito == null)) return erro("Informe o crédito e o débito do extrato da maquininha (pode ser 0,00).");
    const levar = centCampo($("#levarValor", c)) || 0;
    if (levar > contado) return erro("O valor transferido não pode ser maior que o valor contado no caixa.");
    const obs = $("#obsCaixa", c).value.trim();
    const bateu = contado === esperado && Math.abs(credito - esp.credito) < 0.005 && Math.abs(debito - esp.debito) < 0.005;
    if (!bateu && !obs) return erro("Há diferença na conferência. Informe o motivo.");
    const corpo = { caixa: k.id, contado: contado / 100, credito, debito, obs, cedulas: notas?.lista || null, levar: levar ? { destino: Number($("#levarPara", c).value), valor: levar / 100 } : null };
    if ($("#outrosPara", c)) corpo.outrosPara = Number($("#outrosPara", c).value) || null;
    let r;
    try { r = await Fomito.caixa.fechar(corpo); } catch (err) { return erro(err.message); }
    toast(`${k.nome} fechado${contado === esperado ? " sem diferença" : `: ${contado < esperado ? "falta de" : "sobra de"} ${reaisC(Math.abs(contado - esperado))}`}${r?.fechouDia ? " · dia fechado" : ""}`, "cadeado");
    if (r?.fechouDia) setTimeout(oferecerContagem, 400); // estoque: contagem opcional no fim do dia (ajuste 80)
  },
  (c, e) => {
    /* Contou por cédula: o total vai para o contado */
    if (e?.target?.dataset?.face !== undefined) {
      const notas = lerCedulas(c);
      $("[data-soma-cedulas]", c).textContent = notas ? `Total das cédulas e moedas: ${reaisC(notas.soma)}` : "Informe a quantidade de cada cédula e moeda. O total é lançado no valor contado.";
      if (notas) $("#contado", c).value = campoC(notas.soma);
    }
    const contado = centCampo($("#contado", c));
    $("#diferencaCaixa", c).innerHTML = blocoResultado(contado, esperado, "Conte o dinheiro e informe o valor.");
    if (temCartao) $("#caixaDifCartao", c).innerHTML = diferencaMaquininha(c, esp, "caixa");
    const levar = centCampo($("#levarValor", c)) || 0;
    if (contado != null && $("#ficaCaixa", c)) $("#ficaCaixa", c).innerHTML = levar > contado ? `<span class="valor-saida">O valor transferido não pode ser maior que o valor contado no caixa.</span>` : `Permanece em ${escDia(k.nome)} para a próxima abertura: <b>${reaisC(contado - levar)}</b>.`;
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


/* Corrigir um pagamento lançado errado. Motivo obrigatório; tudo fica registrado. */
async function janelaCorrigir(id) {
  const m = (await carregarPagamentosDia()).find((x) => x.id === id); // a lista do dia, pedida ao servidor se estiver desatualizada
  if (!m) return;
  const venda = !["sangria", "suprimento"].includes(m.tipo);
  /* Valor de venda de pedido ou mesa: só o administrador muda (é desconto). O servidor confere de novo. */
  const valorTravado = ["comanda", "entrega", "balcao"].includes(m.tipo) && !Fomito.ajusteValor.permitido();
  const r = { forma: m.forma, valor: m.valor, recebido: m.recebido ?? (m.forma === "dinheiro" ? m.valor : ""), caixa: null };
  /* Entrou no caixa errado (ex.: era a maquininha do colega)? Troca aqui. Começa no caixa em que entrou. */
  const CR = Fomito.caixasReceber;
  const comCaixa = venda && m.forma !== "convenio";
  r.caixa = CR.acertar(m.caixa, r.forma, m.por);
  const blocoCaixa = () => (comCaixa ? CR.html(r.forma, m.por, r.caixa) : "");
  const texto = (n) => (n === "" || n == null ? "" : Number(n).toFixed(2).replace(".", ","));
  const nomes = Fomito.caixa.FORMAS;

  const blocoForma = () => !venda ? "" : `
    <div class="campo"><span class="rotulo-campo">Forma de pagamento</span>
      <div class="formas-painel">
        ${Object.entries(nomes).map(([id, nome]) => `<button class="opcao ${r.forma === id ? "ativa" : ""}" data-forma-corr="${id}"><span class="opcao__icone">${icone({ dinheiro: "dinheiro", pix: "pix", credito: "cartao", debito: "cartao" }[id], "ic--sm")}</span><span class="opcao__titulo pequeno">${nome}</span></button>`).join("")}
      </div>
    </div>`;
  const blocoTroco = () => {
    if (!venda || r.forma !== "dinheiro") return "";
    const valor = formatoDinheiro(r.valor), deu = formatoDinheiro(r.recebido);
    return `
      <div class="campo"><label for="corrRecebido">Valor recebido em dinheiro <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="corrRecebido" class="input" inputmode="decimal" value="${texto(r.recebido)}"></div></div>
      <div id="corrTroco">${r.recebido === "" ? "" : deu < valor ? `<div class="diferenca diferenca--falta"><span>Faltam</span><strong>${moeda(valor - deu)}</strong></div>` : `<div class="diferenca diferenca--ok"><span>Troco</span><strong>${moeda(deu - valor)}</strong></div>`}</div>`;
  };
  const camada = janelaCaixa(venda ? "Corrigir pagamento" : "Corrigir valor", `
    <div class="conferencia">
      <div class="forte">${m.ref}</div>
      <div class="pequeno suave">Lançado por ${m.por} às ${horaCaixa(m.hora)}${m.caixaNome ? ` · registrado em ${escDia(m.caixaNome)}` : ""} · ${venda ? `${nomes[m.forma]} ${moeda(m.valor)}${m.recebido ? `, valor recebido ${moeda(m.recebido)}` : ""}` : moeda(m.valor)}</div>
    </div>
    <div id="corrForma">${blocoForma()}</div>
    <div class="campo"><label for="corrValor">Valor ${venda ? "do pagamento" : ""} <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="corrValor" class="input" inputmode="decimal" value="${texto(r.valor)}" ${valorTravado ? "readonly" : ""}></div>${valorTravado ? `<span class="pequeno fraco">A alteração do valor de um pedido ou mesa é um desconto e só pode ser feita pelo administrador.</span>` : ""}</div>
    <div id="corrDinheiro">${blocoTroco()}</div>
    <div id="corrCaixa">${blocoCaixa()}</div>
    <div class="campo"><label for="corrMotivo">Motivo da correção <span class="obrigatorio">*</span></label><input id="corrMotivo" class="input" placeholder="Ex.: registrado como cartão, mas o cliente pagou com Pix"></div>
    ${m.correcoes?.length ? `<div class="historico-corr"><span class="rotulo">Correções anteriores</span>${m.correcoes.map((c) => `<div class="pequeno"><b>${horaCaixa(c.em)} · ${c.por}:</b> ${mudancas(c).join(" · ")}<div class="fraco">“${c.motivo}”</div></div>`).join("")}</div>` : ""}
    <div class="aviso">${icone("cadeado", "ic--sm")}<span>A correção fica registrada com o seu nome, a hora e o motivo. O valor original não é apagado.</span></div>
    <p class="form-erro" id="erroCaixa" hidden></p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} Salvar correção</button>`,
  async (c) => {
    const erro = (t) => { $("#erroCaixa", c).textContent = t; $("#erroCaixa", c).hidden = false; return false; };
    const valor = formatoDinheiro(r.valor);
    if (valor <= 0) return erro("Informe o valor.");
    const novo = { valor };
    if (venda) {
      novo.forma = r.forma;
      if (comCaixa) {
        const semCaixa = CR.problema(r.forma, r.caixa, m.por);
        if (semCaixa) return erro(semCaixa);
        novo.caixa = r.caixa;
      }
      if (r.forma === "dinheiro") {
        if (r.recebido === "") return erro("Informe o valor recebido em dinheiro.");
        const deu = formatoDinheiro(r.recebido);
        if (deu < valor) return erro("O valor recebido é menor que o valor do pagamento.");
        Object.assign(novo, { recebido: deu, troco: Math.round((deu - valor) * 100) / 100 });
      }
    }
    const motivo = $("#corrMotivo", c).value;
    /* O servidor guarda o antes e o depois e, se for entrega, corrige também o pedido */
    const feito = await Fomito.caixa.corrigir(m.id, novo, { motivo });
    if (typeof feito === "string") return erro(feito);
    toast("Correção registrada", "editar");
  },
  (c) => {
    r.valor = $("#corrValor", c).value;
    if ($("#corrRecebido", c)) { r.recebido = $("#corrRecebido", c).value; }
    const foco = document.activeElement?.id;
    $("#corrDinheiro", c).innerHTML = blocoTroco();
    if (foco === "corrRecebido") { const i = $("#corrRecebido", c); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  });
  camada.addEventListener("click", (e) => {
    const cx = e.target.closest("[data-caixa-receber]");
    if (cx) { r.caixa = Number(cx.dataset.caixaReceber); $("#corrCaixa", camada).innerHTML = blocoCaixa(); return; }
    const f = e.target.closest("[data-forma-corr]");
    if (!f) return;
    r.forma = f.dataset.formaCorr;
    r.caixa = CR.acertar(r.caixa, r.forma, m.por);
    $("#corrCaixa", camada).innerHTML = blocoCaixa();
    if (r.forma === "dinheiro" && r.recebido === "") r.recebido = formatoDinheiro(r.valor);
    $("#corrForma", camada).innerHTML = blocoForma();
    $("#corrDinheiro", camada).innerHTML = blocoTroco();
  });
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
    <div class="pilha lista-rolagem" style="gap:8px">
      ${pedidos.map((p) => `<div class="pendente-linha"><div class="pilha" style="gap:2px;flex:1;min-width:0"><span class="forte">#${p.num} · ${esc(nomeDoCliente(p))}</span><span>${seloDoPedido(p)}</span><span class="pequeno fraco">${STATUS[p.status]} · ${idadePedido(p)} · ${moeda(p.total)}</span></div><button class="btn btn--primario btn--sm" data-pendente-pedido="${p.num}">Ver</button></div>`).join("")}
      ${mesas.map((m) => `<div class="pendente-linha"><div class="pilha" style="gap:2px;flex:1;min-width:0"><span class="forte">${Fomito.comandas.mesaTexto(m.mesa)}${m.nome ? ` · ${esc(m.nome)}` : ""}</span><span>${seloTipo("local")}</span><span class="pequeno fraco">Mesa aberta, conta pendente de fechamento · ${moeda(m.total)}</span></div><button class="btn btn--primario btn--sm" data-pendente-mesa="${m.mesa}">Ver</button></div>`).join("")}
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
  const movs = (await carregarPagamentosDia()).filter((m) => m.tipo === "comanda" && m.comanda === numero);
  const total = movs.reduce((s, m) => s + m.valor, 0);
  const atual = movs[0]?.divisao || movs.length;
  const r = await Fomito.dialogo({
    titulo: `Refazer a divisão · comanda #${numero}`,
    texto: `Total de <b>${moeda(total)}</b>, dividido hoje por <b>${atual}</b>: ${movs.map((m) => `${Fomito.caixa.FORMAS[m.forma]} ${moeda(m.valor)}`).join(" · ")}. Cada pagamento passa a ter o novo valor da parte; cada pessoa incluída na divisão gera um novo pagamento.`,
    campos: [
      { id: "pessoas", rotulo: "Número de pessoas", valor: String(atual + 1), tipo: "moeda", obrigatorio: true, max: 2,
        validar: (v) => (Number(v) >= movs.length ? null : `Informe no mínimo ${movs.length} (já existe${movs.length > 1 ? "m" : ""} ${movs.length} pagamento${movs.length > 1 ? "s" : ""}).`) },
      { id: "forma", rotulo: "Forma de pagamento das novas pessoas", tipo: "select", valor: "pix", opcoes: Object.entries(Fomito.caixa.FORMAS) },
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
  const entradaSaida = e.target.closest("[data-entrada-saida]");
  if (entradaSaida) return janelaEntradaSaida(Number(entradaSaida.dataset.entradaSaida));
  if (e.target.closest("[data-novo-caixa]")) return novoCaixaPelaPagina();
  /* Frente de caixa (provisória) */
  if (e.target.closest("[data-pedido-balcao]")) return abrirLancarPedido({ modo: "balcao" });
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
  if (e.target.closest("[data-venda-rapida]")) return janelaVendaRapida();
});

/* Lembra quais cartões de movimentação estão abertos (a tela se atualiza sozinha) */
document.addEventListener("toggle", (e) => {
  const d = e.target;
  if (!d.matches?.("details.mov")) return;
  if (d.open) abertosCaixa.add(d.dataset.mov); else abertosCaixa.delete(d.dataset.mov);
}, true);
