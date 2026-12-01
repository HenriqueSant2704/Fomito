// Fase 3 do caixa novo: revisão do fechamento com versões e trava do mês (seção 6.4 do plano do Lucas).
// Critério de aceite coberto aqui: 4 (revisar o fechamento corrige o ajuste e o saldo dos dias seguintes,
// sem apagar nada, com a versão anterior no histórico) e a trava do mês.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, ADMIN, ATENDENTE, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('caixa novo · fase 3 (revisão e trava do mês)', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const mov = require('../src/caixa/movimentos');
  const contas = require('../src/caixa/contas');
  const sessoes = require('../src/caixa/sessoes');
  const revisao = require('../src/caixa/revisao');
  const travas = require('../src/caixa/travas');
  const categorias = require('../src/caixa/categorias');
  const { dia } = require('../src/caixa/dinheiro');

  const conta = async (papel) => (await contas.listar(ADMIN)).contas.find((k) => k.papel === papel);
  const saldo = async (papel) => (await conta(papel)).saldo;
  const somaConfere = async () => assert.deepEqual(await mov.conferir(), [], 'saldo guardado = soma dos movimentos');
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  const ajustesDe = async (sessao) => (await db.query(
    "SELECT id, direcao, valor::int, status, data::text AS data, substitui FROM caixa_movimentos WHERE sessao = $1 AND origem = 'ajuste_fechamento' ORDER BY id", [sessao])).rows;
  const saldoAte = async (papel, d) => Number((await db.query(`SELECT COALESCE(sum(CASE WHEN m.direcao = 'entrada' THEN m.valor ELSE -m.valor END), 0) AS s
    FROM caixa_movimentos m JOIN caixa_contas k ON k.id = m.caixa WHERE k.papel = $1 AND m.status = 'ativo' AND m.data <= $2`, [papel, d])).rows[0].s);

  const hoje = dia();
  const [a, m] = hoje.split('-').map(Number);
  const mesPassado = m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
  const diaPassado = `${mesPassado}-15`;

  /* Um dia de caixa: abre com 0, vende R$ 50 em dinheiro, fecha contando R$ 30 (faltou R$ 20) */
  await abrirGaveta(s, 0, { por: 'Ana' });
  await s.vendaRapida({ descricao: 'Refri', forma: 'dinheiro', valor: 50, recebido: 50 }, 'Ana');
  await fecharGaveta(s, { contado: 30, obs: 'Faltou dinheiro' }, 'Ana');
  let sessao, diaSessao;

  await t.test('Fechamentos lista a sessão da gaveta com abriu, entrou, deveria ter, contado e diferença', async () => {
    const { fechamentos } = await revisao.listar({}, ATENDENTE);
    assert.equal(fechamentos.length, 1);
    const f = fechamentos[0];
    sessao = f.id;
    diaSessao = f.dia; // o dia da loja (de madrugada ainda é o dia anterior)
    assert.equal(f.abriuCom, 0);
    assert.equal(f.entrou, 5000);
    assert.equal(f.esperado, 5000);
    assert.equal(f.contado, 3000);
    assert.equal(f.diferenca, -2000);
    assert.ok(f.turno, 'liga ao caixa do dia (página do dia)');
    assert.equal((await revisao.listar({ turno: f.turno }, ADMIN)).fechamentos[0].id, sessao);
    assert.equal(await saldo('gaveta'), 3000);
  });

  await t.test('só o administrador revisa, e com motivo', async () => {
    await vaiFalhar(() => revisao.revisar(sessao, { contado: 5000, motivo: 'Achei' }, ATENDENTE), 403);
    await vaiFalhar(() => revisao.revisar(sessao, { contado: 5000 }, ADMIN), 400, /motivo/);
    await vaiFalhar(() => revisao.revisar(sessao, { contado: 3000, motivo: 'Igual' }, ADMIN), 400, /nada mudou/);
  });

  await t.test('critério 4: achou o dinheiro → a falta é cancelada (não apagada) e o saldo se corrige', async () => {
    const antes = await ajustesDe(sessao);
    assert.equal(antes.length, 1);
    const r = await revisao.revisar(sessao, { contado: 5000, motivo: 'Achei R$ 20 embaixo da gaveta' }, ADMIN);
    assert.equal(r.versao, 1);
    assert.deepEqual(r.antes, { contado: 3000, diferenca: -2000 });
    assert.deepEqual(r.depois, { contado: 5000, diferenca: 0 });
    const depois = await ajustesDe(sessao);
    assert.equal(depois.length, 1, 'nada é apagado');
    assert.equal(depois[0].status, 'cancelado');
    assert.equal(await saldo('gaveta'), 5000);
    assert.equal(await saldoAte('gaveta', diaSessao), 5000, 'saldo do dia corrigido');
    await somaConfere();
  });

  await t.test('nova revisão: lança o ajuste certo na data da sessão; a outra versão fica no histórico', async () => {
    await revisao.revisar(sessao, { contado: 4500, motivo: 'Contei de novo: R$ 45' }, ADMIN);
    let aj = (await ajustesDe(sessao)).filter((x) => x.status === 'ativo');
    assert.equal(aj.length, 1);
    assert.equal(aj[0].direcao, 'saida');
    assert.equal(aj[0].valor, 500);
    assert.equal(aj[0].data, diaSessao, 'mantém a data do caixa original');
    /* Pela diferença: sobrou R$ 10 → cancela a falta de R$ 5 e lança a sobra, ligada a ela */
    const r = await revisao.revisar(sessao, { diferenca: 1000, motivo: 'Era sobra de troco' }, ADMIN);
    assert.equal(r.versao, 3);
    assert.equal(r.depois.contado, 6000);
    aj = (await ajustesDe(sessao)).filter((x) => x.status === 'ativo');
    assert.equal(aj.length, 1);
    assert.equal(aj[0].direcao, 'entrada');
    assert.equal(aj[0].valor, 1000);
    assert.equal(Number(aj[0].substitui), r.ajusteCancelado[0]);
    assert.equal(await saldo('gaveta'), 6000);
    const d = await revisao.detalhe(sessao, ADMIN);
    assert.equal(d.revisoes.length, 3);
    assert.equal(d.contadoOriginal, 3000);
    assert.deepEqual(d.revisoes.map((v) => v.depois.contado), [5000, 4500, 6000]);
    assert.equal(d.historico.filter((h) => h.acao === 'revisar').length, 3);
    assert.equal(d.ajustes.length, 3, 'a falta original, a de R$ 5 e a sobra de R$ 10');
    await somaConfere();
  });

  await t.test('sessão aberta não se revisa (acerta no fechamento)', async () => {
    await abrirGaveta(s, 60, { por: 'Ana' });
    const aberta = (await db.query("SELECT s.id FROM caixa_sessoes s JOIN caixa_contas k ON k.id = s.caixa WHERE k.papel = 'gaveta' AND s.aberta")).rows[0].id;
    await vaiFalhar(() => revisao.revisar(aberta, { contado: 100, motivo: 'x' }, ADMIN), 409, /aberto/);
    await fecharGaveta(s, { contado: 60 }, 'Ana');
  });

  /* Um fechamento no mês passado (o cofre, que não abre e fecha, com um lançamento lá também) */
  let sessaoPassada, lancPassado;
  await t.test('trava do mês: não trava mês atual nem mês com caixa aberto nele', async () => {
    const cofre = await conta('cofre');
    const outras = (await categorias.listar()).find((k) => k.nome === 'Outras receitas');
    lancPassado = await mov.lancarManual({ caixa: cofre.id, direcao: 'entrada', valor: 10000, categoria: outras.id, data: diaPassado, descricao: 'Mês passado' }, ADMIN);
    const g = await conta('gaveta');
    await db.tx(async (c) => sessoes.abrir(c, await mov.travarCaixa(c, g.id), { contado: 6000, por: 'Ana', dia: diaPassado }));
    await vaiFalhar(() => travas.travar({ mes: hoje.slice(0, 7) }, ADMIN), 409, /já acabou/);
    await vaiFalhar(() => travas.travar({ mes: mesPassado }, ATENDENTE), 403);
    await vaiFalhar(() => travas.travar({ mes: mesPassado }, ADMIN), 409, /aberto/);
    const f = await db.tx(async (c) => sessoes.fechar(c, await mov.travarCaixa(c, g.id), { contado: 5000, motivo: 'Faltou R$ 10', por: 'Ana' }));
    sessaoPassada = f.id;
    assert.equal((await ajustesDe(sessaoPassada))[0].data, diaPassado);
    const r = await travas.travar({ mes: mesPassado, motivo: 'Conferido com o contador' }, ADMIN);
    assert.equal(r.travado, true);
    await vaiFalhar(() => travas.travar({ mes: mesPassado }, ADMIN), 409, /já está travado/);
    const l = await travas.listar();
    assert.equal(l.meses.find((x) => x.mes === mesPassado).travado, true);
  });

  await t.test('mês travado: não lança, não cancela e não edita nada com data dentro dele', async () => {
    const cofre = await conta('cofre');
    const outras = (await categorias.listar()).find((k) => k.nome === 'Outras receitas');
    await vaiFalhar(() => mov.lancarManual({ caixa: cofre.id, direcao: 'entrada', valor: 100, categoria: outras.id, data: diaPassado }, ADMIN), 409, /travado/);
    await vaiFalhar(() => mov.cancelar(lancPassado.id, { motivo: 'Errado' }, ADMIN), 409, /travado/);
    await vaiFalhar(() => mov.editar(lancPassado.id, { descricao: 'Outra' }, ADMIN), 409, /travado/);
    /* Hoje continua normal */
    await mov.lancarManual({ caixa: cofre.id, direcao: 'entrada', valor: 100, categoria: outras.id }, ADMIN);
  });

  await t.test('revisão de fechamento de mês travado: vira ajuste novo HOJE, com referência à sessão', async () => {
    const saldoAntes = await saldo('gaveta');
    const saldoNoMesPassado = await saldoAte('gaveta', diaPassado);
    const r = await revisao.revisar(sessaoPassada, { contado: 6000, motivo: 'O R$ 10 estava no cofre' }, ADMIN);
    assert.equal(r.mesTravado, true);
    assert.equal(r.dataAjuste, hoje);
    assert.deepEqual(r.ajusteCancelado, []);
    const aj = await ajustesDe(sessaoPassada);
    assert.equal(aj.length, 1);
    assert.equal(aj[0].status, 'ativo', 'o passado travado fica como estava');
    const novo = (await db.query("SELECT * FROM caixa_movimentos WHERE detalhes->>'sessaoOriginal' = $1", [String(sessaoPassada)])).rows[0];
    assert.equal(novo.sessao, null);
    assert.equal(novo.direcao, 'entrada');
    assert.equal(Number(novo.valor), 1000);
    assert.equal(await saldo('gaveta'), saldoAntes + 1000);
    assert.equal(await saldoAte('gaveta', diaPassado), saldoNoMesPassado, 'saldo do mês travado não muda');
    const d = await revisao.detalhe(sessaoPassada, ADMIN);
    assert.equal(d.contado, 6000);
    assert.equal(d.mesTravado, true);
    assert.equal(d.ajustes.length, 2);
    await somaConfere();
  });

  await t.test('destravar pede motivo e fica na auditoria; depois o mês volta a aceitar correção', async () => {
    await vaiFalhar(() => travas.destravar(mesPassado, {}, ADMIN), 400, /destravando/);
    await vaiFalhar(() => travas.destravar(mesPassado, { motivo: 'x' }, ATENDENTE), 403);
    await travas.destravar(mesPassado, { motivo: 'Contador pediu correção' }, ADMIN);
    await mov.cancelar(lancPassado.id, { motivo: 'Lançado no mês errado' }, ADMIN);
    const h = await travas.historicoMes(mesPassado);
    assert.deepEqual(h.map((x) => x.acao), ['travar', 'destravar']);
    assert.equal(h[1].motivo, 'Contador pediu correção');
    await somaConfere();
  });
});
