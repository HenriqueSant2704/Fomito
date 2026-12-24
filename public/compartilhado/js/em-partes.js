/* ==========================================================================
   FOMITO · RECEBER EM PARTES (Miguel, 17/12)
   --------------------------------------------------------------------------
   O cliente paga a mesma conta em mais de uma forma, ex.: pedido de R$ 117,00 com
   R$ 17,00 no Pix e R$ 100,00 em dinheiro. Na janela de receber (painel: "Cliente
   retirou"; motoboy: "Finalizar entrega"), o botão "Receber em partes" troca a
   janela para este modo: a pessoa escolhe a forma, digita o valor dela e toca
   "Adicionar"; a próxima forma já vem com o que falta. No dinheiro, o valor
   recebido pode passar do que falta (o resto é troco). Quando o que falta chega a
   zero, o botão confirma e o servidor lança UM lançamento por forma no caixa
   (o mesmo caminho da Frente de caixa: pagamentos [{ forma, valor, recebido, caixa }]).

   Aqui fica só a conta e o desenho da lista das partes; cada janela continua com
   os seus botões de forma, de caixa e o campo do dinheiro (r.forma, r.recebido,
   r.caixa = a parte que está sendo digitada).
   ========================================================================== */
(function (raiz) {
  const arred = (n) => Math.round(n * 100) / 100;
  const num = (t) => raiz.Fomito.valor(t);
  const moeda = (v) => raiz.Fomito.moeda(v);
  const esc = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const nomeForma = (f) => (raiz.Fomito.nomeForma ? raiz.Fomito.nomeForma(f) : f);

  /** Começa o modo: alvo = o valor a receber (já com o desconto ou acréscimo), ajuste = o que vai junto para o servidor */
  const novo = (alvo, ajuste = null) => ({ alvo: arred(alvo), ajuste, partes: [], valor: "" });
  const pago = (st) => arred(st.partes.reduce((s, x) => s + x.valor, 0));
  const falta = (st) => arred(st.alvo - pago(st));
  const coberto = (st) => falta(st) < 0.005;

  /** Valor da parte que está sendo digitada: dinheiro = o recebido até o que falta; as outras = o digitado (vazio = o que falta) */
  function daForma(st, r) {
    if (!r.forma || coberto(st)) return 0;
    if (r.forma === "dinheiro") return String(r.recebido || "").trim() ? arred(Math.min(num(r.recebido), falta(st))) : 0;
    /* semPadrao (só uma parte agora, 18/12): campo vazio não vale "o que falta"; a pessoa digita quanto o cliente pagou */
    return String(st.valor).trim() === "" ? (st.semPadrao ? 0 : falta(st)) : arred(num(st.valor));
  }
  /** Troco da parte em dinheiro (o que passou do que falta) */
  const troco = (st, r) => (r.forma === "dinheiro" && String(r.recebido || "").trim() ? arred(Math.max(0, num(r.recebido) - falta(st))) : 0);
  /** A parte digitada fecha a conta? */
  const fecha = (st, r) => coberto(st) || (daForma(st, r) > 0 && falta(st) - daForma(st, r) < 0.005);

  /** O problema da parte digitada (null: pode adicionar ou confirmar). CR = Fomito.caixasReceber, pessoa = quem recebe. */
  function problema(st, r, CR, pessoa) {
    if (coberto(st)) return null;
    if (!r.forma) return st.partes.length ? `Falta receber ${moeda(falta(st))}. Escolha a forma de pagamento.` : "Escolha a forma de pagamento.";
    const cx = CR ? CR.problema(r.forma, r.caixa, pessoa) : null;
    if (cx) return cx;
    if (r.forma === "dinheiro") {
      if (!String(r.recebido || "").trim() || !(num(r.recebido) > 0)) return "Informe o valor recebido em dinheiro.";
      return null;
    }
    const v = daForma(st, r);
    if (!(v > 0)) return "Informe o valor desta forma de pagamento.";
    if (v > falta(st) + 0.005) return `O valor passa do que falta receber (${moeda(falta(st))}).`;
    return null;
  }

  /** Guarda a parte digitada na lista e limpa os campos para a próxima (devolve a parte) */
  function adicionar(st, r, nomeCaixa) {
    const p = { forma: r.forma, valor: daForma(st, r), caixa: r.caixa ?? null, caixaNome: nomeCaixa || "" };
    if (r.forma === "dinheiro") Object.assign(p, { recebido: arred(num(r.recebido)), troco: troco(st, r) });
    st.partes.push(p);
    st.valor = "";
    r.forma = "";
    r.recebido = "";
    return p;
  }

  /** O que vai para o servidor */
  const paraEnviar = (st) => st.partes.map((x) => ({ forma: x.forma, valor: x.valor, caixa: x.caixa, ...(x.forma === "dinheiro" ? { recebido: x.recebido } : {}) }));
  const trocoTotal = (st) => arred(st.partes.reduce((s, x) => s + (x.troco || 0), 0));

  /** Texto do botão: "Adicionar R$ 17,00 e continuar" ou o de confirmar */
  function rotulo(st, r, confirmar) {
    if (coberto(st) || fecha(st, r)) return confirmar;
    const v = daForma(st, r);
    return v > 0 ? `Adicionar ${moeda(v)} e continuar` : "Adicionar esta parte";
  }

  /** A lista das partes já adicionadas e o "Falta receber" (titulo e sair: os textos do topo; sair vazio tira o link;
      rotuloFalta: "Falta informar" ao corrigir um pagamento que já foi recebido) */
  function html(st, { titulo = "Receber em partes", sair = "Voltar para uma forma só", rotuloFalta = "Falta receber" } = {}) {
    const linhas = st.partes.map((x, i) => `
      <div class="partes-pag__linha">
        <span class="pilha gap-0 min-0"><span><b>${esc(nomeForma(x.forma))}</b>${x.caixaNome ? ` <span class="pequeno fraco">· ${esc(x.caixaNome)}</span>` : ""}</span>${x.forma === "dinheiro" ? `<span class="pequeno suave">recebido ${moeda(x.recebido)}${x.troco ? ` · troco ${moeda(x.troco)}` : ""}</span>` : ""}</span>
        <span class="linha gap-10"><b class="num">${moeda(x.valor)}</b><button type="button" class="link" data-parte-remover="${i}">Remover</button></span>
      </div>`).join("");
    return `
      <div class="partes-pag">
        <div class="partes-pag__topo"><span class="forte">${esc(titulo)}</span>${sair ? `<button type="button" class="link pequeno" data-partes-sair>${esc(sair)}</button>` : ""}</div>
        ${linhas}
        ${coberto(st)
          ? `<div class="partes-pag__falta partes-pag__falta--ok"><span>Valor coberto</span><strong class="num">${moeda(st.alvo)}</strong></div>`
          : `<div class="partes-pag__falta"><span>${esc(rotuloFalta)}</span><strong class="num">${moeda(falta(st))}</strong></div>`}
      </div>`;
  }
  /** Campo "Valor nesta forma" (Pix, cartão...): vazio = o que falta */
  function campoValor(st, r, { rotulo = "", ajuda = "Ex.: o cliente paga R$ 17,00 no Pix e o resto em dinheiro: digite 17,00 aqui e toque em Adicionar." } = {}) {
    if (!r.forma || r.forma === "dinheiro" || coberto(st)) return "";
    const ph = st.semPadrao ? "0,00" : moeda(falta(st)).replace(/^R\$\s?/, "");
    return `<div class="campo"><label for="valorParte">${esc(rotulo || `Valor no ${nomeForma(r.forma)}`)}</label>
      ${raiz.Fomito.campoMoeda ? raiz.Fomito.campoMoeda(`<input class="input num" id="valorParte" inputmode="decimal" placeholder="${ph}" value="${esc(st.valor)}">`) : `<input class="input num" id="valorParte" inputmode="decimal" value="${esc(st.valor)}">`}
      ${ajuda ? `<span class="pequeno fraco">${esc(ajuda)}</span>` : ""}</div>`;
  }
  /** O troco da parte em dinheiro (aparece quando o recebido passa do que falta) */
  function blocoDinheiro(st, r, { resto = "a próxima forma" } = {}) {
    if (r.forma !== "dinheiro" || coberto(st)) return "";
    if (!String(r.recebido || "").trim()) return `<div class="troco-caixa aviso-campo"><span>Digite quanto o cliente entregou em dinheiro. Se for só uma parte, o resto fica para ${esc(resto)}.</span></div>`;
    const t = troco(st, r);
    const v = daForma(st, r);
    return t > 0
      ? `<div class="troco-caixa"><span>Troco a devolver</span><strong class="num">${moeda(t)}</strong></div>`
      : `<div class="troco-caixa aviso-campo"><span>${moeda(v)} em dinheiro${falta(st) - v > 0.005 ? ` · ainda faltam ${moeda(falta(st) - v)}` : ""}</span></div>`;
  }

  const emPartes = { novo, pago, falta, coberto, daForma, troco, fecha, problema, adicionar, paraEnviar, trocoTotal, rotulo, html, campoValor, blocoDinheiro };
  raiz.Fomito = raiz.Fomito || {};
  raiz.Fomito.emPartes = emPartes;
})(typeof window !== "undefined" ? window : globalThis);
