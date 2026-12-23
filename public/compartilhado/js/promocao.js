/* ==========================================================================
   FOMITO · PROMOÇÃO NO PRODUTO (um arquivo só para o servidor e as telas, 07/12)
   --------------------------------------------------------------------------
   Decisão do dono (seção 26 do PLANO-CAIXA-E-CONFIGURACOES.md): no produto, o botão "Promoção". Ligado, aparece o
   "Preço promocional", que só existe enquanto a promoção está ligada.
     • Produto de preço único: p.promo = true e p.precoPromo (maior que zero e menor que p.preco).
     • Produto por tamanho:    p.promo = true e t.precoPromo em cada tamanho com promoção. Tamanho sem precoPromo
                               continua com o preço normal. Sem nenhum tamanho com preço promocional, não salva.
   O preço promocional vale em todo lugar (cliente, garçom, Lançar pedido, Frente de caixa e impressão) e quem decide o
   preço cobrado é o servidor (src/regras.js, montarItem). Os adicionais continuam com o preço normal.

   Categoria "Promoções": automática. Não fica gravada no cardápio; é montada na hora de mostrar, sempre em primeiro,
   só quando há item em promoção. O id é reservado (ID_CATEGORIA): o painel nunca gera esse id (o id de uma categoria
   nova sai do nome sem "-") e o servidor recusa categoria gravada com ele.
   ========================================================================== */
(function (raiz) {
  const ID_CATEGORIA = "promocoes-auto";
  const NOME_CATEGORIA = "Promoções";
  const ICONE_CATEGORIA = "estrela";

  const centavos = (v) => Math.round(Number(v) * 100);
  const tamanhosDo = (p) => (Array.isArray(p?.tamanhos) ? p.tamanhos : []);
  /** Os que dá para pedir agora: tamanho em falta (esgotado, 23/12) fica de fora; todos em falta = a lista inteira */
  const disponiveis = (p) => { const tem = tamanhosDo(p).filter((t) => !t.esgotado); return tem.length ? tem : tamanhosDo(p); };
  /** Campo de preço promocional preenchido? (vazio, null e undefined = sem promoção naquele tamanho) */
  const preenchido = (v) => v !== undefined && v !== null && String(v).trim() !== "";
  /** O preço promocional vale: número maior que zero e menor que o normal (comparado em centavos) */
  const valido = (promo, normal) => Number.isFinite(Number(promo)) && centavos(promo) > 0 && centavos(promo) < centavos(normal);

  /** O tamanho do item: o escolhido, ou o único que existe (igual ao Fomito.tamanhoDo e ao montarItem) */
  function tamanhoDo(p, tam) {
    const lista = disponiveis(p);
    if (tam && typeof tam === "object") return tam;
    return tamanhosDo(p).find((t) => t.id === String(tam ?? "")) || (lista.length === 1 ? lista[0] : null);
  }

  /** Preço promocional de UMA unidade (no tamanho, quando o produto tem), ou null quando não está em promoção */
  function precoPromo(p, tam = null) {
    if (!p || p.promo !== true) return null;
    if (tamanhosDo(p).length) {
      const t = tamanhoDo(p, tam);
      return t && preenchido(t.precoPromo) && valido(t.precoPromo, t.preco) ? Number(t.precoPromo) : null;
    }
    return preenchido(p.precoPromo) && valido(p.precoPromo, p.preco) ? Number(p.precoPromo) : null;
  }

  /** Preço normal de UMA unidade (no tamanho) */
  function precoNormal(p, tam = null) {
    const t = tamanhoDo(p, tam);
    return Number(t ? t.preco : p?.preco) || 0;
  }

  /** O preço que vale agora: o promocional, quando ligado e válido; senão o normal */
  const preco = (p, tam = null) => precoPromo(p, tam) ?? precoNormal(p, tam);

  /** Está em promoção: ligada e com pelo menos um preço promocional válido (num tamanho que dá para pedir, quando tem tamanhos) */
  function emPromocao(p) {
    if (!p || p.promo !== true) return false;
    const lista = disponiveis(p);
    return lista.length ? lista.some((t) => precoPromo(p, t) !== null) : precoPromo(p) !== null;
  }

  const moeda = (v) => `R$ ${Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  /**
   * Confere a promoção do produto (painel e servidor). Devolve a mensagem do problema, ou null quando está certo.
   * Desligada: sempre certo (o preço promocional não é guardado).
   */
  function conferir(p) {
    if (!p || p.promo !== true) return null;
    const lista = tamanhosDo(p);
    if (lista.length) {
      for (const t of lista) {
        if (!preenchido(t.precoPromo)) continue;
        if (!Number.isFinite(Number(t.precoPromo)) || centavos(t.precoPromo) <= 0) return `Informe um preço promocional maior que zero para o tamanho ${t.nome}.`;
        if (centavos(t.precoPromo) >= centavos(t.preco)) return `O preço promocional do tamanho ${t.nome} precisa ser menor que o preço normal (${moeda(t.preco)}).`;
      }
      if (!lista.some((t) => preenchido(t.precoPromo))) return "Promoção ligada: informe o preço promocional de pelo menos um tamanho, ou desligue a promoção.";
      return null;
    }
    if (!preenchido(p.precoPromo)) return "Promoção ligada: informe o preço promocional, ou desligue a promoção.";
    if (!Number.isFinite(Number(p.precoPromo)) || centavos(p.precoPromo) <= 0) return "Informe um preço promocional maior que zero.";
    if (centavos(p.precoPromo) >= centavos(p.preco)) return `O preço promocional precisa ser menor que o preço normal (${moeda(p.preco)}).`;
    return null;
  }

  /** "Promoções", "promoção", "PROMOCOES" e "Promocão" são o nome reservado da categoria automática */
  const nomeReservado = (nome) => /^promoc(ao|oes)$/.test(String(nome || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, ""));

  const CATEGORIA = Object.freeze({ id: ID_CATEGORIA, nome: NOME_CATEGORIA, icone: ICONE_CATEGORIA, automatica: true });

  /**
   * As categorias para mostrar: a automática "Promoções" primeiro, quando algum dos produtos (os que a tela mostra)
   * está em promoção, e depois as do cardápio, na ordem delas. Uma categoria comum chamada "Promoções" (carga de 28/11)
   * continua como está, depois da automática.
   */
  const categorias = (lista, produtos) => ((produtos || []).some(emPromocao) ? [CATEGORIA, ...(lista || [])] : [...(lista || [])]);

  /**
   * Os produtos de uma categoria, na ordem do cardápio. Na automática: os que estão em promoção, na ordem das
   * categorias e, dentro de cada uma, na posição do produto (a mesma ordem em que aparecem no cardápio).
   */
  function produtosDaCategoria(cat, produtos, lista) {
    const todos = produtos || [];
    if (cat !== ID_CATEGORIA) return todos.filter((p) => p.cat === cat);
    const ordem = new Map((lista || []).map((c, i) => [c.id, i]));
    const posicao = new Map(todos.map((p, i) => [p, i]));
    const lugar = (p) => (ordem.has(p.cat) ? ordem.get(p.cat) : Infinity);
    return todos.filter(emPromocao).sort((a, b) => lugar(a) - lugar(b) || posicao.get(a) - posicao.get(b));
  }

  const api = { ID_CATEGORIA, NOME_CATEGORIA, CATEGORIA, precoPromo, precoNormal, preco, emPromocao, conferir, nomeReservado, categorias, produtosDaCategoria };
  if (typeof module === "object" && module.exports) module.exports = api;
  else { raiz.Fomito = raiz.Fomito || {}; raiz.Fomito.promocao = api; }
})(typeof window !== "undefined" ? window : globalThis);
