// Menu do usuário (05/12/2026): "Alterar minha senha", "Sair de todos os aparelhos" e "Ajuda e suporte".
//   • A troca exige a senha atual, a nova com pelo menos 4 caracteres e diferente da atual.
//   • Trocou a senha: os outros aparelhos saem e este continua (a sessão leva a marca da senha).
//   • Sair de todos: a versão das sessões da pessoa sobe e todo aparelho sai, inclusive este.
//   • A rota mexe só na conta de quem está logado (o atendente não troca a senha de outra pessoa).
//   • Coluna nova (usuarios.sessao_versao, padrão 0): quem já estava logado continua logado.
//   • Revisão independente: cookie sem marca deixa de valer depois de qualquer troca de senha ou "Sair de todos";
//     marca velha é recusada sem apagar o cookie (corrida com a troca); 5 erros seguidos da senha atual pedem login;
//     tipos e tamanho (72) conferidos; o commit da publicação só para o administrador.
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const { zerar, pular } = require('./ajuda-banco');

test('menu do usuário: senha, sair de todos os aparelhos e ajuda', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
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
  const base = `http://127.0.0.1:${servidor.address().port}/api`;

  /* Pessoas só deste teste (apagadas no fim) */
  const SUFIXO = Date.now().toString(36);
  const criados = [];
  const criar = async (apelido, perfil, senha) => {
    const usuario = `${apelido}_${SUFIXO}`;
    const { rows: [u] } = await db.query('INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ($1, $2, $3, $4) RETURNING id, usuario',
      [`Teste ${apelido}`, usuario, await bcrypt.hash(senha, 10), perfil]);
    criados.push(u.id);
    return u;
  };
  t.after(async () => {
    await new Promise((ok) => servidor.close(ok));
    if (criados.length) await db.query('DELETE FROM usuarios WHERE id = ANY($1)', [criados]);
    await db.pool.end();
  });

  const chamar = async (metodo, url, { cookie, corpo } = {}) => {
    const r = await fetch(base + url, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    /* O cookie novo da sessão (quando o servidor manda um): o navegador troca o antigo por ele */
    const novo = r.headers.getSetCookie().find((c) => c.startsWith('fomito_sessao='));
    return { status: r.status, dados: await r.json().catch(() => ({})), setCookie: novo || null, cookie: novo && !/fomito_sessao=;/.test(novo) ? novo.split(';')[0] : null, apagou: !!novo && /fomito_sessao=;/.test(novo) };
  };
  const entrar = async (usuario, senha) => {
    const r = await chamar('POST', '/login', { corpo: { usuario, senha } });
    return r.status === 200 ? r.cookie : null;
  };
  /* Sessão vale? (qualquer rota de quem está logado serve; esta não mexe em nada) */
  const vale = async (cookie) => (await chamar('GET', '/conta/ajuda', { cookie })).status === 200;

  await t.test('sem login: as rotas da conta pedem login', async () => {
    assert.equal((await chamar('POST', '/conta/senha', { corpo: { atual: 'x', nova: 'yyyy' } })).status, 401);
    assert.equal((await chamar('POST', '/conta/sair-de-todos')).status, 401);
    assert.equal((await chamar('GET', '/conta/ajuda')).status, 401);
  });

  await t.test('senha atual errada, nova curta ou igual à atual: recusa (4xx) e a senha não muda', async () => {
    const u = await criar('ana', 'atendente', 'senha1');
    const cookie = await entrar(u.usuario, 'senha1');
    assert.ok(cookie);

    const errada = await chamar('POST', '/conta/senha', { cookie, corpo: { atual: 'outra', nova: 'nova123' } });
    assert.equal(errada.status, 400, 'senha atual errada não é 401 (o 401 manda a tela para o Portal)');
    assert.match(errada.dados.error, /senha atual não confere/);

    const curta = await chamar('POST', '/conta/senha', { cookie, corpo: { atual: 'senha1', nova: 'abc' } });
    assert.equal(curta.status, 400);
    assert.match(curta.dados.error, /pelo menos 4 caracteres/);

    const igual = await chamar('POST', '/conta/senha', { cookie, corpo: { atual: 'senha1', nova: 'senha1' } });
    assert.equal(igual.status, 400);
    assert.match(igual.dados.error, /diferente da atual/);

    assert.ok(await entrar(u.usuario, 'senha1'), 'a senha antiga continua valendo');
    assert.ok(await vale(cookie), 'a sessão continua');
  });

  await t.test('troca certa: entra com a nova, não com a antiga; o outro aparelho sai e este continua', async () => {
    const u = await criar('bia', 'garcom', 'antiga1');
    const aqui = await entrar(u.usuario, 'antiga1');
    const outro = await entrar(u.usuario, 'antiga1');
    assert.ok(await vale(aqui));
    assert.ok(await vale(outro));

    const r = await chamar('POST', '/conta/senha', { cookie: aqui, corpo: { atual: 'antiga1', nova: 'nova123' } });
    assert.equal(r.status, 200);
    assert.ok(r.cookie, 'este aparelho recebe a sessão com a marca nova');

    assert.equal(await vale(r.cookie), true, 'este aparelho continua entrado');
    assert.equal(await vale(outro), false, 'o outro aparelho saiu');
    assert.equal(await vale(aqui), false, 'o cookie antigo (que o navegador já trocou) não vale mais');
    assert.ok(await entrar(u.usuario, 'nova123'), 'entra com a senha nova');
    assert.equal(await entrar(u.usuario, 'antiga1'), null, 'não entra com a senha antiga');
  });

  await t.test('sair de todos os aparelhos: todos saem, inclusive este; entrar de novo funciona', async () => {
    const u = await criar('caio', 'motoboy', 'moto12');
    const aqui = await entrar(u.usuario, 'moto12');
    const outro = await entrar(u.usuario, 'moto12');
    const r = await chamar('POST', '/conta/sair-de-todos', { cookie: aqui });
    assert.equal(r.status, 200);
    assert.ok(r.apagou, 'o cookie deste aparelho é apagado');
    assert.equal(await vale(aqui), false, 'este aparelho saiu');
    assert.equal(await vale(outro), false, 'o outro aparelho saiu');
    const { rows: [linha] } = await db.query('SELECT sessao_versao FROM usuarios WHERE id = $1', [u.id]);
    assert.equal(linha.sessao_versao, 1);

    const denovo = await entrar(u.usuario, 'moto12');
    assert.ok(await vale(denovo), 'login novo vale normalmente');
    /* Depois de sair de todos, trocar a senha mantém este aparelho (a marca leva a versão) */
    const troca = await chamar('POST', '/conta/senha', { cookie: denovo, corpo: { atual: 'moto12', nova: 'moto34' } });
    assert.equal(troca.status, 200);
    assert.ok(await vale(troca.cookie));
  });

  await t.test('o atendente só troca a própria senha: nada no corpo escolhe outra pessoa', async () => {
    const atendente = await criar('dani', 'atendente', 'dani12');
    const alvo = await criar('edu', 'admin', 'edu123');
    const cookieAtendente = await entrar(atendente.usuario, 'dani12');
    const cookieAlvo = await entrar(alvo.usuario, 'edu123');

    /* Com a senha do outro como "atual": recusado (a conferência é com a senha de quem está logado) */
    const comSenhaDoOutro = await chamar('POST', '/conta/senha', { cookie: cookieAtendente, corpo: { usuario: alvo.usuario, id: alvo.id, atual: 'edu123', nova: 'invadida' } });
    assert.equal(comSenhaDoOutro.status, 400);
    /* Com a própria senha e o outro no corpo: muda só a do atendente */
    const comAPropria = await chamar('POST', '/conta/senha', { cookie: cookieAtendente, corpo: { usuario: alvo.usuario, id: alvo.id, atual: 'dani12', nova: 'dani34' } });
    assert.equal(comAPropria.status, 200);
    assert.ok(await entrar(alvo.usuario, 'edu123'), 'a senha do outro continua a mesma');
    assert.equal(await entrar(alvo.usuario, 'dani34'), null);
    assert.equal(await vale(cookieAlvo), true, 'a sessão do outro continua');
    assert.ok(await entrar(atendente.usuario, 'dani34'), 'mudou a do próprio atendente');

    /* Sair de todos também é só da própria conta */
    const sair = await chamar('POST', '/conta/sair-de-todos', { cookie: comAPropria.cookie, corpo: { usuario: alvo.usuario, id: alvo.id } });
    assert.equal(sair.status, 200);
    assert.equal(await vale(cookieAlvo), true, 'o outro continua entrado');
    /* E a rota do administrador para editar funcionários continua fechada ao atendente */
    const outroCookie = await entrar(atendente.usuario, 'dani34');
    const put = await chamar('PUT', `/usuarios/${alvo.usuario}`, { cookie: outroCookie, corpo: { nome: 'X', usuario: alvo.usuario, perfil: 'admin', senha: 'invadida' } });
    assert.equal(put.status, 403);
  });

  await t.test('coluna nova sessao_versao: as sessões que já existiam continuam valendo', async () => {
    const u = await criar('fabi', 'admin', 'fabi12');
    const { rows: [linha] } = await db.query('SELECT senha_hash, sessao_versao FROM usuarios WHERE id = $1', [u.id]);
    assert.equal(linha.sessao_versao, 0, 'a coluna nasce com 0');
    /* Cookie como era gerado antes desta mudança: marca = hash da senha (sem versão) */
    const marcaAntiga = crypto.createHash('sha256').update(linha.senha_hash).digest('base64url').slice(0, 12);
    const segredo = process.env.JWT_SECRET;
    const cookieAntigo = `fomito_sessao=${jwt.sign({ id: u.id, v: marcaAntiga }, segredo, { expiresIn: '30d' })}`;
    const cookieSemMarca = `fomito_sessao=${jwt.sign({ id: u.id }, segredo, { expiresIn: '30d' })}`; // de antes da marca da senha
    assert.equal(await vale(cookieAntigo), true, 'sessão do formato antigo continua');
    assert.equal(await vale(cookieSemMarca), true, 'sessão sem marca continua (e ganha a marca atual)');
    /* Depois de "Sair de todos", o formato antigo também sai */
    await chamar('POST', '/conta/sair-de-todos', { cookie: cookieAntigo });
    assert.equal(await vale(cookieAntigo), false);
  });

  /* ---------- Revisão independente (05/12) ---------- */
  const segredo = process.env.JWT_SECRET;
  const semMarcaDe = (u) => `fomito_sessao=${jwt.sign({ id: u.id }, segredo, { expiresIn: '30d' })}`;
  /* Recusado como sem login, SEM Set-Cookie: nem cookie novo (que daria a sessão de volta) nem apagar */
  const recusadoSemCookie = async (cookie, msg) => {
    const r = await chamar('GET', '/conta/ajuda', { cookie });
    assert.equal(r.status, 401, msg);
    assert.equal(r.setCookie, null, `${msg}: sem Set-Cookie`);
  };

  await t.test('S1: cookie sem marca deixa de valer depois de "Sair de todos" (e não ganha cookie novo)', async () => {
    const u = await criar('hugo', 'admin', 'hugo12');
    const semMarca = semMarcaDe(u);
    const antes = await chamar('GET', '/conta/ajuda', { cookie: semMarca });
    assert.equal(antes.status, 200, 'antes de qualquer troca, vale como hoje');
    assert.ok(antes.cookie, 'e ganha a marca atual');
    const r = await chamar('POST', '/conta/sair-de-todos', { cookie: await entrar(u.usuario, 'hugo12') });
    assert.equal(r.status, 200);
    await recusadoSemCookie(semMarca, 'sem marca depois de sair de todos');
    await recusadoSemCookie(antes.cookie, 'o cookie que ele ganhou antes também saiu');
  });

  await t.test('S1: cookie sem marca deixa de valer depois de trocar a senha pela rota própria', async () => {
    const u = await criar('iara', 'garcom', 'iara12');
    const semMarca = semMarcaDe(u);
    const r = await chamar('POST', '/conta/senha', { cookie: await entrar(u.usuario, 'iara12'), corpo: { atual: 'iara12', nova: 'iara34' } });
    assert.equal(r.status, 200);
    await recusadoSemCookie(semMarca, 'sem marca depois da troca de senha');
    assert.ok(await vale(r.cookie), 'quem trocou continua, com a marca nova');
  });

  await t.test('S1: cookie sem marca deixa de valer depois de o administrador trocar a senha (PUT /usuarios)', async () => {
    const adm = await criar('jose', 'admin', 'jose12');
    const fun = await criar('kati', 'motoboy', 'kati12');
    const semMarcaFun = semMarcaDe(fun);
    const semMarcaAdm = semMarcaDe(adm);
    const ca = await entrar(adm.usuario, 'jose12');
    const p1 = await chamar('PUT', `/usuarios/${fun.usuario}`, { cookie: ca, corpo: { nome: 'Teste kati', usuario: fun.usuario, perfil: 'motoboy', senha: 'kati34' } });
    assert.equal(p1.status, 200);
    assert.equal(p1.cookie, null, 'trocar a de outra pessoa não mexe no cookie do administrador');
    await recusadoSemCookie(semMarcaFun, 'sem marca do funcionário depois da troca pelo administrador');
    const p2 = await chamar('PUT', `/usuarios/${adm.usuario}`, { cookie: ca, corpo: { nome: 'Teste jose', usuario: adm.usuario, perfil: 'admin', senha: 'jose34' } });
    assert.equal(p2.status, 200);
    assert.ok(await vale(p2.cookie), 'o administrador continua, com a marca nova');
    await recusadoSemCookie(semMarcaAdm, 'sem marca do administrador depois da troca da própria senha');
  });

  await t.test('F1: depois da troca, um pedido com o cookie antigo é recusado sem apagar o cookie', async () => {
    const u = await criar('lia', 'garcom', 'lia123');
    const velho = await entrar(u.usuario, 'lia123');
    const tr = await chamar('POST', '/conta/senha', { cookie: velho, corpo: { atual: 'lia123', nova: 'lia456' } });
    assert.equal(tr.status, 200);
    /* Se esta resposta chegasse depois da resposta da troca e mandasse apagar, o navegador perderia o cookie novo */
    await recusadoSemCookie(velho, 'pedido atrasado com o cookie antigo');
    assert.ok(await vale(tr.cookie));
  });

  await t.test('duas trocas ao mesmo tempo da mesma pessoa: só uma vence', async () => {
    const u = await criar('mel', 'motoboy', 'mel123');
    const a = await entrar(u.usuario, 'mel123');
    const b = await entrar(u.usuario, 'mel123');
    const [ra, rb] = await Promise.all([
      chamar('POST', '/conta/senha', { cookie: a, corpo: { atual: 'mel123', nova: 'aaaa1' } }),
      chamar('POST', '/conta/senha', { cookie: b, corpo: { atual: 'mel123', nova: 'bbbb1' } }),
    ]);
    /* A que perde recebe 400 (a senha atual já mudou) ou 401 (a sessão dela já caiu com a troca da outra) */
    const [vence, perde] = ra.status === 200 ? [['aaaa1', ra], rb] : [['bbbb1', rb], ra];
    assert.equal(vence[1].status, 200);
    assert.ok([400, 401].includes(perde.status), `a outra recusada (${perde.status})`);
    assert.ok(await entrar(u.usuario, vence[0]), 'vale a senha de quem venceu');
    assert.equal(await entrar(u.usuario, vence[0] === 'aaaa1' ? 'bbbb1' : 'aaaa1'), null);
  });

  await t.test('5 erros seguidos da senha atual: todas as sessões saem e pede login; acertar zera a conta', async () => {
    const u = await criar('nina', 'atendente', 'nina12');
    const aqui = await entrar(u.usuario, 'nina12');
    const outro = await entrar(u.usuario, 'nina12');
    const errar = () => chamar('POST', '/conta/senha', { cookie: aqui, corpo: { atual: 'errada', nova: 'qualquer' } });
    for (let i = 0; i < 4; i++) assert.equal((await errar()).status, 400, `erro ${i + 1}`);
    /* Acertou a senha atual (a nova igual dá 400, mas a atual estava certa): a conta dos erros zera */
    const certa = await chamar('POST', '/conta/senha', { cookie: aqui, corpo: { atual: 'nina12', nova: 'nina12' } });
    assert.match(certa.dados.error, /diferente da atual/);
    for (let i = 0; i < 4; i++) assert.equal((await errar()).status, 400, `depois de zerar, erro ${i + 1}`);
    const quinto = await errar();
    assert.equal(quinto.status, 401);
    assert.equal(quinto.dados.error, 'Por segurança, entre novamente.');
    assert.ok(quinto.apagou, 'o cookie deste aparelho é apagado');
    assert.equal(await vale(aqui), false);
    assert.equal(await vale(outro), false, 'o outro aparelho também sai');
    assert.ok(await vale(await entrar(u.usuario, 'nina12')), 'o login (com limite próprio) continua funcionando, e a senha não mudou');
  });

  await t.test('corpo sem senha, com tipos estranhos ou senha longa: 400, nunca 500', async () => {
    const u = await criar('otto', 'garcom', 'otto12');
    const c = await entrar(u.usuario, 'otto12');
    const casos = [
      [{}, /Informe a senha atual/],
      [{ atual: ['otto12'], nova: 'nova12' }, /Informe a senha atual/],
      [{ atual: 'otto12', nova: { a: 1 } }, /pelo menos 4 caracteres/],
      [{ atual: 'otto12', nova: 'x'.repeat(73) }, /^A senha pode ter no máximo 72 caracteres\.$/],
      [{ atual: 'otto12', nova: 'é'.repeat(37) }, /no máximo 72/], // 37 letras com acento = 74 bytes
      [{ atual: 'otto12', nova: 'x'.repeat(5000) }, /no máximo 72/],
    ];
    for (const [corpo, msg] of casos) {
      const r = await chamar('POST', '/conta/senha', { cookie: c, corpo });
      assert.equal(r.status, 400, JSON.stringify(corpo).slice(0, 40));
      assert.match(r.dados.error, msg);
    }
    assert.equal((await chamar('POST', '/conta/senha', { cookie: c, corpo: { atual: 'otto12', nova: 'x'.repeat(72) } })).status, 200, '72 caracteres passam');
  });

  await t.test('ajuda e suporte: o commit da publicação só aparece para o administrador', async (tt) => {
    const antes = process.env.RENDER_GIT_COMMIT;
    process.env.RENDER_GIT_COMMIT = 'abcdef1234567';
    tt.after(() => { if (antes === undefined) delete process.env.RENDER_GIT_COMMIT; else process.env.RENDER_GIT_COMMIT = antes; });
    const versao = require('../package.json').version;
    const adm = await criar('paulo', 'admin', 'paulo1');
    const gar = await criar('quel', 'garcom', 'quel12');
    assert.equal((await chamar('GET', '/conta/ajuda', { cookie: await entrar(adm.usuario, 'paulo1') })).dados.versao, `${versao} (abcdef1)`);
    assert.equal((await chamar('GET', '/conta/ajuda', { cookie: await entrar(gar.usuario, 'quel12') })).dados.versao, versao);
  });

  await t.test('ajuda e suporte: contato padrão do suporte e versão do sistema', async () => {
    const u = await criar('gabi', 'garcom', 'gabi12');
    const r = await chamar('GET', '/conta/ajuda', { cookie: await entrar(u.usuario, 'gabi12') });
    assert.equal(r.status, 200);
    assert.ok(r.dados.versao.startsWith(require('../package.json').version));
    assert.equal(r.dados.suporte.nome, 'Miguel');
    assert.equal(r.dados.suporte.whatsapp, '(17) 99202-0369');
    assert.equal(r.dados.suporte.link, 'https://wa.me/5517992020369');
  });
});
