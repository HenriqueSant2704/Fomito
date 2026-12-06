// Cardápio: ordenar os itens dentro da categoria (06/12).
// A ordem dos produtos é a posição no array cardapio.produtos (não há campo de ordem).
//   • Painel (cardapio.js): mover troca só os lugares dos produtos da MESMA categoria; quem muda de categoria vai
//     para o FIM da categoria de destino, na mesma ordem entre si.
//   • Servidor: PUT /cardapio grava o array na ordem em que veio (a normalização de online/cozinha não reordena) e a
//     mesma ordem sai no estado do cliente (?tela=cliente), do garçom e do administrador.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const bcrypt = require('bcryptjs');
const { zerar, pular } = require('./ajuda-banco');

/* ---------- Painel: as duas funções da ordem, copiadas do cardapio.js como estão (sem banco) ---------- */
function funcoesDoPainel() {
  const codigo = fs.readFileSync(path.join(__dirname, '..', 'public', 'painel', 'cardapio.js'), 'utf8');
  const trecho = (nome) => {
    const m = codigo.match(new RegExp(`function ${nome}\\([\\s\\S]*?\\r?\\n\\}`));
    assert.ok(m, `${nome} está em cardapio.js`);
    return m[0];
  };
  const tela = {};
  vm.runInNewContext(`${trecho('moverNaCategoria')}\n${trecho('paraOFimDaCategoria')}\n${trecho('novaCategoriaSemAdicionaisAntigos')}`, tela);
  return tela;
}
const ids = (lista) => lista.map((p) => p.id);
const daCategoria = (lista, cat) => lista.filter((p) => p.cat === cat).map((p) => p.id);

test('painel: mover o produto dentro da categoria não mexe nas outras categorias', () => {
  const { moverNaCategoria } = funcoesDoPainel();
  /* Bebidas e lanches intercalados no array, como pode acontecer depois de mover produtos entre categorias */
  const novo = () => [
    { id: 1, cat: 'beb' }, { id: 10, cat: 'lan' }, { id: 2, cat: 'beb' }, { id: 11, cat: 'lan' }, { id: 3, cat: 'beb' }, { id: 12, cat: 'lan' },
  ];
  let ps = novo();
  assert.equal(moverNaCategoria(ps, 3, 0), 0, 'último da categoria para o topo');
  assert.deepEqual(ids(ps), [3, 10, 1, 11, 2, 12], 'os lugares dos lanches (2º, 4º e 6º) não mudam');
  assert.deepEqual(daCategoria(ps, 'beb'), [3, 1, 2]);
  assert.deepEqual(daCategoria(ps, 'lan'), [10, 11, 12]);

  ps = novo();
  assert.equal(moverNaCategoria(ps, 1, 1), 1, 'descer uma posição');
  assert.deepEqual(daCategoria(ps, 'beb'), [2, 1, 3]);
  assert.deepEqual(daCategoria(ps, 'lan'), [10, 11, 12]);

  ps = novo();
  assert.equal(moverNaCategoria(ps, 10, 99), 2, 'posição além do fim vira a última');
  assert.deepEqual(daCategoria(ps, 'lan'), [11, 12, 10]);
  assert.deepEqual(daCategoria(ps, 'beb'), [1, 2, 3]);

  ps = novo();
  assert.equal(moverNaCategoria(ps, 1, -1), -1, 'o primeiro não sobe mais');
  assert.equal(moverNaCategoria(ps, 2, 1), -1, 'mesma posição: nada muda');
  assert.equal(moverNaCategoria(ps, 99, 0), -1, 'produto que não existe');
  assert.equal(moverNaCategoria(ps, 2, Number('x')), -1, 'posição inválida');
  assert.deepEqual(ids(ps), ids(novo()), 'nada mudou');
  /* Os objetos são os mesmos (nenhum campo muda; só a posição) */
  const antes = novo();
  const [a] = antes.filter((p) => p.id === 3);
  moverNaCategoria(antes, 3, 0);
  assert.equal(antes[0], a);
});

test('painel: produto que muda de categoria vai para o fim da categoria de destino', () => {
  const { paraOFimDaCategoria } = funcoesDoPainel();
  /* Cadastro do produto: o Suco de laranja (1º de Sucos) passa para Bebidas → último de Bebidas */
  const ps = [{ id: 1, cat: 'beb' }, { id: 20, cat: 'sucos' }, { id: 2, cat: 'beb' }, { id: 21, cat: 'sucos' }];
  ps[1].cat = 'beb';
  paraOFimDaCategoria(ps, [20]);
  assert.deepEqual(daCategoria(ps, 'beb'), [1, 2, 20]);
  assert.deepEqual(daCategoria(ps, 'sucos'), [21]);
});

test('painel: as exclusões do roteiro de produção dão a ordem aprovada (Porções e Bebidas sem usar as setas)', () => {
  const { paraOFimDaCategoria } = funcoesDoPainel();
  /* "Excluir categoria › Mover os produtos para": os produtos da categoria vão juntos para o fim do destino */
  const excluir = (ps, de, para) => {
    const movidos = ps.filter((p) => p.cat === de);
    movidos.forEach((p) => { p.cat = para; });
    paraOFimDaCategoria(ps, movidos.map((p) => p.id));
  };
  /* Ordem interna parecida com a da loja: cada categoria antiga em bloco, na ordem do array */
  const ps = [
    { id: 1, cat: 'promocoes' }, { id: 2, cat: 'chapa' }, { id: 3, cat: 'chapa' }, { id: 4, cat: 'brasa' }, { id: 5, cat: 'churrascos' },
    { id: 6, cat: 'porcoes' }, { id: 7, cat: 'porcoes' }, { id: 8, cat: 'especiais' }, { id: 9, cat: 'combos' }, { id: 10, cat: 'combos' },
    { id: 11, cat: 'espetos' }, { id: 12, cat: 'sucos' }, { id: 13, cat: 'refrigerantes' }, { id: 14, cat: 'refrigerantes' },
    { id: 15, cat: 'cervejas-zero' }, { id: 16, cat: 'cervejas' }, { id: 17, cat: 'energeticos' }, { id: 18, cat: 'doces' },
  ];
  /* Porções: Porções da Casa (combos) recebe Porções e depois Porções Especiais */
  excluir(ps, 'porcoes', 'combos');
  excluir(ps, 'especiais', 'combos');
  assert.deepEqual(daCategoria(ps, 'combos'), [9, 10, 6, 7, 8], 'Porções da Casa primeiro, depois Porções e Porções Especiais');
  /* Bebidas: Refrigerantes e água recebe Sucos, Energéticos, Cervejas e Cervejas zero álcool, nessa ordem */
  ['sucos', 'energeticos', 'cervejas', 'cervejas-zero'].forEach((de) => excluir(ps, de, 'refrigerantes'));
  assert.deepEqual(daCategoria(ps, 'refrigerantes'), [13, 14, 12, 17, 16, 15]);
  /* Lanches: Lanches na Chapa recebe Promoções, Brasa e Churrascos; o Hambúrguer Caseiro (promoção) fica no fim
     e o dono o leva ao topo com a posição 1º (moverNaCategoria, testado acima) */
  ['promocoes', 'brasa', 'churrascos'].forEach((de) => excluir(ps, de, 'chapa'));
  assert.deepEqual(daCategoria(ps, 'chapa'), [2, 3, 1, 4, 5]);
  assert.equal(ps.length, 18, 'nenhum produto some');
  assert.deepEqual(daCategoria(ps, 'espetos'), [11]);
  assert.deepEqual(daCategoria(ps, 'doces'), [18]);
});

test('painel: categoria nova não herda adicionais de uma categoria antiga com o mesmo id', () => {
  const { novaCategoriaSemAdicionaisAntigos } = funcoesDoPainel();
  /* Como no cardápio de produção: listas de categorias que já não existem ("lanches" com itens, "bebidas" vazia) */
  const dados = {
    categorias: [{ id: 'chapa', nome: 'Lanches' }],
    adicionais: { chapa: [{ id: 'ovo', nome: 'Ovo', preco: 4.5 }], lanches: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }], bebidas: [] },
  };
  novaCategoriaSemAdicionaisAntigos(dados, { id: 'lanches', nome: 'Lanches 2', icone: 'lanches' });
  assert.equal('lanches' in dados.adicionais, false, 'a lista antiga não passa para a categoria nova');
  assert.deepEqual(dados.categorias.map((c) => c.id), ['chapa', 'lanches']);
  assert.equal(dados.adicionais.chapa.length, 1, 'os adicionais das categorias que existem não mudam');
  assert.deepEqual(dados.adicionais.bebidas, [], 'as outras listas antigas ficam como estão');
  novaCategoriaSemAdicionaisAntigos(dados, { id: 'doces', nome: 'Doces' });
  assert.equal('doces' in dados.adicionais, false, 'sem lista antiga: nada muda');
});

/* ---------- Servidor: PUT /cardapio e o estado de cada tela ---------- */
test('servidor: PUT /cardapio grava a ordem como veio e ela sai igual para o cliente e a equipe', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const { lerSessao } = require('../src/auth');
  const app = express();
  app.use(express.json({ limit: '12mb' })); // como no server.js
  app.use(cookieParser());
  app.use('/api', lerSessao(db), require('../src/rotas'));
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
  const servidor = await new Promise((ok) => { const sv = app.listen(0, () => ok(sv)); });
  servidor.keepAliveTimeout = 1;
  const base = `http://127.0.0.1:${servidor.address().port}/api`;

  /* O cardápio da loja de teste volta como estava no fim (os outros arquivos de teste usam o mesmo banco) */
  const { rows: [antes] } = await db.query('SELECT cardapio FROM loja WHERE id = 1');
  const SUFIXO = Date.now().toString(36);
  const criados = [];
  t.after(async () => {
    await new Promise((ok) => servidor.close(ok));
    await db.query('UPDATE loja SET cardapio = $1 WHERE id = 1', [antes.cardapio]);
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
  const entrar = async (apelido, perfil) => {
    const usuario = `${apelido}_${SUFIXO}`;
    const { rows: [u] } = await db.query('INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ($1, $2, $3, $4) RETURNING id',
      [`Teste ${apelido}`, usuario, await bcrypt.hash('senha1', 10), perfil]);
    criados.push(u.id);
    const r = await chamar('POST', '/login', { corpo: { usuario, senha: 'senha1' } });
    assert.equal(r.status, 200, `login de ${perfil}`);
    return r.cookie;
  };
  const dono = await entrar('dono', 'admin');
  const garcom = await entrar('garcom', 'garcom');
  const cardapioDe = async (cookie, tela) => {
    const r = await chamar('GET', `/estado?v=${tela ? '&tela=cliente' : ''}`, { cookie });
    assert.equal(r.status, 200);
    assert.ok(r.dados.cardapio, 'o estado trouxe o cardápio');
    return r.dados.cardapio;
  };

  /* O painel manda o cardápio que recebeu (Fomito.dados). Primeiro, como está: fica normalizado */
  const inicial = await cardapioDe(dono);
  assert.equal((await chamar('PUT', '/cardapio', { cookie: dono, corpo: inicial })).status, 200);
  const normalizado = await cardapioDe(dono);
  assert.ok(normalizado.produtos.length >= 4, 'o cardápio de teste tem produtos');
  const porId = new Map(normalizado.produtos.map((p) => [p.id, p]));

  await t.test('sem login ou sem ser administrador: 401/403 e a ordem não muda', async () => {
    const trocado = { ...normalizado, produtos: [...normalizado.produtos].reverse() };
    assert.equal((await chamar('PUT', '/cardapio', { corpo: trocado })).status, 401);
    assert.equal((await chamar('PUT', '/cardapio', { cookie: garcom, corpo: trocado })).status, 403);
    assert.deepEqual(ids((await cardapioDe(dono)).produtos), ids(normalizado.produtos));
  });

  await t.test('ordem trocada: o array é gravado como veio e nenhum campo do produto muda', async () => {
    /* Inverte a ordem dos produtos de cada categoria, nos mesmos lugares (como as setas do painel fazem) */
    const ps = [...normalizado.produtos];
    [...new Set(ps.map((p) => p.cat))].forEach((cat) => {
      const lugares = ps.map((p, i) => (p.cat === cat ? i : -1)).filter((i) => i >= 0);
      const grupo = lugares.map((i) => ps[i]).reverse();
      lugares.forEach((i, k) => { ps[i] = grupo[k]; });
    });
    const esperado = ids(ps);
    const comVarios = normalizado.categorias.find((c) => daCategoria(ps, c.id).length >= 2);
    assert.ok(comVarios, 'há categoria com 2 ou mais produtos');
    assert.deepEqual(daCategoria(ps, comVarios.id), daCategoria(normalizado.produtos, comVarios.id).reverse(), 'a ordem da categoria mudou de fato');
    assert.equal((await chamar('PUT', '/cardapio', { cookie: dono, corpo: { ...normalizado, produtos: ps } })).status, 200);
    const salvo = await cardapioDe(dono);
    assert.deepEqual(ids(salvo.produtos), esperado, 'a ordem é a do PUT');
    salvo.produtos.forEach((p) => assert.deepEqual(p, porId.get(p.id), `${p.nome}: nenhum campo mudou`));
    assert.deepEqual(salvo.categorias, normalizado.categorias, 'as categorias não mudam');
    /* No banco também */
    const { rows: [banco] } = await db.query('SELECT cardapio FROM loja WHERE id = 1');
    assert.deepEqual(ids(banco.cardapio.produtos), esperado);
  });

  await t.test('a normalização de online e cozinha não muda a ordem; cliente, garçom e dono recebem a mesma ordem', async () => {
    const atual = await cardapioDe(dono);
    /* Leva o 1º para o fim; um produto "de antes da Etapa 3" (sem online e cozinha), um com lixo e um "Somente na loja" */
    const ps = [...atual.produtos.slice(1), atual.produtos[0]];
    const [semCampos, comLixo, soLoja] = [ps[0], ps[1], ps[2]];
    const enviados = ps.map((p) => {
      const { online: _o, cozinha: _c, ...sem } = p;
      if (p.id === semCampos.id) return sem;
      if (p.id === comLixo.id) return { ...sem, online: 'sim', cozinha: 0 };
      if (p.id === soLoja.id) return { ...p, online: false };
      return p;
    });
    const esperado = ids(ps);
    assert.equal((await chamar('PUT', '/cardapio', { cookie: dono, corpo: { ...atual, produtos: enviados } })).status, 200);

    const doDono = await cardapioDe(dono);
    assert.deepEqual(ids(doDono.produtos), esperado, 'o administrador recebe a ordem do PUT');
    const doId = (id) => doDono.produtos.find((p) => p.id === id);
    assert.deepEqual([doId(semCampos.id).online, doId(semCampos.id).cozinha], [true, true], 'sem o campo vira true');
    assert.deepEqual([doId(comLixo.id).online, doId(comLixo.id).cozinha], [true, true], 'só false desliga');
    assert.equal(doId(soLoja.id).online, false);

    const doGarcom = await cardapioDe(garcom);
    assert.deepEqual(ids(doGarcom.produtos), esperado, 'o garçom (e o Lançar pedido e a Frente de caixa) recebe a mesma ordem');
    const doCliente = await cardapioDe(null, 'cliente');
    assert.deepEqual(ids(doCliente.produtos), esperado.filter((id) => id !== soLoja.id), 'o cliente recebe a mesma ordem, sem o item "Somente na loja"');
    /* A equipe logada abrindo o cardápio do cliente vê a mesma ordem do cliente */
    assert.deepEqual(ids((await cardapioDe(dono, 'cliente')).produtos), ids(doCliente.produtos));
    /* Por categoria: a ordem de cada aba é a mesma nas três telas */
    doDono.categorias.forEach((c) => {
      assert.deepEqual(daCategoria(doGarcom.produtos, c.id), daCategoria(doDono.produtos, c.id), `${c.nome}: garçom`);
      assert.deepEqual(daCategoria(doCliente.produtos, c.id), daCategoria(doDono.produtos, c.id).filter((id) => id !== soLoja.id), `${c.nome}: cliente`);
    });
  });

  /* Revisão independente: a ordem do painel manda a versão que a tela conhece */
  await t.test('com a versão: grava se bater; 409 se o cardápio mudou em outro aparelho; sem a versão, grava como hoje', async () => {
    const MSG = 'O cardápio foi alterado em outro aparelho. A tela foi atualizada; repita a mudança.';
    const estadoDono = async () => (await chamar('GET', '/estado?v=', { cookie: dono })).dados;
    const ordemNoBanco = async () => ids((await db.query('SELECT cardapio FROM loja WHERE id = 1')).rows[0].cardapio.produtos);
    const { versao, cardapio } = await estadoDono();
    const original = ids(cardapio.produtos);
    const trocada = [cardapio.produtos.at(-1), ...cardapio.produtos.slice(0, -1)];

    /* Versão certa: grava, a versão sobe e não fica guardada dentro do cardápio */
    assert.equal((await chamar('PUT', '/cardapio', { cookie: dono, corpo: { ...cardapio, produtos: trocada, versao } })).status, 200);
    const depois = await estadoDono();
    assert.equal(depois.versao, versao + 1);
    assert.deepEqual(ids(depois.cardapio.produtos), ids(trocada));
    assert.equal('versao' in depois.cardapio, false, 'a versão não fica guardada no cardápio');
    assert.equal('versao' in (await db.query('SELECT cardapio FROM loja WHERE id = 1')).rows[0].cardapio, false);

    /* Versão velha (outra tela gravou antes): 409 com a mensagem, e nada muda */
    const velha = await chamar('PUT', '/cardapio', { cookie: dono, corpo: { ...cardapio, versao } });
    assert.equal(velha.status, 409);
    assert.equal(velha.dados.error, MSG);
    const igual = await estadoDono();
    assert.equal(igual.versao, versao + 1, 'a versão não sobe');
    assert.deepEqual(ids(igual.cardapio.produtos), ids(trocada));
    assert.deepEqual(await ordemNoBanco(), ids(trocada));

    /* Versão que não é número: 400 */
    assert.equal((await chamar('PUT', '/cardapio', { cookie: dono, corpo: { ...cardapio, versao: 'abc' } })).status, 400);

    /* Dois envios ao mesmo tempo com a mesma versão: um grava e o outro recebe 409 (conferido no banco, ao gravar) */
    const atual = await estadoDono();
    const [a, b] = await Promise.all([
      chamar('PUT', '/cardapio', { cookie: dono, corpo: { ...atual.cardapio, produtos: [...atual.cardapio.produtos].reverse(), versao: atual.versao } }),
      chamar('PUT', '/cardapio', { cookie: dono, corpo: { ...atual.cardapio, versao: atual.versao } }),
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    assert.equal((await estadoDono()).versao, atual.versao + 1, 'só um gravou');

    /* Sem a versão (os outros salvamentos do cardápio): grava como hoje, mesmo com a versão da tela velha */
    assert.equal((await chamar('PUT', '/cardapio', { cookie: dono, corpo: { ...cardapio } })).status, 200);
    assert.deepEqual(await ordemNoBanco(), original);
    assert.equal((await chamar('PUT', '/cardapio', { cookie: dono, corpo: { ...cardapio, versao: null } })).status, 200, 'versao null = sem versão');
    assert.deepEqual(ids((await estadoDono()).cardapio.produtos), original);
  });
});
