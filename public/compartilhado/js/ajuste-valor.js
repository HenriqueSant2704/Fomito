/* ==========================================================================
   FOMITO · COBRAR OUTRO VALOR NA HORA DE RECEBER (item 20 da lista de 30/11)
   --------------------------------------------------------------------------
   Ex.: o lanche custa R$ 20, o cliente só tem R$ 15. O entregador (ou o garçom,
   ou o balcão) liga para o dono, ele autoriza, e quem recebe cobra R$ 15 em
   qualquer forma (dinheiro, Pix ou cartão). O motivo é obrigatório e fica no
   pedido, no caixa, na bolsa e no fechamento. Também serve para cobrar a mais.

   Usado nas janelas de receber do motoboy, do garçom (fechar conta) e do painel
   (cliente retirou). Fechado, é só um link. O servidor confere tudo de novo
   (src/regras.js → conferirAjuste).

   Regra do dono (02/12/2026): só o ADMINISTRADOR dava desconto ou cobrava a mais.
   Etapa 4 (lote 3): também quem tem a permissão "Dar desconto ou acréscimo" (pedidos.desconto), com o desconto
   até o teto em % da pessoa ou do perfil (o bloco mostra "Seu limite: até 10% (R$ 4,50)"). Garçom e motoboy nunca.
   Para quem não pode, o bloco nem aparece: cobra o valor do pedido.

   Uso em cada tela:
     const aj = Fomito.ajusteValor.novo();
     html: Fomito.ajusteValor.html(aj, total)            → bloco (link ou campos)
     valor a cobrar: Fomito.ajusteValor.cobrado(aj, total)
     erro: Fomito.ajusteValor.problema(aj, total)
     clique: Fomito.ajusteValor.clique(e, aj)  → "redesenhar" | "parcial" | null
     digitou: Fomito.ajusteValor.digitou(e, aj) → true se era um campo do bloco
     depois de digitar: Fomito.ajusteValor.atualizar(camada, aj, total)
     para o servidor: { ...pagamento, ajuste: Fomito.ajusteValor.paraEnviar(aj, total) }
   ========================================================================== */
(function () {
  const arred = (n) => Math.round(n * 100) / 100;
  const numero = (t) => Fomito.valor(t); // aceita "50,00" e "50.00"
  const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  /* Design (lote 1): o formatador único (negativo "− R$ 10,00"); sem utils.js carregado (testes), o formato do navegador */
  const moeda = (v) => (Fomito.moeda ? Fomito.moeda(Number(v)) : Number(v).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }));
  const MAX_A_MAIS = 200; // igual ao servidor
  const MOTIVOS = ["Cliente não tinha o valor total", "Autorizado pelo dono", "Cortesia da casa", "Produto com problema"];

  const novo = () => ({ aberto: false, cobrado: "", motivo: "" });
  /** Valor a cobrar: o digitado (com o bloco aberto) ou o total normal */
  const cobrado = (a, total) => (a.aberto && String(a.cobrado).trim() !== "" ? arred(numero(a.cobrado)) : total);
  const diferenca = (a, total) => arred(cobrado(a, total) - total);
  const mudou = (a, total) => a.aberto && Math.abs(diferenca(a, total)) >= 0.005;

  /** Quem está logado pode mudar o valor cobrado? (o servidor confere de novo: regras.podeAjustar)
      Administrador sempre; garçom e motoboy nunca; os demais pela permissão pedidos.desconto (vem em Fomito.estado.sessao). */
  const permitido = () => {
    const s = Fomito.estado?.sessao;
    if (!s || s.perfil === "garcom" || s.perfil === "motoboy") return false;
    return s.perfil === "admin" || (Array.isArray(s.permissoes) && s.permissoes.includes("pedidos.desconto"));
  };

  /** Limite do desconto neste total: { teto (%), maximo (R$) } ou null (sem teto: o administrador ou o perfil sem teto) */
  const limite = (total) => {
    const s = Fomito.estado?.sessao;
    if (!s || s.perfil === "admin" || s.teto == null) return null;
    return { teto: Number(s.teto), maximo: arred((Number(total) * Number(s.teto)) / 100) };
  };
  const pct = (p) => `${Number(p).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`;
  /** "Seu limite: até 10% (R$ 4,50)" (vazio sem teto) */
  const textoLimite = (total) => { const l = limite(total); return l ? `Seu limite: até ${pct(l.teto)} (${moeda(l.maximo)})` : ""; };
  /** O desconto passa do limite? A mesma mensagem do servidor (regras.conferirTeto); null se cabe */
  const passaDoLimite = (total, desconto, onde = "neste pedido") => {
    const l = limite(total);
    return l && desconto > l.maximo + 0.005 ? `O desconto passa do seu limite de ${pct(l.teto)} (até ${moeda(l.maximo)} ${onde}). Chame quem tem permissão.` : null;
  };

  function problema(a, total) {
    if (!a.aberto) return null;
    const v = cobrado(a, total);
    if (!(v > 0)) return "Informe o valor cobrado do cliente.";
    if (v - total > MAX_A_MAIS) return `O valor a mais ultrapassa ${moeda(MAX_A_MAIS)}. Confira o valor informado.`;
    /* O mesmo teto que o servidor confere (regras.conferirTeto) */
    const passou = passaDoLimite(total, total - v);
    if (passou) return passou;
    if (mudou(a, total) && a.motivo.trim().length < 3) return v < total ? "Informe o motivo do desconto." : "Informe o motivo do valor a mais.";
    return null;
  }

  /** O que vai para o servidor (null quando cobra o valor normal) */
  const paraEnviar = (a, total) => (mudou(a, total) ? { cobrado: cobrado(a, total), motivo: a.motivo.trim() } : null);

  function resumo(a, total) {
    if (!String(a.cobrado).trim()) return `<span class="pequeno fraco">Informe o valor que o cliente vai pagar.</span>`;
    const d = diferenca(a, total);
    if (Math.abs(d) < 0.005) return `<span class="pequeno fraco">Valor igual ao do pedido: nenhuma alteração.</span>`;
    return d < 0
      ? `<div class="ajuste-dif ajuste-dif--desconto"><span>Desconto</span><strong class="num">${moeda(d)}</strong></div>`
      : `<div class="ajuste-dif ajuste-dif--amais"><span>Cobrado a mais</span><strong class="num">+ ${moeda(d)}</strong></div>`;
  }

  function html(a, total, { texto = "Cobrar outro valor (desconto ou a mais)" } = {}) {
    if (!permitido()) return "";
    if (!a.aberto) return `<button type="button" class="ajuste-link" data-ajuste-abrir>${icone("editar", "ic--sm")} ${texto}</button>`;
    return `
      <div class="ajuste-valor">
        <div class="ajuste-valor__topo"><span class="forte">${icone("editar", "ic--sm")} Cobrar outro valor</span><button type="button" class="link" data-ajuste-cancelar>Voltar ao valor normal</button></div>
        <div class="campo"><label for="ajusteCobrado">Valor que o cliente vai pagar <span class="obrigatorio">*</span></label>
          <div class="campo-moeda"><span>R$</span><input class="input num" id="ajusteCobrado" data-ajuste-cobrado inputmode="decimal" placeholder="${moeda(total).replace("R$", "").trim()}" value="${esc(a.cobrado)}"></div></div>
        <div id="ajusteResumo">${resumo(a, total)}</div>
        ${textoLimite(total) ? `<span class="pequeno suave" data-ajuste-limite>${textoLimite(total)}</span>` : ""}
        <div class="campo"><label for="ajusteMotivo">Motivo <span class="obrigatorio">*</span></label>
          <input class="input" id="ajusteMotivo" data-ajuste-motivo maxlength="200" placeholder="Ex.: cliente tinha apenas R$ 15; autorizado pelo dono" value="${esc(a.motivo)}">
          <div class="motivos-rapidos">${MOTIVOS.map((m) => `<button type="button" data-ajuste-rapido="${esc(m)}">${m}</button>`).join("")}</div></div>
        <span class="pequeno fraco">O ajuste fica registrado com o seu nome no caixa e no fechamento.</span>
      </div>`;
  }

  /** Cliques do bloco. "redesenhar": a janela desenha de novo; "parcial": só os valores mudaram. */
  function clique(e, a) {
    if (e.target.closest("[data-ajuste-abrir]")) { Object.assign(a, { aberto: true }); return "redesenhar"; }
    if (e.target.closest("[data-ajuste-cancelar]")) { Object.assign(a, novo()); return "redesenhar"; }
    const r = e.target.closest("[data-ajuste-rapido]");
    if (r) {
      a.motivo = a.motivo.trim() && !a.motivo.includes(r.dataset.ajusteRapido) ? `${a.motivo.trim()} · ${r.dataset.ajusteRapido}` : r.dataset.ajusteRapido;
      const campo = e.target.closest(".ajuste-valor")?.querySelector("[data-ajuste-motivo]");
      if (campo) campo.value = a.motivo;
      return "parcial";
    }
    return null;
  }
  function digitou(e, a) {
    if (e.target.matches("[data-ajuste-cobrado]")) { a.cobrado = e.target.value; return true; }
    if (e.target.matches("[data-ajuste-motivo]")) { a.motivo = e.target.value; return true; }
    return false;
  }
  /** Depois de digitar: atualiza o "Desconto − R$ 5,00" sem redesenhar (o cursor fica no campo) */
  function atualizar(camada, a, total) {
    const el = camada.querySelector("#ajusteResumo");
    if (el) el.innerHTML = resumo(a, total);
  }

  /** Texto curto de um ajuste já gravado: "Desconto de R$ 5,00" / "R$ 3,00 a mais" */
  const rotulo = (diferenca) => (diferenca < 0 ? `Desconto de ${moeda(-diferenca)}` : `${moeda(diferenca)} a mais`);
  /* No meio da frase: "desconto de R$ 5,00" (só a 1ª letra minúscula: o "R$" continua maiúsculo) */
  const rotuloMeio = (diferenca) => { const t = rotulo(diferenca); return t.charAt(0).toLowerCase() + t.slice(1); };

  /** Linha para os detalhes (pedido, entrega, mesa): valor do pedido, cobrado e o motivo */
  function detalhe(av, { compacto = false } = {}) {
    if (!av || !av.diferenca) return ""; // diferença zero (pagou o valor do pedido): nada a mostrar
    const d = av.diferenca;
    return `<div class="ajuste-registro ${d < 0 ? "ajuste-registro--desconto" : "ajuste-registro--amais"}">
      ${icone("editar", "ic--sm")}
      <span><b>${rotulo(d)}</b>${compacto ? "" : ` · pedido ${moeda(av.total)}, cobrado <b>${moeda(av.cobrado)}</b>`}${av.por ? ` · por ${esc(av.por)}` : ""}<br><span class="fraco">“${esc(av.motivo)}”</span></span>
    </div>`;
  }

  Fomito.ajusteValor = { novo, cobrado, diferenca, mudou, problema, paraEnviar, html, clique, digitou, atualizar, rotulo, rotuloMeio, detalhe, permitido, limite, textoLimite, passaDoLimite, MOTIVOS };
})();
