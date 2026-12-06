// "Cancelar e devolver hoje" (segunda revisão da junção, 05/12): pedido pago antes num caixa que JÁ FECHOU.
//   • a devolução sai com o valor e a forma que entraram de verdade no caixa (lançamentos ativos da venda);
//   • a pessoa escolhe de qual caixa sai ("Devolver de"); o padrão é a gaveta dela no dinheiro e o caixa que guarda
//     a forma no Pix e no cartão; o atendente só usa os caixas liberados para ele;
//   • sem saldo no caixa escolhido: 409 com a mensagem clara, e o pedido continua igual;
//   • o fechamento de hoje desconta as devoluções do cartão e do Pix e bate com o "Destino do cartão e do Pix".
// Como o último caixa só fecha sem pedido em andamento (pendentesDoDia), fecharDia conclui os pedidos pelo banco só para
// fechar o dia e depois os devolve ao status de antes (veio dos testes da revisão independente).
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, ATENDENTE, ADMIN, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

async function base(lojaNova) {
  const db = await zerar({ lojaNova });
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const mov = require('../src/caixa/movimentos');
  const cardapio = loja.obter().cardapio;
  const produto = cardapio.produtos.find((p) => !p.esgotado && !(p.tamanhos || []).length && !p.escolha);
  const taxa = cardapio.lanchonete.taxaEntrega;
  const total = Math.round((produto.preco + taxa) * 100) / 100;
  const entregaTel = { modo: 'entrega', painel: true, itens: [{ id: produto.id, qtd: 1 }], cliente: 'Maria', telefone: '17999990000', rua: 'Rua A', numero: '10', bairro: 'Centro', pag: 'dinheiro' };
  const id = async (papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;
  const saldos = async (papel) => (await mov.saldosPorForma(db, [await id(papel)]))[await id(papel)];
  const fecharDia = async (nums, corpo) => {
    const antes = (await db.query('SELECT num, status FROM pedidos WHERE num = ANY($1)', [nums])).rows;
    await db.query("UPDATE pedidos SET status = 'concluido' WHERE num = ANY($1)", [nums]);
    await fecharGaveta(s, corpo, 'Ana');
    for (const x of antes) await db.query('UPDATE pedidos SET status = $2 WHERE num = $1', [x.num, x.status]);
  };
  const devolucao = async (num) => (await db.query('SELECT * FROM caixa_movimentos WHERE chave = $1', [`pedido:${num}:devolucao`])).rows[0] || null;
  const statusDe = async (num) => (await db.query('SELECT status FROM pedidos WHERE num = $1', [num])).rows[0].status;
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  return { db, s, produto, taxa, total, entregaTel, id, saldos, fecharDia, devolucao, statusDe, vaiFalhar };
}
const cent = (v) => Math.round(v * 100);
const reais = (v) => `R\\$ ${v.toFixed(2).replace('.', ',')}`;

test('devolução de outro dia: valor corrigido no caixa', { skip: pular }, async () => {
  const { db, s, total, entregaTel, saldos, fecharDia, devolucao } = await base(false);
  await abrirGaveta(s, 0);
  const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'dinheiro', recebido: 100 } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  const corrigido = Math.round((total - 5) * 100) / 100;
  /* O dono corrige o valor no caixa (deu R$ 5 de desconto na hora) */
  await s.corrigirMovimento(p.pagamentoMov, { valor: corrigido }, { motivo: 'desconto combinado' }, 'Dono', 'admin');
  const { rows: [depois] } = await db.query('SELECT dados FROM pedidos WHERE num = $1', [p.num]);
  assert.equal(depois.dados.ajusteValor.cobrado, corrigido, 'o pedido passa a mostrar o valor corrigido (valorPago)');
  const entrou = (await saldos('gaveta')).dinheiro;
  assert.equal(entrou, cent(corrigido));
  await fecharDia([p.num], { contado: entrou / 100 });
  await abrirGaveta(s, entrou / 100 + 50, { motivo: 'troco extra' });
  const op = await s.opcoesDevolucao(p.num, ADMIN);
  assert.deepEqual([op.precisa, op.valor, op.forma], [true, corrigido, 'dinheiro']);
  const c = await s.cancelarPedido(p.num, 'Ana', 'Cliente desistiu');
  assert.equal(Number((await devolucao(p.num)).valor), cent(corrigido), 'sai o que entrou de verdade');
  assert.equal(c.estorno.valor, corrigido);
});

test('devolução de outro dia: caixa sem saldo, padrão com saldo e Pix no caixa que guarda o Pix', { skip: pular }, async (t) => {
  const { db, s, total, entregaTel, id, saldos, fecharDia, devolucao, statusDe, vaiFalhar } = await base(false);
  await abrirGaveta(s, 0);
  const din = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'dinheiro', recebido: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  const pix = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'pix', esperado: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  /* No fechamento, o dinheiro vai todo para o Cofre: a gaveta de hoje abre com R$ 0 */
  await fecharDia([din.num, pix.num], { contado: total, levar: { destino: await id('cofre'), valor: total } });
  await abrirGaveta(s, 0);

  await t.test('caixa escolhido sem saldo: 409 com a mensagem nova e o pedido continua igual', async () => {
    await vaiFalhar(async () => s.cancelarPedido(din.num, 'Dono', 'Cliente desistiu', { caixa: await id('gaveta'), usuario: ADMIN }), 409,
      new RegExp(`^Não há ${reais(total)} em dinheiro em Gaveta do balcão para devolver o pedido #${din.num}\\. Escolha outro caixa ou faça um repasse antes\\.$`));
    assert.notEqual(await statusDe(din.num), 'cancelado');
    assert.equal(await devolucao(din.num), null);
  });

  await t.test('sem escolher: o padrão é um caixa com saldo (a gaveta está vazia, sai do Cofre)', async () => {
    const op = await s.opcoesDevolucao(din.num, ADMIN);
    assert.equal(op.padrao, await id('cofre'));
    assert.ok(op.caixas.some((k) => k.id === op.padrao && k.saldo >= cent(total)));
    const c = await s.cancelarPedido(din.num, 'Dono', 'Cliente desistiu', { usuario: ADMIN });
    assert.equal(c.status, 'cancelado');
    const d = await devolucao(din.num);
    assert.deepEqual([d.caixa, d.forma, Number(d.valor), d.origem], [await id('cofre'), 'dinheiro', cent(total), 'estorno']);
  });

  await t.test('Pix: o padrão é o caixa que guarda o Pix (conta Pix / Banco), não a gaveta de quem cancela', async () => {
    const op = await s.opcoesDevolucao(pix.num, ADMIN);
    assert.equal(op.padrao, await id('banco'));
    assert.ok(!op.caixas.some((k) => k.id === op.padrao && k.saldo < cent(total)));
    const banco = (await saldos('banco')).pix;
    await s.cancelarPedido(pix.num, 'Dono', 'Endereço fora da área', { usuario: ADMIN });
    const d = await devolucao(pix.num);
    assert.deepEqual([d.caixa, d.forma], [await id('banco'), 'pix']);
    assert.equal((await saldos('banco')).pix, banco - cent(total));
  });
});

test('devolução de outro dia: Pix levado para o Cofre no fechamento (loja nova)', { skip: pular }, async () => {
  const { s, total, entregaTel, id, fecharDia, devolucao } = await base(true);
  await abrirGaveta(s, 0);
  const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'pix', esperado: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  await fecharDia([p.num], { contado: 0, outrosPara: await id('cofre') });
  await abrirGaveta(s, 0);
  const op = await s.opcoesDevolucao(p.num, ADMIN);
  assert.equal(op.padrao, await id('cofre'), 'o Pix está no Cofre: vem marcado ele');
  await s.cancelarPedido(p.num, 'Dono', 'Cliente desistiu', { usuario: ADMIN });
  assert.equal((await devolucao(p.num)).caixa, await id('cofre'));
});

test('devolução de outro dia: crédito já liquidado no banco sai do banco', { skip: pular }, async () => {
  const { s, total, entregaTel, id, fecharDia, devolucao } = await base(false);
  await abrirGaveta(s, 0);
  const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'credito', esperado: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  /* O dinheiro do cartão caiu no banco: repasse Maquininha → Banco (a maquininha fica sem saldo de cartão) */
  const { repassar } = require('../src/caixa/repasses');
  const mov = require('../src/caixa/movimentos');
  await require('../src/db').tx(async (c) => {
    const o = await mov.travarCaixa(c, await id('maquininha'));
    const d = await mov.travarCaixa(c, await id('banco'));
    await repassar(c, { origem: o.id, destino: d.id, valor: Number(o.saldo), data: require('../src/caixa/dinheiro').dia(), forma: 'credito', descricao: 'liquidação', por: 'Dono' }, { [o.id]: o, [d.id]: d });
  });
  await fecharDia([p.num], { contado: 0 });
  await abrirGaveta(s, 0);
  const op = await s.opcoesDevolucao(p.num, ADMIN);
  assert.equal(op.padrao, await id('banco'), 'a maquininha não tem saldo: vem marcado o banco, que guarda o cartão');
  await s.cancelarPedido(p.num, 'Dono', 'Cliente desistiu', { usuario: ADMIN });
  const d = await devolucao(p.num);
  assert.deepEqual([d.caixa, d.forma], [await id('banco'), 'credito']);
});

test('devolução de outro dia: atendente só usa os caixas liberados para ele', { skip: pular }, async () => {
  const { db, s, total, entregaTel, id, fecharDia, devolucao, statusDe, vaiFalhar } = await base(false);
  await db.query("UPDATE caixa_contas SET atendente = (papel = 'gaveta')"); // a conta Pix / Banco não é do atendente
  await abrirGaveta(s, 0);
  const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'pix', esperado: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  await fecharDia([p.num], { contado: 0 });
  await abrirGaveta(s, 0);
  const banco = await id('banco');
  const op = await s.opcoesDevolucao(p.num, ATENDENTE);
  assert.ok(!op.caixas.some((k) => k.id === banco), 'a conta Pix / Banco não aparece para o atendente');
  assert.equal(op.caixas.filter((k) => k.saldo > 0).length, 0, 'nenhum caixa do atendente guarda esse Pix');
  await vaiFalhar(async () => s.cancelarPedido(p.num, 'Ana', 'Cliente desistiu', { caixa: await id('banco'), usuario: ATENDENTE }), 403);
  await vaiFalhar(() => s.cancelarPedido(p.num, 'Ana', 'Cliente desistiu', { usuario: ATENDENTE }), 409, /Peça ao administrador para cancelar o pedido\.$/);
  assert.notEqual(await statusDe(p.num), 'cancelado');
  assert.equal(await devolucao(p.num), null);
  /* O administrador cancela pela conta Pix */
  await s.cancelarPedido(p.num, 'Dono', 'Cliente desistiu', { caixa: await id('banco'), usuario: ADMIN });
  assert.equal((await devolucao(p.num)).caixa, await id('banco'));
});

test('fechamento de hoje com devolução em cartão: o esperado da maquininha e o destino do cartão batem', { skip: pular }, async () => {
  const { db, s, produto, taxa, total, entregaTel, id, saldos, fecharDia, devolucao } = await base(true);
  const caixa1 = await id('gaveta'); // loja nova: "Caixa 1" recebe tudo e abre e fecha
  await abrirGaveta(s, 0);
  const ontem = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'credito', esperado: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  await fecharDia([ontem.num], { contado: 0, credito: total, outrosPara: await id('cofre') });
  /* Hoje: uma venda maior no crédito, e a devolução do pedido de ontem sai do cartão do Caixa 1 */
  await abrirGaveta(s, 0);
  const hoje = await s.criarPedido({ ...entregaTel, itens: [{ id: produto.id, qtd: 2 }], pagoAntes: { forma: 'credito', esperado: Math.round((produto.preco * 2 + taxa) * 100) / 100 } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  const totalHoje = Math.round((produto.preco * 2 + taxa) * 100) / 100;
  await s.cancelarPedido(ontem.num, 'Dono', 'Cliente desistiu', { caixa: caixa1, usuario: ADMIN });
  assert.equal((await devolucao(ontem.num)).caixa, caixa1);
  const { rows: [sessao] } = await db.query('SELECT id FROM caixa_sessoes WHERE caixa = $1 AND aberta', [caixa1]);
  const t = await require('../src/caixa/sessoes').totais(db, sessao.id);
  assert.equal(t.credito, cent(totalHoje) - cent(total), 'o crédito esperado já desconta a devolução');
  assert.deepEqual(t.devolucoes, { credito: cent(total), debito: 0, pix: 0 }, 'a linha "Devoluções"');
  assert.equal((await saldos('gaveta')).cartao, t.credito, 'o mesmo valor que vai em "Destino do cartão e do Pix"');
  /* Fecha informando o extrato líquido: bate sem motivo, e o cartão vai todo para o Cofre */
  const cofreAntes = (await saldos('cofre')).cartao;
  const r = await (async () => {
    await db.query("UPDATE pedidos SET status = 'concluido' WHERE num = $1", [hoje.num]);
    try { return await fecharGaveta(s, { contado: 0, credito: t.credito / 100, outrosPara: await id('cofre') }, 'Ana'); }
    finally { await db.query("UPDATE pedidos SET status = 'novo' WHERE num = $1", [hoje.num]); }
  })();
  assert.equal(r.dados.cartao.esperado.credito, t.credito / 100);
  assert.equal((await saldos('gaveta')).cartao, 0, 'nada de cartão ficou no Caixa 1');
  assert.equal((await saldos('cofre')).cartao, cofreAntes + t.credito);
});
