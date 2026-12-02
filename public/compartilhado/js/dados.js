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

/** Grava o cardápio inteiro no servidor (produtos, categorias, adicionais, vitrine e loja). */
Fomito.salvarCardapio = () => Fomito.acao("PUT", "/cardapio", Fomito.dados)
  .catch((err) => { Fomito.estado.versao = null; Fomito.sincronizar().catch(() => {}); throw err; }); // se falhar, volta ao que está salvo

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

/* ---------- Tamanhos com preço próprio (ex.: Suco de laranja 300 ml, 900 ml ou 1 litro) ----------
   prod.tamanhos = [{ id, nome, preco }]: o cliente escolhe UM (obrigatório) e o preço do item é o do
   tamanho (não é somado ao do produto). prod.preco guarda o menor, para o "a partir de".
   Só um tamanho: já vem escolhido. O servidor confere de novo (regras.js). */
Fomito.tamanhosDo = (prod) => (Array.isArray(prod?.tamanhos) ? prod.tamanhos : []);
Fomito.temTamanhos = (prod) => Fomito.tamanhosDo(prod).length > 0;
/** Precisa escolher (mais de um tamanho) */
Fomito.escolheTamanho = (prod) => Fomito.tamanhosDo(prod).length > 1;
/** O tamanho do item: o escolhido, ou o único que existe */
Fomito.tamanhoDo = (prod, tam) => {
  const lista = Fomito.tamanhosDo(prod);
  return lista.find((t) => t.id === String(tam ?? "")) || (lista.length === 1 ? lista[0] : null);
};
/** Preço de UMA unidade sem os adicionais: o do tamanho, quando o produto tem */
Fomito.precoBase = (prod, tam) => Fomito.tamanhoDo(prod, tam)?.preco ?? prod?.preco ?? 0;
/** Nome que vai para a cozinha e para a conta: "Suco de laranja 300 ml" */
Fomito.nomeComTamanho = (prod, tam) => {
  const t = Fomito.tamanhoDo(prod, tam);
  return t ? `${prod.nome} ${t.nome}` : prod?.nome || "";
};
/** "Garrafa 600 ml" na tela de escolha (o nome fica como o restaurante escreveu, só a 1ª letra maiúscula) */
Fomito.nomeTamanho = (t) => String(t?.nome || "").replace(/^./, (c) => c.toUpperCase());
/** Preço do produto na lista: "a partir de R$ 8,00" quando os tamanhos têm preços diferentes */
Fomito.precoVitrine = (prod) => {
  const precos = Fomito.tamanhosDo(prod).map((t) => t.preco);
  if (new Set(precos).size > 1) return `<span class="a-partir">a partir de</span> ${Fomito.moeda(Math.min(...precos))}`;
  return Fomito.moeda(precos.length ? precos[0] : prod.preco);
};
/** O produto com a foto do tamanho escolhido na frente (sacola, itens do pedido) */
Fomito.comFotoDoTamanho = (prod, tam) => {
  const nome = String(Fomito.tamanhoDo(prod, tam)?.nome || "").toLowerCase();
  const i = nome ? (prod.fotos || []).findIndex((f) => String(f?.legenda || "").toLowerCase().split(" · ").includes(nome)) : -1;
  return i > 0 ? { ...prod, fotos: [prod.fotos[i], ...prod.fotos.filter((_, j) => j !== i)] } : prod;
};
/** "300 ml · 900 ml · 1 litro" (para a lista do cardápio) */
Fomito.textoTamanhos = (prod) => Fomito.tamanhosDo(prod).map((t) => Fomito.nomeTamanho(t).replace(/ /g, "\u00a0")).join(" · "); // "Garrafa 600 ml" não quebra no meio

/* Forma de pagamento pelo id. "convenio" não fica na lista da loja: só aparece para cliente conveniado. */
Fomito.FORMA_CONVENIO = { id: "convenio", nome: "Convênio", icone: "conta", sub: "O valor é lançado na sua conta do convênio e pago no fechamento" };
Fomito.formaPag = (id) => (id === "convenio" ? Fomito.FORMA_CONVENIO : (Fomito.dados.formasPagamento || []).find((f) => f.id === id));
