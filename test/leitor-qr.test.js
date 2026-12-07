// Leitor do QR Code da mesa no cardápio (06/12, pedido do dono): Finalizar › Comer no local, sem ter lido o QR,
// mostra o botão "Ler o QR Code da mesa", que abre a câmera dentro da página (public/cliente/leitor-qr.js).
//   • codigoDoLink: só o link do cardápio desta loja com o código da mesa (outro site, javascript:, sem "m"... recusados);
//   • blocoLocal (cliente.js): o botão aparece sem mesa e some com a mesa;
//   • a janela, num DOM de mentira: a câmera desliga ao fechar (Esc, ✕), ao ler e se fechar antes da permissão;
//     QR de outro site não é usado; sem permissão ou fora do HTTPS, o aviso aparece embaixo do botão;
//   • usarMesaDoQR (cliente.js) e Fomito.usarMesa (api.js): o código segue o caminho do ?m=, sem recarregar;
//   • o jsQR copiado no projeto: versão e licença, carregado só quando o leitor abre, servido pelos arquivos estáticos.
// Não usa banco.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const RAIZ = path.join(__dirname, '..');
const LEITOR = fs.readFileSync(path.join(RAIZ, 'public', 'cliente', 'leitor-qr.js'), 'utf8');
const CLIENTE = fs.readFileSync(path.join(RAIZ, 'public', 'cliente', 'cliente.js'), 'utf8');
const VENDOR = path.join(RAIZ, 'public', 'compartilhado', 'js', 'vendor');
const ORIGEM = 'https://loja.teste';

/* Objetos criados dentro do vm têm outro protótipo: compara pelo conteúdo */
const limpo = (o) => JSON.parse(JSON.stringify(o));
const esperar = (ms = 0) => new Promise((ok) => setTimeout(ok, ms));
async function ate(condicao, nome, ms = 2000) {
  const fim = Date.now() + ms;
  while (!condicao()) {
    if (Date.now() > fim) throw new Error(`não aconteceu: ${nome}`);
    await esperar(5);
  }
}

/* ---------- DOM de mentira: só o que o leitor usa ---------- */
function criarElemento(tag) {
  const consultas = new Map();
  const ouvintes = {};
  const classes = new Set();
  let html = '';
  const el = {
    tagName: String(tag).toUpperCase(), filhos: [], pai: null, hidden: false, textContent: '', className: '', isConnected: true,
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c), toggle: (c, sim) => (sim ? classes.add(c) : classes.delete(c)) },
    get innerHTML() { return html; },
    set innerHTML(v) { html = String(v); consultas.clear(); },
    /* Acha pelo HTML escrito: "[data-x]" procura o atributo; "video", a etiqueta */
    querySelector(sel) {
      const marca = sel.startsWith('[') ? sel.slice(1, -1) : `<${sel}`;
      if (!html.includes(marca)) return null;
      if (!consultas.has(sel)) consultas.set(sel, criarElemento(sel.startsWith('[') ? 'div' : sel));
      return consultas.get(sel);
    },
    appendChild(f) { f.pai = el; f.isConnected = true; el.filhos.push(f); return f; },
    remove() { el.isConnected = false; if (el.pai) el.pai.filhos = el.pai.filhos.filter((x) => x !== el); el.pai = null; },
    addEventListener(t, f) { (ouvintes[t] ||= []).push(f); },
    disparar(t, ev) { (ouvintes[t] || []).slice().forEach((f) => f(ev)); },
    focus() { el.focado = true; },
    closest: () => null,
  };
  return el;
}

function pagina({ seguro = true, camera, lidos = [] } = {}) {
  const teclas = new Set();
  const body = criarElemento('body');
  const head = criarElemento('head');
  const document = {
    body, head,
    createElement: criarElemento,
    querySelector: (sel) => body.filhos.map((f) => f.querySelector(sel)).find(Boolean) || null,
    addEventListener(t, f) { if (t === 'keydown') teclas.add(f); },
    removeEventListener(t, f) { if (t === 'keydown') teclas.delete(f); },
  };
  const tracks = [];
  const pedidos = [];
  const novaStream = () => {
    const t = { parada: false, stop() { t.parada = true; } };
    tracks.push(t);
    return { getTracks: () => [t] };
  };
  class BarcodeDetector {
    static async getSupportedFormats() { return ['qr_code']; }
    async detect() { return lidos.splice(0, lidos.length).map((rawValue) => ({ rawValue })); }
  }
  const toasts = [];
  const ctx = {
    console, document, URL, BarcodeDetector,
    isSecureContext: seguro,
    location: { origin: ORIGEM },
    navigator: { mediaDevices: { getUserMedia: (op) => { pedidos.push(op); return camera ? camera(novaStream) : Promise.resolve(novaStream()); } } },
    setTimeout: (f, ms) => { const t = setTimeout(f, ms); t.unref?.(); return t; },
    clearTimeout,
  };
  ctx.window = ctx;
  ctx.Fomito = { icones: {}, icone: (n) => `<svg data-ic="${n}"></svg>`, toast: (m) => toasts.push(m), prenderFoco() {} };
  vm.createContext(ctx);
  vm.runInContext(LEITOR, ctx, { filename: 'leitor-qr.js' });
  /* O bloco "Sua mesa" do finalizar, com o botão e o lugar do aviso */
  const bloco = criarElemento('div');
  bloco.innerHTML = ctx.Fomito.leitorQR.botao();
  body.appendChild(bloco);
  const janela = () => body.filhos.find((f) => f.className.includes('leitor-qr'));
  return {
    L: ctx.Fomito.leitorQR, ctx, body, bloco, tracks, pedidos, toasts, lidos, janela,
    aviso: () => bloco.querySelector('[data-leitor-aviso]'),
    status: () => janela()?.querySelector('[data-leitor-status]'),
    tecla: (key) => [...teclas].forEach((f) => f({ key, stopPropagation() {}, preventDefault() {} })),
    teclas,
  };
}

/* ---------- 1. O conteúdo lido ---------- */
test('leitor: codigoDoLink aceita só o link do cardápio desta loja com o código da mesa', () => {
  const { L } = pagina();
  const ok = (texto, esperado = 'ab12cd') => assert.equal(L.codigoDoLink(texto, [ORIGEM]), esperado, texto);
  const nao = (texto, origens = [ORIGEM]) => assert.equal(L.codigoDoLink(texto, origens), null, String(texto));

  ok(`${ORIGEM}/?m=ab12cd`);
  ok(`${ORIGEM}/cliente/?m=ab12cd`);
  ok(`${ORIGEM}/cliente/index.html?m=ab12cd`);
  ok(`${ORIGEM}?m=ab12cd`);
  ok(`  ${ORIGEM}/?m=ab12cd  `);
  ok(`${ORIGEM}/?m=ab12cd#topo`);
  ok(`${ORIGEM}/?m=x9y8`, 'x9y8');
  assert.equal(L.codigoDoLink('https://fomito.onrender.com/?m=ab12cd', [ORIGEM, 'https://fomito.onrender.com']), 'ab12cd', 'outra origem informada (ex.: URL_PUBLICA)');

  nao('https://outra-loja.teste/?m=ab12cd');
  nao('https://loja.teste.golpe.com/?m=ab12cd');
  nao('https://loja.teste@golpe.com/?m=ab12cd');
  nao(`https://usuario@loja.teste/?m=ab12cd`);
  nao('http://loja.teste/?m=ab12cd', 'sem o HTTPS não é a mesma origem');
  nao('https://loja.teste:8443/?m=ab12cd');
  nao(`javascript:alert(1)//${ORIGEM}/?m=ab12cd`);
  nao('javascript:location="https://golpe.com/?m=ab12cd"');
  nao('data:text/html,<script>alert(1)</script>');
  nao(`${ORIGEM}/`);
  nao(`${ORIGEM}/?mesa=ab12cd`);
  nao(`${ORIGEM}/?m=`);
  nao(`${ORIGEM}/?m=AB12CD`);
  nao(`${ORIGEM}/?m=ab%3Cscript%3E`);
  nao(`${ORIGEM}/?m=ab12cd%20`);
  nao(`${ORIGEM}/?m=ab-12`);
  nao(`${ORIGEM}/?m=abc`);
  nao(`${ORIGEM}/?m=abcdefghijklm`);
  nao(`${ORIGEM}/?m=ab12cd&m=zz99`);
  nao(`${ORIGEM}/painel/?m=ab12cd`);
  nao(`${ORIGEM}/api/estado?m=ab12cd`);
  nao('ab12cd');
  nao('');
  nao(null);
  nao(`${ORIGEM}/?m=ab12cd`, []);
  nao(`${ORIGEM}/?m=ab12cd&x=${'a'.repeat(600)}`);
});

test('leitor: o formato do código é o mesmo que o servidor aceita (src/loja.js)', () => {
  const servidor = fs.readFileSync(path.join(RAIZ, 'src', 'loja.js'), 'utf8');
  const regra = '/^[a-z0-9]{4,12}$/';
  assert.ok(servidor.includes(`!${regra}.test(codigo)`), 'mesaDoCodigo usa a regra');
  assert.ok(LEITOR.includes(`const CODIGO = ${regra};`), 'o leitor usa a mesma');
});

/* ---------- 2. O botão no finalizar (blocoLocal, cliente.js) ---------- */
function blocoLocal(estado, minha = null) {
  const m = CLIENTE.match(/function blocoLocal\(\) \{[\s\S]*?\r?\n\}/);
  assert.ok(m, 'blocoLocal está em cliente.js');
  const { L } = pagina();
  const ctx = {
    estado, Fomito: { leitorQR: L },
    icone: (n) => `<svg data-ic="${n}"></svg>`, moeda: (v) => `R$ ${v}`,
    minhaComanda: () => minha, blocoQuemPede: () => '<div data-quem-pede></div>',
    comandas: { mesaTexto: (n) => `Mesa ${n}`, daMesa: () => null, esc: (s) => s, qtdItens: () => 1, servico: () => null, totalComServico: () => 10 },
  };
  vm.createContext(ctx);
  vm.runInContext(`${m[0]}\nthis.html = blocoLocal();`, ctx);
  return ctx.html;
}

test('finalizar › comer no local: sem mesa aparece o botão "Ler o QR Code da mesa"; com mesa, não', () => {
  const sem = blocoLocal({ mesaQR: null, mesa: '' });
  assert.match(sem, /<button type="button" class="btn btn--primario btn--bloco leitor-qr__botao" data-ler-qr-mesa>/, 'um <button> de verdade, no estilo principal');
  assert.match(sem, /data-ic="qrcode"/, 'com o ícone de QR Code');
  assert.match(sem, />Ler o QR Code da mesa</);
  assert.match(sem, /data-leitor-aviso role="alert" hidden/, 'lugar do aviso, escondido');
  assert.doesNotMatch(sem, /aponte a câmera do celular para o QR Code da sua mesa/, 'o aviso longo saiu');

  const com = blocoLocal({ mesaQR: 5, mesa: '5' });
  assert.doesNotMatch(com, /data-ler-qr-mesa/, 'com a mesa lida, o botão não aparece');
  assert.match(com, /value="5" readonly/, 'a mesa preenchida');

  const comComanda = blocoLocal({ mesaQR: null, mesa: '' }, { mesa: 3, rodadas: [], nome: '' });
  assert.doesNotMatch(comComanda, /data-ler-qr-mesa/, 'com a comanda aberta neste celular, também não');
});

test('cliente: o leitor é carregado antes do cliente.js e o jsQR não entra no cardápio', () => {
  const html = fs.readFileSync(path.join(RAIZ, 'public', 'cliente', 'index.html'), 'utf8');
  assert.match(html, /"leitor-qr\.js",\s*"cliente\.js"/);
  assert.match(html, /<link rel="stylesheet" href="leitor-qr\.css">/);
  assert.doesNotMatch(html, /jsQR/i, 'a biblioteca só vem quando o leitor abre');
  assert.doesNotMatch(LEITOR, /https?:\/\/[^\s"'`]*\.js/, 'nada de CDN');
  const css = fs.readFileSync(path.join(RAIZ, 'public', 'cliente', 'leitor-qr.css'), 'utf8');
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /#[0-9a-f]{3,8}\b|rgba?\(/i, 'só tokens, sem cor fixa');
});

/* ---------- 3. A janela e a câmera ---------- */
test('leitor: abre com a câmera traseira e desliga a câmera ao fechar com Esc', async () => {
  const p = pagina();
  const lendo = p.L.abrir({ usarCodigo: async () => null });
  assert.ok(p.janela(), 'a janela abriu');
  assert.match(p.janela().innerHTML, /<video class="leitor-qr__video" playsinline muted autoplay/);
  assert.match(p.janela().innerHTML, /leitor-qr__mira/, 'quadro de mira');
  assert.match(p.janela().innerHTML, /data-fechar aria-label="Fechar"/, 'botão ✕');
  assert.ok(p.janela().querySelector('[data-fechar]').focado, 'o foco vai para a janela');
  await ate(() => p.status()?.textContent === p.L.MENSAGENS.aponte, 'câmera ligada');
  assert.deepEqual(JSON.parse(JSON.stringify(p.pedidos[0])), { video: { facingMode: { ideal: 'environment' } }, audio: false }, 'câmera traseira, sem microfone');
  assert.equal(p.tracks[0].parada, false);

  p.tecla('Escape');
  assert.deepEqual(limpo(await lendo), { fechado: true });
  assert.equal(p.tracks[0].parada, true, 'a câmera desligou');
  assert.equal(p.janela(), undefined, 'a janela fechou');
  assert.equal(p.teclas.size, 0, 'o Esc deixa de ser ouvido');
});

test('leitor: o ✕ e o toque fora da janela também desligam a câmera', async () => {
  for (const como of ['fechar', 'fora']) {
    const p = pagina();
    const lendo = p.L.abrir({ usarCodigo: async () => null });
    await ate(() => p.status()?.textContent === p.L.MENSAGENS.aponte, 'câmera ligada');
    const camada = p.janela();
    const alvo = como === 'fechar' ? { closest: (s) => (s === '[data-fechar]' ? {} : null) } : camada;
    camada.disparar('click', { target: alvo });
    assert.deepEqual(limpo(await lendo), { fechado: true }, como);
    assert.equal(p.tracks[0].parada, true, `câmera desligada (${como})`);
  }
});

test('leitor: fechar antes de liberar a câmera desliga a câmera que chegar depois', async () => {
  let liberar;
  const p = pagina({ camera: (nova) => new Promise((ok) => { liberar = () => ok(nova()); }) });
  const lendo = p.L.abrir({ usarCodigo: async () => null });
  p.tecla('Escape');
  assert.deepEqual(limpo(await lendo), { fechado: true });
  liberar();
  await esperar(10);
  assert.equal(p.tracks.length, 1);
  assert.equal(p.tracks[0].parada, true, 'a câmera liberada depois foi desligada na hora');
});

test('leitor: QR da mesa desta loja usa o código, fecha e desliga a câmera', async () => {
  const p = pagina();
  const usados = [];
  const lendo = p.L.abrir({ usarCodigo: async (c) => { usados.push(c); return null; } });
  await ate(() => p.status()?.textContent === p.L.MENSAGENS.aponte, 'câmera ligada');
  p.lidos.push(`${ORIGEM}/?m=ab12cd`);
  assert.deepEqual(limpo(await lendo), { lido: 'ab12cd' });
  assert.deepEqual(usados, ['ab12cd']);
  assert.equal(p.tracks[0].parada, true, 'a câmera desligou ao ler');
  assert.equal(p.janela(), undefined);
});

test('leitor: QR de outro site não é usado; o leitor avisa e continua lendo', async () => {
  const p = pagina();
  const usados = [];
  const lendo = p.L.abrir({ usarCodigo: async (c) => { usados.push(c); return null; } });
  await ate(() => p.status()?.textContent === p.L.MENSAGENS.aponte, 'câmera ligada');
  p.lidos.push('https://golpe.teste/?m=ab12cd');
  await ate(() => p.status().textContent === 'Este QR Code não é de uma mesa desta loja.', 'aviso de outro site');
  assert.ok(p.status().classList.contains('leitor-qr__status--erro'));
  assert.deepEqual(usados, [], 'nada foi usado');
  assert.equal(p.tracks[0].parada, false, 'continua lendo');
  /* O código que o servidor não reconhece: o texto do erro aparece e o leitor segue aberto */
  let resposta = 'Este QR Code não é de uma mesa desta loja.';
  const p2 = pagina();
  const lendo2 = p2.L.abrir({ usarCodigo: async (c) => { usados.push(c); return resposta; } });
  await ate(() => p2.status()?.textContent === p2.L.MENSAGENS.aponte, 'câmera ligada');
  p2.lidos.push(`${ORIGEM}/?m=zz99zz`);
  await ate(() => usados.length === 1 && p2.status().textContent === resposta, 'erro do servidor');
  assert.equal(p2.tracks[0].parada, false);
  p2.lidos.push(`${ORIGEM}/?m=zz99zz`);
  await esperar(400);
  assert.equal(usados.length, 1, 'o mesmo QR na frente da câmera não é conferido de novo');
  resposta = null;
  p2.lidos.push(`${ORIGEM}/?m=ab12cd`);
  assert.deepEqual(limpo(await lendo2), { lido: 'ab12cd' });
  assert.equal(p2.tracks[0].parada, true);
  p.tecla('Escape');
  await lendo;
  assert.equal(p.tracks[0].parada, true);
});

test('leitor: sem permissão da câmera, o aviso aparece embaixo do botão', async () => {
  const p = pagina({ camera: () => Promise.reject(Object.assign(new Error('Permission denied'), { name: 'NotAllowedError' })) });
  const r = await p.L.abrir({ usarCodigo: async () => null });
  const texto = 'Sem acesso à câmera. Libere a câmera para este site ou aponte a câmera do celular para o QR Code da mesa.';
  assert.deepEqual(limpo(r), { erro: texto });
  assert.equal(p.janela(), undefined, 'a janela fechou');
  assert.equal(p.aviso().hidden, false);
  assert.equal(p.aviso().querySelector('span').textContent, texto);
});

test('leitor: fora do HTTPS (ou sem câmera) o botão mostra o mesmo aviso, sem abrir a janela', async () => {
  const p = pagina({ seguro: false });
  const r = await p.L.abrir({ usarCodigo: async () => null });
  assert.deepEqual(limpo(r), { erro: p.L.MENSAGENS.semCamera });
  assert.equal(p.pedidos.length, 0, 'não pediu a câmera');
  assert.equal(p.janela(), undefined);
  assert.equal(p.aviso().hidden, false);
  assert.equal(p.L.podeUsarCamera(), false);
  const semCamera = pagina();
  delete semCamera.ctx.navigator.mediaDevices;
  assert.equal(semCamera.L.podeUsarCamera(), false, 'navegador sem getUserMedia');
  assert.equal(pagina().L.podeUsarCamera(), true);
});

/* ---------- 4. O código lido segue o caminho do ?m= ---------- */
test('cliente: usarMesaDoQR põe a mesa sem recarregar e mantém a sacola; código desconhecido não muda nada', async () => {
  const m = CLIENTE.match(/async function usarMesaDoQR\(codigo\) \{[\s\S]*?\r?\n\}/);
  assert.ok(m, 'usarMesaDoQR está em cliente.js');
  const { L } = pagina();
  const registro = [];
  const carrinho = [{ id: 1, qtd: 2, tam: 'g' }];
  const montar = (mesaDoServidor) => {
    const ctx = {
      estado: { mesaQR: null, mesa: '', modo: 'entrega', carrinho },
      telaAtual: 'checkout',
      Fomito: {
        leitorQR: L, estado: { mesaQR: null },
        usarMesa: (c) => registro.push(['usarMesa', c]),
        esquecerMesa: () => registro.push(['esquecerMesa']),
        sincronizar: async () => { if (mesaDoServidor instanceof Error) throw mesaDoServidor; ctx.Fomito.estado.mesaQR = mesaDoServidor; },
      },
      comandas: { mesaTexto: (n) => `Mesa ${n}` },
      renderMinhaComanda: () => registro.push(['renderMinhaComanda']),
      renderCheckout: () => registro.push(['renderCheckout']),
      toast: (t) => registro.push(['toast', t]),
    };
    vm.createContext(ctx);
    vm.runInContext(`${m[0]}\nthis.usar = usarMesaDoQR;`, ctx);
    return ctx;
  };

  const ok = montar(7);
  assert.equal(await ok.usar('ab12cd'), null);
  assert.deepEqual(registro, [['usarMesa', 'ab12cd'], ['renderMinhaComanda'], ['renderCheckout'], ['toast', 'Você está na Mesa 7.']]);
  assert.equal(ok.estado.mesaQR, 7);
  assert.equal(ok.estado.mesa, '7');
  assert.equal(ok.estado.modo, 'local');
  assert.equal(ok.estado.carrinho, carrinho, 'a mesma sacola');
  assert.deepEqual(carrinho, [{ id: 1, qtd: 2, tam: 'g' }], 'sem mudança nos itens');

  registro.length = 0;
  const desconhecido = montar(null);
  assert.equal(await desconhecido.usar('zz99zz'), 'Este QR Code não é de uma mesa desta loja.');
  assert.deepEqual(registro, [['usarMesa', 'zz99zz'], ['esquecerMesa']]);
  assert.equal(desconhecido.estado.mesaQR, null);
  assert.equal(desconhecido.estado.modo, 'entrega');

  registro.length = 0;
  const semRede = montar(new Error('Não foi possível carregar os dados. Verifique a conexão.'));
  assert.equal(await semRede.usar('ab12cd'), 'Não foi possível carregar os dados. Verifique a conexão.');
  assert.deepEqual(registro, [['usarMesa', 'ab12cd'], ['esquecerMesa']]);

  assert.match(CLIENTE, /closest\("\[data-ler-qr-mesa\]"\)\) Fomito\.leitorQR\.abrir\(\{ usarCodigo: usarMesaDoQR \}\)/, 'o clique no botão abre o leitor');
});

test('api.js: Fomito.usarMesa guarda o código como o ?m= do link e a próxima busca do estado o leva', async () => {
  const JS = path.join(RAIZ, 'public', 'compartilhado', 'js');
  const guardado = {};
  const urls = [];
  const enderecos = [];
  const ctx = {
    console, URL, URLSearchParams, AbortController,
    document: { addEventListener() {}, removeEventListener() {}, dispatchEvent() {}, documentElement: { setAttribute() {} }, body: null, createElement: () => ({}) },
    navigator: { onLine: true },
    location: { pathname: '/cliente/', search: '', href: 'https://loja.teste/cliente/' },
    history: { replaceState: (_, __, u) => enderecos.push(String(u)) },
    localStorage: { getItem: (k) => guardado[k] ?? null, setItem: (k, v) => { guardado[k] = String(v); }, removeItem: (k) => { delete guardado[k]; } },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    crypto: { randomUUID: () => 'aparelho-teste' },
    fetch: (url) => { urls.push(url); return Promise.resolve({ ok: true, status: 200, json: async () => ({ versao: 1, mesaQR: 4 }) }); },
    CustomEvent: class { constructor(type) { this.type = type; } },
    setTimeout: (f, ms) => { const t = setTimeout(f, ms); t.unref?.(); return t; }, clearTimeout,
    setInterval: (f, ms) => { const t = setInterval(f, ms); t.unref?.(); return t; }, clearInterval,
    addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(JS, 'rede.js'), 'utf8'), ctx, { filename: 'rede.js' });
  vm.runInContext(fs.readFileSync(path.join(JS, 'api.js'), 'utf8'), ctx, { filename: 'api.js' });
  const F = ctx.Fomito;
  assert.equal(F.codigoMesa, '');
  F.usarMesa('ab12cd');
  assert.equal(F.codigoMesa, 'ab12cd');
  assert.equal(JSON.parse(guardado['fomito.mesaQR']).codigo, 'ab12cd', 'lembrado como quem abriu o link');
  assert.equal(enderecos.at(-1), 'https://loja.teste/cliente/?m=ab12cd', 'o endereço fica igual ao do QR, sem recarregar');
  await F.sincronizar();
  assert.match(urls.at(-1), /\/api\/estado\?.*m=ab12cd/, 'a busca do estado leva o código');
  assert.equal(F.estado.mesaQR, 4, 'o servidor diz qual é a mesa');
  F.esquecerMesa();
  assert.equal(guardado['fomito.mesaQR'], undefined);
});

/* ---------- 5. A biblioteca (jsQR) ---------- */
test('jsQR: cópia no projeto com versão e licença, lê um QR da mesa e é servida pelos arquivos estáticos', async (t) => {
  const arquivo = path.join(VENDOR, 'jsQR.min.js');
  const texto = fs.readFileSync(arquivo, 'utf8');
  assert.match(texto.slice(0, 600), /jsQR 1\.4\.0/, 'versão no topo');
  assert.match(texto.slice(0, 600), /Apache 2\.0/, 'licença no topo');
  assert.match(fs.readFileSync(path.join(VENDOR, 'jsQR-LICENSE.txt'), 'utf8'), /Apache License\s+Version 2\.0/);
  assert.ok(LEITOR.includes('"../compartilhado/js/vendor/jsQR.min.js"'), 'o leitor aponta para a cópia');
  assert.match(fs.readFileSync(path.join(RAIZ, 'README.md'), 'utf8'), /jsQR 1\.4\.0/, 'linha no README');

  /* Lê um QR feito pela mesma biblioteca do painel (qrcode) */
  const jsQR = require(arquivo);
  const QR = require('qrcode');
  const link = `${ORIGEM}/?m=ab12cd`;
  const q = QR.create(link, { errorCorrectionLevel: 'M' });
  const n = q.modules.size;
  const esc = 4;
  const borda = 4;
  const lado = (n + 2 * borda) * esc;
  const img = new Uint8ClampedArray(lado * lado * 4).fill(255);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (!q.modules.get(y, x)) continue;
    for (let a = 0; a < esc; a++) for (let b = 0; b < esc; b++) {
      const i = (((y + borda) * esc + a) * lado + (x + borda) * esc + b) * 4;
      img[i] = img[i + 1] = img[i + 2] = 0;
    }
  }
  const lido = jsQR(img, lado, lado);
  assert.equal(lido?.data, link);
  assert.equal(pagina().L.codigoDoLink(lido.data, [ORIGEM]), 'ab12cd');

  /* Servida como os outros arquivos da tela (express.static do server.js), com o tipo de JavaScript */
  const express = require('express');
  const app = express();
  app.use(express.static(path.join(RAIZ, 'public'), { extensions: ['html'] }));
  const servidor = await new Promise((ok) => { const s = app.listen(0, () => ok(s)); });
  t.after(() => servidor.close());
  servidor.keepAliveTimeout = 1;
  const r = await fetch(`http://127.0.0.1:${servidor.address().port}/compartilhado/js/vendor/jsQR.min.js`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('content-type'), /javascript/);
  assert.equal((await r.text()).length, texto.length);
});
