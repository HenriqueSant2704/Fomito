// Vendas de um período: a conta da Visão geral e de Relatórios › Vendas (redesenho de 07/12, decisão do dono).
//
// Fonte de verdade: os MESMOS pagamentos do "Total de vendas" do caixa (src/caixa/pagamentos.js remonta cada pagamento
// a partir de caixa_movimentos, com a venda paga no convênio guardada no pedido ou na comanda) e a MESMA conta
// (public/compartilhado/js/contas-caixa.js). Assim a Visão geral e os relatórios não divergem da página do dia:
//   • venda = pagamento de entrega, retirada/balcão ou mesa (contasCaixa.VENDAS), sem os desfeitos e estornados;
//     a venda rápida e o recebimento de convênio ficam à parte, como no Total de vendas;
//   • o dia é a data do caixa (caixa_movimentos.data), a mesma dos relatórios do caixa; a venda no convênio fica no dia
//     do turno em que foi feita;
//   • descontos = contasCaixa.descontosComCorrecoes (o card Total de vendas e o bloco "Descontos e acréscimos");
//   • serviço da mesa = a parte do serviço de cada pagamento (a mesma do relatório Serviço por garçom).
// Tudo em CENTAVOS. "Pedidos" conta cada venda uma vez (mesa dividida em três pagamentos = um pedido).
const db = require('../db');
const loja = require('../loja');
const pagamentos = require('./pagamentos');
const contasCaixa = require('../../public/compartilhado/js/contas-caixa.js');
const { FUSO, dia, diaValido, somarDias } = require('./dinheiro');

const VENDAS = contasCaixa.VENDAS;
/* O dia da loja de um momento (vira no meio do tempo em que a loja fica fechada; sem horário, às 5h): o dia do caixa */
const diaDaLoja = (ms) => require('../turno').diaDaLoja(Number(ms));
const c100 = (v) => Math.round(Number(v || 0) * 100);
const CANAIS = ['entrega', 'retirada', 'mesa', 'frente'];
/** Canal da venda: Entrega, Retirada (balcão e pedido para retirar), Mesa (comanda) e Frente de caixa (venda direta) */
const canalDe = (p) => (p.tipo === 'entrega' ? 'entrega' : p.tipo === 'comanda' ? 'mesa' : p.frente ? 'frente' : 'retirada');

/* Hora e minuto no fuso da loja */
const partesHora = new Intl.DateTimeFormat('en-GB', { timeZone: FUSO, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** Minutos desde a meia-noite do dia do caixa (uma venda de 00:30 num caixa de ontem = 24:30 → 1470) */
function minutoDoDia(ms, diaCaixa) {
  if (!ms) return 0;
  const d = new Date(Number(ms));
  const [h, m] = partesHora.format(d).split(':').map(Number);
  const dias = diaCaixa ? Math.round((Date.parse(`${dia(d)}T00:00:00Z`) - Date.parse(`${diaCaixa}T00:00:00Z`)) / 86400000) : 0;
  return dias * 1440 + h * 60 + m;
}
const diasEntre = (de, ate) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86400000) + 1;

/* ---------- Os pagamentos do período ---------- */
const SQL_COM_DIA = pagamentos.SQL_LINHAS.replace('SELECT m.id,', 'SELECT m.data::text AS dia_caixa, m.id,');
if (SQL_COM_DIA === pagamentos.SQL_LINHAS) throw new Error('vendas.js: SQL_LINHAS mudou');

/**
 * Os pagamentos com o dia do caixa entre de e ate, no formato do caixa (src/caixa/pagamentos.js), com:
 *   data (AAAA-MM-DD), taxa (centavos, da forma), canal. Inclui as vendas pagas no convênio (sem caixa).
 */
async function pagamentosDoPeriodo(c, { de, ate }) {
  /* Todas as versões de cada pagamento com alguma linha no período (a correção fica no mesmo turno) */
  const { rows } = await c.query(`${SQL_COM_DIA}
    AND (m.detalhes->>'turno', m.detalhes->>'ref') IN (
      SELECT detalhes->>'turno', detalhes->>'ref' FROM caixa_movimentos WHERE origem = 'venda' AND detalhes ? 'ref' AND data BETWEEN $1 AND $2)
    ORDER BY m.id`, [de, ate]);
  const grupos = new Map();
  for (const x of rows) {
    const k = `${x.detalhes.turno}:${x.detalhes.ref}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(x);
  }
  const lista = [];
  for (const linhas of grupos.values()) {
    const p = pagamentos.remontarUm(linhas);
    /* O dia é o da versão de agora (a linha mais nova); a taxa da forma, a das linhas ativas */
    p.data = linhas[linhas.length - 1].dia_caixa;
    p.taxa = linhas.filter((x) => x.status === 'ativo').reduce((s, x) => s + (Number(x.detalhes?.taxa?.valor) || 0), 0);
    if (p.data >= de && p.data <= ate) lista.push(p);
  }
  /* Vendas pagas no convênio (não entram em caixa nenhum): as mesmas de pagamentos.convenioDoTurno, no dia do turno */
  const diaTurno = `COALESCE(t.dados->>'dia', t.dados->'dias'->>-1, to_char(t.aberto_em AT TIME ZONE '${FUSO}', 'YYYY-MM-DD'))`;
  const { rows: conv } = await c.query(`
    SELECT v.x, ${diaTurno} AS dia_caixa FROM (
      SELECT dados->'pagamentoConvenio' AS x, dados->'pagamentoConvenio'->>'turno' AS turno FROM pedidos
       WHERE dados ? 'pagamentoConvenio' AND NOT (dados->'pagamentoConvenio' ? 'estornado')
      UNION ALL
      SELECT x, dados->>'turnoConvenio' FROM comandas, jsonb_array_elements(dados->'pagamentosConvenio') x WHERE dados ? 'turnoConvenio'
    ) v JOIN caixas t ON t.id::text = v.turno
    WHERE ${diaTurno} BETWEEN $1 AND $2
    UNION ALL
    SELECT x, ${diaTurno} FROM caixas t, jsonb_array_elements(t.dados->'movimentos') x
     WHERE t.dados ? 'movimentos' AND x->>'forma' = 'convenio' AND ${diaTurno} BETWEEN $1 AND $2`, [de, ate]);
  for (const { x, dia_caixa: d } of conv) {
    const { turno: _t, estornado: _e, ...m } = x;
    lista.push({ ...m, data: d, taxa: 0 });
  }
  lista.forEach((p) => { p.canal = canalDe(p); });
  return lista.sort((a, b) => (a.hora || 0) - (b.hora || 0));
}

/* ---------- Itens vendidos (categorias e produtos) ---------- */
/** Os itens de cada venda: pedidos (dados.itens) e mesas (rodadas). Valor = preço × quantidade (antes do desconto). */
async function itensDasVendas(c, vendas) {
  const pedidos = [...new Set(vendas.filter((v) => v.canal !== 'mesa' && v.pedido != null).map((v) => Number(v.pedido)))];
  const comandas = [...new Set(vendas.filter((v) => v.canal === 'mesa' && v.comanda != null).map((v) => Number(v.comanda)))];
  const itens = [];
  if (pedidos.length) {
    const { rows } = await c.query("SELECT num, dados->'itens' AS itens FROM pedidos WHERE num = ANY($1::int[])", [pedidos]);
    for (const r of rows) for (const i of r.itens || []) itens.push({ venda: `p${r.num}`, id: Number(i[0]), nome: i[5] || '', qtd: Number(i[1]) || 1, valor: c100((Number(i[4]) || 0) * (Number(i[1]) || 1)) });
  }
  if (comandas.length) {
    const { rows } = await c.query("SELECT numero, dados->'rodadas' AS rodadas FROM comandas WHERE numero = ANY($1::int[])", [comandas]);
    for (const r of rows) for (const rd of r.rodadas || []) for (const i of rd.itens || []) itens.push({ venda: `c${r.numero}`, id: Number(i.id), nome: i.nome || '', qtd: Number(i.qtd) || 1, valor: c100((Number(i.preco) || 0) * (Number(i.qtd) || 1)) });
  }
  return itens;
}

/** Categorias (com os produtos de cada uma) e produtos, pelo cardápio de agora */
function categoriasEProdutos(itens, cardapio = loja.obter().cardapio) {
  const produtos = new Map((cardapio.produtos || []).map((p) => [Number(p.id), p]));
  const nomesCat = new Map((cardapio.categorias || []).map((k, i) => [k.id, { nome: k.nome, ordem: i }]));
  const porProduto = new Map();
  for (const i of itens) {
    const p = produtos.get(i.id);
    const k = porProduto.get(i.id) || { id: i.id, nome: p?.nome || i.nome || 'Produto removido', cat: p?.cat ?? null, qtd: 0, valor: 0 };
    k.qtd += i.qtd;
    k.valor += i.valor;
    porProduto.set(i.id, k);
  }
  const lista = [...porProduto.values()];
  const total = lista.reduce((s, x) => s + x.valor, 0);
  const pct = (v) => (total ? Math.round((v * 1000) / total) / 10 : 0);
  const porCat = new Map();
  for (const p of lista) {
    const k = nomesCat.has(p.cat) ? p.cat : '_outros';
    const g = porCat.get(k) || { id: k, nome: nomesCat.get(k)?.nome || 'Outros', ordem: nomesCat.get(k)?.ordem ?? 9999, qtd: 0, valor: 0, produtos: [] };
    g.qtd += p.qtd;
    g.valor += p.valor;
    g.produtos.push({ id: p.id, nome: p.nome, qtd: p.qtd, valor: p.valor });
    porCat.set(k, g);
  }
  const categorias = [...porCat.values()]
    .map(({ ordem, ...g }) => ({ ...g, pct: pct(g.valor), produtos: g.produtos.sort((a, b) => b.valor - a.valor || b.qtd - a.qtd) }))
    .sort((a, b) => b.valor - a.valor || a.nome.localeCompare(b.nome, 'pt-BR'));
  const curto = ({ id, nome, qtd, valor }) => ({ id, nome, qtd, valor });
  return {
    categorias, totalItens: total,
    produtos: lista.map(curto).sort((a, b) => b.valor - a.valor || b.qtd - a.qtd),
    maisVendidos: {
      quantidade: lista.map(curto).sort((a, b) => b.qtd - a.qtd || b.valor - a.valor).slice(0, 5),
      valor: lista.map(curto).sort((a, b) => b.valor - a.valor || b.qtd - a.qtd).slice(0, 5),
    },
  };
}

/* ---------- Tempo de preparo e cancelados ---------- */
/**
 * Tempo de preparo (do pedido feito até ficar pronto, no dia da loja: src/turno.js), como a Visão geral sempre contou: pedidos e rodadas das mesas que
 * passam pela cozinha (Lote 10: o que já nasce pronto, semCozinha, puxaria a média para zero). Cada um com o dia e o minuto.
 */
async function preparos(c, { de, ate }) {
  const { rows: peds } = await c.query(`SELECT dados FROM pedidos WHERE status <> 'cancelado' AND dados ? 'prontoEm'
    AND (criado_em AT TIME ZONE '${FUSO}')::date BETWEEN $1::date AND $2::date + 1`, [de, ate]);
  const { rows: cmds } = await c.query(`SELECT dados FROM comandas WHERE NOT (dados ? 'cancelada')
    AND (aberta_em AT TIME ZONE '${FUSO}')::date BETWEEN $1::date - 1 AND $2::date + 1`, [de, ate]);
  const lista = [];
  const junta = (inicio, pronto) => {
    const d = diaDaLoja(inicio);
    if (d >= de && d <= ate && pronto >= inicio) lista.push({ data: d, minuto: minutoDoDia(inicio, d), min: (pronto - inicio) / 60000 });
  };
  for (const { dados: p } of peds) if (p.prontoEm && !p.semCozinha && p.criadoEm) junta(Number(p.criadoEm), Number(p.prontoEm));
  for (const { dados: cm } of cmds) for (const r of cm.rodadas || []) if (r.prontoEm && !r.semCozinha && r.hora) junta(Number(r.hora), Number(r.prontoEm));
  return lista;
}
const media = (arr) => (arr.length ? Math.round(arr.reduce((s, x) => s + x.min, 0) / arr.length) : null);

/** Pedidos cancelados e mesas liberadas sem conta no período (pelo dia da loja em que foram cancelados), com quem cancelou */
async function cancelados(c, { de, ate }) {
  const { rows: peds } = await c.query(`SELECT num, total, modo, dados->>'origem' AS origem, dados->>'canceladoEm' AS em, dados->>'canceladoPor' AS por,
      dados->>'motivoCancelamento' AS motivo, dados->>'cliente' AS cliente FROM pedidos
    WHERE status = 'cancelado' AND atualizado_em >= $1::date - 2`, [de]);
  const { rows: cmds } = await c.query(`SELECT numero, mesa, total, dados->'cancelada' AS cancelada FROM comandas
    WHERE dados ? 'cancelada' AND fechada_em >= $1::date - 2`, [de]);
  const lista = [];
  for (const p of peds) {
    const em = Number(p.em) || 0;
    if (!em || diaDaLoja(em) < de || diaDaLoja(em) > ate) continue;
    lista.push({ tipo: 'pedido', num: p.num, canal: p.modo === 'entrega' ? 'entrega' : p.origem === 'frente' ? 'frente' : 'retirada', em, data: diaDaLoja(em),
      por: p.por || '', motivo: p.motivo || '', cliente: p.cliente || '', valor: c100(p.total) });
  }
  for (const x of cmds) {
    const em = Number(x.cancelada?.em) || 0;
    if (!em || diaDaLoja(em) < de || diaDaLoja(em) > ate) continue;
    lista.push({ tipo: 'mesa', mesa: x.mesa, comanda: x.numero, canal: 'mesa', em, data: diaDaLoja(em), por: x.cancelada?.por || '', motivo: x.cancelada?.motivo || '', valor: c100(x.total) });
  }
  lista.sort((a, b) => b.em - a.em);
  return { qtd: lista.length, valor: lista.reduce((s, x) => s + x.valor, 0), lista };
}

/* Desconto devolvido no convênio (decisão do dono, 07/12): o pedido tirado de um convênio já quitado com desconto devolve à
   conta do cliente a parte do desconto que sobraria (pedidos.dados.estornoConvenio.descontoDevolvido, src/servicos.js,
   estornarConvenio). Ela entra como linha negativa no período em que o pedido foi tirado (o dia da loja), para o total de
   descontos bater com a conta do cliente. Não está em caixa nenhum: só com todos os caixas (como o serviço no convênio). */
async function descontosDevolvidos(f) {
  if (!f.todos) return [];
  const { rows } = await db.query(`
    SELECT p.num, p.telefone, c.nome AS cliente, p.dados->'estornoConvenio' AS e FROM pedidos p LEFT JOIN clientes c ON c.telefone = p.telefone
    WHERE (p.dados->'estornoConvenio'->>'descontoDevolvido') IS NOT NULL AND p.atualizado_em >= $1::date - 2`, [f.periodo.de]);
    const c = (v) => Math.round(Number(v || 0) * 100);
  return rows.filter((x) => c(x.e.descontoDevolvido) > 0 && x.e.em && diaDaLoja(x.e.em) >= f.periodo.de && diaDaLoja(x.e.em) <= f.periodo.ate)
    .map((x) => {
      const valor = c(x.e.descontoDevolvido);
      return {
        id: `dev${x.num}`, data: diaDaLoja(x.e.em), criadoEm: Number(x.e.em), caixa: null, caixaNome: '', forma: null,
        descricao: `Pedido #${x.num}${x.cliente ? ` · ${x.cliente}` : ''}`, pedido: x.num, comanda: null, usuario: x.e.por || null, cliente: x.cliente || '', telefone: x.telefone,
        total: null, cobrado: null, diferenca: 0, devolvido: valor,
        motivo: `− ${reaisTexto(valor)} devolvido ao tirar o pedido #${x.num}${x.e.motivo ? ` (${x.e.motivo})` : ''}`,
      };
    });
}
const reaisTexto = (c) => `R$ ${(c / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/* ---------- A conta do período ---------- */
/**
 * Números de uma lista de pagamentos (já filtrada pelos caixas, se for o caso):
 *   total, pedidos, ticket, porForma { forma: { valor, qtd, taxa } }, canais { canal: { valor, pedidos } },
 *   descontos e acréscimos (com as correções de valor), serviço, taxa e a lista das vendas (uma por venda).
 */
function numeros(lista) {
  const vendas = lista.filter((p) => VENDAS.includes(p.tipo) && !p.desfeita);
  const porVenda = new Map();
  const porForma = {};
  const canais = Object.fromEntries(CANAIS.map((k) => [k, { valor: 0, pedidos: 0 }]));
  let total = 0, servico = 0, taxa = 0;
  for (const p of vendas) {
    const v = c100(p.valor);
    total += v;
    servico += c100(p.servico);
    taxa += Number(p.taxa) || 0;
    const f = (porForma[p.forma] ||= { valor: 0, qtd: 0, taxa: 0 });
    f.valor += v; f.qtd += 1; f.taxa += Number(p.taxa) || 0;
    const k = contasCaixa.chaveDaVenda(p);
    const venda = porVenda.get(k) || { chave: k, canal: p.canal, data: p.data, hora: p.hora || 0, valor: 0, pedido: p.pedido ?? null, comanda: p.comanda ?? null };
    venda.valor += v;
    porVenda.set(k, venda);
    canais[p.canal].valor += v;
  }
  for (const v of porVenda.values()) canais[v.canal].pedidos += 1;
  /* Descontos e acréscimos: a conta do card Total de vendas, com as correções de valor */
  const correcoes = contasCaixa.correcoesDeValor(lista);
  const descontosVenda = new Set(vendas.filter((p) => p.ajuste?.diferenca < 0).map(contasCaixa.chaveDaVenda));
  const acrescimosVenda = new Set(vendas.filter((p) => p.ajuste?.diferenca > 0).map(contasCaixa.chaveDaVenda));
  correcoes.forEach((x) => { if (x.efeito.descontos > 0) descontosVenda.add(x.venda); if (x.efeito.acrescimos > 0) acrescimosVenda.add(x.venda); });
  const acrescimos = vendas.filter((p) => p.ajuste?.diferenca > 0).reduce((s, p) => s + Number(p.ajuste.diferenca), 0)
    + correcoes.reduce((s, x) => s + x.efeito.acrescimos, 0);
  const pedidos = porVenda.size;
  return {
    total, pedidos, ticket: pedidos ? Math.round(total / pedidos) : 0, pagamentos: vendas.length,
    porForma, canais, servico, taxa, liquido: total - taxa,
    descontos: c100(contasCaixa.descontosComCorrecoes(lista)), qtdDescontos: descontosVenda.size,
    acrescimos: Math.max(0, c100(acrescimos)), qtdAcrescimos: acrescimosVenda.size,
    vendas: [...porVenda.values()],
  };
}

/** Só os pagamentos dos caixas escolhidos (null = todos). A venda no convênio não está em caixa nenhum: só com todos. */
const dosCaixas = (lista, caixas) => (caixas ? lista.filter((p) => p.caixa != null && caixas.includes(Number(p.caixa))) : lista);

/** Um ponto por dia do período (para o gráfico e as minilinhas) */
function porDia(n, { de, ate }, prep = []) {
  const pontos = [];
  for (let d = de; d <= ate; d = somarDias(d, 1)) {
    const vs = n.vendas.filter((v) => v.data === d);
    const valor = vs.reduce((s, v) => s + v.valor, 0);
    pontos.push({ data: d, valor, pedidos: vs.length, ticket: vs.length ? Math.round(valor / vs.length) : 0, preparo: media(prep.filter((x) => x.data === d)) });
  }
  return pontos;
}

/** Um ponto por hora do dia (de "de" até "ate", em horas desde a meia-noite do dia do caixa; 24 = meia-noite seguinte) */
function porHora(n, de, ate, prep = []) {
  const pontos = [];
  for (let h = de; h <= ate; h++) {
    const vs = n.vendas.filter((v) => Math.floor(minutoDoDia(v.hora, v.data) / 60) === h);
    const valor = vs.reduce((s, v) => s + v.valor, 0);
    pontos.push({ hora: h, valor, pedidos: vs.length, ticket: vs.length ? Math.round(valor / vs.length) : 0, preparo: media(prep.filter((x) => Math.floor(x.minuto / 60) === h)) });
  }
  return pontos;
}

/**
 * Tudo de um período: os pagamentos, os números, os itens (categorias e produtos), o preparo e os cancelados.
 *   caixas: ids escolhidos (null = todos). ateMinuto: só o que aconteceu até esse minuto do dia (comparar "até agora").
 */
async function doPeriodo(p, { caixas = null, ateMinuto = null, c = db } = {}) {
  if (!diaValido(p.de) || !diaValido(p.ate)) throw new Error('período inválido');
  const corte = (lista, hora = (x) => x.hora, d = (x) => x.data) => (ateMinuto == null ? lista : lista.filter((x) => minutoDoDia(hora(x), d(x)) <= ateMinuto));
  const todos = corte(await pagamentosDoPeriodo(c, p));
  const lista = dosCaixas(todos, caixas);
  const n = numeros(lista);
  /* O desconto devolvido ao tirar um pedido de um convênio quitado com desconto (decisão do dono, 07/12) sai do total de
     descontos, como no relatório de descontos (src/caixa/relatorios.js). Só com todos os caixas: ele não está em caixa nenhum. */
  if (!caixas) {
    const devolvidos = await descontosDevolvidos({ todos: true, periodo: p });
    n.devolvido = devolvidos.filter((x) => ateMinuto == null || minutoDoDia(x.criadoEm, x.data) <= ateMinuto).reduce((s, x) => s + x.devolvido, 0);
    n.descontos -= n.devolvido;
  }
  const prep = (await preparos(c, p)).filter((x) => ateMinuto == null || x.minuto <= ateMinuto);
  const canc = await cancelados(c, p);
  if (ateMinuto != null) {
    canc.lista = canc.lista.filter((x) => minutoDoDia(x.em, x.data) <= ateMinuto);
    Object.assign(canc, { qtd: canc.lista.length, valor: canc.lista.reduce((s, x) => s + x.valor, 0) });
  }
  const itens = await itensDasVendas(c, n.vendas);
  /* Cada pedido ou mesa uma vez: os itens da venda que entrou no período */
  const chaves = new Set(n.vendas.map((v) => v.chave));
  const cp = categoriasEProdutos(itens.filter((i) => chaves.has(i.venda)));
  return { periodo: p, lista, numeros: n, preparo: media(prep), preparos: prep, cancelados: canc, ...cp };
}

module.exports = { doPeriodo, descontosDevolvidos, pagamentosDoPeriodo, numeros, porDia, porHora, minutoDoDia, diasEntre, canalDe, CANAIS, media, c100 };
