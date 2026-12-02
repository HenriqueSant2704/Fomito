// Lote 1 de qualidade (segurança): sessão que não cai por erro do banco, código de 6 números
// no WhatsApp e limite de códigos contado pelo celular normalizado.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, pular } = require('./ajuda-banco');
const jwt = require('jsonwebtoken');

/* ---------- Sessão: erro do banco não desloga ninguém (não precisa de banco) ---------- */
test('sessão da equipe e do cliente', async (t) => {
  const { lerSessao, lerSessaoCliente } = require('../src/auth');
  const segredo = process.env.JWT_SECRET;
  const bancoCaido = { query: async () => { throw new Error('Connection terminated unexpectedly'); } };
  const chamar = (meio, cookies) => new Promise((ok) => {
    const apagados = [];
    const req = { cookies };
    const res = { clearCookie: (nome) => apagados.push(nome), cookie: () => {} };
    meio(req, res, (err) => ok({ err, apagados, req }));
  });
  const erroDoConsole = console.error;
  console.error = () => {}; // o aviso "banco indisponível" é esperado aqui
  t.after(() => { console.error = erroDoConsole; });

  await t.test('equipe: banco fora do ar responde 503 e mantém o cookie', async () => {
    const r = await chamar(lerSessao(bancoCaido), { fomito_sessao: jwt.sign({ id: 1, v: 'x' }, segredo) });
    assert.equal(r.err?.status, 503);
    assert.deepEqual(r.apagados, []);
  });
  await t.test('equipe: sessão adulterada continua saindo', async () => {
    const r = await chamar(lerSessao(bancoCaido), { fomito_sessao: jwt.sign({ id: 1 }, 'outro-segredo-qualquer') });
    assert.equal(r.err, undefined);
    assert.deepEqual(r.apagados, ['fomito_sessao']);
    assert.equal(r.req.usuario, null);
  });
  await t.test('cliente: banco fora do ar responde 503 e mantém o cookie', async () => {
    const r = await chamar(lerSessaoCliente(bancoCaido), { fomito_cliente: jwt.sign({ tel: '11988887777', tipo: 'cliente' }, segredo) });
    assert.equal(r.err?.status, 503);
    assert.deepEqual(r.apagados, []);
  });
  await t.test('cliente: sessão vencida continua saindo', async () => {
    const vencida = jwt.sign({ tel: '11988887777', tipo: 'cliente', exp: Math.floor(Date.now() / 1000) - 60 }, segredo);
    const r = await chamar(lerSessaoCliente(bancoCaido), { fomito_cliente: vencida });
    assert.equal(r.err, undefined);
    assert.deepEqual(r.apagados, ['fomito_cliente']);
  });
});

/* ---------- Código no WhatsApp e limite por celular (precisa do banco de teste) ---------- */
test('código no WhatsApp do cliente', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const whatsapp = require('../src/whatsapp');
  const s = require('../src/servicos');
  const enviadas = [];
  const enviarDeVerdade = whatsapp.enviarTexto;
  whatsapp.enviarTexto = async (numero, texto) => { enviadas.push({ numero, texto }); };

  const TEL = '11955554444';
  await db.query('DELETE FROM clientes WHERE telefone = $1', [TEL]);
  await db.query("INSERT INTO clientes (telefone, nome) VALUES ($1, 'Cliente do Teste')", [TEL]);
  let servidor = null;
  /* Limpa na ordem certa: servidor de teste, WhatsApp de verdade, cliente do teste e só então o banco */
  t.after(async () => {
    if (servidor) await new Promise((ok) => servidor.close(ok));
    whatsapp.enviarTexto = enviarDeVerdade;
    await db.query('DELETE FROM clientes WHERE telefone = $1', [TEL]);
    await db.pool.end();
  });

  await t.test('o código tem 6 números e só ele cria a senha', async () => {
    await s.pedirCodigoSenha(`+55 (11) 95555-4444`);
    const codigo = enviadas.at(-1).texto.match(/\*(\d+)\*/)[1];
    assert.equal(codigo.length, 6);
    assert.equal(enviadas.at(-1).numero, TEL);
    const errado = codigo === '000000' ? '000001' : '000000';
    await assert.rejects(() => s.definirSenhaComCodigo({ telefone: TEL, codigo: errado, senha: 'nova123' }), /Código incorreto/);
    await assert.rejects(() => s.definirSenhaComCodigo({ telefone: TEL, codigo: codigo.slice(0, 4), senha: 'nova123' }), /Código incorreto/);
    const cli = await s.definirSenhaComCodigo({ telefone: TEL, codigo, senha: 'nova123' });
    assert.ok(cli.senha_hash);
  });

  await t.test('limite de códigos conta o celular normalizado (formatos diferentes somam juntos)', async () => {
    const express = require('express');
    const cookieParser = require('cookie-parser');
    const { lerSessao, lerSessaoCliente } = require('../src/auth');
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api', lerSessao(db), lerSessaoCliente(db), require('../src/rotas'));
    app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
    servidor = await new Promise((ok) => { const sv = app.listen(0, () => ok(sv)); });
    servidor.keepAliveTimeout = 1; // fecha as conexões logo no fim do teste
    const url = `http://127.0.0.1:${servidor.address().port}/api/cliente/senha/codigo`;
    const pedir = (telefone) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ telefone }) });

    /* Celular sem cadastro: cada pedido conta no limite (responde 404) até o 7º, que é barrado */
    const formatos = ['11933332222', '5511933332222', '(11) 93333-2222', '+55 11 93333 2222', '55 (11) 933332222', '+55-11-9-3333-2222'];
    for (const f of formatos) assert.equal((await pedir(f)).status, 404, f);
    const barrado = await pedir('11 93333-2222');
    assert.equal(barrado.status, 429);
    assert.match((await barrado.json()).error, /Limite de tentativas/);
  });
});
