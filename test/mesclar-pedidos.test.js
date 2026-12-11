// Mesclar pedidos (Miguel, 11/12): o cliente esqueceu a Coca e fez outro pedido; a loja junta os dois num só.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');
const ANA = { nome: 'Ana', usuario: 'ana', perfil: 'atendente', permissoes: require('../public/compartilhado/js/permissoes.js').padraoDoAtendente(false), teto: null };
const r2 = (v) => Math.round(v * 100) / 100;

test('mesclar dois pedidos do mesmo cliente', { skip: pular }, async (t) => {
  const db = await zerar({ lojaNova: true });
  t.after(() => db.pool.end());
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const { cardapio } = require('../src/loja').obter();
  await abrirGaveta(s, 0);
  const [a, b] = cardapio.produtos.filter((p) => !p.esgotado && !(p.tamanhos || []).length && !p.escolha?.cat);
  const taxa = cardapio.lanchonete.taxaEntrega;
  const tel = '17992319542';
  const entrega = { painel: true, modo: 'entrega', cliente: 'Lucas', telefone: tel, rua: 'Rua 6', numero: '10', bairro: 'Centro', pag: 'dinheiro' };
  const retirada = { painel: true, modo: 'retirada', cliente: 'Lucas', telefone: tel, pag: 'pix' };
  const novo = (corpo) => s.criarPedido(corpo, { equipe: true });

  await t.test('dois em Novos: soma os itens, a taxa entra uma vez e o segundo sai do quadro', async () => {
    const p1 = await novo({ ...entrega, troco: 100, itens: [{ id: a.id, qtd: 1 }] });
    const p2 = await novo({ ...entrega, troco: 50, itens: [{ id: b.id, qtd: 2 }] });
    const m = await s.mesclarPedidos(p2.num, { com: p1.num }, 'Ana', ANA); // clicou no segundo: fica o mais antigo
    assert.equal(m.num, p1.num);
    assert.equal(m.mesclou, p2.num);
    assert.equal(m.status, 'novo');
    assert.equal(m.total, r2(a.preco + b.preco * 2 + taxa));
    assert.equal(m.itens.length, 2);
    assert.equal(m.troco, 150, 'troco sugerido: a soma dos dois');
    assert.equal(m.juntados[0].num, p2.num);
    const { rows: [l1] } = await db.query('SELECT total, status FROM pedidos WHERE num = $1', [p1.num]);
    assert.equal(Number(l1.total), m.total, 'a coluna total também muda');
    const { rows: [l2] } = await db.query('SELECT status, dados FROM pedidos WHERE num = $1', [p2.num]);
    assert.equal(l2.status, 'cancelado');
    assert.equal(l2.dados.juntadoNo.num, p1.num);
    assert.match(l2.dados.motivoCancelamento, new RegExp(`#${p1.num}`));
    /* Não conta como cancelamento nos relatórios */
    const vendas = require('../src/caixa/vendas');
    const hoje = new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
    const c = await vendas.cancelados(db, { de: hoje, ate: hoje });
    assert.ok(!c.lista.some((x) => x.num === p2.num));
    /* O que saiu não mescla de novo */
    await assert.rejects(s.mesclarPedidos(p1.num, { com: p2.num }, 'Ana', ANA), /cancelado/);
  });

  await t.test('troco menor que o novo total é recusado; trocar para Pix limpa o troco', async () => {
    const p1 = await novo({ ...entrega, itens: [{ id: a.id, qtd: 1 }] });
    const p2 = await novo({ ...entrega, itens: [{ id: b.id, qtd: 1 }] });
    await assert.rejects(s.mesclarPedidos(p1.num, { com: p2.num, pag: 'dinheiro', troco: 1 }, 'Ana', ANA), /troco/);
    const m = await s.mesclarPedidos(p1.num, { com: p2.num, pag: 'pix', troco: 100 }, 'Ana', ANA);
    assert.equal(m.pag, 'pix');
    assert.equal(m.troco, null);
  });

  await t.test('retirada + entrega: fica a entrega (taxa uma vez)', async () => {
    const r = await novo({ ...retirada, itens: [{ id: b.id, qtd: 1 }] });
    const e = await novo({ ...entrega, pag: 'pix', itens: [{ id: a.id, qtd: 1 }] });
    const m = await s.mesclarPedidos(r.num, { com: e.num }, 'Ana', ANA);
    assert.equal(m.num, e.num);
    assert.equal(m.modo, 'entrega');
    assert.equal(m.total, r2(a.preco + b.preco + taxa));
  });

  await t.test('um já em preparo e o outro em Novos: o mesclado fica em preparo', async () => {
    const p1 = await novo({ ...entrega, pag: 'pix', itens: [{ id: a.id, qtd: 1 }] });
    await s.avancarPedido(p1.num, { de: 'novo' }, 'Ana', 'atendente');
    const p2 = await novo({ ...entrega, pag: 'pix', itens: [{ id: b.id, qtd: 1 }] });
    const m = await s.mesclarPedidos(p1.num, { com: p2.num }, 'Ana', ANA);
    assert.ok(['preparo', 'pronto'].includes(m.status));
    assert.ok(m.aceitoEm);
  });

  await t.test('recusas: outro celular, pedido pago, com desconto, já saiu', async () => {
    const p1 = await novo({ ...entrega, pag: 'pix', itens: [{ id: a.id, qtd: 1 }] });
    const outro = await novo({ ...entrega, pag: 'pix', telefone: '17991112222', itens: [{ id: a.id, qtd: 1 }] });
    await assert.rejects(s.mesclarPedidos(p1.num, { com: outro.num }, 'Ana', ANA), /clientes diferentes/);
    const pago = await novo({ ...entrega, pag: 'pix', itens: [{ id: a.id, qtd: 1 }] });
    await s.pagarPedido(pago.num, { forma: 'pix', esperado: pago.total }, 'Ana', 'atendente');
    await assert.rejects(s.mesclarPedidos(p1.num, { com: pago.num }, 'Ana', ANA), /já foi pago/);
    const desc = await novo({ ...entrega, pag: 'pix', itens: [{ id: a.id, qtd: 2 }] });
    await s.ajustarPedido(desc.num, { tipo: 'desconto', modo: 'valor', valor: 1, motivo: 'Cliente fiel' }, 'Dono', 'admin');
    await assert.rejects(s.mesclarPedidos(p1.num, { com: desc.num }, 'Ana', ANA), /desconto/);
    await assert.rejects(s.mesclarPedidos(p1.num, { com: p1.num }, 'Ana', ANA), /ele mesmo/);
    await assert.rejects(s.mesclarPedidos(p1.num, { com: 999999 }, 'Ana', ANA), /não encontrado/);
  });

  await t.test('pedido da loja sem celular pode entrar no pedido do cliente', async () => {
    const semTel = await novo({ painel: true, modo: 'local', cliente: '', itens: [{ id: b.id, qtd: 1 }] });
    const doCliente = await novo({ ...retirada, itens: [{ id: a.id, qtd: 1 }] });
    const m = await s.mesclarPedidos(doCliente.num, { com: semTel.num }, 'Ana', ANA);
    assert.equal(m.num, semTel.num, 'os dois são retirada: fica o mais antigo');
    assert.equal(m.cliente, 'Lucas', 'o nome e o celular do cliente passam para o que ficou');
    assert.equal(m.telefone, doCliente.telefone);
    assert.equal(m.pag, 'pix');
  });
});
