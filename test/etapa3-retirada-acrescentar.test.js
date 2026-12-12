// Etapa 3 · Lote 5: retirada pronta paga na hora em várias formas (avancarPedido com pagamentos[]) e
// "acrescentar itens na conta" da mesa pela Frente de caixa (rodada já servida, por: 'caixa', só itens sem cozinha,
// estoque na hora).
process.env.ESTOQUE = '1'; // estoque desligado por padrão desde 06/12/2026: estes testes cobrem a baixa automática
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pagamentosAbertos, pular } = require('./ajuda-banco');
if (!pular) require('./ajuda-servir').servirAntesDeFechar(require('../src/servicos')); // 12/12: a mesa só fecha servida (ajuda-servir.js)
const { prepararFrente, vaiFalhar, contagem, saldo, turnoAntigo, cent, reais } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const ANA = { usuario: 'ana', nome: 'Ana', perfil: 'atendente' };
const LEO = { usuario: 'leo', nome: 'Leo', perfil: 'garcom' };

/* Retirada lançada pelo painel, até ficar pronta */
async function retiradaPronta(s, produto, qtd = 2) {
  const p = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Retirada', itens: [{ id: produto.id, qtd }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente', ANA);
  await s.avancarPedido(p.num, { de: 'preparo' }, 'Ana', 'atendente', ANA);
  return p;
}

test('frente de caixa: retirada pronta em várias formas e acrescentar itens na conta', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const { bebida, agua, lanche, restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  await abrirGaveta(s, 0);
  const pedido = async (num) => s.pedidoDaLinha((await db.query('SELECT * FROM pedidos WHERE num = $1', [num])).rows[0]);

  await t.test('retirada pronta em três formas: um pagamento por forma, pedido com pagamentos[] e pagoCom misto', async () => {
    const p = await retiradaPronta(s, lanche, 3);
    const total = p.total;
    const [d, x, y] = [100, 200, cent(total) - 300];
    const gaveta0 = await saldo(db, 'gaveta');
    const feito = await s.avancarPedido(p.num, { de: 'pronto', esperado: total, pagamentos: [
      { forma: 'dinheiro', valor: reais(d), recebido: 5 }, { forma: 'pix', valor: reais(x) }, { forma: 'credito', valor: reais(y) },
    ] }, 'Ana', 'atendente', ANA);
    assert.equal(feito.status, 'concluido');
    assert.equal(feito.pagoCom, 'misto');
    assert.deepEqual(feito.pagamentos.map((z) => z.forma), ['dinheiro', 'pix', 'credito']);
    assert.equal(feito.recebido, 5);
    assert.equal(feito.trocoDado, 4);
    assert.equal(await saldo(db, 'gaveta'), gaveta0 + d);
    const movs = (await pagamentosAbertos(db)).filter((m) => m.pedido === p.num);
    assert.equal(movs.length, 3);
    assert.ok(movs.every((m) => m.tipo === 'balcao' && !m.frente), 'pagamento de retirada (não é venda da frente)');
    assert.equal(reais(movs.reduce((z, m) => z + cent(m.valor), 0)), total);
    assert.deepEqual((await pedido(p.num)).pagamentos.map((z) => z.id), movs.map((m) => m.id));
    /* Corrigir uma das partes remonta o pedido (o mesmo caminho da venda da frente) */
    await s.corrigirMovimento(feito.pagamentos[1].id, { forma: 'debito' }, { motivo: 'Foi no débito' }, 'Ana', 'atendente');
    assert.deepEqual((await pedido(p.num)).pagamentos.map((z) => z.forma), ['dinheiro', 'debito', 'credito']);
  });

  await t.test('soma errada, convênio e pedido já pago: recusa e nada é gravado', async () => {
    const p = await retiradaPronta(s, lanche, 1);
    const antes = await contagem(db);
    await vaiFalhar(() => s.avancarPedido(p.num, { de: 'pronto', pagamentos: [{ forma: 'pix', valor: reais(cent(p.total) - 1) }, { forma: 'credito', valor: 0.02 }] }, 'Ana', 'atendente', ANA), 400, /somam/);
    await vaiFalhar(() => s.avancarPedido(p.num, { de: 'pronto', pagamentos: [{ forma: 'convenio', valor: p.total }] }, 'Ana', 'atendente', ANA), 400, /inválida/);
    assert.deepEqual(await contagem(db), antes);
    assert.equal((await pedido(p.num)).status, 'pronto', 'o pedido continua pronto');
    /* Pago antes pelo botão "Pagamento": a retirada não cobra de novo, nem em várias formas */
    await s.pagarPedido(p.num, { forma: 'pix', esperado: p.total }, 'Ana', 'atendente', ANA);
    await vaiFalhar(() => s.avancarPedido(p.num, { de: 'pronto', pagamentos: [{ forma: 'pix', valor: p.total }] }, 'Ana', 'atendente', ANA), 409, /já foi pago/);
    await s.avancarPedido(p.num, { de: 'pronto' }, 'Ana', 'atendente', ANA);
  });

  await t.test('desconto do administrador na retirada em várias formas (fica no primeiro pagamento)', async () => {
    const p = await retiradaPronta(s, lanche, 2);
    const cobrado = reais(cent(p.total) - 200);
    await vaiFalhar(() => s.avancarPedido(p.num, { de: 'pronto', ajuste: { cobrado, motivo: 'Cliente da casa' }, pagamentos: [{ forma: 'pix', valor: cobrado }] }, 'Ana', 'atendente', ANA), 403);
    const feito = await s.avancarPedido(p.num, { de: 'pronto', esperado: p.total, ajuste: { cobrado, motivo: 'Cliente da casa' }, pagamentos: [{ forma: 'pix', valor: 1 }, { forma: 'debito', valor: reais(cent(cobrado) - 100) }] }, 'Dono', 'admin');
    assert.equal(feito.ajusteValor.cobrado, cobrado);
    const movs = (await pagamentosAbertos(db)).filter((m) => m.pedido === p.num);
    assert.equal(movs.filter((m) => m.ajuste).length, 1);
  });

  await t.test('acrescentar itens na conta da mesa: rodada servida, por "caixa", só itens sem cozinha', async () => {
    const c0 = await s.lancarNaComanda(12, [{ id: lanche.id, qtd: 1 }], { por: 'garcom', nome: 'Mesa doze', quem: 'Leo', usuario: LEO });
    await vaiFalhar(() => s.acrescentarNaConta(12, [{ id: lanche.id, qtd: 1 }], 'Ana'), 409, /Lance pelo pedido/);
    await vaiFalhar(() => s.acrescentarNaConta(13, [{ id: agua.id, qtd: 1 }], 'Ana'), 404, /não tem conta aberta/);
    await vaiFalhar(() => s.acrescentarNaConta(12, [], 'Ana'), 400);
    const c = await s.acrescentarNaConta(12, [{ id: agua.id, qtd: 2, extras: ['qualquer'], obs: 'gelada' }, { id: bebida.id, qtd: 1 }], 'Ana');
    const r = c.rodadas.at(-1);
    assert.deepEqual([r.por, r.quem, r.status], ['caixa', 'Ana', 'servido']);
    assert.ok(r.servidoEm);
    assert.deepEqual(r.itens.map((i) => [i.id, i.qtd, i.extras.length, i.obs]), [[agua.id, 2, 0, ''], [bebida.id, 1, 0, '']], 'sem adicionais nem observação');
    assert.equal(c.total, reais(cent(c0.total) + 2 * cent(agua.preco) + cent(bebida.preco)));
    /* Quem estava recebendo com o total antigo é avisado; com o total novo, fecha */
    await s.reservarRecebimento({ mesa: 12 }, ANA);
    await vaiFalhar(() => s.fecharComanda(12, { pagamentos: [{ forma: 'pix', valor: c0.total }], esperado: c0.total }, 'Ana', 'atendente', ANA), 409, /A conta mudou/);
    const fechada = await s.fecharComanda(12, { pagamentos: [{ forma: 'pix', valor: c.total }], esperado: c.total }, 'Ana', 'atendente', ANA);
    assert.equal(fechada.total, c.total);
  });

  await t.test('acrescentar: estoque sai na hora com a baixa automática', async () => {
    const estoque = require('../src/estoque');
    const item = await estoque.criarItem({ nome: `Copo teste ${Date.now()}`, unidade: 'un', tipo: 'revenda', atual: 10 }, 'Dono');
    const cardapio = structuredClone(loja.obter().cardapio);
    cardapio.produtos = cardapio.produtos.map((x) => (x.id === agua.id ? { ...x, ficha: [{ item: item.id, qtd: 1, rotulo: item.nome, mostra: false, tira: false }] } : x));
    await loja.salvarCardapio(cardapio);
    await loja.salvarConfig({ ...loja.obter().config, estoque: { automatico: true } });
    try {
      await s.lancarNaComanda(1, [{ id: lanche.id, qtd: 1 }], { por: 'garcom', nome: 'Mesa catorze', quem: 'Leo', usuario: LEO });
      const c = await s.acrescentarNaConta(1, [{ id: agua.id, qtd: 3 }], 'Ana');
      assert.equal(Number((await db.query('SELECT atual FROM estoque_itens WHERE id = $1', [item.id])).rows[0].atual), 7);
      assert.deepEqual(c.rodadas.at(-1).itens[0].estoque, [[item.id, 1]], 'a rodada guarda o consumo por unidade');
      await s.fecharComanda(1, { pagamentos: [{ forma: 'pix', valor: c.total }] }, 'Ana', 'atendente', ANA);
    } finally {
      await loja.salvarConfig({ ...loja.obter().config, estoque: { automatico: false } });
    }
  });

  await t.test('acrescentar com o caixa de ontem aberto: 409', async () => {
    await s.lancarNaComanda(2, [{ id: lanche.id, qtd: 1 }], { por: 'garcom', nome: 'Mesa quinze', quem: 'Leo', usuario: LEO });
    const { rows: [t0] } = await db.query('SELECT id, dados FROM caixas WHERE aberto');
    await db.query("UPDATE caixas SET dados = dados || '{\"dia\": \"2020-01-01\", \"dias\": [\"2020-01-01\"]}'::jsonb WHERE id = $1", [t0.id]);
    try {
      await vaiFalhar(() => s.acrescentarNaConta(2, [{ id: agua.id, qtd: 1 }], 'Ana'), 409);
    } finally {
      await db.query('UPDATE caixas SET dados = $2 WHERE id = $1', [t0.id, t0.dados]);
    }
    await s.cancelarComanda(2, { motivo: 'teste' }, 'Ana');
  });
});

test('frente de caixa: retirada em várias formas no turno antigo (sem a marca)', { skip: pular }, async () => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const contas = require('../public/compartilhado/js/contas-caixa.js');
  const { lanche, restaurar } = await prepararFrente(db, loja);
  try {
    const turnoId = await turnoAntigo(db);
    await abrirGaveta(s, 0);
    const p = await retiradaPronta(s, lanche, 2);
    await s.avancarPedido(p.num, { de: 'pronto', esperado: p.total, pagamentos: [{ forma: 'pix', valor: lanche.preco }, { forma: 'dinheiro', valor: lanche.preco, recebido: 100 }] }, 'Ana', 'atendente', ANA);
    const { rows: [t] } = await db.query('SELECT dados FROM caixas WHERE id = $1', [turnoId]);
    const json = t.dados.movimentos.filter((m) => m.pedido === p.num);
    assert.equal(json.length, 2);
    assert.equal(contas.resumo(t.dados).vendas, p.total);
    const novo = (await require('../src/caixa/pagamentos').doTurno(db, turnoId)).filter((m) => m.pedido === p.num);
    assert.deepEqual(novo.map((m) => [m.id, m.forma, m.valor]), json.map((m) => [m.id, m.forma, m.valor]));
  } finally {
    await restaurar();
  }
});
