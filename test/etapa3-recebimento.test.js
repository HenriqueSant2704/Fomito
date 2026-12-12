// Etapa 3 · Lote 4: aviso "em recebimento" (reservar e liberar a conta, validade de 2 minutos, o administrador assume)
// e conferência do total que a tela mostrava (esperado) em fecharComanda, pagarPedido e avancarPedido.
// O aviso fica com a equipe: não vai para o cliente.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pagamentosAbertos, pular } = require('./ajuda-banco');
if (!pular) require('./ajuda-servir').servirAntesDeFechar(require('../src/servicos')); // 12/12: a mesa só fecha servida (ajuda-servir.js)
const { prepararFrente, vaiFalhar, contagem, cent, reais } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const ANA = { usuario: 'ana', nome: 'Ana', perfil: 'atendente' };
const BIA = { usuario: 'bia', nome: 'Bia', perfil: 'atendente' };
const LEO = { usuario: 'leo', nome: 'Leo', perfil: 'garcom' };
const DONO = { usuario: 'dono', nome: 'Dono', perfil: 'admin' };

test('frente de caixa: em recebimento e conferência do total', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const { estado } = require('../src/estado');
  const { bebida, lanche, restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  await abrirGaveta(s, 0);
  const lancar = (mesa, qtd = 1, id = bebida.id) => s.lancarNaComanda(mesa, [{ id, qtd }], { por: 'garcom', nome: `Cliente ${mesa}`, quem: 'Leo', usuario: LEO });
  const fechar = (mesa, valor, quem, extra = {}) => s.fecharComanda(mesa, { pagamentos: [{ forma: 'pix', valor }], ...extra }, quem.nome, quem.perfil, quem);
  const pedirEstado = async (usuario, extra = {}) => {
    let r;
    await estado({ query: { v: '' }, usuario, cliente: null, get: () => '', ip: '127.0.0.1', ...extra }, { json: (x) => { r = x; } });
    return r;
  };
  const comandaNoGarcom = async (mesa) => (await pedirEstado(LEO)).comandas.abertas.find((c) => c.mesa === mesa);

  await t.test('reserva × garçom: com o caixa recebendo, o garçom não fecha a conta', async () => {
    const c = await lancar(5, 2);
    const r = await s.reservarRecebimento({ mesa: 5 }, ANA);
    assert.equal(r.recebendo.por, 'Ana');
    assert.equal(r.total, c.total);
    assert.ok(r.recebendo.ate - Date.now() > 100000 && r.recebendo.ate - Date.now() <= 120000, 'vale 2 minutos');
    const noGarcom = await comandaNoGarcom(5);
    assert.deepEqual([noGarcom.recebendo.por, noGarcom.recebendo.quem], ['Ana', 'ana'], 'o garçom vê quem está recebendo');
    const antes = await contagem(db);
    await vaiFalhar(() => fechar(5, c.total, LEO), 409, /A Mesa 05 está sendo recebida no caixa por Ana\./);
    await vaiFalhar(() => s.reservarRecebimento({ mesa: 5 }, BIA), 409, /por Ana/);
    assert.deepEqual(await contagem(db), antes, 'nada foi gravado');
    /* Renovar (a tela faz enquanto está aberta) mantém o começo */
    const r2 = await s.reservarRecebimento({ mesa: 5 }, ANA);
    assert.equal(r2.recebendo.em, r.recebendo.em);
    const feita = await fechar(5, c.total, ANA, { esperado: c.total });
    assert.equal(feita.recebendo, undefined, 'a conta fechada não guarda o aviso');
    const { rows: [linha] } = await db.query('SELECT dados FROM comandas WHERE numero = $1', [feita.numero]);
    assert.equal(linha.dados.recebendo, undefined);
  });

  await t.test('aviso vencido deixa de valer: o garçom fecha e o aviso some das telas', async () => {
    const c = await lancar(6);
    await s.reservarRecebimento({ mesa: 6 }, ANA);
    await db.query("UPDATE comandas SET dados = jsonb_set(dados, '{recebendo,ate}', to_jsonb($2::bigint)) WHERE mesa = $1 AND aberta", [6, Date.now() - 1000]);
    assert.equal((await comandaNoGarcom(6)).recebendo, undefined, 'vencido não vai para a tela');
    const r = await s.reservarRecebimento({ mesa: 6 }, BIA);
    assert.equal(r.recebendo.por, 'Bia', 'outra pessoa pode reservar depois de vencido');
    await s.liberarRecebimento({ mesa: 6 }, BIA);
    assert.equal((await comandaNoGarcom(6)).recebendo, undefined, 'liberado');
    await fechar(6, c.total, LEO);
  });

  await t.test('o administrador assume; o atendente não', async () => {
    const c = await lancar(7);
    await s.reservarRecebimento({ mesa: 7 }, ANA);
    await vaiFalhar(() => s.reservarRecebimento({ mesa: 7 }, DONO), 409, /por Ana/);
    await vaiFalhar(() => s.reservarRecebimento({ mesa: 7, assumir: true }, BIA), 409, /por Ana/);
    const r = await s.reservarRecebimento({ mesa: 7, assumir: true }, DONO);
    assert.deepEqual([r.recebendo.por, r.recebendo.assumiuDe], ['Dono', 'Ana']);
    await vaiFalhar(() => fechar(7, c.total, ANA), 409, /por Dono/);
    assert.deepEqual(await s.liberarRecebimento({ mesa: 7 }, ANA), { liberado: false }, 'quem não reservou não libera');
    assert.deepEqual(await s.liberarRecebimento({ mesa: 7 }, DONO), { liberado: true });
    await fechar(7, c.total, ANA);
  });

  await t.test('total mudou entre abrir e receber: 409 "A conta mudou" e nada é gravado', async () => {
    const c = await lancar(8);
    const r = await s.reservarRecebimento({ mesa: 8 }, ANA);
    const maior = await lancar(8, 1); // o garçom lança mais um item enquanto o caixa recebe
    assert.ok(maior.total > r.total);
    const antes = await contagem(db);
    await vaiFalhar(() => fechar(8, maior.total, ANA, { esperado: c.total }), 409, /A conta mudou/);
    assert.deepEqual(await contagem(db), antes);
    await fechar(8, maior.total, ANA, { esperado: maior.total });
  });

  await t.test('fecharComanda ao mesmo tempo em dois aparelhos: fecha uma vez só', async () => {
    const c = await lancar(9, 2);
    const r = await Promise.allSettled([fechar(9, c.total, LEO), fechar(9, c.total, BIA)]);
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal(r.find((x) => x.status === 'rejected').reason.status, 404);
    const numero = r.find((x) => x.status === 'fulfilled').value.numero;
    assert.equal((await pagamentosAbertos(db)).filter((m) => m.comanda === numero).length, 1, 'um pagamento só no caixa');
  });

  /* Retirada lançada pelo painel, até ficar pronta */
  const retiradaPronta = async () => {
    const p = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Retirada', itens: [{ id: lanche.id, qtd: 1 }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente', ANA);
    await s.avancarPedido(p.num, { de: 'preparo' }, 'Ana', 'atendente', ANA);
    return p;
  };

  await t.test('retirada: reserva, total mudou e outra pessoa recebendo (pagarPedido e avancarPedido)', async () => {
    const p = await retiradaPronta();
    const r = await s.reservarRecebimento({ pedido: p.num }, ANA);
    assert.equal(r.total, p.total);
    const antes = await contagem(db);
    await vaiFalhar(() => s.pagarPedido(p.num, { forma: 'pix' }, 'Bia', 'atendente', BIA), 409, new RegExp(`O pedido #${p.num} está sendo recebido no caixa por Ana`));
    await vaiFalhar(() => s.avancarPedido(p.num, { de: 'pronto', forma: 'pix' }, 'Bia', 'atendente', BIA), 409, /por Ana/);
    await vaiFalhar(() => s.pagarPedido(p.num, { forma: 'pix', esperado: reais(cent(p.total) + 100) }, 'Ana', 'atendente', ANA), 409, /A conta mudou/);
    await vaiFalhar(() => s.avancarPedido(p.num, { de: 'pronto', forma: 'pix', esperado: 1 }, 'Ana', 'atendente', ANA), 409, /A conta mudou/);
    assert.deepEqual(await contagem(db), antes);
    let e = await pedirEstado(DONO);
    assert.equal(e.pedidos.find((x) => x.num === p.num).recebendo.por, 'Ana', 'a equipe vê o aviso no pedido');
    const pago = await s.avancarPedido(p.num, { de: 'pronto', forma: 'pix', esperado: p.total }, 'Ana', 'atendente', ANA);
    assert.equal(pago.status, 'concluido');
    e = await pedirEstado(DONO);
    assert.equal(e.pedidos.find((x) => x.num === p.num).recebendo, undefined);
    /* Entrega não entra em Contas para receber */
    const ent = await s.criarPedido({ modo: 'entrega', painel: true, itens: [{ id: lanche.id, qtd: 1 }], cliente: 'Maria', telefone: '17999990000', rua: 'Rua A', numero: '10', bairro: 'Centro', pag: 'pix' }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    await vaiFalhar(() => s.reservarRecebimento({ pedido: ent.num }, ANA), 409, /entrega/);
    await s.cancelarPedido(ent.num, 'Ana', 'teste');
  });

  await t.test('pagarPedido × avancarPedido ao mesmo tempo: o pagamento entra uma vez só', async () => {
    const p = await retiradaPronta();
    const r = await Promise.allSettled([
      s.pagarPedido(p.num, { forma: 'pix', esperado: p.total }, 'Ana', 'atendente', ANA),
      s.avancarPedido(p.num, { de: 'pronto', forma: 'pix', esperado: p.total }, 'Bia', 'atendente', BIA),
    ]);
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1, r.map((x) => x.reason?.message).join(' | '));
    assert.equal(r.find((x) => x.status === 'rejected').reason.status, 409);
    const { rows: [n] } = await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE pedido = $1 AND status = 'ativo'", [p.num]);
    assert.equal(n.n, 1);
    /* Se o pagamento venceu a corrida, a retirada termina sem cobrar */
    const { rows: [linha] } = await db.query('SELECT status FROM pedidos WHERE num = $1', [p.num]);
    if (linha.status !== 'concluido') await s.avancarPedido(p.num, { de: 'pronto' }, 'Ana', 'atendente', ANA);
  });

  await t.test('o cliente não recebe o aviso (mesa pelo QR e retirada do cardápio)', async () => {
    const disp = 'aparelho-mesa-10';
    await s.lancarNaComanda(10, [{ id: bebida.id, qtd: 1 }], { por: 'qr', nome: 'Bia', dispositivo: disp });
    await s.reservarRecebimento({ mesa: 10 }, ANA);
    let cli;
    await estado({ query: { v: '', tela: 'cliente' }, usuario: null, cliente: null, get: (h) => (h === 'X-Dispositivo' ? disp : ''), ip: '127.0.0.1' }, { json: (x) => { cli = x; } });
    const minha = cli.comandas.abertas.find((c) => c.mesa === 10);
    assert.ok(minha, 'o cliente vê a comanda dele');
    assert.equal(minha.recebendo, undefined, 'sem o aviso "em recebimento"');
    const { rows: [linha] } = await db.query('SELECT * FROM comandas WHERE mesa = 10 AND aberta');
    assert.equal(s.comandaDaLinha(linha).recebendo, undefined);
    assert.equal(s.comandaDaEquipe(linha).recebendo.por, 'Ana');
    /* Retirada do cardápio do cliente */
    const tel = '17966665555';
    const p = await s.criarPedido({ modo: 'retirada', pag: 'pix', itens: [{ id: bebida.id, qtd: 1 }] }, { cliente: { telefone: tel, nome: 'Rui Cliente', enderecos: [] } });
    await s.reservarRecebimento({ pedido: p.num }, ANA);
    let cli2;
    await estado({ query: { v: '', tela: 'cliente' }, usuario: null, cliente: { telefone: tel, nome: 'Rui Cliente', enderecos: [] }, get: () => '', ip: '127.0.0.1' }, { json: (x) => { cli2 = x; } });
    assert.equal(cli2.pedidos.find((x) => x.num === p.num).recebendo, undefined);
    await s.liberarRecebimento({ pedido: p.num }, ANA);
    await s.cancelarPedido(p.num, 'Ana', 'teste');
    await s.liberarRecebimento({ mesa: 10 }, ANA);
  });
});
