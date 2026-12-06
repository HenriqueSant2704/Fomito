// "A receber" (Etapa 5 · lote 4): o que as maquininhas, o Pix e os vales ainda vão depositar, pela previsão de cada venda.
//
// Cada venda com prazo guarda a fotografia detalhes.recebimento = { prazo, tipo, previsto } (src/caixa/taxas.js). Aqui só
// se LÊ: saldo, sessão e fechamento não mudam (a baixa do recebido fica para a fase E). Venda desfeita, cancelada ou
// corrigida sai sozinha (só entram os lançamentos ativos; a correção leva a previsão da época para a versão nova).
// Valores em centavos: bruto = o que entrou; taxa = a fotografia da taxa da forma; líquido = bruto − taxa.
const db = require('../db');
const { dia } = require('./dinheiro');
const formas = require('../formas');

/**
 * Os recebimentos previstos de hoje em diante, agrupados por data prevista, forma e caixa.
 *   caixas: só esses (null = todos); hoje: AAAA-MM-DD.
 * Devolve { itens: [{ previsto, forma, nome, caixa, caixaNome, bruto, taxa, liquido, qtd }], total, proximo, porCaixa }.
 */
/* Lote 9b (revisão): devolução de outro dia. A venda que teve saída de estorno no mesmo pedido e na mesma forma SAI do
   "A receber" (e aparece à parte, em devolvidas): a maquininha estorna ou desconta, e prometer esse dinheiro seria o erro
   perigoso. Subtrair só o valor devolvido daria um número que pode não bater com o extrato (estorno parcial, outro dia). */
const SEM_DEVOLUCAO = `NOT EXISTS (SELECT 1 FROM caixa_movimentos e WHERE e.status = 'ativo' AND e.origem = 'estorno' AND e.direcao = 'saida'
  AND e.pedido IS NOT NULL AND e.pedido = m.pedido AND e.forma = m.forma)`;
const ONDE = `m.status = 'ativo' AND m.origem = 'venda' AND m.direcao = 'entrada' AND m.detalhes ? 'recebimento'`;

/* Lote 9b: a página Caixas pede o "A receber" a cada 3 s (guardar: true, só ela). O índice parcial (schema.sql) deixa a consulta barata; sem nenhuma
   venda com previsão de hoje em diante, nem consulta; e o resultado fica guardado alguns segundos. */
const GUARDA_MS = 5000;
const guardado = new Map();

async function listar(c = db, { caixas = null, hoje = dia(), guardar = false } = {}) {
  const chave = `${hoje}|${caixas ? [...caixas].sort((a, b) => a - b).join(',') : '*'}`;
  const g = guardado.get(chave);
  if (guardar && c === db && g && Date.now() - g.em < GUARDA_MS) return g.r;
  const r = await calcular(c, { caixas, hoje });
  if (guardar && c === db) { guardado.set(chave, { em: Date.now(), r }); if (guardado.size > 50) guardado.clear(); }
  return r;
}
/** Esquece o que estava guardado (testes e depois de uma devolução) */
const esquecer = () => guardado.clear();

async function calcular(c, { caixas, hoje }) {
  const vazio = { hoje, itens: [], total: { bruto: 0, taxa: 0, liquido: 0 }, proximo: null, porCaixa: {}, devolvidas: { qtd: 0, bruto: 0 } };
  const { rows: tem } = await c.query(`SELECT 1 FROM caixa_movimentos m WHERE ${ONDE} AND m.detalhes->'recebimento'->>'previsto' >= $1 LIMIT 1`, [hoje]);
  if (!tem.length) return vazio;
  const params = [hoje];
  if (caixas) params.push(caixas);
  const { rows: [dev] } = await c.query(`SELECT count(DISTINCT COALESCE(m.detalhes->>'ref', m.id::text))::int AS qtd, COALESCE(sum(m.valor), 0)::bigint AS bruto
    FROM caixa_movimentos m WHERE ${ONDE} AND m.detalhes->'recebimento'->>'previsto' >= $1 ${caixas ? 'AND m.caixa = ANY($2::int[])' : ''} AND NOT ${SEM_DEVOLUCAO}`, params);
  const { rows } = await c.query(`
    SELECT m.detalhes->'recebimento'->>'previsto' AS previsto, m.forma, m.caixa, k.nome AS caixa_nome,
      sum(m.valor)::bigint AS bruto, sum(COALESCE((m.detalhes->'taxa'->>'valor')::bigint, 0))::bigint AS taxa,
      count(DISTINCT COALESCE(m.detalhes->>'ref', m.id::text)) AS qtd
    FROM caixa_movimentos m JOIN caixa_contas k ON k.id = m.caixa
    WHERE ${ONDE}
      AND m.detalhes->'recebimento'->>'previsto' >= $1 ${caixas ? 'AND m.caixa = ANY($2::int[])' : ''} AND ${SEM_DEVOLUCAO}
    GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3`, params);
  const nomes = await formas.nomes();
  const itens = rows.map((x) => {
    const bruto = Number(x.bruto);
    const taxa = Number(x.taxa);
    return { previsto: x.previsto, forma: x.forma, nome: nomes[x.forma] || x.forma, caixa: x.caixa, caixaNome: x.caixa_nome, bruto, taxa, liquido: bruto - taxa, qtd: Number(x.qtd) };
  });
  const somar = (lista) => lista.reduce((s, x) => ({ bruto: s.bruto + x.bruto, taxa: s.taxa + x.taxa, liquido: s.liquido + x.liquido }), { bruto: 0, taxa: 0, liquido: 0 });
  const proximoDe = (lista) => (lista.length ? { data: lista[0].previsto, valor: somar(lista.filter((x) => x.previsto === lista[0].previsto)).liquido } : null);
  const porCaixa = {};
  for (const id of [...new Set(itens.map((x) => x.caixa))]) {
    const doCaixa = itens.filter((x) => x.caixa === id);
    porCaixa[id] = { total: somar(doCaixa).liquido, proximo: proximoDe(doCaixa) };
  }
  return { ...vazio, itens, total: somar(itens), proximo: proximoDe(itens), porCaixa, devolvidas: { qtd: Number(dev.qtd), bruto: Number(dev.bruto) } };
}

module.exports = { listar, esquecer };
