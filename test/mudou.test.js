// MUDOU_PARA: o endereço antigo leva ao novo (QR das mesas, links), sem banco e sem WhatsApp.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { criar, destinoValido } = require('../src/mudou');

const NOVO = 'https://3irmaos.exemplo.com.br';
async function comServidor(fn) {
  const s = criar(NOVO);
  await new Promise((ok) => s.listen(0, ok));
  const pedir = (caminho, op) => fetch(`http://127.0.0.1:${s.address().port}${caminho}`, { redirect: 'manual', ...op });
  try { await fn(pedir); } finally { s.closeAllConnections(); s.close(); }
}

test('o QR da mesa, o painel e os links antigos vão para o mesmo caminho no endereço novo', () => comServidor(async (pedir) => {
  for (const c of ['/?m=abc123', '/painel/', '/?avaliar=1042', '/cliente/?m=a%20b', '//outro.com/x']) {
    const r = await pedir(c);
    assert.equal(r.status, 302, c);
    assert.equal(r.headers.get('location'), NOVO + c);
    assert.equal(r.headers.get('cache-control'), 'no-store', 'dá para voltar atrás');
  }
}));

test('/saude continua respondendo e a tela aberta no endereço antigo recebe o recado', () => comServidor(async (pedir) => {
  assert.deepEqual(await (await pedir('/saude')).json(), { ok: true });
  const r = await pedir('/api/pedidos', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  assert.equal(r.status, 503);
  assert.match((await r.json()).error, /mudou de endereço.*3irmaos\.exemplo/);
}));

test('endereço incompleto não vale, e a barra do fim não atrapalha', () => {
  assert.equal(destinoValido('3irmaos.exemplo.com.br'), '');
  assert.equal(destinoValido(`${NOVO}/`), NOVO);
});

const subir = (env) => spawn(process.execPath, [path.join(__dirname, '..', 'src', 'server.js')], { env: { PATH: process.env.PATH, PORT: '0', ...env }, cwd: __dirname });
test('com MUDOU_PARA o servidor sobe sem banco; com valor errado ele não sobe', async () => {
  const certo = subir({ MUDOU_PARA: NOVO });
  const dito = await new Promise((ok) => certo.stdout.on('data', (d) => /mudou de endereço/.test(d) && ok(String(d))));
  certo.kill();
  assert.match(dito, /3irmaos\.exemplo/);
  const errado = subir({ MUDOU_PARA: 'sem-https' });
  assert.equal(await new Promise((ok) => errado.on('exit', ok)), 1);
});
