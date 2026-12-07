// Cardápio do cliente: a sacola guardada no aparelho volta como foi montada (defeito antigo: voltava sem o tamanho e sem a
// escolha; o suco de 1 litro voltava sem tamanho). Linha que mudou no cardápio sai com um aviso curto.
// Sem navegador: o trecho da sacola de public/cliente/cliente.js num node:vm, com dados.js de verdade.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PUBLIC = path.join(__dirname, '..', 'public');
const ler = (rel) => fs.readFileSync(path.join(PUBLIC, rel), 'utf8');

const CARDAPIO = () => ({
  categorias: [{ id: 'bebidas', nome: 'Bebidas' }, { id: 'jantinha', nome: 'Jantinha' }, { id: 'espetos', nome: 'Espetos' }],
  adicionais: { jantinha: [{ id: 'ovo', nome: 'Ovo', preco: 2 }, { id: 'bacon', nome: 'Bacon', preco: 4 }] },
  produtos: [
    { id: 1, nome: 'Suco de laranja', cat: 'bebidas', preco: 8, ingredientes: [], tamanhos: [{ id: 't300', nome: '300 ml', preco: 8 }, { id: 't1l', nome: '1 litro', preco: 18 }] },
    { id: 2, nome: 'Jantinha', cat: 'jantinha', preco: 25, ingredientes: ['cebola', 'vinagrete', 'arroz'], fixos: ['arroz'], escolha: { titulo: 'Escolha o espeto', cat: 'espetos' } },
    { id: 3, nome: 'Espeto de frango', cat: 'espetos', preco: 9, ingredientes: [] },
    { id: 4, nome: 'Espeto de carne', cat: 'espetos', preco: 10, ingredientes: [] },
    { id: 5, nome: 'Água', cat: 'bebidas', preco: 4, ingredientes: [] },
  ],
});

/** O trecho da sacola do cliente.js (guardar, conferir e restaurar), com um localStorage de mentira */
function sacola(cardapio, guardado = {}) {
  const avisos = [];
  const ctx = { console, Date, JSON, Math, Number, String, Array, Object, Set, window: {}, localStorage: {
    getItem: (k) => (k in guardado ? guardado[k] : null), setItem: (k, v) => { guardado[k] = String(v); }, removeItem: (k) => { delete guardado[k]; },
  } };
  ctx.window.Fomito = { estado: { cardapio } };
  ctx.Fomito = ctx.window.Fomito;
  vm.createContext(ctx);
  vm.runInContext(ler('compartilhado/js/dados.js'), ctx, { filename: 'dados.js' });
  const fonte = ler('cliente/cliente.js');
  const de = fonte.indexOf('const CHAVE_SACOLA');
  const ate = fonte.indexOf('function atualizarBarraSacola');
  assert.ok(de > 0 && ate > de, 'o trecho da sacola');
  ctx.toast = (msg, tipo) => avisos.push([msg, tipo]);
  vm.runInContext(`const dados = Fomito.dados; const estado = { carrinho: [] };\n${fonte.slice(de, ate)}`, ctx, { filename: 'cliente.js (sacola)' });
  const rodar = (codigo) => vm.runInContext(codigo, ctx);
  return { ctx, rodar, avisos, guardado, carrinho: () => JSON.parse(JSON.stringify(rodar('estado.carrinho'))) };
}

const LINHAS = [
  { id: 1, qtd: 2, obs: '', extras: [], sem: [], tam: 't1l' },
  { id: 2, qtd: 1, obs: 'Bem passado', extras: ['ovo', 'ovo', 'bacon'], sem: ['cebola'], escolha: 4 },
  { id: 5, qtd: 3, obs: '', extras: [], sem: [] },
];

test('a sacola guarda e restaura o tamanho, a escolha, os adicionais, o que tirou e a observação', () => {
  const a = sacola(CARDAPIO());
  a.ctx.linhas = LINHAS;
  a.rodar('estado.carrinho = JSON.parse(JSON.stringify(linhas)); guardarSacola()');
  assert.ok(a.guardado['fomito.sacola'], 'guardou no aparelho');
  /* Recarregou a página: outro contexto com o mesmo armazenamento */
  const b = sacola(CARDAPIO(), a.guardado);
  b.rodar('restaurarSacola()');
  assert.deepEqual(b.carrinho(), LINHAS, 'volta igual, linha por linha');
  assert.equal(b.carrinho()[0].tam, 't1l', 'o suco de 1 litro volta com o tamanho');
  assert.equal(b.carrinho()[1].escolha, 4, 'a jantinha volta com o espeto escolhido');
  assert.deepEqual(b.avisos, [], 'nada mudou: nenhum aviso');
});

test('linha que mudou no cardápio sai da sacola com um aviso curto', () => {
  const guardar = (linhas) => ({ 'fomito.sacola': JSON.stringify({ em: Date.now(), itens: linhas }) });
  /* O tamanho de 1 litro saiu do cardápio: o suco sai, o resto fica */
  const semLitro = CARDAPIO();
  semLitro.produtos[0].tamanhos = semLitro.produtos[0].tamanhos.filter((t) => t.id !== 't1l');
  let s = sacola(semLitro, guardar(LINHAS));
  s.rodar('restaurarSacola()');
  assert.deepEqual(s.carrinho().map((i) => i.id), [2, 5]);
  assert.deepEqual(s.avisos, [['Suco de laranja saiu da sacola porque mudou no cardápio.', 'info']]);
  /* O espeto escolhido esgotou, o produto ficou sem tamanhos e um adicional saiu: as três linhas saem, um aviso só */
  const mudou = CARDAPIO();
  mudou.produtos[3].esgotado = true;
  mudou.produtos[0].tamanhos = [];
  mudou.adicionais.jantinha = mudou.adicionais.jantinha.filter((a) => a.id !== 'bacon');
  s = sacola(mudou, guardar([...LINHAS, { id: 2, qtd: 1, obs: '', extras: ['bacon'], sem: [], escolha: 3 }]));
  s.rodar('restaurarSacola()');
  assert.deepEqual(s.carrinho().map((i) => i.id), [5]);
  assert.deepEqual(s.avisos, [['3 itens saíram da sacola porque mudaram no cardápio.', 'info']]);
  /* Produto esgotado ou fora do cardápio, e o ingrediente que não pode mais ser tirado */
  const fora = CARDAPIO();
  fora.produtos = fora.produtos.filter((p) => p.id !== 5);
  fora.produtos[1].fixos = ['arroz', 'cebola'];
  s = sacola(fora, guardar(LINHAS));
  s.rodar('restaurarSacola()');
  assert.deepEqual(s.carrinho().map((i) => i.id), [1]);
  assert.match(s.avisos[0][0], /^2 itens saíram da sacola/);
  /* Linha antiga, guardada sem tamanho, de um produto que pede escolher o tamanho: sai (não volta sem tamanho) */
  s = sacola(CARDAPIO(), guardar([{ id: 1, qtd: 1, obs: '', extras: [], sem: [] }]));
  s.rodar('restaurarSacola()');
  assert.deepEqual(s.carrinho(), []);
  assert.deepEqual(s.avisos, [['Suco de laranja saiu da sacola porque mudou no cardápio.', 'info']]);
  /* Guardado com defeito ou vencido: começa vazia, sem aviso */
  for (const g of [{ 'fomito.sacola': '{x' }, { 'fomito.sacola': JSON.stringify({ em: Date.now() - 4 * 3600000, itens: LINHAS }) }]) {
    s = sacola(CARDAPIO(), g);
    s.rodar('restaurarSacola()');
    assert.deepEqual([s.carrinho(), s.avisos], [[], []]);
  }
});

test('o cardápio muda com a página aberta: a sacola confere as linhas de novo (fomito:loja)', () => {
  const fonte = ler('cliente/cliente.js');
  assert.match(fonte, /document\.addEventListener\("fomito:loja", \(\) => \{\s*conferirSacola\(estado\.carrinho\);/);
  const s = sacola(CARDAPIO());
  s.ctx.linhas = LINHAS;
  s.rodar('estado.carrinho = JSON.parse(JSON.stringify(linhas))');
  s.rodar('Fomito.dados.produtos[0].tamanhos.pop(); conferirSacola(estado.carrinho)');
  assert.deepEqual(s.carrinho().map((i) => i.id), [2, 5]);
  assert.equal(s.avisos.length, 1);
});
