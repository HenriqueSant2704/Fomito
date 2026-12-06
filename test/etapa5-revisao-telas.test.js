// Etapa 5 · lote 9c: os cenários da revisão independente dos lotes 3b a 9 (formas nas telas), com o comportamento corrigido.
//   F1 · correção na MESMA forma depois de desligá-la: a lista dos caixas (Entra no caixa) traz a forma desligada e a tela
//        aceita o que o servidor aceita; pagamento novo nela continua recusado;
//   F2 · na subida, o que a versão anterior fez nos caixas entra no cadastro (caixa criado/reativado entra nas formas do que
//        recebe; desativado sai delas); nos caixas que o cadastro conhece, o cadastro continua mandando;
//   F3 · salvarForma x pagamento em andamento no mesmo caixa: sem deadlock (travas por linha) e uma nova tentativa no 40P01;
//   P3 · "Pago no app" numa correção só em pedido lançado pela loja no painel;
//   P4 · forma no cardápio online precisa valer na entrega e na retirada (balcão);
//   convênio: Configurações não liga, desliga nem muda os canais dele.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pagamentosAbertos, ADMIN, pular } = require('./ajuda-banco');
const { vaiFalhar } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const idDo = async (db, papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;

test('lote 9c: formas nas telas (revisão dos lotes 3b a 9)', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const formas = require('../src/formas');
  const ponte = require('../src/caixa/ponte');
  const CR = require('../public/compartilhado/js/caixas-receber.js');
  const maq = await idDo(db, 'maquininha');
  const gaveta = await idDo(db, 'gaveta');
  await abrirGaveta(s, 0);

  await t.test('F1. correção na mesma forma depois de desligar: a tela e o servidor aceitam; pagamento novo não', async () => {
    await s.vendaRapida({ descricao: 'Refri', forma: 'credito', valor: 20 }, 'Ana');
    const m = (await pagamentosAbertos(db)).slice(-1)[0];
    assert.equal(m.forma, 'credito');
    const fc = await formas.porCodigo('credito');
    await formas.salvarForma('credito', { nome: fc.nome, ativa: false }, ADMIN);
    try {
      const lista = await ponte.caixasParaReceber();
      assert.ok(lista.find((k) => k.id === maq).formas.includes('credito'), 'a forma desligada continua na lista do caixa');
      const escolhido = CR.acertar(m.caixa, 'credito', m.por, lista);
      assert.equal(escolhido, m.caixa, 'começa no caixa em que entrou');
      assert.equal(CR.problema('credito', escolhido, m.por, lista), null, 'janelaCorrigir não bloqueia mais');
      await s.corrigirMovimento(m.id, { forma: 'credito', valor: 18, caixa: m.caixa }, { motivo: 'era 18' }, 'Dono', 'admin');
      assert.equal((await pagamentosAbertos(db)).find((x) => x.id === m.id).valor, 18);
      await vaiFalhar(() => s.vendaRapida({ descricao: 'Refri', forma: 'credito', valor: 5 }, 'Ana'), 400,
        /^A forma Cartão de crédito está desligada\. Atualize a página e escolha outra forma de pagamento\.$/);
    } finally {
      await formas.salvarForma('credito', { nome: fc.nome, ativa: true }, ADMIN);
    }
  });

  await t.test('P3. "Pago no app" na correção: só em pedido lançado pela loja no painel', async () => {
    await db.query("UPDATE formas_pagamento SET ativa = true, caixas = $1 WHERE codigo = 'app'", [[gaveta]]);
    formas.invalidar();
    const pedido = async (dados) => (await db.query("INSERT INTO pedidos (modo, status, dados, total) VALUES ('local', 'preparo', $1, 20) RETURNING num",
      [{ modo: 'local', itens: [], pag: 'pix', ...dados }])).rows[0].num;
    const doCardapio = await pedido({ cliente: 'Íris' });
    await s.pagarPedido(doCardapio, { forma: 'pix', esperado: 20 }, 'Ana');
    const m1 = (await pagamentosAbertos(db)).slice(-1)[0];
    assert.equal(m1.antecipado, true);
    await vaiFalhar(() => s.corrigirMovimento(m1.id, { forma: 'app' }, { motivo: 'era app' }, 'Ana', 'atendente'), 400,
      /^Pago no app só vale para pedidos de outros apps lançados pela loja no painel\.$/);
    const doPainel = await pedido({ cliente: 'App', painel: true });
    await s.pagarPedido(doPainel, { forma: 'pix', esperado: 20 }, 'Ana');
    const m2 = (await pagamentosAbertos(db)).slice(-1)[0];
    await s.corrigirMovimento(m2.id, { forma: 'app', caixa: gaveta }, { motivo: 'era app' }, 'Ana', 'atendente');
    assert.equal((await pagamentosAbertos(db)).find((x) => x.id === m2.id).forma, 'app');
    await db.query("UPDATE formas_pagamento SET ativa = false, caixas = '{}' WHERE codigo = 'app'");
    formas.invalidar();
  });

  await t.test('P4. cardápio online só com entrega e retirada; convênio controlado em Convênios', async () => {
    const pix = await formas.porCodigo('pix');
    const msg = /^Para aparecer no cardápio online a forma precisa valer também na entrega e na retirada\.$/;
    await vaiFalhar(() => formas.salvarForma('pix', { nome: pix.nome, canais: ['online', 'mesa'] }, ADMIN), 400, msg);
    await vaiFalhar(() => formas.salvarForma('pix', { nome: pix.nome, canais: ['online', 'entrega'] }, ADMIN), 400, msg);
    await vaiFalhar(() => formas.salvarForma(null, { nome: 'Pix 2', tipo: 'pix', canais: ['online', 'balcao'] }, ADMIN), 400, msg);
    assert.deepEqual((await formas.salvarForma('pix', { nome: pix.nome, canais: ['online', 'entrega', 'balcao'] }, ADMIN)).canais, ['online', 'entrega', 'balcao']);
    assert.deepEqual((await formas.salvarForma('pix', { nome: pix.nome, canais: ['balcao', 'mesa'] }, ADMIN)).canais, ['balcao', 'mesa'], 'sem o online, qualquer canal');
    await formas.salvarForma('pix', { nome: pix.nome, canais: pix.canais }, ADMIN);
    const conv = await formas.porCodigo('convenio');
    const depois = await formas.salvarForma('convenio', { nome: 'Convênio da empresa', ativa: false, canais: ['mesa'] }, ADMIN);
    assert.deepEqual([depois.nome, depois.ativa, depois.canais], ['Convênio da empresa', conv.ativa, conv.canais], 'só o nome muda');
    await formas.salvarForma('convenio', { nome: conv.nome }, ADMIN);
  });

  await t.test('F2. subida depois da versão anterior: caixa criado ou reativado entra nas formas; desativado sai', async () => {
    const banco = await idDo(db, 'banco');
    /* A versão anterior não conhece formas_pagamento: cria um caixa pelo "recebe", desativa o banco e muda o "recebe" da maquininha */
    const { rows: [{ id: c2 }] } = await db.query("INSERT INTO caixa_contas (nome, tipo, recebe, ordem, controla_sessao) VALUES ('Caixa 2', 'dinheiro_fisico', '{dinheiro,cartao,pix}', 7, false) RETURNING id");
    await db.query('UPDATE formas_pagamento SET caixa_padrao = $1 WHERE codigo = $2', [banco, 'pix']);
    await db.query('UPDATE caixa_contas SET ativo = false WHERE id = $1', [banco]);
    await db.query("UPDATE caixa_contas SET recebe = '{cartao,pix}' WHERE id = $1", [maq]);
    formas.invalidar();
    await formas.preparar(); // volta para a versão nova
    const recebe = async (id) => (await db.query('SELECT recebe FROM caixa_contas WHERE id = $1', [id])).rows[0].recebe;
    assert.deepEqual(await recebe(c2), ['dinheiro', 'cartao', 'pix'], 'o "recebe" do caixa criado pela versão anterior fica');
    for (const codigo of ['dinheiro', 'credito', 'debito', 'pix']) assert.ok((await formas.porCodigo(codigo)).caixas.includes(c2), `Caixa 2 em ${codigo}`);
    for (const codigo of ['vale', 'app', 'convenio']) assert.ok(!(await formas.porCodigo(codigo)).caixas.includes(c2), `Caixa 2 fora de ${codigo}`);
    const pix = await formas.porCodigo('pix');
    assert.ok(!pix.caixas.includes(banco), 'o caixa desativado saiu da lista do Pix');
    assert.equal(pix.caixaPadrao, null, 'era o padrão: o Pix volta a "Caixa de quem recebe"');
    assert.deepEqual(await recebe(maq), ['cartao'], 'no caixa que o cadastro conhece, o cadastro manda');
    const lista = await ponte.caixasParaReceber();
    assert.equal(CR.problema('pix', CR.acertar(null, 'pix', 'Ana', lista), 'Ana', lista), null, 'o Pix continua com caixa (o Caixa 2)');

    /* A versão anterior reativa o banco (o "recebe" dele ficou como estava): ele volta para as formas do que recebe */
    await db.query('UPDATE caixa_contas SET ativo = true WHERE id = $1', [banco]);
    formas.invalidar();
    await formas.preparar();
    assert.ok((await formas.porCodigo('pix')).caixas.includes(banco), 'reativado: de volta ao Pix');
    assert.ok(!(await formas.porCodigo('credito')).caixas.includes(banco));
    assert.deepEqual(await recebe(banco), ['pix']);

    /* Subir de novo não muda nada */
    const antes = (await db.query('SELECT codigo, caixas, caixa_padrao, atualizado_em FROM formas_pagamento ORDER BY id')).rows;
    formas.invalidar();
    await formas.preparar();
    assert.deepEqual((await db.query('SELECT codigo, caixas, caixa_padrao, atualizado_em FROM formas_pagamento ORDER BY id')).rows, antes);
  });
});

test('lote 9c: salvarForma não trava com um pagamento em andamento no mesmo caixa (F3)', { skip: pular }, async () => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const formas = require('../src/formas');
  const x = await idDo(db, 'banco'); // recebe só Pix
  const t1 = await db.pool.connect();
  let erro1 = null;
  let erro2 = null;
  let salvar;
  try {
    await t1.query('BEGIN');
    await t1.query('SELECT * FROM caixa_contas WHERE id = $1 FOR UPDATE', [x]); // mov.travarCaixa
    /* O dono põe o Débito também na Conta Pix / Banco: o "recebe" dela muda (pix → pix, cartao) */
    const d = await formas.porCodigo('debito');
    salvar = formas.salvarForma('debito', { nome: d.nome, caixas: [...d.caixas, x] }, ADMIN).catch((e) => { erro2 = e; });
    await new Promise((ok) => setTimeout(ok, 300)); // a edição espera a linha do caixa
    await t1.query('UPDATE caixa_contas SET saldo = saldo + 100 WHERE id = $1', [x]).catch((e) => { erro1 = e; }); // mov.gravar
    await t1.query(erro1 ? 'ROLLBACK' : 'COMMIT');
    const fim = await Promise.race([salvar.then(() => 'ok'), new Promise((ok) => setTimeout(() => ok('parado'), 5000))]);
    assert.equal(fim, 'ok', 'a edição terminou depois do pagamento');
  } finally { t1.release(); }
  assert.equal(erro1, null, 'o pagamento gravou');
  assert.equal(erro2, null, 'a edição gravou');
  assert.ok((await formas.porCodigo('debito')).caixas.includes(x));
  const { rows: [k] } = await db.query('SELECT recebe, saldo::int AS saldo FROM caixa_contas WHERE id = $1', [x]);
  assert.deepEqual(k.recebe, ['pix', 'cartao']);
  assert.equal(k.saldo, 100);
});

test('lote 9c: deadlock (40P01) na edição de uma forma: uma nova tentativa, sem gravar nada na que falhou', { skip: pular }, async () => {
  await zerar();
  await require('../src/loja').carregar();
  const db = require('../src/db');
  const formas = require('../src/formas');
  const real = db.tx;
  let chamadas = 0;
  const deadlock = () => Object.assign(new Error('deadlock detected'), { code: '40P01' });
  try {
    db.tx = async (fn) => { chamadas += 1; if (chamadas === 1) return real(async (c) => { await fn(c); throw deadlock(); }); return real(fn); };
    const d = await formas.porCodigo('debito');
    const salvo = await formas.salvarForma('debito', { nome: 'Débito 2' }, ADMIN);
    assert.equal(salvo.nome, 'Débito 2');
    assert.equal(chamadas, 2, 'tentou de novo uma vez');
    const { rows } = await db.query("SELECT count(*)::int AS n FROM caixa_auditoria WHERE alvo = 'forma' AND alvo_id = 'debito'");
    assert.equal(rows[0].n, 1, 'a tentativa desfeita não deixou auditoria');
    chamadas = 0;
    db.tx = async (fn) => { chamadas += 1; return real(async (c) => { await fn(c); throw deadlock(); }); };
    await assert.rejects(formas.salvarForma('debito', { nome: d.nome }, ADMIN), (e) => e.code === '40P01');
    assert.equal(chamadas, 2, 'só uma nova tentativa');
  } finally { db.tx = real; }
  formas.invalidar();
  assert.equal((await formas.porCodigo('debito')).nome, 'Débito 2');
});
