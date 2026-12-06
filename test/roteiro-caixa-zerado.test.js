// Roteiro do caixa zerado (docs/qualidade/ROTEIRO-CAIXA-ZERADO.md, seção 3.4): as três sugestões do ensaio local (5.1),
// aplicadas por decisão do dono de 07/12 (PENDENCIAS-DO-DONO item 22).
//   1. Marcador de texto sem preencher (ou vazio) para o bloco antes de gravar qualquer coisa.
//   2. Caixa com destino no "Histórico do caixa antigo" para o bloco.
//   3. O Z5 explica o contador interno que avança 1 na rodada a seco.
// O bloco é lido do PRÓPRIO roteiro, como no rodar-bloco.cjs, e roda no banco de teste dentro de uma transação desfeita
// no fim (o BEGIN e o COMMIT do bloco saem): nada fica gravado, só as sequências avançam.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { zerar, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const ROTEIRO = fs.readFileSync(path.join(__dirname, '..', 'docs', 'qualidade', 'ROTEIRO-CAIXA-ZERADO.md'), 'utf8');
/** O primeiro bloco ```sql depois de "### 3.4" (a mesma leitura do rodar-bloco.cjs) */
function blocoDoRoteiro() {
  const ini = ROTEIRO.indexOf('### 3.4');
  const abre = ROTEIRO.indexOf('```sql', ini);
  const fecha = ROTEIRO.indexOf('```', abre + 6);
  assert.ok(ini >= 0 && abre > ini && fecha > abre, 'bloco SQL da seção 3.4');
  return ROTEIRO.slice(abre + 6, fecha).replace(/\r\n/g, '\n');
}

test('roteiro do caixa zerado: marcador de texto sem preencher e caixa com destino no histórico param o bloco', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const c = await db.pool.connect();
  t.after(() => c.release());

  /* Roda o bloco com os marcadores dados; prepara() roda antes, na mesma transação. Devolve o erro (ou null) e as contagens */
  async function rodar(marcadores, prepara = async () => {}) {
    await c.query('BEGIN');
    try {
      await c.query("DELETE FROM estoque_movimentos; DELETE FROM compras; DELETE FROM caixa_marcos WHERE nome = 'caixa_zerado_v1'");
      for (const m of ['migracao_fase2', 'caixas_restaurante', 'permissoes_v1', 'formas_b1']) {
        await c.query('INSERT INTO caixa_marcos (nome) VALUES ($1) ON CONFLICT DO NOTHING', [m]);
      }
      await prepara();
      const { rows: [n] } = await c.query(`SELECT current_database() AS banco, (SELECT count(*) FROM pedidos) AS pedidos, (SELECT count(*) FROM comandas) AS comandas,
        (SELECT count(*) FROM caixas) AS turnos, (SELECT count(*) FROM caixa_movimentos) AS movimentos, (SELECT count(*) FROM clientes) AS clientes`);
      /* Segunda trava (além do ajuda-banco): o bloco só roda num banco de teste, nunca no de uso nem no do ensaio */
      assert.match(n.banco, /_teste?$/, 'o bloco do roteiro só roda num banco cujo nome termina em _teste');
      const valores = {
        BANCO_ALVO: n.banco, N_PEDIDOS: n.pedidos, N_COMANDAS: n.comandas, N_TURNOS: n.turnos, N_MOVIMENTOS: n.movimentos, N_CLIENTES: n.clientes,
        N_CLIENTES_APAGAR_OU_0: 0, DATA_E_HORA_DO_GO: 'TESTE AUTOMÁTICO sem GO', NOME_DE_QUEM_AUTORIZOU: 'teste-automatico', ...marcadores,
      };
      let sql = blocoDoRoteiro();
      for (const [k, v] of Object.entries(valores)) if (v !== undefined) sql = sql.split(`<${k}>`).join(String(v));
      /* Sem o BEGIN e o COMMIT do bloco: a transação é a deste teste, desfeita no fim */
      assert.equal((sql.match(/^BEGIN;$/gm) || []).length, 1);
      assert.equal((sql.match(/^COMMIT;.*$/gm) || []).length, 1);
      sql = sql.replace(/^BEGIN;$/m, '').replace(/^COMMIT;.*$/m, '');
      const antes = (await c.query('SELECT count(*)::int AS n FROM caixa_auditoria')).rows[0].n;
      let erro = null;
      let marco = null;
      try {
        await c.query(sql);
        marco = (await c.query("SELECT dados FROM caixa_marcos WHERE nome = 'caixa_zerado_v1'")).rows[0]?.dados || null;
      } catch (e) { erro = e.message; }
      return { erro, marco, antes };
    } finally {
      await c.query('ROLLBACK');
    }
  }

  await t.test('preenchido: o bloco roda até o fim e grava o GO e o nome informados', async () => {
    const r = await rodar({});
    assert.equal(r.erro, null);
    assert.equal(r.marco.go, 'TESTE AUTOMÁTICO sem GO');
  });

  await t.test('marcador de texto sem preencher ou vazio: para no passo 0, antes de gravar', async () => {
    const semGo = await rodar({ DATA_E_HORA_DO_GO: undefined });
    assert.equal(semGo.erro, 'Marcador de texto sem preencher: data e hora do GO.');
    const semNome = await rodar({ NOME_DE_QUEM_AUTORIZOU: undefined });
    assert.equal(semNome.erro, 'Marcador de texto sem preencher: nome de quem autorizou.');
    assert.equal((await rodar({ DATA_E_HORA_DO_GO: '  ' })).erro, 'Marcador de texto sem preencher: data e hora do GO.');
    assert.equal((await rodar({ NOME_DE_QUEM_AUTORIZOU: '' })).erro, 'Marcador de texto sem preencher: nome de quem autorizou.');
    /* Número esquecido continua dando erro de sintaxe */
    assert.match((await rodar({ N_PEDIDOS: undefined })).erro, /syntax error/);
  });

  await t.test('caixa com destino no "Histórico do caixa antigo": para; sem esse destino, o histórico sai normalmente', async () => {
    const historico = async () => {
      const { rows: [h] } = await c.query(`INSERT INTO caixa_contas (nome, tipo, papel, ativo, ordem) VALUES ('Histórico do caixa antigo (teste)', 'outro', 'historico', false, 999) RETURNING id`);
      return h.id;
    };
    const comDestino = await rodar({}, async () => {
      const h = await historico();
      await c.query("UPDATE caixa_contas SET destino_outros = $1 WHERE id = (SELECT id FROM caixa_contas WHERE papel IS DISTINCT FROM 'historico' ORDER BY id LIMIT 1)", [h]);
    });
    assert.equal(comDestino.erro, 'Um caixa tem como destino o Histórico do caixa antigo: investigar.');
    const semDestino = await rodar({}, historico);
    assert.equal(semDestino.erro, null, 'o histórico sem ninguém apontando para ele é apagado (passo 5)');
  });

  await t.test('Z5: explica o contador interno que avança 1 na rodada a seco', () => {
    const z5 = ROTEIRO.split('\n').find((l) => l.startsWith('| Z5 |'));
    assert.match(z5, /Nada muda nos dados/);
    assert.match(z5, /caixa_auditoria_id_seq/);
    assert.match(z5, /avança 1 a cada rodada a seco/);
  });

  await t.test('nada ficou gravado no banco de teste', async () => {
    const { rows } = await c.query("SELECT 1 FROM caixa_marcos WHERE nome = 'caixa_zerado_v1' UNION ALL SELECT 1 FROM caixa_contas WHERE papel = 'historico'");
    assert.equal(rows.length, 0);
  });
});
