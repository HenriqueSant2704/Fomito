// Junção com a main (d29f3b4): pedido pago antes no TURNO ANTIGO (sem a marca da fase C, como o turno que estiver aberto
// na publicação) e as travas do caminho único do "pago antes". Veio da revisão independente da junção (05/12).
// O cancelamento de pedido pago num caixa já fechado está em cancelar-pago-outro-dia.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');
/* Revisão de 07/12: editarPedido pede quem edita (o Atendente padrão: sem desconto, limite 0 ao reduzir o pedido) */
const ANA_EDITA = { nome: 'Ana', usuario: 'ana', perfil: 'atendente', permissoes: require('../public/compartilhado/js/permissoes.js').padraoDoAtendente(false), teto: null };

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

/* Turno "à moda antiga": já existe, sem dados.contabilidade, e a gaveta abre dentro dele */
async function turnoAntigo(db) {
  const dia = require('../src/turno').diaDaLoja();
  const { rows: [t] } = await db.query('INSERT INTO caixas (dados) VALUES ($1) RETURNING id',
    [{ abertoEm: Date.now(), por: 'Ana', fundo: 0, motoboys: {}, garcons: {}, movimentos: [], dia, dias: [dia] }]);
  return t.id;
}

test('junção: pago antes no turno antigo e travas do caminho único', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const loja = require('../src/loja');
  const s = require('../src/servicos');
  const contas = require('../public/compartilhado/js/contas-caixa.js');
  const cardapio = loja.obter().cardapio;
  const produto = cardapio.produtos.find((p) => !p.esgotado && !(p.tamanhos || []).length && !p.escolha);
  const itens = [{ id: produto.id, qtd: 1 }];
  const total = Math.round((produto.preco + cardapio.lanchonete.taxaEntrega) * 100) / 100;
  const entregaTel = { modo: 'entrega', painel: true, itens, cliente: 'Maria', telefone: '17999990000', rua: 'Rua A', numero: '10', bairro: 'Centro', pag: 'dinheiro' };
  const ativos = async (num) => (await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE pedido = $1 AND status = 'ativo'", [num])).rows[0].n;
  const turnoAberto = async () => (await db.query('SELECT id, dados FROM caixas WHERE aberto')).rows[0];

  await turnoAntigo(db);
  await abrirGaveta(s, 0);
  assert.equal((await turnoAberto()).dados.contabilidade, undefined, 'turno antigo');

  await t.test('pago antes → cancelar estorna no JSON e no caixa novo', async () => {
    const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'dinheiro', recebido: 100 } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    const m = (await turnoAberto()).dados.movimentos.find((x) => x.pedido === p.num);
    assert.ok(m?.antecipado, 'o JSON tem o pagamento antecipado');
    assert.equal(m.id, p.pagamentoMov);
    assert.ok(await ativos(p.num) > 0);
    await s.cancelarPedido(p.num, 'Ana', 'desistiu');
    const depois = await turnoAberto();
    assert.ok(depois.dados.movimentos.find((x) => x.pedido === p.num).desfeita?.estorno, 'o JSON marca o estorno');
    assert.equal(await ativos(p.num), 0, 'o caixa novo estornou');
    assert.equal(contas.resumo(depois.dados).vendas, 0);
  });

  await t.test('pedido "de produção" (só pagoAntes, sem pagamentoMov) cancela pelo JSON do turno', async () => {
    const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'pix', esperado: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    await db.query("UPDATE pedidos SET dados = dados - 'pagamentoMov' - 'pagoAntecipado' - 'pagoEm' - 'pagoPor' WHERE num = $1", [p.num]);
    const c = await s.cancelarPedido(p.num, 'Ana', 'desistiu');
    assert.equal(c.pagoAntes.saiuDoCaixa, true);
    assert.equal(c.estorno.devolucao, undefined, 'estorno do próprio lançamento, não devolução de outro dia');
    assert.equal(await ativos(p.num), 0);
  });

  await t.test('entrega paga antes não cai na bolsa do motoboy', async () => {
    const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'dinheiro', recebido: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente');
    await s.avancarPedido(p.num, { de: 'preparo' }, 'Ana', 'atendente');
    await s.sairParaEntrega([p.num], 'Leo');
    await s.concluirEntrega(p.num, {}, 'Leo', 'motoboy');
    const r = contas.resumo((await turnoAberto()).dados);
    assert.equal(r.bolsas.Leo?.dinheiro || 0, 0);
    assert.equal(r.gaveta.dinheiro, total);
  });

  await t.test('dois pagamentos ao mesmo tempo: só um entra', async () => {
    const p = await s.criarPedido({ ...entregaTel }, { equipe: true, por: 'Ana' });
    const r = await Promise.allSettled([
      s.pagarPedido(p.num, { forma: 'pix', esperado: p.total }, 'Ana', 'atendente'),
      s.pagarPedido(p.num, { forma: 'pix', esperado: p.total }, 'Bia', 'atendente'),
    ]);
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal((await turnoAberto()).dados.movimentos.filter((x) => x.pedido === p.num).length, 1);
  });

  await t.test('"Já foi pago" no Lançar pedido: o atendente não consegue "outro valor" pelo corpo', async () => {
    const burla = { ...entregaTel, pagoAntes: { forma: 'pix', esperado: total, ajuste: { cobrado: 1, motivo: 'burla' } } };
    await assert.rejects(() => s.criarPedido(burla, { equipe: true, por: 'Ana', perfil: 'atendente' }), (e) => e.status === 403);
    await assert.rejects(() => s.criarPedido(burla, { equipe: true, por: 'Ana' }), (e) => e.status === 403, 'sem perfil também recusa');
  });

  await t.test('pedido pago: desconto e edição recusados', async () => {
    const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'pix', esperado: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    await assert.rejects(() => s.ajustarPedido(p.num, { tipo: 'desconto', modo: 'valor', valor: 1, motivo: 'xxx' }, 'Dono', 'admin'), (e) => e.status === 409);
    await assert.rejects(() => s.editarPedido(p.num, { itens: [{ id: produto.id, qtd: 3 }] }, 'Ana', ANA_EDITA), (e) => e.status === 409);
  });
});
