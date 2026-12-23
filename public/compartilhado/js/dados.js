/* ==========================================================================
   FOMITO · CARDÁPIO
   --------------------------------------------------------------------------
   O cardápio (loja, categorias, adicionais, produtos e formas de pagamento)
   vem do servidor, em Fomito.estado.cardapio. O dono muda pelo painel.
   As "fotos" iniciais são ilustrações (ilustracoes.js); as fotos enviadas
   pelo painel ficam no banco e aparecem como { src: "/img/12" }.
   ========================================================================== */

window.Fomito = window.Fomito || {};

Fomito.dados = Fomito.estado.cardapio;

/* Atalho: busca um produto pelo id. Produto removido do cardápio continua
   aparecendo nos pedidos antigos com o nome guardado no próprio pedido. */
Fomito.produto = (id) => Fomito.dados.produtos.find((p) => p.id === Number(id))
  || { id: Number(id), nome: "Item fora do cardápio", preco: 0, cat: "", desc: "", ingredientes: [], fotos: [], esgotado: true };

/* Formas de pagamento que a loja aceita (o dono liga e desliga nas Configurações) */
Fomito.formasAtivas = () => Fomito.dados.formasPagamento.filter((f) => f.ativa !== false);

/* ---------- Etapa 5 · lote 8: as formas do cadastro, por canal ----------
   O servidor manda em Fomito.estado.formas as formas do cadastro (codigo, nome, icone, tipo, grupo, canais, ativa).
   Cada tela lista as LIGADAS do seu canal: cardápio online = online; entrega e motoboy = entrega; retirada, balcão e
   Frente de caixa = balcão; garçom e conta da mesa = mesa. "Pago no app" só no pagamento antecipado do painel.
   Sem a lista (servidor antigo), as formas do cardápio, como antes. Devolve no formato de sempre: { id, nome, icone, sub }. */
const CANAL_TELA = { online: "online", cardapio: "online", entrega: "entrega", motoboy: "entrega", balcao: "balcao", retirada: "balcao", frente: "balcao", mesa: "mesa", garcom: "mesa", conta: "mesa" };
const formaDaTela = (f) => ({ id: f.codigo, nome: f.nome, icone: f.icone || "cartao", sub: f.descricao || "", tipo: f.tipo, grupo: f.grupo, ativa: f.ativa !== false });
Fomito.formasDoCanal = (canal, { antecipado = false } = {}) => {
  const lista = Fomito.estado.formas;
  if (!Array.isArray(lista)) return Fomito.formasAtivas();
  const k = CANAL_TELA[canal] || canal;
  return lista.filter((f) => f.ativa !== false && f.tipo !== "convenio" && (f.canais || []).includes(k) && (f.tipo !== "app" || antecipado)).map(formaDaTela);
};
/** O nome de uma forma pelo código (também as desligadas e as antigas; "convenio" é o Convênio) */
Fomito.nomeForma = (id) => (id === "convenio" ? "Convênio" : Fomito.formaPag(id)?.nome || id || "-");
/** Para as telas que liam um mapa fixo { codigo: nome }: o mesmo jeito de ler, agora pelo cadastro.
    Lote 9c (revisão): como o mapa fixo, código desconhecido (ou vazio: mapa[null] lê "null") dá undefined, para o
    "|| '-'" de quem lê funcionar (antes vinha o próprio código, e a forma vazia aparecia como "null"). */
Fomito.NOMES_FORMAS = new Proxy({}, { get: (_, k) => (typeof k === "string" ? Fomito.formaPag(k)?.nome : undefined) });
/** O ícone de uma forma pelo código */
Fomito.iconeForma = (id) => (id === "convenio" ? "convenio" : Fomito.formaPag(id)?.icone || "cartao");
/** Todas as formas do cadastro (também as desligadas), para os filtros do histórico: [[codigo, nome]] */
Fomito.formasDoHistorico = () => (Array.isArray(Fomito.estado.formas) ? Fomito.estado.formas.filter((f) => f.tipo !== "convenio").map((f) => [f.codigo, f.nome]) : (Fomito.dados.formasPagamento || []).map((f) => [f.id, f.nome]));

/** Grava o cardápio inteiro no servidor (produtos, categorias, adicionais, vitrine e loja).
    Com { versao } (a ordem dos produtos no painel), o servidor recusa (409) se o cardápio mudou desde essa versão;
    sem ela, grava como sempre.
    Etapa 5 · lote 5b: a taxa de entrega não vai junto (é da aba Entrega). Com ela, uma tela que ainda não buscou
    a taxa nova receberia o 409 que existe para as telas antigas. */
Fomito.salvarCardapio = ({ versao } = {}) => {
  const { taxaEntrega: _taxa, ...lanchonete } = Fomito.dados.lanchonete;
  const corpo = { ...Fomito.dados, lanchonete };
  return Fomito.acao("PUT", "/cardapio", versao == null ? corpo : { ...corpo, versao })
    .catch((err) => { Fomito.estado.versao = null; Fomito.sincronizar().catch(() => {}); throw err; }); // se falhar, volta ao que está salvo
};

/* ---------- Adicionais de um produto ----------
   Os da categoria dele, menos os que o dono desmarcou neste produto ("adicionaisFora").
   adicionaisDo → o que o cliente pode escolher agora
   todosAdicionaisDo → para mostrar nomes e preços de itens já pedidos */
Fomito.adicionaisDo = (prod) => {
  if (!prod) return [];
  const fora = prod.adicionaisFora || [];
  return (Fomito.dados.adicionais[prod.cat] || []).filter((a) => !fora.includes(a.id));
};
Fomito.todosAdicionaisDo = (prod) => (prod ? Fomito.dados.adicionais[prod.cat] || [] : []);

/* ---------- Quantidade de cada adicional (02/12) ----------
   O item guarda o código do adicional uma vez por unidade: ["ovo", "ovo", "bacon"] = 2 ovos e 1 bacon.
   Pedido antigo (cada código uma vez só) continua igual. O servidor confere o preço (regras.js).
   adicionaisEscolhidos → [{ ...adicional, qtd }] na ordem do cardápio
   nomeAdicional → "2x Ovo" (ou só "Ovo" quando é 1) */
Fomito.MAX_POR_ADICIONAL = 10;
Fomito.qtdAdicionais = (extras) => (Array.isArray(extras) ? extras : []).reduce((m, id) => ((m[id] = (m[id] || 0) + 1), m), {});
Fomito.adicionaisEscolhidos = (prod, extras) => {
  const q = Fomito.qtdAdicionais(extras);
  return Fomito.todosAdicionaisDo(prod).filter((a) => q[a.id]).map((a) => ({ ...a, qtd: q[a.id] }));
};
Fomito.somaAdicionais = (prod, extras) => Fomito.adicionaisEscolhidos(prod, extras).reduce((s, a) => s + a.preco * a.qtd, 0);
Fomito.nomeAdicional = (a) => (a.qtd > 1 ? `${a.qtd}x ${a.nome}` : a.nome);
/** Muda a quantidade de um adicional na lista (passo +1/−1), entre 0 e o máximo */
Fomito.mudarAdicional = (extras, id, passo) => {
  const q = Fomito.qtdAdicionais(extras);
  const novo = Math.max(0, Math.min(Fomito.MAX_POR_ADICIONAL, (q[id] || 0) + passo));
  return [...(extras || []).filter((x) => x !== id), ...Array(novo).fill(id)];
};

/* ---------- Escolha incluída (ex.: jantinha com direito a 1 espeto) ----------
   prod.escolha = { titulo, cat, fora: [ids] }: o cliente escolhe UM produto da categoria "cat",
   sem pagar a mais. Esgotado não aparece. O servidor confere de novo (regras.js). */
Fomito.opcoesEscolha = (prod) => {
  const e = prod?.escolha;
  if (!e?.cat) return [];
  const fora = e.fora || [];
  return Fomito.dados.produtos.filter((x) => x.cat === e.cat && x.id !== prod.id && !x.esgotado && !fora.includes(x.id));
};
Fomito.temEscolha = (prod) => Fomito.opcoesEscolha(prod).length > 0;
/** O produto é vendido sozinho? Só quando a categoria dele está na lista de categorias. Uma categoria fora da lista
    guarda opções que só existem como item incluso (ex.: Marmitex: bife acebolado ou filé grelhado, 10/12):
    elas não aparecem nas buscas do Lançar pedido, do garçom e da Frente de caixa. */
Fomito.vendeSozinho = (prod) => (Fomito.dados.categorias || []).some((c) => c.id === prod?.cat);

/* ---------- Tamanhos com preço próprio (ex.: Suco de laranja 300 ml, 900 ml ou 1 litro) ----------
   prod.tamanhos = [{ id, nome, preco }]: o cliente escolhe UM (obrigatório) e o preço do item é o do
   tamanho (não é somado ao do produto). prod.preco guarda o menor, para o "a partir de".
   Só um tamanho: já vem escolhido. O servidor confere de novo (regras.js).
   Tamanho em falta (23/12, pedido do Miguel): tamanho.esgotado = true some para escolher, só naquele produto (ex.: a Coca
   de 600 ml acabou), e continua no cadastro. Todos em falta = o produto inteiro fica esgotado (loja.js e cardapio.js).
   tamanhosDo → os que dá para pedir agora (todos em falta: a lista inteira, para o preço de um produto já esgotado)
   todosTamanhosDo → também os em falta, para mostrar itens já pedidos e o cadastro */
Fomito.todosTamanhosDo = (prod) => (Array.isArray(prod?.tamanhos) ? prod.tamanhos : []);
Fomito.tamanhosDo = (prod) => {
  const todos = Fomito.todosTamanhosDo(prod);
  const tem = todos.filter((t) => !t.esgotado);
  return tem.length ? tem : todos;
};
/** Todos os tamanhos do produto estão em falta? (sem tamanhos: não) */
Fomito.semTamanhoDisponivel = (prod) => Fomito.todosTamanhosDo(prod).length > 0 && Fomito.todosTamanhosDo(prod).every((t) => t.esgotado);
Fomito.temTamanhos = (prod) => Fomito.tamanhosDo(prod).length > 0;
/** Precisa escolher (mais de um tamanho) */
Fomito.escolheTamanho = (prod) => Fomito.tamanhosDo(prod).length > 1;
/** O tamanho do item: o escolhido (mesmo que tenha acabado depois), ou o único que dá para pedir */
Fomito.tamanhoDo = (prod, tam) => {
  const lista = Fomito.tamanhosDo(prod);
  return Fomito.todosTamanhosDo(prod).find((t) => t.id === String(tam ?? "")) || (lista.length === 1 ? lista[0] : null);
};
/** Sobrou um tamanho só porque os outros estão em falta: o botão Adicionar já leva esse (id), sem perguntar */
Fomito.tamanhoQueSobrou = (prod) => (Fomito.todosTamanhosDo(prod).length > 1 && Fomito.tamanhosDo(prod).length === 1 ? Fomito.tamanhosDo(prod)[0].id : null);
/** Preço de UMA unidade sem os adicionais: o do tamanho, quando o produto tem.
    Promoção (07/12): o preço promocional, quando ligado (promocao.js; o servidor cobra o mesmo, regras.js) */
Fomito.precoBase = (prod, tam) => {
  const t = Fomito.tamanhoDo(prod, tam);
  return Fomito.promocao?.precoPromo(prod, t) ?? t?.preco ?? prod?.preco ?? 0;
};
/** Preço de um tamanho ({ id, nome, preco }) que vale agora: o promocional, quando tem */
Fomito.precoDoTamanho = (prod, t) => Fomito.promocao?.precoPromo(prod, t) ?? t?.preco ?? 0;
/** Nome que vai para a cozinha e para a conta: "Suco de laranja 300 ml" */
Fomito.nomeComTamanho = (prod, tam) => {
  const t = Fomito.tamanhoDo(prod, tam);
  return t ? `${prod.nome} ${t.nome}` : prod?.nome || "";
};
/** "Garrafa 600 ml" na tela de escolha (o nome fica como o restaurante escreveu, só a 1ª letra maiúscula) */
Fomito.nomeTamanho = (t) => String(t?.nome || "").replace(/^./, (c) => c.toUpperCase());
/** Preço do produto na lista: "a partir de R$ 8,00" quando os tamanhos têm preços diferentes.
    Promoção (07/12): o preço que vale agora (o promocional, quando tem); o de/por fica só no cliente (precoDePor) */
Fomito.precoVitrine = (prod) => {
  const precos = Fomito.tamanhosDo(prod).map((t) => Fomito.precoDoTamanho(prod, t));
  if (new Set(precos).size > 1) return `<span class="a-partir">a partir de</span> ${Fomito.moeda(Math.min(...precos))}`;
  return Fomito.moeda(precos.length ? precos[0] : Fomito.precoBase(prod, null));
};

/* ---------- Promoção no produto (07/12) ----------
   As regras ficam em promocao.js (o mesmo arquivo do servidor). Aqui, o que as telas usam:
     emPromocao · etiquetaPromocao (equipe: a etiqueta e o preço de agora) · precoDePor (só o cliente: o normal riscado e
     o promocional em destaque) · categoriasComPromocoes e produtosDaCategoria (a categoria automática "Promoções" em
     primeiro, montada na hora de mostrar). Sem promocao.js carregado, tudo fica como antes (sem promoção). */
Fomito.emPromocao = (prod) => !!Fomito.promocao?.emPromocao(prod);
Fomito.etiquetaPromocao = (prod) => (Fomito.emPromocao(prod) ? `<span class="tag tag--laranja tag-promocao">Promoção</span>` : "");
/** Cliente: "<s>R$ 20,00</s> R$ 14,99". Com tam (id do tamanho ou o objeto): o daquele tamanho. Sem tam e com
    tamanhos: o do tamanho de menor preço agora, com "a partir de" quando os preços são diferentes. */
Fomito.precoDePor = (prod, tam) => {
  const P = Fomito.promocao;
  if (!P || !Fomito.emPromocao(prod)) return tam === undefined ? Fomito.precoVitrine(prod) : Fomito.moeda(Fomito.precoDoTamanho(prod, typeof tam === "object" ? tam : Fomito.tamanhoDo(prod, tam)));
  const dePor = (t) => {
    const promo = P.precoPromo(prod, t);
    const normal = Fomito.moeda(P.precoNormal(prod, t));
    return promo === null ? normal : `<s class="preco-de" title="Preço normal">${normal}</s> <span class="preco-por">${Fomito.moeda(promo)}</span>`;
  };
  if (tam !== undefined) return dePor(typeof tam === "object" ? tam : Fomito.tamanhoDo(prod, tam));
  const tams = Fomito.tamanhosDo(prod);
  if (tams.length < 2) return dePor(tams[0] || null);
  const menor = tams.reduce((m, t) => (Fomito.precoDoTamanho(prod, t) < Fomito.precoDoTamanho(prod, m) ? t : m), tams[0]);
  /* Revisão (07/12): a promoção não está no tamanho mais barato (ex.: só o 1 litro). Em vez de "a partir de R$ 8,00"
     sem riscado, mostra o de/por do tamanho em promoção (o de menor preço promocional): "1 litro: R$ 18,00 R$ 15,00". */
  if (P.precoPromo(prod, menor) === null) {
    const emPromo = tams.filter((t) => P.precoPromo(prod, t) !== null);
    const t = emPromo.reduce((m, x) => (P.precoPromo(prod, x) < P.precoPromo(prod, m) ? x : m), emPromo[0]);
    return `<span class="a-partir">${Fomito.nomeTamanho(t).replace(/ /g, " ")}:</span> ${dePor(t)}`;
  }
  const varios = new Set(tams.map((t) => Fomito.precoDoTamanho(prod, t))).size > 1;
  return `${varios ? `<span class="a-partir">a partir de</span> ` : ""}${dePor(menor)}`;
};
/** As categorias para mostrar: a automática "Promoções" primeiro quando um dos produtos (os que a tela mostra) está em promoção */
Fomito.categoriasComPromocoes = (produtos = Fomito.dados.produtos) => (Fomito.promocao ? Fomito.promocao.categorias(Fomito.dados.categorias, produtos) : Fomito.dados.categorias);
/** Os produtos de uma categoria (também a automática), na ordem do cardápio */
Fomito.produtosDaCategoria = (cat, produtos = Fomito.dados.produtos) => (Fomito.promocao ? Fomito.promocao.produtosDaCategoria(cat, produtos, Fomito.dados.categorias) : produtos.filter((p) => p.cat === cat));
/** Garçom e Lançar pedido: as abas com "Promoções" primeiro (quando há item disponível em promoção) e os produtos
    de uma aba, sem os esgotados (como antes) */
Fomito.categoriasDoLancar = () => Fomito.categoriasComPromocoes(Fomito.dados.produtos.filter((p) => !p.esgotado));
Fomito.produtosDoLancar = (cat) => Fomito.produtosDaCategoria(cat).filter((p) => !p.esgotado);
/** A aba escolhida ainda existe? Senão, a primeira (ex.: a promoção foi desligada com a janela aberta) */
Fomito.abaDoLancar = (cat) => (Fomito.categoriasDoLancar().some((c) => c.id === cat) ? cat : Fomito.categoriasDoLancar()[0]?.id || "");
/** É a categoria automática "Promoções"? */
Fomito.ehCategoriaPromocoes = (cat) => !!Fomito.promocao && cat === Fomito.promocao.ID_CATEGORIA;
/** O produto com a foto do tamanho escolhido na frente (sacola, itens do pedido) */
Fomito.comFotoDoTamanho = (prod, tam) => {
  const nome = String(Fomito.tamanhoDo(prod, tam)?.nome || "").toLowerCase();
  const i = nome ? (prod.fotos || []).findIndex((f) => String(f?.legenda || "").toLowerCase().split(" · ").includes(nome)) : -1;
  return i > 0 ? { ...prod, fotos: [prod.fotos[i], ...prod.fotos.filter((_, j) => j !== i)] } : prod;
};
/** "300 ml · 900 ml · 1 litro" (para a lista do cardápio) */
Fomito.textoTamanhos = (prod) => Fomito.tamanhosDo(prod).map((t) => Fomito.nomeTamanho(t).replace(/ /g, "\u00a0")).join(" · "); // "Garrafa 600 ml" não quebra no meio

/* Forma de pagamento pelo id. "convenio" não fica na lista da loja: só aparece para cliente conveniado. */
Fomito.FORMA_CONVENIO = { id: "convenio", nome: "Convênio", icone: "convenio", sub: "O valor é lançado na sua conta do convênio e pago no fechamento" };
Fomito.formaPag = (id) => {
  if (id === "convenio") return Fomito.FORMA_CONVENIO;
  const doCadastro = (Fomito.estado.formas || []).find((f) => f.codigo === id); // lote 8: o cadastro (também formas novas)
  return doCadastro ? formaDaTela(doCadastro) : (Fomito.dados.formasPagamento || []).find((f) => f.id === id);
};
