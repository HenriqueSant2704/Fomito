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
// Tudo em CENTAVOS. "Pedidos" conta cada venda uma vez (mesa dividida em três pagamentos = um pedido; mesa com a conta
// separada por pessoa, com uma comanda por pessoa = um pedido também).
const db = require('../db');
const loja = require('../loja');
const pagamentos = require('./pagamentos');
const contasCaixa = require('../../public/compartilhado/js/contas-caixa.js');
const { FUSO, diaValido, somarDias } = require('./dinheiro');

const VENDAS = contasCaixa.VENDAS;
/* O dia da loja de um momento (vira no meio do tempo em que a loja fica fechada; sem horário, às 5h): o dia do caixa */
const diaDaLoja = (ms) => require('../turno').diaDaLoja(Number(ms));
const c100 = (v) => Math.round(Number(v || 0) * 100);
const CANAIS = ['entrega', 'retirada', 'mesa', 'frente'];
/** Canal da venda: Entrega, Retirada (balcão e pedido para retirar), Mesa (comanda) e Frente de caixa (venda direta) */
const canalDe = (p) => (p.tipo === 'entrega' ? 'entrega' : p.tipo === 'comanda' ? 'mesa' : p.frente ? 'frente' : 'retirada');

/* Hora e minuto no fuso da loja */
/* Diferença entre o relógio da loja e o UTC, guardada por hora (o fuso só muda na virada de uma hora). Revisão de 07/12:
   formatar a data de cada venda e de cada preparo com o Intl custava meio segundo em 30 dias com movimento */
const partes = new Intl.DateTimeFormat('en-GB', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const fusos = new Map();
function relogioDaLoja(ms) {
  const hora = Math.floor(ms / 3600000);
  let dif = fusos.get(hora);
  if (dif == null) {
    const x = Object.fromEntries(partes.formatToParts(new Date(hora * 3600000)).map((q) => [q.type, q.value]));
    dif = Date.UTC(Number(x.year), Number(x.month) - 1, Number(x.day), Number(x.hour), Number(x.minute)) - hora * 3600000;
    if (fusos.size > 50000) fusos.clear();
    fusos.set(hora, dif);
  }
  return ms + dif; // o mesmo instante, escrito como se o relógio da loja fosse UTC
}
/** Minutos desde a meia-noite do dia do caixa (uma venda de 00:30 num caixa de ontem = 24:30 → 1470) */
function minutoDoDia(ms, diaCaixa) {
  if (!ms) return 0;
  const local = relogioDaLoja(Number(ms));
  const base = diaCaixa ? Date.parse(`${diaCaixa}T00:00:00Z`) : local - (local % 86400000 + 86400000) % 86400000;
  return Math.floor((local - base) / 60000);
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
  /* Vendas pagas no convênio (não entram em caixa nenhum): as mesmas de pagamentos.convenioDoTurno.
     O dia é o dia da loja da hora da venda (revisão de 07/12): o dia do turno muda quando o caixa é juntado (juntarCaixa
     reescreve dados.dia), e a venda mudaria de dia. Sem a hora (registro antigo), vale o dia do turno.
     Os turnos candidatos: os que estavam abertos em algum momento do período (com um dia de folga para a virada). */
  const diaTurno = `COALESCE(t.dados->>'dia', t.dados->'dias'->>-1, to_char(t.aberto_em AT TIME ZONE '${FUSO}', 'YYYY-MM-DD'))`;
  const noPeriodo = `((t.aberto_em < $2::date + 2 AND (t.aberto OR t.fechado_em IS NULL OR t.fechado_em >= $1::date - 1)) OR ${diaTurno} BETWEEN $1::text AND $2::text)`;
  const { rows: conv } = await c.query(`
    SELECT v.x, ${diaTurno} AS dia_caixa FROM (
      SELECT dados->'pagamentoConvenio' AS x, dados->'pagamentoConvenio'->>'turno' AS turno FROM pedidos
       WHERE dados ? 'pagamentoConvenio' AND NOT (dados->'pagamentoConvenio' ? 'estornado')
      UNION ALL
      SELECT x, dados->>'turnoConvenio' FROM comandas, jsonb_array_elements(dados->'pagamentosConvenio') x WHERE dados ? 'turnoConvenio'
    ) v JOIN caixas t ON t.id::text = v.turno
    WHERE ${noPeriodo}
    UNION ALL
    SELECT x, ${diaTurno} FROM caixas t, jsonb_array_elements(t.dados->'movimentos') x
     WHERE t.dados ? 'movimentos' AND x->>'forma' = 'convenio' AND ${noPeriodo}`, [de, ate]);
  for (const { x, dia_caixa: diaDoTurno } of conv) {
    const { turno: _t, estornado: _e, ...m } = x;
    const d = Number(m.hora) > 0 ? diaDaLoja(m.hora) : diaDoTurno;
    if (d >= de && d <= ate) lista.push({ ...m, data: d, taxa: 0 });
  }
  lista.forEach((p) => { p.canal = canalDe(p); });
  await marcarVisitas(c, lista);
  return lista.sort((a, b) => (a.hora || 0) - (b.hora || 0));
}

/* Mesa com a conta separada por pessoa (11/12, servicos.receberParte): cada pessoa que paga separado vira uma comanda
   fechada (dados.parteDe) e o resto fecha na comanda da mesa (dados.partesPagas). Para "Pedidos" e o ticket médio
   (decisão do dono, 12/12) a mesa toda é UM pedido: as partes e o resto ganham a mesma visita (mesa + abertura da conta).
   O valor de cada parte e os itens continuam na comanda de cada uma. */
async function marcarVisitas(c, lista) {
  const numeros = [...new Set(lista.filter((p) => p.canal === 'mesa').map((p) => Number(contasCaixa.grupo(p).comanda)).filter(Boolean))];
  if (!numeros.length) return;
  const { rows } = await c.query(`SELECT numero, mesa, dados->'parteDe'->>'abertaEm' AS parte, dados->>'abertaEm' AS aberta FROM comandas
    WHERE numero = ANY($1::int[]) AND (dados ? 'parteDe' OR dados ? 'partesPagas')`, [numeros]);
  const visita = new Map(rows.map((r) => [Number(r.numero), `v${r.mesa}:${r.parte || r.aberta}`]));
  for (const p of lista) {
    const v = p.canal === 'mesa' ? visita.get(Number(contasCaixa.grupo(p).comanda)) : null;
    if (v) p.visita = v;
  }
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
    for (const r of rows) for (const rd of r.rodadas || []) for (const i of rd.itens || []) itens.push({ venda: `c${r.numero}`, id: Number(i.id), nome: i.nome || '', qtd: i.fracao ? (Number(i.fracao.num) / Number(i.fracao.den) || 0) : Number(i.qtd) || 1, valor: c100((Number(i.preco) || 0) * (Number(i.qtd) || 1)) }); // parte de item dividido (11/12): conta a fração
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
/* Faixa de datas que usa os índices de criado_em e aberta_em (revisão de 07/12: antes a conversão de fuso na coluna lia a
   tabela inteira). Começa "antes" dias antes de "de" e termina no fim do dia seguinte a "ate" (folga para a virada do dia). */
const faixa = (coluna, antes) => `${coluna} >= ($1::date - ${antes})::timestamp AT TIME ZONE '${FUSO}' AND ${coluna} < ($2::date + 2)::timestamp AT TIME ZONE '${FUSO}'`;
async function preparos(c, { de, ate }) {
  /* Só os campos usados (o dados inteiro de cada pedido pesava em 30 dias) */
  const { rows: peds } = await c.query(`SELECT dados->>'criadoEm' AS ini, dados->>'prontoEm' AS fim, dados->>'semCozinha' AS sem FROM pedidos
    WHERE ${faixa('criado_em', 1)} AND status <> 'cancelado' AND dados ? 'prontoEm'`, [de, ate]);
  /* Rodadas das mesas abertas até 3 dias antes do período (a rodada é lançada com a mesa aberta) */
  const { rows: rods } = await c.query(`SELECT r->>'hora' AS ini, r->>'prontoEm' AS fim, r->>'semCozinha' AS sem
    FROM comandas, jsonb_array_elements(COALESCE(dados->'rodadas', '[]'::jsonb)) r
    WHERE ${faixa('aberta_em', 3)} AND NOT (dados ? 'cancelada') AND r ? 'prontoEm'`, [de, ate]);
  const lista = [];
  for (const x of [...peds, ...rods]) {
    const inicio = Number(x.ini), pronto = Number(x.fim);
    if (!inicio || !pronto || (x.sem && x.sem !== 'false') || pronto < inicio) continue;
    const d = diaDaLoja(inicio);
    if (d >= de && d <= ate) lista.push({ data: d, minuto: minutoDoDia(inicio, d), min: (pronto - inicio) / 60000 });
  }
  return lista;
}
const media = (arr) => (arr.length ? Math.round(arr.reduce((s, x) => s + x.min, 0) / arr.length) : null);

/** Pedidos cancelados e mesas liberadas sem conta no período (pelo dia da loja em que foram cancelados), com quem cancelou */
/**
 * O valor de um pedido cancelado (revisão de 07/12): o que foi (ou seria) cobrado, não o preço cheio. Com outro valor no
 * recebimento (ajusteValor), o cobrado; com o desconto ou acréscimo do pedido (ajustePedido), o total com ele; senão, o total.
 */
function valorCancelado(total, ajusteValor, ajustePedido) {
  if (ajusteValor?.cobrado != null) return c100(ajusteValor.cobrado);
  const dif = ajustePedido ? (ajustePedido.tipo === 'acrescimo' ? Number(ajustePedido.valor) : -Number(ajustePedido.valor)) || 0 : 0;
  return c100(Number(total) + dif);
}
/** O valor de uma mesa liberada sem conta: os itens que saíram dela (dados.cancelamentos). Ao liberar, o total vira 0. */
const valorDaMesaCancelada = (cancelamentos) => (cancelamentos || []).reduce((s, t) => s + c100((Number(t.item?.preco) || 0) * (Number(t.item?.qtd) || 0)), 0);

async function cancelados(c, { de, ate }) {
  const { rows: peds } = await c.query(`SELECT num, total, modo, dados->>'origem' AS origem, dados->>'canceladoEm' AS em, dados->>'canceladoPor' AS por,
      dados->>'motivoCancelamento' AS motivo, dados->>'cliente' AS cliente, dados->'ajusteValor' AS "ajusteValor", dados->'ajustePedido' AS "ajustePedido" FROM pedidos
    WHERE status = 'cancelado' AND NOT (dados ? 'juntadoNo') AND atualizado_em >= $1::date - 2`, [de]); // mesclado em outro pedido (11/12) não é cancelamento
  const { rows: cmds } = await c.query(`SELECT numero, mesa, dados->'cancelada' AS cancelada, dados->'cancelamentos' AS cancelamentos FROM comandas
    WHERE dados ? 'cancelada' AND fechada_em >= $1::date - 2`, [de]);
  const lista = [];
  for (const p of peds) {
    const em = Number(p.em) || 0;
    if (!em || diaDaLoja(em) < de || diaDaLoja(em) > ate) continue;
    lista.push({ tipo: 'pedido', num: p.num, canal: p.modo === 'entrega' ? 'entrega' : p.origem === 'frente' ? 'frente' : 'retirada', em, data: diaDaLoja(em),
      por: p.por || '', motivo: p.motivo || '', cliente: p.cliente || '', valor: valorCancelado(p.total, p.ajusteValor, p.ajustePedido) });
  }
  for (const x of cmds) {
    const em = Number(x.cancelada?.em) || 0;
    if (!em || diaDaLoja(em) < de || diaDaLoja(em) > ate) continue;
    lista.push({ tipo: 'mesa', mesa: x.mesa, comanda: x.numero, canal: 'mesa', em, data: diaDaLoja(em), por: x.cancelada?.por || '', motivo: x.cancelada?.motivo || '',
      valor: valorDaMesaCancelada(x.cancelamentos) });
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
  /* O pedido tirado do convênio fica cancelado: o índice de status limita a leitura (revisão de 07/12). Sem o telefone do cliente. */
  const { rows } = await db.query(`
    SELECT p.num, c.nome AS cliente, p.dados->'estornoConvenio' AS e FROM pedidos p LEFT JOIN clientes c ON c.telefone = p.telefone
    WHERE p.status = 'cancelado' AND p.atualizado_em >= $1::date - 2 AND (p.dados->'estornoConvenio'->>'descontoDevolvido') IS NOT NULL`, [f.periodo.de]);
  const c = (v) => Math.round(Number(v || 0) * 100);
  return rows.filter((x) => c(x.e.descontoDevolvido) > 0 && x.e.em && diaDaLoja(x.e.em) >= f.periodo.de && diaDaLoja(x.e.em) <= f.periodo.ate)
    .map((x) => {
      const valor = c(x.e.descontoDevolvido);
      return {
        id: `dev${x.num}`, data: diaDaLoja(x.e.em), criadoEm: Number(x.e.em), caixa: null, caixaNome: '', forma: null,
        descricao: `Pedido #${x.num}${x.cliente ? ` · ${x.cliente}` : ''}`, pedido: x.num, comanda: null, usuario: x.e.por || null, cliente: x.cliente || '',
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
    const venda = porVenda.get(k) || { chave: k, visita: p.visita || k, canal: p.canal, data: p.data, hora: p.hora || 0, valor: 0, pedido: p.pedido ?? null, comanda: p.comanda ?? null };
    venda.valor += v;
    porVenda.set(k, venda);
    canais[p.canal].valor += v;
  }
  /* Pedidos: cada venda uma vez, e a mesa separada por pessoa uma vez só (todas as partes = a mesma visita) */
  const visitas = new Set();
  for (const v of porVenda.values()) {
    if (visitas.has(v.visita)) continue;
    visitas.add(v.visita);
    canais[v.canal].pedidos += 1;
  }
  /* Descontos: o valor é a conta do card Total de vendas, com as correções de valor. As quantidades e os acréscimos, a conta do
     relatório Descontos (src/caixa/relatorios.js, descontos): por venda, o ajuste dela (também o do recebimento do convênio) e o
     efeito das correções; cada venda conta uma vez (revisão de 07/12: antes Vendas não contava o desconto do recebimento) */
  const ajustes = new Map();
  const somar = (k, desc, mais) => { const a = ajustes.get(k) || { desc: 0, mais: 0 }; a.desc += desc; a.mais += mais; ajustes.set(k, a); };
  for (const p of lista) {
    const dif = c100(p.ajuste?.diferenca);
    if (!p.desfeita && dif) somar(contasCaixa.chaveDaVenda(p), Math.max(0, -dif), Math.max(0, dif));
  }
  for (const x of contasCaixa.correcoesDeValor(lista)) somar(x.venda, c100(x.efeito.descontos), c100(x.efeito.acrescimos));
  const porAjuste = [...ajustes.values()].map((a) => ({ desc: Math.max(0, a.desc), mais: Math.max(0, a.mais) }));
  const pedidos = visitas.size;
  return {
    total, pedidos, ticket: pedidos ? Math.round(total / pedidos) : 0, pagamentos: vendas.length,
    porForma, canais, servico, taxa, liquido: total - taxa,
    descontos: c100(contasCaixa.descontosComCorrecoes(lista)), qtdDescontos: porAjuste.filter((a) => a.desc > 0).length,
    acrescimos: porAjuste.reduce((s, a) => s + a.mais, 0), qtdAcrescimos: porAjuste.filter((a) => a.mais > 0).length,
    vendas: [...porVenda.values()],
  };
}

/** Só os pagamentos dos caixas escolhidos (null = todos). A venda no convênio não está em caixa nenhum: só com todos. */
const dosCaixas = (lista, caixas) => (caixas ? lista.filter((p) => p.caixa != null && caixas.includes(Number(p.caixa))) : lista);

/** Um ponto por dia do período (para o gráfico e as minilinhas). Agrupa uma vez só (revisão de 07/12: antes filtrava a lista a cada dia) */
function porDia(n, { de, ate }, prep = []) {
  const vendasDe = agrupar(n.vendas, (v) => v.data);
  const prepDe = agrupar(prep, (x) => x.data);
  const pontos = [];
  for (let d = de; d <= ate; d = somarDias(d, 1)) pontos.push({ data: d, ...ponto(vendasDe.get(d), prepDe.get(d)) });
  return pontos;
}

/** Um ponto por hora do dia (de "de" até "ate", em horas desde a meia-noite do dia do caixa; 24 = meia-noite seguinte) */
function porHora(n, de, ate, prep = []) {
  const vendasDe = agrupar(n.vendas, (v) => Math.floor(minutoDoDia(v.hora, v.data) / 60));
  const prepDe = agrupar(prep, (x) => Math.floor(x.minuto / 60));
  const pontos = [];
  for (let h = de; h <= ate; h++) pontos.push({ hora: h, ...ponto(vendasDe.get(h), prepDe.get(h)) });
  return pontos;
}
function agrupar(lista, chave) {
  const m = new Map();
  for (const x of lista) { const k = chave(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return m;
}
function ponto(vs = [], prep = []) {
  const valor = vs.reduce((s, v) => s + v.valor, 0);
  const pedidos = new Set(vs.map((v) => v.visita || v.chave)).size; // a mesa separada por pessoa conta uma vez
  return { valor, pedidos, ticket: pedidos ? Math.round(valor / pedidos) : 0, preparo: media(prep) };
}

/**
 * Lê do banco tudo de um período, uma vez só: os pagamentos, o desconto devolvido, o preparo, os cancelados e os itens das
 * vendas. calcular() faz as contas em memória (com os caixas escolhidos e o corte "até agora"), sem ler de novo.
 */
async function carregar(p, c = db) {
  if (!diaValido(p.de) || !diaValido(p.ate)) throw new Error('período inválido');
  const ler = [() => pagamentosDoPeriodo(c, p), () => descontosDevolvidos({ todos: true, periodo: p }), () => preparos(c, p), () => cancelados(c, p)];
  /* No pool, as leituras vão juntas; numa transação, uma de cada vez */
  const [pags, devolvidos, prep, canc] = c === db ? await Promise.all(ler.map((f) => f())) : await ler.reduce(async (acc, f) => [...(await acc), await f()], []);
  const itens = await itensDasVendas(c, numeros(pags).vendas);
  return { periodo: p, pags, devolvidos, prep, canc, itens };
}

/**
 * As contas de um período já lido.
 *   caixas: ids escolhidos (null = todos). ateMinuto: só o que aconteceu até esse minuto do dia (comparar "até agora").
 */
function calcular(b, { caixas = null, ateMinuto = null } = {}) {
  const ate = (ms, d) => ateMinuto == null || minutoDoDia(ms, d) <= ateMinuto;
  const lista = dosCaixas(b.pags.filter((x) => ate(x.hora, x.data)), caixas);
  const n = numeros(lista);
  /* O desconto devolvido ao tirar um pedido de um convênio quitado com desconto (decisão do dono, 07/12) sai do total de
     descontos, como no relatório de descontos (src/caixa/relatorios.js). Só com todos os caixas: ele não está em caixa nenhum. */
  if (!caixas) {
    n.devolvido = b.devolvidos.filter((x) => ate(x.criadoEm, x.data)).reduce((s, x) => s + x.devolvido, 0);
    n.descontos -= n.devolvido;
  }
  const prep = ateMinuto == null ? b.prep : b.prep.filter((x) => x.minuto <= ateMinuto);
  const cl = ateMinuto == null ? b.canc.lista : b.canc.lista.filter((x) => ate(x.em, x.data));
  const canc = { qtd: cl.length, valor: cl.reduce((s, x) => s + x.valor, 0), lista: cl };
  /* Cada pedido ou mesa uma vez: os itens da venda que entrou no período */
  const chaves = new Set(n.vendas.map((v) => v.chave));
  const cp = categoriasEProdutos(b.itens.filter((i) => chaves.has(i.venda)));
  return { periodo: b.periodo, lista, numeros: n, preparo: media(prep), preparos: prep, cancelados: canc, ...cp };
}

/** Tudo de um período (ler e calcular) */
async function doPeriodo(p, { caixas = null, ateMinuto = null, c = db } = {}) {
  return calcular(await carregar(p, c), { caixas, ateMinuto });
}

module.exports = { doPeriodo, carregar, calcular, descontosDevolvidos, cancelados, pagamentosDoPeriodo, numeros, porDia, porHora, minutoDoDia, diasEntre, canalDe, CANAIS, media, c100 };
