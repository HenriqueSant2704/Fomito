/* Testes de Gastos e sobra. As contas (calcular) são testadas com datas fixas; as gravações, pelo servidor. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');

process.env.DATABASE_URL = process.env.DATABASE_URL_TESTE || 'postgres://postgres:postgres@localhost:5432/controle_teste';
process.env.JWT_SECRET = 'segredo-de-teste';
process.env.ACESSOS = 'Miguel:senha123;Lucas:senha456';

const db = require('../src/banco');
const { ligar } = require('../src/servidor');
const regras = require('../src/regras');
const G = require('../src/gastos');
let srv, B, cookie = '';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('imagem')]).toString('base64');

async function req(caminho, corpo, metodo) {
  const r = await fetch(B + '/api' + caminho, {
    method: metodo || (corpo ? 'POST' : 'GET'), body: corpo ? JSON.stringify(corpo) : undefined,
    headers: { ...(corpo ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
  });
  const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
  return { status: r.status, json: await r.json() };
}
const dinheiro = async () => (await req('/tudo')).json.dinheiro;

before(async () => {
  await db.query('DROP TABLE IF EXISTS ganhos, sistemas, gasto_pagamentos, gastos, divisoes, lembretes, recusas, faturas, restaurantes, regras, usuarios CASCADE');
  srv = await ligar(0);
  B = 'http://localhost:' + srv.address().port;
});
after(async () => { srv.close(); await db.pool.end(); });

/* ---------- as contas, com datas fixas ---------- */
const certo = (x) => ({ id: 1, nome: 'Domínio', tipo: 'certo', repete: 'ano', valor: 40, pago_por: 'equipe', inicio: '2026-12-22', ...x });
const varia = (x) => ({ id: 2, nome: 'Neon', tipo: 'varia', pago_por: 'equipe', inicio: '2026-12-01', ...x });
const pag = (x) => ({ gasto_id: 1, data: '2026-12-22', valor: 40, meses: 12, pago_por: 'equipe', ...x });
const paga = (mes, valor = 100) => ({ id: 1, situacao: 'paga', data_pagamento: mes + '-04', referencia: mes, vencimento: mes + '-05', valor, restaurante: 'A' });
const conta = (x) => G.calcular({ hoje: '2027-01-20', gastos: [certo()], pagamentos: [pag()], faturas: [], divisoes: [], repartir: true, ...x });

test('anual: vira 12 pedaços que somam o valor certo, ou entra inteiro no mês', () => {
  const p = G.pedacos(pag(), true);
  assert.equal(Object.keys(p).length, 12);
  assert.equal(Object.keys(p).sort()[0], '2026-12'); assert.equal(Object.keys(p).sort().at(-1), '2027-11');
  assert.equal(Object.values(p).reduce((a, b) => a + b, 0), 4000);
  assert.deepEqual(G.pedacos(pag(), false), { '2026-12': 4000 });
  assert.deepEqual(conta().meses.map((m) => m.gasto), [3.34, 3.34]);
  assert.deepEqual(conta({ repartir: false }).meses.map((m) => m.gasto), [40, 0]);
  /* só sai dinheiro quando paga: cobrado em dezembro, pago em janeiro; a sobra já conta em dezembro */
  assert.equal(conta().meses[0].saiu, 0); assert.equal(conta().a_pagar, 40);
  const pago = conta({ pagamentos: [pag({ pago_em: '2027-01-10' })] });
  assert.deepEqual(pago.meses.map((m) => m.saiu), [0, 40]); assert.equal(pago.a_pagar, 0); assert.equal(pago.meses[0].gasto, conta().meses[0].gasto);
});

test('dia 31 cai no último dia dos meses curtos e volta para o 31', () => {
  assert.deepEqual(G.datasEntre({ repete: 'mes', inicio: '2027-01-31' }, '2027-01-01', '2027-04-30'), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  assert.deepEqual(G.datasEntre({ repete: 'uma_vez', inicio: '2027-01-31' }, '2027-01-01', '2030-01-01'), ['2027-01-31']);
  assert.equal(G.proximo(certo(), '2027-01-20'), '2027-12-22');
  assert.equal(G.proximo(certo({ repete: 'uma_vez' }), '2027-01-20'), null);
});

test('sobra: metade para cada, quem pagou do bolso recebe de volta, e a soma bate com a conta', () => {
  const m = conta({ faturas: [paga('2027-01')], pagamentos: [pag({ pago_por: 'Miguel', data: '2027-01-10', meses: 1 })] }).meses.at(-1);
  assert.equal(m.entrou, 100); assert.equal(m.sobra, 60);
  assert.deepEqual(m.partes.map((p) => [p.nome, p.lucro, p.bolso, p.recebe]), [['Miguel', 30, 40, 70], ['Lucas', 30, 0, 30]]);
  /* centavo ímpar não some */
  const i = conta({ faturas: [paga('2027-01', 100.01)], pagamentos: [] }).meses.at(-1);
  assert.equal(Math.round((i.partes[0].lucro + i.partes[1].lucro) * 100), 10001);
  /* sem dinheiro entrando: o Lucas deve metade do que o Miguel adiantou */
  const n = conta({ pagamentos: [pag({ pago_por: 'Miguel', data: '2027-01-10', meses: 1 })] }).meses.at(-1);
  assert.deepEqual(n.partes.map((p) => p.recebe), [20, -20]);
});

test('divisão nova vale do mês escolhido em diante', () => {
  const r = conta({ pagamentos: [], faturas: [paga('2026-12'), paga('2027-01')], divisoes: [{ desde: '2027-01', miguel: 60 }] });
  assert.deepEqual(r.meses.map((m) => m.partes.map((p) => p.lucro)), [[50, 50], [60, 40]]);
  assert.deepEqual(r.total.partes.map((p) => p.lucro), [110, 90]);
});

test('gasto que varia: avisa mês fechado sem valor e prevê o mês de agora', () => {
  const base = { gastos: [varia({ estimativa: 4, estimativa_por: 'dia' })], pagamentos: [pag({ gasto_id: 2, data: '2027-01-10', valor: 50, meses: 1 })],
    faturas: [paga('2026-12'), { id: 2, situacao: 'em_aberto', vencimento: '2027-01-25', valor: 200 }, { id: 3, situacao: 'em_aberto', vencimento: '2027-02-05', valor: 999 }] };
  const [dez, jan] = conta(base).meses;
  assert.deepEqual(dez.falta, [2]); assert.deepEqual(jan.falta, []);
  assert.equal(jan.sobra, -50);
  assert.equal(jan.previsao.receber, 200); assert.equal(jan.previsao.gastos, 74); // 31 x 4 = 124, menos os 50 já anotados
  assert.equal(jan.previsao.sobra, 76);
  /* sem estimativa: usa a média dos meses fechados; sem nada, diz que não sabe */
  const media = conta({ ...base, gastos: [varia()], pagamentos: [pag({ gasto_id: 2, data: '2026-12-10', valor: 30, meses: 1 })] }).meses.at(-1);
  assert.equal(media.previsao.gastos, 30);
  assert.deepEqual(conta({ ...base, gastos: [varia()], pagamentos: [] }).meses.at(-1).previsao.sem_previsao, [2]);
});

test('previsão inclui o gasto certo que ainda vai vencer neste mês', () => {
  const m = conta({ gastos: [certo({ repete: 'mes', valor: 25, inicio: '2027-01-28', pago_por: 'Lucas' })], pagamentos: [] }).meses.at(-1);
  assert.equal(m.gasto, 0); assert.equal(m.previsao.gastos, 25);
  assert.deepEqual(m.previsao.partes.map((p) => p.recebe), [-12.5, 12.5]);
});

/* ---------- gravações ---------- */
const mesesAtras = (n) => { const [a, m] = regras.hoje().split('-').map(Number), t = a * 12 + m - 1 - n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}-01`; };

test('sem login não vê nem grava gasto', async () => {
  assert.equal((await req('/gastos', { nome: 'x' })).status, 401);
  assert.equal((await req('/divisao', { miguel: 100 }, 'PUT')).status, 401);
  await req('/entrar', { nome: 'Miguel', senha: 'senha123' });
});

test('gasto certo se lança sozinho, sem repetir; valor novo só vale para os próximos', async () => {
  const id = (await req('/gastos', { tipo: 'certo', nome: 'Servidor', categoria: 'Servidor', valor: 30, repete: 'mes', inicio: mesesAtras(2), pago_por: 'Miguel' })).json.id;
  await Promise.all([dinheiro(), dinheiro(), dinheiro()]);
  let g = (await dinheiro()).gastos.find((x) => x.id === id);
  assert.equal(g.pagamentos.length, 3); assert.ok(g.pagamentos.every((p) => p.sozinho && p.valor === 30 && p.pago_por === 'Miguel'));
  assert.ok(g.proximo > regras.hoje());
  assert.equal((await req('/gastos/' + id, { nome: 'Servidor', valor: 45, pago_por: 'equipe' }, 'PUT')).status, 200);
  /* corrige um e apaga outro: o apagado não volta */
  assert.equal((await req('/pagamentos/' + g.pagamentos[0].id, { valor: 33.5, data: g.pagamentos[0].data, pago_por: 'Lucas' }, 'PUT')).status, 200);
  assert.equal((await req(`/pagamentos/${g.pagamentos[1].id}/excluir`, {})).status, 200);
  g = (await dinheiro()).gastos.find((x) => x.id === id);
  assert.equal(g.valor, 45); assert.deepEqual(g.pagamentos.map((p) => p.valor), [33.5, 30]);
  assert.equal((await req(`/gastos/${id}/pagamentos`, { valor: 1, data: regras.hoje(), pago_por: 'equipe' })).status, 409);
  /* encerrar para de lançar; reabrir volta só daqui para a frente */
  assert.equal((await req(`/gastos/${id}/encerrar`, {})).status, 200);
  assert.equal((await req(`/gastos/${id}/encerrar`, {})).status, 409);
  assert.equal((await dinheiro()).gastos.find((x) => x.id === id).proximo, null);
  assert.equal((await req(`/gastos/${id}/reabrir`, {})).status, 200);
  assert.equal((await dinheiro()).gastos.find((x) => x.id === id).pagamentos.length, 2);
  assert.equal((await req(`/gastos/${id}/excluir`, {})).status, 200);
  assert.equal((await dinheiro()).total.gasto, 0);
});

test('gasto que varia: anota valores (zero vale) e recusa dado errado', async () => {
  const h = regras.hoje();
  const id = (await req('/gastos', { tipo: 'varia', nome: 'Neon', categoria: 'Banco de dados', estimativa: 4, estimativa_por: 'dia', inicio: mesesAtras(1), pago_por: 'equipe' })).json.id;
  let d = await dinheiro();
  assert.equal(d.gastos[0].pagamentos.length, 0);
  assert.equal((await req(`/gastos/${id}/pagamentos`, { valor: 0, data: mesesAtras(1), pago_por: 'equipe' })).status, 200);
  assert.equal((await req(`/gastos/${id}/pagamentos`, { valor: 12.34, data: h, pago_por: 'Lucas', nota: 'cartão' })).status, 200);
  d = await dinheiro();
  assert.ok(d.meses.every((m) => !m.falta.length)); assert.equal(d.meses.at(-1).varia, 12.34);
  for (const ruim of [{ valor: -1 }, { valor: '5' }, { valor: null }, { valor: 1e9 }, { data: '2026-02-30' }, { data: '2999-01-01' }, { data: '2001-01-01' }, { pago_por: 'Zé' }])
    assert.equal((await req(`/gastos/${id}/pagamentos`, { valor: 5, data: h, pago_por: 'equipe', ...ruim })).status, 400, JSON.stringify(ruim));
  for (const ruim of [{ tipo: 'x' }, { nome: ' ' }, { valor: 0 }, { repete: 'toString' }, { inicio: '2026-13-01' }, { inicio: '2099-01-01' }, { pago_por: '' }])
    assert.equal((await req('/gastos', { tipo: 'certo', nome: 'x', valor: 5, repete: 'mes', inicio: h, pago_por: 'equipe', ...ruim })).status, 400, JSON.stringify(ruim));
  assert.equal((await req('/gastos/99999', { nome: 'x', pago_por: 'equipe' }, 'PUT')).status, 404);
});

test('a mensalidade paga entra na sobra, no mês em que o dinheiro caiu; cancelada sai', async () => {
  const h = regras.hoje(), ref = mesesAtras(1).slice(0, 7);
  const k = (await req('/restaurantes', { nome: 'A', valor: 100, inicio: ref })).json;
  const f = (await req('/tudo')).json.restaurantes[0].faturas.find((x) => x.referencia === ref);
  await req(`/faturas/${f.id}/pagar`, { nome: 'p.png', tipo: 'image/png', arquivo_base64: PNG, data_pagamento: h });
  let m = (await dinheiro()).meses.at(-1);
  assert.equal(m.entrou, 100); assert.equal(m.entradas[0].nome, 'A'); assert.equal(m.entradas[0].referencia, ref);
  assert.equal(m.sobra, 87.66); assert.deepEqual(m.partes.map((p) => p.recebe), [43.83, 56.17]);
  /* divisão nova */
  assert.equal((await req('/divisao', { miguel: 101, desde: h.slice(0, 7), repartir: true }, 'PUT')).status, 400);
  assert.equal((await req('/divisao', { miguel: 70, desde: h.slice(0, 7), repartir: false }, 'PUT')).status, 200);
  assert.equal((await req('/divisao', { repartir: true }, 'PUT')).status, 200);
  const d = await dinheiro(); m = d.meses.at(-1);
  assert.equal(m.pc, 70); assert.equal(d.repartir, true); assert.equal(d.meses.at(-2).pc, 50); assert.equal(d.divisoes[0].por, 'Miguel');
  /* salvar as Regras da cobrança não mexe nisso, e o restaurante não recebe nada dos gastos */
  const mens = await (await fetch(B + '/api/restaurante/mensalidade', { headers: { Authorization: 'Bearer ' + k.chave } })).text();
  assert.ok(!/gasto|sobra|Neon/.test(mens));
  await req(`/faturas/${f.id}/cancelar`, { motivo: 'teste', senha: 'senha123' });
  assert.equal((await dinheiro()).meses.at(-1).entrou, 0);
});

test('anexo do pagamento: opcional, conferido, dá para ver, trocar e tirar', async () => {
  const h = regras.hoje(), anexo = { nome: 'nota.png', tipo: 'image/png', arquivo_base64: PNG };
  const ver = (id, ck = cookie) => fetch(B + `/api/pagamentos/${id}/anexo`, { headers: { Cookie: ck } });
  const id = (await req('/gastos', { tipo: 'varia', nome: 'Com anexo', inicio: h, pago_por: 'equipe' })).json.id;
  const base = { valor: 5, data: h, pago_por: 'equipe' };
  const pag = async (pid) => (await dinheiro()).gastos.flatMap((g) => g.pagamentos).find((p) => p.id === pid);
  /* sem anexo continua valendo */
  const sem = (await req(`/gastos/${id}/pagamentos`, base)).json.id;
  assert.equal((await pag(sem)).anexo_nome, null); assert.equal((await ver(sem)).status, 404);
  /* arquivo falso, tipo errado e vazio são recusados e não gravam nada */
  for (const ruim of [{ tipo: 'text/html' }, { arquivo_base64: Buffer.from('<script>').toString('base64') }, { arquivo_base64: '' }, { arquivo_base64: 5 }])
    assert.equal((await req(`/gastos/${id}/pagamentos`, { ...base, anexo: { ...anexo, ...ruim } })).status, 400, JSON.stringify(ruim));
  assert.equal((await dinheiro()).gastos.find((g) => g.id === id).pagamentos.length, 1);
  /* arquivo maior que o corpo padrão de 100 kb passa; acima de 8 MB não */
  const grande = (n) => Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.alloc(n)]).toString('base64');
  const com = (await req(`/gastos/${id}/pagamentos`, { ...base, anexo: { ...anexo, arquivo_base64: grande(300 * 1024) } })).json.id;
  assert.equal((await pag(com)).anexo_nome, 'nota.png');
  assert.equal((await req('/pagamentos/' + com, { ...base, anexo: { ...anexo, arquivo_base64: grande(8.5 * 1024 * 1024) } }, 'PUT')).status, 400);
  const r = await ver(com);
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); assert.match(r.headers.get('content-security-policy'), /sandbox/);
  assert.equal((await ver(com, '')).status, 401);
  /* corrigir sem falar do anexo mantém; null tira */
  await req('/pagamentos/' + com, { ...base, valor: 6 }, 'PUT');
  assert.equal((await pag(com)).anexo_nome, 'nota.png');
  await req('/pagamentos/' + com, { ...base, anexo: null }, 'PUT');
  assert.equal((await pag(com)).anexo_nome, null); assert.equal((await ver(com)).status, 404);
  /* no cadastro do gasto certo, vai para o primeiro pagamento; pagamento futuro não aceita */
  const c = (await req('/gastos', { tipo: 'certo', nome: 'Domínio', valor: 40, repete: 'ano', inicio: h, pago_por: 'equipe', anexo })).json.id;
  const p1 = (await dinheiro()).gastos.find((g) => g.id === c).pagamentos;
  assert.equal(p1.length, 1); assert.equal(p1[0].anexo_nome, 'nota.png');
  const ano = +h.slice(0, 4) + 1;
  assert.equal((await req('/gastos', { tipo: 'certo', nome: 'x', valor: 40, repete: 'ano', inicio: ano + h.slice(4).replace('02-29', '02-28'), pago_por: 'equipe', anexo })).status, 400);
  /* pagamento excluído não mostra mais o anexo */
  await req(`/pagamentos/${p1[0].id}/excluir`, {});
  assert.equal((await ver(p1[0].id)).status, 404);
});

test('cobrança entra a pagar; marcar como paga guarda dia, valor, quem pagou e comprovante, e dá para desfazer', async () => {
  const h = regras.hoje(), comprovante = { nome: 'fatura.png', tipo: 'image/png', arquivo_base64: PNG };
  const id = (await req('/gastos', { tipo: 'certo', nome: 'Domínio B', valor: 40, repete: 'ano', inicio: h, pago_por: 'equipe' })).json.id;
  const ler = async () => { const d = await dinheiro(); return { d, p: d.gastos.find((g) => g.id === id).pagamentos[0], saiu: d.meses.at(-1).saiu }; };
  const antes = await ler(), pid = antes.p.id, url = `/pagamentos/${pid}/pagar`, ok = { valor: 41.5, pago_em: h, pago_por: 'Miguel' };
  assert.equal(antes.p.pago_em, null);
  const ontem = new Date(Date.parse(h + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10), amanha = new Date(Date.parse(h + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
  for (const ruim of [{ valor: 0 }, { valor: '40' }, { pago_em: ontem }, { pago_em: amanha }, { pago_em: '' }, { pago_por: 'Zé' }, { comprovante: { ...comprovante, tipo: 'text/html' } }])
    assert.equal((await req(url, { ...ok, ...ruim })).status, 400, JSON.stringify(ruim));
  assert.equal((await ler()).p.pago_em, null);
  assert.equal((await req('/pagamentos/999999/pagar', ok)).status, 404);
  /* sem comprovante vale; depois dá para pôr, e corrigir sem falar dele mantém */
  assert.equal((await req(url, ok)).status, 200);
  let x = await ler();
  assert.equal(x.p.pago_em, h); assert.equal(x.p.valor, 41.5); assert.equal(x.p.pago_por, 'Miguel'); assert.equal(x.p.pago_marcado_por, 'Miguel'); assert.equal(x.p.comprovante_nome, null);
  assert.equal(Math.round((x.saiu - antes.saiu) * 100), 4150); assert.equal(Math.round((antes.d.a_pagar - x.d.a_pagar) * 100), 4000);
  const grande = Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.alloc(300 * 1024)]).toString('base64');
  await req(url, { ...ok, comprovante: { ...comprovante, arquivo_base64: grande } }); await req(url, ok);
  assert.equal((await ler()).p.comprovante_nome, 'fatura.png');
  const ver = (ck) => fetch(B + `/api/pagamentos/${pid}/comprovante`, { headers: { Cookie: ck } });
  const r = await ver(cookie);
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); assert.equal((await ver('')).status, 401);
  /* o anexo da cobrança é outro arquivo */
  assert.equal((await ler()).p.anexo_nome, null);
  assert.equal((await req(`/pagamentos/${pid}/desfazer-pago`, {})).status, 200);
  x = await ler();
  assert.equal(x.p.pago_em, null); assert.equal(x.p.comprovante_nome, null); assert.equal((await ver(cookie)).status, 404);
  assert.equal((await req(`/pagamentos/${pid}/desfazer-pago`, {})).status, 409);
});
