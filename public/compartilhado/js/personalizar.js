/* ==========================================================================
   FOMITO · PERSONALIZAR ITEM (quem LANÇA o pedido: painel e garçom)
   --------------------------------------------------------------------------
   A mesma escolha que o cliente faz no cardápio, numa janela só:
     • quantidade;
     • tirar ingrediente (toque risca: "sem cebola");
     • tamanho, quando o produto tem (ex.: suco 300 ml / 1 litro: obrigatório, cada um com o seu preço);
     • escolha incluída no preço, quando o produto tem (ex.: o espeto da jantinha: obrigatória);
     • adicionais da categoria, com o preço e a QUANTIDADE de cada (− / +: 2 ovos, 3 hambúrgueres);
     • observação (escrever "sem cebola" também risca, igual ao cliente).

   O pedido sendo lançado vira uma lista de LINHAS, como a sacola do cliente:
     { id, qtd, extras: [ids dos adicionais, 1 vez por unidade: ["ovo","ovo"] = 2 ovos], sem: [ingredientes tirados], obs, escolha?: id do incluso, tam?: id do tamanho }
   O mesmo lanche pode aparecer em duas linhas (ex.: 1 normal e 1 sem cebola).
   Preço e "SEM ..." da cozinha quem confirma é o servidor (regras.js).
   ========================================================================== */

window.Fomito = window.Fomito || {};

(() => {
  const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const ordenada = (l) => [...(l || [])].sort().join(",");

  /* ---------- Linhas do pedido ---------- */
  /** Linhas iguais (mesmo produto, adicionais, ingredientes tirados e observação) viram uma só */
  const chave = (l) => `${l.id}|${ordenada(l.extras)}|${ordenada(l.sem)}|${String(l.obs || "").trim()}|${l.escolha || ""}|${l.tam || ""}`;
  /** Sem nenhuma mudança: é o "Adicionar" rápido */
  const simples = (l) => !(l.extras || []).length && !(l.sem || []).length && !String(l.obs || "").trim() && !l.escolha;
  /** Produto com escolha obrigatória (ex.: jantinha + 1 espeto): o "Adicionar" rápido abre a janela */
  const precisaEscolher = (p) => Fomito.temEscolha(p) || Fomito.escolheTamanho(p); // ou o tamanho (ex.: suco 300 ml / 1 litro)
  /** Preço de UMA unidade: produto + adicionais escolhidos */
  const unitario = (l) => {
    const p = Fomito.produto(l.id);
    return Fomito.precoBase(p, l.tam) + Fomito.somaAdicionais(p, l.extras); // cada adicional vezes a quantidade dele
  };
  const preco = (l) => unitario(l) * l.qtd;

  /** Põe a linha na lista: se já existe uma igual, soma a quantidade */
  function juntar(linhas, nova) {
    const igual = linhas.find((l) => chave(l) === chave(nova));
    if (igual) igual.qtd = Math.min(99, igual.qtd + nova.qtd);
    else linhas.push({ id: nova.id, qtd: nova.qtd, extras: [...(nova.extras || [])], sem: [...(nova.sem || [])], obs: String(nova.obs || "").trim(), ...(nova.escolha ? { escolha: nova.escolha } : {}), ...(nova.tam ? { tam: nova.tam } : {}) });
    return linhas;
  }

  /** Muda a quantidade (passo +1/−1); com 0 a linha sai da lista */
  function mudarQtd(linhas, i, passo) {
    const l = linhas[i];
    if (!l) return linhas;
    l.qtd = Math.min(99, l.qtd + passo);
    if (l.qtd <= 0) linhas.splice(i, 1);
    return linhas;
  }

  /** Para mandar ao servidor (pedido do painel e comanda da mesa).
   *  Na tela, cada "Adicionar" é um item separado; aqui os itens IGUAIS (mesma personalização)
   *  vão juntos, para a cozinha ler "2× X-Burger" e não duas linhas iguais. */
  const paraEnviar = (linhas) => linhas.filter((l) => l.qtd > 0)
    .reduce((lista, l) => juntar(lista, l), [])
    .map(({ id, qtd, extras, sem, obs, escolha, tam }) => ({ id, qtd, extras: extras || [], sem: sem || [], obs: obs || "", ...(escolha ? { escolha } : {}), ...(tam ? { tam } : {}) }));

  /* ---------- A janela ---------- */
  /**
   * Abre a janela de personalizar um produto.
   *   id    → produto
   *   atual → linha que está sendo editada (opcional): { qtd, extras, sem, obs, escolha, tam }
   * Devolve { id, qtd, extras, sem, obs } ou null se desistiu (Cancelar, ✕ ou Esc: a linha fica como estava).
   * Editando (07/12): a janela abre com o que a linha tem e o botão vira "Salvar alterações · R$ X".
   * A linha guarda em "sem" os ingredientes tocados e os escritos na observação juntos: "semObs" é lido de novo
   * da observação (o mesmo leitor) e "sem" fica só com o resto, para o riscado e o texto não duplicarem.
   */
  function abrir(id, atual = null) {
    const p = Fomito.produto(id);
    const fixos = p.fixos || [];
    const podeTirar = (p.ingredientes || []).filter((i) => !fixos.includes(i));
    const opcoes = Fomito.adicionaisDo(p);
    const inclusos = Fomito.opcoesEscolha(p);
    /* Tamanho em falta (23/12) não aparece, a não ser o que a linha já tinha (ex.: Editar pedido) */
    const disponiveis = Fomito.tamanhosDo(p);
    const tamanhos = Fomito.todosTamanhosDo(p).filter((t) => disponiveis.includes(t) || t.id === String(atual?.tam ?? ""));
    /* Adicional que o dono tirou do produto depois, mas já estava na linha: continua aparecendo marcado */
    const extrasAntigos = Fomito.todosAdicionaisDo(p).filter((a) => (atual?.extras || []).includes(a.id) && !opcoes.some((o) => o.id === a.id));
    const semObs = Fomito.tiradosDaObs ? Fomito.tiradosDaObs(atual?.obs || "", podeTirar) : [];
    const escolha = {
      qtd: atual?.qtd || 1,
      extras: [...(atual?.extras || [])],
      sem: [...(atual?.sem || [])].filter((x) => podeTirar.includes(x) && !semObs.includes(x)), // tocou para tirar
      semObs, // escreveu "sem X" na observação
      escolha: inclusos.some((o) => o.id === atual?.escolha) ? atual.escolha : null,
      tam: Fomito.tamanhoDo(p, atual?.tam)?.id || null, // um tamanho só: já vem escolhido
    };
    const total = () => unitario({ id, extras: escolha.extras, tam: escolha.tam }) * escolha.qtd;
    const acao = atual?.id ? "Salvar alterações" : "Adicionar"; // editando um item (Lucas, 07/12)
    const textoBotao = () => (tamanhos.length && !escolha.tam ? acao : `${acao} · ${Fomito.moeda(total())}`); // sem o tamanho ainda não tem preço

    const topo = `
      <div class="personalizar">
        <div class="personalizar__cabeca">
          ${Fomito.foto(p, 52)}
          <div class="pilha gap-2 flex-1 min-0">
            <span class="pequeno suave">${esc(p.desc || "")}</span>
            <span class="forte num">${Fomito.precoVitrine(p)}${Fomito.etiquetaPromocao(p)}</span>
          </div>
          <div class="qtd" aria-label="Quantidade"><button type="button" data-p-qtd="-1" aria-label="Menos">${Fomito.icone("menos", "ic--sm")}</button><span data-p-qtd-valor>${escolha.qtd}</span><button type="button" data-p-qtd="1" aria-label="Mais">${Fomito.icone("mais", "ic--sm")}</button></div>
        </div>

        ${(p.ingredientes || []).length ? `
          <div class="pilha gap-6">
            <span class="rotulo" ${podeTirar.length ? `title="Toque nos ingredientes que o cliente não deseja"` : ""}>Ingredientes</span>
            <div class="personalizar__ingredientes">${[...p.ingredientes].sort((a, b) => b.length - a.length).map((i) => fixos.includes(i)
              ? `<span class="ingrediente-p ingrediente-p--fixo">${esc(i)}</span>`
              : `<button type="button" class="ingrediente-p" data-p-ing="${esc(i)}" aria-pressed="false">${esc(i)}</button>`).join("")}</div>
          </div>` : ""}

        ${tamanhos.length ? `
          <div class="pilha gap-2" data-p-bloco-tamanho>
            <span class="rotulo">Tamanho ${tamanhos.length > 1 ? `<span class="personalizar__obrigatorio">obrigatório</span>` : ""}</span>
            <div class="personalizar__tamanhos">
              ${tamanhos.map((t) => `
                <label class="adicional-p"><input type="radio" name="p-tamanho" value="${esc(t.id)}" ${escolha.tam === t.id ? "checked" : ""}><span>${esc(Fomito.nomeTamanho(t))}${t.esgotado ? ` <span class="tag tag--cinza">Em falta</span>` : ""}</span><span class="suave num">${Fomito.moeda(Fomito.precoDoTamanho(p, t))}</span></label>`).join("")}
            </div>
          </div>` : ""}

        ${inclusos.length ? `
          <div class="pilha gap-2" data-p-bloco-incluso>
            <span class="rotulo">${esc(p.escolha.titulo)} <span class="personalizar__obrigatorio">obrigatório · incluso no preço</span></span>
            <div class="personalizar__inclusos">
              ${inclusos.map((o) => `
                <label class="adicional-p"><input type="radio" name="p-incluso" value="${o.id}" ${escolha.escolha === o.id ? "checked" : ""}><span>${esc(o.nome)}</span><span class="suave pequeno">incluso</span></label>`).join("")}
            </div>
          </div>` : ""}

        ${opcoes.length || extrasAntigos.length ? `
          <div class="pilha gap-2">
            <span class="rotulo">Adicionais</span>
            <div class="personalizar__adicionais">
              ${[...opcoes, ...extrasAntigos].map((a) => Fomito.adicionalQtdHtml(a, Fomito.qtdAdicionais(escolha.extras)[a.id] || 0, "adicional-p")).join("")}
            </div>
          </div>` : ""}
      </div>`;

    return Fomito.dialogo({
      titulo: esc(p.nome),
      topo,
      campos: [{ id: "obs", rotulo: "Observação", tipo: "textarea", valor: atual?.obs || "", max: 140, placeholder: "Ex.: carne bem passada, sem cebola",
        validar: () => (tamanhos.length && !escolha.tam ? "Escolha o tamanho." : inclusos.length && !escolha.escolha ? `${p.escolha.titulo}.` : null) }],
      confirmar: textoBotao(), cancelar: "Cancelar",
      foco: !matchMedia("(pointer: coarse)").matches, // no celular, o teclado só abre se tocar na observação
      aoDigitar: (v, camada) => {
        escolha.semObs = Fomito.tiradosDaObs ? Fomito.tiradosDaObs(v.obs, podeTirar) : [];
        pintar(camada);
      },
    }, (camada) => {
      camada.querySelector(".dialogo__folha").classList.add("dialogo__folha--personalizar");
      /* "Entendemos: sem cebola" logo abaixo da observação, como no cardápio do cliente */
      camada.querySelector(".campo").insertAdjacentHTML("beforeend", `<p class="pequeno personalizar__entendi" data-p-entendi hidden></p>`);
      camada.addEventListener("click", (e) => {
        /* Quantidade de cada adicional (ex.: 2 ovos) */
        if (e.target.closest(".personalizar__adicionais")) {
          const nova = Fomito.cliqueAdicionalQtd(e, escolha.extras);
          if (nova) { escolha.extras = nova; pintar(camada); }
          return;
        }
        const q = e.target.closest("[data-p-qtd]");
        if (q) { escolha.qtd = Math.max(1, Math.min(99, escolha.qtd + Number(q.dataset.pQtd))); return pintar(camada); }
        const ing = e.target.closest("[data-p-ing]");
        if (ing) {
          const nome = ing.dataset.pIng;
          if (escolha.semObs.includes(nome)) return Fomito.toast?.(`Já está na observação: sem ${nome.toLowerCase()}`, "info");
          escolha.sem = escolha.sem.includes(nome) ? escolha.sem.filter((x) => x !== nome) : [...escolha.sem, nome];
          pintar(camada);
        }
      });
      camada.addEventListener("change", (e) => {
        if (e.target.closest(".personalizar__tamanhos")) {
          escolha.tam = e.target.value;
          camada.querySelector(".form-erro").hidden = true;
          return pintar(camada);
        }
        if (e.target.closest(".personalizar__inclusos")) {
          escolha.escolha = Number(e.target.value);
          camada.querySelector(".form-erro").hidden = true;
          return;
        }
      });
      pintar(camada);
    }).then((r) => (r ? { id: p.id, qtd: escolha.qtd, extras: escolha.extras, sem: [...new Set([...escolha.sem, ...escolha.semObs])], obs: r.obs, ...(escolha.escolha ? { escolha: escolha.escolha } : {}), ...(escolha.tam ? { tam: escolha.tam } : {}) } : null));

    function pintar(camada) {
      camada.querySelector("[data-p-qtd-valor]").textContent = escolha.qtd;
      const blocoAdicionais = camada.querySelector(".personalizar__adicionais");
      if (blocoAdicionais) Fomito.pintarAdicionaisQtd(blocoAdicionais, escolha.extras);
      camada.querySelectorAll("[data-p-ing]").forEach((b) => {
        const tirou = escolha.sem.includes(b.dataset.pIng) || escolha.semObs.includes(b.dataset.pIng);
        b.classList.toggle("removido", tirou);
        b.setAttribute("aria-pressed", String(tirou));
      });
      const entendi = camada.querySelector("[data-p-entendi]");
      entendi.hidden = !escolha.semObs.length;
      entendi.innerHTML = escolha.semObs.length ? `Identificado na observação: <b>sem ${esc(escolha.semObs.join(", ").toLowerCase())}</b>` : "";
      camada.querySelector("[type=submit]").textContent = textoBotao();
    }
  }

  /** Aviso do "Editar" de um item cujo produto esgotou ou saiu do cardápio depois de entrar no pedido (07/12):
   *  a janela não abre e o item fica para remover. Fomito.produto devolve "Item fora do cardápio" (esgotado) quando saiu. */
  Fomito.avisoEsgotado = (p) => (Fomito.dados.produtos.some((x) => x.id === p.id)
    ? `${p.nome} está esgotado no momento. Remova o item para continuar.`
    : "Este item saiu do cardápio. Remova o item para continuar.");

  /** O produto tem o que personalizar além da observação? (ingrediente para tirar ou adicional) */
  const temOpcoes = (p) => Fomito.escolheTamanho(p) || (p.ingredientes || []).some((i) => !(p.fixos || []).includes(i)) || Fomito.adicionaisDo(p).length > 0 || precisaEscolher(p);

  Fomito.personalizar = { abrir, juntar, mudarQtd, chave, simples, unitario, preco, paraEnviar, temOpcoes, precisaEscolher };
})();
