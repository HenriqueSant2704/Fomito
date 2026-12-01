/* ==========================================================================
   FOMITO · PAINEL › CAIXA
   --------------------------------------------------------------------------
   Carregado antes do painel.js. Usa compartilhado/js/caixa.js.
     1. Tela do caixa (aberto ou fechado) e a subpágina Fechamentos
     2. Janelas: abrir caixa, levar ao cofre / trazer troco, venda rápida, corrigir, fechar caixa
     3. Cliques

   Fase 2 do caixa novo: o DINHEIRO (abriu com, entrou, saiu, deveria ter, bolsas) vem do caixa
   novo (Fomito.estado.caixa.novo, em centavos). O caixa do dia de antes continua como o turno e
   o registro das vendas (Pagamentos do dia, correções, página do dia).

   De onde vêm as entradas:
     • conta da mesa fechada pelo garçom (com recebido e troco)
     • entrega finalizada pelo motoboy (com recebido e troco)
     • venda rápida no balcão (bala, chiclete, refri): à parte dos lanches

   Correções: se o garçom ou o motoboy lançou errado (ex.: cartão, mas foi
   Pix), o responsável corrige aqui. Fica registrado quem lançou, quem
   corrigiu, quando, o motivo e o antes/depois. Nada é apagado.
   ========================================================================== */

let filtroCaixa = "todas";
let diaCaixa = null; // fechamento anterior aberto na página do dia: { id, dados, erro }
let filtroDia = "todos";
const formatoDinheiro = (texto) => parseFloat(String(texto).replace(/\./g, "").replace(",", ".")) || 0;
const horaCaixa = (ts) => new Date(ts).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
/* Quantas entregas (motoboy) ou mesas (garçom; mesa dividida conta uma vez) */
const qtdBolsa = (tipo, b) => (tipo === "garcom" ? (b.mesas ?? b.qtd) : b.qtd);

const dataCaixa = (ts) => new Date(ts).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
/* Caixa que juntou mais de um dia (ajuste 61): "2 dias juntos" */
const tagDiasJuntos = (cx) => (cx?.dias?.length > 1 ? `<span class="tag tag--roxo" title="Caixa de um dia anterior juntado com o seguinte e fechado de uma vez">${cx.dias.length} dias juntos</span>` : "");
const diasDoCaixa = (cx) => (cx?.dias || []).map((d) => { const [, m, dd] = d.split("-"); return `${dd}/${m}`; }).join(" e ");

/* "Faltou R$ 4,00" → "faltou R$ 4,00" (só a primeira letra: o "R$" continua maiúsculo) */
const minusculaInicial = (t) => t.charAt(0).toLowerCase() + t.slice(1);

/* Etiqueta da diferença entre o contado e o esperado */
function tagDiferenca(contado, esperado) {
  const d = Math.round((contado - esperado) * 100) / 100;
  if (Math.abs(d) < 0.005) return `<span class="tag tag--verde">Bateu</span>`;
  return d < 0 ? `<span class="tag tag--vermelho">Faltou ${moeda(-d)}</span>` : `<span class="tag tag--amarelo">Sobrou ${moeda(d)}</span>`;
}

/* O que mudou numa correção, em frases curtas: "Forma: Crédito → Pix" */
function mudancas(c) {
  const curtas = { dinheiro: "Dinheiro", pix: "Pix", credito: "Crédito", debito: "Débito" };
  const valor = (v) => (v == null ? "-" : moeda(v));
  const linhas = [];
  if (c.antes.forma !== c.depois.forma) linhas.push(`Forma: <s>${curtas[c.antes.forma] || "-"}</s> → <b>${curtas[c.depois.forma] || "-"}</b>`);
  if (c.antes.valor !== c.depois.valor) linhas.push(`Valor: <s>${valor(c.antes.valor)}</s> → <b>${valor(c.depois.valor)}</b>`);
  if (c.antes.recebido !== c.depois.recebido) linhas.push(`Cliente deu: <s>${valor(c.antes.recebido)}</s> → <b>${valor(c.depois.recebido)}</b>`);
  if (c.antes.troco !== c.depois.troco) linhas.push(`Troco: <s>${valor(c.antes.troco)}</s> → <b>${valor(c.depois.troco)}</b>`);
  if (c.antes.ref !== c.depois.ref) linhas.push(`Descrição: <s>${c.antes.ref}</s> → <b>${c.depois.ref}</b>`);
  return linhas;
}
const resumoCorrecao = (c) => `Corrigido por ${c.por} às ${horaCaixa(c.em)}: ${mudancas(c).join(" · ").replace(/<[^>]+>/g, "")}`;

/* ---------- 1. TELA DO CAIXA ---------- */
function renderCaixa() {
  const { aberto, fechamentos } = Fomito.caixa.estado();
  $('[data-secao="caixa"].secao').innerHTML = aberto ? caixaAberto(aberto) : caixaFechado();
}

/* ---------- 1a. FECHAMENTOS (subpágina do menu Caixa) ----------
   A lista dos caixas já fechados; tocar num dia abre a página dele (1b). */
function renderFechamentos() {
  const secao = $('[data-secao="fechamentos"].secao');
  if (diaCaixa) { secao.innerHTML = paginaDia(); return; }
  /* Fase 3: o dinheiro de cada dia vem das sessões da gaveta no caixa novo (fechamentos.js) */
  if (fech.sessoes === null) carregarFechamentos();
  const { fechamentos } = Fomito.caixa.estado();
  secao.innerHTML = `
    ${cartaoTravas()}
    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>Fechamentos anteriores</h3><span class="pequeno suave">Quanto abriu, quanto vendeu e se bateu. Toque num dia para ver tudo dele${ehAdmin ? " e revisar a diferença" : ""}.</span></div></div>
      ${fech.erro ? `<p class="form-erro">${escDia(fech.erro)}</p>` : ""}
      <div class="tabela-rolagem">
        <table class="tabela tabela--fechamentos">
          <thead><tr><th>Dia</th><th class="dir">Total de vendas<br><span class="fraco">todas as formas</span></th><th>Dinheiro na gaveta</th><th>Maquininha do caixa</th><th class="dir">Pix<br><span class="fraco">só registro</span></th><th>Fechado por</th><th></th></tr></thead>
          <tbody>
            ${fechamentos.map((f) => {
              const sg = sessaoDoTurno(f.id);
              return `
              <tr class="linha-clicavel fechamento-linha" data-ver-dia="${f.id}" title="Ver tudo deste dia">
                <td><span class="forte" style="text-transform:capitalize">${dataCaixa(f.abertoEm)}</span>${f.dias?.length > 1 ? `<br>${tagDiasJuntos(f)}` : ""}<br><span class="num pequeno suave">${horaCaixa(f.abertoEm)} – ${new Date(f.fechadoEm).toDateString() !== new Date(f.abertoEm).toDateString() ? `${dataCaixa(f.fechadoEm)} ` : ""}${horaCaixa(f.fechadoEm)}</span>${sg?.mesTravado ? `<br>${tagTravado(sg)}` : ""}</td>
                <td class="dir num forte">${moeda(f.vendas)}${f.rapidas?.qtd ? `<br><span class="pequeno fraco" style="font-weight:400">+ vendas rápidas ${moeda(f.rapidas.total)}</span>` : ""}</td>
                <td>${sg ? colunaGavetaFech(sg) : linhaConferida(f.esperado, f.contado, "na gaveta")}</td>
                <td>${f.cartao ? linhaConferida(f.cartao.esperado.credito + f.cartao.esperado.debito, f.cartao.contado.credito + f.cartao.contado.debito, "no extrato") : `<span class="pequeno fraco">Não conferida</span>`}</td>
                <td class="dir num suave">${moeda(f.pix ?? f.porForma?.pix ?? 0)}</td>
                <td class="suave">${f.fechadoPor || f.por}${f.correcoes ? `<br><span class="tag tag--amarelo">${f.correcoes} ${f.correcoes > 1 ? "correções" : "correção"}</span>` : ""}${f.obs ? `<div class="pequeno fraco">“${escDia(f.obs)}”</div>` : ""}</td>
                <td class="dir"><span class="ver-dia">Ver o dia ${icone("seta", "ic--sm")}</span></td>
              </tr>`;
            }).join("") || `<tr><td colspan="7" class="suave" style="text-align:center;padding:24px">Nenhum fechamento ainda.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>`;
}

/* Redesenha a subpágina do caixa que estiver aberta (Caixa do dia ou Fechamentos) */
function renderTelasCaixa() {
  if (!$('[data-secao="caixa"].secao').hidden) renderCaixa();
  if (!$('[data-secao="fechamentos"].secao').hidden) renderFechamentos();
}

/* "Deveria ter R$ 220,65 · Contado R$ 220,65 [Bateu]" numa célula */
function linhaConferida(esperado, contado, onde) {
  return `<div class="conferida"><span class="pequeno"><span class="fraco">Deveria ter</span> <b class="num">${moeda(esperado)}</b></span><span class="pequeno"><span class="fraco">Contado ${onde}</span> <b class="num">${moeda(contado)}</b></span>${tagDiferenca(contado, esperado)}</div>`;
}

/* Iniciais para o círculo do nome: "João Pereira" → "JP" */
const iniciaisCaixa = (nome) => String(nome || "?").split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join("");
const escAttr = (t) => String(t).replace(/"/g, "&quot;");
const ICONE_FORMA = { dinheiro: "dinheiro", pix: "pix", credito: "cartao", debito: "cartao", convenio: "conta" };
const CURTAS = { dinheiro: "Dinheiro", pix: "Pix", credito: "Crédito", debito: "Débito", convenio: "Convênio" };

/* ---------- Bolsas: motoboys e garçons ----------
   Cada um com o seu dinheiro (troco + o que recebeu) e a sua maquininha, separados da gaveta.
   O garçom só tem bolsa se a loja quiser: sem bolsa, as mesas dele entram no caixa. */
const TIPO_BOLSA = {
  motoboy: { titulo: "Bolsas dos motoboys", perfil: "motoboy", icone: "entrega", texto: "O troco, o dinheiro e a maquininha das entregas ficam com cada motoboy, separados da gaveta.", unidade: ["entrega", "entregas"] },
  garcom: { titulo: "Bolsas dos garçons", perfil: "garcom", icone: "mesa", texto: "Garçom com pochete e maquininha própria: as mesas que ele fecha ficam na bolsa dele. Sem bolsa, entram no caixa.", unidade: ["mesa", "mesas"] },
};
const doTipo = (r, tipo) => (tipo === "garcom" ? r.bolsasGarcons : r.bolsas) || {};
const chaveBolsa = (tipo, nome) => escAttr(`${tipo}|${nome}`);

/* Diferença entre o contado e o esperado, na hora em que digita */
function blocoDiferenca(contado, esperado, vazio) {
  if (contado == null) return `<div class="troco-painel">${icone("info", "ic--sm")} ${vazio}</div>`;
  const d = Math.round((contado - esperado) * 100) / 100;
  return Math.abs(d) < 0.005
    ? `<div class="diferenca diferenca--ok"><span>Bateu certinho</span><strong>${moeda(0)}</strong></div>`
    : `<div class="diferenca ${d < 0 ? "diferenca--falta" : "diferenca--sobra"}"><span>${d < 0 ? "Está faltando" : "Está sobrando"}</span><strong>${moeda(Math.abs(d))}</strong></div>`;
}
const valorCampo = (el) => (el && el.value.trim() !== "" ? formatoDinheiro(el.value) : null);

/* Bloco "Maquininha": crédito e débito do extrato, comparados com o que o sistema registrou */
const blocoMaquininha = (esp, prefixo, titulo) => `
  <div class="conferir-bloco">
    <div class="entre"><span class="conferir-bloco__titulo">${icone("cartao", "ic--sm")} ${titulo}</span><span class="pequeno suave">deveria ter ${moeda(esp.credito + esp.debito)}</span></div>
    <div class="duas-entradas">
      <div class="campo"><label for="${prefixo}Credito">Crédito no extrato <span class="fraco">(deveria ${moeda(esp.credito)})</span></label><div class="campo-moeda"><span>R$</span><input id="${prefixo}Credito" class="input" inputmode="decimal" placeholder="0,00"></div></div>
      <div class="campo"><label for="${prefixo}Debito">Débito no extrato <span class="fraco">(deveria ${moeda(esp.debito)})</span></label><div class="campo-moeda"><span>R$</span><input id="${prefixo}Debito" class="input" inputmode="decimal" placeholder="0,00"></div></div>
    </div>
    <div id="${prefixo}DifCartao"></div>
  </div>`;
function diferencaMaquininha(c, esp, prefixo) {
  const cr = valorCampo($(`#${prefixo}Credito`, c)), db = valorCampo($(`#${prefixo}Debito`, c));
  if (cr == null && db == null) return blocoDiferenca(null, 0, "Tire o extrato da maquininha e digite o crédito e o débito.");
  return blocoDiferenca((cr || 0) + (db || 0), esp.credito + esp.debito);
}

/* ---------- Movimentações agrupadas ----------
   Os pagamentos da mesma comanda (conta dividida) ou do mesmo pedido viram um só cartão,
   que abre para mostrar cada pagamento. Tirar e colocar dinheiro ficam sozinhos. */
const TIPOS_MOV = {
  comanda: { nome: "Mesa", icone: "mesa", cor: "roxo" },
  entrega: { nome: "Entrega", icone: "entrega", cor: "laranja" },
  balcao: { nome: "Balcão", icone: "loja", cor: "azul" },
  sangria: { nome: "Tirado da gaveta", icone: "menos", cor: "vermelho" },
  suprimento: { nome: "Colocado na gaveta", icone: "mais", cor: "verde" },
  convenio: { nome: "Convênio recebido", icone: "conta", cor: "verde" },
  rapida: { nome: "Venda rápida", icone: "doces", cor: "ciano" },
};
let filtroForma = "todas";
const abertosCaixa = new Set(); // cartões de movimentação abertos (continuam abertos ao atualizar a tela)

function gruposMovimentos(movimentos, cx = Fomito.caixa.aberto() || { garcons: {} }) {
  const grupos = [];
  const porChave = {};
  movimentos.forEach((m) => {
    const numComanda = m.tipo === "comanda" ? (m.comanda || Number(/comanda #(\d+)/.exec(m.ref || "")?.[1]) || null) : null;
    const chave = numComanda ? `c${numComanda}` : m.tipo === "entrega" && m.pedido ? `e${m.pedido}` : m.id;
    let g = porChave[chave];
    if (!g) { g = porChave[chave] = { chave, tipo: m.tipo, comanda: numComanda, movs: [], hora: m.hora }; grupos.push(g); }
    g.movs.push(m);
    g.hora = Math.max(g.hora, m.hora);
  });
  grupos.forEach((g) => {
    g.desfeita = g.movs.every((m) => m.desfeita);
    g.total = g.movs.reduce((s, m) => s + (m.desfeita ? 0 : m.valor), 0);
    g.corrigido = g.movs.some((m) => m.correcoes?.length);
    g.ajuste = g.movs.find((m) => m.ajuste?.diferenca && !m.desfeita)?.ajuste || null; // desconto ou valor a mais (item 20)
    g.formas = [...new Set(g.movs.map((m) => m.forma))];
    /* O que esse cartão mudou na gaveta do balcão */
    g.gaveta = g.movs.reduce((s, m) => s + (m.desfeita ? 0 : m.tipo === "sangria" ? -m.valor : m.tipo === "suprimento" ? m.valor : m.forma === "dinheiro" && !Fomito.contasCaixa.destino(cx, m) ? m.valor : 0), 0);
    g.bolsa = Fomito.contasCaixa.destino(cx, g.movs[0]); // entrega → motoboy; mesa de garçom com bolsa → garçom
  });
  return grupos.sort((a, b) => b.hora - a.hora);
}

/* Resumo das correções de um cartão: "Divisão refeita: 3 → 4 pessoas" ou "Corrigido por…" */
function avisoCorrecao(g) {
  const lotes = {};
  g.movs.forEach((m) => (m.correcoes || []).forEach((c) => { (lotes[`${c.em}|${c.motivo}`] ||= { ...c, qtd: 0, novos: 0 }).qtd++; if (c.antes.forma == null && c.antes.valor == null) lotes[`${c.em}|${c.motivo}`].novos++; }));
  const lista = Object.values(lotes).sort((a, b) => a.em - b.em);
  if (!lista.length) return "";
  return lista.map((l) => {
    const redivisao = g.tipo === "comanda" && (l.qtd > 1 || l.novos);
    return `<div class="mov__aviso">${icone("editar", "ic--sm")}<span><b>${redivisao ? `Divisão refeita${l.novos ? ` (+${l.novos} pessoa${l.novos > 1 ? "s" : ""})` : ""}` : "Pagamento corrigido"}</b> por ${l.por} às ${horaCaixa(l.em)}<br><span class="fraco">“${l.motivo}”</span></span></div>`;
  }).join("");
}

/* Desconto ou valor a mais no recebimento (item 20): quanto era, quanto foi cobrado e o motivo */
function avisoAjuste(g) {
  const a = g.ajuste;
  if (!a) return "";
  const m = g.movs.find((x) => x.ajuste) || g.movs[0];
  const convenio = m.tipo === "convenio";
  const cobrado = a.total + a.diferenca;
  return `<div class="mov__aviso mov__aviso--${a.diferenca < 0 ? "desconto" : "amais"}">${icone("editar", "ic--sm")}<span><b>${Fomito.ajusteValor.rotulo(a.diferenca)}</b> ${convenio ? `· devia ${moeda(a.total)}, pagou ${moeda(cobrado)} e quitou` : `· ${g.tipo === "comanda" ? "conta" : "pedido"} ${moeda(a.total)}, cobrado ${moeda(cobrado)}`} · por ${escDia(m.por)} às ${horaCaixa(m.hora)}<br><span class="fraco">“${escDia(a.motivo)}”</span></span></div>`;
}

/* Lista de todos os descontos e valores a mais de um caixa (aberto ou de um dia anterior) */
const movsComAjuste = (cx) => (cx?.movimentos || []).filter((m) => m.ajuste?.diferenca && !m.desfeita).sort((a, b) => a.hora - b.hora);
function linhaAjuste(m) {
  const a = m.ajuste;
  const [titulo, detalhe] = String(m.ref || "").split(" · ");
  const cobrado = a.total + a.diferenca;
  const base = m.tipo === "convenio" ? `Devia ${moeda(a.total)} · pagou ${moeda(cobrado)}` : `${m.tipo === "comanda" ? "Conta" : "Pedido"} ${moeda(a.total)} · cobrado ${moeda(cobrado)}`;
  return `
    <div class="ajuste-linha">
      <span class="pilha" style="gap:1px;min-width:0">
        <span><b>${escDia(titulo)}</b>${detalhe ? ` <span class="fraco">${escDia(detalhe)}</span>` : ""}</span>
        <span class="pequeno">${base} · ${CURTAS[m.forma] || m.forma} · ${escDia(m.por)} às ${horaCaixa(m.hora)}</span>
        <span class="pequeno fraco">“${escDia(a.motivo)}”</span>
      </span>
      <strong class="num ${a.diferenca < 0 ? "texto-desconto" : "texto-amais"}">${a.diferenca < 0 ? "−" : "+"} ${moeda(Math.abs(a.diferenca))}</strong>
    </div>`;
}
const totaisAjuste = (lista) => ({
  descontos: lista.filter((m) => m.ajuste.diferenca < 0).reduce((s, m) => s - m.ajuste.diferenca, 0),
  acrescimos: lista.filter((m) => m.ajuste.diferenca > 0).reduce((s, m) => s + m.ajuste.diferenca, 0),
});
const tagsAjuste = ({ descontos, acrescimos }) => `${descontos ? `<span class="tag tag--vermelho">Descontos ${moeda(descontos)}</span>` : ""}${acrescimos ? `<span class="tag tag--verde">A mais ${moeda(acrescimos)}</span>` : ""}`;
function blocoAjustes(cx) {
  const lista = movsComAjuste(cx);
  if (!lista.length) return "";
  return `
    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>Descontos e valores mudados</h3><span class="pequeno suave">Recebido a menos (ou a mais) que o pedido, com o motivo de quem recebeu. O caixa e as bolsas já esperam o valor que foi cobrado.</span></div><span class="linha" style="gap:6px;flex-wrap:wrap">${tagsAjuste(totaisAjuste(lista))}</span></div>
      <div class="ajustes-lista">${lista.map(linhaAjuste).join("")}</div>
    </div>`;
}

function efeitoGrupo(g) {
  const m = g.movs[0];
  if (g.tipo === "sangria") return `<span class="valor-saida">− ${moeda(g.total)} da gaveta</span>`;
  if (g.tipo === "suprimento") return `<span class="valor-entrada">+ ${moeda(g.total)} na gaveta</span>`;
  if (g.desfeita) return "desfeita · não conta";
  if (g.tipo === "rapida" && m.forma !== "dinheiro") return m.forma === "pix" ? "cai na conta" : "na maquininha do caixa";
  if (g.formas.every((f) => f === "convenio")) return "no convênio do cliente";
  if (g.bolsa && g.formas.some((f) => f !== "pix")) return `na bolsa do ${String(g.bolsa.nome).split(" ")[0]}`;
  if (g.gaveta) return `<span class="valor-entrada">+ ${moeda(g.gaveta)} na gaveta</span>`;
  return "cai na conta";
}

function cartaoMovimento(g, leitura = false) {
  const t = TIPOS_MOV[g.tipo] || TIPOS_MOV.balcao;
  const m0 = g.movs[0];
  const gaveta = g.tipo === "sangria" || g.tipo === "suprimento";
  const [titulo, detalhe] = gaveta ? [t.nome, m0.ref] : String(m0.ref).split(" · ");
  const divisao = g.tipo === "comanda" ? Math.max(g.movs[0].divisao || 1, g.movs.length) : 0;
  const aberto = abertosCaixa.has(g.chave);
  const sub = [horaCaixa(g.hora), m0.por, g.movs.length > 1 ? `${g.movs.length} pagamentos` : (gaveta ? "" : CURTAS[m0.forma]), divisao > 1 ? `dividida em ${divisao}` : ""].filter(Boolean).join(" · ");
  return `
    <details class="mov mov--${t.cor}" data-mov="${g.chave}" ${aberto ? "open" : ""}>
      <summary>
        <span class="mov__icone">${icone(t.icone, "ic--sm")}</span>
        <span class="mov__texto">
          <span class="mov__titulo">${titulo}${detalhe ? ` <span class="mov__detalhe">${detalhe}</span>` : ""}${g.corrigido ? ` <span class="tag tag--amarelo">Corrigido</span>` : ""}${g.ajuste ? ` <span class="tag ${g.ajuste.diferenca < 0 ? "tag--vermelho" : "tag--verde"}">${g.ajuste.diferenca < 0 ? "Desconto" : "A mais"}</span>` : ""}${g.desfeita ? ` <span class="tag tag--cinza">Desfeita</span>` : ""}</span>
          <span class="mov__sub">${sub}</span>
        </span>
        <span class="mov__valor"><strong class="${g.tipo === "sangria" ? "valor-saida" : ""}">${g.tipo === "sangria" ? "− " : ""}${g.desfeita ? `<s class="fraco">${moeda(m0.valor)}</s>` : moeda(g.total)}</strong><span>${efeitoGrupo(g)}</span></span>
        <span class="mov__seta">${icone("baixo", "ic--sm")}</span>
      </summary>
      <div class="mov__corpo">
        ${g.desfeita ? `<div class="mov__aviso">${icone("fechar", "ic--sm")}<span><b>Venda desfeita</b> por ${escDia(m0.desfeita.por)} às ${horaCaixa(m0.desfeita.em)}<br><span class="fraco">“${escDia(m0.desfeita.motivo)}”</span></span></div>` : ""}
        ${avisoAjuste(g)}
        ${avisoCorrecao(g)}
        ${g.movs.map((m, i) => `
          <div class="mov-pag">
            <span class="mov-pag__forma">${icone(gaveta ? "dinheiro" : ICONE_FORMA[m.forma], "ic--sm")}</span>
            <span class="mov-pag__texto">
              <span class="forte">${g.movs.length > 1 ? `${g.tipo === "comanda" ? "Pessoa" : "Pagamento"} ${i + 1} · ` : ""}${gaveta ? "Dinheiro" : Fomito.caixa.FORMAS_TODAS[m.forma]}${m.forma === "convenio" && m.cliente ? ` · ${m.cliente}` : ""}</span>
              <span class="pequeno fraco">${m.forma === "dinheiro" && !gaveta ? `Deu ${moeda(m.recebido ?? m.valor)} · troco ${moeda(m.troco || 0)} · ` : ""}${horaCaixa(m.hora)} · ${m.por}</span>
              ${m.correcoes?.length && !leitura ? `<button class="mov-pag__corr" data-historico="${m.id}">${icone("editar", "ic--sm")} Ver a correção</button>` : ""}
            </span>
            <span class="num forte">${moeda(m.valor)}</span>
            ${leitura ? "" : m.forma === "convenio" || m.tipo === "convenio" || m.desfeita ? `<span style="width:32px"></span>` : `<button class="btn-icone btn-icone--sm" data-corrigir="${m.id}" aria-label="Corrigir este pagamento" title="Corrigir">${icone("editar", "ic--sm")}</button>`}
          </div>`).join("")}
        ${leitura ? acoesMovimentoDia(g) : g.tipo === "comanda" && g.comanda ? `
          <div class="mov__acoes">
            <button class="btn btn--contorno btn--sm" data-redividir="${g.comanda}">${icone("equipe", "ic--sm")} Refazer a divisão</button>
            ${Fomito.comandas.fechadas().some((f) => f.numero === g.comanda) ? `<button class="btn btn--contorno btn--sm" data-ver-comanda="${g.comanda}">${icone("conta", "ic--sm")} Ver a comanda</button>` : ""}
          </div>` : !leitura && g.tipo === "rapida" && !g.desfeita ? `
          <div class="mov__acoes">
            <button class="btn btn--contorno btn--sm" data-desfazer-rapida="${m0.id}">${icone("fechar", "ic--sm")} Desfazer esta venda</button>
          </div>` : ""}
      </div>
    </details>`;
}

/* Registro de correções em cartões: quem corrigiu, o que mudou (antes → depois) e o motivo.
   As correções feitas juntas (ex.: refazer a divisão) aparecem num cartão só. */
function blocoCorrecoes(correcoes) {
  if (!correcoes.length) return "";
  const lotes = [];
  correcoes.forEach((c) => {
    const alvo = c.movimento.comanda ? `c${c.movimento.comanda}` : c.movimento.id;
    const chave = `${c.em}|${c.motivo}|${alvo}`;
    let l = lotes.find((x) => x.chave === chave);
    if (!l) { l = { chave, em: c.em, por: c.por, motivo: c.motivo, itens: [] }; lotes.push(l); }
    l.itens.push(c);
  });
  const linhaMudanca = (c) => {
    const novo = c.antes.forma == null && c.antes.valor == null;
    if (novo) return `<div class="corr-mud"><span class="tag tag--verde">Novo</span> ${CURTAS[c.depois.forma] || "-"} <b>${moeda(c.depois.valor)}</b></div>`;
    return `<div class="corr-mud"><span class="corr-mud__forma">${CURTAS[c.depois.forma] || "-"}</span> ${mudancas(c).join(`<span class="fraco"> · </span>`)}</div>`;
  };
  return `
    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>Registro de correções</h3><span class="pequeno suave">Quem corrigiu, o que mudou e por quê. Não pode ser apagado.</span></div><span class="tag tag--amarelo">${lotes.length} ${lotes.length > 1 ? "correções" : "correção"}</span></div>
      <div class="corr-lista">
        ${lotes.map((l) => {
          const m = l.itens[0].movimento;
          const redivisao = l.itens.length > 1 || l.itens.some((c) => c.antes.forma == null && c.antes.valor == null);
          const alvo = String(m.ref).replace(" · ", " · ");
          return `
            <div class="corr">
              <span class="avatar-mini">${iniciaisCaixa(l.por)}</span>
              <div class="corr__corpo">
                <div class="entre" style="align-items:flex-start;gap:8px"><span><b>${l.por}</b> ${redivisao ? "refez a divisão de" : "corrigiu"} <b>${alvo}</b></span><span class="pequeno fraco num" style="white-space:nowrap">${horaCaixa(l.em)}</span></div>
                <div class="corr__motivo">“${l.motivo}”</div>
                <div class="corr__mudancas">${l.itens.map(linhaMudanca).join("")}</div>
                <span class="pequeno fraco">Lançado por ${m.por} às ${horaCaixa(m.hora)}</span>
              </div>
            </div>`;
        }).join("")}
      </div>
    </div>`;
}

/* ---------- 1b. PÁGINA DE UM DIA (Fechamentos anteriores → clicar no dia) ----------
   Tudo daquele caixa, só para consulta: a conferência da gaveta e da maquininha,
   as bolsas com a conferência de cada uma, as movimentações, as correções e
   todos os pedidos e mesas do dia (com o detalhe ao tocar). Não muda o caixa de hoje. */
const escDia = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const diaLongo = (ts) => { const t = new Date(ts).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "2-digit", year: "numeric" }); return t[0].toUpperCase() + t.slice(1); };
const duracaoDia = (de, ate) => { const min = Math.max(0, Math.round((ate - de) / 60000)); return min >= 60 ? `${Math.floor(min / 60)}h${String(min % 60).padStart(2, "0")}` : `${min} min`; };
const bateu = (contado, esperado) => Math.abs(contado - esperado) < 0.005;

async function abrirDia(id) {
  const atual = (diaCaixa = { id, dados: null });
  filtroDia = "todos";
  renderFechamentos();
  window.scrollTo({ top: 0 });
  try {
    const [dados, sessoes] = await Promise.all([
      Fomito.api("GET", `/caixa/fechamentos/${id}`),
      Fomito.api("GET", `/financeiro/sessoes?turno=${id}`).catch(() => ({ fechamentos: [] }))]);
    atual.dados = dados;
    atual.sessao = sessoes.fechamentos[0] || null; // a gaveta (e as bolsas) no caixa novo
  } catch (err) { atual.erro = err.message; }
  if (diaCaixa === atual) renderFechamentos();
}

/* Uma linha de conta: rótulo à esquerda, valor à direita */
const linhaConta = (rotulo, valor, classe = "") => `<div class="entre"><span>${rotulo}</span><span class="num ${classe}">${valor}</span></div>`;

/* Uma conferência da bolsa: o nome e o resultado em cima, deveria × contado embaixo.
   Em duas linhas para caber no cartão (numa linha só o selo "Bateu" saía para fora do cartão). */
const linhaConfDia = (rotulo, esperado, contado) => `
          <div class="dia-conf__linha">
            <div class="entre"><span class="forte">${rotulo}</span>${tagDiferenca(contado, esperado)}</div>
            <span class="pequeno fraco">Deveria <span class="num">${moeda(esperado)}</span> · Contado <b class="num dia-conf__contado">${moeda(contado)}</b></span>
          </div>`;

function cartaoBolsaDia(tipo, nome, b) {
  const t = TIPO_BOLSA[tipo];
  const f = b.fechamento;
  const cartoes = b.credito + b.debito;
  const cartaoF = f?.cartao ? { esperado: f.cartao.esperado.credito + f.cartao.esperado.debito, contado: f.cartao.contado.credito + f.cartao.contado.debito } : null;
  const ok = f && bateu(f.contado, f.esperado) && (!cartaoF || bateu(cartaoF.contado, cartaoF.esperado));
  const status = !f ? `<span class="tag tag--cinza">Não conferida</span>` : ok ? `<span class="tag tag--verde">Conferida</span>` : `<span class="tag tag--amarelo">Conferida com diferença</span>`;
  return `
    <div class="bolsa-card">
      <div class="bolsa-card__topo">
        <span class="avatar-mini">${iniciaisCaixa(nome)}</span>
        <div class="pilha" style="gap:0;flex:1;min-width:0"><span class="forte">${escDia(nome)}</span><span class="pequeno fraco">${qtdBolsa(tipo, b)} ${t.unidade[qtdBolsa(tipo, b) === 1 ? 0 : 1]}</span></div>
        ${status}
      </div>
      <div class="bolsa-card__duas">
        <div class="bolsa-mini"><span class="bolsa-mini__rotulo">${icone("dinheiro", "ic--sm")} Dinheiro</span><strong class="num">${moeda(b.esperado)}</strong><span class="pequeno fraco">troco ${moeda(b.fundo)}<br>recebido ${moeda(b.dinheiro)}</span></div>
        <div class="bolsa-mini"><span class="bolsa-mini__rotulo">${icone("cartao", "ic--sm")} Maquininha</span><strong class="num">${moeda(cartoes)}</strong><span class="pequeno fraco">crédito ${moeda(b.credito)}<br>débito ${moeda(b.debito)}</span></div>
      </div>
      ${b.recebido ? `<span class="pequeno fraco">Notas dos clientes ${moeda(b.recebido)} · troco devolvido ${moeda(b.troco)}</span>` : ""}
      ${b.pix ? `<span class="pequeno fraco">${icone("pix", "ic--sm")} Pix ${moeda(b.pix)}: caiu direto na conta</span>` : ""}
      ${b.descontos || b.acrescimos ? `<span class="pequeno ${b.descontos ? "texto-desconto" : "texto-amais"}">${icone("editar", "ic--sm")} ${[b.descontos ? `Deu ${moeda(b.descontos)} de desconto` : "", b.acrescimos ? `cobrou ${moeda(b.acrescimos)} a mais` : ""].filter(Boolean).join(" · ")}</span>` : ""}
      ${f ? `
        <div class="dia-conf">
          ${linhaConfDia("Dinheiro", f.esperado, f.contado)}
          ${cartaoF ? linhaConfDia("Maquininha", cartaoF.esperado, cartaoF.contado) : ""}
          <span class="pequeno fraco">Conferida por ${escDia(f.por)} às ${horaCaixa(f.em)}${f.ficaParaAmanha ? ` · ficou ${moeda(f.ficaParaAmanha)} de troco` : ""}${f.obs ? ` · “${escDia(f.obs)}”` : ""}</span>
        </div>` : ""}
    </div>`;
}

function bolsasDia(r, tipo) {
  const bolsas = Object.entries(doTipo(r, tipo));
  if (!bolsas.length) return "";
  const t = TIPO_BOLSA[tipo];
  return `
    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>${t.titulo}</h3><span class="pequeno suave">O que cada um levou e trouxe, e a conferência da bolsa.</span></div></div>
      <div class="bolsas">${bolsas.map(([nome, b]) => cartaoBolsaDia(tipo, nome, b)).join("")}</div>
    </div>`;
}

/* Botões dentro do cartão de movimentação do dia: ver o pedido ou a comanda */
function acoesMovimentoDia(g) {
  const m = g.movs[0];
  if (g.tipo === "comanda" && g.comanda && diaCaixa?.dados?.comandas.some((c) => c.numero === g.comanda)) return `<div class="mov__acoes"><button class="btn btn--contorno btn--sm" data-dia-comanda="${g.comanda}">${icone("conta", "ic--sm")} Ver a comanda</button></div>`;
  if (m.pedido && diaCaixa?.dados?.pedidos.some((p) => p.num === m.pedido)) return `<div class="mov__acoes"><button class="btn btn--contorno btn--sm" data-dia-pedido="${m.pedido}">${icone("pedidos", "ic--sm")} Ver o pedido</button></div>`;
  return "";
}

/* Pedidos e mesas do dia numa lista só, do mais recente para o mais antigo */
function vendasDoDia({ pedidos, comandas, caixa }) {
  const formaDaComanda = (c) => {
    const formas = [...new Set((c.pagamentos || []).map((p) => p.forma))];
    return formas.length ? formas.map((f) => CURTAS[f] || f).join(" + ") : "-";
  };
  const linhas = [
    ...pedidos.map((p) => {
      const entrega = p.modo === "entrega";
      const forma = p.pagoCom || p.pag;
      return {
        chave: `p${p.num}`, attr: `data-dia-pedido="${p.num}"`, num: `#${p.num}`, hora: p.criadoEm,
        tipo: entrega ? "entrega" : "balcao", tipoNome: entrega ? "Entrega" : p.retirada ? "Retirada" : "Balcão",
        quem: p.cliente || "-", sub: entrega && p.motoboy ? `com ${p.motoboy}` : p.retiradoPor ? `entregue por ${p.retiradoPor}` : "",
        itens: (p.itens || []).map((i) => `${i[1]}× ${i[5] || Fomito.produto(i[0])?.nome || "Item"}`),
        forma: forma ? (CURTAS[forma] || Fomito.formaPag(forma)?.nome || forma) : "-",
        cancelado: p.status === "cancelado", status: tagStatus(p.status), total: p.status === "cancelado" ? 0 : p.ajusteValor?.cobrado ?? (Number(p.total) || 0), totalOriginal: Number(p.total) || 0, ajuste: p.ajusteValor || null,
      };
    }),
    ...comandas.map((c) => {
      const liberada = !!c.cancelada;
      const tirados = (c.cancelamentos || []).reduce((s, x) => s + x.item.qtd, 0);
      return {
        chave: `c${c.numero || c.mesa}`, attr: c.numero ? `data-dia-comanda="${c.numero}"` : `data-dia-comanda-mesa="${c.mesa}|${c.abertaEm}"`, num: c.numero ? `#${c.numero}` : "-", hora: c.fechadaEm || c.abertaEm,
        tipo: "comanda", tipoNome: Fomito.comandas.mesaTexto(c.mesa),
        quem: c.nome || "Sem nome", sub: c.por ? `conta fechada por ${c.por}` : "",
        itens: (liberada ? (c.cancelamentos || []).map((x) => x.item) : (c.rodadas || []).flatMap((r) => r.itens)).map((i) => `${i.qtd}× ${i.nome || Fomito.produto(i.id)?.nome || "Item"}`),
        tirados, forma: liberada ? "-" : `${formaDaComanda(c)}${(c.divisao || 1) > 1 ? ` · ${c.divisao} pessoas` : ""}`,
        cancelado: liberada, status: liberada ? `<span class="tag tag--cinza">Liberada sem conta</span>` : `<span class="tag tag--verde">Paga</span>`, total: liberada ? 0 : c.ajusteValor?.cobrado ?? (Number(c.total) || 0), ajuste: c.ajusteValor || null, totalOriginal: liberada ? (c.cancelamentos || []).reduce((s, x) => s + (x.item.preco || 0) * x.item.qtd, 0) : Number(c.total) || 0,
      };
    }),
  ];
  return linhas.sort((a, b) => b.hora - a.hora);
}

function paginaDia() {
  const voltar = `<button class="btn btn--contorno btn--sm" data-voltar-caixa>${icone("voltar", "ic--sm")} Voltar aos fechamentos</button>`;
  if (!diaCaixa.dados) return `
    <div class="card painel-card dia-carregando">${voltar}<p class="suave">${diaCaixa.erro ? escDia(diaCaixa.erro) : "Carregando o fechamento…"}</p></div>`;
  const { caixa: f0, pedidos, comandas } = diaCaixa.dados;
  const r = Fomito.contasCaixa.resumo(f0);
  /* Caixa novo (fase 3): o deveria ter e o contado da gaveta vêm da sessão (já com as revisões) */
  const sg = diaCaixa.sessao;
  const f = sg ? { ...f0, esperado: sg.esperado / 100, contado: sg.contado / 100 } : f0;
  const todasBolsas = [...Object.values(r.bolsas), ...Object.values(r.bolsasGarcons)];
  const dinheiroBolsas = todasBolsas.reduce((s, b) => s + b.dinheiro, 0);
  const cartoesBolsas = todasBolsas.reduce((s, b) => s + b.credito + b.debito, 0);
  const pix = f.pix ?? r.pixTotal;
  const esperado = f.esperado ?? r.esperado;
  const cartao = f.cartao || null;
  const maqEsperado = cartao ? cartao.esperado.credito + cartao.esperado.debito : r.cartoesEsperado.credito + r.cartoesEsperado.debito;
  const maqContado = cartao ? cartao.contado.credito + cartao.contado.debito : null;
  const okDinheiro = bateu(f.contado, esperado);
  const okMaq = !cartao || bateu(maqContado, maqEsperado);
  const ticket = r.qtdVendas ? r.vendas / r.qtdVendas : 0;
  const somaTipo = (tipos) => f.movimentos.filter((m) => tipos.includes(m.tipo)).reduce((s, m) => s + m.valor, 0);
  const contaTipo = (tipos) => new Set(f.movimentos.filter((m) => tipos.includes(m.tipo)).map((m) => m.comanda || m.pedido || m.id)).size;
  const vendas = vendasDoDia(diaCaixa.dados);
  const cancelados = vendas.filter((v) => v.cancelado);
  const filtros = { todos: () => true, entrega: (v) => v.tipo === "entrega" && !v.cancelado, balcao: (v) => v.tipo === "balcao" && !v.cancelado, comanda: (v) => v.tipo === "comanda" && !v.cancelado, cancelados: (v) => v.cancelado };
  if (!filtros[filtroDia]) filtroDia = "todos";
  const lista = vendas.filter(filtros[filtroDia]);
  const nomesFiltro = [["todos", "Tudo"], ["entrega", "Entregas"], ["balcao", "Balcão e retirada"], ["comanda", "Mesas"], ["cancelados", "Cancelados"]].filter(([id]) => id === "todos" || vendas.some(filtros[id]));
  const grupos = gruposMovimentos(f.movimentos, f);
  const correcoes = Fomito.caixa.correcoes(f);

  return `
    <div class="card dia-topo">
      <div class="dia-topo__linha">${voltar}<span class="tag tag--cinza">${icone("cadeado", "ic--sm")} Caixa fechado</span></div>
      <div class="dia-topo__titulo">
        <div class="pilha" style="gap:4px;min-width:0">
          <span class="dia-topo__sobre">Fechamento do caixa</span>
          <h2 class="dia-topo__dia">${diaLongo(f.abertoEm)}${f.dias?.length > 1 ? ` <span class="dia-topo__juntos">a ${diaLongo(f.fechadoEm).toLowerCase()}</span>` : ""}</h2>
          ${f.dias?.length > 1 ? `<span class="linha" style="gap:6px">${tagDiasJuntos(f)}<span class="pequeno suave">O caixa de um dia não foi fechado e foi juntado com o seguinte: os dias ${diasDoCaixa(f)} fecharam numa conferência só.</span></span>` : ""}
          <span class="pequeno suave">Aberto às ${horaCaixa(f.abertoEm)} por ${escDia(f.por || "-")} · fechado às ${horaCaixa(f.fechadoEm)} por ${escDia(f.fechadoPor || "-")}${f.fechadoEm - f.abertoEm >= 60000 ? ` · ${duracaoDia(f.abertoEm, f.fechadoEm)} de caixa` : ""}</span>
        </div>
        <div class="dia-topo__resultado ${okDinheiro && okMaq ? "dia-topo__resultado--ok" : "dia-topo__resultado--dif"}">
          <span class="pequeno">Resultado do fechamento</span>
          <strong>${okDinheiro && okMaq ? "Tudo bateu" : "Fechou com diferença"}</strong>
          <span class="linha" style="gap:6px;flex-wrap:wrap">${tagDiferenca(f.contado, esperado).replace(">", ">Gaveta: ")}${cartao ? tagDiferenca(maqContado, maqEsperado).replace(">", ">Maquininha: ") : ""}</span>
        </div>
      </div>
      ${f.obs ? `<div class="dia-obs">${icone("info", "ic--sm")}<span><b>Observação de quem fechou:</b> “${escDia(f.obs)}”</span></div>` : ""}
      ${sg?.revisoes?.length ? `<div class="dia-obs">${icone("editar", "ic--sm")}<span><b>Diferença revisada depois do fechamento</b> (${sg.revisoes.length} ${sg.revisoes.length > 1 ? "vezes" : "vez"}): no fechamento foram contados ${moedaFech(sg.contadoOriginal)}. Veja as versões em Gaveta e bolsas.</span></div>` : ""}
    </div>

    ${cartaoSessoesDia(sg)}

    <div class="kpis kpis--caixa">
      <div class="card kpi"><div class="kpi__rotulo">Total de vendas${icone("moeda")}</div><div class="kpi__valor">${moeda(r.vendas)}</div><span class="variacao">todas as formas · ${r.qtdVendas} pagamentos · ticket ${moeda(ticket)}</span>${r.ajustes.descontos ? `<span class="variacao kpi__desconto">já com ${moeda(r.ajustes.descontos)} de desconto</span>` : ""}${r.rapidas.qtd ? `<span class="variacao kpi__rapidas">+ vendas rápidas ${moeda(r.rapidas.total)} à parte</span>` : ""}</div>
      <div class="card kpi kpi--destaque"><div class="kpi__rotulo">Dinheiro na gaveta${icone("dinheiro")}</div><div class="kpi__valor">${moeda(f.contado)}</div><span class="variacao">contado · deveria ter ${moeda(esperado)}</span></div>
      <div class="card kpi kpi--destaque"><div class="kpi__rotulo">Maquininha do caixa${icone("cartao")}</div><div class="kpi__valor">${cartao ? moeda(maqContado) : "—"}</div><span class="variacao">${cartao ? `extrato · deveria ${moeda(maqEsperado)}` : `não conferida · deveria ${moeda(maqEsperado)}`}</span></div>
      <div class="card kpi"><div class="kpi__rotulo">Nas bolsas${icone("entrega")}</div><div class="kpi__valor">${moeda(dinheiroBolsas + cartoesBolsas)}</div><span class="variacao">dinheiro ${moeda(dinheiroBolsas)} · maquininhas ${moeda(cartoesBolsas)}</span></div>
      <div class="card kpi"><div class="kpi__rotulo">Pix${icone("pix")}</div><div class="kpi__valor">${moeda(pix)}</div><span class="variacao">caiu direto na conta · só registro</span></div>
    </div>

    <div class="grade-caixa">
      <div class="card painel-card">
        <div class="pilha" style="gap:2px"><h3>Conferência do caixa</h3><span class="pequeno suave">Como o sistema chegou nos valores e o que foi contado.</span></div>
        <div class="conferir-bloco">
          <span class="conferir-bloco__titulo">${icone("dinheiro", "ic--sm")} Dinheiro na gaveta</span>
          <div class="conferencia">
            ${linhaConta("Dinheiro inicial", moeda(f.fundo || 0))}
            ${linhaConta("+ Notas que os clientes deram", moeda(r.gaveta.recebido))}
            ${linhaConta("− Troco devolvido", moeda(r.gaveta.troco), "valor-saida")}
            ${r.convenioDinheiro ? linhaConta("+ Convênios recebidos em dinheiro", moeda(r.convenioDinheiro)) : ""}
            ${linhaRapidasDinheiro(r)}
            ${linhaConta("+ Dinheiro colocado", moeda(r.suprimentos))}
            ${linhaConta("− Dinheiro tirado", moeda(r.sangrias), "valor-saida")}
            <div class="entre conferencia__total"><span>Deveria ter no caixa (dinheiro)</span><span class="num">${moeda(esperado)}</span></div>
            ${linhaConta("Contado na gaveta", `<b>${moeda(f.contado)}</b>`)}
            <div class="entre"><span>Resultado</span>${tagDiferenca(f.contado, esperado)}</div>
          </div>
        </div>
        <div class="conferir-bloco">
          <span class="conferir-bloco__titulo">${icone("cartao", "ic--sm")} Maquininha do caixa</span>
          <div class="conferencia">
            ${cartao ? `
              <div class="dia-maq"><span></span><span class="fraco">Deveria</span><span class="fraco">Extrato</span></div>
              <div class="dia-maq"><span>Crédito</span><span class="num">${moeda(cartao.esperado.credito)}</span><span class="num forte">${moeda(cartao.contado.credito)}</span></div>
              <div class="dia-maq"><span>Débito</span><span class="num">${moeda(cartao.esperado.debito)}</span><span class="num forte">${moeda(cartao.contado.debito)}</span></div>
              ${notaRapidasCartao(r)}
              <div class="entre conferencia__total"><span>Resultado</span>${tagDiferenca(maqContado, maqEsperado)}</div>`
            : `${linhaConta("Crédito", moeda(r.cartoesEsperado.credito))}${linhaConta("Débito", moeda(r.cartoesEsperado.debito))}<span class="pequeno fraco">Este caixa foi fechado antes da conferência da maquininha.</span>`}
          </div>
        </div>
      </div>
      <div class="card painel-card">
        <h3>Por forma de pagamento</h3>
        ${Object.entries(r.porForma).filter(([, v]) => v).map(([forma, valor]) => `
          <div class="barra-cat">
            <div class="entre pequeno"><span>${Fomito.caixa.FORMAS_TODAS[forma] || forma}</span><span class="num">${moeda(valor)} <span class="fraco">${r.vendas ? Math.round((valor / r.vendas) * 100) : 0}%</span></span></div>
            <div class="barra-cat__trilho"><span style="width:${r.vendas ? (valor / r.vendas) * 100 : 0}%"></span></div>
          </div>`).join("") || `<span class="pequeno suave">Nenhuma venda neste caixa.</span>`}
        <div class="conferir-bloco">
          <span class="conferir-bloco__titulo">${icone("sacola", "ic--sm")} De onde veio</span>
          <div class="conferencia">
            ${linhaConta(`Mesas <span class="fraco">(${contaTipo(["comanda"])})</span>`, moeda(somaTipo(["comanda"])))}
            ${linhaConta(`Balcão e retirada <span class="fraco">(${contaTipo(["balcao"])})</span>`, moeda(somaTipo(["balcao"])))}
            ${linhaConta(`Entregas <span class="fraco">(${contaTipo(["entrega"])})</span>`, moeda(somaTipo(["entrega"])))}
            ${r.rapidas.qtd ? linhaConta(`Vendas rápidas <span class="fraco">(${r.rapidas.qtd}, à parte dos lanches)</span>`, moeda(r.rapidas.total)) : ""}
            ${r.recebidoConvenio ? linhaConta("Convênios recebidos (não é venda nova)", moeda(r.recebidoConvenio)) : ""}
            ${cancelados.length ? linhaConta(`Cancelados <span class="fraco">(${cancelados.length}, não entram)</span>`, moeda(cancelados.reduce((s, v) => s + v.totalOriginal, 0)), "fraco") : ""}
          </div>
        </div>
      </div>
    </div>

    ${bolsasDia(r, "motoboy")}
    ${bolsasDia(r, "garcom")}
    ${blocoVendasRapidas(f, r, true)}
    ${blocoAjustes(f)}

    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>Pedidos e mesas do dia</h3><span class="pequeno suave">${lista.length} de ${vendas.length} · toque para ver o pedido completo</span></div></div>
      <nav class="filtros">${nomesFiltro.map(([id, nome]) => `<button class="filtro ${filtroDia === id ? "ativo" : ""}" data-filtro-dia="${id}">${nome} <small>${vendas.filter(filtros[id]).length}</small></button>`).join("")}</nav>
      <div class="tabela-rolagem">
        <table class="tabela tabela--dia">
          <thead><tr><th>Nº</th><th>Hora</th><th>Tipo</th><th>Cliente</th><th>Itens</th><th>Pagamento</th><th>Situação</th><th class="dir">Total</th></tr></thead>
          <tbody>
            ${lista.map((v) => `
              <tr class="linha-clicavel ${v.cancelado ? "linha-cancelada" : ""}" ${v.attr} title="Ver o detalhe">
                <td class="num forte">${v.num}</td>
                <td class="num suave">${horaCaixa(v.hora)}</td>
                <td><span class="tipo-dia tipo-dia--${v.tipo}">${icone(v.tipo === "entrega" ? "entrega" : v.tipo === "comanda" ? "mesa" : "loja", "ic--sm")} ${escDia(v.tipoNome)}</span></td>
                <td><span class="forte">${escDia(v.quem)}</span>${v.sub ? `<br><span class="pequeno fraco">${escDia(v.sub)}</span>` : ""}</td>
                <td class="pequeno dia-itens">${escDia(v.itens.slice(0, 3).join(", "))}${v.itens.length > 3 ? ` <span class="fraco">+${v.itens.length - 3}</span>` : ""}${v.tirados ? `<br><span class="tag tag--amarelo">${v.tirados} ${v.tirados > 1 ? "itens tirados" : "item tirado"}</span>` : ""}</td>
                <td class="pequeno">${escDia(v.forma)}</td>
                <td>${v.status}</td>
                <td class="dir num forte">${v.cancelado ? `<s class="fraco">${moeda(v.totalOriginal)}</s>` : moeda(v.total)}${!v.cancelado && v.ajuste ? `<br><span class="pequeno ${v.ajuste.diferenca < 0 ? "texto-desconto" : "texto-amais"}">${v.ajuste.diferenca < 0 ? "desconto" : "a mais"} ${moeda(Math.abs(v.ajuste.diferenca))}</span>` : ""}</td>
              </tr>`).join("") || `<tr><td colspan="8" class="suave" style="text-align:center;padding:24px">Nada neste filtro.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>

    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>Movimentações do caixa</h3><span class="pequeno suave">${grupos.length} · cada pagamento, com o que o cliente deu e o troco, e o dinheiro colocado e tirado</span></div></div>
      <div class="movs">${grupos.map((g) => cartaoMovimento(g, true)).join("") || `<div class="suave pequeno" style="text-align:center;padding:24px">Nenhuma movimentação.</div>`}</div>
    </div>
    ${blocoCorrecoes(correcoes)}
    <div class="dia-rodape">${voltar}</div>`;
}

/* ---------- 1c. VENDAS RÁPIDAS (bala, chiclete, refri: fora dos lanches) ----------
   Entram na gaveta (dinheiro) ou na maquininha do caixa (cartão); Pix é só registro.
   Ficam à parte do "Total de vendas" e aparecem com a descrição em todo lugar. */
const rapidasDoCaixa = (cx, comDesfeitas = false) => (cx?.movimentos || []).filter((m) => m.tipo === "rapida" && (comDesfeitas || !m.desfeita)).sort((a, b) => a.hora - b.hora);
const resumoFormasRapidas = (r) => Object.entries(r.rapidas.porForma).filter(([, v]) => v).map(([f, v]) => `${CURTAS[f]} ${moeda(v)}`).join(" · ");

/* Na conta da gaveta: "+ Vendas rápidas em dinheiro" (o que ficou, já sem o troco) */
function linhaRapidasDinheiro(r) {
  const q = r.rapidas;
  if (!q.porForma.dinheiro) return "";
  return `<div class="entre"><span>+ Vendas rápidas em dinheiro${q.troco ? ` <span class="fraco pequeno">(deram ${moeda(q.recebido)}, troco ${moeda(q.troco)})</span>` : ""}</span><span class="num">${moeda(q.porForma.dinheiro)}</span></div>`;
}
/* Na maquininha: quanto do crédito e do débito veio das vendas rápidas */
function notaRapidasCartao(r) {
  const p = r.rapidas.porForma;
  if (!p.credito && !p.debito) return "";
  return `<span class="pequeno fraco">${icone("doces", "ic--sm")} Já inclui vendas rápidas: ${[p.credito ? `crédito ${moeda(p.credito)}` : "", p.debito ? `débito ${moeda(p.debito)}` : ""].filter(Boolean).join(" · ")}</span>`;
}

/* Cartão com a lista das vendas rápidas do caixa (hoje ou de um fechamento anterior) */
function blocoVendasRapidas(cx, r, leitura = false) {
  const lista = rapidasDoCaixa(cx, true).reverse();
  if (leitura && !lista.length) return "";
  const q = r.rapidas;
  return `
    <div class="card painel-card rapidas">
      <div class="painel-card__topo">
        <div class="pilha" style="gap:2px"><h3>Vendas rápidas</h3><span class="pequeno suave">Bala, chiclete, refri e o que mais sair fora dos lanches. Entram no caixa, mas ficam separadas do total de vendas.</span></div>
        ${leitura ? "" : `<button class="btn btn--secundario btn--sm" data-venda-rapida>${icone("mais", "ic--sm")} Nova venda rápida</button>`}
      </div>
      ${lista.length ? `
        <div class="rapidas__resumo">
          <div class="rapidas__total"><span class="pequeno suave">Total</span><strong class="num">${moeda(q.total)}</strong><span class="pequeno fraco">${q.qtd} ${q.qtd === 1 ? "venda" : "vendas"}${q.desfeitas ? ` · ${q.desfeitas} desfeita${q.desfeitas > 1 ? "s" : ""}` : ""}</span></div>
          ${["dinheiro", "pix", "credito", "debito"].map((f) => `<div class="rapidas__forma ${q.porForma[f] ? "" : "rapidas__forma--zero"}"><span class="pequeno suave">${icone(ICONE_FORMA[f], "ic--sm")} ${CURTAS[f]}</span><strong class="num">${moeda(q.porForma[f])}</strong><span class="pequeno fraco">${f === "dinheiro" ? "na gaveta" : f === "pix" ? "só registro" : "na maquininha"}</span></div>`).join("")}
        </div>
        <div class="tabela-rolagem">
          <table class="tabela tabela--rapidas">
            <thead><tr><th>Hora</th><th>O que foi vendido</th><th>Pagamento</th><th>Lançado por</th><th class="dir">Valor</th>${leitura ? "" : "<th></th>"}</tr></thead>
            <tbody>
              ${lista.map((m) => `
                <tr class="${m.desfeita ? "linha-cancelada" : ""}">
                  <td class="num suave">${horaCaixa(m.hora)}</td>
                  <td><span class="forte">${escDia(m.descricao)}</span>${m.correcoes?.length ? ` <span class="tag tag--amarelo">Corrigida</span>` : ""}${m.desfeita ? ` <span class="tag tag--cinza">Desfeita</span><br><span class="pequeno fraco">“${escDia(m.desfeita.motivo)}” · ${escDia(m.desfeita.por)}</span>` : ""}</td>
                  <td class="pequeno"><span class="linha" style="gap:6px">${icone(ICONE_FORMA[m.forma], "ic--sm")} ${CURTAS[m.forma]}</span>${m.forma === "dinheiro" && m.recebido ? `<span class="fraco">deu ${moeda(m.recebido)} · troco ${moeda(m.troco || 0)}</span>` : ""}</td>
                  <td class="suave">${escDia(m.por)}</td>
                  <td class="dir num forte">${m.desfeita ? `<s class="fraco">${moeda(m.valor)}</s>` : moeda(m.valor)}</td>
                  ${leitura ? "" : `<td class="dir">${m.desfeita ? "" : `<button class="btn-icone btn-icone--sm" data-corrigir="${m.id}" aria-label="Corrigir" title="Corrigir">${icone("editar", "ic--sm")}</button><button class="btn-icone btn-icone--sm" data-desfazer-rapida="${m.id}" aria-label="Desfazer" title="Desfazer">${icone("lixo", "ic--sm")}</button>`}</td>`}
                </tr>`).join("")}
            </tbody>
          </table>
        </div>`
      : `<div class="rapidas__vazio">${icone("doces")}<span class="suave pequeno">Nenhuma venda rápida hoje. Vendeu uma bala ou um refri? Lance aqui para o caixa bater.</span></div>`}
    </div>`;
}

const SUGESTOES_RAPIDA = ["Bala", "Chiclete", "Pirulito", "Chocolate", "Doce", "Refrigerante", "Água", "Suco"];

function janelaVendaRapida() {
  const turno = Fomito.turno.situacao();
  if (turno.caixa === "atrasado") return toast("Este caixa é de outro dia. Feche ou junte com o de hoje para lançar vendas rápidas.", "info");
  const r = { forma: "dinheiro", valor: "", recebido: "", itens: {}, descManual: false, valorManual: false };
  const icones = { dinheiro: "dinheiro", pix: "pix", credito: "cartao", debito: "cartao" };
  /* Produtos de revenda do estoque (ajuste 80): escolhidos na lista com busca; saem do estoque ao lançar */
  const revenda = estItens().filter((i) => i.tipo === "revenda");
  const escolhidos = () => Object.entries(r.itens).filter(([, q]) => q > 0).map(([id, q]) => ({ it: estItem(id), q })).filter((x) => x.it);
  const blocoEstoque = () => {
    const lista = escolhidos();
    return `
      <select class="input" id="rapidaAdd" aria-label="Produto do estoque"><option value="">${lista.length ? "Adicionar outro produto" : "Escolher produto do estoque"}</option>${revenda.map((i) => `<option value="${i.id}">${estEsc(i.nome)} · ${i.precoVenda != null ? moeda(i.precoVenda) : "sem preço"} · tem ${qtdTexto(i.atual, i.unidade)}</option>`).join("")}</select>
      ${lista.length ? `<div class="rapida-itens">${lista.map(({ it, q }) => `
        <div class="rapida-item rapida-item--ativo">
          <span class="rapida-item__nome"><span class="forte corta">${estEsc(it.nome)}</span><span class="pequeno fraco">${it.precoVenda != null ? `${moeda(it.precoVenda)} cada` : "sem preço cadastrado"} · tem ${qtdTexto(it.atual, it.unidade)}</span></span>
          <span class="rapida-item__qtd"><button type="button" class="btn-icone btn-icone--sm" data-rapida-menos="${it.id}" aria-label="Menos">${icone("menos", "ic--sm")}</button><b>${q}</b><button type="button" class="btn-icone btn-icone--sm" data-rapida-mais="${it.id}" aria-label="Mais">${icone("mais", "ic--sm")}</button></span>
        </div>`).join("")}</div>` : ""}`;
  };
  /* Descrição e valor saem dos produtos escolhidos (dá para mudar à mão depois) */
  const preencherDosItens = (c) => {
    const lista = escolhidos();
    if (!r.descManual) $("#rapidaDesc", c).value = lista.map(({ it, q }) => `${q}x ${it.nome}`).join(", ");
    if (!r.valorManual && lista.length && lista.every(({ it }) => it.precoVenda != null)) {
      const v = lista.reduce((s, { it, q }) => s + it.precoVenda * q, 0);
      r.valor = v.toFixed(2).replace(".", ",");
      $("#rapidaValor", c).value = r.valor;
      const t = $("#rapidaTroco", c);
      if (t) t.innerHTML = trocoHtml();
    }
  };
  const blocoForma = () => `
    <div class="formas-painel">
      ${Object.entries(Fomito.caixa.FORMAS).map(([id, nome]) => `<button type="button" class="opcao ${r.forma === id ? "ativa" : ""}" data-forma-rapida="${id}"><span class="opcao__icone">${icone(icones[id], "ic--sm")}</span><span class="opcao__titulo pequeno">${nome}</span></button>`).join("")}
    </div>`;
  const blocoTroco = () => {
    if (r.forma !== "dinheiro") return `<p class="pequeno fraco">${r.forma === "pix" ? "Pix cai direto na conta: fica só de registro." : "Entra na conferência da maquininha do caixa."}</p>`;
    return `
      <div class="campo"><label for="rapidaRecebido">Quanto o cliente deu <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="rapidaRecebido" class="input" inputmode="decimal" placeholder="0,00" value="${r.recebido}"></div></div>
      <div id="rapidaTroco">${trocoHtml()}</div>`;
  };
  const trocoHtml = () => {
    const valor = formatoDinheiro(r.valor), deu = formatoDinheiro(r.recebido);
    if (r.recebido === "" || !valor) return "";
    return deu < valor ? `<div class="diferenca diferenca--falta"><span>Faltam</span><strong>${moeda(valor - deu)}</strong></div>` : `<div class="diferenca diferenca--ok"><span>Troco</span><strong>${moeda(deu - valor)}</strong></div>`;
  };
  const camada = janelaCaixa("Venda rápida", `
    <p class="suave pequeno">Para o que sai fora dos lanches, como bala, chiclete ou refri. Entra no caixa de hoje e aparece separado no fechamento.</p>
    ${revenda.length ? `<div class="campo"><span class="rotulo-campo">Do estoque <span class="fraco">(sai do estoque sozinho)</span></span><div id="rapidaEstoque" class="pilha" style="gap:8px">${blocoEstoque()}</div></div>` : ""}
    <div class="campo"><label for="rapidaDesc">O que foi vendido <span class="obrigatorio">*</span></label><input id="rapidaDesc" class="input" maxlength="80" placeholder="Ex.: 2 chicletes e 1 bala" autocomplete="off">
      <div class="sugestoes-rapida">${SUGESTOES_RAPIDA.map((t) => `<button type="button" class="chip-forma" data-sugestao-rapida="${t}">${t}</button>`).join("")}</div>
    </div>
    <div class="campo"><label for="rapidaValor">Valor <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="rapidaValor" class="input" inputmode="decimal" placeholder="0,00"></div></div>
    <div class="campo"><span class="rotulo-campo">Forma de pagamento <span class="obrigatorio">*</span></span><div id="rapidaForma">${blocoForma()}</div></div>
    <div id="rapidaDinheiro">${blocoTroco()}</div>
    <p class="form-erro" id="erroCaixa" hidden></p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} Lançar venda rápida</button>`,
  async (c) => {
    const erro = (t) => { $("#erroCaixa", c).textContent = t; $("#erroCaixa", c).hidden = false; return false; };
    const descricao = $("#rapidaDesc", c).value.trim();
    const valor = formatoDinheiro(r.valor);
    if (!descricao) return erro("Escreva o que foi vendido.");
    if (valor <= 0) return erro("Informe o valor.");
    const corpo = { descricao, valor, forma: r.forma, itens: escolhidos().map(({ it, q }) => ({ item: it.id, qtd: q })) };
    if (r.forma === "dinheiro") {
      if (r.recebido === "") return erro("Informe quanto o cliente deu em dinheiro.");
      corpo.recebido = formatoDinheiro(r.recebido);
      if (corpo.recebido < valor) return erro("O valor que o cliente deu não cobre a venda.");
    }
    try { await Fomito.caixa.vendaRapida(corpo); } catch (err) { return erro(err.message); }
    toast(`Venda rápida lançada: ${descricao} · ${moeda(valor)}`, "doces");
  },
  (c, e) => {
    if (e?.target?.id === "rapidaDesc") r.descManual = true;
    if (e?.target?.id === "rapidaValor") r.valorManual = true;
    r.valor = $("#rapidaValor", c).value;
    if ($("#rapidaRecebido", c)) r.recebido = $("#rapidaRecebido", c).value;
    const t = $("#rapidaTroco", c);
    if (t) t.innerHTML = trocoHtml();
  });
  camada.addEventListener("change", (e) => {
    if (e.target.id !== "rapidaAdd" || !e.target.value) return;
    r.itens[e.target.value] = (r.itens[e.target.value] || 0) + 1;
    $("#rapidaEstoque", camada).innerHTML = blocoEstoque();
    preencherDosItens(camada);
  });
  camada.addEventListener("click", (e) => {
    const passo = e.target.closest("[data-rapida-mais], [data-rapida-menos]");
    if (passo) {
      const id = passo.dataset.rapidaMais || passo.dataset.rapidaMenos;
      r.itens[id] = Math.max(0, (r.itens[id] || 0) + (passo.dataset.rapidaMais ? 1 : -1));
      $("#rapidaEstoque", camada).innerHTML = blocoEstoque();
      return preencherDosItens(camada);
    }
    const sug = e.target.closest("[data-sugestao-rapida]");
    if (sug) {
      const campo = $("#rapidaDesc", camada);
      campo.value = campo.value.trim() ? `${campo.value.trim()}, ${sug.dataset.sugestaoRapida.toLowerCase()}` : sug.dataset.sugestaoRapida;
      return campo.focus();
    }
    const f = e.target.closest("[data-forma-rapida]");
    if (!f) return;
    r.forma = f.dataset.formaRapida;
    $("#rapidaForma", camada).innerHTML = blocoForma();
    $("#rapidaDinheiro", camada).innerHTML = blocoTroco();
    $("#rapidaRecebido", camada)?.focus();
  });
}

/* Desfazer uma venda rápida lançada errado: fica riscada no caixa, com o motivo (não apaga) */
function janelaDesfazerRapida(id) {
  const m = Fomito.caixa.aberto().movimentos.find((x) => x.id === id);
  if (!m) return;
  janelaCaixa("Desfazer venda rápida", `
    <div class="conferencia"><div class="entre"><span class="forte">${escDia(m.descricao)}</span><span class="num forte">${moeda(m.valor)}</span></div><div class="pequeno suave">${CURTAS[m.forma]} · lançada por ${escDia(m.por)} às ${horaCaixa(m.hora)}</div></div>
    <div class="campo"><label for="motivoRapida">Motivo <span class="obrigatorio">*</span></label><input id="motivoRapida" class="input" placeholder="Ex.: lancei duas vezes"></div>
    <div class="aviso">${icone("cadeado", "ic--sm")}<span>A venda sai da conta do caixa, mas continua aparecendo riscada, com o seu nome e o motivo.</span></div>
    <p class="form-erro" id="erroCaixa" hidden></p>
    <button class="btn btn--perigo btn--bloco" data-ok>${icone("fechar", "ic--sm")} Desfazer venda</button>`,
  async (c) => {
    const erro = (t) => { $("#erroCaixa", c).textContent = t; $("#erroCaixa", c).hidden = false; return false; };
    const motivo = $("#motivoRapida", c).value.trim();
    if (!motivo) return erro("Escreva o motivo.");
    try { await Fomito.caixa.desfazerRapida(id, motivo); } catch (err) { return erro(err.message); }
    toast("Venda rápida desfeita", "fechar");
  });
}

/* ---------- Caixa do dia (fase 2 do caixa novo) ----------
   Enxuto, do jeito que o Lucas e o Miguel pediram: quanto ABRIU, o que ENTROU, o que SAIU e quanto
   DEVERIA TER na gaveta agora. Os números vêm do caixa novo (Fomito.estado.caixa.novo), em centavos.
   O troco não aparece aqui: fica só no pedido e na notinha. */
const reaisC = (c) => moeda((Number(c) || 0) / 100);
const novoCaixa = () => Fomito.caixa.estado().novo || { gaveta: {}, bolsas: [], hoje: {}, ultimos: [] };
const ORIGEM_CURTA = { manual: "Lançamento", venda: "Venda", repasse: "Repasse", ajuste_abertura: "Ajuste na abertura", ajuste_fechamento: "Ajuste no fechamento", saldo_inicial: "Saldo inicial", estorno: "Estorno" };

/* A bolsa de uma pessoa no caixa novo */
const bolsaNova = (tipo, nome) => novoCaixa().bolsas.find((b) => b.tipo === tipo && b.pessoa === nome) || null;
/* Precisa conferir: aberta com dinheiro ou com algum movimento */
const bolsaPendente = (b) => !!b && b.aberta && (b.saldo !== 0 || b.qtd > 0);

function tagBolsa(b) {
  if (!b) return `<span class="tag tag--cinza">Sem bolsa</span>`;
  if (b.aberta) return bolsaPendente(b) ? `<span class="tag tag--laranja">A conferir</span>` : `<span class="tag tag--cinza">Aberta</span>`;
  if (!b.ultima) return `<span class="tag tag--cinza">Fechada</span>`;
  return b.ultima.diferenca ? `<span class="tag tag--amarelo">Conferida · ${b.ultima.diferenca < 0 ? "faltou" : "sobrou"} ${reaisC(Math.abs(b.ultima.diferenca))}</span>` : `<span class="tag tag--verde">Conferida</span>`;
}

/* Lista curta das bolsas: quem está com bolsa, quanto tem e se já foi conferida */
function blocoBolsasNovo() {
  const equipe = Fomito.sessao.usuarios().filter((u) => u.perfil === "motoboy" || u.perfil === "garcom");
  const linhas = [];
  for (const u of equipe) linhas.push({ tipo: u.perfil, nome: u.nome, b: bolsaNova(u.perfil, u.nome) });
  for (const b of novoCaixa().bolsas) if (!linhas.some((l) => l.tipo === b.tipo && l.nome === b.pessoa)) linhas.push({ tipo: b.tipo, nome: b.pessoa, b });
  if (!linhas.length) return "";
  const pendentes = linhas.filter((l) => bolsaPendente(l.b)).length;
  return `
    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>Bolsas</h3><span class="pequeno suave">Cada motoboy (e garçom com pochete) tem a sua bolsa. O troco sai da gaveta e, na conferência, o dinheiro volta para ela.</span></div>${pendentes ? `<span class="tag tag--laranja">${pendentes} a conferir</span>` : ""}</div>
      <div class="bolsas-lista">
        ${linhas.map(({ tipo, nome, b }) => {
          const chave = chaveBolsa(tipo, nome);
          const acoes = b?.aberta
            ? `<button class="btn btn--contorno btn--sm" data-troco-bolsa="${chave}">Troco</button><button class="btn btn--primario btn--sm" data-conferir-bolsa="${chave}">${icone("check", "ic--sm")} Conferir</button>`
            : `<button class="btn btn--contorno btn--sm" data-troco-bolsa="${chave}">${icone("mais", "ic--sm")} ${tipo === "garcom" && !b ? "Dar bolsa" : "Abrir bolsa"}</button>`;
          const detalhe = b?.aberta
            ? `levou ${reaisC(b.troco)} de troco${b.vendas ? ` · ${b.vendas} ${b.vendas === 1 ? "recebimento" : "recebimentos"}` : ""}`
            : b?.ultima ? `conferida por ${b.ultima.por || "-"} às ${horaCaixa(b.ultima.em)}${b.ultima.passouGaveta ? ` · ${reaisC(b.ultima.passouGaveta)} foram para a gaveta` : ""}`
              : tipo === "garcom" ? "sem bolsa: as mesas dele entram na gaveta" : "abra a bolsa para ele sair para entrega";
          return `
            <div class="bolsa-item">
              <span class="avatar-mini">${iniciaisCaixa(nome)}</span>
              <div class="pilha bolsa-item__nome"><span class="forte">${escDia(nome)} <span class="pequeno fraco">${tipo === "garcom" ? "garçom" : "motoboy"}</span></span><span class="pequeno fraco">${detalhe}</span></div>
              <div class="pilha bolsa-item__saldo"><span class="pequeno fraco">Tem na bolsa</span><b class="num">${reaisC(b?.saldo || 0)}</b></div>
              ${tagBolsa(b)}
              <div class="linha bolsa-item__acoes">${acoes}</div>
            </div>`;
        }).join("")}
      </div>
    </div>`;
}

/* As últimas movimentações do dia (de todos os caixas que a pessoa vê), com "Ver todas" */
function blocoUltimos() {
  const lista = novoCaixa().ultimos || [];
  return `
    <div class="card painel-card">
      <div class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>Últimas movimentações</h3><span class="pequeno suave">O que entrou e saiu agora há pouco, em cada caixa.</span></div><button class="btn btn--contorno btn--sm" data-ver-movimentacoes>Ver todas ${icone("seta", "ic--sm")}</button></div>
      <div class="ultimos-movs">
        ${lista.map((m) => `
          <div class="ultimo-mov">
            <span class="pequeno fraco num">${horaCaixa(m.criadoEm)}</span>
            <div class="pilha" style="gap:0;min-width:0;flex:1"><span class="ultimo-mov__desc">${escDia(m.descricao || m.categoria || ORIGEM_CURTA[m.origem])}</span><span class="pequeno fraco">${escDia(m.caixaNome)} · ${escDia(m.categoria || ORIGEM_CURTA[m.origem])}</span></div>
            <b class="num ${m.direcao === "saida" ? "valor-saida" : "valor-entrada"}">${m.direcao === "saida" ? "−" : "+"} ${reaisC(m.valor)}</b>
          </div>`).join("") || `<div class="suave pequeno" style="padding:16px 0;text-align:center">Nada lançado hoje ainda.</div>`}
      </div>
    </div>`;
}

function caixaAberto(cx) {
  const n = novoCaixa();
  const g = n.gaveta || {};
  const s = g.sessao || { abriuCom: cx.fundo * 100 || 0, entrou: 0, saiu: 0, diferencaAbertura: 0 };
  const r = Fomito.caixa.resumo(cx);
  const turno = Fomito.turno.situacao();
  const correcoes = Fomito.caixa.correcoes(cx);
  const grupos = gruposMovimentos(cx.movimentos);
  const doTipo = {
    todas: () => true,
    comanda: (x) => x.tipo === "comanda",
    entrega: (x) => x.tipo === "entrega",
    balcao: (x) => x.tipo === "balcao",
    rapida: (x) => x.tipo === "rapida",
    corrigidos: (x) => x.corrigido,
    ajustes: (x) => !!x.ajuste,
  };
  const vendas = grupos.filter((x) => x.tipo !== "sangria" && x.tipo !== "suprimento");
  if (!doTipo[filtroCaixa]) filtroCaixa = "todas";
  const lista = vendas.filter((x) => doTipo[filtroCaixa](x));
  const conta = (f) => vendas.filter(doTipo[f]).length;
  const filtrosTipo = [["todas", "Tudo"], ["comanda", "Mesas"], ["entrega", "Entregas"], ["balcao", "Balcão"], ["rapida", "Vendas rápidas"], ["corrigidos", "Corrigidos"], ["ajustes", "Com desconto"]].filter(([id]) => id === "todas" || conta(id));
  const abertas = Fomito.comandas.abertas();
  const difAbertura = s.diferencaAbertura || 0;

  return `
    <div class="card caixa-status">
      <span class="caixa-status__icone">${icone("dinheiro")}</span>
      <div class="pilha" style="gap:2px;flex:1;min-width:0">
        <span class="linha" style="gap:8px;flex-wrap:wrap"><b>Caixa aberto</b>${turno.caixa === "atrasado" ? `<span class="tag tag--vermelho">De ${turno.diaDoCaixa}</span>` : `<span class="tag tag--verde">Aberto</span>`}${tagDiasJuntos(cx)}</span>
        <span class="pequeno suave">Desde ${dataCaixa(cx.abertoEm)}, ${horaCaixa(cx.abertoEm)} · aberto por ${escDia(cx.por)}${cx.dias?.length > 1 ? ` · junta os dias ${diasDoCaixa(cx)}: fecha tudo de uma vez` : ""}</span>
        ${turno.caixa === "atrasado" ? `<span class="pequeno" style="color:var(--vermelho-escuro)">Não foi fechado. Para aceitar pedidos hoje, feche este caixa e abra um novo, ou junte com o de hoje.</span>` : ""}
      </div>
      <div class="linha" style="gap:8px;flex-wrap:wrap">
        ${turno.caixa === "atrasado" ? `<button class="btn btn--contorno btn--sm" data-turno="juntar">${icone("mais", "ic--sm")} Juntar com o de hoje</button>` : ""}
        <button class="btn btn--secundario btn--sm" data-venda-rapida>${icone("doces", "ic--sm")} Venda rápida</button>
        <button class="btn btn--contorno btn--sm" data-lancar-despesa>${icone("menos", "ic--sm")} Lançar despesa</button>
        <button class="btn btn--contorno btn--sm btn--duas-linhas" data-movimento="sangria">${icone("cadeado", "ic--sm")} <span>Levar ao cofre<small>sangria</small></span></button>
        <button class="btn btn--contorno btn--sm btn--duas-linhas" data-movimento="suprimento">${icone("mais", "ic--sm")} <span>Trazer troco<small>suprimento</small></span></button>
        <button class="btn btn--primario btn--sm" data-fechar-caixa>${icone("cadeado", "ic--sm")} Fechar caixa</button>
      </div>
    </div>

    <div class="kpis kpis--gaveta">
      <div class="card kpi"><div class="kpi__rotulo">Abriu com${icone("relogio")}</div><div class="kpi__valor">${reaisC(s.abriuCom)}</div><span class="variacao">${difAbertura ? `contado na abertura · ${difAbertura < 0 ? "faltou" : "sobrou"} ${reaisC(Math.abs(difAbertura))}` : "contado na abertura"}</span></div>
      <div class="card kpi"><div class="kpi__rotulo">Entrou${icone("mais")}</div><div class="kpi__valor valor-entrada">${reaisC(s.entrou)}</div><span class="variacao">dinheiro das vendas, troco trazido e acerto das bolsas</span></div>
      <div class="card kpi"><div class="kpi__rotulo">Saiu${icone("menos")}</div><div class="kpi__valor valor-saida">${reaisC(s.saiu)}</div><span class="variacao">levado ao cofre, despesas e troco das bolsas</span></div>
      <div class="card kpi kpi--destaque"><div class="kpi__rotulo">Deveria ter agora${icone("dinheiro")}</div><div class="kpi__valor">${reaisC(g.saldo)}</div><span class="variacao">na ${escDia(g.nome || "gaveta")}</span></div>
    </div>
    <div class="caixa-dia-linha pequeno">
      <span><b>Vendas do dia</b> ${moeda(r.vendas)}${r.rapidas.qtd ? ` <span class="fraco">+ vendas rápidas ${moeda(r.rapidas.total)}</span>` : ""}</span>
      <span>${icone("pix", "ic--sm")} Pix ${reaisC(n.hoje?.pix)} <span class="fraco">na Conta Pix / Banco</span></span>
      <span>${icone("cartao", "ic--sm")} Cartão ${reaisC(n.hoje?.cartao)} <span class="fraco">na Maquininha</span></span>
      ${r.ajustes.descontos ? `<span class="texto-desconto">${icone("editar", "ic--sm")} ${moeda(r.ajustes.descontos)} de desconto</span>` : ""}
    </div>

    ${blocoBolsasNovo()}
    ${blocoUltimos()}
    ${abertas.length ? `<div class="aviso">${icone("mesa", "ic--sm")}<span>${abertas.length} ${abertas.length > 1 ? "mesas com comanda aberta" : "mesa com comanda aberta"} (${moeda(abertas.reduce((t, c) => t + Fomito.comandas.total(c), 0))}). Entram no caixa quando a conta for fechada.</span></div>` : ""}

    <details class="card painel-card pagamentos-dia" ${abertosCaixa.has("pagamentos") ? "open" : ""} data-pagamentos-dia>
      <summary class="painel-card__topo"><div class="pilha" style="gap:2px"><h3>Pagamentos do dia</h3><span class="pequeno suave">${vendas.length} ${vendas.length === 1 ? "pagamento" : "pagamentos"} · para conferir e corrigir (ex.: era Pix, mas marcaram cartão)</span></div><span class="ver-dia">Abrir ${icone("seta", "ic--sm")}</span></summary>
      <nav class="filtros">${filtrosTipo.map(([id, nome]) => `<button class="filtro ${filtroCaixa === id ? "ativo" : ""}" data-filtro-caixa="${id}">${nome} <small>${id === "todas" ? vendas.length : conta(id)}</small></button>`).join("")}</nav>
      <div class="movs">
        ${lista.map(cartaoMovimento).join("") || `<div class="suave pequeno" style="text-align:center;padding:24px">Nenhum pagamento neste filtro.</div>`}
      </div>
      <p class="pequeno fraco">Corrigir não apaga nada: o lançamento errado fica cancelado no caixa, com o motivo, e o certo entra no lugar.</p>
      ${blocoCorrecoes(correcoes)}
    </details>`;
}

/* "hoje às 02:40", "ontem às 23:10" ou "29/11 às 23:10" */
function diaHoraCurta(ms) {
  const d = new Date(ms), h = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  const dias = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(ms).setHours(0, 0, 0, 0)) / 864e5);
  return dias === 0 ? `hoje às ${h}` : dias === 1 ? `ontem às ${h}` : `em ${d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" })} às ${h}`;
}

function caixaFechado() {
  const g = novoCaixa().gaveta || {};
  return `
    <div class="card caixa-status caixa-status--fechado">
      <span class="caixa-status__icone">${icone("cadeado")}</span>
      <div class="pilha" style="gap:2px;flex:1;min-width:0">
        <span class="linha" style="gap:8px"><b>Caixa fechado</b><span class="tag tag--cinza">Fechado</span></span>
        <span class="pequeno suave">${g.ultima ? `Último fechamento ${diaHoraCurta(g.ultima.em)}: ${g.ultima.diferenca ? `${g.ultima.diferenca < 0 ? "faltou" : "sobrou"} ${reaisC(Math.abs(g.ultima.diferenca))}` : "bateu"} na gaveta. ` : ""}Ficou ${reaisC(g.saldo)} na gaveta. Enquanto estiver fechado, o cliente continua pedindo, mas ninguém da loja aceita, serve ou manda para entrega.</span>
      </div>
      <button class="btn btn--primario" data-abrir-caixa>${icone("dinheiro", "ic--sm")} Abrir caixa</button>
    </div>
    ${blocoBolsasNovo()}`;
}

/* Resultado da conferência na hora em que digita: Bateu / Está faltando / Está sobrando (centavos) */
function blocoResultado(contadoC, esperadoC, vazio) {
  if (contadoC == null) return `<div class="troco-painel">${icone("info", "ic--sm")} ${vazio}</div>`;
  const d = contadoC - esperadoC;
  return !d
    ? `<div class="diferenca diferenca--ok"><span>Bateu</span><strong>${reaisC(0)}</strong></div>`
    : `<div class="diferenca ${d < 0 ? "diferenca--falta" : "diferenca--sobra"}"><span>${d < 0 ? "Faltou" : "Sobrou"}</span><strong>${reaisC(Math.abs(d))}</strong></div>`;
}
const centCampo = (el) => (el && el.value.trim() !== "" ? Math.round(formatoDinheiro(el.value) * 100) : null);
const campoC = (c) => ((Number(c) || 0) / 100).toFixed(2).replace(".", ",");

/* Contagem por cédula (opcional): soma e preenche o contado */
const FACES = [["200", "R$ 200"], ["100", "R$ 100"], ["50", "R$ 50"], ["20", "R$ 20"], ["10", "R$ 10"], ["5", "R$ 5"], ["2", "R$ 2"], ["1", "R$ 1"], ["0.5", "50 cent."], ["0.25", "25 cent."], ["0.1", "10 cent."], ["0.05", "5 cent."]];
const blocoCedulas = () => `
  <details class="cedulas" data-cedulas>
    <summary class="pequeno">${icone("dinheiro", "ic--sm")} Contar por cédula e moeda <span class="fraco">(opcional)</span></summary>
    <div class="cedulas__grade">${FACES.map(([f, nome]) => `<label class="cedula"><span>${nome}</span><input class="input" inputmode="numeric" data-face="${f}" placeholder="0" aria-label="Quantidade de ${nome}"></label>`).join("")}</div>
    <span class="pequeno fraco" data-soma-cedulas>Digite quantas de cada. O total vai para o contado.</span>
  </details>`;
function lerCedulas(c) {
  const lista = {};
  let soma = 0;
  c.querySelectorAll("[data-face]").forEach((i) => {
    const q = parseInt(i.value, 10);
    if (q > 0) { lista[i.dataset.face] = q; soma += Math.round(Number(i.dataset.face) * 100) * q; }
  });
  return Object.keys(lista).length ? { lista, soma } : null;
}

async function janelaTrocoBolsa(tipo, nome) {
  const b = bolsaNova(tipo, nome);
  const garcom = tipo === "garcom";
  const tem = b?.saldo || 0;
  const atual = b?.aberta ? b.troco : tem;
  const camada = janelaCaixa(b?.aberta ? `Troco da bolsa de ${nome}` : garcom && !b ? `Bolsa própria para ${nome}` : `Abrir a bolsa de ${nome}`, `
    <p class="suave pequeno">${garcom ? "O garçom anda com pochete e maquininha próprias: as mesas que ele fechar ficam na bolsa dele (não na gaveta) até a conferência." : "Quanto o motoboy sai levando de troco."} ${b?.aberta ? "" : `Já tem <b>${reaisC(tem)}</b> na bolsa.`} A diferença sai da gaveta (ou volta para ela).</p>
    <div class="campo"><label for="trocoBolsa">Troco que leva <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="trocoBolsa" class="input" inputmode="decimal" value="${campoC(atual)}"></div></div>
    <div id="trocoDaGaveta"></div>
    <p class="form-erro" id="erroCaixa" hidden></p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} ${b?.aberta ? "Salvar troco" : "Abrir bolsa"}</button>`,
  async (c) => {
    const erro = (t) => { $("#erroCaixa", c).textContent = t; $("#erroCaixa", c).hidden = false; return false; };
    const troco = centCampo($("#trocoBolsa", c));
    if (troco == null) return erro("Informe o troco (pode ser R$ 0,00).");
    try { await Fomito.acao("POST", `/caixa/${tipo}`, { nome, fundo: troco / 100 }); } catch (err) { return erro(err.message); }
    toast(`Bolsa de ${nome}: ${reaisC(troco)} de troco`, "dinheiro");
  },
  (c) => mostrarDaGaveta(c));
  const mostrarDaGaveta = (c) => {
    const troco = centCampo($("#trocoBolsa", c)) ?? atual;
    const d = troco - atual;
    $("#trocoDaGaveta", c).innerHTML = !d ? "" : `<div class="troco-painel">${icone("dinheiro", "ic--sm")} ${d > 0 ? `Sai ${reaisC(d)} da gaveta para a bolsa.` : `Volta ${reaisC(-d)} da bolsa para a gaveta.`}</div>`;
  };
  mostrarDaGaveta(camada);
}

/* Conferência da bolsa: conta o dinheiro, vê se bateu e o que não fica de troco vai para a gaveta */
function janelaConferirBolsa(tipo, nome) {
  const b = bolsaNova(tipo, nome);
  const cx = Fomito.caixa.aberto();
  const velha = doTipo(Fomito.caixa.resumo(cx), tipo)[nome] || { credito: 0, debito: 0, pix: 0 };
  const esperado = b?.saldo || 0;
  const temCartao = velha.credito + velha.debito > 0;
  const esp = { credito: velha.credito, debito: velha.debito };
  const meus = cx.movimentos.filter((m) => { const d = Fomito.contasCaixa.destino(cx, m); return d && d.tipo === tipo && d.nome === nome; });
  janelaCaixa(`Conferir a bolsa de ${nome}`, `
    <div class="conferir-bloco">
      <span class="conferir-bloco__titulo">${icone("dinheiro", "ic--sm")} Dinheiro na bolsa</span>
      <div class="conferencia">
        <div class="entre"><span>Troco que levou</span><span class="num">${reaisC(b?.troco || 0)}</span></div>
        <div class="entre"><span>+ Recebido em dinheiro</span><span class="num">${reaisC(Math.max(0, esperado - (b?.troco || 0)))}</span></div>
        <div class="entre conferencia__total"><span>Deveria ter na bolsa</span><span class="num">${reaisC(esperado)}</span></div>
      </div>
      <div class="campo"><label for="contadoBolsa">Contado na bolsa <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="contadoBolsa" class="input" inputmode="decimal" placeholder="0,00"></div></div>
      <div id="resultadoBolsa">${blocoResultado(null, 0, "Conte o dinheiro da bolsa e digite o valor.")}</div>
      <div class="campo"><label for="ficaBolsa">Fica na bolsa <span class="fraco">(troco para o próximo turno)</span></label><div class="campo-moeda"><span>R$</span><input id="ficaBolsa" class="input" inputmode="decimal" value="${campoC(b?.troco || 0)}"></div></div>
      <div id="vaiGaveta"></div>
    </div>
    ${temCartao ? blocoMaquininha(esp, "bolsa", `Maquininha de ${nome.split(" ")[0]}`) : ""}
    ${meus.some((m) => m.ajuste?.diferenca) ? `<p class="pequeno fraco">${icone("editar", "ic--sm")} ${tagsAjuste(totaisAjuste(meus.filter((m) => m.ajuste?.diferenca)))} O que deveria ter já conta o valor cobrado de verdade.</p>` : ""}
    ${velha.pix ? `<p class="pequeno fraco">${icone("pix", "ic--sm")} Pix ${moeda(velha.pix)}: caiu direto na conta.</p>` : ""}
    <div class="campo"><label for="obsBolsa">Motivo <span class="fraco">(obrigatório se não bater)</span></label><input id="obsBolsa" class="input" maxlength="300" placeholder="Ex.: troco errado no pedido #1004"></div>
    <p class="form-erro" id="erroCaixa" hidden></p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} Conferir bolsa</button>`,
  async (c) => {
    const erro = (t) => { $("#erroCaixa", c).textContent = t; $("#erroCaixa", c).hidden = false; return false; };
    const contado = centCampo($("#contadoBolsa", c));
    if (contado == null) return erro("Informe quanto dinheiro tem na bolsa.");
    const fica = centCampo($("#ficaBolsa", c)) ?? 0;
    if (fica > contado) return erro("Não dá para ficar na bolsa mais do que foi contado.");
    const credito = temCartao ? valorCampo($("#bolsaCredito", c)) : 0;
    const debito = temCartao ? valorCampo($("#bolsaDebito", c)) : 0;
    if (temCartao && (credito == null || debito == null)) return erro("Digite o crédito e o débito do extrato da maquininha (pode ser 0,00).");
    const obs = $("#obsBolsa", c).value.trim();
    const bateu = contado === esperado && Math.abs(credito - esp.credito) < 0.005 && Math.abs(debito - esp.debito) < 0.005;
    if (!bateu && !obs) return erro("Não bateu: escreva o motivo.");
    try { await Fomito.acao("POST", `/caixa/${tipo}/fechar`, { nome, contado: contado / 100, credito, debito, obs, fica: fica / 100 }); }
    catch (err) { return erro(err.message); }
    toast(bateu ? `Bolsa de ${nome} bateu` : `Bolsa de ${nome} conferida com diferença`, "check");
  },
  (c) => {
    const contado = centCampo($("#contadoBolsa", c));
    $("#resultadoBolsa", c).innerHTML = blocoResultado(contado, esperado, "Conte o dinheiro da bolsa e digite o valor.");
    const fica = centCampo($("#ficaBolsa", c)) ?? 0;
    $("#vaiGaveta", c).innerHTML = contado == null ? "" : fica > contado ? `<div class="diferenca diferenca--falta"><span>Fica mais do que tem</span><strong>${reaisC(fica - contado)}</strong></div>`
      : `<div class="troco-painel">${icone("dinheiro", "ic--sm")} Vai para a gaveta: <b>${reaisC(contado - fica)}</b></div>`;
    if (temCartao) $("#bolsaDifCartao", c).innerHTML = diferencaMaquininha(c, esp, "bolsa");
  });
}

function janelaAbrir() {
  const n = novoCaixa();
  const esperado = n.gaveta?.saldo || 0;
  const equipe = (perfil) => Fomito.sessao.usuarios().filter((u) => u.perfil === perfil).map((u) => u.nome);
  const motoboys = equipe("motoboy"), garcons = equipe("garcom");
  const temNaBolsa = (tipo, nome) => bolsaNova(tipo, nome)?.saldo || 0;
  /* Quem ficou com dinheiro na bolsa já vem marcado, com o valor que está nela */
  const linha = (tipo, nome) => {
    const tem = temNaBolsa(tipo, nome);
    return `
      <label class="garcom-linha">
        <input type="checkbox" data-abrir-bolsa="${escAttr(`${tipo}|${nome}`)}" ${tem > 0 ? "checked" : ""}>
        <span><span class="forte">${escDia(nome)}</span><br><span class="pequeno fraco">${tem ? `Tem ${reaisC(tem)} na bolsa` : "Bolsa vazia"}</span></span>
        <div class="campo-moeda"><span>R$</span><input class="input" inputmode="decimal" data-troco="${escAttr(`${tipo}|${nome}`)}" data-tem="${tem}" value="${campoC(tem)}" aria-label="Troco de ${escAttr(nome)}" ${tem > 0 ? "" : "disabled"}></div>
      </label>`;
  };
  janelaCaixa("Abrir caixa", `
    <div class="abrir-bloco">
      <span class="abrir-bloco__titulo">${icone("dinheiro", "ic--sm")} Gaveta do balcão</span>
      <div class="conferencia"><div class="entre conferencia__total"><span>Deveria ter <span class="fraco pequeno">(o que ficou no último fechamento)</span></span><span class="num">${reaisC(esperado)}</span></div></div>
      <div class="campo"><label for="contadoAbrir">Contado na gaveta <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="contadoAbrir" class="input" inputmode="decimal" placeholder="0,00"></div></div>
      <div id="resultadoAbrir">${blocoResultado(null, 0, "Conte o dinheiro da gaveta e digite o valor.")}</div>
      <div class="campo" id="motivoAbrirCampo" hidden><label for="motivoAbrir">Motivo da diferença <span class="obrigatorio">*</span></label><input id="motivoAbrir" class="input" maxlength="200" placeholder="Ex.: o dono deixou mais troco"></div>
    </div>
    ${motoboys.length ? `
    <div class="abrir-bloco">
      <span class="abrir-bloco__titulo">${icone("entrega", "ic--sm")} Bolsas dos motoboys</span>
      <p class="suave pequeno">Marque quem sai para entregar hoje e o troco que leva. Se levar mais do que tem na bolsa, a diferença sai da gaveta. Só sai para entrega quem tiver a bolsa aberta.</p>
      <div class="pilha" style="gap:8px">${motoboys.map((m) => linha("motoboy", m)).join("")}</div>
    </div>` : ""}
    ${garcons.length ? `
    <div class="abrir-bloco">
      <span class="abrir-bloco__titulo">${icone("mesa", "ic--sm")} Garçons com bolsa própria</span>
      <p class="suave pequeno">Marque só quem anda com pochete e maquininha própria. Quem não for marcado recebe as mesas na gaveta.</p>
      <div class="pilha" style="gap:8px">${garcons.map((g) => linha("garcom", g)).join("")}</div>
    </div>` : ""}
    <div id="daGavetaAbrir"></div>
    <p class="form-erro" id="erroCaixa" hidden></p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} Abrir caixa</button>`,
  async (c) => {
    const erro = (t) => { $("#erroCaixa", c).textContent = t; $("#erroCaixa", c).hidden = false; return false; };
    const contado = centCampo($("#contadoAbrir", c));
    if (contado == null) return erro("Informe quanto tem na gaveta (pode ser R$ 0,00).");
    const motivo = $("#motivoAbrir", c).value.trim();
    if (contado !== esperado && !motivo) return erro("O contado não bate com o que deveria ter: escreva o motivo.");
    const motoboysAbrir = {}, garconsAbrir = {};
    c.querySelectorAll("[data-abrir-bolsa]").forEach((x) => {
      if (!x.checked) return;
      const [tipo, ...nome] = x.dataset.abrirBolsa.split("|");
      const v = formatoDinheiro(c.querySelector(`[data-troco="${CSS.escape(x.dataset.abrirBolsa)}"]`).value);
      (tipo === "garcom" ? garconsAbrir : motoboysAbrir)[nome.join("|")] = v;
    });
    try { await Fomito.caixa.abrir({ contado: contado / 100, motivo, motoboys: motoboysAbrir, garcons: garconsAbrir }); } catch (err) { return erro(err.message); }
    const qtd = Object.keys(motoboysAbrir).length + Object.keys(garconsAbrir).length;
    toast(`Caixa aberto com ${reaisC(contado)} na gaveta${qtd ? ` e ${qtd} bolsa${qtd > 1 ? "s" : ""}` : ""}`, "dinheiro");
  },
  (c, e) => {
    const g = e?.target?.closest?.("[data-abrir-bolsa]");
    if (g) {
      const campo = c.querySelector(`[data-troco="${CSS.escape(g.dataset.abrirBolsa)}"]`);
      campo.disabled = !g.checked;
    }
    const contado = centCampo($("#contadoAbrir", c));
    $("#resultadoAbrir", c).innerHTML = blocoResultado(contado, esperado, "Conte o dinheiro da gaveta e digite o valor.");
    $("#motivoAbrirCampo", c).hidden = contado == null || contado === esperado;
    /* Quanto sai da gaveta para as bolsas */
    let sai = 0;
    c.querySelectorAll("[data-abrir-bolsa]").forEach((x) => {
      if (!x.checked) return;
      const campo = c.querySelector(`[data-troco="${CSS.escape(x.dataset.abrirBolsa)}"]`);
      sai += Math.round(formatoDinheiro(campo.value) * 100) - Number(campo.dataset.tem);
    });
    $("#daGavetaAbrir", c).innerHTML = sai ? `<div class="troco-painel">${icone("dinheiro", "ic--sm")} ${sai > 0 ? `Sai ${reaisC(sai)} da gaveta para as bolsas` : `Volta ${reaisC(-sai)} das bolsas para a gaveta`}${contado != null ? `: a gaveta fica com ${reaisC(contado - sai)}.` : "."}</div>` : "";
  });
}

/* Levar ao cofre (sangria) e trazer troco (suprimento): repasse entre a gaveta e o cofre (o administrador pode escolher outro caixa) */
async function janelaMovimento(tipo) {
  const sangria = tipo === "sangria";
  const gaveta = novoCaixa().gaveta || {};
  let outros = [];
  try { outros = (await Fomito.api("GET", "/financeiro/contas")).contas.filter((k) => k.ativo && !["gaveta", "bolsa"].includes(k.papel) && (ehAdmin || k.papel === "cofre")); } catch { /* o atendente pode não ver o cofre: usa o cofre mesmo */ }
  const cofre = outros.find((k) => k.papel === "cofre");
  const escolha = ehAdmin && outros.length > 1
    ? `<div class="campo"><label for="contaMov">${sangria ? "Levar para" : "Trazer de"}</label><select id="contaMov" class="input">${outros.map((k) => `<option value="${k.id}" ${k === cofre ? "selected" : ""}>${escDia(k.nome)} · ${reaisC(k.saldo)}</option>`).join("")}</select></div>`
    : "";
  janelaCaixa(sangria ? "Levar ao cofre" : "Trazer troco", `
    <p class="suave pequeno">${sangria ? `Dinheiro que sai da gaveta para guardar (sangria). Não é despesa: só muda de lugar. Agora deveria ter ${reaisC(gaveta.saldo)} na gaveta.` : `Dinheiro que vem do cofre para a gaveta, para dar troco (suprimento).${cofre ? ` O cofre tem ${reaisC(cofre.saldo)}.` : ""}`}</p>
    ${escolha}
    <div class="campo"><label for="valorMov">Valor <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="valorMov" class="input" inputmode="decimal" placeholder="0,00"></div></div>
    <div class="campo"><label for="motivoMov">Descrição <span class="fraco">(opcional)</span></label><input id="motivoMov" class="input" maxlength="80" placeholder="${sangria ? "Ex.: guardar as notas grandes" : "Ex.: moedas para troco"}"></div>
    <p class="form-erro" id="erroCaixa" hidden></p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} ${sangria ? "Levar ao cofre" : "Trazer troco"}</button>`,
  async (c) => {
    const valor = formatoDinheiro($("#valorMov", c).value);
    const erro = (t) => { $("#erroCaixa", c).textContent = t; $("#erroCaixa", c).hidden = false; return false; };
    if (valor <= 0) return erro("Informe o valor.");
    if (sangria && Math.round(valor * 100) > (gaveta.saldo || 0)) return erro(`Não há ${moeda(valor)} na gaveta (deveria ter ${reaisC(gaveta.saldo)}).`);
    try { await Fomito.caixa.registrar({ tipo, ref: $("#motivoMov", c).value.trim(), valor, conta: $("#contaMov", c)?.value || null }); } catch (err) { return erro(err.message); }
    toast(`${moeda(valor)} ${sangria ? "levados ao cofre" : "trazidos para a gaveta"}`, "dinheiro");
  });
}

function janelaFechar() {
  const cx = Fomito.caixa.aberto();
  const r = Fomito.caixa.resumo(cx);
  /* Antes de tudo (ajuste 78): nenhum pedido ou mesa sem encerrar. Pedido esquecido = dinheiro fora da conta */
  if (janelaPendentesDoCaixa()) return;
  /* Depois as bolsas: quem trabalhou com bolsa confere antes de fechar a gaveta */
  const pendentes = novoCaixa().bolsas.filter(bolsaPendente);
  if (pendentes.length) {
    janelaCaixa("Fechar caixa", `
      <div class="aviso aviso--bolsas">${icone("info", "ic--sm")}<span><b>Antes de fechar, confira ${pendentes.length > 1 ? "as bolsas" : "a bolsa"}.</b> O dinheiro de quem trabalhou com bolsa volta para a gaveta na conferência.</span></div>
      <div class="pilha" style="gap:8px">${pendentes.map((b) => `<div class="pendente-linha"><span class="avatar-mini">${iniciaisCaixa(b.pessoa)}</span><div class="pilha" style="gap:0;flex:1;min-width:0"><span class="forte">${escDia(b.pessoa)}</span><span class="pequeno fraco">${b.tipo === "garcom" ? "Garçom" : "Motoboy"} · tem ${reaisC(b.saldo)} na bolsa</span></div><button class="btn btn--primario btn--sm" data-conferir-agora="${chaveBolsa(b.tipo, b.pessoa)}">Conferir</button></div>`).join("")}</div>
      <button class="btn btn--primario btn--bloco" disabled>${icone("cadeado", "ic--sm")} Fechar caixa</button>`, () => false)
      .addEventListener("click", (e) => {
        const k = e.target.closest("[data-conferir-agora]");
        if (!k) return;
        e.target.closest(".sobreposicao").remove();
        const [tipo, ...nome] = k.dataset.conferirAgora.split("|");
        janelaConferirBolsa(tipo, nome.join("|"));
      });
    return;
  }
  const g = novoCaixa().gaveta || {};
  const s = g.sessao || { abriuCom: 0, entrou: 0, saiu: 0 };
  const esperado = g.saldo || 0;
  const esp = r.cartoesEsperado;
  const temCartao = esp.credito + esp.debito > 0;
  const turno = Fomito.turno.situacao();
  const titulo = cx.dias?.length > 1 ? `Fechar caixa · ${cx.dias.length} dias juntos` : turno.caixa === "atrasado" ? `Fechar o caixa de ${turno.diaDoCaixa.replace(/^ontem \((.*)\)$/, "ontem")}` : "Fechar caixa";
  janelaCaixa(titulo, `
    ${cx.dias?.length > 1 ? `<div class="aviso aviso--convenio">${icone("info", "ic--sm")}<span>Este caixa junta os dias <b>${diasDoCaixa(cx)}</b> e fecha os dois de uma vez.</span></div>` : ""}
    ${turno.caixa === "atrasado" ? `<div class="aviso">${icone("info", "ic--sm")}<span>Este caixa é de <b>${turno.diaDoCaixa}</b>. Depois de fechar, abra o caixa de hoje para aceitar os pedidos.</span></div>` : ""}
    <div class="conferir-bloco">
      <span class="conferir-bloco__titulo">${icone("dinheiro", "ic--sm")} Dinheiro na gaveta</span>
      <div class="conferencia">
        <div class="entre"><span>Abriu com</span><span class="num">${reaisC(s.abriuCom)}</span></div>
        <div class="entre"><span>+ Entrou</span><span class="num">${reaisC(s.entrou)}</span></div>
        <div class="entre"><span>− Saiu</span><span class="num valor-saida">${reaisC(s.saiu)}</span></div>
        <div class="entre conferencia__total"><span>Deveria ter</span><span class="num">${reaisC(esperado)}</span></div>
      </div>
      <div class="campo"><label for="contado">Contado na gaveta <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="contado" class="input" inputmode="decimal" placeholder="0,00"></div></div>
      ${blocoCedulas()}
      <div id="diferencaCaixa">${blocoResultado(null, 0, "Conte o dinheiro da gaveta e digite o valor.")}</div>
    </div>
    ${temCartao ? blocoMaquininha(esp, "caixa", "Maquininha do caixa") : `<p class="pequeno fraco">${icone("cartao", "ic--sm")} Nenhum cartão na maquininha do caixa hoje.</p>`}
    <div class="campo"><label for="obsCaixa">Motivo <span class="fraco">(obrigatório se algo não bater)</span></label><input id="obsCaixa" class="input" maxlength="300" placeholder="Ex.: troco errado na mesa 5"></div>
    <div class="conferir-bloco">
      <span class="conferir-bloco__titulo">${icone("cadeado", "ic--sm")} Levar ao cofre agora <span class="fraco pequeno">(opcional)</span></span>
      <div class="campo"><label for="levarCofre">Quanto vai para o cofre</label><div class="campo-moeda"><span>R$</span><input id="levarCofre" class="input" inputmode="decimal" placeholder="0,00"></div></div>
      <div id="ficaGaveta" class="pequeno fraco">O que ficar na gaveta é o troco de amanhã: a próxima abertura já começa com esse valor.</div>
    </div>
    <p class="form-erro" id="erroCaixa" hidden></p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("cadeado", "ic--sm")} Fechar caixa</button>`,
  async (c) => {
    const erro = (t) => { $("#erroCaixa", c).textContent = t; $("#erroCaixa", c).hidden = false; return false; };
    const contado = centCampo($("#contado", c));
    if (contado == null) return erro("Informe quanto dinheiro tem na gaveta.");
    const notas = lerCedulas(c);
    if (notas && notas.soma !== contado) return erro(`A contagem das cédulas dá ${reaisC(notas.soma)}, mas o contado é ${reaisC(contado)}.`);
    const credito = temCartao ? valorCampo($("#caixaCredito", c)) : 0;
    const debito = temCartao ? valorCampo($("#caixaDebito", c)) : 0;
    if (temCartao && (credito == null || debito == null)) return erro("Digite o crédito e o débito do extrato da maquininha (pode ser 0,00).");
    const levar = centCampo($("#levarCofre", c)) || 0;
    if (levar > contado) return erro("Não dá para levar ao cofre mais do que tem na gaveta.");
    const obs = $("#obsCaixa", c).value.trim();
    const bateu = contado === esperado && Math.abs(credito - esp.credito) < 0.005 && Math.abs(debito - esp.debito) < 0.005;
    if (!bateu && !obs) return erro("Algo não bateu: escreva o motivo.");
    try { await Fomito.caixa.fechar({ contado: contado / 100, credito, debito, obs, cedulas: notas?.lista || null, levarCofre: levar / 100 }); } catch (err) { return erro(err.message); }
    toast(contado === esperado ? "Caixa fechado. Bateu!" : `Caixa fechado: ${contado < esperado ? "faltou" : "sobrou"} ${reaisC(Math.abs(contado - esperado))}`, "cadeado");
    setTimeout(oferecerContagem, 400); // estoque: contagem opcional no fechamento (ajuste 80)
  },
  (c, e) => {
    /* Contou por cédula: o total vai para o contado */
    if (e?.target?.dataset?.face !== undefined) {
      const notas = lerCedulas(c);
      $("[data-soma-cedulas]", c).textContent = notas ? `Total das cédulas e moedas: ${reaisC(notas.soma)}` : "Digite quantas de cada. O total vai para o contado.";
      if (notas) $("#contado", c).value = campoC(notas.soma);
    }
    const contado = centCampo($("#contado", c));
    $("#diferencaCaixa", c).innerHTML = blocoResultado(contado, esperado, "Conte o dinheiro da gaveta e digite o valor.");
    if (temCartao) $("#caixaDifCartao", c).innerHTML = diferencaMaquininha(c, esp, "caixa");
    const levar = centCampo($("#levarCofre", c)) || 0;
    if (contado != null) $("#ficaGaveta", c).innerHTML = levar > contado ? `<span class="valor-saida">Não dá para levar mais do que tem na gaveta.</span>` : `Fica na gaveta para o troco de amanhã: <b>${reaisC(contado - levar)}</b>.`;
    $("#erroCaixa", c).hidden = true;
  });
}

/* ---------- 2. JANELAS ---------- */
function janelaCaixa(titulo, conteudo, aoConfirmar, aoDigitar) {
  const camada = document.createElement("div");
  camada.className = "sobreposicao sobreposicao--centro";
  camada.innerHTML = `
    <div class="folha" style="max-width:440px;display:flex;flex-direction:column;gap:16px">
      <div class="folha__topo"><h2>${titulo}</h2><button class="btn-icone" data-fechar aria-label="Fechar">${icone("fechar")}</button></div>
      ${conteudo}
    </div>`;
  document.body.appendChild(camada);
  camada.querySelector("input")?.focus();
  camada.addEventListener("click", async (e) => {
    if (e.target === camada || e.target.closest("[data-fechar]")) return camada.remove();
    if (!e.target.closest("[data-ok]")) return;
    /* Espera o servidor: se der erro, a janela continua aberta e a mensagem aparece */
    if ((await aoConfirmar(camada)) !== false) { camada.remove(); renderTelasCaixa(); }
  });
  camada.addEventListener("input", (e) => { $("#erroCaixa", camada).hidden = true; aoDigitar?.(camada, e); });
  return camada;
}


/* Corrigir um pagamento lançado errado. Motivo obrigatório; tudo fica registrado. */
function janelaCorrigir(id) {
  const m = Fomito.caixa.aberto().movimentos.find((x) => x.id === id);
  const venda = !["sangria", "suprimento"].includes(m.tipo);
  const r = { forma: m.forma, valor: m.valor, recebido: m.recebido ?? (m.forma === "dinheiro" ? m.valor : "") };
  const texto = (n) => (n === "" || n == null ? "" : Number(n).toFixed(2).replace(".", ","));
  const nomes = Fomito.caixa.FORMAS;

  const blocoForma = () => !venda ? "" : `
    <div class="campo"><span class="rotulo-campo">Forma de pagamento</span>
      <div class="formas-painel">
        ${Object.entries(nomes).map(([id, nome]) => `<button class="opcao ${r.forma === id ? "ativa" : ""}" data-forma-corr="${id}"><span class="opcao__icone">${icone({ dinheiro: "dinheiro", pix: "pix", credito: "cartao", debito: "cartao" }[id], "ic--sm")}</span><span class="opcao__titulo pequeno">${nome}</span></button>`).join("")}
      </div>
    </div>`;
  const blocoTroco = () => {
    if (!venda || r.forma !== "dinheiro") return "";
    const valor = formatoDinheiro(r.valor), deu = formatoDinheiro(r.recebido);
    return `
      <div class="campo"><label for="corrRecebido">Quanto o cliente deu em dinheiro <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="corrRecebido" class="input" inputmode="decimal" value="${texto(r.recebido)}"></div></div>
      <div id="corrTroco">${r.recebido === "" ? "" : deu < valor ? `<div class="diferenca diferenca--falta"><span>Faltam</span><strong>${moeda(valor - deu)}</strong></div>` : `<div class="diferenca diferenca--ok"><span>Troco</span><strong>${moeda(deu - valor)}</strong></div>`}</div>`;
  };
  const camada = janelaCaixa(venda ? "Corrigir pagamento" : "Corrigir valor", `
    <div class="conferencia">
      <div class="forte">${m.ref}</div>
      <div class="pequeno suave">Lançado por ${m.por} às ${horaCaixa(m.hora)} · ${venda ? `${nomes[m.forma]} ${moeda(m.valor)}${m.recebido ? `, cliente deu ${moeda(m.recebido)}` : ""}` : moeda(m.valor)}</div>
    </div>
    <div id="corrForma">${blocoForma()}</div>
    <div class="campo"><label for="corrValor">Valor ${venda ? "do pagamento" : ""} <span class="obrigatorio">*</span></label><div class="campo-moeda"><span>R$</span><input id="corrValor" class="input" inputmode="decimal" value="${texto(r.valor)}"></div></div>
    <div id="corrDinheiro">${blocoTroco()}</div>
    <div class="campo"><label for="corrMotivo">Motivo da correção <span class="obrigatorio">*</span></label><input id="corrMotivo" class="input" placeholder="Ex.: o motoboy marcou cartão, mas o cliente pagou no Pix"></div>
    ${m.correcoes?.length ? `<div class="historico-corr"><span class="rotulo">Correções anteriores</span>${m.correcoes.map((c) => `<div class="pequeno"><b>${horaCaixa(c.em)} · ${c.por}:</b> ${mudancas(c).join(" · ")}<div class="fraco">“${c.motivo}”</div></div>`).join("")}</div>` : ""}
    <div class="aviso">${icone("cadeado", "ic--sm")}<span>A correção fica registrada com o seu nome, a hora e o motivo. O valor original não é apagado.</span></div>
    <p class="form-erro" id="erroCaixa" hidden></p>
    <button class="btn btn--primario btn--bloco" data-ok>${icone("check", "ic--sm")} Salvar correção</button>`,
  async (c) => {
    const erro = (t) => { $("#erroCaixa", c).textContent = t; $("#erroCaixa", c).hidden = false; return false; };
    const valor = formatoDinheiro(r.valor);
    if (valor <= 0) return erro("Informe o valor.");
    const novo = { valor };
    if (venda) {
      novo.forma = r.forma;
      if (r.forma === "dinheiro") {
        if (r.recebido === "") return erro("Informe quanto o cliente deu em dinheiro.");
        const deu = formatoDinheiro(r.recebido);
        if (deu < valor) return erro("O valor que o cliente deu não cobre o pagamento.");
        Object.assign(novo, { recebido: deu, troco: Math.round((deu - valor) * 100) / 100 });
      }
    }
    const motivo = $("#corrMotivo", c).value;
    /* O servidor guarda o antes e o depois e, se for entrega, corrige também o pedido */
    const feito = await Fomito.caixa.corrigir(m.id, novo, { motivo });
    if (typeof feito === "string") return erro(feito);
    toast("Correção salva no registro", "editar");
  },
  (c) => {
    r.valor = $("#corrValor", c).value;
    if ($("#corrRecebido", c)) { r.recebido = $("#corrRecebido", c).value; }
    const foco = document.activeElement?.id;
    $("#corrDinheiro", c).innerHTML = blocoTroco();
    if (foco === "corrRecebido") { const i = $("#corrRecebido", c); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  });
  camada.addEventListener("click", (e) => {
    const f = e.target.closest("[data-forma-corr]");
    if (!f) return;
    r.forma = f.dataset.formaCorr;
    if (r.forma === "dinheiro" && r.recebido === "") r.recebido = formatoDinheiro(r.valor);
    $("#corrForma", camada).innerHTML = blocoForma();
    $("#corrDinheiro", camada).innerHTML = blocoTroco();
  });
}

/* Histórico de um movimento corrigido */
function janelaHistorico(id) {
  const m = Fomito.caixa.aberto().movimentos.find((x) => x.id === id);
  janelaCaixa("Histórico da correção", `
    <div class="conferencia"><div class="forte">${m.ref}</div><div class="pequeno suave">Lançado por ${m.por} às ${horaCaixa(m.hora)}</div></div>
    <div class="historico-corr lista-rolagem">
      ${m.correcoes.map((c) => `<div class="pequeno"><b>${horaCaixa(c.em)} · corrigido por ${c.por}</b>${mudancas(c).map((t) => `<div>${t}</div>`).join("")}<div class="fraco">Motivo: “${c.motivo}”</div></div>`).join("")}
    </div>
    <button class="btn btn--contorno btn--bloco" data-fechar>Fechar</button>`, () => {});
}

/* Pedidos (entrega, retirada, balcão) e mesas que ainda não foram encerrados. Com algum, o caixa não fecha:
   mostra a lista com "Ver" para finalizar ou cancelar cada um. Devolve true se travou. */
function janelaPendentesDoCaixa() {
  const STATUS = { novo: "Novo, falta aceitar", preparo: "Em preparo", pronto: "Pronto, falta finalizar", rota: "Na rua com o motoboy" };
  const pedidos = Fomito.pedidos.lista().filter((p) => STATUS[p.status]).sort((a, b) => a.criadoEm - b.criadoEm);
  const mesas = Fomito.comandas.abertas();
  if (!pedidos.length && !mesas.length) return false;
  const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const qtd = pedidos.length + mesas.length;
  janelaCaixa("Fechar caixa", `
    <div class="aviso aviso--bolsas">${icone("info", "ic--sm")}<span><b>${qtd > 1 ? `Ainda tem ${qtd} pedidos abertos.` : "Ainda tem 1 pedido aberto."}</b> O caixa só fecha com todos os pedidos finalizados ou cancelados e nenhuma mesa aberta. Assim nenhum dinheiro recebido fica fora da conta.</span></div>
    <div class="pilha lista-rolagem" style="gap:8px">
      ${pedidos.map((p) => `<div class="pendente-linha"><div class="pilha" style="gap:2px;flex:1;min-width:0"><span class="forte">#${p.num} · ${esc(nomeDoCliente(p))}</span><span>${seloDoPedido(p)}</span><span class="pequeno fraco">${STATUS[p.status]} · ${idadePedido(p)} · ${moeda(p.total)}</span></div><button class="btn btn--primario btn--sm" data-pendente-pedido="${p.num}">Ver</button></div>`).join("")}
      ${mesas.map((m) => `<div class="pendente-linha"><div class="pilha" style="gap:2px;flex:1;min-width:0"><span class="forte">${Fomito.comandas.mesaTexto(m.mesa)}${m.nome ? ` · ${esc(m.nome)}` : ""}</span><span>${seloTipo("local")}</span><span class="pequeno fraco">Mesa aberta, falta fechar a conta · ${moeda(m.total)}</span></div><button class="btn btn--primario btn--sm" data-pendente-mesa="${m.mesa}">Ver</button></div>`).join("")}
    </div>
    <button class="btn btn--primario btn--bloco" disabled>${icone("cadeado", "ic--sm")} Fechar caixa</button>`, () => false)
    .addEventListener("click", (e) => {
      const ped = e.target.closest("[data-pendente-pedido]");
      const mesa = e.target.closest("[data-pendente-mesa]");
      if (!ped && !mesa) return;
      e.target.closest(".sobreposicao").remove();
      if (ped) abrirPedido(Number(ped.dataset.pendentePedido));
      else abrirComandaPainel(Number(mesa.dataset.pendenteMesa));
    });
  return true;
}

/* Refazer a divisão de uma comanda paga (ex.: dividiram por 3, mas eram 4). Só pelo caixa, com motivo. */
async function janelaRedividir(numero) {
  const movs = Fomito.caixa.aberto().movimentos.filter((m) => m.tipo === "comanda" && m.comanda === numero);
  const total = movs.reduce((s, m) => s + m.valor, 0);
  const atual = movs[0]?.divisao || movs.length;
  const r = await Fomito.dialogo({
    titulo: `Refazer a divisão · comanda #${numero}`,
    texto: `Total de <b>${moeda(total)}</b>, dividido hoje por <b>${atual}</b>: ${movs.map((m) => `${Fomito.caixa.FORMAS[m.forma]} ${moeda(m.valor)}`).join(" · ")}. Cada pagamento passa a ser a parte nova; quem entrar na divisão vira um pagamento novo.`,
    campos: [
      { id: "pessoas", rotulo: "Dividir por quantas pessoas", valor: String(atual + 1), tipo: "moeda", obrigatorio: true, max: 2,
        validar: (v) => (Number(v) >= movs.length ? null : `Precisa ser pelo menos ${movs.length} (já há ${movs.length} pagamento${movs.length > 1 ? "s" : ""}).`) },
      { id: "forma", rotulo: "Como pagou quem entrou na divisão", tipo: "select", valor: "pix", opcoes: Object.entries(Fomito.caixa.FORMAS) },
      { id: "motivo", rotulo: "Motivo", obrigatorio: true, placeholder: "Ex.: chegou mais uma pessoa para dividir", max: 200 },
    ],
    confirmar: "Refazer a divisão",
  });
  if (!r) return;
  const feito = await Fomito.acao("POST", "/caixa/redividir", { comanda: numero, pessoas: Number(r.pessoas), forma: r.forma, motivo: r.motivo });
  renderCaixa();
  toast(`Comanda #${numero} dividida por ${feito.divisao}: ${feito.valores.map(moeda).join(" + ")}`, "check");
}

/* ---------- 3. CLIQUES ---------- */
document.addEventListener("click", (e) => {
  if (!e.target.closest?.('[data-secao="caixa"].secao, [data-secao="fechamentos"].secao')) return;
  /* Página de um dia anterior */
  const dia = e.target.closest("[data-ver-dia]");
  if (dia) return abrirDia(Number(dia.dataset.verDia));
  if (e.target.closest("[data-voltar-caixa]")) { diaCaixa = null; renderFechamentos(); return window.scrollTo({ top: 0 }); }
  const filtroD = e.target.closest("[data-filtro-dia]");
  if (filtroD) { filtroDia = filtroD.dataset.filtroDia; return renderFechamentos(); }
  const pedidoDia = e.target.closest("[data-dia-pedido]");
  if (pedidoDia && diaCaixa?.dados) return abrirPedido(null, diaCaixa.dados.pedidos.find((p) => p.num === Number(pedidoDia.dataset.diaPedido)));
  const comandaDia = e.target.closest("[data-dia-comanda], [data-dia-comanda-mesa]");
  if (comandaDia && diaCaixa?.dados) {
    const [mesa, aberta] = (comandaDia.dataset.diaComandaMesa || "").split("|").map(Number);
    const c = diaCaixa.dados.comandas.find((x) => (comandaDia.dataset.diaComanda ? x.numero === Number(comandaDia.dataset.diaComanda) : x.mesa === mesa && x.abertaEm === aberta));
    return c && abrirComandaFechada(c.numero, c, diaCaixa.dados.caixa.movimentos);
  }
  const filtro = e.target.closest("[data-filtro-caixa]");
  if (filtro) { filtroCaixa = filtro.dataset.filtroCaixa; return renderCaixa(); }
  const forma = e.target.closest("[data-filtro-forma]");
  if (forma) { filtroForma = forma.dataset.filtroForma; return renderCaixa(); }
  const verComanda = e.target.closest("[data-ver-comanda]");
  if (verComanda) return abrirComandaFechada(Number(verComanda.dataset.verComanda));
  if (e.target.closest("[data-abrir-caixa]")) return janelaAbrir();
  if (e.target.closest("[data-fechar-caixa]")) return janelaFechar();
  /* data-troco-bolsa / data-conferir-bolsa = "motoboy|Nome" ou "garcom|Nome" */
  const troco = e.target.closest("[data-troco-bolsa]");
  if (troco) { const [tipo, ...n] = troco.dataset.trocoBolsa.split("|"); return janelaTrocoBolsa(tipo, n.join("|")); }
  const bolsa = e.target.closest("[data-conferir-bolsa]");
  if (bolsa) { const [tipo, ...n] = bolsa.dataset.conferirBolsa.split("|"); return janelaConferirBolsa(tipo, n.join("|")); }
  const redividir = e.target.closest("[data-redividir]");
  if (redividir) return janelaRedividir(Number(redividir.dataset.redividir));
  const corrigir = e.target.closest("[data-corrigir]");
  if (corrigir) return janelaCorrigir(corrigir.dataset.corrigir);
  const historico = e.target.closest("[data-historico]");
  if (historico) return janelaHistorico(historico.dataset.historico);
  if (e.target.closest("[data-venda-rapida]")) return janelaVendaRapida();
  if (e.target.closest("[data-lancar-despesa]")) return lancarDespesaNaGaveta();
  if (e.target.closest("[data-ver-movimentacoes]")) return verMovimentacoesDoDia();
  const desfazer = e.target.closest("[data-desfazer-rapida]");
  if (desfazer) return janelaDesfazerRapida(desfazer.dataset.desfazerRapida);
  const mov = e.target.closest("[data-movimento]");
  if (mov) janelaMovimento(mov.dataset.movimento);
});

/* Lembra quais cartões de movimentação estão abertos (a tela se atualiza sozinha) */
document.addEventListener("toggle", (e) => {
  const d = e.target;
  if (d.matches?.("[data-pagamentos-dia]")) { if (d.open) abertosCaixa.add("pagamentos"); else abertosCaixa.delete("pagamentos"); return; }
  if (!d.matches?.("details.mov")) return;
  if (d.open) abertosCaixa.add(d.dataset.mov); else abertosCaixa.delete(d.dataset.mov);
}, true);

/* Tocar em Fechamentos no menu volta sempre para a lista */
document.addEventListener("click", (e) => { if (e.target.closest('[data-secao="fechamentos"]:not(.secao)')) diaCaixa = null; }, true);
