/* ==========================================================================
   FOMITO · PAINEL DA LANCHONETE
   --------------------------------------------------------------------------
   Organização:
     1. Dados do painel (vêm do servidor em Fomito.estado)
     2. Navegação do menu
     3. Visão geral (dashboard)
     4. Pedidos em tempo real (quadro)
     5. Comandas → comandas.js · Caixa → caixa.js
     6. Cardápio, Clientes, detalhe e lançamento de pedido → arquivos próprios
        (cardapio.js · clientes.js · pedido.js, carregados antes deste)
     7. Equipe (usuários garçom)
     8. Configurações (marca, WhatsApp, impressão e som)
     9. Início
   ========================================================================== */

const { dados, moeda, icone, $, $$, toast, sessao, alertas } = Fomito;

/* No painel entram o administrador (tudo) e o atendente (a operação do dia).
   Garçom, motoboy ou visitante voltam ao Portal. */
const usuarioLogado = sessao.exigir("admin", "atendente");
const ehAdmin = usuarioLogado.perfil === "admin";
/* O atendente cuida dos pedidos, das comandas, do caixa e dos clientes.
   Não vê a Visão geral (faturamento), o Cardápio e as Configurações, e só olha a Equipe. */
const SECOES_ATENDENTE = ["pedidos", "comandas", "frente", "caixa", "movimentacoes", "fechamentos", "estoque", "clientes", "avaliacoes", "convenios", "equipe"];
const podeVer = (secao) => (secao !== "estoque" || estoqueLigado()) && (ehAdmin || SECOES_ATENDENTE.includes(secao));
const iniciais = (nome) => nome.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();

/* ---------- 1. DADOS ----------
   Os números da Visão geral vêm prontos do servidor (Fomito.estado.relatorio). */
const relatorio = () => Fomito.estado.relatorio || { hoje: {}, ontem: {}, semana: [], categorias: [], entrega: 0, local: 0, maisVendidos: [] };

/* Pedidos de entrega e balcão: ficam em compartilhado/js/pedidos.js, os mesmos
   que o cliente acompanha e o motoboy entrega. Os das mesas vêm das comandas.
   O atendente só ACEITA e marca PRONTO. Quem conclui é quem leva o pedido:
   o motoboy (entregue, com o pagamento) e o garçom (servido na mesa). */
const lerPedidos = () => Fomito.pedidos.lista();

/* status: quais status do pedido entram em cada coluna */
const colunas = [
  { id: "novo",      titulo: "Novos",            cor: "var(--laranja)",        status: ["novo"],          acao: "Iniciar",       proximo: "preparo" },
  { id: "preparo",   titulo: "Em preparo",       cor: "var(--amarelo-escuro)", status: ["preparo"],       acao: "Marcar pronto", proximo: "pronto" },
  { id: "pronto",    titulo: "Pronto / em rota", cor: "var(--roxo)",           status: ["pronto", "rota"], acao: null },
  /* Mesas que já receberam a comida e ainda não pagaram (a conta da mesa não foi fechada) */
  { id: "pagamento", titulo: "Aguardando pagamento", cor: "var(--azul)",       status: [], acao: null },
  { id: "concluido", titulo: "Concluídos",       cor: "var(--verde-escuro)",   status: ["concluido", "cancelado"], acao: null },
];
const colunaDoStatus = (status) => colunas.find((c) => c.status.includes(status));

/* Total do pedido: cada item guarda o preço da hora em que foi pedido */
const precoItem = (item) => Fomito.pedidos.precoItem(item);
const totalPedido = (p) => Fomito.pedidos.total(p);
const comTotal = (p) => ({ ...p, total: totalPedido(p) });
const nomeItem = (item) => item[5] || Fomito.produto(item[0]).nome;

/* Último pedido real de entrega (botão "Usar o último pedido real" da prévia da notinha) */
const ultimoPedidoEntrega = () => lerPedidos().find((x) => x.modo === "entrega");

/* Título de cada página. Sem a descrição embaixo (pedido do dono, 05/12/2026: telas mais limpas, como a página Caixas) */
const titulos = {
  dashboard: "Visão geral",
  pedidos: "Pedidos",
  frente: "Frente de caixa",
  caixa: "Caixas",
  movimentacoes: "Movimentações",
  fechamentos: "Histórico de fechamentos",
  relatorios: "Relatórios",
  contas: "Configurações · Caixa",
  comandas: "Comandas",
  cardapio: "Cardápio",
  estoque: "Estoque",
  clientes: "Clientes",
  avaliacoes: "Avaliações",
  convenios: "Convênios",
  equipe: "Equipe",
  configuracoes: "Configurações",
};

/* ---------- 2. NAVEGAÇÃO ---------- */
/* O menu é dividido por tarefa (Atendimento, Caixa, Gestão, Cadastros), com títulos fixos, e Configurações fica no rodapé.
   Grupos que abrem e fecham (nenhum hoje, desde 05/12/2026; o código fica pronto para quando precisar):
   o botão do grupo abre e fecha as subpáginas logo abaixo.
   Um grupo é o botão [data-grupo-menu="x"] + a lista [data-sub-menu="x"] com os botões das subpáginas. */
let secaoAtual = null;
/* Páginas sem item no menu (Etapa 1): marcam o item de onde se chega a elas, e o grupo dele fica aberto */
const MENU_PAI = { fechamentos: "caixa", contas: "configuracoes" };
const itemDoMenu = (nome) => MENU_PAI[nome] || nome;
const grupoDaSecao = (nome) => $(`[data-sub-menu] [data-secao="${itemDoMenu(nome)}"]`)?.closest("[data-sub-menu]").dataset.subMenu;
function mostrarGrupo(grupo, aberto) {
  $(`[data-grupo-menu="${grupo}"]`).setAttribute("aria-expanded", String(aberto));
  $(`[data-sub-menu="${grupo}"]`).hidden = !aberto;
}
/* Tocar no grupo: aberto → fecha (fica na mesma página); fechado → abre, e se a página
   da tela não é dele, vai para a página do botão do grupo (no Caixa, a página Caixas) */
function tocarGrupo(botao) {
  const grupo = botao.dataset.grupoMenu;
  if (botao.getAttribute("aria-expanded") === "true") return mostrarGrupo(grupo, false);
  if (grupoDaSecao(secaoAtual) === grupo) return mostrarGrupo(grupo, true);
  abrirSecao(botao.dataset.secao);
}

function abrirSecao(nome) {
  if (!titulos[nome] || !podeVer(nome)) nome = ehAdmin ? "dashboard" : "pedidos";
  if (nome !== "configuracoes") rascunhoEntrega = null; // saiu de Configurações: o rascunho da aba Entrega é esquecido (lote 5b)
  /* Saiu da Frente de caixa: a conta aberta em "Contas para receber" deixa de estar "em recebimento" (frente.js) */
  if (secaoAtual === "frente" && nome !== "frente") sairDaFrente();
  secaoAtual = nome;
  $$(".menu__item, .menu__subitem").forEach((b) => b.classList.toggle("ativo", !b.dataset.grupoMenu && b.dataset.secao === itemDoMenu(nome)));
  /* O grupo fica marcado e aberto quando qualquer subpágina dele está na tela; os outros fecham */
  const grupoAtual = grupoDaSecao(nome);
  $$("[data-grupo-menu]").forEach((b) => {
    b.classList.toggle("ativo", b.dataset.grupoMenu === grupoAtual);
    mostrarGrupo(b.dataset.grupoMenu, b.dataset.grupoMenu === grupoAtual);
  });
  $$(".secao").forEach((s) => (s.hidden = s.dataset.secao !== nome));
  $("#tituloSecao").textContent = titulos[nome];
  $("#barraSecao").textContent = titulos[nome];
  menuMovel(false);
  renderizadores[nome]();
}

/* Menu ☰ (celular e telas estreitas): abre a gaveta com todas as páginas */
function menuMovel(abrir) {
  document.body.classList.toggle("menu-aberto", abrir);
  $("#menuFundo").hidden = !abrir;
  $("#abrirMenu").setAttribute("aria-expanded", String(abrir));
}
$("#abrirMenu").addEventListener("click", () => menuMovel(true));
$("#fecharMenu").addEventListener("click", () => menuMovel(false));
$("#menuFundo").addEventListener("click", () => menuMovel(false));
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && document.body.classList.contains("menu-aberto")) menuMovel(false); });

/* Itens do menu e do rodapé (Configurações fica no rodapé) */
[$("#menu"), $("#menuRodape")].forEach((lista) => lista.addEventListener("click", (e) => {
  const grupo = e.target.closest("[data-grupo-menu]");
  if (grupo) return tocarGrupo(grupo);
  const item = e.target.closest("[data-secao]");
  if (item) abrirSecao(item.dataset.secao);
}));

/* Pausar pedidos: o cardápio continua aberto, mas o cliente não consegue pedir */
function atualizarStatusLoja() {
  const aberta = dados.lanchonete.aberta !== false;
  $("#lojaAberta").checked = aberta;
  const f = Fomito.estado.loja || {};
  /* Fora dos dias/horário a loja fecha sozinha: o botão continua servindo para pausar */
  $("#textoLoja").textContent = !aberta ? "Pedidos pausados" : f.foraDoHorario ? `Fora do horário${f.abreEm ? ` · abre ${f.abreEm}` : ""}` : "Recebendo pedidos";
  $("#textoLoja").title = f.foraDoHorario ? "O cardápio não aceita pedidos fora dos dias e do horário de Configurações → Loja. Pelo painel, ainda é possível lançar pedidos." : "";
}
document.addEventListener("fomito:estado", () => atualizarStatusLoja());
$("#lojaAberta").addEventListener("change", async (e) => {
  const aberta = e.target.checked;
  try { await Fomito.acao("POST", "/loja/aberta", { aberta }); } finally { atualizarStatusLoja(); }
  toast(aberta ? "Loja aberta para pedidos" : "Novos pedidos pausados", aberta ? "check" : "info");
});

/* ---------- Aviso do caixa (ajuste 61) ----------
   O cliente pede sempre. A loja só aceita e mexe nos pedidos com o caixa aberto e de hoje.
   A faixa fica no topo de todas as páginas do painel:
     • caixa fechado (no horário ou com pedido esperando) → Abrir caixa
     • caixa de ontem que não foi fechado → Fechar esse caixa ou Juntar com o de hoje
     • expediente acabou e o caixa continua aberto → "Faltou fechar o caixa" */
const temPedidoEsperando = () => lerPedidos().some((p) => ["novo", "preparo", "pronto", "rota"].includes(p.status))
  || Fomito.comandas.abertas().some((c) => c.rodadas.some((r) => r.status !== "servido"));
let faixaTurno = null;
function renderAvisoTurno() {
  const t = Fomito.turno;
  const s = t.situacao();
  const f = Fomito.estado.loja || {};
  const botao = (acao, texto, primario = true) => `<button class="btn ${primario ? "btn--primario" : "btn--contorno"} btn--sm" data-turno="${acao}">${texto}</button>`;
  let html = "";
  if (s.caixa === "fechado" && (!f.foraDoHorario || temPedidoEsperando())) {
    html = t.faixa({
      titulo: "O caixa ainda não foi aberto",
      texto: "Os clientes continuam fazendo pedidos pelo cardápio, mas a equipe não consegue aceitar, preparar, servir nem enviar para entrega até que o caixa seja aberto.",
      acoes: botao("abrir", `${icone("dinheiro", "ic--sm")} Abrir caixa`),
    });
  } else if (s.caixa === "atrasado") {
    const qual = s.diaDoCaixa.startsWith("ontem") ? "de ontem" : `de ${s.diasTexto.at(-1).split(",")[0]}`;
    html = t.faixa({
      tipo: "perigo",
      titulo: `O caixa de ${s.diaDoCaixa} não foi fechado`,
      texto: `Para aceitar pedidos hoje, feche esse caixa e abra um novo. Se preferir, junte o caixa ${qual} com o de hoje e feche os dois ao fim do dia.`,
      acoes: botao("fechar", `${icone("cadeado", "ic--sm")} Fechar o caixa ${qual}`) + botao("juntar", `${icone("mais", "ic--sm")} Juntar com o de hoje`, false),
    });
  } else if (s.caixa === "aberto" && s.expedienteAcabou) {
    html = t.faixa({
      icone: "relogio",
      titulo: "Fechamento do caixa pendente",
      texto: `O expediente terminou às ${t.horaFim(s)}. Confira as bolsas dos motoboys e garçons e feche o caixa do dia.`,
      acoes: botao("fechar", `${icone("cadeado", "ic--sm")} Fechar caixa`),
    });
    /* Uma vez por dia neste computador: som e aviso na hora em que o expediente acaba */
    let avisado = null;
    try { avisado = localStorage.getItem("fomito.avisoFimCaixa"); } catch { /* sem armazenamento */ }
    if (avisado !== s.hoje) {
      try { localStorage.setItem("fomito.avisoFimCaixa", s.hoje); } catch { /* sem armazenamento */ }
      alertas.tocarAlerta();
      toast("O expediente terminou. Feche o caixa do dia.", "cadeado");
    }
  }
  if (html === faixaTurno) return;
  faixaTurno = html;
  $("#avisoTurno").innerHTML = html;
}
document.addEventListener("fomito:estado", () => renderAvisoTurno());
setInterval(renderAvisoTurno, 30000); // o horário de fechar passa sem nada mudar no servidor

/* Botões da faixa (e do Caixa): abrir, fechar e juntar o caixa de ontem com o de hoje */
async function juntarCaixas() {
  const s = Fomito.turno.situacao();
  const ok = await Fomito.dialogo({
    titulo: "Juntar com o caixa de hoje",
    texto: `O caixa de <b>${s.diaDoCaixa}</b> continua aberto e passa a valer também para <b>hoje (${s.hojeTexto})</b>. Os pedidos de hoje serão registrados nele e, ao fim do dia, os dois serão fechados juntos, em uma única conferência (gaveta, maquininha e bolsas).`,
    confirmar: "Juntar os caixas",
  });
  if (!ok) return;
  await Fomito.acao("POST", "/caixa/juntar", {});
  renderAvisoTurno();
  if (!$('[data-secao="caixa"].secao').hidden) renderCaixa();
  toast("Caixas reunidos. Os pedidos de hoje já podem ser aceitos.", "check");
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-turno]");
  if (!b) return;
  const acao = b.dataset.turno;
  if (acao === "juntar") return juntarCaixas();
  diaCaixa = null; // o caixa de hoje, não um dia anterior
  abrirSecao("caixa");
  if (acao === "abrir" && !Fomito.caixa.aberto()) janelaAbrir();
  if (acao === "fechar" && Fomito.caixa.aberto()) janelaFechar();
});

/* ---------- 3. VISÃO GERAL ---------- */
/* Gráfico de faturamento: escolha o período (Hoje por hora, 7 dias, 30 dias).
   Passando o mouse (ou o dedo), a bolinha corre pela linha e mostra a data e o valor daquele ponto. */
const PERIODOS_GRAFICO = {
  hoje:   { botao: "Hoje",    titulo: "Faturamento de hoje, por hora", media: "por hora" },
  semana: { botao: "7 dias",  titulo: "Faturamento dos últimos 7 dias", media: "por dia" },
  mes:    { botao: "30 dias", titulo: "Faturamento dos últimos 30 dias", media: "por dia" },
};
let periodoGrafico = (() => { try { return PERIODOS_GRAFICO[localStorage.getItem("fomito.periodoGrafico")] ? localStorage.getItem("fomito.periodoGrafico") : "semana"; } catch { return "semana"; } })();
const GRAF = { L: 640, A: 210, m: { e: 48, d: 14, t: 16, b: 28 } };

/* Topo do eixo arredondado para um número "bonito" (100, 250, 500, 1 mil, 2,5 mil...) */
function topoDoEixo(maior) {
  if (maior <= 0) return 100;
  const passo = 10 ** Math.floor(Math.log10(maior));
  const fator = [1, 2, 2.5, 5, 10].find((f) => f * passo >= maior);
  return fator * passo;
}
const valorDoEixo = (v) => v >= 1000 ? `${String(+(v / 1000).toFixed(1)).replace(".", ",")} mil` : String(Math.round(v));

function graficoLinha(pontos) {
  const { L, A, m } = GRAF;
  const max = topoDoEixo(Math.max(...pontos.map((p) => p.valor)));
  const x = (i) => m.e + (i * (L - m.e - m.d)) / Math.max(1, pontos.length - 1);
  const y = (v) => m.t + (1 - v / max) * (A - m.t - m.b);
  const linha = pontos.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.valor)}`).join(" ");
  const area = `${linha} L${x(pontos.length - 1)},${A - m.b} L${x(0)},${A - m.b} Z`;
  const grades = [0, max / 2, max].map((v) => `
    <line x1="${m.e}" x2="${L - m.d}" y1="${y(v)}" y2="${y(v)}" stroke="var(--borda)" stroke-dasharray="${v ? "3 4" : "0"}" />
    <text x="${m.e - 10}" y="${y(v) + 4}" text-anchor="end">${v ? valorDoEixo(v) : "0"}</text>`).join("");
  /* Com muitos pontos (30 dias, horas) mostra só alguns rótulos para não amontoar */
  const salto = pontos.length > 16 ? Math.ceil(pontos.length / 8) : pontos.length > 9 ? 2 : 1;
  const mostraRotulo = (i) => (pontos.length - 1 - i) % salto === 0;
  const rotulo = (p) => pontos.length > 9 && p.rotulo !== "Hoje" && /\//.test(p.data) ? p.data : p.rotulo;
  const ultimo = pontos.length - 1;
  /* Bolinha e etiqueta ficam por cima em HTML: o SVG estica (preserveAspectRatio="none") e a bolinha viraria oval */
  const pct = (i) => ({ e: (x(i) / L) * 100, t: (y(pontos[i].valor) / A) * 100 });
  const fixo = pct(ultimo);

  return `
    <svg viewBox="0 0 ${L} ${A}" preserveAspectRatio="none" role="img" aria-label="${PERIODOS_GRAFICO[periodoGrafico].titulo}">
      <defs><linearGradient id="gArea" x1="0" x2="0" y1="0" y2="1">
        <stop offset="0" stop-color="#4B2B8F" stop-opacity=".14"/><stop offset="1" stop-color="#4B2B8F" stop-opacity="0"/>
      </linearGradient></defs>
      ${grades}
      <path d="${area}" fill="url(#gArea)"/>
      <path d="${linha}" fill="none" stroke="var(--roxo)" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
      ${pontos.map((p, i) => mostraRotulo(i) ? `<text x="${x(i)}" y="${A - 6}" text-anchor="middle">${rotulo(p)}</text>` : "").join("")}
      <line class="grafico__guia" x1="0" x2="0" y1="${m.t}" y2="${A - m.b}" stroke="var(--roxo)" stroke-dasharray="3 3" vector-effect="non-scaling-stroke" style="display:none"/>
    </svg>
    <span class="grafico__ponto grafico__ponto--fixo" style="left:${fixo.e}%;top:${fixo.t}%"></span>
    <span class="grafico__ponto grafico__ponto--mouse" hidden></span>
    <div class="grafico__dica" hidden></div>`;
}

/* Liga o "passar o mouse": acha o ponto mais perto e move a bolinha, a linha-guia e a etiqueta */
function ligarDicaGrafico(caixa, pontos) {
  const { L, A, m } = GRAF;
  const max = topoDoEixo(Math.max(...pontos.map((p) => p.valor)));
  const passo = (L - m.e - m.d) / Math.max(1, pontos.length - 1);
  const ponto = caixa.querySelector(".grafico__ponto--mouse");
  const dica = caixa.querySelector(".grafico__dica");
  const guia = caixa.querySelector(".grafico__guia");
  const mostrar = (i) => {
    const p = pontos[i];
    const xv = m.e + i * passo, yv = m.t + (1 - p.valor / max) * (A - m.t - m.b);
    const esq = (xv / L) * 100, topo = (yv / A) * 100;
    ponto.hidden = false; dica.hidden = false; guia.style.display = "";
    ponto.style.left = `${esq}%`; ponto.style.top = `${topo}%`;
    guia.setAttribute("x1", xv); guia.setAttribute("x2", xv);
    dica.innerHTML = `<span class="grafico__dica-data">${p.titulo}</span><strong>${moeda(p.valor)}</strong><span class="grafico__dica-vendas">${p.vendas ? `${p.vendas} ${p.vendas === 1 ? "venda" : "vendas"}` : "Sem vendas"}</span>`;
    dica.style.left = `${esq}%`; dica.style.top = `${topo}%`;
    /* Perto das bordas a etiqueta vira para dentro, para não sair do cartão */
    dica.classList.toggle("grafico__dica--esq", esq > 78);
    dica.classList.toggle("grafico__dica--dir", esq < 22);
    dica.classList.toggle("grafico__dica--baixo", topo < 30);
  };
  const esconder = () => { ponto.hidden = true; dica.hidden = true; guia.style.display = "none"; };
  const mover = (e) => {
    const r = caixa.getBoundingClientRect();
    const xv = ((e.clientX - r.left) / r.width) * L;
    mostrar(Math.min(pontos.length - 1, Math.max(0, Math.round((xv - m.e) / passo))));
  };
  caixa.addEventListener("pointermove", mover);
  caixa.addEventListener("pointerdown", mover);
  caixa.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") esconder(); });
}

function renderGrafico() {
  const alvo = $("#cardGrafico");
  if (!alvo) return;
  const g = relatorio().grafico || {};
  const pontos = (g[periodoGrafico] || []).length ? g[periodoGrafico] : [{ rotulo: "Hoje", data: "", titulo: "Hoje", valor: 0, vendas: 0 }, { rotulo: "", data: "", titulo: "", valor: 0, vendas: 0 }];
  const per = PERIODOS_GRAFICO[periodoGrafico];
  const total = pontos.reduce((s, d) => s + d.valor, 0);
  const melhor = pontos.reduce((a, b) => (b.valor > a.valor ? b : a), pontos[0]);
  alvo.innerHTML = `
    <div class="painel-card__topo grafico__topo">
      <div class="pilha"><h3>${per.titulo}</h3>
        <span class="pequeno suave">Total de <b class="num">${moeda(total)}</b> · média de ${moeda(total / pontos.length)} ${per.media}${melhor.valor > 0 ? ` · melhor: ${melhor.titulo.replace(/^Hoje, /, "")} (${moeda(melhor.valor)})` : ""}</span></div>
      <div class="segmentado segmentado--sm" role="tablist" aria-label="Período do gráfico">
        ${Object.entries(PERIODOS_GRAFICO).map(([id, p]) => `<button type="button" role="tab" data-periodo="${id}" class="${id === periodoGrafico ? "ativo" : ""}" aria-selected="${id === periodoGrafico}">${p.botao}</button>`).join("")}
      </div>
    </div>
    <div class="grafico">${graficoLinha(pontos)}</div>`;
  ligarDicaGrafico(alvo.querySelector(".grafico"), pontos);
  alvo.querySelectorAll("[data-periodo]").forEach((b) => b.addEventListener("click", () => {
    periodoGrafico = b.dataset.periodo;
    try { localStorage.setItem("fomito.periodoGrafico", periodoGrafico); } catch {}
    renderGrafico();
  }));
}

/* Comparação com ontem: "+12% vs. ontem". menorMelhor = tempo de preparo (cair é bom) */
function variacao(hoje, ontem, menorMelhor = false) {
  if (!ontem || hoje == null) return `<span class="variacao">${ontem === 0 || ontem == null ? "Sem dados de ontem" : ""}</span>`;
  const pct = Math.round(((hoje - ontem) / ontem) * 100);
  const sobe = pct >= 0;
  const bom = menorMelhor ? !sobe : sobe;
  return `<span class="variacao ${bom ? "bom" : "ruim"}">${icone(sobe ? "sobe" : "desce")}<b>${sobe ? "+" : "−"}${Math.abs(pct)}%</b> vs. ontem</span>`;
}

/* ---------- Visão geral: saldo atual de cada caixa (pedido do dono, 02/12/2026) ----------
   Vem do estado (caixa.novo.caixas), então se atualiza sozinho a cada movimento. Valores em centavos.
   Resumido (pedido do dono, 05/12/2026): só o saldo de cada caixa, sem dividir em dinheiro, cartão e Pix.
   O tipo do caixa vai em letra pequena embaixo do nome (como na página Caixas), sem coluna própria. */
const TIPOS_CAIXA = { dinheiro_fisico: "Dinheiro físico", conta_bancaria: "Conta bancária", carteira_digital: "Maquininha / carteira digital", app_delivery: "App de delivery", entregador: "Caixa do entregador", outro: "Outro" };
function cardSaldosCaixas() {
  const caixas = Fomito.estado.caixa?.novo?.caixas || [];
  if (!caixas.length) return "";
  const reais = (c) => moeda((Number(c) || 0) / 100);
  const total = caixas.reduce((s, c) => s + (Number(c.saldo) || 0), 0);
  const situacao = (c) => (!c.controlaSessao ? `<span class="tag tag--cinza">Sempre disponível</span>`
    : c.aberto ? `<span class="tag tag--verde">Aberto</span>` : `<span class="tag tag--vermelho">Fechado</span>`);
  return `
    <div class="card painel-card">
      <div class="painel-card__topo">
        <h3>Saldo dos caixas</h3>
        <button class="btn btn--contorno btn--sm" onclick="abrirSecao('movimentacoes')">Ver movimentações ${icone("seta", "ic--sm")}</button>
      </div>
      <div class="tabela-rolagem"><table class="tabela">
        <thead><tr><th>Caixa</th><th>Situação</th><th class="dir">Saldo atual</th></tr></thead>
        <tbody>
          ${caixas.map((c) => `
            <tr><td><span class="pilha" style="gap:0"><span class="forte">${Fomito.esc(c.nome)}</span>${TIPOS_CAIXA[c.tipo] ? `<span class="pequeno fraco">${TIPOS_CAIXA[c.tipo]}</span>` : ""}</span></td><td>${situacao(c)}</td>
              <td class="dir num forte ${c.saldo < 0 ? "valor-saida" : ""}">${reais(c.saldo)}</td></tr>`).join("")}
        </tbody>
        <tfoot><tr><td class="forte" colspan="2">Saldo total dos caixas</td>
          <td class="dir num forte ${total < 0 ? "valor-saida" : ""}">${reais(total)}</td></tr></tfoot>
      </table></div>
    </div>`;
}

function renderDashboard() {
  const r = relatorio();
  const h = r.hoje, o = r.ontem;
  const kpis = [
    { rotulo: "Pedidos hoje", valor: String(h.pedidos ?? 0), icone: "pedidos", v: variacao(h.pedidos, o.pedidos) },
    { rotulo: "Faturamento hoje", valor: moeda(h.faturamento || 0), icone: "moeda", v: variacao(h.faturamento, o.faturamento) },
    { rotulo: "Ticket médio", valor: moeda(h.ticket || 0), icone: "alvo", v: variacao(h.ticket, o.ticket) },
    { rotulo: "Tempo médio de preparo", valor: h.preparo != null ? `${h.preparo} min` : "-", icone: "relogio", v: variacao(h.preparo, o.preparo, true) },
  ];
  const categorias = r.categorias;
  const maisVendidos = r.maisVendidos;

  $('[data-secao="dashboard"].secao').innerHTML = `
    <div class="kpis">
      ${kpis.map((k) => `
        <div class="card kpi">
          <div class="kpi__rotulo">${k.rotulo}${icone(k.icone)}</div>
          <div class="kpi__valor">${k.valor}</div>
          ${k.v}
        </div>`).join("")}
    </div>

    ${cardSaldosCaixas()}

    <div class="duas-colunas">
      <div class="card painel-card" id="cardGrafico"></div>
      <div class="card painel-card">
        <h3>Vendas por categoria <span class="pequeno fraco" style="font-weight:400">hoje</span></h3>
        ${categorias.map(([nome, pct]) => `
          <div class="barra-cat">
            <div class="entre pequeno"><span>${nome}</span><span class="suave num">${pct}%</span></div>
            <div class="barra-cat__trilho"><span style="width:${pct}%"></span></div>
          </div>`).join("")}
        <div class="divisao-canal">
          <div><span class="pequeno suave">Entrega</span><strong>${r.entrega}%</strong></div>
          <div><span class="pequeno suave">Retirada</span><strong>${r.retirada ?? 0}%</strong></div>
          <div><span class="pequeno suave">Mesas</span><strong>${r.local}%</strong></div>
          <div><span class="pequeno suave">Frente de caixa</span><strong>${r.frente ?? 0}%</strong></div>
        </div>
      </div>
    </div>

    <div class="duas-colunas">
      <div class="card painel-card">
        <div class="painel-card__topo"><h3>Últimos pedidos</h3><button class="btn btn--contorno btn--sm" onclick="abrirSecao('pedidos')">Ver todos ${icone("seta", "ic--sm")}</button></div>
        <div class="tabela-rolagem"><table class="tabela">
          <thead><tr><th>Pedido</th><th>Cliente</th><th>Tipo</th><th>Status</th><th class="dir">Total</th></tr></thead>
          <tbody>
            ${lerPedidos().slice(0, 5).map((p) => `
              <tr><td class="forte num">#${p.num}</td><td>${nomeDoCliente(p)}</td>
              <td>${seloDoPedido(p)}</td>
              <td>${tagStatus(p.status)}</td><td class="dir preco">${moeda(totalPedido(p))}</td></tr>`).join("") || `<tr><td colspan="5" class="suave" style="text-align:center;padding:24px">Nenhum pedido registrado hoje.</td></tr>`}
          </tbody>
        </table></div>
      </div>
      <div class="card painel-card">
        <h3>Mais vendidos hoje</h3>
        <div class="ranking">
          ${maisVendidos.map(([id, qtd], i) => {
            const p = Fomito.produto(id);
            return `<div class="ranking__item"><span class="ranking__pos">${i + 1}</span>${Fomito.foto(p, 36)}<span style="flex:1" class="forte">${p.nome}</span><span class="suave pequeno num">${qtd} un.</span></div>`;
          }).join("") || `<p class="pequeno suave">As vendas de hoje aparecem aqui.</p>`}
        </div>
      </div>
    </div>`;
  renderGrafico();
}

/* Tipo do pedido sempre explícito, com ícone próprio (não confunde com quem lançou):
   Entrega · Rua, Retirada, Comer no local. Sem etiqueta e sem cor (item 15). */
const TIPOS_PEDIDO = {
  entrega: { nome: "Entrega", icone: "entrega" },
  retirada: { nome: "Retirada", icone: "loja" },
  local: { nome: "Comer no local", icone: "mesa" },
  frente: { nome: "Frente de caixa", icone: "loja" }, // venda direta no balcão (Etapa 3)
};
/* completo: o texto inteiro (endereço) no title, para quando o cartão estreito corta o detalhe com reticências */
function seloTipo(tipo, detalhe = "", completo = "") {
  const t = TIPOS_PEDIDO[tipo];
  const det = String(detalhe || "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return `<span class="selo-tipo selo-tipo--${tipo}">${icone(t.icone, "ic--sm")}${t.nome}${det ? `<span class="selo-tipo__det" title="${Fomito.esc(completo || detalhe)}">· ${det}</span>` : ""}</span>`;
}
/* Entrega e balcão/retirada (pedido); a mesa usa seloTipo("local") */
const seloDoPedido = (p) => (p.modo === "entrega" ? seloTipo("entrega", ruaCurta(p), p.endereco) : p.origem === "frente" ? seloTipo("frente") : seloTipo("retirada"));
/* Cidade pequena não usa bairro: o cartão mostra o primeiro nome da rua e o número
   ("Rua Assad Calil Chabroer, 120" → "Assad, 120"). O endereço completo fica no detalhe.
   Título (Dr., Padre, São...) leva a palavra seguinte junto: "Dr. Mário", "São Paulo". */
const TIPOS_LOGRADOURO = /^(rua|r|avenida|av|travessa|tv|trav|alameda|al|estrada|est|rodovia|rod|praça|praca|pç|largo|viela|vila|via|beco|passagem|servidão|servidao|sitio|sítio|chácara|chacara|fazenda)\.?$/i;
const TITULOS_RUA = /^(dr|dra|doutor|doutora|prof|profa|professor|professora|padre|pe|frei|dom|irmã|irma|são|sao|santa|santo|sta|sto|nossa|senhora|cel|coronel|cap|capitão|capitao|major|ten|tenente|sgt|sargento|gen|general|marechal|mal|eng|engenheiro|comendador|com|vereador|ver|prefeito|pref|dep|deputado|sen|senador|gov|governador|pres|presidente|monsenhor|mons|cônego|conego|maestro|almirante|brigadeiro|visconde|barão|barao|conde|duque|princesa|rainha|rei)\.?$/i;
const LIGACOES = /^(de|da|do|dos|das|e)$/i;
function ruaCurta(p) {
  const completa = String(p.rua || "").trim();
  if (!completa) return p.bairro || "";
  const partes = completa.match(/^(.*?)(?:,\s*|\s+)(?:n[ºo°.]?\s*)?(\d+[A-Za-z]?(?:-\d+)?|s\/?n)\s*$/i);
  const nomeRua = partes ? partes[1] : completa;
  const numero = p.numero || (partes ? partes[2] : "");
  const palavras = nomeRua.replace(/,/g, " ").split(/\s+/).filter(Boolean);
  while (palavras.length > 1 && TIPOS_LOGRADOURO.test(palavras[0])) palavras.shift();
  const nome = [];
  /* Data ou número no nome ("7 de Setembro", "XV de Novembro") vai inteiro até a palavra seguinte */
  const ehData = (w) => /^(\d+|[IVXLC]+)$/.test(w);
  for (const w of palavras) {
    if (LIGACOES.test(w)) { if (nome.length && ehData(nome[nome.length - 1])) nome.push(w); continue; }
    nome.push(w);
    if (!TITULOS_RUA.test(w) && !ehData(w)) break;
  }
  const curto = nome.join(" ") || nomeRua;
  return numero ? `${curto}, ${numero}` : curto;
}
/* "Balcão · Pedro" (pedidos antigos lançados no painel) vira só "Pedro": o selo já diz que é retirada */
function nomeDoCliente(p) {
  const nome = String(p.cliente || "").replace(/^Balcão · /, "");
  return !nome || nome === "Retirada" ? "Cliente da retirada" : nome;
}

/* "há 12 min", "há 2 h" ou, para pedido de outro dia, "feito ontem às 21:40" / "feito em 27/11" */
function idadePedido(p) {
  if (p.min < 60) return `há ${p.min} min`;
  const feito = new Date(p.criadoEm);
  const dias = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(p.criadoEm).setHours(0, 0, 0, 0)) / 86400000);
  if (dias <= 0) return `há ${Math.floor(p.min / 60)} h`;
  const hora = feito.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return dias === 1 ? `feito ontem às ${hora}` : `feito em ${feito.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })}`;
}

function tagStatus(status) {
  const mapa = { novo: ["laranja", "Novo"], preparo: ["amarelo", "Em preparo"], pronto: ["roxo", "Pronto"], rota: ["roxo", "Em rota"], concluido: ["verde", "Concluído"], cancelado: ["vermelho", "Cancelado"] };
  const [cor, texto] = mapa[status];
  return `<span class="tag tag--${cor}">${texto}</span>`;
}

/* ---------- 4. PEDIDOS (QUADRO EM TEMPO REAL) ----------
   O atendente ACEITA (vai para Em preparo) e marca PRONTO.
   Pronto avisa quem leva: o motoboy (entrega) ou o garçom (mesa).
   Só o pedido de balcão é concluído aqui, quando o cliente retira. */
function acaoDoPedido(p) {
  /* Lote 10: pedido só com itens sem cozinha (ex.: bebidas): ao aceitar, já fica pronto */
  if (p.status === "novo") return soSemCozinha(p) ? { texto: "Aceitar e marcar pronto", proximo: "pronto" } : { texto: "Iniciar", proximo: "preparo" };
  if (p.status === "preparo") return { texto: "Marcar pronto", proximo: "pronto" };
  if (p.status === "pronto" && p.modo === "local") return { texto: "Confirmar retirada", proximo: "concluido" };
  return null;
}

/* Todos os itens sem "Vai para a cozinha" (igual ao servidor: item fora do cardápio conta como cozinha) */
const soSemCozinha = (p) => (p.itens || []).length > 0 && p.itens.every(([id]) => dados.produtos.find((x) => x.id === Number(id))?.cozinha === false);

/* " · desconto de R$ 5,00" no cartão do pedido concluído (item 20) */
const seloAjuste = (p) => (p.ajusteValor?.diferenca ? ` · <b class="${p.ajusteValor.diferenca < 0 ? "texto-desconto" : "texto-amais"}">${Fomito.ajusteValor.rotuloMeio(p.ajusteValor.diferenca)}</b>` : "");

/* Quem está com o pedido depois de pronto */
function situacaoEntrega(p) {
  const h = Fomito.pedidos.hora;
  const pago = p.pagoAntes
    ? ` · <b>já estava pago</b> (${(Fomito.formaPag(p.pagoCom)?.nome || p.pagoCom || "-").toLowerCase().replace(/^pix$/, "Pix")})`
    : p.pagoCom === "dinheiro" && p.recebido ? ` · recebeu ${moeda(p.recebido)}${p.trocoDado ? `, troco ${moeda(p.trocoDado)}` : ""}` : "";
  if (p.modo !== "entrega") {
    if (p.status !== "concluido") return "";
    /* Etapa 3: venda da Frente de caixa e retirada paga em várias formas ("misto" e a lista das formas) */
    if (p.origem === "frente") return `<div class="pedido__situacao pedido__situacao--concluido">${icone("check", "ic--sm")}<span>Vendido às ${h(p.entregueEm || p.criadoEm)}${p.vendidoPor ? `, por <b>${Fomito.esc(p.vendidoPor)}</b>` : ""}${Fomito.pedidos.textoFormas(p) ? ` · ${Fomito.pedidos.textoFormas(p)}` : ""}${p.trocoDado ? `, troco ${moeda(p.trocoDado)}` : ""}${seloAjuste(p)}</span></div>`;
    if (p.pagamentos?.length > 1 && !p.pagoAntes) return `<div class="pedido__situacao pedido__situacao--concluido">${icone("check", "ic--sm")}<span>Retirado às ${h(p.entregueEm)}${p.retiradoPor ? `, por <b>${p.retiradoPor}</b>` : ""} · ${Fomito.pedidos.textoFormas(p)}${p.trocoDado ? `, troco ${moeda(p.trocoDado)}` : ""}${seloAjuste(p)}</span></div>`;
    if (p.pagoAntes) return `<div class="pedido__situacao pedido__situacao--concluido">${icone("check", "ic--sm")}<span>Retirado às ${h(p.entregueEm)}${p.retiradoPor ? `, por <b>${p.retiradoPor}</b>` : ""}${pago}${seloAjuste(p)}</span></div>`;
    const forma = p.pagoCom ? ` · ${(Fomito.formaPag(p.pagoCom)?.nome || p.pagoCom).toLowerCase()}` : "";
    return `<div class="pedido__situacao pedido__situacao--concluido">${icone("check", "ic--sm")}<span>Retirado às ${h(p.entregueEm)}${p.retiradoPor ? `, por <b>${p.retiradoPor}</b>` : ""}${p.pagoCom === "dinheiro" ? pago : forma}${seloAjuste(p)}</span></div>`;
  }
  const texto = {
    pronto: `${icone("relogio", "ic--sm")}<span>Aguardando a saída do motoboy</span>`,
    rota: `${icone("entrega", "ic--sm")}<span>Com <b>${p.motoboy}</b> · saiu às ${h(p.saiuEm)}</span>`,
    concluido: `${icone("check", "ic--sm")}<span>Entregue por <b>${p.motoboy || "motoboy"}</b> às ${h(p.entregueEm)}${pago}${seloAjuste(p)}</span>`,
  }[p.status];
  return texto ? `<div class="pedido__situacao pedido__situacao--${p.status}">${texto}</div>` : "";
}

/* Pedido cancelado: o motivo que foi para o cliente, quem cancelou e a hora */
function motivoCancelado(p) {
  if (p.status !== "cancelado") return "";
  const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return `<div class="pedido__situacao pedido__situacao--cancelado">${icone("fechar", "ic--sm")}<span>Cancelado${p.canceladoPor ? ` por <b>${esc(p.canceladoPor)}</b>` : ""}${p.canceladoEm ? ` às ${Fomito.pedidos.hora(p.canceladoEm)}` : ""}${p.motivoCancelamento ? `<br>Motivo: ${esc(p.motivoCancelamento)}` : ""}</span></div>`;
}

/* Botão "Pagamento" do cartão (entrega e retirada), enquanto o pedido não foi pago:
   administrador → desconto, acréscimo e registrar pagamento; atendente → registrar pagamento.
   Junção com a main (02/12): é também o "cliente já pagou" do Miguel (o botão de dinheiro dele saiu para não ficarem
   dois botões com a mesma função). O "Já foi pago" do Lançar pedido continua (pedido.js). */
const emAberto = (p) => !["concluido", "cancelado"].includes(p.status);
const pagoAntes = (p) => Fomito.pedidos.pagoAntes(p);
const podePagamento = (p) => emAberto(p) && !pagoAntes(p) && p.pag !== "convenio" && ["admin", "atendente"].includes(Fomito.estado.sessao?.perfil);
const NOME_AJUSTE = { desconto: "Desconto", acrescimo: "Acréscimo" };
const textoAjuste = (a) => `${NOME_AJUSTE[a.tipo]} de ${moeda(a.valor)}${a.percentual ? ` (${String(a.percentual).replace(".", ",")}%)` : ""}`;
function seloPagamento(p) {
  if (!emAberto(p)) return "";
  const a = p.ajustePedido;
  const forma = Fomito.formaPag(p.pagoCom)?.nome || p.pagoCom;
  return (a ? `<div class="pedido__situacao ${a.tipo === "desconto" ? "texto-desconto" : "texto-amais"}">${icone("editar", "ic--sm")}<span>${textoAjuste(a)} · ${Fomito.esc(a.motivo)}</span></div>` : "")
    + (pagoAntes(p) ? `<div class="pedido__situacao pedido__situacao--concluido">${icone("check", "ic--sm")}<span>Pagamento recebido: <b>${moeda(Fomito.pedidos.valorPago(p))}</b> em ${String(forma).toLowerCase()}${p.trocoDado ? `, troco de ${moeda(p.trocoDado)}` : ""} · ${Fomito.esc(p.pagoPor)} às ${Fomito.pedidos.hora(p.pagoEm)}. Não cobrar novamente.</span></div>` : "");
}

function cardPedido(p) {
  const forma = Fomito.formaPag(p.pag) || { icone: "dinheiro", nome: "Pagamento" };
  const acao = acaoDoPedido(p);
  const cobrar = Fomito.pedidos.aCobrar(p); // com o desconto ou acréscimo do pedido, se houver
  const pagamento = p.modo === "local"
    ? (p.pag
      ? `${icone(forma.icone, "ic--sm")}<span>${forma.nome} na retirada${p.pag === "dinheiro" && p.troco ? `<br>Troco para ${moeda(p.troco)}: separar <b>${moeda(p.troco - cobrar)}</b>` : ""}${p.telefone ? `<br>${p.telefone}` : ""}</span>`
      : `${icone("usuario", "ic--sm")}<span>Pagamento na retirada${p.telefone ? `<br>${p.telefone}` : ""}</span>`)
    : `${icone(forma.icone, "ic--sm")}<span>${forma.nome} na entrega${p.pag === "dinheiro" && p.troco ? `<br>Troco para ${moeda(p.troco)}: levar <b>${moeda(p.troco - cobrar)}</b>` : ""}</span>`;
  return `
    <div class="card pedido ${p.status === "novo" ? "pedido--novo" : ""} ${p.status === "cancelado" ? "pedido--cancelado" : ""}" data-pedido="${p.num}" title="Ver detalhes do pedido">
      <div class="entre"><span class="forte num">#${p.num}</span><span class="pequeno fraco">${idadePedido(p)}</span></div>
      <div class="entre pedido__cliente"><span class="forte" title="${Fomito.esc(nomeDoCliente(p))}">${nomeDoCliente(p)}</span>${seloDoPedido(p)}</div>
      <div class="pedido__itens">${p.itens.map((item) => `<div class="pedido__item"><span class="pedido__item-nome"><b class="num">${item[1]}×</b> ${nomeItem(item)}</span>${Fomito.ajustesItemHtml(item)}</div>`).join("")}</div>
      ${!emAberto(p) || pagoAntes(p) ? "" : `<div class="pedido__pag">${pagamento}</div>`}
      ${seloPagamento(p)}${situacaoEntrega(p)}${motivoCancelado(p)}
      ${p.editadoEm && p.status === "novo" ? `<div class="pedido__editado">${icone("editar", "ic--sm")}<span>Editado${p.editadoPor ? ` por ${Fomito.esc(p.editadoPor)}` : ""} às ${Fomito.pedidos.hora(p.editadoEm)}</span></div>` : ""}
      ${p.whats && !["concluido", "cancelado"].includes(p.status) ? `<div class="pedido__whats">${icone("whatsapp", "ic--sm")}<span>WhatsApp enviado: ${p.whats}</span></div>` : ""}
      <div class="entre"><span class="preco">${p.ajustePedido && emAberto(p) ? `<s class="fraco pequeno">${moeda(totalPedido(p))}</s> ${moeda(cobrar)}` : moeda(totalPedido(p))}</span>
        <span class="linha" style="gap:6px">
          ${p.status === "cancelado" ? `<span class="tag tag--vermelho">Cancelado</span>` : ""}
          ${pagoAntes(p) && emAberto(p) ? `<span class="tag tag--verde">Pago</span>` : ""}
          ${podePagamento(p) ? `<button class="btn-icone ${p.ajustePedido ? "btn-icone--ativo" : ""}" data-pagamento="${p.num}" aria-label="Pagamento do pedido ${p.num}" title="Pagamento">${icone("moeda", "ic--sm")}</button>` : ""}
          ${!["novo", "cancelado"].includes(p.status) ? `<button class="btn-icone" data-cupom="${p.num}" aria-label="Imprimir cupom do pedido ${p.num}" title="Imprimir cupom">${icone("impressora", "ic--sm")}</button>` : ""}
          ${acao ? `<button class="btn ${p.status === "novo" ? "btn--primario" : "btn--contorno"} btn--sm" data-avancar="${p.num}">${acao.texto}</button>` : ""}
        </span>
      </div>
    </div>`;
}

/* ---------- Filtro do quadro (pedido do dono, 05/12/2026) ----------
   Só na tela, sobre o que já está carregado (Fomito.estado): o servidor não muda.
   Tipo (entrega, retirada, mesa), pagamento (a cobrar ou já pago), ordem da fila e busca
   (número do pedido ou da mesa, nome ou celular). Tipo, pagamento e ordem ficam lembrados por pessoa
   neste computador, como em Movimentações; a busca não (revisão independente: uma busca esquecida
   esconderia os pedidos novos). A barra é desenhada uma vez: a atualização de 3 s e o aviso do servidor
   redesenham só o quadro, então o texto da busca e o foco do campo não se perdem.
   Com filtro ligado, a barra fica destacada, a contagem da coluna mostra "2 de 5" e, se houver pedido
   em Novos escondido pelo filtro, a barra avisa com o botão "Mostrar tudo". */
const FILTRO_PED_PADRAO = { tipo: "", pagamento: "", ordem: "antigos", busca: "" };
const FILTRO_PED_OPCOES = {
  tipo: [["", "Todos"], ["entrega", "Entrega"], ["retirada", "Retirada"], ["mesa", "Comer no local"], ["frente", "Frente de caixa"]],
  pagamento: [["", "Todos"], ["cobrar", "A cobrar"], ["pago", "Já pago"]],
  ordem: [["antigos", "Mais antigos primeiro"], ["recentes", "Mais recentes primeiro"]],
};
let filtroPedAtual = null;
const chaveFiltroPed = () => `fomito.filtroPedidos.${usuarioLogado.usuario || usuarioLogado.nome || ""}`;
function filtroPed() {
  if (filtroPedAtual) return filtroPedAtual;
  filtroPedAtual = { ...FILTRO_PED_PADRAO };
  try { Object.assign(filtroPedAtual, JSON.parse(localStorage.getItem(chaveFiltroPed()) || "{}")); } catch { /* sem armazenamento */ }
  /* Valor salvo que não existe mais volta para o padrão */
  for (const k of ["tipo", "pagamento", "ordem"]) if (!FILTRO_PED_OPCOES[k].some(([id]) => id === filtroPedAtual[k])) filtroPedAtual[k] = FILTRO_PED_PADRAO[k];
  filtroPedAtual.busca = ""; // a busca não volta de uma visita anterior
  return filtroPedAtual;
}
const lembrarFiltroPed = () => {
  const { tipo, pagamento, ordem } = filtroPedAtual;
  try { localStorage.setItem(chaveFiltroPed(), JSON.stringify({ tipo, pagamento, ordem })); } catch { /* sem armazenamento */ }
};
/* Escondendo: algum filtro tira cartões do quadro (a ordem só muda a posição) */
const filtroPedEscondendo = () => { const f = filtroPed(); return !!(f.tipo || f.pagamento || f.busca.trim()); };
const filtroPedLigado = () => filtroPedEscondendo() || filtroPed().ordem !== FILTRO_PED_PADRAO.ordem;
function mudarFiltroPed(mudanca) {
  Object.assign(filtroPed(), mudanca);
  lembrarFiltroPed();
  renderPedidos();
}
/* "Limpar filtros" e "Mostrar tudo": o campo de busca é apagado e perde o foco antes de redesenhar
   (no Safari o clique no botão nem sempre tira o foco do campo, e o texto antigo ficava lá) */
function apagarBuscaPed() {
  const campo = $('[data-secao="pedidos"].secao [data-busca-ped]');
  if (!campo) return;
  campo.value = "";
  campo.blur();
}

/* Busca sem acento e sem diferença de maiúscula.
   "Mesa 5" ou "mesa 05": a mesa com esse número. Só números ("#12", "12"): número do pedido ou da mesa
   (começa com). O celular só entra com 4 números ou mais e sem "#" na frente, para "12" não trazer
   todo celular que tem 12. Texto: nome do cliente ou da comanda. */
const semAcentoPed = (t) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function casaBuscaPed(busca, { nums = [], mesa = null, nomes = [], fone = "" }) {
  const q = semAcentoPed(busca).trim();
  if (!q) return true;
  const mesaBuscada = q.match(/^mesa\s*0*(\d+)$/);
  if (mesaBuscada) return mesa != null && Number(mesa) === Number(mesaBuscada[1]);
  const digitos = q.replace(/[\s#().\-+º°]/g, "");
  if (/^\d+$/.test(digitos)) {
    const sem0 = digitos.replace(/^0+(?=\d)/, "");
    if (nums.some((n) => n != null && String(n).startsWith(sem0))) return true;
    return !q.startsWith("#") && digitos.length >= 4 && String(fone || "").replace(/\D/g, "").includes(digitos);
  }
  return nomes.some((n) => semAcentoPed(n).includes(q));
}

/* Cada cartão do quadro vira { html, tempo, tipo, pag, busca }. pag: "cobrar", "pago" ou null (cancelado e convênio) */
function pagDoPedido(p) {
  if (p.status === "cancelado" || p.pag === "convenio") return null;
  if (pagoAntes(p) || p.status === "concluido") return "pago";
  return "cobrar";
}
const itemPedido = (p, tempo = p.criadoEm) => ({
  html: cardPedido(p), tempo, tipo: p.modo === "entrega" ? "entrega" : p.origem === "frente" ? "frente" : "retirada", pag: pagDoPedido(p),
  busca: { nums: [p.num], nomes: [nomeDoCliente(p)], fone: p.telefone },
});
const buscaComanda = (c, extra = []) => ({ nums: [c.mesa, ...extra], mesa: c.mesa, nomes: [c.nome], fone: c.telefone });
const itemRodada = (x) => ({ html: cardRodada(x), tempo: x.r.hora || 0, tipo: "mesa", pag: "cobrar", busca: { ...buscaComanda(x.c), nomes: [x.c.nome, x.r.nome] } });

function passaFiltroPed(item) {
  const f = filtroPed();
  return (!f.tipo || item.tipo === f.tipo) && (!f.pagamento || item.pag === f.pagamento) && casaBuscaPed(f.busca, item.busca);
}

/* A barra fica acima do quadro, no mesmo padrão dos filtros de Movimentações */
function barraFiltroPedidos() {
  const chips = (campo) => `<div class="filtros-forma">${FILTRO_PED_OPCOES[campo].map(([id, nome]) => `<button type="button" class="chip-forma" data-filtro-ped="${campo}" data-valor="${id}" aria-pressed="false">${nome}</button>`).join("")}</div>`;
  return `
    <div class="card painel-card fin-filtros ped-filtros">
      <div class="fin-filtros__linha">
        <div class="fin-filtro"><span>Tipo</span>${chips("tipo")}</div>
        <div class="fin-filtro"><span>Pagamento</span>${chips("pagamento")}</div>
        <label class="fin-filtro"><span>Ordem</span><select class="input" data-ordem-ped>${FILTRO_PED_OPCOES.ordem.map(([id, nome]) => `<option value="${id}">${nome}</option>`).join("")}</select></label>
        <label class="fin-filtro fin-filtro--busca"><span>Buscar</span><div class="fech-busca">${icone("busca", "ic--sm")}<input class="input" type="search" maxlength="60" placeholder="Número, nome ou celular" data-busca-ped></div></label>
        <button type="button" class="link pequeno ped-filtros__limpar" data-limpar-ped hidden>Limpar filtros</button>
      </div>
      <div class="ped-filtros__aviso" data-aviso-escondidos hidden>${icone("info", "ic--sm")}<span data-aviso-escondidos-texto></span><button type="button" class="link pequeno" data-mostrar-tudo-ped>Mostrar tudo</button></div>
    </div>`;
}
/* Acende os chips escolhidos sem redesenhar a barra (o campo de busca com o foco fica como está).
   novosEscondidos: pedidos da coluna Novos que o filtro está escondendo (aviso com "Mostrar tudo") */
function atualizarBarraPedidos(novosEscondidos = 0) {
  const barra = $('[data-secao="pedidos"].secao .ped-filtros');
  if (!barra) return;
  const f = filtroPed();
  $$("[data-filtro-ped]", barra).forEach((b) => {
    const ativo = f[b.dataset.filtroPed] === b.dataset.valor;
    b.classList.toggle("ativo", ativo);
    b.setAttribute("aria-pressed", String(ativo));
  });
  const ordem = $("[data-ordem-ped]", barra);
  if (ordem.value !== f.ordem) ordem.value = f.ordem; // mexer no value sem precisar fecha a lista aberta em alguns navegadores
  const campo = $("[data-busca-ped]", barra);
  if (document.activeElement !== campo && campo.value !== f.busca) campo.value = f.busca;
  $("[data-limpar-ped]", barra).hidden = !filtroPedLigado();
  barra.classList.toggle("ped-filtros--ligado", filtroPedEscondendo());
  const aviso = $("[data-aviso-escondidos]", barra);
  aviso.hidden = !novosEscondidos;
  $("[data-aviso-escondidos-texto]", aviso).textContent = novosEscondidos === 1 ? "1 pedido novo escondido pelo filtro" : `${novosEscondidos} pedidos novos escondidos pelo filtro`;
}
document.addEventListener("click", (e) => {
  const chip = e.target.closest?.("[data-filtro-ped]");
  if (chip) return mudarFiltroPed({ [chip.dataset.filtroPed]: chip.dataset.valor });
  if (e.target.closest?.("[data-limpar-ped]")) { apagarBuscaPed(); return mudarFiltroPed({ ...FILTRO_PED_PADRAO }); }
  /* Mostrar tudo: tira o que esconde cartões e mantém a ordem escolhida */
  if (e.target.closest?.("[data-mostrar-tudo-ped]")) { apagarBuscaPed(); mudarFiltroPed({ tipo: "", pagamento: "", busca: "" }); }
});
document.addEventListener("change", (e) => { if (e.target.matches?.("[data-ordem-ped]")) mudarFiltroPed({ ordem: e.target.value }); });
document.addEventListener("input", (e) => { if (e.target.matches?.("[data-busca-ped]")) mudarFiltroPed({ busca: e.target.value.slice(0, 60) }); });

/* Uma coluna: com cartões escondidos pelo filtro, a contagem mostra "2 de 5"; sem nada que passe, diz que é o filtro */
let novosEscondidosPed = 0;
function colunaHtml(c, itens, vazio) {
  const visiveis = itens.filter(passaFiltroPed);
  const escondidos = itens.length - visiveis.length;
  if (c.id === "novo") novosEscondidosPed = escondidos;
  return `
    <div class="coluna" style="--cor-coluna:${c.cor}">
      <div class="coluna__topo"><h3>${c.titulo}</h3><span class="coluna__qtd ${escondidos ? "coluna__qtd--filtro" : ""}" ${escondidos ? `title="${escondidos} escondido${escondidos === 1 ? "" : "s"} pelo filtro"` : ""}>${escondidos ? `${visiveis.length} de ${itens.length}` : visiveis.length}</span></div>
      ${visiveis.map((x) => x.html).join("") || `<p class="vazio-coluna">${escondidos ? "Nenhum pedido com estes filtros" : vazio}</p>`}
    </div>`;
}

function quadroPedidos() {
  const todos = lerPedidos();
  const recentes = filtroPed().ordem === "recentes";
  const porTempo = (a, b) => (recentes ? b.tempo - a.tempo : a.tempo - b.tempo);
  return colunas.map((c) => {
    const lista = todos.filter((p) => c.status.includes(p.status));
    /* Aguardando pagamento: uma ficha por mesa com pedido já servido e a conta ainda aberta.
       Quem pediu a conta continua vindo primeiro; depois, pela hora em que foi servido, na ordem escolhida */
    if (c.id === "pagamento") {
      const servidoEm = (m) => Math.max(...m.rodadas.filter((r) => r.status === "servido").map((r) => r.servidoEm || r.hora || 0));
      const mesas = mesasAguardandoPagamento().map((m) => ({ html: cardMesaAguardando(m), tempo: servidoEm(m), conta: m.pediuConta ? 1 : 0, tipo: "mesa", pag: "cobrar", busca: buscaComanda(m) }));
      return colunaHtml(c, mesas.sort((a, b) => b.conta - a.conta || porTempo(a, b)), "Nenhuma mesa");
    }
    /* Concluídos: entregas e balcão finalizados + comandas das mesas com a conta fechada.
       É um histórico: o mais recente fica sempre em cima, qualquer que seja a ordem da fila */
    if (c.id === "concluido") {
      const fechadas = Fomito.comandas.fechadas();
      const canceladas = Fomito.estado.comandas?.canceladas || [];
      const itens = [
        ...lista.map((p) => itemPedido(p, p.entregueEm || p.canceladoEm || p.criadoEm)),
        ...fechadas.map((f) => ({ html: cardComandaFechada(f), tempo: f.fechadaEm, tipo: "mesa", pag: f.forma === "convenio" ? null : "pago", busca: buscaComanda(f, [f.numero]) })),
        ...canceladas.map((f) => ({ html: cardComandaCancelada(f), tempo: f.fechadaEm, tipo: "mesa", pag: null, busca: buscaComanda(f, [f.numero]) })),
      ].sort((a, b) => b.tempo - a.tempo);
      return colunaHtml(c, itens, "Nenhum pedido");
    }
    /* Novos, Em preparo e Pronto: pedidos das mesas (comandas) e de entrega/retirada juntos, pela hora do pedido */
    const itens = [...rodadasDaColuna(c.id).map(itemRodada), ...lista.map((p) => itemPedido(p))].sort(porTempo);
    return colunaHtml(c, itens, "Nenhum pedido");
  }).join("");
}

function renderPedidos() {
  const secao = $('[data-secao="pedidos"].secao');
  /* A moldura (ação, filtro, setas e o quadro) é desenhada uma vez; depois só o miolo do quadro muda */
  if (!$(".ped-filtros", secao)) {
    secao.innerHTML = `
      <div class="pagina-acoes"><button class="btn btn--primario btn--sm" data-lancar-pedido>${icone("mais", "ic--sm")} Lançar pedido</button></div>
      ${barraFiltroPedidos()}
      <div class="kanban-topo" hidden>
        <span class="pequeno fraco">Arraste o quadro ou use as setas para ver as outras colunas</span>
        <button class="btn-icone" data-kanban-ir="-1" aria-label="Ver as colunas da esquerda" title="Colunas da esquerda">${icone("esquerda", "ic--sm")}</button>
        <button class="btn-icone" data-kanban-ir="1" aria-label="Ver as colunas da direita" title="Colunas da direita">${icone("seta", "ic--sm")}</button>
      </div>
      <div class="kanban"></div>`;
  }
  novosEscondidosPed = 0;
  $(".kanban", secao).innerHTML = quadroPedidos();
  atualizarBarraPedidos(novosEscondidosPed);
  /* Volta o quadro para onde estava (renderiza a cada 3 s) e mostra as setas se não couber */
  const quadro = $('[data-secao="pedidos"].secao .kanban');
  quadro.style.scrollBehavior = "auto";
  quadro.scrollLeft = rolagemKanban;
  quadro.style.scrollBehavior = "";
  quadro.onscroll = () => { rolagemKanban = quadro.scrollLeft; setasKanban(); };
  setasKanban();
  atualizarBadge();
}

/* ---------- Botão "Pagamento" do cartão ----------
   Administrador: escolhe entre registrar o pagamento, aplicar desconto, aplicar acréscimo ou remover o ajuste.
   Atendente: vai direto para registrar o pagamento. Pedido pago não cobra de novo na entrega nem na retirada. */
const MOTIVOS_AJUSTE = {
  desconto: ["Cortesia da casa", "Cliente fiel", "Atraso na entrega", "Produto com problema"],
  acrescimo: ["Item adicional solicitado", "Embalagem adicional", "Taxa de entrega diferenciada", "Ajuste de valor"],
};

async function janelaPagamentoPedido(p) {
  if (!p || !podePagamento(p)) return;
  const acao = Fomito.ajusteValor.permitido() ? await escolherAcaoPagamento(p) : "pagar";
  if (!acao) return;
  if (acao === "pagar") return registrarPagamentoPedido(p);
  if (acao === "remover") {
    const nome = NOME_AJUSTE[p.ajustePedido.tipo].toLowerCase();
    if (!(await Fomito.confirmar(`Remover ${nome}`, `O pedido #${p.num} volta ao valor original de ${moeda(totalPedido(p))}.`, `Remover ${nome}`))) return;
    await Fomito.pedidos.ajustar(p.num, { remover: true });
    renderPedidos();
    return toast(`O ${nome} do pedido #${p.num} foi removido. Valor a cobrar: ${moeda(totalPedido(p))}.`, "check");
  }
  return janelaAjustePedido(p, acao);
}

/** Resumo do valor do pedido, usado nas janelas de pagamento */
function resumoValorPedido(p) {
  const a = p.ajustePedido;
  return `<div class="pilha" style="gap:4px">
    <div class="entre"><span class="suave">Valor do pedido</span><span class="num">${moeda(totalPedido(p))}</span></div>
    ${a ? `<div class="entre pequeno ${a.tipo === "desconto" ? "texto-desconto" : "texto-amais"}"><span>${textoAjuste(a)} · ${Fomito.esc(a.motivo)}</span><span class="num">${a.tipo === "desconto" ? "−" : "+"} ${moeda(a.valor)}</span></div>` : ""}
    <div class="entre"><span class="forte">Valor a cobrar</span><span class="preco">${moeda(Fomito.pedidos.aCobrar(p))}</span></div>
  </div>`;
}

/** Administrador: o que fazer no pagamento do pedido. Devolve "pagar" | "desconto" | "acrescimo" | "remover" | null */
function escolherAcaoPagamento(p) {
  let escolha = null;
  const a = p.ajustePedido;
  const opcoes = [
    ["pagar", "dinheiro", "Registrar pagamento", "O cliente realizou o pagamento agora. Na entrega ou na retirada, nada será cobrado."],
    ["desconto", "menos", a?.tipo === "desconto" ? "Alterar desconto" : "Aplicar desconto", "Reduz o valor a cobrar. O motivo é obrigatório."],
    ["acrescimo", "mais", a?.tipo === "acrescimo" ? "Alterar acréscimo" : "Aplicar acréscimo", "Aumenta o valor a cobrar. O motivo é obrigatório."],
    ...(a ? [["remover", "fechar", `Remover ${NOME_AJUSTE[a.tipo].toLowerCase()}`, "O pedido volta ao valor original."]] : []),
  ];
  return Fomito.dialogo({
    titulo: `Pagamento do pedido #${p.num}`,
    topo: `${resumoValorPedido(p)}
      <div class="pilha" style="gap:8px">${opcoes.map(([id, ic, titulo, desc]) => `
        <button type="button" class="opcao" data-acao-pagamento="${id}" style="justify-content:flex-start;text-align:left">
          <span class="opcao__icone">${icone(ic, "ic--sm")}</span>
          <span class="pilha" style="gap:0"><span class="opcao__titulo">${titulo}</span><span class="pequeno fraco">${desc}</span></span>
        </button>`).join("")}</div>`,
    cancelar: "Fechar",
  }, (camada) => {
    camada.querySelector("[type=submit]").hidden = true;
    camada.addEventListener("click", (e) => {
      const b = e.target.closest("[data-acao-pagamento]");
      if (b) { escolha = b.dataset.acaoPagamento; camada.querySelector("[data-cancelar]").click(); }
    });
  }).then(() => escolha);
}

/** Administrador: desconto ou acréscimo em R$ ou %, com motivo. Substitui o ajuste anterior, se houver. */
async function janelaAjustePedido(p, tipo) {
  const total = totalPedido(p);
  const nome = NOME_AJUSTE[tipo];
  const atual = p.ajustePedido?.tipo === tipo ? p.ajustePedido : null;
  const outro = p.ajustePedido && !atual ? p.ajustePedido : null;
  const calcular = ({ modo, valor }) => {
    const n = Fomito.valor(valor);
    return Math.round((modo === "percentual" ? (total * n) / 100 : n) * 100) / 100;
  };
  const valido = (v) => v > 0 && (tipo === "desconto" ? v < total : v <= 200);
  const previa = (r) => {
    const v = calcular(r);
    return valido(v)
      ? `<div class="ajuste-dif ${tipo === "desconto" ? "ajuste-dif--desconto" : "ajuste-dif--amais"}"><span>${nome}</span><strong class="num">${tipo === "desconto" ? "−" : "+"} ${moeda(v)}</strong></div>
         <div class="entre"><span class="forte">Novo valor a cobrar</span><span class="preco">${moeda(total + (tipo === "desconto" ? -v : v))}</span></div>`
      : `<span class="pequeno fraco">Informe o ${nome.toLowerCase()} para visualizar o novo valor.</span>`;
  };
  const r = await Fomito.dialogo({
    titulo: `${atual ? "Alterar" : "Aplicar"} ${nome.toLowerCase()} · pedido #${p.num}`,
    topo: `<div class="entre"><span class="suave">Valor do pedido</span><span class="preco">${moeda(total)}</span></div>
      ${outro ? `<p class="pequeno fraco">O ${NOME_AJUSTE[outro.tipo].toLowerCase()} atual (${moeda(outro.valor)}) será substituído.</p>` : ""}`,
    campos: [
      { id: "modo", rotulo: `${nome} em`, tipo: "select", opcoes: [["valor", "R$ (valor)"], ["percentual", "% (porcentagem)"]], valor: atual?.percentual ? "percentual" : "valor" },
      { id: "valor", rotulo: "Valor", tipo: "moeda", obrigatorio: true, valor: atual ? String(atual.percentual ?? atual.valor).replace(".", ",") : "", placeholder: "Ex.: 5,00 ou 10",
        validar: (v) => (Fomito.valor(v) > 0 ? null : `Informe o valor do ${nome.toLowerCase()}.`) },
      { id: "motivo", rotulo: "Motivo", obrigatorio: true, valor: atual?.motivo || "", placeholder: tipo === "desconto" ? "Ex.: cliente fiel, atraso na entrega" : "Ex.: item adicional solicitado", max: 200,
        validar: (v) => (v.length >= 3 ? null : `Informe o motivo do ${nome.toLowerCase()}.`),
        ajuda: MOTIVOS_AJUSTE[tipo].map((m) => `<button type="button" class="link" data-motivo-ajuste="${Fomito.esc(m)}">${m}</button>`).join(" · ") },
    ],
    confirmar: `${atual ? "Salvar" : "Aplicar"} ${nome.toLowerCase()}`,
    foco: false,
    aoDigitar: (v, camada) => { camada.querySelector("#previaAjuste").innerHTML = previa(v); },
  }, (camada) => {
    camada.querySelector(".form-erro").insertAdjacentHTML("beforebegin", `<div id="previaAjuste" class="pilha" style="gap:6px"></div>`);
    const ler = () => ({ modo: camada.querySelector("#dlg-modo").value, valor: camada.querySelector("#dlg-valor").value });
    camada.querySelector("#previaAjuste").innerHTML = previa(ler());
    camada.querySelector("#dlg-modo").addEventListener("change", () => { camada.querySelector("#previaAjuste").innerHTML = previa(ler()); });
    camada.addEventListener("click", (e) => {
      const m = e.target.closest("[data-motivo-ajuste]");
      if (m) camada.querySelector("#dlg-motivo").value = m.dataset.motivoAjuste;
    });
  });
  if (!r) return;
  if (!valido(calcular(r))) return toast(tipo === "desconto" ? "O desconto deve ser menor que o valor do pedido." : "O acréscimo não pode ultrapassar R$ 200,00.", "info");
  const novo = await Fomito.pedidos.ajustar(p.num, { tipo, modo: r.modo, valor: r.valor, motivo: r.motivo });
  renderPedidos();
  toast(`${textoAjuste(novo.ajustePedido)} aplicado ao pedido #${p.num}. Valor a cobrar: ${moeda(novo.aCobrar)}.`, "check");
}

/** Administrador ou atendente: o cliente pagou antes do fim. O valor entra no caixa agora. */
async function registrarPagamentoPedido(p) {
  const r = await janelaPagamento({
    titulo: `Registrar pagamento · pedido #${p.num}`,
    subtitulo: p.cliente,
    total: Fomito.pedidos.aCobrar(p),
    rotuloTotal: p.ajustePedido ? `Valor a cobrar (${textoAjuste(p.ajustePedido).toLowerCase()})` : "Valor do pedido",
    combinado: p.pag ? `Forma informada pelo cliente: ${Fomito.esc(Fomito.formaPag(p.pag)?.nome || "-")}${p.pag === "dinheiro" && p.troco ? `, troco para ${moeda(p.troco)}` : ""}` : "",
    forma: p.pag || "",
    trocoCombinado: p.troco,
    botao: "Registrar pagamento",
    canal: p.modo === "entrega" ? "entrega" : "balcao", antecipado: !!p.painel, // lote 8: "Pago no app" só em pedido lançado pela loja
  });
  if (!r) return;
  /* esperado (revisão da Etapa 3): o valor que a janela mostrava; se o pedido mudou nesse meio tempo, o servidor recusa */
  const pago = await Fomito.pedidos.pagar(p.num, { forma: r.forma, recebido: r.recebido, caixa: r.caixa, esperado: Fomito.pedidos.aCobrar(p) });
  renderPedidos();
  toast(`Pagamento do pedido #${p.num} registrado: ${moeda(pago.aCobrar)}${pago.trocoDado ? `, troco de ${moeda(pago.trocoDado)}` : ""}.`, "check");
}

/* Quadro de Pedidos mais largo que a tela: rola para o lado (setas, arrastar ou Shift + roda) */
let rolagemKanban = 0;
function setasKanban() {
  const quadro = $('[data-secao="pedidos"].secao .kanban');
  const topo = $('[data-secao="pedidos"].secao .kanban-topo');
  if (!quadro || !topo) return;
  const max = quadro.scrollWidth - quadro.clientWidth;
  topo.hidden = max <= 2;
  topo.querySelector('[data-kanban-ir="-1"]').disabled = quadro.scrollLeft <= 2;
  topo.querySelector('[data-kanban-ir="1"]').disabled = quadro.scrollLeft >= max - 2;
}
window.addEventListener("resize", setasKanban);
document.addEventListener("click", (e) => {
  const seta = e.target.closest("[data-kanban-ir]");
  if (!seta) return;
  const quadro = $('[data-secao="pedidos"].secao .kanban');
  const coluna = quadro.querySelector(".coluna");
  quadro.scrollLeft += Number(seta.dataset.kanbanIr) * ((coluna?.offsetWidth || 300) + 14);
});
/* Arrastar o quadro com o mouse (o clique do arrasto não abre o pedido embaixo) */
(() => {
  let arrasto = null;
  document.addEventListener("pointerdown", (e) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || e.target.closest("button, a, input, select, textarea")) return;
    const quadro = e.target.closest(".kanban");
    if (quadro && quadro.scrollWidth - quadro.clientWidth > 2) arrasto = { quadro, x: e.clientX, inicio: quadro.scrollLeft, moveu: false };
  });
  document.addEventListener("pointermove", (e) => {
    if (!arrasto) return;
    const dx = e.clientX - arrasto.x;
    if (!arrasto.moveu && Math.abs(dx) < 6) return;
    if (!arrasto.moveu) { arrasto.moveu = true; arrasto.quadro.classList.add("arrastando"); }
    arrasto.quadro.scrollLeft = arrasto.inicio - dx;
  });
  const soltar = () => {
    if (!arrasto) return;
    const { quadro, moveu } = arrasto;
    arrasto = null;
    quadro.classList.remove("arrastando");
    if (!moveu) return;
    const engolir = (ev) => { ev.stopPropagation(); ev.preventDefault(); };
    document.addEventListener("click", engolir, { capture: true, once: true });
    setTimeout(() => document.removeEventListener("click", engolir, { capture: true }), 0);
  };
  document.addEventListener("pointerup", soltar);
  document.addEventListener("pointercancel", soltar);
})();

/* As mensagens de WhatsApp saem do servidor: recebido, em preparo (ao aceitar),
   saiu para entrega e entregue (pelo motoboy). */
document.addEventListener("click", async (e) => {
  const reimprimir = e.target.closest("[data-cupom]");
  if (reimprimir) return mostrarCupom(Fomito.pedidos.doNumero(reimprimir.dataset.cupom), false);
  const pagamentoPedido = e.target.closest("[data-pagamento]");
  if (pagamentoPedido) return janelaPagamentoPedido(Fomito.pedidos.doNumero(pagamentoPedido.dataset.pagamento));

  const b = e.target.closest("[data-avancar]");
  if (!b) return;
  const antes = Fomito.pedidos.doNumero(b.dataset.avancar);
  const acao = acaoDoPedido(antes);
  if (!acao) return;
  const aceitou = antes.status === "novo";
  /* Sem caixa aberto (ou com o de ontem para aceitar), avisa antes de tentar */
  if (!Fomito.turno.conferir({ novo: aceitou })) return;
  /* Cliente retirou no balcão: antes de concluir, registra como pagou (vai para o caixa) */
  let pagamento;
  if (acao.proximo === "concluido" && !pagoAntes(antes)) { // pago antes (botão "Pagamento"): só confirma a retirada
    pagamento = await janelaRetirada(antes);
    if (!pagamento) return;
  }
  let p;
  try { p = await Fomito.pedidos.avancar(antes.num, pagamento, antes.status); }
  catch (err) {
    /* 409: o pedido mudou em outro aparelho (ex.: "Este pedido já foi pago. Não cobre o cliente de novo."): avisa e atualiza */
    toast(err.message || "Não foi possível concluir a operação. Tente novamente.", "info");
    if (err.status === 409) { await Fomito.sincronizar().catch(() => {}); pedidosSincronizados(); renderPedidos(); }
    return;
  }
  pedidosSincronizados();
  renderPedidos();

  if (aceitou && Fomito.config.ler().impressao.aoAceitar) mostrarCupom(p, true);
  else if (p.status === "pronto" && p.modo === "entrega") toast(`Pedido #${p.num} pronto. Os motoboys foram avisados.`, "sino");
  else if (p.status === "pronto") toast(`Pedido #${p.num} pronto para o cliente retirar`, "sino");
  else if (p.status === "concluido" && p.pagoAntes) toast(`Pedido #${p.num} retirado. Já estava pago.`, "check");
  else if (p.status === "concluido") toast(`Pedido #${p.num} retirado${p.trocoDado ? ` · troco ${moeda(p.trocoDado)}` : ""}. Pagamento no caixa.`, "check");
  else toast(`Pedido #${p.num} atualizado`, "check");
});

/* "Cliente retirou": como ele pagou no balcão. Convênio não cobra. */
function janelaRetirada(p) {
  const total = p.pag === "convenio" ? totalPedido(p) : Fomito.pedidos.aCobrar(p); // com o desconto ou acréscimo do pedido, se houver
  return janelaPagamento({
    titulo: `Confirmar retirada · pedido #${p.num}`,
    subtitulo: p.cliente,
    total,
    ...(p.ajustePedido ? { rotuloTotal: `Valor a cobrar (${textoAjuste(p.ajustePedido).toLowerCase()})` } : {}),
    combinado: p.pag ? `Forma informada pelo cliente: ${Fomito.esc(Fomito.formaPag(p.pag)?.nome || "-")}${p.pag === "dinheiro" && p.troco ? `, troco para ${moeda(p.troco)}` : ""}` : "Pagamento na retirada",
    forma: p.pag === "convenio" ? "convenio" : p.pag || "",
    trocoCombinado: p.troco,
    botao: p.pag === "convenio" ? "Confirmar retirada" : "Confirmar recebimento e retirada",
    ajuste: p.pag !== "convenio", // desconto ou valor a mais, com motivo (item 20)
  }).then((r) => r && { forma: r.forma, recebido: r.recebido, ajuste: r.ajuste, caixa: r.caixa, esperado: total }); // esperado: o valor mostrado (revisão da Etapa 3)
}

/**
 * Janela de pagamento do painel (igual ao motoboy e ao garçom): forma, e no dinheiro
 * o valor recebido é OBRIGATÓRIO e o troco é calculado; se faltar, não deixa confirmar.
 * valorEditavel: o valor pode ser menor (pagar uma parte), até "total".
 * ajuste: mostra "Cobrar outro valor" (desconto ou a mais, com motivo; item 20).
 * descontoConvenio: pagando menos que o total, escolhe entre deixar a diferença em aberto
 *   ou dar de desconto e quitar (com motivo).
 * Devolve { forma, valor, recebido, obs, ajuste, desconto } ou null se fechar a janela.
 */
function janelaPagamento({ titulo, subtitulo = "", total, rotuloTotal = "Valor do pedido", combinado = "", forma = "", trocoCombinado = null, botao = "Confirmar", valorEditavel = false, observacao = false, ajuste = false, descontoConvenio = false, canal = "balcao", antecipado = false, avisarForma = true }) {
  const arred = (n) => Math.round(n * 100) / 100;
  const numero = (t) => Fomito.valor(t); // aceita "50,00" e "50.00"
  const convenio = forma === "convenio";
  const formas = Fomito.formasDoCanal(canal, { antecipado }); // lote 8: as formas ligadas do canal no cadastro
  /* Lote 9c (revisão): começa na forma informada só se ela vale neste canal; desligada depois (ou de outro canal) → escolher outra */
  const formaVale = !forma || convenio || formas.some((f) => f.id === forma);
  const r = { forma: formaVale ? forma : "", recebido: "", valor: total.toFixed(2).replace(".", ","), obs: "", quitar: false, motivo: "", caixa: null };
  /* Em qual caixa entra (caixas do restaurante): já vem o da pessoa; dá para trocar */
  const CR = Fomito.caixasReceber;
  const pessoa = usuarioLogado.nome;
  r.caixa = CR.acertar(null, r.forma, pessoa);
  const AV = Fomito.ajusteValor;
  const aj = AV.novo();
  const comAjuste = ajuste && !convenio;
  const valor = () => (valorEditavel ? arred(numero(r.valor)) : comAjuste ? AV.cobrado(aj, total) : total);
  /* Convênio pago em parte: quanto ficaria faltando (em aberto ou de desconto) */
  const falta = () => (descontoConvenio && valor() > 0 && valor() < total - 0.005 ? arred(total - valor()) : 0);
  const notas = () => { const v = valor(); return [...new Set([trocoCombinado, Math.ceil(v / 10) * 10, Math.ceil(v / 50) * 50, Math.ceil(v / 100) * 100])].filter((n) => n && n > v).slice(0, 3); };
  const caixaAberto = () => !!Fomito.caixa.aberto();
  const problema = () => {
    if (!caixaAberto()) return "O caixa está fechado. Abra o caixa (menu Caixa) para registrar o pagamento.";
    if (comAjuste && AV.problema(aj, total)) return AV.problema(aj, total);
    if (!(valor() > 0)) return "Informe o valor.";
    if (valorEditavel && valor() > total + 0.005) return `O valor não pode ultrapassar ${moeda(total)}.`;
    if (falta() && r.quitar && r.motivo.trim().length < 3) return "Informe o motivo do desconto.";
    if (!r.forma) return "Selecione a forma de pagamento.";
    if (!convenio && CR.problema(r.forma, r.caixa, pessoa)) return CR.problema(r.forma, r.caixa, pessoa);
    if (r.forma !== "dinheiro") return null;
    if (!r.recebido) return "Informe o valor recebido em dinheiro para calcular o troco.";
    if (numero(r.recebido) < valor()) return `Faltam ${moeda(valor() - numero(r.recebido))} para cobrir o valor.`;
    return null;
  };
  const blocoTroco = () => {
    if (r.forma !== "dinheiro") return "";
    if (!r.recebido) return `<div class="troco-caixa aviso-campo">${icone("info", "ic--sm")}<span>Campo obrigatório: o troco é calculado a partir do valor recebido.</span></div>`;
    const v = numero(r.recebido);
    return v < valor()
      ? `<div class="troco-caixa erro"><span>Faltam</span><strong class="num">${moeda(valor() - v)}</strong></div>`
      : `<div class="troco-caixa"><span>Troco a devolver</span><strong class="num">${moeda(v - valor())}</strong></div>`;
  };
  const areaConfirmar = () => {
    const erro = problema();
    const mostrar = erro && (r.recebido !== "" || !caixaAberto() || /caixa/i.test(erro) && !!r.forma || (valorEditavel && (valor() > total + 0.005 || !(valor() > 0))) || (comAjuste && aj.aberto && String(aj.cobrado).trim() !== "") || (falta() && r.quitar));
    const texto = comAjuste && AV.mudou(aj, total) ? `${botao} · ${moeda(valor())}` : falta() && r.quitar ? `${botao} e quitar` : botao;
    return `${mostrar ? `<p class="form-erro">${erro}</p>` : ""}
      <button class="btn btn--primario btn--bloco" data-confirmar ${erro ? "disabled" : ""}>${icone("check", "ic--sm")} ${texto}</button>`;
  };
  /* Convênio: pagou menos que o devido. A diferença fica em aberto (como antes) ou vira desconto e quita. */
  const blocoFalta = () => {
    const f = falta();
    if (!f) return "";
    return `
      <div class="campo"><span class="rotulo-campo">Como tratar a diferença de ${moeda(f)}?</span>
        <div class="escolha-falta">
          <button type="button" class="opcao ${!r.quitar ? "ativa" : ""}" data-quitar="0"><span class="opcao__titulo pequeno">Deixar em aberto</span><span class="pequeno fraco">Mantém o valor para o próximo acerto</span></button>
          <button type="button" class="opcao ${r.quitar ? "ativa" : ""}" data-quitar="1"><span class="opcao__titulo pequeno">Conceder desconto</span><span class="pequeno fraco">Quita o convênio agora</span></button>
        </div></div>
      ${r.quitar ? `
        <div class="ajuste-dif ajuste-dif--desconto"><span>Desconto</span><strong class="num">− ${moeda(f)}</strong></div>
        <div class="campo"><label for="motivoDesconto">Motivo do desconto <span class="obrigatorio">*</span></label>
          <input class="input" id="motivoDesconto" maxlength="200" placeholder="Ex.: arredondamento da conta autorizado pelo proprietário" value="${r.motivo.replace(/"/g, "&quot;")}"></div>` : ""}`;
  };

  return new Promise((resolver) => {
    const camada = document.createElement("div");
    camada.className = "sobreposicao sobreposicao--centro";
    document.body.appendChild(camada);
    let enviado = false;
    const fechar = (resultado) => { camada.remove(); document.removeEventListener("keydown", tecla); resolver(resultado); };
    const tecla = (e) => { if (e.key === "Escape") fechar(null); };
    document.addEventListener("keydown", tecla);
    const desenhar = () => {
      camada.innerHTML = `
        <div class="folha receber" style="--largura:460px">
          <div class="folha__topo"><div class="pilha" style="gap:2px"><h2>${Fomito.esc(titulo)}</h2><span class="pequeno suave">${Fomito.esc(subtitulo)}</span></div><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
          <div class="receber__total"><span class="rotulo">${rotuloTotal}</span><span class="preco">${moeda(total)}</span>${combinado ? `<span class="pequeno suave">${combinado}</span>` : ""}</div>
          ${comAjuste ? AV.html(aj, total) : ""}
          ${valorEditavel ? `
            <div class="campo"><label for="valorPagamento">Valor pago pelo cliente agora</label>
              <input class="input num" id="valorPagamento" inputmode="decimal" value="${r.valor}">
              <span class="pequeno fraco">Para pagamento parcial, reduza o valor.</span></div>` : ""}
          ${descontoConvenio ? `<div id="blocoFalta" class="pilha" style="gap:10px">${blocoFalta()}</div>` : ""}
          ${convenio
            ? `<div class="aviso aviso--convenio">${icone("conta", "ic--sm")}<span><b>Convênio:</b> não realize cobrança. O valor será lançado na conta do cliente na loja.</span></div>`
            : `${formaVale || !avisarForma ? "" : `<div class="aviso">${icone("info", "ic--sm")}<span>A forma ${Fomito.esc(Fomito.nomeForma(forma))} foi desligada; escolha outra.</span></div>`}
              <div class="campo"><span class="rotulo-campo">Forma de pagamento</span>
                <div class="formas-painel">
                  ${formas.map((f) => `<button class="opcao ${r.forma === f.id ? "ativa" : ""}" data-forma="${f.id}"><span class="opcao__icone">${icone(f.icone, "ic--sm")}</span><span class="opcao__titulo pequeno">${Fomito.esc(f.nome)}</span></button>`).join("")}
                </div></div>
              ${CR.html(r.forma, pessoa, r.caixa)}`}
          ${r.forma === "dinheiro" ? `
            <div class="campo"><label for="recebidoPagamento">Valor recebido em dinheiro <span class="obrigatorio">*</span></label>
              <input class="input num ${r.recebido ? "" : "input--pendente"}" id="recebidoPagamento" inputmode="decimal" placeholder="Valor entregue pelo cliente" value="${r.recebido}">
              <div class="notas" id="notasPagamento">${botoesNotas()}</div>
            </div>
            <div id="caixaTroco">${blocoTroco()}</div>` : ""}
          ${observacao ? `<div class="campo"><label for="obsPagamento">Observação <span class="fraco">(opcional)</span></label><input class="input" id="obsPagamento" maxlength="200" value="${r.obs.replace(/"/g, "&quot;")}"></div>` : ""}
          <div id="areaConfirmar">${areaConfirmar()}</div>
        </div>`;
    };
    function botoesNotas() {
      return `<button data-nota="${valor()}">Valor exato</button>
        ${notas().map((n) => `<button data-nota="${n}">${moeda(n)}${n === trocoCombinado ? " (combinado)" : ""}</button>`).join("")}`;
    }
    const parcial = () => {
      if ($("#caixaTroco", camada)) $("#caixaTroco", camada).innerHTML = blocoTroco();
      if ($("#notasPagamento", camada)) $("#notasPagamento", camada).innerHTML = botoesNotas();
      $("#areaConfirmar", camada).innerHTML = areaConfirmar();
      $("#recebidoPagamento", camada)?.classList.toggle("input--pendente", !r.recebido);
      if (comAjuste) AV.atualizar(camada, aj, total);
    };
    /* Muda a escolha "em aberto / desconto" sem tirar o cursor do campo de valor */
    const desenharFalta = () => { const el = $("#blocoFalta", camada); if (el && !el.contains(document.activeElement)) el.innerHTML = blocoFalta(); };
    const confirmar = () => {
      if (problema() || enviado) return;
      enviado = true; // um clique só
      fechar({
        forma: r.forma, valor: valor(), recebido: r.forma === "dinheiro" ? arred(numero(r.recebido)) : null, obs: r.obs.trim(), caixa: convenio ? null : r.caixa,
        ajuste: comAjuste ? AV.paraEnviar(aj, total) : null,
        desconto: falta() && r.quitar ? { motivo: r.motivo.trim(), valor: falta() } : null,
      });
    };
    desenhar();
    camada.addEventListener("click", (e) => {
      if (e.target === camada || e.target.closest("[data-fechar]")) return fechar(null);
      const acao = comAjuste ? AV.clique(e, aj) : null;
      if (acao === "redesenhar") { desenhar(); return $("#ajusteCobrado", camada)?.focus(); }
      if (acao === "parcial") return parcial();
      const q = e.target.closest("[data-quitar]");
      if (q) { r.quitar = q.dataset.quitar === "1"; $("#blocoFalta", camada).innerHTML = blocoFalta(); parcial(); return r.quitar && $("#motivoDesconto", camada)?.focus(); }
      const f = e.target.closest("[data-forma]");
      if (f) { r.forma = f.dataset.forma; r.recebido = ""; r.caixa = CR.acertar(r.caixa, r.forma, pessoa); return desenhar(); }
      const cx = e.target.closest("[data-caixa-receber]");
      if (cx) { r.caixa = Number(cx.dataset.caixaReceber); return desenhar(); }
      const nota = e.target.closest("[data-nota]");
      if (nota) { r.recebido = Number(nota.dataset.nota).toFixed(2).replace(".", ","); $("#recebidoPagamento", camada).value = r.recebido; return parcial(); }
      if (e.target.closest("[data-confirmar]")) confirmar();
    });
    camada.addEventListener("input", (e) => {
      if (comAjuste && AV.digitou(e, aj)) return parcial();
      if (e.target.id === "recebidoPagamento") { r.recebido = e.target.value; parcial(); }
      if (e.target.id === "valorPagamento") { r.valor = e.target.value; desenharFalta(); parcial(); }
      if (e.target.id === "motivoDesconto") { r.motivo = e.target.value; parcial(); }
      if (e.target.id === "obsPagamento") r.obs = e.target.value;
    });
    camada.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input")) confirmar(); });
  });
}

/* Janela com a prévia do cupom de 80mm. Ao aceitar, já manda imprimir. */
function mostrarCupom(p, aoAceitar) {
  janelaCupom({
    titulo: aoAceitar ? (p.semCozinha ? "Pedido aceito" : "Pedido iniciado") : "Cupom do pedido",
    texto: alertas.textoCupom(comTotal(p)),
    imprimir: () => alertas.imprimirCupom(comTotal(p)),
    aoAceitar,
  });
}

/* Notinha da cozinha de uma rodada da mesa (pedido pelo QR Code ou pelo garçom) */
function mostrarCupomComanda(mesa, indice, aoAceitar) {
  const c = Fomito.comandas.daMesa(mesa);
  if (!c?.rodadas[indice]) return;
  janelaCupom({
    titulo: aoAceitar ? `${Fomito.comandas.mesaTexto(mesa)}: pedido iniciado` : `Comanda · ${Fomito.comandas.mesaTexto(mesa)}`,
    texto: alertas.textoCupomComanda(c, indice),
    imprimir: () => alertas.imprimirComanda(c, indice),
    aoAceitar,
  });
}

/* Janela com a prévia do cupom de 80mm. Ao aceitar, já manda imprimir. */
function janelaCupom({ titulo, texto, imprimir, aoAceitar }) {
  if (aoAceitar) imprimir();
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.innerHTML = `
    <div class="folha" style="--largura:420px;display:flex;flex-direction:column;gap:16px">
      <div class="folha__topo">
        <div class="pilha"><h2>${titulo}</h2>
          <span class="pequeno suave">${aoAceitar ? "Cupom enviado para a impressora térmica (80mm)." : "Prévia na largura da impressora térmica (80mm)."}</span></div>
        <button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button>
      </div>
      <div class="cupom"><pre>${texto.replace(/</g, "&lt;")}</pre></div>

      <div class="linha" style="gap:10px">
        <button class="btn btn--contorno" data-imprimir style="flex:1">${icone("impressora", "ic--sm")} ${aoAceitar ? "Imprimir novamente" : "Imprimir"}</button>
        <button class="btn btn--primario" data-fechar style="flex:1">Fechar</button>
      </div>
    </div>`;
  document.body.appendChild(camada);
  const fechar = () => { camada.remove(); document.removeEventListener("keydown", aoTeclar); };
  const aoTeclar = (e) => e.key === "Escape" && fechar();
  document.addEventListener("keydown", aoTeclar);
  camada.addEventListener("click", (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return fechar();
    if (e.target.closest("[data-imprimir]")) { imprimir(); toast("Cupom enviado para a impressora", "impressora"); }
  });
}

function atualizarBadge() {
  const novos = lerPedidos().filter((p) => p.status === "novo").length + rodadasDaColuna("novo").length;
  $("#badgeNovos").textContent = novos;
  $("#badgeNovos").hidden = !novos;
}

/* Som, aviso e o sino balançando quando o cliente pede pelo cardápio. */
function avisarPedidoNovo(texto) {
  atualizarBadge();
  if (!$('[data-secao="pedidos"].secao').hidden) renderPedidos();
  const tocou = alertas.tocarAlerta();
  toast(`${texto}${tocou ? "" : " (clique na tela para liberar o som)"}`, "sino");
  $("#btnAvisos").classList.add("tocando");
  setTimeout(() => $("#btnAvisos").classList.remove("tocando"), 2500);
}


/* ---------- 5. COMANDAS ----------
   Ficam em comandas.js (mesmas comandas do cliente e do garçom) */

/* ---------- 6. CARDÁPIO e CLIENTES ----------
   Ficam em arquivos próprios: cardapio.js, clientes.js e pedido.js */

/* ---------- 7. EQUIPE ----------
   O administrador cria o acesso de cada funcionário e escolhe o tipo:
   garçom (comandas das mesas) ou motoboy (entregas). */
const TIPOS_FUNCIONARIO = {
  atendente: {
    icone: "pedidos", sub: "Responsável pelos pedidos, pela expedição e pelo caixa",
    regras: [["check", "Acessa pelo Portal e é direcionado aos Pedidos do painel"], ["check", "Inicia o preparo e marca o pedido como pronto, repassando-o ao motoboy ou ao garçom"], ["check", "Lança pedidos e gerencia comandas, caixa e clientes"], ["sino", "Recebe o alerta sonoro de novo pedido"]],
    nao: "Não visualiza o faturamento, não altera o cardápio nem as configurações e não cria acessos",
  },
  garcom: {
    icone: "mesa", sub: "Atende as mesas pelas comandas",
    regras: [["check", "Acessa pelo Portal e é direcionado às comandas"], ["check", "Lança itens, serve os pedidos prontos e fecha a conta"], ["sino", "Recebe aviso quando um pedido da mesa fica pronto"]],
    nao: "Não acessa o painel, o financeiro nem as configurações",
  },
  motoboy: {
    icone: "entrega", sub: "Realiza as entregas e recebe o pagamento",
    regras: [["check", "Acessa pelo Portal e é direcionado às entregas"], ["check", "Visualiza os pedidos prontos separados por bairro, com o endereço em destaque"],["check", "Recebe o pagamento, informa o troco e finaliza a entrega"], ["sino", "Recebe aviso quando um pedido fica pronto para sair"]],
    nao: "Não acessa o painel, o financeiro nem as configurações",
  },
};
let tipoNovoFuncionario = "atendente";

function renderEquipe() {
  const usuarios = sessao.usuarios();
  const perfis = sessao.PERFIS;
  const tipo = TIPOS_FUNCIONARIO[tipoNovoFuncionario];
  const qtd = (perfil) => usuarios.filter((u) => u.perfil === perfil).length;
  $('[data-secao="equipe"].secao').innerHTML = `
    <div class="duas-colunas">
      <div class="card painel-card">
        <div class="painel-card__topo"><h3>Pessoas com acesso</h3><span class="pequeno fraco">${[["atendente", "atendente", "atendentes"], ["garcom", "garçom", "garçons"], ["motoboy", "motoboy", "motoboys"]].filter(([p]) => qtd(p)).map(([p, um, varios]) => `${qtd(p)} ${qtd(p) === 1 ? um : varios}`).join(" · ") || "Apenas o administrador"}</span></div>
        <div>
          ${usuarios.map((u) => `
            <div class="membro">
              <span class="avatar">${iniciais(u.nome)}</span>
              <div class="membro__info"><span class="forte">${u.nome}</span><span class="pequeno suave">Usuário: ${u.usuario}</span></div>
              <span class="tag tag--${perfis[u.perfil].cor}">${perfis[u.perfil].nome}</span>
              <span class="membro__acoes">
                <button class="btn-icone" data-editar-membro="${u.usuario}" aria-label="Editar ${u.nome}" title="Editar nome, usuário, tipo e senha">${icone("editar", "ic--sm")}</button>
                ${u.perfil !== "admin" ? `<button class="btn-icone" data-remover="${u.usuario}" aria-label="Remover ${u.nome}" title="Remover acesso">${icone("lixo", "ic--sm")}</button>` : ""}
              </span>
            </div>`).join("")}
        </div>
      </div>

      <form class="card painel-card" id="formFuncionario" novalidate>
        <h3>Novo funcionário</h3>
        <div class="campo">
          <span class="rotulo-campo">Tipo de funcionário</span>
          <div class="tipos-funcionario">
            ${Object.entries(TIPOS_FUNCIONARIO).map(([id, t]) => `
              <button type="button" class="opcao ${id === tipoNovoFuncionario ? "ativa" : ""}" data-tipo-funcionario="${id}">
                <span class="opcao__icone">${icone(t.icone)}</span>
                <span class="opcao__texto"><span class="opcao__titulo">${perfis[id].nome}</span><span class="opcao__sub">${t.sub}</span></span>
                <span class="opcao__radio"></span>
              </button>`).join("")}
          </div>
        </div>
        <div class="campo"><label for="gNome">Nome</label><input class="input" id="gNome" placeholder="${tipoNovoFuncionario === "motoboy" ? "Ex.: Pedro Alves" : "Ex.: Paula Souza"}"></div>
        <div class="form-grade">
          <div class="campo"><label for="gUsuario">Usuário</label><input class="input" id="gUsuario" placeholder="${tipoNovoFuncionario === "motoboy" ? "Ex.: pedro" : "Ex.: paula"}" autocomplete="off"></div>
          <div class="campo"><label for="gSenha">Senha</label><input class="input" id="gSenha" placeholder="Mínimo 4 caracteres" autocomplete="new-password"></div>
        </div>
        <p class="form-erro" id="gErro" hidden></p>
        <button class="btn btn--primario" type="submit">${icone("mais", "ic--sm")} Criar acesso de ${perfis[tipoNovoFuncionario].nome.toLowerCase()}</button>
        <div class="regras">
          <span class="rotulo">O que o ${perfis[tipoNovoFuncionario].nome.toLowerCase()} pode fazer</span>
          ${tipo.regras.map(([ic, texto]) => `<span class="regra">${icone(ic, "ic--sm")}${texto}</span>`).join("")}
          <span class="regra">${icone("fechar", "ic--sm")}${tipo.nao}</span>
        </div>
      </form>
    </div>`;

  /* O atendente só vê quem tem acesso: não cria nem remove */
  if (!ehAdmin) {
    $("#formFuncionario").remove();
    $$('[data-secao="equipe"].secao [data-remover], [data-secao="equipe"].secao [data-editar-membro]').forEach((b) => b.remove());
    return;
  }
  $("#formFuncionario").addEventListener("submit", async (e) => {
    e.preventDefault();
    const nome = $("#gNome").value.trim();
    const usuario = $("#gUsuario").value.trim().toLowerCase();
    const senha = $("#gSenha").value;
    const erro = !nome || !usuario ? "Preencha o nome e o usuário."
      : senha.length < 4 ? "A senha deve ter pelo menos 4 caracteres."
      : await sessao.criarUsuario({ nome, usuario, senha, perfil: tipoNovoFuncionario });
    if (erro) { $("#gErro").textContent = erro; $("#gErro").hidden = false; return; }
    renderEquipe();
    toast(`Acesso de ${perfis[tipoNovoFuncionario].nome.toLowerCase()} criado para ${nome}. Usuário: ${usuario}`, "equipe");
  });
  $('[data-secao="equipe"].secao').onclick = async (e) => {
    const tipoBotao = e.target.closest("[data-tipo-funcionario]");
    if (tipoBotao) { tipoNovoFuncionario = tipoBotao.dataset.tipoFuncionario; return renderEquipe(); }
    const editar = e.target.closest("[data-editar-membro]");
    if (editar) return editarMembro(editar.dataset.editarMembro);
    const b = e.target.closest("[data-remover]");
    if (!b) return;
    if (!(await Fomito.confirmar("Remover acesso?", `O usuário <b>${b.dataset.remover}</b> será desconectado imediatamente e não poderá mais acessar o sistema.`, "Remover acesso"))) return;
    await sessao.removerUsuario(b.dataset.remover);
    renderEquipe();
    toast("Acesso removido", "lixo");
  };
}

/* Editar um funcionário: nome, usuário de login, tipo e senha nova (opcional) */
function editarMembro(login) {
  const u = sessao.usuarios().find((x) => x.usuario === login);
  if (!u) return;
  const perfis = sessao.PERFIS;
  const euMesmo = u.usuario === usuarioLogado.usuario;
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.innerHTML = `
    <form class="folha" style="--largura:440px;display:flex;flex-direction:column;gap:14px" novalidate>
      <div class="folha__topo"><div class="linha" style="gap:12px"><span class="avatar">${iniciais(u.nome)}</span><div class="pilha" style="gap:0"><h2>Editar acesso</h2><span class="pequeno suave">${u.nome}${euMesmo ? " (você)" : ""}</span></div></div><button type="button" class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
      <div class="campo"><label for="eNome">Nome</label><input class="input" id="eNome" maxlength="60" value="${u.nome.replace(/"/g, "&quot;")}"></div>
      <div class="form-grade">
        <div class="campo"><label for="eUsuario">Usuário (para acesso)</label><input class="input" id="eUsuario" maxlength="30" autocomplete="off" value="${u.usuario}"></div>
        <div class="campo"><label for="ePerfil">Tipo</label><select class="input" id="ePerfil" ${euMesmo ? "disabled" : ""}>${Object.entries(perfis).map(([id, p]) => `<option value="${id}" ${id === u.perfil ? "selected" : ""}>${p.nome}</option>`).join("")}</select></div>
      </div>
      <div class="campo">
        <label for="eSenha">Senha nova <span class="fraco">(deixe em branco para manter)</span></label>
        <div class="campo-senha"><input class="input" id="eSenha" type="password" autocomplete="new-password" placeholder="Mínimo 4 caracteres"><button type="button" class="link pequeno" data-ver-senha>Mostrar</button></div>
      </div>
      ${u.perfil === "motoboy" ? `<p class="pequeno fraco">Ao alterar o nome, as entregas em rota e a bolsa de hoje passam para o novo nome.</p>` : ""}
      ${euMesmo ? `<p class="pequeno fraco">Não é possível alterar o seu próprio tipo de acesso.</p>` : ""}
      <p class="form-erro" id="eErro" hidden></p>
      <button class="btn btn--primario btn--bloco" type="submit" data-ok>${icone("check", "ic--sm")} Salvar alterações</button>
    </form>`;
  document.body.appendChild(camada);
  const form = camada.querySelector("form");
  camada.addEventListener("click", (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return camada.remove();
    const ver = e.target.closest("[data-ver-senha]");
    if (ver) { const i = $("#eSenha", camada); i.type = i.type === "password" ? "text" : "password"; ver.textContent = i.type === "password" ? "Mostrar" : "Ocultar"; }
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const nome = $("#eNome", camada).value.trim();
    const usuario = $("#eUsuario", camada).value.trim().toLowerCase();
    const senha = $("#eSenha", camada).value;
    const perfil = $("#ePerfil", camada).value;
    const mostrar = (t) => { $("#eErro", camada).textContent = t; $("#eErro", camada).hidden = false; };
    if (!nome || !usuario) return mostrar("Preencha o nome e o usuário.");
    if (senha && senha.length < 4) return mostrar("A nova senha deve ter pelo menos 4 caracteres.");
    const erro = await sessao.editarUsuario(u.usuario, { nome, usuario, perfil, senha });
    if (erro) return mostrar(erro);
    camada.remove();
    if (euMesmo) { usuarioLogado.nome = nome; usuarioLogado.usuario = usuario; $("#avatar").textContent = iniciais(nome); }
    renderEquipe();
    toast(senha ? `${nome}: dados e senha atualizados` : `${nome} atualizado`, "check");
  });
}

/* ---------- 8. CONFIGURAÇÕES ---------- */
let abaConfig = "marca";
let rascunho = null; // cópia das configurações enquanto o dono edita

/* "Restaurar" volta ao padrão SÓ a parte da aba aberta (antes voltava tudo, até as cores) */
const RESTAURAR = {
  marca: { nome: "cores e fontes", texto: "As cores e as fontes da marca serão restauradas ao padrão. O nome, a frase e a logo serão mantidos.",
    aplicar: (p) => { const { corPrincipal, corDestaque, fonteTitulo, fonteTexto } = p.marca; Object.assign(rascunho.marca, { corPrincipal, corDestaque, fonteTitulo, fonteTexto }); } },
  whatsapp: { nome: "mensagens", texto: "Os textos das mensagens automáticas serão restaurados ao padrão. A conexão do WhatsApp será mantida.",
    aplicar: (p) => { rascunho.whatsapp.modelos = p.whatsapp.modelos; } },
  impressao: { nome: "impressora e som", texto: "O cupom, a impressora e o som serão restaurados ao padrão.",
    aplicar: (p) => { rascunho.impressao = p.impressao; rascunho.som = p.som; } },
};

/* Abas de Configurações. "Caixa" (Etapa 1) abre a página do cadastro dos caixas (seção contas, financeiro.js),
   que mostra esta mesma barra no topo */
/* Etapa 5 · lote 5: "Loja e entrega" virou "Funcionamento" (o id "loja" continua) e a taxa e o tempo foram para "Entrega" */
const ABAS_CONFIG = [["marca", "paleta", "Sua marca"], ["whatsapp", "whatsapp", "WhatsApp"], ["impressao", "impressora", "Impressora e som"], ["loja", "loja", "Funcionamento"], ["entrega", "entrega", "Entrega"], ["caixa", "dinheiro", "Caixa"]];
const barraAbasConfig = (ativa) => `<nav class="abas">${ABAS_CONFIG.map(([id, ic, nome]) => `<button class="aba ${ativa === id ? "ativo" : ""}" data-aba="${id}">${icone(ic, "ic--sm")}${nome}</button>`).join("")}</nav>`;
/** Toque numa aba de Configurações, de qualquer uma das duas páginas */
function irAbaConfig(id) {
  if (id === "caixa") return abrirSecao("contas");
  if (id !== "entrega") rascunhoEntrega = null; // saiu da aba Entrega: o rascunho dela é esquecido (lote 5b)
  abaConfig = id;
  if (secaoAtual === "configuracoes") renderConfiguracoes(); else abrirSecao("configuracoes");
}

function renderConfiguracoes() {
  rascunho ||= Fomito.config.ler();
  $('[data-secao="configuracoes"].secao').innerHTML = `
    ${barraAbasConfig(abaConfig)}
    <div id="conteudoConfig">${{ marca: configMarca, whatsapp: configWhatsApp, impressao: configImpressao, loja: configLoja, entrega: configEntrega }[abaConfig]()}</div>
    <div class="barra-salvar">
      <span class="pequeno suave">As alterações se aplicam ao cardápio, ao Portal, ao painel e às comandas.</span>
      <span class="linha" style="gap:8px">
        ${RESTAURAR[abaConfig] ? `<button class="btn btn--contorno" id="cfgRestaurar">Restaurar ${RESTAURAR[abaConfig].nome}</button>` : ""}
        <button class="btn btn--primario" id="cfgSalvar">Salvar alterações</button>
      </span>
    </div>`;
  ligarConfig();
}

/* --- Aba: Sua marca (nome, logo, cores e fontes) --- */
function configMarca() {
  const m = rascunho.marca;
  const opcoes = (lista, atual) => lista.map((f) => `<option ${f === atual ? "selected" : ""}>${f}</option>`).join("");
  return `
    <div class="duas-colunas">
      <div class="card painel-card">
        <h3>Identidade do restaurante</h3>
        <div class="form-grade">
          <div class="campo"><label for="mNome">Nome do restaurante</label><input id="mNome" class="input" data-marca="nome" value="${m.nome}"></div>
          <div class="campo"><label for="mSlogan">Frase de apresentação</label><input id="mSlogan" class="input" data-marca="slogan" value="${m.slogan}"></div>
        </div>
        <div class="campo">
          <label>Logo</label>
          <div class="logo-envio">
            <span class="logo-envio__previa">${Fomito.config.simbolo(m)}</span>
            <div class="pilha" style="gap:6px">
              <label class="btn btn--contorno btn--sm" for="mLogo">${icone("fotos", "ic--sm")} Enviar imagem</label>
              <input type="file" id="mLogo" accept="image/*" hidden>
              ${m.logo ? `<button class="btn btn--sm" id="mLogoRemover" style="color:var(--vermelho-escuro)">Remover logo</button>` : `<span class="pequeno fraco">Sem logo, é exibida a inicial do nome.</span>`}
            </div>
          </div>
        </div>
        <div class="form-grade">
          <div class="campo"><label for="mHex1">Cor principal</label><div class="cor-campo"><input type="color" data-marca="corPrincipal" value="${m.corPrincipal}" aria-label="Escolher a cor principal"><input class="cor-hex num" id="mHex1" data-hex="corPrincipal" value="${m.corPrincipal.toUpperCase()}" maxlength="7" spellcheck="false" autocomplete="off"></div></div>
          <div class="campo"><label for="mHex2">Cor de destaque</label><div class="cor-campo"><input type="color" data-marca="corDestaque" value="${m.corDestaque}" aria-label="Escolher a cor de destaque"><input class="cor-hex num" id="mHex2" data-hex="corDestaque" value="${m.corDestaque.toUpperCase()}" maxlength="7" spellcheck="false" autocomplete="off"></div></div>
        </div>
        <div class="linha" style="gap:10px;flex-wrap:wrap">
          <button class="btn btn--contorno btn--sm" id="mInverter" type="button">${icone("seta", "ic--sm")} Inverter as cores</button>
          <span class="pequeno fraco">Informe o código (ex.: #1E3A8A) ou clique no seletor de cor.</span>
        </div>
        <div class="campo"><label>Combinações prontas</label>
          <div class="paletas">
            ${[["#4B2B8F", "#FF8A00"], ["#B91C1C", "#F59E0B"], ["#14532D", "#EAB308"], ["#111827", "#F97316"], ["#1E3A8A", "#22C55E"], ["#7C2D12", "#FB923C"]]
              .map(([a, b]) => `<button class="paleta" data-paleta="${a},${b}" title="${a} + ${b}"><span style="background:${a}"></span><span style="background:${b}"></span></button>`).join("")}
          </div>
        </div>
        <div class="form-grade">
          <div class="campo"><label for="mFonte1">Fonte dos títulos</label><select id="mFonte1" class="input" data-fontes data-marca="fonteTitulo">${opcoes(Fomito.config.FONTES_TITULO, m.fonteTitulo)}</select></div>
          <div class="campo"><label for="mFonte2">Fonte dos textos</label><select id="mFonte2" class="input" data-fontes data-marca="fonteTexto">${opcoes(Fomito.config.FONTES_TEXTO, m.fonteTexto)}</select></div>
        </div>
      </div>

      <div class="card painel-card">
        <div class="painel-card__topo"><h3>Visualização do cliente</h3><span class="tag tag--cinza">Prévia</span></div>
        <div class="previa-app" id="previaApp">${previaApp(m)}</div>
      </div>
    </div>`;
}

function previaApp(m) {
  /* Exemplo da prévia: um produto de verdade do cardápio (um destaque, senão o primeiro disponível) */
  const lista = Fomito.dados.produtos || [];
  const p = lista.find((x) => x.destaque && !x.esgotado) || lista.find((x) => !x.esgotado) || lista[0] || Fomito.produto(0);
  Fomito.config.carregarFonte(m.fonteTitulo);
  Fomito.config.carregarFonte(m.fonteTexto);
  return `
    <div class="previa-app__topo" style="background:${Fomito.config.misturar(m.corPrincipal, "#000000", 0.42)}">
      <span class="logo" style="background:#fff;padding:5px 10px 5px 5px;border-radius:999px">${Fomito.config.simbolo(m)}<span class="logo__nome" style="font-family:'${m.fonteTitulo}',system-ui,sans-serif;color:${m.corPrincipal};font-size:15px">${m.nome}</span></span>
    </div>
    <div class="previa-app__corpo" style="font-family:'${m.fonteTexto}',system-ui,sans-serif">
      <strong style="font-family:'${m.fonteTitulo}',system-ui,sans-serif;font-size:20px">${m.nome}</strong>
      <span class="pequeno suave">${m.slogan}</span>
      <div class="previa-app__item">${Fomito.foto(p, 56)}<div class="pilha" style="flex:1"><b>${p.nome}</b><span class="pequeno" style="color:${m.corPrincipal};font-weight:600">${moeda(p.preco)}</span></div>
        <span class="tag" style="background:${Fomito.config.misturar(m.corDestaque, "#FFFFFF", 0.88)};color:${Fomito.config.misturar(m.corDestaque, "#000000", 0.25)}">Mais pedido</span></div>
      <button class="btn btn--bloco" style="background:${m.corPrincipal};color:#fff">Ver sacola · ${moeda(29.9)}</button>
    </div>`;
}

/* --- Aba: WhatsApp (conexão pelo QR Code e mensagens automáticas) --- */
/* Dados de exemplo das prévias das mensagens ({comprovante}: o do convênio, que o sistema monta com os valores reais) */
const exemploMensagem = () => ({
  nome: "Ana", pedido: 1042, loja: rascunho.marca.nome, total: moeda(69.9), previsao: dados.lanchonete.tempoEntrega,
  link: `${location.origin}/?avaliar=1042`,
  pagamento: "Dinheiro, troco para R$ 100,00", mesa: "Mesa 05", endereco: dados.lanchonete.endereco || "nossa loja", motivo: "Produto esgotado: X-Burguer",
  comprovante: ["*COMPROVANTE DE PAGAMENTO · CONVÊNIO*", rascunho.marca.nome, "28/11/2026 às 19:40", "", "Cliente: Ana Souza", "",
    "*O que estava em aberto*", "• 10/11 · Entrega #1012: R$ 32,00", "   1× X-Burguer, 1× Batata", "• 18/11 · Retirada #1030: R$ 18,00", "   1× X-Salada",
    "*Total em aberto: R$ 50,00*", "", "*Pagamento*", "Valor pago: R$ 50,00", "Forma: Dinheiro", "Valor entregue: R$ 100,00", "Troco: R$ 50,00", "",
    "*Convênio quitado. Nada em aberto.* ✅"].join("\n"),
});
/* Prévia como no WhatsApp: *texto* em negrito e as quebras de linha (o CSS da .bolha mantém as linhas) */
const previaWhats = (texto) => Fomito.config.montarMensagem(texto, exemploMensagem()).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\*([^*\n]+)\*/g, "<b>$1</b>");
function configWhatsApp() {
  const w = rascunho.whatsapp;
  return `
    <div class="duas-colunas">
      <div class="pilha" style="gap:16px">
        <div class="card painel-card">
          <div class="painel-card__topo">
            <h3>WhatsApp da loja</h3>
            <span class="tag ${w.conectado ? "tag--verde" : "tag--cinza"}">${w.conectado ? "Conectado" : "Desconectado"}</span>
          </div>
          ${w.conectado
            ? `<div class="whats-conectado">${icone("whatsapp")}<div class="pilha" style="flex:1"><b>${w.numero ? `+${w.numero}` : "Número conectado"}</b><span class="pequeno suave">Pronto para enviar as mensagens automáticas</span></div><button class="btn btn--contorno btn--sm" id="wDesconectar">Desconectar</button></div>
               <div class="campo"><label for="wTesteNum">Enviar mensagem de teste</label>
                 <div class="busca-tel-painel"><input id="wTesteNum" class="input" inputmode="tel" placeholder="(11) 90000-0000"><button class="btn btn--secundario" id="wTeste">Enviar teste</button></div></div>`
            : `<div class="linha" style="gap:10px;flex-wrap:wrap"><button class="btn btn--primario" id="wConectar">${icone("whatsapp", "ic--sm")} Conectar e gerar QR Code</button><span class="pequeno fraco">Abra o WhatsApp da loja e escaneie o código.</span></div>
               <div id="wQr" hidden></div>`}
        </div>
        <div class="aviso">${icone("info", "ic--sm")}<span>Funciona como o WhatsApp Web: após a leitura do QR Code, o sistema permanece conectado, mesmo depois de reiniciar. Recomenda-se usar um número exclusivo da loja, e não um WhatsApp pessoal.</span></div>
      </div>

      <div class="card painel-card">
        <div class="pilha" style="gap:2px"><h3>Mensagens automáticas</h3><p class="pequeno suave">Variáveis disponíveis: {nome}, {pedido}, {loja}, {total}, {previsao}, {pagamento}, {mesa}, {endereco}, {motivo} (no cancelado), {comprovante} (no convênio, montado pelo sistema com os valores reais) e {link} (no convite para avaliar, o link para Meus pedidos).</p></div>
        ${Object.entries(w.modelos).map(([id, m]) => `
          <div class="modelo">
            <div class="entre"><span class="forte">${m.titulo}</span><label class="interruptor"><input type="checkbox" data-modelo-ativo="${id}" id="ativo-${id}" ${m.ativo ? "checked" : ""}><span></span></label></div>
            <textarea class="input" rows="${Math.min(8, Math.max(2, m.texto.split("\n").length + 1))}" data-modelo="${id}" id="modelo-${id}">${m.texto}</textarea>
            <div class="bolha" id="previa-${id}">${previaWhats(m.texto)}</div>
          </div>`).join("")}
      </div>
    </div>`;
}

/* --- Aba: Impressora e som --- */
function configImpressao() {
  const { impressao: imp, som } = rascunho;
  const exemplo = pedidoDoTeste();
  return `
    <div class="duas-colunas">
      <div class="pilha" style="gap:16px">
        <div class="card painel-card">
          <h3>Impressora térmica</h3>
          <div class="config-pag"><span>Imprimir o cupom ao iniciar o pedido</span><label class="interruptor"><input type="checkbox" id="iAuto" ${imp.aoAceitar ? "checked" : ""}><span></span></label></div>
          <div class="form-grade">
            <div class="campo"><label for="iLargura">Largura do papel</label><select id="iLargura" class="input"><option ${imp.largura === "80mm" ? "selected" : ""}>80mm</option><option ${imp.largura === "58mm" ? "selected" : ""}>58mm</option></select></div>
            <div class="campo"><label for="iVias">Vias por pedido</label><input id="iVias" class="input" type="number" min="1" max="3" value="${imp.vias}"></div>
          </div>
          <button class="btn btn--contorno" id="iTeste">${icone("impressora", "ic--sm")} Imprimir cupom de teste</button>
        </div>

        <div class="card painel-card">
          <h3>Som de novo pedido</h3>
          <div class="config-pag"><span>Tocar som a cada novo pedido</span><label class="interruptor"><input type="checkbox" id="sAtivo" ${som.ativo ? "checked" : ""}><span></span></label></div>
          <div class="campo"><label for="sVolume">Volume</label><input id="sVolume" type="range" min="0.1" max="1" step="0.1" value="${som.volume}"></div>
          <button class="btn btn--contorno" id="sTeste">${icone("sino", "ic--sm")} Testar som</button>
        </div>
      </div>
      <div class="card painel-card">
        <div class="painel-card__topo"><h3>Prévia do cupom</h3><span class="tag tag--cinza">80mm</span></div>
        <p class="pequeno suave">Toque em qualquer parte sublinhada do cupom para editar: as palavras em roxo (como TOTAL e Pagamento) e os dados do pedido de exemplo em laranja (itens, adicionais, observação, valores, taxa, total, cliente e pagamento). Os dados de exemplo servem apenas para teste: não criam pedido, não entram no caixa e não alteram o cardápio.</p>
        <div class="cupom" id="previaCupom">${editorCupom(exemplo, imp)}</div>
        <div class="linha" style="gap:8px;flex-wrap:wrap">
          <button type="button" class="btn btn--contorno btn--sm" data-pteste-add>${icone("mais", "ic--sm")} Adicionar item</button>
          <button type="button" class="btn btn--contorno btn--sm" data-pteste-modo>${icone("entrega", "ic--sm")} <span id="ptesteModoTexto">${lerPedidoTeste().modo === "entrega" ? "Alterar para retirada" : "Alterar para entrega"}</span></button>
        </div>
        <div class="linha" style="gap:16px;flex-wrap:wrap">
          <button type="button" class="link pequeno" data-restaurar-cupom>Restaurar modelo padrão</button>
          <button type="button" class="link pequeno" data-pteste-reset>Usar o último pedido real</button>
        </div>
      </div>
    </div>`;
}

/* Notinha editável na própria prévia: o topo e o fim são texto livre (uma linha por linha do papel);
   o meio vem do pedido e fica travado. Telefone e endereço do cliente podem ser escondidos. */
const escHtml = (t) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;");
/* Pedaços de uma linha do meio: as palavras (rótulos) são editáveis, os dados do pedido não */
const pedacosEditor = (pedacos, rot) => pedacos.map((x) => (typeof x === "string"
  ? `<span class="cupom__dado">${escHtml(x)}</span>`
  : `<span class="cupom__rotulo" contenteditable="plaintext-only" spellcheck="false" data-rotulo-cupom="${x.r}" title="Toque para alterar esta palavra">${escHtml(rot[x.r])}</span>`)).join("");
const linhaEditor = (x, rot) => (x.col ? `<span>${pedacosEditor(x.col[0], rot)}</span><span>${pedacosEditor(x.col[1], rot)}</span>` : x.p ? pedacosEditor(x.p, rot) : escHtml(x.t));

function editorCupom(pedido, imp) {
  const p = partesCupomTeste(pedido, imp);
  const area = (zona, linhas, dica) => `<textarea class="cupom__zona" data-zona-cupom="${zona}" rows="${Math.max(1, linhas.length)}" spellcheck="false" placeholder="${dica}" aria-label="${zona === "topo" ? "Topo do cupom" : "Rodapé do cupom"}">${escHtml(linhas.join("\n"))}</textarea>`;
  const ocultas = Object.entries(p.ocultaveis).filter(([k, tem]) => tem && !p.mostrar[k]);
  return `
    <div class="cupom__papel">
      ${area("topo", p.topo, "Toque para editar o topo (nome, CNPJ, Instagram...)")}
      <div class="cupom__linha">${"-".repeat(42)}</div>
      <div class="cupom__fixo">
        ${p.meio.map((x) => linhaEditorTeste(x, p, pedido)).join("")}
        ${ocultas.map(([k]) => `<button type="button" class="cupom__mostrar" data-mostrar-linha-cupom="${k}">+ mostrar ${k === "telefoneCliente" ? "telefone" : "endereço"} do cliente</button>`).join("")}
      </div>
      <div class="cupom__linha">${"-".repeat(42)}</div>
      ${area("fim", p.fim, "Toque para editar o rodapé (agradecimento, promoção...)")}
    </div>`;
}
function atualizarPreviaCupom() {
  const el = $("#previaCupom");
  if (el) el.innerHTML = editorCupom(pedidoDoTeste(), rascunho.impressao);
}
/* Começa a editar: guarda o topo e o fim atuais no rascunho (a partir daí o texto é do dono) */
function garantirModeloEditavel() {
  const imp = rascunho.impressao;
  const p = alertas.partesCupom(pedidoDoTeste(), imp);
  imp.modelo = { ...(imp.modelo || {}), topo: p.topo, fim: p.fim, rotulos: { ...p.rotulos }, mostrar: { ...p.mostrar } };
  return imp.modelo;
}

/* --- Pedido de teste da notinha ---
   Os dados de exemplo (itens, adicionais, observação, valores, taxa, total, cliente e pagamento)
   que aparecem na prévia e saem no "Imprimir cupom de teste". Ficam no rascunho das configurações
   (rascunho.impressao.pedidoTeste) e só são gravados ao clicar em "Salvar alterações".
   Não criam pedido, não entram no caixa, não mudam o cardápio e NUNCA entram na notinha de um
   pedido real: essa sai sempre com os itens e valores do próprio pedido. */
/* Modelo padrão do exemplo (definido pelo Miguel): é para ele que "Voltar ao modelo padrão" volta */
const PEDIDO_TESTE_PADRAO = Object.freeze({
  num: "1001", modo: "entrega",
  cliente: "Cliente de teste", telefone: "(11) 90000-0000", endereco: "Rua Exemplo, 100, Centro",
  pag: "dinheiro", troco: "", taxa: "0,00", total: "",
  itens: [{ qtd: "1", nome: "Cheeseburger", adicionais: "", obs: "", valor: "24,00" }],
});
const pedidoTestePadrao = () => structuredClone(PEDIDO_TESTE_PADRAO);
const numBR = (v) => parseFloat(String(v ?? "").replace(/[^\d,.-]/g, "").replace(/\./g, (m, i, s) => (s.includes(",") ? "" : m)).replace(",", ".")) || 0;
const valorBR = (n) => (Number(n) || 0).toFixed(2).replace(".", ",");

/** Copia um pedido de verdade (ou o exemplo padrão) para o formulário editável */
function pedidoTesteDe(p) {
  const taxa = p.taxa ?? dados.lanchonete.taxaEntrega ?? 0;
  return {
    num: String(p.num ?? 1001), modo: p.modo === "entrega" ? "entrega" : "retirada",
    cliente: p.cliente || "", telefone: p.telefone || "", endereco: p.endereco || "",
    pag: p.pag || "dinheiro", troco: p.troco ? valorBR(p.troco) : "",
    taxa: valorBR(taxa), total: "",
    itens: (p.itens || []).map((it) => {
      const [id, qtd = 1, extras = [], obs = "", preco, nome] = it;
      const prod = Fomito.produto(id);
      const adicionais = Fomito.adicionaisEscolhidos(prod, extras).map(Fomito.nomeAdicional).join(", ");
      return { qtd: String(qtd), nome: nome || prod?.nome || "", adicionais, obs, valor: valorBR(preco ?? precoItem(it) / qtd) };
    }),
  };
}
/** O exemplo que está na tela: o salvo (ou o que está sendo editado) ou, se não houver, o padrão */
function lerPedidoTeste() {
  const imp = rascunho.impressao;
  if (!Array.isArray(imp.pedidoTeste?.itens) || !imp.pedidoTeste.itens.length) imp.pedidoTeste = pedidoTestePadrao();
  return imp.pedidoTeste;
}
/** Converte o formulário no formato de pedido que a notinha usa: itens [id, qtd, extras, obs, preço unitário, nome] */
function pedidoDoTeste() {
  const t = lerPedidoTeste();
  /* Os adicionais e a observação digitados entram na notinha por partesCupomTeste (abaixo) */
  const itens = t.itens.map((i) => [null, Math.max(1, Math.round(numBR(i.qtd)) || 1), [], "", numBR(i.valor), String(i.nome || "").trim() || "Item"]);
  const extrasTeste = t.itens.map((i) => ({
    adicionais: String(i.adicionais || "").split(",").map((a) => a.trim()).filter(Boolean),
    obs: String(i.obs || "").trim(),
  }));
  const entrega = t.modo === "entrega";
  const taxa = entrega ? numBR(t.taxa) : 0;
  const soma = itens.reduce((s, i) => s + i[1] * i[4], 0) + taxa;
  return {
    num: String(t.num || "").trim() || "1001", modo: t.modo, criadoEm: Date.now(),
    cliente: String(t.cliente || "").trim() || "-", telefone: String(t.telefone || "").trim(),
    endereco: entrega ? String(t.endereco || "").trim() : "", pag: t.pag,
    troco: t.pag === "dinheiro" ? numBR(t.troco) : 0, taxa, itens,
    total: String(t.total || "").trim() ? numBR(t.total) : soma, somaAutomatica: soma, extrasTeste,
  };
}
/* A notinha monta cada item só com a linha "1x Nome   valor". Aqui, só para o teste, colocamos
   embaixo de cada item os adicionais ("+ Ovo") e a observação ("OBS: ..."), no mesmo formato
   dos pedidos de verdade. Nada fora desta tela é alterado. */
function itensComExtras(pedido, blocoItens, mostrarObs) {
  return blocoItens.split("\n").map((cabeca, n) => {
    const x = pedido.extrasTeste[n] || { adicionais: [], obs: "" };
    return [cabeca, ...x.adicionais.map((a) => `   + ${a}`), ...(x.obs && mostrarObs ? [`   OBS: ${x.obs}`] : [])].join("\n");
  }).join("\n");
}
const ehBlocoItens = (x) => typeof x.t === "string" && /^\d+x /.test(x.t);
/** Partes da notinha para a prévia editável, já com adicionais e observação */
function partesCupomTeste(pedido, imp) {
  const p = alertas.partesCupom(pedido, imp);
  p.meio = p.meio.map((x) => {
    if (!ehBlocoItens(x)) return x;
    const novo = itensComExtras(pedido, x.t, p.mostrar.observacoes);
    return { ...x, t: novo, texto: novo };
  });
  return p;
}
/** Texto da notinha de teste (o mesmo da prévia) */
function textoCupomTeste(pedido, imp) {
  const p = alertas.partesCupom(pedido, imp);
  const bloco = p.meio.find(ehBlocoItens);
  const texto = alertas.textoCupom(pedido, imp);
  return bloco ? texto.replace(bloco.t, () => itensComExtras(pedido, bloco.t, p.mostrar.observacoes)) : texto;
}
/** Manda a notinha de teste para a impressora (mesma área de impressão que o painel já usa) */
function imprimirCupomTeste() {
  const texto = textoCupomTeste(pedidoDoTeste(), rascunho.impressao);
  let area = document.getElementById("areaImpressao");
  if (!area) { area = document.createElement("pre"); area.id = "areaImpressao"; document.body.appendChild(area); }
  area.textContent = texto;
  try { window.print(); } catch { /* alguns ambientes bloqueiam a janela de impressão */ }
}
/* Dados do pedido de exemplo editáveis direto na prévia (em laranja).
   Cada pedaço editável tem data-cupom-dado com o campo: "num", "cliente", "item.0.nome", "item.0.ad.1"... */
const dadoTeste = (campo, valor, dica = "Toque para editar") => `<span class="cupom__valor" contenteditable="plaintext-only" spellcheck="false" data-cupom-dado="${campo}" title="${dica}">${escHtml(valor)}</span>`;
const rotuloTeste = (r, rot) => pedacosEditor([{ r }], rot);
const temRotulo = (x, r) => (x.col ? x.col.flat() : x.p || []).some((q) => q && q.r === r);
const linhaTeste = (html, col = false, extra = "") => `<div class="cupom__fixo-linha ${col ? "cupom__fixo-linha--col" : ""}">${html}${extra}</div>`;
const botaoTeste = (attr, texto) => `<button type="button" class="cupom__mostrar pteste-mais" ${attr}>${texto}</button>`;

/** Uma linha do meio da prévia: troca os dados fixos por pedaços editáveis */
function linhaEditorTeste(x, partes, pedido) {
  const t = lerPedidoTeste();
  const rot = partes.rotulos;
  const ocultar = x.ocultar ? `<button type="button" class="cupom__ocultar" data-ocultar-cupom="${x.ocultar}" aria-label="Ocultar esta linha" title="Ocultar esta linha">×</button>` : "";
  if (temRotulo(x, "pedido")) return linhaTeste(`<span>${rotuloTeste("pedido", rot)} #${dadoTeste("num", t.num)}</span><span>${pedacosEditor(x.col[1], rot)}</span>`, true);
  for (const [r, campo] of [["cliente", "cliente"], ["tel", "telefone"], ["end", "endereco"]]) {
    if (temRotulo(x, r)) return linhaTeste(`${rotuloTeste(r, rot)}: ${dadoTeste(campo, t[campo])}`, false, ocultar);
  }
  if (ehBlocoItens(x)) {
    return t.itens.map((i, n) => {
      const qtd = Math.max(1, Math.round(numBR(i.qtd)) || 1);
      const adicionais = String(i.adicionais || "").split(",").map((a) => a.trim()).filter(Boolean);
      const remover = t.itens.length > 1 ? `<button type="button" class="cupom__ocultar" data-pteste-remover="${n}" aria-label="Remover este item" title="Remover este item">×</button>` : "";
      return `<div class="pteste-item">`
        + linhaTeste(`<span>${dadoTeste(`item.${n}.qtd`, qtd, "Quantidade")}x ${dadoTeste(`item.${n}.nome`, i.nome || "Item", "Nome do produto")}</span><span class="pteste-valor">${dadoTeste(`item.${n}.valor`, valorBR(numBR(i.valor) * qtd), "Valor do item (quantidade x preço)")}</span>`, true, remover)
        + adicionais.map((a, k) => linhaTeste(`   + ${dadoTeste(`item.${n}.ad.${k}`, a, "Adicional (apague o texto para remover)")}`)).join("")
        + (i.obs && partes.mostrar.observacoes ? linhaTeste(`   OBS: ${dadoTeste(`item.${n}.obs`, i.obs, "Observação (apague o texto para remover)")}`) : "")
        + `<div class="pteste-acoes">${botaoTeste(`data-pteste-adicional="${n}"`, "+ adicional")}${i.obs ? "" : botaoTeste(`data-pteste-obs="${n}"`, "+ observação")}</div>`
        + `</div>`;
    }).join("");
  }
  if (temRotulo(x, "taxa")) return linhaTeste(`<span>${rotuloTeste("taxa", rot)}</span><span>${dadoTeste("taxa", pedido.taxa > 0 ? valorBR(pedido.taxa) : "Grátis", "Taxa de entrega (0 ou vazio = Grátis)")}</span>`, true);
  if (temRotulo(x, "total")) {
    const auto = String(t.total || "").trim() ? botaoTeste('data-pteste-total-auto title="Recalcular pela soma dos itens e da taxa"', "↺ somar") : "";
    return linhaTeste(`<span>${rotuloTeste("total", rot)}</span><span>${auto} R$ ${dadoTeste("total", valorBR(pedido.total), "Total (apague para calcular automaticamente)")}</span>`, true);
  }
  if (temRotulo(x, "pagamento")) {
    const formas = Fomito.formasDoCanal("entrega").map((f) => `<option value="${f.id}" ${f.id === t.pag ? "selected" : ""}>${escHtml(f.nome)}</option>`).join("");
    const resto = x.p.slice(2).map((q) => (typeof q === "string" ? escHtml(q) : rotuloTeste(q.r, rot))).join("");
    const troco = t.pag === "dinheiro" && !numBR(t.troco) ? botaoTeste("data-pteste-troco", "+ troco") : "";
    return linhaTeste(`${rotuloTeste("pagamento", rot)}: <select class="cupom__select" data-pteste-pag aria-label="Forma de pagamento">${formas}</select> ${resto}`) + (troco ? `<div class="pteste-acoes">${troco}</div>` : "");
  }
  if (temRotulo(x, "trocoPara")) return linhaTeste(`<span>${rotuloTeste("trocoPara", rot)}</span><span>${dadoTeste("troco", valorBR(numBR(t.troco)), "Troco para (apague para remover)")}</span>`, true);
  return linhaTeste(linhaEditor(x, rot), !!x.col, ocultar);
}

/** Grava o que foi digitado num pedaço laranja da prévia */
function gravarDadoTeste(campo, texto) {
  const t = lerPedidoTeste();
  const v = texto.replace(/\s+/g, " ").trim();
  const [, n, sub, k] = campo.split(".");
  const item = campo.startsWith("item.") ? t.itens[Number(n)] : null;
  if (campo === "num") { if (/^\d+$/.test(v)) t.num = v; }
  else if (["cliente", "telefone", "endereco"].includes(campo)) { if (v) t[campo] = v; }
  else if (campo === "taxa") t.taxa = !v || /gr[aá]tis/i.test(v) ? "0,00" : valorBR(numBR(v));
  else if (campo === "total") t.total = v ? valorBR(numBR(v)) : "";
  else if (campo === "troco") t.troco = v && numBR(v) ? valorBR(numBR(v)) : "";
  else if (item && sub === "qtd") { const q = Math.round(numBR(v)); if (q >= 1) item.qtd = String(q); }
  else if (item && sub === "nome") { if (v) item.nome = v; }
  else if (item && sub === "valor") item.valor = valorBR(numBR(v) / (Math.max(1, Math.round(numBR(item.qtd)) || 1)));
  else if (item && sub === "obs") item.obs = v;
  else if (item && sub === "ad") {
    const lista = String(item.adicionais || "").split(",").map((a) => a.trim()).filter(Boolean);
    lista[Number(k)] = v.replace(/,/g, " ");
    item.adicionais = lista.filter(Boolean).join(", ");
  }
}
/** Coloca o cursor num pedaço da prévia, com o texto selecionado para digitar por cima */
function focarDadoTeste(campo) {
  const el = $(`[data-cupom-dado="${campo}"]`);
  if (!el) return;
  el.focus();
  const faixa = document.createRange(); faixa.selectNodeContents(el);
  const sel = getSelection(); sel.removeAllRanges(); sel.addRange(faixa);
}
let ptesteRedesenhoPendente = false;
function redesenharPreviaTeste(focar) {
  ptesteRedesenhoPendente = false;
  atualizarPreviaCupom();
  const txt = $("#ptesteModoTexto");
  if (txt) txt.textContent = lerPedidoTeste().modo === "entrega" ? "Alterar para retirada" : "Alterar para entrega";
  if (focar) focarDadoTeste(focar);
}
/* Enter confirma, Esc desiste; ao sair do pedaço, grava e redesenha a notinha (o total recalcula) */
function ligarDadosTeste(sec) {
  if (sec.dataset.ptesteLigado) return;
  sec.dataset.ptesteLigado = "1";
  sec.addEventListener("keydown", (e) => {
    const el = e.target.closest?.("[data-cupom-dado]");
    if (!el) return;
    if (e.key === "Enter") { e.preventDefault(); el.blur(); }
    if (e.key === "Escape") { el.dataset.desistiu = "1"; el.blur(); }
  });
  /* Se a pessoa saiu do pedaço clicando num botão (ex.: "+ adicional"), espera o clique terminar
     antes de redesenhar, senão o botão some debaixo do mouse e o clique se perde */
  let mouseApertado = false;
  const redesenharSeLivre = () => {
    if (!ptesteRedesenhoPendente || document.activeElement?.closest?.("[data-cupom-dado]")) return;
    redesenharPreviaTeste();
  };
  sec.addEventListener("pointerdown", () => { mouseApertado = true; });
  document.addEventListener("pointerup", () => { if (mouseApertado) { mouseApertado = false; setTimeout(redesenharSeLivre); } });
  sec.addEventListener("focusout", (e) => {
    const el = e.target.closest?.("[data-cupom-dado]");
    if (!el) return;
    if (!el.dataset.desistiu) gravarDadoTeste(el.dataset.cupomDado, el.textContent);
    ptesteRedesenhoPendente = true;
    if (!mouseApertado) setTimeout(redesenharSeLivre);
  });
}

/* --- Aba: Loja e entrega --- */
let rascunhoLoja = null; // cópia dos dados da loja enquanto o dono edita

function configLoja() {
  if (!rascunhoLoja) {
    rascunhoLoja = { ...structuredClone(dados.lanchonete) }; // lote 7: as formas saíram daqui (Configurações › Caixa › Formas de pagamento)
    /* Endereço antigo num campo só ("Av. Brasil, 1500, Centro"): separa em rua, número e bairro */
    if (!rascunhoLoja.rua && rascunhoLoja.endereco) {
      const m = rascunhoLoja.endereco.match(/^(.*?),\s*(\d+\w*|s\/?n)\s*(?:,\s*(.*))?$/i);
      if (m) Object.assign(rascunhoLoja, { rua: m[1].trim(), numero: m[2], bairro: (m[3] || "").trim() });
      /* Endereço que era só a cidade ("Jaborandi/SP"): não vira rua (aparecia "Jaborandi/SP, Jaborandi/SP") */
      else if (rascunhoLoja.endereco.trim() !== String(rascunhoLoja.cidade || "").trim()) rascunhoLoja.rua = rascunhoLoja.endereco;
    }
  }
  const l = rascunhoLoja;
  const esc = (v) => String(v ?? "").replace(/"/g, "&quot;");
  return `
    <div class="duas-colunas">
      <div class="card painel-card">
        <h3>Dados da loja</h3>
        <div class="form-grade">
          <div class="campo"><label for="cfgTel">Telefone / WhatsApp</label><input id="cfgTel" class="input" inputmode="tel" data-loja="telefone" value="${esc(l.telefone)}" placeholder="(11) 3333-4444"></div>
          <div class="campo"><label for="cfgRua">Rua</label><input id="cfgRua" class="input" data-loja="rua" value="${esc(l.rua)}" placeholder="Ex.: Av. Brasil"></div>
          <div class="campo"><label for="cfgNumero">Número</label><input id="cfgNumero" class="input" data-loja="numero" inputmode="numeric" value="${esc(l.numero)}" placeholder="Ex.: 1500"></div>
          <div class="campo"><label for="cfgBairro">Bairro</label><input id="cfgBairro" class="input" data-loja="bairro" value="${esc(l.bairro)}" placeholder="Ex.: Centro"></div>
          <div class="campo"><label for="cfgCidade">Cidade</label><input id="cfgCidade" class="input" data-loja="cidade" value="${esc(l.cidade)}" placeholder="Ex.: São Paulo - SP"></div>
          <div class="campo"><label for="cfgAbre">Abre às</label><input id="cfgAbre" class="input" type="time" data-loja="abre" value="${esc(l.abre)}"></div>
          <div class="campo"><label for="cfgFecha">Fecha às</label><input id="cfgFecha" class="input" type="time" data-loja="fecha" value="${esc(l.fecha)}"></div>
          <div class="campo" style="grid-column:1/-1"><span class="rotulo-campo">Dias de funcionamento</span>
            <div class="dias-semana">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button type="button" class="dia ${(l.dias || []).includes(d) ? "ativo" : ""}" data-dia="${d}">${Fomito.DIAS[d]}</button>`).join("")}</div>
            <span class="pequeno suave" id="previaFuncionamento">Exibição no cardápio: <b>${Fomito.textoFuncionamento(l) || "-"}</b></span></div>
          <div class="campo" style="grid-column:1/-1"><label for="cfgMapa">Link do Google Maps <span class="fraco">(opcional)</span></label><input id="cfgMapa" class="input" data-loja="mapa" value="${esc(l.mapa)}" placeholder="https://maps.app.goo.gl/...">
            <span class="pequeno fraco">No Google Maps, procure a loja → Compartilhar → Copiar link. Sem o link, o cardápio abre o mapa pelo endereço.</span></div>
        </div>
      </div>
    </div>`;
}

/* --- Aba: Entrega (Etapa 5 · lote 5): taxa única para a cidade inteira e tempo estimado ---
   Salva pelo PUT /loja/entrega (o PUT /cardapio não mexe mais nesses dois campos) */
/* Lote 5b (revisão): o rascunho guarda o valor de quando foi criado ("de"). O Salvar só manda o PUT se a pessoa
   mudou algo, e o rascunho é esquecido ao sair da aba ou de Configurações: um rascunho velho não regrava a taxa antiga */
let rascunhoEntrega = null;
/* Taxa em reais: só números, com até 2 casas depois da vírgula (o mesmo formato que o servidor exige) */
const TAXA_EM_REAIS = /^\d+([.,]\d{1,2})?$/;

function configEntrega() {
  const l = dados.lanchonete;
  if (!rascunhoEntrega) {
    const de = { taxaEntrega: Number(l.taxaEntrega || 0), tempoEntrega: String(l.tempoEntrega || "") };
    rascunhoEntrega = { taxaEntrega: de.taxaEntrega.toFixed(2).replace(".", ","), tempoEntrega: de.tempoEntrega, de };
  }
  const r = rascunhoEntrega;
  const esc = (v) => String(v ?? "").replace(/"/g, "&quot;");
  return `
    <div class="duas-colunas">
      <div class="card painel-card">
        <h3>Entrega</h3>
        <div class="form-grade">
          <div class="campo"><label for="cfgTaxa">Taxa de entrega (R$)</label><input id="cfgTaxa" class="input" inputmode="decimal" data-entrega="taxaEntrega" value="${esc(r.taxaEntrega)}">
            <span class="pequeno fraco">Valor único para toda a cidade. Com 0, o cardápio mostra "Frete grátis". Pedidos já feitos mantêm a taxa da época.</span></div>
          <div class="campo"><label for="cfgTempo">Tempo estimado</label><input id="cfgTempo" class="input" maxlength="30" data-entrega="tempoEntrega" value="${esc(r.tempoEntrega)}" placeholder="Ex.: 35–50 min"></div>
        </div>
      </div>
    </div>`;
}

/* Liga os campos da aba aberta ao rascunho */
function ligarConfig() {
  const sec = $('[data-secao="configuracoes"].secao');
  const atualizarPrevia = () => { const el = $("#previaApp"); if (el) el.innerHTML = previaApp(rascunho.marca); };
  ligarDadosTeste(sec);

  sec.onclick = async (e) => {
    const aba = e.target.closest("[data-aba]");
    if (aba) return irAbaConfig(aba.dataset.aba);
    const paleta = e.target.closest("[data-paleta]");
    if (paleta) {
      [rascunho.marca.corPrincipal, rascunho.marca.corDestaque] = paleta.dataset.paleta.split(",");
      return renderConfiguracoes();
    }
    if (e.target.closest("#mLogoRemover")) { rascunho.marca.logo = ""; return renderConfiguracoes(); }
    const dia = e.target.closest("[data-dia]");
    if (dia) {
      const d = Number(dia.dataset.dia);
      rascunhoLoja.dias = (rascunhoLoja.dias || []).includes(d) ? rascunhoLoja.dias.filter((x) => x !== d) : [...(rascunhoLoja.dias || []), d];
      dia.classList.toggle("ativo");
      $("#previaFuncionamento").innerHTML = `Exibição no cardápio: <b>${Fomito.textoFuncionamento(rascunhoLoja) || "-"}</b>`;
      return;
    }
    if (e.target.closest("#wConectar")) return conectarWhatsApp();
    if (e.target.closest("#wDesconectar")) {
      await Fomito.acao("POST", "/whatsapp/desconectar");
      rascunho.whatsapp.conectado = false;
      toast("WhatsApp desconectado", "whatsapp");
      return renderConfiguracoes();
    }
    if (e.target.closest("#wTeste")) {
      const numero = Fomito.clientes.soDigitos($("#wTesteNum").value);
      if (numero.length < 10) return toast("Informe o celular com DDD", "info");
      await Fomito.acao("POST", "/whatsapp/teste", { numero });
      return toast("Mensagem de teste enviada", "whatsapp");
    }
    if (e.target.closest("#mInverter")) {
      [rascunho.marca.corPrincipal, rascunho.marca.corDestaque] = [rascunho.marca.corDestaque, rascunho.marca.corPrincipal];
      return renderConfiguracoes();
    }
    if (e.target.closest("#iTeste, [data-imprimir-teste]")) { imprimirCupomTeste(); toast("Cupom de teste enviado para a impressora", "impressora"); }
    /* Pedido de teste: adicionar, remover item e voltar ao último pedido real */
    if (e.target.closest("[data-pteste-add]")) {
      const t = lerPedidoTeste();
      t.itens.push({ qtd: "1", nome: "Novo item", adicionais: "", obs: "", valor: "0,00" });
      return redesenharPreviaTeste(`item.${t.itens.length - 1}.nome`);
    }
    if (e.target.closest("[data-pteste-modo]")) {
      const t = lerPedidoTeste();
      t.modo = t.modo === "entrega" ? "retirada" : "entrega";
      return redesenharPreviaTeste();
    }
    const maisAdicional = e.target.closest("[data-pteste-adicional]");
    if (maisAdicional) {
      const item = lerPedidoTeste().itens[Number(maisAdicional.dataset.ptesteAdicional)];
      const lista = String(item.adicionais || "").split(",").map((a) => a.trim()).filter(Boolean);
      item.adicionais = [...lista, "Adicional"].join(", ");
      return redesenharPreviaTeste(`item.${maisAdicional.dataset.ptesteAdicional}.ad.${lista.length}`);
    }
    const maisObs = e.target.closest("[data-pteste-obs]");
    if (maisObs) {
      lerPedidoTeste().itens[Number(maisObs.dataset.ptesteObs)].obs = "Observação";
      return redesenharPreviaTeste(`item.${maisObs.dataset.ptesteObs}.obs`);
    }
    if (e.target.closest("[data-pteste-troco]")) {
      lerPedidoTeste().troco = valorBR(Math.ceil((pedidoDoTeste().total + 1) / 10) * 10);
      return redesenharPreviaTeste("troco");
    }
    if (e.target.closest("[data-pteste-total-auto]")) {
      lerPedidoTeste().total = "";
      return redesenharPreviaTeste();
    }
    const remover = e.target.closest("[data-pteste-remover]");
    if (remover) {
      const t = lerPedidoTeste();
      if (t.itens.length > 1) t.itens.splice(Number(remover.dataset.ptesteRemover), 1);
      return redesenharPreviaTeste();
    }
    if (e.target.closest("[data-pteste-reset]")) {
      const real = ultimoPedidoEntrega();
      if (!real) return toast("Ainda não há pedido de entrega para copiar", "info");
      rascunho.impressao.pedidoTeste = pedidoTesteDe(real);
      redesenharPreviaTeste();
      return toast("Exemplo substituído pelo último pedido de entrega. Salve para manter a alteração.", "info");
    }
    const ocultar = e.target.closest("[data-ocultar-cupom]");
    if (ocultar) { garantirModeloEditavel().mostrar[ocultar.dataset.ocultarCupom] = false; return atualizarPreviaCupom(); }
    const mostrar = e.target.closest("[data-mostrar-linha-cupom]");
    if (mostrar) { garantirModeloEditavel().mostrar[mostrar.dataset.mostrarLinhaCupom] = true; return atualizarPreviaCupom(); }
    if (e.target.closest("[data-restaurar-cupom]")) {
      rascunho.impressao.modelo = { topo: null, fim: null, rotulos: {}, mostrar: { telefoneCliente: true, enderecoCliente: true, observacoes: true } };
      rascunho.impressao.rodape = "Obrigado pela preferência!";
      /* O pedido de exemplo também volta ao padrão: some item, adicional, observação, retirada e valor editado */
      rascunho.impressao.pedidoTeste = pedidoTestePadrao();
      redesenharPreviaTeste();
      return toast("Modelo padrão restaurado. Salve para manter a alteração.", "info");
    }
    if (e.target.closest("#sTeste")) alertas.tocarAlerta(rascunho.som.volume);
    if (e.target.closest("#cfgRestaurar")) {
      const r = RESTAURAR[abaConfig];
      if (!r || !(await Fomito.confirmar(`Restaurar ${r.nome}?`, `${r.texto} As demais abas não serão alteradas.`, "Restaurar"))) return;
      r.aplicar(Fomito.config.padrao());
      renderConfiguracoes();
      return toast("Padrão carregado apenas nesta aba. Salve para aplicar.", "info");
    }
    if (e.target.closest("#cfgSalvar")) {
      /* Entrega primeiro: com a taxa ou o tempo inválidos, nada é salvo e a mensagem do servidor aparece */
      if (rascunhoEntrega) {
        const taxa = String(rascunhoEntrega.taxaEntrega).trim();
        const tempo = String(rascunhoEntrega.tempoEntrega).trim();
        const { de } = rascunhoEntrega;
        const mudou = !TAXA_EM_REAIS.test(taxa) || Math.round(Number(taxa.replace(",", ".")) * 100) !== Math.round(de.taxaEntrega * 100) || tempo !== de.tempoEntrega.trim();
        if (mudou) {
          if (!taxa) return toast("Informe a taxa de entrega. Para frete grátis, use 0.", "info");
          if (!TAXA_EM_REAIS.test(taxa)) return toast("Informe a taxa em reais, por exemplo 7,50.", "info");
          await Fomito.acao("PUT", "/loja/entrega", { taxaEntrega: taxa, tempoEntrega: tempo });
        }
        rascunhoEntrega = null;
      }
      await Fomito.config.salvar(rascunho);
      if (rascunhoLoja) {
        /* Taxa e tempo de entrega são da aba Entrega: a cópia da loja não volta os valores antigos */
        const { taxaEntrega: _taxa, tempoEntrega: _tempo, ...loja } = rascunhoLoja;
        Object.assign(dados.lanchonete, loja, { mesas: Number(loja.mesas) || 0, horario: Fomito.textoFuncionamento(loja) });
        await Fomito.salvarCardapio();
        rascunhoLoja = null;
      }
      rascunho = Fomito.config.ler();
      Fomito.config.aplicarMarca(rascunho.marca);
      $("#logo").innerHTML = Fomito.logo(true);
      atualizarMenuLoja();
      renderConfiguracoes();
      toast("Configurações salvas e aplicadas em todo o sistema");
    }
  };

  sec.oninput = (e) => {
    const t = e.target;
    /* Código da cor digitado: aceita com ou sem # e atualiza o quadradinho */
    if (t.dataset.hex) {
      const hex = t.value.trim().replace(/^#?/, "#");
      const valido = /^#[0-9a-f]{6}$/i.test(hex);
      t.classList.toggle("cor-hex--erro", !valido && t.value.trim().length >= 6);
      if (valido) {
        rascunho.marca[t.dataset.hex] = hex.toUpperCase();
        t.previousElementSibling.value = hex.toLowerCase();
        atualizarPrevia();
        const previaLogo = $(".logo-envio__previa"); if (previaLogo) previaLogo.innerHTML = Fomito.config.simbolo(rascunho.marca);
      }
    }
    if (t.dataset.marca) {
      rascunho.marca[t.dataset.marca] = t.value;
      if (t.type === "color") t.nextElementSibling.value = t.value.toUpperCase();
      atualizarPrevia();
      const previaLogo = $(".logo-envio__previa"); if (previaLogo) previaLogo.innerHTML = Fomito.config.simbolo(rascunho.marca);
    }
    if (t.dataset.whats) rascunho.whatsapp[t.dataset.whats] = t.value;
    if (t.dataset.modelo) {
      rascunho.whatsapp.modelos[t.dataset.modelo].texto = t.value;
      $(`#previa-${t.dataset.modelo}`).innerHTML = previaWhats(t.value);
    }
    if (t.dataset.entrega) rascunhoEntrega[t.dataset.entrega] = t.value;
    if (t.dataset.loja) {
      rascunhoLoja[t.dataset.loja] = t.value;
      const previa = $("#previaFuncionamento");
      if (previa) previa.innerHTML = `Exibição no cardápio: <b>${Fomito.textoFuncionamento(rascunhoLoja) || "-"}</b>`;
    }
    if (t.dataset.rotuloCupom) {
      const texto = t.textContent.replace(/\s+/g, " ").slice(0, 24);
      garantirModeloEditavel().rotulos[t.dataset.rotuloCupom] = texto.trim() ? texto : alertas.ROTULOS[t.dataset.rotuloCupom];
      return;
    }
    if (t.dataset.zonaCupom) {
      const m = garantirModeloEditavel();
      m[t.dataset.zonaCupom] = t.value.split("\n").map((l) => l.slice(0, 42));
      t.rows = Math.max(1, t.value.split("\n").length);
    }
    if (t.id === "iVias") rascunho.impressao.vias = Number(t.value);
    if (t.id === "sVolume") rascunho.som.volume = Number(t.value);
  };

  sec.onchange = (e) => {
    const t = e.target;
    if (t.dataset.marca) { rascunho.marca[t.dataset.marca] = t.value; atualizarPrevia(); }
    if (t.dataset.modeloAtivo) rascunho.whatsapp.modelos[t.dataset.modeloAtivo].ativo = t.checked;
    if (t.id === "iAuto") rascunho.impressao.aoAceitar = t.checked;
    if (t.dataset.ptestePag != null) { lerPedidoTeste().pag = t.value; redesenharPreviaTeste(); }
    if (t.id === "iLargura") rascunho.impressao.largura = t.value;

    if (t.id === "sAtivo") rascunho.som.ativo = t.checked;
    if (t.id === "sVolume") alertas.tocarAlerta(rascunho.som.volume); // ao soltar o controle, já toca no volume escolhido
    if (t.id === "mLogo" && t.files[0]) {
      Fomito.lerImagem(t.files[0], 512).then((url) => { rascunho.marca.logo = url; renderConfiguracoes(); });
    }
  };
}

/* WhatsApp: pede o QR Code ao servidor
   e fica conferindo até o celular da loja ler o código */
let esperaWhatsApp = null;
async function conectarWhatsApp() {
  const desenhar = (s) => {
    const el = $("#wQr");
    if (!el) return;
    el.hidden = false;
    el.innerHTML = s.qr
      ? `<div class="qr"><img src="${s.qr}" width="180" height="180" alt="QR Code para conectar o WhatsApp"><div class="pilha" style="gap:4px"><b>Escaneie com o WhatsApp da loja</b><span class="pequeno suave">No celular: WhatsApp → Aparelhos conectados → Conectar um aparelho</span><span class="pequeno fraco">Aguardando a leitura. O código é atualizado automaticamente a cada 20 segundos.</span></div></div>`
      : s.erro
        ? `<div class="aviso">${icone("info", "ic--sm")}<span>${s.erro}</span></div>`
        : `<div class="pequeno suave linha" style="gap:8px">${icone("relogio", "ic--sm")}Gerando o QR Code...</div>`;
  };
  desenhar(await Fomito.acao("POST", "/whatsapp/conectar"));
  clearInterval(esperaWhatsApp);
  let vezes = 0;
  esperaWhatsApp = setInterval(async () => {
    if (++vezes > 100 || abaConfig !== "whatsapp") return clearInterval(esperaWhatsApp);
    const s = await Fomito.api("GET", "/whatsapp/status").catch(() => null);
    if (!s) return;
    if (!s.conectado) {
      desenhar(s);
      if (s.estado === "off") clearInterval(esperaWhatsApp);
      return;
    }
    clearInterval(esperaWhatsApp);
    await Fomito.sincronizar();
    rascunho = Fomito.config.ler();
    renderConfiguracoes();
    toast("WhatsApp conectado", "whatsapp");
  }, 2000);
}

/* Símbolo e nome do restaurante na barra do celular (o logo do menu lateral é o #logo) */
function atualizarMenuLoja() {
  const marca = Fomito.config.ler().marca;
  /* Barra do celular: símbolo e nome do restaurante, com a página atual embaixo */
  $("#barraSimbolo").innerHTML = Fomito.config.simbolo(marca);
  $("#barraNome").textContent = marca.nome;
}

/* No celular, o sino e o avatar vão para a barra do topo (no computador ficam no cabeçalho) */
const telaEstreita = window.matchMedia("(max-width: 1024px)");
function posicionarAcoesTopo() {
  const destino = telaEstreita.matches ? $("#barraAcoes") : $(".topo .linha");
  [$("#btnSom"), $("#btnAvisos"), $("#avatar")].forEach((el) => el && el.parentElement !== destino && destino.appendChild(el));
}
telaEstreita.addEventListener("change", posicionarAcoesTopo);
posicionarAcoesTopo();
Fomito.config.carregarFonte?.("Nunito");

/* Botão do sino: liga/desliga o som de novo pedido */
function atualizarBotaoSom() {
  const ativo = Fomito.config.ler().som.ativo;
  $("#btnSom").innerHTML = icone(ativo ? "som" : "mudo");
  $("#btnSom").title = ativo ? "Som de novo pedido ativado" : "Som de novo pedido desativado";
}
/* O sino liga/desliga o som só neste computador (cada balcão escolhe o seu) */
$("#btnSom").addEventListener("click", () => {
  const cfg = Fomito.config.ler();
  cfg.som.ativo = !cfg.som.ativo;
  Fomito.config.somNesteAparelho(cfg.som.ativo);
  if (rascunho) rascunho.som.ativo = cfg.som.ativo;
  atualizarBotaoSom();
  if (cfg.som.ativo) alertas.tocarAlerta();
  toast(cfg.som.ativo ? "Som de novo pedido ativado" : "Som de novo pedido desativado",cfg.som.ativo ? "som" : "mudo");
});

/* ---------- 8b. AVISOS (sininho) e bolinha do Estoque (ajuste 80) ----------
   O sininho junta o que pede atenção agora: pedidos novos, pedidos novos das mesas,
   mesa pedindo a conta e item do estoque que chegou no mínimo ou acabou.
   Cada aviso some sozinho quando resolve (aceitou o pedido, comprou o item). */
const minutosDesde = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? "agora" : `há ${m} min`; };
function listaAvisos() {
  const avisos = [];
  lerPedidos().filter((p) => p.status === "novo").forEach((p) => avisos.push({ tipo: "pedido", icone: p.modo === "entrega" ? "entrega" : "sacola", titulo: `Pedido #${p.num} aguardando início`, texto: `${nomeDoCliente(p)} · ${minutosDesde(p.criadoEm)}`, secao: "pedidos" }));
  rodadasDaColuna("novo").forEach(({ c, r }) => avisos.push({ tipo: "pedido", icone: "mesa", titulo: `Mesa ${String(c.mesa).padStart(2, "0")}: novo pedido`, texto: `${r.nome || c.nome || "Cliente"} · ${minutosDesde(r.hora)}`, secao: "pedidos" }));
  Fomito.comandas.abertas().filter((c) => c.pediuConta).forEach((c) => avisos.push({ tipo: "conta", icone: "conta", titulo: contaEnviadaPor(c) ? `Mesa ${String(c.mesa).padStart(2, "0")} enviada ao caixa por ${contaEnviadaPor(c)}` : `Mesa ${String(c.mesa).padStart(2, "0")} solicitou a conta`, texto: c.contaPedidaEm ? minutosDesde(c.contaPedidaEm) : "", secao: "comandas" }));
  const repor = precisaRepor().sort((a, b) => (a.situacao === "acabou" ? -1 : 0) - (b.situacao === "acabou" ? -1 : 0));
  const um = (i) => ({ tipo: i.situacao === "acabou" ? "acabou" : "estoque", icone: "estoque", titulo: i.situacao === "acabou" ? `${i.nome} esgotado` : `${i.nome} está no mínimo`, texto: `Saldo: ${qtdTexto(i.atual, i.unidade)}${i.minimo ? ` · mínimo ${qtdTexto(i.minimo, i.unidade)}` : ""}. Reposição necessária.`, secao: "estoque", repor: true });
  if (repor.length <= 3) repor.forEach((i) => avisos.push(um(i)));
  else avisos.push({ tipo: repor.some((i) => i.situacao === "acabou") ? "acabou" : "estoque", icone: "estoque", titulo: `${repor.length} itens do estoque para repor`, texto: repor.slice(0, 4).map((i) => i.nome).join(", ") + (repor.length > 4 ? "..." : ""), secao: "estoque", repor: true });
  return avisos;
}

let painelAvisos = null;
function fecharAvisos() { painelAvisos?.remove(); painelAvisos = null; $("#btnAvisos").setAttribute("aria-expanded", "false"); }
function desenharAvisos() {
  if (!painelAvisos) return;
  const avisos = listaAvisos();
  painelAvisos.innerHTML = `
    <div class="avisos-painel__topo"><h3>Avisos</h3><span class="pequeno fraco">${avisos.length ? `${avisos.length} ${avisos.length === 1 ? "pendente" : "pendentes"}` : ""}</span></div>
    ${avisos.map((a, i) => `<button class="aviso-item aviso-item--${a.tipo}" data-aviso="${i}"><span class="aviso-item__icone">${icone(a.icone)}</span><span class="aviso-item__texto"><b>${a.titulo.replace(/</g, "&lt;")}</b><span class="suave">${a.texto.replace(/</g, "&lt;")}</span></span></button>`).join("")
      || `<div class="avisos-vazio">${icone("check")}<span>Nenhum aviso no momento.<br>${estoqueLigado() ? "Novos pedidos e itens com estoque baixo aparecem aqui." : "Novos pedidos e solicitações de conta das mesas aparecem aqui."}</span></div>`}`;
  painelAvisos.onclick = (e) => {
    const b = e.target.closest("[data-aviso]");
    if (!b) return;
    const a = avisos[Number(b.dataset.aviso)];
    fecharAvisos();
    if (a.repor) { est.aba = "itens"; est.filtro = "repor"; est.compra = null; est.contagem = null; }
    if (podeVer(a.secao)) abrirSecao(a.secao);
  };
}
$("#btnAvisos").addEventListener("click", (e) => {
  e.stopPropagation();
  if (painelAvisos) return fecharAvisos();
  painelAvisos = document.createElement("div");
  painelAvisos.className = "avisos-painel";
  const r = $("#btnAvisos").getBoundingClientRect();
  painelAvisos.style.top = `${r.bottom + 8}px`;
  painelAvisos.style.right = `${Math.max(12, window.innerWidth - r.right)}px`;
  document.body.appendChild(painelAvisos);
  $("#btnAvisos").setAttribute("aria-expanded", "true");
  desenharAvisos();
});
document.addEventListener("click", (e) => { if (painelAvisos && !painelAvisos.contains(e.target)) fecharAvisos(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") fecharAvisos(); });

/* Bolinha no menu Estoque + número no sininho; aviso na tela quando um item chega no mínimo */
let reporAntes = null;
function atualizarAvisos() {
  const n = listaAvisos().length;
  $("#contaAvisos").textContent = n > 99 ? "99+" : n;
  $("#contaAvisos").hidden = !n;
  const repor = precisaRepor();
  $("#pontoEstoque").hidden = !repor.length;
  $("#pontoEstoque").classList.toggle("menu__ponto--acabou", repor.some((i) => i.situacao === "acabou"));
  const agora = new Set(repor.map((i) => i.id));
  if (reporAntes) {
    const novos = repor.filter((i) => !reporAntes.has(i.id));
    if (novos.length === 1) toast(`Estoque: ${novos[0].nome} ${novos[0].situacao === "acabou" ? "esgotado" : `atingiu o mínimo (${qtdTexto(novos[0].atual, novos[0].unidade)})`}. Reposição necessária.`, "estoque");
    else if (novos.length > 1) toast(`Estoque: ${novos.length} itens atingiram o mínimo. Consulte os avisos.`, "estoque");
  }
  reporAntes = agora;
  desenharAvisos();
}
document.addEventListener("fomito:estado", atualizarAvisos);
setInterval(() => desenharAvisos(), 30000); // "há X min" anda sozinho com a lista aberta

/* ---------- 9. INÍCIO ---------- */
const renderizadores = {
  dashboard: renderDashboard,
  pedidos: renderPedidos,
  comandas: renderComandas,
  frente: renderFrente,
  caixa: renderCaixa,
  movimentacoes: renderMovimentacoes,
  fechamentos: renderFechamentos,
  relatorios: renderRelatorios,
  contas: renderContas,
  cardapio: renderCardapio,
  estoque: renderEstoque,
  clientes: renderClientes,
  avaliacoes: renderAvaliacoes,
  convenios: renderConvenios,
  equipe: renderEquipe,
  configuracoes: renderConfiguracoes,
};

$("#logo").innerHTML = Fomito.logo(true);
if (usuarioLogado) {
  $("#avatar").textContent = iniciais(usuarioLogado.nome);
  $("#avatar").title = `Minha conta: ${usuarioLogado.nome}`;
  $("#avatar").setAttribute("aria-label", `Minha conta: ${usuarioLogado.nome}`);
}
/* Menu do usuário no avatar (computador e celular): senha, sair de todos os aparelhos, ajuda e sair.
   O administrador tem também os atalhos para Equipe e Configurações. O "Sair" do menu lateral continua. */
Fomito.conta.ligarMenu($("#avatar"), {
  atalhos: ehAdmin ? [
    { id: "equipe", rotulo: "Equipe", icone: "equipe", acao: () => abrirSecao("equipe") },
    { id: "configuracoes", rotulo: "Configurações", icone: "ajustes", acao: () => abrirSecao("configuracoes") },
  ] : [],
});
$("#btnSair").addEventListener("click", () => sessao.sair());
atualizarMenuLoja();
atualizarBotaoSom();
atualizarStatusLoja();
atualizarBadge();
atualizarAvisos();
renderAvisoTurno();
document.addEventListener("fomito:loja", () => { atualizarStatusLoja(); atualizarMenuLoja(); $("#logo").innerHTML = Fomito.logo(true); });
/* Menu: o atendente só vê as seções dele */
$$(".menu__item[data-secao], .menu__subitem[data-secao]").forEach((b) => { b.hidden = !podeVer(b.dataset.secao); });
/* Título de grupo sem nenhum item visível embaixo (até o próximo título) também some */
$$(".menu__grupo").forEach((titulo) => {
  let algum = false;
  for (let el = titulo.nextElementSibling; el && !el.classList.contains("menu__grupo"); el = el.nextElementSibling) if (!el.hidden) algum = true;
  titulo.hidden = !algum;
});
if (!estoqueLigado()) $("#btnAvisos").title = "Avisos: novos pedidos e solicitações de conta";
abrirSecao(new URLSearchParams(location.search).get("secao") || (ehAdmin ? "dashboard" : "pedidos"));

/* Palavra da notinha: Enter só termina a edição (a palavra fica numa linha) */
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.dataset?.rotuloCupom) { e.preventDefault(); e.target.blur(); }
});
