// Cardápio do cliente: a sacola guardada no aparelho volta como foi montada (defeito antigo: voltava sem o tamanho e sem a
// escolha; o suco de 1 litro voltava sem tamanho). Linha que mudou no cardápio sai com um aviso curto.
// Sem navegador: o trecho da sacola de public/cliente/cliente.js num node:vm, com dados.js de verdade.
// Editar um item da sacola antes de enviar (Lucas, 07/12): a janela do produto abre preenchida e salva no mesmo lugar (fim do arquivo).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pular } = require('./ajuda-banco'); // só a conferência do servidor (src/regras) precisa do banco de teste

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

/* ---------- Editar um item da sacola antes de enviar (Lucas, 07/12) ----------
   A janela do produto e a sacola de cliente.js num node:vm, com uma tela de mentira: cada seletor vira um elemento que
   guarda o HTML, o valor e os ouvintes, para "tocar" nos botões como a pessoa tocaria. */
function telaDoCliente(cardapio, linhas) {
  const els = {};
  const avisos = [];
  const telas = [];
  const guardado = {};
  const docOuvintes = {};
  const novoEl = (sel) => ({
    sel, textContent: '', value: '', hidden: false, dataset: {}, ouvintes: {}, style: {},
    classList: { add() {}, remove() {}, toggle() {} }, setAttribute() {}, scrollIntoView() {}, scrollTo() {},
    addEventListener(tipo, f) { (this.ouvintes[tipo] ||= []).push(f); },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 10, height: 10 }), querySelectorAll: () => [],
  });
  const fixos = new Set(['[data-tela="produto"]', '#itensCarrinho', '#resumoCarrinho', '#barraSacola']);
  const el = (sel) => (els[sel] ||= Object.assign(novoEl(sel), { innerHTML: '' }));
  /* A tela do produto: trocar o HTML recria os elementos de dentro; a observação vem do <textarea> */
  const tela = el('[data-tela="produto"]');
  let html = '';
  Object.defineProperty(tela, 'innerHTML', {
    get: () => html,
    set(v) {
      html = v;
      for (const k of Object.keys(els)) if (!fixos.has(k)) delete els[k];
      const obs = /<textarea id="obs"[^>]*>([\s\S]*?)<\/textarea>/.exec(v);
      el('#obs').value = obs ? obs[1].replace(/&lt;/g, '<').replace(/&quot;/g, '"').replace(/&amp;/g, '&') : '';
      tela.botoesQtd = ['-1', '1'].map((q) => Object.assign(novoEl('[data-q]'), { dataset: { q } }));
    },
  });
  tela.querySelectorAll = (sel) => (sel === '.qtd [data-q]' ? tela.botoesQtd : []);

  const ctx = {
    console, Date, JSON, Math, Number, String, Array, Object, Set, Map, Promise, RegExp, Error, Intl,
    navigator: {}, location: { search: '', pathname: '/' }, setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
    requestAnimationFrame: (f) => f(), matchMedia: () => ({ matches: false, addEventListener() {} }), MutationObserver: class { observe() {} },
    addEventListener() {},
    localStorage: { getItem: (k) => (k in guardado ? guardado[k] : null), setItem: (k, v) => { guardado[k] = String(v); }, removeItem: (k) => { delete guardado[k]; } },
    document: { addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [], body: { appendChild: (x) => x, classList: { add() {}, remove() {}, contains: () => false } }, createElement: () => novoEl('criado') },
  };
  ctx.window = ctx;
  cardapio.produtos.forEach((p) => Object.assign(p, { fotos: p.fotos || [], desc: p.desc || '' })); // a janela mostra as fotos e a descrição
  ctx.Fomito = { estado: { cardapio } };
  vm.createContext(ctx);
  for (const arq of ['promocao.js', 'dados.js', 'utils.js', 'tirar-da-obs.js']) vm.runInContext(ler(`compartilhado/js/${arq}`), ctx, { filename: arq });
  Object.assign(ctx.Fomito, { foto: () => '<foto>', imagemFoto: () => '<foto>', icone: (n) => `[${n}]` });
  /* Daqui em diante, os ouvintes do documento são os do cliente.js (o Esc do produto) */
  ctx.document.addEventListener = (tipo, f) => (docOuvintes[tipo] ||= []).push(f);
  Object.assign(ctx, { __el: el, __aviso: (msg, tipo) => avisos.push([msg, tipo]), __telas: telas, __linhas: linhas });

  const fonte = ler('cliente/cliente.js');
  const trecho = (de, ate) => {
    const a = fonte.indexOf(de);
    const b = fonte.indexOf(ate, a);
    assert.ok(a > 0 && b > a, `o trecho de cliente.js: ${de}`);
    return fonte.slice(a, b);
  };
  vm.runInContext(`
    const dados = Fomito.dados, moeda = Fomito.moeda, icone = (n) => "[" + n + "]";
    const $ = (sel) => __el(sel), $$ = () => [];
    const toast = (msg, tipo) => __aviso(msg, tipo);
    const estado = { carrinho: JSON.parse(JSON.stringify(__linhas)), modo: "local" };
    let telaAtual = "carrinho";
    const semMovimento = true;
    function irPara(nome) { telaAtual = nome; __telas.push(nome); if (nome === "carrinho") renderCarrinho(); }
    function atualizarBarraSacola() { guardarSacola(); }
    const escA = (t) => String(t ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
    const comandas = { esc: escA };
    const ligarCarrossel = () => ({ ir() {} });
    function carregarComentariosProduto() {}
    function linhaNotaProduto() { return ""; }
    ${trecho('const taxaEntrega', '/* ---------- 2. NAVEGAÇÃO')}
    ${trecho('const CHAVE_SACOLA', 'function atualizarBarraSacola')}
    ${trecho('/* ---------- 4. DETALHE DO PRODUTO', '/* ---------- 6. FINALIZAR')}
  `, ctx, { filename: 'cliente.js (sacola e produto)' });
  const rodar = (codigo) => vm.runInContext(codigo, ctx);
  let voos = 0;
  ctx.voarParaSacola = () => { voos++; };
  /** Um alvo de clique: closest(seletor) devolve o que o mapa diz */
  const alvo = (mapa) => ({ closest: (s) => mapa[s] || null, value: mapa.value });
  const t = {
    ctx, rodar, avisos, telas, guardado, el, tela,
    voos: () => voos,
    carrinho: () => JSON.parse(JSON.stringify(rodar('estado.carrinho'))),
    /** Toca em "Editar" no item i da sacola */
    editar: (i) => el('#itensCarrinho').ouvintes.click.forEach((f) => f({ target: alvo({ '[data-editar-item]': { dataset: { editarItem: String(i) } } }) })),
    /** Toca no + ou no − de um adicional da janela */
    adicional: (id, passo) => el('#adicionais').ouvintes.click.forEach((f) => f({ target: alvo({ '[data-adicional]': { dataset: { adicional: id } }, '[data-adicional-passo]': { dataset: { adicionalPasso: String(passo) } } }) })),
    qtd: (passo) => tela.botoesQtd.find((b) => b.dataset.q === String(passo)).ouvintes.click.forEach((f) => f()),
    obs: (texto) => { el('#obs').value = texto; el('#obs').ouvintes.input.forEach((f) => f({ target: el('#obs') })); },
    incluso: (id) => el('#incluso').ouvintes.change.forEach((f) => f({ target: { value: String(id) } })),
    tamanho: (id) => el('#tamanhos').ouvintes.change.forEach((f) => f({ target: { value: String(id) } })),
    salvar: () => el('#adicionar').ouvintes.click.forEach((f) => f()),
    esc: () => (docOuvintes.keydown || []).forEach((f) => f({ key: 'Escape', defaultPrevented: false })),
    preco: () => el('#precoProduto').textContent.replace(/ /g, ' '), // a moeda vem com espaço que não quebra
  };
  rodar('renderCarrinho()');
  return t;
}

const JANTINHA = { id: 2, qtd: 1, obs: 'Bem passado, sem vinagrete', extras: ['ovo', 'ovo', 'bacon'], sem: ['cebola', 'vinagrete'], escolha: 4 };
const AGUA = { id: 5, qtd: 3, obs: '', extras: [], sem: [] };

test('editar item da sacola: a janela abre preenchida e salvar sem mudar nada mantém o item igual', () => {
  const s = telaDoCliente(CARDAPIO(), [AGUA, JANTINHA]);
  /* Cada item ainda não enviado tem o "Editar" (ação secundária, ícone editar, nome do item no aria-label) */
  const sacolaHtml = s.el('#itensCarrinho').innerHTML;
  assert.match(sacolaHtml, /<button type="button" class="link link-editar" data-editar-item="1" aria-label="Editar Jantinha">\[editar\]Editar<\/button>/);
  assert.equal((sacolaHtml.match(/data-editar-item=/g) || []).length, 2);
  s.editar(1);
  assert.equal(s.rodar('telaAtual'), 'produto');
  const html = s.tela.innerHTML;
  assert.match(html, /data-ir="carrinho" aria-label="Voltar à sacola"/, 'voltar leva à sacola, não ao cardápio');
  assert.match(html, />Salvar alterações <span id="precoProduto"/);
  assert.doesNotMatch(html, />Adicionar <span id="precoProduto"/);
  assert.match(html, /name="incluso" value="4" checked/, 'o espeto escolhido vem marcado');
  assert.doesNotMatch(html, /name="incluso" value="3" checked/);
  assert.match(html, /data-adicional="ovo"[\s\S]*?adicional-qtd__n" aria-live="polite">2</, '2 ovos');
  assert.match(html, /data-adicional="bacon"[\s\S]*?adicional-qtd__n" aria-live="polite">1</, '1 bacon');
  assert.equal(s.el('#obs').value, 'Bem passado, sem vinagrete', 'a observação volta como foi escrita');
  assert.equal(s.el('#qtdProduto').textContent, 1);
  assert.equal(s.preco(), 'R$ 33,00', 'R$ 25 + 2 ovos + bacon');
  assert.match(s.el('#obsEntendi').innerHTML, /sem vinagrete/, 'o "Entendemos" já aparece');
  s.salvar();
  assert.deepEqual(s.carrinho(), [AGUA, JANTINHA], 'igual, no mesmo lugar');
  assert.deepEqual(s.telas.at(-1), 'carrinho', 'volta para a sacola');
  assert.equal(s.voos(), 0, 'sem a animação de "voar para a sacola"');
  assert.deepEqual(s.avisos.at(-1), ['Item atualizado', 'check']);
  assert.deepEqual(JSON.parse(s.guardado['fomito.sacola']).itens, [AGUA, JANTINHA], 'a sacola fica gravada no aparelho');
});

test('editar item da sacola: trocar o adicional muda o preço e a quantidade editada vale', () => {
  const s = telaDoCliente(CARDAPIO(), [JANTINHA, AGUA]);
  s.editar(0);
  s.adicional('bacon', -1);
  assert.equal(s.preco(), 'R$ 29,00', 'sem o bacon');
  s.adicional('ovo', 1);
  assert.equal(s.preco(), 'R$ 31,00', '3 ovos');
  s.qtd(1);
  s.qtd(1);
  assert.equal(s.el('#qtdProduto').textContent, 3);
  assert.equal(s.preco(), 'R$ 93,00', '3 jantinhas de R$ 31');
  assert.match(s.tela.innerHTML, /Salvar alterações/);
  s.salvar();
  const [j, a] = s.carrinho();
  assert.deepEqual(j, { ...JANTINHA, qtd: 3, extras: ['ovo', 'ovo', 'ovo'] });
  assert.deepEqual(a, AGUA);
  assert.equal(s.rodar('precoUnitario(estado.carrinho[0])'), 31);
  assert.equal(s.rodar('subtotal()'), 93 + 12);
  assert.match(s.el('#itensCarrinho').innerHTML, /R\$\s93,00/, 'a sacola mostra o preço novo');
});

test('editar item da sacola: ficou igual a outra linha, as quantidades se juntam numa linha só, na posição da primeira', () => {
  const frango = { id: 2, qtd: 1, obs: '', extras: [], sem: [], escolha: 3 };
  const carne = { id: 2, qtd: 2, obs: '', extras: [], sem: [], escolha: 4 };
  /* Edita a de baixo até ficar igual à de cima: fica a de cima, com 3 */
  let s = telaDoCliente(CARDAPIO(), [frango, AGUA, carne]);
  s.editar(2);
  s.incluso(3);
  s.salvar();
  assert.deepEqual(s.carrinho(), [{ ...frango, qtd: 3 }, AGUA]);
  /* Edita a de cima até ficar igual à de baixo: a linha juntada fica no lugar da de cima */
  s = telaDoCliente(CARDAPIO(), [frango, AGUA, carne]);
  s.editar(0);
  s.incluso(4);
  s.salvar();
  assert.deepEqual(s.carrinho(), [{ ...carne, qtd: 3 }, AGUA]);
  assert.deepEqual(JSON.parse(s.guardado['fomito.sacola']).itens, [{ ...carne, qtd: 3 }, AGUA]);
  /* Sem ficar igual a outra: só troca no lugar */
  s = telaDoCliente(CARDAPIO(), [frango, AGUA, carne]);
  s.editar(0);
  s.obs('Bem passado');
  s.salvar();
  assert.deepEqual(s.carrinho(), [{ ...frango, obs: 'Bem passado' }, AGUA, carne]);
});

test('editar item da sacola: voltar ou Esc não mudam nada', () => {
  const s = telaDoCliente(CARDAPIO(), [JANTINHA, AGUA]);
  const antes = s.carrinho();
  s.editar(0);
  s.adicional('bacon', 1);
  s.qtd(1);
  s.obs('Mudei de ideia');
  s.incluso(3);
  s.esc();
  assert.equal(s.rodar('telaAtual'), 'carrinho', 'o Esc volta para a sacola');
  assert.deepEqual(s.carrinho(), antes);
  assert.equal(s.guardado['fomito.sacola'], undefined, 'nada foi gravado');
  assert.equal(s.avisos.length, 0);
  /* Reabrir depois de desistir: a janela volta com o item como estava */
  s.editar(0);
  assert.equal(s.preco(), 'R$ 33,00');
  assert.equal(s.el('#obs').value, JANTINHA.obs);
  /* O botão voltar da janela leva à sacola (data-ir="carrinho"), sem gravar */
  assert.match(s.tela.innerHTML, /<button class="redondo" data-ir="carrinho"/);
  /* Produto novo (não é edição): o voltar e o Esc continuam indo para o cardápio */
  s.rodar('abrirProduto(5)');
  assert.match(s.tela.innerHTML, /data-ir="cardapio" aria-label="Voltar ao cardápio"/);
  assert.match(s.tela.innerHTML, />Adicionar <span id="precoProduto"/);
  s.esc();
  assert.equal(s.rodar('telaAtual'), 'cardapio');
  assert.deepEqual(s.carrinho(), antes);
});

test('editar item da sacola: os ingredientes tirados pela observação não duplicam ao reabrir', () => {
  /* "sem" guarda o tocado (cebola) e o escrito na observação (vinagrete) juntos */
  const s = telaDoCliente(CARDAPIO(), [JANTINHA]);
  s.ctx.p = s.ctx.Fomito.produto(2);
  s.ctx.item = JANTINHA;
  const escolha = JSON.parse(JSON.stringify(s.rodar('escolhaDoItem(p, item)')));
  assert.deepEqual(escolha.sem, ['cebola'], 'o tocado');
  assert.deepEqual(escolha.semObs, ['vinagrete'], 'lido de novo da observação, pelo mesmo leitor');
  /* Reabrir e salvar duas vezes: continua um "vinagrete" só */
  s.editar(0);
  s.salvar();
  s.editar(0);
  s.salvar();
  assert.deepEqual(s.carrinho()[0].sem, ['cebola', 'vinagrete']);
  /* Apagou o "sem vinagrete" da observação: o vinagrete volta (não ficou preso como se tivesse sido tocado) */
  s.editar(0);
  s.obs('Bem passado');
  assert.equal(s.el('#obsEntendi').hidden, true);
  s.salvar();
  assert.deepEqual(s.carrinho()[0], { ...JANTINHA, obs: 'Bem passado', sem: ['cebola'] });
});

test('editar item da sacola: produto esgotado ou fora do cardápio não abre a janela', () => {
  const s = telaDoCliente(CARDAPIO(), [JANTINHA, AGUA]);
  s.rodar('Fomito.produto(2).esgotado = true');
  s.editar(0);
  assert.equal(s.tela.innerHTML, '', 'a janela não abriu');
  assert.equal(s.rodar('telaAtual'), 'carrinho');
  assert.deepEqual(s.avisos.at(-1), ['Jantinha está esgotado no momento. Remova o item da sacola para continuar.', 'info']);
  const html = s.el('#itensCarrinho').innerHTML;
  assert.match(html, /Esgotado no momento/);
  assert.doesNotMatch(html, /data-editar-item="0"/, 'sem o Editar; o − até a lixeira continua');
  assert.match(html, /data-i="0" data-q="-1"/);
  assert.match(html, /data-editar-item="1"/, 'a água continua com o Editar');
  assert.deepEqual(s.carrinho(), [JANTINHA, AGUA], 'o item fica para a pessoa remover');
  /* Saiu do cardápio: sai da sacola com o aviso de sempre (conferirSacola) */
  s.rodar('Fomito.produto(2).esgotado = false; Fomito.dados.produtos = Fomito.dados.produtos.filter((p) => p.id !== 5)');
  s.editar(1);
  assert.equal(s.tela.innerHTML, '');
  assert.deepEqual(s.carrinho().map((i) => i.id), [2]);
  assert.deepEqual(s.avisos.at(-1), ['Um item saiu da sacola porque mudou no cardápio.', 'info'], 'o aviso de sempre (sem o produto, não há o nome)');
});

test('editar item da sacola: tamanho ou escolha que deixou de existir pede para escolher de novo', () => {
  const SUCO = { id: 1, qtd: 2, obs: '', extras: [], sem: [], tam: 't1l' };
  const c = CARDAPIO();
  c.produtos[0].tamanhos = [{ id: 't300', nome: '300 ml', preco: 8 }, { id: 't900', nome: '900 ml', preco: 15 }];
  const s = telaDoCliente(c, [SUCO]);
  s.editar(0);
  assert.doesNotMatch(s.tela.innerHTML, /name="tamanho" value="[^"]+" checked/, 'nenhum tamanho marcado');
  assert.equal(s.preco(), '', 'sem o tamanho ainda não tem preço');
  s.salvar();
  assert.deepEqual(s.avisos.at(-1), ['Escolha o tamanho', 'info']);
  assert.equal(s.rodar('telaAtual'), 'produto', 'continua na janela');
  assert.deepEqual(s.carrinho(), [SUCO], 'nada mudou');
  s.tamanho('t900');
  assert.equal(s.preco(), 'R$ 30,00');
  s.salvar();
  assert.deepEqual(s.carrinho(), [{ ...SUCO, tam: 't900' }]);
  /* O espeto escolhido saiu da escolha: pede o espeto de novo */
  const sem = CARDAPIO();
  sem.produtos[1].escolha.fora = [4];
  const j = telaDoCliente(sem, [JANTINHA]);
  j.editar(0);
  assert.doesNotMatch(j.tela.innerHTML, /name="incluso" value="\d+" checked/);
  j.salvar();
  assert.deepEqual(j.avisos.at(-1), ['Escolha o espeto', 'info']);
  assert.deepEqual(j.carrinho(), [JANTINHA]);
});

test('editar item da sacola: o servidor confere o item editado como um item novo', { skip: pular }, () => {
  const { montarItem } = require('../src/regras');
  const s = telaDoCliente(CARDAPIO(), [JANTINHA]);
  s.editar(0);
  s.adicional('bacon', -1);
  s.salvar();
  const editado = s.carrinho()[0];
  /* O mesmo item montado do zero pela janela, como um item novo */
  const n = telaDoCliente(CARDAPIO(), []);
  n.rodar('abrirProduto(2)');
  n.incluso(4);
  n.adicional('ovo', 1);
  n.adicional('ovo', 1);
  n.el('#ingredientes').ouvintes.click.forEach((f) => f({ target: { closest: () => ({ dataset: { ingrediente: 'cebola' } }) } }));
  n.obs('Bem passado, sem vinagrete');
  n.salvar();
  /* Promoção (07/12): a linha nova guarda o preço que a janela mostrou (precoVisto), só para o aviso de preço mudado */
  const { precoVisto, ...novo } = n.carrinho()[0];
  assert.equal(precoVisto, 25, 'o preço de uma unidade que a janela mostrou ao abrir');
  assert.deepEqual(editado, novo, 'a mesma linha');
  const cardapio = { ...CARDAPIO(), produtos: CARDAPIO().produtos.map((p) => ({ ...p })) };
  const [i1, i2] = [editado, novo].map((l) => montarItem(cardapio, l, { cliente: true }));
  assert.deepEqual(i1, i2);
  assert.equal(i1.preco, 29);
  assert.equal(i1.obs, 'SEM cebola, SEM vinagrete · INCLUSO Espeto de carne · Bem passado, sem vinagrete');
});

/* ---------- Promoção (07/12) junto com o Editar ----------
   O "Salvar alterações · R$ X" mostra o preço promocional; trocar o produto ou o tamanho, ou juntar duas linhas, apaga o
   precoVisto (marcado de novo com o preço de agora, sem aviso falso); juntar ao adicionar mantém o aviso certo. */
const promoNaJantinhaENoSuco = () => {
  const c = CARDAPIO();
  Object.assign(c.produtos[1], { promo: true, precoPromo: 20 });
  Object.assign(c.produtos[0], { promo: true });
  c.produtos[0].tamanhos[0].precoPromo = 6.5;
  Object.assign(c.produtos[4], { promo: true, precoPromo: 3 });
  return c;
};

test('promoção + editar: "Salvar alterações" mostra o preço promocional (adicionais com o normal)', () => {
  const s = telaDoCliente(promoNaJantinhaENoSuco(), [JANTINHA]);
  s.editar(0);
  assert.match(s.tela.innerHTML, />Salvar alterações <span id="precoProduto"/);
  assert.equal(s.preco(), 'R$ 28,00', 'R$ 20 (promocional) + 2 ovos + bacon');
  s.qtd(1);
  assert.equal(s.preco(), 'R$ 56,00');
});

test('promoção + editar: trocar o tamanho apaga o precoVisto; mexer só no resto mantém o aviso', () => {
  /* O suco de 300 ml entrou na sacola a R$ 8,00; depois a promoção (R$ 6,50) foi ligada */
  const SUCO = { id: 1, qtd: 1, obs: '', extras: [], sem: [], tam: 't300', precoVisto: 8 };
  let s = telaDoCliente(promoNaJantinhaENoSuco(), [SUCO]);
  assert.match(s.el('#itensCarrinho').innerHTML, /O preço mudou de R\$\s8,00 para R\$\s6,50\./); // a moeda vem com espaço que não quebra
  /* Editou só a quantidade: mesmo produto e tamanho, o aviso continua verdadeiro */
  s.editar(0);
  s.qtd(1);
  s.salvar();
  assert.equal(s.carrinho()[0].precoVisto, 8);
  assert.equal(s.carrinho()[0].qtd, 2);
  /* Trocou para 1 litro: o precoVisto sai e volta com o preço de agora (sem aviso falso) */
  s = telaDoCliente(promoNaJantinhaENoSuco(), [SUCO]);
  s.editar(0);
  s.tamanho('t1l');
  assert.equal(s.preco(), 'R$ 18,00');
  s.salvar();
  assert.equal(s.carrinho()[0].precoVisto, undefined, 'apagado ao trocar o tamanho');
  s.rodar('marcarPrecosVistos(); renderCarrinho()');
  assert.equal(s.carrinho()[0].precoVisto, 18);
  assert.doesNotMatch(s.el('#itensCarrinho').innerHTML, /O preço mudou/);
});

test('promoção + editar: juntar duas linhas apaga o precoVisto; juntar ao adicionar mantém o aviso certo', () => {
  /* Duas águas: uma vista a R$ 4,00 (antes da promoção), outra "gelada"; ao tirar o "gelada", as duas viram uma */
  const VELHA = { id: 5, qtd: 3, obs: '', extras: [], sem: [], precoVisto: 4 };
  const GELADA = { id: 5, qtd: 1, obs: 'gelada', extras: [], sem: [], precoVisto: 3 };
  let s = telaDoCliente(promoNaJantinhaENoSuco(), [VELHA, GELADA]);
  s.editar(1);
  s.obs('');
  s.salvar();
  assert.deepEqual(s.carrinho(), [{ id: 5, qtd: 4, obs: '', extras: [], sem: [] }], 'uma linha só, sem o precoVisto');
  s.rodar('marcarPrecosVistos(); renderCarrinho()');
  assert.equal(s.carrinho()[0].precoVisto, 3);
  assert.doesNotMatch(s.el('#itensCarrinho').innerHTML, /O preço mudou/, 'sem aviso falso');
  /* Adicionar de novo pelo cardápio a mesma água: a linha de antes continua com o preço que tinha quando entrou */
  s = telaDoCliente(promoNaJantinhaENoSuco(), [VELHA]);
  s.rodar('adicionarASacola(5, 2, "", [], [], null, null); renderCarrinho()');
  assert.deepEqual([s.carrinho().length, s.carrinho()[0].qtd, s.carrinho()[0].precoVisto], [1, 5, 4]);
  assert.match(s.el('#itensCarrinho').innerHTML, /O preço mudou de R\$\s4,00 para R\$\s3,00\./,'as águas de antes entraram a R$ 4,00');
  assert.equal(s.rodar('subtotal()'), 15, '5 × R$ 3,00: o total já usa o preço de agora');
});

test('promoção: o precoVisto é o preço que a janela mostrou ao abrir (a promoção desligou com a janela aberta)', () => {
  const s = telaDoCliente(promoNaJantinhaENoSuco(), []);
  s.rodar('abrirProduto(5)');
  assert.equal(s.preco(), 'R$ 3,00', 'a janela abriu com a água em promoção');
  s.rodar('Fomito.dados.produtos[4].promo = false'); // o dono desligou a promoção com a janela aberta
  s.salvar();
  assert.equal(s.carrinho()[0].precoVisto, 3, 'o preço que a janela mostrou, e não o de agora');
  s.rodar('renderCarrinho()');
  assert.match(s.el('#itensCarrinho').innerHTML, /O preço mudou de R\$\s3,00 para R\$\s4,00\./);
});

test('promoção: com o finalizar aberto, a loja muda o preço e as linhas, o resumo e o subtotal visto acompanham', () => {
  const s = telaDoCliente(promoNaJantinhaENoSuco(), [AGUA, { id: 3, qtd: 1, obs: '', extras: [], sem: [] }]);
  /* O rodapé de verdade fica na seção 6 (fora deste trecho): aqui ele só desenha o resumo */
  s.rodar(`function renderRodapeCheckout() { __el("#rodapeCheckout").innerHTML = linhasResumo(); }
    renderRodapeCheckout(); __el("#resumoItensCheckout").innerHTML = linhasItensCheckout();`);
  assert.equal(s.rodar('subtotalNaTela'), 18, '3 águas a R$ 3,00 + espeto a R$ 9,00');
  assert.doesNotMatch(s.el('#rodapeCheckout').innerHTML, /O preço de um item mudou/);
  /* A loja desligou a promoção (fomito:loja chama atualizarPrecosCheckout) */
  s.rodar('Fomito.dados.produtos[4].promo = false; atualizarPrecosCheckout()');
  assert.match(s.el('#resumoItensCheckout').innerHTML, /3× Água<\/span><span class="num">R\$\s12,00/);
  assert.match(s.el('#rodapeCheckout').innerHTML, /<span class="form-erro">O preço de um item mudou\. Confira o total\.<\/span>/);
  assert.equal(s.rodar('subtotalNaTela'), 21, 'o subtotal visto passa a ser o da tela nova');
  /* Uma linha que sai da sacola (esgotou) não é "preço mudou" */
  const t = telaDoCliente(CARDAPIO(), [AGUA, { id: 3, qtd: 1, obs: '', extras: [], sem: [] }]);
  t.rodar(`function renderRodapeCheckout() { __el("#rodapeCheckout").innerHTML = linhasResumo(); }
    renderRodapeCheckout(); estado.carrinho = estado.carrinho.slice(0, 1); atualizarPrecosCheckout();`);
  assert.doesNotMatch(t.el('#rodapeCheckout').innerHTML, /O preço de um item mudou/);
  assert.equal(t.rodar('subtotalNaTela'), 12);
});

/* A conferência do servidor carrega src/regras (e a conexão do banco de teste): fecha no fim */
test.after(() => { if (require.cache[require.resolve('../src/db')]) return require('../src/db').pool.end(); });
