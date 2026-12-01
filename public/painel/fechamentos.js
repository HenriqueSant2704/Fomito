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

const fech = { sessoes: null, travas: null, carregando: false, erro: "" };

/** Sessão da gaveta de cada caixa do dia (turno) */
const sessaoDoTurno = (turno) => (fech.sessoes || []).find((s) => String(s.turno) === String(turno)) || null;

async function carregarFechamentos() {
  if (fech.carregando) return;
  fech.carregando = true;
  try {
    const [l, t] = await Promise.all([Fomito.api("GET", "/financeiro/sessoes"), Fomito.api("GET", "/financeiro/travas")]);
    Object.assign(fech, { sessoes: l.fechamentos, travas: t, erro: "" });
  } catch (err) {
    Object.assign(fech, { sessoes: fech.sessoes || [], erro: err.message });
  }
  fech.carregando = false;
  if (!$('[data-secao="fechamentos"].secao').hidden) renderFechamentos();
}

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
