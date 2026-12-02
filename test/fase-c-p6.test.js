// Fase C · P6 (telas): o que o servidor passa a fazer para as telas deixarem o JSON antigo.
//   • pagamentos.daComanda no turno marcado não varre o JSON de todos os turnos (revisão da fase C);
//   • troca de nome de garçom ou motoboy com o turno marcado aberto renomeia as vendas dele no turno.
const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const TEL = '11912345678';
const CPF = '52998224725';
const SUFIXO = String(Date.now()).slice(-6);

/** Servidor de teste com as rotas de verdade; chamar(método, url, corpo) já vai com a sessão do administrador */
async function servidorDeTeste(db, t) {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const { lerSessao, lerSessaoCliente } = require('../src/auth');
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', lerSessao(db), lerSessaoCliente(db), require('../src/rotas'));
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
  const servidor = await new Promise((ok) => { const sv = app.listen(0, () => ok(sv)); });
  servidor.keepAliveTimeout = 1;
  t.after(() => new Promise((ok) => servidor.close(ok)));
  const sessao = async (perfil, nome) => {
    const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ($1, $2, 'x', $3) RETURNING id",
      [nome, `${perfil}_p6_${SUFIXO}_${Math.floor(Math.random() * 1e6)}`, perfil]);
    t.after(() => db.query('DELETE FROM usuarios WHERE id = $1', [u.id]));
    return `fomito_sessao=${jwt.sign({ id: u.id }, process.env.JWT_SECRET)}`;
  };
  const base = `http://127.0.0.1:${servidor.address().port}/api`;
  const chamar = async (metodo, url, corpo, cookie) => {
    const r = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    return { status: r.status, corpo: await r.json().catch(() => ({})) };
  };
  return { sessao, chamar };
}

test('fase C · P6: troca de nome com o turno marcado aberto e pagamentos da comanda', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const pagamentos = require('../src/caixa/pagamentos');
  const { sessao, chamar } = await servidorDeTeste(db, t);
  const admin = await sessao('admin', 'Dono');
  const LEO = `Leo ${SUFIXO}`, GIL = `Gil ${SUFIXO}`;
  const { rows: [leo] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ($1, $2, 'x', 'motoboy') RETURNING id, usuario", [LEO, `leo_${SUFIXO}`]);
  const { rows: [gil] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ($1, $2, 'x', 'garcom') RETURNING id, usuario", [GIL, `gil_${SUFIXO}`]);
  t.after(() => db.query('DELETE FROM usuarios WHERE id = ANY($1)', [[leo.id, gil.id]]));

  await abrirGaveta(s, 0, { por: 'Ana' });
  const { rows: [turno] } = await db.query('SELECT id, dados FROM caixas WHERE aberto');
  assert.equal(pagamentos.turnoNovo(turno), true);
  const pedido = async (modo, status, dados, total) => (await db.query(
    'INSERT INTO pedidos (modo, status, telefone, dados, total) VALUES ($1, $2, $3, $4, $5) RETURNING num',
    [modo, status, dados.telefone || null, { modo, itens: [], ...dados }, total])).rows[0].num;

  /* Entrega do Leo, mesa do Gil com uma parte no convênio, mesa sem convênio e uma retirada da Ana */
  const A = await pedido('entrega', 'rota', { cliente: 'João', taxa: 5, motoboy: LEO, pag: 'dinheiro' }, 35);
  await s.concluirEntrega(A, { forma: 'dinheiro', recebido: 50 }, LEO, 'motoboy');
  await s.definirConvenio(TEL, { ativo: true, cpf: CPF, limite: 0, diaFechamento: 10, empresa: 'Oficina', nome: 'Carlos' }, 'Dono');
  await db.query('INSERT INTO comandas (mesa, dados, total) VALUES (5, $1, 40)', [{ mesa: 5, rodadas: [], abertaPor: 'equipe', abertaEm: Date.now() }]);
  const comConvenio = (await s.fecharComanda(5, { pagamentos: [{ forma: 'pix', valor: 20 }, { forma: 'convenio', valor: 20, telefone: TEL }], pessoas: 2 }, GIL, 'garcom')).numero;
  await db.query('INSERT INTO comandas (mesa, dados, total) VALUES (6, $1, 12)', [{ mesa: 6, rodadas: [], abertaPor: 'equipe', abertaEm: Date.now() }]);
  const semConvenio = (await s.fecharComanda(6, { pagamentos: [{ forma: 'pix', valor: 12 }], pessoas: 1 }, GIL, 'garcom')).numero;
  const B = await pedido('local', 'pronto', { cliente: 'Balcão · Bia', pag: 'pix' }, 22);
  await s.avancarPedido(B, { de: 'pronto', forma: 'pix' }, 'Ana', 'atendente');

  await t.test('daComanda: com o turno marcado não procura a parte do convênio no JSON dos turnos antigos', async () => {
    /* Um turno antigo fechado com um "convênio" da mesma comanda no JSON: só a varredura do histórico o acharia */
    const falso = { id: 'm1-0', hora: 1, tipo: 'comanda', comanda: semConvenio, ref: `Mesa 06 · comanda #${semConvenio}`, forma: 'convenio', valor: 99, por: 'X' };
    await db.query("INSERT INTO caixas (aberto, fechado_em, dados) VALUES (false, now(), $1)", [{ abertoEm: 1, movimentos: [falso] }]);
    assert.deepEqual((await pagamentos.daComanda(db, semConvenio)).map((m) => m.valor), [99, 12], 'sem saber o turno, continua procurando no histórico');
    assert.deepEqual((await pagamentos.daComanda(db, semConvenio, { turno })).map((m) => [m.forma, m.valor]), [['pix', 12]]);
    const conv = await pagamentos.daComanda(db, comConvenio, { turno });
    assert.deepEqual(conv.map((m) => [m.forma, m.valor, m.telefone || null]), [['pix', 20, null], ['convenio', 20, TEL]], 'a parte gravada na comanda continua');
  });

  await t.test('troca de nome do motoboy e do garçom: as vendas dele no turno passam para o nome novo', async () => {
    for (const [u, perfil, novo] of [[leo, 'motoboy', `Leonardo ${SUFIXO}`], [gil, 'garcom', `Gilberto ${SUFIXO}`]]) {
      const r = await chamar('PUT', `/usuarios/${u.usuario}`, { nome: novo, usuario: u.usuario, perfil }, admin);
      assert.equal(r.status, 200, JSON.stringify(r.corpo));
    }
    const movs = await pagamentos.doTurno(db, turno.id);
    assert.deepEqual(movs.map((m) => [m.tipo, m.forma, m.por]), [
      ['entrega', 'dinheiro', `Leonardo ${SUFIXO}`],
      ['comanda', 'pix', `Gilberto ${SUFIXO}`],
      ['comanda', 'convenio', `Gilberto ${SUFIXO}`],
      ['comanda', 'pix', `Gilberto ${SUFIXO}`],
      ['balcao', 'pix', 'Ana'],
    ]);
    const { rows } = await db.query("SELECT DISTINCT usuario FROM caixa_movimentos WHERE detalhes->>'turno' = $1 ORDER BY 1", [String(turno.id)]);
    assert.deepEqual(rows.map((x) => x.usuario), ['Ana', `Gilberto ${SUFIXO}`, `Leonardo ${SUFIXO}`], 'a entrega com taxa (duas linhas) inteira');
  });

  await t.test('comanda fechada: pagamentos e correções vêm da própria comanda (só a equipe vê as correções)', async () => {
    const { comandaDaLinha, comandaDaEquipe } = s;
    const pix = (await pagamentos.daComanda(db, comConvenio, { turno })).find((m) => m.forma === 'pix');
    await s.corrigirMovimento(pix.id, { forma: 'dinheiro', recebido: 50 }, { motivo: 'Pagou em dinheiro' }, 'Ana', 'atendente');
    const { rows: [linha] } = await db.query('SELECT * FROM comandas WHERE numero = $1', [comConvenio]);
    const equipe = comandaDaEquipe(linha);
    assert.deepEqual(equipe.pagamentos, [
      { forma: 'dinheiro', valor: 20, recebido: 50, troco: 30 },
      { forma: 'convenio', valor: 20, telefone: TEL, cliente: 'Carlos' },
    ], 'o mesmo que o caixa do dia mostra');
    assert.deepEqual(equipe.correcoes.map((c) => [c.por, c.motivo, c.antes, c.depois]),
      [['Ana', 'Pagou em dinheiro', { forma: 'pix', valor: 20 }, { forma: 'dinheiro', valor: 20 }]]);
    assert.equal(typeof equipe.correcoes[0].em, 'number');
    assert.equal('correcoes' in comandaDaLinha(linha), false, 'o cliente não recebe quem corrigiu nem o motivo');
  });
});
