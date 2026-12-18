// Frente de caixa: receber várias contas juntas (decisão do dono, 07/12; PLANO, seção 26).
// POST /frente/receber-juntas (s.receberJuntas): duas ou mais contas (retiradas não pagas e mesas) num pagamento só, numa
// transação; cada conta pelo caminho de sempre, com a sua parte. Regra de divisão: s.dividirPartes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');
const { prepararFrente, vaiFalhar, chave, cent } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const ANA = { usuario: 'ana', nome: 'Ana', perfil: 'atendente' };
const BIA = { usuario: 'bia', nome: 'Bia', perfil: 'atendente' };

test('regra de divisão: contas em ordem, forma por forma, o que sobra passa para a próxima', () => {
  const s = require('../src/servicos');
  /* R$ 10,01 + R$ 20,02 + R$ 30,03 em Pix R$ 30,00 e dinheiro R$ 30,06 (o dinheiro por último) */
  assert.deepEqual(s.dividirPartes([1001, 2002, 3003], [3000, 3006]), [
    [{ parte: 0, valor: 1001 }],
    [{ parte: 0, valor: 1999 }, { parte: 1, valor: 3 }],
    [{ parte: 1, valor: 3003 }],
  ]);
  assert.deepEqual(s.dividirPartes([500, 500], [1000]), [[{ parte: 0, valor: 500 }], [{ parte: 0, valor: 500 }]]);
  assert.throws(() => s.dividirPartes([500, 600], [1000]), /não cobrem/);
});

test('taxa de uma passada repartida: a soma é o cálculo único (fixa na primeira, percentual pelo maior resto)', () => {
  const taxas = require('../src/caixa/taxas');
  const soma = (l) => l.reduce((a, x) => a + x.taxa, 0);
  const r1 = taxas.repartir([3333, 3333, 3334], 199, 50);
  assert.equal(soma(r1), taxas.calcular(10000, 199, 50));
  assert.equal(soma(r1), 249, '1,99% + R$ 0,50 de R$ 100,00 (e não 3 × R$ 0,50)');
  assert.deepEqual(r1.map((x) => x.fixa), [50, 0, 0], 'a fixa só na primeira fatia');
  const r2 = taxas.repartir([1010, 1010, 1010, 1010, 1010, 1010], 250, 0);
  assert.equal(soma(r2), taxas.calcular(6060, 250, 0));
  assert.equal(soma(r2), 152);
  /* A fixa numa conta já fechada (a 1ª é uma retirada ainda não pronta) */
  assert.deepEqual(taxas.repartir([3000, 7000], 199, 50, [false, true]).map((x) => [x.taxa, x.fixa]), [[60, 0], [189, 50]]);
  /* Primeira fatia pequena demais para a fixa: a fixa vai para a maior */
  const r3 = taxas.repartir([20, 9980], 199, 50);
  assert.equal(soma(r3), taxas.calcular(10000, 199, 50));
  assert.deepEqual(r3.map((x) => x.fixa), [0, 50]);
});

test('frente de caixa: receber várias contas juntas', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const formas = require('../src/formas');
  const { restaurar } = await prepararFrente(db, loja);
  const configAntes = structuredClone(loja.obter().config);
  t.after(async () => { await loja.salvarConfigCompleta(configAntes); await restaurar(); });
  await abrirGaveta(s, 0);

  let relogio = Date.now() - 60 * 60 * 1000; // cada conta nova é mais nova que a anterior
  /** Retirada lançada pela loja, com o valor exato (R$ 10,01...), no status pedido */
  const retirada = async (valor, status = 'pronto', extra = {}) => {
    const dados = { modo: 'local', criadoEm: (relogio += 1000), itens: [[1, 1, [], '', valor, 'Item']], taxa: 0, cliente: 'Retirada', pag: null, painel: true, ...extra };
    const { rows: [l] } = await db.query("INSERT INTO pedidos (modo, status, dados, total) VALUES ('local', $1, $2, $3) RETURNING num", [status, dados, valor]);
    return l.num;
  };
  let mesaN = 30;
  /** Comanda aberta com uma rodada servida do valor pedido */
  const mesa = async (valor, extra = {}) => {
    const m = ++mesaN;
    const rodadas = [{ hora: relogio, por: 'garcom', quem: 'Gil', perfil: 'garcom', status: 'servido', itens: [{ id: 1, qtd: 1, preco: valor, nome: 'Item', extras: [], obs: '' }] }];
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES ($1, $2, $3)', [m, { mesa: m, rodadas, abertaPor: 'equipe', abertaEm: (relogio += 1000), ...extra }, valor]);
    return m;
  };
  const pedido = async (num) => s.pedidoDaLinha((await db.query('SELECT * FROM pedidos WHERE num = $1', [num])).rows[0]);
  const marco = async () => (await db.query('SELECT coalesce(max(id), 0)::int AS n FROM caixa_movimentos')).rows[0].n;
  const desde = async (n) => (await db.query(`SELECT m.valor::int AS valor, m.forma, m.origem, m.chave, m.detalhes, m.comanda, cat.codigo AS categoria
    FROM caixa_movimentos m LEFT JOIN caixa_categorias cat ON cat.id = m.categoria WHERE m.id > $1 AND m.status = 'ativo' ORDER BY m.id`, [n])).rows;
  const receber = (contas, pagamentos, { k = chave(), usuario = ANA } = {}) => s.receberJuntas({ contas, pagamentos, chave: k }, usuario.nome, usuario.perfil, usuario);
  const ped = (num, esperado) => ({ tipo: 'pedido', id: num, esperado });

  await t.test('duas retiradas prontas em Pix: as duas concluídas, um pagamento cada e a marca "recebida junto"', async () => {
    const a = await retirada(12.5);
    const b = await retirada(7.5);
    const n = await marco();
    const r = await receber([ped(b, 7.5), ped(a, 12.5)], [{ forma: 'pix', valor: 20 }]);
    assert.deepEqual(r.contas.map((x) => [x.tipo, x.id]), [['pedido', a], ['pedido', b]], 'a mais antiga primeiro');
    for (const [num, v] of [[a, 12.5], [b, 7.5]]) {
      const p = await pedido(num);
      assert.equal(p.status, 'concluido');
      assert.deepEqual(p.pagamentos.map((x) => [x.forma, x.valor]), [['pix', v]]);
      assert.equal(p.recebidoJunto.total, 20);
      assert.deepEqual(p.recebidoJunto.contas.map((x) => x.rotulo), [`Pedido #${a}`, `Pedido #${b}`]);
    }
    assert.ok(!('chave' in r.recebidoJunto) && !('hash' in r.recebidoJunto), 'a chave fica no servidor');
    assert.ok(!('chave' in r.contas[0].pedido.recebidoJunto));
    const l = await desde(n);
    assert.deepEqual(l.map((x) => [x.forma, x.valor, x.detalhes.tipo]), [['pix', 1250, 'balcao'], ['pix', 750, 'balcao']]);
  });

  await t.test('retirada + mesa com serviço, em crédito e dinheiro com troco: o troco fica numa conta só (a última)', async () => {
    await loja.salvarConfigCompleta({ ...loja.obter().config, mesa: { servico: { ativo: true, bp: 1000, modo: 'incluso' } } });
    try {
      const r1 = await retirada(25);
      const m1 = await mesa(100, { servicoMesa: { aplicado: true, modo: 'incluso', bp: 1000, historico: [] } }); // + 10% = 110
      const n = await marco();
      const r = await receber([{ tipo: 'mesa', id: m1, esperado: 110 }, ped(r1, 25)], [{ forma: 'dinheiro', valor: 85, recebido: 100 }, { forma: 'credito', valor: 50 }]);
      const p = await pedido(r1);
      assert.deepEqual(p.pagamentos.map((x) => [x.forma, x.valor]), [['credito', 25]], 'a retirada (mais antiga) fica com o crédito; o dinheiro vai por último');
      const fechada = r.contas.find((x) => x.tipo === 'mesa').comanda;
      assert.deepEqual(fechada.pagamentos.map((x) => [x.forma, x.valor, x.recebido ?? null, x.troco ?? null]), [['credito', 25, null, null], ['dinheiro', 85, 100, 15]]);
      assert.equal(fechada.servicoCobrado, 10);
      assert.equal(r.recebidoJunto.pagamentos.find((x) => x.forma === 'dinheiro').troco, 15);
      const l = await desde(n);
      assert.equal(l.filter((x) => x.categoria === 'taxa_servico').reduce((s2, x) => s2 + x.valor, 0), 1000, 'o serviço da mesa, como sozinha');
      assert.equal(l.reduce((s2, x) => s2 + (x.origem === 'venda' ? x.valor : 0), 0), 13500);
    } finally {
      await loja.salvarConfigCompleta({ ...loja.obter().config, mesa: { servico: { ativo: false, bp: 1000, modo: 'incluso' } } });
    }
  });

  await t.test('três contas de valores quebrados em duas formas: a soma bate em centavos', async () => {
    const a = await retirada(10.01);
    const b = await retirada(20.02);
    const c = await mesa(30.03);
    const n = await marco();
    const r = await receber([ped(a, 10.01), ped(b, 20.02), { tipo: 'mesa', id: c, esperado: 30.03 }], [{ forma: 'pix', valor: 30 }, { forma: 'dinheiro', valor: 30.06, recebido: 50 }]);
    assert.deepEqual((await pedido(a)).pagamentos.map((x) => [x.forma, x.valor]), [['pix', 10.01]]);
    const pb = await pedido(b);
    assert.deepEqual(pb.pagamentos.map((x) => [x.forma, x.valor]), [['pix', 19.99], ['dinheiro', 0.03]]);
    assert.equal(pb.trocoDado, 0, 'sem troco no meio');
    const fechada = r.contas.find((x) => x.tipo === 'mesa').comanda;
    assert.deepEqual(fechada.pagamentos.map((x) => [x.forma, x.valor, x.recebido, x.troco]), [['dinheiro', 30.03, 49.97, 19.94]]);
    const l = await desde(n);
    assert.equal(l.reduce((s2, x) => s2 + x.valor, 0), 6006);
  });

  await t.test('taxa da maquininha e "A receber" por conta, como se cada uma fosse recebida sozinha', async () => {
    await db.query("UPDATE formas_pagamento SET taxa_bp = 319, prazo_dias = 30 WHERE codigo = 'credito'");
    formas.invalidar();
    try {
      const a = await retirada(40);
      const b = await retirada(60);
      const n = await marco();
      await receber([ped(a, 40), ped(b, 60)], [{ forma: 'credito', valor: 100 }]);
      const l = await desde(n);
      const vendas = l.filter((x) => x.origem === 'venda');
      assert.deepEqual(vendas.map((x) => [x.valor, x.detalhes.taxa.valor, !!x.detalhes.recebimento]), [[4000, 128, true], [6000, 191, true]]);
      assert.deepEqual(l.filter((x) => x.origem === 'taxa').map((x) => [x.valor, x.chave.endsWith(':maq')]), [[128, true], [191, true]]);
    } finally {
      await db.query("UPDATE formas_pagamento SET taxa_bp = 0, prazo_dias = 0 WHERE codigo = 'credito'");
      formas.invalidar();
    }
  });

  await t.test('uma conta mudou, reservada por outra pessoa ou de convênio: recusa e nada é gravado', async () => {
    const a = await retirada(10);
    const b = await retirada(15);
    const m = await mesa(20);
    const n = await marco();
    const nada = async () => {
      assert.equal((await desde(n)).length, 0);
      assert.equal((await pedido(a)).status, 'pronto');
      assert.equal((await db.query('SELECT aberta FROM comandas WHERE mesa = $1 ORDER BY id DESC LIMIT 1', [m])).rows[0].aberta, true);
    };
    /* A mesa (a última) mudou: as retiradas, já recebidas na transação, voltam */
    await vaiFalhar(() => receber([ped(a, 10), ped(b, 15), { tipo: 'mesa', id: m, esperado: 19 }], [{ forma: 'pix', valor: 44 }]), 409, /A conta mudou: a Mesa \d+ agora é R\$ 20,00/);
    await nada();
    await vaiFalhar(() => receber([ped(a, 9), ped(b, 15)], [{ forma: 'pix', valor: 24 }]), 409, new RegExp(`o pedido #${a} agora é`));
    await s.reservarRecebimento({ pedido: b }, BIA);
    await vaiFalhar(() => receber([ped(a, 10), ped(b, 15)], [{ forma: 'pix', valor: 25 }]), 409, /sendo recebido no caixa por Bia/);
    await s.liberarRecebimento({ pedido: b }, BIA);
    await vaiFalhar(() => receber([ped(a, 10), ped(b, 15)], [{ forma: 'pix', valor: 24.99 }]), 400, /somam/);
    await vaiFalhar(() => receber([ped(a, 10), ped(b, 15)], [{ forma: 'convenio', valor: 25 }]), 400, /convênio não entra/);
    const conv = await retirada(5, 'pronto', { pag: 'convenio', telefone: '(11) 98888-7777' });
    await vaiFalhar(() => receber([ped(a, 10), ped(conv, 5)], [{ forma: 'pix', valor: 15 }]), 409, /de convênio/);
    await vaiFalhar(() => receber([ped(a, 10)], [{ forma: 'pix', valor: 10 }]), 400, /pelo menos duas/);
    await vaiFalhar(() => receber([ped(a, 10), ped(a, 10)], [{ forma: 'pix', valor: 20 }]), 400, /duas vezes/);
    await vaiFalhar(() => receber([ped(a, 10), ped(b, 15)], [{ forma: 'pix', valor: 25 }], { k: '' }), 400, /desatualizada/);
    await nada();
    /* Sem a permissão "Pedidos" (com retirada) e sem login */
    const semPedidos = { ...ANA, perfilId: 1, permissoes: ['tela.frente'] };
    await vaiFalhar(() => receber([ped(a, 10), ped(b, 15)], [{ forma: 'pix', valor: 25 }], { usuario: semPedidos }), 403, /Pedidos/);
    await vaiFalhar(() => s.receberJuntas({ contas: [ped(a, 10), ped(b, 15)], pagamentos: [{ forma: 'pix', valor: 25 }], chave: chave() }, 'Ana', 'atendente', null), 401);
    await nada();
  });

  await t.test('a mesma chave duas vezes (e ao mesmo tempo) recebe uma vez só', async () => {
    const a = await retirada(11);
    const b = await retirada(22);
    const k = chave();
    const contas = [ped(a, 11), ped(b, 22)];
    const n = await marco();
    const r1 = await receber(contas, [{ forma: 'pix', valor: 33 }], { k });
    const r2 = await receber(contas, [{ forma: 'pix', valor: 33 }], { k });
    assert.ok(!r1.repetido);
    assert.equal(r2.repetido, true);
    assert.equal(r2.recebidoJunto.em, r1.recebidoJunto.em);
    assert.equal((await desde(n)).length, 2, 'cobrou uma vez');
    /* Segurança final (07/12): o reenvio pela chave não passa por cima da permissão. Sem "Pedidos", a mesma chave e o mesmo
       conteúdo (com retirada) recebem 403, e não o recebimento que a Ana registrou */
    const semPedidos = { ...ANA, perfilId: 1, permissoes: ['tela.frente'] };
    await vaiFalhar(() => receber(contas, [{ forma: 'pix', valor: 33 }], { k, usuario: semPedidos }), 403, /Pedidos/);
    await vaiFalhar(() => receber(contas, [{ forma: 'credito', valor: 33 }], { k }), 409, /com outras contas ou valores/);
    const c = await retirada(5);
    const d = await retirada(6);
    const k2 = chave();
    const juntos = await Promise.all([1, 2].map(() => receber([ped(c, 5), ped(d, 6)], [{ forma: 'pix', valor: 11 }], { k: k2 })));
    assert.equal(juntos.filter((x) => x.repetido).length, 1);
    assert.equal((await desde(n)).length, 4);
  });

  await t.test('retirada ainda em preparo: entra com uma forma só (pagamento antecipado); com duas formas, recusa', async () => {
    const a = await retirada(8, 'preparo');
    const b = await retirada(12);
    await vaiFalhar(() => receber([ped(a, 8), ped(b, 12)], [{ forma: 'pix', valor: 10 }, { forma: 'credito', valor: 10 }]), 400, new RegExp(`#${a} ainda não está pronto`));
    await receber([ped(a, 8), ped(b, 12)], [{ forma: 'dinheiro', valor: 20, recebido: 50 }]);
    const pa = await pedido(a);
    assert.equal(pa.status, 'preparo', 'continua no quadro, já pago');
    assert.ok(pa.pagoAntecipado);
    assert.deepEqual([pa.pagoCom, pa.recebido, pa.trocoDado], ['dinheiro', 8, 0]);
    const pb = await pedido(b);
    assert.equal(pb.status, 'concluido');
    assert.deepEqual(pb.pagamentos.map((x) => [x.forma, x.valor, x.recebido, x.troco]), [['dinheiro', 12, 42, 30]]);
  });

  await t.test('revisão D1: a taxa da maquininha é calculada uma vez por forma e repartida; cancelar devolve só a da conta', async () => {
    await db.query("UPDATE formas_pagamento SET taxa_bp = 199, taxa_fixa = 50 WHERE codigo = 'credito'");
    formas.invalidar();
    try {
      const a = await retirada(33.33);
      const b = await retirada(33.33);
      const c = await retirada(33.34);
      const n = await marco();
      await receber([ped(a, 33.33), ped(b, 33.33), ped(c, 33.34)], [{ forma: 'credito', valor: 100 }]);
      const l = await desde(n);
      const maq = l.filter((x) => x.origem === 'taxa');
      assert.equal(maq.reduce((s2, x) => s2 + x.valor, 0), 249, 'uma passada de R$ 100,00: 1,99% + R$ 0,50');
      const fotos = l.filter((x) => x.origem === 'venda').map((x) => x.detalhes.taxa);
      assert.deepEqual(fotos.map((f) => [f.valor, f.parte.fixa]), maq.map((x, i) => [x.valor, i === 0 ? 50 : 0]));
      /* Só percentual: 2,5% em 6 partes de R$ 10,10 = o cálculo de R$ 60,60 de uma vez */
      await db.query("UPDATE formas_pagamento SET taxa_bp = 250, taxa_fixa = 0 WHERE codigo = 'credito'");
      formas.invalidar();
      const nums = [];
      for (let i = 0; i < 6; i++) nums.push(await retirada(10.1));
      const n2 = await marco();
      await receber(nums.map((x) => ped(x, 10.1)), [{ forma: 'credito', valor: 60.6 }]);
      assert.equal((await desde(n2)).filter((x) => x.origem === 'taxa').reduce((s2, x) => s2 + x.valor, 0), 152);
      /* Cancelar a conta em preparo (pagamento antecipado) devolve só a taxa da fatia dela */
      await db.query("UPDATE formas_pagamento SET taxa_bp = 199, taxa_fixa = 50 WHERE codigo = 'credito'");
      formas.invalidar();
      const pa = await retirada(20);
      const pb = await retirada(30, 'preparo');
      const n3 = await marco();
      await receber([ped(pa, 20), ped(pb, 30)], [{ forma: 'credito', valor: 50 }]);
      const ativas = async () => (await db.query("SELECT pedido, valor::int AS valor FROM caixa_movimentos WHERE id > $1 AND origem = 'taxa' AND status = 'ativo' ORDER BY id", [n3])).rows;
      assert.deepEqual((await ativas()).map((x) => [x.pedido, x.valor]), [[pa, 90], [pb, 60]], 'R$ 1,50 = 1,00 de percentual (0,40 + 0,60) + 0,50 de fixa na primeira');
      await s.cancelarPedido(pb, 'Ana', 'Cliente desistiu', { usuario: ANA });
      assert.deepEqual((await ativas()).map((x) => [x.pedido, x.valor]), [[pa, 90]]);
    } finally {
      await db.query("UPDATE formas_pagamento SET taxa_bp = 0, taxa_fixa = 0 WHERE codigo = 'credito'");
      formas.invalidar();
    }
  });

  await t.test('conferência N3: a fixa da taxa vai numa conta já fechada, não na retirada ainda não pronta', async () => {
    await db.query("UPDATE formas_pagamento SET taxa_bp = 199, taxa_fixa = 50 WHERE codigo = 'credito'");
    formas.invalidar();
    try {
      const a = await retirada(30, 'preparo'); // a mais antiga, ainda não pronta
      const b = await retirada(70);
      const n = await marco();
      await receber([ped(a, 30), ped(b, 70)], [{ forma: 'credito', valor: 100 }]);
      const ativas = async () => (await db.query("SELECT pedido, valor::int AS valor, detalhes->'taxa'->'parte' AS parte FROM caixa_movimentos WHERE id > $1 AND origem = 'taxa' AND status = 'ativo' ORDER BY id", [n])).rows;
      assert.deepEqual((await ativas()).map((x) => [x.pedido, x.valor, x.parte.fixa]), [[a, 60, 0], [b, 189, 50]]);
      /* Cancelar a retirada não pronta devolve só o percentual dela; a fixa fica com a conta fechada */
      await s.cancelarPedido(a, 'Ana', 'Cliente desistiu', { usuario: ANA });
      assert.deepEqual((await ativas()).map((x) => [x.pedido, x.valor]), [[b, 189]]);
    } finally {
      await db.query("UPDATE formas_pagamento SET taxa_bp = 0, taxa_fixa = 0 WHERE codigo = 'credito'");
      formas.invalidar();
    }
  });

  await t.test('revisão D2: mesa fechada e reaberta com o mesmo total durante o conjunto: 409, nada gravado', async () => {
    const a = await retirada(9);
    const m = await mesa(21);
    const { rows: [x] } = await db.query('SELECT dados FROM comandas WHERE mesa = $1 AND aberta', [m]);
    const vista = x.dados.abertaEm;
    /* Outro aparelho fecha a comanda X e a mesa abre a comanda Y, com o mesmo total */
    await s.fecharComanda(m, { pagamentos: [{ forma: 'pix', valor: 21 }], esperado: 21 }, 'Ana', 'atendente', ANA);
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES ($1, $2, $3)', [m, { ...x.dados, abertaEm: vista + 5000 }, 21]);
    const n = await marco();
    await vaiFalhar(() => receber([ped(a, 9), { tipo: 'mesa', id: m, esperado: 21, abertaEm: vista }], [{ forma: 'pix', valor: 30 }]), 409, /fechada e reaberta/);
    assert.equal((await desde(n)).length, 0);
    assert.equal((await pedido(a)).status, 'pronto');
    /* Com a comanda certa, passa */
    await receber([ped(a, 9), { tipo: 'mesa', id: m, esperado: 21, abertaEm: vista + 5000 }], [{ forma: 'pix', valor: 30 }]);
  });

  await t.test('revisão T2: um conjunto só de mesas confere as formas pelo canal da mesa', async () => {
    await db.query("UPDATE formas_pagamento SET canais = '{mesa}' WHERE codigo = 'debito'");
    formas.invalidar();
    try {
      const m1 = await mesa(5);
      const m2 = await mesa(6);
      await receber([{ tipo: 'mesa', id: m1, esperado: 5 }, { tipo: 'mesa', id: m2, esperado: 6 }], [{ forma: 'debito', valor: 11 }]);
      const a = await retirada(4);
      const m3 = await mesa(7);
      await vaiFalhar(() => receber([ped(a, 4), { tipo: 'mesa', id: m3, esperado: 7 }], [{ forma: 'debito', valor: 11 }]), 400);
    } finally {
      await db.query("UPDATE formas_pagamento SET canais = '{online,balcao,entrega,mesa}' WHERE codigo = 'debito'");
      formas.invalidar();
    }
  });

  await t.test('o app do cliente não recebe a marca; a equipe recebe sem a chave', async () => {
    const tel = '11966665555';
    const a = await retirada(3, 'pronto', { telefone: tel });
    const b = await retirada(4);
    await db.query('UPDATE pedidos SET telefone = $2 WHERE num = $1', [a, tel]);
    await receber([ped(a, 3), ped(b, 4)], [{ forma: 'pix', valor: 7 }]);
    const { estado } = require('../src/estado');
    const ler = (req) => new Promise((ok, falha) => { estado({ query: {}, get: () => '', ...req }, { json: ok }).catch(falha); });
    const doCliente = (await ler({ query: { tela: 'cliente' }, usuario: null, cliente: { telefone: tel, nome: 'Retirada' } })).pedidos.find((x) => x.num === a);
    assert.ok(doCliente && !('recebidoJunto' in doCliente));
    const daEquipe = (await ler({ usuario: { nome: 'Dono', usuario: 'dono', perfil: 'admin' } })).pedidos.find((x) => x.num === a);
    assert.equal(daEquipe.recebidoJunto.contas.length, 2);
    assert.ok(!('chave' in daEquipe.recebidoJunto));
    assert.equal(cent(daEquipe.recebidoJunto.total), 700);
  });

  await t.test('ajustes finais: Movimentações mostra a marca "recebida junto" na linha e no detalhe, com uma consulta só', async () => {
    const mov = require('../src/caixa/movimentos');
    const ADMIN = { usuario: 'dono', nome: 'Dono', perfil: 'admin' };
    const a = await retirada(11);
    const m = await mesa(22);
    const sozinha = await retirada(5);
    const r = await receber([ped(a, 11), { tipo: 'mesa', id: m, esperado: 22 }], [{ forma: 'pix', valor: 33 }]);
    const numero = r.contas.find((x) => x.tipo === 'mesa').comanda.numero;
    await s.avancarPedido(sozinha, { de: 'pronto', esperado: 5, pagamentos: [{ forma: 'pix', valor: 5 }] }, 'Ana', 'atendente', ANA);

    /* Uma consulta só para a página (pedidos e comandas juntos), não uma por linha */
    const original = db.query;
    const consultas = [];
    db.query = function (sql, ...resto) { if (/recebidoJunto/.test(String(sql))) consultas.push(sql); return original.call(this, sql, ...resto); };
    let e;
    try { e = await mov.listar({ periodo: '7dias' }, ADMIN); } finally { db.query = original; }
    assert.equal(consultas.length, 1, 'uma consulta para a página inteira');
    const doPedido = e.itens.find((x) => x.origem === 'venda' && x.pedido === a);
    const daMesa = e.itens.find((x) => x.origem === 'venda' && x.comanda === numero);
    const daSozinha = e.itens.find((x) => x.origem === 'venda' && x.pedido === sozinha);
    assert.ok(doPedido && daMesa && daSozinha);
    assert.deepEqual(doPedido.recebidoJunto.contas.map((x) => x.rotulo), daMesa.recebidoJunto.contas.map((x) => x.rotulo));
    assert.equal(doPedido.recebidoJunto.contas.length, 2);
    assert.equal(cent(doPedido.recebidoJunto.total), 3300);
    assert.ok(!('chave' in doPedido.recebidoJunto) && !('hash' in doPedido.recebidoJunto), 'a chave fica no servidor');
    assert.ok(!('recebidoJunto' in daSozinha), 'conta recebida sozinha: sem marca');
    assert.ok(e.itens.filter((x) => x.origem !== 'venda').every((x) => !('recebidoJunto' in x)), 'só nas vendas');
    const detalhe = await mov.detalhe(daMesa.id, ADMIN);
    assert.deepEqual(detalhe.recebidoJunto, daMesa.recebidoJunto, 'o detalhe traz a mesma marca');

    /* A tela (financeiro.js) num navegador de mentira: a etiqueta na linha e o texto no detalhe */
    const tela = telaMovimentacoes();
    const rotuloMesa = doPedido.recebidoJunto.contas.find((x) => x.tipo === 'mesa').rotulo;
    assert.match(rotuloMesa, /^Mesa \d+$/);
    const linhaP = tela.linha(doPedido);
    assert.match(linhaP, /<br><span class="pequeno fraco">Venda · Venda · Pix<\/span> <span class="tag tag--cinza sem-quebra fin-junto" title="Recebida junto com ([^"]+)" data-junto>Recebida junto<\/span><\/td>/, 'embaixo, depois de tipo · categoria · forma');
    assert.ok(linhaP.includes(`title="Recebida junto com ${rotuloMesa} (comanda #${numero})"`), 'na linha do pedido: a mesa');
    assert.ok(tela.linha(daMesa).includes(`title="Recebida junto com Pedido #${a}"`), 'na linha da mesa: o pedido');
    assert.doesNotMatch(tela.linha(daSozinha), /data-junto/);
    const janela = await tela.detalhe({ ...detalhe, historico: [] });
    assert.ok(janela.includes(`Recebimento conjunto`));
    assert.ok(janela.includes(`<span data-junto>Recebida junto com Pedido #${a}, num pagamento só de R$ 33,00.</span>`));
    assert.doesNotMatch(await tela.detalhe({ ...(await mov.detalhe(daSozinha.id, ADMIN)), historico: [] }), /Recebimento conjunto/);
  });
});

/* As funções da linha e do detalhe de Movimentações (public/painel/financeiro.js), com o textoJunto de verdade (pedidos.js) */
function telaMovimentacoes() {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const ler = (a) => fs.readFileSync(path.join(__dirname, '..', 'public', a), 'utf8');
  const fin = ler('painel/financeiro.js');
  const trecho = (re) => { const x = fin.match(re); assert.ok(x, `trecho ${re}`); return x[0]; };
  let conteudo = '';
  let detalheAtual = null;
  const moeda = (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`;
  const ctx = vm.createContext({
    console, Date, JSON, Math, Number, String, Array,
    window: {}, moeda, icone: () => '', finConta: () => ({ nome: 'Caixa 1' }), finCategoria: () => ({ nome: 'Venda' }),
    ORIGENS_FIN: { venda: 'Venda' }, FORMAS_FIN: { pix: 'Pix' }, diaLocal: (t) => new Date(t).toISOString().slice(0, 10),
    diaCurtoFin: (d) => d, dataInteira: (d) => d, horaFin: () => '', toast() {},
    acoesPagamentoMov: async () => '', secaoComprovantes: () => '', ligarAcoesPagamentoMov() {},
    janelaFin: (titulo, html) => { conteudo = html; return {}; },
  });
  ctx.window = ctx; // no navegador, window é o próprio global
  vm.runInContext(ler('compartilhado/js/pedidos.js'), ctx);
  ctx.Fomito.api = async () => detalheAtual;
  vm.runInContext([
    trecho(/const moedaC = [^\n]+/), trecho(/const finEsc = [^\n]+/), trecho(/const dataCurtaMov = [^\n]+/),
    trecho(/const textoJuntoMov = [\s\S]*?: ""\);/), trecho(/const SUFIXO_ANTES_MOV = [\s\S]*?\n\}/), trecho(/function blocoPartesMov\(m\) \{[\s\S]*?\n\}/), trecho(/function linhaMov\(m\) \{[\s\S]*?\n\}/), trecho(/async function janelaDetalheMov\(id\) \{[\s\S]*?\n\}/),
  ].join('\n'), ctx);
  return {
    linha: (m) => ctx.linhaMov(m),
    detalhe: async (m) => { detalheAtual = m; conteudo = ''; await ctx.janelaDetalheMov(m.id); return conteudo; },
  };
}

/* A tela (public/painel/frente.js) num navegador de mentira (node:vm): sem banco nem servidor */
test('tela: marcar contas, reservar todas (a de outra pessoa fica de fora), receber juntas com a chave e liberar ao sair', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const fonte = fs.readFileSync(path.join(__dirname, '..', 'public', 'painel', 'frente.js'), 'utf8');
  const api = [];
  const acoes = [];
  const avisos = [];
  const impressos = [];
  let janela = null;
  let respostaJanela = null;
  const nada = { addEventListener() {} };
  const agora = Date.now();
  const mesa3 = { mesa: 3, abertaEm: agora - 3000, rodadas: [{ itens: [] }], total: 50 };
  const p12 = { num: 12, modo: 'local', status: 'pronto', criadoEm: agora - 5000, total: 20, cliente: 'Ana' };
  const p13 = { num: 13, modo: 'local', status: 'preparo', criadoEm: agora - 1000, total: 7.5, cliente: 'Bia' };
  const ctx = vm.createContext({
    console, Date, JSON, Math, Number, String, Set, Map, Proxy, Promise, Error,
    document: nada, window: nada, setInterval: () => 1, clearInterval() {}, crypto: { randomUUID: () => 'chave-de-teste-1' },
    $: () => null, toast: (msg, tipo) => avisos.push([msg, tipo]), moeda: (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`,
    pode: () => true, icone: () => '', nomeDoCliente: (p) => p.cliente, pedidosSincronizados() {},
    alertas: { imprimirJuntas: (r) => impressos.push(r) },
    Fomito: {
      NOMES_FORMAS: {}, iconeForma: () => '', esc: (t) => String(t ?? ''),
      comandas: { abertas: () => [mesa3], mesaTexto: (n) => `Mesa ${String(n).padStart(2, '0')}`, totalComServico: (c) => c.total * 1.1, jaPagoAntes: () => 0 },
      pedidos: { lista: () => [p13, p12], pagoAntes: () => false, aCobrar: (p) => p.total },
      turno: { conferir: () => true },
      sincronizar: async () => {},
      /* A mesa está em recebimento em outro computador */
      api: async (metodo, url, corpo) => {
        api.push([url, JSON.stringify(corpo)]);
        if (url === '/frente/reservar' && corpo.mesa === 3) throw Object.assign(new Error('A Mesa 03 está sendo recebida no caixa por Bia.'), { status: 409, respondeu: true });
        return {};
      },
      comChave: async (nome, corpo, enviar) => enviar({ ...corpo, chave: 'k-juntas-123' }, { comChave: true, nome }),
      acao: async (metodo, url, corpo, op) => { acoes.push([metodo, url, JSON.stringify(corpo), op.comChave, op.nome]); return { contas: [], recebidoJunto: { em: agora } }; },
    },
  });
  vm.runInContext(fonte, ctx);
  const rodar = (codigo) => vm.runInContext(codigo, ctx);
  /* A janela de receber de mentira: guarda as opções; o teste decide o que ela devolve */
  ctx.janelaReceber = async (opcoes) => { janela = opcoes; return respostaJanela ? respostaJanela(opcoes) : null; };

  rodar('frEntrarJuntas()');
  rodar('frMarcarJunta("pedido:13"); frMarcarJunta("mesa:3"); frMarcarJunta("pedido:12"); frMarcarJunta("pedido:13"); frMarcarJunta("pedido:13")');
  assert.equal(rodar('frente.juntas.marcadas.join(",")'), 'mesa:3,pedido:12,pedido:13');
  assert.equal(rodar('frAlvosJuntas().map((x) => x.rotulo).join(",")'), 'Pedido #12,Mesa 03,Pedido #13', 'a mais antiga primeiro');
  const detalhe = rodar('frDetalheJuntas()');
  assert.match(detalhe, /Receber juntas \(3\) · R\$ 82,50/);
  assert.match(detalhe, /não há desconto, acréscimo nem convênio/);
  assert.match(detalhe, /uma forma só/, 'o pedido 13 ainda não está pronto');

  /* Receber: a mesa fica de fora (em recebimento com a Bia); as duas retiradas vão juntas */
  respostaJanela = async (op) => ({ resultado: await op.enviar([{ forma: 'pix', valor: 27.5, caixa: 4, caixaNome: 'Banco' }]), partes: [{ forma: 'pix', valor: 27.5 }], imprimir: true });
  await rodar('frReceberJuntas()');
  assert.match(avisos.find((x) => /Fora do recebimento conjunto/.test(x[0]))[0], /Mesa 03 \(em recebimento com Bia\)/);
  assert.deepEqual(api.filter((x) => x[0] === '/frente/reservar').map((x) => x[1]), ['{"pedido":12}', '{"mesa":3}', '{"pedido":13}']);
  assert.equal(janela.total, 27.5);
  assert.equal(janela.umaForma, true);
  assert.equal(JSON.stringify(janela.canal), '["frente","balcao"]');
  assert.equal(JSON.stringify(janela.resumo), '[["Pedido #12",20],["Pedido #13",7.5]]');
  assert.deepEqual(acoes.at(-1), ['POST', '/frente/receber-juntas',
    JSON.stringify({ contas: [{ tipo: 'pedido', id: 12, esperado: 20 }, { tipo: 'pedido', id: 13, esperado: 7.5 }], pagamentos: [{ forma: 'pix', valor: 27.5, caixa: 4 }], chave: 'k-juntas-123' }), true, 'frente-juntas']);
  assert.equal(impressos.length, 1, 'com "Imprimir comprovante", o conjunto imprime');
  assert.equal(rodar('frente.juntas'), null, 'recebeu: sai do modo');
  assert.match(avisos.at(-1)[0], /2 contas recebidas juntas/);

  /* Fechou a janela sem receber: libera as contas reservadas */
  rodar('frEntrarJuntas(); frMarcarJunta("pedido:12"); frMarcarJunta("pedido:13")');
  respostaJanela = null;
  const antes = api.length;
  await rodar('frReceberJuntas()');
  assert.deepEqual(api.slice(antes).map((x) => x[0]), ['/frente/reservar', '/frente/reservar', '/frente/liberar', '/frente/liberar']);
  rodar('frSairJuntas()');
  assert.equal(rodar('frente.juntas'), null);
  /* Vários canais na janela de receber: só as formas que valem em todos */
  assert.match(fonte, /\.reduce\(\(a, b\) => a\.filter\(\(x\) => b\.includes\(x\)\)\)/);
});
