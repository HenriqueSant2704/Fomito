// Lote 3A · regras puras da conexão (public/compartilhado/js/rede.js): prazos, recuo, saúde,
// uma busca por vez, sequência, agenda das buscas, vigia do aviso, rotas críticas e textos.
// Não usa banco.
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require('../public/compartilhado/js/rede.js');

const meio = () => 0.5; // sorteio no meio: recuo exato, sem variação

test('prazos: leitura 10 s, envio 20 s, envio grande 90 s', () => {
  assert.equal(R.prazoDe('GET', '/estado?v=1'), 10000);
  assert.equal(R.prazoDe('POST', '/pedidos', 300), 20000);
  assert.equal(R.prazoDe('DELETE', '/usuarios/ana'), 20000);
  assert.equal(R.prazoDe('PUT', '/cardapio', 500), 90000, 'cardápio inteiro (fotos)');
  assert.equal(R.prazoDe('PUT', '/config'), 90000, 'configurações (logo)');
  assert.equal(R.prazoDe('POST', '/financeiro/movimentos/12/anexos'), 90000, 'anexo do movimento');
  assert.equal(R.prazoDe('POST', '/pedidos', 250 * 1024), 90000, 'corpo grande');
  assert.equal(R.PRAZOS.rapida, 5000);
});

test('recuo nas falhas: 2, 4, 8 e 15 s (30 s no cardápio), com variação de ±20 %', () => {
  assert.deepEqual([1, 2, 3, 4, 5, 9].map((f) => R.recuo(f, { sorteio: meio })), [2000, 4000, 8000, 15000, 15000, 15000]);
  assert.deepEqual([1, 2, 3, 4, 5, 9].map((f) => R.recuo(f, { cardapio: true, sorteio: meio })), [2000, 4000, 8000, 15000, 30000, 30000]);
  assert.equal(R.recuo(1, { sorteio: () => 0 }), 1600, 'limite de baixo: -20 %');
  assert.equal(R.recuo(4, { sorteio: () => 1 }), 18000, 'limite de cima: +20 %');
  for (let i = 0; i < 300; i++) {
    const v = R.recuo(4);
    assert.ok(v >= 12000 && v <= 18000, `fora dos limites: ${v}`);
  }
  assert.equal(R.recuo(0, { sorteio: meio }), 2000, 'zero falhas conta como a primeira');
});

test('espera até a próxima busca: 3 s; 20 s com o aviso ligado; recuo depois de falha', () => {
  assert.equal(R.esperaAteProxima({ falhas: 0 }), 3000);
  assert.equal(R.esperaAteProxima({ falhas: 0, avisoLigado: true }), 20000);
  assert.equal(R.esperaAteProxima({ falhas: 2, avisoLigado: true, sorteio: meio }), 4000, 'na falha vale o recuo, mesmo com o aviso ligado');
});

test('saúde: ok → instável (2 falhas) → sem (3 falhas) → ok no primeiro sucesso', () => {
  let t = 1000;
  const s = R.criarSaude({ agora: () => t });
  assert.equal(s.estado, 'ok');
  assert.equal(s.ultimoSucesso, 1000);
  assert.deepEqual(s.falha(), { antes: 'ok', depois: 'ok', mudou: false }, 'uma falha só não muda nada');
  assert.deepEqual(s.falha(), { antes: 'ok', depois: 'instavel', mudou: true });
  assert.deepEqual(s.falha(), { antes: 'instavel', depois: 'sem', mudou: true });
  assert.deepEqual(s.falha(), { antes: 'sem', depois: 'sem', mudou: false });
  assert.equal(s.falhas, 4);
  t = 5000;
  assert.deepEqual(s.sucesso(), { antes: 'sem', depois: 'ok', mudou: true });
  assert.equal(s.ultimoSucesso, 5000);
  assert.equal(s.falhas, 0);
  assert.deepEqual(s.sucesso(), { antes: 'ok', depois: 'ok', mudou: false });
});

test('saúde: sem internet vai direto para "sem"; "offline" também; e a falha seguinte não volta para instável', () => {
  const s = R.criarSaude();
  assert.equal(s.falha({ semInternet: true }).depois, 'sem');
  s.sucesso();
  assert.equal(s.foraDoAr().depois, 'sem');
  assert.equal(s.falha().depois, 'sem');
  assert.equal(s.sucesso().depois, 'ok');
});

test('fila: uma busca por vez; pedidos no meio viram UMA próxima busca (a mais recente)', async () => {
  const f = R.criarFila();
  let rodando = 0;
  let maximo = 0;
  const feitas = [];
  const soltar = [];
  const tarefa = (nome) => () => new Promise((ok) => {
    rodando++;
    maximo = Math.max(maximo, rodando);
    feitas.push(nome);
    soltar.push(() => { rodando--; ok(nome); });
  });
  const p1 = f.pedir(tarefa('a'));
  await Promise.resolve();
  assert.equal(f.ocupada, true);
  const p2 = f.pedir(tarefa('b'));
  const p3 = f.pedir(tarefa('c'));
  assert.equal(p2, p3, 'os pedidos do meio se juntam numa próxima só');
  await new Promise(setImmediate);
  assert.deepEqual(feitas, ['a'], 'a segunda não começa junto');
  soltar.shift()();
  assert.equal(await p1, 'a');
  await new Promise(setImmediate);
  assert.deepEqual(feitas, ['a', 'c'], 'vale a mais recente');
  soltar.shift()();
  assert.equal(await p3, 'c');
  assert.equal(maximo, 1);
  assert.equal(f.ocupada, false);
});

test('fila: erro na busca atual não trava a próxima', async () => {
  const f = R.criarFila();
  let falhar;
  const p1 = f.pedir(() => new Promise((_, erro) => { falhar = erro; }));
  await Promise.resolve();
  const p2 = f.pedir(async () => 'depois');
  falhar(new Error('rede'));
  await assert.rejects(p1, /rede/);
  assert.equal(await p2, 'depois');
  assert.equal(await f.pedir(async () => 'livre'), 'livre');
});

test('fila: a tarefa que repete a busca dentro dela mesma termina (o caso do sessaoCaiu)', async () => {
  const f = R.criarFila();
  let buscas = 0;
  const tarefa = async () => {
    for (let volta = 0; volta < 3; volta++) {
      buscas++;
      await new Promise((ok) => setTimeout(ok, 5));
      if (buscas === 1) continue; // "a sessão parecia ter caído": busca de novo, aqui dentro
      return 'aplicado';
    }
  };
  const corrida = Promise.race([f.pedir(tarefa), new Promise((_, erro) => setTimeout(() => erro(new Error('travou')), 1000))]);
  assert.equal(await corrida, 'aplicado');
  assert.equal(buscas, 2);
  assert.equal(await f.pedir(async () => 'segue'), 'segue');
});

test('sequência: resposta de uma busca antiga é descartada', () => {
  const s = R.criarSequencia();
  const a = s.proximo();
  const b = s.proximo();
  const c = s.proximo();
  assert.deepEqual([a, b, c], [1, 2, 3]);
  assert.equal(s.aceitar(b), true);
  assert.equal(s.aceitar(a), false, 'chegou depois de uma mais nova');
  assert.equal(s.aceitar(b), false, 'a mesma não vale duas vezes');
  assert.equal(s.aceitar(c), true);
  assert.equal(s.aplicado, 3);
});

test('agenda: 3 s; recuo de 2, 4, 8 e 15 s nas falhas; volta ao normal no primeiro sucesso; 20 s com o aviso; "agora" busca na hora', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  const vezes = [];
  let resultado = 'falha';
  const agenda = R.criarAgenda({
    sorteio: meio,
    executar: async () => { vezes.push(Date.now()); if (resultado === 'falha') agenda.falha(); else if (resultado === 'ok') agenda.sucesso(); },
  });
  const avancar = async (ms) => {
    t.mock.timers.tick(ms);
    for (let i = 0; i < 10; i++) await Promise.resolve();
  };
  agenda.sucesso(); // antes de iniciar: não agenda nada
  await avancar(10000);
  assert.deepEqual(vezes, []);
  agenda.iniciar();
  await avancar(2999);
  assert.deepEqual(vezes, []);
  await avancar(1); // 13000 (iniciou aos 10 s): falha
  await avancar(2000); // +2 s: falha
  await avancar(4000); // +4 s: falha
  await avancar(8000); // +8 s: falha
  await avancar(15000); // +15 s: falha
  await avancar(15000); // +15 s: limite
  assert.deepEqual(vezes, [13000, 15000, 19000, 27000, 42000, 57000]);
  assert.equal(agenda.falhas, 6);
  resultado = 'ok';
  await avancar(15000); // 72000: sucesso
  await avancar(3000); // volta aos 3 s
  assert.deepEqual(vezes.slice(6), [72000, 75000]);
  agenda.avisoLigado = true;
  await avancar(3000); // 78000: com o aviso ligado, a próxima fica para 20 s
  await avancar(19999);
  assert.deepEqual(vezes.slice(8), [78000]);
  await avancar(1);
  assert.deepEqual(vezes.slice(8), [78000, 98000]);
  agenda.agora(0);
  await avancar(0);
  assert.deepEqual(vezes.slice(10), [98000], '"agora" busca na hora');
  resultado = 'nada'; // ninguém informou o resultado: a agenda segue sozinha
  agenda.agora(0);
  await avancar(0);
  await avancar(20000);
  assert.equal(vezes.length, 13);
  agenda.parar();
  await avancar(60000);
  assert.equal(vezes.length, 13, 'parada não busca mais');
});

/* Revisão, achado 1: o resultado de uma busca que termina no meio não pode trocar a busca urgente
   pedida pelo "mudou" (40 ms) pela reserva de 20 s */
test('agenda: busca urgente pendente não é trocada por sucesso() nem falha(); depois dela, a agenda segue normal', () => {
  const marcados = [];
  let vivo = null;
  const rodar = () => { const t = vivo; vivo = null; t.f(); };
  const relogio = { definir: (f, ms) => { const t = { f, ms }; marcados.push(t); vivo = t; return t; }, cancelar: (t) => { if (vivo === t) vivo = null; } };
  const ag = R.criarAgenda({ executar: () => {}, relogio, sorteio: () => 0.5 });
  ag.avisoLigado = true;
  ag.agora(40); // antes de iniciar: nada
  assert.equal(vivo, null);
  ag.iniciar();
  assert.equal(vivo.ms, 20000);
  ag.agora(40); // "mudou" chegou
  assert.equal(vivo.ms, 40);
  assert.equal(ag.urgente, true);
  ag.sucesso(); // a busca que já estava no ar terminou antes dos 40 ms
  assert.equal(vivo.ms, 40, 'a busca pedida pelo aviso continua marcada');
  ag.falha();
  assert.equal(vivo.ms, 40, 'nem a falha troca');
  ag.agora(0); // outro pedido urgente: vale o mais recente
  assert.equal(vivo.ms, 0);
  rodar(); // a busca urgente saiu: a marca é limpa
  assert.equal(ag.urgente, false);
  ag.sucesso();
  assert.equal(vivo.ms, 20000, 'sem urgência pendente, a agenda volta ao normal');
  ag.parar();
  assert.equal(ag.urgente, false);
});

test('vigia do aviso: recria quando fecha de vez ou fica mudo por mais de 45 s', () => {
  assert.equal(R.avisoPrecisaRecriar({ estado: 2, ultimoSinal: 1000, agora: 1000 }), true, 'fechada (2 = CLOSED)');
  assert.equal(R.avisoPrecisaRecriar({ estado: 1, ultimoSinal: 0, agora: 45000 }), false);
  assert.equal(R.avisoPrecisaRecriar({ estado: 1, ultimoSinal: 0, agora: 45001 }), true, 'muda por mais de 45 s');
  assert.equal(R.avisoPrecisaRecriar({ estado: 0, ultimoSinal: 0, agora: 20000 }), false, 'conectando');
});

test('rotas críticas: busca rápida antes de enviar quando a conexão está caída', () => {
  const criticas = [
    ['POST', '/pedidos'], ['POST', '/pedidos/1001/pagar'], ['POST', '/pedidos/1001/entregar'], ['POST', '/pedidos/1001/avancar'],
    ['POST', '/pedidos/1001/cancelar'], ['POST', '/pedidos/sair'], ['POST', '/comandas/lancar'], ['POST', '/comandas/4/fechar'],
    ['POST', '/comandas/4/cancelar'], ['POST', '/comandas/4/rodadas/0/cancelar'], ['POST', '/caixa/abrir'], ['POST', '/caixa/fechar'],
    ['POST', '/convenios/62999990000/receber'], ['POST', '/convenios/62999990000/estornar'], ['POST', '/financeiro/movimentos'],
    ['POST', '/financeiro/movimentos/9/cancelar'], ['POST', '/financeiro/repasses'], ['POST', '/frente/vender'], ['POST', '/frente/desfazer'],
    /* Revisão: também */
    ['POST', '/caixa/juntar'], ['POST', '/caixa/redividir'], ['POST', '/pedidos/1001/ajuste'], ['POST', '/pedidos/1001/editar'],
    ['POST', '/comandas/4/rodadas/0/itens/1/tirar'], ['POST', '/frente/acrescentar'], ['POST', '/financeiro/sessoes/12/ajustar'],
    ['PUT', '/financeiro/movimentos/9'],
    ['POST', '/pedidos/1001/pagar?x=1'],
  ];
  for (const [m, u] of criticas) assert.equal(R.rotaCritica(m, u), true, `${m} ${u}`);
  const comuns = [
    ['GET', '/pedidos/1001/pagar'], ['POST', '/comandas/conta'], ['POST', '/cliente/entrar'], ['PUT', '/cardapio'],
    ['POST', '/loja/aberta'], ['POST', '/frente/reservar'], ['POST', '/frente/liberar'], [undefined, '/pedidos'],
    ['POST', '/financeiro/movimentos/9/anexos'], ['GET', '/financeiro/movimentos/9'],
  ];
  for (const [m, u] of comuns) assert.equal(R.rotaCritica(m, u), false, `${m} ${u}`);
});

test('textos da faixa e das mensagens: tom do guia de linguagem, sem exclamação', () => {
  const h = new Date(2026, 11, 6, 19, 40).getTime();
  assert.deepEqual(R.textoFaixa('instavel', h), { texto: 'Conexão instável. Tentando novamente… Última atualização às 19:40.', botao: null });
  assert.deepEqual(R.textoFaixa('sem', h), { texto: 'Sem conexão. As informações podem estar desatualizadas desde 19:40.', botao: 'Tentar agora' });
  assert.deepEqual(R.textoFaixa('restabelecida', h), { texto: 'Conexão restabelecida. Informações atualizadas às 19:40.', botao: null });
  assert.deepEqual(R.textoFaixa('versao', h), { texto: 'Nova versão do sistema. Toque para atualizar.', botao: 'Atualizar' });
  assert.deepEqual(R.textoFaixa('versao', h, { toque: false }), { texto: 'Nova versão do sistema. Atualize a página.', botao: 'Atualizar' }, 'painel no computador');
  assert.equal(R.MENSAGENS.semInternet, 'Sem conexão com a internet. Nada foi enviado. Confira a rede e tente novamente.');
  assert.equal(R.MENSAGENS.semResposta, 'Sem resposta do servidor. A operação pode ter sido registrada. Confira a tela antes de repetir.');
  for (const texto of [...Object.values(R.MENSAGENS), ...['instavel', 'sem', 'restabelecida', 'versao'].map((s) => R.textoFaixa(s, h).texto)]) {
    assert.ok(!texto.includes('!'), `sem exclamação: ${texto}`);
  }
});
