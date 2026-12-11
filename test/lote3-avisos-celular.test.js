// Lote 3B · avisos no Android sem push: notificação pelo Service Worker (renotify, tag por pedido, PNG),
// reserva no computador, vibração só com a tela à vista, quadro honesto, "Manter a tela acesa", som
// retomado, sw.js mínimo (sem fetch) e apps instaláveis "Garçom" e "Entregas". Não usa banco.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PUBLIC = path.join(__dirname, '..', 'public');
const ALERTAS = fs.readFileSync(path.join(PUBLIC, 'compartilhado', 'js', 'alertas.js'), 'utf8');
const SW = fs.readFileSync(path.join(PUBLIC, 'sw.js'), 'utf8');
const pausa = () => new Promise((ok) => setImmediate(ok));
const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

function celular({ caminho = '/motoboy/', permissao = 'granted', comSW = true, tela = 'hidden', iphone = false, computador = false, comNotificacao = true, comWakeLock = true, guardado = {}, instalado = false, audioSuspenso = false, atrasoTrava = 0 } = {}) {
  const r = { notificacoes: [], reservas: [], vibrou: [], registrado: [], toasts: [], pedidosTela: [], travas: [], retomou: 0, guardado: { ...guardado } };
  const ouvintes = {};
  const registro = { showNotification: async (titulo, op) => { r.notificacoes.push({ titulo, ...op }); } };
  const navigator = {
    userAgent: iphone ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1'
      : computador ? 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36' : 'Mozilla/5.0 (Linux; Android 14; SM-A546E) Chrome/131.0 Mobile Safari/537.36',
    platform: iphone ? 'iPhone' : computador ? 'Win32' : 'Linux armv81', maxTouchPoints: computador ? 0 : 5,
    vibrate: (p) => { r.vibrou.push(p); return true; },
  };
  if (comSW) navigator.serviceWorker = { register: async (url, op) => { r.registrado.push({ url, ...op }); return registro; }, ready: Promise.resolve(registro) };
  if (comWakeLock) {
    navigator.wakeLock = {
      request: async (tipo) => {
        r.pedidosTela.push(tipo);
        if (atrasoTrava) await new Promise((ok) => setTimeout(ok, atrasoTrava));
        const trava = { solta: null, liberada: false, addEventListener(t, f) { if (t === 'release') trava.solta = f; }, release: async () => { trava.liberada = true; trava.solta?.(); } };
        r.travas.push(trava);
        return trava;
      },
    };
  }
  class AudioContext {
    constructor() { this.state = audioSuspenso ? 'suspended' : 'running'; this.currentTime = 0; this.destination = {}; r.audio = this; }
    /* Como no navegador: o estado muda depois, de forma assíncrona, e avisa pelo onstatechange */
    resume() {
      r.retomou++;
      return new Promise((ok) => setTimeout(() => { const mudou = this.state !== 'running'; this.state = 'running'; if (mudou) this.onstatechange?.(); ok(); }, 3));
    }
    createOscillator() { return { type: '', frequency: {}, connect: (x) => x, start() {}, stop() {} }; }
    createGain() { const g = { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect: (x) => x }; return g; }
  }
  const document = {
    visibilityState: tela,
    addEventListener(tipo, f) { (ouvintes[tipo] ||= []).push(f); },
    disparar(tipo) { (ouvintes[tipo] || []).forEach((f) => f({ type: tipo })); },
    head: { appendChild() {} }, body: { appendChild() {} },
    createElement: () => ({ style: {}, appendChild() {} }),
    getElementById: () => null,
  };
  const ctx = {
    console, document, navigator, AudioContext, URLSearchParams,
    isSecureContext: true,
    location: { pathname: caminho, origin: 'https://loja.teste', href: `https://loja.teste${caminho}?mesa=3#x` },
    localStorage: { getItem: (k) => (k in r.guardado ? r.guardado[k] : null), setItem: (k, v) => { r.guardado[k] = String(v); }, removeItem: (k) => { delete r.guardado[k]; } },
    matchMedia: (q) => ({ matches: instalado && q === '(display-mode: standalone)' }),
    setTimeout: (f, ms) => { const t = setTimeout(f, ms); t.unref?.(); return t; }, clearTimeout,
    Fomito: {
      moeda: (v) => `R$ ${v}`, icone: () => '<svg></svg>', toast: (m) => r.toasts.push(m),
      config: { ler: () => ({ som: { ativo: true, volume: 0.6 }, impressao: {}, whatsapp: { modelos: {} }, marca: { nome: 'Loja' } }) },
    },
  };
  if (comNotificacao) {
    ctx.Notification = class { constructor(titulo, op) { r.reservas.push({ titulo, ...op }); } };
    ctx.Notification.permission = permissao;
    ctx.Notification.requestPermission = async () => ctx.Notification.permission;
  }
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(ALERTAS, ctx, { filename: 'alertas.js' });
  return { ctx, r, A: ctx.Fomito.alertas, document };
}

/** Elemento de mentira para o quadro: guarda o HTML e os ouvintes */
function caixa() {
  const ouv = {};
  return { innerHTML: '', dataset: {}, isConnected: true, addEventListener(t, f) { (ouv[t] ||= []).push(f); }, ouv };
}
const clicar = (el, quadro) => Promise.all(el.ouv.click.map((f) => f({ target: { closest: (sel) => (sel === '[data-quadro]' ? { dataset: { quadro } } : null) } })));

test('tela escondida: notificação pelo Service Worker, com tag do pedido, renotify, PNG e o endereço da tela; sem vibração direta', async () => {
  const { r, A } = celular();
  await pausa();
  assert.deepEqual(r.registrado, [{ url: '../sw.js', scope: './' }], 'sw.js com o escopo da própria tela');
  A.avisar('Pedido #1001 pronto para entrega', 'Centro · toque para ver', 'pronto-1001');
  await pausa();
  assert.equal(r.notificacoes.length, 1);
  const n = r.notificacoes[0];
  assert.equal(n.titulo, 'Pedido #1001 pronto para entrega');
  assert.equal(n.body, 'Centro · toque para ver');
  assert.equal(n.tag, 'pronto-1001');
  assert.equal(n.renotify, true, 'o segundo aviso toca de novo');
  assert.match(n.icon, /\.png$/);
  assert.match(n.badge, /\.png$/);
  assert.ok(Array.isArray(n.vibrate));
  assert.equal(n.data.url, 'https://loja.teste/motoboy/', 'tocar na notificação volta para a tela (sem ?mesa=)');
  assert.deepEqual(r.vibrou, [], 'escondida: quem vibra é a notificação');
  assert.equal(r.reservas.length, 0, 'sem new Notification no celular');
});

test('tela à vista: som e vibração, sem notificação', async () => {
  const { r, A } = celular({ tela: 'visible' });
  A.avisar('Mesa 03: pronto para servir', '1º pedido', 'mesa-3-0');
  await pausa();
  assert.equal(r.vibrou.length, 1);
  assert.equal(r.notificacoes.length + r.reservas.length, 0);
});

test('computador sem Service Worker: new Notification como reserva; notificação bloqueada: nada', async () => {
  const pc = celular({ caminho: '/garcom/', comSW: false });
  pc.A.avisar('Mesa 05 pediu a conta', 'O cliente pediu a conta pelo celular', 'conta-5');
  await pausa();
  assert.equal(pc.r.reservas.length, 1);
  assert.equal(pc.r.reservas[0].tag, 'conta-5');
  assert.match(pc.r.reservas[0].icon, /\.png$/);

  const bloq = celular({ permissao: 'denied' });
  bloq.A.avisar('Pedido #7 pronto para entrega', 'Centro', 'pronto-7');
  await pausa();
  assert.equal(bloq.r.notificacoes.length + bloq.r.reservas.length, 0);
});

test('Service Worker só no garçom e no motoboy', async () => {
  const painel = celular({ caminho: '/painel/' });
  await pausa();
  assert.deepEqual(painel.r.registrado, []);
  const garcom = celular({ caminho: '/garcom/' });
  await pausa();
  assert.equal(garcom.r.registrado.length, 1);
});

test('quadro de avisos: antes de ativar, pede para ativar; depois mostra som, notificação e tela acesa com a verdade do aparelho', async () => {
  const c = celular({ permissao: 'default' });
  const el = caixa();
  c.A.quadroAvisos(el, { quando: 'um pedido ficar pronto para entrega' });
  assert.match(el.innerHTML, /Ative os avisos para ser notificado quando um pedido ficar pronto para entrega\./);
  assert.match(el.innerHTML, /data-quadro="ativar"/);
  await clicar(el, 'ativar');
  await esperar(10); // o quadro é refeito depois do clique
  assert.equal(c.r.guardado['fomito.avisos'], '1');
  assert.match(el.innerHTML, /Avisos ativados com limitações neste aparelho/);
  assert.match(el.innerHTML, /Ainda não permitida/);
  assert.match(el.innerHTML, /Permitir notificação/);
  assert.match(el.innerHTML, /<b>Som<\/b><span class="quadro-avisos__ok">Liberado/);
  assert.match(el.innerHTML, /Manter a tela acesa/);
  assert.match(el.innerHTML, /Enviar aviso de teste/);
  assert.match(el.innerHTML, /Com a tela bloqueada, o celular pausa esta página: o aviso chega quando a tela for desbloqueada/);

  c.ctx.Notification.permission = 'granted';
  c.A.quadroAvisos(el, { quando: 'um pedido ficar pronto para entrega' });
  assert.match(el.innerHTML, /Permitida/);
  assert.doesNotMatch(el.innerHTML, /quadro-avisos--atencao/);

  c.ctx.Notification.permission = 'denied';
  c.A.quadroAvisos(el, { quando: 'um pedido ficar pronto para entrega' });
  assert.match(el.innerHTML, /Bloqueada/);
  assert.match(el.innerHTML, /Para liberar a notificação no Chrome/);
  assert.ok(!el.innerHTML.includes('!'), 'sem exclamação');
});

test('quadro no iPhone: avisos só com esta tela aberta; sem "Testar em 10 segundos" nem nota do Android', () => {
  const c = celular({ iphone: true, comNotificacao: false, comWakeLock: false });
  c.r.guardado['fomito.avisos'] = '1';
  const el = caixa();
  c.A.quadroAvisos(el, { quando: 'um pedido ficar pronto ou uma mesa pedir a conta' });
  assert.match(el.innerHTML, /<b>Notificação<\/b><span class="quadro-avisos__alerta">Indisponível neste navegador/);
  assert.match(el.innerHTML, /No iPhone, os avisos chegam só com esta tela aberta\. Com outro app aberto ou a tela bloqueada, não há aviso\./);
  assert.doesNotMatch(el.innerHTML, /Testar em 10 segundos/, 'no iPhone o teste com outro app aberto não funciona');
  assert.match(el.innerHTML, /Enviar aviso de teste/);
  assert.doesNotMatch(el.innerHTML, /Com a tela bloqueada, o celular pausa esta página/);
  assert.match(el.innerHTML, /Este navegador não mantém a tela acesa/);
  assert.doesNotMatch(el.innerHTML, /Use o Chrome atualizado/, 'no iPhone a explicação é a do iPhone');
});

test('"Manter a tela acesa": desligado por padrão, guardado no aparelho e pedido de novo a cada volta para a tela; som retomado', async () => {
  const c = celular({ tela: 'visible' });
  c.r.guardado['fomito.avisos'] = '1';
  await pausa();
  assert.deepEqual(c.r.pedidosTela, [], 'desligado por padrão');
  const el = caixa();
  c.A.quadroAvisos(el, { quando: 'um pedido ficar pronto' });
  assert.match(el.innerHTML, /data-quadro="tela">/, 'caixa desmarcada');
  el.ouv.change.forEach((f) => f({ target: { checked: true, matches: (s) => s === '[data-quadro="tela"]' } }));
  await pausa();
  assert.equal(c.r.guardado['fomito.telaAcesa'], '1');
  assert.deepEqual(c.r.pedidosTela, ['screen']);
  assert.match(el.innerHTML, /data-quadro="tela" checked/);
  assert.match(el.innerHTML, /quadro-avisos__ok">Ligada/);

  /* O celular soltou a trava (outro app); ao voltar, pede de novo e retoma o som */
  c.r.travas[0].solta();
  c.A.avisar('t', 't', 'x'); // cria o áudio
  c.r.audio.state = 'suspended';
  c.document.visibilityState = 'visible';
  c.document.disparar('visibilitychange');
  await pausa();
  assert.deepEqual(c.r.pedidosTela, ['screen', 'screen']);
  assert.ok(c.r.retomou >= 1, 'som retomado');

  /* Desligar: guarda "0" e solta */
  el.ouv.change.forEach((f) => f({ target: { checked: false, matches: (s) => s === '[data-quadro="tela"]' } }));
  await pausa();
  assert.equal(c.r.guardado['fomito.telaAcesa'], '0');
  c.document.disparar('visibilitychange');
  await pausa();
  assert.equal(c.r.pedidosTela.length, 2, 'desligado não pede mais');

  /* Aparelho que já tinha escolhido: pede ao abrir */
  const d = celular({ tela: 'visible', guardado: { 'fomito.telaAcesa': '1' } });
  await pausa();
  assert.deepEqual(d.r.pedidosTela, ['screen']);
});

test('"Enviar aviso de teste": notificação mesmo com a tela à vista e mensagem do resultado', async () => {
  const c = celular({ tela: 'visible' });
  c.r.guardado['fomito.avisos'] = '1';
  const el = caixa();
  c.A.quadroAvisos(el, { quando: 'um pedido ficar pronto' });
  await clicar(el, 'teste');
  await pausa();
  assert.equal(c.r.notificacoes.length, 1);
  assert.equal(c.r.notificacoes[0].titulo, 'Aviso de teste');
  assert.equal(c.r.notificacoes[0].body, 'Os avisos estão funcionando neste aparelho.');
  assert.deepEqual(c.r.toasts, ['Aviso de teste enviado. Confira a notificação na barra do celular.']);

  const sem = celular({ tela: 'visible', permissao: 'denied' });
  const el2 = caixa();
  sem.r.guardado['fomito.avisos'] = '1';
  sem.A.quadroAvisos(el2, { quando: 'um pedido ficar pronto' });
  await clicar(el2, 'teste');
  await pausa();
  assert.deepEqual(sem.r.toasts, ['Aviso de teste: o som tocou. A notificação não está liberada neste aparelho.']);
});

test('sw.js: install/activate com skipWaiting e clients.claim, toque na notificação volta para a tela, e NENHUM handler de fetch', async () => {
  const ouv = {};
  const r = { pulou: 0, assumiu: 0, focou: [], abriu: [] };
  let janelas = [];
  const self = {
    location: { origin: 'https://loja.teste' },
    registration: { scope: 'https://loja.teste/motoboy/' },
    addEventListener(t, f) { (ouv[t] ||= []).push(f); },
    skipWaiting() { r.pulou++; return Promise.resolve(); },
    clients: {
      claim() { r.assumiu++; return Promise.resolve(); },
      matchAll: async () => janelas,
      openWindow: async (u) => { r.abriu.push(u); },
    },
  };
  const ctx = { self, URL, console };
  vm.createContext(ctx);
  vm.runInContext(SW, ctx, { filename: 'sw.js' });
  assert.deepEqual(Object.keys(ouv).sort(), ['activate', 'install', 'notificationclick', 'push']); // push: notificações push (11/12)
  assert.equal(ouv.fetch, undefined, 'sem cópia offline');
  ouv.install[0]({});
  assert.equal(r.pulou, 1);
  let esperado;
  ouv.activate[0]({ waitUntil: (p) => { esperado = p; } });
  await esperado;
  assert.equal(r.assumiu, 1);

  const tocar = async (url) => {
    let fim;
    const n = { fechada: false, close() { n.fechada = true; }, data: { url } };
    ouv.notificationclick[0]({ notification: n, waitUntil: (p) => { fim = p; } });
    await fim;
    return n;
  };
  janelas = [{ url: 'https://loja.teste/motoboy/', focus() { r.focou.push(this.url); } }];
  const n = await tocar('https://loja.teste/motoboy/');
  assert.equal(n.fechada, true);
  assert.deepEqual(r.focou, ['https://loja.teste/motoboy/']);
  janelas = [];
  await tocar('https://loja.teste/motoboy/');
  assert.deepEqual(r.abriu, ['https://loja.teste/motoboy/']);
});

test('apps instaláveis "Garçom" e "Entregas": manifest, ícones PNG 192/512, máscara e selo', () => {
  const tamanho = (arq) => {
    const b = fs.readFileSync(path.join(PUBLIC, 'compartilhado', 'img', arq));
    assert.equal(b.subarray(1, 4).toString(), 'PNG', `${arq} é PNG`);
    return [b.readUInt32BE(16), b.readUInt32BE(20)];
  };
  for (const [tela, nome] of [['garcom', 'Garçom'], ['motoboy', 'Entregas']]) {
    const m = JSON.parse(fs.readFileSync(path.join(PUBLIC, tela, 'manifest.webmanifest'), 'utf8'));
    assert.equal(m.name, nome);
    assert.equal(m.short_name, nome);
    assert.equal(m.id, `/${tela}/`, 'cada app com a própria identidade');
    assert.equal(m.start_url, './');
    assert.equal(m.scope, './');
    assert.equal(m.display, 'standalone');
    for (const i of m.icons) {
      assert.equal(i.type, 'image/png');
      const [w, h] = tamanho(path.basename(i.src));
      assert.equal(`${w}x${h}`, i.sizes);
    }
    assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
    const html = fs.readFileSync(path.join(PUBLIC, tela, 'index.html'), 'utf8');
    assert.match(html, /<link rel="manifest" href="manifest.webmanifest">/);
    assert.match(html, /<link rel="apple-touch-icon" href="..\/compartilhado\/img\/icone-apple-180.png">/);
  }
  assert.deepEqual(tamanho('icone-selo-96.png'), [96, 96]);
  assert.deepEqual(tamanho('icone-apple-180.png'), [180, 180]);
});

/* ---------- Revisão independente (provas do revisor, agora como garantia) ---------- */
function caixaContada() {
  const ouv = {};
  const el = { _html: '', trocas: 0, dataset: {}, isConnected: true, addEventListener(t, f) { (ouv[t] ||= []).push(f); }, ouv };
  Object.defineProperty(el, 'innerHTML', { get: () => el._html, set: (v) => { el._html = v; el.trocas++; } });
  return el;
}

test('revisão: depois do toque que libera o som, o quadro passa a dizer "Liberado" (sem trocar o botão no meio do clique)', async () => {
  const { A, document, r } = celular({ tela: 'visible', audioSuspenso: true, guardado: { 'fomito.avisos': '1' } });
  A.avisar('Mesa 03: pronto para servir', '1º pedido', 'mesa-3-0'); // aviso antes de qualquer toque: cria o áudio suspenso
  const el = caixaContada();
  A.quadroAvisos(el, { quando: 'um pedido ficar pronto' });
  assert.match(el.innerHTML, /Toque em qualquer lugar/);
  const antes = el.trocas;
  document.disparar('pointerdown'); // o primeiro toque libera o som
  await esperar(20);
  assert.equal(r.audio.state, 'running');
  assert.equal(el.trocas, antes, 'nada é redesenhado entre o toque e o clique');
  document.disparar('click'); // o clique termina
  await esperar(10);
  assert.match(el.innerHTML, /<b>Som<\/b><span class="quadro-avisos__ok">Liberado/);
  assert.doesNotMatch(el.innerHTML, /quadro-avisos--atencao/);
});

test('revisão: sem clique depois da mudança do som (teclado, volta para a tela), o quadro se atualiza sozinho', async () => {
  const { A, document } = celular({ tela: 'visible', audioSuspenso: true, guardado: { 'fomito.avisos': '1' } });
  A.avisar('t', 't', 'x');
  const el = caixaContada();
  A.quadroAvisos(el, { quando: 'um pedido ficar pronto' });
  document.disparar('keydown');
  await esperar(1700);
  assert.match(el.innerHTML, /quadro-avisos__ok">Liberado/);
});

test('revisão: ligar e desligar "Manter a tela acesa" rápido não deixa a trava presa, e não pede duas travas', async () => {
  const { A, r } = celular({ tela: 'visible', atrasoTrava: 5 });
  const p1 = A.manterTelaAcesa(true);
  const p2 = A.manterTelaAcesa(true); // segundo toque com o primeiro pedido ainda no ar
  await A.manterTelaAcesa(false); // desmarcou antes de a trava chegar
  await Promise.all([p1, p2]);
  await esperar(20);
  assert.equal(r.travas.length, 1, 'um pedido só');
  assert.equal(r.travas[0].liberada, true, 'a trava que chegou depois foi solta');
  assert.equal(r.guardado['fomito.telaAcesa'], '0');
});

test('revisão: o "release" de uma trava velha não apaga a trava atual', async () => {
  const { A, r, document } = celular({ tela: 'visible' });
  await A.manterTelaAcesa(true);
  const velha = r.travas[0];
  velha.solta(); // o sistema soltou (outro app)
  document.disparar('visibilitychange'); // voltou: pede de novo
  await esperar(10);
  assert.equal(r.travas.length, 2);
  velha.solta(); // evento atrasado da trava velha
  const el = caixa();
  r.guardado['fomito.avisos'] = '1';
  A.quadroAvisos(el, { quando: 'um pedido ficar pronto' });
  assert.match(el.innerHTML, /quadro-avisos__ok">Ligada/, 'a trava nova continua valendo');
});

test('revisão: nota do Android só no Android; no app instalado, o caminho é Configurações › Apps › nome do app', () => {
  const instalado = celular({ permissao: 'denied', instalado: true, guardado: { 'fomito.avisos': '1' } });
  const el = caixa();
  instalado.A.quadroAvisos(el, { quando: 'um pedido ficar pronto para entrega' });
  assert.match(el.innerHTML, /Para liberar a notificação: Configurações › Apps › Entregas › Notificações\./);
  assert.doesNotMatch(el.innerHTML, /Chrome › Notificações/);

  const garcom = celular({ caminho: '/garcom/', permissao: 'denied', instalado: true, guardado: { 'fomito.avisos': '1' } });
  const el2 = caixa();
  garcom.A.quadroAvisos(el2, { quando: 'um pedido ficar pronto' });
  assert.match(el2.innerHTML, /Configurações › Apps › Garçom › Notificações/);

  const pc = celular({ caminho: '/garcom/', computador: true, permissao: 'denied', guardado: { 'fomito.avisos': '1' } });
  const el3 = caixa();
  pc.A.quadroAvisos(el3, { quando: 'um pedido ficar pronto' });
  assert.match(el3.innerHTML, /Bloqueada/);
  assert.doesNotMatch(el3.innerHTML, /Para liberar a notificação/, 'no computador não aparece a nota do Android');
});

/* Notificações push (11/12): o aviso do servidor vira notificação (com a tela à vista, sem som: a tela toca o dela);
   tocar numa notificação com endereço próprio (ex.: avaliar o pedido) leva até ele */
test('sw.js: push mostra a notificação; com a tela à vista, sem som; toque leva ao endereço do aviso', async () => {
  const ouv = {};
  const mostradas = [];
  let janelas = [];
  const navegou = [];
  const self = {
    location: { origin: 'https://loja.teste' },
    registration: { scope: 'https://loja.teste/cliente/', showNotification: async (t, o) => { mostradas.push({ t, ...o }); } },
    addEventListener(t, f) { (ouv[t] ||= []).push(f); },
    skipWaiting() {},
    clients: { claim() {}, matchAll: async () => janelas, openWindow: async () => {} },
  };
  const ctx = { self, URL, console };
  vm.createContext(ctx);
  vm.runInContext(SW, ctx, { filename: 'sw.js' });
  const chegar = async (aviso) => { let fim; ouv.push[0]({ data: { json: () => aviso, text: () => JSON.stringify(aviso) }, waitUntil: (p) => { fim = p; } }); await fim; };
  await chegar({ titulo: 'Pedido #1050 em preparo', texto: 'A loja aceitou', tag: 'pedido-1050', url: '/cliente/?pedidos=1' });
  assert.equal(mostradas[0].t, 'Pedido #1050 em preparo');
  assert.equal(mostradas[0].body, 'A loja aceitou');
  assert.equal(mostradas[0].tag, 'pedido-1050');
  assert.equal(mostradas[0].silent, false);
  assert.equal(mostradas[0].renotify, true);
  assert.equal(mostradas[0].icon, '/compartilhado/img/icone-192.png');
  assert.equal(mostradas[0].data.url, '/cliente/?pedidos=1');
  janelas = [{ url: 'https://loja.teste/cliente/', visibilityState: 'visible', focus() { return this; }, async navigate(u) { navegou.push(u); return this; } }];
  await chegar({ titulo: 'Pedido #1050 entregue', tag: 'pedido-1050', url: '/cliente/?avaliar=1050' });
  assert.equal(mostradas[1].silent, true, 'tela à vista: sem som');
  let fim;
  ouv.notificationclick[0]({ notification: { close() {}, data: { url: '/cliente/?avaliar=1050' } }, waitUntil: (p) => { fim = p; } });
  await fim;
  assert.deepEqual(navegou, ['https://loja.teste/cliente/?avaliar=1050']);
});
