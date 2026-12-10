// Cardápio do cliente (10/12, pedido do Miguel): produto com o "Disponível" desligado no painel (campo esgotado) não
// aparece mais para o cliente (antes aparecia como "Esgotado"). Continua nos dados (pedidos já feitos usam o nome e os
// adicionais) e continua cadastrado no painel. Sem navegador: dados.js de verdade + os dois atalhos do cliente.js num node:vm.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PUBLIC = path.join(__dirname, '..', 'public');
const ler = (rel) => fs.readFileSync(path.join(PUBLIC, rel), 'utf8');
const cliente = ler('cliente/cliente.js');
const cardapioPainel = ler('painel/cardapio.js');

function tela(cardapio) {
  const ctx = { console, window: {} };
  ctx.window.Fomito = { estado: { cardapio } };
  ctx.Fomito = ctx.window.Fomito;
  vm.createContext(ctx);
  vm.runInContext(ler('compartilhado/js/dados.js'), ctx, { filename: 'dados.js' });
  const linhas = cliente.match(/const visivel = [^\n]*\nconst produtosVisiveis = [^\n]*/);
  assert.ok(linhas, 'visivel e produtosVisiveis estão no cliente.js');
  vm.runInContext(`${linhas[0]}\nthis.visivel = visivel; this.produtosVisiveis = produtosVisiveis;`, ctx);
  return ctx;
}

test('cliente: produto indisponível sai da categoria; categoria só com indisponíveis some', () => {
  const t = tela({
    categorias: [{ id: 'jantinha', nome: 'Jantinha' }, { id: 'porcoes', nome: 'Porções' }],
    adicionais: {},
    produtos: [
      { id: 1, nome: 'Jantinha M', cat: 'jantinha', preco: 27, ingredientes: [], fotos: [] },
      { id: 2, nome: 'Jantinha G', cat: 'jantinha', preco: 30, ingredientes: [], fotos: [], esgotado: true },
      { id: 3, nome: 'Costela no Bafo', cat: 'porcoes', preco: 80, ingredientes: [], fotos: [], esgotado: true },
    ],
  });
  assert.deepEqual(t.produtosVisiveis('jantinha').map((p) => p.id), [1], 'só a Jantinha M aparece');
  assert.equal(t.produtosVisiveis('porcoes').length, 0, 'Porções fica vazia (e a categoria não aparece)');
  assert.equal(t.Fomito.produto(2).nome, 'Jantinha G', 'o produto continua nos dados (pedidos já feitos)');
  assert.equal(t.visivel(undefined), false);
});

test('cliente: lista, categorias, mais pedidos e banner da vitrine usam só os visíveis; sem o selo "Esgotado" na lista', () => {
  const trecho = (de, ate) => cliente.slice(cliente.indexOf(de), cliente.indexOf(ate, cliente.indexOf(de)));
  assert.match(trecho('function renderVitrine', '\n}\n'), /visivel\(p\)/, 'banner não leva a produto indisponível');
  assert.match(trecho('function renderDestaques', '\n}\n'), /dados\.produtos\.filter\(visivel\)/);
  assert.match(trecho('function renderCategorias', '\n}\n'), /produtosVisiveis\(c\.id\)\.length/);
  assert.match(trecho('function renderProdutos', '\n}\n'), /produtosVisiveis\(c\.id\)\.filter/);
});

test('painel: os textos falam que o indisponível some do cardápio do cliente', () => {
  assert.doesNotMatch(cardapioPainel, /aparece(m)? (para o cliente )?como esgotad/, 'nenhum texto diz mais que aparece como esgotado');
  assert.match(cardapioPainel, /Os indisponíveis não aparecem para o cliente, mas continuam cadastrados aqui\./);
  assert.match(cardapioPainel, /indisponível \(some do cardápio do cliente\)/);
});
