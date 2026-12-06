// Fase C · revisão independente (achado MÉDIO): no turno marcado o caixa novo é a única fonte dos pagamentos.
// Um id repetido (dois servidores no mesmo milissegundo) não pode fazer o segundo pagamento sumir sem aviso.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');

test('fase C · id de pagamento repetido no turno marcado', { skip: pular }, async (t) => {
  const db = await zerar();
  t.after(() => db.pool.end());
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const ponte = require('../src/caixa/ponte');
  await abrirGaveta(s, 0, { por: 'Ana' });
  const { rows: [turno] } = await db.query('SELECT id, dados FROM caixas WHERE aberto');
  assert.equal(turno.dados.contabilidade, 'nova', 'o turno aberto agora nasce marcado');

  const pagamento = () => ({ id: 'm1700000000000-7', hora: Date.now(), tipo: 'rapida', ref: 'Venda rápida · Refrigerante', descricao: 'Refrigerante', forma: 'pix', valor: 6, por: 'Ana' });
  const lancar = () => db.tx(async (c) => {
    const { rows: [tr] } = await c.query('SELECT id, dados FROM caixas WHERE aberto FOR UPDATE');
    return ponte.espelhar(c, tr, pagamento());
  });

  await t.test('o primeiro lança; o segundo, com o mesmo id, é recusado com erro (e não descartado em silêncio)', async () => {
    const feitos = await lancar();
    assert.equal(feitos.length, 1);
    await assert.rejects(lancar, (err) => err.status === 409 && /Tente novamente/.test(err.message));
    const { rows: [n] } = await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE detalhes->>'ref' = 'm1700000000000-7'");
    assert.equal(n.n, 1, 'nada lançado em dobro');
  });

  await t.test('ids gerados no turno marcado não se repetem e mantêm a ordem', async () => {
    const ids = [];
    for (let i = 0; i < 5; i++) ids.push((await s.vendaRapida({ descricao: `Bala ${i}`, forma: 'pix', valor: 1 }, 'Ana')).id);
    assert.equal(new Set(ids).size, 5);
    const pos = ids.map((id) => Number(id.split('-').pop()));
    assert.deepEqual([...pos].sort((a, b) => a - b), pos, 'o número do fim cresce na ordem dos lançamentos');
  });
});
