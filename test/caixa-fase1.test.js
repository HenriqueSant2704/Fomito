// Critérios de aceite do caixa novo (plano do Lucas, seção 11) que valem na fase 1.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, ADMIN, ATENDENTE, pular } = require('./ajuda-banco');
const { periodo, dia } = require('../src/caixa/dinheiro');

test('datas no fuso da loja (critério 7): 23:30 do último dia do mês ainda é o mês', () => {
  const agora = new Date('2026-12-01T02:30:00Z'); // 30/11 23:30 em São Paulo
  assert.equal(dia(agora), '2026-11-30');
  assert.deepEqual(periodo({ periodo: 'mes' }, agora), { de: '2026-11-01', ate: '2026-11-30', nome: 'mes' });
  assert.deepEqual(periodo({ periodo: 'mes_anterior' }, agora), { de: '2026-10-01', ate: '2026-10-31', nome: 'mes_anterior' });
  assert.deepEqual(periodo({ periodo: 'ontem' }, new Date('2026-03-01T12:00:00Z')), { de: '2026-02-28', ate: '2026-02-28', nome: 'ontem' });
  assert.deepEqual(periodo({ periodo: 'mes_anterior' }, new Date('2026-01-15T12:00:00Z')), { de: '2025-12-01', ate: '2025-12-31', nome: 'mes_anterior' });
});

test('caixa novo · fase 1', { skip: pular }, async (t) => {
  const db = await zerar();
  const contas = require('../src/caixa/contas');
  const categorias = require('../src/caixa/categorias');
  const mov = require('../src/caixa/movimentos');
  t.after(() => db.pool.end());

  const lista = await contas.listar(ADMIN);
  const papel = (p) => lista.contas.find((k) => k.papel === p);
  const cats = await categorias.listar();
  const cat = (nome) => cats.find((k) => k.nome === nome).id;
  const saldo = async (id) => (await contas.listar(ADMIN)).contas.find((k) => k.id === id).saldo;
  const somaConfere = async () => assert.deepEqual(await mov.conferir(), [], 'saldo guardado = soma dos movimentos');

  await t.test('os caixas de teste (gaveta, cofre, banco, maquininha) e as categorias do sistema', () => {
    assert.ok(papel('gaveta') && papel('cofre') && papel('banco') && papel('maquininha'));
    assert.equal(papel('gaveta').controlaSessao, true);
    assert.ok(cats.find((k) => k.codigo === 'diferenca' && k.travada));
  });

  const banco = papel('banco');
  await t.test('critério 1: lançar e cancelar atualiza o saldo na hora e saldo = soma', async () => {
    await mov.lancarManual({ caixa: banco.id, direcao: 'entrada', valor: 10000, categoria: cat('Outras receitas'), descricao: 'Aporte' }, ADMIN);
    const gas = await mov.lancarManual({ caixa: banco.id, direcao: 'saida', valor: 2550, categoria: cat('Energia, água e gás'), descricao: 'Gás' }, ADMIN);
    assert.equal(await saldo(banco.id), 7450);
    await mov.cancelar(gas.id, { motivo: 'Lançado em dobro' }, ADMIN);
    assert.equal(await saldo(banco.id), 10000);
    await somaConfere();
  });

  await t.test('critério 8: saída que deixaria negativo é recusada', async () => {
    await assert.rejects(mov.lancarManual({ caixa: banco.id, direcao: 'saida', valor: 10001, categoria: cat('Aluguel') }, ADMIN), /saldo suficiente/);
    assert.equal(await saldo(banco.id), 10000);
  });

  await t.test('critério 9 (mudou a pedido do Miguel, 11/12): caixa fechado recebe lançamento manual, fora de sessão', async () => {
    const g = papel('gaveta');
    const antes = await saldo(g.id);
    const m = await mov.lancarManual({ caixa: g.id, direcao: 'entrada', valor: 100, categoria: cat('Outras receitas') }, ADMIN);
    assert.equal(m.sessao, null);
    assert.equal(m.data, require('../src/caixa/dinheiro').hojeDaLoja());
    assert.deepEqual(m.detalhes, { caixaFechado: true });
    assert.equal(await saldo(g.id), antes + 100);
    /* O atendente (a gaveta é dele) também lança e cancela o que é de hoje fora de sessão */
    const a = await mov.lancarManual({ caixa: g.id, direcao: 'saida', valor: 50, categoria: cat('Marketing') }, ATENDENTE);
    assert.equal(a.sessao, null);
    await mov.cancelar(a.id, { motivo: 'Teste do atendente' }, ATENDENTE);
    await assert.rejects(mov.lancarManual({ caixa: g.id, direcao: 'entrada', valor: 100, categoria: cat('Outras receitas'), data: '2026-01-02' }, ATENDENTE), /administrador/);
    await mov.cancelar(m.id, { motivo: 'Só o teste' }, ADMIN);
    assert.equal(await saldo(g.id), antes);
    await somaConfere();
  });

  await t.test('critério 10: nada é apagado, cancelar pede motivo e fica na auditoria', async () => {
    const m = await mov.lancarManual({ caixa: banco.id, direcao: 'saida', valor: 500, categoria: cat('Marketing') }, ADMIN);
    await assert.rejects(mov.cancelar(m.id, { motivo: '' }, ADMIN), /motivo/);
    await mov.cancelar(m.id, { motivo: 'Errei o caixa' }, ADMIN);
    const d = await mov.detalhe(m.id, ADMIN);
    assert.equal(d.status, 'cancelado');
    assert.equal(d.cancelado.motivo, 'Errei o caixa');
    assert.deepEqual(d.historico.map((h) => h.acao), ['lancar', 'cancelar']);
    const ext = await mov.listar({ caixas: String(banco.id), periodo: 'hoje' }, ADMIN);
    assert.ok(!ext.itens.some((x) => x.id === m.id), 'cancelado não aparece sem "mostrar cancelados"');
    const comCanc = await mov.listar({ caixas: String(banco.id), periodo: 'hoje', cancelados: '1' }, ADMIN);
    assert.ok(comCanc.itens.some((x) => x.id === m.id && x.status === 'cancelado'));
    assert.equal(comCanc.totais.saidas, ext.totais.saidas, 'cancelado não entra nos totais');
  });

  await t.test('critério 11: clique duplo com a mesma chave gera um movimento só', async () => {
    const corpo = { caixa: banco.id, direcao: 'entrada', valor: 333, categoria: cat('Outras receitas'), chave: 'janela-123' };
    const [a, b] = await Promise.all([mov.lancarManual(corpo, ADMIN), mov.lancarManual(corpo, ADMIN)]);
    assert.equal(a.id, b.id);
    const { rows } = await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE chave = 'janela-123'");
    assert.equal(rows[0].n, 1);
    assert.equal(await saldo(banco.id), 10333);
  });

  await t.test('critério 12 (extrato): saldo inicial + entradas − saídas = saldo final', async () => {
    const ext = await mov.listar({ caixas: String(banco.id), periodo: 'hoje' }, ADMIN);
    assert.equal(ext.saldoInicial + ext.totais.entradas - ext.totais.saidas, ext.saldoFinal);
    assert.equal(ext.itens[0].saldoDepois, ext.saldoFinal);
    const todos = await mov.listar({ periodo: 'mes' }, ADMIN);
    assert.equal(todos.saldoInicial + todos.totais.resultado, todos.saldoFinal);
    const filtrado = await mov.listar({ caixas: String(banco.id), direcao: 'saida' }, ADMIN);
    assert.equal(filtrado.saldoFinal, null, 'com filtro que quebra a sequência, sem saldo');
  });

  await t.test('cadastro: saldo inicial vira movimento e só muda enquanto não há outro', async () => {
    const cofre = papel('cofre');
    await contas.salvar(cofre.id, { nome: 'Cofre', tipo: 'dinheiro_fisico', saldoInicial: 50000 }, 'Dono');
    assert.equal(await saldo(cofre.id), 50000);
    await contas.salvar(cofre.id, { nome: 'Cofre', tipo: 'dinheiro_fisico', saldoInicial: 40000 }, 'Dono');
    assert.equal(await saldo(cofre.id), 40000);
    await mov.lancarManual({ caixa: cofre.id, direcao: 'saida', valor: 1000, categoria: cat('Combustível') }, ADMIN);
    await assert.rejects(contas.salvar(cofre.id, { nome: 'Cofre', tipo: 'dinheiro_fisico', saldoInicial: 1 }, 'Dono'), /não se altera/);
    await assert.rejects(contas.salvar(cofre.id, { nome: 'Cofre', tipo: 'dinheiro_fisico', ativo: false }, 'Dono'), /ainda tem saldo/);
    await assert.rejects(contas.salvar(null, { nome: 'cofre', tipo: 'outro' }, 'Dono'), /mesmo nome|esse nome/);
    await somaConfere();
  });

  await t.test('atendente: só os caixas marcados para ele', async () => {
    const vistos = (await contas.listar(ATENDENTE)).contas.map((k) => k.papel);
    assert.deepEqual(vistos, ['gaveta']);
    await assert.rejects(mov.lancarManual({ caixa: banco.id, direcao: 'entrada', valor: 100, categoria: cat('Outras receitas') }, ATENDENTE), /acesso/);
    await assert.rejects(mov.listar({ caixas: String(banco.id) }, ATENDENTE), /acesso/);
  });

  await t.test('categoria: do sistema não se escolhe, direção tem que bater', async () => {
    await assert.rejects(mov.lancarManual({ caixa: banco.id, direcao: 'entrada', valor: 100, categoria: cats.find((k) => k.codigo === 'diferenca').id }, ADMIN), /só do sistema/);
    await assert.rejects(mov.lancarManual({ caixa: banco.id, direcao: 'entrada', valor: 100, categoria: cat('Aluguel') }, ADMIN), /de saída/);
  });
});
