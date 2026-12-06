// Etapa 3 · Lote 1: cardápio com "Onde aparece" (online) e "Vai para a cozinha" (cozinha).
// Padrões que mantêm o comportamento de antes (online e cozinha ligados em todos), normalização no salvarCardapio,
// cardápio do cliente sem os itens "Somente na loja" e recusa no servidor para o pedido do cliente (cardápio e QR).
// O garçom e o Lançar pedido continuam vendendo os itens "Somente na loja".
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');

/* ---------- Sem banco: a regra do montarItem ---------- */
test('cardápio: montarItem recusa "Somente na loja" só no pedido do cliente', () => {
  const { montarItem, opcoesEscolha, vaiParaCozinha, soNaLoja } = require('../src/regras');
  const cardapio = {
    adicionais: {},
    produtos: [
      { id: 1, cat: 'beb', nome: 'Refri lata', preco: 6, online: false, cozinha: false },
      { id: 2, cat: 'lan', nome: 'X-Salada', preco: 20 },
      { id: 3, cat: 'beb', nome: 'Suco', preco: 8 },
      { id: 4, cat: 'jan', nome: 'Jantinha', preco: 30, escolha: { cat: 'beb', titulo: 'Escolha a bebida' } },
    ],
  };
  assert.throws(() => montarItem(cardapio, { id: 1, qtd: 1 }, { cliente: true }), (err) => err.status === 409 && /não está mais disponível no cardápio online/.test(err.message));
  assert.equal(montarItem(cardapio, { id: 1, qtd: 2 }).qtd, 2, 'a equipe lança o item "Somente na loja"');
  assert.equal(montarItem(cardapio, { id: 2, qtd: 1 }, { cliente: true }).nome, 'X-Salada', 'item sem o campo continua no cardápio online');
  /* Escolha incluída: o cliente não escolhe um item que ele não vê */
  assert.deepEqual(opcoesEscolha(cardapio, cardapio.produtos[3], { cliente: true }).map((x) => x.id), [3]);
  assert.deepEqual(opcoesEscolha(cardapio, cardapio.produtos[3]).map((x) => x.id), [1, 3]);
  assert.throws(() => montarItem(cardapio, { id: 4, qtd: 1, escolha: 1 }, { cliente: true }), (err) => err.status === 400);
  /* Campo ausente = comportamento de antes */
  assert.equal(vaiParaCozinha(cardapio.produtos[1]), true);
  assert.equal(vaiParaCozinha(cardapio.produtos[0]), false);
  assert.equal(soNaLoja(cardapio.produtos[1]), false);
});

test('cardápio: online e cozinha no banco, no estado e nos pedidos', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const { estado } = require('../src/estado');
  /* O cardápio da loja de teste volta como estava no fim (os outros arquivos de teste usam o mesmo banco) */
  const { rows: [antes] } = await db.query('SELECT cardapio FROM loja WHERE id = 1');
  t.after(async () => { await db.query('UPDATE loja SET cardapio = $1 WHERE id = 1', [antes.cardapio]); await db.pool.end(); });

  const base = structuredClone(loja.obter().cardapio);
  const simples = base.produtos.filter((p) => !p.esgotado && !(p.tamanhos || []).length && !p.escolha);
  assert.ok(simples.length >= 3, 'o cardápio de teste tem produtos simples');
  const [normal, soLoja, semCozinha] = simples;
  /* Sem horário (a loja fica aberta no teste a qualquer hora) e com a vitrine apontando para o item "Somente na loja" */
  const vitrine = [{ titulo: 'Promoção', texto: '', src: '', produto: soLoja.id }, { titulo: 'Outra', texto: '', src: '', produto: normal.id }];
  const produtos = base.produtos.map((p) => {
    const { online: _o, cozinha: _c, ...sem } = p; // como os produtos de antes da Etapa 3
    if (p.id === soLoja.id) return { ...sem, online: false };
    if (p.id === semCozinha.id) return { ...sem, cozinha: false };
    if (p.id === normal.id) return { ...sem, online: 'sim', cozinha: 0 }; // lixo: só false desliga
    return sem;
  });
  await loja.salvarCardapio({ ...base, produtos, lanchonete: { ...base.lanchonete, abre: '', fecha: '', aberta: true, vitrine } });
  const salvo = loja.obter().cardapio;
  const doId = (id) => salvo.produtos.find((p) => p.id === id);

  await t.test('salvarCardapio normaliza: sem o campo vira true; só false desliga', () => {
    assert.equal(salvo.produtos.every((p) => typeof p.online === 'boolean' && typeof p.cozinha === 'boolean'), true);
    assert.deepEqual([doId(soLoja.id).online, doId(soLoja.id).cozinha], [false, true]);
    assert.deepEqual([doId(semCozinha.id).online, doId(semCozinha.id).cozinha], [true, false]);
    assert.deepEqual([doId(normal.id).online, doId(normal.id).cozinha], [true, true]);
    const outros = salvo.produtos.filter((p) => ![soLoja.id, semCozinha.id].includes(p.id));
    assert.ok(outros.every((p) => p.online && p.cozinha), 'os produtos existentes ficam com online e cozinha ligados (decisão do dono)');
  });

  /* GET /api/estado de mentira: devolve o que a tela receberia */
  const pedirEstado = async ({ usuario = null, tela = null } = {}) => {
    let r;
    await estado({ query: { v: '', ...(tela ? { tela } : {}) }, usuario, cliente: null, get: () => '', ip: '127.0.0.1' }, { json: (x) => { r = x; } });
    return r;
  };

  await t.test('o cliente recebe o cardápio sem os itens "Somente na loja"; a equipe recebe todos', async () => {
    const cliente = await pedirEstado();
    assert.ok(!cliente.cardapio.produtos.some((p) => p.id === soLoja.id), 'o cardápio online não tem o item "Somente na loja"');
    assert.ok(cliente.cardapio.produtos.some((p) => p.id === normal.id));
    assert.ok(!cliente.cardapio.produtos.some((p) => p.online === false), 'nenhum online:false vai ao cliente');
    assert.equal(cliente.cardapio.lanchonete.vitrine.find((v) => v.titulo === 'Promoção').produto, null, 'o banner perde o link para o item escondido');
    assert.equal(cliente.cardapio.lanchonete.vitrine.find((v) => v.titulo === 'Outra').produto, normal.id);
    assert.ok(!cliente.cardapio.produtos.some((p) => p.ficha), 'continua sem a ficha técnica');
    /* A equipe logada abrindo o cardápio do cliente (?tela=cliente) também vê como cliente */
    const testando = await pedirEstado({ usuario: { nome: 'Dono', usuario: 'dono', perfil: 'admin' }, tela: 'cliente' });
    assert.ok(!testando.cardapio.produtos.some((p) => p.id === soLoja.id));
    const garcom = await pedirEstado({ usuario: { nome: 'Leo', usuario: 'leo', perfil: 'garcom' } });
    assert.ok(garcom.cardapio.produtos.some((p) => p.id === soLoja.id && p.online === false), 'o garçom vê o item "Somente na loja"');
    assert.ok(!garcom.cardapio.produtos.some((p) => p.ficha));
    const adm = await pedirEstado({ usuario: { nome: 'Dono', usuario: 'dono', perfil: 'admin' } });
    assert.ok(adm.cardapio.produtos.some((p) => p.id === soLoja.id));
  });

  const cliente = { telefone: '17999990001', nome: 'Bia Cliente', enderecos: [] };
  await t.test('pedido do cardápio online com item "Somente na loja": 409 e nada é gravado', async () => {
    await assert.rejects(() => s.criarPedido({ modo: 'retirada', pag: 'pix', itens: [{ id: normal.id, qtd: 1 }, { id: soLoja.id, qtd: 1 }] }, { cliente }),
      (err) => err.status === 409 && new RegExp(soLoja.nome).test(err.message));
    assert.equal((await db.query('SELECT count(*)::int AS n FROM pedidos')).rows[0].n, 0);
    const ok = await s.criarPedido({ modo: 'retirada', pag: 'pix', itens: [{ id: normal.id, qtd: 1 }] }, { cliente });
    assert.equal(ok.status, 'novo', 'sem o item "Somente na loja" o pedido do cliente passa');
  });

  await t.test('pedido pelo QR da mesa com item "Somente na loja": 409 e a comanda não abre', async () => {
    await assert.rejects(() => s.lancarNaComanda(3, [{ id: soLoja.id, qtd: 1 }], { por: 'qr', nome: 'Bia', dispositivo: 'aparelho-1' }),
      (err) => err.status === 409);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM comandas')).rows[0].n, 0);
  });

  await t.test('garçom e Lançar pedido continuam lançando o item "Somente na loja"', async () => {
    await abrirGaveta(s, 0);
    const c = await s.lancarNaComanda(4, [{ id: soLoja.id, qtd: 2 }], { por: 'garcom', nome: 'Mesa da Ana', quem: 'Leo', usuario: { usuario: 'leo', perfil: 'garcom' } });
    assert.equal(c.rodadas[0].itens[0].id, soLoja.id);
    const p = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Balcão', itens: [{ id: soLoja.id, qtd: 1 }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    assert.equal(p.itens[0][0], soLoja.id);
  });
});
