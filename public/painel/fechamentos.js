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

/** "Bateu" / "Sobrou R$ 5,00" / "Faltou R$ 20,00" a partir da diferença em centavos */
function tagDifFech(dif, prefixo = "") {
  if (!dif) return `<span class="tag tag--verde">${prefixo}Bateu</span>`;
  return dif < 0 ? `<span class="tag tag--vermelho">${prefixo}Faltou ${moedaFech(-dif)}</span>` : `<span class="tag tag--amarelo">${prefixo}Sobrou ${moedaFech(dif)}</span>`;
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
      <span class="linha" style="gap:4px;flex-wrap:wrap">${tagDifFech(s.diferenca)}${tagRevisado(s)}</span>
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
        <span class="linha" style="gap:6px;flex-wrap:wrap;justify-content:flex-end">${tagDifFech(s.diferenca)}${tagRevisado(s)}${tagTravado(s)}</span>
        ${ehAdmin ? `<button class="btn btn--contorno btn--sm" data-revisar-sessao="${s.id}">${icone("editar", "ic--sm")} Revisar</button>` : ""}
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
          <span class="pequeno suave">O que o sistema esperava e o que foi contado em cada caixa.${ehAdmin ? " Achou o dinheiro ou viu um erro de contagem depois? Toque em Revisar: nada é apagado e cada revisão fica guardada." : ""}</span>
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
    $("[data-rev-nova]", c).innerHTML = d == null ? `<span class="fraco">Digite o novo valor contado</span>` : tagDifFech(d, "Fica: ");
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
const FECH_RESULTADOS = [["", "Todos"], ["bateu", "Bateu"], ["diferenca", "Com diferença"], ["faltou", "Faltou"], ["sobrou", "Sobrou"]];
const FECH_ONDE = [["gaveta", "Só a gaveta"], ["maquininha", "Só a maquininha"], ["bolsas", "Só as bolsas"]];
const FECH_ORDENS = [["recentes", "Mais recentes"], ["antigos", "Mais antigos"], ["falta", "Maior falta"], ["sobra", "Maior sobra"], ["vendas", "Maior venda"]];
const FECH_SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const FECH_MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
/* Marcas: cada uma marcada mostra só os fechamentos que têm aquilo */
const FECH_MARCAS = [
  ["correcoes", "Com correção de pagamento", "Alguém corrigiu a forma ou o valor de um pagamento do dia"],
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
    ? { esperado: sg.esperado, contado: sg.contado, dif: sg.diferenca || 0, revisado: !!sg.revisoes?.length }
    : { esperado: centFech(f.esperado), contado: centFech(f.contado), dif: centFech(f.contado) - centFech(f.esperado), revisado: false };
  let maquininha = null; // null = não conferida no fechamento
  if (f.cartao) {
    const e = centFech(f.cartao.esperado.credito) + centFech(f.cartao.esperado.debito);
    const c = centFech(f.cartao.contado.credito) + centFech(f.cartao.contado.debito);
    maquininha = { esperado: e, contado: c, dif: c - e, vazio: !e && !c };
  }
  const bolsas = (sg?.bolsas || []).map((b) => ({ nome: b.pessoa || b.caixaNome, tipo: b.pessoaTipo, esperado: b.esperado, contado: b.contado, dif: b.diferenca || 0, motivo: b.motivo, revisado: !!b.revisoes?.length }));
  const difs = { gaveta: [gaveta.dif], maquininha: maquininha ? [maquininha.dif] : [], bolsas: bolsas.map((b) => b.dif) };
  const dia = f.dia || diaIsoFech(f.abertoEm);
  const obs = [f.obs, sg?.motivo && sg.motivo !== f.obs ? sg.motivo : "", ...bolsas.map((b) => (b.motivo ? `${b.nome}: ${b.motivo}` : ""))].filter(Boolean);
  return {
    f, sg, gaveta, maquininha, bolsas, difs, dia, semana: new Date(`${dia}T12:00:00`).getDay(),
    fechou: f.fechadoPor || f.por || "-", vendas: centFech(f.vendas), rapidas: centFech(f.rapidas?.total), pix: centFech(f.pix ?? f.porForma?.pix),
    correcoes: f.correcoes || 0, revisado: gaveta.revisado || bolsas.some((b) => b.revisado), obs,
    descontos: (f.ajustes?.qtdDescontos || 0) + (f.ajustes?.qtdAcrescimos || 0), juntos: f.dias?.length > 1, travado: !!sg?.mesTravado,
  };
}
/* As diferenças que contam com o filtro "Onde" escolhido */
const difsFech = (a, onde) => (onde ? a.difs[onde] : [...a.difs.gaveta, ...a.difs.maquininha, ...a.difs.bolsas]);
const faltaFech = (a, onde) => difsFech(a, onde).reduce((s, d) => s + (d < 0 ? -d : 0), 0);
const sobraFech = (a, onde) => difsFech(a, onde).reduce((s, d) => s + (d > 0 ? d : 0), 0);

function passaFech(a, f) {
  const lista = difsFech(a, f.onde);
  const min = lerCentavos(f.minimo);
  const lim = Number.isFinite(min) && min > 0 ? min : 1;
  const falta = lista.some((d) => d <= -lim), sobra = lista.some((d) => d >= lim);
  if (f.resultado === "bateu" && (!lista.length || lista.some((d) => d))) return false;
  if (f.resultado === "diferenca" && !falta && !sobra) return false;
  if (f.resultado === "faltou" && !falta) return false;
  if (f.resultado === "sobrou" && !sobra) return false;
  if (!f.resultado && lim > 1 && !falta && !sobra) return false; // só "diferença a partir de" preenchido
  if (f.resultado === "" && f.onde === "maquininha" && !a.maquininha) return false;
  if (f.quem && a.fechou !== f.quem) return false;
  if (f.pessoa && !a.bolsas.some((b) => b.nome === f.pessoa)) return false;
  if (f.semana !== "" && a.semana !== Number(f.semana)) return false;
  const tem = { correcoes: a.correcoes > 0, revisado: a.revisado, obs: a.obs.length > 0, descontos: a.descontos > 0, semMaquininha: !a.maquininha, juntos: a.juntos, travado: a.travado };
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
  const bateram = lista.filter((a) => { const d = difsFech(a, f.onde); return d.length && d.every((x) => !x); }).length;
  const vendido = lista.reduce((s, a) => s + a.vendas + a.rapidas, 0);
  const resultado = sobras - faltas;
  const vezes = (q) => `${q} ${q === 1 ? "fechamento" : "fechamentos"}`;
  return `
    <div class="kpis fech-kpis">
      <div class="card kpi"><span class="kpi__rotulo">Fechamentos</span><span class="kpi__valor num">${n}</span><span class="pequeno fraco">${bateram} ${bateram === 1 ? "bateu" : "bateram"} · ${lista.filter((a) => difsFech(a, f.onde).some(Boolean)).length} com diferença</span></div>
      <div class="card kpi"><span class="kpi__rotulo">Vendido</span><span class="kpi__valor num">${moedaFech(vendido)}</span><span class="pequeno fraco">${n ? `média de ${moedaFech(Math.round(vendido / n))} por caixa` : "nenhum caixa"}</span></div>
      <button class="card kpi rel-kpi--saida fech-kpi ${f.resultado === "faltou" ? "fech-kpi--ativo" : ""}" data-fech-resultado="${f.resultado === "faltou" ? "" : "faltou"}" title="Ver só o que faltou"><span class="kpi__rotulo">Faltas ${icone("seta", "ic--sm")}</span><span class="kpi__valor num">${moedaFech(faltas)}</span><span class="pequeno fraco">${qtdFaltou ? `em ${vezes(qtdFaltou)}` : "nenhuma falta"}</span></button>
      <button class="card kpi rel-kpi--entrada fech-kpi ${f.resultado === "sobrou" ? "fech-kpi--ativo" : ""}" data-fech-resultado="${f.resultado === "sobrou" ? "" : "sobrou"}" title="Ver só o que sobrou"><span class="kpi__rotulo">Sobras ${icone("seta", "ic--sm")}</span><span class="kpi__valor num">${moedaFech(sobras)}</span><span class="pequeno fraco">${qtdSobrou ? `em ${vezes(qtdSobrou)}` : "nenhuma sobra"}</span></button>
      <div class="card kpi rel-kpi--total"><span class="kpi__rotulo">Resultado</span><span class="kpi__valor num ${resultado < 0 ? "valor-saida" : ""}">${resultado < 0 ? "− " : resultado > 0 ? "+ " : ""}${moedaFech(Math.abs(resultado))}</span><span class="pequeno fraco">sobras − faltas</span></div>
    </div>`;
}

/* ---------- A lista ---------- */
/* Gaveta ou maquininha: o selo do resultado e, embaixo, contado × deveria ter */
function celulaConfFech(c, revisado = false) {
  return `<div class="fech-conf">
    <span class="linha" style="gap:4px;flex-wrap:wrap">${tagDifFech(c.dif)}${revisado ? `<span class="tag tag--roxo" title="Diferença revisada depois do fechamento">${icone("editar", "ic--sm")} Revisado</span>` : ""}</span>
    <span class="pequeno fraco num" title="Contado ${moedaFech(c.contado)} · deveria ter ${moedaFech(c.esperado)}">${moedaFech(c.contado)} <span class="fech-de">de</span> ${moedaFech(c.esperado)}</span>
  </div>`;
}
function celulaBolsasFech(bolsas) {
  if (!bolsas.length) return `<span class="fraco">–</span>`;
  return `<div class="fech-bolsas">${bolsas.map((b) => `
    <span class="fech-bolsa" title="${escFech(`${b.nome}: contado ${moedaFech(b.contado)} · deveria ter ${moedaFech(b.esperado)}`)}">
      <span class="fech-bolsa__nome">${icone(b.tipo === "garcom" ? "mesa" : "entrega", "ic--sm")}${escFech(b.nome)}</span>${!b.dif ? `<span class="fech-ok">${icone("check", "ic--sm")}</span>` : tagDifFech(b.dif)}
    </span>`).join("")}</div>`;
}

function linhaFech(a) {
  const { f } = a;
  const onde = filtroFech().onde;
  const falta = faltaFech(a, onde), sobra = sobraFech(a, onde);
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
  return `<tr class="fech-mes-linha"><td colspan="8">
    <span class="forte">${FECH_MESES[Number(m) - 1].replace(/^./, (l) => l.toUpperCase())} de ${ano}</span>
    <span class="fraco"> · ${itens.length} ${itens.length === 1 ? "fechamento" : "fechamentos"} · vendido ${moedaFech(vendido)}${faltas ? ` · <span class="valor-saida">faltou ${moedaFech(faltas)}</span>` : ""}${sobras ? ` · <span class="valor-entrada">sobrou ${moedaFech(sobras)}</span>` : ""}</span>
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
          <span class="pequeno suave">Toque num dia para ver tudo dele${ehAdmin ? " e revisar a diferença" : ""}. Na gaveta e na maquininha: contado <span class="fech-de">de</span> deveria ter.</span>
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
    ${cartaoTravas()}`;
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
  const linhas = [["Dia", "Abriu", "Fechou", "Vendas", "Vendas rápidas", "Gaveta deveria ter", "Gaveta contado", "Gaveta diferença", "Maquininha deveria ter", "Maquininha contado", "Maquininha diferença", "Bolsas", "Pix", "Fechado por", "Correções", "Revisado", "Observação"]];
  lista.forEach((a) => linhas.push([
    a.dia.split("-").reverse().join("/"), new Date(a.f.abertoEm).toLocaleString("pt-BR"), new Date(a.f.fechadoEm).toLocaleString("pt-BR"),
    num(a.vendas), num(a.rapidas), num(a.gaveta.esperado), num(a.gaveta.contado), num(a.gaveta.dif),
    a.maquininha ? num(a.maquininha.esperado) : "", a.maquininha ? num(a.maquininha.contado) : "", a.maquininha ? num(a.maquininha.dif) : "não conferida",
    a.bolsas.map((b) => `${b.nome}: ${textoDif(b.dif)}`).join(" | "), num(a.pix), a.fechou, a.correcoes || "", a.revisado ? "sim" : "", a.obs.join(" | "),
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
