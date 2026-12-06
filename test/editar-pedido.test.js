// Editar pedido que ainda está em Novos (Miguel, 02/12): troca os itens com o preço do cardápio,
// confere o troco, guarda quem editou e trava depois do aceite.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');
/* Revisão de 07/12: editarPedido pede quem edita (o Atendente padrão: sem desconto, limite 0 ao reduzir o pedido) */
const ANA_EDITA = { nome: 'Ana', usuario: 'ana', perfil: 'atendente', permissoes: require('../public/compartilhado/js/permissoes.js').padraoDoAtendente(false), teto: null };

test('editar pedido em Novos', { skip: pular }, async (t) => {
  const db = await zerar({ lojaNova: true });
  t.after(() => db.pool.end());
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const { cardapio } = require('../src/loja').obter();
  await abrirGaveta(s, 0);
  const [a, b] = cardapio.produtos.filter((p) => !p.esgotado && !(p.tamanhos || []).length && !p.escolha?.cat);
  const taxa = cardapio.lanchonete.taxaEntrega;
  const entrega = { painel: true, modo: 'entrega', cliente: 'Lucas', telefone: '17992319542', rua: 'Rua 6', numero: '10', bairro: 'Centro', pag: 'dinheiro', troco: 500 };
  const p = await s.criarPedido({ ...entrega, itens: [{ id: a.id, qtd: 1 }] }, { equipe: true });

  await t.test('troca os itens, refaz o total e guarda como estava', async () => {
    const e = await s.editarPedido(p.num, { itens: [{ id: a.id, qtd: 2 }, { id: b.id, qtd: 1 }] }, 'Ana', ANA_EDITA);
    const esperado = Math.round((a.preco * 2 + b.preco + taxa) * 100) / 100;
    assert.equal(e.total, esperado);
    assert.equal(e.status, 'novo');
    assert.equal(e.editadoPor, 'Ana');
    assert.equal(e.edicoes.length, 1);
    assert.equal(e.edicoes[0].total, p.total);
    const { rows: [linha] } = await db.query('SELECT total, dados FROM pedidos WHERE num = $1', [p.num]);
    assert.equal(Number(linha.total), esperado, 'o total da tabela muda junto (faturamento e convênio leem dali)');
    assert.equal(linha.dados.itens.length, 2);
  });

  await t.test('troco menor que o novo total pede para corrigir; trocar para Pix limpa o troco', async () => {
    await assert.rejects(s.editarPedido(p.num, { itens: [{ id: a.id, qtd: 99 }], pag: 'dinheiro', troco: 10 }, 'Ana', ANA_EDITA), /troco/);
    const e = await s.editarPedido(p.num, { itens: [{ id: a.id, qtd: 1 }], pag: 'pix', troco: 50 }, 'Ana', ANA_EDITA);
    assert.equal(e.pag, 'pix');
    assert.equal(e.troco, null);
  });

  await t.test('sem itens não salva', async () => {
    await assert.rejects(s.editarPedido(p.num, { itens: [] }, 'Ana', ANA_EDITA), /pelo menos um item/);
  });

  await t.test('pedido já pago antes não edita (o valor já está no caixa)', async () => {
    const pago = await s.criarPedido({ ...entrega, pag: 'pix', troco: null, itens: [{ id: a.id, qtd: 1 }], pagoAntes: { forma: 'pix', esperado: Math.round((a.preco + taxa) * 100) / 100 } }, { equipe: true, por: 'Ana' });
    assert.ok(pago.pagoAntes);
    await assert.rejects(s.editarPedido(pago.num, { itens: [{ id: a.id, qtd: 2 }] }, 'Ana', ANA_EDITA), /já foi pago/);
    /* Pago pelo botão "Pagamento" do cartão (Qualidade): também não edita */
    const outro = await s.criarPedido({ ...entrega, pag: 'pix', troco: null, itens: [{ id: a.id, qtd: 1 }] }, { equipe: true });
    await s.pagarPedido(outro.num, { forma: 'pix', esperado: outro.total }, 'Ana', 'atendente');
    await assert.rejects(s.editarPedido(outro.num, { itens: [{ id: a.id, qtd: 2 }] }, 'Ana', ANA_EDITA), /já foi pago/);
  });

  await t.test('desconto do pedido (botão "Pagamento"): em % acompanha o novo total; em R$ não pode passar do novo total', async () => {
    const pct = await s.criarPedido({ ...entrega, pag: 'pix', troco: null, itens: [{ id: a.id, qtd: 2 }] }, { equipe: true });
    await s.ajustarPedido(pct.num, { tipo: 'desconto', modo: 'percentual', valor: 10, motivo: 'Cliente fiel' }, 'Dono', 'admin');
    const e = await s.editarPedido(pct.num, { itens: [{ id: a.id, qtd: 1 }] }, 'Ana', ANA_EDITA);
    assert.equal(e.ajustePedido.valor, Math.round(((e.total * 10) / 100) * 100) / 100);
    /* O recálculo entra no histórico do desconto (quem, quando, antes e depois, "Pedido editado") */
    const h = e.ajustePedidoHistorico.at(-1);
    assert.deepEqual([h.por, h.motivo, h.depois.valor, h.antes.valor > h.depois.valor], ['Ana', 'Pedido editado', e.ajustePedido.valor, true]);
    assert.equal(e.ajustePedidoHistorico.length, 2, 'o desconto e a edição');
    const reais = await s.criarPedido({ ...entrega, pag: 'pix', troco: null, itens: [{ id: a.id, qtd: 3 }] }, { equipe: true });
    const grande = Math.round((a.preco * 2 + taxa) * 100) / 100;
    await s.ajustarPedido(reais.num, { tipo: 'desconto', modo: 'valor', valor: grande, motivo: 'Cortesia da casa' }, 'Dono', 'admin');
    await assert.rejects(s.editarPedido(reais.num, { itens: [{ id: a.id, qtd: 1 }] }, 'Ana', ANA_EDITA), /desconto/);
  });

  await t.test('depois de iniciado não edita mais', async () => {
    await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente');
    await assert.rejects(s.editarPedido(p.num, { itens: [{ id: a.id, qtd: 1 }] }, 'Ana', ANA_EDITA), /já foi iniciado/);
  });
});
