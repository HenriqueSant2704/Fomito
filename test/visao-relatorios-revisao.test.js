// Visão geral e Relatórios: os casos da revisão independente de 07/12 (o parecer "não pronto"), com o servidor de verdade.
//   1. mesa liberada sem conta conta o valor dos itens em Cancelados (o total da mesa vira 0 ao liberar)
//   2. o cancelado vale o que foi cobrado (venda da Frente cobrada R$ 20 e desfeita = R$ 20)
//   3. a venda no convênio fica no dia em que foi feita, mesmo com o caixa juntado
//   4. a quantidade de descontos de Vendas é a do relatório Descontos (inclui o desconto do recebimento do convênio)
//   5. Exportar › A receber leva os convênios
//   6 e 7. a Visão geral não manda o "por forma"; a linha do desconto devolvido não leva o telefone
//   8 a 11. desempenho: cada período lido uma vez, a rota guarda por 30 s (e joga fora no aviso), Vendas até 366 dias
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');
const { prepararFrente, chave, vaiFalhar } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });
const ADMIN = { usuario: 'dono', nome: 'Dono', perfil: 'admin' };
const GIL = { usuario: 'gil', nome: 'Gil', perfil: 'garcom' };
const c2 = (v) => Math.round(Number(v) * 100);

test('Visão geral e Relatórios: correções da revisão', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const rel = require('../src/caixa/relatorios');
  const exp = require('../src/caixa/relatorios-exportar');
  const vendas = require('../src/caixa/vendas');
  const vgMod = require('../src/visao-geral');
  const { visaoGeral } = vgMod;
  const { somarDias } = require('../src/caixa/dinheiro');
  const { bebida, lanche, restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  await abrirGaveta(s, 0);
  const hoje = (await visaoGeral({ periodo: 'hoje' }, ADMIN)).periodo.de;
  const cancelados = async () => (await visaoGeral({ periodo: 'hoje' }, ADMIN)).numeros.cancelados;
  /* "Hoje" de verdade: os Relatórios contam pelo dia da loja, como a Visão geral (madrugada: teste no fim do arquivo) */
  const P = { periodo: 'hoje' };

  await t.test('1. mesa liberada sem conta: Cancelados com o valor dos itens', async () => {
    await s.lancarNaComanda(7, [{ id: lanche.id, qtd: 2 }], { nome: 'Mesa', por: 'garcom', quem: 'Gil', usuario: GIL });
    const antes = await cancelados();
    await s.cancelarComanda(7, { motivo: 'cliente foi embora' }, 'Dono');
    const { rows: [m] } = await db.query("SELECT total FROM comandas WHERE mesa = 7 AND dados ? 'cancelada'");
    assert.equal(Number(m.total), 0, 'ao liberar, o total da mesa vira 0');
    const depois = await cancelados();
    assert.equal(depois.qtd, antes.qtd + 1);
    assert.equal(depois.valor - antes.valor, 2 * c2(lanche.preco), 'os dois lanches que saíram');
  });

  await t.test('2. venda com desconto desfeita: Cancelados com o valor cobrado', async () => {
    const antes = await cancelados();
    const v = await s.venderNaFrente({ itens: [{ id: bebida.id, qtd: 3 }], pagamentos: [{ forma: 'pix', valor: 20 }], ajuste: { cobrado: 20, motivo: 'promo' }, esperado: 3 * bebida.preco, chave: chave() }, 'Dono', 'admin', ADMIN);
    assert.notEqual(c2(3 * bebida.preco), 2000, 'o preço cheio é outro');
    await s.desfazerVendaFrente(v.num, { motivo: 'errado', hoje: true }, 'Dono', ADMIN);
    const depois = await cancelados();
    assert.equal(depois.valor - antes.valor, 2000, 'R$ 20,00 cobrados, não o preço cheio');
    /* Equipe: o mesmo valor por pessoa */
    const eq = await rel.equipe(P, ADMIN);
    assert.equal(eq.totais.cancelamentos, depois.valor);
    assert.equal(eq.pessoas.find((p) => p.nome === 'Dono').itens.cancelamentos.find((x) => x.num === v.num).valor, 2000);
  });

  await t.test('4. recebimento do convênio com desconto: a mesma quantidade em Vendas e em Descontos', async () => {
    const TEL = '62999995502';
    await s.definirConvenio(TEL, { ativo: true, cpf: '52998224725', limite: 0, diaFechamento: 10, empresa: 'Oficina', nome: 'Carlos' }, 'Dono');
    await s.venderNaFrente({ itens: [{ id: bebida.id, qtd: 2 }], telefone: TEL, pagamentos: [{ forma: 'convenio' }], chave: chave() }, 'Dono', 'admin', ADMIN);
    const dev = (await s.extratoConvenio(TEL)).devido;
    await s.receberConvenio(TEL, { valor: Math.round(c2(dev) - 100) / 100, forma: 'pix', desconto: { motivo: 'acerto' }, chave: chave() }, 'Dono', 'admin', ADMIN);
    const v = await rel.vendas(P, ADMIN);
    const d = await rel.descontos(P, ADMIN);
    assert.equal(v.totais.descontos, d.totais.descontos);
    assert.equal(v.totais.qtdDescontos, d.totais.qtdDescontos);
    assert.ok(d.totais.qtdDescontos >= 1);
    assert.equal(v.totais.qtdAcrescimos, d.totais.qtdAMais);
    assert.equal(v.totais.acrescimos, d.totais.aMais);
    assert.equal((await visaoGeral({ periodo: 'hoje' }, ADMIN)).numeros.descontos, d.totais.descontos);
  });

  await t.test('5. Exportar › A receber: os convênios, como na tela (só para quem vê Convênios)', async () => {
    await s.venderNaFrente({ itens: [{ id: bebida.id, qtd: 1 }], telefone: '62999995502', pagamentos: [{ forma: 'convenio' }], chave: chave() }, 'Dono', 'admin', ADMIN);
    const r = await rel.receber({}, ADMIN);
    assert.ok(r.convenios.lista.length >= 1);
    const csv = (await exp.csv('receber', {}, ADMIN)).conteudo;
    assert.match(csv, /Convênios em aberto/);
    assert.match(csv, /Carlos/);
    const pdf = await exp.pdf('receber', {}, ADMIN);
    assert.match(pdf.conteudo, /Convênios em aberto/);
    const semConv = { usuario: 'geo', nome: 'Geo', perfil: 'atendente', perfilId: 9, permissoes: ['tela.relatorios', 'caixa.saldos', 'exportar'] };
    assert.doesNotMatch((await exp.csv('receber', {}, semConv)).conteudo, /Convênios em aberto/);
  });

  await t.test('6. a Visão geral não manda o "por forma"; 7. a linha do desconto devolvido não leva o telefone', async () => {
    const r = await visaoGeral({ periodo: 'hoje' }, ADMIN);
    assert.equal(r.numeros.porForma, undefined);
    assert.equal(r.comparacao.porForma, undefined);
    /* Desconto devolvido: tirar a compra de um convênio quitado com desconto */
    const TEL = '62999995504';
    await s.definirConvenio(TEL, { ativo: true, cpf: '52998224725', limite: 0, diaFechamento: 10, empresa: '', nome: 'Duda' }, 'Dono');
    const a = await s.venderNaFrente({ itens: [{ id: bebida.id, qtd: 1 }], telefone: TEL, pagamentos: [{ forma: 'convenio' }], chave: chave() }, 'Dono', 'admin', ADMIN);
    await s.venderNaFrente({ itens: [{ id: bebida.id, qtd: 2 }], telefone: TEL, pagamentos: [{ forma: 'convenio' }], chave: chave() }, 'Dono', 'admin', ADMIN);
    const dev = (await s.extratoConvenio(TEL)).devido;
    await s.receberConvenio(TEL, { valor: Math.round(c2(dev) - 300) / 100, forma: 'pix', desconto: { motivo: 'acerto' }, chave: chave() }, 'Dono', 'admin', ADMIN);
    await s.estornarConvenio(TEL, { num: a.num, motivo: 'lançado errado' }, 'Dono');
    const d = await rel.descontos(P, ADMIN);
    const linha = d.lista.find((x) => x.devolvido);
    assert.ok(linha, 'a linha do desconto devolvido');
    assert.equal(linha.telefone, undefined, 'sem o telefone do cliente');
    assert.doesNotMatch(JSON.stringify(d.lista), new RegExp(TEL));
  });

  await t.test('8. cada período é lido uma vez (Hoje lê o mesmo que Ontem, com o corte "até agora" em memória)', async () => {
    const orig = vendas.carregar;
    const lidos = [];
    vendas.carregar = (p, ...r) => { lidos.push(`${p.de}:${p.ate}`); return orig(p, ...r); };
    try {
      for (const periodo of ['hoje', 'ontem', '7dias', '30dias']) {
        lidos.length = 0;
        await vgMod.visaoGeral({ periodo }, ADMIN);
        assert.equal(lidos.length, 2, `${periodo}: o período e o de comparação, uma leitura cada (${lidos})`);
        assert.equal(new Set(lidos).size, 2);
      }
    } finally { vendas.carregar = orig; }
    /* O mesmo resultado do corte feito com uma leitura própria */
    const p = { de: hoje, ate: hoje };
    const b = await vendas.carregar(p);
    assert.deepEqual(vendas.calcular(b, { ateMinuto: 600 }).numeros.total, (await vendas.doPeriodo(p, { ateMinuto: 600 })).numeros.total);
  });

  await t.test('10. a rota guarda a Visão geral por 30 s e joga fora quando chega um aviso de mudança', async () => {
    const avisos = require('../src/avisos');
    const a = await vgMod.visaoGeralGuardada({ periodo: '7dias' }, ADMIN);
    const b = await vgMod.visaoGeralGuardada({ periodo: '7dias' }, ADMIN);
    assert.equal(a.grafico, b.grafico, 'o mesmo resultado guardado');
    avisos.avisarMudanca();
    const c = await vgMod.visaoGeralGuardada({ periodo: '7dias' }, ADMIN);
    assert.notEqual(c.grafico, a.grafico, 'depois do aviso, lê de novo');
    assert.equal(vgMod.GUARDA, 30000);
    /* Os convênios dependem de quem pede */
    assert.equal((await vgMod.visaoGeralGuardada({ periodo: '7dias' }, { usuario: 'x', nome: 'X', perfil: 'atendente', permissoes: ['tela.visao_geral'] })).convenios, null);
  });

  await t.test('11. Relatórios › Vendas, a lista e a Equipe: até 366 dias', async () => {
    const longe = { periodo: 'personalizado', de: somarDias(hoje, -400), ate: hoje };
    for (const tipo of ['vendas', 'equipe']) await vaiFalhar(() => rel[tipo](longe, ADMIN), 400);
    await vaiFalhar(() => rel.lista({ ...longe, forma: 'pix' }, ADMIN), 400);
    const ano = await rel.vendas({ periodo: 'personalizado', de: somarDias(hoje, -365), ate: hoje }, ADMIN);
    assert.equal(ano.porDia.length, 366);
    assert.equal(ano.porDia.reduce((x, d) => x + d.valor, 0), ano.totais.vendas, 'o agrupamento por dia soma o total');
  });
});

test('Visão geral: 3. caixa juntado: a venda no convênio continua no dia em que foi feita', { skip: pular }, async (t) => {
  const db2 = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const rel = require('../src/caixa/relatorios');
  const { visaoGeral } = require('../src/visao-geral');
  const { somarDias } = require('../src/caixa/dinheiro');
  const p2 = await prepararFrente(db2, loja);
  t.after(p2.restaurar);
  await abrirGaveta(s, 0);
  const hoje = (await visaoGeral({ periodo: 'hoje' }, ADMIN)).periodo.de;
  {
    const TEL = '62999995503';
    await s.definirConvenio(TEL, { ativo: true, cpf: '52998224725', limite: 0, diaFechamento: 10, empresa: 'X', nome: 'Carlos' }, 'Dono');
    await s.venderNaFrente({ itens: [{ id: p2.bebida.id, qtd: 1 }], telefone: TEL, pagamentos: [{ forma: 'convenio' }], chave: chave() }, 'Dono', 'admin', ADMIN);
    await s.venderNaFrente({ itens: [{ id: p2.bebida.id, qtd: 2 }], pagamentos: [{ forma: 'pix', valor: 2 * p2.bebida.preco }], esperado: 2 * p2.bebida.preco, chave: chave() }, 'Dono', 'admin', ADMIN);
    /* As duas vendas foram ontem: o turno, a sessão, os lançamentos e a hora da venda no convênio voltam um dia */
    const ontem = somarDias(hoje, -1);
    await db2.query("UPDATE caixas SET dados = dados || jsonb_build_object('dia', $1::text, 'dias', jsonb_build_array($1::text)), aberto_em = aberto_em - interval '1 day' WHERE aberto", [ontem]);
    await db2.query("UPDATE caixa_sessoes SET dados = dados || jsonb_build_object('dia', $1::text, 'dias', jsonb_build_array($1::text)) WHERE aberta", [ontem]);
    await db2.query('UPDATE caixa_movimentos SET data = $1', [ontem]);
    await db2.query("UPDATE pedidos SET dados = jsonb_set(dados, '{pagamentoConvenio,hora}', to_jsonb((dados->'pagamentoConvenio'->>'hora')::bigint - 86400000)) WHERE dados ? 'pagamentoConvenio'");
    const total = (x) => x.numeros.faturamento;
    const antes = await visaoGeral({ periodo: 'ontem' }, ADMIN);
    assert.equal(total(antes), c2(3 * p2.bebida.preco), 'ontem: a venda no convênio e a no Pix');
    await s.juntarCaixa('Dono');
    const o = await visaoGeral({ periodo: 'ontem' }, ADMIN);
    const h = await visaoGeral({ periodo: 'hoje' }, ADMIN);
    assert.equal(total(o), total(antes), 'depois de juntar, ontem continua com as duas');
    assert.equal(total(h), 0, 'e hoje não ganha a do convênio');
    const ov = await rel.vendas({ periodo: 'personalizado', de: ontem, ate: ontem }, ADMIN);
    assert.equal(ov.formas.find((f) => f.forma === 'convenio')?.valor, c2(p2.bebida.preco));
  }
});

/* Madrugada (2ª conferência da revisão, 07/12): entre a meia-noite e a virada do dia da loja (sem horário, às 5h), "Hoje"
   nos Relatórios, nas Movimentações, nos Fechamentos e na Visão geral é o mesmo dia, com os mesmos valores (o dia do caixa
   aberto). Depois da virada, todos mostram o dia novo. */
test('madrugada: Hoje nos Relatórios, em Movimentações e na Visão geral é o dia da loja', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const rel = require('../src/caixa/relatorios');
  const mov = require('../src/caixa/movimentos');
  const revisao = require('../src/caixa/revisao');
  const turno = require('../src/turno');
  const din = require('../src/caixa/dinheiro');
  const { visaoGeral } = require('../src/visao-geral');
  const { bebida, restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  await abrirGaveta(s, 0);
  await s.venderNaFrente({ itens: [{ id: bebida.id, qtd: 2 }], pagamentos: [{ forma: 'pix', valor: 2 * bebida.preco }], esperado: 2 * bebida.preco, chave: chave() }, 'Dono', 'admin', ADMIN);
  const { rows: [{ data: diaCaixa }] } = await db.query("SELECT DISTINCT data::text AS data FROM caixa_movimentos WHERE origem = 'venda'");
  const valor = c2(2 * bebida.preco);
  assert.equal(turno.virada(), 5 * 60, 'sem horário na loja, o dia vira às 5h');
  const seguinte = din.somarDias(diaCaixa, 1);
  const emTodos = async () => {
    const rv = await rel.vendas({ periodo: 'hoje' }, ADMIN);
    const rf = await rel.formas({ periodo: 'hoje' }, ADMIN);
    const m = await mov.listar({ periodo: 'hoje' }, ADMIN);
    const fe = await revisao.listar({ periodo: 'hoje' }, ADMIN);
    const vg = await visaoGeral({ periodo: 'hoje' }, ADMIN);
    const sete = await rel.vendas({ periodo: '7dias' }, ADMIN);
    const mes = din.periodo({ periodo: 'mes' });
    return { rv, rf, m, fe, vg, sete, mes, sit: turno.situacao((await db.query('SELECT dados FROM caixas WHERE aberto')).rows[0]?.dados) };
  };
  const relogio = async (iso, fn) => {
    t.mock.timers.enable({ apis: ['Date'], now: new Date(iso).getTime() });
    try { return await fn(); } finally { t.mock.timers.reset(); }
  };

  /* 00:30 do dia seguinte: antes da virada, ainda é o dia do caixa */
  const a = await relogio(`${seguinte}T00:30:00-03:00`, emTodos);
  assert.equal(din.dia(new Date(`${seguinte}T00:30:00-03:00`)), seguinte, 'o relógio já está no dia seguinte');
  for (const [nome, p] of [['Relatórios › Vendas', a.rv.periodo], ['Relatórios › Caixa', a.rf.periodo], ['Movimentações', a.m.periodo], ['Fechamentos', a.fe.periodo], ['Visão geral', a.vg.periodo]]) {
    assert.deepEqual([p.de, p.ate], [diaCaixa, diaCaixa], `${nome}: Hoje é o dia da loja`);
  }
  assert.equal(a.sit.hoje, diaCaixa, 'o caixa também');
  assert.equal(a.rv.totais.vendas, valor);
  assert.equal(a.vg.numeros.faturamento, valor, 'a Visão geral, o mesmo valor');
  assert.ok(a.rf.formas.some((f) => f.forma === 'pix' && f.valor === valor), 'Relatórios › Caixa: a entrada em Pix');
  assert.ok(a.m.itens.some((x) => x.origem === 'venda'), 'Movimentações: a venda aparece');
  assert.equal(a.sete.periodo.ate, diaCaixa, '7 dias termina no dia da loja');
  assert.equal(a.sete.periodo.de, din.somarDias(diaCaixa, -6));
  assert.equal(a.mes.ate, diaCaixa, 'Este mês termina no dia da loja');

  /* 06:00: depois da virada, todos no dia novo (sem vendas) */
  const b = await relogio(`${seguinte}T06:00:00-03:00`, emTodos);
  for (const [nome, p] of [['Relatórios › Vendas', b.rv.periodo], ['Relatórios › Caixa', b.rf.periodo], ['Movimentações', b.m.periodo], ['Fechamentos', b.fe.periodo], ['Visão geral', b.vg.periodo]]) {
    assert.deepEqual([p.de, p.ate], [seguinte, seguinte], `${nome}: depois da virada, o dia novo`);
  }
  assert.equal(b.sit.hoje, seguinte);
  assert.equal(b.rv.totais.vendas, 0);
  assert.equal(b.vg.numeros.faturamento, 0);
  assert.equal(b.m.itens.length, 0);
});
