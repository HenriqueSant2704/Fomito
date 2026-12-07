// Cardápio (painel): "Vai para a cozinha · <categoria>" com os botões Marcar todos / Desmarcar todos (07/12).
// Defeito: o código dos botões estava no ouvinte de "change", que um clique em botão nunca dispara; os botões não
// faziam nada. Agora fica no ouvinte de "click" e usa cozinhaDaCategoria (copiada do cardapio.js como está, sem banco).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const codigo = fs.readFileSync(path.join(__dirname, '..', 'public', 'painel', 'cardapio.js'), 'utf8');

/* Corpo de um ouvinte do document: do addEventListener("tipo") até o próximo addEventListener do document */
function ouvinte(tipo) {
  const inicio = codigo.indexOf(`document.addEventListener("${tipo}"`);
  assert.ok(inicio >= 0, `ouvinte de ${tipo} existe`);
  const fim = codigo.indexOf('document.addEventListener(', inicio + 10);
  return codigo.slice(inicio, fim < 0 ? undefined : fim);
}

test('painel: cozinhaDaCategoria marca e desmarca só os produtos da categoria', () => {
  const m = codigo.match(/function cozinhaDaCategoria\([\s\S]*?\r?\n\}/);
  assert.ok(m, 'cozinhaDaCategoria está em cardapio.js');
  const tela = {};
  vm.runInNewContext(m[0], tela);
  const ps = [
    { id: 1, cat: 'beb' }, { id: 2, cat: 'beb', cozinha: true }, { id: 3, cat: 'lan', cozinha: true }, { id: 4, cat: 'beb', cozinha: false },
  ];
  assert.equal(tela.cozinhaDaCategoria(ps, 'beb', false), 3, 'devolve quantos produtos a categoria tem');
  assert.deepEqual(ps.map((p) => p.cozinha), [false, false, true, false], 'desmarcar todos: só as bebidas mudam');
  assert.equal(tela.cozinhaDaCategoria(ps, 'beb', true), 3);
  assert.deepEqual(ps.map((p) => p.cozinha), [true, true, true, true], 'marcar todos: as bebidas voltam para a cozinha');
  assert.equal(tela.cozinhaDaCategoria(ps, 'nada', false), 0, 'categoria sem produtos: nada muda');
  assert.deepEqual(ps.map((p) => p.cozinha), [true, true, true, true]);
});

test('painel: os botões Marcar/Desmarcar todos são tratados no CLIQUE (não no "change")', () => {
  assert.match(codigo, /data-cozinha-categoria="1"[^>]*>Marcar todos</, 'botão Marcar todos');
  assert.match(codigo, /data-cozinha-categoria="0"[^>]*>Desmarcar todos</, 'botão Desmarcar todos');
  const clique = ouvinte('click');
  assert.match(clique, /\[data-cozinha-categoria\]/, 'o clique trata os botões');
  assert.match(clique, /cozinhaDaCategoria\(dados\.produtos, cardapio\.filtro, marcar\)/, 'aplica na categoria filtrada');
  assert.match(clique, /Fomito\.salvarCardapio\(\)/, 'grava no servidor');
  assert.doesNotMatch(ouvinte('change'), /data-cozinha-categoria/, 'o "change" não dispara em botão: não pode ficar lá');
});
