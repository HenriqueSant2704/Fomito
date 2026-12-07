// Velocidade das telas (mudança do Miguel, 07/12) e correções da revisão (07/12).
//  1. A ?v=<versão> nos .js e .css do HTML de cada tela (src/versao-arquivos.js · comVersao).
//  2. O Cache-Control de cada arquivo: "immutable" só em produção e só com a versão DESTE servidor; o resto no-cache.
//  3. api.js num navegador de mentira (node:vm): os scripts da tela baixam juntos (preload), mas rodam um de cada vez,
//     na ordem, e param no primeiro que falhar (a tela de erro aparece e nada depois dele roda).
//  4. O resumo dos caixas (ponte.resumoDoDia): consultas juntas no pool e uma de cada vez numa transação (pg 9).
// Sem servidor: chama as funções direto. Só o item 4 usa o banco de teste.
const { zerar, abrirGaveta, pular } = require('./ajuda-banco'); // antes de qualquer ../src
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const va = require('../src/versao-arquivos');

const PUBLIC = path.join(__dirname, '..', 'public');
const TELAS = ['cliente', 'painel', 'garcom', 'motoboy', 'portal'];
const SERVER = fs.readFileSync(path.join(__dirname, '..', 'src', 'server.js'), 'utf8');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

/* ---------- 1. A versão no HTML ---------- */

test('versão dos arquivos: o commit publicado no Render; no local, a hora em que o servidor subiu', () => {
  const a = va.versaoDosArquivos({ RENDER_GIT_COMMIT: 'commit-a' });
  assert.match(a, /^[0-9a-f]{10}$/);
  assert.equal(va.versaoDosArquivos({ RENDER_GIT_COMMIT: 'commit-a' }, 1), a, 'o mesmo commit dá a mesma versão em todas as instâncias');
  assert.notEqual(va.versaoDosArquivos({ RENDER_GIT_COMMIT: 'commit-b' }), a, 'publicação nova, versão nova');
  assert.equal(va.versaoDosArquivos({}, 1000), va.versaoDosArquivos({}, 1000));
  assert.notEqual(va.versaoDosArquivos({}, 1000), va.versaoDosArquivos({}, 2000), 'local: muda a cada vez que o servidor sobe');
  /* O server.js usa a mesma função, com o process.env */
  assert.match(SERVER, /const VERSAO_ARQUIVOS = versaoArquivos\.versaoDosArquivos\(\);/);
});

test('?v=: só nos .js e .css do próprio site, sem mexer em endereço de fora', () => {
  const html = `<link rel="stylesheet" href="painel.css"><script src="../compartilhado/js/api.js"></script>
    <script src="https://cdn.exemplo.com/x.js"></script><link href="//fonts.exemplo.com/y.css"><img src="logo.png">
    <script>Fomito.iniciar(['a.js', "../b/c.js"]);</script>`;
  const r = va.comVersao(html, 'V1');
  assert.match(r, /href="painel\.css\?v=V1"/);
  assert.match(r, /src="\.\.\/compartilhado\/js\/api\.js\?v=V1"/);
  assert.match(r, /'a\.js\?v=V1', "\.\.\/b\/c\.js\?v=V1"/);
  assert.match(r, /src="https:\/\/cdn\.exemplo\.com\/x\.js"/, 'endereço de fora fica igual');
  assert.match(r, /href="\/\/fonts\.exemplo\.com\/y\.css"/);
  assert.match(r, /src="logo\.png"/);
});

for (const tela of TELAS) {
  test(`?v= no HTML da tela ${tela}: cada .js e .css (inclusive a lista do Fomito.iniciar) leva a versão, na mesma ordem`, () => {
    const original = fs.readFileSync(path.join(PUBLIC, tela, 'index.html'), 'utf8');
    const html = va.comVersao(original, 'abc123');
    const locais = [...original.matchAll(/(["'])((?!https?:|\/\/)[^"'\s]+\.(?:js|css))\1/g)].map((m) => m[2]);
    assert.ok(locais.length >= 5, 'a tela cita os seus arquivos');
    const comV = [...html.matchAll(/(["'])((?!https?:|\/\/)[^"'\s]+\.(?:js|css))\?v=abc123\1/g)].map((m) => m[2]);
    assert.deepEqual(comV, locais, 'todos, na mesma ordem');
    assert.ok(!/\.(?:js|css)["']/.test(html.replace(/(["'])(?:https?:|\/\/)[^"']*\1/g, '')), 'nenhum .js ou .css local ficou sem a versão');
    assert.ok(!html.includes('?v=abc123?v='), 'sem versão dobrada');
    for (const u of comV) assert.ok(fs.existsSync(path.resolve(PUBLIC, tela, u)), `o arquivo existe: ${u}`);
    /* A lista do Fomito.iniciar sai com a versão (o preload e o <script> pedem o mesmo endereço) */
    const lista = html.match(/Fomito\.iniciar\(\[([\s\S]*?)\]\)/);
    assert.ok(lista, 'a tela abre pelo Fomito.iniciar');
    const itens = [...lista[1].matchAll(/["']([^"']+)["']/g)].map((m) => m[1]);
    assert.ok(itens.length > 0 && itens.every((u) => u.endsWith('.js?v=abc123')));
  });
}

test('server.js: as telas saem pelo comVersao e no-cache; o HTML só fica guardado na memória em produção', () => {
  assert.match(SERVER, /const PRODUCAO = process\.env\.NODE_ENV === 'production';/);
  assert.match(SERVER, /const comVersao = \(html\) => versaoArquivos\.comVersao\(html, VERSAO_ARQUIVOS\);/);
  assert.match(SERVER, /html = comVersao\(fs\.readFileSync\(path\.join\(PUBLIC, tela, 'index\.html'\), 'utf8'\)\)/);
  assert.match(SERVER, /if \(PRODUCAO\) htmlGuardado\.set\(tela, html\);/);
});

/* ---------- 2. Cache-Control ---------- */

test('Cache-Control: "immutable" só em produção e só com a versão deste servidor', () => {
  const V = 'abc123';
  const prod = { versao: V, producao: true };
  const local = { versao: V, producao: false };
  /* Versão certa, em produção: guarda por 1 ano */
  assert.equal(va.cacheDoArquivo('/p/painel/painel.js', V, prod), 'public, max-age=31536000, immutable');
  assert.equal(va.cacheDoArquivo('/p/painel/painel.css', V, prod), 'public, max-age=31536000, immutable');
  assert.equal(va.GUARDAR, 'public, max-age=31536000, immutable');
  /* Versão errada (instância velha recebendo a chave nova durante a publicação, ou o contrário): confere sempre */
  assert.equal(va.cacheDoArquivo('/p/painel/painel.js', 'outra', prod), 'no-cache');
  assert.equal(va.cacheDoArquivo('/p/painel/painel.css', 'abc12', prod), 'no-cache');
  assert.equal(va.cacheDoArquivo('/p/painel/painel.js', [V, V], prod), 'no-cache', '?v=…&v=… vira lista: não guarda');
  /* Sem versão */
  assert.equal(va.cacheDoArquivo('/p/painel/painel.js', undefined, prod), 'no-cache');
  assert.equal(va.cacheDoArquivo('/p/painel/painel.js', '', prod), 'no-cache');
  /* Local (fora de produção): nunca guarda, nem com a versão certa (o node --watch não reinicia ao mudar a tela) */
  assert.equal(va.cacheDoArquivo('/p/painel/painel.js', V, local), 'no-cache');
  assert.equal(va.cacheDoArquivo('/p/painel/painel.css', V, local), 'no-cache');
  assert.equal(va.cacheDoArquivo('/p/cliente/cliente.js', undefined, local), 'no-cache');
  /* HTML: sempre no-cache, com ou sem ?v= */
  assert.equal(va.cacheDoArquivo('/p/painel/index.html', V, prod), 'no-cache');
  assert.equal(va.cacheDoArquivo('/p/painel/index.html', undefined, local), 'no-cache');
  /* Outros arquivos (imagens, manifest): o padrão do express, como antes */
  assert.equal(va.cacheDoArquivo('/p/garcom/manifest.webmanifest', V, prod), null);
  assert.equal(va.cacheDoArquivo('/p/compartilhado/img/logo.png', V, prod), null);
});

test('server.js: o express.static usa o cacheDoArquivo com a versão e o modo do servidor (sem outro "immutable" solto)', () => {
  assert.match(SERVER, /const cache = versaoArquivos\.cacheDoArquivo\(arquivo, res\.req\?\.query\?\.v, \{ versao: VERSAO_ARQUIVOS, producao: PRODUCAO \}\);\s*if \(cache\) res\.set\('Cache-Control', cache\);/);
  /* O único "immutable" no server.js é o das fotos do cardápio (/img/:id, endereço único por foto) */
  assert.equal((SERVER.match(/immutable/g) || []).length, 1);
  assert.match(SERVER, /'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Security-Policy'/);
});

/* ---------- 3. Ordem dos scripts (api.js em node:vm) ---------- */

const JS = path.join(PUBLIC, 'compartilhado', 'js');
const REDE = fs.readFileSync(path.join(JS, 'rede.js'), 'utf8');
const API = fs.readFileSync(path.join(JS, 'api.js'), 'utf8');
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
async function esperarAte(cond, nome, ms = 3000) {
  const fim = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > fim) throw new Error(`não aconteceu: ${nome}`);
    await esperar(5);
  }
}

/** Navegador mínimo: guarda os <link> do head e os <script> do body, e o HTML da tela de erro */
function navegador() {
  const ouvintes = {};
  const elemento = (tag = 'div') => {
    const el = {
      tagName: tag.toUpperCase(), atributos: {}, style: { setProperty() {} }, dataset: {}, innerHTML: '', textContent: '', className: '',
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      setAttribute(k, v) { el.atributos[k] = String(v); }, removeAttribute(k) { delete el.atributos[k]; },
      appendChild: (c) => c, querySelector: () => elemento(), addEventListener() {}, remove() {}, insertAdjacentHTML() {},
    };
    return el;
  };
  const head = elemento('head');
  const body = elemento('body');
  const links = [];
  const scripts = [];
  const erros = [];
  head.appendChild = (c) => { if (c.tagName === 'LINK') links.push(c); return c; };
  body.appendChild = (c) => { if (c.tagName === 'SCRIPT') scripts.push(c); return c; };
  body.insertAdjacentHTML = (_, html) => erros.push(html);
  const document = {
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => true,
    visibilityState: 'visible', documentElement: elemento('html'), head, body,
    createElement: (tag) => elemento(tag),
  };
  const resposta = (corpo) => ({ ok: true, status: 200, json: async () => corpo });
  const ctx = {
    console, document,
    fetch: async (url) => resposta(url.startsWith('/api/estado') ? { sessao: { nome: 'Ana', usuario: 'ana', perfil: 'garcom' }, versao: 1 } : {}),
    EventSource: class { constructor() { this.readyState = 0; } addEventListener() {} close() {} },
    navigator: { onLine: true },
    location: { pathname: '/garcom/', search: '', href: 'http://loja.teste/garcom/', replace() {}, reload() {} },
    history: { replaceState() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    crypto: { randomUUID: () => `aparelho-${Math.random().toString(36).slice(2)}` },
    URLSearchParams, URL, AbortController,
    CustomEvent: class { constructor(type, op) { this.type = type; this.detail = op?.detail; } },
    setTimeout: (f, ms) => { const t = setTimeout(f, ms); t.unref?.(); return t; },
    clearTimeout,
    setInterval: (f, ms) => { const t = setInterval(f, ms); t.unref?.(); return t; },
    clearInterval,
    alert() {},
    addEventListener(tipo, f) { (ouvintes[tipo] ||= []).push(f); }, removeEventListener() {}, dispatchEvent: () => true,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(REDE, ctx, { filename: 'rede.js' });
  vm.runInContext(API, ctx, { filename: 'api.js' });
  return { F: ctx.Fomito, links, scripts, erros };
}

const LISTA = ['../compartilhado/js/a.js?v=1', '../compartilhado/js/b.js?v=1', 'c.js?v=1'];

test('scripts da tela: todos baixam juntos (preload) logo na abertura, antes mesmo do estado chegar', () => {
  const n = navegador();
  const abrindo = n.F.iniciar(LISTA);
  /* adiantarScripts roda antes do primeiro await: os preloads já estão no head */
  assert.deepEqual(n.links.map((l) => [l.rel, l.as, l.href]), LISTA.map((u) => ['preload', 'script', u]));
  assert.equal(n.scripts.length, 0, 'nenhum roda antes do estado chegar');
  abrindo.catch(() => {});
});

test('scripts da tela: rodam um de cada vez, na ordem da lista', { timeout: 10000 }, async () => {
  const n = navegador();
  const abrindo = n.F.iniciar(LISTA);
  for (let i = 0; i < LISTA.length; i++) {
    await esperarAte(() => n.scripts.length === i + 1, `o script ${i + 1} entrar`);
    await esperar(30);
    assert.equal(n.scripts.length, i + 1, 'o seguinte só entra depois que o anterior carregou');
    assert.equal(n.scripts[i].src, LISTA[i]);
    assert.equal(n.scripts[i].async, false);
    n.scripts[i].onload();
  }
  await abrindo;
  assert.deepEqual(n.scripts.map((s) => s.src), LISTA);
  assert.deepEqual(n.erros, [], 'sem tela de erro');
});

test('scripts da tela: se um falha, os seguintes não rodam e aparece a tela de erro', { timeout: 10000 }, async () => {
  const n = navegador();
  const abrindo = n.F.iniciar(LISTA);
  await esperarAte(() => n.scripts.length === 1, 'o primeiro script entrar');
  n.scripts[0].onload();
  await esperarAte(() => n.scripts.length === 2, 'o segundo script entrar');
  n.scripts[1].onerror(); // b.js não baixou
  await abrindo;
  await esperar(30);
  assert.deepEqual(n.scripts.map((s) => s.src), LISTA.slice(0, 2), 'c.js (que depende de b.js) nunca entrou na página');
  assert.equal(n.erros.length, 1, 'a tela de erro apareceu');
  assert.match(n.erros[0], /Não foi possível carregar \.\.\/compartilhado\/js\/b\.js\?v=1/);
});

test('api.js: o laço em sequência voltou (sem Promise.all nos scripts)', () => {
  assert.match(API, /for \(const src of scripts\) await carregarScript\(src\);/);
  assert.ok(!/Promise\.all\(scripts\.map\(carregarScript\)\)/.test(API));
  assert.match(API, /adiantarScripts\(scripts\);/);
});

/* ---------- 4. Resumo dos caixas: pool × transação ---------- */

/** Conta quantas consultas ficam no ar ao mesmo tempo */
function medir(consulta) {
  const m = { emVoo: 0, max: 0, total: 0 };
  m.query = (...a) => {
    m.emVoo++; m.total++; m.max = Math.max(m.max, m.emVoo);
    return Promise.resolve(consulta(...a)).finally(() => { m.emVoo--; });
  };
  return m;
}

test('resumo dos caixas: consultas juntas no pool e uma de cada vez numa transação, com o mesmo resultado', { skip: pular }, async () => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  await abrirGaveta(s, 0); // uma sessão aberta: entra a soma da sessão (sessoes.totais) no resumo
  const ponte = require('../src/caixa/ponte');

  /* Pool (c = db): as consultas vão juntas */
  const original = db.query;
  const noPool = medir(original);
  db.query = noPool.query;
  let pelaPool;
  try { pelaPool = await ponte.resumoDoDia(db); } finally { db.query = original; }
  assert.ok(noPool.max > 1, `no pool vão juntas (no ar ao mesmo tempo: ${noPool.max})`);
  assert.ok(pelaPool.caixas.some((k) => k.sessao), 'a gaveta aparece aberta');

  /* Transação (c ≠ db): uma de cada vez, sem o aviso de "client já executando uma consulta" do pg */
  const avisos = [];
  const ouvir = (w) => avisos.push(String(w?.message || w));
  process.on('warning', ouvir);
  let naTx;
  let tx;
  try {
    naTx = await db.tx(async (client) => {
      tx = medir(client.query.bind(client));
      return ponte.resumoDoDia({ query: tx.query });
    });
  } finally { process.off('warning', ouvir); }
  assert.equal(tx.max, 1, 'numa transação, nunca duas consultas no ar ao mesmo tempo');
  assert.ok(tx.total >= 5, `todas as consultas passaram pelo client (${tx.total})`);
  assert.deepEqual(avisos.filter((a) => /already executing a query|deprecated/i.test(a)), []);
  assert.deepEqual(naTx, pelaPool, 'o mesmo resultado nos dois jeitos');
});
