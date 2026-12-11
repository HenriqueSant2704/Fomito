/* ==========================================================================
   FOMITO · PAINEL › CONVÊNIOS
   --------------------------------------------------------------------------
   Cliente conveniado compra agora (entrega, retirada, balcão ou mesa) e a
   loja cobra no fechamento. O que ele deve sai dos pedidos e das comandas
   pagos com "Convênio"; os pagamentos recebidos entram no caixa aberto.
     1. Lista dos conveniados: números do topo, filtros rápidos (com "Fechamento chegou"), busca e a tabela
     2. Ligar / editar convênio de um cliente (só o administrador)
     3. Extrato do mês: imprimir, mandar no WhatsApp e receber o pagamento
   ========================================================================== */

let listaConvenios = null; // vem do servidor (GET /convenios)
let buscaConvenios = "";
/* 11/12 (decisão do Miguel): o convênio não vai mais pelo WhatsApp (comprovante e extrato); o cliente vê o que deve no
   perfil dele. Os botões ficam fora da tela; para religar, true aqui e SO_CONTA = false em src/whatsapp.js */
const MOSTRAR_WHATS_CONVENIO = false;
const dataCurta = (t) => new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
const mesDe = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const nomeMes = (m) => { const [a, mm] = m.split("-").map(Number); return new Date(a, mm - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }); };
const escConv = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

async function carregarConvenios() {
  try { listaConvenios = await Fomito.api("GET", "/convenios"); } catch (err) { listaConvenios = []; toast(err.message, "info"); }
  if (!$('[data-secao="convenios"].secao').hidden) desenharConvenios();
}

/* ---------- 1. LISTA ---------- */
function renderConvenios() {
  if (!listaConvenios) $('[data-secao="convenios"].secao').innerHTML = Fomito.carregando("Carregando os convênios…");
  else desenharConvenios();
  carregarConvenios();
}

/* Filtros rápidos (07/12/2026, pedido do dono). "Fechamento chegou": deve algo comprado até o último dia de fechamento
   (a regra e a conta ficam no servidor: src/convenio-fechamento.js, campos vencido e ultimoFechamento do GET /convenios). */
const PERTO_DO_LIMITE = 0.9;
const pertoDoLimite = (c) => c.ativo && c.limite > 0 && c.devido >= c.limite * PERTO_DO_LIMITE;
const FILTROS_CONV = [
  ["todos", "Todos", () => true],
  ["saldo", "Com saldo", (c) => c.devido > 0.005],
  ["limite", "Perto do limite", pertoDoLimite],
  ["fechamento", "Fechamento chegou", (c) => c.vencido > 0.005],
  ["desativados", "Desativados", (c) => !c.ativo],
];
let filtroConvenios = "todos";
const diaConv = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : ""); // "2026-12-05" → "05/12"

/** Ordem da tabela: ativos primeiro, depois o maior em aberto (empate pelo nome) */
const ordemConvenios = (a, b) => (b.ativo - a.ativo) || (b.devido - a.devido) || String(a.nome).localeCompare(String(b.nome), "pt-BR");

/* Limite: barra pequena e o %, vermelha a partir de 90%; "Sem limite" quando é 0 */
function limiteConvenio(c) {
  if (!(c.limite > 0)) return `<span class="pequeno fraco">Sem limite</span>`;
  const uso = Math.max(0, Math.round((c.devido / c.limite) * 100)); // com crédito a favor (devido negativo): 0%
  return `<span class="conv-limite ${uso >= 90 ? "conv-limite--alto" : ""}" title="Limite de ${moeda(c.limite)}">
    <span class="conv-limite__trilho"><span style="width:${Math.min(100, uso)}%"></span></span><span class="num">${uso}%</span></span>`;
}

/* Convênio com crédito (decisão do dono, 07/12): o devido negativo é crédito a favor do cliente (pedido tirado depois
   de pago). Aparece como "R$ X a favor", em verde, e as próximas compras abatem. */
const creditoConv = (devido) => (devido < -0.005 ? -devido : 0);
const valorEmAberto = (devido) => (creditoConv(devido)
  ? `<b class="num" style="color:var(--verde-escuro)" title="Crédito a favor do cliente: as próximas compras abatem">${moeda(creditoConv(devido))} a favor</b>`
  : `<b class="${devido > 0.005 ? "" : "fraco"}">${moeda(devido)}</b>`);

function linhaConvenio(c) {
  const chegou = c.vencido > 0.005;
  return `
    <tr class="${c.ativo ? "" : "conv-linha--off"}">
      <td data-rotulo="Cliente"><span class="conv-cliente"><b class="conv-cliente__nome" title="${escConv(c.nome)}">${escConv(c.nome)}</b><span class="conv-cliente__sub pequeno fraco">${c.empresa ? `<span class="conv-cliente__empresa" title="${escConv(c.empresa)}">${escConv(c.empresa)}</span><span>·</span>` : ""}<span class="num">${Fomito.clientes.formatarTelefone(c.telefone)}</span></span></span></td>
      <td class="dir num" data-rotulo="Em aberto">${valorEmAberto(c.devido)}</td>
      <td data-rotulo="Limite">${limiteConvenio(c)}</td>
      <td class="num" data-rotulo="Fechamento">Dia ${c.diaFechamento || 1}${chegou ? `<span class="conv-vencido" title="Compras até o fechamento de ${diaConv(c.ultimoFechamento)} ainda em aberto">${moeda(c.vencido)}</span>` : ""}</td>
      <td class="num" data-rotulo="Última compra">${c.ultimaCompra ? dataCurta(c.ultimaCompra) : "—"}</td>
      <td data-rotulo="Situação">${c.ativo ? `<span class="tag tag--verde">Ativo</span>` : `<span class="tag tag--cinza">Desativado</span>`}</td>
      <td class="dir" data-rotulo="Ações"><div class="conv-acoes">
        <button class="btn btn--contorno btn--sm" data-extrato="${c.telefone}" title="Extrato de ${escConv(c.nome)}">${icone("nota", "ic--sm")} Extrato</button>
        ${c.devido > 0.005 ? `<button class="btn btn--primario btn--sm" data-receber-convenio="${c.telefone}" title="Receber pagamento de ${escConv(c.nome)}"><span>Receber<span class="conv-acoes__mais"> pagamento</span></span></button>` : ""}
        ${pode("convenios.gerenciar") ? `<button class="btn-icone btn-icone--sm" data-editar-convenio="${c.telefone}" aria-label="Editar convênio" title="Editar convênio">${icone("editar", "ic--sm")}</button>` : ""}
      </div></td>
    </tr>`;
}

function desenharConvenios() {
  const secao = $('[data-secao="convenios"].secao');
  const lista = listaConvenios || [];
  const termo = Fomito.paraBusca(buscaConvenios);
  const ativos = lista.filter((c) => c.ativo);
  const filtro = FILTROS_CONV.find(([id]) => id === filtroConvenios) || FILTROS_CONV[0];
  const mostrar = lista.filter(filtro[2])
    .filter((c) => !termo || Fomito.paraBusca(`${c.nome} ${c.empresa || ""} ${c.telefone}`).includes(termo))
    .sort(ordemConvenios);
  /* Convênio com crédito (07/12): soma só quem deve. O crédito de um cliente é dele e não abate a dívida de outro;
     somar tudo esconderia o que a loja ainda tem para receber. */
  const emAberto = lista.reduce((s, c) => s + Math.max(0, c.devido), 0);
  const creditos = lista.reduce((s, c) => s + creditoConv(c.devido), 0);
  const conta = Object.fromEntries(FILTROS_CONV.map(([id, , f]) => [id, lista.filter(f).length]));
  const vencido = lista.reduce((s, c) => s + (c.vencido || 0), 0);
  const desativados = lista.length - ativos.length;
  /* Redesenhar não tira o foco da busca nem perde o cursor */
  const busca = document.activeElement?.id === "buscaConvenios" ? document.activeElement : null;
  const foco = busca && { ini: busca.selectionStart, fim: busca.selectionEnd };

  secao.innerHTML = `
    <div class="kpis conv-kpis">
      <div class="card kpi" ${desativados ? `title="${desativados} ${desativados === 1 ? "convênio desativado" : "convênios desativados"}"` : ""}><span class="kpi__rotulo">Conveniados ${icone("pessoas", "ic--sm")}</span><span class="kpi__valor num">${ativos.length}</span></div>
      <div class="card kpi kpi--destaque" title="Soma do que os conveniados devem${creditos > 0.005 ? `. Os créditos a favor de clientes (${moeda(creditos)}) não entram: o crédito de um cliente não abate a dívida de outro` : ""}"><span class="kpi__rotulo">Em aberto nos convênios ${icone("conta", "ic--sm")}</span><span class="kpi__valor num">${moeda(emAberto)}</span></div>
      <button type="button" class="card kpi fech-kpi ${filtroConvenios === "limite" ? "fech-kpi--ativo" : ""}" data-filtro-conv="${filtroConvenios === "limite" ? "todos" : "limite"}" title="Usaram 90% ou mais do limite"><span class="kpi__rotulo">Perto do limite ${icone("seta", "ic--sm")}</span><span class="kpi__valor num">${conta.limite}</span></button>
      <button type="button" class="card kpi fech-kpi ${filtroConvenios === "fechamento" ? "fech-kpi--ativo" : ""}" data-filtro-conv="${filtroConvenios === "fechamento" ? "todos" : "fechamento"}" title="Devem compras feitas até o último dia de fechamento${vencido ? ` (${moeda(vencido)})` : ""}"><span class="kpi__rotulo">Fechamento chegou ${icone("seta", "ic--sm")}</span><span class="kpi__valor num">${conta.fechamento}</span></button>
    </div>

    <div class="card painel-card conv-card">
      <div class="conv-barra">
        <div class="filtros-forma conv-filtros" role="group" aria-label="Filtrar convênios">${FILTROS_CONV.map(([id, nome]) => `<button type="button" class="chip-forma ${filtroConvenios === id ? "ativo" : ""}" data-filtro-conv="${id}" aria-pressed="${filtroConvenios === id}">${nome}<span class="chip-forma__n">${conta[id]}</span></button>`).join("")}</div>
        <label class="busca-painel conv-barra__busca">${icone("busca", "ic--sm")}<input id="buscaConvenios" placeholder="Buscar" title="Nome, empresa ou telefone" aria-label="Buscar por nome, empresa ou telefone" value="${escConv(buscaConvenios)}"></label>
        ${pode("convenios.gerenciar") ? `<button class="btn btn--primario btn--sm" data-novo-convenio>${icone("mais", "ic--sm")} Novo convênio</button>` : ""}
      </div>
      <div class="tabela-rolagem">
        <table class="tabela tabela--convenios">
          <thead><tr><th>Cliente</th><th class="dir">Em aberto</th><th>Limite</th><th>Fechamento</th><th>Última compra</th><th>Situação</th><th class="dir" aria-label="Ações"></th></tr></thead>
          <tbody>${mostrar.map(linhaConvenio).join("") || `<tr><td colspan="7" class="suave centro" style="padding:24px">${lista.length ? "Nenhum convênio neste filtro." : "Nenhum cliente com convênio. Use “Novo convênio” ou ative o convênio na ficha do cliente."}</td></tr>`}</tbody>
        </table>
      </div>
    </div>`;
  if (foco) {
    const campo = $("#buscaConvenios", secao);
    if (campo) { campo.focus(); try { campo.setSelectionRange(foco.ini, foco.fim); } catch { /* campo sem seleção */ } }
  }
}

/* ---------- 2. LIGAR / EDITAR ---------- */
async function janelaConvenio(telefone) {
  const atual = (listaConvenios || []).find((c) => c.telefone === telefone);
  const cliente = telefone ? Fomito.clientes.buscar(telefone) : null;
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.innerHTML = `
    <form class="folha" style="--largura:460px;display:flex;flex-direction:column;gap:14px" novalidate>
      <div class="folha__topo"><div class="pilha gap-0"><h2>${atual ? "Editar convênio" : "Novo convênio"}</h2><span class="pequeno suave">${cliente ? escConv(cliente.nome) : "O cliente compra agora e paga no fechamento"}</span></div><button type="button" class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
      ${telefone ? "" : `
      <div class="form-grade">
        <div class="campo"><label for="cvTel">Celular</label><input class="input" id="cvTel" inputmode="tel" placeholder="(11) 90000-0000"></div>
        <div class="campo"><label for="cvNome">Nome</label><input class="input" id="cvNome" maxlength="80" placeholder="Caso ainda não tenha cadastro"></div>
      </div>`}
      <div class="form-grade">
        <div class="campo"><label for="cvCpf">CPF ou CNPJ</label><input class="input" id="cvCpf" inputmode="numeric" data-mascara="documento" maxlength="18" value="${!atual && cliente?.cpf ? Fomito.mascaraCpf(cliente.cpf) : ""}" placeholder="${atual ? `Atual: ${atual.cpfFinal}` : "CPF da pessoa ou CNPJ da empresa"}"><span class="pequeno fraco">O cliente digita este número no cardápio para confirmar.</span></div>
        <div class="campo"><label for="cvEmpresa">Empresa <span class="fraco">(opcional)</span></label><input class="input" id="cvEmpresa" maxlength="80" value="${escConv(atual?.empresa || "")}" placeholder="Ex.: Metalúrgica Silva"></div>
        <div class="campo"><label for="cvLimite">Limite <span class="fraco">(0 = sem limite)</span></label><div class="campo-moeda"><span>R$</span><input class="input" id="cvLimite" inputmode="decimal" value="${atual?.limite ? String(atual.limite).replace(".", ",") : "0,00"}"></div></div>
        <div class="campo"><label for="cvDia">Dia do fechamento</label><select class="input" id="cvDia">${Array.from({ length: 28 }, (_, i) => `<option ${(atual?.diaFechamento || 5) === i + 1 ? "selected" : ""}>${i + 1}</option>`).join("")}</select></div>
      </div>
      ${atual ? `<label class="config-pag check-linha"><span>Convênio ativo</span><label class="interruptor"><input type="checkbox" id="cvAtivo" ${atual.ativo ? "checked" : ""}><span></span></label></label>` : ""}
      <p class="form-erro" id="cvErro" hidden></p>
      <button class="btn btn--primario btn--bloco" type="submit" data-ok>${icone("check", "ic--sm")} ${atual ? "Salvar convênio" : "Ativar convênio"}</button>
    </form>`;
  document.body.appendChild(camada);
  camada.addEventListener("click", (e) => { if (e.target === camada || e.target.closest("[data-fechar]")) camada.remove(); });
  camada.addEventListener("input", (e) => {
    if (e.target.id === "cvTel") e.target.value = Fomito.clientes.formatarTelefone(e.target.value);
  });
  camada.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const erro = (t) => { $("#cvErro", camada).textContent = t; $("#cvErro", camada).hidden = false; };
    const tel = telefone || Fomito.clientes.soDigitos($("#cvTel", camada).value);
    const ativo = atual ? $("#cvAtivo", camada).checked : true;
    const cpf = $("#cvCpf", camada).value.replace(/\D/g, "");
    if (!Fomito.clientes.telefoneValido(tel)) return erro("Informe o celular com DDD.");
    if (ativo && cpf.length !== 11 && cpf.length !== 14 && !(atual && !cpf)) return erro("Informe o CPF (11 dígitos) ou o CNPJ (14 dígitos).");
    try {
      await Fomito.api("PUT", `/convenios/${tel}`, {
        ativo, cpf: cpf || undefined, nome: $("#cvNome", camada)?.value || "",
        empresa: $("#cvEmpresa", camada).value, limite: Fomito.valor($("#cvLimite", camada).value), diaFechamento: Number($("#cvDia", camada).value),
        ...(atual && !cpf ? { manterCpf: true } : {}),
      });
    } catch (err) { return erro(err.message); }
    camada.remove();
    toast(ativo ? "Convênio salvo" : "Convênio desativado", "check");
    await Fomito.sincronizar().catch(() => {});
    carregarConvenios();
  });
}

/* ---------- 3. EXTRATO E RECEBIMENTO ---------- */
let mesExtrato = null;
function textoExtrato(x, mes) {
  const compras = x.compras.filter((c) => !mes || mesDe(c.em) === mes);
  const pagos = x.pagos.filter((p) => !mes || mesDe(p.em) === mes);
  const cred = creditosDoExtrato(x, mes);
  const credito = creditoConv(x.devido);
  const linha = "-".repeat(42);
  const col = (e, d) => e.slice(0, 42 - d.length - 1).padEnd(42 - d.length) + d;
  const v = (n) => n.toFixed(2).replace(".", ",");
  return [
    "EXTRATO DO CONVÊNIO",
    Fomito.config.ler().marca.nome,
    linha,
    `${x.nome}${x.empresa ? ` · ${x.empresa}` : ""}`,
    mes ? `Período: ${nomeMes(mes)}` : "Período: completo",
    linha,
    ...compras.map((c) => col(`${dataCurta(c.em)} ${c.descricao}`, v(c.valor))),
    ...(compras.length ? [] : ["Sem compras no período"]),
    col("Compras no período", v(compras.reduce((s, c) => s + c.valor, 0))),
    ...(pagos.length ? [linha, "Pagamentos", ...pagos.flatMap((p) => [col(`${dataCurta(p.em)} ${Fomito.caixa.FORMAS_TODAS[p.forma] || p.forma}`, `-${v(p.valor)}`),
      ...(p.desconto ? [col(`${dataCurta(p.em)} Desconto`, `-${v(p.desconto)}`)] : [])])] : []),
    /* Convênio com crédito (07/12): de onde veio o crédito. O pedido tirado já saiu das compras: esta linha só explica. */
    ...(cred ? [linha, "Crédito a favor", ...cred.lista.flatMap((k) => [col(`${dataCurta(k.em)} Pedido #${k.num} removido`, k.valor > 0.005 ? `R$ ${v(k.valor)}` : "sem crédito"),
      ...(k.motivo ? [`  Motivo: ${k.motivo}`.slice(0, 42)] : []),
      ...(k.descontoDevolvido ? [col("  Desconto do acerto que voltou", `R$ ${v(k.descontoDevolvido)}`)] : [])]),
    ...(cred.usado ? [col("Já usado em compras", `-R$ ${v(cred.usado)}`)] : [])] : []),
    linha,
    credito ? col("A FAVOR DO CLIENTE", `R$ ${v(credito)}`) : col("TOTAL EM ABERTO", `R$ ${v(x.devido)}`),
    ...(credito ? ["O crédito abate as próximas compras."] : []),
    `Fechamento todo dia ${x.diaFechamento || 1}`,
  ].join("\n");
}

/* Convênio com crédito (07/12): os pedidos tirados depois de pagos, com quem tirou, o motivo e o crédito gerado, e o que
   as compras seguintes já usaram, para o "A favor do cliente" fechar com as linhas (créditos − já usado = a favor agora).
   Aparece com crédito agora ou com um pedido removido no período; aí lista todos (são raros), senão a conta não fecha.
   Revisão (C1): o desconto do acerto que voltou para a conta no estorno aparece embaixo do pedido. */
function creditosDoExtrato(x, mes) {
  const todos = x.creditos || [];
  const atual = creditoConv(x.devido);
  if (!todos.length || (!atual && !todos.some((k) => !mes || mesDe(k.em) === mes))) return null;
  const usado = Math.round((todos.reduce((s, k) => s + k.valor, 0) - atual) * 100) / 100;
  return { lista: todos, usado: usado > 0.005 ? usado : 0 };
}
function blocoCreditos(x, mes) {
  const cred = creditosDoExtrato(x, mes);
  if (!cred) return "";
  const atual = creditoConv(x.devido);
  return `
        <div class="ficha-bloco">
          <span class="rotulo">Crédito a favor</span>
          ${[...cred.lista].reverse().map((k) => `<div class="extrato-linha"><div class="pilha min-0" style="gap:1px"><span class="forte">Pedido #${k.num} removido do convênio</span><span class="pequeno fraco">${dataCurta(k.em)} · removido por ${escConv(k.por || "-")}${k.motivo ? ` · “${escConv(k.motivo)}”` : ""}</span>${k.descontoDevolvido ? `<span class="pequeno suave">O desconto de ${moeda(k.descontoDevolvido)} dado no acerto voltou para a conta: o crédito é só o que o cliente pagou.</span>` : ""}</div><span class="num forte" style="white-space:nowrap;${k.valor > 0.005 ? "color:var(--verde-escuro)" : ""}">${k.valor > 0.005 ? `Crédito a favor: ${moeda(k.valor)}` : "Sem crédito"}</span></div>`).join("")}
          ${cred.usado ? `<div class="extrato-linha"><span class="forte">Já usado em compras</span><span class="num forte sem-quebra">− ${moeda(cred.usado)}</span></div>` : ""}
          <span class="pequeno suave">${atual ? `A favor do cliente agora: ${moeda(atual)}. O crédito abate as próximas compras.` : "O crédito já foi usado nas compras seguintes."}</span>
        </div>`;
}

async function abrirExtrato(telefone) {
  let x;
  try { x = await Fomito.api("GET", `/convenios/${telefone}`); } catch (err) { return toast(err.message, "info"); }
  const meses = [...new Set([...x.compras, ...x.pagos, ...(x.creditos || [])].map((m) => mesDe(m.em)))].sort().reverse();
  mesExtrato = meses[0] || mesDe(Date.now());
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--lado";
  document.body.appendChild(camada);
  const desenhar = () => {
    const compras = x.compras.filter((c) => mesDe(c.em) === mesExtrato).reverse();
    const pagos = x.pagos.filter((p) => mesDe(p.em) === mesExtrato).reverse();
    const totalMes = compras.reduce((s, c) => s + c.valor, 0);
    camada.innerHTML = `
      <div class="folha folha--lado">
        <div class="folha__topo">
          <div class="linha gap-12"><span class="avatar">${iniciais(x.nome)}</span><div class="pilha gap-0"><h2>${escConv(x.nome)}</h2><span class="pequeno suave">${x.empresa ? `${escConv(x.empresa)} · ` : ""}fechamento todo dia ${x.diaFechamento || 1}</span></div></div>
          <button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button>
        </div>
        <div class="mini-kpis">
          ${creditoConv(x.devido) ? `<div><span class="pequeno suave">A favor do cliente</span><strong style="color:var(--verde-escuro)">${moeda(creditoConv(x.devido))}</strong></div>` : `<div><span class="pequeno suave">Em aberto</span><strong>${moeda(x.devido)}</strong></div>`}
          <div><span class="pequeno suave">Compras no mês</span><strong>${moeda(totalMes)}</strong></div>
          <div><span class="pequeno suave">Limite</span><strong>${x.limite ? moeda(x.limite) : "—"}</strong></div>
        </div>
        <div class="campo"><label for="mesExtrato">Mês</label><select class="input" id="mesExtrato">${(meses.length ? meses : [mesExtrato]).map((m) => `<option value="${m}" ${m === mesExtrato ? "selected" : ""}>${nomeMes(m)}</option>`).join("")}</select></div>
        <div class="ficha-bloco">
          <span class="rotulo">Compras (${compras.length})</span>
          <div class="lista-rolagem pilha gap-0">
            ${compras.map((c) => `
              <div class="extrato-linha">
                <div class="pilha min-0" style="gap:1px"><span class="forte">${escConv(c.descricao)}</span><span class="pequeno fraco">${dataCurta(c.em)} · ${escConv(c.itens.slice(0, 3).join(", "))}${c.itens.length > 3 ? "..." : ""}</span></div>
                <span class="linha gap-6"><span class="num forte">${moeda(c.valor)}</span>${pode("convenios.gerenciar") && c.tipo === "pedido" ? `<button class="btn-icone btn-icone--sm btn-icone--perigo" data-estornar="${c.num}" title="Remover do convênio" aria-label="Remover o pedido #${c.num} do convênio">${icone("lixo", "ic--sm")}</button>` : ""}</span>
              </div>`).join("") || `<p class="pequeno fraco">Nenhuma compra neste mês.</p>`}
          </div>
        </div>
        ${pagos.length ? `
        <div class="ficha-bloco">
          <span class="rotulo">Pagamentos recebidos</span>
          ${pagos.map((p) => `<div class="extrato-linha extrato-linha--pago"><div class="pilha min-0" style="gap:1px"><span class="forte">${Fomito.caixa.FORMAS_TODAS[p.forma] || p.forma}</span>${p.recebido ? `<span class="pequeno suave">Valor entregue ${moeda(p.recebido)} · troco ${moeda(p.troco || 0)}</span>` : ""}<span class="pequeno fraco">${dataCurta(p.em)} · recebido por ${escConv(p.por || "-")}${p.obs ? ` · ${escConv(p.obs)}` : ""}</span>${p.desconto ? `<span class="pequeno texto-desconto">Desconto de ${moeda(p.desconto)} para quitar · “${escConv(p.motivoDesconto)}”</span>` : ""}${MOSTRAR_WHATS_CONVENIO && p.comprovanteEm ? `<span class="pequeno ok-texto">${icone("check", "ic--sm")} Comprovante enviado no WhatsApp</span>` : ""}</div><span class="linha gap-6" style="flex-shrink:0"><span class="pilha gap-0 alinha-fim"><span class="num forte sem-quebra">− ${moeda(p.valor)}</span>${p.desconto ? `<span class="pequeno num texto-desconto sem-quebra">− ${moeda(p.desconto)} desconto</span>` : ""}</span>${MOSTRAR_WHATS_CONVENIO ? `<button class="btn-icone btn-icone--sm" data-comprovante="${p.id}" title="${p.comprovanteEm ? "Reenviar" : "Enviar"} o comprovante no WhatsApp" aria-label="${p.comprovanteEm ? "Reenviar" : "Enviar"} o comprovante deste pagamento no WhatsApp">${icone("whatsapp", "ic--sm")}</button>` : ""}</span></div>`).join("")}
        </div>` : ""}
        ${blocoCreditos(x, mesExtrato)}
        <div class="linha gap-8 quebra" style="margin-top:auto">
          <button class="btn btn--contorno btn--sm" data-imprimir-extrato>${icone("impressora", "ic--sm")} Imprimir</button>
          ${MOSTRAR_WHATS_CONVENIO ? `<button class="btn btn--contorno btn--sm" data-whats-extrato>${icone("whatsapp", "ic--sm")} Enviar no WhatsApp</button>` : ""}
          ${x.devido > 0.005 ? `<button class="btn btn--primario btn--sm flex-1" data-receber-extrato>${icone("dinheiro", "ic--sm")} Receber pagamento</button>` : ""}
        </div>
      </div>`;
  };
  desenhar();
  camada.addEventListener("change", (e) => { if (e.target.id === "mesExtrato") { mesExtrato = e.target.value; desenhar(); } });
  camada.addEventListener("click", async (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return camada.remove();
    if (e.target.closest("[data-imprimir-extrato]")) return Fomito.alertas.imprimirTexto(textoExtrato(x, mesExtrato));
    const whats = e.target.closest("[data-whats-extrato]");
    if (whats) {
      /* Trava o botão até o servidor responder: um clique = uma mensagem */
      if (whats.disabled) return;
      const original = whats.innerHTML;
      whats.disabled = true;
      whats.innerHTML = `${icone("relogio", "ic--sm")} Enviando…`;
      try {
        await Fomito.api("POST", `/convenios/${x.telefone}/enviar`, { texto: textoExtrato(x, mesExtrato) });
        whats.innerHTML = `${icone("check", "ic--sm")} Enviado`;
        toast(`Extrato enviado para ${x.nome}`, "whatsapp");
      } catch (err) {
        whats.disabled = false;
        whats.innerHTML = original;
        toast(err.message, "info");
      }
      return;
    }
    /* Comprovante de um pagamento (ajuste 68): manda de novo, mesmo com a mensagem automática desligada */
    const comp = e.target.closest("[data-comprovante]");
    if (comp) {
      if (comp.disabled) return;
      comp.disabled = true;
      try {
        await Fomito.api("POST", `/convenios/${x.telefone}/comprovante/${comp.dataset.comprovante}`);
        const p = x.pagos.find((y) => y.id === Number(comp.dataset.comprovante));
        if (p) p.comprovanteEm = Date.now();
        desenhar();
        toast(`Comprovante enviado para ${x.nome}`, "whatsapp");
      } catch (err) { comp.disabled = false; toast(err.message, "info"); }
      return;
    }
    if (e.target.closest("[data-receber-extrato]")) { camada.remove(); return janelaReceberConvenio(x.telefone, x); }
    const est = e.target.closest("[data-estornar]");
    if (est) {
      const r = await Fomito.dialogo({
        titulo: `Remover o pedido #${est.dataset.estornar} do convênio?`,
        texto: "O pedido será cancelado e removido do saldo devedor do cliente. Use para pedidos de teste ou lançados incorretamente. Se o convênio já foi pago, o valor fica como crédito a favor do cliente e abate as próximas compras; o caixa não muda. A ação fica registrada com o seu nome.",
        campos: [{ id: "motivo", rotulo: "Motivo", obrigatorio: true, max: 200, placeholder: "Ex.: pedido de teste" }],
        confirmar: "Remover do convênio", perigo: true,
      });
      if (!r) return;
      try {
        const novo = await Fomito.api("POST", `/convenios/${x.telefone}/estornar`, { num: Number(est.dataset.estornar), motivo: r.motivo });
        Object.assign(x, { compras: novo.compras, pagos: novo.pagos, creditos: novo.creditos || [], devido: novo.devido });
        desenhar();
        toast(`Pedido #${novo.num} removido do convênio${novo.credito > 0.005 ? `. Crédito de ${moeda(novo.credito)} a favor do cliente` : ""}${novo.descontoDevolvidoAgora > 0.005 ? `. O desconto de ${moeda(novo.descontoDevolvidoAgora)} do acerto voltou para a conta` : ""}.`, "lixo");
        carregarConvenios();
      } catch (err) { toast(err.message, "info"); }
    }
  });
}

async function janelaReceberConvenio(telefone, extrato) {
  const x = extrato || await Fomito.api("GET", `/convenios/${telefone}`).catch((err) => { toast(err.message, "info"); return null; });
  if (!x) return;
  /* Convênio com crédito (07/12): sem nada em aberto, não há o que receber (o servidor também recusa) */
  if (!(x.devido > 0.005)) return toast(creditoConv(x.devido) ? `${x.nome} tem ${moeda(creditoConv(x.devido))} de crédito a favor e não deve nada.` : `${x.nome} não deve nada no convênio.`, "info");
  if (!Fomito.caixa.aberto()) return toast("Abra o caixa para receber o pagamento do convênio.", "info");
  const nomeChave = `convenio-${telefone}`;
  /* Mesma janela de pagamento do balcão: no dinheiro, valor recebido obrigatório e troco calculado */
  const r = await janelaPagamento({
    titulo: `Receber de ${x.nome}`,
    subtitulo: "O valor entra no caixa selecionado e abate o saldo do convênio.",
    total: x.devido, rotuloTotal: "Em aberto no convênio",
    forma: "pix", avisarForma: false, valorEditavel: true, observacao: true, botao: "Receber pagamento", // Pix desligado: começa sem forma, sem aviso
    descontoConvenio: Fomito.ajusteValor.permitido(), // pagou menos: em aberto ou, só o administrador, dar de desconto (item 20)
    /* Lote 3C: com chave de envio (a mesma chave no reenvio depois de "sem resposta": sem recebimento em dobro).
       Revisão: o envio sai com a janela aberta; sem resposta, ela continua aberta com os campos para tocar de novo. */
    /* Segunda revisão: o MESMO recebimento é o mesmo valor, forma e desconto. Mudar o caixa, o valor entregue ou a
       observação depois de "sem resposta" reenvia a mesma chave (o servidor devolve o que gravou), sem receber em dobro. */
    enviar: (p) => {
      const desconto = p.desconto ? { motivo: p.desconto.motivo } : undefined;
      return Fomito.comChave(nomeChave, { valor: p.valor, forma: p.forma, recebido: p.recebido ?? undefined, caixa: p.caixa, obs: p.obs, desconto },
        (corpo, op) => Fomito.api("POST", `/convenios/${telefone}/receber`, corpo, op), { comparar: { valor: p.valor, forma: p.forma, desconto: !!desconto } });
    },
  });
  if (!r) return Fomito.esquecerChave(nomeChave); // fechou a janela: a chave vai junto
  try {
    if (r.erro) throw r.erro;
    const feito = r.feito;
    if (feito.repetido) {
      toast(Fomito.textoRepetido(feito), "info");
      await Fomito.sincronizar().catch(() => {});
      return carregarConvenios();
    }
    toast(`${moeda(r.valor)} recebido${feito.desconto ? ` · desconto ${moeda(feito.desconto)}` : ""}${feito.troco ? ` · troco ${moeda(feito.troco)}` : ""}. ${feito.devido > 0 ? `Ainda em aberto: ${moeda(feito.devido)}` : "Convênio quitado."}`, "check");
    /* O comprovante vai sozinho no WhatsApp do cliente; desligado ou sem conexão, avisa que dá para mandar pelo extrato */
    if (MOSTRAR_WHATS_CONVENIO) setTimeout(() => toast(feito.comprovante === "enviando" ? `Comprovante em envio pelo WhatsApp para ${x.nome}` : "Comprovante não enviado (WhatsApp desativado). É possível enviá-lo pelo extrato.", feito.comprovante === "enviando" ? "whatsapp" : "info"), 600);
    await Fomito.sincronizar().catch(() => {});
    carregarConvenios();
  } catch (err) { toast(err.message, "info"); }
}

/* ---------- Cliques ---------- */
document.addEventListener("click", (e) => {
  const sec = $('[data-secao="convenios"].secao');
  const dentro = sec?.contains(e.target) || e.target.closest(".folha--lado");
  if (e.target.closest("[data-ativar-convenio]")) return janelaConvenio(e.target.closest("[data-ativar-convenio]").dataset.ativarConvenio);
  if (!dentro) return;
  if (e.target.closest("[data-novo-convenio]")) return janelaConvenio(null);
  const fc = e.target.closest("[data-filtro-conv]");
  if (fc && sec?.contains(fc)) { filtroConvenios = fc.dataset.filtroConv; return desenharConvenios(); }
  const ed = e.target.closest("[data-editar-convenio]");
  if (ed) return janelaConvenio(ed.dataset.editarConvenio);
  const ex = e.target.closest("[data-extrato]");
  if (ex) return abrirExtrato(ex.dataset.extrato);
  const rc = e.target.closest("[data-receber-convenio]");
  if (rc) return janelaReceberConvenio(rc.dataset.receberConvenio);
});
document.addEventListener("input", (e) => {
  if (e.target.id !== "buscaConvenios") return;
  buscaConvenios = e.target.value;
  desenharConvenios(); // devolve o foco e o cursor ao campo
});
