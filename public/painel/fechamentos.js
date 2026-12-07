/* ==========================================================================
   FOMITO · PAINEL › FECHAMENTOS DO CAIXA NOVO (plano do Lucas, fase 3)
   --------------------------------------------------------------------------
   Carregado antes do painel.js (usa moeda, icone, $, toast, pode (Fomito.pode) e
   janelaFin do financeiro.js). A lista e a página do dia ficam no caixa.js;
   daqui vêm:
     1. Os fechamentos da gaveta e das bolsas lidos do caixa novo
        (GET /financeiro/sessoes): abriu com, entrou, saiu, deveria ter,
        contado, diferença e as revisões
     2. Cartão "Caixas do dia" da página do dia: cada caixa fechado naquele dia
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

/* lista = os fechamentos do período: UM POR CAIXA fechado (GET /financeiro/sessoes) */
/* maisAberto: o "Mais filtros" aberto ou fechado pela pessoa (null: abre sozinho quando há um desses filtros ligado, como em Movimentações) */
const fech = { lista: null, periodo: null, sessoes: null, travas: null, filtro: null, carregando: false, erro: "", maisAberto: null };

let pedidoFech = 0;
async function carregarFechamentos() {
  if (faltaDataFech()) { Object.assign(fech, { lista: [], sessoes: [], periodo: null, erro: "" }); return renderFechamentosSeAberta(); }
  const meu = ++pedidoFech;
  fech.carregando = true;
  try {
    const q = consultaFech();
    const [l, t] = await Promise.all([Fomito.api("GET", `/financeiro/sessoes?${q}`), Fomito.api("GET", "/financeiro/travas")]);
    if (meu === pedidoFech) Object.assign(fech, { lista: l.fechamentos, sessoes: l.fechamentos, periodo: l.periodo || null, travas: t, erro: "" });
  } catch (err) {
    if (meu === pedidoFech) Object.assign(fech, { lista: fech.lista || [], sessoes: fech.sessoes || [], erro: err.message });
  }
  if (meu !== pedidoFech) return;
  fech.carregando = false;
  renderFechamentosSeAberta();
}
const renderFechamentosSeAberta = () => { if (!$('[data-secao="fechamentos"].secao').hidden) renderFechamentos(); };

/** Depois de revisar, ajustar ou travar: recarrega a lista e, se estiver na página de um dia, os caixas dele */
async function atualizarFechamentos() {
  fech.sessoes = null;
  if (diaCaixa?.id) {
    try { diaCaixa.sessoes = (await Fomito.api("GET", `/financeiro/sessoes?turno=${diaCaixa.id}`)).fechamentos; } catch { /* fica o que tinha */ }
  }
  await carregarFechamentos();
}

/* ---------- Ajudantes ---------- */
const moedaFech = (c) => (c == null ? "—" : moeda((Number(c) || 0) / 100)); // sem o valor (ex.: quem não vê saldos): um traço
const escFech = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const quandoFech = (ts) => new Date(ts).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/**
 * "Bateu" / "Sobrou R$ 5,00" / "Faltou R$ 20,00" a partir da diferença em centavos.
 * ajustado (centavos, entrada + / saída −): diferença registrada que o ajuste zerou → "Bateu com ajuste";
 * ajuste em parte → o que ainda falta/sobra e o selo do ajuste.
 */
function tagDifFech(dif, ajustado = 0, prefixo = "") {
  if (!dif) return `<span class="tag tag--verde">${prefixo}Sem diferença</span>`;
  const resto = dif + (ajustado || 0);
  const titulo = `${textoDif(dif).replace(/^./, (l) => l.toUpperCase())} no fechamento${ajustado ? ` · ajuste de ${ajustado > 0 ? "entrada" : "saída"} ${moedaFech(Math.abs(ajustado))}` : ""}`;
  if (ajustado && !resto) return `<span class="tag tag--verde tag--ajuste" title="${titulo}">${icone("ajustes", "ic--sm")} ${prefixo}Conferido com ajuste</span>`;
  const base = resto < 0 ? `<span class="tag tag--vermelho" title="${titulo}">${prefixo}${ajustado ? "Falta" : "Faltou"} ${moedaFech(-resto)}</span>` : `<span class="tag tag--amarelo" title="${titulo}">${prefixo}${ajustado ? "Sobra" : "Sobrou"} ${moedaFech(resto)}</span>`;
  return ajustado ? `${base}<span class="tag tag--cinza tag--ajuste" title="${titulo}">${icone("ajustes", "ic--sm")} ajuste ${moedaFech(Math.abs(ajustado))}</span>` : base;
}
const textoDif = (dif) => (!dif ? "sem diferença" : dif < 0 ? `faltou ${moedaFech(-dif)}` : `sobrou ${moedaFech(dif)}`);
const tagRevisado = (s) => (s.revisoes?.length ? `<span class="tag tag--roxo" title="Diferença revisada depois do fechamento">${icone("editar", "ic--sm")} Revisado${s.revisoes.length > 1 ? ` ${s.revisoes.length}×` : ""}</span>` : "");
const tagTravado = (s) => (s.mesTravado ? `<span class="tag tag--cinza" title="Mês travado: a revisão é registrada como ajuste com a data de hoje">${icone("cadeado", "ic--sm")} Mês travado</span>` : "");
/* Bolsa antiga (antes dos caixas do restaurante): o nome da pessoa; o resto: o nome do caixa */
const nomeSessao = (s) => (s.papel === "bolsa" && s.pessoa ? `Bolsa de ${s.pessoa}${s.pessoaTipo === "garcom" ? " · garçom" : " · motoboy"}` : s.caixaNome);

/* ==========================================================================
   2. Cartão "Caixas do dia" da página do dia: cada caixa fechado naquele dia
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
  const bolsa = s.papel === "bolsa";
  const depois = s.levouCofre ? `Após a contagem, ${moedaFech(s.levouCofre)} foram repassados para ${escFech(s.levouPara || "o cofre")} e ${moedaFech(s.contado - s.levouCofre)} permaneceram no caixa.`
    : s.passouGaveta ? `Após a contagem, ${moedaFech(s.passouGaveta)} foram repassados para a gaveta e ${moedaFech(s.ficou ?? 0)} permaneceram na bolsa.` : "";
  const cartao = (s.credito || 0) + (s.debito || 0);
  const ex = s.cartao ? centFech(s.cartao.contado.credito) + centFech(s.cartao.contado.debito) : null;
  return `
    <div class="fech-sessao ${bolsa ? "" : "fech-sessao--gaveta"}">
      <div class="fech-sessao__topo">
        <span class="fin-conta__icone">${icone(bolsa ? (s.pessoaTipo === "garcom" ? "mesa" : "entrega") : "dinheiro")}</span>
        <div class="pilha" style="gap:0;min-width:0;flex:1">
          <span class="forte">${escFech(nomeSessao(s))}</span>
          <span class="pequeno fraco">Aberto por ${escFech(s.abertaPor || "-")} às ${horaCaixa(s.abertaEm)} · fechado por ${escFech(s.fechadaPor || "-")} · ${quandoFech(s.fechadaEm)}</span>
        </div>
        <span class="linha" style="gap:6px;flex-wrap:wrap;justify-content:flex-end">${tagDifFech(s.diferenca, s.ajustado)}${tagRevisado(s)}${tagTravado(s)}</span>
        ${botaoAjusteFech(s)}
        ${pode("financeiro.gerenciar") ? `<button class="btn btn--contorno btn--sm" data-revisar-sessao="${s.id}" title="Corrige o valor contado em caso de erro de contagem ou valor localizado depois">${icone("editar", "ic--sm")} Revisar contagem</button>` : ""}
      </div>
      <div class="fech-nums">
        ${num(bolsa ? "Troco levado" : "Abertura", moedaFech(s.abriuCom))}
        ${num("+ Entradas", moedaFech(s.entrou))}
        ${num("− Saídas", moedaFech(s.saiu), s.saiu ? "valor-saida" : "")}
        ${num("Saldo esperado", moedaFech(s.esperado))}
        ${num("Contado", moedaFech(s.contado), "forte")}
      </div>
      ${cartao || s.pix || s.devolucoes ? `<span class="pequeno suave">${icone("cartao", "ic--sm")} Cartão ${moedaFech(cartao)}${ex != null && (cartao || s.devolucoes) ? ` · extrato ${moedaFech(ex)} ${ex === cartao ? "(sem diferença)" : `(${textoDif(ex - cartao)})`}` : ""} · ${icone("pix", "ic--sm")} Pix ${moedaFech(s.pix)}${s.outrosPara ? ` · repassados para ${escFech(s.outrosPara)}` : ""}</span>` : ""}
      ${s.devolucoes ? `<span class="pequeno fraco">Devoluções de pedidos pagos em outro dia: ${[["credito", "crédito"], ["debito", "débito"], ["pix", "Pix"]].filter(([f]) => s.devolucoes[f]).map(([f, n]) => `${n} ${moedaFech(s.devolucoes[f])}`).join(" · ")} (já descontadas do cartão e do Pix acima).</span>` : ""}
      ${s.troco?.valor ? `<span class="pequeno fraco">Troco na abertura: ${moedaFech(s.troco.valor)} recebido de ${escFech(s.troco.deNome || "outro caixa")}</span>` : ""}
      ${s.motivo ? `<span class="pequeno suave">${icone("info", "ic--sm")} Motivo no fechamento: “${escFech(s.motivo)}”</span>` : ""}
      ${depois ? `<span class="pequeno fraco">${depois}</span>` : ""}
      ${resumoAjusteFech(s)}
      ${versoesFech(s)}
    </div>`;
}

/** sessoes: os caixas fechados de um dia (lista), ou a gaveta antiga com as bolsas dentro */
function cartaoSessoesDia(sessoes) {
  const lista = Array.isArray(sessoes) ? sessoes : sessoes ? [sessoes, ...(sessoes.bolsas || [])] : [];
  if (!lista.length) return "";
  return `
    <div class="card painel-card">
      <div class="painel-card__topo"><h3>Caixas do dia</h3></div>
      <div class="fech-sessoes">${lista.map(linhaSessaoFech).join("")}</div>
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
    $("[data-rev-nova]", c).innerHTML = d == null ? `<span class="fraco">Informe o novo valor contado</span>` : tagDifFech(d, s.ajustado || 0, "Resultado: ");
  };
  const camada = janelaFin(`Revisar fechamento · ${escFech(nomeSessao(s))}`, `
    <p class="suave pequeno">Use quando o valor for localizado ou um erro de contagem for identificado após o fechamento. Informe o valor real. O ajuste anterior é cancelado (fica riscado em Movimentações) e o ajuste correto é registrado com a data do caixa. O saldo atual é corrigido automaticamente.</p>
    ${s.mesTravado ? `<div class="fin-aviso">${icone("cadeado", "ic--sm")}<span><b>Mês travado.</b> O fechamento original não é alterado nas contas do mês: a correção é registrada como um novo ajuste com a data de hoje, vinculado a este fechamento.</span></div>` : ""}
    <div class="fin-detalhe">
      ${linha("Dia do caixa", s.dia ? s.dia.split("-").reverse().join("/") : "-")}
      ${linha("Fechado por", `${escFech(s.fechadaPor || "-")} · ${quandoFech(s.fechadaEm)}`)}
      ${linha("Saldo esperado", `<b class="num">${moedaFech(s.esperado)}</b>`)}
      ${linha(s.revisoes.length ? "Contado (última versão)" : "Contado no fechamento", `<b class="num">${moedaFech(s.contado)}</b>`)}
      ${linha("Resultado atual", tagDifFech(s.diferenca))}
    </div>
    <div class="campo"><label for="revContado">Valor real contado <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="revContado" class="input" inputmode="decimal" placeholder="0,00"></div></div>
    <div class="entre"><span class="pequeno suave">Novo resultado</span><span data-rev-nova></span></div>
    <div class="filtros-forma">${["Valor localizado", "Erro de contagem", "Troco guardado em outro local", "Pagamento lançado incorretamente"].map((t) => `<button class="chip-forma" data-motivo-fin="${t}">${t}</button>`).join("")}</div>
    <div class="campo"><label for="finMotivo">Motivo <span class="obrigatorio">*</span></label><input id="finMotivo" class="input" maxlength="200" placeholder="Ex.: R$ 20,00 localizados sob a gaveta"></div>
    ${versoesFech(s)}
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} Salvar revisão</button>`,
  async (c, erro) => {
    const contado = lerCentavos($("#revContado", c).value);
    if (!(contado >= 0)) return erro("Informe o valor real contado.");
    if (contado === s.contado) return erro(`O valor contado já é ${moedaFech(contado)}. Nenhuma alteração foi feita.`);
    const motivo = $("#finMotivo", c).value.trim();
    if (!motivo) return erro("Informe o motivo da revisão.");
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
   --------------------------------------------------------------------------
   Decisão do dono (05/12/2026): sem cartão na página. No topo do Histórico de
   fechamentos fica o botão "Travar mês", que abre a janela com os meses, a
   situação de cada um e os botões Travar e Destravar (GET /financeiro/travas,
   POST /financeiro/travas e /financeiro/travas/:mes/destravar, como antes).
   O mês anterior já encerrado e ainda aberto ganha um ponto no botão.
   ========================================================================== */
async function carregarTravasFech() {
  fech.travas = await Fomito.api("GET", "/financeiro/travas");
  return fech.travas;
}
/* O mês anterior é o primeiro da lista (o servidor manda do mais novo para o mais antigo, até o mês passado) */
const mesAnteriorAbertoFech = () => { const m = fech.travas?.meses?.[0]; return !!m && !m.travado; };

/** Botão do topo da página (caixa.js, renderFechamentos) */
function botaoTravasFech() {
  if (!pode("financeiro.gerenciar")) return "";
  const aviso = mesAnteriorAbertoFech();
  return `<button class="btn btn--contorno btn--sm fech-travas-botao" data-janela-travas ${aviso ? 'title="Mês anterior aberto: ainda não foi travado" aria-label="Travar mês (mês anterior aberto)"' : ""}>
    ${icone("cadeado", "ic--sm")} Travar mês${aviso ? `<span class="fech-travas-ponto" aria-hidden="true"></span>` : ""}</button>`;
}

function listaTravasHtml() {
  const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
  return `
    <div class="fech-meses fech-meses--janela">
      ${fech.travas.meses.slice(0, 12).map((m) => `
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
    <span class="pequeno fraco">O mês atual (${escFech(fech.travas.atual.split("-").reverse().join("/"))}) só pode ser travado após o seu encerramento.</span>`;
}

/** A janela com os meses (os últimos 12). Travar ou destravar abre a confirmação por cima; ao confirmar, a lista se atualiza.
    Toque duplo não abre duas janelas nem duas confirmações: com uma aberta (ou carregando), o toque é ignorado */
let abrindoTravasFech = false;
async function janelaTravasFech() {
  if (abrindoTravasFech || $("[data-lista-travas]")) return;
  if (!fech.travas) {
    abrindoTravasFech = true;
    try { await carregarTravasFech(); } catch (err) { return toast(err.message, "info"); } finally { abrindoTravasFech = false; }
  }
  const camada = janelaFin("Travar mês", `
    <p class="suave pequeno">Com o mês travado, nenhum registro com data no período pode ser lançado, cancelado, editado ou revisado. Somente o administrador pode destravá-lo, informando o motivo.</p>
    <div class="pilha" style="gap:10px" data-lista-travas>${listaTravasHtml()}</div>`, () => {}, { largura: 560 });
  const redesenhar = () => { const lista = $("[data-lista-travas]", camada); if (lista) lista.innerHTML = listaTravasHtml(); };
  camada.addEventListener("click", (e) => {
    if ($("[data-confirma-trava]")) return; // a confirmação de um mês já está aberta
    const travar = e.target.closest("[data-travar-mes]");
    if (travar) return janelaTravarMes(travar.dataset.travarMes, true, redesenhar);
    const destravar = e.target.closest("[data-destravar-mes]");
    if (destravar) return janelaTravarMes(destravar.dataset.destravarMes, false, redesenhar);
  });
}

function janelaTravarMes(mes, travar, depois) {
  const m = fech.travas.meses.find((x) => x.mes === mes);
  janelaFin(travar ? `Travar ${m.nome}` : `Destravar ${m.nome}`, `
    <p class="suave pequeno">${travar
      ? "Após o travamento, nenhum registro com data neste mês pode ser lançado, cancelado, editado ou revisado. Uma revisão de fechamento deste mês será registrada como ajuste com a data em que for feita."
      : "O mês volta a aceitar lançamentos, cancelamentos e revisões com data no período. O responsável e o motivo do destravamento ficam registrados."}</p>
    <div class="campo"><label for="finMotivo">Motivo ${travar ? "(opcional)" : '<span class="obrigatorio">*</span>'}</label><input id="finMotivo" class="input" maxlength="200" placeholder="${travar ? "Ex.: conferido e enviado ao contador" : "Ex.: correção solicitada pelo contador"}"></div>
    <button class="btn ${travar ? "btn--primario" : "btn--perigo"} btn--bloco" data-ok data-confirma-trava>${icone(travar ? "cadeado" : "check", "ic--sm")} ${travar ? "Travar o mês" : "Destravar o mês"}</button>`,
  async (c, erro) => {
    const motivo = $("#finMotivo", c).value.trim();
    if (!travar && !motivo) return erro("Informe o motivo do destravamento do mês.");
    if (travar) await Fomito.api("POST", "/financeiro/travas", { mes, motivo });
    else await Fomito.api("POST", `/financeiro/travas/${mes}/destravar`, { motivo });
    toast(`${m.nome.charAt(0).toUpperCase() + m.nome.slice(1)} ${travar ? "travado" : "destravado"}`, "check");
    /* A situação dos meses vem de novo do servidor (também com o período personalizado sem datas, em que a lista não recarrega) */
    await carregarTravasFech().catch(() => {});
    depois?.();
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
  if (e.target.closest("[data-janela-travas]")) return janelaTravasFech();
});

/* ==========================================================================
   6. Página Fechamentos: filtros, números do topo e a lista
   --------------------------------------------------------------------------
   O período vem do servidor (GET /caixa/fechamentos e /financeiro/sessoes com
   o mesmo período). Os outros filtros rodam aqui mesmo, na hora, sobre o que
   veio: resultado, onde conferiu, quem fechou, bolsa de quem, dia da semana,
   diferença a partir de, marcas (correção, revisão, observação...) e busca.
   O filtro fica lembrado por pessoa, no navegador (como em Movimentações).
   À vista ficam o período, a busca e o resultado; o resto fica em "Mais
   filtros" (recolhido, com a contagem dos ligados), no mesmo padrão de
   Movimentações (pedido do dono, 05/12/2026).
   ========================================================================== */
const FECH_PADRAO = { periodo: "30dias", de: "", ate: "", resultado: "", onde: "", caixa: "", quem: "", semana: "", minimo: "", busca: "", ordem: "recentes", marcas: [] };
const FECH_PERIODOS = [["7dias", "7 dias"], ["30dias", "30 dias"], ["mes", "Mês atual"], ["mes_anterior", "Mês anterior"], ["personalizado", "Período personalizado"]];
/* "Bateu" junta os dois: o que bateu de verdade e o que bateu com ajuste. "Diferença em aberto" = ainda sem ajuste.
   Faltou e Sobrou olham o que foi registrado no fechamento (mesmo que depois tenha sido ajustado). */
/* Decisão do dono de 07/12: os sete chips cabem numa linha só no notebook de 1280 px (textos mais curtos; na tabela, a
   etiqueta continua "Conferido com ajuste") */
const FECH_RESULTADOS = [["", "Todos"], ["bateu", "Sem diferença"], ["verdade", "Sem diferença ao fechar"], ["ajustado", "Com ajuste"], ["diferenca", "Diferença em aberto"], ["faltou", "Com falta"], ["sobrou", "Com sobra"]];
const FECH_ONDE = [["dinheiro", "Somente dinheiro"], ["cartao", "Somente cartão"]];
const FECH_ORDENS = [["recentes", "Mais recentes"], ["antigos", "Mais antigos"], ["falta", "Maior falta"], ["sobra", "Maior sobra"], ["vendas", "Maior venda"]];
const FECH_SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const FECH_MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
/* Marcas: cada uma marcada mostra só os fechamentos que têm aquilo */
const FECH_MARCAS = [
  ["ajuste", "Com ajuste", "Ajuste da diferença (entrada ou saída) registrado após o fechamento"],
  ["revisado", "Revisado após o fechamento", "A diferença foi revisada pelo administrador após o fechamento"],
  ["obs", "Com observação", "O responsável pelo fechamento registrou uma observação ou motivo"],
  ["levou", "Repasse no fechamento", "Após a contagem, houve repasse de dinheiro para outro caixa (ex.: o cofre)"],
  ["semMaquininha", "Cartão não conferido", "Houve pagamentos em cartão, mas o extrato da maquininha não foi conferido"],
  ["travado", "Mês travado", "O mês do fechamento já está travado"],
];

const chaveFiltroFech = () => `fomito.filtroFech2.${usuarioLogado.usuario || usuarioLogado.nome || ""}`;
function filtroFech() {
  if (fech.filtro) return fech.filtro;
  fech.filtro = { ...FECH_PADRAO, marcas: [] };
  try { Object.assign(fech.filtro, JSON.parse(localStorage.getItem(chaveFiltroFech()) || "{}")); } catch { /* sem armazenamento */ }
  if (!Array.isArray(fech.filtro.marcas)) fech.filtro.marcas = [];
  if (!FECH_ONDE.some(([v]) => v === fech.filtro.onde)) fech.filtro.onde = "";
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
/* "Diferença a partir de" só conta com valor maior que zero ("0" e "0,00" não filtram nada) */
const ligadoFech = (f, k) => (k === "minimo" ? lerCentavos(f.minimo) > 0 : !!String(f[k] || "").trim());
const filtrosLigadosFech = () => { const f = filtroFech(); return ["resultado", "onde", "caixa", "quem", "semana", "minimo", "busca"].filter((k) => ligadoFech(f, k)).length + f.marcas.length; };
/* Os que ficam em "Mais filtros" (recolhido): a contagem aparece no botão, para nenhum filtro ficar ligado sem a pessoa ver */
const FECH_MAIS = ["onde", "caixa", "quem", "semana", "minimo"];
const filtrosMaisLigadosFech = () => { const f = filtroFech(); return FECH_MAIS.filter((k) => ligadoFech(f, k)).length + f.marcas.length; };

/* ---------- O que cada fechamento tem (um fechamento = um caixa fechado; tudo em centavos) ---------- */
const centFech = (reais) => Math.round((Number(reais) || 0) * 100);
const diaIsoFech = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

function analisarFech(s) {
  const dinheiro = { id: s.id, esperado: s.esperado || 0, contado: s.contado || 0, dif: s.diferenca || 0, aj: s.ajustado || 0, revisado: !!s.revisoes?.length };
  let cartao = null; // null = não conferido no fechamento
  if (s.cartao) {
    const e = centFech(s.cartao.esperado.credito) + centFech(s.cartao.esperado.debito);
    const c = centFech(s.cartao.contado.credito) + centFech(s.cartao.contado.debito);
    cartao = { esperado: e, contado: c, dif: c - e, aj: 0, vazio: !e && !c };
  }
  const teveCartao = (s.credito || 0) + (s.debito || 0) > 0;
  /* Cada conferência: dif = o que o fechamento registrou; aj = os ajustes depois (entrada +, saída −) */
  const difs = { dinheiro: [dinheiro], cartao: cartao && !cartao.vazio ? [cartao] : [] };
  const dia = s.dia || diaIsoFech(s.fechadaEm);
  const obs = [s.motivo, s.obs && s.obs !== s.motivo ? s.obs : ""].filter(Boolean);
  return {
    s, dinheiro, cartao, teveCartao, difs, dia, semana: new Date(`${dia}T12:00:00`).getDay(),
    caixa: s.caixa, nome: nomeSessao(s), fechou: s.fechadaPor || "-", vendas: s.vendido || 0, qtdVendas: s.vendas || 0, pix: s.pix || 0,
    revisado: dinheiro.revisado, obs, levou: s.levouCofre || 0, travado: !!s.mesTravado,
  };
}
/* As conferências que contam com o filtro "Onde" escolhido ({ dif, aj }) */
const confsFech = (a, onde) => (onde ? a.difs[onde] : [...a.difs.dinheiro, ...a.difs.cartao]);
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
  if (f.onde === "cartao" && !a.difs.cartao.length) return false;
  if (f.caixa && String(a.caixa) !== String(f.caixa)) return false;
  if (f.quem && a.fechou !== f.quem) return false;
  if (f.semana !== "" && a.semana !== Number(f.semana)) return false;
  const tem = { ajuste: confsFech(a, "").some((c) => c.aj), revisado: a.revisado, obs: a.obs.length > 0, levou: a.levou > 0, semMaquininha: a.teveCartao && !a.cartao, travado: a.travado };
  if (f.marcas.some((m) => !tem[m])) return false;
  const busca = Fomito.paraBusca(f.busca).trim();
  if (busca) {
    const texto = Fomito.paraBusca([dataCaixa(a.s.fechadaEm), a.dia.split("-").reverse().join("/"), a.nome, a.fechou, a.s.abertaPor, ...(a.s.usuarios || []), ...a.obs].join(" "));
    if (!busca.split(/\s+/).every((p) => texto.includes(p))) return false;
  }
  return true;
}

function ordenarFech(lista, f) {
  const por = {
    recentes: (x, y) => y.s.fechadaEm - x.s.fechadaEm,
    antigos: (x, y) => x.s.fechadaEm - y.s.fechadaEm,
    falta: (x, y) => faltaFech(y, f.onde) - faltaFech(x, f.onde) || y.s.fechadaEm - x.s.fechadaEm,
    sobra: (x, y) => sobraFech(y, f.onde) - sobraFech(x, f.onde) || y.s.fechadaEm - x.s.fechadaEm,
    vendas: (x, y) => y.vendas - x.vendas,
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
  if (f.quem && !pessoas.includes(f.quem)) pessoas.push(f.quem);
  /* Os caixas: os que fecharam no período e os que existem agora */
  const caixas = new Map(todos.map((a) => [String(a.caixa), a.nome]));
  for (const k of novoCaixa().caixas) if (k.controlaSessao && !caixas.has(String(k.id))) caixas.set(String(k.id), k.nome);
  /* Caixa salvo no filtro que não fechou no período nem existe mais: continua na lista, para o filtro ligado aparecer */
  if (f.caixa && !caixas.has(String(f.caixa))) caixas.set(String(f.caixa), finConta(f.caixa)?.nome || "Caixa removido");
  const opcoesCaixa = [...caixas].sort((x, y) => x[1].localeCompare(y[1], "pt-BR"));
  const ligados = filtrosLigadosFech();
  const mais = filtrosMaisLigadosFech();
  const maisAberto = fech.maisAberto ?? mais > 0; // igual a Movimentações: com algum filtro escondido ligado, já abre
  return `
    <div class="card painel-card fin-filtros fech-filtros">
      <div class="fin-filtros__linha">
        <div class="fin-filtro"><span>Período</span>
          <div class="filtros-forma">${FECH_PERIODOS.map(([id, nome]) => `<button class="chip-forma ${f.periodo === id ? "ativo" : ""}" data-fech-periodo="${id}">${nome}</button>`).join("")}</div>
        </div>
        ${f.periodo === "personalizado" ? `
          <label class="fin-filtro fin-filtro--data"><span>De</span><input type="date" class="input" data-fech-data="de" value="${escFech(f.de)}" max="${diaHoje()}"></label>
          <label class="fin-filtro fin-filtro--data"><span>Até</span><input type="date" class="input" data-fech-data="ate" value="${escFech(f.ate)}" max="${diaHoje()}"></label>` : ""}
        <label class="fin-filtro fech-filtro--busca"><span>Buscar</span><div class="fech-busca">${icone("busca", "ic--sm")}<input class="input" type="search" placeholder="Caixa, pessoa, dia ou observação" data-fech-texto="busca" value="${escFech(f.busca)}"></div></label>
      </div>
      <div class="fin-filtros__linha">
        <div class="fin-filtro"><span>Resultado</span>
          <div class="filtros-forma">${FECH_RESULTADOS.map(([id, nome]) => `<button class="chip-forma ${f.resultado === id ? "ativo" : ""}" data-fech-resultado="${id}">${id ? `<i class="fech-ponto fech-ponto--${id}"></i>` : ""}${nome}</button>`).join("")}</div>
        </div>
      </div>
      <div class="fin-filtros__mais">
      <details class="fin-mais fech-mais" ${maisAberto ? "open" : ""}>
        <summary class="link pequeno">Mais filtros<span data-fech-mais-qtd>${mais ? ` (${mais})` : ""}</span> ${icone("baixo", "ic--sm")}</summary>
        <div class="fin-filtros__linha">
          ${selectFech("caixa", "Caixa", f.caixa, opcoesCaixa, "Todos os caixas")}
          ${selectFech("onde", "Conferência", f.onde, FECH_ONDE, "Dinheiro e cartão")}
          ${selectFech("quem", "Responsável pelo fechamento", f.quem, pessoas.map((p) => [p, p]), "Todos")}
          ${selectFech("semana", "Dia da semana", f.semana, FECH_SEMANA.map((d, i) => [i, d]), "Todos")}
          <label class="fin-filtro fech-filtro--valor"><span>Diferença a partir de</span><div class="campo-moeda"><span>R$</span><input class="input" inputmode="decimal" placeholder="0,00" data-fech-texto="minimo" value="${escFech(f.minimo)}"></div></label>
          ${selectFech("ordem", "Ordenar por", f.ordem, FECH_ORDENS)}
        </div>
        <div class="fin-filtros__linha fin-filtros__checks">
          ${FECH_MARCAS.map(([id, nome, dica]) => `<label class="check-linha" title="${escFech(dica)}"><input type="checkbox" data-fech-marca="${id}" ${f.marcas.includes(id) ? "checked" : ""}> ${nome}</label>`).join("")}
        </div>
      </details>
      <button class="link pequeno fin-filtros__limpar" data-fech-limpar ${ligados ? "" : "hidden"}>Limpar filtros (${ligados})</button>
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
  const semAjustes = sobras - faltas;
  const resultado = semAjustes + ajEntrada - ajSaida;
  const vezes = (q) => `${q} ${q === 1 ? "fechamento" : "fechamentos"}`;
  return `
    <div class="kpis fech-kpis">
      <div class="card kpi"><span class="kpi__rotulo">Fechamentos</span><span class="kpi__valor num">${n}</span><span class="pequeno fraco">${bateram} sem diferença${comAjuste ? ` (${comAjuste} com ajuste)` : ""} · ${emAberto} em aberto</span></div>
      <button class="card kpi rel-kpi--saida fech-kpi ${f.resultado === "faltou" ? "fech-kpi--ativo" : ""}" data-fech-resultado="${f.resultado === "faltou" ? "" : "faltou"}" title="Ver somente fechamentos com falta"><span class="kpi__rotulo">Faltas ${icone("seta", "ic--sm")}</span><span class="kpi__valor num">${moedaFech(faltas)}</span><span class="pequeno fraco">${qtdFaltou ? `em ${vezes(qtdFaltou)}` : "nenhuma falta"}${ajEntrada ? ` · ${moedaFech(ajEntrada)} ajustado` : ""}</span></button>
      <button class="card kpi rel-kpi--entrada fech-kpi ${f.resultado === "sobrou" ? "fech-kpi--ativo" : ""}" data-fech-resultado="${f.resultado === "sobrou" ? "" : "sobrou"}" title="Ver somente fechamentos com sobra"><span class="kpi__rotulo">Sobras ${icone("seta", "ic--sm")}</span><span class="kpi__valor num">${moedaFech(sobras)}</span><span class="pequeno fraco">${qtdSobrou ? `em ${vezes(qtdSobrou)}` : "nenhuma sobra"}${ajSaida ? ` · ${moedaFech(ajSaida)} ajustado` : ""}</span></button>
      <div class="card kpi rel-kpi--total"><span class="kpi__rotulo">Resultado</span><span class="kpi__valor num ${resultado < 0 ? "valor-saida" : ""}">${resultado < 0 ? "−\u00A0" : resultado > 0 ? "+\u00A0" : ""}${moedaFech(Math.abs(resultado))}</span><span class="pequeno fraco">${ajEntrada || ajSaida ? `com os ajustes · sem ajustes: ${semAjustes < 0 ? "−\u00A0" : semAjustes > 0 ? "+\u00A0" : ""}${moedaFech(Math.abs(semAjustes))}` : "sobras − faltas"}</span></div>
    </div>`;
}

/* ---------- A lista: uma linha por caixa fechado ---------- */
/* Dinheiro ou cartão: o selo do resultado e, embaixo, contado × deveria ter */
function celulaConfFech(c, revisado = false) {
  return `<div class="fech-conf">
    <span class="linha" style="gap:4px;flex-wrap:wrap">${tagDifFech(c.dif, c.aj)}${revisado ? `<span class="tag tag--roxo" title="Diferença revisada depois do fechamento">${icone("editar", "ic--sm")} Revisado</span>` : ""}</span>
    <span class="pequeno fraco num" title="Contado ${moedaFech(c.contado)} · esperado ${moedaFech(c.esperado)}">${moedaFech(c.contado)} <span class="fech-de">de</span> ${moedaFech(c.esperado)}</span>
    ${c.id && c.dif + (c.aj || 0) && podeAjustarFech() ? `<button class="link pequeno fech-ajustar" data-ajustar-sessao="${c.id}">${icone("ajustes", "ic--sm")} Fazer ajuste</button>` : ""}
  </div>`;
}

function linhaFech(a) {
  const { s } = a;
  const onde = filtroFech().onde;
  /* A cor da linha é do que ainda está em aberto: depois do ajuste ela fica normal */
  const restos = restosFech(a, onde);
  const falta = restos.some((d) => d < 0), sobra = restos.some((d) => d > 0);
  const mesmoDia = new Date(s.fechadaEm).toDateString() === new Date(s.abertaEm).toDateString();
  /* "Bolsa de Zé · motoboy": o nome numa linha e o papel (motoboy ou garçom) desce para a linha de baixo */
  const [nomeCx, ...resto] = String(a.nome || "").split(" · ");
  const papelCx = resto.join(" · ");
  const subCx = [papelCx, (s.usuarios || []).length ? `usuários: ${s.usuarios.join(", ")}` : s.papel === "bolsa" ? "bolsa (sistema anterior)" : "toda a equipe"].filter(Boolean).join(" · ");
  /* Repasses do fechamento: ficam no title de "Fechado por" (texto puro; o escFech é feito ao montar o title) */
  const depois = [s.levouCofre ? `${moedaFech(s.levouCofre)} repassados para ${s.levouPara || "o cofre"}` : "", s.outrosPara ? `Cartão e Pix repassados para ${s.outrosPara}` : ""].filter(Boolean).join(" · ");
  return `
    <tr class="linha-clicavel fechamento-linha ${falta ? "fech-linha--faltou" : sobra ? "fech-linha--sobrou" : ""}" ${s.turno ? `data-ver-dia="${s.turno}" title="Ver o dia deste fechamento"` : ""}>
      <td>
        <div class="fech-dia">
          <span class="forte">${dataCaixa(s.abertaEm).replace(/^./, (l) => l.toUpperCase())}</span>
          <span class="pequeno fraco num">${horaCaixa(s.abertaEm)} – ${mesmoDia ? "" : `${dataCaixa(s.fechadaEm)} `}${horaCaixa(s.fechadaEm)}</span>
          ${a.travado ? `<span class="linha" style="gap:4px;flex-wrap:wrap">${tagTravado(s)}</span>` : ""}
        </div>
      </td>
      <td>
        <div class="fech-caixa" title="${escFech(`${nomeCx} · ${subCx}`)}"><span class="forte">${escFech(nomeCx)}</span><span class="pequeno fraco fech-caixa__sub">${escFech(subCx)}</span></div>
      </td>
      <td class="dir"><b class="num">${moedaFech(a.vendas)}</b>${a.qtdVendas ? `<span class="pequeno fraco fech-sub">${a.qtdVendas} ${a.qtdVendas === 1 ? "venda" : "vendas"}</span>` : ""}</td>
      <td>${celulaConfFech(a.dinheiro, a.revisado)}</td>
      <td>${a.cartao && !a.cartao.vazio ? celulaConfFech(a.cartao) : a.teveCartao ? `<span class="tag tag--cinza" title="O extrato da maquininha não foi conferido">Não conferido</span>` : `<span class="pequeno fraco">Sem pagamentos em cartão</span>`}</td>
      <td class="dir num suave">${moedaFech(a.pix)}</td>
      <td>
        <div class="fech-quem" ${depois ? `title="${escFech(depois)}"` : ""}>
          <span class="linha" style="gap:8px"><span class="avatar-mini">${escFech(iniciaisCaixa(a.fechou))}</span><span class="fech-quem__nome">${escFech(a.fechou)}</span></span>
          ${a.obs.length ? `<span class="pequeno fraco fech-obs" title="${escFech(a.obs.join(" · "))}">${icone("info", "ic--sm")}<span>${escFech(a.obs.join(" · "))}</span></span>` : ""}
        </div>
      </td>
      <td class="dir">${s.turno ? `<span class="ver-dia">${icone("seta", "ic--sm")}</span>` : ""}</td>
    </tr>`;
}

/* Linha do mês quando a lista está por data: "Novembro de 2026 · 12 fechamentos · faltou R$ 13,00" */
function linhaMesFech(mes, itens) {
  const [ano, m] = mes.split("-");
  const onde = filtroFech().onde;
  const faltas = itens.reduce((s, a) => s + faltaFech(a, onde), 0), sobras = itens.reduce((s, a) => s + sobraFech(a, onde), 0);
  const vendido = itens.reduce((s, a) => s + a.vendas, 0);
  const ajustes = itens.reduce((s, a) => s + ajEntradaFech(a, onde) - ajSaidaFech(a, onde), 0);
  const emAberto = itens.reduce((s, a) => s + restosFech(a, onde).reduce((t, d) => t + d, 0), 0);
  const temAjuste = itens.some((a) => confsFech(a, onde).some((c) => c.aj));
  return `<tr class="fech-mes-linha"><td colspan="8">
    <span class="forte">${FECH_MESES[Number(m) - 1].replace(/^./, (l) => l.toUpperCase())} de ${ano}</span>
    <span class="fraco"> · ${itens.length} ${itens.length === 1 ? "fechamento" : "fechamentos"} · vendido ${moedaFech(vendido)}${faltas ? ` · <span class="valor-saida">falta de ${moedaFech(faltas)}</span>` : ""}${sobras ? ` · <span class="valor-entrada">sobra de ${moedaFech(sobras)}</span>` : ""}${temAjuste ? ` · ajustes ${ajustes < 0 ? "−\u00A0" : "+\u00A0"}${moedaFech(Math.abs(ajustes))} · ${emAberto ? `<span class="${emAberto < 0 ? "valor-saida" : "valor-entrada"}">em aberto ${moedaFech(Math.abs(emAberto))}</span>` : `<b class="valor-entrada">mês sem diferença</b>`}` : ""}</span>
  </td></tr>`;
}

function tabelaFech(lista) {
  const f = filtroFech();
  if (!lista.length) {
    return `<div class="fech-vazio">
      <span class="fech-vazio__icone">${icone("busca")}</span>
      <span class="forte">${fech.lista?.length ? "Nenhum fechamento com estes filtros" : "Nenhum caixa fechado neste período"}</span>
      <span class="pequeno suave">${fech.lista?.length ? "Remova algum filtro ou selecione outro período." : "Selecione outro período nos filtros acima."}</span>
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
        <thead><tr><th>Dia</th><th>Caixa</th><th class="dir">Vendas</th><th>Dinheiro<span class="fech-th-sub">contado <span class="fech-de">de</span> esperado</span></th><th>Cartão<span class="fech-th-sub">contado <span class="fech-de">de</span> esperado</span></th><th class="dir">Pix <span class="fraco">registro</span></th><th>Fechado por</th><th></th></tr></thead>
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
  if (faltaDataFech()) return `<div class="card painel-card"><p class="suave rel-vazio">Selecione as datas inicial e final.</p></div>`;
  if (fech.lista === null) return `<div class="card painel-card"><p class="suave rel-vazio">Carregando os fechamentos…</p></div>`;
  const { todos, lista } = resultadoFech();
  const filtrado = lista.length !== todos.length;
  return `
    ${kpisFech(lista)}
    <div class="card painel-card">
      <div class="painel-card__topo">
        <h3>${filtrado ? `${lista.length} de ${todos.length} fechamentos` : `${todos.length} ${todos.length === 1 ? "fechamento" : "fechamentos"}`} <span class="suave" style="font-weight:500">· ${periodoTextoFech()}</span></h3>
        ${lista.length ? `<button class="btn btn--contorno btn--sm" data-fech-csv title="Planilha para o Excel com a lista filtrada">${icone("nota", "ic--sm")} CSV</button>` : ""}
      </div>
      ${fech.erro ? `<p class="form-erro">${escFech(fech.erro)}</p>` : ""}
      ${tabelaFech(lista)}
    </div>`;
}

/** A página inteira (caixa.js chama em renderFechamentos quando não está num dia) */
function paginaFechamentos() {
  if (fech.sessoes === null && !fech.carregando) carregarFechamentos();
  const todos = fech.lista ? fech.lista.map(analisarFech) : [];
  return `
    ${filtrosFech(todos)}
    <div data-fech-resultado-area>${resultadoFechHtml()}</div>`;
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
  const linhas = [["Dia", "Caixa", "Abertura", "Fechamento", "Vendas", "Valor de abertura", "Entradas", "Saídas", "Dinheiro esperado", "Dinheiro contado", "Dinheiro diferença", "Ajuste", "Resultado", "Cartão esperado", "Cartão extrato", "Cartão diferença", "Pix", "Repasse no fechamento", "Destino", "Fechado por", "Revisado", "Observação"]];
  lista.forEach((a) => linhas.push([
    a.dia.split("-").reverse().join("/"), a.nome, new Date(a.s.abertaEm).toLocaleString("pt-BR"), new Date(a.s.fechadaEm).toLocaleString("pt-BR"),
    num(a.vendas), num(a.s.abriuCom), num(a.s.entrou), num(a.s.saiu), num(a.dinheiro.esperado), num(a.dinheiro.contado), num(a.dinheiro.dif), a.dinheiro.aj ? num(a.dinheiro.aj) : "",
    { verdade: "sem diferença", ajuste: "conferido com ajuste", aberto: "com diferença" }[estadoFech(a, "")] || "",
    a.cartao ? num(a.cartao.esperado) : "", a.cartao ? num(a.cartao.contado) : "", a.cartao ? num(a.cartao.dif) : a.teveCartao ? "não conferido" : "",
    num(a.pix), a.levou ? num(a.levou) : "", a.s.levouPara || "", a.fechou, a.revisado ? "sim" : "", a.obs.join(" | "),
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
  /* O "Limpar filtros" e a contagem do "Mais filtros" acompanham o que foi digitado */
  const limpar = $("[data-fech-limpar]", $(".fech-filtros"));
  const ligados = filtrosLigadosFech();
  if (limpar) { limpar.hidden = !ligados; limpar.textContent = `Limpar filtros (${ligados})`; }
  const qtdMais = $("[data-fech-mais-qtd]", $(".fech-filtros"));
  const mais = filtrosMaisLigadosFech();
  if (qtdMais) qtdMais.textContent = mais ? ` (${mais})` : "";
});

/* Lembra se a pessoa abriu ou fechou o "Mais filtros" (enquanto o painel estiver aberto, como em Movimentações).
   Só o clique no título conta: o evento "toggle" também dispara quando a tela é desenhada já aberta */
document.addEventListener("click", (e) => {
  const titulo = e.target.closest?.(".fech-mais > summary");
  if (titulo) fech.maisAberto = !titulo.parentElement.open;
});

/* Fechou um caixa enquanto a página estava aberta: busca a lista de novo (sem redesenhar a cada 3 s, o que tiraria o foco dos filtros) */
let ultimoFechVisto = null;
function conferirNovoFechamento() {
  const id = (Fomito.caixa.estado().novo?.caixas || []).map((k) => k.ultima?.id || 0).join(",");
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
   Quem pode: o administrador sempre; o atendente se a loja ligar (Configurações › Caixa ›
   Fechamento e permissões, só para o administrador). O servidor confere tudo
   (src/caixa/ajustes.js).
   ========================================================================== */
const podeAjustarFech = () => pode("caixa.ajustar_diferenca"); // Etapa 4: a permissão (o perfil Atendente acompanha o interruptor da loja)

/** Botão da linha da sessão (página do dia): "Fazer ajuste" enquanto não bateu; "Ajustes" para ver/desfazer depois */
function botaoAjusteFech(s) {
  if (!podeAjustarFech() || s.diferenca == null || !s.diferenca) return "";
  const resto = s.restante ?? s.diferenca + (s.ajustado || 0);
  if (resto) return `<button class="btn btn--primario btn--sm" data-ajustar-sessao="${s.id}" title="${resto < 0 ? "Entrada para cobrir a falta" : "Saída para retirar a sobra"}">${icone("ajustes", "ic--sm")} Fazer ajuste</button>`;
  return `<button class="btn btn--contorno btn--sm" data-ajustar-sessao="${s.id}">${icone("ajustes", "ic--sm")} Ajustes</button>`;
}

/** Linha "Ajuste: entrada de R$ 5,00 · bateu com ajuste" embaixo dos números da sessão */
function resumoAjusteFech(s) {
  if (!s.ajustado) return "";
  const resto = s.restante ?? s.diferenca + s.ajustado;
  return `<span class="pequeno fech-ajuste-linha">${icone("ajustes", "ic--sm")}<span>Ajuste${s.qtdAjustes > 1 ? `s (${s.qtdAjustes})` : ""}: ${s.ajustado > 0 ? "entrada" : "saída"} de <b class="num">${moedaFech(Math.abs(s.ajustado))}</b> · ${resto ? `ainda ${textoDif(resto).replace("faltou", "falta").replace("sobrou", "sobra")}` : "<b>conferido com ajuste</b>"}. O fechamento continua registrando que ${textoDif(s.diferenca)}.</span></span>`;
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
          ${!desfeito && podeAjustarFech() && !s.mesTravado ? `<button class="btn btn--contorno btn--sm" data-desfazer-ajuste="${a.id}">Desfazer ajuste</button>` : ""}
        </div>`;
      }).join("")}
    </div>` : "";
  const form = resto && !s.mesTravado ? `
    <div class="fin-filtro"><span>Tipo de ajuste</span>
      <div class="filtros-forma">
        ${[["entrada", "mais", "Entrada", "O valor que faltava foi reposto no caixa"], ["saida", "menos", "Saída", "A sobra foi retirada do caixa"]].map(([dir, ic, rot, dica]) => `
          <button class="chip-forma ${dir === certa ? "ativo" : ""}" data-aj-dir="${dir}" ${dir !== certa ? `disabled title="${resto < 0 ? "Houve falta: o ajuste para conferir o caixa é uma entrada" : "Houve sobra: o ajuste para conferir o caixa é uma saída"}"` : `title="${dica}"`}>${icone(ic, "ic--sm")} ${rot}</button>`).join("")}
      </div>
    </div>
    <div class="campo"><label for="ajValor">Valor do ajuste <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="ajValor" class="input" inputmode="decimal" value="${(Math.abs(resto) / 100).toFixed(2).replace(".", ",")}"></div></div>
    <div class="entre"><span class="pequeno suave">Após o ajuste</span><span data-aj-novo></span></div>
    <div class="campo"><label for="ajObs">Observação <span class="fraco">(opcional)</span></label><input id="ajObs" class="input" maxlength="200" placeholder="Ex.: reposição de ${moedaFech(Math.abs(resto))} para cobrir a falta"></div>
    <p class="pequeno fraco">${certa === "entrada"
      ? `A entrada repõe o valor no saldo de ${nome}, com a data do caixa (${dataCx}). Use quando o valor que faltava for reposto.`
      : `A saída retira a sobra do saldo de ${nome}, com a data do caixa (${dataCx}).`} O registro aparece em Movimentações como “Ajuste da diferença”.</p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} Registrar ajuste</button>` : "";
  const camada = janelaFin(`Ajuste do fechamento · ${nome}`, `
    <p class="suave pequeno">O fechamento continua registrando que ${textoDif(s.diferenca)}. O ajuste torna o caixa conferido: nos filtros, ele aparece em <b>Com ajuste</b>, separado dos fechamentos sem diferença ao fechar.</p>
    ${s.mesTravado ? `<div class="fin-aviso">${icone("cadeado", "ic--sm")}<span><b>Mês travado.</b> Nenhum registro com data no período pode ser lançado ou desfeito. Para ajustar, destrave o mês em Histórico de fechamentos → Travar mês.</span></div>` : ""}
    <div class="fin-detalhe">
      ${linha("Dia do caixa", dataCx)}
      ${linha("Fechado por", `${escFech(s.fechadaPor || "-")} · ${quandoFech(s.fechadaEm)}`)}
      ${linha("Saldo esperado", `<b class="num">${moedaFech(s.esperado)}</b>`)}
      ${linha("Contado", `<b class="num">${moedaFech(s.contado)}</b>`)}
      ${linha("No fechamento", tagDifFech(s.diferenca))}
      ${s.motivo ? linha("Motivo no fechamento", `“${escFech(s.motivo)}”`) : ""}
      ${s.ajustado ? linha("Já ajustado", `<b class="num">${s.ajustado > 0 ? "+\u00A0" : "−\u00A0"}${moedaFech(Math.abs(s.ajustado))}</b>`) : ""}
      ${linha("Situação atual", tagDifFech(s.diferenca, s.ajustado))}
    </div>
    ${form}
    ${listaAjustes}`,
  async (c, erro) => {
    const valor = lerCentavos($("#ajValor", c).value);
    if (!(valor > 0)) return erro("Informe o valor do ajuste.");
    if (valor > Math.abs(resto)) return erro(`O ajuste excede a diferença. O valor máximo é ${moedaFech(Math.abs(resto))}.`);
    const r = await Fomito.api("POST", `/financeiro/sessoes/${s.id}/ajustar`, { direcao: certa, valor, obs: $("#ajObs", c).value.trim() });
    toast(r.bateu ? `Ajuste registrado: ${nomeSessao(s)} conferido com ajuste` : `Ajuste registrado: ainda ${textoDif(r.restante).replace("faltou", "falta").replace("sobrou", "sobra")}`, "check");
    atualizarFechamentos();
  }, { largura: 560 });
  const atualizar = () => {
    const alvo = $("[data-aj-novo]", camada);
    if (!alvo) return;
    const v = lerCentavos($("#ajValor", camada).value);
    alvo.innerHTML = !(v > 0) ? `<span class="fraco">Informe o valor</span>` : v > Math.abs(resto) ? `<span class="valor-saida pequeno">Excede a diferença (máximo ${moedaFech(Math.abs(resto))})</span>` : tagDifFech(s.diferenca, (s.ajustado || 0) + (certa === "entrada" ? v : -v));
  };
  atualizar();
  $("#ajValor", camada)?.addEventListener("input", atualizar);
  $("#ajValor", camada)?.select();
  /* Desfazer: toque duas vezes (o primeiro pergunta) */
  camada.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-desfazer-ajuste]");
    if (!b || b.disabled) return;
    if (!b.dataset.confirmar) { b.dataset.confirmar = "1"; b.textContent = "Confirmar desfazimento"; b.classList.add("btn--perigo"); return; }
    b.disabled = true;
    try {
      const r = await Fomito.api("POST", `/financeiro/sessoes/${s.id}/ajustes/${b.dataset.desfazerAjuste}/desfazer`, {});
      toast(`Ajuste desfeito: ${r.restante ? `agora ${textoDif(r.restante).replace("faltou", "falta").replace("sobrou", "sobra")}` : "sem diferença"}`, "check");
      camada.remove();
      await atualizarFechamentos();
      janelaAjusteFech(s.id);
    } catch (err) { b.disabled = false; toast(err.message, "info"); }
  });
}

/* A permissão do atendente para o ajuste (quem pode) fica em Configurações › Caixa › Fechamento e permissões
   (financeiro.js, blocoFechamentoPermissoes), por decisão do dono (05/12/2026) */

/* "Fazer ajuste" na lista fica dentro da linha que abre o dia: este toque é tratado antes (fase de captura) */
document.addEventListener("click", (e) => {
  const ajuste = e.target.closest?.("[data-ajustar-sessao]");
  if (!ajuste || !e.target.closest('[data-secao="fechamentos"].secao')) return;
  e.stopPropagation();
  e.preventDefault();
  janelaAjusteFech(Number(ajuste.dataset.ajustarSessao));
}, true);
