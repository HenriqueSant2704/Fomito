// Pago antes em mais de uma forma (Miguel, 18/12): "Já foi pago" (Lançar pedido) e "Registrar pagamento" (botão Pagamento
// do cartão) também em partes, ex.: R$ 17 no Pix e o resto em dinheiro.
//   • Um lançamento antecipado por forma; o pedido guarda pagamentoMov (o primeiro) e pagamentoMovs (todos), pagoCom "misto".
//   • Entrega: a taxa de entrega é repartida entre as partes (taxaParte) e conta uma vez só; o motoboy não cobra nada.
//   • Cancelar no mesmo dia: TODAS as partes são estornadas no caixa (os saldos voltam ao que eram).
//   • Cancelar depois que o caixa fechou: uma devolução por forma, cada uma no caixa escolhido para ela ("Devolver de").
//   • Uma forma só continua igual (testes pago-antes, devolucao-*).
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, ADMIN, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('pago antes em partes: Já foi pago, Registrar pagamento e cancelamento', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const mov = require('../src/caixa/movimentos');
  const cardapio = loja.obter().cardapio;
  const produto = cardapio.produtos.find((p) => !p.esgotado && !(p.tamanhos || []).length && !p.escolha);
  const taxa = cardapio.lanchonete.taxaEntrega;
  assert.ok(taxa > 0, 'a loja de teste cobra taxa de entrega');
  const arred = (n) => Math.round(n * 100) / 100;
  const cent = (v) => Math.round(v * 100);
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  const linhas = async (num) => (await db.query(`SELECT m.id, m.valor, m.forma, m.descricao, m.detalhes, m.status, k.papel FROM caixa_movimentos m JOIN caixa_contas k ON k.id = m.caixa
    WHERE m.pedido = $1 AND m.origem = 'venda' ORDER BY m.id`, [num])).rows;
  const id = async (papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;
  const saldos = async (papel) => (await mov.saldosPorForma(db, [await id(papel)]))[await id(papel)];
  const qtd = 4;
  const itens = [{ id: produto.id, qtd }];
  const lanche = arred(produto.preco * qtd);
  const total = arred(lanche + taxa);
  const entrega = { modo: 'entrega', painel: true, itens, cliente: 'Maria', telefone: '17999990002', rua: 'Rua A', numero: '10', bairro: 'Centro', pag: 'dinheiro' };
  const quem = { equipe: true, por: 'Ana', perfil: 'atendente' };

  await abrirGaveta(s, 0);

  await t.test('Já foi pago em partes (entrega): R$ 1 no Pix + dinheiro; a taxa conta uma vez só', async () => {
    const pix = 1; // menor que a taxa: a taxa vai para as duas partes
    const resto = arred(total - pix);
    await vaiFalhar(() => s.criarPedido({ ...entrega, pagoAntes: { esperado: total, pagamentos: [{ forma: 'pix', valor: pix }, { forma: 'dinheiro', valor: resto - 1, recebido: 200 }] } }, quem), 400, /somam/);
    await vaiFalhar(() => s.criarPedido({ ...entrega, pagoAntes: { pagamentos: [{ forma: 'pix', valor: pix }, { forma: 'dinheiro', valor: resto, recebido: 200 }] } }, quem), 400);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM pedidos')).rows[0].n, 0, 'nada foi gravado');
    const banco = (await saldos('banco')).pix;
    const gaveta = (await saldos('gaveta')).dinheiro;
    const p = await s.criarPedido({ ...entrega, pagoAntes: { esperado: total, pagamentos: [{ forma: 'pix', valor: pix }, { forma: 'dinheiro', valor: resto, recebido: 200 }] } }, quem);
    assert.equal(p.pagoAntecipado, true);
    assert.equal(p.pagoCom, 'misto');
    assert.equal(p.pagamentoMovs.length, 2);
    assert.equal(p.pagamentoMov, p.pagamentoMovs[0]);
    assert.deepEqual(p.pagamentos.map((x) => [x.forma, x.valor]), [['pix', pix], ['dinheiro', resto]]);
    assert.equal(p.trocoDado, arred(200 - resto));
    assert.equal((await saldos('banco')).pix, banco + cent(pix));
    assert.equal((await saldos('gaveta')).dinheiro, gaveta + cent(resto));
    const ls = await linhas(p.num);
    assert.ok(ls.every((x) => x.detalhes.antecipado === true), 'todas as partes são antecipadas');
    const taxas = ls.filter((x) => /^Taxa de entrega/.test(x.descricao));
    assert.equal(taxas.reduce((s2, x) => s2 + Number(x.valor), 0), cent(taxa), 'a taxa de entrega soma uma vez só');
    assert.equal(ls.reduce((s2, x) => s2 + Number(x.valor), 0), cent(total));
    /* O motoboy só entrega: nada é cobrado */
    await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente');
    await s.avancarPedido(p.num, { de: 'preparo' }, 'Ana', 'atendente');
    await s.sairParaEntrega([p.num], 'Leo');
    await vaiFalhar(() => s.concluirEntrega(p.num, { pagamentos: [{ forma: 'pix', valor: total }] }, 'Leo', 'motoboy'), 409, /já foi pago/);
    const feito = await s.concluirEntrega(p.num, {}, 'Leo', 'motoboy');
    assert.equal(feito.status, 'concluido');
    assert.equal((await linhas(p.num)).length, ls.length, 'nada entrou de novo');
  });

  let retirada;
  await t.test('Registrar pagamento em partes (retirada em preparo) e cancelar no mesmo dia: todas as partes estornadas', async () => {
    const p = await s.criarPedido({ modo: 'local', painel: true, itens, cliente: 'Balcão · João', telefone: '17999990001' }, quem);
    retirada = p;
    await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente');
    const banco = (await saldos('banco')).pix;
    const gaveta = (await saldos('gaveta')).dinheiro;
    const maq = (await saldos('maquininha')).cartao;
    await vaiFalhar(() => s.pagarPedido(p.num, { pagamentos: [{ forma: 'pix', valor: 17 }, { forma: 'dinheiro', valor: arred(lanche - 17), recebido: 100 }] }, 'Ana', 'atendente'), 400);
    const pago = await s.pagarPedido(p.num, { esperado: lanche, pagamentos: [{ forma: 'pix', valor: 17 }, { forma: 'credito', valor: 5 }, { forma: 'dinheiro', valor: arred(lanche - 22), recebido: 100 }] }, 'Ana', 'atendente');
    assert.equal(pago.pagoCom, 'misto');
    assert.equal(pago.pagamentoMovs.length, 3);
    assert.equal((await linhas(p.num)).length, 3);
    /* Pagar de novo: recusa */
    await vaiFalhar(() => s.pagarPedido(p.num, { esperado: lanche, pagamentos: [{ forma: 'pix', valor: lanche }] }, 'Ana', 'atendente'), 409);
    /* Cancelar: as três partes saem do caixa */
    const c = await s.cancelarPedido(p.num, 'Ana', 'Cliente desistiu', { usuario: ADMIN });
    assert.equal(c.status, 'cancelado');
    assert.equal(c.estorno.valor, lanche);
    assert.equal(c.estorno.forma, 'misto');
    assert.equal(c.estorno.partes.length, 3);
    assert.ok((await linhas(p.num)).every((x) => x.status !== 'ativo'), 'nenhuma parte ficou ativa');
    assert.equal((await saldos('banco')).pix, banco);
    assert.equal((await saldos('gaveta')).dinheiro, gaveta);
    assert.equal((await saldos('maquininha')).cartao, maq);
    await vaiFalhar(() => s.cancelarPedido(p.num, 'Ana', 'de novo', { usuario: ADMIN }), 409);
  });

  await t.test('pago em partes num caixa que já fechou: uma devolução por forma, no caixa de cada uma', async () => {
    const p = await s.criarPedido({ ...entrega, pagoAntes: { esperado: total, pagamentos: [{ forma: 'pix', valor: 17 }, { forma: 'dinheiro', valor: arred(total - 17), recebido: arred(total - 17) }] } }, quem);
    /* Fecha o dia (o pedido de entrega ainda está em Novos: conclui só para fechar e depois volta) */
    const din = (await saldos('gaveta')).dinheiro;
    await db.query("UPDATE pedidos SET status = 'concluido' WHERE num = $1", [p.num]);
    await fecharGaveta(s, { contado: din / 100 }, 'Ana');
    await db.query("UPDATE pedidos SET status = 'novo' WHERE num = $1", [p.num]);
    await abrirGaveta(s, din / 100);
    const op = await s.opcoesDevolucao(p.num, ADMIN);
    assert.equal(op.precisa, true);
    assert.equal(op.forma, 'misto');
    assert.equal(op.valor, total);
    assert.deepEqual(op.partes.map((x) => [x.forma, x.valor]).sort(), [['dinheiro', arred(total - 17)], ['pix', 17]]);
    const pixOp = op.partes.find((x) => x.forma === 'pix');
    assert.equal(pixOp.padrao, await id('banco'));
    /* Caixa errado para o Pix (a gaveta não guarda Pix): recusa e nada muda */
    await vaiFalhar(async () => s.cancelarPedido(p.num, 'Dono', 'Cliente desistiu', { caixas: { pix: await id('gaveta') }, usuario: ADMIN }), 400, /não guarda Pix/);
    await vaiFalhar(() => s.cancelarPedido(p.num, 'Dono', 'Cliente desistiu', { caixas: { pix: 'x' }, usuario: ADMIN }), 400);
    assert.equal((await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE chave LIKE $1", [`pedido:${p.num}:devolucao%`])).rows[0].n, 0);
    const banco = (await saldos('banco')).pix;
    const gaveta = (await saldos('gaveta')).dinheiro;
    const c = await s.cancelarPedido(p.num, 'Dono', 'Cliente desistiu', { caixas: { pix: await id('banco'), dinheiro: await id('gaveta') }, usuario: ADMIN });
    assert.equal(c.status, 'cancelado');
    assert.equal(c.estorno.devolucao, true);
    assert.equal(c.estorno.valor, total);
    assert.equal(c.estorno.partes.length, 2);
    const devs = (await db.query("SELECT forma, valor, caixa, origem, direcao FROM caixa_movimentos WHERE chave LIKE $1 ORDER BY forma", [`pedido:${p.num}:devolucao:%`])).rows;
    assert.deepEqual(devs.map((x) => [x.forma, Number(x.valor), x.caixa, x.origem, x.direcao]), [
      ['dinheiro', cent(total - 17), await id('gaveta'), 'estorno', 'saida'],
      ['pix', 1700, await id('banco'), 'estorno', 'saida'],
    ]);
    assert.equal((await saldos('banco')).pix, banco - 1700);
    assert.equal((await saldos('gaveta')).dinheiro, gaveta - cent(total - 17));
  });

  await t.test('uma forma só continua igual (sem pagamentoMovs)', async () => {
    const p = await s.criarPedido({ ...entrega, pagoAntes: { forma: 'pix', esperado: total } }, quem);
    assert.equal(p.pagoCom, 'pix');
    assert.equal(p.pagamentoMovs, undefined);
    assert.equal(p.pagamentos, undefined);
    const c = await s.cancelarPedido(p.num, 'Ana', 'Cliente desistiu', { usuario: ADMIN });
    assert.deepEqual([c.estorno.valor, c.estorno.forma, c.estorno.partes], [total, 'pix', undefined]);
    assert.ok(retirada);
  });
});
