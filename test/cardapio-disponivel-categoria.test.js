// Cardápio (painel): com uma categoria escolhida, o cartão "Disponível · <categoria>" deixa todos os produtos dela
// disponíveis ou indisponíveis (esgotados) de uma vez (10/12, pedido do Miguel). Substituiu o antigo "Vai para a cozinha"
// com Marcar todos / Desmarcar todos. Os botões ficam no ouvinte de "click" (o "change" nunca dispara em botão).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const codigo = fs.readFileSync(path.join(__dirname, '..', 'public', 'painel', 'cardapio.js'), 'utf8');
const painelHtml = fs.readFileSync(path.join(__dirname, '..', 'public', 'painel', 'index.html'), 'utf8');

/* Corpo de um ouvinte do document: do addEventListener("tipo") até o próximo addEventListener do document */
function ouvinte(tipo) {
  const inicio = codigo.indexOf(`document.addEventListener("${tipo}"`);
  assert.ok(inicio >= 0, `ouvinte de ${tipo} existe`);
  const fim = codigo.indexOf('document.addEventListener(', inicio + 10);
  return codigo.slice(inicio, fim < 0 ? undefined : fim);
}

test('painel: disponivelDaCategoria liga e desliga só os produtos da categoria', () => {
  const m = codigo.match(/function disponivelDaCategoria\([\s\S]*?\r?\n\}/);
  assert.ok(m, 'disponivelDaCategoria está em cardapio.js');
  /* mudarDisponivel (23/12): todos os tamanhos em falta voltam junto com o produto; um só em falta continua em falta */
  const um = codigo.match(/function mudarDisponivel\([\s\S]*?\r?\n\}/);
  assert.ok(um, 'mudarDisponivel está em cardapio.js');
  const tela = { Fomito: { semTamanhoDisponivel: (p) => !!p.tamanhos?.length && p.tamanhos.every((t) => t.esgotado) } };
  vm.runInNewContext(`${um[0]}\n${m[0]}`, tela);
  const ps = [
    { id: 1, cat: 'beb' }, { id: 2, cat: 'beb', esgotado: false }, { id: 3, cat: 'lan' }, { id: 4, cat: 'beb', esgotado: true },
  ];
  assert.equal(tela.disponivelDaCategoria(ps, 'beb', false), 3, 'devolve quantos produtos a categoria tem');
  assert.deepEqual(ps.map((p) => !!p.esgotado), [true, true, false, true], 'indisponíveis: só as bebidas ficam esgotadas');
  assert.equal(tela.disponivelDaCategoria(ps, 'beb', true), 3);
  assert.deepEqual(ps.map((p) => !!p.esgotado), [false, false, false, false], 'disponíveis: as bebidas voltam');
  const tams = [{ id: 5, cat: 'refri', esgotado: true, tamanhos: [{ id: 't1', esgotado: true }, { id: 't2', esgotado: true }] }, { id: 6, cat: 'refri', tamanhos: [{ id: 't1' }, { id: 't2', esgotado: true }] }];
  tela.disponivelDaCategoria(tams, 'refri', true);
  assert.deepEqual(tams.map((p) => p.tamanhos.map((t) => !!t.esgotado)), [[false, false], [false, true]]);
  assert.equal(tela.disponivelDaCategoria(ps, 'nada', false), 0, 'categoria sem produtos: nada muda');
  assert.deepEqual(ps.map((p) => !!p.esgotado), [false, false, false, false]);
});

test('painel: botões Deixar todos disponíveis/indisponíveis no CLIQUE; Marcar/Desmarcar todos da cozinha saíram', () => {
  assert.match(codigo, /data-disponivel-categoria="1"[^>]*>Deixar todos disponíveis</);
  assert.match(codigo, /data-disponivel-categoria="0"[^>]*>Deixar todos indisponíveis</);
  assert.doesNotMatch(codigo, /data-cozinha-categoria|>Marcar todos<|>Desmarcar todos</, 'o cartão da cozinha saiu');
  const clique = ouvinte('click');
  assert.match(clique, /\[data-disponivel-categoria\]/, 'o clique trata os botões');
  assert.match(clique, /disponivelDaCategoria\(dados\.produtos, cardapio\.filtro, disponivel\)/, 'aplica na categoria filtrada');
  assert.match(clique, /Fomito\.salvarCardapio\(\)/, 'grava no servidor');
  assert.doesNotMatch(ouvinte('change'), /data-disponivel-categoria/);
});

test('painel: "Ver cardápio do cliente" abre em guia nova', () => {
  assert.match(painelHtml, /<a class="menu__item" href="\.\.\/cliente\/" target="_blank" rel="noopener">/);
});

test('painel: no celular os botões do cartão quebram a linha (não saem para fora)', () => {
  const css = fs.readFileSync(path.join(__dirname, '..', 'public', 'painel', 'painel.css'), 'utf8');
  assert.match(codigo, /<span class="linha gap-8 painel-card__acoes">\s*<button[^>]*data-disponivel-categoria="1"/);
  assert.match(css, /\.painel-card__acoes \{ flex-wrap: wrap;/);
});
