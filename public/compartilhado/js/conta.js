/* ==========================================================================
   FOMITO · MINHA CONTA (menu do usuário)
   --------------------------------------------------------------------------
   O menu que abre no avatar (painel e garçom) ou no botão "Minha conta" (motoboy):
     - Alterar minha senha  → POST /api/conta/senha (os outros aparelhos saem; este continua)
     - Sair de todos os aparelhos → POST /api/conta/sair-de-todos (este aparelho sai também)
     - Atalhos da tela (ex.: Equipe e Configurações para o administrador no painel)
     - Ajuda e suporte → GET /api/conta/ajuda (contato do suporte e versão do sistema)
     - Sair
   Cada tela liga o menu ao seu botão: Fomito.conta.ligarMenu(botao, { atalhos }).
   Depende de utils.js (Fomito.esc, Fomito.toast, Fomito.confirmar) e sessao.js.
   ========================================================================== */

window.Fomito = window.Fomito || {};

(() => {
  const esc = (t) => Fomito.esc(t);
  const icone = (nome, classe) => Fomito.icone(nome, classe);
  const iniciais = (nome) => String(nome || "").trim().split(/\s+/).map((p) => p[0] || "").slice(0, 2).join("").toUpperCase();

  /* Janela simples no estilo do sistema: Esc e toque fora fecham; o foco volta para onde estava */
  function janela(html, largura = 420) {
    const antes = document.activeElement;
    const camada = document.createElement("div");
    camada.className = "sobreposicao sobreposicao--centro";
    camada.innerHTML = html;
    const folha = camada.firstElementChild;
    folha.style.setProperty("--largura", `${largura}px`);
    folha.setAttribute("role", "dialog");
    folha.setAttribute("aria-modal", "true");
    const titulo = folha.querySelector("h2");
    if (titulo) { titulo.id = `janela-${Date.now()}`; folha.setAttribute("aria-labelledby", titulo.id); }
    const tecla = (e) => {
      if (e.key === "Escape") { e.stopPropagation(); fechar(); }
      else Fomito.prenderFoco(e, folha);
    };
    function fechar() {
      document.removeEventListener("keydown", tecla, true);
      camada.remove();
      if (antes && document.contains(antes)) antes.focus();
    }
    document.addEventListener("keydown", tecla, true);
    camada.addEventListener("click", (e) => { if (e.target === camada || e.target.closest("[data-fechar]")) fechar(); });
    document.body.appendChild(camada);
    return { camada, fechar };
  }

  const campoSenha = (id, rotulo, autocomplete, placeholder = "") => `
    <div class="campo">
      <label for="${id}">${rotulo}</label>
      <div class="campo-senha"><input class="input" id="${id}" type="password" autocomplete="${autocomplete}" maxlength="72" placeholder="${placeholder}"><button type="button" class="link pequeno" data-ver-senha="${id}" aria-pressed="false" aria-label="Mostrar ${rotulo.toLowerCase()}">Mostrar</button></div>
    </div>`;

  /* ---------- Alterar minha senha ---------- */
  function alterarSenha() {
    const { camada, fechar } = janela(`
      <form class="folha dialogo__folha" novalidate>
        <div class="folha__topo"><h2>Alterar minha senha</h2><button type="button" class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
        <p class="suave dialogo__texto">Ao alterar a senha, os outros aparelhos conectados com o seu usuário serão desconectados. Este aparelho continua conectado.</p>
        ${campoSenha("contaAtual", "Senha atual", "current-password")}
        ${campoSenha("contaNova", "Nova senha", "new-password", "Mínimo de 4 caracteres")}
        ${campoSenha("contaConfirma", "Confirmar nova senha", "new-password")}
        <p class="form-erro" role="alert" hidden></p>
        <div class="dialogo__acoes">
          <button type="button" class="btn btn--contorno" data-fechar>Cancelar</button>
          <button type="submit" class="btn btn--primario">Alterar senha</button>
        </div>
      </form>`);
    const form = camada.querySelector("form");
    const valor = (id) => camada.querySelector(`#${id}`).value;
    const erro = form.querySelector(".form-erro");
    const mostrarErro = (texto, campo) => { erro.textContent = texto; erro.hidden = false; if (campo) camada.querySelector(`#${campo}`).focus(); };
    camada.addEventListener("click", (e) => {
      const ver = e.target.closest("[data-ver-senha]");
      if (!ver) return;
      const i = camada.querySelector(`#${ver.dataset.verSenha}`);
      const mostrar = i.type === "password";
      i.type = mostrar ? "text" : "password";
      ver.textContent = mostrar ? "Ocultar" : "Mostrar";
      ver.setAttribute("aria-pressed", String(mostrar));
    });
    form.addEventListener("input", () => { erro.hidden = true; });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const atual = valor("contaAtual");
      const nova = valor("contaNova");
      if (!atual) return mostrarErro("Informe a senha atual.", "contaAtual");
      if (nova.length < 4) return mostrarErro("A nova senha precisa ter pelo menos 4 caracteres.", "contaNova");
      if (nova !== valor("contaConfirma")) return mostrarErro("A confirmação não confere com a nova senha. Digite a mesma senha nos dois campos.", "contaConfirma");
      if (nova === atual) return mostrarErro("A nova senha precisa ser diferente da atual.", "contaNova");
      try {
        await Fomito.api("POST", "/conta/senha", { atual, nova });
      } catch (err) {
        return mostrarErro(err.message, /senha atual/i.test(err.message) ? "contaAtual" : null);
      }
      fechar();
      Fomito.toast("Senha alterada. Os outros aparelhos foram desconectados.", "cadeado");
    });
    camada.querySelector("#contaAtual").focus();
  }

  /* ---------- Sair de todos os aparelhos ---------- */
  async function sairDeTodos() {
    const ok = await Fomito.confirmar("Sair de todos os aparelhos?",
      "Você sairá deste e de todos os outros aparelhos. Para voltar, será necessário entrar novamente com usuário e senha.",
      "Sair de todos os aparelhos");
    if (!ok) return;
    await Fomito.api("POST", "/conta/sair-de-todos");
    Fomito.sessao.sair(); // o mesmo destino do "Sair"
  }

  /* ---------- Ajuda e suporte ---------- */
  async function ajuda() {
    const info = await Fomito.api("GET", "/conta/ajuda");
    const sup = info.suporte || {};
    const { camada } = janela(`
      <div class="folha dialogo__folha">
        <div class="folha__topo"><h2>Ajuda e suporte</h2><button type="button" class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
        <p class="suave dialogo__texto">Em caso de dúvida ou de problema no sistema, entre em contato com o suporte pelo WhatsApp.</p>
        ${sup.link ? `
          <div class="conta-suporte">
            <span class="conta-suporte__icone">${icone("whatsapp")}</span>
            <span class="pilha" style="gap:1px"><b>${esc(sup.nome || "Suporte")}</b><span class="suave pequeno">${esc(sup.whatsapp)}</span></span>
          </div>
          <a class="btn btn--primario btn--bloco" href="${esc(sup.link)}" target="_blank" rel="noopener">${icone("whatsapp", "ic--sm")} Falar com o suporte no WhatsApp</a>`
        : `<p class="aviso">${icone("info", "ic--sm")}<span>O contato do suporte não está configurado.</span></p>`}
        <p class="pequeno fraco">Versão do sistema: ${esc(info.versao || "")}</p>
      </div>`);
    (camada.querySelector("a.btn") || camada.querySelector("[data-fechar]")).focus();
  }

  /* ---------- Menu suspenso ----------
     atalhos: [{ id, rotulo, icone, acao, visivel }] (opcional), aparecem entre a conta e "Ajuda e suporte".
       visivel (opcional): função conferida a cada vez que o menu abre (Etapa 4: as permissões mudam sem novo login) */
  function ligarMenu(botao, { atalhos = [] } = {}) {
    if (!botao) return;
    const idMenu = "contaMenu";
    botao.setAttribute("aria-haspopup", "menu");
    botao.setAttribute("aria-expanded", "false");
    let menu = null;
    let larguraAoAbrir = 0;

    const acoes = {
      senha: alterarSenha,
      todos: sairDeTodos,
      ajuda,
      sair: () => Fomito.sessao.sair(),
      ...Object.fromEntries(atalhos.map((a) => [a.id, a.acao])),
    };
    const item = (id, rotulo, ic, classe = "") =>
      `<button type="button" class="conta-menu__item ${classe}" role="menuitem" tabindex="-1" data-conta="${id}">${icone(ic, "ic--sm")}<span>${rotulo}</span></button>`;
    const itens = () => [...menu.querySelectorAll("[role=menuitem]")];

    function fechar(devolverFoco = false) {
      if (!menu) return;
      menu.remove();
      menu = null;
      botao.setAttribute("aria-expanded", "false");
      botao.removeAttribute("aria-controls"); // só aponta para o menu enquanto ele existe
      document.removeEventListener("pointerdown", foraDoMenu, true);
      document.removeEventListener("keydown", tecla, true);
      window.removeEventListener("resize", fecharSemFoco);
      if (devolverFoco) botao.focus();
    }
    /* Girou a tela ou mudou a largura da janela: fecha (o menu ficaria fora do lugar). No celular, a barra do
       navegador que some ao rolar também dispara "resize", mas só muda a altura: aí o menu continua aberto. */
    const fecharSemFoco = () => { if (window.innerWidth !== larguraAoAbrir) fechar(false); };
    const foraDoMenu = (e) => { if (menu && !menu.contains(e.target) && !botao.contains(e.target)) fechar(false); };
    /* Esc fecha de qualquer lugar (mesmo com o foco fora do menu) e devolve o foco ao botão */
    const tecla = (e) => { if (e.key === "Escape" && menu) { e.preventDefault(); e.stopPropagation(); fechar(true); } };

    function abrir(focarUltimo = false) {
      const s = Fomito.sessao.atual() || {};
      /* Etapa 4: o perfil do atendente (ex.: Caixa, Gerente) no lugar de "Atendente" */
      const perfil = (s.perfil === "atendente" && s.perfilNome) || Fomito.sessao.PERFIS[s.perfil]?.nome || "";
      const visiveis = atalhos.filter((a) => !a.visivel || a.visivel());
      menu = document.createElement("div");
      menu.id = idMenu;
      menu.className = "conta-menu";
      menu.setAttribute("role", "menu");
      menu.setAttribute("aria-label", "Minha conta");
      menu.innerHTML = `
        <div class="conta-menu__topo" role="none">
          <span class="conta-menu__avatar" aria-hidden="true">${esc(iniciais(s.nome))}</span>
          <span class="conta-menu__quem"><b>${esc(s.nome)}</b><span>${esc(perfil)}${s.usuario ? ` · ${esc(s.usuario)}` : ""}</span></span>
        </div>
        <div class="conta-menu__grupo" role="none">
          ${item("senha", "Alterar minha senha", "cadeado")}
          ${item("todos", "Sair de todos os aparelhos", "sair")}
        </div>
        ${visiveis.length ? `<div class="conta-menu__grupo" role="none">${visiveis.map((a) => item(a.id, esc(a.rotulo), a.icone)).join("")}</div>` : ""}
        <div class="conta-menu__grupo" role="none">${item("ajuda", "Ajuda e suporte", "info")}</div>
        <div class="conta-menu__grupo" role="none">${item("sair", "Sair", "sair", "conta-menu__item--sair")}</div>`;
      const r = botao.getBoundingClientRect();
      larguraAoAbrir = window.innerWidth;
      menu.style.top = `${r.bottom + 8}px`;
      menu.style.right = `${Math.max(12, window.innerWidth - r.right)}px`;
      document.body.appendChild(menu);
      botao.setAttribute("aria-expanded", "true");
      botao.setAttribute("aria-controls", idMenu);
      document.addEventListener("pointerdown", foraDoMenu, true);
      document.addEventListener("keydown", tecla, true);
      window.addEventListener("resize", fecharSemFoco);

      menu.addEventListener("click", (e) => {
        const b = e.target.closest("[data-conta]");
        if (!b) return;
        fechar(false);
        acoes[b.dataset.conta]?.();
      });
      menu.addEventListener("keydown", (e) => {
        const lista = itens();
        const i = lista.indexOf(document.activeElement);
        if (e.key === "ArrowDown") { e.preventDefault(); lista[(i + 1) % lista.length].focus(); }
        else if (e.key === "ArrowUp") { e.preventDefault(); lista[(i - 1 + lista.length) % lista.length].focus(); }
        else if (e.key === "Home") { e.preventDefault(); lista[0].focus(); }
        else if (e.key === "End") { e.preventDefault(); lista.at(-1).focus(); }
        else if (e.key === "Tab") fechar(true);
      });
      const lista = itens();
      (focarUltimo ? lista.at(-1) : lista[0]).focus();
    }

    /* Sem stopPropagation: o clique chega ao documento e fecha o painel de avisos, se estiver aberto */
    botao.addEventListener("click", () => { if (menu) fechar(true); else abrir(); });
    botao.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (!menu) abrir(e.key === "ArrowUp"); }
    });
  }

  Fomito.conta = { alterarSenha, sairDeTodos, ajuda, ligarMenu };
})();
