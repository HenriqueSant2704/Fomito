// Fase C · teste de referência (P0): um dia completo de operação da loja, com o que o caixa ANTIGO
// (caixas.dados.movimentos e o resumo do dia) produz hoje e a coerência com o caixa novo onde ela já existe.
// É a rede de segurança dos passos seguintes: enquanto os dois caixas são gravados, o que for remontado
// a partir do caixa novo tem que bater com o que está aqui.
const test = require('node:test');
const assert = require('node:assert/strict');
/* O dia de referência inclui a revenda do estoque: o módulo vem desligado desde 06/12/2026 e é ligado só aqui */
process.env.ESTOQUE = '1';
const { zerar, abrirGaveta, fecharGaveta, pagamentosAbertos, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const TEL = '11987654321';
const CPF = '52998224725';

/** Abre um turno como o código de antes da fase C abria (sem a marca dados.contabilidade) */
async function turnoAntigo(db) {
  const dia = require('../src/turno').diaDaLoja();
  const { rows: [t] } = await db.query('INSERT INTO caixas (dados) VALUES ($1) RETURNING id',
    [{ abertoEm: Date.now(), por: 'Ana', fundo: 0, motoboys: {}, garcons: {}, movimentos: [], dia, dias: [dia] }]);
  return t.id;
}

/**
 * O dia do roteiro, com os serviços de verdade:
 *   juntar o dia de ontem com o de hoje · entrega em dinheiro com taxa · retirada no Pix
 *   · pagamento antecipado + cancelamento com estorno · mesa dividida em 3 com uma parte no convênio
 *   · redivisão 3→4 · correção de cartão→Pix com troca de caixa · venda rápida com estoque desfeita
 *   · venda rápida no Pix · retirada no convênio · convênio recebido com desconto · fechar o dia.
 * Devolve o turno (antes de fechar), os números dos pedidos e da comanda e os ids dos pagamentos.
 */
async function roteiro(db, s, { antigo = false } = {}) {
  const turno = require('../src/turno');
  const { somarDias } = require('../src/caixa/dinheiro');
  const estoque = require('../src/estoque');
  const pedido = async (modo, status, dados, total) => (await db.query(
    'INSERT INTO pedidos (modo, status, telefone, dados, total) VALUES ($1, $2, $3, $4, $5) RETURNING num',
    [modo, status, dados.telefone || null, { modo, itens: [], ...dados }, total])).rows[0].num;
  const movimentos = () => pagamentosAbertos(db);
  const ultimo = async () => (await movimentos()).slice(-1)[0];
  const ids = {};

  /* Turno "à moda antiga" (como o que estiver aberto no dia da publicação): já existe, sem a marca da fase C,
     e a gaveta abre dentro dele. Sem isso, a gaveta abre o turno novo, já marcado. */
  if (antigo) await turnoAntigo(db);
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
  await s.avancarPedido(B, { de: 'pronto', forma: 'pix', esperado: 22 }, 'Ana', 'atendente');
  ids.B = (await ultimo()).id;

  /* Pagamento antecipado no crédito, depois o pedido é cancelado: estorno */
  const C = await pedido('entrega', 'preparo', { cliente: 'Rita', taxa: 6, pag: 'credito' }, 40);
  const pagoC = await s.pagarPedido(C, { forma: 'credito', esperado: 40 }, 'Ana');
  ids.C = pagoC.pagamentoMov;
  await s.cancelarPedido(C, 'Ana', 'Cliente desistiu');

  /* Mesa dividida em 3, uma parte no convênio; depois a divisão é refeita para 4. Lote 10c: a redivisão mantém a parte do
     convênio e reparte só o resto; o convênio já fecha em 22,50 para o dia continuar o mesmo (4 × 22,50) */
  await s.definirConvenio(TEL, { ativo: true, cpf: CPF, limite: 0, diaFechamento: 10, empresa: 'Oficina', nome: 'Carlos' }, 'Dono');
  await db.query('INSERT INTO comandas (mesa, dados, total) VALUES (5, $1, 90)', [{ mesa: 5, rodadas: [], abertaPor: 'equipe', abertaEm: Date.now() }]);
  const fechada = await s.fecharComanda(5, { pagamentos: [{ forma: 'dinheiro', valor: 33.75, recebido: 50 }, { forma: 'pix', valor: 33.75 }, { forma: 'convenio', valor: 22.5, telefone: TEL }], pessoas: 3 }, 'Gil', 'garcom');
  const comanda = fechada.numero;
  ids.mesa = (await movimentos()).filter((m) => m.comanda === comanda).map((m) => m.id);
  await s.redividirComanda(comanda, { pessoas: 4, forma: 'pix', motivo: 'Eram quatro pessoas na mesa' }, 'Ana');
  ids.mesaNova = (await ultimo()).id;

  /* Retirada no débito (maquininha) corrigida para Pix: o pagamento troca de caixa (vai para o banco) */
  const D = await pedido('local', 'pronto', { cliente: 'Balcão · Duda', pag: 'debito' }, 18);
  await s.avancarPedido(D, { de: 'pronto', forma: 'debito', esperado: 18 }, 'Ana', 'atendente');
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

  const r = await roteiro(db, s, { antigo: true });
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
      ['comanda', 'convenio', 22.5, 0, ''], // lote 10c: a redivisão não mexe na parte do convênio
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
    /* Dinheiro final (07/12): na redivisão, a parte em dinheiro fica com recebido = valor e troco zero (antes: o recebido antigo) */
    assert.deepEqual([din.recebido, din.troco, din.divisao, din.por], [22.5, 0, 4, 'Gil']);
    assert.deepEqual(din.correcoes[0].antes, { forma: 'dinheiro', valor: 33.75, recebido: 50, troco: 16.25, ref: din.ref });
    assert.deepEqual(din.correcoes[0].depois, { forma: 'dinheiro', valor: 22.5, recebido: 22.5, troco: 0, ref: din.ref });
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
    assert.equal(f.dados.correcoes, 4, 'três da redivisão (o convênio fica, lote 10c) e uma da forma');
    assert.equal(f.dados.caixasNovos, true);
    assert.deepEqual(f.dados.movimentos, movs, 'o fechamento guarda os pagamentos como estavam');
  });

  await t.test('a comanda guarda os pagamentos refeitos, com o telefone do convênio', async () => {
    const { rows: [cmd] } = await db.query('SELECT dados FROM comandas WHERE numero = $1', [comanda]);
    assert.deepEqual(cmd.dados.pagamentos, [
      { forma: 'dinheiro', valor: 22.5, recebido: 22.5, troco: 0 },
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

  /* ---------- P1: o caixa novo guarda o que faltava para remontar os pagamentos ---------- */
  const linhas = async (ref) => (await db.query(`SELECT id, caixa, valor::int AS valor, status, cancelado, substitui, chave, detalhes FROM caixa_movimentos
    WHERE detalhes->>'turno' = $1 AND detalhes->>'ref' = $2 ORDER BY id`, [String(r.turno.id), ref])).rows
    .map((x) => ({ ...x, substitui: x.substitui == null ? null : Number(x.substitui), id: Number(x.id) }));

  await t.test('P1 · toda linha de venda do turno traz o tipo e a hora do pagamento', async () => {
    const { rows } = await db.query("SELECT detalhes FROM caixa_movimentos WHERE origem = 'venda' AND detalhes->>'turno' = $1", [String(r.turno.id)]);
    assert.ok(rows.length >= 15);
    for (const { detalhes: d } of rows) {
      const m = porId(d.ref);
      assert.ok(m, d.ref);
      assert.equal(d.tipo, m.tipo);
      assert.equal(d.hora, m.hora);
    }
  });

  await t.test('P1 · recebido e troco (entrega com taxa: as duas linhas)', async () => {
    const ent = await linhas(ids.A);
    assert.equal(ent.length, 2);
    for (const x of ent) assert.deepEqual([x.detalhes.tipo, x.detalhes.recebido, x.detalhes.troco], ['entrega', 50, 15]);
    assert.deepEqual(ent.map((x) => x.chave), [`cx${r.turno.id}:${ids.A}:0`, `cx${r.turno.id}:${ids.A}:0:taxa`]);
    /* Pix: sem recebido nem troco */
    const [b] = await linhas(ids.B);
    assert.equal('recebido' in b.detalhes || 'troco' in b.detalhes, false);
  });

  await t.test('P1 · tipo do cancelamento: estorno, venda rápida desfeita e correção', async () => {
    const c = await linhas(ids.C);
    assert.equal(c.length, 2, 'lanche e taxa');
    for (const x of c) assert.deepEqual([x.status, x.cancelado.tipo, x.cancelado.por], ['cancelado', 'estorno', 'Ana']);
    const [rap] = await linhas(ids.rapida);
    assert.deepEqual([rap.status, rap.cancelado.tipo], ['cancelado', 'desfeita']);
    assert.deepEqual([rap.detalhes.itens, rap.detalhes.estoque, rap.detalhes.recebido, rap.detalhes.troco], ['Refri lata', [[r.item, 2]], 20, 8], 'o estoque que volta ao desfazer');
    const d = await linhas(ids.D);
    assert.deepEqual(d.map((x) => [x.status, x.cancelado?.tipo || null]), [['cancelado', 'correcao'], ['ativo', null]]);
  });

  await t.test('P1 · a correção fica na versão que ela criou (antes, depois, quem, quando, motivo e troca de caixa)', async () => {
    const d = await linhas(ids.D);
    assert.equal(d[0].detalhes.correcao, undefined, 'a primeira versão não tem correção');
    assert.deepEqual(d[1].detalhes.correcao, porId(ids.D).correcoes[0], 'igual ao registro do caixa antigo, com os dois caixas');
    assert.deepEqual([d[1].substitui, d[1].chave, d[1].caixa], [d[0].id, `cx${r.turno.id}:${ids.D}:1`, caixa('banco').id]);
    assert.equal(d[1].detalhes.recebido, undefined);
    /* Redivisão: a parte em dinheiro foi refeita (versão 1, divisão 4); a parte nova nasce na versão 1 */
    const din = await linhas(ids.mesa[0]);
    assert.deepEqual(din.map((x) => [x.status, x.detalhes.divisao, x.valor]), [['cancelado', 3, 3375], ['ativo', 4, 2250]]);
    assert.deepEqual(din[1].detalhes.correcao, porId(ids.mesa[0]).correcoes[0]);
    assert.deepEqual([din[1].detalhes.recebido, din[1].detalhes.troco], [22.5, 0]);
    const nova = await linhas(ids.mesaNova);
    assert.deepEqual(nova.map((x) => x.chave), [`cx${r.turno.id}:${ids.mesaNova}:1`]);
    assert.deepEqual(nova[0].detalhes.correcao, porId(ids.mesaNova).correcoes[0]);
    /* A parte do convênio não entra em caixa nenhum */
    assert.deepEqual(await linhas(ids.mesa[2]), []);
  });

  await t.test('P1 · convênio recebido: telefone e desconto no lançamento', async () => {
    const [cv] = await linhas(ids.convenio);
    assert.deepEqual([cv.detalhes.tipo, cv.detalhes.telefone, cv.detalhes.recebido, cv.detalhes.troco], ['convenio', TEL, 35, 0]);
    assert.deepEqual(cv.detalhes.ajuste, { total: 37.5, diferenca: -2.5, motivo: 'Acerto do mês' });
  });

  /* ---------- P2: o adaptador remonta, do caixa novo, o mesmo que o caixa antigo guarda ---------- */
  const pagamentos = require('../src/caixa/pagamentos');
  const contasCaixa = require('../public/compartilhado/js/contas-caixa.js');
  /* Única diferença esperada: a hora do "desfeita" vem do cancelamento no caixa novo, alguns milissegundos depois */
  const semHoraDoDesfeito = (m) => (m.desfeita ? { ...m, desfeita: { ...m.desfeita, em: 0 } } : m);
  const lado = (lista) => lista.map(semHoraDoDesfeito);

  await t.test('P2 · doTurno = os pagamentos do caixa antigo (mesmos pagamentos, campos e ordem)', async () => {
    const novo = await pagamentos.doTurno(db, r.turno.id);
    assert.equal(novo.length, movs.length);
    for (const [i, m] of movs.entries()) assert.deepEqual(semHoraDoDesfeito(novo[i]), semHoraDoDesfeito(m), `${m.ref} (${m.id})`);
    assert.deepEqual(lado(novo), lado(movs));
    for (const m of movs.filter((x) => x.desfeita)) {
      const n = novo.find((x) => x.id === m.id);
      assert.ok(n.desfeita.em >= m.desfeita.em && n.desfeita.em - m.desfeita.em < 5000, 'a hora do desfeito fica a poucos milissegundos');
    }
  });

  await t.test('P2 · o resumo do dia calculado com o adaptador é igual ao do caixa antigo', async () => {
    const novo = await pagamentos.doTurno(db, r.turno.id);
    assert.deepEqual(contasCaixa.resumo({ ...dados, movimentos: novo }), contasCaixa.resumo(dados));
    /* O que o fechamento guardaria: correções contadas do adaptador */
    assert.equal(novo.reduce((n, m) => n + (m.correcoes?.length || 0), 0), 4); // lote 10c: sem a do convênio
  });

  await t.test('P2 · porRef: cada pagamento pelo id (com a venda do convênio) e null para o que não existe', async () => {
    for (const m of movs) assert.deepEqual(semHoraDoDesfeito(await pagamentos.porRef(db, r.turno.id, m.id)), semHoraDoDesfeito(m), m.id);
    assert.equal(await pagamentos.porRef(db, r.turno.id, 'm0-0'), null);
    assert.equal(await pagamentos.porRef(db, r.turno.id + 1, ids.A), null, 'o id é do turno');
  });

  await t.test('P2 · daComanda: os pagamentos da mesa, com a parte do convênio e o telefone', async () => {
    const novo = await pagamentos.daComanda(db, comanda);
    assert.deepEqual(novo, movs.filter((m) => m.tipo === 'comanda' && m.comanda === comanda));
    /* O mesmo que servicos.pagamentosDaComanda grava na comanda */
    const formato = novo.map(({ forma, valor, recebido, troco, telefone, cliente }) => Object.fromEntries(
      Object.entries({ forma, valor, recebido, troco, telefone, cliente }).filter(([, v]) => v != null)));
    const { rows: [cmd] } = await db.query('SELECT dados FROM comandas WHERE numero = $1', [comanda]);
    assert.deepEqual(formato, cmd.dados.pagamentos);
    assert.deepEqual(await pagamentos.daComanda(db, 999999), []);
  });
});

test('fase C · P2: o adaptador lado a lado com o caixa antigo num turno aberto', { skip: pular }, async (t) => {
  /* O roteiro de novo, sem fechar o dia: enquanto os dois caixas são gravados, comparar a cada passo */
  const db = await zerar();
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const pagamentos = require('../src/caixa/pagamentos');
  const contasCaixa = require('../public/compartilhado/js/contas-caixa.js');
  const r = await roteiro(db, s, { antigo: true });
  const semHora = (m) => (m.desfeita ? { ...m, desfeita: { ...m.desfeita, em: 0 } } : m);
  const comparar = async () => {
    const { rows: [t0] } = await db.query('SELECT id, dados FROM caixas WHERE aberto');
    const novo = await pagamentos.doTurno(db, t0.id);
    assert.deepEqual(novo.map(semHora), t0.dados.movimentos.map(semHora));
    assert.deepEqual(contasCaixa.resumo({ ...t0.dados, movimentos: novo }), contasCaixa.resumo(t0.dados));
  };
  await t.test('depois do roteiro', comparar);
  await t.test('depois de mais duas correções seguidas (cartão e dinheiro com troco)', async () => {
    await s.corrigirMovimento(r.ids.B, { forma: 'credito' }, { motivo: 'Foi no crédito' }, 'Ana', 'atendente');
    await s.corrigirMovimento(r.ids.B, { forma: 'dinheiro', recebido: 50 }, { motivo: 'Foi em dinheiro' }, 'Ana', 'atendente');
    await comparar();
    const b = await pagamentos.porRef(db, r.turno.id, r.ids.B);
    assert.deepEqual([b.correcoes.length, b.forma, b.recebido, b.troco], [2, 'dinheiro', 50, 28]);
  });
  await t.test('depois de um desconto do administrador na correção do valor', async () => {
    await s.corrigirMovimento(r.ids.A, { valor: 30 }, { motivo: 'Desconto autorizado' }, 'Dono', 'admin');
    await comparar();
  });
});

test('fase C · P1: duas correções seguidas do mesmo pagamento (versão contada no banco)', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const mov = require('../src/caixa/movimentos');
  const ponte = require('../src/caixa/ponte');
  const { rows: contas } = await db.query('SELECT id, papel FROM caixa_contas');
  const caixa = (papel) => contas.find((k) => k.papel === papel).id;
  const saldos = async () => Object.fromEntries((await db.query('SELECT papel, saldo::int AS s FROM caixa_contas WHERE papel IS NOT NULL')).rows.map((x) => [x.papel, x.s]));
  await abrirGaveta(s, 0, { por: 'Ana' });
  const { rows: [{ num }] } = await db.query("INSERT INTO pedidos (modo, status, dados, total) VALUES ('entrega', 'rota', $1, 35) RETURNING num",
    [{ modo: 'entrega', cliente: 'João', taxa: 5, motoboy: 'Leo', itens: [], pag: 'dinheiro' }]);
  await s.concluirEntrega(num, { forma: 'dinheiro', recebido: 50 }, 'Leo', 'motoboy');
  const turno = async () => (await db.query('SELECT id, dados FROM caixas WHERE aberto')).rows[0];
  const { id: turnoId } = await turno();
  const ref = (await pagamentosAbertos(db))[0].id;
  const linhas = async () => (await db.query("SELECT chave, status, valor::int AS valor, caixa, substitui, id FROM caixa_movimentos WHERE detalhes->>'ref' = $1 ORDER BY id", [ref])).rows;
  const ativos = async () => (await linhas()).filter((x) => x.status === 'ativo');

  await t.test('dinheiro → Pix → crédito: cada correção lança uma versão nova, ligada à anterior', async () => {
    await s.corrigirMovimento(ref, { forma: 'pix' }, { motivo: 'Foi no Pix' }, 'Ana', 'atendente');
    await s.corrigirMovimento(ref, { forma: 'credito' }, { motivo: 'Na verdade foi no crédito' }, 'Ana', 'atendente');
    const ls = await linhas();
    assert.deepEqual(ls.map((x) => x.chave.replace(`cx${turnoId}:${ref}:`, '')), ['0', '0:taxa', '1', '1:taxa', '2', '2:taxa']);
    assert.deepEqual(ls.map((x) => x.status), ['cancelado', 'cancelado', 'cancelado', 'cancelado', 'ativo', 'ativo']);
    assert.equal(ls[2].substitui, ls[0].id);
    assert.equal(ls[4].substitui, ls[2].id);
    assert.deepEqual((await ativos()).map((x) => [x.valor, x.caixa]), [[3000, caixa('maquininha')], [500, caixa('maquininha')]]);
    const sl = await saldos();
    assert.deepEqual([sl.gaveta, sl.banco, sl.maquininha], [0, 0, 3500]);
    assert.deepEqual(await mov.conferir(), []);
  });

  await t.test('sem o histórico do caixa antigo (m.correcoes vazio), duas correções seguidas continuam lançando', async () => {
    /* Na fase C o JSON deixa de contar as correções: a versão tem de vir do banco, senão a 2ª correção
       repetia a chave, não lançava nada e o pagamento sumia do caixa */
    for (const forma of ['pix', 'debito']) {
      await db.tx(async (c) => {
        const t0 = await turno();
        const m = { ...(await require('../src/caixa/pagamentos').porRef(c, t0.id, ref)), forma, correcoes: [] };
        delete m.caixa;
        await ponte.corrigir(c, t0, m, { motivo: 'Teste sem histórico', por: 'Ana' });
      });
    }
    const ls = await linhas();
    assert.deepEqual(ls.slice(-4).map((x) => x.chave.replace(`cx${turnoId}:${ref}:`, '')), ['3', '3:taxa', '4', '4:taxa']);
    assert.deepEqual((await ativos()).map((x) => [x.valor, x.caixa]), [[3000, caixa('maquininha')], [500, caixa('maquininha')]], 'débito: maquininha');
    assert.equal(ls[ls.length - 2].substitui, ls[ls.length - 4].id);
    assert.deepEqual(await mov.conferir(), []);
  });

  await t.test('pagamento que nasce na versão 1 (parte nova da redivisão): as correções seguem 2 e 3', async () => {
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES (3, $1, 40)', [{ mesa: 3, rodadas: [], abertaPor: 'equipe' }]);
    const f = await s.fecharComanda(3, { pagamentos: [{ forma: 'pix', valor: 40 }], pessoas: 1 }, 'Ana', 'atendente');
    await s.redividirComanda(f.numero, { pessoas: 2, forma: 'pix', motivo: 'Eram duas pessoas' }, 'Ana');
    const nova = (await pagamentosAbertos(db)).slice(-1)[0].id;
    await s.corrigirMovimento(nova, { forma: 'dinheiro', recebido: 20 }, { motivo: 'Pagou em dinheiro' }, 'Ana', 'atendente');
    await s.corrigirMovimento(nova, { forma: 'debito' }, { motivo: 'Foi no débito' }, 'Ana', 'atendente');
    const { rows } = await db.query("SELECT chave, status FROM caixa_movimentos WHERE detalhes->>'ref' = $1 ORDER BY id", [nova]);
    assert.deepEqual(rows.map((x) => [x.chave.replace(`cx${turnoId}:${nova}:`, ''), x.status]), [['1', 'cancelado'], ['2', 'cancelado'], ['3', 'ativo']]);
    assert.deepEqual(await mov.conferir(), []);
  });
});

test('fase C · marca por turno: só o turno aberto depois da publicação usa a contabilidade nova', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const pagamentos = require('../src/caixa/pagamentos');
  const turnoAberto = async () => (await db.query('SELECT id, dados FROM caixas WHERE aberto')).rows[0];

  await t.test('o turno que a gaveta abre nasce marcado', async () => {
    const r = await abrirGaveta(s, 0, { por: 'Ana' });
    assert.equal(r.novoDia, true);
    const t0 = await turnoAberto();
    assert.equal(t0.dados.contabilidade, 'nova');
    assert.equal(pagamentos.turnoNovo(t0), true);
    await fecharGaveta(s, { contado: 0 });
  });

  await t.test('turno aberto antes da publicação (sem a marca): abrir outro caixa nele não o marca', async () => {
    const id = await turnoAntigo(db);
    const r = await abrirGaveta(s, 0, { por: 'Bia' });
    assert.deepEqual([r.novoDia, r.turno], [false, id]);
    const t0 = await turnoAberto();
    assert.equal(t0.dados.contabilidade, undefined);
    assert.equal(pagamentos.turnoNovo(t0), false);
    assert.equal(pagamentos.turnoNovo(null), false);
  });
});

test('fase C · P3: no turno marcado o servidor lê os pagamentos do caixa novo', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const pagamentos = require('../src/caixa/pagamentos');
  const mov = require('../src/caixa/movimentos');
  const r = await roteiro(db, s);
  const turnoId = r.turno.id;
  assert.equal(pagamentos.turnoNovo(r.turno), true);
  /* Desde o P4 o turno marcado não grava o JSON: tudo o que o servidor lê vem do caixa novo
     (e a venda paga com convênio, do pedido ou da comanda) */
  const semJson = async () => {
    const { rows: [t0] } = await db.query('SELECT dados FROM caixas WHERE id = $1', [turnoId]);
    assert.deepEqual([t0.dados.movimentos, t0.dados.motoboys, t0.dados.garcons], [undefined, undefined, undefined], 'o turno marcado não grava o JSON');
  };

  await t.test('correção de forma lida do caixa novo', async () => {
    await semJson();
    const feito = await s.corrigirMovimento(r.ids.B, { forma: 'credito' }, { motivo: 'Foi no crédito' }, 'Ana', 'atendente');
    assert.deepEqual([feito.forma, feito.correcoes.length], ['credito', 1]);
    const b = await pagamentos.porRef(db, turnoId, r.ids.B);
    assert.deepEqual([b.forma, b.correcoes.length, b.correcoes[0].antes.forma], ['credito', 1, 'pix']);
    const { rows: [p] } = await db.query('SELECT dados FROM pedidos WHERE num = $1', [r.pedidos.B]);
    assert.equal(p.dados.pagoCom, 'credito');
  });

  await t.test('redivisão da mesa: os pagamentos do turno aberto vêm do caixa novo, com a parte do convênio', async () => {
    await semJson();
    await s.redividirComanda(r.comanda, { pessoas: 5, forma: 'pix', motivo: 'Chegou mais uma pessoa' }, 'Ana');
    const { rows: [cmd] } = await db.query('SELECT dados FROM comandas WHERE numero = $1', [r.comanda]);
    assert.deepEqual(cmd.dados.pagamentos.map((p) => [p.forma, p.valor]), [['dinheiro', 16.87], ['pix', 16.87], ['convenio', 22.5], ['pix', 16.87], ['pix', 16.89]]); // lote 10c: o convênio fica
    assert.equal(cmd.dados.pagamentos[2].telefone, TEL, 'o telefone do convênio continua na comanda');
    const mesa = (await pagamentos.doTurno(db, turnoId)).filter((m) => m.comanda === r.comanda && m.forma !== 'convenio');
    assert.deepEqual(mesa.map((m) => m.valor), [16.87, 16.87, 16.87, 16.89]);
  });

  await t.test('venda rápida desfeita e estorno de pedido pago, lidos do caixa novo', async () => {
    await semJson();
    const v = await s.vendaRapida({ descricao: 'Chiclete', valor: 3, forma: 'pix' }, 'Ana');
    await semJson();
    const desfeita = await s.desfazerVendaRapida(v.id, { motivo: 'Lançada duas vezes' }, 'Ana');
    assert.equal(desfeita.desfeita.motivo, 'Lançada duas vezes');
    await assert.rejects(s.desfazerVendaRapida(v.id, { motivo: 'De novo' }, 'Ana'), /já foi desfeita/);
    const { rows: [{ num }] } = await db.query("INSERT INTO pedidos (modo, status, dados, total) VALUES ('entrega', 'preparo', $1, 20) RETURNING num", [{ modo: 'entrega', cliente: 'Zé', taxa: 0, itens: [], pag: 'pix' }]);
    await s.pagarPedido(num, { forma: 'pix', esperado: 20 }, 'Ana');
    await semJson();
    const cancelado = await s.cancelarPedido(num, 'Ana', 'Cliente desistiu');
    assert.deepEqual([cancelado.estorno.valor, cancelado.estorno.forma], [20, 'pix']);
    const { rows: [n] } = await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE pedido = $1 AND status = 'ativo'", [num]);
    assert.equal(n.n, 0);
    assert.deepEqual(await mov.conferir(), []);
  });

  await t.test('o retrato do fechamento do dia sai do caixa novo', async () => {
    await semJson();
    const { rows: [g] } = await db.query("SELECT id FROM caixa_contas WHERE papel = 'gaveta'");
    await fecharGaveta(s, { contado: (await mov.saldoDinheiro(db, g.id)) / 100 });
    const { rows: [f] } = await db.query('SELECT aberto, dados FROM caixas WHERE id = $1', [turnoId]);
    assert.equal(f.aberto, false);
    const res = require('../src/regras').resumoCaixa({ ...f.dados, movimentos: await pagamentos.doTurno(db, turnoId) });
    assert.deepEqual([f.dados.vendas, f.dados.porForma, f.dados.rapidas, f.dados.pix], [res.vendas, res.porForma, res.rapidas, res.pixTotal]);
    assert.equal(f.dados.vendas, 180, 'o mesmo do dia de referência: a correção e a redivisão não mudam o total, e o pedido estornado não conta');
    assert.equal(f.dados.correcoes, 9, 'as 4 do roteiro, mais a da forma e as 4 da nova redivisão (o convênio fica, lote 10c)');
  });
});

/**
 * Tudo o que o dia do roteiro produz e que o dono vê, num formato comparável entre dois bancos zerados:
 * sem ids e horas dos pagamentos e com os números dos pedidos e da comanda e o item do estoque trocados por nomes
 * (os números continuam correndo de um banco zerado para o outro).
 */
async function retrato(db, s, r, fechou) {
  const mov = require('../src/caixa/movimentos');
  const pagamentos = require('../src/caixa/pagamentos');
  const { resumoCaixa } = require('../src/regras');
  const nomePedido = Object.fromEntries(Object.entries(r.pedidos).map(([k, n]) => [n, `PEDIDO_${k}`]));
  const trocar = (x) => JSON.parse(JSON.stringify(x, (k, v) => {
    if (['id', 'hora', 'em', 'ultima'].includes(k) && v != null) return 0;
    if (k === 'comanda' && v === r.comanda) return 'COMANDA';
    if (k === 'pedido' && nomePedido[v]) return nomePedido[v];
    if (k === 'estoque' && Array.isArray(v)) return v.map(([id, q]) => [id === r.item ? 'ITEM' : id, q]);
    if (typeof v === 'string') return v.replace(/^m\d+-\d+$/, 'm').replaceAll(`#${r.comanda}`, '#COMANDA').replace(/#(\d+)/g, (t, n) => (nomePedido[n] ? `#${nomePedido[n]}` : t));
    return v;
  }));
  const movs = r.movs;
  const { rows: [f] } = await db.query('SELECT aberto, dados FROM caixas WHERE id = $1', [r.turno.id]);
  const { rows: [cmd] } = await db.query('SELECT dados FROM comandas WHERE numero = $1', [r.comanda]);
  const { rows: peds } = await db.query('SELECT num, status, dados FROM pedidos ORDER BY num');
  const campos = ['pagoCom', 'recebido', 'trocoDado', 'motoboy', 'retiradoPor', 'pagoAntecipado', 'estorno', 'ajusteValor'];
  const { rows: [it] } = await db.query('SELECT atual FROM estoque_itens WHERE id = $1', [r.item]);
  const { rows: porCaixa } = await db.query(`SELECT caixa, sum(valor)::int AS v FROM caixa_movimentos
    WHERE status = 'ativo' AND origem = 'venda' AND detalhes->>'turno' = $1 GROUP BY caixa ORDER BY caixa`, [String(r.turno.id)]);
  const ext = await s.extratoConvenio(TEL);
  return trocar({
    pagamentos: movs,
    resumo: resumoCaixa({ ...r.turno.dados, movimentos: movs }),
    fechamento: [fechou.fechouDia, f.aberto, ...['vendas', 'porForma', 'rapidas', 'ajustes', 'pix', 'correcoes', 'caixasNovos'].map((k) => f.dados[k])],
    comanda: [cmd.dados.pagamentos, cmd.dados.divisao, cmd.dados.forma, cmd.dados.historicoDivisao.map((h) => [h.de, h.para])],
    daComanda: await pagamentos.daComanda(db, r.comanda),
    pedidos: peds.map((p) => [p.status, ...campos.map((k) => (k === 'estorno' ? p.dados.estorno && [p.dados.estorno.valor, p.dados.estorno.forma] : p.dados[k] ?? null))]),
    estoque: Number(it.atual),
    convenio: [ext.devido, ext.compras.map((x) => [x.tipo, x.valor, x.descricao]), ext.pagos.map((x) => [x.valor, x.forma, x.desconto])],
    conferir: await mov.conferir(),
    porCaixa,
  });
}

/** O roteiro do P0 inteiro, com o dia fechado no fim */
async function diaCompleto({ antigo }) {
  const db = await zerar();
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const r = await roteiro(db, s, { antigo });
  r.movs = await pagamentosAbertos(db);
  const fechou = await fecharODia(db, s);
  return { db, s, r, retrato: await retrato(db, s, r, fechou) };
}

test('fase C · P4: o turno marcado não grava o JSON e o dia dá o mesmo resultado do caixa antigo', { skip: pular }, async (t) => {
  const pagamentos = require('../src/caixa/pagamentos');
  const ref = await diaCompleto({ antigo: true });
  assert.equal(pagamentos.turnoNovo(ref.r.turno), false);
  assert.equal(ref.r.movs.length, 12, 'a referência veio do JSON do turno antigo');
  const novo = await diaCompleto({ antigo: false });
  const { db, r } = novo;

  await t.test('o turno marcado guarda só o turno: sem movimentos, motoboys e garcons no JSON', async () => {
    assert.equal(pagamentos.turnoNovo(r.turno), true);
    const { rows: [f] } = await db.query('SELECT dados FROM caixas WHERE id = $1', [r.turno.id]);
    for (const k of ['movimentos', 'motoboys', 'garcons']) {
      assert.equal(k in r.turno.dados, false, `${k} no turno aberto`);
      assert.equal(k in f.dados, false, `${k} no fechamento`);
    }
    assert.deepEqual(f.dados.dias, r.juntado.dias, 'o turno continua guardando os dias (juntar com o de hoje)');
  });

  await t.test('mesmo resultado: pagamentos, resumo do dia, fechamento, comanda, pedidos, estoque, convênio, conferência e soma por caixa', () => {
    for (const k of Object.keys(ref.retrato)) assert.deepEqual(novo.retrato[k], ref.retrato[k], k);
    assert.deepEqual(novo.retrato, ref.retrato);
    assert.deepEqual(novo.retrato.conferir, []);
    assert.equal(novo.retrato.estoque, 10, 'a venda rápida desfeita devolveu o estoque');
    assert.equal(novo.retrato.convenio[0], 0, 'o convênio ficou quitado');
    assert.deepEqual(novo.retrato.comanda[0][2], { forma: 'convenio', valor: 22.5, telefone: TEL, cliente: 'Carlos' }, 'o telefone do convênio continua na comanda');
  });

  await t.test('lacuna 6: a venda paga com convênio fica ligada ao turno, no pedido e na comanda', async () => {
    const { rows: [e] } = await db.query('SELECT dados FROM pedidos WHERE num = $1', [r.pedidos.E]);
    const pc = e.dados.pagamentoConvenio;
    assert.deepEqual([pc.turno, pc.id, pc.forma, pc.valor], [String(r.turno.id), r.ids.E, 'convenio', 15]);
    const { rows: [cmd] } = await db.query('SELECT dados FROM comandas WHERE numero = $1', [r.comanda]);
    assert.equal(cmd.dados.turnoConvenio, String(r.turno.id));
    assert.deepEqual(cmd.dados.pagamentosConvenio.map((x) => [x.turno, x.valor, x.divisao, x.telefone, (x.correcoes || []).length]), [[String(r.turno.id), 22.5, 4, TEL, 0]], 'a redivisão regravou a parte do convênio (a divisão nova; valor e correções ficam, lote 10c)');
    const conv = await pagamentos.porRef(db, r.turno.id, r.ids.E);
    assert.deepEqual([conv.forma, conv.telefone, conv.pedido, 'turno' in conv], ['convenio', TEL, r.pedidos.E, false]);
  });
});

test('fase C · P4: pedido tirado do convênio no turno marcado', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const pagamentos = require('../src/caixa/pagamentos');
  await s.definirConvenio(TEL, { ativo: true, cpf: CPF, limite: 0, diaFechamento: 10, empresa: 'Oficina', nome: 'Carlos' }, 'Dono');
  await abrirGaveta(s, 0, { por: 'Ana' });
  const retirada = async () => {
    const { rows: [{ num }] } = await db.query("INSERT INTO pedidos (modo, status, telefone, dados, total) VALUES ('local', 'pronto', $1, $2, 15) RETURNING num",
      [TEL, { modo: 'local', itens: [], cliente: 'Carlos', pag: 'convenio', telefone: TEL }]);
    await s.avancarPedido(num, { de: 'pronto' }, 'Ana', 'atendente');
    return num;
  };
  const doTurnoAberto = async () => (await pagamentosAbertos(db)).filter((m) => m.forma === 'convenio').map((m) => m.pedido);
  const a = await retirada();
  const b = await retirada();

  await t.test('com o turno aberto: sai da lista do turno e do que o cliente deve (fica registrado no pedido)', async () => {
    assert.deepEqual(await doTurnoAberto(), [a, b]);
    const r = await s.estornarConvenio(TEL, { num: a, motivo: 'Lançado errado' }, 'Dono');
    assert.equal(r.devido, 15);
    assert.deepEqual(await doTurnoAberto(), [b]);
    const { rows: [p] } = await db.query('SELECT status, dados FROM pedidos WHERE num = $1', [a]);
    assert.deepEqual([p.status, p.dados.pagamentoConvenio.estornado.motivo], ['cancelado', 'Lançado errado']);
  });

  await t.test('com o turno já fechado: continua no dia em que foi vendida (como no JSON)', async () => {
    const { rows: [t0] } = await db.query('SELECT id FROM caixas WHERE aberto');
    await fecharGaveta(s, { contado: 0 });
    await abrirGaveta(s, 0, { por: 'Ana' });
    await s.estornarConvenio(TEL, { num: b, motivo: 'Pedido de teste' }, 'Dono');
    assert.deepEqual((await pagamentos.doTurno(db, t0.id)).map((m) => m.pedido), [b]);
    assert.equal((await s.extratoConvenio(TEL)).devido, 0);
  });
});

/** GET /api/estado de alguém da equipe, sem servidor: chama a função com um pedido e uma resposta de mentira */
async function estadoDe(perfil, nome = 'Dono') {
  const { estado } = require('../src/estado');
  let corpo = null;
  await estado({ query: {}, usuario: { nome, usuario: nome.toLowerCase(), perfil }, cliente: null, headers: {}, cookies: {} }, { json: (x) => { corpo = x; } });
  return corpo;
}

test('fase C · P5: tempo real e página do dia', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const pagamentos = require('../src/caixa/pagamentos');
  const r = await roteiro(db, s);
  assert.equal(pagamentos.turnoNovo(r.turno), true);

  await t.test('administrador e atendente: sem os fechamentos e (P6) sem a lista de pagamentos, só o resumo dela', async () => {
    for (const perfil of ['admin', 'atendente']) {
      const e = await estadoDe(perfil, perfil === 'admin' ? 'Dono' : 'Ana');
      assert.equal('fechamentos' in e.caixa, false, perfil);
      assert.equal('movimentos' in e.caixa.aberto, false, 'a lista é pedida em GET /caixa/pagamentos');
      const lista = await pagamentos.doTurno(db, r.turno.id);
      assert.equal(lista.length, 12);
      assert.deepEqual(e.caixa.aberto.resumo, pagamentos.resumoDoTurno(lista), perfil);
      assert.deepEqual([e.caixa.aberto.id, e.caixa.aberto.resumo.vendas, e.caixa.aberto.resumo.qtdPagamentos], [r.turno.id, 180, 9], 'os 4 pagamentos da mesa são um cartão só');
      assert.deepEqual([e.caixa.aberto.contabilidade, e.caixa.aberto.dias], ['nova', r.juntado.dias], 'o resto do turno vai como antes');
      assert.equal(e.caixa.turno.caixa, 'aberto');
    }
  });

  await t.test('garçom e motoboy: sem os fechamentos (continuam sem os pagamentos)', async () => {
    for (const perfil of ['garcom', 'motoboy']) {
      const e = await estadoDe(perfil, 'Leo');
      assert.equal('fechamentos' in e.caixa, false, perfil);
      assert.deepEqual(e.caixa.aberto.movimentos, []);
    }
  });

  await t.test('página do dia: turno marcado lê do adaptador; turno antigo continua no JSON', async () => {
    await fecharODia(db, s);
    const novo = await s.fechamentoCompleto(r.turno.id);
    assert.deepEqual(novo.caixa.movimentos, await pagamentos.doTurno(db, r.turno.id));
    assert.equal(novo.caixa.movimentos.length, 12);
    assert.deepEqual([novo.caixa.id, novo.caixa.vendas, novo.caixa.correcoes], [r.turno.id, 180, 4]);
    assert.ok(novo.pedidos.some((p) => p.num === r.pedidos.E), 'os pedidos pagos no dia');
    assert.ok(novo.comandas.some((c) => c.numero === r.comanda));
    assert.equal('pagamentosConvenio' in novo.comandas.find((c) => c.numero === r.comanda), false, 'a ligação do convênio com o turno fica só no servidor');
    /* Turno antigo fechado: a página lê o JSON guardado, mesmo que o caixa novo diga outra coisa */
    const id = await turnoAntigo(db);
    const falso = { id: 'm1-0', hora: 1, tipo: 'rapida', ref: 'Venda rápida · Bala', descricao: 'Bala', forma: 'pix', valor: 2, por: 'Ana' };
    await db.query("UPDATE caixas SET aberto = false, fechado_em = now(), dados = dados || jsonb_build_object('movimentos', $2::jsonb) WHERE id = $1", [id, JSON.stringify([falso])]);
    const antigo = await s.fechamentoCompleto(id);
    assert.deepEqual(antigo.caixa.movimentos, [falso]);
    assert.equal(antigo.caixa.contabilidade, undefined);
  });
});
