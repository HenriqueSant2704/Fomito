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

function navegador({ caminho = '/garcom/', rotas = {} } = {}) {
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
      adicionadas: [],
      classList: { add: (c) => el.adicionadas.push(c), remove() {}, toggle() {}, contains: () => false },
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
  class EventSource { constructor(url) { this.url = url; this.readyState = 0; fontes.push(this); } addEventListener() {} close() { this.readyState = 2; } }
  const ctx = {
    console, document, fetch, EventSource,
    navigator: { onLine: true },
    location: { pathname: caminho, search: '', href: `http://loja.teste${caminho}`, replace(u) { ctx.redirecionou = u; }, reload() { ctx.recarregou = true; } },
    history: { replaceState() {} },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    crypto: { randomUUID: () => 'aparelho-teste' },
    URLSearchParams, URL, AbortController,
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
  const n = navegador({ rotas: { '/api/estado': async () => resposta({ sessao: SESSAO, versao: 1 }) } });
  await n.F.iniciar([]);
  n.ctx.navigator.onLine = false;
  await assert.rejects(n.F.api('POST', '/pedidos/1001/pagar', { forma: 'pix' }), (e) => e.naoEnviado === true && e.message === MSG.semInternet && !e.semResposta);
  await assert.rejects(n.F.acao('POST', '/comandas/lancar', { mesa: 3 }), (e) => e.naoEnviado === true);
  assert.equal(n.chamadas.filter((c) => c.metodo !== 'GET').length, 0, 'nada foi enviado');
  assert.equal(n.F.conexao.estado, 'sem');
  assert.equal(n.document.documentElement.atributos['data-conexao'], 'sem');
  assert.equal(n.document.documentElement.atributos['data-faixa'], 'sem');
  const faixa = n.criados.find((el) => el.className === 'faixa-conexao');
  assert.ok(faixa && !faixa.hidden, 'faixa à vista');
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
  assert.equal(n.criados.find((el) => el.className === 'faixa-conexao'), undefined, 'mesma versão: nada');
  sistema = 'bbbb';
  await n.F.sincronizar();
  const faixa = n.criados.find((el) => el.className === 'faixa-conexao');
  assert.equal(faixa.dataset.situacao, 'versao');
  assert.equal(faixa.querySelector('.faixa-conexao__texto').textContent, 'Nova versão do sistema. Toque para atualizar.');
  assert.equal(faixa.querySelector('.faixa-conexao__botao').textContent, 'Atualizar');
});
