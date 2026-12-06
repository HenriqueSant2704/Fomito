// Segurança antes da publicação: os cenários da revisão de segurança transversal (06/12) viraram testes.
//   A2 · aviso às telas só das rotas que gravam, limite de conexões do /api/eventos por IP e junção dos avisos (250 ms)
// O mapa de rotas (test/permissoes-lote2.test.js) confere a marca do aviso rota por rota; aqui vão as chamadas de verdade.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { zerar, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const conexao = (ip = '10.0.0.1') => {
  const escritos = [];
  const res = { codigo: 200, corpo: null, set() {}, flushHeaders() {}, write(s) { escritos.push(s); }, status(c) { this.codigo = c; return this; }, json(b) { this.corpo = b; } };
  const req = Object.assign(new EventEmitter(), { ip });
  return { req, res, escritos };
};
const contarMudou = (escritos) => escritos.filter((s) => s.startsWith('event: mudou')).length;

/* ---------- A2 · sem banco ---------- */
test('A2 · /api/eventos: 20 conexões por IP sem sessão da equipe; a equipe tem vagas próprias; fechar libera a vaga', () => {
  const avisos = require('../src/avisos');
  const abertas = [];
  for (let i = 0; i < 20; i++) { const c = conexao('10.9.9.9'); assert.equal(avisos.assinar(c.req, c.res), true, `conexão ${i + 1}`); abertas.push(c); }
  const recusada = conexao('10.9.9.9');
  assert.equal(avisos.assinar(recusada.req, recusada.res), false);
  assert.equal(recusada.res.codigo, 429);
  assert.equal(recusada.escritos.length, 0, 'a recusada não vira conexão');
  /* Outro IP e a equipe no mesmo IP continuam entrando */
  const outro = conexao('10.9.9.8');
  assert.equal(avisos.assinar(outro.req, outro.res), true);
  const equipe = conexao('10.9.9.9');
  assert.equal(avisos.assinar(equipe.req, equipe.res, { equipe: true }), true);
  /* Fechou uma: a vaga volta */
  abertas.pop().req.emit('close');
  const denovo = conexao('10.9.9.9');
  assert.equal(avisos.assinar(denovo.req, denovo.res), true);
  for (const c of [...abertas, outro, equipe, denovo]) c.req.emit('close');
  assert.equal(avisos.conexoesPorIp().size, 0, 'nada fica contado depois de fechar');
});

test('A2 · junção: no máximo 1 "mudou" a cada 250 ms por tela, mesmo com gravações sem parar', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const avisos = require('../src/avisos');
  const a = conexao();
  avisos.assinar(a.req, a.res);
  /* 2 s com uma gravação a cada 10 ms (200 avisos) */
  for (let ms = 0; ms < 2000; ms += 10) { avisos.avisarMudanca(); t.mock.timers.tick(10); }
  const andar = (ms) => { for (let i = 0; i < ms; i += 10) t.mock.timers.tick(10); }; // de 10 em 10 ms: o relógio falso roda os prazos criados no meio
  andar(1000);
  const n = contarMudou(a.escritos);
  assert.ok(n >= 7 && n <= 9, `2 s de gravações viram ${n} avisos (até 8 + o último que ficou pendente)`);
  /* Um aviso sozinho, depois de calmo, sai em 60 ms como antes */
  avisos.avisarMudanca();
  t.mock.timers.tick(60);
  assert.equal(contarMudou(a.escritos), n + 1);
  andar(1000); // a pausa termina antes de o relógio falso sair (senão o próximo teste herda a pausa)
  a.req.emit('close');
});

test('A2 · marcar e responder: "clientes" vale mais que "telas"; aviso desconhecido derruba na subida', () => {
  const avisos = require('../src/avisos');
  const res = { locals: {} };
  avisos.marcar(res, 'clientes');
  avisos.marcar(res, 'telas');
  assert.equal(res.locals.mudou, 'clientes');
  assert.throws(() => avisos.responder(() => {}, 'tudo'), /Aviso desconhecido/);
  assert.equal(avisos.responder(() => {}).aviso, null);
  assert.equal(avisos.responder(() => {}, 'telas').aviso, 'telas');
});

/* ---------- Servidor de teste, montado como o src/server.js ---------- */
async function subir(db) {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const { lerSessao, lerSessaoCliente } = require('../src/auth');
  const avisos = require('../src/avisos');
  const seguranca = require('../src/seguranca');
  const contagem = { limpezas: 0 };
  const app = express();
  app.set('trust proxy', true); // os testes escolhem o IP pelo X-Forwarded-For
  /* A mesma ordem do src/server.js: M5 antes de ler o corpo, M6, cookies, aviso às telas, sessão e rotas */
  app.use('/api', seguranca.recusarDeFora);
  app.use(seguranca.lerCorpo);
  app.use(cookieParser());
  app.use('/api', avisos.aoTerminar(() => { contagem.limpezas++; }));
  app.use('/api', lerSessao(db), lerSessaoCliente(db), require('../src/rotas'));
  app.use((err, req, res, next) => {
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Arquivo muito grande.' });
    res.status(500).json({ error: err.message });
  });
  const sv = await new Promise((ok) => { const s = app.listen(0, () => ok(s)); });
  sv.keepAliveTimeout = 1;
  const base = `http://127.0.0.1:${sv.address().port}`;
  const chamar = async (metodo, url, { corpo, headers = {}, cookie } = {}) => {
    const h = { ...headers };
    /* Como o api.js: toda escrita vai com Content-Type JSON, mesmo sem corpo. null tira o cabeçalho */
    if (metodo !== 'GET' && h['Content-Type'] === undefined) h['Content-Type'] = 'application/json';
    if (h['Content-Type'] === null) delete h['Content-Type'];
    if (cookie) h.Cookie = cookie;
    const r = await fetch(base + url, { method: metodo, headers: h, body: corpo === undefined ? undefined : (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)) });
    const txt = await r.text();
    let json; try { json = JSON.parse(txt); } catch { json = txt; }
    return { status: r.status, json, setCookie: r.headers.get('set-cookie') };
  };
  const fechar = () => new Promise((ok) => sv.close(ok));
  return { chamar, contagem, fechar, base, host: base.replace("http://", "") };
}
const cookieDe = (sc) => (sc || '').split(/,(?=\s*fomito_)/).map((c) => c.split(';')[0].trim()).filter((c) => /=./.test(c)).join('; ');
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

test('A2 · chamadas de verdade: quem avisa e quem não avisa', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const bcrypt = require('bcryptjs');
  const avisos = require('../src/avisos');
  avisos.configurar({ juntar: 1, intervaloMinimo: 1 });
  const TELS = ['11977770001', '11977770002'];
  await db.query("DELETE FROM usuarios WHERE usuario = 'seg_a2_admin'");
  await db.query('DELETE FROM clientes WHERE telefone = ANY($1)', [TELS]);
  await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ('Seg A2', 'seg_a2_admin', $1, 'admin')", [await bcrypt.hash('senha-a2-123', 4)]);
  const sv = await subir(db);
  const tela = conexao('10.1.1.1');
  avisos.assinar(tela.req, tela.res, { equipe: true });
  t.after(async () => {
    tela.req.emit('close');
    avisos.configurar({ juntar: 60, intervaloMinimo: 250 });
    await sv.fechar();
    await db.query("DELETE FROM usuarios WHERE usuario = 'seg_a2_admin'");
    await db.query('DELETE FROM clientes WHERE telefone = ANY($1)', [TELS]);
  });
  /* Faz a chamada e devolve quantos avisos e limpezas da lista de clientes ela gerou */
  const medir = async (...args) => {
    const antes = { mudou: contarMudou(tela.escritos), limpezas: sv.contagem.limpezas };
    const r = await sv.chamar(...args);
    await esperar(40);
    return { ...r, mudou: contarMudou(tela.escritos) - antes.mudou, limpezas: sv.contagem.limpezas - antes.limpezas };
  };

  await t.test('anônimo: /cliente/sair, /logout, /cliente/conferir e o /estado não avisam (o cenário da revisão)', async () => {
    for (let i = 0; i < 10; i++) {
      const r = await medir('POST', '/api/cliente/sair');
      assert.equal(r.status, 200);
      assert.deepEqual([r.mudou, r.limpezas], [0, 0]);
    }
    assert.deepEqual([(await medir('POST', '/api/logout')).mudou, (await medir('GET', '/api/estado?tela=cliente')).mudou], [0, 0]);
    const c = await medir('POST', '/api/cliente/conferir', { corpo: { telefone: TELS[0] }, headers: { 'X-Dispositivo': 'seg-a2-aparelho-1' } });
    assert.equal(c.status, 200);
    assert.deepEqual([c.mudou, c.limpezas], [0, 0]);
  });

  await t.test('escrita da equipe avisa; recusada (sem login) não avisa; a lista de clientes fica', async () => {
    const semLogin = await medir('POST', '/api/loja/aberta', { corpo: { aberta: true } });
    assert.equal(semLogin.status, 401);
    assert.equal(semLogin.mudou, 0);
    const login = await medir('POST', '/api/login', { corpo: { usuario: 'seg_a2_admin', senha: 'senha-a2-123' } });
    assert.equal(login.status, 200);
    assert.equal(login.mudou, 0, 'entrar não avisa');
    const r = await medir('POST', '/api/loja/aberta', { corpo: { aberta: true }, cookie: cookieDe(login.setCookie) });
    assert.equal(r.status, 200);
    assert.deepEqual([r.mudou, r.limpezas], [1, 0], 'avisa as telas e não refaz a lista de clientes');
  });

  await t.test('cliente: o cadastro novo avisa e refaz a lista; entrar de novo não; trocar o nome refaz', async () => {
    const corpo = { telefone: TELS[1], nome: 'Cliente A2', senha: 'abcd1234' };
    const novo = await medir('POST', '/api/cliente/entrar', { corpo, headers: { 'X-Dispositivo': 'seg-a2-aparelho-2' } });
    assert.equal(novo.status, 200);
    assert.equal(novo.json.novo, true);
    assert.deepEqual([novo.mudou, novo.limpezas], [1, 1]);
    const denovo = await medir('POST', '/api/cliente/entrar', { corpo, headers: { 'X-Dispositivo': 'seg-a2-aparelho-2' } });
    assert.equal(denovo.status, 200);
    assert.deepEqual([denovo.mudou, denovo.limpezas], [0, 0]);
    const nome = await medir('PUT', '/api/cliente/nome', { corpo: { nome: 'Cliente A2 Novo' }, cookie: cookieDe(denovo.setCookie) });
    assert.equal(nome.status, 200);
    assert.deepEqual([nome.mudou, nome.limpezas], [1, 1]);
  });
});


/* ---------- M5 · CSRF e M6 · tamanho do corpo ---------- */
test('M5 e M6 · chamadas de verdade', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const bcrypt = require('bcryptjs');
  await db.query("DELETE FROM usuarios WHERE usuario = 'seg_m5_admin'");
  await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ('Seg M5', 'seg_m5_admin', $1, 'admin')", [await bcrypt.hash('senha-m5-123', 4)]);
  const sv = await subir(db);
  t.after(async () => {
    await sv.fechar();
    await db.query("DELETE FROM usuarios WHERE usuario = 'seg_m5_admin'");
  });
  const login = await sv.chamar('POST', '/api/login', { corpo: { usuario: 'seg_m5_admin', senha: 'senha-m5-123' } });
  assert.equal(login.status, 200);
  const cookie = cookieDe(login.setCookie);
  await sv.chamar('POST', '/api/loja/aberta', { corpo: { aberta: true }, cookie });
  const aberta = () => loja.obter().cardapio.lanchonete.aberta;
  const DE_FORA = 'https://site-malicioso.example';

  await t.test('formulário de outro site (urlencoded e multipart) com o cookie da equipe: 403 e a loja não fecha', async () => {
    for (const [tipo, corpo] of [['application/x-www-form-urlencoded', 'aberta=false'], ['multipart/form-data; boundary=x', '--x\r\nContent-Disposition: form-data; name="aberta"\r\n\r\nfalse\r\n--x--']]) {
      const r = await sv.chamar('POST', '/api/loja/aberta', { corpo, headers: { 'Content-Type': tipo, Origin: DE_FORA }, cookie });
      assert.equal(r.status, 403, tipo);
      assert.equal(r.json.error, 'Requisição recusada.');
    }
    assert.equal(aberta(), true);
  });

  await t.test('text/plain com JSON dentro (o truque do formulário enctype=text/plain): 403, mesmo sem Origin', async () => {
    const r = await sv.chamar('POST', '/api/loja/aberta', { corpo: '{"aberta":false}', headers: { 'Content-Type': 'text/plain' }, cookie });
    assert.equal(r.status, 403);
    assert.equal(r.json.error, 'Requisição recusada.');
    assert.equal(aberta(), true);
  });

  await t.test('JSON com Origin de outro site, Origin "null" ou Sec-Fetch-Site cross-site: 403', async () => {
    for (const headers of [{ Origin: DE_FORA }, { Origin: 'null' }, { 'Sec-Fetch-Site': 'cross-site' }, { Origin: `http://${sv.host}.example` }]) {
      const r = await sv.chamar('PUT', '/api/loja/entrega', { corpo: { taxa: 0 }, headers, cookie });
      assert.equal(r.status, 403, JSON.stringify(headers));
    }
    const d = await sv.chamar('DELETE', '/api/perfis/999', { headers: { Origin: DE_FORA }, cookie });
    assert.equal(d.status, 403, 'DELETE também');
    const f = await sv.chamar('POST', '/api/loja/aberta', { corpo: { aberta: false }, headers: { Origin: DE_FORA }, cookie });
    assert.equal(f.status, 403);
    assert.equal(aberta(), true);
  });

  await t.test('escrita sem Content-Type (POST vazio de outro lugar): 403; o api.js sempre manda JSON', async () => {
    const r = await sv.chamar('POST', '/api/logout', { headers: { 'Content-Type': null }, cookie });
    assert.equal(r.status, 403);
  });

  await t.test('do próprio site passa: mesmo Host, Sec-Fetch-Site same-origin, URL_PUBLICA e sem Origin', async () => {
    const proprio = await sv.chamar('POST', '/api/loja/aberta', { corpo: { aberta: true }, headers: { Origin: sv.base, 'Sec-Fetch-Site': 'same-origin' }, cookie });
    assert.equal(proprio.status, 200);
    const semOrigem = await sv.chamar('POST', '/api/loja/aberta', { corpo: { aberta: true }, headers: { 'Content-Type': 'application/json; charset=utf-8' }, cookie });
    assert.equal(semOrigem.status, 200);
    const antes = process.env.URL_PUBLICA;
    process.env.URL_PUBLICA = 'https://fomito.exemplo.com.br/';
    try {
      const publica = await sv.chamar('POST', '/api/loja/aberta', { corpo: { aberta: true }, headers: { Origin: 'https://fomito.exemplo.com.br' }, cookie });
      assert.equal(publica.status, 200, 'o endereço público também é do próprio site');
    } finally {
      if (antes === undefined) delete process.env.URL_PUBLICA; else process.env.URL_PUBLICA = antes;
    }
    /* Leitura não passa pela trava: o GET com Origin de fora segue (a resposta não vai para o outro site: não há CORS) */
    assert.equal((await sv.chamar('GET', '/api/estado?tela=cliente', { headers: { Origin: DE_FORA } })).status, 200);
  });

  await t.test('M6: 100 kb nas rotas comuns (413); 12 MB só nas de fotos e comprovantes', async () => {
    const grande = 'a'.repeat(200 * 1024);
    const publica = await sv.chamar('POST', '/api/cliente/conferir', { corpo: { telefone: '11900000000', lixo: grande }, headers: { 'X-Dispositivo': 'seg-m6-aparelho-1' } });
    assert.equal(publica.status, 413, 'rota pública sem login não lê 200 kb');
    assert.equal((await sv.chamar('PUT', '/api/config/servico', { corpo: { lixo: grande }, cookie })).status, 413);
    assert.equal((await sv.chamar('POST', '/api/financeiro/movimentos/1/cancelar', { corpo: { lixo: grande }, cookie })).status, 413);
    /* As rotas de arquivo leem o corpo grande: sem login, a resposta é a da guarda (401), e não 413 */
    const doisMb = 'a'.repeat(2 * 1024 * 1024);
    for (const [m, u] of [['PUT', '/api/cardapio'], ['PUT', '/api/config'], ['POST', '/api/financeiro/movimentos'], ['POST', '/api/financeiro/repasses'], ['POST', '/api/financeiro/movimentos/7/anexos'], ['POST', '/api/estoque/compras/nota']]) {
      const r = await sv.chamar(m, u, { corpo: { lixo: doisMb } });
      assert.ok([401, 404].includes(r.status), `${m} ${u}: ${r.status}`); // 404: o estoque desligado (ESTOQUE vazio) responde antes da guarda
    }
    const treze = await sv.chamar('PUT', '/api/cardapio', { corpo: { lixo: 'a'.repeat(13 * 1024 * 1024) } });
    assert.equal(treze.status, 413, 'acima de 12 MB, nem as rotas de arquivo');
  });
});

test('M5 · as telas mandam toda escrita como JSON pelo api.js (sem sendBeacon, sem formulário enviado ao servidor)', () => {
  const fs = require('fs');
  const path = require('path');
  const PUBLIC = path.join(__dirname, '..', 'public');
  const arquivos = [];
  (function andar(dir) {
    for (const n of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, n.name);
      if (n.isDirectory()) andar(p); else if (/\.(js|html)$/.test(n.name)) arquivos.push(p);
    }
  })(PUBLIC);
  for (const arq of arquivos) {
    const txt = fs.readFileSync(arq, 'utf8');
    assert.doesNotMatch(txt, /sendBeacon|XMLHttpRequest|<form[^>]*\baction=|\.submit\(\)/, arq);
    if (!arq.endsWith(path.join('compartilhado', 'js', 'api.js'))) assert.doesNotMatch(txt, /fetch\(\s*["'`]\/api/, `${arq}: chamada à API fora do api.js`);
  }
  const api = fs.readFileSync(path.join(PUBLIC, 'compartilhado', 'js', 'api.js'), 'utf8');
  /* O único fetch da API leva o Content-Type JSON (o keepalive da liberação da Frente de caixa vai por ele também) */
  assert.equal((api.match(/fetch\(`\/api\$\{url\}`/g) || []).length, 1);
  assert.match(api, /headers: \{ "Content-Type": "application\/json", "X-Dispositivo": dispositivo/);
  assert.match(api, /\.\.\.\(manter \? \{ keepalive: true \} : \{\}\)/);
});

test('M1 · TRUST_PROXY: vazio mantém o 1 de hoje; aceita true/false, número e lista', () => {
  const { lerTrustProxy } = require('../src/seguranca');
  assert.equal(lerTrustProxy(undefined), 1);
  assert.equal(lerTrustProxy(''), 1);
  assert.equal(lerTrustProxy('2'), 2);
  assert.equal(lerTrustProxy('true'), true);
  assert.equal(lerTrustProxy('FALSE'), false);
  assert.equal(lerTrustProxy('loopback, 10.0.0.0/8'), 'loopback, 10.0.0.0/8');
  const server = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'server.js'), 'utf8');
  assert.match(server, /app\.set\('trust proxy', seguranca\.lerTrustProxy\(process\.env\.TRUST_PROXY\)\)/);
});
