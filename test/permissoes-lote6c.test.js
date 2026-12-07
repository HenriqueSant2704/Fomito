// Etapa 4 · lote 6c: ajustes da conferência do lote 6b.
//   1 · base da mesa com servicoDaMesa nos dois formatos (número hoje; { bp, valor, aplicado } na Etapa 5) e com o serviço
//       gravado na comanda fechada; conferirTeto recusa base que não é número;
//   3 · venda não encontrada: o limite de R$ 200 a mais e, para quem tem teto, nada de diminuir o valor;
//   4 · dois administradores se rebaixando ao mesmo tempo: sem impasse (500) e sem ficar sem administrador;
//   5 · contagem às cegas: o motivo fica na auditoria também depois da 3ª errada.
const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
/* A ajuda do banco vem antes de qualquer require de ../src: ela troca o DATABASE_URL para o banco de teste (07/12) */
const { zerar, pular, abrirGaveta, pagamentosAbertos } = require('./ajuda-banco');

/* Simula a Etapa 5 antes de carregar servicos (que guarda servicoDaMesa ao carregar) */
const regras = require('../src/regras');
const original = regras.servicoDaMesa;
let formatoE5 = null; // null: o de hoje; senão, o objeto que servicoDaMesa devolve
regras.servicoDaMesa = (c) => (formatoE5 ? formatoE5 : original(c));

const catalogo = require('../public/compartilhado/js/permissoes.js');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const GERENTE = { nome: 'Gil', usuario: 'gil', perfil: 'atendente', perfilId: 90, permissoes: [...catalogo.CHAVES], teto: 10 };
const DONO = { nome: 'Dono', usuario: 'dono', perfil: 'admin', perfilId: null, permissoes: [...catalogo.CHAVES], teto: null };
const ATENDENTE = { nome: 'Ana', usuario: 'ana', perfil: 'atendente', perfilId: 92, permissoes: catalogo.padraoDoAtendente(false), teto: null };
const motivo = 'Cliente da casa';

test('valorDoServico e conferirTeto com base que não é número', () => {
  assert.equal(regras.valorDoServico(0), 0);
  assert.equal(regras.valorDoServico(12.5), 12.5);
  assert.equal(regras.valorDoServico({ bp: 1000, valor: 12.5, aplicado: true }), 12.5);
  assert.equal(regras.valorDoServico({ bp: 0, valor: 0, aplicado: false }), 0);
  assert.equal(regras.valorDoServico(undefined), 0);
  assert.throws(() => regras.conferirTeto(GERENTE, NaN, 50), (e) => e.status === 400);
  assert.throws(() => regras.conferirTeto(GERENTE, 100, NaN), (e) => e.status === 400);
  assert.doesNotThrow(() => regras.conferirTeto(DONO, NaN, 50), 'sem teto, nada a conferir');
});

test('lote 6c · conferência', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const { prepararFrente } = require('./ajuda-frente');
  const { restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  await abrirGaveta(s, 0, { por: 'Ana' });
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  const corr = (id, novo, quem = GERENTE) => s.corrigirMovimento(id, novo, { motivo }, quem.nome, quem.perfil, quem);
  let mesaN = 20;
  const mesa = async (total = 100) => {
    const n = mesaN++;
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES ($1, $2, $3)', [n, { mesa: n, rodadas: [], abertaPor: 'equipe', abertaEm: Date.now() }, total]);
    const f = await s.fecharComanda(n, { pagamentos: [{ forma: 'pix', valor: total / 2 }, { forma: 'pix', valor: total / 2 }], esperado: total }, 'Ana', 'atendente', ATENDENTE);
    const partes = async () => (await pagamentosAbertos(db)).filter((x) => x.comanda === f.numero && !x.desfeita).sort((a, b) => a.id - b.id);
    return { numero: f.numero, partes };
  };

  /* Junção com a Etapa 5: a comanda FECHADA grava total = consumo + serviço (fecharComanda, nas duas etapas) e o serviço
     cobrado em dados.servico. A base da correção é esse total: somar o serviço gravado de novo contava ele duas vezes, e o
     serviço de AGORA (servicoDaMesa) não entra numa conta já fechada (uma comanda antiga, sem serviço, não ganha serviço). */
  await t.test('1 · servicoDaMesa em objeto (Etapa 5): a conferência continua e o serviço de agora não entra na conta fechada', async () => {
    const m = await mesa();
    /* Comanda sem o serviço gravado (como uma antiga) */
    await db.query("UPDATE comandas SET dados = dados - 'servico' WHERE numero = $1", [m.numero]);
    formatoE5 = { bp: 0, valor: 0, aplicado: false };
    try {
      const [p1] = await m.partes();
      await vaiFalhar(() => corr(p1.id, { valor: 1 }), 403, /limite de 10%.*nesta conta/);
      await vaiFalhar(() => corr(p1.id, { valor: 5000 }), 400, /R\$ 200,00 nesta conta/);
      await vaiFalhar(() => corr(p1.id, { valor: 5000 }, DONO), 400, /R\$ 200,00/);
      await corr(p1.id, { valor: 40 }); // conta 90 de 100: o teto
      formatoE5 = { bp: 1000, valor: 10, aplicado: true }; // o serviço ligado hoje (R$ 10) não muda a base: continua 100
      await corr((await m.partes())[0].id, { valor: 45 }); // para cima: conta 95 de 100
      /* R$ 10,01 de 100 passa do teto (com o serviço de hoje somado, a base seria 110 e passaria) */
      await vaiFalhar(async () => corr((await m.partes())[0].id, { valor: 39.99 }), 403, /até R\$\s10,00 nesta conta/);
    } finally { formatoE5 = null; }
  });

  await t.test('1 · comanda fechada com o serviço gravado: vale o total cobrado (que já tem o gravado), sem recalcular', async () => {
    const m = await mesa(110); // consumo 100 + serviço 10: o total que fecharComanda grava
    await db.query("UPDATE comandas SET dados = jsonb_set(dados, '{servico}', '10') WHERE numero = $1", [m.numero]);
    formatoE5 = { bp: 1000, valor: 99, aplicado: true }; // recalcular daria outro valor: não é usado
    try {
      /* Base 110: até R$ 310 na conta. Somando o gravado de novo (base 120), 320 passaria */
      const [p1] = await m.partes();
      await corr(p1.id, { valor: 255 }); // conta 310
      await vaiFalhar(async () => corr((await m.partes())[0].id, { valor: 255.02 }), 400, /R\$ 200,00 nesta conta/);
    } finally { formatoE5 = null; }
  });

  await t.test('3 · venda não encontrada: R$ 200 a mais para todos e, com teto, sem diminuir', async () => {
    const num = (await db.query("INSERT INTO pedidos (modo, status, telefone, dados, total) VALUES ('entrega', 'preparo', NULL, $1, 100) RETURNING num",
      [{ modo: 'entrega', cliente: 'João', taxa: 0, itens: [], pag: 'pix' }])).rows[0].num;
    await s.pagarPedido(num, { forma: 'pix', esperado: 100 }, 'Gil', 'atendente', GERENTE);
    await db.query('DELETE FROM pedidos WHERE num = $1', [num]); // a venda some (pagamento antigo sem ligação)
    const pag = async () => (await pagamentosAbertos(db)).find((x) => x.pedido === num && !x.desfeita);
    await vaiFalhar(async () => corr((await pag()).id, { valor: 99 }), 403, /Esta venda é antiga demais para corrigir o valor; peça ao administrador\./);
    await vaiFalhar(async () => corr((await pag()).id, { valor: 5000 }, DONO), 400, /R\$ 200,00 neste pagamento/);
    await corr((await pag()).id, { valor: 300 }); // exatamente R$ 200 a mais
    await corr((await pag()).id, { valor: 50 }, DONO); // o administrador, sem teto, diminui
  });

  await t.test('5 · às cegas: o motivo fica na auditoria também depois da 3ª errada', async () => {
    const { rows: [g] } = await db.query("SELECT id, saldo FROM caixa_contas WHERE papel = 'gaveta'");
    const CAIXA = { nome: 'Cai', usuario: 'cai', perfil: 'atendente', perfilId: 93, permissoes: ['tela.caixas', 'caixa.abrir_fechar'], teto: null };
    for (const v of [1001, 1002, 1003]) await assert.rejects(() => s.fecharUmCaixa({ caixa: g.id, contado: v }, 'Cai', CAIXA));
    const certa = Number(g.saldo) / 100;
    await s.fecharUmCaixa({ caixa: g.id, contado: certa, obs: 'Recontei com calma' }, 'Cai', CAIXA);
    const { rows } = await db.query("SELECT motivo, depois FROM caixa_auditoria WHERE acao = 'contagem_fechamento' ORDER BY id DESC LIMIT 1");
    assert.equal(rows[0].depois.bateu, true);
    assert.equal(rows[0].motivo, 'Recontei com calma');
    await abrirGaveta(s, certa, { por: 'Ana' });
  });

  await t.test('4 · dois administradores se rebaixam um ao outro ao mesmo tempo: sem 500 e sempre sobra um', async () => {
    await require('../src/permissoes').preparar();
    const express = require('express');
    const cookieParser = require('cookie-parser');
    const { lerSessao } = require('../src/auth');
    const app = express();
    app.use(express.json()); app.use(cookieParser());
    app.use('/api', lerSessao(db), require('../src/rotas'));
    app.use((err, rq, res, _next) => res.status(err.status || 500).json({ error: err.message }));
    const sv = await new Promise((ok) => { const x = app.listen(0, () => ok(x)); });
    sv.keepAliveTimeout = 1;
    t.after(() => new Promise((ok) => sv.close(ok)));
    const base = `http://127.0.0.1:${sv.address().port}/api`;
    const chamar = async (metodo, url, cookie, corpo) => {
      const r = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
      return { status: r.status, corpo: await r.json().catch(() => ({})) };
    };
    const suf = String(Date.now()).slice(-6);
    const ids = [];
    const admin = async (i) => {
      const usuario = `adm_6c_${suf}_${i}`;
      const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ($1, $2, 'x', 'admin') RETURNING id", [`Adm ${i}`, usuario]);
      ids.push(u.id);
      return { usuario, cookie: `fomito_sessao=${jwt.sign({ id: u.id }, process.env.JWT_SECRET)}` };
    };
    t.after(() => db.query('DELETE FROM usuarios WHERE id = ANY($1)', [ids]));
    /* Só os administradores do teste: os outros viram atendentes durante o teste (e voltam depois) */
    const { rows: outros } = await db.query("UPDATE usuarios SET perfil = 'atendente' WHERE perfil = 'admin' RETURNING id");
    t.after(() => db.query("UPDATE usuarios SET perfil = 'admin' WHERE id = ANY($1)", [outros.map((x) => x.id)]));
    for (let i = 0; i < 4; i++) {
      const a = await admin(`a${i}`);
      const b = await admin(`b${i}`);
      const [ra, rb] = await Promise.all([
        chamar('PUT', `/usuarios/${b.usuario}`, a.cookie, { nome: 'B', usuario: b.usuario, perfil: 'atendente' }),
        chamar('PUT', `/usuarios/${a.usuario}`, b.cookie, { nome: 'A', usuario: a.usuario, perfil: 'atendente' }),
      ]);
      for (const r of [ra, rb]) assert.ok([200, 204, 400, 401, 403, 409].includes(r.status), `sem 500: ${r.status} ${r.corpo.error}`);
      const { rows: [q] } = await db.query("SELECT count(*)::int AS n FROM usuarios WHERE perfil = 'admin'");
      assert.ok(q.n >= 1, 'sempre sobra um administrador');
      await db.query("UPDATE usuarios SET perfil = 'atendente' WHERE id = ANY($1)", [ids]); // a próxima rodada começa do zero
    }
    /* DELETE: o último administrador não sai */
    const c = await admin('c');
    const d = await admin('d');
    const [rc, rd] = await Promise.all([
      chamar('DELETE', `/usuarios/${d.usuario}`, c.cookie),
      chamar('DELETE', `/usuarios/${c.usuario}`, d.cookie),
    ]);
    for (const r of [rc, rd]) assert.ok(r.status !== 500, `sem 500: ${r.corpo.error}`);
    const { rows: [q] } = await db.query("SELECT count(*)::int AS n FROM usuarios WHERE perfil = 'admin'");
    assert.ok(q.n >= 1, 'sempre sobra um administrador');
  });
});
