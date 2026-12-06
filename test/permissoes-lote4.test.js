// Etapa 4 · Permissões · lote 4: API da Equipe e dos Perfis.
//   • Só o administrador gere a Equipe e os Perfis: uma pessoa do painel com TODAS as chaves recebe 403 (escalada).
//   • Perfis: nome de 2 a 40 letras e único; chaves do catálogo; pelo menos uma tela; teto > 0 e ≤ 100 só com desconto.
//   • Excluir perfil com gente: 409. O "Atendente" do sistema não se exclui (e editar mantém a marca e o interruptor).
//   • POST/PUT /usuarios: perfilId, mais, menos e teto; corpo antigo { perfil: 'atendente' } cai no perfil do sistema.
//   • Decisão: atendente sem perfil depois da migração não pode nada (não é uma forma de dar acesso).
//   • O último administrador continua protegido.
const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { zerar, pular } = require('./ajuda-banco');
const catalogo = require('../public/compartilhado/js/permissoes.js');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });
const SUF = String(Date.now()).slice(-6);

test('permissões · lote 4 (Equipe e Perfis)', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  const permissoes = require('../src/permissoes');
  await loja.carregar();
  const criados = [];
  const limpar = async () => {
    await db.query("UPDATE usuarios SET perfil_id = NULL, permissoes_mais = '{}', permissoes_menos = '{}', teto_ajuste = NULL");
    await db.query('DELETE FROM perfis');
    await db.query('DELETE FROM caixa_marcos WHERE nome = ANY($1)', [[permissoes.MARCO, permissoes.MARCO_PRONTOS]]);
  };
  await limpar();
  t.after(async () => {
    const { rows } = await db.query('SELECT id FROM usuarios WHERE usuario LIKE $1', [`%_l4_${SUF}%`]);
    await db.query('DELETE FROM usuarios WHERE id = ANY($1)', [[...criados, ...rows.map((x) => x.id)]]);
    await limpar();
  });

  const express = require('express');
  const cookieParser = require('cookie-parser');
  const { lerSessao } = require('../src/auth');
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', lerSessao(db), require('../src/rotas'));
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
  const sv = await new Promise((ok) => { const x = app.listen(0, () => ok(x)); });
  sv.keepAliveTimeout = 1;
  t.after(() => new Promise((ok) => sv.close(ok)));
  const base = `http://127.0.0.1:${sv.address().port}/api`;
  const chamar = async (metodo, url, cookie, corpo) => {
    const r = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    return { status: r.status, corpo: await r.json().catch(() => ({})) };
  };
  const pessoa = async (tipo, perfilId = null) => {
    const usuario = `${tipo.slice(0, 4)}_l4_${SUF}_${criados.length}`;
    const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil, perfil_id) VALUES ($1, $2, 'x', $3, $4) RETURNING id",
      [`Teste ${tipo} ${criados.length}`, usuario, tipo, perfilId]);
    criados.push(u.id);
    return { id: u.id, usuario, cookie: `fomito_sessao=${jwt.sign({ id: u.id }, process.env.JWT_SECRET)}` };
  };
  const linha = async (usuario) => (await db.query('SELECT perfil, perfil_id, permissoes_mais, permissoes_menos, teto_ajuste FROM usuarios WHERE usuario = $1', [usuario])).rows[0];

  await permissoes.preparar();
  /* O interruptor "o atendente também faz ajuste" volta como estava (o mesmo banco serve os outros arquivos) */
  const ajustavaAntes = loja.obter().config.caixa?.atendenteAjusta === true;
  t.after(() => require('../src/caixa/ajustes').definirQuem({ atendente: ajustavaAntes }, { nome: 'Dono', perfil: 'admin' }));
  const { rows: [sistema] } = await db.query("SELECT id FROM perfis WHERE sistema = 'atendente'");
  const admin = await pessoa('admin');
  const atendente = await pessoa('atendente', sistema.id);
  const { rows: [tudo] } = await db.query('INSERT INTO perfis (nome, permissoes, teto_ajuste) VALUES ($1, $2, 50) RETURNING id', [`Tudo ${SUF}`, catalogo.CHAVES]);
  const comTudo = await pessoa('atendente', tudo.id);
  await db.query('UPDATE usuarios SET permissoes_mais = $2 WHERE id = $1', [comTudo.id, catalogo.CHAVES]);

  await t.test('escalada: pessoa do painel com TODAS as chaves não gere Equipe, Perfis nem o interruptor (403)', async () => {
    const e = await chamar('GET', '/estado', comTudo.cookie);
    assert.deepEqual(e.corpo.sessao.permissoes, catalogo.CHAVES, 'tem todas as chaves do catálogo');
    for (const [metodo, url, corpo] of [
      ['GET', '/usuarios'], ['POST', '/usuarios', { nome: 'Invasor', usuario: `inv_l4_${SUF}`, senha: 'abcd', perfil: 'admin' }],
      ['PUT', `/usuarios/${comTudo.usuario}`, { nome: 'Eu', usuario: comTudo.usuario, perfil: 'admin' }],
      ['PUT', `/usuarios/${atendente.usuario}`, { nome: 'Outro', usuario: atendente.usuario, perfil: 'atendente', perfilId: tudo.id }],
      ['DELETE', `/usuarios/${admin.usuario}`],
      ['GET', '/perfis'], ['POST', '/perfis', { nome: 'Novo', permissoes: ['tela.pedidos'] }],
      ['PUT', `/perfis/${sistema.id}`, { nome: 'Atendente', permissoes: catalogo.CHAVES }], ['DELETE', `/perfis/${tudo.id}`],
      ['PUT', '/financeiro/ajustes/quem', { atendente: true }],
    ]) {
      assert.equal((await chamar(metodo, url, comTudo.cookie, corpo)).status, 403, `${metodo} ${url}`);
    }
    assert.equal((await linha(comTudo.usuario)).perfil, 'atendente', 'não virou administrador');
    assert.equal((await linha(atendente.usuario)).perfil_id, sistema.id, 'não mudou o perfil de ninguém');
    const { rows: [inv] } = await db.query('SELECT 1 FROM usuarios WHERE usuario = $1', [`inv_l4_${SUF}`]);
    assert.equal(inv, undefined, 'não criou ninguém');
    assert.equal((await chamar('GET', '/perfis', atendente.cookie)).status, 403);
    assert.equal((await chamar('GET', '/usuarios', atendente.cookie)).status, 403);
  });

  await t.test('perfis: validações (400), nome repetido (409), criar, editar e listar', async () => {
    const criar = (corpo) => chamar('POST', '/perfis', admin.cookie, corpo);
    const caso = async (corpo, status, texto) => {
      const r = await criar(corpo);
      assert.equal(r.status, status, `${JSON.stringify(corpo)} → ${JSON.stringify(r.corpo)}`);
      if (texto) assert.match(r.corpo.error, texto);
    };
    await caso({ nome: `Ruim ${SUF}`, permissoes: ['tela.pedidos', 'admin.tudo'] }, 400, /Permissão desconhecida: admin\.tudo/);
    await caso({ nome: `Ruim ${SUF}`, permissoes: 'tela.pedidos' }, 400, /lista/);
    await caso({ nome: `Ruim ${SUF}`, permissoes: ['tela.pedidos', 'pedidos.desconto'], teto: 150 }, 400, /de 0% a 100%/);
    /* Decisão do dono de 07/12: com desconto, o limite é obrigatório (0 a 100; 0 é aceito, conferido em respostas-dono-0712) */
    await caso({ nome: `Ruim ${SUF}`, permissoes: ['tela.pedidos', 'pedidos.desconto'], teto: -1 }, 400, /de 0% a 100%/);
    await caso({ nome: `Ruim ${SUF}`, permissoes: ['tela.pedidos', 'pedidos.desconto'] }, 400, /Informe o limite de desconto do perfil/);
    await caso({ nome: `Ruim ${SUF}`, permissoes: ['tela.pedidos'], teto: 10 }, 400, /só vale com a permissão "Dar desconto/);
    await caso({ nome: `Ruim ${SUF}`, permissoes: ['pedidos.cancelar', 'exportar'] }, 400, /pelo menos uma tela/);
    await caso({ nome: `Ruim ${SUF}`, permissoes: [] }, 400, /pelo menos uma tela/);
    await caso({ nome: 'X', permissoes: ['tela.pedidos'] }, 400, /de 2 a 40/);
    await caso({ nome: 'A'.repeat(41), permissoes: ['tela.pedidos'] }, 400, /de 2 a 40/);
    const novo = await criar({ nome: `Balcão ${SUF}`, permissoes: ['tela.pedidos', 'pedidos.desconto', 'tela.pedidos'], teto: '12,5' });
    assert.equal(novo.status, 200, JSON.stringify(novo.corpo));
    assert.deepEqual(novo.corpo.permissoes, ['tela.pedidos', 'pedidos.desconto'], 'sem repetir, na ordem do catálogo');
    assert.equal(novo.corpo.teto, 12.5);
    assert.equal(novo.corpo.pessoas, 0);
    await caso({ nome: `Balcão ${SUF}`, permissoes: ['tela.pedidos'] }, 409, /Já existe um perfil com esse nome/);
    const ed = await chamar('PUT', `/perfis/${novo.corpo.id}`, admin.cookie, { nome: `Balcão 2 ${SUF}`, permissoes: ['tela.pedidos', 'tela.comandas'], teto: null });
    assert.equal(ed.status, 200, JSON.stringify(ed.corpo));
    assert.deepEqual([ed.corpo.nome, ed.corpo.permissoes, ed.corpo.teto], [`Balcão 2 ${SUF}`, ['tela.pedidos', 'tela.comandas'], null]);
    assert.equal((await chamar('PUT', `/perfis/${novo.corpo.id}`, admin.cookie, { nome: `Balcão 2 ${SUF}`, permissoes: ['tela.pedidos'], teto: 150 })).status, 400);
    assert.equal((await chamar('PUT', '/perfis/999999', admin.cookie, { nome: 'Nenhum', permissoes: ['tela.pedidos'] })).status, 404);
    const lista = await chamar('GET', '/perfis', admin.cookie);
    assert.equal(lista.status, 200);
    assert.equal(lista.corpo.perfis[0].sistema, 'atendente', 'o do sistema vem primeiro');
    assert.ok(lista.corpo.perfis.some((p) => p.nome === 'Gerente') && lista.corpo.perfis.some((p) => p.nome === 'Caixa'), 'com os prontos');
    assert.equal(lista.corpo.catalogo.length, catalogo.CHAVES.length, 'e o catálogo para a tela');
    assert.equal(lista.corpo.perfis.find((p) => p.id === sistema.id).pessoas, 1);
  });

  await t.test('excluir: perfil com gente 409; sem ninguém sai; o "Atendente" do sistema nunca', async () => {
    const r = await chamar('DELETE', `/perfis/${tudo.id}`, admin.cookie);
    assert.equal(r.status, 409);
    assert.match(r.corpo.error, /tem 1 pessoa\. Troque o perfil/);
    const s1 = await chamar('DELETE', `/perfis/${sistema.id}`, admin.cookie);
    assert.equal(s1.status, 409);
    assert.match(s1.corpo.error, /perfil do sistema/);
    /* Mesmo sem ninguém ligado */
    await db.query("UPDATE usuarios SET perfil_id = $2 WHERE perfil_id = $1", [sistema.id, tudo.id]);
    assert.equal((await chamar('DELETE', `/perfis/${sistema.id}`, admin.cookie)).status, 409);
    await db.query('UPDATE usuarios SET perfil_id = $2 WHERE id = $1', [atendente.id, sistema.id]);
    const { rows: [livre] } = await db.query("INSERT INTO perfis (nome, permissoes) VALUES ($1, '{tela.pedidos}') RETURNING id", [`Livre ${SUF}`]);
    const ok = await chamar('DELETE', `/perfis/${livre.id}`, admin.cookie);
    assert.equal(ok.status, 200);
    assert.equal(ok.corpo.excluido, true);
    assert.equal((await chamar('DELETE', `/perfis/${livre.id}`, admin.cookie)).status, 404);
  });

  await t.test('o "Atendente" do sistema: editar mantém a marca e acerta o interruptor de Configurações › Caixa', async () => {
    const base = catalogo.padraoDoAtendente(false);
    const com = await chamar('PUT', `/perfis/${sistema.id}`, admin.cookie, { nome: 'Atendente', permissoes: [...base, 'caixa.ajustar_diferenca'] });
    assert.equal(com.status, 200, JSON.stringify(com.corpo));
    assert.equal(com.corpo.sistema, 'atendente');
    assert.equal(loja.obter().config.caixa.atendenteAjusta, true, 'o interruptor acompanha o perfil');
    const sem = await chamar('PUT', `/perfis/${sistema.id}`, admin.cookie, { nome: 'Atendente', permissoes: base });
    assert.equal(sem.status, 200);
    assert.equal(loja.obter().config.caixa.atendenteAjusta, false);
    const { rows: [l] } = await db.query("SELECT (config->'caixa'->>'atendenteAjusta') = 'true' AS ajusta FROM loja WHERE id = 1");
    assert.equal(l.ajusta, false, 'no banco também');
    /* "Desligar" o perfil do sistema (sem nenhuma tela) não passa */
    assert.equal((await chamar('PUT', `/perfis/${sistema.id}`, admin.cookie, { nome: 'Atendente', permissoes: [] })).status, 400);
  });

  await t.test('POST e PUT /usuarios: perfil, liberadas, bloqueadas e teto; corpo antigo cai no perfil do sistema', async () => {
    const { rows: [gerente] } = await db.query("SELECT id FROM perfis WHERE nome = 'Gerente'");
    const criar = (u, extra = {}) => chamar('POST', '/usuarios', admin.cookie, { nome: `Teste ${u}`, usuario: u, senha: 'abcd', perfil: 'atendente', ...extra });
    /* Corpo antigo */
    const antigo = `velho_l4_${SUF}`;
    assert.equal((await criar(antigo)).status, 200);
    assert.equal((await linha(antigo)).perfil_id, sistema.id);
    /* Com o acesso */
    const novo = `novo_l4_${SUF}`;
    const r = await criar(novo, { perfilId: gerente.id, mais: ['tela.equipe'], menos: ['exportar'], teto: 5 });
    assert.equal(r.status, 200, JSON.stringify(r.corpo));
    assert.deepEqual(await linha(novo), { perfil: 'atendente', perfil_id: gerente.id, permissoes_mais: ['tela.equipe'], permissoes_menos: ['exportar'], teto_ajuste: 5 });
    /* Validações: nada é criado */
    for (const [extra, texto] of [
      [{ mais: ['tela.pedidos', 'admin.tudo'] }, /Permissão desconhecida/], [{ menos: 'exportar' }, /lista/],
      [{ teto: 150 }, /no máximo 100%/], [{ perfilId: 999999 }, /Perfil não encontrado/], [{ perfilId: null }, /Escolha o perfil/],
      [{ teto: 5 }, /só vale com a permissão "Dar desconto/], // o Atendente do sistema não tem desconto
    ]) {
      const u = `ruim_l4_${SUF}_${Math.floor(Math.random() * 1e6)}`;
      const x = await criar(u, extra);
      assert.equal(x.status, 400, `${JSON.stringify(extra)} → ${JSON.stringify(x.corpo)}`);
      assert.match(x.corpo.error, texto);
      assert.equal(await linha(u), undefined, 'ninguém criado');
    }
    /* PUT: troca o perfil; corpo antigo mantém o perfil e os ajustes */
    const put = (corpo) => chamar('PUT', `/usuarios/${novo}`, admin.cookie, { nome: `Teste ${novo}`, usuario: novo, perfil: 'atendente', ...corpo });
    assert.equal((await put({})).status, 200);
    assert.equal((await linha(novo)).perfil_id, gerente.id, 'corpo antigo: fica no perfil dele');
    assert.deepEqual((await linha(novo)).permissoes_mais, ['tela.equipe']);
    assert.equal((await put({ perfilId: sistema.id, teto: null, mais: [], menos: [] })).status, 200);
    assert.deepEqual(await linha(novo), { perfil: 'atendente', perfil_id: sistema.id, permissoes_mais: [], permissoes_menos: [], teto_ajuste: null });
    assert.equal((await put({ perfilId: null })).status, 400, 'atendente sem perfil não se aceita');
    /* GET /usuarios: o acesso de cada um, para a tela Equipe */
    const lista = await chamar('GET', '/usuarios', admin.cookie);
    assert.equal(lista.status, 200);
    const eu = lista.corpo.find((x) => x.usuario === novo);
    assert.equal(eu.perfilId, sistema.id);
    assert.equal(eu.perfilNome, 'Atendente');
    assert.deepEqual(eu.permissoes, catalogo.padraoDoAtendente(false));
    assert.equal(lista.corpo.find((x) => x.usuario === admin.usuario).perfil, 'admin');
    assert.equal(JSON.stringify(lista.corpo).includes('senha'), false, 'sem senha');
  });

  await t.test('atendente sem perfil depois da migração: usa o perfil do sistema (lote 6b) e a próxima subida liga', async () => {
    const solto = await pessoa('atendente', null);
    const { rows: [sis] } = await db.query("SELECT permissoes FROM perfis WHERE sistema = 'atendente'");
    const e = await chamar('GET', '/estado', solto.cookie);
    assert.equal(e.status, 200);
    assert.deepEqual(e.corpo.sessao.permissoes, catalogo.limpar(sis.permissoes), 'o do sistema, sem perder o acesso');
    assert.equal(e.corpo.sessao.perfilNome, 'Atendente');
    assert.equal((await chamar('GET', '/avaliacoes', solto.cookie)).status, 200);
    await permissoes.preparar();
    assert.equal((await linha(solto.usuario)).perfil_id, sistema.id, 'a próxima subida liga');
  });

  await t.test('o último administrador continua protegido', async () => {
    const eu = (corpo) => chamar('PUT', `/usuarios/${admin.usuario}`, admin.cookie, { nome: 'Dono', usuario: admin.usuario, ...corpo });
    const r = await eu({ perfil: 'atendente', perfilId: sistema.id });
    assert.equal(r.status, 400);
    assert.match(r.corpo.error, /próprio acesso de administrador/);
    const d = await chamar('DELETE', `/usuarios/${admin.usuario}`, admin.cookie);
    assert.equal(d.status, 400);
    assert.equal((await linha(admin.usuario)).perfil, 'admin');
    /* Outro administrador rebaixado por este: o sistema ainda tem um */
    const outro = await pessoa('admin');
    assert.equal((await chamar('PUT', `/usuarios/${outro.usuario}`, admin.cookie, { nome: 'Outro', usuario: outro.usuario, perfil: 'atendente' })).status, 200);
    assert.equal((await linha(outro.usuario)).perfil_id, sistema.id, 'rebaixado a atendente: entra no perfil do sistema');
  });
});
