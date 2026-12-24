/* Caixa de escolha própria do controle (17/12): troca a caixa padrão do navegador (<select class="campo">)
   por uma no visual do sistema. O <select> de verdade continua na página, escondido: o resto do sistema
   lê e muda ele como sempre, e esta caixa só mostra e escolhe.
   - Liga sozinha em todo <select class="campo"> que aparecer (telas e janelas).
   - Opção com data-cor mostra um quadradinho da cor.
   - Opção com data-info mostra esse texto à direita, mais apagado (ex.: "já tem fatura · Paga").
   - Teclado: setas, Home/End, Enter/Espaço escolhem, Esc fecha, letra pula para a opção que começa com ela. */
(function () {
  const CHEVRON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';
  const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let seq = 0, aberta = null;

  function enfeitar(sel) {
    if (sel.dataset.escolha) return;
    sel.dataset.escolha = '1';
    const id = 'esc' + (++seq);
    const caixa = document.createElement('div');
    caixa.className = 'escolha';
    caixa.innerHTML = `<button type="button" class="escolha__btn" aria-haspopup="listbox" aria-expanded="false" aria-controls="${id}"><i class="escolha__cor"></i><span class="escolha__txt"></span><span class="escolha__info"></span>${CHEVRON}</button>
      <div class="escolha__lista" id="${id}" role="listbox" tabindex="-1" hidden></div>`;
    sel.after(caixa);
    sel.classList.add('escolha__nativo');
    sel.tabIndex = -1;
    sel.setAttribute('aria-hidden', 'true');
    const btn = caixa.querySelector('.escolha__btn'), lista = caixa.querySelector('.escolha__lista');
    /* o <label for="..."> passa a apontar para o botão novo */
    if (sel.id) { const lb = document.querySelector(`label[for="${sel.id}"]`); if (lb) { btn.id = sel.id + '__btn'; lb.htmlFor = btn.id; } }
    let foco = -1;

    const opcoes = () => [...sel.options];
    function mostrar() {
      const o = sel.options[sel.selectedIndex];
      caixa.querySelector('.escolha__txt').textContent = o ? o.textContent : 'Escolha';
      caixa.querySelector('.escolha__info').textContent = o?.dataset.info || '';
      const cor = caixa.querySelector('.escolha__btn .escolha__cor'); if (o?.dataset.cor) cor.style.background = o.dataset.cor; else cor.removeAttribute('style');
      btn.disabled = sel.disabled;
    }
    function montar() {
      lista.innerHTML = opcoes().map((o, i) => `<div class="escolha__op${o.disabled ? ' off' : ''}${i === sel.selectedIndex ? ' sel' : ''}" role="option" id="${id}-${i}" data-i="${i}" aria-selected="${i === sel.selectedIndex}"${o.disabled ? ' aria-disabled="true"' : ''}>
        <span class="escolha__ok">${i === sel.selectedIndex ? CHECK : ''}</span>${o.dataset.cor ? `<i class="escolha__cor" style="background:${esc(o.dataset.cor)}"></i>` : ''}<span class="escolha__nome">${esc(o.textContent)}</span>${o.dataset.info ? `<span class="escolha__tag">${esc(o.dataset.info)}</span>` : ''}</div>`).join('');
    }
    function marcar(i) {
      foco = i;
      lista.querySelectorAll('.escolha__op').forEach((el) => el.classList.toggle('foco', +el.dataset.i === i));
      const el = lista.querySelector(`[data-i="${i}"]`);
      if (el) { lista.setAttribute('aria-activedescendant', el.id); el.scrollIntoView({ block: 'nearest' }); }
    }
    function mover(de, passo) {
      const os = opcoes(); let i = de;
      for (let n = 0; n < os.length; n++) { i += passo; if (i < 0 || i >= os.length) return; if (!os[i].disabled) { marcar(i); return; } }
    }
    function abrir() {
      if (aberta && aberta !== fechar) aberta();
      montar();
      lista.hidden = false; caixa.classList.add('on'); btn.setAttribute('aria-expanded', 'true');
      /* abre para cima quando não cabe embaixo */
      const r = btn.getBoundingClientRect(), alto = Math.min(lista.scrollHeight, 320);
      caixa.classList.toggle('cima', window.innerHeight - r.bottom < alto + 16 && r.top > alto + 16);
      marcar(sel.selectedIndex >= 0 ? sel.selectedIndex : 0);
      lista.focus({ preventScroll: true });
      aberta = fechar;
    }
    function fechar(volta) {
      if (lista.hidden) return;
      lista.hidden = true; caixa.classList.remove('on', 'cima'); btn.setAttribute('aria-expanded', 'false');
      if (aberta === fechar) aberta = null;
      if (volta) btn.focus();
    }
    function escolher(i) {
      const o = sel.options[i]; if (!o || o.disabled) return;
      const mudou = sel.selectedIndex !== i;
      sel.selectedIndex = i; mostrar(); fechar(true);
      if (mudou) { sel.dispatchEvent(new Event('input', { bubbles: true })); sel.dispatchEvent(new Event('change', { bubbles: true })); }
    }

    btn.addEventListener('click', () => (lista.hidden ? abrir() : fechar(true)));
    btn.addEventListener('keydown', (e) => {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); abrir(); }
    });
    lista.addEventListener('mousedown', (e) => e.preventDefault()); // não tira o foco da lista ao clicar
    lista.addEventListener('click', (e) => { const el = e.target.closest('.escolha__op'); if (el) escolher(+el.dataset.i); });
    lista.addEventListener('mousemove', (e) => { const el = e.target.closest('.escolha__op:not(.off)'); if (el && +el.dataset.i !== foco) marcar(+el.dataset.i); });
    let busca = '', buscaT;
    lista.addEventListener('keydown', (e) => {
      const os = opcoes();
      if (e.key === 'ArrowDown') { e.preventDefault(); mover(foco, 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); mover(foco, -1); }
      else if (e.key === 'Home') { e.preventDefault(); mover(-1, 1); }
      else if (e.key === 'End') { e.preventDefault(); mover(os.length, -1); }
      else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); escolher(foco); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); fechar(true); }
      else if (e.key === 'Tab') fechar(false);
      else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
        clearTimeout(buscaT); busca += e.key.toLowerCase(); buscaT = setTimeout(() => (busca = ''), 700);
        const i = os.findIndex((o) => !o.disabled && o.textContent.toLowerCase().startsWith(busca));
        if (i >= 0) marcar(i);
      }
    });
    lista.addEventListener('blur', () => setTimeout(() => { if (!caixa.contains(document.activeElement)) fechar(false); }, 0));
    /* o sistema mudou as opções ou o valor do <select>: atualiza o que aparece */
    sel.addEventListener('change', mostrar);
    new MutationObserver(() => { mostrar(); if (!lista.hidden) montar(); }).observe(sel, { childList: true, subtree: true, attributes: true, characterData: true });
    mostrar();
  }

  const procurar = (raiz) => { if (raiz.matches?.('select.campo')) enfeitar(raiz); raiz.querySelectorAll?.('select.campo').forEach(enfeitar); };
  document.addEventListener('mousedown', (e) => { if (aberta && !e.target.closest('.escolha.on')) aberta(false); });
  window.addEventListener('resize', () => aberta && aberta(false));
  new MutationObserver((ms) => ms.forEach((m) => m.addedNodes.forEach((n) => n.nodeType === 1 && procurar(n)))).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', () => procurar(document));
  /* quem quiser trocar o valor por código e atualizar na hora pode chamar Escolha.atualizar(select) */
  window.Escolha = { atualizar: (sel) => sel.dispatchEvent(new Event('change', { bubbles: false })) };
})();
