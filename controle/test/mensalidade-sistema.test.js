/* /api/sistema: o servidor de outro sistema (SocietyClub) mostra a mensalidade de cada clube, com uma chave só. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');

process.env.DATABASE_URL = process.env.DATABASE_URL_TESTE || 'postgres://postgres:postgres@localhost:5432/controle_teste';
process.env.JWT_SECRET = 'segredo-de-teste';
process.env.ACESSOS = 'Miguel:senha123';

const CHAVE = 'chave-de-entrada-de-teste-com-32-letras-ou-mais', SAIDA = 'chave-de-saida-de-teste-com-32-letras-ou-mais';
const db = require('../src/banco');
const regras = require('../src/regras');
const { ligar } = require('../src/servidor');
let srv, B, cookie = '', clubeA, clubeB, lanche;
const tela = async (caminho, corpo) => {
  const r = await fetch(B + '/api' + caminho, { method: corpo ? 'POST' : 'GET', headers: { Cookie: cookie, ...(corpo ? { 'Content-Type': 'application/json' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
  const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => null) };
};
const pedir = async (caminho, corpo, chave = CHAVE, base = '/api/sistema') => {
  const r = await fetch(B + base + caminho, { method: corpo ? 'POST' : 'GET', headers: { ...(chave ? { Authorization: 'Bearer ' + chave } : {}), ...(corpo ? { 'Content-Type': 'application/json' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
  const buf = Buffer.from(await r.arrayBuffer()), tipo = r.headers.get('content-type') || '';
  return { status: r.status, tipo, buf, cache: r.headers.get('cache-control'), json: tipo.includes('json') ? JSON.parse(buf) : null };
};
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 7)]);
const envio = (mais = {}) => ({ nome: 'pix.png', tipo: 'image/png', arquivo_base64: PNG.toString('base64'), data_pagamento: regras.hoje(), observacao: 'Conta do clube', ...mais });
const abertaDe = async (c) => (await pedir(`/clientes/${c.id}/mensalidade`)).json.faturas.find((f) => ['em_aberto', 'vencida'].includes(f.situacao));

before(async () => {
  await db.query('DROP TABLE IF EXISTS ganhos, sistemas, gasto_pagamentos, gastos, divisoes, lembretes, recusas, faturas, restaurantes, regras, usuarios CASCADE');
  delete process.env.SOCIETYCLUB_URL; process.env.SOCIETYCLUB_CHAVE = SAIDA; process.env.SOCIETYCLUB_CHAVE_ENTRADA = CHAVE;
  srv = await ligar(0); B = 'http://localhost:' + srv.address().port;
  await tela('/entrar', { nome: 'Miguel', senha: 'senha123' });
  const sis = (await tela('/tudo')).json.sistemas.find((s) => s.codigo === 'societyclub');
  const inicio = regras.hoje().slice(0, 7);
  const novo = async (nome, valor, sistema_id) => (await tela('/restaurantes', { nome, valor, inicio, sistema_id })).json;
  clubeA = await novo('Clube A', 390, sis.id); clubeB = await novo('Clube B', 450, sis.id); lanche = await novo('Lanchonete', 149.9);
  clubeA.chave = (await tela(`/restaurantes/${clubeA.id}/chave`, {})).json.chave; // o jeito antigo, um cliente por chave
  await db.query("UPDATE regras SET pix_tipo = 'Telefone', pix_chave = '(17) 90000-0000', pix_nome = 'neorq (teste)'");
});
after(async () => { srv.close(); await db.pool.end(); delete process.env.SOCIETYCLUB_CHAVE; delete process.env.SOCIETYCLUB_CHAVE_ENTRADA; });

test('sem chave configurada responde 503; chave ausente, errada, curta, de saída ou de um cliente não entra', async () => {
  const c = `/clientes/${clubeA.id}/mensalidade`;
  for (const chave of [null, 'errada', SAIDA, clubeA.chave, lanche.chave]) assert.equal((await pedir(c, null, chave)).status, 401, String(chave).slice(0, 8));
  delete process.env.SOCIETYCLUB_CHAVE_ENTRADA;
  assert.equal((await pedir(c)).status, 503);
  process.env.SOCIETYCLUB_CHAVE_ENTRADA = 'curta';
  assert.equal((await pedir(c, null, 'curta')).status, 503);
  process.env.SOCIETYCLUB_CHAVE_ENTRADA = CHAVE;
  assert.equal((await pedir(c)).status, 200);
});

test('a chave do sistema não abre a tela do Controle nem o caminho dos restaurantes, e não aparece na tela', async () => {
  assert.equal((await pedir('/mensalidade', null, CHAVE, '/api/restaurante')).status, 401);
  assert.equal((await pedir('/tudo', null, CHAVE, '/api')).status, 401);
  assert.ok(!JSON.stringify((await tela('/tudo')).json).includes(CHAVE));
});

test('mensalidade: o mesmo que o cliente veria com a chave dele, com "cliente" no lugar de "restaurante"', async () => {
  const r = await pedir(`/clientes/${clubeA.id}/mensalidade`);
  assert.equal(r.cache, 'no-store');
  const { cliente, ...resto } = r.json;
  const { restaurante, ...direto } = (await pedir('/mensalidade', null, clubeA.chave, '/api/restaurante')).json;
  assert.deepEqual(resto, direto); assert.deepEqual(cliente, restaurante);
  assert.equal(cliente.nome, 'Clube A'); assert.equal(resto.plano.nome, 'SocietyClub'); assert.equal(resto.plano.valor, 390);
  assert.deepEqual(resto.pix, { tipo: 'Telefone', chave: '(17) 90000-0000', nome: 'neorq (teste)' });
  assert.match(resto.faturas[0].numero, /^SOC-\d{4}-\d{2}$/);
});

test('só alcança clientes do próprio sistema: o resto é "não encontrado", igual a um número que não existe', async () => {
  const naoExiste = (await pedir('/clientes/999999/mensalidade')).json;
  for (const ref of [lanche.id, 0, -1, '1e3', '%20', `0${clubeA.id}`, '99999999999999999999', "1'--", 'null']) {
    const r = await pedir(`/clientes/${encodeURIComponent(ref)}/mensalidade`);
    assert.equal(r.status, 404, String(ref)); assert.deepEqual(r.json, naoExiste);
  }
  for (const c of ['/clientes', `/clientes/${clubeA.id}`, '/tudo']) assert.equal((await pedir(c)).status, 404, c);
});

test('comprovante: vai do clube até a conferência, e um clube não mexe na fatura do outro', async () => {
  const f = await abertaDe(clubeA), c = `/clientes/${clubeA.id}/faturas/${f.id}/comprovante`, trocado = `/clientes/${clubeB.id}/faturas/${f.id}/comprovante`;
  assert.equal((await pedir(trocado, envio())).status, 404);
  assert.equal((await abertaDe(clubeA)).id, f.id);
  assert.equal((await pedir(c, envio({ tipo: 'text/html' }))).status, 400);
  assert.equal((await pedir(c, envio({ data_pagamento: '2099-01-01' }))).status, 400);
  assert.equal((await pedir(c, envio({ arquivo_base64: Buffer.alloc(8 * 1024 * 1024 + 1).toString('base64') }))).status, 413);
  const ok = await pedir(c, envio());
  assert.equal(ok.status, 200); assert.equal(ok.json.situacao, 'em_analise'); assert.equal(ok.json.observacao, 'Conta do clube');
  assert.equal((await pedir(c, envio())).status, 409);
  const arq = await pedir(c);
  assert.equal(arq.tipo, 'image/png'); assert.ok(arq.buf.equals(PNG));
  assert.equal((await pedir(trocado)).status, 404);

  /* recusado: o motivo chega ao clube e dá para mandar de novo; confirmado: vira paga */
  assert.equal((await tela(`/faturas/${f.id}/recusar`, { motivo: 'Valor menor' })).status, 200);
  const recusada = await abertaDe(clubeA);
  assert.equal(recusada.id, f.id); assert.equal(recusada.recusa_motivo, 'Valor menor');
  assert.equal((await pedir(c, envio())).status, 200);
  assert.equal((await tela(`/faturas/${f.id}/confirmar`, {})).status, 200);
  const paga = (await pedir(`/clientes/${clubeA.id}/mensalidade`)).json.faturas.find((x) => x.id === f.id);
  assert.equal(paga.situacao, 'paga');
  assert.equal((await pedir(c, envio())).json.erro, 'Esta fatura já está paga.');
});
