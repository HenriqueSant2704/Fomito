// Etapa 4 · Permissões · lote 1b (correções da revisão independente do lote 1):
//   1. o interruptor "o atendente também faz ajuste" acerta o perfil "Atendente" na mesma transação
//      (e o PUT /config, com a config velha da tela, não desfaz o interruptor);
//   2. ações do atendente de hoje sem chave própria (ROTA_CHAVE) ficam com chaves do padrão do atendente;
//   3. Equipe: POST e PUT /usuarios ligam o perfil na hora e limpam tudo quando a pessoa deixa de ser atendente;
//   4. pode(): sem a lista, o padrão só vale para quem não tem perfil; com perfil, nega;
//   5. server.js: a preparação das permissões não derruba a subida.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const { zerar, pular, ATENDENTE } = require('./ajuda-banco');
const catalogo = require('../public/compartilhado/js/permissoes.js');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const SUFIXO = String(Date.now()).slice(-6);
const AJUSTE = 'caixa.ajustar_diferenca';

test('ROTA_CHAVE: ações do atendente sem chave própria usam chaves do padrão, e a rota é guardada por elas (lote 2)', () => {
  const { ROTA_CHAVE } = require('../src/permissoes');
  const rotas = fs.readFileSync(path.join(__dirname, '..', 'src', 'rotas.js'), 'utf8');
  const rotasCaixa = fs.readFileSync(path.join(__dirname, '..', 'src', 'caixa', 'rotas.js'), 'utf8');
  const esperado = {
    'POST /loja/aberta': 'tela.pedidos',
    'POST /loja/mesas': 'tela.comandas',
    'GET /mesas/:numero/qr.svg': 'tela.comandas',
    'GET /mesas/imprimir': 'tela.comandas',
    'POST /financeiro/movimentos/:id/anexos': 'tela.movimentacoes',
    'GET /financeiro/anexos/:id': 'tela.movimentacoes',
    'POST /clientes/novo': 'tela.clientes',
  };
  assert.deepEqual(ROTA_CHAVE, esperado);
  for (const [rota, chave] of Object.entries(ROTA_CHAVE)) {
    assert.ok(catalogo.ATENDENTE_PADRAO.includes(chave), `${rota}: ${chave} está no padrão (o atendente migrado continua com ela)`);
    const [metodo, url] = rota.split(' ');
    const [arquivo, caminho] = url.startsWith('/financeiro/') ? [rotasCaixa, url.slice('/financeiro'.length)] : [rotas, url];
    /* Lote 2: a guarda da rota é exigirPode com essa chave (o /clientes/novo aceita também a Frente de caixa) */
    const guarda = arquivo.match(new RegExp(`^r\\.${metodo.toLowerCase()}\\('${caminho.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}', (exigirPode\\([^)]*\\)),`, 'm'));
    assert.ok(guarda, `${rota} existe e tem guarda exigirPode`);
    assert.ok(guarda[1].includes(`'${chave}'`), `${rota}: a guarda ${guarda[1]} usa ${chave}`);
  }
});

test('pode(): sem a lista, o padrão só vale para quem não tem perfil', () => {
  const permissoes = require('../src/permissoes');
  for (const k of catalogo.CHAVES) {
    assert.equal(permissoes.pode({ perfil: 'atendente', perfilId: 7 }, k), false, `com perfil e sem lista nega ${k}`);
    assert.equal(permissoes.pode({ perfil: 'atendente', perfilId: null }, k), permissoes.padraoDaLoja().includes(k), `sem perfil: o padrão ${k}`);
    assert.equal(permissoes.pode({ perfil: 'atendente' }, k), permissoes.padraoDaLoja().includes(k), `perfilId ausente = sem perfil ${k}`);
    assert.equal(permissoes.pode({ perfil: 'atendente', perfilId: 7, permissoes: [k] }, k), true, `com a lista vale a lista ${k}`);
    assert.equal(permissoes.pode({ perfil: 'admin', perfilId: 7 }, k), true);
  }
  /* daLinha sempre traz a lista e o perfilId (é o que o lerSessao do lote 2 usa) */
  const semPerfil = permissoes.daLinha({ perfil: 'atendente', perfil_id: null, permissoes_mais: ['tela.relatorios'], permissoes_menos: ['exportar'] });
  assert.equal(semPerfil.perfilId, null);
  assert.ok(semPerfil.permissoes.includes('tela.relatorios') && !semPerfil.permissoes.includes('exportar'));
  const perfilSemLista = permissoes.daLinha({ perfil: 'atendente', perfil_id: 3, perfil_permissoes: null });
  assert.deepEqual(perfilSemLista.permissoes, [], 'perfil sem lista: nada (nega)');
  assert.deepEqual(permissoes.daLinha({ perfil: 'garcom', perfil_id: 3, perfil_permissoes: catalogo.CHAVES }).permissoes, []);
});

test('server.js: a preparação das permissões fica num try/catch e não derruba a subida', () => {
  const server = fs.readFileSync(path.join(__dirname, '..', 'src', 'server.js'), 'utf8');
  const funcao = server.match(/async function prepararPermissoes\(\) \{([\s\S]*?)\r?\n\}/);
  assert.ok(funcao, 'existe prepararPermissoes');
  assert.match(funcao[1], /try \{[\s\S]*require\('\.\/permissoes'\)\.preparar\(\)[\s\S]*\} catch \(err\) \{[\s\S]*console\.error/);
  assert.match(server, /await loja\.carregar\(\);\r?\n\s*await prepararPermissoes\(\);/);
  assert.equal((server.match(/permissoes'\)\.preparar\(\)/g) || []).length, 1, 'só chamada dentro do try');
});

test('permissões · lote 1b (banco)', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  const permissoes = require('../src/permissoes');
  const ajustes = require('../src/caixa/ajustes');
  await loja.carregar();

  const { rows: [antes] } = await db.query('SELECT config FROM loja WHERE id = 1');
  const criados = [];
  async function limpar() {
    await db.query("UPDATE usuarios SET perfil_id = NULL, permissoes_mais = '{}', permissoes_menos = '{}', teto_ajuste = NULL");
    await db.query('DELETE FROM perfis');
    await db.query('DELETE FROM caixa_marcos WHERE nome = $1', [permissoes.MARCO]);
  }
  t.after(async () => {
    if (criados.length) await db.query('DELETE FROM usuarios WHERE id = ANY($1)', [criados]);
    await limpar();
    await db.query('UPDATE loja SET config = $1 WHERE id = 1', [antes.config]);
    await loja.carregar();
  });
  const ADMIN = { nome: 'Dono', perfil: 'admin' };
  const doSistema = async () => (await db.query("SELECT * FROM perfis WHERE sistema = 'atendente'")).rows[0];
  const linha = async (id) => (await db.query('SELECT perfil, perfil_id, permissoes_mais, permissoes_menos, teto_ajuste FROM usuarios WHERE id = $1', [id])).rows[0];

  await t.test('interruptor: migrar, ligar, desligar; pode com a lista = pode sem a lista, sempre', async () => {
    await limpar();
    await ajustes.definirQuem({ atendente: false }, ADMIN);
    await permissoes.preparar();
    const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ('Teste Bia', $1, 'x', 'atendente') RETURNING id", [`bia_1b_${SUFIXO}`]);
    criados.push(u.id);
    await permissoes.preparar();

    const confere = async (ligado, quando) => {
      assert.equal(loja.obter().config.caixa.atendenteAjusta, ligado, `${quando}: config na memória`);
      const { rows: [l] } = await db.query("SELECT (config->'caixa'->>'atendenteAjusta') = 'true' AS ajusta FROM loja WHERE id = 1");
      assert.equal(l.ajusta, ligado, `${quando}: config no banco`);
      assert.equal((await doSistema()).permissoes.includes(AJUSTE), ligado, `${quando}: perfil "Atendente"`);
      const p = await permissoes.daPessoa(u.id);
      for (const k of catalogo.CHAVES) {
        assert.equal(permissoes.pode({ perfil: 'atendente', perfilId: p.perfilId, permissoes: p.permissoes }, k), permissoes.pode({ perfil: 'atendente' }, k), `${quando}: ${k}`);
      }
      assert.equal(permissoes.pode({ perfil: 'atendente', permissoes: p.permissoes }, AJUSTE), ajustes.podeAjustar(ATENDENTE), `${quando}: igual à regra de hoje`);
    };
    await confere(false, 'migrado');
    await ajustes.definirQuem({ atendente: true }, ADMIN);
    await confere(true, 'ligado');
    await ajustes.definirQuem({ atendente: true }, ADMIN);
    assert.equal((await doSistema()).permissoes.filter((k) => k === AJUSTE).length, 1, 'ligar duas vezes não repete a chave');
    await ajustes.definirQuem({ atendente: false }, ADMIN);
    await confere(false, 'desligado');
    await ajustes.definirQuem({ atendente: true }, ADMIN);
    await confere(true, 'religado');

    /* A tela de Configurações manda a config inteira, de antes do interruptor: não desfaz o interruptor */
    const velha = structuredClone(loja.obter().config);
    velha.caixa.atendenteAjusta = false;
    await loja.salvarConfig(velha);
    await confere(true, 'depois do PUT /config com a config velha');
    await ajustes.definirQuem({ atendente: false }, ADMIN);
    await confere(false, 'desligado de novo');
    await assert.rejects(ajustes.definirQuem({ atendente: true }, { nome: 'Ana', perfil: 'atendente' }), (e) => e.status === 403);
    await confere(false, 'atendente não muda o interruptor');
  });

  await t.test('interruptor antes da migração: a migração copia o valor do banco', async () => {
    await limpar();
    await ajustes.definirQuem({ atendente: true }, ADMIN); // sem perfil ainda: só a config muda
    await permissoes.preparar();
    assert.ok((await doSistema()).permissoes.includes(AJUSTE));
    await ajustes.definirQuem({ atendente: false }, ADMIN);
    assert.ok(!(await doSistema()).permissoes.includes(AJUSTE));
  });

  /* Equipe pelas rotas de verdade (POST e PUT /usuarios), com a sessão de um administrador */
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const { lerSessao } = require('../src/auth');
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', lerSessao(db), require('../src/rotas'));
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
  const servidor = await new Promise((ok) => { const sv = app.listen(0, () => ok(sv)); });
  servidor.keepAliveTimeout = 1;
  t.after(() => new Promise((ok) => servidor.close(ok)));
  const base = `http://127.0.0.1:${servidor.address().port}/api`;
  const { rows: [adm] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ('Teste Dono', $1, 'x', 'admin') RETURNING id", [`dono_1b_${SUFIXO}`]);
  criados.push(adm.id);
  const cookie = `fomito_sessao=${jwt.sign({ id: adm.id }, process.env.JWT_SECRET)}`;
  const chamar = async (metodo, url, corpo) => {
    const r = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify(corpo) });
    return { status: r.status, corpo: await r.json().catch(() => ({})) };
  };
  const idDe = async (usuario) => {
    const { rows: [u] } = await db.query('SELECT id FROM usuarios WHERE usuario = $1', [usuario]);
    if (u && !criados.includes(u.id)) criados.push(u.id);
    return u?.id;
  };

  await t.test('POST /usuarios: atendente entra no perfil "Atendente" na hora; os outros tipos, sem perfil', async () => {
    await limpar();
    await permissoes.preparar();
    const sistema = await doSistema();
    for (const perfil of ['atendente', 'garcom', 'motoboy', 'admin']) {
      const usuario = `${perfil.slice(0, 4)}_n1b_${SUFIXO}`;
      const r = await chamar('POST', '/usuarios', { nome: `Teste ${perfil}`, usuario, senha: 'abcd', perfil });
      assert.equal(r.status, 200, JSON.stringify(r.corpo));
      const l = await linha(await idDe(usuario));
      assert.equal(l.perfil_id, perfil === 'atendente' ? sistema.id : null, perfil);
    }
    /* Usuário repetido continua 409 (a transação nova não mudou isso) */
    const rep = await chamar('POST', '/usuarios', { nome: 'Outro', usuario: `aten_n1b_${SUFIXO}`, senha: 'abcd', perfil: 'atendente' });
    assert.equal(rep.status, 409);
  });

  await t.test('PUT /usuarios: passa a ser atendente → perfil na hora; deixa de ser → tudo limpo; quem continua fica no perfil dele', async () => {
    const sistema = await doSistema();
    const usuario = `troca_1b_${SUFIXO}`;
    assert.equal((await chamar('POST', '/usuarios', { nome: 'Teste Troca', usuario, senha: 'abcd', perfil: 'garcom' })).status, 200);
    const id = await idDe(usuario);
    assert.equal((await linha(id)).perfil_id, null);

    const put = (perfil) => chamar('PUT', `/usuarios/${usuario}`, { nome: 'Teste Troca', usuario, perfil });
    assert.equal((await put('atendente')).status, 200);
    assert.equal((await linha(id)).perfil_id, sistema.id, 'garçom → atendente: perfil do sistema, sem esperar o reinício');

    /* Atendente num perfil próprio, com ajustes só dele: continuar atendente não mexe em nada */
    const { rows: [gerente] } = await db.query("INSERT INTO perfis (nome, permissoes, teto_ajuste) VALUES ('Gerente do teste', '{tela.relatorios}', 15) RETURNING id");
    await db.query("UPDATE usuarios SET perfil_id = $2, permissoes_mais = '{caixa.todos}', permissoes_menos = '{exportar}', teto_ajuste = 5 WHERE id = $1", [id, gerente.id]);
    assert.equal((await put('atendente')).status, 200);
    assert.deepEqual(await linha(id), { perfil: 'atendente', perfil_id: gerente.id, permissoes_mais: ['caixa.todos'], permissoes_menos: ['exportar'], teto_ajuste: 5 });

    /* Deixou de ser atendente: perfil, liberadas, bloqueadas e teto voltam a vazio */
    for (const outro of ['motoboy', 'garcom', 'admin']) {
      await db.query("UPDATE usuarios SET perfil_id = $2, permissoes_mais = '{caixa.todos}', permissoes_menos = '{exportar}', teto_ajuste = 5 WHERE id = $1", [id, gerente.id]);
      assert.equal((await put(outro)).status, 200);
      assert.deepEqual(await linha(id), { perfil: outro, perfil_id: null, permissoes_mais: [], permissoes_menos: [], teto_ajuste: null }, outro);
    }
    /* Voltou a ser atendente: perfil do sistema, sem nada guardado de antes */
    assert.equal((await put('atendente')).status, 200);
    assert.deepEqual(await linha(id), { perfil: 'atendente', perfil_id: sistema.id, permissoes_mais: [], permissoes_menos: [], teto_ajuste: null });

    /* O perfil Gerente ficou sem ninguém: pode ser excluído (nenhuma ligação esquecida) */
    await db.query('DELETE FROM perfis WHERE id = $1', [gerente.id]);
  });

  await t.test('sem o perfil do sistema (preparação falhou ou ainda não rodou): POST de atendente funciona e fica no padrão', async () => {
    await limpar();
    const usuario = `semp_1b_${SUFIXO}`;
    assert.equal((await chamar('POST', '/usuarios', { nome: 'Teste Sem Perfil', usuario, senha: 'abcd', perfil: 'atendente' })).status, 200);
    const id = await idDe(usuario);
    assert.equal((await linha(id)).perfil_id, null);
    const p = await permissoes.daPessoa(id);
    assert.deepEqual(p.permissoes, permissoes.padraoDaLoja());
    await permissoes.preparar();
    assert.equal((await linha(id)).perfil_id, (await doSistema()).id, 'a próxima inicialização liga');
  });
});
