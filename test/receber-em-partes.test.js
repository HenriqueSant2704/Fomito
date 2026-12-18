// Receber em partes (Miguel, 17/12): o cliente paga a mesma conta em mais de uma forma, ex.: R$ 17 no Pix e o resto em dinheiro.
//   • Retirada ("Cliente retirou", painel): avancarPedido com pagamentos[] (o mesmo envio da Frente de caixa).
//   • Entrega (motoboy, "Finalizar entrega"): concluirEntrega com pagamentos[]. Um lançamento por forma; a taxa de entrega é
//     repartida entre as partes (taxaParte), para a linha "Taxa de entrega" somar a taxa do pedido uma vez só.
//   • Movimentações: o detalhe de cada parte traz emPartes (todas as partes, total, cliente) e a lista marca partesQtd.
//   • Uma forma só continua igual (sem emPartes, sem partesQtd).
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pagamentosAbertos, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('receber em partes (retirada e entrega) e o detalhe da movimentação', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const mov = require('../src/caixa/movimentos');
  const { resumoCaixa } = require('../src/regras');
  const cardapio = loja.obter().cardapio;
  const produto = cardapio.produtos.find((p) => !p.esgotado && !(p.tamanhos || []).length && !p.escolha);
  const taxa = cardapio.lanchonete.taxaEntrega;
  assert.ok(taxa > 0, 'a loja de teste cobra taxa de entrega');
  const arred = (n) => Math.round(n * 100) / 100;
  const ADMIN = { nome: 'Dono', usuario: 'dono', perfil: 'admin' };
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  const linhas = async (num) => (await db.query(`SELECT m.id, m.valor, m.forma, m.descricao, m.detalhes, m.status, k.papel FROM caixa_movimentos m JOIN caixa_contas k ON k.id = m.caixa
    WHERE m.pedido = $1 AND m.origem = 'venda' ORDER BY m.id`, [num])).rows;
  const saldo = async (papel) => Number((await db.query('SELECT saldo FROM caixa_contas WHERE papel = $1', [papel])).rows[0].saldo);
  const caixaDoDia = async () => ({ ...(await db.query('SELECT dados FROM caixas WHERE aberto')).rows[0].dados, movimentos: await pagamentosAbertos(db) });

  await abrirGaveta(s, 0);
  const qtd = 4; // um pedido de valor "quebrado", para as partes não serem redondas
  const itens = [{ id: produto.id, qtd }];
  const lanche = arred(produto.preco * qtd);

  await t.test('retirada: Pix + dinheiro com troco, um lançamento por forma, pedido "misto"', async () => {
    const p = await s.criarPedido({ modo: 'local', painel: true, itens, cliente: 'Balcão · João', telefone: '17999990001' }, { equipe: true, por: 'Ana' });
    await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente');
    await s.avancarPedido(p.num, { de: 'preparo' }, 'Ana', 'atendente');
    const pix = 17;
    const resto = arred(lanche - pix);
    /* As partes precisam somar o valor */
    await vaiFalhar(() => s.avancarPedido(p.num, { de: 'pronto', esperado: lanche, pagamentos: [{ forma: 'pix', valor: pix }, { forma: 'dinheiro', valor: resto - 1, recebido: 100 }] }, 'Ana', 'atendente'), 400, /somam/);
    const banco = await saldo('banco');
    const gaveta = await saldo('gaveta');
    const r = await s.avancarPedido(p.num, { de: 'pronto', esperado: lanche, pagamentos: [{ forma: 'pix', valor: pix }, { forma: 'dinheiro', valor: resto, recebido: 100 }] }, 'Ana', 'atendente');
    assert.equal(r.status, 'concluido');
    assert.equal(r.pagoCom, 'misto');
    assert.equal(r.pagamentos.length, 2);
    assert.equal(r.trocoDado, arred(100 - resto));
    assert.equal(await saldo('banco'), banco + pix * 100);
    assert.equal(await saldo('gaveta'), gaveta + Math.round(resto * 100), 'na gaveta entra o valor (o troco não fica)');
    const ls = await linhas(p.num);
    assert.equal(ls.length, 2);
    assert.deepEqual(ls.map((x) => x.forma).sort(), ['dinheiro', 'pix']);
  });

  let entregaNum;
  await t.test('entrega: motoboy recebe Pix + dinheiro; a taxa de entrega entra uma vez só', async () => {
    const p = await s.criarPedido({ modo: 'entrega', painel: true, itens, cliente: 'Maria', telefone: '17999990002', rua: 'Rua A', numero: '10', bairro: 'Centro', pag: 'dinheiro' }, { equipe: true, por: 'Ana' });
    entregaNum = p.num;
    const total = arred(lanche + taxa);
    await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente');
    await s.avancarPedido(p.num, { de: 'preparo' }, 'Ana', 'atendente');
    await s.sairParaEntrega([p.num], 'Leo');
    /* Parte menor que a taxa primeiro (R$ 1 no Pix): a taxa continua somando o valor certo */
    const pix = 1;
    const resto = arred(total - pix);
    await vaiFalhar(() => s.concluirEntrega(p.num, { pagamentos: [{ forma: 'pix', valor: pix }, { forma: 'dinheiro', valor: resto, recebido: resto - 0.5 }] }, 'Leo', 'motoboy'), 400, /dinheiro/);
    await vaiFalhar(() => s.concluirEntrega(p.num, { pagamentos: [{ forma: 'pix', valor: pix }, { forma: 'dinheiro', valor: resto + 1, recebido: 200 }] }, 'Leo', 'motoboy'), 400, /somam/);
    await vaiFalhar(() => s.concluirEntrega(p.num, { pagamentos: [{ forma: 'pix', valor: pix }] }, 'Outro', 'motoboy'), 403, /está com Leo/);
    const feito = await s.concluirEntrega(p.num, { pagamentos: [{ forma: 'pix', valor: pix }, { forma: 'dinheiro', valor: resto, recebido: 200 }] }, 'Leo', 'motoboy');
    assert.equal(feito.status, 'concluido');
    assert.equal(feito.motoboy, 'Leo');
    assert.equal(feito.pagoCom, 'misto');
    assert.equal(feito.trocoDado, arred(200 - resto));
    assert.deepEqual(feito.pagamentos.map((x) => [x.forma, x.valor]), [['pix', pix], ['dinheiro', resto]]);
    const ls = await linhas(p.num);
    assert.equal(ls.reduce((s2, x) => s2 + Number(x.valor), 0), Math.round(total * 100), 'as linhas somam o total do pedido');
    const taxas = ls.filter((x) => /^Taxa de entrega · /.test(x.descricao));
    assert.equal(taxas.reduce((s2, x) => s2 + Number(x.valor), 0), Math.round(taxa * 100), 'a taxa de entrega soma a taxa do pedido, uma vez só');
    /* Mesmo pedido pago de novo: recusa */
    await vaiFalhar(() => s.concluirEntrega(p.num, { pagamentos: [{ forma: 'pix', valor: total }] }, 'Leo', 'motoboy'), 409, /finalizado/);
    /* O resumo do dia (bolsas e vendas) conta a venda inteira, com o dinheiro na bolsa do Leo */
    const r = resumoCaixa(await caixaDoDia());
    assert.equal(r.bolsas.Leo?.dinheiro ?? r.bolsas.Leo?.recebido - r.bolsas.Leo?.troco, resto, 'o dinheiro fica com o motoboy');
    const doPedido = (await caixaDoDia()).movimentos.filter((x) => x.pedido === p.num);
    assert.equal(doPedido.length, 2);
    assert.ok(doPedido.every((x) => x.tipo === 'entrega' && x.por === 'Leo'));
    /* Visão geral e relatórios: a entrega paga em duas formas conta como UMA venda, com o valor inteiro */
    /* O dia da loja (o do turno aberto), não o do relógio: de manhã, antes de abrir, o turno ainda é o de ontem (18/12) */
    const hoje = require('../src/caixa/ponte').diaDoTurno((await db.query('SELECT dados FROM caixas WHERE aberto')).rows[0]);
    const n = (await require('../src/caixa/vendas').doPeriodo({ de: hoje, ate: hoje })).numeros;
    const venda = n.vendas.filter((v) => v.pedido === p.num);
    assert.equal(venda.length, 1, 'um pedido só');
    assert.equal(venda[0].valor, Math.round(total * 100));
  });

  await t.test('correção de uma parte da entrega mantém a fatia da taxa', async () => {
    const pagos = (await caixaDoDia()).movimentos.filter((x) => x.pedido === entregaNum);
    const din = pagos.find((x) => x.forma === 'dinheiro');
    assert.ok(din.taxaParte != null, 'a parte guarda a fatia da taxa');
    await s.corrigirMovimento(din.id, { forma: 'credito', valor: din.valor }, { motivo: 'Era cartão' }, 'Dono', 'admin', ADMIN);
    const ls = (await linhas(entregaNum)).filter((x) => x.status === 'ativo');
    const taxas = ls.filter((x) => /^Taxa de entrega · /.test(x.descricao));
    assert.equal(taxas.reduce((s2, x) => s2 + Number(x.valor), 0), Math.round(taxa * 100), 'depois da correção a taxa continua uma vez só');
    const { rows: [pl] } = await db.query('SELECT dados FROM pedidos WHERE num = $1', [entregaNum]);
    assert.deepEqual(pl.dados.pagamentos.map((x) => x.forma).sort(), ['credito', 'pix']);
  });

  await t.test('Movimentações: o detalhe mostra as partes, o total e o cliente; a lista marca "em partes"', async () => {
    const ls = (await linhas(entregaNum)).filter((x) => x.status === 'ativo');
    const umaParte = ls.find((x) => x.forma === 'pix');
    const d = await mov.detalhe(umaParte.id, ADMIN);
    assert.ok(d.emPartes, 'a venda veio em partes');
    assert.equal(d.emPartes.partes.length, 2);
    assert.equal(d.emPartes.cliente, 'Maria');
    assert.equal(d.emPartes.pedido, entregaNum);
    assert.equal(d.emPartes.total, ls.reduce((s2, x) => s2 + Number(x.valor), 0));
    assert.equal(d.emPartes.partes.filter((x) => x.esta).length, 1);
    assert.equal(d.emPartes.partes.find((x) => x.esta).forma, 'pix');
    /* A lista do dia marca as vendas em partes */
    const lista = await mov.listar({ periodo: 'hoje' }, ADMIN);
    const daEntrega = lista.itens.filter((x) => x.pedido === entregaNum);
    assert.ok(daEntrega.length >= 2 && daEntrega.every((x) => x.partesQtd === 2));
  });

  await t.test('uma forma só continua igual (sem partes no detalhe)', async () => {
    const p = await s.criarPedido({ modo: 'entrega', painel: true, itens, cliente: 'Zé', telefone: '17999990003', rua: 'Rua B', numero: '2', bairro: 'Centro', pag: 'pix' }, { equipe: true, por: 'Ana' });
    await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente');
    await s.avancarPedido(p.num, { de: 'preparo' }, 'Ana', 'atendente');
    await s.sairParaEntrega([p.num], 'Leo');
    const feito = await s.concluirEntrega(p.num, { forma: 'pix' }, 'Leo', 'motoboy');
    assert.equal(feito.pagoCom, 'pix');
    assert.equal(feito.pagamentos, undefined);
    const ls = await linhas(p.num);
    assert.equal(ls.length, 2, 'lanche e taxa');
    const d = await mov.detalhe(ls[0].id, ADMIN);
    assert.equal(d.emPartes, undefined);
    const lista = await mov.listar({ periodo: 'hoje' }, ADMIN);
    assert.ok(lista.itens.filter((x) => x.pedido === p.num).every((x) => !x.partesQtd));
  });

  await t.test('convênio e pedido já pago não recebem em partes', async () => {
    const p = await s.criarPedido({ modo: 'entrega', painel: true, itens, cliente: 'Bia', telefone: '17999990004', rua: 'Rua C', numero: '3', bairro: 'Centro', pag: 'pix' }, { equipe: true, por: 'Ana' });
    const total = arred(lanche + taxa);
    await s.pagarPedido(p.num, { forma: 'pix', esperado: total }, 'Ana', 'atendente');
    await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente');
    await s.avancarPedido(p.num, { de: 'preparo' }, 'Ana', 'atendente');
    await s.sairParaEntrega([p.num], 'Leo');
    await vaiFalhar(() => s.concluirEntrega(p.num, { pagamentos: [{ forma: 'pix', valor: 1 }, { forma: 'dinheiro', valor: total - 1, recebido: total }] }, 'Leo', 'motoboy'), 409, /já foi pago/);
  });
});
