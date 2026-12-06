// Pedido pago antes da entrega e cancelado depois que o caixa do pagamento FECHOU.
// Decisão do dono (05/12, segunda resposta): "Cancelar e devolver hoje". O pedido cancela normalmente; a devolução entra
// como saída "Estorno do pedido #N" no caixa aberto de hoje, na mesma forma do pagamento. O caixa e o fechamento do dia
// do pagamento não mudam. Sem caixa aberto, recusa com a orientação de abrir o caixa.
//
// Como o último caixa só fecha sem pedido em andamento (pendentesDoDia), o teste conclui o pedido pelo banco só para
// fechar o dia e depois o devolve ao status de antes. É o caso dos pedidos de produção pagos num turno que já encerrou.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('cancelar pedido pago num caixa já fechado: devolve hoje', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const loja = require('../src/loja');
  const s = require('../src/servicos');
  const cardapio = loja.obter().cardapio;
  const produto = cardapio.produtos.find((p) => !p.esgotado && !(p.tamanhos || []).length && !p.escolha);
  const itens = [{ id: produto.id, qtd: 1 }];
  const total = Math.round((produto.preco + cardapio.lanchonete.taxaEntrega) * 100) / 100;
  const cent = (v) => Math.round(v * 100);
  const entregaTel = { modo: 'entrega', painel: true, itens, cliente: 'Maria', telefone: '17999990000', rua: 'Rua A', numero: '10', bairro: 'Centro', pag: 'dinheiro' };
  const saldo = async (papel) => Number((await db.query('SELECT saldo FROM caixa_contas WHERE papel = $1', [papel])).rows[0].saldo);
  const conta = async (papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  const devolucoes = async (num) => (await db.query("SELECT * FROM caixa_movimentos WHERE chave = $1", [`pedido:${num}:devolucao`])).rows;
  const vendasAtivas = async (num) => (await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE pedido = $1 AND origem = 'venda' AND status = 'ativo'", [num])).rows[0].n;

  /* Dia 1: dois pedidos pagos antes (dinheiro e Pix) e o dia fecha com eles ainda na cozinha */
  const primeiro = await abrirGaveta(s, 0);
  const din = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'dinheiro', recebido: 100 } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  const pix = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'pix', esperado: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  await s.avancarPedido(din.num, { de: 'novo' }, 'Ana', 'atendente');
  await db.query("UPDATE pedidos SET status = 'concluido' WHERE num = ANY($1)", [[din.num, pix.num]]);
  await fecharGaveta(s, { contado: total }, 'Ana');
  await db.query("UPDATE pedidos SET status = (CASE WHEN num = $1 THEN 'preparo' ELSE 'novo' END) WHERE num = ANY($2)", [din.num, [din.num, pix.num]]);
  assert.equal((await db.query('SELECT count(*)::int AS n FROM caixas WHERE aberto')).rows[0].n, 0, 'o dia do pagamento encerrou');
  const { rows: [fechamento] } = await db.query('SELECT id, contado, esperado, diferenca, dados FROM caixa_sessoes WHERE caixa = $1 AND NOT aberta ORDER BY id DESC LIMIT 1', [await conta('gaveta')]);
  const vendasDin = await vendasAtivas(din.num);
  const vendasPix = await vendasAtivas(pix.num);
  assert.ok(vendasDin > 0 && vendasPix > 0);

  await t.test('sem caixa aberto: recusa e o pedido continua como estava', async () => {
    await vaiFalhar(() => s.cancelarPedido(din.num, 'Ana', 'Cliente desistiu'), 409, /Abra o caixa para registrar a devolução e depois cancele o pedido\./);
    const { rows: [p] } = await db.query('SELECT status FROM pedidos WHERE num = $1', [din.num]);
    assert.equal(p.status, 'preparo');
    assert.equal((await devolucoes(din.num)).length, 0);
  });

  /* Dia 2: a gaveta abre com o que tinha (o dinheiro do pedido ficou nela) */
  const segundo = await abrirGaveta(s, total);
  assert.notEqual(segundo.turno, primeiro.turno);

  await t.test('dinheiro: saída "Estorno do pedido" na gaveta de hoje; o dia do pagamento não muda', async () => {
    const gaveta = await saldo('gaveta');
    const c = await s.cancelarPedido(din.num, 'Ana', 'Cliente desistiu');
    assert.equal(c.status, 'cancelado');
    const [d] = await devolucoes(din.num);
    assert.ok(d, 'a devolução foi lançada');
    assert.deepEqual([d.direcao, d.origem, d.forma, Number(d.valor), d.status, d.caixa, d.data instanceof Date ? d.data.toISOString().slice(0, 10) : String(d.data).slice(0, 10)],
      ['saida', 'estorno', 'dinheiro', cent(total), 'ativo', await conta('gaveta'), segundo.dia]);
    assert.match(d.descricao, new RegExp(`^Estorno do pedido #${din.num} · Cliente desistiu`));
    assert.equal(await saldo('gaveta'), gaveta - cent(total), 'o dinheiro saiu da gaveta de hoje');
    /* O pedido aponta para a saída de hoje (as telas mostram "devolva ao cliente") */
    assert.deepEqual([c.estorno.devolucao, c.estorno.movimento, c.estorno.valor, c.estorno.forma, c.pagoAntes.devolver, c.pagoAntes.saiuDoCaixa], [true, Number(d.id), total, 'dinheiro', true, true]);
    /* O caixa e o fechamento do dia do pagamento ficam intactos */
    assert.equal(await vendasAtivas(din.num), vendasDin, 'a venda do dia do pagamento continua lá');
    const { rows: [depois] } = await db.query('SELECT contado, esperado, diferenca, dados FROM caixa_sessoes WHERE id = $1', [fechamento.id]);
    assert.deepEqual(depois, { contado: fechamento.contado, esperado: fechamento.esperado, diferenca: fechamento.diferenca, dados: fechamento.dados });
  });

  await t.test('repetir o cancelamento não devolve duas vezes', async () => {
    await vaiFalhar(() => s.cancelarPedido(din.num, 'Ana', 'Cliente desistiu'), 409, /finalizado/);
    assert.equal((await devolucoes(din.num)).length, 1);
  });

  await t.test('Pix: a devolução sai da conta Pix, registrada para devolver', async () => {
    const banco = await saldo('banco');
    const c = await s.cancelarPedido(pix.num, 'Ana', 'Endereço fora da área');
    const [d] = await devolucoes(pix.num);
    assert.deepEqual([d.direcao, d.origem, d.forma, Number(d.valor), d.caixa], ['saida', 'estorno', 'pix', cent(total), await conta('banco')]);
    assert.equal(await saldo('banco'), banco - cent(total));
    assert.equal(c.estorno.movimento, Number(d.id));
    assert.equal(await vendasAtivas(pix.num), vendasPix);
  });

  await t.test('pago no turno aberto continua com o estorno do próprio lançamento (sem saída nova)', async () => {
    const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'pix', esperado: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    const c = await s.cancelarPedido(p.num, 'Ana', 'Cliente desistiu');
    assert.equal(c.estorno.devolucao, undefined);
    assert.equal((await devolucoes(p.num)).length, 0);
    assert.equal(await vendasAtivas(p.num), 0, 'o pagamento foi estornado');
  });
});
