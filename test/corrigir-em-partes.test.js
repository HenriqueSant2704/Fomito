// Corrigir em quantas formas a conta foi paga (Miguel, 24/12): o garçom recebeu R$ 77 no Pix e R$ 43 no cartão, mas registrou
// tudo numa forma só. Em Movimentações › Corrigir pagamento:
//   • novo.pagamentos divide um pagamento em duas ou mais formas (mesa, retirada, entrega, pago antes);
//   • novo.juntar volta uma conta registrada em partes para uma forma só;
//   • o total não muda: sem desconto no relatório, taxa de entrega e serviço da mesa contados uma vez, saldos dos caixas certos.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, pagamentosAbertos, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('corrigir pagamento: uma forma ↔ mais de uma forma', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const mov = require('../src/caixa/movimentos');
  const contas = require('../public/compartilhado/js/contas-caixa.js');
  const cardapio = loja.obter().cardapio;
  const produto = cardapio.produtos.find((p) => !p.esgotado && !(p.tamanhos || []).length && !p.escolha);
  const taxa = cardapio.lanchonete.taxaEntrega;
  const arred = (n) => Math.round(n * 100) / 100;
  const cent = (n) => Math.round(n * 100);
  const motivo = 'Foi em duas formas';
  const itens = [{ id: produto.id, qtd: 4 }];
  const lanche = arred(produto.preco * 4);
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  const saldos = async () => Object.fromEntries((await db.query('SELECT papel, saldo FROM caixa_contas WHERE papel IS NOT NULL')).rows.map((x) => [x.papel, Number(x.saldo)]));
  const ativas = async (campo, num) => (await db.query(`SELECT * FROM caixa_movimentos WHERE ${campo} = $1 AND origem = 'venda' AND status = 'ativo' ORDER BY id`, [num])).rows;
  const soma = (ls, filtro = () => true) => ls.filter(filtro).reduce((x, l) => x + Number(l.valor), 0);
  const porForma = (ls) => ls.reduce((r, l) => ({ ...r, [l.forma]: (r[l.forma] || 0) + Number(l.valor) }), {});
  const dadosPedido = async (num) => (await db.query('SELECT dados FROM pedidos WHERE num = $1', [num])).rows[0].dados;
  const dadosComanda = async (num) => (await db.query('SELECT dados FROM comandas WHERE numero = $1', [num])).rows[0].dados;
  const doPedido = async (num) => (await pagamentosAbertos(db)).filter((x) => x.pedido === num);
  const daMesa = async (num) => (await pagamentosAbertos(db)).filter((x) => x.comanda === num);
  /* A correção só reparte: nada em "Descontos e acréscimos", e o caixa guardado bate com os lançamentos */
  const nadaMudou = async () => {
    assert.deepEqual(contas.correcoesDeValor(await pagamentosAbertos(db)), []);
    assert.deepEqual(await mov.conferir(), []);
  };
  const mesaPaga = async (mesa, pagamentos, extra = {}, dados = {}) => {
    const rodadas = [{ por: 'garcom', quem: 'Rui', status: 'servido', itens: [{ id: produto.id, qtd: 4, preco: produto.preco, nome: produto.nome }] }];
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES ($1, $2, $3)', [mesa, { mesa, rodadas, abertaPor: 'equipe', abertaEm: 222, nome: 'Bia', ...dados }, lanche]);
    return (await s.fecharComanda(mesa, { pagamentos, pessoas: 1, esperado: lanche, ...extra }, 'Rui', 'garcom')).numero;
  };
  const retirada = async (corpo) => {
    const p = await s.criarPedido({ modo: 'local', painel: true, itens, cliente: 'Balcão · João', telefone: '17999990001' }, { equipe: true, por: 'Ana' });
    for (const de of ['novo', 'preparo']) await s.avancarPedido(p.num, { de }, 'Ana', 'atendente');
    if (corpo) await s.avancarPedido(p.num, { de: 'pronto', esperado: lanche, ...corpo }, 'Ana', 'atendente');
    return p.num;
  };
  const entrega = async (corpo) => {
    const p = await s.criarPedido({ modo: 'entrega', painel: true, itens, cliente: 'Maria', telefone: '17999990002', rua: 'Rua A', numero: '10', bairro: 'Centro', pag: 'pix' }, { equipe: true, por: 'Ana' });
    for (const de of ['novo', 'preparo']) await s.avancarPedido(p.num, { de }, 'Ana', 'atendente');
    if (corpo) { await s.sairParaEntrega([p.num], 'Leo'); await s.concluirEntrega(p.num, corpo, 'Leo', 'motoboy'); }
    return p.num;
  };

  await abrirGaveta(s, 0);
  const parte = arred(lanche - 7.35);

  let mesa1;
  await t.test('mesa: tudo no Pix vira Pix + crédito', async () => {
    mesa1 = await mesaPaga(4, [{ forma: 'pix', valor: lanche }]);
    const [pg] = await daMesa(mesa1);
    const a = await saldos();
    await vaiFalhar(() => s.corrigirMovimento(pg.id, { pagamentos: [{ forma: 'pix', valor: lanche }] }, { motivo }, 'Dono', 'admin'), 400, /pelo menos duas/);
    await vaiFalhar(() => s.corrigirMovimento(pg.id, { pagamentos: [{ forma: 'pix', valor: 7.35 }, { forma: 'credito', valor: parte - 1 }] }, { motivo }, 'Dono', 'admin'), 400, /somam/);
    await vaiFalhar(() => s.corrigirMovimento(pg.id, { pagamentos: [{ forma: 'pix', valor: 7.35 }, { forma: 'convenio', valor: parte }] }, { motivo }, 'Dono', 'admin'), 400, /convênio/);
    await vaiFalhar(() => s.corrigirMovimento(pg.id, { pagamentos: [{ forma: 'pix', valor: 7.35 }, { forma: 'credito', valor: parte }] }, { motivo: ' ' }, 'Dono', 'admin'), 400, /motivo/);
    assert.deepEqual(await saldos(), a, 'recusado: nada muda');
    /* Quem não dá desconto (atendente sem a permissão) também corrige: o total não muda */
    await s.corrigirMovimento(pg.id, { pagamentos: [{ forma: 'credito', valor: parte }, { forma: 'pix', valor: 7.35 }] }, { motivo }, 'Ana', 'atendente');
    const b = await saldos();
    assert.equal(b.banco, a.banco - cent(parte));
    assert.equal(b.maquininha, a.maquininha + cent(parte));
    const pags = await daMesa(mesa1);
    assert.equal(pags.length, 2);
    assert.deepEqual([pags[0].id, pags[0].forma], [pg.id, 'pix'], 'o original fica com a parte da mesma forma e vem primeiro');
    assert.ok(pags.every((x) => x.por === 'Rui' && x.hora - pg.hora < 10), 'continua recebido pelo garçom, na mesma hora');
    const d = await dadosComanda(mesa1);
    assert.equal(d.forma, 'misto');
    assert.deepEqual(Object.fromEntries(d.pagamentos.map((x) => [x.forma, x.valor])), { pix: 7.35, credito: parte });
    assert.equal(d.correcoes.length, 1);
    assert.equal(d.correcoes[0].depois.partes.length, 2);
    assert.ok(!d.ajusteValor);
    const det = await mov.detalhe((await ativas('comanda', mesa1))[0].id, { nome: 'Dono', perfil: 'admin' });
    assert.equal(det.emPartes.partes.length, 2);
    await nadaMudou();
  });

  await t.test('mesa: volta para uma forma só, em dinheiro com troco, e pode dividir de novo', async () => {
    const pags = await daMesa(mesa1);
    const a = await saldos();
    await vaiFalhar(() => s.corrigirMovimento(pags[1].id, { juntar: { forma: 'dinheiro', recebido: lanche - 1 } }, { motivo }, 'Dono', 'admin'), 400, /dinheiro/);
    await s.corrigirMovimento(pags[1].id, { juntar: { forma: 'dinheiro', recebido: lanche + 10 } }, { motivo: 'Foi tudo em dinheiro' }, 'Dono', 'admin');
    const b = await saldos();
    assert.deepEqual([b.banco, b.maquininha, b.gaveta], [a.banco - 735, a.maquininha - cent(parte), a.gaveta + cent(lanche)]);
    const d = await dadosComanda(mesa1);
    assert.equal(d.forma, 'dinheiro');
    assert.deepEqual(d.pagamentos, [{ forma: 'dinheiro', valor: lanche, recebido: arred(lanche + 10), troco: 10 }]);
    await nadaMudou();
    const todos = await daMesa(mesa1);
    const junto = todos.find((x) => x.desfeita);
    assert.ok(junto.desfeita.juntada);
    await vaiFalhar(() => s.corrigirMovimento(junto.id, { forma: 'pix' }, { motivo }, 'Dono', 'admin'), 409, /já foi juntado/);
    const ativo = todos.find((x) => !x.desfeita);
    await vaiFalhar(() => s.corrigirMovimento(ativo.id, { juntar: { forma: 'pix' } }, { motivo }, 'Dono', 'admin'), 409, /já está em uma forma só/);
    await s.corrigirMovimento(ativo.id, { pagamentos: [{ forma: 'debito', valor: 7.35 }, { forma: 'pix', valor: parte }] }, { motivo }, 'Dono', 'admin');
    assert.deepEqual(porForma(await ativas('comanda', mesa1)), { debito: 735, pix: cent(parte) });
    await nadaMudou();
    /* A venda continua uma só, com o valor inteiro */
    const r = contas.resumoVendas(await pagamentosAbertos(db));
    assert.equal(cent(r.porForma.pix), cent(parte));
  });

  await t.test('entrega: a taxa conta uma vez só, na ida e na volta', async () => {
    const total = arred(lanche + taxa);
    const num = await entrega({ forma: 'pix' });
    const [pg] = await doPedido(num);
    const taxas = (ls) => soma(ls, (x) => /^Taxa de entrega · /.test(x.descricao));
    /* A primeira parte é menor que a taxa */
    await s.corrigirMovimento(pg.id, { pagamentos: [{ forma: 'pix', valor: 1 }, { forma: 'dinheiro', valor: arred(total - 1), recebido: 300 }] }, { motivo }, 'Dono', 'admin');
    let ls = await ativas('pedido', num);
    assert.equal(soma(ls), cent(total));
    assert.equal(taxas(ls), cent(taxa));
    let d = await dadosPedido(num);
    assert.equal(d.pagoCom, 'misto');
    assert.equal(d.trocoDado, arred(300 - total + 1));
    await nadaMudou();
    await s.corrigirMovimento(pg.id, { juntar: { forma: 'credito' } }, { motivo }, 'Dono', 'admin');
    ls = await ativas('pedido', num);
    assert.deepEqual(porForma(ls), { credito: cent(total) });
    assert.equal(taxas(ls), cent(taxa));
    d = await dadosPedido(num);
    assert.equal(d.pagoCom, 'credito');
    assert.equal(d.trocoDado, null);
    await nadaMudou();
  });

  await t.test('retirada com desconto: o desconto continua um só', async () => {
    const cobrado = arred(lanche - 5);
    const num = await retirada();
    await s.avancarPedido(num, { de: 'pronto', esperado: lanche, forma: 'pix', ajuste: { cobrado, motivo: 'cortesia' } }, 'Dono', 'admin');
    const [pg] = await doPedido(num);
    await s.corrigirMovimento(pg.id, { pagamentos: [{ forma: 'credito', valor: 10 }, { forma: 'debito', valor: arred(cobrado - 10) }] }, { motivo }, 'Dono', 'admin');
    const pags = await doPedido(num);
    assert.equal(pags.filter((x) => x.ajuste).length, 1);
    assert.equal(contas.descontosComCorrecoes(await pagamentosAbertos(db)), 5);
    assert.equal((await dadosPedido(num)).ajusteValor.cobrado, cobrado);
    await s.corrigirMovimento(pags.find((x) => !x.ajuste).id, { juntar: { forma: 'pix' } }, { motivo }, 'Dono', 'admin');
    const fica = (await doPedido(num)).filter((x) => !x.desfeita);
    assert.equal(fica.length, 1);
    assert.equal(fica[0].ajuste.diferenca, -5);
    assert.equal(contas.descontosComCorrecoes(await pagamentosAbertos(db)), 5);
    await nadaMudou();
  });

  await t.test('pago antes: dividido, juntado e cancelado, tudo sai do caixa', async () => {
    const a = await saldos();
    const num = await retirada();
    await s.pagarPedido(num, { forma: 'pix', esperado: lanche }, 'Ana', 'atendente');
    const [pg] = await doPedido(num);
    await s.corrigirMovimento(pg.id, { pagamentos: [{ forma: 'pix', valor: 7.35 }, { forma: 'credito', valor: parte }] }, { motivo }, 'Dono', 'admin');
    let d = await dadosPedido(num);
    assert.equal(d.pagamentoMovs.length, 2);
    await s.corrigirMovimento(pg.id, { juntar: { forma: 'debito' } }, { motivo }, 'Dono', 'admin');
    d = await dadosPedido(num);
    assert.deepEqual(d.pagamentoMovs, [d.pagamentoMov]);
    await s.corrigirMovimento(d.pagamentoMov, { pagamentos: [{ forma: 'pix', valor: 7.35 }, { forma: 'credito', valor: parte }] }, { motivo }, 'Dono', 'admin');
    await s.cancelarPedido(num, { motivo: 'Desistiu' }, 'Dono', 'admin');
    assert.deepEqual(await saldos(), a);
  });

  await t.test('parte paga antes: a correção não dá o pedido como pago; o resto ainda é cobrado', async () => {
    for (const novo of [{ forma: 'credito' }, { pagamentos: [{ forma: 'pix', valor: 4 }, { forma: 'credito', valor: 6 }] }]) {
      const num = await retirada();
      await s.pagarPedido(num, { parcial: true, esperado: lanche, pagamentos: [{ forma: 'pix', valor: 10 }] }, 'Ana', 'atendente');
      const [pg] = await doPedido(num);
      await s.corrigirMovimento(pg.id, novo, { motivo }, 'Dono', 'admin');
      let d = await dadosPedido(num);
      assert.equal(d.pagoCom ?? null, null, 'ainda não está pago');
      assert.equal(d.adiantado.valor, 10);
      assert.equal(d.adiantado.pagamentos.at(-1).forma, 'credito');
      await s.avancarPedido(num, { de: 'pronto', esperado: arred(lanche - 10), forma: 'debito' }, 'Ana', 'atendente');
      d = await dadosPedido(num);
      assert.equal(d.pagoCom, 'misto');
      assert.equal(arred(d.pagamentos.reduce((x, p) => x + p.valor, 0)), lanche);
      assert.equal(soma(await ativas('pedido', num)), cent(lanche));
      const debito = (await doPedido(num)).find((x) => x.forma === 'debito');
      await vaiFalhar(() => s.corrigirMovimento(debito.id, { juntar: { forma: 'pix' } }, { motivo }, 'Dono', 'admin'), 400, /momentos diferentes/);
    }
    await nadaMudou();
  });

  await t.test('conta dividida entre pessoas: divide só o pagamento de uma, e não junta', async () => {
    const metade = arred(lanche / 2);
    const num = await mesaPaga(6, [{ forma: 'pix', valor: metade }, { forma: 'pix', valor: arred(lanche - metade) }], { pessoas: 2 });
    const [um] = await daMesa(num);
    await vaiFalhar(() => s.corrigirMovimento(um.id, { juntar: { forma: 'pix' } }, { motivo }, 'Dono', 'admin'), 400, /entre pessoas/);
    await s.corrigirMovimento(um.id, { pagamentos: [{ forma: 'pix', valor: 1 }, { forma: 'credito', valor: arred(um.valor - 1) }] }, { motivo }, 'Dono', 'admin');
    assert.equal((await dadosComanda(num)).pagamentos.length, 3);
    assert.equal(soma(await ativas('comanda', num)), cent(lanche));
    await nadaMudou();
  });

  await t.test('mesa com serviço: o serviço é repartido e a soma não muda', async () => {
    const configAntes = structuredClone(loja.obter().config);
    t.after(() => loja.salvarConfigCompleta(configAntes));
    await loja.salvarConfigCompleta({ ...configAntes, mesa: { servico: { ativo: true, bp: 1000, modo: 'incluso' } } });
    const servico = arred(lanche * 0.1);
    const total = arred(lanche + servico);
    const num = await mesaPaga(7, [{ forma: 'pix', valor: total }], { esperado: total }, { servicoMesa: { aplicado: true, bp: 1000, historico: [] } });
    const doServico = (ls) => soma(ls, (x) => /^Serviço · /.test(x.descricao));
    assert.equal(doServico(await ativas('comanda', num)), cent(servico));
    const [pg] = await daMesa(num);
    await s.corrigirMovimento(pg.id, { pagamentos: [{ forma: 'pix', valor: 7.35 }, { forma: 'credito', valor: arred(total - 7.35) }] }, { motivo }, 'Dono', 'admin');
    let ls = await ativas('comanda', num);
    assert.equal(ls.filter((x) => /^Serviço · /.test(x.descricao)).length, 2);
    assert.deepEqual([soma(ls), doServico(ls)], [cent(total), cent(servico)]);
    await s.corrigirMovimento(pg.id, { juntar: { forma: 'credito' } }, { motivo }, 'Dono', 'admin');
    ls = await ativas('comanda', num);
    assert.deepEqual([ls.length, soma(ls), doServico(ls)], [2, cent(total), cent(servico)]);
    await nadaMudou();
  });

  await t.test('dia fechado: não corrige', async () => {
    const [pg] = (await daMesa(mesa1)).filter((x) => !x.desfeita);
    for (const p of (await db.query("SELECT num, dados FROM pedidos WHERE status NOT IN ('concluido', 'cancelado')")).rows) await s.cancelarPedido(p.num, { motivo: 'limpar' }, 'Dono', 'admin');
    await db.query('DELETE FROM comandas WHERE aberta');
    const { gaveta } = await saldos();
    await fecharGaveta(s, { contado: gaveta / 100 });
    await vaiFalhar(() => s.corrigirMovimento(pg.id, { pagamentos: [{ forma: 'pix', valor: 1 }, { forma: 'credito', valor: 2 }] }, { motivo }, 'Dono', 'admin'), 409, /caixa aberto/);
  });
});
