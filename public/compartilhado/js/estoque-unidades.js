/* ==========================================================================
   FOMITO · UNIDADES DO ESTOQUE (um arquivo só para o servidor e as telas)
   --------------------------------------------------------------------------
   Todo item do estoque é contado numa unidade só, a mesma da ficha técnica:
     g  → gramas (carne, queijo, batata)        mostra "1,2 kg" a partir de 1.000 g
     ml → mililitros (molho, óleo, leite)       mostra "2 L" a partir de 1.000 ml
     un → unidades (pão, hambúrguer pronto, lata de refri)

   A COMPRA pode vir em outra unidade e é convertida aqui:
     kg → 1.000 g · L → 1.000 ml · dúzia → 12 un
     caixa/pacote/fardo → quanto vem dentro (o "fator", ex.: caixa com 12 latas)
   ========================================================================== */
(function (raiz) {
  const UNIDADES = {
    g: { nome: "gramas", curto: "g" },
    ml: { nome: "mililitros", curto: "ml" },
    un: { nome: "unidades", curto: "un" },
  };

  /* Unidades em que dá para lançar a compra de um item. fator null = pergunta quanto vem dentro. */
  const DE_COMPRA = {
    g: [["kg", "kg", 1000], ["g", "g", 1], ["pct", "pacote", null], ["cx", "caixa", null]],
    ml: [["L", "litro", 1000], ["ml", "ml", 1], ["pct", "pacote", null], ["cx", "caixa", null]],
    un: [["un", "unidade", 1], ["dz", "dúzia", 12], ["cx", "caixa", null], ["pct", "pacote", null], ["fd", "fardo", null]],
  };

  /** Quantas g/ml/un entram por unidade de compra (ou null se precisa do fator). */
  function fatorDe(unidadeItem, unidadeCompra, fator) {
    const op = (DE_COMPRA[unidadeItem] || []).find((u) => u[0] === unidadeCompra);
    if (!op) return null;
    if (op[2]) return op[2];
    const f = Number(fator);
    return f > 0 ? f : null;
  }

  const arred3 = (n) => Math.round((Number(n) || 0) * 1000) / 1000;
  const numeroBR = (n, casas = 3) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: casas });

  /** 1250 g → "1,25 kg" · 300 g → "300 g" · 2 un → "2 un" */
  function formatar(qtd, unidade) {
    const q = arred3(qtd);
    if (unidade === "g" && Math.abs(q) >= 1000) return `${numeroBR(q / 1000)} kg`;
    if (unidade === "ml" && Math.abs(q) >= 1000) return `${numeroBR(q / 1000)} L`;
    return `${numeroBR(q)} ${UNIDADES[unidade]?.curto || unidade}`;
  }

  /** Situação do item para os avisos: acabou (zerou), baixo (no mínimo ou abaixo) ou ok */
  function situacao(item) {
    const atual = Number(item.atual) || 0;
    const minimo = Number(item.minimo) || 0;
    /* Cadastrado e nunca entrou nada (ainda sem compra): não é "acabou", não avisa */
    if (atual <= 0) return item.movimentou === false ? "novo" : "acabou";
    if (minimo > 0 && atual <= minimo) return "baixo";
    return "ok";
  }

  /** Custo por g/ml/un de uma compra: valor unitário da compra ÷ quanto vem em cada unidade */
  const custoBase = (valorUnit, fator) => (fator > 0 ? (Number(valorUnit) || 0) / fator : 0);

  const api = { UNIDADES, DE_COMPRA, fatorDe, formatar, situacao, custoBase, arred3 };
  if (typeof module === "object" && module.exports) module.exports = api;
  else { raiz.Fomito = raiz.Fomito || {}; raiz.Fomito.unidades = api; }
})(typeof window !== "undefined" ? window : globalThis);
