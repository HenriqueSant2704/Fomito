/* ==========================================================================
   FOMITO · AVALIAÇÕES (ajuste 74)
   --------------------------------------------------------------------------
   Estrelas e comentários dos pedidos, usados pelo cardápio do cliente e
   pelo painel:
     • Fomito.estrelas(nota)     → 5 estrelas (aceita média, ex.: 4,6 pinta 4 e 60% da 5ª)
     • Fomito.notaTexto(nota)    → "4,8"
     • Fomito.NOMES_NOTA[n]      → "Excelente", "Muito bom"...
     • Fomito.avaliacoes.resumo  → médias da loja e de cada produto (GET /avaliacoes/resumo)
   ========================================================================== */

window.Fomito = window.Fomito || {};

(() => {
  const ESTRELA = "M12 2.8l2.84 5.75 6.35.92-4.6 4.48 1.09 6.32L12 17.29l-5.68 2.98 1.09-6.32-4.6-4.48 6.35-.92z";
  let sequencia = 0;

  /** 5 estrelas pintadas até a nota (com meia estrela, um terço... para as médias) */
  Fomito.estrelas = (nota, { classe = "" } = {}) => {
    const n = Math.max(0, Math.min(5, Number(nota) || 0));
    return `<span class="estrelas ${classe}" role="img" aria-label="${Fomito.notaTexto(n)} de 5 estrelas">${[0, 1, 2, 3, 4].map((i) => {
      const parte = Math.max(0, Math.min(1, n - i));
      const id = `est${++sequencia}`;
      return `<svg viewBox="0 0 24 24" aria-hidden="true"><defs><clipPath id="${id}"><rect x="0" y="0" width="${(parte * 24).toFixed(1)}" height="24"/></clipPath></defs><path class="estrelas__vazia" d="${ESTRELA}"/><path class="estrelas__cheia" d="${ESTRELA}" clip-path="url(#${id})"/></svg>`;
    }).join("")}</span>`;
  };
  Fomito.notaTexto = (n) => (Number(n) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  Fomito.NOMES_NOTA = ["", "Ruim", "Regular", "Bom", "Muito bom", "Excelente"];
  /** "12 avaliações" / "1 avaliação" */
  Fomito.qtdAvaliacoes = (n) => `${n} ${n === 1 ? "avaliação" : "avaliações"}`;

  /* Médias da loja e dos produtos: baixa ao abrir e a cada 2 minutos (muda pouco) */
  const avaliacoes = { resumo: { loja: { media: 0, total: 0, dist: [0, 0, 0, 0, 0] }, produtos: {} } };
  avaliacoes.carregar = async () => {
    try {
      avaliacoes.resumo = await Fomito.api("GET", "/avaliacoes/resumo");
      document.dispatchEvent(new CustomEvent("fomito:avaliacoes"));
    } catch { /* sem internet: fica o que já tinha */ }
  };
  avaliacoes.doProduto = (id) => avaliacoes.resumo.produtos?.[id] || null;
  avaliacoes.comentarios = (produto) => Fomito.api("GET", `/avaliacoes/comentarios${produto ? `?produto=${produto}` : ""}`);
  /** "há 3 dias", "hoje", "ontem" */
  avaliacoes.quando = (ts) => {
    const dias = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(ts).setHours(0, 0, 0, 0)) / 86400000);
    if (dias <= 0) return "hoje";
    if (dias === 1) return "ontem";
    if (dias < 30) return `há ${dias} dias`;
    const meses = Math.round(dias / 30);
    return meses < 12 ? `há ${meses} ${meses === 1 ? "mês" : "meses"}` : new Date(ts).toLocaleDateString("pt-BR", { month: "short", year: "numeric" });
  };
  Fomito.avaliacoes = avaliacoes;
})();
