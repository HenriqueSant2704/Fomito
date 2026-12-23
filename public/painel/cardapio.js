/* ==========================================================================
   FOMITO · PAINEL › CARDÁPIO
   --------------------------------------------------------------------------
   Carregado antes do painel.js (usa dados, moeda, icone, $, toast dele).
   Organização:
     1. Estado da seção
     2. Abas: Produtos · Categorias · Adicionais · Vitrine
     3. Cadastro / edição de produto (fotos, informações, ficha técnica,
        adicionais, disponibilidade e prévia)
        Ficha técnica (ajuste 80): os ingredientes são ESCOLHIDOS do estoque, com
        a quantidade de cada um. É ela que dá a baixa automática no estoque.
     4. Cliques e digitação

   Cada mudança grava o cardápio inteiro no servidor (Fomito.salvarCardapio).
   As fotos são diminuídas no navegador e o servidor guarda no banco
   (tabela "imagens"); no cardápio elas viram { src: "/img/123" }.
   ========================================================================== */

/* ---------- 1. ESTADO ---------- */
const cardapio = {
  aba: "produtos",      // "produtos" | "categorias" | "adicionais" | "vitrine"
  filtro: "todas",      // categoria filtrada na lista
  busca: "",
  produto: null,        // rascunho do produto aberto no editor (null = lista)
};

const nomeCategoria = (id) => (Fomito.ehCategoriaPromocoes(id) ? Fomito.promocao.NOME_CATEGORIA : Fomito.dados.categorias.find((c) => c.id === id)?.nome || "-");
/* Promoção (07/12): o filtro "Promoções" (automático) mostra os itens em promoção; os outros, os da categoria */
const noFiltro = (p, filtro) => filtro === "todas" || (Fomito.ehCategoriaPromocoes(filtro) ? Fomito.emPromocao(p) : p.cat === filtro);
const filtroDeCategoria = () => cardapio.filtro !== "todas" && !Fomito.ehCategoriaPromocoes(cardapio.filtro); // uma categoria do cadastro

/* ---------- 2. ABAS ---------- */
function renderCardapio() {
  const secao = $('[data-secao="cardapio"].secao');
  if (cardapio.produto) return (secao.innerHTML = editorProduto());
  const abas = [["produtos", "cardapio", "Produtos"], ["categorias", "grade", "Categorias"], ["adicionais", "adicionais", "Adicionais"], ["vitrine", "fotos", "Vitrine"]];
  secao.innerHTML = `
    <nav class="abas">${abas.map(([id, ic, nome]) => `<button class="aba ${cardapio.aba === id ? "ativo" : ""}" data-aba-cardapio="${id}">${icone(ic, "ic--sm")}${nome}</button>`).join("")}</nav>
    ${{ produtos: abaProdutos, categorias: abaCategorias, adicionais: abaAdicionais, vitrine: abaVitrine }[cardapio.aba]()}`;
}

function abaProdutos() {
  const cats = [{ id: "todas", nome: "Todos" }, ...Fomito.categoriasComPromocoes()];
  if (!cats.some((c) => c.id === cardapio.filtro)) cardapio.filtro = "todas"; // ex.: a última promoção foi desligada
  const conta = (id) => dados.produtos.filter((p) => noFiltro(p, id)).length;
  const termo = Fomito.paraBusca(cardapio.busca);
  const incompletas = estoqueLigado() ? dados.produtos.filter((p) => situacaoFicha(p) !== "completa").length : 0; // sem estoque (Produção) não existe ficha incompleta
  if (!incompletas) cardapio.filtroFicha = false;
  /* Em Promoções, a ordem do cardápio (categorias e posição), como o cliente vê */
  const lista = (cardapio.filtro === "todas" ? dados.produtos : Fomito.produtosDaCategoria(cardapio.filtro)).filter((p) => Fomito.paraBusca(`${p.nome} ${p.desc || ""}`).includes(termo)
    && (!cardapio.filtroFicha || situacaoFicha(p) !== "completa"));
  const ordenar = podeOrdenarProdutos() && lista.length > 0; // com a categoria escolhida e sem busca, a lista é a categoria inteira, na ordem do cardápio
  return `
    <div class="entre cardapio-barra">
      <label class="busca-painel">${icone("busca", "ic--sm")}<input id="buscaCardapio" placeholder="Buscar produto" value="${cardapio.busca}"></label>
      <button class="btn btn--primario btn--sm" data-novo-produto>${icone("mais", "ic--sm")} Novo produto</button>
    </div>
    <nav class="filtros-forma" aria-label="Filtrar por categoria">${cats.map((c) => `<button class="chip-forma ${cardapio.filtro === c.id && !cardapio.filtroFicha ? "ativo" : ""}" data-filtro-cardapio="${Fomito.esc(c.id)}">${Fomito.esc(c.nome)}<span class="chip-forma__n">${conta(c.id)}</span></button>`).join("")}${incompletas ? `<button class="chip-forma ${cardapio.filtroFicha ? "ativo" : ""}" data-filtro-ficha title="Produtos que ainda não dão baixa completa no estoque"><i class="chip-forma__ponto" style="--cor:var(--amarelo-escuro)"></i>Ficha incompleta<span class="chip-forma__n">${incompletas}</span></button>` : ""}</nav>
    ${atalhoDisponivelCategoria()}
    <div class="card painel-card tabela-rolagem">
      <table class="tabela tabela--produtos">
        <thead><tr>${ordenar ? `<th title="${dicaOrdemProdutos(true)}">Ordem</th>` : ""}<th ${ordenar ? "" : `title="${dicaOrdemProdutos(false)}"`}>Produto</th><th>Categoria</th><th>${estoqueLigado() ? "Ficha técnica" : "Ingredientes"}</th><th>Adicionais</th><th class="dir">Preço</th><th>Disponível</th><th></th></tr></thead>
        <tbody>
          ${lista.map((p, i) => `
            <tr class="linha-clicavel" data-editar-produto="${p.id}">
              ${ordenar ? celulaOrdemProduto(p, i, lista.length) : ""}
              <td data-rotulo="Produto"><div class="linha gap-12">${Fomito.foto(p, 44)}<div style="min-width:0"><div class="forte produto-nome">${p.nome}${Fomito.etiquetaPromocao(p)}${p.destaque ? `<span class="tag tag--laranja">Mais pedido</span>` : ""}${p.online === false ? `<span class="tag tag--cinza">Somente na loja</span>` : ""}${p.cozinha === false ? `<span class="tag tag--verde" title="Não vai para a cozinha: pode ser vendido direto na Frente de caixa">Venda direta</span>` : ""}</div><div class="pequeno suave corta">${p.desc}</div></div></div></td>
              <td class="suave" data-rotulo="Categoria">${nomeCategoria(p.cat)}</td>
              <td data-rotulo="${estoqueLigado() ? "Ficha técnica" : "Ingredientes"}">${seloFicha(p)}</td>
              <td class="suave pequeno" data-rotulo="Adicionais">${Fomito.adicionaisDo(p).length || "-"}</td>
              <td class="dir preco" data-rotulo="Preço">${Fomito.precoVitrine(p)}${Fomito.temTamanhos(p) ? `<div class="pequeno suave" style="font-weight:400">${Fomito.todosTamanhosDo(p).length} ${Fomito.todosTamanhosDo(p).length === 1 ? "tamanho" : "tamanhos"}</div>${tamanhosEmFalta(p)}` : ""}</td>
              <td data-rotulo="Disponível"><label class="interruptor" data-sem-abrir><input type="checkbox" data-disponivel="${p.id}" ${p.esgotado ? "" : "checked"}><span></span></label></td>
              <td class="dir" data-rotulo="Ações"><button class="btn-icone" aria-label="Editar ${Fomito.esc(p.nome)}">${icone("editar", "ic--sm")}</button></td>
            </tr>`).join("") || `<tr><td colspan="${ordenar ? 8 : 7}" class="suave centro" style="padding:28px">Nenhum produto encontrado.</td></tr>`}
        </tbody>
      </table>
    </div>`;
}

/* "Disponível" da categoria inteira (10/12, pedido do Miguel; antes era "Vai para a cozinha" com Marcar/Desmarcar todos):
   com uma categoria escolhida no filtro, deixa todos os produtos dela disponíveis ou indisponíveis de uma vez. Indisponível some do cardápio do cliente (10/12)
   e continua cadastrado aqui, no garçom e no Lançar pedido (desativado).
   O "Vai para a cozinha" de cada produto continua na janela do produto. */
function atalhoDisponivelCategoria() {
  if (!filtroDeCategoria() || cardapio.filtroFicha) return "";
  const lista = dados.produtos.filter((p) => p.cat === cardapio.filtro);
  if (!lista.length) return "";
  const disponiveis = lista.filter((p) => !p.esgotado).length;
  return `
    <div class="card painel-card painel-card--linha">
      <span class="pilha" style="gap:1px"><span class="forte">Disponível · ${nomeCategoria(cardapio.filtro)}</span><span class="pequeno suave">${disponiveis} de ${lista.length} ${lista.length === 1 ? "produto está disponível" : "produtos estão disponíveis"} no cardápio. Os indisponíveis não aparecem para o cliente, mas continuam cadastrados aqui.</span></span>
      <span class="linha gap-8 painel-card__acoes">
        <button class="btn btn--contorno btn--sm" data-disponivel-categoria="1" ${disponiveis === lista.length ? "disabled" : ""}>Deixar todos disponíveis</button>
        <button class="btn btn--contorno btn--sm" data-disponivel-categoria="0" ${disponiveis ? "" : "disabled"}>Deixar todos indisponíveis</button>
      </span>
    </div>`;
}

/* ---------- Tamanho em falta (23/12, pedido do Miguel) ----------
   Cada tamanho tem o seu interruptor no cadastro do produto (tamanho.esgotado): desligado, só ele some do cardápio do
   cliente, do garçom e do Lançar pedido, só naquele produto. Desligou todos: o produto inteiro fica indisponível.
   Ligar de volta o produto (aqui, na lista ou na categoria) com todos desligados liga todos os tamanhos. */
const tamanhosEmFalta = (p) => {
  const nomes = Fomito.todosTamanhosDo(p).filter((t) => t.esgotado).map((t) => Fomito.esc(t.nome));
  return nomes.length ? `<div class="pequeno tamanho-em-falta">Em falta: ${nomes.join(", ")}</div>` : "";
};
function mudarDisponivel(p, disponivel) {
  p.esgotado = !disponivel;
  if (disponivel && Fomito.semTamanhoDisponivel(p)) p.tamanhos.forEach((t) => { delete t.esgotado; });
}
/** Muda os tamanhos do produto aberto e acerta o "Disponível agora" quando o último em estoque acaba (ou o primeiro volta) */
function mudarTamanhos(mudar) {
  const p = cardapio.produto;
  const antes = Fomito.semTamanhoDisponivel(p);
  mudar(p);
  const agora = Fomito.semTamanhoDisponivel(p);
  if (antes !== agora) p.esgotado = agora;
  redesenharTamanhos();
}
function redesenharTamanhos() {
  $("#cartaoTamanhos").innerHTML = cartaoTamanhos();
  const disponivel = $('[data-campo-check="disponivel"]');
  if (disponivel) disponivel.checked = !cardapio.produto.esgotado;
  precoDosTamanhos();
}

/* Deixa disponíveis (true) ou indisponíveis (false, somem do cardápio do cliente) todos os produtos da categoria; devolve quantos são */
function disponivelDaCategoria(produtos, cat, disponivel) {
  const lista = produtos.filter((p) => p.cat === cat);
  lista.forEach((p) => mudarDisponivel(p, disponivel));
  return lista.length;
}

/* ---------- Ordem dos produtos dentro da categoria (06/12) ----------
   A ordem em que os produtos aparecem no cardápio do cliente, no garçom, no Lançar pedido e na busca da Frente de caixa
   é a posição de cada um em dados.produtos (não há campo de ordem). Mover um produto troca só os lugares ocupados pelos
   produtos DA MESMA categoria; os produtos das outras categorias ficam exatamente onde estavam.
   Produto que muda de categoria (cadastro do produto ou "Excluir categoria › Mover os produtos para") vai para o FIM
   da categoria de destino. Cada mudança grava na hora, como a ordem das categorias. */

/** Leva o produto "id" para a posição "para" (0 = primeiro) entre os produtos da categoria dele. Devolve a nova posição ou -1 se nada mudou. */
function moverNaCategoria(produtos, id, para) {
  const p = produtos.find((x) => x.id === id);
  if (!p || !Number.isInteger(para)) return -1;
  const lugares = produtos.map((x, i) => (x.cat === p.cat ? i : -1)).filter((i) => i >= 0);
  const grupo = lugares.map((i) => produtos[i]);
  const de = grupo.indexOf(p);
  const destino = Math.max(0, Math.min(grupo.length - 1, para));
  if (destino === de) return -1;
  grupo.splice(destino, 0, ...grupo.splice(de, 1));
  lugares.forEach((i, k) => { produtos[i] = grupo[k]; });
  return destino;
}

/** Produtos que mudaram de categoria vão para o fim da lista (logo, para o fim da categoria nova), na mesma ordem entre si */
function paraOFimDaCategoria(produtos, ids) {
  const mover = new Set(ids);
  const ficam = produtos.filter((p) => !mover.has(p.id));
  const vao = produtos.filter((p) => mover.has(p.id));
  produtos.splice(0, produtos.length, ...ficam, ...vao);
}

/* Só com uma categoria escolhida e sem busca: assim a lista mostra a categoria inteira, na ordem do cardápio */
const podeOrdenarProdutos = () => filtroDeCategoria() && !cardapio.filtroFicha && !cardapio.busca.trim();

/* 07/12/2026 (revisão final de telas): a explicação da ordem fica no title do cabeçalho (Ordem ou Produto), não mais numa frase acima da lista */
function dicaOrdemProdutos(ordenar) {
  if (ordenar) return `A ordem desta lista é a ordem dos produtos de ${escTexto(nomeCategoria(cardapio.filtro))} no cardápio. Use as setas ou selecione a posição (1º leva ao topo).`;
  if (Fomito.ehCategoriaPromocoes(cardapio.filtro)) return "Em Promoções, os produtos seguem a ordem das categorias deles. Para alterar a ordem, selecione a categoria do produto.";
  if (cardapio.filtro !== "todas" && !cardapio.filtroFicha) return "Para alterar a ordem dos produtos, limpe a busca.";
  return "Para alterar a ordem dos produtos no cardápio, selecione uma categoria.";
}

/* Design (lote 2): um controle de ordem só (▲ seletor ▼) em Produtos, Categorias e Vitrine.
   mover: o atributo dos botões (recebe "id,-1" e "id,1"); posicao: o atributo do seletor; onde: o nome da lista, para o leitor de tela */
function controleOrdem({ i, total, id, nome, mover, posicao, onde, extra = "" }) {
  return `<span class="ordem-produto">
      <button type="button" class="btn-icone btn-icone--sm" ${mover}="${id},-1" ${i === 0 ? "disabled" : ""} aria-label="Subir ${nome}" title="Subir uma posição">${icone("cima", "ic--sm")}</button>
      <select class="input input--sm ordem-produto__posicao" ${posicao}="${id}" data-atual="${i}" ${extra} ${total === 1 ? "disabled" : ""} aria-label="Posição de ${nome} em ${onde}, de 1 a ${total}" title="Posição em ${onde}">
        ${Array.from({ length: total }, (_, n) => `<option value="${n}" ${n === i ? "selected" : ""}>${n + 1}º</option>`).join("")}
      </select>
      <button type="button" class="btn-icone btn-icone--sm" ${mover}="${id},1" ${i === total - 1 ? "disabled" : ""} aria-label="Descer ${nome}" title="Descer uma posição">${icone("baixo", "ic--sm")}</button>
    </span>`;
}

function celulaOrdemProduto(p, i, total) {
  return `
    <td data-sem-abrir data-rotulo="Ordem">${controleOrdem({ i, total, id: p.id, nome: escTexto(p.nome), mover: "data-mover-produto", posicao: "data-posicao-produto", onde: escTexto(nomeCategoria(p.cat)) })}</td>`;
}

/* Uma gravação da ordem por vez (revisão independente): Enter ou Espaço repetidos nas setas, ou o seletor, mudavam a
   lista local enquanto o envio anterior ainda estava em andamento, e um movimento se perdia. Agora, enquanto uma
   gravação não termina (inclusive o redesenho), os novos movimentos são ignorados; a tela redesenhada mostra a ordem salva. */
let salvandoOrdem = false;

/** Move, grava (como a ordem das categorias) e devolve o foco ao controle indicado (seletor CSS), para quem usa o teclado continuar */
async function moverProduto(id, para, controle) {
  if (salvandoOrdem) return;
  const pos = moverNaCategoria(dados.produtos, id, para);
  if (pos < 0) return;
  salvandoOrdem = true;
  try {
    /* Com a versão que a tela conhece: se o cardápio mudou em outro aparelho, o servidor recusa (409) em vez de gravar por cima */
    try {
      await Fomito.salvarCardapio({ versao: Fomito.estado.versao });
    } catch (err) {
      await Fomito.sincronizar().catch(() => {}); // volta ao que está salvo
      renderCardapio();
      return toast(err.message, "info");
    }
    renderCardapio();
    const p = Fomito.produto(id);
    const total = dados.produtos.filter((x) => x.cat === p.cat).length;
    const alvoFoco = controle ? $(controle) : null;
    if (alvoFoco) (alvoFoco.disabled ? $(`[data-posicao-produto="${id}"]`) : alvoFoco)?.focus();
    const texto = `${p.nome} agora ocupa a ${pos + 1}ª posição de ${total} em ${nomeCategoria(p.cat)}`;
    anunciarCardapio(texto);
    toast(texto, "check");
  } finally {
    salvandoOrdem = false;
  }
}

/* Seletor de posição (revisão independente): no Windows, Chrome e Firefox disparam "change" a cada seta do teclado
   com a lista fechada, o que movia o produto a cada tecla. Pelo teclado, a mudança só vale ao confirmar: Enter, ou
   sair do campo com o valor mudado (Esc desfaz). Pelo mouse ou toque, escolher na lista aberta já é a confirmação. */
/* Vale para Produtos, Categorias e Vitrine (revisão do design). Sem controle indicado, o foco volta ao seletor do item na posição nova. */
const SELETOR_POSICAO = "[data-posicao-produto], [data-posicao-categoria], [data-posicao-slide]";
function aplicarPosicao(sel, controle) {
  delete sel.dataset.teclado;
  if (sel.value === sel.dataset.atual) return;
  const para = Number(sel.value);
  sel.dataset.atual = sel.value; // já aplicado: sair do campo depois (ou o redesenho) não move de novo
  if (sel.dataset.posicaoCategoria) return moverCategoria(Number(sel.dataset.posicaoCategoria), para, controle === undefined ? `[data-posicao-categoria="${para}"]` : controle);
  if (sel.dataset.posicaoSlide) return moverSlide(Number(sel.dataset.posicaoSlide), para, controle === undefined ? `[data-posicao-slide="${para}"]` : controle);
  return moverProduto(Number(sel.dataset.posicaoProduto), para, controle === undefined ? `[data-posicao-produto="${sel.dataset.posicaoProduto}"]` : controle);
}
const seletorDoFoco = (el) => {
  /* Categorias: só os controles que não mudam de nome com a posição (editar e excluir, pelo código) */
  for (const a of ["data-mover-produto", "data-posicao-produto", "data-disponivel", "data-editar-categoria", "data-excluir-categoria"]) if (el?.hasAttribute?.(a)) return `[${a}="${el.getAttribute(a)}"]`;
  return null;
};

/* O aviso rápido (toast) não é lido pelo leitor de tela; esta região, fora da seção que é redesenhada, é */
function anunciarCardapio(texto) {
  let el = document.getElementById("anuncioCardapio");
  if (!el) {
    el = Object.assign(document.createElement("div"), { id: "anuncioCardapio", className: "oculto" });
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    document.body.appendChild(el);
  }
  el.textContent = "";
  setTimeout(() => { el.textContent = texto; }, 50);
}

/* Selo da ficha técnica na lista: completa (dá baixa de tudo), incompleta ou sem ficha */
function seloFicha(p) {
  if (!estoqueLigado()) { const n = (p.ficha || []).length; return n ? `<span class="pequeno suave">${n} ${n === 1 ? "ingrediente" : "ingredientes"}</span>` : `<span class="pequeno fraco">-</span>`; }
  const s = situacaoFicha(p);
  if (s === "completa") return `<span class="tag tag--verde tag-ficha">Completa · ${(p.ficha || []).length}</span>`;
  if (s === "vazia") return `<span class="tag tag--cinza tag-ficha">Sem ficha</span>`;
  const faltam = (p.ficha || []).filter((l) => !(l.item && l.qtd > 0 && estItem(l.item))).length;
  return `<span class="tag tag--amarelo tag-ficha" title="Falta vincular ao estoque ou informar a quantidade">Falta${faltam > 1 ? "m" : ""} ${faltam}</span>`;
}

function abaCategorias() {
  return `
    <div class="duas-colunas">
      <div class="card painel-card">
        <div class="painel-card__topo"><h3 title="A ordem desta lista define a ordem das abas no cardápio">Categorias do cardápio</h3></div>
        <div class="lista-ordem">
          ${linhaPromocoesAutomatica()}
          ${dados.categorias.map((c, i) => `
            <div class="item-ordem">
              <span class="item-ordem__icone">${icone(c.icone || "cardapio", "ic--sm")}</span>
              <div class="pilha gap-0 flex-1"><span class="forte">${Fomito.esc(c.nome)}</span><span class="pequeno suave">${((n) => `${n} ${n === 1 ? "produto" : "produtos"}`)(dados.produtos.filter((p) => p.cat === c.id).length)}${Fomito.promocao.nomeReservado(c.nome) ? " · Promoções agora é automática: mova os produtos e exclua esta categoria" : ""}</span></div>
              <span class="item-ordem__acoes">
                ${controleOrdem({ i, total: dados.categorias.length, id: i, nome: Fomito.esc(c.nome), mover: "data-mover-categoria", posicao: "data-posicao-categoria", onde: "Categorias" })}
                <button class="btn-icone btn-icone--sm" data-editar-categoria="${Fomito.esc(c.id)}" aria-label="Editar ${Fomito.esc(c.nome)}" title="Editar nome e ícone">${icone("editar", "ic--sm")}</button>
                <button class="btn-icone btn-icone--sm btn-icone--perigo" data-excluir-categoria="${Fomito.esc(c.id)}" aria-label="Excluir ${Fomito.esc(c.nome)}" title="Excluir">${icone("lixo", "ic--sm")}</button>
              </span>
            </div>`).join("")}
        </div>
      </div>
      <div class="card painel-card">
        <h3>Nova categoria</h3>
        <div class="campo"><label for="novaCategoria">Nome</label>
          <div class="nova-categoria">
            <button class="nova-categoria__icone" id="iconeNovaCategoria" data-escolher-icone-nova title="O ícone é sugerido pelo nome. Clique para escolher outro." aria-label="Trocar o ícone">${icone(cardapio.iconeNova || "cardapio")}</button>
            <input id="novaCategoria" class="input" placeholder="Ex.: Marmitas, Pizzas, Açaí" value="${cardapio.nomeNova || ""}">
          </div>
        </div>
        <button class="btn btn--primario" data-criar-categoria title="Em seguida, cadastre os produtos nela. Categorias sem produtos não aparecem para o cliente.">${icone("mais", "ic--sm")} Criar categoria</button>
      </div>
    </div>`;
}

/* Promoção (07/12): a categoria automática aparece em primeiro, só para informar (não se edita, exclui nem move) */
const AVISO_PROMOCOES = "Promoções é uma categoria automática. Para colocar um produto nela, ligue o botão Promoção no produto.";
function linhaPromocoesAutomatica() {
  const n = dados.produtos.filter(Fomito.emPromocao).length;
  if (!n) return "";
  return `
    <div class="item-ordem" title="Aparece sozinha, sempre em primeiro, quando há produto em promoção. Para colocar ou tirar um produto, use o botão Promoção no produto.">
      <span class="item-ordem__icone">${icone(Fomito.promocao.CATEGORIA.icone, "ic--sm")}</span>
      <div class="pilha gap-0 flex-1"><span class="forte">${Fomito.promocao.NOME_CATEGORIA}</span><span class="pequeno suave">${n} ${n === 1 ? "produto em promoção" : "produtos em promoção"}</span></div>
      <span class="tag tag--laranja">Automática</span>
    </div>`;
}

function abaAdicionais() {
  return `

    <div class="grade-adicionais">
      ${dados.categorias.map((c) => `
        <div class="card painel-card">
          <div class="painel-card__topo"><h3 class="linha gap-8">${icone(c.icone || "cardapio", "ic--sm")}${Fomito.esc(c.nome)}</h3><button class="btn btn--contorno btn--sm" data-novo-adicional="${Fomito.esc(c.id)}">${icone("mais", "ic--sm")} Adicional</button></div>
          ${(dados.adicionais[c.id] || []).length ? `
            <table class="tabela tabela--compacta tabela--adicionais">
              <thead><tr><th>Adicional</th><th class="dir">Valor</th><th class="dir"><span class="so-leitor">Ações</span></th></tr></thead>
              <tbody>${dados.adicionais[c.id].map((a) => `
                <tr>
                  <td><span class="pilha" style="gap:1px"><span>${Fomito.esc(a.nome)}</span>${estoqueLigado() ? adicionalNoEstoque(a) : ""}</span></td>
                  <td class="dir num">+ ${moeda(a.preco)}</td>
                  <td class="dir"><span class="tabela-acoes">
                    <button class="btn-icone btn-icone--sm" data-editar-adicional="${c.id},${a.id}" aria-label="Editar ${Fomito.esc(a.nome)}" title="Editar nome e valor">${icone("editar", "ic--sm")}</button>
                    ${estoqueLigado() ? `<button class="btn-icone btn-icone--sm" data-estoque-adicional="${c.id},${a.id}" aria-label="Vincular ${Fomito.esc(a.nome)} ao estoque" title="Consumo de estoque deste adicional (ex.: Bacon = 30 g de bacon)">${icone("estoque", "ic--sm")}</button>` : ""}
                    <button class="btn-icone btn-icone--sm btn-icone--perigo" data-remover-adicional="${c.id},${a.id}" aria-label="Excluir ${Fomito.esc(a.nome)}" title="Excluir">${icone("lixo", "ic--sm")}</button>
                  </span></td>
                </tr>`).join("")}</tbody>
            </table>`
            : Fomito.vazio("Nenhum adicional nesta categoria.", { classe: "estado-vazio--compacto" })}
        </div>`).join("")}
    </div>`;
}

/* "Gasta 30 g de Bacon" embaixo do adicional (ou o aviso de que ainda não está ligado) */
function adicionalNoEstoque(a) {
  const it = a.item ? estItem(a.item) : null;
  if (it && a.qtd > 0) return `<span class="adicional-estoque">${icone("estoque", "ic--sm")} consome ${qtdTexto(a.qtd, it.unidade)} de ${it.nome}</span>`;
  if (it) return `<span class="adicional-estoque adicional-estoque--falta">${icone("estoque", "ic--sm")} ${it.nome} · falta informar a quantidade</span>`;
  return `<span class="adicional-estoque adicional-estoque--falta">sem baixa no estoque</span>`;
}

/* Ligar o adicional a um item do estoque. Vale para o mesmo adicional em todas as categorias (ex.: Bacon nos lanches e nos churrascos). */
async function ligarAdicional(cat, id) {
  const a = (dados.adicionais[cat] || []).find((x) => x.id === id);
  if (!a) return;
  const mesmos = Object.entries(dados.adicionais).filter(([c, l]) => c !== cat && (l || []).some((x) => x.id === id || x.nome === a.nome));
  const itens = estItens();
  const atual = a.item ? estItem(a.item) : null;
  const r = await Fomito.dialogo({
    titulo: `${a.nome}: consumo de estoque`,
    texto: "Quando o cliente escolhe este adicional, a quantidade informada é baixada do estoque junto com o lanche.",
    campos: [
      { id: "item", rotulo: "Item do estoque", tipo: "select", valor: atual ? atual.id : "", opcoes: [["", "Sem baixa no estoque"],...itens.filter((i) => i.tipo !== "uso").map((i) => [i.id, `${i.nome} · em ${Fomito.unidades.UNIDADES[i.unidade].nome}`]), ["novo", "+ Cadastrar item novo no estoque"]] },
      { id: "qtd", rotulo: "Quantidade", valor:a.qtd ? String(a.qtd).replace(".", ",") : "", placeholder: "Ex.: 30 (gramas) ou 1 (unidade)", max: 12, ajuda: "Na unidade do item: gramas, ml ou unidades." },
      ...(mesmos.length ? [{ id: "todas", rotulo: `Aplicar também em ${mesmos.map(([c]) => nomeCategoria(c)).join(", ")}`, tipo: "select", valor: "sim", opcoes: [["sim", "Sim, é o mesmo adicional"], ["nao", "Não, apenas nesta categoria"]] }] : []),
    ],
    confirmar: "Salvar",
  });
  if (!r) return;
  let item = r.item;
  if (item === "novo") {
    const novo = await janelaItemEstoque(null, { nome: a.nome.replace(/\s*extra$/i, "") });
    if (!novo) return;
    item = novo.id;
  }
  const qtd = estNum(r.qtd);
  const aplicar = (x) => { if (item) { x.item = Number(item); x.qtd = qtd > 0 ? qtd : null; } else { delete x.item; delete x.qtd; } };
  aplicar(a);
  if (r.todas === "sim") mesmos.forEach(([, l]) => l.filter((x) => x.id === id || x.nome === a.nome).forEach(aplicar));
  await Fomito.salvarCardapio();
  renderCardapio();
  toast(item ? (qtd > 0 ? `${a.nome} vinculado ao estoque` : `${a.nome} vinculado ao estoque. Informe a quantidade para ativar a baixa.`) : `${a.nome} não tem mais baixa no estoque`, item && !(qtd > 0) ? "info" : "check");
}

function abaVitrine() {
  const slides = dados.lanchonete.vitrine;
  const total = slides.length;
  return `
    <div class="grade-vitrine">
      ${slides.map((v, i) => `
        <div class="card slide-card ${v.oculto ? "slide-card--oculta" : ""}">
          <div class="slide-card__imagem">${Fomito.imagemFoto(v)}<span class="slide-card__ordem" title="Posição na vitrine">${i + 1}º</span>
            ${v.oculto ? `<span class="slide-card__escondida">Oculta</span>` : ""}
            <div class="slide-card__texto">${v.selo ? `<em class="slide-card__selo">${escTexto(v.selo)}</em>` : ""}<strong>${Fomito.esc(v.titulo)}</strong><span>${Fomito.esc(v.texto)}</span></div></div>
          ${v.produto ? `<span class="pequeno suave gap-6 alinha-centro" style="padding:8px 12px 0;display:flex">${icone("seta", "ic--sm")}Abre: ${Fomito.produto(v.produto)?.nome || "produto removido"}</span>` : ""}
          <div class="slide-card__acoes">
            <label class="linha pequeno gap-8" title="Mostrar esta imagem no cardápio"><span class="interruptor"><input type="checkbox" data-mostrar-slide="${i}" ${v.oculto ? "" : "checked"} aria-label="Mostrar no cardápio"><span></span></span>Mostrar</label>
            <span class="linha gap-4">
              <button class="btn-icone" data-trocar-slide="${i}" aria-label="Trocar imagem" title="Trocar imagem">${icone("fotos", "ic--sm")}</button>
              <button class="btn-icone" data-editar-slide="${i}" aria-label="Editar imagem, título, frase e selo" title="Editar">${icone("editar", "ic--sm")}</button>
              <button class="btn-icone" data-remover-slide="${i}" aria-label="Remover">${icone("lixo", "ic--sm")}</button>
            </span>
          </div>
          <div class="slide-card__ordenar">
            <span class="pequeno suave">Posição na vitrine</span>
            ${controleOrdem({ i, total, id: i, nome: escTexto(v.titulo || "imagem"), mover: "data-mover-slide", posicao: "data-posicao-slide", onde: "Vitrine" })}
          </div>
        </div>`).join("")}
      <label class="card slide-card slide-card--nova" for="novoSlide" title="As imagens da vitrine aparecem no topo do cardápio e alternam a cada 5 segundos, nesta ordem. Use fotos na horizontal (1200 × 800). Título, frase e selo aparecem por cima.">${icone("fotos")}<b>Adicionar imagem</b><span class="pequeno suave">Foto na horizontal (1200 × 800)</span></label>
      <input type="file" id="novoSlide" accept="image/*" hidden>
      <input type="file" id="trocarSlide" accept="image/*" hidden>
    </div>`;
}

const escTexto = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/* Categorias e Vitrine (revisão do design): a mesma trava de Produtos (uma gravação por vez) e o foco volta ao controle
   indicado depois do redesenho (foco: seletor CSS, já com a posição nova). Se a gravação falha, a tela volta ao que está salvo. */
async function gravarOrdemLista(lista, de, para, foco) {
  if (salvandoOrdem || para < 0 || para >= lista.length || para === de) return false;
  lista.splice(para, 0, ...lista.splice(de, 1));
  salvandoOrdem = true;
  try {
    try {
      await Fomito.salvarCardapio();
    } catch (err) {
      await Fomito.sincronizar().catch(() => {});
      renderCardapio();
      toast(err.message, "info");
      return false;
    }
    renderCardapio();
    const el = foco ? $(foco) : null;
    if (el && !el.disabled) el.focus();
    return true;
  } finally {
    salvandoOrdem = false;
  }
}

/* Categoria da posição "de" para a posição "para" (as outras andam uma casa); com passo 1 é a mesma troca de antes */
async function moverCategoria(de, para, foco) {
  const nome = dados.categorias[de]?.nome;
  if (!(await gravarOrdemLista(dados.categorias, de, para, foco))) return;
  anunciarCardapio(`${nome} agora ocupa a ${para + 1}ª posição das categorias`);
}

/* Muda a imagem da posição "de" para a posição "para" (as outras andam uma casa) */
async function moverSlide(de, para, foco) {
  const slides = dados.lanchonete.vitrine;
  if (!(await gravarOrdemLista(slides, de, para, foco))) return;
  const texto = `“${slides[para].titulo || "Imagem"}” agora ocupa a ${para + 1}ª posição da vitrine`;
  anunciarCardapio(texto);
  toast(texto, "fotos");
}

/* Prévia igual à vitrine do cliente: mesma foto, selo, título, frase, "Ver produto" e pontinhos */
function previaVitrine(v, { titulo, texto, selo, produto }, posicao, total) {
  const pontos = Array.from({ length: Math.max(total, 1) }, (_, n) => `<span class="${n === posicao ? "ativo" : ""}"></span>`).join("");
  return `
    <div class="previa-vitrine">
      ${Fomito.imagemFoto(v, "lanches")}
      <div class="previa-vitrine__topo"><span class="previa-vitrine__marca">${Fomito.config.simbolo(Fomito.config.ler().marca)}</span></div>
      <div class="previa-vitrine__texto">
        ${selo ? `<em class="previa-vitrine__selo">${escTexto(selo)}</em>` : ""}
        <strong class="${titulo ? "" : "previa-vitrine__vazio"}">${titulo ? escTexto(titulo) : "Título da imagem"}</strong>
        ${texto ? `<span>${escTexto(texto)}</span>` : `<span class="previa-vitrine__vazio">Uma frase curta sobre a casa</span>`}
        ${produto ? `<b class="previa-vitrine__ver">Ver produto ${icone("seta", "ic--sm")}</b>` : ""}
      </div>
      <div class="previa-vitrine__pontos">${pontos}</div>
    </div>`;
}

/* Editor da imagem da vitrine: prévia ao vivo, igual ao topo do cardápio no celular.
   "Trocar imagem" (aqui ou no cartão) troca só a foto: título, frase, selo, produto e posição continuam.
   A foto nova só vale ao salvar; Cancelar mantém a antiga. */
async function editarSlide(indice, nova = null, imagemInicial = null) {
  const slides = dados.lanchonete.vitrine;
  const v = nova || slides[indice];
  if (!v) return;
  const total = nova ? slides.length + 1 : slides.length;
  const posAtual = nova ? slides.length : indice;
  let imagemNova = imagemInicial;
  const comImagem = () => (imagemNova ? { src: imagemNova } : v);
  const desenhar = (val) => previaVitrine(comImagem(), val, Number(val.posicao ?? posAtual), total);
  const r = await Fomito.dialogo({
    titulo: nova ? "Nova imagem da vitrine" : "Editar imagem da vitrine",
    topo: `<div class="previa-vitrine__moldura"><div id="previaSlide">${desenhar({ titulo: v.titulo, texto: v.texto, selo: v.selo, produto: v.produto })}</div>
      <span class="pequeno fraco">Prévia do topo do cardápio no celular do cliente, atualizada durante a digitação.</span>
      <button type="button" class="btn btn--contorno btn--sm" data-trocar-imagem>${icone("fotos", "ic--sm")}Trocar imagem</button>
      <input type="file" id="trocarImagemSlide" accept="image/*" hidden>
      <span class="pequeno fraco">Foto na horizontal (1200 × 800). O título, a frase e o selo continuam iguais.</span></div>`,
    campos: [
      { id: "titulo", rotulo: "Título", valor: v.titulo, placeholder: "Ex.: Combo da casa", obrigatorio: true, max: 40 },
      { id: "texto", rotulo: "Frase", valor: v.texto, placeholder: "Ex.: Lanche + batata + refrigerante por R$ 39,90", tipo: "textarea", max: 90 },
      { id: "selo", rotulo: "Selo (opcional)", valor: v.selo || "", placeholder: "Ex.: Novidade, Promoção, Só hoje", max: 20,
        ajuda: "Etiqueta laranja exibida acima do título." },
      { id: "produto", rotulo: "Ao tocar, abre o produto", tipo: "select", valor: v.produto || "",
        opcoes: [["", "Nenhum (apenas a imagem)"], ...dados.produtos.map((p) => [p.id, `${p.nome} · ${moeda(p.preco)}`])],
        ajuda: "Ao tocar no banner, o cliente é levado diretamente ao produto." },
      { id: "posicao", rotulo: "Posição na vitrine", tipo: "select", valor: posAtual,
        opcoes: Array.from({ length: total }, (_, n) => [n, `${n + 1}º${n === 0 ? " (a primeira exibida ao cliente)" : n === total - 1 ? " (a última)" : ""}`]) },
    ],
    confirmar: nova ? "Publicar na vitrine" : "Salvar",
    aoDigitar: (val, camada) => { camada.querySelector("#previaSlide").innerHTML = desenhar(val); },
  }, (camada) => {
    const entrada = camada.querySelector("#trocarImagemSlide");
    camada.querySelector("[data-trocar-imagem]").addEventListener("click", () => entrada.click());
    entrada.addEventListener("change", async () => {
      const arquivo = entrada.files[0];
      entrada.value = "";
      if (!arquivo) return;
      try { imagemNova = await Fomito.lerImagem(arquivo); }
      catch (err) { return toast(err.message, "info"); }
      const val = Object.fromEntries([...camada.querySelectorAll("[data-campo-dialogo]")].map((el) => [el.dataset.campoDialogo, el.value.trim()]));
      camada.querySelector("#previaSlide").innerHTML = desenhar(val);
    });
  });
  if (!r) return;
  Object.assign(v, { titulo: r.titulo, texto: r.texto, selo: (r.selo || "").trim(), produto: r.produto ? Number(r.produto) : null });
  /* Foto nova no lugar da antiga (some também o desenho do exemplo, se era um) */
  if (imagemNova) { v.src = imagemNova; delete v.desenho; delete v.cena; }
  if (nova) slides.push(v);
  const para = Math.min(Math.max(Number(r.posicao), 0), slides.length - 1);
  const de = slides.indexOf(v);
  if (para !== de) slides.splice(para, 0, ...slides.splice(de, 1));
  await Fomito.salvarCardapio();
  renderCardapio();
  toast(nova ? "Imagem publicada na vitrine" : "Vitrine atualizada", "check");
}

/* ---------- 3. CADASTRO / EDIÇÃO DE PRODUTO ---------- */
function abrirEditor(id) {
  const base = id
    ? Fomito.produto(id)
    : { id: null, cat: filtroDeCategoria() ? cardapio.filtro : dados.categorias[0]?.id, nome: "", preco: 0, desc: "", ingredientes: [], ficha: [], fotos: [], destaque: false };
  /* online e cozinha (Etapa 3): sem o campo, como antes (aparece no cardápio online e vai para a cozinha) */
  cardapio.produto = { online: true, cozinha: true, adicionaisFora: [], ...structuredClone(base) };
  delete cardapio.produto.entrega; delete cardapio.produto.local; // chaves antigas, que não faziam nada
  if (!Array.isArray(cardapio.produto.tamanhos)) cardapio.produto.tamanhos = [];
  /* Produto antigo sem ficha: as etiquetas viram linhas, esperando ser ligadas ao estoque */
  if (!Array.isArray(cardapio.produto.ficha)) cardapio.produto.ficha = (cardapio.produto.ingredientes || []).map((rotulo) => ({ item: null, qtd: null, rotulo, mostra: true, tira: true }));
  renderCardapio();
  window.scrollTo(0, 0);
}

function editorProduto() {
  const p = cardapio.produto;
  return `
    <div class="editor-topo">
      <button class="btn btn--contorno btn--sm" data-fechar-editor>${icone("voltar", "ic--sm")} Voltar</button>
      <span class="pequeno suave">Cardápio › ${nomeCategoria(p.cat)} › <b>${p.id ? p.nome : "Novo produto"}</b></span>
    </div>

    <div class="editor">
      <div class="editor__principal">
        <div class="card painel-card">
          <div class="painel-card__topo">
            <h3 title="A primeira foto aparece na lista do cardápio. As demais são exibidas ao cliente na página do produto (podem ser do prato, da porção ou do estabelecimento).">Fotos</h3>
            <span class="tag tag--cinza">${p.fotos.length} de 8</span>
          </div>
          <div class="galeria-editor" id="galeriaEditor">${galeriaEditor()}</div>
        </div>

        <div class="card painel-card">
          <h3>Informações</h3>
          <div class="form-grade">
            <div class="campo"><label for="pNome">Nome do produto</label><input id="pNome" class="input" data-campo="nome" value="${Fomito.esc(p.nome)}" placeholder="Ex.: X-Salada"></div>
            <div class="campo"><label for="pCat">Categoria</label><select id="pCat" class="input" data-campo="cat">${dados.categorias.map((c) => `<option value="${Fomito.esc(c.id)}" ${c.id === p.cat ? "selected" : ""}>${Fomito.esc(c.nome)}</option>`).join("")}</select></div>
            <div class="campo"><label for="pPreco">Preço</label><div class="campo-moeda"><span>R$</span><input id="pPreco" class="input" data-campo="preco" inputmode="decimal" value="${p.preco ? p.preco.toFixed(2).replace(".", ",") : ""}" placeholder="0,00" ${p.tamanhos.length ? "disabled" : ""}></div><span class="pequeno suave" id="dicaPreco" ${p.tamanhos.length ? "" : "hidden"}>Cada tamanho tem preço próprio (consulte Tamanhos, logo abaixo).</span></div>
            <div class="campo" style="grid-column:1/-1"><label for="pDesc" class="entre" title="Exibida no cardápio">Descrição <span class="fraco pequeno num" id="contaDesc">${p.desc.length}/200</span></label><textarea id="pDesc" class="input" rows="3" maxlength="200" data-campo="desc" placeholder="Composição, tamanho e diferenciais do produto. Ex.:arroz, feijão tropeiro, mandioca e vinagrete.">${p.desc}</textarea></div>
          </div>
        </div>

        <div class="card painel-card" id="cartaoTamanhos">${cartaoTamanhos()}</div>

        <div class="card painel-card" id="cartaoPromocao">${cartaoPromocao()}</div>

        <div class="card painel-card" id="cartaoFicha">${cartaoFicha()}</div>

        <div class="card painel-card" id="cartaoIncluso">${cartaoInclusoProduto()}</div>

        <div class="card painel-card" id="cartaoAdicionais">${cartaoAdicionaisProduto()}</div>
      </div>

      <aside class="editor__lateral">
        <div class="card painel-card">
          <h3>Disponibilidade</h3>
          <div class="config-pag"><span title="Desligado, o produto some do cardápio do cliente, mas continua cadastrado aqui.">Disponível agora</span><label class="interruptor"><input type="checkbox" data-campo-check="disponivel" ${p.esgotado ? "" : "checked"}><span></span></label></div>
          <div class="config-pag"><span title="Faixa de destaque no topo do cardápio.">Mostrar em “Os mais pedidos”</span><label class="interruptor"><input type="checkbox" data-campo-check="destaque" ${p.destaque ? "checked" : ""}><span></span></label></div>
          <div class="campo"><label for="pOnde" title="“Somente na loja”: não aparece no cardápio online nem no QR da mesa; o garçom, a Frente de caixa e o Lançar pedido continuam vendendo.">Onde aparece</label><select id="pOnde" class="input" data-campo-onde>
            <option value="online" ${p.online !== false ? "selected" : ""}>Cardápio online e loja</option>
            <option value="loja" ${p.online === false ? "selected" : ""}>Somente na loja</option>
          </select></div>
          <div class="config-pag"><span title="Desmarque nos itens prontos (ex.: bebidas) para vender direto na Frente de caixa.">Vai para a cozinha</span><label class="interruptor"><input type="checkbox" data-campo-check="cozinha" ${p.cozinha !== false ? "checked" : ""}><span></span></label></div>
        </div>
        <div class="card painel-card">
          <div class="painel-card__topo"><h3 title="Como o produto aparece na lista para o cliente">Prévia no cardápio</h3></div>
          <div class="previa-produto" id="previaProduto">${previaProduto()}</div>
        </div>
      </aside>
    </div>

    <div class="barra-salvar">
      ${p.id ? `<button class="btn btn--sm btn--perigo-texto" data-excluir-produto>${icone("lixo", "ic--sm")} Excluir produto</button>` : `<span class="pequeno suave">Novo produto em ${nomeCategoria(p.cat)}</span>`}
      <span class="linha gap-8">
        <button class="btn btn--contorno" data-fechar-editor>Cancelar</button>
        <button class="btn btn--primario" data-salvar-produto>${p.id ? "Salvar alterações" : "Cadastrar produto"}</button>
      </span>
    </div>`;
}

/* ---------- Tamanhos com preço próprio ----------
   Um produto só (ex.: "Suco de laranja") vendido em tamanhos diferentes, cada um com o seu preço
   (300 ml R$ 8, 1 litro R$ 20). O cliente escolhe 1; o cardápio mostra "a partir de" o menor preço. */
function cartaoTamanhos() {
  const p = cardapio.produto;
  const t = p.tamanhos;
  return `
    <div class="painel-card__topo">
      <h3 title="Use quando o mesmo produto é vendido em tamanhos diferentes e cada tamanho tem o seu preço. Exemplo: Suco de laranja em 300 ml por R$ 8,00 ou 1 litro por R$ 20,00.">Tamanhos</h3>
      <button class="btn btn--contorno btn--sm" data-novo-tamanho>${icone("mais", "ic--sm")} Tamanho</button>
    </div>
    ${t.length ? `
      <div class="tamanhos-editor">
        <div class="tamanhos-editor__linha tamanhos-editor__linha--titulo"><span>Tamanho</span><span>Preço</span><span title="Desligue o tamanho que acabou. Ele some só deste produto e continua cadastrado aqui.">Disponível</span><span></span></div>
        ${t.map((x, i) => `
          <div class="tamanhos-editor__linha ${x.esgotado ? "tamanhos-editor__linha--falta" : ""}" data-tamanho="${i}">
            <input class="input" data-tam-campo="nome" value="${String(x.nome || "").replace(/"/g, "&quot;")}" maxlength="40" placeholder="${["Ex.: 300 ml", "Ex.: 1 litro", "Ex.: lata 350 ml"][i % 3]}" aria-label="Nome do tamanho">
            <div class="campo-moeda"><span>R$</span><input class="input" data-tam-campo="preco" inputmode="decimal" value="${x.preco ? Number(x.preco).toFixed(2).replace(".", ",") : ""}" placeholder="0,00" aria-label="Preço do tamanho"></div>
            <label class="interruptor" title="${x.esgotado ? "Em falta: o cliente não vê este tamanho" : "Desligue se este tamanho acabou"}"><input type="checkbox" data-tam-disponivel="${i}" ${x.esgotado ? "" : "checked"} aria-label="${estEsc(x.nome || `Tamanho ${i + 1}`)} disponível"><span></span></label>
            <button class="btn-icone btn-icone--sm" data-tirar-tamanho="${i}" aria-label="Remover tamanho" title="Remover">${icone("lixo", "ic--sm")}</button>
          </div>`).join("")}
      </div>
      ${t.some((x) => x.esgotado) ? `<span class="pequeno tamanho-em-falta">${Fomito.semTamanhoDisponivel(p)
        ? "Todos os tamanhos estão desligados: o produto inteiro some do cardápio do cliente."
        : `Em falta: ${t.filter((x) => x.esgotado).map((x) => estEsc(x.nome || "tamanho sem nome")).join(", ")}. O cliente, o garçom e o Lançar pedido não veem ${t.filter((x) => x.esgotado).length === 1 ? "este tamanho" : "estes tamanhos"}; os outros continuam à venda.`} Toque em “Salvar alterações” para valer.</span>` : ""}
      <span class="pequeno suave">${t.length === 1
        ? "Com apenas um tamanho, ele é selecionado automaticamente e aparece no nome do item no pedido (ex.: “Suco de goiaba 300 ml”)."
        : "O cliente escolhe 1 tamanho (obrigatório) e paga o preço correspondente. No cardápio aparece “a partir de” com o menor preço, e o pedido chega à cozinha com o tamanho no nome (ex.: “Suco de laranja 1 litro”)."}</span>`
      : `<p class="pequeno fraco">Preço único.</p>`}`;
}

/* ---------- Promoção (07/12, decisão do dono) ----------
   O interruptor "Promoção". Ligado, aparece o "Preço promocional" (um por tamanho, quando o produto tem tamanhos; o
   tamanho em branco continua com o preço normal). O produto aparece também na categoria automática Promoções, em
   primeiro no cardápio. Desligado, o preço promocional não é guardado e o preço normal volta na hora.
   As regras são as do servidor (promocao.js): maior que zero, menor que o normal e, ligada, pelo menos um preço. */
const moedaCampo = (v) => (v === null || v === undefined || v === "" ? "" : Number(v).toFixed(2).replace(".", ","));
const lerPromo = (texto) => (String(texto ?? "").trim() ? Fomito.valor(texto) : null);
/** O erro da promoção enquanto digita: só quando já há algum preço promocional preenchido (o "informe o preço" fica para o Salvar) */
function erroPromocaoAoDigitar(p) {
  const algum = p.tamanhos.length ? p.tamanhos.some((t) => t.precoPromo != null) : p.precoPromo != null;
  return p.promo && algum ? Fomito.promocao.conferir(p) : null;
}
function cartaoPromocao() {
  const p = cardapio.produto;
  const erro = erroPromocaoAoDigitar(p);
  return `
    <div class="painel-card__topo"><h3 title="Ligada, o produto aparece também na categoria Promoções, sempre em primeiro no cardápio, com o preço promocional. Desligada, volta ao preço normal na hora.">Promoção</h3></div>
    <div class="config-pag"><span>Produto em promoção</span><label class="interruptor"><input type="checkbox" data-campo-promo aria-label="Produto em promoção" ${p.promo ? "checked" : ""}><span></span></label></div>
    ${!p.promo ? "" : p.tamanhos.length ? `
      <div class="tamanhos-editor promo-tamanhos">
        <div class="tamanhos-editor__linha tamanhos-editor__linha--titulo"><span>Tamanho</span><span>Preço promocional</span><span></span></div>
        ${p.tamanhos.map((t, i) => `
          <div class="tamanhos-editor__linha">
            <span class="pilha gap-0 min-0"><span class="forte">${estEsc(t.nome || `Tamanho ${i + 1}`)}</span><span class="pequeno suave num">Normal ${t.preco > 0 ? moeda(t.preco) : "-"}</span></span>
            <div class="campo-moeda"><span>R$</span><input class="input" data-promo-tam="${i}" inputmode="decimal" value="${moedaCampo(t.precoPromo)}" placeholder="0,00" aria-label="Preço promocional de ${estEsc(t.nome || `Tamanho ${i + 1}`)}"></div>
            <span></span>
          </div>`).join("")}
      </div>
      <span class="pequeno suave">Deixe em branco o tamanho que continua com o preço normal.</span>`
    : `
      <div class="campo"><label for="pPrecoPromo">Preço promocional</label><div class="campo-moeda"><span>R$</span><input id="pPrecoPromo" class="input" data-promo-preco inputmode="decimal" value="${moedaCampo(p.precoPromo)}" placeholder="0,00"></div><span class="pequeno suave">Preço normal: ${p.preco > 0 ? moeda(p.preco) : "-"}. O promocional precisa ser menor.</span></div>`}
    <p class="form-erro" id="erroPromocao" ${erro ? "" : "hidden"}>${erro ? estEsc(erro) : ""}</p>`;
}
const atualizarCartaoPromocao = () => { const el = $("#cartaoPromocao"); if (el) el.innerHTML = cartaoPromocao(); atualizarPrevia(); };
/** Digitando o preço promocional: só o aviso de erro e a prévia (sem redesenhar o campo, para o cursor não pular) */
function avisoPromocaoAoDigitar() {
  const el = $("#erroPromocao");
  const erro = erroPromocaoAoDigitar(cardapio.produto);
  if (el) { el.hidden = !erro; el.textContent = erro || ""; }
}

/** Depois de mexer nos tamanhos: o campo Preço fica com o menor (e travado) e a prévia acompanha */
function precoDosTamanhos() {
  const p = cardapio.produto;
  const validos = p.tamanhos.filter((t) => t.preco > 0);
  if (validos.length) p.preco = Math.min(...validos.map((t) => t.preco));
  const campo = $("#pPreco");
  if (campo) {
    campo.disabled = p.tamanhos.length > 0;
    if (p.tamanhos.length) campo.value = validos.length ? p.preco.toFixed(2).replace(".", ",") : "";
  }
  if ($("#dicaPreco")) $("#dicaPreco").hidden = !p.tamanhos.length;
  if ($("#custoFicha")) $("#custoFicha").innerHTML = custoFicha();
  atualizarCartaoPromocao(); // os tamanhos da promoção acompanham (07/12)
}

/* ---------- Ficha técnica (ajuste 80) ----------
   Cada linha: item do estoque (escolhido da lista, nunca digitado), quanto vai em UM produto,
   o nome que o cliente vê, se aparece no cardápio e se o cliente pode tirar.
   Tirou ("sem cebola")? Aquele ingrediente não sai do estoque. */
function cartaoFicha() {
  const p = cardapio.produto;
  if (!estoqueLigado()) return cartaoIngredientes(p);
  const itens = estItens();
  const faltando = p.ficha.filter((l) => !(l.item && l.qtd > 0)).length;
  return `
    <div class="painel-card__topo">
      <h3 title="Selecione no estoque os ingredientes do produto e as quantidades. Quando o pedido entra em preparo, a baixa no estoque é feita automaticamente.">Ingredientes · ficha técnica</h3>
      <button class="btn btn--contorno btn--sm" data-linha-ficha>${icone("mais", "ic--sm")} Ingrediente</button>
    </div>
    ${!itens.length ? `<div class="aviso">${icone("info", "ic--sm")}<span>O estoque ainda está vazio. Cadastre o primeiro ingrediente aqui (opção “Cadastrar item novo” na lista) ou em <b>Estoque</b>.</span></div>` : ""}
    ${!estoqueAuto() ? `<div class="aviso aviso--info">${icone("info", "ic--sm")}<span><b>Baixa automática desligada</b> (Estoque usa a retirada do dia). A ficha serve para exibir os ingredientes ao cliente e calcular o custo do produto; as quantidades podem ser informadas depois.</span></div>`
      : faltando ? `<div class="aviso">${icone("info", "ic--sm")}<span><b>${faltando} ${faltando === 1 ? "ingrediente ainda não dá" : "ingredientes ainda não dão"} baixa.</b> Vincule cada um a um item do estoque e informe a quantidade.</span></div>` : ""}
    ${p.ficha.length ? `
      <div class="ficha">
        <div class="ficha__linha ficha__linha--titulo"><span>Item do estoque</span><span>Quantidade</span><span>Nome exibido</span><span>Para o cliente</span><span></span></div>
        ${p.ficha.map((l, i) => linhaFicha(l, i)).join("")}
      </div>` : `<p class="pequeno fraco">Nenhum ingrediente.</p>`}
    <div class="ficha__rodape" id="custoFicha">${custoFicha()}</div>`;
}

function linhaFicha(l, i) {
  const it = l.item ? estItem(l.item) : null;
  const unidade = it ? it.unidade : null;
  return `
    <div class="ficha__linha ${l.item && l.qtd > 0 && it ? "" : "ficha__linha--aviso"}" data-ficha="${i}">
      <div class="pilha min-0" style="gap:3px">
        <select class="input" data-ficha-campo="item" aria-label="Item do estoque">
          <option value="">${l.rotulo ? "Vincular ao estoque" : "Selecione o item"}</option>
          ${estItens().filter((x) => x.tipo !== "uso" || x.id === l.item).map((x) => `<option value="${x.id}" ${x.id === l.item ? "selected" : ""}>${estEsc(x.nome)} · ${Fomito.unidades.UNIDADES[x.unidade].curto}</option>`).join("")}
          <option value="novo">+ Cadastrar item novo no estoque</option>
        </select>
        ${l.item && !it ? `<span class="ficha__antigo">O item vinculado foi excluído do estoque.</span>` : ""}
      </div>
      <div class="ficha__qtd"><input class="input" data-ficha-campo="qtd" value="${l.qtd ? String(l.qtd).replace(".", ",") : ""}" inputmode="decimal" placeholder="${unidade === "g" ? "Ex.: 120" : unidade === "ml" ? "Ex.: 30" : "Ex.: 1"}" aria-label="Quantidade" ${it ? "" : "disabled"}><span>${unidade ? Fomito.unidades.UNIDADES[unidade].curto : ""}</span></div>
      <span class="ficha__rotulo ${it ? "" : "fraco"}" title="O ingrediente é exibido com o nome do item do estoque. A forma de apresentação no cardápio (ex.: “2 hambúrgueres de 100 g”) deve constar na descrição.">${it ? estEsc(it.nome) : l.rotulo ? `Antes: ${estEsc(l.rotulo)}` : "Selecione o item"}</span>
      <div class="ficha__opcoes">
        <label title="Aparece nas etiquetas do produto no cardápio"><input type="checkbox" data-ficha-check="mostra" ${l.mostra !== false ? "checked" : ""}> Mostrar no cardápio</label>
        <label title="O cliente pode tocar para retirar o ingrediente (ex.: sem cebola). Ingredientes retirados não são baixados do estoque."><input type="checkbox" data-ficha-check="tira" ${l.tira !== false ? "checked" : ""} ${l.mostra === false ? "disabled" : ""}> Cliente pode retirar</label>
      </div>
      <button class="btn-icone btn-icone--sm" data-tirar-ficha="${i}" aria-label="Remover ingrediente" title="Remover">${icone("lixo", "ic--sm")}</button>
    </div>`;
}

/* Sem o módulo de estoque (Produção, ajuste 87): a ficha é só a lista de ingredientes que o cliente vê,
   digitados à mão, com Aparece e Pode tirar. Sem quantidade, custo ou baixa. */
function cartaoIngredientes(p) {
  return `
    <div class="painel-card__topo">
      <h3 title="Ingredientes do produto, exibidos como etiquetas no cardápio. Com Cliente pode retirar marcado, o cliente pode pedir sem o ingrediente (ex.: sem cebola).">Ingredientes</h3>
      <button class="btn btn--contorno btn--sm" data-linha-ficha>${icone("mais", "ic--sm")} Ingrediente</button>
    </div>
    ${p.ficha.length ? `
      <div class="ficha ficha--simples">
        <div class="ficha__linha ficha__linha--titulo"><span>Ingrediente</span><span>Para o cliente</span><span></span></div>
        ${p.ficha.map((l, i) => `
          <div class="ficha__linha" data-ficha="${i}">
            <input class="input" data-ficha-campo="rotulo" value="${estEsc(l.rotulo || "")}" maxlength="60" placeholder="Ex.: Cebola" aria-label="Ingrediente">
            <div class="ficha__opcoes">
              <label title="Aparece nas etiquetas do produto no cardápio"><input type="checkbox" data-ficha-check="mostra" ${l.mostra !== false ? "checked" : ""}> Mostrar no cardápio</label>
              <label title="O cliente pode tocar para retirar o ingrediente (ex.: sem cebola)"><input type="checkbox" data-ficha-check="tira" ${l.tira !== false ? "checked" : ""} ${l.mostra === false ? "disabled" : ""}> Cliente pode retirar</label>
            </div>
            <button class="btn-icone btn-icone--sm" data-tirar-ficha="${i}" aria-label="Remover ingrediente" title="Remover">${icone("lixo", "ic--sm")}</button>
          </div>`).join("")}
      </div>` : `<p class="pequeno fraco">Nenhum ingrediente.</p>`}`;
}

/* Custo do produto pela ficha (custo médio das compras) e a margem sobre o preço */
function custoFicha() {
  const p = cardapio.produto;
  const linhas = p.ficha.filter((l) => l.item && l.qtd > 0 && estItem(l.item));
  if (!linhas.length) return `<span class="pequeno fraco">Com a ficha preenchida, o custo de produção aparece aqui.</span>`;
  const semCusto = linhas.filter((l) => !estItem(l.item).custo).length;
  const custo = linhas.reduce((s, l) => s + l.qtd * estItem(l.item).custo, 0);
  const preco = Number(p.preco) || 0;
  const margem = preco > 0 ? Math.round(((preco - custo) / preco) * 100) : null;
  return `
    <div class="ficha__custo">
      <span>Custo dos ingredientes <b>${moeda(custo)}</b></span>
      ${preco ? `<span>Preço <b>${moeda(preco)}</b></span>` : ""}
      ${margem !== null && custo > 0 ? `<span>Margem <b class="${margem < 50 ? "texto-laranja" : "texto-verde"}">${margem}%</b></span>` : ""}
    </div>
    ${semCusto ? `<span class="pequeno fraco">${semCusto} item(ns) ainda sem custo: o custo é registrado com a primeira compra lançada.</span>` : ""}`;
}

const atualizarFicha = () => { const el = $("#cartaoFicha"); if (el) el.innerHTML = cartaoFicha(); atualizarPrevia(); };

/* Adicionais do produto: os da categoria; desmarque os que este produto não oferece
   (ex.: categoria Marmitas com todos os extras, e cada marmita mostra só os seus) */
function cartaoAdicionaisProduto() {
  const p = cardapio.produto;
  const daCategoria = dados.adicionais[p.cat] || [];
  return `
    <div class="painel-card__topo"><h3 title="Itens opcionais cobrados à parte (ex.: bacon extra). Mantenha marcados apenas os que este produto oferece.">Adicionais</h3><button class="link pequeno sem-quebra" data-ir-adicionais>Gerenciar adicionais</button></div>
    ${daCategoria.map((a) => `<label class="config-pag check-linha"><span class="linha gap-10"><input type="checkbox" data-adicional-cat="${a.id}" ${p.adicionaisFora.includes(a.id) ? "" : "checked"}> ${a.nome}</span><span class="num suave">+ ${moeda(a.preco)}</span></label>`).join("")
      || `<p class="pequeno fraco">A categoria ${nomeCategoria(p.cat)} ainda não tem adicionais.</p>`}`;
}

/* Item incluso no preço: o cliente escolhe 1 produto de outra categoria sem pagar a mais
   (ex.: Jantinha com direito a 1 espeto da categoria Espetos). Obrigatório para o cliente.
   O cartão mostra, ao lado, como a escolha aparece para o cliente. */
function cartaoInclusoProduto() {
  const p = cardapio.produto;
  const e = p.escolha || null;
  const daCategoria = e ? dados.produtos.filter((x) => x.cat === e.cat && x.id !== p.id) : [];
  const fora = e?.fora || [];
  return `
    <div class="painel-card__topo"><h3 title="Use quando o preço deste produto já inclui um item de outra categoria, escolhido pelo cliente. Exemplo: a Jantinha inclui 1 espeto, e o cliente escolhe qual deseja, sem custo adicional.">Item incluso no preço</h3></div>
    <div class="form-grade">
      <div class="campo"><label for="pInclusoCat">Categoria do item incluso</label><select id="pInclusoCat" class="input" data-incluso-cat>
        <option value="">Sem item incluso</option>
        ${dados.categorias.filter((c) => c.id !== p.cat).map((c) => `<option value="${Fomito.esc(c.id)}" ${e?.cat === c.id ? "selected" : ""}>${Fomito.esc(c.nome)}</option>`).join("")}
      </select></div>
      ${e ? `<div class="campo"><label for="pInclusoTitulo">Pergunta exibida ao cliente</label><input id="pInclusoTitulo" class="input" data-incluso-titulo maxlength="60" value="${String(e.titulo || "").replace(/"/g, "&quot;")}" placeholder="Ex.: Qual espeto você deseja?"></div>` : ""}
    </div>
    ${e ? `
      <div class="incluso-corpo">
        <div class="pilha gap-4 min-0">
          <span class="forte" style="font-size:14px" title="Desmarque as opções que não se aplicam a este produto. Itens indisponíveis são ocultados automaticamente para o cliente.">Opções disponíveis ao cliente</span>
          <div class="incluso-lista">
            ${daCategoria.map((x) => `<label class="check-linha incluso-lista__item"><input type="checkbox" data-incluso-fora="${x.id}" ${fora.includes(x.id) ? "" : "checked"}><span>${x.nome}</span>${x.esgotado ? `<span class="tag tag--cinza">indisponível</span>` : ""}</label>`).join("")
              || `<p class="pequeno fraco">A categoria escolhida ainda não tem produtos.</p>`}
          </div>
        </div>
        <div class="incluso-previa" id="previaIncluso">${previaIncluso()}</div>
      </div>` : ""}`;
}

/* Como a escolha aparece no produto para o cliente (mesmo texto do cardápio) */
function previaIncluso() {
  const p = cardapio.produto;
  const e = p.escolha;
  if (!e) return "";
  const fora = e.fora || [];
  const opcoes = dados.produtos.filter((x) => x.cat === e.cat && x.id !== p.id && !x.esgotado && !fora.includes(x.id));
  return `
    <span class="incluso-previa__rotulo">${icone("usuario", "ic--sm")} Como o cliente vê no produto</span>
    <div class="incluso-previa__caixa">
      <div class="forte">${estEsc(e.titulo || "Escolha uma opção")} <span class="incluso-previa__selo">Obrigatório</span></div>
      <span class="pequeno suave">Escolha 1 · já está no preço, sem pagar a mais</span>
      ${opcoes.slice(0, 3).map((x) => `<div class="incluso-previa__opcao"><span class="incluso-previa__radio"></span><span>${estEsc(x.nome)}</span><span class="pequeno suave">incluso</span></div>`).join("")
        || `<span class="pequeno fraco">Nenhum item marcado: o cliente não conseguirá pedir este produto.</span>`}
      ${opcoes.length > 3 ? `<span class="pequeno fraco">e mais ${opcoes.length - 3}</span>` : ""}
    </div>`;
}

function galeriaEditor() {
  const p = cardapio.produto;
  return `
    ${p.fotos.map((f, i) => `
      <div class="foto-editor ${i === 0 ? "foto-editor--capa" : ""}">
        <div class="foto-editor__imagem">${Fomito.imagemFoto(f, p.cat)}
          ${i === 0 ? `<span class="foto-editor__selo">Capa</span>` : ""}
          <span class="foto-editor__acoes">
            ${i > 0 ? `<button data-capa="${i}" title="Usar como capa">${icone("estrela", "ic--sm")}</button>` : ""}
            <button data-remover-foto="${i}" title="Remover foto">${icone("lixo", "ic--sm")}</button>
          </span>
        </div>
        <input class="input foto-editor__legenda" data-legenda="${i}" value="${Fomito.esc(f.legenda || "")}" placeholder="${i === 0 ? "Foto principal" : "Legenda (ex.: foto da casa)"}">
      </div>`).join("")}
    ${p.fotos.length < 8 ? `
      <label class="foto-editor foto-editor--nova" for="novaFoto">
        <span class="foto-editor__imagem">${icone("fotos")}<b>Adicionar fotos</b><span class="pequeno suave">JPG ou PNG</span></span>
      </label>
      <input type="file" id="novaFoto" accept="image/*" multiple hidden>` : ""}`;
}

function previaProduto() {
  const p = cardapio.produto;
  return `
    <div class="previa-produto__foto">${Fomito.imagemFoto(p.fotos[0], p.cat)}${p.fotos.length > 1 ? `<span class="previa-produto__qtd">${icone("fotos", "ic--sm")} 1/${p.fotos.length}</span>` : ""}</div>
    <div class="previa-produto__corpo">
      <strong>${p.nome || "Nome do produto"}</strong>
      <span class="pequeno suave">${p.desc || "A descrição aparece aqui."}</span>
      <div class="linha gap-6 quebra">${p.ficha.filter((l) => l.mostra !== false).map((l) => l.rotulo || estItem(l.item)?.nome).filter(Boolean).slice(0, 4).map((i) => `<span class="tag tag--cinza">${estEsc(i)}</span>`).join("")}</div>
      ${Fomito.tamanhosDo(p).filter((t) => t.nome && t.preco > 0).length > 1 ? `<span class="pequeno" style="color:var(--roxo);font-weight:600">${Fomito.tamanhosDo(p).filter((t) => t.nome && t.preco > 0).map(Fomito.nomeTamanho).join(" · ")}</span>` : ""}
      <span class="preco">${(p.tamanhos || []).some((t) => t.preco > 0) ? Fomito.precoDePor({ ...p, tamanhos: p.tamanhos.filter((t) => t.preco > 0) }) : Fomito.precoDePor({ ...p, preco: Number(p.preco) || 0 })}${Fomito.etiquetaPromocao(p)}</span>
    </div>`;
}

const atualizarPrevia = () => { const el = $("#previaProduto"); if (el) el.innerHTML = previaProduto(); };
const atualizarGaleria = () => renderCardapio(); // redesenha fotos, contador e prévia

async function salvarProduto() {
  const p = cardapio.produto;
  if (p.nome.trim().length < 2) return toast("Informe o nome do produto", "info");
  /* Tamanhos: linha toda vazia sai; meio preenchida pede o que falta */
  p.tamanhos = p.tamanhos.map((t) => ({ ...t, nome: String(t.nome || "").trim() })).filter((t) => t.nome || t.preco > 0);
  const semPreco = p.tamanhos.find((t) => !(t.preco > 0));
  if (semPreco) return toast(`Informe o preço do tamanho ${semPreco.nome}`, "info");
  if (p.tamanhos.some((t) => !t.nome)) return toast("Informe o nome de cada tamanho (ex.: 300 ml)", "info");
  const nomesTam = p.tamanhos.map((t) => t.nome.toLowerCase());
  if (new Set(nomesTam).size !== nomesTam.length) return toast("Há dois tamanhos com o mesmo nome. Altere um deles.", "info");
  if (p.tamanhos.length) p.preco = Math.min(...p.tamanhos.map((t) => t.preco));
  if (Fomito.semTamanhoDisponivel(p)) p.esgotado = true; // como o servidor (loja.js)
  if (!(p.preco > 0)) return toast("Informe o preço do produto", "info");
  /* Promoção (07/12): ligada, confere como o servidor; desligada, o preço promocional não é guardado */
  if (p.promo) {
    const erroPromo = Fomito.promocao.conferir(p);
    if (erroPromo) { atualizarCartaoPromocao(); return toast(erroPromo, "info"); }
  } else {
    p.promo = false;
    p.precoPromo = undefined; // some do JSON (o Object.assign abaixo também tira do produto gravado)
    p.tamanhos.forEach((t) => delete t.precoPromo);
  }
  /* Ficha técnica: linha ligada ao estoque precisa da quantidade (senão não dá baixa) */
  p.ficha = p.ficha.filter((l) => l.item || (l.rotulo || "").trim());
  /* Sem a quantidade ainda (ex.: não sabe quantos gramas): salva, mas aquele ingrediente não baixa até completar */
  const semQtd = p.ficha.filter((l) => l.item && !(l.qtd > 0)).length;
  p.ficha.forEach((l) => { if (l.item) l.rotulo = estItem(l.item)?.nome || l.rotulo; });
  p.ingredientes = [...new Set(p.ficha.filter((l) => l.mostra !== false && l.rotulo).map((l) => l.rotulo))];
  p.fixos = [...new Set(p.ficha.filter((l) => l.mostra !== false && l.tira === false && l.rotulo).map((l) => l.rotulo))];
  if (semQtd && estoqueLigado()) setTimeout(() => toast(`${semQtd} ingrediente(s) sem quantidade: a baixa no estoque só ocorre após o preenchimento`, "info"), 600);
  /* Sem foto fica sem foto: o cardápio mostra o fundo provisório até o restaurante colocar uma */
  const { entrega, local, ...produto } = p;
  /* Trocou de categoria: vai para o fim da categoria nova (produto novo já entra no fim da categoria dele) */
  const trocouCategoria = !!produto.id && Fomito.produto(produto.id).cat !== produto.cat;
  if (produto.id) Object.assign(Fomito.produto(produto.id), produto);
  else dados.produtos.push({ ...produto, id: Math.max(0, ...dados.produtos.map((x) => x.id)) + 1 });
  if (trocouCategoria) paraOFimDaCategoria(dados.produtos, [produto.id]);
  await Fomito.salvarCardapio();
  cardapio.produto = null;
  cardapio.filtro = produto.cat;
  renderCardapio();
  toast(trocouCategoria ? `${produto.nome} salvo no fim da categoria ${nomeCategoria(produto.cat)}` : `${produto.nome} salvo no cardápio`, "check");
}

/* ---------- 4. CLIQUES E DIGITAÇÃO ---------- */
const secaoCardapio = () => $('[data-secao="cardapio"].secao');

document.addEventListener("click", async (e) => {
  if (!secaoCardapio().contains(e.target)) return;
  const alvo = (sel) => e.target.closest(sel);

  if (alvo("[data-aba-cardapio]")) { cardapio.aba = alvo("[data-aba-cardapio]").dataset.abaCardapio; return renderCardapio(); }
  if (alvo("[data-filtro-cardapio]")) { cardapio.filtro = alvo("[data-filtro-cardapio]").dataset.filtroCardapio; cardapio.filtroFicha = false; return renderCardapio(); }
  if (alvo("[data-filtro-ficha]")) { cardapio.filtroFicha = !cardapio.filtroFicha; cardapio.filtro = "todas"; return renderCardapio(); }
  if (alvo("[data-estoque-adicional]")) { const [cat, id] = alvo("[data-estoque-adicional]").dataset.estoqueAdicional.split(","); return ligarAdicional(cat, id); }
  if (alvo("[data-linha-ficha]")) {
    cardapio.produto.ficha.push({ item: null, qtd: null, rotulo: "", mostra: true, tira: true });
    atualizarFicha();
    const nova = $(`[data-ficha="${cardapio.produto.ficha.length - 1}"]`);
    return estoqueLigado() ? $(".sel__botao", nova)?.click() : $('[data-ficha-campo="rotulo"]', nova)?.focus();
  }
  if (alvo("[data-novo-tamanho]")) {
    const p = cardapio.produto;
    const usados = new Set(p.tamanhos.map((t) => t.id));
    let n = p.tamanhos.length + 1;
    while (usados.has(`t${n}`)) n++;
    mudarTamanhos(() => p.tamanhos.push({ id: `t${n}`, nome: "", preco: 0 }));
    return $(`[data-tamanho="${p.tamanhos.length - 1}"] [data-tam-campo="nome"]`)?.focus();
  }
  if (alvo("[data-tirar-tamanho]")) {
    return mudarTamanhos((p) => p.tamanhos.splice(Number(alvo("[data-tirar-tamanho]").dataset.tirarTamanho), 1));
  }
  if (alvo("[data-tirar-ficha]")) { cardapio.produto.ficha.splice(Number(alvo("[data-tirar-ficha]").dataset.tirarFicha), 1); return atualizarFicha(); }
  /* "Disponível" da categoria inteira (Deixar todos disponíveis / indisponíveis). Fica no CLIQUE: o ouvinte de
     "change" nunca dispara em botão (07/12). */
  if (alvo("[data-disponivel-categoria]") && cardapio.filtro !== "todas") {
    const disponivel = alvo("[data-disponivel-categoria]").dataset.disponivelCategoria === "1";
    const total = disponivelDaCategoria(dados.produtos, cardapio.filtro, disponivel);
    await Fomito.salvarCardapio();
    renderCardapio();
    return toast(`${nomeCategoria(cardapio.filtro)}: ${total} ${total === 1 ? "produto" : "produtos"} ${disponivel ? (total === 1 ? "disponível" : "disponíveis") : (total === 1 ? "indisponível (some do cardápio do cliente)" : "indisponíveis (somem do cardápio do cliente)")}`, disponivel ? "check" : "info");
  }
  if (alvo("[data-novo-produto]")) return abrirEditor(null);
  if (alvo("[data-mover-produto]")) {
    const botao = alvo("[data-mover-produto]");
    const [id, passo] = botao.dataset.moverProduto.split(",").map(Number);
    const p = Fomito.produto(id);
    const atual = dados.produtos.filter((x) => x.cat === p.cat).indexOf(p);
    return moverProduto(id, atual + passo, `[data-mover-produto="${botao.dataset.moverProduto}"]`);
  }
  if (alvo("[data-sem-abrir]")) return;
  if (alvo("[data-editar-produto]")) return abrirEditor(Number(alvo("[data-editar-produto]").dataset.editarProduto));

  /* Categorias, adicionais e vitrine */
  if (alvo("[data-mover-categoria]")) {
    const [i, passo] = alvo("[data-mover-categoria]").dataset.moverCategoria.split(",").map(Number);
    return moverCategoria(i, i + passo, `[data-mover-categoria="${i + passo},${passo}"]`);
  }
  if (alvo("[data-escolher-icone-nova]")) {
    const escolhido = await escolherIcone("Ícone da nova categoria", cardapio.iconeNova || Fomito.sugerirIconeCategoria($("#novaCategoria").value));
    if (!escolhido) return;
    cardapio.iconeNova = escolhido; cardapio.iconeNovaEscolhido = true; cardapio.nomeNova = $("#novaCategoria").value;
    return renderCardapio();
  }
  if (alvo("[data-editar-categoria]")) return editarCategoria(alvo("[data-editar-categoria]").dataset.editarCategoria);
  if (alvo("[data-excluir-categoria]")) return excluirCategoria(alvo("[data-excluir-categoria]").dataset.excluirCategoria);
  if (alvo("[data-criar-categoria]")) {
    const nome = $("#novaCategoria").value.trim();
    if (!nome) return toast("Informe o nome da categoria", "info");
    if (Fomito.promocao.nomeReservado(nome)) return toast(AVISO_PROMOCOES, "info");
    let id = nome.toLowerCase().normalize("NFD").replace(/[^\w]/g, "") || "categoria";
    while (dados.categorias.some((c) => c.id === id)) id += "2";
    novaCategoriaSemAdicionaisAntigos(dados, { id, nome, icone: cardapio.iconeNova || Fomito.sugerirIconeCategoria(nome) });
    cardapio.nomeNova = ""; cardapio.iconeNova = null; cardapio.iconeNovaEscolhido = false;
    await Fomito.salvarCardapio();
    renderCardapio();
    return toast(`Categoria ${nome} criada`, "check");
  }
  if (alvo("[data-novo-adicional]")) {
    const cat = alvo("[data-novo-adicional]").dataset.novoAdicional;
    const r = await Fomito.dialogo({
      titulo: "Novo adicional",
      texto: `Item opcional que o cliente pode selecionar nos produtos de <b>${nomeCategoria(cat)}</b>, cobrado pelo valor abaixo.`,
      campos: [
        { id: "nome", rotulo: "Nome", placeholder: "Ex.: Bacon extra", obrigatorio: true, max: 50 },
        { id: "preco", rotulo: "Valor adicional", placeholder: "Ex.: 5,00", tipo: "moeda", obrigatorio: true, max: 10,
          validar: (v) => (/\d/.test(v) && Fomito.valor(v) >= 0 ? null : "Informe um preço válido (ex.: 5,00).") },
      ],
      confirmar: "Adicionar",
    });
    if (!r) return;
    const nome = r.nome;
    const preco = Math.round(Fomito.valor(r.preco) * 100) / 100;
    let id = nome.toLowerCase().normalize("NFD").replace(/[^\w]/g, "") || "adicional";
    while ((dados.adicionais[cat] || []).some((a) => a.id === id)) id += "2";
    (dados.adicionais[cat] ||= []).push({ id, nome, preco });
    await Fomito.salvarCardapio();
    renderCardapio();
    return toast(`${nome} adicionado`, "check");
  }
  if (alvo("[data-editar-adicional]")) {
    const [cat, id] = alvo("[data-editar-adicional]").dataset.editarAdicional.split(",");
    const a = (dados.adicionais[cat] || []).find((x) => x.id === id);
    if (!a) return;
    const r = await Fomito.dialogo({
      titulo: "Editar adicional",
      texto: `Item opcional dos produtos de <b>${nomeCategoria(cat)}</b>.`,
      campos: [
        { id: "nome", rotulo: "Nome", valor: a.nome, placeholder: "Ex.: Bacon extra", obrigatorio: true, max: 50 },
        { id: "preco", rotulo: "Valor adicional", valor: Number(a.preco).toFixed(2).replace(".", ","), placeholder: "Ex.: 5,00", tipo: "moeda", obrigatorio: true, max: 10,
          validar: (v) => (/\d/.test(v) && Fomito.valor(v) >= 0 ? null : "Informe um preço válido (ex.: 5,00).") },
      ],
      confirmar: "Salvar",
    });
    if (!r) return;
    a.nome = r.nome;
    a.preco = Math.round(Fomito.valor(r.preco) * 100) / 100;
    await Fomito.salvarCardapio();
    renderCardapio();
    return toast(`${a.nome} atualizado`, "check");
  }
  if (alvo("[data-remover-adicional]")) {
    const [cat, id] = alvo("[data-remover-adicional]").dataset.removerAdicional.split(",");
    dados.adicionais[cat] = (dados.adicionais[cat] || []).filter((a) => a.id !== id);
    await Fomito.salvarCardapio();
    renderCardapio();
    return toast("Adicional excluído", "lixo");
  }
  if (alvo("[data-mover-slide]")) {
    const [i, passo] = alvo("[data-mover-slide]").dataset.moverSlide.split(",").map(Number);
    return moverSlide(i, i + passo, `[data-mover-slide="${i + passo},${passo}"]`);
  }
  if (alvo("[data-trocar-slide]")) {
    const entrada = $("#trocarSlide");
    entrada.dataset.indice = alvo("[data-trocar-slide]").dataset.trocarSlide;
    return entrada.click();
  }
  if (alvo("[data-editar-slide]")) return editarSlide(Number(alvo("[data-editar-slide]").dataset.editarSlide));
  if (alvo("[data-remover-slide]")) {
    const i = Number(alvo("[data-remover-slide]").dataset.removerSlide);
    if (!(await Fomito.confirmar("Remover imagem da vitrine?", `“${Fomito.esc(dados.lanchonete.vitrine[i]?.titulo || "Imagem")}” deixará de aparecer no topo do cardápio.`, "Remover imagem"))) return;
    dados.lanchonete.vitrine.splice(i, 1);
    await Fomito.salvarCardapio();
    renderCardapio();
    return toast("Imagem removida da vitrine", "lixo");
  }

  /* Editor de produto */
  if (alvo("[data-fechar-editor]")) { cardapio.produto = null; return renderCardapio(); }
  if (alvo("[data-ir-adicionais]")) { cardapio.produto = null; cardapio.aba = "adicionais"; return renderCardapio(); }
  if (alvo("[data-salvar-produto]")) return salvarProduto();
  if (alvo("[data-excluir-produto]")) {
    const p = cardapio.produto;
    if (!(await Fomito.confirmar(`Remover ${p.nome}?`, "O produto será removido do cardápio. Os pedidos anteriores continuarão exibindo o nome dele.", "Remover produto"))) return;
    dados.produtos.splice(dados.produtos.findIndex((x) => x.id === p.id), 1);
    await Fomito.salvarCardapio();
    cardapio.produto = null;
    renderCardapio();
    return toast(`${p.nome} removido do cardápio`, "lixo");
  }
  if (alvo("[data-capa]")) {
    const fotos = cardapio.produto.fotos;
    fotos.unshift(...fotos.splice(Number(alvo("[data-capa]").dataset.capa), 1));
    return atualizarGaleria();
  }
  if (alvo("[data-remover-foto]")) { cardapio.produto.fotos.splice(Number(alvo("[data-remover-foto]").dataset.removerFoto), 1); return atualizarGaleria(); }
});

document.addEventListener("input", (e) => {
  if (!secaoCardapio().contains(e.target)) return;
  const t = e.target;
  if (t.id === "novaCategoria") {
    cardapio.nomeNova = t.value;
    if (!cardapio.iconeNovaEscolhido) {
      cardapio.iconeNova = Fomito.sugerirIconeCategoria(t.value);
      $("#iconeNovaCategoria").innerHTML = icone(cardapio.iconeNova);
    }
    return;
  }
  if (t.id === "buscaCardapio") {
    cardapio.busca = t.value;
    renderCardapio();
    const campo = $("#buscaCardapio");
    campo.focus();
    campo.setSelectionRange(campo.value.length, campo.value.length);
    return;
  }
  const p = cardapio.produto;
  if (!p) return;
  /* Promoção (07/12): o preço promocional (do produto ou de um tamanho), sem redesenhar o campo */
  if (t.hasAttribute("data-promo-preco") || t.dataset.promoTam != null) {
    if (t.dataset.promoTam != null) p.tamanhos[Number(t.dataset.promoTam)].precoPromo = lerPromo(t.value);
    else p.precoPromo = lerPromo(t.value);
    avisoPromocaoAoDigitar();
    return atualizarPrevia();
  }
  if (t.dataset.campo === "preco") p.preco = Fomito.valor(t.value);
  else if (t.dataset.campo) p[t.dataset.campo] = t.value;
  if (t.hasAttribute("data-campo-onde")) p.online = t.value !== "loja"; // "Onde aparece" (Etapa 3)
  if (t.dataset.campo === "desc") $("#contaDesc").textContent = `${t.value.length}/200`;
  if (t.dataset.legenda) p.fotos[t.dataset.legenda].legenda = t.value;
  /* Tamanhos: nome e preço (sem redesenhar, para o cursor não pular) */
  const linhaT = t.closest("[data-tamanho]");
  if (linhaT && t.dataset.tamCampo) {
    const tam = p.tamanhos[Number(linhaT.dataset.tamanho)];
    if (t.dataset.tamCampo === "preco") tam.preco = Fomito.valor(t.value);
    else tam.nome = t.value;
    return precoDosTamanhos();
  }
  if (t.hasAttribute("data-incluso-titulo") && p.escolha) { p.escolha.titulo = t.value; if ($("#previaIncluso")) $("#previaIncluso").innerHTML = previaIncluso(); }
  /* Ficha técnica: quantidade e nome no cardápio (sem redesenhar, para o cursor não pular) */
  const linhaF = t.closest("[data-ficha]");
  if (linhaF && (t.dataset.fichaCampo === "qtd" || t.dataset.fichaCampo === "rotulo")) {
    const l = p.ficha[Number(linhaF.dataset.ficha)];
    if (t.dataset.fichaCampo === "qtd") { const q = estNum(t.value); l.qtd = q > 0 ? q : null; linhaF.classList.toggle("ficha__linha--aviso", !(l.item && l.qtd > 0)); }
    else { l.rotulo = t.value; if (!estoqueLigado()) { l.item = null; l.qtd = null; } } // sem estoque: o nome digitado é o ingrediente
    if ($("#custoFicha")) $("#custoFicha").innerHTML = custoFicha();
  }
  if (t.dataset.campo === "preco" && $("#custoFicha")) $("#custoFicha").innerHTML = custoFicha();
  if (t.dataset.campo === "preco" && p.promo) return atualizarCartaoPromocao(); // o "Preço normal" da promoção acompanha
  atualizarPrevia();
});

document.addEventListener("change", async (e) => {
  if (!secaoCardapio().contains(e.target)) return;
  const t = e.target;
  if (t.matches?.(SELETOR_POSICAO)) return t.dataset.teclado ? undefined : aplicarPosicao(t); // teclado: espera Enter ou sair do campo
  if (t.dataset.mostrarSlide) {
    dados.lanchonete.vitrine[Number(t.dataset.mostrarSlide)].oculto = !t.checked;
    await Fomito.salvarCardapio();
    return toast(t.checked ? "Imagem exibida no cardápio" : "Imagem ocultada no cardápio", "fotos");
  }
  if (t.dataset.disponivel) {
    const p = Fomito.produto(Number(t.dataset.disponivel));
    const voltamTamanhos = t.checked && Fomito.semTamanhoDisponivel(p);
    mudarDisponivel(p, t.checked);
    await Fomito.salvarCardapio();
    if (voltamTamanhos) renderCardapio(); // o "Em falta" da linha sai
    return toast(t.checked ? `${p.nome} disponível novamente no cardápio` :`${p.nome} indisponível (some do cardápio do cliente)`, t.checked ? "check" : "info");
  }
  /* Tamanho em falta: liga e desliga só aquele tamanho deste produto */
  if (t.dataset.tamDisponivel != null && cardapio.produto) {
    const i = Number(t.dataset.tamDisponivel);
    mudarTamanhos((p) => { if (t.checked) delete p.tamanhos[i].esgotado; else p.tamanhos[i].esgotado = true; });
    return $(`[data-tam-disponivel="${i}"]`)?.focus();
  }
  if (t.dataset.campo === "cat") return renderCardapio(); // troca a lista de adicionais
  /* Promoção (07/12): ligou, aparece o preço promocional (e o foco vai para ele); desligou, o campo some */
  if (t.hasAttribute("data-campo-promo") && cardapio.produto) {
    cardapio.produto.promo = t.checked;
    atualizarCartaoPromocao();
    if (t.checked) $("#cartaoPromocao [data-promo-preco], #cartaoPromocao [data-promo-tam]")?.focus();
    else $("#cartaoPromocao [data-campo-promo]")?.focus();
    return;
  }
  /* Item incluso no preço: categoria escolhida e o que fica de fora */
  if (t.hasAttribute("data-incluso-cat") && cardapio.produto) {
    const pr = cardapio.produto;
    pr.escolha = t.value ? { titulo: pr.escolha?.titulo || `Escolha seu item de ${nomeCategoria(t.value)}`, cat: t.value, fora: [] } : null;
    $("#cartaoIncluso").innerHTML = cartaoInclusoProduto();
    return;
  }
  if (t.dataset.inclusoFora && cardapio.produto?.escolha) {
    const id = Number(t.dataset.inclusoFora);
    const e = cardapio.produto.escolha;
    e.fora = t.checked ? (e.fora || []).filter((x) => x !== id) : [...new Set([...(e.fora || []), id])];
    if ($("#previaIncluso")) $("#previaIncluso").innerHTML = previaIncluso();
    return;
  }
  /* Ficha técnica: escolheu o item (ou "cadastrar novo") e as opções para o cliente */
  const linhaF = t.closest("[data-ficha]");
  if (linhaF && t.dataset.fichaCampo === "item") {
    const l = cardapio.produto.ficha[Number(linhaF.dataset.ficha)];
    let id = t.value;
    if (id === "novo") {
      const novo = await janelaItemEstoque(null, { nome: l.rotulo || "" });
      id = novo ? novo.id : l.item || "";
    }
    l.item = id ? Number(id) : null;
    /* O ingrediente que o cliente vê é o nome exato do item do estoque (ajuste 83) */
    if (l.item) l.rotulo = estItem(l.item)?.nome || l.rotulo;
    atualizarFicha();
    if (l.item && !l.qtd) $(`[data-ficha="${linhaF.dataset.ficha}"] [data-ficha-campo="qtd"]`)?.focus();
    return;
  }
  if (linhaF && t.dataset.fichaCheck) {
    const l = cardapio.produto.ficha[Number(linhaF.dataset.ficha)];
    l[t.dataset.fichaCheck] = t.checked;
    if (t.dataset.fichaCheck === "mostra" && !t.checked) l.tira = false;
    if (t.dataset.fichaCheck === "mostra" && t.checked) l.tira = true;
    return atualizarFicha();
  }
  if (t.dataset.adicionalCat) {
    const id = t.dataset.adicionalCat;
    const fora = cardapio.produto.adicionaisFora;
    cardapio.produto.adicionaisFora = t.checked ? fora.filter((x) => x !== id) : [...new Set([...fora, id])];
    return;
  }
  if (t.dataset.campoCheck) {
    const chave = t.dataset.campoCheck;
    if (chave === "disponivel") { mudarDisponivel(cardapio.produto, t.checked); redesenharTamanhos(); }
    else cardapio.produto[chave] = t.checked;
  }
  /* Fotos enviadas pelo dono: diminuídas aqui; o servidor guarda quando salvar */
  /* Trocar imagem pelo cartão: abre o editor já com a foto nova na prévia (só vale ao salvar) */
  if (t.id === "trocarSlide") {
    const arquivo = t.files[0];
    const indice = Number(t.dataset.indice);
    t.value = "";
    if (!arquivo) return;
    let src;
    try { src = await Fomito.lerImagem(arquivo); } catch (err) { return toast(err.message, "info"); }
    return editarSlide(indice, null, src);
  }
  if (t.id === "novaFoto" || t.id === "novoSlide") {
    for (const arquivo of [...t.files]) {
      const src = await Fomito.lerImagem(arquivo);
      if (t.id === "novaFoto") { cardapio.produto.fotos.push({ src, legenda: "" }); atualizarGaleria(); }
      else {
        /* Imagem nova: já abre o editor para dar título e frase antes de publicar */
        await editarSlide(null, { src, titulo: "", texto: "" });
      }
    }
  }
});

/* Seletor de posição (Produtos, Categorias e Vitrine) pelo teclado: Enter confirma, Esc desfaz, outras teclas só mudam o valor (sem mover) */
document.addEventListener("keydown", (e) => {
  const sel = e.target.closest?.(SELETOR_POSICAO);
  if (!sel || !secaoCardapio().contains(sel)) return;
  if (e.key === "Enter") { e.preventDefault(); return aplicarPosicao(sel); }
  if (e.key === "Escape") { delete sel.dataset.teclado; sel.value = sel.dataset.atual; return; }
  /* Espaço, Alt+seta e F4 abrem a lista: escolher nela e confirmar já vale, como no mouse */
  if (e.key === " " || e.key === "F4" || e.altKey) { delete sel.dataset.teclado; return; }
  if (e.key !== "Tab" && e.key !== "Shift") sel.dataset.teclado = "1";
});
/* Mouse ou toque: escolher na lista aberta já confirma */
document.addEventListener("pointerdown", (e) => { const sel = e.target.closest?.(SELETOR_POSICAO); if (sel) delete sel.dataset.teclado; });
/* Saiu do seletor com o valor mudado: aplica e devolve o foco para onde a pessoa foi (se for um controle da lista) */
document.addEventListener("focusout", (e) => {
  const sel = e.target.closest?.(SELETOR_POSICAO);
  if (!sel || !secaoCardapio().contains(sel) || sel.value === sel.dataset.atual) return;
  aplicarPosicao(sel, seletorDoFoco(e.relatedTarget));
});



/* Categoria nova começa sem adicionais (revisão independente). O cardápio pode guardar listas de adicionais de
   categorias que já não existem (ex.: "lanches", "bebidas", "sucos-1l", de cargas antigas); elas não aparecem em
   nenhuma tela. Se o id da categoria nova coincidir com uma delas (o id vem do nome), a lista antiga seria herdada
   em silêncio: ela é apagada, como já acontece com os adicionais de uma categoria excluída. */
function novaCategoriaSemAdicionaisAntigos(cardapioDados, categoria) {
  if (cardapioDados.adicionais && Object.prototype.hasOwnProperty.call(cardapioDados.adicionais, categoria.id)) delete cardapioDados.adicionais[categoria.id];
  cardapioDados.categorias.push(categoria);
  return categoria;
}

/* ---------- Categorias: galeria de ícones, editar e excluir ---------- */
function janelaCategoria(conteudo) {
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.innerHTML = `<div class="folha" style="--largura:460px;display:flex;flex-direction:column;gap:14px">${conteudo}</div>`;
  document.body.appendChild(camada);
  return camada;
}
const gradeIcones = (atual, sugerido) => `
  <div class="grade-icones" role="radiogroup" aria-label="Ícones">
    ${Fomito.ICONES_CATEGORIA.map((n) => `<button type="button" class="grade-icones__item ${n === atual ? "ativo" : ""}" data-icone-opcao="${n}" role="radio" aria-checked="${n === atual}" title="${n}">${icone(n)}${n === sugerido ? '<span class="grade-icones__sugerido">sugerido</span>' : ""}</button>`).join("")}
  </div>`;

/** Galeria de ícones; devolve o nome escolhido (ou null) */
function escolherIcone(titulo, atual) {
  return new Promise((ok) => {
    let escolhido = atual;
    const camada = janelaCategoria(`
      <div class="folha__topo"><h2>${titulo}</h2><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
      ${gradeIcones(atual, null)}
      <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} Usar este ícone</button>`);
    const fim = (v) => { camada.remove(); ok(v); };
    camada.addEventListener("click", (e) => {
      if (e.target === camada || e.target.closest("[data-fechar]")) return fim(null);
      const op = e.target.closest("[data-icone-opcao]");
      if (op) { escolhido = op.dataset.iconeOpcao; camada.querySelectorAll("[data-icone-opcao]").forEach((b) => { b.classList.toggle("ativo", b === op); b.setAttribute("aria-checked", b === op); }); return; }
      if (e.target.closest("[data-ok]")) fim(escolhido);
    });
  });
}

function editarCategoria(id) {
  const c = dados.categorias.find((x) => x.id === id);
  let escolhido = c.icone || "cardapio";
  let mexeuNoIcone = false;
  const camada = janelaCategoria(`
    <div class="folha__topo"><h2>Editar categoria</h2><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
    <div class="campo"><label for="nomeCategoria">Nome</label><input id="nomeCategoria" class="input" maxlength="40" value="${c.nome.replace(/"/g, "&quot;")}"></div>
    <div class="pilha gap-6"><span class="rotulo">Ícone</span><div id="gradeEditar">${gradeIcones(escolhido, Fomito.sugerirIconeCategoria(c.nome))}</div></div>
    <p class="form-erro" id="erroCategoria" hidden></p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} Salvar categoria</button>`);
  camada.querySelector("#nomeCategoria").addEventListener("input", (e) => {
    /* Trocou o nome e não escolheu ícone na mão: acompanha a sugestão */
    const sugerido = Fomito.sugerirIconeCategoria(e.target.value);
    if (!mexeuNoIcone) escolhido = sugerido;
    camada.querySelector("#gradeEditar").innerHTML = gradeIcones(escolhido, sugerido);
  });
  camada.addEventListener("click", async (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return camada.remove();
    const op = e.target.closest("[data-icone-opcao]");
    if (op) {
      escolhido = op.dataset.iconeOpcao; mexeuNoIcone = true;
      camada.querySelectorAll("[data-icone-opcao]").forEach((b) => { b.classList.toggle("ativo", b === op); b.setAttribute("aria-checked", b === op); });
      return;
    }
    if (!e.target.closest("[data-ok]")) return;
    const nome = camada.querySelector("#nomeCategoria").value.trim();
    const erro = camada.querySelector("#erroCategoria");
    if (nome.length < 2) { erro.textContent = "Informe o nome da categoria."; erro.hidden = false; return; }
    if (Fomito.promocao.nomeReservado(nome) && !Fomito.promocao.nomeReservado(c.nome)) { erro.textContent = AVISO_PROMOCOES; erro.hidden = false; return; }
    if (dados.categorias.some((x) => x.id !== id && x.nome.toLowerCase() === nome.toLowerCase())) { erro.textContent = "Já existe uma categoria com esse nome."; erro.hidden = false; return; }
    Object.assign(c, { nome, icone: escolhido });
    await Fomito.salvarCardapio();
    camada.remove();
    renderCardapio();
    toast(`Categoria ${nome} salva`, "check");
  });
}

/* Excluir: nunca apaga produto escondido. Se a categoria tem produtos, eles vão para outra. */
async function excluirCategoria(id) {
  const c = dados.categorias.find((x) => x.id === id);
  const produtos = dados.produtos.filter((p) => p.cat === id);
  const outras = dados.categorias.filter((x) => x.id !== id);
  if (!produtos.length) {
    if (!(await Fomito.confirmar(`Excluir ${Fomito.esc(c.nome)}?`, `A categoria não possui produtos.${(dados.adicionais[id] || []).length ? " Os adicionais dela também serão excluídos." : ""}`, "Excluir categoria"))) return;
  } else {
    if (!outras.length) return toast("Crie outra categoria antes de excluir esta, para receber os produtos.", "info");
    const r = await Fomito.dialogo({
      titulo: `Excluir ${Fomito.esc(c.nome)}?`,
      texto: `Ela possui <b>${produtos.length} produto${produtos.length > 1 ? "s" : ""}</b> (${produtos.slice(0, 3).map((p) => p.nome).join(", ")}${produtos.length > 3 ? "..." : ""}). Selecione a categoria de destino. Nenhum produto será excluído; eles entram no fim da categoria de destino, na mesma ordem.${(dados.adicionais[id] || []).length ? " Os adicionais desta categoria serão excluídos; confira os adicionais da categoria de destino." : ""}`,
      campos: [{ id: "destino", rotulo: "Mover os produtos para", tipo: "select", valor: outras[0].id, opcoes: outras.map((x) => [x.id, x.nome]) }],
      confirmar: "Mover e excluir",
      perigo: true,
    });
    if (!r) return;
    produtos.forEach((p) => { p.cat = r.destino; p.adicionaisFora = []; });
    paraOFimDaCategoria(dados.produtos, produtos.map((p) => p.id)); // no fim da categoria de destino, na mesma ordem entre si
  }
  dados.categorias = dados.categorias.filter((x) => x.id !== id);
  delete dados.adicionais[id];
  if (cardapio.filtro === id) cardapio.filtro = "todas";
  await Fomito.salvarCardapio();
  renderCardapio();
  toast(`Categoria ${c.nome} excluída${produtos.length ? `; ${produtos.length} produto${produtos.length > 1 ? "s" : ""} movido${produtos.length > 1 ? "s" : ""} para o fim de ${nomeCategoria(produtos[0].cat)}` : ""}`, "lixo");
}
