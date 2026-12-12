// Lote 3C · chave de envio: pedido, rodada da mesa e recebimento do convênio não entram em dobro quando a tela reenvia
// a mesma chave depois de "sem resposta" (em sequência ou ao mesmo tempo); chave de outro dono dá 409; a chave não vai
// para as telas; fechar a conta de uma mesa fechada e reaberta dá 409.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');
if (!pular) require('./ajuda-servir').servirAntesDeFechar(require('../src/servicos')); // 12/12: a mesa só fecha servida (ajuda-servir.js)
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
    await vaiFalhar(() => s.criarPedido(retirada(k), { cliente: BIA }), 409, /não pertence a esta conta/);
    await vaiFalhar(() => s.criarPedido({ ...retirada(k), modo: 'local', painel: true }, { equipe: true, por: 'Ana', perfil: 'atendente' }), 409, /não pertence a esta conta/);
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
    await vaiFalhar(() => s.receberConvenio('11911112222', { valor: parte, forma: 'pix', chave: k }, 'Ana', 'atendente'), 409, /não pertence a este cliente/);
    const k2 = chave();
    const [x, y] = await Promise.all([1, 2].map(() => s.receberConvenio(TEL_CONV, { valor: 1, forma: 'pix', chave: k2 }, 'Ana', 'atendente')));
    assert.equal(x.id, y.id, 'ao mesmo tempo: um recebimento');
    assert.equal(await pagamentos(), 2);
    assert.equal(await movimentos(), movs0 + 2, 'no caixa: um lançamento por recebimento');
  });

  /* ---------- Revisão independente da 3C (cenários do revisor, agora como garantia) ---------- */
  const movs = () => contar(db, "SELECT count(*) AS n FROM caixa_movimentos WHERE status = 'ativo'");
  const LANCAR = (nome, k = chave()) => ({ por: 'garcom', nome, quem: 'Leo', usuario: LEO, chave: k });

  await t.test('revisão A: reenvio do fechar depois de a mesa reabrir com o MESMO total dá 409 e não lança nada', async () => {
    const a = await s.lancarNaComanda(4, [{ id: bebida.id, qtd: 2 }], LANCAR('Ana'));
    const total = Number(a.total);
    await s.fecharComanda(4, { pagamentos: [{ forma: 'pix', valor: total }], esperado: total, abertaEm: a.abertaEm }, 'Leo', 'garcom', LEO); // a resposta "se perdeu"
    await s.lancarNaComanda(4, [{ id: bebida.id, qtd: 2 }], LANCAR('Bia')); // mesa nova, mesmo consumo
    const m0 = await movs();
    /* A tela manda o abertaEm capturado quando a janela de fechar abriu (o da comanda da Ana) */
    await vaiFalhar(() => s.fecharComanda(4, { pagamentos: [{ forma: 'pix', valor: total }], esperado: total, abertaEm: a.abertaEm }, 'Leo', 'garcom', LEO), 409, /fechada e reaberta/);
    assert.equal(await movs(), m0, 'nada entrou no caixa');
    assert.equal(await contar(db, 'SELECT count(*) AS n FROM comandas WHERE mesa = 4 AND aberta'), 1, 'a comanda da Bia continua aberta');
  });

  await t.test('revisão B: a mesma rodada 40 minutos depois com a chave guardada não some: 409 "antigo" e, com chave nova, entra', async () => {
    const k = chave();
    const c1 = await s.lancarNaComanda(6, [{ id: bebida.id, qtd: 2 }], LANCAR('Caio', k));
    await db.query("UPDATE comandas SET dados = jsonb_set(dados, '{rodadas,0,hora}', to_jsonb($1::bigint)) WHERE mesa = 6 AND aberta", [Date.now() - 40 * 60 * 1000]);
    /* Segunda revisão: o 409 diz o que já foi registrado */
    await vaiFalhar(() => s.lancarNaComanda(6, [{ id: bebida.id, qtd: 2 }], LANCAR('Caio', k)), 409, /^Já foi registrado há mais de 10 minutos \(1º pedido da mesa 06 às \d\d:\d\d\)\. Confira antes de lançar de novo\.$/);
    const c2 = await s.lancarNaComanda(6, [{ id: bebida.id, qtd: 2 }], LANCAR('Caio'));
    assert.equal(c2.rodadas.length, c1.rodadas.length + 1, 'as 2 cervejas novas entraram');
    /* Dentro dos 10 minutos, o reenvio devolve a rodada com o número do pedido e a hora (aviso "Já estava registrado") */
    const k3 = chave();
    const c3 = await s.lancarNaComanda(6, [{ id: lanche.id, qtd: 1 }], LANCAR('Caio', k3));
    const c4 = await s.lancarNaComanda(6, [{ id: lanche.id, qtd: 1 }], LANCAR('Caio', k3));
    assert.equal(c4.repetida, true);
    assert.equal(c4.repetidaPedido, c3.rodadas.length);
    assert.ok(c4.repetidaEm > Date.now() - 60000);
  });

  await t.test('revisão C: dois clientes sem nome no balcão com "Já foi pago": a chave antiga dá 409 e o 2º pedido entra (no caixa também)', async () => {
    const k = chave();
    const corpo = { modo: 'local', painel: true, itens: [{ id: bebida.id, qtd: 1 }], cliente: 'Retirada', pagoAntes: { forma: 'dinheiro', recebido: 50 }, chave: k };
    const como = { equipe: true, por: 'Ana', perfil: 'atendente' };
    const m0 = await movs();
    const p1 = await s.criarPedido({ ...corpo }, como);
    assert.equal(p1.envio, undefined);
    await db.query("UPDATE pedidos SET dados = jsonb_set(dados, '{criadoEm}', to_jsonb($2::bigint)) WHERE num = $1", [p1.num, Date.now() - 40 * 60 * 1000]);
    await vaiFalhar(() => s.criarPedido({ ...corpo }, como), 409, new RegExp(`^Já foi registrado há mais de 10 minutos \\(#${p1.num} às \\d\\d:\\d\\d\\)\\. Confira antes de lançar de novo\\.$`));
    const p2 = await s.criarPedido({ ...corpo, chave: chave() }, como);
    assert.notEqual(p2.num, p1.num);
    assert.equal(await movs(), m0 + 2, 'os dois pagamentos entraram no caixa');
    /* Ao mesmo tempo, chave nova: um pedido e um lançamento */
    const k2 = chave();
    const m1 = await movs();
    const r = await Promise.all([1, 2, 3].map(() => s.criarPedido({ ...corpo, chave: k2 }, como)));
    assert.equal(new Set(r.map((x) => x.num)).size, 1);
    assert.equal(await movs(), m1 + 1);
    /* Reenvio com outro caixa ou outro valor recebido (a tela não troca a chave por isso): o mesmo pedido */
    const p3 = await s.criarPedido({ ...corpo, chave: k2, pagoAntes: { forma: 'dinheiro', recebido: 100 } }, como);
    assert.equal(p3.num, r[0].num);
    assert.equal(p3.repetido, true);
    assert.equal(p3.pagoNoCaixa, 'Gaveta do balcão', 'o aviso diz em qual caixa o pagamento ficou');
  });

  await t.test('revisão D (F1): convênio quitado ao mesmo tempo com a mesma chave: os dois recebem o mesmo recebimento, sem 400 falso', async () => {
    const TEL = '11912340303'; // telefone só deste teste (o 11912345678 é do fase-c-p6)
    await s.definirConvenio(TEL, { ativo: true, cpf: '11144477735', limite: 0, diaFechamento: 10, empresa: 'Oficina', nome: 'Davi' }, 'Dono');
    await s.lancarNaComanda(10, [{ id: bebida.id, qtd: 3 }], LANCAR('Davi'));
    const { rows: [m] } = await db.query('SELECT total FROM comandas WHERE mesa = 10 AND aberta');
    const devia = Number(m.total);
    await s.fecharComanda(10, { pagamentos: [{ forma: 'convenio', valor: devia, telefone: TEL }], esperado: devia }, 'Leo', 'garcom', LEO);
    const k = chave();
    const r = await Promise.all([1, 2].map(() => s.receberConvenio(TEL, { valor: devia, forma: 'pix', chave: k }, 'Ana', 'atendente')));
    assert.equal(r[0].id, r[1].id);
    assert.equal(r.filter((x) => x.repetido).length, 1);
    assert.ok(r.find((x) => x.repetido).em > 0, 'o aviso mostra a hora do recebimento');
    assert.equal(await contar(db, 'SELECT count(*) AS n FROM convenio_pagamentos WHERE telefone = $1', [TEL]), 1);
  });

  await t.test('revisão E: chave só como texto de 8 a 80; reenvio de pedido cancelado devolve o cancelado', async () => {
    const corpo = { modo: 'retirada', pag: 'pix', itens: [{ id: bebida.id, qtd: 1 }] };
    const tenta = async (c) => { try { await s.criarPedido({ ...corpo, chave: c }, { cliente: RUI }); return 'ok'; } catch (e) { return e.status; } };
    assert.equal(await tenta('a'.repeat(80) + 'x'.slice(1)), 'ok');
    assert.equal(await tenta('b'.repeat(81)), 400);
    assert.equal(await tenta(['abcdefgh12']), 400, 'lista');
    assert.equal(await tenta({ x: 1 }), 400, 'objeto');
    assert.equal(await tenta(12345678901), 400, 'número');
    assert.equal(await tenta('chaveçççççç'), 400);
    assert.equal(await s.envioJaGravado(['abcdefgh12']), false);
    const k = chave();
    const p = await s.criarPedido({ ...corpo, chave: k }, { cliente: RUI });
    await s.cancelarPedido(p.num, 'Ana', 'Cliente desistiu', {});
    const de = await s.criarPedido({ ...corpo, chave: k }, { cliente: RUI });
    assert.equal(de.num, p.num);
    assert.equal(de.status, 'cancelado', 'a tela vê que o pedido foi cancelado (não cria outro em silêncio)');
    await vaiFalhar(() => s.criarPedido({ ...corpo, chave: k }, { cliente: BIA }), 409, /^Este envio não pertence a esta conta\./);
  });

  await t.test('revisão F2: reenvio da rodada passa mesmo com o item esgotado depois da 1ª tentativa', async () => {
    const k = chave();
    const c1 = await s.lancarNaComanda(11, [{ id: lanche.id, qtd: 1 }], LANCAR('Edu', k));
    const base = structuredClone(loja.obter().cardapio);
    await loja.salvarCardapio({ ...base, produtos: base.produtos.map((p) => (p.id === lanche.id ? { ...p, esgotado: true } : p)) });
    try {
      const c2 = await s.lancarNaComanda(11, [{ id: lanche.id, qtd: 1 }], LANCAR('Edu', k));
      assert.equal(c2.repetida, true);
      assert.equal(c2.rodadas.length, c1.rodadas.length);
      await vaiFalhar(() => s.lancarNaComanda(11, [{ id: lanche.id, qtd: 1 }], LANCAR('Edu')), 409); // chave nova: o esgotado vale
    } finally {
      await loja.salvarCardapio(base);
    }
  });

  await t.test('revisão: a chave não volta nas respostas da equipe (avançar, fechamento)', async () => {
    const p = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Balcão', itens: [{ id: lanche.id, qtd: 1 }], chave: chave() }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    const a = await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente');
    assert.equal(a.envio, undefined);
    const { rows: [d] } = await db.query('SELECT dados FROM pedidos WHERE num = $1', [p.num]);
    assert.ok(d.dados.envio?.chave, 'a chave continua gravada no banco');
  });


  /* ---------- Segunda revisão da 3C ---------- */
  await t.test('segunda revisão X1: reenvio da rodada depois de a comanda fechar não abre comanda nova em dobro', async () => {
    const k = chave();
    const a = await s.lancarNaComanda(12, [{ id: lanche.id, qtd: 1 }], LANCAR('Ana', k)); // a resposta "se perdeu"
    const total = Number(a.total);
    const f = await s.fecharComanda(12, { pagamentos: [{ forma: 'pix', valor: total }], esperado: total, abertaEm: a.abertaEm }, 'Leo', 'garcom', LEO);
    const quantas = () => contar(db, 'SELECT count(*) AS n FROM comandas WHERE mesa = 12');
    const antes = await quantas();
    await vaiFalhar(() => s.lancarNaComanda(12, [{ id: lanche.id, qtd: 1 }], LANCAR('Ana', k)), 409,
      new RegExp(`^Esse pedido já entrou na comanda #${f.numero}, fechada às \\d\\d:\\d\\d\\.$`));
    assert.equal(await quantas(), antes, 'nenhuma comanda nova');
    assert.equal(await contar(db, "SELECT count(*) AS n FROM comandas c, jsonb_array_elements(c.dados->'rodadas') r WHERE r->>'chave' = $1", [k]), 1);
    assert.equal(await s.rodadaJaGravada(12, k), true, 'o limite do QR também enxerga a comanda recém-fechada');
    /* A mesa já foi reaberta por outra pessoa: o reenvio também não entra na comanda nova */
    await s.lancarNaComanda(12, [{ id: bebida.id, qtd: 1 }], LANCAR('Bia'));
    await vaiFalhar(() => s.lancarNaComanda(12, [{ id: lanche.id, qtd: 1 }], LANCAR('Ana', k)), 409, /já entrou na comanda/);
    const { rows: [nova] } = await db.query('SELECT dados FROM comandas WHERE mesa = 12 AND aberta');
    assert.equal(nova.dados.rodadas.length, 1, 'a comanda da Bia não ganhou a rodada da Ana');
    /* Fechada há mais de 10 minutos: a chave não trava mais (envio novo) */
    await db.query("UPDATE comandas SET fechada_em = now() - interval '11 minutes' WHERE numero = $1", [f.numero]);
    const c = await s.lancarNaComanda(12, [{ id: lanche.id, qtd: 1 }], LANCAR('Ana', k));
    assert.equal(c.rodadas.length, 2);
  });

  await t.test('segunda revisão: convênio antigo diz qual recebimento já foi registrado', async () => {
    const TEL = '11912340303'; // o conveniado da revisão D (telefone só deste teste)
    const { rows: [deve] } = await db.query("SELECT count(*)::int AS n FROM convenio_pagamentos WHERE telefone = $1", [TEL]);
    assert.ok(deve.n >= 1);
    const { rows: [p] } = await db.query('SELECT id, valor, forma, chave FROM convenio_pagamentos WHERE telefone = $1 ORDER BY id LIMIT 1', [TEL]);
    await db.query("UPDATE convenio_pagamentos SET em = now() - interval '11 minutes' WHERE id = $1", [p.id]);
    await vaiFalhar(() => s.receberConvenio(TEL, { valor: Number(p.valor), forma: p.forma, chave: p.chave }, 'Ana', 'atendente'), 409,
      new RegExp(`^Já foi registrado há mais de 10 minutos \\(recebimento #${p.id} às \\d\\d:\\d\\d\\)\\. Confira antes de lançar de novo\\.$`));
  });

});
