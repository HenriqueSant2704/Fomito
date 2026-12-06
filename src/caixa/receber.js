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
async function listar(c = db, { caixas = null, hoje = dia() } = {}) {
  const params = [hoje];
  if (caixas) params.push(caixas);
  const { rows } = await c.query(`
    SELECT m.detalhes->'recebimento'->>'previsto' AS previsto, m.forma, m.caixa, k.nome AS caixa_nome,
      sum(m.valor)::bigint AS bruto, sum(COALESCE((m.detalhes->'taxa'->>'valor')::bigint, 0))::bigint AS taxa,
      count(DISTINCT COALESCE(m.detalhes->>'ref', m.id::text)) AS qtd
    FROM caixa_movimentos m JOIN caixa_contas k ON k.id = m.caixa
    WHERE m.status = 'ativo' AND m.origem = 'venda' AND m.direcao = 'entrada' AND m.detalhes ? 'recebimento'
      AND m.detalhes->'recebimento'->>'previsto' >= $1 ${caixas ? 'AND m.caixa = ANY($2::int[])' : ''}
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
  return { hoje, itens, total: somar(itens), proximo: proximoDe(itens), porCaixa };
}

module.exports = { listar };
