// Pedido pago antes (02/12): o cliente paga antes de receber ou retirar (ex.: Pix por telefone).
// O pagamento entra no caixa de quem recebeu, o motoboy e a retirada não cobram de novo,
// e se o pedido for cancelado depois de pago, o pagamento sai do caixa.
// Junção com a main (05/12): o "Já foi pago" do Miguel e o botão "Pagamento" da Qualidade usam o mesmo caminho
// (pagarPedido / criarPedido com pagoAntes). O turno nasce com a contabilidade nova: os pagamentos vêm do caixa novo
// (pagamentosAbertos), "outro valor" só o administrador e o avanço do pedido manda o status que a tela mostrava ("de").
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pagamentosAbertos, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('pedido pago antes da entrega ou da retirada', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const loja = require('../src/loja');
  const s = require('../src/servicos');
  const { resumoCaixa } = require('../src/regras');
  const cardapio = loja.obter().cardapio;
  const produto = cardapio.produtos.find((p) => !p.esgotado && !(p.tamanhos || []).length && !p.escolha);
  const itens = [{ id: produto.id, qtd: 1 }];
  const taxa = cardapio.lanchonete.taxaEntrega;
  const total = Math.round((produto.preco + taxa) * 100) / 100;
  const saldo = async (papel) => Number((await db.query('SELECT saldo FROM caixa_contas WHERE papel = $1', [papel])).rows[0].saldo);
  /* O turno aberto com os pagamentos dele (turno marcado: remontados do caixa novo) */
  const caixaDoDia = async () => ({ ...(await db.query('SELECT dados FROM caixas WHERE aberto')).rows[0].dados, movimentos: await pagamentosAbertos(db) });
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  const entregaTel = { modo: 'entrega', painel: true, itens, cliente: 'Maria', telefone: '17999990000', rua: 'Rua A', numero: '10', bairro: 'Centro', pag: 'dinheiro' };

  await abrirGaveta(s, 0);
  assert.equal((await caixaDoDia()).contabilidade, 'nova', 'o turno do teste é o da contabilidade nova');

  await t.test('Lançar pedido "Já foi pago" (Pix): entra no caixa agora, com a taxa à parte, fora da bolsa do motoboy', async () => {
    const banco = await saldo('banco');
    const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'pix', esperado: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    assert.equal(p.pagoCom, 'pix');
    assert.equal(p.pagoAntes.por, 'Ana');
    assert.equal(p.pagoAntecipado, true, 'os dois nomes do "pago antes" ficam no pedido');
    assert.ok(p.pagamentoMov, 'o pedido guarda o lançamento (para o estorno)');
    assert.equal(await saldo('banco'), banco + Math.round(total * 100));
    const m = (await caixaDoDia()).movimentos.find((x) => x.pedido === p.num);
    assert.equal(m.id, p.pagamentoMov);
    assert.equal(m.antecipado, true, 'o caixa novo guarda que foi pago antes');
    assert.equal(m.tipo, 'entrega');
    assert.equal(m.por, 'Ana');
    const r = resumoCaixa(await caixaDoDia());
    assert.equal(Object.keys(r.bolsas).length, 0, 'não vai para a bolsa de nenhum motoboy');
    assert.equal(r.vendas, total);

    /* A cozinha faz, o motoboy sai e finaliza SEM cobrar: nada entra de novo */
    await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente');
    await s.avancarPedido(p.num, { de: 'preparo' }, 'Ana', 'atendente');
    await s.sairParaEntrega([p.num], 'Leo');
    const feito = await s.concluirEntrega(p.num, {}, 'Leo', 'motoboy');
    assert.equal(feito.status, 'concluido');
    assert.equal(feito.pagoCom, 'pix');
    assert.equal((await caixaDoDia()).movimentos.filter((x) => x.pedido === p.num).length, 1, 'um pagamento só');
    assert.equal(await saldo('banco'), banco + Math.round(total * 100));
    const { rows: [n] } = await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE pedido = $1 AND status = 'ativo'", [p.num]);
    assert.equal(n.n, taxa > 0 ? 2 : 1, 'no caixa novo: o lanche e a taxa, uma vez só');
  });

  await t.test('pedido do cardápio marcado como pago no painel, com outro valor combinado (só o administrador, com motivo)', async () => {
    const p = await s.criarPedido({ ...entregaTel }, { equipe: true, por: 'Ana' });
    const menos2 = Math.round((total - 2) * 100) / 100;
    await vaiFalhar(() => s.pagarPedido(p.num, { forma: 'pix', ajuste: { cobrado: menos2, motivo: 'Cliente só tinha isso' } }, 'Ana', 'atendente'), 403, /não permite dar desconto/);
    await vaiFalhar(() => s.pagarPedido(p.num, { forma: 'pix', ajuste: { cobrado: menos2 } }, 'Dono', 'admin'), 400, /motivo/);
    /* Revisão da Etapa 3: desconto só com o total que a janela mostrava */
    await vaiFalhar(() => s.pagarPedido(p.num, { forma: 'pix', ajuste: { cobrado: menos2, motivo: 'Cliente só tinha isso' } }, 'Dono', 'admin'), 400, /Confira o total antes de dar desconto/);
    const pago = await s.pagarPedido(p.num, { forma: 'pix', esperado: total, ajuste: { cobrado: menos2, motivo: 'Cliente só tinha isso' } }, 'Dono', 'admin');
    assert.equal(pago.ajusteValor.cobrado, menos2);
    assert.ok(pago.pagoAntes && pago.pagoAntecipado);
    await vaiFalhar(() => s.pagarPedido(p.num, { forma: 'pix' }, 'Ana', 'atendente'), 409, /já foi registrado/);
    const m = (await caixaDoDia()).movimentos.find((x) => x.pedido === p.num);
    assert.equal(m.valor, menos2);
    assert.equal(m.ajuste.diferenca, -2);
  });

  await t.test('retirada paga antes no dinheiro: troco calculado e "Confirmar retirada" não cobra de novo', async () => {
    const gaveta = await saldo('gaveta');
    const p = await s.criarPedido({ modo: 'local', painel: true, itens, cliente: 'Zé', pagoAntes: { forma: 'dinheiro', recebido: 50 } }, { equipe: true, por: 'Ana' });
    assert.equal(p.trocoDado, Math.round((50 - produto.preco) * 100) / 100);
    assert.equal(await saldo('gaveta'), gaveta + Math.round(produto.preco * 100));
    await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente');
    await s.avancarPedido(p.num, { de: 'preparo' }, 'Ana', 'atendente');
    const fim = await s.avancarPedido(p.num, { de: 'pronto' }, 'Ana', 'atendente'); // cliente retirou, sem forma
    assert.equal(fim.status, 'concluido');
    assert.equal((await caixaDoDia()).movimentos.filter((x) => x.pedido === p.num).length, 1);
    assert.equal(await saldo('gaveta'), gaveta + Math.round(produto.preco * 100));
  });

  await t.test('corrida: a tela de cobrar estava aberta quando a loja registrou o pagamento → 409, nada entra de novo', async () => {
    const JA = /Este pedido já foi pago\. Não cobre o cliente de novo\./;
    /* Entrega: o motoboy manda a forma e o valor recebido de um pedido que a loja acabou de marcar como pago */
    const e = await s.criarPedido({ ...entregaTel }, { equipe: true, por: 'Ana' });
    await s.avancarPedido(e.num, { de: 'novo' }, 'Ana', 'atendente');
    await s.avancarPedido(e.num, { de: 'preparo' }, 'Ana', 'atendente');
    await s.sairParaEntrega([e.num], 'Leo');
    await s.pagarPedido(e.num, { forma: 'pix', esperado: e.total }, 'Ana', 'atendente');
    await vaiFalhar(() => s.concluirEntrega(e.num, { forma: 'dinheiro', recebido: 50 }, 'Leo', 'motoboy'), 409, JA);
    await vaiFalhar(() => s.concluirEntrega(e.num, { forma: 'pix' }, 'Leo', 'motoboy'), 409, JA);
    const feita = await s.concluirEntrega(e.num, {}, 'Leo', 'motoboy'); // a tela atualiza e ele só confirma
    assert.equal(feita.status, 'concluido');
    assert.equal((await caixaDoDia()).movimentos.filter((x) => x.pedido === e.num).length, 1, 'um pagamento só');
    /* Retirada: "Confirmar retirada" com a janela de pagamento aberta */
    const r = await s.criarPedido({ modo: 'local', painel: true, itens, cliente: 'Bia' }, { equipe: true, por: 'Ana' });
    await s.avancarPedido(r.num, { de: 'novo' }, 'Ana', 'atendente');
    await s.avancarPedido(r.num, { de: 'preparo' }, 'Ana', 'atendente');
    await s.pagarPedido(r.num, { forma: 'dinheiro', recebido: 50 }, 'Ana', 'atendente');
    await vaiFalhar(() => s.avancarPedido(r.num, { de: 'pronto', forma: 'dinheiro', recebido: 50 }, 'Ana', 'atendente'), 409, JA);
    const { rows: [st] } = await db.query('SELECT status FROM pedidos WHERE num = $1', [r.num]);
    assert.equal(st.status, 'pronto', 'recusado: o pedido continua pronto');
    assert.equal((await s.avancarPedido(r.num, { de: 'pronto' }, 'Ana', 'atendente')).status, 'concluido');
    assert.equal((await caixaDoDia()).movimentos.filter((x) => x.pedido === r.num).length, 1);
  });

  await t.test('cancelar um pedido já pago: o pagamento é estornado no caixa novo e o pedido avisa para devolver', async () => {
    const banco = await saldo('banco');
    const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'pix', esperado: total } }, { equipe: true, por: 'Ana' });
    assert.equal(await saldo('banco'), banco + Math.round(total * 100));
    const vendasAntes = resumoCaixa(await caixaDoDia()).vendas;
    const c = await s.cancelarPedido(p.num, 'Ana', 'Cliente desistiu');
    assert.equal(c.pagoAntes.devolver, true);
    assert.equal(c.pagoAntes.saiuDoCaixa, true);
    assert.equal(c.estorno.valor, total);
    assert.equal(await saldo('banco'), banco, 'o Pix saiu do caixa');
    assert.equal(resumoCaixa(await caixaDoDia()).vendas, Math.round((vendasAntes - total) * 100) / 100);
    const m = (await caixaDoDia()).movimentos.find((x) => x.pedido === p.num);
    assert.ok(m.desfeita?.estorno, 'o lançamento fica cancelado como estorno, sem ser apagado');
    const { rows: [ativos] } = await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE pedido = $1 AND status = 'ativo'", [p.num]);
    assert.equal(ativos.n, 0, 'nada do pedido cancelado continua contando no caixa novo');
  });

  await t.test('convênio e pedido cancelado não se pagam antes', async () => {
    const p = await s.criarPedido({ ...entregaTel }, { equipe: true, por: 'Ana' });
    await db.query("UPDATE pedidos SET dados = dados || '{\"pag\":\"convenio\"}' WHERE num = $1", [p.num]);
    await vaiFalhar(() => s.pagarPedido(p.num, { forma: 'pix' }, 'Ana', 'atendente'), 400, /convênio/);
    await s.cancelarPedido(p.num, 'Ana', 'teste');
    await vaiFalhar(() => s.pagarPedido(p.num, { forma: 'pix' }, 'Ana', 'atendente'), 409, /cancelado/);
  });
});
