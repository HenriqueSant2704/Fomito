// Tamanho em falta (23/12, pedido do Miguel): no cadastro do produto, cada tamanho liga e desliga sozinho (tamanho.esgotado).
// Ex.: a Coca de 600 ml acabou: some só ela, só naquele produto; os outros tamanhos continuam à venda.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { zerar, pular } = require('./ajuda-banco');

const coca = (faltam = []) => ({
  id: 1, cat: 'refri', nome: 'Coca-Cola', preco: 6, ingredientes: [], fotos: [],
  tamanhos: [['t1', 'lata 350 ml', 6], ['t2', '600 ml', 8], ['t3', '2 litros', 14]]
    .map(([id, nome, preco]) => ({ id, nome, preco, ...(faltam.includes(id) ? { esgotado: true } : {}) })),
});
const cardapio = (...produtos) => ({ adicionais: {}, categorias: [{ id: 'refri', nome: 'Refrigerantes' }], produtos });

/* ---------- Servidor: quem decide é o montarItem ---------- */
test('tamanho em falta: o servidor recusa só aquele tamanho, só naquele produto', () => {
  const { montarItem } = require('../src/regras');
  const outra = { ...coca(), id: 2, nome: 'Guaraná' };
  const c = cardapio(coca(['t2']), outra);
  for (const cliente of [true, false]) {
    assert.throws(() => montarItem(c, { id: 1, qtd: 1, tam: 't2' }, { cliente }), (e) => e.status === 409 && /^Coca-Cola 600 ml acabou de esgotar/.test(e.message));
    assert.equal(montarItem(c, { id: 1, qtd: 1, tam: 't3' }, { cliente }).nome, 'Coca-Cola 2 litros');
    assert.equal(montarItem(c, { id: 2, qtd: 1, tam: 't2' }, { cliente }).nome, 'Guaraná 600 ml', 'o 600 ml do outro produto continua');
  }
  assert.throws(() => montarItem(c, { id: 1, qtd: 1 }), (e) => e.status === 400 && /escolha o tamanho/.test(e.message), 'sobraram dois: precisa escolher');
  assert.equal(montarItem(cardapio(coca(['t1', 't2'])), { id: 1, qtd: 1 }).nome, 'Coca-Cola 2 litros', 'sobrou um só: é ele');
});

test('tamanho em falta: ao editar um pedido, o que o cliente já tinha pedido continua valendo', () => {
  const { montarItem } = require('../src/regras');
  const c = cardapio(coca(['t1', 't2']));
  const opcoes = { aceitarEsgotados: [1], aceitarTamanhos: ['1|Coca-Cola 600 ml'] };
  assert.equal(montarItem(c, { id: 1, qtd: 1, tam: 't2' }, opcoes).preco, 8);
  assert.throws(() => montarItem(c, { id: 1, qtd: 1, tam: 't1' }, opcoes), (e) => e.status === 409, 'outro tamanho em falta não entra');
});

test('tamanho em falta: promoção só no tamanho que acabou sai de Promoções', () => {
  const promocao = require('../public/compartilhado/js/promocao.js');
  const p = { ...coca(), promo: true };
  p.tamanhos[1].precoPromo = 7;
  assert.equal(promocao.emPromocao(p), true);
  p.tamanhos[1].esgotado = true;
  assert.equal(promocao.emPromocao(p), false);
  assert.equal(promocao.conferir(p), null, 'o cadastro continua salvando');
});

/* ---------- Telas: o que dá para escolher ---------- */
test('tamanho em falta: telas mostram só os que dá para pedir, e o item já pedido mantém o nome', () => {
  const ctx = { console, Intl, structuredClone };
  ctx.window = ctx;
  ctx.Fomito = { moeda: (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`, estado: { cardapio: {} } };
  vm.createContext(ctx);
  for (const f of ['promocao.js', 'dados.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/compartilhado/js', f), 'utf8'), ctx, { filename: f });
  }
  const F = ctx.Fomito;
  const ids = (p) => JSON.stringify(F.tamanhosDo(p).map((t) => t.id));
  const semLata = coca(['t1']);
  assert.equal(ids(semLata), '["t2","t3"]');
  assert.match(F.precoVitrine(semLata), /a partir de.*R\$ 8,00/, 'o menor preço é o do que tem');
  assert.doesNotMatch(F.textoTamanhos(semLata), /350/);
  assert.equal(F.nomeComTamanho(semLata, 't1'), 'Coca-Cola lata 350 ml', 'item já pedido');
  assert.equal(F.tamanhoQueSobrou(semLata), null);
  const soDois = coca(['t1', 't2']);
  assert.equal(F.escolheTamanho(soDois), false);
  assert.equal(F.tamanhoQueSobrou(soDois), 't3', 'o Adicionar já leva o que sobrou');
  assert.equal(F.semTamanhoDisponivel(coca(['t1', 't2', 't3'])), true);
  assert.equal(F.semTamanhoDisponivel({ id: 9, nome: 'X-Salada', preco: 20 }), false);
});

/* ---------- Gravação ---------- */
test('tamanho em falta: grava no cardápio; todos em falta deixam o produto esgotado', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const { rows: [antes] } = await db.query('SELECT cardapio FROM loja WHERE id = 1');
  t.after(async () => { await db.query('UPDATE loja SET cardapio = $1 WHERE id = 1', [antes.cardapio]); await db.pool.end(); });
  const base = structuredClone(loja.obter().cardapio);
  const cat = base.categorias[0].id;
  const salvar = async (p) => {
    await loja.salvarCardapio({ ...base, produtos: [...base.produtos, { ...p, id: 9901, cat }] });
    return loja.obter().cardapio.produtos.find((x) => x.id === 9901);
  };
  const um = await salvar(coca(['t2']));
  assert.deepEqual(um.tamanhos.map((x) => x.esgotado), [undefined, true, undefined]);
  assert.equal(um.esgotado, false);
  assert.equal((await salvar(coca(['t1', 't2', 't3']))).esgotado, true);
  const voltou = await salvar(coca());
  assert.equal(voltou.esgotado, false);
  assert.ok(voltou.tamanhos.every((x) => !('esgotado' in x)));
});
