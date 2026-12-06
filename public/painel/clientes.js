/* ==========================================================================
   FOMITO · PAINEL › CLIENTES (gestão de clientes)
   --------------------------------------------------------------------------
   Carregado antes do painel.js. O cadastro nasce quando o cliente entra com o
   celular no app, no Lançar pedido ou pelo botão "Novo cliente".
     1. Ranking no topo (pódio): quem mais gasta, mais pede ou é mais frequente
     2. Clientes: filtros por segmento (Fiéis, Novos, Em risco, Sumidos, Convênio)
     3. Sumidos: escolher quem recebe a mensagem e a mensagem automática
     4. Ficha do cliente: números, favoritos, contato, endereços (editar, somar, remover), convênio e histórico
     5. Novo cliente: a loja cria a conta (celular + senha) e a senha vai no WhatsApp
   Os números vêm prontos do servidor (src/estado.js › clientesComResumo).
   ========================================================================== */

let buscaClientes = "";
let segmentoClientes = "todos";
let ordemClientes = "gasto";
let rankingPor = "gasto";
let abaSumidos = "sumido";
const selecionadosSumidos = new Set();

const SEGMENTOS = {
  fiel: { nome: "Fiel", plural: "Fiéis", cor: "verde", ponto: "#16A34A", dica: "3 ou mais pedidos nos últimos 60 dias" },
  novo: { nome: "Novo", plural: "Novos", cor: "roxo", ponto: "#7C3AED", dica: "Primeiro pedido há menos de 30 dias" },
  ativo: { nome: "Ativo", plural: "Ativos", cor: "cinza", ponto: "#64748B", dica: "Faz pedidos ocasionalmente" },
  risco: { nome: "Em risco", plural: "Em risco", cor: "amarelo", ponto: "#D97706", dica: "Está há mais tempo que o habitual sem pedir" },
  sumido: { nome: "Sumido", plural: "Sumidos", cor: "vermelho", ponto: "#DC2626", dica: "Sem pedidos há muito tempo" },
  sem: { nome: "Sem pedido", plural: "Sem pedido", cor: "cinza", ponto: "#94A3B8", dica: "Cadastrado, sem pedidos até o momento" },
};
const ORDENS = {
  gasto: ["Quem mais gasta", (a, b) => b.gasto - a.gasto],
  pedidos: ["Quem mais pede", (a, b) => b.pedidos - a.pedidos],
  recentes: ["Pedido mais recente",(a, b) => (b.ultimoTs || 0) - (a.ultimoTs || 0)],
  sumidos: ["Há mais tempo sem pedir", (a, b) => (b.diasSem ?? -1) - (a.diasSem ?? -1)],
  ticket: ["Maior ticket médio", (a, b) => b.ticket - a.ticket],
};
/* Critérios do ranking: o valor que decide a posição e como ele aparece */
const RANKINGS = {
  gasto: { nome: "gasta", valor: (c) => c.gasto, texto: (c) => moeda(c.gasto), sub: (c) => `${c.pedidos} pedido${c.pedidos === 1 ? "" : "s"}` },
  pedidos: { nome: "pede", valor: (c) => c.pedidos, texto: (c) => `${c.pedidos} pedido${c.pedidos === 1 ? "" : "s"}`, sub: (c) => moeda(c.gasto) },
  frequencia: { nome: "volta", valor: (c) => c.ultimos60 || 0, texto: (c) => `${c.ultimos60 || 0} em 60 dias`, sub: (c) => (c.intervalo ? `a cada ~${c.intervalo} dias` : "1º pedido") },
};
const escCli = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const tagSegmento = (s) => (SEGMENTOS[s] ? `<span class="tag tag--${SEGMENTOS[s].cor}" title="${SEGMENTOS[s].dica}">${SEGMENTOS[s].nome}</span>` : "");
const frequencia = (c) => (c.intervalo ? `pede a cada ~${c.intervalo} dia${c.intervalo === 1 ? "" : "s"}` : c.pedidos === 1 ? "1 pedido até o momento" : "");
const primeiroNomeCli = (n) => String(n || "").split(/\s+/)[0];
const COROA = `<svg class="podio__coroa" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8.5l4.6 3.8L12 5l4.4 7.3L21 8.5 19.2 18H4.8z" fill="currentColor"/><rect x="4.8" y="19" width="14.4" height="2" rx="1" fill="currentColor"/></svg>`;

/* ---------- 1. RANKING (pódio) ---------- */
function blocoRanking(todos) {
  const r = RANKINGS[rankingPor];
  const top = todos.filter((c) => r.valor(c) > 0).sort((a, b) => r.valor(b) - r.valor(a)).slice(0, 5);
  const comPedido = todos.filter((c) => c.pedidos);
  const ticket = comPedido.reduce((s, c) => s + c.gasto, 0) / Math.max(1, comPedido.reduce((s, c) => s + c.pedidos, 0));
  const ativos = todos.filter((c) => c.diasSem !== null && c.diasSem <= 30).length;
  const chamar = todos.filter((c) => c.segmento === "risco" || c.segmento === "sumido").length;
  const lugar = (c, pos) => (c ? `
    <div class="podio__lugar podio__lugar--${pos} linha-clicavel" data-cliente="${c.telefone}" style="--atraso:${[0, 0.15, 0, 0.3][pos]}s">
      <div class="podio__pessoa">
        ${pos === 1 ? COROA : ""}
        <span class="podio__avatar">${iniciais(c.nome)}</span>
        <span class="podio__nome" title="${escCli(c.nome)}">${escCli(primeiroNomeCli(c.nome))}</span>
        <span class="podio__valor">${r.texto(c)}</span>
        <span class="podio__sub">${r.sub(c)}</span>
      </div>
      <div class="podio__bloco"><span>${pos}º</span></div>
    </div>` : `<div class="podio__lugar podio__lugar--${pos} podio__lugar--vazio"><div class="podio__pessoa"><span class="podio__avatar">?</span><span class="podio__sub">sem cliente</span></div><div class="podio__bloco"><span>${pos}º</span></div></div>`);
  return `
    <section class="card hero-ranking">
      <div class="hero-ranking__topo">
        <div class="pilha" style="gap:2px">
          <span class="rotulo">Ranking dos clientes</span>
          <h3 class="hero-ranking__titulo">Quem mais <span>${r.nome}</span></h3>
        </div>
        <div class="segmentado" role="tablist" aria-label="Critério do ranking">
          ${Object.entries({ gasto: "Gasta mais", pedidos: "Pede mais", frequencia: "Mais frequente" }).map(([id, nome]) => `<button class="${rankingPor === id ? "ativo" : ""}" data-ranking="${id}" role="tab" aria-selected="${rankingPor === id}">${nome}</button>`).join("")}
        </div>
      </div>
      <div class="hero-ranking__corpo">
        <div class="podio">${lugar(top[1], 2)}${lugar(top[0], 1)}${lugar(top[2], 3)}</div>
        <div class="hero-ranking__lado">
          ${[top[3], top[4]].map((c, i) => (c ? `
            <div class="ranking-mini linha-clicavel" data-cliente="${c.telefone}">
              <span class="ranking-mini__pos">${i + 4}º</span>
              <span class="avatar" style="width:34px;height:34px;font-size:12px">${iniciais(c.nome)}</span>
              <div class="pilha" style="gap:0;flex:1;min-width:0"><span class="forte">${escCli(c.nome)}</span><span class="pequeno fraco">${r.sub(c)}</span></div>
              <span class="num forte">${r.texto(c)}</span>
            </div>` : "")).join("")}
          <div class="hero-stats">
            <div><strong>${todos.length}</strong><span>clientes</span></div>
            <div><strong>${ativos}</strong><span>ativos em 30 dias</span></div>
            <div><strong>${moeda(ticket)}</strong><span>ticket médio</span></div>
            <div class="hero-stats__alerta"><strong>${chamar}</strong><span>para reativar</span></div>
          </div>
        </div>
      </div>
    </section>`;
}

/* ---------- 2. CLIENTES ---------- */
function blocoListaClientes(todos) {
  const termo = Fomito.paraBusca(buscaClientes);
  const digitos = Fomito.clientes.soDigitos(buscaClientes);
  const conta = (s) => todos.filter((c) => c.segmento === s).length;
  const lista = todos
    .filter((c) => segmentoClientes === "todos" || (segmentoClientes === "convenio" ? c.convenio?.ativo : c.segmento === segmentoClientes))
    .filter((c) => !termo || Fomito.paraBusca(c.nome).includes(termo) || (digitos && c.telefone.includes(digitos)))
    .sort(ORDENS[ordemClientes][1]);
  const pilulas = [
    ["todos", "Todos", todos.length, "#4B2B8F"],
    ...["fiel", "novo", "ativo", "risco", "sumido", "sem"].map((s) => [s, SEGMENTOS[s].plural, conta(s), SEGMENTOS[s].ponto]),
    ["convenio", "Convênio", todos.filter((c) => c.convenio?.ativo).length, "#EA580C"],
  ].filter(([id, , n]) => id === "todos" || n);
  return `
    <section class="card painel-card">
      <div class="painel-card__topo" style="flex-wrap:wrap">
        <div class="pilha" style="gap:2px"><h3>Clientes</h3><span class="pequeno suave">${lista.length} de ${todos.length}</span></div>
        <span class="linha clientes-busca" style="gap:8px;flex-wrap:wrap">
          <button class="btn btn--primario btn--sm" data-novo-cliente>${icone("mais", "ic--sm")} Novo cliente</button>
          <label class="busca-painel">${icone("busca", "ic--sm")}<input id="buscaClientes" placeholder="Nome ou telefone" value="${escCli(buscaClientes)}"></label>
          <label class="ordenar">${icone("baixo", "ic--sm")}<select id="ordemClientes" aria-label="Ordenar">${Object.entries(ORDENS).map(([id, [nome]]) => `<option value="${id}" ${id === ordemClientes ? "selected" : ""}>${nome}</option>`).join("")}</select></label>
        </span>
      </div>
      <div class="seg-filtros">
        ${pilulas.map(([id, nome, n, cor]) => `
          <button class="seg-pilula ${segmentoClientes === id ? "ativa" : ""}" data-segmento="${id}" style="--cor:${cor}" title="${SEGMENTOS[id]?.dica || ""}">
            <span class="seg-pilula__ponto"></span>${nome}<span class="seg-pilula__n">${n}</span>
          </button>`).join("")}
      </div>
      ${segmentoClientes !== "todos" && SEGMENTOS[segmentoClientes] ? `<p class="pequeno suave" style="margin:0">${SEGMENTOS[segmentoClientes].dica}.</p>` : ""}
      <div class="lista-clientes">
        ${lista.map((c) => `
          <div class="cliente-linha linha-clicavel" data-cliente="${c.telefone}" style="--cor:${SEGMENTOS[c.segmento]?.ponto || "#94A3B8"}">
            <span class="avatar cliente-linha__avatar">${iniciais(c.nome)}</span>
            <div class="pilha" style="gap:2px;flex:1;min-width:0">
              <div class="linha" style="gap:6px;flex-wrap:wrap"><span class="forte">${escCli(c.nome)}</span>${tagSegmento(c.segmento)}${c.convenio?.ativo ? `<span class="tag tag--laranja">Convênio</span>` : ""}</div>
              <span class="pequeno suave">${c.pedidos ? `${c.pedidos} pedido${c.pedidos === 1 ? "" : "s"} · ticket ${moeda(c.ticket)} · último: ${c.ultimo.toLowerCase()}` : "Sem pedidos"}</span>
              ${frequencia(c) ? `<span class="pequeno fraco">${frequencia(c)}${c.favoritos?.[0] ? ` · prefere ${escCli(c.favoritos[0].nome)}` : ""}</span>` : ""}
            </div>
            <div class="pilha" style="gap:0;align-items:flex-end"><span class="num forte">${moeda(c.gasto)}</span><span class="pequeno fraco">gasto</span></div>
          </div>`).join("") || `<p class="suave" style="text-align:center;padding:24px">Nenhum cliente neste filtro.</p>`}
      </div>
    </section>`;
}

/* ---------- 3. SUMIDOS: escolher quem recebe e a mensagem automática ---------- */
function blocoSumidos(todos) {
  const lista = todos.filter((c) => c.segmento === abaSumidos).sort((a, b) => (b.diasSem || 0) - (a.diasSem || 0));
  [...selecionadosSumidos].forEach((t) => { if (!lista.some((c) => c.telefone === t)) selecionadosSumidos.delete(t); });
  const todosMarcados = lista.length && lista.every((c) => selecionadosSumidos.has(c.telefone));
  const conta = (s) => todos.filter((c) => c.segmento === s).length;
  return `
    <div class="grade-sumidos">
      <section class="card painel-card">
        <div class="painel-card__topo" style="flex-wrap:wrap">
          <h3>Reativar clientes</h3>
          <div class="segmentado segmentado--sm">
            <button class="${abaSumidos === "sumido" ? "ativo" : ""}" data-aba-sumidos="sumido">Sumidos <b>${conta("sumido")}</b></button>
            <button class="${abaSumidos === "risco" ? "ativo" : ""}" data-aba-sumidos="risco">Em risco <b>${conta("risco")}</b></button>
          </div>
        </div>
        ${lista.length ? `
        <label class="sumidos-todos check-linha"><input type="checkbox" data-marcar-todos ${todosMarcados ? "checked" : ""}> Selecionar todos (${lista.length})</label>
        <div class="sumidos-lista lista-rolagem">
          ${lista.map((c) => `
            <label class="sumido-linha ${selecionadosSumidos.has(c.telefone) ? "marcado" : ""}">
              <input type="checkbox" data-sumido="${c.telefone}" ${selecionadosSumidos.has(c.telefone) ? "checked" : ""}>
              <span class="avatar" style="width:34px;height:34px;font-size:12px">${iniciais(c.nome)}</span>
              <span class="pilha" style="gap:1px;flex:1;min-width:0"><span class="forte">${escCli(c.nome)}</span><span class="pequeno fraco">${c.diasSem} dias sem pedir · gasto total ${moeda(c.gasto)}${c.favoritos?.[0] ? ` · prefere ${escCli(c.favoritos[0].nome)}` : ""}</span></span>
              ${c.reativadoEm ? `<span class="tag tag--cinza" title="Já recebeu a mensagem">${(() => { const d = Math.max(0, Math.floor((Date.now() - c.reativadoEm) / 86400000)); return d ? `mensagem há ${d}d` : "mensagem hoje"; })()}</span>` : ""}
            </label>`).join("")}
        </div>
        <div class="sumidos-acao">
          <span class="pequeno suave">${selecionadosSumidos.size ? `<b>${selecionadosSumidos.size}</b> selecionado${selecionadosSumidos.size === 1 ? "" : "s"}` : "Nenhum cliente selecionado"}</span>
          ${pode("clientes.reativacao") ? `<button class="btn btn--primario btn--sm" data-enviar-selecionados ${selecionadosSumidos.size ? "" : "disabled"}>${icone("whatsapp", "ic--sm")} Enviar mensagem${selecionadosSumidos.size ? ` (${selecionadosSumidos.size})` : ""}</button>` : ""}
        </div>` : `<div class="vazio-sumidos">${icone("check")}<span>Nenhum cliente ${abaSumidos === "sumido" ? "sumido" : "em risco"} no momento.</span></div>`}
      </section>
      ${pode("clientes.reativacao") ? cartaoReativacao() : ""}
    </div>`;
}

function cartaoReativacao() {
  const r = Fomito.config.ler().clientes?.reativacao || {};
  const exemplo = (r.texto || "").replace(/\{nome\}/g, "Ana").replace(/\{dias\}/g, r.dias || 30).replace(/\{loja\}/g, Fomito.config.ler().marca.nome);
  return `
    <section class="card painel-card automacao ${r.ativo ? "automacao--ligada" : ""}">
      <div class="painel-card__topo">
        <div class="pilha" style="gap:2px"><h3 class="linha" style="gap:8px">${icone("relogio", "ic--sm")} Mensagem automática</h3><span class="pequeno suave">${r.ativo ? "Ativada: enviada automaticamente aos clientes sumidos." : "Desativada: enviada apenas manualmente."}</span></div>
        <label class="interruptor" title="Ativar a mensagem automática"><input type="checkbox" id="rvAtivo" ${r.ativo ? "checked" : ""}><span></span></label>
      </div>
      <div class="form-grade">
        <div class="campo"><label for="rvDias">Sem pedir há (dias)</label><input class="input" id="rvDias" type="number" min="7" max="365" value="${r.dias || 30}"></div>
        <div class="campo"><label for="rvIntervalo">Não repetir antes de (dias)</label><input class="input" id="rvIntervalo" type="number" min="7" max="365" value="${r.intervalo || 30}"></div>
      </div>
      <div class="campo"><label for="rvTexto">Mensagem <span class="fraco">({nome}, {dias} e {loja} são substituídos automaticamente)</span></label><textarea class="input" id="rvTexto" rows="3" maxlength="600">${escCli(r.texto || "")}</textarea></div>
      <div class="balao-whats"><span class="pequeno fraco">Prévia:</span><p id="rvPrevia">${escCli(exemplo)}</p></div>
      <p class="pequeno fraco" style="margin:0">O envio ocorre de hora em hora, das 10:00 às 20:00, com até 15 mensagens por vez, pelo WhatsApp conectado da loja.</p>
      <button class="btn btn--primario btn--sm" data-salvar-reativacao style="align-self:flex-start">${icone("check", "ic--sm")} Salvar mensagem</button>
    </section>`;
}

function renderClientes() {
  const todos = Fomito.clientes.lista();
  $('[data-secao="clientes"].secao').innerHTML = `${blocoRanking(todos)}${blocoListaClientes(todos)}${blocoSumidos(todos)}`;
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
        <div class="pilha" style="gap:2px"><h2>Novo cliente</h2><span class="pequeno suave">Crie a conta para que o cliente faça pedidos pelo app com o celular e a senha.</span></div>
        <button type="button" class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button>
      </div>
      <div class="campo"><label for="ncNome">Nome <span class="obrigatorio">*</span></label><input class="input" id="ncNome" maxlength="80" placeholder="Ex.: Ana Souza" autocomplete="off"></div>
      <div class="form-grade">
        <div class="campo"><label for="ncTel">Celular (WhatsApp) <span class="obrigatorio">*</span></label><input class="input" id="ncTel" inputmode="tel" placeholder="(17) 90000-0000" autocomplete="off"></div>
        <div class="campo"><label for="ncCpf">CPF <span class="fraco">(opcional)</span></label><input class="input" id="ncCpf" inputmode="numeric" data-mascara="cpf" maxlength="14" placeholder="000.000.000-00" autocomplete="off"></div>
      </div>
      <div class="campo">
        <label for="ncSenha">Senha do cliente <span class="obrigatorio">*</span></label>
        <div class="linha" style="gap:8px"><input class="input" id="ncSenha" maxlength="20" placeholder="Mínimo de 4 letras ou números" autocomplete="off" style="flex:1"><button type="button" class="btn btn--contorno btn--sm" data-sortear-senha>Gerar senha</button></div>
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
        <span class="pequeno fraco">Se não tiver o endereço agora, deixe em branco: ele pode ser salvo no primeiro pedido de entrega.</span>
      </div>
      <div class="pilha" style="gap:6px">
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
    const endereco = { rua: v("ncRua"), numero: v("ncNumero"), bairro: v("ncBairro"), compl: v("ncCompl") };
    const comEndereco = Object.values(endereco).some(Boolean);
    if (v("ncNome").length < 2) return erro("Informe o nome do cliente."), campo("ncNome").focus();
    if (tel.length < 10) return erro("Informe o celular com DDD. Ex.: (17) 99123-4567."), campo("ncTel").focus();
    if (Fomito.clientes.buscar(tel)) return erro(`Este celular já está cadastrado em nome de ${Fomito.clientes.buscar(tel).nome}. Localize o cliente na lista.`), campo("ncTel").focus();
    if (cpf && cpf.length !== 11) return erro("O CPF deve ter 11 dígitos. Confira o número ou deixe o campo em branco (é opcional)."), campo("ncCpf").focus();
    if (v("ncSenha").length < 4) return erro("A senha deve ter pelo menos 4 letras ou números. Se preferir, toque em “Gerar senha”."), campo("ncSenha").focus();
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
        texto: `${motivo} Toque em <b>Enviar pelo meu WhatsApp</b> para abrir a conversa com a mensagem pronta, ou informe a senha diretamente ao cliente.`,
        confirmar: "Enviar pelo meu WhatsApp", cancelar: "Agora não",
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
          ${endForm ? "" : `<button class="btn btn--secundario btn--sm" data-ficha-novo-end>${icone("mais", "ic--sm")} Novo endereço</button>`}</div>
        ${c.enderecos.map((e) => (endForm?.id === e.id ? formEnderecoFicha(e, endForm) : `
          <div class="endereco-ficha">
            <span class="opcao__icone">${icone("pin", "ic--sm")}</span>
            <div class="pilha" style="gap:0;flex:1;min-width:0"><span class="forte">${escCli(e.apelido)}</span><span class="pequeno suave">${escCli(Fomito.clientes.textoEndereco(e))}${e.ref ? ` · Ref.: ${escCli(e.ref)}` : ""}</span></div>
            ${endForm ? "" : `<span class="endereco-ficha__acoes">
              <button class="btn btn--contorno btn--sm" data-ficha-editar-end="${e.id}">${icone("editar", "ic--sm")} Editar</button>
              <button class="btn-icone btn-icone--sm btn-icone--perigo" data-ficha-remover-end="${e.id}" title="Remover este endereço" aria-label="Remover o endereço ${escCli(e.apelido)}">${icone("lixo", "ic--sm")}</button>
            </span>`}
          </div>`)).join("") || (endForm ? "" : `<p class="pequeno fraco">Nenhum endereço salvo. Toque em <b>Novo endereço</b> para cadastrar.</p>`)}
        ${endForm && endForm.id === null ? formEnderecoFicha(null, endForm) : ""}
      </div>`;
    camada.innerHTML = `
    <div class="folha folha--lado">
      <div class="folha__topo">
        <div class="linha" style="gap:12px"><span class="avatar">${iniciais(c.nome)}</span><div class="pilha" style="gap:2px"><h2>${escCli(c.nome)}</h2><span class="linha" style="gap:6px">${tagSegmento(c.segmento)}<span class="pequeno suave">cliente desde ${c.desde}</span></span></div></div>
        <button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button>
      </div>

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
        <div class="linha" style="gap:6px;flex-wrap:wrap">${c.favoritos.map((f) => `<span class="chip-fav">${escCli(f.nome)} <b>${f.qtd}×</b></span>`).join("")}</div>
      </div>` : ""}

      <div class="ficha-bloco">
        <span class="rotulo">Contato</span>
        <div class="entre"><span class="linha" style="gap:8px">${icone("telefone", "ic--sm")}<span class="num">${Fomito.clientes.formatarTelefone(c.telefone)}</span></span>
          <a class="btn btn--contorno btn--sm" href="https://wa.me/55${c.telefone}" target="_blank" rel="noopener">${icone("whatsapp", "ic--sm")} WhatsApp</a></div>
        ${c.cpf ? `<span class="linha" style="gap:8px">${icone("conta", "ic--sm")}<span>CPF <span class="num">${Fomito.mascaraCpf(c.cpf)}</span></span></span>` : ""}
        ${c.reativadoEm ? `<span class="pequeno fraco">Recebeu a mensagem de “sentimos sua falta” em ${new Date(c.reativadoEm).toLocaleDateString("pt-BR")}</span>` : ""}
      </div>

      ${blocoEnderecos}

      <div class="ficha-bloco">
        <span class="rotulo">Convênio</span>
        ${conv?.ativo
          ? `<div class="entre"><span class="linha" style="gap:8px">${icone("conta", "ic--sm")}<span>Ativo${conv.empresa ? ` · ${escCli(conv.empresa)}` : ""}${conv.limite ? ` · limite ${moeda(conv.limite)}` : ""}</span></span>${pode("convenios.gerenciar") ? `<button class="btn btn--contorno btn--sm" data-ativar-convenio="${c.telefone}">Editar</button>` : ""}</div>`
          : `<div class="entre"><span class="pequeno suave">Permite comprar agora e pagar no fechamento do mês.</span>${pode("convenios.gerenciar") ? `<button class="btn btn--secundario btn--sm" data-ativar-convenio="${c.telefone}">${icone("mais", "ic--sm")} Ativar convênio</button>` : ""}</div>`}
      </div>

      <div class="ficha-bloco">
        <span class="rotulo">Pedidos (${historico ? historico.length : "..."})</span>
        <div class="lista-rolagem pilha" style="gap:0">
          ${historico === null ? `<p class="pequeno fraco">Carregando...</p>` : historico.map((p) => `
            <div class="extrato-linha">
              <div class="pilha" style="gap:1px;min-width:0"><span class="forte">#${p.num} · ${p.modo === "entrega" ? "Entrega" : p.origem === "frente" ? "Frente de caixa" : "Retirada"}</span><span class="pequeno fraco">${new Date(p.em).toLocaleDateString("pt-BR")} · ${escCli(p.itens.slice(0, 3).join(", "))}${p.itens.length > 3 ? "..." : ""}</span>${formaHistorico(p) ? `<span class="pequeno suave">${formaHistorico(p)}</span>` : ""}</div>
              <span class="pilha" style="gap:2px;align-items:flex-end"><span class="num forte">${moeda(p.total)}</span>${p.status === "cancelado" ? `<span class="tag tag--vermelho">Cancelado</span>` : ""}</span>
            </div>${p.status === "cancelado" && p.motivo ? `<span class="pequeno" style="color:var(--vermelho-escuro);margin:-4px 0 6px">Motivo: ${escCli(p.motivo)}</span>` : ""}`).join("") || `<p class="pequeno fraco">Nenhum pedido registrado.</p>`}
        </div>
      </div>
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
  desenhar();
  document.body.appendChild(camada);
  camada.addEventListener("click", (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return camada.remove();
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
  if (e.target.closest(".sumido-linha, [data-marcar-todos]")) return; // checkboxes: tratados no "change"
  if (e.target.closest("[data-novo-cliente]")) return janelaNovoCliente();
  const linha = e.target.closest("[data-cliente]");
  if (linha) return abrirCliente(linha.dataset.cliente);
  const seg = e.target.closest("[data-segmento]");
  if (seg) { segmentoClientes = seg.dataset.segmento; return renderClientes(); }
  const rk = e.target.closest("[data-ranking]");
  if (rk) { rankingPor = rk.dataset.ranking; return renderClientes(); }
  const aba = e.target.closest("[data-aba-sumidos]");
  if (aba) { abaSumidos = aba.dataset.abaSumidos; selecionadosSumidos.clear(); return renderClientes(); }
  if (e.target.closest("[data-salvar-reativacao]")) return salvarReativacao();
  if (e.target.closest("[data-enviar-selecionados]")) return enviarSelecionados();
});
document.addEventListener("change", (e) => {
  if (e.target.id === "ordemClientes") { ordemClientes = e.target.value; return renderClientes(); }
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
  renderClientes();
  const campo = $("#buscaClientes");
  campo.focus();
  campo.setSelectionRange(campo.value.length, campo.value.length);
});
