// Etapa 5 · lote 5: taxa de entrega única e aba Entrega (Configurações).
//   • PUT /loja/entrega (loja.salvarEntrega, só o administrador) grava a taxa (em reais, como antes) e o tempo
//     estimado em cardapio.lanchonete e sobe a versão; recusa taxa vazia, negativa ou acima de R$ 100,00 e tempo vazio ou longo.
//   • PUT /cardapio (tela antiga) não sobrescreve mais a taxa nem o tempo.
//   • criarPedido aceita taxaVista: diferente da taxa atual → 409 (codigo "taxa_mudou"), antes de gravar ou cobrar;
//     sem o campo (tela antiga), aceita. O pedido guarda a taxa da época em dados.taxa.
const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');

test('etapa 5 · taxa de entrega única', { skip: pular }, async (t) => {
  const db = await zerar({ lojaNova: true });
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const original = structuredClone(loja.obter().cardapio.lanchonete);
  await abrirGaveta(s, 0);
  const { cardapio } = loja.obter();
  const [a] = cardapio.produtos.filter((p) => !p.esgotado && !(p.tamanhos || []).length && !p.escolha?.cat);
  const entrega = { painel: true, modo: 'entrega', cliente: 'Lucas', telefone: '17992319542', rua: 'Rua 6', numero: '10', bairro: 'Centro', pag: 'pix', itens: [{ id: a.id, qtd: 1 }] };
  const quantos = async () => (await db.query('SELECT count(*)::int AS n FROM pedidos')).rows[0].n;
  const lanchonete = () => loja.obter().cardapio.lanchonete;
  const doBanco = async () => (await db.query("SELECT cardapio->'lanchonete' AS l, versao FROM loja WHERE id = 1")).rows[0];

  /* Servidor de teste com as rotas de verdade (sessão da equipe) */
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const { lerSessao } = require('../src/auth');
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', lerSessao(db), require('../src/rotas'));
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message, ...(err.codigo ? { codigo: err.codigo } : {}) }));
  const servidor = await new Promise((ok) => { const sv = app.listen(0, () => ok(sv)); });
  servidor.keepAliveTimeout = 1;
  const base = `http://127.0.0.1:${servidor.address().port}/api`;
  const SUFIXO = Date.now().toString(36);
  const criados = [];
  t.after(async () => {
    await new Promise((ok) => servidor.close(ok));
    /* A loja volta como estava (o banco de teste é usado pelos outros arquivos) */
    await loja.salvarCardapio({ ...structuredClone(loja.obter().cardapio), lanchonete: original });
    await loja.salvarEntrega(original);
    if (criados.length) await db.query('DELETE FROM usuarios WHERE id = ANY($1)', [criados]);
    await db.pool.end();
  });
  const chamar = async (metodo, url, { cookie, corpo } = {}) => {
    const r = await fetch(base + url, {
      method: metodo,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const novo = r.headers.getSetCookie().find((c) => c.startsWith('fomito_sessao='));
    return { status: r.status, dados: await r.json().catch(() => ({})), cookie: novo ? novo.split(';')[0] : null };
  };
  const entrarComo = async (apelido, perfil) => {
    const usuario = `${apelido}_${SUFIXO}`;
    const { rows: [u] } = await db.query('INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ($1, $2, $3, $4) RETURNING id',
      [`Teste ${apelido}`, usuario, await bcrypt.hash('senha1', 4), perfil]);
    criados.push(u.id);
    const r = await chamar('POST', '/login', { corpo: { usuario, senha: 'senha1' } });
    assert.equal(r.status, 200);
    return r.cookie;
  };

  await t.test('PUT /loja/entrega: só o administrador', async () => {
    const atendente = await entrarComo('ana', 'atendente');
    const dono = await entrarComo('dono', 'admin');
    const antes = await doBanco();
    assert.equal((await chamar('PUT', '/loja/entrega', { corpo: { taxaEntrega: 1, tempoEntrega: '10 min' } })).status, 401, 'sem login');
    const r403 = await chamar('PUT', '/loja/entrega', { cookie: atendente, corpo: { taxaEntrega: 1, tempoEntrega: '10 min' } });
    assert.equal(r403.status, 403, 'atendente');
    assert.deepEqual(await doBanco(), antes, 'nada mudou');
    const r = await chamar('PUT', '/loja/entrega', { cookie: dono, corpo: { taxaEntrega: '7,50', tempoEntrega: '  40–55 min ' } });
    assert.equal(r.status, 200);
    assert.deepEqual([r.dados.taxaEntrega, r.dados.tempoEntrega], [7.5, '40–55 min']);
    const depois = await doBanco();
    assert.equal(depois.versao, antes.versao + 1, 'a versão sobe (as telas abertas buscam de novo)');
    assert.equal(r.dados.versao, depois.versao);
    assert.deepEqual([depois.l.taxaEntrega, depois.l.tempoEntrega], [7.5, '40–55 min'], 'no banco');
    assert.deepEqual([lanchonete().taxaEntrega, lanchonete().tempoEntrega], [7.5, '40–55 min'], 'na memória');
    assert.equal(depois.l.nome, antes.l.nome, 'o resto da loja fica como estava');
  });

  await t.test('validações da taxa e do tempo', async () => {
    const antes = await doBanco();
    const recusa = async (corpo, re) => assert.rejects(loja.salvarEntrega(corpo), (e) => e.status === 400 && re.test(e.message));
    await recusa({ taxaEntrega: '', tempoEntrega: '30 min' }, /Informe a taxa de entrega\. Para frete grátis, use 0\./);
    await recusa({ tempoEntrega: '30 min' }, /Informe a taxa/);
    await recusa({ taxaEntrega: 'abc', tempoEntrega: '30 min' }, /Informe a taxa/);
    await recusa({ taxaEntrega: true, tempoEntrega: '30 min' }, /Informe a taxa/);
    await recusa({ taxaEntrega: -1, tempoEntrega: '30 min' }, /não pode ser negativa/);
    await recusa({ taxaEntrega: 100.01, tempoEntrega: '30 min' }, /no máximo R\$ 100,00/);
    await recusa({ taxaEntrega: 5, tempoEntrega: '   ' }, /Informe o tempo estimado/);
    await recusa({ taxaEntrega: 5, tempoEntrega: 'x'.repeat(31) }, /no máximo 30 caracteres/);
    assert.deepEqual(await doBanco(), antes, 'nada mudou');
    /* Bordas que valem: 0 (frete grátis), 100 e centavos arredondados */
    assert.equal((await loja.salvarEntrega({ taxaEntrega: 0, tempoEntrega: '30 min' })).taxaEntrega, 0);
    assert.equal((await loja.salvarEntrega({ taxaEntrega: '100', tempoEntrega: '30 min' })).taxaEntrega, 100);
    assert.equal((await loja.salvarEntrega({ taxaEntrega: '6,499', tempoEntrega: '30 min' })).taxaEntrega, 6.5);
    await loja.salvarEntrega({ taxaEntrega: 7.5, tempoEntrega: '40–55 min' });
  });

  await t.test('PUT /cardapio da tela antiga não sobrescreve a taxa nem o tempo', async () => {
    const recebido = structuredClone(loja.obter().cardapio);
    Object.assign(recebido.lanchonete, { taxaEntrega: 99, tempoEntrega: 'Tela antiga', horario: 'Todo dia (teste)' });
    await loja.salvarCardapio(recebido);
    assert.equal(lanchonete().horario, 'Todo dia (teste)', 'o resto da loja foi salvo');
    assert.deepEqual([lanchonete().taxaEntrega, lanchonete().tempoEntrega], [7.5, '40–55 min']);
    const { l } = await doBanco();
    assert.deepEqual([l.taxaEntrega, l.tempoEntrega], [7.5, '40–55 min']);
    /* Sem os campos (tela que não manda a loja inteira): também ficam */
    const semCampos = structuredClone(loja.obter().cardapio);
    delete semCampos.lanchonete.taxaEntrega;
    delete semCampos.lanchonete.tempoEntrega;
    await loja.salvarCardapio(semCampos);
    assert.deepEqual([lanchonete().taxaEntrega, lanchonete().tempoEntrega], [7.5, '40–55 min']);
  });

  let antigo;
  await t.test('taxaVista igual: aceita e o pedido guarda a taxa', async () => {
    antigo = await s.criarPedido({ ...entrega, taxaVista: 7.5 }, { equipe: true, por: 'Ana' });
    assert.equal(antigo.taxa, 7.5);
    assert.equal(antigo.total, Math.round((a.preco + 7.5) * 100) / 100);
    /* Como texto com vírgula, também confere */
    const p = await s.criarPedido({ ...entrega, taxaVista: '7,50' }, { equipe: true, por: 'Ana' });
    assert.equal(p.taxa, 7.5);
  });

  await t.test('taxaVista diferente: 409 antes de gravar, com a taxa nova na mensagem', async () => {
    const n = await quantos();
    await assert.rejects(s.criarPedido({ ...entrega, taxaVista: 6 }, { equipe: true, por: 'Ana' }),
      (e) => e.status === 409 && e.codigo === 'taxa_mudou' && e.message === 'A taxa de entrega mudou para R$ 7,50. Confira o pedido e confirme novamente.');
    await assert.rejects(s.criarPedido({ ...entrega, taxaVista: 'abc' }, { equipe: true, por: 'Ana' }), (e) => e.status === 409);
    assert.equal(await quantos(), n, 'nenhum pedido foi gravado');
  });

  await t.test('taxaVista diferente com "Já foi pago": nada entra no caixa', async () => {
    const n = await quantos();
    const movs = async () => (await db.query('SELECT count(*)::int AS n FROM caixa_movimentos')).rows[0].n;
    const m = await movs();
    await assert.rejects(s.criarPedido({ ...entrega, taxaVista: 6, pagoAntes: { forma: 'pix' } }, { equipe: true, por: 'Ana', perfil: 'atendente' }), (e) => e.status === 409);
    assert.equal(await quantos(), n);
    assert.equal(await movs(), m, 'nenhum lançamento no caixa');
  });

  await t.test('sem taxaVista (tela antiga): aceita com a taxa atual', async () => {
    const p = await s.criarPedido({ ...entrega }, { equipe: true, por: 'Ana' });
    assert.equal(p.taxa, 7.5);
    const nulo = await s.criarPedido({ ...entrega, taxaVista: null }, { equipe: true, por: 'Ana' });
    assert.equal(nulo.taxa, 7.5);
  });

  await t.test('retirada e balcão ignoram a taxaVista', async () => {
    const p = await s.criarPedido({ painel: true, modo: 'local', cliente: 'Zé', itens: [{ id: a.id, qtd: 1 }], taxaVista: 3 }, { equipe: true, por: 'Ana' });
    assert.equal(p.taxa, 0);
  });

  await t.test('frete grátis: a mensagem diz que a entrega passou a ser grátis', async () => {
    await loja.salvarEntrega({ taxaEntrega: 0, tempoEntrega: '40–55 min' });
    await assert.rejects(s.criarPedido({ ...entrega, taxaVista: 7.5 }, { equipe: true, por: 'Ana' }),
      (e) => e.status === 409 && e.message === 'A entrega passou a ser grátis. Confira o pedido e confirme novamente.');
    const p = await s.criarPedido({ ...entrega, taxaVista: 0 }, { equipe: true, por: 'Ana' });
    assert.equal(p.taxa, 0);
    assert.equal(p.total, a.preco);
  });

  await t.test('pedido antigo mantém a taxa da época (inclusive ao editar)', async () => {
    await loja.salvarEntrega({ taxaEntrega: 9, tempoEntrega: '40–55 min' });
    const { rows: [linha] } = await db.query('SELECT total, dados FROM pedidos WHERE num = $1', [antigo.num]);
    assert.equal(linha.dados.taxa, 7.5);
    assert.equal(Number(linha.total), antigo.total);
    const e = await s.editarPedido(antigo.num, { itens: [{ id: a.id, qtd: 2 }] }, 'Ana');
    assert.equal(e.total, Math.round((a.preco * 2 + 7.5) * 100) / 100, 'a edição usa a taxa que o pedido já tinha');
  });

  await t.test('pela rota: 409 com o código, para a tela atualizar o total', async () => {
    const dono = await entrarComo('dono2', 'admin');
    const r = await chamar('POST', '/pedidos', { cookie: dono, corpo: { ...entrega, taxaVista: 7.5 } });
    assert.equal(r.status, 409);
    assert.equal(r.dados.codigo, 'taxa_mudou');
    assert.match(r.dados.error, /R\$ 9,00/);
    const ok = await chamar('POST', '/pedidos', { cookie: dono, corpo: { ...entrega, taxaVista: 9 } });
    assert.equal(ok.status, 200);
    assert.equal(ok.dados.taxa, 9);
  });
});
