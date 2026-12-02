// Pedido pago antes (02/12): o cliente paga antes de receber ou retirar (ex.: Pix por telefone).
// O pagamento entra no caixa de quem recebeu, o motoboy e a retirada não cobram de novo,
// e se o pedido for cancelado depois de pago, o pagamento sai do caixa.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('pedido pago antes da entrega ou da retirada', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const loja = require('../src/loja');
  const s = require('../src/servicos');
  const { resumoCaixa } = require('../src/regras');
  const { dados: cardapio } = { dados: loja.obter().cardapio };
  const produto = cardapio.produtos.find((p) => !p.esgotado && !(p.tamanhos || []).length && !p.escolha);
  const itens = [{ id: produto.id, qtd: 1 }];
  const taxa = cardapio.lanchonete.taxaEntrega;
  const total = Math.round((produto.preco + taxa) * 100) / 100;
  const saldo = async (papel) => Number((await db.query('SELECT saldo FROM caixa_contas WHERE papel = $1', [papel])).rows[0].saldo);
  const caixaDoDia = async () => (await db.query('SELECT dados FROM caixas WHERE aberto')).rows[0].dados;
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  const entregaTel = { modo: 'entrega', painel: true, itens, cliente: 'Maria', telefone: '17999990000', rua: 'Rua A', numero: '10', bairro: 'Centro', pag: 'dinheiro' };

  await abrirGaveta(s, 0);

  await t.test('Lançar pedido "Já foi pago" (Pix): entra no caixa agora, com a taxa à parte, fora da bolsa do motoboy', async () => {
    const banco = await saldo('banco');
    const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'pix' } }, { equipe: true, por: 'Ana' });
    assert.equal(p.pagoCom, 'pix');
    assert.equal(p.pagoAntes.por, 'Ana');
    assert.equal(await saldo('banco'), banco + Math.round(total * 100));
    const m = (await caixaDoDia()).movimentos.find((x) => x.pedido === p.num);
    assert.equal(m.antecipado, true);
    assert.equal(m.tipo, 'entrega');
    assert.equal(m.por, 'Ana');
    const r = resumoCaixa(await caixaDoDia());
    assert.equal(Object.keys(r.bolsas).length, 0, 'não vai para a bolsa de nenhum motoboy');
    assert.equal(r.vendas, total);

    /* A cozinha faz, o motoboy sai e finaliza SEM cobrar: nada entra de novo */
    await s.avancarPedido(p.num, {}, 'Ana');
    await s.avancarPedido(p.num, {}, 'Ana');
    await s.sairParaEntrega([p.num], 'Leo');
    const feito = await s.concluirEntrega(p.num, {}, 'Leo');
    assert.equal(feito.status, 'concluido');
    assert.equal(feito.pagoCom, 'pix');
    assert.equal((await caixaDoDia()).movimentos.filter((x) => x.pedido === p.num).length, 1, 'um pagamento só');
    assert.equal(await saldo('banco'), banco + Math.round(total * 100));
  });

  await t.test('pedido do cardápio marcado como pago no painel, com outro valor combinado (desconto com motivo)', async () => {
    const p = await s.criarPedido({ ...entregaTel }, { equipe: true, por: 'Ana' });
    await vaiFalhar(() => s.pagarPedidoAntes(p.num, { forma: 'pix', ajuste: { cobrado: total - 2 } }, 'Ana'), 400, /motivo/);
    const pago = await s.pagarPedidoAntes(p.num, { forma: 'pix', ajuste: { cobrado: total - 2, motivo: 'Cliente só tinha isso' } }, 'Ana');
    assert.equal(pago.ajusteValor.cobrado, total - 2);
    await vaiFalhar(() => s.pagarPedidoAntes(p.num, { forma: 'pix' }, 'Ana'), 409, /já está marcado como pago/);
    const m = (await caixaDoDia()).movimentos.find((x) => x.pedido === p.num);
    assert.equal(m.valor, total - 2);
    assert.equal(m.ajuste.diferenca, -2);
  });

  await t.test('retirada paga antes no dinheiro: troco calculado e "Cliente retirou" não cobra de novo', async () => {
    const gaveta = await saldo('gaveta');
    const p = await s.criarPedido({ modo: 'local', painel: true, itens, cliente: 'Zé', pagoAntes: { forma: 'dinheiro', recebido: 50 } }, { equipe: true, por: 'Ana' });
    assert.equal(p.trocoDado, Math.round((50 - produto.preco) * 100) / 100);
    assert.equal(await saldo('gaveta'), gaveta + Math.round(produto.preco * 100));
    await s.avancarPedido(p.num, {}, 'Ana');
    await s.avancarPedido(p.num, {}, 'Ana');
    const fim = await s.avancarPedido(p.num, {}, 'Ana'); // cliente retirou, sem forma
    assert.equal(fim.status, 'concluido');
    assert.equal((await caixaDoDia()).movimentos.filter((x) => x.pedido === p.num).length, 1);
    assert.equal(await saldo('gaveta'), gaveta + Math.round(produto.preco * 100));
  });

  await t.test('cancelar um pedido já pago: o pagamento sai do caixa e o pedido avisa para devolver', async () => {
    const banco = await saldo('banco');
    const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'pix' } }, { equipe: true, por: 'Ana' });
    assert.equal(await saldo('banco'), banco + Math.round(total * 100));
    const vendasAntes = resumoCaixa(await caixaDoDia()).vendas;
    const c = await s.cancelarPedido(p.num, 'Ana', 'Cliente desistiu');
    assert.equal(c.pagoAntes.devolver, true);
    assert.equal(c.pagoAntes.saiuDoCaixa, true);
    assert.equal(await saldo('banco'), banco, 'o Pix saiu do caixa');
    assert.equal(resumoCaixa(await caixaDoDia()).vendas, Math.round((vendasAntes - total) * 100) / 100);
    const m = (await caixaDoDia()).movimentos.find((x) => x.pedido === p.num);
    assert.ok(m.desfeita);
  });

  await t.test('convênio e pedido finalizado não se pagam antes', async () => {
    const p = await s.criarPedido({ ...entregaTel }, { equipe: true, por: 'Ana' });
    await db.query("UPDATE pedidos SET dados = dados || '{\"pag\":\"convenio\"}' WHERE num = $1", [p.num]);
    await vaiFalhar(() => s.pagarPedidoAntes(p.num, { forma: 'pix' }, 'Ana'), 400, /convênio/);
    await s.cancelarPedido(p.num, 'Ana', 'teste');
    await vaiFalhar(() => s.pagarPedidoAntes(p.num, { forma: 'pix' }, 'Ana'), 409, /finalizado/);
  });
});
