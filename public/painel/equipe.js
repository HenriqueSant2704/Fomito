/* ==========================================================================
   FOMITO · EQUIPE: PESSOAS E PERFIS (Etapa 4, lote 6; padronizada em 07/12/2026)
   --------------------------------------------------------------------------
   Só o administrador gere a Equipe e os Perfis (não é uma permissão que se delega).
   Quem tem "Ver a equipe" (tela.equipe) e não é administrador vê só a lista (a mesma tabela, sem ações).

   Aba Pessoas: tabela (Nome, Usuário, Acesso, Ações) com chips por tipo de acesso (o chip fica lembrado para cada
   usuário neste computador, como em Clientes), busca por nome ou usuário e "Novo acesso".
   Janela da pessoa: dados, tipo de acesso e, num perfil, a lista de marcar já preenchida com o que o perfil dá.
   Marcar o que o perfil não dá = liberar ("mais"); desmarcar o que o perfil dá = bloquear ("menos"); o que fica
   igual ao perfil não grava nada. O que é diferente do perfil leva a etiqueta "Só desta pessoa", e o grupo ganha
   "Voltar ao perfil". Trocar o perfil não mexe nos ajustes guardados. O corpo enviado é o mesmo da janela antiga (Como no perfil / Liberar / Bloquear):
   { perfil, perfilId, mais, menos, teto }. API: GET/POST/PUT/DELETE /usuarios.

   Aba Perfis: tabela com quantas pessoas têm cada perfil; editar, duplicar e excluir em ícones (excluir só sem
   ninguém; o "Atendente" do sistema não se exclui). As permissões vêm do catálogo (GET /perfis traz o catálogo e
   os grupos). API: GET/POST/PUT/DELETE /perfis.

   Rótulos curtos só na tela (EQ_CURTO): o nome completo do catálogo, que o servidor e as mensagens usam, fica no
   title. As chaves não mudam.

   Carregado antes do painel.js (usa $, icone, toast, souAdmin, sessao, usuarioLogado e
   abrirSecao de lá, só dentro das funções).
   ========================================================================== */

const eq = { aba: "pessoas", pessoas: null, perfis: null, catalogo: [], grupos: {}, erro: "", busca: "", soLeitura: false };
const eqEsc = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const eqPct = (n) => `${Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
/* As iniciais vão para o HTML: escapadas (o nome é digitado pela loja) */
const eqIniciais = (nome) => eqEsc(String(nome || "?").split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase());
const EQ_TIPOS = { admin: "Administrador", garcom: "Garçom", motoboy: "Motoboy" };
const EQ_COR = { admin: "roxo", garcom: "laranja", motoboy: "verde" };
const EQ_DICA = {
  admin: "Pode tudo, inclusive a Equipe e os Perfis",
  garcom: "As comandas das mesas, no app do garçom (sem desconto)",
  motoboy: "As entregas, no app do motoboy (sem desconto)",
};
/* Etiqueta de cada perfil: uma cor pela posição do perfil (nenhuma é a do Administrador, do Garçom ou do Motoboy) */
const EQ_CORES_PERFIL = ["eq-tag--azul", "eq-tag--rosa", "eq-tag--ardosia", "tag--cinza"];
const eqCorPerfil = (id) => {
  const i = (eq.perfis || []).findIndex((p) => p.id === Number(id));
  return i < 0 ? "tag--cinza" : EQ_CORES_PERFIL[i % EQ_CORES_PERFIL.length];
};

/* Rótulo curto de cada permissão, só na tela (o nome completo do catálogo vai no title) */
const EQ_CURTO = {
  "tela.visao_geral": "Visão geral",
  "pedidos.valores": "Ver valores dos pedidos",
  "pedidos.desconto": "Dar desconto ou acréscimo",
  "pedidos.cancelar": "Cancelar pedidos e mesas",
  "caixa.movimentar": "Entrada, saída e repasse",
  "caixa.ajustar_diferenca": "Ajustar a diferença",
  "financeiro.gerenciar": "Revisar e travar o mês",
  "convenios.gerenciar": "Gerenciar convênios",
  "estoque.gerenciar": "Gerenciar o estoque",
  "avaliacoes.ocultar": "Ocultar comentário",
  "mensalidade.ver": "Ver a mensalidade do Fomito",
};

async function carregarEquipe() {
  try {
    const [pessoas, p] = await Promise.all([Fomito.api("GET", "/usuarios"), Fomito.api("GET", "/perfis")]);
    Object.assign(eq, { pessoas, perfis: p.perfis, catalogo: p.catalogo, grupos: p.grupos, erro: "" });
  } catch (err) { eq.erro = err.message; }
}

function renderEquipe() {
  const secao = $('[data-secao="equipe"].secao');
  if (!souAdmin()) return equipeSoLeitura(secao);
  if (eq.pessoas) desenharEquipe();
  else secao.innerHTML = Fomito.carregando("Carregando a equipe…");
  carregarEquipe().then(() => { if (!secao.hidden) desenharEquipe(); });
}

/* "Ver a equipe" sem ser administrador: a mesma tabela, sem ações e sem os logins (segurança final, 07/12: nome e tipo;
   o servidor não manda o usuário nem o perfil para quem só vê) */
function equipeSoLeitura(secao) {
  eq.soLeitura = true;
  manterFocoDaBusca(secao, () => { secao.innerHTML = tabelaPessoas(sessao.usuarios(), false); });
}

/* ---------- O que cada um pode (resumo) ---------- */
const eqCurto = (c) => EQ_CURTO[c.chave] || c.nome;
/** Só as chaves que o catálogo conhece (uma chave antiga guardada na pessoa não volta ao servidor, que a recusaria) */
const eqDoCatalogo = (lista) => (lista || []).filter((k) => eq.catalogo.some((c) => c.chave === k));
const eqPerfil = (id) => (eq.perfis || []).find((p) => p.id === Number(id)) || null;
/** Permissões efetivas: (perfil ∪ liberadas) − bloqueadas, na ordem do catálogo (igual ao servidor) */
const eqEfetivas = (perfil, mais = [], menos = []) => eq.catalogo.map((p) => p.chave)
  .filter((k) => ((perfil?.permissoes || []).includes(k) || mais.includes(k)) && !menos.includes(k));
/* "sem valores" (perfil Cozinha, 07/12): Pedidos ou Comandas sem "Ver valores dos pedidos" e sem a Frente de caixa (que vê os valores) */
const eqSemValores = (chaves) => chaves.some((k) => ["tela.pedidos", "tela.comandas"].includes(k)) && !chaves.includes("pedidos.valores") && !chaves.includes("tela.frente");
const eqResumoCurto = (chaves, teto) => {
  const telas = chaves.filter((k) => k.startsWith("tela.")).length;
  const acoes = chaves.length - telas;
  return [`${telas} ${telas === 1 ? "tela" : "telas"}`, acoes ? `${acoes} ${acoes === 1 ? "ação" : "ações"}` : "", chaves.includes("pedidos.desconto") ? (teto != null ? `desconto até ${eqPct(teto)}` : "desconto sem limite") : "", eqSemValores(chaves) ? "sem valores" : ""].filter(Boolean).join(" · ");
};
/** O que pode, por grupo, em texto (vai no title da linha): "Telas: Pedidos, Comandas…" */
const eqResumoTexto = (chaves, teto) => Object.entries(eq.grupos).map(([g, nomeGrupo]) => {
  const doGrupo = eq.catalogo.filter((c) => c.grupo === g && chaves.includes(c.chave))
    .map((c) => (c.chave === "pedidos.desconto" ? `${eqCurto(c)} (${teto != null ? `até ${eqPct(teto)}` : "sem limite"})` : eqCurto(c)));
  return doGrupo.length ? `${nomeGrupo}: ${doGrupo.join(", ")}` : "";
}).filter(Boolean).concat(eqSemValores(chaves) ? ["Pedidos e Comandas sem valores: só os itens, as observações e o tempo"] : []).join("\n") || "Nenhuma permissão";

function desenharEquipe() {
  const secao = $('[data-secao="equipe"].secao');
  const abas = [["pessoas", "equipe", "Pessoas"], ["perfis", "cadeado", "Perfis"]];
  eq.soLeitura = false;
  manterFocoDaBusca(secao, () => {
    secao.innerHTML = `
    <nav class="abas" role="tablist">${abas.map(([id, ic, nome]) => `<button type="button" class="aba ${eq.aba === id ? "ativo" : ""}" role="tab" aria-selected="${eq.aba === id}" data-eq-aba="${id}">${icone(ic, "ic--sm")}${nome}</button>`).join("")}</nav>
    ${eq.erro ? `<p class="form-erro">${eqEsc(eq.erro)}</p>` : ""}
    ${eq.aba === "perfis" ? abaPerfis() : abaPessoas()}`;
  });
}
const redesenharEquipe = () => (eq.soLeitura ? equipeSoLeitura($('[data-secao="equipe"].secao')) : desenharEquipe());
/* Redesenhar não tira o foco da busca nem perde o cursor (a tabela muda a cada letra), como em Clientes */
function manterFocoDaBusca(secao, desenhar) {
  const busca = document.activeElement?.id === "buscaEquipe" ? document.activeElement : null;
  const foco = busca && { ini: busca.selectionStart, fim: busca.selectionEnd };
  desenhar();
  if (!foco) return;
  const campo = $("#buscaEquipe", secao);
  if (campo) { campo.focus(); try { campo.setSelectionRange(foco.ini, foco.fim); } catch { /* campo sem seleção */ } }
}

/* ---------- Aba Pessoas ---------- */
/* Chips por tipo de acesso; o escolhido fica lembrado para cada usuário neste computador (como em Clientes) */
const EQ_FILTROS = [
  ["todos", "Todos", ""],
  ["admin", "Administradores", "Podem tudo, inclusive a Equipe e os Perfis"],
  ["atendente", "Painel", "Pessoas do painel, pelo perfil"],
  ["garcom", "Garçom", "App do garçom"],
  ["motoboy", "Motoboy", "App do motoboy"],
];
let eqFiltroAtual = null;
const chaveFiltroEq = () => `fomito.filtroEquipe.${usuarioLogado.usuario || usuarioLogado.nome || ""}`;
function eqFiltro() {
  if (eqFiltroAtual) return eqFiltroAtual;
  eqFiltroAtual = "todos";
  try {
    const tipo = JSON.parse(localStorage.getItem(chaveFiltroEq()) || "{}").tipo;
    if (EQ_FILTROS.some(([id]) => id === tipo)) eqFiltroAtual = tipo;
  } catch { /* sem armazenamento */ }
  return eqFiltroAtual;
}
function mudarFiltroEq(tipo) {
  eqFiltroAtual = EQ_FILTROS.some(([id]) => id === tipo) ? tipo : "todos";
  try { localStorage.setItem(chaveFiltroEq(), JSON.stringify({ tipo: eqFiltroAtual })); } catch { /* sem armazenamento */ }
  redesenharEquipe();
}

/** Etiqueta do acesso: o tipo (Administrador, Garçom, Motoboy) ou o perfil, com o que ele dá no title */
function tagDaPessoa(u, gerir = true) {
  if (u.perfil !== "atendente") return `<span class="tag tag--${EQ_COR[u.perfil] || "cinza"}" title="${eqEsc(EQ_DICA[u.perfil] || "")}">${eqEsc(EQ_TIPOS[u.perfil] || u.perfil)}</span>`;
  if (!gerir) return `<span class="tag tag--cinza" title="Painel, pelo perfil">Painel</span>`; // quem só vê a equipe não recebe o perfil
  if (!u.perfilNome) return `<span class="tag tag--vermelho" title="Escolha o perfil desta pessoa">Sem perfil</span>`;
  const mais = eqDoCatalogo(u.mais).length, menos = eqDoCatalogo(u.menos).length, proprio = u.tetoProprio != null; // chave fora do catálogo não conta
  const ajustes = [mais ? `${mais} ${mais === 1 ? "liberada" : "liberadas"}` : "", menos ? `${menos} ${menos === 1 ? "bloqueada" : "bloqueadas"}` : "", proprio ? `limite de ${eqPct(u.tetoProprio)}` : ""].filter(Boolean);
  const titulo = `${eqResumoCurto(u.permissoes || [], u.teto)}\n${eqResumoTexto(u.permissoes || [], u.teto)}`;
  return `<span class="eq-acesso"><span class="tag ${eqCorPerfil(u.perfilId)}" title="${eqEsc(titulo)}">${eqEsc(u.perfilNome)}</span>${ajustes.length ? `<span class="tag tag--cinza eq-tag--ajustes" title="Só desta pessoa: ${eqEsc(ajustes.join(", "))}">Com ajustes</span>` : ""}</span>`;
}

function linhaPessoa(u, gerir) {
  const voce = !!u.usuario && u.usuario === usuarioLogado.usuario;
  return `
    <tr>
      <td data-rotulo="Nome"><span class="eq-nome"><span class="avatar">${eqIniciais(u.nome)}</span><b class="eq-nome__texto" title="${eqEsc(u.nome)}">${eqEsc(u.nome)}</b>${voce ? `<span class="pequeno fraco">(você)</span>` : ""}</span></td>
      ${gerir ? `<td data-rotulo="Usuário" class="eq-usuario">${eqEsc(u.usuario)}</td>` : ""}
      <td data-rotulo="Acesso">${tagDaPessoa(u, gerir)}</td>
      ${gerir ? `<td class="dir" data-rotulo="Ações"><div class="eq-acoes">
        <button class="btn-icone btn-icone--sm" data-eq-editar-pessoa="${eqEsc(u.usuario)}" aria-label="Editar ${eqEsc(u.nome)}" title="Editar">${icone("editar", "ic--sm")}</button>
        ${u.perfil !== "admin" ? `<button class="btn-icone btn-icone--sm btn-icone--perigo" data-eq-remover="${eqEsc(u.usuario)}" aria-label="Excluir o acesso de ${eqEsc(u.nome)}" title="Excluir acesso">${icone("lixo", "ic--sm")}</button>` : ""}
      </div></td>` : ""}
    </tr>`;
}

/** Pessoas: chips, busca, "Novo acesso" (só quem gere) e a tabela; quem só vê a equipe recebe a mesma tabela sem ações */
function tabelaPessoas(pessoas, gerir) {
  const f = eqFiltro();
  const termo = Fomito.paraBusca(eq.busca);
  const conta = Object.fromEntries(EQ_FILTROS.map(([id]) => [id, id === "todos" ? pessoas.length : pessoas.filter((u) => u.perfil === id).length]));
  const lista = pessoas.filter((u) => f === "todos" || u.perfil === f)
    .filter((u) => !termo || Fomito.paraBusca(`${u.nome} ${u.usuario || ""}`).includes(termo));
  return `
    <div class="card painel-card eq-card">
      <div class="eq-barra">
        <div class="filtros-forma eq-filtros" role="group" aria-label="Filtrar por tipo de acesso">${EQ_FILTROS.map(([id, nome, dica]) => `<button type="button" class="chip-forma ${f === id ? "ativo" : ""}" data-eq-filtro="${id}" aria-pressed="${f === id}" ${dica ? `title="${dica}"` : ""}>${nome}<span class="chip-forma__n">${conta[id]}</span></button>`).join("")}</div>
        <label class="busca-painel eq-barra__busca">${icone("busca", "ic--sm")}<input id="buscaEquipe" placeholder="Buscar" title="${gerir ? "Nome ou usuário" : "Nome"}" aria-label="${gerir ? "Buscar por nome ou usuário" : "Buscar por nome"}" autocomplete="off" value="${eqEsc(eq.busca)}"></label>
        ${gerir ? `<button class="btn btn--primario btn--sm" data-eq-nova-pessoa>${icone("mais", "ic--sm")} Novo acesso</button>` : ""}
      </div>
      <div class="tabela-rolagem">
        <table class="tabela tabela--equipe">
          <thead><tr><th>Nome</th>${gerir ? "<th>Usuário</th>" : ""}<th>Acesso</th>${gerir ? `<th class="dir">Ações</th>` : ""}</tr></thead>
          <tbody>${lista.map((u) => linhaPessoa(u, gerir)).join("") || `<tr><td colspan="${gerir ? 4 : 2}" class="suave centro" style="padding:24px">${pessoas.length ? "Nenhuma pessoa neste filtro." : "Nenhuma pessoa com acesso."}</td></tr>`}</tbody>
        </table>
      </div>
    </div>`;
}
const abaPessoas = () => tabelaPessoas(eq.pessoas || [], true);

/* ---------- Lista de marcar das janelas (perfil e pessoa) ---------- */
/**
 * Os grupos do catálogo, um embaixo do outro, cada um com o título e "Marcar todos" ou "Desmarcar todos".
 * marcada(k): a caixa vem marcada; so(k): o title da etiqueta "Só desta pessoa" (vazio = igual ao perfil);
 * nota(k): mais uma linha no title do rótulo; teto: o campo do limite, na linha de "Dar desconto ou acréscimo";
 * aviso(k): um aviso curto embaixo da caixa (ex.: "Ver valores dos pedidos" sempre ligado com a Frente de caixa).
 */
function eqListaDeMarcar({ marcada, so = () => "", nota = () => "", teto = "", aviso = () => "" }) {
  return Object.entries(eq.grupos).map(([g, nomeGrupo]) => {
    const itens = eq.catalogo.filter((c) => c.grupo === g);
    const todas = itens.every((c) => marcada(c.chave));
    const diferentes = itens.some((c) => so(c.chave));
    return `
      <section class="eq-grupo" data-eq-grupo="${g}">
        <div class="eq-grupo__topo">
          <h3>${eqEsc(nomeGrupo)}</h3>
          <span class="eq-grupo__acoes">${diferentes ? `<button type="button" class="eq-link" data-eq-voltar="${g}" title="Desfazer o que é só desta pessoa em ${eqEsc(nomeGrupo)}">Voltar ao perfil</button>` : ""}
          <button type="button" class="eq-link" data-eq-todos="${g}" data-marcar="${!todas}">${todas ? "Desmarcar todos" : "Marcar todos"}</button></span>
        </div>
        <div class="eq-checks eq-checks--${g}">${itens.map((c) => `
          <div class="eq-check ${c.chave === "pedidos.desconto" ? "eq-check--desconto" : ""}">
            <label class="check-linha" title="${eqEsc(nota(c.chave) ? `${c.nome}\n${nota(c.chave)}` : c.nome)}"><input type="checkbox" data-eq-chave="${c.chave}" ${marcada(c.chave) ? "checked" : ""}><span>${eqEsc(eqCurto(c))}</span></label>
            ${c.chave === "pedidos.desconto" ? teto : ""}
            ${aviso(c.chave) ? `<span class="pequeno suave eq-check__aviso" data-eq-aviso="${c.chave}">${eqEsc(aviso(c.chave))}</span>` : ""}
            ${so(c.chave) ? `<span class="tag eq-tag--so" title="${eqEsc(so(c.chave))}">Só desta pessoa</span>` : ""}
          </div>`).join("")}</div>
      </section>`;
  }).join("");
}
/** Redesenha a lista sem perder a caixa em foco (o teclado continua de onde estava) */
function eqRedesenharLista(lugar, html) {
  const foco = document.activeElement && lugar.contains(document.activeElement) ? document.activeElement : null;
  const qual = foco?.dataset?.eqChave ? `[data-eq-chave="${foco.dataset.eqChave}"]` : foco?.dataset?.eqTodos ? `[data-eq-todos="${foco.dataset.eqTodos}"]` : foco?.id ? `#${foco.id}` : "";
  const cursor = foco && typeof foco.selectionStart === "number" ? [foco.selectionStart, foco.selectionEnd] : null;
  lugar.innerHTML = html;
  const novo = qual ? $(qual, lugar) : null;
  if (!novo) return;
  novo.focus();
  if (cursor) try { novo.setSelectionRange(...cursor); } catch { /* campo sem seleção */ }
}

/* ---------- Ajustes só da pessoa (o que a janela grava em permissoes_mais e permissoes_menos) ----------
   st.ajuste = { chave: "mais" | "menos" }, como na janela antiga: "mais" = Liberar, "menos" = Bloquear e sem a chave =
   Como no perfil. As funções abaixo são o que cada clique faz; o teste test/telas-equipe.test.js compara o corpo
   com o da janela antiga (5d715cc). */
const eqNoPerfil = (perfil, chave) => (perfil?.permissoes || []).includes(chave);
/** A caixa vem marcada? (a pessoa tem a permissão: (perfil ∪ liberadas) − bloqueadas) */
const eqMarcadaNaPessoa = (perfil, ajuste, chave) => ajuste[chave] === "mais" || (ajuste[chave] !== "menos" && eqNoPerfil(perfil, chave));
/** Marcar ou desmarcar: igual ao perfil apaga o ajuste (Como no perfil); diferente libera ou bloqueia */
function eqMarcar(ajuste, perfil, chave, marcar) {
  if (marcar === eqNoPerfil(perfil, chave)) delete ajuste[chave];
  else ajuste[chave] = marcar ? "mais" : "menos";
}
/** "Voltar ao perfil" de um grupo: as chaves dele que mudam o resultado ficam como no perfil */
function eqVoltarAoPerfil(ajuste, chaves) { for (const k of chaves) delete ajuste[k]; }
/**
 * O ajuste muda o resultado em relação ao perfil escolhido? "liberado" (o perfil não dá), "bloqueado" (o perfil dá) ou "".
 * Trocar o perfil na janela NÃO mexe nos ajustes (como na janela antiga; revisão de 07/12): só a lista e as etiquetas
 * acompanham o perfil escolhido. Um ajuste igual ao perfil atual (ex.: Pedidos liberado e o perfil já dá) continua
 * guardado e volta a valer se o perfil mudar; na tela, fica sem etiqueta, com a nota no title do rótulo.
 */
function eqDiferenca(perfil, ajuste, chave) {
  const noPerfil = eqNoPerfil(perfil, chave);
  return ajuste[chave] === "mais" && !noPerfil ? "liberado" : ajuste[chave] === "menos" && noPerfil ? "bloqueado" : "";
}
const eqRedundante = (perfil, ajuste, chave) => !!ajuste[chave] && !eqDiferenca(perfil, ajuste, chave);
const eqListas = (ajuste) => ({ mais: Object.keys(ajuste).filter((k) => ajuste[k] === "mais"), menos: Object.keys(ajuste).filter((k) => ajuste[k] === "menos") });
/** O acesso de quem fica num perfil (o corpo do lote 4, igual ao da janela antiga): t = o limite digitado, "" = o do perfil */
function eqCorpoDoPerfil(st, t) {
  const { mais, menos } = eqListas(st.ajuste);
  return { perfil: "atendente", perfilId: Number(st.tipo.slice(2)), mais, menos, teto: t === "" ? null : t };
}

/** Como a janela abre (igual à antiga): o tipo escolhido ("p:<id>" num perfil) e os ajustes que a pessoa já tem (só os do catálogo) */
function eqEstadoDaPessoa(u) {
  const sistema = (eq.perfis || []).find((p) => p.sistema === "atendente");
  return {
    tipo: !u ? (sistema ? `p:${sistema.id}` : "garcom") : u.perfil === "atendente" ? (u.perfilId ? `p:${u.perfilId}` : "") : u.perfil,
    ajuste: Object.fromEntries([...eqDoCatalogo(u?.mais).map((k) => [k, "mais"]), ...eqDoCatalogo(u?.menos).map((k) => [k, "menos"])]),
  };
}

/* Janela de uma pessoa (nova ou editar): dados, tipo de acesso e, num perfil, a lista de marcar */
function janelaPessoa(u = null) {
  const euMesmo = !!u && u.usuario === usuarioLogado.usuario;
  const st = eqEstadoDaPessoa(u);
  const opcaoTipo = (v, nome) => `<option value="${v}" ${st.tipo === v ? "selected" : ""}>${eqEsc(nome)}</option>`;
  const dicaTipo = () => (euMesmo ? "Não é possível mudar o seu próprio tipo de acesso" : EQ_DICA[st.tipo] || (st.tipo ? "Painel, pelo perfil" : "Escolha o perfil desta pessoa"));
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.innerHTML = `
    <form class="folha eq-folha" style="--largura:740px" novalidate>
      <div class="folha__topo"><div class="pilha gap-0"><h2>${u ? "Editar acesso" : "Novo acesso"}</h2>${u ? `<span class="pequeno suave">${eqEsc(u.nome)}</span>` : ""}</div><button type="button" class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
      <div class="form-grade eq-dados">
        <div class="campo"><label for="eqNome">Nome</label><input class="input" id="eqNome" maxlength="60" value="${eqEsc(u?.nome || "")}" placeholder="Ex.: Paula Souza"></div>
        <div class="campo"><label for="eqUsuario">Usuário</label><input class="input" id="eqUsuario" maxlength="30" autocomplete="off" value="${eqEsc(u?.usuario || "")}" placeholder="Ex.: paula" title="Usado para entrar no sistema"></div>
        <div class="campo"><label for="eqSenha">${u ? "Senha nova" : "Senha"}</label><input class="input" id="eqSenha" type="password" autocomplete="new-password" placeholder="${u ? "Em branco: mantém a atual" : "Mínimo 4 caracteres"}" title="Mínimo 4 caracteres${u ? ". Em branco, a senha atual continua." : ""}"></div>
        <div class="campo"><label for="eqTipo">Tipo de acesso${euMesmo ? ` <span class="fraco">(o seu não muda)</span>` : ""}</label>
          <select class="input" id="eqTipo" ${euMesmo ? "disabled" : ""} title="${eqEsc(dicaTipo())}">
            ${opcaoTipo("admin", "Administrador")}
            <optgroup label="Painel, pelo perfil">${(eq.perfis || []).map((p) => opcaoTipo(`p:${p.id}`, p.nome)).join("")}</optgroup>
            ${opcaoTipo("garcom", "Garçom")}${opcaoTipo("motoboy", "Motoboy")}
          </select></div>
      </div>
      <div class="eq-lista" data-eq-ajustes></div>
      <p class="form-erro" data-eq-erro hidden></p>
      <button class="btn btn--primario btn--bloco" type="submit">${icone("check", "ic--sm")} ${u ? "Salvar" : "Criar acesso"}</button>
    </form>`;
  document.body.appendChild(camada);
  const perfilEscolhido = () => (st.tipo.startsWith("p:") ? eqPerfil(st.tipo.slice(2)) : null);
  const tetoCampo = () => $("#eqTeto", camada)?.value.trim() ?? (u?.tetoProprio != null ? String(u.tetoProprio).replace(".", ",") : "");
  /* Revisão de 07/12 (P1): desconto liberado só para a pessoa (o perfil não tem) pede o limite só dela, de 0% a 100% */
  const tetoObrigatorio = () => { const p = perfilEscolhido(); return !!p && !p.permissoes.includes("pedidos.desconto") && st.ajuste["pedidos.desconto"] === "mais"; };
  const dicaTeto = () => { const p = perfilEscolhido(); return tetoObrigatorio() ? "Obrigatório, de 0% a 100%: o perfil não dá desconto. Em branco, a pessoa fica com 0% (dá acréscimo, mas não desconto). Para não limitar, informe 100%." : `Limite só desta pessoa. Em branco: o limite do perfil${p?.teto != null ? ` (${eqPct(p.teto)})` : ""}. De 0% a 100%.`; };
  /** Etiqueta "Só desta pessoa": o title diz o que é (liberada, bloqueada, limite próprio) */
  const so = (k) => {
    const d = eqDiferenca(perfilEscolhido(), st.ajuste, k);
    const partes = [d === "liberado" ? "Liberado só para esta pessoa" : d === "bloqueado" ? "Bloqueado só para esta pessoa" : ""];
    if (k === "pedidos.desconto" && tetoCampo() !== "") partes.push(`limite só desta pessoa: ${tetoCampo()}%`);
    return partes.filter(Boolean).join("; ");
  };
  /* Ajuste que não muda nada no perfil atual: continua guardado (como na janela antiga); o title do rótulo avisa */
  const nota = (k) => (!eqRedundante(perfilEscolhido(), st.ajuste, k) ? "" : st.ajuste[k] === "mais" ? "Liberado só para esta pessoa (o perfil também dá)" : "Bloqueado só para esta pessoa (o perfil também não dá)");
  function desenharLista() {
    const p = perfilEscolhido();
    const lugar = $("[data-eq-ajustes]", camada);
    $("#eqTipo", camada).title = dicaTipo();
    if (!p) { lugar.innerHTML = ""; return; }
    const t = tetoCampo();
    const comDesconto = eqMarcadaNaPessoa(p, st.ajuste, "pedidos.desconto");
    /* O limite aparece com o desconto marcado, ou se já tem um número (o servidor recusa limite sem desconto: fica à vista para apagar) */
    const teto = `<span class="eq-teto" data-eq-teto-campo ${comDesconto || t !== "" ? "" : "hidden"}>até <input class="input num" id="eqTeto" inputmode="decimal" aria-label="Limite de desconto e acréscimo só desta pessoa, em %" title="${eqEsc(dicaTeto())}" value="${eqEsc(t)}" placeholder="${p.teto != null ? String(p.teto).replace(".", ",") : "—"}">%</span>`;
    eqRedesenharLista(lugar, eqListaDeMarcar({ marcada: (k) => eqMarcadaNaPessoa(p, st.ajuste, k), so, nota, teto }));
  }
  desenharLista();
  const erro = (t) => { $("[data-eq-erro]", camada).textContent = t; $("[data-eq-erro]", camada).hidden = false; };
  const chavesDoGrupo = (g) => eq.catalogo.filter((c) => c.grupo === g).map((c) => c.chave);
  camada.addEventListener("click", (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return camada.remove();
    const p = perfilEscolhido();
    const todos = e.target.closest("[data-eq-todos]");
    if (todos && p) {
      /* Como clicar em cada caixa que muda: o ajuste das que já estão certas fica como está */
      const marcar = todos.dataset.marcar === "true";
      for (const k of chavesDoGrupo(todos.dataset.eqTodos)) if (eqMarcadaNaPessoa(p, st.ajuste, k) !== marcar) eqMarcar(st.ajuste, p, k, marcar);
      return desenharLista();
    }
    const voltar = e.target.closest("[data-eq-voltar]");
    if (voltar && p) {
      const chaves = chavesDoGrupo(voltar.dataset.eqVoltar).filter((k) => eqDiferenca(p, st.ajuste, k));
      eqVoltarAoPerfil(st.ajuste, chaves);
      if (voltar.dataset.eqVoltar === "pedidos" && $("#eqTeto", camada)) $("#eqTeto", camada).value = ""; // o limite só da pessoa também volta ao do perfil
      desenharLista();
      /* O botão some: o foco vai para a caixa da (primeira) linha que voltou */
      $(`[data-eq-chave="${chaves[0] || chavesDoGrupo(voltar.dataset.eqVoltar)[0]}"]`, camada)?.focus();
    }
  });
  camada.addEventListener("change", (e) => {
    $("[data-eq-erro]", camada).hidden = true;
    if (e.target.id === "eqTipo") {
      st.tipo = e.target.value; // os ajustes ficam como estão (revisão de 07/12): a lista mostra o resultado com o novo perfil
      return desenharLista();
    }
    if (e.target.matches("[data-eq-chave]") && perfilEscolhido()) { eqMarcar(st.ajuste, perfilEscolhido(), e.target.dataset.eqChave, e.target.checked); desenharLista(); }
  });
  camada.addEventListener("input", (e) => {
    $("[data-eq-erro]", camada).hidden = true;
    if (e.target.id !== "eqTeto") return;
    desenharLista(); // a etiqueta "Só desta pessoa" e o "Voltar ao perfil" acompanham o limite digitado (o cursor fica onde estava)
  });
  camada.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const nome = $("#eqNome", camada).value.trim();
    const usuario = $("#eqUsuario", camada).value.trim().toLowerCase();
    const senha = $("#eqSenha", camada).value;
    if (!nome || !usuario) return erro("Preencha o nome e o usuário.");
    if (!u && senha.length < 4) return erro("A senha deve ter pelo menos 4 caracteres.");
    if (u && senha && senha.length < 4) return erro("A senha nova deve ter pelo menos 4 caracteres.");
    if (!st.tipo) return erro("Escolha o tipo de acesso.");
    const corpo = { nome, usuario, ...(senha ? { senha } : {}) };
    if (st.tipo.startsWith("p:")) {
      const t = tetoCampo();
      if (tetoObrigatorio() && t === "") return erro("Informe o limite de desconto só desta pessoa, de 0% a 100%: o perfil dela não dá desconto. Para não limitar, informe 100%.");
      Object.assign(corpo, eqCorpoDoPerfil(st, t));
    } else corpo.perfil = st.tipo;
    try {
      if (u) await Fomito.acao("PUT", `/usuarios/${encodeURIComponent(u.usuario)}`, corpo);
      else await Fomito.acao("POST", "/usuarios", corpo);
    } catch (err) { return erro(err.message); }
    camada.remove();
    if (euMesmo) { usuarioLogado.nome = nome; usuarioLogado.usuario = usuario; $("#avatar").textContent = String(nome).split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase(); }
    toast(u ? `${nome} atualizado` : `Acesso criado para ${nome}. Usuário: ${usuario}`, "equipe"); // o aviso é texto (Fomito.toast usa textContent)
    await carregarEquipe();
    desenharEquipe();
  });
}

/* ---------- Aba Perfis ---------- */
function abaPerfis() {
  const perfis = eq.perfis || [];
  return `
    <div class="card painel-card eq-card">
      <div class="eq-barra eq-barra--perfis"><button class="btn btn--primario btn--sm" data-eq-novo-perfil>${icone("mais", "ic--sm")} Novo perfil</button></div>
      <div class="tabela-rolagem">
        <table class="tabela tabela--perfis">
          <thead><tr><th>Perfil</th><th class="dir">Pessoas</th><th>O que pode</th><th class="dir">Ações</th></tr></thead>
          <tbody>${perfis.map((p) => {
            const motivo = p.sistema ? "O perfil do sistema não se exclui (pode ser editado)" : p.pessoas ? "Troque o perfil das pessoas antes de excluir" : "";
            return `
            <tr>
              <td data-rotulo="Perfil"><span class="eq-perfil"><b class="eq-perfil__nome" title="${eqEsc(p.nome)}">${eqEsc(p.nome)}</b>${p.sistema ? `<span class="tag tag--cinza" title="Perfil de quem entra como atendente">Do sistema</span>` : ""}</span></td>
              <td class="dir num" data-rotulo="Pessoas">${p.pessoas}</td>
              <td data-rotulo="O que pode" title="${eqEsc(eqResumoTexto(p.permissoes, p.teto))}">${eqEsc(eqResumoCurto(p.permissoes, p.teto))}</td>
              <td class="dir" data-rotulo="Ações"><div class="eq-acoes">
                <button class="btn-icone btn-icone--sm" data-eq-editar-perfil="${p.id}" aria-label="Editar ${eqEsc(p.nome)}" title="Editar">${icone("editar", "ic--sm")}</button>
                <button class="btn-icone btn-icone--sm" data-eq-duplicar-perfil="${p.id}" aria-label="Duplicar ${eqEsc(p.nome)}" title="Duplicar">${icone("copiar", "ic--sm")}</button>
                <span class="eq-acoes__motivo" ${motivo ? `title="${eqEsc(motivo)}"` : ""}><button class="btn-icone btn-icone--sm btn-icone--perigo" data-eq-excluir-perfil="${p.id}" ${motivo ? `disabled title="${eqEsc(motivo)}"` : `title="Excluir"`} aria-label="Excluir ${eqEsc(p.nome)}">${icone("lixo", "ic--sm")}</button></span>
              </div></td>
            </tr>`;
          }).join("") || `<tr><td colspan="4" class="suave centro" style="padding:24px">Nenhum perfil.</td></tr>`}</tbody>
        </table>
      </div>
    </div>`;
}

/* "Ver valores dos pedidos" na janela do perfil (revisão do perfil Cozinha, 07/12):
   • marcar Pedidos ou Comandas num perfil que não tinha nenhuma das duas também marca "Ver valores dos pedidos" (o comum é
     ver os valores; a Cozinha é a exceção). Ela pode ser desmarcada depois;
   • com a Frente de caixa marcada, o aviso diz que ela fica sempre ligada (a Frente recebe: vê os valores, decisão do dono). */
const EQ_TELAS_DE_PEDIDOS = ["tela.pedidos", "tela.comandas"];
function eqValoresAoMarcar(antes, marcadas) {
  const tinha = EQ_TELAS_DE_PEDIDOS.some((k) => antes.has(k));
  if (!tinha && EQ_TELAS_DE_PEDIDOS.some((k) => marcadas.has(k))) marcadas.add("pedidos.valores");
}
const eqAvisoValores = (chave, marcadas) => (chave === "pedidos.valores" && marcadas.has("tela.frente") ? "Com a Frente de caixa, fica sempre ligado." : "");

/* Janela de um perfil: nome, a lista de marcar por grupo e o limite de desconto na linha de "Dar desconto ou acréscimo" */
function janelaPerfil(p = null, { duplicar = false } = {}) {
  const editar = !!p && !duplicar;
  const marcadas = new Set(p?.permissoes || []);
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.innerHTML = `
    <form class="folha eq-folha" style="--largura:740px" novalidate>
      <div class="folha__topo"><div class="pilha gap-0"><h2>${editar ? "Editar perfil" : duplicar ? "Duplicar perfil" : "Novo perfil"}</h2>${editar ? `<span class="pequeno suave">${eqEsc(p.nome)}</span>` : ""}</div>
        <span class="linha gap-8">${editar && p.sistema ? `<span class="tag tag--cinza" title="Perfil de quem entra como atendente. &quot;Ajustar a diferença do fechamento&quot; aqui também acerta a opção antiga da loja com o mesmo nome.">Do sistema</span>` : ""}<button type="button" class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></span></div>
      <div class="campo"><label for="eqPerfilNome">Nome</label><input class="input" id="eqPerfilNome" maxlength="40" value="${eqEsc(duplicar ? `Cópia de ${p.nome}`.slice(0, 40) : p?.nome || "")}" placeholder="Ex.: Caixa da noite"></div>
      <div class="eq-lista" data-eq-lista></div>
      <p class="form-erro" data-eq-erro hidden></p>
      <button class="btn btn--primario btn--bloco" type="submit">${icone("check", "ic--sm")} ${editar ? "Salvar perfil" : "Criar perfil"}</button>
    </form>`;
  document.body.appendChild(camada);
  const tetoAtual = () => $("#eqPerfilTeto", camada)?.value ?? (p?.teto != null ? String(p.teto).replace(".", ",") : "");
  const comDesconto = () => marcadas.has("pedidos.desconto");
  function desenharLista() {
    const teto = `<span class="eq-teto" data-eq-teto-campo ${comDesconto() ? "" : "hidden"}>até <input class="input num" id="eqPerfilTeto" inputmode="decimal" aria-label="Limite de desconto e acréscimo do perfil, em %" title="Obrigatório, de 0% a 100%. Para não limitar o desconto, informe 100%. O acréscimo vai até R$ 200,00." value="${eqEsc(tetoAtual())}">%<span class="obrigatorio">*</span></span>`;
    eqRedesenharLista($("[data-eq-lista]", camada), eqListaDeMarcar({ marcada: (k) => marcadas.has(k), teto, aviso: (k) => eqAvisoValores(k, marcadas) }));
  }
  desenharLista();
  const erro = (t) => { $("[data-eq-erro]", camada).textContent = t; $("[data-eq-erro]", camada).hidden = false; };
  camada.addEventListener("click", (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return camada.remove();
    const todos = e.target.closest("[data-eq-todos]");
    if (!todos) return;
    const antes = new Set(marcadas);
    for (const c of eq.catalogo.filter((x) => x.grupo === todos.dataset.eqTodos)) {
      if (todos.dataset.marcar === "true") marcadas.add(c.chave); else marcadas.delete(c.chave);
    }
    eqValoresAoMarcar(antes, marcadas);
    desenharLista();
  });
  camada.addEventListener("change", (e) => {
    $("[data-eq-erro]", camada).hidden = true;
    if (!e.target.matches("[data-eq-chave]")) return;
    const antes = new Set(marcadas);
    if (e.target.checked) marcadas.add(e.target.dataset.eqChave); else marcadas.delete(e.target.dataset.eqChave);
    eqValoresAoMarcar(antes, marcadas);
    desenharLista();
  });
  camada.addEventListener("input", () => { $("[data-eq-erro]", camada).hidden = true; });
  camada.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const nome = $("#eqPerfilNome", camada).value.trim();
    const permissoes = eq.catalogo.map((c) => c.chave).filter((k) => marcadas.has(k));
    if (nome.length < 2) return erro("O nome do perfil precisa ter de 2 a 40 letras.");
    if (!permissoes.some((k) => k.startsWith("tela."))) return erro("Escolha pelo menos uma tela para o perfil.");
    const t = $("#eqPerfilTeto", camada).value.trim();
    /* Decisão do dono de 07/12: com desconto, o limite é obrigatório (o servidor confere de novo) */
    if (comDesconto() && t === "") return erro("Informe o limite de desconto do perfil, de 0% a 100%. Para não limitar, informe 100%.");
    const corpo = { nome, permissoes, teto: comDesconto() && t !== "" ? t : null };
    try {
      if (editar) await Fomito.api("PUT", `/perfis/${p.id}`, corpo);
      else await Fomito.api("POST", "/perfis", corpo);
    } catch (err) { return erro(err.message); }
    camada.remove();
    toast(editar ? `Perfil ${nome} salvo` : `Perfil ${nome} criado`, "check");
    await Fomito.sincronizar().catch(() => {}); // o "Atendente" mexe no interruptor de Configurações › Caixa
    await carregarEquipe();
    desenharEquipe();
  });
}

/* ---------- Chips e busca da aba Pessoas (também para quem só vê a equipe) ---------- */
document.addEventListener("click", (e) => {
  const chip = e.target.closest?.("[data-eq-filtro]");
  if (chip && chip.closest('[data-secao="equipe"].secao')) mudarFiltroEq(chip.dataset.eqFiltro);
});
document.addEventListener("input", (e) => {
  if (e.target.id !== "buscaEquipe" || !e.target.closest('[data-secao="equipe"].secao')) return;
  eq.busca = e.target.value;
  redesenharEquipe();
});

/* ---------- Cliques da página ---------- */
document.addEventListener("click", async (e) => {
  /* Configurações › Caixa › "Fechamento e permissões" leva para Equipe › Perfis */
  if (e.target.closest?.("[data-ir-equipe-perfis]")) { eq.aba = "perfis"; return abrirSecao("equipe"); }
  if (!e.target.closest?.('[data-secao="equipe"].secao') || !souAdmin()) return;
  const aba = e.target.closest("[data-eq-aba]");
  if (aba) { eq.aba = aba.dataset.eqAba; return desenharEquipe(); }
  if (e.target.closest("[data-eq-nova-pessoa]")) return janelaPessoa();
  const ed = e.target.closest("[data-eq-editar-pessoa]");
  if (ed) return janelaPessoa((eq.pessoas || []).find((u) => u.usuario === ed.dataset.eqEditarPessoa));
  const rm = e.target.closest("[data-eq-remover]");
  if (rm) {
    if (!(await Fomito.confirmar("Excluir acesso?", `O usuário <b>${eqEsc(rm.dataset.eqRemover)}</b> é desconectado na hora e não consegue mais entrar.`, "Excluir acesso"))) return;
    try { await sessao.removerUsuario(rm.dataset.eqRemover); } catch (err) { return toast(err.message, "info"); }
    toast("Acesso excluído", "lixo");
    await carregarEquipe();
    return desenharEquipe();
  }
  if (e.target.closest("[data-eq-novo-perfil]")) return janelaPerfil();
  const ep = e.target.closest("[data-eq-editar-perfil]");
  if (ep) return janelaPerfil(eqPerfil(ep.dataset.eqEditarPerfil));
  const dp = e.target.closest("[data-eq-duplicar-perfil]");
  if (dp) return janelaPerfil(eqPerfil(dp.dataset.eqDuplicarPerfil), { duplicar: true });
  const xp = e.target.closest("[data-eq-excluir-perfil]");
  if (xp && !xp.disabled) {
    const p = eqPerfil(xp.dataset.eqExcluirPerfil);
    if (!p || !(await Fomito.confirmar("Excluir perfil?", `O perfil <b>${eqEsc(p.nome)}</b> será excluído.`, "Excluir perfil"))) return;
    try { await Fomito.api("DELETE", `/perfis/${p.id}`); } catch (err) { return toast(err.message, "info"); }
    toast(`Perfil ${p.nome} excluído`, "lixo");
    await carregarEquipe();
    desenharEquipe();
  }
});
