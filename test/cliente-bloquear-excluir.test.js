// Bloquear e excluir cliente (11/12, pedido do 3 Irmãos). Menu Clientes › ficha do cliente.
//   • Bloquear: o cliente não entra no app, não recebe código de senha e não faz pedido de entrega ou retirada.
//     Uma sessão aberta antes do bloqueio também não pede. A loja ainda lança pedido para ele pelo painel. Desbloquear volta tudo.
//   • Excluir: apaga o cadastro e guarda a cópia (sem a senha) em clientes_excluidos; os pedidos ficam como estavam.
//     Recusa com convênio ativo, convênio com valor em aberto, pedido em andamento ou cliente bloqueado.
//   • Só quem tem "Bloquear e excluir cliente" (clientes.gerenciar); o atendente padrão não tem.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, pular } = require('./ajuda-banco');
const { subir, cookieDe } = require('./ajuda-servidor');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('bloquear e excluir cliente', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const jwt = require('jsonwebtoken');
  const bcrypt = require('bcryptjs');
  const catalogo = require('../public/compartilhado/js/permissoes.js');
  const TEL = { bia: '11955550001', caio: '11955550002', dani: '11955550003', edu: '11955550004' };
  const TODOS = Object.values(TEL);
  const limpar = async () => {
    await db.query('DELETE FROM pedidos WHERE telefone = ANY($1)', [TODOS]);
    await db.query('DELETE FROM convenio_pagamentos WHERE telefone = ANY($1)', [TODOS]);
    await db.query('DELETE FROM clientes_excluidos WHERE telefone = ANY($1)', [TODOS]);
    await db.query('DELETE FROM clientes WHERE telefone = ANY($1)', [TODOS]);
  };
  await limpar();
  const hash = await bcrypt.hash('1234', 4);
  for (const [nome, tel] of Object.entries(TEL)) {
    await db.query('INSERT INTO clientes (telefone, nome, senha_hash, enderecos) VALUES ($1, $2, $3, $4)',
      [tel, `${nome[0].toUpperCase()}${nome.slice(1)} Teste`, hash, JSON.stringify([{ id: 1, apelido: 'Casa', rua: 'Rua A', numero: '10', bairro: 'Centro', dispositivos: [] }])]);
  }
  const criados = [];
  const pessoa = async (perfil, permissoes = null) => {
    const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ($1, $2, 'x', $3) RETURNING id",
      [`Equipe ${perfil} ${criados.length}`, `blq_${perfil}_${Date.now()}_${criados.length}`, perfil]);
    criados.push(u.id);
    if (permissoes) {
      const { rows: [p] } = await db.query('INSERT INTO perfis (nome, permissoes) VALUES ($1, $2) RETURNING id', [`Perfil blq ${criados.length} ${Date.now()}`, permissoes]);
      await db.query('UPDATE usuarios SET perfil_id = $2 WHERE id = $1', [u.id, p.id]);
    }
    return `fomito_sessao=${jwt.sign({ id: u.id }, process.env.JWT_SECRET)}`;
  };
  const admin = await pessoa('admin');
  const atendente = await pessoa('atendente');
  const comPermissao = await pessoa('atendente', ['tela.clientes', 'clientes.gerenciar']);
  const sv = await subir(db);
  t.after(async () => {
    await sv.fechar();
    await limpar();
    await db.query('DELETE FROM usuarios WHERE id = ANY($1)', [criados]);
    await db.query("DELETE FROM perfis WHERE nome LIKE 'Perfil blq %'");
  });
  let n = 0;
  const chamar = (metodo, url, { corpo, cookie } = {}) => sv.chamar(metodo, `/api${url}`, { corpo, cookie, headers: { 'X-Forwarded-For': `10.77.${n++ % 250}.1`, 'X-Dispositivo': 'blq-aparelho' } });
  const entrar = async (telefone) => {
    const r = await chamar('POST', '/cliente/entrar', { corpo: { telefone, senha: '1234' } });
    return { ...r, cookie: cookieDe(r.setCookie) };
  };
  const pedirPeloApp = (cookie) => chamar('POST', '/pedidos', { cookie, corpo: { modo: 'retirada', itens: [], pag: 'pix' } });
  const linha = async (tel) => (await db.query('SELECT * FROM clientes WHERE telefone = $1', [tel])).rows[0];

  await t.test('a permissão nova está no catálogo, fora do padrão do atendente', () => {
    assert.ok(catalogo.existe('clientes.gerenciar'));
    assert.equal(catalogo.ATENDENTE_PADRAO.includes('clientes.gerenciar'), false);
  });

  await t.test('só quem tem a permissão bloqueia e exclui', async () => {
    for (const rota of ['bloquear', 'desbloquear', 'excluir']) {
      const r = await chamar('POST', `/clientes/${TEL.bia}/${rota}`, { cookie: atendente, corpo: { motivo: 'teste de permissão' } });
      assert.equal(r.status, 403, rota);
      const fora = await chamar('POST', `/clientes/${TEL.bia}/${rota}`, { corpo: { motivo: 'sem login' } });
      assert.equal(fora.status, 401, `${rota} sem login`);
    }
    assert.equal((await linha(TEL.bia)).bloqueio, null);
  });

  await t.test('bloquear: pede o motivo e guarda quem fez', async () => {
    const sessaoAntes = await entrar(TEL.bia); // sessão aberta antes do bloqueio
    assert.equal(sessaoAntes.status, 200);
    const sem = await chamar('POST', `/clientes/${TEL.bia}/bloquear`, { cookie: admin, corpo: { motivo: ' ' } });
    assert.equal(sem.status, 400);
    assert.match(sem.json.error, /motivo/);
    const r = await chamar('POST', `/clientes/${TEL.bia}/bloquear`, { cookie: comPermissao, corpo: { motivo: 'Pedido trote' } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const b = (await linha(TEL.bia)).bloqueio;
    assert.equal(b.motivo, 'Pedido trote');
    assert.match(b.por, /^Equipe atendente/);
    assert.ok(b.em > Date.now() - 60000);

    /* O app: o celular aparece bloqueado (sem nome nem motivo), não entra e não recebe código */
    const conf = await chamar('POST', '/cliente/conferir', { corpo: { telefone: TEL.bia } });
    assert.equal(conf.json.bloqueado, true);
    assert.equal(conf.json.nome, undefined);
    assert.doesNotMatch(JSON.stringify(conf.json), /trote/);
    const ent = await entrar(TEL.bia);
    assert.equal(ent.status, 403);
    assert.match(ent.json.error, /bloqueado para pedidos pelo app/);
    assert.equal(ent.cookie.includes('fomito_cliente='), false);
    const cod = await chamar('POST', '/cliente/senha/codigo', { corpo: { telefone: TEL.bia } });
    assert.equal(cod.status, 403);
    const senha = await chamar('POST', '/cliente/senha', { corpo: { telefone: TEL.bia, codigo: '123456', senha: '9999' } });
    assert.equal(senha.status, 403);

    /* A sessão que já estava aberta: o estado avisa e o pedido é recusado */
    const est = await chamar('GET', '/estado?tela=cliente', { cookie: sessaoAntes.cookie });
    assert.equal(est.json.cliente.bloqueado, true);
    assert.doesNotMatch(JSON.stringify(est.json.cliente), /trote/);
    const ped = await pedirPeloApp(sessaoAntes.cookie);
    assert.equal(ped.status, 403);
    assert.match(ped.json.error, /bloqueado/);

    /* A equipe vê o aviso ao buscar o celular no Lançar pedido */
    const busca = await chamar('POST', '/clientes/buscar', { cookie: admin, corpo: { telefone: TEL.bia } });
    assert.equal(busca.json.cliente.bloqueado.motivo, 'Pedido trote');
    /* E na lista do painel */
    const painel = await chamar('GET', '/estado?tela=painel', { cookie: admin });
    assert.equal(painel.json.clientes.find((c) => c.telefone === TEL.bia).bloqueio.motivo, 'Pedido trote');
  });

  await t.test('bloqueado não pode ser excluído (o bloqueio sumiria)', async () => {
    const r = await chamar('POST', `/clientes/${TEL.bia}/excluir`, { cookie: admin, corpo: { motivo: 'Tentativa' } });
    assert.equal(r.status, 409);
    assert.match(r.json.error, /desbloqueie antes/);
    assert.ok(await linha(TEL.bia));
  });

  await t.test('desbloquear: volta a entrar', async () => {
    const r = await chamar('POST', `/clientes/${TEL.bia}/desbloquear`, { cookie: admin });
    assert.equal(r.status, 200);
    assert.equal((await linha(TEL.bia)).bloqueio, null);
    const conf = await chamar('POST', '/cliente/conferir', { corpo: { telefone: TEL.bia } });
    assert.equal(conf.json.bloqueado, undefined);
    assert.equal((await entrar(TEL.bia)).status, 200);
  });

  await t.test('excluir: apaga o cadastro, guarda a cópia e os pedidos ficam', async () => {
    const { rows: [p] } = await db.query(`INSERT INTO pedidos (modo, status, telefone, dados, total) VALUES ('local', 'concluido', $1, $2, 30) RETURNING num`,
      [TEL.caio, { modo: 'local', cliente: 'Caio Teste', retirada: true, itens: [[1, 1, 30, null, null, 'Lanche']] }]);
    const sessao = await entrar(TEL.caio);
    const sem = await chamar('POST', `/clientes/${TEL.caio}/excluir`, { cookie: admin, corpo: {} });
    assert.equal(sem.status, 400);
    const r = await chamar('POST', `/clientes/${TEL.caio}/excluir`, { cookie: admin, corpo: { motivo: 'Cadastro repetido' } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(await linha(TEL.caio), undefined);
    const { rows: [copia] } = await db.query('SELECT * FROM clientes_excluidos WHERE telefone = $1', [TEL.caio]);
    assert.equal(copia.nome, 'Caio Teste');
    assert.equal(copia.motivo, 'Cadastro repetido');
    assert.equal(copia.cadastro.senha_hash, undefined, 'a senha não vai para a cópia');
    assert.equal(copia.cadastro.enderecos[0].rua, 'Rua A');
    const { rows: [ainda] } = await db.query('SELECT status, total, dados FROM pedidos WHERE num = $1', [p.num]);
    assert.equal(ainda.status, 'concluido');
    assert.equal(Number(ainda.total), 30);
    assert.equal(ainda.dados.cliente, 'Caio Teste');
    /* A sessão dele acabou; o celular pode fazer um cadastro novo (começa do zero) */
    const est = await chamar('GET', '/estado?tela=cliente', { cookie: sessao.cookie });
    assert.equal(est.json.cliente, null);
    const conf = await chamar('POST', '/cliente/conferir', { corpo: { telefone: TEL.caio } });
    assert.equal(conf.json.cadastrado, false);
    const deNovo = await chamar('POST', `/clientes/${TEL.caio}/excluir`, { cookie: admin, corpo: { motivo: 'De novo' } });
    assert.equal(deNovo.status, 404);
  });

  await t.test('excluir: recusa com pedido em andamento', async () => {
    const { rows: [p] } = await db.query(`INSERT INTO pedidos (modo, status, telefone, dados, total) VALUES ('entrega', 'preparo', $1, $2, 40) RETURNING num`,
      [TEL.dani, { modo: 'entrega', cliente: 'Dani Teste', itens: [] }]);
    const r = await chamar('POST', `/clientes/${TEL.dani}/excluir`, { cookie: admin, corpo: { motivo: 'Teste' } });
    assert.equal(r.status, 409);
    assert.match(r.json.error, new RegExp(`em andamento \\(#${p.num}\\)`));
    assert.ok(await linha(TEL.dani));
  });

  await t.test('excluir: recusa com convênio ativo ou com valor em aberto', async () => {
    await db.query('UPDATE clientes SET convenio = $2 WHERE telefone = $1', [TEL.edu, { ativo: true, cpf: '52998224725', limite: 0, diaFechamento: 1 }]);
    const ativo = await chamar('POST', `/clientes/${TEL.edu}/excluir`, { cookie: admin, corpo: { motivo: 'Teste' } });
    assert.equal(ativo.status, 409);
    assert.match(ativo.json.error, /convênio ativo/);
    /* Desligado, mas devendo 25 */
    await db.query('UPDATE clientes SET convenio = $2 WHERE telefone = $1', [TEL.edu, { ativo: false, cpf: '52998224725' }]);
    await db.query(`INSERT INTO pedidos (modo, status, telefone, dados, total) VALUES ('local', 'concluido', $1, $2, 25)`,
      [TEL.edu, { modo: 'local', pag: 'convenio', cliente: 'Edu Teste', itens: [] }]);
    const deve = await chamar('POST', `/clientes/${TEL.edu}/excluir`, { cookie: admin, corpo: { motivo: 'Teste' } });
    assert.equal(deve.status, 409);
    assert.match(deve.json.error, /ainda deve R\$ 25,00/);
    /* Pagou: pode excluir */
    await db.query(`INSERT INTO convenio_pagamentos (telefone, valor, forma, por) VALUES ($1, 25, 'pix', 'Teste')`, [TEL.edu]);
    const ok = await chamar('POST', `/clientes/${TEL.edu}/excluir`, { cookie: admin, corpo: { motivo: 'Mudou de cidade' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal(await linha(TEL.edu), undefined);
  });
});
