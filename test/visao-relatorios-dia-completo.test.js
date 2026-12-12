// Visão geral e Relatórios × caixa (revisão independente de 07/12): um dia completo de loja passando pelos serviços de verdade
// (desconto no teto, correções, mesa com dois garçons e serviço, receber juntas, entrega com motoboy, estorno, convênio com o
// recebimento com desconto, fechamento às cegas e o dia seguinte desfazendo uma venda de ontem). Em cada ponto, a Visão geral
// bate em centavos com o Total de vendas dos turnos, com Relatórios (Vendas, Descontos, Serviço, Equipe), com o gráfico e com o CSV.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, pular } = require(`../test/ajuda-banco`);
if (!pular) require('./ajuda-servir').servirAntesDeFechar(require('../src/servicos')); // 12/12: a mesa só fecha servida (ajuda-servir.js)
const { prepararFrente, chave, vaiFalhar } = require(`../test/ajuda-frente`);

test.after(() => { if (!pular) return require(`../src/db`).pool.end(); });

const ADMIN = { usuario: 'dono', nome: 'Dono', perfil: 'admin' };
const TODAS = ['tela.pedidos', 'tela.comandas', 'tela.frente', 'tela.caixas', 'tela.movimentacoes', 'tela.fechamentos', 'tela.clientes', 'tela.convenios',
  'pedidos.cancelar', 'pagamentos.corrigir', 'caixa.abrir_fechar', 'caixa.movimentar', 'caixa.todos', 'exportar'];
const GERENTE = { usuario: 'geo', nome: 'Geo', perfil: 'atendente', perfilId: 9, teto: 10, permissoes: [...TODAS, 'caixa.saldos', 'pedidos.desconto', 'tela.relatorios', 'tela.visao_geral', 'caixa.ajustar_diferenca'] };
const CAIXA = { usuario: 'cai', nome: 'Cai', perfil: 'atendente', perfilId: 8, permissoes: [...TODAS] }; // sem "Ver saldos": às cegas
const GIL = { usuario: 'gil', nome: 'Gil', perfil: 'garcom' };
const LEO = { usuario: 'leo', nome: 'Leo', perfil: 'garcom' };
const TEL_CLIENTE = '62999990001';
const TEL_CONV = '62999990002';
const CPF = '52998224725';

const c2 = (v) => Math.round(Number(v) * 100);

test('dia completo de loja: tudo fecha em centavos', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require(`../src/loja`);
  await loja.carregar();
  const s = require(`../src/servicos`);
  const formas = require(`../src/formas`);
  const mov = require(`../src/caixa/movimentos`);
  const rel = require(`../src/caixa/relatorios`);
  const taxas = require(`../src/caixa/taxas`);
  const pagamentos = require(`../src/caixa/pagamentos`);
  const contas = require(`../public/compartilhado/js/contas-caixa.js`);
  const estado = require(`../src/estado`);
  const { bebida, agua, lanche, restaurar } = await prepararFrente(db, loja);
  const configAntes = structuredClone(loja.obter().config);
  t.after(async () => { await loja.salvarConfigCompleta(configAntes); await restaurar(); });

  /* Preços quebrados e taxa de entrega */
  const card = structuredClone(loja.obter().cardapio);
  const PRECO = { [bebida.id]: 7.33, [agua.id]: 3.17, [lanche.id]: 25.9 };
  card.produtos = card.produtos.map((p) => (PRECO[p.id] ? { ...p, preco: PRECO[p.id] } : p));
  await loja.salvarCardapio({ ...card, lanchonete: { ...card.lanchonete, taxaEntrega: 6, mesas: 30 } });
  if (Number(loja.obter().cardapio.lanchonete.taxaEntrega) !== 6) await loja.salvarEntrega({ taxaEntrega: 6, tempoEntrega: loja.obter().cardapio.lanchonete.tempoEntrega || '40 min' });
  assert.equal(Number(loja.obter().cardapio.lanchonete.taxaEntrega), 6, 'taxa de entrega 6');
  const B = 7.33, A = 3.17, L = 25.9;

  /* Serviço 10% incluso; formas com taxa e prazo */
  await loja.salvarConfigCompleta({ ...loja.obter().config, mesa: { servico: { ativo: true, bp: 1000, modo: 'incluso' } } });
  const idDo = async (papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;
  const gaveta = await idDo('gaveta'); const cofre = await idDo('cofre'); const banco = await idDo('banco'); const maq = await idDo('maquininha');
  await db.query("UPDATE formas_pagamento SET taxa_bp = 199, taxa_fixa = 50, prazo_dias = 30, prazo_tipo = 'corridos' WHERE codigo = 'credito'");
  await db.query("UPDATE formas_pagamento SET taxa_bp = 99, prazo_dias = 1, prazo_tipo = 'uteis' WHERE codigo = 'debito'");
  await db.query("UPDATE formas_pagamento SET taxa_bp = 50 WHERE codigo = 'pix'");
  await db.query("UPDATE formas_pagamento SET ativa = true, taxa_bp = 1200, caixas = $1 WHERE codigo = 'app'", [[banco]]);
  formas.invalidar();
  assert.equal(taxas.modo(), 'lancar');

  /* Cofre com R$ 500,00 de partida (troco da gaveta) */
  const categoriaLivre = async (direcao) => (await db.query("SELECT id FROM caixa_categorias WHERE NOT travada AND ativo AND direcao IN ('ambas', $1) ORDER BY ordem LIMIT 1", [direcao])).rows[0].id;
  await mov.lancarManual({ direcao: 'entrada', valor: 50000, caixa: cofre, descricao: 'Fundo de troco', categoria: await categoriaLivre('entrada') }, ADMIN);

  const saldo = async (id) => Number((await db.query('SELECT saldo FROM caixa_contas WHERE id = $1', [id])).rows[0].saldo);
  const soma = async (id) => Number((await db.query("SELECT COALESCE(sum(CASE WHEN direcao='entrada' THEN valor ELSE -valor END),0) s FROM caixa_movimentos WHERE caixa=$1 AND status='ativo'", [id])).rows[0].s);
  const turnoAberto = async () => (await db.query('SELECT id, dados FROM caixas WHERE aberto')).rows[0];
  const pedido = async (num) => s.pedidoDaLinha((await db.query('SELECT * FROM pedidos WHERE num = $1', [num])).rows[0]);
  const cmd = async (numero) => (await db.query('SELECT * FROM comandas WHERE numero = $1', [numero])).rows[0];
  const log = () => {}; // na revisão, imprimia cada passo
  const esperado = { venda: 0 }; // o total de vendas que eu espero, em centavos
  /* ---- Revisão painel-dados: a Visão geral contra o caixa, os relatórios e a exportação ---- */
  const { visaoGeral } = require(`../src/visao-geral`);
  const exp = require(`../src/caixa/relatorios-exportar`);
  async function conferirVG(rotulo, periodo, { turnos = null, falhas = [] } = {}) {
    const vgx = await visaoGeral({ periodo }, ADMIN);
    const n = vgx.numeros;
    const P = { periodo: 'personalizado', de: vgx.periodo.de, ate: vgx.periodo.ate };
    const rv = await rel.vendas(P, ADMIN);
    const rd = await rel.descontos(P, ADMIN);
    const rs = await rel.servico(P, ADMIN);
    const rf = await rel.formas(P, ADMIN);
    const eq = await rel.equipe(P, ADMIN);
    const csv = await exp.csv('vendas', P, ADMIN);
    const confere = (ok, msg) => { if (!ok) falhas.push(`${rotulo}: ${msg}`); };
    log(`[${rotulo}] VG`, JSON.stringify({ per: vgx.periodo, fat: n.faturamento, ped: n.pedidos, desc: n.descontos, serv: n.servico, canais: n.canais, porForma: n.porForma, canc: n.cancelados }));
    log(`[${rotulo}] Vendas`, JSON.stringify(rv.totais), JSON.stringify(rv.formas.map((f) => [f.forma, f.valor, f.taxa, f.liquido])));
    log(`[${rotulo}] Descontos`, JSON.stringify(rd.totais), JSON.stringify(rd.lista.map((l) => [l.descricao, l.diferenca, l.devolvido || 0, l.correcao || false])));
    log(`[${rotulo}] Formas (Caixa)`, JSON.stringify(rf.formas.map((f) => [f.forma, f.valor, f.taxa])), 'taxa', rf.taxa);
    log(`[${rotulo}] Serviço`, rs.total, JSON.stringify(rs.lista.map((g) => [g.nome, g.valor, g.mesas, g.detalhe])));
    log(`[${rotulo}] Equipe`, JSON.stringify(eq.totais), JSON.stringify(eq.pessoas.map((p) => [p.nome, p.descontos, p.qtdDescontos, p.cancelamentos, p.qtdCancelamentos])));
    log(`[${rotulo}] CSV vendas`, csv.conteudo.split('\n').filter((l) => /^"?(Total|Vendas|Taxas|Líquido|Descontos|Cancelados|Pedidos)/.test(l)).join(' | '));
    confere(n.faturamento === rv.totais.vendas, `VG ${n.faturamento} x Vendas ${rv.totais.vendas}`);
    confere(n.descontos === rv.totais.descontos, `descontos VG ${n.descontos} x Vendas ${rv.totais.descontos}`);
    confere(n.descontos === rd.totais.descontos, `descontos VG ${n.descontos} x relatório Descontos ${rd.totais.descontos}`);
    confere(rv.totais.qtdDescontos === rd.totais.qtdDescontos, `qtd descontos Vendas ${rv.totais.qtdDescontos} x Descontos ${rd.totais.qtdDescontos}`);
    confere(n.servico === rs.total, `serviço VG ${n.servico} x relatório Serviço ${rs.total}`);
    const somaCanais = Object.values(n.canais).reduce((a, k) => a + k.valor, 0);
    confere(somaCanais === n.faturamento, `canais ${somaCanais} x faturamento ${n.faturamento}`);
    const somaPed = Object.values(n.canais).reduce((a, k) => a + k.pedidos, 0);
    confere(somaPed === n.pedidos, `pedidos por canal ${somaPed} x pedidos ${n.pedidos}`);
    const somaGraf = vgx.grafico.pontos.reduce((a, p) => a + p.valor, 0);
    confere(somaGraf === n.faturamento, `gráfico ${somaGraf} x faturamento ${n.faturamento}`);
    const somaDia = rv.porDia.reduce((a, p) => a + p.valor, 0);
    confere(somaDia === rv.totais.vendas, `porDia ${somaDia} x vendas ${rv.totais.vendas}`);
    const eqSoma = eq.pessoas.reduce((a, p) => a + p.descontos, 0);
    confere(eqSoma === eq.totais.descontos, `Equipe soma pessoas ${eqSoma} x total ${eq.totais.descontos}`);
    confere(eq.totais.cancelamentos === n.cancelados.valor, `Equipe cancelamentos ${eq.totais.cancelamentos} x VG ${n.cancelados.valor}`);
    if (turnos) {
      let tot = 0; const pf = {};
      for (const tid of turnos) {
        const { rows: [tt] } = await db.query('SELECT * FROM caixas WHERE id = $1', [tid]);
        const l = await pagamentos.listaDoTurno(db, tt);
        const r = contas.resumoVendas(l);
        tot += c2(r.vendas);
        for (const [k, v] of Object.entries(r.porForma)) pf[k] = (pf[k] || 0) + c2(v);
        if (tt.dados.vendas != null) log(`[${rotulo}] fechamento turno ${tid}: dados.vendas`, c2(tt.dados.vendas));
      }
      confere(tot === n.faturamento, `Total de vendas dos turnos ${tot} x VG ${n.faturamento}`);
      /* A Visão geral não manda o "por forma" (revisão de 07/12): confere pela mesma conta do módulo */
      const porForma = (await require('../src/caixa/vendas').doPeriodo({ de: vgx.periodo.de, ate: vgx.periodo.ate })).numeros.porForma;
      confere(n.porForma === undefined, 'a Visão geral não manda o por forma');
      for (const [k, v] of Object.entries(pf)) confere((porForma[k]?.valor || 0) === v, `forma ${k}: turno ${v} x VG ${porForma[k]?.valor || 0}`);
    }
    return { vgx, rv, rd, rs, rf, eq };
  }
  const falhasVG = [];

  /* ---------------- ABERTURA (às cegas) ---------------- */
  await t.test('abertura às cegas: errou, recontou; troco do cofre', async () => {
    await assert.rejects(() => s.abrirCaixas({ caixas: [{ id: gaveta, contado: 10 }] }, 'Cai', CAIXA), (e) => e.status === 400);
    assert.equal(await turnoAberto(), undefined, 'a tentativa errada não abre o dia');
    const r = await s.abrirCaixas({ caixas: [{ id: gaveta, contado: 0, troco: { de: cofre, valor: 150 } }] }, 'Cai', CAIXA);
    assert.equal(r.novoDia, true);
    assert.equal(await saldo(gaveta), 15000);
    assert.equal(await saldo(cofre), 35000);
  });

  /* ---------------- FRENTE: venda com desconto no teto ---------------- */
  let v1;
  await t.test('frente: 3 bebidas + 2 águas, desconto do gerente no teto, Pix + dinheiro com troco', async () => {
    const total = 3 * B + 2 * A; // 28,33
    await vaiFalhar(() => s.venderNaFrente({ itens: [{ id: bebida.id, qtd: 3 }, { id: agua.id, qtd: 2 }], pagamentos: [{ forma: 'pix', valor: 25.49 }], ajuste: { cobrado: 25.49, motivo: 'cliente fiel' }, esperado: total, chave: chave() }, 'Geo', 'atendente', GERENTE), 403);
    v1 = await s.venderNaFrente({ itens: [{ id: bebida.id, qtd: 3 }, { id: agua.id, qtd: 2 }],
      pagamentos: [{ forma: 'pix', valor: 10 }, { forma: 'dinheiro', valor: 15.5, recebido: 20 }], ajuste: { cobrado: 25.5, motivo: 'cliente fiel' }, esperado: total, chave: chave() }, 'Geo', 'atendente', GERENTE);
    assert.equal(c2(v1.total), 2833);
    assert.equal(v1.trocoDado, 4.5);
    esperado.venda += 2550;
    assert.equal(await saldo(gaveta), 15000 + 1550);
  });

  /* ---------------- PEDIDOS QUE VÃO SER RECEBIDOS JUNTOS ---------------- */
  let pOnline, pPainel, mesa5;
  await t.test('online (cliente), retirada do painel com desconto em % + edição + acréscimo, mesa com 2 garçons e serviço', async () => {
    await db.query('INSERT INTO clientes (telefone, nome) VALUES ($1, $2) ON CONFLICT DO NOTHING', [TEL_CLIENTE, 'Rita Cliente']);
    pOnline = await s.criarPedido({ modo: 'retirada', itens: [[lanche.id, 1], [bebida.id, 1]], pag: 'pix' }, { cliente: { telefone: TEL_CLIENTE, nome: 'Rita Cliente', enderecos: [] } });
    assert.equal(c2(pOnline.total), c2(L + B));
    for (const de of ['novo', 'preparo']) await s.avancarPedido(pOnline.num, { de }, 'Dono', 'admin', ADMIN);

    pPainel = await s.criarPedido({ modo: 'local', painel: true, cliente: 'João', itens: [[lanche.id, 2]] }, { equipe: true, por: 'Dono', perfil: 'admin', usuario: ADMIN });
    await s.ajustarPedido(pPainel.num, { tipo: 'desconto', modo: 'percentual', valor: 10, motivo: 'promoção' }, 'Dono', 'admin', ADMIN);
    let p = await s.editarPedido(pPainel.num, { itens: [[lanche.id, 2], [agua.id, 1]] }, 'Geo', GERENTE);
    p = await pedido(pPainel.num);
    assert.equal(c2(p.total), c2(2 * L + A));
    assert.equal(c2(p.ajustePedido.valor), Math.round(c2(2 * L + A) * 0.1), 'o desconto em % acompanha a edição');
    for (const de of ['novo', 'preparo']) await s.avancarPedido(pPainel.num, { de }, 'Dono', 'admin', ADMIN);
    await s.reservarRecebimento({ pedido: pPainel.num }, CAIXA);
    await s.acrescentarNaRetirada(pPainel.num, { itens: [{ id: bebida.id, qtd: 1 }], chave: chave() }, 'Cai', CAIXA);
    p = await pedido(pPainel.num);
    log('retirada painel', p.total, p.ajustePedido);
    assert.equal(c2(p.total), c2(2 * L + A + B));
    await s.liberarRecebimento({ pedido: pPainel.num }, CAIXA);

    await s.lancarNaComanda(5, [{ id: bebida.id, qtd: 4 }], { nome: 'Mesa da família', por: 'garcom', quem: 'Gil', usuario: GIL });
    await s.lancarNaComanda(5, [{ id: agua.id, qtd: 2 }], { por: 'garcom', quem: 'Leo', usuario: LEO });
    const { rows: [m] } = await db.query('SELECT * FROM comandas WHERE mesa = 5 AND aberta');
    mesa5 = m;
    assert.equal(c2(m.total), c2(4 * B + 2 * A));
  });

  let juntas, aCobrar;
  await t.test('receber juntas: retirada online + retirada do painel + mesa 5 em crédito e dinheiro com troco', async () => {
    const valor = (p) => Math.round(c2(p.total) - (p.ajustePedido ? c2(p.ajustePedido.valor) : 0)) / 100;
    const p1 = await pedido(pOnline.num); const p2 = await pedido(pPainel.num);
    const serv = Math.round(c2(mesa5.total) * 0.1);
    aCobrar = { [pOnline.num]: valor(p1), [pPainel.num]: valor(p2), mesa: (c2(mesa5.total) + serv) / 100 };
    const total = c2(aCobrar[pOnline.num]) + c2(aCobrar[pPainel.num]) + c2(aCobrar.mesa);
    log('a cobrar', aCobrar, 'total', total);
    const cred = 10000; const din = total - cred;
    juntas = await s.receberJuntas({
      contas: [{ tipo: 'pedido', id: pOnline.num, esperado: aCobrar[pOnline.num] }, { tipo: 'pedido', id: pPainel.num, esperado: aCobrar[pPainel.num] }, { tipo: 'mesa', id: 5, esperado: aCobrar.mesa, abertaEm: mesa5.dados.abertaEm }],
      pagamentos: [{ forma: 'credito', valor: cred / 100 }, { forma: 'dinheiro', valor: din / 100, recebido: Math.ceil(din / 1000) * 10 }], chave: chave(),
    }, 'Cai', 'atendente', CAIXA);
    esperado.venda += total;
    log('juntas', JSON.stringify(juntas.recebidoJunto.contas.map((x) => [x.rotulo, x.valor, x.partes])));
    /* taxa da passada: calculada uma vez */
    const { rows } = await db.query("SELECT sum(valor)::int AS v FROM caixa_movimentos WHERE origem = 'taxa' AND status = 'ativo' AND forma = 'credito'");
    assert.equal(rows[0].v, taxas.calcular(cred, 199, 50), 'a taxa do crédito é uma passada só');
    const fotos = (await db.query("SELECT sum((detalhes->'taxa'->>'valor')::int)::int AS v FROM caixa_movimentos WHERE origem='venda' AND status='ativo' AND forma='credito'")).rows[0].v;
    assert.equal(fotos, taxas.calcular(cred, 199, 50), 'a fotografia soma a taxa da passada');
  });

  /* ---------------- CORREÇÃO DE PAGAMENTO NA MESA DE UM RECEBIMENTO CONJUNTO + REDIVISÃO ---------------- */
  let numMesa5;
  await t.test('correção (admin) com desconto na parte da mesa recebida junto, depois redivisão', async () => {
    numMesa5 = juntas.contas.find((x) => x.tipo === 'mesa').comanda.numero;
    const turno = await turnoAberto();
    const partesMesa = (await pagamentos.doTurno(db, turno.id)).filter((m) => m.comanda === numMesa5);
    log('partes da mesa', partesMesa.map((m) => [m.forma, m.valor, m.servico, m.recebido, m.troco]));
    const din = partesMesa.find((m) => m.forma === 'dinheiro');
    const novo = Math.round(c2(din.valor) - 323) / 100;
    await vaiFalhar(() => s.corrigirMovimento(din.id, { valor: Math.round(c2(din.valor) - 500) / 100, forma: 'dinheiro', recebido: din.recebido }, { motivo: 'cortesia' }, 'Geo', 'atendente', GERENTE), 403);
    await s.corrigirMovimento(din.id, { valor: novo, forma: 'dinheiro', recebido: din.recebido }, { motivo: 'cortesia' }, 'Dono', 'admin', ADMIN);
    esperado.venda -= 323;
    const depois = (await pagamentos.doTurno(db, turno.id)).filter((m) => m.comanda === numMesa5);
    log('depois da correção', depois.map((m) => [m.forma, m.valor, m.servico, m.recebido, m.troco]));
    const c = await cmd(numMesa5);
    log('comanda', c.total, c.dados.servico, c.dados.servicoCobrado, c.dados.ajusteValor);
    /* Dinheiro final (A3): mesa recebida junto não refaz a divisão */
    await vaiFalhar(() => s.redividirComanda(numMesa5, { pessoas: 3, forma: 'pix', motivo: 'eram três' }, 'Dono'), 409, /recebida junto com outras contas: use Corrigir pagamento/);
    const red = (await pagamentos.doTurno(db, turno.id)).filter((m) => m.comanda === numMesa5);
    log('redividida', red.map((m) => [m.forma, m.valor, m.servico, m.recebido, m.troco]));
    const somaRed = red.reduce((s2, m) => s2 + c2(m.valor), 0);
    assert.equal(somaRed, c2(aCobrar.mesa) - 323, 'a redivisão só reparte');
    const servRed = red.reduce((s2, m) => s2 + c2(m.servico || 0), 0);
    const c3 = await cmd(numMesa5);
    log('servico depois da redivisão', servRed, 'servicoCobrado', c3.dados.servicoCobrado);
    assert.equal(servRed, c2(c3.dados.servicoCobrado), 'o serviço das partes = o serviço cobrado da conta');
  });

  /* ---------------- ENTREGAS ---------------- */
  const entrega = (itens, pag, extra = {}) => s.criarPedido({ modo: 'entrega', painel: true, cliente: 'Bruno', telefone: '62988887777', rua: 'Rua A', numero: '10', bairro: 'Centro', itens, pag, ...extra },
    { equipe: true, por: 'Dono', perfil: 'admin', usuario: ADMIN });
  const ateSair = async (num) => {
    let p = await pedido(num);
    while (['novo', 'preparo'].includes(p.status)) { await s.avancarPedido(num, { de: p.status }, 'Dono', 'admin', ADMIN); p = await pedido(num); }
    await s.sairParaEntrega([num], 'Moto');
  };
  let pEntDin, pEntAnt, pEntApp;
  await t.test('entrega com motoboy (dinheiro com troco), entrega paga antes no "Pagamento" (crédito) e "Pago no app"', async () => {
    pEntDin = await entrega([[lanche.id, 1]], 'dinheiro', { troco: 50 });
    assert.equal(c2(pEntDin.total), c2(L + 6));
    await ateSair(pEntDin.num);
    await s.concluirEntrega(pEntDin.num, { forma: 'dinheiro', recebido: 50 }, 'Moto', 'motoboy');
    esperado.venda += c2(L + 6);

    pEntAnt = await entrega([[lanche.id, 1], [bebida.id, 1]], 'credito');
    await s.pagarPedido(pEntAnt.num, { forma: 'credito', esperado: L + B + 6 }, 'Dono', 'admin', ADMIN);
    esperado.venda += c2(L + B + 6);
    await ateSair(pEntAnt.num);
    await vaiFalhar(() => s.concluirEntrega(pEntAnt.num, { forma: 'dinheiro', recebido: 50 }, 'Moto', 'motoboy'), 409);
    await s.concluirEntrega(pEntAnt.num, {}, 'Moto', 'motoboy');

    pEntApp = await entrega([[bebida.id, 2]], 'app', { pagoAntes: { forma: 'app', esperado: 2 * B + 6 } });
    esperado.venda += c2(2 * B + 6);
    await ateSair(pEntApp.num);
    await s.concluirEntrega(pEntApp.num, {}, 'Moto', 'motoboy');
    const app = (await db.query("SELECT valor::int AS v FROM caixa_movimentos WHERE origem = 'taxa' AND forma = 'app' AND status = 'ativo'")).rows;
    log('comissão do app', app);
    assert.equal(app.reduce((a, x) => a + x.v, 0), taxas.calcular(c2(2 * B + 6), 1200, 0), 'a comissão é sobre o valor com a taxa de entrega');
  });

  /* ---------------- RETIRADAS PAGAS ANTES ---------------- */
  let pJa, pCanc;
  await t.test('"Já foi pago" no Lançar pedido (débito) e pagamento antecipado cancelado no mesmo dia (estorno)', async () => {
    pJa = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Carla', itens: [[lanche.id, 1]], pagoAntes: { forma: 'debito', esperado: L } }, { equipe: true, por: 'Geo', perfil: 'atendente', usuario: GERENTE });
    esperado.venda += c2(L);
    for (const de of ['novo', 'preparo']) await s.avancarPedido(pJa.num, { de }, 'Dono', 'admin', ADMIN);
    await vaiFalhar(() => s.avancarPedido(pJa.num, { de: 'pronto', forma: 'pix' }, 'Dono', 'admin', ADMIN), 409);
    await s.avancarPedido(pJa.num, { de: 'pronto' }, 'Dono', 'admin', ADMIN);

    pCanc = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Dani', itens: [[bebida.id, 1]] }, { equipe: true, por: 'Dono', perfil: 'admin', usuario: ADMIN });
    await s.pagarPedido(pCanc.num, { forma: 'pix', esperado: B }, 'Cai', 'atendente', CAIXA);
    const antes = await saldo(banco);
    await s.cancelarPedido(pCanc.num, 'Cai', 'desistiu', { usuario: CAIXA });
    const depois = await saldo(banco);
    log('banco antes/depois do estorno', antes, depois);
    assert.equal(antes - depois, c2(B) - taxas.calcular(c2(B), 50, 0), 'o estorno tira a venda e devolve a taxa do Pix');
  });

  /* ---------------- CONVÊNIO ---------------- */
  let vConv, numMesa6;
  await t.test('convênio: venda na Frente, parte da mesa 6 no convênio e o recebimento com desconto', async () => {
    await s.definirConvenio(TEL_CONV, { ativo: true, cpf: CPF, limite: 100, diaFechamento: 10, empresa: 'Oficina', nome: 'Carlos' }, 'Dono');
    vConv = await s.venderNaFrente({ itens: [{ id: bebida.id, qtd: 2 }], telefone: TEL_CONV, pagamentos: [{ forma: 'convenio' }], esperado: 2 * B, chave: chave() }, 'Cai', 'atendente', CAIXA);
    esperado.venda += c2(2 * B);
    await s.lancarNaComanda(6, [{ id: agua.id, qtd: 3 }], { nome: 'Carlos', por: 'garcom', quem: 'Gil', usuario: GIL });
    const { rows: [m6] } = await db.query('SELECT * FROM comandas WHERE mesa = 6 AND aberta');
    const total6 = (c2(m6.total) + Math.round(c2(m6.total) * 0.1)) / 100;
    const f = await s.fecharComanda(6, { pagamentos: [{ forma: 'convenio', valor: 5, telefone: TEL_CONV }, { forma: 'pix', valor: Math.round(c2(total6) - 500) / 100 }], esperado: total6, abertaEm: m6.dados.abertaEm }, 'Cai', 'atendente', CAIXA);
    numMesa6 = f.numero;
    esperado.venda += c2(total6);
    let ex = await s.extratoConvenio(TEL_CONV);
    assert.equal(c2(ex.devido), c2(2 * B) + 500);
    await vaiFalhar(() => s.receberConvenio(TEL_CONV, { valor: 15, forma: 'dinheiro', recebido: 20, desconto: { motivo: 'acerto do mês' }, chave: chave() }, 'Cai', 'atendente', CAIXA), 403);
    await s.receberConvenio(TEL_CONV, { valor: 15, forma: 'dinheiro', recebido: 20, desconto: { motivo: 'acerto do mês' }, chave: chave() }, 'Dono', 'admin', ADMIN);
    ex = await s.extratoConvenio(TEL_CONV);
    assert.equal(c2(ex.devido), 0, 'quitado com o desconto');
    /* Convênio com crédito (decisão do dono): tira a venda da Frente depois de quitar */
    const caixaAntes = (await db.query("SELECT COALESCE(sum(CASE WHEN direcao='entrada' THEN valor ELSE -valor END),0)::int s FROM caixa_movimentos WHERE status='ativo'")).rows[0].s;
    const r = await s.estornarConvenio(TEL_CONV, { num: vConv.num, motivo: 'lançado errado' }, 'Dono');
    esperado.venda -= c2(2 * B); // turno aberto: a venda sai do Total de vendas
    const caixaDepois = (await db.query("SELECT COALESCE(sum(CASE WHEN direcao='entrada' THEN valor ELSE -valor END),0)::int s FROM caixa_movimentos WHERE status='ativo'")).rows[0].s;
    log('estorno depois de quitar: crédito', r.credito, 'devido', r.devido, 'creditos', JSON.stringify(r.creditos), '| dinheiro de verdade pago 15,00 contra compras que ficaram 5,00');
    assert.equal(caixaDepois, caixaAntes, 'o caixa não muda');
    assert.equal(c2(r.devido), -(1500 - 500), 'crédito = dinheiro pago (15,00) − compra que ficou (5,00)'); assert.equal(c2(r.credito), 1000);
    const lista = (await s.listarConvenios()).find((x) => x.telefone === TEL_CONV);
    log('lista', lista.devido, lista.vencido, lista.abertoDesde);
    await vaiFalhar(() => s.receberConvenio(TEL_CONV, { valor: 1, forma: 'pix', chave: chave() }, 'Dono', 'admin', ADMIN), 400);
  });

  /* ---------------- CORREÇÕES ---------------- */
  await t.test('correção sem desconto (troca de forma) na Frente e com desconto do admin na retirada recebida junto', async () => {
    const turno = await turnoAberto();
    const lista = await pagamentos.doTurno(db, turno.id);
    const pixV1 = lista.find((m) => m.pedido === v1.num && m.forma === 'pix');
    await s.corrigirMovimento(pixV1.id, { forma: 'credito' }, { motivo: 'era crédito' }, 'Geo', 'atendente', GERENTE);
    const p = await pedido(v1.num);
    log('v1 depois da troca de forma', p.pagoCom, p.pagamentos, p.ajusteValor);
    assert.equal(c2(p.ajusteValor.cobrado), 2550, 'a troca de forma não muda o valor da venda');

    /* modo da taxa troca para "só relatório" no meio do dia */
    await taxas.definirModo({ modo: 'relatorio' }, ADMIN);
    const credOnline = lista.find((m) => m.pedido === pOnline.num && m.forma === 'credito');
    await s.corrigirMovimento(credOnline.id, { valor: 30 }, { motivo: 'reclamou da demora' }, 'Dono', 'admin', ADMIN);
    esperado.venda -= c2(aCobrar[pOnline.num]) - 3000;
    const linhas = (await db.query("SELECT origem, valor::int AS v, detalhes->'taxa' AS taxa FROM caixa_movimentos WHERE pedido = $1 AND status = 'ativo' ORDER BY id", [pOnline.num])).rows;
    log('online depois da correção', JSON.stringify(linhas));
    const po = await pedido(pOnline.num);
    log('online pedido', po.ajusteValor, po.recebidoJunto?.contas?.map((x) => [x.rotulo, x.valor]));
    /* venda nova da Frente em crédito com o modo "relatório" */
    const v3 = await s.venderNaFrente({ itens: [{ id: agua.id, qtd: 2 }], pagamentos: [{ forma: 'credito', valor: 2 * A }], esperado: 2 * A, chave: chave() }, 'Cai', 'atendente', CAIXA);
    esperado.venda += c2(2 * A);
    const v3l = (await db.query('SELECT origem FROM caixa_movimentos WHERE pedido = $1 AND status = \'ativo\'', [v3.num])).rows.map((x) => x.origem);
    assert.deepEqual(v3l, ['venda'], 'modo relatório: sem saída de taxa');
    /* venda desfeita no mesmo dia */
    const v4 = await s.venderNaFrente({ itens: [{ id: bebida.id, qtd: 1 }], pagamentos: [{ forma: 'dinheiro', valor: B, recebido: 10 }], esperado: B, chave: chave() }, 'Cai', 'atendente', CAIXA);
    await s.desfazerVendaFrente(v4.num, { motivo: 'lançou errado', hoje: true }, 'Cai', CAIXA);
  });

  /* ---------------- MOVIMENTAÇÃO MANUAL E REPASSE ---------------- */
  await t.test('saída manual da gaveta (gás) e repasse gaveta → cofre', async () => {
    const r = require(`../src/caixa/repasses`);
    await mov.lancarManual({ direcao: 'saida', valor: 2000, caixa: gaveta, forma: 'dinheiro', descricao: 'Gás', categoria: await categoriaLivre('saida') }, CAIXA);
    await r.repassarTela({ origem: gaveta, destino: cofre, valor: 5000, descricao: 'Sangria' }, CAIXA);
  });

  /* ---------------- CONFERÊNCIA ANTES DE FECHAR ---------------- */
  let resumoAntes;
  await t.test('conferência do dia antes de fechar: Total de vendas, Visão geral, relatórios e saldos', async () => {
    const turno = await turnoAberto();
    const lista = await pagamentos.doTurno(db, turno.id);
    const r = contas.resumoVendas(lista);
    resumoAntes = r;
    log('Total de vendas (resumoVendas)', r.vendas, 'qtd', r.qtdVendas, 'porForma', JSON.stringify(r.porForma), 'ajustes', JSON.stringify(r.ajustes), 'descontosComCorrecoes', contas.descontosComCorrecoes(lista));
    assert.equal(c2(r.vendas), esperado.venda, 'Total de vendas = o que eu esperava');
    /* soma das entradas de venda ativas do turno + convênio */
    const { rows: [x] } = await db.query("SELECT sum(valor)::int AS v FROM caixa_movimentos WHERE origem = 'venda' AND status = 'ativo' AND direcao = 'entrada' AND detalhes->>'turno' = $1 AND detalhes->>'tipo' <> 'convenio'", [String(turno.id)]);
    const conv = lista.filter((m) => m.forma === 'convenio').reduce((a, m) => a + c2(m.valor), 0);
    assert.equal(x.v + conv, esperado.venda, 'caixa novo + convênio = Total de vendas');
    /* Visão geral */
    await conferirVG('antes de fechar', 'hoje', { turnos: [turno.id], falhas: falhasVG });
    /* saldos batem com a soma dos movimentos */
    for (const k of [gaveta, cofre, banco, maq]) assert.equal(await saldo(k), await soma(k), `saldo do caixa ${k}`);
    const conf = await mov.conferir?.(ADMIN).catch?.(() => null);
    /* relatórios */
    const hoje = require(`../src/caixa/dinheiro`).dia();
    /* O dia do turno (depois da meia-noite, o dia da loja ainda é o anterior até a virada) */
    const q = { periodo: 'personalizado', de: turno.dados.dia || hoje, ate: turno.dados.dia || hoje };
    const formasR = await rel.formas(q, ADMIN);
    log('formas', JSON.stringify(formasR.formas.map((f) => [f.forma, f.bruto, f.taxa, f.liquido])), 'semForma', JSON.stringify(formasR.semForma), 'taxa', formasR.taxa);
    const taxaLancada = (await db.query("SELECT COALESCE(sum(valor),0)::int AS v FROM caixa_movimentos WHERE origem = 'taxa' AND status = 'ativo'")).rows[0].v;
    const fotos = (await db.query("SELECT COALESCE(sum((detalhes->'taxa'->>'valor')::int),0)::int AS v, COALESCE(sum((detalhes->'taxa'->>'valor')::int) FILTER (WHERE detalhes->'taxa'->>'modo' = 'lancar'),0)::int AS l FROM caixa_movimentos WHERE origem = 'venda' AND status = 'ativo' AND detalhes ? 'taxa'")).rows[0];
    log('taxa lançada', taxaLancada, 'fotografias', fotos);
    assert.equal(taxaLancada, fotos.l, 'a saída de taxa = as fotografias do modo lançar');
    assert.equal(formasR.taxa, fotos.v, 'relatório Formas: taxa = as fotografias');
    const desc = await rel.descontos(q, ADMIN);
    log('descontos', JSON.stringify(desc.totais), JSON.stringify(desc.lista.map((l) => [l.descricao, l.total, l.cobrado, l.diferenca, l.correcao || false, l.efeito])));
    const serv = await rel.servico(q, ADMIN);
    log('serviço', JSON.stringify(serv));
    const rec = await rel.receber(q, ADMIN);
    log('a receber', JSON.stringify(rec.total), JSON.stringify(rec.itens.map((i) => [i.previsto, i.forma, i.bruto, i.taxa])));
    const diario = await rel.diario(q, ADMIN);
    log('diário', JSON.stringify(diario.totais), diario.saldoInicial, diario.saldoFinal);
    assert.equal(diario.saldoInicial + diario.totais.entradas - diario.totais.saidas + diario.totais.repasses, diario.saldoFinal, 'fluxo fecha');
  });

  /* ---------------- FECHAMENTO ÀS CEGAS, DIFERENÇA E AJUSTE ---------------- */
  let fech, turno1;
  await t.test('fechamento às cegas: errou, recontou com falta de R$ 1,00; levou ao cofre; o dia fecha; ajuste da diferença', async () => {
    turno1 = await turnoAberto();
    const din = await saldo(gaveta);
    log('gaveta antes de fechar (centavos)', din, 'cofre', await saldo(cofre), 'banco', await saldo(banco), 'maq', await saldo(maq));
    assert.equal(din, 15000 + 1550 + 2530 + c2(L + 6) + 1500 - 2000 - 5000, 'o dinheiro da gaveta, à mão');
    await assert.rejects(() => s.fecharUmCaixa({ caixa: gaveta, contado: 150 }, 'Cai', CAIXA), (e) => e.status === 400);
    fech = await s.fecharUmCaixa({ caixa: gaveta, contado: (din - 100) / 100, obs: 'faltou R$ 1,00', levar: { destino: cofre, valor: 100 } }, 'Cai', CAIXA);
    log('fechamento', fech.esperado, fech.contado, fech.diferenca, fech.fechouDia, JSON.stringify(fech.dados.contagensFechamento));
    assert.equal(fech.diferenca, -100);
    assert.equal(fech.fechouDia, true);
    const ajustes = require(`../src/caixa/ajustes`);
    await ajustes.ajustar(fech.sessao, { direcao: 'entrada', valor: 100, obs: 'achado embaixo da gaveta' }, ADMIN);
    assert.equal(await saldo(gaveta), din - 100 - 10000 + 100);
    const { rows: [f] } = await db.query('SELECT dados FROM caixas WHERE id = $1', [turno1.id]);
    log('fechamento do dia (caixas.dados)', f.dados.vendas, JSON.stringify(f.dados.porForma), JSON.stringify(f.dados.ajustes));
    assert.equal(c2(f.dados.vendas), esperado.venda, 'o fechamento do dia guarda o Total de vendas');
    const ses = await rel.sessoes({ periodo: 'personalizado', de: turno1.dados.dia, ate: turno1.dados.dia }, ADMIN);
    log('sessões', JSON.stringify(ses.totais), JSON.stringify(ses.lista.map((x) => [x.caixaNome, x.esperado, x.contado, x.diferenca, x.revisoes])));
    const fc = await s.fechamentoCompleto(turno1.id);
    const somaLista = [...fc.pedidos.filter((p) => p.status !== 'cancelado').map((p) => c2(p.ajusteValor?.cobrado ?? p.total)), ...fc.comandas.map((c) => c2(c.ajusteValor?.cobrado ?? c.total))].reduce((a, b) => a + b, 0);
    log('página do dia: soma da lista de vendas', somaLista, 'x Total de vendas', esperado.venda);
    await conferirVG('depois de fechar', 'hoje', { turnos: [turno1.id], falhas: falhasVG });
  });

  /* ---------------- VIRADA: o dia seguinte abre e devolve uma venda de ontem ---------------- */
  await t.test('dia seguinte: abre com o que ficou; desfazer a venda da Frente de ontem devolve hoje por forma', async () => {
    const gav = await saldo(gaveta);
    await s.abrirCaixas({ caixas: [{ id: gaveta, contado: gav / 100 }] }, 'Cai', CAIXA);
    const t2 = await turnoAberto();
    assert.notEqual(t2.id, turno1.id);
    const op = await s.opcoesDesfazerFrente(v1.num, ADMIN);
    log('opções desfazer v1', JSON.stringify(op));
    const maqAntes = await saldo(maq);
    await s.desfazerVendaFrente(v1.num, { motivo: 'cliente devolveu' }, 'Dono', ADMIN);
    log('maq antes/depois', maqAntes, await saldo(maq), 'gaveta', gav, await saldo(gaveta));
    const rec = await rel.receber({}, ADMIN);
    log('a receber depois da devolução', JSON.stringify(rec.total), JSON.stringify(rec.devolvidas));
    for (const k of [gaveta, cofre, banco, maq]) assert.equal(await saldo(k), await soma(k), `saldo do caixa ${k}`);
    /* Cancelados: a venda desfeita entra pelo valor cobrado (R$ 25,50), não pelo preço cheio (R$ 28,33) */
    const { cancelados: canc } = await require('../src/caixa/vendas').doPeriodo({ de: (await visaoGeral({ periodo: 'hoje' }, ADMIN)).periodo.de, ate: (await visaoGeral({ periodo: 'hoje' }, ADMIN)).periodo.ate });
    assert.equal(canc.lista.find((x) => x.num === v1.num)?.valor, 2550, 'v1 desfeita: R$ 25,50 em Cancelados');
    /* No teste, o "dia seguinte" cai no mesmo dia do calendário: Hoje tem os dois turnos */
    await conferirVG('dia 2 (desfez v1 de ontem)', 'hoje', { turnos: [turno1.id, t2.id], falhas: falhasVG });
    await conferirVG('ontem visto no dia 2', '7dias', { turnos: [turno1.id, t2.id], falhas: falhasVG });
  });

  t.diagnostic(`esperado vendas ${esperado.venda}`);
  for (const x of falhasVG) t.diagnostic(`DIVERGENCIA ${x}`);
  assert.deepEqual(falhasVG, []);
});
