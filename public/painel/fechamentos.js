/* ==========================================================================
   FOMITO · PAINEL › FECHAMENTOS DO CAIXA NOVO (plano do Lucas, fase 3)
   --------------------------------------------------------------------------
   Carregado antes do painel.js (usa moeda, icone, $, toast, ehAdmin e
   janelaFin do financeiro.js). A lista e a página do dia ficam no caixa.js;
   daqui vêm:
     1. Os fechamentos da gaveta e das bolsas lidos do caixa novo
        (GET /financeiro/sessoes): abriu com, entrou, saiu, deveria ter,
        contado, diferença e as revisões
     2. Cartão "Gaveta e bolsas" da página do dia
     3. Janela "Revisar fechamento" (só administrador): novo contado e motivo;
        o ajuste antigo é cancelado e entra o certo, cada revisão vira uma versão
     4. Trava do mês (só administrador)
     5. Cliques
     7. Ajuste da diferença (01/12): "Fazer ajuste" no fechamento que faltou ou
        sobrou. A diferença continua registrada; o ajuste (entrada ou saída) faz
        o caixa voltar a bater e o fechamento aparece como "Bateu com ajuste".

   Dinheiro chega do servidor em CENTAVOS. O servidor confere tudo
   (src/caixa/revisao.js e src/caixa/travas.js).
   ========================================================================== */

/* lista = os caixas do dia fechados no período (GET /caixa/fechamentos), sessoes = a gaveta e as bolsas de cada um */
const fech = { lista: null, periodo: null, sessoes: null, travas: null, filtro: null, carregando: false, erro: "" };

/** Sessão da gaveta de cada caixa do dia (turno) */
const sessaoDoTurno = (turno) => (fech.sessoes || []).find((s) => String(s.turno) === String(turno)) || null;

let pedidoFech = 0;
async function carregarFechamentos() {
  if (faltaDataFech()) { Object.assign(fech, { lista: [], sessoes: [], periodo: null, erro: "" }); return renderFechamentosSeAberta(); }
  const meu = ++pedidoFech;
  fech.carregando = true;
  try {
    const q = consultaFech();
    const [c, l, t] = await Promise.all([
      Fomito.api("GET", `/caixa/fechamentos?${q}`), Fomito.api("GET", `/financeiro/sessoes?${q}`), Fomito.api("GET", "/financeiro/travas")]);
    if (meu === pedidoFech) Object.assign(fech, { lista: c.fechamentos, periodo: c.periodo, sessoes: l.fechamentos, travas: t, erro: "" });
  } catch (err) {
    if (meu === pedidoFech) Object.assign(fech, { lista: fech.lista || [], sessoes: fech.sessoes || [], erro: err.message });
  }
  if (meu !== pedidoFech) return;
  fech.carregando = false;
  renderFechamentosSeAberta();
}
const renderFechamentosSeAberta = () => { if (!$('[data-secao="fechamentos"].secao').hidden) renderFechamentos(); };

/** Depois de revisar ou travar: recarrega a lista e, se estiver na página de um dia, o cartão dele */
async function atualizarFechamentos() {
  fech.sessoes = null;
  if (diaCaixa?.id) {
    try { diaCaixa.sessao = (await Fomito.api("GET", `/financeiro/sessoes?turno=${diaCaixa.id}`)).fechamentos[0] || null; } catch { /* fica o que tinha */ }
  }
  await carregarFechamentos();
}

/* ---------- Ajudantes ---------- */
const moedaFech = (c) => moeda((Number(c) || 0) / 100);
const escFech = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const quandoFech = (ts) => new Date(ts).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/**
 * "Bateu" / "Sobrou R$ 5,00" / "Faltou R$ 20,00" a partir da diferença em centavos.
 * ajustado (centavos, entrada + / saída −): diferença registrada que o ajuste zerou → "Bateu com ajuste";
 * ajuste em parte → o que ainda falta/sobra e o selo do ajuste.
 */
function tagDifFech(dif, ajustado = 0, prefixo = "") {
  if (!dif) return `<span class="tag tag--verde">${prefixo}Bateu</span>`;
  const resto = dif + (ajustado || 0);
  const titulo = `${textoDif(dif).replace(/^./, (l) => l.toUpperCase())} no fechamento${ajustado ? ` · ajuste de ${ajustado > 0 ? "entrada" : "saída"} ${moedaFech(Math.abs(ajustado))}` : ""}`;
  if (ajustado && !resto) return `<span class="tag tag--verde tag--ajuste" title="${titulo}">${icone("ajustes", "ic--sm")} ${prefixo}Bateu com ajuste</span>`;
  const base = resto < 0 ? `<span class="tag tag--vermelho" title="${titulo}">${prefixo}${ajustado ? "Falta" : "Faltou"} ${moedaFech(-resto)}</span>` : `<span class="tag tag--amarelo" title="${titulo}">${prefixo}${ajustado ? "Sobra" : "Sobrou"} ${moedaFech(resto)}</span>`;
  return ajustado ? `${base}<span class="tag tag--cinza tag--ajuste" title="${titulo}">${icone("ajustes", "ic--sm")} ajuste ${moedaFech(Math.abs(ajustado))}</span>` : base;
}
const textoDif = (dif) => (!dif ? "bateu" : dif < 0 ? `faltou ${moedaFech(-dif)}` : `sobrou ${moedaFech(dif)}`);
const tagRevisado = (s) => (s.revisoes?.length ? `<span class="tag tag--roxo" title="Diferença revisada depois do fechamento">${icone("editar", "ic--sm")} Revisado${s.revisoes.length > 1 ? ` ${s.revisoes.length}×` : ""}</span>` : "");
const tagTravado = (s) => (s.mesTravado ? `<span class="tag tag--cinza" title="Mês travado: a revisão entra como ajuste com a data de hoje">${icone("cadeado", "ic--sm")} Mês travado</span>` : "");
const nomeSessao = (s) => (s.papel === "gaveta" ? s.caixaNome : `${s.pessoa}${s.pessoaTipo === "garcom" ? " · garçom" : " · motoboy"}`);

/* ==========================================================================
   1. Coluna da lista de fechamentos (caixa.js chama para cada dia)
   ========================================================================== */
function colunaGavetaFech(s) {
  return `
    <div class="conferida">
      <span class="pequeno"><span class="fraco">Deveria ter</span> <b class="num">${moedaFech(s.esperado)}</b></span>
      <span class="pequeno"><span class="fraco">Contado na gaveta</span> <b class="num">${moedaFech(s.contado)}</b></span>
      <span class="linha" style="gap:4px;flex-wrap:wrap">${tagDifFech(s.diferenca, s.ajustado)}${tagRevisado(s)}</span>
    </div>`;
}

/* ==========================================================================
   2. Cartão "Gaveta e bolsas" da página do dia
   ========================================================================== */
function versoesFech(s) {
  if (!s.revisoes?.length) return "";
  return `
    <details class="fech-versoes">
      <summary>${icone("relogio", "ic--sm")} ${s.revisoes.length} ${s.revisoes.length > 1 ? "revisões" : "revisão"} · contado no fechamento: ${moedaFech(s.contadoOriginal ?? s.revisoes[0].antes.contado)}</summary>
      <ol class="fech-versoes__lista">
        ${s.revisoes.map((v) => `
          <li>
            <span><b>Versão ${v.versao}</b> · ${escFech(v.por)} · ${quandoFech(v.em)}</span>
            <span class="pequeno">Contado <s class="num">${moedaFech(v.antes.contado)}</s> → <b class="num">${moedaFech(v.depois.contado)}</b> · ${textoDif(v.antes.diferenca)} → <b>${textoDif(v.depois.diferenca)}</b></span>
            <span class="pequeno suave">Motivo: ${escFech(v.motivo)}${v.mesTravado ? ` · mês travado: ajuste lançado em ${v.dataAjuste ? v.dataAjuste.split("-").reverse().join("/") : "hoje"}` : ""}</span>
          </li>`).join("")}
      </ol>
    </details>`;
}

function linhaSessaoFech(s) {
  const num = (rotulo, valor, classe = "") => `<div class="fech-num"><span>${rotulo}</span><b class="num ${classe}">${valor}</b></div>`;
  const depois = s.levouCofre ? `Depois de contar, levou ${moedaFech(s.levouCofre)} ao cofre e ficou ${moedaFech(s.contado - s.levouCofre)} na gaveta.`
    : s.passouGaveta ? `Depois de contar, passou ${moedaFech(s.passouGaveta)} para a gaveta e ficou ${moedaFech(s.ficou ?? 0)} na bolsa.` : "";
  return `
    <div class="fech-sessao ${s.papel === "gaveta" ? "fech-sessao--gaveta" : ""}">
      <div class="fech-sessao__topo">
        <span class="fin-conta__icone">${icone(s.papel === "gaveta" ? "dinheiro" : s.pessoaTipo === "garcom" ? "mesa" : "entrega")}</span>
        <div class="pilha" style="gap:0;min-width:0;flex:1">
          <span class="forte">${escFech(nomeSessao(s))}</span>
          <span class="pequeno fraco">Fechado por ${escFech(s.fechadaPor || "-")} · ${quandoFech(s.fechadaEm)}</span>
        </div>
        <span class="linha" style="gap:6px;flex-wrap:wrap;justify-content:flex-end">${tagDifFech(s.diferenca, s.ajustado)}${tagRevisado(s)}${tagTravado(s)}</span>
        ${botaoAjusteFech(s)}
        ${ehAdmin ? `<button class="btn btn--contorno btn--sm" data-revisar-sessao="${s.id}" title="Contou errado ou achou o dinheiro: corrige o valor contado">${icone("editar", "ic--sm")} Revisar contagem</button>` : ""}
      </div>
      <div class="fech-nums">
        ${num(s.papel === "gaveta" ? "Abriu com" : "Levou de troco", moedaFech(s.abriuCom))}
        ${num("+ Entrou", moedaFech(s.entrou))}
        ${num("− Saiu", moedaFech(s.saiu), s.saiu ? "valor-saida" : "")}
        ${num("Deveria ter", moedaFech(s.esperado))}
        ${num("Contado", moedaFech(s.contado), "forte")}
      </div>
      ${s.motivo ? `<span class="pequeno suave">${icone("info", "ic--sm")} Motivo no fechamento: “${escFech(s.motivo)}”</span>` : ""}
      ${depois ? `<span class="pequeno fraco">${depois}</span>` : ""}
      ${resumoAjusteFech(s)}
      ${versoesFech(s)}
    </div>`;
}

function cartaoSessoesDia(g) {
  if (!g) return "";
  return `
    <div class="card painel-card">
      <div class="painel-card__topo">
        <div class="pilha" style="gap:2px">
          <h3>Gaveta e bolsas</h3>
          <span class="pequeno suave">O que o sistema esperava e o que foi contado em cada caixa.${podeAjustarFech() ? " Faltou ou sobrou? Toque em Fazer ajuste: a diferença continua registrada e o caixa volta a bater." : ""}${ehAdmin ? " Contou errado ou achou o dinheiro depois? Toque em Revisar contagem." : ""}</span>
        </div>
      </div>
      <div class="fech-sessoes">${[g, ...(g.bolsas || [])].map(linhaSessaoFech).join("")}</div>
    </div>`;
}

/* ==========================================================================
   3. Janela "Revisar fechamento" (só administrador)
   ========================================================================== */
async function janelaRevisar(id) {
  let s;
  try { s = await Fomito.api("GET", `/financeiro/sessoes/${id}`); } catch (err) { return toast(err.message, "info"); }
  const linha = (rotulo, valor) => `<div class="entre"><span class="suave">${rotulo}</span><span>${valor}</span></div>`;
  const novaDif = (c) => { const v = lerCentavos($("#revContado", c).value); return Number.isFinite(v) ? v - s.esperado : null; };
  const atualizar = (c) => {
    const d = novaDif(c);
    $("[data-rev-nova]", c).innerHTML = d == null ? `<span class="fraco">Digite o novo valor contado</span>` : tagDifFech(d, s.ajustado || 0, "Fica: ");
  };
  const camada = janelaFin(`Revisar fechamento · ${escFech(nomeSessao(s))}`, `
    <p class="suave pequeno">Achou o dinheiro ou descobriu um erro de contagem depois de fechar? Informe quanto tinha de verdade. O ajuste antigo é cancelado (fica riscado nas Movimentações) e entra o certo, com a data do caixa. O saldo de hoje se corrige sozinho.</p>
    ${s.mesTravado ? `<div class="fin-aviso">${icone("cadeado", "ic--sm")}<span><b>Mês travado.</b> O fechamento antigo não muda nas contas do mês: a correção entra como um ajuste novo com a data de hoje, ligado a este fechamento.</span></div>` : ""}
    <div class="fin-detalhe">
      ${linha("Dia do caixa", s.dia ? s.dia.split("-").reverse().join("/") : "-")}
      ${linha("Fechado por", `${escFech(s.fechadaPor || "-")} · ${quandoFech(s.fechadaEm)}`)}
      ${linha("Deveria ter", `<b class="num">${moedaFech(s.esperado)}</b>`)}
      ${linha(s.revisoes.length ? "Contado (última versão)" : "Contado no fechamento", `<b class="num">${moedaFech(s.contado)}</b>`)}
      ${linha("Resultado agora", tagDifFech(s.diferenca))}
    </div>
    <div class="campo"><label for="revContado">Quanto tinha de verdade <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="revContado" class="input" inputmode="decimal" placeholder="0,00"></div></div>
    <div class="entre"><span class="pequeno suave">Novo resultado</span><span data-rev-nova></span></div>
    <div class="filtros-forma">${["Achei o dinheiro", "Erro de contagem", "Troco guardado em outro lugar", "Pagamento lançado errado"].map((t) => `<button class="chip-forma" data-motivo-fin="${t}">${t}</button>`).join("")}</div>
    <div class="campo"><label for="finMotivo">Motivo <span class="obrigatorio">*</span></label><input id="finMotivo" class="input" maxlength="200" placeholder="Ex.: os R$ 20 estavam embaixo da gaveta"></div>
    ${versoesFech(s)}
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} Salvar revisão</button>`,
  async (c, erro) => {
    const contado = lerCentavos($("#revContado", c).value);
    if (!(contado >= 0)) return erro("Informe quanto tinha de verdade.");
    if (contado === s.contado) return erro(`O contado já é ${moedaFech(contado)}: nada mudou.`);
    const motivo = $("#finMotivo", c).value.trim();
    if (!motivo) return erro("Escreva o motivo da revisão.");
    const r = await Fomito.api("POST", `/financeiro/sessoes/${s.id}/revisar`, { contado, motivo });
    toast(`Fechamento revisado (versão ${r.versao}): ${textoDif(r.depois.diferenca)}`, "check");
    atualizarFechamentos();
  }, { largura: 540, aoMudar: (c) => atualizar(c) });
  atualizar(camada);
  $("#revContado", camada).addEventListener("input", () => atualizar(camada));
  $("#revContado", camada).focus();
}

/* ==========================================================================
   4. Trava do mês (só administrador)
   ========================================================================== */
function cartaoTravas() {
  if (!ehAdmin || !fech.travas) return "";
  const meses = fech.travas.meses.slice(0, 6);
  const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  return `
    <div class="card painel-card">
      <div class="painel-card__topo">
        <div class="pilha" style="gap:2px">
          <h3>${icone("cadeado", "ic--sm")} Trava do mês</h3>
          <span class="pequeno suave">Mês conferido (ex.: entregue ao contador)? Trave: nada com data dentro dele é lançado, cancelado, editado ou revisado. Só o administrador destrava, com motivo.</span>
        </div>
      </div>
      <div class="fech-meses">
        ${meses.map((m) => `
          <div class="fech-mes ${m.travado ? "fech-mes--travado" : ""}">
            <div class="pilha" style="gap:2px;min-width:0">
              <span class="forte">${maiuscula(m.nome)}</span>
              <span class="pequeno fraco">${m.travado ? `Travado por ${escFech(m.por)} em ${quandoFech(m.em)}` : m.em ? `Destravado por ${escFech(m.por)}: “${escFech(m.motivo)}”` : "Aberto para correções"}</span>
            </div>
            ${m.travado
              ? `<button class="btn btn--contorno btn--sm" data-destravar-mes="${m.mes}">Destravar</button>`
              : `<button class="btn btn--primario btn--sm" data-travar-mes="${m.mes}">${icone("cadeado", "ic--sm")} Travar</button>`}
          </div>`).join("")}
      </div>
      <span class="pequeno fraco">O mês atual (${escFech(fech.travas.atual.split("-").reverse().join("/"))}) só pode ser travado depois que acabar.</span>
    </div>`;
}

function janelaTravarMes(mes, travar) {
  const m = fech.travas.meses.find((x) => x.mes === mes);
  janelaFin(travar ? `Travar ${m.nome}` : `Destravar ${m.nome}`, `
    <p class="suave pequeno">${travar
      ? "Depois de travado, nada com data dentro deste mês pode ser lançado, cancelado, editado ou revisado. Uma revisão de fechamento deste mês entra como ajuste com a data do dia em que for feita."
      : "O mês volta a aceitar lançamentos, cancelamentos e revisões com data dentro dele. Fica registrado quem destravou e por quê."}</p>
    <div class="campo"><label for="finMotivo">Motivo ${travar ? "(opcional)" : '<span class="obrigatorio">*</span>'}</label><input id="finMotivo" class="input" maxlength="200" placeholder="${travar ? "Ex.: conferido e enviado ao contador" : "Ex.: o contador pediu uma correção"}"></div>
    <button class="btn ${travar ? "btn--primario" : "btn--perigo"} btn--bloco" data-ok>${icone(travar ? "cadeado" : "check", "ic--sm")} ${travar ? "Travar o mês" : "Destravar o mês"}</button>`,
  async (c, erro) => {
    const motivo = $("#finMotivo", c).value.trim();
    if (!travar && !motivo) return erro("Escreva por que está destravando o mês.");
    if (travar) await Fomito.api("POST", "/financeiro/travas", { mes, motivo });
    else await Fomito.api("POST", `/financeiro/travas/${mes}/destravar`, { motivo });
    toast(`${m.nome.charAt(0).toUpperCase() + m.nome.slice(1)} ${travar ? "travado" : "destravado"}`, "check");
    atualizarFechamentos();
  });
}

/* ==========================================================================
   5. Cliques
   ========================================================================== */
document.addEventListener("click", (e) => {
  if (!e.target.closest?.('[data-secao="fechamentos"].secao')) return;
  const revisar = e.target.closest("[data-revisar-sessao]");
  if (revisar) return janelaRevisar(Number(revisar.dataset.revisarSessao));
  const quem = e.target.closest("[data-ajuste-atendente]");
  if (quem) return mudarQuemAjusta(quem);
  const travar = e.target.closest("[data-travar-mes]");
  if (travar) return janelaTravarMes(travar.dataset.travarMes, true);
  const destravar = e.target.closest("[data-destravar-mes]");
  if (destravar) return janelaTravarMes(destravar.dataset.destravarMes, false);
});

/* Tocar em Fechamentos no menu lê de novo do servidor */
document.addEventListener("click", (e) => { if (e.target.closest('[data-secao="fechamentos"]:not(.secao)')) fech.sessoes = null; }, true);

/* ==========================================================================
   6. Página Fechamentos: filtros, números do topo e a lista
   --------------------------------------------------------------------------
   O período vem do servidor (GET /caixa/fechamentos e /financeiro/sessoes com
   o mesmo período). Os outros filtros rodam aqui mesmo, na hora, sobre o que
   veio: resultado, onde conferiu, quem fechou, bolsa de quem, dia da semana,
   diferença a partir de, marcas (correção, revisão, observação...) e busca.
   O filtro fica lembrado por pessoa, no navegador (como em Movimentações).
   ========================================================================== */
const FECH_PADRAO = { periodo: "30dias", de: "", ate: "", resultado: "", onde: "", quem: "", pessoa: "", semana: "", minimo: "", busca: "", ordem: "recentes", marcas: [] };
const FECH_PERIODOS = [["7dias", "7 dias"], ["30dias", "30 dias"], ["mes", "Mês atual"], ["mes_anterior", "Mês anterior"], ["personalizado", "Escolher datas"]];
/* "Bateu" junta os dois: o que bateu de verdade e o que bateu com ajuste. "Diferença em aberto" = ainda sem ajuste.
   Faltou e Sobrou olham o que foi registrado no fechamento (mesmo que depois tenha sido ajustado). */
const FECH_RESULTADOS = [["", "Todos"], ["bateu", "Bateu"], ["verdade", "Bateu de verdade"], ["ajustado", "Bateu com ajuste"], ["diferenca", "Diferença em aberto"], ["faltou", "Faltou"], ["sobrou", "Sobrou"]];
const FECH_ONDE = [["gaveta", "Só a gaveta"], ["maquininha", "Só a maquininha"], ["bolsas", "Só as bolsas"]];
const FECH_ORDENS = [["recentes", "Mais recentes"], ["antigos", "Mais antigos"], ["falta", "Maior falta"], ["sobra", "Maior sobra"], ["vendas", "Maior venda"]];
const FECH_SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const FECH_MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
/* Marcas: cada uma marcada mostra só os fechamentos que têm aquilo */
const FECH_MARCAS = [
  ["correcoes", "Com correção de pagamento", "Alguém corrigiu a forma ou o valor de um pagamento do dia"],
  ["ajuste", "Com ajuste", "Teve ajuste da diferença (entrada ou saída) depois do fechamento"],
  ["revisado", "Revisado depois", "A diferença foi revisada pelo administrador depois do fechamento"],
  ["obs", "Com observação", "Quem fechou escreveu uma observação ou motivo"],
  ["descontos", "Com desconto ou valor a mais", "Teve venda com “Cobrar outro valor”"],
  ["semMaquininha", "Maquininha não conferida", "O extrato da maquininha não foi conferido no fechamento"],
  ["juntos", "Dias juntos", "Caixa de um dia juntado com o seguinte e fechado de uma vez"],
  ["travado", "Mês travado", "O mês do fechamento já está travado"],
];

const chaveFiltroFech = () => `fomito.filtroFech.${usuarioLogado.usuario || usuarioLogado.nome || ""}`;
function filtroFech() {
  if (fech.filtro) return fech.filtro;
  fech.filtro = { ...FECH_PADRAO, marcas: [] };
  try { Object.assign(fech.filtro, JSON.parse(localStorage.getItem(chaveFiltroFech()) || "{}")); } catch { /* sem armazenamento */ }
  if (!Array.isArray(fech.filtro.marcas)) fech.filtro.marcas = [];
  return fech.filtro;
}
const lembrarFiltroFech = () => { try { localStorage.setItem(chaveFiltroFech(), JSON.stringify(fech.filtro)); } catch { /* sem armazenamento */ } };
const faltaDataFech = () => { const f = filtroFech(); return f.periodo === "personalizado" && (!f.de || !f.ate); };
function consultaFech() {
  const f = filtroFech();
  const q = new URLSearchParams({ periodo: f.periodo });
  if (f.periodo === "personalizado") { q.set("de", f.de); q.set("ate", f.ate); }
  return q.toString();
}
/* Quantos filtros (fora o período) estão ligados: aparece no "Limpar filtros" */
const filtrosLigadosFech = () => { const f = filtroFech(); return ["resultado", "onde", "quem", "pessoa", "semana", "minimo", "busca"].filter((k) => String(f[k] || "").trim()).length + f.marcas.length; };

/* ---------- O que cada fechamento tem (tudo em centavos) ---------- */
const centFech = (reais) => Math.round((Number(reais) || 0) * 100);
const diaIsoFech = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

function analisarFech(f) {
  const sg = sessaoDoTurno(f.id);
  const gaveta = sg && sg.esperado != null
    ? { id: sg.id, esperado: sg.esperado, contado: sg.contado, dif: sg.diferenca || 0, aj: sg.ajustado || 0, revisado: !!sg.revisoes?.length }
    : { esperado: centFech(f.esperado), contado: centFech(f.contado), dif: centFech(f.contado) - centFech(f.esperado), aj: 0, revisado: false };
  let maquininha = null; // null = não conferida no fechamento
  if (f.cartao) {
    const e = centFech(f.cartao.esperado.credito) + centFech(f.cartao.esperado.debito);
    const c = centFech(f.cartao.contado.credito) + centFech(f.cartao.contado.debito);
    maquininha = { esperado: e, contado: c, dif: c - e, aj: 0, vazio: !e && !c };
  }
  const bolsas = (sg?.bolsas || []).map((b) => ({ id: b.id, nome: b.pessoa || b.caixaNome, tipo: b.pessoaTipo, esperado: b.esperado, contado: b.contado, dif: b.diferenca || 0, aj: b.ajustado || 0, motivo: b.motivo, revisado: !!b.revisoes?.length }));
  /* Cada conferência: dif = o que o fechamento registrou; aj = os ajustes depois (entrada +, saída −) */
  const difs = { gaveta: [gaveta], maquininha: maquininha ? [maquininha] : [], bolsas };
  const dia = f.dia || diaIsoFech(f.abertoEm);
  const obs = [f.obs, sg?.motivo && sg.motivo !== f.obs ? sg.motivo : "", ...bolsas.map((b) => (b.motivo ? `${b.nome}: ${b.motivo}` : ""))].filter(Boolean);
  return {
    f, sg, gaveta, maquininha, bolsas, difs, dia, semana: new Date(`${dia}T12:00:00`).getDay(),
    fechou: f.fechadoPor || f.por || "-", vendas: centFech(f.vendas), rapidas: centFech(f.rapidas?.total), pix: centFech(f.pix ?? f.porForma?.pix),
    correcoes: f.correcoes || 0, revisado: gaveta.revisado || bolsas.some((b) => b.revisado), obs,
    descontos: (f.ajustes?.qtdDescontos || 0) + (f.ajustes?.qtdAcrescimos || 0), juntos: f.dias?.length > 1, travado: !!sg?.mesTravado,
  };
}
/* As conferências que contam com o filtro "Onde" escolhido ({ dif, aj }) */
const confsFech = (a, onde) => (onde ? a.difs[onde] : [...a.difs.gaveta, ...a.difs.maquininha, ...a.difs.bolsas]);
/* As diferenças registradas no fechamento (a falta continua registrada mesmo depois do ajuste) */
const difsFech = (a, onde) => confsFech(a, onde).map((c) => c.dif);
/* O que ainda não bateu depois dos ajustes */
const restosFech = (a, onde) => confsFech(a, onde).map((c) => c.dif + (c.aj || 0));
const faltaFech = (a, onde) => difsFech(a, onde).reduce((s, d) => s + (d < 0 ? -d : 0), 0);
const sobraFech = (a, onde) => difsFech(a, onde).reduce((s, d) => s + (d > 0 ? d : 0), 0);
/* Ajustes: entrada (repôs falta) e saída (tirou sobra), em centavos positivos */
const ajEntradaFech = (a, onde) => confsFech(a, onde).reduce((s, c) => s + (c.aj > 0 ? c.aj : 0), 0);
const ajSaidaFech = (a, onde) => confsFech(a, onde).reduce((s, c) => s + (c.aj < 0 ? -c.aj : 0), 0);
/** "verdade" (tudo bateu no fechamento), "ajuste" (teve diferença e os ajustes zeraram), "aberto" (ainda com diferença) ou null (nada conferido) */
function estadoFech(a, onde) {
  const confs = confsFech(a, onde);
  if (!confs.length) return null;
  if (confs.every((c) => !c.dif)) return "verdade";
  return confs.every((c) => !(c.dif + (c.aj || 0))) ? "ajuste" : "aberto";
}

function passaFech(a, f) {
  const lista = difsFech(a, f.onde);
  const min = lerCentavos(f.minimo);
  const lim = Number.isFinite(min) && min > 0 ? min : 1;
  const falta = lista.some((d) => d <= -lim), sobra = lista.some((d) => d >= lim);
  const estado = estadoFech(a, f.onde);
  if (f.resultado === "bateu" && estado !== "verdade" && estado !== "ajuste") return false;
  if (f.resultado === "verdade" && estado !== "verdade") return false;
  if (f.resultado === "ajustado" && estado !== "ajuste") return false;
  if (f.resultado === "diferenca" && !restosFech(a, f.onde).some((d) => Math.abs(d) >= lim)) return false;
  if (f.resultado === "faltou" && !falta) return false;
  if (f.resultado === "sobrou" && !sobra) return false;
  if (!f.resultado && lim > 1 && !falta && !sobra) return false; // só "diferença a partir de" preenchido
  if (f.resultado === "" && f.onde === "maquininha" && !a.maquininha) return false;
  if (f.quem && a.fechou !== f.quem) return false;
  if (f.pessoa && !a.bolsas.some((b) => b.nome === f.pessoa)) return false;
  if (f.semana !== "" && a.semana !== Number(f.semana)) return false;
  const tem = { correcoes: a.correcoes > 0, ajuste: confsFech(a, "").some((c) => c.aj), revisado: a.revisado, obs: a.obs.length > 0, descontos: a.descontos > 0, semMaquininha: !a.maquininha, juntos: a.juntos, travado: a.travado };
  if (f.marcas.some((m) => !tem[m])) return false;
  const busca = Fomito.paraBusca(f.busca).trim();
  if (busca) {
    const texto = Fomito.paraBusca([dataCaixa(a.f.abertoEm), a.dia.split("-").reverse().join("/"), a.fechou, a.f.por, ...a.obs, ...a.bolsas.map((b) => b.nome)].join(" "));
    if (!busca.split(/\s+/).every((p) => texto.includes(p))) return false;
  }
  return true;
}

function ordenarFech(lista, f) {
  const por = {
    recentes: (x, y) => y.f.fechadoEm - x.f.fechadoEm,
    antigos: (x, y) => x.f.fechadoEm - y.f.fechadoEm,
    falta: (x, y) => faltaFech(y, f.onde) - faltaFech(x, f.onde) || y.f.fechadoEm - x.f.fechadoEm,
    sobra: (x, y) => sobraFech(y, f.onde) - sobraFech(x, f.onde) || y.f.fechadoEm - x.f.fechadoEm,
    vendas: (x, y) => (y.vendas + y.rapidas) - (x.vendas + x.rapidas),
  };
  return lista.sort(por[f.ordem] || por.recentes);
}

function resultadoFech() {
  const f = filtroFech();
  const todos = (fech.lista || []).map(analisarFech);
  const lista = ordenarFech(todos.filter((a) => passaFech(a, f)), f);
  return { todos, lista };
}

/* ---------- Filtros ---------- */
function selectFech(id, rotulo, valor, opcoes, vazio) {
  return `<label class="fin-filtro"><span>${rotulo}</span><select class="input" data-fech-filtro="${id}">
    ${vazio != null ? `<option value="">${vazio}</option>` : ""}${opcoes.map(([v, t]) => `<option value="${escFech(v)}" ${String(valor) === String(v) ? "selected" : ""}>${escFech(t)}</option>`).join("")}</select></label>`;
}

function filtrosFech(todos) {
  const f = filtroFech();
  const pessoas = [...new Set(todos.map((a) => a.fechou))].sort((x, y) => x.localeCompare(y, "pt-BR"));
  const bolsas = [...new Map(todos.flatMap((a) => a.bolsas).map((b) => [b.nome, b])).values()].sort((x, y) => x.nome.localeCompare(y.nome, "pt-BR"));
  if (f.quem && !pessoas.includes(f.quem)) pessoas.push(f.quem);
  if (f.pessoa && !bolsas.some((b) => b.nome === f.pessoa)) bolsas.push({ nome: f.pessoa });
  const ligados = filtrosLigadosFech();
  return `
    <div class="card painel-card fin-filtros fech-filtros">
      <div class="fin-filtros__linha">
        <div class="fin-filtro"><span>Período</span>
          <div class="filtros-forma">${FECH_PERIODOS.map(([id, nome]) => `<button class="chip-forma ${f.periodo === id ? "ativo" : ""}" data-fech-periodo="${id}">${nome}</button>`).join("")}</div>
        </div>
        ${f.periodo === "personalizado" ? `
          <label class="fin-filtro fin-filtro--data"><span>De</span><input type="date" class="input" data-fech-data="de" value="${escFech(f.de)}" max="${diaHoje()}"></label>
          <label class="fin-filtro fin-filtro--data"><span>Até</span><input type="date" class="input" data-fech-data="ate" value="${escFech(f.ate)}" max="${diaHoje()}"></label>` : ""}
        <div class="fin-filtro"><span>Resultado</span>
          <div class="filtros-forma">${FECH_RESULTADOS.map(([id, nome]) => `<button class="chip-forma ${f.resultado === id ? "ativo" : ""}" data-fech-resultado="${id}">${id ? `<i class="fech-ponto fech-ponto--${id}"></i>` : ""}${nome}</button>`).join("")}</div>
        </div>
      </div>
      <div class="fin-filtros__linha">
        ${selectFech("onde", "Onde conferiu", f.onde, FECH_ONDE, "Gaveta, maquininha e bolsas")}
        ${selectFech("quem", "Quem fechou", f.quem, pessoas.map((p) => [p, p]), "Todos")}
        ${selectFech("pessoa", "Bolsa de", f.pessoa, bolsas.map((b) => [b.nome, b.tipo ? `${b.nome} · ${b.tipo === "garcom" ? "garçom" : "motoboy"}` : b.nome]), "Todos")}
        ${selectFech("semana", "Dia da semana", f.semana, FECH_SEMANA.map((d, i) => [i, d]), "Todos")}
        <label class="fin-filtro fech-filtro--valor"><span>Diferença a partir de</span><div class="campo-moeda"><span>R$</span><input class="input" inputmode="decimal" placeholder="0,00" data-fech-texto="minimo" value="${escFech(f.minimo)}"></div></label>
        ${selectFech("ordem", "Ordenar por", f.ordem, FECH_ORDENS)}
        <label class="fin-filtro fech-filtro--busca"><span>Buscar</span><div class="fech-busca">${icone("busca", "ic--sm")}<input class="input" type="search" placeholder="Nome, dia ou observação" data-fech-texto="busca" value="${escFech(f.busca)}"></div></label>
      </div>
      <div class="fin-filtros__linha fin-filtros__checks">
        ${FECH_MARCAS.map(([id, nome, dica]) => `<label class="check-linha" title="${escFech(dica)}"><input type="checkbox" data-fech-marca="${id}" ${f.marcas.includes(id) ? "checked" : ""}> ${nome}</label>`).join("")}
        <button class="link pequeno" data-fech-limpar ${ligados ? "" : "hidden"}>Limpar filtros (${ligados})</button>
      </div>
    </div>`;
}

/* ---------- Números do topo (do que está filtrado) ---------- */
function kpisFech(lista) {
  const f = filtroFech();
  const n = lista.length;
  const faltas = lista.reduce((s, a) => s + faltaFech(a, f.onde), 0);
  const sobras = lista.reduce((s, a) => s + sobraFech(a, f.onde), 0);
  const qtdFaltou = lista.filter((a) => faltaFech(a, f.onde)).length;
  const qtdSobrou = lista.filter((a) => sobraFech(a, f.onde)).length;
  const deVerdade = lista.filter((a) => estadoFech(a, f.onde) === "verdade").length;
  const comAjuste = lista.filter((a) => estadoFech(a, f.onde) === "ajuste").length;
  const bateram = deVerdade + comAjuste;
  const emAberto = lista.filter((a) => estadoFech(a, f.onde) === "aberto").length;
  const ajEntrada = lista.reduce((s, a) => s + ajEntradaFech(a, f.onde), 0);
  const ajSaida = lista.reduce((s, a) => s + ajSaidaFech(a, f.onde), 0);
  const vendido = lista.reduce((s, a) => s + a.vendas + a.rapidas, 0);
  const semAjustes = sobras - faltas;
  const resultado = semAjustes + ajEntrada - ajSaida;
  const vezes = (q) => `${q} ${q === 1 ? "fechamento" : "fechamentos"}`;
  return `
    <div class="kpis fech-kpis">
      <div class="card kpi"><span class="kpi__rotulo">Fechamentos</span><span class="kpi__valor num">${n}</span><span class="pequeno fraco">${bateram} ${bateram === 1 ? "bateu" : "bateram"}${comAjuste ? ` (${comAjuste} com ajuste)` : ""} · ${emAberto} em aberto</span></div>
      <div class="card kpi"><span class="kpi__rotulo">Vendido</span><span class="kpi__valor num">${moedaFech(vendido)}</span><span class="pequeno fraco">${n ? `média de ${moedaFech(Math.round(vendido / n))} por caixa` : "nenhum caixa"}</span></div>
      <button class="card kpi rel-kpi--saida fech-kpi ${f.resultado === "faltou" ? "fech-kpi--ativo" : ""}" data-fech-resultado="${f.resultado === "faltou" ? "" : "faltou"}" title="Ver só o que faltou"><span class="kpi__rotulo">Faltas ${icone("seta", "ic--sm")}</span><span class="kpi__valor num">${moedaFech(faltas)}</span><span class="pequeno fraco">${qtdFaltou ? `em ${vezes(qtdFaltou)}` : "nenhuma falta"}${ajEntrada ? ` · ${moedaFech(ajEntrada)} ajustado` : ""}</span></button>
      <button class="card kpi rel-kpi--entrada fech-kpi ${f.resultado === "sobrou" ? "fech-kpi--ativo" : ""}" data-fech-resultado="${f.resultado === "sobrou" ? "" : "sobrou"}" title="Ver só o que sobrou"><span class="kpi__rotulo">Sobras ${icone("seta", "ic--sm")}</span><span class="kpi__valor num">${moedaFech(sobras)}</span><span class="pequeno fraco">${qtdSobrou ? `em ${vezes(qtdSobrou)}` : "nenhuma sobra"}${ajSaida ? ` · ${moedaFech(ajSaida)} ajustado` : ""}</span></button>
      <div class="card kpi rel-kpi--total"><span class="kpi__rotulo">Resultado</span><span class="kpi__valor num ${resultado < 0 ? "valor-saida" : ""}">${resultado < 0 ? "− " : resultado > 0 ? "+ " : ""}${moedaFech(Math.abs(resultado))}</span><span class="pequeno fraco">${ajEntrada || ajSaida ? `com os ajustes · sem eles: ${semAjustes < 0 ? "− " : semAjustes > 0 ? "+ " : ""}${moedaFech(Math.abs(semAjustes))}` : "sobras − faltas"}</span></div>
    </div>`;
}

/* ---------- A lista ---------- */
/* Gaveta ou maquininha: o selo do resultado e, embaixo, contado × deveria ter */
function celulaConfFech(c, revisado = false) {
  return `<div class="fech-conf">
    <span class="linha" style="gap:4px;flex-wrap:wrap">${tagDifFech(c.dif, c.aj)}${revisado ? `<span class="tag tag--roxo" title="Diferença revisada depois do fechamento">${icone("editar", "ic--sm")} Revisado</span>` : ""}</span>
    <span class="pequeno fraco num" title="Contado ${moedaFech(c.contado)} · deveria ter ${moedaFech(c.esperado)}">${moedaFech(c.contado)} <span class="fech-de">de</span> ${moedaFech(c.esperado)}</span>
    ${c.id && c.dif + (c.aj || 0) && podeAjustarFech() ? `<button class="link pequeno fech-ajustar" data-ajustar-sessao="${c.id}">${icone("ajustes", "ic--sm")} Fazer ajuste</button>` : ""}
  </div>`;
}
function celulaBolsasFech(bolsas) {
  if (!bolsas.length) return `<span class="fraco">–</span>`;
  return `<div class="fech-bolsas">${bolsas.map((b) => `
    <span class="fech-bolsa" title="${escFech(`${b.nome}: contado ${moedaFech(b.contado)} · deveria ter ${moedaFech(b.esperado)}`)}">
      <span class="fech-bolsa__nome">${icone(b.tipo === "garcom" ? "mesa" : "entrega", "ic--sm")}${escFech(b.nome)}</span>${!b.dif ? `<span class="fech-ok">${icone("check", "ic--sm")}</span>` : tagDifFech(b.dif, b.aj)}${b.id && b.dif + (b.aj || 0) && podeAjustarFech() ? `<button class="link pequeno fech-ajustar" data-ajustar-sessao="${b.id}" title="Fazer ajuste na bolsa de ${escFech(b.nome)}">${icone("ajustes", "ic--sm")} Ajustar</button>` : ""}
    </span>`).join("")}</div>`;
}

function linhaFech(a) {
  const { f } = a;
  const onde = filtroFech().onde;
  /* A cor da linha é do que ainda está em aberto: depois do ajuste ela fica normal */
  const restos = restosFech(a, onde);
  const falta = restos.some((d) => d < 0), sobra = restos.some((d) => d > 0);
  const mesmoDia = new Date(f.fechadoEm).toDateString() === new Date(f.abertoEm).toDateString();
  const marcas = [
    a.correcoes ? `<span class="tag tag--amarelo" title="Pagamentos corrigidos neste caixa">${a.correcoes} ${a.correcoes > 1 ? "correções" : "correção"}</span>` : "",
    a.descontos ? `<span class="tag tag--cinza" title="Vendas com “Cobrar outro valor”">${a.descontos} ${a.descontos > 1 ? "descontos" : "desconto"}</span>` : "",
  ].join("");
  return `
    <tr class="linha-clicavel fechamento-linha ${falta ? "fech-linha--faltou" : sobra ? "fech-linha--sobrou" : ""}" data-ver-dia="${f.id}" title="Ver tudo deste dia">
      <td>
        <div class="fech-dia">
          <span class="forte">${dataCaixa(f.abertoEm).replace(/^./, (l) => l.toUpperCase())}</span>
          <span class="pequeno fraco num">${horaCaixa(f.abertoEm)} – ${mesmoDia ? "" : `${dataCaixa(f.fechadoEm)} `}${horaCaixa(f.fechadoEm)}</span>
          ${a.juntos || a.travado ? `<span class="linha" style="gap:4px;flex-wrap:wrap">${tagDiasJuntos(f)}${a.travado ? tagTravado(a.sg) : ""}</span>` : ""}
        </div>
      </td>
      <td class="dir"><b class="num">${moedaFech(a.vendas)}</b>${a.rapidas ? `<span class="pequeno fraco fech-sub">+ ${moedaFech(a.rapidas)} rápidas</span>` : ""}</td>
      <td>${celulaConfFech(a.gaveta, a.gaveta.revisado)}</td>
      <td>${!a.maquininha ? `<span class="tag tag--cinza" title="O extrato da maquininha não foi conferido">Não conferida</span>` : a.maquininha.vazio ? `<span class="pequeno fraco">Sem cartão</span>` : celulaConfFech(a.maquininha)}</td>
      <td>${celulaBolsasFech(a.bolsas)}</td>
      <td class="dir num suave">${moedaFech(a.pix)}</td>
      <td>
        <div class="fech-quem">
          <span class="linha" style="gap:8px"><span class="avatar-mini">${escFech(iniciaisCaixa(a.fechou))}</span><span>${escFech(a.fechou)}</span></span>
          ${marcas ? `<span class="linha" style="gap:4px;flex-wrap:wrap">${marcas}</span>` : ""}
          ${a.obs.length ? `<span class="pequeno fraco fech-obs" title="${escFech(a.obs.join(" · "))}">${icone("info", "ic--sm")}<span>${escFech(a.obs.join(" · "))}</span></span>` : ""}
        </div>
      </td>
      <td class="dir"><span class="ver-dia">${icone("seta", "ic--sm")}</span></td>
    </tr>`;
}

/* Linha do mês quando a lista está por data: "Novembro de 2026 · 12 fechamentos · faltou R$ 13,00" */
function linhaMesFech(mes, itens) {
  const [ano, m] = mes.split("-");
  const onde = filtroFech().onde;
  const faltas = itens.reduce((s, a) => s + faltaFech(a, onde), 0), sobras = itens.reduce((s, a) => s + sobraFech(a, onde), 0);
  const vendido = itens.reduce((s, a) => s + a.vendas + a.rapidas, 0);
  const ajustes = itens.reduce((s, a) => s + ajEntradaFech(a, onde) - ajSaidaFech(a, onde), 0);
  const emAberto = itens.reduce((s, a) => s + restosFech(a, onde).reduce((t, d) => t + d, 0), 0);
  const temAjuste = itens.some((a) => confsFech(a, onde).some((c) => c.aj));
  return `<tr class="fech-mes-linha"><td colspan="8">
    <span class="forte">${FECH_MESES[Number(m) - 1].replace(/^./, (l) => l.toUpperCase())} de ${ano}</span>
    <span class="fraco"> · ${itens.length} ${itens.length === 1 ? "fechamento" : "fechamentos"} · vendido ${moedaFech(vendido)}${faltas ? ` · <span class="valor-saida">faltou ${moedaFech(faltas)}</span>` : ""}${sobras ? ` · <span class="valor-entrada">sobrou ${moedaFech(sobras)}</span>` : ""}${temAjuste ? ` · ajustes ${ajustes < 0 ? "− " : "+ "}${moedaFech(Math.abs(ajustes))} · ${emAberto ? `<span class="${emAberto < 0 ? "valor-saida" : "valor-entrada"}">em aberto ${moedaFech(Math.abs(emAberto))}</span>` : `<b class="valor-entrada">mês bateu</b>`}` : ""}</span>
  </td></tr>`;
}

function tabelaFech(lista) {
  const f = filtroFech();
  if (!lista.length) {
    return `<div class="fech-vazio">
      <span class="fech-vazio__icone">${icone("busca")}</span>
      <span class="forte">${fech.lista?.length ? "Nenhum fechamento com esses filtros" : "Nenhum caixa fechado nesse período"}</span>
      <span class="pequeno suave">${fech.lista?.length ? "Tire algum filtro ou escolha outro período." : "Escolha outro período lá em cima."}</span>
      ${filtrosLigadosFech() ? `<button class="btn btn--contorno btn--sm" data-fech-limpar>Limpar filtros</button>` : ""}
    </div>`;
  }
  const porData = f.ordem === "recentes" || f.ordem === "antigos";
  let corpo = "";
  if (porData) {
    const grupos = new Map();
    lista.forEach((a) => { const m = a.dia.slice(0, 7); if (!grupos.has(m)) grupos.set(m, []); grupos.get(m).push(a); });
    const variosMeses = grupos.size > 1;
    for (const [mes, itens] of grupos) corpo += (variosMeses ? linhaMesFech(mes, itens) : "") + itens.map(linhaFech).join("");
  } else corpo = lista.map(linhaFech).join("");
  return `
    <div class="tabela-rolagem">
      <table class="tabela tabela--fechamentos fech-tabela">
        <thead><tr><th>Dia</th><th class="dir">Vendas</th><th>Gaveta</th><th>Maquininha</th><th>Bolsas</th><th class="dir">Pix <span class="fraco">registro</span></th><th>Fechado por</th><th></th></tr></thead>
        <tbody>${corpo}</tbody>
      </table>
    </div>`;
}

const periodoTextoFech = () => {
  const p = fech.periodo;
  if (!p) return "";
  const d = (iso) => iso.split("-").reverse().join("/");
  return p.de === p.ate ? d(p.de) : `${d(p.de)} a ${d(p.ate)}`;
};

/* O miolo (números + lista): redesenhado sozinho enquanto a pessoa digita, para o campo não perder o foco */
function resultadoFechHtml() {
  if (faltaDataFech()) return `<div class="card painel-card"><p class="suave rel-vazio">Escolha as datas De e Até.</p></div>`;
  if (fech.lista === null) return `<div class="card painel-card"><p class="suave rel-vazio">Carregando os fechamentos…</p></div>`;
  const { todos, lista } = resultadoFech();
  const filtrado = lista.length !== todos.length;
  return `
    ${kpisFech(lista)}
    <div class="card painel-card">
      <div class="painel-card__topo">
        <div class="pilha" style="gap:2px">
          <h3>${filtrado ? `${lista.length} de ${todos.length} fechamentos` : `${todos.length} ${todos.length === 1 ? "fechamento" : "fechamentos"}`} <span class="suave" style="font-weight:500">· ${periodoTextoFech()}</span></h3>
          <span class="pequeno suave">Toque num dia para ver tudo dele${podeAjustarFech() ? " e fazer o ajuste da diferença" : ""}. Na gaveta e na maquininha: contado <span class="fech-de">de</span> deveria ter.</span>
        </div>
        ${lista.length ? `<button class="btn btn--contorno btn--sm" data-fech-csv title="Planilha para o Excel com a lista filtrada">${icone("nota", "ic--sm")} CSV</button>` : ""}
      </div>
      ${fech.erro ? `<p class="form-erro">${escFech(fech.erro)}</p>` : ""}
      ${tabelaFech(lista)}
    </div>`;
}

/** A página inteira (caixa.js chama em renderFechamentos quando não está num dia) */
function paginaFechamentos() {
  if (fech.sessoes === null && !fech.carregando) carregarFechamentos();
  const todos = fech.lista ? (fech.lista || []).map(analisarFech) : [];
  return `
    ${filtrosFech(todos)}
    <div data-fech-resultado-area>${resultadoFechHtml()}</div>
    ${cartaoTravas()}
    ${cartaoQuemAjusta()}`;
}

const redesenharResultadoFech = () => { const area = $("[data-fech-resultado-area]"); if (area) area.innerHTML = resultadoFechHtml(); };
function mudarFiltroFech(mudanca, { recarregar = false, tudo = true } = {}) {
  Object.assign(filtroFech(), mudanca);
  lembrarFiltroFech();
  if (recarregar) { fech.lista = null; fech.sessoes = null; }
  if (tudo) renderFechamentos(); else redesenharResultadoFech();
}

/* CSV da lista filtrada: ; e vírgula (Excel em português), com BOM para os acentos */
function baixarCsvFech() {
  const { lista } = resultadoFech();
  const num = (c) => ((Number(c) || 0) / 100).toFixed(2).replace(".", ",");
  const cel = (t) => { let s = String(t ?? ""); if (/^[=+\-@]/.test(s)) s = `'${s}`; return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const linhas = [["Dia", "Abriu", "Fechou", "Vendas", "Vendas rápidas", "Gaveta deveria ter", "Gaveta contado", "Gaveta diferença", "Gaveta ajuste", "Resultado", "Maquininha deveria ter", "Maquininha contado", "Maquininha diferença", "Bolsas", "Pix", "Fechado por", "Correções", "Revisado", "Observação"]];
  lista.forEach((a) => linhas.push([
    a.dia.split("-").reverse().join("/"), new Date(a.f.abertoEm).toLocaleString("pt-BR"), new Date(a.f.fechadoEm).toLocaleString("pt-BR"),
    num(a.vendas), num(a.rapidas), num(a.gaveta.esperado), num(a.gaveta.contado), num(a.gaveta.dif), a.gaveta.aj ? num(a.gaveta.aj) : "",
    { verdade: "bateu", ajuste: "bateu com ajuste", aberto: "com diferença" }[estadoFech(a, "")] || "",
    a.maquininha ? num(a.maquininha.esperado) : "", a.maquininha ? num(a.maquininha.contado) : "", a.maquininha ? num(a.maquininha.dif) : "não conferida",
    a.bolsas.map((b) => `${b.nome}: ${textoDif(b.dif)}${b.aj ? ` (ajuste ${num(b.aj)})` : ""}`).join(" | "), num(a.pix), a.fechou, a.correcoes || "", a.revisado ? "sim" : "", a.obs.join(" | "),
  ]));
  const csv = "﻿" + linhas.map((l) => l.map(cel).join(";")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  link.download = `fechamentos-${fech.periodo ? `${fech.periodo.de}-a-${fech.periodo.ate}` : "lista"}.csv`;
  document.body.appendChild(link);
  link.click();
  setTimeout(() => { URL.revokeObjectURL(link.href); link.remove(); }, 500);
}

/* ---------- Cliques e campos dos filtros ---------- */
const naListaFech = (e) => e.target.closest?.('[data-secao="fechamentos"].secao') && !diaCaixa;
document.addEventListener("click", (e) => {
  if (!naListaFech(e)) return;
  const periodo = e.target.closest("[data-fech-periodo]");
  if (periodo) return mudarFiltroFech({ periodo: periodo.dataset.fechPeriodo }, { recarregar: true });
  const resultado = e.target.closest("[data-fech-resultado]");
  if (resultado) return mudarFiltroFech({ resultado: resultado.dataset.fechResultado });
  if (e.target.closest("[data-fech-limpar]")) return mudarFiltroFech({ ...FECH_PADRAO, periodo: filtroFech().periodo, de: filtroFech().de, ate: filtroFech().ate, marcas: [] });
  if (e.target.closest("[data-fech-csv]")) return baixarCsvFech();
});
document.addEventListener("change", (e) => {
  if (!naListaFech(e)) return;
  const sel = e.target.closest("[data-fech-filtro]");
  if (sel) return mudarFiltroFech({ [sel.dataset.fechFiltro]: sel.value });
  const marca = e.target.closest("[data-fech-marca]");
  if (marca) {
    const marcas = filtroFech().marcas.filter((m) => m !== marca.dataset.fechMarca);
    if (marca.checked) marcas.push(marca.dataset.fechMarca);
    return mudarFiltroFech({ marcas });
  }
  const data = e.target.closest("[data-fech-data]");
  if (data) return mudarFiltroFech({ [data.dataset.fechData]: data.value }, { recarregar: true });
});
document.addEventListener("input", (e) => {
  if (!naListaFech(e)) return;
  const campo = e.target.closest("[data-fech-texto]");
  if (!campo) return;
  mudarFiltroFech({ [campo.dataset.fechTexto]: campo.value }, { tudo: false });
  /* O "Limpar filtros" aparece ou some conforme o que foi digitado */
  const limpar = $("[data-fech-limpar]", $(".fech-filtros"));
  const ligados = filtrosLigadosFech();
  if (limpar) { limpar.hidden = !ligados; limpar.textContent = `Limpar filtros (${ligados})`; }
});

/* Fechou um caixa enquanto a página estava aberta: busca a lista de novo (sem redesenhar a cada 3 s, o que tiraria o foco dos filtros) */
let ultimoFechVisto = null;
function conferirNovoFechamento() {
  const id = Fomito.caixa.estado().fechamentos?.[0]?.id ?? null;
  if (ultimoFechVisto !== null && id !== ultimoFechVisto && !fech.carregando) carregarFechamentos();
  ultimoFechVisto = id;
}


/* ==========================================================================
   7. AJUSTE DA DIFERENÇA (pedido do Miguel, 01/12)
   --------------------------------------------------------------------------
   Faltou R$ 5 no fechamento? "Fazer ajuste" → entrada de R$ 5 (o dinheiro
   voltou para o caixa). Sobrou? → saída. Observação opcional.
   O fechamento continua mostrando que faltou (o contado não muda); com o
   ajuste ele passa a aparecer como "Bateu com ajuste" e os filtros separam
   "Bateu de verdade" de "Bateu com ajuste".
   Quem pode: o administrador sempre; o atendente se a loja ligar (cartão
   "Quem faz o ajuste", só para o administrador). O servidor confere tudo
   (src/caixa/ajustes.js).
   ========================================================================== */
const podeAjustarFech = () => ehAdmin || (usuarioLogado.perfil === "atendente" && Fomito.config.ler().caixa?.atendenteAjusta === true);

/** Botão da linha da sessão (página do dia): "Fazer ajuste" enquanto não bateu; "Ajustes" para ver/desfazer depois */
function botaoAjusteFech(s) {
  if (!podeAjustarFech() || s.diferenca == null || !s.diferenca) return "";
  const resto = s.restante ?? s.diferenca + (s.ajustado || 0);
  if (resto) return `<button class="btn btn--primario btn--sm" data-ajustar-sessao="${s.id}" title="${resto < 0 ? "Entrada para cobrir a falta" : "Saída para tirar a sobra"}">${icone("ajustes", "ic--sm")} Fazer ajuste</button>`;
  return `<button class="btn btn--contorno btn--sm" data-ajustar-sessao="${s.id}">${icone("ajustes", "ic--sm")} Ajustes</button>`;
}

/** Linha "Ajuste: entrada de R$ 5,00 · bateu com ajuste" embaixo dos números da sessão */
function resumoAjusteFech(s) {
  if (!s.ajustado) return "";
  const resto = s.restante ?? s.diferenca + s.ajustado;
  return `<span class="pequeno fech-ajuste-linha">${icone("ajustes", "ic--sm")}<span>Ajuste${s.qtdAjustes > 1 ? `s (${s.qtdAjustes})` : ""}: ${s.ajustado > 0 ? "entrada" : "saída"} de <b class="num">${moedaFech(Math.abs(s.ajustado))}</b> · ${resto ? `ainda ${textoDif(resto).replace("faltou", "falta").replace("sobrou", "sobra")}` : "<b>bateu com ajuste</b>"}. O fechamento continua registrando que ${textoDif(s.diferenca)}.</span></span>`;
}

async function janelaAjusteFech(id) {
  let s;
  try { s = await Fomito.api("GET", `/financeiro/sessoes/${id}`); } catch (err) { return toast(err.message, "info"); }
  const ajustes = (s.ajustes || []).filter((a) => a.origem === "ajuste_diferenca");
  const resto = s.diferenca + (s.ajustado || 0);
  const certa = resto < 0 ? "entrada" : "saida";
  const linha = (rotulo, valor) => `<div class="entre"><span class="suave">${rotulo}</span><span>${valor}</span></div>`;
  const dataCx = s.dia ? s.dia.split("-").reverse().join("/") : "-";
  const nome = escFech(nomeSessao(s));
  const listaAjustes = ajustes.length ? `
    <div class="fech-ajustes">
      <span class="pequeno forte">Ajustes deste fechamento</span>
      ${ajustes.map((a) => {
        const desfeito = a.status !== "ativo";
        return `<div class="fech-ajuste ${desfeito ? "fech-ajuste--desfeito" : ""}">
          <span class="fech-ajuste__sinal ${a.direcao === "entrada" ? "valor-entrada" : "valor-saida"}">${icone(a.direcao === "entrada" ? "mais" : "menos", "ic--sm")}</span>
          <div class="pilha" style="gap:0;min-width:0;flex:1">
            <span><b class="num">${a.direcao === "entrada" ? "Entrada" : "Saída"} de ${moedaFech(a.valor)}</b>${desfeito ? ` <span class="tag tag--cinza">Desfeito</span>` : ""}</span>
            <span class="pequeno fraco">${escFech(a.usuario || "-")} · ${quandoFech(a.criadoEm)}${a.detalhes?.obs ? ` · “${escFech(a.detalhes.obs)}”` : ""}${desfeito && a.cancelado ? ` · desfeito por ${escFech(a.cancelado.por)}` : ""}</span>
          </div>
          ${!desfeito && podeAjustarFech() && !s.mesTravado ? `<button class="btn btn--contorno btn--sm" data-desfazer-ajuste="${a.id}">Desfazer</button>` : ""}
        </div>`;
      }).join("")}
    </div>` : "";
  const form = resto && !s.mesTravado ? `
    <div class="fin-filtro"><span>O ajuste é</span>
      <div class="filtros-forma">
        ${[["entrada", "mais", "Entrada", "O dinheiro que faltou voltou para o caixa"], ["saida", "menos", "Saída", "A sobra foi tirada do caixa"]].map(([dir, ic, rot, dica]) => `
          <button class="chip-forma ${dir === certa ? "ativo" : ""}" data-aj-dir="${dir}" ${dir !== certa ? `disabled title="${resto < 0 ? "Faltou dinheiro: o ajuste para bater é uma entrada" : "Sobrou dinheiro: o ajuste para bater é uma saída"}"` : `title="${dica}"`}>${icone(ic, "ic--sm")} ${rot}</button>`).join("")}
      </div>
    </div>
    <div class="campo"><label for="ajValor">Valor do ajuste <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="ajValor" class="input" inputmode="decimal" value="${(Math.abs(resto) / 100).toFixed(2).replace(".", ",")}"></div></div>
    <div class="entre"><span class="pequeno suave">Depois do ajuste</span><span data-aj-novo></span></div>
    <div class="campo"><label for="ajObs">Observação <span class="fraco">(opcional)</span></label><input id="ajObs" class="input" maxlength="200" placeholder="Ex.: ajuste positivo para bater o caixa porque faltou ${moedaFech(Math.abs(resto))}"></div>
    <p class="pequeno fraco">${certa === "entrada"
      ? `A entrada volta a pôr o dinheiro no saldo de ${nome}, com a data do caixa (${dataCx}). Use quando alguém repôs o que faltou.`
      : `A saída tira a sobra do saldo de ${nome}, com a data do caixa (${dataCx}).`} Fica em Movimentações como “Ajuste da diferença”.</p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} Registrar ajuste</button>` : "";
  const camada = janelaFin(`Ajuste do fechamento · ${nome}`, `
    <p class="suave pequeno">O fechamento continua registrando que ${textoDif(s.diferenca)}. O ajuste faz o caixa voltar a bater: nos filtros ele aparece como <b>Bateu com ajuste</b>, separado do que bateu de verdade.</p>
    ${s.mesTravado ? `<div class="fin-aviso">${icone("cadeado", "ic--sm")}<span><b>Mês travado.</b> Nada com data dentro dele pode ser lançado ou desfeito. Destrave em Fechamentos → Trava do mês para ajustar.</span></div>` : ""}
    <div class="fin-detalhe">
      ${linha("Dia do caixa", dataCx)}
      ${linha("Fechado por", `${escFech(s.fechadaPor || "-")} · ${quandoFech(s.fechadaEm)}`)}
      ${linha("Deveria ter", `<b class="num">${moedaFech(s.esperado)}</b>`)}
      ${linha("Contado", `<b class="num">${moedaFech(s.contado)}</b>`)}
      ${linha("No fechamento", tagDifFech(s.diferenca))}
      ${s.motivo ? linha("Motivo no fechamento", `“${escFech(s.motivo)}”`) : ""}
      ${s.ajustado ? linha("Já ajustado", `<b class="num">${s.ajustado > 0 ? "+ " : "− "}${moedaFech(Math.abs(s.ajustado))}</b>`) : ""}
      ${linha("Agora", tagDifFech(s.diferenca, s.ajustado))}
    </div>
    ${form}
    ${listaAjustes}`,
  async (c, erro) => {
    const valor = lerCentavos($("#ajValor", c).value);
    if (!(valor > 0)) return erro("Informe o valor do ajuste.");
    if (valor > Math.abs(resto)) return erro(`O ajuste passa da diferença: para bater, o máximo é ${moedaFech(Math.abs(resto))}.`);
    const r = await Fomito.api("POST", `/financeiro/sessoes/${s.id}/ajustar`, { direcao: certa, valor, obs: $("#ajObs", c).value.trim() });
    toast(r.bateu ? `Ajuste registrado: ${nomeSessao(s)} bateu com ajuste` : `Ajuste registrado: ainda ${textoDif(r.restante).replace("faltou", "falta").replace("sobrou", "sobra")}`, "check");
    atualizarFechamentos();
  }, { largura: 560 });
  const atualizar = () => {
    const alvo = $("[data-aj-novo]", camada);
    if (!alvo) return;
    const v = lerCentavos($("#ajValor", camada).value);
    alvo.innerHTML = !(v > 0) ? `<span class="fraco">Digite o valor</span>` : v > Math.abs(resto) ? `<span class="valor-saida pequeno">Passa da diferença (máximo ${moedaFech(Math.abs(resto))})</span>` : tagDifFech(s.diferenca, (s.ajustado || 0) + (certa === "entrada" ? v : -v));
  };
  atualizar();
  $("#ajValor", camada)?.addEventListener("input", atualizar);
  $("#ajValor", camada)?.select();
  /* Desfazer: toque duas vezes (o primeiro pergunta) */
  camada.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-desfazer-ajuste]");
    if (!b || b.disabled) return;
    if (!b.dataset.confirmar) { b.dataset.confirmar = "1"; b.textContent = "Confirmar desfazer"; b.classList.add("btn--perigo"); return; }
    b.disabled = true;
    try {
      const r = await Fomito.api("POST", `/financeiro/sessoes/${s.id}/ajustes/${b.dataset.desfazerAjuste}/desfazer`, {});
      toast(`Ajuste desfeito: ${r.restante ? `agora ${textoDif(r.restante).replace("faltou", "falta").replace("sobrou", "sobra")}` : "bateu"}`, "check");
      camada.remove();
      await atualizarFechamentos();
      janelaAjusteFech(s.id);
    } catch (err) { b.disabled = false; toast(err.message, "info"); }
  });
}

/** Cartão do administrador: o atendente também pode fazer ajuste? (depende de como a loja trabalha) */
function cartaoQuemAjusta() {
  if (!ehAdmin) return "";
  const ligado = Fomito.config.ler().caixa?.atendenteAjusta === true;
  return `
    <div class="card painel-card">
      <div class="painel-card__topo">
        <div class="pilha" style="gap:2px">
          <h3>${icone("ajustes", "ic--sm")} Quem faz o ajuste da diferença</h3>
          <span class="pequeno suave">O administrador sempre pode. Se na sua loja o atendente também acerta o caixa, ligue aqui. Cada ajuste fica com o nome de quem fez.</span>
        </div>
      </div>
      <label class="check-linha"><input type="checkbox" data-ajuste-atendente ${ligado ? "checked" : ""}> O atendente também pode fazer ajuste</label>
    </div>`;
}

async function mudarQuemAjusta(caixa) {
  const atendente = caixa.checked;
  caixa.disabled = true;
  try {
    const r = await Fomito.api("PUT", "/financeiro/ajustes/quem", { atendente });
    if (Fomito.estado?.config) Fomito.estado.config.caixa = { ...(Fomito.estado.config.caixa || {}), atendenteAjusta: r.atendenteAjusta };
    toast(r.atendenteAjusta ? "O atendente agora também faz ajuste" : "Só o administrador faz ajuste", "check");
  } catch (err) { caixa.checked = !atendente; toast(err.message, "info"); } finally { caixa.disabled = false; }
}

/* "Fazer ajuste" na lista fica dentro da linha que abre o dia: este toque é tratado antes (fase de captura) */
document.addEventListener("click", (e) => {
  const ajuste = e.target.closest?.("[data-ajustar-sessao]");
  if (!ajuste || !e.target.closest('[data-secao="fechamentos"].secao')) return;
  e.stopPropagation();
  e.preventDefault();
  janelaAjusteFech(Number(ajuste.dataset.ajustarSessao));
}, true);
