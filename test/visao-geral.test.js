// Visão geral redesenhada (07/12, decisão do dono): GET /api/visao-geral (src/visao-geral.js e src/caixa/vendas.js).
//   • Os números batem com o caixa no mesmo período: Total de vendas, por forma, descontos (com as correções) e serviço,
//     e com Relatórios › Vendas e os relatórios de descontos e de serviço.
//   • Canais em R$ (Entrega, Retirada, Mesa, Frente de caixa) somam o faturamento; cancelados à parte.
//   • Comparação: Hoje × o mesmo dia da semana passada até a mesma hora; 7 dias × os 7 anteriores; 30 × os 30 anteriores.
//   • "Fechamento chegou" dos convênios só para quem vê Convênios; a rota só com a Visão geral.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pagamentosAbertos, pular } = require('./ajuda-banco');
if (!pular) require('./ajuda-servir').servirAntesDeFechar(require('../src/servicos')); // 12/12: a mesa só fecha servida (ajuda-servir.js)
const { prepararFrente, chave } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });
const ADMIN = { usuario: 'dono', nome: 'Dono', perfil: 'admin' };
const GIL = { usuario: 'gil', nome: 'Gil', perfil: 'garcom' };
const c2 = (v) => Math.round(Number(v) * 100);

test('Visão geral: os números do caixa, canais, cancelados, comparação e alertas', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const contas = require('../public/compartilhado/js/contas-caixa.js');
  const rel = require('../src/caixa/relatorios');
  const { visaoGeral } = require('../src/visao-geral');
  const { somarDias } = require('../src/caixa/dinheiro');
  const { bebida, agua, lanche, restaurar } = await prepararFrente(db, loja);
  const configAntes = structuredClone(loja.obter().config);
  t.after(async () => { await loja.salvarConfigCompleta(configAntes); await restaurar(); });
  await abrirGaveta(s, 0);
  const vg = (periodo = 'hoje', u = ADMIN) => visaoGeral({ periodo }, u);
  const abrirMesa = async (mesa, itens) => {
    await s.lancarNaComanda(mesa, itens, { nome: 'Mesa', por: 'garcom', quem: 'Gil', usuario: GIL });
    return (await db.query('SELECT * FROM comandas WHERE mesa = $1 AND aberta', [mesa])).rows[0];
  };
  const fechar = (mesa, m, pagamentos, extra = {}) => s.fecharComanda(mesa, { pagamentos, esperado: Number(m.total), abertaEm: m.dados.abertaEm, ...extra }, 'Dono', 'admin', ADMIN);

  /* ---------- As vendas do dia ---------- */
  const m3 = await abrirMesa(3, [{ id: bebida.id, qtd: 4 }]);
  await fechar(3, m3, [{ forma: 'pix', valor: Number(m3.total) }]);
  /* Mesa com desconto no fechamento, dividida em duas formas */
  const m4 = await abrirMesa(4, [{ id: lanche.id, qtd: 2 }]);
  const cobrado4 = c2(m4.total) - 300;
  await fechar(4, m4, [{ forma: 'dinheiro', valor: Math.floor(cobrado4 / 2) / 100, recebido: Math.floor(cobrado4 / 2) / 100 }, { forma: 'debito', valor: (cobrado4 - Math.floor(cobrado4 / 2)) / 100 }],
    { pessoas: 2, ajuste: { cobrado: cobrado4 / 100, motivo: 'cliente fiel' } });
  /* Mesa com serviço de 10% */
  await loja.salvarConfigCompleta({ ...loja.obter().config, mesa: { ...loja.obter().config.mesa, servico: { ativo: true, bp: 1000, modo: 'incluso' } } });
  const m5 = await abrirMesa(5, [{ id: bebida.id, qtd: 3 }]);
  const comServico = c2(m5.total) + Math.round(c2(m5.total) / 10);
  const f5 = await s.fecharComanda(5, { pagamentos: [{ forma: 'credito', valor: comServico / 100 }], esperado: comServico / 100, abertaEm: m5.dados.abertaEm }, 'Dono', 'admin', ADMIN);
  await loja.salvarConfigCompleta({ ...loja.obter().config, mesa: configAntes.mesa });
  /* Correção de valor no pagamento da mesa 5 (cortesia de R$ 2,00) */
  const p5 = (await pagamentosAbertos(db)).find((x) => x.comanda === f5.numero);
  await s.corrigirMovimento(p5.id, { valor: (c2(p5.valor) - 200) / 100 }, { motivo: 'cortesia' }, 'Dono', 'admin', ADMIN);
  /* Frente de caixa: venda direta e venda no convênio */
  const frente = await s.venderNaFrente({ chave: chave(), itens: [{ id: agua.id, qtd: 2 }], pagamentos: [{ forma: 'credito', valor: 2 * agua.preco }] }, 'Ana', 'atendente');
  const TEL = '62999995501';
  await s.definirConvenio(TEL, { ativo: true, cpf: '52998224725', limite: 0, diaFechamento: 10, empresa: 'Oficina', nome: 'Carlos' }, 'Dono');
  const conv = await s.venderNaFrente({ itens: [{ id: bebida.id, qtd: 1 }], telefone: TEL, pagamentos: [{ forma: 'convenio' }], chave: chave() }, 'Dono', 'admin', ADMIN);
  /* Retirada paga no balcão */
  const ret = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Rita', itens: [[lanche.id, 1]] }, { equipe: true, por: 'Dono', perfil: 'admin', usuario: ADMIN });
  await s.avancarPedido(ret.num, { de: 'novo' }, 'Dono', 'admin', ADMIN);
  await s.avancarPedido(ret.num, { de: 'preparo' }, 'Dono', 'admin', ADMIN);
  await s.avancarPedido(ret.num, { de: 'pronto', forma: 'pix', esperado: Number(ret.total) }, 'Dono', 'admin', ADMIN);
  /* Entregas pagas antes: uma fica, a outra é cancelada (o estorno sai das vendas e entra nos cancelados) */
  const entrega = { modo: 'entrega', painel: true, itens: [{ id: lanche.id, qtd: 1 }], cliente: 'Maria', telefone: '17999990000', rua: 'Rua A', numero: '10', bairro: 'Centro', pag: 'pix' };
  const totalEntrega = Math.round((lanche.preco + loja.obter().cardapio.lanchonete.taxaEntrega) * 100) / 100;
  const e1 = await s.criarPedido({ ...entrega, pagoAntes: { forma: 'pix', esperado: totalEntrega } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  const e2 = await s.criarPedido({ ...entrega, pagoAntes: { forma: 'dinheiro', recebido: 100 } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
  await s.cancelarPedido(e2.num, 'Ana', 'Cliente desistiu');
  /* Pedido cancelado sem pagamento */
  const semPag = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Zé', itens: [[bebida.id, 1]] }, { equipe: true, por: 'Dono', perfil: 'admin', usuario: ADMIN });
  await s.cancelarPedido(semPag.num, 'Dono', 'Lançado errado');
  /* Venda rápida: fica à parte, como no Total de vendas */
  await s.vendaRapida({ descricao: 'Bala', forma: 'dinheiro', valor: 2, recebido: 2 }, 'Ana');

  const pags = await pagamentosAbertos(db);
  const r = await vg('hoje');
  const n = r.numeros;

  await t.test('bate com o Total de vendas do caixa: faturamento, por forma, descontos e serviço', async () => {
    const total = contas.resumoVendas(pags);
    assert.equal(n.faturamento, c2(total.vendas), 'faturamento = Total de vendas');
    /* Revisão de 07/12: a Visão geral não manda mais o "por forma" (a tela não usa; revela o dinheiro a quem não vê saldos).
       A conta por forma é a mesma de src/caixa/vendas.js, conferida aqui pelo módulo */
    assert.equal(n.porForma, undefined, 'sem o por forma na resposta');
    const porForma = (await require('../src/caixa/vendas').doPeriodo({ de: r.periodo.de, ate: r.periodo.ate })).numeros.porForma;
    for (const [forma, valor] of Object.entries(total.porForma)) assert.equal(porForma[forma]?.valor || 0, c2(valor), `forma ${forma}`);
    assert.ok(porForma.convenio.valor > 0, 'a venda no convênio entra, como no Total de vendas');
    assert.equal(n.descontos, c2(contas.descontosComCorrecoes(pags)), 'descontos = card Total de vendas (com a correção)');
    assert.equal(n.descontos, 300 + 200);
    const servico = pags.filter((x) => contas.VENDAS.includes(x.tipo) && !x.desfeita).reduce((a, x) => a + c2(x.servico || 0), 0);
    assert.equal(n.servico, servico);
    assert.ok(n.servico > 0);
  });

  await t.test('bate com os relatórios do caixa no mesmo período (Vendas, Descontos e Serviço)', async () => {
    const P = { periodo: 'personalizado', de: r.periodo.de, ate: r.periodo.ate };
    const v = await rel.vendas(P, ADMIN);
    assert.equal(v.totais.vendas, n.faturamento);
    assert.equal(v.totais.pedidos, n.pedidos);
    assert.equal(v.totais.descontos, n.descontos);
    assert.equal(v.totais.servico, n.servico);
    for (const f of v.formas) assert.equal(f.valor, c2(contas.resumoVendas(pags).porForma[f.forma] || 0), f.forma);
    for (const k of Object.keys(n.canais)) assert.equal(v.canais[k].valor, n.canais[k].valor, k);
    const d = await rel.descontos(P, ADMIN);
    assert.equal(d.totais.descontos, n.descontos, 'relatório de descontos = Visão geral');
    const sv = await rel.servico(P, ADMIN);
    assert.equal(sv.total, n.servico, 'relatório de serviço = Visão geral');
  });

  await t.test('canais em R$: cada venda no seu canal, e a soma dá o faturamento', () => {
    const doCanal = (fn) => pags.filter((x) => contas.VENDAS.includes(x.tipo) && !x.desfeita && fn(x)).reduce((a, x) => a + c2(x.valor), 0);
    assert.equal(n.canais.mesa.valor, doCanal((x) => x.tipo === 'comanda'));
    assert.equal(n.canais.entrega.valor, doCanal((x) => x.tipo === 'entrega'));
    assert.equal(n.canais.frente.valor, doCanal((x) => x.tipo === 'balcao' && x.frente));
    assert.equal(n.canais.retirada.valor, doCanal((x) => x.tipo === 'balcao' && !x.frente));
    assert.equal(n.canais.mesa.pedidos, 3, 'a mesa dividida em dois pagamentos conta uma vez');
    assert.equal(n.canais.entrega.pedidos, 1, 'a entrega cancelada (estornada) não conta');
    assert.equal(n.canais.frente.pedidos, 2);
    assert.equal(n.canais.retirada.pedidos, 1);
    assert.equal(Object.values(n.canais).reduce((a, k) => a + k.valor, 0), n.faturamento);
    assert.equal(n.pedidos, 7);
    assert.equal(n.ticket, Math.round(n.faturamento / 7));
    assert.ok(e1.num && frente.num && conv.num);
  });

  await t.test('cancelados: quantos e quanto (o pedido estornado e o cancelado sem pagamento)', () => {
    assert.equal(n.cancelados.qtd, 2);
    assert.equal(n.cancelados.valor, c2(e2.total) + c2(semPag.total));
  });

  await t.test('categorias em R$ e % e mais vendidos (quantidade e valor)', () => {
    const soma = r.categorias.reduce((a, k) => a + k.valor, 0);
    assert.ok(soma > 0);
    assert.ok(Math.abs(r.categorias.reduce((a, k) => a + k.pct, 0) - 100) < 1);
    const q = r.maisVendidos.quantidade;
    assert.equal(q[0].id, bebida.id, 'bebida: 4 + 3 + 1 unidades');
    assert.equal(q[0].qtd, 8);
    assert.ok(r.maisVendidos.valor.every((x, i, a) => !i || a[i - 1].valor >= x.valor));
  });

  await t.test('gráfico de Hoje por hora, com a semana passada no mesmo ponto', () => {
    assert.equal(r.grafico.por, 'hora');
    assert.equal(r.grafico.pontos.reduce((a, x) => a + x.valor, 0), n.faturamento, 'os pontos somam o faturamento');
    assert.ok(r.grafico.pontos.every((x) => x.anterior && typeof x.anterior.valor === 'number'));
    assert.match(r.anterior.rotulo, /passad[oa]$/);
    assert.match(r.anterior.ateHora, /^\d{2}:\d{2}$/);
  });

  /* ---------- Comparação: vendas gravadas em dias anteriores ---------- */
  const categorias = require('../src/caixa/categorias');
  const mov = require('../src/caixa/movimentos');
  const { rows: [banco] } = await db.query("SELECT id FROM caixa_contas WHERE papel = 'banco'");
  const meiaNoite = (d) => new Date(`${d}T00:00:00-03:00`).getTime();
  let ref = 0;
  const vendaEm = (data, valor, minuto) => db.tx(async (c) => {
    const k = await mov.travarCaixa(c, banco.id);
    await mov.gravar(c, k, { direcao: 'entrada', origem: 'venda', valor, data, forma: 'pix', categoria: await categorias.porCodigo(c, 'venda_balcao'), descricao: `Pedido antigo ${++ref}`,
      detalhes: { ref: `antigo${ref}`, turno: '9999', tipo: 'balcao', hora: meiaNoite(data) + minuto * 60000 } }, 'Ana');
  });
  const hoje = r.periodo.de;
  /* Minutos desde a meia-noite do dia da loja (depois da meia-noite passa de 1440; o ateHora mostra só a hora do relógio) */
  const agoraMin = require('../src/caixa/vendas').minutoDoDia(Date.now(), hoje);

  await t.test('Hoje × o mesmo dia da semana passada, até a mesma hora (o dia inteiro fica no gráfico)', async () => {
    await vendaEm(somarDias(hoje, -7), 1500, 0);
    const depois = agoraMin + 30 < 1440 * 2 ? agoraMin + 30 : null;
    if (depois != null) await vendaEm(somarDias(hoje, -7), 2500, depois);
    const x = await vg('hoje');
    assert.equal(x.anterior.de, somarDias(hoje, -7));
    assert.equal(x.comparacao.faturamento, 1500, 'só o que foi vendido até esta hora');
    assert.equal(x.grafico.pontos.reduce((a, p) => a + p.anterior.valor, 0), 1500 + (depois != null ? 2500 : 0), 'a linha tracejada tem o dia inteiro');
    assert.equal(x.numeros.faturamento, n.faturamento, 'hoje não muda');
  });

  await t.test('Ontem, 7 dias e 30 dias × o período anterior do mesmo tamanho', async () => {
    await vendaEm(somarDias(hoje, -1), 1000, 600);
    await vendaEm(somarDias(hoje, -8), 700, 600);
    await vendaEm(somarDias(hoje, -10), 4000, 600);
    await vendaEm(somarDias(hoje, -40), 9000, 600);
    const o = await vg('ontem');
    assert.deepEqual([o.periodo.de, o.periodo.ate, o.anterior.de], [somarDias(hoje, -1), somarDias(hoje, -1), somarDias(hoje, -8)]);
    assert.equal(o.numeros.faturamento, 1000);
    assert.equal(o.comparacao.faturamento, 700);
    assert.equal(o.anterior.ateHora, undefined, 'ontem compara o dia inteiro');
    const s7 = await vg('7dias');
    assert.deepEqual([s7.periodo.de, s7.anterior.de, s7.anterior.ate], [somarDias(hoje, -6), somarDias(hoje, -13), somarDias(hoje, -7)]);
    assert.equal(s7.numeros.faturamento, n.faturamento + 1000);
    assert.equal(s7.comparacao.faturamento, 1500 + (agoraMin + 30 < 2880 ? 2500 : 0) + 700 + 4000);
    assert.equal(s7.grafico.por, 'dia');
    assert.equal(s7.grafico.pontos.length, 7);
    assert.equal(s7.anterior.rotulo, '7 dias anteriores');
    const s30 = await vg('30dias');
    assert.deepEqual([s30.anterior.de, s30.anterior.ate], [somarDias(hoje, -59), somarDias(hoje, -30)]);
    assert.equal(s30.comparacao.faturamento, 9000);
    assert.equal(s30.grafico.pontos.length, 30);
  });

  await t.test('"Fechamento chegou": a soma dos convênios vencidos, só para quem vê Convênios', async () => {
    /* Uma compra antiga (antes do último fechamento) deixa o convênio com o fechamento vencido */
    await db.query("UPDATE pedidos SET criado_em = now() - interval '60 days', dados = jsonb_set(dados, '{criadoEm}', to_jsonb((extract(epoch FROM now() - interval '60 days') * 1000)::bigint)) WHERE num = $1", [conv.num]);
    const lista = await s.listarConvenios();
    const venc = lista.filter((c) => c.vencido > 0.005);
    assert.ok(venc.length >= 1, 'o convênio tem o fechamento vencido');
    const x = await vg('hoje');
    assert.deepEqual(x.convenios, { qtd: venc.length, valor: venc.reduce((a, c) => a + c2(c.vencido), 0) });
    const semConvenios = { usuario: 'ana', nome: 'Ana', perfil: 'atendente', permissoes: ['tela.visao_geral'] };
    assert.equal((await vg('hoje', semConvenios)).convenios, null, 'sem Convênios: sem o alerta');
  });
});

test('Visão geral: a rota pede a permissão da Visão geral; o /estado não leva mais os números', { skip: pular }, async (t) => {
  const db = require('../src/db');
  const { subir } = require('./ajuda-servidor');
  const sv = await subir(db);
  t.after(() => sv.fechar());
  const camada = require('../src/rotas').stack.find((l) => l.route?.path === '/visao-geral');
  assert.ok(camada, 'a rota existe');
  assert.equal(camada.route.stack[0].handle.guarda.tipo, 'pode');
  assert.deepEqual(camada.route.stack[0].handle.guarda.chaves, ['tela.visao_geral']);
  assert.equal((await sv.chamar('GET', '/api/visao-geral')).status, 401, 'sem entrar, recusa');
  const fonte = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'estado.js'), 'utf8');
  assert.doesNotMatch(fonte, /r.relatorio =/, 'o /estado não refaz os números a cada 3 segundos');
});
