/* Testes do controle: rodam num Postgres de teste (DATABASE_URL_TESTE), nunca no Neon.
   npm test (dentro da pasta controle) */
const { test, before, after } = require('node:test');
const assert = require('node:assert');

process.env.DATABASE_URL = process.env.DATABASE_URL_TESTE || 'postgres://postgres:postgres@localhost:5432/controle_teste';
process.env.JWT_SECRET = 'segredo-de-teste';
process.env.ACESSOS = 'Miguel:senha123;Lucas:senha456';

const db = require('../src/banco');
const { ligar } = require('../src/servidor');
let srv, B, cookie = '';
/* Começo de um PNG de verdade (o controle confere os primeiros bytes) */
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('imagem')]).toString('base64');

async function req(caminho, { corpo, metodo, chave, semCookie } = {}) {
  const h = {};
  if (corpo) h['Content-Type'] = 'application/json';
  if (chave) h.Authorization = 'Bearer ' + chave;
  if (cookie && !semCookie) h.Cookie = cookie;
  const r = await fetch(B + caminho, { method: metodo || (corpo ? 'POST' : 'GET'), headers: h, body: corpo ? JSON.stringify(corpo) : undefined });
  const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
  const tipo = r.headers.get('content-type') || '';
  return { status: r.status, json: tipo.includes('json') ? await r.json() : null };
}

before(async () => {
  await db.query('DROP TABLE IF EXISTS ganhos, sistemas, gasto_pagamentos, gastos, divisoes, lembretes, recusas, faturas, restaurantes, regras, usuarios CASCADE');
  srv = await ligar(0);
  B = 'http://localhost:' + srv.address().port;
});
after(async () => { srv.close(); await db.pool.end(); });

test('login: senha errada recusa, certa entra', async () => {
  assert.equal((await req('/api/tudo')).status, 401);
  assert.equal((await req('/api/entrar', { corpo: { nome: 'Miguel', senha: 'errada' } })).status, 401);
  assert.equal((await req('/api/entrar', { corpo: { nome: 'miguel', senha: 'senha123' } })).status, 200);
  assert.equal((await req('/api/eu')).json.nome, 'Miguel');
});

test('restaurante com chave: vê só as próprias faturas, envia comprovante, nós confirmamos ou recusamos', async () => {
  const a = (await req('/api/restaurantes', { corpo: { nome: 'A', valor: 149.9, inicio: '2026-01' } })).json;
  const b = (await req('/api/restaurantes', { corpo: { nome: 'B', valor: 99, inicio: '2026-01' } })).json;
  assert.match(a.chave, /^fmt_[0-9a-f]{48}$/);

  assert.equal((await req('/api/restaurante/mensalidade', { chave: 'fmt_errada', semCookie: true })).status, 401);
  const ma = (await req('/api/restaurante/mensalidade', { chave: a.chave, semCookie: true })).json;
  assert.equal(ma.restaurante.nome, 'A');
  assert.ok(ma.faturas.length >= 1);
  assert.equal(ma.faturas[ma.faturas.length - 1].numero, 'FOM-2026-01');
  assert.equal(ma.faturas[ma.faturas.length - 1].situacao, 'vencida');
  const fa = ma.faturas[ma.faturas.length - 1];
  const fb = (await req('/api/restaurante/mensalidade', { chave: b.chave, semCookie: true })).json.faturas[0];

  const comp = { nome: 'pix.png', tipo: 'image/png', arquivo_base64: PNG, data_pagamento: '2026-01-04' };
  /* B não mexe na fatura de A */
  assert.equal((await req(`/api/restaurante/faturas/${fa.id}/comprovante`, { corpo: comp, chave: b.chave, semCookie: true })).status, 404);
  assert.equal((await req(`/api/restaurante/faturas/${fa.id}/comprovante`, { corpo: { ...comp, tipo: 'text/html' }, chave: a.chave, semCookie: true })).status, 400);
  const env = await req(`/api/restaurante/faturas/${fa.id}/comprovante`, { corpo: comp, chave: a.chave, semCookie: true });
  assert.equal(env.json.situacao, 'em_analise');
  assert.equal((await req(`/api/restaurante/faturas/${fa.id}/comprovante`, { corpo: comp, chave: a.chave, semCookie: true })).status, 409);
  assert.equal((await req(`/api/restaurante/faturas/${fb.id}/comprovante`, { chave: a.chave, semCookie: true })).status, 404);

  /* recusa: volta com o motivo */
  assert.equal((await req(`/api/faturas/${fa.id}/recusar`, { corpo: { motivo: 'Ilegível' } })).status, 200);
  let f = (await req('/api/restaurante/mensalidade', { chave: a.chave, semCookie: true })).json.faturas.find((x) => x.id === fa.id);
  assert.equal(f.situacao, 'vencida');
  assert.equal(f.recusa_motivo, 'Ilegível');

  /* manda de novo e nós confirmamos */
  await req(`/api/restaurante/faturas/${fa.id}/comprovante`, { corpo: comp, chave: a.chave, semCookie: true });
  assert.equal((await req(`/api/faturas/${fa.id}/confirmar`, { corpo: {} })).status, 200);
  f = (await req('/api/restaurante/mensalidade', { chave: a.chave, semCookie: true })).json.faturas.find((x) => x.id === fa.id);
  assert.equal(f.situacao, 'paga');
  assert.equal(f.recusa_motivo, null);

  /* chave nova: a antiga para de funcionar */
  const nova = (await req(`/api/restaurantes/${a.id}/chave`, { corpo: {} })).json.chave;
  assert.equal((await req('/api/restaurante/mensalidade', { chave: a.chave, semCookie: true })).status, 401);
  assert.equal((await req('/api/restaurante/mensalidade', { chave: nova, semCookie: true })).status, 200);
});

test('gravação sem JSON é recusada (proteção contra outro site)', async () => {
  const r = await fetch(B + '/api/regras', { method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'dia_vencimento=1' });
  assert.equal(r.status, 403);
});

test('não liga num banco de restaurante (tem a tabela pedidos)', async () => {
  await db.query('CREATE TABLE pedidos (id int)');
  try { await assert.rejects(db.prepararBanco(), /banco de um restaurante/); }
  finally { await db.query('DROP TABLE pedidos'); }
});

test('promoção: primeiros meses com outro valor; editar muda só as faturas em aberto', async () => {
  const p = (await req('/api/restaurantes', { corpo: { nome: 'Promo', valor: 200, inicio: '2026-01', promo_valor: 100, promo_meses: 3 } })).json;
  const m = (await req('/api/restaurante/mensalidade', { chave: p.chave, semCookie: true })).json;
  const val = (ref) => m.faturas.find((f) => f.referencia === ref).valor;
  assert.equal(val('2026-01'), 100); assert.equal(val('2026-03'), 100); assert.equal(val('2026-04'), 200);
  /* paga janeiro e depois muda a promoção para 2 meses de 50 */
  const jan = m.faturas.find((f) => f.referencia === '2026-01');
  await req(`/api/restaurante/faturas/${jan.id}/comprovante`, { corpo: { nome: 'a.png', tipo: 'image/png', arquivo_base64: PNG }, chave: p.chave, semCookie: true });
  await req(`/api/faturas/${jan.id}/confirmar`, { corpo: {} });
  assert.equal((await req(`/api/restaurantes/${p.id}`, { corpo: { nome: 'Promo', valor: 200, inicio: '2026-01', promo_valor: 50, promo_meses: 2 }, metodo: 'PUT' })).status, 200);
  const m2 = (await req('/api/restaurante/mensalidade', { chave: p.chave, semCookie: true })).json;
  const v2 = (ref) => m2.faturas.find((f) => f.referencia === ref).valor;
  assert.equal(v2('2026-01'), 100); // paga: fica como estava
  assert.equal(v2('2026-02'), 50); assert.equal(v2('2026-03'), 200);
  /* sem promoção */
  await req(`/api/restaurantes/${p.id}`, { corpo: { nome: 'Promo', valor: 200, inicio: '2026-01', promo_valor: null, promo_meses: 3 }, metodo: 'PUT' });
  const m3 = (await req('/api/restaurante/mensalidade', { chave: p.chave, semCookie: true })).json;
  assert.equal(m3.faturas.find((f) => f.referencia === '2026-02').valor, 200);
  assert.equal(m3.plano.promocao, null);
});

test('fatura lançada à mão: não duplica o mês, a automática respeita, editar e cancelar', async () => {
  const p = (await req('/api/restaurantes', { corpo: { nome: 'Manual', valor: 150, inicio: '2026-01' } })).json;
  /* mês distante no futuro, que a automática ainda não criou */
  const n1 = await req(`/api/restaurantes/${p.id}/faturas`, { corpo: { referencia: '2030-06', valor: 90, vencimento: '2030-06-10', nota: 'Combinado' } });
  assert.equal(n1.status, 200);
  const dup = await req(`/api/restaurantes/${p.id}/faturas`, { corpo: { referencia: '2030-06', valor: 90 } });
  assert.equal(dup.status, 409);
  assert.match(dup.json.erro, /Já existe a fatura de Junho\/2030/);
  /* mês que a automática já criou também recusa */
  assert.equal((await req(`/api/restaurantes/${p.id}/faturas`, { corpo: { referencia: '2026-01', valor: 90 } })).status, 409);
  /* editar e cancelar */
  assert.equal((await req(`/api/faturas/${n1.json.id}`, { corpo: { valor: 80, vencimento: '2030-06-12' }, metodo: 'PUT' })).status, 200);
  const jan = (await req('/api/tudo')).json.restaurantes.find((x) => x.id === p.id).faturas.find((f) => f.referencia === '2026-01');
  assert.equal((await req(`/api/faturas/${jan.id}/cancelar`, { corpo: { motivo: 'Mês de teste grátis' } })).status, 200);
  const m = (await req('/api/restaurante/mensalidade', { chave: p.chave, semCookie: true })).json;
  assert.ok(!m.faturas.some((f) => f.referencia === '2026-01'), 'cancelada não aparece para o restaurante');
  const t = (await req('/api/tudo')).json.restaurantes.find((x) => x.id === p.id).faturas;
  assert.equal(t.filter((f) => f.referencia === '2026-01').length, 1, 'a automática não recria a cancelada');
  assert.equal(t.find((f) => f.referencia === '2026-01').situacao, 'cancelada');
  /* relançar o mês cancelado reaproveita */
  assert.equal((await req(`/api/restaurantes/${p.id}/faturas`, { corpo: { referencia: '2026-01', valor: 50 } })).status, 200);
  /* editar o restaurante não mexe no valor da lançada à mão */
  await req(`/api/restaurantes/${p.id}`, { corpo: { nome: 'Manual', valor: 300, inicio: '2026-01' }, metodo: 'PUT' });
  const t2 = (await req('/api/tudo')).json.restaurantes.find((x) => x.id === p.id).faturas;
  assert.equal(t2.find((f) => f.referencia === '2026-01').valor, 50);
  assert.equal(t2.find((f) => f.referencia === '2030-06').valor, 80);
  assert.equal(t2.find((f) => f.referencia === '2026-02').valor, 300);
});

test('cancelar restaurante: para de gerar faturas, pagas ficam, vencidas continuam; reativar volta do mês escolhido', async () => {
  const p = (await req('/api/restaurantes', { corpo: { nome: 'Cancelado', valor: 100, inicio: '2026-06' } })).json;
  const faturas = async () => (await req('/api/tudo')).json.restaurantes.find((x) => x.id === p.id);
  let r = await faturas();
  const paga = r.faturas.find((f) => f.referencia === '2026-06');
  await db.query(`UPDATE faturas SET estado='paga', confirmado_em=now(), confirmado_por='Teste', data_pagamento='2026-06-05' WHERE id=$1`, [paga.id]);
  const futura = r.faturas.find((f) => f.situacao === 'em_aberto');
  assert.ok(futura, 'tem uma fatura que ainda não venceu');
  assert.equal((await req(`/api/restaurantes/${p.id}/cancelar`, { corpo: {} })).status, 400, 'sem motivo recusa');
  const c = await req(`/api/restaurantes/${p.id}/cancelar`, { corpo: { motivo: 'Fechou a loja' } });
  assert.equal(c.status, 200);
  assert.equal((await req(`/api/restaurantes/${p.id}/cancelar`, { corpo: { motivo: 'de novo' } })).status, 409);
  r = await faturas();
  assert.equal(r.ativo, false);
  assert.equal(r.cancelado_motivo, 'Fechou a loja');
  assert.equal(r.faturas.find((f) => f.id === paga.id).situacao, 'paga', 'a paga continua');
  assert.equal(r.faturas.find((f) => f.id === futura.id).situacao, 'cancelada', 'a que não venceu é cancelada junto');
  assert.ok(r.faturas.some((f) => f.situacao === 'vencida'), 'as vencidas continuam a cobrar');
  const antes = r.faturas.length;
  /* editar os dados não reativa */
  await req(`/api/restaurantes/${p.id}`, { corpo: { nome: 'Cancelado', valor: 100, inicio: '2026-06' }, metodo: 'PUT' });
  r = await faturas();
  assert.equal(r.ativo, false);
  assert.equal(r.faturas.length, antes, 'não gera faturas novas');
  /* reativar a partir do mês da fatura cancelada: ela volta a valer */
  assert.equal((await req(`/api/restaurantes/${p.id}/reativar`, { corpo: { desde: futura.referencia } })).status, 200);
  r = await faturas();
  assert.equal(r.ativo, true);
  assert.equal(r.faturas.find((f) => f.id === futura.id).situacao, 'em_aberto');
  /* cancelar de novo, agora perdoando as vencidas; reativar bem depois não cria os meses parados */
  await req(`/api/restaurantes/${p.id}/cancelar`, { corpo: { motivo: 'Pausa', cancelar_vencidas: true } });
  r = await faturas();
  assert.ok(!r.faturas.some((f) => f.situacao === 'vencida' || f.situacao === 'em_aberto'));
  assert.equal((await req(`/api/restaurantes/${p.id}/reativar`, { corpo: { desde: '2031-01' } })).status, 200);
  r = await faturas();
  assert.equal(r.faturas.find((f) => f.id === futura.id).situacao, 'cancelada', 'mês antes do escolhido fica cancelado');
  assert.ok(!r.faturas.some((f) => f.situacao === 'em_aberto' || f.situacao === 'vencida'), 'nada de faturas dos meses parados');
});

/* ---------- Varredura de 17/12: formas de burlar ---------- */
test('varredura: login em rajada não passa da trava (contadas antes de conferir a senha)', async () => {
  const rs = await Promise.all(Array.from({ length: 30 }, () => req('/api/entrar', { corpo: { nome: 'Lucas', senha: 'chute' }, semCookie: true })));
  const conferidas = rs.filter((x) => x.status === 401).length;
  assert.ok(conferidas <= 5, `conferiu ${conferidas} senhas`);
  assert.ok(rs.some((x) => x.status === 429));
  /* travado: nem a senha certa entra até passar o tempo */
  assert.equal((await req('/api/entrar', { corpo: { nome: 'Lucas', senha: 'senha456' }, semCookie: true })).status, 429);
});

test('varredura: comprovante falso (não é foto/PDF) e data no futuro são recusados; abre isolado no controle', async () => {
  await req('/api/entrar', { corpo: { nome: 'Miguel', senha: 'senha123' } });
  const k = (await req('/api/restaurantes', { corpo: { nome: 'Burla', valor: 50, inicio: '2026-03' } })).json;
  const f = (await req('/api/restaurante/mensalidade', { chave: k.chave, semCookie: true })).json.faturas.at(-1);
  const html = Buffer.from('<html><script>alert(1)</script></html>').toString('base64');
  const env = (corpo) => req(`/api/restaurante/faturas/${f.id}/comprovante`, { corpo, chave: k.chave, semCookie: true });
  assert.equal((await env({ nome: 'x.png', tipo: 'image/png', arquivo_base64: html })).status, 400);
  assert.equal((await env({ nome: 'x.png', tipo: 'image/png', arquivo_base64: PNG, data_pagamento: '2099-12-31' })).status, 400);
  assert.equal((await env({ nome: 'x.png', tipo: 'image/png', arquivo_base64: PNG, data_pagamento: '2026-03-03' })).status, 200);
  const r = await fetch(B + `/api/faturas/${f.id}/comprovante`, { headers: { Cookie: cookie } });
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-security-policy'), /sandbox/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
});

test('varredura: valores absurdos e datas inválidas respondem com mensagem (não quebram)', async () => {
  const k = (await req('/api/restaurantes', { corpo: { nome: 'Valores', valor: 50, inicio: '2026-03' } })).json;
  assert.equal((await req('/api/restaurantes', { corpo: { nome: 'X', valor: 1e20, inicio: '2026-03' } })).status, 400);
  assert.equal((await req('/api/restaurantes', { corpo: { nome: 'X', valor: 'Infinity', inicio: '2026-03' } })).status, 400);
  assert.equal((await req(`/api/restaurantes/${k.id}/faturas`, { corpo: { referencia: '2027-06', valor: 1e15 } })).status, 400);
  assert.equal((await req(`/api/restaurantes/${k.id}/faturas`, { corpo: { referencia: '2027-06', valor: 10, vencimento: '2027-02-30' } })).status, 400);
  const f = (await req(`/api/restaurantes/${k.id}/faturas`, { corpo: { referencia: '2027-06', valor: 10 } })).json;
  assert.equal((await req(`/api/faturas/${f.id}`, { metodo: 'PUT', corpo: { valor: 10, vencimento: '2026-13-45' } })).status, 400);
});

test('varredura: trocar o Pix pede a senha; o resto das regras não', async () => {
  const rg = (await req('/api/tudo')).json.regras;
  const base = { dia_vencimento: rg.dia_vencimento, dias_fatura: rg.dias_fatura, dias_aviso: rg.dias_aviso, lembrete_depois: rg.lembrete_depois,
    lembrete_cada: rg.lembrete_cada, lembrete_max: rg.lembrete_max, valor_padrao: rg.valor_padrao, pix_tipo: rg.pix_tipo, pix_chave: rg.pix_chave, pix_nome: rg.pix_nome, texto_lembrete: '' };
  assert.equal((await req('/api/regras', { metodo: 'PUT', corpo: { ...base, dias_aviso: 7 } })).status, 200);
  const sem = await req('/api/regras', { metodo: 'PUT', corpo: { ...base, pix_chave: '(11) 90000-0000' } });
  assert.equal(sem.status, 400); assert.equal(sem.json.pede_senha, true);
  assert.equal((await req('/api/regras', { metodo: 'PUT', corpo: { ...base, pix_chave: '(11) 90000-0000', senha: 'errada' } })).status, 400);
  assert.equal((await req('/api/tudo')).json.regras.pix_chave, rg.pix_chave);
  assert.equal((await req('/api/regras', { metodo: 'PUT', corpo: { ...base, pix_chave: '(17) 91111-1111', senha: 'senha123' } })).status, 200);
  assert.equal((await req('/api/tudo')).json.regras.pix_chave, '(17) 91111-1111');
});

test('varredura: trocar a senha derruba as outras sessões; a da tela continua', async () => {
  const antiga = cookie;
  await req('/api/entrar', { corpo: { nome: 'Miguel', senha: 'senha123' } });
  const outra = cookie;
  assert.equal((await req('/api/minha-senha', { corpo: { atual: 'senha123', nova: 'senha789' } })).status, 200);
  assert.equal((await req('/api/eu')).status, 200); // esta tela recebeu a sessão nova
  assert.equal((await req('/api/eu', { semCookie: true, chave: undefined, corpo: undefined }) ).status, 401);
  const h = (c) => fetch(B + '/api/eu', { headers: { Cookie: c } }).then((r) => r.status);
  assert.equal(await h(antiga), 401);
  assert.equal(await h(outra === cookie ? 'x=1' : outra), 401);
});

test('dia do vencimento próprio do restaurante: as faturas que já existem ficam; as novas vêm com o dia novo, 20 dias antes', async () => {
  assert.equal((await req('/api/eu')).status, 200); // continua entrado com a sessão nova do teste anterior
  const regras = require('../src/regras');
  const h = regras.hoje(), mes = h.slice(0, 7);
  assert.equal((await req('/api/restaurantes', { corpo: { nome: 'Dia', valor: 80, inicio: mes, dia_vencimento: 29 } })).status, 400);
  assert.equal((await req('/api/restaurantes', { corpo: { nome: 'Dia', valor: 80, inicio: mes, dia_vencimento: 0 } })).status, 400);
  const k = (await req('/api/restaurantes', { corpo: { nome: 'Dia Próprio', valor: 80, inicio: mes, dia_vencimento: 28 } })).json;
  const m1 = (await req('/api/restaurante/mensalidade', { chave: k.chave, semCookie: true })).json;
  assert.equal(m1.plano.dia_vencimento, 28);
  assert.ok(m1.faturas.length >= 1);
  for (const f of m1.faturas) assert.equal(f.vencimento, regras.vencimentoDe(f.referencia, 28));
  /* cada fatura só existe se faltam até 20 dias (ou já passou) */
  for (const f of m1.faturas) assert.ok(regras.diasEntre(h, f.vencimento) <= 20);

  const antes = Object.fromEntries(m1.faturas.map((f) => [f.referencia, f.vencimento]));
  assert.equal((await req(`/api/restaurantes/${k.id}`, { metodo: 'PUT', corpo: { nome: 'Dia Próprio', valor: 80, inicio: mes, dia_vencimento: 5 } })).status, 200);
  const m2 = (await req('/api/restaurante/mensalidade', { chave: k.chave, semCookie: true })).json;
  assert.equal(m2.plano.dia_vencimento, 5);
  for (const f of m2.faturas) {
    if (antes[f.referencia]) assert.equal(f.vencimento, antes[f.referencia], 'a que já existia não muda');
    else { assert.equal(f.vencimento, regras.vencimentoDe(f.referencia, 5), 'a nova vem com o dia novo'); assert.ok(regras.diasEntre(h, f.vencimento) <= 20); }
  }
  /* o próximo mês que ainda não existe só aparece quando faltar 20 dias para o dia 5 */
  let ref = mes; while (m2.faturas.some((f) => f.referencia === ref)) ref = regras.proximoMes(ref);
  assert.ok(regras.diasEntre(h, regras.vencimentoDe(ref, 5)) > 20);

  /* fatura lançada à mão sem data usa o dia do restaurante */
  const ref2 = regras.proximoMes(regras.proximoMes(ref));
  const lf = (await req(`/api/restaurantes/${k.id}/faturas`, { corpo: { referencia: ref2, valor: 80 } })).json;
  const t = (await req('/api/tudo')).json;
  const r = t.restaurantes.find((x) => x.id === k.id);
  assert.equal(r.dia_vencimento, 5);
  assert.equal(r.faturas.find((f) => f.id === lf.id).vencimento, regras.vencimentoDe(ref2, 5));

  /* voltar ao padrão das regras */
  await req(`/api/restaurantes/${k.id}`, { metodo: 'PUT', corpo: { nome: 'Dia Próprio', valor: 80, inicio: mes, dia_vencimento: null } });
  assert.equal((await req('/api/restaurante/mensalidade', { chave: k.chave, semCookie: true })).json.plano.dia_vencimento, t.regras.dia_vencimento);
});

test('marcar como paga por nós: comprovante obrigatório e de verdade; o restaurante vê Paga e o comprovante', async () => {
  const regras = require('../src/regras');
  const k = (await req('/api/restaurantes', { corpo: { nome: 'Esqueceu', valor: 90, inicio: '2026-02' } })).json;
  const f = (await req('/api/restaurante/mensalidade', { chave: k.chave, semCookie: true })).json.faturas.at(-1);
  const ok = { nome: 'pix.png', tipo: 'image/png', arquivo_base64: PNG, data_pagamento: '2026-02-04', observacao: 'Pix caiu, esqueceu de mandar' };
  /* sem login não passa (nem lê o corpo) */
  assert.equal((await req(`/api/faturas/${f.id}/pagar`, { corpo: ok, semCookie: true })).status, 401);
  assert.equal((await req(`/api/faturas/${f.id}/pagar`, { corpo: { ...ok, arquivo_base64: undefined } })).status, 400);
  assert.equal((await req(`/api/faturas/${f.id}/pagar`, { corpo: { ...ok, tipo: 'text/html' } })).status, 400);
  assert.equal((await req(`/api/faturas/${f.id}/pagar`, { corpo: { ...ok, arquivo_base64: Buffer.from('<html>').toString('base64') } })).status, 400);
  assert.equal((await req(`/api/faturas/${f.id}/pagar`, { corpo: { ...ok, data_pagamento: '' } })).status, 400);
  assert.equal((await req(`/api/faturas/${f.id}/pagar`, { corpo: { ...ok, data_pagamento: '2099-01-01' } })).status, 400);
  /* comprovante maior que 100 kb passa (o limite aqui é 8 MB) */
  const grande = Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.alloc(300 * 1024)]).toString('base64');
  assert.equal((await req(`/api/faturas/${f.id}/pagar`, { corpo: { ...ok, arquivo_base64: grande } })).status, 200);
  assert.equal((await req(`/api/faturas/${f.id}/pagar`, { corpo: ok })).status, 409, 'já está paga');

  const t = (await req('/api/tudo')).json;
  const ft = t.restaurantes.find((x) => x.id === k.id).faturas.find((x) => x.id === f.id);
  assert.equal(ft.situacao, 'paga'); assert.equal(ft.pago_por_nos, true); assert.equal(ft.confirmado_por, 'Miguel');
  assert.equal(ft.data_pagamento, '2026-02-04'); assert.equal(ft.nota, 'Pix caiu, esqueceu de mandar');
  const fr = (await req('/api/restaurante/mensalidade', { chave: k.chave, semCookie: true })).json.faturas.find((x) => x.id === f.id);
  assert.equal(fr.situacao, 'paga'); assert.equal(fr.comprovante.tipo, 'image/png');
  const r = await fetch(B + `/api/restaurante/faturas/${f.id}/comprovante`, { headers: { Authorization: 'Bearer ' + k.chave } });
  assert.equal(r.status, 200);

  /* em análise não usa este caminho (usa Confirmar) */
  const f2 = (await req('/api/restaurante/mensalidade', { chave: k.chave, semCookie: true })).json.faturas.find((x) => x.situacao !== 'paga');
  await req(`/api/restaurante/faturas/${f2.id}/comprovante`, { corpo: { ...ok, data_pagamento: regras.hoje() }, chave: k.chave, semCookie: true });
  assert.equal((await req(`/api/faturas/${f2.id}/pagar`, { corpo: ok })).status, 409);
  /* outras gravações continuam com o limite de 100 kb */
  assert.equal((await req(`/api/restaurantes/${k.id}/faturas`, { corpo: { referencia: '2030-01', valor: 10, nota: 'x'.repeat(200 * 1024) } })).status, 413);
});

test('cancelar fatura paga (pagamento de teste): pede a senha, sai do recebido e some para o restaurante', async () => {
  const k = (await req('/api/restaurantes', { corpo: { nome: 'Teste Pago', valor: 70, inicio: '2026-04' } })).json;
  const f = (await req('/api/restaurante/mensalidade', { chave: k.chave, semCookie: true })).json.faturas.at(-1);
  await req(`/api/faturas/${f.id}/pagar`, { corpo: { nome: 'p.png', tipo: 'image/png', arquivo_base64: PNG, data_pagamento: '2026-04-04' } });
  const sem = await req(`/api/faturas/${f.id}/cancelar`, { corpo: { motivo: 'Pagamento de teste' } });
  assert.equal(sem.status, 400); assert.equal(sem.json.pede_senha, true);
  assert.equal((await req(`/api/faturas/${f.id}/cancelar`, { corpo: { motivo: 'Pagamento de teste', senha: 'errada' } })).status, 400);
  assert.equal((await req(`/api/faturas/${f.id}/cancelar`, { corpo: { motivo: 'Pagamento de teste', senha: 'senha789' } })).status, 200);
  const ft = (await req('/api/tudo')).json.restaurantes.find((x) => x.id === k.id).faturas.find((x) => x.id === f.id);
  assert.equal(ft.situacao, 'cancelada'); assert.match(ft.cancelada_motivo, /estava paga/);
  /* o painel do restaurante fica sabendo quando ele é cancelado */
  assert.equal((await req('/api/restaurante/mensalidade', { chave: k.chave, semCookie: true })).json.restaurante.cancelado, false);
  await req(`/api/restaurantes/${k.id}/cancelar`, { corpo: { motivo: 'Teste' } });
  const mc = (await req('/api/restaurante/mensalidade', { chave: k.chave, semCookie: true })).json.restaurante;
  assert.equal(mc.cancelado, true); assert.ok(mc.cancelado_em);
  await req(`/api/restaurantes/${k.id}/reativar`, { corpo: { desde: '2027-06' } });
  assert.equal((await req('/api/restaurante/mensalidade', { chave: k.chave, semCookie: true })).json.restaurante.cancelado, false);
  const fr = (await req('/api/restaurante/mensalidade', { chave: k.chave, semCookie: true })).json.faturas;
  assert.ok(!fr.some((x) => x.id === f.id), 'o restaurante não vê mais');
  /* em análise continua sem poder cancelar */
  const f2 = fr.find((x) => x.situacao !== 'paga');
  await req(`/api/restaurante/faturas/${f2.id}/comprovante`, { corpo: { nome: 'p.png', tipo: 'image/png', arquivo_base64: PNG, data_pagamento: '2026-05-01' }, chave: k.chave, semCookie: true });
  assert.equal((await req(`/api/faturas/${f2.id}/cancelar`, { corpo: { motivo: 'x', senha: 'senha789' } })).status, 409);
});
