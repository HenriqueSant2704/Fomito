// Fase 2 do caixa novo ("a troca"): sessão da gaveta, vendas, bolsas, repasses, correção e migração.
// Critérios de aceite do plano do Lucas (seção 11) cobertos aqui: 1, 2, 3, 5, 6, 9 e 10.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, ADMIN, ATENDENTE, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('caixa novo · fase 2 (a troca) com os caixas do restaurante', { skip: pular }, async (t) => {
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
  const conta = async (papel) => (await lista()).find((k) => k.papel === papel);
  const porNome = async (nome) => (await lista()).find((k) => k.nome === nome);
  const saldo = async (papel) => (await conta(papel)).saldo;
  const saldoDe = async (nome) => (await porNome(nome)).saldo;
  const somaConfere = async () => assert.deepEqual(await mov.conferir(), [], 'saldo guardado = soma dos movimentos');
  const movsDe = async (papel) => (await db.query(`SELECT m.*, k.papel, cat.codigo FROM caixa_movimentos m JOIN caixa_contas k ON k.id = m.caixa
    LEFT JOIN caixa_categorias cat ON cat.id = m.categoria WHERE k.papel = $1 ORDER BY m.id`, [papel])).rows;
  const movsNome = async (nome) => (await db.query(`SELECT m.*, cat.codigo FROM caixa_movimentos m JOIN caixa_contas k ON k.id = m.caixa
    LEFT JOIN caixa_categorias cat ON cat.id = m.categoria WHERE k.nome = $1 ORDER BY m.id`, [nome])).rows;
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  const entrega = async (total, taxa, pag, motoboy = 'Leo') => (await db.query(`INSERT INTO pedidos (modo, status, dados, total) VALUES ('entrega', 'rota', $1, $2) RETURNING num`,
    [{ modo: 'entrega', cliente: 'João', taxa, motoboy, itens: [], pag }, total])).rows[0].num;

  /* Pré-requisitos: cofre com dinheiro (saldo inicial) */
  const cofre = await conta('cofre');
  await contas.salvar(cofre.id, { nome: cofre.nome, tipo: cofre.tipo, saldoInicial: 50000 }, 'Dono');

  await t.test('abrir a gaveta abre o dia da loja; diferença pede motivo e vira ajuste', async () => {
    await vaiFalhar(() => abrirGaveta(s, 100), 400, /motivo/);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM caixas')).rows[0].n, 0, 'deu erro: o dia não abriu');
    const r = await abrirGaveta(s, 100, { motivo: 'Troco que o dono deixou' });
    assert.equal(r.novoDia, true);
    assert.equal(r.abertura.esperado, 0);
    assert.equal(r.abertura.contado, 10000);
    assert.equal(await saldo('gaveta'), 10000);
    const ajustes = (await movsDe('gaveta')).filter((m) => m.origem === 'ajuste_abertura');
    assert.equal(ajustes.length, 1);
    assert.equal(ajustes[0].direcao, 'entrada');
    assert.equal(ajustes[0].codigo, 'diferenca');
    await vaiFalhar(() => s.abrirCaixas({ caixas: [{ id: cofre.id, contado: 0 }] }, 'Ana'), 409, /sempre aberto/);
  });

  await t.test('critério 2: não abre duas sessões no mesmo caixa, nem com dois cliques ao mesmo tempo', async () => {
    const g = await conta('gaveta');
    await vaiFalhar(() => abrirGaveta(s, 100), 409, /já está aberto/);
    const extra = await contas.salvar(null, { nome: 'Teste Duplo', tipo: 'entregador' }, 'Dono');
    const tentar = () => db.tx(async (c) => sessoes.abrir(c, await mov.travarCaixa(c, extra.id), { contado: 0, por: 'X', dia: '2026-12-01' }));
    const r = await Promise.allSettled([tentar(), tentar(), tentar()]);
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM caixa_sessoes WHERE caixa = $1 AND aberta', [extra.id])).rows[0].n, 1);
    await db.tx(async (c) => sessoes.fechar(c, await mov.travarCaixa(c, extra.id), { contado: 0, por: 'X' }));
    assert.ok(g);
  });

  let rapidaPix;
  await t.test('venda rápida sem escolher o caixa: dinheiro na gaveta, Pix no banco (o caixa que recebe cada um)', async () => {
    await s.vendaRapida({ descricao: 'Bala', forma: 'dinheiro', valor: 5, recebido: 10 }, 'Ana');
    rapidaPix = await s.vendaRapida({ descricao: 'Refri', forma: 'pix', valor: 8 }, 'Ana');
    assert.equal(rapidaPix.caixa, (await conta('banco')).id, 'o pagamento guarda em qual caixa entrou');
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
    /* Escolher um caixa que não recebe a forma é recusado (e nada entra) */
    const gId = (await conta('gaveta')).id;
    await vaiFalhar(() => s.vendaRapida({ descricao: 'X', forma: 'pix', valor: 1, caixa: gId }, 'Ana'), 400, /não recebe Pix/);
    await somaConfere();
  });

  await t.test('passar dinheiro: sempre com origem e destino; o atendente só entre os caixas liberados para ele', async () => {
    const g = await conta('gaveta');
    await vaiFalhar(() => repasses.repassarTela({ origem: g.id, destino: cofre.id, valor: 3000 }, ATENDENTE), 403, /Cofre/);
    await contas.salvar(cofre.id, { nome: cofre.nome, tipo: cofre.tipo, atendente: true }, 'Dono');
    await repasses.repassarTela({ origem: g.id, destino: cofre.id, valor: 3000, descricao: 'Levar ao cofre' }, ATENDENTE);
    assert.equal(await saldo('gaveta'), 7500);
    assert.equal(await saldo('cofre'), 53000);
    await repasses.repassarTela({ origem: cofre.id, destino: g.id, valor: 1000, descricao: 'Trazer troco' }, ATENDENTE);
    assert.equal(await saldo('gaveta'), 8500);
    assert.equal(await saldo('cofre'), 52000);
    await vaiFalhar(() => repasses.repassarTela({ origem: g.id, destino: cofre.id, valor: 100000 }, ATENDENTE), 409, /suficiente/);
  });

  await t.test('caixa do motoboy criado pelo restaurante: abre com troco vindo do cofre, a entrega entra nele com a taxa à parte', async () => {
    await contas.salvar(null, { nome: 'Caixa do Leo', tipo: 'entregador', recebe: ['dinheiro', 'cartao'], usuarios: ['Leo'] }, 'Dono');
    const leo = await porNome('Caixa do Leo');
    assert.equal(leo.controlaSessao, true);
    /* Sem dizer de onde vem o troco: recusa */
    await vaiFalhar(() => s.abrirCaixas({ caixas: [{ id: leo.id, contado: 0, troco: { valor: 20 } }] }, 'Ana'), 400, /de qual caixa/);
    const r = await s.abrirCaixas({ caixas: [{ id: leo.id, contado: 0, troco: { de: cofre.id, valor: 20 } }] }, 'Ana');
    assert.equal(r.novoDia, false, 'entra no dia que já está aberto');
    assert.equal(await saldoDe('Caixa do Leo'), 2000);
    assert.equal(await saldo('cofre'), 50000);
    const p = await entrega(30, 5, 'dinheiro');
    await s.concluirEntrega(p, { forma: 'dinheiro', recebido: 50 }, 'Leo'); // sem escolher: o caixa dele
    assert.equal(await saldoDe('Caixa do Leo'), 5000);
    assert.deepEqual((await movsNome('Caixa do Leo')).filter((m) => m.origem === 'venda').map((m) => [m.codigo, Number(m.valor)]), [['venda_delivery', 2500], ['taxa_entrega', 500]]);
    /* Pix: o caixa dele não recebe Pix, vai para o banco */
    await s.concluirEntrega(await entrega(20, 5, 'pix'), { forma: 'pix' }, 'Leo');
    assert.equal(await saldo('banco'), 2800);
  });

  await t.test('a maquininha do motoboy descarregou: ele escolhe o caixa do garçom e o cartão entra lá', async () => {
    await contas.salvar(null, { nome: 'Caixa da Bia', tipo: 'entregador', recebe: ['dinheiro', 'cartao'], usuarios: ['Bia'] }, 'Dono');
    const bia = await porNome('Caixa da Bia');
    const p = await entrega(40, 0, 'credito');
    await vaiFalhar(() => s.concluirEntrega(p, { forma: 'credito', caixa: bia.id }, 'Leo'), 409, /fechado/);
    await s.abrirCaixas({ caixas: [{ id: bia.id, contado: 0 }] }, 'Ana');
    await s.concluirEntrega(p, { forma: 'credito', caixa: bia.id }, 'Leo');
    const v = (await movsNome('Caixa da Bia')).find((m) => m.origem === 'venda');
    assert.equal(v.forma, 'credito');
    assert.equal(Number(v.valor), 4000);
    assert.equal(await saldoDe('Caixa do Leo'), 5000, 'nada no caixa do Leo');
    const k = (await ponte.resumoDoDia()).caixas.find((x) => x.id === bia.id);
    assert.equal(k.saldos.cartao, 4000);
    assert.equal(k.saldos.dinheiro, 0);
  });

  await t.test('fechar um caixa é individual: conta o dinheiro, o resto vai para a gaveta com origem e destino', async () => {
    const leo = await porNome('Caixa do Leo');
    const g = await conta('gaveta');
    await vaiFalhar(() => s.fecharUmCaixa({ caixa: leo.id, contado: 48 }, 'Ana'), 400, /motivo/);
    const f = await s.fecharUmCaixa({ caixa: leo.id, contado: 48, obs: 'Deu troco errado', levar: { destino: g.id, valor: 28 } }, 'Ana');
    assert.equal(f.diferenca, -200);
    assert.equal(f.fechouDia, false, 'ainda tem caixa aberto: o dia continua');
    assert.equal(await saldoDe('Caixa do Leo'), 2000);
    assert.equal(await saldo('gaveta'), 8500 + 2800);
    const falta = (await movsNome('Caixa do Leo')).find((m) => m.origem === 'ajuste_fechamento');
    assert.equal(falta.direcao, 'saida');
    assert.equal(Number(falta.valor), 200);
    await vaiFalhar(() => s.fecharUmCaixa({ caixa: leo.id, contado: 20 }, 'Ana'), 409, /já está fechado/);
    /* Fechado, não recebe */
    const p = await entrega(10, 0, 'dinheiro');
    await vaiFalhar(() => s.concluirEntrega(p, { forma: 'dinheiro', recebido: 10, caixa: leo.id }, 'Leo'), 409, /fechado/);
    await db.query("UPDATE pedidos SET status = 'cancelado' WHERE num = $1", [p]);
    await somaConfere();
  });

  await t.test('cartão do caixa: confere com o extrato e vai para a maquininha no fechamento', async () => {
    const bia = await porNome('Caixa da Bia');
    const maq = await conta('maquininha');
    await vaiFalhar(() => s.fecharUmCaixa({ caixa: bia.id, contado: 0 }, 'Ana'), 400, /crédito/);
    await vaiFalhar(() => s.fecharUmCaixa({ caixa: bia.id, contado: 0, credito: 30, debito: 0 }, 'Ana'), 400, /maquininha não bateu/i);
    const f = await s.fecharUmCaixa({ caixa: bia.id, contado: 0, credito: 40, debito: 0, outrosPara: maq.id }, 'Ana');
    assert.equal(f.diferenca, 0);
    assert.equal(f.dados.outros.credito, 4000);
    assert.equal(await saldoDe('Caixa da Bia'), 0);
    assert.equal(await saldo('maquininha'), 4000);
    const rep = (await movsDe('maquininha')).find((m) => m.origem === 'repasse');
    assert.equal(rep.forma, 'credito');
  });

  await t.test('corrigir um pagamento cancela o lançamento e lança o certo, ligados', async () => {
    const antes = await saldo('gaveta');
    await s.corrigirMovimento(rapidaPix.id, { forma: 'dinheiro', valor: 8, recebido: 10 }, { motivo: 'Foi em dinheiro' }, 'Ana');
    assert.equal(await saldo('banco'), 2000);
    assert.equal(await saldo('gaveta'), antes + 800);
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
    const p = { caixas: String(g.id), periodo: 'personalizado', de: somarDias(dia(), -2), ate: dia() };
    const com = await mov.listar(p, ADMIN);
    const sem = await mov.listar({ ...p, ignorarRepasses: '1' }, ADMIN);
    assert.ok(sem.itens.length < com.itens.length);
    assert.notEqual(sem.totais.saidas, com.totais.saidas);
    assert.equal(await saldo('gaveta'), g.saldo);
  });

  await t.test('o último caixa só fecha com pedidos e mesas encerrados, e encerra o dia da loja', async () => {
    const { rows: [{ num: p }] } = await db.query("INSERT INTO pedidos (modo, status, dados, total) VALUES ('local', 'preparo', $1, 10) RETURNING num", [{ modo: 'local', cliente: 'X', itens: [] }]);
    await vaiFalhar(() => fecharGaveta(s, { contado: 1, obs: 'x' }), 409, new RegExp(`#${p}`));
    await db.query("UPDATE pedidos SET status = 'cancelado' WHERE num = $1", [p]);
  });

  await t.test('critério 3: fechar com diferença gera um ajuste só, no sentido certo, e o saldo vira o contado; leva ao cofre', async () => {
    const esperado = await saldo('gaveta');
    const contado = esperado - 100;
    await vaiFalhar(() => fecharGaveta(s, { contado: contado / 100 }), 400, /motivo/);
    await vaiFalhar(() => fecharGaveta(s, { contado: contado / 100, obs: 'x', cedulas: { 50: 1 } }), 400, /cédulas/);
    const f = await fecharGaveta(s, { contado: contado / 100, obs: 'Faltou R$ 1', levar: { destino: cofre.id, valor: 60 } });
    assert.equal(f.diferenca, -100);
    assert.equal(f.fechouDia, true);
    const ajustes = (await movsDe('gaveta')).filter((m) => m.origem === 'ajuste_fechamento');
    assert.equal(ajustes.length, 1);
    assert.equal(ajustes[0].direcao, 'saida');
    assert.equal(Number(ajustes[0].valor), 100);
    assert.equal(await saldo('gaveta'), contado - 6000);
    const g = await conta('gaveta');
    assert.equal((await db.query('SELECT count(*)::int AS n FROM caixa_sessoes WHERE caixa = $1 AND aberta', [g.id])).rows[0].n, 0);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM caixas WHERE aberto')).rows[0].n, 0, 'o dia da loja terminou');
    await somaConfere();
  });

  await t.test('critério 9 (mudou a pedido do Miguel, 11/12): saída na gaveta fechada entra fora de sessão e muda o "deveria ter" da abertura', async () => {
    const g = await conta('gaveta');
    const cats = await require('../src/caixa/categorias').listar();
    const m = await mov.lancarManual({ caixa: g.id, direcao: 'saida', valor: 100, categoria: cats.find((k) => k.nome === 'Embalagens').id }, ADMIN);
    assert.equal(m.sessao, null);
    assert.equal(m.detalhes?.caixaFechado, true);
    assert.equal(await saldo('gaveta'), g.saldo - 100);
    await somaConfere();
  });

  await t.test('a próxima abertura já sabe quanto ficou em cada caixa: sem diferença, sem ajuste', async () => {
    const g = await conta('gaveta');
    const leo = await porNome('Caixa do Leo');
    const r = await s.abrirCaixas({ caixas: [{ id: g.id, contado: g.saldo / 100 }, { id: leo.id, contado: 20, troco: { de: g.id, valor: 5 } }] }, 'Ana');
    assert.equal(r.novoDia, true);
    assert.deepEqual(r.abertos.map((x) => x.abertura.diferenca), [0, 0]);
    assert.equal(await saldoDe('Caixa do Leo'), 2500);
    assert.equal(await saldo('gaveta'), g.saldo - 500);
    const resumo = await ponte.resumoDoDia();
    const rg = resumo.caixas.find((k) => k.id === g.id);
    assert.equal(rg.sessao.abriuCom, g.saldo);
    assert.equal(resumo.caixas.find((k) => k.id === leo.id).sessao.troco.valor, 500);
    await somaConfere();
  });

  await t.test('excluir: sem histórico apaga; com histórico desativa; com saldo ou aberto recusa', async () => {
    const novo = await contas.salvar(null, { nome: 'Caixa sem uso', tipo: 'outro' }, 'Dono');
    assert.deepEqual(await contas.excluir(novo.id, 'Dono'), { apagado: true, nome: 'Caixa sem uso' });
    assert.equal(await porNome('Caixa sem uso'), undefined);
    const leo = await porNome('Caixa do Leo');
    await vaiFalhar(() => contas.excluir(leo.id, 'Dono'), 409, /aberto/);
    const bia = await porNome('Caixa da Bia');
    const r = await contas.excluir(bia.id, 'Dono');
    assert.equal(r.desativado, true);
    assert.equal((await porNome('Caixa da Bia')).ativo, false);
    assert.ok((await movsNome('Caixa da Bia')).length > 0, 'o histórico continua');
    assert.ok(!(await ponte.caixasParaReceber()).some((k) => k.id === bia.id), 'desativado sai das escolhas');
    await vaiFalhar(() => contas.excluir(cofre.id, 'Dono'), 409, /saldo/);
  });

  await t.test('o garçom e o motoboy veem os caixas abertos que recebem e os deles', async () => {
    const receber = await ponte.caixasParaReceber();
    assert.ok(receber.some((k) => k.nome === 'Caixa do Leo'));
    const meus = await ponte.caixasDaPessoa('leo');
    assert.deepEqual(meus.map((k) => k.nome), ['Caixa do Leo']);
    assert.equal(meus[0].aberto, true);
    const padrao = require('../public/compartilhado/js/caixas-receber.js').padrao;
    assert.equal(padrao(receber, 'dinheiro', 'Leo').nome, 'Caixa do Leo');
    assert.equal(padrao(receber, 'dinheiro', 'Ana').nome, 'Gaveta do balcão');
    assert.equal(padrao(receber, 'pix', 'Leo').nome, 'Conta Pix / Banco');
  });

  await t.test('critério 10: nada é apagado; abertura, fechamento e cancelamentos ficam na auditoria', async () => {
    const { rows } = await db.query("SELECT acao, count(*)::int AS n FROM caixa_auditoria GROUP BY acao");
    const n = Object.fromEntries(rows.map((x) => [x.acao, x.n]));
    assert.ok(n.abrir >= 3 && n.fechar >= 2 && n.cancelar >= 3 && n.repassar >= 4 && n.excluir === 1 && n.desativar === 1);
  });
});

test('caixas do restaurante · loja nova (Caixa 1 que recebe tudo e Cofre)', { skip: pular }, async (t) => {
  const db = await zerar({ lojaNova: true });
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const contas = require('../src/caixa/contas');
  const mov = require('../src/caixa/movimentos');
  const lista = async () => (await contas.listar(ADMIN)).contas;

  await t.test('loja nova começa só com o Caixa 1 e o Cofre', async () => {
    assert.deepEqual((await lista()).map((k) => k.nome), ['Caixa 1', 'Cofre']);
    const c1 = (await lista())[0];
    assert.deepEqual(c1.recebe, ['dinheiro', 'cartao', 'pix']);
    assert.equal(c1.controlaSessao, true);
    await assert.rejects(contas.excluir(c1.id, 'Dono'), /pelo menos um caixa/);
  });

  await t.test('tudo num caixa só: o deveria ter é só o dinheiro; cartão e Pix ficam à parte', async () => {
    const c1 = (await lista())[0];
    await s.abrirCaixas({ caixas: [{ id: c1.id, contado: 50, motivo: 'Troco inicial' }] }, 'Ana');
    await s.vendaRapida({ descricao: 'Refri', forma: 'dinheiro', valor: 10, recebido: 10 }, 'Ana');
    await s.vendaRapida({ descricao: 'Suco', forma: 'pix', valor: 7 }, 'Ana');
    await s.vendaRapida({ descricao: 'Lanche', forma: 'debito', valor: 25 }, 'Ana');
    const k = (await lista())[0];
    assert.equal(k.saldo, 6000 + 700 + 2500);
    assert.deepEqual(k.saldos, { dinheiro: 6000, cartao: 2500, pix: 700, outros: 0 });
    /* Saída de dinheiro maior que o dinheiro (mesmo com cartão no caixa) é recusada */
    const cats = await require('../src/caixa/categorias').listar();
    await assert.rejects(mov.lancarManual({ caixa: k.id, direcao: 'saida', valor: 7000, categoria: cats.find((x) => x.nome === 'Embalagens').id }, ADMIN), /dinheiro suficiente/);
    const f = await s.fecharUmCaixa({ caixa: k.id, contado: 60, credito: 0, debito: 25 }, 'Ana');
    assert.equal(f.esperado, 6000);
    assert.equal(f.diferenca, 0);
    assert.equal(f.fechouDia, true);
    /* Sem caixa para o cartão e o Pix: ficam no Caixa 1; a próxima abertura conta só o dinheiro */
    const r = await s.abrirCaixas({ caixas: [{ id: k.id, contado: 60 }] }, 'Ana');
    assert.equal(r.abertos[0].abertura.esperado, 6000);
    assert.equal(r.abertos[0].abertura.diferenca, 0);
    assert.deepEqual(await mov.conferir(), []);
    assert.ok(db);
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
  await t.test('o cofre começa do zero; o passado (Pix, cartão, sangria) fica no Histórico desativado', async () => {
    assert.equal(k('gaveta').nome, 'Caixa 1');
    assert.equal(Number(k('cofre').saldo), 0);
    assert.equal(k('historico').ativo, false);
    assert.deepEqual(await mov.conferir(), []);
  });
  await t.test('a bolsa do motoboy migra com o troco e o pagamento em dinheiro', async () => {
    const leo = contas.find((x) => x.papel === 'bolsa' && x.pessoa === 'Leo');
    assert.equal(Number(leo.saldo), 5000);
    const vendas = (await db.query("SELECT valor FROM caixa_movimentos WHERE caixa = $1 AND origem = 'venda'", [leo.id])).rows;
    assert.equal(vendas.reduce((s, x) => s + Number(x.valor), 0), 3000);
    /* Depois da migração, a bolsa vira um caixa comum: recebe dinheiro e é o caixa do Leo */
    const depois = (await db.query('SELECT recebe, usuarios FROM caixa_contas WHERE id = $1', [leo.id])).rows[0];
    assert.deepEqual(depois, { recebe: ['dinheiro'], usuarios: ['Leo'] });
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
