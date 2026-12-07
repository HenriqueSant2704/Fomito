/* ==========================================================================
   FOMITO · PAINEL › VISÃO GERAL (redesenho aprovado pelo dono em 07/12/2026)
   --------------------------------------------------------------------------
   "O que está acontecendo agora e como está o dia". Carregado depois do
   relatorios.js e antes do painel.js (usa abrirSecao, lerPedidos, colunas,
   larguraDoDesenho, topoDoEixo e valorDoEixo de lá, chamados só na hora).
     1. Período (Hoje, Ontem, 7 dias, 30 dias; lembrado por pessoa) e os
        números do servidor (GET /visao-geral, em CENTAVOS)
     2. Faixa "Agora" (do /estado: pedidos e mesas) e os alertas
     3. Números do período com a variação e a minilinha
     4. Gráfico de faturamento com a linha tracejada da comparação
     5. Por canal, categorias, mais vendidos e a linha "Caixas"
     6. Cliques

   Fonte de verdade: a mesma conta do Total de vendas e de Relatórios › Vendas
   (src/caixa/vendas.js). A comparação é com o mesmo período da semana anterior.
   ========================================================================== */

/* ---------- 1. Período e números ---------- */
const PERIODOS_VG = [["hoje", "Hoje"], ["ontem", "Ontem"], ["7dias", "7 dias"], ["30dias", "30 dias"]];
const CANAIS_VG = [
  ["entrega", "Entrega", "var(--roxo)"],
  ["retirada", "Retirada", "var(--roxo-medio)"],
  ["mesa", "Mesa", "var(--azul)"],
  ["frente", "Frente de caixa", "var(--laranja)"],
];
const vg = { dados: null, erro: "", em: 0, pedido: 0, carregando: false, assinatura: "", gostos: null, pendente: false };

/* O período e a ordem dos mais vendidos ficam lembrados para cada pessoa neste computador.
   O gráfico antigo guardava o período em "fomito.periodoGrafico" (hoje, semana, mes): vira o período da tela. */
const chaveVg = () => `fomito.visaoGeral.${usuarioLogado.usuario || usuarioLogado.nome || ""}`;
const DO_GRAFICO_ANTIGO = { hoje: "hoje", semana: "7dias", mes: "30dias" };
function gostosVg() {
  if (vg.gostos) return vg.gostos;
  vg.gostos = { periodo: "hoje", mais: "quantidade" };
  try {
    const salvo = JSON.parse(localStorage.getItem(chaveVg()) || "null");
    if (salvo) Object.assign(vg.gostos, salvo);
    else if (DO_GRAFICO_ANTIGO[localStorage.getItem("fomito.periodoGrafico")]) vg.gostos.periodo = DO_GRAFICO_ANTIGO[localStorage.getItem("fomito.periodoGrafico")];
  } catch { /* sem armazenamento */ }
  if (!PERIODOS_VG.some(([id]) => id === vg.gostos.periodo)) vg.gostos.periodo = "hoje";
  if (!["quantidade", "valor"].includes(vg.gostos.mais)) vg.gostos.mais = "quantidade";
  return vg.gostos;
}
function mudarGostosVg(mudanca) {
  Object.assign(gostosVg(), mudanca);
  try { localStorage.setItem(chaveVg(), JSON.stringify(vg.gostos)); } catch { /* sem armazenamento */ }
}

/* Entrou ou saiu uma venda (pedido concluído ou cancelado, mesa fechada, pagamento novo): os números são pedidos de novo */
function assinaturaVendasVg() {
  const peds = lerPedidos().filter((p) => p.status === "concluido" || p.status === "cancelado").map((p) => `${p.num}${p.status[0]}`);
  return [Fomito.estado.caixa?.aberto?.resumo?.versao || "", peds.join(","), Fomito.comandas.fechadas().length, (Fomito.estado.comandas?.canceladas || []).length].join("|");
}

async function carregarVg() {
  const meu = ++vg.pedido;
  const assinatura = assinaturaVendasVg();
  vg.carregando = true;
  try {
    const r = await Fomito.api("GET", `/visao-geral?periodo=${gostosVg().periodo}`);
    if (meu === vg.pedido) Object.assign(vg, { dados: r, erro: "" });
  } catch (err) { if (meu === vg.pedido) vg.erro = err.message; }
  if (meu !== vg.pedido) return;
  Object.assign(vg, { carregando: false, em: Date.now(), assinatura });
  if (!$('[data-secao="dashboard"].secao')?.hidden) desenharVgSePuder();
}

/* ---------- Ajudantes ---------- */
/* Negativo como "− R$ 10,00": o Fomito.moeda já põe o sinal (com espaço que não quebra) */
const reaisVg = (c) => moedaC(c);
const pctVg = (v) => `${String(Math.round(v * 10) / 10).replace(".", ",")}%`;
const escVg = (t) => Fomito.esc(t);
const minutosVg = (t) => Math.max(0, Math.round((Date.now() - Number(t)) / 60000));
const SEMANA_VG = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const diaTextoVg = (iso) => `${SEMANA_VG[new Date(`${iso}T12:00:00`).getDay()]}, ${diaCurtoFin(iso)}`;
const periodoTextoVg = (p) => (p.de === p.ate ? diaTextoVg(p.de) : `${diaCurtoFin(p.de)} a ${diaCurtoFin(p.ate)}`);
/* Relatórios › Vendas abre com o valor (precisa de Relatórios e de Ver saldos, como as rotas do servidor) */
const podeRelatoriosVg = () => podeVer("relatorios") && pode("caixa.saldos");

/** Variação contra a comparação: ▲/▼ e a cor pelo que é bom (no tempo de preparo, subir é ruim) */
function variacaoVg(atual, antes, { menorMelhor = false, minutos = false } = {}) {
  if (atual == null || antes == null) return `<span class="vg-var" title="Sem dados para comparar">—</span>`;
  if (minutos) {
    const d = Math.round(atual - antes);
    if (!d) return `<span class="vg-var">= ${antes} min</span>`;
    const bom = menorMelhor ? d < 0 : d > 0;
    return `<span class="vg-var ${bom ? "vg-var--bom" : "vg-var--ruim"}">${d > 0 ? "▲" : "▼"} ${Math.abs(d)} min</span>`;
  }
  if (!antes) return `<span class="vg-var" title="Sem vendas no período de comparação">—</span>`;
  const p = Math.round(((atual - antes) / antes) * 100);
  if (!p) return `<span class="vg-var">= 0%</span>`;
  const bom = menorMelhor ? p < 0 : p > 0;
  return `<span class="vg-var ${bom ? "vg-var--bom" : "vg-var--ruim"}">${p > 0 ? "▲" : "▼"} ${Math.abs(p)}%</span>`;
}

/** Minilinha de tendência (os pontos do gráfico); com a comparação tracejada quando vier */
function minilinhaVg(valores, anteriores = null) {
  const lista = [...valores, ...(anteriores || [])].filter((v) => v != null);
  if (valores.filter((v) => v != null).length < 2) return `<svg class="vg-mini" viewBox="0 0 200 36" aria-hidden="true"></svg>`;
  const max = Math.max(1, ...lista);
  const n = Math.max(valores.length, anteriores?.length || 0);
  const linha = (vs) => vs.map((v, i) => (v == null ? null : `${((i * 200) / Math.max(1, n - 1)).toFixed(1)},${(34 - (v / max) * 30).toFixed(1)}`)).filter(Boolean).join(" ");
  return `<svg class="vg-mini" viewBox="0 0 200 36" preserveAspectRatio="none" aria-hidden="true">
    ${anteriores ? `<polyline class="vg-mini__ant" points="${linha(anteriores)}"/>` : ""}<polyline class="vg-mini__linha" points="${linha(valores)}"/></svg>`;
}

/* ==========================================================================
   2. AGORA (do /estado) e os alertas
   ========================================================================== */
/** Os itens da faixa: cada um só para quem vê a tela de destino */
function itensAgoraVg() {
  const itens = [];
  const media = (ts) => Math.round(ts.reduce((s, t) => s + minutosVg(t), 0) / ts.length);
  if (podeVer("pedidos")) {
    const peds = lerPedidos();
    const rod = (id) => (typeof rodadasDaColuna === "function" ? rodadasDaColuna(id) : []);
    const novos = [...peds.filter((p) => p.status === "novo").map((p) => p.criadoEm), ...rod("novo").map((x) => x.r.hora)].filter(Boolean);
    itens.push({ id: "novo", rotulo: "Novos", n: novos.length, sub: novos.length ? `mais antigo há ${minutosVg(Math.min(...novos))} min` : "nenhum esperando",
      cor: novos.length ? "laranja" : "", ir: "pedidos:novo", dica: "Pedidos e pedidos das mesas esperando a cozinha aceitar" });
    const preparo = [...peds.filter((p) => p.status === "preparo").map((p) => p.aceitoEm || p.criadoEm), ...rod("preparo").map((x) => x.r.preparoEm || x.r.hora)].filter(Boolean);
    itens.push({ id: "preparo", rotulo: "Em preparo", n: preparo.length, sub: preparo.length ? `média de ${media(preparo)} min` : "cozinha livre", ir: "pedidos:preparo",
      dica: "Tempo médio desde que a cozinha aceitou" });
    const prontos = peds.filter((p) => p.status === "pronto");
    const mesas = rod("pronto").length;
    const partes = [[prontos.filter((p) => p.modo === "entrega").length, "entrega"], [prontos.filter((p) => p.modo !== "entrega").length, "retirada"], [mesas, mesas === 1 ? "mesa" : "mesas"]]
      .filter(([q]) => q).map(([q, t]) => `${q} ${t}`);
    itens.push({ id: "pronto", rotulo: "Prontos", n: prontos.length + mesas, sub: partes.join(" · ") || "nenhum", cor: prontos.length + mesas ? "roxo" : "", ir: "pedidos:pronto",
      dica: "Prontos para entregar, retirar ou servir" });
    const rota = peds.filter((p) => p.status === "rota");
    const motoboys = [...new Set(rota.map((p) => p.motoboy).filter(Boolean))];
    itens.push({ id: "rota", rotulo: "Em rota", n: rota.length, sub: !rota.length ? "nenhuma entrega" : motoboys.length === 1 ? `com ${motoboys[0]}` : `com ${motoboys.length} motoboys`,
      ir: "pedidos:pronto", dica: "Entregas a caminho" });
  }
  if (podeVer("comandas")) {
    const abertas = Fomito.comandas.abertas();
    const total = Fomito.comandas.totalMesas();
    itens.push({ id: "mesas", rotulo: "Mesas abertas", n: abertas.length, sub: total ? `de ${total} mesas` : "", ir: "comandas", dica: "Comandas abertas no salão" });
    const contas = abertas.filter((c) => c.pediuConta).sort((a, b) => (a.contaPedidaEm || 0) - (b.contaPedidaEm || 0));
    const primeira = contas[0];
    itens.push({ id: "contas", rotulo: "Contas pedidas", n: contas.length,
      sub: primeira ? `${Fomito.comandas.mesaTexto(primeira.mesa)}${primeira.contaPedidaEm ? ` · há ${minutosVg(primeira.contaPedidaEm)} min` : ""}` : "nenhuma",
      cor: contas.length ? "azul" : "", ir: "comandas", dica: "Mesas que pediram a conta" });
  }
  return itens;
}

/** Alertas embaixo da faixa, só quando existem */
function alertasVg() {
  const lista = [];
  const conv = vg.dados?.convenios;
  if (conv?.qtd && podeVer("convenios")) {
    lista.push({ ir: "convenios", cor: "amarelo", icone: "conta", texto: `${conv.qtd} ${conv.qtd === 1 ? "convênio" : "convênios"} com fechamento chegou · ${reaisVg(conv.valor)}`,
      dica: "Devem compras feitas até o último dia de fechamento" });
  }
  const hoje = Fomito.estado.caixa?.turno?.hoje;
  if (hoje && podeVer("caixa")) {
    for (const k of Fomito.estado.caixa?.novo?.caixas || []) {
      if (!k.sessao?.dia || k.sessao.dia >= hoje) continue;
      const ontem = new Date(`${hoje}T12:00:00`); ontem.setDate(ontem.getDate() - 1);
      const desde = k.sessao.dia === diaLocal(ontem) ? "ontem" : diaCurtoFin(k.sessao.dia);
      lista.push({ ir: "caixa", cor: "vermelho", icone: "relogio", texto: `${k.nome} aberto desde ${desde}`, dica: "Feche o caixa do dia anterior em Caixas" });
    }
  }
  /* A conta pedida fica só na faixa (o item "Contas pedidas", em azul): no alerta ela aparecia duas vezes (revisão de 07/12) */
  return lista;
}

function faixaAgoraVg() {
  const itens = itensAgoraVg();
  const alertas = alertasVg();
  if (!itens.length && !alertas.length) return "";
  return `
    <section class="card painel-card vg-agora" aria-label="Agora">
      <h3>Agora</h3>
      ${itens.length ? `<div class="vg-agora__itens" style="--itens:${itens.length}">${itens.map((x) => `
        <button type="button" class="vg-agora__item ${x.cor ? `vg-agora__item--${x.cor}` : ""} ${x.n ? "" : "vg-agora__item--zero"}" data-vg-ir="${x.ir}" title="${escVg(x.dica)}">
          <span class="vg-rotulo">${x.rotulo}</span><strong class="num">${x.n}</strong><span class="vg-agora__sub">${escVg(x.sub)}</span>
        </button>`).join("")}</div>` : ""}
      ${alertas.length ? `<div class="vg-alertas">${alertas.map((a) => `
        <button type="button" class="vg-alerta vg-alerta--${a.cor}" data-vg-ir="${a.ir}" ${a.dica ? `title="${escVg(a.dica)}"` : ""}>${icone(a.icone, "ic--sm")}<span>${escVg(a.texto)}</span></button>`).join("")}</div>` : ""}
    </section>`;
}

/* ==========================================================================
   3. NÚMEROS DO PERÍODO
   ========================================================================== */
function kpisVg(d) {
  const n = d.numeros, c = d.comparacao;
  const pts = d.grafico.pontos.filter((x) => !x.futuro);
  const comp = d.anterior.rotulo;
  const ate = d.anterior.ateHora ? ` (até ${d.anterior.ateHora})` : "";
  const canais = CANAIS_VG.map(([id, nome]) => [n.canais[id]?.pedidos || 0, nome.toLowerCase()]).filter(([q]) => q).map(([q, t]) => `${t} ${q}`).join(" · ");
  const pico = d.preparoPico;
  const abre = podeRelatoriosVg();
  const kpi = (rotulo, ic, valor, variacao, mini, sub, dica) => `
    <${abre ? "button type=\"button\" data-vg-rel" : "div"} class="card kpi vg-kpi" title="${escVg(dica)}${abre ? ". Toque para abrir Relatórios › Vendas" : ""}">
      <div class="kpi__rotulo"><span>${rotulo}</span><span class="vg-kpi__dir">${variacao}${icone(ic, "ic--sm")}</span></div>
      <span class="kpi__valor num">${valor}</span>
      ${mini}
      <span class="vg-kpi__sub">${sub}</span>
    </${abre ? "button" : "div"}>`;
  return `
    <div class="kpis vg-kpis">
      ${kpi("Faturamento", "moeda", reaisVg(n.faturamento), variacaoVg(n.faturamento, c.faturamento), minilinhaVg(pts.map((x) => x.valor), d.grafico.pontos.map((x) => x.anterior.valor)),
    `${escVg(comp)}: ${reaisVg(c.faturamento)}`, `Total de vendas do período, igual ao caixa (todas as formas, com o desconto dado). Comparado com ${comp}${ate}`)}
      ${kpi("Pedidos", "pedidos", String(n.pedidos), variacaoVg(n.pedidos, c.pedidos), minilinhaVg(pts.map((x) => x.pedidos)),
    canais || "nenhum pedido", "Vendas do período (a mesa dividida em vários pagamentos conta uma vez)")}
      ${kpi("Ticket médio", "alvo", reaisVg(n.ticket), variacaoVg(n.ticket, c.ticket), minilinhaVg(pts.map((x) => (x.pedidos ? x.ticket : null))),
    `${escVg(comp)}: ${reaisVg(c.ticket)}`, "Faturamento dividido pelos pedidos")}
      ${kpi("Tempo de preparo", "relogio", n.preparo != null ? `${n.preparo} min` : "—", variacaoVg(n.preparo, c.preparo, { menorMelhor: true, minutos: true }), minilinhaVg(pts.map((x) => x.preparo)),
    pico ? `pico ${escVg(pico.rotulo)}: ${pico.minutos} min` : `${escVg(comp)}: ${c.preparo != null ? `${c.preparo} min` : "—"}`, "Do pedido feito até ficar pronto, só o que passa pela cozinha")}
    </div>`;
}

/* ==========================================================================
   4. GRÁFICO DE FATURAMENTO (com a linha tracejada da comparação)
   Passando o mouse (ou o dedo): o valor e os pedidos do ponto e da comparação.
   ========================================================================== */
const GRAF_VG = { L: 640, A: 220, m: { e: 48, d: 14, t: 16, b: 28 } };
function escalaVg(pontos) {
  const { L, A, m } = GRAF_VG;
  const max = topoDoEixo(Math.max(...pontos.flatMap((p) => [p.futuro ? 0 : p.valor, p.anterior.valor]).map((v) => v / 100)));
  return {
    max,
    x: (i) => m.e + (i * (L - m.e - m.d)) / Math.max(1, pontos.length - 1),
    y: (c) => m.t + (1 - c / 100 / max) * (A - m.t - m.b),
    passo: (L - m.e - m.d) / Math.max(1, pontos.length - 1),
  };
}
function graficoVg(d) {
  const pontos = d.grafico.pontos;
  const { L, A, m } = GRAF_VG;
  const s = escalaVg(pontos);
  const ate = pontos.filter((p) => !p.futuro).length;
  const caminho = (vals) => vals.map((v, i) => `${i ? "L" : "M"}${s.x(i).toFixed(1)},${s.y(v).toFixed(1)}`).join(" ");
  const atual = pontos.slice(0, ate).map((p) => p.valor);
  const linha = caminho(atual);
  const area = atual.length ? `${linha} L${s.x(atual.length - 1).toFixed(1)},${A - m.b} L${s.x(0).toFixed(1)},${A - m.b} Z` : "";
  const grades = [0, s.max / 2, s.max].map((v) => `
    <line x1="${m.e}" x2="${L - m.d}" y1="${s.y(v * 100)}" y2="${s.y(v * 100)}" stroke="var(--borda)" stroke-dasharray="${v ? "3 4" : "0"}"/>
    <text x="${m.e - 10}" y="${s.y(v * 100) + 4}" text-anchor="end">${v ? valorDoEixo(v) : "0"}</text>`).join("");
  const salto = pontos.length > 16 ? Math.ceil(pontos.length / 8) : pontos.length > 9 ? 2 : 1;
  const rotulos = pontos.map((p, i) => ((pontos.length - 1 - i) % salto === 0 ? `<text x="${s.x(i)}" y="${A - 6}" text-anchor="middle">${escVg(p.rotulo)}</text>` : "")).join("");
  const fim = atual.length ? { e: (s.x(atual.length - 1) / L) * 100, t: (s.y(atual[atual.length - 1]) / A) * 100 } : null;
  return `
    <svg viewBox="0 0 ${L} ${A}" preserveAspectRatio="none" role="img" aria-label="Faturamento ${d.grafico.por === "hora" ? "por hora" : "por dia"}, comparado com ${escVg(d.anterior.rotulo)}">
      ${grades}
      <path d="${caminho(pontos.map((p) => p.anterior.valor))}" class="vg-graf__ant" fill="none" vector-effect="non-scaling-stroke"/>
      ${area ? `<path d="${area}" class="vg-graf__area"/>` : ""}
      ${linha ? `<path d="${linha}" class="vg-graf__linha" fill="none" vector-effect="non-scaling-stroke"/>` : ""}
      ${rotulos}
      <line class="grafico__guia vg-graf__guia" x1="0" x2="0" y1="${m.t}" y2="${A - m.b}" vector-effect="non-scaling-stroke" visibility="hidden"/>
    </svg>
    ${fim ? `<span class="grafico__ponto grafico__ponto--fixo vg-graf__fim" style="left:${fim.e}%;top:${fim.t}%"></span>` : ""}
    <span class="grafico__ponto grafico__ponto--mouse" hidden></span>
    <div class="grafico__dica" hidden></div>`;
}

function ligarGraficoVg(caixa, d) {
  if (!caixa) return;
  const pontos = d.grafico.pontos;
  const { L, A, m } = GRAF_VG;
  const s = escalaVg(pontos);
  const ponto = caixa.querySelector(".grafico__ponto--mouse");
  const dica = caixa.querySelector(".grafico__dica");
  const guia = caixa.querySelector(".grafico__guia");
  const nomeAtual = d.grafico.por === "hora" ? (d.periodo.nome === "hoje" ? "Hoje" : "Ontem") : "No dia";
  const pedidos = (q) => `${q} ${q === 1 ? "pedido" : "pedidos"}`;
  const mostrar = (i) => {
    const p = pontos[i];
    const v = p.futuro ? p.anterior.valor : p.valor;
    const xv = s.x(i), yv = s.y(v);
    const esq = (xv / L) * 100, topo = (yv / A) * 100;
    ponto.hidden = false; dica.hidden = false; guia.setAttribute("visibility", "visible");
    ponto.style.left = `${esq}%`; ponto.style.top = `${topo}%`;
    guia.setAttribute("x1", xv); guia.setAttribute("x2", xv);
    const titulo = d.grafico.por === "hora" ? `${p.titulo}` : p.titulo;
    const ant = d.grafico.por === "hora" ? d.anterior.rotulo : p.anterior.titulo;
    dica.innerHTML = `<span class="grafico__dica-data">${escVg(titulo)}</span>
      ${p.futuro ? "" : `<strong>${reaisVg(p.valor)}</strong><span class="grafico__dica-vendas">${nomeAtual === "No dia" ? "" : `${nomeAtual} · `}${pedidos(p.pedidos)}</span>`}
      <span class="grafico__dica-vendas">${escVg(ant.charAt(0).toUpperCase() + ant.slice(1))}: ${reaisVg(p.anterior.valor)} · ${pedidos(p.anterior.pedidos)}</span>`;
    dica.style.left = `${esq}%`; dica.style.top = `${topo}%`;
    dica.classList.toggle("grafico__dica--esq", esq > 72);
    dica.classList.toggle("grafico__dica--dir", esq < 28);
    dica.classList.toggle("grafico__dica--baixo", topo < 34);
  };
  const esconder = () => {
    ponto.hidden = true; dica.hidden = true; guia.setAttribute("visibility", "hidden");
    if (vg.pendente) desenharVgSePuder();
  };
  const mover = (e) => {
    const r = caixa.getBoundingClientRect();
    const xv = ((e.clientX - r.left) / r.width) * L;
    mostrar(Math.min(pontos.length - 1, Math.max(0, Math.round((xv - m.e) / s.passo))));
  };
  caixa.addEventListener("pointermove", mover);
  caixa.addEventListener("pointerdown", mover);
  caixa.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") esconder(); });
}

function cardGraficoVg(d) {
  const nome = d.periodo.nome === "hoje" ? "hoje" : d.periodo.nome === "ontem" ? "ontem" : d.periodo.nome === "7dias" ? "7 dias" : "30 dias";
  return `
    <section class="card painel-card vg-graf" id="cardGrafico">
      <div class="painel-card__topo grafico__topo">
        <h3>Faturamento ${d.grafico.por === "hora" ? "por hora" : "por dia"}</h3>
        <div class="vg-legenda"><span><i class="vg-leg vg-leg--linha"></i>${nome}</span><span><i class="vg-leg vg-leg--ant"></i>${escVg(d.anterior.rotulo)}</span></div>
      </div>
      <div class="grafico vg-graf__desenho">${graficoVg(d)}</div>
    </section>`;
}

/* ==========================================================================
   5. CANAIS, CATEGORIAS, MAIS VENDIDOS E CAIXAS
   ========================================================================== */
function cardCanaisVg(d) {
  const n = d.numeros;
  const total = n.faturamento;
  const pct = (v) => (total ? (v * 100) / total : 0);
  return `
    <section class="card painel-card vg-canais">
      <h3>Por canal</h3>
      <div class="vg-canais__barra" role="img" aria-label="Divisão do faturamento por canal">${CANAIS_VG.map(([id, , cor]) => (n.canais[id]?.valor ? `<span style="width:${pct(n.canais[id].valor)}%;background:${cor}"></span>` : "")).join("") || `<span class="vg-canais__vazio"></span>`}</div>
      <div class="vg-lista">${CANAIS_VG.map(([id, nome, cor]) => `
        <div class="vg-lista__linha"><span class="vg-canal"><i style="background:${cor}"></i>${nome}</span><span class="num"><b>${reaisVg(n.canais[id]?.valor || 0)}</b> <span class="vg-fraco">${pctVg(pct(n.canais[id]?.valor || 0))}</span></span></div>`).join("")}
      </div>
      <div class="vg-lista vg-lista--extra">
        <div class="vg-lista__linha"><span class="vg-suave">Descontos dados</span><b class="num">${reaisVg(n.descontos)}</b></div>
        <div class="vg-lista__linha"><span class="vg-suave">Serviço da mesa</span><b class="num">${reaisVg(n.servico)}</b></div>
        <div class="vg-lista__linha"><span class="vg-suave">Cancelados</span><b class="num">${n.cancelados.qtd} · ${reaisVg(n.cancelados.valor)}</b></div>
      </div>
    </section>`;
}

function cardCategoriasVg(d) {
  const top = d.categorias.slice(0, 5);
  return `
    <section class="card painel-card vg-cats">
      <div class="painel-card__topo"><h3>Categorias</h3>${podeRelatoriosVg() && d.categorias.length ? `<button type="button" class="link-botao vg-link" data-vg-rel="categorias">ver todas</button>` : ""}</div>
      ${top.length ? `<div class="vg-lista">${top.map((k) => `
        <div class="vg-cat">
          <div class="vg-lista__linha"><span class="vg-texto-cortado" title="${escVg(k.nome)}">${escVg(k.nome)}</span><span class="num"><b>${reaisVg(k.valor)}</b> <span class="vg-fraco">${pctVg(k.pct)}</span></span></div>
          <div class="vg-trilho"><span style="width:${Math.max(1, k.pct)}%"></span></div>
        </div>`).join("")}</div>` : Fomito.vazio("Nenhuma venda no período.", { classe: "estado-vazio--compacto" })}
    </section>`;
}

function cardMaisVendidosVg(d) {
  const ordem = gostosVg().mais;
  const lista = d.maisVendidos[ordem] || [];
  return `
    <section class="card painel-card vg-mais">
      <div class="painel-card__topo"><h3>Mais vendidos</h3>
        <div class="filtros-forma" role="group" aria-label="Ordem dos mais vendidos">${[["quantidade", "Quantidade"], ["valor", "Valor"]].map(([id, nome]) => `<button type="button" class="chip-forma vg-chip-pequeno ${ordem === id ? "ativo" : ""}" aria-pressed="${ordem === id}" data-vg-mais="${id}">${nome}</button>`).join("")}</div>
      </div>
      ${lista.length ? `<div class="vg-lista vg-lista--ranking">${lista.map((p, i) => `
        <div class="vg-lista__linha"><span class="vg-rank"><span class="vg-rank__pos num">${i + 1}</span><span class="vg-texto-cortado" title="${escVg(p.nome)}">${escVg(p.nome)}</span></span>
          <span class="num vg-rank__valor">${ordem === "valor" ? `<b>${reaisVg(p.valor)}</b> <span class="vg-fraco">${p.qtd} un.</span>` : `<b>${p.qtd} un.</b> <span class="vg-fraco">${reaisVg(p.valor)}</span>`}</span></div>`).join("")}</div>`
    : Fomito.vazio("Nenhuma venda no período.", { classe: "estado-vazio--compacto" })}
    </section>`;
}

/* "Caixas": o saldo de cada caixa pelas MESMAS regras da página Caixas (saldoMostrado, caixa.js: o dinheiro nas gavetas,
   bolsas e cofre; o saldo inteiro nas contas e maquininhas). Só para quem vê os saldos. Substitui "Últimos pedidos". */
function linhaCaixasVg() {
  const caixas = Fomito.estado.caixa?.novo?.caixas || [];
  if (cego() || !caixas.length) return "";
  return `
    <section class="card painel-card vg-caixas" aria-label="Saldo dos caixas">
      <h3>Caixas</h3>
      <div class="vg-caixas__lista">${caixas.map((k) => `<span class="vg-caixas__item"><span class="vg-texto-cortado">${escVg(k.nome)}</span> <b class="num ${saldoMostrado(k) < 0 ? "valor-saida" : ""}">${reaisVg(saldoMostrado(k))}</b></span>`).join("")}</div>
      ${podeVer("caixa") ? `<button type="button" class="link-botao vg-link" data-vg-ir="caixa">abrir Caixas</button>` : ""}
    </section>`;
}

/* ==========================================================================
   DESENHO
   ========================================================================== */
function topoVg() {
  const g = gostosVg();
  const d = vg.dados;
  return `
    <div class="vg-topo">
      <span class="vg-topo__data">${d ? escVg(periodoTextoVg(d.periodo)) : ""}${d ? `<span class="vg-topo__comp" title="Os números são comparados com o mesmo período da semana anterior">× ${escVg(d.anterior.rotulo)}</span>` : ""}</span>
      <div class="filtros-forma vg-periodos" role="group" aria-label="Período">${PERIODOS_VG.map(([id, nome]) => `<button type="button" class="chip-forma ${g.periodo === id ? "ativo" : ""}" aria-pressed="${g.periodo === id}" data-vg-periodo="${id}">${nome}</button>`).join("")}</div>
    </div>`;
}

function desenharVg() {
  const secao = $('[data-secao="dashboard"].secao');
  if (!secao || secao.hidden) return;
  const d = vg.dados && vg.dados.periodo.nome === gostosVg().periodo ? vg.dados : null;
  secao.innerHTML = `
    ${topoVg()}
    ${faixaAgoraVg()}
    ${d ? `
      ${kpisVg(d)}
      <div class="vg-duas vg-duas--grafico">${cardGraficoVg(d)}${cardCanaisVg(d)}</div>
      <div class="vg-duas">${cardCategoriasVg(d)}${cardMaisVendidosVg(d)}</div>`
    : vg.erro ? `<div class="card painel-card"><p class="form-erro">${escVg(vg.erro)}</p></div>` : `<div class="card painel-card">${Fomito.carregando()}</div>`}
    ${linhaCaixasVg()}`;
  const desenho = secao.querySelector(".vg-graf__desenho");
  if (d && desenho) {
    /* Tela larga (TV, monitor grande): o desenho acompanha a largura do cartão, sem esticar as letras */
    if (larguraDoDesenho(GRAF_VG, desenho, 220)) return desenharVg();
    ligarGraficoVg(desenho, d);
  }
}

/** Página Visão geral: desenha com o que tem e pede os números quando faltam, envelheceram (1 min) ou entrou uma venda */
function renderDashboard() {
  const d = vg.dados;
  const velho = !d || d.periodo.nome !== gostosVg().periodo || Date.now() - vg.em > 60000 || assinaturaVendasVg() !== vg.assinatura;
  if (velho && !vg.carregando) carregarVg();
  desenharVgSePuder();
}
/* Com a dica do gráfico aberta (mouse ou dedo em cima), o redesenho espera: refazer a página sumiria com ela.
   Quando a dica fecha, desenha o que ficou pendente (revisão de 07/12) */
const dicaAbertaVg = () => !!document.querySelector('[data-secao="dashboard"].secao .vg-graf .grafico__dica:not([hidden])');
function desenharVgSePuder() {
  if (dicaAbertaVg()) { vg.pendente = true; return; }
  vg.pendente = false;
  desenharVg();
}
/* No toque, a dica fica aberta até tocar fora do gráfico: aí ela fecha e o redesenho pendente acontece */
document.addEventListener("pointerdown", (e) => {
  if (!dicaAbertaVg() || e.target.closest?.(".vg-graf__desenho")) return;
  const caixa = document.querySelector('[data-secao="dashboard"].secao .vg-graf__desenho');
  caixa.querySelector(".grafico__dica").hidden = true;
  caixa.querySelector(".grafico__ponto--mouse").hidden = true;
  caixa.querySelector(".grafico__guia").setAttribute("visibility", "hidden");
  if (vg.pendente) desenharVgSePuder();
});
/* O "há X min" da faixa anda sozinho, e os números são pedidos de novo a cada minuto com a página aberta */
setInterval(() => { if (!$('[data-secao="dashboard"].secao')?.hidden && document.visibilityState !== "hidden") renderDashboard(); }, 30000);

/* Pedidos na coluna certa: abre a página e leva o quadro até a coluna (com um destaque rápido) */
function irParaColunaPedidos(id) {
  abrirSecao("pedidos");
  const i = colunas.findIndex((c) => c.id === id);
  const coluna = document.querySelectorAll('[data-secao="pedidos"].secao .kanban .coluna')[i];
  if (!coluna) return;
  coluna.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "start" });
  coluna.classList.add("vg-destaque");
  setTimeout(() => coluna.classList.remove("vg-destaque"), 1600);
}

/* Relatórios › Vendas com o mesmo período (Hoje e 7 dias são chips de lá; os outros vão como datas) */
function abrirVendasVg(mais = null) {
  const p = vg.dados?.periodo;
  if (!p || typeof irParaRelatorios !== "function") return abrirSecao("relatorios");
  const hoje = diaHoje();
  const periodo = p.nome === "hoje" && p.de === hoje ? { periodo: "hoje" } : p.nome === "7dias" && p.ate === hoje ? { periodo: "7dias" } : { periodo: "personalizado", de: p.de, ate: p.ate };
  irParaRelatorios({ aba: "vendas", ...periodo, ...(mais ? { mais } : {}) });
}

/* ==========================================================================
   6. CLIQUES
   ========================================================================== */
document.addEventListener("click", (e) => {
  if (!e.target.closest?.('[data-secao="dashboard"].secao')) return;
  const periodo = e.target.closest("[data-vg-periodo]");
  if (periodo) {
    mudarGostosVg({ periodo: periodo.dataset.vgPeriodo });
    vg.dados = null;
    vg.erro = "";
    return renderDashboard();
  }
  const mais = e.target.closest("[data-vg-mais]");
  if (mais) { mudarGostosVg({ mais: mais.dataset.vgMais }); return desenharVg(); }
  const rel = e.target.closest("[data-vg-rel]");
  if (rel && podeRelatoriosVg()) return abrirVendasVg(rel.dataset.vgRel || null);
  const ir = e.target.closest("[data-vg-ir]");
  if (!ir) return;
  const [destino, coluna] = ir.dataset.vgIr.split(":");
  if (destino === "pedidos") return irParaColunaPedidos(coluna);
  /* Convênios já filtrados em "Fechamento chegou" (o filtro é da página Convênios, convenios.js) */
  if (destino === "convenios" && typeof filtroConvenios !== "undefined") filtroConvenios = "fechamento";
  abrirSecao(destino);
});
