// Mensagens automáticas do WhatsApp (10/12): o 3 Irmãos relatou que, às vezes, as mensagens de aceito, em preparo e
// a caminho não chegavam a alguns clientes. Agora cada mensagem fica registrada (chegou, lida ou recusada e por quê),
// o pedido mostra se a última chegou, o conteúdo fica guardado para o reenvio que o celular do cliente pede, e uma
// queda rápida da conexão não descarta mais a mensagem. Usa uma conexão de mentira (sem celular).
const { zerar, pular } = require('./ajuda-banco');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

function conexaoFalsa({ semWhatsApp = [] } = {}) {
  const enviadas = [];
  return {
    enviadas,
    user: { id: '5517999990000:12@s.whatsapp.net' },
    onWhatsApp: async (n) => [semWhatsApp.includes(n) ? { exists: false } : { exists: true, jid: `${n}@s.whatsapp.net` }],
    sendPresenceUpdate: async () => {},
    sendMessage: async (jid, conteudo, { messageId }) => {
      enviadas.push({ jid, texto: conteudo.text, id: messageId });
      return { key: { id: messageId, remoteJid: jid, fromMe: true }, message: { conversation: conteudo.text } };
    },
  };
}

test('WhatsApp: registro de cada mensagem, situação no pedido e reenvio', { skip: pular, timeout: 60000 }, async (t) => {
  const db = await zerar();
  await db.query('TRUNCATE wa_envios'); // o registro das mensagens começa vazio a cada teste
  await require('../src/loja').carregar();
  const whatsapp = require('../src/whatsapp');
  const { rows: [p] } = await db.query(
    `INSERT INTO pedidos (modo, status, telefone, dados, total) VALUES ('entrega', 'rota', '17992327332', $1, 50) RETURNING num`,
    [{ cliente: 'Ana Souza', telefone: '17992327332', pag: 'pix', itens: [] }]);
  const pedido = { num: p.num, cliente: 'Ana Souza', telefone: '17992327332', total: 50, pag: 'pix', mesa: null };
  const dadosDoPedido = async () => (await db.query('SELECT dados FROM pedidos WHERE num = $1', [p.num])).rows[0].dados;

  await t.test('11/12: o andamento do pedido NÃO vai mais pelo WhatsApp (só código e senha da conta)', async () => {
    const falsa = conexaoFalsa();
    whatsapp._teste.usarConexao(falsa);
    assert.equal(whatsapp.SO_CONTA, true);
    for (const tipo of ['recebido', 'preparo', 'saiu', 'entregue', 'pronto_balcao', 'retirado', 'cancelado']) await whatsapp.avisar(pedido, tipo);
    await whatsapp.avisar({ cliente: 'Mesa', telefone: '17992327332', mesa: 'Mesa 3', total: 10, comanda: 1 }, 'mesa_pronto');
    assert.equal(await whatsapp.enviarModelo('convenio_pago', '17992327332', { nome: 'Ana', comprovante: 'x' }, { forcar: true }), false);
    assert.equal(falsa.enviadas.length, 0, 'nenhuma mensagem de pedido, mesa ou convênio');
    assert.equal((await db.query('SELECT count(*)::int AS n FROM wa_envios')).rows[0].n, 0);
    /* O código da conta continua indo */
    await whatsapp.enviarTexto('17992327332', 'Seu código é *654321*', { guardar: false, registro: { tipo: 'codigo', titulo: 'Código de acesso' } });
    assert.equal(falsa.enviadas.length, 1);
    await db.query('TRUNCATE wa_envios');
    whatsapp._teste.soConta(false); // os testes abaixo conferem o registro com as mensagens antigas religadas
  });

  await t.test('enviada: fica no registro, no pedido e com o conteúdo guardado para o reenvio', async () => {
    const falsa = conexaoFalsa();
    whatsapp._teste.usarConexao(falsa);
    await whatsapp.avisar(pedido, 'saiu');
    assert.equal(falsa.enviadas.length, 1);
    const id = falsa.enviadas[0].id;
    const { rows: [r] } = await db.query('SELECT * FROM wa_envios WHERE id = $1', [id]);
    assert.equal(r.situacao, 'enviada');
    assert.equal(r.pedido, p.num);
    assert.equal(r.titulo, 'Saiu para entrega');
    assert.equal(r.nome, 'Ana');
    assert.equal(r.final_tel, '7332', 'o registro guarda só o final do celular');
    const d = await dadosDoPedido();
    assert.equal(d.whats, 'Saiu para entrega');
    assert.equal(d.whatsSit, 'enviada');
    assert.equal(d.whatsId, id);
    /* O celular do cliente pediu de novo (estava sem internet): a mensagem guardada volta igual */
    const guardada = await whatsapp._teste.mensagemGuardada(id);
    assert.equal(guardada.conversation, falsa.enviadas[0].texto);
    assert.equal(await whatsapp._teste.mensagemGuardada('nao-existe'), undefined);
  });

  await t.test('chegou e lida: a situação só anda para a frente', async () => {
    const { rows: [r] } = await db.query('SELECT id FROM wa_envios ORDER BY criado DESC LIMIT 1');
    await whatsapp._teste.atualizarEnvio(r.id, { status: 4 }); // lida
    await whatsapp._teste.atualizarEnvio(r.id, { status: 3 }); // o "chegou" atrasado não volta a situação
    assert.equal((await db.query('SELECT situacao FROM wa_envios WHERE id = $1', [r.id])).rows[0].situacao, 'lida');
    assert.equal((await dadosDoPedido()).whatsSit, 'lida');
  });

  await t.test('recusada pelo WhatsApp (463): o pedido mostra que não chegou e o motivo em palavras simples', async () => {
    const falsa = conexaoFalsa();
    whatsapp._teste.usarConexao(falsa);
    await whatsapp.avisar(pedido, 'entregue');
    const id = falsa.enviadas[0].id;
    const avisos = [];
    const warn = console.warn;
    console.warn = (m) => avisos.push(String(m));
    try {
      await whatsapp._teste.atualizarEnvio(id, { status: 0, messageStubParameters: ['463'] });
    } finally { console.warn = warn; }
    const { rows: [r] } = await db.query('SELECT situacao, erro FROM wa_envios WHERE id = $1', [id]);
    assert.equal(r.situacao, 'falhou');
    assert.match(r.erro, /nunca conversou com a loja/);
    const d = await dadosDoPedido();
    assert.equal(d.whats, 'Entregue');
    assert.equal(d.whatsSit, 'falhou');
    assert.match(d.whatsErro, /bloqueou por um tempo/);
    assert.ok(avisos.some((a) => /NÃO chegou/.test(a) && /463/.test(a) && !/17992327332/.test(a)), 'o log do Render mostra a recusa, sem o celular');
    /* Uma confirmação que chega depois não apaga a recusa */
    await whatsapp._teste.atualizarEnvio(id, { status: 3 });
    assert.equal((await db.query('SELECT situacao FROM wa_envios WHERE id = $1', [id])).rows[0].situacao, 'falhou');
  });

  await t.test('número sem WhatsApp: registrado como não chegou, com o motivo', async () => {
    whatsapp._teste.usarConexao(conexaoFalsa({ semWhatsApp: ['5517992327332'] }));
    const erros = [];
    const err = console.error;
    console.error = (...a) => erros.push(a.join(' '));
    try { await whatsapp.avisar(pedido, 'preparo'); } finally { console.error = err; }
    const d = await dadosDoPedido();
    assert.equal(d.whatsSit, 'falhou');
    assert.equal(d.whatsErro, 'este número não tem WhatsApp');
    const { rows: [r] } = await db.query("SELECT situacao, erro FROM wa_envios WHERE tipo = 'preparo'");
    assert.equal(r.situacao, 'falhou');
  });

  await t.test('a conexão caiu por um instante: a mensagem espera e sai quando volta (antes era descartada)', async () => {
    const falsa = conexaoFalsa();
    whatsapp._teste.usarConexao(falsa);
    whatsapp._teste.cair();
    const indo = whatsapp.avisar(pedido, 'saiu');
    await esperar(2500);
    assert.equal(falsa.enviadas.length, 0, 'desconectado: ainda não enviou');
    whatsapp._teste.voltar(falsa);
    await indo;
    assert.equal(falsa.enviadas.length, 1, 'voltou: enviou');
  });

  await t.test('várias mensagens juntas saem uma de cada vez (fila)', async () => {
    let aoMesmoTempo = 0, maximo = 0;
    const falsa = conexaoFalsa();
    const enviar = falsa.sendMessage;
    falsa.sendMessage = async (...a) => { aoMesmoTempo++; maximo = Math.max(maximo, aoMesmoTempo); await esperar(20); aoMesmoTempo--; return enviar(...a); };
    whatsapp._teste.usarConexao(falsa);
    await Promise.all([1, 2, 3].map(() => whatsapp.avisar(pedido, 'saiu')));
    assert.equal(falsa.enviadas.length, 3);
    assert.equal(maximo, 1);
  });

  await t.test('código de acesso: registrado, mas o conteúdo não fica guardado', async () => {
    const falsa = conexaoFalsa();
    whatsapp._teste.usarConexao(falsa);
    await whatsapp.enviarTexto('17992327332', 'Seu código é *123456*', { guardar: false, registro: { tipo: 'codigo', titulo: 'Código de acesso' } });
    const { rows: [r] } = await db.query("SELECT situacao, mensagem FROM wa_envios WHERE tipo = 'codigo'");
    assert.equal(r.situacao, 'enviada');
    assert.equal(r.mensagem, null);
  });

  await t.test('painel: resumo de hoje, últimas mensagens e o bloqueio do número', async () => {
    whatsapp._teste.aplicarBloqueio({ isActive: true, timeEnforcementEnds: new Date(Date.now() + 3600000), enforcementType: 'DEFAULT' });
    whatsapp._teste.aplicarLimite({ total_quota: 100, used_quota: 97, capping_status: 'SECOND_WARNING' });
    const e = await whatsapp.envios();
    assert.equal(e.hoje.falharam, 2);
    assert.equal(e.hoje.chegaram, 1); // a lida conta como chegou
    assert.ok(e.hoje.total >= 8);
    assert.ok(e.envios.length >= 8);
    assert.equal(e.envios[0].mensagem, undefined, 'a lista não leva o texto das mensagens');
    assert.equal(e.saude.bloqueio.ativo, true);
    assert.equal(e.saude.limite.usado, 97);
    whatsapp._teste.usarConexao(null);
    whatsapp._teste.soConta(true);
  });
});

test('WhatsApp: código 500 não apaga a sessão; só o "saiu pelo celular" (401)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'whatsapp.js'), 'utf8');
  assert.doesNotMatch(src, /DisconnectReason\.badSession/);
  assert.match(src, /if \(code === DisconnectReason\.loggedOut\) \{/);
  assert.match(src, /getMessage: \(key\) => mensagemGuardada/);
});
