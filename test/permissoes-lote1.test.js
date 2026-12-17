// Etapa 4 · Permissões · lote 1 (base, sem mudar comportamento):
//   • catálogo (public/compartilhado/js/permissoes.js) bate com o painel;
//   • migração (src/permissoes.js preparar): cria o perfil "Atendente" com o que o atendente pode hoje, uma vez só,
//     e liga os atendentes sem perfil em toda inicialização;
//   • pode(): admin tudo, garçom e motoboy nada, atendente sem lista = atendente migrado (equivalência);
//   • efetivas = (perfil ∪ mais) − menos; teto = o da pessoa, senão o do perfil.
// Atenção: zerar() não limpa "usuarios" nem "perfis": cada teste começa por limpar() (perfis, colunas novas e o marco).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { zerar, pular, ATENDENTE } = require('./ajuda-banco');
const catalogo = require('../public/compartilhado/js/permissoes.js');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const SUFIXO = String(Date.now()).slice(-6);
const ordenado = (lista) => [...lista].sort();

test('catálogo: chaves, padrão do atendente e páginas do painel', () => {
  const { CATALOGO, CHAVES, ATENDENTE_PADRAO, TELA_DA_SECAO, GRUPOS } = catalogo;
  assert.equal(CHAVES.length, 32); // 07/12: + pedidos.valores (perfil Cozinha); 11/12: + clientes.gerenciar; 17/12: + mensalidade.ver
  assert.equal(new Set(CHAVES).size, CHAVES.length, 'nenhuma chave repetida');
  for (const p of CATALOGO) {
    assert.ok(p.nome && typeof p.nome === 'string', `${p.chave} tem nome visível`);
    assert.ok(GRUPOS[p.grupo], `${p.chave} tem grupo válido`);
  }
  assert.ok(ATENDENTE_PADRAO.every((k) => CHAVES.includes(k)), 'o padrão só usa chaves do catálogo');
  assert.equal(ATENDENTE_PADRAO.length, 18); // 07/12: + pedidos.valores (o atendente de antes vê os valores, como sempre)
  assert.ok(ATENDENTE_PADRAO.includes('pedidos.valores'));
  assert.ok(!ATENDENTE_PADRAO.includes('caixa.ajustar_diferenca'), '"Ajustar a diferença" depende da loja');
  assert.deepEqual(catalogo.padraoDoAtendente(true).filter((k) => !ATENDENTE_PADRAO.includes(k)), ['caixa.ajustar_diferenca']);
  assert.deepEqual(ordenado(catalogo.padraoDoAtendente(false)), ordenado(ATENDENTE_PADRAO));

  /* Toda página do painel tem chave, e só chaves de tela do catálogo */
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'painel', 'index.html'), 'utf8');
  const secoes = [...new Set([...html.matchAll(/class="secao" data-secao="([a-z_]+)"/g)].map((m) => m[1]))];
  assert.ok(secoes.length >= 16);
  assert.deepEqual(ordenado(Object.keys(TELA_DA_SECAO)), ordenado(secoes));
  for (const k of Object.values(TELA_DA_SECAO)) assert.ok(CHAVES.includes(k) && k.startsWith('tela.'), k);

  /* As telas do padrão são exatamente as que o atendente via antes da Etapa 4 (a lista SECOES_ATENDENTE do painel.js,
     que saiu no lote 5: agora o painel pergunta pela permissão de cada página) */
  const secoesAtendente = ['pedidos', 'comandas', 'frente', 'caixa', 'movimentacoes', 'fechamentos', 'estoque', 'clientes', 'avaliacoes', 'convenios', 'equipe'];
  assert.deepEqual(ordenado(secoesAtendente.map((s) => TELA_DA_SECAO[s])), ordenado(ATENDENTE_PADRAO.filter((k) => k.startsWith('tela.'))));
});

test('permissões: migração, pode(), efetivas e teto', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  const permissoes = require('../src/permissoes');
  const ajustes = require('../src/caixa/ajustes');
  await loja.carregar();

  const { rows: [antes] } = await db.query('SELECT config FROM loja WHERE id = 1');
  const criados = [];
  t.after(async () => {
    if (criados.length) await db.query('DELETE FROM usuarios WHERE id = ANY($1)', [criados]);
    await limpar();
    await db.query('UPDATE loja SET config = $1 WHERE id = 1', [antes.config]);
    await loja.carregar();
  });

  async function limpar() {
    await db.query("UPDATE usuarios SET perfil_id = NULL, permissoes_mais = '{}', permissoes_menos = '{}', teto_ajuste = NULL");
    await db.query('DELETE FROM perfis');
    await db.query('DELETE FROM caixa_marcos WHERE nome = $1', [permissoes.MARCO]);
  }
  async function ligarAjuste(ligado) {
    await db.query("UPDATE loja SET config = jsonb_set(config, '{caixa}', COALESCE(config->'caixa', '{}') || $1::jsonb) WHERE id = 1",
      [JSON.stringify({ atendenteAjusta: ligado })]);
    await loja.carregar();
    assert.equal(loja.obter().config.caixa.atendenteAjusta, ligado);
  }
  async function pessoa(perfil) {
    const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ($1, $2, 'x', $3) RETURNING id",
      [`Teste ${perfil}`, `${perfil}_perm_${SUFIXO}_${criados.length}`, perfil]);
    criados.push(u.id);
    return u.id;
  }
  const perfilDe = async (id) => (await db.query('SELECT perfil_id FROM usuarios WHERE id = $1', [id])).rows[0].perfil_id;
  const sistema = async () => (await db.query("SELECT * FROM perfis WHERE sistema = 'atendente'")).rows;
  const contar = async () => ({
    /* Só o do sistema: os perfis prontos (Gerente e Caixa, lote 2) têm o teste próprio em permissoes-lote2 */
    perfis: (await db.query("SELECT count(*)::int AS n FROM perfis WHERE sistema = 'atendente'")).rows[0].n,
    marcos: (await db.query('SELECT count(*)::int AS n FROM caixa_marcos WHERE nome = $1', [permissoes.MARCO])).rows[0].n,
  });

  await t.test('o esquema pode rodar de novo sem erro (não destrutivo)', async () => {
    await db.query(fs.readFileSync(path.join(__dirname, '..', 'src', 'schema.sql'), 'utf8'));
    const { rows } = await db.query(`SELECT column_name FROM information_schema.columns
      WHERE table_name = 'usuarios' AND column_name IN ('perfil_id', 'permissoes_mais', 'permissoes_menos', 'teto_ajuste')`);
    assert.equal(rows.length, 4);
  });

  await t.test('migração sem "atendente ajusta": "Atendente" com exatamente o padrão', async () => {
    await limpar();
    await ligarAjuste(false);
    const r = await permissoes.preparar();
    assert.deepEqual(ordenado(r.migrou.permissoes), ordenado(catalogo.ATENDENTE_PADRAO));
    const [p] = await sistema();
    assert.equal(p.nome, 'Atendente');
    assert.deepEqual(ordenado(p.permissoes), ordenado(catalogo.ATENDENTE_PADRAO));
    assert.equal(p.teto_ajuste, null);
    assert.deepEqual(await contar(), { perfis: 1, marcos: 1 });
  });

  await t.test('migração com "atendente ajusta": padrão mais "Ajustar a diferença"', async () => {
    await limpar();
    await ligarAjuste(true);
    await permissoes.preparar();
    const [p] = await sistema();
    assert.deepEqual(ordenado(p.permissoes), ordenado([...catalogo.ATENDENTE_PADRAO, 'caixa.ajustar_diferenca']));
    await ligarAjuste(false);
  });

  await t.test('rodar duas vezes (e dois servidores juntos) não duplica', async () => {
    await limpar();
    const [a, b] = await Promise.all([permissoes.preparar(), permissoes.preparar()]);
    assert.equal([a.migrou, b.migrou].filter(Boolean).length, 1, 'só um migra');
    const r = await permissoes.preparar();
    assert.equal(r.migrou, null);
    assert.deepEqual(await contar(), { perfis: 1, marcos: 1 });
  });

  await t.test('perfil renomeado (e editado) não volta ao nome nem às permissões antigas', async () => {
    await db.query("UPDATE perfis SET nome = 'Balcão', permissoes = '{tela.pedidos}' WHERE sistema = 'atendente'");
    await permissoes.preparar();
    const [p] = await sistema();
    assert.equal(p.nome, 'Balcão');
    assert.deepEqual(p.permissoes, ['tela.pedidos']);
    assert.deepEqual(await contar(), { perfis: 1, marcos: 1 });
  });

  await t.test('atendente criado depois é ligado; admin, garçom, motoboy e quem já tem perfil não mudam', async () => {
    await limpar();
    const antigo = await pessoa('atendente');
    await permissoes.preparar();
    const [p] = await sistema();
    assert.equal(await perfilDe(antigo), p.id, 'quem já existia é ligado na migração');

    const { rows: [gerente] } = await db.query("INSERT INTO perfis (nome, permissoes) VALUES ('Gerente do teste', '{tela.relatorios}') RETURNING id");
    const comPerfil = await pessoa('atendente');
    await db.query('UPDATE usuarios SET perfil_id = $2 WHERE id = $1', [comPerfil, gerente.id]);
    const novo = await pessoa('atendente');
    const outros = [await pessoa('admin'), await pessoa('garcom'), await pessoa('motoboy')];
    assert.equal(await perfilDe(novo), null);

    const r = await permissoes.preparar();
    assert.equal(r.migrou, null);
    assert.ok(r.ligados >= 1);
    assert.equal(await perfilDe(novo), p.id, 'o atendente novo é ligado na próxima inicialização');
    assert.equal(await perfilDe(comPerfil), gerente.id, 'quem já tem perfil fica nele');
    for (const id of outros) {
      const { rows: [u] } = await db.query('SELECT perfil_id, permissoes_mais, permissoes_menos, teto_ajuste FROM usuarios WHERE id = $1', [id]);
      assert.deepEqual(u, { perfil_id: null, permissoes_mais: [], permissoes_menos: [], teto_ajuste: null });
    }
  });

  await t.test('equivalência: atendente sem lista = atendente migrado, em todas as chaves (com e sem "atendente ajusta")', async () => {
    for (const ligado of [false, true]) {
      await limpar();
      await ligarAjuste(ligado);
      await permissoes.preparar();
      const id = await pessoa('atendente');
      await permissoes.preparar();
      const migrado = await permissoes.daPessoa(id);
      assert.ok(migrado.perfilId, 'ligado ao perfil');
      assert.equal(migrado.perfilNome, 'Atendente');
      for (const k of catalogo.CHAVES) {
        assert.equal(permissoes.pode({ perfil: 'atendente' }, k), permissoes.pode({ perfil: 'atendente', permissoes: migrado.permissoes }, k),
          `${k} (atendenteAjusta ${ligado})`);
      }
      /* E bate com a regra de hoje do ajuste da diferença */
      assert.equal(permissoes.pode({ perfil: 'atendente' }, 'caixa.ajustar_diferenca'), ajustes.podeAjustar(ATENDENTE));
      assert.equal(permissoes.pode({ perfil: 'atendente' }, 'caixa.ajustar_diferenca'), ligado);
      /* Lote 6b (revisão final): depois da migração, atendente sem perfil usa o perfil do sistema (antes do lote 6b, não
         podia nada). Antes dela (marco permissoes_v1 ausente), o padrão de hoje: ver permissoes-lote1b. */
      await db.query('UPDATE usuarios SET perfil_id = NULL WHERE id = $1', [id]);
      assert.deepEqual((await permissoes.daPessoa(id)).permissoes, migrado.permissoes, 'migrado e sem perfil: o do sistema');
      await db.query('DELETE FROM caixa_marcos WHERE nome = $1', [permissoes.MARCO]);
      assert.deepEqual((await permissoes.daPessoa(id)).permissoes, migrado.permissoes, 'antes da migração: o padrão de hoje');
    }
    await ligarAjuste(false);
  });

  await t.test('admin pode tudo; garçom e motoboy nada do catálogo (nem com lista)', async () => {
    for (const k of catalogo.CHAVES) {
      assert.equal(permissoes.pode({ perfil: 'admin' }, k), true, k);
      assert.equal(permissoes.pode({ perfil: 'admin', permissoes: [] }, k), true, k);
      for (const perfil of ['garcom', 'motoboy']) {
        assert.equal(permissoes.pode({ perfil }, k), false, `${perfil} ${k}`);
        assert.equal(permissoes.pode({ perfil, permissoes: catalogo.CHAVES }, k), false, `${perfil} com lista ${k}`);
      }
      assert.equal(permissoes.pode(null, k), false);
      assert.equal(permissoes.pode({ perfil: 'cliente' }, k), false);
    }
    assert.equal(permissoes.podeAlguma({ perfil: 'atendente' }, 'tela.relatorios', 'tela.pedidos'), true);
    assert.equal(permissoes.podeAlguma({ perfil: 'atendente' }, ['tela.relatorios', 'tela.cardapio']), false);
    assert.equal(permissoes.podeAlguma({ perfil: 'garcom' }, catalogo.CHAVES), false);
    assert.throws(() => permissoes.pode({ perfil: 'admin' }, 'tela.inexistente'), /Permissão desconhecida/);
    assert.throws(() => permissoes.podeAlguma({ perfil: 'admin' }, 'tela.pedidos', 'pedido.desconto'), /Permissão desconhecida/);

    const adm = await permissoes.daPessoa(await pessoa('admin'));
    assert.deepEqual(adm.permissoes, catalogo.CHAVES);
    assert.deepEqual((await permissoes.daPessoa(await pessoa('garcom'))).permissoes, []);
    assert.deepEqual((await permissoes.daPessoa(await pessoa('motoboy'))).permissoes, []);
    assert.equal(await permissoes.daPessoa(-1), null);
  });

  await t.test('efetivas respeita "mais" e "menos" (e ignora chave fora do catálogo)', async () => {
    const { efetivas } = permissoes;
    assert.deepEqual(efetivas(['tela.pedidos', 'exportar'], ['pedidos.desconto'], ['exportar']), ['tela.pedidos', 'pedidos.desconto']);
    assert.deepEqual(efetivas(['tela.pedidos'], ['tela.pedidos', 'tela.relatorios'], []), ['tela.pedidos', 'tela.relatorios'], 'sem repetir');
    assert.deepEqual(efetivas(['tela.pedidos'], ['caixa.todos'], ['caixa.todos']), ['tela.pedidos'], '"menos" vence "mais"');
    assert.deepEqual(efetivas(['tela.pedidos', 'admin.tudo'], ['equipe.gerir'], null), ['tela.pedidos'], 'chave inventada não entra');
    assert.deepEqual(efetivas(null, undefined, undefined), []);

    await limpar();
    await permissoes.preparar();
    const id = await pessoa('atendente');
    await permissoes.preparar();
    await db.query("UPDATE usuarios SET permissoes_mais = '{pedidos.desconto,caixa.todos}', permissoes_menos = '{exportar,caixa.todos}' WHERE id = $1", [id]);
    const p = await permissoes.daPessoa(id);
    assert.ok(p.permissoes.includes('pedidos.desconto'));
    assert.ok(!p.permissoes.includes('exportar'));
    assert.ok(!p.permissoes.includes('caixa.todos'));
    assert.equal(permissoes.pode({ perfil: 'atendente', permissoes: p.permissoes }, 'pedidos.desconto'), true);
    assert.equal(permissoes.pode({ perfil: 'atendente', permissoes: p.permissoes }, 'exportar'), false);
  });

  await t.test('tetoDe: o da pessoa; se ela não tiver, o do perfil', async () => {
    const { tetoDe } = permissoes;
    assert.equal(tetoDe(5, 10), 5);
    assert.equal(tetoDe(null, 10), 10);
    assert.equal(tetoDe(undefined, '12.5'), 12.5);
    assert.equal(tetoDe(0, 10), 0, 'zero é um teto (não cai para o do perfil)');
    assert.equal(tetoDe(null, null), null);

    await limpar();
    await permissoes.preparar();
    const id = await pessoa('atendente');
    await permissoes.preparar();
    assert.equal((await permissoes.daPessoa(id)).teto, null);
    await db.query("UPDATE perfis SET teto_ajuste = 10 WHERE sistema = 'atendente'");
    assert.equal((await permissoes.daPessoa(id)).teto, 10);
    await db.query('UPDATE usuarios SET teto_ajuste = 3.5 WHERE id = $1', [id]);
    assert.equal((await permissoes.daPessoa(id)).teto, 3.5);
    await assert.rejects(db.query('UPDATE usuarios SET teto_ajuste = 101 WHERE id = $1', [id]), (e) => e.code === '23514', 'teto acima de 100% o banco recusa');
  });

  await t.test('perfil com gente ligada não pode ser excluído (o banco recusa)', async () => {
    await assert.rejects(db.query("DELETE FROM perfis WHERE sistema = 'atendente'"), (e) => e.code === '23503');
  });
});
