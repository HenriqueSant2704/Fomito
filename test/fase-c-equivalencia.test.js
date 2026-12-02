// Fase C · teste de referência (P0): um dia completo de operação da loja, com o que o caixa ANTIGO
// (caixas.dados.movimentos e o resumo do dia) produz hoje e a coerência com o caixa novo onde ela já existe.
// É a rede de segurança dos passos seguintes: enquanto os dois caixas são gravados, o que for remontado
// a partir do caixa novo tem que bater com o que está aqui.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const TEL = '11987654321';
const CPF = '52998224725';

/**
 * O dia do roteiro, com os serviços de verdade:
 *   juntar o dia de ontem com o de hoje · entrega em dinheiro com taxa · retirada no Pix
 *   · pagamento antecipado + cancelamento com estorno · mesa dividida em 3 com uma parte no convênio
 *   · redivisão 3→4 · correção de cartão→Pix com troca de caixa · venda rápida com estoque desfeita
 *   · venda rápida no Pix · retirada no convênio · convênio recebido com desconto · fechar o dia.
 * Devolve o turno (antes de fechar), os números dos pedidos e da comanda e os ids dos pagamentos.
 */
async function roteiro(db, s) {
  const turno = require('../src/turno');
  const { somarDias } = require('../src/caixa/dinheiro');
  const estoque = require('../src/estoque');
  const pedido = async (modo, status, dados, total) => (await db.query(
    'INSERT INTO pedidos (modo, status, telefone, dados, total) VALUES ($1, $2, $3, $4, $5) RETURNING num',
    [modo, status, dados.telefone || null, { modo, itens: [], ...dados }, total])).rows[0].num;
  const movimentos = async () => (await db.query('SELECT dados FROM caixas WHERE aberto')).rows[0].dados.movimentos;
  const ultimo = async () => (await movimentos()).slice(-1)[0];
  const ids = {};

  /* O dia abre com a gaveta; ficou "de ontem" e é juntado com o de hoje */
  await abrirGaveta(s, 0, { por: 'Ana' });
  const ontem = somarDias(turno.diaDaLoja(), -1);
  await db.query("UPDATE caixas SET dados = dados || jsonb_build_object('dia', $1::text, 'dias', jsonb_build_array($1::text)) WHERE aberto", [ontem]);
  const juntado = await s.juntarCaixa('Ana');

  /* Entrega em dinheiro com taxa (o motoboy não tem caixa: vai para a gaveta) */
  const A = await pedido('entrega', 'rota', { cliente: 'João', taxa: 5, motoboy: 'Leo', pag: 'dinheiro' }, 35);
  await s.concluirEntrega(A, { forma: 'dinheiro', recebido: 50 }, 'Leo', 'motoboy');
  ids.A = (await ultimo()).id;

  /* Retirada no Pix */
  const B = await pedido('local', 'pronto', { cliente: 'Balcão · Bia', pag: 'pix' }, 22);
  await s.avancarPedido(B, { de: 'pronto', forma: 'pix' }, 'Ana', 'atendente');
  ids.B = (await ultimo()).id;

  /* Pagamento antecipado no crédito, depois o pedido é cancelado: estorno */
  const C = await pedido('entrega', 'preparo', { cliente: 'Rita', taxa: 6, pag: 'credito' }, 40);
  const pagoC = await s.pagarPedido(C, { forma: 'credito' }, 'Ana');
  ids.C = pagoC.pagamentoMov;
  await s.cancelarPedido(C, 'Ana', 'Cliente desistiu');

  /* Mesa dividida em 3, uma parte no convênio; depois a divisão é refeita para 4 */
  await s.definirConvenio(TEL, { ativo: true, cpf: CPF, limite: 0, diaFechamento: 10, empresa: 'Oficina', nome: 'Carlos' }, 'Dono');
  await db.query('INSERT INTO comandas (mesa, dados, total) VALUES (5, $1, 90)', [{ mesa: 5, rodadas: [], abertaPor: 'equipe', abertaEm: Date.now() }]);
  const fechada = await s.fecharComanda(5, { pagamentos: [{ forma: 'dinheiro', valor: 30, recebido: 50 }, { forma: 'pix', valor: 30 }, { forma: 'convenio', valor: 30, telefone: TEL }], pessoas: 3 }, 'Gil', 'garcom');
  const comanda = fechada.numero;
  ids.mesa = (await movimentos()).filter((m) => m.comanda === comanda).map((m) => m.id);
  await s.redividirComanda(comanda, { pessoas: 4, forma: 'pix', motivo: 'Eram quatro pessoas na mesa' }, 'Ana');
  ids.mesaNova = (await ultimo()).id;

  /* Retirada no débito (maquininha) corrigida para Pix: o pagamento troca de caixa (vai para o banco) */
  const D = await pedido('local', 'pronto', { cliente: 'Balcão · Duda', pag: 'debito' }, 18);
  await s.avancarPedido(D, { de: 'pronto', forma: 'debito' }, 'Ana', 'atendente');
  ids.D = (await ultimo()).id;
  await s.corrigirMovimento(ids.D, { forma: 'pix' }, { motivo: 'Cliente pagou no Pix' }, 'Ana', 'atendente');

  /* Venda rápida com estoque, desfeita (o estoque volta); outra no Pix que fica */
  const item = await estoque.criarItem({ nome: `Refri lata ${Date.now()}`, unidade: 'un', tipo: 'revenda', atual: 10, precoVenda: 6 }, 'Dono');
  ids.rapida = (await s.vendaRapida({ descricao: 'Refri lata', valor: 12, forma: 'dinheiro', recebido: 20, itens: [{ item: item.id, qtd: 2 }] }, 'Ana')).id;
  await s.desfazerVendaRapida(ids.rapida, { motivo: 'Lançada por engano' }, 'Ana');
  ids.bala = (await s.vendaRapida({ descricao: 'Bala', valor: 5, forma: 'pix' }, 'Ana')).id;

  /* Retirada paga no convênio */
  const E = await pedido('local', 'pronto', { cliente: 'Carlos', pag: 'convenio', telefone: TEL }, 15);
  await s.avancarPedido(E, { de: 'pronto' }, 'Ana', 'atendente');
  ids.E = (await ultimo()).id;

  /* Convênio recebido com desconto: devia 22,50 (mesa) + 15,00 (retirada); pagou 35,00 e ganhou 2,50 */
  await s.receberConvenio(TEL, { valor: 35, forma: 'dinheiro', recebido: 35, desconto: { motivo: 'Acerto do mês' } }, 'Dono', 'admin');
  ids.convenio = (await ultimo()).id;

  const { rows: [aberto] } = await db.query('SELECT id, dados FROM caixas WHERE aberto');
  return { turno: aberto, juntado, ontem, pedidos: { A, B, C, D, E }, comanda, item: item.id, ids };
}

/** Fecha a gaveta (o último caixa aberto) contando exatamente o que ela deveria ter: o dia da loja termina */
async function fecharODia(db, s) {
  const { rows: [g] } = await db.query("SELECT id FROM caixa_contas WHERE papel = 'gaveta'");
  const esperado = await require('../src/caixa/movimentos').saldoDinheiro(db, g.id);
  return fecharGaveta(s, { contado: esperado / 100 });
}

test('fase C · dia de referência (caixa antigo e caixa novo)', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const mov = require('../src/caixa/movimentos');
  const { resumoCaixa } = require('../src/regras');

  const r = await roteiro(db, s);
  const { ids, pedidos, comanda } = r;
  const dados = r.turno.dados;
  const movs = dados.movimentos;
  const porId = (id) => movs.find((m) => m.id === id);
  const { rows: contas } = await db.query('SELECT id, nome, papel FROM caixa_contas');
  const caixa = (papel) => contas.find((k) => k.papel === papel);
  const fechou = await fecharODia(db, s);

  await t.test('o dia foi juntado com o de hoje', () => {
    assert.equal(r.juntado.dias.length, 2);
    assert.equal(r.juntado.dias[0], r.ontem);
    assert.deepEqual(dados.dias, r.juntado.dias);
  });

  await t.test('caixa antigo: os pagamentos do dia, na ordem, com forma, valor, correções e desfeitos', () => {
    const resumo = movs.map((m) => [m.tipo, m.forma, m.valor, m.correcoes?.length || 0, m.desfeita ? (m.desfeita.estorno ? 'estorno' : 'desfeita') : '']);
    assert.deepEqual(resumo, [
      ['entrega', 'dinheiro', 35, 0, ''],
      ['balcao', 'pix', 22, 0, ''],
      ['entrega', 'credito', 40, 0, 'estorno'],
      ['comanda', 'dinheiro', 22.5, 1, ''],
      ['comanda', 'pix', 22.5, 1, ''],
      ['comanda', 'convenio', 22.5, 1, ''],
      ['comanda', 'pix', 22.5, 1, ''],
      ['balcao', 'pix', 18, 1, ''],
      ['rapida', 'dinheiro', 12, 0, 'desfeita'],
      ['rapida', 'pix', 5, 0, ''],
      ['balcao', 'convenio', 15, 0, ''],
      ['convenio', 'dinheiro', 35, 0, ''],
    ]);
    /* Campos que as telas e o resumo usam */
    const a = porId(ids.A);
    assert.deepEqual([a.recebido, a.troco, a.por, a.pedido, a.caixa, a.caixaNome], [50, 15, 'Leo', pedidos.A, caixa('gaveta').id, 'Gaveta do balcão']);
    assert.equal(a.ref, `Entrega #${pedidos.A} · João`);
    const c = porId(ids.C);
    assert.deepEqual([c.desfeita.por, c.desfeita.motivo, c.desfeita.estorno], ['Ana', 'Pedido cancelado: Cliente desistiu', true]);
    assert.equal(c.ref, `Entrega #${pedidos.C} · Rita · pagamento antecipado`);
    const [din, pix, conv] = ids.mesa.map(porId);
    assert.deepEqual([din.recebido, din.troco, din.divisao, din.por], [50, 27.5, 4, 'Gil']);
    assert.deepEqual(din.correcoes[0].antes, { forma: 'dinheiro', valor: 30, recebido: 50, troco: 20, ref: din.ref });
    assert.deepEqual(din.correcoes[0].depois, { forma: 'dinheiro', valor: 22.5, recebido: 50, troco: 27.5, ref: din.ref });
    assert.equal(pix.caixa, caixa('banco').id);
    assert.deepEqual([conv.telefone, conv.cliente, conv.caixa], [TEL, 'Carlos', undefined], 'convênio não entra em caixa nenhum');
    const nova = porId(ids.mesaNova);
    assert.deepEqual([nova.por, nova.divisao, nova.correcoes[0].antes.valor, nova.correcoes[0].depois.valor], ['Ana', 4, null, 22.5]);
    const d = porId(ids.D);
    assert.deepEqual([d.forma, d.recebido, d.troco, d.caixa], ['pix', undefined, undefined, caixa('banco').id]);
    assert.deepEqual(d.correcoes[0].antes, { forma: 'debito', valor: 18, recebido: null, troco: null, ref: d.ref, caixa: caixa('maquininha').id, caixaNome: 'Maquininha (a receber)' });
    assert.deepEqual(d.correcoes[0].depois, { forma: 'pix', valor: 18, recebido: null, troco: null, ref: d.ref, caixa: caixa('banco').id, caixaNome: 'Conta Pix / Banco' });
    const rap = porId(ids.rapida);
    assert.deepEqual([rap.descricao, rap.recebido, rap.troco, rap.estoque, rap.desfeita.motivo], ['Refri lata', 20, 8, [[r.item, 2]], 'Lançada por engano'], 'o estoque guardado é o que volta ao desfazer');
    const e = porId(ids.E);
    assert.deepEqual([e.telefone, e.cliente, e.pedido], [TEL, 'Carlos', pedidos.E]);
    const cv = porId(ids.convenio);
    assert.deepEqual([cv.telefone, cv.ref, cv.recebido, cv.troco], [TEL, 'Convênio · Carlos', 35, 0]);
    assert.deepEqual(cv.ajuste, { total: 37.5, diferenca: -2.5, motivo: 'Acerto do mês' });
  });

  await t.test('caixa antigo: o resumo do dia (vendas, formas, vendas rápidas, ajustes e convênio recebido)', () => {
    const res = resumoCaixa(dados);
    assert.equal(res.vendas, 180);
    assert.equal(res.qtdVendas, 8);
    assert.deepEqual(res.porForma, { dinheiro: 57.5, pix: 85, credito: 0, debito: 0, convenio: 37.5 });
    assert.deepEqual(res.rapidas, { total: 5, qtd: 1, porForma: { dinheiro: 0, pix: 5, credito: 0, debito: 0 }, recebido: 0, troco: 0, desfeitas: 1 });
    assert.deepEqual(res.ajustes, { descontos: 2.5, qtdDescontos: 1, acrescimos: 0, qtdAcrescimos: 0 });
    assert.equal(res.recebidoConvenio, 35);
    assert.equal(res.pixTotal, 90);
    assert.ok(res.bolsas.Leo, 'a entrega conta na bolsa do motoboy (resumo antigo)');
  });

  await t.test('o que o fechamento do dia guardou', async () => {
    assert.equal(fechou.fechouDia, true);
    const { rows: [f] } = await db.query('SELECT aberto, dados FROM caixas WHERE id = $1', [r.turno.id]);
    assert.equal(f.aberto, false);
    const res = resumoCaixa(dados);
    assert.deepEqual([f.dados.vendas, f.dados.porForma, f.dados.rapidas, f.dados.ajustes, f.dados.pix], [res.vendas, res.porForma, res.rapidas, res.ajustes, res.pixTotal]);
    assert.equal(f.dados.correcoes, 5, 'quatro da redivisão e uma da forma');
    assert.equal(f.dados.caixasNovos, true);
    assert.deepEqual(f.dados.movimentos, movs, 'o fechamento guarda os pagamentos como estavam');
  });

  await t.test('a comanda guarda os pagamentos refeitos, com o telefone do convênio', async () => {
    const { rows: [cmd] } = await db.query('SELECT dados FROM comandas WHERE numero = $1', [comanda]);
    assert.deepEqual(cmd.dados.pagamentos, [
      { forma: 'dinheiro', valor: 22.5, recebido: 50, troco: 27.5 },
      { forma: 'pix', valor: 22.5 },
      { forma: 'convenio', valor: 22.5, telefone: TEL, cliente: 'Carlos' },
      { forma: 'pix', valor: 22.5 },
    ]);
    assert.equal(cmd.dados.divisao, 4);
    assert.equal(cmd.dados.forma, 'misto');
    assert.deepEqual(cmd.dados.historicoDivisao.map((h) => [h.de, h.para]), [[3, 4]]);
  });

  await t.test('os pedidos guardam o pagamento (e o estorno)', async () => {
    const { rows } = await db.query('SELECT num, status, dados FROM pedidos ORDER BY num');
    const p = Object.fromEntries(rows.map((x) => [x.num, { status: x.status, ...x.dados }]));
    const { A, B, C, D, E } = pedidos;
    assert.deepEqual([p[A].status, p[A].pagoCom, p[A].recebido, p[A].trocoDado, p[A].motoboy], ['concluido', 'dinheiro', 50, 15, 'Leo']);
    assert.deepEqual([p[B].status, p[B].pagoCom, p[B].retiradoPor], ['concluido', 'pix', 'Ana']);
    assert.deepEqual([p[C].status, p[C].pagoAntecipado, p[C].pagamentoMov, p[C].estorno.valor, p[C].estorno.forma], ['cancelado', true, ids.C, 40, 'credito']);
    assert.deepEqual([p[D].status, p[D].pagoCom, p[D].recebido, p[D].trocoDado], ['concluido', 'pix', null, null], 'a correção chega no pedido');
    assert.deepEqual([p[E].status, p[E].pagoCom], ['concluido', 'convenio']);
  });

  await t.test('estoque e convênio: a venda rápida desfeita devolve o estoque; o convênio ficou quitado', async () => {
    const { rows: [it] } = await db.query('SELECT atual FROM estoque_itens WHERE id = $1', [r.item]);
    assert.equal(Number(it.atual), 10);
    const ext = await s.extratoConvenio(TEL);
    assert.equal(ext.devido, 0);
    assert.deepEqual(ext.pagos.map((x) => [x.valor, x.desconto]), [[35, 2.5]]);
  });

  await t.test('caixa novo: o saldo confere e cada caixa tem exatamente os pagamentos do dia que ficaram', async () => {
    assert.deepEqual(await mov.conferir(), []);
    /* Caixa antigo: soma por caixa do que valeu (sem desfeitos e sem convênio, que não entra em caixa) */
    const antigo = {};
    for (const m of movs) {
      if (m.desfeita || m.forma === 'convenio') continue;
      assert.ok(m.caixa, `${m.ref}: o pagamento sabe em qual caixa entrou`);
      antigo[m.caixa] = (antigo[m.caixa] || 0) + Math.round(m.valor * 100);
    }
    const { rows } = await db.query(`SELECT caixa, sum(valor)::int AS v FROM caixa_movimentos
      WHERE status = 'ativo' AND origem = 'venda' AND detalhes->>'turno' = $1 GROUP BY caixa`, [String(r.turno.id)]);
    assert.deepEqual(Object.fromEntries(rows.map((x) => [x.caixa, x.v])), antigo);
    assert.deepEqual(antigo, { [caixa('gaveta').id]: 9250, [caixa('banco').id]: 9000 });
    /* Um pagamento ativo por ref (a entrega com taxa vira duas linhas, mas é um pagamento só) */
    const { rows: [n] } = await db.query(`SELECT count(DISTINCT detalhes->>'ref')::int AS n FROM caixa_movimentos
      WHERE status = 'ativo' AND origem = 'venda' AND detalhes->>'turno' = $1`, [String(r.turno.id)]);
    assert.equal(n.n, movs.filter((m) => !m.desfeita && m.forma !== 'convenio').length);
    /* Entrega com taxa: duas linhas (lanche e taxa) */
    const { rows: ent } = await db.query("SELECT valor::int AS v, chave FROM caixa_movimentos WHERE detalhes->>'ref' = $1 ORDER BY id", [ids.A]);
    assert.deepEqual(ent.map((x) => x.v), [3000, 500]);
    assert.match(ent[1].chave, /:taxa$/);
  });
});
