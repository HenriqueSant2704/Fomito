/* ==========================================================================
   FOMITO · TELA DO MOTOBOY
   --------------------------------------------------------------------------
   O motoboy vê os pedidos de entrega PRONTOS, separados por BAIRRO, com o
   endereço e o pedido em destaque. Ele escolhe com quais vai sair (ex.: os
   dois do mesmo bairro), sai para entrega e, ao entregar, recebe o
   pagamento e finaliza: o pedido vira "Entregue" no painel e no cliente,
   e o pagamento entra no caixa com o valor recebido e o troco.

   Organização:
     1. Estado e consultas
     2. Partes do cartão (endereço, itens, cobrança)
     3. Topo: resumo e abas
     4. Aba "Para sair" (por bairro, com seleção)
     5. Aba "Em rota"
     6. Aba "Entregues" (acerto do dinheiro)
     7. Sair para entrega
     8. Finalizar entrega (recebido obrigatório no dinheiro)
     9. Avisos (som, vibração e notificação) e atualização a cada 3 s
    10. Início
   ========================================================================== */

const { dados, moeda, icone, $, toast, sessao, alertas, pedidos } = Fomito;

/* Motoboy e administrador podem abrir as entregas */
const usuarioLogado = sessao.exigir("motoboy", "admin");
const eu = usuarioLogado?.nome || "Motoboy";

/* ---------- 1. ESTADO E CONSULTAS ---------- */
const estado = { aba: "sair", selecionados: new Set(), destacados: new Set() };

const prontos = () => pedidos.entregas("pronto");
const ficandoProntos = () => pedidos.entregas("preparo");
const minhasEmRota = () => pedidos.entregas("rota").filter((p) => p.motoboy === eu);
const hoje = (ts) => ts && new Date(ts).toDateString() === new Date().toDateString();
const minhasEntregues = () => pedidos.entregas("concluido").filter((p) => p.motoboy === eu && hoje(p.entregueEm)).sort((a, b) => b.entregueEm - a.entregueEm);

const forma = (id) => Fomito.formaPag(id);
const minutosDesde = (ts) => Math.max(0, Math.round((Date.now() - ts) / 60000));
const arred = (n) => Math.round(n * 100) / 100;
const numero = (texto) => Fomito.valor(texto); // aceita "50,00" e "50.00"

/* ---------- 2. PARTES DO CARTÃO ---------- */
function blocoEndereco(p) {
  return `
    <div class="endereco-moto">
      ${icone("pin")}
      <div style="min-width:0">
        <div class="endereco-moto__rua">${p.rua}</div>
        <div class="endereco-moto__extra">${[p.compl, p.bairro].filter(Boolean).join(" · ")}</div>
        ${p.ref ? `<div class="endereco-moto__ref">${icone("info")}<span>${p.ref}</span></div>` : ""}
      </div>
    </div>`;
}

function blocoItens(p) {
  return `
    <div class="itens-moto">
      ${p.itens.map((item) => {
        const [id, qtd, extras = []] = item;
        const { obs } = Fomito.ajustesDoItem(item); // só o que o cliente escreveu (o "SEM ..." é da cozinha e repetia o texto)
        return `
        <div><b>${qtd}×</b> ${item[5] || Fomito.produto(id).nome}${extras.length ? ` <span class="suave pequeno">+ ${extras.length} ${extras.length === 1 ? "adicional" : "adicionais"}</span>` : ""}</div>
        ${obs ? `<div class="obs">Obs.: ${obs.replace(/</g, "&lt;")}</div>` : ""}`;
      }).join("")}
    </div>`;
}

/* Quanto cobrar, de que jeito, e o troco que precisa levar */
function blocoCobrar(p) {
  /* Pago antes na loja (botão "Pagamento" do painel ou "Já foi pago" no Lançar pedido, ex.: Pix por telefone): não cobrar nada na entrega */
  if (pedidos.pagoAntes(p)) return `
    <div class="cobrar cobrar--pago">
      <span class="cobrar__icone">${icone("check", "ic--sm")}</span>
      <div class="cobrar__texto"><span class="forte">Pagamento já recebido pela loja</span><span class="pequeno"><b>Não cobrar</b> na entrega · ${pedidos.textoPartes(p) || forma(p.pagoCom)?.nome || p.pagoCom || "-"}</span></div>
      <span class="cobrar__valor"><s>${moeda(pedidos.valorPago(p))}</s></span>
    </div>`;
  /* Pago só uma parte na loja (Miguel, 18/12): ex.: R$ 80 no Pix antes; o motoboy cobra só o resto, em qualquer forma */
  const parte = pedidos.parteAberta(p);
  if (parte > 0) return `
    <div class="cobrar cobrar--parte">
      <span class="cobrar__icone">${icone("dinheiro", "ic--sm")}</span>
      <div class="cobrar__texto"><span class="forte">Cobrar só o que falta</span><span class="pequeno">O cliente já pagou ${moeda(parte)} na loja (${Fomito.esc(pedidos.textoFormas(p))}). Total do pedido ${moeda(p.aCobrar)}.</span></div>
      <span class="cobrar__valor">${moeda(p.aReceber)}</span>
    </div>`;
  const dinheiro = p.pag === "dinheiro";
  const sub = dinheiro
    ? (p.troco ? `Cliente paga com ${moeda(p.troco)} · <span class="levar-troco">levar ${moeda(p.troco - p.aCobrar)} de troco</span>` : "Cliente informou que não precisa de troco")
    : p.pag === "pix" ? "Mostrar o QR Code do Pix da loja"
    : "Levar a maquininha";
  const rotulo = (dinheiro ? "Cobrar em dinheiro" : p.pag === "pix" ? "Receber no Pix" : `Cobrar no ${Fomito.esc(Fomito.nomeForma(p.pag).toLowerCase())}`) + (p.ajustePedido ? ` · com ${p.ajustePedido.tipo === "desconto" ? "desconto" : "acréscimo"}` : "");
  return `
    <div class="cobrar ${dinheiro ? "cobrar--dinheiro" : ""}">
      <span class="cobrar__icone">${icone(Fomito.iconeForma(p.pag), "ic--sm")}</span>
      <div class="cobrar__texto"><span class="pequeno suave">${rotulo}</span><span class="pequeno">${sub}</span></div>
      <span class="cobrar__valor">${moeda(p.aCobrar)}</span>
    </div>`;
}

const linkMapa = (p) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${p.rua}, ${p.bairro}`)}`;
const linkTelefone = (p) => `tel:+55${String(p.telefone).replace(/\D/g, "")}`;

/* ---------- 3. TOPO: RESUMO E ABAS ---------- */
function renderTopo() {
  const qtd = { sair: prontos().length, rota: minhasEmRota().length, feitas: minhasEntregues().length };
  $("#resumo").innerHTML = `
    <div class="resumo-moto__item"><span>Prontos</span><strong>${qtd.sair}</strong></div>
    <div class="resumo-moto__item"><span>Com você</span><strong>${qtd.rota}</strong></div>
    <div class="resumo-moto__item"><span>Entregues hoje</span><strong>${qtd.feitas}</strong></div>`;
  const abas = [["sair", "Para sair", qtd.sair], ["rota", "Em rota", qtd.rota], ["feitas", "Entregues", qtd.feitas]];
  $("#abas").innerHTML = abas.map(([id, nome, n]) => `<button class="${estado.aba === id ? "ativo" : ""}" data-aba="${id}">${nome} <small>${n}</small></button>`).join("");
}

/* ---------- 4. ABA "PARA SAIR" ----------
   Agrupa por bairro (o cliente escolhe o bairro no cadastro do endereço).
   Bairros com mais pedidos aparecem primeiro: dá para levar todos juntos. */
function abaSair() {
  const grupos = pedidos.porBairro(prontos());
  const preparo = pedidos.porBairro(ficandoProntos());
  const cartao = (p) => `
    <article class="entrega entrega--selecionavel ${estado.selecionados.has(p.num) ? "selecionada" : ""} ${estado.destacados.has(p.num) ? "entrega--nova" : ""}" data-selecionar="${p.num}">
      <div class="entrega__cabeca">
        <span class="marcador">${estado.selecionados.has(p.num) ? icone("check") : ""}</span>
        <span class="entrega__num">#${p.num}</span>
        <span class="tag tag--roxo">Pronto</span>
        <span class="entrega__tempo">pronto há ${minutosDesde(p.prontoEm || p.criadoEm)} min</span>
      </div>
      ${blocoEndereco(p)}
      <div class="cliente-moto">${icone("usuario", "ic--sm")}<span class="forte">${p.cliente}</span><span class="suave">· ${pedidos.qtdItens(p)} ${pedidos.qtdItens(p) === 1 ? "item" : "itens"}</span></div>
      ${blocoItens(p)}
      ${blocoCobrar(p)}
    </article>`;

  const prontosHtml = grupos.length
    ? grupos.map((g) => {
        const todos = g.pedidos.every((p) => estado.selecionados.has(p.num));
        return `
          <section class="bairro">
            <div class="bairro__topo">
              <span class="bairro__nome">${icone("pin")}<span class="corta">${g.bairro}</span><span class="bairro__qtd">${g.pedidos.length} ${g.pedidos.length > 1 ? "pedidos" : "pedido"}</span></span>
              ${g.pedidos.length > 1 ? `<button class="btn btn--secundario btn--sm" data-bairro="${Fomito.esc(g.bairro)}">${todos ? "Desmarcar todos" : "Selecionar todos"}</button>` : ""}
            </div>
            <div class="lista-cartoes">${g.pedidos.map(cartao).join("")}</div>
          </section>`;
      }).join("")
    : `<div class="estado-vazio estado-vazio--pagina"><span class="estado-vazio__icone">${icone("entrega", "ic--lg")}</span><strong>Nenhum pedido pronto agora</strong><span class="pequeno">Você recebe um aviso assim que a cozinha marcar um pedido como pronto.</span></div>`;

  const preparoHtml = preparo.length ? `
    <section class="em-preparo">
      <span class="rotulo">Em preparo · para planejar a próxima saída</span>
      ${preparo.flatMap((g) => g.pedidos).map((p) => `
        <div class="preparo-item">${icone("chama", "ic--sm")}<span class="forte num">#${p.num}</span><span class="corta flex-1"><b>${p.bairro}</b> · ${p.rua}</span><span class="pequeno fraco">em preparo</span></div>`).join("")}
    </section>` : "";

  return prontosHtml + preparoHtml;
}

function renderBarraSaida() {
  const barra = $("#barraSaida");
  const sel = prontos().filter((p) => estado.selecionados.has(p.num));
  barra.hidden = estado.aba !== "sair" || !sel.length;
  if (barra.hidden) return;
  const bairros = [...new Set(sel.map((p) => p.bairro))];
  barra.innerHTML = `
    <div class="barra-saida__dentro">
      <div class="pilha gap-0 min-0"><span class="forte">${sel.length} ${sel.length > 1 ? "pedidos" : "pedido"}</span><span class="pequeno suave corta">${bairros.join(", ")}</span></div>
      <button class="btn btn--primario" data-sair>${icone("entrega", "ic--sm")} Sair para entrega</button>
    </div>`;
}

/* ---------- 5. ABA "EM ROTA" ---------- */
function abaRota() {
  const grupos = pedidos.porBairro(minhasEmRota());
  if (!grupos.length) return `<div class="estado-vazio estado-vazio--pagina"><span class="estado-vazio__icone">${icone("pin", "ic--lg")}</span><strong>Nenhuma entrega com você</strong><span class="pequeno">Escolha os pedidos em "Para sair" e toque em Sair para entrega.</span></div>`;
  return grupos.map((g) => `
    <section class="bairro">
      <div class="bairro__topo"><span class="bairro__nome">${icone("pin")}<span class="corta">${g.bairro}</span><span class="bairro__qtd">${g.pedidos.length} ${g.pedidos.length > 1 ? "entregas" : "entrega"}</span></span></div>
      <div class="lista-cartoes">
        ${g.pedidos.map((p) => `
          <article class="entrega">
            <div class="entrega__cabeca"><span class="entrega__num">#${p.num}</span><span class="tag tag--roxo">Em rota</span><span class="entrega__tempo">saiu às ${pedidos.hora(p.saiuEm)}</span></div>
            ${blocoEndereco(p)}
            <div class="cliente-moto">${icone("usuario", "ic--sm")}<span class="forte">${p.cliente}</span><span class="suave">${p.telefone}</span></div>
            ${blocoItens(p)}
            ${blocoCobrar(p)}
            <div class="acoes-moto">
              <a class="btn btn--contorno" href="${linkMapa(p)}" target="_blank" rel="noopener" aria-label="Abrir no mapa">${icone("pin", "ic--sm")} Mapa</a>
              <a class="btn btn--contorno" href="${linkTelefone(p)}" aria-label="Ligar para ${Fomito.esc(p.cliente)}">${icone("telefone", "ic--sm")} Ligar</a>
              <button class="btn btn--sucesso" data-entregar="${p.num}">${icone("check", "ic--sm")} Finalizar entrega</button>
            </div>
          </article>`).join("")}
      </div>
    </section>`).join("");
}

/* ---------- 6. ABA "ENTREGUES" ----------
   O dinheiro em mãos é o que o motoboy acerta com o caixa no fim do turno. */
function abaFeitas() {
  const lista = minhasEntregues();
  if (!lista.length) return `${Fomito.caixasReceber.htmlMeus(Fomito.estado.caixa?.meus || [])}<div class="estado-vazio estado-vazio--pagina"><span class="estado-vazio__icone">${icone("check", "ic--lg")}</span><strong>Nenhuma entrega finalizada hoje</strong></div>`;
  const naLoja = (p) => (p.adiantado && !p.pagoAntes ? Number(p.adiantado.valor) || 0 : 0); // 18/12: parte paga antes, na loja
  const cobradoDe = (p) => Math.round(((p.ajusteValor?.cobrado ?? p.total) - naLoja(p)) * 100) / 100; // com desconto (item 20), vale o que foi cobrado
  const total = lista.reduce((s, p) => s + (p.pagoAntes ? 0 : cobradoDe(p)), 0); // pago antes, na loja: não passou pela mão dele
  return `
    ${Fomito.caixasReceber.htmlMeus(Fomito.estado.caixa?.meus || [])}
    <section class="acerto">
      <div class="entre"><span class="rotulo">Resumo do dia</span><span class="pequeno suave">${lista.length} ${lista.length > 1 ? "entregas" : "entrega"} · ${lista.some((p) => p.pagoAntes || naLoja(p)) ? `você recebeu ${moeda(total)}` : moeda(total)}</span></div>
      <div>
        ${lista.map((p) => `
          <div class="feita" data-ver-entrega="${p.num}" role="button" tabindex="0">
            <span class="feita__icone">${icone("check", "ic--sm")}</span>
            <div class="pilha gap-0 flex-1 min-0"><span class="forte corta">#${p.num} · ${p.bairro}</span><span class="pequeno suave corta">${p.rua} · ${pedidos.hora(p.entregueEm)}</span></div>
            <div class="pilha gap-0 alinha-fim"><span class="num forte">${moeda(cobradoDe(p))}</span>${p.ajusteValor?.diferenca ? `<span class="pequeno ${p.ajusteValor.diferenca < 0 ? "texto-desconto" : "texto-amais"}">${Fomito.ajusteValor.rotuloMeio(p.ajusteValor.diferenca)}</span>` : ""}<span class="pequeno suave">${p.pagoAntes ? "já pago na loja" : naLoja(p) ? `o resto · ${moeda(naLoja(p))} pago na loja` : `${forma(p.pagoCom)?.nome || "-"}${p.trocoDado ? ` · troco ${moeda(p.trocoDado)}` : ""}`}</span></div>
          </div>`).join("")}
      </div>
    </section>`;
}

/* Detalhe de uma entrega feita: para responder o cliente, o gerente ou o restaurante */
function abrirDetalheEntrega(num) {
  const p = pedidos.doNumero(num);
  if (!p) return;
  const camada = document.createElement("div");
  camada.className = "sobreposicao";
  camada.innerHTML = `
    <div class="folha gap-12" style="display:flex;flex-direction:column">
      <div class="folha__topo"><h2>Pedido #${p.num}</h2><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
      <div class="pilha gap-2"><span class="forte">${p.cliente}</span><span class="pequeno suave">${p.telefone || ""}</span><span class="pequeno">${p.endereco}${p.ref ? ` · Ref.: ${p.ref}` : ""}</span></div>
      <div class="pilha gap-6" style="border-top:1px solid var(--borda);padding-top:10px">
        <div class="lista-rolagem pilha gap-6">${p.itens.map((it) => `<div class="entre pequeno"><span>${it[1]}× ${it[5] || Fomito.produto(it[0]).nome}${it[3] ? `<br><span class="fraco">${it[3]}</span>` : ""}</span><span class="num">${moeda(pedidos.precoItem(it))}</span></div>`).join("")}</div>
        <div class="entre"><span class="forte">Total</span><span class="preco">${moeda(p.total)}</span></div>
      </div>
      <div class="pilha gap-2" style="border-top:1px solid var(--borda);padding-top:10px">
        ${Fomito.ajusteValor.detalhe(p.ajusteValor)}
        ${p.pagoAntes ? `<span class="pequeno"><b>Já estava pago</b>: o cliente pagou na loja antes da entrega (${pedidos.textoPartes(p) || forma(p.pagoCom)?.nome || "-"}). Nada foi cobrado na entrega.</span>` : `<span class="pequeno">Pago com <b>${pedidos.textoPartes(p) || forma(p.pagoCom)?.nome || "-"}</b>${p.ajusteValor ? ` · cobrado ${moeda(p.ajusteValor.cobrado)}` : ""}${p.recebido ? ` · cliente entregou ${moeda(p.recebido)}, troco ${moeda(p.trocoDado || 0)}` : ""}</span>`}
        <span class="pequeno suave">Saiu às ${pedidos.hora(p.saiuEm)} · entregue às ${pedidos.hora(p.entregueEm)}</span>
      </div>
      <button class="btn btn--contorno btn--bloco" data-fechar>Fechar</button>
    </div>`;
  document.body.appendChild(camada);
  camada.addEventListener("click", (e) => { if (e.target === camada || e.target.closest("[data-fechar]")) camada.remove(); });
}
document.addEventListener("click", (e) => {
  const v = e.target.closest("[data-ver-entrega]");
  if (v) abrirDetalheEntrega(Number(v.dataset.verEntrega));
});

function render() {
  /* Tira da seleção o que não está mais pronto (outro motoboy levou) */
  const nums = new Set(prontos().map((p) => p.num));
  estado.selecionados.forEach((n) => { if (!nums.has(n)) estado.selecionados.delete(n); });
  renderTopo();
  $("#lista").innerHTML = { sair: abaSair, rota: abaRota, feitas: abaFeitas }[estado.aba]();
  renderBarraSaida();
}

/* Caixa fechado ou caixa de ontem: a faixa no topo explica (ajuste 61) */
let faixaTurnoMoto = null;
function renderAvisoTurno() {
  const s = Fomito.turno.situacao();
  const t = Fomito.turno;
  const html = s.caixa === "fechado"
    ? t.faixa({ titulo: "O caixa ainda não foi aberto", texto: "Ainda não é possível sair para entrega. Peça ao responsável que abra o caixa no painel." })
    : s.caixa === "atrasado"
      ? t.faixa({ tipo: "perigo", titulo: `O caixa de ${s.diaDoCaixa} não foi fechado`, texto: "Ainda não é possível sair com pedidos novos. Peça ao responsável que feche esse caixa ou o junte ao de hoje. As entregas que já estão com você podem ser finalizadas." })
      : "";
  if (html === faixaTurnoMoto) return;
  faixaTurnoMoto = html;
  $("#avisoTurno").innerHTML = html;
}
document.addEventListener("fomito:estado", renderAvisoTurno);

/* ---------- 7. SAIR PARA ENTREGA ---------- */
async function sair() {
  const nums = [...estado.selecionados];
  if (!nums.length) return;
  /* Só sai com o caixa de hoje aberto (ajuste 61). O dinheiro entra no caixa escolhido ao receber. */
  if (!Fomito.turno.conferir({ novo: true })) return;
  await pedidos.sairParaEntrega(nums); // o servidor avisa os clientes por notificação (push)
  estado.selecionados.clear();
  estado.aba = "rota";
  versao = versaoAtual();
  render();
  scrollTo({ top: 0, behavior: "smooth" });
  toast(`Saída registrada com ${nums.length} ${nums.length > 1 ? "pedidos" : "pedido"}.`, "entrega");
}

/* ---------- 8. FINALIZAR ENTREGA ----------
   Igual ao fechar conta do garçom: no dinheiro, o valor recebido é
   OBRIGATÓRIO e o troco é calculado. O pagamento vai para o caixa.
   "Cobrar outro valor" (item 20): o cliente não tem o valor todo e o dono
   autorizou. Cobra o combinado em qualquer forma, com o motivo, que fica
   anotado no caixa e na bolsa. */
/* Pedido pago antes na loja: o motoboy só confirma a entrega (nada é cobrado nem entra na bolsa dele).
   Folha do Miguel (produção, 02/12), restaurada na revisão da junção: cliente, bairro, forma e o valor que a loja recebeu. */
function confirmarEntregaPaga(p) {
  const camada = document.createElement("div");
  camada.className = "sobreposicao";
  camada.innerHTML = `
    <div class="folha receber">
      <div class="folha__topo"><div class="pilha gap-2"><h2>Finalizar entrega #${p.num}</h2><span class="pequeno suave">${Fomito.esc(p.cliente)} · ${Fomito.esc(p.bairro)}</span></div><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
      <div class="cobrar cobrar--pago">
        <span class="cobrar__icone">${icone("check", "ic--sm")}</span>
        <div class="cobrar__texto"><span class="forte">Já pago · não cobrar nada</span><span class="pequeno">O cliente pagou na loja (${(forma(p.pagoCom)?.nome || p.pagoCom || "-").toLowerCase().replace(/^pix$/, "Pix")}). Entregue o pedido sem cobrar.</span></div>
        <span class="cobrar__valor">${moeda(pedidos.valorPago(p))}</span>
      </div>
      <button class="btn btn--primario btn--bloco" data-confirmar>${icone("check", "ic--sm")} Confirmar entrega</button>
    </div>`;
  document.body.appendChild(camada);
  let enviando = false;
  camada.addEventListener("click", async (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return camada.remove();
    if (!e.target.closest("[data-confirmar]") || enviando) return;
    enviando = true;
    try { await pedidos.concluirEntrega(p.num, {}); }
    catch (err) { enviando = false; return erroNaEntrega(err, camada); }
    camada.remove();
    versao = versaoAtual();
    render();
    toast(`Pedido #${p.num} entregue. Já estava pago.`, "check");
  });
}

/* A entrega foi recusada (ex.: 409 "Este pedido já foi pago. Não cobre o cliente de novo.", quando a loja registrou
   o pagamento enquanto a tela de cobrar estava aberta): mostra a mensagem, fecha a janela e atualiza o pedido */
async function erroNaEntrega(err, camada) {
  toast(err.message || "Não foi possível concluir a operação. Tente novamente.", "info");
  if (err.status !== 409) return;
  camada.remove();
  await Fomito.sincronizar().catch(() => {});
  versao = versaoAtual();
  render();
}

function abrirRecebimento(num) {
  const p = pedidos.doNumero(num);
  if (pedidos.pagoAntes(p)) return confirmarEntregaPaga(p);
  /* Lote 9c (revisão): começa na forma combinada só se ela ainda vale na entrega; desligada depois do pedido → escolher outra */
  const combinadaVale = p.pag === "convenio" || Fomito.formasDoCanal("entrega").some((f) => f.id === p.pag);
  const r = { forma: combinadaVale ? p.pag : "", recebido: "", caixa: null };
  /* Em qual caixa entra (caixas do restaurante): o do motoboy já vem marcado. A maquininha dele
     descarregou e passou na do garçom? Troca para o caixa do garçom. */
  const CR = Fomito.caixasReceber;
  r.caixa = CR.acertar(null, r.forma, eu);
  const AV = Fomito.ajusteValor;
  const aj = AV.novo();
  const convenio = p.pag === "convenio";
  const parte = convenio ? 0 : pedidos.parteAberta(p); // 18/12: o cliente já pagou uma parte na loja (cobra só o resto, sem desconto)
  const base = convenio ? p.total : p.aReceber; // com o desconto ou acréscimo dado pelo administrador no pedido, se houver
  const valor = () => (convenio ? base : AV.cobrado(aj, base)); // o que o cliente paga agora
  /* Receber em partes (Miguel, 17/12): ex.: R$ 17 no Pix e R$ 100 em dinheiro (em-partes.js). ep = null: uma forma só */
  const EP = Fomito.emPartes;
  let ep = null;
  /* Por etapas (Miguel, 18/12): 1 Como vai pagar (uma forma só ou mais de uma) e 2 Pagamento. Convênio vai direto. */
  const ET = Fomito.etapasPag;
  const formaInicial = r.forma;
  let modo = "uma";
  /* Valor: só para quem pode cobrar outro valor (o administrador; o motoboy nunca) e sem parte paga antes */
  const temValor = !convenio && !(parte > 0) && AV.permitido();
  const etapas = () => [
    ...(temValor ? [{ id: "valor", nome: "Valor", resumo: moeda(valor()) }] : []),
    ...(convenio ? [] : [{ id: "como", nome: "Como vai pagar", resumo: modo === "partes" ? "Mais de uma forma" : "Uma forma só" }]),
    { id: "pagamento", nome: "Pagamento" },
  ];
  let etapa = etapas()[0].id;
  const irPara = (id) => {
    etapa = id;
    if (id !== "pagamento") { ep = null; modo = "uma"; r.forma = formaInicial; r.recebido = ""; r.caixa = CR.acertar(null, r.forma, eu); }
  };
  const escolherModo = (m) => {
    modo = m;
    etapa = "pagamento";
    if (m === "partes") { ep = EP.novo(valor(), AV.paraEnviar(aj, base)); r.forma = ""; r.recebido = ""; r.caixa = null; }
  };
  const corpoComo = () => `<span class="rotulo-campo">Como o cliente vai pagar?</span>${ET.escolhas([
    { id: "uma", icone: "check", titulo: "Uma forma só", texto: combinadaVale && p.pag ? `Ex.: tudo no ${Fomito.nomeForma(p.pag)}, como combinado` : "Tudo no Pix, no cartão ou em dinheiro" },
    { id: "partes", icone: "moeda", titulo: "Mais de uma forma", texto: "Ex.: R$ 17,00 no Pix e o resto em dinheiro" },
  ])}`;
  const camada = document.createElement("div");
  camada.className = "sobreposicao";
  document.body.appendChild(camada);

  const caixaAberto = () => !Fomito.caixa || !!Fomito.caixa.aberto();
  function problema() {
    if (!caixaAberto()) return "O caixa da loja está fechado. Peça ao responsável que abra o caixa no painel.";
    if (ep) return EP.problema(ep, r, CR, eu);
    const ajuste = convenio ? null : AV.problema(aj, base);
    if (ajuste) return ajuste;
    if (!convenio && !r.forma) return "Escolha a forma de pagamento utilizada.";
    if (!convenio && CR.problema(r.forma, r.caixa, eu)) return CR.problema(r.forma, r.caixa, eu);
    if (r.forma !== "dinheiro") return null; // convênio e cartão/Pix: nada a calcular
    if (!r.recebido) return "Informe quanto o cliente entregou em dinheiro para calcular o troco.";
    if (numero(r.recebido) < valor()) return `Faltam ${moeda(valor() - numero(r.recebido))} para cobrir ${AV.mudou(aj, base) ? "o valor combinado" : "o pedido"}.`;
    return null;
  }
  function blocoTroco() {
    if (ep) return EP.blocoDinheiro(ep, r);
    if (r.forma !== "dinheiro") return "";
    if (!r.recebido) return `<div class="troco-caixa aviso-campo">${icone("info", "ic--sm")}<span>Campo obrigatório: o troco é calculado a partir do valor recebido.</span></div>`;
    const recebido = numero(r.recebido);
    return recebido < valor()
      ? `<div class="troco-caixa erro"><span>Faltam</span><strong class="num">${moeda(valor() - recebido)}</strong></div>`
      : `<div class="troco-caixa"><span>Troco a devolver</span><strong class="num">${moeda(recebido - valor())}</strong></div>`;
  }
  function areaConfirmar() {
    if (etapa === "como") return "";
    if (etapa === "valor") {
      const erroV = !caixaAberto() ? problema() : AV.problema(aj, base);
      const mostrarV = erroV && (!caixaAberto() || (aj.aberto && String(aj.cobrado).trim() !== ""));
      return `${mostrarV ? `<p class="form-erro">${erroV}</p>` : ""}
        <button class="btn btn--primario btn--bloco" data-etapa-seguir ${erroV ? "disabled" : ""}>Continuar · cobrar ${moeda(valor())} ${icone("seta", "ic--sm")}</button>`;
    }
    if (ep) {
      const erroP = problema();
      const mostrarP = erroP && (r.recebido !== "" || ep.valor !== "" || !caixaAberto() || (/caixa/i.test(erroP) && !!r.forma));
      return `${mostrarP ? `<p class="form-erro">${erroP}</p>` : ""}
        <button class="btn btn--primario btn--bloco" data-confirmar ${erroP ? "disabled" : ""}>${icone(EP.fecha(ep, r) ? "check" : "mais", "ic--sm")} ${EP.rotulo(ep, r, "Confirmar entrega e recebimento")}</button>`;
    }
    const erro = problema();
    const mostrar = erro && (r.recebido !== "" || !caixaAberto() || /caixa/i.test(erro) || (aj.aberto && String(aj.cobrado).trim() !== ""));
    return `
      ${mostrar ? `<p class="form-erro">${erro}</p>` : ""}
      <button class="btn btn--primario btn--bloco" data-confirmar ${erro ? "disabled" : ""}>${icone("check", "ic--sm")} ${convenio ? "Confirmar entrega" : AV.mudou(aj, base) ? `Confirmar entrega e recebimento de ${moeda(valor())}` : "Confirmar entrega e recebimento"}</button>`;
  }
  const notas = () => { const v = ep ? EP.falta(ep) : valor(); return [...new Set([ep ? null : p.troco, Math.ceil(v / 10) * 10, Math.ceil(v / 50) * 50, Math.ceil(v / 100) * 100])].filter((n) => n && n > v + 0.005).slice(0, 3); };
  const botoesNotas = () => `<button data-nota="${ep ? EP.falta(ep) : valor()}">${ep ? "Valor que falta" : "Valor exato"}</button>
    ${notas().map((n) => `<button data-nota="${n}">${moeda(n)}${n === p.troco ? " (combinado)" : ""}</button>`).join("")}`;
  /* Modo "Receber em partes": a lista das partes e, enquanto falta, a forma, o caixa e o valor da próxima parte */
  function corpoPartes() {
    const topo = EP.html(ep, { titulo: "Mais de uma forma", sair: "" });
    if (EP.coberto(ep)) return topo;
    return `${topo}
      <div class="campo"><span class="rotulo-campo">${ep.partes.length ? "Forma da próxima parte" : "Forma da primeira parte"}</span>
        <div class="formas">
          ${Fomito.formasDoCanal("entrega").map((f) => `
            <button class="opcao ${r.forma === f.id ? "ativa" : ""}" data-forma="${f.id}">
              <span class="opcao__icone">${icone(f.icone, "ic--sm")}</span><span class="opcao__titulo pequeno">${Fomito.esc(f.nome)}</span>
            </button>`).join("")}
        </div>
      </div>
      ${r.forma ? CR.html(r.forma, eu, r.caixa) : ""}
      ${EP.campoValor(ep, r)}
      ${r.forma === "dinheiro" ? `
        <div class="campo"><label for="recebido">Valor recebido em dinheiro <span class="obrigatorio">*</span></label>
          ${Fomito.campoMoeda(`<input class="input num ${r.recebido ? "" : "input--pendente"}" id="recebido" inputmode="decimal" placeholder="Valor entregue pelo cliente" value="${r.recebido}">`)}
          <div class="notas" id="notasRecebido">${botoesNotas()}</div>
        </div>
        <div id="caixaTroco">${blocoTroco()}</div>` : ""}`;
  }

  function desenhar() {
    camada.innerHTML = `
      <div class="folha receber">
        <div class="folha__topo"><div class="pilha gap-2"><h2>Finalizar entrega #${p.num}</h2><span class="pequeno suave">${p.cliente} · ${p.bairro}</span></div><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
        ${ET.barra(etapas(), etapa)}
        <div class="receber__total"><span class="rotulo">${parte > 0 ? `Falta cobrar · o cliente já pagou ${moeda(parte)} na loja (${Fomito.esc(pedidos.textoFormas(p))})` : p.ajustePedido && !convenio ? `Valor a cobrar · pedido ${moeda(p.total)} com ${p.ajustePedido.tipo === "desconto" ? "desconto" : "acréscimo"} de ${moeda(p.ajustePedido.valor)}` : (ep ? Math.abs(ep.alvo - base) >= 0.005 : etapa !== "valor" && AV.mudou(aj, base)) ? `Valor combinado (pedido ${moeda(base)})` : "Valor do pedido"}</span><span class="preco">${moeda(ep ? ep.alvo : etapa === "valor" ? base : valor())}</span><span class="pequeno suave">Combinado: ${Fomito.esc(Fomito.nomeForma(p.pag))}${p.pag === "dinheiro" && p.troco ? `, troco para ${moeda(p.troco)}` : ""}</span></div>
        ${etapa === "valor" ? AV.html(aj, base) : etapa === "como" ? corpoComo() : ep ? corpoPartes() : `${convenio ? `<div class="aviso aviso--convenio">${icone("convenio", "ic--sm")}<span><b>Convênio:</b> não cobre nada. O valor vai para a conta do cliente na loja.</span></div>` : `${combinadaVale ? "" : `<div class="aviso">${icone("info", "ic--sm")}<span>A forma ${Fomito.esc(Fomito.nomeForma(p.pag))} foi desligada; escolha outra.</span></div>`}
        <div class="campo"><span class="rotulo-campo">Forma de pagamento utilizada</span>
          <div class="formas">
            ${Fomito.formasDoCanal("entrega").map((f) => `
              <button class="opcao ${r.forma === f.id ? "ativa" : ""}" data-forma="${f.id}">
                <span class="opcao__icone">${icone(f.icone, "ic--sm")}</span><span class="opcao__titulo pequeno">${Fomito.esc(f.nome)}</span>
              </button>`).join("")}
          </div>
        </div>
        ${CR.html(r.forma, eu, r.caixa)}
        ${parte > 0 || temValor ? "" : AV.html(aj, base)}`}
        ${r.forma === "dinheiro" ? `
          <div class="campo"><label for="recebido">Valor recebido em dinheiro <span class="obrigatorio">*</span></label>
            ${Fomito.campoMoeda(`<input class="input num ${r.recebido ? "" : "input--pendente"}" id="recebido" inputmode="decimal" placeholder="Valor entregue pelo cliente" value="${r.recebido}">`)}
            <div class="notas" id="notasRecebido">${botoesNotas()}</div>
          </div>
          <div id="caixaTroco">${blocoTroco()}</div>` : ""}`}
        ${etapa !== etapas()[0].id ? ET.voltar() : ""}
        <div id="areaConfirmar">${areaConfirmar()}</div>
      </div>`;
  }
  const atualizarParcial = () => {
    if ($("#caixaTroco", camada)) $("#caixaTroco", camada).innerHTML = blocoTroco();
    if ($("#notasRecebido", camada)) $("#notasRecebido", camada).innerHTML = botoesNotas();
    $("#areaConfirmar", camada).innerHTML = areaConfirmar();
    $("#recebido", camada)?.classList.toggle("input--pendente", !r.recebido);
    if (!ep) AV.atualizar(camada, aj, base);
  };
  desenhar();

  let enviando = false;
  async function confirmar() {
    if (etapa !== "pagamento" || problema() || enviando) return;
    if (ep) {
      /* Parte que não fecha a conta: fica na lista e a próxima forma recebe o que falta */
      if (!EP.coberto(ep)) {
        const fechou = EP.fecha(ep, r);
        const parte = EP.adicionar(ep, r, CR.agora().find((k) => k.id === r.caixa)?.nome);
        r.caixa = null;
        if (!fechou) {
          desenhar();
          return toast(`${moeda(parte.valor)} no ${Fomito.nomeForma(parte.forma).toLowerCase().replace(/^pix$/, "Pix")} adicionado. Falta receber ${moeda(EP.falta(ep))}.`, "check");
        }
        desenhar();
      }
      enviando = true;
      try { await pedidos.concluirEntrega(p.num, { pagamentos: EP.paraEnviar(ep), ajuste: ep.ajuste }); }
      catch (err) { return erroNaEntrega(err, camada); }
      finally { enviando = false; }
      camada.remove();
      versao = versaoAtual();
      render();
      const trocoP = EP.trocoTotal(ep);
      return toast(`Pedido #${p.num} entregue · recebido em ${ep.partes.length} ${ep.partes.length > 1 ? "formas" : "forma"}${trocoP ? ` · troco ${moeda(trocoP)}` : ""}`, "check");
    }
    enviando = true;
    const dinheiro = r.forma === "dinheiro";
    const recebido = dinheiro ? numero(r.recebido) : null;
    const troco = dinheiro ? arred(recebido - valor()) : null;
    const ajuste = convenio ? null : AV.paraEnviar(aj, base);
    try { await pedidos.concluirEntrega(p.num, { forma: r.forma, recebido, ajuste, caixa: convenio ? null : r.caixa }); }
    catch (err) { return erroNaEntrega(err, camada); } // ex.: a loja registrou o pagamento enquanto esta tela estava aberta
    finally { enviando = false; }
    camada.remove();
    versao = versaoAtual();
    render();
    toast(`Pedido #${p.num} entregue${ajuste ? ` · ${AV.rotuloMeio(AV.diferenca(aj, base))}` : ""}${troco ? ` · troco ${moeda(troco)}` : ""}`, "check");
  }

  camada.addEventListener("click", (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return camada.remove();
    const md = e.target.closest("[data-modo-pag]");
    if (md) { escolherModo(md.dataset.modoPag); desenhar(); return $("[data-forma]", camada)?.focus(); }
    const ir = e.target.closest("[data-etapa-ir]");
    if (ir && !enviando) { irPara(ir.dataset.etapaIr); return desenhar(); }
    if ((e.target.closest("[data-etapa-voltar]") || e.target.closest("[data-partes-sair]")) && !enviando) {
      const l = etapas().map((x) => x.id);
      irPara(l[Math.max(0, l.indexOf(etapa) - 1)]);
      return desenhar();
    }
    if (e.target.closest("[data-etapa-seguir]")) return seguir();
    const rem = e.target.closest("[data-parte-remover]");
    if (rem && ep) { ep.partes.splice(Number(rem.dataset.parteRemover), 1); return desenhar(); }
    const acao = ep || etapa === "como" ? null : AV.clique(e, aj);
    if (acao === "redesenhar") { desenhar(); return $("#ajusteCobrado", camada)?.focus(); }
    if (acao === "parcial") return atualizarParcial();
    const f = e.target.closest("[data-forma]");
    if (f) { r.forma = f.dataset.forma; r.recebido = ""; if (ep) ep.valor = ""; r.caixa = CR.acertar(r.caixa, r.forma, eu); desenhar(); return $("#valorParte, #recebido", camada)?.focus(); }
    const cx = e.target.closest("[data-caixa-receber]");
    if (cx) { r.caixa = Number(cx.dataset.caixaReceber); return desenhar(); }
    const nota = e.target.closest("[data-nota]");
    if (nota) { r.recebido = Number(nota.dataset.nota).toFixed(2).replace(".", ","); $("#recebido", camada).value = r.recebido; return atualizarParcial(); }
    if (e.target.closest("[data-confirmar]")) confirmar();
  });
  camada.addEventListener("input", (e) => {
    if (ep && e.target.id === "valorParte") { ep.valor = e.target.value; return atualizarParcial(); }
    if (!ep && AV.digitou(e, aj)) return atualizarParcial();
    if (e.target.id === "recebido") { r.recebido = e.target.value; atualizarParcial(); }
  });
  /* Etapa Valor → Como vai pagar */
  function seguir() {
    if (etapa !== "valor") return;
    const erro = !caixaAberto() ? problema() : AV.problema(aj, base);
    if (erro) return toast(erro, "info");
    etapa = "como";
    desenhar();
  }
  camada.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.matches("input")) (etapa === "valor" ? seguir() : confirmar()); });
}

/* ---------- 9. AVISOS E ATUALIZAÇÃO ----------
   A cada 3 segundos confere os pedidos. Pedido novo pronto:
   toca o som, vibra, mostra o aviso e (com permissão) a notificação do celular. */
/* Quadro de avisos (Lote 3B, alertas.js): som, notificação e "Manter a tela acesa", com aviso de teste */
const renderAvisoNotificacao = () => alertas.quadroAvisos($("#avisoNotificacao"), { quando: "um pedido ficar pronto para entrega" });

const versaoAtual = () => JSON.stringify(pedidos.entregas("preparo", "pronto", "rota", "concluido").map(({ num, status, motoboy }) => [num, status, motoboy]));
let versao = versaoAtual();
let conhecidos = new Set(prontos().map((p) => p.num));

const verificarMudancasMotoboy = () => {
  const agora = versaoAtual();
  if (agora === versao) return;
  versao = agora;
  const novos = prontos().filter((p) => !conhecidos.has(p.num));
  conhecidos = new Set(prontos().map((p) => p.num));
  if (novos.length) {
    novos.forEach((p) => estado.destacados.add(p.num));
    setTimeout(() => novos.forEach((p) => estado.destacados.delete(p.num)), 4000);
    const bairros = [...new Set(novos.map((p) => p.bairro))].join(", ");
    const titulo = novos.length > 1 ? `${novos.length} pedidos prontos para entrega` : `Pedido #${novos[0].num} pronto para entrega`;
    /* Uma tag por pedido (antes era sempre "pronto": o aviso novo trocava o anterior sem tocar) */
    alertas.avisar(titulo, `${bairros} · toque para ver`, `pronto-${novos.map((p) => p.num).join("-")}`);
    toast(`${titulo} · ${bairros}`, "sino");
  }
  render();
};
setInterval(verificarMudancasMotoboy, 3000);
/* O servidor avisa na hora quando algo muda (pedido novo, pronto, conta...): confere sem esperar os 3 s */
document.addEventListener("fomito:estado", verificarMudancasMotoboy);

/* ---------- 10. INÍCIO ---------- */
$("#simbolo").innerHTML = Fomito.config.simbolo(Fomito.config.ler().marca);
$("#nomeMotoboy").textContent = usuarioLogado?.perfil === "admin" ? `${eu} · Administrador` : eu;
$("#voltarPainel").hidden = usuarioLogado?.perfil !== "admin";
$("#btnSair").addEventListener("click", () => sessao.sair());
/* Menu do usuário ("Minha conta"): alterar a senha, sair de todos os aparelhos, ajuda e sair */
Fomito.conta.ligarMenu($("#btnConta"));

document.addEventListener("click", (e) => {
  const aba = e.target.closest("[data-aba]");
  if (aba) { estado.aba = aba.dataset.aba; render(); return scrollTo({ top: 0 }); }
  if (e.target.closest("[data-sair]")) return sair();
  const entregar = e.target.closest("[data-entregar]");
  if (entregar) return abrirRecebimento(Number(entregar.dataset.entregar));
  const bairro = e.target.closest("[data-bairro]");
  if (bairro) {
    const doBairro = prontos().filter((p) => p.bairro === bairro.dataset.bairro).map((p) => p.num);
    const todos = doBairro.every((n) => estado.selecionados.has(n));
    doBairro.forEach((n) => (todos ? estado.selecionados.delete(n) : estado.selecionados.add(n)));
    return render();
  }
  if (e.target.closest("a, button, .sobreposicao")) return;
  const card = e.target.closest("[data-selecionar]");
  if (card) {
    const n = Number(card.dataset.selecionar);
    estado.selecionados.has(n) ? estado.selecionados.delete(n) : estado.selecionados.add(n);
    render();
  }
});

renderAvisoNotificacao();
render();
renderAvisoTurno();
