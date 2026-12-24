/* Vários sistemas no mesmo Controle: ganhos, investimentos e a ligação com outro sistema (aqui, um SocietyClub de mentira). */
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const http = require('node:http');

process.env.DATABASE_URL = process.env.DATABASE_URL_TESTE || 'postgres://postgres:postgres@localhost:5432/controle_teste';
process.env.JWT_SECRET = 'segredo-de-teste';
process.env.ACESSOS = 'Miguel:senha123;Lucas:senha456';

const CHAVE = 'chave-de-teste-com-mais-de-trinta-e-dois';
const db = require('../src/banco');
const regras = require('../src/regras');
const { ligar } = require('../src/servidor');
let srv, B, cookie = '';
const req = async (caminho, corpo, metodo) => {
  const r = await fetch(B + '/api' + caminho, { method: metodo || (corpo ? 'POST' : 'GET'), headers: { Cookie: cookie, ...(corpo ? { 'Content-Type': 'application/json' } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined });
  const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
  return { status: r.status, json: await r.json().catch(() => null) };
};
const tudo = async () => (await req('/tudo')).json;
const sistema = async (codigo) => (await tudo()).sistemas.find((s) => s.codigo === codigo);
const cliente = async (id) => (await tudo()).restaurantes.find((r) => r.id === id);

/* O outro sistema: guarda os clubes, anota os pedidos e falha quando o teste pede */
const la = { clubes: [], pedidos: [], falha: null, seq: 0 };
const outro = http.createServer(async (rq, rs) => {
  let t = ''; for await (const p of rq) t += p;
  const corpo = t ? JSON.parse(t) : null, resp = (s, j) => { rs.writeHead(s, { 'Content-Type': 'application/json' }); rs.end(JSON.stringify(j)); };
  la.pedidos.push({ metodo: rq.method, url: rq.url, corpo });
  if (la.falha === 'cai') return rq.socket.destroy();
  if (la.falha === '500') return resp(500, { erro: 'detalhe interno' });
  if (la.falha === 'html') { rs.writeHead(200); return rs.end('<h1>manutenção</h1>'); }
  if (la.falha === 'desvia') { rs.writeHead(302, { Location: 'https://outro.example/' }); return rs.end(); }
  if (rq.headers.authorization !== 'Bearer ' + CHAVE) return resp(401, { erro: 'Chave inválida.' });
  const m = /^\/clientes(?:\/(\d+)\/([a-z-]+))?$/.exec(rq.url), c = m?.[1] && la.clubes.find((x) => x.id === +m[1]);
  if (rq.url === '/clientes' && rq.method === 'GET') return resp(200, { clientes: la.clubes });
  if (rq.url === '/clientes') {
    const ja = la.clubes.find((x) => x.referencia === corpo.referencia); if (ja) return resp(200, { cliente: ja, primeiro_acesso: null });
    if (la.clubes.some((x) => x.link.endsWith('/' + corpo.endereco))) return resp(409, { erro: 'Já existe um clube com este endereço.', campo: 'endereco' });
    const novo = { id: ++la.seq, referencia: corpo.referencia, nome: corpo.nome, cidade: corpo.cidade, situacao: 'ativo', link: 'https://clube.example/socio/' + corpo.endereco, numeros: [{ nome: 'Títulos', valor: 0 }] };
    la.clubes.push(novo);
    if (la.falha === 'cria e cai') return rq.socket.destroy();
    return resp(201, { cliente: novo, primeiro_acesso: { link: 'https://clube.example/gestao/', usuario: corpo.admin_email, senha: 'PROV-1234' } });
  }
  if (!c) return resp(404, { erro: 'Clube não encontrado.' });
  if (m[2] === 'referencia') c.referencia = corpo.referencia;
  if (m[2] === 'suspender') c.situacao = 'suspenso';
  if (m[2] === 'reativar') c.situacao = 'ativo';
  if (m[2] === 'nova-senha') return resp(200, { primeiro_acesso: { link: 'https://clube.example/gestao/', usuario: 'a@a.example', senha: 'NOVA-5678' } });
  resp(200, { cliente: c });
});

before(async () => {
  await db.query('DROP TABLE IF EXISTS ganhos, sistemas, gasto_pagamentos, gastos, divisoes, lembretes, recusas, faturas, restaurantes, regras, usuarios CASCADE');
  await new Promise((ok) => outro.listen(0, '127.0.0.1', ok));
  process.env.SOCIETYCLUB_URL = `http://127.0.0.1:${outro.address().port}`; process.env.SOCIETYCLUB_CHAVE = CHAVE;
  srv = await ligar(0); B = 'http://localhost:' + srv.address().port;
  await req('/entrar', { nome: 'Miguel', senha: 'senha123' });
});
after(async () => { srv.close(); outro.close(); outro.closeAllConnections(); await db.pool.end(); delete process.env.SOCIETYCLUB_URL; delete process.env.SOCIETYCLUB_CHAVE; });

const CLUBE = (s, mais = {}) => ({ nome: 'Clube Lagoa', cidade: 'Barretos', responsavel: 'Marina', valor: 390, inicio: '2026-01', sistema_id: s.id, no_sistema: { endereco: 'lagoa', cor: '#0B6E8F', admin_email: 'marina@lagoa.example' }, ...mais });

test('Fomito e SocietyClub já vêm prontos; só o SocietyClub aparece como ligado e a chave nunca vai para a tela', async () => {
  const d = await tudo();
  assert.deepEqual(d.sistemas.map((s) => [s.codigo, s.ligado]), [['fomito', false], ['societyclub', true]]);
  assert.ok(!JSON.stringify(d).includes(CHAVE));
});

test('restaurante cadastrado sem dizer o sistema é do Fomito e continua com a fatura FOM', async () => {
  const j = (await req('/restaurantes', { nome: 'Lanchonete', valor: 149.9, inicio: '2026-01' })).json, d = await tudo();
  assert.equal((await cliente(j.id)).sistema_id, d.sistemas[0].id);
  assert.match(j.chave, /^fmt_/); assert.equal(j.primeiro_acesso ?? null, null);
  /* o caminho novo e o antigo respondem igual */
  const pega = async (p) => (await fetch(B + p, { headers: { Authorization: 'Bearer ' + j.chave } })).json();
  const velho = await pega('/api/restaurante/mensalidade');
  assert.match(velho.faturas.at(-1).numero, /^FOM-2026-01$/); assert.deepEqual(await pega('/api/cliente/mensalidade'), velho);
});

let idClube;
test('clube novo: cria lá, liga os dois e devolve a senha uma vez só, sem guardar', async () => {
  const s = await sistema('societyclub'), r = await req('/restaurantes', CLUBE(s));
  assert.ok([200, 201].includes(r.status)); idClube = r.json.id;
  assert.deepEqual(r.json.primeiro_acesso, { link: 'https://clube.example/gestao/', usuario: 'marina@lagoa.example', senha: 'PROV-1234' });
  const pedido = la.pedidos.find((p) => p.metodo === 'POST');
  assert.deepEqual(pedido.corpo, { referencia: String(idClube), nome: 'Clube Lagoa', cidade: 'Barretos', endereco: 'lagoa', cor: '#0B6E8F', admin_nome: 'Marina', admin_email: 'marina@lagoa.example' });
  assert.equal((await cliente(idClube)).externo_id, String(la.clubes[0].id));
  /* a senha não está em nenhuma tabela */
  const { rows } = await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public'");
  for (const { table_name: t } of rows) assert.ok(!JSON.stringify((await db.query(`SELECT * FROM "${t}"`)).rows).includes('PROV-1234'), t);
});

test('o SocietyClub recusou: nada fica cadastrado pela metade, e o campo errado vem apontado', async () => {
  const s = await sistema('societyclub'), antes = (await tudo()).restaurantes.length;
  const r = await req('/restaurantes', CLUBE(s, { nome: 'Outro' }));
  assert.equal(r.status, 409); assert.equal(r.json.campo, 'endereco'); assert.match(r.json.erro, /endereço/);
  assert.equal((await tudo()).restaurantes.length, antes);
});

test('a resposta se perdeu depois de criar: o cliente fica no Controle e "Criar" de novo encontra o mesmo clube', async () => {
  const s = await sistema('societyclub'), n = la.clubes.length;
  la.falha = 'cria e cai';
  const r = await req('/restaurantes', CLUBE(s, { nome: 'Clube Perdido', no_sistema: { endereco: 'perdido', cor: '#0B6E8F', admin_email: 'p@p.example' } }));
  la.falha = null;
  assert.ok(r.json.id && r.json.aviso); assert.equal(la.clubes.length, n + 1); assert.equal((await cliente(r.json.id)).externo_id, null);
  const x = await req(`/restaurantes/${r.json.id}/no-sistema/criar`, { endereco: 'perdido', cor: '#0B6E8F', admin_email: 'p@p.example' });
  assert.equal(x.status, 200); assert.equal(la.clubes.length, n + 1); assert.equal((await cliente(r.json.id)).externo_id, String(la.clubes.at(-1).id));
});

test('suspender, liberar e senha nova; quem suspendeu e o motivo ficam só no Controle', async () => {
  assert.equal((await req(`/restaurantes/${idClube}/no-sistema/suspender`, { motivo: 'Mensalidade atrasada' })).status, 200);
  assert.equal(la.clubes[0].situacao, 'suspenso');
  let c = await cliente(idClube); assert.equal(c.suspenso_por, 'Miguel'); assert.equal(c.suspenso_motivo, 'Mensalidade atrasada');
  assert.ok(!JSON.stringify(la.pedidos).includes('Mensalidade atrasada'));
  assert.equal((await req(`/restaurantes/${idClube}/no-sistema/reativar`, {})).status, 200);
  c = await cliente(idClube); assert.equal(c.suspenso_em, null); assert.equal(la.clubes[0].situacao, 'ativo');
  assert.equal((await req(`/restaurantes/${idClube}/no-sistema/nova-senha`, {})).json.primeiro_acesso.senha, 'NOVA-5678');
});

test('clube que já existia: traz sem mexer nele, e não deixa trazer duas vezes', async () => {
  const s = await sistema('societyclub'), id = ++la.seq;
  la.clubes.push({ id, referencia: null, nome: 'TesteClub', cidade: 'Olímpia', situacao: 'ativo', link: 'https://clube.example/socio/testeclub', numeros: [] });
  const lista = (await req(`/sistemas/${s.id}/clientes`)).json.clientes.find((x) => x.nome === 'TesteClub');
  assert.equal(lista.referencia, null);
  const corpo = { nome: 'TesteClub', valor: 100, inicio: '2026-12', sistema_id: s.id, externo_id: lista.id };
  const r = await req('/restaurantes', corpo);
  assert.equal(r.json.primeiro_acesso ?? null, null); assert.equal(la.clubes.at(-1).referencia, String(r.json.id)); assert.equal((await cliente(r.json.id)).externo_id, String(id));
  assert.ok((await req('/restaurantes', corpo)).status >= 400);
});

test('SocietyClub fora do ar: o Controle abre, avisa em português e ninguém é deslogado', async () => {
  const s = await sistema('societyclub');
  for (const falha of ['cai', '500', 'html', 'desvia']) {
    la.falha = falha;
    const r = await req(`/sistemas/${s.id}/clientes`);
    assert.ok(r.status >= 500, falha); assert.match(r.json.erro, /SocietyClub/); assert.ok(!r.json.erro.includes('interno'));
    assert.equal((await req('/tudo')).status, 200);
    /* suspender que não aconteceu lá não fica marcado aqui */
    assert.ok((await req(`/restaurantes/${idClube}/no-sistema/suspender`, { motivo: 'x' })).status >= 500);
    assert.equal((await cliente(idClube)).suspenso_em, null);
  }
  la.falha = null; process.env.SOCIETYCLUB_CHAVE = 'errada';
  assert.equal((await req(`/sistemas/${s.id}/clientes`)).status, 502); assert.equal((await req('/eu')).status, 200);
  process.env.SOCIETYCLUB_CHAVE = CHAVE;
});

test('sistema novo: sigla própria na fatura, nome repetido recusado', async () => {
  const s = (await req('/sistemas', { nome: 'Agenda', cliente_um: 'salão', cliente_varios: 'salões' })).json;
  assert.ok((await req('/sistemas', { nome: 'agenda', cliente_um: 'x', cliente_varios: 'y' })).status >= 400);
  const j = (await req('/restaurantes', { nome: 'Salão da Bia', valor: 99, inicio: '2026-12', sistema_id: s.id })).json;
  const f = (await tudo()).sistemas.find((x) => x.id === s.id);
  assert.equal(f.prefixo, 'AGE'); assert.equal((await cliente(j.id)).faturas.length > 0, true);
  assert.equal((await req('/sistemas/' + s.id, { nome: 'Agenda Fácil', cliente_um: 'salão', cliente_varios: 'salões', valor_padrao: 99, texto_lembrete: 'Oi {responsavel}' }, 'PUT')).status, 200);
  assert.equal((await tudo()).sistemas.find((x) => x.id === s.id).nome, 'Agenda Fácil');
});

test('ganhos e investimentos entram na conta do mês e do sistema certo; a sobra é uma só para a neorq', async () => {
  const h = regras.hoje(), s = await sistema('societyclub'), mes = async () => (await tudo()).dinheiro.meses.at(-1), doSis = (m, id) => m.sistemas.find((x) => x.sistema_id === id) || { entrou: 0, manter: 0, investido: 0, resultado: 0 };
  const a = await mes(), cent = (x, y) => Math.round((x - y) * 100);
  const g = (await req('/ganhos', { data: h, descricao: 'Implantação', valor: 600, sistema_id: s.id, restaurante_id: idClube })).json;
  await req('/gastos', { tipo: 'certo', nome: 'Panfletos', valor: 160, repete: 'uma_vez', inicio: h, pago_por: 'Lucas', investimento: true });
  await req('/gastos', { tipo: 'certo', nome: 'Servidor', valor: 50, repete: 'uma_vez', inicio: h, pago_por: 'Miguel', sistema_id: s.id });
  let b = await mes();
  assert.equal(cent(b.entrou, a.entrou), 60000); assert.equal(cent(b.investido, a.investido), 16000); assert.equal(cent(b.manter, a.manter), 5000); assert.equal(cent(b.sobra, a.sobra), 39000);
  assert.equal(cent(doSis(b, s.id).resultado, doSis(a, s.id).resultado), 55000);
  assert.equal(cent(b.sistemas.reduce((t, x) => t + x.resultado, 0), b.sobra), 0);
  for (const ruim of [{ valor: 0 }, { valor: 'x' }, { descricao: '' }, { data: '2026-13-40' }, { sistema_id: 9999 }]) assert.equal((await req('/ganhos', { data: h, descricao: 'x', valor: 1, ...ruim })).status, 400, JSON.stringify(ruim));
  assert.equal((await req(`/ganhos/${g.id}`, { data: h, descricao: 'Implantação', valor: 500, sistema_id: s.id }, 'PUT')).status, 200);
  b = await mes(); assert.equal(cent(b.entrou, a.entrou), 50000);
  assert.equal((await req(`/ganhos/${g.id}/excluir`, {})).status, 200);
  b = await mes(); assert.equal(cent(b.entrou, a.entrou), 0);
});

test('sem login, nada da parte nova abre', async () => {
  const c = cookie; cookie = '';
  for (const [u, corpo] of [['/sistemas/1/clientes'], ['/sistemas', { nome: 'x' }], ['/ganhos', { valor: 1 }], [`/restaurantes/${idClube}/no-sistema/suspender`, { motivo: 'x' }], [`/restaurantes/${idClube}/no-sistema/nova-senha`, {}]]) assert.equal((await req(u, corpo)).status, 401, u);
  cookie = c;
});
