// Ticket médio com a mesa separada por pessoa (12/12, decisão do dono): a mesa em que cada pessoa pagou o seu
// (servicos.receberParte cria uma comanda fechada por pessoa, com dados.parteDe) conta como UM pedido na Visão geral
// e nos Relatórios, e não um por pessoa. O faturamento continua a soma do que cada um pagou.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, ADMIN, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('mesa separada por pessoa conta como 1 pedido no ticket médio', { skip: pular }, async () => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const { visaoGeral } = require('../src/visao-geral');
  const rel = require('../src/caixa/relatorios');
  await abrirGaveta(s, 0);
  const item = (id, preco, qtd = 1) => ({ id, qtd, preco, nome: `Item ${id}` });
  const abrir = async (mesa, abertaEm, rodadas) => {
    const total = rodadas.reduce((t, r) => t + r.itens.reduce((a, i) => a + i.preco * i.qtd, 0), 0);
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES ($1, $2, $3)', [mesa, { mesa, rodadas, abertaPor: 'equipe', abertaEm, nome: 'Mesa' }, total]);
  };
  const parte = (mesa, abertaEm, itens, valor, pessoa) => s.receberParte(mesa, { itens, pessoa, pagamentos: [{ forma: 'pix', valor }], esperado: valor, abertaEm }, 'Gil', 'garcom');

  /* Mesa 1: três pessoas, cada uma paga o seu lanche de R$ 30 (a última fecha a mesa) = 1 pedido de R$ 90 */
  const a1 = Date.now() - 60000;
  await abrir(1, a1, [{ por: 'garcom', quem: 'Gil', status: 'servido', itens: [item(1, 30), item(2, 30), item(3, 30)] }]);
  await parte(1, a1, [{ rodada: 0, item: 0, qtd: 1, id: 1 }], 30, 'João');
  await parte(1, a1, [{ rodada: 0, item: 0, qtd: 1, id: 2 }], 30, 'Maria');
  const fim = await parte(1, a1, [{ rodada: 0, item: 0, qtd: 1, id: 3 }], 30, 'Pedro');
  assert.equal(fim.tudo, true, 'a última pessoa fecha a mesa');

  /* Mesa 2: uma pessoa paga separado e o resto fecha pelo Fechar conta de sempre = 1 pedido de R$ 50 */
  const a2 = Date.now() - 50000;
  await abrir(2, a2, [{ por: 'garcom', quem: 'Gil', status: 'servido', itens: [item(4, 20), item(5, 30)] }]);
  await parte(2, a2, [{ rodada: 0, item: 0, qtd: 1, id: 4 }], 20, 'Ana');
  await s.fecharComanda(2, { pagamentos: [{ forma: 'dinheiro', valor: 30, recebido: 30 }], esperado: 30, abertaEm: a2 }, 'Dono', 'admin', ADMIN);

  /* Mesa 3: conta inteira, sem separar = 1 pedido de R$ 40 */
  const a3 = Date.now() - 40000;
  await abrir(3, a3, [{ por: 'garcom', quem: 'Gil', status: 'servido', itens: [item(6, 40)] }]);
  await s.fecharComanda(3, { pagamentos: [{ forma: 'credito', valor: 40 }], esperado: 40, abertaEm: a3 }, 'Dono', 'admin', ADMIN);

  const { rows: [{ n }] } = await db.query('SELECT count(*)::int AS n FROM comandas WHERE NOT aberta');
  assert.equal(n, 6, 'são 6 comandas fechadas (uma por pessoa)');

  const r = await visaoGeral({ periodo: 'hoje' }, ADMIN);
  assert.equal(r.numeros.faturamento, 18000, 'o faturamento é a soma do que cada um pagou');
  assert.equal(r.numeros.pedidos, 3, 'mas são 3 mesas = 3 pedidos');
  assert.equal(r.numeros.ticket, 6000, 'ticket médio = 180 ÷ 3');
  assert.equal(r.numeros.canais.mesa.pedidos, 3);
  assert.equal(r.grafico.pontos.reduce((t, x) => t + x.pedidos, 0), 3, 'o gráfico por hora também conta 3');

  const v = await rel.vendas({ de: r.periodo.de, ate: r.periodo.ate }, ADMIN);
  assert.equal(v.totais.pedidos, 3, 'Relatórios › Vendas conta igual');
  assert.equal(v.totais.ticket, 6000);
  assert.equal(v.canais.mesa.pedidos, 3);
  assert.equal(v.canais.mesa.ticket, 6000);

  /* Os itens vendidos de todas as partes continuam contados (3 + 2 + 1) */
  assert.equal(v.produtos.reduce((t, x) => t + x.qtd, 0), 6);
});
