// Fase 2 do caixa novo ("a troca"): sessão da gaveta, vendas, bolsas, repasses, correção e migração.
// Critérios de aceite do plano do Lucas (seção 11) cobertos aqui: 1, 2, 3, 5, 6, 9 e 10.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, ADMIN, ATENDENTE, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('caixa novo · fase 2 (a troca)', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const mov = require('../src/caixa/movimentos');
  const contas = require('../src/caixa/contas');
  const sessoes = require('../src/caixa/sessoes');
  const ponte = require('../src/caixa/ponte');
  const { dia, somarDias } = require('../src/caixa/dinheiro');
  const repasses = require('../src/caixa/repasses');

  const lista = async () => (await contas.listar(ADMIN)).contas;
  const conta = async (papel, pessoa) => (await lista()).find((k) => k.papel === papel && (!pessoa || k.pessoa === pessoa));
  const saldo = async (papel, pessoa) => (await conta(papel, pessoa)).saldo;
  const somaConfere = async () => assert.deepEqual(await mov.conferir(), [], 'saldo guardado = soma dos movimentos');
  const movsDe = async (papel) => (await db.query(`SELECT m.*, k.papel, cat.codigo FROM caixa_movimentos m JOIN caixa_contas k ON k.id = m.caixa
    LEFT JOIN caixa_categorias cat ON cat.id = m.categoria WHERE k.papel = $1 ORDER BY m.id`, [papel])).rows;
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };

  /* Pré-requisitos: cofre com dinheiro (saldo inicial) */
  const cofre = await conta('cofre');
  await contas.salvar(cofre.id, { nome: cofre.nome, tipo: cofre.tipo, saldoInicial: 50000 }, 'Dono');

  await t.test('abrir o caixa abre a sessão da gaveta; diferença pede motivo e vira ajuste', async () => {
    await vaiFalhar(() => s.abrirCaixa({ contado: 100 }, 'Ana'), 400, /motivo/);
    const r = await s.abrirCaixa({ contado: 100, motivo: 'Troco que o dono deixou' }, 'Ana');
    assert.equal(r.abertura.esperado, 0);
    assert.equal(r.abertura.contado, 10000);
    assert.equal(await saldo('gaveta'), 10000);
    const ajustes = (await movsDe('gaveta')).filter((m) => m.origem === 'ajuste_abertura');
    assert.equal(ajustes.length, 1);
    assert.equal(ajustes[0].direcao, 'entrada');
    assert.equal(ajustes[0].codigo, 'diferenca');
  });

  await t.test('critério 2: não abre duas sessões no mesmo caixa, nem com dois cliques ao mesmo tempo', async () => {
    const g = await conta('gaveta');
    await vaiFalhar(() => db.tx(async (c) => sessoes.abrir(c, await mov.travarCaixa(c, g.id), { contado: 10000, por: 'X', dia: '2026-12-01' })), 409, /já está aberto/);
    const motoboy = await db.tx((c) => ponte.bolsa(c, 'motoboy', 'Teste Duplo'));
    const tentar = () => db.tx(async (c) => sessoes.abrir(c, await mov.travarCaixa(c, motoboy.id), { contado: 0, por: 'X', dia: '2026-12-01' }));
    const r = await Promise.allSettled([tentar(), tentar(), tentar()]);
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM caixa_sessoes WHERE caixa = $1 AND aberta', [motoboy.id])).rows[0].n, 1);
    await db.tx(async (c) => sessoes.fechar(c, await mov.travarCaixa(c, motoboy.id), { contado: 0, por: 'X' }));
  });

  let rapidaPix;
  await t.test('venda rápida: dinheiro na gaveta, Pix no banco, categoria Revenda; desfazer cancela', async () => {
    await s.vendaRapida({ descricao: 'Bala', forma: 'dinheiro', valor: 5, recebido: 10 }, 'Ana');
    rapidaPix = await s.vendaRapida({ descricao: 'Refri', forma: 'pix', valor: 8 }, 'Ana');
    assert.equal(await saldo('gaveta'), 10500); // entra só o valor, o troco não aparece
    assert.equal(await saldo('banco'), 800);
    const v = (await movsDe('gaveta')).find((m) => m.origem === 'venda');
    assert.equal(v.codigo, 'revenda');
    const errada = await s.vendaRapida({ descricao: 'Chiclete', forma: 'dinheiro', valor: 2, recebido: 2 }, 'Ana');
    assert.equal(await saldo('gaveta'), 10700);
    await s.desfazerVendaRapida(errada.id, { motivo: 'Lançou duas vezes' }, 'Ana');
    assert.equal(await saldo('gaveta'), 10500);
    const cancelada = (await movsDe('gaveta')).find((m) => m.status === 'cancelado');
    assert.match(cancelada.cancelado.motivo, /duas vezes/);
    await somaConfere();
  });

  await t.test('levar ao cofre e trazer troco são repasses entre a gaveta e o cofre', async () => {
    await s.movimentoCaixa({ tipo: 'sangria', valor: 30 }, 'Ana', ATENDENTE);
    assert.equal(await saldo('gaveta'), 7500);
    assert.equal(await saldo('cofre'), 53000);
    await s.movimentoCaixa({ tipo: 'suprimento', valor: 10 }, 'Ana', ATENDENTE);
    assert.equal(await saldo('gaveta'), 8500);
    assert.equal(await saldo('cofre'), 52000);
    const reps = (await movsDe('cofre')).filter((m) => m.origem === 'repasse');
    assert.equal(reps.length, 2);
    await vaiFalhar(() => s.movimentoCaixa({ tipo: 'sangria', valor: 1000 }, 'Ana', ATENDENTE), 409, /saldo suficiente/);
  });

  await t.test('bolsa do motoboy: troco sai da gaveta, entrega entra na bolsa com a taxa à parte, conferir passa para a gaveta', async () => {
    await s.trocoBolsa({ nome: 'Leo', fundo: 20, tipo: 'motoboy' }, 'Ana');
    assert.equal(await saldo('bolsa', 'Leo'), 2000);
    assert.equal(await saldo('gaveta'), 6500);
    const { rows: [p] } = await db.query(`INSERT INTO pedidos (modo, status, dados, total) VALUES ('entrega', 'rota', $1, 30) RETURNING num`,
      [{ modo: 'entrega', cliente: 'João', taxa: 5, motoboy: 'Leo', itens: [], pag: 'dinheiro' }]);
    await s.concluirEntrega(p.num, { forma: 'dinheiro', recebido: 50 }, 'Leo');
    assert.equal(await saldo('bolsa', 'Leo'), 5000);
    const daBolsa = await movsDe('bolsa');
    assert.deepEqual(daBolsa.filter((m) => m.origem === 'venda').map((m) => [m.codigo, Number(m.valor)]), [['venda_delivery', 2500], ['taxa_entrega', 500]]);
    /* Pix da entrega vai direto para o banco */
    const { rows: [p2] } = await db.query(`INSERT INTO pedidos (modo, status, dados, total) VALUES ('entrega', 'rota', $1, 20) RETURNING num`,
      [{ modo: 'entrega', cliente: 'Maria', taxa: 5, motoboy: 'Leo', itens: [], pag: 'pix' }]);
    await s.concluirEntrega(p2.num, { forma: 'pix' }, 'Leo');
    assert.equal(await saldo('banco'), 2800);
    /* Não fecha o caixa com a bolsa a conferir */
    await vaiFalhar(() => s.fecharCaixa({ contado: 65 }, 'Ana'), 409, /bolsa de: Leo/);
    /* Conferir: contou R$ 48 (faltou 2), fica o troco de R$ 20 e R$ 28 vão para a gaveta */
    await vaiFalhar(() => s.fecharBolsa({ nome: 'Leo', tipo: 'motoboy', contado: 48 }, 'Ana'), 400, /observação/);
    const f = await s.fecharBolsa({ nome: 'Leo', tipo: 'motoboy', contado: 48, obs: 'Deu troco errado' }, 'Ana');
    assert.equal(f.passouGaveta, 28);
    assert.equal(await saldo('bolsa', 'Leo'), 2000);
    assert.equal(await saldo('gaveta'), 9300);
    const falta = (await movsDe('bolsa')).find((m) => m.origem === 'ajuste_fechamento');
    assert.equal(falta.direcao, 'saida');
    assert.equal(Number(falta.valor), 200);
    await somaConfere();
  });

  await t.test('corrigir um pagamento cancela o lançamento e lança o certo, ligados', async () => {
    await s.corrigirMovimento(rapidaPix.id, { forma: 'dinheiro', valor: 8, recebido: 10 }, { motivo: 'Foi em dinheiro' }, 'Ana');
    assert.equal(await saldo('banco'), 2000);
    assert.equal(await saldo('gaveta'), 10100);
    const novo = (await movsDe('gaveta')).find((m) => m.substitui);
    const antigo = (await db.query('SELECT status FROM caixa_movimentos WHERE id = $1', [novo.substitui])).rows[0];
    assert.equal(antigo.status, 'cancelado');
    await somaConfere();
  });

  await t.test('critério 5: repasse gera dois movimentos iguais e opostos, o consolidado não muda e cancelar cancela os dois', async () => {
    const banco = await conta('banco');
    const total = async () => (await contas.listar(ADMIN)).total;
    const antes = await total();
    const r = await repasses.repassarTela({ origem: cofre.id, destino: banco.id, valor: 10000, descricao: 'Depósito', chave: 'dep-1' }, ADMIN);
    const de2 = await repasses.repassarTela({ origem: cofre.id, destino: banco.id, valor: 10000, chave: 'dep-1' }, ADMIN); // clique duplo
    assert.equal(de2.repetido, true);
    assert.equal(r.saida.valor, r.entrada.valor);
    assert.equal(await total(), antes);
    await vaiFalhar(() => repasses.repassarTela({ origem: cofre.id, destino: banco.id, valor: 100 }, ATENDENTE), 403);
    await mov.cancelar(r.entrada.id, { motivo: 'Depósito não foi feito' }, ADMIN);
    const lados = (await db.query('SELECT status FROM caixa_movimentos WHERE repasse = $1', [r.id])).rows;
    assert.deepEqual(lados.map((x) => x.status), ['cancelado', 'cancelado']);
    assert.equal(await total(), antes);
  });

  await t.test('critério 6: "Ignorar repasses" muda a lista e os totais, nunca o saldo', async () => {
    const g = await conta('gaveta');
    /* O dia do caixa pode ser o de ontem (de madrugada o turno ainda é o da noite anterior) */
    const p = { caixas: String(g.id), periodo: 'personalizado', de: somarDias(dia(), -2), ate: dia() };
    const com = await mov.listar(p, ADMIN);
    const sem = await mov.listar({ ...p, ignorarRepasses: '1' }, ADMIN);
    assert.ok(sem.itens.length < com.itens.length);
    assert.notEqual(sem.totais.saidas, com.totais.saidas);
    assert.equal(await saldo('gaveta'), g.saldo);
  });

  await t.test('critério 3: fechar com diferença gera um ajuste só, no sentido certo, e o saldo vira o contado; leva ao cofre', async () => {
    const esperado = await saldo('gaveta'); // 101,00
    await vaiFalhar(() => s.fecharCaixa({ contado: 100 }, 'Ana'), 400, /observação/);
    await vaiFalhar(() => s.fecharCaixa({ contado: 100, obs: 'x', cedulas: { 50: 1 } }, 'Ana'), 400, /cédulas/);
    const f = await s.fecharCaixa({ contado: 100, obs: 'Faltou R$ 1', cedulas: { 50: 1, 20: 2, 10: 1 }, levarCofre: 60 }, 'Ana');
    assert.equal(f.caixaNovo.diferenca, 10000 - esperado);
    const ajustes = (await movsDe('gaveta')).filter((m) => m.origem === 'ajuste_fechamento');
    assert.equal(ajustes.length, 1);
    assert.equal(ajustes[0].direcao, 'saida');
    assert.equal(Number(ajustes[0].valor), esperado - 10000);
    assert.equal(await saldo('gaveta'), 4000); // contou 100, levou 60 ao cofre
    const g = await conta('gaveta');
    assert.equal((await db.query('SELECT count(*)::int AS n FROM caixa_sessoes WHERE caixa = $1 AND aberta', [g.id])).rows[0].n, 0);
    await somaConfere();
  });

  await t.test('critério 9: lançamento manual na gaveta fechada é recusado', async () => {
    const g = await conta('gaveta');
    const cats = await require('../src/caixa/categorias').listar();
    await vaiFalhar(() => mov.lancarManual({ caixa: g.id, direcao: 'saida', valor: 100, categoria: cats.find((k) => k.nome === 'Embalagens').id }, ADMIN), 409, /fechado/);
  });

  await t.test('a próxima abertura já sabe quanto ficou: sem diferença, sem ajuste; a bolsa continua com o troco', async () => {
    const r = await s.abrirCaixa({ contado: 40, motoboys: { Leo: 25 } }, 'Ana');
    assert.equal(r.abertura.esperado, 4000);
    assert.equal(r.abertura.diferenca, 0);
    assert.equal(await saldo('bolsa', 'Leo'), 2500); // tinha 20, pegou mais 5 da gaveta
    assert.equal(await saldo('gaveta'), 3500);
    const resumo = await ponte.resumoDoDia();
    assert.equal(resumo.gaveta.sessao.abriuCom, 4000);
    assert.equal(resumo.gaveta.saldo, 3500);
    assert.equal(resumo.bolsas.find((b) => b.pessoa === 'Leo').troco, 2500);
    await somaConfere();
  });

  await t.test('critério 10: nada é apagado; abertura, fechamento e cancelamentos ficam na auditoria', async () => {
    const { rows } = await db.query("SELECT acao, count(*)::int AS n FROM caixa_auditoria GROUP BY acao");
    const n = Object.fromEntries(rows.map((x) => [x.acao, x.n]));
    assert.ok(n.abrir >= 3 && n.fechar >= 2 && n.cancelar >= 3 && n.repassar >= 4);
  });
});

test('caixa novo · migração dos caixas antigos', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const mov = require('../src/caixa/movimentos');
  /* Refaz o banco do caixa novo, agora com caixas antigos para migrar */
  await db.query('DROP TABLE IF EXISTS caixa_marcos, caixa_auditoria, caixa_movimentos, caixa_repasses, caixa_sessoes, caixa_categorias, caixa_contas CASCADE');
  await db.query(require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'schema.sql'), 'utf8'));
  const dia1 = new Date('2026-11-28T21:00:00Z').getTime();
  const dia2 = new Date('2026-11-29T21:00:00Z').getTime();
  const fechado = {
    abertoEm: dia1, por: 'Ana', fundo: 100, dia: '2026-11-28', dias: ['2026-11-28'],
    motoboys: { Leo: { fundo: 20, definidoEm: dia1, fechamento: { em: dia1 + 5 * 3600e3, por: 'Ana', contado: 50, esperado: 50, obs: '' } } },
    garcons: {},
    movimentos: [
      { id: 'm1', hora: dia1 + 3600e3, tipo: 'balcao', forma: 'dinheiro', valor: 25, recebido: 30, troco: 5, ref: 'Balcão #1', por: 'Ana', pedido: 1 },
      { id: 'm2', hora: dia1 + 3700e3, tipo: 'entrega', forma: 'dinheiro', valor: 30, recebido: 50, troco: 20, ref: 'Entrega #2', por: 'Leo', pedido: 2 },
      { id: 'm3', hora: dia1 + 3800e3, tipo: 'comanda', forma: 'pix', valor: 40, ref: 'Mesa 01', por: 'Ana', comanda: 2001 },
      { id: 'm4', hora: dia1 + 3900e3, tipo: 'sangria', forma: 'dinheiro', valor: 50, ref: 'Cofre', por: 'Ana' },
    ],
    fechadoEm: dia1 + 6 * 3600e3, fechadoPor: 'Ana', contado: 74, esperado: 75, obs: 'Faltou 1',
  };
  const aberto = { abertoEm: dia2, por: 'Ana', fundo: 70, dia: '2026-11-29', dias: ['2026-11-29'], motoboys: { Leo: { fundo: 50, definidoEm: dia2 } }, garcons: {},
    movimentos: [{ id: 'm9', hora: dia2 + 600e3, tipo: 'rapida', forma: 'dinheiro', valor: 6, recebido: 6, troco: 0, ref: 'Venda rápida · Bala', descricao: 'Bala', por: 'Ana' }] };
  await db.query('INSERT INTO caixas (aberto, dados, aberto_em, fechado_em) VALUES (false, $1, to_timestamp($2 / 1000.0), to_timestamp($3 / 1000.0))', [fechado, dia1, fechado.fechadoEm]);
  const { rows: [ab] } = await db.query('INSERT INTO caixas (aberto, dados, aberto_em) VALUES (true, $1, to_timestamp($2 / 1000.0)) RETURNING id', [aberto, dia2]);
  await require('../src/caixa').preparar();

  const contas = (await db.query('SELECT * FROM caixa_contas')).rows;
  const k = (papel) => contas.find((x) => x.papel === papel);
  await t.test('a gaveta começa com o que ficou no último fechamento (e segue aberta com o caixa de hoje)', async () => {
    assert.equal(Number(k('gaveta').saldo), 7000 + 600);
    const sess = (await db.query('SELECT * FROM caixa_sessoes WHERE caixa = $1 ORDER BY id', [k('gaveta').id])).rows;
    assert.equal(sess.length, 2);
    assert.equal(sess[0].aberta, false);
    assert.equal(Number(sess[0].contado), 7400);
    assert.equal(Number(sess[0].diferenca), -100);
    assert.equal(sess[1].aberta, true);
  });
  await t.test('cofre, banco e maquininha começam do zero; o passado fica no Histórico desativado', async () => {
    for (const p of ['cofre', 'banco', 'maquininha']) assert.equal(Number(k(p).saldo), 0);
    assert.equal(k('historico').ativo, false);
    assert.deepEqual(await mov.conferir(), []);
  });
  await t.test('a bolsa do motoboy migra com o troco e o pagamento em dinheiro', async () => {
    const leo = contas.find((x) => x.papel === 'bolsa' && x.pessoa === 'Leo');
    assert.equal(Number(leo.saldo), 5000);
    const vendas = (await db.query("SELECT valor FROM caixa_movimentos WHERE caixa = $1 AND origem = 'venda'", [leo.id])).rows;
    assert.equal(vendas.reduce((s, x) => s + Number(x.valor), 0), 3000);
  });
  await t.test('roda uma vez só; um pagamento novo no caixa aberto não duplica o que já migrou', async () => {
    assert.equal(await require('../src/caixa/migracao').migrar(), null);
    const s = require('../src/servicos');
    await s.juntarCaixa('Ana'); // o caixa antigo era de 29/11: junta com o de hoje
    const { rows: [sess] } = await db.query("SELECT dados FROM caixa_sessoes WHERE aberta AND caixa = (SELECT id FROM caixa_contas WHERE papel = 'gaveta')");
    assert.equal(sess.dados.dia, require('../src/turno').diaDaLoja());
    await s.vendaRapida({ descricao: 'Água', forma: 'dinheiro', valor: 3, recebido: 3 }, 'Ana');
    const g = (await db.query("SELECT saldo FROM caixa_contas WHERE papel = 'gaveta'")).rows[0];
    assert.equal(Number(g.saldo), 7900);
    assert.ok(ab.id);
    assert.deepEqual(await mov.conferir(), []);
  });
});
