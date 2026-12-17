// Segurança antes da publicação: os cenários da revisão de segurança transversal (06/12) viraram testes.
//   A2 · aviso às telas só das rotas que gravam, limite de conexões do /api/eventos por IP e junção dos avisos (250 ms)
//   M5 · escrita só com JSON e do próprio site (CSRF)   M6 · corpo de 100 kb (12 MB nas rotas de arquivo)   M1 · TRUST_PROXY
//   M2 · trava do login por usuário e hash falso   B6 · trava das senhas do cliente por IP
//   B4 · cardápio do cliente sem arquivados, cargas e modo da taxa   B5 · logs   B1 · URL_PUBLICA
//   (M4, os códigos no WhatsApp, fica em test/seguranca-codigos.test.js: o limite da loja é um só no processo)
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
test('A2 · /api/eventos: 60 conexões por IP sem sessão da equipe (um salão cheio); a equipe tem vagas próprias; fechar libera a vaga', () => {
  const avisos = require('../src/avisos');
  const abertas = [];
  for (let i = 0; i < 60; i++) { const c = conexao('10.9.9.9'); assert.equal(avisos.assinar(c.req, c.res), true, `conexão ${i + 1}`); abertas.push(c); }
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

const { subir, cookieDe } = require('./ajuda-servidor');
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
    /* Cadastro com código (07/12): o código do WhatsApp vem antes. Pedir o código não avisa nenhuma tela */
    const whatsapp = require('../src/whatsapp');
    const enviarDeVerdade = whatsapp.enviarTexto;
    let mensagem = '';
    whatsapp.enviarTexto = async (numero, txt) => { mensagem = txt; };
    let pedido;
    try { pedido = await medir('POST', '/api/cliente/cadastro/codigo', { corpo: { telefone: TELS[1] }, headers: { 'X-Dispositivo': 'seg-a2-aparelho-2' } }); } finally { whatsapp.enviarTexto = enviarDeVerdade; }
    assert.equal(pedido.status, 200);
    assert.deepEqual([pedido.mudou, pedido.limpezas], [0, 0]);
    const corpo = { telefone: TELS[1], nome: 'Cliente A2', senha: 'abcd1234', codigo: mensagem.match(/\*(\d{6})\*/)[1] };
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
    /* Correções da revisão: o painel acabou de refazer a lista (menos de 1 s): trocar o nome avisa, mas não refaz de novo */
    const adm = await sv.chamar('POST', '/api/login', { corpo: { usuario: 'seg_a2_admin', senha: 'senha-a2-123' } });
    await sv.chamar('GET', '/api/estado', { cookie: cookieDe(adm.setCookie) }); // a lista de clientes é refeita aqui
    const logo = await medir('PUT', '/api/cliente/nome', { corpo: { nome: 'Cliente A2 Outro' }, cookie: cookieDe(denovo.setCookie) });
    assert.equal(logo.status, 200);
    assert.deepEqual([logo.mudou, logo.limpezas], [1, 0]);
    await esperar(1100);
    const depois = await medir('PUT', '/api/cliente/nome', { corpo: { nome: 'Cliente A2 Depois' }, cookie: cookieDe(denovo.setCookie) });
    assert.deepEqual([depois.mudou, depois.limpezas], [1, 1], 'passou 1 segundo: refaz');
    /* E o mesmo limite das outras rotas do cliente (40 por aparelho em 1 hora) */
    const rotas = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'rotas.js'), 'utf8');
    assert.match(rotas, /r\.put\('\/cliente\/nome', publica, grava\(async \(req, res\) => \{\s+limiteClientes\(req\);/);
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
    for (const [m, u] of [['PUT', '/api/cardapio'], ['PUT', '/api/config'], ['POST', '/api/financeiro/movimentos'], ['POST', '/api/financeiro/repasses'], ['POST', '/api/financeiro/movimentos/7/anexos'], ['POST', '/api/estoque/compras/nota'], ['POST', '/api/mensalidade/faturas/7/comprovante']]) {
      const r = await sv.chamar(m, u, { corpo: { lixo: doisMb } });
      assert.ok([401, 404].includes(r.status), `${m} ${u}: ${r.status}`); // 404: o estoque desligado (ESTOQUE vazio) responde antes da guarda
    }
    const treze = await sv.chamar('PUT', '/api/cardapio', { corpo: { lixo: 'a'.repeat(13 * 1024 * 1024) } });
    assert.equal(treze.status, 413, 'acima de 12 MB, nem as rotas de arquivo');
    /* Correções da revisão: a resposta do 413 é a mensagem do sistema, não o texto técnico do express.json */
    assert.equal(treze.json.error, 'O envio passou do tamanho permitido. Tente com menos itens ou uma imagem menor.');
    assert.equal(publica.json.error, 'O envio passou do tamanho permitido. Tente com menos itens ou uma imagem menor.');
    /* A compra do estoque (todos os itens da nota) aceita até 1 MB */
    const meioMb = await sv.chamar('POST', '/api/estoque/compras', { corpo: { lixo: 'a'.repeat(500 * 1024) }, cookie });
    assert.notEqual(meioMb.status, 413, `500 kb na compra: ${meioMb.status}`);
    assert.equal((await sv.chamar('POST', '/api/estoque/compras', { corpo: { lixo: 'a'.repeat(1100 * 1024) }, cookie })).status, 413);
  });
});

test('M6 · server.js: o 413 do corpo vem antes do ramo "< 500" (senão o express.json responde em inglês)', () => {
  const server = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'server.js'), 'utf8');
  const erros = server.slice(server.indexOf('app.use((err, req, res, next) => {'));
  const i413 = erros.indexOf("if (err.type === 'entity.too.large') return res.status(413).json({ error: seguranca.GRANDE_DEMAIS });");
  assert.ok(i413 > 0, 'o 413 usa a mensagem do sistema');
  assert.ok(i413 < erros.indexOf('if (err.status && err.status < 500)'), 'antes do "< 500"');
});

test('M5 · Origin e Host com a porta padrão são o mesmo site', () => {
  const { origemConfere } = require('../src/seguranca');
  const req = (origin, host) => ({ get: (h) => ({ origin, host }[h.toLowerCase()]) });
  assert.equal(origemConfere(req('https://loja.exemplo.com', 'loja.exemplo.com:443')), true);
  assert.equal(origemConfere(req('http://loja.exemplo.com:80', 'loja.exemplo.com')), true);
  assert.equal(origemConfere(req('https://loja.exemplo.com:443', 'loja.exemplo.com')), true);
  assert.equal(origemConfere(req('https://loja.exemplo.com:8443', 'loja.exemplo.com')), false, 'outra porta é outro site');
  assert.equal(origemConfere(req('https://golpe.exemplo.com', 'loja.exemplo.com')), false);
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

/* ---------- M2 · login da equipe (só a parte técnica) ---------- */
test('M2 · trava por usuário: 5 erros → 1 min, 10 → 5 min, 20 → 15 min; acertar ou 1 hora sem erro zera', () => {
  const { criarTravaPorUsuario } = require('../src/seguranca');
  let agora = 1_000_000;
  const trava = criarTravaPorUsuario({ agora: () => agora });
  const travado = () => { try { trava.conferir('ana'); return null; } catch (err) { assert.equal(err.status, 429); return err.message; } };
  for (let i = 1; i <= 4; i++) { trava.errou('ana'); assert.equal(travado(), null, `${i} erros: sem espera`); }
  trava.errou('ana');
  assert.equal(travado(), 'Limite de tentativas atingido para este usuário. Aguarde 1 minuto e tente novamente.');
  assert.equal(trava.erros('bia'), 0, 'outro usuário não sente');
  agora += 60_001;
  assert.equal(travado(), null, 'passou 1 minuto');
  for (let i = 6; i <= 9; i++) { trava.errou('ana'); assert.match(travado(), /Aguarde 1 minuto/, `${i} erros`); agora += 60_001; }
  trava.errou('ana');
  assert.match(travado(), /Aguarde 5 minutos/, '10 erros');
  agora += 5 * 60_000 + 1;
  for (let i = 11; i <= 19; i++) { trava.errou('ana'); agora += 5 * 60_000 + 1; }
  trava.errou('ana');
  assert.match(travado(), /Aguarde 15 minutos/, '20 erros');
  agora += 14 * 60_000;
  assert.match(travado(), /Aguarde 1 minuto/, 'falta 1 minuto');
  agora += 60_001;
  trava.acertou('ana');
  assert.equal(trava.erros('ana'), 0, 'acertou: zera');
  for (let i = 0; i < 4; i++) trava.errou('ana');
  agora += 60 * 60_000 + 1;
  trava.errou('ana');
  assert.equal(trava.erros('ana'), 1, '1 hora sem erro: a contagem recomeça');
});

test('M2 · correções da revisão: o cenário do trava.cjs não deixa mais o administrador de fora', () => {
  const { criarTravaPorUsuario } = require('../src/seguranca');
  let t = 0;
  const trava = criarTravaPorUsuario({ agora: () => t });
  const ATACANTE = '203.0.113.66';
  const tenta = (certa, ip, conhecido = false) => {
    try { trava.conferir('admin', { ip, conhecido }); } catch (e) { return `travado: ${e.message}`; }
    if (certa) { trava.acertou('admin'); return 'entrou'; }
    trava.errou('admin', ip);
    return 'errou';
  };
  /* O atacante: 20 erros rápidos (esperando cada trava acabar) */
  for (let i = 0; i < 20; i++) { let r = tenta(false, ATACANTE); while (r.startsWith('travado')) { t += 1000; r = tenta(false, ATACANTE); } }
  assert.equal(trava.erros('admin'), 20);
  /* Logo depois dos 20 erros a conta está travada por 15 minutos: só para quem errou */
  assert.match(tenta(true, ATACANTE), /travado: .*Aguarde 15 minutos/);
  assert.ok(trava.ate('admin') - t <= 15 * 60000, 'a espera nunca passa de 15 minutos do último erro');
  /* ...mas o administrador de outro IP, ou do aparelho conhecido no mesmo IP do atacante, passa pela trava */
  trava.conferir('admin', { ip: '192.0.2.10' });
  trava.conferir('admin', { ip: ATACANTE, conhecido: true });
  /* E o administrador entra de verdade nas 24 janelas: de outro IP e do aparelho conhecido no mesmo IP do atacante */
  for (const [ip, conhecido] of [['192.0.2.10', false], [ATACANTE, true]]) {
    let entrou = 0;
    for (let h = 0; h < 24; h++) {
      t += 15 * 60000 + 1;
      tenta(false, ATACANTE);
      assert.ok(trava.ate('admin') - t <= 15 * 60000, 'a espera nunca passa de 15 minutos do último erro');
      t += 7 * 60000;
      if (tenta(true, ip, conhecido) === 'entrou') entrou++;
      t -= 7 * 60000;
    }
    assert.equal(entrou, 24, `${ip}${conhecido ? ' (aparelho conhecido)' : ''}: entrou 24 de 24`);
  }
});

test('M2 · a série zera 1 hora depois do primeiro erro, mesmo com erros espaçados; com a conta travada, cada IP novo tem 1 tentativa', () => {
  const { criarTravaPorUsuario } = require('../src/seguranca');
  let t = 0;
  const trava = criarTravaPorUsuario({ agora: () => t });
  for (let i = 0; i < 5; i++) trava.errou('bia', '198.51.100.1');
  assert.throws(() => trava.conferir('bia', { ip: '198.51.100.1' }), /Aguarde 1 minuto/);
  /* IP rodando: o primeiro erro de cada IP novo é aceito; depois, aquele IP também fica travado */
  trava.conferir('bia', { ip: '198.51.100.2' });
  trava.errou('bia', '198.51.100.2');
  assert.throws(() => trava.conferir('bia', { ip: '198.51.100.2' }), /Limite de tentativas/);
  /* Erros espaçados (1 a cada 10 minutos): a série não passa de 1 hora */
  for (let i = 0; i < 6; i++) { t += 10 * 60000; trava.errou('bia', '198.51.100.1'); }
  assert.ok(trava.erros('bia') >= 7);
  t += 15 * 60000 + 1; // a espera em curso terminou e já passou 1 hora do primeiro erro
  assert.equal(trava.erros('bia'), 0, 'a série acabou');
  trava.errou('bia', '198.51.100.1');
  assert.equal(trava.erros('bia'), 1);
  trava.conferir('bia', { ip: '198.51.100.1' }); // 1 erro na série nova: sem espera
});

test('M2 e B6 · chamadas de verdade', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const bcrypt = require('bcryptjs');
  const USUARIO = 'seg_m2_admin';
  const TEL = '11966660001';
  await db.query('DELETE FROM usuarios WHERE usuario = $1', [USUARIO]);
  await db.query('DELETE FROM clientes WHERE telefone = $1', [TEL]);
  await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ('Seg M2', $1, $2, 'admin')", [USUARIO, await bcrypt.hash('senha-m2-123', 4)]);
  await db.query("INSERT INTO clientes (telefone, nome, senha_hash) VALUES ($1, 'Dona do Celular', $2)", [TEL, await bcrypt.hash('senha-da-dona', 4)]);
  const sv = await subir(db);
  t.after(async () => {
    await sv.fechar();
    await db.query('DELETE FROM usuarios WHERE usuario = $1', [USUARIO]);
    await db.query('DELETE FROM clientes WHERE telefone = $1', [TEL]);
  });
  const entrar = (usuario, senha, ip, cookie) => sv.chamar('POST', '/api/login', { corpo: { usuario, senha }, headers: { 'X-Forwarded-For': ip }, cookie });
  let aparelho = '';

  await t.test('aparelho conhecido: entrar com sucesso deixa o cookie assinado, sem o nome nem o login', async () => {
    const r = await entrar(USUARIO, 'senha-m2-123', '198.51.100.40');
    assert.equal(r.status, 200);
    aparelho = cookieDe(r.setCookie).split('; ').find((c) => c.startsWith('fomito_aparelho='));
    assert.ok(aparelho, 'cookie do aparelho');
    const cabecalho = r.setCookie.split(/,(?=\s*fomito_)/).find((c) => c.trim().startsWith('fomito_aparelho='));
    assert.match(cabecalho, /Path=\/api\/login/i, 'só vai para o login');
    assert.match(cabecalho, /HttpOnly/i);
    assert.match(cabecalho, /SameSite=Lax/i);
    const dados = JSON.stringify(require('jsonwebtoken').decode(aparelho.split('=')[1]));
    assert.ok(!dados.includes(USUARIO) && !dados.includes('Seg M2'), 'só a marca (HMAC), sem o login nem o nome');
  });

  await t.test('5 senhas erradas de um IP: aquele IP trava; o administrador entra de outro IP e do aparelho conhecido no mesmo IP', async () => {
    for (let i = 1; i <= 5; i++) assert.equal((await entrar(USUARIO, `errada${i}`, '198.51.100.1')).status, 401);
    const travado = await entrar(USUARIO, 'senha-m2-123', '198.51.100.1');
    assert.equal(travado.status, 429, 'o IP que errou fica travado, mesmo com a senha certa');
    assert.match(travado.json.error, /^Limite de tentativas atingido para este usuário\. Aguarde 1 minuto/);
    /* O aparelho conhecido, no IP do atacante, passa */
    assert.equal((await entrar(USUARIO, 'senha-m2-123', '198.51.100.1', aparelho)).status, 200);
    /* De novo travado (a série recomeça com o acerto): 5 erros do atacante e o administrador entra de outro IP */
    for (let i = 1; i <= 5; i++) await entrar(USUARIO, `errada${i}`, '198.51.100.1');
    assert.equal((await entrar(USUARIO, 'senha-m2-123', '198.51.100.1')).status, 429);
    assert.equal((await entrar(USUARIO, 'senha-m2-123', '198.51.100.99')).status, 200, 'outro IP sem erro entra');
    /* Com a conta travada, cada IP novo do atacante tem 1 tentativa e depois fica travado */
    for (let i = 1; i <= 5; i++) await entrar(USUARIO, `errada${i}`, '198.51.100.2');
    assert.equal((await entrar(USUARIO, 'chute', '198.51.100.3')).status, 401, 'IP novo: tenta uma vez');
    assert.equal((await entrar(USUARIO, 'senha-m2-123', '198.51.100.3')).status, 429, 'e fica travado');
  });

  await t.test('limite só pelo IP: 60 logins em 10 minutos, trocando o usuário a cada vez', async () => {
    let barrado = null;
    for (let i = 1; i <= 61 && !barrado; i++) {
      const r = await entrar(`seg_m2_rodando_${i}`, 'x', '198.51.100.77');
      if (r.status === 429) barrado = i;
    }
    assert.equal(barrado, 61, 'o 61º login do mesmo IP é barrado');
    assert.equal((await entrar(USUARIO, 'senha-m2-123', '198.51.100.78')).status, 200, 'outro IP segue');
  });

  await t.test('usuário que não existe: a mesma resposta, passa pelo bcrypt (hash falso de custo 10) e trava igual', async () => {
    const bc = require('bcryptjs');
    const original = bc.compare;
    const hashes = [];
    bc.compare = (senha, hash, ...resto) => { hashes.push(hash); return original.call(bc, senha, hash, ...resto); };
    try {
      const r = await entrar('seg_m2_ninguem', 'qualquer', '198.51.100.50');
      assert.equal(r.status, 401);
      assert.equal(r.json.error, 'Usuário ou senha incorretos. Confira e tente novamente.');
      assert.equal(hashes.length, 1, 'o bcrypt roda mesmo sem o usuário');
      assert.equal(bc.getRounds(hashes[0]), 10, 'o mesmo custo das senhas de verdade');
    } finally { bc.compare = original; }
    for (let i = 2; i <= 5; i++) await entrar('seg_m2_ninguem', 'qualquer', '198.51.100.50');
    assert.equal((await entrar('seg_m2_ninguem', 'qualquer', '198.51.100.50')).status, 429, 'trava como um usuário que existe: não revela que não existe');
  });

  const corpo = (senha) => ({ telefone: TEL, senha });
  const cliente = (senha, ip, n) => sv.chamar('POST', '/api/cliente/entrar', { corpo: corpo(senha), headers: { 'X-Forwarded-For': ip, 'X-Dispositivo': `seg-b6-aparelho-${n}` } });

  await t.test('B6: 5 senhas erradas de um IP travam só aquele IP; a dona entra de outra rede', async () => {
    for (let i = 1; i <= 5; i++) assert.equal((await cliente('errada', '203.0.113.7', i)).status, 401, `erro ${i}`);
    const travado = await cliente('senha-da-dona', '203.0.113.7', 6);
    assert.equal(travado.status, 429, 'o IP que errou fica travado, mesmo com a senha certa');
    assert.match(travado.json.error, /Aguarde 15 minutos/);
    const dona = await cliente('senha-da-dona', '192.0.2.10', 7);
    assert.equal(dona.status, 200, 'a dona, em outra rede, entra');
    const { rows: [c] } = await db.query('SELECT erros_senha FROM clientes WHERE telefone = $1', [TEL]);
    const guardado = JSON.stringify(c.erros_senha);
    assert.ok(!guardado.includes('203.0.113') && !guardado.includes('192.0.2'), 'o IP não fica gravado, só a marca');
    assert.equal(Object.keys(c.erros_senha.ips).length, 1, 'a trava do outro IP continua; a da dona não existe');
    assert.equal(Object.values(c.erros_senha.ips)[0].n, 5);
  });

  await t.test('B6: a trava antiga (da conta inteira, sem "ips") deixa de valer e é limpa ao acertar', async () => {
    await db.query('UPDATE clientes SET erros_senha = $2 WHERE telefone = $1', [TEL, { n: 5, ate: Date.now() + 10 * 60 * 1000 }]);
    assert.equal((await cliente('senha-da-dona', '192.0.2.11', 8)).status, 200);
    const { rows: [c] } = await db.query('SELECT erros_senha FROM clientes WHERE telefone = $1', [TEL]);
    assert.equal(c.erros_senha, null);
  });
});

/* ---------- B4 · cardápio público ---------- */
test('B4 · o cliente não recebe arquivados, cargas nem o modo da taxa; a equipe continua recebendo', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const bcrypt = require('bcryptjs');
  await db.query("DELETE FROM usuarios WHERE usuario IN ('seg_b4_admin', 'seg_b4_garcom')");
  const hash = await bcrypt.hash('senha-b4-123', 4);
  await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ('Seg B4', 'seg_b4_admin', $1, 'admin'), ('Garçom B4', 'seg_b4_garcom', $1, 'garcom')", [hash]);
  /* Garante as duas chaves no cardápio gravado (a carga do Grupo 3 Irmãos já cria; aqui fica explícito) */
  const { rows: [l] } = await db.query('SELECT cardapio FROM loja WHERE id = 1');
  const antes = l.cardapio;
  await db.query('UPDATE loja SET cardapio = $1 WHERE id = 1', [{ ...antes, arquivados: { ...(antes.arquivados || {}), produtos: [...(antes.arquivados?.produtos || []), { id: 99901, nome: 'Produto antigo B4' }] }, cargas: [...(antes.cargas || []), 'marca-b4'] }]);
  await loja.carregar();
  const sv = await subir(db);
  t.after(async () => {
    await sv.fechar();
    await db.query('UPDATE loja SET cardapio = $1 WHERE id = 1', [antes]);
    await db.query("DELETE FROM usuarios WHERE usuario IN ('seg_b4_admin', 'seg_b4_garcom')");
  });
  const cliente = await sv.chamar('GET', '/api/estado?tela=cliente');
  assert.equal(cliente.status, 200);
  assert.ok(cliente.json.cardapio.produtos.length > 0);
  assert.ok(!('arquivados' in cliente.json.cardapio), 'sem arquivados');
  assert.ok(!('cargas' in cliente.json.cardapio), 'sem cargas');
  assert.ok(!('taxaModo' in cliente.json.config.caixa), 'sem o modo da taxa');
  assert.ok(!JSON.stringify(cliente.json).includes('Produto antigo B4'));
  /* A equipe: o administrador recebe o cardápio inteiro; o garçom, a config pública com o modo da taxa (como antes) */
  const entrar = async (usuario) => cookieDe((await sv.chamar('POST', '/api/login', { corpo: { usuario, senha: 'senha-b4-123' } })).setCookie);
  const adm = await sv.chamar('GET', '/api/estado', { cookie: await entrar('seg_b4_admin') });
  assert.ok(adm.json.cardapio.arquivados && adm.json.cardapio.cargas.includes('marca-b4'));
  const garcom = await sv.chamar('GET', '/api/estado', { cookie: await entrar('seg_b4_garcom') });
  assert.ok(['lancar', 'relatorio'].includes(garcom.json.config.caixa.taxaModo));
  /* O cliente.js não usa nenhuma das três */
  const fonte = require('fs').readFileSync(require('path').join(__dirname, '..', 'public', 'cliente', 'cliente.js'), 'utf8');
  assert.doesNotMatch(fonte, /arquivados|\.cargas|taxaModo/);
});

/* ---------- B5 · logs e B1 · URL_PUBLICA ---------- */
test('B5 · celulares nos logs: só os 4 últimos números; o resto do texto fica', () => {
  const { mascararCelulares: m } = require('../src/util');
  assert.equal(m('Key (telefone)=(11987654321) already exists.'), 'Key (telefone)=(***4321) already exists.');
  assert.equal(m('para 5511987654321 e (11) 98765-4321 e +55 11 98765-4321'), 'para ***4321 e ***4321 e ***4321');
  assert.equal(m('pedido #1234, total 87,50, às 19:40, em 1765000000000'), 'pedido #1234, total 87,50, às 19:40, em 1765000000000', 'número de pedido, valor, hora e data em ms ficam');
  assert.equal(m(undefined), '');
  /* Correções da revisão (hash.cjs): só celular com DDD válido; números quaisquer de 10 ou 11 dígitos ficam */
  const ficam = ['Pedido #12345 total 1234567890', 'ts 1733456789', 'erro em 2026-12-06T10:00:00.000Z', 'valor 1.234.567,89', 'CNPJ 12.345.678/0001-90',
    'R$ 1234 5678', 'id 55119876543210', 'chave 35241212345678000190550010000012341000012345', 'pedido 1234 e 5678', 'mesa 12 3456 7890',
    'DDD que não existe 20987654321', 'sem o 9 do celular 11887654321', 'fixo 1133334444'];
  for (const s of ficam) assert.equal(m(s), s, s);
});

test('B5 · WHATSAPP_SIMULAR=1: o log não tem a senha nem o celular inteiro', () => {
  const { spawnSync } = require('child_process');
  const path = require('path');
  const script = `const w = require(${JSON.stringify(path.join(__dirname, '..', 'src', 'whatsapp.js'))});
    w.enviarTexto('11987654321', 'Seu código é *123456*. Sua senha: *Segredo99*.', { segredos: ['Segredo99'] }).then(() => process.exit(0));`;
  const r = spawnSync(process.execPath, ['-e', script], { env: { ...process.env, WHATSAPP_SIMULAR: '1' }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /\[WhatsApp simulado\] para \*\*\*4321: Seu código é \*123456\*\. Sua senha: \*••••\*\./);
  assert.doesNotMatch(r.stdout, /Segredo99|11987654321/);
  /* A conta nova manda a senha como segredo */
  const servicos = require('fs').readFileSync(path.join(__dirname, '..', 'src', 'servicos.js'), 'utf8');
  assert.match(servicos, /whatsapp\.enviarTexto\(tel, mensagem, \{ segredos: \[s\][,}]/);
  /* Correções da revisão: só a senha some; a mesma sequência em outro lugar do texto fica */
  const { textoDoLog } = require('../src/whatsapp');
  assert.equal(textoDoLog('Pedido #1234, total R$ 12,34. Sua senha: *1234*.', ['1234']), 'Pedido #1234, total R$ 12,34. Sua senha: *••••*.');
});

test('B5 e B1 · avisos ao subir em produção: WhatsApp simulado e sem URL_PUBLICA', () => {
  const { avisosDaPublicacao } = require('../src/seguranca');
  assert.deepEqual(avisosDaPublicacao({}), [], 'fora de produção, nenhum aviso');
  assert.deepEqual(avisosDaPublicacao({ NODE_ENV: 'production', URL_PUBLICA: 'https://fomito.onrender.com' }), []);
  const avisos = avisosDaPublicacao({ NODE_ENV: 'production', WHATSAPP_SIMULAR: '1' });
  assert.equal(avisos.length, 2);
  assert.match(avisos[0], /WHATSAPP_SIMULAR=1 em produção/);
  assert.match(avisos[1], /URL_PUBLICA não definida/);
  /* Correções da revisão: URL_PUBLICA sem https:// é inválida, avisa e não é usada */
  const invalida = avisosDaPublicacao({ NODE_ENV: 'production', URL_PUBLICA: 'fomito.onrender.com' });
  assert.equal(invalida.length, 1);
  assert.match(invalida[0], /URL_PUBLICA inválida/);
  const { urlPublica } = require('../src/seguranca');
  assert.equal(urlPublica({ URL_PUBLICA: 'fomito.onrender.com' }), '');
  assert.equal(urlPublica({ URL_PUBLICA: 'ftp://fomito.onrender.com' }), '');
  assert.equal(urlPublica({ URL_PUBLICA: ' https://fomito.onrender.com/ ' }), 'https://fomito.onrender.com');
  const server = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'server.js'), 'utf8');
  assert.match(server, /for \(const aviso of seguranca\.avisosDaPublicacao\(\)\) console\.warn\(aviso\);/);
});

test('B1 · com URL_PUBLICA, os links do WhatsApp não usam o Host da requisição', () => {
  const { origemPublica } = require('../src/seguranca');
  const avaliacoes = require('../src/avaliacoes');
  const req = { protocol: 'https', get: (h) => (h === 'host' ? 'golpe.example' : undefined) };
  const antes = process.env.URL_PUBLICA;
  try {
    delete process.env.URL_PUBLICA;
    assert.equal(origemPublica(req), 'https://golpe.example', 'sem URL_PUBLICA: o comportamento de antes (e o aviso no log)');
    process.env.URL_PUBLICA = 'https://fomito.exemplo.com.br/';
    assert.equal(origemPublica(req), 'https://fomito.exemplo.com.br');
    avaliacoes.lembrarOrigem(req); // um GET anônimo com o Host trocado
    assert.equal(avaliacoes.link(12), 'https://fomito.exemplo.com.br/?avaliar=12');
    assert.equal(avaliacoes.linkComanda(3), 'https://fomito.exemplo.com.br/?avaliar=m3');
  } finally {
    if (antes === undefined) delete process.env.URL_PUBLICA; else process.env.URL_PUBLICA = antes;
  }
  const rotas = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'rotas.js'), 'utf8');
  assert.match(rotas, /criarClientePelaLoja\(req\.body \|\| \{\}, \{ link: `\$\{require\('\.\/seguranca'\)\.origemPublica\(req\)\}\/` \}\)/);
});
