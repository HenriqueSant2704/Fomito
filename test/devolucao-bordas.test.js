// "Cancelar e devolver hoje": casos de borda da terceira revisão independente da junção (05/12).
// Base: os testes temporários R1–R8 do revisor, com as respostas esperadas depois das correções.
// Como o último caixa só fecha sem pedido em andamento (pendentesDoDia), fecharDia conclui os pedidos pelo banco só para
// fechar o dia e depois os devolve ao status de antes.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, ATENDENTE, ADMIN, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

async function base(lojaNova) {
  const db = await zerar({ lojaNova });
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const cardapio = loja.obter().cardapio;
  const produto = cardapio.produtos.find((p) => !p.esgotado && !(p.tamanhos || []).length && !p.escolha);
  const taxa = cardapio.lanchonete.taxaEntrega;
  const total = Math.round((produto.preco + taxa) * 100) / 100;
  const entregaTel = { modo: 'entrega', painel: true, itens: [{ id: produto.id, qtd: 1 }], cliente: 'Maria', telefone: '17999990000', rua: 'Rua A', numero: '10', bairro: 'Centro', pag: 'dinheiro' };
  const id = async (papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;
  const fecharDia = async (nums, corpo) => {
    const antes = (await db.query('SELECT num, status FROM pedidos WHERE num = ANY($1)', [nums])).rows;
    await db.query("UPDATE pedidos SET status = 'concluido' WHERE num = ANY($1)", [nums]);
    await fecharGaveta(s, corpo, 'Ana');
    for (const x of antes) await db.query('UPDATE pedidos SET status = $2 WHERE num = $1', [x.num, x.status]);
  };
  const devolucoes = async (num) => (await db.query("SELECT * FROM caixa_movimentos WHERE origem = 'estorno' AND pedido = $1", [num])).rows;
  const dados = async (num) => (await db.query('SELECT status, dados FROM pedidos WHERE num = $1', [num])).rows[0];
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  return { db, s, produto, taxa, total, entregaTel, id, fecharDia, devolucoes, dados, vaiFalhar };
}
const cent = (v) => Math.round(v * 100);
/* Tira do pedido o que o caminho da Qualidade grava: fica como um pedido pago em produção (só pagoAntes) */
const comoProducao = (db, num) => db.query("UPDATE pedidos SET dados = dados - 'pagamentoMov' - 'pagoAntecipado' - 'pagoEm' - 'pagoPor' WHERE num = $1", [num]);

test('R1: duas abas cancelando ao mesmo tempo, cada uma com um caixa: uma devolução só', { skip: pular }, async () => {
  const { s, total, entregaTel, id, fecharDia, devolucoes } = await base(false);
  await abrirGaveta(s, 0);
  const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'dinheiro', recebido: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  await fecharDia([p.num], { contado: total });
  await abrirGaveta(s, total + 100, { motivo: 'troco extra' });
  const r = await Promise.allSettled([
    s.cancelarPedido(p.num, 'Dono', 'aba 1', { caixa: await id('gaveta'), usuario: ADMIN }),
    s.cancelarPedido(p.num, 'Dono', 'aba 2', { caixa: await id('cofre'), usuario: ADMIN }),
  ]);
  assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal((await devolucoes(p.num)).length, 1);
});

test('R2: o lançamento do pagamento já foi estornado → recusa (não adivinha pelo valor do pedido)', { skip: pular }, async () => {
  const { db, s, total, entregaTel, fecharDia, devolucoes, dados, vaiFalhar } = await base(false);
  await abrirGaveta(s, 0);
  const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'pix', esperado: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  await fecharDia([p.num], { contado: 0 });
  const { rows } = await db.query("SELECT id, caixa, valor FROM caixa_movimentos WHERE detalhes->>'ref' = $1 AND status = 'ativo'", [p.pagamentoMov]);
  for (const x of rows) {
    await db.query("UPDATE caixa_movimentos SET status = 'cancelado', cancelado = '{\"tipo\":\"estorno\"}' WHERE id = $1", [x.id]);
    await db.query('UPDATE caixa_contas SET saldo = saldo - $2 WHERE id = $1', [x.caixa, x.valor]);
  }
  await abrirGaveta(s, 0);
  await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'pix', esperado: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' }); // Pix no banco por outra venda
  await vaiFalhar(() => s.opcoesDevolucao(p.num, ADMIN), 409, /^O pagamento deste pedido já foi estornado\.$/);
  await vaiFalhar(() => s.cancelarPedido(p.num, 'Dono', 'teste', { usuario: ADMIN }), 409, /já foi estornado/);
  assert.equal((await devolucoes(p.num)).length, 0);
  assert.notEqual((await dados(p.num)).status, 'cancelado');
});

test('pagamento que não se acha com segurança → recusa com orientação', { skip: pular }, async () => {
  const { db, s, total, entregaTel, fecharDia, devolucoes, vaiFalhar } = await base(false);
  await abrirGaveta(s, 0);
  const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'pix', esperado: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  await db.query("UPDATE pedidos SET dados = dados || '{\"pagamentoMov\":\"m0-0\"}' WHERE num = $1", [p.num]); // aponta para um pagamento que não existe
  await fecharDia([p.num], { contado: 0 });
  await abrirGaveta(s, 0);
  await vaiFalhar(() => s.cancelarPedido(p.num, 'Dono', 'teste', { usuario: ADMIN }), 409,
    /^Não foi possível localizar o pagamento deste pedido no caixa\. Peça ao administrador para conferir em Movimentações\.$/);
  assert.equal((await devolucoes(p.num)).length, 0);
});

test('R3: correções que trocam forma, valor e caixa: a devolução lê a última versão', { skip: pular }, async () => {
  const { s, total, entregaTel, fecharDia } = await base(true);
  await abrirGaveta(s, 0);
  const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'pix', esperado: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  const v = Math.round((total - 3) * 100) / 100;
  await s.corrigirMovimento(p.pagamentoMov, { forma: 'dinheiro', valor: v, recebido: 100 }, { motivo: 'era dinheiro' }, 'Dono', 'admin');
  await s.corrigirMovimento(p.pagamentoMov, { forma: 'debito', valor: v }, { motivo: 'era débito afinal' }, 'Dono', 'admin');
  await fecharDia([p.num], { contado: 0, debito: v });
  await abrirGaveta(s, 0);
  const op = await s.opcoesDevolucao(p.num, ADMIN);
  assert.deepEqual([op.valor, op.forma], [v, 'debito']);
});

test('R4: Histórico de fechamentos com cartão líquido igual ao extrato conferido e as devoluções à parte', { skip: pular }, async () => {
  const { db, s, produto, taxa, total, entregaTel, id, fecharDia } = await base(true);
  const caixa1 = await id('gaveta');
  await abrirGaveta(s, 0);
  const ontem = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'credito', esperado: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  await fecharDia([ontem.num], { contado: 0, credito: total, outrosPara: await id('cofre') });
  const segundo = await abrirGaveta(s, 0);
  const hoje = await s.criarPedido({ ...entregaTel, itens: [{ id: produto.id, qtd: 2 }], pagoAntes: { forma: 'credito', esperado: Math.round((produto.preco * 2 + taxa) * 100) / 100 } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  await s.cancelarPedido(ontem.num, 'Dono', 'Cliente desistiu', { caixa: caixa1, usuario: ADMIN });
  const { rows: [sessao] } = await db.query('SELECT id FROM caixa_sessoes WHERE caixa = $1 AND aberta', [caixa1]);
  const t = await require('../src/caixa/sessoes').totais(db, sessao.id);
  await fecharDia([hoje.num], { contado: 0, credito: t.credito / 100, outrosPara: await id('cofre') });
  const { fechamentos } = await require('../src/caixa/revisao').listar({ turno: segundo.turno }, ADMIN);
  const f = fechamentos.find((x) => x.id === sessao.id);
  assert.equal(f.credito, cent(f.cartao.contado.credito), 'a lista mostra o mesmo cartão que foi conferido (sem falta falsa)');
  assert.deepEqual(f.devolucoes, { credito: cent(total), debito: 0, pix: 0 });
});

test('R5: correção de valor em pedido com desconto: ajuste montado do zero, sem "R$ 0,00 a mais", com histórico', { skip: pular }, async () => {
  const { s, total, entregaTel, dados } = await base(false);
  await abrirGaveta(s, 0);
  const p0 = await s.criarPedido({ ...entregaTel }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  await s.ajustarPedido(p0.num, { tipo: 'desconto', modo: 'valor', valor: 2, motivo: 'cliente fiel' }, 'Dono', 'admin');
  const pago = await s.pagarPedido(p0.num, { forma: 'pix', esperado: Math.round((total - 2) * 100) / 100 }, 'Ana', 'atendente');
  const comDesconto = Math.round((total - 2) * 100) / 100;
  /* O desconto não foi dado: cobra o total */
  await s.corrigirMovimento(pago.pagamentoMov, { valor: total }, { motivo: 'desconto não foi dado' }, 'Dono', 'admin');
  let d = (await dados(p0.num)).dados;
  assert.deepEqual([d.ajusteValor.cobrado, d.ajusteValor.diferenca, d.ajusteValor.doPedido], [total, 0, undefined], 'pagou o total, sem diferença a mostrar');
  assert.equal(d.ajusteValorHistorico.length, 1);
  assert.deepEqual([d.ajusteValorHistorico[0].antes.motivo, d.ajusteValorHistorico[0].antes.por, d.ajusteValorHistorico[0].antes.doPedido], ['cliente fiel', 'Dono', true], 'o desconto original fica no histórico');
  /* Volta ao valor com desconto: vale o desconto do pedido de novo */
  await s.corrigirMovimento(pago.pagamentoMov, { valor: comDesconto }, { motivo: 'o desconto valeu' }, 'Dono', 'admin');
  d = (await dados(p0.num)).dados;
  assert.deepEqual([d.ajusteValor.cobrado, d.ajusteValor.doPedido, d.ajusteValor.motivo], [comDesconto, true, 'cliente fiel']);
  assert.equal(d.ajusteValorHistorico.length, 2);
  /* Outro valor: montado do zero (nada do desconto anterior espalhado) */
  await s.corrigirMovimento(pago.pagamentoMov, { valor: total - 5 }, { motivo: 'combinado com o cliente' }, 'Dono', 'admin');
  d = (await dados(p0.num)).dados;
  assert.equal(d.ajusteValor.doPedido, undefined);
  assert.match(d.ajusteValor.motivo, /^Pagamento corrigido no caixa: combinado com o cliente/);
  /* Pedido sem desconto corrigido para o próprio valor: nenhum ajuste */
  const p1 = await s.criarPedido({ ...entregaTel }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  const pg1 = await s.pagarPedido(p1.num, { forma: 'pix', esperado: total }, 'Ana', 'atendente');
  await s.corrigirMovimento(pg1.pagamentoMov, { valor: total - 1 }, { motivo: 'errado' }, 'Dono', 'admin');
  await s.corrigirMovimento(pg1.pagamentoMov, { valor: total }, { motivo: 'certo' }, 'Dono', 'admin');
  assert.equal((await dados(p1.num)).dados.ajusteValor, null);
});

test('R6: validações do caixa escolhido', { skip: pular }, async () => {
  const { db, s, total, entregaTel, id, fecharDia, devolucoes, vaiFalhar } = await base(false);
  await db.query("UPDATE caixa_contas SET atendente = (papel = 'gaveta')");
  await abrirGaveta(s, 0);
  const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'dinheiro', recebido: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  await fecharDia([p.num], { contado: total });
  await abrirGaveta(s, total);
  const tenta = (caixa, usuario = ADMIN) => s.cancelarPedido(p.num, 'Dono', 'teste', { caixa, usuario });
  const { rows: [inat] } = await db.query("INSERT INTO caixa_contas (nome, tipo, ativo, recebe, saldo) VALUES ('Velho', 'dinheiro_fisico', false, '{dinheiro}', 0) RETURNING id");
  await vaiFalhar(() => tenta(inat.id), 409, /desativado/);
  await vaiFalhar(async () => tenta(await id('maquininha')), 400, /não guarda dinheiro/);
  await vaiFalhar(() => tenta(99999), 404);
  await vaiFalhar(() => tenta('abc'), 400, /^Caixa inválido\.$/);
  await vaiFalhar(() => tenta(-3), 400, /^Caixa inválido\.$/);
  await vaiFalhar(async () => tenta(await id('cofre'), ATENDENTE), 403);
  assert.equal((await devolucoes(p.num)).length, 0);
});

test('R7: pedido de produção (só pagoAntes) pago num turno que fechou: devolve hoje o valor do caixa', { skip: pular }, async () => {
  const { db, s, total, entregaTel, fecharDia, devolucoes } = await base(false);
  await abrirGaveta(s, 0);
  const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'pix', esperado: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  await comoProducao(db, p.num);
  await fecharDia([p.num], { contado: 0 });
  await abrirGaveta(s, 0);
  const op = await s.opcoesDevolucao(p.num, ADMIN);
  assert.deepEqual([op.precisa, op.valor, op.forma], [true, total, 'pix']);
  await s.cancelarPedido(p.num, 'Dono', 'teste', { usuario: ADMIN });
  assert.deepEqual((await devolucoes(p.num)).map((d) => [d.forma, Number(d.valor)]), [['pix', cent(total)]]);
});

test('R8: pedido de produção (só pagoAntes) pago no MESMO turno marcado: estorna o próprio lançamento', { skip: pular }, async () => {
  const { db, s, total, entregaTel, devolucoes } = await base(false);
  await abrirGaveta(s, 0);
  const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'pix', esperado: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  await comoProducao(db, p.num);
  assert.equal((await s.opcoesDevolucao(p.num, ADMIN)).precisa, false, 'não pede caixa: é do turno aberto');
  const c = await s.cancelarPedido(p.num, 'Dono', 'teste', { usuario: ADMIN });
  assert.equal(c.estorno.devolucao, undefined);
  const { rows: [v] } = await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE pedido = $1 AND origem = 'venda' AND status = 'ativo'", [p.num]);
  assert.equal(v.n, 0, 'o lançamento da venda foi estornado');
  assert.equal((await devolucoes(p.num)).length, 0, 'sem saída de devolução');
});

test('a saída de devolução não se cancela em Movimentações; o padrão trocado vem explicado', { skip: pular }, async () => {
  const { s, total, entregaTel, id, fecharDia, devolucoes, vaiFalhar } = await base(false);
  await abrirGaveta(s, 0);
  const p = await s.criarPedido({ ...entregaTel, pagoAntes: { forma: 'dinheiro', recebido: total } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  await fecharDia([p.num], { contado: total, levar: { destino: await id('cofre'), valor: total } });
  await abrirGaveta(s, 0);
  /* A gaveta está vazia: vem marcado o Cofre, com a explicação */
  const op = await s.opcoesDevolucao(p.num, ADMIN);
  assert.equal(op.padrao, await id('cofre'));
  assert.deepEqual([op.trocado.de, op.trocado.para, op.trocado.saldo], ['Gaveta do balcão', 'Cofre', 0]);
  await s.cancelarPedido(p.num, 'Dono', 'Cliente desistiu', { usuario: ADMIN });
  const [d] = await devolucoes(p.num);
  await vaiFalhar(() => require('../src/caixa/movimentos').cancelar(Number(d.id), { motivo: 'engano' }, ADMIN), 409,
    new RegExp(`^Esta devolução faz parte do cancelamento do pedido #${p.num} e não pode ser cancelada aqui\\.$`));
});
