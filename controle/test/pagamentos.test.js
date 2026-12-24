/* Pagamentos e contas (varredura de 24/12): o dinheiro registrado tem que aparecer sempre, no mês certo e uma vez só. */
const { test, before, after } = require('node:test');
const assert = require('node:assert');

process.env.DATABASE_URL = process.env.DATABASE_URL_TESTE || 'postgres://postgres:postgres@localhost:5432/controle_teste';
process.env.JWT_SECRET = 'segredo-de-teste';
process.env.ACESSOS = 'Miguel:senha123;Lucas:senha456';

const db = require('../src/banco');
const regras = require('../src/regras');
const { ligar } = require('../src/servidor');
let srv, B, cookie = '';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('imagem')]).toString('base64');
const COMP = { nome: 'pix.png', tipo: 'image/png', arquivo_base64: PNG };

async function req(caminho, corpo, metodo, chave) {
  const h = chave ? { Authorization: 'Bearer ' + chave } : { Cookie: cookie };
  if (corpo) h['Content-Type'] = 'application/json';
  const r = await fetch(B + '/api' + caminho, { method: metodo || (corpo ? 'POST' : 'GET'), headers: h, body: corpo ? JSON.stringify(corpo) : undefined });
  const c = r.headers.get('set-cookie'); if (c) cookie = c.split(';')[0];
  return { status: r.status, json: await r.json() };
}
const tudo = async () => (await req('/tudo')).json;
const fatura = async (id) => (await tudo()).restaurantes.flatMap((r) => r.faturas).find((f) => f.id === id);
const hoje = regras.hoje(), mesAtual = hoje.slice(0, 7);
const antes = (ref, n) => { let [a, m] = ref.split('-').map(Number); m -= n; while (m < 1) { m += 12; a--; } return `${a}-${String(m).padStart(2, '0')}`; };

before(async () => {
  await db.query('DROP TABLE IF EXISTS ganhos, sistemas, gasto_pagamentos, gastos, divisoes, lembretes, recusas, faturas, restaurantes, regras, usuarios CASCADE');
  srv = await ligar(0);
  B = 'http://localhost:' + srv.address().port;
  await req('/entrar', { nome: 'Miguel', senha: 'senha123' });
});
after(async () => { srv.close(); await db.pool.end(); });

const novoCliente = async (nome, extra) => (await req('/restaurantes', { nome, valor: 200, inicio: mesAtual, ...extra })).json;
const lancar = async (id, referencia, extra) => (await req(`/restaurantes/${id}/faturas`, { referencia, valor: 200, ...extra })).json.id;

test('data com o ano errado não some com o dinheiro: a fatura recusa em vez de ficar paga fora das contas', async () => {
  const c = await novoCliente('Ano errado'), id = await lancar(c.id, antes(mesAtual, 1));
  assert.equal((await req(`/faturas/${id}/pagar`, { ...COMP, data_pagamento: '0026-12-05' })).status, 400);
  assert.equal((await req(`/faturas/${id}`, { valor: 200, vencimento: '0026-12-05' }, 'PUT')).status, 400);
  assert.equal((await req(`/restaurantes/${c.id}/faturas`, { referencia: antes(mesAtual, 2), valor: 200, vencimento: '0026-12-05' })).status, 400);
  /* o painel do cliente manda um ano impossível: vale o dia do envio, como já era com data inválida */
  const env = await req(`/restaurante/faturas/${id}/comprovante`, { ...COMP, data_pagamento: '0026-12-05' }, 'POST', c.chave);
  assert.equal(env.json.data_pagamento, hoje);
  assert.equal((await req(`/restaurantes`, { nome: 'X', valor: 10, inicio: '0026-01' })).status, 400);
});

test('conferir: dá para acertar o dia em que o dinheiro caiu, e o ganho vai para o mês certo', async () => {
  const c = await novoCliente('Dia trocado'), id = await lancar(c.id, antes(mesAtual, 1));
  await req(`/restaurante/faturas/${id}/comprovante`, { ...COMP, data_pagamento: antes(mesAtual, 12) + '-05' }, 'POST', c.chave);
  assert.equal((await req(`/faturas/${id}/confirmar`, { data_pagamento: '2999-01-01' })).status, 400);
  assert.equal((await fatura(id)).situacao, 'em_analise');
  assert.equal((await req(`/faturas/${id}/confirmar`, { data_pagamento: hoje })).status, 200);
  assert.equal((await fatura(id)).data_pagamento, hoje);
  const m = (await tudo()).dinheiro.meses;
  assert.ok(m.at(-1).entradas.some((x) => x.fatura_id === id));
  assert.ok(!m.slice(0, -1).some((x) => x.entradas.some((e) => e.fatura_id === id)));
});

test('mês lançado de novo começa do zero: não herda nada do pagamento cancelado', async () => {
  const c = await novoCliente('De novo'), ref = antes(mesAtual, 1), id = await lancar(c.id, ref);
  await req(`/faturas/${id}/pagar`, { ...COMP, data_pagamento: hoje });
  await req(`/faturas/${id}/cancelar`, { motivo: 'teste', senha: 'senha123' });
  assert.equal(await lancar(c.id, ref, { valor: 150 }), id);
  let f = await fatura(id);
  assert.deepEqual([f.situacao, f.pago_por_nos, f.confirmado_em, f.confirmado_por, f.data_pagamento, f.cancelada_junto], ['vencida', false, null, null, null, false]);
  await req(`/restaurante/faturas/${id}/comprovante`, { ...COMP, data_pagamento: hoje }, 'POST', c.chave);
  await req(`/faturas/${id}/confirmar`, {});
  f = await fatura(id);
  assert.deepEqual([f.situacao, f.pago_por_nos, f.valor], ['paga', false, 150]);
});

test('reativar: a fatura que volta segue a mensalidade de agora', async () => {
  const c = await novoCliente('Voltou', { dia_vencimento: 28 }), ref = regras.proximoMes(mesAtual);
  await db.query(`INSERT INTO faturas (restaurante_id, referencia, vencimento, valor) VALUES ($1,$2,$3,200) ON CONFLICT DO NOTHING`, [c.id, ref, ref + '-28']);
  await req(`/restaurantes/${c.id}/cancelar`, { motivo: 'parou' });
  await req(`/restaurantes/${c.id}`, { nome: 'Voltou', valor: 300, inicio: mesAtual, dia_vencimento: 28 }, 'PUT');
  await req(`/restaurantes/${c.id}/reativar`, { desde: ref });
  const f = (await tudo()).restaurantes.find((r) => r.id === c.id).faturas.find((x) => x.referencia === ref);
  assert.deepEqual([f.situacao, f.valor], ['em_aberto', 300]);
});

test('dois cliques ao mesmo tempo não registram duas vezes', async () => {
  const c = await novoCliente('Clique duplo'), ref = antes(mesAtual, 1);
  const l = await Promise.all([1, 2, 3].map(() => req(`/restaurantes/${c.id}/faturas`, { referencia: ref, valor: 200 })));
  assert.equal(l.filter((x) => x.status === 200).length, 1);
  const id = l.find((x) => x.status === 200).json.id;
  const p = await Promise.all([1, 2, 3].map(() => req(`/faturas/${id}/pagar`, { ...COMP, data_pagamento: hoje })));
  assert.deepEqual(p.map((x) => x.status).sort(), [200, 409, 409]);
});

test('300 lançamentos misturados: a conta do sistema bate com a feita por fora, centavo por centavo', async () => {
  let s = 7; const ale = (n) => { s = (s * 1103515245 + 12345) % 2147483648; return Math.floor(s / 65536) % n; };
  const cent = (v) => Math.round(v * 100), base = {};
  const ler = async () => Object.fromEntries((await tudo()).dinheiro.meses.map((m) => [m.ref, m]));
  for (const [k, m] of Object.entries(await ler())) base[k] = { e: cent(m.entrou), g: cent(m.gasto), b: { Miguel: cent(m.partes[0].bolso), Lucas: cent(m.partes[1].bolso) } };
  const meu = {}, no = (ref) => (meu[ref] ||= { e: 0, g: 0, b: { Miguel: 0, Lucas: 0 } }), dia = () => `${antes(mesAtual, 1 + ale(5))}-${String(1 + ale(28)).padStart(2, '0')}`;
  const val = () => (1 + ale(99999)) / 100;
  const g1 = (await req('/gastos', { tipo: 'varia', nome: 'Servidor', categoria: 'Servidor', pago_por: 'equipe', inicio: antes(mesAtual, 8) + '-01' })).json.id;
  const cs = []; for (let i = 0; i < 20; i++) cs.push((await novoCliente('Ale ' + i)).id);
  const usados = new Set();
  for (let i = 0; i < 300; i++) {
    const t = ale(4), d = dia(), v = val(), ref = d.slice(0, 7), quem = ['equipe', 'Miguel', 'Lucas'][ale(3)];
    if (t === 0) { /* ganho avulso; um em cada 4 é corrigido e um em cada 5, excluído */
      const id = (await req('/ganhos', { descricao: 'G', valor: v, data: d })).json.id;
      if (!ale(5)) { await req(`/ganhos/${id}/excluir`, {}); continue; }
      let vf = v, rf = ref; if (!ale(4)) { vf = val(); const d2 = dia(); rf = d2.slice(0, 7); await req('/ganhos/' + id, { descricao: 'G', valor: vf, data: d2 }, 'PUT'); }
      no(rf).e += cent(vf);
    } else if (t === 1 || t === 2) { /* cobrança que varia: às vezes paga com outro valor e por outra pessoa, desfeita ou excluída */
      const id = (await req(`/gastos/${g1}/pagamentos`, { valor: v, data: d, pago_por: quem })).json.id;
      let vf = v, q = quem;
      if (ale(2)) { vf = val(); q = ['equipe', 'Miguel', 'Lucas'][ale(3)]; assert.equal((await req(`/pagamentos/${id}/pagar`, { valor: vf, pago_em: hoje, pago_por: q })).status, 200); if (!ale(4)) await req(`/pagamentos/${id}/desfazer-pago`, {}); }
      if (!ale(6)) { await req(`/pagamentos/${id}/excluir`, {}); continue; }
      no(ref).g += cent(vf); if (q !== 'equipe') no(ref).b[q] += cent(vf);
    } else { /* mensalidade paga; uma em cada 5 é cancelada depois */
      const cli = cs[ale(cs.length)], r = antes(mesAtual, 1 + ale(6)); if (usados.has(cli + r)) continue; usados.add(cli + r);
      const id = (await req(`/restaurantes/${cli}/faturas`, { referencia: r, valor: v })).json.id;
      assert.equal((await req(`/faturas/${id}/pagar`, { ...COMP, data_pagamento: d })).status, 200);
      if (!ale(5)) await req(`/faturas/${id}/cancelar`, { motivo: 'x', senha: 'senha123' }); else no(ref).e += cent(v);
    }
  }
  const fim = await ler(), T = (await tudo()).dinheiro.total;
  for (const [ref, x] of Object.entries(meu)) {
    const m = fim[ref], b = base[ref] || { e: 0, g: 0, b: { Miguel: 0, Lucas: 0 } };
    assert.equal(cent(m.entrou), x.e + b.e, 'entrou em ' + ref);
    assert.equal(cent(m.gasto), x.g + b.g, 'gasto em ' + ref);
    assert.equal(cent(m.sobra), cent(m.entrou) - cent(m.gasto));
    assert.equal(cent(m.partes[0].lucro) + cent(m.partes[1].lucro), cent(m.sobra));
    m.partes.forEach((p) => { assert.equal(cent(p.bolso), x.b[p.nome] + b.b[p.nome]); assert.equal(cent(p.recebe), cent(p.lucro) + cent(p.bolso)); });
    assert.equal(m.lancamentos.reduce((t, l) => t + (l.tipo === 'ganho' ? cent(l.valor) : -cent(l.valor)), 0), cent(m.sobra), 'lista de ' + ref);
    assert.equal(m.sistemas.reduce((t, l) => t + cent(l.resultado), 0), cent(m.sobra), 'sistemas de ' + ref);
  }
  const ms = Object.values(fim); assert.equal(cent(T.sobra), ms.reduce((t, m) => t + cent(m.sobra), 0));
});
