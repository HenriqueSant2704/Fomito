/* ==========================================================================
   FOMITO · EM QUAL CAIXA ENTRA UM RECEBIMENTO (um arquivo só para o servidor e as telas)
   --------------------------------------------------------------------------
   Quem monta os caixas é o restaurante (Caixa › Caixas e contas). Cada caixa diz
   o que RECEBE (dinheiro, cartão, Pix) e QUEM USA (as pessoas da equipe).

   Na hora de receber (garçom fechando a mesa, motoboy na porta do cliente, balcão,
   venda rápida, convênio), a pessoa escolhe o caixa entre os que estão ABERTOS e
   aceitam aquela forma. Já vem marcado:
     1. o caixa dela (ela está em "quem usa");
     2. senão, um caixa sem dono (de todo mundo);
     3. senão, o primeiro da lista.
   Ex.: a maquininha do motoboy descarregou e ele passou na do garçom: ele troca
   para o caixa do garçom e o cartão entra lá, sem deixar diferença em nenhum dos dois.

   O servidor (src/caixa/ponte.js) usa esta MESMA regra quando o caixa não vem
   escolhido (ex.: tela antiga aberta no celular).
   ========================================================================== */
(function (raiz) {
  /** crédito e débito são "cartão"; vale e app ficam de fora (não são recebimento da loja) */
  const grupo = (forma) => (forma === "pix" ? "pix" : forma === "credito" || forma === "debito" ? "cartao" : forma === "dinheiro" ? "dinheiro" : null);
  const NOMES = { dinheiro: "dinheiro", cartao: "cartão", pix: "Pix" };

  const mesmoNome = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
  const ehDe = (k, pessoa) => !!pessoa && (k.usuarios || []).some((u) => mesmoNome(u, pessoa));

  /** Os caixas (da lista dos que podem receber agora) que aceitam a forma, o da pessoa primeiro */
  function opcoes(lista, forma, pessoa) {
    const g = grupo(forma);
    if (!g) return [];
    const aceita = (lista || []).filter((k) => (k.recebe || []).includes(g));
    const peso = (k) => (ehDe(k, pessoa) ? 0 : !(k.usuarios || []).length ? 1 : 2);
    return aceita.map((k, i) => [k, i]).sort((a, b) => peso(a[0]) - peso(b[0]) || a[1] - b[1]).map(([k]) => k);
  }

  /** O caixa que já vem marcado (ou null: nenhum caixa aberto recebe essa forma) */
  const padrao = (lista, forma, pessoa) => opcoes(lista, forma, pessoa)[0] || null;

  const api = { grupo, NOMES, opcoes, padrao, ehDe };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else { raiz.Fomito = raiz.Fomito || {}; raiz.Fomito.caixasReceber = api; }
})(typeof window !== "undefined" ? window : globalThis);
