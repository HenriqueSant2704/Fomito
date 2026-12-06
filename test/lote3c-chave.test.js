// Lote 3C · chave de envio: pedido, rodada da mesa e recebimento do convênio não entram em dobro quando a tela reenvia
// a mesma chave depois de "sem resposta" (em sequência ou ao mesmo tempo); chave de outro dono dá 409; a chave não vai
// para as telas; fechar a conta de uma mesa fechada e reaberta dá 409.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');
const { prepararFrente, chave, vaiFalhar } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const LEO = { usuario: 'leo', nome: 'Leo', perfil: 'garcom' };
const TEL_CONV = '11987654321';
const CPF = '52998224725';
const contar = async (db, sql, p = []) => Number((await db.query(sql, p)).rows[0].n);

test('Lote 3C: chave de envio contra pedido, rodada e recebimento em dobro', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const { estado } = require('../src/estado');
  const { bebida, lanche, restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  await abrirGaveta(s, 0);

  const RUI = { telefone: '17966665555', nome: 'Rui Cliente', enderecos: [] };
  const BIA = { telefone: '17955554444', nome: 'Bia Cliente', enderecos: [] };
  const retirada = (k, itens = [{ id: bebida.id, qtd: 1 }]) => ({ modo: 'retirada', pag: 'pix', itens, chave: k });
  const pedidos = () => contar(db, 'SELECT count(*) AS n FROM pedidos');

  await t.test('pedido do cliente: a mesma chave em sequência e ao mesmo tempo gera um pedido só', async () => {
    const antes = await pedidos();
    const k = chave();
    const p1 = await s.criarPedido(retirada(k), { cliente: RUI });
    const p2 = await s.criarPedido(retirada(k), { cliente: RUI });
    assert.equal(p2.num, p1.num);
    assert.equal(p2.repetido, true);
    assert.equal(p1.envio, undefined, 'a chave não volta na resposta');
    assert.equal(p2.envio, undefined);
    assert.equal(await s.envioJaGravado(k), true, 'o reenvio não conta no limite de pedidos por hora');
    const k2 = chave();
    const todos = await Promise.all([1, 2, 3].map(() => s.criarPedido(retirada(k2), { cliente: RUI })));
    assert.equal(new Set(todos.map((p) => p.num)).size, 1, 'ao mesmo tempo: um pedido');
    assert.equal(await pedidos(), antes + 2);
  });

  await t.test('chave de outro cliente, da equipe ou com outros itens: 409; chave inválida: 400', async () => {
    const k = chave();
    const p = await s.criarPedido(retirada(k), { cliente: RUI });
    await vaiFalhar(() => s.criarPedido(retirada(k), { cliente: BIA }), 409, /não pertence/);
    await vaiFalhar(() => s.criarPedido({ ...retirada(k), modo: 'local', painel: true }, { equipe: true, por: 'Ana', perfil: 'atendente' }), 409, /não pertence/);
    await vaiFalhar(() => s.criarPedido(retirada(k, [{ id: bebida.id, qtd: 2 }]), { cliente: RUI }), 409, new RegExp(`Este pedido já foi registrado \\(#${p.num}\\) com outros itens\\.`));
    await vaiFalhar(() => s.criarPedido(retirada('curta'), { cliente: RUI }), 400, /desatualizada/);
    /* Sem chave (tela antiga): continua criando como antes */
    const a = await s.criarPedido(retirada(undefined), { cliente: RUI });
    const b = await s.criarPedido(retirada(undefined), { cliente: RUI });
    assert.notEqual(a.num, b.num);
  });

  await t.test('Lançar pedido (equipe): a mesma chave gera um pedido só', async () => {
    const antes = await pedidos();
    const k = chave();
    const corpo = { modo: 'local', painel: true, cliente: 'Balcão', itens: [{ id: lanche.id, qtd: 1 }], chave: k };
    const como = { equipe: true, por: 'Ana', perfil: 'atendente' };
    const [a, b] = await Promise.all([s.criarPedido(corpo, como), s.criarPedido(corpo, como)]);
    assert.equal(a.num, b.num);
    assert.equal((await s.criarPedido(corpo, como)).num, a.num);
    assert.equal(await pedidos(), antes + 1);
  });

  await t.test('a chave não aparece no estado (equipe e cliente)', async () => {
    const k = chave();
    const p = await s.criarPedido(retirada(k), { cliente: RUI });
    let eq;
    await estado({ query: { v: '' }, usuario: { nome: 'Dono', usuario: 'dono', perfil: 'admin' }, cliente: null, get: () => '', ip: '127.0.0.1' }, { json: (x) => { eq = x; } });
    let cli;
    await estado({ query: { v: '', tela: 'cliente' }, usuario: null, cliente: RUI, get: () => '', ip: '127.0.0.1' }, { json: (x) => { cli = x; } });
    for (const e of [eq, cli]) {
      const meu = e.pedidos.find((x) => x.num === p.num);
      assert.ok(meu, 'o pedido aparece');
      assert.equal(meu.envio, undefined);
      assert.ok(!JSON.stringify(e).includes(k), 'a chave não está em lugar nenhum do estado');
    }
  });

  await t.test('rodada: a mesma chave gera uma rodada só, inclusive na mesa sem comanda ao mesmo tempo e na rodada mista', async () => {
    const opcoes = (k, nome = 'Mesa sete') => ({ por: 'garcom', nome, quem: 'Leo', usuario: LEO, chave: k });
    /* Mesa sem comanda, duas tentativas ao mesmo tempo (a segunda esbarra em comandas_uma_aberta_por_mesa e vira reenvio) */
    const k1 = chave();
    const [a, b] = await Promise.all([s.lancarNaComanda(7, [{ id: lanche.id, qtd: 1 }], opcoes(k1)), s.lancarNaComanda(7, [{ id: lanche.id, qtd: 1 }], opcoes(k1))]);
    assert.equal(a.rodadas.length, 1);
    assert.equal(b.rodadas.length, 1);
    assert.equal(await contar(db, 'SELECT count(*) AS n FROM comandas WHERE mesa = 7'), 1);
    /* Rodada mista (com e sem cozinha): as duas partes levam a mesma chave; o reenvio não duplica nenhuma */
    const k2 = chave();
    const mista = [{ id: lanche.id, qtd: 1 }, { id: bebida.id, qtd: 2 }];
    const c1 = await s.lancarNaComanda(7, mista, opcoes(k2));
    assert.equal(c1.rodadas.length, 3, 'a rodada mista virou duas partes');
    assert.equal(c1.rodadas[2].semCozinha, true);
    const c2 = await s.lancarNaComanda(7, mista, opcoes(k2));
    assert.equal(c2.repetida, true);
    assert.equal(c2.rodadas.length, 3, 'nenhuma parte em dobro');
    const [c3, c4] = await Promise.all([s.lancarNaComanda(7, mista, opcoes(k2)), s.lancarNaComanda(7, mista, opcoes(k2))]);
    assert.equal(c3.rodadas.length, 3);
    assert.equal(c4.rodadas.length, 3);
    const { rows: [linha] } = await db.query('SELECT dados FROM comandas WHERE mesa = 7 AND aberta');
    assert.equal(linha.dados.rodadas.length, 3);
    assert.deepEqual(linha.dados.rodadas.map((r) => r.chave), [k1, k2, k2]);
    assert.equal(await s.rodadaJaGravada(7, k2), true);
    /* A chave não vai para as telas */
    assert.ok(c1.rodadas.every((r) => r.chave === undefined));
    let eq;
    await estado({ query: { v: '' }, usuario: { nome: 'Dono', usuario: 'dono', perfil: 'admin' }, cliente: null, get: () => '', ip: '127.0.0.1' }, { json: (x) => { eq = x; } });
    assert.ok(!JSON.stringify(eq.comandas).includes(k2));
    /* Outra chave: rodada nova */
    const c5 = await s.lancarNaComanda(7, [{ id: lanche.id, qtd: 1 }], opcoes(chave()));
    assert.equal(c5.rodadas.length, 4);
  });

  await t.test('fechar conta: a comanda que a tela viu (abertaEm); fechada e reaberta dá 409', async () => {
    const c = await s.lancarNaComanda(8, [{ id: bebida.id, qtd: 1 }], { por: 'garcom', nome: 'Mesa oito', quem: 'Leo', usuario: LEO, chave: chave() });
    const total = Number(c.total);
    await vaiFalhar(() => s.fecharComanda(8, { pagamentos: [{ forma: 'pix', valor: total }], esperado: total, abertaEm: c.abertaEm - 1000 }, 'Leo', 'garcom', LEO), 409, /^Esta mesa foi fechada e reaberta\. Confira a conta\.$/);
    const f = await s.fecharComanda(8, { pagamentos: [{ forma: 'pix', valor: total }], esperado: total, abertaEm: c.abertaEm }, 'Leo', 'garcom', LEO);
    assert.ok(f.numero, 'fechou');
    await vaiFalhar(() => s.fecharComanda(8, { pagamentos: [{ forma: 'pix', valor: total }], esperado: total, abertaEm: c.abertaEm }, 'Leo', 'garcom', LEO), 404);
    /* Reabriu com outra comanda: a tentativa antiga não fecha a nova */
    await s.lancarNaComanda(8, [{ id: bebida.id, qtd: 1 }], { por: 'garcom', nome: 'Outra mesa oito', quem: 'Leo', usuario: LEO, chave: chave() });
    await vaiFalhar(() => s.fecharComanda(8, { pagamentos: [{ forma: 'pix', valor: total }], esperado: total, abertaEm: c.abertaEm }, 'Leo', 'garcom', LEO), 409, /fechada e reaberta/);
  });

  await t.test('convênio: a mesma chave gera um recebimento só (em sequência e ao mesmo tempo)', async () => {
    await s.definirConvenio(TEL_CONV, { ativo: true, cpf: CPF, limite: 0, diaFechamento: 10, empresa: 'Oficina', nome: 'Carlos' }, 'Dono');
    /* Dívida: mesa fechada no convênio */
    await s.lancarNaComanda(9, [{ id: bebida.id, qtd: 4 }], { por: 'garcom', nome: 'Carlos', quem: 'Leo', usuario: LEO, chave: chave() });
    const { rows: [m] } = await db.query('SELECT total FROM comandas WHERE mesa = 9 AND aberta');
    const devia = Number(m.total);
    await s.fecharComanda(9, { pagamentos: [{ forma: 'convenio', valor: devia, telefone: TEL_CONV }], esperado: devia }, 'Leo', 'garcom', LEO);
    const pagamentos = () => contar(db, 'SELECT count(*) AS n FROM convenio_pagamentos WHERE telefone = $1', [TEL_CONV]);
    const movimentos = () => contar(db, 'SELECT count(*) AS n FROM caixa_movimentos');
    const movs0 = await movimentos();
    const k = chave();
    const parte = Math.round(devia * 50) / 100; // metade
    const r1 = await s.receberConvenio(TEL_CONV, { valor: parte, forma: 'pix', chave: k }, 'Ana', 'atendente');
    const r2 = await s.receberConvenio(TEL_CONV, { valor: parte, forma: 'pix', chave: k }, 'Ana', 'atendente');
    assert.equal(r2.id, r1.id);
    assert.equal(r2.repetido, true);
    assert.equal(await pagamentos(), 1);
    await vaiFalhar(() => s.receberConvenio(TEL_CONV, { valor: 1, forma: 'pix', chave: k }, 'Ana', 'atendente'), 409, /outro valor ou forma/);
    await vaiFalhar(() => s.receberConvenio('11911112222', { valor: parte, forma: 'pix', chave: k }, 'Ana', 'atendente'), 409, /não pertence/);
    const k2 = chave();
    const [x, y] = await Promise.all([1, 2].map(() => s.receberConvenio(TEL_CONV, { valor: 1, forma: 'pix', chave: k2 }, 'Ana', 'atendente')));
    assert.equal(x.id, y.id, 'ao mesmo tempo: um recebimento');
    assert.equal(await pagamentos(), 2);
    assert.equal(await movimentos(), movs0 + 2, 'no caixa: um lançamento por recebimento');
  });
});
