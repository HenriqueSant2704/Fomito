/* ==========================================================================
   FOMITO · PAINEL DA LANCHONETE
   --------------------------------------------------------------------------
   Organização:
     1. Dados do painel (vêm do servidor em Fomito.estado)
     2. Navegação do menu
     3. Visão geral → visao-geral.js (redesenho de 07/12); aqui ficam os ajudantes de gráfico que os Relatórios também usam
     4. Pedidos em tempo real (quadro)
     5. Comandas → comandas.js · Caixa → caixa.js
     6. Cardápio, Clientes, detalhe e lançamento de pedido → arquivos próprios
        (cardapio.js · clientes.js · pedido.js, carregados antes deste)
     7. Equipe (usuários garçom)
     8. Configurações (abas: Loja, Pagamentos, Caixas, Mesa, Impressora e som, WhatsApp e Sua marca; ver configuracoes.js)
     9. Início
   ========================================================================== */

const { dados, moeda, icone, $, $$, toast, sessao, alertas } = Fomito;

/* No painel entram o administrador (tudo) e o atendente (pelo perfil dele). Garçom, motoboy ou visitante voltam ao Portal. */
const usuarioLogado = sessao.exigir("admin", "atendente");
/* Etapa 4 (lote 5): cada tela e cada botão perguntam pela permissão (Fomito.pode, de compartilhado/js/permissoes.js),
   que vem do servidor a cada /estado. O servidor confere tudo de novo. O que é só do administrador (não é uma permissão)
   usa souAdmin(): gerir a Equipe e os Perfis e, desde a Etapa 5 (lotes 10b e 10c, a confirmar com o dono), as formas de
   pagamento, o modo da taxa e as formas que entram em cada caixa. Teste: test/telas-permissoes.test.js (os lugares de
   souAdmin() numa lista fixa; nenhum atalho novo de administrador). */
const pode = (chave) => Fomito.pode(chave);
const souAdmin = () => Fomito.estado.sessao?.perfil === "admin";
/* Perfil Cozinha (07/12, PLANO seção 26): sem "Ver valores dos pedidos", Pedidos e Comandas mostram só os itens, as
   observações e o tempo (sem preço, total, forma de pagamento, troco nem os botões de receber). O servidor nem manda os valores. */
const veValores = () => Fomito.veValores();
/* Mensalidade do Fomito (15/12): não é permissão de perfil; só o administrador e só com o controle ligado (mensalidade.js) */
const podeVer = (secao) => secao === "mensalidade" ? Fomito.mensalidade.visivel() : (secao !== "estoque" || estoqueLigado()) && !!Fomito.permissoes.TELA_DA_SECAO[secao] && pode(Fomito.permissoes.TELA_DA_SECAO[secao]);
/** A página inicial: a primeira que a pessoa pode ver (null: o perfil não tem nenhuma tela) */
const primeiraSecao = () => Fomito.permissoes.ORDEM_DAS_SECOES.find(podeVer) || null;
const iniciais = (nome) => nome.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();

/* ---------- 1. DADOS ----------
   Os números da Visão geral vêm de GET /visao-geral (visao-geral.js, redesenho de 07/12); a faixa "Agora", do /estado. */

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
  comandas: "Comandas",
  cardapio: "Cardápio",
  estoque: "Estoque",
  clientes: "Clientes",
  avaliacoes: "Avaliações",
  convenios: "Convênios",
  equipe: "Equipe",
  configuracoes: "Configurações",
  mensalidade: "Mensalidade do Fomito",
};

/* ---------- 2. NAVEGAÇÃO ---------- */
/* O menu é dividido por tarefa (Atendimento, Caixa, Gestão, Cadastros), com títulos fixos, e Configurações fica no rodapé.
   Grupos que abrem e fecham (nenhum hoje, desde 05/12/2026; o código fica pronto para quando precisar):
   o botão do grupo abre e fecha as subpáginas logo abaixo.
   Um grupo é o botão [data-grupo-menu="x"] + a lista [data-sub-menu="x"] com os botões das subpáginas. */
let secaoAtual = null;
/* Páginas sem item no menu (Etapa 1): marcam o item de onde se chega a elas, e o grupo dele fica aberto.
   "contas" (a antiga Configurações › Caixa) virou a aba Caixas de Configurações (07/12): abrirSecao leva para lá */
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
  /* Links antigos (?secao=contas, MENU_PAI): o cadastro dos caixas é a aba Caixas de Configurações */
  if (nome === "contas" && podeVer("contas")) { nome = "configuracoes"; abaConfig = "caixas"; }
  if (!titulos[nome] || !podeVer(nome) || (nome === "configuracoes" && !abasConfigVisiveis().length)) nome = primeiraSecao();
  if (!nome) return semTelas();
  if (nome !== "configuracoes") esquecerRascunhosDoServidor(); // saiu de Configurações (lote 5b): Entrega, Serviço e modo da taxa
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
  Fomito.mensalidade.aoTrocarDePagina(); // a faixa do lembrete some na própria página da mensalidade; o campinho marca onde está
}

/* Perfil sem nenhuma tela liberada: um aviso no lugar das páginas (o menu fica vazio) */
function semTelas() {
  if (secaoAtual === "frente") sairDaFrente();
  secaoAtual = null;
  $$(".menu__item, .menu__subitem").forEach((b) => b.classList.remove("ativo"));
  $$(".secao").forEach((s) => (s.hidden = s.dataset.secao !== "dashboard"));
  $('[data-secao="dashboard"].secao').innerHTML = `<div class="card painel-card"><p>${icone("cadeado", "ic--sm")} Seu perfil não tem telas liberadas. Fale com o administrador.</p></div>`;
  $("#tituloSecao").textContent = "";
  $("#barraSecao").textContent = "";
}

/* O menu mostra só as páginas que a pessoa pode ver; o título de grupo sem nenhum item visível também some.
   O interruptor "Recebendo pedidos" (pausar os pedidos) fica só com a permissão de Pedidos. */
function aplicarMenu() {
  $$(".menu__item[data-secao], .menu__subitem[data-secao]").forEach((b) => { b.hidden = !podeVer(b.dataset.secao); });
  $$(".menu__grupo").forEach((titulo) => {
    let algum = false;
    for (let el = titulo.nextElementSibling; el && !el.classList.contains("menu__grupo"); el = el.nextElementSibling) if (!el.hidden) algum = true;
    titulo.hidden = !algum;
  });
  $("#lojaAberta").closest(".status-loja").hidden = !pode("tela.pedidos") || !veValores(); // revisão do perfil Cozinha: sem os valores, sem o interruptor
}

/* As permissões mudaram (o administrador mexeu no perfil): o menu é refeito na hora, sem novo login.
   A página aberta que deixou de ser permitida dá lugar à primeira permitida; a que continua é redesenhada. */
let permissoesVistas = JSON.stringify(Fomito.estado.sessao?.permissoes || []);
document.addEventListener("fomito:estado", () => {
  const agora = JSON.stringify(Fomito.estado.sessao?.permissoes || []);
  if (agora === permissoesVistas) return;
  permissoesVistas = agora;
  aplicarMenu();
  toast("Seu acesso foi alterado pelo administrador.", "info");
  if (!secaoAtual || !podeVer(secaoAtual)) abrirSecao(primeiraSecao());
  else renderizadores[secaoAtual]();
});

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

/* Menu recolhido (Design, 07/12): só os ícones, no computador. A escolha fica lembrada por usuário neste computador
   (sem armazenamento, o menu abre aberto). O nome de cada item fica escondido só na tela (o leitor de tela continua lendo) e vai para o title enquanto o menu está estreito. */
const chaveMenuRecolhido = () => `fomito.menuRecolhido.${usuarioLogado.usuario || usuarioLogado.nome || ""}`;
function recolherMenu(recolher, lembrar = true) {
  document.body.classList.toggle("menu-recolhido", recolher);
  const botao = $("#recolherMenu");
  botao.setAttribute("aria-expanded", String(!recolher));
  botao.querySelector(".menu__texto").textContent = recolher ? "Expandir menu" : "Recolher menu";
  $$(".menu__item").forEach((item) => {
    const nome = item.querySelector(".menu__texto")?.textContent.trim() || "";
    if (recolher) item.title = nome;
    else item.removeAttribute("title");
  });
  if (lembrar) { try { if (recolher) localStorage.setItem(chaveMenuRecolhido(), "1"); else localStorage.removeItem(chaveMenuRecolhido()); } catch { /* sem armazenamento */ } }
}
$("#recolherMenu").addEventListener("click", () => recolherMenu(!document.body.classList.contains("menu-recolhido")));
try { if (localStorage.getItem(chaveMenuRecolhido()) === "1") recolherMenu(true, false); } catch { /* sem armazenamento: o menu abre aberto */ }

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
  /* Abrir, fechar e juntar pedem "Abrir e fechar caixa" (Etapa 4); sem ela, fica só o aviso */
  const botao = (acao, texto, primario = true) => !pode("caixa.abrir_fechar") ? "" : `<button class="btn ${primario ? "btn--primario" : "btn--contorno"} btn--sm" data-turno="${acao}">${texto}</button>`;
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

/* ---------- 3. VISÃO GERAL ----------
   Desde o redesenho de 07/12 a página fica em visao-geral.js (renderDashboard). Aqui ficam os ajudantes de gráfico
   que ela e os Relatórios usam: a largura do desenho, o topo e os valores do eixo, e o redesenho ao mudar a janela. */
/* O SVG estica na largura (preserveAspectRatio="none"). Para as letras e a linha não ficarem esticadas em telas
   largas, a largura do desenho (L) segue a do lugar onde ele aparece, na mesma proporção da altura.
   Devolve true quando L mudou (quem chamou desenha de novo). */
function larguraDoDesenho(g, el, alturaPx) {
  const w = el ? el.clientWidth : 0;
  if (!w) return false;
  const novo = Math.max(320, Math.round((w * g.A) / alturaPx));
  if (Math.abs(novo - g.L) < 4) return false;
  g.L = novo;
  return true;
}
/* Mudou o tamanho da janela (ou girou a TV/monitor): redesenha os gráficos visíveis */
let esperaGraficos = null;
window.addEventListener("resize", () => {
  clearTimeout(esperaGraficos);
  esperaGraficos = setTimeout(() => {
    if (document.querySelector("#cardGrafico .grafico") && !document.querySelector('[data-secao="dashboard"].secao')?.hidden) desenharVg();
    if (typeof desenharRelatorios === "function" && document.querySelector(".rel-grafico")) desenharRelatorios();
  }, 200);
});

/* Topo do eixo arredondado para um número "bonito" (100, 250, 500, 1 mil, 2,5 mil...) */
function topoDoEixo(maior) {
  if (maior <= 0) return 100;
  const passo = 10 ** Math.floor(Math.log10(maior));
  const fator = [1, 2, 2.5, 5, 10].find((f) => f * passo >= maior);
  return fator * passo;
}
const valorDoEixo = (v) => v >= 1000 ? `${String(+(v / 1000).toFixed(1)).replace(".", ",")} mil` : String(Math.round(v));

/* O tipo de cada caixa (a página Caixas usa: caixa.js) */
const TIPOS_CAIXA = { dinheiro_fisico: "Dinheiro físico", conta_bancaria: "Conta bancária", carteira_digital: "Maquininha / carteira digital", app_delivery: "App de delivery", entregador: "Caixa do entregador", outro: "Outro" };

/* Tipo do pedido sempre explícito, com ícone próprio (não confunde com quem lançou):
   Entrega · Rua, Retirada, Mesa. Sem etiqueta e sem cor (item 15). Design (lote 1): o canal é "Mesa" em todo lugar */
const TIPOS_PEDIDO = {
  entrega: { nome: "Entrega", icone: "entrega" },
  retirada: { nome: "Retirada", icone: "loja" },
  local: { nome: "Mesa", icone: "mesa" },
  frente: { nome: "Frente de caixa", icone: "registradora" }, // venda direta no balcão (Etapa 3)
};
/* 11/12 (decisão do Miguel): as mensagens de andamento do pedido saíram do WhatsApp (src/whatsapp.js › SO_CONTA).
   O cartão "Mensagens automáticas" e o "Restaurar mensagens" ficam fora da tela; os textos continuam gravados.
   12/12: também some das telas tudo o que dizia que o cliente recebe mensagem no WhatsApp (cartão e detalhe do pedido,
   Cancelar e Mesclar); o aviso ao cliente vai por notificação (push). true religa tudo junto. */
const MOSTRAR_MENSAGENS_PEDIDO = false;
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

/* ---------- Pedido atrasado (pedido do dono, 09/12/2026) ----------
   O prazo é o "Tempo estimado" que o restaurante escolhe em Configurações › Loja › Entrega: o número maior
   do texto ("35–50 min" → 50 min; "1h" → 60; "1h30" → 90). Sem número no texto, nenhum cartão pisca.
   Atrasado = passou do prazo, contando da hora do pedido, e ainda está em Novos, Em preparo ou Pronto/Em rota
   (entrega, retirada e as rodadas das mesas). O cartão ganha uma borda vermelha que pisca.
   O quadro é redesenhado a cada 3 s: --fase acerta o ponto da piscada pelo relógio, para ela não recomeçar a cada vez. */
const PISCA_ATRASO_MS = 1400;
function prazoAtrasoMin() {
  const t = String(Fomito.dados?.lanchonete?.tempoEntrega || "").toLowerCase();
  const h = t.match(/(\d+)\s*h(?:\s*(\d+))?/);
  if (h) return Number(h[1]) * 60 + Number(h[2] || 0);
  const nums = (t.match(/\d+/g) || []).map(Number).filter((n) => n > 0);
  return nums.length ? Math.max(...nums) : 0;
}
/** Minutos além do prazo (0 = dentro do prazo ou sem prazo configurado) */
function minutosAtraso(desde) {
  const prazo = prazoAtrasoMin();
  if (!prazo || !desde) return 0;
  const passou = Math.floor((Date.now() - desde) / 60000) - prazo;
  return passou > 0 ? passou : 0;
}
const ESTADOS_ATRASO = ["novo", "preparo", "pronto", "rota"];
const atrasoPedido = (p) => (ESTADOS_ATRASO.includes(p.status) ? minutosAtraso(p.criadoEm) : 0);
/** Classe, estilo e aviso do cartão atrasado ({ classe: "", estilo: "", aviso: "" } quando não está) */
function marcaAtraso(min) {
  if (!min) return { classe: "", estilo: "", aviso: "" };
  return {
    classe: "pedido--atrasado",
    estilo: ` style="--fase:-${Date.now() % PISCA_ATRASO_MS}ms"`,
    aviso: `<div class="pedido__atraso">${icone("relogio", "ic--sm")}<span><b>Atrasado</b> · ${min} min além do prazo de ${prazoAtrasoMin()} min</span></div>`,
  };
}

/* modo: com "entrega", o pedido concluído aparece como "Entregue" (Design, lote 1: "Entregue" só na entrega com motoboy) */
function tagStatus(status, modo) {
  const mapa = { novo: ["laranja", "Novo"], preparo: ["amarelo", "Em preparo"], pronto: ["roxo", "Pronto"], rota: ["roxo", "Em rota"], concluido: ["verde", "Concluído"], cancelado: ["vermelho", "Cancelado"] };
  const [cor] = mapa[status];
  const texto = Fomito.pedidos.nomeStatus(status, modo) || mapa[status][1];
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
  if (p.status === "pronto" && p.modo === "local" && veValores()) return { texto: "Confirmar retirada", proximo: "concluido" }; // a retirada recebe: sem valores, fica com quem recebe
  return null;
}

/* Todos os itens sem "Vai para a cozinha" (igual ao servidor: item fora do cardápio conta como cozinha) */
const soSemCozinha = (p) => (p.itens || []).length > 0 && p.itens.every(([id]) => dados.produtos.find((x) => x.id === Number(id))?.cozinha === false);


/* Quem está com o pedido depois de pronto. Receber várias contas juntas (07/12): "Recebida junto com…" numa linha própria */
function situacaoEntrega(p) {
  const junto = Fomito.pedidos.textoJunto(p.recebidoJunto, { tipo: "pedido", id: p.num });
  return situacaoDoPedido(p, junto ? [Fomito.esc(junto)] : []);
}

/* 18/12 (Miguel: "fica muito jogado"): a mensagem do pedido em blocos, cada informação na sua linha:
   1) o que aconteceu e a hora, em negrito (e o selo "Pago antes", quando for o caso)
   2) quem fez, pequeno
   3) a listinha do pagamento (Total pago e uma linha por forma, padrão de 18/12)
   4) os avisos que sobram (desconto, recebida junto, parte paga antes), cada um numa linha
   O mesmo desenho serve para retirada, entrega, Frente de caixa, mesa fechada e cancelado. */
function blocoSituacao({ classe = "concluido", ic = "check", titulo, selo = "", quem = "", lista = "", notas = [] }) {
  const avisos = notas.filter(Boolean);
  return `<div class="pedido__situacao pedido__situacao--${classe} situacao">${icone(ic, "ic--sm")}<div class="situacao__corpo">
    <div class="situacao__topo"><b>${titulo}</b>${selo ? `<span class="situacao__selo">${selo}</span>` : ""}</div>
    ${quem ? `<span class="situacao__quem">${quem}</span>` : ""}${lista}
    ${avisos.length ? `<div class="situacao__notas">${avisos.map((n) => `<span>${n}</span>`).join("")}</div>` : ""}
  </div></div>`;
}
/* Desconto ou valor a mais cobrado na hora (item 20), como aviso do bloco */
const notaAjuste = (p) => (p.ajusteValor?.diferenca && veValores() ? `<b class="${p.ajusteValor.diferenca < 0 ? "texto-desconto" : "texto-amais"}">${Fomito.ajusteValor.rotulo(p.ajusteValor.diferenca)}</b>${p.ajusteValor.motivo ? ` · ${Fomito.esc(p.ajusteValor.motivo)}` : ""}` : "");
/* "Pix R$ 20,00 pago antes, às 09:50 (Ana)": a parte paga antes de concluir (18/12) */
function notaParteAntes(p) {
  const a = p.adiantado;
  if (!a?.pagamentos?.length) return "";
  const formas = a.pagamentos.map((x) => `${Fomito.esc(Fomito.formaPag(x.forma)?.nome || x.forma)} ${moeda(Number(x.valor) || 0)}`).join(" + ");
  return `${formas} pago antes${a.em ? `, às ${Fomito.pedidos.hora(a.em)}` : ""}${a.por ? `, por ${Fomito.esc(a.por)}` : ""}`;
}
/* "por Ana" (sem nome, nada) */
const porQuem = (nome) => (nome ? `por ${Fomito.esc(nome)}` : "");

function situacaoDoPedido(p, notasExtras = []) {
  const h = Fomito.pedidos.hora;
  const valores = veValores();
  const antes = !!p.pagoAntes;
  const lista = valores && (p.pagoCom || p.pagamentos?.length) ? Fomito.pedidos.listaPago(p) : "";
  const notas = [
    valores && antes && p.pagoEm ? `Pago antes ${p.modo === "entrega" ? "da entrega" : "da retirada"}, às ${h(p.pagoEm)}${p.pagoPor ? `, por ${Fomito.esc(p.pagoPor)}` : ""}` : "",
    valores && !antes ? notaParteAntes(p) : "",
    notaAjuste(p),
    ...notasExtras,
  ];
  const selo = antes && valores ? "Pago antes" : "";
  if (p.modo !== "entrega") {
    if (p.status !== "concluido") return "";
    /* Etapa 3: venda da Frente de caixa */
    if (p.origem === "frente") return blocoSituacao({ titulo: `Vendido às ${h(p.entregueEm || p.criadoEm)}`, quem: porQuem(p.vendidoPor), lista, notas });
    return blocoSituacao({ titulo: `Retirado às ${h(p.entregueEm)}`, selo, quem: porQuem(p.retiradoPor), lista, notas });
  }
  if (p.status === "pronto") return blocoSituacao({ classe: "pronto", ic: "relogio", titulo: "Aguardando a saída do motoboy", notas: notasExtras });
  if (p.status === "rota") return blocoSituacao({ classe: "rota", ic: "entrega", titulo: `Saiu para entrega às ${h(p.saiuEm)}`, quem: p.motoboy ? `com ${Fomito.esc(p.motoboy)}` : "", notas: notasExtras });
  if (p.status === "concluido") return blocoSituacao({ titulo: `Entregue às ${h(p.entregueEm)}`, selo, quem: porQuem(p.motoboy || "motoboy"), lista, notas });
  return "";
}

/* Pedido cancelado: o motivo que foi para o cliente, quem cancelou e a hora */
function motivoCancelado(p) {
  if (p.status !== "cancelado") return "";
  const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const h = Fomito.pedidos.hora;
  /* Mesclar pedidos (11/12): não é cancelamento, os itens e o valor foram para o outro pedido */
  if (p.juntadoNo) return blocoSituacao({ classe: "mesclado", ic: "mesclar", titulo: `Mesclado no pedido #${p.juntadoNo.num}`, quem: [porQuem(p.juntadoNo.por), p.juntadoNo.em ? `às ${h(p.juntadoNo.em)}` : ""].filter(Boolean).join(" "), notas: [`Os itens e o valor estão no #${p.juntadoNo.num}.`] });
  return blocoSituacao({ classe: "cancelado", ic: "fechar", titulo: `Cancelado${p.canceladoEm ? ` às ${h(p.canceladoEm)}` : ""}`, quem: p.canceladoPor ? `por ${esc(p.canceladoPor)}` : "", notas: [p.motivoCancelamento ? `Motivo: ${esc(p.motivoCancelamento)}` : ""] });
}

/* Botão "Pagamento" do cartão (entrega e retirada), enquanto o pedido não foi pago:
   administrador → desconto, acréscimo e registrar pagamento; atendente → registrar pagamento.
   Junção com a main (02/12): é também o "cliente já pagou" do Miguel (o botão de dinheiro dele saiu para não ficarem
   dois botões com a mesma função). O "Já foi pago" do Lançar pedido continua (pedido.js). */
const emAberto = (p) => !["concluido", "cancelado"].includes(p.status);
const pagoAntes = (p) => Fomito.pedidos.pagoAntes(p);
const podePagamento = (p) => emAberto(p) && !pagoAntes(p) && p.pag !== "convenio" && pode("tela.pedidos") && veValores(); // Etapa 4: registrar o pagamento é de Pedidos
const NOME_AJUSTE = { desconto: "Desconto", acrescimo: "Acréscimo" };
const textoAjuste = (a) => `${NOME_AJUSTE[a.tipo]} de ${moeda(a.valor)}${a.percentual ? ` (${String(a.percentual).replace(".", ",")}%)` : ""}`;
function seloPagamento(p) {
  if (!emAberto(p)) return "";
  const a = p.ajustePedido;
  const forma = Fomito.formaPag(p.pagoCom)?.nome || p.pagoCom;
  return (a ? `<div class="pedido__situacao ${a.tipo === "desconto" ? "texto-desconto" : "texto-amais"}">${icone("editar", "ic--sm")}<span>${textoAjuste(a)} · ${Fomito.esc(a.motivo)}</span></div>` : "")
    /* 18/12 (Miguel): listinha simples (Total pago / Pix / Dinheiro) no lugar da frase */
    + (pagoAntes(p) ? `<div class="pedido__situacao pedido__situacao--concluido">${icone("check", "ic--sm")}<div class="pilha gap-4 min-0" style="flex:1"><b>Já pago · não cobrar</b>${Fomito.pedidos.listaPago(p, { curto: true })}<span class="pequeno">${Fomito.esc(p.pagoPor)} às ${Fomito.pedidos.hora(p.pagoEm)}</span></div></div>` : "")
    /* 18/12 (Miguel): pago só uma parte antes; o resto é cobrado na entrega ou na retirada */
    + (Fomito.pedidos.parteAberta(p) > 0 ? `<div class="pedido__situacao pedido__situacao--pronto">${icone("dinheiro", "ic--sm")}<div class="pilha gap-4 min-0" style="flex:1"><b>Pago só uma parte · cobrar ${moeda(Fomito.pedidos.aReceber(p))}</b>${Fomito.pedidos.listaPago(p, { curto: true })}<span class="pequeno">${Fomito.esc(p.adiantado.por)} às ${Fomito.pedidos.hora(p.adiantado.em)}</span></div></div>` : "");
}

/* Sem valores (Cozinha): no lugar do preço, quantos itens o pedido tem */
const qtdItensTexto = (n) => `<span class="pequeno fraco">${n} ${n === 1 ? "item" : "itens"}</span>`;
function cardPedido(p) {
  const forma = Fomito.formaPag(p.pag) || { icone: "dinheiro", nome: "Pagamento" };
  const acao = acaoDoPedido(p);
  const cobrar = Fomito.pedidos.aReceber(p); // com o desconto ou acréscimo do pedido, se houver (e sem a parte paga antes, 18/12)
  const pagamento = p.modo === "local"
    ? (p.pag
      ? `${icone(forma.icone, "ic--sm")}<span>${forma.nome} na retirada${p.pag === "dinheiro" && p.troco ? `<br>Troco para ${moeda(p.troco)}: separar <b>${moeda(p.troco - cobrar)}</b>` : ""}${p.telefone ? `<br>${p.telefone}` : ""}</span>`
      : `${icone("usuario", "ic--sm")}<span>Pagamento na retirada${p.telefone ? `<br>${p.telefone}` : ""}</span>`)
    : `${icone(forma.icone, "ic--sm")}<span>${forma.nome} na entrega${p.pag === "dinheiro" && p.troco ? `<br>Troco para ${moeda(p.troco)}: levar <b>${moeda(p.troco - cobrar)}</b>` : ""}</span>`;
  const atraso = marcaAtraso(atrasoPedido(p));
  return `
    <div class="card pedido ${p.status === "novo" ? "pedido--novo" : ""} ${p.status === "cancelado" ? "pedido--cancelado" : ""} ${atraso.classe}"${atraso.estilo} data-pedido="${p.num}" title="Ver detalhes do pedido">
      <div class="entre"><span class="forte num">#${p.num}</span><span class="pequeno fraco">${idadePedido(p)}</span></div>
      <div class="entre pedido__cliente"><span class="forte" title="${Fomito.esc(nomeDoCliente(p))}">${nomeDoCliente(p)}</span>${seloDoPedido(p)}</div>
      ${atraso.aviso}
      <div class="pedido__itens">${p.itens.map((item) => `<div class="pedido__item"><span class="pedido__item-nome"><b class="num">${item[1]}×</b> ${nomeItem(item)}</span>${Fomito.ajustesItemHtml(item)}</div>`).join("")}</div>
      ${!emAberto(p) || pagoAntes(p) || !veValores() ? "" : `<div class="pedido__pag">${pagamento}</div>`}
      ${seloPagamento(p)}${situacaoEntrega(p)}${motivoCancelado(p)}
      ${p.juntados?.length && emAberto(p) ? `<div class="pedido__editado">${icone("mesclar", "ic--sm")}<span>Mesclado com ${p.juntados.map((j) => `#${j.num}`).join(", ")}</span></div>` : ""}
      ${p.editadoEm && p.status === "novo" ? `<div class="pedido__editado">${icone("editar", "ic--sm")}<span>Editado${p.editadoPor ? ` por ${Fomito.esc(p.editadoPor)}` : ""} às ${Fomito.pedidos.hora(p.editadoEm)}</span></div>` : ""}
      ${MOSTRAR_MENSAGENS_PEDIDO && p.whats && !["concluido", "cancelado"].includes(p.status) ? (p.whatsSit === "falhou"
        ? `<div class="pedido__whats pedido__whats--falhou" title="${Fomito.esc(p.whatsErro || "")}">${icone("whatsapp", "ic--sm")}<span>WhatsApp não chegou: ${p.whats}</span></div>`
        : `<div class="pedido__whats">${icone("whatsapp", "ic--sm")}<span>WhatsApp ${p.whatsSit === "entregue" || p.whatsSit === "lida" ? "chegou" : "enviado"}: ${p.whats}</span></div>`) : ""}
      <div class="entre">${veValores() ? `<span class="preco">${p.ajustePedido && emAberto(p) ? `<s class="fraco pequeno">${moeda(totalPedido(p))}</s> ${moeda(Fomito.pedidos.aCobrar(p))}` : moeda(totalPedido(p))}</span>` : qtdItensTexto(Fomito.pedidos.qtdItens(p))}
        <span class="linha gap-6">
          ${p.status === "cancelado" ? (p.juntadoNo ? `<span class="tag tag--azul">Mesclado no #${p.juntadoNo.num}</span>` : `<span class="tag tag--vermelho">Cancelado</span>`) : ""}
          ${pagoAntes(p) && emAberto(p) ? `<span class="tag tag--verde">Pago</span>` : ""}
          ${emAberto(p) ? botaoMesclar(p) : ""}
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
  tipo: [["", "Todos"], ["entrega", "Entrega"], ["retirada", "Retirada"], ["mesa", "Mesa"], ["frente", "Frente de caixa"]],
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
  if (!veValores()) filtroPedAtual.pagamento = ""; // sem valores (Cozinha), o filtro de pagamento não aparece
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
        ${veValores() ? `<div class="fin-filtro"><span>Pagamento</span>${chips("pagamento")}</div>` : ""}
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
      ${veValores() ? `<div class="pagina-acoes"><button class="btn btn--primario btn--sm" data-lancar-pedido>${icone("mais", "ic--sm")} Lançar pedido</button></div>` : ""}
      ${barraFiltroPedidos()}
      <div class="kanban-topo" hidden title="Arraste o quadro ou use as setas para ver as outras colunas">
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
  /* Com parte paga antes (18/12), não há desconto nem acréscimo: vai direto para receber o que falta */
  const acao = Fomito.ajusteValor.permitido() && !(Fomito.pedidos.parteAberta(p) > 0) ? await escolherAcaoPagamento(p) : "pagar";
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
  return `<div class="pilha gap-4">
    <div class="entre"><span class="suave">Valor do pedido</span><span class="num">${moeda(totalPedido(p))}</span></div>
    ${a ? `<div class="entre pequeno ${a.tipo === "desconto" ? "texto-desconto" : "texto-amais"}"><span>${textoAjuste(a)} · ${Fomito.esc(a.motivo)}</span><span class="num">${a.tipo === "desconto" ? "−" : "+"} ${moeda(a.valor)}</span></div>` : ""}
    ${Fomito.pedidos.parteAberta(p) > 0 ? `<div class="entre pequeno texto-verde"><span>Já pago antes (${Fomito.esc(Fomito.pedidos.textoFormas(p))})</span><span class="num">− ${moeda(Fomito.pedidos.parteAberta(p))}</span></div>` : ""}
    <div class="entre"><span class="forte">${Fomito.pedidos.parteAberta(p) > 0 ? "Falta cobrar" : "Valor a cobrar"}</span><span class="preco">${moeda(Fomito.pedidos.aReceber(p))}</span></div>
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
      <div class="pilha gap-8">${opcoes.map(([id, ic, titulo, desc]) => `
        <button type="button" class="opcao" data-acao-pagamento="${id}" style="justify-content:flex-start;text-align:left" title="${desc}">
          <span class="opcao__icone">${icone(ic, "ic--sm")}</span>
          <span class="opcao__titulo">${titulo}</span>
        </button>`).join("")}</div>`,
    cancelar: "Cancelar",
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
  /* Etapa 4: o desconto vai até o limite da pessoa (o servidor confere de novo) */
  const passou = (v) => (tipo === "desconto" ? Fomito.ajusteValor.passaDoLimite(total, v) : null);
  const previa = (r) => {
    const v = calcular(r);
    if (valido(v) && passou(v)) return `<p class="form-erro" role="alert">${passou(v)}</p>`;
    return valido(v)
      ? `<div class="ajuste-dif ${tipo === "desconto" ? "ajuste-dif--desconto" : "ajuste-dif--amais"}"><span>${nome}</span><strong class="num">${tipo === "desconto" ? "−" : "+"} ${moeda(v)}</strong></div>
         <div class="entre"><span class="forte">Novo valor a cobrar</span><span class="preco">${moeda(total + (tipo === "desconto" ? -v : v))}</span></div>`
      : `<span class="pequeno fraco">Informe o ${nome.toLowerCase()} para visualizar o novo valor.</span>`;
  };
  const r = await Fomito.dialogo({
    titulo: `${atual ? "Alterar" : "Aplicar"} ${nome.toLowerCase()} · pedido #${p.num}`,
    topo: `<div class="entre"><span class="suave">Valor do pedido</span><span class="preco">${moeda(total)}</span></div>
      ${tipo === "desconto" && Fomito.ajusteValor.textoLimite(total) ? `<p class="pequeno suave">${Fomito.ajusteValor.textoLimite(total)}</p>` : ""}
      ${outro ? `<p class="pequeno fraco">O ${NOME_AJUSTE[outro.tipo].toLowerCase()} atual (${moeda(outro.valor)}) será substituído.</p>` : ""}`,
    campos: [
      { id: "modo", rotulo: `${nome} em`, tipo: "select", opcoes: [["valor", "R$ (valor)"], ["percentual", "% (porcentagem)"]], valor: atual?.percentual ? "percentual" : "valor" },
      { id: "valor", rotulo: "Valor", tipo: "numero", obrigatorio: true, valor: atual ? String(atual.percentual ?? atual.valor).replace(".", ",") : "", placeholder: "Ex.: 5,00 ou 10", // em R$ ou em %: sem o "R$" fixo
        validar: (v) => (Fomito.valor(v) > 0 ? null : `Informe o valor do ${nome.toLowerCase()}.`) },
      { id: "motivo", rotulo: "Motivo", obrigatorio: true, valor: atual?.motivo || "", placeholder: tipo === "desconto" ? "Ex.: cliente fiel, atraso na entrega" : "Ex.: item adicional solicitado", max: 200,
        validar: (v) => (v.length >= 3 ? null : `Informe o motivo do ${nome.toLowerCase()}.`),
        ajuda: MOTIVOS_AJUSTE[tipo].map((m) => `<button type="button" class="link" data-motivo-ajuste="${Fomito.esc(m)}">${m}</button>`).join(" · ") },
    ],
    confirmar: `${atual ? "Salvar" : "Aplicar"} ${nome.toLowerCase()}`,
    foco: false,
    aoDigitar: (v, camada) => { camada.querySelector("#previaAjuste").innerHTML = previa(v); },
  }, (camada) => {
    camada.querySelector(".form-erro").insertAdjacentHTML("beforebegin", `<div id="previaAjuste" class="pilha gap-6"></div>`);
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
  if (passou(calcular(r))) return toast(passou(calcular(r)), "info");
  const novo = await Fomito.pedidos.ajustar(p.num, { tipo, modo: r.modo, valor: r.valor, motivo: r.motivo });
  renderPedidos();
  toast(`${textoAjuste(novo.ajustePedido)} aplicado ao pedido #${p.num}. Valor a cobrar: ${moeda(novo.aCobrar)}.`, "check");
}

/** Administrador ou atendente: o cliente pagou antes do fim. O valor entra no caixa agora. */
async function registrarPagamentoPedido(p) {
  const parte = Fomito.pedidos.parteAberta(p); // 18/12: já pagou uma parte antes (cobra só o que falta)
  const esperado = Fomito.pedidos.aReceber(p);
  const r = await janelaPagamento({
    titulo: `Registrar pagamento · pedido #${p.num}`,
    subtitulo: p.cliente,
    total: esperado,
    rotuloTotal: parte > 0 ? `Falta cobrar (já pagou ${moeda(parte)} antes)` : p.ajustePedido ? `Valor a cobrar (${textoAjuste(p.ajustePedido).toLowerCase()})` : "Valor do pedido",
    combinado: p.pag ? `Forma informada pelo cliente: ${Fomito.esc(Fomito.formaPag(p.pag)?.nome || "-")}${p.pag === "dinheiro" && p.troco ? `, troco para ${moeda(p.troco)}` : ""}` : "",
    forma: p.pag || "",
    trocoCombinado: p.troco,
    botao: "Registrar pagamento",
    canal: p.modo === "entrega" ? "entrega" : "balcao", antecipado: !!p.painel, // lote 8: "Pago no app" só em pedido lançado pela loja
    partes: true, // 18/12: o cliente pagou antes em mais de uma forma (ex.: R$ 17 no Pix e o resto em dinheiro)
    restoDepois: p.modo === "entrega" ? "a entrega" : "a retirada", // 18/12: pagou só uma parte; o resto na entrega ou na retirada
  });
  if (!r) return;
  /* esperado (revisão da Etapa 3): o valor que a janela mostrava; se o pedido mudou nesse meio tempo, o servidor recusa */
  const pago = await Fomito.pedidos.pagar(p.num, r.emPartes
    ? { pagamentos: r.pagamentos, esperado, ...(r.parcial ? { parcial: true } : {}) }
    : { forma: r.forma, recebido: r.recebido, caixa: r.caixa, esperado });
  renderPedidos();
  if (Fomito.pedidos.parteAberta(pago) > 0) return toast(`Pedido #${p.num}: ${moeda(Fomito.pedidos.valorPago(pago))} pagos. Falta cobrar ${moeda(pago.aReceber)} na ${p.modo === "entrega" ? "entrega" : "retirada"}.`, "check");
  toast(`Pagamento do pedido #${p.num} registrado: ${moeda(parte > 0 ? esperado : pago.aCobrar)}${pago.trocoDado ? `, troco de ${moeda(pago.trocoDado)}` : ""}.`, "check");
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

/* O aviso do andamento ao cliente sai do servidor por notificação (push, src/push.js): recebido, em preparo (ao aceitar),
   saiu para entrega e entregue (pelo motoboy). Desde 11/12 não vai mais pelo WhatsApp. */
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
  /* Retirada pronta (10/12): diz se o cliente foi avisado no WhatsApp ou se a loja precisa chamar */
  else if (p.status === "pronto") toast(avisoProntoRetirada(p), "sino");
  else if (p.status === "concluido" && p.pagoAntes) toast(`Pedido #${p.num} retirado. Já estava pago.`, "check");
  else if (p.status === "concluido") toast(`Pedido #${p.num} retirado${p.trocoDado ? ` · troco ${moeda(p.trocoDado)}` : ""}. Pagamento no caixa.`, "check");
  else toast(`Pedido #${p.num} atualizado`, "check");
});

/* Toast da retirada pronta: com o WhatsApp da loja conectado e o celular do cliente, ele recebe o aviso para vir retirar */
function avisoProntoRetirada(p) {
  const cfg = Fomito.estado?.config || {};
  /* Administrador recebe a configuração completa; a equipe, só se a loja manda as mensagens da retirada */
  const zap = MOSTRAR_MENSAGENS_PEDIDO && (cfg.whatsapp ? cfg.whatsapp.conectado === true && cfg.whatsapp.modelos?.pronto_balcao?.ativo !== false : cfg.avisosWhatsApp?.retirada);
  if (zap && p.telefone) return `Pedido #${p.num} pronto. O cliente foi avisado no WhatsApp para vir retirar`;
  return `Pedido #${p.num} pronto para o cliente retirar${p.telefone ? "" : " (sem celular cadastrado: chame o cliente pelo nome)"}`;
}

/* "Cliente retirou": como ele pagou no balcão. Convênio não cobra. */
function janelaRetirada(p) {
  const parte = p.pag === "convenio" ? 0 : Fomito.pedidos.parteAberta(p); // 18/12: pagou uma parte antes
  const total = p.pag === "convenio" ? totalPedido(p) : Fomito.pedidos.aReceber(p); // com o desconto ou acréscimo do pedido, se houver
  return janelaPagamento({
    titulo: `Confirmar retirada · pedido #${p.num}`,
    subtitulo: p.cliente,
    total,
    ...(parte > 0 ? { rotuloTotal: `Falta cobrar (já pagou ${moeda(parte)} antes)` } : p.ajustePedido ? { rotuloTotal: `Valor a cobrar (${textoAjuste(p.ajustePedido).toLowerCase()})` } : {}),
    combinado: p.pag ? `Forma informada pelo cliente: ${Fomito.esc(Fomito.formaPag(p.pag)?.nome || "-")}${p.pag === "dinheiro" && p.troco ? `, troco para ${moeda(p.troco)}` : ""}` : "Pagamento na retirada",
    forma: p.pag === "convenio" ? "convenio" : p.pag || "",
    trocoCombinado: p.troco,
    botao: p.pag === "convenio" ? "Confirmar retirada" : "Confirmar recebimento e retirada",
    ajuste: p.pag !== "convenio" && !(parte > 0), // desconto ou valor a mais, com motivo (item 20); com parte paga antes, não
    partes: p.pag !== "convenio", // 17/12: receber em partes (ex.: Pix + dinheiro), o mesmo envio da Frente de caixa
  }).then((r) => r && (r.emPartes
    ? { pagamentos: r.pagamentos, ajuste: r.ajuste, esperado: total }
    : { forma: r.forma, recebido: r.recebido, ajuste: r.ajuste, caixa: r.caixa, esperado: total })); // esperado: o valor mostrado (revisão da Etapa 3)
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
/* enviar (Lote 3C, convênio): a janela envia com ela aberta. Deu certo: fecha com { ...resultado, feito }. Sem resposta
   ou nada enviado: fica aberta, com os campos, para tocar de novo (a mesma chave). Outro erro: fecha com { erro }.
   canal e antecipado (Etapa 5 · lote 8): as formas do canal no cadastro; avisarForma (lote 9c): avisa quando a forma
   informada foi desligada. */
/* partes (Miguel, 17/12): mostra "Receber em partes" (ex.: R$ 17 no Pix e R$ 100 em dinheiro, em-partes.js). Pronto, devolve
   { emPartes: true, pagamentos: [{ forma, valor, recebido, caixa }], ajuste, valor, troco } no lugar de uma forma só. */
/* restoDepois (Miguel, 18/12, pago só uma parte antes): ex. "a entrega". No modo em partes aparece "Deixar R$ X para a
   entrega": devolve { emPartes: true, parcial: true, pagamentos } com as partes que somam MENOS que o total. */
function janelaPagamento({ titulo, subtitulo = "", total, rotuloTotal = "Valor do pedido", combinado = "", forma = "", trocoCombinado = null, botao = "Confirmar", valorEditavel = false, observacao = false, ajuste = false, descontoConvenio = false, enviar = null, canal = "balcao", antecipado = false, avisarForma = true, partes = false, restoDepois = "" }) {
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
  /* Receber em partes (17/12): ep = null (uma forma só) ou o estado das partes (Fomito.emPartes). r.forma, r.recebido e
     r.caixa passam a ser a parte que está sendo digitada. */
  const EP = Fomito.emPartes;
  const podePartes = partes && !convenio && !valorEditavel && !descontoConvenio && !!EP;
  let ep = null;
  /* Por etapas (Miguel, 18/12: opções demais na mesma janela). 1 Valor (só quem pode cobrar outro valor), 2 Como vai pagar
     (só onde dá para pagar em partes) e 3 Pagamento. Etapa sem escolha não aparece. modo: "uma" | "partes" | "parte"
     (só uma parte agora, o resto na entrega ou na retirada: só com restoDepois). */
  const ET = Fomito.etapasPag;
  const temValor = comAjuste && AV.permitido();
  const temComo = podePartes;
  let modo = "uma";
  const NOME_MODO = { uma: "Uma forma só", partes: "Mais de uma forma", parte: "Parte agora, resto depois" };
  const etapas = () => [
    ...(temValor ? [{ id: "valor", nome: "Valor", resumo: moeda(valor()) }] : []),
    ...(temComo ? [{ id: "como", nome: "Como vai pagar", resumo: NOME_MODO[modo] }] : []),
    { id: "pagamento", nome: "Pagamento" },
  ];
  let etapa = etapas()[0].id;
  const formaInicial = r.forma;
  /* Convênio pago em parte: quanto ficaria faltando (em aberto ou de desconto) */
  const falta = () => (descontoConvenio && valor() > 0 && valor() < total - 0.005 ? arred(total - valor()) : 0);
  const notas = () => { const v = valor(); return [...new Set([trocoCombinado, Math.ceil(v / 10) * 10, Math.ceil(v / 50) * 50, Math.ceil(v / 100) * 100])].filter((n) => n && n > v).slice(0, 3); };
  const caixaAberto = () => !!Fomito.caixa.aberto();
  const problema = () => {
    if (!caixaAberto()) return "O caixa está fechado. Abra o caixa em Caixa › Caixas para registrar o pagamento.";
    if (ep) return EP.problema(ep, r, CR, pessoa);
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
    if (ep) return EP.blocoDinheiro(ep, r, ep.soParte ? { resto: restoDepois } : undefined);
    if (r.forma !== "dinheiro") return "";
    if (!r.recebido) return `<div class="troco-caixa aviso-campo">${icone("info", "ic--sm")}<span>Campo obrigatório: o troco é calculado a partir do valor recebido.</span></div>`;
    const v = numero(r.recebido);
    return v < valor()
      ? `<div class="troco-caixa erro"><span>Faltam</span><strong class="num">${moeda(valor() - v)}</strong></div>`
      : `<div class="troco-caixa"><span>Troco a devolver</span><strong class="num">${moeda(v - valor())}</strong></div>`;
  };
  const areaConfirmar = () => {
    if (etapa === "como") return "";
    if (etapa === "valor") {
      const erroV = !caixaAberto() ? problema() : AV.problema(aj, total);
      const mostrarV = erroV && (!caixaAberto() || (aj.aberto && String(aj.cobrado).trim() !== ""));
      return `${mostrarV ? `<p class="form-erro">${erroV}</p>` : ""}
        <button class="btn btn--primario btn--bloco" data-etapa-seguir ${erroV ? "disabled" : ""}>Continuar · cobrar ${moeda(valor())} ${icone("seta", "ic--sm")}</button>`;
    }
    if (ep && ep.soParte && !EP.coberto(ep) && !EP.fecha(ep, r)) return areaSoParte();
    if (ep) {
      const erroP = problema();
      const mostrarP = erroP && (r.recebido !== "" || ep.valor !== "" || !caixaAberto() || (/caixa/i.test(erroP) && !!r.forma));
      return `${mostrarP ? `<p class="form-erro">${erroP}</p>` : ""}
        <button class="btn btn--primario btn--bloco" data-confirmar ${erroP ? "disabled" : ""}>${icone(EP.fecha(ep, r) ? "check" : "mais", "ic--sm")} ${EP.rotulo(ep, r, botao)}</button>
        ${podeDeixarResto() ? `<button type="button" class="btn btn--contorno btn--bloco btn--duas-linhas" data-resto-depois>${icone("relogio", "ic--sm")}<span class="btn__textos"><span>Deixar o resto para depois</span><small>${moeda(restoQueFica())} fica para ${Fomito.esc(restoDepois)}</small></span></button>` : ""}`;
    }
    const erro = problema();
    const mostrar = erro && (r.recebido !== "" || !caixaAberto() || /caixa/i.test(erro) && !!r.forma || (valorEditavel && (valor() > total + 0.005 || !(valor() > 0))) || (comAjuste && aj.aberto && String(aj.cobrado).trim() !== "") || (falta() && r.quitar));
    const texto = comAjuste && AV.mudou(aj, total) ? `${botao} · ${moeda(valor())}` : falta() && r.quitar ? `${botao} e quitar` : botao;
    return `${mostrar ? `<p class="form-erro">${erro}</p>` : ""}
      <button class="btn btn--primario btn--bloco" data-confirmar ${erro ? "disabled" : ""}>${icone("check", "ic--sm")} ${texto}</button>`;
  };
  /* Pago só uma parte agora (18/12): o que ficaria para depois, contando a parte que está sendo digitada (se estiver certa) */
  const digitadaOk = () => !!ep && !!r.forma && !EP.problema(ep, r, CR, pessoa) && EP.daForma(ep, r) > 0 && !EP.fecha(ep, r);
  const restoQueFica = () => (ep ? arred(EP.falta(ep) - (digitadaOk() ? EP.daForma(ep, r) : 0)) : 0);
  /* Mais de uma forma (Miguel, 18/12: "sumiu a opção de pagar metade no Pix e o resto depois"): com uma parte já paga (ou
     digitada), "Pagar o resto depois" deixa o que falta para a entrega ou a retirada, em qualquer forma. Não vale com
     desconto ou valor a mais (a parte paga antes não aceita ajuste). */
  const podeDeixarResto = () => !!restoDepois && !!ep && !ep.soParte && !(comAjuste && AV.mudou(aj, total))
    && (ep.partes.length > 0 || digitadaOk()) && !EP.coberto(ep) && restoQueFica() > 0.005;
  /* Etapa "Só uma parte agora": o botão principal registra o que foi pago e deixa o resto para a entrega ou a retirada;
     "Pagou também em outra forma" guarda esta parte e pede a próxima (ex.: R$ 20 no Pix e R$ 10 em dinheiro agora) */
  const areaSoParte = () => {
    const erroP = problema();
    const mostrarP = erroP && (r.recebido !== "" || ep.valor !== "" || !caixaAberto() || (/caixa/i.test(erroP) && !!r.forma));
    const pode = caixaAberto() && (digitadaOk() || (ep.partes.length > 0 && !r.forma));
    const agora = arred(EP.pago(ep) + (digitadaOk() ? EP.daForma(ep, r) : 0));
    return `${mostrarP && !(ep.partes.length && !r.forma) ? `<p class="form-erro">${erroP}</p>` : ""}
      <button type="button" class="btn btn--primario btn--bloco btn--duas-linhas btn-resto-depois" data-resto-depois ${pode ? "" : "disabled"}>${icone("check", "ic--sm")}${pode ? `<span class="btn__textos"><span>Confirmar ${moeda(agora)} agora</span><small>${moeda(restoQueFica())} fica para ${Fomito.esc(restoDepois)}</small></span>` : " Digite quanto o cliente pagou agora"}</button>
      ${digitadaOk() ? `<button type="button" class="btn btn--contorno btn--bloco" data-confirmar>${icone("mais", "ic--sm")} Pagou também em outra forma</button>` : ""}`;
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

  /* O quadro do valor: na etapa Valor, o valor do pedido; depois dela, o que vai ser cobrado (com o desconto ou o a mais) */
  const caixaTotal = () => {
    const outro = etapa !== "valor" && (ep ? Math.abs(ep.alvo - total) >= 0.005 : comAjuste && AV.mudou(aj, total));
    const v = etapa === "valor" ? total : ep ? ep.alvo : valor();
    return `<div class="receber__total"><span class="rotulo">${outro ? "Valor a cobrar" : rotuloTotal}</span><span class="preco">${moeda(v)}</span>${outro ? `<span class="pequeno suave">${Fomito.esc(rotuloTotal)} ${moeda(total)} · ${AV.rotuloMeio(arred(v - total))}</span>` : ""}${combinado ? `<span class="pequeno suave">${combinado}</span>` : ""}</div>`;
  };
  /* Etapa "Como vai pagar": os botões grandes */
  const corpoComo = () => ET.escolhas([
    { id: "uma", icone: "check", titulo: "Uma forma só", texto: formaInicial && formaInicial !== "convenio" ? `Ex.: tudo no ${Fomito.nomeForma(formaInicial)}` : "Tudo no Pix, no cartão ou em dinheiro" },
    /* Miguel (21/12): sem o 3º botão "Uma parte agora": em Mais de uma forma, depois da 1ª parte, "Deixar o resto para depois" */
    { id: "partes", icone: "moeda", titulo: "Mais de uma forma", texto: restoDepois && !AV.mudou(aj, total) ? `Ex.: R$ 17,00 no Pix e o resto em dinheiro, agora ou ${restoDepois === "a entrega" ? "na entrega" : "na retirada"}` : "Ex.: R$ 17,00 no Pix e o resto em dinheiro" },
  ]);
  /* Muda de etapa. Voltar para Valor ou Como vai pagar desfaz o que foi digitado no pagamento. */
  const irPara = (id) => {
    etapa = id;
    if (id !== "pagamento") { ep = null; modo = "uma"; r.forma = formaInicial; r.recebido = ""; r.caixa = CR.acertar(null, r.forma, pessoa); }
  };
  const escolherModo = (m) => {
    modo = m;
    etapa = "pagamento";
    if (m === "uma") { ep = null; return; }
    ep = EP.novo(valor(), comAjuste ? AV.paraEnviar(aj, total) : null);
    if (m === "parte") Object.assign(ep, { soParte: true, semPadrao: true });
    r.forma = ""; r.recebido = ""; r.caixa = null;
  };

  return new Promise((resolver) => {
    const camada = document.createElement("div");
    camada.className = "sobreposicao sobreposicao--centro";
    document.body.appendChild(camada);
    let enviado = false;
    let enviando = false; // Lote 3C (segunda revisão): com o envio no ar, Esc e o fundo não fecham a janela
    const fechar = (resultado) => { camada.remove(); document.removeEventListener("keydown", tecla); resolver(resultado); };
    const tecla = (e) => { if (e.key === "Escape" && !enviando) fechar(null); };
    document.addEventListener("keydown", tecla);
    const desenhar = () => {
      camada.innerHTML = `
        <div class="folha receber" style="--largura:460px">
          <div class="folha__topo"><div class="pilha gap-2"><h2>${Fomito.esc(titulo)}</h2><span class="pequeno suave">${Fomito.esc(subtitulo)}</span></div><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
          ${ET ? ET.barra(etapas(), etapa) : ""}
          ${caixaTotal()}
          ${etapa === "valor" ? AV.html(aj, total) : etapa === "como" ? corpoComo() : ep ? corpoPartes() : `
          ${comAjuste && !temValor ? AV.html(aj, total) : ""}
          ${valorEditavel ? `
            <div class="campo"><label for="valorPagamento" title="Para pagamento parcial, reduza o valor.">Valor pago pelo cliente agora</label>
              ${Fomito.campoMoeda(`<input class="input num" id="valorPagamento" inputmode="decimal" value="${r.valor}">`)}</div>` : ""}
          ${descontoConvenio ? `<div id="blocoFalta" class="pilha gap-10">${blocoFalta()}</div>` : ""}
          ${convenio
            ? `<div class="aviso aviso--convenio">${icone("convenio", "ic--sm")}<span><b>Convênio:</b> não realize cobrança. O valor será lançado na conta do cliente na loja.</span></div>`
            : `${formaVale || !avisarForma ? "" : `<div class="aviso">${icone("info", "ic--sm")}<span>A forma ${Fomito.esc(Fomito.nomeForma(forma))} foi desligada; escolha outra.</span></div>`}
              <div class="campo"><span class="rotulo-campo">Forma de pagamento</span>
                <div class="formas-painel">
                  ${formas.map((f) => `<button class="opcao ${r.forma === f.id ? "ativa" : ""}" data-forma="${f.id}"><span class="opcao__icone">${icone(f.icone, "ic--sm")}</span><span class="opcao__titulo pequeno">${Fomito.esc(f.nome)}</span></button>`).join("")}
                </div></div>
              ${CR.html(r.forma, pessoa, r.caixa)}`}
          ${r.forma === "dinheiro" ? `
            <div class="campo"><label for="recebidoPagamento">Valor recebido em dinheiro <span class="obrigatorio">*</span></label>
              ${Fomito.campoMoeda(`<input class="input num ${r.recebido ? "" : "input--pendente"}" id="recebidoPagamento" inputmode="decimal" placeholder="Valor entregue pelo cliente" value="${r.recebido}">`)}
              <div class="notas" id="notasPagamento">${botoesNotas()}</div>
            </div>
            <div id="caixaTroco">${blocoTroco()}</div>` : ""}
          ${observacao ? `<div class="campo"><label for="obsPagamento">Observação <span class="fraco">(opcional)</span></label><input class="input" id="obsPagamento" maxlength="200" value="${r.obs.replace(/"/g, "&quot;")}"></div>` : ""}
`}
          ${etapa !== etapas()[0].id ? ET.voltar() : ""}
          <div id="areaConfirmar">${areaConfirmar()}</div>
        </div>`;
    };
    function botoesNotas() {
      if (ep) {
        const v = EP.falta(ep);
        const ns = [...new Set([Math.ceil(v / 10) * 10, Math.ceil(v / 50) * 50, Math.ceil(v / 100) * 100])].filter((n) => n > v + 0.005).slice(0, 3);
        return `<button data-nota="${v}">Valor que falta</button>${ns.map((n) => `<button data-nota="${n}">${moeda(n)}</button>`).join("")}`;
      }
      return `<button data-nota="${valor()}">Valor exato</button>
        ${notas().map((n) => `<button data-nota="${n}">${moeda(n)}${n === trocoCombinado ? " (combinado)" : ""}</button>`).join("")}`;
    }
    /* Modo "Receber em partes": a lista das partes, e (enquanto falta) a forma, o caixa e o valor da próxima parte */
    function corpoPartes() {
      /* Só uma parte agora: a caixinha "Pago agora" só aparece depois da 1ª forma guardada */
      const topo = ep.soParte && !ep.partes.length ? "" : EP.html(ep, { titulo: ep.soParte ? "Pago agora" : "Mais de uma forma", sair: "" });
      if (EP.coberto(ep)) return topo;
      const nomeForma = r.forma ? Fomito.nomeForma(r.forma) : "";
      return `${topo}
        <div class="campo"><span class="rotulo-campo">${ep.soParte ? (ep.partes.length ? "Em que outra forma?" : "Em que forma o cliente pagou agora?") : ep.partes.length ? "Forma da próxima parte" : "Forma da primeira parte"}</span>
          <div class="formas-painel">
            ${formas.map((f) => `<button class="opcao ${r.forma === f.id ? "ativa" : ""}" data-forma="${f.id}"><span class="opcao__icone">${icone(f.icone, "ic--sm")}</span><span class="opcao__titulo pequeno">${Fomito.esc(f.nome)}</span></button>`).join("")}
          </div></div>
        ${r.forma ? CR.html(r.forma, pessoa, r.caixa) : ""}
        ${EP.campoValor(ep, r, ep.soParte ? { rotulo: `Quanto o cliente pagou no ${nomeForma} agora?`, ajuda: `O resto fica para ${restoDepois}.` } : undefined)}
        ${r.forma === "dinheiro" ? `
          <div class="campo"><label for="recebidoPagamento">Valor recebido em dinheiro <span class="obrigatorio">*</span></label>
            ${Fomito.campoMoeda(`<input class="input num ${r.recebido ? "" : "input--pendente"}" id="recebidoPagamento" inputmode="decimal" placeholder="Valor entregue pelo cliente" value="${r.recebido}">`)}
            <div class="notas" id="notasPagamento">${botoesNotas()}</div>
          </div>
          <div id="caixaTroco">${blocoTroco()}</div>` : ""}`;
    }
    const parcial = () => {
      if ($("#caixaTroco", camada)) $("#caixaTroco", camada).innerHTML = blocoTroco();
      if ($("#notasPagamento", camada)) $("#notasPagamento", camada).innerHTML = botoesNotas();
      $("#areaConfirmar", camada).innerHTML = areaConfirmar();
      $("#recebidoPagamento", camada)?.classList.toggle("input--pendente", !r.recebido);
      if (comAjuste && !ep) AV.atualizar(camada, aj, total);
    };
    /* Muda a escolha "em aberto / desconto" sem tirar o cursor do campo de valor */
    const desenharFalta = () => { const el = $("#blocoFalta", camada); if (el && !el.contains(document.activeElement)) el.innerHTML = blocoFalta(); };
    const confirmar = async () => {
      if (etapa !== "pagamento" || problema() || enviado) return;
      if (ep) {
        /* Parte que não fecha a conta: fica na lista e a próxima forma recebe o que falta */
        if (!EP.coberto(ep)) {
          const fechou = EP.fecha(ep, r);
          const parte = EP.adicionar(ep, r, CR.agora().find((k) => k.id === r.caixa)?.nome);
          r.caixa = null;
          if (!fechou) {
            desenhar();
            toast(`${moeda(parte.valor)} no ${Fomito.nomeForma(parte.forma).toLowerCase().replace(/^pix$/, "Pix")} adicionado. Falta receber ${moeda(EP.falta(ep))}.`, "check");
            return $("[data-forma]", camada)?.focus();
          }
        }
        enviado = true;
        return fechar({ emPartes: true, pagamentos: EP.paraEnviar(ep), ajuste: ep.ajuste, valor: ep.alvo, troco: EP.trocoTotal(ep), forma: "misto", caixa: null });
      }
      enviado = true; // um clique só
      const resultado = {
        forma: r.forma, valor: valor(), recebido: r.forma === "dinheiro" ? arred(numero(r.recebido)) : null, obs: r.obs.trim(), caixa: convenio ? null : r.caixa,
        ajuste: comAjuste ? AV.paraEnviar(aj, total) : null,
        desconto: falta() && r.quitar ? { motivo: r.motivo.trim(), valor: falta() } : null,
      };
      if (!enviar) return fechar(resultado);
      enviando = true;
      try {
        fechar({ ...resultado, feito: await enviar(resultado) });
      } catch (err) {
        if (!(err.semResposta || err.naoEnviado)) return fechar({ ...resultado, erro: err });
        enviado = false; // a janela continua aberta, com os campos: tocar de novo reenvia o mesmo recebimento
        toast(err.message, "info");
      } finally {
        enviando = false;
      }
    };
    /* Etapa Valor → a próxima (Como vai pagar ou, sem ela, o pagamento numa forma só) */
    const seguir = () => {
      if (etapa !== "valor") return;
      const erro = !caixaAberto() ? problema() : AV.problema(aj, total);
      if (erro) return toast(erro, "info");
      if (temComo) etapa = "como"; else escolherModo("uma");
      desenhar();
      $("[data-modo-pag], [data-forma]", camada)?.focus();
    };
    desenhar();
    camada.addEventListener("click", (e) => {
      if (e.target === camada || e.target.closest("[data-fechar]")) return enviando ? toast("Aguarde: o pagamento ainda está sendo enviado.", "info") : fechar(null);
      if (e.target.closest("[data-etapa-seguir]")) return seguir();
      const ir = e.target.closest("[data-etapa-ir]");
      if (ir && !enviado) { irPara(ir.dataset.etapaIr); return desenhar(); }
      if (e.target.closest("[data-etapa-voltar]") && !enviado) {
        const lista = etapas().map((x) => x.id);
        irPara(lista[Math.max(0, lista.indexOf(etapa) - 1)]);
        return desenhar();
      }
      const md = e.target.closest("[data-modo-pag]");
      if (md) { escolherModo(md.dataset.modoPag); desenhar(); return $("[data-forma]", camada)?.focus(); }
      if (e.target.closest("[data-resto-depois]") && ep && !enviado) {
        /* A parte digitada (se estiver certa) entra na lista; o resto fica para a entrega ou a retirada */
        if (digitadaOk()) EP.adicionar(ep, r, CR.agora().find((k) => k.id === r.caixa)?.nome);
        if (!ep.partes.length || EP.coberto(ep)) return desenhar();
        enviado = true;
        return fechar({ emPartes: true, parcial: true, pagamentos: EP.paraEnviar(ep), ajuste: null, valor: EP.pago(ep), resto: EP.falta(ep), troco: EP.trocoTotal(ep), forma: "misto", caixa: null });
      }
      if (e.target.closest("[data-partes-sair]")) { irPara(temComo ? "como" : "pagamento"); return desenhar(); }
      const rem = e.target.closest("[data-parte-remover]");
      if (rem && ep) { ep.partes.splice(Number(rem.dataset.parteRemover), 1); return desenhar(); }
      const acao = comAjuste && !ep && etapa !== "como" ? AV.clique(e, aj) : null;
      if (acao === "redesenhar") { desenhar(); return $("#ajusteCobrado", camada)?.focus(); }
      if (acao === "parcial") return parcial();
      const q = e.target.closest("[data-quitar]");
      if (q) { r.quitar = q.dataset.quitar === "1"; $("#blocoFalta", camada).innerHTML = blocoFalta(); parcial(); return r.quitar && $("#motivoDesconto", camada)?.focus(); }
      const f = e.target.closest("[data-forma]");
      if (f) { r.forma = f.dataset.forma; r.recebido = ""; if (ep) ep.valor = ""; r.caixa = CR.acertar(r.caixa, r.forma, pessoa); desenhar(); return $("#valorParte, #recebidoPagamento", camada)?.focus(); }
      const cx = e.target.closest("[data-caixa-receber]");
      if (cx) { r.caixa = Number(cx.dataset.caixaReceber); return desenhar(); }
      const nota = e.target.closest("[data-nota]");
      if (nota) { r.recebido = Number(nota.dataset.nota).toFixed(2).replace(".", ","); $("#recebidoPagamento", camada).value = r.recebido; return parcial(); }
      if (e.target.closest("[data-confirmar]")) confirmar();
    });
    camada.addEventListener("input", (e) => {
      if (ep && e.target.id === "valorParte") { ep.valor = e.target.value; return parcial(); }
      if (comAjuste && !ep && AV.digitou(e, aj)) return parcial();
      if (e.target.id === "recebidoPagamento") { r.recebido = e.target.value; parcial(); }
      if (e.target.id === "valorPagamento") { r.valor = e.target.value; desenharFalta(); parcial(); }
      if (e.target.id === "motivoDesconto") { r.motivo = e.target.value; parcial(); }
      if (e.target.id === "obsPagamento") r.obs = e.target.value;
    });
    camada.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input")) (etapa === "valor" ? seguir() : confirmar()); });
  });
}

/* Janela com a prévia do cupom de 80mm. Ao aceitar, já manda imprimir. */
/* Revisão do perfil Cozinha (decisão do dono, 07/12): a notinha impressa sai sempre completa (endereço, celular, total, forma e
   troco), porque vai com a sacola para o motoboy. Pedido sem valores (a cozinha): a prévia na tela continua sem valores e a
   impressão pede o pedido completo ao servidor (GET /pedidos/:num/impressao), só para montar a notinha (nada fica guardado). */
const pedidoParaImprimir = async (p) => (p.semValores ? Fomito.pedidos.completar(await Fomito.api("GET", `/pedidos/${p.num}/impressao`)) : comTotal(p));
async function imprimirPedido(p) {
  try { alertas.imprimirCupom(await pedidoParaImprimir(p)); }
  catch (err) { toast(err.message || "Não foi possível imprimir o cupom. Tente novamente.", "info"); }
}
function mostrarCupom(p, aoAceitar) {
  janelaCupom({
    titulo: aoAceitar ? (p.semCozinha ? "Pedido aceito" : "Pedido iniciado") : "Cupom do pedido",
    texto: alertas.textoCupom(comTotal(p)),
    imprimir: () => imprimirPedido(p),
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
    <div class="folha gap-16" style="--largura:420px;display:flex;flex-direction:column">
      <div class="folha__topo">
        <div class="pilha"><h2>${titulo}</h2>
          <span class="pequeno suave">${aoAceitar ? "Cupom enviado para a impressora térmica (80mm)." : "Prévia na largura da impressora térmica (80mm)."}</span></div>
        <button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button>
      </div>
      <div class="cupom"><pre>${alertas.semAcento(texto).replace(/</g, "&lt;")}</pre></div>

      <button class="btn ${aoAceitar ? "btn--contorno" : "btn--primario"} btn--bloco" data-imprimir>${icone("impressora", "ic--sm")} ${aoAceitar ? "Imprimir novamente" : "Imprimir"}</button>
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
   Pessoas e Perfis (Etapa 4, lote 6): em equipe.js (renderEquipe). */

/* ---------- 8. CONFIGURAÇÕES ----------
   Reorganizadas em 07/12 (pedido do dono): uma linha de abas (Loja, Pagamentos, Caixas, Mesa, Impressora e som, WhatsApp,
   Sua marca) e um jeito só de salvar. Quem vê cada aba e o plano do Salvar: configuracoes.js */
let abaConfig = "loja";
let rascunho = null; // cópia das configurações enquanto o dono edita
let rascunhoBase = null; // a configuração de quando a cópia foi feita (o Salvar manda só o que mudou desde ela)
/* Os rascunhos das rotas próprias (configuracoes.js): Loja (contato, endereço e horário; Entrega), Mesa e "Como mostrar a taxa" */
let rascunhoServico = null;
let rascunhoTaxa = null;
/* A configuração de agora (Fomito.estado, sincronizado), com o exemplo da notinha (abrir Impressora não conta como mudança) */
function configDeAgora() {
  const c = Fomito.config.ler();
  if (!Array.isArray(c.impressao.pedidoTeste?.itens) || !c.impressao.pedidoTeste.itens.length) c.impressao.pedidoTeste = pedidoTestePadrao();
  return c;
}
function garantirRascunho() {
  if (rascunho) return rascunho;
  rascunho = configDeAgora();
  rascunhoBase = structuredClone(rascunho);
  return rascunho;
}
/* Revisão (07/12): ao abrir a página ou trocar de aba, a cópia acompanha o servidor no que a pessoa não mexeu (um texto do
   WhatsApp mudado em outro computador aparece aqui e não é desfeito pelo Salvar) */
function acompanharConfig() {
  if (!rascunho) return;
  const agora = configDeAgora();
  rascunho = configComMudancas(rascunho, rascunhoBase, agora);
  rascunhoBase = agora;
}
/* Saiu de Configurações: os rascunhos das rotas próprias são esquecidos (lote 5b; desde a revisão de 07/12 também o da loja);
   a cópia da configuração, só se não tiver mudança (com mudança ela fica e acompanha o servidor no resto) */
function esquecerRascunhosDoServidor() {
  rascunhoEntrega = null; rascunhoServico = null; rascunhoTaxa = null; rascunhoLoja = null;
  if (!configMudou(rascunho, rascunhoBase)) { rascunho = null; rascunhoBase = null; }
}

/* MOSTRAR_MENSAGENS_PEDIDO: definida perto de TIPOS_PEDIDO (os cartões de Pedidos também usam) */

/* "Restaurar" volta ao padrão SÓ a parte da aba aberta (antes voltava tudo, até as cores) */
const RESTAURAR = {
  marca: { nome: "cores e fontes", texto: "As cores e as fontes da marca serão restauradas ao padrão. O nome, a frase e a logo serão mantidos.",
    aplicar: (p) => { const { corPrincipal, corDestaque, fonteTitulo, fonteTexto } = p.marca; Object.assign(rascunho.marca, { corPrincipal, corDestaque, fonteTitulo, fonteTexto }); } },
  whatsapp: { nome: "mensagens", texto: "Os textos das mensagens automáticas serão restaurados ao padrão. A conexão do WhatsApp será mantida.",
    aplicar: (p) => { rascunho.whatsapp.modelos = p.whatsapp.modelos; } },
  impressao: { nome: "impressora e som", texto: "O cupom, a impressora e o som serão restaurados ao padrão.",
    aplicar: (p) => { rascunho.impressao = p.impressao; rascunho.som = p.som; } },
};

/* Uma linha de abas (o componente .abas); cada aba só para quem pode usá-la (configuracoes.js) */
const barraAbasConfig = (ativa) => `<nav class="abas" aria-label="Configurações">${abasConfigVisiveis().map(([id, ic, nome]) => `<button class="aba ${ativa === id ? "ativo" : ""}" data-aba="${id}">${icone(ic, "ic--sm")}${nome}</button>`).join("")}</nav>`;
/** Toque numa aba de Configurações. Os rascunhos continuam ao trocar de aba (nada se perde) */
function irAbaConfig(id) {
  if (id === "caixa" || id === "contas") id = "caixas"; // nomes antigos
  if (id === "funcionamento" || id === "entrega") id = "loja";
  abaConfig = id;
  if (secaoAtual === "configuracoes") abrirConfiguracoes(); else abrirSecao("configuracoes");
}

/* Ao abrir a página ou trocar de aba: Pagamentos e Caixas buscam os cadastros de novo (como fazia a página do caixa) */
function abrirConfiguracoes() {
  acompanharConfig();
  renderConfiguracoes();
  if (abaConfig === "financeiro") carregarConexaoMens();
  if (!ABAS_COM_CADASTRO.includes(abaConfig)) return;
  const aba = abaConfig;
  carregarBaseFin(true).then(() => { if (secaoAtual === "configuracoes" && abaConfig === aba) renderConfiguracoes(); });
}

const TELAS_CONFIG = { loja: configLoja, pagamentos: () => abaFormasFin(), caixas: () => abaCaixasCfg(), mesa: () => abaServicoFin(), impressao: configImpressao, whatsapp: configWhatsApp, marca: configMarca, financeiro: () => abaConectarMens() };
function renderConfiguracoes() {
  const visiveis = abasConfigVisiveis().map(([id]) => id);
  if (!visiveis.includes(abaConfig)) abaConfig = visiveis[0];
  if (!abaConfig) return; // sem nenhuma aba a página nem abre (abrirSecao)
  garantirRascunho();
  const r = RESTAURAR[abaConfig];
  $('[data-secao="configuracoes"].secao').innerHTML = `
    ${barraAbasConfig(abaConfig)}
    <div id="conteudoConfig" class="cfg-conteudo">${TELAS_CONFIG[abaConfig]()}</div>
    ${ABAS_COM_FAIXA.includes(abaConfig) && (abaConfig !== "whatsapp" || MOSTRAR_MENSAGENS_PEDIDO) ? `
    <div class="barra-salvar cfg-faixa">
      <span class="linha cfg-faixa__botoes">
        ${r ? `<button class="btn btn--contorno" id="cfgRestaurar" title="Restaurar ${r.nome}" aria-label="Restaurar ${r.nome}">Restaurar<span class="cfg-faixa__mais"> ${r.nome}</span></button>` : ""}
        <button class="btn btn--primario" id="cfgSalvar" title="As alterações valem para o cardápio, o Portal, o painel e as comandas">Salvar alterações</button>
      </span>
    </div>` : ""}`;
  ligarConfig();
  if (abaConfig === "whatsapp") carregarEntregasWhats();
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
          <div class="campo"><label for="mNome">Nome do restaurante</label><input id="mNome" class="input" data-marca="nome" value="${Fomito.esc(m.nome)}"></div>
          <div class="campo"><label for="mSlogan">Frase de apresentação</label><input id="mSlogan" class="input" data-marca="slogan" value="${Fomito.esc(m.slogan)}"></div>
        </div>
        <div class="campo">
          <label>Logo</label>
          <div class="logo-envio">
            <span class="logo-envio__previa">${Fomito.config.simbolo(m)}</span>
            <div class="pilha gap-6">
              <label class="btn btn--contorno btn--sm" for="mLogo" title="Sem logo, aparece a inicial do nome">${icone("fotos", "ic--sm")} Enviar imagem</label>
              <input type="file" id="mLogo" accept="image/*" hidden>
              ${m.logo ? `<button class="btn btn--sm btn--perigo-texto" id="mLogoRemover">Remover logo</button>` : ""}
            </div>
          </div>
        </div>
        <div class="form-grade">
          <div class="campo"><label for="mHex1">Cor principal</label><div class="cor-campo"><input type="color" data-marca="corPrincipal" value="${m.corPrincipal}" aria-label="Escolher a cor principal"><input class="cor-hex num" id="mHex1" data-hex="corPrincipal" value="${m.corPrincipal.toUpperCase()}" maxlength="7" spellcheck="false" autocomplete="off" title="Código da cor (ex.: #1E3A8A) ou o seletor ao lado"></div></div>
          <div class="campo"><label for="mHex2">Cor de destaque</label><div class="cor-campo"><input type="color" data-marca="corDestaque" value="${m.corDestaque}" aria-label="Escolher a cor de destaque"><input class="cor-hex num" id="mHex2" data-hex="corDestaque" value="${m.corDestaque.toUpperCase()}" maxlength="7" spellcheck="false" autocomplete="off" title="Código da cor (ex.: #1E3A8A) ou o seletor ao lado"></div></div>
        </div>
        <div class="linha">
          <button class="btn btn--contorno btn--sm" id="mInverter" type="button" title="Troca a cor principal pela de destaque">${icone("trocar", "ic--sm")} Inverter as cores</button>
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
      <span class="logo" style="background:#fff;padding:5px 10px 5px 5px;border-radius:999px">${Fomito.config.simbolo(m)}<span class="logo__nome" style="font-family:'${Fomito.esc(m.fonteTitulo)}',system-ui,sans-serif;color:${m.corPrincipal};font-size:15px">${Fomito.esc(m.nome)}</span></span>
    </div>
    <div class="previa-app__corpo" style="font-family:'${Fomito.esc(m.fonteTexto)}',system-ui,sans-serif">
      <strong style="font-family:'${Fomito.esc(m.fonteTitulo)}',system-ui,sans-serif;font-size:18px">${Fomito.esc(m.nome)}</strong>
      <span class="pequeno suave">${Fomito.esc(m.slogan)}</span>
      <div class="previa-app__item">${Fomito.foto(p, 56)}<div class="pilha flex-1"><b>${p.nome}</b><span class="pequeno" style="color:${m.corPrincipal};font-weight:600">${moeda(p.preco)}</span></div>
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
  pagamento_retirada: `Valor a pagar na retirada: ${moeda(69.9)} (Pix).`,
  pedidos: "#1042 e #1043",
  comprovante: ["*COMPROVANTE DE PAGAMENTO · CONVÊNIO*", rascunho.marca.nome, "28/11/2026 às 19:40", "", "Cliente: Ana Souza", "",
    "*O que estava em aberto*", "• 10/11 · Entrega #1012: R$ 32,00", "   1× X-Burguer, 1× Batata", "• 18/11 · Retirada #1030: R$ 18,00", "   1× X-Salada",
    "*Total em aberto: R$ 50,00*", "", "*Pagamento*", "Valor pago: R$ 50,00", "Forma: Dinheiro", "Valor entregue: R$ 100,00", "Troco: R$ 50,00", "",
    "*Convênio quitado. Nada em aberto.* ✅"].join("\n"),
});
/* Prévia como no WhatsApp: *texto* em negrito e as quebras de linha (o CSS da .bolha mantém as linhas) */
const previaWhats = (texto) => Fomito.config.montarMensagem(texto, exemploMensagem()).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/\*([^*\n]+)\*/g, "<b>$1</b>");
/* Variáveis das mensagens: os botões inserem no cursor. As quatro do fim só valem na mensagem delas */
const VARIAVEIS_WHATS = [
  ["nome", "Nome do cliente"], ["pedido", "Número do pedido"], ["loja", "Nome da loja"], ["total", "Total do pedido"],
  ["previsao", "Tempo estimado de entrega"], ["pagamento", "Forma de pagamento"], ["mesa", "Mesa"], ["endereco", "Endereço da loja"],
  ["motivo", "Motivo do cancelamento", "cancelado"], ["comprovante", "Comprovante montado pelo sistema com os valores reais", "convenio_pago"],
  ["link", "Link para Meus pedidos", "avaliar"], ["pagamento_retirada", "O valor a pagar ao retirar, ou que o pedido já está pago", "pronto_balcao"],
  ["pedidos", "Os números dos pedidos que foram juntados", "mesclado"],
];
const textoLigadas = (modelos) => `${Object.values(modelos).filter((m) => m.ativo).length} de ${Object.keys(modelos).length} ligadas`;
let whatsAberta = null; // a mensagem aberta para editar (uma de cada vez)
/* A caixa de texto cresce com o texto (sem barra de rolagem dentro dela) */
const ajustarAltura = (ta) => { if (!ta) return; ta.style.height = "auto"; ta.style.height = `${ta.scrollHeight + 2}px`; };

function configWhatsApp() {
  const w = rascunho.whatsapp;
  const esc = (t) => escHtml(t).replace(/"/g, "&quot;");
  const editor = (id, m) => `
    <div class="cfg-msg__corpo" id="corpo-${id}">
      <div class="cfg-vars" role="group" aria-label="Inserir variável">${VARIAVEIS_WHATS.filter(([, , so]) => !so || so === id).map(([v, dica]) => `<button type="button" class="chip-forma cfg-var" data-var="{${v}}" data-var-msg="${id}" title="${dica}">{${v}}</button>`).join("")}</div>
      <textarea class="input cfg-msg__texto" rows="2" data-modelo="${id}" id="modelo-${id}" aria-label="Texto da mensagem ${esc(m.titulo)}">${escHtml(m.texto)}</textarea>
      <div class="bolha" id="previa-${id}" title="Prévia com dados de exemplo">${previaWhats(m.texto)}</div>
    </div>`;
  return `
    <div class="cfg-whats">
      <div class="pilha gap-16">
      <div class="card painel-card cfg-whats__conexao">
        <div class="painel-card__topo">
          <h3>WhatsApp da loja</h3>
          <span class="tag ${w.conectado ? "tag--verde" : "tag--cinza"}">${w.conectado ? "Conectado" : "Desconectado"}</span>
        </div>
        ${w.conectado
          ? `<div class="whats-conectado" title="Pronto para enviar as mensagens automáticas">${icone("whatsapp")}<b class="num flex-1">${w.numero ? `+${w.numero}` : "Número conectado"}</b><button class="btn btn--contorno btn--sm" id="wDesconectar">Desconectar</button></div>
             <div class="campo"><label for="wTesteNum">Enviar mensagem de teste</label>
               <div class="busca-tel-painel"><input id="wTesteNum" class="input" inputmode="tel" placeholder="(11) 90000-0000"><button class="btn btn--secundario" id="wTeste">Enviar teste</button></div></div>`
          : `<button class="btn btn--primario" id="wConectar" title="Abra o WhatsApp da loja e escaneie o código">${icone("whatsapp", "ic--sm")} Conectar e gerar QR Code</button>
             <div id="wQr" hidden></div>`}
        <p class="cfg-aviso" title="Funciona como o WhatsApp Web: depois da leitura do QR Code, o sistema continua conectado, mesmo depois de reiniciar. Não use um WhatsApp pessoal.">${icone("info", "ic--sm")}<span>Use um número exclusivo da loja.</span></p>
      </div>
      <div class="card painel-card" id="wEntregas">${entregasWhats(null)}</div>
      </div>

      ${MOSTRAR_MENSAGENS_PEDIDO ? `<div class="card painel-card">
        <div class="painel-card__topo"><h3>Mensagens automáticas</h3><span class="pequeno fraco" id="contaLigadas">${textoLigadas(w.modelos)}</span></div>
        <div class="cfg-msgs">${Object.entries(w.modelos).map(([id, m]) => `
          <div class="cfg-msg ${whatsAberta === id ? "cfg-msg--aberta" : ""}">
            <div class="cfg-msg__linha">
              <button type="button" class="cfg-msg__nome" data-abrir-msg="${id}" aria-expanded="${whatsAberta === id}" aria-controls="corpo-${id}" title="${esc(m.titulo)}">${icone(whatsAberta === id ? "baixo" : "seta", "ic--sm")}<span>${escHtml(m.titulo)}</span></button>
              <label class="interruptor" title="${m.ativo ? "Ligada" : "Desligada"}"><input type="checkbox" data-modelo-ativo="${id}" id="ativo-${id}" aria-label="Enviar ${esc(m.titulo)}" ${m.ativo ? "checked" : ""}><span></span></label>
            </div>
            ${whatsAberta === id ? editor(id, m) : ""}
          </div>`).join("")}</div>
      </div>` : `<div class="card painel-card">
        <h3>O que o WhatsApp envia</h3>
        <p>O WhatsApp da loja envia só o que é da <b>conta do cliente</b>: o código para criar a conta, o código de "esqueci a senha" e a senha da conta criada pelo painel.</p>
        <p class="pequeno suave">O andamento do pedido (recebido, em preparo, saiu, pronto) o cliente acompanha pela tela do pedido no cardápio. O convênio aparece no perfil do cliente.</p>
      </div>`}
    </div>`;
}
/* As mensagens chegaram? (10/12, os clientes do 3 Irmãos deixavam de receber e ninguém via o motivo)
   O servidor registra cada mensagem: enviada (saiu da loja), chegou (o celular do cliente confirmou), lida, ou não chegou
   (e o motivo que o WhatsApp deu). Também mostra se o WhatsApp limitou ou bloqueou o número. */
const SITUACAO_WHATS = {
  enviando: ["tag--cinza", "Enviando", "A mensagem está saindo agora."],
  enviada: ["tag--amarelo", "Enviada", "Saiu da loja. O celular do cliente ainda não confirmou que recebeu (pode estar desligado ou sem internet)."],
  entregue: ["tag--verde", "Chegou", "Chegou ao celular do cliente."],
  lida: ["tag--azul", "Lida", "O cliente abriu a mensagem."],
  falhou: ["tag--vermelho", "Não chegou", "A mensagem não chegou ao cliente."],
};
const horaWhats = (iso) => new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
function entregasWhats(d) {
  const topo = `<div class="painel-card__topo"><h3>As mensagens chegaram?</h3><button type="button" class="link pequeno" id="wAtualizarEntregas">Atualizar</button></div>`;
  if (!d) return `${topo}<p class="pequeno suave">Carregando…</p>`;
  const b = d.saude?.bloqueio, l = d.saude?.limite;
  const avisos = [];
  if (b?.ativo && (!b.ate || new Date(b.ate) > new Date())) {
    avisos.push(`<div class="aviso aviso--perigo">${icone("info", "ic--sm")}<span><b>O WhatsApp restringiu este número por um tempo${b.ate ? ` (até ${horaWhats(b.ate)})` : ""}.</b> Enquanto isso, as mensagens podem não chegar, principalmente para clientes que nunca conversaram com a loja.</span></div>`);
  }
  if (l && l.situacao && l.situacao !== "NONE") {
    const cheio = l.situacao === "CAPPED";
    avisos.push(`<div class="aviso ${cheio ? "aviso--perigo" : ""}">${icone("info", "ic--sm")}<span><b>${cheio ? "O WhatsApp atingiu o limite de mensagens para conversas novas." : "O WhatsApp avisou que o número está perto do limite de mensagens para conversas novas."}</b>${l.total ? ` Usado: ${l.usado ?? "?"} de ${l.total}.` : ""}${l.fim ? ` Renova em ${horaWhats(l.fim)}.` : ""} Mensagens que o cliente responde não contam no limite.</span></div>`);
  } else if (l?.total) {
    avisos.push(`<p class="pequeno suave">Limite do WhatsApp para conversas novas: ${l.usado ?? 0} de ${l.total} usadas${l.fim ? ` (renova em ${horaWhats(l.fim)})` : ""}.</p>`);
  }
  if (d.estado === "conectando") avisos.push(`<div class="aviso">${icone("relogio", "ic--sm")}<span>A conexão com o WhatsApp caiu e o sistema está reconectando sozinho. As mensagens desse intervalo esperam até 2 minutos e saem quando voltar.</span></div>`);
  const h = d.hoje || {};
  const resumo = h.total
    ? `<div class="whats-resumo">
        <span title="Mensagens que a loja enviou hoje"><b class="num">${h.total}</b> enviadas hoje</span>
        <span class="texto-verde" title="O celular do cliente confirmou (inclui as lidas)"><b class="num">${h.chegaram}</b> chegaram</span>
        ${h.aguardando ? `<span title="O celular do cliente ainda não confirmou"><b class="num">${h.aguardando}</b> aguardando</span>` : ""}
        ${h.falharam ? `<span class="texto-vermelho"><b class="num">${h.falharam}</b> não chegaram</span>` : ""}
      </div>`
    : `<p class="pequeno suave">Nenhuma mensagem enviada hoje.</p>`;
  const linhas = (d.envios || []).slice(0, 25).map((e) => {
    const [cls, rot, dica] = SITUACAO_WHATS[e.situacao] || SITUACAO_WHATS.enviada;
    const quem = [e.nome, e.final_tel ? `final ${e.final_tel}` : ""].filter(Boolean).join(", ");
    return `<li class="whats-envio">
      <span class="whats-envio__hora num">${horaWhats(e.criado)}</span>
      <span class="whats-envio__texto"><b>${e.pedido ? `#${e.pedido} · ` : ""}${escHtml(e.titulo || "Mensagem")}</b>${quem ? `<span class="suave"> · ${escHtml(quem)}</span>` : ""}
        ${e.erro ? `<span class="whats-envio__erro">${escHtml(e.erro.charAt(0).toUpperCase() + e.erro.slice(1))}.</span>` : ""}</span>
      <span class="tag ${cls}" title="${dica}">${rot}</span>
    </li>`;
  }).join("");
  return `${topo}${avisos.join("")}${resumo}
    ${linhas ? `<ul class="whats-envios">${linhas}</ul>` : ""}
    <p class="pequeno suave">Enviada: saiu da loja, mas o celular do cliente ainda não confirmou. Chegou: apareceu no celular do cliente. Lida: o cliente abriu.</p>`;
}
async function carregarEntregasWhats() {
  const el = $("#wEntregas");
  if (!el) return;
  const d = await Fomito.api("GET", "/whatsapp/envios").catch(() => null);
  if (!$("#wEntregas")) return;
  $("#wEntregas").innerHTML = d ? entregasWhats(d) : `<div class="painel-card__topo"><h3>As mensagens chegaram?</h3></div><p class="pequeno suave">Não foi possível carregar agora.</p>`;
}
document.addEventListener("click", (e) => { if (e.target.closest("#wAtualizarEntregas")) carregarEntregasWhats(); });

/** Insere a variável no cursor da mensagem e atualiza a prévia. Se a pessoa ainda não pôs o cursor no texto (a caixa nunca
    recebeu o foco; o navegador diz 0, o começo), a variável vai para o fim (revisão de 07/12) */
function inserirVariavel(id, variavel) {
  const ta = $(`#modelo-${id}`);
  if (!ta) return;
  const usouCursor = ta.dataset.cursor === "1";
  const ini = usouCursor ? ta.selectionStart : ta.value.length, fim = usouCursor ? ta.selectionEnd : ini;
  ta.setRangeText(variavel, ini, fim, "end");
  ta.focus();
  ta.dataset.cursor = "1";
  ta.dispatchEvent(new Event("input", { bubbles: true }));
}

/* --- Aba: Impressora e som --- */
function configImpressao() {
  const { impressao: imp, som } = rascunho;
  const exemplo = pedidoDoTeste();
  /* O som liga e desliga só no sino do topo (neste computador); aqui ficam o volume e o teste (07/12, pedido do dono) */
  return `
    <div class="cfg-impressao">
      <div class="pilha gap-16">
        <div class="card painel-card">
          <h3>Impressora térmica</h3>
          <div class="config-pag"><span>Imprimir o cupom ao iniciar o pedido</span><label class="interruptor"><input type="checkbox" id="iAuto" aria-label="Imprimir o cupom ao iniciar o pedido" ${imp.aoAceitar ? "checked" : ""}><span></span></label></div>
          <div class="form-grade">
            <div class="campo"><label for="iLargura">Largura do papel</label><select id="iLargura" class="input"><option ${imp.largura === "80mm" ? "selected" : ""}>80mm</option><option ${imp.largura === "58mm" ? "selected" : ""}>58mm</option></select></div>
            <div class="campo"><label for="iVias">Vias por pedido</label><input id="iVias" class="input" type="number" min="1" max="3" value="${imp.vias}"></div>
          </div>
          <button class="btn btn--contorno" id="iTeste">${icone("impressora", "ic--sm")} Imprimir cupom de teste</button>
        </div>
${cartaoImpressaoDireta()}

        <div class="card painel-card">
          <h3 title="Ligar e desligar: botão do som no topo da tela (vale para este computador)">Som de novo pedido</h3>
          <div class="campo"><label for="sVolume">Volume</label><input id="sVolume" class="cfg-volume" type="range" min="0.1" max="1" step="0.1" value="${som.volume}"></div>
          <button class="btn btn--contorno" id="sTeste">${icone("sino", "ic--sm")} Testar som</button>
        </div>
      </div>
      <div class="card painel-card">
        <div class="painel-card__topo"><h3 title="Clique nas partes sublinhadas do cupom para editar: as palavras em roxo (como TOTAL e Pagamento) e os dados do pedido de exemplo em laranja. O exemplo serve só para teste: não cria pedido, não entra no caixa e não altera o cardápio.">Prévia do cupom</h3><span class="tag tag--cinza" id="etiquetaPapel" title="Largura do papel">${escHtml(imp.largura || "80mm")}</span></div>
        <div class="cupom" id="previaCupom">${editorCupom(exemplo, imp)}</div>
        <div class="cfg-pares">
          <button type="button" class="btn btn--contorno btn--sm" data-pteste-add>${icone("mais", "ic--sm")} Adicionar item</button>
          <button type="button" class="btn btn--contorno btn--sm" data-pteste-modo>${icone("entrega", "ic--sm")} <span id="ptesteModoTexto">${lerPedidoTeste().modo === "entrega" ? "Alterar para retirada" : "Alterar para entrega"}</span></button>
        </div>
        <div class="cfg-pares cfg-pares--links">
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
  : `<span class="cupom__rotulo" contenteditable="plaintext-only" spellcheck="false" data-rotulo-cupom="${x.r}" title="Clique para alterar esta palavra">${escHtml(rot[x.r])}</span>`)).join("");
const linhaEditor = (x, rot) => (x.col ? `<span>${pedacosEditor(x.col[0], rot)}</span><span>${pedacosEditor(x.col[1], rot)}</span>` : x.p ? pedacosEditor(x.p, rot) : escHtml(x.t));

function editorCupom(pedido, imp) {
  const p = partesCupomTeste(pedido, imp);
  const area = (zona, linhas, dica) => `<textarea class="cupom__zona" data-zona-cupom="${zona}" rows="${Math.max(1, linhas.length)}" spellcheck="false" placeholder="${dica}" aria-label="${zona === "topo" ? "Topo do cupom" : "Rodapé do cupom"}">${escHtml(linhas.join("\n"))}</textarea>`;
  const ocultas = Object.entries(p.ocultaveis).filter(([k, tem]) => tem && !p.mostrar[k]);
  return `
    <div class="cupom__papel">
      ${area("topo", p.topo, "Clique para editar o topo (nome, CNPJ, Instagram...)")}
      <div class="cupom__linha">${"-".repeat(42)}</div>
      <div class="cupom__fixo">
        ${p.meio.map((x) => linhaEditorTeste(x, p, pedido)).join("")}
        ${ocultas.map(([k]) => `<button type="button" class="cupom__mostrar" data-mostrar-linha-cupom="${k}">+ mostrar ${k === "telefoneCliente" ? "telefone" : "endereço"} do cliente</button>`).join("")}
      </div>
      <div class="cupom__linha">${"-".repeat(42)}</div>
      ${area("fim", p.fim, "Clique para editar o rodapé (agradecimento, promoção...)")}
    </div>`;
}
function atualizarPreviaCupom() {
  const el = $("#previaCupom");
  if (!el) return;
  el.innerHTML = editorCupom(pedidoDoTeste(), rascunho.impressao);
  $$(".cupom__zona", el).forEach(ajustarAltura);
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
  alertas.imprimirTexto(textoCupomTeste(pedidoDoTeste(), rascunho.impressao)); // direta (programa) ou pelo navegador
}

/* Impressão direta (09/12): cartão das Configurações › Impressora. Vale só para ESTE computador (não vai pelo Salvar). */
function cartaoImpressaoDireta() {
  const d = alertas.impressaoDireta.ler();
  setTimeout(procurarImpressaoDireta, 0);
  return `
        <div class="card painel-card" id="cardDireta">
          <h3>Impressão direta</h3>
          <p class="pequeno suave">Com o programa <b>Fomito Impressora</b> instalado neste computador, a notinha vai direto para a impressora térmica, sem a janela do Chrome: no tamanho certo da bobina e com o corte do papel. Vale só para este computador.</p>
          <div class="config-pag"><span>Usar a impressão direta neste computador</span><label class="interruptor"><input type="checkbox" id="dLigada" aria-label="Usar a impressão direta neste computador" ${d.ligada ? "checked" : ""}><span></span></label></div>
          <div class="campo"><label for="dImpressora">Impressora</label><select id="dImpressora" class="input"><option value="">${escHtml(d.impressora || "Procurando...")}</option></select></div>
          <p class="pequeno" id="dStatus">Procurando o programa neste computador...</p>
          <div class="cfg-pares">
            <a class="btn btn--contorno btn--sm" href="/impressora/instalar-fomito-impressora.cmd" download>${icone("impressora", "ic--sm")} Baixar o programa</a>
            <button type="button" class="btn btn--contorno btn--sm" id="dProcurar">Procurar de novo</button>
          </div>
        </div>`;
}
async function procurarImpressaoDireta() {
  const status = $("#dStatus"), sel = $("#dImpressora");
  if (!status || !sel) return;
  const d = alertas.impressaoDireta.ler();
  try {
    const r = await alertas.impressaoDireta.status();
    const nomes = Array.isArray(r.impressoras) ? r.impressoras : r.impressoras ? [r.impressoras] : [];
    /* Sem impressora escolhida: sugere a térmica (Elgin, i9, POS ou a que o Windows chama de USB) */
    const sugerida = d.impressora && nomes.includes(d.impressora) ? d.impressora : ([/elgin|i9/i, /pos|t[ée]rmic/i, /usb/i].map((re) => nomes.find((n) => re.test(n))).find(Boolean) || "");
    if (sugerida && sugerida !== d.impressora) alertas.impressaoDireta.salvar({ impressora: sugerida });
    sel.innerHTML = `<option value="">Escolha a impressora</option>` + nomes.map((n) => `<option ${n === sugerida ? "selected" : ""}>${escHtml(n)}</option>`).join("");
    status.className = "pequeno";
    status.textContent = `Programa ligado neste computador (versão ${r.versao}). ${alertas.impressaoDireta.ler().ligada ? "Clique em \"Imprimir cupom de teste\" para conferir." : "Ligue a impressão direta acima."}`;
  } catch {
    sel.innerHTML = `<option value="">${escHtml(d.impressora || "Programa não encontrado")}</option>`;
    status.className = "pequeno suave";
    status.textContent = "Programa não encontrado neste computador. Clique em \"Baixar o programa\", abra o arquivo baixado e depois em \"Procurar de novo\". Se o Chrome perguntar se o site pode acessar outros apps e serviços deste aparelho, clique em Permitir.";
  }
}
/* Dados do pedido de exemplo editáveis direto na prévia (em laranja).
   Cada pedaço editável tem data-cupom-dado com o campo: "num", "cliente", "item.0.nome", "item.0.ad.1"... */
const dadoTeste = (campo, valor, dica = "Clique para editar") => `<span class="cupom__valor" contenteditable="plaintext-only" spellcheck="false" data-cupom-dado="${campo}" title="${dica}">${escHtml(valor)}</span>`;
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

/* --- Aba: Loja (07/12): Contato e endereço, Horário e Entrega, em cartões separados ---
   Contato, endereço e horário vão pelo PUT /cardapio (como antes); a Entrega, pelo PUT /loja/entrega (Etapa 5 · lote 5: taxa
   única para a cidade inteira e tempo estimado). Os rascunhos guardam o valor de quando foram criados ("de", configuracoes.js):
   o Salvar só manda o que a pessoa mudou, e o que ela não mexeu acompanha o servidor (um rascunho velho não regrava a taxa) */
let rascunhoLoja = null; // cópia dos dados da loja enquanto o dono edita
let rascunhoEntrega = null;
const previaHorario = (l) => Fomito.textoFuncionamento(l) || "Sem horário";

function configLoja() {
  rascunhoLoja ||= novoRascunhoLoja(dados.lanchonete);
  rascunhoEntrega ||= novoRascunhoEntrega(dados.lanchonete);
  acompanharServidor({ loja: rascunhoLoja, entrega: rascunhoEntrega }, { lanchonete: dados.lanchonete });
  const l = rascunhoLoja, r = rascunhoEntrega;
  const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  return `
    <div class="cfg-loja">
      <div class="card painel-card">
        <h3>Contato e endereço</h3>
        <div class="form-grade form-grade--endereco">
          <div class="campo"><label for="cfgRua">Rua</label><input id="cfgRua" class="input" data-loja="rua" value="${esc(l.rua)}" placeholder="Ex.: Av. Brasil"></div>
          <div class="campo"><label for="cfgNumero">Número</label><input id="cfgNumero" class="input" data-loja="numero" inputmode="numeric" value="${esc(l.numero)}" placeholder="Ex.: 1500"></div>
        </div>
        <div class="form-grade">
          <div class="campo"><label for="cfgBairro">Bairro</label><input id="cfgBairro" class="input" data-loja="bairro" value="${esc(l.bairro)}" placeholder="Ex.: Centro"></div>
          <div class="campo"><label for="cfgCidade">Cidade</label><input id="cfgCidade" class="input" data-loja="cidade" value="${esc(l.cidade)}" placeholder="Ex.: São Paulo - SP"></div>
          <div class="campo"><label for="cfgTel">Telefone / WhatsApp</label><input id="cfgTel" class="input" inputmode="tel" data-loja="telefone" value="${esc(l.telefone)}" placeholder="(11) 3333-4444"></div>
          <div class="campo"><label for="cfgMapa">Link do Google Maps <span class="fraco">(opcional)</span></label><input id="cfgMapa" class="input" data-loja="mapa" value="${esc(l.mapa)}" placeholder="https://maps.app.goo.gl/..." title="No Google Maps, procure a loja › Compartilhar › Copiar link. Sem o link, o cardápio abre o mapa pelo endereço."></div>
        </div>
      </div>

      <div class="pilha gap-16">
        <div class="card painel-card">
          <div class="painel-card__topo"><h3>Horário</h3><span class="tag tag--cinza cfg-horario" id="previaFuncionamento" title="Como aparece no cardápio">${escHtml(previaHorario(l))}</span></div>
          <div class="form-grade cfg-horas">
            <div class="campo"><label for="cfgAbre">Abre às</label><input id="cfgAbre" class="input" type="time" data-loja="abre" value="${esc(l.abre)}"></div>
            <div class="campo"><label for="cfgFecha">Fecha às</label><input id="cfgFecha" class="input" type="time" data-loja="fecha" value="${esc(l.fecha)}"></div>
          </div>
          <div class="campo"><span class="rotulo-campo">Dias de funcionamento</span>
            <div class="dias-semana">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<button type="button" class="dia ${(l.dias || []).includes(d) ? "ativo" : ""}" data-dia="${d}" aria-pressed="${(l.dias || []).includes(d)}">${Fomito.DIAS[d]}</button>`).join("")}</div></div>
        </div>

        <div class="card painel-card">
          <h3>Entrega</h3>
          <div class="form-grade cfg-horas">
            <div class="campo"><label for="cfgTaxa">Taxa de entrega</label><div class="campo-moeda"><span>R$</span><input id="cfgTaxa" class="input" inputmode="decimal" placeholder="0,00" data-entrega="taxaEntrega" value="${esc(r.taxaEntrega)}" title="Valor único para toda a cidade. Com 0, o cardápio mostra &quot;Frete grátis&quot;. Pedidos já feitos mantêm a taxa da época."></div></div>
            <div class="campo"><label for="cfgTempo">Tempo estimado</label><input id="cfgTempo" class="input" maxlength="30" data-entrega="tempoEntrega" value="${esc(r.tempoEntrega)}" placeholder="Ex.: 35–50 min"></div>
          </div>
          <p class="pequeno fraco">O cliente vê esse tempo no cardápio. Em Pedidos, o cartão que passar do número maior (em "35–50 min", 50 minutos desde a hora do pedido) e ainda não tiver saído fica piscando em vermelho.</p>
        </div>
      </div>
    </div>`;
}

/* Liga os campos da aba aberta ao rascunho */
function ligarConfig() {
  const sec = $('[data-secao="configuracoes"].secao');
  const atualizarPrevia = () => { const el = $("#previaApp"); if (el) el.innerHTML = previaApp(rascunho.marca); };
  ligarDadosTeste(sec);
  if (!sec.dataset.cursorLigado) {
    sec.dataset.cursorLigado = "1";
    sec.addEventListener("focusin", (e) => { if (e.target.matches?.(".cfg-msg__texto")) e.target.dataset.cursor = "1"; });
  }

  sec.onclick = async (e) => {
    const aba = e.target.closest("[data-aba]");
    if (aba) return irAbaConfig(aba.dataset.aba);
    if (e.target.closest("[data-recarregar-cfg]")) { fin.erro = ""; fin.erroFormas = ""; return abrirConfiguracoes(); }
    const paleta = e.target.closest("[data-paleta]");
    if (paleta) {
      [rascunho.marca.corPrincipal, rascunho.marca.corDestaque] = paleta.dataset.paleta.split(",");
      return renderConfiguracoes();
    }
    if (e.target.closest("#mLogoRemover")) { rascunho.marca.logo = ""; return renderConfiguracoes(); }
    const dia = e.target.closest("[data-dia]");
    if (dia) {
      if (!rascunhoLoja) return renderConfiguracoes();
      const d = Number(dia.dataset.dia);
      rascunhoLoja.dias = (rascunhoLoja.dias || []).includes(d) ? rascunhoLoja.dias.filter((x) => x !== d) : [...(rascunhoLoja.dias || []), d];
      dia.classList.toggle("ativo");
      dia.setAttribute("aria-pressed", String(dia.classList.contains("ativo")));
      $("#previaFuncionamento").textContent = previaHorario(rascunhoLoja);
      return;
    }
    /* WhatsApp: abrir ou fechar uma mensagem; os botões das variáveis inserem no cursor */
    const abrirMsg = e.target.closest("[data-abrir-msg]");
    if (abrirMsg) {
      whatsAberta = whatsAberta === abrirMsg.dataset.abrirMsg ? null : abrirMsg.dataset.abrirMsg;
      renderConfiguracoes();
      return $(`[data-abrir-msg="${whatsAberta}"]`)?.scrollIntoView({ block: "nearest" });
    }
    const variavel = e.target.closest("[data-var]");
    if (variavel) return inserirVariavel(variavel.dataset.varMsg, variavel.dataset.var);
    if (e.target.closest("#wConectar")) return conectarWhatsApp();
    if (e.target.closest("#wDesconectar")) {
      await Fomito.acao("POST", "/whatsapp/desconectar");
      rascunho.whatsapp.conectado = false;
      if (rascunhoBase) rascunhoBase.whatsapp.conectado = false; // a conexão não é mudança da pessoa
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
    if (e.target.closest("#dProcurar")) return procurarImpressaoDireta();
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
    if (e.target.closest("#cfgSalvar")) return salvarConfiguracoes(e.target.closest("#cfgSalvar"));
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
      rascunho.marca[t.dataset.marca] = t.type === "color" ? t.value.toUpperCase() : t.value;
      if (t.type === "color") t.nextElementSibling.value = t.value.toUpperCase();
      atualizarPrevia();
      const previaLogo = $(".logo-envio__previa"); if (previaLogo) previaLogo.innerHTML = Fomito.config.simbolo(rascunho.marca);
    }
    if (t.dataset.whats) rascunho.whatsapp[t.dataset.whats] = t.value;
    if (t.dataset.modelo) {
      rascunho.whatsapp.modelos[t.dataset.modelo].texto = t.value;
      $(`#previa-${t.dataset.modelo}`).innerHTML = previaWhats(t.value);
      ajustarAltura(t);
    }
    if ((t.dataset.entrega && !rascunhoEntrega) || (t.dataset.loja && !rascunhoLoja) || (t.dataset.servico && !rascunhoServico)) return renderConfiguracoes();
    if (t.dataset.entrega) rascunhoEntrega[t.dataset.entrega] = t.value;
    if (t.dataset.servico === "pct") rascunhoServico.pct = t.value;
    if (t.dataset.loja) {
      rascunhoLoja[t.dataset.loja] = t.value;
      const previa = $("#previaFuncionamento");
      if (previa) previa.textContent = previaHorario(rascunhoLoja);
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
      ajustarAltura(t);
    }
    if (t.id === "iVias") rascunho.impressao.vias = Number(t.value);
    if (t.id === "sVolume") rascunho.som.volume = Number(t.value);
  };

  sec.onchange = (e) => {
    const t = e.target;
    if (t.dataset.marca) { rascunho.marca[t.dataset.marca] = t.type === "color" ? t.value.toUpperCase() : t.value; atualizarPrevia(); }
    if (t.dataset.modeloAtivo) {
      rascunho.whatsapp.modelos[t.dataset.modeloAtivo].ativo = t.checked;
      const conta = $("#contaLigadas"); if (conta) conta.textContent = textoLigadas(rascunho.whatsapp.modelos);
    }
    if (t.id === "iAuto") rascunho.impressao.aoAceitar = t.checked;
    /* Impressão direta: vale só para este computador e grava na hora (não entra no Salvar) */
    if (t.id === "dLigada" || t.id === "dImpressora") {
      alertas.impressaoDireta.salvar(t.id === "dLigada" ? { ligada: t.checked } : { impressora: t.value });
      if (t.id === "dLigada") toast(t.checked ? "Impressão direta ligada neste computador" : "Impressão direta desligada: volta a janela do Chrome", "impressora");
      return procurarImpressaoDireta();
    }
    if (t.dataset.ptestePag != null) { lerPedidoTeste().pag = t.value; redesenharPreviaTeste(); }
    if (t.id === "iLargura") {
      rascunho.impressao.largura = t.value;
      const etiqueta = $("#etiquetaPapel"); if (etiqueta) etiqueta.textContent = t.value; // a etiqueta da prévia segue o papel
    }
    /* Mesa (serviço) e Pagamentos ("Como mostrar a taxa"): vão pelo Salvar, como o resto */
    if ((t.dataset.servico && !rascunhoServico) || (t.dataset.taxaModo != null && !rascunhoTaxa)) return renderConfiguracoes();
    if (t.dataset.servico === "ativo") rascunhoServico.ativo = t.checked;
    if (t.dataset.servico === "modo") rascunhoServico.modo = t.value;
    if (t.dataset.taxaModo != null && t.checked) rascunhoTaxa.modo = t.value;
    if (t.id === "sVolume") alertas.tocarAlerta(rascunho.som.volume); // ao soltar o controle, já toca no volume escolhido
    if (t.id === "mLogo" && t.files[0]) {
      Fomito.lerImagem(t.files[0], 512).then((url) => { rascunho.marca.logo = url; renderConfiguracoes(); });
    }
  };
  /* As caixas de texto já com a altura do texto (a mensagem aberta e o topo e o rodapé do cupom) */
  $$(".cfg-msg__texto, .cupom__zona", sec).forEach(ajustarAltura);
}

/* "Salvar alterações": o mesmo botão em todas as abas com campos simples. Manda, na ordem, só o que mudou (configuracoes.js:
   planoSalvarConfig): Entrega (PUT /loja/entrega), Serviço da mesa (PUT /config/servico), "Como mostrar a taxa"
   (PUT /financeiro/taxa-modo), a configuração (PUT /config, só as partes mudadas sobre a de agora) e contato, endereço e
   horário (PUT /loja/funcionamento, só os campos mudados). Com a taxa, o tempo ou o percentual inválidos, ou com uma parte que
   a pessoa não pode gravar, nada é enviado. Cada parte gravada sai do rascunho; se uma falhar, as seguintes não vão, a tela é
   redesenhada com o que ficou (o rascunho da parte que falhou continua, para tentar de novo) e a mensagem diz o que foi
   salvo e o que não foi (revisão de 07/12). */
let salvandoConfig = false;
async function salvarConfiguracoes(botao) {
  if (salvandoConfig) return;
  garantirRascunho();
  const plano = planoSalvarConfig(
    { loja: rascunhoLoja, entrega: rascunhoEntrega, servico: rascunhoServico, taxa: rascunhoTaxa, config: rascunho, configBase: rascunhoBase },
    { lanchonete: dados.lanchonete, config: configDeAgora(), somAtivo: Fomito.estado.config?.som?.ativo !== false });
  if (plano.erro) return toast(plano.erro, "info");
  if (!plano.passos.length) return toast("Nenhuma alteração para salvar.", "info");
  const semPermissao = passosSemPermissao(plano.passos, { admin: podeAbaConfig("pagamentos"), podeConfig: podeAbaConfig("loja") });
  if (semPermissao.length) return toast(`Sem permissão para salvar ${listaDePartes(semPermissao.map((p) => p.qual))}. Nada foi salvo.`, "info");
  salvandoConfig = true;
  if (botao) botao.disabled = true;
  /* O horário como aparece no cardápio vai junto, montado sobre a loja de agora */
  const corpoDe = (p) => (p.qual === "loja" ? { ...p.corpo, horario: Fomito.textoFuncionamento({ ...dados.lanchonete, ...p.corpo }) } : p.corpo);
  let resultado;
  try {
    resultado = await executarPlano(plano.passos, (p) => Fomito.acao(p.metodo, p.url, corpoDe(p)), (p, r) => {
      if (p.qual === "entrega") rascunhoEntrega = null;
      if (p.qual === "servico") { if (Fomito.estado?.config) Fomito.estado.config.mesa = { ...(Fomito.estado.config.mesa || {}), servico: r }; rascunhoServico = null; }
      if (p.qual === "taxa") { if (Fomito.estado?.config) Fomito.estado.config.caixa = { ...(Fomito.estado.config.caixa || {}), taxaModo: r.taxaModo }; rascunhoTaxa = null; }
      if (p.qual === "config") { rascunho = null; rascunhoBase = null; }
      if (p.qual === "loja") rascunhoLoja = null;
    });
  } finally {
    salvandoConfig = false;
    if (botao) botao.disabled = false;
  }
  garantirRascunho();
  if (!resultado.falhou) acompanharConfig();
  Fomito.config.aplicarMarca(Fomito.config.ler().marca);
  $("#logo").innerHTML = Fomito.logo(true);
  atualizarMenuLoja();
  if (secaoAtual === "configuracoes") renderConfiguracoes();
  toast(mensagemDoSalvar(resultado), resultado.falhou ? "info" : "check");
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
      ? `<div class="qr" title="Aguardando a leitura. O código é atualizado sozinho a cada 20 segundos."><img src="${s.qr}" width="180" height="180" alt="QR Code para conectar o WhatsApp"><div class="pilha gap-4"><b>Escaneie com o WhatsApp da loja</b><span class="pequeno suave">No celular: WhatsApp › Aparelhos conectados › Conectar um aparelho</span></div></div>`
      : s.erro
        ? `<div class="aviso">${icone("info", "ic--sm")}<span>${s.erro}</span></div>`
        : `<div class="pequeno suave linha gap-8">${icone("relogio", "ic--sm")}Gerando o QR Code…</div>`;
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
    /* Só a conexão muda no rascunho: os textos que a pessoa estava editando continuam */
    const agora = Fomito.config.ler().whatsapp;
    garantirRascunho();
    Object.assign(rascunho.whatsapp, { conectado: agora.conectado, numero: agora.numero });
    if (rascunhoBase) Object.assign(rascunhoBase.whatsapp, { conectado: agora.conectado, numero: agora.numero });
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
/* O sino liga/desliga o som só neste computador (cada balcão escolhe o seu; fica no navegador, "fomito.som").
   Desde 07/12 é o único liga/desliga: Configurações › Impressora e som tem o volume e o teste. O valor da configuração
   (som.ativo no servidor) é só o padrão de quem nunca tocou no sino, e o Salvar de Configurações não o muda */
$("#btnSom").addEventListener("click", () => {
  const cfg = Fomito.config.ler();
  cfg.som.ativo = !cfg.som.ativo;
  Fomito.config.somNesteAparelho(cfg.som.ativo);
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
  Fomito.comandas.abertas().filter((c) => c.pediuConta && veValores()).forEach((c) => avisos.push({ tipo: "conta", icone: "conta", titulo: contaEnviadaPor(c) ? `Mesa ${String(c.mesa).padStart(2, "0")} enviada ao caixa por ${contaEnviadaPor(c)}` : `Mesa ${String(c.mesa).padStart(2, "0")} solicitou a conta`, texto: c.contaPedidaEm ? minutosDesde(c.contaPedidaEm) : "", secao: "comandas" }));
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
      || Fomito.vazio(estoqueLigado() ? "Novos pedidos e itens com estoque baixo aparecem aqui." : "Novos pedidos e solicitações de conta das mesas aparecem aqui.", { icone: "check", titulo: "Nenhum aviso no momento", classe: "estado-vazio--compacto" })}`;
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
  cardapio: renderCardapio,
  estoque: renderEstoque,
  clientes: renderClientes,
  avaliacoes: renderAvaliacoes,
  convenios: renderConvenios,
  equipe: renderEquipe,
  configuracoes: abrirConfiguracoes,
  mensalidade: renderMensalidade,
};

$("#logo").innerHTML = Fomito.logo(true);
if (usuarioLogado) {
  $("#avatar").textContent = iniciais(usuarioLogado.nome);
  $("#avatar").title = `Minha conta: ${usuarioLogado.nome}`;
  $("#avatar").setAttribute("aria-label", `Minha conta: ${usuarioLogado.nome}`);
}
/* Menu do usuário no avatar (computador e celular): senha, sair de todos os aparelhos, ajuda e sair.
   Atalhos: Equipe e Configurações, cada um com a permissão da página (a Equipe abre só para leitura para quem não é
   administrador). Conferidos a cada vez que o menu abre. Desde 07/12 (pedido do dono) Equipe, Configurações e Sair
   ficam só aqui: saíram do menu lateral. */
Fomito.conta.ligarMenu($("#avatar"), {
  atalhos: [
    { id: "equipe", rotulo: "Equipe", icone: "equipe", acao: () => abrirSecao("equipe"), visivel: () => podeVer("equipe") },
    { id: "configuracoes", rotulo: "Configurações", icone: "ajustes", acao: () => abrirSecao("configuracoes"), visivel: () => podeVer("configuracoes") },
  ],
});
atualizarMenuLoja();
atualizarBotaoSom();
atualizarStatusLoja();
atualizarBadge();
atualizarAvisos();
renderAvisoTurno();
document.addEventListener("fomito:loja", () => { atualizarStatusLoja(); atualizarMenuLoja(); $("#logo").innerHTML = Fomito.logo(true); });
/* Menu: só as páginas que a pessoa pode ver (refeito quando as permissões mudam) */
aplicarMenu();
iniciarMinimizados(); // pedidos do Lançar pedido que ficaram minimizados (pedido.js)
if (!estoqueLigado()) $("#btnAvisos").title = "Avisos: novos pedidos e solicitações de conta";
abrirSecao(new URLSearchParams(location.search).get("secao") || primeiraSecao());
Fomito.mensalidade.iniciar(); // campinho do Fomito abaixo da logo, lembrete ao abrir e a página (mensalidade.js)

/* Palavra da notinha: Enter só termina a edição (a palavra fica numa linha) */
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.dataset?.rotuloCupom) { e.preventDefault(); e.target.blur(); }
});
