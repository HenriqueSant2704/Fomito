// Editar um item antes de enviar (Lucas, 08/12): no app do garçom (rodada que ainda não foi para a cozinha) e no Lançar
// pedido do painel (também no Lançar itens da mesa e no Editar pedido), o "Personalizar"/"Editar" de cada item abre a
// mesma janela do produto (Fomito.personalizar.abrir) já preenchida, com o botão "Salvar alterações · R$ X", e o item é
// trocado no mesmo lugar. A sacola do cliente está em test/sacola-cliente.test.js.
// Sem navegador: o JS das telas num node:vm, com a janela (Fomito.dialogo) de mentira para tocar nela e responder.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { pular } = require('./ajuda-banco'); // só a conferência do servidor (src/regras) precisa do banco de teste

const PUBLIC = path.join(__dirname, '..', 'public');
const ler = (rel) => fs.readFileSync(path.join(PUBLIC, rel), 'utf8');
const copia = (x) => JSON.parse(JSON.stringify(x));
const real = (t) => String(t).replace(/ /g, ' '); // a moeda vem com espaço que não quebra

const CARDAPIO = () => ({
  categorias: [{ id: 'jantinha', nome: 'Jantinha' }, { id: 'espetos', nome: 'Espetos' }, { id: 'bebidas', nome: 'Bebidas' }],
  adicionais: { jantinha: [{ id: 'ovo', nome: 'Ovo', preco: 2 }, { id: 'bacon', nome: 'Bacon', preco: 4 }] },
  produtos: [
    { id: 2, nome: 'Jantinha', cat: 'jantinha', preco: 25, desc: '', fotos: [], ingredientes: ['cebola', 'vinagrete', 'arroz'], fixos: ['arroz'], escolha: { titulo: 'Escolha o espeto', cat: 'espetos' } },
    { id: 3, nome: 'Espeto de frango', cat: 'espetos', preco: 9, desc: '', fotos: [], ingredientes: [] },
    { id: 4, nome: 'Espeto de carne', cat: 'espetos', preco: 10, desc: '', fotos: [], ingredientes: [] },
    { id: 5, nome: 'Água', cat: 'bebidas', preco: 4, desc: '', fotos: [], ingredientes: [] },
  ],
  formasPagamento: [{ id: 'dinheiro', nome: 'Dinheiro', icone: 'dinheiro' }],
  lanchonete: { taxaEntrega: 5, mesas: 6 },
});

/** A janela de mentira no lugar de Fomito.dialogo: guarda o que ela mostra e deixa tocar, digitar, salvar e cancelar */
function janela() {
  const j = { abertas: 0 };
  j.dialogo = (cfg, aoAbrir) => new Promise((resolver) => {
    j.abertas++;
    j.cfg = cfg;
    j.obs = cfg.campos[0].valor;
    const els = {};
    const ouvintes = {};
    const novo = () => ({ textContent: '', innerHTML: '', hidden: false, classList: { add() {}, toggle() {} }, setAttribute() {}, insertAdjacentHTML() {}, querySelectorAll: () => [] });
    j.camada = { querySelector: (s) => (els[s] ||= novo()), querySelectorAll: () => [], addEventListener: (t, f) => (ouvintes[t] ||= []).push(f) };
    aoAbrir(j.camada);
    j.botao = () => real(els['[type=submit]'].textContent);
    j.entendi = () => (els['[data-p-entendi]'].hidden ? '' : els['[data-p-entendi]'].innerHTML);
    j.tocar = (mapa) => (ouvintes.click || []).forEach((f) => f({ target: { closest: (s) => mapa[s] || null } }));
    j.mudar = (bloco, valor) => (ouvintes.change || []).forEach((f) => f({ target: { value: String(valor), closest: (s) => (s === bloco ? {} : null) } }));
    j.digitar = (obs) => { j.obs = obs; cfg.aoDigitar({ obs }, j.camada); };
    /** O botão de baixo: confere como a janela de verdade (validar) e devolve a linha */
    j.salvar = () => { const erro = cfg.campos[0].validar(j.obs); if (erro) return erro; resolver({ obs: j.obs }); return null; };
    j.cancelar = () => resolver(null); // Cancelar, ✕ ou Esc: Fomito.dialogo devolve null
  });
  j.adicional = (id, passo = 1) => j.tocar({ '.personalizar__adicionais': {}, '[data-adicional]': { dataset: { adicional: id } }, '[data-adicional-passo]': { dataset: { adicionalPasso: String(passo) } } });
  j.qtd = (passo) => j.tocar({ '[data-p-qtd]': { dataset: { pQtd: String(passo) } } });
  j.ingrediente = (nome) => j.tocar({ '[data-p-ing]': { dataset: { pIng: nome } } });
  j.espeto = (id) => j.mudar('.personalizar__inclusos', id);
  return j;
}
const vez = () => new Promise((r) => setImmediate(r)); // os toques que abrem a janela são assíncronos

/** Contexto com o cardápio e os arquivos compartilhados de verdade (dados, utils, tirar-da-obs e personalizar) */
function contexto(cardapio, extra = {}) {
  const j = janela();
  const avisos = [];
  const ctx = {
    console, Date, JSON, Math, Number, String, Set, Map, Object, Array, Promise, Error, RegExp, Intl,
    document: { addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: () => ({}), body: { appendChild: (x) => x, classList: { contains: () => false } } },
    setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, clearTimeout() {}, requestAnimationFrame: () => 1, MutationObserver: class { observe() {} },
    navigator: {}, location: { search: '', pathname: '/' }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, addEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    __aviso: (msg, tipo) => avisos.push([msg, tipo]),
    ...extra,
  };
  ctx.window = ctx;
  ctx.Fomito = { estado: { sessao: { perfil: 'admin', permissoes: [] }, cardapio, comandas: { abertas: [], fechadas: [] }, pedidos: [] } };
  vm.createContext(ctx);
  for (const arq of ['permissoes.js', 'dados.js', 'utils.js', 'tirar-da-obs.js', 'personalizar.js']) vm.runInContext(ler(`compartilhado/js/${arq}`), ctx, { filename: arq });
  Object.assign(ctx.Fomito, { dialogo: j.dialogo, foto: () => '<foto>', icone: (n) => `[${n}]`, toast: (msg, tipo) => avisos.push([msg, tipo]) });
  return { ctx, j, avisos, rodar: (codigo) => vm.runInContext(codigo, ctx) };
}

/* ---------- A janela compartilhada (garçom e painel) ---------- */
const JANTINHA = { id: 2, qtd: 1, extras: ['ovo', 'ovo', 'bacon'], sem: ['cebola', 'vinagrete'], obs: 'Bem passado, sem vinagrete', escolha: 4 };

test('janela de personalizar: editando, abre preenchida e o botão vira "Salvar alterações · R$ X"', async () => {
  const { ctx, j } = contexto(CARDAPIO());
  const P = ctx.Fomito.personalizar;
  /* Produto novo: "Adicionar" */
  let aberta = P.abrir(2, null);
  assert.equal(j.botao(), 'Adicionar · R$ 25,00');
  j.cancelar();
  assert.equal(await aberta, null);
  /* Editando: tudo marcado como o item tem */
  aberta = P.abrir(2, copia(JANTINHA));
  assert.equal(j.botao(), 'Salvar alterações · R$ 33,00', 'R$ 25 + 2 ovos + bacon');
  assert.equal(real(j.cfg.confirmar), 'Salvar alterações · R$ 33,00');
  assert.equal(j.cfg.campos[0].valor, 'Bem passado, sem vinagrete');
  assert.match(j.cfg.topo, /name="p-incluso" value="4" checked/);
  assert.match(j.cfg.topo, /data-adicional="ovo"[\s\S]*?adicional-qtd__n" aria-live="polite">2</);
  assert.match(j.cfg.topo, /data-p-qtd-valor>1</);
  assert.match(j.entendi(), /sem vinagrete/, 'o que veio da observação aparece como antes');
  j.salvar();
  assert.deepEqual(copia(await aberta), JANTINHA, 'salvar sem mudar nada devolve o mesmo item');
});

test('janela de personalizar: trocar o adicional muda o preço, a quantidade vale e cancelar devolve null', async () => {
  const { ctx, j } = contexto(CARDAPIO());
  const P = ctx.Fomito.personalizar;
  let aberta = P.abrir(2, copia(JANTINHA));
  j.adicional('bacon', -1);
  assert.equal(j.botao(), 'Salvar alterações · R$ 29,00');
  j.qtd(1);
  j.qtd(1);
  assert.equal(j.botao(), 'Salvar alterações · R$ 87,00', '3 de R$ 29');
  j.espeto(3);
  j.salvar();
  assert.deepEqual(copia(await aberta), { ...JANTINHA, qtd: 3, extras: ['ovo', 'ovo'], escolha: 3 });
  /* Cancelar depois de mexer: nada volta (quem chamou não troca a linha) */
  aberta = P.abrir(2, copia(JANTINHA));
  j.adicional('ovo', 1);
  j.qtd(1);
  j.cancelar();
  assert.equal(await aberta, null);
});

test('janela de personalizar: o ingrediente tirado pela observação não duplica ao reabrir', async () => {
  const { ctx, j, avisos } = contexto(CARDAPIO());
  const P = ctx.Fomito.personalizar;
  let aberta = P.abrir(2, copia(JANTINHA));
  /* O vinagrete veio da observação: tocar nele avisa que já está lá (não é "tocado" duas vezes) */
  j.ingrediente('vinagrete');
  assert.deepEqual(avisos.at(-1), ['Já está na observação: sem vinagrete', 'info']);
  j.salvar();
  let linha = copia(await aberta);
  assert.deepEqual(linha.sem, ['cebola', 'vinagrete']);
  /* Reabrir de novo: continua um vinagrete só */
  aberta = P.abrir(2, linha);
  j.salvar();
  linha = copia(await aberta);
  assert.deepEqual(linha.sem, ['cebola', 'vinagrete']);
  /* Apagou o "sem vinagrete" da observação: o vinagrete volta (não ficou preso como tocado) */
  aberta = P.abrir(2, linha);
  j.digitar('Bem passado');
  assert.equal(j.entendi(), '');
  j.salvar();
  assert.deepEqual(copia(await aberta), { ...JANTINHA, obs: 'Bem passado', sem: ['cebola'] });
});

test('janela de personalizar: espeto que saiu da escolha pede para escolher de novo', async () => {
  const c = CARDAPIO();
  c.produtos[0].escolha.fora = [4];
  const { ctx, j } = contexto(c);
  const aberta = ctx.Fomito.personalizar.abrir(2, copia(JANTINHA));
  assert.doesNotMatch(j.cfg.topo, /name="p-incluso" value="\d+" checked/);
  assert.equal(j.salvar(), 'Escolha o espeto.', 'não salva sem o espeto');
  j.espeto(3);
  assert.equal(j.salvar(), null);
  assert.equal((await aberta).escolha, 3);
});

/* ---------- App do garçom: a rodada que ainda não foi enviada ---------- */
function garcom(cardapio = CARDAPIO()) {
  const enviados = [];
  const camada = { innerHTML: '', className: '', isConnected: true, ouvintes: {}, querySelector: () => null, addEventListener(t, f) { (this.ouvintes[t] ||= []).push(f); }, remove() { this.isConnected = false; } };
  const c = contexto(cardapio, { __enviar: (itens) => enviados.push(copia(itens)) });
  c.ctx.document.createElement = () => camada;
  Object.assign(c.ctx.Fomito, { enviandoChave: () => false });
  const fonte = ler('garcom/garcom.js');
  const de = fonte.indexOf('function abrirLancamento(mesa)');
  const ate = fonte.indexOf('/* ---------- 5. FECHAR CONTA');
  assert.ok(de > 0 && ate > de, 'o trecho do Lançar itens do garçom');
  c.rodar(`
    const dados = Fomito.dados, moeda = Fomito.moeda, icone = (n) => "[" + n + "]";
    const toast = (msg, tipo) => __aviso(msg, tipo);
    const comandas = { esquecerRodada() {}, lancar: async (mesa, itens) => { __enviar(itens); return {}; } };
    const soSemCozinha = () => false;
    function atualizarTudo() {}
    function avisoPalavra() {}
    ${fonte.slice(de, ate)}
    abrirLancamento({ numero: 3, comanda: { nome: "Ana" } });`);
  const tocar = async (mapa) => { camada.ouvintes.click.forEach((f) => f({ target: { closest: (s) => mapa[s] || null } })); await vez(); };
  return {
    ...c, camada, enviados,
    adicionar: (id) => tocar({ '[data-adicionar]': { dataset: { adicionar: String(id) } } }),
    editar: (i) => tocar({ '[data-editar-linha]': { dataset: { editarLinha: String(i) } } }),
    enviar: () => tocar({ '[data-enviar]': {} }),
    /** As linhas na tela, na ordem: "nome · preço · quantidade" */
    linhas: () => [...camada.innerHTML.matchAll(/<div class="lancar__item" data-item="\d+">[\s\S]*?<span class="forte">([^<]+)<\/span> <span class="pequeno suave num">([^<]+)<\/span>[\s\S]*?<span>(\d+)<\/span>/g)].map((m) => `${m[1]} · ${real(m[2])} · ${m[3]}`),
  };
}

test('garçom: Personalizar/Editar abre a janela preenchida e troca o item no mesmo lugar', async () => {
  const g = garcom();
  await g.adicionar(5);
  await g.adicionar(2); // a jantinha pede o espeto: abre a janela
  assert.equal(g.j.botao(), 'Adicionar · R$ 25,00');
  g.j.espeto(4);
  g.j.adicional('ovo');
  g.j.ingrediente('cebola');
  g.j.digitar('sem vinagrete');
  g.j.salvar();
  await vez();
  await g.adicionar(5);
  assert.deepEqual(g.linhas(), ['Água · R$ 4,00 · 1', 'Jantinha · R$ 27,00 · 1', 'Água · R$ 4,00 · 1']);
  /* O botão de cada item: ícone editar, "Personalizar" no item sem mudança e "Editar" no personalizado */
  assert.match(g.camada.innerHTML, /<button class="link pequeno link-editar" data-editar-linha="0" aria-label="Personalizar Água">\[editar\]Personalizar<\/button>/);
  assert.match(g.camada.innerHTML, /data-editar-linha="1" aria-label="Editar Jantinha">\[editar\]Editar<\/button>/);

  /* Editar sem mudar nada: o item fica igual */
  await g.editar(1);
  assert.equal(g.j.botao(), 'Salvar alterações · R$ 27,00');
  assert.equal(g.j.cfg.campos[0].valor, 'sem vinagrete');
  assert.match(g.j.entendi(), /sem vinagrete/);
  g.j.salvar();
  await vez();
  assert.deepEqual(g.linhas(), ['Água · R$ 4,00 · 1', 'Jantinha · R$ 27,00 · 1', 'Água · R$ 4,00 · 1']);

  /* Trocar o adicional e a quantidade: muda o preço, no mesmo lugar, sem duplicar */
  await g.editar(1);
  g.j.adicional('bacon');
  assert.equal(g.j.botao(), 'Salvar alterações · R$ 31,00');
  g.j.qtd(1);
  assert.equal(g.j.botao(), 'Salvar alterações · R$ 62,00');
  g.j.salvar();
  await vez();
  assert.deepEqual(g.linhas(), ['Água · R$ 4,00 · 1', 'Jantinha · R$ 62,00 · 2', 'Água · R$ 4,00 · 1']);

  /* Cancelar (ou ✕ ou Esc) depois de mexer: nada muda */
  const antes = g.camada.innerHTML;
  await g.editar(1);
  g.j.adicional('ovo');
  g.j.qtd(1);
  g.j.cancelar();
  await vez();
  assert.equal(g.camada.innerHTML, antes);

  /* A segunda água editada até ficar igual à primeira: na tela continuam 2 itens; vão juntos para a cozinha */
  await g.editar(2);
  g.j.digitar('gelada');
  g.j.salvar();
  await vez();
  await g.editar(2);
  assert.equal(g.j.cfg.campos[0].valor, 'gelada');
  g.j.digitar('');
  g.j.salvar();
  await vez();
  await g.enviar();
  assert.deepEqual(g.enviados[0], [
    { id: 5, qtd: 2, extras: [], sem: [], obs: '' },
    { id: 2, qtd: 2, extras: ['ovo', 'bacon'], sem: ['cebola', 'vinagrete'], obs: 'sem vinagrete', escolha: 4 },
  ]);
});

test('garçom: item que esgotou depois de entrar na rodada não abre a janela', async () => {
  const g = garcom();
  await g.adicionar(5);
  const abertas = g.j.abertas;
  g.rodar('Fomito.produto(5).esgotado = true');
  await g.editar(0);
  assert.equal(g.j.abertas, abertas, 'a janela não abriu');
  assert.deepEqual(g.avisos.at(-1), ['Água está esgotado no momento. Remova o item para continuar.', 'info']);
  assert.match(g.camada.innerHTML, /data-linha-qtd="0,-1" aria-label="Diminuir">\[lixo\]/, 'o − até a lixeira continua');
  /* Saiu do cardápio: o aviso não usa o nome de mentira ("Item fora do cardápio") */
  g.rodar('Fomito.dados.produtos = Fomito.dados.produtos.filter((p) => p.id !== 5)');
  await g.editar(0);
  assert.deepEqual(g.avisos.at(-1), ['Este item saiu do cardápio. Remova o item para continuar.', 'info']);
});

test('garçom: os itens já enviados continuam com "Remover da conta" (sem a janela de editar)', () => {
  const fonte = ler('garcom/garcom.js');
  assert.match(fonte, /function abrirTirarItem\(mesa, ri, ii\)/);
  const comanda = fonte.slice(fonte.indexOf('function renderComanda()'), fonte.indexOf('async function trocarPalavra'));
  assert.doesNotMatch(comanda, /data-editar-linha|Fomito\.personalizar|P\.abrir/, 'a comanda (rodadas enviadas) não edita item');
});

/* ---------- Painel: Lançar pedido, Lançar itens da mesa e Editar pedido ---------- */
function painel(cardapio = CARDAPIO()) {
  const c = contexto(cardapio, { toast: (msg, tipo) => c.avisos.push([msg, tipo]), icone: (n) => `[${n}]`, moeda: (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}` });
  for (const arq of ['pedidos.js', 'comandas.js']) c.rodar(ler(`compartilhado/js/${arq}`));
  Object.assign(c.ctx.Fomito, { clientes: { buscar: () => null }, caixa: { aberto: () => true }, config: { ler: () => ({ impressao: {} }) } });
  c.rodar(`const dados = Fomito.dados; const veValores = () => Fomito.veValores(); const pode = (k) => Fomito.pode(k);`);
  c.rodar(ler('painel/pedido.js'));
  c.ctx.$ = (s) => (s === '#lancarPedido' ? {} : null); // a janela do Lançar pedido está aberta
  let redesenhos = 0;
  c.ctx.atualizarItensNovo = () => { redesenhos++; };
  return { ...c, redesenhos: () => redesenhos, linhas: () => copia(c.rodar('novo.linhas')) };
}

test('painel: Personalizar/Editar no Lançar pedido troca o item no mesmo lugar e Cancelar não muda nada', async () => {
  const p = painel();
  const AGUA = { id: 5, qtd: 1, extras: [], sem: [], obs: '' };
  p.ctx.linhasIniciais = [AGUA, JANTINHA, AGUA];
  p.rodar('novo = { modo: "balcao", linhas: JSON.parse(JSON.stringify(linhasIniciais)), cat: "", busca: "", nome: "", end: {} }');
  /* O botão de cada item: ícone editar e o nome no aria-label */
  const html = p.rodar('itensDoNovo()');
  assert.match(html, /<button class="link pequeno link-editar" data-editar-linha="0" aria-label="Personalizar Água">\[editar\]Personalizar<\/button>/);
  assert.match(html, /data-editar-linha="1" aria-label="Editar Jantinha">\[editar\]Editar<\/button>/);

  /* Editar sem mudar nada */
  let feito = p.rodar('personalizarNovo({ indice: 1 })');
  assert.equal(p.j.botao(), 'Salvar alterações · R$ 33,00');
  p.j.salvar();
  await feito;
  assert.deepEqual(p.linhas(), [AGUA, JANTINHA, AGUA]);

  /* Trocar o adicional e a quantidade */
  feito = p.rodar('personalizarNovo({ indice: 1 })');
  p.j.adicional('ovo', -1);
  p.j.qtd(1);
  assert.equal(p.j.botao(), 'Salvar alterações · R$ 62,00');
  p.j.salvar();
  await feito;
  assert.deepEqual(p.linhas(), [AGUA, { ...JANTINHA, qtd: 2, extras: ['bacon', 'ovo'] }, AGUA], 'no mesmo lugar, sem duplicar');
  assert.equal(p.rodar('totalNovo()'), 4 + 62 + 4);

  /* Cancelar: nada muda e a tela nem redesenha */
  const redesenhos = p.redesenhos();
  feito = p.rodar('personalizarNovo({ indice: 1 })');
  p.j.adicional('bacon');
  p.j.cancelar();
  await feito;
  assert.equal(p.redesenhos(), redesenhos);
  assert.deepEqual(p.linhas(), [AGUA, { ...JANTINHA, qtd: 2, extras: ['bacon', 'ovo'] }, AGUA]);

  /* Duas águas iguais: na tela ficam separadas e vão juntas no lançamento */
  assert.deepEqual(copia(p.rodar('itensNovo()')).find((i) => i.id === 5), { id: 5, qtd: 2, extras: [], sem: [], obs: '' });
});

test('painel: Editar pedido reabre o item com o tirado pela observação sem duplicar; esgotado só abre se o pedido já tinha', async () => {
  const p = painel();
  /* O item como o servidor guardou: [id, qtd, adicionais, observação, preço, nome, tirados] */
  const ITEM = [2, 1, ['ovo', 'ovo', 'bacon'], 'SEM cebola, SEM vinagrete · INCLUSO Espeto de carne · Bem passado, sem vinagrete', 33, 'Jantinha', ['cebola', 'vinagrete']];
  p.ctx.ITEM = ITEM;
  const linha = copia(p.rodar('linhaDoItem(ITEM)'));
  assert.deepEqual(linha, JANTINHA);
  p.rodar('novo = { editando: 12, pedido: { num: 12, modo: "balcao", itens: [ITEM], total: 33 }, modo: "balcao", linhas: [linhaDoItem(ITEM)], cat: "", busca: "", nome: "", end: {} }');
  let feito = p.rodar('personalizarNovo({ indice: 0 })');
  assert.equal(p.j.botao(), 'Salvar alterações · R$ 33,00');
  assert.match(p.j.entendi(), /sem vinagrete/);
  p.j.salvar();
  await feito;
  assert.deepEqual(p.linhas(), [JANTINHA], 'sem "vinagrete" duas vezes');
  /* Esgotou depois: o pedido já tinha a jantinha (o servidor aceita: aceitarEsgotados), então a janela abre */
  p.rodar('Fomito.produto(2).esgotado = true');
  const abertas = p.j.abertas;
  feito = p.rodar('personalizarNovo({ indice: 0 })');
  assert.equal(p.j.abertas, abertas + 1);
  p.j.cancelar();
  await feito;
  /* No Lançar pedido (pedido novo), o item que esgotou não abre a janela */
  p.rodar('novo = { modo: "balcao", linhas: [linhaDoItem(ITEM)], cat: "", busca: "", nome: "", end: {} }');
  await p.rodar('personalizarNovo({ indice: 0 })');
  assert.equal(p.j.abertas, abertas + 1, 'não abriu de novo');
  assert.deepEqual(p.avisos.at(-1), ['Jantinha está esgotado no momento. Remova o item para continuar.', 'info']);
});

test('painel: Lançar pedido e Editar pedido só para quem vê os valores (a janela mostra preços)', () => {
  assert.match(ler('painel/painel.js'), /\$\{veValores\(\) \? `<div class="pagina-acoes"><button class="btn btn--primario btn--sm" data-lancar-pedido>/);
  assert.match(ler('painel/pedido.js'), /p\.status === "novo" && !Fomito\.pedidos\.pagoAntes\(p\) && valores \? `<button class="btn btn--contorno" data-fechar data-editar-pedido=/);
  assert.match(ler('painel/comandas.js'), /if \(!veValores\(\)\) return abrirMesaSemValores\(mesa\);/, 'Lançar itens da mesa: a Cozinha abre a mesa sem lançar');
});

test('o servidor confere o item editado como um item novo', { skip: pular }, async () => {
  const { montarItens } = require('../src/regras');
  const { ctx, j } = contexto(CARDAPIO());
  const P = ctx.Fomito.personalizar;
  /* Editado: tirou o bacon */
  let aberta = P.abrir(2, copia(JANTINHA));
  j.adicional('bacon', -1);
  j.salvar();
  const editado = copia(await aberta);
  /* O mesmo, montado do zero */
  aberta = P.abrir(2, null);
  j.espeto(4);
  j.adicional('ovo');
  j.adicional('ovo');
  j.ingrediente('cebola');
  j.digitar('Bem passado, sem vinagrete');
  j.salvar();
  const novo = copia(await aberta);
  assert.deepEqual(editado, novo);
  const [a, b] = montarItens(CARDAPIO(), [editado, novo]);
  assert.deepEqual(a, b);
  assert.equal(a.preco, 29);
  assert.equal(copia(P.paraEnviar([editado, novo]))[0].qtd, 2, 'iguais vão juntos');
});

test.after(() => { if (require.cache[require.resolve('../src/db')]) return require('../src/db').pool.end(); });
