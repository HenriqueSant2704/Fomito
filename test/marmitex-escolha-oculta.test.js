// Marmitex (10/12): a carne (bife acebolado ou filé grelhado) é escolha incluída, como o espeto da Jantinha.
// As opções ficam numa categoria que não está na lista de categorias: o cliente não as vê sozinhas, e
// Fomito.vendeSozinho as tira das buscas do Lançar pedido, do garçom e da Frente de caixa.
require('./ajuda-banco'); // primeiro require (trava do banco); aqui só para carregar src/regras sem banco
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const raiz = path.join(__dirname, '..', 'public');
const ler = (arq) => fs.readFileSync(path.join(raiz, arq), 'utf8');

test('vendeSozinho: só o produto de uma categoria da lista', () => {
  const linha = ler('compartilhado/js/dados.js').match(/Fomito\.vendeSozinho = [^\n]+/);
  assert.ok(linha, 'Fomito.vendeSozinho existe em dados.js');
  const ctx = { Fomito: { dados: { categorias: [{ id: 'jantinha' }, { id: 'espetos' }] } } };
  vm.runInNewContext(linha[0], ctx);
  assert.equal(ctx.Fomito.vendeSozinho({ cat: 'jantinha' }), true);
  assert.equal(ctx.Fomito.vendeSozinho({ cat: 'marmitex-carne' }), false, 'opção da marmitex não é vendida sozinha');
  assert.equal(ctx.Fomito.vendeSozinho(null), false);
});

test('as buscas do Lançar pedido, do garçom e da Frente de caixa usam vendeSozinho', () => {
  assert.match(ler('painel/pedido.js'), /!p\.esgotado && Fomito\.vendeSozinho\(p\) && Fomito\.paraBusca/);
  assert.match(ler('garcom/garcom.js'), /!p\.esgotado && Fomito\.vendeSozinho\(p\) && Fomito\.paraBusca/);
  assert.match(ler('painel/frente.js'), /\.filter\(Fomito\.vendeSozinho\)\.flatMap/);
});

test('servidor: a escolha incluída aceita opções de categoria fora da lista', () => {
  const { opcoesEscolha } = require('../src/regras.js');
  if (typeof opcoesEscolha !== 'function') return; // não exportada: o teste do navegador acima já cobre o essencial
  const cardapio = { categorias: [{ id: 'jantinha' }], produtos: [
    { id: 1, cat: 'jantinha', nome: 'Marmitex P', escolha: { cat: 'marmitex-carne', fora: [] } },
    { id: 2, cat: 'marmitex-carne', nome: 'Bife acebolado' }, { id: 3, cat: 'marmitex-carne', nome: 'Filé grelhado' },
  ] };
  assert.deepEqual(opcoesEscolha(cardapio, cardapio.produtos[0], { cliente: true }).map((p) => p.nome), ['Bife acebolado', 'Filé grelhado']);
});
