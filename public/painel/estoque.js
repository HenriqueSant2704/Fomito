/* ==========================================================================
   FOMITO · PAINEL › ESTOQUE (ajuste 80)
   --------------------------------------------------------------------------
   Carregado antes do painel.js (usa dados, moeda, icone, $, toast dele).
     1. Estado e ajudantes (unidades, números, nomes)
     2. Abas: Itens · Compras · Fornecedores · Movimentações · Relatório
     3. Item do estoque: cadastrar, editar, entrada/saída manual
     4. Compra: manual ou importando o XML da nota (preenche tudo e
        cadastra o fornecedor novo)
     5. Contagem (opcional): o sistema mostra quanto deveria ter, a pessoa
        conta, e a diferença entra como perda ou sobra
     6. Fornecedores
     7. Cliques e digitação

   A baixa dos ingredientes é automática, no servidor (src/estoque.js):
   quando o pedido vai para o preparo, sai o que a ficha técnica do produto diz.
   ========================================================================== */

/* ---------- 1. ESTADO E AJUDANTES ---------- */
const est = {
  aba: "itens",        // itens | compras | fornecedores | movimentos | relatorio
  filtro: "todos",     // todos | ingrediente | revenda | repor
  busca: "",
  compras: null,       // GET /estoque/compras
  fornecedores: null,  // GET /estoque/fornecedores
  movs: null,          // GET /estoque/movimentos
  movFiltro: { dias: "7", item: "", tipo: "" },
  rel: null,           // GET /estoque/relatorio
  relDias: "7",
  compra: null,        // rascunho da compra aberta (null = listas)
  contagem: null,      // { valores: {id: texto}, busca } quando a contagem está aberta
};

const UN = Fomito.unidades;
const estItens = () => Fomito.estado.estoque || [];
const estItem = (id) => estItens().find((i) => i.id === Number(id));
const estEsc = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const qtdTexto = (q, unidade) => UN.formatar(q, unidade);
const secaoEstoque = () => $('[data-secao="estoque"].secao');

/** Número digitado no jeito brasileiro: "1,5" · "1.250" (mil) · "1.250,75" · "0.5" */
function estNum(v) {
  const t = String(v ?? "").trim().replace(/\s/g, "");
  if (!t) return NaN;
  if (t.includes(",")) return parseFloat(t.replace(/\./g, "").replace(",", "."));
  if (/^\d{1,3}(\.\d{3})+$/.test(t)) return parseFloat(t.replace(/\./g, ""));
  return parseFloat(t);
}

/** Quantidade na unidade do item, aceitando "2 kg", "1,5 L", "300 g", "12" */
function estQtd(texto, unidade) {
  const m = /^\s*([\d.,]+)\s*(kg|g|l|lt|ml|un|und)?\s*$/i.exec(String(texto || ""));
  if (!m) return NaN;
  const n = estNum(m[1]);
  const u = (m[2] || "").toLowerCase();
  if (unidade === "g" && u === "kg") return n * 1000;
  if (unidade === "ml" && (u === "l" || u === "lt")) return n * 1000;
  return n;
}

/** Custo médio no jeito de ler: R$ por kg, por litro ou por unidade */
function custoTexto(item) {
  if (!item.custo) return "-";
  if (item.unidade === "g") return `${moeda(item.custo * 1000)}/kg`;
  if (item.unidade === "ml") return `${moeda(item.custo * 1000)}/L`;
  return `${moeda(item.custo)}/un`;
}

/** Onde o item é usado: produtos (ficha técnica) e adicionais */
function usosDoItem(id) {
  const n = Number(id);
  const produtos = dados.produtos.filter((p) => (p.ficha || []).some((l) => l.item === n));
  const adicionais = [...new Set(Object.values(dados.adicionais || {}).flat().filter((a) => a.item === n).map((a) => a.nome))];
  return { produtos, adicionais };
}

/** Ficha do produto: completa, incompleta (linha sem item ou sem quantidade) ou vazia */
function situacaoFicha(p) {
  const ficha = p.ficha || [];
  if (!ficha.length) return "vazia";
  return ficha.every((l) => l.item && l.qtd > 0 && estItem(l.item)) ? "completa" : "incompleta";
}
const SELO_SITUACAO = {
  acabou: `<span class="tag tag--vermelho">Esgotado</span>`,
  baixo: `<span class="tag tag--amarelo">Repor</span>`,
  novo: `<span class="tag">Sem estoque registrado</span>`,
  ok: "",
};
const TIPOS_MOV_ESTOQUE = {
  compra: ["Compra", "verde"], baixa: ["Pedido", "cinza"], devolucao: ["Devolução", "laranja"], venda: ["Venda rápida", "cinza"],
  contagem: ["Contagem", "amarelo"], perda: ["Perda", "vermelho"], entrada: ["Entrada", "verde"], saida: ["Saída manual", "laranja"],
  retirada: ["Retirada do dia", "laranja"], sobra: ["Retorno de sobra", "verde"],
};
/* Data do dia no fuso de quem usa (toISOString é UTC: à noite já virava o dia seguinte) */
const diaISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const diasAtras = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return diaISO(d); };
const hojeISO = () => diaISO(new Date());
const dataBR = (iso) => (iso ? iso.split("-").reverse().join("/") : "-");
const horaMov = (t) => new Date(t).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const precisaRepor = () => estItens().filter((i) => i.situacao === "acabou" || i.situacao === "baixo");

/* ---------- 2. ABAS ---------- */
/* Ajuste 84: como o estoque sai. false = manual (retirada do dia); true = automático pela ficha técnica */
const estoqueAuto = () => Fomito.config.ler().estoque?.automatico === true;
/* Ajuste 87: a Produção do cliente roda SEM o módulo de estoque (o servidor diz em config.estoque.ligado).
   Desligado: some o menu Estoque, os avisos de estoque e a ficha técnica vira só a lista de ingredientes. */
const estoqueLigado = () => Fomito.config.ler().estoque?.ligado !== false;

function renderEstoque() {
  const secao = secaoEstoque();
  if (est.compra) return (secao.innerHTML = editorCompra());
  if (est.contagem) return (secao.innerHTML = telaContagem());
  if (est.lote) return (secao.innerHTML = telaLote());
  const abas = [["itens", "estoque", "Itens"], ["compras", "nota", "Compras"], ["fornecedores", "fornecedor", "Fornecedores"], ["movimentos", "relogio", "Movimentações"], ["relatorio", "sobe", "Relatório"]];
  secao.innerHTML = `
    <nav class="abas">${abas.map(([id, ic, nome]) => `<button class="aba ${est.aba === id ? "ativo" : ""}" data-aba-estoque="${id}">${icone(ic, "ic--sm")}${nome}</button>`).join("")}</nav>
    ${{ itens: abaItens, compras: abaCompras, fornecedores: abaFornecedores, movimentos: abaMovimentos, relatorio: abaRelatorio }[est.aba]()}`;
  const carregar = { compras: carregarCompras, fornecedores: carregarFornecedores, movimentos: carregarMovimentos, relatorio: carregarRelatorio }[est.aba];
  if (carregar && !carregar.emAndamento) carregar();
}

/* Quando o estado muda (pedido aceito, compra lançada em outro computador), a lista acompanha */
document.addEventListener("fomito:estado", () => {
  const s = secaoEstoque();
  if (!s || s.hidden || est.compra || est.contagem || est.lote) return;
  if (est.aba === "itens" && !s.contains(document.activeElement?.closest?.("input") || null)) renderEstoque();
});

function abaItens() {
  const todos = estItens();
  const termo = Fomito.paraBusca(est.busca);
  const lista = todos.filter((i) => (est.filtro === "todos" || (est.filtro === "repor" ? i.situacao === "acabou" || i.situacao === "baixo" : i.tipo === est.filtro))
    && Fomito.paraBusca(i.nome).includes(termo));
  const repor = precisaRepor().length;
  const valor = todos.reduce((s, i) => s + Math.max(0, i.atual) * i.custo, 0);
  const produtos = dados.produtos.filter((p) => !p.arquivado);
  const completas = produtos.filter((p) => situacaoFicha(p) === "completa").length;
  const filtros = [["todos", "Todos", todos.length], ["ingrediente", "Ingredientes", todos.filter((i) => i.tipo === "ingrediente").length], ["revenda", "Revenda", todos.filter((i) => i.tipo === "revenda").length], ["uso", "Uso na cozinha", todos.filter((i) => i.tipo === "uso").length], ["repor", "A repor", repor]];
  return `
    <div class="kpis">
      <div class="card kpi"><span class="kpi__rotulo">Itens no estoque ${icone("estoque", "ic--sm")}</span><span class="kpi__valor">${todos.length}</span><span class="variacao">ingredientes e produtos de revenda</span></div>
      <div class="card kpi ${repor ? "kpi--alerta" : ""}"><span class="kpi__rotulo">Itens a repor ${icone("info", "ic--sm")}</span><span class="kpi__valor">${repor}</span><span class="variacao">${(() => { const acabaram = todos.filter((i) => i.situacao === "acabou").length; return !repor ? "todos acima do mínimo" : acabaram === repor ? (acabaram === 1 ? "esgotado" : "esgotados") : acabaram ? `${acabaram} esgotado(s), ${repor - acabaram} no mínimo` : "atingiram o mínimo"; })()}</span></div>
      <div class="card kpi"><span class="kpi__rotulo">Valor em estoque ${icone("moeda", "ic--sm")}</span><span class="kpi__valor">${moeda(valor)}</span><span class="variacao">pelo custo médio das compras</span></div>
      ${!estoqueAuto() ? `<div class="card kpi"><span class="kpi__rotulo">Saída do estoque ${icone("saida", "ic--sm")}</span><span class="kpi__valor kpi__valor--texto">Manual</span><span class="variacao">retirada do dia e sobra</span></div>` : ""}
      <div class="card kpi" ${estoqueAuto() ? "" : "hidden"}><span class="kpi__rotulo">Fichas técnicas ${icone("cardapio", "ic--sm")}</span><span class="kpi__valor">${completas} <small class="kpi__de">de ${produtos.length}</small></span><span class="variacao">${completas === produtos.length ? "todos os produtos com baixa automática" : `${produtos.length - completas} produto(s) sem ficha completa`}</span></div>
    </div>
    ${cartaoModoEstoque()}
    ${ehAdmin && estoqueAuto() && completas < produtos.length ? `
      <div class="aviso aviso--estoque">${icone("info", "ic--sm")}<span><b>${produtos.length - completas} produto(s) do cardápio ainda sem baixa completa</b>: vincule os ingredientes a itens do estoque e informe as quantidades.</span><button class="btn btn--contorno btn--sm" data-ver-fichas>Ver no cardápio</button></div>` : ""}

    <div class="card painel-card">
      <div class="entre" style="flex-wrap:wrap;gap:12px">
        <nav class="filtros">${filtros.map(([id, nome, n]) => `<button class="filtro ${est.filtro === id ? "ativo" : ""}" data-filtro-estoque="${id}">${nome} <small>${n}</small></button>`).join("")}</nav>
        <div class="linha" style="gap:8px;flex-wrap:wrap">
          <label class="busca-painel">${icone("busca", "ic--sm")}<input id="buscaEstoque" placeholder="Buscar item" value="${estEsc(est.busca)}"></label>
          ${estoqueAuto() ? "" : `<button class="btn btn--secundario btn--sm" data-lote="retirada" title="Itens retirados pela cozinha para uso no dia">${icone("saida", "ic--sm")} Retirada do dia</button>
          <button class="btn btn--contorno btn--sm" data-lote="sobra" title="Sobra da retirada devolvida ao estoque">${icone("recebido", "ic--sm")} Devolver sobra</button>`}
          <button class="btn btn--contorno btn--sm" data-dar-saida title="Itens retirados do estoque para uso (embalagem, óleo, ketchup...)">${icone("saida", "ic--sm")} Registrar saída</button>
          <button class="btn btn--contorno btn--sm" data-contar-estoque title="Opcional: confira as quantidades e corrija o sistema">${icone("contar", "ic--sm")} Contar estoque</button>
          <button class="btn btn--contorno btn--sm" data-nova-compra>${icone("nota", "ic--sm")} Lançar compra</button>
          <button class="btn btn--primario btn--sm" data-novo-item>${icone("mais", "ic--sm")} Novo item</button>
        </div>
      </div>
      <div class="tabela-rolagem">
        <table class="tabela tabela--estoque">
          <thead><tr><th>Item</th><th>Em estoque</th><th>Mínimo</th><th>Custo médio</th><th class="dir">Valor</th><th>Usado em</th><th></th></tr></thead>
          <tbody>
            ${lista.map((i) => {
              const usos = usosDoItem(i.id);
              const ondeUsa = [...usos.produtos.map((p) => p.nome), ...usos.adicionais.map((a) => `adicional ${a}`)];
              const barra = i.minimo > 0 ? Math.max(4, Math.min(100, Math.round((Math.max(0, i.atual) / (i.minimo * 3)) * 100))) : null;
              return `
              <tr class="linha-clicavel" data-editar-item="${i.id}">
                <td><div class="pilha" style="gap:2px"><span class="forte linha" style="gap:8px">${estEsc(i.nome)} ${SELO_SITUACAO[i.situacao]}</span><span class="pequeno fraco">${i.tipo === "revenda" ? `Revenda${i.precoVenda != null ? ` · preço de venda ${moeda(i.precoVenda)}` : ""}` : i.tipo === "uso" ? "Uso na cozinha · saída manual" : "Ingrediente"} · em ${UN.UNIDADES[i.unidade].nome}</span></div></td>
                <td><div class="pilha" style="gap:5px;min-width:120px"><span class="num forte ${i.situacao === "acabou" ? "texto-vermelho" : ""}">${qtdTexto(i.atual, i.unidade)}</span>${barra !== null ? `<span class="nivel nivel--${i.situacao}"><span style="width:${barra}%"></span></span>` : ""}</div></td>
                <td class="num suave">${i.minimo > 0 ? qtdTexto(i.minimo, i.unidade) : `<span class="fraco">sem mínimo</span>`}</td>
                <td class="num suave">${custoTexto(i)}</td>
                <td class="dir num">${i.custo ? moeda(Math.max(0, i.atual) * i.custo) : "-"}</td>
                <td class="pequeno suave">${ondeUsa.length ? `<span title="${estEsc(ondeUsa.join(", "))}">${ondeUsa.length} ${ondeUsa.length === 1 ? "produto" : "produtos"}</span>` : `<span class="fraco">${i.tipo === "revenda" ? "venda rápida" : i.tipo === "uso" ? "saída manual" : "nenhum"}</span>`}</td>
                <td class="dir"><span class="linha" style="gap:4px;justify-content:flex-end" data-sem-abrir>
                  ${i.tipo === "uso"
                    ? `<button class="btn btn--contorno btn--sm" data-saida-item="${i.id}" title="Registrar retirada para uso">${icone("saida", "ic--sm")} Registrar saída</button>`
                    : `<button class="btn btn--contorno btn--sm" data-ajustar-item="${i.id}" title="Entrada ou saída manual">${icone("ajustes", "ic--sm")} Ajustar</button>`}
                  <button class="btn-icone btn-icone--sm" data-historico-item="${i.id}" aria-label="Movimentações de ${estEsc(i.nome)}" title="Movimentações">${icone("relogio", "ic--sm")}</button>
                </span></td>
              </tr>`;
            }).join("") || `<tr><td colspan="7" class="suave" style="text-align:center;padding:32px">${todos.length ? "Nenhum item neste filtro." : "Nenhum item cadastrado no estoque. Cadastre os ingredientes (pão, carne, queijo...) e os produtos de revenda (refrigerante, bala) ou importe o XML de uma nota de compra."}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>`;
}

/* ----- Compras ----- */
async function carregarCompras() {
  carregarCompras.emAndamento = true;
  try {
    [est.compras, est.fornecedores] = await Promise.all([Fomito.api("GET", "/estoque/compras"), Fomito.api("GET", "/estoque/fornecedores")]);
  } catch (err) { toast(err.message, "info"); est.compras = est.compras || []; }
  carregarCompras.emAndamento = false;
  if (!secaoEstoque().hidden && est.aba === "compras" && !est.compra) secaoEstoque().querySelector("#listaCompras").innerHTML = listaCompras();
}

function abaCompras() {
  return `
    <div class="card painel-card">
      <div class="painel-card__topo" style="flex-wrap:wrap">
        <div class="pilha" style="gap:2px"><h3>Compras</h3><span class="pequeno suave">Cada compra entra no estoque e atualiza o custo médio. Na importação da nota fiscal, o novo fornecedor é cadastrado automaticamente.</span></div>
        <span class="linha" style="gap:8px;flex-wrap:wrap">
          <label class="btn btn--secundario btn--sm" for="arquivoNota">${icone("enviar", "ic--sm")} Importar XML da nota</label>
          <input type="file" id="arquivoNota" accept=".xml,text/xml,application/xml" hidden>
          <button class="btn btn--primario btn--sm" data-nova-compra>${icone("mais", "ic--sm")} Lançar compra manual</button>
        </span>
      </div>
      <div id="listaCompras">${listaCompras()}</div>
    </div>`;
}

function listaCompras() {
  if (!est.compras) return `<p class="suave">Carregando as compras...</p>`;
  if (!est.compras.length) return `<div class="vazio-estoque">${icone("nota")}<div class="pilha" style="gap:2px"><b>Nenhuma compra registrada</b><span class="pequeno suave">Ao receber mercadorias, importe o XML da nota (enviado pelo fornecedor por e-mail ou disponível no portal da nota) ou registre item por item.</span></div></div>`;
  return `
    <div class="tabela-rolagem"><table class="tabela">
      <thead><tr><th>Data</th><th>Fornecedor</th><th>Nota</th><th>Itens</th><th>Origem</th><th class="dir">Total</th></tr></thead>
      <tbody>${est.compras.map((c) => `
        <tr class="linha-clicavel ${c.cancelada ? "linha-riscada" : ""}" data-ver-compra="${c.id}">
          <td class="num">${dataBR(c.data)}</td>
          <td class="forte">${estEsc(c.fornecedorNome || "Sem fornecedor")}</td>
          <td class="suave">${c.numero ? `nº ${estEsc(c.numero)}` : "-"}</td>
          <td class="suave pequeno">${c.itens.length} ${c.itens.length === 1 ? "item" : "itens"} · ${estEsc(c.itens.slice(0, 3).map((x) => x.nome).join(", "))}${c.itens.length > 3 ? "..." : ""}</td>
          <td>${c.cancelada ? `<span class="tag tag--vermelho">Cancelada</span>` : c.origem === "xml" ? `<span class="tag tag--verde">Nota (XML)</span>` : `<span class="tag tag--cinza">Manual</span>`}</td>
          <td class="dir num forte">${moeda(c.total)}</td>
        </tr>`).join("")}</tbody>
    </table></div>`;
}

function verCompra(id) {
  const c = (est.compras || []).find((x) => x.id === Number(id));
  if (!c) return;
  const camada = janelaEstoque(`Compra #${c.id}`, `
    <div class="conferencia">
      <div class="entre"><span class="suave">Fornecedor</span><span class="forte">${estEsc(c.fornecedorNome || "Sem fornecedor")}</span></div>
      <div class="entre"><span class="suave">Nota · data</span><span>${c.numero ? `nº ${estEsc(c.numero)}` : "sem número"} · ${dataBR(c.data)}</span></div>
      <div class="entre"><span class="suave">Lançada por</span><span>${estEsc(c.por || "-")} · ${horaMov(c.em)} · ${c.origem === "xml" ? "pelo XML da nota" : "manual"}</span></div>
    </div>
    <div class="tabela-rolagem"><table class="tabela tabela--compacta">
      <thead><tr><th>Item</th><th>Quantidade comprada</th><th>Entrada no estoque</th><th class="dir">Total</th></tr></thead>
      <tbody>${c.itens.map((x) => `<tr><td><div class="pilha" style="gap:0"><span class="forte">${estEsc(x.nome)}</span>${x.xprod ? `<span class="pequeno fraco">${estEsc(x.xprod)}</span>` : ""}</div></td><td class="num">${String(x.qtd).replace(".", ",")} ${x.unidade}${x.fator && ![1, 1000, 12].includes(x.fator) ? ` de ${qtdTexto(x.fator, x.unidadeItem)}` : ""}</td><td class="num">${qtdTexto(x.base, x.unidadeItem)}</td><td class="dir num">${moeda(x.total)}</td></tr>`).join("")}</tbody>
      <tfoot><tr><td colspan="3" class="forte">Total</td><td class="dir num forte">${moeda(c.total)}</td></tr></tfoot>
    </table></div>
    ${c.obs ? `<p class="pequeno suave">${estEsc(c.obs)}</p>` : ""}
    ${c.cancelada ? `<div class="aviso">${icone("info", "ic--sm")}<span>Cancelada por ${estEsc(c.cancelada.por)} em ${horaMov(c.cancelada.em)}: ${estEsc(c.cancelada.motivo)}. Os itens foram retirados novamente do estoque.</span></div>`
      : ehAdmin ? `<button class="btn btn--perigo btn--sm" data-cancelar-compra="${c.id}" style="align-self:flex-start">${icone("fechar", "ic--sm")} Cancelar esta compra</button>` : ""}`, { largura: 640 });
  camada.addEventListener("click", async (e) => {
    if (!e.target.closest("[data-cancelar-compra]")) return;
    const r = await Fomito.dialogo({ titulo: "Cancelar a compra?", texto: "Use quando a compra tiver sido lançada incorretamente. As quantidades que ela adicionou serão retiradas do estoque, e a compra ficará riscada na lista.", campos: [{ id: "motivo", rotulo: "Motivo", obrigatorio: true, placeholder: "Ex.: lançada em duplicidade" }], confirmar: "Cancelar compra", perigo: true });
    if (!r) return;
    await Fomito.acao("POST", `/estoque/compras/${c.id}/cancelar`, r);
    camada.remove();
    toast("Compra cancelada. O estoque foi atualizado.", "lixo");
    carregarCompras();
  });
}

/* ----- Fornecedores ----- */
async function carregarFornecedores() {
  carregarFornecedores.emAndamento = true;
  try { est.fornecedores = await Fomito.api("GET", "/estoque/fornecedores"); } catch (err) { toast(err.message, "info"); est.fornecedores = est.fornecedores || []; }
  carregarFornecedores.emAndamento = false;
  if (!secaoEstoque().hidden && est.aba === "fornecedores" && !est.compra) secaoEstoque().querySelector("#listaFornecedores").innerHTML = listaFornecedores();
}

function abaFornecedores() {
  return `
    <div class="card painel-card">
      <div class="painel-card__topo" style="flex-wrap:wrap">
        <div class="pilha" style="gap:2px"><h3>Fornecedores</h3><span class="pequeno suave">Fornecedores da loja. Os fornecedores importados pela nota fiscal são cadastrados automaticamente, com CNPJ, telefone e endereço.</span></div>
        <button class="btn btn--primario btn--sm" data-novo-fornecedor>${icone("mais", "ic--sm")} Novo fornecedor</button>
      </div>
      <div id="listaFornecedores">${listaFornecedores()}</div>
    </div>`;
}

const formatarDoc = (d) => (d?.length === 14 ? d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5") : d?.length === 11 ? d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4") : d || "");
function listaFornecedores() {
  if (!est.fornecedores) return `<p class="suave">Carregando os fornecedores...</p>`;
  if (!est.fornecedores.length) return `<div class="vazio-estoque">${icone("fornecedor")}<div class="pilha" style="gap:2px"><b>Nenhum fornecedor cadastrado</b><span class="pequeno suave">Cadastre aqui ou importe uma nota: o fornecedor da nota é cadastrado automaticamente.</span></div></div>`;
  return `
    <div class="tabela-rolagem"><table class="tabela">
      <thead><tr><th>Fornecedor</th><th>CNPJ</th><th>Contato</th><th>Compras</th><th>Última</th><th class="dir">Total comprado</th><th></th></tr></thead>
      <tbody>${est.fornecedores.map((f) => `
        <tr class="linha-clicavel" data-editar-fornecedor="${f.id}">
          <td><div class="pilha" style="gap:0"><span class="forte">${estEsc(f.fantasia || f.nome)}</span>${f.fantasia && f.fantasia !== f.nome ? `<span class="pequeno fraco">${estEsc(f.nome)}</span>` : ""}</div></td>
          <td class="num suave">${formatarDoc(f.cnpj) || "-"}</td>
          <td class="suave pequeno">${[f.telefone, f.email].filter(Boolean).map(estEsc).join(" · ") || "-"}</td>
          <td class="num">${f.compras}</td>
          <td class="num suave">${dataBR(f.ultima)}</td>
          <td class="dir num forte">${moeda(f.gasto)}</td>
          <td class="dir"><button class="btn-icone btn-icone--sm" aria-label="Editar fornecedor">${icone("editar", "ic--sm")}</button></td>
        </tr>`).join("")}</tbody>
    </table></div>`;
}

async function janelaFornecedor(id) {
  const f = id ? (est.fornecedores || []).find((x) => x.id === Number(id)) : null;
  const r = await Fomito.dialogo({
    titulo: f ? "Editar fornecedor" : "Novo fornecedor",
    campos: [
      { id: "nome", rotulo: "Nome (razão social)", valor: f?.nome || "", obrigatorio: true, max: 100, placeholder: "Ex.: Distribuidora Boa Mesa Ltda" },
      { id: "fantasia", rotulo: "Nome fantasia", valor: f?.fantasia || "", max: 100, placeholder: "Nome usado pela loja (opcional)" },
      { id: "cnpj", rotulo: "CNPJ ou CPF", valor: formatarDoc(f?.cnpj) || "", max: 20, placeholder: "Opcional" },
      { id: "telefone", rotulo: "Telefone / WhatsApp", valor: f?.telefone || "", max: 30 },
      { id: "email", rotulo: "E-mail", valor: f?.email || "", max: 100 },
      { id: "endereco", rotulo: "Endereço", valor: f?.endereco || "", max: 200 },
      { id: "obs", rotulo: "Observação", valor: f?.obs || "", tipo: "textarea", max: 300, placeholder: "Ex.: entrega às terças, pedido mínimo R$ 200" },
    ],
    confirmar: f ? "Salvar fornecedor" : "Cadastrar fornecedor",
  }, (camada) => {
    if (f && ehAdmin) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "btn btn--sm"; b.style.cssText = "color:var(--vermelho-escuro);margin-right:auto";
      b.innerHTML = `${icone("lixo", "ic--sm")} Excluir`;
      b.addEventListener("click", async () => {
        if (!(await Fomito.confirmar(`Excluir ${f.fantasia || f.nome}?`, "O fornecedor será removido da lista. As compras anteriores mantêm o nome dele.", "Excluir"))) return;
        await Fomito.acao("DELETE", `/estoque/fornecedores/${f.id}`);
        camada.querySelector("[data-cancelar]").click();
        toast("Fornecedor excluído", "lixo");
        carregarFornecedores();
      });
      camada.querySelector(".dialogo__acoes").prepend(b);
    }
  });
  if (!r) return null;
  const salvo = await Fomito.acao(f ? "PUT" : "POST", `/estoque/fornecedores${f ? `/${f.id}` : ""}`, r);
  toast(f ? "Fornecedor salvo" : `${salvo.fantasia || salvo.nome} cadastrado`, "check");
  await carregarFornecedores();
  return salvo;
}

/* ----- Movimentações ----- */
async function carregarMovimentos() {
  carregarMovimentos.emAndamento = true;
  const f = est.movFiltro;
  const q = new URLSearchParams({ de: diasAtras(Number(f.dias) - 1), ate: hojeISO(), ...(f.item ? { item: f.item } : {}), ...(f.tipo ? { tipo: f.tipo } : {}) });
  try { est.movs = await Fomito.api("GET", `/estoque/movimentos?${q}`); } catch (err) { toast(err.message, "info"); est.movs = []; }
  carregarMovimentos.emAndamento = false;
  const el = secaoEstoque().querySelector("#listaMovimentos");
  if (el) el.innerHTML = listaMovimentos();
}

function abaMovimentos() {
  const f = est.movFiltro;
  return `
    <div class="card painel-card">
      <div class="painel-card__topo" style="flex-wrap:wrap">
        <div class="pilha" style="gap:2px"><h3>Movimentações</h3><span class="pequeno suave">Todas as entradas e saídas: pedidos (baixa automática), compras, vendas rápidas, contagens e ajustes.</span></div>
        <span class="linha filtros-estoque" style="gap:8px;flex-wrap:wrap">
          <select class="input input--sm" data-mov-filtro="dias" aria-label="Período">${[["1", "Hoje"], ["7", "7 dias"], ["30", "30 dias"], ["90", "90 dias"]].map(([v, t]) => `<option value="${v}" ${f.dias === v ? "selected" : ""}>${t}</option>`).join("")}</select>
          <select class="input input--sm" data-mov-filtro="item" aria-label="Item"><option value="">Todos os itens</option>${estItens().map((i) => `<option value="${i.id}" ${String(f.item) === String(i.id) ? "selected" : ""}>${estEsc(i.nome)}</option>`).join("")}</select>
          <select class="input input--sm" data-mov-filtro="tipo" aria-label="Tipo"><option value="">Todos os tipos</option>${Object.entries(TIPOS_MOV_ESTOQUE).map(([v, [t]]) => `<option value="${v}" ${f.tipo === v ? "selected" : ""}>${t}</option>`).join("")}</select>
        </span>
      </div>
      <div id="listaMovimentos">${listaMovimentos()}</div>
    </div>`;
}

function listaMovimentos() {
  if (!est.movs) return `<p class="suave">Carregando...</p>`;
  if (!est.movs.length) return `<p class="suave" style="padding:20px 0;text-align:center">Nenhuma movimentação neste período.</p>`;
  return `
    <div class="tabela-rolagem"><table class="tabela">
      <thead><tr><th>Data</th><th>Item</th><th>Tipo</th><th class="dir">Quantidade</th><th class="dir">Saldo</th><th>Referência</th><th>Responsável</th></tr></thead>
      <tbody>${est.movs.map((m) => {
        const [nome, cor] = TIPOS_MOV_ESTOQUE[m.tipo] || [m.tipo, "cinza"];
        return `<tr>
          <td class="num suave">${horaMov(m.em)}</td>
          <td class="forte">${estEsc(m.nome)}</td>
          <td><span class="tag tag--${cor}">${nome}</span></td>
          <td class="dir num forte ${m.qtd < 0 ? "texto-vermelho" : "texto-verde"}">${m.qtd > 0 ? "+" : "−"} ${qtdTexto(Math.abs(m.qtd), m.unidade)}</td>
          <td class="dir num suave">${qtdTexto(m.saldo, m.unidade)}</td>
          <td class="suave pequeno">${estEsc(m.ref)}</td>
          <td class="suave pequeno">${estEsc(m.por || "-")}</td>
        </tr>`;
      }).join("")}</tbody>
    </table></div>`;
}

/* ----- Relatório ----- */
async function carregarRelatorio() {
  carregarRelatorio.emAndamento = true;
  try { est.rel = await Fomito.api("GET", `/estoque/relatorio?${new URLSearchParams({ de: diasAtras(Number(est.relDias) - 1), ate: hojeISO() })}`); } catch (err) { toast(err.message, "info"); }
  carregarRelatorio.emAndamento = false;
  const el = secaoEstoque().querySelector("#conteudoRelatorio");
  if (el) el.innerHTML = conteudoRelatorio();
}

function abaRelatorio() {
  return `
    <div class="entre" style="flex-wrap:wrap;gap:10px">
      <p class="suave pequeno" style="margin:0">Compras da loja, consumo de cada item pelos pedidos e perdas no período.</p>
      <nav class="filtros">${[["7", "7 dias"], ["30", "30 dias"], ["90", "90 dias"]].map(([v, t]) => `<button class="filtro ${est.relDias === v ? "ativo" : ""}" data-rel-dias="${v}">${t}</button>`).join("")}</nav>
    </div>
    <div id="conteudoRelatorio">${conteudoRelatorio()}</div>`;
}

function conteudoRelatorio() {
  const r = est.rel;
  if (!r) return `<p class="suave">Carregando o relatório...</p>`;
  const t = r.totais;
  const usados = r.itens.filter((i) => i.compras || i.pedidos || i.vendas || i.retiradas || i.saidas || i.perdas || i.sobras);
  return `
    <div class="kpis">
      <div class="card kpi"><span class="kpi__rotulo">Compras ${icone("nota", "ic--sm")}</span><span class="kpi__valor">${moeda(t.compras)}</span><span class="variacao">${r.fornecedores.reduce((s, f) => s + f.compras, 0)} compra(s) no período</span></div>
      <div class="card kpi kpi--destaque"><span class="kpi__rotulo">Custo das mercadorias vendidas ${icone("moeda", "ic--sm")}</span><span class="kpi__valor">${moeda(t.custoUsado)}</span><span class="variacao">${estoqueAuto() ? "pedidos, revenda e saídas manuais" : "retiradas do dia, revenda e saídas"}</span></div>
      <div class="card kpi"><span class="kpi__rotulo">Perdas ${icone("info", "ic--sm")}</span><span class="kpi__valor">${moeda(t.custoPerdas)}</span><span class="variacao">perdas registradas e faltas na contagem</span></div>
      <div class="card kpi"><span class="kpi__rotulo">Valor em estoque hoje ${icone("estoque", "ic--sm")}</span><span class="kpi__valor">${moeda(t.valorEmEstoque)}</span><span class="variacao">pelo custo médio</span></div>
    </div>
    <div class="estoque-relatorio">
      <div class="card painel-card">
        <h3>Por item</h3>
        <div class="tabela-rolagem"><table class="tabela">
          <thead><tr><th>Item</th><th class="dir">Comprado</th><th class="dir">Consumo nos pedidos</th><th class="dir">Venda rápida</th><th class="dir">Retirada do dia</th><th class="dir">Saída manual</th><th class="dir">Perdas</th><th class="dir">Em estoque</th><th class="dir">Custo usado</th></tr></thead>
          <tbody>${usados.map((i) => `<tr>
            <td class="forte">${estEsc(i.nome)}</td>
            <td class="dir num">${i.compras ? qtdTexto(i.compras, i.unidade) : "-"}</td>
            <td class="dir num">${i.pedidos ? qtdTexto(i.pedidos, i.unidade) : "-"}</td>
            <td class="dir num">${i.vendas ? qtdTexto(i.vendas, i.unidade) : "-"}</td>
            <td class="dir num">${i.retiradas ? qtdTexto(i.retiradas, i.unidade) : "-"}</td>
            <td class="dir num">${i.saidas ? qtdTexto(i.saidas, i.unidade) : "-"}</td>
            <td class="dir num ${i.perdas ? "texto-vermelho" : ""}">${i.perdas ? qtdTexto(i.perdas, i.unidade) : "-"}</td>
            <td class="dir num">${qtdTexto(i.atual, i.unidade)}</td>
            <td class="dir num forte">${i.custoUsado ? moeda(i.custoUsado) : "-"}</td></tr>`).join("") || `<tr><td colspan="9" class="suave" style="text-align:center;padding:24px">Nenhuma entrada ou saída no período.</td></tr>`}</tbody>
        </table></div>
      </div>
      <div class="card painel-card">
        <h3>Compras por fornecedor</h3>
        ${r.fornecedores.length ? `<div class="estoque-fornecedores">${r.fornecedores.map((f) => {
          const pct = t.compras ? Math.round((f.total / t.compras) * 100) : 0;
          return `<div class="barra-cat"><div class="entre pequeno"><span class="forte">${estEsc(f.nome)}</span><span class="num">${moeda(f.total)}</span></div><div class="barra-cat__trilho"><span style="width:${pct}%"></span></div><span class="pequeno fraco">${f.compras} compra(s) · ${pct}%</span></div>`;
        }).join("")}</div>` : `<p class="pequeno fraco">Nenhuma compra no período.</p>`}
      </div>
    </div>`;
}

/* ---------- 3. ITEM DO ESTOQUE ---------- */
/** Janela genérica do estoque (mesmo visual das janelas do caixa) */
function janelaEstoque(titulo, conteudo, { largura = 460 } = {}) {
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.innerHTML = `<div class="folha" style="--largura:${largura}px;display:flex;flex-direction:column;gap:14px"><div class="folha__topo"><h2>${titulo}</h2><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>${conteudo}</div>`;
  document.body.appendChild(camada);
  camada.addEventListener("click", (e) => { if (e.target === camada || e.target.closest("[data-fechar]")) camada.remove(); });
  return camada;
}

/**
 * Cadastrar ou editar item. Usada também no cardápio (ficha técnica) e na compra:
 * devolve o item salvo (ou null se cancelou).
 */
async function janelaItemEstoque(id = null, { nome = "", tipo = "ingrediente", unidade = "" } = {}) {
  const it = id ? estItem(id) : null;
  const usos = it ? usosDoItem(it.id) : null;
  const r = await Fomito.dialogo({
    titulo: it ? `Editar ${estEsc(it.nome)}` : "Novo item do estoque",
    texto: it ? "" : "Cadastre na unidade usada pela cozinha: pão por unidade, carne e queijo em gramas, molho em ml. A compra pode ser lançada em kg, caixa ou pacote, e o sistema faz a conversão.",
    campos: [
      { id: "nome", rotulo: "Nome", valor: it?.nome || nome, obrigatorio: true, max: 60, placeholder: "Ex.: Pão de hambúrguer, Mussarela, Coca-Cola lata" },
      { id: "tipo", rotulo: "Tipo", tipo: "select", valor: it?.tipo || tipo, opcoes: [["ingrediente", "Ingrediente · baixa automática pela ficha técnica"], ["revenda", "Revenda · baixa na venda rápida (refrigerante, bala)"], ["uso", "Uso na cozinha · saída manual (embalagem, óleo, ketchup)"]],
        ajuda: "O ingrediente tem baixa automática quando o pedido vai para o preparo. Itens de uso na cozinha não entram na ficha técnica: a saída é registrada por quem retira o item (botão Registrar saída)." },
      { id: "unidade", rotulo: "Unidade de controle", tipo: "select", valor: it?.unidade || unidade || "un", opcoes: [["un", "Unidades · pão, hambúrguer pronto, lata"], ["g", "Gramas · carne, queijo, batata (exibido em kg)"], ["ml", "Mililitros · molho, óleo, leite (exibido em L)"]],
        ajuda: it ? "Depois que o item tem entradas e saídas, a unidade não pode ser alterada." : "" },
      { id: "minimo", rotulo: "Estoque mínimo para aviso", valor: it?.minimo ? qtdTexto(it.minimo, it.unidade) : "", placeholder: "Ex.: 10 (pães), 2 kg, 500 g", max: 20, ajuda: "Abaixo deste valor, aparece o aviso de reposição (sino e marcador no menu Estoque). Deixe vazio para não receber aviso." },
      ...(it ? [] : [{ id: "atual", rotulo: "Quantidade atual", valor: "", placeholder: "Ex.: 40, 5 kg, 2 L (opcional)", max: 20 }]),
      { id: "precoVenda", rotulo: "Preço na venda rápida (somente revenda)", valor: it?.precoVenda != null ? it.precoVenda.toFixed(2).replace(".", ",") : "", tipo: "moeda", placeholder: "Ex.: 6,00", max: 10 },
    ],
    confirmar: it ? "Salvar item" : "Cadastrar item",
  }, (camada) => {
    if (usos && (usos.produtos.length || usos.adicionais.length)) {
      const p = document.createElement("p");
      p.className = "pequeno suave";
      p.innerHTML = `Usado em: ${[...usos.produtos.map((x) => estEsc(x.nome)), ...usos.adicionais.map((a) => `adicional ${estEsc(a)}`)].join(", ")}.`;
      camada.querySelector(".form-erro").before(p);
    }
    if (it && ehAdmin) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "btn btn--sm"; b.style.cssText = "color:var(--vermelho-escuro);margin-right:auto";
      b.innerHTML = `${icone("lixo", "ic--sm")} Excluir`;
      b.addEventListener("click", async () => {
        if (!(await Fomito.confirmar(`Excluir ${estEsc(it.nome)}?`, "O item será removido do estoque. O histórico de entradas e saídas será mantido.", "Excluir item"))) return;
        await Fomito.acao("DELETE", `/estoque/itens/${it.id}`);
        camada.querySelector("[data-cancelar]").click();
        toast(`${it.nome} excluído do estoque`, "lixo");
      });
      camada.querySelector(".dialogo__acoes").prepend(b);
    }
  });
  if (!r) return null;
  const corpo = { nome: r.nome, tipo: r.tipo, unidade: r.unidade, minimo: r.minimo ? estQtd(r.minimo, r.unidade) : 0, precoVenda: r.tipo === "revenda" && r.precoVenda ? estNum(r.precoVenda) : null };
  if (r.minimo && !(corpo.minimo >= 0)) { toast("Valor mínimo inválido. Informe um número, como 10 ou 2 kg.", "info"); return null; }
  if (!it && r.atual) {
    corpo.atual = estQtd(r.atual, r.unidade);
    if (!(corpo.atual >= 0)) { toast("Quantidade inicial inválida. Informe um número, como 40 ou 5 kg.", "info"); return null; }
  }
  const salvo = await Fomito.acao(it ? "PUT" : "POST", `/estoque/itens${it ? `/${it.id}` : ""}`, corpo);
  toast(it ? `${salvo.nome} salvo` : `${salvo.nome} cadastrado no estoque`, "check");
  if (!secaoEstoque().hidden && !est.compra && !est.contagem) renderEstoque();
  return salvo;
}

/** Entrada ou saída manual: quebrou, venceu, consumo da equipe, achou mais */
function janelaAjuste(id, inicial = null) {
  const it = estItem(id);
  if (!it) return;
  let tipo = inicial || (it.tipo === "uso" ? "saida" : "perda");
  const tipos = [["saida", "Saída", "Retirada para uso (embalagem, óleo, consumo)"], ["perda", "Perda", "Item estragado, vencido ou danificado"], ["entrada", "Entrada", "Quantidade encontrada, doação ou entrada sem nota"]];
  const motivoObrigatorio = () => tipo !== "saida";
  const camada = janelaEstoque(tipo === "saida" ? `Registrar saída: ${estEsc(it.nome)}` : `Ajustar ${estEsc(it.nome)}`, `
    <div class="conferencia"><div class="entre"><span class="suave">Quantidade atual no sistema</span><strong class="num">${qtdTexto(it.atual, it.unidade)}</strong></div></div>
    <div class="formas-painel formas-painel--3" id="tiposAjuste">${tipos.map(([v, t, d]) => `<button type="button" class="opcao ${v === tipo ? "ativa" : ""}" data-tipo-ajuste="${v}"><span class="opcao__titulo pequeno">${t}</span><span class="pequeno fraco">${d}</span></button>`).join("")}</div>
    <div class="campo"><label for="ajQtd">Quantidade <span class="obrigatorio">*</span></label><input id="ajQtd" class="input" placeholder="${it.unidade === "g" ? "Ex.: 500 g ou 1,5 kg" : it.unidade === "ml" ? "Ex.: 300 ml ou 1 L" : "Ex.: 3"}" autocomplete="off"><span class="pequeno fraco" id="ajFica"></span></div>
    <div class="campo"><label for="ajMotivo">Motivo <span class="obrigatorio" id="ajObrig" ${tipo === "saida" ? "hidden" : ""}>*</span><span class="pequeno fraco" id="ajOpc" ${tipo === "saida" ? "" : "hidden"}>(opcional)</span></label><input id="ajMotivo" class="input" maxlength="120" placeholder="${tipo === "saida" ? "Ex.: pacote de 50 para o balcão" : "Ex.: produto vencido, embalagem danificada"}"></div>
    <p class="form-erro" id="erroAjuste" hidden></p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} <span id="ajBotao">${tipo === "saida" ? "Registrar saída" : "Registrar ajuste"}</span></button>`);
  const fica = () => {
    const q = estQtd($("#ajQtd", camada).value, it.unidade);
    $("#ajFica", camada).textContent = q > 0 ? `Saldo após o ajuste: ${qtdTexto(it.atual + (tipo === "entrada" ? q : -q), it.unidade)}` : "";
  };
  camada.addEventListener("input", () => { $("#erroAjuste", camada).hidden = true; fica(); });
  camada.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-tipo-ajuste]");
    if (t) {
      tipo = t.dataset.tipoAjuste;
      camada.querySelectorAll("[data-tipo-ajuste]").forEach((b) => b.classList.toggle("ativa", b === t));
      $("#ajObrig", camada).hidden = !motivoObrigatorio(); $("#ajOpc", camada).hidden = motivoObrigatorio();
      $("#ajBotao", camada).textContent = tipo === "saida" ? "Registrar saída" : "Registrar ajuste";
      return fica();
    }
    if (!e.target.closest("[data-ok]")) return;
    const erro = (m) => { $("#erroAjuste", camada).textContent = m; $("#erroAjuste", camada).hidden = false; };
    const qtd = estQtd($("#ajQtd", camada).value, it.unidade);
    if (!(qtd > 0)) return erro("Informe a quantidade.");
    const motivo = $("#ajMotivo", camada).value.trim();
    if (!motivo && motivoObrigatorio()) return erro("Informe o motivo.");
    try { await Fomito.acao("POST", `/estoque/itens/${it.id}/ajuste`, { tipo, qtd, motivo }); } catch (err) { return erro(err.message); }
    camada.remove();
    toast(tipo === "saida" ? `Saída de ${qtdTexto(qtd, it.unidade)} de ${it.nome}` : `${it.nome}: ajuste registrado`, "check");
    renderEstoque();
  });
  $("#ajQtd", camada).focus();
}

/* Dar saída sem procurar a linha: escolhe o item (uso na cozinha primeiro) e abre a saída */
async function escolherSaida() {
  const itens = [...estItens()].sort((a, b) => (a.tipo === "uso" ? 0 : 1) - (b.tipo === "uso" ? 0 : 1) || a.nome.localeCompare(b.nome));
  if (!itens.length) return toast("Cadastre um item no estoque antes de continuar.", "info");
  const r = await Fomito.dialogo({
    titulo: "Registrar saída do estoque",
    texto: "Para retiradas manuais, como 50 embalagens, um galão de óleo ou um ketchup. Os ingredientes dos lanches têm baixa automática pelos pedidos.",
    campos: [{ id: "item", rotulo: "Item", tipo: "select", valor: String(itens[0].id), opcoes: itens.map((i) => [String(i.id), `${i.nome} · estoque ${qtdTexto(i.atual, i.unidade)}${i.tipo === "uso" ? "" : i.tipo === "revenda" ? " (revenda)" : " (ingrediente)"}`]) }],
    confirmar: "Continuar",
  });
  if (r?.item) janelaAjuste(r.item, "saida");
}

/* ---------- 4. COMPRA (manual ou pelo XML da nota) ---------- */
const linhaCompraVazia = () => ({ item: "", qtd: "", unidade: "", fator: "", valorUnit: "", total: "", novo: { nome: "", unidade: "un", tipo: "ingrediente" } });

async function abrirCompra(base = null) {
  if (!est.fornecedores) await carregarFornecedores();
  est.compra = base || { fornecedor: "", numero: "", data: hojeISO(), origem: "manual", obs: "", linhas: [linhaCompraVazia()] };
  est.compra.linhas.forEach(acertarUnidade);
  renderEstoque();
  window.scrollTo(0, 0);
}

/** Unidade do item da linha (o escolhido, ou a do item novo) */
const unidadeDaLinha = (l) => (l.item === "novo" ? l.novo.unidade : estItem(l.item)?.unidade || null);
/* Se a unidade de compra não serve para o item escolhido, usa a primeira que serve */
function acertarUnidade(l) {
  const u = unidadeDaLinha(l);
  if (!u) return;
  if (!UN.DE_COMPRA[u].some(([id]) => id === l.unidade)) l.unidade = UN.DE_COMPRA[u][0][0];
}
const fatorDaLinha = (l) => { const u = unidadeDaLinha(l); return u ? UN.fatorDe(u, l.unidade, estNum(l.fator)) : null; };
const totalDaLinha = (l) => { const t = estNum(l.total); return t >= 0 ? t : (estNum(l.qtd) || 0) * (estNum(l.valorUnit) || 0); };

function editorCompra() {
  const c = est.compra;
  const fornecedores = est.fornecedores || [];
  const total = c.linhas.reduce((s, l) => s + (totalDaLinha(l) || 0), 0);
  const nota = c.origem === "xml";
  return `
    <div class="editor-topo">
      <button class="btn btn--contorno btn--sm" data-fechar-compra>${icone("voltar", "ic--sm")} Voltar</button>
      <span class="pequeno suave">Estoque › Compras › <b>${nota ? `Nota ${estEsc(c.numero)}` : "Compra manual"}</b></span>
    </div>
    ${c.jaLancada ? `<div class="aviso aviso--perigo">${icone("info", "ic--sm")}<span><b>Esta nota já foi lançada</b> em ${dataBR(c.jaLancada.data)} (compra #${c.jaLancada.id}). Um novo lançamento duplicaria o estoque.</span></div>` : ""}
    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>${nota ? "Conferência da nota" : "Dados da compra"}</h3><span class="pequeno suave">${nota ? "Os dados foram preenchidos a partir da nota. Confira em qual item do estoque cada produto entra: nas próximas notas deste fornecedor, o sistema mantém essa associação." : "Informe o fornecedor, o número da nota (se houver) e a data."}</span></div>${nota ? `<span class="tag tag--verde">Nota fiscal (XML)</span>` : ""}</div>
      <div class="form-grade form-grade--compra">
        <div class="campo"><label for="cpFornecedor">Fornecedor</label>
          ${c.fornecedorNovo ? `
            <div class="fornecedor-novo"><span class="tag tag--laranja">Novo</span><div class="pilha" style="gap:0;min-width:0"><span class="forte corta">${estEsc(c.fornecedorNovo.fantasia || c.fornecedorNovo.nome)}</span><span class="pequeno fraco corta">${formatarDoc(c.fornecedorNovo.cnpj)} · será cadastrado no lançamento</span></div></div>`
          : `<select id="cpFornecedor" class="input" data-compra="fornecedor"><option value="">Sem fornecedor</option>${fornecedores.map((f) => `<option value="${f.id}" ${String(c.fornecedor) === String(f.id) ? "selected" : ""}>${estEsc(f.fantasia || f.nome)}${f.cnpj ? ` · ${formatarDoc(f.cnpj)}` : ""}</option>`).join("")}<option value="novo">+ Cadastrar novo fornecedor</option></select>`}
        </div>
        <div class="campo"><label for="cpNumero">Nº da nota</label><input id="cpNumero" class="input" data-compra="numero" value="${estEsc(c.numero)}" placeholder="Opcional" maxlength="20"></div>
        <div class="campo"><label for="cpData">Data da compra</label><input id="cpData" class="input" type="date" data-compra="data" value="${c.data || hojeISO()}" max="${hojeISO()}"></div>
      </div>
    </div>

    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>Itens</h3><span class="pequeno suave">Informe quantidade e valor conforme a nota. Para caixa ou pacote, informe o conteúdo de cada embalagem.</span></div>
        <button class="btn btn--contorno btn--sm" data-linha-compra>${icone("mais", "ic--sm")} Adicionar item</button></div>
      <div class="compra-linhas">
        <div class="compra-linha compra-linha--titulo"><span>Item do estoque</span><span>Quantidade comprada</span><span>Valor unitário</span><span>Total</span><span>Entra no estoque</span><span></span></div>
        ${c.linhas.map((l, i) => linhaCompra(l, i)).join("")}
      </div>
    </div>

    <div class="barra-salvar">
      <span class="pilha" style="gap:0"><span class="pequeno suave">${c.linhas.length} ${c.linhas.length === 1 ? "item" : "itens"}${nota && c.totalNota && Math.abs(c.totalNota - total) > 0.05 ? ` · total da nota ${moeda(c.totalNota)} (com frete e impostos)` : ""}</span><strong class="preco" id="totalCompra">${moeda(total)}</strong></span>
      <span class="linha" style="gap:8px">
        <button class="btn btn--contorno" data-fechar-compra>Cancelar</button>
        <button class="btn btn--primario" data-salvar-compra>${icone("check", "ic--sm")} Lançar compra</button>
      </span>
    </div>`;
}

const CERTEZA = {
  ligado: `<span class="tag tag--verde" title="Este produto deste fornecedor já foi vinculado a este item em uma nota anterior">Já vinculado</span>`,
  parecido: `<span class="tag tag--amarelo" title="Sugestão pelo nome: confira a associação">Conferir</span>`,
  novo: `<span class="tag tag--laranja">Item novo</span>`,
};

function linhaCompra(l, i) {
  const u = unidadeDaLinha(l);
  const opcoesUn = u ? UN.DE_COMPRA[u] : [];
  const precisaFator = u && UN.DE_COMPRA[u].find(([id]) => id === l.unidade)?.[2] === null;
  const fator = fatorDaLinha(l);
  const base = fator && estNum(l.qtd) > 0 ? estNum(l.qtd) * fator : null;
  const total = totalDaLinha(l);
  return `
    <div class="compra-linha" data-linha="${i}">
      <div class="pilha" style="gap:6px;min-width:0">
        ${l.xprod ? `<span class="compra-linha__nota">${l.certeza ? CERTEZA[l.item === "novo" ? "novo" : l.certeza] || "" : ""}<span class="pequeno fraco corta" title="${estEsc(l.xprod)}">Na nota: ${estEsc(l.xprod)}</span></span>` : ""}
        <select class="input" data-linha-campo="item" aria-label="Item do estoque">
          <option value="">Selecione o item</option>
          ${estItens().map((it) => `<option value="${it.id}" ${String(l.item) === String(it.id) ? "selected" : ""}>${estEsc(it.nome)} · ${qtdTexto(it.atual, it.unidade)}</option>`).join("")}
          <option value="novo" ${l.item === "novo" ? "selected" : ""}>+ Cadastrar como novo item</option>
        </select>
        ${l.item === "novo" ? `
          <div class="compra-linha__novo">
            <input class="input" data-linha-novo="nome" value="${estEsc(l.novo.nome)}" placeholder="Nome do novo item" maxlength="60" aria-label="Nome do novo item">
            <select class="input" data-linha-novo="unidade" aria-label="Unidade de controle"><option value="un" ${l.novo.unidade === "un" ? "selected" : ""}>Unidades</option><option value="g" ${l.novo.unidade === "g" ? "selected" : ""}>Gramas</option><option value="ml" ${l.novo.unidade === "ml" ? "selected" : ""}>Mililitros</option></select>
            <select class="input" data-linha-novo="tipo" aria-label="Tipo"><option value="ingrediente" ${l.novo.tipo !== "revenda" ? "selected" : ""}>Ingrediente</option><option value="revenda" ${l.novo.tipo === "revenda" ? "selected" : ""}>Revenda</option></select>
          </div>` : ""}
      </div>
      <div class="pilha" style="gap:6px">
        <div class="compra-linha__qtd">
          <input class="input" data-linha-campo="qtd" value="${estEsc(l.qtd)}" inputmode="decimal" placeholder="0" aria-label="Quantidade">
          <select class="input" data-linha-campo="unidade" aria-label="Unidade da compra" ${u ? "" : "disabled"}>${opcoesUn.map(([id, nome]) => `<option value="${id}" ${l.unidade === id ? "selected" : ""}>${nome}</option>`).join("") || `<option>-</option>`}</select>
        </div>
        ${precisaFator ? `<label class="compra-linha__fator pequeno">cada ${UN.DE_COMPRA[u].find(([id]) => id === l.unidade)[1]} contém <input class="input input--sm" data-linha-campo="fator" value="${estEsc(l.fator)}" inputmode="decimal" placeholder="?" aria-label="Conteúdo de cada embalagem"> ${UN.UNIDADES[u].curto}</label>` : ""}
      </div>
      <div class="campo-moeda"><span>R$</span><input class="input" data-linha-campo="valorUnit" value="${estEsc(l.valorUnit)}" inputmode="decimal" placeholder="0,00" aria-label="Valor unitário"></div>
      <div class="campo-moeda"><span>R$</span><input class="input" data-linha-campo="total" value="${estEsc(l.total === "" ? (total ? total.toFixed(2).replace(".", ",") : "") : l.total)}" inputmode="decimal" placeholder="0,00" aria-label="Total do item"></div>
      <div class="pilha compra-linha__entra" style="gap:0" data-entra="${i}">${entraHtml(l, u, base, total)}</div>
      <button class="btn-icone btn-icone--sm" data-tirar-linha="${i}" aria-label="Remover item" title="Remover">${icone("lixo", "ic--sm")}</button>
    </div>`;
}

function entraHtml(l, u, base, total) {
  if (!u) return `<span class="pequeno fraco">selecione o item</span>`;
  if (base == null) return `<span class="pequeno fraco">${fatorDaLinha(l) ? "informe a quantidade" : "informe o conteúdo da embalagem"}</span>`;
  const custo = base > 0 && total > 0 ? total / base : 0;
  const porUnidade = u === "g" ? `${moeda(custo * 1000)}/kg` : u === "ml" ? `${moeda(custo * 1000)}/L` : `${moeda(custo)}/un`;
  return `<span class="num forte texto-verde">+ ${qtdTexto(base, u)}</span>${custo ? `<span class="pequeno fraco">${porUnidade}</span>` : ""}`;
}

/* Digitar números não redesenha a linha (o cursor não pula): só os totais */
function atualizarTotaisCompra(i) {
  const c = est.compra;
  const l = c.linhas[i];
  const el = secaoEstoque().querySelector(`[data-entra="${i}"]`);
  if (l && el) {
    const fator = fatorDaLinha(l);
    el.innerHTML = entraHtml(l, unidadeDaLinha(l), fator && estNum(l.qtd) > 0 ? estNum(l.qtd) * fator : null, totalDaLinha(l));
  }
  const t = secaoEstoque().querySelector("#totalCompra");
  if (t) t.textContent = moeda(c.linhas.reduce((s, x) => s + (totalDaLinha(x) || 0), 0));
}

async function salvarCompra() {
  const c = est.compra;
  const linhas = c.linhas.filter((l) => l.item || estNum(l.qtd) > 0);
  if (!linhas.length) return toast("Adicione pelo menos um item à compra.", "info");
  for (const [n, l] of linhas.entries()) {
    const nome = l.item === "novo" ? l.novo.nome : estItem(l.item)?.nome;
    if (!l.item) return toast(`Linha ${n + 1}: selecione o item do estoque${l.xprod ? ` para “${l.xprod}”` : ""}`, "info");
    if (l.item === "novo" && l.novo.nome.trim().length < 2) return toast(`Linha ${n + 1}: informe o nome do novo item`, "info");
    if (!(estNum(l.qtd) > 0)) return toast(`${nome}: informe a quantidade`, "info");
    if (!fatorDaLinha(l)) return toast(`${nome}: informe o conteúdo de cada embalagem`, "info");
  }
  if (c.jaLancada && !(await Fomito.confirmar("Lançar a nota novamente?", "Esta nota já consta nas compras. Continue somente se tiver certeza.", "Lançar mesmo assim"))) return;
  const corpo = {
    fornecedor: c.fornecedorNovo ? null : c.fornecedor || null, fornecedorNovo: c.fornecedorNovo || null,
    numero: c.numero, data: c.data, chave: c.chave || null, origem: c.origem, obs: c.obs,
    itens: linhas.map((l) => ({
      item: l.item === "novo" ? null : Number(l.item), novo: l.item === "novo" ? l.novo : null,
      qtd: estNum(l.qtd), unidade: l.unidade, fator: fatorDaLinha(l), valorUnit: estNum(l.valorUnit) || 0, total: totalDaLinha(l), cprod: l.cprod || "", xprod: l.xprod || "",
    })),
  };
  const r = await Fomito.acao("POST", "/estoque/compras", corpo);
  est.compra = null;
  est.aba = "compras";
  est.compras = null;
  renderEstoque();
  toast(`Compra lançada: ${r.itens} ${r.itens === 1 ? "item adicionado" : "itens adicionados"} ao estoque · ${moeda(r.total)}`, "check");
}

/** XML da nota → compra preenchida para conferir */
async function importarNota(arquivo) {
  if (!arquivo) return;
  if (arquivo.size > 3 * 1024 * 1024) return toast("O arquivo excede o tamanho esperado para uma nota fiscal.", "info");
  const xml = await arquivo.text();
  const n = await Fomito.api("POST", "/estoque/compras/nota", { xml });
  if (n.fornecedor) await carregarFornecedores();
  await abrirCompra({
    origem: "xml", chave: n.chave, numero: n.numero, data: n.data || hojeISO(), obs: "", totalNota: n.total, jaLancada: n.jaLancada,
    fornecedor: n.fornecedor?.id || "", fornecedorNovo: n.fornecedorNovo ? n.fornecedorNota : null,
    linhas: n.itens.map((x) => ({
      item: x.item || "novo", certeza: x.certeza, xprod: x.xprod, cprod: x.cprod,
      qtd: String(x.qtd).replace(".", ","), unidade: x.unidade, fator: x.fator ? String(x.fator).replace(".", ",") : "",
      valorUnit: String(x.valorUnit).replace(".", ","), total: x.total.toFixed(2).replace(".", ","), novo: { ...x.novo },
    })),
  });
  toast(n.fornecedorNovo ? `Nota importada. Novo fornecedor: ${n.fornecedorNota.fantasia || n.fornecedorNota.nome}` : `Nota de ${n.fornecedor.fantasia || n.fornecedor.nome} importada`, "nota");
}

/* ---------- 5. CONTAGEM (opcional) ---------- */
function abrirContagem() {
  est.contagem = { valores: {}, busca: "" };
  renderEstoque();
  window.scrollTo(0, 0);
}

function telaContagem() {
  const k = est.contagem;
  const termo = Fomito.paraBusca(k.busca);
  const lista = estItens().filter((i) => Fomito.paraBusca(i.nome).includes(termo));
  const preenchidos = Object.values(k.valores).filter((v) => String(v).trim() !== "").length;
  const grupo = (tipo, titulo) => {
    const itens = lista.filter((i) => i.tipo === tipo);
    if (!itens.length) return "";
    return `<tr class="linha-grupo"><td colspan="4">${titulo}</td></tr>${itens.map((i) => `
      <tr>
        <td><div class="pilha" style="gap:0"><span class="forte">${estEsc(i.nome)}</span><span class="pequeno fraco">em ${UN.UNIDADES[i.unidade].nome}</span></div></td>
        <td class="num">${qtdTexto(i.atual, i.unidade)}</td>
        <td><input class="input input--contagem" data-contei="${i.id}" value="${estEsc(k.valores[i.id] ?? "")}" placeholder="${i.unidade === "g" ? "Ex.: 2,5 kg" : i.unidade === "ml" ? "Ex.: 1,5 L" : "Ex.: 40"}" inputmode="decimal" aria-label="Quantidade contada de ${estEsc(i.nome)}"></td>
        <td class="dir" data-dif="${i.id}">${difContagem(i)}</td>
      </tr>`).join("")}`;
  };
  return `
    <div class="editor-topo">
      <button class="btn btn--contorno btn--sm" data-fechar-contagem>${icone("voltar", "ic--sm")} Voltar</button>
      <span class="pequeno suave">Estoque › <b>Contar estoque</b></span>
    </div>
    <div class="card painel-card">
      <div class="painel-card__topo" style="flex-wrap:wrap">
        <div class="pilha" style="gap:2px"><h3>Contagem <span class="tag tag--cinza">Opcional</span></h3><span class="pequeno suave">Conte apenas os itens que deseja conferir, por exemplo os principais no fechamento. O sistema mostra a quantidade esperada; a diferença é registrada como perda (falta) ou sobra.</span></div>
        <label class="busca-painel">${icone("busca", "ic--sm")}<input id="buscaContagem" placeholder="Buscar item" value="${estEsc(k.busca)}"></label>
      </div>
      <div class="tabela-rolagem"><table class="tabela tabela--contagem">
        <thead><tr><th>Item</th><th>Quantidade no sistema</th><th>Quantidade contada</th><th class="dir">Diferença</th></tr></thead>
        <tbody>${grupo("ingrediente", "Ingredientes")}${grupo("revenda", "Revenda")}${lista.length ? "" : `<tr><td colspan="4" class="suave" style="text-align:center;padding:24px">Nenhum item.</td></tr>`}</tbody>
      </table></div>
    </div>
    <div class="barra-salvar">
      <span class="pequeno suave" id="contadosContagem">${preenchidos ? `${preenchidos} ${preenchidos === 1 ? "item contado" : "itens contados"}` : "Nenhum item contado"}</span>
      <span class="linha" style="gap:8px">
        <button class="btn btn--contorno" data-fechar-contagem>Cancelar</button>
        <button class="btn btn--primario" data-salvar-contagem>${icone("check", "ic--sm")} Salvar contagem</button>
      </span>
    </div>`;
}

function difContagem(i) {
  const v = est.contagem.valores[i.id];
  if (v == null || String(v).trim() === "") return `<span class="fraco">-</span>`;
  const q = estQtd(v, i.unidade);
  if (!(q >= 0)) return `<span class="pequeno texto-vermelho">valor inválido</span>`;
  const d = q - i.atual;
  if (Math.abs(d) < 0.0005) return `<span class="tag tag--verde">Sem diferença</span>`;
  return `<span class="num forte ${d < 0 ? "texto-vermelho" : "texto-laranja"}">${d < 0 ? "Falta" : "Sobra"} ${qtdTexto(Math.abs(d), i.unidade)}</span>`;
}

/* ---------- Modo manual (ajuste 84): retirada do dia e sobra ----------
   A cozinha tira de uma vez o que vai usar (80 pães, 5 kg de carne). No fim do dia, se a sobra
   volta para o estoque, lança "Voltou sobra"; se fica separada para amanhã, não lança nada. */
function cartaoModoEstoque() {
  const auto = estoqueAuto();
  return `
    <div class="card painel-card modo-estoque">
      <div class="pilha" style="gap:2px;min-width:0">
        <span class="forte">${auto ? "Baixa automática pelos pedidos" : "Saída manual: retirada do dia"}</span>
        <span class="pequeno suave">${auto
          ? "Quando o pedido vai para o preparo, os ingredientes da ficha técnica têm baixa automática."
          : "A cozinha registra a retirada do dia e, se necessário, a sobra. Os pedidos não alteram o estoque."}</span>
      </div>
      ${ehAdmin ? `<nav class="filtros" aria-label="Modo de saída do estoque">
        <button class="filtro ${auto ? "" : "ativo"}" data-modo-estoque="manual">Manual</button>
        <button class="filtro ${auto ? "ativo" : ""}" data-modo-estoque="auto">Automático</button>
      </nav>` : ""}
    </div>`;
}

async function trocarModoEstoque(auto) {
  if (auto === estoqueAuto()) return;
  const ok = await Fomito.confirmar(
    auto ? "Ativar a baixa automática?" : "Voltar para a saída manual?",
    auto ? "Os pedidos enviados para o preparo passam a dar baixa no estoque dos ingredientes da ficha técnica de cada produto. Confira antes as quantidades das fichas." : "Os pedidos deixam de alterar o estoque. A cozinha registra a retirada do dia e a sobra.",
    auto ? "Ativar baixa automática" : "Usar saída manual", false);
  if (!ok) return;
  await Fomito.acao("PUT", "/estoque/modo", { automatico: auto });
  const cfg = Fomito.config.ler();
  cfg.estoque = { automatico: auto };
  renderEstoque();
  toast(auto ? "Baixa automática ativada" : "Saída manual ativada: retirada do dia", "check");
}

async function abrirLote(modo, desenhar = true) {
  est.lote = { modo, valores: {}, busca: "", hoje: {} };
  /* Na sobra, os itens retirados hoje vêm primeiro, com quanto saiu */
  if (modo === "sobra") {
    try {
      const movs = await Fomito.api("GET", `/estoque/movimentos?${new URLSearchParams({ de: hojeISO(), ate: hojeISO(), tipo: "retirada" })}`);
      movs.forEach((m) => { est.lote.hoje[m.item] = (est.lote.hoje[m.item] || 0) - m.qtd; });
    } catch { /* sem a lista de hoje, mostra todos */ }
  }
  if (desenhar) { renderEstoque(); window.scrollTo(0, 0); }
}

function ficaLote(i) {
  const v = est.lote.valores[i.id];
  if (v == null || String(v).trim() === "") return `<span class="fraco">-</span>`;
  const q = estQtd(v, i.unidade);
  if (!(q > 0)) return `<span class="pequeno texto-vermelho">valor inválido</span>`;
  const fica = i.atual + (est.lote.modo === "retirada" ? -q : q);
  return `<span class="num ${fica < 0 ? "texto-vermelho" : ""}">${qtdTexto(fica, i.unidade)}</span>`;
}

function telaLote() {
  const k = est.lote;
  const retirada = k.modo === "retirada";
  const termo = Fomito.paraBusca(k.busca);
  const lista = estItens().filter((i) => i.tipo !== "revenda" && Fomito.paraBusca(i.nome).includes(termo));
  const n = Object.values(k.valores).filter((v) => String(v).trim() !== "").length;
  const linha = (i) => `
      <tr>
        <td><div class="pilha" style="gap:0"><span class="forte">${estEsc(i.nome)}</span><span class="pequeno fraco">${k.hoje[i.id] ? `retirado hoje: ${qtdTexto(k.hoje[i.id], i.unidade)}` : `em ${UN.UNIDADES[i.unidade].nome}`}</span></div></td>
        <td class="num">${qtdTexto(i.atual, i.unidade)}</td>
        <td><input class="input input--contagem" data-lote="${i.id}" value="${estEsc(k.valores[i.id] ?? "")}" placeholder="${i.unidade === "g" ? "Ex.: 5 kg" : i.unidade === "ml" ? "Ex.: 2 L" : "Ex.: 80"}" inputmode="decimal" aria-label="${retirada ? "Quantidade retirada" : "Quantidade devolvida"} de ${estEsc(i.nome)}"></td>
        <td class="dir" data-fica="${i.id}">${ficaLote(i)}</td>
      </tr>`;
  const grupo = (itens, titulo) => (itens.length ? `<tr class="linha-grupo"><td colspan="4">${titulo}</td></tr>${itens.map(linha).join("")}` : "");
  const deHoje = lista.filter((i) => k.hoje[i.id]);
  const resto = lista.filter((i) => !k.hoje[i.id]);
  return `
    <div class="editor-topo">
      <button class="btn btn--contorno btn--sm" data-fechar-lote>${icone("voltar", "ic--sm")} Voltar</button>
      <span class="pequeno suave">Estoque › <b>${retirada ? "Retirada do dia" : "Devolução de sobra"}</b></span>
    </div>
    <div class="card painel-card">
      <div class="painel-card__topo" style="flex-wrap:wrap">
        <div class="pilha" style="gap:2px"><h3>${retirada ? "Retirada do dia" : "Sobra devolvida ao estoque"}</h3><span class="pequeno suave">${retirada
          ? "Registre o que a cozinha retirou para uso (ex.: 80 pães, 5 kg de carne). É possível registrar mais de uma vez no dia."
          : "Opcional. Registre apenas o que voltou para o estoque. Se a sobra ficou separada para o dia seguinte, não é necessário registrar."}</span></div>
        <label class="busca-painel">${icone("busca", "ic--sm")}<input id="buscaLote" placeholder="Buscar item" value="${estEsc(k.busca)}"></label>
      </div>
      <div class="tabela-rolagem"><table class="tabela tabela--contagem">
        <thead><tr><th>Item</th><th>Quantidade atual</th><th>${retirada ? "Retirada" : "Devolvida"}</th><th class="dir">Saldo final</th></tr></thead>
        <tbody>${grupo(deHoje, "Retirados hoje")}${grupo(resto.filter((i) => i.tipo === "ingrediente"), "Ingredientes")}${grupo(resto.filter((i) => i.tipo === "uso"), "Uso na cozinha")}${lista.length ? "" : `<tr><td colspan="4" class="suave" style="text-align:center;padding:24px">Nenhum item.</td></tr>`}</tbody>
      </table></div>
    </div>
    <div class="barra-salvar">
      <span class="pequeno suave" id="contaLote">${n ? `${n} ${n === 1 ? "item" : "itens"}` : "Nenhum item informado"}</span>
      <span class="linha" style="gap:8px">
        <button class="btn btn--contorno" data-fechar-lote>Cancelar</button>
        <button class="btn btn--primario" data-salvar-lote>${icone("check", "ic--sm")} ${retirada ? "Registrar retirada" : "Registrar sobra"}</button>
      </span>
    </div>`;
}

async function salvarLote() {
  const k = est.lote;
  const itens = Object.entries(k.valores).filter(([, v]) => String(v).trim() !== "").map(([id, v]) => ({ item: Number(id), qtd: estQtd(v, estItem(id)?.unidade) }));
  if (!itens.length) return toast("Informe pelo menos um item ou toque em Cancelar.", "info");
  const errado = itens.find((x) => !(x.qtd > 0));
  if (errado) return toast(`${estItem(errado.item).nome}: quantidade inválida`, "info");
  await Fomito.acao("POST", "/estoque/lote", { modo: k.modo, itens });
  est.lote = null;
  renderEstoque();
  toast(k.modo === "retirada" ? `Retirada registrada: ${itens.length} ${itens.length === 1 ? "item" : "itens"}` : `Sobra registrada: ${itens.length} ${itens.length === 1 ? "item" : "itens"}`, "check");
}

/* Depois de fechar o caixa: oferece a contagem, sem obrigar (ajuste 80) */
async function oferecerContagem() {
  if (!estItens().length || !podeVer("estoque")) return;
  if (!estoqueAuto()) {
    const sim = await Fomito.dialogo({
      titulo: "Houve sobra da retirada de hoje?",
      texto: "Opcional. Se a sobra voltou para o estoque (ex.: 10 pães, 300 g de carne), registre aqui. Se ficou separada para o dia seguinte, toque em Agora não.",
      confirmar: "Registrar sobra", cancelar: "Agora não",
    });
    if (!sim) return;
    est.compra = null; est.contagem = null;
    await abrirLote("sobra", false);
    return abrirSecao("estoque");
  }
  const sim = await Fomito.dialogo({
    titulo: "Conferir o estoque?",
    texto: "Opcional. Se desejar, conte agora os itens principais (pão, carne, queijo...). O sistema mostra a quantidade esperada e a diferença é registrada como perda ou sobra.",
    confirmar: "Contar agora", cancelar: "Agora não",
  });
  if (!sim) return;
  est.compra = null;
  est.contagem = { valores: {}, busca: "" };
  abrirSecao("estoque");
}

async function salvarContagem() {
  const k = est.contagem;
  const itens = Object.entries(k.valores).filter(([, v]) => String(v).trim() !== "").map(([id, v]) => ({ item: Number(id), contado: estQtd(v, estItem(id)?.unidade) }));
  if (!itens.length) return toast("Informe a contagem de pelo menos um item ou toque em Cancelar.", "info");
  const errado = itens.find((x) => !(x.contado >= 0));
  if (errado) return toast(`${estItem(errado.item).nome}: quantidade inválida`, "info");
  const r = await Fomito.acao("POST", "/estoque/contagem", { itens });
  const faltas = r.itens.filter((x) => x.diferenca < 0).length;
  const sobras = r.itens.filter((x) => x.diferenca > 0).length;
  est.contagem = null;
  renderEstoque();
  toast(`Contagem salva: ${r.itens.length} item(ns)${faltas ? ` · ${faltas} com falta` : ""}${sobras ? ` · ${sobras} com sobra` : ""}${!faltas && !sobras ? " · sem diferenças" : ""}`, "check");
}

/* ---------- 7. CLIQUES E DIGITAÇÃO ---------- */
document.addEventListener("click", async (e) => {
  const secao = secaoEstoque();
  if (!secao || !secao.contains(e.target)) return;
  const alvo = (sel) => e.target.closest(sel);

  if (alvo("[data-aba-estoque]")) { est.aba = alvo("[data-aba-estoque]").dataset.abaEstoque; return renderEstoque(); }
  if (alvo("[data-filtro-estoque]")) { est.filtro = alvo("[data-filtro-estoque]").dataset.filtroEstoque; return renderEstoque(); }
  if (alvo("[data-rel-dias]")) { est.relDias = alvo("[data-rel-dias]").dataset.relDias; est.rel = null; return renderEstoque(); }
  if (alvo("[data-ver-fichas]")) { cardapio.filtroFicha = true; cardapio.aba = "produtos"; return abrirSecao("cardapio"); }
  if (alvo("[data-novo-item]")) return janelaItemEstoque();
  if (alvo("[data-ajustar-item]")) return janelaAjuste(alvo("[data-ajustar-item]").dataset.ajustarItem);
  if (alvo("[data-saida-item]")) return janelaAjuste(alvo("[data-saida-item]").dataset.saidaItem, "saida");
  if (alvo("[data-dar-saida]")) return escolherSaida();
  if (alvo("[data-lote]")) return abrirLote(alvo("[data-lote]").dataset.lote);
  if (alvo("[data-fechar-lote]")) { est.lote = null; return renderEstoque(); }
  if (alvo("[data-salvar-lote]")) return salvarLote();
  if (alvo("[data-modo-estoque]")) return trocarModoEstoque(alvo("[data-modo-estoque]").dataset.modoEstoque === "auto");
  if (alvo("[data-historico-item]")) { est.aba = "movimentos"; est.movFiltro = { dias: "30", item: alvo("[data-historico-item]").dataset.historicoItem, tipo: "" }; est.movs = null; return renderEstoque(); }
  if (alvo("[data-sem-abrir]")) return;
  if (alvo("[data-editar-item]")) return janelaItemEstoque(Number(alvo("[data-editar-item]").dataset.editarItem));
  if (alvo("[data-contar-estoque]")) return abrirContagem();
  if (alvo("[data-fechar-contagem]")) { est.contagem = null; return renderEstoque(); }
  if (alvo("[data-salvar-contagem]")) return salvarContagem();
  if (alvo("[data-nova-compra]")) return abrirCompra();
  if (alvo("[data-ver-compra]")) return verCompra(alvo("[data-ver-compra]").dataset.verCompra);
  if (alvo("[data-novo-fornecedor]")) return janelaFornecedor(null);
  if (alvo("[data-editar-fornecedor]")) return janelaFornecedor(alvo("[data-editar-fornecedor]").dataset.editarFornecedor);

  /* Editor da compra */
  if (alvo("[data-fechar-compra]")) {
    const mexeu = est.compra.linhas.some((l) => l.item || l.qtd);
    if (mexeu && est.compra.origem !== "xml" && !(await Fomito.confirmar("Sair sem lançar?", "Os itens informados nesta compra serão descartados.", "Sair", false))) return;
    est.compra = null; return renderEstoque();
  }
  if (alvo("[data-linha-compra]")) { est.compra.linhas.push(linhaCompraVazia()); renderEstoque(); return secaoEstoque().querySelector(`[data-linha="${est.compra.linhas.length - 1}"] .sel__botao, [data-linha="${est.compra.linhas.length - 1}"] select`)?.focus(); }
  if (alvo("[data-tirar-linha]")) {
    est.compra.linhas.splice(Number(alvo("[data-tirar-linha]").dataset.tirarLinha), 1);
    if (!est.compra.linhas.length) est.compra.linhas.push(linhaCompraVazia());
    return renderEstoque();
  }
  if (alvo("[data-salvar-compra]")) return salvarCompra();
});

document.addEventListener("input", (e) => {
  const secao = secaoEstoque();
  if (!secao || !secao.contains(e.target)) return;
  const t = e.target;
  const focar = (sel) => { const c = secaoEstoque().querySelector(sel); if (c) { c.focus(); c.setSelectionRange(c.value.length, c.value.length); } };
  if (t.id === "buscaEstoque") { est.busca = t.value; renderEstoque(); return focar("#buscaEstoque"); }
  if (t.id === "buscaLote") { est.lote.busca = t.value; renderEstoque(); return focar("#buscaLote"); }
  if (t.dataset.lote) {
    est.lote.valores[t.dataset.lote] = t.value;
    const it = estItem(t.dataset.lote);
    const el = secaoEstoque().querySelector(`[data-fica="${t.dataset.lote}"]`);
    if (el && it) el.innerHTML = ficaLote(it);
    const n = Object.values(est.lote.valores).filter((v) => String(v).trim() !== "").length;
    const c = secaoEstoque().querySelector("#contaLote");
    if (c) c.textContent = n ? `${n} ${n === 1 ? "item" : "itens"}` : "Nenhum item informado";
    return;
  }
  if (t.id === "buscaContagem") { est.contagem.busca = t.value; renderEstoque(); return focar("#buscaContagem"); }
  if (t.dataset.contei) {
    est.contagem.valores[t.dataset.contei] = t.value;
    const it = estItem(t.dataset.contei);
    secao.querySelector(`[data-dif="${it.id}"]`).innerHTML = difContagem(it);
    const n = Object.values(est.contagem.valores).filter((v) => String(v).trim() !== "").length;
    secao.querySelector("#contadosContagem").textContent = n ? `${n} ${n === 1 ? "item contado" : "itens contados"}` : "Nenhum item contado";
    return;
  }
  if (!est.compra) return;
  if (t.dataset.compra && t.dataset.compra !== "fornecedor") { est.compra[t.dataset.compra] = t.value; return; }
  const linha = t.closest("[data-linha]");
  if (!linha) return;
  const i = Number(linha.dataset.linha);
  const l = est.compra.linhas[i];
  if (t.dataset.linhaNovo === "nome") { l.novo.nome = t.value; return; }
  const campo = t.dataset.linhaCampo;
  if (!["qtd", "valorUnit", "total", "fator"].includes(campo)) return;
  l[campo] = t.value;
  /* Total digitado: calcula o valor unitário. Quantidade ou valor unitário: o total acompanha. */
  if (campo === "total") {
    const q = estNum(l.qtd);
    if (q > 0 && estNum(l.total) >= 0) { l.valorUnit = (estNum(l.total) / q).toFixed(4).replace(/0+$/, "").replace(/\.$/, "").replace(".", ","); linha.querySelector('[data-linha-campo="valorUnit"]').value = l.valorUnit; }
  } else if (campo === "qtd" || campo === "valorUnit") {
    const tot = (estNum(l.qtd) || 0) * (estNum(l.valorUnit) || 0);
    l.total = tot ? tot.toFixed(2).replace(".", ",") : "";
    linha.querySelector('[data-linha-campo="total"]').value = l.total;
  }
  atualizarTotaisCompra(i);
});

document.addEventListener("change", async (e) => {
  const secao = secaoEstoque();
  if (!secao || !secao.contains(e.target)) return;
  const t = e.target;
  if (t.id === "arquivoNota") { const f = t.files[0]; t.value = ""; return importarNota(f); }
  if (t.dataset.movFiltro) { est.movFiltro[t.dataset.movFiltro] = t.value; est.movs = null; return carregarMovimentos(); }
  if (!est.compra) return;
  if (t.dataset.compra === "fornecedor") {
    if (t.value !== "novo") { est.compra.fornecedor = t.value; return; }
    const novo = await janelaFornecedor(null);
    est.compra.fornecedor = novo ? novo.id : "";
    return renderEstoque();
  }
  const linha = t.closest("[data-linha]");
  if (!linha) return;
  const l = est.compra.linhas[Number(linha.dataset.linha)];
  if (t.dataset.linhaCampo === "item" || t.dataset.linhaCampo === "unidade" || t.dataset.linhaNovo === "unidade" || t.dataset.linhaNovo === "tipo") {
    if (t.dataset.linhaNovo) l.novo[t.dataset.linhaNovo] = t.value;
    else l[t.dataset.linhaCampo] = t.value;
    if (t.dataset.linhaCampo === "item" && l.item === "novo" && !l.novo.nome && l.xprod) l.novo.nome = l.xprod.slice(0, 60);
    if (t.dataset.linhaCampo === "item" && l.certeza && l.item !== "novo") l.certeza = "ligado-manual";
    acertarUnidade(l);
    return renderEstoque();
  }
});
