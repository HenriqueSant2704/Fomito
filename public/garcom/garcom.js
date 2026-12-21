/* ==========================================================================
   FOMITO · TELA DO GARÇOM
   --------------------------------------------------------------------------
   Organização:
     1. Estado (mesas a partir das comandas compartilhadas)
     2. Lista de mesas e "Prontos para servir"
     3. Comanda da mesa
     4. Lançar itens
     5. Fechar conta (valor recebido obrigatório, troco e várias formas)
     6. Início
   ========================================================================== */

const { dados, moeda, icone, $, $$, toast, sessao, alertas } = Fomito;

/* Garçom e administrador podem usar as comandas */
const usuarioLogado = sessao.exigir("garcom", "atendente", "admin");
/* Etapa 4: a pessoa do painel (atendente) só usa as comandas com a permissão de Comandas (o servidor confere de novo).
   Sem ela, volta ao painel (embutida numa janela do painel, a janela fica com o aviso). */
/* Revisão do perfil Cozinha (07/12): sem "Ver valores dos pedidos", também volta (o app do garçom lança, serve e fecha a conta) */
if (usuarioLogado.perfil === "atendente" && (!Fomito.pode("tela.comandas") || !Fomito.veValores())) {
  if (window.top !== window) document.body.innerHTML = '<p style="padding:24px">Seu acesso não permite usar as comandas.</p>';
  else location.replace("../painel/");
  throw new Error("Acesso restrito às comandas.");
}

const novasProntas = new Set(); // rodadas que acabaram de ficar prontas (piscam)

/* ---------- 1. ESTADO ----------
   As comandas ficam em compartilhado/js/comandas.js: as mesmas que o
   cliente abre pelo QR Code da mesa e que o painel acompanha.
   status da mesa: "livre" | "ocupada" | "conta" (cliente pediu a conta) */
const { comandas } = Fomito;

let versaoComandas = JSON.stringify(comandas.abertas()); // para saber o que mudou em outro aparelho

function lerMesas() {
  return Array.from({ length: comandas.totalMesas() }, (_, i) => {
    const c = comandas.daMesa(i + 1);
    return {
      numero: i + 1,
      comanda: c,
      status: !c ? "livre" : c.pediuConta ? "conta" : "ocupada",
      pessoas: c?.pessoas || 0,
      desde: c ? Math.max(0, Math.round((Date.now() - c.abertaEm) / 60000)) : null,
      pelaMesa: c?.rodadas.some((r) => r.por === "qr"),
      naCozinha: c ? c.rodadas.filter((r) => r.status === "recebido" || r.status === "preparo").length : 0,
      paraServir: c ? c.rodadas.filter((r) => r.status === "pronto").length : 0,
    };
  });
}
let mesas = lerMesas();

const estado = { filtro: "todas", mesaAtual: null };

const totalMesa = (m) => (m.comanda ? comandas.totalComServico(m.comanda) : 0); // lote 9: com o serviço da mesa
/* Design (lote 2): a mesa pronta para pagar é "Pediu a conta", em azul, igual em Pedidos, Comandas e Frente de caixa */
const rotulo = { livre: "Livre", ocupada: "Ocupada", conta: "Pediu a conta" };
const corTag = { livre: "cinza", ocupada: "roxo", conta: "azul" };

/* ---------- 2. LISTA DE MESAS ---------- */
function renderFiltros() {
  const conta = (s) => mesas.filter((m) => s === "todas" || m.status === s).length;
  const filtros = [["todas", "Todas"], ["livre", "Livres"], ["ocupada", "Ocupadas"], ["conta", "Pediram a conta"]];
  $("#filtros").innerHTML = filtros
    .map(([id, nome]) => `<button class="chip-forma ${estado.filtro === id ? "ativo" : ""}" data-filtro="${id}" aria-pressed="${estado.filtro === id}">${nome}<span class="chip-forma__n">${conta(id)}</span></button>`)
    .join("");

  const ocupadas = mesas.filter((m) => m.status !== "livre").length;
  $("#resumoMesas").textContent = `${ocupadas} de ${mesas.length} mesas em atendimento`;
}

/* Os caixas do garçom (ele está em "quem usa"): o que tem agora em dinheiro, cartão e Pix */
function renderMinhaBolsa() {
  const el = $("#minhaBolsa");
  if (!el) return;
  el.innerHTML = Fomito.caixasReceber.htmlMeus(Fomito.estado.caixa?.meus || []);
}

function renderMesas() {
  renderMinhaBolsa();
  $("#grade").innerHTML = mesas
    .filter((m) => estado.filtro === "todas" || m.status === estado.filtro)
    .map((m) => `
      <button class="mesa mesa--${m.status} ${m.paraServir ? "mesa--servir" : ""} ${estado.mesaAtual === m.numero ? "selecionada" : ""}" data-mesa="${m.numero}">
        <span class="mesa__cabeca">
          <span><span class="mesa__rotulo">Mesa</span><span class="mesa__numero">${String(m.numero).padStart(2, "0")}</span></span>
          <span class="tag tag--${corTag[m.status]}">${rotulo[m.status]}</span>
        </span>
        <span class="mesa__rodape">
          ${m.status === "livre"
            ? `<span class="pequeno fraco">Disponível</span>`
            : `<span class="mesa__meta"><span>${icone("pessoas")}${m.pessoas}</span><span>${icone("relogio")}${m.desde} min</span>${m.naCozinha ? `<span class="mesa__cozinha">${icone("chama")}${m.naCozinha}</span>` : ""}${m.paraServir ? `<span class="mesa__servir">${icone("sino")}Servir</span>` : ""}</span><span class="mesa__valor">${moeda(totalMesa(m) - comandas.jaPagoAntes(m.comanda))}</span>`}
        </span>
      </button>`)
    .join("");
}

/* Pedidos das mesas que a cozinha marcou como prontos: o garçom leva e marca servido */
function rodadasProntas() {
  return comandas.abertas().flatMap((c) => c.rodadas.map((r, i) => ({ c, r, i }))).filter(({ r }) => r.status === "pronto")
    .sort((a, b) => (a.r.prontoEm || a.r.hora) - (b.r.prontoEm || b.r.hora));
}

function renderParaServir() {
  const lista = rodadasProntas();
  $("#paraServir").innerHTML = lista.length ? `
    <section class="servir">
      <div class="servir__topo"><span class="linha gap-8">${icone("sino", "ic--sm")}<b>Prontos para servir</b></span><span class="servir__qtd">${lista.length}</span></div>
      <div class="servir__lista">
        ${lista.map(({ c, r, i }) => `
          <div class="servir__item ${novasProntas.has(`${c.mesa}-${i}`) ? "servir__item--novo" : ""}">
            <div class="servir__mesa"><span class="pequeno">Mesa</span><strong>${String(c.mesa).padStart(2, "0")}</strong></div>
            <div class="pilha gap-2 flex-1 min-0">
              <span class="pequeno suave">${comandas.rotuloPedido(c, i)}${r.prontoEm ? ` · pronto às ${comandas.hora(r.prontoEm)}` : ""}</span>
              <span class="forte corta">${r.itens.map((it) => `${it.qtd}× ${it.nome || Fomito.produto(it.id).nome}`).join(", ")}</span>
            </div>
            <button class="btn btn--sucesso btn--sm" data-servir-pronto="${c.mesa},${i}">${icone("check", "ic--sm")} Marcar como servido</button>
          </div>`).join("")}
      </div>
    </section>` : "";
}

$("#paraServir").addEventListener("click", async (e) => {
  const b = e.target.closest("[data-servir-pronto]");
  if (!b) return;
  const [mesa, i] = b.dataset.servirPronto.split(",").map(Number);
  if (!Fomito.turno.conferir()) return;
  await comandas.statusRodada(mesa, i, "servido");
  atualizarTudo();
  toast(`Pedido servido na mesa ${mesa}. Fica aguardando o pagamento até fechar a conta.`, "check");
});

$("#filtros").addEventListener("click", (e) => {
  const f = e.target.closest("[data-filtro]");
  if (!f) return;
  estado.filtro = f.dataset.filtro;
  renderFiltros();
  renderMesas();
});

$("#grade").addEventListener("click", (e) => {
  const card = e.target.closest("[data-mesa]");
  if (!card) return;
  estado.mesaAtual = Number(card.dataset.mesa);
  renderMesas();
  renderComanda();
});

/* ---------- 3. COMANDA ----------
   Os itens aparecem por rodada (cada vez que a mesa pediu), dizendo se
   veio do QR Code da mesa ou do garçom e em que pé está na cozinha. */
/* Tirar item da conta: só atendente e administrador (o garçom pede para eles). Item já servido pede também
   "Cancelar pedidos e mesas" (decisão do dono de 07/12; o servidor recusa os outros, então a lixeira nem aparece) */
const podeTirar = ["admin", "atendente"].includes(usuarioLogado.perfil);
const podeTirarDa = (rodada) => podeTirar && (rodada.status !== "servido" || Fomito.pode("pedidos.cancelar"));
/* Cancelar um pedido da mesa ou a comanda toda: só quem tem "Cancelar pedidos" (o servidor recusa os outros, então o botão nem aparece).
   Lida a cada desenho: a permissão vem no /estado e pode mudar com a tela aberta. */
const podeCancelar = () => Fomito.pode("pedidos.cancelar");
const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
const MOTIVOS_TIRAR = ["Lançado por engano", "Cliente desistiu", "Item em falta na cozinha", "Item servido incorretamente", "Cortesia da casa"];

function abrirTirarItem(mesa, ri, ii) {
  const item = mesa.comanda?.rodadas[ri]?.itens[ii];
  if (!item) return;
  const nomeItem = item.nome || Fomito.produto(item.id)?.nome;
  const escolha = { qtd: item.qtd, motivo: "" };
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  document.body.appendChild(camada);
  const fechar = () => camada.remove();
  const render = () => {
    const valor = Math.round(item.preco * escolha.qtd * 100) / 100;
    camada.innerHTML = `
      <div class="folha tirar-folha" role="dialog" aria-label="Remover item da conta">
        <div class="folha__topo"><h2>Remover da conta</h2><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
        <div class="tirar-item__resumo">
          <span class="rotulo">Mesa ${String(mesa.numero).padStart(2, "0")} · ${comandas.rotuloPedido(mesa.comanda, ri)}</span>
          <strong>${item.qtd}× ${esc(nomeItem)}</strong>
          ${item.obs ? `<span class="pequeno suave">Obs.: ${esc(item.obs)}</span>` : ""}
        </div>
        ${item.qtd > 1 ? `
          <div class="entre tirar-item__qtd"><span>Quantidade a remover</span>
            <div class="qtd"><button data-q="-1" aria-label="Menos">${icone("menos", "ic--sm")}</button><b>${escolha.qtd}</b><button data-q="1" aria-label="Mais">${icone("mais", "ic--sm")}</button></div>
          </div>` : ""}
        <div class="campo"><label for="motivoTirar">Motivo <span class="obrigatorio">*</span></label>
          <div class="motivos-tirar">${MOTIVOS_TIRAR.map((t) => `<button class="motivo-tirar ${escolha.motivo === t ? "ativo" : ""}" data-motivo="${t}">${t}</button>`).join("")}</div>
          <input id="motivoTirar" class="input" placeholder="Ou informe o motivo" value="${esc(escolha.motivo)}" maxlength="200">
        </div>
        <div class="tirar-item__valor entre" title="Ficam registrados quem removeu o item, o horário e o motivo."><span>Valor retirado da conta</span><strong class="num">${moeda(-valor)}</strong></div>
        <button class="btn btn--perigo btn--bloco" data-ok ${escolha.motivo.trim() ? "" : "disabled"}>${icone("lixo", "ic--sm")} Remover ${escolha.qtd > 1 ? `${escolha.qtd} itens` : "o item"}</button>
      </div>`;
    const campo = $("#motivoTirar", camada);
    campo.oninput = () => { escolha.motivo = campo.value; $("[data-ok]", camada).disabled = !campo.value.trim(); };
  };
  render();
  camada.addEventListener("click", async (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return fechar();
    const q = e.target.closest("[data-q]");
    if (q) { escolha.qtd = Math.min(item.qtd, Math.max(1, escolha.qtd + Number(q.dataset.q))); return render(); }
    const mot = e.target.closest("[data-motivo]");
    if (mot) { escolha.motivo = mot.dataset.motivo; return render(); }
    if (e.target.closest("[data-ok]")) {
      const r = await Fomito.acao("POST", `/comandas/${mesa.numero}/rodadas/${ri}/itens/${ii}/tirar`, { qtd: escolha.qtd, motivo: escolha.motivo.trim() });
      fechar();
      atualizarTudo();
      toast(r?.liberada ? `Mesa ${mesa.numero} liberada: a conta ficou sem itens` : `${nomeItem} retirado da conta da mesa ${mesa.numero}`, "check");
    }
  });
}

function renderComanda() {
  const m = mesas[estado.mesaAtual - 1];
  const c = m.comanda;
  const painel = $("#comanda");
  painel.classList.add("aberta");

  const itensHtml = c
    ? c.rodadas.map((r, i) => {
        const st = comandas.STATUS[r.status];
        return `
          <div class="rodada-garcom">
            <div class="entre">
              <span class="forte pequeno">${comandas.rotuloPedido(c, i)} · ${comandas.hora(r.hora)}</span>
              <span class="tag tag--${st.cor}">${st.nome}</span>
            </div>
            <span class="quem-pediu pequeno">${icone(r.por === "qr" ? "grade" : "usuario", "ic--sm")}<span>${r.por === "qr" ? `Pedido de <b>${esc(r.nome || "cliente")}</b> pelo QR da mesa` : (r.por === "caixa" ? `Lançado pelo caixa${r.quem ? ` (<b>${esc(r.quem)}</b>)` : ""}` : `Lançado pelo garçom${r.quem ? ` <b>${esc(r.quem)}</b>` : ""}`)}</span></span>
            ${r.itens.map((item, j) => {
              const p = Fomito.produto(item.id) || { nome: item.nome, fotos: [] };
              return `
                <div class="linha-item">
                  ${Fomito.foto(p, 40)}
                  <div class="linha-item__info"><div class="forte">${item.fracao ? "" : `${item.qtd}× `}${esc(item.nome || p.nome)}</div>${Fomito.ajustesItemHtml(item)}</div>
                  <span class="preco">${moeda(comandas.precoItem(item))}</span>
                  ${podeTirarDa(r) ? `<button class="btn-icone btn-icone--sm tirar-item" data-tirar-item="${i}:${j}" aria-label="Remover ${esc(item.nome || p.nome)} da conta" title="Remover da conta">${icone("lixo", "ic--sm")}</button>` : ""}
                </div>`;
            }).join("")}
            ${r.status === "pronto" ? `<button class="btn btn--sucesso btn--sm" data-servir="${i}">${icone("check", "ic--sm")} Marcar como servido</button>` : ""}
            ${podeCancelar() ? `<button class="link pequeno cancelar-rodada" data-cancelar-rodada="${i}">${c.rodadas.length > 1 ? `Cancelar o ${comandas.rotuloPedido(c, i)}` : "Cancelar este pedido"}</button>` : ""}
          </div>`;
      }).join("")
    : `<div class="comanda__vazia estado-vazio"><span class="estado-vazio__icone">${icone("pedidos", "ic--lg")}</span><p class="suave" title="A comanda é aberta quando o cliente faz o pedido pelo QR Code ou quando o primeiro pedido é lançado.">Mesa livre.</p></div>`;

  painel.innerHTML = `
    <div class="comanda__topo">
      <div class="pilha">
        <span class="rotulo">Comanda</span>
        <h2>Mesa ${String(m.numero).padStart(2, "0")}</h2>
        <span class="pequeno suave">${!c ? "Mesa livre" : `${c.nome ? esc(c.nome) + " · " : ""}${m.pessoas} pessoas · aberta às ${comandas.hora(c.abertaEm)}`}</span>
        ${c?.telefone ? `<a class="pequeno link alinha-centro gap-4" style="display:inline-flex" href="tel:${c.telefone}">${icone("telefone", "ic--sm")}<span>${Fomito.mascaraTelefone(c.telefone)}</span></a>` : ""}
        ${c && comandas.integrantes(c).length > 1 ? `<span class="pequeno suave">Pediram: ${comandas.integrantes(c).map(esc).join(", ")}</span>` : ""}
        ${c?.palavra ? `<span class="palavra-mesa pequeno">${icone("cadeado", "ic--sm")}<span>Palavra-chave: <b>${esc(c.palavra)}</b></span><button class="link pequeno" data-trocar-palavra>Trocar</button></span>` : ""}
        ${c?.palavraTrancada ? `<span class="palavra-mesa pequeno">${icone("cadeado", "ic--sm")}<span>Palavra-chave: <i>com o cliente</i></span><button class="link pequeno" data-liberar-palavra>Digitar</button><button class="link pequeno" data-trocar-palavra>Trocar</button></span>` : ""}
      </div>
      <span class="tag tag--${corTag[m.status]}">${rotulo[m.status]}</span>
      <button class="btn-icone comanda__fechar-painel" id="voltarMesas" aria-label="Voltar">${icone("voltar")}</button>
    </div>
    ${m.status === "conta" && contaPeloCliente(c) ? `<div class="aviso aviso--conta">${icone("conta", "ic--sm")}<span>O cliente pediu a conta pelo celular.</span></div>` : ""}
    <div class="comanda__itens">${itensHtml}${blocoJaPagaram(c)}</div>
    <div class="comanda__rodape">
      <div class="entre"><span class="forte">${c?.partesPagas?.length || comandas.jaPagoAntes(c) ? "Falta pagar na mesa" : "Total da mesa"}</span><span class="preco comanda__total">${moeda(totalMesa(m) - comandas.jaPagoAntes(c))}</span></div>
      ${podeCancelar() && c ? `<button class="link pequeno cancelar-comanda" data-cancelar-comanda title="Para a comanda aberta por engano">${icone("lixo", "ic--sm")} Cancelar comanda</button>` : ""}
      ${blocoMandarCaixa(c)}
      ${c && comandas.faltaServir(c).length ? `<p class="pequeno falta-servir__nota">${icone("relogio", "ic--sm")}<span>${comandas.faltaServir(c).length === 1 ? "Falta servir 1 pedido" : `Faltam servir ${comandas.faltaServir(c).length} pedidos`}. A conta só fecha depois que tudo for servido.</span></p>` : ""}
      <div class="comanda__acoes">
        <button class="btn btn--contorno" id="btnLancar">${icone("mais", "ic--sm")} Lançar itens</button>
        ${recebendoNoCaixa(c)
          ? `<button class="btn btn--primario" id="btnFechar" disabled title="A conta desta mesa está sendo recebida na Frente de caixa">Em recebimento no caixa (${esc(recebendoNoCaixa(c).por)})</button>`
          : `<button class="btn btn--primario" id="btnFechar" ${c ? "" : "disabled"}>Fechar conta</button>`}
      </div>
    </div>`;

  /* Sem caixa aberto (ajuste 61): não lança nem fecha. Lançar pede o caixa de hoje. */
  $("#btnLancar").onclick = async () => {
    /* Dentro do painel (computador): abre a MESMA janela do "Lançar pedido" do painel, já nesta mesa */
    if (document.body.classList.contains("embutido") && typeof window.parent?.abrirLancarPedido === "function") return window.parent.abrirLancarPedido({ mesa: m.numero });
    if (!Fomito.turno.conferir({ novo: true })) return;
    /* Comanda aberta pelo cliente: garçom e atendente perguntam a palavra-chave antes de lançar (o administrador não) */
    if (m.comanda?.palavraTrancada && !(await comandas.liberarEquipe(m.numero))) return;
    atualizarTudo();
    abrirLancamento(mesas[m.numero - 1]);
  };
  $("#btnFechar").onclick = () => Fomito.turno.conferir() && abrirFechamento(m);
  $("#voltarMesas").onclick = () => painel.classList.remove("aberta");
  painel.onclick = async (e) => {
    if (e.target.closest("[data-trocar-palavra]")) return trocarPalavra(m);
    /* Lote 10: manda a conta para o caixa (a mesa sobe em Contas para receber da Frente de caixa) ou desfaz o envio */
    const mandar = e.target.closest("[data-mandar-caixa]");
    if (mandar) {
      const sim = mandar.dataset.mandarCaixa === "1";
      await comandas.pedirConta(m.numero, sim);
      atualizarTudo();
      return toast(sim ? `${comandas.mesaTexto(m.numero)} enviada ao caixa` : `Envio da ${comandas.mesaTexto(m.numero).toLowerCase()} ao caixa desfeito`, sim ? "conta" : "check");
    }
    if (e.target.closest("[data-liberar-palavra]")) { if (await comandas.liberarEquipe(m.numero)) atualizarTudo(); return; }
    const cancelarRodada = e.target.closest("[data-cancelar-rodada]");
    const cancelarTudo = e.target.closest("[data-cancelar-comanda]");
    if (cancelarRodada || cancelarTudo) {
      const r = await comandas.cancelar({ mesa: m.numero, rodada: cancelarRodada ? Number(cancelarRodada.dataset.cancelarRodada) : null });
      if (!r) return;
      atualizarTudo();
      return toast(r.liberada ? `Mesa ${m.numero} liberada: a comanda foi cancelada` : `Pedido da mesa ${m.numero} cancelado`, "check");
    }
    const tirar = e.target.closest("[data-tirar-item]");
    if (tirar) { const [ri, ii] = tirar.dataset.tirarItem.split(":").map(Number); return abrirTirarItem(m, ri, ii); }
    const servir = e.target.closest("[data-servir]");
    if (!servir || !Fomito.turno.conferir()) return;
    await comandas.statusRodada(m.numero, Number(servir.dataset.servir), "servido");
    atualizarTudo();
    toast(`Pedido servido na mesa ${m.numero}. Fica aguardando o pagamento até fechar a conta.`, "check");
  };
}

/* Palavra-chave da comanda: quem lê o QR da mesa e quer pedir numa comanda já aberta precisa dela.
   Garçom, atendente e administrador veem e podem trocar (o cliente esqueceu, ou alguém de fora ficou sabendo). */
async function trocarPalavra(m) {
  const atual = m.comanda?.palavra || "";
  const sabe = !!atual;
  const r = await Fomito.dialogo({
    titulo: `Palavra-chave · Mesa ${String(m.numero).padStart(2, "0")}`,
    texto: `${sabe ? `A palavra atual é <b>${esc(atual)}</b>. ` : "Use esta opção quando o cliente esquecer a palavra. "}Informe a nova palavra ou deixe o campo em branco para sortear outra. Quem já faz pedidos nesta comanda continua normalmente. A troca fica registrada com o nome de quem a fez.`,
    campos: [{ id: "palavra", rotulo: "Nova palavra-chave", placeholder: "Deixe em branco para sortear", max: 15,
      validar: (v) => (v && !/^[A-Za-zÀ-ú0-9]{3,15}$/.test(v) ? "Use uma palavra de 3 a 15 letras ou números, sem espaços." : "") }],
    confirmar: "Trocar palavra", cancelar: "Cancelar", perigo: false,
  });
  if (!r) return;
  const c = await comandas.trocarPalavra(m.numero, r.palavra);
  atualizarTudo();
  avisoPalavra(m.numero, c.palavra, true);
}
function avisoPalavra(mesa, palavra, trocada = false) {
  Fomito.dialogo({
    titulo: trocada ? "Palavra-chave trocada" : `Comanda da mesa ${mesa} aberta`,
    topo: `<div class="palavra-destaque"><span class="rotulo">Palavra-chave da mesa ${mesa}</span><strong>${esc(palavra)}</strong></div>`,
    texto: "Informe esta palavra ao cliente. Ela é necessária para fazer pedidos pelo QR Code desta mesa na mesma comanda.",
    confirmar: "Pronto", cancelar: "", perigo: false, // Design (lote 2): sem "Fechar" ao lado de "Pronto" (o ✕ continua no topo)
  });
}

/* ---------- 4. LANÇAR ITENS ---------- */
/* Os itens são LINHAS, como a sacola do cliente (Fomito.personalizar), igual ao "Lançar pedido" do painel:
     • "Adicionar" põe UM item SEPARADO a cada toque (cada um pode ser personalizado à parte);
     • "Personalizar" fica SÓ no item já adicionado, em "Itens do pedido" (Miguel, 02/12);
     • "Itens do pedido" (embaixo da lista) mostra cada item com a foto e − / +: o + repete a personalização dele.
   Dentro do painel (computador) o "Lançar itens" abre a janela do "Lançar pedido" do painel (pedido.js). */
function abrirLancamento(mesa) {
  const linhas = [];               // [{ id, qtd, extras, sem, obs }]
  const P = Fomito.personalizar;
  const novaLinha = (l) => linhas.push({ id: l.id, qtd: l.qtd || 1, extras: [...(l.extras || [])], sem: [...(l.sem || [])], obs: String(l.obs || "").trim(), ...(l.escolha ? { escolha: l.escolha } : {}), ...(l.tam ? { tam: l.tam } : {}) });
  const esc = (t) => String(t).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  /* Promoção (07/12): a aba "Promoções" primeiro, quando há item em promoção (dados.js: categoriasDoLancar) */
  let categoria = Fomito.categoriasDoLancar()[0]?.id || dados.categorias[0].id;
  let busca = "";
  /* Mesa sem comanda (o cliente não usou o QR): antes dos itens, o garçom anota o NOME
     (obrigatório) e o celular (opcional). Fica só nesta comanda: não vira cadastro de cliente. */
  const cliente = { nome: "", telefone: "" };
  let etapa = mesa.comanda?.nome ? "itens" : "nome";
  const nomeValido = () => cliente.nome.trim().length >= 2;
  const telDigitos = () => cliente.telefone.replace(/\D/g, "");
  const telValido = () => !telDigitos() || [10, 11].includes(telDigitos().length);

  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  document.body.appendChild(camada);

  function renderNome() {
    camada.innerHTML = `
      <div class="folha lancar">
        <div class="folha__topo"><div class="pilha gap-0"><span class="rotulo">Abrir comanda</span><h2>Mesa ${String(mesa.numero).padStart(2, "0")}</h2></div><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
        <div class="campo"><label for="cmdNome" title="Pergunte o nome de quem está fazendo o pedido. A comanda fica registrada no nome dessa pessoa.">Nome do cliente</label><input id="cmdNome" class="input" placeholder="Ex.: Lucas" maxlength="60" autocomplete="off" value="${esc(cliente.nome)}"></div>
        <div class="campo"><label for="cmdTel" title="Usado apenas para contato com o cliente. Não cria cadastro.">Celular <span class="fraco">(opcional)</span></label><input id="cmdTel" class="input" inputmode="tel" placeholder="(17) 90000-0000" value="${esc(cliente.telefone)}"></div>
        <button class="btn btn--primario btn--bloco" data-continuar ${nomeValido() && telValido() ? "" : "disabled"}>Escolher os itens</button>
      </div>`;
    setTimeout(() => camada.querySelector("#cmdNome")?.focus(), 50);
  }

  /* Busca (10/12, pedido do Miguel): igual ao "Lançar pedido" do painel. Com texto, procura em TODAS as categorias
     (nome e descrição, sem ligar para acento; quem tem no nome vem antes); tocar numa categoria limpa a busca. Ao digitar, só a lista é redesenhada
     (o teclado do celular não fecha). */
  function listaProdutos() {
    const termo = Fomito.paraBusca(busca);
    /* Quem tem a palavra no NOME vem primeiro (ex.: "coca" mostra a Coca-Cola antes da porção que cita coca na descrição) */
    const noNome = (p) => Fomito.paraBusca(p.nome).includes(termo) ? 0 : 1;
    const produtos = termo
      ? dados.produtos.filter((p) => !p.esgotado && Fomito.vendeSozinho(p) && Fomito.paraBusca(`${p.nome} ${p.desc || ""}`).includes(termo)).sort((a, b) => noNome(a) - noNome(b))
      : Fomito.produtosDoLancar(categoria);
    return produtos.map((p) => {
      const noPedido = linhas.filter((l) => l.id === p.id).reduce((s, l) => s + l.qtd, 0);
      /* Com tamanhos (ex.: suco 300 ml / 1 litro): um botão por tamanho, já com o preço */
      const tamanhos = Fomito.escolheTamanho(p) ? Fomito.tamanhosDo(p) : [];
      return `
      <div class="lancar__produto ${noPedido ? "tem" : ""} ${tamanhos.length ? "lancar__produto--tamanhos" : ""}">
        ${Fomito.foto(p, 44)}
        <div style="flex:1;min-width:0"><div class="forte">${p.nome}${Fomito.etiquetaPromocao(p)}</div><span class="pequeno suave num">${Fomito.temTamanhos(p) && !tamanhos.length ? `${esc(Fomito.textoTamanhos(p))} · ` : ""}${Fomito.precoVitrine(p)}${noPedido ? ` · <b class="lancar__no-pedido">${noPedido} no pedido</b>` : ""}</span>
</div>
        ${tamanhos.length ? `<div class="lancar__tamanhos">${tamanhos.map((t) => `<button class="btn btn--contorno btn--sm" data-adicionar="${p.id}" data-tam="${esc(t.id)}">${icone("mais", "ic--sm")} ${esc(Fomito.nomeTamanho(t))} <span class="num suave">${moeda(Fomito.precoDoTamanho(p, t))}</span></button>`).join("")}</div>`
          : `<button class="btn btn--contorno btn--sm" data-adicionar="${p.id}">${icone("mais", "ic--sm")} Adicionar</button>`}
      </div>`;
    }).join("") || `<p class="pequeno fraco centro lancar__nada">Nenhum produto encontrado.</p>`;
  }

  function render() {
    if (etapa === "nome") return renderNome();
    categoria = Fomito.abaDoLancar(categoria); // promoção (07/12): a aba Promoções some quando a promoção é desligada
    /* Redesenhar não volta as listas para o topo */
    const rolagem = camada.querySelector(".lancar__lista")?.scrollTop || 0;
    const rolagemItens = camada.querySelector(".lancar__itens")?.scrollTop || 0;
    const qtdTotal = linhas.reduce((s, l) => s + l.qtd, 0);
    const valorTotal = linhas.reduce((s, l) => s + P.preco(l), 0);
    const nomeComanda = mesa.comanda?.nome || cliente.nome.trim();
    camada.innerHTML = `
      <div class="folha lancar">
        <div class="folha__topo"><div class="pilha gap-0"><h2>Lançar itens · Mesa ${String(mesa.numero).padStart(2, "0")}</h2>${nomeComanda ? `<span class="pequeno suave">Comanda de ${esc(nomeComanda)}${!mesa.comanda ? ` · <button class="link pequeno" data-trocar-nome>trocar</button>` : ""}</span>` : ""}</div><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
        <nav class="abas">${Fomito.categoriasDoLancar().map((c) => `<button class="aba ${!busca.trim() && c.id === categoria ? "ativo" : ""}" data-cat="${Fomito.esc(c.id)}">${Fomito.esc(c.nome)}</button>`).join("")}</nav>
        <label class="lancar__busca">${icone("busca", "ic--sm")}<input id="lancarBusca" type="search" placeholder="Buscar produto" value="${esc(busca)}" autocomplete="off" enterkeyhint="search" aria-label="Buscar produto">${busca ? `<button class="lancar__busca-limpar" data-limpar-busca aria-label="Limpar a busca">${icone("fechar", "ic--sm")}</button>` : ""}</label>
        <div class="lancar__lista">${listaProdutos()}</div>
        <div class="lancar__bloco-itens">
          <span class="rotulo">Itens do pedido${qtdTotal ? ` · ${qtdTotal}` : ""}</span>
          ${linhas.length ? `<div class="lancar__itens">
            ${linhas.map((l, j) => {
              const p = Fomito.produto(l.id);
              return `
              <div class="lancar__item" data-item="${j}">
                ${Fomito.foto(Fomito.comFotoDoTamanho(p, l.tam), 40)}
                <div style="flex:1;min-width:0">
                  <span class="forte">${esc(Fomito.nomeComTamanho(p, l.tam))}</span> <span class="pequeno suave num">${moeda(P.preco(l))}</span>
                  ${Fomito.ajustesItemHtml(l)}
                  <button class="link pequeno link-editar" data-editar-linha="${j}" aria-label="${P.simples(l) ? "Personalizar" : "Editar"} ${esc(Fomito.nomeComTamanho(p, l.tam))}">${icone("editar", "ic--sm")}${P.simples(l) ? "Personalizar" : "Editar"}</button>
                </div>
                <div class="qtd qtd--sm"><button data-linha-qtd="${j},-1" aria-label="Diminuir">${icone(l.qtd === 1 ? "lixo" : "menos", "ic--sm")}</button><span>${l.qtd}</span><button data-linha-qtd="${j},1" aria-label="Aumentar">${icone("mais", "ic--sm")}</button></div>
              </div>`;
            }).join("")}
          </div>` : `<p class="pequeno fraco lancar__vazio">Toque em <b>Adicionar</b> para incluir um item por vez. Para retirar ingredientes ou incluir adicionais, toque em <b>Personalizar</b> no item.</p>`}
        </div>
        <button class="btn btn--primario btn--bloco" data-enviar ${qtdTotal ? "" : "disabled"}>${soSemCozinha(linhas) ? "Enviar pedido" : "Enviar para a cozinha"}${qtdTotal ? ` · ${qtdTotal} ${qtdTotal > 1 ? "itens" : "item"} · ${moeda(valorTotal)}` : ""}</button>
      </div>`;
    const lista = camada.querySelector(".lancar__lista");
    if (lista) lista.scrollTop = rolagem;
    const itens = camada.querySelector(".lancar__itens");
    if (itens) itens.scrollTop = rolagemItens;
  }
  /** O item que acabou de entrar: rola a lista "Itens do pedido" até ele e pisca de leve */
  function mostrarItem(j) {
    const itens = camada.querySelector(".lancar__itens");
    const item = camada.querySelector(`.lancar__item[data-item="${j}"]`);
    if (!itens || !item) return;
    const r = item.getBoundingClientRect(), caixa = itens.getBoundingClientRect();
    if (r.bottom > caixa.bottom) itens.scrollTop += r.bottom - caixa.bottom + 4;
    item.classList.add("lancar__item--chegou");
  }

  /* Personalizar: lanche novo (produto) ou editar um item da rodada que ainda não foi enviada (muda só aquele item,
     no mesmo lugar). A janela (Fomito.personalizar.abrir) abre já preenchida e o botão vira "Salvar alterações · R$ X";
     Cancelar, ✕ ou Esc deixam o item como estava. Itens iguais continuam em linhas separadas na tela e vão juntos
     para a cozinha (paraEnviar). Os itens já enviados seguem com "Remover da conta" (abrirTirarItem). */
  async function personalizar({ id, indice = null, tam = null }) {
    const atual = indice != null ? linhas[indice] : tam ? { qtd: 1, tam } : null; // tam: tocou num tamanho e ainda falta escolher (ex.: o espeto)
    /* Esgotou depois de entrar na rodada: não abre a janela (a cozinha recusaria ao enviar); fica só remover (− até a lixeira) */
    const produto = indice != null && Fomito.produto(atual.id);
    if (produto?.esgotado) return toast(Fomito.avisoEsgotado(produto), "info");
    const r = await P.abrir(indice != null ? atual.id : id, atual);
    if (!r || !camada.isConnected) return;
    if (indice != null) linhas[indice] = r;
    else novaLinha(r);
    render();
    if (indice == null) mostrarItem(linhas.length - 1);
  }
  render();

  /* Enter no "Abrir comanda" passa para os itens (se o nome e o celular estiverem certos) */
  camada.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && etapa === "nome" && nomeValido() && telValido()) { e.preventDefault(); etapa = "itens"; render(); }
  });

  camada.addEventListener("input", (e) => {
    if (e.target.id === "cmdNome" || e.target.id === "cmdTel") {
      cliente[e.target.id === "cmdNome" ? "nome" : "telefone"] = e.target.value;
      camada.querySelector("[data-continuar]").disabled = !(nomeValido() && telValido());
      return;
    }
    if (e.target.id === "lancarBusca") {
      busca = e.target.value;
      const lista = camada.querySelector(".lancar__lista");
      lista.innerHTML = listaProdutos();
      lista.scrollTop = 0;
      camada.querySelectorAll("[data-cat]").forEach((b) => b.classList.toggle("ativo", !busca.trim() && b.dataset.cat === categoria));
      const rotulo = e.target.closest(".lancar__busca");
      const limpar = rotulo.querySelector("[data-limpar-busca]");
      if (busca && !limpar) rotulo.insertAdjacentHTML("beforeend", `<button class="lancar__busca-limpar" data-limpar-busca aria-label="Limpar a busca">${icone("fechar", "ic--sm")}</button>`);
      if (!busca && limpar) limpar.remove();
    }
  });
  camada.addEventListener("click", async (e) => {
    /* Fechou a janela de lançar: a chave guardada da rodada (Lote 3C) vai junto */
    if (e.target === camada || e.target.closest("[data-fechar]")) {
      /* Segunda revisão: com o envio no ar a janela não fecha (a chave guardada precisa valer no próximo toque) */
      if (Fomito.enviandoChave(`rodada-${mesa.numero}`)) return toast("Aguarde: o pedido ainda está sendo enviado.", "info");
      comandas.esquecerRodada(mesa.numero);
      return camada.remove();
    }
    if (e.target.closest("[data-continuar]")) { etapa = "itens"; return render(); }
    if (e.target.closest("[data-trocar-nome]")) { etapa = "nome"; return render(); }
    const cat = e.target.closest("[data-cat]");
    if (cat) { categoria = cat.dataset.cat; busca = ""; return render(); }
    if (e.target.closest("[data-limpar-busca]")) { e.preventDefault(); busca = ""; render(); return camada.querySelector("#lancarBusca")?.focus(); }
    const add = e.target.closest("[data-adicionar]");
    if (add) {
      const id = Number(add.dataset.adicionar);
      const p = Fomito.produto(id);
      const tam = add.dataset.tam || Fomito.tamanhoQueSobrou(p); // botão do tamanho (ex.: suco 300 ml)
      if (Fomito.temEscolha(p) || (!tam && Fomito.escolheTamanho(p))) return personalizar({ id, tam }); // ex.: jantinha: escolher o espeto
      novaLinha({ id, qtd: 1, ...(tam ? { tam } : {}) });
      render();
      return mostrarItem(linhas.length - 1);
    }
    const lq = e.target.closest("[data-linha-qtd]");
    if (lq) { const [j, passo] = lq.dataset.linhaQtd.split(",").map(Number); P.mudarQtd(linhas, j, passo); return render(); }
    const ed = e.target.closest("[data-editar-linha]");
    if (ed) return personalizar({ indice: Number(ed.dataset.editarLinha) });
    if (e.target.closest("[data-enviar]")) {
      const itens = P.paraEnviar(linhas);
      const prontos = soSemCozinha(linhas); // Lote 10: só itens sem cozinha já entram prontos para servir
      const abriu = !mesa.comanda;
      const c = await comandas.lancar(mesa.numero, itens, mesa.comanda?.nome ? {} : { nome: cliente.nome.trim(), telefone: telDigitos() });
      camada.remove();
      atualizarTudo();
      /* Lote 3C: o servidor devolveu a rodada que JÁ estava lançada (reenvio depois de "sem resposta") */
      if (c?.repetida) return toast(Fomito.textoRepetido(c), "info");
      /* Comanda nova: o garçom passa a palavra-chave para o cliente (quem pedir pelo QR da mesa vai precisar dela) */
      if (abriu && c?.palavra) avisoPalavra(mesa.numero, c.palavra);
      else toast(prontos ? `Pedido da mesa ${mesa.numero} registrado: pronto para servir` : `Pedido da mesa ${mesa.numero} enviado para a cozinha`, prontos ? "check" : "chama");
    }
  });
}

/* ---------- 5. FECHAR CONTA ----------
   Regras para o restaurante ter controle do caixa:
     • em dinheiro, o "valor recebido" é OBRIGATÓRIO e o troco é calculado;
     • dá para pagar em mais de uma forma (ex.: parte no Pix, parte em dinheiro);
     • a mesa só é liberada quando o total foi pago;
     • cada pagamento entra no caixa do dia (Painel › Caixa);
     • "Cobrar outro valor" (item 20): desconto ou valor a mais autorizado, com motivo.
       A conta passa a ser o valor cobrado e o motivo fica no caixa e no fechamento. */
const arred = (n) => Math.round(n * 100) / 100;
const numero = (texto) => Fomito.valor(texto); // aceita "50,00" e "50.00"

/* Lote 10 (decisão do dono): "Mandar para o caixa". Quem pediu a conta: o cliente pelo celular (sem contaPedidaPor nas
   comandas antigas) ou a equipe (garçom). A mesa sobe para o topo de Contas para receber, na Frente de caixa. */
/* Lote 10: o pedido só tem itens sem "Vai para a cozinha" (bebidas): entra pronto para servir */
const soSemCozinha = (linhas) => linhas.length > 0 && linhas.every((l) => Fomito.produto(l.id)?.cozinha === false);
/* Rodadas prontas já avisadas (revisão do lote 10): a chave é a mesa, a hora e a origem da rodada, e não a posição,
   que muda quando uma rodada é cancelada (antes, a rodada seguinte avisava de novo) */
const chaveRodada = (c, r) => `${c.mesa}|${r.hora}|${r.por}|${r.semCozinha ? "s" : "c"}`;
const prontosAvisados = new Set();
/* Ao abrir a tela, o que já estava pronto não avisa de novo */
comandas.abertas().forEach((c) => c.rodadas.forEach((r) => { if (r.status === "pronto") prontosAvisados.add(chaveRodada(c, r)); }));
const contaPeloCliente = (c) => !c?.contaPedidaPor || c.contaPedidaPor.tipo === "cliente";
/* Garçom embutido no painel (computador do caixa): sem "Mandar para o caixa" (a pessoa já está no caixa) */
function blocoMandarCaixa(c) {
  if (!c || recebendoNoCaixa(c) || document.body.classList.contains("embutido")) return "";
  if (!c.pediuConta) return `<button class="btn btn--contorno btn--bloco" data-mandar-caixa="1">${icone("conta", "ic--sm")} Mandar para o caixa</button>`;
  const h = c.contaPedidaEm ? comandas.hora(c.contaPedidaEm) : "";
  const texto = contaPeloCliente(c) ? `Conta pedida pelo cliente${h ? ` às ${h}` : ""}` : `Enviado ao caixa${h ? ` às ${h}` : ""}${c.contaPedidaPor?.quem ? ` por ${esc(c.contaPedidaPor.quem)}` : ""}`;
  return `<div class="mandar-caixa pequeno">${icone("check", "ic--sm")}<span>${texto}</span><button class="link pequeno" data-mandar-caixa="0">Desfazer</button></div>`;
}

/* Etapa 3: a conta da mesa está sendo recebida na Frente de caixa por OUTRA pessoa (o servidor só manda o aviso
   enquanto vale). "Fechar conta" fica desativado; o servidor também recusa (409). */
function recebendoNoCaixa(c) {
  const r = c?.recebendo;
  const eu = Fomito.estado.sessao?.usuario || usuarioLogado.usuario;
  return r && r.quem !== eu ? r : null;
}

/* Conta separada por pessoa (11/12): quem já pagou a sua parte desta mesa */
function blocoJaPagaram(c, titulo = "Já pagaram separado") {
  const partes = c?.partesPagas || [];
  const nomes = Fomito.caixa.FORMAS_TODAS;
  /* Parte paga antes (18/12): ex.: metade no Pix agora e o resto depois */
  const antes = c?.parteAntes?.pagamentos || [];
  const blocoAntes = antes.length ? `<div class="ja-pagaram">
    <span class="rotulo">Já pago antes</span>
    ${antes.map((p) => `<div class="pago">${icone("check", "ic--sm")}<span class="flex1">${esc(nomes[p.forma] || p.forma)} <span class="pequeno suave">· ${comandas.hora(p.em)}${p.por ? ` · ${esc(p.por)}` : ""}</span></span><b class="num">${moeda(p.valor)}</b></div>`).join("")}
  </div>` : "";
  if (!partes.length) return blocoAntes;
  return `${blocoAntes}<div class="ja-pagaram">
    <span class="rotulo">${titulo}</span>
    ${partes.map((p) => `<div class="pago">${icone("check", "ic--sm")}<span class="flex1">${esc(p.pessoa || "Uma pessoa")} <span class="pequeno suave">· ${comandas.hora(p.em)}${(p.formas || []).length ? ` · ${[...new Set(p.formas)].map((f) => nomes[f] || f).join(" + ")}` : ""}</span></span><b class="num">${moeda(p.valor)}</b></div>`).join("")}
  </div>`;
}

/**
 * Ainda falta servir (decisão do dono, 12/12): "a comanda tem que ser fechada quando o produto foi servido".
 * Abre no lugar do Fechar conta quando algum pedido da mesa ainda não foi servido: mostra quais, em que pé estão e o que
 * fazer. O pedido pronto tem "Marcar como servido" aqui mesmo; servido o último, abre o fechamento. Quem já foi servido
 * pode pagar a sua parte (Separar por pessoa). Cliente desistiu ou foi embora: tirar o item da conta (lixeira).
 */
function abrirFaltaServir(mesa) {
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  document.body.appendChild(camada);
  const embutido = document.body.classList.contains("embutido");
  const oQueFazer = {
    recebido: embutido ? "Aceite o pedido em Pedidos para ele ir para a cozinha." : "O restaurante ainda precisa aceitar este pedido.",
    preparo: "Quando a cozinha marcar como pronto, leve à mesa e marque como servido.",
    pronto: "Leve à mesa e toque em Marcar como servido.",
  };
  const atual = () => mesas[mesa.numero - 1] || mesa;

  function render() {
    const c = atual().comanda;
    const faltam = comandas.faltaServir(c);
    const servidos = (c?.rodadas || []).filter((r) => r.status === "servido").reduce((t, r) => t + r.itens.reduce((q, i) => q + i.qtd, 0), 0);
    camada.innerHTML = `
      <div class="folha conta falta-servir">
        <div class="folha__topo"><div class="pilha gap-0"><span class="rotulo">Fechar conta</span><h2>Mesa ${String(mesa.numero).padStart(2, "0")}</h2></div><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
        <div class="aviso falta-servir__aviso">${icone("relogio", "ic--sm")}<span><b>Ainda não dá para fechar a conta.</b> A conta só fecha depois que tudo for servido na mesa. ${faltam.length === 1 ? "Falta servir 1 pedido:" : `Faltam servir ${faltam.length} pedidos:`}</span></div>
        <div class="falta-servir__lista lista-rolagem">
          ${faltam.map(({ r, i }) => `
            <div class="rodada-garcom">
              <div class="entre">
                <span class="forte pequeno">${comandas.rotuloPedido(c, i)} · ${comandas.hora(r.hora)}</span>
                <span class="tag tag--${comandas.STATUS[r.status]?.cor || "cinza"}">${comandas.ESPERANDO[r.status] || comandas.STATUS[r.status]?.nome || r.status}</span>
              </div>
              <div class="pequeno">${r.itens.map((it) => `${it.fracao ? "" : `${it.qtd}× `}${esc(it.nome || Fomito.produto(it.id)?.nome || "Item")}`).join("<br>")}</div>
              <span class="pequeno suave">${oQueFazer[r.status] || ""}</span>
              ${r.status === "pronto" ? `<button class="btn btn--sucesso btn--sm" data-falta-servir="${i}">${icone("check", "ic--sm")} Marcar como servido</button>` : ""}
            </div>`).join("")}
        </div>
        <p class="pequeno suave">${icone("info", "ic--sm")} O cliente desistiu ou foi embora? ${podeTirar ? "Feche esta janela e tire o item da conta pela lixeira ao lado dele (pede o motivo)." : "Peça ao atendente ou ao administrador para tirar o item da conta."}</p>
        ${servidos >= 1 && comandas.qtdItens(c) >= 2 ? `<button class="divisao card separar-pessoa" data-falta-separar>
          <div><div class="forte">${icone("usuario", "ic--sm")} Separar por pessoa</div><div class="pequeno suave">Quem já foi servido pode pagar a sua parte agora.</div></div>
        </button>` : ""}
        <button class="btn btn--primario btn--bloco" data-fechar>Voltar para a mesa</button>
      </div>`;
  }
  render();
  camada.addEventListener("click", async (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return camada.remove();
    if (e.target.closest("[data-falta-separar]")) { camada.remove(); return abrirSeparar(atual()); }
    const b = e.target.closest("[data-falta-servir]");
    if (!b || !Fomito.turno.conferir()) return;
    b.disabled = true;
    try { await comandas.statusRodada(mesa.numero, Number(b.dataset.faltaServir), "servido"); } catch { b.disabled = false; return; }
    atualizarTudo();
    const m = atual();
    if (!m.comanda) return camada.remove();
    if (comandas.faltaServir(m.comanda).length) return render();
    camada.remove();
    toast("Tudo servido. Agora a conta pode ser fechada.", "check");
    abrirFechamento(m);
  });
}

/* parte (conta separada por pessoa): { itens: [{ rodada, item, qtd, id }], pessoa, consumo, qtd }. A janela é a mesma
   do fechar conta, só com o valor desta pessoa; ao confirmar, só esses itens saem da mesa (receberParte). */
function abrirFechamento(mesa, parte = null) {
  const outro = recebendoNoCaixa(mesa?.comanda);
  if (outro) return toast(`A conta desta mesa está sendo recebida no caixa por ${outro.por}.`, "info");
  /* 12/12 (decisão do dono): a conta inteira só fecha com tudo servido. Falta algo: mostra o quê e como resolver */
  if (!parte && comandas.faltaServir(mesa?.comanda).length) return abrirFaltaServir(mesa);
  /* Serviço da mesa (lote 9): com o serviço ligado, a conta é consumo + serviço; o garçom pode retirar ou incluir antes do 1º pagamento */
  const conta = { pessoas: 1, pagamentos: [], forma: "dinheiro", valor: "", recebido: "", caixa: null };
  /* Lote 3C (revisão): a comanda que esta janela mostra. Vai no fechar: se a mesa for fechada e reaberta enquanto a
     resposta se perdia, o reenvio recusa (409) em vez de fechar a comanda nova */
  const abertaEm = mesa?.comanda?.abertaEm;
  /* Em qual caixa entra (caixas do restaurante): o do garçom já vem marcado; usou a maquininha de outro, troca */
  const CR = Fomito.caixasReceber;
  conta.caixa = CR.acertar(null, conta.forma, usuarioLogado.nome);

  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  document.body.appendChild(camada);

  const AV = Fomito.ajusteValor;
  const aj = AV.novo();
  /* Por etapas (Miguel, 18/12: opções demais na mesma janela). 1 Valor (só quem pode cobrar outro valor), 2 Como vai pagar
     (uma forma só, mais de uma forma, dividir igual ou separar por pessoa) e 3 Pagamento. modo: "uma" | "partes" | "dividir" */
  const ET = Fomito.etapasPag;
  const temValor = AV.permitido();
  let modo = "uma";
  const NOME_MODO = { uma: "Uma forma só", partes: "Mais de uma forma", parte: "Parte agora, resto depois" };
  const etapas = () => [
    ...(temValor ? [{ id: "valor", nome: "Valor", resumo: moeda(cobrar()) }] : []),
    { id: "como", nome: "Como vai pagar", resumo: modo === "dividir" ? `Dividir em ${conta.pessoas}` : NOME_MODO[modo] },
    { id: "pagamento", nome: "Pagamento" },
  ];
  let etapa = temValor ? "valor" : "como";
  const totalFinal = () => (parte ? arred(parte.consumo + comandas.servicoDaParte(mesa.comanda, parte.consumo)) : arred(totalMesa(mesa)));
  const cobrar = () => AV.cobrado(aj, totalFinal()); // o consumo, ou o valor combinado com desconto / a mais
  /* Parte paga antes (18/12): o que a mesa já pagou numa vez anterior (fica no caixa; aqui só desconta) */
  const jaAntes = () => (parte ? 0 : comandas.jaPagoAntes(mesa.comanda));
  const pago = () => arred(conta.pagamentos.reduce((s, p) => s + p.valor, 0) + jaAntes());
  const restante = () => arred(cobrar() - pago());
  /* Valor desta forma: o que o garçom digitou ou, por padrão, o que falta (ou a parte de cada pessoa) */
  const valorAtual = () => {
    if (conta.valor !== "") return numero(conta.valor);
    /* Receber em partes (18/12): no dinheiro sem valor digitado, vale o que o cliente entregou, até o que falta (o resto é troco) */
    if (conta.partes && conta.forma === "dinheiro" && String(conta.recebido).trim()) return Math.min(numero(conta.recebido), restante());
    const parte = conta.pessoas > 1 ? arred(cobrar() / conta.pessoas) : restante();
    /* Última pessoa paga o que falta (R$ 40,00 em 3 = 13,33 + 13,33 + 13,34), sem sobrar 1 centavo para uma 4ª forma */
    return restante() - parte < conta.pessoas * 0.01 ? restante() : Math.min(restante(), parte);
  };
  const caixaAberto = () => !!Fomito.caixa.aberto();
  /* Convênio: o garçom escolhe o cliente conveniado (a parte dele vai para a conta do convênio) */
  let conveniados = [];
  Fomito.api("GET", "/convenios/nomes").then((l) => { conveniados = l || []; if (conveniados.length) render(); }).catch(() => {});

  function problema() {
    const v = valorAtual();
    if (!caixaAberto()) return "O caixa está fechado. Peça ao responsável que abra o caixa no painel.";
    const ajuste = AV.problema(aj, totalFinal());
    if (ajuste) return ajuste;
    if (restante() < -0.005) return `Já foram pagos ${moeda(pago())}, mais que o valor cobrado. Desfaça um pagamento.`;
    if (v <= 0) return "Informe o valor desta forma de pagamento.";
    if (v > restante() + 0.005) return `O valor é maior que o saldo a pagar (${moeda(restante())}).`;
    if (conta.forma === "convenio" && !conta.convenioTel) return "Escolha o cliente do convênio.";
    if (conta.forma !== "convenio" && CR.problema(conta.forma, conta.caixa, usuarioLogado.nome)) return CR.problema(conta.forma, conta.caixa, usuarioLogado.nome);
    if (conta.forma === "dinheiro") {
      if (!conta.recebido) return "Informe quanto o cliente entregou em dinheiro para calcular o troco.";
      if (numero(conta.recebido) < v) return `Faltam ${moeda(v - numero(conta.recebido))} para cobrir ${moeda(v)}.`;
    }
    return null;
  }

  function blocoTroco() {
    if (conta.forma !== "dinheiro") return "";
    const v = valorAtual();
    if (!conta.recebido) return `<div class="troco-caixa aviso-campo">${icone("info", "ic--sm")}<span>Campo obrigatório: o troco é calculado a partir do valor recebido.</span></div>`;
    const recebido = numero(conta.recebido);
    return recebido < v
      ? `<div class="troco-caixa erro"><span>Faltam</span><strong class="num">${moeda(v - recebido)}</strong></div>`
      : `<div class="troco-caixa"><span>Troco a devolver</span><strong class="num">${moeda(recebido - v)}</strong></div>`;
  }

  function areaConfirmar() {
    if (etapa === "como") return "";
    if (etapa === "valor") {
      const erroV = !caixaAberto() ? "O caixa está fechado. Peça ao responsável que abra o caixa no painel." : AV.problema(aj, totalFinal());
      const mostrarV = erroV && (!caixaAberto() || (aj.aberto && String(aj.cobrado).trim() !== ""));
      return `${mostrarV ? `<p class="form-erro">${erroV}</p>` : ""}
        <button class="btn btn--primario btn--bloco" data-etapa-seguir ${erroV ? "disabled" : ""}>Continuar · cobrar ${moeda(restante())} ${icone("seta", "ic--sm")}</button>`;
    }
    const erro = problema();
    const parcial = valorAtual() < restante() - 0.005;
    const msgErro = erro && (conta.recebido !== "" || !caixaAberto() || /caixa/i.test(erro) || (aj.aberto && String(aj.cobrado).trim() !== "")) ? `<p class="form-erro">${erro}</p>` : "";
    /* Uma parte agora, o resto depois: o botão principal registra o que foi pago e a mesa continua aberta */
    if (modo === "parte") {
      const digitada = !erro && parcial ? valorAtual() : 0;
      const agora = arred(conta.pagamentos.reduce((s, p) => s + p.valor, 0) + digitada);
      const pode = caixaAberto() && (digitada > 0 || conta.pagamentos.length > 0);
      return `${conta.valor !== "" || conta.recebido !== "" ? msgErro : ""}
        <button type="button" class="btn btn--primario btn--bloco btn--duas-linhas" data-resto-depois ${pode ? "" : "disabled"}>${icone("check", "ic--sm")}${pode ? `<span class="btn__textos"><span>Confirmar ${moeda(agora)} agora</span><small>${moeda(arred(restante() - digitada))} fica na mesa para depois</small></span>` : " Digite quanto o cliente pagou agora"}</button>
        ${digitada > 0 ? `<button type="button" class="btn btn--contorno btn--bloco" data-confirmar>${icone("mais", "ic--sm")} Pagou também em outra forma</button>` : ""}`;
    }
    const digitadaP = !erro && parcial ? valorAtual() : 0;
    const podeDepois = podeRestoDepois() && conta.partes && (conta.pagamentos.length > 0 || digitadaP > 0);
    return `
      ${msgErro}
      <button class="btn btn--primario btn--bloco" data-confirmar ${erro ? "disabled" : ""}>
        ${icone("check", "ic--sm")} ${parcial ? `Registrar ${moeda(valorAtual())} e continuar` : parte ? `Confirmar pagamento de ${esc(parte.pessoa || "esta pessoa")}` : "Confirmar pagamento e liberar mesa"}
      </button>
      ${podeDepois ? `<button type="button" class="btn btn--contorno btn--bloco btn--duas-linhas" data-resto-depois>${icone("relogio", "ic--sm")}<span class="btn__textos"><span>Deixar o resto para depois</span><small>${moeda(arred(restante() - digitadaP))} fica na mesa</small></span></button>` : ""}`;
  }
  /* Deixar o resto para depois (18/12): só na conta da mesa inteira, sem desconto ou valor a mais, sem dividir */
  const podeRestoDepois = () => !parte && !AV.mudou(aj, totalFinal()) && conta.pessoas === 1 && !conta.pagamentos.some((p) => p.forma === "convenio") && conta.forma !== "convenio";

  /* "12 itens consumidos" ou, com desconto, "Consumo R$ 80,00 · desconto R$ 5,00" */
  /* Serviço da mesa (lote 9): a linha com Retirar/Incluir (só antes do 1º pagamento: depois, a correção é no Caixa) */
  function blocoServico() {
    const sv = comandas.servico(mesa.comanda);
    if (!sv) return "";
    if (parte) {
      const v = comandas.servicoDaParte(mesa.comanda, parte.consumo);
      return v ? `<div class="entre conta__servico"><span class="pequeno">${comandas.textoServico(sv)}: <b class="num">${moeda(v)}</b> <span class="fraco">· consumo ${moeda(parte.consumo)}</span></span></div>` : "";
    }
    return `<div class="entre conta__servico"><span class="pequeno">${comandas.textoServico(sv)}: ${sv.aplicado ? `<b class="num">${moeda(sv.valor)}</b>` : "retirado"} <span class="fraco">· consumo ${moeda(comandas.total(mesa.comanda))}</span></span>
      <button class="btn btn--contorno btn--sm" data-servico-conta="${sv.aplicado ? 0 : 1}" ${conta.pagamentos.length || jaAntes() ? "disabled title=\"Já há pagamento registrado\"" : ""}>${sv.aplicado ? "Retirar serviço" : "Incluir serviço"}</button></div>`;
  }

  function linhaConsumo() {
    const d = AV.mudou(aj, totalFinal()) ? AV.diferenca(aj, totalFinal()) : 0;
    const qtd = parte ? parte.qtd : comandas.qtdItens(mesa.comanda);
    return d ? `Consumo ${moeda(totalFinal())} · ${AV.rotuloMeio(d)}` : `${qtd} ${qtd === 1 ? "item consumido" : "itens consumidos"}${parte ? (parte.pessoa ? ` por ${esc(parte.pessoa)}` : " por esta pessoa") : ""}`;
  }

  /* "Falta pagar" e, com outro valor combinado depois de uma parte paga, a conta: "Falta pagar (combinado R$ 30,00 − pago R$ 20,00)" */
  const textoFalta = () => (AV.mudou(aj, totalFinal()) ? `Falta pagar (combinado ${moeda(cobrar())} − já pago ${moeda(pago())})` : "Falta pagar");

  /* Sugestões de notas para o valor recebido */
  const notas = () => {
    const v = valorAtual();
    return [...new Set([Math.ceil(v / 10) * 10, Math.ceil(v / 50) * 50, Math.ceil(v / 100) * 100])].filter((n) => n > v).slice(0, 3);
  };

  /* Etapa "Como vai pagar": os botões grandes. Separar por pessoa abre a escolha dos itens (só com 2 itens ou mais). */
  function corpoComo() {
    const antes = jaAntes() > 0; // já pagou uma parte antes: só falta o resto (sem dividir nem separar)
    const podeSeparar = !parte && !antes && comandas.qtdItens(mesa.comanda) >= 2;
    return `<span class="rotulo-campo">Como vão pagar?</span>${ET.escolhas([
      { id: "uma", icone: "check", titulo: "Uma forma só", texto: parte ? `${parte.pessoa || "A pessoa"} paga tudo numa forma` : antes ? "O resto todo numa forma" : "Uma pessoa paga tudo numa forma" },
      /* Miguel (21/12): sem o 3º botão "Uma parte agora": em Mais de uma forma, depois da 1ª parte, "Deixar o resto para depois" */
      { id: "partes", icone: "moeda", titulo: "Mais de uma forma", texto: podeRestoDepois() ? "Ex.: R$ 17,00 no Pix e o resto em dinheiro, agora ou depois" : "Ex.: R$ 17,00 no Pix e o resto em dinheiro" },
      ...(parte || antes ? [] : [{ id: "dividir", icone: "pessoas", titulo: "Dividir igual entre pessoas", texto: "Ex.: 3 pessoas pagam o mesmo valor cada" }]),
      ...(podeSeparar ? [{ id: "separar", icone: "usuario", titulo: "Separar por pessoa", texto: "Cada pessoa paga só o que consumiu" }] : []),
    ])}`;
  }
  function escolherModo(m) {
    if (m === "separar") { camada.remove(); return abrirSeparar(mesa); }
    modo = m;
    etapa = "pagamento";
    Object.assign(conta, { partes: m === "partes" || m === "parte", pessoas: m === "dividir" ? Math.max(2, conta.pessoas) : 1, valor: "", recebido: "" });
    render();
    $(conta.partes ? "#valorForma, #recebido" : "[data-forma]", camada)?.focus();
  }
  function irPara(id) {
    /* Com pagamento registrado, só dá para voltar ao Valor (ex.: desconto depois de uma parte paga); o jeito de pagar fica */
    if (id === "como" && conta.pagamentos.length) return toast("Já há pagamento registrado. Desfaça o pagamento para mudar o jeito de pagar.", "info");
    etapa = id;
    if (id === "como") { modo = "uma"; Object.assign(conta, { partes: false, pessoas: 1, valor: "", recebido: "" }); }
    render();
  }
  function seguir() {
    if (etapa !== "valor") return;
    const erro = !caixaAberto() ? "O caixa está fechado. Peça ao responsável que abra o caixa no painel." : AV.problema(aj, totalFinal());
    if (erro) return toast(erro, "info");
    etapa = conta.pagamentos.length ? "pagamento" : "como";
    conta.valor = "";
    render();
  }

  function render() {
    const nomes = Fomito.caixa.FORMAS_TODAS;
    camada.innerHTML = `
      <div class="folha conta">
        <div class="folha__topo"><h2>${parte ? `Receber de ${esc(parte.pessoa || "uma pessoa")}` : "Fechar conta"} · Mesa ${String(mesa.numero).padStart(2, "0")}</h2><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
        ${parte ? `<button class="link pequeno voltar-separar" data-voltar-separar>${icone("voltar", "ic--sm")} Voltar e mudar os itens</button>` : ""}

        ${ET.barra(etapas(), etapa)}
        <div class="conta__total">
          <span class="rotulo">${jaAntes() ? "Falta pagar" : "Total a pagar"}</span>
          <span class="preco" id="contaCobrar">${moeda(jaAntes() ? arred(cobrar() - jaAntes()) : cobrar())}</span>
          ${jaAntes() ? `<span class="pequeno suave num">Conta ${moeda(cobrar())} · já pagou ${moeda(jaAntes())} antes</span>` : ""}
          <span class="pequeno suave num" id="contaConsumo">${linhaConsumo()}</span>
        </div>
        ${etapa === etapas()[0].id ? `${blocoServico()}${parte ? "" : blocoJaPagaram(mesa.comanda)}` : ""}
        ${etapa === "valor" ? AV.html(aj, totalFinal()) : ""}
        ${etapa === "como" ? corpoComo() : ""}
        ${etapa === "pagamento" ? `
        <div class="divisao card" ${modo === "dividir" ? "" : "hidden"}>
          <div><div class="forte">Dividir igual entre</div><div class="pequeno suave" id="porPessoa">${moeda(cobrar() / conta.pessoas)} por pessoa${conta.pagamentos.length ? `<br>${icone("cadeado", "ic--sm")} Bloqueado: já há pagamento registrado. Para alterar, solicite ao Caixa.` : ""}</div></div>
          <div class="qtd"><button data-p="-1" aria-label="Menos pessoas" ${conta.pagamentos.length ? "disabled" : ""}>${icone("menos", "ic--sm")}</button><span>${conta.pessoas}</span><button data-p="1" aria-label="Mais pessoas" ${conta.pagamentos.length ? "disabled" : ""}>${icone("mais", "ic--sm")}</button></div>
        </div>

        ${conta.pagamentos.length ? `
          <div class="pagos lista-rolagem">
            ${conta.pagamentos.map((p, i) => `
              <div class="pago">
                ${icone("check", "ic--sm")}
                <span class="flex1">${nomes[p.forma]}${p.forma === "convenio" ? ` <span class="pequeno suave">${p.nome}</span>` : ""}${p.caixaNome ? ` <span class="pequeno suave">· ${p.caixaNome}</span>` : ""}${p.forma === "dinheiro" ? ` <span class="pequeno suave">recebido ${moeda(p.recebido)} · troco ${moeda(p.troco)}</span>` : ""}</span>
                <b class="num">${moeda(p.valor)}</b>
                <button class="btn-icone btn-icone--sm" data-remover="${i}" aria-label="Desfazer pagamento">${icone("fechar", "ic--sm")}</button>
              </div>`).join("")}
            <div class="entre falta"><span id="contaFaltaTexto">${textoFalta()}</span><strong class="num" id="contaFalta">${moeda(restante())}</strong></div>
          </div>` : ""}

        <div class="campo"><label>Forma de pagamento</label>
          <div class="formas">
            ${Fomito.formasDoCanal("mesa").map((f) => `
              <button class="opcao ${conta.forma === f.id ? "ativa" : ""}" data-forma="${f.id}">
                <span class="opcao__icone">${icone(f.icone, "ic--sm")}</span><span class="opcao__titulo pequeno">${esc(f.nome)}</span>
              </button>`).join("")}
            ${conveniados.length ? `<button class="opcao ${conta.forma === "convenio" ? "ativa" : ""}" data-forma="convenio"><span class="opcao__icone">${icone("convenio", "ic--sm")}</span><span class="opcao__titulo pequeno">Convênio</span></button>` : ""}
          </div>
        </div>
        ${conta.forma === "convenio" ? `
          <div class="campo"><label for="clienteConvenio">Cliente do convênio</label>
            <select class="input" id="clienteConvenio" data-convenio><option value="">Escolha o cliente</option>${conveniados.map((c) => `<option value="${c.telefone}" ${conta.convenioTel === c.telefone ? "selected" : ""}>${c.nome}${c.empresa ? ` · ${c.empresa}` : ""}</option>`).join("")}</select>
            <span class="pequeno fraco">Sem cobrança agora: o valor é lançado na conta do cliente e cobrado pela loja no fechamento.</span>
          </div>` : ""}

        ${conta.forma !== "convenio" ? CR.html(conta.forma, usuarioLogado.nome, conta.caixa) : ""}

        <div class="campo" ${modo === "uma" ? "hidden" : ""}><label for="valorForma">${conta.partes ? `Quanto vai no ${esc((Fomito.nomeForma ? Fomito.nomeForma(conta.forma) : conta.forma)).replace(/^Pix$/, "Pix")}?` : "Valor desta pessoa"}</label>
          ${conta.partes && conta.forma === "dinheiro"
            ? `<span class="pequeno fraco">No dinheiro, digite abaixo quanto o cliente entregou. Se for menos que <span id="contaFaltaDinheiro">${moeda(restante())}</span>, o resto fica para a próxima forma.</span>`
            : Fomito.campoMoeda(`<input class="input num" id="valorForma" data-valor inputmode="decimal" ${conta.partes ? `placeholder="${moeda(restante()).replace(/^R\$\s?/, "")}"` : ""} value="${conta.valor !== "" ? conta.valor : conta.partes ? "" : valorAtual().toFixed(2).replace(".", ",")}">`)}
          ${modo === "parte" ? `<span class="pequeno fraco">Digite quanto o cliente pagou agora. O resto fica na mesa e pode ser pago depois, em qualquer forma.</span>`
            : conta.partes && conta.forma !== "dinheiro" ? `<span class="pequeno fraco">Ex.: o cliente paga R$ 17,00 no Pix e o resto em dinheiro: digite 17,00 e toque em Registrar. Depois escolha a outra forma.</span>` : ""}
        </div>

        ${conta.forma === "dinheiro" ? `
          <div class="campo"><label for="recebido">Valor recebido em dinheiro <span class="obrigatorio">*</span></label>
            ${Fomito.campoMoeda(`<input class="input num ${conta.recebido ? "" : "input--pendente"}" id="recebido" data-recebido inputmode="decimal" placeholder="Valor entregue pelo cliente" value="${conta.recebido}">`)}
            <div class="notas" id="notasConta">${botoesNotas()}</div>
          </div>
          <div id="caixaTroco">${blocoTroco()}</div>` : ""}` : ""}
        ${etapa !== etapas()[0].id && !conta.pagamentos.length ? ET.voltar() : ""}
        <div id="areaConfirmar">${areaConfirmar()}</div>
      </div>`;
  }
  function botoesNotas() {
    return `<button data-nota="${valorAtual()}">Valor exato</button>
      ${notas().map((n) => `<button data-nota="${n}">${moeda(n)}</button>`).join("")}`;
  }
  const atualizarParcial = () => {
    /* Mudou o valor cobrado: total, por pessoa e o valor desta forma (se o garçom não digitou outro) */
    $("#contaCobrar", camada).textContent = moeda(jaAntes() ? arred(cobrar() - jaAntes()) : cobrar());
    /* 18/12 (Miguel): com uma parte já paga, o desconto também muda o "Falta pagar" e o que falta no modo em partes */
    if ($("#contaFalta", camada)) { $("#contaFalta", camada).textContent = moeda(restante()); $("#contaFaltaTexto", camada).textContent = textoFalta(); }
    if ($("#contaFaltaDinheiro", camada)) $("#contaFaltaDinheiro", camada).textContent = moeda(restante());
    if (conta.partes && $("#valorForma", camada)) $("#valorForma", camada).placeholder = moeda(restante()).replace(/^R\$\s?/, "");
    $("#contaConsumo", camada).textContent = linhaConsumo();
    if (conta.pessoas > 1 && $("#porPessoa", camada)) $("#porPessoa", camada).firstChild.textContent = `${moeda(cobrar() / conta.pessoas)} por pessoa`;
    const campoValor = $("#valorForma", camada);
    if (campoValor && conta.valor === "" && !conta.partes && document.activeElement !== campoValor) campoValor.value = valorAtual().toFixed(2).replace(".", ",");
    if ($("#notasConta", camada)) $("#notasConta", camada).innerHTML = botoesNotas();
    AV.atualizar(camada, aj, totalFinal());
    if ($("#caixaTroco", camada)) $("#caixaTroco", camada).innerHTML = blocoTroco();
    $("#areaConfirmar", camada).innerHTML = areaConfirmar();
    $("#recebido", camada)?.classList.toggle("input--pendente", !conta.recebido);
  };
  render();

  async function confirmar() {
    if (etapa !== "pagamento" || problema()) return;
    const v = valorAtual();
    const pagamento = { forma: conta.forma, valor: v };
    if (conta.forma !== "convenio") Object.assign(pagamento, { caixa: conta.caixa, caixaNome: CR.agora().find((k) => k.id === conta.caixa)?.nome || "" });
    if (conta.forma === "dinheiro") Object.assign(pagamento, { recebido: numero(conta.recebido), troco: arred(numero(conta.recebido) - v) });
    if (conta.forma === "convenio") Object.assign(pagamento, { telefone: conta.convenioTel, nome: conveniados.find((c) => c.telefone === conta.convenioTel)?.nome || "" });
    conta.pagamentos.push(pagamento);
    Object.assign(conta, { valor: "", recebido: "" });

    if (restante() > 0.005) { render(); return toast(`${moeda(v)} registrado. Falta pagar ${moeda(restante())}.`, "check"); }

    /* Tudo pago: a comanda fecha, vira pedido antigo e os pagamentos vão para o caixa */
    const troco = conta.pagamentos.reduce((s, p) => s + (p.troco || 0), 0);
    if (parte) return confirmarParte(troco);
    try {
      /* esperado (Etapa 3): o total que esta tela mostrava; se a conta mudou (ex.: o caixa acrescentou um item), o servidor recusa */
      await comandas.fechar(mesa.numero, { pagamentos: conta.pagamentos, pessoas: conta.pessoas, ajuste: AV.paraEnviar(aj, totalFinal()), esperado: totalFinal(), abertaEm });
    } catch (err) {
      conta.pagamentos.pop(); // não deu certo: o último pagamento volta a ficar pendente
      render();
      throw err;
    }
    camada.remove();
    atualizarTudo();
    const dif = AV.mudou(aj, totalFinal()) ? ` · ${AV.rotuloMeio(AV.diferenca(aj, totalFinal()))}` : "";
    toast(`Mesa ${mesa.numero} paga e liberada${dif}${troco ? ` · troco ${moeda(troco)}` : ""}`);
  }

  /* Uma parte agora, o resto depois (Miguel, 18/12): o que foi pago (e o que está digitado, se estiver certo) entra no
     caixa agora; a mesa continua aberta com o resto, que pode ser pago depois em qualquer forma */
  let enviandoParte = false;
  async function pagarAgoraRestoDepois() {
    if (enviandoParte || etapa !== "pagamento" || !podeRestoDepois()) return;
    const lista = [...conta.pagamentos];
    if (!problema() && valorAtual() < restante() - 0.005) {
      const v = valorAtual();
      const p = { forma: conta.forma, valor: v, caixa: conta.caixa, caixaNome: CR.agora().find((k) => k.id === conta.caixa)?.nome || "" };
      if (conta.forma === "dinheiro") Object.assign(p, { recebido: numero(conta.recebido), troco: arred(numero(conta.recebido) - v) });
      lista.push(p);
    }
    if (!lista.length) return toast("Digite quanto o cliente pagou agora.", "info");
    const agora = arred(lista.reduce((s, p) => s + p.valor, 0));
    const troco = lista.reduce((s, p) => s + (p.troco || 0), 0);
    enviandoParte = true;
    let r;
    try {
      r = await comandas.pagarParte(mesa.numero, { pagamentos: lista.map(({ caixaNome: _n, ...p }) => p), esperado: totalFinal(), abertaEm });
    } finally { enviandoParte = false; }
    camada.remove();
    atualizarTudo();
    toast(`Mesa ${mesa.numero}: ${moeda(agora)} pago agora${troco ? ` · troco ${moeda(troco)}` : ""}. Falta ${moeda(r?.falta ?? 0)}: a mesa continua aberta.`, "check");
  }

  /* Conta separada por pessoa: só os itens desta pessoa saem da mesa; a mesa continua com o resto (ou fica livre, se era o fim) */
  async function confirmarParte(troco) {
    let r;
    try {
      r = await comandas.receberParte(mesa.numero, { itens: parte.itens, pessoa: parte.pessoa, pagamentos: conta.pagamentos, ajuste: AV.paraEnviar(aj, totalFinal()), esperado: totalFinal(), abertaEm });
    } catch (err) {
      conta.pagamentos.pop();
      render();
      throw err;
    }
    camada.remove();
    atualizarTudo();
    const quem = parte.pessoa || "esta pessoa";
    if (r.repetida) toast(`O pagamento de ${quem} já estava registrado. Confira a conta da mesa.`, "info");
    else if (r.tudo) toast(`Mesa ${mesa.numero} paga e liberada${troco ? ` · troco ${moeda(troco)}` : ""}`);
    else toast(`Parte de ${quem} paga${troco ? ` · troco ${moeda(troco)}` : ""}. Falta ${moeda(totalMesa(mesas[mesa.numero - 1]))} na mesa.`, "check");
    if (!r.tudo && mesas[mesa.numero - 1]?.comanda) abrirSeparar(mesas[mesa.numero - 1], { paga: r.parte });
  }

  camada.addEventListener("click", (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return camada.remove();
    if (e.target.closest("[data-separar]")) { camada.remove(); return abrirSeparar(mesa); }
    if (e.target.closest("[data-etapa-seguir]")) return seguir();
    const md = e.target.closest("[data-modo-pag]");
    if (md) return escolherModo(md.dataset.modoPag);
    const ir = e.target.closest("[data-etapa-ir]");
    if (ir) return irPara(ir.dataset.etapaIr);
    if (e.target.closest("[data-etapa-voltar]")) { const l = etapas().map((x) => x.id); return irPara(l[Math.max(0, l.indexOf(etapa) - 1)]); }
    if (e.target.closest("[data-voltar-separar]")) {
      if (conta.pagamentos.length) return toast("Já há pagamento registrado nesta parte. Desfaça o pagamento para mudar os itens.", "info");
      camada.remove();
      return abrirSeparar(mesas[mesa.numero - 1] || mesa, { escolha: parte });
    }
    const acao = AV.clique(e, aj);
    if (acao === "redesenhar") { conta.valor = ""; render(); return $("#ajusteCobrado", camada)?.focus(); }
    if (acao === "parcial") return atualizarParcial();
    const p = e.target.closest("[data-p]");
    if (p) {
      /* Depois do 1º pagamento a divisão trava: mudar agora faria quem já pagou pagar a mais ou a menos */
      if (conta.pagamentos.length) return toast("A divisão está bloqueada porque já há pagamento registrado. A correção deve ser feita no painel, em Caixa › Caixas.", "info");
      conta.pessoas = Math.max(2, conta.pessoas + Number(p.dataset.p)); conta.valor = ""; return render();
    }
    const f = e.target.closest("[data-forma]");
    if (f) { conta.forma = f.dataset.forma; conta.recebido = ""; if (conta.partes) conta.valor = ""; conta.caixa = CR.acertar(conta.caixa, conta.forma, usuarioLogado.nome); return render(); }
    const cx = e.target.closest("[data-caixa-receber]");
    if (cx) { conta.caixa = Number(cx.dataset.caixaReceber); return render(); }
    const nota = e.target.closest("[data-nota]");
    if (nota) { conta.recebido = Number(nota.dataset.nota).toFixed(2).replace(".", ","); $("#recebido", camada).value = conta.recebido; return atualizarParcial(); }
    const remover = e.target.closest("[data-remover]");
    if (remover) { conta.pagamentos.splice(Number(remover.dataset.remover), 1); return render(); }
    if (e.target.closest("[data-resto-depois]")) return pagarAgoraRestoDepois();
    if (e.target.closest("[data-confirmar]")) confirmar();
    const sv = e.target.closest("[data-servico-conta]");
    if (sv && !conta.pagamentos.length && !jaAntes()) {
      comandas.servicoNaConta(mesa.numero, sv.dataset.servicoConta === "1").then((c) => { mesa.comanda = c; conta.valor = ""; render(); });
    }
  });
  camada.addEventListener("change", (e) => {
    if (e.target.matches("[data-convenio]")) { conta.convenioTel = e.target.value; atualizarParcial(); }
  });
  camada.addEventListener("input", (e) => {
    if (AV.digitou(e, aj)) return atualizarParcial();
    if (e.target.matches("[data-recebido]")) conta.recebido = e.target.value;
    if (e.target.matches("[data-valor]")) conta.valor = e.target.value;
    atualizarParcial();
  });
  camada.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches("input")) (etapa === "valor" ? seguir() : confirmar());
  });
}

/**
 * Separar por pessoa (pedido do dono, 11/12): na mesa com várias pessoas, marca os itens de UMA pessoa (o pedido todo ou
 * item por item, e a quantidade quando são vários iguais) e recebe só deles. Os itens saem da conta da mesa e viram uma
 * conta paga com o nome da pessoa; a mesa continua com o resto, até a última pessoa pagar.
 *   paga: a parte que acabou de ser paga (mostra o aviso e, no painel, o botão de imprimir o comprovante)
 *   escolha: a escolha anterior (voltou da janela de pagamento para mudar os itens)
 * O que ainda não foi servido não pode ser marcado (12/12; o pronto tem "Marcar como servido" aqui mesmo).
 */
function abrirSeparar(mesa, { paga = null, escolha = null } = {}) {
  if (!mesa?.comanda) return;
  const outro = recebendoNoCaixa(mesa.comanda);
  if (outro) return toast(`A conta desta mesa está sendo recebida no caixa por ${outro.por}.`, "info");
  let c = mesa.comanda;
  const sel = new Map((escolha?.itens || []).map((x) => [`${x.rodada}:${x.item}`, x.qtd]));
  let pessoa = escolha?.pessoa || "";
  const naCozinha = (r) => r.status !== "servido"; // 12/12: só o que já foi servido (antes valia também o pronto)
  const unit = (it) => comandas.precoItem(it) / (it.qtd || 1);
  const marcados = () => [...sel.entries()].filter(([, q]) => q > 0).map(([k, q]) => {
    const [ri, ii] = k.split(":").map(Number);
    return { rodada: ri, item: ii, qtd: q, id: c.rodadas[ri].itens[ii].id, preco: unit(c.rodadas[ri].itens[ii]) };
  });
  const consumo = () => arred(marcados().reduce((s, x) => s + x.preco * x.qtd, 0));
  const qtdMarcada = () => marcados().reduce((s, x) => s + x.qtd, 0);
  const servicoParte = () => comandas.servicoDaParte(c, consumo());
  const podeImprimir = document.body.classList.contains("embutido") && typeof Fomito.alertas?.imprimirConta === "function";

  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  document.body.appendChild(camada);

  function itemHtml(r, ri, it, ii) {
    const k = `${ri}:${ii}`;
    const q = sel.get(k) || 0;
    const p = Fomito.produto(it.id) || { nome: it.nome, fotos: [] };
    const bloqueado = naCozinha(r);
    return `
      <div class="sep-item ${q ? "marcado" : ""} ${bloqueado ? "bloqueado" : ""}">
        <button class="sep-item__marcar" data-sel="${k}" ${bloqueado ? "disabled" : ""} aria-pressed="${q ? "true" : "false"}" aria-label="${q ? "Desmarcar" : "Marcar"} ${esc(it.nome || p.nome)}">
          <span class="sep-caixa">${q ? icone("check", "ic--sm") : ""}</span>
          <span class="sep-item__info"><span class="forte">${it.fracao ? "" : `${it.qtd}× `}${esc(it.nome || p.nome)}</span>${Fomito.ajustesItemHtml(it)}</span>
          <span class="preco">${moeda(comandas.precoItem(it))}</span>
        </button>
        ${bloqueado ? "" : `<button class="link pequeno sep-dividir" data-dividir="${k}">${icone("pessoas", "ic--sm")} ${it.fracao ? "Dividir de novo" : "Dividir entre pessoas"}</button>`}
        ${it.qtd > 1 && q && !bloqueado ? `<div class="sep-item__qtd"><span class="pequeno suave">Desta pessoa:</span><div class="qtd"><button data-sel-q="${k}" data-d="-1" aria-label="Menos">${icone("menos", "ic--sm")}</button><span>${q} de ${it.qtd}</span><button data-sel-q="${k}" data-d="1" aria-label="Mais" ${q >= it.qtd ? "disabled" : ""}>${icone("mais", "ic--sm")}</button></div></div>` : ""}
      </div>`;
  }

  function render() {
    const total = arred(consumo() + servicoParte());
    const n = qtdMarcada();
    const resto = comandas.qtdItens(c) - n;
    camada.innerHTML = `
      <div class="folha conta separar">
        <div class="folha__topo"><div class="pilha gap-0"><span class="rotulo">Separar por pessoa</span><h2>Mesa ${String(mesa.numero).padStart(2, "0")}</h2></div><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
        ${paga ? `<div class="sep-pagou">${icone("check", "ic--sm")}<span class="flex1"><b>${esc(paga.pessoa || "Uma pessoa")}</b> pagou ${moeda(paga.ajusteValor?.cobrado ?? paga.total)}. Marque agora os itens da próxima pessoa.</span>${podeImprimir ? `<button class="btn btn--contorno btn--sm" data-imprimir-parte>${icone("impressora", "ic--sm")} Comprovante</button>` : ""}</div>` : ""}
        <p class="pequeno suave">Marque o que <b>uma pessoa</b> consumiu. Ela paga só isso e o resto continua na conta da mesa.</p>
        ${blocoJaPagaram(c)}
        <div class="campo"><label for="sepPessoa">Nome de quem vai pagar <span class="fraco">(opcional)</span></label>
          <input class="input" id="sepPessoa" data-pessoa maxlength="60" placeholder="Ex.: João" value="${esc(pessoa)}" autocomplete="off">
          ${comandas.integrantes(c).length > 1 ? `<div class="sep-nomes">${comandas.integrantes(c).map((nm) => `<button class="motivo-rapido ${pessoa.toLowerCase() === nm.toLowerCase() ? "ativo" : ""}" data-nome="${esc(nm)}">${esc(nm)}</button>`).join("")}</div>` : ""}
        </div>
        <div class="sep-lista lista-rolagem">
          ${c.rodadas.map((r, ri) => {
            const livres = r.itens.filter(() => !naCozinha(r));
            const todos = livres.length && r.itens.every((it, ii) => (sel.get(`${ri}:${ii}`) || 0) === it.qtd);
            return `
              <div class="sep-rodada">
                <div class="entre">
                  <span class="pequeno"><b>${comandas.rotuloPedido(c, ri)}</b> · ${r.por === "qr" ? `pedido de <b>${esc(r.nome || "cliente")}</b>` : `lançado ${r.por === "caixa" ? "pelo caixa" : "pelo garçom"}${r.quem ? ` ${esc(r.quem)}` : ""}`}</span>
                  ${r.status === "pronto" ? `<button class="btn btn--sucesso btn--sm" data-sep-servir="${ri}">${icone("check", "ic--sm")} Marcar como servido</button>` : naCozinha(r) ? `<span class="tag tag--${comandas.STATUS[r.status]?.cor || "amarelo"}">${comandas.ESPERANDO[r.status] || "Na cozinha"}</span>` : `<button class="link pequeno" data-sel-rodada="${ri}">${todos ? "Desmarcar" : "Marcar o pedido todo"}</button>`}
                </div>
                ${r.itens.map((it, ii) => itemHtml(r, ri, it, ii)).join("")}
              </div>`;
          }).join("")}
        </div>
        <div class="sep-rodape">
          <div class="entre"><span><span class="forte">Total desta pessoa</span><br><span class="pequeno suave">${n ? `${n} ${n === 1 ? "item" : "itens"}${servicoParte() ? ` + serviço ${moeda(servicoParte())}` : ""}` : "Nenhum item marcado"}</span></span><span class="preco">${moeda(total)}</span></div>
          ${n && resto <= 0 ? `<p class="pequeno suave">${icone("info", "ic--sm")} Estes são todos os itens que faltam: depois deste pagamento a mesa fica livre.</p>` : ""}
          <button class="btn btn--primario btn--bloco" data-receber ${n ? "" : "disabled"}>${icone("moeda", "ic--sm")} ${n ? `Receber ${moeda(total)}${pessoa ? ` de ${esc(pessoa)}` : ""}` : "Marque os itens desta pessoa"}</button>
          <button class="link pequeno centro" data-conta-inteira>Fechar a conta inteira (sem separar)</button>
        </div>
      </div>`;
  }
  render();

  camada.addEventListener("click", (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return camada.remove();
    if (e.target.closest("[data-imprimir-parte]")) return Fomito.alertas.imprimirConta(paga);
    const sv = e.target.closest("[data-sep-servir]");
    if (sv) {
      if (!Fomito.turno.conferir()) return;
      sv.disabled = true;
      comandas.statusRodada(mesa.numero, Number(sv.dataset.sepServir), "servido").then(() => {
        atualizarTudo();
        const nova = mesas[mesa.numero - 1]?.comanda;
        if (!nova) return camada.remove();
        c = nova; // os índices não mudam: a rodada só troca de status
        render();
      }).catch(() => { sv.disabled = false; });
      return;
    }
    const dv = e.target.closest("[data-dividir]");
    if (dv) return perguntarDivisao(...dv.dataset.dividir.split(":").map(Number));
    if (e.target.closest("[data-conta-inteira]")) { camada.remove(); return abrirFechamento(mesas[mesa.numero - 1] || mesa); }
    const nm = e.target.closest("[data-nome]");
    if (nm) { pessoa = pessoa.toLowerCase() === nm.dataset.nome.toLowerCase() ? "" : nm.dataset.nome; return render(); }
    const b = e.target.closest("[data-sel]");
    if (b) {
      const [ri, ii] = b.dataset.sel.split(":").map(Number);
      const it = c.rodadas[ri].itens[ii];
      if (sel.get(b.dataset.sel)) sel.delete(b.dataset.sel); else sel.set(b.dataset.sel, it.qtd);
      return render();
    }
    const q = e.target.closest("[data-sel-q]");
    if (q) {
      const [ri, ii] = q.dataset.selQ.split(":").map(Number);
      const it = c.rodadas[ri].itens[ii];
      const v = Math.min(it.qtd, Math.max(0, (sel.get(q.dataset.selQ) || 0) + Number(q.dataset.d)));
      if (v) sel.set(q.dataset.selQ, v); else sel.delete(q.dataset.selQ);
      return render();
    }
    const rr = e.target.closest("[data-sel-rodada]");
    if (rr) {
      const ri = Number(rr.dataset.selRodada);
      const r = c.rodadas[ri];
      const todos = r.itens.every((it, ii) => (sel.get(`${ri}:${ii}`) || 0) === it.qtd);
      r.itens.forEach((it, ii) => (todos ? sel.delete(`${ri}:${ii}`) : sel.set(`${ri}:${ii}`, it.qtd)));
      /* Pedido feito pelo QR: o nome de quem pediu já vem como o de quem vai pagar */
      if (!todos && !pessoa && r.por === "qr" && r.nome) pessoa = r.nome;
      return render();
    }
    if (e.target.closest("[data-receber]")) {
      const itens = marcados();
      if (!itens.length) return;
      if (!Fomito.turno.conferir()) return;
      camada.remove();
      abrirFechamento(mesa, { itens: itens.map(({ preco: _p, ...x }) => x), pessoa: pessoa.trim(), consumo: consumo(), qtd: qtdMarcada() });
    }
  });
  /* Dividir um item entre pessoas: pergunta em quantas, o servidor troca o item pelas partes e a lista redesenha */
  function perguntarDivisao(ri, ii) {
    const it = c.rodadas[ri].itens[ii];
    const nomeIt = it.fracao?.nome || it.nome || Fomito.produto(it.id)?.nome || "Item";
    /* Dividir de novo com o item ainda inteiro na mesa: as partes se juntam e o valor é o do item inteiro */
    const irmas = it.fracao ? c.rodadas[ri].itens.filter((x) => x.fracao?.grupo === it.fracao.grupo) : [];
    const inteiro = it.fracao && Math.abs(irmas.reduce((t, x) => t + x.fracao.num / x.fracao.den, 0) - 1) < 1e-9;
    const valor = inteiro ? it.fracao.unit / 100 : (it.preco ?? comandas.precoItem(it) / it.qtd);
    let n = it.fracao && inteiro ? Math.max(2, irmas.length + 1) : 2;
    const janela = document.createElement("div");
    janela.className = "sobreposicao sobreposicao--centro";
    document.body.appendChild(janela);
    const pintar = () => {
      janela.innerHTML = `
        <div class="folha dividir-item">
          <div class="folha__topo"><h2>Dividir entre pessoas</h2><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
          <p><b>${it.fracao && !inteiro ? esc(it.nome) : `1× ${esc(nomeIt)}`}</b> · ${moeda(valor)}${it.qtd > 1 ? ` <span class="pequeno suave">(só 1 dos ${it.qtd})</span>` : ""}</p>
          ${it.fracao && inteiro ? `<p class="pequeno suave">Este item já estava dividido em ${irmas.length}. Ele será dividido de novo entre o número de pessoas abaixo.</p>` : ""}
          ${it.fracao && !inteiro ? `<p class="pequeno suave">Alguém já pagou uma parte deste item. Só esta parte será dividida.</p>` : ""}
          <div class="divisao card"><div><div class="forte">Quantas pessoas?</div><div class="pequeno suave">${moeda(Math.floor((valor * 100) / n) / 100)} para cada${Math.round(valor * 100) % n ? " (o centavo que sobra fica na última parte)" : ""}</div></div>
            <div class="qtd"><button data-n="-1" aria-label="Menos pessoas" ${n <= 2 ? "disabled" : ""}>${icone("menos", "ic--sm")}</button><span>${n}</span><button data-n="1" aria-label="Mais pessoas" ${n >= 20 ? "disabled" : ""}>${icone("mais", "ic--sm")}</button></div></div>
          <p class="pequeno suave">Depois, cada pessoa marca a parte dela junto com o resto do que consumiu.</p>
          <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} Dividir em ${n} partes</button>
        </div>`;
    };
    pintar();
    janela.addEventListener("click", async (e) => {
      if (e.target === janela || e.target.closest("[data-fechar]")) return janela.remove();
      const b = e.target.closest("[data-n]");
      if (b) { n = Math.min(20, Math.max(2, n + Number(b.dataset.n))); return pintar(); }
      if (!e.target.closest("[data-ok]")) return;
      const antes = c.rodadas[ri].itens.length;
      await comandas.dividirItem(mesa.numero, ri, ii, { partes: n, id: it.id, abertaEm: c.abertaEm });
      janela.remove();
      const nova = mesas[mesa.numero - 1]?.comanda;
      if (!nova) { camada.remove(); return; }
      /* As marcas da mesma rodada: o item dividido sai; as de depois andam o tanto de itens que entraram */
      const delta = nova.rodadas[ri].itens.length - antes;
      for (const k of [...sel.keys()]) {
        const [r2, i2] = k.split(":").map(Number);
        if (r2 !== ri) continue;
        const v = sel.get(k);
        sel.delete(k);
        if (it.fracao && inteiro) continue; // juntou e dividiu de novo: as marcas desta rodada recomeçam
        if (i2 > ii) sel.set(`${r2}:${i2 + delta}`, v);
        else if (i2 < ii) sel.set(k, v);
        else if (it.qtd > 1 && v > 1) sel.set(k, Math.min(v, it.qtd - 1));
      }
      c = nova;
      mesa = mesas[mesa.numero - 1];
      render();
      toast(`${nomeIt} dividido em ${n} partes. Marque a parte de cada pessoa.`, "check");
    });
  }

  camada.addEventListener("input", (e) => {
    if (!e.target.matches("[data-pessoa]")) return;
    pessoa = e.target.value;
    /* Só o texto do botão muda (redesenhar tudo tiraria o foco do campo) */
    const btn = $("[data-receber]", camada);
    if (btn && qtdMarcada()) btn.lastChild.textContent = ` Receber ${moeda(arred(consumo() + servicoParte()))}${pessoa.trim() ? ` de ${pessoa.trim()}` : ""}`;
    camada.querySelectorAll("[data-nome]").forEach((x) => x.classList.toggle("ativo", x.dataset.nome.toLowerCase() === pessoa.trim().toLowerCase()));
  });
}

/* Caixa fechado ou de ontem (ajuste 61): o cliente continua pedindo pelo QR,
   mas o garçom só lança, serve e fecha conta com o caixa aberto no painel */
let faixaTurnoGarcom = null;
function renderAvisoTurno() {
  const s = Fomito.turno.situacao();
  const loja = ["admin", "atendente"].includes(usuarioLogado?.perfil);
  const html = s.caixa === "fechado"
    ? Fomito.turno.faixa({ titulo: "O caixa ainda não foi aberto", texto: loja ? "Abra o caixa no painel para lançar, servir e fechar contas. As mesas continuam pedindo pelo QR Code." : "Ainda não é possível lançar, servir nem fechar contas. Peça ao responsável que abra o caixa no painel. As mesas continuam pedindo pelo QR Code." })
    : s.caixa === "atrasado"
      ? Fomito.turno.faixa({ tipo: "perigo", titulo: `O caixa de ${s.diaDoCaixa} não foi fechado`, texto: loja ? "Feche esse caixa ou junte com o de hoje no painel para lançar pedidos novos." : "Ainda não é possível lançar pedidos novos. Peça ao responsável que feche esse caixa ou o junte ao de hoje no painel. Ainda é possível servir e fechar as contas que já estavam abertas." })
      : "";
  if (html === faixaTurnoGarcom) return;
  faixaTurnoGarcom = html;
  $("#avisoTurno").innerHTML = html;
}
document.addEventListener("fomito:estado", renderAvisoTurno);

/* ---------- 6. INÍCIO ---------- */
function atualizarTudo() {
  mesas = lerMesas();
  versaoComandas = JSON.stringify(comandas.abertas());
  renderParaServir();
  renderFiltros();
  renderMesas();
  if (estado.mesaAtual) renderComanda();
  /* Painel › Pedidos › Aguardando pagamento › "Fechar conta": já abre a janela de fechar a conta.
     Uma vez só (junção com a main): atualizarTudo roda a cada mudança nas comandas e reabria a janela.
     O parâmetro sai ANTES de conferir o turno: com o dia bloqueado, o aviso aparece uma vez, e não a cada atualização. */
  if (estado.mesaAtual && paramsTela.get("conta") && mesas[estado.mesaAtual - 1]?.comanda) {
    paramsTela.delete("conta");
    if (Fomito.turno.conferir()) abrirFechamento(mesas[estado.mesaAtual - 1]);
  }
}

$("#logo").innerHTML = Fomito.config.simbolo(Fomito.config.ler().marca);
if (usuarioLogado) {
  $("#nomeGarcom").textContent = usuarioLogado.nome;
  $("#perfilGarcom").textContent = sessao.PERFIS[usuarioLogado.perfil]?.nome || "Garçom";

  $("#avatarGarcom").setAttribute("aria-label", `Minha conta: ${usuarioLogado.nome}`);
  $("#voltarPainel").hidden = !["admin", "atendente"].includes(usuarioLogado.perfil);
}
$("#btnSair").addEventListener("click", () => sessao.sair());
/* Menu do usuário no avatar: alterar a senha, sair de todos os aparelhos, ajuda e sair */
Fomito.conta.ligarMenu($("#avatarGarcom"));
/* Aberto de dentro do painel (Comandas → tocar na mesa): mostra só a comanda daquela mesa,
   com os pedidos, Lançar itens e Fechar conta, igual ao garçom */
const paramsTela = new URLSearchParams(location.search);
if (paramsTela.get("embutido")) document.body.classList.add("embutido");
if (Number(paramsTela.get("mesa")) > 0) estado.mesaAtual = Number(paramsTela.get("mesa"));
atualizarTudo();
renderAvisoTurno();
if (estado.mesaAtual) renderComanda();

/* ---------- 7. AVISOS ----------
   A cada 3 segundos confere as comandas (o cliente pede pelo QR e a
   cozinha marca pronto em outros aparelhos). Pedido pronto para servir
   e conta pedida tocam o som, vibram e mostram a notificação do celular. */
/* Quadro de avisos (Lote 3B, alertas.js): som, notificação e "Manter a tela acesa", com aviso de teste */
alertas.quadroAvisos($("#avisoNotificacao"), { quando: "um pedido ficar pronto ou uma mesa pedir a conta" });

const verificarMudancasGarcom = () => {
  const agora = JSON.stringify(comandas.abertas());
  if (agora === versaoComandas) return;
  const antes = JSON.parse(versaoComandas);
  comandas.abertas().forEach((c) => {
    let velha = antes.find((x) => x.mesa === c.mesa);
    if (!velha) {
      if (c.rodadas[0]?.por === "qr") toast(`Mesa ${c.mesa} abriu comanda pelo QR Code${c.nome ? ` (${c.nome})` : ""}`, "mesa"); // a que o próprio garçom abriu não avisa
      velha = { rodadas: [], pediuConta: false }; // a parte que já nasce pronta (sem cozinha) avisa abaixo
    }
    if (velha.rodadas.length && c.rodadas.length > velha.rodadas.length) toast(`Mesa ${c.mesa} pediu mais itens`, "chama");
    /* Ficou pronto agora: chama o garçom */
    c.rodadas.forEach((r, i) => {
      if (r.status === "pronto" && !prontosAvisados.has(chaveRodada(c, r))) {
        prontosAvisados.add(chaveRodada(c, r));
        novasProntas.add(`${c.mesa}-${i}`);
        setTimeout(() => { novasProntas.delete(`${c.mesa}-${i}`); renderParaServir(); }, 4000);
        alertas.avisar(`Mesa ${String(c.mesa).padStart(2, "0")}: pronto para servir`, `${comandas.rotuloPedido(c, i)} · ${r.itens.map((it) => `${it.qtd}× ${it.nome || Fomito.produto(it.id).nome}`).join(", ")}`, `mesa-${c.mesa}-${i}`);
        toast(`Mesa ${c.mesa}: pedido pronto para servir`, "sino");
      }
    });
    if (c.pediuConta && !velha.pediuConta && !(c.contaPedidaPor?.quem && c.contaPedidaPor.quem === usuarioLogado.nome)) {
      const titulo = contaPeloCliente(c) ? `Mesa ${String(c.mesa).padStart(2, "0")} pediu a conta` : `Mesa ${String(c.mesa).padStart(2, "0")} enviada ao caixa${c.contaPedidaPor?.quem ? ` por ${c.contaPedidaPor.quem}` : ""}`;
      alertas.avisar(titulo, contaPeloCliente(c) ? "O cliente pediu a conta pelo celular" : "A conta está no caixa", `conta-${c.mesa}`);
      toast(titulo, "conta");
    }
  });
  atualizarTudo();
};
setInterval(verificarMudancasGarcom, 3000);
/* O servidor avisa na hora quando algo muda (pedido novo, pronto, conta...): confere sem esperar os 3 s */
document.addEventListener("fomito:estado", verificarMudancasGarcom);
