/* ==========================================================================
   FOMITO · PAINEL › AVALIAÇÕES (ajuste 74)
   --------------------------------------------------------------------------
   O que os clientes acharam dos pedidos (estrelas + comentário/sugestão).
     1. Números: nota média, quantas avaliações, satisfeitos e quantos avaliam
     2. Notas de 5 a 1 e os produtos mais bem avaliados / que pedem atenção
     3. Lista: filtros, comentário, estrelas de cada item, chamar no WhatsApp (a loja abre a conversa, nada automático)
        e esconder um comentário do cardápio (só o administrador)
   Os dados vêm de GET /avaliacoes (src/avaliacoes.js › doPainel).
   ========================================================================== */

let dadosAvaliacoes = null;
let filtroAvaliacoes = "todas";
let buscaAvaliacoes = "";
const escAv = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const FILTROS_AV = {
  todas: ["Todas", () => true, ""],
  comentario: ["Com comentário", (a) => !!a.comentario, "var(--roxo-medio)"],
  elogios: ["Elogios (4 e 5)", (a) => a.nota >= 4, "var(--verde)"],
  neutras: ["Neutras (3)", (a) => a.nota === 3, "var(--amarelo-escuro)"],
  criticas: ["Críticas (1 e 2)", (a) => a.nota <= 2, "var(--vermelho)"],
  ocultas: ["Ocultas", (a) => a.oculta, "var(--texto-fraco)"],
};

async function carregarAvaliacoes() {
  try { dadosAvaliacoes = await Fomito.api("GET", "/avaliacoes"); } catch (err) { dadosAvaliacoes = dadosAvaliacoes || { lista: [], concluidos30: 0 }; toast(err.message, "info"); }
  if (!$('[data-secao="avaliacoes"].secao').hidden) desenharAvaliacoes();
}
function renderAvaliacoes() {
  if (!dadosAvaliacoes) $('[data-secao="avaliacoes"].secao').innerHTML = Fomito.carregando("Carregando as avaliações…");
  else desenharAvaliacoes();
  carregarAvaliacoes();
}
/* Avaliação nova chega com a tela aberta: atualiza a cada minuto */
setInterval(() => { if (!$('[data-secao="avaliacoes"].secao').hidden) carregarAvaliacoes(); }, 60000);

/* ---------- 1. NÚMEROS ---------- */
function kpisAvaliacoes(lista, concluidos30) {
  const total = lista.length;
  const media = total ? lista.reduce((s, a) => s + a.nota, 0) / total : 0;
  const satisfeitos = total ? Math.round((lista.filter((a) => a.nota >= 4).length / total) * 100) : 0;
  const ultimos30 = lista.filter((a) => Date.now() - a.em < 30 * 86400000);
  const resposta = concluidos30 ? Math.min(100, Math.round((ultimos30.length / concluidos30) * 100)) : 0;
  const comComentario = lista.filter((a) => a.comentario).length;
  return `
    <div class="kpis">
      <div class="card kpi kpi--nota">
        <div class="kpi__rotulo" title="De 0 a 5 estrelas">Nota média${icone("estrela", "ic--sm")}</div>
        <div class="linha gap-10 alinha-centro"><div class="kpi__valor num">${total ? Fomito.notaTexto(media) : "-"}</div>${Fomito.estrelas(media)}</div>
      </div>
      <div class="card kpi" title="${ultimos30.length} nos últimos 30 dias · ${comComentario} com comentário">
        <div class="kpi__rotulo">Avaliações${icone("comentario", "ic--sm")}</div>
        <div class="kpi__valor num">${total}</div>
        <span class="pequeno suave">${ultimos30.length} em 30 dias</span>
      </div>
      <div class="card kpi" title="Deram 4 ou 5 estrelas">
        <div class="kpi__rotulo">Clientes satisfeitos${icone("check", "ic--sm")}</div>
        <div class="kpi__valor num">${total ? `${satisfeitos}%` : "-"}</div>
      </div>
      <div class="card kpi" title="Dos ${concluidos30} pedidos concluídos nos últimos 30 dias">
        <div class="kpi__rotulo">Quem avalia${icone("pessoas", "ic--sm")}</div>
        <div class="kpi__valor num">${concluidos30 ? `${resposta}%` : "-"}</div>
      </div>
    </div>`;
}

/* ---------- 2. NOTAS E PRODUTOS ---------- */
function blocoNotas(lista) {
  const total = lista.length;
  const dist = [1, 2, 3, 4, 5].map((n) => lista.filter((a) => a.nota === n).length);
  /* Produtos: estrela própria do item ou, sem ela, a nota do pedido */
  const prods = {};
  for (const a of lista) for (const it of a.itens || []) {
    const p = (prods[it.id] ||= { nome: it.nome, soma: 0, n: 0 });
    p.soma += it.nota || a.nota; p.n++;
  }
  const ranking = Object.values(prods).map((p) => ({ ...p, media: p.soma / p.n }));
  const melhores = ranking.filter((p) => p.media >= 4).sort((a, b) => b.media - a.media || b.n - a.n).slice(0, 5);
  const atencao = ranking.filter((p) => p.media < 3.5).sort((a, b) => a.media - b.media || b.n - a.n).slice(0, 5);
  const linhaProd = (p) => `
    <div class="av-prod"><span class="av-prod__nome">${escAv(p.nome)}</span><span class="av-prod__nota">${Fomito.estrelas(p.media, { classe: "estrelas--p" })}<b>${Fomito.notaTexto(p.media)}</b><span class="fraco">(${p.n})</span></span></div>`;
  return `
    <div class="duas-colunas av-colunas">
      <div class="card painel-card">
        <h3>Notas recebidas</h3>
        <div class="av-dist">
          ${[5, 4, 3, 2, 1].map((n) => `
            <button class="av-dist__linha" data-filtro-nota="${n}" title="Ver as avaliações de ${n} estrela${n === 1 ? "" : "s"}">
              <span class="av-dist__n">${n} ${Fomito.estrelas(1, { classe: "estrelas--p estrelas--uma" })}</span>
              <span class="av-dist__trilho"><span style="width:${total ? Math.round((dist[n - 1] / total) * 100) : 0}%"></span></span>
              <span class="av-dist__qtd">${dist[n - 1]}</span>
            </button>`).join("")}
        </div>
      </div>
      <div class="card painel-card">
        <h3>Produtos</h3>
        <div class="av-produtos">
          <div class="pilha gap-4"><span class="rotulo">Mais bem avaliados</span>${melhores.map(linhaProd).join("") || `<span class="pequeno fraco">Nenhum produto com 4 estrelas ou mais até o momento.</span>`}</div>
          <div class="pilha gap-4"><span class="rotulo">Pedem atenção</span>${atencao.map(linhaProd).join("") || `<span class="pequeno fraco">Nenhum produto abaixo de 3,5 estrelas.</span>`}</div>
        </div>
      </div>
    </div>`;
}

/* ---------- 3. LISTA ---------- */
let notaFiltro = 0; // tocar numa barra de "Notas recebidas" filtra só aquela nota
function blocoListaAvaliacoes(lista) {
  const termo = Fomito.paraBusca(buscaAvaliacoes);
  const mostrar = lista
    .filter(FILTROS_AV[filtroAvaliacoes][1])
    .filter((a) => !notaFiltro || a.nota === notaFiltro)
    .filter((a) => !termo || Fomito.paraBusca(`${a.nome} ${a.num ?? ""} ${a.comanda ?? ""} ${a.comentario} ${(a.itens || []).map((i) => i.nome).join(" ")}`).includes(termo));
  const data = (t) => new Date(t).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " às " + new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const zap = (tel, nome, num) => {
    const d = Fomito.clientes.soDigitos(tel || "");
    return d.length >= 10 ? `https://wa.me/55${d}?text=${encodeURIComponent(`Olá, ${String(nome || "").split(" ")[0]}! Aqui é da ${Fomito.config.ler().marca.nome}. Recebemos sua avaliação do ${num} e agradecemos o retorno.`)}` : "";
  };
  return `
    <section class="card painel-card">
      <div class="painel-card__topo quebra">
        <div class="pilha gap-2"><h3 title="O cliente avalia em Meus pedidos, com a conta conectada, em até 30 dias após a entrega, a retirada ou o pagamento da comanda da mesa. Quem ativou as notificações do app recebe o convite junto com o aviso de &quot;Entregue&quot;, &quot;Retirado&quot; e &quot;Conta paga&quot; da mesa. A média e os comentários aparecem no cardápio (só o primeiro nome e a inicial).">O que os clientes disseram</h3><span class="pequeno suave">${mostrar.length} de ${lista.length}${notaFiltro ? ` · apenas ${notaFiltro} estrela${notaFiltro === 1 ? "" : "s"} <button class="link-botao" data-filtro-nota="0">limpar filtro</button>` : ""}</span></div>
        <label class="busca-painel">${icone("busca", "ic--sm")}<input id="buscaAvaliacoes" placeholder="Buscar avaliação" title="Busca por cliente, pedido, produto ou palavra do comentário" aria-label="Buscar avaliação por cliente, pedido, produto ou palavra" value="${escAv(buscaAvaliacoes)}"></label>
      </div>
      <div class="filtros-forma" role="group" aria-label="Filtrar avaliações">
        ${Object.entries(FILTROS_AV).map(([id, [nome, fn, cor]]) => {
          const n = lista.filter(fn).length;
          return id !== "todas" && !n ? "" : `<button class="chip-forma ${filtroAvaliacoes === id ? "ativo" : ""}" data-filtro-av="${id}" aria-pressed="${filtroAvaliacoes === id}">${cor ? `<i class="chip-forma__ponto" style="--cor:${cor}"></i>` : ""}${nome}<span class="chip-forma__n">${n}</span></button>`;
        }).join("")}
      </div>
      <div class="av-lista">
        ${mostrar.map((a) => {
          const ref = a.comanda ? `comanda #${a.comanda}` : `pedido #${a.num}`;
          const link = zap(a.telefone, a.nome, ref);
          return `
          <article class="av-item ${a.oculta ? "av-item--oculta" : ""} ${a.nota <= 2 ? "av-item--critica" : ""}">
            <div class="av-item__nota"><b>${a.nota}</b>${Fomito.estrelas(a.nota, { classe: "estrelas--p" })}<span>${Fomito.NOMES_NOTA[a.nota]}</span></div>
            <div class="av-item__corpo">
              <div class="av-item__topo">
                <span class="forte">${escAv(a.nome)}</span>
                <span class="pequeno fraco">${a.comanda ? `Comanda #${a.comanda} · ${a.mesa != null ? Fomito.comandas.mesaTexto(a.mesa) : "Mesa"}` : `Pedido #${a.num} · ${a.modo === "entrega" ? "Entrega" : "Retirada"}`}${a.total != null ? ` · ${moeda(a.total)}` : ""} · avaliado ${data(a.editadaEm || a.em)}${a.editadaEm ? " (avaliação alterada)" : ""}</span>
                ${a.oculta ? `<span class="tag tag--cinza">Oculto no cardápio</span>` : ""}
              </div>
              ${a.comentario ? `<p class="av-item__texto">${escAv(a.comentario)}</p>` : `<p class="pequeno fraco margem-0">Avaliação sem comentário.</p>`}
              <div class="av-item__itens">${(a.itens || []).map((i) => `<span class="av-chip">${escAv(i.nome)}${i.nota ? ` ${Fomito.estrelas(i.nota, { classe: "estrelas--p" })}` : ""}</span>`).join("")}</div>
            </div>
            <div class="av-item__acoes">
              ${link ? `<a class="btn btn--contorno btn--sm" href="${link}" target="_blank" rel="noopener">${icone("whatsapp", "ic--sm")} Enviar no WhatsApp</a>` : ""}
              ${pode("avaliacoes.ocultar") && a.comentario ? `<button class="btn btn--contorno btn--sm" data-ocultar-av="${a.id}" data-oculta="${a.oculta ? "0" : "1"}">${icone(a.oculta ? "externo" : "cadeado", "ic--sm")} ${a.oculta ? "Exibir no cardápio" : "Ocultar do cardápio"}</button>` : ""}
            </div>
          </article>`;
        }).join("") || (lista.length ? Fomito.vazio("Nenhuma avaliação com esse filtro.", { icone: "busca" }) : Fomito.vazio("As avaliações aparecem aqui quando os clientes avaliam em Meus pedidos (quem ativou as notificações do app recebe o convite no celular).", { icone: "comentario", titulo: "Nenhuma avaliação recebida até o momento" }))}
      </div>
    </section>`;
}

function desenharAvaliacoes() {
  const { lista, concluidos30 } = dadosAvaliacoes;
  const sec = $('[data-secao="avaliacoes"].secao');
  const foco = document.activeElement?.id === "buscaAvaliacoes" ? document.activeElement.selectionStart : null;
  sec.innerHTML = `
    ${kpisAvaliacoes(lista, concluidos30)}
    ${blocoNotas(lista)}
    ${blocoListaAvaliacoes(lista)}`;
  if (foco != null) { const i = $("#buscaAvaliacoes"); i.focus(); i.setSelectionRange(foco, foco); }
}

document.addEventListener("click", async (e) => {
  if (!e.target.closest('[data-secao="avaliacoes"].secao')) return;
  const f = e.target.closest("[data-filtro-av]");
  if (f) { filtroAvaliacoes = f.dataset.filtroAv; return desenharAvaliacoes(); }
  const n = e.target.closest("[data-filtro-nota]");
  if (n) { notaFiltro = Number(n.dataset.filtroNota) === notaFiltro ? 0 : Number(n.dataset.filtroNota); filtroAvaliacoes = "todas"; return desenharAvaliacoes(); }
  const o = e.target.closest("[data-ocultar-av]");
  if (o) {
    const oculta = o.dataset.oculta === "1";
    await Fomito.acao("POST", `/avaliacoes/${o.dataset.ocultarAv}/ocultar`, { oculta });
    toast(oculta ? "Comentário ocultado no cardápio. A avaliação continua disponível aqui." : "Comentário exibido novamente no cardápio.", "check");
    carregarAvaliacoes();
  }
});
document.addEventListener("input", (e) => {
  if (e.target.id !== "buscaAvaliacoes") return;
  buscaAvaliacoes = e.target.value;
  desenharAvaliacoes();
});
