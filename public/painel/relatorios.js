/* ==========================================================================
   FOMITO · PAINEL › RELATÓRIOS (redesenho aprovado pelo dono em 07/12/2026)
   --------------------------------------------------------------------------
   Carregado depois do financeiro.js (usa fin, finContas, moedaC, finEsc...)
   e antes do visao-geral.js e do painel.js.
   Quatro abas que são perguntas, no mesmo formato (números no topo com a
   variação, um gráfico e as tabelas embaixo):
     • Vendas    → quanto vendi, de quê e como pagaram (formas, o que mais vendeu,
                   clientes, canais, descontos)
     • Caixa     → onde está o dinheiro (fluxo diário, por categoria, entradas
                   por forma, saldo numa data, sessões e fechamentos)
     • A receber → maquininhas e convênios, por data
     • Equipe    → serviço por garçom; descontos e cancelamentos por pessoa
   Filtro único no topo, para todas as abas: período em chips, caixas,
   "Comparar com o período anterior" (do mesmo tamanho) e Exportar. Fica
   lembrado por pessoa; o filtro salvo das 9 abas antigas é convertido.
   Detalhe ao tocar numa linha ou barra: numa janela lateral (folha), igual em todas.
     1. Estado, filtro e conversão do filtro antigo
     2. Carregar (com o período anterior)
     3. Topo: filtro, abas e Exportar
     4. Abas (Vendas, Caixa, A receber, Equipe)
     5. Gráficos (vendas por dia; saldo do dia a dia)
     6. Detalhes (folha)
     7. Cliques

   Os números chegam prontos do servidor (src/caixa/relatorios.js), em CENTAVOS.
   Todo relatório do caixa fecha: saldo no início + entradas − saídas = saldo no fim.
   ========================================================================== */

/* ---------- 1. Estado e filtro ---------- */
const REL_PADRAO = { v: 2, aba: "vendas", caixas: "", periodo: "mes", de: "", ate: "", comparar: false, ignorarRepasses: true, visao: "dia", data: "",
  sub: "diario", mais: "categorias", rankingCli: "gasto", grafico: "valor" };
/* [id, nome, a pergunta que a aba responde] */
const REL_ABAS = [
  ["vendas", "Vendas", "Quanto vendi, de quê e como pagaram"],
  ["caixa", "Caixa", "Onde está o dinheiro: fluxo, saldos e fechamentos"],
  ["receber", "A receber", "Maquininhas e convênios, por data"],
  ["equipe", "Equipe", "Serviço, descontos e cancelamentos por pessoa"],
];
/* Caixa: as subseções (cada uma é um relatório do servidor). O 3º item é a explicação, no title */
const REL_SUBS = [
  ["diario", "Fluxo diário", "Entradas, saídas e o saldo no fim de cada dia"],
  ["categorias", "Por categoria", "Fluxo de caixa realizado por categoria"],
  ["formas", "Entradas por forma", "Tudo o que entrou nos caixas por forma de pagamento. Vendas em convênio contam quando o cliente paga"],
  ["saldos", "Saldo numa data", "Repasses não alteram o saldo total dos caixas: o valor sai de um caixa e entra em outro"],
  ["sessoes", "Sessões e fechamentos", "Cada sessão é o período entre a abertura e o fechamento de um caixa (gaveta ou bolsa)"],
];
const REL_PERIODOS = [["hoje", "Hoje"], ["7dias", "7 dias"], ["mes", "Este mês"], ["mes_anterior", "Mês passado"], ["personalizado", "Período"]];
/* Em quais relatórios o "Ignorar repasses" muda alguma coisa (no saldo numa data e nas sessões não muda) */
const REL_COM_REPASSE = ["categorias", "diario", "formas"];
/* As 9 abas de antes (até 07/12) → [aba nova, subseção do Caixa, "O que mais vendeu"] */
const REL_ABA_ANTIGA = {
  categorias: ["caixa", "categorias"], diario: ["caixa", "diario"], saldos: ["caixa", "saldos"], sessoes: ["caixa", "sessoes"],
  formas: ["vendas"], descontos: ["vendas"], receber: ["receber"], servico: ["equipe"], clientes: ["vendas", null, "clientes"],
};

/* Aba de clientes (o ranking): os números vêm de Fomito.clientes.lista(), que o servidor só manda a quem tem uma tela que usa
   o cadastro (src/estado.js: Clientes, Frente de caixa ou Pedidos). Com só a permissão de Relatórios a lista chega vazia,
   então o ranking aparece só para quem também vê a página Clientes (tela.clientes). Ele não usa caixa nem período. */
const relVeClientes = () => pode("tela.clientes");
/* Os valores dos relatórios: as rotas do servidor pedem Relatórios e Ver saldos (quem só tem Caixa, sem saldos, não recebe) */
const relVeValores = () => pode("caixa.saldos");
const relAbas = () => REL_ABAS;
const relMaisOpcoes = () => [["categorias", "Categorias"], ["produtos", "Produtos"], ...(relVeClientes() ? [["clientes", "Clientes"]] : [])];
const rel = { filtro: null, dados: null, anterior: null, erro: "", carregando: false, origemDetalhe: null };

const chaveFiltroRel = () => `fomito.filtroRel.${usuarioLogado.usuario || usuarioLogado.nome || ""}`;
/** O filtro salvo das abas antigas (sem a versão 2) vira o das abas novas: a aba e o período ("Ontem" vira "Hoje") */
function converterFiltroRel(salvo) {
  if (!salvo || typeof salvo !== "object") return {};
  if (salvo.v === 2) return salvo;
  const [aba, sub, mais] = REL_ABA_ANTIGA[salvo.aba] || ["vendas"];
  const novo = { ...salvo, v: 2, aba };
  if (sub) novo.sub = sub;
  if (mais) novo.mais = mais;
  /* "Ontem" não é chip agora: vira "Hoje" (uma data fixa ficaria presa no dia da conversão; revisão de 07/12) */
  if (salvo.periodo === "ontem") novo.periodo = "hoje";
  return novo;
}
function filtroRel() {
  if (rel.filtro) return rel.filtro;
  rel.filtro = { ...REL_PADRAO };
  try {
    const salvo = JSON.parse(localStorage.getItem(chaveFiltroRel()) || "null");
    if (salvo) {
      Object.assign(rel.filtro, converterFiltroRel(salvo));
      if (salvo.v !== 2) localStorage.setItem(chaveFiltroRel(), JSON.stringify(rel.filtro));
    }
  } catch { /* sem armazenamento */ }
  if (!REL_PERIODOS.some(([id]) => id === rel.filtro.periodo)) rel.filtro.periodo = REL_PADRAO.periodo;
  if (!REL_SUBS.some(([id]) => id === rel.filtro.sub)) rel.filtro.sub = REL_PADRAO.sub;
  return rel.filtro;
}
const lembrarFiltroRel = () => { try { localStorage.setItem(chaveFiltroRel(), JSON.stringify(rel.filtro)); } catch { /* sem armazenamento */ } };
const caixasDoRel = () => String(filtroRel().caixas || "").split(",").map(Number).filter((id) => id && finConta(id));
/* A aba e a opção lembradas que deixaram de valer (perdeu Clientes) voltam para a primeira */
function abaRelValida() {
  const f = filtroRel();
  if (!relAbas().some(([id]) => id === f.aba)) f.aba = REL_PADRAO.aba;
  if (!relMaisOpcoes().some(([id]) => id === f.mais)) f.mais = REL_PADRAO.mais;
  return f.aba;
}
const faltaData = () => { const f = filtroRel(); return f.aba !== "receber" && f.periodo === "personalizado" && (!f.de || !f.ate); };

/** Visão geral (e outros atalhos): abre Relatórios com o filtro dado (ex.: a aba Vendas com o mesmo período) */
function irParaRelatorios(mudanca) {
  Object.assign(filtroRel(), mudanca);
  lembrarFiltroRel();
  rel.dados = null;
  rel.anterior = null;
  abrirSecao("relatorios");
}

/* ---------- 2. Carregar ---------- */
/** Os parâmetros comuns (caixas e período) e, para cada relatório, os dele */
function consultaRel(tipo, periodo = null) {
  const f = filtroRel();
  const q = new URLSearchParams();
  if (f.caixas) q.set("caixas", caixasDoRel().join(","));
  if (tipo === "saldos") { if (f.data) q.set("data", f.data); return q.toString(); }
  if (tipo === "receber") return q.toString();
  const p = periodo || f;
  q.set("periodo", periodo ? "personalizado" : f.periodo);
  if (periodo || f.periodo === "personalizado") { q.set("de", p.de); q.set("ate", p.ate); }
  if (REL_COM_REPASSE.includes(tipo)) q.set("ignorarRepasses", f.ignorarRepasses ? "1" : "0");
  if (tipo === "categorias") q.set("visao", f.visao);
  return q.toString();
}
/** Os relatórios que a aba aberta mostra: [chave, tipo, compara com o período anterior?] */
function relatoriosDaAba() {
  const f = filtroRel();
  if (f.aba === "vendas") return [["vendas", "vendas", true], ["descontos", "descontos", false]];
  if (f.aba === "caixa") return [["diario", "diario", true], ...(f.sub !== "diario" ? [[f.sub, f.sub, false]] : [])];
  if (f.aba === "receber") return [["receber", "receber", false]];
  return [["servico", "servico", true], ["equipe", "equipe", true]];
}
/** O período anterior do mesmo tamanho, logo antes do escolhido */
function periodoAnteriorRel(p) {
  const dia = (iso, n) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + n); return diaLocal(d); };
  const dias = Math.round((new Date(`${p.ate}T12:00:00`) - new Date(`${p.de}T12:00:00`)) / 86400000) + 1;
  return { de: dia(p.de, -dias), ate: dia(p.de, -1) };
}

let pedidoRel = 0;
async function carregarRel() {
  if (faltaData() || !relVeValores()) { rel.dados = null; return; }
  const meu = ++pedidoRel;
  const lista = relatoriosDaAba();
  const f = filtroRel();
  rel.carregando = true;
  try {
    const atuais = await Promise.all(lista.map(([, tipo]) => Fomito.api("GET", `/financeiro/relatorios/${tipo}?${consultaRel(tipo)}`)));
    if (meu !== pedidoRel) return;
    rel.dados = Object.fromEntries(lista.map(([k], i) => [k, atuais[i]]));
    rel.anterior = null;
    rel.erro = "";
    const periodo = atuais.find((r) => r?.periodo)?.periodo;
    if (f.comparar && periodo) {
      desenharRelatorios();
      const ant = periodoAnteriorRel(periodo);
      const comp = lista.filter(([, , c]) => c);
      const antes = await Promise.all(comp.map(([, tipo]) => Fomito.api("GET", `/financeiro/relatorios/${tipo}?${consultaRel(tipo, ant)}`)));
      if (meu !== pedidoRel) return;
      rel.anterior = { periodo: ant, ...Object.fromEntries(comp.map(([k], i) => [k, antes[i]])) };
    }
  } catch (err) { if (meu === pedidoRel) { rel.dados = null; rel.erro = err.message; } }
  if (meu === pedidoRel) rel.carregando = false;
}

async function renderRelatorios() {
  const secao = $('[data-secao="relatorios"].secao');
  if (!fin.contas) secao.innerHTML = `<div class="card painel-card">${Fomito.carregando()}</div>`;
  await carregarBaseFin();
  if (filtroRel().caixas) filtroRel().caixas = caixasDoRel().join(",");
  abaRelValida();
  desenharRelatorios();
  await carregarRel();
  desenharRelatorios();
}

const mudarFiltroRel = (mudanca) => {
  Object.assign(filtroRel(), mudanca);
  lembrarFiltroRel();
  rel.dados = null;
  rel.anterior = null;
  desenharRelatorios();
  carregarRel().then(desenharRelatorios);
};

/* ---------- Ajudantes de texto e número ---------- */
const MESES_REL = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const DIAS_SEMANA_REL = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const rotuloColRel = (id) => (id.length === 7 ? `${MESES_REL[Number(id.slice(5, 7)) - 1]}/${id.slice(2, 4)}` : `${id.slice(8, 10)}/${id.slice(5, 7)}`);
const semanaRel = (iso) => DIAS_SEMANA_REL[new Date(`${iso}T12:00:00`).getDay()];
const periodoTextoRel = (p) => (!p ? "" : p.de === p.ate ? dataInteira(p.de) : `${dataInteira(p.de)} a ${dataInteira(p.ate)}`);
const periodoCurtoRel = (p) => (!p ? "" : p.de === p.ate ? diaCurtoFin(p.de) : `${diaCurtoFin(p.de)} a ${diaCurtoFin(p.ate)}`);
/* Negativo como "− R$ 10,00" (padrão do sistema) */
/* Negativo como "− R$ 10,00": o Fomito.moeda já põe o sinal (com espaço que não quebra) */
const reaisRel = (c) => moedaC(c);
const pctRel = (p) => `${String(Math.round(p * 10) / 10).replace(".", ",")}%`;
/* Valor na tabela: zero vira um traço clarinho (a tabela fica limpa) */
const celRel = (c, classe = "", rotulo = "") => `<td class="dir num ${classe} ${c < 0 ? "valor-saida" : ""}"${rotulo ? ` data-rotulo="${rotulo}"` : ""}>${c ? reaisRel(c) : `<span class="rel-zero">–</span>`}</td>`;
/* No fluxo por categoria (muitas colunas) o valor vai sem o "R$" (o título já diz que é em reais) */
const celNumRel = (c, classe = "") => `<td class="dir num ${classe} ${c < 0 ? "valor-saida" : ""}">${c ? (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : `<span class="rel-zero">–</span>`}</td>`;
/* Eixo do gráfico: "R$ 1,2 mil" */
const curtoRel = (c) => {
  const v = c / 100, a = Math.abs(v);
  const t = a >= 1e6 ? `${String(+(a / 1e6).toFixed(1)).replace(".", ",")} mi` : a >= 1000 ? `${String(+(a / 1000).toFixed(1)).replace(".", ",")} mil` : String(Math.round(a));
  return `${v < 0 ? "−" : ""}${t}`;
};
const nomeCaixasRel = (r) => (r.todos ? "Todos os caixas" : r.caixas.map((id) => finConta(id)?.nome || "").join(", "));
const NOMES_CANAL_REL = { entrega: "Entrega", retirada: "Retirada", mesa: "Mesa", frente: "Frente de caixa" };

/** Variação contra o período anterior (só com "Comparar" ligado): ▲/▼, verde quando é bom */
function variacaoRel(atual, antes, { menorMelhor = false } = {}) {
  if (antes == null || atual == null) return "";
  if (!antes) return `<span class="rl-var" title="Sem valor no período anterior">—</span>`;
  const p = Math.round(((atual - antes) / Math.abs(antes)) * 100);
  if (!p) return `<span class="rl-var">= 0%</span>`;
  const bom = menorMelhor ? p < 0 : p > 0;
  return `<span class="rl-var ${bom ? "rl-var--bom" : "rl-var--ruim"}">${p > 0 ? "▲" : "▼"} ${Math.abs(p)}%</span>`;
}
/** Um número do topo: rótulo + ícone, o valor, a variação e uma linha curta; a explicação no title */
const kpiRel = ({ rotulo, ic, valor, variacao = "", sub = "", dica = "", classe = "" }) => `
  <div class="card kpi rl-kpi ${classe}" ${dica ? `title="${finEsc(dica)}"` : ""}>
    <div class="kpi__rotulo"><span>${rotulo}</span><span class="rl-kpi__dir">${variacao}${icone(ic, "ic--sm")}</span></div>
    <span class="kpi__valor num">${valor}</span>
    ${sub ? `<span class="rl-kpi__sub">${sub}</span>` : ""}
  </div>`;
/* Vazio e carregando: os componentes comuns (Fomito.vazio e Fomito.carregando, guia de design) */
const vazioRel = (t) => Fomito.vazio(t, { classe: "estado-vazio--compacto" });

/* ==========================================================================
   3. TOPO: filtro único, abas e Exportar
   ========================================================================== */
function filtroCaixasRel() {
  const ids = caixasDoRel();
  const nomes = ids.map((id) => finConta(id).nome);
  const resumo = !ids.length ? "Todos os caixas" : ids.length === 1 ? nomes[0] : `${ids.length} caixas`;
  return `
    <details class="fin-multi rl-caixas" ${fin.multiAberto ? "open" : ""}>
      <summary class="chip-forma ${ids.length ? "ativo" : ""}" title="${finEsc(nomes.join(", ") || "Todos os caixas")}"><span class="fin-multi__resumo">${finEsc(resumo)}</span>${icone("baixo", "ic--sm")}</summary>
      <div class="fin-multi__lista">
        <label class="check-linha fin-multi__todos"><input type="checkbox" data-caixa-rel="" ${!ids.length ? "checked" : ""}> Todos os caixas</label>
        ${finContas().map((k) => `<label class="check-linha"><input type="checkbox" data-caixa-rel="${k.id}" ${ids.includes(k.id) ? "checked" : ""}> <span>${finEsc(k.nome)}${k.ativo ? "" : ` <span class="fraco">(desativado)</span>`}</span></label>`).join("")}
      </div>
    </details>`;
}

/* Exportar: o mesmo menu de Movimentações e Fechamentos; um par CSV/PDF para cada relatório da aba */
function exportaveisRel() {
  const f = filtroRel();
  if (f.aba === "vendas") return [["vendas", "Vendas"], ["descontos", "Descontos e acréscimos"]];
  if (f.aba === "caixa") return REL_SUBS.map(([id, nome]) => [id, nome]);
  if (f.aba === "receber") return [["receber", "A receber"]];
  return [["servico", "Serviço por garçom"], ["equipe", "Descontos e cancelamentos por pessoa"]];
}
function exportarRel() {
  if (!pode("exportar") || faltaData() || !relVeValores()) return "";
  /* O componente comum (Fomito.menuExportar, o mesmo de Movimentações e Fechamentos), com um título por relatório da aba */
  return `<span class="rl-exportar">${Fomito.menuExportar(exportaveisRel().flatMap(([tipo, nome]) => {
    const q = consultaRel(tipo);
    return [
      { titulo: nome },
      { texto: "Planilha (CSV)", icone: "nota", href: `/api/financeiro/relatorios/${tipo}/exportar?formato=csv&${q}`, download: true, title: "Planilha para o Excel, com os filtros no cabeçalho" },
      { texto: "PDF para imprimir", icone: "impressora", href: `/api/financeiro/relatorios/${tipo}/exportar?formato=pdf&${q}`, novaAba: true, title: "Abre a página pronta para imprimir ou salvar em PDF" },
    ];
  }))}</span>`;
}

function filtrosRel() {
  const f = filtroRel();
  const semPeriodo = f.aba === "receber";
  const ant = rel.anterior?.periodo;
  return `
    <div class="rl-filtro">
      <div class="filtros-forma rl-periodos" role="group" aria-label="Período" ${semPeriodo ? `title="A receber vai de hoje em diante: o período não se aplica"` : ""}>
        ${REL_PERIODOS.map(([id, nome]) => `<button type="button" class="chip-forma ${f.periodo === id ? "ativo" : ""}" aria-pressed="${f.periodo === id}" data-periodo-rel="${id}" ${semPeriodo ? "disabled" : ""}>${nome}</button>`).join("")}
      </div>
      ${f.periodo === "personalizado" && !semPeriodo ? `
        <span class="rl-datas">
          <input type="date" class="input" data-filtro-rel="de" value="${f.de}" max="${diaHoje()}" aria-label="De">
          <span class="fraco">a</span>
          <input type="date" class="input" data-filtro-rel="ate" value="${f.ate}" max="${diaHoje()}" aria-label="Até">
        </span>` : ""}
      <span class="rl-filtro__sep" aria-hidden="true"></span>
      ${filtroCaixasRel()}
      <button type="button" class="chip-forma ${f.comparar ? "ativo" : ""}" aria-pressed="${f.comparar}" data-comparar-rel ${semPeriodo ? "disabled" : ""}
        title="${ant ? `Compara com ${periodoTextoRel(ant)}` : "Mostra a variação contra o período anterior, do mesmo tamanho"}">Comparar com o período anterior</button>
      ${exportarRel()}
    </div>`;
}

function abasRel() {
  const f = filtroRel();
  return `<nav class="rl-abas" aria-label="Relatórios">${relAbas().map(([id, nome, pergunta]) => `
    <button type="button" class="rl-aba ${f.aba === id ? "ativo" : ""}" aria-pressed="${f.aba === id}" data-aba-rel="${id}" title="${pergunta}">
      <strong>${nome}</strong><span>${pergunta}</span>
    </button>`).join("")}</nav>`;
}

/* ==========================================================================
   4. ABAS
   ========================================================================== */
function desenharRelatorios() {
  const secao = $('[data-secao="relatorios"].secao');
  if (!secao || secao.hidden) return;
  const f = filtroRel();
  abaRelValida();
  const d = rel.dados;
  let corpo;
  if (!relVeValores()) {
    corpo = `<div class="card painel-card">${vazioRel("Seu acesso não permite ver os valores dos relatórios.")}</div>${relVeClientes() ? relClientes() : ""}`;
  } else if (faltaData()) corpo = `<div class="card painel-card">${vazioRel("Selecione as datas inicial e final.")}</div>`;
  else if (rel.erro) corpo = `<div class="card painel-card"><p class="form-erro">${finEsc(rel.erro)}</p></div>`;
  else if (!d || !relatoriosDaAba().every(([k]) => d[k])) corpo = `<div class="card painel-card">${Fomito.carregando()}</div>`;
  else corpo = ({ vendas: abaVendas, caixa: abaCaixa, receber: abaReceber, equipe: abaEquipe })[f.aba](d, rel.anterior);
  secao.innerHTML = `
    ${relVeValores() ? filtrosRel() : ""}
    ${abasRel()}
    ${corpo}`;
  if (d && f.aba === "vendas" && d.vendas) ligarBarrasRel(secao.querySelector(".rl-barras"));
  if (d && f.aba === "caixa" && d.diario) {
    /* Tela larga: o desenho acompanha a largura do cartão (as letras não esticam) */
    if (larguraDoDesenho(GRAF_REL, secao.querySelector(".rel-grafico"), 300)) return desenharRelatorios();
    ligarGraficoRel(secao.querySelector(".rel-grafico"), d.diario.dias);
  }
}

/* ---------- Vendas ---------- */
function abaVendas(d, ant) {
  const r = d.vendas, t = r.totais, a = ant?.vendas?.totais;
  const pctVendas = (v) => (t.vendas ? pctRel((v * 100) / t.vendas) : "0%");
  return `
    <div class="rl-kpis rl-kpis--5">
      ${kpiRel({ rotulo: "Vendas", ic: "moeda", valor: reaisRel(t.vendas), variacao: variacaoRel(t.vendas, a?.vendas), sub: `${t.pedidos} ${t.pedidos === 1 ? "venda" : "vendas"}`, dica: "Total de vendas do período, igual ao caixa (todas as formas, com o desconto dado)" })}
      ${kpiRel({ rotulo: "Taxas", ic: "cartao", valor: reaisRel(t.taxa), variacao: variacaoRel(t.taxa, a?.taxa, { menorMelhor: true }), sub: `${pctVendas(t.taxa)} das vendas`, dica: "Taxas das maquininhas: a taxa de cada forma na hora da venda" })}
      ${kpiRel({ rotulo: "Líquido", ic: "conta", valor: reaisRel(t.liquido), variacao: variacaoRel(t.liquido, a?.liquido), dica: "Vendas menos as taxas das maquininhas" })}
      ${kpiRel({ rotulo: "Descontos", ic: "nota", valor: reaisRel(t.descontos), variacao: variacaoRel(t.descontos, a?.descontos, { menorMelhor: true }), sub: `${t.qtdDescontos} ${t.qtdDescontos === 1 ? "venda" : "vendas"} · ${pctVendas(t.descontos)}`, dica: "Descontos dados nas vendas, com as correções de valor" })}
      ${kpiRel({ rotulo: "Ticket médio", ic: "alvo", valor: reaisRel(t.ticket), variacao: variacaoRel(t.ticket, a?.ticket), sub: a ? `anterior: ${reaisRel(a.ticket)}` : "", dica: "Vendas divididas pela quantidade de vendas" })}
    </div>
    ${cardVendasPorDia(r, ant?.vendas)}
    <div class="rl-duas">
      ${cardFormasRel(r)}
      ${cardMaisVendidoRel(r)}
    </div>
    ${cardCanaisRel(r)}
    ${cardDescontosRel(d.descontos)}`;
}

function cardFormasRel(r) {
  return `
    <section class="card painel-card">
      <div class="painel-card__topo"><h3>Formas de pagamento</h3></div>
      ${r.formas.length ? `<div class="tabela-rolagem"><table class="tabela rl-tabela">
        <thead><tr><th>Forma</th><th class="dir">Vendas</th><th class="dir">Taxa</th><th class="dir">Líquido</th><th class="dir">%</th></tr></thead>
        <tbody>${r.formas.map((x) => `
          <tr class="linha-clicavel" tabindex="0" data-detalhe-rel="forma" data-valor="${finEsc(x.forma)}" title="Ver as vendas em ${finEsc(x.nome)}">
            <td data-rotulo="Forma"><span class="forte">${finEsc(x.nome)}</span> <span class="fraco pequeno">${x.qtd}</span></td>
            ${celRel(x.valor, "", "Vendas")}${x.forma === "convenio" ? `<td class="dir num fraco" data-rotulo="Taxa">—</td>` : celRel(x.taxa, "suave", "Taxa")}
            <td class="dir num forte" data-rotulo="Líquido">${reaisRel(x.liquido)}</td><td class="dir num" data-rotulo="%">${pctRel(x.pct)}</td>
          </tr>`).join("")}</tbody>
        <tfoot><tr class="rel-resultado"><td>Total</td>${celRel(r.totais.vendas)}${celRel(r.totais.taxa)}<td class="dir num">${reaisRel(r.totais.liquido)}</td><td class="dir num">100%</td></tr></tfoot>
      </table></div>` : vazioRel("Nenhuma venda neste período.")}
    </section>`;
}

function cardMaisVendidoRel(r) {
  const f = filtroRel();
  const opcoes = relMaisOpcoes();
  const mais = opcoes.some(([id]) => id === f.mais) ? f.mais : "categorias";
  const chips = `<div class="filtros-forma" role="group" aria-label="O que mais vendeu">${opcoes.map(([id, nome]) => `<button type="button" class="chip-forma rl-chip-pequeno ${mais === id ? "ativo" : ""}" aria-pressed="${mais === id}" data-mais-rel="${id}">${nome}</button>`).join("")}</div>`;
  let tabela;
  if (mais === "clientes") tabela = corpoClientesRel();
  else if (mais === "produtos") {
    tabela = r.produtos.length ? `<div class="tabela-rolagem"><table class="tabela rl-tabela">
      <thead><tr><th>Produto</th><th class="dir">Qtd.</th><th class="dir">Vendas</th></tr></thead>
      <tbody>${r.produtos.slice(0, 20).map((p) => `<tr><td data-rotulo="Produto">${finEsc(p.nome)}</td><td class="dir num" data-rotulo="Qtd.">${p.qtd}</td>${celRel(p.valor, "", "Vendas")}</tr>`).join("")}</tbody>
    </table></div>` : vazioRel("Nenhum produto vendido neste período.");
  } else {
    tabela = r.categorias.length ? `<div class="tabela-rolagem"><table class="tabela rl-tabela">
      <thead><tr><th>Categoria</th><th class="dir">Qtd.</th><th class="dir">Vendas</th><th class="rl-col-barra">Participação</th></tr></thead>
      <tbody>${r.categorias.map((k) => `
        <tr class="linha-clicavel" tabindex="0" data-detalhe-rel="categoria" data-valor="${finEsc(k.id)}" title="Ver os produtos de ${finEsc(k.nome)}">
          <td data-rotulo="Categoria"><span class="forte">${finEsc(k.nome)}</span></td><td class="dir num" data-rotulo="Qtd.">${k.qtd}</td>${celRel(k.valor, "", "Vendas")}
          <td class="rl-col-barra" data-rotulo="Participação"><span class="rl-barra-pct"><span class="vg-trilho"><span style="width:${Math.max(1, k.pct)}%"></span></span><span class="num pequeno">${pctRel(k.pct)}</span></span></td>
        </tr>`).join("")}</tbody>
    </table></div>` : vazioRel("Nenhum produto vendido neste período.");
  }
  return `
    <section class="card painel-card">
      <div class="painel-card__topo rl-topo-quebra"><h3>O que mais vendeu</h3>${chips}</div>
      ${tabela}
    </section>`;
}

function cardCanaisRel(r) {
  return `
    <section class="card painel-card">
      <div class="painel-card__topo"><h3 title="Entrega inclui a taxa de entrega; Mesa inclui o serviço">Por canal</h3></div>
      <div class="rl-canais">${["entrega", "retirada", "mesa", "frente"].map((id) => {
    const c = r.canais[id] || { valor: 0, pedidos: 0, ticket: 0 };
    return `<div class="rl-canal"><span class="vg-rotulo">${NOMES_CANAL_REL[id]}</span><strong class="num">${reaisRel(c.valor)}</strong><span class="num rl-kpi__sub">${c.pedidos} ${c.pedidos === 1 ? "pedido" : "pedidos"} · ticket ${reaisRel(c.ticket)}</span></div>`;
  }).join("")}</div>
      <div class="rl-linha-extra"><span>Serviço da mesa <b class="num">${reaisRel(r.totais.servico)}</b></span><span>Acréscimos <b class="num">${reaisRel(r.totais.acrescimos)}</b></span><span>Cancelados <b class="num">${r.totais.cancelados.qtd} · ${reaisRel(r.totais.cancelados.valor)}</b></span></div>
    </section>`;
}

/* ---------- Descontos e valores a mais (a antiga aba Descontos) ---------- */
function cardDescontosRel(r) {
  const t = r.totais;
  const dif = t.aMais - t.descontos;
  return `
    <section class="card painel-card">
      <div class="painel-card__topo rl-topo-quebra"><h3>Descontos e acréscimos</h3>
        <span class="rl-linha-extra rl-linha-extra--topo"><span ${t.devolvido ? `title="Já sem ${moedaC(t.devolvido)} devolvidos ao tirar pedidos de convênios"` : ""}>Descontos <b class="num valor-saida">${reaisRel(t.descontos)}</b> <span class="fraco">(${t.qtdDescontos})</span></span><span>Acréscimos <b class="num valor-entrada">${reaisRel(t.aMais)}</b> <span class="fraco">(${t.qtdAMais})</span></span><span>Diferença <b class="num ${dif < 0 ? "valor-saida" : ""}">${reaisRel(dif)}</b></span></span></div>
      <div class="tabela-rolagem">
        <table class="tabela rl-tabela">
          <thead><tr><th>Dia</th><th>Venda</th><th>Responsável</th><th>Forma</th><th class="dir">Pedido</th><th class="dir">Cobrado</th><th class="dir">Diferença</th><th>Motivo</th></tr></thead>
          <tbody>${r.lista.map((x) => (x.devolvido ? linhaDevolvidoRel(x) : `
            <tr><td data-rotulo="Dia"><span class="forte">${diaCurtoFin(x.data)}</span></td><td data-rotulo="Venda">${finEsc(x.descricao || "-")}<br><span class="pequeno fraco">${finEsc(x.caixaNome)}</span></td><td class="nowrap" data-rotulo="Responsável">${finEsc(x.usuario || "-")}</td><td class="nowrap" data-rotulo="Forma">${FORMAS_FIN[x.forma] || "-"}</td>
              <td class="dir num suave" data-rotulo="Pedido">${moedaC(x.total)}</td><td class="dir num" data-rotulo="Cobrado">${moedaC(x.cobrado)}</td>
              <td class="dir num forte ${x.diferenca < 0 ? "valor-saida" : "valor-entrada"}" data-rotulo="Diferença">${x.diferenca > 0 ? "+" : "−"} ${moedaC(Math.abs(x.diferenca))}</td>
              <td class="suave" data-rotulo="Motivo">${x.correcao ? `<span class="tag tag--amarelo">Correção de pagamento</span> <span class="pequeno">pago antes ${moedaC(x.pagoAntes)}</span><br>` : ""}${finEsc(x.motivo)}</td></tr>`)).join("") || `<tr><td colspan="8" class="suave rel-vazio">Nenhuma venda com desconto ou acréscimo neste período.</td></tr>`}</tbody>
        </table>
      </div>
    </section>`;
}

/* Desconto devolvido no convênio (decisão do dono, 07/12): linha negativa, no dia em que o pedido foi tirado */
const linhaDevolvidoRel = (x) => `
  <tr class="rl-devolvido"><td data-rotulo="Dia"><span class="forte">${diaCurtoFin(x.data)}</span></td><td data-rotulo="Venda">${finEsc(x.descricao)}</td><td data-rotulo="Responsável">${finEsc(x.usuario || "-")}</td><td></td><td></td><td></td>
    <td class="dir num forte" data-rotulo="Diferença">${moedaC(-x.devolvido)}</td>
    <td class="suave" data-rotulo="Motivo"><span class="tag tag--cinza">Desconto devolvido</span><br>${finEsc(x.motivo)}</td></tr>`;

/* ---------- Clientes: os 5 que mais gastam, mais pedem ou são mais frequentes (o ranking que era da página Clientes) ----------
   Uma tabela curta com o seletor do critério (fica lembrado com os filtros). Clique na linha abre a ficha. Não usa o período. */
const RANKINGS_CLI = {
  gasto: { nome: "Gasta mais", coluna: "gasto", valor: (c) => c.gasto },
  pedidos: { nome: "Pede mais", coluna: "pedidos", valor: (c) => c.pedidos },
  frequencia: { nome: "Mais frequente", coluna: "em60", valor: (c) => c.ultimos60 || 0 },
};
/** Os 5 primeiros do critério (só quem tem valor; empate pelo nome) */
function topClientesRel(lista, criterio) {
  const r = RANKINGS_CLI[criterio] || RANKINGS_CLI.gasto;
  return lista.filter((c) => r.valor(c) > 0)
    .sort((a, b) => r.valor(b) - r.valor(a) || String(a.nome).localeCompare(String(b.nome), "pt-BR"))
    .slice(0, 5);
}
function corpoClientesRel() {
  const f = filtroRel();
  const criterio = RANKINGS_CLI[f.rankingCli] ? f.rankingCli : "gasto";
  const top = topClientesRel(Fomito.clientes.lista(), criterio);
  const col = RANKINGS_CLI[criterio].coluna;
  const destaque = (id) => (id === col ? "forte rel-ranking__criterio" : "");
  return `
    <div class="segmentado segmentado--sm rl-ranking" role="tablist" aria-label="Critério do ranking" title="Desde o cadastro de cada cliente: o período não se aplica">
      ${Object.entries(RANKINGS_CLI).map(([id, r]) => `<button type="button" class="${criterio === id ? "ativo" : ""}" role="tab" aria-selected="${criterio === id}" data-ranking-rel="${id}">${r.nome}</button>`).join("")}
    </div>
    ${top.length ? `
    <div class="tabela-rolagem">
      <table class="tabela rel-ranking rl-tabela">
        <thead><tr><th>Posição</th><th>Cliente</th><th class="dir">Pedidos</th><th class="dir">Em 60 dias</th><th class="dir">Gasto total</th></tr></thead>
        <tbody>${top.map((c, i) => `
          <tr class="linha-clicavel" data-cliente-rel="${c.telefone}">
            <td data-rotulo="Posição"><span class="ranking__pos ranking__pos--${i + 1}">${i + 1}º</span></td>
            <td data-rotulo="Cliente"><span class="forte">${finEsc(c.nome)}</span></td>
            <td class="dir num ${destaque("pedidos")}" data-rotulo="Pedidos">${c.pedidos}</td>
            <td class="dir num ${destaque("em60")}" data-rotulo="Em 60 dias">${c.ultimos60 || 0}</td>
            <td class="dir num ${destaque("gasto")}" data-rotulo="Gasto total">${moeda(c.gasto)}</td>
          </tr>`).join("")}</tbody>
      </table>
    </div>` : vazioRel("Nenhum cliente com pedidos.")}`;
}
/** O ranking sozinho (sem os valores do caixa: quem não vê os saldos e vê Clientes) */
const relClientes = () => `<div class="card painel-card"><div class="painel-card__topo"><h3>Ranking dos clientes</h3></div>${corpoClientesRel()}</div>`;

/* ---------- Caixa ---------- */
/* Os números do topo: saldo no início + entradas − saídas = saldo no fim (com a variação de entradas e saídas) */
function contaRel({ saldoInicial, entradas, saidas, repasses, saldoFinal }, ant = null) {
  const op = (t) => `<span class="rel-op" aria-hidden="true">${t}</span>`;
  const card = (rotulo, ic, valor, classe, variacao = "", nota = "") => kpiRel({ rotulo, ic, valor: reaisRel(valor), variacao, sub: nota, classe: `rel-kpi ${classe}` });
  return `
    <div class="rel-conta">
      ${card("Saldo inicial", "conta", saldoInicial, "")}
      ${op("+")}${card("Entradas", "sobe", entradas, "rel-kpi--entrada", ant ? variacaoRel(entradas, ant.entradas) : "")}
      ${op("−")}${card("Saídas", "desce", saidas, "rel-kpi--saida", ant ? variacaoRel(saidas, ant.saidas, { menorMelhor: true }) : "")}
      ${repasses ? `${op(repasses > 0 ? "+" : "−")}${card("Repasses", "trocar", Math.abs(repasses), "rel-kpi--repasse", "", repasses > 0 ? "recebidos de outros caixas" : "enviados a outros caixas")}` : ""}
      ${op("=")}${card("Saldo final", "dinheiro", saldoFinal, "rel-kpi--total")}
    </div>`;
}

function abaCaixa(d, ant) {
  const f = filtroRel();
  const r = d.diario;
  const rep = r.ignorarRepasses && r.dias.some((x) => x.repasses);
  const opcoes = [];
  if (REL_COM_REPASSE.includes(f.sub)) opcoes.push(`<label class="check-linha" title="Oculta os repasses (envio ao cofre, reforço de troco, depósito) das entradas e saídas. O saldo dos caixas não é alterado."><input type="checkbox" data-check-rel="ignorarRepasses" ${f.ignorarRepasses ? "checked" : ""}> Ignorar repasses</label>`);
  if (f.sub === "categorias") opcoes.push(`<div class="segmentado segmentado--sm rel-visao" role="tablist" aria-label="Colunas">${[["dia", "Por dia"], ["mes", "Por mês"]].map(([id, nome]) => `<button type="button" class="${f.visao === id ? "ativo" : ""}" data-visao-rel="${id}">${nome}</button>`).join("")}</div>`);
  if (f.sub === "saldos") opcoes.push(`<label class="rl-data" title="Saldo no fim do dia"><input type="date" class="input" data-filtro-rel="data" value="${f.data || d.saldos?.data || diaHoje()}" max="${diaLocal(Date.now())}" aria-label="Saldo no fim do dia"></label>`);
  const corpos = { diario: () => tabelaDiarioRel(r, rep), categorias: () => relCategorias(d.categorias), formas: () => relFormas(d.formas), saldos: () => relSaldos(d.saldos), sessoes: () => relSessoes(d.sessoes) };
  return `
    ${contaRel({ saldoInicial: r.saldoInicial, entradas: r.totais.entradas, saidas: r.totais.saidas, repasses: r.totais.repasses, saldoFinal: r.saldoFinal }, ant?.diario?.totais)}
    <section class="card painel-card">
      <div class="painel-card__topo grafico__topo">
        <div class="pilha gap-2"><h3>Saldo no fim de cada dia</h3>
          <span class="pequeno suave">${finEsc(nomeCaixasRel(r))}${r.menor && r.dias.length > 1 ? ` · menor: ${moedaC(r.menor.saldo)} em ${diaCurtoFin(r.menor.data)} · maior: ${moedaC(r.maior.saldo)} em ${diaCurtoFin(r.maior.data)}` : ""}</span></div>
        <div class="rel-legenda"><span><i class="rel-leg rel-leg--linha"></i>Saldo</span><span><i class="rel-leg rel-leg--ent"></i>Dia positivo</span><span><i class="rel-leg rel-leg--sai"></i>Dia negativo</span></div>
      </div>
      <div class="grafico rel-grafico">${graficoSaldoRel(r.dias)}</div>
    </section>
    <div class="rl-subs">
      <div class="filtros-forma" role="group" aria-label="Seção do caixa">${REL_SUBS.map(([id, nome, dica]) => `<button type="button" class="chip-forma ${f.sub === id ? "ativo" : ""}" aria-pressed="${f.sub === id}" data-sub-rel="${id}" title="${dica}">${nome}</button>`).join("")}</div>
      ${opcoes.length ? `<div class="rl-subs__opcoes">${opcoes.join("")}</div>` : ""}
    </div>
    ${d[f.sub] || f.sub === "diario" ? corpos[f.sub]() : `<div class="card painel-card">${Fomito.carregando()}</div>`}`;
}

function tabelaDiarioRel(r, rep) {
  const movimentados = r.dias.filter((x) => x.qtd);
  return `
    <section class="card painel-card">
      <div class="painel-card__topo"><h3>Dia a dia</h3><span class="pequeno suave">${movimentados.length} ${movimentados.length === 1 ? "dia com movimento" : "dias com movimento"}</span></div>
      <div class="tabela-rolagem">
        <table class="tabela rel-tabela rl-tabela">
          <thead><tr><th>Dia</th><th class="dir">Entradas</th><th class="dir">Saídas</th>${rep ? `<th class="dir">Repasses</th>` : ""}<th class="dir">Resultado</th><th class="dir">Saldo no fim do dia</th></tr></thead>
          <tbody>${[...r.dias].reverse().map((x) => `
            <tr class="${x.qtd ? "" : "rel-dia-parado"}">
              <td data-rotulo="Dia"><span class="forte">${diaCurtoFin(x.data)}</span> <span class="pequeno fraco">${semanaRel(x.data)}</span></td>
              ${celRel(x.entradas, "valor-entrada", "Entradas")}${celRel(x.saidas, "valor-saida", "Saídas")}${rep ? celRel(x.repasses, "", "Repasses") : ""}
              ${celRel(x.resultado, "forte", "Resultado")}
              <td class="dir num forte ${x.saldoFinal < 0 ? "valor-saida" : ""}" data-rotulo="Saldo no fim do dia">${reaisRel(x.saldoFinal)}</td>
            </tr>`).join("")}</tbody>
          <tfoot><tr class="rel-resultado"><td>Total</td>${celRel(r.totais.entradas, "valor-entrada")}${celRel(r.totais.saidas, "valor-saida")}${rep ? celRel(r.totais.repasses) : ""}${celRel(r.totais.resultado)}<td class="dir num">${reaisRel(r.saldoFinal)}</td></tr></tfoot>
        </table>
      </div>
    </section>`;
}

/* ---------- Caixa › Por categoria (10.1, o fluxo realizado) ---------- */
function relCategorias(r) {
  const cols = r.colunas;
  const linha = (nome, valores, total, classe = "") => `
    <tr class="${classe}"><th scope="row">${nome}</th>${valores.map((v) => celNumRel(v)).join("")}${celNumRel(total, "rel-col-total")}</tr>`;
  const lado = (titulo, l, classe) => [
    `<tr class="rel-titulo ${classe}"><th scope="row">${titulo}</th>${l.valores.map((v) => celNumRel(v)).join("")}${celNumRel(l.total, "rel-col-total")}</tr>`,
    ...l.grupos.map((g) => [
      linha(finEsc(g.grupo), g.valores, g.total, "rel-grupo"),
      ...g.categorias.map((k) => linha(finEsc(k.nome), k.valores, k.total, "rel-cat")),
    ].join("")),
  ].join("");
  const vazio = !r.entradas.grupos.length && !r.saidas.grupos.length;
  const temRepasse = r.repasses && r.repasses.valores.some(Boolean);
  return `
    <section class="card painel-card">
      <div class="painel-card__topo">
        <div class="pilha gap-2"><h3>Fluxo de caixa realizado <span class="suave rl-titulo-sub">· ${periodoTextoRel(r.periodo)}</span></h3>
        <span class="pequeno suave">${finEsc(nomeCaixasRel(r))} · valores em R$${r.ignorarRepasses ? " · repasses ocultos" : ""}</span></div>
      </div>
      ${vazio ? vazioRel("Nenhuma entrada ou saída neste período.") : `
      <div class="tabela-rolagem rel-rolagem">
        <table class="tabela rel-fluxo">
          <thead><tr><th>Categoria</th>${cols.map((c) => `<th class="dir">${rotuloColRel(c.id)}${r.visao === "dia" ? `<small>${semanaRel(c.id)}</small>` : ""}</th>`).join("")}<th class="dir rel-col-total">Total</th></tr></thead>
          <tbody>
            ${linha("Saldo inicial", cols.map((c) => c.saldoInicial), r.saldoInicial, "rel-saldo")}
            ${lado("Entradas", r.entradas, "rel-titulo--entrada")}
            ${lado("Saídas", r.saidas, "rel-titulo--saida")}
            ${temRepasse ? linha(`<span title="Com só alguns caixas escolhidos, as entradas e saídas por repasse ficam nesta linha para a conta fechar.">Repasses</span> <span class="pequeno fraco">(entradas − saídas)</span>`, r.repasses.valores, r.repasses.total, "rel-sub") : ""}
            ${linha("Resultado", r.resultado.valores, r.resultado.total, "rel-resultado")}
            ${linha("Saldo final", cols.map((c) => c.saldoFinal), r.saldoFinal, "rel-saldo")}
          </tbody>
        </table>
      </div>`}
    </section>`;
}

/* ---------- Caixa › Saldo numa data (10.3) ---------- */
function relSaldos(r) {
  const maior = Math.max(1, ...r.lista.map((k) => Math.abs(k.saldo)));
  /* Sem data escolhida, o servidor dá o saldo de agora (o dia do relógio, que depois da meia-noite vem depois do dia da loja) */
  const hoje = r.data >= diaHoje();
  return `
    <section class="card painel-card">
      <div class="painel-card__topo"><div class="pilha gap-2"><h3>Saldo ${r.todos ? "de todos os caixas" : "dos caixas escolhidos"} no fim de ${dataInteira(r.data)}</h3>
        ${hoje ? "" : `<span class="pequeno suave">Saldo atual: ${moedaC(r.totalAgora)} (${r.totalAgora >= r.total ? "+" : "−"} ${moedaC(Math.abs(r.totalAgora - r.total))} desde então)</span>`}</div>
        <span class="fin-total__valor num ${r.total < 0 ? "valor-saida" : ""}">${reaisRel(r.total)}</span></div>
      <div class="tabela-rolagem">
        <table class="tabela rel-tabela rl-tabela">
          <thead><tr><th>Caixa</th><th>Tipo</th><th>Último movimento</th><th class="rel-barra-col"></th><th class="dir">Saldo em ${diaCurtoFin(r.data)}</th>${hoje ? "" : `<th class="dir">Saldo atual</th>`}</tr></thead>
          <tbody>${r.lista.map((k) => `
            <tr>
              <td data-rotulo="Caixa"><span class="linha gap-10"><span class="rel-icone">${icone(iconeConta(k), "ic--sm")}</span><span class="forte">${finEsc(k.nome)}</span>${k.ativo ? "" : ` <span class="tag tag--cinza">Desativado</span>`}</span></td>
              <td class="suave" data-rotulo="Tipo">${finEsc(k.tipoNome)}</td>
              <td class="suave" data-rotulo="Último movimento">${k.ultimo ? dataInteira(k.ultimo) : "Sem movimento"}</td>
              <td class="rel-barra-col"><span class="rel-barra"><i class="${k.saldo < 0 ? "neg" : ""}" style="width:${Math.round((Math.abs(k.saldo) / maior) * 100)}%"></i></span></td>
              <td class="dir num forte ${k.saldo < 0 ? "valor-saida" : ""}" data-rotulo="Saldo">${reaisRel(k.saldo)}</td>
              ${hoje ? "" : `<td class="dir num suave" data-rotulo="Saldo atual">${reaisRel(k.saldoAgora)}</td>`}
            </tr>`).join("") || `<tr><td colspan="6" class="suave rel-vazio">Nenhum caixa.</td></tr>`}</tbody>
          <tfoot><tr class="rel-resultado"><td colspan="4">Total</td><td class="dir num">${reaisRel(r.total)}</td>${hoje ? "" : `<td class="dir num">${reaisRel(r.totalAgora)}</td>`}</tr></tfoot>
        </table>
      </div>
    </section>`;
}

/* ---------- Caixa › Sessões e fechamentos (10.4) ---------- */
function relSessoes(r) {
  const t = r.totais;
  const dif = (v) => (v == null ? `<span class="fraco">-</span>` : v === 0 ? `<span class="tag tag--verde">Sem diferença</span>` : `<span class="num forte ${v < 0 ? "valor-saida" : "valor-entrada"}">${v > 0 ? "+" : "−"} ${moedaC(Math.abs(v))}</span>`);
  return `
    <div class="rl-kpis rl-kpis--4">
      ${kpiRel({ rotulo: "Sessões fechadas", ic: "cadeado", valor: String(t.sessoes), sub: `${t.comDiferenca} com diferença${r.abertas ? ` · ${r.abertas} aberta${r.abertas > 1 ? "s" : ""} agora` : ""}` })}
      ${kpiRel({ rotulo: "Sobras", ic: "sobe", valor: moedaC(t.sobras), classe: "rel-kpi--entrada" })}
      ${kpiRel({ rotulo: "Faltas", ic: "desce", valor: moedaC(t.faltas), classe: "rel-kpi--saida" })}
      ${kpiRel({ rotulo: "Resultado", ic: "alvo", valor: reaisRel(t.resultado), sub: `${t.revisadas} revisada${t.revisadas === 1 ? "" : "s"} após o fechamento`, classe: "rel-kpi--total" })}
    </div>
    <section class="card painel-card">
      <div class="painel-card__topo"><h3 title="Sobra ou falta da bolsa: do responsável por ela. Da gaveta: de quem fechou (contou) o caixa.">Sobras e faltas por pessoa</h3></div>
      <div class="tabela-rolagem">
        <table class="tabela rel-tabela rl-tabela">
          <thead><tr><th>Pessoa</th><th class="dir">Sessões</th><th class="dir">Com diferença</th><th class="dir">Sobras</th><th class="dir">Faltas</th><th class="dir">Resultado</th></tr></thead>
          <tbody>${r.porOperador.map((o) => `
            <tr><td data-rotulo="Pessoa"><span class="linha gap-10"><span class="avatar-mini">${finEsc(iniciais(o.operador))}</span><span class="forte">${finEsc(o.operador)}</span></span></td>
              <td class="dir num" data-rotulo="Sessões">${o.sessoes}</td><td class="dir num" data-rotulo="Com diferença">${o.comDiferenca}</td>
              ${celRel(o.sobras, "valor-entrada", "Sobras")}${celRel(o.faltas, "valor-saida", "Faltas")}
              <td class="dir" data-rotulo="Resultado">${dif(o.resultado)}</td></tr>`).join("") || `<tr><td colspan="6" class="suave rel-vazio">Nenhuma sessão fechada neste período.</td></tr>`}</tbody>
        </table>
      </div>
    </section>
    <section class="card painel-card">
      <div class="painel-card__topo"><h3>Sessões</h3><span class="pequeno suave">${r.lista.length} no período</span></div>
      <div class="tabela-rolagem">
        <table class="tabela rel-tabela rel-tabela--sessoes rl-tabela">
          <thead><tr><th>Dia</th><th>Caixa</th><th>Responsável</th><th>Abertura</th><th>Fechamento</th><th class="dir">Valor inicial</th><th class="dir">Esperado</th><th class="dir">Contado</th><th class="dir">Diferença</th></tr></thead>
          <tbody>${r.lista.map((s) => `
            <tr class="${s.aberta ? "rel-dia-parado" : ""}">
              <td class="nowrap" data-rotulo="Dia"><span class="forte">${s.dia ? diaCurtoFin(s.dia) : "-"}</span></td>
              <td class="nowrap" data-rotulo="Caixa">${finEsc(s.caixaNome)}</td>
              <td class="rel-sessao-pessoa" data-rotulo="Responsável" title="${finEsc(s.operador)}">${finEsc(s.operador)}</td>
              <td class="suave pequeno nowrap" data-rotulo="Abertura" ${s.abertaPor ? `title="Aberto por ${finEsc(s.abertaPor)}"` : ""}>${horaFin(s.abertaEm)}</td>
              <td class="suave pequeno nowrap" data-rotulo="Fechamento" ${!s.aberta && s.fechadaPor ? `title="Fechado por ${finEsc(s.fechadaPor)}"` : ""}>${s.aberta ? `<span class="tag tag--roxo">Aberta agora</span>` : horaFin(s.fechadaEm)}</td>
              <td class="dir num" data-rotulo="Valor inicial">${moedaC(s.abriuCom)}${s.diferencaAbertura ? `<br><span class="pequeno ${s.diferencaAbertura < 0 ? "valor-saida" : "valor-entrada"}">${s.diferencaAbertura > 0 ? "+" : "−"} ${moedaC(Math.abs(s.diferencaAbertura))} na abertura</span>` : ""}</td>
              <td class="dir num" data-rotulo="Esperado">${s.esperado == null ? "-" : moedaC(s.esperado)}</td>
              <td class="dir num" data-rotulo="Contado">${s.contado == null ? "-" : moedaC(s.contado)}</td>
              <td class="dir nowrap" data-rotulo="Diferença" ${s.motivo && s.diferenca ? `title="Motivo: ${finEsc(s.motivo)}"` : ""}>${s.aberta ? "" : dif(s.diferenca)}${s.revisoes ? `<br><span class="tag tag--amarelo" title="Contado no fechamento: ${s.contadoOriginal != null ? moedaC(s.contadoOriginal) : "-"}">Revisado${s.revisoes > 1 ? ` ${s.revisoes}x` : ""}</span>` : ""}</td>
            </tr>`).join("") || `<tr><td colspan="9" class="suave rel-vazio">Nenhuma sessão neste período.</td></tr>`}</tbody>
        </table>
      </div>
    </section>`;
}

/* ---------- Caixa › Entradas por forma (10.5) ---------- */
/* Lote 9: as formas novas do cadastro com a cor do grupo e o ícone do cadastro */
const COR_FORMA_REL = new Proxy({ dinheiro: "var(--verde-escuro)", pix: "var(--azul)", debito: "var(--roxo-medio)", credito: "var(--roxo)", vale: "var(--laranja)", app: "var(--laranja-escuro)" },
  { get: (o, k) => (k in o ? o[k] : "var(--roxo)") });
const ICONE_FORMA_REL = new Proxy({ dinheiro: "dinheiro", pix: "pix", debito: "cartao", credito: "cartao", vale: "nota", app: "externo" },
  { get: (o, k) => (k in o ? o[k] : typeof k === "string" ? Fomito.iconeForma(k) : undefined) });
function relFormas(r) {
  const maior = Math.max(1, ...r.formas.map((x) => x.valor));
  const semForma = r.semForma.reduce((s, x) => s + x.valor, 0);
  return `
    <div class="duas-colunas rel-formas">
      <section class="card painel-card">
        <div class="painel-card__topo"><div class="pilha gap-2"><h3>Entradas por forma de pagamento</h3><span class="pequeno suave">${finEsc(nomeCaixasRel(r))}</span></div></div>
        ${r.formas.length ? `<div class="rel-barras">${r.formas.map((x) => `
          <div class="rel-barras__linha">
            <span class="rel-barras__nome"><span class="rel-icone" style="color:${COR_FORMA_REL[x.forma]}">${icone(ICONE_FORMA_REL[x.forma], "ic--sm")}</span>${finEsc(x.nome)}</span>
            <span class="rel-barras__trilho"><i style="width:${Math.max(1.5, (x.valor / maior) * 100)}%;background:${COR_FORMA_REL[x.forma]}"></i></span>
            <span class="rel-barras__valor num"><b>${moedaC(x.valor)}</b><small>${pctRel(x.pct)} · ${x.qtd} ${x.qtd === 1 ? "lançamento" : "lançamentos"}</small></span>
          </div>`).join("")}</div>` : vazioRel("Nenhuma entrada com forma de pagamento neste período.")}
      </section>
      <section class="card painel-card">
        <div class="pilha gap-2"><span class="pequeno suave">Total de entradas</span><span class="fin-total__valor num">${moedaC(r.total)}</span></div>
        <div class="fin-detalhe">
          ${r.formas.map((x) => `<div class="entre"><span>${finEsc(x.nome)}</span><span class="num">${moedaC(x.valor)}</span></div>${x.taxa ? `<div class="entre pequeno suave"><span>Taxa · líquido</span><span class="num">${moedaC(-x.taxa)} · ${moedaC(x.liquido)}</span></div>` : ""}`).join("")}
          ${r.taxa ? `<div class="entre forte"><span>Taxas das formas</span><span class="num valor-saida">${moedaC(-r.taxa)}</span></div><div class="entre forte"><span>Líquido das formas</span><span class="num">${moedaC(r.liquido)}</span></div>` : ""}
          ${r.semForma.length ? `
            <div class="entre rel-sem-forma"><span class="forte">Sem forma de pagamento</span><span class="num forte">${moedaC(semForma)}</span></div>
            ${r.semForma.map((x) => `<div class="entre pequeno suave"><span>${finEsc(x.nome)}</span><span class="num">${moedaC(x.valor)}</span></div>`).join("")}` : ""}
        </div>
      </section>
    </div>`;
}

/* ---------- A receber: maquininhas e convênios (o período não se aplica: de hoje em diante) ---------- */
function abaReceber(d) {
  const r = d.receber, t = r.total, conv = r.convenios;
  const data = (x) => `${x.slice(8, 10)}/${x.slice(5, 7)}`;
  /* Gráfico: o líquido de cada data prevista (as próximas 14) */
  const porData = new Map();
  for (const x of r.itens) porData.set(x.previsto, (porData.get(x.previsto) || 0) + x.liquido);
  const datas = [...porData.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(0, 14);
  const maior = Math.max(1, ...datas.map(([, v]) => v));
  return `
    <div class="rl-kpis rl-kpis--4">
      ${kpiRel({ rotulo: "Maquininhas e Pix", ic: "cartao", valor: reaisRel(t.liquido), sub: `bruto ${moedaC(t.bruto)} · taxas ${moedaC(t.taxa)}`, dica: "O que as vendas com prazo ainda vão depositar (líquido das taxas)" })}
      ${kpiRel({ rotulo: "Próximo recebimento", ic: "relogio", valor: r.proximo ? reaisRel(r.proximo.valor) : "—", sub: r.proximo ? `em ${data(r.proximo.data)}` : "Nada a receber" })}
      ${conv ? kpiRel({ rotulo: "Convênios em aberto", ic: "pessoas", valor: reaisRel(conv.devido), sub: `${conv.lista.length} ${conv.lista.length === 1 ? "cliente" : "clientes"}` }) : ""}
      ${conv ? kpiRel({ rotulo: "Fechamento chegou", ic: "conta", valor: reaisRel(conv.vencido), sub: `${conv.qtdVencido} ${conv.qtdVencido === 1 ? "convênio" : "convênios"}`, dica: "Devem compras feitas até o último dia de fechamento", classe: conv.vencido ? "rl-kpi--alerta" : "" }) : ""}
      ${r.devolvidas?.qtd ? kpiRel({ rotulo: "Fora: com devolução", ic: "trocar", valor: reaisRel(r.devolvidas.bruto), sub: `${r.devolvidas.qtd} ${r.devolvidas.qtd === 1 ? "venda devolvida" : "vendas devolvidas"} em outro dia` }) : ""}
    </div>
    <section class="card painel-card">
      <div class="painel-card__topo"><h3>Próximos recebimentos</h3><span class="pequeno suave">${finEsc(nomeCaixasRel(r))}</span></div>
      ${datas.length ? `<div class="rl-colunas" role="img" aria-label="Valor a receber por data">${datas.map(([dt, v]) => `
        <div class="rl-colunas__item" title="${data(dt)}: ${moedaC(v)}"><span class="rl-colunas__barra" style="height:${Math.max(3, (v / maior) * 100)}%"></span><span class="rl-colunas__rot num">${data(dt)}</span></div>`).join("")}</div>`
    : vazioRel("Nada a receber.")}
    </section>
    <div class="${conv ? "rl-duas" : ""}">
      <section class="card painel-card">
        <div class="painel-card__topo"><h3>Maquininhas e Pix</h3></div>
        <div class="tabela-rolagem">
          <table class="tabela rel-tabela rl-tabela">
            <thead><tr><th>Previsto</th><th>Forma</th><th>Caixa</th><th class="dir">Vendas</th><th class="dir">Bruto</th><th class="dir">Taxa</th><th class="dir">Líquido</th></tr></thead>
            <tbody>${r.itens.map((x) => `
              <tr><td data-rotulo="Previsto"><span class="forte">${data(x.previsto)}</span></td><td data-rotulo="Forma">${finEsc(x.nome)}</td><td data-rotulo="Caixa">${finEsc(x.caixaNome)}</td><td class="dir num" data-rotulo="Vendas">${x.qtd}</td>
                <td class="dir num" data-rotulo="Bruto">${moedaC(x.bruto)}</td><td class="dir num suave" data-rotulo="Taxa">${moedaC(x.taxa)}</td><td class="dir num forte" data-rotulo="Líquido">${moedaC(x.liquido)}</td></tr>`).join("") || `<tr><td colspan="7" class="suave rel-vazio">Nada a receber.</td></tr>`}</tbody>
          </table>
        </div>
      </section>
      ${conv ? `
      <section class="card painel-card">
        <div class="painel-card__topo"><h3>Convênios</h3>${podeVer("convenios") ? `<button type="button" class="link-botao vg-link" data-ir-rel="convenios">abrir Convênios</button>` : ""}</div>
        <div class="tabela-rolagem">
          <table class="tabela rel-tabela rl-tabela">
            <thead><tr><th>Cliente</th><th>Fechamento</th><th class="dir">Em aberto</th><th class="dir">Vencido</th></tr></thead>
            <tbody>${conv.lista.map((c) => `
              <tr><td data-rotulo="Cliente"><span class="forte">${finEsc(c.nome)}</span>${c.empresa ? `<br><span class="pequeno fraco">${finEsc(c.empresa)}</span>` : ""}</td>
                <td class="num" data-rotulo="Fechamento">Dia ${c.diaFechamento}</td><td class="dir num" data-rotulo="Em aberto">${moedaC(c.devido)}</td>
                <td class="dir num ${c.vencido ? "forte valor-saida" : "suave"}" data-rotulo="Vencido">${c.vencido ? moedaC(c.vencido) : "—"}</td></tr>`).join("") || `<tr><td colspan="4" class="suave rel-vazio">Nenhum convênio em aberto.</td></tr>`}</tbody>
          </table>
        </div>
      </section>` : ""}
    </div>`;
}

/* ---------- Equipe: serviço por garçom; descontos e cancelamentos por pessoa ---------- */
function abaEquipe(d, ant) {
  const s = d.servico, e = d.equipe, as = ant?.servico, ae = ant?.equipe;
  const mesas = s.lista.reduce((t, x) => t + x.mesas, 0);
  const maior = Math.max(1, ...s.lista.map((x) => x.valor));
  const soTodos = !s.todos || !pode("caixa.todos");
  return `
    <div class="rl-kpis rl-kpis--4">
      ${kpiRel({ rotulo: "Serviço da mesa", ic: "mesa", valor: reaisRel(s.total), variacao: as ? variacaoRel(s.total, as.total) : "", sub: s.noConvenio ? `${moedaC(s.noConvenio)} no convênio` : `${s.lista.length} ${s.lista.length === 1 ? "garçom" : "garçons"}`, dica: "Na proporção do que cada garçom lançou. O que veio pelo QR vai para quem fechou a conta" })}
      ${kpiRel({ rotulo: "Mesas atendidas", ic: "pessoas", valor: String(mesas), variacao: as ? variacaoRel(mesas, as.lista.reduce((t, x) => t + x.mesas, 0)) : "" })}
      ${kpiRel({ rotulo: "Descontos dados", ic: "nota", valor: reaisRel(e.totais.descontos), variacao: ae ? variacaoRel(e.totais.descontos, ae.totais.descontos, { menorMelhor: true }) : "", sub: `${e.totais.qtdDescontos} ${e.totais.qtdDescontos === 1 ? "venda" : "vendas"}` })}
      ${kpiRel({ rotulo: "Cancelamentos", ic: "fechar", valor: reaisRel(e.totais.cancelamentos), variacao: ae ? variacaoRel(e.totais.cancelamentos, ae.totais.cancelamentos, { menorMelhor: true }) : "", sub: `${e.totais.qtdCancelamentos} ${e.totais.qtdCancelamentos === 1 ? "pedido ou mesa" : "pedidos e mesas"}`, dica: "Pedidos cancelados e mesas liberadas sem conta" })}
    </div>
    <div class="rl-duas">
      <section class="card painel-card">
        <div class="painel-card__topo"><h3 ${soTodos ? `title="A parte paga no convênio aparece só com todos os caixas"` : ""}>Serviço por garçom</h3></div>
        ${s.lista.length ? `<div class="rel-barras rl-barras-equipe">${s.lista.slice(0, 8).map((x) => `
          <div class="rel-barras__linha">
            <span class="rel-barras__nome">${finEsc(x.nome)}</span>
            <span class="rel-barras__trilho"><i style="width:${Math.max(1.5, (x.valor / maior) * 100)}%;background:var(--roxo)"></i></span>
            <span class="rel-barras__valor num"><b>${moedaC(x.valor)}</b></span>
          </div>`).join("")}</div>` : ""}
        <div class="tabela-rolagem">
          <table class="tabela rel-tabela rl-tabela">
            <thead><tr><th>Garçom</th><th class="dir">Mesas</th><th class="dir">Serviço</th></tr></thead>
            <tbody>${s.lista.map((x, i) => `<tr class="linha-clicavel" tabindex="0" data-detalhe-rel="garcom" data-valor="${i}" title="Ver as mesas de ${finEsc(x.nome)}"><td data-rotulo="Garçom">${finEsc(x.nome)}</td><td class="dir num" data-rotulo="Mesas">${x.mesas}</td><td class="dir num forte" data-rotulo="Serviço">${moedaC(x.valor)}${x.noConvenio ? `<br><span class="pequeno fraco">${moedaC(x.noConvenio)} no convênio</span>` : ""}</td></tr>`).join("") || `<tr><td colspan="3" class="suave rel-vazio">Nenhum serviço neste período.</td></tr>`}</tbody>
            ${s.lista.length ? `<tfoot><tr class="rel-resultado"><td>Total</td><td class="dir num">${mesas}</td><td class="dir num">${moedaC(s.total)}</td></tr></tfoot>` : ""}
          </table>
        </div>
      </section>
      <section class="card painel-card">
        <div class="painel-card__topo"><h3>Descontos e cancelamentos por pessoa</h3></div>
        <div class="tabela-rolagem">
          <table class="tabela rel-tabela rl-tabela">
            <thead><tr><th>Pessoa</th><th class="dir">Descontos</th><th class="dir">Acréscimos</th><th class="dir">Cancelamentos</th></tr></thead>
            <tbody>${e.pessoas.map((p, i) => `
              <tr class="linha-clicavel" tabindex="0" data-detalhe-rel="pessoa" data-valor="${i}" title="Ver os descontos e cancelamentos de ${finEsc(p.nome)}">
                <td data-rotulo="Pessoa"><span class="linha gap-10"><span class="avatar-mini">${finEsc(iniciais(p.nome))}</span><span class="forte">${finEsc(p.nome)}</span></span></td>
                <td class="dir num" data-rotulo="Descontos">${p.descontos ? `${moedaC(p.descontos)} <span class="fraco">(${p.qtdDescontos})</span>` : `<span class="rel-zero">–</span>`}</td>
                <td class="dir num" data-rotulo="Acréscimos">${p.acrescimos ? `${moedaC(p.acrescimos)} <span class="fraco">(${p.qtdAcrescimos})</span>` : `<span class="rel-zero">–</span>`}</td>
                <td class="dir num" data-rotulo="Cancelamentos">${p.qtdCancelamentos ? `${moedaC(p.cancelamentos)} <span class="fraco">(${p.qtdCancelamentos})</span>` : `<span class="rel-zero">–</span>`}</td>
              </tr>`).join("") || `<tr><td colspan="4" class="suave rel-vazio">Nenhum desconto ou cancelamento neste período.</td></tr>`}</tbody>
          </table>
        </div>
      </section>
    </div>`;
}

/* ==========================================================================
   5. GRÁFICOS
   ========================================================================== */
/* ---------- Vendas por dia: barras (Valor ou Pedidos) e a linha tracejada do período anterior ---------- */
function cardVendasPorDia(r, ant) {
  const f = filtroRel();
  const pedidos = f.grafico === "pedidos";
  const val = (x) => (pedidos ? x.pedidos : x.valor);
  const dias = r.porDia;
  const antes = ant?.porDia || null;
  const maior = Math.max(1, ...dias.map(val), ...(antes || []).map(val));
  const n = dias.length;
  const L = 1000, A = 200;
  const passo = L / Math.max(1, n);
  const larg = Math.max(2, Math.min(80, passo * 0.62));
  const y = (v) => A - (v / maior) * (A - 10);
  const hoje = diaHoje();
  const linha = antes ? antes.slice(0, n).map((x, i) => `${(passo * i + passo / 2).toFixed(1)},${y(val(x)).toFixed(1)}`).join(" ") : "";
  const salto = n > 16 ? Math.ceil(n / 10) : 1;
  const nomeMes = (p) => (p ? new Date(`${p.de}T12:00:00`).toLocaleDateString("pt-BR", { month: "long" }) : "");
  return `
    <section class="card painel-card">
      <div class="painel-card__topo rl-topo-quebra">
        <h3>Vendas por dia</h3>
        <div class="rl-legenda">
          <span><i class="rl-leg"></i>${periodoCurtoRel(r.periodo)}</span>
          ${antes ? `<span><i class="rl-leg rl-leg--ant"></i>${periodoCurtoRel(rel.anterior?.periodo) || nomeMes(ant.periodo)}</span>` : ""}
          <span class="filtros-forma" role="group" aria-label="Mostrar">${[["valor", "Valor"], ["pedidos", "Pedidos"]].map(([id, nome]) => `<button type="button" class="chip-forma rl-chip-pequeno ${(pedidos ? "pedidos" : "valor") === id ? "ativo" : ""}" aria-pressed="${(pedidos ? "pedidos" : "valor") === id}" data-grafico-rel="${id}">${nome}</button>`).join("")}</span>
        </div>
      </div>
      ${n ? `<div class="rl-barras">
        <svg viewBox="0 0 ${L} ${A}" preserveAspectRatio="none" role="img" aria-label="Vendas por dia${antes ? ", com o período anterior" : ""}">
          ${[0.25, 0.5, 0.75].map((k) => `<line x1="0" x2="${L}" y1="${A * k}" y2="${A * k}" class="rl-grade"/>`).join("")}
          ${dias.map((x, i) => `<rect class="rl-barra ${x.data === hoje ? "rl-barra--hoje" : ""}" tabindex="0" role="button" data-detalhe-rel="dia" data-valor="${x.data}" x="${(passo * i + (passo - larg) / 2).toFixed(1)}" y="${y(val(x)).toFixed(1)}" width="${larg.toFixed(1)}" height="${Math.max(val(x) ? 2 : 0, A - y(val(x))).toFixed(1)}" rx="4"><title>${semanaRel(x.data)} ${diaCurtoFin(x.data)}: ${moedaC(x.valor)} · ${x.pedidos} ${x.pedidos === 1 ? "venda" : "vendas"}${antes?.[i] ? ` (anterior: ${moedaC(antes[i].valor)} · ${antes[i].pedidos})` : ""}</title></rect>`).join("")}
          ${linha ? `<polyline points="${linha}" class="rl-linha-ant" vector-effect="non-scaling-stroke"/>` : ""}
        </svg>
        <div class="rl-barras__rotulos num" style="--n:${n}">${dias.map((x, i) => `<span>${(n - 1 - i) % salto === 0 ? `${n <= 10 ? `${semanaRel(x.data)} ` : ""}${diaCurtoFin(x.data)}` : ""}</span>`).join("")}</div>
      </div>` : vazioRel("Nenhum dia neste período.")}
    </section>`;
}
/* Tocar numa barra abre as vendas do dia (o clique geral cuida; aqui só o teclado) */
function ligarBarrasRel(caixa) {
  if (!caixa) return;
  caixa.querySelectorAll(".rl-barra").forEach((b) => { b.setAttribute("tabindex", "0"); b.setAttribute("role", "button"); });
}

/* ---------- Saldo do dia a dia (Caixa): linha do saldo e uma barra por dia com o resultado ----------
   Passando o mouse (ou o dedo), a etiqueta mostra o dia, o saldo e o resultado. */
const GRAF_REL = { L: 900, A: 300, e: 64, d: 16, t: 16, meio: 196, base: 270 };
function escalaRel(dias) {
  const { L, e, d, t, meio, base } = GRAF_REL;
  const saldos = dias.map((x) => x.saldoFinal);
  let lo = Math.min(0, ...saldos), hi = Math.max(0, ...saldos);
  if (hi === lo) hi = lo + 10000;
  const folga = (hi - lo) * 0.08;
  hi += folga; if (lo < 0) lo -= folga;
  const n = Math.max(1, dias.length - 1);
  const maxRes = Math.max(1, ...dias.map((x) => Math.abs(x.resultado)));
  const zeroB = (meio + 18 + base) / 2, hB = (base - meio - 18) / 2;
  return {
    lo, hi, zeroB, hB, maxRes,
    x: (i) => (dias.length === 1 ? (e + L - d) / 2 : e + (i * (L - e - d)) / n),
    y: (v) => t + (1 - (v - lo) / (hi - lo)) * (meio - t),
    passo: (L - e - d) / n,
  };
}

function graficoSaldoRel(dias) {
  if (!dias.length) return vazioRel("Nenhum dia neste período.");
  const { L, A, e, d } = GRAF_REL;
  const s = escalaRel(dias);
  const pts = dias.map((x, i) => [s.x(i), s.y(x.saldoFinal)]);
  const linha = pts.map(([px, py], i) => `${i ? "L" : "M"}${px.toFixed(1)},${py.toFixed(1)}`).join(" ");
  const fundo = s.y(Math.max(0, s.lo));
  const area = `${linha} L${pts[pts.length - 1][0].toFixed(1)},${fundo.toFixed(1)} L${pts[0][0].toFixed(1)},${fundo.toFixed(1)} Z`;
  const grades = [s.hi, (s.hi + s.lo) / 2, s.lo].map((v) => `
    <line x1="${e}" x2="${L - d}" y1="${s.y(v)}" y2="${s.y(v)}" stroke="var(--borda)" stroke-dasharray="${v === s.lo ? "0" : "3 4"}"/>
    <text x="${e - 10}" y="${s.y(v) + 4}" text-anchor="end">${curtoRel(v)}</text>`).join("");
  const zero = s.lo < 0 ? `<line x1="${e}" x2="${L - d}" y1="${s.y(0)}" y2="${s.y(0)}" stroke="var(--vermelho)" stroke-opacity=".5" stroke-width="1"/>` : "";
  const larg = Math.max(2, Math.min(18, s.passo * 0.55));
  const barras = dias.map((x, i) => (x.resultado ? `<rect x="${(s.x(i) - larg / 2).toFixed(1)}" y="${(x.resultado > 0 ? s.zeroB - (x.resultado / s.maxRes) * s.hB : s.zeroB).toFixed(1)}" width="${larg.toFixed(1)}" height="${Math.max(1.5, (Math.abs(x.resultado) / s.maxRes) * s.hB).toFixed(1)}" rx="2" fill="${x.resultado > 0 ? "var(--verde)" : "var(--vermelho)"}" fill-opacity=".8"/>` : "")).join("");
  const salto = dias.length > 16 ? Math.ceil(dias.length / 10) : dias.length > 9 ? 2 : 1;
  const rotulos = dias.map((x, i) => ((dias.length - 1 - i) % salto === 0 ? `<text x="${s.x(i)}" y="${A - 4}" text-anchor="middle">${diaCurtoFin(x.data)}</text>` : "")).join("");
  const ult = pts[pts.length - 1];
  return `
    <svg viewBox="0 0 ${L} ${A}" preserveAspectRatio="none" role="img" aria-label="Saldo no fim de cada dia">
      ${grades}${zero}
      <path d="${area}" class="rl-saldo-area"/>
      <path d="${linha}" fill="none" stroke="var(--roxo)" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      <text x="${e - 10}" y="${s.zeroB + 4}" text-anchor="end">dia</text>
      <line x1="${e}" x2="${L - d}" y1="${s.zeroB}" y2="${s.zeroB}" stroke="var(--borda-forte)"/>
      ${barras}${rotulos}
      <line class="grafico__guia" x1="0" x2="0" y1="${GRAF_REL.t}" y2="${GRAF_REL.base}" stroke="var(--roxo)" stroke-dasharray="3 3" vector-effect="non-scaling-stroke" visibility="hidden"/>
    </svg>
    <span class="grafico__ponto grafico__ponto--fixo" style="left:${(ult[0] / L) * 100}%;top:${(ult[1] / A) * 100}%"></span>
    <span class="grafico__ponto grafico__ponto--mouse" hidden></span>
    <div class="grafico__dica" hidden></div>`;
}

function ligarGraficoRel(caixa, dias) {
  if (!caixa || !dias.length) return;
  const { L, A, e } = GRAF_REL;
  const s = escalaRel(dias);
  const ponto = caixa.querySelector(".grafico__ponto--mouse");
  const dica = caixa.querySelector(".grafico__dica");
  const guia = caixa.querySelector(".grafico__guia");
  const mostrar = (i) => {
    const x = dias[i];
    const xv = s.x(i), yv = s.y(x.saldoFinal);
    const esq = (xv / L) * 100, topo = (yv / A) * 100;
    ponto.hidden = false; dica.hidden = false; guia.setAttribute("visibility", "visible");
    ponto.style.left = `${esq}%`; ponto.style.top = `${topo}%`;
    guia.setAttribute("x1", xv); guia.setAttribute("x2", xv);
    dica.innerHTML = `<span class="grafico__dica-data">${semanaRel(x.data)}, ${dataInteira(x.data)}</span><strong>${reaisRel(x.saldoFinal)}</strong>
      <span class="grafico__dica-vendas">${x.qtd ? `Entradas ${moedaC(x.entradas)} · saídas ${moedaC(x.saidas)}${x.repasses ? ` · repasses ${x.repasses > 0 ? "+" : "−"}${moedaC(Math.abs(x.repasses))}` : ""}` : "Sem movimento"}</span>`;
    dica.style.left = `${esq}%`; dica.style.top = `${topo}%`;
    dica.classList.toggle("grafico__dica--esq", esq > 75);
    dica.classList.toggle("grafico__dica--dir", esq < 25);
    dica.classList.toggle("grafico__dica--baixo", topo < 30);
  };
  const esconder = () => { ponto.hidden = true; dica.hidden = true; guia.setAttribute("visibility", "hidden"); };
  const mover = (ev) => {
    const r = caixa.getBoundingClientRect();
    const xv = ((ev.clientX - r.left) / r.width) * L;
    mostrar(dias.length === 1 ? 0 : Math.min(dias.length - 1, Math.max(0, Math.round((xv - e) / s.passo))));
  };
  caixa.addEventListener("pointermove", mover);
  caixa.addEventListener("pointerdown", mover);
  caixa.addEventListener("pointerleave", (ev) => { if (ev.pointerType === "mouse") esconder(); });
}

/* ==========================================================================
   6. DETALHES: numa janela lateral (folha), o mesmo jeito em todas as abas
     forma de pagamento → as vendas daquela forma · categoria → os produtos
     barra de um dia → as vendas do dia · garçom → as mesas · pessoa → os descontos e cancelamentos dela
   ========================================================================== */
function abrirDetalheRel(titulo, sub, corpo) {
  /* Quem abriu (a linha ou a barra): o foco volta para ela ao fechar. Se a tela foi redesenhada, volta para a nova, pelo mesmo detalhe */
  const origem = rel.origemDetalhe || document.activeElement;
  const seletor = origem?.dataset?.detalheRel ? `[data-detalhe-rel="${origem.dataset.detalheRel}"][data-valor="${CSS.escape(origem.dataset.valor || "")}"]` : "";
  rel.origemDetalhe = null;
  document.querySelector(".rl-detalhe")?.remove();
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--lado rl-detalhe";
  camada.innerHTML = `
    <div class="folha folha--lado" role="dialog" aria-modal="true" aria-label="${finEsc(titulo)}">
      <div class="folha__topo"><div class="pilha rl-detalhe__titulo"><h2>${finEsc(titulo)}</h2>${sub ? `<span class="pequeno suave">${sub}</span>` : ""}</div>
        <button type="button" class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
      <div class="rl-detalhe__corpo">${corpo}</div>
    </div>`;
  const fechar = () => {
    camada.remove();
    document.removeEventListener("keydown", tecla, true);
    const volta = origem && document.contains(origem) ? origem : seletor ? document.querySelector(`[data-secao="relatorios"].secao ${seletor}`) : null;
    volta?.focus();
  };
  /* Esc fecha; Tab e Shift+Tab ficam dentro da folha (como a janela de conta.js) */
  const folha = camada.querySelector(".folha");
  const tecla = (e) => { if (e.key === "Escape") { e.stopPropagation(); fechar(); } else Fomito.prenderFoco(e, folha); };
  camada.addEventListener("click", (e) => { if (e.target === camada || e.target.closest("[data-fechar]")) fechar(); });
  document.addEventListener("keydown", tecla, true);
  document.body.appendChild(camada);
  camada.querySelector("[data-fechar]").focus();
  return camada;
}
const linhaDetalheRel = (esq, sub, dir, dirSub = "") => `
  <div class="rl-detalhe__linha"><div class="pilha rl-detalhe__texto"><span class="forte">${esq}</span>${sub ? `<span class="pequeno fraco">${sub}</span>` : ""}</div>
    <div class="pilha rl-detalhe__valor"><span class="num forte">${dir}</span>${dirSub ? `<span class="pequeno fraco num">${dirSub}</span>` : ""}</div></div>`;
const horaRel = (ms) => (ms ? new Date(ms).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : "");

/** Forma ou dia: as vendas vêm do servidor (relatório "lista", com o mesmo filtro de caixas e período) */
async function detalheVendasRel(tipo, valor) {
  const r = rel.dados?.vendas;
  if (!r) return;
  const forma = tipo === "forma" ? r.formas.find((x) => x.forma === valor) : null;
  const titulo = forma ? `Vendas em ${forma.nome}` : `Vendas de ${semanaRel(valor)}, ${diaCurtoFin(valor)}`;
  const sub = forma ? `${periodoTextoRel(r.periodo)} · ${finEsc(nomeCaixasRel(r))}` : finEsc(nomeCaixasRel(r));
  const camada = abrirDetalheRel(titulo, sub, Fomito.carregando());
  const q = new URLSearchParams(consultaRel("vendas"));
  q.set(tipo === "forma" ? "forma" : "dia", valor);
  try {
    const x = await Fomito.api("GET", `/financeiro/relatorios/lista?${q}`);
    const corpo = camada.querySelector(".rl-detalhe__corpo");
    if (!corpo) return;
    corpo.innerHTML = `
      <div class="mini-kpis"><div><span class="pequeno suave">Total</span><strong class="num">${reaisRel(x.total)}</strong></div><div><span class="pequeno suave">Pagamentos</span><strong class="num">${x.itens.length}</strong></div></div>
      <div class="rl-detalhe__lista">${x.itens.map((v) => linhaDetalheRel(finEsc(v.descricao || NOMES_CANAL_REL[v.canal] || "Venda"),
    [forma ? diaCurtoFin(v.data) : "", horaRel(v.hora), NOMES_CANAL_REL[v.canal], forma ? "" : finEsc(v.formaNome), finEsc(v.caixaNome)].filter(Boolean).join(" · "),
    reaisRel(v.valor), v.diferenca ? `${v.diferenca < 0 ? "desconto" : "acréscimo"} ${moedaC(Math.abs(v.diferenca))}` : "")).join("") || vazioRel("Nenhuma venda.")}</div>`;
  } catch (err) {
    const corpo = camada.querySelector(".rl-detalhe__corpo");
    if (corpo) corpo.innerHTML = `<p class="form-erro">${finEsc(err.message)}</p>`;
  }
}

function detalheRel(tipo, valor) {
  const d = rel.dados || {};
  if (tipo === "forma" || tipo === "dia") return detalheVendasRel(tipo, valor);
  if (tipo === "categoria") {
    const k = d.vendas?.categorias.find((x) => String(x.id) === String(valor));
    if (!k) return;
    return abrirDetalheRel(k.nome, `${periodoTextoRel(d.vendas.periodo)} · ${reaisRel(k.valor)} · ${k.qtd} ${k.qtd === 1 ? "item" : "itens"}`,
      `<div class="rl-detalhe__lista">${k.produtos.map((p) => linhaDetalheRel(finEsc(p.nome), `${p.qtd} un.`, reaisRel(p.valor), d.vendas.totalItens ? pctRel((p.valor * 100) / d.vendas.totalItens) : "")).join("")}</div>`);
  }
  if (tipo === "garcom") {
    const g = d.servico?.lista[Number(valor)];
    if (!g) return;
    return abrirDetalheRel(g.nome, `${periodoTextoRel(d.servico.periodo)} · serviço ${reaisRel(g.valor)}`,
      `<div class="rl-detalhe__lista">${(g.detalhe || []).map((m) => linhaDetalheRel(`${m.mesa != null ? Fomito.comandas.mesaTexto(m.mesa) : "Mesa"} · comanda #${m.comanda}`, m.data ? diaCurtoFin(m.data) : "", moedaC(m.valor), m.noConvenio ? `${moedaC(m.noConvenio)} no convênio` : "")).join("") || vazioRel("Nenhuma mesa.")}</div>`);
  }
  if (tipo === "pessoa") {
    const p = d.equipe?.pessoas[Number(valor)];
    if (!p) return;
    const desc = p.itens.descontos.map((x) => linhaDetalheRel(finEsc(x.descricao || "-"), [diaCurtoFin(x.data), x.correcao ? "Correção de pagamento" : "", finEsc(x.motivo)].filter(Boolean).join(" · "),
      `${x.diferenca > 0 ? "+" : "−"} ${moedaC(Math.abs(x.diferenca))}`, `cobrado ${moedaC(x.cobrado)}`)).join("");
    const canc = p.itens.cancelamentos.map((c) => linhaDetalheRel(c.tipo === "mesa" ? `${Fomito.comandas.mesaTexto(c.mesa)} · comanda #${c.comanda}` : `Pedido #${c.num}${c.cliente ? ` · ${finEsc(c.cliente)}` : ""}`,
      [diaCurtoFin(c.data), horaRel(c.em), NOMES_CANAL_REL[c.canal], finEsc(c.motivo)].filter(Boolean).join(" · "), moedaC(c.valor))).join("");
    return abrirDetalheRel(p.nome, periodoTextoRel(d.equipe.periodo), `
      <div class="mini-kpis"><div><span class="pequeno suave">Descontos</span><strong class="num">${moedaC(p.descontos)}</strong></div><div><span class="pequeno suave">Cancelamentos</span><strong class="num">${moedaC(p.cancelamentos)}</strong></div></div>
      ${desc ? `<div class="ficha-bloco"><span class="rotulo">Descontos e acréscimos (${p.itens.descontos.length})</span><div class="rl-detalhe__lista">${desc}</div></div>` : ""}
      ${canc ? `<div class="ficha-bloco"><span class="rotulo">Cancelamentos (${p.itens.cancelamentos.length})</span><div class="rl-detalhe__lista">${canc}</div></div>` : ""}`);
  }
}

/* ==========================================================================
   7. CLIQUES
   ========================================================================== */
document.addEventListener("click", (e) => {
  const alvo = (sel) => e.target.closest(sel);
  if (!alvo('[data-secao="relatorios"].secao')) return;
  const aba = alvo("[data-aba-rel]");
  if (aba) return mudarFiltroRel({ aba: aba.dataset.abaRel });
  const periodo = alvo("[data-periodo-rel]");
  if (periodo) {
    const p = periodo.dataset.periodoRel;
    return mudarFiltroRel(p === "personalizado" ? { periodo: p, de: filtroRel().de || `${diaHoje().slice(0, 8)}01`, ate: filtroRel().ate || diaHoje() } : { periodo: p });
  }
  if (alvo("[data-comparar-rel]")) return mudarFiltroRel({ comparar: !filtroRel().comparar });
  const sub = alvo("[data-sub-rel]");
  if (sub) return mudarFiltroRel({ sub: sub.dataset.subRel });
  const visao = alvo("[data-visao-rel]");
  if (visao) return mudarFiltroRel({ visao: visao.dataset.visaoRel });
  const mais = alvo("[data-mais-rel]");
  if (mais) { Object.assign(filtroRel(), { mais: mais.dataset.maisRel }); lembrarFiltroRel(); return desenharRelatorios(); }
  const grafico = alvo("[data-grafico-rel]");
  if (grafico) { Object.assign(filtroRel(), { grafico: grafico.dataset.graficoRel }); lembrarFiltroRel(); return desenharRelatorios(); }
  const ranking = alvo("[data-ranking-rel]");
  if (ranking) { Object.assign(filtroRel(), { rankingCli: ranking.dataset.rankingRel }); lembrarFiltroRel(); return desenharRelatorios(); }
  const ir = alvo("[data-ir-rel]");
  if (ir) return abrirSecao(ir.dataset.irRel);
  const detalhe = alvo("[data-detalhe-rel]");
  if (detalhe) { rel.origemDetalhe = detalhe; return detalheRel(detalhe.dataset.detalheRel, detalhe.dataset.valor); }
  const cliente = alvo("[data-cliente-rel]");
  if (cliente && relVeClientes()) return abrirCliente(cliente.dataset.clienteRel); // a ficha (clientes.js)
});
/* Linha ou barra com o teclado (Enter ou espaço): o mesmo detalhe do toque */
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" && e.key !== " ") return;
  const alvo = e.target.closest?.('[data-secao="relatorios"].secao [data-detalhe-rel]');
  if (!alvo || alvo !== e.target) return;
  e.preventDefault();
  rel.origemDetalhe = alvo;
  detalheRel(alvo.dataset.detalheRel, alvo.dataset.valor);
});

document.addEventListener("change", (e) => {
  if (!e.target.closest?.('[data-secao="relatorios"].secao')) return;
  const caixa = e.target.dataset.caixaRel;
  if (caixa !== undefined) {
    const ids = new Set(caixasDoRel());
    if (!caixa) ids.clear(); else if (e.target.checked) ids.add(Number(caixa)); else ids.delete(Number(caixa));
    fin.multiAberto = true;
    return mudarFiltroRel({ caixas: [...ids].join(",") });
  }
  const campo = e.target.dataset.filtroRel;
  if (campo) return mudarFiltroRel({ [campo]: e.target.value });
  const check = e.target.dataset.checkRel;
  if (check) mudarFiltroRel({ [check]: e.target.checked });
});
