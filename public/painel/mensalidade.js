/* ==========================================================================
   FOMITO · MENSALIDADE DO FOMITO (15/12)
   --------------------------------------------------------------------------
   O dono do restaurante vê e paga a mensalidade do sistema aqui, sem a equipe Fomito precisar cobrar por mensagem.
     • Campinho "Mensalidade Fomito" logo abaixo da logo do restaurante, no menu, com a situação.
     • Página "Mensalidade do Fomito": a fatura atual, o plano e todas as faturas (pagas e para pagar).
     • O valor só aparece na página da mensalidade e nas janelas abertas a partir dela (pedido do dono, 17/12): a janela
       ao abrir o painel e a faixa do topo ficam à vista da equipe, por isso mostram só o mês e o vencimento.
     • Lembrete: faltando N dias (dias_aviso, 10) para o vencimento ou com a fatura vencida, uma janela ao abrir o painel
       e uma faixa no topo de todas as páginas, até o restaurante informar o pagamento.
     • Pagar: QR Code e código do Pix com o valor já dentro (26/12, na fatura atual e na janela) ou os dados para digitar. "Já paguei": comprovante OBRIGATÓRIO → "Em análise" até a
       equipe Fomito confirmar no controle central (aí vira "Paga"). Recusa volta com o motivo.
   Quem vê: o administrador e quem tem "Ver a mensalidade do Fomito" (mensalidade.ver, 17/12) no perfil. Sem a
   chave do restaurante, nada aparece.
   Conectar (26/12): Configurações › Financeiro, só para o administrador. Cola a chave criada no neorq Controle, o servidor
   testa e o campinho aparece na hora. A chave não volta para a tela.
   As faturas vêm de GET /api/mensalidade (src/mensalidade.js, que busca no controle central).
   A página não tem <section> no index.html (as seções de lá seguem o catálogo de permissões): é criada aqui.
   Protótipo aprovado pelo dono: /mnt/project-files/mensalidade-painel/.
   ========================================================================== */

let mensDados = null; // { ligada, plano, pix, faturas } | null (ainda não carregou)
let mensErro = "";
let mensFiltro = "todas";
let mensAvisoMostrado = false;

const MESES_MENS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const SEMANA_MENS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];
const capMens = (t) => (t ? t[0].toUpperCase() + t.slice(1) : "");
const escMens = (t) => Fomito.esc(t);
const diaMens = (iso) => { const [y, m, d] = String(iso).slice(0, 10).split("-").map(Number); return new Date(y, m - 1, d); };
const hojeMens = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
const diffMens = (a, b) => Math.round((a - b) / 86400000);
const p2 = (n) => String(n).padStart(2, "0");
const dataMens = (dt) => `${p2(dt.getDate())}/${p2(dt.getMonth() + 1)}/${dt.getFullYear()}`;
const curtaMens = (dt) => `${p2(dt.getDate())}/${p2(dt.getMonth() + 1)}`;
const semanaMens = (dt) => `${SEMANA_MENS[dt.getDay()]}, ${dataMens(dt)}`;
const horaMens = (iso) => { const d = new Date(iso); return `${dataMens(d)} às ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
const mesMens = (ref, curto = false) => { const [y, m] = String(ref).split("-").map(Number); return `${capMens(MESES_MENS[m - 1])}${curto ? "/" : " de "}${y}`; };

/** A fatura com o que a tela precisa: a situação em palavras, a cor e os dias que faltam ou que passaram */
function faturaMens(f) {
  const venc = diaMens(f.vencimento);
  const dias = diffMens(venc, hojeMens());
  const x = { ...f, venc, mes: mesMens(f.referencia || f.vencimento.slice(0, 7)), mesCurto: mesMens(f.referencia || f.vencimento.slice(0, 7), true) };
  if (f.situacao === "paga") return { ...x, sit: "Paga", tom: "verde" };
  if (f.situacao === "em_analise") return { ...x, sit: "Em análise", tom: "azul" };
  /* Vencida pela data do aparelho, mesmo que o controle ainda diga "em aberto" (a lista fica guardada alguns minutos) */
  if (f.situacao === "vencida" || dias < 0) return { ...x, sit: "Vencida", tom: "vermelho", atraso: Math.max(1, -dias) };
  return { ...x, sit: "Em aberto", tom: dias <= diasAvisoMens() ? "laranja" : "cinza", faltam: dias };
}
const diasAvisoMens = () => mensDados?.plano?.dias_aviso ?? 10;
const faturasMens = () => (mensDados?.faturas || []).map(faturaMens).sort((a, b) => b.venc - a.venc);
/** A fatura que importa agora: a mais antiga que ainda não está paga */
const pendenteMens = () => faturasMens().filter((f) => f.sit !== "Paga").sort((a, b) => a.venc - b.venc)[0];
const precisaAvisoMens = (f) => !!f && (f.sit === "Vencida" || (f.sit === "Em aberto" && f.faltam <= diasAvisoMens()));
/** O plano foi cancelado no controle da equipe Fomito (17/12) */
const canceladoMens = () => mensDados?.restaurante?.cancelado === true;
const diasTexto = (n) => `${n} ${n === 1 ? "dia" : "dias"}`;
function prazoMens(f) {
  if (f.sit === "Vencida") return `Vencida há ${diasTexto(f.atraso)}`;
  if (f.sit === "Em aberto") return f.faltam === 0 ? "Vence hoje" : f.faltam === 1 ? "Vence amanhã" : `Vence em ${f.faltam} dias`;
  if (f.sit === "Em análise") return "Conferindo o comprovante";
  return f.data_pagamento ? `Paga em ${dataMens(diaMens(f.data_pagamento))}` : "Paga";
}
const tomPrazoMens = (f) => (f.sit === "Vencida" ? "vermelho" : f.tom === "laranja" ? "laranja" : "");
const tagMens = (f) => `<span class="tag tag--${f.tom}">${f.sit}</span>`;

/* Marca do Fomito: quadrado com o F (claro no menu escuro; roxo nos cartões brancos) */
/* Logo do Fomito (16/12, arte do Miguel): chapéu de chef no quadrado branco */
const marcaFomitoMens = (classe = "") => `<img class="marca-fomito ${classe}" src="/compartilhado/img/fomito-simbolo.png" alt="">`;

/* ---------- Dados ---------- */
async function carregarMensalidade({ forcar = false } = {}) {
  try {
    mensDados = await Fomito.api("GET", `/mensalidade${forcar ? "?atualizar=1" : ""}`);
    mensErro = "";
  } catch (err) {
    mensErro = err.message || "Não deu para carregar a mensalidade agora.";
  }
  desenharMensalidade();
}
function desenharMensalidade() {
  renderCampinhoMens();
  renderFaixaMens();
  if (secaoAtual === "mensalidade") renderMensalidade();
}

/* ---------- Campinho no menu (abaixo da logo) ---------- */
function renderCampinhoMens() {
  let b = $("#fomitoConta");
  const mostrar = Fomito.mensalidade.visivel() && mensDados?.ligada;
  if (!mostrar) { b?.remove(); return; }
  if (!b) {
    $("#logo").insertAdjacentHTML("afterend", `<button type="button" class="fomito-conta" id="fomitoConta"></button>`);
    b = $("#fomitoConta");
    b.addEventListener("click", () => abrirSecao("mensalidade"));
  }
  const f = pendenteMens();
  let texto = "Em dia", tom = "verde";
  if (mensErro && !mensDados?.faturas) { texto = "Abrir"; tom = "roxo"; }
  else if (canceladoMens()) { texto = f?.sit === "Vencida" ? "Cancelado · com vencida" : "Cancelado"; tom = f?.sit === "Vencida" ? "vermelho" : "cinza"; }
  else if (f?.sit === "Em análise") { texto = "Em análise"; tom = "azul"; }
  else if (f?.sit === "Vencida") { texto = prazoMens(f); tom = "vermelho"; }
  else if (f && f.faltam <= diasAvisoMens()) { texto = prazoMens(f); tom = "laranja"; }
  else if (f) { texto = `Vence ${curtaMens(f.venc)}`; tom = "roxo"; }
  b.dataset.tom = tom;
  b.classList.toggle("ativo", secaoAtual === "mensalidade");
  b.title = `Mensalidade do Fomito: ${texto}`;
  b.setAttribute("aria-label", `Mensalidade do Fomito: ${texto}`);
  b.innerHTML = `${marcaFomitoMens("fomito-conta__marca")}
    <span class="fomito-conta__textos"><span class="fomito-conta__nome">Mensalidade Fomito</span><span class="fomito-conta__status">${escMens(texto)}</span></span>
    ${icone("seta")}`;
}

/* ---------- Faixa no topo de todas as páginas (menos a própria Mensalidade) ---------- */
function renderFaixaMens() {
  const lugar = $("#avisoMensalidade");
  if (!lugar) return;
  const f = Fomito.mensalidade.visivel() && mensDados?.ligada ? pendenteMens() : null;
  if (!precisaAvisoMens(f) || secaoAtual === "mensalidade") { lugar.innerHTML = ""; return; }
  const vencida = f.sit === "Vencida";
  const titulo = vencida ? `Sua mensalidade do Fomito está vencida há ${diasTexto(f.atraso)}`
    : f.faltam === 0 ? "Sua mensalidade do Fomito vence hoje" : `Sua mensalidade do Fomito vence em ${diasTexto(f.faltam)}`;
  lugar.innerHTML = `<div class="aviso-turno ${vencida ? "aviso-turno--perigo" : "aviso-turno--mens"}" role="status">
    <span class="aviso-turno__icone">${icone(vencida ? "info" : "sino")}</span>
    <div class="aviso-turno__texto"><b>${titulo}</b><span>Fatura de ${f.mes} · vencimento ${semanaMens(f.venc)}${f.recusa_motivo ? ` · o comprovante anterior não foi aceito: ${escMens(f.recusa_motivo)}` : ""}</span></div>
    <div class="aviso-turno__acoes"><button class="btn btn--sm ${vencida ? "btn--perigo" : "btn--primario"}" data-mens-ir-pagar="${f.id}">Pagar agora</button><button class="btn btn--sm btn--contorno" data-mens-abrir>Ver mensalidade</button></div>
  </div>`;
}

/* ---------- Página ---------- */
function secaoMens() {
  let s = $('section[data-secao="mensalidade"]');
  if (!s) {
    s = document.createElement("section");
    s.className = "secao";
    s.dataset.secao = "mensalidade";
    s.hidden = secaoAtual !== "mensalidade";
    $(".principal").appendChild(s);
  }
  return s;
}
function renderMensalidade() {
  const s = secaoMens();
  renderFaixaMens();
  renderCampinhoMens();
  if (!mensDados) {
    s.innerHTML = mensErro
      ? `<div class="card painel-card"><p>${icone("info", "ic--sm")} ${escMens(mensErro)}</p><button class="btn btn--contorno" data-mens-atualizar>Tentar de novo</button></div>`
      : `<div class="card painel-card"><p class="fraco">Carregando a mensalidade…</p></div>`;
    if (!mensErro) carregarMensalidade();
    return;
  }
  if (!mensDados.ligada) { s.innerHTML = `<div class="card painel-card"><p class="fraco">A mensalidade não está ligada neste sistema.</p></div>`; return; }

  const plano = mensDados.plano, pix = mensDados.pix;
  const lista = faturasMens();
  const f = pendenteMens();
  const avisoErro = mensErro ? `<div class="aviso" style="margin-bottom:18px">${icone("info", "ic--sm")}<span>${escMens(mensErro)} Mostrando a última lista carregada.</span></div>` : "";

  let atual;
  if (f) {
    const analise = f.sit === "Em análise";
    const passos = [
      f.pix ? "Leia o <b>QR Code</b> no app do seu banco e confirme o Pix" : `Clique em <b>Pagar</b> e faça o Pix${pix.nome ? ` para ${escMens(pix.nome)}` : ""}`,
      "Clique em <b>Já paguei</b> e anexe o comprovante",
      "A equipe Fomito confere e a fatura fica <b>Paga</b>",
    ];
    atual = `<section class="card painel-card mens-atual" aria-label="Fatura atual">
      <div class="mens-atual__topo">
        <div><div class="mens-atual__rotulo">Fatura atual${f.numero ? ` · ${escMens(f.numero)}` : ""}</div><div class="mens-atual__mes">${f.mes}</div></div>
        ${tagMens(f)}
      </div>
      <div class="${f.pix ? "mens-atual__corpo" : "mens-atual__simples"}"><div>
      <div class="mens-atual__numeros">
        <div><span>Valor</span><strong class="grande">${moeda(f.valor)}</strong></div>
        <div><span>Vencimento</span><strong>${capMens(semanaMens(f.venc))}</strong></div>
        ${analise
          ? `<div><span>Pagamento informado</span><strong>${f.data_pagamento ? dataMens(diaMens(f.data_pagamento)) : "—"}</strong></div>`
          : `<div><span>Prazo</span><strong class="mens-prazo mens-prazo--${tomPrazoMens(f) || "x"}">${prazoMens(f)}</strong></div>`}
      </div>
      ${f.recusa_motivo && !analise ? `<div class="mens-caixa mens-caixa--vermelho">${icone("info")}<div><b>O comprovante anterior não foi aceito</b>Motivo: ${escMens(f.recusa_motivo)}. Faça o pagamento (se ainda não fez) e envie o comprovante de novo.</div></div>` : ""}
      ${analise ? `<div class="mens-caixa mens-caixa--azul">${icone("relogio")}<div><b>Recebemos seu comprovante</b>Estamos conferindo o pagamento. Assim que a equipe Fomito confirmar, esta fatura aparece como Paga.${f.enviado_em ? ` Enviado em ${horaMens(f.enviado_em)}.` : ""}</div></div>` : ""}
      <ol class="mens-passos">${passos.map((p, i) => `<li class="${analise ? (i < 2 ? "feito" : "agora") : i === 0 ? "agora" : ""}"><span>${p}</span></li>`).join("")}</ol>
      <div class="mens-atual__acoes">
        ${analise
          ? (f.comprovante ? `<button class="btn btn--contorno" data-mens-comprovante="${f.id}">${icone("clipe", "ic--sm")} Ver comprovante enviado</button>` : "")
          : `${f.pix ? copiarPixMens(f) : `<button class="btn btn--primario" data-mens-pagar="${f.id}">${icone("pix", "ic--sm")} Pagar</button>`}<button class="btn btn--contorno" data-mens-paguei="${f.id}">${icone("clipe", "ic--sm")} Já paguei</button>`}
      </div>
      </div>${f.pix ? `<figure class="mens-qr">${qrMens(f)}<figcaption>Pix de <b>${moeda(f.valor)}</b>${pix.nome ? `<br>para ${escMens(pix.nome)}` : ""}</figcaption></figure>` : ""}</div>
    </section>`;
  } else if (canceladoMens()) {
    atual = `<section class="card painel-card mens-atual" aria-label="Fatura atual">
      <div class="mens-atual__topo"><div><div class="mens-atual__rotulo">Plano do Fomito</div><div class="mens-atual__mes">Plano cancelado</div></div><span class="tag tag--cinza">Cancelado</span></div>
      <div class="mens-caixa mens-caixa--cinza">${icone("info")}<div><b>O seu plano do Fomito foi cancelado${mensDados.restaurante.cancelado_em ? ` em ${dataMens(new Date(mensDados.restaurante.cancelado_em))}` : ""}.</b>Não há mensalidade para pagar e não vão aparecer faturas novas. Para voltar a usar, fale com a equipe Fomito.</div></div>
    </section>`;
  } else {
    atual = `<section class="card painel-card mens-atual" aria-label="Fatura atual">
      <div class="mens-atual__topo"><div><div class="mens-atual__rotulo">Fatura atual</div><div class="mens-atual__mes">Tudo em dia</div></div><span class="tag tag--verde">Em dia</span></div>
      <div class="mens-caixa mens-caixa--verde">${icone("check")}<div><b>Obrigado! Nenhuma mensalidade para pagar agora.</b>A próxima fatura aparece aqui ${plano.dias_fatura} dias antes do vencimento (todo dia ${plano.dia_vencimento}).</div></div>
    </section>`;
  }

  const planoHtml = `<section class="card painel-card mens-plano" aria-label="Seu plano">
    <div class="mens-marca">${marcaFomitoMens()}<div><b>${escMens(plano.nome)}</b><div class="fraco">Sistema de pedidos, mesas e caixa</div></div></div>
    ${canceladoMens() ? `<div class="mens-plano__valor">Cancelado</div>` : `<div class="mens-plano__valor">${moeda(plano.valor)} <small>por mês</small></div>`}
    ${plano.promocao && !canceladoMens() ? `<div class="mens-promo" role="note"><span class="mens-promo__selo">${icone("estrela", "ic--sm")} Preço promocional</span><div class="mens-promo__texto"><b>Promoção até ${mesMens(plano.promocao.ate)}.</b> <span>Depois, ${moeda(plano.promocao.valor_depois)} por mês.</span></div></div>` : ""}
    <dl>
      <div><dt>Vencimento</dt><dd>Todo dia ${plano.dia_vencimento}</dd></div>
      <div><dt>A fatura aparece</dt><dd>${plano.dias_fatura} dias antes</dd></div>
      <div><dt>Lembrete no painel</dt><dd>${plano.dias_aviso} dias antes</dd></div>
      <div><dt>Como pagar</dt><dd>Pix</dd></div>
      ${plano.cliente_desde ? `<div><dt>Cliente desde</dt><dd>${mesMens(plano.cliente_desde)}</dd></div>` : ""}
    </dl>
  </section>`;

  const conta = { todas: lista.length, abertas: lista.filter((x) => x.sit !== "Paga").length, pagas: lista.filter((x) => x.sit === "Paga").length };
  const visiveis = lista.filter((x) => mensFiltro === "todas" || (mensFiltro === "pagas" ? x.sit === "Paga" : x.sit !== "Paga"));
  const chip = (k, t) => `<button type="button" class="chip-forma ${mensFiltro === k ? "ativo" : ""}" aria-pressed="${mensFiltro === k}" data-mens-filtro="${k}">${t} <span class="chip-forma__n">${conta[k]}</span></button>`;
  const linhas = visiveis.map((x) => `<tr>
      <td class="mes"><b>${x.mes}</b></td>
      <td class="fraco">${escMens(x.numero)}</td>
      <td>${dataMens(x.venc)}</td>
      <td>${moeda(x.valor)}</td>
      <td>${tagMens(x)}${x.sit === "Em aberto" || x.sit === "Vencida" ? ` <span class="mens-prazo mens-prazo--${tomPrazoMens(x) || "x"} mens-prazo--linha">${prazoMens(x)}</span>` : ""}</td>
      <td>${x.sit === "Paga" && x.data_pagamento ? dataMens(diaMens(x.data_pagamento)) : '<span class="fraco">—</span>'}</td>
      <td class="dir"><span class="mens-acoes">${
        x.sit === "Paga" || x.sit === "Em análise"
          ? (x.comprovante ? `<button class="btn btn--sm btn--contorno" data-mens-comprovante="${x.id}">${icone("clipe", "ic--sm")} Comprovante</button>` : "")
          : `<button class="btn btn--sm btn--primario" data-mens-pagar="${x.id}">${icone("pix", "ic--sm")} Pagar</button><button class="btn btn--sm btn--contorno" data-mens-paguei="${x.id}">Já paguei</button>`
      }</span></td>
    </tr>`).join("");

  s.innerHTML = `${avisoErro}
    <div class="mens-grade">${atual}${planoHtml}</div>
    <section class="card painel-card mens-lista" aria-label="Faturas">
      <div class="mens-lista__topo"><h3>Faturas</h3><div class="filtros-forma" role="group" aria-label="Filtrar faturas">${chip("todas", "Todas")}${chip("abertas", "Para pagar")}${chip("pagas", "Pagas")}</div></div>
      <div class="tabela-rolagem"><table class="tabela">
        <thead><tr><th>Mês</th><th>Número</th><th>Vencimento</th><th>Valor</th><th>Situação</th><th>Pago em</th><th class="dir">Ações</th></tr></thead>
        <tbody>${linhas || `<tr><td colspan="7" class="fraco" style="text-align:center;padding:24px">Nenhuma fatura aqui.</td></tr>`}</tbody>
      </table></div>
      <p class="fraco mens-rodape">Dúvidas sobre a mensalidade? Fale com a equipe Fomito.</p>
    </section>`;
}

/* ---------- Janelas ---------- */
function janelaMens(html, { largura = 520, classe = "" } = {}) {
  $$(".sobreposicao[data-mens]").forEach((c) => c.remove());
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.dataset.mens = "";
  camada.innerHTML = `<div class="folha dialogo__folha ${classe}" role="dialog" aria-modal="true" style="--largura:${largura}px">${html}</div>`;
  camada.addEventListener("mousedown", (e) => { if (e.target === camada) camada.remove(); });
  document.body.appendChild(camada);
  setTimeout(() => (camada.querySelector("[data-foco]") || camada.querySelector("button"))?.focus(), 30);
  return camada;
}
const fecharJanelaMens = () => $$(".sobreposicao[data-mens]").forEach((c) => c.remove());
const topoMens = (titulo) => `<div class="folha__topo"><h2>${titulo}</h2><button class="btn-icone" data-mens-fechar aria-label="Fechar">${icone("fechar")}</button></div>`;
const etapasMens = (n) => `<div class="etapas-pag"><span data-n="1" class="${n === 1 ? "ativa" : "feita"}">Fazer o Pix</span><i></i><span data-n="2" class="${n === 2 ? "ativa" : ""}">Enviar o comprovante</span><i></i><span data-n="3">Equipe Fomito confere</span></div>`;
const faturaDoId = (id) => faturasMens().find((x) => String(x.id) === String(id));

/* QR Code e código do Pix (26/12): vêm prontos do servidor, com o valor da fatura */
const qrMens = (f) => `<img class="mens-qr__img" src="${escMens(f.pix.qr)}" alt="QR Code do Pix de ${moeda(f.valor)}">`;
const copiarPixMens = (f) => `<button class="btn btn--primario" data-foco data-mens-copiar="${escMens(f.pix.codigo)}" data-mens-copiar-nome="Código Pix">${icone("copiar", "ic--sm")} Copiar código Pix</button>`;

/* Passo 1: os dados do Pix */
function janelaPagarMens(id) {
  const f = faturaDoId(id);
  if (!f) return;
  const pix = mensDados.pix;
  janelaMens(`${topoMens(`Pagar mensalidade · ${f.mesCurto}`)}
    ${etapasMens(1)}
    <div class="pix">
      ${f.pix
        ? `<div class="pix__linha pix__qr">${qrMens(f)}<div><b>Leia o QR Code</b><span>No app do seu banco: Pix › Ler QR Code. O valor já vem preenchido.</span><span>Está no celular? Copie o código e use Pix › Copia e cola.</span>${copiarPixMens(f)}</div></div>`
        : `<div class="pix__linha"><div class="pix__cab"><span class="pix__logo">${icone("pix")}</span><div><b style="font-size:15px">Pague por Pix</b><span>No app do seu banco: Pix › Pagar com chave</span></div></div></div>`}
      <div class="pix__linha"><div><span>Chave Pix${pix.tipo ? ` (${escMens(pix.tipo.toLowerCase())})` : ""}</span><b>${escMens(pix.chave) || "—"}</b></div>${pix.chave ? `<button class="btn btn--sm btn--contorno" data-mens-copiar="${escMens(pix.chave)}" data-mens-copiar-nome="Chave Pix">${icone("copiar", "ic--sm")} Copiar</button>` : ""}</div>
      <div class="pix__linha"><div><span>Nome da conta</span><b>${escMens(pix.nome) || "—"}</b></div></div>
      <div class="pix__linha pix__linha--valor"><div><span>Valor a pagar</span><b>${moeda(f.valor)}</b></div><button class="btn btn--sm btn--contorno" data-mens-copiar="${f.valor.toFixed(2).replace(".", ",")}" data-mens-copiar-nome="Valor">${icone("copiar", "ic--sm")} Copiar</button></div>
      <div class="pix__linha"><div><span>Referente a</span><b style="font-size:14px">Mensalidade de ${f.mes} · vence ${semanaMens(f.venc)}</b></div></div>
    </div>
    ${pix.nome ? `<div class="aviso">${icone("info", "ic--sm")}<span>Confira se o nome que aparece no seu banco é <b>${escMens(pix.nome)}</b> antes de confirmar o Pix.</span></div>` : ""}
    <div class="dialogo__acoes"><button class="btn btn--contorno" data-mens-fechar>Pagar depois</button><button class="btn btn--primario" ${f.pix ? "" : "data-foco"} data-mens-paguei="${f.id}">${icone("check", "ic--sm")} Já paguei</button></div>`);
}

/* Passo 2: o comprovante (obrigatório) */
function janelaPagueiMens(id) {
  const f = faturaDoId(id);
  if (!f || f.sit === "Paga" || f.sit === "Em análise") return;
  const hoje = hojeMens();
  const hojeIso = `${hoje.getFullYear()}-${p2(hoje.getMonth() + 1)}-${p2(hoje.getDate())}`;
  let anexo = null; // { dados (data URL), nome, pdf, tamanho }
  let lendo = false;
  const c = janelaMens(`${topoMens(`Já paguei · ${f.mesCurto}`)}
    ${etapasMens(2)}
    <p class="dialogo__texto" style="margin:0">Anexe o comprovante do Pix de <b>${moeda(f.valor)}</b>. Sem o comprovante não dá para confirmar.</p>
    <div data-mens-anexo></div>
    <div class="mens-campos">
      <div class="campo"><label for="mensData">Data do pagamento</label><input id="mensData" class="input" type="date" value="${hojeIso}" max="${hojeIso}"></div>
      <div class="campo"><label for="mensObs">Observação <span class="fraco">(opcional)</span></label><input id="mensObs" class="input" maxlength="200" placeholder="Ex.: paguei pela conta da loja"></div>
    </div>
    <p class="form-erro" id="mensErro" hidden></p>
    <div class="aviso">${icone("relogio", "ic--sm")}<span>Depois de confirmar, a fatura fica <b>Em análise</b> até a equipe Fomito conferir o comprovante. Depois ela aparece como <b>Paga</b>.</span></div>
    <div class="dialogo__acoes"><button class="btn btn--contorno" data-mens-pagar="${f.id}">Voltar ao Pix</button><button class="btn btn--primario" id="mensConfirmar">${icone("enviar", "ic--sm")} Confirmar pagamento</button></div>`, { largura: 540 });

  const erro = (t) => { const e = $("#mensErro", c); e.textContent = t; e.hidden = !t; $(".envio", c)?.classList.toggle("envio--erro", !!t); };
  const desenhar = () => {
    const lugar = $("[data-mens-anexo]", c);
    if (!anexo) {
      lugar.innerHTML = `<label class="envio"><input type="file" accept="image/*,application/pdf" aria-label="Anexar comprovante" data-mens-arquivo>
        <span class="envio__icone">${icone("clipe")}</span>
        <span class="envio__texto"><b>${lendo ? "Lendo o arquivo…" : `Anexar comprovante <span class="obrigatorio">*</span>`}</b>Foto ou print do Pix, ou o PDF do banco. Pode arrastar o arquivo para cá.</span></label>`;
      const envio = $(".envio", c);
      envio.addEventListener("dragover", (e) => { e.preventDefault(); envio.classList.add("arrastando"); });
      envio.addEventListener("dragleave", () => envio.classList.remove("arrastando"));
      envio.addEventListener("drop", (e) => { e.preventDefault(); envio.classList.remove("arrastando"); if (e.dataTransfer.files[0]) ler(e.dataTransfer.files[0]); });
      $("[data-mens-arquivo]", c).addEventListener("change", (e) => e.target.files[0] && ler(e.target.files[0]));
    } else {
      const previa = anexo.pdf ? `<span class="anexo__previa">${icone("nota")}</span>` : `<img class="anexo__previa" src="${anexo.dados}" alt="">`;
      lugar.innerHTML = `<div class="anexo">${previa}<div class="anexo__texto"><b>${escMens(anexo.nome)}</b><span>${anexo.tamanho} · comprovante anexado</span></div><button type="button" class="btn btn--sm btn--perigo-texto" data-mens-trocar>Trocar</button></div>`;
      $("[data-mens-trocar]", c).addEventListener("click", () => { anexo = null; desenhar(); });
    }
  };
  const ler = async (arquivo) => {
    erro("");
    lendo = true; desenhar();
    try {
      if (arquivo.type === "application/pdf") {
        if (arquivo.size > 5 * 1024 * 1024) throw new Error("O PDF passou de 5 MB. Envie uma foto ou print do comprovante.");
        const dados = await new Promise((ok, falha) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => falha(new Error("Não foi possível ler o PDF.")); r.readAsDataURL(arquivo); });
        anexo = { dados, nome: arquivo.name, pdf: true };
      } else if (arquivo.type.startsWith("image/")) {
        const dados = await Fomito.lerImagem(arquivo, 1600);
        anexo = { dados, nome: arquivo.name.replace(/\.[^.]+$/, "") + (dados.startsWith("data:image/png") ? ".png" : ".jpg"), pdf: false };
      } else throw new Error("Envie uma foto (ou print) ou um PDF do comprovante.");
      const bytes = Math.round((anexo.dados.length - anexo.dados.indexOf(",") - 1) * 0.75);
      anexo.tamanho = bytes > 1048576 ? `${(bytes / 1048576).toFixed(1).replace(".", ",")} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
    } catch (err) { anexo = null; erro(err.message); }
    lendo = false; desenhar();
    if (!anexo) erro($("#mensErro", c).textContent);
  };
  desenhar();

  $("#mensConfirmar", c).addEventListener("click", async () => {
    if (lendo) return erro("Aguarde o arquivo terminar de carregar.");
    if (!anexo) return erro("Anexe o comprovante do pagamento para confirmar.");
    const data = $("#mensData", c).value;
    if (!data) return erro("Informe a data do pagamento.");
    try {
      await Fomito.api("POST", `/mensalidade/faturas/${f.id}/comprovante`, { arquivo: anexo.dados, nome: anexo.nome, data_pagamento: data, observacao: $("#mensObs", c).value.trim() });
    } catch (err) { return erro(err.message); }
    fecharJanelaMens();
    toast("Comprovante enviado. Seu pagamento está em análise", "check");
    await carregarMensalidade({ forcar: true });
  });
}

function janelaComprovanteMens(id) {
  const f = faturaDoId(id);
  if (!f) return;
  const url = `/api/mensalidade/faturas/${f.id}/comprovante`;
  const pdf = f.comprovante?.tipo === "application/pdf";
  janelaMens(`${topoMens(`Comprovante · ${f.mesCurto}`)}
    ${pdf
      ? `<div class="anexo"><span class="anexo__previa">${icone("nota")}</span><div class="anexo__texto"><b>${escMens(f.comprovante?.nome)}</b><span><a class="link" href="${url}" target="_blank" rel="noopener">Abrir o PDF</a></span></div></div>`
      : `<a href="${url}" target="_blank" rel="noopener" title="Abrir em outra guia"><img class="comprovante-grande" src="${url}" alt="Comprovante de ${f.mes}"></a>`}
    <div class="mens-plano"><dl>
      <div><dt>Situação</dt><dd>${tagMens(f)}</dd></div>
      <div><dt>Valor</dt><dd>${moeda(f.valor)}</dd></div>
      <div><dt>Data do pagamento</dt><dd>${f.data_pagamento ? dataMens(diaMens(f.data_pagamento)) : "—"}</dd></div>
      <div><dt>Enviado em</dt><dd>${f.enviado_em ? horaMens(f.enviado_em) : "—"}</dd></div>
      ${f.observacao ? `<div><dt>Observação</dt><dd>${escMens(f.observacao)}</dd></div>` : ""}
      ${f.confirmado_em ? `<div><dt>Confirmado pela equipe Fomito</dt><dd>${horaMens(f.confirmado_em)}</dd></div>` : ""}
    </dl></div>
    <div class="dialogo__acoes"><button class="btn btn--primario" data-mens-fechar data-foco>Fechar</button></div>`, { largura: 480 });
}

/* Janela ao abrir o painel (uma vez por abertura): faltando dias_aviso dias ou vencida, até informar o pagamento */
function avisoEntradaMens() {
  if (mensAvisoMostrado || !Fomito.mensalidade.visivel() || !mensDados?.ligada) return;
  const f = pendenteMens();
  if (!precisaAvisoMens(f)) return;
  mensAvisoMostrado = true;
  const vencida = f.sit === "Vencida";
  const titulo = vencida ? `Sua mensalidade está vencida há ${diasTexto(f.atraso)}` : f.faltam === 0 ? "Sua mensalidade vence hoje" : `Sua mensalidade vence em ${diasTexto(f.faltam)}`;
  janelaMens(`
    <span class="aviso-entrada__icone">${icone(vencida ? "info" : "sino")}</span>
    <h2>${titulo}</h2>
    <p>${vencida ? `Para não esquecer: a mensalidade do Fomito de ${f.mes} ainda não consta como paga. Se você já pagou, é só enviar o comprovante.` : `Um lembrete do Fomito: a mensalidade de ${f.mes} já está disponível para pagamento.`}</p>
    ${f.recusa_motivo ? `<div class="mens-caixa mens-caixa--vermelho" style="text-align:left;width:100%">${icone("info")}<div><b>O comprovante anterior não foi aceito</b>Motivo: ${escMens(f.recusa_motivo)}</div></div>` : ""}
    <div class="aviso-entrada__resumo"><div>Vencimento<b>${dataMens(f.venc)}</b></div><div>Fatura<b>${f.mesCurto}</b></div></div>
    <div class="dialogo__acoes"><button class="btn btn--contorno" data-mens-fechar>Lembrar depois</button><button class="btn btn--contorno" data-mens-ir-paguei="${f.id}">Já paguei</button><button class="btn ${vencida ? "btn--perigo" : "btn--primario"}" data-foco data-mens-ir-pagar="${f.id}">${icone("pix", "ic--sm")} Pagar agora</button></div>`,
    { largura: 470, classe: `aviso-entrada ${vencida ? "aviso-entrada--vencida" : ""}` });
}

/* ---------- Cliques ---------- */
document.addEventListener("click", async (e) => {
  const b = (sel) => e.target.closest(sel);
  let el;
  if (b("[data-mens-fechar]")) return fecharJanelaMens();
  if (b("[data-mens-abrir]")) { fecharJanelaMens(); return abrirSecao("mensalidade"); }
  /* Da faixa e do lembrete: primeiro abre a página da mensalidade (o valor só aparece lá) e a janela vem por cima */
  if ((el = b("[data-mens-ir-pagar]"))) { fecharJanelaMens(); abrirSecao("mensalidade"); return janelaPagarMens(el.dataset.mensIrPagar); }
  if ((el = b("[data-mens-ir-paguei]"))) { fecharJanelaMens(); abrirSecao("mensalidade"); return janelaPagueiMens(el.dataset.mensIrPaguei); }
  if ((el = b("[data-mens-pagar]"))) return janelaPagarMens(el.dataset.mensPagar);
  if ((el = b("[data-mens-paguei]"))) return janelaPagueiMens(el.dataset.mensPaguei);
  if ((el = b("[data-mens-comprovante]"))) return janelaComprovanteMens(el.dataset.mensComprovante);
  if ((el = b("[data-mens-filtro]"))) { mensFiltro = el.dataset.mensFiltro; return renderMensalidade(); }
  if (b("[data-mens-atualizar]")) { mensErro = ""; mensDados = null; return renderMensalidade(); }
  if ((el = b("[data-mens-copiar]"))) {
    try { await navigator.clipboard.writeText(el.dataset.mensCopiar); toast(`${el.dataset.mensCopiarNome} copiado`, "check"); }
    catch { toast(`${el.dataset.mensCopiarNome}: ${el.dataset.mensCopiar}`, "info"); }
  }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $(".sobreposicao[data-mens]")) fecharJanelaMens(); });

/* ---------- Configurações › Financeiro: conectar (só o administrador) ---------- */
let conexaoMens = null; // { conectada, origem, fim, nome, em, erro } | null (carregando)
const conectarMens = { chave: "", erro: "", trocando: false, enviando: false };
function abaConectarMens() {
  const c = conexaoMens;
  if (!c) return `<div class="card painel-card mens-conectar"><p class="suave">${conectarMens.erro ? `${escMens(conectarMens.erro)} <button class="btn btn--contorno btn--sm" data-mens-conexao>Tentar de novo</button>` : "Carregando..."}</p></div>`;
  const campo = () => `
    <form class="campo" id="mensConectar" novalidate>
      <label for="mensChave">Chave do restaurante</label>
      <div class="busca-tel-painel">
        <input id="mensChave" class="input num" value="${escMens(conectarMens.chave)}" placeholder="fmt_..." maxlength="80" autocomplete="off" autocapitalize="none" spellcheck="false" ${conectarMens.erro ? 'aria-invalid="true" aria-describedby="mensChaveErro"' : ""}>
        <button class="btn btn--primario" ${conectarMens.enviando ? "disabled" : ""}>${conectarMens.enviando ? "Testando..." : "Conectar"}</button>
      </div>
      ${conectarMens.erro ? `<p class="mens-conectar__erro" id="mensChaveErro" role="alert">${escMens(conectarMens.erro)}</p>` : ""}
    </form>`;
  const topo = (tag, tom) => `<div class="painel-card__topo"><h3>Conectar financeiro</h3><span class="tag tag--${tom}">${tag}</span></div>`;
  if (!c.conectada) return `
    <div class="card painel-card mens-conectar">
      ${topo("Não conectado", "cinza")}
      <p class="suave">Liga este sistema ao neorq Controle, para a mensalidade do Fomito aparecer no menu.</p>
      <ol class="mens-passos">
        <li><span>No neorq Controle, <b>cadastre o restaurante</b> em Clientes.</span></li>
        <li><span><b>Copie a chave</b> que aparece ao terminar. Ela só aparece uma vez.</span></li>
        <li><span><b>Cole aqui</b> e toque em Conectar.</span></li>
      </ol>
      ${campo()}
    </div>`;
  return `
    <div class="card painel-card mens-conectar">
      ${c.erro ? topo("Precisa de atenção", "laranja") : topo("Conectado", "verde")}
      ${c.erro
        ? `<p class="mens-conectar__erro">${escMens(c.erro)}</p>`
        : `<div class="whats-conectado">${icone("check")}<div class="flex-1"><b>${escMens(c.nome || "Restaurante conectado")}</b><div class="pequeno suave">${c.em ? `Conectado em ${horaMens(c.em)}` : "Conectado pelo servidor"} · chave final ${escMens(c.fim)}</div></div></div>
           <p class="suave">A mensalidade já aparece no menu, abaixo da logo.</p>`}
      ${c.origem === "servidor" ? "" : conectarMens.trocando || c.erro ? campo() : `<div><button class="btn btn--contorno btn--sm" data-mens-trocar title="Use quando gerar uma chave nova no neorq Controle">Trocar a chave</button></div>`}
    </div>`;
}
/* Redesenha só se a aba ainda está aberta */
const redesenharConectarMens = () => { if (secaoAtual === "configuracoes" && abaConfig === "financeiro") renderConfiguracoes(); };
async function carregarConexaoMens() {
  Object.assign(conectarMens, { chave: "", erro: "", trocando: false });
  try { conexaoMens = await Fomito.api("GET", "/mensalidade/conexao"); } catch (err) { conexaoMens = null; conectarMens.erro = err.message; }
  redesenharConectarMens();
}
document.addEventListener("input", (e) => { if (e.target.id === "mensChave") conectarMens.chave = e.target.value; });
document.addEventListener("click", (e) => {
  if (e.target.closest?.("[data-mens-conexao]")) return carregarConexaoMens();
  if (e.target.closest?.("[data-mens-trocar]")) { conectarMens.trocando = true; redesenharConectarMens(); $("#mensChave")?.focus(); }
});
document.addEventListener("submit", async (e) => {
  if (e.target.id !== "mensConectar") return;
  e.preventDefault();
  if (conectarMens.enviando) return;
  Object.assign(conectarMens, { enviando: true, erro: "" });
  redesenharConectarMens();
  try {
    conexaoMens = await Fomito.api("POST", "/mensalidade/conexao", { chave: conectarMens.chave.trim() });
    Object.assign(conectarMens, { chave: "", trocando: false });
    toast("Financeiro conectado. A mensalidade já aparece no menu.", "check");
    carregarMensalidade({ forcar: true });
  } catch (err) { conectarMens.erro = err.message; }
  conectarMens.enviando = false;
  redesenharConectarMens();
  if (conectarMens.erro) $("#mensChave")?.focus();
});

/* ---------- Início (chamado pelo painel.js depois de abrir a primeira página) ---------- */
let mensIniciada = false;
async function iniciarMens() {
  mensIniciada = true;
  secaoMens();
  await carregarMensalidade();
  avisoEntradaMens();
}
Fomito.mensalidade = {
  /** Com a permissão (o administrador sempre tem) e só quando o servidor tem o controle ligado (antes de carregar, deixa
      abrir para mostrar "carregando") */
  visivel: () => pode("mensalidade.ver") && mensDados?.ligada !== false,
  async iniciar() {
    /* A permissão pode mudar com o painel aberto (o administrador mexeu no perfil): some ou aparece na hora */
    let podia = pode("mensalidade.ver");
    document.addEventListener("fomito:estado", () => {
      const agora = pode("mensalidade.ver");
      if (agora === podia) return;
      podia = agora;
      if (!agora) { fecharJanelaMens(); renderCampinhoMens(); renderFaixaMens(); return; }
      if (!mensIniciada) iniciarMens(); else desenharMensalidade();
    });
    /* De 30 em 30 minutos pergunta de novo (o painel fica aberto o dia todo; a confirmação da equipe aparece sozinha) */
    setInterval(() => { if (pode("mensalidade.ver")) carregarMensalidade({ forcar: true }); }, 30 * 60 * 1000);
    if (pode("mensalidade.ver")) await iniciarMens();
  },
  aoTrocarDePagina: () => { renderFaixaMens(); renderCampinhoMens(); },
};
