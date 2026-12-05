// Ajuste da diferença do fechamento (pedido do Miguel, 01/12): faltou ou sobrou, o fechamento continua
// registrando a diferença, e o ajuste (entrada ou saída) faz o caixa voltar a bater ("bateu com ajuste").
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, ADMIN, ATENDENTE, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('ajuste da diferença do fechamento', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  await require('../src/caixa/ajustes').definirQuem({ atendente: false }, ADMIN); // começa no padrão: só o administrador
  const s = require('../src/servicos');
  const mov = require('../src/caixa/movimentos');
  const contas = require('../src/caixa/contas');
  const revisao = require('../src/caixa/revisao');
  const ajustes = require('../src/caixa/ajustes');
  const travas = require('../src/caixa/travas');

  const saldoGaveta = async () => (await contas.listar(ADMIN)).contas.find((k) => k.papel === 'gaveta').saldo;
  const somaConfere = async () => assert.deepEqual(await mov.conferir(), [], 'saldo guardado = soma dos movimentos');
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  const sessaoDe = async (id) => (await revisao.listar({}, ADMIN)).fechamentos.find((f) => f.id === id);

  /* Dia 1: abre com 0, vende R$ 50 em dinheiro, conta R$ 45 → faltou R$ 5 */
  await abrirGaveta(s, 0, { por: 'Ana' });
  await s.vendaRapida({ descricao: 'Lanche', forma: 'dinheiro', valor: 50, recebido: 50 }, 'Ana');
  await fecharGaveta(s, { contado: 45, obs: 'Faltou R$ 5' }, 'Ana');
  const falta = (await revisao.listar({}, ADMIN)).fechamentos[0];

  await t.test('o fechamento registra a falta e começa sem ajuste', async () => {
    assert.equal(falta.diferenca, -500);
    assert.equal(falta.ajustado, 0);
    assert.equal(falta.restante, -500);
    assert.equal(await saldoGaveta(), 4500);
  });

  await t.test('atendente só ajusta se a loja ligar', async () => {
    await vaiFalhar(() => ajustes.ajustar(falta.id, { direcao: 'entrada', valor: 500 }, ATENDENTE), 403, /só o administrador/);
    await ajustes.definirQuem({ atendente: true }, ADMIN);
    assert.equal(loja.obter().config.caixa.atendenteAjusta, true);
    assert.equal(loja.configPublica(loja.obter().config).caixa.atendenteAjusta, true, 'o painel do atendente sabe');
    await vaiFalhar(() => ajustes.definirQuem({ atendente: false }, ATENDENTE), 403);
    await vaiFalhar(() => ajustes.ajustar(falta.id, { direcao: 'entrada', valor: 500 }, { nome: 'Zé', perfil: 'garcom' }), 403);
  });

  await t.test('não aceita o lado errado nem passar da diferença', async () => {
    await vaiFalhar(() => ajustes.ajustar(falta.id, { direcao: 'saida', valor: 500 }, ADMIN), 400, /ENTRADA/);
    await vaiFalhar(() => ajustes.ajustar(falta.id, { direcao: 'entrada', valor: 800 }, ADMIN), 400, /máximo é R\$ 5,00/);
    await vaiFalhar(() => ajustes.ajustar(falta.id, { direcao: 'entrada', valor: 0 }, ADMIN), 400);
    await vaiFalhar(() => ajustes.ajustar(falta.id, { valor: 500 }, ADMIN), 400, /entrada ou saída/);
  });

  await t.test('ajuste em partes: R$ 3 e depois R$ 2 (o atendente, com a opção ligada), sem observação', async () => {
    const r1 = await ajustes.ajustar(falta.id, { direcao: 'entrada', valor: 300 }, ATENDENTE);
    assert.equal(r1.restante, -200);
    assert.equal(r1.bateu, false);
    let f = await sessaoDe(falta.id);
    assert.equal(f.diferenca, -500, 'a falta continua registrada');
    assert.equal(f.contado, 4500, 'o contado não muda');
    assert.equal(f.ajustado, 300);
    assert.equal(f.restante, -200);
    assert.equal(f.entrou, 5000, 'o ajuste não entra no "entrou" do dia');
    const r2 = await ajustes.ajustar(falta.id, { direcao: 'entrada', valor: 200, obs: 'Ana repôs' }, ADMIN);
    assert.equal(r2.bateu, true);
    f = await sessaoDe(falta.id);
    assert.equal(f.restante, 0, 'bateu com ajuste');
    assert.equal(f.diferenca, -500);
    assert.equal(f.qtdAjustes, 2);
    assert.equal(await saldoGaveta(), 5000, 'o dinheiro reposto está no saldo');
    await somaConfere();
    await vaiFalhar(() => ajustes.ajustar(falta.id, { direcao: 'entrada', valor: 100 }, ADMIN), 409, /já bateu com ajuste/);
  });

  await t.test('o ajuste entra no dia do fechamento, como Diferença de caixa em dinheiro, e o dia fica zerado', async () => {
    const { rows } = await db.query(`SELECT m.data::text AS data, m.forma, k.codigo, m.descricao, m.usuario FROM caixa_movimentos m
      JOIN caixa_categorias k ON k.id = m.categoria WHERE m.origem = 'ajuste_diferenca' ORDER BY m.id`);
    assert.equal(rows.length, 2);
    assert.ok(rows.every((x) => x.data === falta.dia && x.forma === 'dinheiro' && x.codigo === 'diferenca'));
    assert.match(rows[1].descricao, /Ana repôs/);
    assert.equal(rows[0].usuario, 'Ana');
    const { rows: [soma] } = await db.query(`SELECT sum(CASE WHEN m.direcao = 'entrada' THEN m.valor ELSE -m.valor END)::int AS s
      FROM caixa_movimentos m JOIN caixa_categorias k ON k.id = m.categoria WHERE k.codigo = 'diferenca' AND m.status = 'ativo' AND m.data = $1`, [falta.dia]);
    assert.equal(soma.s, 0, 'falta − ajustes = 0 no dia: o mês bate');
  });

  await t.test('o detalhe mostra os ajustes e a auditoria; cancelar pelas Movimentações é recusado', async () => {
    const d = await revisao.detalhe(falta.id, ADMIN);
    const aj = d.ajustes.filter((a) => a.origem === 'ajuste_diferenca');
    assert.equal(aj.length, 2);
    assert.ok(aj[0].criadoEm > 0 && aj[0].usuario === 'Ana');
    assert.ok(d.historico.some((h) => h.acao === 'ajustar'));
    await vaiFalhar(() => mov.cancelar(aj[0].id, { motivo: 'x' }, ADMIN), 409, /Histórico de fechamentos/);
  });

  await t.test('desfazer um ajuste volta a mostrar o que falta', async () => {
    const d = await revisao.detalhe(falta.id, ADMIN);
    const ultimo = d.ajustes.filter((a) => a.origem === 'ajuste_diferenca').pop();
    const r = await ajustes.desfazer(falta.id, ultimo.id, {}, ADMIN);
    assert.equal(r.restante, -200);
    await vaiFalhar(() => ajustes.desfazer(falta.id, ultimo.id, {}, ADMIN), 409, /já foi desfeito/);
    const f = await sessaoDe(falta.id);
    assert.equal(f.ajustado, 300);
    assert.equal(f.qtdAjustes, 1, 'o desfeito não conta');
    assert.equal(await saldoGaveta(), 4800);
    await somaConfere();
    await ajustes.ajustar(falta.id, { direcao: 'entrada', valor: 200 }, ADMIN);
  });

  await t.test('sobra: o ajuste é uma saída', async () => {
    await abrirGaveta(s, 50, { por: 'Ana' });
    await s.vendaRapida({ descricao: 'Refri', forma: 'dinheiro', valor: 10, recebido: 10 }, 'Ana');
    await fecharGaveta(s, { contado: 70, obs: 'Sobrou' }, 'Ana');
    const sobra = (await revisao.listar({}, ADMIN)).fechamentos[0];
    assert.equal(sobra.diferenca, 1000);
    await vaiFalhar(() => ajustes.ajustar(sobra.id, { direcao: 'entrada', valor: 1000 }, ADMIN), 400, /SAÍDA/);
    const r = await ajustes.ajustar(sobra.id, { direcao: 'saida', valor: 1000, obs: 'Sobra levada ao cofre' }, ADMIN);
    assert.equal(r.bateu, true);
    assert.equal(r.ajustado, -1000);
    await somaConfere();
  });

  await t.test('fechamento que bateu não tem o que ajustar; caixa aberto também não', async () => {
    await abrirGaveta(s, 60, { por: 'Ana' });
    await fecharGaveta(s, { contado: 60 }, 'Ana');
    const bateu = (await revisao.listar({}, ADMIN)).fechamentos[0];
    assert.equal(bateu.diferenca, 0);
    await vaiFalhar(() => ajustes.ajustar(bateu.id, { direcao: 'entrada', valor: 100 }, ADMIN), 409, /bateu/);
    await vaiFalhar(() => ajustes.ajustar(999999, { direcao: 'entrada', valor: 100 }, ADMIN), 404);
  });

  await t.test('mês travado: não ajusta nem desfaz', async () => {
    /* Põe a sessão da falta no mês passado e trava esse mês */
    const hoje = require('../src/caixa/dinheiro').dia();
    const [a, m] = hoje.split('-').map(Number);
    const mesPassado = m === 1 ? `${a - 1}-12` : `${a}-${String(m - 1).padStart(2, '0')}`;
    const diaPassado = `${mesPassado}-15`;
    await abrirGaveta(s, 60, { por: 'Ana' });
    await s.vendaRapida({ descricao: 'Lanche', forma: 'dinheiro', valor: 20, recebido: 20 }, 'Ana');
    await fecharGaveta(s, { contado: 70, obs: 'faltou 10' }, 'Ana');
    const f = (await revisao.listar({}, ADMIN)).fechamentos[0];
    await ajustes.ajustar(f.id, { direcao: 'entrada', valor: 500 }, ADMIN);
    await db.query("UPDATE caixa_sessoes SET dados = dados || jsonb_build_object('dia', $2::text) WHERE id = $1", [f.id, diaPassado]);
    await db.query('UPDATE caixa_movimentos SET data = $2 WHERE sessao = $1', [f.id, diaPassado]);
    await travas.travar({ mes: mesPassado }, ADMIN);
    await vaiFalhar(() => ajustes.ajustar(f.id, { direcao: 'entrada', valor: 500 }, ADMIN), 409, /travado/);
    const aj = (await revisao.detalhe(f.id, ADMIN)).ajustes.find((x) => x.origem === 'ajuste_diferenca');
    await vaiFalhar(() => ajustes.desfazer(f.id, aj.id, {}, ADMIN), 409, /travado/);
    await travas.destravar(mesPassado, { motivo: 'teste' }, ADMIN);
    const r = await ajustes.ajustar(f.id, { direcao: 'entrada', valor: 500 }, ADMIN);
    assert.equal(r.bateu, true);
    await somaConfere();
  });

  await t.test('a revisão do contado não mexe nos ajustes', async () => {
    const f = (await revisao.listar({}, ADMIN)).fechamentos.find((x) => x.diferenca === -500);
    await revisao.revisar(f.id, { contado: f.contado + 100, motivo: 'achei R$ 1' }, ADMIN);
    const depois = await sessaoDe(f.id);
    assert.equal(depois.diferenca, -400);
    assert.equal(depois.ajustado, 500, 'os ajustes continuam');
    assert.equal(depois.restante, 100, 'agora sobra R$ 1 depois do ajuste: aparece como diferença em aberto');
    await somaConfere();
  });
});
