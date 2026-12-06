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
/* Revisão de 07/12: editarPedido pede quem edita (o Atendente padrão: sem desconto, limite 0 ao reduzir o pedido) */
const ANA_EDITA = { nome: 'Ana', usuario: 'ana', perfil: 'atendente', permissoes: require('../public/compartilhado/js/permissoes.js').padraoDoAtendente(false), teto: null };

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
    await loja.salvarEntrega(original); // a taxa antes: com outra taxa, o PUT /cardapio recusa (lote 5b)
    await loja.salvarCardapio({ ...structuredClone(loja.obter().cardapio), lanchonete: original });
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
    const recusa = async (corpo, re) => assert.rejects(loja.salvarEntrega(corpo), (e) => e.status === 400 && re.test(e.message), JSON.stringify(corpo));
    await recusa({ taxaEntrega: '', tempoEntrega: '30 min' }, /^Informe a taxa de entrega\. Para frete grátis, use 0\.$/);
    await recusa({ taxaEntrega: '   ', tempoEntrega: '30 min' }, /^Informe a taxa de entrega\./);
    await recusa({ tempoEntrega: '30 min' }, /^Informe a taxa de entrega\./);
    /* Lote 5b: só reais com até 2 casas ("a5" virava frete grátis e "1.234,56" virava 1,23) */
    for (const taxa of ['abc', 'a5', '5abc', '0x10', '1.234,56', '5,555', '6,499', '7,', ',5', '1e2', 5.555, 1e-9, true, [5], { v: 5 }, Infinity, NaN]) {
      await recusa({ taxaEntrega: taxa, tempoEntrega: '30 min' }, /^Informe a taxa em reais, por exemplo 7,50\.$/);
    }
    await recusa({ taxaEntrega: -1, tempoEntrega: '30 min' }, /não pode ser negativa/);
    await recusa({ taxaEntrega: '-2,50', tempoEntrega: '30 min' }, /não pode ser negativa/);
    await recusa({ taxaEntrega: 100.01, tempoEntrega: '30 min' }, /no máximo R\$ 100,00/);
    await recusa({ taxaEntrega: '100,01', tempoEntrega: '30 min' }, /no máximo R\$ 100,00/);
    await recusa({ taxaEntrega: 5, tempoEntrega: '   ' }, /Informe o tempo estimado/);
    await recusa({ taxaEntrega: 5, tempoEntrega: 'x'.repeat(31) }, /no máximo 30 caracteres/);
    /* Lote 5b: o tempo só como texto */
    for (const tempo of [['30 min'], { a: 1 }, 12, true]) await recusa({ taxaEntrega: 5, tempoEntrega: tempo }, /^Informe o tempo estimado como texto\./);
    assert.deepEqual(await doBanco(), antes, 'nada mudou');
    /* Bordas que valem: 0 (frete grátis), -0, 100, ponto ou vírgula, espaços em volta */
    const grava = async (taxa) => (await loja.salvarEntrega({ taxaEntrega: taxa, tempoEntrega: '30 min' })).taxaEntrega;
    assert.equal(await grava(0), 0);
    assert.ok(Object.is(await grava(-0), 0), '-0 vira 0');
    assert.equal(await grava('100'), 100);
    assert.equal(await grava('100,00'), 100);
    assert.equal(await grava(' 7 '), 7);
    assert.equal(await grava('7.5'), 7.5);
    assert.equal(await grava('0,05'), 0.05);
    assert.equal(await grava(1.15), 1.15);
    /* Marcações saem do tempo, como no resto do sistema (util.texto) */
    assert.equal((await loja.salvarEntrega({ taxaEntrega: 5, tempoEntrega: '<b>30</b> min' })).tempoEntrega, 'b30/b min');
    await loja.salvarEntrega({ taxaEntrega: 7.5, tempoEntrega: '40–55 min' });
  });

  await t.test('PUT /cardapio da tela antiga com outra taxa: 409, nada é salvo', async () => {
    const antes = await doBanco();
    const recebido = structuredClone(loja.obter().cardapio);
    Object.assign(recebido.lanchonete, { taxaEntrega: 99, horario: 'Não pode salvar' });
    await assert.rejects(loja.salvarCardapio(recebido),
      (e) => e.status === 409 && e.message === 'A taxa de entrega agora fica em Configurações › Entrega. Atualize a página.');
    recebido.lanchonete.taxaEntrega = 'abc';
    await assert.rejects(loja.salvarCardapio(recebido), (e) => e.status === 409);
    assert.deepEqual(await doBanco(), antes, 'nada mudou');
    assert.notEqual(lanchonete().horario, 'Não pode salvar');
  });

  await t.test('PUT /cardapio com a mesma taxa ou sem ela: salva o resto e não mexe na taxa nem no tempo', async () => {
    const recebido = structuredClone(loja.obter().cardapio);
    Object.assign(recebido.lanchonete, { taxaEntrega: '7,50', tempoEntrega: 'Tela antiga', horario: 'Todo dia (teste)' });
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
    const e = await s.editarPedido(antigo.num, { itens: [{ id: a.id, qtd: 2 }] }, 'Ana', ANA_EDITA);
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

  await t.test('pela rota (lote 5b): taxa fora do formato 400; PUT /cardapio antigo com outra taxa 409; o painel atual (sem a taxa) salva', async () => {
    const dono = await entrarComo('dono3', 'admin');
    const r400 = await chamar('PUT', '/loja/entrega', { cookie: dono, corpo: { taxaEntrega: 'a5', tempoEntrega: '30 min' } });
    assert.deepEqual([r400.status, r400.dados.error], [400, 'Informe a taxa em reais, por exemplo 7,50.']);
    assert.equal(lanchonete().taxaEntrega, 9);
    const antigoCardapio = structuredClone(loja.obter().cardapio);
    antigoCardapio.lanchonete.taxaEntrega = 6;
    const r409 = await chamar('PUT', '/cardapio', { cookie: dono, corpo: antigoCardapio });
    assert.equal(r409.status, 409);
    assert.match(r409.dados.error, /Configurações › Entrega\. Atualize a página\./);
    /* O que public/compartilhado/js/dados.js manda agora: o cardápio sem a taxa */
    const { taxaEntrega: _t, ...semTaxa } = loja.obter().cardapio.lanchonete;
    const r = await chamar('PUT', '/cardapio', { cookie: dono, corpo: { ...structuredClone(loja.obter().cardapio), lanchonete: { ...semTaxa, horario: 'Painel atual' } } });
    assert.equal(r.status, 200);
    assert.deepEqual([lanchonete().horario, lanchonete().taxaEntrega], ['Painel atual', 9]);
  });
});
