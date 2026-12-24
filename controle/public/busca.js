/* Busca rápida (Ctrl K, ou o botão Buscar no topo): acha cliente, tela ou ação e abre com o teclado.
   Cada resultado usa os mesmos atributos dos botões das telas (data-ir, data-glancar), então o clique já sabe o que fazer. */
window.buscaRapida = (C) => {
  const { esc, svg, marca, sisDe, abrir, fechar } = C;
  const limpo = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  let foco = 0;
  const ACOES = [
    ['Novo cliente', 'Restaurante, clube ou outro', 'mais', 'data-ir="novo"'], ['Lançar ganho', 'Implantação, venda avulsa', 'subiu', 'data-glancar="ganho"'],
    ['Lançar gasto', 'Servidor, domínio, internet', 'desceu', 'data-glancar="gasto"'], ['Lançar investimento', 'Equipamento, divulgação', 'broto', 'data-glancar="investimento"'],
    ['Lançar mensalidade à mão', 'Fatura de um cliente', 'doc', 'data-glancar="fatura"'],
    ['Cobrança', 'Quadro do mês', 'comp', 'data-ir="cobranca"'], ['Comprovantes', 'Conferir pagamentos', 'comp', 'data-ir="comprovantes"'], ['Lembretes', 'Avisar quem atrasou', 'conversa', 'data-ir="lembretes"'],
    ['Dinheiro', 'Ganhos, gastos e investimentos', 'dinheiro', 'data-ir="gastos"'], ['Sistemas', 'O que a neorq vende', 'sistemas', 'data-ir="sistemas"'], ['Regras da cobrança', 'Vencimento, Pix e lembretes', 'regras', 'data-ir="ajustes"'],
  ];
  function resultados(t) {
    const q = limpo(t).trim(), bate = (...x) => q.split(/\s+/).every((p) => limpo(x.join(' ')).includes(p));
    const cl = C.dados().restaurantes.filter((r) => bate(r.nome, r.cidade, r.responsavel, sisDe(r).nome)).slice(0, q ? 7 : 4)
      .map((r) => ({ ic: marca(sisDe(r)), t: r.nome, s: [sisDe(r).nome, r.cidade, r.ativo ? '' : 'cancelado'].filter(Boolean).join(', '), at: `data-ir="r-${r.id}"` }));
    const ac = ACOES.filter(([n, s]) => bate(n, s)).slice(0, q ? 6 : 5).map(([n, s, i, at]) => ({ ic: `<span class="ico roxo">${svg(i)}</span>`, t: n, s, at }));
    return q ? [...cl, ...ac] : [...ac, ...cl];
  }
  function lista() {
    const l = resultados(document.querySelector('#bRapida').value); foco = Math.max(0, Math.min(foco, l.length - 1));
    document.querySelector('#bLista').innerHTML = l.map((x, i) => `<button class="rapida__i${i === foco ? ' foco' : ''}" id="bi${i}" role="option" aria-selected="${i === foco}" tabindex="-1" ${x.at}>${x.ic}<span><b>${esc(x.t)}</b><small>${esc(x.s)}</small></span></button>`).join('') || '<p class="vazio">Nada com esse nome.</p>';
    document.querySelector('#bRapida').setAttribute('aria-activedescendant', l.length ? 'bi' + foco : '');
  }
  function mostrar() {
    foco = 0;
    abrir(`<div class="rapida__c">${svg('busca')}<input id="bRapida" type="text" autocomplete="off" placeholder="Cliente, tela ou ação" aria-label="Buscar" role="combobox" aria-expanded="true" aria-controls="bLista"><button class="fechar" aria-label="Fechar">${svg('x')}</button></div><div id="bLista" class="rapida__l" role="listbox"></div>`);
    document.querySelector('#janela').classList.add('rapida'); lista();
  }
  document.addEventListener('input', (e) => { if (e.target.id === 'bRapida') { foco = 0; lista(); } });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && C.dados()) { e.preventDefault(); if (document.querySelector('#bRapida')) fechar(); else mostrar(); return; }
    if (e.target.id !== 'bRapida') return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); foco += e.key === 'ArrowDown' ? 1 : -1; lista(); document.querySelector('.rapida__i.foco')?.scrollIntoView({ block: 'nearest' }); }
    if (e.key === 'Enter') { e.preventDefault(); document.querySelector('.rapida__i.foco')?.click(); }
  });
  document.addEventListener('click', (e) => { if (e.target.closest('[data-buscar]') && C.dados()) mostrar(); else if (e.target.closest('.rapida__i')?.dataset.ir && document.querySelector('#bRapida')) fechar(); });
};
