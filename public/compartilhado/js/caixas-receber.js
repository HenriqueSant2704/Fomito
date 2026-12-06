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
   escolhido (ex.: tela antiga aberta no celular). Nas telas: html() desenha a
   escolha "Entra no caixa" (botões data-caixa-receber) e acertar() mantém a
   escolha certa quando a forma muda.
   ========================================================================== */
(function (raiz) {
  /** crédito e débito são "cartão"; vale e app ficam de fora (não são recebimento da loja) */
  const grupo = (forma) => (forma === "pix" ? "pix" : forma === "credito" || forma === "debito" ? "cartao" : forma === "dinheiro" ? "dinheiro" : null);
  const NOMES = { dinheiro: "dinheiro", cartao: "cartão", pix: "Pix" };

  const mesmoNome = (a, b) => String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
  const ehDe = (k, pessoa) => !!pessoa && (k.usuarios || []).some((u) => mesmoNome(u, pessoa));

  /* Etapa 5 · lote 2: a lista do servidor traz, em cada caixa, as formas do cadastro que entram nele (formas) e as de
     que ele é o caixa padrão (padraoDas). Com elas, vale a lista de cada forma e o padrão vem primeiro (se estiver aberto).
     Lista sem esses campos (tela antiga, devolução): a regra de antes, pelo que o caixa recebe (dinheiro, cartão, Pix). */
  const aceitaForma = (k, forma, g) => (Array.isArray(k.formas) ? k.formas.includes(forma) : !!g && (k.recebe || []).includes(g));

  /** Os caixas (da lista dos que podem receber agora) que aceitam a forma: o padrão da forma, depois o da pessoa */
  function opcoes(lista, forma, pessoa) {
    const g = grupo(forma);
    if (!g && !(lista || []).some((k) => Array.isArray(k.formas) && k.formas.includes(forma))) return [];
    const aceita = (lista || []).filter((k) => aceitaForma(k, forma, g));
    const peso = (k) => ((k.padraoDas || []).includes(forma) ? -1 : ehDe(k, pessoa) ? 0 : !(k.usuarios || []).length ? 1 : 2);
    return aceita.map((k, i) => [k, i]).sort((a, b) => peso(a[0]) - peso(b[0]) || a[1] - b[1]).map(([k]) => k);
  }

  /** O caixa que já vem marcado (ou null: nenhum caixa aberto recebe essa forma) */
  const padrao = (lista, forma, pessoa) => opcoes(lista, forma, pessoa)[0] || null;

  /* ---------- Na tela (painel, garçom, motoboy) ---------- */
  const esc = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  /** Os caixas que podem receber agora (vêm do servidor em Fomito.estado.caixa.receber) */
  const agora = () => (typeof Fomito !== "undefined" && Fomito.estado?.caixa?.receber) || [];
  /** O caixa escolhido continua valendo para essa forma? Se não, volta para o que já vem marcado. */
  function acertar(escolhido, forma, pessoa, lista = agora()) {
    const ops = opcoes(lista, forma, pessoa);
    return ops.some((k) => k.id === Number(escolhido)) ? Number(escolhido) : ops[0]?.id ?? null;
  }
  /* Lote 8: "Entra no caixa" vale para todas as formas do cadastro (a lista traz as formas de cada caixa); o nome vem do
     cadastro nas telas (Fomito.nomeForma). Sem forma de recebimento (convênio): vazio. */
  const temCadastro = (lista) => (lista || []).some((k) => Array.isArray(k.formas));
  const nomeDe = (forma, g) => NOMES[g] || (typeof Fomito !== "undefined" && Fomito.nomeForma ? Fomito.nomeForma(forma) : forma);
  const recebe = (forma, lista) => forma && forma !== "convenio" && (!!grupo(forma) || temCadastro(lista));

  /** "Entra no caixa": um botão por caixa que aceita a forma (o da pessoa primeiro). Sem forma de recebimento: vazio. */
  function html(forma, pessoa, escolhido, lista = agora()) {
    const g = grupo(forma);
    if (!recebe(forma, lista)) return "";
    const ops = opcoes(lista, forma, pessoa);
    if (!ops.length) return `<div class="aviso aviso--erro caixa-receber__nenhum"><span>Nenhum caixa aberto recebe ${esc(nomeDe(forma, g))}. Abra um caixa que receba ${esc(nomeDe(forma, g))} na página Caixas.</span></div>`;
    const sub = (k) => (ehDe(k, pessoa) ? "seu caixa" : !(k.usuarios || []).length ? "de todos" : `de ${esc((k.usuarios || []).join(", "))}`);
    return `
      <div class="campo caixa-receber"><span class="rotulo-campo">Entra no caixa</span>
        <div class="caixa-receber__lista">${ops.map((k) => `<button type="button" class="opcao caixa-receber__op ${k.id === Number(escolhido) ? "ativa" : ""}" data-caixa-receber="${k.id}"><span class="opcao__radio"></span><span class="opcao__texto"><span class="opcao__titulo pequeno">${esc(k.nome)}</span><span class="opcao__sub">${sub(k)}</span></span></button>`).join("")}</div>
        ${ops.length > 1 ? `<span class="pequeno fraco">Se o pagamento foi feito na maquininha de outra pessoa, escolha o caixa dela.</span>` : ""}
      </div>`;
  }
  /** O problema para confirmar (ou null) */
  function problema(forma, escolhido, pessoa, lista = agora()) {
    const g = grupo(forma);
    if (!recebe(forma, lista)) return null;
    if (!opcoes(lista, forma, pessoa).length) return `Nenhum caixa aberto recebe ${nomeDe(forma, g)}.`;
    if (!escolhido) return "Escolha o caixa que vai receber o valor.";
    return null;
  }

  /** "Seus caixas" no celular do garçom e do motoboy: cada caixa da pessoa com o que tem agora (centavos) */
  function htmlMeus(meus) {
    const m = (c) => Fomito.moeda((Number(c) || 0) / 100);
    if (!(meus || []).length) return "";
    return `
      <section class="meus-caixas">
        <span class="rotulo">${meus.length > 1 ? "Seus caixas" : "Seu caixa"}</span>
        ${meus.map((k) => {
          const s = k.saldos || {};
          const cartao = k.sessao ? (k.sessao.credito || 0) + (k.sessao.debito || 0) : s.cartao || 0;
          return `
          <div class="meus-caixas__item">
            <div class="entre"><span class="forte">${esc(k.nome)}</span><span class="tag tag--${k.aberto ? "verde" : "cinza"}">${k.aberto ? "Aberto" : "Fechado"}</span></div>
            <div class="meus-caixas__numeros">
              <div><span class="pequeno suave">Dinheiro</span><strong class="num">${m(s.dinheiro ?? k.saldo)}</strong></div>
              <div><span class="pequeno suave">Cartão</span><strong class="num">${m(cartao)}</strong></div>
              <div><span class="pequeno suave">Pix</span><strong class="num">${m(k.sessao ? k.sessao.pix : s.pix)}</strong></div>
            </div>
            ${k.aberto ? `<span class="pequeno fraco">${k.abreEFecha ? "A conferência é feita no Caixa do painel, no fechamento." : "Permanece sempre aberto."}${k.sessao?.vendas ? ` ${k.sessao.vendas} ${k.sessao.vendas === 1 ? "recebimento" : "recebimentos"} desde que abriu.` : ""}</span>` : `<span class="pequeno fraco">Peça ao responsável que abra este caixa no Caixa do painel. Enquanto isso, escolha outro caixa ao receber.</span>`}
          </div>`;
        }).join("")}
      </section>`;
  }

  const api = { grupo, NOMES, aceitaForma, opcoes, padrao, ehDe, agora, acertar, html, problema, htmlMeus };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else { raiz.Fomito = raiz.Fomito || {}; raiz.Fomito.caixasReceber = api; }
})(typeof window !== "undefined" ? window : globalThis);
