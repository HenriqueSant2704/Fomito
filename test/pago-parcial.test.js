// Pago só uma parte antes (Miguel, 18/12): ex.: o cliente paga R$ 17 no Pix antes e o resto na entrega (ao motoboy) ou na
// retirada, em qualquer forma.
//   • "Já foi pago" (Lançar pedido) e "Registrar pagamento" com parcial: true → pedido.adiantado; não é "já pago".
//   • O motoboy e a retirada cobram só o que falta; a taxa de entrega conta uma vez só (parte antes + parte depois).
//   • Registrar pagamento do que falta: o pedido vira "já pago" com todas as partes.
//   • Cancelar devolve a parte paga; com parte paga não há desconto, edição nem Frente de caixa.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, ADMIN, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('pago só uma parte antes: o resto na entrega ou na retirada', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const mov = require('../src/caixa/movimentos');
  const cardapio = loja.obter().cardapio;
  const produto = cardapio.produtos.find((p) => !p.esgotado && !(p.tamanhos || []).length && !p.escolha);
  const taxa = cardapio.lanchonete.taxaEntrega;
  assert.ok(taxa > 0);
  const arred = (n) => Math.round(n * 100) / 100;
  const cent = (v) => Math.round(v * 100);
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  const linhas = async (num) => (await db.query(`SELECT m.valor, m.forma, m.descricao, m.status, m.detalhes FROM caixa_movimentos m WHERE m.pedido = $1 AND m.origem = 'venda' ORDER BY m.id`, [num])).rows;
  const id = async (papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;
  const saldos = async (papel) => (await mov.saldosPorForma(db, [await id(papel)]))[await id(papel)];
  const lanche = arred(produto.preco * 4);
  const total = arred(lanche + taxa);
  const entrega = { modo: 'entrega', painel: true, itens: [{ id: produto.id, qtd: 4 }], cliente: 'Maria', telefone: '17999990002', rua: 'Rua A', numero: '10', bairro: 'Centro', pag: 'dinheiro', troco: 100 };
  const retirada = { modo: 'local', painel: true, itens: [{ id: produto.id, qtd: 4 }], cliente: 'João', telefone: '17999990001' };
  const quem = { equipe: true, por: 'Ana', perfil: 'atendente' };
  await abrirGaveta(s, 0);

  await t.test('entrega: R$ 17 no Pix antes, o motoboy cobra o resto em dinheiro; a taxa conta uma vez só', async () => {
    await vaiFalhar(() => s.criarPedido({ ...entrega, pagoAntes: { parcial: true, esperado: total, pagamentos: [{ forma: 'pix', valor: total + 1 }] } }, quem), 400, /somam/);
    await vaiFalhar(() => s.criarPedido({ ...entrega, pagoAntes: { parcial: true, esperado: total, ajuste: { cobrado: total - 5, motivo: 'x' }, pagamentos: [{ forma: 'pix', valor: 17 }] } }, { ...quem, perfil: 'admin' }), 400);
    const p = await s.criarPedido({ ...entrega, pagoAntes: { parcial: true, esperado: total, pagamentos: [{ forma: 'pix', valor: 17 }] } }, quem);
    assert.equal(p.adiantado.valor, 17);
    assert.ok(!p.pagoAntecipado && !p.pagoAntes, 'não é "já pago"');
    assert.equal(p.pag, 'dinheiro', 'a forma combinada para o resto continua');
    assert.equal(p.troco, null);
    assert.equal(s.aReceber(p), arred(total - 17));
    assert.equal(p.pagamentoMovs.length, 1);
    await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente');
    await s.avancarPedido(p.num, { de: 'preparo' }, 'Ana', 'atendente');
    await s.sairParaEntrega([p.num], 'Leo');
    const resto = arred(total - 17);
    await vaiFalhar(() => s.concluirEntrega(p.num, { forma: 'dinheiro', recebido: resto, ajuste: { cobrado: resto - 1, motivo: 'troco' } }, 'Leo', 'motoboy', { perfil: 'admin' }), 400);
    await vaiFalhar(() => s.concluirEntrega(p.num, { pagamentos: [{ forma: 'pix', valor: total }] }, 'Leo', 'motoboy'), 400, /somam/);
    await vaiFalhar(() => s.concluirEntrega(p.num, { forma: 'dinheiro', recebido: resto - 1 }, 'Leo', 'motoboy'), 400);
    const feito = await s.concluirEntrega(p.num, { forma: 'dinheiro', recebido: 50 }, 'Leo', 'motoboy');
    assert.equal(feito.status, 'concluido');
    assert.equal(feito.pagoCom, 'misto');
    assert.deepEqual(feito.pagamentos.map((x) => [x.forma, x.valor]), [['pix', 17], ['dinheiro', resto]]);
    assert.equal(feito.trocoDado, arred(50 - resto));
    const ls = await linhas(p.num);
    assert.equal(ls.reduce((a, x) => a + Number(x.valor), 0), cent(total), 'entrou o valor do pedido, nem mais nem menos');
    assert.equal(ls.filter((x) => /^Taxa de entrega/.test(x.descricao)).reduce((a, x) => a + Number(x.valor), 0), cent(taxa), 'a taxa uma vez só');
    assert.ok(ls.some((x) => x.forma === 'pix' && x.detalhes.antecipado === true), 'o Pix foi a loja que recebeu');
    assert.ok(ls.some((x) => x.forma === 'dinheiro' && !x.detalhes.antecipado), 'o dinheiro foi o motoboy');
  });

  await t.test('retirada: parte no Registrar pagamento, o resto na retirada (outra forma)', async () => {
    const p = await s.criarPedido(retirada, quem);
    await vaiFalhar(() => s.pagarPedido(p.num, { parcial: true, esperado: lanche, forma: 'pix' }, 'Ana', 'atendente'), 400);
    const pago = await s.pagarPedido(p.num, { parcial: true, esperado: lanche, pagamentos: [{ forma: 'pix', valor: 20 }] }, 'Ana', 'atendente');
    assert.equal(pago.adiantado.valor, 20);
    /* Com parte paga: sem desconto, sem edição, fora da Frente de caixa */
    await vaiFalhar(() => s.ajustarPedido(p.num, { tipo: 'desconto', modo: 'valor', valor: 2, motivo: 'teste' }, 'Dono', 'admin', { perfil: 'admin' }), 409, /pagos antes/);
    await vaiFalhar(() => s.editarPedido(p.num, { itens: [{ id: produto.id, qtd: 1 }] }, 'Dono', { perfil: 'admin' }), 409);
    await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente');
    await s.avancarPedido(p.num, { de: 'preparo' }, 'Ana', 'atendente');
    await vaiFalhar(() => s.avancarPedido(p.num, { de: 'pronto', forma: 'credito', esperado: lanche }, 'Ana', 'atendente'), 409);
    const r = await s.avancarPedido(p.num, { de: 'pronto', forma: 'credito', esperado: arred(lanche - 20) }, 'Ana', 'atendente');
    assert.equal(r.status, 'concluido');
    assert.deepEqual(r.pagamentos.map((x) => [x.forma, x.valor]), [['pix', 20], ['credito', arred(lanche - 20)]]);
    assert.equal((await linhas(p.num)).reduce((a, x) => a + Number(x.valor), 0), cent(lanche));
  });

  await t.test('Registrar pagamento do que falta: vira "já pago" e o motoboy não cobra nada', async () => {
    const p = await s.criarPedido({ ...entrega, pagoAntes: { parcial: true, esperado: total, pagamentos: [{ forma: 'pix', valor: 10 }] } }, quem);
    const resto = arred(total - 10);
    const pago = await s.pagarPedido(p.num, { forma: 'credito', esperado: resto }, 'Ana', 'atendente');
    assert.equal(pago.pagoAntecipado, true);
    assert.equal(pago.adiantado, null);
    assert.equal(pago.pagoCom, 'misto');
    assert.equal(pago.pagamentoMovs.length, 2);
    const ls = await linhas(p.num);
    assert.equal(ls.reduce((a, x) => a + Number(x.valor), 0), cent(total));
    assert.equal(ls.filter((x) => /^Taxa de entrega/.test(x.descricao)).reduce((a, x) => a + Number(x.valor), 0), cent(taxa));
    await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente');
    await s.avancarPedido(p.num, { de: 'preparo' }, 'Ana', 'atendente');
    await s.sairParaEntrega([p.num], 'Leo');
    await vaiFalhar(() => s.concluirEntrega(p.num, { forma: 'dinheiro', recebido: 100 }, 'Leo', 'motoboy'), 409, /já foi pago/);
    assert.equal((await s.concluirEntrega(p.num, {}, 'Leo', 'motoboy')).status, 'concluido');
  });

  await t.test('cancelar com parte paga: a parte sai do caixa', async () => {
    const banco = (await saldos('banco')).pix;
    const p = await s.criarPedido({ ...entrega, pagoAntes: { parcial: true, esperado: total, pagamentos: [{ forma: 'pix', valor: 30 }] } }, quem);
    assert.equal((await saldos('banco')).pix, banco + 3000);
    const c = await s.cancelarPedido(p.num, 'Dono', 'Cliente desistiu', { usuario: ADMIN });
    assert.equal(c.status, 'cancelado');
    assert.deepEqual([c.estorno.valor, c.estorno.forma], [30, 'pix']);
    assert.equal(c.pagoAntes.devolver, true);
    assert.equal((await saldos('banco')).pix, banco);
    assert.ok((await linhas(p.num)).every((x) => x.status !== 'ativo'));
  });
});
