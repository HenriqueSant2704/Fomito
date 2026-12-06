// Segurança antes da publicação: os cenários da revisão de segurança transversal (06/12) viraram testes.
//   A2 · aviso às telas só das rotas que gravam, limite de conexões do /api/eventos por IP e junção dos avisos (250 ms)
// O mapa de rotas (test/permissoes-lote2.test.js) confere a marca do aviso rota por rota; aqui vão as chamadas de verdade.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { zerar, pular } = require('./ajuda-banco');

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
async function subir(db, { antes = [] } = {}) {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const { lerSessao, lerSessaoCliente } = require('../src/auth');
  const avisos = require('../src/avisos');
  const contagem = { limpezas: 0 };
  const app = express();
  app.set('trust proxy', true); // os testes escolhem o IP pelo X-Forwarded-For
  for (const passo of antes) app.use(...passo);
  app.use(express.json({ limit: '12mb' }));
  app.use(cookieParser());
  app.use('/api', avisos.aoTerminar(() => { contagem.limpezas++; }));
  app.use('/api', lerSessao(db), lerSessaoCliente(db), require('../src/rotas'));
  app.use((err, req, res, next) => {
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Arquivo muito grande.' });
    res.status(err.status || 500).json({ error: err.message });
  });
  const sv = await new Promise((ok) => { const s = app.listen(0, () => ok(s)); });
  sv.keepAliveTimeout = 1;
  const base = `http://127.0.0.1:${sv.address().port}`;
  const chamar = async (metodo, url, { corpo, headers = {}, cookie } = {}) => {
    const h = { ...headers };
    if (corpo !== undefined && !h['Content-Type']) h['Content-Type'] = 'application/json';
    if (cookie) h.Cookie = cookie;
    const r = await fetch(base + url, { method: metodo, headers: h, body: corpo === undefined ? undefined : (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)) });
    const txt = await r.text();
    let json; try { json = JSON.parse(txt); } catch { json = txt; }
    return { status: r.status, json, setCookie: r.headers.get('set-cookie') };
  };
  const fechar = () => new Promise((ok) => sv.close(ok));
  return { chamar, contagem, fechar, base };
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
    await db.pool.end();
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

