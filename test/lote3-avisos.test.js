// Lote 3A · aviso em tempo real (src/avisos.js): "retry", evento "oi" a cada 20 s (intervalo configurável
// no teste), "mudou" juntando avisos seguidos e limpeza quando a tela fecha. Não usa banco.
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

function conexao() {
  const escritos = [];
  const res = { cabecalhos: null, set(c) { this.cabecalhos = c; }, flushHeaders() {}, write(s) { escritos.push(s); } };
  const req = new EventEmitter();
  return { req, res, escritos };
}

test('SSE: "retry", "oi" na hora e a cada intervalo, "mudou" juntando avisos e limpeza ao fechar', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const avisos = require('../src/avisos');
  avisos.configurar({ intervaloOi: 1000 });
  t.after(() => avisos.configurar({ intervaloOi: 20000 }));

  const antes = avisos.total();
  const a = conexao();
  avisos.assinar(a.req, a.res);
  assert.equal(a.res.cabecalhos['Content-Type'], 'text/event-stream');
  assert.equal(a.escritos[0], 'retry: 3000\n\n', 'o navegador tenta de novo em 3 s');
  assert.match(a.escritos[1], /^event: oi\ndata: \d+\n\n$/, 'um "oi" logo ao conectar');
  assert.ok(!a.escritos.some((s) => s.startsWith(':')), 'sem o comentário ": ping", que a tela não vê');
  assert.equal(avisos.total(), antes + 1);

  t.mock.timers.tick(999);
  assert.equal(a.escritos.length, 2);
  t.mock.timers.tick(1);
  assert.equal(a.escritos.length, 3);
  assert.match(a.escritos[2], /^event: oi\n/);
  t.mock.timers.tick(3000);
  assert.equal(a.escritos.filter((s) => s.startsWith('event: oi')).length, 5);

  /* Vários avisos seguidos viram um só */
  avisos.avisarMudanca();
  avisos.avisarMudanca();
  avisos.avisarMudanca();
  t.mock.timers.tick(60);
  assert.equal(a.escritos.filter((s) => s.startsWith('event: mudou')).length, 1);

  /* A tela fechou: sai da lista e o relógio do "oi" para */
  a.req.emit('close');
  assert.equal(avisos.total(), antes);
  const total = a.escritos.length;
  t.mock.timers.tick(10000);
  avisos.avisarMudanca();
  t.mock.timers.tick(60);
  assert.equal(a.escritos.length, total);
});

test('SSE: sem configurar, o "oi" sai a cada 20 s (a tela recria a conexão muda depois de 45 s)', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const avisos = require('../src/avisos');
  const a = conexao();
  avisos.assinar(a.req, a.res);
  t.mock.timers.tick(19999);
  assert.equal(a.escritos.filter((s) => s.startsWith('event: oi')).length, 1);
  t.mock.timers.tick(1);
  assert.equal(a.escritos.filter((s) => s.startsWith('event: oi')).length, 2);
  t.mock.timers.tick(40000);
  assert.equal(a.escritos.filter((s) => s.startsWith('event: oi')).length, 4, 'dois "oi" dentro de cada 45 s');
  a.req.emit('close');
});
