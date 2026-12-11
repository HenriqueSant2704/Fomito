// Notificações push (11/12, decisão do Miguel): o andamento do pedido vai ao celular do cliente e os avisos da equipe
// (pedido novo, mesa, conta, entrega pronta) chegam mesmo com o Fomito fechado. Regras em src/push.js.
//   • Só endereços dos serviços de push dos navegadores (sem SSRF).
//   • Cliente: a inscrição fica na conta aberta (celular); o aviso do pedido vai para os aparelhos da conta.
//   • Equipe: cada evento só para quem deve (perfil e, no atendente, a tela que o perfil deixa ver); sem "Ver valores",
//     o aviso vai sem valor; "Sair de todos os aparelhos" desliga os aparelhos antigos; quem fez a ação não é avisado.
//   • PUSH_SIMULAR=1: nada sai para a internet; os envios ficam em push.enviados().
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, pular } = require('./ajuda-banco');
const { subir, cookieDe } = require('./ajuda-servidor');

process.env.PUSH_SIMULAR = '1';
test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const espera = (ms = 150) => new Promise((ok) => setTimeout(ok, ms));
const insc = (n) => ({ endpoint: `https://fcm.googleapis.com/fcm/send/teste-${n}-${Date.now()}`, keys: { p256dh: 'B'.repeat(87), auth: 'a'.repeat(22) } });

test('endereço do push: só os serviços dos navegadores', () => {
  const push = require('../src/push');
  for (const ok of ['https://fcm.googleapis.com/fcm/send/abc', 'https://web.push.apple.com/QK1', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-par02p.notify.windows.com/w/?token=1']) assert.equal(push.endpointValido(ok), true, ok);
  for (const nao of ['http://fcm.googleapis.com/x', 'https://169.254.169.254/latest', 'https://localhost/x', 'https://fcm.googleapis.com.mal.com/x', 'https://push.apple.com.evil.io/', '', null, 'x'.repeat(2000)]) assert.equal(push.endpointValido(nao), false, String(nao).slice(0, 40));
});

test('textos do cliente: simples, com o número do pedido e o convite para avaliar', () => {
  const push = require('../src/push');
  const p = { num: 1050, cliente: 'Maria Souza', motoboy: 'João Lima', motivoCancelamento: 'Acabou o pão' };
  assert.equal(push.textoDoPedido(p, 'preparo').titulo, 'Pedido #1050 em preparo');
  assert.match(push.textoDoPedido(p, 'saiu').texto, /^João está a caminho/);
  assert.match(push.textoDoPedido(p, 'pronto_balcao').titulo, /pronto para retirar/);
  assert.equal(push.textoDoPedido(p, 'entregue').url, '/cliente/?avaliar=1050');
  assert.equal(push.textoDoPedido(p, 'retirado').acao, 'avaliar');
  assert.equal(push.textoDoPedido(p, 'cancelado').texto, 'Motivo: Acabou o pão');
  assert.equal(push.textoDoPedido(p, 'preparo').url, '/cliente/?pedidos=1');
  assert.equal(push.textoDoPedido(p, 'mesa_recebido'), null, 'tipo sem aviso');
});

test('notificações push: inscrição, cliente e equipe', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const push = require('../src/push');
  const jwt = require('jsonwebtoken');
  const bcrypt = require('bcryptjs');
  const TEL = '11955559901';
  const OUTRO = '11955559902';
  await db.query('DELETE FROM push_inscricoes');
  await db.query('DELETE FROM clientes WHERE telefone = ANY($1)', [[TEL, OUTRO]]);
  const hash = await bcrypt.hash('1234', 4);
  await db.query('INSERT INTO clientes (telefone, nome, senha_hash) VALUES ($1, $2, $3), ($4, $5, $3)', [TEL, 'Maria Push', hash, OUTRO, 'Outro Push']);
  const criados = [];
  const pessoa = async (perfil, permissoes = null) => {
    const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ($1, $2, 'x', $3) RETURNING id",
      [`Push ${perfil} ${criados.length}`, `push_${perfil}_${Date.now()}_${criados.length}`, perfil]);
    criados.push(u.id);
    if (permissoes) {
      const { rows: [p] } = await db.query('INSERT INTO perfis (nome, permissoes) VALUES ($1, $2) RETURNING id', [`Perfil push ${criados.length} ${Date.now()}`, permissoes]);
      await db.query('UPDATE usuarios SET perfil_id = $2 WHERE id = $1', [u.id, p.id]);
    }
    return { id: u.id, cookie: `fomito_sessao=${jwt.sign({ id: u.id }, process.env.JWT_SECRET)}` };
  };
  const admin = await pessoa('admin');
  const garcom = await pessoa('garcom');
  const motoboy = await pessoa('motoboy');
  const cozinha = await pessoa('atendente', ['tela.pedidos', 'tela.comandas']); // sem "Ver valores"
  const soCaixa = await pessoa('atendente', ['tela.caixas']); // não vê Pedidos nem Comandas
  const sv = await subir(db);
  t.after(async () => {
    await sv.fechar();
    await db.query('DELETE FROM push_inscricoes');
    await db.query('DELETE FROM clientes WHERE telefone = ANY($1)', [[TEL, OUTRO]]);
    await db.query('DELETE FROM usuarios WHERE id = ANY($1)', [criados]);
    await db.query("DELETE FROM perfis WHERE nome LIKE 'Perfil push %'");
  });
  let n = 0;
  const chamar = (metodo, url, { corpo, cookie, headers = {} } = {}) => sv.chamar(metodo, `/api${url}`, { corpo, cookie, headers: { 'X-Forwarded-For': `10.88.${n++ % 250}.1`, 'X-Dispositivo': 'push-aparelho-1', ...headers } });
  const entrar = async (telefone) => cookieDe((await chamar('POST', '/cliente/entrar', { corpo: { telefone, senha: '1234' } })).setCookie);
  const enviadosPara = (endpoint) => push.enviados().filter((e) => e.endpoint === endpoint);

  await t.test('chave pública: criada uma vez e sempre a mesma', async () => {
    const a = await chamar('GET', '/push/chave');
    assert.equal(a.status, 200);
    assert.match(a.json.chave, /^[A-Za-z0-9_-]{80,}$/);
    const { rows } = await db.query('SELECT publica FROM push_config');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].publica, a.json.chave);
    assert.equal((await chamar('GET', '/push/chave')).json.chave, a.json.chave);
  });

  const cel = insc('cliente');
  await t.test('cliente: inscrição na conta aberta; endereço de fora é recusado', async () => {
    const ruim = await chamar('POST', '/push/inscrever', { corpo: { quem: 'cliente', inscricao: { endpoint: 'https://10.0.0.1/x', keys: cel.keys } } });
    assert.equal(ruim.status, 400);
    const cookie = await entrar(TEL);
    const r = await chamar('POST', '/push/inscrever', { cookie, corpo: { quem: 'cliente', inscricao: cel }, headers: { 'X-Tela': 'cliente' } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { ligado: true, conta: true });
    const { rows: [l] } = await db.query('SELECT quem, telefone, usuario_id FROM push_inscricoes WHERE endpoint = $1', [cel.endpoint]);
    assert.deepEqual(l, { quem: 'cliente', telefone: TEL, usuario_id: null });
    /* Abrir de novo sem a conta (sessão de 30 min acabou) não tira o aparelho da conta */
    await chamar('POST', '/push/inscrever', { corpo: { quem: 'cliente', inscricao: cel } });
    assert.equal((await db.query('SELECT telefone FROM push_inscricoes WHERE endpoint = $1', [cel.endpoint])).rows[0].telefone, TEL);
  });

  await t.test('cliente: o aviso do pedido vai só para os aparelhos da conta do pedido', async () => {
    push.limparEnviados();
    push.cliente({ num: 1201, modo: 'entrega', cliente: 'Maria Push', telefone: TEL }, 'preparo');
    push.cliente({ num: 1202, modo: 'local', cliente: 'Outro Push', telefone: OUTRO }, 'pronto_balcao');
    push.cliente({ num: 1203, modo: 'local', cliente: 'Maria Push', telefone: TEL, origem: 'frente' }, 'retirado'); // Frente de caixa: não
    await espera();
    const meus = enviadosPara(cel.endpoint);
    assert.deepEqual(meus.map((e) => e.titulo), ['Pedido #1201 em preparo']);
    assert.equal(meus[0].tag, 'pedido-1201');
  });

  await t.test('equipe: "quem: equipe" sem login é recusado; com login fica na pessoa', async () => {
    const fora = await chamar('POST', '/push/inscrever', { corpo: { quem: 'equipe', inscricao: insc('x') } });
    assert.equal(fora.status, 401);
    for (const p of [admin, garcom, motoboy, cozinha, soCaixa]) {
      p.insc = insc(`eq-${p.id}`);
      const r = await chamar('POST', '/push/inscrever', { cookie: p.cookie, corpo: { quem: 'equipe', inscricao: p.insc } });
      assert.equal(r.status, 200);
    }
    const { rows } = await db.query("SELECT usuario_id, telefone FROM push_inscricoes WHERE quem = 'equipe' ORDER BY usuario_id");
    assert.deepEqual(rows.map((r) => r.usuario_id), [admin.id, garcom.id, motoboy.id, cozinha.id, soCaixa.id].sort((a, b) => a - b));
    assert.ok(rows.every((r) => r.telefone === null));
  });

  const quem = (titulo) => [admin, garcom, motoboy, cozinha, soCaixa].filter((p) => push.enviados().some((e) => e.endpoint === p.insc.endpoint && e.titulo === titulo)).map((p) => p.id);

  await t.test('equipe: cada evento para quem deve, sem valor para quem não vê valores', async () => {
    push.limparEnviados();
    push.equipe('pedido_novo', { num: 1300, modo: 'entrega', cliente: 'Maria Push', bairro: 'Centro', total: 45.5 });
    push.equipe('mesa_pedido', { mesa: 5, itens: [{ qtd: 2, nome: 'Coca-Cola' }] });
    push.equipe('mesa_pronto', { mesa: 5, itens: [{ qtd: 1, nome: 'X-Burguer' }], indice: 0 });
    push.equipe('entrega_pronta', { num: 1300, modo: 'entrega', cliente: 'Maria Push', bairro: 'Centro' });
    push.equipe('mesa_conta', { mesa: 7, total: 80 }, { exceto: garcom.id });
    await espera();
    assert.deepEqual(quem('Pedido novo #1300'), [admin.id, cozinha.id]);
    const doAdmin = push.enviados().find((e) => e.endpoint === admin.insc.endpoint && e.titulo === 'Pedido novo #1300');
    const daCozinha = push.enviados().find((e) => e.endpoint === cozinha.insc.endpoint && e.titulo === 'Pedido novo #1300');
    assert.equal(doAdmin.texto, 'Entrega · Maria · Centro · R$ 45,50');
    assert.equal(daCozinha.texto, 'Entrega · Maria · Centro', 'sem "Ver valores": sem o total');
    assert.deepEqual(quem('Mesa 05 fez um pedido pelo QR Code'), [admin.id, garcom.id, cozinha.id]);
    assert.equal(push.enviados().find((e) => e.endpoint === garcom.insc.endpoint && e.titulo.startsWith('Mesa 05 fez')).url, '/garcom/');
    assert.deepEqual(quem('Mesa 05: pronto para servir'), [garcom.id]);
    assert.equal(push.enviados().find((e) => e.titulo === 'Mesa 05: pronto para servir').tag, 'mesa-5-0', 'a mesma tag do aviso da tela do garçom');
    assert.deepEqual(quem('Pedido #1300 pronto para entrega'), [motoboy.id]);
    assert.deepEqual(quem('Mesa 07 pediu a conta'), [admin.id, cozinha.id], 'o garçom que pediu não é avisado');
  });

  await t.test('pedido cancelado com o entregador: só quem está com ele', async () => {
    push.limparEnviados();
    const nomeMotoboy = (await db.query('SELECT nome FROM usuarios WHERE id = $1', [motoboy.id])).rows[0].nome;
    push.equipe('entrega_cancelada', { num: 1301, motoboy: 'Outro Motoboy', motivoCancelamento: 'Cliente desistiu' });
    push.equipe('entrega_cancelada', { num: 1302, motoboy: nomeMotoboy, motivoCancelamento: 'Cliente desistiu' });
    await espera();
    assert.deepEqual(quem('Pedido #1301 foi cancelado'), []);
    assert.deepEqual(quem('Pedido #1302 foi cancelado'), [motoboy.id]);
  });

  await t.test('"Sair de todos os aparelhos" desliga os avisos nos aparelhos antigos', async () => {
    await db.query('UPDATE usuarios SET sessao_versao = sessao_versao + 1 WHERE id = $1', [motoboy.id]);
    push.limparEnviados();
    push.equipe('entrega_pronta', { num: 1303, modo: 'entrega', cliente: 'Maria', bairro: 'Centro' });
    await espera();
    assert.deepEqual(quem('Pedido #1303 pronto para entrega'), []);
  });

  await t.test('aviso de teste, sair da conta e desligar', async () => {
    push.limparEnviados();
    const r = await chamar('POST', '/push/teste', { corpo: { endpoint: admin.insc.endpoint, tela: '/painel/' } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { enviado: true });
    assert.equal(enviadosPara(admin.insc.endpoint)[0].url, '/painel/');
    assert.equal((await chamar('POST', '/push/teste', { corpo: { endpoint: insc('nunca').endpoint } })).status, 404);
    /* Cliente saiu da conta: o aparelho para de receber os avisos dela */
    await chamar('POST', '/push/soltar-conta', { corpo: { endpoint: cel.endpoint } });
    push.limparEnviados();
    push.cliente({ num: 1204, modo: 'entrega', cliente: 'Maria Push', telefone: TEL }, 'saiu');
    await espera();
    assert.equal(enviadosPara(cel.endpoint).length, 0);
    await chamar('POST', '/push/sair', { corpo: { endpoint: admin.insc.endpoint } });
    assert.equal((await db.query('SELECT 1 FROM push_inscricoes WHERE endpoint = $1', [admin.insc.endpoint])).rows.length, 0);
  });

  await t.test('pessoa removida da equipe: os aparelhos dela saem junto', async () => {
    await db.query('DELETE FROM usuarios WHERE id = $1', [soCaixa.id]);
    assert.equal((await db.query('SELECT 1 FROM push_inscricoes WHERE usuario_id = $1', [soCaixa.id])).rows.length, 0);
  });
});

test('os pontos do pedido chamam o push (cliente e equipe)', () => {
  const fonte = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'servicos.js'), 'utf8');
  for (const tipo of ['recebido', 'mesclado', 'cancelado', 'entregue']) assert.match(fonte, new RegExp(`push\\.cliente\\(pedido, '${tipo}'\\)`), tipo);
  assert.match(fonte, /push\.cliente\(p, 'saiu'\)/);
  assert.match(fonte, /push\.cliente\(p, 'retirado'\)/);
  assert.match(fonte, /if \(tipo && !semAviso\) push\.cliente\(pedido, tipo\)/);
  assert.match(fonte, /if \(!equipe\) push\.equipe\('pedido_novo', pedido\)/);
  assert.match(fonte, /push\.equipe\('entrega_pronta', pedido\)/);
  assert.match(fonte, /push\.equipe\('mesa_conta'/);
  assert.match(fonte, /push\.equipe\('mesa_pronto'/);
  assert.match(fonte, /push\.equipe\('mesa_pedido'/);
  assert.match(fonte, /push\.mesa\(comanda, rodada, tipo\)/);
});
