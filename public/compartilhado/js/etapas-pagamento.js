/* ==========================================================================
   FOMITO · JANELA DE PAGAMENTO POR ETAPAS (Miguel, 18/12)
   --------------------------------------------------------------------------
   A janela de receber juntou opções demais (cobrar outro valor, receber em
   partes, pagar só uma parte, dividir, separar por pessoa) e ficou confusa.
   Agora ela vai por etapas, iguais em todas as telas:
     1. Valor          quanto cobrar (com "Cobrar outro valor" ali mesmo)
     2. Como vai pagar uma forma só, em mais de uma forma, só uma parte agora
                       (no pago antes) e, na mesa, dividir ou separar por pessoa
     3. Pagamento      a forma, o caixa e o dinheiro com troco
   Etapa sem nada para escolher não aparece (ex.: o motoboy não muda o valor,
   então começa em "Como vai pagar"; o convênio vai direto ao pagamento).

   Aqui fica só o desenho comum (a barra das etapas e os botões grandes da
   etapa 2); cada janela continua com a sua conta e os seus campos.
     Fomito.etapasPag.barra([{ id, nome, resumo }], atual) → barra no topo
       (as etapas já feitas mostram o resumo e voltam ao tocar: data-etapa-ir)
     Fomito.etapasPag.escolhas([{ id, icone, titulo, texto }]) → botões grandes
       (data-modo-pag="id")
     Fomito.etapasPag.voltar(texto) → link "Voltar" (data-etapa-voltar)
   ========================================================================== */
(function (raiz) {
  const esc = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const icone = (nome, classe) => (raiz.Fomito.icone ? raiz.Fomito.icone(nome, classe) : "");

  /** A barra das etapas: 1 Valor (feito: "R$ 117,00") › 2 Como vai pagar › 3 Pagamento */
  function barra(etapas, atual) {
    if (etapas.length < 2) return "";
    const i = Math.max(0, etapas.findIndex((x) => x.id === atual));
    return `<ol class="passos-pag" aria-label="Etapas do pagamento">${etapas.map((x, n) => {
      const estado = n < i ? "passos-pag__item--feita" : n === i ? "passos-pag__item--atual" : "";
      const miolo = `<span class="passos-pag__num">${n < i ? icone("check", "ic--sm") : n + 1}</span>
        <span class="passos-pag__txt"><span class="passos-pag__nome">${esc(x.nome)}</span>${n < i && x.resumo ? `<span class="passos-pag__resumo">${esc(x.resumo)}</span>` : ""}</span>`;
      return `<li class="passos-pag__item ${estado}" ${n === i ? 'aria-current="step"' : ""}>${n < i
        ? `<button type="button" class="passos-pag__botao" data-etapa-ir="${x.id}" title="Voltar para esta etapa">${miolo}</button>`
        : `<span class="passos-pag__botao">${miolo}</span>`}</li>`;
    }).join("")}</ol>`;
  }

  /** Os botões grandes da etapa "Como vai pagar" */
  function escolhas(opcoes) {
    return `<div class="modos-pag">${opcoes.map((o) => `
      <button type="button" class="opcao modo-pag" data-modo-pag="${o.id}">
        <span class="opcao__icone">${icone(o.icone, "ic--sm")}</span>
        <span class="modo-pag__txt"><span class="opcao__titulo">${esc(o.titulo)}</span>${o.texto ? `<span class="pequeno suave">${esc(o.texto)}</span>` : ""}</span>
        ${icone("seta", "ic--sm modo-pag__seta")}
      </button>`).join("")}</div>`;
  }

  /** Link para voltar uma etapa */
  const voltar = (texto = "Voltar") => `<button type="button" class="link pequeno etapa-voltar" data-etapa-voltar>${icone("voltar", "ic--sm")} ${esc(texto)}</button>`;

  raiz.Fomito = raiz.Fomito || {};
  raiz.Fomito.etapasPag = { barra, escolhas, voltar };
})(typeof window !== "undefined" ? window : globalThis);
