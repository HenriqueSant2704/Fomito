/* ==========================================================================
   FOMITO · PAINEL › CLIENTES (gestão de clientes)
   --------------------------------------------------------------------------
   Carregado antes do painel.js. O cadastro nasce quando o cliente entra com o
   celular no app, no Lançar pedido ou pelo botão "Novo cliente".
   Telas Clientes e Convênios (07/12/2026, pedido do dono): duas abas no topo, a aba escolhida fica lembrada.
     1. Aba Clientes: números do topo, filtros por segmento, busca e a tabela (ordena pelo título da coluna)
     2. Aba Reativar: escolher quem recebe a mensagem (Sumidos e Em risco)
     3. Mensagem automática: fora da tela até a próxima onda (MOSTRAR_MENSAGEM_AUTOMATICA)
     4. Ficha do cliente: números, favoritos, contato, endereços (editar, somar, remover), convênio e histórico
     5. Novo cliente: a loja cria a conta (celular + senha) e a senha vai no WhatsApp
   O ranking (os 5 que mais gastam, mais pedem ou são mais frequentes) saiu daqui e foi para Relatórios (relatorios.js).
   Os números vêm prontos do servidor (src/estado.js › clientesComResumo).
   ========================================================================== */

/* O cartão "Mensagem automática" da aba Reativar (07/12/2026): o dono adiou para a próxima onda, junto com a política
   de privacidade. O código, a rota e a configuração continuam; para religar, mude para true. */
const MOSTRAR_MENSAGEM_AUTOMATICA = false;
/* 11/12 (decisão do Miguel): a mensagem para clientes sumidos foi cancelada, nem pelo botão. A lista de sumidos continua
   (para a loja saber quem sumiu). Para religar: true aqui e SO_CONTA = false em src/whatsapp.js */
const MOSTRAR_ENVIO_SUMIDOS = false;

let buscaClientes = "";
let abaSumidos = "sumido";
let limiteClientes = 50; // "Mostrar mais" soma 50 de cada vez; volta a 50 quando muda o filtro, a busca ou a ordem
const POR_PAGINA_CLIENTES = 50;
const selecionadosSumidos = new Set();

const SEGMENTOS = {
  fiel: { nome: "Fiel", plural: "Fiéis", cor: "verde", ponto: "var(--verde)", dica: "3 ou mais pedidos nos últimos 60 dias" },
  novo: { nome: "Novo", plural: "Novos", cor: "roxo", ponto: "var(--roxo-medio)", dica: "Primeiro pedido há menos de 30 dias" },
  ativo: { nome: "Ativo", plural: "Ativos", cor: "cinza", ponto: "var(--texto-suave)", dica: "Faz pedidos ocasionalmente" },
  risco: { nome: "Em risco", plural: "Em risco", cor: "amarelo", ponto: "var(--amarelo-escuro)", dica: "Está há mais tempo que o habitual sem pedir" },
  sumido: { nome: "Sumido", plural: "Sumidos", cor: "vermelho", ponto: "var(--vermelho)", dica: "Sem pedidos há muito tempo" },
  sem: { nome: "Sem pedido", plural: "Sem pedido", cor: "cinza", ponto: "var(--texto-fraco)", dica: "Cadastrado, sem pedidos até o momento" },
};

/* Colunas da tabela que ordenam: o valor, o sentido do primeiro clique e o texto do title de cada sentido.
   "Último pedido" para cima é a antiga ordem "Há mais tempo sem pedir". Quem nunca pediu fica sempre no fim. */
const COLUNAS_CLIENTES = {
  nome: { titulo: "Cliente", valor: (c) => Fomito.paraBusca(c.nome), primeiro: "asc", textos: { asc: "Nome de A a Z", desc: "Nome de Z a A" } },
  pedidos: { titulo: "Pedidos", valor: (c) => c.pedidos, primeiro: "desc", textos: { desc: "Quem mais pede", asc: "Quem menos pede" } },
  ticket: { titulo: "Ticket médio", valor: (c) => (c.pedidos ? c.ticket : null), primeiro: "desc", textos: { desc: "Maior ticket médio", asc: "Menor ticket médio" } },
  ultimo: { titulo: "Último pedido", valor: (c) => c.ultimoTs || null, primeiro: "desc", textos: { desc: "Pedido mais recente", asc: "Há mais tempo sem pedir" } },
  gasto: { titulo: "Gasto total", valor: (c) => c.gasto, primeiro: "desc", textos: { desc: "Quem mais gasta", asc: "Quem menos gasta" } },
};

/* Aba, filtro e ordem ficam lembrados para cada pessoa neste computador (como Movimentações e Pedidos) */
const FILTRO_CLI_PADRAO = { aba: "clientes", segmento: "todos", ordem: "gasto", sentido: "desc" };
let filtroCliAtual = null;
const chaveFiltroCli = () => `fomito.filtroClientes.${usuarioLogado.usuario || usuarioLogado.nome || ""}`;
function filtroCli() {
  if (filtroCliAtual) return filtroCliAtual;
  filtroCliAtual = { ...FILTRO_CLI_PADRAO };
  try { Object.assign(filtroCliAtual, JSON.parse(localStorage.getItem(chaveFiltroCli()) || "{}")); } catch { /* sem armazenamento */ }
  /* Ordens do <select> antigo: "recentes" e "sumidos" viraram os dois sentidos de "Último pedido" */
  if (filtroCliAtual.ordem === "recentes") Object.assign(filtroCliAtual, { ordem: "ultimo", sentido: "desc" });
  if (filtroCliAtual.ordem === "sumidos") Object.assign(filtroCliAtual, { ordem: "ultimo", sentido: "asc" });
  if (!COLUNAS_CLIENTES[filtroCliAtual.ordem]) Object.assign(filtroCliAtual, { ordem: "gasto", sentido: "desc" });
  if (!["asc", "desc"].includes(filtroCliAtual.sentido)) filtroCliAtual.sentido = COLUNAS_CLIENTES[filtroCliAtual.ordem].primeiro;
  if (!["clientes", "reativar"].includes(filtroCliAtual.aba)) filtroCliAtual.aba = "clientes";
  if (!["todos", "convenio", "bloqueado"].includes(filtroCliAtual.segmento) && !SEGMENTOS[filtroCliAtual.segmento]) filtroCliAtual.segmento = "todos";
  return filtroCliAtual;
}
const mudarFiltroCli = (mudanca) => {
  Object.assign(filtroCli(), mudanca);
  try { localStorage.setItem(chaveFiltroCli(), JSON.stringify(filtroCliAtual)); } catch { /* sem armazenamento */ }
  renderClientes();
};

/** Ordem da tabela: a coluna escolhida no sentido escolhido; vazio (sem pedido) sempre no fim; empate pelo nome */
function ordenarClientes(lista, ordem, sentido) {
  const col = COLUNAS_CLIENTES[ordem] || COLUNAS_CLIENTES.gasto;
  const sinal = sentido === "asc" ? 1 : -1;
  const nome = (c) => Fomito.paraBusca(c.nome);
  return [...lista].sort((a, b) => {
    const va = col.valor(a), vb = col.valor(b);
    if (va === null && vb === null) return nome(a) < nome(b) ? -1 : nome(a) > nome(b) ? 1 : 0;
    if (va === null) return 1;
    if (vb === null) return -1;
    if (va !== vb) return (va < vb ? -1 : 1) * sinal;
    return nome(a) < nome(b) ? -1 : nome(a) > nome(b) ? 1 : 0;
  });
}

/** Os números do topo (os mesmos de antes do pódio): clientes, ativos em 30 dias, ticket médio e para reativar */
function numerosClientes(todos) {
  const comPedido = todos.filter((c) => c.pedidos);
  const ticket = comPedido.reduce((s, c) => s + c.gasto, 0) / Math.max(1, comPedido.reduce((s, c) => s + c.pedidos, 0));
  return {
    clientes: todos.length,
    ativos: todos.filter((c) => c.diasSem !== null && c.diasSem <= 30).length,
    ticket,
    reativar: todos.filter((c) => c.segmento === "risco" || c.segmento === "sumido").length,
  };
}

const escCli = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const tagSegmento = (s) => (SEGMENTOS[s] ? `<span class="tag tag--${SEGMENTOS[s].cor}" title="${SEGMENTOS[s].dica}">${SEGMENTOS[s].nome}</span>` : "");
const primeiroNomeCli = (n) => String(n || "").split(/\s+/)[0];
/** "Desde 11/12/2026 às 14:30" (bloqueio.em) */
const quandoBloqueio = (b) => (b?.em ? `Desde ${new Date(b.em).toLocaleDateString("pt-BR")} às ${new Date(b.em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}` : "Bloqueado");

/* ---------- 1. ABA CLIENTES ---------- */
function kpisClientes(todos) {
  const n = numerosClientes(todos);
  return `
    <div class="kpis cli-kpis">
      <div class="card kpi"><span class="kpi__rotulo">Clientes ${icone("pessoas", "ic--sm")}</span><span class="kpi__valor num">${n.clientes}</span></div>
      <div class="card kpi" title="Fizeram pedido nos últimos 30 dias"><span class="kpi__rotulo">Ativos em 30 dias ${icone("relogio", "ic--sm")}</span><span class="kpi__valor num">${n.ativos}</span></div>
      <div class="card kpi" title="Gasto total dividido pelo número de pedidos"><span class="kpi__rotulo">Ticket médio ${icone("alvo", "ic--sm")}</span><span class="kpi__valor num">${moeda(n.ticket)}</span></div>
      <button type="button" class="card kpi fech-kpi cli-kpi--reativar" data-aba-cli="reativar" title="Em risco e sumidos: abrir a aba Reativar"><span class="kpi__rotulo">Para reativar ${icone("seta", "ic--sm")}</span><span class="kpi__valor num">${n.reativar}</span></button>
    </div>`;
}

function cabecalhoClientes() {
  const f = filtroCli();
  const th = (id, classe = "") => {
    const col = COLUNAS_CLIENTES[id];
    const ativa = f.ordem === id;
    const seta = ativa ? icone(f.sentido === "asc" ? "cima" : "baixo", "ic--sm") : "";
    return `<th class="${classe}" ${ativa ? `aria-sort="${f.sentido === "asc" ? "ascending" : "descending"}"` : ""}><button type="button" class="cli-ordem ${ativa ? "ativo" : ""}" data-ordem-cli="${id}" title="${ativa ? col.textos[f.sentido] : `Ordenar: ${col.textos[col.primeiro].toLowerCase()}`}">${col.titulo}${seta}</button></th>`;
  };
  return `<thead><tr>${th("nome")}${th("pedidos", "dir")}${th("ticket", "dir")}${th("ultimo")}${th("gasto", "dir")}</tr></thead>`;
}

function linhaCliente(c) {
  return `
    <tr class="linha-clicavel" data-cliente="${c.telefone}">
      <td data-rotulo="Cliente"><div class="cli-nome" style="--cor:${SEGMENTOS[c.segmento]?.ponto || "var(--texto-fraco)"}">
        <span class="avatar cliente-linha__avatar">${iniciais(c.nome)}</span>
        <span class="cli-nome__texto">
          <span class="cli-nome__linha"><b class="cli-nome__nome" title="${escCli(c.nome)}">${escCli(c.nome)}</b>${tagSegmento(c.segmento)}${c.convenio?.ativo ? `<span class="tag tag--laranja">Convênio</span>` : ""}${c.bloqueio ? `<span class="tag tag--vermelho" title="Bloqueado para pedidos pelo app">Bloqueado</span>` : ""}</span>
          <span class="pequeno fraco num">${Fomito.clientes.formatarTelefone(c.telefone)}</span>
        </span>
      </div></td>
      <td class="dir num" data-rotulo="Pedidos">${c.pedidos}</td>
      <td class="dir num" data-rotulo="Ticket médio">${c.pedidos ? moeda(c.ticket) : "—"}</td>
      <td data-rotulo="Último pedido">${c.pedidos ? escCli(c.ultimo) : "—"}</td>
      <td class="dir num forte" data-rotulo="Gasto total">${moeda(c.gasto)}</td>
    </tr>`;
}

function blocoListaClientes(todos) {
  const f = filtroCli();
  const termo = Fomito.paraBusca(buscaClientes);
  const digitos = Fomito.clientes.soDigitos(buscaClientes);
  const conta = (s) => todos.filter((c) => c.segmento === s).length;
  const filtrados = todos
    .filter((c) => f.segmento === "todos" || (f.segmento === "convenio" ? c.convenio?.ativo : f.segmento === "bloqueado" ? c.bloqueio : c.segmento === f.segmento))
    .filter((c) => !termo || Fomito.paraBusca(c.nome).includes(termo) || (digitos && c.telefone.includes(digitos)));
  const lista = ordenarClientes(filtrados, f.ordem, f.sentido);
  const mostrar = lista.slice(0, limiteClientes);
  const resto = lista.length - mostrar.length;
  const pilulas = [
    ["todos", "Todos", todos.length, "var(--roxo)"],
    ...["fiel", "novo", "ativo", "risco", "sumido", "sem"].map((s) => [s, SEGMENTOS[s].plural, conta(s), SEGMENTOS[s].ponto]),
    ["convenio", "Convênio", todos.filter((c) => c.convenio?.ativo).length, "var(--laranja)"],
    ["bloqueado", "Bloqueados", todos.filter((c) => c.bloqueio).length, "var(--vermelho-escuro)"],
  ].filter(([id, , n]) => id === "todos" || id === f.segmento || n);
  return `
    <section class="card painel-card cli-card">
      <div class="cli-barra">
        <label class="busca-painel cli-barra__busca">${icone("busca", "ic--sm")}<input id="buscaClientes" placeholder="Nome ou telefone" value="${escCli(buscaClientes)}"></label>
        <button class="btn btn--primario btn--sm" data-novo-cliente>${icone("mais", "ic--sm")} Novo cliente</button>
      </div>
      <div class="filtros-forma cli-filtros" role="group" aria-label="Filtrar clientes">
        ${pilulas.map(([id, nome, n, cor]) => `
          <button class="chip-forma ${f.segmento === id ? "ativo" : ""}" data-segmento="${id}" aria-pressed="${f.segmento === id}" ${SEGMENTOS[id] ? `title="${SEGMENTOS[id].dica}"` : ""}>
            ${id === "todos" ? "" : `<i class="chip-forma__ponto" style="--cor:${cor}"></i>`}${nome}<span class="chip-forma__n">${n}</span>
          </button>`).join("")}
      </div>
      <div class="tabela-rolagem">
        <table class="tabela tabela--clientes">
          ${cabecalhoClientes()}
          <tbody>${mostrar.map(linhaCliente).join("") || `<tr><td colspan="5" class="suave centro" style="padding:24px">${todos.length ? "Nenhum cliente neste filtro." : "Nenhum cliente cadastrado."}</td></tr>`}</tbody>
        </table>
      </div>
      ${resto > 0 ? `<div class="cli-mais"><button type="button" class="btn btn--contorno btn--sm" data-mais-clientes title="Exibindo ${mostrar.length} de ${lista.length}">Mostrar mais ${Math.min(POR_PAGINA_CLIENTES, resto)}</button></div>` : ""}
    </section>`;
}

/* ---------- 2. ABA REATIVAR: escolher quem recebe (e, quando religada, a mensagem automática) ---------- */
function blocoSumidos(todos) {
  const lista = todos.filter((c) => c.segmento === abaSumidos).sort((a, b) => (b.diasSem || 0) - (a.diasSem || 0));
  [...selecionadosSumidos].forEach((t) => { if (!lista.some((c) => c.telefone === t)) selecionadosSumidos.delete(t); });
  const todosMarcados = lista.length && lista.every((c) => selecionadosSumidos.has(c.telefone));
  const conta = (s) => todos.filter((c) => c.segmento === s).length;
  const automatica = MOSTRAR_MENSAGEM_AUTOMATICA && pode("clientes.reativacao");
  /* 12/12 (pedido do Miguel): sem o envio pelo WhatsApp, a lista não tem caixas de seleção (não há o que fazer com elas).
     Tocar no cliente abre a ficha dele, para a loja ligar ou chamar se quiser. */
  const envia = MOSTRAR_ENVIO_SUMIDOS && pode("clientes.reativacao");
  const envio = `
      <section class="card painel-card">
        <div class="painel-card__topo quebra">
          <h3>Reativar clientes</h3>
          <div class="segmentado segmentado--sm">
            <button class="${abaSumidos === "sumido" ? "ativo" : ""}" data-aba-sumidos="sumido">Sumidos <b>${conta("sumido")}</b></button>
            <button class="${abaSumidos === "risco" ? "ativo" : ""}" data-aba-sumidos="risco">Em risco <b>${conta("risco")}</b></button>
          </div>
        </div>
        ${lista.length && !envia ? `
        <p class="pequeno suave margem-0">Clientes que pararam de pedir. Toque no nome para abrir a ficha e falar com ele.</p>
        <div class="sumidos-lista lista-rolagem">
          ${lista.map((c) => `
            <button type="button" class="sumido-linha" data-cliente="${c.telefone}">
              <span class="avatar" style="width:34px;height:34px;font-size:12px">${iniciais(c.nome)}</span>
              <span class="pilha flex-1 min-0" style="gap:1px;text-align:left"><span class="forte">${escCli(c.nome)}</span><span class="pequeno fraco">${c.diasSem} dias sem pedir · gasto total ${moeda(c.gasto)}${c.favoritos?.[0] ? ` · prefere ${escCli(c.favoritos[0].nome)}` : ""}</span></span>
              ${icone("seta", "ic--sm")}
            </button>`).join("")}
        </div>` : lista.length ? `
        <label class="sumidos-todos check-linha"><input type="checkbox" data-marcar-todos ${todosMarcados ? "checked" : ""}> Selecionar todos (${lista.length})</label>
        <div class="sumidos-lista lista-rolagem">
          ${lista.map((c) => `
            <label class="sumido-linha ${selecionadosSumidos.has(c.telefone) ? "marcado" : ""}">
              <input type="checkbox" data-sumido="${c.telefone}" ${selecionadosSumidos.has(c.telefone) ? "checked" : ""}>
              <span class="avatar" style="width:34px;height:34px;font-size:12px">${iniciais(c.nome)}</span>
              <span class="pilha flex-1 min-0" style="gap:1px"><span class="forte">${escCli(c.nome)}</span><span class="pequeno fraco">${c.diasSem} dias sem pedir · gasto total ${moeda(c.gasto)}${c.favoritos?.[0] ? ` · prefere ${escCli(c.favoritos[0].nome)}` : ""}</span></span>
              ${c.reativadoEm ? `<span class="tag tag--cinza" title="Já recebeu a mensagem">${(() => { const d = Math.max(0, Math.floor((Date.now() - c.reativadoEm) / 86400000)); return d ? `mensagem há ${d}d` : "mensagem hoje"; })()}</span>` : ""}
            </label>`).join("")}
        </div>
        <div class="sumidos-acao">
          <span class="pequeno suave">${selecionadosSumidos.size ? `<b>${selecionadosSumidos.size}</b> selecionado${selecionadosSumidos.size === 1 ? "" : "s"}` : "Nenhum cliente selecionado"}</span>
          ${envia ? `<button class="btn btn--primario btn--sm" data-enviar-selecionados ${selecionadosSumidos.size ? "" : "disabled"}>${icone("whatsapp", "ic--sm")} Enviar no WhatsApp${selecionadosSumidos.size ? ` (${selecionadosSumidos.size})` : ""}</button>` : ""}
        </div>` : Fomito.vazio(`Nenhum cliente ${abaSumidos === "sumido" ? "sumido" : "em risco"} no momento.`, { icone: "check" })}
      </section>`;
  return automatica ? `<div class="grade-sumidos">${envio}${cartaoReativacao()}</div>` : envio;
}

/* Fora da tela desde 07/12/2026 (MOSTRAR_MENSAGEM_AUTOMATICA). Mantido para religar sem reescrever. */
function cartaoReativacao() {
  const r = Fomito.config.ler().clientes?.reativacao || {};
  const exemplo = (r.texto || "").replace(/\{nome\}/g, "Ana").replace(/\{dias\}/g, r.dias || 30).replace(/\{loja\}/g, Fomito.config.ler().marca.nome);
  return `
    <section class="card painel-card automacao ${r.ativo ? "automacao--ligada" : ""}">
      <div class="painel-card__topo">
        <div class="pilha gap-2"><h3 class="linha gap-8">${icone("relogio", "ic--sm")} Mensagem automática</h3><span class="pequeno suave">${r.ativo ? "Ativada: enviada automaticamente aos clientes sumidos." : "Desativada: enviada apenas manualmente."}</span></div>
        <label class="interruptor" title="Ativar a mensagem automática"><input type="checkbox" id="rvAtivo" ${r.ativo ? "checked" : ""}><span></span></label>
      </div>
      <div class="form-grade">
        <div class="campo"><label for="rvDias">Sem pedir há (dias)</label><input class="input" id="rvDias" type="number" min="7" max="365" value="${r.dias || 30}"></div>
        <div class="campo"><label for="rvIntervalo">Não repetir antes de (dias)</label><input class="input" id="rvIntervalo" type="number" min="7" max="365" value="${r.intervalo || 30}"></div>
      </div>
      <div class="campo"><label for="rvTexto">Mensagem <span class="fraco">({nome}, {dias} e {loja} são substituídos automaticamente)</span></label><textarea class="input" id="rvTexto" rows="3" maxlength="600">${escCli(r.texto || "")}</textarea></div>
      <div class="balao-whats"><span class="pequeno fraco">Prévia:</span><p id="rvPrevia">${escCli(exemplo)}</p></div>
      <p class="pequeno fraco margem-0">O envio ocorre de hora em hora, das 10:00 às 20:00, com até 15 mensagens por vez, pelo WhatsApp conectado da loja.</p>
      <button class="btn btn--primario btn--sm" data-salvar-reativacao style="align-self:flex-start">${icone("check", "ic--sm")} Salvar mensagem</button>
    </section>`;
}

function renderClientes() {
  const todos = Fomito.clientes.lista();
  const f = filtroCli();
  const reativar = numerosClientes(todos).reativar;
  const secao = $('[data-secao="clientes"].secao');
  /* Redesenhar não tira o foco da busca nem perde o cursor (a tabela muda a cada letra) */
  const busca = document.activeElement?.id === "buscaClientes" ? document.activeElement : null;
  const foco = busca && { ini: busca.selectionStart, fim: busca.selectionEnd };
  secao.innerHTML = `
    <nav class="abas" role="tablist">
      <button type="button" class="aba ${f.aba === "clientes" ? "ativo" : ""}" role="tab" aria-selected="${f.aba === "clientes"}" data-aba-cli="clientes">${icone("pessoas", "ic--sm")}Clientes</button>
      <button type="button" class="aba ${f.aba === "reativar" ? "ativo" : ""}" role="tab" aria-selected="${f.aba === "reativar"}" data-aba-cli="reativar">${icone(MOSTRAR_ENVIO_SUMIDOS ? "whatsapp" : "relogio", "ic--sm")}Reativar${reativar ? ` <b class="frente-contador">${reativar}</b>` : ""}</button>
    </nav>
    ${f.aba === "reativar" ? blocoSumidos(todos) : `${kpisClientes(todos)}${blocoListaClientes(todos)}`}`;
  if (foco) {
    const campo = $("#buscaClientes", secao);
    if (campo) { campo.focus(); try { campo.setSelectionRange(foco.ini, foco.fim); } catch { /* campo sem seleção */ } }
  }
}

async function salvarReativacao() {
  const cfg = Fomito.config.ler();
  cfg.clientes = { ...(cfg.clientes || {}), reativacao: {
    ativo: $("#rvAtivo").checked, dias: Number($("#rvDias").value), intervalo: Number($("#rvIntervalo").value), texto: $("#rvTexto").value,
  } };
  await Fomito.config.salvar(cfg);
  toast(cfg.clientes.reativacao.ativo ? "Mensagem automática ativada" : "Mensagem salva (envio automático desativado)", "check");
  renderClientes();
}

async function enviarSelecionados() {
  const telefones = [...selecionadosSumidos];
  if (!telefones.length) return;
  const nomes = Fomito.clientes.lista().filter((c) => selecionadosSumidos.has(c.telefone)).map((c) => primeiroNomeCli(c.nome));
  if (!(await Fomito.confirmar(`Enviar para ${telefones.length} cliente${telefones.length === 1 ? "" : "s"}?`, `${nomes.slice(0, 6).join(", ")}${nomes.length > 6 ? "..." : ""} receberão a mensagem pelo WhatsApp da loja.`, "Enviar agora"))) return;
  try {
    const feito = await Fomito.api("POST", "/clientes/sumidos/enviar", { telefones });
    selecionadosSumidos.clear();
    await Fomito.sincronizar().catch(() => {});
    renderClientes();
    toast(feito.enviados ? `${feito.enviados} mensagem(ns) enviada(s)` : (feito.erro || "Nenhuma mensagem enviada"), feito.enviados ? "whatsapp" : "info");
  } catch (err) { toast(err.message, "info"); }
}

/* ---------- 5. NOVO CLIENTE (a loja cria a conta) ----------
   Mesma conta do cardápio: celular + senha. CPF e endereço são opcionais.
   Com o WhatsApp da loja conectado, o cliente recebe a senha e o link do app na hora;
   sem ele, o atendente pode mandar a mesma mensagem pelo WhatsApp dele (botão no fim). */
const senhaSorteada = () => String(Math.floor(1000 + Math.random() * 9000));
/* Histórico do cliente (Etapa 3): a forma de pagamento; "Misto: Dinheiro + Pix" quando foi em várias formas */
const formaHistorico = (p) => {
  const nome = (f) => Fomito.formaPag(f)?.nome || Fomito.caixa.FORMAS_TODAS[f] || f;
  if (p.formas?.length > 1) return `Misto: ${[...new Set(p.formas)].map(nome).join(" + ")}`;
  const f = p.formas?.[0] || (p.pag !== "misto" ? p.pag : null);
  return f ? escCli(nome(f)) : "";
};

/* { nome, telefone }: já preenchidos (Frente de caixa: "Cadastrar este cliente?" depois da venda) */
function janelaNovoCliente({ nome = "", telefone = "" } = {}) {
  const whatsLigado = !!Fomito.config.ler().whatsapp?.conectado;
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.innerHTML = `
    <form class="folha novo-cliente" style="--largura:560px" novalidate>
      <div class="folha__topo">
        <div class="pilha gap-2"><h2>Novo cliente</h2><span class="pequeno suave">Crie a conta para que o cliente faça pedidos pelo app com o celular e a senha.</span></div>
        <button type="button" class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button>
      </div>
      <div class="campo"><label for="ncNome">Nome <span class="obrigatorio">*</span></label><input class="input" id="ncNome" maxlength="80" placeholder="Ex.: Ana Souza" autocomplete="off"></div>
      <div class="form-grade">
        <div class="campo"><label for="ncTel">Celular (WhatsApp) <span class="obrigatorio">*</span></label><input class="input" id="ncTel" inputmode="tel" placeholder="(17) 90000-0000" autocomplete="off"></div>
        <div class="campo"><label for="ncCpf">CPF <span class="fraco">(opcional)</span></label><input class="input" id="ncCpf" inputmode="numeric" data-mascara="cpf" maxlength="14" placeholder="000.000.000-00" autocomplete="off"></div>
      </div>
      <div class="campo">
        <label for="ncSenha">Senha do cliente <span class="obrigatorio">*</span></label>
        <div class="linha gap-8"><input class="input flex-1" id="ncSenha" maxlength="20" placeholder="Mínimo de 4 letras ou números" autocomplete="off"><button type="button" class="btn btn--contorno btn--sm" data-sortear-senha>Gerar senha</button></div>
        <span class="pequeno fraco">Senha de acesso do cliente ao app. Ela pode ser alterada depois, no perfil do app.</span>
      </div>
      <div class="novo-cliente__endereco">
        <span class="rotulo">Endereço para entrega <span class="fraco" style="text-transform:none;letter-spacing:0">(opcional)</span></span>
        <div class="form-grade form-grade--endereco">
          <div class="campo"><label for="ncRua">Rua</label><input class="input" id="ncRua" maxlength="120" placeholder="Ex.: Rua das Flores" autocomplete="off"></div>
          <div class="campo"><label for="ncNumero">Número</label><input class="input" id="ncNumero" maxlength="12" inputmode="numeric" placeholder="120" autocomplete="off"></div>
        </div>
        <div class="form-grade">
          <div class="campo"><label for="ncBairro">Bairro</label><input class="input" id="ncBairro" maxlength="60" placeholder="Ex.: Centro" autocomplete="off"></div>
          <div class="campo"><label for="ncCompl">Complemento</label><input class="input" id="ncCompl" maxlength="60" placeholder="Ex.: Casa 2, fundos" autocomplete="off"></div>
        </div>
        <div class="campo"><label for="ncRef">Ponto de referência</label><input class="input" id="ncRef" maxlength="120" placeholder="Ex.: ao lado da farmácia, portão verde" autocomplete="off"></div>
        <span class="pequeno fraco">Se não tiver o endereço agora, deixe em branco: ele pode ser salvo no primeiro pedido de entrega.</span>
      </div>
      <div class="pilha gap-6">
        <span class="rotulo">${whatsLigado ? "Mensagem que o cliente receberá no WhatsApp" : "Mensagem para o cliente"}</span>
        ${whatsLigado ? "" : `<div class="aviso">${icone("info", "ic--sm")}<span>O WhatsApp da loja está desconectado, portanto a mensagem não será enviada automaticamente. Após o cadastro, será possível enviá-la pelo seu WhatsApp.</span></div>`}
        <div class="balao-whats"><p id="ncPrevia"></p></div>
      </div>
      <p class="form-erro" hidden></p>
      <div class="dialogo__acoes">
        <button type="button" class="btn btn--contorno" data-fechar>Cancelar</button>
        <button type="submit" class="btn btn--primario">${icone("check", "ic--sm")} Cadastrar cliente</button>
      </div>
    </form>`;
  document.body.appendChild(camada);
  const form = camada.querySelector("form");
  const campo = (id) => camada.querySelector(`#${id}`);
  const erro = (msg) => { const el = camada.querySelector(".form-erro"); el.textContent = msg; el.hidden = !msg; if (msg) el.scrollIntoView({ block: "nearest" }); };
  if (nome) campo("ncNome").value = nome;
  if (telefone) campo("ncTel").value = Fomito.clientes.formatarTelefone(telefone);
  /* Prévia: o mesmo texto que o servidor manda (src/servicos.js › mensagemNovaConta) */
  const previa = () => {
    const nome = primeiroNomeCli(campo("ncNome").value.trim()) || "Ana";
    const tel = Fomito.clientes.formatarTelefone(campo("ncTel").value) || "(17) 90000-0000";
    campo("ncPrevia").textContent = `Olá, ${nome}! Seu cadastro no ${Fomito.config.ler().marca.nome} está pronto.\n\n`
      + `Para fazer pedidos pelo nosso app:\n1. Abra este link: ${location.origin}/\n2. Quando o app pedir, digite o seu celular: ${tel}\n`
      + `3. Depois, digite a sua senha: ${campo("ncSenha").value.trim() || "****"}\n\n`
      + "Guarde esta senha e não passe para ninguém. Se quiser, você pode trocar a senha depois, no seu perfil do app.";
  };
  previa();
  const fechar = () => { document.removeEventListener("keydown", tecla, true); camada.remove(); };
  const tecla = (e) => { if (e.key === "Escape") { e.stopPropagation(); fechar(); } };
  document.addEventListener("keydown", tecla, true);
  camada.addEventListener("click", (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return fechar();
    if (e.target.closest("[data-sortear-senha]")) { campo("ncSenha").value = senhaSorteada(); erro(""); previa(); }
  });
  form.addEventListener("input", (e) => {
    if (e.target.id === "ncTel") e.target.value = Fomito.clientes.formatarTelefone(e.target.value);
    erro("");
    previa();
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = (id) => campo(id).value.trim();
    const tel = Fomito.clientes.soDigitos(v("ncTel"));
    const cpf = v("ncCpf").replace(/\D/g, "");
    const endereco = { rua: v("ncRua"), numero: v("ncNumero"), bairro: v("ncBairro"), compl: v("ncCompl"), ref: v("ncRef") };
    const comEndereco = Object.values(endereco).some(Boolean);
    if (v("ncNome").length < 2) return erro("Informe o nome do cliente."), campo("ncNome").focus();
    if (tel.length < 10) return erro("Informe o celular com DDD. Ex.: (17) 99123-4567."), campo("ncTel").focus();
    if (Fomito.clientes.buscar(tel)) return erro(`Este celular já está cadastrado em nome de ${Fomito.clientes.buscar(tel).nome}. Localize o cliente na lista.`), campo("ncTel").focus();
    if (cpf && cpf.length !== 11) return erro("O CPF deve ter 11 dígitos. Confira o número ou deixe o campo em branco (é opcional)."), campo("ncCpf").focus();
    if (v("ncSenha").length < 4) return erro("A senha deve ter pelo menos 4 letras ou números. Se preferir, use “Gerar senha”."), campo("ncSenha").focus();
    if (comEndereco && (!endereco.rua || !endereco.numero || !endereco.bairro)) return erro("Para salvar o endereço, preencha a rua, o número e o bairro, ou deixe todos os campos em branco.");
    const botao = form.querySelector("[type=submit]");
    botao.disabled = true;
    botao.textContent = whatsLigado ? "Cadastrando e enviando pelo WhatsApp..." : "Cadastrando...";
    try {
      const feito = await Fomito.acao("POST", "/clientes/novo", { nome: v("ncNome"), telefone: tel, senha: v("ncSenha"), cpf, endereco: comEndereco ? endereco : null });
      fechar();
      renderClientes();
      if (feito.whatsapp === "enviado") return toast(`Cliente cadastrado: ${primeiroNomeCli(feito.nome)}. A senha foi enviada pelo WhatsApp do cliente.`, "whatsapp");
      const motivo = {
        desconectado: "O WhatsApp da loja está desconectado, portanto a mensagem com a senha não foi enviada.",
        "sem-whatsapp": "Este celular não possui WhatsApp, portanto a mensagem com a senha não foi enviada. Informe a senha ao cliente por telefone ou pessoalmente.",
      }[feito.whatsapp] || "Não foi possível enviar a mensagem com a senha.";
      const mandar = feito.whatsapp !== "sem-whatsapp" && await Fomito.dialogo({
        titulo: `Cliente cadastrado: ${escCli(primeiroNomeCli(feito.nome))}`,
        texto: `${motivo} Use <b>Enviar no WhatsApp</b> para abrir a conversa com a mensagem pronta, ou informe a senha diretamente ao cliente.`,
        confirmar: "Enviar no WhatsApp", cancelar: "Agora não",
      });
      if (feito.whatsapp === "sem-whatsapp") toast(motivo, "info");
      if (mandar) window.open(`https://wa.me/55${feito.telefone}?text=${encodeURIComponent(feito.mensagem)}`, "_blank", "noopener");
    } catch (err) {
      erro(err.message);
      botao.disabled = false;
      botao.innerHTML = `${icone("check", "ic--sm")} Cadastrar cliente`;
    }
  });
  campo(nome && telefone ? "ncSenha" : "ncNome").focus();
}

/* ---------- 4. FICHA DO CLIENTE ---------- */
/* Endereços na ficha: a loja edita, soma ou remove (ex.: o cliente não conseguiu mudar no app e mandou
   mensagem). Fica na conta do cliente, então aparece também no app dele. Os pedidos já feitos guardam
   o endereço da hora do pedido: mudar aqui não muda nenhum pedido. */
const END_FICHA_VAZIO = { apelido: "", rua: "", numero: "", bairro: "", compl: "", ref: "" };
function formEnderecoFicha(e, f) {
  const nomes = typeof NOMES_ENDERECO !== "undefined" ? NOMES_ENDERECO : ["Casa", "Trabalho", "Outro"]; // atalhos do Lançar pedido (pedido.js)
  return `
    <div class="novo-endereco" id="fichaFormEnd">
      <div class="novo-endereco__topo">
        <span class="forte">${e ? `Editar o endereço “${escCli(e.apelido)}”` : "Novo endereço"}</span>
        <span class="pequeno suave">${e
          ? "A mudança fica salva no cadastro e aparece no app do cliente. Vale para os próximos pedidos: pedidos já feitos não mudam."
          : "Fica salvo no cadastro do cliente e aparece também no app dele, para ele escolher no próximo pedido."}</span>
      </div>
      <div class="campo"><label for="feApelido">Nome do endereço</label>
        <input id="feApelido" class="input" maxlength="30" placeholder="Ex.: Casa" value="${escCli(f.apelido)}" autocomplete="off">
        <div class="motivos-rapidos" style="margin-top:2px">${nomes.map((a) => `<button type="button" class="${a === f.apelido.trim() ? "ativo" : ""}" data-apelido-ficha="${a}">${a}</button>`).join("")}</div>
      </div>
      <div class="duas-campos novo-endereco__rua"><div class="campo"><label for="feRua">Rua</label><input id="feRua" class="input" maxlength="120" placeholder="Ex.: Rua das Flores" value="${escCli(f.rua)}" autocomplete="off"></div><div class="campo"><label for="feNumero">Número</label><input id="feNumero" class="input" inputmode="numeric" maxlength="12" placeholder="120" value="${escCli(f.numero)}" autocomplete="off"></div></div>
      <div class="duas-campos"><div class="campo"><label for="feBairro">Bairro</label><input id="feBairro" class="input" maxlength="60" placeholder="Ex.: Centro" value="${escCli(f.bairro)}" autocomplete="off"></div><div class="campo"><label for="feCompl">Complemento <span class="fraco">(opcional)</span></label><input id="feCompl" class="input" maxlength="60" placeholder="Ex.: Casa 2, fundos" value="${escCli(f.compl)}" autocomplete="off"></div></div>
      <div class="campo"><label for="feRef">Ponto de referência <span class="fraco">(opcional)</span></label><input id="feRef" class="input" maxlength="120" placeholder="Ex.: ao lado da farmácia" value="${escCli(f.ref)}" autocomplete="off"></div>
      <p class="form-erro" id="feErro" hidden></p>
      <div class="novo-endereco__acoes">
        <button type="button" class="btn btn--contorno btn--sm" data-ficha-cancelar-end>Cancelar</button>
        <button type="button" class="btn btn--primario btn--sm" data-ficha-salvar-end>${icone("check", "ic--sm")} ${e ? "Salvar mudanças" : "Salvar endereço"}</button>
      </div>
    </div>`;
}

async function abrirCliente(telefone) {
  let c = Fomito.clientes.buscar(telefone);
  if (!c) return;
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--lado";
  const conv = c.convenio;
  let historico = null;
  /* Endereço aberto para mexer: null = nenhum; { id: null } = novo; { id: 3 } = editando o 3 */
  let endForm = null;
  const desenhar = () => {
    const rolagem = camada.querySelector(".folha")?.scrollTop || 0;
    const focado = camada.contains(document.activeElement) ? document.activeElement.id : ""; // o histórico pode chegar com alguém digitando
    const blocoEnderecos = `
      <div class="ficha-bloco" id="fichaEnderecos">
        <div class="entre"><span class="rotulo">Endereços salvos (${c.enderecos.length})</span>
          ${endForm ? "" : `<button class="btn btn--contorno btn--sm" data-ficha-novo-end>${icone("mais", "ic--sm")} Novo endereço</button>`}</div>
        ${c.enderecos.map((e) => (endForm?.id === e.id ? formEnderecoFicha(e, endForm) : `
          <div class="endereco-ficha">
            <span class="opcao__icone">${icone("pin", "ic--sm")}</span>
            <div class="pilha gap-0 flex-1 min-0"><span class="forte">${escCli(e.apelido)}</span><span class="pequeno suave">${escCli(Fomito.clientes.textoEndereco(e))}${e.ref ? ` · Ref.: ${escCli(e.ref)}` : ""}</span></div>
            ${endForm ? "" : `<span class="endereco-ficha__acoes">
              <button class="btn btn--contorno btn--sm" data-ficha-editar-end="${e.id}">${icone("editar", "ic--sm")} Editar</button>
              <button class="btn-icone btn-icone--sm btn-icone--perigo" data-ficha-remover-end="${e.id}" title="Remover este endereço" aria-label="Remover o endereço ${escCli(e.apelido)}">${icone("lixo", "ic--sm")}</button>
            </span>`}
          </div>`)).join("") || (endForm ? "" : `<p class="pequeno fraco">Nenhum endereço salvo.</p>`)}
        ${endForm && endForm.id === null ? formEnderecoFicha(null, endForm) : ""}
      </div>`;
    camada.innerHTML = `
    <div class="folha folha--lado">
      <div class="folha__topo">
        <div class="linha gap-12"><span class="avatar">${iniciais(c.nome)}</span><div class="pilha gap-2"><h2>${escCli(c.nome)}</h2><span class="linha gap-6">${tagSegmento(c.segmento)}${c.bloqueio ? `<span class="tag tag--vermelho">Bloqueado</span>` : ""}<span class="pequeno suave">cliente desde ${c.desde}</span></span></div></div>
        <button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button>
      </div>

      ${c.bloqueio ? `
      <div class="aviso aviso--bloqueado">${icone("cadeado", "ic--sm")}
        <div class="pilha gap-2 flex-1 min-0">
          <b>Bloqueado para pedidos pelo app</b>
          <span>${escCli(quandoBloqueio(c.bloqueio))}${c.bloqueio.por ? `, por ${escCli(c.bloqueio.por)}` : ""}. Motivo: ${escCli(c.bloqueio.motivo)}</span>
          <span class="pequeno">O cliente não consegue entrar no app nem pedir entrega ou retirada. A loja ainda pode lançar pedido para ele pelo painel.</span>
        </div>
        ${pode("clientes.gerenciar") ? `<button class="btn btn--contorno btn--sm" data-ficha-desbloquear>Desbloquear</button>` : ""}
      </div>` : ""}

      <div class="mini-kpis">
        <div><span class="pequeno suave">Pedidos</span><strong>${c.pedidos}</strong></div>
        <div><span class="pequeno suave">Total gasto</span><strong>${moeda(c.gasto)}</strong></div>
        <div><span class="pequeno suave">Ticket médio</span><strong>${moeda(c.ticket)}</strong></div>
        <div><span class="pequeno suave">Último pedido</span><strong>${c.ultimo}</strong></div>
        <div><span class="pequeno suave">Frequência</span><strong>${c.intervalo ? `${c.intervalo} dias` : "—"}</strong></div>
        <div><span class="pequeno suave">Em 60 dias</span><strong>${c.ultimos60 || 0}</strong></div>
      </div>

      ${c.favoritos?.length ? `
      <div class="ficha-bloco">
        <span class="rotulo">O que mais pede</span>
        <div class="linha gap-6 quebra">${c.favoritos.map((f) => `<span class="chip-fav">${escCli(f.nome)} <b>${f.qtd}×</b></span>`).join("")}</div>
      </div>` : ""}

      <div class="ficha-bloco">
        <span class="rotulo">Contato</span>
        <div class="entre"><span class="linha gap-8">${icone("telefone", "ic--sm")}<span class="num">${Fomito.clientes.formatarTelefone(c.telefone)}</span></span>
          <a class="btn btn--contorno btn--sm" href="https://wa.me/55${c.telefone}" target="_blank" rel="noopener">${icone("whatsapp", "ic--sm")} Enviar no WhatsApp</a></div>
        ${c.cpf ? `<span class="linha gap-8">${icone("usuario", "ic--sm")}<span>CPF <span class="num">${Fomito.mascaraCpf(c.cpf)}</span></span></span>` : ""}
        ${MOSTRAR_ENVIO_SUMIDOS && c.reativadoEm ? `<span class="pequeno fraco">Recebeu a mensagem de “sentimos sua falta” em ${new Date(c.reativadoEm).toLocaleDateString("pt-BR")}</span>` : ""}
      </div>

      ${blocoEnderecos}

      <div class="ficha-bloco">
        <span class="rotulo">Convênio</span>
        ${conv?.ativo
          ? `<div class="entre"><span class="linha gap-8">${icone("convenio", "ic--sm")}<span>Ativo${conv.empresa ? ` · ${escCli(conv.empresa)}` : ""}${conv.limite ? ` · limite ${moeda(conv.limite)}` : ""}</span></span>${pode("convenios.gerenciar") ? `<button class="btn btn--contorno btn--sm" data-ativar-convenio="${c.telefone}">${icone("editar", "ic--sm")} Editar</button>` : ""}</div>`
          : `<div class="entre"><span class="pequeno suave">Permite comprar agora e pagar no fechamento do mês.</span>${pode("convenios.gerenciar") ? `<button class="btn btn--contorno btn--sm" data-ativar-convenio="${c.telefone}">${icone("mais", "ic--sm")} Ativar convênio</button>` : ""}</div>`}
      </div>

      <div class="ficha-bloco">
        <span class="rotulo">Pedidos (${historico ? historico.length : "..."})</span>
        <div class="lista-rolagem pilha gap-0">
          ${historico === null ? Fomito.carregando() : historico.map((p) => `
            <div class="extrato-linha">
              <div class="pilha min-0" style="gap:1px"><span class="forte">#${p.num} · ${p.modo === "entrega" ? "Entrega" : p.origem === "frente" ? "Frente de caixa" : "Retirada"}</span><span class="pequeno fraco">${new Date(p.em).toLocaleDateString("pt-BR")} · ${escCli(p.itens.slice(0, 3).join(", "))}${p.itens.length > 3 ? "..." : ""}</span>${formaHistorico(p) ? `<span class="pequeno suave">${formaHistorico(p)}</span>` : ""}</div>
              <span class="pilha gap-2 alinha-fim"><span class="num forte">${moeda(p.total)}</span>${p.status === "cancelado" ? `<span class="tag tag--vermelho">Cancelado</span>` : ""}</span>
            </div>${p.status === "cancelado" && p.motivo ? `<span class="pequeno texto-perigo" style="margin:-4px 0 6px">Motivo: ${escCli(p.motivo)}</span>` : ""}`).join("") || `<p class="pequeno fraco">Nenhum pedido registrado.</p>`}
        </div>
      </div>

      ${pode("clientes.gerenciar") ? `
      <div class="ficha-bloco ficha-cadastro">
        <span class="rotulo">Bloquear ou excluir</span>
        <div class="ficha-cadastro__linha">
          <div class="pilha gap-2 flex-1 min-0"><span class="forte">${c.bloqueio ? "Desbloquear cliente" : "Bloquear cliente"}</span>
            <span class="pequeno suave">${c.bloqueio ? "O cliente volta a entrar no app e a fazer pedidos normalmente." : "O cliente não consegue mais entrar no app nem fazer pedidos por ele. O histórico fica guardado e você pode desbloquear quando quiser."}</span></div>
          ${c.bloqueio
            ? `<button class="btn btn--contorno btn--sm" data-ficha-desbloquear>Desbloquear</button>`
            : `<button class="btn btn--contorno btn--sm btn--perigo-texto" data-ficha-bloquear>${icone("cadeado", "ic--sm")} Bloquear</button>`}
        </div>
        <div class="ficha-cadastro__linha">
          <div class="pilha gap-2 flex-1 min-0"><span class="forte">Excluir cliente</span>
            <span class="pequeno suave">Apaga o cadastro (nome, senha, endereços e CPF). Os pedidos já feitos, o caixa e o faturamento continuam iguais.</span></div>
          <button class="btn btn--contorno btn--sm btn--perigo-texto" data-ficha-excluir>${icone("lixo", "ic--sm")} Excluir</button>
        </div>
      </div>` : ""}
    </div>`;
    const folha = camada.querySelector(".folha");
    if (folha) folha.scrollTop = rolagem;
    const campo = focado && camada.querySelector(`#${focado}`);
    if (campo) { campo.focus({ preventScroll: true }); campo.setSelectionRange?.(campo.value.length, campo.value.length); }
  };
  const erroEnd = (msg) => { const el = camada.querySelector("#feErro"); if (el) { el.textContent = msg; el.hidden = !msg; } };
  const abrirForm = (dados) => {
    endForm = dados;
    desenhar();
    const form = camada.querySelector("#fichaFormEnd");
    form?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    camada.querySelector(dados.id === null ? "#feApelido" : "#feRua")?.focus({ preventScroll: true });
  };
  const salvarEnd = async () => {
    const f = endForm;
    const end = { apelido: f.apelido.trim() || "Casa", rua: f.rua.trim(), numero: f.numero.trim(), bairro: f.bairro.trim(), compl: f.compl.trim(), ref: f.ref.trim() };
    if (!end.rua || !end.numero || !end.bairro) {
      erroEnd(`Falta ${[!end.rua && "a rua", !end.numero && "o número", !end.bairro && "o bairro"].filter(Boolean).join(", ").replace(/, ([^,]*)$/, " e $1")}. Preencha para salvar.`);
      return camada.querySelector(!end.rua ? "#feRua" : !end.numero ? "#feNumero" : "#feBairro")?.focus();
    }
    const botao = camada.querySelector("[data-ficha-salvar-end]");
    if (botao) botao.disabled = true;
    try {
      const r = f.id === null
        ? await Fomito.clientes.adicionarEndereco(c.telefone, end)
        : await Fomito.clientes.editarEndereco(c.telefone, f.id, end);
      c = { ...c, enderecos: r.enderecos };
      endForm = null;
      desenhar();
      toast(f.id === null ? `Endereço “${end.apelido}” salvo no cadastro de ${primeiroNomeCli(c.nome)}` : `Endereço “${end.apelido}” atualizado`, "check");
    } catch (err) {
      erroEnd(err.message);
      if (botao) botao.disabled = false;
    }
  };
  const removerEnd = async (id) => {
    const e = c.enderecos.find((x) => x.id === id);
    if (!e) return;
    const ok = await Fomito.confirmar(`Remover o endereço “${escCli(e.apelido)}”?`,
      `${escCli(Fomito.clientes.textoEndereco(e))}<br><br>Ele sai do cadastro e do app do cliente. Os pedidos já feitos não mudam.`, "Remover endereço");
    if (!ok) return;
    try {
      const r = await Fomito.acao("DELETE", `/clientes/${c.telefone}/enderecos/${id}`);
      c = { ...c, enderecos: r.enderecos };
      desenhar();
      toast(`Endereço “${e.apelido}” removido`, "check");
    } catch (err) { toast(err.message, "info"); }
  };
  /* Bloquear, desbloquear e excluir (11/12): o motivo é obrigatório e fica com o nome de quem fez */
  const nomeCli = escCli(primeiroNomeCli(c.nome));
  const naoDeu = (titulo, msg) => Fomito.dialogo({ titulo, texto: escCli(msg), confirmar: "Entendi", cancelar: "" });
  const bloquear = async () => {
    const r = await Fomito.dialogo({
      titulo: `Bloquear ${nomeCli}?`,
      texto: `${nomeCli} não vai mais conseguir entrar no app nem fazer pedidos de entrega ou retirada por ele. No app, aparece o aviso de que o cadastro está bloqueado e o telefone da loja para falar com vocês.<br><br>O motivo fica só aqui no painel: o cliente não vê. Você pode desbloquear quando quiser.`,
      campos: [{ id: "motivo", rotulo: "Motivo do bloqueio", tipo: "textarea", obrigatorio: true, placeholder: "Ex.: pedido trote, não pagou a entrega", validar: (v) => (v.length < 3 ? "Escreva o motivo (pelo menos 3 letras)." : "") }],
      confirmar: "Bloquear cliente", perigo: true,
    });
    if (!r) return;
    try {
      const feito = await Fomito.acao("POST", `/clientes/${c.telefone}/bloquear`, { motivo: r.motivo });
      c = { ...c, bloqueio: feito.bloqueio };
      desenhar();
      renderClientes(); // a lista já veio atualizada (Fomito.acao busca o estado)
      toast(`Cadastro de ${primeiroNomeCli(c.nome)} bloqueado. Não dá mais para pedir pelo app.`, "check");
    } catch (err) { naoDeu("Não foi possível bloquear", err.message); }
  };
  const desbloquear = async () => {
    const ok = await Fomito.confirmar(`Desbloquear ${nomeCli}?`, `${nomeCli} volta a entrar no app e a fazer pedidos normalmente.`, "Desbloquear", false);
    if (!ok) return;
    try {
      await Fomito.acao("POST", `/clientes/${c.telefone}/desbloquear`);
      c = { ...c, bloqueio: null };
      desenhar();
      renderClientes(); // a lista já veio atualizada (Fomito.acao busca o estado)
      toast(`Cadastro de ${primeiroNomeCli(c.nome)} desbloqueado. Já pode pedir pelo app.`, "check");
    } catch (err) { naoDeu("Não foi possível desbloquear", err.message); }
  };
  const excluir = async () => {
    /* O que dá para saber aqui já avisa antes de pedir o motivo (o servidor confere tudo de novo, inclusive o saldo do convênio) */
    if (c.bloqueio) return naoDeu("Desbloqueie antes de excluir", "Este cliente está bloqueado. Excluir apagaria o bloqueio, e o celular poderia criar outra conta e voltar a pedir. Para impedir os pedidos, mantenha bloqueado; para excluir mesmo assim, desbloqueie antes.");
    if (c.convenio?.ativo) return naoDeu("Desative o convênio antes", "Este cliente tem convênio ativo. Desative o convênio (botão Editar, no bloco Convênio) antes de excluir.");
    const r = await Fomito.dialogo({
      titulo: `Excluir ${nomeCli}?`,
      texto: `O cadastro de <b>${escCli(c.nome)}</b>, celular ${Fomito.clientes.formatarTelefone(c.telefone)}, sai da lista de clientes: nome, senha, endereços e CPF são apagados.<br><br>`
        + (c.pedidos ? `<b>Não muda:</b> ${c.pedidos === 1 ? "o pedido já feito" : `os ${c.pedidos} pedidos já feitos`}, o caixa, os relatórios e o faturamento. Eles continuam com o nome e o celular da hora do pedido.<br><br>` : "")
        + `Se esse celular fizer um cadastro novo depois, ele começa do zero. Para só impedir os pedidos, use <b>Bloquear</b>.`,
      campos: [{ id: "motivo", rotulo: "Motivo da exclusão", tipo: "textarea", obrigatorio: true, placeholder: "Ex.: cadastro repetido, o cliente pediu", validar: (v) => (v.length < 3 ? "Escreva o motivo (pelo menos 3 letras)." : "") }],
      confirmar: "Excluir cliente", perigo: true,
    });
    if (!r) return;
    try {
      await Fomito.acao("POST", `/clientes/${c.telefone}/excluir`, { motivo: r.motivo });
      camada.remove();
      renderClientes();
      toast(`Cadastro de ${primeiroNomeCli(c.nome)} excluído. Os pedidos continuam no histórico.`, "check");
    } catch (err) { naoDeu("Não foi possível excluir", err.message); }
  };
  desenhar();
  document.body.appendChild(camada);
  camada.addEventListener("click", (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return camada.remove();
    if (e.target.closest("[data-ficha-bloquear]")) return bloquear();
    if (e.target.closest("[data-ficha-desbloquear]")) return desbloquear();
    if (e.target.closest("[data-ficha-excluir]")) return excluir();
    const alvo = (sel) => e.target.closest(sel);
    if (alvo("[data-ficha-novo-end]")) return abrirForm({ id: null, ...END_FICHA_VAZIO, apelido: c.enderecos.length ? "" : "Casa" });
    if (alvo("[data-ficha-editar-end]")) {
      const end = c.enderecos.find((x) => x.id === Number(alvo("[data-ficha-editar-end]").dataset.fichaEditarEnd));
      if (end) abrirForm({ ...END_FICHA_VAZIO, ...end, id: end.id });
      return;
    }
    if (alvo("[data-ficha-remover-end]")) return removerEnd(Number(alvo("[data-ficha-remover-end]").dataset.fichaRemoverEnd));
    if (alvo("[data-ficha-cancelar-end]")) { endForm = null; return desenhar(); }
    if (alvo("[data-ficha-salvar-end]")) return salvarEnd();
    if (alvo("[data-apelido-ficha]") && endForm) {
      endForm.apelido = alvo("[data-apelido-ficha]").dataset.apelidoFicha;
      camada.querySelector("#feApelido").value = endForm.apelido;
      camada.querySelectorAll("[data-apelido-ficha]").forEach((b) => b.classList.toggle("ativo", b.dataset.apelidoFicha === endForm.apelido));
    }
  });
  camada.addEventListener("input", (e) => {
    const campo = { feApelido: "apelido", feRua: "rua", feNumero: "numero", feBairro: "bairro", feCompl: "compl", feRef: "ref" }[e.target.id];
    if (!campo || !endForm) return;
    endForm[campo] = e.target.value;
    erroEnd("");
    if (campo === "apelido") camada.querySelectorAll("[data-apelido-ficha]").forEach((b) => b.classList.toggle("ativo", b.dataset.apelidoFicha === e.target.value.trim()));
  });
  camada.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && endForm && e.target.closest?.("#fichaFormEnd input")) { e.preventDefault(); salvarEnd(); }
  });
  try { historico = await Fomito.api("GET", `/clientes/${c.telefone}/historico`); } catch { historico = []; }
  desenhar();
}

/* ---------- Cliques e digitação ---------- */
document.addEventListener("click", (e) => {
  if (!e.target.closest('[data-secao="clientes"].secao')) return;
  if (e.target.closest(".sumido-linha:not([data-cliente]), [data-marcar-todos]")) return; // checkboxes: tratados no "change"
  if (e.target.closest("[data-novo-cliente]")) return janelaNovoCliente();
  const aba = e.target.closest("[data-aba-cli]");
  if (aba) return mudarFiltroCli({ aba: aba.dataset.abaCli });
  const linha = e.target.closest("[data-cliente]");
  if (linha) return abrirCliente(linha.dataset.cliente);
  const seg = e.target.closest("[data-segmento]");
  if (seg) { limiteClientes = POR_PAGINA_CLIENTES; return mudarFiltroCli({ segmento: seg.dataset.segmento }); }
  /* Título da coluna: o primeiro clique ordena no sentido mais útil; o segundo inverte */
  const ord = e.target.closest("[data-ordem-cli]");
  if (ord) {
    const id = ord.dataset.ordemCli;
    const f = filtroCli();
    limiteClientes = POR_PAGINA_CLIENTES;
    return mudarFiltroCli(f.ordem === id ? { sentido: f.sentido === "asc" ? "desc" : "asc" } : { ordem: id, sentido: COLUNAS_CLIENTES[id].primeiro });
  }
  if (e.target.closest("[data-mais-clientes]")) { limiteClientes += POR_PAGINA_CLIENTES; return renderClientes(); }
  const sub = e.target.closest("[data-aba-sumidos]");
  if (sub) { abaSumidos = sub.dataset.abaSumidos; selecionadosSumidos.clear(); return renderClientes(); }
  if (e.target.closest("[data-salvar-reativacao]")) return salvarReativacao();
  if (e.target.closest("[data-enviar-selecionados]")) return enviarSelecionados();
});
document.addEventListener("change", (e) => {
  if (e.target.dataset?.sumido) {
    if (e.target.checked) selecionadosSumidos.add(e.target.dataset.sumido); else selecionadosSumidos.delete(e.target.dataset.sumido);
    return renderClientes();
  }
  if (e.target.matches?.("[data-marcar-todos]")) {
    const lista = Fomito.clientes.lista().filter((c) => c.segmento === abaSumidos);
    lista.forEach((c) => (e.target.checked ? selecionadosSumidos.add(c.telefone) : selecionadosSumidos.delete(c.telefone)));
    return renderClientes();
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id === "rvTexto" || e.target.id === "rvDias") {
    const p = $("#rvPrevia");
    if (p) p.textContent = $("#rvTexto").value.replace(/\{nome\}/g, "Ana").replace(/\{dias\}/g, $("#rvDias").value).replace(/\{loja\}/g, Fomito.config.ler().marca.nome);
    return;
  }
  if (e.target.id !== "buscaClientes") return;
  buscaClientes = e.target.value;
  limiteClientes = POR_PAGINA_CLIENTES;
  renderClientes(); // devolve o foco e o cursor ao campo
});
