/* ==========================================================================
   FOMITO · O FOCO VOLTA PARA QUEM ABRIU A JANELA (07/12/2026, revisão final de telas)
   --------------------------------------------------------------------------
   Toda janela do sistema é uma ".sobreposicao" posta direto no <body> (Lançar pedido,
   Receber, perfil e pessoa da Equipe, os diálogos...). Não há uma função comum de
   abrir e fechar, então a regra vale para todas pelo próprio <body>:
     - ao abrir, guarda o último botão ou campo usado FORA dela (quem abriu);
     - ao fechar, se o foco ficou perdido (no <body>), devolve o foco a ele.
   Se a tela foi redesenhada e o botão de antes sumiu, procura o mesmo botão de novo
   (pelo id ou pelo primeiro atributo data-*). Nada muda para quem escreve as telas.
   ========================================================================== */
(() => {
  if (window.__fomitoFoco) return;
  window.__fomitoFoco = true;
  const FOCAVEL = 'button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"]), [role="button"]';
  const recentes = [];
  const guardar = (el) => {
    if (!el || el === document.body || el === document.documentElement || !el.isConnected) return;
    const i = recentes.indexOf(el);
    if (i >= 0) recentes.splice(i, 1);
    recentes.push(el);
    if (recentes.length > 10) recentes.shift();
  };
  document.addEventListener("focusin", (e) => guardar(e.target), true);
  /* No Safari o clique não põe o foco no botão: guarda o botão tocado também */
  document.addEventListener("pointerdown", (e) => guardar(e.target.closest?.(FOCAVEL)), true);

  const seletor = (el) => {
    const css = window.CSS?.escape || ((s) => String(s).replace(/["\\]/g, "\\$&"));
    if (el.id) return `#${css(el.id)}`;
    const a = [...el.attributes].find((x) => x.name.startsWith("data-") && x.name !== "data-fechar");
    return a ? `${el.tagName.toLowerCase()}[${a.name}${a.value ? `="${css(a.value)}"` : ""}]` : null;
  };
  const visivel = (el) => el.isConnected && !el.disabled && el.getClientRects().length > 0;
  /* No celular, focar um campo de texto abre o teclado: aí não devolve */
  const abreTeclado = (el) => el.matches("input:not([type=checkbox]):not([type=radio]):not([type=button]), textarea, select") && matchMedia("(pointer: coarse)").matches;

  const origem = new WeakMap();
  function devolver({ el, sel }) {
    const ativo = document.activeElement;
    if (ativo && ativo !== document.body && ativo.isConnected) return; // o foco já está em algum lugar: não mexe
    if (document.querySelector(".sobreposicao")) return; // outra janela abriu em seguida: o botão de trás está coberto
    let alvo = visivel(el) ? el : null;
    if (!alvo && sel) {
      try { alvo = [...document.querySelectorAll(sel)].filter(visivel).pop() || null; } catch { alvo = null; }
    }
    if (!alvo || abreTeclado(alvo)) return;
    try { alvo.focus({ preventScroll: true }); } catch { /* elemento que não aceita foco */ }
  }

  const olhar = () => new MutationObserver((mudancas) => {
    for (const m of mudancas) {
      m.addedNodes.forEach((n) => {
        if (n.nodeType !== 1 || !n.classList.contains("sobreposicao")) return;
        const el = [...recentes].reverse().find((x) => x.isConnected && !n.contains(x));
        if (el) origem.set(n, { el, sel: seletor(el) });
      });
      m.removedNodes.forEach((n) => {
        const o = n.nodeType === 1 && origem.get(n);
        /* Depois do redesenho que costuma vir junto com o fechar */
        if (o) setTimeout(() => devolver(o), 0);
      });
    }
  }).observe(document.body, { childList: true });
  if (document.body) olhar(); else document.addEventListener("DOMContentLoaded", olhar);
})();
