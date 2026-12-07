// Página Fechamentos: a lista dos caixas fechados e as sessões filtradas pelo período (dia da loja).
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, ADMIN, ATENDENTE, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('fechamentos · lista por período', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const revisao = require('../src/caixa/revisao');
  const { dia, hojeDaLoja, somarDias } = require('../src/caixa/dinheiro');

  /* Dois caixas: um de hoje e um levado para 40 dias atrás */
  await abrirGaveta(s, 0, { por: 'Ana' });
  await s.vendaRapida({ descricao: 'Refri', forma: 'dinheiro', valor: 10, recebido: 10 }, 'Ana');
  const velho = await fecharGaveta(s, { contado: 10 }, 'Ana');
  const antigo = somarDias(dia(), -40);
  const { rows: [cx] } = await db.query('SELECT id FROM caixas ORDER BY id LIMIT 1');
  await db.query("UPDATE caixas SET dados = dados || jsonb_build_object('dia', $2::text) WHERE id = $1", [cx.id, antigo]);
  await db.query("UPDATE caixa_sessoes SET dados = dados || jsonb_build_object('dia', $1::text)", [antigo]);
  await abrirGaveta(s, 10, { por: 'Bia' });
  await fecharGaveta(s, { contado: 8, obs: 'Faltou' }, 'Bia');
  assert.ok(velho);

  await t.test('padrão: últimos 30 dias, sem a lista de movimentos', async () => {
    const r = await s.listarFechamentos({});
    assert.equal(r.fechamentos.length, 1);
    assert.equal(r.fechamentos[0].fechadoPor, 'Bia');
    assert.equal(r.fechamentos[0].movimentos, undefined);
    assert.equal(r.periodo.ate, hojeDaLoja(), 'até o dia da loja (depois da meia-noite, ainda o anterior até a virada)');
  });

  await t.test('escolher datas traz o caixa antigo', async () => {
    const r = await s.listarFechamentos({ periodo: 'personalizado', de: antigo, ate: antigo });
    assert.deepEqual(r.fechamentos.map((f) => f.id), [cx.id]);
    await assert.rejects(() => s.listarFechamentos({ periodo: 'personalizado', de: dia(), ate: antigo }), /antes/);
  });

  await t.test('sessões da gaveta com o mesmo período', async () => {
    const hoje = await revisao.listar({ periodo: '30dias' }, ATENDENTE);
    assert.equal(hoje.fechamentos.length, 1);
    assert.equal(hoje.fechamentos[0].diferenca, -200);
    const velhas = await revisao.listar({ periodo: 'personalizado', de: antigo, ate: antigo }, ADMIN);
    assert.equal(velhas.fechamentos.length, 1);
    assert.equal(String(velhas.fechamentos[0].turno), String(cx.id));
    assert.equal((await revisao.listar({}, ADMIN)).fechamentos.length, 2, 'sem período continua como antes');
  });
});
