// Lote 3A · api.js num navegador de mentira (node:vm): a busca repetida depois de sessaoCaiu não trava,
// sem internet nada é enviado, rota crítica confere antes, "sem resposta" pede a busca na hora,
// acao() atualiza a tela também no erro, opções semTravar/manter e a abertura que tenta de novo.
// Não usa banco nem servidor.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const JS = path.join(__dirname, '..', 'public', 'compartilhado', 'js');
const REDE = fs.readFileSync(path.join(JS, 'rede.js'), 'utf8');
const API = fs.readFileSync(path.join(JS, 'api.js'), 'utf8');
const MSG = require('../public/compartilhado/js/rede.js').MENSAGENS;

const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));
const comPrazo = (p, ms, nome) => Promise.race([p, new Promise((_, erro) => setTimeout(() => erro(new Error(`travou: ${nome}`)), ms))]);

/** Resposta do fetch de mentira */
const resposta = (corpo, status = 200) => ({ ok: status < 400, status, json: async () => { if (corpo === undefined) throw new SyntaxError('sem JSON'); return corpo; } });
/** fetch que nunca responde (só desiste quando o prazo aborta) */
const pendurado = (op) => new Promise((_, erro) => op?.signal?.addEventListener('abort', () => erro(new Error('abortado'))));

function navegador({ caminho = '/garcom/', rotas = {}, semAbort = false, toque = null, sessao = {}, scripts = [] } = {}) {
  const ouvintes = { window: {}, document: {} };
  const alvo = (nome) => ({
    addEventListener(tipo, f) { (ouvintes[nome][tipo] ||= []).push(f); },
    removeEventListener() {},
    dispatchEvent(ev) { (ouvintes[nome][ev.type] || []).slice().forEach((f) => f(ev)); return true; },
  });
  const criados = [];
  const elemento = () => {
    const filhos = {};
    const el = {
      atributos: {}, style: { setProperty() {} }, dataset: {}, hidden: false, innerHTML: '', textContent: '', offsetHeight: 32, className: '',
      adicionadas: [], removidas: [],
      classList: { add: (c) => el.adicionadas.push(c), remove: (c) => el.removidas.push(c), toggle() {}, contains: () => false },
      setAttribute(k, v) { el.atributos[k] = String(v); }, removeAttribute(k) { delete el.atributos[k]; },
      appendChild: (c) => c, querySelector: (sel) => (filhos[sel] ||= elemento()), addEventListener() {}, remove() {}, insertAdjacentHTML() {},
    };
    return el;
  };
  const document = {
    ...alvo('document'), visibilityState: 'visible', documentElement: elemento(), head: elemento(), body: elemento(),
    createElement: () => { const el = elemento(); criados.push(el); return el; },
  };
  const chamadas = [];
  const fetch = (url, op = {}) => {
    chamadas.push({ url, metodo: op.method || 'GET', op });
    const chave = Object.keys(rotas).find((k) => url.startsWith(k));
    if (!chave) return Promise.resolve(resposta({}));
    return rotas[chave](url, op);
  };
  const fontes = [];
  class EventSource {
    constructor(url) { this.url = url; this.readyState = 0; this.ouv = {}; fontes.push(this); }
    addEventListener(t, f) { (this.ouv[t] ||= []).push(f); }
    emitir(t) { (this.ouv[t] || []).forEach((f) => f({ type: t })); }
    close() { this.readyState = 2; }
  }
  const ctx = {
    console, document, fetch, EventSource,
    navigator: { onLine: true },
    location: { pathname: caminho, search: '', href: `http://loja.teste${caminho}`, replace(u) { ctx.redirecionou = u; }, reload() { ctx.recarregou = true; } },
    history: { replaceState() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    /* sessionStorage de mentira: passar o mesmo objeto a dois navegadores simula o recarregar da página */
    sessionStorage: { getItem: (k) => (k in sessao ? sessao[k] : null), setItem: (k, v) => { sessao[k] = String(v); }, removeItem: (k) => { delete sessao[k]; } },
    crypto: { randomUUID: ((i) => () => `aparelho-teste-${++i}-${Math.random().toString(36).slice(2, 8)}`)(0) }, // um valor novo a cada chamada (chave de envio)
    URLSearchParams, URL, AbortController: semAbort ? undefined : AbortController,
    ...(toque === null ? {} : { matchMedia: (q) => ({ matches: q === '(pointer: coarse)' ? toque : false }) }),
    CustomEvent: class { constructor(type, op) { this.type = type; this.detail = op?.detail; } },
    setTimeout: (f, ms) => { const t = setTimeout(f, ms); t.unref?.(); return t; },
    clearTimeout,
    setInterval: (f, ms) => { const t = setInterval(f, ms); t.unref?.(); return t; },
    clearInterval,
    alert() {},
    ...alvo('window'),
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(REDE, ctx, { filename: 'rede.js' });
  vm.runInContext(API, ctx, { filename: 'api.js' });
  for (const f of scripts) vm.runInContext(fs.readFileSync(path.join(JS, f), 'utf8'), ctx, { filename: f });
  return { ctx, F: ctx.Fomito, chamadas, criados, fontes, document, buscasEstado: () => chamadas.filter((c) => c.url.startsWith('/api/estado')).length };
}

const SESSAO = { nome: 'Ana', usuario: 'ana', perfil: 'garcom' };

test('sessão que parece ter caído e não caiu: a busca repetida termina e a fila continua livre', { timeout: 15000 }, async () => {
  const fila = [];
  const n = navegador({ rotas: { '/api/estado': async () => resposta(fila.shift() ?? { sessao: SESSAO, versao: 1 }) } });
  await comPrazo(n.F.iniciar([]), 3000, 'abertura');
  assert.equal(n.F.estado.sessao.nome, 'Ana');
  fila.push(
    { sessao: null, versao: 1 },                                   // resposta atrasada, com o cookie velho
    { sessao: SESSAO, versao: 1 },                                 // sessaoCaiu confere de novo: continua logado
    { sessao: SESSAO, versao: 1, pedidos: [{ num: 7, status: 'novo' }] }, // a busca repetida, dentro da mesma vez
  );
  const p1 = n.F.sincronizar();
  await esperar(100);
  const p2 = n.F.sincronizar(); // pedida no meio: vira a próxima busca, sem travar
  await comPrazo(p1, 5000, 'busca depois de sessaoCaiu');
  assert.equal(n.F.estado.pedidos[0]?.num, 7, 'a resposta da busca repetida foi aplicada');
  assert.equal(n.ctx.redirecionou, undefined, 'não voltou para o Portal');
  await comPrazo(p2, 3000, 'busca pedida no meio');
  await comPrazo(n.F.sincronizar(), 3000, 'busca seguinte');
});

test('sessão que caiu de verdade: volta para o Portal e a busca termina', { timeout: 15000 }, async () => {
  const fila = [];
  const n = navegador({ rotas: { '/api/estado': async () => resposta(fila.shift() ?? { sessao: SESSAO, versao: 1 }) } });
  await n.F.iniciar([]);
  fila.push({ sessao: null, versao: 1 }, { sessao: null, versao: 1 });
  await comPrazo(n.F.sincronizar(), 5000, 'sessão caída');
  assert.equal(n.ctx.redirecionou, '../portal/');
});

test('sem internet: nenhum envio sai, a faixa mostra "Sem conexão" e a volta da rede busca na hora', async () => {
  const n = navegador({ rotas: { '/api/estado': async () => resposta({ sessao: SESSAO, versao: 1 }), '/saude': async () => { throw new TypeError('Failed to fetch'); } } });
  await n.F.iniciar([]);
  const faixa = n.criados.find((el) => el.className === 'faixa-conexao');
  assert.ok(faixa, 'a faixa já existe, vazia, desde a abertura (região aria-live)');
  assert.equal(faixa.atributos.role, 'status');
  assert.equal(faixa.dataset.situacao, 'nenhuma');
  assert.equal(n.document.documentElement.atributos['data-faixa'], undefined);
  n.ctx.navigator.onLine = false;
  await assert.rejects(n.F.api('POST', '/pedidos/1001/pagar', { forma: 'pix' }), (e) => e.naoEnviado === true && e.message === MSG.semInternet && !e.semResposta);
  assert.ok(n.chamadas.some((c) => c.url === '/saude'), 'conferiu o servidor antes de recusar');
  await assert.rejects(n.F.acao('POST', '/comandas/lancar', { mesa: 3 }), (e) => e.naoEnviado === true);
  assert.equal(n.chamadas.filter((c) => c.metodo !== 'GET').length, 0, 'nada foi enviado');
  assert.equal(n.F.conexao.estado, 'sem');
  assert.equal(n.document.documentElement.atributos['data-conexao'], 'sem');
  assert.equal(n.document.documentElement.atributos['data-faixa'], 'sem');
  assert.equal(faixa.dataset.situacao, 'sem', 'faixa à vista');
  assert.match(faixa.querySelector('.faixa-conexao__texto').textContent, /^Sem conexão\. As informações podem estar desatualizadas desde \d\d:\d\d\.$/);
  assert.equal(faixa.querySelector('.faixa-conexao__botao').textContent, 'Tentar agora');
  assert.equal(faixa.atributos.role, 'status');

  const eventos = [];
  n.document.addEventListener('fomito:conexao', (ev) => eventos.push(ev.detail.estado));
  n.ctx.navigator.onLine = true;
  const antes = n.buscasEstado();
  n.ctx.dispatchEvent({ type: 'online' });
  await esperar(80);
  assert.ok(n.buscasEstado() > antes, 'buscou ao voltar a rede');
  assert.equal(n.F.conexao.estado, 'ok');
  assert.deepEqual(eventos, ['ok']);
  assert.match(faixa.querySelector('.faixa-conexao__texto').textContent, /^Conexão restabelecida\. Informações atualizadas às \d\d:\d\d\.$/);
});

test('rota crítica com a conexão caída: busca rápida antes; sem resposta, nada é enviado', async () => {
  let saudeOk = false;
  const n = navegador({
    rotas: {
      '/api/estado': async () => resposta({ sessao: SESSAO, versao: 1 }),
      '/saude': async () => { if (!saudeOk) throw new TypeError('Failed to fetch'); return resposta({ ok: true }); },
      '/api/pedidos/1001/pagar': async () => resposta({ ok: true }),
      '/api/loja/aberta': async () => resposta({ ok: true }),
    },
  });
  await n.F.iniciar([]);
  n.ctx.dispatchEvent({ type: 'offline' }); // o aparelho avisou que caiu; navigator.onLine segue true (Wi-Fi sem internet)
  assert.equal(n.F.conexao.estado, 'sem');
  await assert.rejects(n.F.api('POST', '/pedidos/1001/pagar', { forma: 'pix' }), (e) => e.naoEnviado === true && e.message === MSG.semServidor);
  assert.equal(n.chamadas.filter((c) => c.url === '/api/pedidos/1001/pagar').length, 0, 'não enviou');
  assert.equal(n.chamadas.filter((c) => c.url === '/saude').length, 1, 'conferiu antes');
  assert.ok(n.chamadas.find((c) => c.url === '/saude').op.signal, 'a conferência tem prazo');

  await n.F.api('POST', '/loja/aberta', { aberta: true }); // rota comum: vai direto
  assert.equal(n.chamadas.filter((c) => c.url === '/saude').length, 1);

  saudeOk = true;
  n.ctx.dispatchEvent({ type: 'offline' });
  await n.F.api('POST', '/pedidos/1001/pagar', { forma: 'pix' });
  assert.equal(n.chamadas.filter((c) => c.url === '/api/pedidos/1001/pagar').length, 1, 'o servidor respondeu: enviou');
});

test('envio sem resposta no prazo: mensagem de "pode ter sido registrada" e busca na hora', async () => {
  const n = navegador({ rotas: { '/api/estado': async () => resposta({ sessao: SESSAO, versao: 1 }), '/api/comandas/lancar': async (u, op) => pendurado(op) } });
  await n.F.iniciar([]);
  const antes = n.buscasEstado();
  await assert.rejects(n.F.api('POST', '/comandas/lancar', { mesa: 3 }, { prazo: 50 }), (e) => e.semResposta === true && !e.naoEnviado && e.message === MSG.semResposta);
  await esperar(60);
  assert.ok(n.buscasEstado() > antes, 'buscou o estado em seguida');
  /* "tempo" (nome usado pela Frente de caixa) vale como prazo */
  await assert.rejects(n.F.api('POST', '/comandas/lancar', { mesa: 4 }, { tempo: 30 }), (e) => e.semResposta === true);
});

test('proxy fora do ar (502 sem a mensagem do servidor): "sem resposta", não "o servidor recusou"', async () => {
  const n = navegador({ rotas: { '/api/estado': async () => resposta({ sessao: SESSAO, versao: 1 }), '/api/pedidos': async () => resposta(undefined, 502) } });
  await n.F.iniciar([]);
  await assert.rejects(n.F.api('POST', '/pedidos', { itens: [] }), (e) => e.semResposta === true && e.status === 502 && e.respondeu === false);
});

test('acao() atualiza a tela também quando o servidor recusa', async () => {
  const n = navegador({
    rotas: {
      '/api/estado': async () => resposta({ sessao: SESSAO, versao: 1 }),
      '/api/pedidos/1001/avancar': async () => resposta({ error: 'Este pedido já avançou em outro aparelho.' }, 409),
    },
  });
  await n.F.iniciar([]);
  const antes = n.buscasEstado();
  await assert.rejects(n.F.acao('POST', '/pedidos/1001/avancar', {}), (e) => e.status === 409 && e.respondeu === true && e.message === 'Este pedido já avançou em outro aparelho.');
  await esperar(30);
  assert.ok(n.buscasEstado() > antes, 'buscou o estado depois do erro');
});

test('opções: semTravar não trava os botões; manter usa keepalive e não tem prazo', async () => {
  const n = navegador({ rotas: { '/api/estado': async () => resposta({ sessao: SESSAO, versao: 1 }) } });
  await n.F.iniciar([]);
  await n.F.api('POST', '/frente/reservar', { mesa: 2 }, { semTravar: true });
  assert.ok(!n.document.body.adicionadas.includes('ocupado'), 'sem travar');
  await n.F.api('POST', '/frente/liberar', { mesa: 2 }, { manter: true });
  const liberar = n.chamadas.find((c) => c.url === '/api/frente/liberar');
  assert.equal(liberar.op.keepalive, true);
  assert.equal(liberar.op.signal, undefined, 'sem prazo');
  await n.F.api('POST', '/loja/aberta', { aberta: true });
  assert.ok(n.document.body.adicionadas.includes('ocupado'), 'o envio comum trava');
  assert.ok(n.chamadas.find((c) => c.url === '/api/loja/aberta').op.signal, 'o envio comum tem prazo');
});

test('abertura: sem resposta na primeira vez, tenta de novo sozinha', { timeout: 10000 }, async () => {
  let vezes = 0;
  const n = navegador({ rotas: { '/api/estado': async () => { vezes++; if (vezes === 1) throw new TypeError('Failed to fetch'); return resposta({ sessao: SESSAO, versao: 1 }); } } });
  await comPrazo(n.F.iniciar([]), 5000, 'abertura');
  assert.equal(vezes, 2);
  assert.equal(n.F.estado.sessao.nome, 'Ana');
  assert.equal(n.fontes.length, 1, 'ligou o aviso em tempo real');
});

test('versão nova do sistema publicada: a faixa oferece "Atualizar"', async () => {
  let sistema = 'aaaa';
  const n = navegador({ rotas: { '/api/estado': async () => resposta({ sessao: SESSAO, versao: 1, sistema }) } });
  await n.F.iniciar([]);
  assert.equal(n.criados.find((el) => el.className === 'faixa-conexao').dataset.situacao, 'nenhuma', 'mesma versão: nada');
  sistema = 'bbbb';
  await n.F.sincronizar();
  const faixa = n.criados.find((el) => el.className === 'faixa-conexao');
  assert.equal(faixa.dataset.situacao, 'versao');
  assert.equal(faixa.querySelector('.faixa-conexao__texto').textContent, 'Nova versão do sistema. Toque para atualizar.');
  assert.equal(faixa.querySelector('.faixa-conexao__botao').textContent, 'Atualizar');
});

/* ---------- Revisão independente (provas do revisor, agora como garantia) ---------- */

test('revisão: "mudou" que chega enquanto outra busca termina ainda busca na hora (não espera a reserva de 20 s)', { timeout: 10000 }, async () => {
  let segurar = null;
  const n = navegador({ rotas: { '/api/estado': () => (segurar ? new Promise((ok) => { const s = segurar; segurar = null; s.push(ok); }) : Promise.resolve(resposta({ sessao: SESSAO, versao: 1 }))) } });
  await n.F.iniciar([]);
  const f = n.fontes[0];
  f.readyState = 1;
  f.onopen(); // aviso em tempo real ligado: reserva a cada 20 s
  await esperar(120);
  const antes = n.buscasEstado();
  const pendentes = [];
  segurar = pendentes;
  const p = n.F.sincronizar(); // busca lenta no ar, com o estado de antes da mudança do outro aparelho
  await esperar(5);
  f.emitir('mudou'); // outro aparelho mudou algo
  await esperar(10);
  pendentes[0](resposta({ sessao: SESSAO, versao: 1 })); // a busca lenta termina dentro dos 40 ms
  await p;
  await esperar(300);
  assert.equal(n.buscasEstado(), antes + 2, 'a busca pedida pelo "mudou" saiu');
});

test('revisão: aparelho dizendo "sem internet" com o servidor no ar: confere e envia; a saúde não pisca', async () => {
  const n = navegador({ rotas: { '/api/estado': async () => resposta({ sessao: SESSAO, versao: 1 }), '/saude': async () => resposta({ ok: true }) } });
  await n.F.iniciar([]);
  n.ctx.navigator.onLine = false; // Chrome marcando offline por engano
  await n.F.acao('POST', '/comandas/lancar', { mesa: 3 });
  assert.equal(n.chamadas.filter((c) => c.url === '/api/comandas/lancar').length, 1, 'o envio saiu');
  assert.equal(n.F.conexao.estado, 'ok');
});

test('revisão: erro da tela ao aplicar o estado não vira "Sem conexão"', async () => {
  let comConfig = false;
  const n = navegador({ rotas: { '/api/estado': async () => resposta({ sessao: SESSAO, versao: 2, ...(comConfig ? { config: { marca: { nome: 'Loja' } } } : {}) }) } });
  await n.F.iniciar([]);
  comConfig = true;
  n.F.config = { aplicarMarca() { throw new Error('bug na tela'); } };
  for (let i = 0; i < 3; i++) await assert.rejects(n.F.sincronizar(), /bug na tela/);
  assert.equal(n.F.conexao.estado, 'ok');
});

test('revisão: navegador sem AbortController também desiste no prazo (reserva com Promise.race)', async () => {
  const n = navegador({ semAbort: true, rotas: { '/api/estado': async () => resposta({ sessao: SESSAO, versao: 1 }), '/api/comandas/lancar': () => new Promise(() => {}) } });
  await n.F.iniciar([]);
  const t0 = Date.now();
  await assert.rejects(n.F.api('POST', '/comandas/lancar', { mesa: 3 }, { prazo: 60 }), (e) => e.semResposta === true && e.message === MSG.semResposta);
  assert.ok(Date.now() - t0 < 1000);
  assert.equal(n.chamadas.find((c) => c.url === '/api/comandas/lancar').op.signal, undefined);
});

test('revisão: acao() destrava os botões assim que o servidor responde, antes da busca do estado', { timeout: 5000 }, async () => {
  let soltar = null;
  const n = navegador({ rotas: {
    '/api/estado': () => (soltar === false ? new Promise((ok) => { soltar = () => ok(resposta({ sessao: SESSAO, versao: 1 })); }) : Promise.resolve(resposta({ sessao: SESSAO, versao: 1 }))),
    '/api/pedidos/1001/avancar': async () => resposta({ ok: true }),
  } });
  await n.F.iniciar([]);
  soltar = false; // a próxima busca do estado fica no ar
  const p = n.F.acao('POST', '/pedidos/1001/avancar', {});
  await esperar(30);
  assert.ok(n.document.body.removidas.includes('ocupado'), 'botões livres com a busca ainda no ar');
  soltar();
  await p;
});

test('revisão: a faixa desloca as folhas e janelas (.sobreposicao)', async () => {
  const n = navegador({ rotas: { '/api/estado': async () => resposta({ sessao: SESSAO, versao: 1 }) } });
  await n.F.iniciar([]);
  const estilo = n.criados.find((el) => String(el.textContent).includes('.faixa-conexao {'));
  assert.match(estilo.textContent, /html\[data-faixa\] \.sobreposicao \{ top:var\(--faixa-altura, 0px\); \}/);
});

test('revisão: painel no computador diz "Atualize a página"; com tela de toque, "Toque para atualizar"', async () => {
  for (const [toque, texto] of [[false, 'Nova versão do sistema. Atualize a página.'], [true, 'Nova versão do sistema. Toque para atualizar.']]) {
    let sistema = 'a1';
    const n = navegador({ caminho: '/painel/', toque, rotas: { '/api/estado': async () => resposta({ sessao: { ...SESSAO, perfil: 'admin' }, versao: 1, sistema }) } });
    await n.F.iniciar([]);
    sistema = 'b2';
    await n.F.sincronizar();
    assert.equal(n.criados.find((el) => el.className === 'faixa-conexao').querySelector('.faixa-conexao__texto').textContent, texto);
  }
});

/* Frente de caixa: reserva, renovação e liberação pelo Fomito.api (sem fetch próprio em frente.js) */
test('Frente de caixa: a liberação do pagehide sai na hora (keepalive, sem travar), mesmo com a conexão "sem"', async () => {
  const fonte = fs.readFileSync(path.join(__dirname, '..', 'public', 'painel', 'frente.js'), 'utf8');
  assert.doesNotMatch(fonte, /\bfetch\(/, 'frente.js não tem fetch próprio');
  assert.match(fonte, /Fomito\.api\("POST", url, corpo \|\| \{\}, \{ semTravar: true/, 'frPost usa Fomito.api com semTravar');
  let quebrado = false;
  const n = navegador({ caminho: '/painel/', rotas: {
    '/api/estado': async () => { if (quebrado) throw new TypeError('Failed to fetch'); return resposta({ sessao: SESSAO, versao: 1 }); },
  } });
  await n.F.iniciar([]);
  quebrado = true;
  for (let i = 0; i < 4; i++) await n.F.sincronizar().catch(() => {});
  assert.equal(n.F.conexao.estado, 'sem');
  /* Como no pagehide: nenhum await entre a chamada e o fetch (a página pode sumir logo depois) */
  const envio = n.F.api('POST', '/frente/liberar', { mesa: 4 }, { semTravar: true, manter: true });
  const liberar = n.chamadas.find((c) => c.url === '/api/frente/liberar');
  assert.ok(liberar, 'o fetch saiu ainda dentro do mesmo passo');
  assert.equal(liberar.op.keepalive, true);
  assert.equal(liberar.op.signal, undefined, 'sem prazo');
  await envio;
  assert.ok(!n.document.body.adicionadas.includes('ocupado'), 'sem travar');
});

/* Junção com a Etapa 3: a regra da Frente de caixa (frServidorRecusou) com o api.js do Lote 3 */
const frServidorRecusou = (err) => err.status >= 400 && err.status < 500 && err.respondeu;
test('revisão: tempo, semResposta, respondeu e naoEnviado do jeito que a Frente de caixa usa', { timeout: 10000 }, async () => {
  let modo = 'pendurado';
  const n = navegador({ caminho: '/painel/', rotas: {
    '/api/estado': async () => resposta({ sessao: { nome: 'Caixa', usuario: 'cx', perfil: 'admin' }, versao: 1 }),
    '/saude': async () => { throw new TypeError('Failed to fetch'); },
    '/api/frente/vender': (url, op) => {
      if (modo === 'pendurado') return pendurado(op);
      if (modo === '409') return Promise.resolve(resposta({ error: 'O caixa foi fechado.' }, 409));
      if (modo === '404proxy') return Promise.resolve(resposta(undefined, 404));
      if (modo === '502proxy') return Promise.resolve(resposta(undefined, 502));
      if (modo === '503nosso') return Promise.resolve(resposta({ error: 'Banco fora do ar por um instante.' }, 503));
      return Promise.resolve(resposta({ num: 1001 }));
    },
  } });
  await n.F.iniciar([]);
  const t0 = Date.now();
  const e1 = await n.F.acao('POST', '/frente/vender', { chave: 'a' }, { tempo: 150 }).catch((e) => e);
  assert.ok(Date.now() - t0 < 1000, 'o tempo da Frente vale como prazo');
  assert.equal(e1.semResposta, true);
  assert.equal(e1.status, undefined);
  assert.equal(frServidorRecusou(e1), false);
  modo = '409';
  assert.equal(frServidorRecusou(await n.F.acao('POST', '/frente/vender', { chave: 'b' }, { tempo: 150 }).catch((e) => e)), true, '4xx com a mensagem do servidor: descarta a chave');
  modo = '404proxy';
  assert.equal(frServidorRecusou(await n.F.acao('POST', '/frente/vender', { chave: 'c' }, { tempo: 150 }).catch((e) => e)), false, '4xx sem JSON: mantém a chave');
  modo = '502proxy';
  const e4 = await n.F.acao('POST', '/frente/vender', { chave: 'd' }, { tempo: 150 }).catch((e) => e);
  assert.deepEqual([e4.status, e4.respondeu, e4.semResposta, frServidorRecusou(e4)], [502, false, true, false]);
  modo = '503nosso';
  const e5 = await n.F.acao('POST', '/frente/vender', { chave: 'e' }, { tempo: 150 }).catch((e) => e);
  assert.deepEqual([e5.status, e5.respondeu, frServidorRecusou(e5)], [503, true, false]);
  n.ctx.navigator.onLine = false;
  const e6 = await n.F.acao('POST', '/frente/vender', { chave: 'f' }, { tempo: 150 }).catch((e) => e);
  assert.equal(e6.naoEnviado, true, 'nada saiu: a Frente mantém a chave e não marca a venda como pendente');
  assert.equal(frServidorRecusou(e6), false);
});

/* ---------- Lote 3C: chave de envio na tela ---------- */
test('3C: a mesma chave enquanto o conteúdo não muda; "sem resposta" mantém, 4xx do servidor e sucesso descartam', async () => {
  let modo = 'pendurado';
  const n = navegador({ caminho: '/cliente/', rotas: {
    '/api/estado': async () => resposta({ sessao: null, versao: 1 }),
    '/api/pedidos': (url, op) => {
      if (modo === 'pendurado') return pendurado(op);
      if (modo === '409') return Promise.resolve(resposta({ error: 'Item esgotado.' }, 409));
      if (modo === '502') return Promise.resolve(resposta(undefined, 502));
      return Promise.resolve(resposta({ num: 1001 }));
    },
  } });
  await n.F.iniciar([]);
  const enviar = (corpo) => n.F.comChave('pedido', corpo, (c, op) => n.F.acao('POST', '/pedidos', c, { ...op, prazo: 60 }));
  const chaves = () => n.chamadas.filter((c) => c.url === '/api/pedidos').map((c) => JSON.parse(c.op.body).chave);
  const corpo = { modo: 'retirada', itens: [{ id: 1, qtd: 1 }] };
  await assert.rejects(enviar(corpo), (e) => e.semResposta === true && e.message === MSG.semRespostaComChave);
  assert.equal(MSG.semRespostaComChave, 'Sem resposta do servidor. A operação pode ter sido registrada. Toque novamente para confirmar: ela não será registrada duas vezes.');
  modo = '502';
  await assert.rejects(enviar(corpo), (e) => e.semResposta === true && e.message === MSG.semRespostaComChave);
  modo = 'ok';
  await enviar(corpo);
  let k = chaves();
  assert.equal(k.length, 3);
  assert.ok(/^[A-Za-z0-9_-]{8,80}$/.test(k[0]));
  assert.equal(k[1], k[0], 'reenvio depois de "sem resposta": a mesma chave');
  assert.equal(k[2], k[0]);
  await enviar(corpo); // depois do sucesso, o mesmo conteúdo é outro pedido
  k = chaves();
  assert.notEqual(k[3], k[0]);
  modo = '409';
  await assert.rejects(enviar(corpo), (e) => e.status === 409 && e.respondeu === true);
  await assert.rejects(enviar(corpo));
  k = chaves();
  assert.notEqual(k[5], k[4], 'o servidor respondeu que não gravou: chave nova');
  modo = 'pendurado';
  await assert.rejects(enviar(corpo));
  await assert.rejects(enviar({ ...corpo, itens: [{ id: 1, qtd: 2 }] }));
  k = chaves();
  assert.notEqual(k[7], k[6], 'conteúdo mudou: chave nova');
  assert.equal(typeof n.F.novaChave(), 'string');
  /* Envio sem chave continua com a mensagem de sempre */
  await assert.rejects(n.F.api('POST', '/pedidos', corpo, { prazo: 40 }), (e) => e.message === MSG.semResposta);
});

/* ---------- Revisão da 3C: chave de envio na tela ---------- */
test('revisão 3C (segunda): com o formulário aberto a chave não vence; morre ao fechar; resiste a um recarregar', async () => {
  const sessao = {};
  const rotas = { '/api/estado': async () => resposta({ sessao: null, versao: 1 }), '/api/pedidos': (url, op) => pendurado(op) };
  const n = navegador({ caminho: '/cliente/', rotas, sessao });
  await n.F.iniciar([]);
  const enviar = (nav, corpo) => nav.F.comChave('pedido', corpo, (c, op) => nav.F.acao('POST', '/pedidos', c, { ...op, prazo: 30 }));
  const chaves = (nav) => nav.chamadas.filter((c) => c.url === '/api/pedidos').map((c) => JSON.parse(c.op.body).chave);
  const corpo = { modo: 'retirada', itens: [{ id: 1, qtd: 2 }] };
  await assert.rejects(enviar(n, corpo));
  await assert.rejects(enviar(n, corpo));
  assert.equal(chaves(n)[1], chaves(n)[0], 'sem resposta: a mesma');
  /* 30 minutos com o formulário aberto: continua a mesma (quem recusa um envio velho é o servidor) */
  vm.runInContext('Date.now = ((agora) => () => agora() + 30 * 60 * 1000)(Date.now)', n.ctx);
  await assert.rejects(enviar(n, corpo));
  assert.equal(chaves(n)[2], chaves(n)[0], 'formulário aberto: não vence');
  /* Recarregou a página: a chave pendente vem do sessionStorage */
  const n2 = navegador({ caminho: '/cliente/', rotas, sessao });
  await n2.F.iniciar([]);
  vm.runInContext('Date.now = ((agora) => () => agora() + 30 * 60 * 1000)(Date.now)', n2.ctx);
  await assert.rejects(enviar(n2, corpo));
  assert.equal(chaves(n2)[0], chaves(n)[0], 'depois de recarregar: a mesma');
  /* Guardada há mais de 10 minutos: ao abrir a página, não volta */
  const guardadas = JSON.parse(sessao['fomito.chavesDeEnvio']);
  guardadas.pedido.em = Date.now() - 11 * 60 * 1000;
  sessao['fomito.chavesDeEnvio'] = JSON.stringify(guardadas);
  const n3 = navegador({ caminho: '/cliente/', rotas, sessao });
  await n3.F.iniciar([]);
  await assert.rejects(enviar(n3, corpo));
  assert.notEqual(chaves(n3)[0], chaves(n)[0], 'guardada há mais de 10 minutos: chave nova');
  /* Fechou o formulário: chave nova */
  const antes = chaves(n).at(-1);
  n.F.esquecerChave('pedido');
  await assert.rejects(enviar(n, corpo));
  assert.notEqual(chaves(n).at(-1), antes, 'esquecida: chave nova');
});

test('revisão 3C (segunda): fechar a janela com o envio no ar não apaga a chave', async () => {
  const n = navegador({ caminho: '/painel/', rotas: { '/api/estado': async () => resposta({ sessao: SESSAO, versao: 1 }), '/api/pedidos': (url, op) => pendurado(op) } });
  await n.F.iniciar([]);
  const enviar = (corpo) => n.F.comChave('pedido', corpo, (c, op) => n.F.acao('POST', '/pedidos', c, { ...op, prazo: 60 }));
  const chaves = () => n.chamadas.filter((c) => c.url === '/api/pedidos').map((c) => JSON.parse(c.op.body).chave);
  const corpo = { modo: 'local', painel: true, itens: [{ id: 1, qtd: 1 }] };
  const envio = enviar(corpo);
  await esperar(5);
  assert.equal(n.F.enviandoChave('pedido'), true, 'envio no ar');
  n.F.esquecerChave('pedido'); // a janela tentou fechar no meio do envio
  await assert.rejects(envio);
  assert.equal(n.F.enviandoChave('pedido'), false);
  await assert.rejects(enviar(corpo));
  assert.equal(chaves()[1], chaves()[0], 'a chave em uso não foi apagada');
});

test('revisão 3C (segunda): o convênio compara só valor, forma e desconto; "Já foi pago" diz o caixa', async () => {
  const n = navegador({ caminho: '/painel/', rotas: { '/api/estado': async () => resposta({ sessao: SESSAO, versao: 1 }), '/api/convenios/1/receber': async () => { throw new TypeError('Failed to fetch'); } } });
  await n.F.iniciar([]);
  const receber = (p) => n.F.comChave('convenio-1', p, (c, op) => n.F.api('POST', '/convenios/1/receber', c, op), { comparar: { valor: p.valor, forma: p.forma, desconto: !!p.desconto } });
  await assert.rejects(receber({ valor: 10, forma: 'dinheiro', recebido: 20, caixa: 1, obs: '' }));
  await assert.rejects(receber({ valor: 10, forma: 'dinheiro', recebido: 50, caixa: 2, obs: 'troco certo' }));
  await assert.rejects(receber({ valor: 12, forma: 'dinheiro', recebido: 50, caixa: 2, obs: '' }));
  const k = n.chamadas.filter((c) => c.url === '/api/convenios/1/receber').map((c) => JSON.parse(c.op.body).chave);
  assert.equal(k[1], k[0], 'outro caixa, recebido ou observação: o mesmo recebimento');
  assert.notEqual(k[2], k[0], 'outro valor: outro recebimento');
  const h = new Date(2026, 11, 7, 19, 40).getTime();
  assert.equal(n.F.textoRepetido({ repetido: true, num: 1042, criadoEm: h, pagoNoCaixa: 'Gaveta do balcão' }),
    'Já estava registrado (#1042 às 19:40; pagamento registrado no caixa Gaveta do balcão). Confira antes de lançar de novo.');
});

test('revisão 3C (D1 e D3): fechar manda o abertaEm que a janela capturou; a rodada que abre a mesa reenvia com a mesma chave', async () => {
  const n = navegador({ caminho: '/painel/', scripts: ['comandas.js'], rotas: {
    '/api/estado': async () => resposta({ sessao: { nome: 'Ana', usuario: 'ana', perfil: 'atendente' }, versao: 1, comandas: { abertas: [{ mesa: 4, abertaEm: 2000, nome: 'Bia', rodadas: [] }], fechadas: [] } }),
    '/api/comandas/4/fechar': async () => { throw new TypeError('Failed to fetch'); }, // sem resposta, na hora
    '/api/comandas/lancar': async () => { throw new TypeError('Failed to fetch'); },
  } });
  await n.F.iniciar([]);
  const C = n.F.comandas;
  /* D1: a janela abriu com a comanda abertaEm=1000; a mesa já foi fechada e reaberta (no estado, 2000) */
  await assert.rejects(C.fechar(4, { pagamentos: [{ forma: 'pix', valor: 24 }], esperado: 24, abertaEm: 1000 }));
  const fechar = n.chamadas.find((c) => c.url === '/api/comandas/4/fechar');
  assert.equal(JSON.parse(fechar.op.body).abertaEm, 1000, 'o capturado, não o do estado ao vivo');
  /* D3: 1ª tentativa abre a comanda com nome e celular; o reenvio vai sem (a mesa já tem nome) */
  const itens = [{ id: 1, qtd: 2 }];
  await assert.rejects(C.lancar(5, itens, { nome: 'Caio', telefone: '11999990000' }));
  await assert.rejects(C.lancar(5, itens, {}));
  await assert.rejects(C.lancar(5, itens, { palavra: 'sol' }));
  const lancados = n.chamadas.filter((c) => c.url === '/api/comandas/lancar').map((c) => JSON.parse(c.op.body));
  assert.equal(lancados[0].nome, 'Caio', 'o nome vai no envio');
  assert.equal(lancados[1].chave, lancados[0].chave, 'reenvio sem nome: a mesma chave');
  assert.equal(lancados[2].chave, lancados[0].chave, 'com a palavra-chave: a mesma chave');
  C.esquecerRodada(5); // fechou a janela de lançar
  await assert.rejects(C.lancar(5, itens, {}));
  assert.notEqual(JSON.parse(n.chamadas.filter((c) => c.url === '/api/comandas/lancar').at(-1).op.body).chave, lancados[0].chave);
});

test('revisão 3C: "Já foi pago" com outro caixa ou valor recebido no reenvio usa a mesma chave', async () => {
  const n = navegador({ caminho: '/painel/', scripts: ['pedidos.js'], rotas: {
    '/api/estado': async () => resposta({ sessao: { nome: 'Ana', usuario: 'ana', perfil: 'atendente' }, versao: 1 }),
    '/api/pedidos': async () => { throw new TypeError('Failed to fetch'); }, // sem resposta, na hora
  } });
  await n.F.iniciar([]);
  const base = { modo: 'local', painel: true, cliente: 'Retirada', itens: [{ id: 1, qtd: 1 }] };
  await assert.rejects(n.F.pedidos.criar({ ...base, pagoAntes: { forma: 'dinheiro', recebido: 50, caixa: 1, esperado: 8 } }));
  await assert.rejects(n.F.pedidos.criar({ ...base, pagoAntes: { forma: 'dinheiro', recebido: 100, caixa: 2, esperado: 8 } }));
  await assert.rejects(n.F.pedidos.criar({ ...base, pagoAntes: { forma: 'pix', caixa: 3, esperado: 8 } }));
  const k = n.chamadas.filter((c) => c.url === '/api/pedidos').map((c) => JSON.parse(c.op.body).chave);
  assert.equal(k[1], k[0], 'trocou o caixa e o recebido: o mesmo pedido');
  assert.notEqual(k[2], k[0], 'trocou a forma: outro pedido');
});

test('revisão 3C: aviso "Já estava registrado" para pedido, rodada e convênio', async () => {
  const n = navegador({ rotas: { '/api/estado': async () => resposta({ sessao: SESSAO, versao: 1 }) } });
  await n.F.iniciar([]);
  const h = new Date(2026, 11, 7, 19, 40).getTime();
  assert.equal(n.F.textoRepetido({ num: 1042 }), null, 'envio novo: sem aviso');
  assert.equal(n.F.textoRepetido({ repetido: true, num: 1042, criadoEm: h }), 'Já estava registrado (#1042 às 19:40). Confira antes de lançar de novo.');
  assert.equal(n.F.textoRepetido({ repetida: true, mesa: 4, repetidaPedido: 2, repetidaEm: h }), 'Já estava registrado (2º pedido da mesa 04 às 19:40). Confira antes de lançar de novo.');
  assert.equal(n.F.textoRepetido({ repetido: true, id: 77, em: h }), 'Já estava registrado (recebimento #77 às 19:40). Confira antes de lançar de novo.');
});
