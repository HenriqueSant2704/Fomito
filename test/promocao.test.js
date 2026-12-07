// Promoção no produto (decisão do dono, 07/12; PLANO seção 26):
//   • O produto tem o botão "Promoção"; ligado, o "Preço promocional" (um por tamanho, quando tem tamanhos). O servidor cobra
//     o promocional em todo lugar (cliente, QR da mesa, garçom, Lançar pedido) e ignora o preço mandado pela tela. Adicionais
//     com o preço normal. Desligar volta ao normal na hora; pedido já feito guarda o preço dele. O item leva a marca promo.
//   • Validação no servidor: maior que zero, menor que o normal e, ligado, pelo menos um preço promocional.
//   • A categoria "Promoções" é automática: não é gravada, aparece primeiro só com item em promoção e não pode ser criada
//     nem renomeada à mão (a comum que já existia, da carga de 28/11, continua).
//   • Telas (dados.js e o trecho da sacola do cliente.js num node:vm): de/por no cliente, etiqueta e preço de agora na equipe.
//   • Cozinha: o item sem o preço e sem a marca da promoção.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const bcrypt = require('bcryptjs');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');
const { chave } = require('./ajuda-frente');
const promocao = require('../public/compartilhado/js/promocao.js');

const PUBLIC = path.join(__dirname, '..', 'public');
const ler = (rel) => fs.readFileSync(path.join(PUBLIC, rel), 'utf8');
const ID = promocao.ID_CATEGORIA;

/* Um cardápio pequeno: lanche em promoção (20,00 → 14,99) com adicional de 2,50, suco por tamanho (300 ml em promoção,
   1 litro sem) e água sem promoção */
const CARDAPIO = () => ({
  categorias: [{ id: 'lanchesp', nome: 'Lanches P' }, { id: 'bebidasp', nome: 'Bebidas P' }],
  adicionais: { lanchesp: [{ id: 'bacon', nome: 'Bacon', preco: 2.5 }] },
  produtos: [
    { id: 9001, cat: 'bebidasp', nome: 'Suco P', preco: 8, ingredientes: [], fotos: [], promo: true, tamanhos: [{ id: 't300', nome: '300 ml', preco: 8, precoPromo: 6.5 }, { id: 't1l', nome: '1 litro', preco: 18 }] },
    { id: 9002, cat: 'lanchesp', nome: 'Lanche P', preco: 20, ingredientes: [], fotos: [], promo: true, precoPromo: 14.99 },
    { id: 9003, cat: 'bebidasp', nome: 'Água P', preco: 4, ingredientes: [], fotos: [] },
    { id: 9004, cat: 'lanchesp', nome: 'Lanche Q', preco: 30, ingredientes: [], fotos: [], promo: true, precoPromo: 25 },
  ],
});

/* ---------- Sem banco: as regras (promocao.js e regras.js) ---------- */
test('promoção: o preço que vale, a validação e o nome reservado (promocao.js)', () => {
  const [suco, lanche, agua] = CARDAPIO().produtos;
  assert.equal(promocao.preco(lanche), 14.99);
  assert.equal(promocao.preco({ ...lanche, promo: false }), 20, 'desligada: o normal, mesmo com o campo guardado');
  assert.equal(promocao.preco(suco, 't300'), 6.5);
  assert.equal(promocao.preco(suco, 't1l'), 18, 'tamanho sem preço promocional: o normal');
  assert.equal(promocao.preco(agua), 4);
  assert.deepEqual([promocao.emPromocao(suco), promocao.emPromocao(lanche), promocao.emPromocao(agua)], [true, true, false]);
  assert.equal(promocao.emPromocao({ ...suco, tamanhos: suco.tamanhos.map(({ precoPromo: _p, ...t }) => t) }), false, 'nenhum tamanho com preço: fora de Promoções');
  /* Validação (a mesma do painel e do servidor) */
  assert.equal(promocao.conferir(lanche), null);
  assert.equal(promocao.conferir({ ...lanche, promo: false, precoPromo: 99 }), null, 'desligada: não confere');
  assert.match(promocao.conferir({ ...lanche, precoPromo: 20 }), /precisa ser menor que o preço normal \(R\$ 20,00\)/);
  assert.match(promocao.conferir({ ...lanche, precoPromo: 25 }), /menor que o preço normal/);
  assert.match(promocao.conferir({ ...lanche, precoPromo: 0 }), /maior que zero/);
  assert.match(promocao.conferir({ ...lanche, precoPromo: -1 }), /maior que zero/);
  assert.match(promocao.conferir({ ...lanche, precoPromo: null }), /^Promoção ligada: informe o preço promocional/);
  assert.match(promocao.conferir({ ...suco, tamanhos: [{ ...suco.tamanhos[0], precoPromo: 8 }, suco.tamanhos[1]] }), /tamanho 300 ml precisa ser menor/);
  assert.match(promocao.conferir({ ...suco, tamanhos: suco.tamanhos.map(({ precoPromo: _p, ...t }) => t) }), /pelo menos um tamanho/);
  /* Centavos que quebram: 19,999 arredonda para 20,00 e não é menor */
  assert.match(promocao.conferir({ ...lanche, precoPromo: 19.999 }), /menor que o preço normal/);
  assert.equal(promocao.conferir({ ...lanche, precoPromo: 19.99 }), null);
  for (const n of ['Promoções', 'promocoes', ' PROMOÇÃO ', 'Promoçoes']) assert.equal(promocao.nomeReservado(n), true, n);
  for (const n of ['Promo da casa', 'Lanches', 'Promoções da semana']) assert.equal(promocao.nomeReservado(n), false, n);
});

test('promoção: montarItem cobra o promocional, adicionais com o normal, e ignora o preço da tela', () => {
  const { montarItem, montarItens, somaItens, itemDoPedido } = require('../src/regras');
  const cardapio = CARDAPIO();
  /* 14,99 × 3 com 1 bacon (2,50) em cada: 17,49 a unidade e 52,47 no total */
  const lanche = montarItem(cardapio, { id: 9002, qtd: 3, extras: ['bacon'], preco: 0.01, precoPromo: 0.01 });
  assert.equal(lanche.preco, 17.49);
  assert.equal(lanche.promo, true);
  const itens = montarItens(cardapio, [{ id: 9002, qtd: 3, extras: ['bacon'] }, { id: 9001, qtd: 2, tam: 't300' }, { id: 9001, qtd: 1, tam: 't1l', preco: 1 }, { id: 9003, qtd: 1, preco: 0 }]);
  assert.deepEqual(itens.map((i) => [i.nome, i.preco, !!i.promo]), [['Lanche P', 17.49, true], ['Suco P 300 ml', 6.5, true], ['Suco P 1 litro', 18, false], ['Água P', 4, false]]);
  assert.equal(somaItens(itens), 87.47, '52,47 + 13,00 + 18,00 + 4,00');
  /* No formato do pedido: a 8ª posição marca a promoção; sem promoção, como antes */
  assert.deepEqual(itemDoPedido(itens[1]), [9001, 2, [], '', 6.5, 'Suco P 300 ml', null, 1]);
  assert.deepEqual(itemDoPedido(itens[2]), [9001, 1, [], '', 18, 'Suco P 1 litro']);
  /* Desligada: volta ao normal na hora */
  const desligado = CARDAPIO();
  desligado.produtos[1].promo = false;
  assert.equal(montarItem(desligado, { id: 9002, qtd: 1 }).preco, 20);
  assert.equal(montarItem(desligado, { id: 9002, qtd: 1 }).promo, undefined);
});

/* ---------- Com o banco e as rotas de verdade ---------- */
test('promoção no servidor: pedidos, mesa, validação e a categoria automática', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const permissoes = require('../src/permissoes');
  const { estado } = require('../src/estado');
  /* O cardápio da loja de teste volta como estava no fim (os outros arquivos de teste usam o mesmo banco) */
  const { rows: [antes] } = await db.query('SELECT cardapio FROM loja WHERE id = 1');
  const criados = [];
  const { subir } = require('./ajuda-servidor');
  const sv = await subir(db);
  t.after(async () => {
    await sv.fechar();
    await db.query('UPDATE loja SET cardapio = $1 WHERE id = 1', [antes.cardapio]);
    if (criados.length) await db.query('DELETE FROM usuarios WHERE id = ANY($1)', [criados]);
    await db.pool.end();
  });

  /* Os produtos de teste entram no fim do cardápio da loja, com a loja aberta a qualquer hora */
  const base = structuredClone(loja.obter().cardapio);
  const meu = CARDAPIO();
  /* Um refrigerante que não vai para a cozinha (venda direta na Frente de caixa e acréscimo na retirada), em promoção */
  meu.produtos.push({ id: 9005, cat: 'bebidasp', nome: 'Refri P', preco: 6, ingredientes: [], fotos: [], cozinha: false, promo: true, precoPromo: 4.99 });
  const cardapioCom = (mudar = (p) => p) => ({
    ...base,
    categorias: [...base.categorias, ...meu.categorias],
    adicionais: { ...base.adicionais, ...meu.adicionais },
    produtos: [...base.produtos.filter((p) => !String(p.id).startsWith('900')), ...meu.produtos.map((p) => mudar(structuredClone(p)))],
    lanchonete: { ...base.lanchonete, abre: '', fecha: '', aberta: true },
  });
  await loja.salvarCardapio(cardapioCom());
  const salvo = () => loja.obter().cardapio;
  const doId = (id) => salvo().produtos.find((p) => p.id === id);
  await abrirGaveta(s, 0);

  const SUFIXO = Date.now().toString(36);
  const entrarComo = async (apelido, perfil) => {
    const usuario = `${apelido}_${SUFIXO}`;
    const { rows: [u] } = await db.query('INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ($1, $2, $3, $4) RETURNING id',
      [`Teste ${apelido}`, usuario, await bcrypt.hash('senha1', 4), perfil]);
    criados.push(u.id);
    const r = await sv.chamar('POST', '/api/login', { corpo: { usuario, senha: 'senha1' }, headers: { 'X-Forwarded-For': `10.8.${criados.length}.1` } });
    assert.equal(r.status, 200);
    return require('./ajuda-servidor').cookieDe(r.setCookie);
  };
  const chamar = (metodo, url, cookie, corpo) => sv.chamar(metodo, `/api${url}`, { corpo, cookie, headers: { 'X-Forwarded-For': '10.8.0.9' } });

  await t.test('salvarCardapio guarda a promoção e a categoria automática não é gravada', () => {
    assert.deepEqual([doId(9002).promo, doId(9002).precoPromo], [true, 14.99]);
    assert.deepEqual(doId(9001).tamanhos.map((x) => x.precoPromo), [6.5, undefined]);
    assert.equal(doId(9003).promo, undefined);
    assert.ok(!salvo().categorias.some((c) => c.id === ID || c.automatica), 'a automática não fica no cardápio');
    /* Montada na hora de mostrar: em primeiro, com os itens na ordem do cardápio (categorias e posição) */
    const cats = promocao.categorias(salvo().categorias, salvo().produtos);
    assert.equal(cats[0].id, ID);
    assert.equal(cats[0].nome, 'Promoções');
    const ids = promocao.produtosDaCategoria(ID, salvo().produtos, salvo().categorias).map((p) => p.id);
    assert.deepEqual(ids.filter((id) => id >= 9000), [9002, 9004, 9001, 9005], 'Lanches P vem antes de Bebidas P, como no cardápio');
  });

  await t.test('pedido do cliente: promocional, por tamanho, adicionais com o normal e a marca no item', async () => {
    const cliente = { telefone: '17999990077', nome: 'Bia Promo', enderecos: [] };
    const p = await s.criarPedido({ modo: 'retirada', pag: 'pix', itens: [[9002, 3, ['bacon'], '', [], null, null], [9001, 2, [], '', [], null, 't300'], [9001, 1, [], '', [], null, 't1l']] }, { cliente });
    assert.equal(p.total, 83.47, '14,99 × 3 + 2,50 × 3 = 52,47; 6,50 × 2 = 13,00; 18,00');
    assert.deepEqual(p.itens.map((i) => [i[4], i[7] ?? 0]), [[17.49, 1], [6.5, 1], [18, 0]]);
    const { rows: [linha] } = await db.query('SELECT total, dados FROM pedidos WHERE num = $1', [p.num]);
    assert.equal(Number(linha.total), 83.47);
  });

  await t.test('QR da mesa, garçom e Lançar pedido: o mesmo preço promocional', async () => {
    const qr = await s.lancarNaComanda(3, [{ id: 9002, qtd: 1 }], { por: 'qr', nome: 'Bia', dispositivo: 'aparelho-promo' });
    assert.deepEqual(qr.rodadas.at(-1).itens.map((i) => [i.preco, i.promo]), [[14.99, true]]);
    const garcom = await s.lancarNaComanda(4, [{ id: 9002, qtd: 2, extras: ['bacon', 'bacon'] }, { id: 9001, qtd: 1, tam: 't300' }], { por: 'garcom', nome: 'Mesa da Ana', quem: 'Leo', usuario: { usuario: 'leo', perfil: 'garcom' } });
    const itens = garcom.rodadas.flatMap((r) => r.itens);
    assert.deepEqual(itens.map((i) => [i.nome, i.preco]).sort(), [['Lanche P', 19.99], ['Suco P 300 ml', 6.5]], '14,99 + 2 × 2,50');
    const painel = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Balcão', itens: [{ id: 9002, qtd: 1 }, { id: 9003, qtd: 1 }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    assert.deepEqual(painel.itens.map((i) => i[4]), [14.99, 4]);
    assert.equal(painel.total, 18.99);
  });

  await t.test('pela rota: o servidor ignora o preço que a tela manda', async () => {
    const dono = await entrarComo('donopromo', 'admin');
    const r = await chamar('POST', '/pedidos', dono, { painel: true, modo: 'local', cliente: 'Balcão', itens: [{ id: 9002, qtd: 1, preco: 0.01, precoPromo: 0.01, promo: true }, { id: 9003, qtd: 2, preco: 0.01, promo: true }] });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(r.json.itens.map((i) => [i[4], i[7] ?? 0]), [[14.99, 1], [4, 0]]);
    assert.equal(r.json.total, 22.99);
  });

  await t.test('subtotal visto (revisão): igual grava; diferente dá 409 "preco_mudou" sem gravar; sem o campo grava', async () => {
    const quantos = async () => (await db.query('SELECT (SELECT count(*) FROM pedidos)::int AS p, (SELECT count(*) FROM comandas)::int AS c')).rows[0];
    const cliente = { telefone: '17999990078', nome: 'Caio Promo', enderecos: [] };
    const retirada = (extra) => ({ modo: 'retirada', pag: 'pix', itens: [[9002, 3, ['bacon'], '', [], null, null]], ...extra });
    /* Igual (em centavos, também como texto): grava */
    const ok = await s.criarPedido(retirada({ subtotalVisto: 52.47 }), { cliente });
    assert.equal(ok.total, 52.47);
    assert.equal((await s.criarPedido(retirada({ subtotalVisto: '52,47' }), { cliente })).total, 52.47);
    /* A tela mostrou o preço de antes (a promoção foi desligada ou ligada com o finalizar aberto): 409 e nada gravado */
    const antes = await quantos();
    await assert.rejects(s.criarPedido(retirada({ subtotalVisto: 67.5 }), { cliente }),
      (e) => e.status === 409 && e.codigo === 'preco_mudou' && e.message === 'O preço de um item mudou: o valor dos itens agora é R$ 52,47. Confira o pedido e confirme novamente.');
    await assert.rejects(s.criarPedido({ ...retirada({ subtotalVisto: 52.46 }), modo: 'entrega', enderecoId: 1 }, { cliente: { ...cliente, enderecos: [{ id: 1, rua: 'Rua 6', numero: '10', bairro: 'Centro' }] } }),
      (e) => e.status === 409 && e.codigo === 'preco_mudou', 'a entrega também confere (1 centavo de diferença)');
    /* Mesa pelo QR: o mesmo 409, sem abrir comanda nem rodada */
    await assert.rejects(s.lancarNaComanda(6, [{ id: 9002, qtd: 1 }], { por: 'qr', nome: 'Caio', dispositivo: 'aparelho-caio', subtotalVisto: 20 }), (e) => e.status === 409 && e.codigo === 'preco_mudou');
    assert.deepEqual(await quantos(), antes, 'nada foi gravado');
    const mesa = await s.lancarNaComanda(6, [{ id: 9002, qtd: 1 }], { por: 'qr', nome: 'Caio', dispositivo: 'aparelho-caio', subtotalVisto: 14.99 });
    assert.equal(mesa.rodadas.at(-1).itens[0].preco, 14.99);
    /* Sem o campo (tela antiga em cache): grava como antes */
    assert.equal((await s.criarPedido(retirada({}), { cliente })).total, 52.47);
    /* Pela rota: o 409 chega com o código, para a tela atualizar o total */
    const dono = await entrarComo('donovisto', 'admin');
    const r = await chamar('POST', '/pedidos', dono, { painel: true, modo: 'local', cliente: 'Balcão', itens: [{ id: 9002, qtd: 1 }], subtotalVisto: 20 });
    assert.equal(r.status, 409);
    assert.match(r.json.error, /^O preço de um item mudou: o valor dos itens agora é R\$\s14,99\./); // o src/server.js manda junto o codigo
  });

  await t.test('editar pedido, venda na Frente de caixa e acréscimo na retirada: o preço promocional e a marca na 8ª posição', async () => {
    const ANA = { nome: 'Ana', usuario: 'ana', perfil: 'atendente', permissoes: require('../public/compartilhado/js/permissoes.js').padraoDoAtendente(false), teto: null };
    const pedido = async (num) => s.pedidoDaLinha((await db.query('SELECT * FROM pedidos WHERE num = $1', [num])).rows[0]);
    /* Editar pedido (ainda em Novos): o item de antes e o novo, os dois com o promocional */
    const p = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Edita', itens: [{ id: 9003, qtd: 1 }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    const e = await s.editarPedido(p.num, { itens: [{ id: 9003, qtd: 1 }, { id: 9002, qtd: 2, extras: ['bacon'] }, { id: 9005, qtd: 1 }] }, 'Ana', ANA);
    assert.deepEqual(e.itens.map((i) => [i[0], i[4], i[7] ?? 0]), [[9003, 4, 0], [9002, 17.49, 1], [9005, 4.99, 1]]);
    assert.equal(e.total, 43.97, '4,00 + 17,49 × 2 + 4,99');
    /* Venda direta na Frente de caixa (item que não vai para a cozinha) */
    const v = await s.venderNaFrente({ chave: chave(), itens: [{ id: 9005, qtd: 3 }], pagamentos: [{ forma: 'pix', valor: 14.97 }] }, 'Ana', 'atendente', ANA);
    const vendida = await pedido(v.num);
    assert.deepEqual(vendida.itens.map((i) => [i[0], i[4], i[7] ?? 0]), [[9005, 4.99, 1]]);
    assert.equal(Number(vendida.total), 14.97, '4,99 × 3');
    /* Acréscimo numa retirada não paga */
    const ret = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Retirada', itens: [{ id: 9002, qtd: 1 }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    await s.reservarRecebimento({ pedido: ret.num }, ANA);
    const a = await s.acrescentarNaRetirada(ret.num, { itens: [{ id: 9005, qtd: 2 }], chave: chave() }, 'Ana', ANA);
    assert.deepEqual(a.itens.map((i) => [i[0], i[4], i[7] ?? 0]), [[9002, 14.99, 1], [9005, 4.99, 1]]);
    assert.equal(a.total, 24.97, '14,99 + 4,99 × 2');
  });

  await t.test('editar pedido já enviado (decisão do Lucas, 07/12): o que não foi mexido mantém o preço com que foi pedido', async () => {
    const ANA = { nome: 'Ana', usuario: 'ana', perfil: 'atendente', permissoes: require('../public/compartilhado/js/permissoes.js').padraoDoAtendente(false), teto: null };
    const linhas = (p) => p.itens.map((i) => [i[0], i[1], i[4], i[7] ?? 0]);
    const p = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Mantém', itens: [{ id: 9002, qtd: 1 }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    assert.deepEqual(linhas(p), [[9002, 1, 14.99, 1]]);
    await loja.salvarCardapio(cardapioCom((x) => (x.id === 9002 ? { ...x, promo: false } : x))); // a promoção foi desligada
    /* Acrescentou uma bebida: o lanche continua a 14,99; a água entra no preço de agora */
    let e = await s.editarPedido(p.num, { itens: [{ id: 9002, qtd: 1 }, { id: 9003, qtd: 1 }] }, 'Ana', ANA);
    assert.deepEqual(linhas(e), [[9002, 1, 14.99, 1], [9003, 1, 4, 0]]);
    assert.equal(e.total, 18.99);
    /* O lanche passou de 1 para 2: 1 a 14,99 (o do pedido) e 1 ao preço de agora, numa linha separada */
    e = await s.editarPedido(p.num, { itens: [{ id: 9002, qtd: 2 }, { id: 9003, qtd: 1 }] }, 'Ana', ANA);
    assert.deepEqual(linhas(e), [[9002, 1, 14.99, 1], [9002, 1, 20, 0], [9003, 1, 4, 0]]);
    assert.equal(e.total, 38.99);
    /* Mudou o adicional: a composição é outra, entra no preço de agora (20,00 + 2,50) */
    e = await s.editarPedido(p.num, { itens: [{ id: 9002, qtd: 1, extras: ['bacon'] }] }, 'Ana', ANA);
    assert.deepEqual(linhas(e), [[9002, 1, 22.5, 0]]);
    /* O preço vem do pedido gravado, nunca da tela */
    const q = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Tela', itens: [{ id: 9003, qtd: 1 }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    e = await s.editarPedido(q.num, { itens: [{ id: 9003, qtd: 1, preco: 0.01 }, [9003, 1, [], '', [], null, null, 0.01]] }, 'Ana', ANA);
    assert.deepEqual(linhas(e), [[9003, 1, 4, 0], [9003, 1, 4, 0]]);
    /* Sem mudança de preço no cardápio: o pedido fica exatamente como hoje (sem dividir a linha) */
    const r = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Igual', itens: [{ id: 9003, qtd: 2 }, { id: 9001, qtd: 1, tam: 't1l' }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    e = await s.editarPedido(r.num, { itens: [{ id: 9003, qtd: 3 }, { id: 9001, qtd: 1, tam: 't1l' }] }, 'Ana', ANA);
    assert.deepEqual(e.itens, [[9003, 3, [], '', 4, 'Água P'], [9001, 1, [], '', 18, 'Suco P 1 litro']]);
    assert.equal(e.total, 30);
    await loja.salvarCardapio(cardapioCom()); // a promoção volta para os próximos testes
  });

  /* A regra sozinha (src/regras.js), com os itens gravados de um pedido */
  await t.test('manterPrecosDoPedido: até a quantidade original vale o preço original; a composição vem do que foi gravado', () => {
    const { manterPrecosDoPedido } = require('../src/regras');
    const gravados = [[9002, 2, ['bacon'], 'SEM cebola · Bem passado', 17.49, 'Lanche P', ['cebola'], 1], [9003, 1, [], '', 3.5, 'Água P']];
    const agora = (qtd, extras = ['bacon'], obs = 'SEM cebola · Bem passado') => ({ id: 9002, qtd, extras, obs, sem: ['cebola'], preco: 22.5, nome: 'Lanche P' });
    assert.deepEqual(manterPrecosDoPedido(gravados, [agora(3)]).map((i) => [i.qtd, i.preco, !!i.promo]), [[2, 17.49, true], [1, 22.5, false]]);
    assert.deepEqual(manterPrecosDoPedido(gravados, [agora(1)]).map((i) => [i.qtd, i.preco]), [[1, 17.49]]);
    assert.deepEqual(manterPrecosDoPedido(gravados, [agora(1, ['bacon'], 'SEM cebola · Mal passado')]).map((i) => i.preco), [22.5], 'observação mudou');
    assert.deepEqual(manterPrecosDoPedido(gravados, [agora(1, ['bacon', 'bacon'])]).map((i) => i.preco), [22.5], 'adicional mudou');
    /* Duas linhas iguais na tela: as duas dividem a quantidade original */
    assert.deepEqual(manterPrecosDoPedido(gravados, [agora(1), agora(2)]).map((i) => [i.qtd, i.preco]), [[1, 17.49], [1, 17.49], [1, 22.5]]);
  });

  await t.test('validação no servidor: maior ou igual ao normal, zero, negativo e ligado sem preço são recusados', async () => {
    const versao = loja.obter().versao;
    const recusa = async (mudar, msg) => assert.rejects(loja.salvarCardapio(cardapioCom(mudar)), (e) => e.status === 400 && msg.test(e.message), String(msg));
    await recusa((p) => (p.id === 9002 ? { ...p, precoPromo: 20 } : p), /^Lanche P: O preço promocional precisa ser menor que o preço normal \(R\$ 20,00\)\.$/);
    await recusa((p) => (p.id === 9002 ? { ...p, precoPromo: '25,00' } : p), /menor que o preço normal/);
    await recusa((p) => (p.id === 9002 ? { ...p, precoPromo: 0 } : p), /^Lanche P: Informe um preço promocional maior que zero\.$/);
    await recusa((p) => (p.id === 9002 ? { ...p, precoPromo: -3 } : p), /maior que zero/);
    await recusa((p) => (p.id === 9002 ? { ...p, precoPromo: 'abc' } : p), /maior que zero/);
    await recusa((p) => (p.id === 9002 ? { ...p, precoPromo: undefined } : p), /^Lanche P: Promoção ligada: informe o preço promocional, ou desligue a promoção\.$/);
    await recusa((p) => (p.id === 9002 ? { ...p, precoPromo: '' } : p), /Promoção ligada: informe o preço promocional/);
    await recusa((p) => (p.id === 9001 ? { ...p, tamanhos: p.tamanhos.map((x) => ({ ...x, precoPromo: null })) } : p), /^Suco P: Promoção ligada: informe o preço promocional de pelo menos um tamanho/);
    await recusa((p) => (p.id === 9001 ? { ...p, tamanhos: [p.tamanhos[0], { ...p.tamanhos[1], precoPromo: 18 }] } : p), /tamanho 1 litro precisa ser menor/);
    /* O normal baixou para menos que o promocional: também recusa (não fica promoção mais cara que o normal) */
    await recusa((p) => (p.id === 9002 ? { ...p, preco: 14 } : p), /menor que o preço normal \(R\$ 14,00\)/);
    assert.equal(loja.obter().versao, versao, 'nada foi gravado');
    /* Pela rota: 400 com a mensagem */
    const dono = await entrarComo('donovalida', 'admin');
    const r = await chamar('PUT', '/cardapio', dono, cardapioCom((p) => (p.id === 9002 ? { ...p, precoPromo: 21 } : p)));
    assert.equal(r.status, 400);
    assert.match(r.json.error, /menor que o preço normal/);
  });

  await t.test('categoria automática: criar ou renomear para "Promoções", o id reservado e o produto nele são recusados', async () => {
    const AUTOMATICA = /^A categoria Promoções é automática/;
    const com = (categorias, mudar) => ({ ...cardapioCom(mudar), categorias });
    const atuais = salvo().categorias;
    await assert.rejects(loja.salvarCardapio(com([...atuais, { id: 'promocoes2', nome: 'Promoções' }])), (e) => e.status === 400 && AUTOMATICA.test(e.message));
    await assert.rejects(loja.salvarCardapio(com([...atuais, { id: 'promocao', nome: 'promoção' }])), (e) => e.status === 400 && AUTOMATICA.test(e.message));
    await assert.rejects(loja.salvarCardapio(com(atuais.map((c) => (c.id === 'lanchesp' ? { ...c, nome: 'PROMOÇÕES' } : c)))), (e) => e.status === 400 && AUTOMATICA.test(e.message), 'renomear');
    await assert.rejects(loja.salvarCardapio(com([...atuais, { id: ID, nome: 'Qualquer' }])), (e) => e.status === 400 && AUTOMATICA.test(e.message), 'o id reservado');
    await assert.rejects(loja.salvarCardapio(cardapioCom((p) => (p.id === 9003 ? { ...p, cat: ID } : p))), (e) => e.status === 400 && AUTOMATICA.test(e.message), 'produto no id reservado');
    /* A comum "Promoções" que já existia (carga de 28/11) continua salvando como está */
    const comum = atuais.find((c) => promocao.nomeReservado(c.nome));
    if (comum) {
      await loja.salvarCardapio(com(atuais));
      assert.ok(salvo().categorias.some((c) => c.id === comum.id), 'a comum continua');
      assert.equal(promocao.categorias(salvo().categorias, salvo().produtos)[0].id, ID, 'a automática vem antes dela');
    }
    /* Pelo painel: a mesma recusa na rota */
    const dono = await entrarComo('donocat', 'admin');
    const r = await chamar('PUT', '/cardapio', dono, com([...atuais, { id: 'promocoesx', nome: 'Promoções' }]));
    assert.equal(r.status, 400);
    assert.match(r.json.error, AUTOMATICA);
  });

  await t.test('o cliente recebe o cardápio sem a categoria automática gravada (montada na tela)', async () => {
    let r;
    await estado({ query: { v: '', tela: 'cliente' }, usuario: null, cliente: null, get: () => '', ip: '127.0.0.1' }, { json: (x) => { r = x; } });
    assert.ok(!r.cardapio.categorias.some((c) => c.id === ID));
    assert.equal(r.cardapio.produtos.find((p) => p.id === 9002).precoPromo, 14.99, 'o cliente recebe o preço promocional para mostrar');
  });

  await t.test('cozinha: o item sem o preço e sem a marca da promoção', async () => {
    const { rows: [linha] } = await db.query("SELECT dados FROM pedidos WHERE dados->>'cliente' = 'Bia Promo'");
    const pedido = permissoes.pedidoSemValores({ num: 1, status: 'novo', modo: 'local', itens: linha.dados.itens });
    assert.ok(pedido.itens.every((i) => i[4] === null && i.length <= 7), JSON.stringify(pedido.itens));
    const { rows: [mesa] } = await db.query('SELECT dados FROM comandas WHERE mesa = 4 AND aberta');
    const comanda = permissoes.comandaSemValores({ mesa: 4, ...mesa.dados });
    const itens = comanda.rodadas.flatMap((r) => r.itens);
    assert.ok(itens.length && itens.every((i) => i.preco === undefined && i.promo === undefined), JSON.stringify(itens));
  });

  await t.test('desligar volta ao normal na hora; pedido e mesa de antes guardam o preço deles', async () => {
    await loja.salvarCardapio(cardapioCom((p) => (p.id === 9002 ? { ...p, promo: false } : p)));
    assert.equal(doId(9002).promo, undefined, 'desligada: sem a marca');
    assert.equal(doId(9002).precoPromo, undefined, 'o preço promocional não fica guardado');
    const novo = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Balcão', itens: [{ id: 9002, qtd: 3, extras: ['bacon'] }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    assert.equal(novo.total, 67.5, '(20,00 + 2,50) × 3');
    assert.equal(novo.itens[0].length, 6, 'sem a marca da promoção');
    const { rows: [linha] } = await db.query("SELECT total, dados FROM pedidos WHERE dados->>'cliente' = 'Bia Promo'");
    assert.equal(Number(linha.total), 83.47, 'o pedido de antes não muda');
    assert.equal(linha.dados.itens[0][4], 17.49);
    const mesa = await s.lancarNaComanda(4, [{ id: 9002, qtd: 1 }], { por: 'garcom', quem: 'Leo', usuario: { usuario: 'leo', perfil: 'garcom' } });
    const lanches = mesa.rodadas.flatMap((r) => r.itens).filter((i) => i.id === 9002).map((i) => i.preco);
    assert.deepEqual(lanches, [19.99, 20], 'a rodada de antes fica com o preço dela; a nova, com o normal');
    /* Sem nenhum item em promoção, a automática não aparece */
    await loja.salvarCardapio(cardapioCom((p) => ({ ...p, promo: false })));
    assert.ok(!salvo().produtos.some(promocao.emPromocao));
    assert.notEqual(promocao.categorias(salvo().categorias, salvo().produtos)[0]?.id, ID, 'a automática some');
  });
});

/* ---------- Telas: dados.js de verdade num node:vm ---------- */
function telas(cardapio) {
  const ctx = { console, Date, JSON, Math, Number, String, Array, Object, Set, Map, window: {} };
  ctx.window.Fomito = { estado: { cardapio }, moeda: (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}` };
  ctx.Fomito = ctx.window.Fomito;
  vm.createContext(ctx);
  vm.runInContext(ler('compartilhado/js/promocao.js'), ctx, { filename: 'promocao.js' });
  vm.runInContext(ler('compartilhado/js/dados.js'), ctx, { filename: 'dados.js' });
  return ctx.Fomito;
}

test('telas: de/por no cliente; na equipe, o preço de agora e a etiqueta; Promoções em primeiro', () => {
  const F = telas(CARDAPIO());
  const [suco, lanche, agua] = F.dados.produtos;
  assert.equal(F.precoBase(lanche), 14.99);
  assert.equal(F.precoBase(suco, 't300'), 6.5);
  assert.equal(F.precoBase(suco, 't1l'), 18);
  assert.equal(F.precoDoTamanho(suco, suco.tamanhos[1]), 18);
  /* Cliente: o normal riscado e o promocional em destaque */
  assert.equal(F.precoDePor(lanche), '<s class="preco-de" title="Preço normal">R$ 20,00</s> <span class="preco-por">R$ 14,99</span>');
  assert.equal(F.precoDePor(suco), '<span class="a-partir">a partir de</span> <s class="preco-de" title="Preço normal">R$ 8,00</s> <span class="preco-por">R$ 6,50</span>');
  assert.equal(F.precoDePor(suco, 't1l'), 'R$ 18,00', 'tamanho sem promoção: só o normal');
  assert.equal(F.precoDePor(agua), 'R$ 4,00');
  /* Equipe (garçom, Lançar pedido, Frente de caixa): o preço de agora, sem riscado, e a etiqueta */
  assert.equal(F.precoVitrine(lanche), 'R$ 14,99');
  assert.ok(!/<s[ >]/.test(F.precoVitrine(suco)), "sem o riscado");
  assert.match(F.etiquetaPromocao(lanche), /class="tag tag--laranja tag-promocao">Promoção</);
  assert.equal(F.etiquetaPromocao(agua), '');
  /* Promoções em primeiro, com os itens na ordem do cardápio */
  const ids = (lista) => Array.from(lista, (x) => x.id); // a lista vem do node:vm (outro Array)
  assert.deepEqual(ids(F.categoriasComPromocoes()), [ID, 'lanchesp', 'bebidasp']);
  assert.deepEqual(ids(F.produtosDaCategoria(ID)), [9002, 9004, 9001]);
  assert.deepEqual(ids(F.produtosDaCategoria('lanchesp')), [9002, 9004], 'continua na categoria dele');
  /* Garçom e Lançar pedido: sem os esgotados; tudo em promoção esgotado, a aba não aparece */
  const esgotados = CARDAPIO();
  esgotados.produtos.forEach((p) => { if (p.promo) p.esgotado = true; });
  const G = telas(esgotados);
  assert.deepEqual(ids(G.categoriasDoLancar()), ['lanchesp', 'bebidasp']);
  assert.equal(G.abaDoLancar(ID), 'lanchesp', 'a aba Promoções sumiu: vai para a primeira');
  /* Sem promoção: tudo como antes */
  const sem = CARDAPIO();
  sem.produtos.forEach((p) => { p.promo = false; });
  const H = telas(sem);
  assert.deepEqual(ids(H.categoriasComPromocoes()), ['lanchesp', 'bebidasp']);
  assert.equal(H.precoDePor(H.dados.produtos[1]), 'R$ 20,00');
});

/* ---------- Telas: o código de verdade de cada tela num node:vm (revisão de 07/12, no lugar das buscas por texto) ---------- */
/** Contexto com promocao.js, dados.js e utils.js de verdade; $ devolve um elemento de mentira por seletor */
function contextoTela(cardapio, extra = {}) {
  const els = {};
  const el = (s) => (els[s] ||= { innerHTML: '', textContent: '', hidden: false, scrollLeft: 0, value: '', dataset: {}, classList: { add() {}, remove() {}, toggle() {} }, getBoundingClientRect: () => ({ top: 0, bottom: 0 }), addEventListener() {} });
  const ctx = {
    console, Date, JSON, Math, Number, String, Set, Map, Object, Array, Promise, Error, RegExp, Intl,
    document: { addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({}), body: { appendChild: (x) => x, classList: { contains: () => false } } },
    setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, clearTimeout() {}, requestAnimationFrame: () => 1, MutationObserver: class { observe() {} },
    navigator: {}, location: { search: '', pathname: '/' }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }), __el: el, ...extra,
  };
  ctx.window = ctx;
  ctx.Fomito = { estado: { sessao: { perfil: 'admin', permissoes: [] }, cardapio, maisPedidos: [] } };
  vm.createContext(ctx);
  for (const arq of ['promocao.js', 'dados.js', 'utils.js']) vm.runInContext(ler(`compartilhado/js/${arq}`), ctx, { filename: arq });
  Object.assign(ctx.Fomito, { foto: () => '<foto>', icone: (n) => `[${n}]` });
  return { ctx, el, rodar: (codigo, nome) => vm.runInContext(codigo, ctx, { filename: nome }) };
}
const trechoDe = (arq, de, ate) => {
  const fonte = ler(arq);
  const a = fonte.indexOf(de);
  const b = fonte.indexOf(ate, a);
  assert.ok(a > 0 && b > a, `${arq}: ${de}`);
  return fonte.slice(a, b);
};
const semNbsp = (t) => String(t).replace(/\u00a0/g, ' ');
/* O cardápio das telas: o de sempre e um refrigerante que não vai para a cozinha (Frente de caixa), em promoção */
const CARDAPIO_TELAS = () => {
  const c = CARDAPIO();
  c.produtos.push({ id: 9005, cat: 'bebidasp', nome: 'Refri P', preco: 6, ingredientes: [], fotos: [], cozinha: false, promo: true, precoPromo: 4.99 });
  c.produtos.push({ id: 9006, cat: 'bebidasp', nome: 'Suco Q', preco: 8, ingredientes: [], fotos: [], promo: true, tamanhos: [{ id: 'a', nome: '300 ml', preco: 8 }, { id: 'b', nome: '1 litro', preco: 18, precoPromo: 15 }] });
  return c;
};

test('telas (cliente): Promoções em primeiro, de/por e selo na lista e nos mais pedidos; tamanho em promoção fora do mais barato', () => {
  const { el, rodar } = contextoTela(CARDAPIO_TELAS());
  rodar(`const dados = Fomito.dados, icone = (n) => "[" + n + "]", $ = (s) => __el(s), $$ = () => [];
    const escA = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
    const notaMini = () => ""; const estado = { busca: "", categoria: null };
    ${trechoDe('cliente/cliente.js', '/* Carrossel "Os mais pedidos" */', '/* A sacola fica guardada')}
    Fomito.estado.maisPedidos = [9002, 9003];
    renderDestaques(); renderCategorias(); renderProdutos();`, 'cliente.js (cardápio)');
  /* Abas: a automática em primeiro e ativa */
  const abas = el('#categorias').innerHTML;
  assert.ok(abas.indexOf('data-cat="promocoes-auto"') >= 0 && abas.indexOf('data-cat="promocoes-auto"') < abas.indexOf('data-cat="lanchesp"'));
  assert.match(abas, /chip-cat ativo" data-cat="promocoes-auto"/);
  /* Lista: a seção Promoções antes das outras, e o lanche nas duas, com o de/por e o selo */
  const lista = semNbsp(el('#listaProdutos').innerHTML);
  assert.ok(lista.indexOf('id="sec-promocoes-auto"') < lista.indexOf('id="sec-lanchesp"'));
  assert.equal((lista.match(/data-produto="9002"/g) || []).length, 2, 'em Promoções e em Lanches P');
  assert.match(lista, /<span class="selo selo--promocao">Promoção<\/span>/);
  assert.match(lista, /<s class="preco-de" title="Preço normal">R\$ 20,00<\/s> <span class="preco-por">R\$ 14,99<\/span>/);
  /* Promoção só no 1 litro (o 300 ml, mais barato, está com o normal): o de/por do 1 litro, e não "a partir de" sem riscado */
  assert.match(lista, /<span class="a-partir">1 litro:<\/span> <s class="preco-de" title="Preço normal">R\$ 18,00<\/s> <span class="preco-por">R\$ 15,00<\/span>/);
  /* Os mais pedidos: o de/por e o selo também (decisão do dono); a água, sem promoção, só o preço */
  const destaques = semNbsp(el('#destaques').innerHTML);
  assert.match(destaques, /<span class="selo selo--promocao">Promoção<\/span>\s*<span class="destaque__nome">Lanche P<\/span>\s*<span class="destaque__preco"><s class="preco-de" title="Preço normal">R\$ 20,00<\/s> <span class="preco-por">R\$ 14,99<\/span><\/span>/);
  assert.match(destaques, /<span class="destaque__nome">Água P<\/span>\s*<span class="destaque__preco">R\$ 4,00<\/span>/);
  /* Na busca, a seção automática não aparece (o item não vem duas vezes) */
  rodar('estado.busca = "lanche p"; renderProdutos()');
  assert.equal((el('#listaProdutos').innerHTML.match(/data-produto="9002"/g) || []).length, 1);
});

test('telas (equipe): Lançar pedido e Frente de caixa com o preço de agora e a etiqueta, sem riscado', () => {
  /* Lançar pedido: a aba Promoções (a primeira de categoriasDoLancar) lista os itens em promoção, na ordem do cardápio */
  const lp = contextoTela(CARDAPIO_TELAS());
  lp.rodar(`const dados = Fomito.dados, moeda = Fomito.moeda, icone = (n) => "[" + n + "]";
    let novo = { busca: "", cat: Fomito.categoriasDoLancar()[0].id, linhas: [] };
    ${trechoDe('painel/pedido.js', 'function seletorProdutos', '/* Itens do pedido: cada')}
    globalThis.__html = seletorProdutos();`, 'pedido.js (seletor)');
  const html = semNbsp(lp.ctx.__html);
  assert.ok(html.indexOf('Lanche P') < html.indexOf('Lanche Q') && html.indexOf('Lanche Q') < html.indexOf('Suco P'), 'ordem do cardápio');
  assert.match(html, /Lanche P<span class="tag tag--laranja tag-promocao">Promoção<\/span>/);
  assert.match(html, /R\$ 14,99/);
  assert.doesNotMatch(html, /preco-de|<s /, 'sem o riscado na equipe');
  assert.match(html, /300 ml <span class="num suave">R\$ 6,50<\/span>/, 'o botão do tamanho com o preço promocional');
  assert.match(html, /1 litro <span class="num suave">R\$ 18,00<\/span>/);
  assert.doesNotMatch(html, /Água P/, 'a água não está em promoção');
  /* Frente de caixa: "promo" acha os itens em promoção que vendem direto, primeiro, com a etiqueta e o preço de agora */
  const fr = contextoTela(CARDAPIO_TELAS());
  fr.rodar(`const dados = Fomito.dados, moeda = Fomito.moeda, frEsc = (t) => String(t ?? "");
    ${trechoDe('painel/frente.js', 'function frOpcoesCardapio', '/* Cliente: pelo nome')}
    globalThis.__promo = frBuscarCardapio("promo"); globalThis.__p = frBuscarCardapio("p");`, 'frente.js (busca)');
  const promo = fr.ctx.__promo.map((o) => [o.nome, o.preco, o.promo, !!o.desligada]);
  assert.deepEqual(JSON.parse(JSON.stringify(promo.filter((o) => !o[3]))), [['Refri P', 4.99, true, false]], 'o único em promoção que vende direto');
  assert.match(semNbsp(fr.ctx.__promo[0].html), /Refri P<\/b>.*tag-promocao">Promoção<\/span>.*R\$ 4,99/);
  assert.equal(fr.ctx.__p.filter((o) => !o.desligada)[0].nome, 'Refri P', 'em promoção vem primeiro na busca');
});

test('telas (painel): o cartão Promoção, o campo-moeda e o erro ao digitar', () => {
  const { ctx, rodar } = contextoTela(CARDAPIO_TELAS());
  rodar(`const moeda = Fomito.moeda, $ = () => null, atualizarPrevia = () => {};
    const estEsc = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
    const cardapio = { produto: null };
    ${trechoDe('painel/cardapio.js', 'const moedaCampo', '/** Depois de mexer nos tamanhos')}`, 'cardapio.js (promoção)');
  const cartao = (produto) => { ctx.__p = produto; return semNbsp(rodar('cardapio.produto = __p; cartaoPromocao()')); };
  let h = cartao({ nome: 'Lanche P', preco: 20, tamanhos: [], promo: false });
  assert.match(h, /<span>Produto em promoção<\/span><label class="interruptor"><input type="checkbox" data-campo-promo aria-label="Produto em promoção" ><span><\/span><\/label>/);
  assert.doesNotMatch(h, /pPrecoPromo/, 'desligada: o campo não existe');
  h = cartao({ nome: 'Lanche P', preco: 20, tamanhos: [], promo: true, precoPromo: 14.99 });
  assert.match(h, /<label for="pPrecoPromo">Preço promocional<\/label><div class="campo-moeda"><span>R\$<\/span><input id="pPrecoPromo" class="input" data-promo-preco inputmode="decimal" value="14,99"/);
  assert.match(h, /Preço normal: R\$ 20,00/);
  assert.match(h, /id="erroPromocao" hidden>/);
  h = cartao({ nome: 'Lanche P', preco: 20, tamanhos: [], promo: true, precoPromo: 20 });
  assert.match(h, /id="erroPromocao" >O preço promocional precisa ser menor que o preço normal \(R\$ 20,00\)\.</);
  /* Ligado sem preço: o aviso fica para o Salvar (não aparece enquanto ainda não digitou) */
  assert.match(cartao({ nome: 'Lanche P', preco: 20, tamanhos: [], promo: true }), /id="erroPromocao" hidden>/);
  /* Por tamanho: um campo por tamanho, com o normal ao lado */
  h = cartao({ nome: 'Suco', preco: 8, promo: true, tamanhos: [{ id: 'a', nome: '300 ml', preco: 8, precoPromo: 6.5 }, { id: 'b', nome: '1 litro', preco: 18 }] });
  assert.match(h, /300 ml<\/span><span class="pequeno suave num">Normal R\$ 8,00<\/span>/);
  assert.match(h, /data-promo-tam="0" inputmode="decimal" value="6,50"/);
  assert.match(h, /data-promo-tam="1" inputmode="decimal" value=""/);
  assert.match(h, /Deixe em branco o tamanho que continua com o preço normal\./);
  assert.equal(rodar('lerPromo("")'), null);
  assert.equal(rodar('lerPromo("12,90")'), 12.9);
});

test('telas: o garçom (janela por dentro de abrirLancamento) e os index.html, por texto', () => {
  /* A lista do garçom fica dentro de abrirLancamento (não dá para chamar sozinha): confere que usa as mesmas funções do Lançar pedido */
  const garcom = ler('garcom/garcom.js');
  assert.match(garcom, /Fomito\.etiquetaPromocao\(p\)/);
  assert.match(garcom, /Fomito\.categoriasDoLancar\(\)/);
  assert.match(garcom, /Fomito\.produtosDoLancar\(categoria\)/);
  assert.match(garcom, /Fomito\.precoDoTamanho\(p, t\)/);
  assert.doesNotMatch(garcom, /precoDePor/, 'sem o de/por (só no cliente)');
  for (const html of ['cliente/index.html', 'garcom/index.html', 'painel/index.html', 'motoboy/index.html']) {
    const f = ler(html);
    assert.ok(f.indexOf('compartilhado/js/promocao.js') > 0 && f.indexOf('compartilhado/js/promocao.js') < f.indexOf('compartilhado/js/dados.js'), `${html}: promocao.js antes do dados.js`);
  }
});

test('sacola do cliente: a linha avisa quando o preço mudou desde que entrou', () => {
  const guardado = {};
  const montar = (cardapio) => {
    const ctx = { console, Date, JSON, Math, Number, String, Array, Object, Set, Map, window: {}, localStorage: {
      getItem: (k) => (k in guardado ? guardado[k] : null), setItem: (k, v) => { guardado[k] = String(v); }, removeItem: (k) => { delete guardado[k]; },
    } };
    ctx.window.Fomito = { estado: { cardapio }, moeda: (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}` };
    ctx.Fomito = ctx.window.Fomito;
    vm.createContext(ctx);
    vm.runInContext(ler('compartilhado/js/promocao.js'), ctx, { filename: 'promocao.js' });
    vm.runInContext(ler('compartilhado/js/dados.js'), ctx, { filename: 'dados.js' });
    const fonte = ler('cliente/cliente.js');
    const de = fonte.indexOf('const CHAVE_SACOLA');
    const ate = fonte.indexOf('function atualizarBarraSacola');
    ctx.toast = () => {};
    vm.runInContext(`const dados = Fomito.dados; const moeda = Fomito.moeda; const estado = { carrinho: [] };\n${fonte.slice(de, ate)}`, ctx, { filename: 'cliente.js (sacola)' });
    return (codigo) => vm.runInContext(codigo, ctx);
  };
  /* Entrou na sacola com a promoção ligada (14,99) */
  let rodar = montar(CARDAPIO());
  rodar('estado.carrinho = [{ id: 9002, qtd: 2, obs: "", extras: [], sem: [] }, { id: 9003, qtd: 1, obs: "", extras: [], sem: [] }]; marcarPrecosVistos(); guardarSacola()');
  assert.equal(rodar('estado.carrinho[0].precoVisto'), 14.99);
  assert.equal(rodar('avisoPrecoDaLinha(estado.carrinho[0])'), '', 'o preço não mudou');
  /* A loja desligou a promoção; a página recarregou e a sacola voltou do aparelho */
  const desligado = CARDAPIO();
  desligado.produtos[1].promo = false;
  rodar = montar(desligado);
  rodar('restaurarSacola()');
  assert.equal(rodar('estado.carrinho[0].precoVisto'), 14.99, 'o preço de quando entrou volta junto');
  assert.equal(rodar('avisoPrecoDaLinha(estado.carrinho[0])'), '<div class="item__obs item__preco-mudou">O preço mudou de R$ 14,99 para R$ 20,00.</div>');
  assert.equal(rodar('avisoPrecoDaLinha(estado.carrinho[1])'), '', 'a água não mudou');
  assert.equal(rodar('Fomito.precoBase(Fomito.produto(9002))'), 20, 'o total já usa o preço de agora');
});

test('janela de personalizar (garçom e Lançar pedido): "Salvar alterações · R$ X" com o preço promocional', async () => {
  const cardapio = { ...CARDAPIO(), formasPagamento: [], lanchonete: { taxaEntrega: 0, mesas: 4 } };
  let cfg = null;
  const ctx = {
    console, Date, JSON, Math, Number, String, Set, Map, Object, Array, Promise, Error, RegExp, Intl,
    document: { addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({}), body: { appendChild: (x) => x, classList: { contains: () => false } } },
    setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, clearTimeout() {}, requestAnimationFrame: () => 1, MutationObserver: class { observe() {} },
    navigator: {}, location: { search: '', pathname: '/' }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
  };
  ctx.window = ctx;
  ctx.Fomito = { estado: { sessao: { perfil: 'admin', permissoes: [] }, cardapio, comandas: { abertas: [], fechadas: [] }, pedidos: [] } };
  vm.createContext(ctx);
  for (const arq of ['permissoes.js', 'promocao.js', 'dados.js', 'utils.js', 'tirar-da-obs.js', 'personalizar.js']) vm.runInContext(ler(`compartilhado/js/${arq}`), ctx, { filename: arq });
  Object.assign(ctx.Fomito, { dialogo: (c) => { cfg = c; return Promise.resolve(null); }, foto: () => '<foto>', icone: (n) => `[${n}]`, toast() {} });
  const real = (t) => String(t).replace(/\u00a0/g, ' ');
  /* Editando o lanche em promoção (14,99) com 1 bacon (2,50) e 3 unidades: (14,99 + 2,50) × 3 = 52,47 */
  await ctx.Fomito.personalizar.abrir(9002, { id: 9002, qtd: 3, extras: ['bacon'], sem: [], obs: '' });
  assert.equal(real(cfg.confirmar), 'Salvar alterações · R$ 52,47');
  assert.match(cfg.topo, /tag-promocao">Promoção</, 'a etiqueta na janela');
  /* O suco de 300 ml em promoção (6,50); o de 1 litro, normal */
  await ctx.Fomito.personalizar.abrir(9001, { id: 9001, qtd: 2, extras: [], sem: [], obs: '', tam: 't300' });
  assert.equal(real(cfg.confirmar), 'Salvar alterações · R$ 13,00');
  await ctx.Fomito.personalizar.abrir(9001, { id: 9001, qtd: 1, extras: [], sem: [], obs: '', tam: 't1l' });
  assert.equal(real(cfg.confirmar), 'Salvar alterações · R$ 18,00');
});
