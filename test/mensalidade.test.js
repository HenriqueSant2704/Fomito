// Mensalidade do Fomito (15/12): a ponte do painel com o controle central (src/mensalidade.js).
// Sobe um controle de mentira (o mesmo formato combinado com a conversa do controle) e confere:
//   • sem chave (nem no servidor, nem no banco): { ligada: false } e nada é chamado
//   • a chave vai no "Authorization: Bearer", a lista passa limpa (só os campos combinados) e fica guardada
//   • chave errada e controle fora do ar viram 503 com a mensagem para quem usa (nada trava)
//   • "Já paguei": comprovante obrigatório (foto ou PDF de verdade), data do pagamento; o 409 do controle chega à tela
//   • o comprovante enviado volta com o tipo certo
//   • QR do Pix (26/12): só na fatura a pagar, com a chave no formato do banco, o valor certo e o código verificador
//   • Configurações › Financeiro (26/12): a chave colada é testada antes de guardar, não volta para a tela e só o
//     administrador mexe; com CONTROLE_CHAVE no servidor, vale a do servidor
const { zerar, pular } = require('./ajuda-banco');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const { subir } = require('./ajuda-servidor');

after(() => { if (!pular) return require('../src/db').pool.end(); });

const CHAVE = 'fmt_' + 'a1'.repeat(24);
const PNG = 'data:image/png;base64,' + Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]).toString('base64');

function controleDeMentira() {
  const visto = { chamadas: 0, ultimoEnvio: null, autorizacoes: [] };
  const faturas = [
    { id: 3, referencia: '2027-01', numero: 'FOM-2027-01', vencimento: '2027-01-05', valor: 149.9, situacao: 'em_aberto', data_pagamento: null, enviado_em: null, confirmado_em: null, observacao: '', recusa_motivo: null, comprovante: null, extra: 'não passa' },
    { id: 2, referencia: '2026-12', numero: 'FOM-2026-12', vencimento: '2026-12-05', valor: 149.9, situacao: 'paga', data_pagamento: '2026-12-04', enviado_em: '2026-12-04T22:40:00Z', confirmado_em: '2026-12-05T12:00:00Z', observacao: '<b>oi</b>', recusa_motivo: null, comprovante: { nome: 'pix.png', tipo: 'image/png' } },
  ];
  const app = express();
  app.use(express.json({ limit: '12mb' }));
  app.use((req, res, next) => {
    visto.chamadas++;
    visto.autorizacoes.push(req.get('authorization'));
    if (req.get('authorization') !== `Bearer ${CHAVE}`) return res.status(401).json({ error: 'Chave inválida.' });
    next();
  });
  app.get('/api/restaurante/mensalidade', (req, res) => res.json({
    restaurante: { nome: 'Grupo 3 Irmãos' },
    plano: { nome: 'Plano Fomito', valor: 149.9, dia_vencimento: 5, dias_fatura: 20, dias_aviso: 10, cliente_desde: '2026-11' },
    pix: { tipo: 'Telefone', chave: '(00) 00000-0000', nome: 'Equipe Santana' },
    faturas,
  }));
  app.post('/api/restaurante/faturas/:id/comprovante', (req, res) => {
    const f = faturas.find((x) => x.id === Number(req.params.id));
    if (!f) return res.status(404).json({ error: 'Fatura não encontrada.' });
    if (f.situacao === 'paga' || f.situacao === 'em_analise') return res.status(409).json({ erro: 'Esta fatura já está em análise ou paga.' });
    visto.ultimoEnvio = req.body;
    Object.assign(f, { situacao: 'em_analise', data_pagamento: req.body.data_pagamento, enviado_em: new Date().toISOString(), comprovante: { nome: req.body.nome, tipo: req.body.tipo } });
    res.json({ fatura: f });
  });
  app.get('/api/restaurante/faturas/:id/comprovante', (req, res) => res.type('image/png').send(Buffer.from([0x89, 0x50, 0x4e, 0x47])));
  return { app, visto };
}

test('mensalidade: ponte com o controle central', async (t) => {
  const { app, visto } = controleDeMentira();
  const sv = await new Promise((ok) => { const s = app.listen(0, () => ok(s)); });
  sv.keepAliveTimeout = 1;
  const url = `http://127.0.0.1:${sv.address().port}`;
  const antes = { url: process.env.CONTROLE_URL, chave: process.env.CONTROLE_CHAVE };
  const m = require('../src/mensalidade');
  const ligar = (u = url, c = CHAVE) => { process.env.CONTROLE_URL = u; process.env.CONTROLE_CHAVE = c; m.esquecer(); };
  try {
    await t.test('sem a chave: desligada e nada é chamado', { skip: pular }, async () => {
      await zerar(); await require('../src/db').query('DELETE FROM mensalidade_conexao');
      delete process.env.CONTROLE_URL; delete process.env.CONTROLE_CHAVE;
      assert.deepEqual(await m.obter(), { ligada: false });
      assert.equal(visto.chamadas, 0);
      await assert.rejects(m.enviarComprovante(3, { arquivo: PNG, data_pagamento: '2026-12-27' }), { status: 404 });
    });

    await t.test('lista limpa, com a chave no Bearer, guardada por alguns minutos', async () => {
      ligar(url + '/');
      const d = await m.obter();
      assert.equal(d.ligada, true);
      assert.equal(d.pix.nome, 'Equipe Santana');
      assert.equal(d.restaurante.cancelado, false, 'sem a informação: não cancelado');
      assert.equal(d.restaurante.cancelado_em, null);
      assert.equal(d.plano.dias_aviso, 10);
      assert.equal(d.faturas.length, 2);
      assert.equal(d.faturas[0].situacao, 'em_aberto');
      assert.equal(d.faturas[0].extra, undefined, 'só os campos combinados');
      assert.match(d.faturas[0].pix.codigo, /5406149\.90/, 'a fatura a pagar vem com o Pix do valor dela');
      assert.equal(d.faturas[1].pix, null, 'a paga, não');
      assert.equal(d.faturas[1].observacao, 'boi/b', 'sinais < > saem do texto');
      assert.equal(visto.autorizacoes.at(-1), `Bearer ${CHAVE}`);
      const n = visto.chamadas;
      await m.obter();
      assert.equal(visto.chamadas, n, 'a segunda vez vem guardada');
      await m.obter({ forcar: true });
      assert.equal(visto.chamadas, n + 1, '"atualizar" busca de novo');
    });

    await t.test('chave errada e controle fora do ar: 503 com mensagem simples', async () => {
      ligar(url, 'outra');
      await assert.rejects(m.obter(), { status: 503, message: /chave da mensalidade/ });
      ligar('http://127.0.0.1:1');
      await assert.rejects(m.obter(), { status: 503, message: /Não deu para carregar a mensalidade/ });
    });

    await t.test('Já paguei: comprovante obrigatório e de verdade; vai ao controle; fatura em análise', async () => {
      ligar();
      await assert.rejects(m.enviarComprovante(3, { data_pagamento: '2026-12-27' }), { status: 400, message: /Anexe o comprovante/ });
      await assert.rejects(m.enviarComprovante(3, { arquivo: 'data:text/html;base64,PGI+', data_pagamento: '2026-12-27' }), { status: 400 });
      const falso = 'data:image/png;base64,' + Buffer.from('<html>').toString('base64');
      await assert.rejects(m.enviarComprovante(3, { arquivo: falso, data_pagamento: '2026-12-27' }), { status: 400, message: /não parece/ });
      await assert.rejects(m.enviarComprovante(3, { arquivo: PNG }), { status: 400, message: /data do pagamento/ });
      await assert.rejects(m.enviarComprovante('abc', { arquivo: PNG, data_pagamento: '2026-12-27' }), { status: 404 });
      await m.obter(); // guarda a lista: o envio tem que esquecer
      const r = await m.enviarComprovante(3, { arquivo: PNG, nome: 'pix.png', data_pagamento: '2026-12-27', observacao: 'pela conta da loja' });
      assert.equal(r.fatura.situacao, 'em_analise');
      assert.deepEqual(Object.keys(visto.ultimoEnvio).sort(), ['arquivo_base64', 'data_pagamento', 'nome', 'observacao', 'tipo']);
      assert.equal(visto.ultimoEnvio.tipo, 'image/png');
      assert.equal(Buffer.from(visto.ultimoEnvio.arquivo_base64, 'base64')[0], 0x89);
      const nova = (await m.obter()).faturas[0];
      assert.deepEqual([nova.situacao, nova.pix], ['em_analise', null], 'depois do envio a lista vem nova, sem QR para não pagar de novo');
      await assert.rejects(m.enviarComprovante(3, { arquivo: PNG, data_pagamento: '2026-12-27' }), { status: 409, message: /já está em análise/ });
    });

    await t.test('o comprovante volta com o tipo certo', async () => {
      const a = await m.comprovante(2);
      assert.equal(a.tipo, 'image/png');
      assert.equal(a.dados[0], 0x89);
    });
  } finally {
    if (antes.url === undefined) delete process.env.CONTROLE_URL; else process.env.CONTROLE_URL = antes.url;
    if (antes.chave === undefined) delete process.env.CONTROLE_CHAVE; else process.env.CONTROLE_CHAVE = antes.chave;
    m.esquecer();
    await new Promise((ok) => sv.close(ok));
  }
});

test('QR do Pix: chave no formato do banco, valor da fatura e código verificador', async () => {
  const { chavePix, pixDaFatura } = require('../src/pix');
  for (const [tipo, chave, certo] of [
    ['Telefone', '(17) 90000-0000', '+5517900000000'], ['Telefone', '+55 17 90000-0000', '+5517900000000'], ['Telefone', '55 90000-0000', '+5555900000000'],
    ['CPF', '000.000.001-91', '00000000191'], ['CNPJ', '00.000.000/0001-91', '00000000000191'], ['E-mail', ' Pix@Exemplo.com ', 'pix@exemplo.com'],
    ['Chave aleatória', '123E4567-e89b-12d3-a456-426614174000', '123e4567-e89b-12d3-a456-426614174000'],
    ['Telefone', 'pix@exemplo.com', null], ['CPF', '123', null], ['E-mail', '(17) 90000-0000', null], ['Chave aleatória', 'qualquer coisa', null], ['Telefone', '', null],
  ]) assert.equal(chavePix(tipo, chave), certo, `${tipo} ${chave}`);

  const pix = { tipo: 'Telefone', chave: '(17) 90000-0000', nome: 'Equipe São João & Santana Filhos' };
  const { codigo, qr } = await pixDaFatura(pix, { valor: 1149.9, numero: 'FOM-2027-01' });
  const campos = {}; // lê de volta como o app do banco: id, tamanho, valor
  for (let i = 0; i < codigo.length;) { const n = Number(codigo.slice(i + 2, i + 4)); campos[codigo.slice(i, i + 2)] = codigo.slice(i + 4, i + 4 + n); i += 4 + n; }
  assert.equal(campos['26'], '0014br.gov.bcb.pix0114+5517900000000');
  assert.deepEqual([campos['53'], campos['54'], campos['58'], campos['59'], campos['62']], ['986', '1149.90', 'BR', 'EQUIPE SAO JOAO & SANTANA', '0509FOM202701']);
  let r = 0xffff; // o resto do texto inteiro, com o próprio verificador em bytes, tem que dar zero
  for (const b of [...Buffer.from(codigo.slice(0, -4)), ...Buffer.from(codigo.slice(-4), 'hex')]) for (let i = 7; i >= 0; i--) { const x = ((r >> 15) ^ (b >> i)) & 1; r = (r << 1) & 0xffff; if (x) r ^= 0x1021; }
  assert.equal(r, 0);
  assert.match(Buffer.from(qr.split(',')[1], 'base64').toString(), /^<svg/);
  assert.equal(await pixDaFatura({ ...pix, chave: '123' }, { valor: 10, numero: 'x' }), null, 'chave que não serve: a tela fica com os dados para digitar');
  assert.equal(await pixDaFatura(pix, { valor: 0, numero: 'x' }), null);
});

test('Configurações › Financeiro: conectar pelo painel', { skip: pular }, async () => {
  const db = await zerar();
  await db.query('DELETE FROM mensalidade_conexao');
  const { app, visto } = controleDeMentira();
  const sv = await new Promise((ok) => { const s = app.listen(0, () => ok(s)); });
  sv.keepAliveTimeout = 1;
  const antes = { url: process.env.CONTROLE_URL, chave: process.env.CONTROLE_CHAVE };
  process.env.CONTROLE_URL = `http://127.0.0.1:${sv.address().port}`; delete process.env.CONTROLE_CHAVE;
  const m = require('../src/mensalidade'), OUTRA = 'fmt_' + 'b2'.repeat(24);
  const guardadas = async () => (await db.query('SELECT chave FROM mensalidade_conexao')).rows.map((r) => r.chave);
  m.esquecer();
  try {
    assert.deepEqual(await m.situacao(), { conectada: false });
    /* incompleta: nem chega a perguntar; errada: o controle recusa. Nada é guardado */
    for (const chave of ['', 'fmt_123', CHAVE.toUpperCase(), 'x'.repeat(52)]) await assert.rejects(m.conectar({ chave }), { status: 400 });
    assert.equal(visto.chamadas, 0);
    await assert.rejects(m.conectar({ chave: OUTRA }), { status: 400, message: /não reconheceu/ });
    assert.deepEqual(await guardadas(), []);
    assert.deepEqual(await m.obter(), { ligada: false });

    /* certa (com espaço em volta, de quem copiou): conecta, aparece sem reiniciar e a chave não volta */
    const r = await m.conectar({ chave: ` ${CHAVE}\n` }, 'Dono');
    assert.deepEqual({ ...r, em: !!r.em }, { conectada: true, origem: 'painel', fim: CHAVE.slice(-4), nome: 'Grupo 3 Irmãos', em: true, erro: null });
    assert.ok(!JSON.stringify(r).includes(CHAVE));
    assert.equal((await m.obter()).ligada, true);
    assert.equal(visto.autorizacoes.at(-1), `Bearer ${CHAVE}`);

    /* trocar por uma que não funciona não derruba a que funciona */
    await assert.rejects(m.conectar({ chave: OUTRA }), { status: 400 });
    assert.deepEqual(await guardadas(), [CHAVE]);

    /* chave cancelada no controle: a tela avisa em vez de dizer Conectado */
    await db.query('UPDATE mensalidade_conexao SET chave = $1', [OUTRA]); m.esquecer();
    assert.match((await m.situacao()).erro, /não confere/);

    /* a do servidor vale mais, e a tela não troca */
    process.env.CONTROLE_CHAVE = CHAVE; m.esquecer();
    const s = await m.situacao();
    assert.deepEqual([s.origem, s.nome, s.erro], ['servidor', 'Grupo 3 Irmãos', null]);
    await assert.rejects(m.conectar({ chave: CHAVE }), { status: 409 });

    /* sem login: nem a situação */
    const srv = await subir(db);
    try { for (const metodo of ['GET', 'POST']) assert.equal((await srv.chamar(metodo, '/api/mensalidade/conexao', metodo === 'POST' ? { corpo: { chave: CHAVE } } : {})).status, 401); } finally { await srv.fechar(); }
  } finally {
    if (antes.url === undefined) delete process.env.CONTROLE_URL; else process.env.CONTROLE_URL = antes.url;
    if (antes.chave === undefined) delete process.env.CONTROLE_CHAVE; else process.env.CONTROLE_CHAVE = antes.chave;
    await db.query('DELETE FROM mensalidade_conexao'); m.esquecer();
    await new Promise((ok) => sv.close(ok));
  }
});
