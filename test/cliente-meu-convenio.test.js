// Meu convênio no perfil do cliente (11/12, decisão do dono): no lugar do extrato e do comprovante no WhatsApp,
// o conveniado vê no cardápio quanto deve, as compras e os pagamentos.
//   • Só leitura e só da própria conta (o telefone vem da sessão, nunca da URL).
//   • Sem login: 401. Sem convênio (ou convênio desligado): 404.
//   • Não vai o CPF, quem recebeu, a observação interna nem o motivo do desconto.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, pular } = require('./ajuda-banco');
const { subir, cookieDe } = require('./ajuda-servidor');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('Meu convênio no perfil do cliente', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const bcrypt = require('bcryptjs');
  const TEL = { ana: '11944440001', beto: '11944440002', cris: '11944440003' };
  const TODOS = Object.values(TEL);
  const limpar = async () => {
    await db.query('DELETE FROM pedidos WHERE telefone = ANY($1)', [TODOS]);
    await db.query('DELETE FROM convenio_pagamentos WHERE telefone = ANY($1)', [TODOS]);
    await db.query('DELETE FROM clientes WHERE telefone = ANY($1)', [TODOS]);
  };
  await limpar();
  const hash = await bcrypt.hash('1234', 4);
  const conv = (ativo) => JSON.stringify({ ativo, cpf: '52998224725', empresa: 'Empresa Teste', limite: 200, diaFechamento: 5, desde: 1, por: 'Admin' });
  await db.query('INSERT INTO clientes (telefone, nome, senha_hash, convenio) VALUES ($1, $2, $3, $4), ($5, $6, $3, NULL), ($7, $8, $3, $9)',
    [TEL.ana, 'Ana Teste', hash, conv(true), TEL.beto, 'Beto Teste', TEL.cris, 'Cris Teste', conv(false)]);
  const itens = JSON.stringify([[1, 2, null, '', null, 'X-Burger']]);
  await db.query(`INSERT INTO pedidos (modo, status, telefone, dados, total, criado_em) VALUES
    ('entrega', 'concluido', $1, jsonb_build_object('pag', 'convenio', 'modo', 'entrega', 'itens', $2::jsonb), 50, now() - interval '40 days'),
    ('retirada', 'concluido', $1, jsonb_build_object('pag', 'convenio', 'modo', 'retirada', 'itens', $2::jsonb), 30, now() - interval '1 day'),
    ('retirada', 'concluido', $1, jsonb_build_object('pag', 'pix', 'modo', 'retirada', 'itens', $2::jsonb), 99, now())`, [TEL.ana, itens]);
  await db.query("INSERT INTO convenio_pagamentos (telefone, valor, forma, por, obs, desconto, motivo_desconto) VALUES ($1, 18, 'pix', 'Caixa Fulano', 'obs interna', 2, 'motivo interno')", [TEL.ana]);

  const sv = await subir(db);
  t.after(async () => { await sv.fechar(); await limpar(); });
  let n = 0;
  const chamar = (metodo, url, { corpo, cookie } = {}) => sv.chamar(metodo, `/api${url}`, { corpo, cookie, headers: { 'X-Forwarded-For': `10.78.${n++ % 250}.1`, 'X-Dispositivo': 'conv-aparelho' } });
  const entrar = async (telefone) => cookieDe((await chamar('POST', '/cliente/entrar', { corpo: { telefone, senha: '1234' } })).setCookie);

  await t.test('sem login: 401', async () => {
    assert.equal((await chamar('GET', '/cliente/convenio')).status, 401);
  });

  await t.test('conveniado vê o que deve, as compras e os pagamentos', async () => {
    const r = await chamar('GET', '/cliente/convenio', { cookie: await entrar(TEL.ana) });
    assert.equal(r.status, 200);
    const x = r.json;
    assert.equal(x.devido, 60); // 50 + 30 − 18 pagos − 2 de desconto (o pedido no Pix não entra)
    assert.equal(x.disponivel, 140);
    assert.equal(x.empresa, 'Empresa Teste');
    assert.equal(x.compras.length, 2);
    assert.deepEqual(x.compras[0].itens, ['2× X-Burger']);
    assert.equal(x.vencido > 0, true); // a compra de 40 dias atrás já passou de um fechamento
    assert.deepEqual(x.pagos, [{ em: x.pagos[0].em, valor: 18, forma: 'Pix', desconto: 2 }]);
    const texto = JSON.stringify(x);
    for (const segredo of ['52998224725', 'Caixa Fulano', 'obs interna', 'motivo interno']) assert.equal(texto.includes(segredo), false, segredo);
  });

  await t.test('sem convênio ou com convênio desligado: 404', async () => {
    assert.equal((await chamar('GET', '/cliente/convenio', { cookie: await entrar(TEL.beto) })).status, 404);
    assert.equal((await chamar('GET', '/cliente/convenio', { cookie: await entrar(TEL.cris) })).status, 404);
  });
});
