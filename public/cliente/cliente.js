/* ==========================================================================
   FOMITO · APP DO CLIENTE
   --------------------------------------------------------------------------
   Organização:
     1. Estado        → tudo que a tela "lembra"
     2. Navegação     → troca entre as telas
     3. Cardápio      → categorias, busca e lista de produtos
     4. Produto       → tela com galeria de fotos, ingredientes e adicionais
     5. Sacola
     6. Finalizar     → entrega ou local, cadastro pelo telefone, endereços, pagamento e troco
     7. Meus pedidos  → comanda da mesa (comer no local), entrega e pedidos anteriores
     8. Início
   ========================================================================== */

const { dados, moeda, icone, $, $$, toast } = Fomito;

/* ---------- 1. ESTADO ---------- */
const estado = {
  modo: "entrega",          // "entrega" | "local" (escolhido no finalizar pedido)
  categoria: "todas",
  busca: "",
  carrinho: [],             // [{ id, qtd, obs, extras: [ids] }]
  pagamento: null,          // id da forma de pagamento
  cpfConvenio: "",          // CPF do titular, quando paga no convênio
  trocoPara: "",
  semTroco: false,
  /* Finalizar pedido. Quem é o cliente vem da CONTA dele (estado.cliente, abaixo), não do navegador */
  enderecoId: null,
  novoEndereco: false,      // formulário de "Adicionar novo endereço" aberto?
  editandoEndereco: null,   // id do endereço salvo sendo editado
  mesaQR: Fomito.estado.mesaQR || null, // mesa lida pelo QR Code (?m=código da mesa; o servidor diz qual é)
  mesa: "",
  nomeLocal: "",             // quem está pedindo na mesa sem ter entrado com o celular
  etapaCheckout: 1,         // finalizar em etapas: 1 = como receber, 2 = pagamento
};
/* O cliente identificado (celular + nome, sessão de 30 min no servidor): { telefone, nome, enderecos, convenio, expiraEm } ou null.
   Fica no servidor (ajuste 66): limpar os dados do navegador não apaga pedidos nem endereços. */
Object.defineProperty(estado, "cliente", { get: () => clientes.atual() });
if (estado.mesaQR) estado.mesa = String(estado.mesaQR);
/* Limpa o que versões antigas guardavam no navegador (o cadastro agora fica só na conta) */
["fomito.telefone", "fomito.nomeMesa", "fomito.retirada", "fomito.meusPedidos"].forEach((k) => { try { localStorage.removeItem(k); } catch { /* sem armazenamento */ } });
const iniciais = (nome) => nome.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();

const taxaEntrega = () => (estado.modo === "entrega" ? dados.lanchonete.taxaEntrega : 0);
/* Preço de uma unidade do item, já com os adicionais escolhidos (cada um vezes a quantidade: 2 ovos = 2 × o preço do ovo) */
const adicionaisDe = (item) => Fomito.adicionaisEscolhidos(Fomito.produto(item.id), item.extras);
const textoAdicionais = (item) => adicionaisDe(item).map(Fomito.nomeAdicional).join(", "); // "2x Ovo, Bacon"
const precoUnitario = (item) => Fomito.precoBase(Fomito.produto(item.id), item.tam) + Fomito.somaAdicionais(Fomito.produto(item.id), item.extras);
const subtotal = () => estado.carrinho.reduce((s, i) => s + precoUnitario(i) * i.qtd, 0);
const total = () => subtotal() + taxaEntrega();
const qtdItens = () => estado.carrinho.reduce((s, i) => s + i.qtd, 0);

/* ---------- 2. NAVEGAÇÃO ---------- */
/* Ordem das telas: indo "para a frente" a nova tela entra pela direita; voltando, pela esquerda */
const ORDEM_TELAS = { cardapio: 0, produto: 1, carrinho: 2, checkout: 3, acompanhamento: 4, perfil: 4 };
const semMovimento = matchMedia("(prefers-reduced-motion: reduce)").matches;
let telaAtual = "cardapio";

/* Rodapé fixo (sacola, finalizar, produto): a tela ganha espaço embaixo do tamanho
   exato dele, para o último item e o "Adicionar mais itens" nunca ficarem escondidos */
const observadorRodape = new ResizeObserver(() => ajustarEspacoRodape());
function ajustarEspacoRodape() {
  $$(".tela").forEach((t) => {
    const r = [...t.children].find((c) => c.classList.contains("rodape-fixo"));
    t.style.paddingBottom = r && !r.hidden && r.offsetHeight ? `${r.offsetHeight + 28}px` : "";
  });
}
function observarRodapes() {
  $$(".rodape-fixo").forEach((r) => observadorRodape.observe(r));
  ajustarEspacoRodape();
}

/* Voltar do produto (ou da sacola) para o cardápio devolve a pessoa ao MESMO ponto da lista,
   na mesma categoria, em vez do começo da página */
const rolagemCardapio = { pagina: 0, categorias: 0 };
function guardarRolagemCardapio() {
  Object.assign(rolagemCardapio, { pagina: window.scrollY, categorias: $("#categorias").scrollLeft });
}
function voltarRolagemCardapio() {
  window.scrollTo(0, rolagemCardapio.pagina);
  $("#categorias").scrollLeft = rolagemCardapio.categorias; // a faixa de categorias fica como estava, na categoria certa
}

function irPara(nomeTela) {
  const frente = (ORDEM_TELAS[nomeTela] ?? 0) >= (ORDEM_TELAS[telaAtual] ?? 0);
  const mudou = nomeTela !== telaAtual;
  const veioDe = telaAtual;
  if (mudou && veioDe === "cardapio") guardarRolagemCardapio();
  telaAtual = nomeTela;
  $$(".tela").forEach((t) => (t.hidden = t.dataset.tela !== nomeTela));
  $("#barraSacola").style.display = nomeTela === "cardapio" ? "" : "none";
  if (nomeTela === "cardapio" && (veioDe === "produto" || veioDe === "carrinho")) voltarRolagemCardapio();
  else window.scrollTo(0, 0);
  const nova = $(`.tela[data-tela="${nomeTela}"]`);
  if (mudou && nova && !semMovimento) {
    nova.classList.remove("tela--frente", "tela--volta");
    void nova.offsetWidth; // reinicia a animação
    nova.classList.add(frente ? "tela--frente" : "tela--volta");
    clearTimeout(nova._fimAnimacao); // depois de entrar, mudanças na tela (ex.: +1 item) não animam de novo
    nova._fimAnimacao = setTimeout(() => nova.classList.remove("tela--frente", "tela--volta"), 600);
  }
  if (nomeTela === "checkout" && (estado.mesaQR || minhaComanda())) estado.modo = "local";
  if (nomeTela === "checkout") { Object.assign(estado, { etapaCheckout: 1, novoEndereco: false, editandoEndereco: null }); avisoPreco = false; }
  const renderizar = { carrinho: renderCarrinho, checkout: renderCheckout, acompanhamento: renderAcompanhamento, perfil: renderPerfil };
  renderizar[nomeTela]?.();
  renderFaixaPronto();
  observarRodapes();
  /* Finalizar sem estar identificado (entrega ou retirada): a janelinha "Quem é você?" abre na hora */
  if (nomeTela === "checkout" && estado.modo !== "local" && !estado.cliente) pedirIdentificacao("finalizar");
  if (nomeTela === "checkout" && estado.modo !== "local" && estado.cliente?.bloqueado) avisoBloqueado(); // bloqueado pela loja (11/12)
}

document.addEventListener("click", (e) => {
  const alvo = e.target.closest("[data-ir]");
  if (alvo) irPara(alvo.dataset.ir);
});

/* ---------- 3. CARDÁPIO ---------- */

/* Vitrine do topo: desliza sozinha a cada 5 segundos */
function renderVitrine() {
  const slides = dados.lanchonete.vitrine.filter((v) => !v.oculto);
  /* Banner ligado a um produto: tocar abre o produto (mesmo clique dos cards, data-produto) */
  const temProduto = (v) => v.produto && dados.produtos.some((p) => p.id === Number(v.produto) && visivel(p));
  $("#vitrine").innerHTML = slides.map((v) => `
    <div class="vitrine__slide ${temProduto(v) ? "vitrine__slide--link" : ""}" ${temProduto(v) ? `data-produto="${Number(v.produto)}" role="button" aria-label="Ver ${Fomito.esc(v.titulo)}"` : ""}>
      ${Fomito.imagemFoto(v, "lanches")}
      <div class="vitrine__texto">
        ${v.selo ? `<em class="vitrine__selo">${Fomito.esc(v.selo)}</em>` : ""}
        <strong>${Fomito.esc(v.titulo)}</strong><span>${Fomito.esc(v.texto)}</span>
        ${temProduto(v) ? `<b class="vitrine__ver">Ver produto ${icone("seta", "ic--sm")}</b>` : ""}
      </div>
    </div>`).join("");
  ligarCarrossel($("#vitrine"), $("#vitrinePontos"), slides.length, 5000);
}

/* Liga um carrossel (scroll-snap) aos seus pontinhos; opcionalmente passa sozinho */
function ligarCarrossel(trilho, pontos, total, intervalo = 0, aoMudar) {
  pontos.innerHTML = Array.from({ length: total }, (_, i) => `<span class="${i ? "" : "ativo"}"></span>`).join("");
  let atual = 0;
  const marcar = (i) => {
    atual = i;
    [...pontos.children].forEach((p, j) => p.classList.toggle("ativo", j === i));
    aoMudar?.(i);
  };
  trilho.addEventListener("scroll", () => {
    const i = Math.round(trilho.scrollLeft / trilho.clientWidth);
    if (i !== atual) marcar(i);
  }, { passive: true });
  if (intervalo && total > 1) {
    let pausado = false;
    trilho.addEventListener("pointerdown", () => (pausado = true));
    setInterval(() => {
      if (pausado || trilho.offsetParent === null) return;
      trilho.scrollTo({ left: ((atual + 1) % total) * trilho.clientWidth, behavior: "smooth" });
    }, intervalo);
  }
  return { ir: (i) => trilho.scrollTo({ left: i * trilho.clientWidth, behavior: "smooth" }) };
}

/* Carrossel "Os mais pedidos" */
/* Produto indisponível (interruptor "Disponível" desligado no painel, campo esgotado) não aparece para o cliente (10/12,
   pedido do Miguel): nem na lista, nas categorias, nos mais pedidos ou no banner da vitrine. Ele continua nos dados
   para os pedidos já feitos (nome e adicionais) e a sacola o tira com aviso (linhaValida), como antes. */
const visivel = (p) => !!p && !p.esgotado;
const produtosVisiveis = (cat) => Fomito.produtosDaCategoria(cat).filter(visivel);

function renderDestaques() {
  /* Top 5: os mais vendidos de verdade (servidor) e, se faltar, os marcados como destaque no painel */
  const disponiveis = dados.produtos.filter(visivel);
  const vendidos = (Fomito.estado.maisPedidos || []).map((id) => disponiveis.find((p) => p.id === id)).filter(Boolean);
  const destaques = [...new Set([...vendidos, ...disponiveis.filter((p) => p.destaque), ...disponiveis])].slice(0, 5);
  $("#blocoDestaques").hidden = !destaques.length || !!estado.busca;
  $("#destaques").innerHTML = destaques.map((p) => `
    <button class="destaque" data-produto="${p.id}">
      <div class="destaque__wrap">${Fomito.foto(p, 168)}<span class="produto__add" aria-hidden="true">${icone("mais", "ic--sm")}</span></div>
      ${Fomito.emPromocao(p) ? `<span class="selo selo--promocao">Promoção</span>` : ""}
      <span class="destaque__nome">${p.nome}</span>
      <span class="destaque__preco">${Fomito.precoDePor(p)}</span>
    </button>`).join("");
}

/* Categorias: botões com ícone, fixos no topo ao rolar. Tocar leva até a categoria
   (o cardápio inteiro continua na tela) e o botão ativo acompanha a rolagem. */
function renderCategorias() {
  /* Promoção (07/12): a categoria automática "Promoções" em primeiro, quando há item em promoção */
  const comItens = Fomito.categoriasComPromocoes().filter((c) => produtosVisiveis(c.id).length);
  if (!comItens.some((c) => c.id === estado.categoria)) estado.categoria = comItens[0]?.id;
  $("#categorias").innerHTML = comItens
    .map((c) => `<button class="chip-cat ${estado.categoria === c.id ? "ativo" : ""}" data-cat="${Fomito.esc(c.id)}">${icone(c.icone || "cardapio", "ic--sm")}<span>${Fomito.esc(c.nome)}</span></button>`)
    .join("");
}

/* Ativa o botão da categoria e o deixa visível na faixa (rolagem lateral) */
function marcarCategoria(id) {
  if (!id || id === estado.categoria) return;
  estado.categoria = id;
  $$("#categorias .chip-cat").forEach((b) => {
    const ativo = b.dataset.cat === id;
    b.classList.toggle("ativo", ativo);
    if (ativo) b.parentElement.scrollTo({ left: b.offsetLeft - 16, behavior: "smooth" });
  });
}

/* Ao rolar, o botão ativo segue a categoria que está na tela */
let rolandoAteCategoria = false;
window.addEventListener("scroll", () => {
  if (rolandoAteCategoria || $('[data-tela="cardapio"]').hidden) return;
  const limite = $("#categorias").getBoundingClientRect().bottom + 24;
  let atual = null;
  $$("#listaProdutos [data-sec]").forEach((s) => { if (s.getBoundingClientRect().top <= limite) atual = s.dataset.sec; });
  marcarCategoria(atual || $("#listaProdutos [data-sec]")?.dataset.sec);
}, { passive: true });

function linhaProduto(p) {
  return `
    <button class="produto ${p.esgotado ? "produto--esgotado" : ""}" data-produto="${p.id}">
      <div class="produto__info">
        ${p.esgotado ? `<span class="tag tag--cinza">Esgotado</span>` : seloDoProduto(p)}
        <span class="produto__nome">${p.nome}</span>
        ${Fomito.temTamanhos(p) ? `<span class="produto__tamanhos">${escA(Fomito.textoTamanhos(p))}</span>` : ""}
        <span class="produto__desc">${p.desc}</span>
        <span class="produto__base"><span class="produto__preco">${Fomito.precoDePor(p)}</span>${notaMini(p.id)}</span>
      </div>
      <div class="produto__midia">
        ${Fomito.foto(p, 92)}
        ${p.fotos.length > 1 ? `<span class="produto__fotos">${icone("fotos")}${p.fotos.length}</span>` : ""}
        ${p.esgotado ? "" : `<span class="produto__add" aria-hidden="true">${icone("mais", "ic--sm")}</span>`}
      </div>
    </button>`;
}

/* Busca que perdoa: sem acento, maiúscula, traço, ponto ou espaço, e "cheese" vale "X"
   ("cheeseburger", "x burger" e "xburguer" acham o X-Burguer) */
const paraBusca = Fomito.paraBusca;

/* Promoção (07/12): selo "Promoção" (e o "Mais pedido", quando também é) */
function seloDoProduto(p) {
  const selos = [Fomito.emPromocao(p) ? `<span class="selo selo--promocao">Promoção</span>` : "", p.destaque ? `<span class="selo">${icone("chama", "ic--sm")}Mais pedido</span>` : ""].filter(Boolean);
  return selos.length > 1 ? `<span class="produto__selos">${selos.join("")}</span>` : selos[0] || "";
}

function renderProdutos() {
  const termo = paraBusca(estado.busca);
  /* Promoção (07/12): a categoria automática primeiro; na busca ela não aparece, para o item não vir duas vezes */
  const html = Fomito.categoriasComPromocoes().filter((c) => !(termo && Fomito.ehCategoriaPromocoes(c.id)))
    .map((c) => {
      const itens = produtosVisiveis(c.id).filter((p) => !termo || paraBusca(`${p.nome} ${p.desc || ""}`).includes(termo));
      if (!itens.length) return "";
      return `<section class="secao" data-sec="${Fomito.esc(c.id)}" id="sec-${Fomito.esc(c.id)}"><header class="secao__cabeca"><span class="secao__icone">${icone(c.icone || "cardapio")}</span><div class="secao__textos"><span class="secao__sobre">Categoria</span><h3 class="secao__titulo">${Fomito.esc(c.nome)}</h3></div><span class="secao__qtd">${itens.length} ${itens.length === 1 ? "item" : "itens"}</span></header><div class="secao__lista">${itens.map(linhaProduto).join("")}</div></section>`;
    })
    .join("");

  $("#listaProdutos").innerHTML =
    html || `<div class="estado-vazio estado-vazio--pagina"><span class="estado-vazio__icone">${icone("busca", "ic--lg")}</span>Nenhum item encontrado para “${Fomito.esc(estado.busca)}”.</div>`;
}

/* A sacola fica guardada neste aparelho por 3 horas: se o celular recarregar a página
   (ex.: a pessoa foi ao WhatsApp e voltou), os itens continuam lá.
   Cada linha volta como foi montada: tamanho, escolha incluída, adicionais, ingredientes tirados e observação (antes voltava
   sem o tamanho e sem a escolha: o suco de 1 litro voltava sem tamanho). Linha que mudou no cardápio (tamanho ou escolha que
   não existe mais, adicional ou ingrediente que saiu, produto esgotado ou fora do cardápio) sai da sacola com um aviso curto,
   em vez de voltar errada. Vale também quando o dono muda o cardápio com a página aberta. */
const CHAVE_SACOLA = "fomito.sacola";
const VALIDADE_SACOLA = 3 * 60 * 60 * 1000;
function guardarSacola() {
  try {
    if (estado.carrinho.length) localStorage.setItem(CHAVE_SACOLA, JSON.stringify({ em: Date.now(), itens: estado.carrinho }));
    else localStorage.removeItem(CHAVE_SACOLA);
  } catch { /* sem armazenamento: a sacola fica só na memória */ }
}
/** A linha como foi guardada, só com os campos da sacola */
const linhaGuardada = (i) => ({
  id: Number(i.id), qtd: Number(i.qtd), obs: String(i.obs || ""),
  extras: Array.isArray(i.extras) ? i.extras.map(String) : [], sem: Array.isArray(i.sem) ? i.sem.map(String) : [],
  ...(i.escolha != null && i.escolha !== "" ? { escolha: Number(i.escolha) } : {}),
  ...(i.tam != null && i.tam !== "" ? { tam: String(i.tam) } : {}),
  ...(Number.isFinite(Number(i.precoVisto)) && i.precoVisto != null ? { precoVisto: Number(i.precoVisto) } : {}), // promoção (07/12)
});
/** A linha ainda vale no cardápio de agora? (as mesmas regras do servidor, regras.js: montarItem) */
function linhaValida(i) {
  const p = dados.produtos.find((x) => x.id === i.id);
  if (!p || p.esgotado || !(i.qtd > 0)) return false;
  const tamanhos = Fomito.tamanhosDo(p);
  if (i.tam != null ? !tamanhos.some((t) => String(t.id) === String(i.tam)) : tamanhos.length > 1) return false; // tamanho que saiu, ou tamanho novo a escolher
  const opcoes = Fomito.opcoesEscolha(p);
  if (i.escolha != null ? !opcoes.some((x) => x.id === Number(i.escolha)) : opcoes.length > 0) return false;
  const adicionais = Fomito.adicionaisDo(p).map((a) => String(a.id));
  if (!(i.extras || []).every((e) => adicionais.includes(String(e)))) return false;
  const podeTirar = (p.ingredientes || []).filter((x) => !(p.fixos || []).includes(x));
  return (i.sem || []).every((x) => podeTirar.includes(x));
}
/** Tira da sacola as linhas que mudaram no cardápio e avisa (uma linha: o nome dela) */
function conferirSacola(linhas) {
  const ficam = linhas.filter(linhaValida);
  const sairam = linhas.filter((i) => !ficam.includes(i));
  estado.carrinho = ficam;
  if (!sairam.length) return;
  const p = dados.produtos.find((x) => x.id === sairam[0].id);
  /* O nome com o tamanho só se o tamanho ainda existe (com um tamanho só, nomeComTamanho trocaria pelo que sobrou) */
  const nome = p && (Fomito.todosTamanhosDo(p).some((t) => String(t.id) === String(sairam[0].tam)) ? Fomito.nomeComTamanho(p, sairam[0].tam) : p.nome);
  toast(sairam.length === 1 && p ? `${nome} saiu da sacola porque mudou no cardápio.`
    : `${sairam.length === 1 ? "Um item saiu" : `${sairam.length} itens saíram`} da sacola porque ${sairam.length === 1 ? "mudou" : "mudaram"} no cardápio.`, "info");
}
/* Promoção (07/12): cada linha guarda o preço de uma unidade (sem os adicionais) de quando entrou na sacola (precoVisto).
   Se a promoção for ligada ou desligada depois, a linha mostra que o preço mudou; o total já vem com o preço de agora,
   que é o que o servidor cobra. */
const precoDaLinha = (i) => Fomito.precoBase(Fomito.produto(i.id), i.tam);
function marcarPrecosVistos() { estado.carrinho.forEach((i) => { if (i.precoVisto == null) i.precoVisto = precoDaLinha(i); }); }
function avisoPrecoDaLinha(i) {
  if (i.precoVisto == null || Math.round(i.precoVisto * 100) === Math.round(precoDaLinha(i) * 100)) return "";
  return `<div class="item__obs item__preco-mudou">O preço mudou de ${moeda(i.precoVisto)} para ${moeda(precoDaLinha(i))}.</div>`;
}
function restaurarSacola() {
  let linhas = [];
  try {
    const g = JSON.parse(localStorage.getItem(CHAVE_SACOLA) || "null");
    if (!g || !Array.isArray(g.itens) || Date.now() - g.em > VALIDADE_SACOLA) return localStorage.removeItem(CHAVE_SACOLA);
    linhas = g.itens.filter((i) => i && typeof i === "object" && Number(i.qtd) > 0).map(linhaGuardada);
  } catch { /* guardado com defeito: começa vazia */ }
  conferirSacola(linhas);
}

/* Editar um item da sacola antes de enviar (Lucas, 07/12): a janela do produto abre já preenchida e o item é trocado
   no mesmo lugar. Duas linhas são iguais quando têm o mesmo produto, observação, adicionais, ingredientes tirados,
   escolha incluída e tamanho: a mesma chave que junta as quantidades ao adicionar. */
const chaveSacola = (i) => `${i.id}|${i.obs}|${[...(i.extras || [])].sort()}|${[...(i.sem || [])].sort()}|${i.escolha || ""}|${i.tam || ""}`;
/** O produto do item ainda pode ser pedido? (as regras de linhaValida: existe no cardápio e não está esgotado) */
const produtoDisponivel = (item) => { const p = dados.produtos.find((x) => x.id === Number(item?.id)); return !!p && !p.esgotado; };
/** O que a janela do produto começa marcando: nada (produto novo) ou o que o item da sacola tem.
 *  O item guarda em "sem" os ingredientes tocados e os escritos na observação juntos; aqui "semObs" é lido de novo
 *  da observação (o mesmo leitor da janela) e "sem" fica só com o resto, para o riscado e o texto não duplicarem.
 *  Tamanho, escolha, adicional ou ingrediente que saiu do cardápio não vem marcado (tamanho e escolha: escolher de novo). */
function escolhaDoItem(p, item = null) {
  const podeTirar = (p.ingredientes || []).filter((x) => !(p.fixos || []).includes(x));
  const adicionais = Fomito.adicionaisDo(p).map((a) => String(a.id));
  const semObs = Fomito.tiradosDaObs ? Fomito.tiradosDaObs(String(item?.obs || ""), podeTirar) : [];
  return {
    qtd: Number(item?.qtd) > 0 ? Number(item.qtd) : 1,
    extras: (item?.extras || []).filter((e) => adicionais.includes(String(e))),
    sem: (item?.sem || []).filter((x) => podeTirar.includes(x) && !semObs.includes(x)), // sem: tocou para tirar
    semObs, // semObs: escreveu "sem X" na observação
    incluso: Fomito.opcoesEscolha(p).some((o) => o.id === Number(item?.escolha)) ? Number(item.escolha) : null,
    tam: Fomito.tamanhosDo(p).includes(Fomito.tamanhoDo(p, item?.tam)) ? Fomito.tamanhoDo(p, item?.tam).id : null, // um tamanho só: já vem escolhido; em falta: escolher outro
  };
}
/** A linha da sacola montada pela janela do produto */
const linhaDaEscolha = (id, escolha, obs) => ({
  id, qtd: escolha.qtd, obs, extras: [...escolha.extras], sem: [...new Set([...escolha.sem, ...escolha.semObs])],
  ...(escolha.incluso ? { escolha: escolha.incluso } : {}), ...(escolha.tam ? { tam: escolha.tam } : {}),
});
/** Salvar a edição: troca o item no mesmo lugar. Se ficou igual a OUTRA linha, as duas viram uma só, com as quantidades
 *  somadas, na posição da primeira. Grava a sacola no aparelho. */
/* Promoção (07/12): a linha editada guarda o precoVisto de antes só se continua com o mesmo produto e tamanho (o aviso
   "O preço mudou" segue verdadeiro). Trocou o produto ou o tamanho, ou juntou com outra linha: o precoVisto sai e é
   marcado de novo (atualizarBarraSacola) com o preço de agora, que a pessoa acabou de ver no "Salvar alterações · R$ X"
   (sem aviso falso). */
function trocarNaSacola(i, nova) {
  const lista = estado.carrinho;
  if (!lista[i]) return;
  const { precoVisto: _visto, ...semVisto } = nova;
  const igual = lista.findIndex((l, j) => j !== i && chaveSacola(l) === chaveSacola(semVisto));
  const mesmo = lista[i].id === semVisto.id && String(lista[i].tam ?? "") === String(semVisto.tam ?? "") && lista[i].precoVisto != null;
  if (igual < 0) lista[i] = mesmo ? { ...semVisto, precoVisto: lista[i].precoVisto } : semVisto;
  else {
    lista[Math.min(i, igual)] = { ...semVisto, qtd: semVisto.qtd + lista[igual].qtd };
    lista.splice(Math.max(i, igual), 1);
  }
  guardarSacola(); // quem chama marca o precoVisto em seguida (atualizarBarraSacola)
}

function atualizarBarraSacola() {
  marcarPrecosVistos();
  guardarSacola();
  const qtd = qtdItens();
  const barra = $("#barraSacola");
  if (barra.hidden && qtd > 0 && !semMovimento) {
    barra.classList.remove("barra-sacola--entra");
    void barra.offsetWidth;
    barra.classList.add("barra-sacola--entra");
  }
  barra.hidden = qtd === 0;
  $("#barraQtd").textContent = qtd;
  $("#barraTotal").textContent = moeda(subtotal());
}

$("#categorias").addEventListener("click", (e) => {
  const aba = e.target.closest("[data-cat]");
  if (!aba) return;
  const secao = $(`#sec-${aba.dataset.cat}`);
  marcarCategoria(aba.dataset.cat);
  if (!secao) return;
  /* Rola até a categoria, descontando a faixa fixa de categorias */
  const topo = secao.getBoundingClientRect().top + window.scrollY - $("#categorias").offsetHeight - 6;
  rolandoAteCategoria = true;
  window.scrollTo({ top: topo, behavior: "smooth" });
  clearTimeout(aba._fim);
  aba._fim = setTimeout(() => (rolandoAteCategoria = false), 700);
});

$("#busca").addEventListener("input", (e) => {
  estado.busca = e.target.value;
  renderDestaques();
  renderProdutos();
});

/* ---------- 4. DETALHE DO PRODUTO ---------- */
/* Qualquer clique num produto (lista ou destaques) abre o detalhe */
document.addEventListener("click", (e) => {
  const card = e.target.closest("[data-produto]");
  if (card) abrirProduto(Number(card.dataset.produto));
});
/* Esc no produto volta para onde a pessoa estava (o cardápio, ou a sacola ao editar um item), sem mudar a sacola.
   As janelinhas abertas por cima (Fomito.dialogo, "Quem é você?") tratam o Esc antes e não deixam chegar aqui. */
let voltarDoProduto = "cardapio";
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !e.defaultPrevented && telaAtual === "produto") irPara(voltarDoProduto);
});

/* editar: o item da sacola que está sendo editado (07/12). A janela abre com o que ele tem e o botão vira
   "Salvar alterações"; salvar troca o item no mesmo lugar (trocarNaSacola). Voltar ou Esc não mudam a sacola. */
function abrirProduto(id, editar = null) {
  const p = Fomito.produto(id);
  const extras = Fomito.adicionaisDo(p);
  const opcoesIncluso = Fomito.opcoesEscolha(p); // ex.: a jantinha vem com 1 espeto à escolha
  const tamanhos = Fomito.tamanhosDo(p); // ex.: suco 300 ml / 900 ml / 1 litro, cada um com o seu preço
  /* Promoção (07/12, revisão): o preço de uma unidade que a janela mostrou ao abrir (por tamanho) vira o precoVisto da
     linha. Se a promoção for desligada com a janela aberta, a sacola avisa "O preço mudou". */
  const precosAoAbrir = new Map((tamanhos.length ? tamanhos : [null]).map((t) => [t?.id ?? null, Fomito.precoBase(p, t?.id ?? null)]));
  const escolha = escolhaDoItem(p, editar); // sem: tocou para tirar · semObs: escreveu "sem X" na observação
  voltarDoProduto = editar ? "carrinho" : "cardapio";
  const fixos = p.fixos || [];
  const podeTirar = p.ingredientes.filter((i) => !fixos.includes(i));
  const tela = $('[data-tela="produto"]');

  tela.innerHTML = `
    <div class="galeria">
      <div class="galeria__trilho" id="galeria">
        ${(p.fotos.length ? p.fotos : [null]).map((f) => `
          <div class="galeria__foto">
            ${Fomito.imagemFoto(f, p.cat)}
            ${f?.legenda ? `<span class="galeria__legenda">${icone(f.cena === "chapa" || f.cena === "combo" ? "loja" : "fotos", "ic--sm")}${Fomito.esc(f.legenda)}</span>` : ""}
          </div>`).join("")}
      </div>
      <div class="galeria__topo">
        <button class="redondo" data-ir="${voltarDoProduto}" aria-label="${editar ? "Voltar à sacola" : "Voltar ao cardápio"}">${icone("voltar")}</button>
        ${p.fotos.length > 1 ? `<span class="galeria__contador" id="contador">1 / ${p.fotos.length}</span>` : ""}
      </div>
      ${p.fotos.length > 1 ? `
        <div class="galeria__setas">
          <button class="redondo" data-seta="-1" aria-label="Foto anterior">${icone("voltar", "ic--sm")}</button>
          <button class="redondo" data-seta="1" aria-label="Próxima foto">${icone("seta", "ic--sm")}</button>
        </div>
        <div class="galeria__pontos" id="galeriaPontos"></div>` : ""}
    </div>

    ${p.fotos.length > 1 ? `
      <div class="miniaturas" id="miniaturas">
        ${p.fotos.map((f, i) => `<button class="${i ? "" : "ativo"}" data-foto="${i}" aria-label="Ver foto ${i + 1}">${Fomito.imagemFoto(f, p.cat)}</button>`).join("")}
      </div>` : ""}

    <div class="detalhe">
      <div class="detalhe__cabeca">
        <span class="rotulo">${Fomito.esc(dados.categorias.find((c) => c.id === p.cat)?.nome || "")}${p.destaque ? " · Mais pedido" : ""}</span>
        <h1>${p.nome}</h1>
        <span class="detalhe__preco">${Fomito.precoDePor(p)}${Fomito.emPromocao(p) ? ` <span class="selo selo--promocao">Promoção</span>` : ""}</span>
        <p class="suave">${p.desc}</p>
        ${linhaNotaProduto(p.id)}
      </div>

      ${tamanhos.length ? `
        <div class="detalhe__bloco" id="blocoTamanho">
          <h3 ${tamanhos.length > 1 ? `title="Escolha 1. Cada tamanho tem o seu preço."` : ""}>${tamanhos.length > 1 ? `Escolha o tamanho <span class="selo-obrigatorio">Obrigatório</span>` : "Tamanho"}</h3>
          <div id="tamanhos">
            ${tamanhos.map((t) => `
              <label class="adicional adicional--radio"><input type="radio" name="tamanho" value="${escA(t.id)}" ${escolha.tam === t.id ? "checked" : ""}><span>${escA(Fomito.nomeTamanho(t))}</span><span class="num forte">${Fomito.precoDePor(p, t)}</span></label>`).join("")}
          </div>
        </div>` : ""}

      <div class="detalhe__bloco" ${p.ingredientes.length ? "" : "hidden"}>
        <h3 ${podeTirar.length ? `title="Selecione o ingrediente que deseja remover (opcional)."` : ""}>O que vem</h3>
        <div class="ingredientes" id="ingredientes" ${podeTirar.length ? `role="group" aria-label="Selecione o ingrediente que deseja remover (opcional)"` : ""}>${[...p.ingredientes].sort((a, b) => b.length - a.length).map((i) => fixos.includes(i)
          ? `<span class="ingrediente ingrediente--fixo">${i}</span>`
          : `<button type="button" class="ingrediente" data-ingrediente="${i.replace(/"/g, "&quot;")}" aria-pressed="false">${i}</button>`).join("")}</div>
      </div>

      ${opcoesIncluso.length ? `
        <div class="detalhe__bloco" id="blocoIncluso">
          <h3 title="Escolha 1. Incluso no preço, sem custo adicional.">${escA(p.escolha.titulo)} <span class="selo-obrigatorio">Obrigatório</span></h3>
          <div id="incluso">
            ${opcoesIncluso.map((o) => `
              <label class="adicional adicional--radio"><input type="radio" name="incluso" value="${o.id}" ${escolha.incluso === o.id ? "checked" : ""}><span>${escA(o.nome)}</span><span class="suave pequeno">incluso</span></label>`).join("")}
          </div>
        </div>` : ""}

      ${extras.length ? `
        <div class="detalhe__bloco">
          <h3 title="Use o botão + para escolher a quantidade de cada adicional.">${opcoesIncluso.length ? "Deseja acrescentar algo?" : "Adicionais"} <span class="fraco" style="font-weight:400">(opcional)</span></h3>
          <div id="adicionais">
            ${extras.map((a) => Fomito.adicionalQtdHtml(a, Fomito.qtdAdicionais(escolha.extras)[a.id] || 0)).join("")}
          </div>
        </div>` : ""}

      <div class="detalhe__bloco">
        <h3><label for="obs">Observações</label></h3>
        <textarea id="obs" class="input" rows="2" placeholder="Ex.: sem cebola, carne bem passada">${escA(editar?.obs || "")}</textarea>
        <p class="obs-entendi" id="obsEntendi" hidden></p>
      </div>

      <div class="detalhe__bloco avaliacoes-produto" id="avaliacoesProduto" hidden></div>
    </div>

    <footer class="rodape-fixo">
      <div class="linha gap-12">
        <div class="qtd"><button data-q="-1" aria-label="Diminuir">${icone("menos", "ic--sm")}</button><span id="qtdProduto">${escolha.qtd}</span><button data-q="1" aria-label="Aumentar">${icone("mais", "ic--sm")}</button></div>
        <button class="btn btn--primario flex-1" id="adicionar" style="justify-content:space-between;height:48px" ${p.esgotado ? "disabled" : ""}>${p.esgotado ? "Esgotado no momento" : editar ? "Salvar alterações" : "Adicionar"} <span id="precoProduto" class="num"></span></button>
      </div>
    </footer>`;

  const atualizarPreco = () => {
    $("#qtdProduto", tela).textContent = escolha.qtd;
    $("#precoProduto", tela).textContent = (tamanhos.length && !escolha.tam ? "" : moeda(precoUnitario({ id, extras: escolha.extras, tam: escolha.tam }) * escolha.qtd)); // sem o tamanho ainda não tem preço
  };
  atualizarPreco();

  /* Galeria: pontinhos, contador, miniaturas e setas andam juntos */
  if (p.fotos.length > 1) {
    const carrossel = ligarCarrossel($("#galeria", tela), $("#galeriaPontos", tela), p.fotos.length, 0, (i) => {
      $("#contador", tela).textContent = `${i + 1} / ${p.fotos.length}`;
      $$("#miniaturas button", tela).forEach((b, j) => b.classList.toggle("ativo", j === i));
    });
    let atual = 0;
    $("#galeria", tela).addEventListener("scroll", (e) => (atual = Math.round(e.target.scrollLeft / e.target.clientWidth)), { passive: true });
    tela.onclick = (e) => {
      const mini = e.target.closest("[data-foto]");
      if (mini) carrossel.ir(Number(mini.dataset.foto));
      const seta = e.target.closest("[data-seta]");
      if (seta) carrossel.ir(Math.min(p.fotos.length - 1, Math.max(0, atual + Number(seta.dataset.seta))));
    };
  } else {
    tela.onclick = null;
  }

  tela.querySelectorAll(".qtd [data-q]").forEach((b) => b.addEventListener("click", () => {
    escolha.qtd = Math.max(1, escolha.qtd + Number(b.dataset.q));
    atualizarPreco();
  }));
  /* Riscado = tocou para tirar ou escreveu "sem X" na observação (o servidor lê a observação do mesmo jeito) */
  const pintarIngredientes = () => $$("[data-ingrediente]", tela).forEach((b) => {
    const tirou = escolha.sem.includes(b.dataset.ingrediente) || escolha.semObs.includes(b.dataset.ingrediente);
    b.classList.toggle("removido", tirou);
    b.setAttribute("aria-pressed", String(tirou));
  });
  /* Tocar no ingrediente tira (fica riscado); tocar de novo coloca de volta */
  $("#ingredientes", tela)?.addEventListener("click", (e) => {
    const b = e.target.closest("[data-ingrediente]");
    if (!b) return;
    const nome = b.dataset.ingrediente;
    if (escolha.semObs.includes(nome)) return toast(`A remoção de ${nome.toLowerCase()} já consta na observação`, "info");
    escolha.sem = escolha.sem.includes(nome) ? escolha.sem.filter((x) => x !== nome) : [...escolha.sem, nome];
    pintarIngredientes();
  });
  /* Escreveu "sem cebola" em vez de tocar: risca na hora e mostra que entendeu (ajuste 82) */
  const lerObs = () => {
    escolha.semObs = Fomito.tiradosDaObs ? Fomito.tiradosDaObs($("#obs", tela).value, podeTirar) : [];
    const aviso = $("#obsEntendi", tela);
    aviso.hidden = !escolha.semObs.length;
    aviso.innerHTML = escolha.semObs.length ? `Entendemos: <b>sem ${escolha.semObs.join(", ").toLowerCase()}</b>` : "";
    pintarIngredientes();
  };
  $("#obs", tela).addEventListener("input", lerObs);
  if (editar) lerObs(); // editando: o riscado e o "Entendemos" já aparecem como o item foi montado
  $("#tamanhos", tela)?.addEventListener("change", (e) => {
    escolha.tam = e.target.value;
    $("#blocoTamanho", tela).classList.remove("detalhe__bloco--falta");
    atualizarPreco();
    /* A galeria vai para a foto daquele tamanho (as fotos têm o nome do tamanho na legenda) */
    const nome = String(Fomito.tamanhoDo(p, escolha.tam)?.nome || "").toLowerCase();
    const i = p.fotos.findIndex((f) => String(f?.legenda || "").toLowerCase().split(" · ").includes(nome));
    const galeria = $("#galeria", tela);
    if (i >= 0 && galeria) galeria.scrollTo({ left: i * galeria.clientWidth, behavior: semMovimento ? "auto" : "smooth" });
  });
  $("#incluso", tela)?.addEventListener("change", (e) => {
    escolha.incluso = Number(e.target.value);
    $("#blocoIncluso", tela).classList.remove("detalhe__bloco--falta");
  });
  /* Quantidade de cada adicional: − / + (ex.: 2 ovos). O preço soma cada unidade. */
  $("#adicionais", tela)?.addEventListener("click", (e) => {
    const nova = Fomito.cliqueAdicionalQtd(e, escolha.extras);
    if (!nova) return;
    escolha.extras = nova;
    Fomito.pintarAdicionaisQtd($("#adicionais", tela), escolha.extras);
    atualizarPreco();
  });
  $("#adicionar", tela).addEventListener("click", () => {
    if (tamanhos.length && !escolha.tam) {
      const bloco = $("#blocoTamanho", tela);
      bloco.classList.add("detalhe__bloco--falta");
      bloco.scrollIntoView({ behavior: "smooth", block: "center" });
      return toast("Escolha o tamanho", "info");
    }
    if (opcoesIncluso.length && !escolha.incluso) {
      const bloco = $("#blocoIncluso", tela);
      bloco.classList.add("detalhe__bloco--falta");
      bloco.scrollIntoView({ behavior: "smooth", block: "center" });
      return toast(p.escolha.titulo, "info");
    }
    const linha = linhaDaEscolha(id, escolha, $("#obs", tela).value.trim());
    if (editar) {
      /* Pelo próprio item (e não pela posição): se a sacola mudou enquanto editava, salva no item certo */
      const i = estado.carrinho.indexOf(editar);
      if (i >= 0) {
        trocarNaSacola(i, linha);
        atualizarBarraSacola();
      }
      irPara("carrinho"); // volta para a sacola (não para o cardápio) e sem a animação de "voar para a sacola"
      return toast(i >= 0 ? "Item atualizado" : "Este item não está mais na sacola.", i >= 0 ? "check" : "info");
    }
    const origem = $("#adicionar", tela).getBoundingClientRect();
    adicionarASacola(id, linha.qtd, linha.obs, linha.extras, linha.sem, linha.escolha || null, linha.tam || null, precosAoAbrir.get(linha.tam ?? null));
    irPara("cardapio");
    voarParaSacola(p, origem);
  });

  carregarComentariosProduto(p, tela);
  irPara("produto");
}

/* A foto do produto "voa" do botão Adicionar até a sacola, que dá um pulinho */
function voarParaSacola(produto, origem) {
  const barra = $("#barraSacola");
  const pular = () => {
    barra.classList.remove("barra-sacola--pulo");
    void barra.offsetWidth;
    barra.classList.add("barra-sacola--pulo");
  };
  if (semMovimento || barra.hidden) return pular();
  requestAnimationFrame(() => {
    const alvo = $("#barraQtd").getBoundingClientRect();
    const bola = document.createElement("div");
    bola.className = "voando";
    bola.innerHTML = Fomito.foto(produto, 56);
    document.body.appendChild(bola);
    const x0 = origem.left + origem.width / 2 - 28, y0 = origem.top + origem.height / 2 - 28;
    const x1 = alvo.left + alvo.width / 2 - 28, y1 = alvo.top + alvo.height / 2 - 28;
    const meioX = (x0 + x1) / 2, meioY = Math.min(y0, y1) - 140;
    const voo = bola.animate([
      { transform: `translate(${x0}px, ${y0}px) scale(1.1)`, opacity: 1 },
      { transform: `translate(${meioX}px, ${meioY}px) scale(.85)`, opacity: 1, offset: 0.45 },
      { transform: `translate(${x1}px, ${y1}px) scale(.25)`, opacity: .6 },
    ], { duration: 700, easing: "cubic-bezier(.45,.05,.35,1)" });
    voo.onfinish = () => { bola.parentNode?.removeChild(bola); pular(); };
  });
}

/* precoVisto (promoção, 07/12): o preço de uma unidade que a janela do produto mostrou; sem ele, o de agora (atualizarBarraSacola) */
function adicionarASacola(id, qtd, obs = "", extras = [], sem = [], incluso = null, tam = null, precoVisto = null) {
  const novo = { id, qtd, obs, extras, sem, ...(incluso ? { escolha: incluso } : {}), ...(tam ? { tam } : {}), ...(precoVisto != null ? { precoVisto } : {}) };
  const existente = estado.carrinho.find((i) => chaveSacola(i) === chaveSacola(novo));
  if (existente) existente.qtd += qtd;
  else estado.carrinho.push(novo);
  atualizarBarraSacola();
  toast(`${Fomito.nomeComTamanho(Fomito.produto(id), tam)} adicionado à sacola`, "sacola");
}

/* ---------- 5. SACOLA ---------- */
function renderCarrinho() {
  if (!estado.carrinho.length) {
    $("#itensCarrinho").innerHTML = `
      <div class="estado-vazio estado-vazio--pagina"><span class="estado-vazio__icone">${icone("sacola", "ic--lg")}</span>
      <p>Sua sacola está vazia.</p>
      <button class="btn btn--secundario" data-ir="cardapio">Ver cardápio</button></div>`;
    $("#resumoCarrinho").hidden = true;
    return;
  }

  $("#itensCarrinho").innerHTML = `
    <div class="lista-itens">
      ${estado.carrinho.map((item, i) => {
        const p = Fomito.produto(item.id);
        const nome = Fomito.nomeComTamanho(p, item.tam);
        /* Editar (07/12): ação secundária em cada item. Produto que esgotou depois de entrar na sacola não abre a
           janela: o item mostra "Esgotado no momento" e só dá para remover (− até a lixeira) */
        return `
          <div class="item">
            ${Fomito.foto(Fomito.comFotoDoTamanho(p, item.tam), 52)}
            <div class="item__info">
              <div class="forte">${escA(nome)}</div>
              ${item.escolha ? `<div class="item__obs item__incluso">Com ${escA(Fomito.produto(item.escolha)?.nome || "")}</div>` : ""}
              ${adicionaisDe(item).length ? `<div class="item__obs">+ ${escA(textoAdicionais(item))}</div>` : ""}
              ${item.sem?.length ? `<div class="item__obs item__sem">Sem ${item.sem.join(", ").toLowerCase()}</div>` : ""}
              ${item.obs ? `<div class="item__obs">${comandas.esc(item.obs)}</div>` : ""}
              <div class="preco pequeno">${moeda(precoUnitario(item) * item.qtd)}</div>
              ${avisoPrecoDaLinha(item)}
              ${produtoDisponivel(item)
                ? `<button type="button" class="link link-editar" data-editar-item="${i}" aria-label="Editar ${escA(nome)}">${icone("editar", "ic--sm")}Editar</button>`
                : `<div class="item__obs item__sem">Esgotado no momento</div>`}
            </div>
            <div class="qtd">
              <button data-i="${i}" data-q="-1" aria-label="Diminuir">${icone(item.qtd === 1 ? "lixo" : "menos", "ic--sm")}</button>
              <span>${item.qtd}</span>
              <button data-i="${i}" data-q="1" aria-label="Aumentar">${icone("mais", "ic--sm")}</button>
            </div>
          </div>`;
      }).join("")}
    </div>
    <button class="btn btn--contorno" data-ir="cardapio">${icone("mais", "ic--sm")} Adicionar mais itens</button>`;

  $("#resumoCarrinho").hidden = false;
  $("#resumoCarrinho").innerHTML = `
    <div class="entre linha-total"><span class="forte">Subtotal</span><span class="preco">${moeda(subtotal())}</span></div>
    <button class="btn btn--primario btn--bloco" data-ir="checkout" title="A forma de recebimento é escolhida na próxima etapa.">Continuar</button>`;
}

/* Etapa 5 · lote 5b: a taxa de entrega que o resumo MOSTROU (taxaMostrada) é a que vai no taxaVista.
   Se a loja mudar a taxa com o finalizar aberto, o resumo passa a mostrar a nova com um aviso (até enviar o pedido). */
let taxaMostrada = null;
let avisoTaxa = null;
function avisoTaxaDoResumo() {
  const taxa = taxaEntrega();
  if (taxaMostrada != null && Math.round(taxaMostrada * 100) !== Math.round(taxa * 100)) avisoTaxa = { de: taxaMostrada, para: taxa };
  taxaMostrada = taxa;
  if (!avisoTaxa || Math.round(avisoTaxa.para * 100) !== Math.round(taxa * 100)) return "";
  return `<span class="form-erro">${taxa > 0 ? `A taxa de entrega mudou para ${moeda(taxa)}` : "A entrega passou a ser grátis"}. Confira o total.</span>`;
}

/* Promoção (07/12, revisão): o subtotal que o resumo MOSTROU (subtotalNaTela) vai no subtotalVisto do pedido e da rodada
   da mesa; se o preço de um item mudou, o servidor recusa com 409 "preco_mudou". Com a loja mudando o preço com o finalizar
   aberto (fomito:loja), as linhas e o resumo passam a mostrar o preço novo, com um aviso. precosNaTela: o preço de cada
   linha na tela, para o aviso valer só quando o PREÇO mudou (e não quando uma linha saiu da sacola). */
let subtotalNaTela = null;
let precosNaTela = new Map();
let avisoPreco = false;
const linhasItensCheckout = () => estado.carrinho.map((i) => `<div class="entre pequeno"><span>${i.qtd}× ${escA(Fomito.nomeComTamanho(Fomito.produto(i.id), i.tam))}</span><span class="num">${moeda(precoUnitario(i) * i.qtd)}</span></div>`).join("");
const precoMudouNaTela = () => estado.carrinho.some((i) => precosNaTela.has(i) && Math.round(precosNaTela.get(i) * 100) !== Math.round(precoUnitario(i) * 100));
/** O finalizar aberto e a loja mudou o preço: as linhas e o resumo com o preço novo e o aviso */
function atualizarPrecosCheckout() {
  if (precoMudouNaTela()) avisoPreco = true;
  const linhas = $("#resumoItensCheckout");
  if (linhas) linhas.innerHTML = linhasItensCheckout();
  renderRodapeCheckout();
}

function linhasResumo() {
  const aviso = estado.modo === "entrega" ? avisoTaxaDoResumo() : "";
  subtotalNaTela = subtotal();
  precosNaTela = new Map(estado.carrinho.map((i) => [i, precoUnitario(i)]));
  return `
    <div class="entre pequeno"><span class="suave">Subtotal</span><span class="num">${moeda(subtotal())}</span></div>
    ${avisoPreco ? `<span class="form-erro">O preço de um item mudou. Confira o total.</span>` : ""}
    ${estado.modo === "entrega" ? `<div class="entre pequeno"><span class="suave">Taxa de entrega</span><span class="num ${taxaEntrega() > 0 ? "" : "frete-gratis"}">${Fomito.taxaTexto(taxaEntrega())}</span></div>${aviso}` : ""}
    <div class="entre linha-total"><span class="forte">Total</span><span class="preco">${moeda(total())}</span></div>`;
}

$("#itensCarrinho").addEventListener("click", (e) => {
  const editar = e.target.closest("[data-editar-item]");
  if (editar) return editarItemDaSacola(Number(editar.dataset.editarItem));
  const b = e.target.closest("[data-q]");
  if (!b) return;
  const item = estado.carrinho[b.dataset.i];
  item.qtd += Number(b.dataset.q);
  if (item.qtd <= 0) estado.carrinho.splice(b.dataset.i, 1);
  atualizarBarraSacola();
  renderCarrinho();
});

/** "Editar" num item da sacola: abre a janela do produto já preenchida. Produto que ficou esgotado ou saiu do cardápio
 *  depois de entrar na sacola não abre (as regras de conferirSacola): aviso e o item fica para remover. */
function editarItemDaSacola(i) {
  const item = estado.carrinho[i];
  if (!item) return;
  if (!produtoDisponivel(item)) {
    const p = dados.produtos.find((x) => x.id === Number(item.id));
    /* Saiu do cardápio: sai da sacola com o aviso de sempre (conferirSacola) */
    if (!p) { conferirSacola(estado.carrinho); atualizarBarraSacola(); return renderCarrinho(); }
    renderCarrinho(); // o item passa a mostrar "Esgotado no momento", sem o Editar
    return toast(`${p.nome} está esgotado no momento. Remova o item da sacola para continuar.`, "info");
  }
  abrirProduto(item.id, item);
}

/* ---------- 6. FINALIZAR ----------
   Ordem da tela:
     a) Como você quer receber? (Entrega ou Comer no local)
     b) Entrega → telefone → cadastro novo OU endereços salvos → pagamento
        Local   → mesa e nome (paga com o garçom)
     c) Resumo do pedido
*/
const { clientes } = Fomito;

/* Finalizar em etapas:
   1. Como receber (entrega com o cadastro e o endereço, retirada com nome e celular, ou mesa)
   2. Pagamento, resumo e confirmar
   Adicionar ou editar endereço abre uma telinha própria, só com o formulário. */
function indicadorEtapas() {
  const passo = estado.etapaCheckout;
  return `
    <div class="etapas-checkout" aria-label="Etapa ${passo} de 2">
      <span class="etapa-checkout ${passo === 1 ? "atual" : "feita"}"><b>${passo > 1 ? icone("check", "ic--sm") : "1"}</b>Como receber</span>
      <span class="etapas-checkout__linha ${passo > 1 ? "feita" : ""}"></span>
      <span class="etapa-checkout ${passo === 2 ? "atual" : ""}"><b>2</b>Pagamento</span>
    </div>`;
}

/* Resumo de como vai receber, no topo da etapa 2 (com "Alterar") */
function blocoRecebimento() {
  if (estado.modo === "retirada") return `
    <div class="bloco recebimento">
      <span class="recebimento__icone">${icone("loja")}</span>
      <div class="pilha flex-1 min-0" style="gap:1px"><span class="rotulo">Retirada</span><span class="forte">${comandas.esc(estado.cliente.nome)}</span><span class="pequeno suave">${clientes.formatarTelefone(estado.cliente.telefone)}</span></div>
      <button class="link" data-voltar-etapa>Alterar</button>
    </div>`;
  const c = estado.cliente;
  const e = c.enderecos.find((x) => x.id === estado.enderecoId);
  return `
    <div class="bloco recebimento">
      <span class="recebimento__icone">${icone("entrega")}</span>
      <div class="pilha flex-1 min-0" style="gap:1px"><span class="rotulo">Entregar em · ${e.apelido}</span><span class="forte">${clientes.textoEndereco(e)}</span><span class="pequeno suave">${comandas.esc(c.nome)} · ${clientes.formatarTelefone(c.telefone)}</span></div>
      <button class="link" data-voltar-etapa>Alterar</button>
    </div>`;
}

/* Telinha própria para adicionar ou editar um endereço */
function telaEndereco() {
  const editando = estado.editandoEndereco != null ? estado.cliente.enderecos.find((x) => x.id === estado.editandoEndereco) : null;
  return `
    <div class="bloco">
      <h3 class="bloco__titulo">${icone("pin")} ${editando ? "Editar endereço" : "Novo endereço"}</h3>
      <p class="pequeno suave">${editando ? "Altere os dados necessários e salve." : "O endereço ficará salvo no seu cadastro para os próximos pedidos."}</p>
      ${formEndereco(editando ? editando.apelido : "Casa", editando || {})}
      <p class="form-erro" id="erroCadastro" hidden></p>
      <div class="duas">
        <button class="btn btn--contorno" id="${editando ? "cancelarEdicao" : "cancelarEndereco"}">Cancelar</button>
        <button class="btn btn--primario" id="${editando ? "salvarEdicao" : "salvarEndereco"}">${editando ? "Salvar alterações" : "Salvar endereço"}</button>
      </div>
    </div>`;
}

/* A etapa 1 está completa? (antes de ir para o pagamento) */
function recebimentoOk() {
  if (estado.modo === "retirada") return !!estado.cliente;
  if (estado.modo === "entrega") return !!estado.cliente && !estado.novoEndereco && estado.editandoEndereco == null && !!estado.cliente.enderecos.find((e) => e.id === estado.enderecoId)?.numero;
  return false;
}

function renderCheckout() {
  const entrega = estado.modo === "entrega";
  const retirada = estado.modo === "retirada";
  const subtela = entrega && estado.cliente && (estado.novoEndereco || estado.editandoEndereco != null);
  if (estado.modo === "local" || !recebimentoOk()) estado.etapaCheckout = 1;
  $("#rodapeCheckout").hidden = !!subtela;
  if (subtela) {
    $("#checkout").innerHTML = telaEndereco();
    return;
  }
  if (estado.etapaCheckout === 2) {
    $("#checkout").innerHTML = `
      ${indicadorEtapas()}
      ${blocoRecebimento()}
      ${blocoPagamento()}
      <div class="bloco">
        <h3 class="bloco__titulo">${icone("pedidos")} Resumo</h3>
        <div id="resumoItensCheckout">${linhasItensCheckout()}</div>
      </div>`;
    renderRodapeCheckout();
    ligarEventosTroco();
    return;
  }
  /* Na mesa (leu o QR ou já tem comanda aberta) não aparece Entrega/Retirada: o pedido vai para a
     comanda e a forma de pagamento só é escolhida no fechamento da conta, com o garçom (ajuste 70). */
  const naMesa = !!(estado.mesaQR || minhaComanda());
  if (naMesa) estado.modo = "local";
  $("#checkout").innerHTML = `
    ${estado.modo !== "local" ? indicadorEtapas() : ""}
    ${naMesa ? "" : `<div class="bloco">
      <h3 class="bloco__titulo">Como você quer receber?</h3>
      <div class="modo-escolha">
        <button class="modo-card ${entrega ? "ativo" : ""}" data-modo="entrega">
          <span class="modo-card__icone">${icone("entrega")}</span>
          <b>Entrega</b><span>${dados.lanchonete.tempoEntrega} · ${Fomito.taxaTexto(dados.lanchonete.taxaEntrega)}</span>
        </button>
        <button class="modo-card ${retirada ? "ativo" : ""}" data-modo="retirada">
          <span class="modo-card__icone">${icone("loja")}</span>
          <b>Retirada</b><span>Sem taxa de entrega</span>
        </button>
        <button class="modo-card ${estado.modo === "local" ? "ativo" : ""}" data-modo="local">
          <span class="modo-card__icone">${icone("local")}</span>
          <b>Mesa</b><span>Abre a comanda da mesa</span>
        </button>
      </div>
    </div>`}
    ${entrega ? blocoCliente() : retirada ? blocoRetirada() : blocoLocal()}
    ${estado.modo === "local" ? `
      <div class="bloco">
        <h3 class="bloco__titulo">${icone("pedidos")} Resumo</h3>
        <div id="resumoItensCheckout">${linhasItensCheckout()}</div>
      </div>` : ""}`;
  renderRodapeCheckout();
}

/* --- Comer no local: veja a seção 7 (comanda da mesa) --- */

/* --- Quem está pedindo: o cliente identificado (celular + nome), sem digitar de novo --- */
/* Cartão com o nome e o celular de quem entrou, e "Não é você?" para trocar */
function cartaoQuemEsta() {
  const c = estado.cliente;
  return `
    <div class="cliente-topo">
      <span class="cliente-topo__avatar">${iniciais(c.nome)}</span>
      <div class="pilha gap-0 flex-1 min-0">
        <span class="forte">${comandas.esc(c.nome)}</span>
        <span class="pequeno suave">${clientes.formatarTelefone(c.telefone)}</span>
      </div>
      <button class="link" data-trocar-cliente>Não é você?</button>
    </div>`;
}
/* Ainda não se identificou (fechou a janelinha): o bloco convida a entrar */
function blocoEntrar(texto) {
  return `
    <div class="bloco">
      <h3 class="bloco__titulo">${icone("usuario")} Identificação</h3>
      <p class="pequeno suave">${texto}</p>
      <button class="btn btn--primario btn--bloco" data-entrar-cliente>${icone("usuario", "ic--sm")} Entrar com o celular</button>
    </div>`;
}

/* --- Entrega: o cliente identificado escolhe um dos endereços dele ou cadastra um --- */
function blocoCliente() {
  const c = estado.cliente;
  if (!c) return blocoEntrar("Para a entrega, informe seu celular e nome. Seus endereços salvos aparecerão aqui.");
  const topo = cartaoQuemEsta();

  /* Sem endereço ainda: cadastra o primeiro */
  if (!c.enderecos.length) return `
    <div class="bloco">
      <h3 class="bloco__titulo">${icone("pin")} Entregar em</h3>
      ${topo}
      <p class="pequeno suave">Nenhum endereço salvo.</p>
      ${formEndereco("Casa")}
      <p class="form-erro" id="erroCadastro" hidden></p>
      <button class="btn btn--secundario btn--bloco" id="salvarPrimeiroEndereco">${icone("check", "ic--sm")} Salvar endereço</button>
    </div>`;

  /* Escolhe o endereço ou cadastra outro */
  if (!c.enderecos.some((e) => e.id === estado.enderecoId)) estado.enderecoId = c.enderecos[0].id;
  return `
    <div class="bloco">
      <h3 class="bloco__titulo">${icone("pin")} Entregar em</h3>
      ${topo}
      <div class="pilha gap-8" id="enderecos">
        ${c.enderecos.map((e) => `
          <div class="endereco-linha">
            <button class="opcao ${e.id === estado.enderecoId ? "ativa" : ""}" data-endereco="${e.id}">
              <span class="opcao__icone">${icone(e.apelido === "Trabalho" ? "loja" : "pin")}</span>
              <span class="opcao__texto"><span class="opcao__titulo">${comandas.esc(e.apelido)}</span><span class="opcao__sub">${comandas.esc(clientes.textoEndereco(e))}${e.ref ? `<br>Ref.: ${comandas.esc(e.ref)}` : ""}${e.numero ? "" : `<br><b class="falta-numero">Número não informado: toque no lápis</b>`}</span></span>
              <span class="opcao__radio"></span>
            </button>
            <button class="btn-icone endereco-editar" data-editar-endereco="${e.id}" aria-label="Editar o endereço ${comandas.esc(e.apelido)}" title="Editar">${icone("editar", "ic--sm")}</button>
          </div>`).join("")}
      </div>
      <button class="btn btn--contorno" id="novoEndereco">${icone("mais", "ic--sm")} Adicionar novo endereço</button>
    </div>`;
}

/* Campos de endereço (usados no cadastro e no "novo endereço") */
function formEndereco(apelidoPadrao, e = {}) {
  const v = (t) => String(t || "").replace(/"/g, "&quot;");
  return `
    <div class="campo"><label>Nome do endereço</label>
      <div class="apelidos" id="apelidos">${["Casa", "Trabalho", "Outro"].map((a) => `<button class="apelido ${a === apelidoPadrao ? "ativo" : ""}" data-apelido="${a}">${a}</button>`).join("")}</div>
    </div>
    <div class="rua-numero">
      <div class="campo"><label for="endRua">Rua <span class="obrigatorio">*</span></label><input id="endRua" class="input" autocomplete="address-line1" placeholder="Ex.: Rua das Flores" value="${v(e.rua)}"></div>
      <div class="campo"><label for="endNumero">Número <span class="obrigatorio">*</span></label><input id="endNumero" class="input" inputmode="numeric" placeholder="Ex.: 120" maxlength="12" value="${v(e.numero)}"></div>
    </div>
    <div class="duas">
      <div class="campo"><label for="endBairro">Bairro</label><input id="endBairro" class="input" placeholder="Bairro" value="${v(e.bairro)}"></div>
      <div class="campo"><label for="endCompl">Complemento</label><input id="endCompl" class="input" placeholder="Apto, bloco" value="${v(e.compl)}"></div>
    </div>
    <div class="campo"><label for="endRef">Ponto de referência <span class="fraco">(opcional)</span></label><input id="endRef" class="input" placeholder="Ex.: portão verde" value="${v(e.ref)}"></div>`;
}

/* Lê os campos de endereço. Retorna null (e mostra o erro) se faltar algo. */
function lerEndereco() {
  /* Lê da tela aberta (finalizar ou perfil): as duas podem ter o formulário de endereço */
  const raiz = $(`.tela[data-tela="${telaAtual}"]`) || document;
  const valor = (id) => raiz.querySelector(id).value.trim();
  const endereco = { apelido: raiz.querySelector(".apelido.ativo").dataset.apelido, rua: valor("#endRua"), numero: valor("#endNumero"), bairro: valor("#endBairro"), compl: valor("#endCompl"), ref: valor("#endRef") };
  if (!endereco.rua || !endereco.numero || !endereco.bairro) return mostrarErro("Preencha a rua, o número e o bairro."), null;
  return endereco;
}
function mostrarErro(texto) {
  const el = ($(`.tela[data-tela="${telaAtual}"]`) || document).querySelector("#erroCadastro");
  el.textContent = texto;
  el.hidden = false;
}

/* --- Pagamento na entrega --- */
/* --- Retirada: quem entrou com o celular (avisamos quando ficar pronto) --- */
function blocoRetirada() {
  if (!estado.cliente) return blocoEntrar("Para a retirada, informe seu celular e nome. Ative as notificações para ser avisado no celular quando o pedido estiver pronto.");
  return `
    <div class="bloco">
      <h3 class="bloco__titulo">${icone("loja")} Retirada</h3>
      ${cartaoQuemEsta()}
      <div class="aviso">${icone("info", "ic--sm")}<span>Retirada em <b>${dados.lanchonete.endereco || "nossa loja"}</b>. Avisaremos quando o pedido estiver pronto.</span></div>
    </div>`;
}

/* Convênio: só aparece para o cliente conveniado (pelo cadastro do celular) */
const temConvenio = () => !!estado.cliente?.convenio;
/* CPF (11 números) ou CNPJ (14): a máscara muda sozinha pelo tamanho (compartilhado/js/utils.js) */
const formatarCpf = (v) => Fomito.mascaraDocumento(v);
function blocoConvenio() {
  const f = Fomito.FORMA_CONVENIO;
  return `
    <button class="opcao opcao--convenio ${estado.pagamento === "convenio" ? "ativa" : ""}" data-pag="convenio">
      <span class="opcao__icone">${icone(f.icone)}</span>
      <span class="opcao__texto"><span class="opcao__titulo">${f.nome}</span><span class="opcao__sub">${f.sub}</span></span>
      <span class="opcao__radio"></span>
    </button>
    ${estado.pagamento === "convenio" ? `
      <div class="campo"><label for="cpfConvenio">CPF ou CNPJ do convênio</label><input id="cpfConvenio" class="input" inputmode="numeric" data-mascara="documento" maxlength="18" autocomplete="off" placeholder="CPF ou CNPJ cadastrado" value="${formatarCpf(estado.cpfConvenio)}"><span class="pequeno fraco">Usado para confirmar sua identidade. Nada é cobrado agora; o valor é registrado na sua conta.</span></div>` : ""}`;
}

function blocoPagamento() {
  if (estado.pagamento === "convenio" && !temConvenio()) estado.pagamento = null;
  return `
    <div class="bloco">
      <h3 class="bloco__titulo">${icone("dinheiro")} Pagamento <small>${estado.modo === "retirada" ? "na retirada" : "na entrega"}</small></h3>
      <div class="pilha gap-8" id="formasPagamento">
        ${Fomito.formasDoCanal("online").map((f) => `
          <button class="opcao ${estado.pagamento === f.id ? "ativa" : ""}" data-pag="${f.id}">
            <span class="opcao__icone">${icone(f.icone)}</span>
            <span class="opcao__texto"><span class="opcao__titulo">${Fomito.esc(f.nome)}</span><span class="opcao__sub">${Fomito.esc(estado.modo === "retirada" ? f.sub.replace(/(na|da) entrega/, "$1 retirada") : f.sub)}</span></span>
            <span class="opcao__radio"></span>
          </button>
          ${f.id === "dinheiro" && estado.pagamento === "dinheiro" ? blocoTroco() : ""}`).join("")}
        ${temConvenio() ? blocoConvenio() : ""}
      </div>
    </div>`;
}

/* --- Cliques e digitação da tela de finalizar --- */
$("#checkout").addEventListener("click", async (e) => {
  const modo = e.target.closest("[data-modo]");
  if (modo) {
    estado.modo = modo.dataset.modo; estado.etapaCheckout = 1; renderCheckout();
    if (estado.modo !== "local" && !estado.cliente) pedirIdentificacao("finalizar");
    return;
  }
  if (e.target.closest("[data-voltar-etapa]")) { estado.etapaCheckout = 1; renderCheckout(); return window.scrollTo(0, 0); }

  const apelido = e.target.closest("[data-apelido]");
  if (apelido) return $$(".apelido").forEach((a) => a.classList.toggle("ativo", a === apelido));

  const endereco = e.target.closest("[data-endereco]");
  if (endereco) { estado.enderecoId = Number(endereco.dataset.endereco); return renderCheckout(); }

  const editar = e.target.closest("[data-editar-endereco]");
  if (editar) { estado.editandoEndereco = Number(editar.dataset.editarEndereco); estado.novoEndereco = false; renderCheckout(); return $("#endRua").focus(); }
  if (e.target.closest("#cancelarEdicao")) { estado.editandoEndereco = null; return renderCheckout(); }
  /* Os endereços ficam na conta do cliente: o servidor usa o celular da sessão (não precisa mandar) */
  if (e.target.closest("#salvarEdicao")) {
    const end = lerEndereco();
    if (!end) return;
    const salvo = await comSessao(() => clientes.editarEndereco("", estado.editandoEndereco, end));
    if (!salvo) return;
    estado.enderecoId = salvo.enderecoId;
    estado.editandoEndereco = null;
    renderCheckout();
    return toast("Endereço atualizado", "pin");
  }
  if (e.target.closest("#novoEndereco")) { estado.novoEndereco = true; estado.editandoEndereco = null; renderCheckout(); return $("#endRua").focus(); }
  if (e.target.closest("#cancelarEndereco")) { estado.novoEndereco = false; return renderCheckout(); }

  if (e.target.closest("#salvarEndereco") || e.target.closest("#salvarPrimeiroEndereco")) {
    const end = lerEndereco();
    if (!end) return;
    const salvo = await comSessao(() => clientes.adicionarEndereco("", end));
    if (!salvo) return;
    estado.enderecoId = salvo.enderecoId;
    estado.novoEndereco = false;
    renderCheckout();
    return toast("Endereço salvo no seu cadastro", "pin");
  }
});

$("#checkout").addEventListener("input", (e) => {
  if (e.target.id === "cpfConvenio") { e.target.value = formatarCpf(e.target.value); estado.cpfConvenio = e.target.value.replace(/\D/g, ""); renderRodapeCheckout(); }
  if (e.target.id === "mesa") estado.mesa = e.target.value;
  if (e.target.id === "nomeLocal") estado.nomeLocal = e.target.value;
  if (e.target.id === "mesa" || e.target.id === "nomeLocal") renderRodapeCheckout();
});

function blocoTroco() {

  return `
    <div class="troco">
      <span class="troco__pergunta">Troco para quanto?</span>
      <div class="troco__valor">
        <span>R$</span>
        <input class="input" id="trocoPara" inputmode="decimal" placeholder="0,00" value="${estado.trocoPara}" ${estado.semTroco ? "disabled" : ""}>
      </div>
      <div class="troco__sugestoes">
        ${sugestoesTroco().map((v) => `<button data-troco="${v}">R$ ${v}</button>`).join("")}
      </div>
      <label class="check"><input type="checkbox" id="semTroco" ${estado.semTroco ? "checked" : ""}> Não preciso de troco</label>
      <div id="resultadoTroco"></div>
    </div>`;
}

/* Sugere notas "redondas" acima do total: 50, 100, 200... */
function sugestoesTroco() {
  return [20, 50, 100, 200].filter((v) => v > total()).slice(0, 3);
}

function valorTroco() {
  return Fomito.valor(estado.trocoPara);
}

function atualizarResultadoTroco() {
  const el = $("#resultadoTroco");
  if (!el) return;
  if (estado.semTroco || !estado.trocoPara) return (el.innerHTML = "");
  const v = valorTroco();
  el.innerHTML = v < total()
    ? `<span class="troco__erro">O valor precisa ser maior que o total de ${moeda(total())}.</span>`
    : `<span class="troco__resultado">O entregador levará <strong>${moeda(v - total())}</strong> de troco.</span>`;
}

function ligarEventosTroco() {
  $("#formasPagamento")?.addEventListener("click", (e) => {
    const sug = e.target.closest("[data-troco]");
    if (sug) {
      estado.trocoPara = sug.dataset.troco;
      estado.semTroco = false;
      $("#trocoPara").value = estado.trocoPara;
      $("#trocoPara").disabled = false;
      $("#semTroco").checked = false;
      atualizarResultadoTroco();
      return renderRodapeCheckout();
    }
    const op = e.target.closest("[data-pag]");
    if (op) {
      estado.pagamento = op.dataset.pag;
      renderCheckout();
    }
  });
  $("#trocoPara")?.addEventListener("input", (e) => {
    estado.trocoPara = e.target.value;
    atualizarResultadoTroco();
    renderRodapeCheckout();
  });
  $("#semTroco")?.addEventListener("change", (e) => {
    estado.semTroco = e.target.checked;
    $("#trocoPara").disabled = estado.semTroco;
    atualizarResultadoTroco();
    renderRodapeCheckout();
  });
  atualizarResultadoTroco();
}

/* Aberto agora? Vem do servidor: dias e horário cadastrados + "Recebendo pedidos" do painel */
const lojaAgora = () => Fomito.estado.loja || { aberta: dados.lanchonete.aberta !== false, pausada: dados.lanchonete.aberta === false };
/* Fora do horário quem já tem a comanda da mesa aberta ainda pode pedir mais */
const podePedirAgora = () => lojaAgora().aberta || (estado.modo === "local" && !!minhaComanda() && !lojaAgora().pausada);
const avisoFechada = () => (lojaAgora().pausada ? "A loja não está recebendo pedidos agora."
  : `A loja está fechada agora${lojaAgora().abreEm ? `. Abre ${lojaAgora().abreEm}` : ""}.`);

function podeConfirmar() {
  if (!podePedirAgora()) return false;
  if (estado.modo === "local") {
    if (!minhaComanda() && !estado.mesaQR) return false;
    if (!estado.cliente && estado.nomeLocal.trim().length < 2) return false; // cada pedido da mesa leva o nome de quem pediu
    return true;
  }
  if (!estado.cliente) return false; // entrega e retirada: só identificado (a janelinha abre ao finalizar)
  if (estado.modo === "retirada") { /* nome e celular vêm da conta */ }
  else if (!estado.cliente || estado.novoEndereco || estado.editandoEndereco != null) return false;
  else if (!estado.cliente.enderecos.find((e) => e.id === estado.enderecoId)?.numero) return false; // endereço sem número
  if (!estado.pagamento) return false;
  if (estado.pagamento === "convenio") return estado.cpfConvenio.length === 11 || estado.cpfConvenio.length === 14;
  if (estado.pagamento === "dinheiro") return estado.semTroco || valorTroco() >= total();
  return true;
}

function renderRodapeCheckout() {
  /* Etapa 1 (entrega ou retirada): o botão leva para o pagamento */
  if (estado.modo !== "local" && estado.etapaCheckout === 1) {
    $("#rodapeCheckout").innerHTML = `
      ${linhasResumo()}
      <button class="btn btn--primario btn--bloco" id="irPagamento" ${recebimentoOk() ? "" : "disabled"}>Continuar para o pagamento ${icone("seta", "ic--sm")}</button>`;
    $("#irPagamento").onclick = () => { estado.etapaCheckout = 2; renderCheckout(); window.scrollTo(0, 0); };
    return;
  }
  $("#rodapeCheckout").innerHTML = `
    ${linhasResumo()}
    ${!podePedirAgora() ? `<span class="troco__erro centro">${avisoFechada()}</span>` : ""}
    <button class="btn btn--primario btn--bloco" id="confirmar" ${podeConfirmar() ? "" : "disabled"}>
      ${estado.modo === "entrega" ? "Confirmar pedido" : estado.modo === "retirada" ? "Confirmar pedido para retirar" : minhaComanda() ? "Adicionar à comanda" : estado.mesaQR && comandas.daMesa(estado.mesaQR)?.trancada ? "Entrar na comanda e enviar para a cozinha" : "Abrir comanda e enviar para a cozinha"}
    </button>`;
  $("#confirmar").onclick = confirmarPedido;
}

/* ---------- 7. MEUS PEDIDOS: COMANDA DA MESA E ENTREGA ----------
   Comer no local NÃO gera um pedido solto: abre (ou aumenta) a COMANDA
   da mesa. O cliente vê a comanda no início e em "Meus pedidos", pede
   mais quando quiser e pede a conta. Quando o garçom fecha a conta, a
   comanda vira um pedido antigo e some do início.
*/
const { comandas } = Fomito;
const CHAVE_MINHA = "fomito.minhaComanda";   // { mesa, abertaEm } da comanda deste celular
const guardar = (chave, valor) => { try { valor == null ? localStorage.removeItem(chave) : localStorage.setItem(chave, JSON.stringify(valor)); } catch { /* segue em memória */ } };
const recuperar = (chave, padrao) => { try { return JSON.parse(localStorage.getItem(chave)) ?? padrao; } catch { return padrao; } };

let minha = recuperar(CHAVE_MINHA, null);
let anteriores = []; // só para não repetir o aviso de conta fechada (a lista de pedidos vem do servidor)

/** A comanda aberta deste cliente (ou null se não tem / já foi fechada) */
function minhaComanda() {
  if (minha) {
    const c = comandas.daMesa(minha.mesa);
    if (c && c.abertaEm === minha.abertaEm && !c.trancada) return c;
  }
  /* Mesa lida pelo QR já tem comanda aberta: é a comanda desta pessoa também
     (não pede o nome de novo; o pedido entra direto nela) */
  const daMesa = estado.mesaQR ? comandas.daMesa(estado.mesaQR) : null;
  if (daMesa?.trancada) return null; // aberta por outra pessoa: só entra com a palavra-chave
  if (daMesa && (!minha || minha.mesa !== daMesa.mesa || minha.abertaEm !== daMesa.abertaEm)) {
    if (minha && minha.mesa === daMesa.mesa) return null; // a minha fechou: verificarFechamento cuida dela primeiro
    minha = { mesa: daMesa.mesa, abertaEm: daMesa.abertaEm };
    guardar(CHAVE_MINHA, minha);
  }
  return daMesa;
}

/** Se o garçom fechou a conta, a comanda vira pedido antigo */
function verificarFechamento() {
  if (!minha || minhaComanda()) return;
  const fechada = comandas.fechadas().find((f) => f.mesa === minha.mesa && f.abertaEm === minha.abertaEm);
  if (fechada && !anteriores.some((a) => a.numero === fechada.numero)) {
    anteriores.unshift({ tipo: "comanda", numero: fechada.numero, titulo: `Comanda · ${comandas.mesaTexto(fechada.mesa)}`, data: fechada.fechadaEm, itens: comandas.qtdItens(fechada), total: fechada.total, forma: fechada.forma });
    toast(`Conta da ${comandas.mesaTexto(fechada.mesa)} fechada. Agradecemos a visita.`, "check");
  }
  minha = null;
  guardar(CHAVE_MINHA, null);
  /* A comanda acabou: o celular esquece a mesa, como se não tivesse lido o QR.
     Um pedido novo volta a ser entrega ou retirada (para a mesa, é só ler o QR de novo). */
  if (estado.mesaQR) {
    Fomito.esquecerMesa();
    estado.mesaQR = null;
    estado.mesa = "";
    if (estado.modo === "local") estado.modo = "entrega";
  }
}

/* Leu o QR e não pediu nada em 10 minutos: o celular esquece a mesa, como se não tivesse lido.
   Ler o QR de novo recomeça a contagem. Com a comanda aberta, a mesa fica (ajuste 35 cuida do fechamento). */
const ESPERA_MESA = 10 * 60 * 1000;
function sairDaMesa() {
  Fomito.esquecerMesa();
  estado.mesaQR = null;
  estado.mesa = "";
  if (estado.modo === "local") estado.modo = "entrega";
  renderMinhaComanda();
}
function conferirMesaSemPedido() {
  if (!estado.mesaQR || minhaComanda()) return;
  const lida = recuperar("fomito.mesaQR", null)?.em || 0;
  if (Date.now() - lida >= ESPERA_MESA) sairDaMesa();
}
setInterval(conferirMesaSemPedido, 20000);

/* --- Cartão da comanda no início (abaixo do cartão da loja) --- */
function renderMinhaComanda() {
  verificarFechamento();
  conferirMesaSemPedido();
  const c = minhaComanda();
  const el = $("#minhaComanda");
  if (c) {
    const ultima = c.rodadas[c.rodadas.length - 1];
    const st = comandas.STATUS[ultima?.status] || comandas.STATUS.recebido;
    el.innerHTML = `
      <div class="comanda-cliente">
        <div class="comanda-cliente__topo">
          <span class="comanda-cliente__icone">${icone("mesa")}</span>
          <div class="pilha gap-0 flex-1 min-0"><span class="rotulo">Sua comanda</span><strong>${comandas.mesaTexto(c.mesa)}</strong></div>
          <span class="tag tag--${c.pediuConta ? "laranja" : "verde"}">${c.pediuConta ? "Conta pedida" : "Aberta"}</span>
        </div>
        <div class="comanda-cliente__info">
          <span>${comandas.qtdItens(c)} itens · ${c.rodadas.length} ${c.rodadas.length > 1 ? "pedidos" : "pedido"} · desde ${comandas.hora(c.abertaEm)}</span>
          <span class="linha" style="gap:5px">${icone(st.icone, "ic--sm")}Último pedido: <b>${st.nome}</b></span>
        </div>
        ${comandas.servico(c)?.aplicado ? `<div class="entre pequeno"><span class="suave">${comandas.textoServico(comandas.servico(c))}</span><span class="num">${moeda(comandas.servico(c).valor)}</span></div>` : ""}
        <div class="entre"><span class="suave">Total até agora</span><span class="preco">${moeda(comandas.totalComServico(c))}</span></div>
        <div class="duas">
          <button class="btn btn--contorno" data-ir="acompanhamento">Ver comanda</button>
          <button class="btn btn--primario" data-pedir-mais>${icone("mais", "ic--sm")} Pedir mais</button>
        </div>
      </div>`;
  } else if (estado.mesaQR && comandas.daMesa(estado.mesaQR)?.trancada) {
    /* Leu o QR de uma mesa com comanda aberta: vê o resumo, e ao tocar em "Ver comanda" ou
       "Pedir mais" digita a palavra-chave. Depois disso, a comanda fica liberada neste celular. */
    const t = comandas.daMesa(estado.mesaQR);
    const rs = t.resumo || { pedidos: 0, itens: 0, total: 0, ultimo: "recebido" };
    const st = comandas.STATUS[rs.ultimo] || comandas.STATUS.recebido;
    el.innerHTML = `
      <div class="comanda-cliente">
        <div class="comanda-cliente__topo">
          <span class="comanda-cliente__icone">${icone("mesa")}</span>
          <div class="pilha gap-0 flex-1 min-0"><span class="rotulo">Sua comanda</span><strong>${comandas.mesaTexto(t.mesa)}</strong></div>
          <span class="tag tag--${rs.pediuConta ? "laranja" : "verde"}">${rs.pediuConta ? "Conta pedida" : "Aberta"}</span>
        </div>
        <div class="comanda-cliente__info">
          <span>${rs.itens} itens · ${rs.pedidos} ${rs.pedidos > 1 ? "pedidos" : "pedido"} · desde ${comandas.hora(t.abertaEm)}${t.nome ? ` · em nome de ${comandas.esc(t.nome)}` : ""}</span>
          <span class="linha" style="gap:5px">${icone(st.icone, "ic--sm")}Último pedido: <b>${st.nome}</b></span>
        </div>
        <div class="entre"><span class="suave">Total até agora</span><span class="preco">${moeda(rs.total)}</span></div>
        <div class="duas">
          <button class="btn btn--contorno" data-entrar-comanda="acompanhamento">Ver comanda</button>
          <button class="btn btn--primario" data-entrar-comanda="cardapio">${icone("mais", "ic--sm")} Pedir mais</button>
        </div>
        <button class="sair-mesa" data-sair-mesa>Não está nesta mesa? Sair</button>
      </div>`;
  } else if (estado.mesaQR) {
    el.innerHTML = `
      <div class="aviso aviso--mesa">${icone("mesa", "ic--sm")}<span>Você está na <b>${comandas.mesaTexto(estado.mesaQR)}</b>. Escolha os itens; ao finalizar, a comanda da mesa será aberta.<button class="sair-mesa" data-sair-mesa>Não está nesta mesa? Sair</button></span></div>`;
  } else el.innerHTML = "";
  $("#botaoMeusPedidos").classList.toggle("tem-comanda", !!c);
}

/* --- Comer no local, no finalizar pedido --- */
function blocoLocal() {
  const c = minhaComanda();
  if (c) return `
    <div class="bloco">
      <h3 class="bloco__titulo">${icone("mesa")} Comanda da ${comandas.mesaTexto(c.mesa)}</h3>
      ${c.nome ? `<span class="pequeno suave">Aberta em nome de <b>${comandas.esc(c.nome)}</b></span>` : ""}
      <div class="comanda-resumo"><span>Já na comanda: ${comandas.qtdItens(c)} itens${comandas.servico(c)?.valor ? " (com serviço)" : ""}</span><span class="num forte">${moeda(comandas.totalComServico(c))}</span></div>
      <div class="aviso">${icone("info", "ic--sm")}<span>Estes itens serão adicionados à sua comanda. <b>Não é necessário escolher o pagamento agora:</b> o pagamento é feito no fechamento da conta, com o garçom.</span></div>
    </div>
    ${blocoQuemPede()}`;
  /* Para pedir da mesa é preciso ler o QR Code dela: ninguém pede em nome de outra mesa digitando o número.
     O botão abre a câmera dentro do cardápio (leitor-qr.js); a câmera do celular, fora dele, continua valendo. */
  if (!estado.mesaQR) return `
    <div class="bloco">
      <h3 class="bloco__titulo">${icone("mesa")} Sua mesa</h3>
      ${Fomito.leitorQR.botao()}
    </div>`;
  /* A mesa já tem comanda aberta por outra pessoa (ou pelo garçom): entra com a palavra-chave */
  const trancada = comandas.daMesa(estado.mesaQR)?.trancada ? comandas.daMesa(estado.mesaQR) : null;
  if (trancada) return `
    <div class="bloco">
      <h3 class="bloco__titulo">${icone("cadeado")} Comanda da ${comandas.mesaTexto(estado.mesaQR)}</h3>
      <span class="pequeno suave">Esta mesa já tem uma comanda aberta${trancada.nome ? ` em nome de <b>${comandas.esc(trancada.nome)}</b>` : ""}.</span>
      <div class="aviso">${icone("cadeado", "ic--sm")}<span>Ao enviar, será solicitada a <b>palavra-chave</b> da comanda. Peça a quem abriu a comanda ou ao garçom.</span></div>
    </div>
    ${blocoQuemPede()}`;
  return `
    <div class="bloco">
      <h3 class="bloco__titulo">${icone("mesa")} Sua mesa</h3>
      <div class="campo"><label for="mesa">Número da mesa</label><input id="mesa" class="input" type="number" min="1" value="${estado.mesa}" readonly><span class="pequeno fraco">Informado pelo QR Code da mesa</span></div>
      <div class="aviso">${icone("info", "ic--sm")}<span>Será aberta uma <b>comanda</b> para a sua mesa, em seu nome. Você pode fazer novos pedidos a qualquer momento. <b>Não é necessário escolher o pagamento agora:</b> o pagamento é feito no fechamento da conta, com o garçom.</span></div>
    </div>
    ${blocoQuemPede()}`;
}

/* "Ler o QR Code da mesa" (leitor-qr.js): o código lido segue o mesmo caminho do ?m= do link (Fomito.usarMesa, api.js),
   sem recarregar a página. A sacola continua e a tela volta ao finalizar com a mesa preenchida.
   Devolve null (deu certo) ou o texto do erro, que aparece no leitor. */
async function usarMesaDoQR(codigo) {
  if (!Fomito.usarMesa(codigo)) return Fomito.leitorQR.MENSAGENS.outraLoja; // fora do formato do servidor
  try {
    await Fomito.sincronizar();
  } catch (err) {
    Fomito.esquecerMesa();
    return err.message || Fomito.leitorQR.MENSAGENS.falhou;
  }
  /* O servidor não achou a mesa do código (outra loja, mesa desativada): nada muda na tela */
  if (!Fomito.estado.mesaQR) { Fomito.esquecerMesa(); return Fomito.leitorQR.MENSAGENS.outraLoja; }
  estado.mesaQR = Fomito.estado.mesaQR;
  estado.mesa = String(estado.mesaQR);
  estado.modo = "local";
  renderMinhaComanda();
  if (telaAtual === "checkout") renderCheckout();
  toast(`Você está na ${comandas.mesaTexto(estado.mesaQR)}.`, "check");
  return null;
}
document.addEventListener("click", async (e) => {
  if (!e.target.closest("[data-ler-qr-mesa]")) return;
  const r = await Fomito.leitorQR.abrir({ usarCodigo: usarMesaDoQR });
  /* O leitor fecha voltando uma entrada no histórico (o voltar do Android): o ?m= volta para o endereço do cardápio */
  if (r.lido && estado.mesaQR) Fomito.usarMesa(r.lido);
});

/* Quem está pedindo (sempre, mesmo numa comanda aberta por outra pessoa): cada pedido da comanda
   mostra o nome de quem pediu. Entrou com o celular: vai o nome da conta e os avisos chegam por notificação (push), se ativou.
   Não entrou: o celular continua opcional na mesa, basta o nome. */
function blocoQuemPede() {
  if (estado.cliente) return `
    <div class="bloco">
      <h3 class="bloco__titulo" title="Seu nome aparecerá no pedido para o garçom. Com as notificações ativas, avisamos no celular quando estiver pronto.">${icone("usuario")} Quem está pedindo?</h3>
      ${cartaoQuemEsta()}
    </div>`;
  return `
    <div class="bloco">
      <h3 class="bloco__titulo">${icone("usuario")} Quem está pedindo?</h3>
      <div class="campo"><label for="nomeLocal" title="Aparece no pedido para que o garçom saiba de quem é.">Seu nome</label><input id="nomeLocal" class="input" autocomplete="name" placeholder="Nome ou apelido" maxlength="60" value="${comandas.esc(estado.nomeLocal)}"></div>
      <button class="entrar-opcional" data-entrar-cliente title="Receba avisos no celular e mantenha o pedido salvo na sua conta.">${icone("usuario", "ic--sm")}<span><b>Entrar com o celular</b> <span class="fraco">(opcional)</span></span></button>
    </div>`;
}

/* --- Confirmar (entrega vira pedido; local vai para a comanda) ---
   A entrega vai para compartilhado/js/pedidos.js: a lanchonete aceita e
   marca pronto no painel, e o motoboy sai e finaliza na tela dele. */
/* Item 9 da lista de 01/12: o texto do "recebido" serve com ou sem a etapa de aceitar no painel
   (o cliente não precisa saber que a loja ainda vai tocar em "Aceitar"). */
const SUB_RECEBIDO = "Recebemos seu pedido. Em breve iniciaremos o preparo";
const etapas = [
  { icone: "recebido", titulo: "Pedido recebido", sub: SUB_RECEBIDO },
  { icone: "chama", titulo: "Em preparo", sub: "Seu pedido está sendo preparado" },
  { icone: "entrega", titulo: "Saiu para entrega", sub: "O entregador está a caminho" },
  { icone: "inicio", titulo: "Entregue", sub: "Agradecemos a preferência." },
];
/* Status do pedido → etapa que o cliente vê (pronto ainda aparece como "em preparo") */
const etapaDoStatus = { novo: 0, preparo: 1, pronto: 1, rota: 2, concluido: 3 };
const CHAVE_ENTREGA = "fomito.minhaEntrega";
let minhaEntrega = recuperar(CHAVE_ENTREGA, null); // número do pedido de entrega em andamento

async function confirmarPedido() {
  if (estado.modo === "local") return enviarParaComanda();
  const itens = estado.carrinho.map((i) => [i.id, i.qtd, i.extras || [], i.obs || "", i.sem || [], i.escolha || null, i.tam || null]);
  const pagamento = { pag: estado.pagamento, troco: estado.pagamento === "dinheiro" && !estado.semTroco ? valorTroco() : null, ...(estado.pagamento === "convenio" ? { cpf: estado.cpfConvenio } : {}) };
  /* Nome, celular e endereço saem da conta do cliente no servidor: aqui vai só QUAL endereço */
  /* taxaVista (Etapa 5 · lote 5): a taxa que o resumo mostrou; se a loja mudou, o servidor recusa com 409 */
  const subtotalVisto = subtotalNaTela ?? subtotal(); // promoção (07/12): o subtotal que o resumo mostrou
  const corpo = estado.modo === "retirada" ? { modo: "retirada", itens, ...pagamento, subtotalVisto } : { modo: "entrega", enderecoId: estado.enderecoId, itens, ...pagamento, taxaVista: taxaMostrada ?? taxaEntrega(), subtotalVisto };
  let p;
  try {
    p = await comSessao(() => Fomito.pedidos.criar(corpo));
  } catch (err) {
    if (err.codigo === "bloqueado") return avisoBloqueado();
    if (err.codigo === "preco_mudou") return precoMudou(confirmarPedido);
    if (err.codigo !== "taxa_mudou") throw err;
    /* A taxa mudou com a tela aberta: busca o cardápio de novo, atualiza o total e pede a confirmação */
    await Fomito.sincronizar().catch(() => {});
    if (!$('[data-tela="checkout"]').hidden) renderRodapeCheckout();
    const taxa = taxaEntrega();
    const texto = `${taxa > 0 ? `A taxa de entrega agora é ${moeda(taxa)}` : "A entrega agora é grátis"}. O novo total do pedido é ${moeda(total())}.`;
    if (!(await Fomito.confirmar("Taxa de entrega atualizada", texto, "Confirmar pedido", false))) return;
    taxaMostrada = taxa; // a pessoa confirmou o total com a taxa nova
    return confirmarPedido();
  }
  if (!p) return;
  taxaMostrada = null; // o próximo pedido começa sem aviso
  avisoTaxa = null;
  subtotalNaTela = null;
  avisoPreco = false;
  minhaEntrega = p.num;
  guardar(CHAVE_ENTREGA, minhaEntrega);
  estado.carrinho = [];
  atualizarBarraSacola();
  irPara("acompanhamento");
  if (p.repetido) toast(Fomito.textoRepetido(p), "info"); // Lote 3C: o pedido JÁ estava registrado (reenvio)
  else setTimeout(perguntarPush, 600); // notificações do pedido (11/12): pergunta logo depois do pedido
}

/** 409 "preco_mudou" (promoção, 07/12): busca o cardápio de novo, mostra as linhas e o total novos e pede a confirmação */
async function precoMudou(enviarDeNovo) {
  await Fomito.sincronizar().catch(() => {});
  avisoPreco = true;
  if (!$('[data-tela="checkout"]').hidden) atualizarPrecosCheckout();
  if (!(await Fomito.confirmar("Preço atualizado", `O preço de um item mudou. O novo total do pedido é ${moeda(total())}.`, "Confirmar pedido", false))) return;
  subtotalNaTela = subtotal(); // a pessoa confirmou o total com o preço novo
  return enviarDeNovo();
}

async function enviarParaComanda() {
  /* Comanda aberta por outra pessoa e este celular ainda não entrou: pede a palavra-chave antes */
  if (!minhaComanda() && comandas.daMesa(estado.mesaQR)?.trancada && !(await liberarComanda())) return;
  const aberta = minhaComanda();
  const mesa = aberta ? aberta.mesa : Number(estado.mesa);
  const jaTinha = !aberta && comandas.daMesa(mesa); // alguém da mesa (ou o garçom) já abriu
  /* O celular vai pela sessão (o servidor usa o de quem entrou); sem entrar, só o nome */
  let c;
  try {
    c = await comandas.lancar(mesa, estado.carrinho, { nome: estado.cliente ? estado.cliente.nome : estado.nomeLocal.trim(), subtotalVisto: subtotalNaTela ?? subtotal() });
  } catch (err) {
    if (err.codigo === "preco_mudou") return precoMudou(enviarParaComanda); // promoção (07/12), como no pedido
    throw err;
  }
  subtotalNaTela = null;
  avisoPreco = false;
  minha = { mesa, abertaEm: c.abertaEm };
  guardar(CHAVE_MINHA, minha);
  estado.carrinho = [];
  atualizarBarraSacola();
  renderMinhaComanda();
  irPara("acompanhamento");
  if (c.repetida) return toast(Fomito.textoRepetido(c), "info"); // Lote 3C: a rodada JÁ estava registrada (reenvio)
  toast(aberta || jaTinha ? `Itens adicionados à comanda da ${comandas.mesaTexto(mesa)}` : `Comanda da ${comandas.mesaTexto(mesa)} aberta`, "mesa");
}

/* --- Tela "Meus pedidos" --- */
/* "Meus pedidos": o que está em andamento (comanda aberta e pedidos ainda não entregues)
   e, embaixo, todos os pedidos anteriores deste celular (entrega, retirada e mesa),
   vindos do servidor. Tocar num cartão abre os detalhes. */
const ATIVOS = ["novo", "preparo", "pronto", "rota"];
function renderAcompanhamento() {
  verificarFechamento();
  const c = minhaComanda();
  const partes = [];
  if (c) partes.push(telaComanda(c));
  const meus = Fomito.pedidos.lista();
  meus.filter((p) => ATIVOS.includes(p.status)).forEach((p) => partes.push(telaEntrega(p)));
  /* Pedidos anteriores (e o convite para avaliar) só com a conta aberta (ajuste 81). Sem entrar,
     aparece só o que está em andamento agora neste celular (a entrega a caminho, a mesa aberta). */
  const antigos = estado.cliente ? [
    ...meus.filter((p) => !ATIVOS.includes(p.status)).map((p) => ({ tipo: p.modo === "local" ? "retirada" : "entrega", chave: `p${p.num}`, data: p.entregueEm || p.canceladoEm || p.criadoEm, p })),
    ...comandas.fechadas().map((f) => ({ tipo: "comanda", chave: `c${f.numero}`, data: f.fechadaEm, f })),
  ].sort((a, b) => b.data - a.data) : [];
  if (antigos.length) partes.push(listaAnteriores(antigos));
  /* Em cima: de quem são os pedidos (a conta), ou o pedido para entrar */
  const conta = estado.cliente ? `
    <div class="card conta-pedidos" title="Seus pedidos ficam salvos na sua conta, em qualquer aparelho.">${cartaoQuemEsta()}</div>` : `
    <div class="card conta-pedidos conta-pedidos--entrar conta-pedidos--bloqueio">
      <span class="conta-pedidos__icone">${icone("cadeado")}</span>
      <div class="pilha gap-4 alinha-centro centro">
        <span class="forte">Para ver os seus pedidos, entre na sua conta</span>
      </div>
      <button class="btn btn--primario btn--bloco" data-entrar-cliente="pedidos" title="Entre com o seu celular e a sua senha. Seus pedidos e avaliações ficam salvos na conta, em qualquer aparelho.">Entrar</button>
    </div>`;
  /* Embaixo: falar com a loja (ligar ou WhatsApp), já citando o pedido em andamento */
  const contato = contatoDaLoja();
  const emAndamento = meus.find((p) => ATIVOS.includes(p.status));
  const mensagem = emAndamento ? `Olá! Sobre o meu pedido #${emAndamento.num}.` : c ? `Olá! Estou na ${comandas.mesaTexto(c.mesa)}.` : "Olá! Vim pelo cardápio digital.";
  const fale = contato ? `
    <div class="card fale-loja">
      <div class="pilha gap-2"><span class="forte">Precisa de ajuda?</span><span class="pequeno suave">Fale com ${comandas.esc(Fomito.config.ler().marca.nome)} por telefone ou WhatsApp.</span></div>
      <div class="loja__contato">${botoesContato(contato, mensagem)}</div>
    </div>` : "";
  const convite = conviteAvaliar();
  $("#acompanhamento").innerHTML = conta + convite + (partes.join(`<hr class="divisor">`) || (!estado.cliente ? "" : `
    <div class="estado-vazio estado-vazio--pagina"><span class="estado-vazio__icone">${icone("pedidos", "ic--lg")}</span><p>${estado.cliente ? "Você ainda não fez nenhum pedido." : "Entre com o seu celular para ver os seus pedidos."}</p><button class="btn btn--secundario" data-ir="cardapio">Ver cardápio</button></div>`)) + fale;
}

function telaComanda(c) {
  return `
    <div class="status">
      <span class="rotulo">Comanda · ${comandas.mesaTexto(c.mesa)}</span>
      <h3 class="status__titulo" style="font-family:var(--fonte-marca);font-weight:800">${c.pediuConta ? "Conta pedida" : "Comanda aberta"}</h3>
      <span class="suave">${c.pediuConta ? "O garçom trará a conta em instantes." : "Você pode fazer novos pedidos a qualquer momento. O pagamento é feito no final."}</span>
    </div>
    <div class="card comanda-pessoas">
      ${c.nome ? `<div class="entre pequeno"><span class="suave">Responsável</span><b>${comandas.esc(c.nome)}</b></div>` : ""}
      ${comandas.integrantes(c).length > 1 ? `<div class="entre pequeno"><span class="suave">Pediram</span><span style="text-align:right">${comandas.integrantes(c).map(comandas.esc).join(", ")}</span></div>` : ""}
      ${c.palavra ? `
        <div class="palavra-cliente palavra-cliente--grande" title="Somente o garçom pode alterá-la.">${icone("cadeado", "ic--sm")}<span>Palavra-chave da mesa: <b>${comandas.esc(c.palavra)}</b><br><span class="pequeno fraco">Seus acompanhantes precisam dela para pedir nesta comanda.</span></span></div>` : ""}
    </div>
    <div class="card rodadas">
      ${c.rodadas.map((r, i) => {
        const st = comandas.STATUS[r.status];
        return `
          <div class="rodada">
            <div class="entre"><span class="forte">${i + 1}º pedido <span class="pequeno fraco">· ${comandas.hora(r.hora)} · ${r.por === "qr" ? comandas.esc(r.nome || "pelo QR") : "pelo garçom"}</span></span><span class="tag tag--${st.cor}">${st.nome}</span></div>
            ${r.itens.map((it) => `<div class="entre pequeno"><span>${it.qtd}× ${it.nome || Fomito.produto(it.id).nome}${adicionaisDe(it).length ? ` <span class="fraco">+ ${escA(textoAdicionais(it))}</span>` : ""}${it.obs ? `<br><span class="fraco">${comandas.esc(it.obs)}</span>` : ""}</span><span class="num">${moeda(comandas.precoItem(it))}</span></div>`).join("")}
          </div>`;
      }).join("")}
      ${comandas.servico(c)?.aplicado ? `<div class="entre pequeno"><span class="suave">${comandas.textoServico(comandas.servico(c))}</span><span class="num">${moeda(comandas.servico(c).valor)}</span></div>` : ""}
      <div class="entre resumo__total"><span class="forte">Total da comanda</span><span class="preco">${moeda(comandas.totalComServico(c))}</span></div>
    </div>
    ${c.pediuConta ? `
      <div class="aviso">${icone("conta", "ic--sm")}<span>O pagamento é feito na mesa, em dinheiro, Pix ou cartão. Ainda é possível fazer novos pedidos.</span></div>` : ""}
    <div class="duas">
      <button class="btn btn--contorno" data-pedir-mais>${icone("mais", "ic--sm")} Pedir mais</button>
      <button class="btn btn--primario" data-pedir-conta ${c.pediuConta ? "disabled" : ""}>${icone("conta", "ic--sm")} ${c.pediuConta ? "Conta pedida" : "Pedir a conta"}</button>
    </div>`;
}

/* O motivo que a loja escreveu ao cancelar (o mesmo que vai na notificação) */
function motivoDoCancelamento(p) {
  if (!p.motivoCancelamento) return "";
  const esc = String(p.motivoCancelamento).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return `<div class="motivo-cancelado">${icone("info", "ic--sm")}<span><b>Motivo:</b> ${esc}</span></div>`;
}

/* ---------- Notificações push do pedido (11/12, decisão do Miguel) ----------
   No lugar das mensagens de andamento no WhatsApp: o celular recebe um aviso a cada etapa (recebido, em preparo,
   saiu, pronto para retirar, entregue), mesmo com o app fechado, como as notificações do YouTube e do Mercado Livre.
   Logo depois do pedido, a tela pergunta se a pessoa quer ativar. No iPhone, só funciona com o cardápio na Tela de
   Início: a tela explica o passo a passo. Regras do aparelho em compartilhado/js/push.js; envio em src/push.js. */
var situacaoPush = null; // "ligado", "desligado", "bloqueado", "iphone", "indisponivel" (null: ainda conferindo)
async function conferirPush() {
  const antes = situacaoPush;
  situacaoPush = await Fomito.push.situacao().catch(() => "indisponivel");
  if (situacaoPush !== antes && !$('[data-tela="acompanhamento"]').hidden) renderAcompanhamento();
  return situacaoPush;
}
/** Cartão na tela do pedido em andamento: ativar os avisos, como fazer no iPhone, ou que já estão ligados */
function avisoPush(pedido) {
  if (!ATIVOS.includes(pedido.status)) return "";
  const s = situacaoPush;
  if (s === "ligado") return `
    <div class="aviso-push aviso-push--ligado">
      <span class="aviso-push__icone">${icone("sino", "ic--sm")}</span>
      <span>Notificações ativadas. Você receberá um aviso <b>a cada etapa</b> do pedido neste celular. Esta tela pode ser fechada.</span>
    </div>`;
  if (s === "desligado") return `
    <div class="aviso-push">
      <span class="aviso-push__icone">${icone("sino", "ic--sm")}</span>
      <div class="pilha gap-4 min-0">
        <span><b>Quer ser avisado quando o pedido andar?</b> Ative as notificações e receba um aviso a cada etapa, mesmo com o app fechado.</span>
        <button type="button" class="btn btn--primario btn--sm" data-ativar-push>${icone("sino", "ic--sm")} Ativar notificações</button>
      </div>
    </div>`;
  if (s === "iphone") return `
    <div class="aviso-push">
      <span class="aviso-push__icone">${icone("sino", "ic--sm")}</span>
      <div class="pilha gap-4 min-0">
        <span><b>Quer ser avisado quando o pedido andar?</b> No iPhone, os avisos chegam só com o cardápio na Tela de Início.</span>
        <button type="button" class="btn btn--contorno btn--sm" data-push-iphone>Ver como fazer</button>
      </div>
    </div>`;
  if (s === "bloqueado") return `
    <div class="aviso-push aviso-push--bloqueado">
      <span class="aviso-push__icone">${icone("info", "ic--sm")}</span>
      <span>${Fomito.push.textoBloqueado()}</span>
    </div>`;
  return "";
}

/** Toque em "Ativar notificações": o navegador pergunta "Permitir notificações?" */
async function ativarPush() {
  try {
    const r = await Fomito.push.ativar("cliente");
    if (r === "ligado") toast("Notificações ativadas. Você receberá um aviso a cada etapa do pedido.", "sino");
    else if (r === "bloqueado") toast("As notificações ficaram bloqueadas. Você pode acompanhar o pedido por esta tela.", "info");
  } catch {
    toast("Não foi possível ativar as notificações agora. Tente novamente.", "info");
  }
  await conferirPush();
  if (!$('[data-tela="acompanhamento"]').hidden) renderAcompanhamento();
}

/* Janela de baixo com um texto e botões; devolve { camada, fechar } */
function janelaPush(html) {
  const camada = document.createElement("div");
  camada.className = "sobreposicao";
  camada.innerHTML = `<div class="folha dialogo__folha janela-push" role="dialog" aria-modal="true" aria-labelledby="tituloPush">${html}</div>`;
  const fechar = () => camada.remove();
  camada.addEventListener("click", (e) => { if (e.target === camada || e.target.closest("[data-fechar-push]")) fechar(); });
  document.body.appendChild(camada);
  return { camada, fechar };
}

/** iPhone fora da Tela de Início: passo a passo para adicionar e ativar */
function mostrarPassosIphone() {
  janelaPush(`
    <span class="janela-push__icone">${icone("sino")}</span>
    <h2 id="tituloPush">Avisos do pedido no iPhone</h2>
    <p class="suave">Para receber um aviso a cada etapa do pedido, coloque o cardápio na Tela de Início. Leva menos de um minuto:</p>
    <ol class="janela-push__passos">${Fomito.push.PASSOS_IPHONE.map((t) => `<li>${t}</li>`).join("")}</ol>
    <p class="pequeno fraco">Precisa do iOS 16.4 ou mais novo. Enquanto isso, você acompanha o pedido por esta tela.</p>
    <div class="janela-push__botoes"><button type="button" class="btn btn--primario btn--bloco" data-fechar-push>Entendi</button></div>`);
}

/** Logo depois do pedido: pergunta uma vez se a pessoa quer os avisos (não insiste: "Agora não" vale por 3 dias) */
async function perguntarPush() {
  const s = await conferirPush();
  if (Fomito.push.disseAgoraNao() || !["desligado", "iphone"].includes(s)) return;
  if (s === "iphone") {
    Fomito.push.agoraNao(); // o passo a passo aparece uma vez; depois fica o botão "Ver como fazer" na tela do pedido
    return mostrarPassosIphone();
  }
  const { camada, fechar } = janelaPush(`
    <span class="janela-push__icone">${icone("sino")}</span>
    <h2 id="tituloPush">Quer ser avisado quando o pedido andar?</h2>
    <p class="suave">Ative as notificações e receba um aviso neste celular quando o pedido for aceito, sair para entrega ou ficar pronto, mesmo com o app fechado.</p>
    <p class="pequeno fraco">Em seguida o celular vai perguntar se pode mostrar notificações: toque em <b>Permitir</b>.</p>
    <div class="janela-push__botoes">
      <button type="button" class="btn btn--primario btn--bloco" data-sim-push>${icone("sino", "ic--sm")} Ativar notificações</button>
      <button type="button" class="btn btn--contorno btn--bloco" data-fechar-push data-nao-push>Agora não</button>
    </div>`);
  camada.querySelector("[data-sim-push]").addEventListener("click", () => { fechar(); ativarPush(); });
  camada.querySelector("[data-nao-push]").addEventListener("click", () => Fomito.push.agoraNao());
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-ativar-push]")) return ativarPush();
  if (e.target.closest("[data-push-iphone]")) return mostrarPassosIphone();
});

function telaEntrega(pedido) {
  /* Mesclar pedidos (11/12): a loja juntou este pedido a outro do mesmo cliente */
  if (pedido.status === "cancelado" && pedido.juntadoNo) return `
    <div class="status">
      <span class="rotulo">Pedido #${pedido.num} · ${pedido.modo === "local" ? "Retirada" : "Entrega"}</span>
      <h3 class="status__titulo" style="font-family:var(--fonte-marca);font-weight:800">Juntado ao pedido #${pedido.juntadoNo.num}</h3>
      <span class="suave">A loja juntou os itens deste pedido ao pedido #${pedido.juntadoNo.num}, para você receber e pagar tudo de uma vez. Acompanhe pelo pedido #${pedido.juntadoNo.num}. Nada é cobrado por este número.</span>
    </div>`;
  if (pedido.status === "cancelado") return `
    <div class="status">
      <span class="rotulo">Pedido #${pedido.num} · ${pedido.modo === "local" ? "Retirada" : "Entrega"}</span>
      <h3 class="status__titulo" style="font-family:var(--fonte-marca);font-weight:800">Pedido cancelado</h3>
      ${motivoDoCancelamento(pedido)}
      <span class="suave">${pedido.pagoAntes ? "O valor que você pagou será devolvido pela loja." : "Nenhum valor foi cobrado."} Em caso de dúvida, fale com a loja${dados.lanchonete.telefone ? ` pelo ${dados.lanchonete.telefone}` : ""}.</span>
    </div>`;
  if (pedido.modo === "local") return telaRetirada(pedido);
  const passo = etapaDoStatus[pedido.status];
  const atual = etapas[passo];
  const forma = Fomito.formaPag(pedido.pag);
  const pagamento = pedido.pagoAntes ? textoPagoAntes(pedido, "entrega") : textoParte(pedido, "entrega") || `Pagamento na entrega: <b>${forma?.nome}</b>${pedido.pag === "dinheiro" ? (pedido.troco ? `, troco para ${moeda(pedido.troco)} (o entregador leva ${moeda(pedido.troco - aPagar(pedido))})` : ", sem troco") : ""}.`;
  const sub = {
    novo: atual.sub,
    preparo: atual.sub,
    pronto: "Pedido pronto. Aguardando a saída do entregador",
    rota: `${pedido.motoboy?.split(" ")[0] || "O entregador"} saiu às ${Fomito.pedidos.hora(pedido.saiuEm)} e está a caminho`,
    concluido: `Pedido entregue às ${Fomito.pedidos.hora(pedido.entregueEm)}. Agradecemos a preferência.`,
  }[pedido.status];
  return `
    <div class="status">
      <span class="rotulo">Pedido #${pedido.num} · Entrega</span>
      <h3 class="status__titulo" style="font-family:var(--fonte-marca);font-weight:800">${atual.titulo}</h3>
      <span class="suave">${pedido.status === "concluido" ? sub : `${sub} · previsão ${dados.lanchonete.tempoEntrega}`}</span>
      <div class="status__progresso" style="grid-template-columns:repeat(${etapas.length},1fr)">
        ${etapas.map((_, i) => `<span class="${i < passo || pedido.status === "concluido" ? "feito" : i === passo ? "atual" : ""}"></span>`).join("")}
      </div>
    </div>
    ${avisoPush(pedido)}
    <div class="card linha-tempo">
      ${etapas.map((e, i) => `
        <div class="etapa ${i < passo || pedido.status === "concluido" ? "feita" : ""} ${i === passo && pedido.status !== "concluido" ? "atual" : ""}">
          <span class="etapa__ponto">${icone(i < passo || pedido.status === "concluido" ? "check" : e.icone, "ic--sm")}</span>
          <div><div class="etapa__titulo">${e.titulo}</div><div class="pequeno suave">${i === passo ? sub : e.sub}</div></div>
        </div>`).join("")}
    </div>
    <div class="card resumo">
      <span class="rotulo">Itens</span>
      ${pedido.itens.map((item) => `<div class="entre pequeno"><span>${item[1]}× ${item[5] || Fomito.produto(item[0]).nome}${item[3] ? `<br><span class="fraco">${comandas.esc(item[3])}</span>` : ""}</span><span class="num">${moeda(Fomito.pedidos.precoItem(item))}</span></div>`).join("")}
      ${linhaDesconto(pedido)}<div class="entre resumo__total"><span class="forte">${aPagar(pedido) !== pedido.total ? "Total a pagar" : "Total"}</span><span class="preco">${moeda(aPagar(pedido))}</span></div>
    </div>
    <div class="aviso">${icone("pin", "ic--sm")}<span>Entregar para <b>${pedido.cliente}</b> em ${pedido.endereco}</span></div>
    <div class="aviso ${pedido.pagoAntes ? "aviso--pago" : ""}">${icone(pedido.pagoAntes ? "check" : forma?.icone || "dinheiro", "ic--sm")}<span>${pagamento}</span></div>`;
}

/* Pago só uma parte antes (Miguel, 18/12): quanto já foi pago e quanto falta pagar na entrega ou na retirada */
function textoParte(pedido, tipo) {
  const parte = Fomito.pedidos.parteAberta?.(pedido);
  if (!(parte > 0)) return "";
  const forma = Fomito.formaPag(pedido.pag);
  return `<b>Você já pagou ${moeda(parte)}</b> (${Fomito.esc(Fomito.pedidos.textoFormas(pedido))}). Falta pagar <b>${moeda(Fomito.pedidos.aReceber(pedido))}</b> ${tipo === "entrega" ? "na entrega" : "na retirada"}${forma && tipo === "entrega" ? ` (${forma.nome.toLowerCase().replace(/^pix$/, "Pix")})` : ""}.`;
}

/* Pago antes (ex.: pagou o Pix por telefone): o entregador ou a loja não cobram de novo */
function textoPagoAntes(pedido, tipo) {
  const f = Fomito.formaPag(pedido.pagoCom);
  const valor = aPagar(pedido);
  const partes = Fomito.pedidos.textoPartes?.(pedido); // 18/12: pago em mais de uma forma
  return `<b>Pagamento recebido</b>: ${moeda(valor)} ${partes ? `em partes (${partes})` : `no ${(f?.nome || pedido.pagoCom || "").toLowerCase().replace(/^pix$/, "Pix")}`}. ${tipo === "entrega" ? "O entregador não fará nenhuma cobrança." : "Na retirada, não é necessário pagar novamente."}`;
}

/* Desconto dado pela loja (no pedido ou na hora de pagar): o cliente vê o valor do pedido, o desconto e quanto paga */
const aPagar = (p) => (Fomito.pedidos.temParte?.(p) ? Fomito.pedidos.aCobrar(p) : Fomito.pedidos.valorPago(p)); // "outro valor" do pagamento, senão o valor com o desconto do pedido (pago só uma parte: o total)
function linhaDesconto(p) {
  const dif = p.ajusteValor ? p.ajusteValor.diferenca : Fomito.pedidos.difAjuste(p);
  if (!dif) return "";
  return `<div class="entre pequeno"><span class="suave">Valor do pedido</span><span class="num">${moeda(p.total)}</span></div>
    <div class="entre pequeno"><span class="${dif < 0 ? "texto-desconto" : "suave"}">${dif < 0 ? "Desconto da loja" : "Acréscimo"}</span><span class="num">${dif < 0 ? "−" : "+"} ${moeda(Math.abs(dif))}</span></div>`;
}

/* Pedido para retirar na loja: recebido → em preparo → pronto para retirar → retirado */
function telaRetirada(pedido) {
  const passos = [
    { icone: "recebido", titulo: "Pedido recebido", sub: SUB_RECEBIDO },
    { icone: "chama", titulo: "Em preparo", sub: "Seu pedido está sendo preparado" },
    { icone: "sino", titulo: "Pronto para retirada", sub: "Seu pedido está pronto e aguardando você na loja." },
    { icone: "check", titulo: "Retirado", sub: "Agradecemos a preferência." },
  ];
  const passo = { novo: 0, preparo: 1, pronto: 2, concluido: 3 }[pedido.status] ?? 0;
  const feito = pedido.status === "concluido";
  const forma = Fomito.formaPag(pedido.pag);
  return `
    <div class="status">
      <span class="rotulo">Pedido #${pedido.num} · Retirada</span>
      <h3 class="status__titulo" style="font-family:var(--fonte-marca);font-weight:800">${passos[passo].titulo}</h3>
      <span class="suave">${passos[passo].sub}</span>
      <div class="status__progresso" style="grid-template-columns:repeat(${passos.length},1fr)">
        ${passos.map((_, i) => `<span class="${i < passo || feito ? "feito" : i === passo ? "atual" : ""}"></span>`).join("")}
      </div>
    </div>
    ${pedido.status === "pronto" ? cartaoProntoRetirar(pedido) : ""}
    ${avisoPush(pedido)}
    <div class="card linha-tempo">
      ${passos.map((e, i) => `
        <div class="etapa ${i < passo || feito ? "feita" : ""} ${i === passo && !feito ? "atual" : ""}">
          <span class="etapa__ponto">${icone(i < passo || feito ? "check" : e.icone, "ic--sm")}</span>
          <div><div class="etapa__titulo">${e.titulo}</div><div class="pequeno suave">${e.sub}</div></div>
        </div>`).join("")}
    </div>
    <div class="card resumo">
      <span class="rotulo">Itens</span>
      ${pedido.itens.map((item) => `<div class="entre pequeno"><span>${item[1]}× ${item[5] || Fomito.produto(item[0]).nome}${item[3] ? `<br><span class="fraco">${comandas.esc(item[3])}</span>` : ""}</span><span class="num">${moeda(Fomito.pedidos.precoItem(item))}</span></div>`).join("")}
      ${linhaDesconto(pedido)}<div class="entre resumo__total"><span class="forte">${aPagar(pedido) !== pedido.total ? "Total a pagar" : "Total"}</span><span class="preco">${moeda(aPagar(pedido))}</span></div>
    </div>
    <div class="aviso">${icone("loja", "ic--sm")}<span>Retirar em <b>${dados.lanchonete.endereco || "nossa loja"}</b> em nome de <b>${pedido.cliente}</b>.</span></div>
    ${pedido.pagoAntes ? `<div class="aviso aviso--pago">${icone("check", "ic--sm")}<span>${textoPagoAntes(pedido, "retirada")}</span></div>` : textoParte(pedido, "retirada") ? `<div class="aviso">${icone("dinheiro", "ic--sm")}<span>${textoParte(pedido, "retirada")}</span></div>` : forma ? `<div class="aviso">${icone(forma.icone, "ic--sm")}<span>Pagamento na retirada: <b>${forma.nome}</b>${pedido.pag === "dinheiro" && pedido.troco ? `, troco para ${moeda(pedido.troco)}` : ""}.</span></div>` : ""}`;
}

/* Retirada pronta (Miguel, 10/12): destaque verde no acompanhamento, com onde retirar e o que dizer ao chegar */
function cartaoProntoRetirar(pedido) {
  const loja = dados.lanchonete;
  const mapa = loja.endereco ? Fomito.linkMapa(loja) : "";
  return `
    <div class="pronto-retirar" role="status">
      <span class="pronto-retirar__icone">${icone("sino")}</span>
      <div class="pilha gap-4 min-0">
        <b class="pronto-retirar__titulo">Seu pedido está pronto para retirada</b>
        <span>Ele já está aguardando você${loja.endereco ? ` em <b>${comandas.esc(loja.endereco)}</b>` : " na loja"}.</span>
        <span>Ao chegar, informe o seu nome ou o número do pedido: <b>#${pedido.num}</b>.</span>
        ${mapa ? `<a class="pronto-retirar__mapa" href="${mapa}" target="_blank" rel="noopener">${icone("pin", "ic--sm")} Ver no mapa</a>` : ""}
      </div>
    </div>`;
}

const dataHora = (ts) => new Date(ts).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " às " + comandas.hora(ts);
const TITULO_TIPO = { entrega: "Entrega", retirada: "Retirada", comanda: "Comanda" };
const ICONE_TIPO = { entrega: "entrega", retirada: "loja", comanda: "mesa" };

function listaAnteriores(lista) {
  return `
    <div class="pilha gap-10">
      <span class="rotulo">Pedidos anteriores</span>
      ${lista.map((a) => {
        const cancelado = a.p?.status === "cancelado";
        const numero = a.p ? a.p.num : a.f.numero;
        const titulo = a.tipo === "comanda" ? `Comanda · ${comandas.mesaTexto(a.f.mesa)}` : TITULO_TIPO[a.tipo];
        const itens = a.p ? Fomito.pedidos.qtdItens(a.p) : comandas.qtdItens(a.f);
        const total = a.p ? a.p.total : a.f.total;
        const tag = cancelado && a.p.juntadoNo ? ["cinza", `Juntado ao #${a.p.juntadoNo.num}`] : cancelado ? ["vermelho", "Cancelado"] : a.tipo === "comanda" ? ["verde", "Paga"] : a.tipo === "retirada" ? ["verde", "Concluído"] : ["verde", "Entregue"];
        return `
        <button class="card anterior" data-ver-pedido="${a.chave}">
          <span class="anterior__icone">${icone(ICONE_TIPO[a.tipo], "ic--sm")}</span>
          <div class="pilha gap-0 flex-1 min-0" style="text-align:left"><span class="forte">${titulo}</span><span class="pequeno suave">#${numero} · ${dataHora(a.data)} · ${itens} ${itens === 1 ? "item" : "itens"}</span>${cancelado && a.p.motivoCancelamento && !a.p.juntadoNo ? `<span class="pequeno anterior__motivo">Motivo: ${String(a.p.motivoCancelamento).replace(/&/g, "&amp;").replace(/</g, "&lt;")}</span>` : ""}</div>
          <div class="pilha gap-2 alinha-fim"><span class="num forte">${moeda(total)}</span><span class="tag tag--${tag[0]}">${tag[1]}</span>${cancelado ? "" : seloAvaliacao(a.chave)}</div>
          <span class="anterior__seta">${icone("seta", "ic--sm")}</span>
        </button>`;
      }).join("")}
    </div>`;
}

/* Detalhes de um pedido anterior: itens, pagamento e quanto foi pago */
function abrirDetalhePedido(chave) {
  const tipoChave = chave[0];
  const numero = Number(chave.slice(1));
  const p = tipoChave === "p" ? Fomito.pedidos.doNumero(numero) : null;
  const f = tipoChave === "c" ? comandas.fechadas().find((x) => x.numero === numero) : null;
  if (!p && !f) return;
  const formas = Fomito.NOMES_FORMAS; // lote 8: pelo cadastro
  const linhaItem = (qtd, nome, valor, obs, extras = []) => `
    <div class="detalhe-item">
      <div class="entre"><span><b>${qtd}×</b> ${nome}</span><span class="num">${moeda(valor)}</span></div>
      ${extras.length ? `<span class="pequeno suave">+ ${extras.join(", ")}</span>` : ""}
      ${obs ? `<span class="pequeno detalhe-item__obs">${comandas.esc(obs)}</span>` : ""}
    </div>`;
  const nomesExtras = (id, ids = []) => Fomito.adicionaisEscolhidos(Fomito.produto(id), ids).map(Fomito.nomeAdicional); // "2x Ovo"
  let corpo;
  if (p) {
    const retirada = p.modo === "local";
    const subtotal = p.itens.reduce((s, it) => s + Fomito.pedidos.precoItem(it), 0);
    const pago = p.pagoCom
      ? `${formas[p.pagoCom] || p.pagoCom}${p.recebido ? ` · pago com ${moeda(p.recebido)}${p.trocoDado ? `, troco de ${moeda(p.trocoDado)}` : ""}` : ""}`
      : `${formas[p.pag] || "-"}${p.pag === "dinheiro" && p.troco ? ` · troco para ${moeda(p.troco)}` : ""}`;
    corpo = `
      <div class="detalhe-cabeca">
        <span class="tag tag--${p.juntadoNo ? "cinza" : p.status === "cancelado" ? "vermelho" : "verde"}">${p.juntadoNo ? `Juntado ao pedido #${p.juntadoNo.num}` : p.status === "cancelado" ? "Cancelado" : retirada ? "Concluído" : "Entregue"}</span>
        <span class="pequeno suave">${dataHora(p.criadoEm)}</span>
      </div>
      ${p.juntadoNo ? `<div class="detalhe-bloco"><span class="pequeno suave">A loja juntou os itens deste pedido ao pedido #${p.juntadoNo.num}, para você receber e pagar tudo de uma vez.</span></div>`
        : p.status === "cancelado" ? `<div class="detalhe-bloco"><span class="rotulo">Motivo do cancelamento</span>${motivoDoCancelamento(p) || `<span class="pequeno suave">A loja cancelou este pedido.</span>`}</div>` : ""}
      <div class="detalhe-bloco"><span class="rotulo">Itens</span>
        <div class="lista-rolagem">${p.itens.map((it) => linhaItem(it[1], it[5] || Fomito.produto(it[0]).nome, Fomito.pedidos.precoItem(it), it[3], nomesExtras(it[0], it[2]))).join("")}</div>
        <div class="detalhe-totais">
          <div class="entre pequeno"><span class="suave">Subtotal</span><span class="num">${moeda(subtotal)}</span></div>
          ${retirada ? "" : `<div class="entre pequeno"><span class="suave">Taxa de entrega</span><span class="num">${Fomito.taxaTexto(p.taxa ?? 0)}</span></div>`}
          ${linhaDesconto(p)}<div class="entre"><span class="forte">Total</span><span class="preco">${moeda(aPagar(p))}</span></div>
        </div>
      </div>
      <div class="detalhe-bloco"><span class="rotulo">Pagamento</span>
        <span>${p.juntadoNo ? `Pago junto com o pedido #${p.juntadoNo.num}.` : p.status === "cancelado" ? (p.pagoAntes ? "Pedido cancelado. O valor que você pagou será devolvido pela loja." : "Pedido cancelado. Nenhum valor foi cobrado.") : pago}</span>
        ${p.status === "cancelado" ? "" : `<span class="pequeno suave">Valor pago: <b>${moeda(aPagar(p))}</b>${p.pagoAntes ? (retirada ? " antes da retirada" : " antes da entrega") : retirada ? " na retirada" : " na entrega"}</span>`}
      </div>
      <div class="detalhe-bloco"><span class="rotulo">${retirada ? "Retirada" : "Entrega"}</span>
        <span class="pequeno">${retirada ? `Retirada em nome de ${p.cliente}` : `${p.cliente} · ${p.endereco}`}</span>
        ${!retirada && p.motoboy && p.entregueEm ? `<span class="pequeno suave">Entregue por ${p.motoboy.split(" ")[0]} às ${comandas.hora(p.entregueEm)}</span>` : ""}
      </div>
      ${blocoAvaliacao(`p${p.num}`)}`;
  } else {
    const consumo = comandas.total(f);
    corpo = `
      <div class="detalhe-cabeca">
        <span class="tag tag--verde">Paga</span>
        <span class="pequeno suave">${comandas.hora(f.abertaEm)} – ${comandas.hora(f.fechadaEm)} · ${dataHora(f.fechadaEm).split(" às ")[0]}</span>
      </div>
      <div class="detalhe-bloco"><span class="rotulo">Itens</span>
        <div class="lista-rolagem">${f.rodadas.flatMap((r) => r.itens).map((it) => linhaItem(it.qtd, it.nome || Fomito.produto(it.id).nome, comandas.precoItem(it), it.obs, nomesExtras(it.id, it.extras))).join("")}</div>
        <div class="detalhe-totais">
          <div class="entre pequeno"><span class="suave">Consumo</span><span class="num">${moeda(consumo)}</span></div>
          ${f.servico ? `<div class="entre pequeno"><span class="suave">Serviço (${((f.servicoBp || 1000) / 100).toLocaleString("pt-BR")}%)</span><span class="num">${moeda(f.servico)}</span></div>` : ""}
          <div class="entre"><span class="forte">Total</span><span class="preco">${moeda(f.total)}</span></div>
        </div>
      </div>
      <div class="detalhe-bloco"><span class="rotulo">Pagamento</span>
        ${(f.pagamentos || []).map((pg) => `<div class="entre pequeno"><span>${formas[pg.forma] || pg.forma}${pg.recebido ? ` <span class="suave">(pago com ${moeda(pg.recebido)}, troco de ${moeda(pg.troco || 0)})</span>` : ""}</span><span class="num">${moeda(pg.valor)}</span></div>`).join("") || `<span>${formas[f.forma] || "-"}</span>`}
        <span class="pequeno suave">Valor pago: <b>${moeda(f.total)}</b></span>
      </div>
      ${blocoAvaliacao(`c${f.numero}`)}`;
  }
  const titulo = p ? `Pedido #${p.num} · ${TITULO_TIPO[p.modo === "local" ? "retirada" : "entrega"]}` : `Comanda #${f.numero} · ${comandas.mesaTexto(f.mesa)}`;
  const camada = document.createElement("div");
  camada.className = "sobreposicao detalhe-pedido";
  camada.innerHTML = `
    <div class="folha detalhe-pedido__folha">
      <div class="folha__topo"><h2>${titulo}</h2><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
      ${corpo}
      <button class="btn btn--contorno btn--bloco" data-fechar>Fechar</button>
    </div>`;
  document.body.appendChild(camada);
  camada.addEventListener("click", (e) => { if (e.target === camada || e.target.closest("[data-fechar]")) camada.remove(); });
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-sair-mesa]")) { sairDaMesa(); return toast("Você saiu da mesa. Para voltar, leia o QR Code novamente.", "check"); }
  const b = e.target.closest("[data-ver-pedido]");
  if (b) abrirDetalhePedido(b.dataset.verPedido);
});

/* Palavra-chave: quem leu o QR de uma mesa com comanda aberta digita para liberar a comanda neste celular.
   Errou: avisa e pergunta de novo. Acertou: vê os pedidos, pede mais e pede a conta. */
async function liberarComanda() {
  const mesa = estado.mesaQR;
  let erro = "";
  for (;;) {
    const r = await Fomito.dialogo({
      titulo: `Comanda da ${comandas.mesaTexto(mesa)}`,
      topo: erro ? `<div class="aviso aviso--erro">${icone("info", "ic--sm")}<span>${comandas.esc(erro)}</span></div>` : "",
      texto: "Informe a palavra-chave para liberar a comanda. Ela aparece no celular de quem abriu a comanda e também pode ser solicitada ao garçom.",
      campos: [{ id: "palavra", rotulo: "Palavra-chave", placeholder: "Ex.: batata", obrigatorio: true, max: 20 }],
      confirmar: "Liberar comanda", cancelar: "Cancelar", perigo: false,
    }, (camada) => {
      const campo = camada.querySelector('[data-campo-dialogo="palavra"]');
      Object.assign(campo, { autocapitalize: "none", spellcheck: false });
      campo.classList.add("input--palavra");
    });
    if (!r) return false;
    try {
      await Fomito.acao("POST", "/comandas/entrar", { codigo: Fomito.codigoMesa, mesa, palavra: r.palavra });
      renderMinhaComanda();
      toast("Comanda liberada. Você já pode acompanhar e fazer pedidos.", "check");
      return true;
    } catch (err) {
      erro = err.message || "Não foi possível concluir a operação. Tente novamente.";
    }
  }
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-entrar-comanda]");
  if (!b || !(await liberarComanda())) return;
  irPara(b.dataset.entrarComanda);
  if (b.dataset.entrarComanda === "cardapio") $("#categorias").scrollIntoView({ behavior: "smooth" });
});

/* Botões da comanda (no início e em "Meus pedidos") */
document.addEventListener("click", async (e) => {
  if (e.target.closest("[data-pedir-mais]")) {
    irPara("cardapio");
    return $("#categorias").scrollIntoView({ behavior: "smooth" });
  }
  const c = minhaComanda();
  if (!c) return;
  if (e.target.closest("[data-pedir-conta]")) {
    await comandas.pedirConta(c.mesa);
    toast("O garçom foi avisado e trará a sua conta", "conta");
    return atualizarTelas();
  }
});

/* O garçom pode mexer na comanda em outro aparelho: confere a cada 3 segundos */
let ultimaVersao = "";
function atualizarTelas() {
  renderMinhaComanda();
  if (!$('[data-tela="acompanhamento"]').hidden) renderAcompanhamento();
}
const verificarMudancasCliente = () => {
  /* Entra a avaliação (ajuste 81): avaliou, o convite e o "Avaliar" somem; entrou ou saiu da conta, refaz */
  const versao = JSON.stringify([minha ? comandas.daMesa(minha.mesa) : null, estado.cliente?.telefone || null,
    Fomito.pedidos.lista().map((p) => [p.num, p.status, p.motoboy, p.avaliacao?.nota, p.avaliacao?.editadaEm]),
    comandas.fechadas().map((f) => [f.numero, f.avaliacao?.nota, f.avaliacao?.editadaEm])]);
  if (versao !== ultimaVersao) { ultimaVersao = versao; atualizarTelas(); }
  vigiarRetiradaPronta();
};
setInterval(verificarMudancasCliente, 3000);
/* --- Retirada pronta (Miguel, 10/12): com a página aberta, o cliente vê e ouve que pode vir retirar ---
   Quando um pedido de retirada passa para "pronto": som, vibração, o título da aba muda e aparece uma faixa
   verde no topo (em qualquer tela, menos em Meus pedidos, que já mostra o destaque). A faixa some ao fechar
   ou quando o pedido é retirado. A notificação (push) sai do servidor (src/push.js). */
const CHAVE_PRONTO_VISTO = "fomito.prontoVisto";
var prontoVisto = recuperar(CHAVE_PRONTO_VISTO, []); // pedidos cuja faixa a pessoa já fechou (var: irPara pode chamar a faixa antes desta linha)
let statusRetiradas = null; // status de cada retirada na última conferência (null: ainda não conferiu)
let somCliente;
["pointerdown", "keydown"].forEach((ev) => document.addEventListener(ev, () => {
  try { somCliente ||= new (window.AudioContext || window.webkitAudioContext)(); somCliente.resume?.(); } catch { /* sem áudio */ }
}, { once: true, capture: true }));
function tocarPronto() {
  try {
    somCliente ||= new (window.AudioContext || window.webkitAudioContext)();
    [[784, 0], [988, 0.15], [1319, 0.3], [784, 0.75], [988, 0.9], [1319, 1.05]].forEach(([freq, quando]) => {
      const osc = somCliente.createOscillator(), vol = somCliente.createGain(), t = somCliente.currentTime + quando;
      osc.type = "sine";
      osc.frequency.value = freq;
      vol.gain.setValueAtTime(0.0001, t);
      vol.gain.exponentialRampToValueAtTime(0.5, t + 0.02);
      vol.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      osc.connect(vol).connect(somCliente.destination);
      osc.start(t);
      osc.stop(t + 0.37);
    });
  } catch { /* sem áudio */ }
  try { navigator.vibrate?.([300, 150, 300, 150, 300]); } catch { /* sem vibração */ }
}
const tituloOriginal = document.title;
function tituloPronto(num) {
  if (!document.hidden) return;
  document.title = `Pedido #${num} pronto para retirada`;
  document.addEventListener("visibilitychange", () => { document.title = tituloOriginal; }, { once: true });
}
function vigiarRetiradaPronta() {
  const retiradas = Fomito.pedidos.lista().filter((p) => p.modo === "local");
  if (statusRetiradas) {
    const ficouPronto = retiradas.find((p) => p.status === "pronto" && statusRetiradas.has(p.num) && statusRetiradas.get(p.num) !== "pronto");
    if (ficouPronto) {
      prontoVisto = prontoVisto.filter((n) => n !== ficouPronto.num);
      tocarPronto();
      tituloPronto(ficouPronto.num);
    }
  }
  statusRetiradas = new Map(retiradas.map((p) => [p.num, p.status]));
  /* O que já foi retirado sai da lista de vistos */
  const prontos = retiradas.filter((p) => p.status === "pronto").map((p) => p.num);
  if (prontoVisto.some((n) => !prontos.includes(n))) guardar(CHAVE_PRONTO_VISTO, (prontoVisto = prontoVisto.filter((n) => prontos.includes(n))));
  renderFaixaPronto();
}
function renderFaixaPronto() {
  if (!prontoVisto) return; // a página ainda está começando
  const p = Fomito.pedidos.lista().find((x) => x.modo === "local" && x.status === "pronto" && !prontoVisto.includes(x.num));
  let faixa = $("#faixaPronto");
  if (!p || telaAtual === "acompanhamento") return faixa?.remove();
  if (!faixa) {
    faixa = document.createElement("div");
    faixa.id = "faixaPronto";
    faixa.className = "faixa-pronto";
    faixa.setAttribute("role", "status");
    document.body.appendChild(faixa);
  }
  if (faixa.dataset.num === String(p.num)) return;
  faixa.dataset.num = p.num;
  faixa.innerHTML = `
    <span class="faixa-pronto__icone">${icone("sino")}</span>
    <button class="faixa-pronto__texto" data-ver-pronto title="Ver o pedido">
      <b>Pedido #${p.num} pronto para retirada</b>
      <span>Ele já está aguardando você na loja. Toque para ver.</span>
    </button>
    <button class="faixa-pronto__fechar" data-fechar-pronto="${p.num}" aria-label="Fechar aviso" title="Fechar aviso">${icone("fechar", "ic--sm")}</button>`;
}
document.addEventListener("click", (e) => {
  const fechar = e.target.closest("[data-fechar-pronto]");
  if (fechar) {
    guardar(CHAVE_PRONTO_VISTO, (prontoVisto = [...prontoVisto, Number(fechar.dataset.fecharPronto)]));
    return renderFaixaPronto();
  }
  if (e.target.closest("[data-ver-pronto]")) irPara("acompanhamento");
});

/* O servidor avisa na hora quando algo muda (pedido novo, pronto, conta...): confere sem esperar os 3 s */
document.addEventListener("fomito:estado", verificarMudancasCliente);

/* Voltar (seta do topo) no finalizar: da telinha do endereço ou do pagamento volta um passo, sem sair */
$('[data-tela="checkout"] .cabecalho [data-ir]').addEventListener("click", (e) => {
  if (estado.novoEndereco || estado.editandoEndereco != null) Object.assign(estado, { novoEndereco: false, editandoEndereco: null });
  else if (estado.etapaCheckout === 2) estado.etapaCheckout = 1;
  else return; // etapa 1: volta para a sacola
  e.stopPropagation();
  renderCheckout();
  window.scrollTo(0, 0);
});

/* ---------- 8. INÍCIO ---------- */
function renderLoja() {
  const loja = dados.lanchonete;
  const marca = Fomito.config.ler().marca;
  $("#logo").innerHTML = Fomito.config.simbolo(marca);
  $("#nomeLoja").textContent = marca.nome;
  $("#sloganLoja").textContent = marca.slogan;
  /* Dias e horário de funcionamento e o endereço com o link do mapa */
  const funcionamento = Fomito.textoFuncionamento(loja);
  $("#horarioLoja").textContent = funcionamento;
  $("#blocoHorario").hidden = !funcionamento;
  const mapa = Fomito.linkMapa(loja);
  $("#localLoja").hidden = !loja.endereco;
  $("#localLoja").href = mapa || "#";
  $("#enderecoLoja").textContent = loja.endereco || "";
  $("#taxaLoja").textContent = loja.taxaEntrega > 0 ? `Entrega ${moeda(loja.taxaEntrega)}` : "Frete grátis";
  /* Contato da loja: telefone (toca e liga) e "Chamar no WhatsApp" */
  const contato = contatoDaLoja();
  $("#contatoLoja").hidden = !contato;
  $("#contatoLoja").innerHTML = contato ? botoesContato(contato, `Olá, ${marca.nome}! Vim pelo cardápio digital.`) : "";
  renderNotaLoja();
  atualizarStatusAberto();
}
/* Telefone da loja (Configurações → Telefone / WhatsApp) pronto para ligar e para o WhatsApp.
   Número sem o 55 do Brasil ganha o 55 no link do WhatsApp. */
function contatoDaLoja() {
  const d = clientes.soDigitos(dados.lanchonete?.telefone || "");
  if (d.length < 10) return null;
  const nacional = d.length > 11 && d.startsWith("55") ? d.slice(2) : d;
  return {
    texto: clientes.formatarTelefone(nacional),
    ligar: `tel:+55${nacional}`,
    zap: `https://wa.me/55${nacional}`,
    celular: nacional.length === 11, // fixo (10 números) não tem WhatsApp na maioria das lojas, mas o botão aparece igual
  };
}
function botoesContato(c, mensagem) {
  /* Uma caixa só: o número (tocar liga) e, à direita, o ícone do WhatsApp (abre a conversa) */
  return `
    <div class="contato">
      <a class="contato__tel" href="${c.ligar}" aria-label="Ligar para ${c.texto}">${icone("telefone", "ic--sm")}<span class="pilha gap-0"><span class="contato__rotulo">Telefone</span><b>${c.texto}</b></span></a>
      <a class="contato__zap" href="${c.zap}?text=${encodeURIComponent(mensagem)}" target="_blank" rel="noopener" aria-label="Chamar no WhatsApp" title="Chamar no WhatsApp">${icone("whatsapp")}</a>
    </div>`;
}

/* Cliente bloqueado pela loja (menu Clientes do painel, 11/12): não entra no app nem faz pedido de entrega ou retirada.
   O app mostra o aviso e o contato da loja (o motivo fica só no painel). */
function contatoBloqueado() {
  const c = contatoDaLoja();
  return c ? `<p class="pequeno suave">Fale com a loja:</p>${botoesContato(c, "Olá! Meu cadastro no app aparece como bloqueado. Podem me ajudar?")}`
    : `<p class="pequeno suave">Fale com a loja pelo telefone ou pessoalmente.</p>`;
}
function avisoBloqueado() {
  return Fomito.dialogo({
    titulo: "Pedidos pelo app indisponíveis",
    texto: `O seu cadastro está <b>bloqueado para pedidos pelo app</b>. Para fazer um pedido ou entender o motivo, fale com a loja.`,
    confirmar: "Entendi", cancelar: "",
  }, (camada) => camada.querySelector(".dialogo__texto")?.insertAdjacentHTML("afterend", `<div class="entrada__bloqueado">${contatoBloqueado()}</div>`));
}

/* "Aberto" / "Fechado · abre quarta às 18h": confere a cada atualização (a hora muda sozinha) */
function atualizarStatusAberto() {
  const f = lojaAgora();
  $("#statusLoja").textContent = f.aberta ? "Aberto" : f.pausada ? "Fechado agora" : `Fechado${f.abreEm ? ` · abre ${f.abreEm}` : ""}`;
  $("#statusLoja").className = `tag tag--${f.aberta ? "verde" : "cinza"}`;
}
document.addEventListener("fomito:estado", atualizarStatusAberto);

/* O dono mudou o cardápio ou a marca no painel: redesenha sem perder a sacola */
document.addEventListener("fomito:loja", () => {
  conferirSacola(estado.carrinho);
  renderLoja();
  renderDestaques();
  renderCategorias();
  renderProdutos();
  atualizarBarraSacola();
  if (!$('[data-tela="carrinho"]').hidden) renderCarrinho(); // na sacola, a linha que saiu some da tela também
  if (!$('[data-tela="checkout"]').hidden) atualizarPrecosCheckout(); // promoção (07/12): também as linhas dos itens
});

/* ---------- 9. QUEM É VOCÊ? (identificação rápida pelo celular, ajuste 66) ----------
   O cliente não cai numa tela de login: ele vê o cardápio primeiro. Se não estiver identificado,
   8 segundos depois aparece a janelinha "Quem é você?". Ao finalizar uma entrega ou retirada
   sem estar identificado, ela abre na hora (o servidor também confere).
   Passo 1: só o celular. Já tem cadastro: entra direto ("Olá, Miguel!").
   Passo 2 (celular novo): "Vamos fazer seu cadastro rapidinho" pede só o nome.
   A identificação vale 30 minutos (cookie do servidor); depois pede de novo. */
const ESPERA_IDENTIFICAR = 8000;
let janelaAberta = null; // a janelinha aberta (Promise), para não abrir duas

const TEXTOS_ENTRADA = {
  chegada: { titulo: "Boas-vindas!", texto: "Informe seu celular para acompanhar seus pedidos e usar seus endereços salvos.", fechar: "Agora não" },
  finalizar: { titulo: "Identificação", texto: "Para finalizar, informe seu celular. Se você já tem cadastro, seus dados e endereços serão carregados.", fechar: "Voltar" },
  expirou: { titulo: "Sessão encerrada", texto: "Sua sessão expirou após 30 minutos. Informe o celular para continuar.", fechar: "Voltar" },
  mesa: { titulo: "Entrar com o celular", texto: "Seu pedido fica salvo em Meus pedidos e, com as notificações ativas, avisamos no celular quando estiver pronto.", fechar: "Agora não" },
  pedidos: { titulo: "Ver meus pedidos", texto: "Informe seu celular para ver todos os seus pedidos, em qualquer aparelho.", fechar: "Agora não" },
};

/** Abre a janelinha "Quem é você?". Resolve true se entrou, false se fechou.
    Passos: "tel" (só o celular) → "senha" (cadastrado: mostra o nome e pede a senha)
            → "novo" (celular novo: código no WhatsApp + nome + senha; cadastro com código, 07/12)
            → "codigo" (1º acesso ou esqueci: código no WhatsApp + senha nova) */
function pedirIdentificacao(motivo = "chegada") {
  if (estado.cliente) return Promise.resolve(true);
  if (janelaAberta) return janelaAberta;
  const t = TEXTOS_ENTRADA[motivo] || TEXTOS_ENTRADA.chegada;
  const marca = Fomito.config.ler().marca;
  const olho = (id) => `<button type="button" class="entrada__olho" data-olho="${id}">Mostrar</button>`;
  janelaAberta = new Promise((resolver) => {
    const camada = document.createElement("div");
    camada.className = "sobreposicao sobreposicao--centro entrada";
    camada.innerHTML = `
      <form class="folha entrada__folha" novalidate>
        <button type="button" class="btn-icone entrada__fechar" data-fechar-entrada aria-label="Fechar">${icone("fechar")}</button>
        <div class="entrada__marca">${Fomito.config.simbolo(marca)}</div>
        <div class="entrada__cabeca">
          <h2 data-titulo>${t.titulo}</h2>
          <p class="suave" data-texto>${t.texto}</p>
        </div>
        <div class="campo" data-passo="tel"><label for="entTel">Seu celular (WhatsApp)</label><input id="entTel" class="input input--grande" inputmode="tel" autocomplete="tel" placeholder="(11) 90000-0000" maxlength="15"></div>
        <div class="entrada__tel-escolhido" data-passo="senha novo codigo bloqueado"><span data-tel-escolhido></span><button type="button" class="link" data-outro-tel>Trocar</button></div>
        <div class="entrada__bloqueado" data-passo="bloqueado" data-bloqueado-contato></div>
        <div class="campo" data-passo="novo"><label for="entNome">Seu nome</label><input id="entNome" class="input input--grande" autocomplete="name" placeholder="Nome e sobrenome" maxlength="80"></div>
        <div class="campo" data-passo="novo codigo"><label for="entCodigo">Código recebido no WhatsApp</label><input id="entCodigo" class="input input--grande codigo-whats" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000"></div>
        <div class="campo" data-passo="senha novo codigo"><label for="entSenha" data-rotulo-senha>Sua senha</label>
          <div class="entrada__senha"><input id="entSenha" class="input input--grande" type="password" autocomplete="current-password" placeholder="Senha" maxlength="60">${olho("entSenha")}</div>
          <span class="pequeno fraco" data-ajuda-senha></span>
        </div>
        <p class="form-erro" hidden></p>
        <button type="submit" class="btn btn--primario btn--bloco entrada__entrar" data-passo="tel senha novo codigo"><span data-botao>Continuar</span> ${icone("seta", "ic--sm")}</button>
        <button type="button" class="link entrada__depois" data-esqueci hidden>Esqueci minha senha</button>
        <button type="button" class="link entrada__depois" data-reenviar hidden>Não recebeu? Reenviar código</button>
        <button type="button" class="link entrada__depois" data-fechar-entrada>${t.fechar}</button>
        <p class="entrada__seguro">${icone("cadeado", "ic--sm")}<span>Seus dados ficam somente com ${comandas.esc(marca.nome || "a loja")}. A senha é armazenada com criptografia, e a sessão dura 30 minutos neste aparelho.</span></p>
      </form>`;
    document.body.appendChild(camada);
    const form = camada.querySelector("form");
    const $f = (sel) => form.querySelector(sel);
    const tel = $f("#entTel"), nome = $f("#entNome"), senha = $f("#entSenha"), codigo = $f("#entCodigo"), erro = $f(".form-erro");
    let passo = "tel";
    let quem = null; // { nome, temSenha } do celular digitado
    const TEXTOS = {
      senha: () => ({ titulo: `Olá, ${comandas.esc(quem.nome.split(" ")[0])}!`, texto: "Informe sua senha para entrar.", botao: "Entrar", rotulo: "Sua senha", ajuda: "", auto: "current-password" }),
      novo: () => ({ titulo: "Crie seu cadastro", texto: `Este é o seu primeiro acesso. Para confirmar que o celular é seu, enviamos um código de 6 dígitos para o WhatsApp ${clientes.formatarTelefone(tel.value)}. Informe seu nome, o código e crie uma senha.`, botao: "Criar cadastro e entrar", rotulo: "Crie uma senha", ajuda: "Mínimo de 4 caracteres. Ela será usada nos próximos acessos.", auto: "new-password" }),
      bloqueado: () => ({ titulo: "Cadastro bloqueado", texto: `O cadastro deste celular está <b>bloqueado para pedidos pelo app</b> de ${comandas.esc(marca.nome || "a loja")}. Para fazer um pedido ou entender o motivo, fale com a loja.` }),
      codigo: () => ({ titulo: quem?.temSenha ? "Criar nova senha" : `Olá, ${comandas.esc(quem.nome.split(" ")[0])}! Crie sua senha`, texto: `Enviamos um código de 6 dígitos para o WhatsApp ${clientes.formatarTelefone(tel.value)}. Informe o código e a nova senha.`, botao: "Salvar senha e entrar", rotulo: "Nova senha", ajuda: "Mínimo de 4 caracteres.", auto: "new-password" }),
    };
    const irPasso = (novo) => {
      passo = novo;
      form.querySelectorAll("[data-passo]").forEach((el) => { el.hidden = !el.dataset.passo.split(" ").includes(novo); });
      const x = novo === "tel" ? { titulo: t.titulo, texto: comandas.esc(t.texto), botao: "Continuar" } : TEXTOS[novo]();
      $f("[data-titulo]").textContent = x.titulo;
      $f("[data-texto]").innerHTML = x.texto;
      if (x.botao) $f("[data-botao]").textContent = x.botao;
      if (novo === "bloqueado") $f("[data-bloqueado-contato]").innerHTML = contatoBloqueado();
      if (x.rotulo) { $f("[data-rotulo-senha]").textContent = x.rotulo; $f("[data-ajuda-senha]").textContent = x.ajuda; senha.autocomplete = x.auto; }
      $f("[data-tel-escolhido]").textContent = clientes.formatarTelefone(tel.value);
      $f("[data-esqueci]").hidden = novo !== "senha";
      $f("[data-reenviar]").hidden = novo !== "codigo" && novo !== "novo";
      senha.value = ""; codigo.value = "";
      erro.hidden = true;
      setTimeout(() => ({ tel, senha, novo: nome, codigo })[novo]?.focus(), 40);
    };
    irPasso("tel");
    const mostrar = (m) => { erro.textContent = m; erro.hidden = false; };
    /* Celular sem cadastro: código do cadastro novo (07/12); com cadastro: o de criar a senha (1º acesso ou esqueci) */
    const mandarCodigo = async () => {
      await Fomito.api("POST", quem?.cadastrado ? "/cliente/senha/codigo" : "/cliente/cadastro/codigo", { telefone: clientes.soDigitos(tel.value) });
      toast("Código enviado para o seu WhatsApp", "check");
    };
    /* R3 (correções da revisão): ao confirmar o celular, um código pedido há menos de 45 s ainda vale (o servidor responde 429
       "Aguarde alguns segundos…"). A janela segue para o passo do código assim mesmo, em vez de parar no celular. */
    const mandarOuSeguir = async () => {
      try {
        await mandarCodigo();
      } catch (err) {
        if (err.status !== 429 || !/Aguarde alguns segundos/.test(err.message || "")) throw err;
        toast("O código enviado há pouco continua valendo. Confira o seu WhatsApp.", "check");
      }
    };
    const fechar = (ok) => { document.removeEventListener("keydown", tecla, true); camada.classList.add("entrada--saindo"); setTimeout(() => camada.remove(), 180); janelaAberta = null; resolver(ok); };
    const tecla = (e) => { if (e.key === "Escape") { e.stopPropagation(); fechar(false); } };
    document.addEventListener("keydown", tecla, true);
    camada.addEventListener("click", async (e) => {
      if (e.target === camada || e.target.closest("[data-fechar-entrada]")) return fechar(false);
      if (e.target.closest("[data-outro-tel]")) return irPasso("tel");
      const olhoBtn = e.target.closest("[data-olho]");
      if (olhoBtn) { senha.type = senha.type === "password" ? "text" : "password"; olhoBtn.textContent = senha.type === "password" ? "Mostrar" : "Ocultar"; return senha.focus(); }
      try {
        if (e.target.closest("[data-esqueci]")) { await mandarCodigo(); return irPasso("codigo"); }
        if (e.target.closest("[data-reenviar]")) return mandarCodigo();
      } catch (err) {
        if (err.codigo === "bloqueado") return irPasso("bloqueado");
        mostrar(err.message || "Não foi possível concluir a operação. Tente novamente.");
      }
    });
    tel.addEventListener("input", () => { tel.value = clientes.formatarTelefone(tel.value); erro.hidden = true; });
    codigo.addEventListener("input", () => { codigo.value = codigo.value.replace(/\D/g, "").slice(0, 6); erro.hidden = true; });
    [nome, senha].forEach((c) => c.addEventListener("input", () => { erro.hidden = true; }));
    const entrou = (r, novo) => {
      fechar(true);
      toast(novo ? `Cadastro criado. Bem-vindo, ${r.cliente.nome.split(" ")[0]}!` : `Olá, ${r.cliente.nome.split(" ")[0]}! Você entrou na sua conta.`, "check");
      aoMudarCliente();
    };
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (passo === "bloqueado") return;
      if (!clientes.telefoneValido(tel.value)) return mostrar("Informe o celular com DDD.");
      const fone = clientes.soDigitos(tel.value);
      try {
        if (passo === "tel") {
          quem = await Fomito.api("POST", "/cliente/conferir", { telefone: fone });
          if (quem.bloqueado) return irPasso("bloqueado"); // bloqueado pela loja (11/12): aviso com o contato da loja
          /* Celular novo: o código vai para o WhatsApp dele antes de pedir nome e senha (cadastro com código, 07/12) */
          if (!quem.cadastrado) { await mandarOuSeguir(); return irPasso("novo"); }
          if (quem.temSenha) return irPasso("senha");
          /* Cliente antigo sem senha: cria a senha com o código no WhatsApp dele */
          await mandarOuSeguir();
          return irPasso("codigo");
        }
        if (passo === "novo" && nome.value.trim().length < 2) return mostrar("Informe seu nome.");
        if ((passo === "codigo" || passo === "novo") && codigo.value.length !== 6) return mostrar("Informe os 6 dígitos do código.");
        if (senha.value.length < (passo === "senha" ? 1 : 4)) return mostrar(passo === "senha" ? "Informe sua senha." : "A senha deve ter no mínimo 4 caracteres.");
        if (passo === "codigo") return entrou(await Fomito.acao("POST", "/cliente/senha", { telefone: fone, codigo: codigo.value, senha: senha.value }), false);
        const r = await clientes.entrar(fone, passo === "novo" ? nome.value.trim() : "", senha.value, passo === "novo" ? codigo.value : "");
        entrou(r, r.novo);
      } catch (err) {
        if (err.codigo === "bloqueado") return irPasso("bloqueado");
        mostrar(err.message || "Não foi possível concluir a operação. Tente novamente.");
      }
    });
    setTimeout(() => tel.focus(), 60);
  });
  return janelaAberta;
}

/** Faz uma ação que precisa do cliente identificado. Se a identificação terminou, abre a janelinha e tenta de novo. */
async function comSessao(fn) {
  try {
    return await fn();
  } catch (err) {
    if (err.status !== 401) throw err;
    await Fomito.sincronizar().catch(() => {});
    if (!(await pedirIdentificacao(err.codigo === "identificar" ? "finalizar" : "expirou"))) return null;
    return fn();
  }
}

/* Entrou ou saiu: redesenha o que mostra quem é o cliente */
let saindo = false; // saiu pelo botão (não é a identificação que terminou)
let clienteAntes = estado.cliente?.telefone || null;
function aoMudarCliente() {
  const agora = estado.cliente?.telefone || null;
  if (agora === clienteAntes) return renderConta();
  const terminou = clienteAntes && !agora && !saindo;
  clienteAntes = agora;
  saindo = false;
  if (agora) Fomito.push.sincronizar("cliente"); // entrou: os avisos deste aparelho passam a ser os da conta
  estado.enderecoId = null;
  renderConta();
  if (!$('[data-tela="checkout"]').hidden) renderCheckout();
  if (!$('[data-tela="acompanhamento"]').hidden) renderAcompanhamento();
  if (telaAtual === "perfil") renderPerfil();
  if (terminou) {
    toast("Sua sessão expirou após 30 minutos. Entre novamente para continuar.", "info");
    if (!$('[data-tela="checkout"]').hidden && estado.modo !== "local") pedirIdentificacao("expirou");
  }
}
document.addEventListener("fomito:estado", aoMudarCliente);
/* Confere a hora em que a identificação acaba (sem esperar a próxima atualização) */
setInterval(() => { if (estado.cliente?.expiraEm && Date.now() > estado.cliente.expiraEm) Fomito.sincronizar().catch(() => {}); }, 15000);

async function sairDaConta() {
  saindo = true;
  await Fomito.push.aoSair("cliente"); // os avisos da conta param neste aparelho
  await clientes.sair();
  aoMudarCliente();
  toast("Você saiu da conta. Para fazer pedidos, entre com o seu celular.", "check");
}

/* Botão da conta no topo: iniciais de quem entrou, ou o ícone para entrar */
function renderConta() {
  const b = $("#botaoConta");
  if (!b) return;
  const c = estado.cliente;
  b.innerHTML = c ? `<span class="conta-iniciais">${comandas.esc(iniciais(c.nome))}</span>` : icone("usuario");
  b.setAttribute("aria-label", c ? `Conectado como ${c.nome}` : "Entrar com o celular");
  b.classList.toggle("conectado", !!c);
}
/* ---------- Meu perfil (ícone de usuário): uma PÁGINA própria, como "Meus pedidos" ----------
   Nome (trocar), WhatsApp (trocar com código no número novo), endereços (adicionar e editar),
   Meus pedidos e Sair. A seta do topo volta um passo (da edição para o perfil, do perfil para o cardápio). */
const perfil = { tela: "inicio", editando: null, novoTel: "", convenio: null, convenioErro: "", convenioVer: 30 }; // tela: inicio | nome | telefone | codigo | endereco | convenio
const TITULOS_PERFIL = { convenio: "Meu convênio", inicio: "Meu perfil", nome: "Alterar nome", telefone: "Alterar WhatsApp", codigo: "Confirme o código", senha: "Alterar senha", senhaCodigo: "Alterar senha", endereco: "Endereço" };

function abrirConta() {
  if (!estado.cliente) return pedirIdentificacao("chegada");
  Object.assign(perfil, { tela: "inicio", editando: null, convenio: null, convenioErro: "", convenioVer: 30 });
  irPara("perfil");
  if (estado.cliente.convenio) carregarConvenio();
}

/* ---------- Meu convênio (11/12): só para o cliente conveniado, só leitura ----------
   No lugar do extrato e do comprovante que iam pelo WhatsApp: o cliente abre o perfil e vê quanto está devendo,
   as compras e os pagamentos. Os dados vêm do servidor a cada vez que ele abre o perfil ou a página do convênio. */
let carregandoConvenio = null;
function carregarConvenio() {
  if (carregandoConvenio) return carregandoConvenio;
  perfil.convenioErro = "";
  carregandoConvenio = comSessao(() => Fomito.api("GET", "/cliente/convenio"))
    .then((x) => { if (x) perfil.convenio = x; })
    .catch((err) => { perfil.convenioErro = err.message || "Não foi possível carregar o convênio agora."; })
    .finally(() => {
      carregandoConvenio = null;
      if (telaAtual === "perfil" && (perfil.tela === "inicio" || perfil.tela === "convenio")) renderPerfil();
    });
  return carregandoConvenio;
}
const diaMes = (ts) => new Date(ts).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
const NOMES_MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const mesDoAno = (ts) => { const d = new Date(ts); return `${NOMES_MESES[d.getMonth()]} de ${d.getFullYear()}`; };
/* O valor grande do topo: devendo, sem dívida ou com crédito a favor */
function situacaoConvenio(x) {
  if (x.devido > 0.005) return { rotulo: "Você está devendo", valor: moeda(x.devido), classe: "" };
  if (x.devido < -0.005) return { rotulo: "Você tem de crédito", valor: moeda(-x.devido), classe: "conv-resumo--credito", nota: "O crédito é descontado nas próximas compras no convênio." };
  return { rotulo: "Você não deve nada", valor: moeda(0), classe: "conv-resumo--ok" };
}
const escPerfil = (t) => comandas.esc(t);
function blocoConvenioPerfil() {
  const x = perfil.convenio;
  const corpo = x
    ? `<span class="opcao__texto"><span class="opcao__sub">${situacaoConvenio(x).rotulo}</span><strong class="perfil__devido num">${situacaoConvenio(x).valor}</strong><span class="pequeno suave">Ver compras e pagamentos</span></span>`
    : `<span class="opcao__texto"><span class="opcao__sub">${perfil.convenioErro ? escPerfil(perfil.convenioErro) : "Carregando…"}</span><span class="pequeno suave">${perfil.convenioErro ? "Toque para tentar de novo" : "Ver compras e pagamentos"}</span></span>`;
  return `
    <div class="bloco">
      <h3 class="bloco__titulo">${icone("convenio")} Meu convênio${x?.empresa ? `<small>${escPerfil(x.empresa)}</small>` : ""}</h3>
      <button class="perfil__endereco perfil__convenio" data-perfil="convenio">
        <span class="opcao__icone">${icone("conta")}</span>
        ${corpo}
        <span class="perfil__acao">${icone("seta", "ic--sm")}</span>
      </button>
    </div>`;
}
/* Uma linha da lista: compra (soma na conta), pagamento (desconta) ou pedido tirado do convênio */
function linhaConvPerfil(m) {
  if (m.tipo === "compra") return `
    <div class="conv-mov">
      <span class="conv-mov__icone">${icone("sacola", "ic--sm")}</span>
      <div class="conv-mov__texto"><span class="forte">${escPerfil(m.descricao)}</span><span class="pequeno suave">${dataHora(m.em)}</span>${m.itens.length ? `<span class="pequeno fraco conv-mov__itens">${escPerfil(m.itens.join(", "))}</span>` : ""}</div>
      <span class="conv-mov__valor num">+ ${moeda(m.valor)}</span>
    </div>`;
  if (m.tipo === "pagamento") return `
    <div class="conv-mov conv-mov--pago">
      <span class="conv-mov__icone">${icone("dinheiro", "ic--sm")}</span>
      <div class="conv-mov__texto"><span class="forte">Pagamento${m.forma ? ` · ${escPerfil(m.forma)}` : ""}</span><span class="pequeno suave">${dataHora(m.em)}</span>${m.desconto ? `<span class="pequeno conv-mov__desconto">Você pagou ${moeda(m.valor)} e a loja deu ${moeda(m.desconto)} de desconto</span>` : ""}</div>
      <span class="conv-mov__valor num">− ${moeda(m.valor + (m.desconto || 0))}</span>
    </div>`;
  return `
    <div class="conv-mov conv-mov--info">
      <span class="conv-mov__icone">${icone("info", "ic--sm")}</span>
      <div class="conv-mov__texto"><span class="forte">Pedido #${m.num} tirado do convênio</span><span class="pequeno suave">${dataHora(m.em)}</span><span class="pequeno fraco">${m.valor > 0.005 ? `Ele já estava pago: ${moeda(m.valor)} ficou de crédito para você.` : "O valor dele saiu da sua conta."}${m.descontoDevolvido ? ` O desconto de ${moeda(m.descontoDevolvido)} voltou para a conta.` : ""}</span></div>
    </div>`;
}
function telaConvenio() {
  const x = perfil.convenio;
  if (!x) return `<div class="vazio pequeno suave" style="padding:32px 0;text-align:center">${perfil.convenioErro ? `${escPerfil(perfil.convenioErro)}<br><button class="btn btn--contorno" style="margin-top:12px" data-perfil="convenio">Tentar de novo</button>` : "Carregando seu convênio…"}</div>`;
  const sit = situacaoConvenio(x);
  const movs = [
    ...x.compras.map((m) => ({ ...m, tipo: "compra" })),
    ...x.pagos.map((m) => ({ ...m, tipo: "pagamento" })),
    ...x.creditos.map((m) => ({ ...m, tipo: "credito" })),
  ].sort((a, b) => b.em - a.em);
  const vistos = movs.slice(0, perfil.convenioVer);
  let mesAtual = "";
  const lista = vistos.map((m) => {
    const mes = mesDoAno(m.em);
    const cab = mes !== mesAtual ? `<span class="conv-mes">${mes}</span>` : "";
    mesAtual = mes;
    return cab + linhaConvPerfil(m);
  }).join("");
  return `
    <div class="conv-resumo ${sit.classe}">
      <span class="conv-resumo__rotulo">${sit.rotulo}</span>
      <strong class="conv-resumo__valor num">${sit.valor}</strong>
      ${sit.nota ? `<span class="pequeno">${sit.nota}</span>` : ""}
    </div>
    ${x.vencido > 0.005 ? `<div class="conv-aviso">${icone("relogio", "ic--sm")}<span><b>${moeda(x.vencido)}</b> são de compras feitas até ${diaMes(new Date(x.ultimoFechamento + "T12:00:00").getTime())}, o dia do fechamento. Combine o pagamento com a loja.</span></div>` : ""}
    <div class="perfil__lista conv-dados">
      ${x.empresa ? `<div class="perfil__linha"><span class="perfil__rotulo">Convênio</span><span class="perfil__valor">${escPerfil(x.empresa)}</span><span></span></div>` : ""}
      ${x.limite > 0 ? `<div class="perfil__linha"><span class="perfil__rotulo">Limite</span><span class="perfil__valor num">${moeda(x.limite)}</span><span></span></div>
      <div class="perfil__linha"><span class="perfil__rotulo">Ainda pode usar</span><span class="perfil__valor num">${moeda(x.disponivel)}</span><span></span></div>` : ""}
      <div class="perfil__linha"><span class="perfil__rotulo">Fechamento</span><span class="perfil__valor">Todo dia ${x.diaFechamento}</span><span></span></div>
    </div>
    <p class="pequeno suave">O pagamento do convênio é feito direto na loja. Aqui você acompanha o que comprou e o que já pagou.</p>
    <div class="bloco">
      <h3 class="bloco__titulo">${icone("nota")} Compras e pagamentos</h3>
      <p class="pequeno suave" style="margin-top:-4px">As compras somam na sua conta (+). Os pagamentos descontam (−).</p>
      ${lista || `<span class="pequeno suave">Nenhuma compra no convênio ainda.</span>`}
      ${movs.length > vistos.length ? `<button class="btn btn--contorno btn--bloco" data-conv-mais>Mostrar mais (${movs.length - vistos.length})</button>` : ""}
    </div>`;
}
function irPerfil(tela) {
  perfil.tela = tela;
  renderPerfil();
  window.scrollTo(0, 0);
}
const erroPerfil = (m) => { const el = $("#perfil .form-erro"); if (el) { el.textContent = m; el.hidden = false; } };

function renderPerfil() {
  const c = estado.cliente;
  const el = $("#perfil");
  if (!c) { if (telaAtual === "perfil") irPara("cardapio"); return; }
  if (perfil.tela === "convenio" && !c.convenio) perfil.tela = "inicio"; // a loja desligou o convênio (ou trocou de conta)
  const e = perfil.tela === "endereco" && perfil.editando != null ? c.enderecos.find((x) => x.id === perfil.editando) : null;
  $("#tituloPerfil").textContent = perfil.tela === "endereco" ? (e ? "Editar endereço" : "Novo endereço") : TITULOS_PERFIL[perfil.tela];
  const min = Math.max(1, Math.round((c.expiraEm - Date.now()) / 60000));
  if (perfil.tela === "inicio") el.innerHTML = `
    <div class="perfil__cabeca">
      <span class="perfil__avatar">${comandas.esc(iniciais(c.nome))}</span>
      <div class="pilha gap-2 min-0"><strong class="perfil__nome">${comandas.esc(c.nome)}</strong><span class="pequeno suave">Conectado por mais ${min} min neste aparelho</span></div>
    </div>
    <div class="bloco">
      <h3 class="bloco__titulo">${icone("usuario")} Meus dados</h3>
      <div class="perfil__lista">
        <button class="perfil__linha" data-perfil="nome"><span class="perfil__rotulo">Nome</span><span class="perfil__valor">${comandas.esc(c.nome)}</span><span class="perfil__acao">${icone("editar", "ic--sm")}</span></button>
        <button class="perfil__linha" data-perfil="telefone"><span class="perfil__rotulo">WhatsApp</span><span class="perfil__valor">${clientes.formatarTelefone(c.telefone)}</span><span class="perfil__acao">${icone("editar", "ic--sm")}</span></button>
        <button class="perfil__linha" data-perfil="senha"><span class="perfil__rotulo">Senha</span><span class="perfil__valor">••••••</span><span class="perfil__acao">${icone("editar", "ic--sm")}</span></button>
      </div>
    </div>
    ${c.convenio ? blocoConvenioPerfil() : ""}
    <div class="bloco">
      <h3 class="bloco__titulo">${icone("pin")} Meus endereços</h3>
      ${c.enderecos.map((x) => `
        <button class="perfil__endereco" data-editar-end="${x.id}">
          <span class="opcao__icone">${icone(x.apelido === "Trabalho" ? "loja" : "pin")}</span>
          <span class="opcao__texto"><span class="opcao__titulo">${comandas.esc(x.apelido)}</span><span class="opcao__sub">${comandas.esc(clientes.textoEndereco(x))}</span></span>
          <span class="perfil__acao">${icone("editar", "ic--sm")}</span>
        </button>`).join("") || `<span class="pequeno suave">Nenhum endereço salvo ainda.</span>`}
      <button class="btn btn--contorno btn--bloco" data-novo-end>${icone("mais", "ic--sm")} Adicionar endereço</button>
    </div>
    <div class="conta-acoes">
      <button class="btn btn--primario btn--bloco" data-ir="acompanhamento">${icone("pedidos", "ic--sm")} Meus pedidos</button>
      <button class="btn btn--contorno btn--bloco" data-sair-conta>${icone("sair", "ic--sm")} Sair desta conta</button>
    </div>`;
  if (perfil.tela === "convenio") el.innerHTML = telaConvenio();
  if (perfil.tela === "nome") el.innerHTML = `
    <div class="bloco">
      <div class="campo"><label for="perfilNome">Seu nome</label><input id="perfilNome" class="input input--grande" maxlength="80" autocomplete="name" value="${comandas.esc(c.nome)}"></div>
      <p class="form-erro" hidden></p>
      <button class="btn btn--primario btn--bloco" data-salvar-nome>Salvar nome</button>
    </div>`;
  if (perfil.tela === "telefone") el.innerHTML = `
    <div class="bloco">
      <div class="perfil__atual"><span class="pequeno suave">Número atual</span><b>${clientes.formatarTelefone(c.telefone)}</b></div>
      <div class="campo"><label for="perfilTel">Novo número (WhatsApp)</label><input id="perfilTel" class="input input--grande" inputmode="tel" autocomplete="tel" placeholder="(11) 90000-0000" maxlength="15" value="${clientes.formatarTelefone(perfil.novoTel)}"></div>
      <div class="aviso">${icone("whatsapp", "ic--sm")}<span>Enviaremos um <b>código de 6 dígitos</b> para o WhatsApp do novo número. A alteração só é feita após a confirmação do código.</span></div>
      <p class="form-erro" hidden></p>
      <button class="btn btn--primario btn--bloco" data-enviar-codigo>${icone("whatsapp", "ic--sm")} Enviar código pelo WhatsApp</button>
    </div>`;
  if (perfil.tela === "codigo") el.innerHTML = `
    <div class="bloco">
      <p class="suave">Enviamos um código de 6 dígitos para o WhatsApp <b>${clientes.formatarTelefone(perfil.novoTel)}</b>. Informe o código para confirmar a alteração.</p>
      <input id="perfilCodigo" class="input codigo-whats" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" aria-label="Código">
      <p class="form-erro" hidden></p>
      <button class="btn btn--primario btn--bloco" data-confirmar-codigo>Confirmar alteração</button>
      <button class="link entrada__depois" data-enviar-codigo>Não recebeu? Reenviar código</button>
    </div>`;
  if (perfil.tela === "senha") el.innerHTML = `
    <div class="bloco">
      <div class="aviso">${icone("whatsapp", "ic--sm")}<span>Para alterar a senha, enviaremos um <b>código de 6 dígitos</b> para o seu WhatsApp <b>${clientes.formatarTelefone(c.telefone)}</b>.</span></div>
      <p class="form-erro" hidden></p>
      <button class="btn btn--primario btn--bloco" data-codigo-senha>${icone("whatsapp", "ic--sm")} Enviar código pelo WhatsApp</button>
    </div>`;
  if (perfil.tela === "senhaCodigo") el.innerHTML = `
    <div class="bloco">
      <p class="suave">Enviamos um código de 6 dígitos para o seu WhatsApp <b>${clientes.formatarTelefone(c.telefone)}</b>.</p>
      <div class="campo"><label for="perfilCodigo">Código</label><input id="perfilCodigo" class="input codigo-whats" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000"></div>
      <div class="campo"><label for="perfilSenha">Nova senha</label><input id="perfilSenha" class="input input--grande" type="password" autocomplete="new-password" maxlength="60" placeholder="Mínimo de 4 caracteres"></div>
      <p class="form-erro" hidden></p>
      <button class="btn btn--primario btn--bloco" data-salvar-senha>Salvar nova senha</button>
      <button class="link entrada__depois" data-codigo-senha>Não recebeu? Reenviar código</button>
    </div>`;
  if (perfil.tela === "endereco") el.innerHTML = `
    <div class="bloco">
      ${formEndereco(e ? e.apelido : "Casa", e || {})}
      <p class="form-erro" id="erroCadastro" hidden></p>
      <button class="btn btn--primario btn--bloco" data-salvar-end>${e ? "Salvar alterações" : "Salvar endereço"}</button>
    </div>`;
  const foco = el.querySelector("#perfilNome, #perfilTel, #perfilCodigo, #endRua");
  if (foco && perfil.tela !== "inicio") setTimeout(() => foco.focus(), 60);
}

/* Seta do topo da página do perfil: volta um passo */
$("#voltarPerfil").addEventListener("click", () => (perfil.tela === "inicio" ? irPara("cardapio") : irPerfil(({ codigo: "telefone", senhaCodigo: "senha" })[perfil.tela] || "inicio")));
$("#perfil").addEventListener("input", (e) => {
  if (e.target.id === "perfilTel") e.target.value = clientes.formatarTelefone(e.target.value);
  if (e.target.id === "perfilCodigo") e.target.value = e.target.value.replace(/\D/g, "").slice(0, 6);
  const el = $("#perfil .form-erro"); if (el) el.hidden = true;
});
$("#perfil").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.target.tagName !== "INPUT") return;
  e.preventDefault();
  $("#perfil .btn--primario")?.click();
});
$("#perfil").addEventListener("click", async (e) => {
  const ir = e.target.closest("[data-perfil]");
  if (ir) {
    if (ir.dataset.perfil === "convenio") { perfil.convenioVer = 30; carregarConvenio(); } // abre já com o que tem e atualiza
    return irPerfil(ir.dataset.perfil);
  }
  if (e.target.closest("[data-conv-mais]")) { perfil.convenioVer += 30; return renderPerfil(); }
  if (e.target.closest("[data-sair-conta]")) { await sairDaConta(); return irPara("cardapio"); }
  const apelido = e.target.closest("[data-apelido]");
  if (apelido) return $$("#perfil .apelido").forEach((a) => a.classList.toggle("ativo", a === apelido));
  const ed = e.target.closest("[data-editar-end]");
  if (ed) { perfil.editando = Number(ed.dataset.editarEnd); return irPerfil("endereco"); }
  if (e.target.closest("[data-novo-end]")) { perfil.editando = null; return irPerfil("endereco"); }
  try {
    if (e.target.closest("[data-salvar-nome]")) {
      const n = $("#perfilNome").value.trim();
      if (n.length < 2) return erroPerfil("Informe seu nome.");
      await comSessao(() => Fomito.acao("PUT", "/cliente/nome", { nome: n }));
      toast("Nome atualizado", "check");
      renderConta();
      return irPerfil("inicio");
    }
    if (e.target.closest("[data-enviar-codigo]")) {
      if (perfil.tela === "telefone") perfil.novoTel = clientes.soDigitos($("#perfilTel").value);
      if (!clientes.telefoneValido(perfil.novoTel)) return erroPerfil("Informe o novo número com DDD.");
      await comSessao(() => Fomito.api("POST", "/cliente/telefone/codigo", { telefone: perfil.novoTel }));
      toast("Código enviado pelo WhatsApp", "check");
      return irPerfil("codigo");
    }
    if (e.target.closest("[data-confirmar-codigo]")) {
      const cod = $("#perfilCodigo").value;
      if (cod.length !== 6) return erroPerfil("Informe os 6 dígitos do código.");
      await comSessao(() => Fomito.acao("POST", "/cliente/telefone/confirmar", { codigo: cod }));
      clienteAntes = estado.cliente?.telefone || null; // trocou o número: não é "outra pessoa"
      perfil.novoTel = "";
      toast("Seu WhatsApp foi alterado.", "check");
      renderConta();
      return irPerfil("inicio");
    }
    if (e.target.closest("[data-codigo-senha]")) {
      await comSessao(() => Fomito.api("POST", "/cliente/senha/codigo", {}));
      toast("Código enviado para o seu WhatsApp", "check");
      return perfil.tela === "senhaCodigo" ? null : irPerfil("senhaCodigo");
    }
    if (e.target.closest("[data-salvar-senha]")) {
      const cod = $("#perfilCodigo").value;
      const nova = $("#perfilSenha").value;
      if (cod.length !== 6) return erroPerfil("Informe os 6 dígitos do código.");
      if (nova.length < 4) return erroPerfil("A senha deve ter no mínimo 4 caracteres.");
      await comSessao(() => Fomito.acao("POST", "/cliente/senha", { codigo: cod, senha: nova }));
      toast("Senha alterada", "check");
      return irPerfil("inicio");
    }
    if (e.target.closest("[data-salvar-end]")) {
      const end = lerEndereco();
      if (!end) return;
      const salvo = await comSessao(() => (perfil.editando != null ? clientes.editarEndereco("", perfil.editando, end) : clientes.adicionarEndereco("", end)));
      if (!salvo) return;
      toast(perfil.editando != null ? "Endereço atualizado" : "Endereço salvo", "pin");
      return irPerfil("inicio");
    }
  } catch (err) {
    erroPerfil(err.message || "Não foi possível concluir a operação. Tente novamente.");
  }
});
$("#botaoConta")?.addEventListener("click", abrirConta);

/* "Entrar com meu celular" e "Não é você?" (finalizar, mesa e Meus pedidos) */
document.addEventListener("click", async (e) => {
  const entrar = e.target.closest("[data-entrar-cliente]");
  if (entrar) return pedirIdentificacao(entrar.dataset.entrarCliente || (estado.modo === "local" && !$('[data-tela="checkout"]').hidden ? "mesa" : "finalizar"));
  if (e.target.closest("[data-trocar-cliente]") && !e.target.closest(".conta-folha")) {
    await sairDaConta();
    pedirIdentificacao(!$('[data-tela="checkout"]').hidden ? "finalizar" : "chegada");
  }
});

/* Chegou sem estar identificado: espera 8 segundos (a pessoa vê o cardápio primeiro) e convida a entrar.
   Uma vez por visita; quem fechou é convidado de novo só ao finalizar. */
setTimeout(() => {
  if (estado.cliente || document.querySelector(".sobreposicao, .pagina-avaliar")) return;
  if (!$('[data-tela="checkout"]').hidden) return; // o finalizar já cuida disso
  pedirIdentificacao("chegada");
}, ESPERA_IDENTIFICAR);

/* ---------- 9. AVALIAÇÕES (ajuste 74) ----------
   Depois que o pedido é entregue (ou retirado), o cliente dá as estrelas e escreve um comentário
   ou sugestão. A notificação de "entregue" leva o link (/?avaliar=...) que cai direto aqui.
   No cardápio, a média aparece discreta: ao lado do preço, no detalhe do produto e no cartão da loja. */
const PRAZO_AVALIAR = 30 * 86400000;
const escA = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const ESTRELA_MINI = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.84 5.75 6.35.92-4.6 4.48 1.09 6.32L12 17.29l-5.68 2.98 1.09-6.32-4.6-4.48 6.35-.92z"/></svg>`;

/* Lista do cardápio: "★ 4,8 (12)" pequenininho ao lado do preço */
function notaMini(id) {
  const r = Fomito.avaliacoes.doProduto(id);
  return r ? `<span class="nota-mini" aria-label="Nota ${Fomito.notaTexto(r.media)} de 5, ${Fomito.qtdAvaliacoes(r.total)}">${ESTRELA_MINI}<b>${Fomito.notaTexto(r.media)}</b><span>(${r.total})</span></span>` : "";
}
/* Detalhe do produto: estrelas, nota e quantas avaliações (toque leva aos comentários, lá embaixo) */
function linhaNotaProduto(id) {
  const r = Fomito.avaliacoes.doProduto(id);
  if (!r) return "";
  return `<button type="button" class="nota-produto" data-ir-comentarios>${Fomito.estrelas(r.media)}<b>${Fomito.notaTexto(r.media)}</b><span>${Fomito.qtdAvaliacoes(r.total)}</span></button>`;
}
/* Um comentário: nome (Ana S.), estrelas, quando, texto e o que a pessoa pediu */
function cartaoComentario(c, { itens = true } = {}) {
  return `
    <article class="comentario">
      <header class="comentario__topo">
        <span class="comentario__avatar">${escA(iniciais(c.nome))}</span>
        <div class="pilha min-0 flex-1" style="gap:1px"><b class="comentario__nome">${escA(c.nome)}</b><span class="comentario__meta">${Fomito.estrelas(c.nota, { classe: "estrelas--p" })}<span>${Fomito.avaliacoes.quando(c.em)}</span></span></div>
      </header>
      <p class="comentario__texto">${escA(c.texto)}</p>
      ${itens && c.itens?.length ? `<span class="comentario__pediu">Pediu: ${c.itens.map((i) => escA(i.nome)).join(", ")}</span>` : ""}
    </article>`;
}
/* Bloco "O que dizem" no fim do detalhe do produto: não fica no caminho do "Adicionar" */
async function carregarComentariosProduto(p, tela) {
  const bloco = $("#avaliacoesProduto", tela);
  const r = Fomito.avaliacoes.doProduto(p.id);
  if (!bloco || !r) return;
  const desenhar = (lista) => {
    bloco.hidden = false;
    bloco.innerHTML = `
      <div class="entre"><h3>Avaliações</h3><span class="nota-resumo">${Fomito.estrelas(r.media, { classe: "estrelas--p" })}<b>${Fomito.notaTexto(r.media)}</b><span class="fraco">· ${Fomito.qtdAvaliacoes(r.total)}</span></span></div>
      ${lista.length ? lista.slice(0, 3).map((c) => cartaoComentario(c, { itens: false })).join("") : `<p class="pequeno suave">Este produto recebeu notas, mas ainda não tem comentários.</p>`}
      ${lista.length > 3 ? `<button type="button" class="btn btn--contorno btn--bloco" data-todos-comentarios="${p.id}">Ver os ${lista.length} comentários</button>` : ""}`;
  };
  desenhar([]);
  try {
    const lista = await Fomito.avaliacoes.comentarios(p.id);
    if (bloco.isConnected) desenhar(lista);
  } catch { /* sem internet: fica só a nota */ }
}
document.addEventListener("click", (e) => {
  if (e.target.closest("[data-ir-comentarios]")) $("#avaliacoesProduto")?.scrollIntoView({ behavior: semMovimento ? "auto" : "smooth", block: "start" });
  const todos = e.target.closest("[data-todos-comentarios]");
  if (todos) abrirComentarios(Number(todos.dataset.todosComentarios));
  if (e.target.closest("[data-avaliacoes-loja]")) abrirComentarios(0);
});

/* Folha com todos os comentários: da loja (com as barrinhas de 5 a 1 estrela) ou de um produto */
async function abrirComentarios(produto) {
  const resumo = produto ? Fomito.avaliacoes.doProduto(produto) : Fomito.avaliacoes.resumo.loja;
  if (!resumo?.total) return;
  const nome = produto ? Fomito.produto(produto)?.nome : Fomito.config.ler().marca.nome;
  const dist = !produto ? resumo.dist : null;
  const camada = document.createElement("div");
  camada.className = "sobreposicao folha-comentarios";
  camada.innerHTML = `
    <div class="folha">
      <div class="folha__topo"><h2>Avaliações</h2><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
      <div class="nota-geral">
        <div class="nota-geral__numero"><b>${Fomito.notaTexto(resumo.media)}</b>${Fomito.estrelas(resumo.media)}<span class="pequeno suave">${Fomito.qtdAvaliacoes(resumo.total)}${produto ? "" : " de pedidos"}</span></div>
        ${dist ? `<div class="nota-geral__barras">${[5, 4, 3, 2, 1].map((n) => `<div class="barra-nota"><span>${n}</span>${ESTRELA_MINI}<span class="barra-nota__trilho"><span style="width:${resumo.total ? Math.round((dist[n - 1] / resumo.total) * 100) : 0}%"></span></span></div>`).join("")}</div>` : `<span class="pequeno suave">${escA(nome || "")}</span>`}
      </div>
      <div class="pilha lista-comentarios gap-0">${Fomito.carregando("Carregando os comentários…")}</div>
    </div>`;
  document.body.appendChild(camada);
  camada.addEventListener("click", (e) => { if (e.target === camada || e.target.closest("[data-fechar]")) camada.remove(); });
  try {
    const lista = await Fomito.avaliacoes.comentarios(produto || "");
    $(".lista-comentarios", camada).innerHTML = lista.length ? lista.map((c) => cartaoComentario(c, { itens: !produto })).join("") : `<p class="pequeno suave">Ainda não há comentários escritos.</p>`;
  } catch (err) { $(".lista-comentarios", camada).innerHTML = `<p class="pequeno suave">${escA(err.message)}</p>`; }
}

/* Cartão da loja: "★ 4,8 · 32 avaliações" (toque abre os comentários) */
function renderNotaLoja() {
  const r = Fomito.avaliacoes.resumo.loja;
  const el = $("#notaLoja");
  if (!el) return;
  el.hidden = !r.total;
  el.innerHTML = r.total ? `${ESTRELA_MINI}<b>${Fomito.notaTexto(r.media)}</b><span>(${r.total})</span>` : "";
  el.setAttribute("aria-label", `Avaliações: nota ${Fomito.notaTexto(r.media)}, ${Fomito.qtdAvaliacoes(r.total)}`);
}
/* As médias chegaram (ou mudaram): redesenha o que mostra estrelas */
document.addEventListener("fomito:avaliacoes", () => {
  renderNotaLoja();
  renderProdutos();
  renderDestaques();
});
Fomito.avaliacoes.carregar();
setInterval(() => Fomito.avaliacoes.carregar(), 2 * 60 * 1000);

/* O que dá para avaliar (ajuste 81): pedidos de entrega/retirada e comandas da mesa pagas, só com a conta aberta.
   Cada um vira { chave: "p1016" | "c2009", fim, avaliacao, produtos: [[id, nome]], ... } */
function avaliavel(chave) {
  if (!estado.cliente) return null;
  const n = Number(chave.slice(1));
  if (chave[0] === "p") {
    const p = Fomito.pedidos.doNumero(n);
    if (!p || p.status !== "concluido" || p.origem === "frente") return null; // compra no caixa da loja (Etapa 3): sem avaliação
    return {
      chave, fim: p.entregueEm, avaliacao: p.avaliacao, cliente: p.cliente,
      rotulo: `Pedido #${p.num} · ${p.modo === "local" ? "retirado" : "entregue"}`,
      produtos: [...new Map(p.itens.map((it) => [it[0], it[5] || Fomito.produto(it[0])?.nome || "Item"])).entries()],
    };
  }
  const f = comandas.fechadas().find((x) => x.numero === n);
  if (!f) return null;
  /* Na mesa, a pessoa avalia o que ELA pediu (as rodadas com o celular dela) */
  const minhas = f.rodadas.filter((r) => r.minha);
  return {
    chave, fim: f.fechadaEm, avaliacao: f.avaliacao, cliente: (minhas[0]?.nome || f.nome || ""),
    rotulo: `Comanda #${f.numero} · ${comandas.mesaTexto(f.mesa)} · paga`,
    produtos: [...new Map((minhas.length ? minhas : f.rodadas).flatMap((r) => r.itens).map((it) => [it.id, it.nome || Fomito.produto(it.id)?.nome || "Item"])).entries()],
  };
}
const podeAvaliar = (a) => !!(a?.fim && Date.now() - a.fim < PRAZO_AVALIAR);
/* Pedido que veio pelo link da notificação (/?avaliar=1016 ou /?avaliar=m2009): o convite mostra ele primeiro */
let alvoAvaliacao = null;

/* Meus pedidos: convite no topo para o pedido do link ou o mais recente que ainda não foi avaliado (até 3 dias) */
function conviteAvaliar() {
  if (!estado.cliente) return "";
  const chaves = [
    ...Fomito.pedidos.lista().map((p) => `p${p.num}`),
    ...comandas.fechadas().map((f) => `c${f.numero}`),
  ];
  const todos = chaves.map(avaliavel).filter((a) => podeAvaliar(a) && !a.avaliacao);
  const a = todos.find((x) => x.chave === alvoAvaliacao)
    || todos.filter((x) => Date.now() - x.fim < 3 * 86400000).sort((x, y) => y.fim - x.fim)[0];
  if (!a) return "";
  return `
    <div class="card convite-avaliar${a.chave === alvoAvaliacao ? " convite-avaliar--alvo" : ""}" id="conviteAvaliar">
      <div class="pilha gap-2">
        <span class="rotulo">${a.rotulo} ${Fomito.avaliacoes.quando(a.fim)}</span>
        <b class="convite-avaliar__titulo">Como estava o seu pedido?</b>
      </div>
      <div class="convite-avaliar__estrelas" role="group" aria-label="Dar nota de 1 a 5">
        ${[1, 2, 3, 4, 5].map((n) => `<button type="button" data-avaliar="${a.chave}" data-nota="${n}" aria-label="${n} ${n === 1 ? "estrela" : "estrelas"}: ${Fomito.NOMES_NOTA[n]}">${ESTRELA_MINI}</button>`).join("")}
      </div>
    </div>`;
}
/* Nos pedidos anteriores: as estrelas dadas, ou o convite "Avaliar" (dentro do prazo) */
function seloAvaliacao(chave) {
  const a = avaliavel(chave);
  if (!a) return "";
  if (a.avaliacao) return Fomito.estrelas(a.avaliacao.nota, { classe: "estrelas--p" });
  return podeAvaliar(a) ? `<span class="selo-avaliar">${ESTRELA_MINI}Avaliar</span>` : "";
}
/* No detalhe do pedido ou da comanda: a avaliação dada (com "Mudar") ou o botão para avaliar */
function blocoAvaliacao(chave) {
  const a = avaliavel(chave);
  if (!a) return "";
  const dada = a.avaliacao;
  if (dada) return `
    <div class="detalhe-bloco"><span class="rotulo">Sua avaliação</span>
      <div class="entre">${Fomito.estrelas(dada.nota)}<span class="pequeno suave">${Fomito.NOMES_NOTA[dada.nota]}</span></div>
      ${dada.comentario ? `<p class="comentario__texto">${escA(dada.comentario)}</p>` : ""}
      ${podeAvaliar(a) ? `<button type="button" class="btn btn--contorno btn--sm" data-avaliar="${chave}" style="align-self:flex-start">${icone("editar", "ic--sm")} Alterar avaliação</button>` : ""}
    </div>`;
  if (!podeAvaliar(a)) return "";
  return `
    <div class="detalhe-bloco"><span class="rotulo">Avaliação</span>
      <button type="button" class="btn btn--primario" data-avaliar="${chave}">${ESTRELA_MINI} Avaliar ${chave[0] === "c" ? "esta comanda" : "este pedido"}</button>
    </div>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-avaliar]");
  if (!b) return;
  document.querySelector(".detalhe-pedido")?.remove();
  abrirAvaliacao(b.dataset.avaliar, { nota: Number(b.dataset.nota) || null });
});

/* Tela cheia "Avaliar pedido": estrelas grandes, estrelas de cada produto (opcional) e o comentário/sugestão */
function abrirAvaliacao(chave, { nota = null } = {}) {
  if (!estado.cliente) return pedirIdentificacao("pedidos");
  const p = avaliavel(chave);
  if (!p) return toast("Pedido não encontrado na sua conta.", "info");
  if (!podeAvaliar(p)) return toast("O prazo para avaliar este pedido já passou.", "info");
  const antes = p.avaliacao;
  const produtos = p.produtos;
  const escolha = {
    nota: nota || antes?.nota || 0,
    itens: Object.fromEntries((antes?.itens || []).filter((i) => i.nota).map((i) => [i.id, i.nota])),
  };
  const estrelasBotoes = (atual, attr) => [1, 2, 3, 4, 5].map((n) => `<button type="button" class="${n <= atual ? "cheia" : ""}" ${attr}="${n}" aria-label="${n} ${n === 1 ? "estrela" : "estrelas"}" aria-pressed="${n === atual}">${ESTRELA_MINI}</button>`).join("");
  const camada = document.createElement("div");
  /* Tela cheia (não é janela que sobe de baixo): com o teclado aberto, a janela de baixo pulava
     e deixava ver o cardápio atrás. O endereço da página não muda; o X (ou o voltar do celular) fecha. */
  camada.className = "pagina-avaliar";
  camada.setAttribute("role", "dialog");
  camada.setAttribute("aria-modal", "true");
  camada.innerHTML = `
    <header class="pagina-avaliar__topo">
      <button type="button" class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button>
      <h2>${antes ? "Alterar avaliação" : "Avaliar pedido"}</h2>
      <span class="cabecalho__espaco"></span>
    </header>
    <form class="pagina-avaliar__corpo" novalidate>
      <span class="pequeno suave pagina-avaliar__sub">${p.rotulo} em ${dataHora(p.fim)}</span>
      <div class="avaliar__geral">
        <span class="forte">Qual a sua nota para o pedido?</span>
        <div class="avaliar__estrelas" role="group" aria-label="Nota do pedido">${estrelasBotoes(escolha.nota, "data-nota-geral")}</div>
        <span class="avaliar__nome" id="nomeNota">${escolha.nota ? Fomito.NOMES_NOTA[escolha.nota] : "Escolha de 1 a 5 estrelas"}</span>
      </div>
      ${produtos.length > 1 ? `
        <div class="avaliar__itens">
          <span class="forte">Nota por item <span class="fraco" style="font-weight:400">(opcional)</span></span>
          ${produtos.map(([id, nomeItem]) => `
            <div class="avaliar__item"><span>${escA(nomeItem)}</span><div class="avaliar__estrelas avaliar__estrelas--p" data-item="${id}">${estrelasBotoes(escolha.itens[id] || 0, "data-nota-item")}</div></div>`).join("")}
        </div>` : ""}
      <div class="campo">
        <label for="comentarioAvaliacao">Comentário ou sugestão <span class="fraco" style="font-weight:400">(opcional)</span></label>
        <textarea id="comentarioAvaliacao" class="input" rows="4" maxlength="600" placeholder="Conte o que achou do sabor, do atendimento e da entrega. Sugestões são bem-vindas." aria-describedby="avisoComentario">${escA(antes?.comentario || "")}</textarea>
        <span class="pequeno fraco" id="avisoComentario">Aparece no cardápio só com o primeiro nome e a inicial do sobrenome.</span>
      </div>
      <p class="form-erro" hidden></p>
      <button type="submit" class="btn btn--primario btn--bloco" ${escolha.nota ? "" : "disabled"}>${antes ? "Salvar avaliação" : "Enviar avaliação"}</button>
    </form>`;
  document.body.appendChild(camada);
  document.documentElement.classList.add("com-pagina-avaliar"); // o cardápio atrás não rola
  const form = $("form", camada);
  /* O voltar do celular também fecha (o endereço continua o mesmo) */
  history.pushState({ avaliar: chave }, "", location.href);
  const aoVoltar = () => fecharTela();
  window.addEventListener("popstate", aoVoltar);
  const fecharTela = () => {
    window.removeEventListener("popstate", aoVoltar);
    document.documentElement.classList.remove("com-pagina-avaliar");
    camada.remove();
  };
  const fechar = () => (history.state?.avaliar === chave ? history.back() : fecharTela());
  camada.addEventListener("click", (e) => {
    if (e.target.closest("[data-fechar]")) return fechar();
    const g = e.target.closest("[data-nota-geral]");
    if (g) {
      escolha.nota = Number(g.dataset.notaGeral);
      $$("[data-nota-geral]", camada).forEach((b, i) => { b.classList.toggle("cheia", i < escolha.nota); b.setAttribute("aria-pressed", String(i + 1 === escolha.nota)); });
      $("#nomeNota", camada).textContent = Fomito.NOMES_NOTA[escolha.nota];
      $("[type=submit]", camada).disabled = false;
    }
    const it = e.target.closest("[data-nota-item]");
    if (it) {
      const id = Number(it.closest("[data-item]").dataset.item);
      const n = Number(it.dataset.notaItem);
      escolha.itens[id] = escolha.itens[id] === n ? 0 : n; // tocar de novo na mesma estrela tira a nota do item
      $$("[data-nota-item]", it.parentElement).forEach((b, i) => b.classList.toggle("cheia", i < escolha.itens[id]));
    }
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!escolha.nota) return;
    const botao = $("[type=submit]", camada);
    botao.disabled = true;
    botao.textContent = "Enviando…";
    try {
      const num = chave.slice(1);
      await Fomito.api("POST", chave[0] === "c" ? `/avaliacoes/comanda/${num}` : `/avaliacoes/${num}`, {
        nota: escolha.nota, comentario: $("#comentarioAvaliacao", camada).value.trim(),
        itens: produtos.map(([id]) => ({ id, nota: escolha.itens[id] || null })),
      });
      if (alvoAvaliacao === chave) alvoAvaliacao = null;
      await Fomito.sincronizar().catch(() => {});
      Fomito.avaliacoes.carregar();
      const primeiro = String(estado.cliente?.nome || p.cliente || "").split(" ")[0];
      form.innerHTML = `
        <div class="avaliar__obrigado">
          <span class="avaliar__selo">${icone("check")}</span>
          <h2>Agradecemos sua avaliação${primeiro ? `, ${escA(primeiro)}` : ""}!</h2>
          ${Fomito.estrelas(escolha.nota)}
          <p class="suave">Sua avaliação foi enviada. Ela nos ajuda a melhorar e orienta outros clientes.</p>
          <button type="button" class="btn btn--primario btn--bloco" data-fechar>Fechar</button>
        </div>`;
      /* O convite e o "Avaliar" somem na hora (Meus pedidos refaz com a avaliação nova) */
      atualizarTelas();
    } catch (err) {
      const erro = $(".form-erro", camada);
      erro.textContent = err.message;
      erro.hidden = false;
      botao.disabled = false;
      botao.textContent = antes ? "Salvar avaliação" : "Enviar avaliação";
    }
  });
}
/* Nome que aparece no cardápio (igual ao do servidor): "Ana Paula Souza" → "Ana S." */
Fomito.avaliacoesNome = (nome) => {
  const partes = String(nome || "").trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return "Ana S.";
  return partes.length > 1 ? `${partes[0]} ${partes.at(-1)[0].toUpperCase()}.` : partes[0];
};

/* Link da notificação (/?avaliar=1016 ou /?avaliar=m2009): leva a "Meus pedidos" (ajuste 81).
   Sem a conta aberta, a tela só pede para entrar; depois de entrar, o convite daquele pedido aparece em cima. */
function abrirLinkAvaliacao(valor) {
  const url = new URL(location.href);
  url.searchParams.delete("avaliar");
  history.replaceState(null, "", url.pathname + url.search + url.hash);
  const m = String(valor).match(/^(m?)(\d{1,9})/); // links antigos traziam "-código" no fim: é ignorado
  if (m) alvoAvaliacao = `${m[1] ? "c" : "p"}${m[2]}`;
  irPara("acompanhamento");
  setTimeout(() => $("#conviteAvaliar")?.scrollIntoView({ block: "center", behavior: "smooth" }), 300);
}
const linkAvaliacao = new URLSearchParams(location.search).get("avaliar");
if (linkAvaliacao) abrirLinkAvaliacao(linkAvaliacao);
/* Notificação do pedido tocada (/cliente/?pedidos=1): abre "Meus pedidos" */
if (new URLSearchParams(location.search).has("pedidos")) {
  const url = new URL(location.href);
  url.searchParams.delete("pedidos");
  history.replaceState(null, "", url.pathname + url.search + url.hash);
  irPara("acompanhamento");
}
/* Notificações (11/12): confere a situação deste aparelho e, já permitidas, confirma a inscrição na conta */
conferirPush();
if (estado.cliente) Fomito.push.sincronizar("cliente");
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") conferirPush(); });

restaurarSacola();
renderLoja();
renderConta();
renderMinhaComanda();
renderVitrine();
renderDestaques();
renderCategorias();
renderProdutos();
atualizarBarraSacola();
