/* ==========================================================================
   FOMITO · CONFIGURAÇÕES › CAIXA: FORMAS DE PAGAMENTO E SERVIÇO DA MESA (Etapa 5 · lote 7)
   --------------------------------------------------------------------------
   Duas abas da página Configurações › Caixa (financeiro.js, desenharContas):
     • Formas de pagamento: a tabela (Forma, Quando o dinheiro chega, Taxa, Entra em, Ativa), "Como mostrar a taxa"
       (lançar no caixa ou só no relatório) e "+ Nova forma"; Editar abre a janela da forma (nome, tipo, canais,
       caixas e padrão, taxa em % e em R$, prazo, ativa). O cadastro manda: o servidor recalcula o que cada caixa recebe.
     • Serviço da mesa: ligado, percentual e modo (incluso ou opcional).
   Lote 10b (revisão final; a confirmar com o dono): as Formas de pagamento e "Como mostrar a taxa" só o administrador
   (rotas /financeiro/formas e /financeiro/taxa-modo), porque decidem em qual caixa o dinheiro entra e quanto sai de taxa;
   o Serviço da mesa (/config/servico) e a Entrega, quem tem "Configurações".
   ========================================================================== */

const CANAIS_FORMA = { online: "Cardápio online", balcao: "Balcão e Frente de caixa", entrega: "Entrega", mesa: "Mesa" };
const TIPOS_SEM_CAIXA = ["convenio"];

/** "3,19%" a partir dos pontos-base; vazio se 0 */
const pctDeBp = (bp) => (bp ? `${(bp / 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%` : "");
/** "3,19" → 319 (pontos-base); NaN se inválido */
const bpDeTexto = (t) => {
  const s = String(t ?? "").trim().replace("%", "").replace(",", ".");
  if (!s) return 0;
  return /^\d+(\.\d{1,2})?$/.test(s) ? Math.round(Number(s) * 100) : NaN;
};

/** Quando o dinheiro chega (coluna da tabela) */
function quandoChega(f) {
  if (f.tipo === "dinheiro") return "Pede troco";
  if (f.tipo === "convenio") return "Cobrado no fechamento do convênio";
  if (!f.prazoDias) return "Na hora";
  return `Cai em ${f.prazoDias} ${f.prazoDias === 1 ? "dia" : "dias"}${f.prazoTipo === "uteis" ? (f.prazoDias === 1 ? " útil" : " úteis") : ""}`;
}
const textoTaxa = (f) => [pctDeBp(f.taxaBp), f.taxaFixa ? moedaC(f.taxaFixa) : ""].filter(Boolean).join(" + ") || "—";
function entraEm(f) {
  if (f.tipo === "convenio") return "A receber do convênio";
  const nomes = (f.caixas || []).map((id) => finConta(id)?.nome).filter(Boolean);
  if (!nomes.length) return `<span class="valor-saida">Nenhum caixa</span>`;
  const padrao = f.caixaPadrao ? finConta(f.caixaPadrao)?.nome : null;
  return `${finEsc(padrao || "Caixa de quem recebe")}${nomes.length > 1 || !padrao ? ` <span class="pequeno fraco">· ${nomes.length} ${nomes.length === 1 ? "caixa" : "caixas"}</span>` : ""}`;
}

/* ---------- Aba: Formas de pagamento ---------- */
function abaFormasFin() {
  const cfg = fin.formasCfg;
  if (!cfg) return `<div class="card painel-card"><p class="suave">Carregando…</p></div>`;
  const modo = Fomito.config.ler().caixa?.taxaModo === "relatorio" ? "relatorio" : "lancar";
  return `
    <div class="card painel-card">
      <div class="painel-card__topo"><h3>Formas de pagamento</h3><button class="btn btn--primario btn--sm" data-nova-forma>${icone("mais", "ic--sm")} Nova forma</button></div>
      <div class="tabela-rolagem">
        <table class="tabela fin-formas">
          <thead><tr><th>Forma</th><th>Quando o dinheiro chega</th><th class="dir">Taxa</th><th>Entra em</th><th>Ativa</th><th></th></tr></thead>
          <tbody>${cfg.formas.map((f) => `
            <tr class="${f.ativa ? "" : "fin-forma--inativa"}">
              <td><span class="linha" style="gap:8px"><span class="opcao__icone">${icone(f.icone || "cartao", "ic--sm")}</span><span class="forte">${finEsc(f.nome)}</span></span></td>
              <td class="suave">${quandoChega(f)}</td>
              <td class="dir num">${textoTaxa(f)}</td>
              <td>${entraEm(f)}</td>
              <td>${f.ativa ? `<span class="tag tag--verde">Sim</span>` : `<span class="tag tag--cinza">Não</span>`}</td>
              <td class="dir"><button class="btn btn--contorno btn--sm" data-editar-forma="${finEsc(f.codigo)}">${icone("editar", "ic--sm")} Editar</button></td>
            </tr>`).join("")}</tbody>
        </table>
      </div>
    </div>
    <div class="card painel-card">
      <h3>Como mostrar a taxa</h3>
      <div class="pilha" style="gap:8px">
        <label class="check-linha"><input type="radio" name="taxaModo" value="lancar" data-taxa-modo ${modo === "lancar" ? "checked" : ""}> Lançar a saída "Taxa da maquininha" a cada venda (o saldo do caixa fica igual ao extrato)</label>
        <label class="check-linha"><input type="radio" name="taxaModo" value="relatorio" data-taxa-modo ${modo === "relatorio" ? "checked" : ""}> Mostrar a taxa só nos relatórios (o caixa fica com o valor bruto)</label>
      </div>
    </div>`;
}

/** Janela de criar ou editar uma forma */
function janelaForma(codigo) {
  const cfg = fin.formasCfg;
  const f = codigo ? cfg.formas.find((x) => x.codigo === codigo) : null;
  const tipo = f?.tipo || "credito";
  const caixas = finContas().filter((k) => k.ativo && k.papel !== "historico");
  const naForma = (id) => (f ? f.caixas.includes(id) : false);
  const tiposNovos = Object.entries(cfg.tipos).filter(([v]) => !["dinheiro", "convenio"].includes(v) || v === tipo);
  const semCaixa = TIPOS_SEM_CAIXA.includes(tipo);
  janelaFin(f ? `Editar ${finEsc(f.nome)}` : "Nova forma de pagamento", `
    <div class="form-grade">
      <div class="campo"><label for="fpNome">Nome <span class="obrigatorio">*</span></label><input id="fpNome" class="input" maxlength="60" value="${finEsc(f?.nome || "")}" placeholder="Ex.: Crédito Stone"></div>
      <div class="campo"><label for="fpTipo">Tipo</label><select id="fpTipo" class="input" ${f?.tipoTravado ? "disabled" : ""}>${tiposNovos.map(([v, t]) => `<option value="${v}" ${v === tipo ? "selected" : ""}>${t}</option>`).join("")}</select>
        ${f?.tipoTravado ? `<span class="pequeno fraco">O tipo não muda depois que a forma foi usada.</span>` : ""}</div>
    </div>
    ${tipo === "convenio" ? `<div class="aviso">${icone("info", "ic--sm")}<span>O convênio é controlado em Convênios.</span></div>` : `
    <div class="campo"><span class="rotulo-campo">Onde aparece</span>
      <div class="linha fin-escolhas">${Object.entries(CANAIS_FORMA).map(([v, t]) => `<label class="fin-escolha"><input type="checkbox" data-canal-forma="${v}" ${(f ? f.canais : Object.keys(CANAIS_FORMA)).includes(v) ? "checked" : ""}><span>${t}</span></label>`).join("")}</div>
      <span class="pequeno fraco">Para aparecer no cardápio online, a forma precisa valer também na entrega e no balcão (o pedido do cardápio pode ser entrega ou retirada).</span></div>`}
    ${semCaixa ? "" : `
    <div class="campo"><span class="rotulo-campo">Entra nos caixas</span>
      <div class="linha fin-escolhas">${caixas.map((k) => `<label class="fin-escolha"><input type="checkbox" data-caixa-forma="${k.id}" ${naForma(k.id) ? "checked" : ""}><span>${finEsc(k.nome)}</span></label>`).join("") || `<span class="pequeno suave">Nenhum caixa ativo.</span>`}</div></div>
    <div class="campo"><label for="fpPadrao">Caixa que já vem marcado</label>
      <select id="fpPadrao" class="input"><option value="">Caixa de quem recebe</option>${caixas.map((k) => `<option value="${k.id}" ${f?.caixaPadrao === k.id ? "selected" : ""}>${finEsc(k.nome)}</option>`).join("")}</select></div>`}
    ${["dinheiro", "convenio"].includes(tipo) ? "" : `
    <div class="form-grade">
      <div class="campo"><label for="fpTaxa">Taxa (%)</label><input id="fpTaxa" class="input" inputmode="decimal" placeholder="0" value="${f?.taxaBp ? String(f.taxaBp / 100).replace(".", ",") : ""}"></div>
      <div class="campo"><label for="fpFixa">Taxa fixa por venda</label><div class="campo-moeda"><span>R$</span><input id="fpFixa" class="input" inputmode="decimal" placeholder="0,00" value="${campoCentavos(f?.taxaFixa || 0)}"></div></div>
      <div class="campo"><label for="fpPrazo">Quando o dinheiro chega (dias)</label><input id="fpPrazo" class="input" inputmode="numeric" placeholder="0 = na hora" value="${f?.prazoDias || ""}"></div>
      <div class="campo"><label for="fpPrazoTipo">Contando</label><select id="fpPrazoTipo" class="input"><option value="corridos" ${f?.prazoTipo !== "uteis" ? "selected" : ""}>Dias corridos</option><option value="uteis" ${f?.prazoTipo === "uteis" ? "selected" : ""}>Dias úteis</option></select></div>
    </div>`}
    ${tipo === "convenio" ? "" : `<div class="config-pag"><span>Forma ativa</span><label class="interruptor" title="Forma ativa"><input type="checkbox" id="fpAtiva" aria-label="Forma ativa" ${f ? (f.ativa ? "checked" : "") : "checked"}><span></span></label></div>`}
    <p class="pequeno fraco">A mudança vale para os próximos pagamentos.</p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} ${f ? "Salvar forma" : "Criar forma"}</button>`,
  async (c, erro) => {
    const nome = $("#fpNome", c).value.trim();
    if (!nome) return erro("Informe o nome da forma de pagamento.");
    /* Lote 9c (revisão): o convênio não liga, desliga nem muda de canal aqui (é controlado em Convênios): só o nome */
    const corpo = tipo === "convenio" ? { nome } : {
      nome, ativa: $("#fpAtiva", c).checked,
      canais: $$("[data-canal-forma]", c).filter((x) => x.checked).map((x) => x.dataset.canalForma),
    };
    if (corpo.canais?.includes("online") && !(corpo.canais.includes("entrega") && corpo.canais.includes("balcao"))) return erro("Para aparecer no cardápio online a forma precisa valer também na entrega e na retirada.");
    if (!f?.tipoTravado) corpo.tipo = $("#fpTipo", c).value;
    if ($("#fpPadrao", c)) {
      corpo.caixas = $$("[data-caixa-forma]", c).filter((x) => x.checked).map((x) => Number(x.dataset.caixaForma));
      corpo.caixaPadrao = Number($("#fpPadrao", c).value) || null;
      if (corpo.caixaPadrao && !corpo.caixas.includes(corpo.caixaPadrao)) return erro("O caixa que já vem marcado precisa estar entre os caixas da forma.");
    }
    if ($("#fpTaxa", c)) {
      const bp = bpDeTexto($("#fpTaxa", c).value);
      if (!Number.isFinite(bp)) return erro("Informe a taxa em %, por exemplo 3,19.");
      const fixa = $("#fpFixa", c).value.trim() ? lerCentavos($("#fpFixa", c).value) : 0;
      if (!Number.isFinite(fixa)) return erro("Taxa fixa inválida.");
      const prazo = $("#fpPrazo", c).value.trim() ? Number($("#fpPrazo", c).value) : 0;
      if (!Number.isInteger(prazo)) return erro("Informe o prazo em dias inteiros.");
      Object.assign(corpo, { taxaBp: bp, taxaFixa: fixa, prazoDias: prazo, prazoTipo: $("#fpPrazoTipo", c).value });
    }
    await Fomito.api(f ? "PUT" : "POST", f ? `/financeiro/formas/${encodeURIComponent(f.codigo)}` : "/financeiro/formas", corpo);
    toast(f ? "Forma salva" : `Forma ${nome} criada`, "check");
  }, { largura: 640 });
}

/* ---------- Aba: Serviço da mesa ---------- */
function abaServicoFin() {
  const s = Fomito.config.ler().mesa?.servico || { ativo: false, bp: 1000, modo: "incluso" };
  return `
    <div class="card painel-card fin-servico">
      <h3>Serviço da mesa</h3>
      <div class="config-pag"><span>Cobrar serviço na conta da mesa</span><label class="interruptor" title="Cobrar serviço"><input type="checkbox" id="svAtivo" aria-label="Cobrar serviço" ${s.ativo ? "checked" : ""}><span></span></label></div>
      <span class="pequeno fraco">Ligue só depois de atualizar os celulares dos garçons.</span>
      <div class="form-grade">
        <div class="campo"><label for="svPct">Percentual</label><input id="svPct" class="input" inputmode="decimal" value="${String(s.bp / 100).replace(".", ",")}"></div>
        <div class="campo"><label for="svModo">Na conta</label><select id="svModo" class="input">
          <option value="incluso" ${s.modo !== "opcional" ? "selected" : ""}>Já vem incluído (o garçom pode retirar)</option>
          <option value="opcional" ${s.modo === "opcional" ? "selected" : ""}>Só entra se o garçom incluir</option></select></div>
      </div>
      <button class="btn btn--primario" data-salvar-servico>${icone("check", "ic--sm")} Salvar serviço</button>
    </div>`;
}

/* ---------- Ações (dentro da página Configurações › Caixa) ---------- */
document.addEventListener("click", async (e) => {
  const sec = e.target.closest?.('[data-secao="contas"].secao');
  if (!sec) return;
  const editar = e.target.closest("[data-editar-forma]");
  if (editar) return janelaForma(editar.dataset.editarForma);
  if (e.target.closest("[data-nova-forma]")) return janelaForma(null);
  if (e.target.closest("[data-salvar-servico]")) {
    const bp = bpDeTexto($("#svPct").value);
    if (!Number.isFinite(bp) || bp > 3000) return toast("Informe o percentual do serviço entre 0 e 30, por exemplo 10.", "info");
    try {
      const r = await Fomito.api("PUT", "/config/servico", { ativo: $("#svAtivo").checked, bp, modo: $("#svModo").value });
      if (Fomito.estado?.config) Fomito.estado.config.mesa = { ...(Fomito.estado.config.mesa || {}), servico: r };
      toast(r.ativo ? `Serviço de ${pctDeBp(r.bp)} ligado` : "Serviço da mesa desligado", "check");
      desenharContas();
    } catch (err) { toast(err.message, "info"); }
  }
});
document.addEventListener("change", async (e) => {
  const radio = e.target.closest?.('[data-secao="contas"].secao [data-taxa-modo]');
  if (!radio) return;
  try {
    const r = await Fomito.api("PUT", "/financeiro/taxa-modo", { modo: radio.value });
    if (Fomito.estado?.config) Fomito.estado.config.caixa = { ...(Fomito.estado.config.caixa || {}), taxaModo: r.taxaModo };
    toast(r.taxaModo === "lancar" ? "A taxa será lançada no caixa a cada venda" : "A taxa aparecerá só nos relatórios", "check");
  } catch (err) { toast(err.message, "info"); desenharContas(); }
});
