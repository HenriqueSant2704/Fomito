// Dinheiro final (07/12): os achados da revisão final de dinheiro (A1 a A4) e as sugestões decididas pelo dono
// (redivisão em centavos, recebido e troco na redivisão, gasto do cliente pelo valor cobrado, lançamento sem categoria).
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pagamentosAbertos, pular } = require('./ajuda-banco');
if (!pular) require('./ajuda-servir').servirAntesDeFechar(require('../src/servicos')); // 12/12: a mesa só fecha servida (ajuda-servir.js)
const { prepararFrente, chave, vaiFalhar } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });
const ADMIN = { usuario: 'dono', nome: 'Dono', perfil: 'admin' };
const GIL = { usuario: 'gil', nome: 'Gil', perfil: 'garcom' };
const c2 = (v) => Math.round(Number(v) * 100);

test('dinheiro final: achados A1 a A4 e sugestões', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const formas = require('../src/formas');
  const taxas = require('../src/caixa/taxas');
  const mov = require('../src/caixa/movimentos');
  const contas = require('../public/compartilhado/js/contas-caixa.js');
  const estado = require('../src/estado');
  const { bebida, lanche, restaurar } = await prepararFrente(db, loja);
  const configAntes = structuredClone(loja.obter().config);
  t.after(async () => { await loja.salvarConfigCompleta(configAntes); await restaurar(); });
  await abrirGaveta(s, 0);
  const doEstado = async () => { let o; await estado.estado({ usuario: ADMIN, query: {}, headers: {}, cliente: null }, { json: (x) => { o = x; } }); return o; };
  /* Visão geral redesenhada (07/12): os números vêm de GET /api/visao-geral (src/visao-geral.js), em centavos */
  const visaoGeral = async () => ({ faturamento: (await require('../src/visao-geral').visaoGeral({ periodo: 'hoje' }, ADMIN)).numeros.faturamento / 100 });
  const totalVendas = async () => contas.resumoVendas(await pagamentosAbertos(db)).vendas;
  const comanda = async (numero) => s.comandaDaEquipe((await db.query('SELECT * FROM comandas WHERE numero = $1', [numero])).rows[0]);
  const naLista = (cmd) => cmd.ajusteValor?.cobrado ?? cmd.total; // caixa.js (vendasDoDia) e estado.js (Visão geral)
  const abrirMesa = async (mesa, qtd) => {
    await s.lancarNaComanda(mesa, [{ id: bebida.id, qtd }], { nome: 'Mesa', por: 'garcom', quem: 'Gil', usuario: GIL });
    return (await db.query('SELECT * FROM comandas WHERE mesa = $1 AND aberta', [mesa])).rows[0];
  };
  const parteDa = async (numero, forma = null) => (await pagamentosAbertos(db)).find((x) => x.comanda === numero && (!forma || x.forma === forma));

  /* ---------- A1: a correção de valor numa mesa chega à Visão geral e à lista da página do dia ---------- */
  await t.test('A1: correção de valor numa mesa: ajusteValor na comanda; Visão geral e página do dia = Total de vendas', async () => {
    const m = await abrirMesa(3, 4);
    const f = await s.fecharComanda(3, { pagamentos: [{ forma: 'pix', valor: Number(m.total) }], esperado: Number(m.total), abertaEm: m.dados.abertaEm }, 'Dono', 'admin', ADMIN);
    const pg = await parteDa(f.numero);
    await s.corrigirMovimento(pg.id, { valor: (c2(pg.valor) - 500) / 100 }, { motivo: 'cortesia' }, 'Dono', 'admin', ADMIN);
    const cmd = await comanda(f.numero);
    assert.equal(c2(cmd.ajusteValor.cobrado), c2(m.total) - 500);
    assert.equal(c2(cmd.ajusteValor.total), c2(m.total));
    assert.equal(c2(cmd.ajusteValor.diferenca), -500);
    assert.equal(cmd.ajusteValor.correcao, true);
    assert.equal(cmd.ajusteValor.motivo, 'Pagamento corrigido no caixa: cortesia');
    assert.equal(cmd.ajusteValor.por, 'Dono');
    assert.equal(c2((await visaoGeral()).faturamento), c2(await totalVendas()), 'Visão geral = Total de vendas');
    assert.equal(c2(naLista(cmd)), c2(m.total) - 500, 'a linha da mesa na página do dia mostra o valor corrigido');

    /* Corrigida de volta para o total: sem ajuste (null), com o anterior no histórico */
    await s.corrigirMovimento((await parteDa(f.numero)).id, { valor: Number(m.total) }, { motivo: 'era o valor cheio' }, 'Dono', 'admin', ADMIN);
    const volta = await comanda(f.numero);
    assert.equal(volta.ajusteValor, null);
    assert.equal(volta.ajusteValorHistorico.length, 1);
    assert.equal(c2(volta.ajusteValorHistorico[0].antes.cobrado), c2(m.total) - 500);
    assert.equal(c2(naLista(volta)), c2(m.total));
    assert.equal(c2((await visaoGeral()).faturamento), c2(await totalVendas()));
  });

  await t.test('A1: mesa com desconto no fechamento e duas partes: a correção soma ao desconto; trocar só a forma mantém o ajuste', async () => {
    const m = await abrirMesa(5, 4);
    const cobrado = c2(m.total) - 200;
    const a = Math.floor(cobrado / 2);
    const f = await s.fecharComanda(5, { pagamentos: [{ forma: 'pix', valor: a / 100 }, { forma: 'debito', valor: (cobrado - a) / 100 }], pessoas: 2,
      ajuste: { cobrado: cobrado / 100, motivo: 'cliente fiel' }, esperado: Number(m.total), abertaEm: m.dados.abertaEm }, 'Dono', 'admin', ADMIN);
    const doFechamento = (await comanda(f.numero)).ajusteValor;
    assert.equal(c2(doFechamento.cobrado), cobrado);
    /* Só a forma: o valor não muda e o ajuste do fechamento fica como está */
    await s.corrigirMovimento((await parteDa(f.numero, 'debito')).id, { forma: 'credito' }, { motivo: 'era crédito' }, 'Dono', 'admin', ADMIN);
    assert.deepEqual((await comanda(f.numero)).ajusteValor, doFechamento);
    /* Valor: menos R$ 1,00 numa parte → cobrado = total − 3,00 (o desconto de 2,00 e a correção de 1,00) */
    const pix = await parteDa(f.numero, 'pix');
    await s.corrigirMovimento(pix.id, { valor: (c2(pix.valor) - 100) / 100 }, { motivo: 'faltou um real' }, 'Dono', 'admin', ADMIN);
    const cmd = await comanda(f.numero);
    assert.equal(c2(cmd.ajusteValor.cobrado), c2(m.total) - 300);
    assert.equal(c2(cmd.ajusteValor.diferenca), -300);
    assert.equal(cmd.ajusteValor.correcao, true);
    assert.deepEqual(cmd.ajusteValorHistorico.map((h) => c2(h.antes.cobrado)), [cobrado], 'o desconto do fechamento vai para o histórico');
    assert.equal(c2((await visaoGeral()).faturamento), c2(await totalVendas()));
  });

  await t.test('A1: mesa com serviço: o total com serviço e a soma das partes batem com o Total de vendas', async () => {
    await loja.salvarConfigCompleta({ ...loja.obter().config, mesa: { ...loja.obter().config.mesa, servico: { ativo: true, bp: 1000, modo: 'incluso' } } });
    try {
      const m = await abrirMesa(6, 3);
      const comServico = c2(m.total) + Math.round(c2(m.total) / 10);
      const f = await s.fecharComanda(6, { pagamentos: [{ forma: 'pix', valor: comServico / 100 }], esperado: comServico / 100, abertaEm: m.dados.abertaEm }, 'Dono', 'admin', ADMIN);
      assert.equal(c2((await comanda(f.numero)).total), comServico, 'o total da comanda fechada inclui o serviço');
      const pg = await parteDa(f.numero);
      await s.corrigirMovimento(pg.id, { valor: (comServico - 300) / 100 }, { motivo: 'cortesia' }, 'Dono', 'admin', ADMIN);
      const cmd = await comanda(f.numero);
      assert.equal(c2(cmd.ajusteValor.total), comServico);
      assert.equal(c2(cmd.ajusteValor.cobrado), comServico - 300);
      assert.equal(c2((await visaoGeral()).faturamento), c2(await totalVendas()), 'Visão geral = Total de vendas, com o serviço');
    } finally {
      await loja.salvarConfigCompleta({ ...loja.obter().config, mesa: configAntes.mesa });
    }
  });

  /* ---------- Redivisão: centavos inteiros; recebido e troco da parte em dinheiro ---------- */
  await t.test('redivisão em centavos inteiros: R$ 0,58 por 2 = 0,29 + 0,29 (antes: 0,28 + 0,30)', async () => {
    const m = await abrirMesa(7, 1);
    const f = await s.fecharComanda(7, { pagamentos: [{ forma: 'pix', valor: Number(m.total) }], esperado: Number(m.total), abertaEm: m.dados.abertaEm }, 'Dono', 'admin', ADMIN);
    await s.corrigirMovimento((await parteDa(f.numero)).id, { valor: 0.58 }, { motivo: 'promoção' }, 'Dono', 'admin', ADMIN);
    const r = await s.redividirComanda(f.numero, { pessoas: 2, forma: 'pix', motivo: 'eram dois' }, 'Dono');
    assert.deepEqual(r.valores, [0.29, 0.29]);
    const r3 = await s.redividirComanda(f.numero, { pessoas: 3, forma: 'pix', motivo: 'eram três' }, 'Dono');
    assert.deepEqual(r3.valores.map(c2), [19, 19, 20], 'a diferença de centavos fica na última parte');
    const soma = (await pagamentosAbertos(db)).filter((x) => x.comanda === f.numero).reduce((a, x) => a + c2(x.valor), 0);
    assert.equal(soma, 58);
  });

  await t.test('redivisão: a parte em dinheiro fica com recebido = valor e troco zero', async () => {
    const m = await abrirMesa(8, 2);
    const recebido = Math.ceil(Number(m.total) / 10) * 10 + 10;
    const f = await s.fecharComanda(8, { pagamentos: [{ forma: 'dinheiro', valor: Number(m.total), recebido }], esperado: Number(m.total), abertaEm: m.dados.abertaEm }, 'Dono', 'admin', ADMIN);
    assert.equal(c2((await parteDa(f.numero, 'dinheiro')).recebido), recebido * 100);
    const r = await s.redividirComanda(f.numero, { pessoas: 2, forma: 'pix', motivo: 'eram dois' }, 'Dono');
    const din = await parteDa(f.numero, 'dinheiro');
    assert.equal(c2(din.valor), c2(r.valores[0]));
    assert.equal(c2(din.recebido), c2(din.valor), 'sem o recebido antigo, maior que a parte');
    assert.equal(c2(din.troco || 0), 0);
  });

  /* ---------- A2: duas retiradas não prontas juntas: recusa ---------- */
  await t.test('A2: duas retiradas não prontas no recebimento conjunto: recusa, nada é gravado', async () => {
    const { rows: [taxaAntes] } = await db.query("SELECT taxa_bp, taxa_fixa FROM formas_pagamento WHERE codigo = 'credito'");
    await db.query("UPDATE formas_pagamento SET taxa_bp = 199, taxa_fixa = 50 WHERE codigo = 'credito'");
    formas.invalidar();
    try {
      const ret = async () => {
        const p = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Ret', itens: [[lanche.id, 1]] }, { equipe: true, por: 'Dono', perfil: 'admin', usuario: ADMIN });
        await s.avancarPedido(p.num, { de: 'novo' }, 'Dono', 'admin', ADMIN);
        return s.pedidoDaLinha((await db.query('SELECT * FROM pedidos WHERE num = $1', [p.num])).rows[0]);
      };
      const a = await ret(); const b = await ret();
      assert.notEqual(a.status, 'pronto');
      const total = c2(a.total) + c2(b.total);
      const movs = async () => Number((await db.query('SELECT count(*) FROM caixa_movimentos')).rows[0].count);
      const antes = await movs();
      await vaiFalhar(() => s.receberJuntas({ contas: [{ tipo: 'pedido', id: a.num, esperado: a.total }, { tipo: 'pedido', id: b.num, esperado: b.total }], pagamentos: [{ forma: 'credito', valor: total / 100 }], chave: chave() }, 'Dono', 'admin', ADMIN),
        400, new RegExp(`^Os pedidos #${a.num} e #${b.num} ainda não estão prontos\\. No recebimento conjunto entra só uma retirada que não está pronta`));
      assert.equal(await movs(), antes, 'nada entrou no caixa');
      const { rows } = await db.query("SELECT num FROM pedidos WHERE num = ANY($1::int[]) AND dados ? 'pagoCom'", [[a.num, b.num]]);
      assert.equal(rows.length, 0, 'nenhum dos dois ficou pago');

      /* Uma não pronta com uma mesa: continua valendo, e a fixa fica na mesa (que não se cancela) */
      const m = await abrirMesa(9, 2);
      const soma = c2(a.total) + c2(m.total);
      const r = await s.receberJuntas({ contas: [{ tipo: 'pedido', id: a.num, esperado: a.total }, { tipo: 'mesa', id: 9, esperado: Number(m.total), abertaEm: m.dados.abertaEm }],
        pagamentos: [{ forma: 'credito', valor: soma / 100 }], chave: chave() }, 'Dono', 'admin', ADMIN);
      const numero = r.contas.find((x) => x.tipo === 'mesa').comanda.numero;
      const taxa = async (where, arg) => Number((await db.query(`SELECT COALESCE(sum(valor),0)::int AS v FROM caixa_movimentos WHERE origem='taxa' AND status='ativo' AND ${where}`, [arg])).rows[0].v);
      assert.equal(await taxa('pedido = $1', a.num) + await taxa('comanda = $1', numero), taxas.calcular(soma, 199, 50));
      await s.cancelarPedido(a.num, 'Dono', 'desistiu', { usuario: ADMIN });
      assert.ok(await taxa('comanda = $1', numero) >= 50, 'a fixa da passada ficou na mesa');
      await s.cancelarPedido(b.num, 'Dono', 'teste'); // não deixa pedido em aberto
    } finally {
      await db.query("UPDATE formas_pagamento SET taxa_bp = $1, taxa_fixa = $2 WHERE codigo = 'credito'", [taxaAntes.taxa_bp, taxaAntes.taxa_fixa]);
      formas.invalidar();
    }
  });

  /* ---------- A3: redividir uma mesa recebida junto: recusa ---------- */
  await t.test('A3: "Refazer a divisão" numa mesa recebida junto com outras contas: recusa; o crédito fica o da maquininha', async () => {
    const p = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Ret', itens: [[bebida.id, 1]] }, { equipe: true, por: 'Dono', perfil: 'admin', usuario: ADMIN });
    await s.avancarPedido(p.num, { de: 'novo' }, 'Dono', 'admin', ADMIN); // só bebida: já fica pronto
    const pp = s.pedidoDaLinha((await db.query('SELECT * FROM pedidos WHERE num = $1', [p.num])).rows[0]);
    const m = await abrirMesa(4, 3);
    const total = c2(pp.total) + c2(m.total);
    const cred = total - 500;
    const r = await s.receberJuntas({ contas: [{ tipo: 'pedido', id: p.num, esperado: pp.total }, { tipo: 'mesa', id: 4, esperado: Number(m.total), abertaEm: m.dados.abertaEm }],
      pagamentos: [{ forma: 'credito', valor: cred / 100 }, { forma: 'dinheiro', valor: 5, recebido: 5 }], chave: chave() }, 'Dono', 'admin', ADMIN);
    const numero = r.contas.find((x) => x.tipo === 'mesa').comanda.numero;
    const credAtivo = async () => (await db.query("SELECT COALESCE(sum(valor),0)::int AS v FROM caixa_movimentos WHERE origem='venda' AND status='ativo' AND forma='credito' AND (pedido = $1 OR comanda = $2)", [p.num, numero])).rows[0].v;
    assert.equal(await credAtivo(), cred);
    await vaiFalhar(() => s.redividirComanda(numero, { pessoas: 3, forma: 'pix', motivo: 'eram três' }, 'Dono'), 409,
      /^Esta mesa foi recebida junto com outras contas: use Corrigir pagamento\.$/);
    assert.equal(await credAtivo(), cred, 'o crédito no caixa continua o que passou na maquininha');
  });

  /* ---------- A4 → convênio com crédito (decisão do dono, 07/12): tirar um pedido já quitado deixa crédito ---------- */
  await t.test('A4 (decisão do dono): tirar do convênio um pedido já pago no acerto deixa crédito a favor; o caixa não muda; o que ainda não foi pago sai normalmente', async () => {
    const TEL = '62999990002';
    await s.definirConvenio(TEL, { ativo: true, cpf: '52998224725', limite: 0, diaFechamento: 10, empresa: 'Oficina', nome: 'Carlos' }, 'Dono');
    const v = await s.venderNaFrente({ itens: [{ id: bebida.id, qtd: 2 }], telefone: TEL, pagamentos: [{ forma: 'convenio' }], chave: chave() }, 'Dono', 'admin', ADMIN);
    await s.receberConvenio(TEL, { valor: Number(v.total), forma: 'pix', chave: chave() }, 'Dono', 'admin', ADMIN);
    /* O dinheiro do caixa: os pagamentos do turno (sem as vendas no convênio, que não são dinheiro), os saldos e os movimentos */
    const dinheiro = async () => JSON.stringify({ pags: (await pagamentosAbertos(db)).filter((p) => p.forma !== 'convenio'),
      contas: (await db.query('SELECT id, saldo FROM caixa_contas ORDER BY id')).rows, movs: (await db.query('SELECT count(*)::int AS n FROM caixa_movimentos')).rows[0].n });
    const caixaAntes = await dinheiro();
    const r = await s.estornarConvenio(TEL, { num: v.num, motivo: 'lançado errado' }, 'Dono');
    assert.equal(c2(r.credito), c2(v.total), 'o pedido inteiro já estava pago: vira crédito');
    assert.equal(c2(r.devido), -c2(v.total), 'devido negativo = crédito a favor do cliente');
    assert.equal((await db.query('SELECT status FROM pedidos WHERE num = $1', [v.num])).rows[0].status, 'cancelado', 'o pedido saiu do convênio');
    assert.equal(await dinheiro(), caixaAntes, 'o caixa não muda: o Pix do acerto continua');
    assert.deepEqual(r.creditos.map((k) => [k.num, c2(k.valor), k.por, k.motivo]), [[v.num, c2(v.total), 'Dono', 'lançado errado']]);
    /* Outro cliente: uma compra ainda não paga sai como sempre, sem crédito */
    const TEL2 = '62999990003';
    await s.definirConvenio(TEL2, { ativo: true, cpf: '52998224725', limite: 0, diaFechamento: 10, empresa: '', nome: 'Célia' }, 'Dono');
    const w = await s.venderNaFrente({ itens: [{ id: bebida.id, qtd: 1 }], telefone: TEL2, pagamentos: [{ forma: 'convenio' }], chave: chave() }, 'Dono', 'admin', ADMIN);
    const r2 = await s.estornarConvenio(TEL2, { num: w.num, motivo: 'lançado errado' }, 'Dono');
    assert.equal(r2.devido, 0);
    assert.equal(r2.credito, 0);
    assert.deepEqual(r2.creditos, []);
  });

  /* ---------- Clientes: o gasto é o valor cobrado ---------- */
  await t.test('Clientes: o gasto soma o valor cobrado (outro valor do pagamento ou desconto do pedido), não o total bruto', async () => {
    const TEL = '62999990077';
    await db.query("INSERT INTO clientes (telefone, nome) VALUES ($1, 'Rita Gasto') ON CONFLICT (telefone) DO NOTHING", [TEL]);
    const inserir = (status, dados) => db.query("INSERT INTO pedidos (modo, status, telefone, dados, total) VALUES ('local', $1, $2, $3, 10)",
      [status, TEL, { modo: 'local', itens: [], cliente: 'Rita Gasto', ...dados }]);
    await inserir('concluido', { ajusteValor: { total: 10, cobrado: 8, diferenca: -2, motivo: 'cortesia' } });
    await inserir('concluido', { ajustePedido: { tipo: 'desconto', valor: 1.5, motivo: 'cliente fiel' } });
    await inserir('concluido', { ajustePedido: { tipo: 'acrescimo', valor: 1, motivo: 'embalagem' }, ajusteValor: null });
    await inserir('concluido', {});
    await inserir('cancelado', {});
    estado.limparCacheClientes();
    const cli = (await doEstado()).clientes.find((x) => x.telefone === TEL);
    assert.equal(cli.pedidos, 4);
    assert.equal(c2(cli.gasto), 800 + 850 + 1100 + 1000);
    assert.equal(c2(cli.ticket), Math.round((800 + 850 + 1100 + 1000) / 4));
  });

  /* ---------- Lançamento manual sem categoria: 400 ---------- */
  await t.test('lançamento manual sem categoria (ou com uma que não é número): 400 "Escolha a categoria."', async () => {
    const { rows: [banco] } = await db.query("SELECT id FROM caixa_contas WHERE papel = 'banco' LIMIT 1");
    for (const categoria of [undefined, null, '', 'abc', 99999999999]) {
      await vaiFalhar(() => mov.lancarManual({ caixa: banco.id, direcao: 'saida', valor: 500, ...(categoria === undefined ? {} : { categoria }) }, ADMIN), 400, /^Escolha a categoria\.$/);
    }
  });
});

/* A2 na tela (public/painel/frente.js) num navegador de mentira (node:vm): duas retiradas não prontas marcadas */
test('A2 na tela: duas retiradas não prontas marcadas: aviso, botão desligado e nada é reservado', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const fonte = fs.readFileSync(path.join(__dirname, '..', 'public', 'painel', 'frente.js'), 'utf8');
  const api = [];
  const avisos = [];
  const nada = { addEventListener() {} };
  const agora = Date.now();
  const p12 = { num: 12, modo: 'local', status: 'preparo', criadoEm: agora - 5000, total: 20, cliente: 'Ana' };
  const p13 = { num: 13, modo: 'local', status: 'novo', criadoEm: agora - 1000, total: 7.5, cliente: 'Bia' };
  const p14 = { num: 14, modo: 'local', status: 'pronto', criadoEm: agora - 500, total: 10, cliente: 'Caio' };
  const ctx = vm.createContext({
    console, Date, JSON, Math, Number, String, Set, Map, Proxy, Promise, Error,
    document: nada, window: nada, setInterval: () => 1, clearInterval() {}, crypto: { randomUUID: () => 'chave-de-teste-1' },
    $: () => null, toast: (msg, tipo) => avisos.push([msg, tipo]), moeda: (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`,
    pode: () => true, icone: () => '', nomeDoCliente: (p) => p.cliente, pedidosSincronizados() {},
    Fomito: {
      NOMES_FORMAS: {}, iconeForma: () => '', esc: (t) => String(t ?? ''),
      comandas: { abertas: () => [], mesaTexto: (n) => `Mesa ${String(n).padStart(2, '0')}`, totalComServico: (c) => c.total },
      pedidos: { lista: () => [p14, p13, p12], pagoAntes: () => false, aCobrar: (p) => p.total },
      turno: { conferir: () => true },
      sincronizar: async () => {},
      api: async (metodo, url, corpo) => { api.push([url, JSON.stringify(corpo)]); return {}; },
    },
  });
  vm.runInContext(fonte, ctx);
  const rodar = (codigo) => vm.runInContext(codigo, ctx);
  rodar('frEntrarJuntas(); frMarcarJunta("pedido:12"); frMarcarJunta("pedido:13"); frMarcarJunta("pedido:14")');
  const detalhe = rodar('frDetalheJuntas()');
  assert.match(detalhe, /Os pedidos #12 e #13 ainda não estão prontos\. No recebimento conjunto entra só uma retirada que não está pronta/);
  assert.match(detalhe, /data-fr-juntas-receber disabled>Deixe só uma retirada não pronta</);
  await rodar('frReceberJuntas()');
  assert.equal(api.length, 0, 'nada é reservado');
  assert.match(avisos.at(-1)[0], /^Os pedidos #12 e #13 ainda não estão prontos/);
  /* Desmarcou uma: volta a valer (uma não pronta e uma pronta) */
  rodar('frMarcarJunta("pedido:13")');
  assert.match(rodar('frDetalheJuntas()'), /Receber juntas \(2\) · R\$ 30,00/);
});
