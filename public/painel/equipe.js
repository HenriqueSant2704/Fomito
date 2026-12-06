/* ==========================================================================
   FOMITO · EQUIPE: PESSOAS E PERFIS (Etapa 4, lote 6)
   --------------------------------------------------------------------------
   Só o administrador gere a Equipe e os Perfis (não é uma permissão que se delega).
   Quem tem "Ver a equipe" (tela.equipe) e não é administrador vê só a lista.

   Aba Pessoas: quem tem acesso e o tipo de acesso de cada um (Administrador, um perfil,
   Garçom ou Motoboy). Na pessoa de um perfil, "Ajustes só desta pessoa" (recolhido):
   cada permissão Como no perfil / Liberar / Bloquear e o limite de desconto só dela,
   com o resumo do que ela pode. API: GET/POST/PUT/DELETE /usuarios.

   Aba Perfis: os perfis com quantas pessoas têm cada um; criar, editar, duplicar e excluir
   (só sem ninguém; o "Atendente" do sistema não se exclui). As permissões vêm do catálogo
   (GET /perfis traz o catálogo e os grupos). API: GET/POST/PUT/DELETE /perfis.

   Carregado antes do painel.js (usa $, icone, toast, souAdmin, sessao, usuarioLogado e
   abrirSecao de lá, só dentro das funções).
   ========================================================================== */

const eq = { aba: "pessoas", pessoas: null, perfis: null, catalogo: [], grupos: {}, erro: "" };
const eqEsc = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const eqPct = (n) => `${Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
/* As iniciais vão para o HTML: escapadas (o nome é digitado pela loja) */
const eqIniciais = (nome) => eqEsc(String(nome || "?").split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase());
const EQ_TIPOS = { admin: "Administrador", garcom: "Garçom", motoboy: "Motoboy" };
const EQ_COR = { admin: "roxo", atendente: "amarelo", garcom: "laranja", motoboy: "verde" };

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
  else secao.innerHTML = `<p class="suave">Carregando a equipe…</p>`;
  carregarEquipe().then(() => { if (!secao.hidden) desenharEquipe(); });
}

/* "Ver a equipe" sem ser administrador: só a lista (nome, usuário e tipo) */
function equipeSoLeitura(secao) {
  const usuarios = sessao.usuarios();
  secao.innerHTML = `
    <div class="card painel-card">
      ${usuarios.map((u) => `
        <div class="membro">
          <span class="avatar">${eqIniciais(u.nome)}</span>
          <div class="membro__info"><span class="forte">${eqEsc(u.nome)}</span><span class="pequeno suave">Usuário: ${eqEsc(u.usuario)}</span></div>
          <span class="tag tag--${EQ_COR[u.perfil] || "cinza"}">${eqEsc(sessao.PERFIS[u.perfil]?.nome || u.perfil)}</span>
        </div>`).join("") || `<p class="suave">Nenhuma pessoa com acesso.</p>`}
    </div>`;
}

/* ---------- O que cada um pode (resumo) ---------- */
const eqNome = (chave) => eq.catalogo.find((p) => p.chave === chave)?.nome || chave;
const eqPerfil = (id) => (eq.perfis || []).find((p) => p.id === Number(id)) || null;
/** Permissões efetivas: (perfil ∪ liberadas) − bloqueadas, na ordem do catálogo (igual ao servidor) */
const eqEfetivas = (perfil, mais = [], menos = []) => eq.catalogo.map((p) => p.chave)
  .filter((k) => ((perfil?.permissoes || []).includes(k) || mais.includes(k)) && !menos.includes(k));
function eqResumoLista(chaves, teto) {
  if (!chaves.length) return `<span class="suave">Nenhuma permissão: a pessoa não vê nenhuma tela.</span>`;
  return Object.entries(eq.grupos).map(([g, nomeGrupo]) => {
    const doGrupo = eq.catalogo.filter((p) => p.grupo === g && chaves.includes(p.chave));
    if (!doGrupo.length) return "";
    return `<div class="eq-resumo__grupo"><span class="pequeno forte">${eqEsc(nomeGrupo)}</span><span class="pequeno">${doGrupo.map((p) => eqEsc(p.chave === "pedidos.desconto" ? `${p.nome.replace(/ \(.*\)$/, "")}${teto != null ? ` (até ${eqPct(teto)})` : " (sem limite)"}` : p.nome)).join(" · ")}</span></div>`;
  }).join("");
}
const eqResumoCurto = (chaves, teto) => {
  const telas = chaves.filter((k) => k.startsWith("tela.")).length;
  const acoes = chaves.length - telas;
  return [`${telas} ${telas === 1 ? "tela" : "telas"}`, acoes ? `${acoes} ${acoes === 1 ? "ação" : "ações"}` : "", chaves.includes("pedidos.desconto") ? (teto != null ? `desconto até ${eqPct(teto)}` : "desconto sem limite") : ""].filter(Boolean).join(" · ");
};

function desenharEquipe() {
  const secao = $('[data-secao="equipe"].secao');
  const abas = [["pessoas", "equipe", "Pessoas"], ["perfis", "cadeado", "Perfis"]];
  secao.innerHTML = `
    <nav class="abas" role="tablist">${abas.map(([id, ic, nome]) => `<button type="button" class="aba ${eq.aba === id ? "ativo" : ""}" role="tab" aria-selected="${eq.aba === id}" data-eq-aba="${id}">${icone(ic, "ic--sm")}${nome}</button>`).join("")}</nav>
    ${eq.erro ? `<p class="form-erro">${eqEsc(eq.erro)}</p>` : ""}
    ${eq.aba === "perfis" ? abaPerfis() : abaPessoas()}`;
}

/* ---------- Aba Pessoas ---------- */
function tagDaPessoa(u) {
  if (u.perfil !== "atendente") return `<span class="tag tag--${EQ_COR[u.perfil]}">${EQ_TIPOS[u.perfil]}</span>`;
  return u.perfilNome ? `<span class="tag tag--amarelo">${eqEsc(u.perfilNome)}</span>` : `<span class="tag tag--vermelho">Sem perfil</span>`;
}
function abaPessoas() {
  const pessoas = eq.pessoas || [];
  return `
    <div class="pagina-acoes"><button class="btn btn--primario btn--sm" data-eq-nova-pessoa>${icone("mais", "ic--sm")} Novo acesso</button></div>
    <div class="card painel-card">
      ${pessoas.map((u) => {
        const ajustes = (u.mais || []).length + (u.menos || []).length + (u.tetoProprio != null ? 1 : 0);
        const sub = u.perfil === "atendente" ? `${eqResumoCurto(u.permissoes || [], u.teto)}${ajustes ? " · com ajustes só desta pessoa" : ""}` : u.perfil === "admin" ? "Tudo, inclusive a Equipe e os Perfis" : u.perfil === "garcom" ? "App do garçom" : "App do motoboy";
        return `
        <div class="membro">
          <span class="avatar">${eqIniciais(u.nome)}</span>
          <div class="membro__info"><span class="forte">${eqEsc(u.nome)}${u.usuario === usuarioLogado.usuario ? ` <span class="pequeno fraco">(você)</span>` : ""}</span><span class="pequeno suave">${eqEsc(u.usuario)} · ${eqEsc(sub)}</span></div>
          ${tagDaPessoa(u)}
          <span class="membro__acoes">
            <button class="btn-icone" data-eq-editar-pessoa="${eqEsc(u.usuario)}" aria-label="Editar ${eqEsc(u.nome)}" title="Editar">${icone("editar", "ic--sm")}</button>
            ${u.perfil !== "admin" ? `<button class="btn-icone" data-eq-remover="${eqEsc(u.usuario)}" aria-label="Remover ${eqEsc(u.nome)}" title="Remover acesso">${icone("lixo", "ic--sm")}</button>` : ""}
          </span>
        </div>`;
      }).join("") || `<p class="suave">Nenhuma pessoa com acesso.</p>`}
    </div>`;
}

/* Janela de uma pessoa (nova ou editar): dados, tipo de acesso e, num perfil, os ajustes só dela */
function janelaPessoa(u = null) {
  const euMesmo = !!u && u.usuario === usuarioLogado.usuario;
  const sistema = (eq.perfis || []).find((p) => p.sistema === "atendente");
  const st = {
    tipo: !u ? (sistema ? `p:${sistema.id}` : "garcom") : u.perfil === "atendente" ? (u.perfilId ? `p:${u.perfilId}` : "") : u.perfil,
    ajuste: Object.fromEntries([...(u?.mais || []).map((k) => [k, "mais"]), ...(u?.menos || []).map((k) => [k, "menos"])]),
  };
  const opcaoTipo = (v, nome) => `<option value="${v}" ${st.tipo === v ? "selected" : ""}>${eqEsc(nome)}</option>`;
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.innerHTML = `
    <form class="folha eq-folha" style="--largura:620px" novalidate>
      <div class="folha__topo"><h2>${u ? `Editar acesso · ${eqEsc(u.nome)}` : "Novo acesso"}</h2><button type="button" class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
      <div class="form-grade">
        <div class="campo"><label for="eqNome">Nome</label><input class="input" id="eqNome" maxlength="60" value="${eqEsc(u?.nome || "")}" placeholder="Ex.: Paula Souza"></div>
        <div class="campo"><label for="eqUsuario">Usuário (para entrar)</label><input class="input" id="eqUsuario" maxlength="30" autocomplete="off" value="${eqEsc(u?.usuario || "")}" placeholder="Ex.: paula"></div>
      </div>
      <div class="form-grade">
        <div class="campo"><label for="eqSenha">${u ? `Senha nova <span class="fraco">(em branco: mantém)</span>` : "Senha"}</label><input class="input" id="eqSenha" type="password" autocomplete="new-password" placeholder="Mínimo 4 caracteres"></div>
        <div class="campo"><label for="eqTipo">Tipo de acesso</label>
          <select class="input" id="eqTipo" ${euMesmo ? "disabled" : ""}>
            ${opcaoTipo("admin", "Administrador")}
            <optgroup label="Painel, pelo perfil">${(eq.perfis || []).map((p) => opcaoTipo(`p:${p.id}`, p.nome)).join("")}</optgroup>
            ${opcaoTipo("garcom", "Garçom")}${opcaoTipo("motoboy", "Motoboy")}
          </select></div>
      </div>
      ${euMesmo ? `<p class="pequeno fraco">Você não pode mudar o seu próprio tipo de acesso.</p>` : ""}
      <div data-eq-ajustes></div>
      <div class="eq-resumo" data-eq-resumo></div>
      <p class="form-erro" data-eq-erro hidden></p>
      <button class="btn btn--primario btn--bloco" type="submit">${icone("check", "ic--sm")} ${u ? "Salvar" : "Criar acesso"}</button>
    </form>`;
  document.body.appendChild(camada);
  const perfilEscolhido = () => (st.tipo.startsWith("p:") ? eqPerfil(st.tipo.slice(2)) : null);
  const tetoCampo = () => $("#eqTeto", camada)?.value.trim() ?? (u?.tetoProprio != null ? String(u.tetoProprio).replace(".", ",") : "");
  const listas = () => ({ mais: Object.keys(st.ajuste).filter((k) => st.ajuste[k] === "mais"), menos: Object.keys(st.ajuste).filter((k) => st.ajuste[k] === "menos") });
  /* Revisão de 07/12 (P1): desconto liberado só para a pessoa (o perfil não tem) pede o limite só dela, de 0% a 100% */
  const tetoObrigatorio = () => { const p = perfilEscolhido(); return !!p && !p.permissoes.includes("pedidos.desconto") && st.ajuste["pedidos.desconto"] === "mais"; };
  const dicaTeto = () => { const p = perfilEscolhido(); return tetoObrigatorio() ? "Obrigatório, de 0% a 100%: o perfil não dá desconto. Em branco, a pessoa fica com 0% (dá acréscimo, mas não desconto). Para não limitar, informe 100%." : `Em branco: o limite do perfil${p?.teto != null ? ` (${eqPct(p.teto)})` : ""}. De 0% a 100%.`; };
  function desenharAjustes() {
    const p = perfilEscolhido();
    const lugar = $("[data-eq-ajustes]", camada);
    if (!p) { lugar.innerHTML = ""; return; }
    const tem = Object.keys(st.ajuste).length || u?.tetoProprio != null;
    const linha = (c) => {
      const v = st.ajuste[c.chave] || "perfil";
      const noPerfil = p.permissoes.includes(c.chave);
      const bt = (valor, texto) => `<button type="button" class="filtro ${v === valor ? "ativo" : ""}" aria-pressed="${v === valor}" data-eq-ajuste="${c.chave}" data-valor="${valor}">${texto}</button>`;
      return `<div class="eq-ajuste"><span class="pequeno">${eqEsc(c.nome)} <span class="fraco">${noPerfil ? "· no perfil" : ""}</span></span><div class="filtros">${bt("perfil", "Como no perfil")}${bt("mais", "Liberar")}${bt("menos", "Bloquear")}</div></div>`;
    };
    lugar.innerHTML = `
      <details class="eq-ajustes" ${tem ? "open" : ""}>
        <summary class="forte">Ajustes só desta pessoa</summary>
        ${Object.entries(eq.grupos).map(([g, nome]) => `<div class="eq-grupo"><span class="rotulo-campo">${eqEsc(nome)}</span>${eq.catalogo.filter((c) => c.grupo === g).map(linha).join("")}</div>`).join("")}
        <div class="campo eq-teto"><label for="eqTeto">Desconto e acréscimo: até <span class="fraco">(limite só desta pessoa)</span></label>
          <div class="linha" style="gap:8px"><input class="input num" id="eqTeto" inputmode="decimal" style="max-width:110px" value="${eqEsc(tetoCampo())}" placeholder="${p.teto != null ? String(p.teto).replace(".", ",") : "—"}"><span>%</span></div>
          <span class="pequeno fraco" data-eq-teto-dica>${eqEsc(dicaTeto())}</span></div>
      </details>`;
  }
  function desenharResumo() {
    const lugar = $("[data-eq-resumo]", camada);
    if (st.tipo === "admin") { lugar.innerHTML = `<span class="pequeno forte">O que a pessoa pode</span><span class="pequeno">Tudo, inclusive a Equipe e os Perfis.</span>`; return; }
    if (st.tipo === "garcom") { lugar.innerHTML = `<span class="pequeno forte">O que a pessoa pode</span><span class="pequeno">As comandas das mesas, no app do garçom (sem desconto).</span>`; return; }
    if (st.tipo === "motoboy") { lugar.innerHTML = `<span class="pequeno forte">O que a pessoa pode</span><span class="pequeno">As entregas, no app do motoboy (sem desconto).</span>`; return; }
    const p = perfilEscolhido();
    if (!p) { lugar.innerHTML = `<span class="pequeno">Escolha o perfil desta pessoa.</span>`; return; }
    const { mais, menos } = listas();
    const t = tetoCampo();
    const teto = t !== "" ? Fomito.valor(t) : tetoObrigatorio() ? 0 : p.teto; // 0% vale; liberado só para ela e sem limite: 0 (07/12)
    const dica = $("[data-eq-teto-dica]", camada);
    if (dica) dica.textContent = dicaTeto();
    lugar.innerHTML = `<span class="pequeno forte">O que a pessoa pode</span>${eqResumoLista(eqEfetivas(p, mais, menos), teto)}`;
  }
  desenharAjustes();
  desenharResumo();
  const erro = (t) => { $("[data-eq-erro]", camada).textContent = t; $("[data-eq-erro]", camada).hidden = false; };
  camada.addEventListener("click", (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return camada.remove();
    const b = e.target.closest("[data-eq-ajuste]");
    if (!b) return;
    if (b.dataset.valor === "perfil") delete st.ajuste[b.dataset.eqAjuste];
    else st.ajuste[b.dataset.eqAjuste] = b.dataset.valor;
    b.parentElement.querySelectorAll("[data-eq-ajuste]").forEach((x) => { x.classList.toggle("ativo", x === b); x.setAttribute("aria-pressed", String(x === b)); });
    desenharResumo();
  });
  camada.addEventListener("change", (e) => { if (e.target.id === "eqTipo") { st.tipo = e.target.value; desenharAjustes(); desenharResumo(); } });
  camada.addEventListener("input", (e) => { if (e.target.id === "eqTeto") desenharResumo(); $("[data-eq-erro]", camada).hidden = true; });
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
      const { mais, menos } = listas();
      const t = tetoCampo();
      if (tetoObrigatorio() && t === "") return erro("Informe o limite de desconto só desta pessoa, de 0% a 100%: o perfil dela não dá desconto. Para não limitar, informe 100%.");
      Object.assign(corpo, { perfil: "atendente", perfilId: Number(st.tipo.slice(2)), mais, menos, teto: t === "" ? null : t });
    } else corpo.perfil = st.tipo;
    try {
      if (u) await Fomito.acao("PUT", `/usuarios/${encodeURIComponent(u.usuario)}`, corpo);
      else await Fomito.acao("POST", "/usuarios", corpo);
    } catch (err) { return erro(err.message); }
    camada.remove();
    if (euMesmo) { usuarioLogado.nome = nome; usuarioLogado.usuario = usuario; $("#avatar").textContent = String(nome).split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase(); }
    toast(u ? `${eqEsc(nome)} atualizado` : `Acesso criado para ${eqEsc(nome)}. Usuário: ${eqEsc(usuario)}`, "equipe"); // o toast monta HTML
    await carregarEquipe();
    desenharEquipe();
  });
}

/* ---------- Aba Perfis ---------- */
function abaPerfis() {
  const perfis = eq.perfis || [];
  return `
    <div class="pagina-acoes"><button class="btn btn--primario btn--sm" data-eq-novo-perfil>${icone("mais", "ic--sm")} Novo perfil</button></div>
    <div class="card painel-card">
      <div class="tabela-rolagem">
        <table class="tabela">
          <thead><tr><th>Perfil</th><th>Pessoas</th><th>O que pode</th><th class="dir">Ações</th></tr></thead>
          <tbody>${perfis.map((p) => {
            const motivo = p.sistema ? "O perfil do sistema não se exclui (pode ser editado)" : p.pessoas ? "Troque o perfil das pessoas antes de excluir" : "";
            return `
            <tr>
              <td><b>${eqEsc(p.nome)}</b>${p.sistema ? ` <span class="tag tag--cinza">Do sistema</span>` : ""}</td>
              <td class="num">${p.pessoas}</td>
              <td class="pequeno">${eqEsc(eqResumoCurto(p.permissoes, p.teto))}</td>
              <td class="dir"><div class="caixas-acoes">
                <button class="btn btn--contorno btn--sm" data-eq-editar-perfil="${p.id}">${icone("editar", "ic--sm")} Editar</button>
                <button class="btn btn--contorno btn--sm" data-eq-duplicar-perfil="${p.id}">Duplicar</button>
                <button class="btn btn--contorno btn--sm" data-eq-excluir-perfil="${p.id}" ${motivo ? `disabled title="${eqEsc(motivo)}"` : ""} style="color:var(--vermelho-escuro)">${icone("lixo", "ic--sm")} Excluir</button>
              </div></td>
            </tr>`;
          }).join("") || `<tr><td colspan="4" class="suave">Nenhum perfil.</td></tr>`}</tbody>
        </table>
      </div>
    </div>`;
}

/* Janela de um perfil: nome, as permissões por grupo e o limite de desconto (com "Dar desconto ou acréscimo") */
function janelaPerfil(p = null, { duplicar = false } = {}) {
  const editar = !!p && !duplicar;
  const marcadas = new Set(p?.permissoes || []);
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.innerHTML = `
    <form class="folha eq-folha" style="--largura:680px" novalidate>
      <div class="folha__topo"><h2>${editar ? `Editar perfil · ${eqEsc(p.nome)}` : duplicar ? "Duplicar perfil" : "Novo perfil"}</h2><button type="button" class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
      <div class="campo"><label for="eqPerfilNome">Nome</label><input class="input" id="eqPerfilNome" maxlength="40" value="${eqEsc(duplicar ? `Cópia de ${p.nome}`.slice(0, 40) : p?.nome || "")}" placeholder="Ex.: Caixa da noite"></div>
      ${editar && p.sistema ? `<p class="pequeno fraco">Perfil de quem entra como atendente. "Ajustar a diferença do fechamento" aqui também muda a opção de Configurações › Caixa.</p>` : ""}
      ${Object.entries(eq.grupos).map(([g, nome]) => `
        <fieldset class="eq-grupo eq-grupo--caixas">
          <legend class="rotulo-campo">${eqEsc(nome)}</legend>
          <div class="eq-checks">${eq.catalogo.filter((c) => c.grupo === g).map((c) => `<label class="check-linha eq-check"><input type="checkbox" data-eq-chave="${c.chave}" ${marcadas.has(c.chave) ? "checked" : ""}> ${eqEsc(c.nome)}</label>`).join("")}</div>
          ${g === "pedidos" ? `<div class="campo eq-teto" data-eq-teto-campo><label for="eqPerfilTeto">Desconto e acréscimo: até <span class="obrigatorio">*</span></label>
            <div class="linha" style="gap:8px"><input class="input num" id="eqPerfilTeto" inputmode="decimal" style="max-width:110px" value="${p?.teto != null ? String(p.teto).replace(".", ",") : ""}"><span>%</span></div>
            <span class="pequeno fraco">Obrigatório, de 0% a 100%. Para não limitar o desconto, informe 100%. O acréscimo vai até R$ 200,00.</span></div>` : ""}
        </fieldset>`).join("")}
      <p class="form-erro" data-eq-erro hidden></p>
      <button class="btn btn--primario btn--bloco" type="submit">${icone("check", "ic--sm")} ${editar ? "Salvar perfil" : "Criar perfil"}</button>
    </form>`;
  document.body.appendChild(camada);
  const comDesconto = () => $('[data-eq-chave="pedidos.desconto"]', camada).checked;
  const acertarTeto = () => { $("[data-eq-teto-campo]", camada).hidden = !comDesconto(); };
  acertarTeto();
  const erro = (t) => { $("[data-eq-erro]", camada).textContent = t; $("[data-eq-erro]", camada).hidden = false; };
  camada.addEventListener("click", (e) => { if (e.target === camada || e.target.closest("[data-fechar]")) camada.remove(); });
  camada.addEventListener("change", (e) => { if (e.target.matches("[data-eq-chave]")) acertarTeto(); $("[data-eq-erro]", camada).hidden = true; });
  camada.querySelector("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const nome = $("#eqPerfilNome", camada).value.trim();
    const permissoes = [...camada.querySelectorAll("[data-eq-chave]:checked")].map((i) => i.dataset.eqChave);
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
    toast(editar ? `Perfil ${eqEsc(nome)} salvo` : `Perfil ${eqEsc(nome)} criado`, "check");
    await Fomito.sincronizar().catch(() => {}); // o "Atendente" mexe no interruptor de Configurações › Caixa
    await carregarEquipe();
    desenharEquipe();
  });
}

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
    if (!(await Fomito.confirmar("Remover acesso?", `O usuário <b>${eqEsc(rm.dataset.eqRemover)}</b> é desconectado na hora e não consegue mais entrar.`, "Remover acesso"))) return;
    try { await sessao.removerUsuario(rm.dataset.eqRemover); } catch (err) { return toast(eqEsc(err.message), "info"); }
    toast("Acesso removido", "lixo");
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
    try { await Fomito.api("DELETE", `/perfis/${p.id}`); } catch (err) { return toast(eqEsc(err.message), "info"); }
    toast(`Perfil ${eqEsc(p.nome)} excluído`, "lixo");
    await carregarEquipe();
    desenharEquipe();
  }
});
