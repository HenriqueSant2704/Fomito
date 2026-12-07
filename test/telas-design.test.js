// Design (07/12/2026): padronização das telas, lida no código (sem navegador).
//   • menu lateral recolhível do painel: só no computador, lembrado por usuário neste computador, acessível pelo teclado.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ler = (arq) => fs.readFileSync(path.join(__dirname, '..', arq), 'utf8');

test('menu recolhível: botão no rodapé do menu, com aria-controls e aria-expanded; cada item com o nome num span', () => {
  const html = ler('public/painel/index.html');
  const botao = html.match(/<button[^>]*id="recolherMenu"[^>]*>[\s\S]*?<\/button>/);
  assert.ok(botao, 'o botão existe');
  assert.match(botao[0], /type="button"/);
  assert.match(botao[0], /aria-controls="menuLateral"/);
  assert.match(botao[0], /aria-expanded="true"/);
  assert.match(botao[0], /<span class="menu__texto">Recolher menu<\/span>/);
  const rodape = html.slice(html.indexOf('id="menuRodape"'), html.indexOf('</aside>'));
  assert.ok(rodape.includes('id="recolherMenu"'), 'fica no rodapé do menu');
  /* Todo item do menu tem o nome num span (escondido só na tela quando o menu está estreito) */
  const itens = html.match(/<(button|a) class="menu__item[^"]*"[^>]*>[\s\S]*?<\/\1>/g);
  assert.ok(itens.length >= 13);
  for (const item of itens) assert.match(item, /<span class="menu__texto">[^<]+<\/span>/, item.slice(0, 80));
});

test('menu recolhível: o CSS vale só acima de 1024 px; no celular (gaveta) o botão some; grupos viram separadores; avisos à vista', () => {
  const css = ler('public/painel/painel.css');
  assert.match(css, /@media \(max-width: 1024px\) \{ \.menu__recolher \{ display: none; \} \}/);
  const bloco = css.slice(css.indexOf('@media (min-width: 1025px) {\r\n  body.menu-recolhido') >= 0 ? css.indexOf('@media (min-width: 1025px) {\r\n  body.menu-recolhido') : css.indexOf('@media (min-width: 1025px) {\n  body.menu-recolhido'));
  assert.ok(bloco.length > 0, 'o bloco do menu recolhido fica dentro de min-width: 1025px');
  const regras = bloco.slice(0, bloco.indexOf('\n}'));
  assert.match(regras, /body\.menu-recolhido \{ grid-template-columns: 72px/);
  assert.match(regras, /body\.menu-recolhido \.menu__grupo \{[^}]*height: 1px/, 'título de grupo vira separador');
  assert.match(regras, /body\.menu-recolhido \.menu__texto \{[^}]*clip: rect\(0 0 0 0\)/, 'o nome some só da tela (o leitor de tela lê)');
  assert.doesNotMatch(regras, /\.menu__(badge|ponto) \{[^}]*display: none/, 'o número de pedidos novos e o ponto do estoque continuam à vista');
  assert.match(regras, /body\.menu-recolhido \.menu__badge \{[^}]*position: absolute/);
  assert.match(regras, /body\.menu-recolhido \.menu__ponto \{[^}]*position: absolute/);
  assert.doesNotMatch(regras, /\.menu__item\.ativo/, 'o item ativo usa o mesmo destaque do menu aberto');
});

test('menu recolhível: lembrado por usuário neste computador (localStorage com try/catch); title com o nome; Tab + Enter', () => {
  const js = ler('public/painel/painel.js');
  const ini = js.indexOf('const chaveMenuRecolhido');
  const trecho = js.slice(ini, js.indexOf('/* Itens do menu e do rodapé', ini));
  assert.match(trecho, /fomito\.menuRecolhido\.\$\{usuarioLogado\.usuario/, 'a chave é por usuário');
  for (const uso of trecho.match(/localStorage\.[a-zA-Z]+\(/g)) assert.ok(/getItem|setItem|removeItem/.test(uso));
  /* Cada acesso ao localStorage dentro de try/catch */
  const linhas = trecho.split(/\r?\n/).filter((l) => l.includes('localStorage'));
  assert.ok(linhas.length >= 2);
  for (const l of linhas) assert.match(l, /try \{/, l);

  /* Roda a função com um DOM mínimo: recolher põe a classe, o title e o aria-expanded; expandir desfaz; o armazenamento que falha não quebra */
  const itens = ['Pedidos', 'Comandas', 'Recolher menu'].map((nome, i) => {
    const attrs = {};
    const texto = { textContent: nome };
    return { id: i === 2 ? 'recolherMenu' : '', attrs, texto, set title(v) { attrs.title = v; }, get title() { return attrs.title; },
      setAttribute(k, v) { attrs[k] = v; }, removeAttribute(k) { delete attrs[k]; }, querySelector: () => texto };
  });
  const classes = new Set();
  const guardado = {};
  const ctx = {
    document: { body: { classList: { toggle: (c, v) => (v ? classes.add(c) : classes.delete(c)), contains: (c) => classes.has(c) } } },
    usuarioLogado: { usuario: 'ana', nome: 'Ana' },
    $: (s) => (s === '#recolherMenu' ? Object.assign(itens[2], { addEventListener() {} }) : null),
    $$: () => itens,
    localStorage: { getItem: (k) => guardado[k] ?? null, setItem: (k, v) => { guardado[k] = v; }, removeItem: (k) => { delete guardado[k]; } },
  };
  vm.runInNewContext(trecho, ctx);
  vm.runInNewContext('recolherMenu(true)', ctx);
  assert.ok(classes.has('menu-recolhido'));
  assert.equal(guardado['fomito.menuRecolhido.ana'], '1');
  assert.equal(itens[0].attrs.title, 'Pedidos');
  assert.equal(itens[2].attrs['aria-expanded'], 'false');
  assert.equal(itens[2].texto.textContent, 'Expandir menu');
  vm.runInNewContext('recolherMenu(false)', ctx);
  assert.ok(!classes.has('menu-recolhido'));
  assert.equal('fomito.menuRecolhido.ana' in guardado, false);
  assert.equal(itens[0].attrs.title, undefined);
  assert.equal(itens[2].attrs['aria-expanded'], 'true');
  ctx.localStorage = { getItem() { throw new Error('bloqueado'); }, setItem() { throw new Error('bloqueado'); }, removeItem() { throw new Error('bloqueado'); } };
  assert.doesNotThrow(() => vm.runInNewContext('recolherMenu(true)', ctx), 'sem armazenamento, o menu ainda recolhe');
  assert.ok(classes.has('menu-recolhido'));
});
