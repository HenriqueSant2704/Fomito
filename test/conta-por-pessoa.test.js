// Conta separada por pessoa (11/12): numa mesa com várias pessoas, receber só os itens de uma pessoa.
// Os itens saem da conta da mesa e viram uma comanda própria, fechada e paga; a mesa continua aberta com o resto.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, ADMIN, pular } = require('./ajuda-banco');
const { vaiFalhar } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('conta por pessoa: cada um paga o seu e a mesa fecha no fim', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const configAntes = structuredClone(loja.obter().config);
  t.after(() => loja.salvarConfigCompleta(configAntes));
  await abrirGaveta(s, 0);
  let mesaN = 20;
  const item = (id, preco, qtd = 1) => ({ id, qtd, preco, nome: `Item ${id}` });
  const comanda = async (rodadas, extra = {}) => {
    const mesa = ++mesaN;
    const total = rodadas.reduce((s2, r) => s2 + r.itens.reduce((a, i) => a + i.preco * i.qtd, 0), 0);
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES ($1, $2, $3)', [mesa, { mesa, rodadas, abertaPor: 'equipe', abertaEm: 111, nome: 'Família Souza', ...extra }, total]);
    return mesa;
  };
  const aberta = async (mesa) => (await db.query('SELECT * FROM comandas WHERE mesa = $1 AND aberta', [mesa])).rows[0];
  const movs = async (numero) => (await db.query("SELECT forma, valor::int AS valor FROM caixa_movimentos WHERE comanda = $1 AND status = 'ativo' AND origem = 'venda' ORDER BY id", [numero])).rows;

  await t.test('João paga o lanche e 1 de 2 refris; a mesa continua com o resto', async () => {
    const mesa = await comanda([
      { por: 'garcom', quem: 'Gil', status: 'servido', itens: [item(1, 30), item(2, 6, 2)] },
      { por: 'qr', nome: 'Maria', telefone: '17999990000', status: 'servido', itens: [item(3, 25)] },
    ]);
    await vaiFalhar(() => s.receberParte(mesa, { itens: [{ rodada: 0, item: 0, qtd: 1, id: 1 }, { rodada: 0, item: 1, qtd: 1, id: 2 }], pessoa: 'João',
      pagamentos: [{ forma: 'pix', valor: 30 }], esperado: 30, abertaEm: 111 }, 'Gil', 'garcom'), 409, /A conta mudou: o valor agora é R\$ 36,00/);
    const r = await s.receberParte(mesa, { itens: [{ rodada: 0, item: 0, qtd: 1, id: 1 }, { rodada: 0, item: 1, qtd: 1, id: 2 }], pessoa: 'João',
      pagamentos: [{ forma: 'pix', valor: 36 }], esperado: 36, abertaEm: 111 }, 'Gil', 'garcom');
    assert.equal(r.tudo, false);
    assert.equal(r.parte.pessoa, 'João');
    assert.equal(r.parte.total, 36);
    assert.deepEqual(r.parte.rodadas.map((x) => x.itens.map((i) => [i.id, i.qtd])), [[[1, 1], [2, 1]]]);
    assert.deepEqual(await movs(r.parte.numero), [{ forma: 'pix', valor: 3600 }]);
    const l = await aberta(mesa);
    assert.equal(Number(l.total), 31, 'fica 1 refri (6) + o da Maria (25)');
    assert.deepEqual(l.dados.rodadas.map((x) => x.itens.map((i) => [i.id, i.qtd])), [[[2, 1]], [[3, 1]]]);
    assert.deepEqual(l.dados.partesPagas.map((p) => [p.numero, p.pessoa, p.valor]), [[r.parte.numero, 'João', 36]]);
    assert.deepEqual(r.comanda.partesPagas.length, 1);

    /* Maria paga o pedido dela (rodada inteira), com dinheiro e troco */
    const m = await s.receberParte(mesa, { itens: [{ rodada: 1, item: 0, qtd: 1, id: 3 }], pessoa: 'Maria',
      pagamentos: [{ forma: 'dinheiro', valor: 25, recebido: 50 }], esperado: 25, abertaEm: 111 }, 'Gil', 'garcom');
    assert.equal(m.tudo, false);
    assert.equal((await aberta(mesa)).dados.agradecidos[0], '17999990000');
    assert.equal((await aberta(mesa)).dados.rodadas.length, 1, 'a rodada da Maria saiu inteira');

    /* O último marca o que falta: a mesa fecha (fica livre) */
    const u = await s.receberParte(mesa, { itens: [{ rodada: 0, item: 0, qtd: 1, id: 2 }], pessoa: 'Pedro',
      pagamentos: [{ forma: 'credito', valor: 6 }], esperado: 6, abertaEm: 111 }, 'Gil', 'garcom');
    assert.equal(u.tudo, true);
    assert.equal(await aberta(mesa), undefined, 'mesa livre');
    assert.equal(u.parte.partesPagas.length, 2, 'a última conta guarda quem pagou antes');
    const { rows } = await db.query('SELECT numero, total::float AS total, dados->>\'pessoa\' AS pessoa FROM comandas WHERE mesa = $1 ORDER BY numero', [mesa]);
    assert.deepEqual(rows.map((x) => [x.pessoa, x.total]), [['João', 36], ['Maria', 25], ['Pedro', 6]]);
  });

  await t.test('itens ainda na cozinha não saem; índice errado ou item trocado recusa', async () => {
    const mesa = await comanda([
      { por: 'garcom', quem: 'Gil', status: 'preparo', itens: [item(1, 30)] },
      { por: 'garcom', quem: 'Gil', status: 'pronto', itens: [item(2, 10)] },
    ]);
    await vaiFalhar(() => s.receberParte(mesa, { itens: [{ rodada: 0, item: 0, qtd: 1, id: 1 }], pagamentos: [{ forma: 'pix', valor: 30 }], esperado: 30 }, 'Gil', 'garcom'), 409, /cozinha/);
    await vaiFalhar(() => s.receberParte(mesa, { itens: [{ rodada: 1, item: 0, qtd: 1, id: 9 }], pagamentos: [{ forma: 'pix', valor: 10 }], esperado: 10 }, 'Gil', 'garcom'), 409, /mudou/);
    await vaiFalhar(() => s.receberParte(mesa, { itens: [{ rodada: 1, item: 0, qtd: 2, id: 2 }], pagamentos: [{ forma: 'pix', valor: 10 }], esperado: 10 }, 'Gil', 'garcom'), 409, /mudou/);
    await vaiFalhar(() => s.receberParte(mesa, { itens: [{ rodada: 1, item: 0, qtd: 1, id: 2 }], pagamentos: [{ forma: 'pix', valor: 10 }], esperado: 10, abertaEm: 5 }, 'Gil', 'garcom'), 409, /reaberta/);
    const r = await s.receberParte(mesa, { itens: [{ rodada: 1, item: 0, qtd: 1, id: 2 }], pagamentos: [{ forma: 'pix', valor: 10 }], esperado: 10 }, 'Gil', 'garcom');
    assert.equal(r.parte.pessoa, undefined, 'sem nome também funciona');
    assert.equal(Number((await aberta(mesa)).total), 30);
  });

  await t.test('com serviço de 10%: cada parte paga o serviço do que consumiu', async () => {
    await loja.salvarConfigCompleta({ ...loja.obter().config, mesa: { servico: { ativo: true, bp: 1000, modo: 'incluso' } } });
    const mesa = await comanda([{ por: 'garcom', quem: 'Gil', perfil: 'garcom', status: 'servido', itens: [item(1, 40), item(2, 20)] }],
      { servicoMesa: { aplicado: true, bp: 1000, historico: [] } });
    const r = await s.receberParte(mesa, { itens: [{ rodada: 0, item: 1, qtd: 1, id: 2 }], pessoa: 'Ana', pagamentos: [{ forma: 'pix', valor: 22 }], esperado: 22 }, 'Gil', 'garcom', { nome: 'Gil', usuario: 'gil', perfil: 'garcom' });
    assert.deepEqual([r.parte.total, r.parte.servico], [22, 2]);
    const resto = await s.fecharComanda(mesa, { pagamentos: [{ forma: 'pix', valor: 44 }], esperado: 44 }, 'Gil', 'garcom');
    assert.equal(resto.total, 44);
  });

  await t.test('a resposta se perdeu: o reenvio com a mesma chave não cobra de novo', async () => {
    const mesa = await comanda([{ por: 'garcom', quem: 'Gil', status: 'servido', itens: [item(2, 6, 3)] }]);
    const corpo = { itens: [{ rodada: 0, item: 0, qtd: 1, id: 2 }], pessoa: 'Léo', pagamentos: [{ forma: 'pix', valor: 6 }], esperado: 6, chave: 'parte-abc12345' };
    const a = await s.receberParte(mesa, corpo, 'Gil', 'garcom');
    const b = await s.receberParte(mesa, corpo, 'Gil', 'garcom');
    assert.equal(b.repetida, true);
    assert.equal(b.parte.numero, a.parte.numero);
    assert.equal(Number((await aberta(mesa)).total), 12, 'só 1 refri saiu');
    assert.equal((await movs(a.parte.numero)).length, 1);
  });

  await t.test('desconto na parte só com permissão; o administrador dá', async () => {
    const mesa = await comanda([{ por: 'garcom', quem: 'Gil', status: 'servido', itens: [item(1, 40), item(2, 20)] }]);
    const r = await s.receberParte(mesa, { itens: [{ rodada: 0, item: 0, qtd: 1, id: 1 }], pessoa: 'Bia', pagamentos: [{ forma: 'pix', valor: 35 }], esperado: 40, ajuste: { cobrado: 35, motivo: 'Cortesia' } }, 'Dono', 'admin', ADMIN);
    assert.equal(r.parte.ajusteValor.cobrado, 35);
    assert.equal((await aberta(mesa)).dados.partesPagas[0].valor, 35);
  });
});
