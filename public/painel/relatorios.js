/* ==========================================================================
   FOMITO · PAINEL › CAIXA › RELATÓRIOS (caixa novo, fase 5 do plano do Lucas)
   --------------------------------------------------------------------------
   Carregado depois do financeiro.js (usa fin, finContas, moedaC, finEsc...)
   e antes do painel.js. Só o administrador.
     1. Estado e filtros   → caixas, período, visão, "Ignorar repasses" (vem marcado)
     2. Abas               → Categorias, Fluxo diário, Saldo, Sessões, Formas, Descontos,
                             A receber, Serviço e Clientes (ranking). Rótulos curtos desde 07/12/2026:
                             as nove abas cabem numa linha no notebook (1280 px com o menu aberto)
     3. Gráficos           → saldo do dia a dia (linha) e barras das formas
     4. Cliques

   Todo relatório fecha: saldo no início + entradas − saídas = saldo no fim.
   Os números chegam prontos do servidor (src/caixa/relatorios.js), em CENTAVOS.
   ========================================================================== */

/* ---------- 1. Estado e filtros ---------- */
const REL_PADRAO = { aba: "categorias", caixas: "", periodo: "mes", de: "", ate: "", ignorarRepasses: true, visao: "dia", data: "", rankingCli: "gasto" };
const REL_ABAS = [
  ["categorias", "grade", "Categorias"], // fluxo por categoria
  ["diario", "sobe", "Fluxo diário"],
  ["saldos", "conta", "Saldo"], // saldo em uma data
  ["sessoes", "relogio", "Sessões"], // sessões e fechamentos
  ["formas", "cartao", "Formas"], // formas de pagamento
  ["descontos", "moeda", "Descontos"],
  ["receber", "relogio", "A receber"], // Etapa 5 · lote 4
  ["servico", "mesa", "Serviço"], // serviço por garçom (Etapa 5 · lote 6)
  ["clientes", "pessoas", "Clientes"], // 07/12/2026: o ranking que era o pódio da página Clientes
];
/* Aba Clientes: os números vêm de Fomito.clientes.lista(), que o servidor só manda a quem tem uma tela que usa o cadastro
   (src/estado.js: Clientes, Frente de caixa ou Pedidos). Com só a permissão de Relatórios a lista chega vazia, então a aba
   aparece só para quem também vê a página Clientes (tela.clientes). Ela não usa caixa nem período e não vai ao servidor. */
const relVeClientes = () => pode("tela.clientes");
const relAbas = () => REL_ABAS.filter(([id]) => id !== "clientes" || relVeClientes());
/* A aba lembrada que deixou de ser permitida (perdeu Clientes) volta para a primeira */
function abaRelValida() {
  const f = filtroRel();
  if (!relAbas().some(([id]) => id === f.aba)) f.aba = REL_PADRAO.aba;
  return f.aba;
}
/* Em quais abas o "Ignorar repasses" muda alguma coisa (no saldo numa data e nas sessões não muda) */
const REL_COM_REPASSE = ["categorias", "diario", "formas"];
const rel = { filtro: null, dados: null, erro: "", carregando: false };

const chaveFiltroRel = () => `fomito.filtroRel.${usuarioLogado.usuario || usuarioLogado.nome || ""}`;
function filtroRel() {
  if (rel.filtro) return rel.filtro;
  rel.filtro = { ...REL_PADRAO };
  try { Object.assign(rel.filtro, JSON.parse(localStorage.getItem(chaveFiltroRel()) || "{}")); } catch { /* sem armazenamento */ }
  return rel.filtro;
}
const lembrarFiltroRel = () => { try { localStorage.setItem(chaveFiltroRel(), JSON.stringify(rel.filtro)); } catch { /* sem armazenamento */ } };
const caixasDoRel = () => String(filtroRel().caixas || "").split(",").map(Number).filter((id) => id && finConta(id));

function consultaRel() {
  const f = filtroRel();
  const q = new URLSearchParams();
  if (f.caixas) q.set("caixas", caixasDoRel().join(","));
  if (f.aba === "saldos") { if (f.data) q.set("data", f.data); return q.toString(); }
  q.set("periodo", f.periodo);
  if (f.periodo === "personalizado") { q.set("de", f.de); q.set("ate", f.ate); }
  if (REL_COM_REPASSE.includes(f.aba)) q.set("ignorarRepasses", f.ignorarRepasses ? "1" : "0");
  if (f.aba === "categorias") q.set("visao", f.visao);
  return q.toString();
}
const faltaData = () => { const f = filtroRel(); return !["saldos", "receber", "clientes"].includes(f.aba) && f.periodo === "personalizado" && (!f.de || !f.ate); };

let pedidoRel = 0;
async function carregarRel() {
  if (faltaData() || abaRelValida() === "clientes") { rel.dados = null; return; }
  const meu = ++pedidoRel;
  rel.carregando = true;
  try {
    const r = await Fomito.api("GET", `/financeiro/relatorios/${filtroRel().aba}?${consultaRel()}`);
    if (meu === pedidoRel) { rel.dados = r; rel.erro = ""; }
  } catch (err) { if (meu === pedidoRel) { rel.dados = null; rel.erro = err.message; } }
  if (meu === pedidoRel) rel.carregando = false;
}

async function renderRelatorios() {
  const secao = $('[data-secao="relatorios"].secao');
  if (!fin.contas) secao.innerHTML = `<div class="card painel-card"><p class="suave">Carregando…</p></div>`;
  await carregarBaseFin();
  if (filtroRel().caixas) filtroRel().caixas = caixasDoRel().join(",");
  desenharRelatorios();
  await carregarRel();
  desenharRelatorios();
}

const mudarFiltroRel = (mudanca) => {
  Object.assign(filtroRel(), mudanca);
  lembrarFiltroRel();
  rel.dados = null;
  desenharRelatorios();
  carregarRel().then(desenharRelatorios);
};

/* ---------- Ajudantes de texto e número ---------- */
const MESES_REL = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const DIAS_SEMANA_REL = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const rotuloColRel = (id) => (id.length === 7 ? `${MESES_REL[Number(id.slice(5, 7)) - 1]}/${id.slice(2, 4)}` : `${id.slice(8, 10)}/${id.slice(5, 7)}`);
const semanaRel = (iso) => DIAS_SEMANA_REL[new Date(`${iso}T12:00:00`).getDay()];
const periodoTextoRel = (p) => (!p ? "" : p.de === p.ate ? dataInteira(p.de) : `${dataInteira(p.de)} a ${dataInteira(p.ate)}`);
/* Valor na tabela: zero vira um traço clarinho (a tabela fica limpa) */
const celRel = (c, classe = "") => `<td class="dir num ${classe} ${c < 0 ? "valor-saida" : ""}">${c ? moedaC(c) : `<span class="rel-zero">–</span>`}</td>`;
/* No fluxo por categoria (muitas colunas) o valor vai sem o "R$" (o título já diz que é em reais) */
const celNumRel = (c, classe = "") => `<td class="dir num ${classe} ${c < 0 ? "valor-saida" : ""}">${c ? (c / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : `<span class="rel-zero">–</span>`}</td>`;
/* Eixo do gráfico: "R$ 1,2 mil" */
const curtoRel = (c) => {
  const v = c / 100, a = Math.abs(v);
  const t = a >= 1e6 ? `${String(+(a / 1e6).toFixed(1)).replace(".", ",")} mi` : a >= 1000 ? `${String(+(a / 1000).toFixed(1)).replace(".", ",")} mil` : String(Math.round(a));
  return `${v < 0 ? "−" : ""}${t}`;
};
const nomeCaixasRel = (r) => (r.todos ? "Todos os caixas" : r.caixas.map((id) => finConta(id)?.nome || "").join(", "));

/* ---------- Filtros ---------- */
function filtroCaixasRel() {
  const ids = caixasDoRel();
  const nomes = ids.map((id) => finConta(id).nome);
  const resumo = !ids.length ? "Todos os caixas" : ids.length === 1 ? nomes[0] : `${ids.length} caixas`;
  return `<div class="fin-filtro"><span>Caixa</span>
    <details class="fin-multi" ${fin.multiAberto ? "open" : ""}>
      <summary class="input" title="${finEsc(nomes.join(", "))}"><span class="fin-multi__resumo">${finEsc(resumo)}</span>${icone("baixo", "ic--sm")}</summary>
      <div class="fin-multi__lista">
        <label class="check-linha fin-multi__todos"><input type="checkbox" data-caixa-rel="" ${!ids.length ? "checked" : ""}> Todos os caixas</label>
        ${finContas().map((k) => `<label class="check-linha"><input type="checkbox" data-caixa-rel="${k.id}" ${ids.includes(k.id) ? "checked" : ""}> <span>${finEsc(k.nome)}${k.ativo ? "" : ` <span class="fraco">(desativado)</span>`}</span></label>`).join("")}
      </div>
    </details></div>`;
}

function filtrosRel() {
  const f = filtroRel();
  const q = consultaRel();
  const exportar = faltaData() ? "" : `<div class="fin-exportar" role="group" aria-label="Exportar">
      <span class="pequeno fraco">Exportar</span>
      <a class="btn btn--contorno btn--sm" href="/api/financeiro/relatorios/${f.aba}/exportar?formato=csv&${q}" download title="Planilha para o Excel, com os filtros no cabeçalho">${icone("nota", "ic--sm")} CSV</a>
      <a class="btn btn--contorno btn--sm" href="/api/financeiro/relatorios/${f.aba}/exportar?formato=pdf&${q}" target="_blank" rel="noopener" title="Abre a página pronta para imprimir ou salvar em PDF">${icone("impressora", "ic--sm")} PDF</a>
    </div>`;
  return `
    <div class="card painel-card fin-filtros rel-filtros">
      <div class="fin-filtros__linha">
        ${filtroCaixasRel()}
        ${f.aba === "receber" ? `<span class="pequeno fraco">De hoje em diante (o período não se aplica).</span>` : f.aba === "saldos" ? `
          <label class="fin-filtro fin-filtro--data"><span>Saldo no fim do dia</span><input type="date" class="input" data-filtro-rel="data" value="${f.data || diaHoje()}" max="${diaHoje()}"></label>` : `
          <div class="fin-filtro"><span>Período</span>
            <div class="filtros-forma">${PERIODOS_FIN.map(([id, nome]) => `<button class="chip-forma ${f.periodo === id ? "ativo" : ""}" data-periodo-rel="${id}">${nome}</button>`).join("")}</div>
          </div>
          ${f.periodo === "personalizado" ? `
            <label class="fin-filtro fin-filtro--data"><span>De</span><input type="date" class="input" data-filtro-rel="de" value="${f.de}" max="${diaHoje()}"></label>
            <label class="fin-filtro fin-filtro--data"><span>Até</span><input type="date" class="input" data-filtro-rel="ate" value="${f.ate}" max="${diaHoje()}"></label>` : ""}`}
        ${f.aba === "categorias" ? `
          <div class="fin-filtro"><span>Colunas</span>
            <div class="segmentado segmentado--sm rel-visao" role="tablist">${[["dia", "Por dia"], ["mes", "Por mês"]].map(([id, nome]) => `<button type="button" class="${f.visao === id ? "ativo" : ""}" data-visao-rel="${id}">${nome}</button>`).join("")}</div>
          </div>` : ""}
      </div>
      <div class="fin-filtros__linha fin-filtros__checks">
        ${REL_COM_REPASSE.includes(f.aba)
    ? `<label class="check-linha" title="Oculta os repasses (envio ao cofre, reforço de troco, depósito) das entradas e saídas. O saldo dos caixas não é alterado."><input type="checkbox" data-check-rel="ignorarRepasses" ${f.ignorarRepasses ? "checked" : ""}> Ignorar repasses</label>`
    : `<span class="pequeno fraco">${f.aba === "saldos" ? "Repasses não alteram o saldo total dos caixas: o valor sai de um caixa e entra em outro." : "Cada sessão corresponde ao período entre a abertura e o fechamento de um caixa (gaveta ou bolsa)."}</span>`}
        <span class="rel-exportar">${exportar}</span>
      </div>
    </div>`;
}

/* ==========================================================================
   2. ABAS
   ========================================================================== */
function desenharRelatorios() {
  const secao = $('[data-secao="relatorios"].secao');
  if (!secao || secao.hidden) return;
  const f = filtroRel();
  abaRelValida();
  const r = rel.dados;
  const corpo = f.aba === "clientes" ? relClientes() : faltaData() ? `<div class="card painel-card"><p class="suave rel-vazio">Selecione as datas inicial e final.</p></div>`
    : rel.erro ? `<div class="card painel-card"><p class="form-erro">${finEsc(rel.erro)}</p></div>`
      : !r || r.tipo !== f.aba ? `<div class="card painel-card"><p class="suave rel-vazio">Carregando…</p></div>`
        : ({ categorias: relCategorias, diario: relDiario, saldos: relSaldos, sessoes: relSessoes, formas: relFormas, descontos: relDescontos, receber: relReceber, servico: relServico })[f.aba](r);
  secao.innerHTML = `
    <nav class="abas">${relAbas().map(([id, ic, nome]) => `<button class="aba ${f.aba === id ? "ativo" : ""}" data-aba-rel="${id}">${icone(ic, "ic--sm")}${nome}</button>`).join("")}</nav>
    ${f.aba === "clientes" ? "" : filtrosRel()}
    ${corpo}`;
  if (r && r.tipo === "diario" && f.aba === "diario") {
    /* Tela larga: o desenho acompanha a largura do cartão (as letras não esticam) */
    if (larguraDoDesenho(GRAF_REL, secao.querySelector(".rel-grafico"), 300)) return desenharRelatorios();
    ligarGraficoRel(secao.querySelector(".rel-grafico"), r.dias);
  }
}

/* ---------- Clientes: os 5 que mais gastam, mais pedem ou são mais frequentes ----------
   Uma tabela curta com o seletor do critério (o critério fica lembrado com os filtros). Clique na linha abre a ficha. */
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
function relClientes() {
  const f = filtroRel();
  const criterio = RANKINGS_CLI[f.rankingCli] ? f.rankingCli : "gasto";
  const top = topClientesRel(Fomito.clientes.lista(), criterio);
  const col = RANKINGS_CLI[criterio].coluna;
  const destaque = (id) => (id === col ? "forte rel-ranking__criterio" : "");
  return `
    <div class="card painel-card">
      <div class="painel-card__topo" style="flex-wrap:wrap">
        <h3>Ranking dos clientes</h3>
        <div class="segmentado segmentado--sm" role="tablist" aria-label="Critério do ranking">
          ${Object.entries(RANKINGS_CLI).map(([id, r]) => `<button type="button" class="${criterio === id ? "ativo" : ""}" role="tab" aria-selected="${criterio === id}" data-ranking-rel="${id}">${r.nome}</button>`).join("")}
        </div>
      </div>
      ${top.length ? `
      <div class="tabela-rolagem">
        <table class="tabela rel-ranking">
          <thead><tr><th>Posição</th><th>Cliente</th><th class="dir">Pedidos</th><th class="dir">Em 60 dias</th><th class="dir">Gasto total</th></tr></thead>
          <tbody>${top.map((c, i) => `
            <tr class="linha-clicavel" data-cliente-rel="${c.telefone}">
              <td><span class="ranking__pos ranking__pos--${i + 1}">${i + 1}º</span></td>
              <td><span class="forte">${finEsc(c.nome)}</span></td>
              <td class="dir num ${destaque("pedidos")}">${c.pedidos}</td>
              <td class="dir num ${destaque("em60")}">${c.ultimos60 || 0}</td>
              <td class="dir num ${destaque("gasto")}">${moeda(c.gasto)}</td>
            </tr>`).join("")}</tbody>
        </table>
      </div>` : `<p class="suave rel-vazio">Nenhum cliente com pedidos.</p>`}
    </div>`;
}

/* Os quatro números do topo: saldo no início + entradas − saídas = saldo no fim */
function contaRel({ saldoInicial, entradas, saidas, repasses, saldoFinal }, sub = "") {
  const card = (rotulo, valor, classe, nota = "") => `
    <div class="card kpi rel-kpi ${classe}">
      <span class="kpi__rotulo">${rotulo}</span>
      <span class="kpi__valor num">${moedaC(valor)}</span>
      ${nota ? `<span class="pequeno fraco">${nota}</span>` : ""}
    </div>`;
  const op = (t) => `<span class="rel-op" aria-hidden="true">${t}</span>`;
  return `
    <div class="rel-conta">
      ${card("Saldo inicial", saldoInicial, "")}
      ${op("+")}${card("Entradas", entradas, "rel-kpi--entrada")}
      ${op("−")}${card("Saídas", saidas, "rel-kpi--saida")}
      ${repasses ? `${op(repasses > 0 ? "+" : "−")}${card("Repasses", Math.abs(repasses), "rel-kpi--repasse", repasses > 0 ? "recebidos de outros caixas" : "enviados a outros caixas")}` : ""}
      ${op("=")}${card("Saldo final", saldoFinal, "rel-kpi--total", sub)}
    </div>`;
}

/* ---------- 10.1 Fluxo por categoria ---------- */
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
    ${contaRel({ saldoInicial: r.saldoInicial, entradas: r.entradas.total, saidas: r.saidas.total, repasses: r.repasses?.total, saldoFinal: r.saldoFinal })}
    <div class="card painel-card">
      <div class="painel-card__topo">
        <div class="pilha" style="gap:2px"><h3>Fluxo de caixa realizado <span class="suave" style="font-weight:500">· ${periodoTextoRel(r.periodo)}</span></h3>
        <span class="pequeno suave">${finEsc(nomeCaixasRel(r))} · valores em R$ · ${r.visao === "mes" ? "uma coluna por mês" : "uma coluna por dia"}${r.ignorarRepasses ? " · repasses ocultos" : ""}</span></div>
      </div>
      ${vazio ? `<p class="suave rel-vazio">Nenhuma entrada ou saída neste período.</p>` : `
      <div class="tabela-rolagem rel-rolagem">
        <table class="tabela rel-fluxo">
          <thead><tr><th>Categoria</th>${cols.map((c) => `<th class="dir">${rotuloColRel(c.id)}${r.visao === "dia" ? `<small>${semanaRel(c.id)}</small>` : ""}</th>`).join("")}<th class="dir rel-col-total">Total</th></tr></thead>
          <tbody>
            ${linha("Saldo inicial", cols.map((c) => c.saldoInicial), r.saldoInicial, "rel-saldo")}
            ${lado("Entradas", r.entradas, "rel-titulo--entrada")}
            ${lado("Saídas", r.saidas, "rel-titulo--saida")}
            ${temRepasse ? linha(`Repasses <span class="pequeno fraco">(entradas − saídas)</span>`, r.repasses.valores, r.repasses.total, "rel-sub") : ""}
            ${linha("Resultado", r.resultado.valores, r.resultado.total, "rel-resultado")}
            ${linha("Saldo final", cols.map((c) => c.saldoFinal), r.saldoFinal, "rel-saldo")}
          </tbody>
        </table>
      </div>`}
      ${temRepasse ? `<p class="pequeno fraco">Quando apenas alguns caixas são selecionados, as entradas e saídas por repasse aparecem em uma linha separada para que a conta feche.</p>` : ""}
    </div>`;
}

/* ---------- 10.2 Fluxo diário (com o gráfico do saldo) ---------- */
function relDiario(r) {
  const rep = r.ignorarRepasses && r.dias.some((d) => d.repasses);
  const movimentados = r.dias.filter((d) => d.qtd);
  return `
    ${contaRel({ saldoInicial: r.saldoInicial, entradas: r.totais.entradas, saidas: r.totais.saidas, repasses: r.totais.repasses, saldoFinal: r.saldoFinal })}
    <div class="card painel-card">
      <div class="painel-card__topo grafico__topo">
        <div class="pilha" style="gap:2px"><h3>Saldo no fim de cada dia <span class="suave" style="font-weight:500">· ${periodoTextoRel(r.periodo)}</span></h3>
          <span class="pequeno suave">${finEsc(nomeCaixasRel(r))}${r.menor && r.dias.length > 1 ? ` · menor: ${moedaC(r.menor.saldo)} em ${diaCurtoFin(r.menor.data)} · maior: ${moedaC(r.maior.saldo)} em ${diaCurtoFin(r.maior.data)}` : ""}</span></div>
        <div class="rel-legenda"><span><i class="rel-leg rel-leg--linha"></i>Saldo</span><span><i class="rel-leg rel-leg--ent"></i>Dia positivo</span><span><i class="rel-leg rel-leg--sai"></i>Dia negativo</span></div>
      </div>
      <div class="grafico rel-grafico">${graficoSaldoRel(r.dias)}</div>
    </div>
    <div class="card painel-card">
      <div class="painel-card__topo"><h3>Dia a dia</h3><span class="pequeno suave">${movimentados.length} ${movimentados.length === 1 ? "dia com movimento" : "dias com movimento"}</span></div>
      <div class="tabela-rolagem">
        <table class="tabela rel-tabela">
          <thead><tr><th>Dia</th><th class="dir">Entradas</th><th class="dir">Saídas</th>${rep ? `<th class="dir">Repasses</th>` : ""}<th class="dir">Resultado</th><th class="dir">Saldo no fim do dia</th></tr></thead>
          <tbody>${[...r.dias].reverse().map((d) => `
            <tr class="${d.qtd ? "" : "rel-dia-parado"}">
              <td><span class="forte">${diaCurtoFin(d.data)}</span> <span class="pequeno fraco">${semanaRel(d.data)}</span></td>
              ${celRel(d.entradas, "valor-entrada")}${celRel(d.saidas, "valor-saida")}${rep ? celRel(d.repasses) : ""}
              ${celRel(d.resultado, "forte")}
              <td class="dir num forte ${d.saldoFinal < 0 ? "valor-saida" : ""}">${moedaC(d.saldoFinal)}</td>
            </tr>`).join("")}</tbody>
          <tfoot><tr class="rel-resultado"><td>Total</td>${celRel(r.totais.entradas, "valor-entrada")}${celRel(r.totais.saidas, "valor-saida")}${rep ? celRel(r.totais.repasses) : ""}${celRel(r.totais.resultado)}<td class="dir num">${moedaC(r.saldoFinal)}</td></tr></tfoot>
        </table>
      </div>
    </div>`;
}

/* ---------- 10.3 Saldo por caixa numa data ---------- */
function relSaldos(r) {
  const maior = Math.max(1, ...r.lista.map((k) => Math.abs(k.saldo)));
  const hoje = r.data === diaHoje();
  return `
    <div class="card painel-card fin-total rel-total">
      <div class="pilha" style="gap:2px"><span class="pequeno suave">Saldo ${r.todos ? "de todos os caixas" : "dos caixas selecionados"} no fim de ${dataInteira(r.data)}</span>
        <span class="fin-total__valor num ${r.total < 0 ? "valor-saida" : ""}">${moedaC(r.total)}</span>
        ${hoje ? "" : `<span class="pequeno fraco">Saldo atual: ${moedaC(r.totalAgora)} (${r.totalAgora >= r.total ? "+" : "−"} ${moedaC(Math.abs(r.totalAgora - r.total))} desde então)</span>`}</div>
    </div>
    <div class="card painel-card">
      <div class="tabela-rolagem">
        <table class="tabela rel-tabela">
          <thead><tr><th>Caixa</th><th>Tipo</th><th>Último movimento</th><th class="rel-barra-col"></th><th class="dir">Saldo em ${diaCurtoFin(r.data)}</th>${hoje ? "" : `<th class="dir">Saldo atual</th>`}</tr></thead>
          <tbody>${r.lista.map((k) => `
            <tr>
              <td><span class="linha" style="gap:10px"><span class="rel-icone">${icone(iconeConta(k), "ic--sm")}</span><span class="forte">${finEsc(k.nome)}</span>${k.ativo ? "" : ` <span class="tag tag--cinza">Desativado</span>`}</span></td>
              <td class="suave">${finEsc(k.tipoNome)}</td>
              <td class="suave">${k.ultimo ? dataInteira(k.ultimo) : "Sem movimento"}</td>
              <td class="rel-barra-col"><span class="rel-barra"><i class="${k.saldo < 0 ? "neg" : ""}" style="width:${Math.round((Math.abs(k.saldo) / maior) * 100)}%"></i></span></td>
              <td class="dir num forte ${k.saldo < 0 ? "valor-saida" : ""}">${moedaC(k.saldo)}</td>
              ${hoje ? "" : `<td class="dir num suave">${moedaC(k.saldoAgora)}</td>`}
            </tr>`).join("") || `<tr><td colspan="6" class="suave rel-vazio">Nenhum caixa.</td></tr>`}</tbody>
          <tfoot><tr class="rel-resultado"><td colspan="4">Total</td><td class="dir num">${moedaC(r.total)}</td>${hoje ? "" : `<td class="dir num">${moedaC(r.totalAgora)}</td>`}</tr></tfoot>
        </table>
      </div>
    </div>`;
}

/* ---------- 10.4 Sessões e fechamentos ---------- */
function relSessoes(r) {
  const t = r.totais;
  const dif = (v) => (v == null ? `<span class="fraco">-</span>` : v === 0 ? `<span class="tag tag--verde">Sem diferença</span>` : `<span class="num forte ${v < 0 ? "valor-saida" : "valor-entrada"}">${v > 0 ? "+" : "−"} ${moedaC(Math.abs(v))}</span>`);
  return `
    <div class="kpis rel-kpis">
      <div class="card kpi"><span class="kpi__rotulo">Sessões fechadas</span><span class="kpi__valor num">${t.sessoes}</span><span class="pequeno fraco">${t.comDiferenca} com diferença${r.abertas ? ` · ${r.abertas} aberta${r.abertas > 1 ? "s" : ""} agora` : ""}</span></div>
      <div class="card kpi rel-kpi--entrada"><span class="kpi__rotulo">Sobras</span><span class="kpi__valor num">${moedaC(t.sobras)}</span></div>
      <div class="card kpi rel-kpi--saida"><span class="kpi__rotulo">Faltas</span><span class="kpi__valor num">${moedaC(t.faltas)}</span></div>
      <div class="card kpi rel-kpi--total"><span class="kpi__rotulo">Resultado</span><span class="kpi__valor num ${t.resultado < 0 ? "valor-saida" : ""}">${t.resultado < 0 ? "−" : ""} ${moedaC(Math.abs(t.resultado))}</span><span class="pequeno fraco">${t.revisadas} revisada${t.revisadas === 1 ? "" : "s"} após o fechamento</span></div>
    </div>
    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>Sobras e faltas por pessoa</h3><span class="pequeno fraco">Sobra ou falta da bolsa: do responsável por ela. Da gaveta: de quem fechou (contou) o caixa.</span></div></div>
      <div class="tabela-rolagem">
        <table class="tabela rel-tabela">
          <thead><tr><th>Pessoa</th><th class="dir">Sessões</th><th class="dir">Com diferença</th><th class="dir">Sobras</th><th class="dir">Faltas</th><th class="dir">Resultado</th></tr></thead>
          <tbody>${r.porOperador.map((o) => `
            <tr><td><span class="linha" style="gap:10px"><span class="avatar-mini">${finEsc(iniciais(o.operador))}</span><span class="forte">${finEsc(o.operador)}</span></span></td>
              <td class="dir num">${o.sessoes}</td><td class="dir num">${o.comDiferenca}</td>
              ${celRel(o.sobras, "valor-entrada")}${celRel(o.faltas, "valor-saida")}
              <td class="dir">${dif(o.resultado)}</td></tr>`).join("") || `<tr><td colspan="6" class="suave rel-vazio">Nenhuma sessão fechada neste período.</td></tr>`}</tbody>
        </table>
      </div>
    </div>
    <div class="card painel-card">
      <div class="painel-card__topo"><h3>Sessões</h3><span class="pequeno suave">${r.lista.length} no período</span></div>
      <div class="tabela-rolagem">
        <table class="tabela rel-tabela">
          <thead><tr><th>Dia</th><th>Caixa</th><th>Responsável</th><th>Abertura</th><th>Fechamento</th><th class="dir">Valor inicial</th><th class="dir">Esperado</th><th class="dir">Contado</th><th class="dir">Diferença</th></tr></thead>
          <tbody>${r.lista.map((s) => `
            <tr class="${s.aberta ? "rel-dia-parado" : ""}">
              <td><span class="forte">${s.dia ? diaCurtoFin(s.dia) : "-"}</span></td>
              <td>${finEsc(s.caixaNome)}</td>
              <td>${finEsc(s.operador)}</td>
              <td class="suave pequeno">${horaFin(s.abertaEm)}${s.abertaPor ? `<br>${finEsc(s.abertaPor)}` : ""}</td>
              <td class="suave pequeno">${s.aberta ? `<span class="tag tag--roxo">Aberta agora</span>` : `${horaFin(s.fechadaEm)}${s.fechadaPor ? `<br>${finEsc(s.fechadaPor)}` : ""}`}</td>
              <td class="dir num">${moedaC(s.abriuCom)}${s.diferencaAbertura ? `<br><span class="pequeno ${s.diferencaAbertura < 0 ? "valor-saida" : "valor-entrada"}">${s.diferencaAbertura > 0 ? "+" : "−"} ${moedaC(Math.abs(s.diferencaAbertura))} na abertura</span>` : ""}</td>
              <td class="dir num">${s.esperado == null ? "-" : moedaC(s.esperado)}</td>
              <td class="dir num">${s.contado == null ? "-" : moedaC(s.contado)}</td>
              <td class="dir">${s.aberta ? "" : dif(s.diferenca)}${s.revisoes ? `<br><span class="tag tag--amarelo" title="Contado no fechamento: ${s.contadoOriginal != null ? moedaC(s.contadoOriginal) : "-"}">Revisado${s.revisoes > 1 ? ` ${s.revisoes}x` : ""}</span>` : ""}${s.motivo && s.diferenca ? `<br><span class="pequeno fraco">${finEsc(s.motivo)}</span>` : ""}</td>
            </tr>`).join("") || `<tr><td colspan="9" class="suave rel-vazio">Nenhuma sessão neste período.</td></tr>`}</tbody>
        </table>
      </div>
    </div>`;
}

/* ---------- 10.5 Entradas por forma de pagamento ---------- */
/* Lote 9: as formas novas do cadastro com a cor do grupo e o ícone do cadastro */
const COR_FORMA_REL = new Proxy({ dinheiro: "var(--verde-escuro)", pix: "#0F766E", debito: "var(--roxo-medio)", credito: "var(--roxo)", vale: "var(--laranja)", app: "var(--laranja-escuro)" },
  { get: (o, k) => (k in o ? o[k] : "var(--roxo)") });
const ICONE_FORMA_REL = new Proxy({ dinheiro: "dinheiro", pix: "pix", debito: "cartao", credito: "cartao", vale: "nota", app: "externo" },
  { get: (o, k) => (k in o ? o[k] : typeof k === "string" ? Fomito.iconeForma(k) : undefined) });
function relFormas(r) {
  const maior = Math.max(1, ...r.formas.map((x) => x.valor));
  const pct = (p) => `${String(p).replace(".", ",")}%`;
  const semForma = r.semForma.reduce((s, x) => s + x.valor, 0);
  return `
    <div class="duas-colunas rel-formas">
      <div class="card painel-card">
        <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>Entradas por forma de pagamento <span class="suave" style="font-weight:500">· ${periodoTextoRel(r.periodo)}</span></h3><span class="pequeno suave">${finEsc(nomeCaixasRel(r))}</span></div></div>
        ${r.formas.length ? `<div class="rel-barras">${r.formas.map((x) => `
          <div class="rel-barras__linha">
            <span class="rel-barras__nome"><span class="rel-icone" style="color:${COR_FORMA_REL[x.forma]}">${icone(ICONE_FORMA_REL[x.forma], "ic--sm")}</span>${finEsc(x.nome)}</span>
            <span class="rel-barras__trilho"><i style="width:${Math.max(1.5, (x.valor / maior) * 100)}%;background:${COR_FORMA_REL[x.forma]}"></i></span>
            <span class="rel-barras__valor num"><b>${moedaC(x.valor)}</b><small>${pct(x.pct)} · ${x.qtd} ${x.qtd === 1 ? "lançamento" : "lançamentos"}</small></span>
          </div>`).join("")}</div>` : `<p class="suave rel-vazio">Nenhuma entrada com forma de pagamento neste período.</p>`}
      </div>
      <div class="card painel-card">
        <div class="pilha" style="gap:2px"><span class="pequeno suave">Total de entradas</span><span class="fin-total__valor num">${moedaC(r.total)}</span></div>
        <div class="fin-detalhe">
          ${r.formas.map((x) => `<div class="entre"><span>${finEsc(x.nome)}</span><span class="num">${moedaC(x.valor)}</span></div>${x.taxa ? `<div class="entre pequeno suave"><span>Taxa · líquido</span><span class="num">− ${moedaC(x.taxa)} · ${moedaC(x.liquido)}</span></div>` : ""}`).join("")}
          ${r.taxa ? `<div class="entre forte"><span>Taxas das formas</span><span class="num valor-saida">− ${moedaC(r.taxa)}</span></div><div class="entre forte"><span>Líquido das formas</span><span class="num">${moedaC(r.liquido)}</span></div>` : ""}
          ${r.semForma.length ? `
            <div class="entre rel-sem-forma"><span class="forte">Sem forma de pagamento</span><span class="num forte">${moedaC(semForma)}</span></div>
            ${r.semForma.map((x) => `<div class="entre pequeno suave"><span>${finEsc(x.nome)}</span><span class="num">${moedaC(x.valor)}</span></div>`).join("")}` : ""}
        </div>
        <p class="pequeno fraco">Vendas em convênio são consideradas quando o cliente efetua o pagamento. A taxa de entrega é somada à forma em que foi paga.</p>
      </div>
    </div>`;
}

/* ---------- Serviço por garçom (Etapa 5 · lote 6) ---------- */
function relServico(r) {
  return `
    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>Serviço por garçom <span class="suave" style="font-weight:500">· ${periodoTextoRel(r.periodo)}</span></h3><span class="pequeno suave">${finEsc(nomeCaixasRel(r))}</span></div></div>
      <div class="tabela-rolagem">
        <table class="tabela rel-tabela">
          <thead><tr><th>Garçom</th><th class="dir">Mesas</th><th class="dir">Serviço</th></tr></thead>
          <tbody>${r.lista.map((x) => `<tr><td>${finEsc(x.nome)}</td><td class="dir num">${x.mesas}</td><td class="dir num forte">${moedaC(x.valor)}${x.noConvenio ? `<br><span class="pequeno fraco">${moedaC(x.noConvenio)} no convênio</span>` : ""}</td></tr>`).join("") || `<tr><td colspan="3" class="suave rel-vazio">Nenhum serviço neste período.</td></tr>`}</tbody>
          ${r.lista.length ? `<tfoot><tr><td class="forte">Total</td><td></td><td class="dir num forte">${moedaC(r.total)}${r.noConvenio ? `<br><span class="pequeno fraco">${moedaC(r.noConvenio)} no convênio</span>` : ""}</td></tr></tfoot>` : ""}
        </table>
      </div>
      <p class="pequeno fraco">Na proporção do que cada garçom lançou. O que veio pelo QR vai para quem fechou a conta.</p>
      ${!r.todos || !pode("caixa.todos") ? `<div class="aviso">${icone("info", "ic--sm")}<span>A parte paga no convênio aparece só com todos os caixas.</span></div>` : ""}
    </div>`;
}

/* ---------- A receber (Etapa 5 · lote 4): de hoje em diante, por data prevista, forma e caixa ---------- */
function relReceber(r) {
  const t = r.total;
  const data = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  return `
    <div class="kpis rel-kpis rel-kpis--3">
      <div class="card kpi"><span class="kpi__rotulo">A receber</span><span class="kpi__valor num">${moedaC(t.liquido)}</span><span class="pequeno fraco">bruto ${moedaC(t.bruto)} · taxas ${moedaC(t.taxa)}</span></div>
      ${r.devolvidas?.qtd ? `<div class="card kpi"><span class="kpi__rotulo">Fora: com devolução</span><span class="kpi__valor num">${moedaC(r.devolvidas.bruto)}</span><span class="pequeno fraco">${r.devolvidas.qtd} ${r.devolvidas.qtd === 1 ? "venda" : "vendas"} devolvidas em outro dia</span></div>` : ""}
      <div class="card kpi"><span class="kpi__rotulo">Próximo recebimento</span><span class="kpi__valor num">${r.proximo ? moedaC(r.proximo.valor) : "-"}</span><span class="pequeno fraco">${r.proximo ? `em ${data(r.proximo.data)}` : "Nada a receber"}</span></div>
    </div>
    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>A receber <span class="suave" style="font-weight:500">· a partir de ${data(r.data)}</span></h3><span class="pequeno suave">${finEsc(nomeCaixasRel(r))}</span></div></div>
      <div class="tabela-rolagem">
        <table class="tabela rel-tabela">
          <thead><tr><th>Previsto</th><th>Forma</th><th>Caixa</th><th class="dir">Vendas</th><th class="dir">Bruto</th><th class="dir">Taxa</th><th class="dir">Líquido</th></tr></thead>
          <tbody>${r.itens.map((x) => `
            <tr><td><span class="forte">${data(x.previsto)}</span></td><td>${finEsc(x.nome)}</td><td>${finEsc(x.caixaNome)}</td><td class="dir num">${x.qtd}</td>
              <td class="dir num">${moedaC(x.bruto)}</td><td class="dir num suave">${moedaC(x.taxa)}</td><td class="dir num forte">${moedaC(x.liquido)}</td></tr>`).join("") || `<tr><td colspan="7" class="suave rel-vazio">Nada a receber.</td></tr>`}</tbody>
        </table>
      </div>
    </div>`;
}

/* ---------- Descontos e valores a mais ---------- */
function relDescontos(r) {
  const t = r.totais;
  return `
    <div class="kpis rel-kpis rel-kpis--3">
      <div class="card kpi rel-kpi--saida"><span class="kpi__rotulo">Descontos concedidos</span><span class="kpi__valor num">${moedaC(t.descontos)}</span><span class="pequeno fraco">${t.qtdDescontos} ${t.qtdDescontos === 1 ? "venda" : "vendas"}</span></div>
      <div class="card kpi rel-kpi--entrada"><span class="kpi__rotulo">Acréscimos cobrados</span><span class="kpi__valor num">${moedaC(t.aMais)}</span><span class="pequeno fraco">${t.qtdAMais} ${t.qtdAMais === 1 ? "venda" : "vendas"}</span></div>
      <div class="card kpi"><span class="kpi__rotulo">Diferença no período</span><span class="kpi__valor num ${t.aMais - t.descontos < 0 ? "valor-saida" : ""}">${t.aMais - t.descontos < 0 ? "−" : ""} ${moedaC(Math.abs(t.aMais - t.descontos))}</span></div>
    </div>
    <div class="card painel-card">
      <div class="painel-card__topo"><h3>Vendas cobradas com outro valor <span class="suave" style="font-weight:500">· ${periodoTextoRel(r.periodo)}</span></h3></div>
      <div class="tabela-rolagem">
        <table class="tabela rel-tabela">
          <thead><tr><th>Dia</th><th>Venda</th><th>Responsável</th><th>Forma</th><th class="dir">Pedido</th><th class="dir">Cobrado</th><th class="dir">Diferença</th><th>Motivo</th></tr></thead>
          <tbody>${r.lista.map((x) => `
            <tr><td><span class="forte">${diaCurtoFin(x.data)}</span></td><td>${finEsc(x.descricao || "-")}<br><span class="pequeno fraco">${finEsc(x.caixaNome)}</span></td><td>${finEsc(x.usuario || "-")}</td><td>${FORMAS_FIN[x.forma] || "-"}</td>
              <td class="dir num suave">${moedaC(x.total)}</td><td class="dir num">${moedaC(x.cobrado)}</td>
              <td class="dir num forte ${x.diferenca < 0 ? "valor-saida" : "valor-entrada"}">${x.diferenca > 0 ? "+" : "−"} ${moedaC(Math.abs(x.diferenca))}</td>
              <td class="suave">${x.correcao ? `<span class="tag tag--amarelo">Correção de pagamento</span> <span class="pequeno">pago antes ${moedaC(x.pagoAntes)}</span><br>` : ""}${finEsc(x.motivo)}</td></tr>`).join("") || `<tr><td colspan="8" class="suave rel-vazio">Nenhuma venda com desconto ou acréscimo neste período.</td></tr>`}</tbody>
        </table>
      </div>
    </div>`;
}

/* ==========================================================================
   3. GRÁFICO DO SALDO (fluxo diário)
   Em cima a linha do saldo no fim de cada dia (com área suave); embaixo, uma
   barra por dia com o resultado (verde: entrou mais; vermelho: saiu mais).
   Passando o mouse (ou o dedo), a etiqueta mostra o dia, o saldo e o resultado.
   ========================================================================== */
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
  if (!dias.length) return `<p class="suave rel-vazio">Nenhum dia neste período.</p>`;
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
      <defs><linearGradient id="gRelArea" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#4B2B8F" stop-opacity=".16"/><stop offset="1" stop-color="#4B2B8F" stop-opacity="0"/>
      </linearGradient></defs>
      ${grades}${zero}
      <path d="${area}" fill="url(#gRelArea)"/>
      <path d="${linha}" fill="none" stroke="var(--roxo)" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      <text x="${e - 10}" y="${s.zeroB + 4}" text-anchor="end">dia</text>
      <line x1="${e}" x2="${L - d}" y1="${s.zeroB}" y2="${s.zeroB}" stroke="var(--borda-forte)"/>
      ${barras}${rotulos}
      <line class="grafico__guia" x1="0" x2="0" y1="${GRAF_REL.t}" y2="${GRAF_REL.base}" stroke="var(--roxo)" stroke-dasharray="3 3" vector-effect="non-scaling-stroke" style="display:none"/>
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
    ponto.hidden = false; dica.hidden = false; guia.style.display = "";
    ponto.style.left = `${esq}%`; ponto.style.top = `${topo}%`;
    guia.setAttribute("x1", xv); guia.setAttribute("x2", xv);
    dica.innerHTML = `<span class="grafico__dica-data">${semanaRel(x.data)}, ${dataInteira(x.data)}</span><strong>${moedaC(x.saldoFinal)}</strong>
      <span class="grafico__dica-vendas">${x.qtd ? `Entradas ${moedaC(x.entradas)} · saídas ${moedaC(x.saidas)}${x.repasses ? ` · repasses ${x.repasses > 0 ? "+" : "−"}${moedaC(Math.abs(x.repasses))}` : ""}` : "Sem movimento"}</span>`;
    dica.style.left = `${esq}%`; dica.style.top = `${topo}%`;
    dica.classList.toggle("grafico__dica--esq", esq > 75);
    dica.classList.toggle("grafico__dica--dir", esq < 25);
    dica.classList.toggle("grafico__dica--baixo", topo < 30);
  };
  const esconder = () => { ponto.hidden = true; dica.hidden = true; guia.style.display = "none"; };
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
   4. CLIQUES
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
  const visao = alvo("[data-visao-rel]");
  if (visao) return mudarFiltroRel({ visao: visao.dataset.visaoRel });
  const ranking = alvo("[data-ranking-rel]");
  if (ranking) return mudarFiltroRel({ rankingCli: ranking.dataset.rankingRel });
  const cliente = alvo("[data-cliente-rel]");
  if (cliente && relVeClientes()) return abrirCliente(cliente.dataset.clienteRel); // a ficha (clientes.js)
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
