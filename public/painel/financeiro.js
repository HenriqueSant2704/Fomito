/* ==========================================================================
   FOMITO · PAINEL › CAIXA NOVO (plano do Lucas, fases 1 e 4)
   --------------------------------------------------------------------------
   Carregado antes do painel.js (usa dados, moeda, icone, $, toast dele).
   Páginas que vêm deste arquivo:
     1. Movimentações       → a lista única: filtros, busca, totais (Entradas − Saídas = Consolidado)
     2. Configurações › Caixas (aba de Configurações) → o cadastro dos caixas numa tabela e as categorias
     3. Janelas         → nova movimentação (entrada, saída ou repasse), detalhe
                          (editar, cancelar), caixa, categoria
     4. Comprovantes    → foto ou PDF no lançamento, no repasse e no detalhe
     5. Cliques

   Dinheiro chega do servidor em CENTAVOS (R$ 12,50 = 1250). Nada é apagado:
   lançou errado, cancela com motivo e fica riscado no extrato.
   O servidor é quem confere tudo: src/caixa/ (plano em docs/caixa-plano.md).
   ========================================================================== */

/* ---------- Estado e ajudantes ---------- */
const FILTRO_MOV_PADRAO = { caixas: "", periodo: "hoje", de: "", ate: "", direcao: "", origem: "", categoria: "", forma: "", usuario: "", sessao: "", comprovante: "", busca: "", marca: "", ignorarRepasses: false, cancelados: false };
const fin = {
  contas: null,      // GET /financeiro/contas → { contas, total, tipos }
  categorias: null,  // GET /financeiro/categorias
  usuarios: [],      // quem já lançou (filtro Usuário)
  extrato: null,     // GET /financeiro/movimentos
  erro: "",
  filtro: null,      // lido do navegador na primeira vez (filtroMov)
  multiAberto: false, // a lista de caixas do filtro está aberta (continua aberta ao marcar)
  maisAberto: null,   // "Mais filtros" aberto (null: abre sozinho quando há um desses filtros ligado)
};
/* Caixas escolhidos no filtro ("1,3" → [1, 3]; vazio = todos) */
const caixasDoFiltro = () => String(filtroMov().caixas || "").split(",").map(Number).filter((id) => id && finConta(id));

/* O filtro escolhido fica lembrado para cada pessoa neste computador (seção 8 do plano) */
const chaveFiltroMov = () => `fomito.filtroMov.${usuarioLogado.usuario || usuarioLogado.nome || ""}`;
function filtroMov() {
  if (fin.filtro) return fin.filtro;
  fin.filtro = { ...FILTRO_MOV_PADRAO };
  try { Object.assign(fin.filtro, JSON.parse(localStorage.getItem(chaveFiltroMov()) || "{}")); } catch { /* sem armazenamento */ }
  /* Período guardado que não existe mais na tela (7 dias, Mês anterior): volta para hoje. "Mês atual" (mes) é o "Este mês" */
  if (!PERIODOS_MOV.some(([id]) => id === fin.filtro.periodo)) fin.filtro.periodo = "hoje";
  return fin.filtro;
}
const lembrarFiltroMov = () => { try { localStorage.setItem(chaveFiltroMov(), JSON.stringify(fin.filtro)); } catch { /* sem armazenamento */ } };

const moedaC = (c) => moeda((Number(c) || 0) / 100);
const finEsc = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
/** "1.250,75" · "-30" → centavos inteiros (NaN se vazio) */
const lerCentavos = (t) => (String(t ?? "").trim() ? Math.round(formatoDinheiro(t) * 100) : NaN);
const campoCentavos = (c) => (c ? (Math.abs(c) / 100).toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : "");
/* Dia (AAAA-MM-DD) de uma data/hora, no fuso de quem usa */
const diaLocal = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
/* "Hoje" do caixa: o dia da loja, que vira no meio do tempo em que a loja fica fechada (decisão do dono). Vem do servidor no
   /estado (caixa.turno.hoje, src/turno.js): entre a meia-noite e a virada ainda é o dia anterior, igual aos Relatórios, às
   Movimentações e à Visão geral (revisão de 07/12). Sem o estado, o dia do relógio. */
const diaHoje = () => Fomito.estado?.caixa?.turno?.hoje || diaLocal(Date.now());
const diaCurtoFin = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "-");
const dataInteira = (iso) => (iso ? iso.split("-").reverse().join("/") : "-");
const horaFin = (ts) => new Date(ts).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

const FORMAS_FIN = Fomito.NOMES_FORMAS; // lote 8: os nomes pelo cadastro (os filtros usam Fomito.formasDoHistorico)
const ORIGENS_FIN = { manual: "Lançamento", venda: "Venda", repasse: "Repasse", ajuste_abertura: "Ajuste na abertura", ajuste_fechamento: "Ajuste no fechamento", saldo_inicial: "Saldo inicial", estorno: "Estorno", ajuste_diferenca: "Ajuste da diferença", taxa: "Taxa da maquininha" };
const PERIODOS_FIN = [["hoje", "Hoje"], ["ontem", "Ontem"], ["mes", "Mês atual"], ["mes_anterior", "Mês anterior"], ["personalizado", "Período personalizado"]]; // Relatórios
/* Movimentações (conferência do dono): Hoje, Ontem, Este mês e Período (datas) */
const PERIODOS_MOV = [["hoje", "Hoje"], ["ontem", "Ontem"], ["mes", "Este mês"], ["personalizado", "Período"]];
const ICONE_CAIXA = { dinheiro_fisico: "dinheiro", conta_bancaria: "conta", carteira_digital: "cartao", app_delivery: "externo", entregador: "entrega", outro: "moeda" };
/* O que um caixa recebe nos pagamentos (o restaurante escolhe no cadastro) */
const RECEBE_FIN = { dinheiro: "Dinheiro", cartao: "Cartão", pix: "Pix" };

const finContas = () => fin.contas?.contas || [];
const finConta = (id) => finContas().find((k) => k.id === Number(id));
const finCategoria = (id) => (fin.categorias || []).find((k) => k.id === Number(id));
const iconeConta = (k) => (k.papel === "cofre" ? "cadeado" : ICONE_CAIXA[k.tipo] || "moeda");
/* Caixa que abre e fecha e está fechado. Pedido do Miguel (11/12): ele recebe entrada, saída e repasse mesmo assim
   (fica fora do fechamento, no dia da loja, e entra no "deveria ter" da próxima abertura) */
const contaFechada = (k) => k.controlaSessao && !k.sessaoAberta;

async function carregarBaseFin(forcar = false) {
  if (fin.contas && fin.categorias && !forcar) return;
  try {
    /* Quem já lançou (filtro de Movimentações): só com a permissão dela. Sem isso, o pedido era recusado e os caixas não
       carregavam em Configurações › Caixas para quem tem Configurações e não tem Movimentações */
    const [contas, categorias, usuarios] = await Promise.all([
      Fomito.api("GET", "/financeiro/contas"), Fomito.api("GET", "/financeiro/categorias"),
      pode("tela.movimentacoes") ? Fomito.api("GET", "/financeiro/movimentos/usuarios") : []]);
    Object.assign(fin, { contas, categorias, usuarios, erro: "" });
    /* Etapa 5 · lote 7: o cadastro das formas (Configurações › Pagamentos; só o administrador) */
    /* Revisão (07/12): a falha fica guardada, para Configurações › Pagamentos mostrar o erro e "Tentar de novo" */
    if (souAdmin()) fin.formasCfg = await Fomito.api("GET", "/financeiro/formas").then((r) => { fin.erroFormas = ""; return r; }, (err) => { fin.erroFormas = err.message; return fin.formasCfg || null; });
  } catch (err) { fin.erro = err.message; }
}

function consultaExtrato() {
  const f = filtroMov();
  const q = new URLSearchParams({ periodo: f.periodo });
  if (f.periodo === "personalizado") { q.set("de", f.de); q.set("ate", f.ate); }
  ["caixas", "direcao", "origem", "categoria", "forma", "usuario", "sessao", "comprovante", "busca", "marca"].forEach((k) => { if (f[k]) q.set(k, f[k]); });
  if (f.ignorarRepasses) q.set("ignorarRepasses", "1");
  if (f.cancelados) q.set("cancelados", "1");
  return q.toString();
}

let pedidoExtrato = 0;
async function carregarExtrato() {
  const f = filtroMov();
  if (!movSoDoDia() && f.periodo === "personalizado" && (!f.de || !f.ate)) { fin.extrato = null; return; }
  const meu = ++pedidoExtrato;
  try {
    const r = await Fomito.api("GET", `/financeiro/movimentos?${consultaExtrato()}`);
    if (meu === pedidoExtrato) { fin.extrato = r; fin.erro = ""; }
  } catch (err) { if (meu === pedidoExtrato) { fin.extrato = null; fin.erro = err.message; } }
}

/* Recarrega o que a subpágina aberta mostra (depois de lançar, cancelar, editar) */
async function atualizarFin() {
  await carregarBaseFin(true);
  if (!$('[data-secao="movimentacoes"].secao').hidden) { await carregarExtrato(); desenharMovimentacoes(); }
  if (secaoAtual === "configuracoes" && ABAS_COM_CADASTRO.includes(abaConfig)) renderConfiguracoes(); // Configurações › Caixas e Pagamentos
  if (!$('[data-secao="caixa"].secao').hidden) Fomito.sincronizar().catch(() => {}); // a página Caixas mostra o saldo novo
}

/* ==========================================================================
   1. MOVIMENTAÇÕES (extrato)
   ========================================================================== */
async function renderMovimentacoes() {
  const secao = $('[data-secao="movimentacoes"].secao');
  /* Decisão do dono de 07/12: o caixa escolhido fica lembrado, como o período, o tipo e a busca (pelo menu e por um atalho).
     O caixa lembrado que não existe mais ou que este acesso não vê sai do filtro; sem nenhum, volta a "Todos os caixas". */
  if (!fin.contas) secao.innerHTML = `<div class="card painel-card">${Fomito.carregando()}</div>`;
  else desenharMovimentacoes();
  await carregarBaseFin(true);
  if (filtroMov().caixas) {
    const validos = caixasDoFiltro().join(",");
    if (validos !== String(filtroMov().caixas)) { Object.assign(filtroMov(), { caixas: validos, sessao: "" }); lembrarFiltroMov(); fin.extrato = null; }
  }
  await carregarExtrato();
  desenharMovimentacoes();
}

function selectFin(id, rotulo, valor, opcoes, vazio) {
  return `<label class="fin-filtro"><span>${rotulo}</span><select class="input fin-sel--${id}" data-filtro-mov="${id}">
    <option value="">${vazio}</option>${opcoes.map(([v, t]) => `<option value="${finEsc(v)}" ${String(valor) === String(v) ? "selected" : ""}>${finEsc(t)}</option>`).join("")}</select></label>`;
}

/* Filtros (Etapa 1): à vista ficam o período, o caixa, o tipo (origem) e a busca; o resto fica em "Mais filtros" */
const FILTROS_MAIS = ["direcao", "categoria", "forma", "usuario", "comprovante", "sessao", "cancelados"];
const filtrosMaisLigados = () => FILTROS_MAIS.filter((k) => filtroMov()[k]).length;

/* Etapa 4: sem "Ver saldos dos caixas", Movimentações mostra só os lançamentos do dia, sem o rodapé de totais
   (o servidor já manda assim: totais null e soDoDia). O filtro de período some e fica a frase "Lançamentos de hoje". */
const movSoDoDia = () => !pode("caixa.saldos");

function filtrosMov() {
  const f = filtroMov();
  const cats = (fin.categorias || []).filter((k) => k.ativo || k.usos);
  const mais = filtrosMaisLigados();
  const maisAberto = fin.maisAberto ?? mais > 0; // com algum filtro escondido ligado, já abre
  return `
    <div class="card painel-card fin-filtros">
      <div class="fin-filtros__linha">
        ${movSoDoDia() ? `<div class="fin-filtro"><span>Período</span><span class="pequeno suave">Lançamentos de hoje</span></div>` : `<div class="fin-filtro"><span>Período</span>
          <div class="filtros-forma">${PERIODOS_MOV.map(([id, nome]) => `<button class="chip-forma ${f.periodo === id ? "ativo" : ""}" data-periodo-mov="${id}">${nome}</button>`).join("")}</div>
        </div>`}
        ${!movSoDoDia() && f.periodo === "personalizado" ? `
          <label class="fin-filtro fin-filtro--data"><span>De</span><input type="date" class="input" data-filtro-mov="de" value="${finEsc(f.de)}" max="${diaHoje()}"></label>
          <label class="fin-filtro fin-filtro--data"><span>Até</span><input type="date" class="input" data-filtro-mov="ate" value="${finEsc(f.ate)}" max="${diaHoje()}"></label>` : ""}
        ${filtroCaixas()}
        ${filtroTipo()}
        <label class="fin-filtro fin-filtro--busca"><span>Buscar</span><div class="fech-busca">${icone("busca", "ic--sm")}<input class="input" type="search" maxlength="60" placeholder="Descrição, categoria ou pessoa" data-busca-mov value="${finEsc(f.busca)}"></div></label>
      </div>
      <div class="fin-filtros__mais">
      <details class="fin-mais" ${maisAberto ? "open" : ""}>
        <summary class="link pequeno">Mais filtros${mais ? ` (${mais})` : ""} ${icone("baixo", "ic--sm")}</summary>
        <div class="fin-filtros__linha">
          <div class="fin-filtro"><span>Mostrar</span>
            <div class="filtros-forma">${[["", "Entradas e saídas"], ["entrada", "Somente entradas"], ["saida", "Somente saídas"]].map(([id, nome]) => `<button class="chip-forma ${f.direcao === id ? "ativo" : ""}" data-direcao-mov="${id}">${nome}</button>`).join("")}</div>
          </div>
          ${selectFin("categoria", "Categoria", f.categoria, cats.map((k) => [k.id, `${k.nome} · ${k.direcao === "saida" ? "saída" : k.direcao === "entrada" ? "entrada" : "sistema"}`]), "Todas")}
          ${selectFin("forma", "Forma", f.forma, Fomito.formasDoHistorico(), "Todas")}
          ${selectFin("usuario", "Responsável", f.usuario, fin.usuarios.map((u) => [u, u]), "Todos")}
          ${selectFin("comprovante", "Comprovante", f.comprovante, [["com", "Com comprovante"], ["sem", "Sem comprovante"]], "Todos")}
          ${filtroSessao()}
        </div>
        <div class="fin-filtros__linha fin-filtros__checks">
          <label class="check-linha"><input type="checkbox" data-check-mov="cancelados" ${f.cancelados ? "checked" : ""}> Mostrar cancelados</label>
        </div>
      </details>
      ${filtrosMovLigados() ? `<button class="link pequeno fin-filtros__limpar" data-limpar-mov>Limpar todos os filtros</button>` : ""}
      </div>
    </div>`;
}
/* Algum filtro diferente do padrão (inclusive os à vista): o "Limpar todos os filtros" aparece fora do "Mais filtros" */
const filtrosMovLigados = () => {
  const f = filtroMov();
  return Object.keys(FILTRO_MOV_PADRAO).some((k) => (k !== "de" && k !== "ate") && String(f[k] ?? "") !== String(FILTRO_MOV_PADRAO[k]));
};

/* Tipo: a origem do lançamento ou, nas vendas, as marcadas (decisão do dono, 05/12/2026: o filtro que substitui os de
   "Pagamentos do dia"). Um valor só no select: "marca:corrigidos" e "marca:ajuste" vão para o parâmetro marca. */
const MARCAS_MOV = [["corrigidos", "Corrigidos"], ["ajuste", "Com ajuste de valor"]];
function filtroTipo() {
  const f = filtroMov();
  const atual = f.marca ? `marca:${f.marca}` : f.origem;
  const op = (v, t) => `<option value="${finEsc(v)}" ${atual === v ? "selected" : ""}>${finEsc(t)}</option>`;
  return `<label class="fin-filtro"><span>Tipo</span><select class="input" data-tipo-mov>
    <option value="">Todos os tipos</option>
    <optgroup label="Origem">${Object.entries(ORIGENS_FIN).map(([v, t]) => op(v, t)).join("")}</optgroup>
    <optgroup label="Vendas">${MARCAS_MOV.map(([v, t]) => op(`marca:${v}`, t)).join("")}</optgroup>
  </select></label>`;
}

/* Caixa: um, vários ou todos (lista com caixinhas de marcar) */
function filtroCaixas() {
  const ids = caixasDoFiltro();
  const nomes = ids.map((id) => finConta(id).nome);
  const resumo = !ids.length ? "Todos os caixas" : ids.length === 1 ? nomes[0] : `${ids.length} caixas`;
  return `<div class="fin-filtro"><span>Caixa</span>
    <details class="fin-multi" ${fin.multiAberto ? "open" : ""}>
      <summary class="input" title="${finEsc(nomes.join(", "))}"><span class="fin-multi__resumo">${finEsc(resumo)}</span>${icone("baixo", "ic--sm")}</summary>
      <div class="fin-multi__lista">
        <label class="check-linha fin-multi__todos"><input type="checkbox" data-caixa-mov="" ${!ids.length ? "checked" : ""}> Todos os caixas</label>
        ${finContas().map((k) => `<label class="check-linha"><input type="checkbox" data-caixa-mov="${k.id}" ${ids.includes(k.id) ? "checked" : ""}> <span>${finEsc(k.nome)}${k.ativo ? "" : ` <span class="fraco">(desativado)</span>`}</span></label>`).join("")}
      </div>
    </details></div>`;
}

/* Sessão (abertura → fechamento) dos caixas escolhidos que abrem e fecham: aparece quando há alguma no período */
function filtroSessao() {
  const f = filtroMov();
  const lista = fin.extrato?.sessoes || [];
  if (!caixasDoFiltro().length || (!lista.length && !f.sessao)) return "";
  const varios = new Set(lista.map((x) => x.caixa)).size > 1;
  return selectFin("sessao", "Sessão", f.sessao, lista.map((x) => [x.id,
    `${varios ? `${finConta(x.caixa)?.nome || ""} · ` : ""}${x.aberta ? "Aberta agora" : `Aberta ${horaFin(x.abertaEm)}`}${x.abertaPor ? ` · ${x.abertaPor}` : ""}`]), "Todas");
}

/* Exportar o que está na tela (o servidor usa o mesmo filtro). CSV e PDF sem saldos, iguais à tela (decisão do dono) */
function botoesExportar() {
  const f = filtroMov();
  if (!pode("exportar")) return "";
  if (!movSoDoDia() && f.periodo === "personalizado" && (!f.de || !f.ate)) return "";
  const q = consultaExtrato();
  /* Design (lote 2): o menu é o componente compartilhado (o mesmo de Fechamentos e Relatórios) */
  return Fomito.menuExportar([
    { texto: "Planilha (CSV)", icone: "nota", href: `/api/financeiro/movimentos/exportar?formato=csv&${q}`, download: true, title: "Planilha para o Excel, com os filtros no cabeçalho" },
    { texto: "PDF para imprimir", icone: "impressora", href: `/api/financeiro/movimentos/exportar?formato=pdf&${q}`, novaAba: true, title: "Abre a página pronta para imprimir ou salvar em PDF" },
  ]);
}

/* Rodapé: só os totais do filtro (pedido do dono, 02/12/2026): entradas, saídas e o consolidado (entradas − saídas).
   Saldo anterior e saldo atual não aparecem nesta página (o saldo de cada caixa fica na página Caixas e na Visão geral). */
function rodapeMov(e) {
  const t = e.totais;
  if (!t) return ""; // sem "Ver saldos": sem totais (com o filtro certo, o consolidado dava o saldo)
  return `
    <div class="fin-soma">
      <div class="fin-soma__item"><span>Entradas</span><b class="num valor-entrada">${moedaC(t.entradas)}</b></div>
      <span class="fin-soma__op">−</span>
      <div class="fin-soma__item"><span>Saídas</span><b class="num valor-saida">${moedaC(t.saidas)}</b></div>
      <span class="fin-soma__op">=</span>
      <div class="fin-soma__item fin-soma__item--total"><span>Consolidado</span><b class="num ${t.resultado < 0 ? "valor-saida" : ""}">${moedaC(t.resultado)}</b></div>
    </div>`;
}

/* "sex. 05/12" a partir do dia do caixa (AAAA-MM-DD) */
const dataCurtaMov = (iso) => `${new Date(`${iso}T12:00:00`).toLocaleDateString("pt-BR", { weekday: "short" })} ${diaCurtoFin(iso)}`;

/* Receber várias contas juntas (ajustes finais, 07/12): "Recebida junto com Pedido #12 e Mesa 03 (comanda #5)", sem a
   própria conta. A marca vem do servidor só nas vendas de um pedido ou de uma comanda recebidos juntos. */
const textoJuntoMov = (m) => (m.recebidoJunto
  ? Fomito.pedidos.textoJunto(m.recebidoJunto, m.pedido != null ? { tipo: "pedido", id: m.pedido } : { tipo: "mesa", numero: m.comanda })
  : "");

/* Pago antes (teste completo, 18/12): o lançamento do pagamento antecipado guarda " · pagamento antecipado" no fim da
   descrição. Na tela, a descrição sai sem esse pedaço e ganha a etiqueta "Pago antes" (o mesmo selo de Pedidos). */
const SUFIXO_ANTES_MOV = / · pagamento antecipado$/;
const descMov = (m) => String(m.descricao ?? "").replace(SUFIXO_ANTES_MOV, "");
const pagoAntesMov = (m) => !!m.detalhes?.antecipado || SUFIXO_ANTES_MOV.test(String(m.descricao ?? ""));
const TAG_ANTES_MOV = `<span class="tag tag--verde sem-quebra" title="Pago antes da retirada ou da entrega" data-pago-antes>Pago antes</span>`;
/* Desconto ou valor a mais ("Cobrar outro valor"): fica no lançamento (na venda em partes, no da 1ª parte) */
function linhasAjusteMov(aj) {
  const dif = Math.round(Number(aj?.diferenca) * 100);
  if (!dif) return "";
  const total = Math.round(Number(aj.total) * 100);
  const lin = (rotulo, valor) => `<div class="entre"><span class="suave">${rotulo}</span><span>${valor}</span></div>`;
  return lin(dif < 0 ? "Desconto" : "Cobrado a mais", `${dif < 0 ? "−" : "+"} ${moedaC(Math.abs(dif))} <span class="pequeno fraco">(era ${moedaC(total)}, cobrado ${moedaC(total + dif)})</span>`)
    + (aj.motivo ? lin("Motivo", finEsc(aj.motivo)) : "");
}

/* Receber em partes (Miguel, 17/12): a venda paga em mais de uma forma (ex.: R$ 17 no Pix e R$ 100 em dinheiro). O detalhe
   mostra todas as partes, o total, o cliente e o pedido (ou a mesa); cada parte abre o detalhe dela. Só leitura. */
function blocoPartesMov(m) {
  const x = m.emPartes;
  if (!x) return "";
  const onde = x.pedido != null ? `pedido #${x.pedido}` : x.comanda != null ? `comanda #${x.comanda}` : "";
  const nomeF = (f) => FORMAS_FIN[f] || (Fomito.nomeForma ? Fomito.nomeForma(f) : f);
  const fone = x.telefone && Fomito.clientes?.formatarTelefone ? Fomito.clientes.formatarTelefone(x.telefone) : x.telefone || "";
  return `
    <div class="pilha gap-6 fin-partes" data-partes-mov>
      <span class="pequeno forte">Pago em ${x.partes.length} partes${onde ? ` · ${finEsc(onde)}` : ""}</span>
      ${x.cliente || fone ? `<span class="pequeno suave">Cliente: <b>${finEsc(x.cliente || "-")}</b>${fone ? ` · ${finEsc(fone)}` : ""}</span>` : ""}
      <div class="fin-partes__lista">
        ${x.partes.map((p) => `
          <div class="fin-partes__linha ${p.esta ? "fin-partes__linha--esta" : ""}">
            <span class="pilha gap-0 min-0"><span><b>${finEsc(nomeF(p.forma))}</b> <span class="pequeno fraco">· ${finEsc(p.caixaNome || "-")}${p.por ? ` · ${finEsc(p.por)}` : ""}</span></span>
              ${p.recebido != null && p.forma === "dinheiro" ? `<span class="pequeno suave">Recebido ${moedaC(Math.round(Number(p.recebido) * 100))}${p.troco ? ` · troco ${moedaC(Math.round(Number(p.troco) * 100))}` : ""}</span>` : ""}
              ${p.taxa ? `<span class="pequeno fraco">Inclui ${moedaC(p.taxa)} da taxa de entrega</span>` : ""}</span>
            <span class="linha gap-10">${p.antecipado ? TAG_ANTES_MOV : ""}<b class="num">${moedaC(p.valor)}</b>${p.esta ? `<span class="tag tag--cinza">Este</span>` : p.podeAbrir ? `<button type="button" class="link" data-ver-parte="${p.id}">Ver</button>` : ""}</span>
          </div>`).join("")}
      </div>
      <div class="entre"><span class="forte">Total recebido</span><span class="num forte">${moedaC(x.total)}</span></div>
    </div>`;
}

/* Uma linha: Data | Lançamento (descrição e, embaixo, tipo · categoria · forma) | Caixa | Por | Valor (+ verde, − vermelho).
   A etiqueta "Recebida junto" vai embaixo, depois de tipo · categoria · forma (linha curta): em 1280 px fica na mesma linha
   mesmo com nome de cliente comprido; o texto inteiro fica no title e no detalhe. */
function linhaMov(m) {
  const k = finConta(m.caixa);
  const cat = finCategoria(m.categoria);
  const cancelado = m.status === "cancelado";
  const entrada = m.direcao === "entrada";
  const lancadoEm = diaLocal(m.criadoEm);
  /* Embaixo da data, a hora. Lançado em outro dia (madrugada, data escolhida pelo administrador): avisa o dia */
  const hora = new Date(m.criadoEm).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const embaixo = lancadoEm !== m.data ? `lançado ${diaCurtoFin(lancadoEm)} às ${hora}` : hora;
  const sub = [ORIGENS_FIN[m.origem], cat?.nome, FORMAS_FIN[m.forma]].filter(Boolean).map(finEsc).join(" · ");
  const junto = textoJuntoMov(m);
  return `
    <tr class="linha-clicavel ${cancelado ? "fin-cancelado" : ""}" data-ver-mov="${m.id}">
      <td class="num"><span class="forte fin-data">${dataCurtaMov(m.data)}</span><br><span class="pequeno fraco">${embaixo}</span></td>
      <td><span class="fin-desc">${finEsc(descMov(m)) || finEsc(ORIGENS_FIN[m.origem])}</span>${m.origem === "venda" && pagoAntesMov(m) ? ` ${TAG_ANTES_MOV}` : ""}${m.anexos ? ` <span class="fin-clipe" title="${m.anexos} ${m.anexos === 1 ? "comprovante" : "comprovantes"}">${icone("clipe", "ic--sm")}${m.anexos > 1 ? m.anexos : ""}</span>` : ""}${cancelado ? ` <span class="tag tag--vermelho">Cancelado</span>` : ""}${m.detalhes?.caixaFechado ? ` <span class="tag tag--cinza sem-quebra" title="Lançado com o caixa fechado: fica fora do fechamento">Caixa fechado</span>` : ""}
        ${sub || junto || m.partesQtd ? `<br><span class="pequeno fraco">${sub}</span>` : ""}${junto ? ` <span class="tag tag--cinza sem-quebra fin-junto" title="${finEsc(junto)}" data-junto>Recebida junto</span>` : ""}${m.partesQtd ? ` <span class="tag tag--cinza sem-quebra" title="Venda paga em ${m.partesQtd} formas (ex.: Pix + dinheiro). Toque para ver as partes." data-em-partes>Em ${m.partesQtd} partes</span>` : ""}</td>
      <td>${finEsc(k?.nome || "-")}</td>
      <td class="suave">${finEsc(m.usuario || "-")}</td>
      <td class="dir num forte ${entrada ? "valor-entrada" : "valor-saida"}">${entrada ? "+" : "−"} ${moedaC(m.valor)}</td>
    </tr>`;
}

function desenharMovimentacoes() {
  const secao = $('[data-secao="movimentacoes"].secao');
  if (!secao || secao.hidden) return;
  const e = fin.extrato;
  const f = filtroMov();
  const ids = caixasDoFiltro();
  const caixasTexto = ids.length ? ids.map((id) => finConta(id).nome).join(", ") : "Todos os caixas";
  const periodoTexto = e ? (e.periodo.de === e.periodo.ate ? dataInteira(e.periodo.de) : `${dataInteira(e.periodo.de)} a ${dataInteira(e.periodo.ate)}`) : "";
  const podeLancar = pode("caixa.movimentar") && finContas().some((k) => k.ativo);
  /* Redesenhar não pode tirar o foco da busca nem apagar o que a pessoa digitou enquanto a lista carregava */
  const busca = document.activeElement?.matches?.("[data-busca-mov]") ? document.activeElement : null;
  const foco = busca && { valor: busca.value, ini: busca.selectionStart, fim: busca.selectionEnd };
  secao.innerHTML = `
    <div class="pagina-acoes">
      ${botoesExportar()}
      ${podeLancar ? `<button class="btn btn--primario btn--sm" data-nova-mov>${icone("mais", "ic--sm")} Nova movimentação</button>` : ""}
    </div>
    ${filtrosMov()}
    <div class="card painel-card">
      <div class="fin-contador">
        <span class="pequeno suave">${e ? `<b class="fin-contador__qtd">${e.itens.length}${e.mais ? "+" : ""} ${e.itens.length === 1 ? "lançamento" : "lançamentos"}</b> · ${periodoTexto} · ${finEsc(caixasTexto)}` : ""}</span>
        <label class="check-linha" title="Oculta da lista e dos totais os repasses (troco, envio ao cofre, depósito). O saldo dos caixas não é alterado."><input type="checkbox" data-check-mov="ignorarRepasses" ${f.ignorarRepasses ? "checked" : ""}> Ocultar repasses</label>
      </div>
      ${fin.erro ? `<p class="form-erro">${finEsc(fin.erro)}</p>` : ""}
      ${!movSoDoDia() && f.periodo === "personalizado" && (!f.de || !f.ate) ? `<p class="suave centro" style="padding:20px">Selecione as datas inicial e final.</p>` : !e ? Fomito.carregando() : `
        <div class="tabela-rolagem">
          <table class="tabela tabela--extrato">
            <thead><tr><th>Data</th><th>Lançamento</th><th>Caixa</th><th>Por</th><th class="dir">Valor</th></tr></thead>
            <tbody>${e.itens.map((m) => linhaMov(m)).join("") || `<tr><td colspan="5" class="suave centro" style="padding:28px">Nenhum lançamento neste período com estes filtros.</td></tr>`}</tbody>
          </table>
        </div>
        ${e.mais ? `<p class="pequeno fraco">Exibindo os 1.000 lançamentos mais recentes. Reduza o período para ver os demais.</p>` : ""}
        ${rodapeMov(e)}`}
    </div>`;
  if (foco) {
    const campo = $("[data-busca-mov]", secao);
    campo.value = foco.valor;
    campo.focus();
    try { campo.setSelectionRange(foco.ini, foco.fim); } catch { /* campo sem seleção */ }
  }
}

/* ==========================================================================
   2. CONFIGURAÇÕES › CAIXAS (07/12: era a página Configurações › Caixa, seção contas)
   O cadastro dos caixas numa tabela simples e as categorias, com quem tem Configurações (as mesmas rotas de antes).
   Saldo e "Ver extrato" ficam só na página Caixas. "Novo caixa" fica só aqui (o cadastro); ativar e desativar,
   na janela do caixa (interruptor "Caixa ativo") e no "Ativar" da página Caixas, como antes.
   ========================================================================== */
/* Até dois nomes e "+N" (a lista inteira vai no title): a célula não quebra linha */
const listaCurta = (nomes, vazio) => (!nomes.length ? vazio : nomes.length <= 2 ? nomes.join(", ") : `${nomes.slice(0, 2).join(", ")} +${nomes.length - 2}`);
/* Formas que entram no caixa: pelo cadastro das formas (o administrador o recebe); sem ele, o que o caixa recebe */
function formasDoCaixa(k) {
  const cad = fin.formasCfg?.formas;
  if (cad) return cad.filter((f) => f.tipo !== "convenio" && (f.caixas || []).includes(k.id)).map((f) => f.nome);
  return (k.recebe || []).map((f) => RECEBE_FIN[f] || f);
}
function linhaCaixaCfg(k) {
  const historico = k.papel === "historico";
  const quem = k.usuarios || [];
  const formas = formasDoCaixa(k);
  const situacao = historico ? `<span class="tag tag--cinza" title="Pix, cartão e dinheiro registrados antes da migração para o novo caixa">Histórico</span>`
    : k.ativo ? `<span class="tag tag--verde">Ativo</span>` : `<span class="tag tag--cinza">Inativo</span>`;
  return `
    <tr class="${k.ativo ? "" : "cfg-linha--off"}">
      <td data-rotulo="Caixa"><span class="cfg-nome"><span class="caixa-cx__icone">${icone(iconeConta(k), "ic--sm")}</span><b class="cfg-nome__texto" title="${finEsc(k.nome)}">${finEsc(k.nome)}</b></span></td>
      <td data-rotulo="Tipo" class="suave">${finEsc(k.papel === "cofre" ? "Cofre" : k.tipoNome || fin.contas.tipos?.[k.tipo] || "Outro")}</td>
      <td data-rotulo="Quem usa" title="${finEsc(quem.join(", ") || "Toda a equipe")}">${finEsc(listaCurta(quem, "Toda a equipe"))}</td>
      <td data-rotulo="Formas que entram" title="${finEsc(formas.join(", ") || "Nenhuma: só guarda valores")}">${historico ? "-" : formas.length ? finEsc(listaCurta(formas)) : `<span class="fraco">Só guarda valores</span>`}</td>
      <td data-rotulo="Situação">${situacao}</td>
      <td class="dir" data-rotulo="Ações">${historico ? "" : `<button class="btn-icone btn-icone--sm" data-editar-conta="${k.id}" aria-label="Editar ${finEsc(k.nome)}" title="Editar ${finEsc(k.nome)}">${icone("editar", "ic--sm")}</button>`}</td>
    </tr>`;
}

/** Categorias (Entradas e Saídas). As do sistema não aparecem na lista: a etiqueta do topo diz quais são */
function cartaoCategorias() {
  const cats = fin.categorias || [];
  const sistema = cats.filter((k) => k.travada);
  const coluna = (direcao, titulo) => {
    const lista = cats.filter((k) => k.direcao === direcao && !k.travada);
    const grupos = [...new Set(lista.map((k) => k.grupo))];
    return `
      <div class="cfg-cats__coluna">
        <div class="entre cfg-cats__topo"><span class="cfg-cats__titulo">${titulo}</span><button class="btn btn--contorno btn--sm" data-nova-categoria="${direcao}" title="Nova categoria de ${direcao === "entrada" ? "entrada" : "saída"}">${icone("mais", "ic--sm")} Nova</button></div>
        ${grupos.map((g) => `
          <div class="fin-grupo">
            <span class="fin-grupo__nome">${finEsc(g)}</span>
            ${lista.filter((k) => k.grupo === g).map((k) => `
              <div class="fin-cat ${k.ativo ? "" : "fin-cat--inativa"}">
                <span>${finEsc(k.nome)}${k.codigo ? ` <span class="tag tag--cinza" title="O sistema registra lançamentos nesta categoria automaticamente (vendas, taxa de entrega, convênio)">Automática</span>` : ""}${k.ativo ? "" : ` <span class="tag tag--cinza">Inativa</span>`}</span>
                <span class="linha gap-10"><span class="pequeno fraco sem-quebra">${k.usos} ${k.usos === 1 ? "uso" : "usos"}</span><button class="btn-icone btn-icone--sm" data-editar-categoria="${k.id}" aria-label="Editar ${finEsc(k.nome)}" title="Editar ${finEsc(k.nome)}">${icone("editar", "ic--sm")}</button></span>
              </div>`).join("")}
          </div>`).join("")}
      </div>`;
  };
  return `
    <div class="card painel-card">
      <div class="painel-card__topo"><h3>Categorias</h3>${sistema.length ? `<span class="tag tag--cinza" title="Do sistema (não podem ser editadas nem escolhidas no lançamento): ${finEsc(sistema.map((k) => k.nome).join(", "))}">${icone("cadeado", "ic--sm")} ${sistema.length} do sistema</span>` : ""}</div>
      <div class="cfg-cats">${coluna("entrada", "Entradas")}${coluna("saida", "Saídas")}</div>
    </div>`;
}

/** A aba Caixas de Configurações: a tabela dos caixas e as categorias */
/** Carregando, ou o erro com "Tentar de novo" (Configurações › Caixas e Pagamentos) */
const cadastroSemDados = (erro) => `<div class="card painel-card">${erro ? `<div class="entre gap-12 quebra"><p class="form-erro margem-0">${finEsc(erro)}</p><button type="button" class="btn btn--contorno btn--sm" data-recarregar-cfg>${icone("relogio", "ic--sm")} Tentar de novo</button></div>` : Fomito.carregando()}</div>`;
function abaCaixasCfg() {
  if (!fin.contas) return cadastroSemDados(fin.erro);
  return `
    <div class="card painel-card">
      <div class="painel-card__topo">
        <h3>Caixas</h3>
        <span class="linha gap-8">
          ${souAdmin() ? `<button type="button" class="btn btn--contorno btn--sm" data-ir-equipe-perfis title="Ajustar a diferença do fechamento, ver saldos e dar desconto ficam nos perfis da equipe">${icone("equipe", "ic--sm")} Permissões</button>` : ""}
          <button class="btn btn--primario btn--sm" data-nova-conta>${icone("mais", "ic--sm")} Novo caixa</button>
        </span>
      </div>
      <div class="tabela-rolagem">
        <table class="tabela cfg-tabela cfg-tabela--caixas">
          <thead><tr><th>Caixa</th><th>Tipo</th><th>Quem usa</th><th>Formas que entram</th><th>Situação</th><th></th></tr></thead>
          <tbody>${finContas().map(linhaCaixaCfg).join("") || `<tr><td colspan="6" class="suave centro" style="padding:24px">Nenhum caixa cadastrado.</td></tr>`}</tbody>
        </table>
      </div>
    </div>
    ${cartaoCategorias()}`;
}

/* ==========================================================================
   3. JANELAS
   ========================================================================== */
/** Janela com erro em linha: se o servidor recusar, a janela fica aberta com a mensagem. */
function janelaFin(titulo, conteudo, aoConfirmar, { largura = 480, aoMudar } = {}) {
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.innerHTML = `
    <div class="folha fin-janela" style="--largura:${largura}px">
      <div class="folha__topo"><h2>${titulo}</h2><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
      ${conteudo}
      <p class="form-erro" data-erro-fin hidden></p>
    </div>`;
  document.body.appendChild(camada);
  camada.querySelector("input:not([type=checkbox]):not([type=date]), textarea")?.focus();
  const erro = (t) => { const p = $("[data-erro-fin]", camada); p.textContent = t; p.hidden = false; return false; };
  camada.addEventListener("click", async (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return camada.remove();
    const botao = e.target.closest("[data-ok]");
    if (!botao || botao.disabled) return;
    botao.disabled = true;
    try {
      if ((await aoConfirmar(camada, erro, botao.dataset.ok)) !== false) { camada.remove(); atualizarFin(); }
    } catch (err) { erro(err.message); } finally { botao.disabled = false; }
  });
  camada.addEventListener("input", () => { $("[data-erro-fin]", camada).hidden = true; });
  camada.addEventListener("change", (e) => aoMudar?.(camada, e));
  return camada;
}

const opcoesCategorias = (direcao, atual) => {
  const lista = (fin.categorias || []).filter((k) => k.direcao === direcao && !k.travada && (k.ativo || k.id === atual));
  const grupos = [...new Set(lista.map((k) => k.grupo))];
  return grupos.map((g) => `<optgroup label="${finEsc(g)}">${lista.filter((k) => k.grupo === g).map((k) => `<option value="${k.id}" ${k.id === atual ? "selected" : ""}>${finEsc(k.nome)}</option>`).join("")}</optgroup>`).join("");
};

/* ==========================================================================
   NOVA MOVIMENTAÇÃO (Etapa 2 antecipada na conferência do dono): uma janela só para Entrada, Saída e Repasse.
   Usa as rotas de sempre: POST /financeiro/movimentos (entrada e saída) e POST /financeiro/repasses (repasse).
   As regras e as permissões são as do servidor. A tela mostra só os campos de cada caso, como antes:
     • o administrador escolhe a data da entrada ou da saída e a forma do repasse (dinheiro, cartão ou Pix);
     • o atendente registra no dia e repassa só dinheiro.
   ========================================================================== */
const TIPOS_NOVA_MOV = [["entrada", "Entrada"], ["saida", "Saída"], ["repasse", "Repasse"]];
const MOTIVOS_REPASSE = ["Troco", "Envio ao cofre", "Depósito no banco", "Acerto da bolsa"];
const mesmoNome = (a, b) => String(a || "").toLowerCase() === String(b || "").toLowerCase();

/* O caixa que já vem escolhido: o do filtro (quando é um só), senão o caixa aberto da pessoa, senão um aberto, senão o primeiro */
function caixaPreferido(contas) {
  const doFiltro = caixasDoFiltro().length === 1 ? finConta(caixasDoFiltro()[0]) : null;
  const abertos = contas.filter((k) => k.controlaSessao && k.sessaoAberta);
  const meu = abertos.find((k) => (k.usuarios || []).some((u) => mesmoNome(u, usuarioLogado.nome)));
  return [doFiltro, meu, abertos[0], contas[0]].find((k) => k && contas.includes(k));
}

let novaMovAberta = false; // clique duplo no botão não abre duas janelas
/* pre (opcional, repasse): { de } ou { para } já escolhido e o motivo. Usado no "Fazer repasse" de quem vai desativar um caixa com saldo */
async function janelaNovaMov(tipoInicial = "saida", pre = {}) {
  if (novaMovAberta) return;
  novaMovAberta = true;
  let camada = null;
  try { await abrirNovaMov(tipoInicial, (c) => { camada = c; }, pre); } finally {
    /* Destrava quando a janela fecha (ou se nem chegou a abrir) */
    if (!camada?.isConnected) novaMovAberta = false;
    else new MutationObserver((_, obs) => { if (!camada.isConnected) { novaMovAberta = false; obs.disconnect(); } }).observe(document.body, { childList: true });
  }
}
async function abrirNovaMov(tipoInicial, aberta, pre = {}) {
  await carregarBaseFin(true);
  if (!fin.contas) return toast(fin.erro || "Não foi possível carregar os caixas. Tente novamente.", "info");
  const contas = finContas().filter((k) => k.ativo);
  if (!contas.length) return toast("Nenhum caixa disponível para movimentações no momento.", "info");
  const padrao = caixaPreferido(contas);
  const outro = (id) => (contas.find((k) => k.id !== id && k.papel === "cofre") || contas.find((k) => k.id !== id))?.id;
  const r = { tipo: tipoInicial, caixa: padrao.id, de: padrao.id, para: outro(padrao.id), valor: "", obs: "", motivo: pre.motivo || "", categoria: "", forma: "", formaRep: "dinheiro", data: diaHoje() };
  /* Repasse com um caixa já escolhido (origem ou destino). Se o saldo dele está numa forma só (dinheiro ou Pix),
     o valor e a forma já vêm preenchidos; a pessoa confere e registra. */
  const preDe = contas.find((k) => k.id === Number(pre.de)), prePara = contas.find((k) => k.id === Number(pre.para));
  if (preDe) Object.assign(r, { de: preDe.id, para: outro(preDe.id) });
  else if (prePara) Object.assign(r, { para: prePara.id, de: outro(prePara.id) });
  const preAlvo = preDe || prePara;
  const formasComSaldo = preAlvo ? ["dinheiro", "cartao", "pix", "outros"].filter((f) => preAlvo.saldos?.[f]) : [];
  if (preAlvo && formasComSaldo.length === 1 && (formasComSaldo[0] === "dinheiro" || (pode("financeiro.gerenciar") && formasComSaldo[0] === "pix"))) {
    r.formaRep = formasComSaldo[0];
    r.valor = campoCentavos(preAlvo.saldos[formasComSaldo[0]]);
  }
  const marcada = (v, atual) => (v === atual ? "selected" : "");
  const chave = crypto.randomUUID ? crypto.randomUUID() : `n${Date.now()}${Math.random()}`; // clique duplo não registra duas vezes
  const comDinheiro = (k) => k.tipo === "dinheiro_fisico" || k.tipo === "entregador";
  const quanto = (k) => (r.tipo !== "entrada" && comDinheiro(k) ? `${moedaC(k.saldos?.dinheiro ?? k.saldo)} em dinheiro` : moedaC(k.saldo));
  const opcoes = (sel) => contas.map((k) => `<option value="${k.id}" ${k.id === sel ? "selected" : ""}>${finEsc(k.nome)}${contaFechada(k) ? " (fechado)" : ""} · ${quanto(k)}</option>`).join("");
  /* Escolheu um caixa fechado: explica onde o lançamento cai */
  const avisoFechado = () => {
    const nomes = (r.tipo === "repasse" ? [r.de, r.para] : [r.caixa]).map(finConta).filter((k) => k && contaFechada(k)).map((k) => finEsc(k.nome));
    return `<p class="pequeno fraco" data-nm-fechado ${nomes.length ? "" : "hidden"}>${icone("info", "ic--sm")} ${nomes.join(" e ")} ${nomes.length > 1 ? "estão fechados" : "está fechado"}: o lançamento entra no saldo agora, com a data de hoje, e fica fora do fechamento. Na próxima abertura, o valor que deveria ter já conta com ele.</p>`;
  };
  const exigeComprovante = () => (r.tipo === "repasse" ? finConta(r.de)?.exigeComprovante : r.tipo === "saida" && finConta(r.caixa)?.exigeComprovante);
  const textoBotao = () => ({ entrada: "Registrar entrada", saida: "Registrar saída", repasse: "Registrar repasse" })[r.tipo];

  const corpo = () => {
    if (r.tipo === "repasse") {
      if (contas.length < 2) return `<p class="suave">São necessários dois caixas disponíveis para registrar um repasse.</p>`;
      return `
        <div class="form-grade">
          <div class="campo"><label for="nmDe">De <span class="obrigatorio">*</span></label><select id="nmDe" class="input">${opcoes(r.de)}</select></div>
          <div class="campo"><label for="nmPara">Para <span class="obrigatorio">*</span></label><select id="nmPara" class="input">${opcoes(r.para)}</select></div>
        </div>
        <div class="form-grade">
          <div class="campo"><label for="nmValor">Valor <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="nmValor" class="input" inputmode="decimal" placeholder="0,00" value="${finEsc(r.valor)}"></div></div>
          ${pode("financeiro.gerenciar") ? `<div class="campo"><label for="nmFormaRep">Forma do repasse</label><select id="nmFormaRep" class="input">${[["dinheiro", "Dinheiro"], ["credito", "Cartão de crédito"], ["debito", "Cartão de débito"], ["pix", "Pix"]].map(([v, t]) => `<option value="${v}" ${marcada(v, r.formaRep)}>${t}</option>`).join("")}</select></div>` : ""}
        </div>
        <div class="campo"><label for="nmMotivo">Motivo <span class="fraco">(opcional)</span></label><input id="nmMotivo" class="input" maxlength="120" placeholder="Ex.: troco para as entregas" value="${finEsc(r.motivo)}">
          <div class="filtros-forma">${MOTIVOS_REPASSE.map((t) => `<button type="button" class="chip-forma" data-motivo-repasse="${t}">${t}</button>`).join("")}</div></div>
        <div class="campo"><label for="nmObs">Observação <span class="fraco">(opcional)</span></label><input id="nmObs" class="input" maxlength="70" value="${finEsc(r.obs)}"></div>
        ${avisoFechado()}`;
    }
    const entrada = r.tipo === "entrada";
    return `
      <div class="form-grade">
        <div class="campo"><label for="nmCaixa">Caixa <span class="obrigatorio">*</span></label><select id="nmCaixa" class="input">${opcoes(r.caixa)}</select></div>
        <div class="campo"><label for="nmValor">Valor <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="nmValor" class="input" inputmode="decimal" placeholder="0,00" value="${finEsc(r.valor)}"></div></div>
      </div>
      ${avisoFechado()}
      <div class="campo"><label for="nmCategoria">Categoria (motivo) <span class="obrigatorio">*</span></label><select id="nmCategoria" class="input"><option value="">Selecione</option>${opcoesCategorias(r.tipo, Number(r.categoria) || null)}</select></div>
      <div class="form-grade">
        <div class="campo"><label for="nmForma">Forma</label><select id="nmForma" class="input"><option value="">Não informar</option>${Fomito.formasDoHistorico().map(([v, t]) => `<option value="${v}" ${marcada(v, r.forma)}>${finEsc(t)}</option>`).join("")}</select></div>
        ${pode("financeiro.gerenciar") ? `<div class="campo"><label for="nmData">Data</label><input id="nmData" type="date" class="input" value="${finEsc(r.data)}" max="${diaHoje()}"></div>` : ""}
      </div>
      <div class="campo"><label for="nmObs">Observação <span class="fraco">(opcional)</span></label><input id="nmObs" class="input" maxlength="200" placeholder="${entrada ? "Ex.: venda de sucata" : "Ex.: gás da cozinha, nota 1234"}" value="${finEsc(r.obs)}"></div>`;
  };
  /* Guarda o que já foi preenchido antes de trocar o tipo */
  const guardar = (c) => {
    const v = (id) => $(`#${id}`, c)?.value;
    r.valor = v("nmValor") ?? r.valor;
    r.obs = v("nmObs") ?? r.obs;
    r.motivo = v("nmMotivo") ?? r.motivo;
    if (v("nmCaixa")) r.caixa = Number(v("nmCaixa"));
    if (v("nmDe")) r.de = Number(v("nmDe"));
    if (v("nmPara")) r.para = Number(v("nmPara"));
    r.categoria = v("nmCategoria") ?? r.categoria;
    r.forma = v("nmForma") ?? r.forma;
    r.formaRep = v("nmFormaRep") ?? r.formaRep;
    r.data = v("nmData") ?? r.data;
  };

  const camada = janelaFin("Nova movimentação", `
    <div class="segmentado nova-mov__tipos" role="tablist" aria-label="Tipo da movimentação">${TIPOS_NOVA_MOV.map(([id, nome]) => `<button type="button" role="tab" data-nm-tipo="${id}" class="${r.tipo === id ? "ativo" : ""}" aria-selected="${r.tipo === id}">${nome}</button>`).join("")}</div>
    <div class="pilha" style="gap:14px" data-nm-corpo>${corpo()}</div>
    ${campoComprovante(exigeComprovante())}
    <p class="pequeno fraco nova-mov__registro">${icone("cadeado", "ic--sm")} Fica registrado quem fez, quando e o motivo.</p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} <span data-nm-botao>${textoBotao()}</span></button>`,
  async (c, erro) => {
    guardar(c);
    if (r.tipo === "repasse" && contas.length < 2) return erro("São necessários dois caixas disponíveis para registrar um repasse.");
    const valor = lerCentavos(r.valor);
    if (!(valor > 0)) return erro("Informe o valor.");
    const anexos = comprovantesDa(c);
    if (anexos.carregando) return erro("Aguarde o carregamento da foto.");
    const obs = r.obs.trim();
    if (r.tipo === "repasse") {
      const de = finConta(r.de), para = finConta(r.para);
      if (de.id === para.id) return erro("Selecione caixas diferentes.");
      /* Decisão do dono de 07/12: o motivo do repasse é opcional (entrada e saída continuam com a categoria). Sem motivo nem
         observação, o servidor descreve como "Origem → Destino". O comprovante continua para todos. */
      const motivo = r.motivo.trim();
      if (de.exigeComprovante && !anexos.lista.length) return erro(`${de.nome} exige a foto do comprovante nas saídas.`);
      await Fomito.api("POST", "/financeiro/repasses", { origem: de.id, destino: para.id, valor, forma: pode("financeiro.gerenciar") ? r.formaRep : "dinheiro", descricao: [motivo, obs].filter(Boolean).join(" · "), chave, anexos: anexos.lista });
      toast(`Repasse de ${moedaC(valor)} registrado: ${de.nome} → ${para.nome}`, "check");
      return;
    }
    const entrada = r.tipo === "entrada";
    if (!r.categoria) return erro("Selecione a categoria.");
    const conta = finConta(r.caixa);
    if (!entrada && conta.exigeComprovante && !anexos.lista.length) return erro(`${conta.nome} exige a foto do comprovante nas saídas.`);
    const dados = { caixa: conta.id, direcao: r.tipo, valor, categoria: Number(r.categoria), forma: r.forma || null, descricao: obs, chave, anexos: anexos.lista };
    if (pode("financeiro.gerenciar")) dados.data = r.data || diaHoje();
    await Fomito.api("POST", "/financeiro/movimentos", dados);
    toast(`${entrada ? "Entrada" : "Saída"} de ${moedaC(valor)} registrada em ${conta.nome}`, "check");
  }, {
    largura: 520,
    /* Caixa (ou origem do repasse) que pede comprovante: o campo vira obrigatório */
    aoMudar: (c) => { guardar(c); marcarComprovanteObrigatorio(c, exigeComprovante()); const a = $("[data-nm-fechado]", c); if (a) a.outerHTML = avisoFechado(); },
  });
  camada.addEventListener("click", (e) => {
    const motivo = e.target.closest("[data-motivo-repasse]");
    if (motivo) { const campo = $("#nmMotivo", camada); campo.value = motivo.dataset.motivoRepasse; r.motivo = campo.value; return campo.focus(); }
    const tipo = e.target.closest("[data-nm-tipo]");
    if (!tipo || tipo.dataset.nmTipo === r.tipo) return;
    guardar(camada);
    if (r.tipo !== "repasse" && tipo.dataset.nmTipo !== "repasse") r.categoria = ""; // a categoria de entrada não serve para saída
    r.tipo = tipo.dataset.nmTipo;
    $$("[data-nm-tipo]", camada).forEach((b) => { b.classList.toggle("ativo", b === tipo); b.setAttribute("aria-selected", String(b === tipo)); });
    $("[data-nm-corpo]", camada).innerHTML = corpo();
    $("[data-nm-botao]", camada).textContent = textoBotao();
    marcarComprovanteObrigatorio(camada, exigeComprovante());
    $("#nmValor", camada)?.focus();
  });
  aberta(camada);
}

/* O período do dia aberto (de madrugada ainda é o da noite anterior; juntado, são dois dias) */
function periodoDoDiaAberto() {
  const dias = (Fomito.caixa.estado()?.aberto?.dias || []).slice().sort();
  const de = dias[0], ate = dias[dias.length - 1];
  return de && !(de === diaHoje() && ate === diaHoje()) ? { periodo: "personalizado", de, ate } : { periodo: "hoje" };
}
/** Página Caixas → "Movimentações" de uma linha: o dia aberto, só daquele caixa */
function verMovimentacoesDoCaixa(id) {
  clearTimeout(esperaBuscaMov);
  Object.assign(filtroMov(), { ...FILTRO_MOV_PADRAO, ...periodoDoDiaAberto(), caixas: id ? String(id) : "" });
  lembrarFiltroMov();
  fin.extrato = null;
  abrirSecao("movimentacoes");
}
/** Página Caixas → "Editar" de uma linha: a mesma janela de Configurações › Caixas */
async function editarCaixaPelaPagina(id) {
  await carregarBaseFin(true);
  if (!fin.contas) return toast(fin.erro || "Não foi possível carregar os caixas. Tente novamente.", "info");
  if (id != null && !finConta(id)) return toast("Este caixa não foi encontrado. Atualize a página.", "info");
  janelaConta(id);
}

/** Detalhe de um movimento, com o histórico e as ações (editar, cancelar) */
async function janelaDetalheMov(id) {
  let m;
  try { m = await Fomito.api("GET", `/financeiro/movimentos/${id}`); } catch (err) { return toast(err.message, "info"); }
  const k = finConta(m.caixa);
  const cat = finCategoria(m.categoria);
  const cancelado = m.status === "cancelado";
  const linha = (rotulo, valor) => `<div class="entre"><span class="suave">${rotulo}</span><span>${valor}</span></div>`;
  const ACOES = { lancar: "Lançado", editar: "Editado", cancelar: "Cancelado", anexar: "Comprovante anexado", tirar_anexo: "Comprovante removido" };
  const historico = m.historico.map((h) => `
    <li><b>${ACOES[h.acao] || h.acao}</b>${h.acao === "anexar" || h.acao === "tirar_anexo" ? ` <span class="suave">(${finEsc((h.depois || h.antes)?.nome || "")})</span>` : ""} por ${finEsc(h.por || "-")} · ${horaFin(h.em)}${h.motivo ? `<br><span class="pequeno suave">Motivo: ${finEsc(h.motivo)}</span>` : ""}${h.acao === "editar" ? `<br><span class="pequeno suave">${h.antes.descricao !== h.depois.descricao ? `Descrição: <s>${finEsc(h.antes.descricao) || "-"}</s> → ${finEsc(h.depois.descricao) || "-"} ` : ""}${h.antes.categoria !== h.depois.categoria ? `Categoria: <s>${finEsc(finCategoria(h.antes.categoria)?.nome || "-")}</s> → ${finEsc(finCategoria(h.depois.categoria)?.nome || "-")}` : ""}</span>` : ""}</li>`).join("");
  const motivoSistema = { venda: "", saldo_inicial: "O saldo inicial é alterado no cadastro do caixa.", ajuste_abertura: "Diferenças de caixa são corrigidas no Histórico de fechamentos.", ajuste_fechamento: "Diferenças de caixa são corrigidas no Histórico de fechamentos.", ajuste_diferenca: "O ajuste da diferença é desfeito no Histórico de fechamentos, no fechamento do dia correspondente.", repasse: "", taxa: "Acompanha a venda: corrija ou desfaça o pagamento." }[m.origem];
  const blocoPagamento = await acoesPagamentoMov(m); // caixa.js: só nas vendas
  /* Devolução de pedido pago num caixa que já fechou ("Estorno do pedido #N"): faz parte do cancelamento do pedido, sem cancelar aqui */
  const devolucaoPedido = m.origem === "estorno" && !!m.detalhes?.devolucao;
  const podeMexer = !cancelado && !devolucaoPedido && (m.origem === "manual" || m.origem === "estorno" || m.origem === "repasse");
  const camada = janelaFin(`${m.direcao === "entrada" ? "Entrada" : "Saída"} de ${moedaC(m.valor)}`, `
    <div class="fin-detalhe">
      ${cancelado ? `<div class="aviso aviso--erro">${icone("info", "ic--sm")}<span>Cancelado por ${finEsc(m.cancelado.por)} em ${horaFin(m.cancelado.em)}. Motivo: ${finEsc(m.cancelado.motivo)}. Não é considerado no saldo nem nos totais.</span></div>` : ""}
      ${linha("Caixa", finEsc(k?.nome || "-"))}
      ${linha("Data do caixa", dataInteira(m.data))}
      ${m.detalhes?.caixaFechado ? linha("Quando", "Com o caixa fechado (fora do fechamento)") : ""}
      ${linha("Origem", ORIGENS_FIN[m.origem])}
      ${linha("Categoria", cat ? finEsc(cat.nome) : "-")}
      ${linha("Forma", FORMAS_FIN[m.forma] || "-")}
      ${linha("Descrição", `${finEsc(descMov(m)) || "-"}${m.origem === "venda" && pagoAntesMov(m) ? ` ${TAG_ANTES_MOV}` : ""}`)}
      ${m.origem === "venda" ? linhasAjusteMov(m.emPartes?.ajuste || m.detalhes?.ajuste) : ""}
      ${m.repasse ? linha("Repasse", `nº ${m.repasse} (as duas partes são vinculadas)`) : ""}
      ${textoJuntoMov(m) ? linha("Recebimento conjunto", `<span data-junto>${finEsc(textoJuntoMov(m))}${m.recebidoJunto.total != null ? `, num pagamento só de ${moedaC(Math.round(Number(m.recebidoJunto.total) * 100))}` : ""}.</span>`) : ""}
    </div>
    ${blocoPartesMov(m)}
    ${blocoPagamento}
    ${secaoComprovantes(m, cancelado)}
    <div class="pilha gap-6"><span class="pequeno forte">Histórico</span><ul class="fin-historico">${historico}</ul></div>
    ${!podeMexer && !cancelado && motivoSistema ? `<p class="pequeno fraco">${motivoSistema}</p>` : ""}
    ${devolucaoPedido && !cancelado ? `<p class="pequeno fraco">Esta devolução faz parte do cancelamento do pedido #${finEsc(m.pedido ?? m.detalhes?.pedido ?? "")} e não pode ser cancelada aqui.</p>` : ""}
    ${podeMexer ? `
      <details class="fin-acao" ${m.origem === "manual" ? "" : "hidden"}>
        <summary>${icone("editar", "ic--sm")} Editar descrição ou categoria</summary>
        <div class="campo"><label for="finEdDesc">Descrição</label><input id="finEdDesc" class="input" maxlength="200" value="${finEsc(m.descricao)}"></div>
        <div class="campo"><label for="finEdCat">Categoria</label><select id="finEdCat" class="input">${opcoesCategorias(m.direcao, m.categoria)}</select></div>
        <p class="pequeno fraco">Para corrigir valor, forma ou caixa, cancele este lançamento e registre-o novamente.</p>
        <button class="btn btn--contorno btn--bloco" data-ok="editar">${icone("check", "ic--sm")} Salvar alterações</button>
      </details>
      <details class="fin-acao">
        <summary>${icone("lixo", "ic--sm")} Cancelar este lançamento${m.repasse ? " (cancela as duas partes do repasse)" : ""}</summary>
        <div class="filtros-forma">${["Lançado em duplicidade", "Valor incorreto", "Caixa incorreto", "Lançamento indevido"].map((t) => `<button class="chip-forma" data-motivo-fin="${t}">${t}</button>`).join("")}</div>
        <div class="campo"><label for="finMotivo">Motivo <span class="obrigatorio">*</span></label><input id="finMotivo" class="input" maxlength="200" placeholder="Informe o motivo do cancelamento"></div>
        <button class="btn btn--perigo btn--bloco" data-ok="cancelar">${icone("lixo", "ic--sm")} Cancelar lançamento</button>
      </details>` : ""}`,
  async (c, erro, acao) => {
    if (acao === "editar") {
      await Fomito.api("PUT", `/financeiro/movimentos/${m.id}`, { descricao: $("#finEdDesc", c).value, categoria: Number($("#finEdCat", c).value) });
      toast("Lançamento editado", "check");
    } else if (acao === "cancelar") {
      const motivo = $("#finMotivo", c).value.trim();
      if (!motivo) return erro("Informe o motivo do cancelamento.");
      await Fomito.api("POST", `/financeiro/movimentos/${m.id}/cancelar`, { motivo });
      toast(`Lançamento de ${moedaC(m.valor)} cancelado`, "check");
    } else if (acao === "anexar") {
      const anexos = comprovantesDa(c);
      if (anexos.carregando) return erro("Aguarde o carregamento da foto.");
      if (!anexos.lista.length) return erro("Selecione a foto ou o PDF do comprovante.");
      await Fomito.api("POST", `/financeiro/movimentos/${m.id}/anexos`, { anexos: anexos.lista });
      toast(anexos.lista.length > 1 ? "Comprovantes anexados" : "Comprovante anexado", "check");
      c.remove(); atualizarFin(); janelaDetalheMov(m.id);
      return false;
    } else if (acao === "tirar") {
      const motivo = $("#finMotivoAnexo", c).value.trim();
      if (!motivo) return erro("Informe o motivo da remoção do comprovante.");
      await Fomito.api("POST", `/financeiro/anexos/${$("#finQualAnexo", c).value}/remover`, { motivo });
      toast("Comprovante removido (mantido no histórico)", "check");
      c.remove(); atualizarFin(); janelaDetalheMov(m.id);
      return false;
    }
  }, { largura: 560 });
  if (blocoPagamento) ligarAcoesPagamentoMov(camada);
}

/* ==========================================================================
   4. COMPROVANTES (fase 4)
   Foto (diminuída no navegador, como as fotos do cardápio) ou PDF de até 5 MB.
   Vão junto do lançamento/repasse ou depois, pelo detalhe. Nada é apagado:
   o administrador "tira" com motivo e ele continua no histórico.
   ========================================================================== */
const MAX_ANEXOS = 5;
const urlAnexo = (a) => `/api/financeiro/anexos/${a.id}`;

/** Campo "Comprovante" das janelas (a lista escolhida fica guardada no próprio campo) */
function campoComprovante(obrigatorio = false, rotulo = "Comprovante") {
  return `<div class="campo" data-comprovante>
    <label>${rotulo} <span class="obrigatorio" data-comprovante-obrig ${obrigatorio ? "" : "hidden"}>*</span><span class="pequeno fraco" style="font-weight:500"> · foto da nota, do recibo ou PDF</span></label>
    <div class="fin-anexos" data-anexos-lista></div>
    <label class="btn btn--contorno btn--sm fin-anexo-add">${icone("fotos", "ic--sm")} Fotografar ou selecionar arquivo
      <input type="file" accept="image/*,application/pdf" multiple data-anexo-arquivo hidden></label>
  </div>`;
}
const marcarComprovanteObrigatorio = (c, sim) => { const s = $("[data-comprovante-obrig]", c); if (s) s.hidden = !sim; };
function comprovantesDa(c) {
  const campo = $("[data-comprovante]", c);
  return { lista: (campo?._lista || []).map(({ dados, nome }) => ({ dados, nome })), carregando: !!campo?._carregando };
}
function desenharAnexosEscolhidos(campo) {
  $("[data-anexos-lista]", campo).innerHTML = (campo._lista || []).map((a, i) => `
    <div class="fin-anexo">
      ${a.dados.startsWith("data:application/pdf") ? `<span class="fin-anexo__pdf">${icone("nota")}<small>PDF</small></span>` : `<img src="${a.dados}" alt="">`}
      <span class="fin-anexo__nome" title="${finEsc(a.nome)}">${finEsc(a.nome)}</span>
      <button type="button" class="btn-icone fin-anexo__tirar" data-anexo-tirar="${i}" aria-label="Remover arquivo">${icone("fechar", "ic--sm")}</button>
    </div>`).join("");
}
async function lerAnexosEscolhidos(input) {
  const campo = input.closest("[data-comprovante]");
  const arquivos = [...input.files];
  input.value = "";
  campo._lista ||= [];
  const erro = (t) => { const p = campo.closest(".fin-janela")?.querySelector("[data-erro-fin]"); if (p) { p.textContent = t; p.hidden = false; } else toast(t, "info"); };
  if (campo._lista.length + arquivos.length > MAX_ANEXOS) return erro(`Limite de ${MAX_ANEXOS} comprovantes por lançamento.`);
  campo._carregando = true;
  try {
    for (const f of arquivos) {
      if (f.type === "application/pdf") {
        if (f.size > 5 * 1024 * 1024) { erro(`${f.name}: o PDF excede o tamanho máximo de 5 MB.`); continue; }
        const dados = await new Promise((ok, falha) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => falha(new Error("Não foi possível ler o PDF.")); r.readAsDataURL(f); });
        campo._lista.push({ dados, nome: f.name });
      } else if (f.type.startsWith("image/")) {
        const dados = await Fomito.lerImagem(f, 1600);
        campo._lista.push({ dados, nome: f.name.replace(/\.[^.]+$/, "") + (dados.startsWith("data:image/png") ? ".png" : ".jpg") });
      } else erro(`${f.name}: formato não aceito. Envie uma foto ou um PDF.`);
    }
  } catch (err) { erro(err.message); } finally { campo._carregando = false; }
  desenharAnexosEscolhidos(campo);
}

/** Comprovantes no detalhe do movimento: ver, anexar mais e (administrador) tirar com motivo */
function secaoComprovantes(m, cancelado) {
  const ativos = m.anexos.filter((a) => a.status === "ativo");
  const tirados = m.anexos.filter((a) => a.status !== "ativo");
  const tile = (a) => `
    <a class="fin-anexo ${a.status !== "ativo" ? "fin-anexo--tirado" : ""}" href="${urlAnexo(a)}" target="_blank" rel="noopener" title="Abrir ${finEsc(a.nome)}">
      ${a.tipo === "application/pdf" ? `<span class="fin-anexo__pdf">${icone("nota")}<small>PDF</small></span>` : `<img src="${urlAnexo(a)}" alt="" loading="lazy">`}
      <span class="fin-anexo__nome">${finEsc(a.nome)}</span>
      <span class="fin-anexo__quem">${a.status !== "ativo" ? `Removido por ${finEsc(a.removido?.por || "-")}: ${finEsc(a.removido?.motivo || "")}` : `${finEsc(a.por || "-")} · ${horaFin(a.em)}`}</span>
    </a>`;
  return `
    <div class="pilha fin-comprovantes gap-8">
      <span class="pequeno forte">Comprovantes${m.repasse ? " <span class=\"fraco\" style=\"font-weight:500\">(as duas partes do repasse exibem os mesmos)</span>" : ""}</span>
      ${ativos.length ? `<div class="fin-anexos">${ativos.map(tile).join("")}</div>` : `<p class="pequeno fraco">Nenhum comprovante.</p>`}
      ${tirados.length ? `<details class="fin-tirados"><summary class="pequeno suave">${tirados.length} ${tirados.length === 1 ? "removido" : "removidos"} (mantidos no histórico)</summary><div class="fin-anexos">${tirados.map(tile).join("")}</div></details>` : ""}
      ${!cancelado && ativos.length < MAX_ANEXOS ? `
        <details class="fin-acao">
          <summary>${icone("clipe", "ic--sm")} Anexar comprovante</summary>
          ${campoComprovante(false, "Foto ou PDF")}
          <button class="btn btn--contorno btn--bloco" data-ok="anexar">${icone("check", "ic--sm")} Anexar comprovante</button>
        </details>` : ""}
      ${pode("financeiro.gerenciar") && ativos.length ? `
        <details class="fin-acao">
          <summary>${icone("lixo", "ic--sm")} Remover comprovante</summary>
          <div class="campo"><label for="finQualAnexo">Comprovante</label><select id="finQualAnexo" class="input">${ativos.map((a) => `<option value="${a.id}">${finEsc(a.nome)} · ${horaFin(a.em)}</option>`).join("")}</select></div>
          <div class="campo"><label for="finMotivoAnexo">Motivo <span class="obrigatorio">*</span></label><input id="finMotivoAnexo" class="input" maxlength="200" placeholder="Ex.: foto de outra nota fiscal"></div>
          <p class="pequeno fraco">O comprovante não é apagado: permanece no histórico, marcado como removido.</p>
          <button class="btn btn--perigo btn--bloco" data-ok="tirar">${icone("lixo", "ic--sm")} Remover comprovante</button>
        </details>` : ""}
    </div>`;
}

/** Cadastrar ou editar um caixa: o restaurante monta os caixas do jeito dele */
function janelaConta(id) {
  const k = id ? finConta(id) : null;
  const tipos = fin.contas.tipos;
  const tipo = k?.tipo || "dinheiro_fisico";
  const saldoTravado = k && k.outrosMovimentos;
  const comSessaoPadrao = (t) => t === "dinheiro_fisico" || t === "entregador";
  const recebePadrao = (t) => ({ dinheiro_fisico: ["dinheiro", "cartao", "pix"], entregador: ["dinheiro", "cartao", "pix"], conta_bancaria: ["pix"], carteira_digital: ["cartao"] }[t] || []);
  const recebe = k ? k.recebe || [] : recebePadrao(tipo);
  /* Etapa 5 · lote 7: "Formas que entram aqui" pelo cadastro (o cadastro manda); sem ele (atendente), o recebe de antes */
  const formasDoCadastro = (fin.formasCfg?.formas || []).filter((f) => f.tipo !== "convenio");
  const entraAqui = (f) => (k ? (f.caixas || []).includes(k.id) : recebe.includes(f.grupo) && f.ativa);
  /* Quem usa: a equipe (menos o administrador) e quem já estava marcado */
  const equipe = (sessao.usuarios() || []).filter((u) => u.perfil !== "admin").map((u) => u.nome);
  const usuarios = k?.usuarios || [];
  const nomes = [...new Set([...equipe, ...usuarios])];
  const marcado = (n) => usuarios.some((u) => u.toLowerCase() === n.toLowerCase());
  /* Para onde vão o cartão e o Pix no fechamento: um caixa que fica sempre aberto (ex.: a conta do banco) */
  const destinos = finContas().filter((x) => x.ativo && !x.controlaSessao && x.id !== k?.id && x.papel !== "historico");
  const camada = janelaFin(k ? `Editar ${finEsc(k.nome)}` : "Novo caixa", `
    <div class="form-grade">
      <div class="campo"><label for="ctNome">Nome <span class="obrigatorio">*</span></label><input id="ctNome" class="input" maxlength="60" value="${finEsc(k?.nome || "")}" placeholder="Ex.: Caixa do Leo, Maquininha 2"></div>
      <div class="campo"><label for="ctTipo">Tipo</label><select id="ctTipo" class="input">${Object.entries(tipos).map(([v, t]) => `<option value="${v}" ${v === tipo ? "selected" : ""}>${t}</option>`).join("")}</select></div>
    </div>
    ${!souAdmin() ? `<p class="pequeno fraco">As formas de pagamento que entram neste caixa são escolhidas pelo administrador.</p>` : formasDoCadastro.length ? `
    <div class="campo"><span class="rotulo-campo">Formas que entram aqui</span>
      <div class="linha fin-escolhas">${formasDoCadastro.map((f) => `<label class="fin-escolha"><input type="checkbox" data-forma-caixa="${finEsc(f.codigo)}" data-grupo-forma="${f.grupo}" ${entraAqui(f) ? "checked" : ""}><span>${finEsc(f.nome)}${f.ativa ? "" : " (desligada)"}</span></label>`).join("")}</div>
      <span class="pequeno fraco">Sem nenhuma marcada, o caixa apenas guarda valores (ex.: cofre).</span></div>` : `
    <div class="campo"><span class="rotulo-campo">Formas de pagamento recebidas</span>
      <div class="linha fin-escolhas">${Object.entries(RECEBE_FIN).map(([v, t]) => `<label class="fin-escolha"><input type="checkbox" data-recebe="${v}" ${recebe.includes(v) ? "checked" : ""}><span>${t}</span></label>`).join("")}</div>
      <span class="pequeno fraco">Ao receber um pagamento, a pessoa escolhe entre os caixas abertos que aceitam aquela forma. Sem nenhuma opção marcada, o caixa apenas guarda valores (ex.: cofre).</span></div>`}
    <div class="campo"><span class="rotulo-campo">Usuários do caixa</span>
      ${nomes.length ? `<div class="linha fin-escolhas">${nomes.map((n) => `<label class="fin-escolha"><input type="checkbox" data-usuario-caixa="${finEsc(n)}" ${marcado(n) ? "checked" : ""}><span>${finEsc(n)}</span></label>`).join("")}</div>` : `<p class="pequeno suave">Nenhum membro da equipe cadastrado (menu Equipe).</p>`}
      <span class="pequeno fraco">Quando o usuário marcado recebe um pagamento, este caixa já vem selecionado (é possível trocar). Sem usuários marcados, o caixa fica disponível para toda a equipe.</span></div>
    <div class="campo"><label for="ctDestino">Destino do cartão e do Pix no fechamento</label>
      <select id="ctDestino" class="input"><option value="">Manter neste caixa</option>${destinos.map((x) => `<option value="${x.id}" ${x.id === k?.destinoOutros ? "selected" : ""}>${finEsc(x.nome)}</option>`).join("")}</select>
      <span class="pequeno fraco">Somente para caixas com abertura e fechamento. Pode ser alterado no momento do fechamento.</span></div>
    ${saldoTravado ? `<p class="pequeno suave">Saldo inicial: <b class="num">${moedaC(k.saldoInicial)}</b>${k.dataSaldoInicial ? ` em ${dataInteira(k.dataSaldoInicial)}` : ""}. Não pode mais ser alterado, pois o caixa já possui movimentos. Para corrigir, registre um lançamento.</p>` : `
    <div class="form-grade">
      <div class="campo"><label for="ctSaldo">Saldo inicial</label><div class="campo-moeda"><span>R$</span><input id="ctSaldo" class="input" inputmode="decimal" placeholder="0,00" value="${k?.saldoInicial ? (k.saldoInicial < 0 ? "-" : "") + campoCentavos(k.saldoInicial) : ""}"></div><span class="pequeno fraco">Valor existente no dia em que o caixa começou a ser usado.</span></div>
      <div class="campo"><label for="ctData">Data do saldo inicial</label><input id="ctData" type="date" class="input" value="${k?.dataSaldoInicial || diaHoje()}" max="${diaHoje()}"></div>
    </div>`}
    <div class="pilha gap-10">
      <label class="config-pag check-linha"><span>Controlar abertura e fechamento (contagem do dinheiro na abertura e no fechamento)</span><input type="checkbox" id="ctSessao" ${(k ? k.controlaSessao : comSessaoPadrao(tipo)) ? "checked" : ""}></label>
      <label class="config-pag check-linha"><span>Permitir saldo negativo</span><input type="checkbox" id="ctNegativo" ${k?.permiteNegativo ? "checked" : ""}></label>
      <label class="config-pag check-linha"><span>Permitir que o atendente veja e use este caixa</span><input type="checkbox" id="ctAtendente" ${(k ? k.atendente : true) ? "checked" : ""}></label>
      <label class="config-pag check-linha"><span>Exigir foto do comprovante nas saídas (despesas e repasses que saem deste caixa)</span><input type="checkbox" id="ctComprovante" ${k?.exigeComprovante ? "checked" : ""}></label>
      ${k && k.papel !== "historico" ? `<div class="config-pag"><span class="pilha" style="gap:1px"><span>Caixa ativo</span><span class="pequeno fraco">Caixa desativado não aparece para abrir, receber nem lançar; o histórico continua.</span></span><label class="interruptor" title="Caixa ativo"><input type="checkbox" id="ctAtivo" aria-label="Caixa ativo" ${k.ativo ? "checked" : ""}><span></span></label></div>` : ""}
    </div>
    <div class="form-grade">
      <div class="campo"><label for="ctResp">Responsável</label><input id="ctResp" class="input" maxlength="60" value="${finEsc(k?.responsavel || "")}"></div>
      <div class="campo"><label for="ctObs">Observação</label><input id="ctObs" class="input" maxlength="300" value="${finEsc(k?.obs || "")}"></div>
    </div>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} ${k ? "Salvar caixa" : "Criar caixa"}</button>
    ${k && k.ativo ? `<button class="btn btn--perigo-texto btn--bloco" data-ok="excluir">${icone("lixo", "ic--sm")} Excluir caixa</button>
      <p class="pequeno fraco centro">O caixa precisa estar fechado e com saldo zero. Se já tiver movimentos, ele será desativado: deixa de aparecer nas opções, mas o extrato e os fechamentos são mantidos.</p>` : ""}`,
  async (c, erro, acao) => {
    if (acao === "excluir") {
      if (!(await Fomito.confirmar(`Excluir ${k.nome}?`, k.temMovimento ? "Este caixa já possui movimentos e será desativado. O histórico será mantido." : "Este caixa não possui movimentos e será excluído definitivamente.", k.temMovimento ? "Desativar" : "Excluir"))) return false;
      const r = await Fomito.api("POST", `/financeiro/contas/${k.id}/excluir`, {});
      toast(r.apagado ? `${r.nome} excluído` : `${r.nome} desativado`, "check");
      return;
    }
    const nome = $("#ctNome", c).value.trim();
    if (!nome) return erro("Informe o nome do caixa.");
    const corpo = {
      nome, tipo: $("#ctTipo", c).value, controlaSessao: $("#ctSessao", c).checked, permiteNegativo: $("#ctNegativo", c).checked,
      atendente: $("#ctAtendente", c).checked, exigeComprovante: $("#ctComprovante", c).checked, responsavel: $("#ctResp", c).value, obs: $("#ctObs", c).value,
      /* Lote 10c (a confirmar com o dono): as formas do caixa, só o administrador (o servidor recusa o campo dos outros) */
      ...(souAdmin() ? { recebe: $$("[data-recebe]", c).filter((x) => x.checked).map((x) => x.dataset.recebe) } : {}),
      ...($("[data-forma-caixa]", c) ? { formas: $$("[data-forma-caixa]", c).filter((x) => x.checked).map((x) => x.dataset.formaCaixa) } : {}),
      usuarios: $$("[data-usuario-caixa]", c).filter((x) => x.checked).map((x) => x.dataset.usuarioCaixa),
      destinoOutros: $("#ctSessao", c).checked ? Number($("#ctDestino", c).value) || null : null,
    };
    /* Interruptor "Caixa ativo": vai só quando muda. Desligar pede confirmação; as regras (saldo zero, fechado e
       pelo menos um caixa que abre e fecha) são do servidor, e a recusa aparece aqui na janela. */
    const ativo = $("#ctAtivo", c) ? $("#ctAtivo", c).checked : k?.ativo;
    if (k && ativo !== k.ativo) corpo.ativo = ativo;
    if (corpo.ativo === false && !(await Fomito.confirmar(`Desativar ${finEsc(k.nome)}?`, "O caixa deixa de aparecer para abrir, receber pagamentos e lançar movimentações. O extrato, os fechamentos e os relatórios continuam disponíveis. É possível ativá-lo novamente a qualquer momento.", "Desativar"))) return false;
    if ($("#ctSaldo", c)) {
      const t = $("#ctSaldo", c).value.trim();
      const v = t ? lerCentavos(t) : 0;
      if (!Number.isFinite(v)) return erro("Saldo inicial inválido.");
      corpo.saldoInicial = v;
      corpo.dataSaldoInicial = $("#ctData", c).value || diaHoje();
    }
    try {
      await Fomito.api(k ? "PUT" : "POST", k ? `/financeiro/contas/${k.id}` : "/financeiro/contas", corpo);
    } catch (err) {
      if (corpo.ativo !== false || err.status !== 409 || !/ainda tem saldo/.test(err.message)) throw err;
      /* Desativar com saldo: diz como zerar. Caixa que fica sempre aberto: o botão abre a Nova movimentação no Repasse,
         com este caixa já escolhido. Caixa que abre e fecha: o dinheiro sai no fechamento ("Repasse agora"). */
      const p = $("[data-erro-fin]", c);
      p.innerHTML = `${finEsc(err.message)}${k.controlaSessao
        ? ` ${k.sessaoAberta ? "Para zerar o saldo, feche o caixa usando “Repasse agora” para levar o dinheiro a outro caixa." : "Para zerar o saldo, abra o caixa e, no fechamento, use “Repasse agora” para levar o dinheiro a outro caixa."}`
        : `<span style="display:block;margin-top:8px"><button type="button" class="btn btn--contorno btn--sm" data-repasse-saldo>${icone("seta", "ic--sm")} Fazer repasse</button></span>`}`;
      p.hidden = false;
      return false;
    }
    toast(!k ? `Caixa ${nome} criado` : corpo.ativo === false ? `${nome} desativado` : corpo.ativo === true ? `${nome} ativado` : "Caixa salvo", "check");
  }, {
    largura: 600,
    /* Caixa novo: trocar o tipo muda o padrão do "abre e fecha" e do que recebe */
    aoMudar: (c, e) => {
      if (k || e.target.id !== "ctTipo") return;
      $("#ctSessao", c).checked = comSessaoPadrao(e.target.value);
      const r = recebePadrao(e.target.value);
      $$("[data-recebe]", c).forEach((x) => { x.checked = r.includes(x.dataset.recebe); });
      $$("[data-forma-caixa]", c).forEach((x) => { x.checked = r.includes(x.dataset.grupoForma); });
    },
  });
  /* "Fazer repasse" (desativar com saldo): fecha esta janela e abre o Repasse com este caixa já escolhido
     (saldo positivo: sai dele; negativo: entra nele). Depois do repasse, é só voltar e desativar. */
  camada.addEventListener("click", (e) => {
    if (!e.target.closest("[data-repasse-saldo]")) return;
    camada.remove();
    janelaNovaMov("repasse", { ...(k.saldo < 0 ? { para: k.id } : { de: k.id }), motivo: `Zerar o saldo antes de desativar ${k.nome}` });
  });
}

/** Cadastrar ou editar uma categoria */
function janelaCategoriaFin(id, direcaoNova) {
  const k = id ? finCategoria(id) : null;
  if (k?.travada) return toast("Esta categoria é do sistema e não pode ser editada.", "info");
  const direcao = k?.direcao || direcaoNova;
  const grupos = [...new Set((fin.categorias || []).filter((x) => x.direcao === direcao).map((x) => x.grupo))];
  janelaFin(k ? "Editar categoria" : `Nova categoria de ${direcao === "entrada" ? "entrada" : "saída"}`, `
    <div class="campo"><label for="catNome">Nome <span class="obrigatorio">*</span></label><input id="catNome" class="input" maxlength="60" value="${finEsc(k?.nome || "")}"></div>
    <div class="campo"><label for="catGrupo">Grupo <span class="obrigatorio">*</span></label><input id="catGrupo" class="input" maxlength="40" list="catGrupos" value="${finEsc(k?.grupo || grupos[0] || "")}"><datalist id="catGrupos">${grupos.map((g) => `<option value="${finEsc(g)}">`).join("")}</datalist><span class="pequeno fraco">Selecione um grupo da lista ou informe um novo.</span></div>
    ${k ? `<label class="config-pag check-linha"><span>Ativa${k.codigo ? " (usada automaticamente pelo sistema: não pode ser desativada)" : ""}</span><input type="checkbox" id="catAtiva" ${k.ativo ? "checked" : ""} ${k.codigo ? "disabled" : ""}></label>` : ""}
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} Salvar categoria</button>`,
  async (c, erro) => {
    const corpo = { nome: $("#catNome", c).value, grupo: $("#catGrupo", c).value, direcao };
    if (!corpo.nome.trim()) return erro("Informe o nome da categoria.");
    if ($("#catAtiva", c)) corpo.ativo = $("#catAtiva", c).checked;
    await Fomito.api(k ? "PUT" : "POST", k ? `/financeiro/categorias/${k.id}` : "/financeiro/categorias", corpo);
    toast("Categoria salva", "check");
  });
}

/* ==========================================================================
   5. CLIQUES
   ========================================================================== */
/* Busca esperando o fim da digitação (ver o ouvinte "input" abaixo) */
let esperaBuscaMov = null;

/* manter: a lista atual fica na tela enquanto a nova carrega (busca: sem piscar "Carregando…" a cada letra).
   Qualquer outra mudança de filtro cancela a busca que ainda estava esperando. */
const mudarFiltroMov = (mudanca, { manter = false } = {}) => {
  if (!("busca" in mudanca)) clearTimeout(esperaBuscaMov);
  Object.assign(filtroMov(), mudanca);
  lembrarFiltroMov();
  if (!manter) { fin.extrato = null; desenharMovimentacoes(); }
  carregarExtrato().then(desenharMovimentacoes);
};

document.addEventListener("toggle", (e) => {
  if (e.target.matches?.(".fin-multi")) fin.multiAberto = e.target.open;
}, true);
/* "Mais filtros": guarda só a escolha da pessoa (o clique no título). O evento "toggle" também dispara quando a tela é
   desenhada já aberta, e gravar por ele deixava o painel travado aberto. O do Histórico de fechamentos fica à parte. */
document.addEventListener("click", (e) => {
  const titulo = e.target.closest?.(".fin-mais:not(.fech-mais) > summary");
  if (titulo) fin.maisAberto = !titulo.parentElement.open;
});

/* Busca: procura no servidor um instante depois que a pessoa para de digitar.
   Lê o campo na hora de procurar (não o texto de quando digitou): se a tela mudou no meio, vale o que está nela. */
document.addEventListener("input", (e) => {
  if (!e.target.matches?.("[data-busca-mov]")) return;
  clearTimeout(esperaBuscaMov);
  esperaBuscaMov = setTimeout(() => {
    const campo = $('[data-secao="movimentacoes"].secao [data-busca-mov]');
    if (!campo) return;
    const texto = campo.value.trim().slice(0, 60);
    if (texto !== (filtroMov().busca || "")) mudarFiltroMov({ busca: texto }, { manter: true });
  }, 350);
});

document.addEventListener("click", (e) => {
  const alvo = (sel) => e.target.closest(sel);
  /* Janelas (ficam fora das seções) */
  const tirar = alvo("[data-anexo-tirar]");
  if (tirar) { const campo = tirar.closest("[data-comprovante]"); campo._lista.splice(Number(tirar.dataset.anexoTirar), 1); return desenharAnexosEscolhidos(campo); }
  /* Lista de caixas do filtro: fecha ao clicar fora dela */
  if (fin.multiAberto && !alvo(".fin-multi")) { fin.multiAberto = false; $$(".fin-multi[open]").forEach((d) => d.removeAttribute("open")); }

  /* Pago em partes (17/12): "Ver" no detalhe abre o detalhe da outra parte */
  const outraParte = alvo("[data-ver-parte]");
  if (outraParte) { outraParte.closest(".sobreposicao")?.remove(); return janelaDetalheMov(outraParte.dataset.verParte); }
  const motivo = alvo("[data-motivo-fin]");
  if (motivo) { const campo = motivo.closest(".fin-janela")?.querySelector("#finMotivo"); if (campo) campo.value = motivo.dataset.motivoFin; return; }
  if (!alvo('[data-secao="movimentacoes"].secao, [data-secao="configuracoes"].secao')) return;
  const periodo = alvo("[data-periodo-mov]");
  if (periodo) {
    const p = periodo.dataset.periodoMov;
    return mudarFiltroMov(p === "personalizado" ? { periodo: p, de: filtroMov().de || diaHoje(), ate: filtroMov().ate || diaHoje() } : { periodo: p });
  }
  const direcao = alvo("[data-direcao-mov]");
  if (direcao) return mudarFiltroMov({ direcao: direcao.dataset.direcaoMov });
  if (alvo("[data-limpar-mov]")) return mudarFiltroMov({ ...FILTRO_MOV_PADRAO });
  if (alvo("[data-nova-mov]")) return janelaNovaMov();
  const ver = alvo("[data-ver-mov]");
  if (ver) return janelaDetalheMov(ver.dataset.verMov);
  /* Configurações › Caixas: o cadastro dos caixas e das categorias (as janelas de sempre) */
  if (alvo("[data-nova-conta]")) return janelaConta(null);
  const editar = alvo("[data-editar-conta]");
  if (editar) return janelaConta(Number(editar.dataset.editarConta));
  const novaCat = alvo("[data-nova-categoria]");
  if (novaCat) return janelaCategoriaFin(null, novaCat.dataset.novaCategoria);
  const editarCat = alvo("[data-editar-categoria]");
  if (editarCat) return janelaCategoriaFin(Number(editarCat.dataset.editarCategoria));
});

document.addEventListener("change", (e) => {
  if (e.target.matches?.("[data-anexo-arquivo]")) return lerAnexosEscolhidos(e.target);
  if (!e.target.closest?.('[data-secao="movimentacoes"].secao')) return;
  const caixa = e.target.dataset.caixaMov;
  if (caixa !== undefined) {
    /* Todos = limpa; senão liga/desliga aquele caixa (sem nenhum = todos). Trocar os caixas limpa a sessão. */
    const ids = new Set(caixasDoFiltro());
    if (!caixa) ids.clear(); else if (e.target.checked) ids.add(Number(caixa)); else ids.delete(Number(caixa));
    fin.multiAberto = true;
    return mudarFiltroMov({ caixas: [...ids].join(","), sessao: "" });
  }
  if (e.target.matches("[data-tipo-mov]")) {
    const v = e.target.value;
    return mudarFiltroMov(v.startsWith("marca:") ? { origem: "", marca: v.slice(6) } : { origem: v, marca: "" });
  }
  const campo = e.target.dataset.filtroMov;
  if (campo) return mudarFiltroMov({ [campo]: e.target.value });
  const check = e.target.dataset.checkMov;
  if (check) mudarFiltroMov({ [check]: e.target.checked });
});
