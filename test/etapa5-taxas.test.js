// Etapa 5 · lote 3: taxa da forma de pagamento e modo configurável (config.caixa.taxaModo).
//   • cálculo em centavos: min(valor, round(valor × bp / 10000) + fixa);
//   • a venda guarda a fotografia detalhes.taxa no primeiro lançamento do pagamento (nos dois modos);
//   • modo 'lancar' (padrão): saída origem 'taxa' (categoria taxa_cartao; no app, comissao_app), mesma forma, caixa,
//     sessão e data, chave ":maq"; cancelada junto com a venda (correção, desfeita, estorno);
//   • modo 'relatorio': nada sai do caixa; a taxa aparece só no relatório;
//   • correção: mesma forma = taxa da época (sem fotografia: 0); forma diferente = taxa atual;
//   • devolução de outro dia não devolve a taxa; a conferência do fechamento continua bruta;
//   • mov.cancelar recusa a taxa; relatório "Formas de pagamento" com Bruto, Taxa e Líquido; rota PUT /financeiro/taxa-modo.
// Com as taxas zeradas da carga, nada muda: etapa5-publicacao-neutra.test.js.
process.env.ESTOQUE = '1'; // a Frente de caixa de teste usa o mesmo preparo da Etapa 3
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, ADMIN, ATENDENTE, pular } = require('./ajuda-banco');
const { prepararFrente, chave, vaiFalhar } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('etapa 5 · lote 3: cálculo da taxa', () => {
  const { calcular } = require('../src/caixa/taxas');
  assert.equal(calcular(10000, 319, 0), 319, '3,19% de R$ 100,00');
  assert.equal(calcular(1050, 319, 0), 33, 'arredonda: 33,495 → 33');
  assert.equal(calcular(1000, 0, 50), 50, 'só a fixa');
  assert.equal(calcular(1000, 199, 50), 70, 'percentual + fixa');
  assert.equal(calcular(30, 319, 50), 30, 'nunca passa do valor');
  assert.equal(calcular(0, 319, 50), 0);
  assert.equal(calcular(1000, 0, 0), 0);
});

test('etapa 5 · lote 3: taxa da forma no caixa', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const formas = require('../src/formas');
  const mov = require('../src/caixa/movimentos');
  const sessoes = require('../src/caixa/sessoes');
  const taxas = require('../src/caixa/taxas');
  const { bebida, agua, restaurar } = await prepararFrente(db, loja);
  const configAntes = structuredClone(loja.obter().config);
  t.after(async () => { await loja.salvarConfigCompleta(configAntes); await restaurar(); }); // restaurar por último: grava o cardápio e a configuração de antes no banco
  const idDo = async (papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;
  const gaveta = await idDo('gaveta');
  const maq = await idDo('maquininha');
  const banco = await idDo('banco');
  const definirTaxa = async (codigo, bp, fixa = 0) => {
    await db.query('UPDATE formas_pagamento SET taxa_bp = $2, taxa_fixa = $3 WHERE codigo = $1', [codigo, bp, fixa]);
    formas.invalidar();
  };
  /** Os lançamentos de um pagamento do turno (venda e taxa), na ordem */
  const doPagamento = async (ref) => (await db.query(`
    SELECT m.id, m.caixa, m.sessao, m.data::text AS data, m.direcao, m.origem, m.valor::int AS valor, m.forma, m.status, m.chave, m.detalhes, cat.codigo AS categoria
    FROM caixa_movimentos m LEFT JOIN caixa_categorias cat ON cat.id = m.categoria WHERE m.detalhes->>'ref' = $1 ORDER BY m.id`, [String(ref)])).rows;
  const ativos = async (ref) => (await doPagamento(ref)).filter((x) => x.status === 'ativo');
  await abrirGaveta(s, 0);
  assert.equal(taxas.modo(), 'lancar', 'o padrão é lançar');

  await t.test('sem taxa no cadastro: nada muda (sem fotografia e sem saída)', async () => {
    const v = await s.vendaRapida({ descricao: 'Refri', forma: 'credito', valor: 10 }, 'Ana');
    const linhas = await doPagamento(v.id);
    assert.equal(linhas.length, 1);
    assert.equal('taxa' in linhas[0].detalhes, false);
  });

  let vendaCredito;
  await t.test('modo lançar: fotografia na venda e a saída "Taxa da maquininha" no mesmo caixa, forma, sessão e data', async () => {
    await definirTaxa('credito', 319);
    vendaCredito = await s.vendaRapida({ descricao: 'Combo', forma: 'credito', valor: 100 }, 'Ana');
    const [venda, saida] = await doPagamento(vendaCredito.id);
    assert.deepEqual(venda.detalhes.taxa, { bp: 319, fixa: 0, valor: 319, modo: 'lancar' });
    assert.deepEqual([venda.origem, venda.valor, venda.caixa], ['venda', 10000, maq]);
    assert.deepEqual([saida.direcao, saida.origem, saida.valor, saida.forma, saida.caixa, saida.sessao, saida.data, saida.categoria],
      ['saida', 'taxa', 319, 'credito', venda.caixa, venda.sessao, venda.data, 'taxa_cartao']);
    assert.equal(saida.chave, `${venda.chave}:maq`);
    assert.equal(saida.detalhes.venda, Number(venda.id));
    assert.equal((await mov.saldosPorForma(db, [maq]))[maq].cartao, 1000 + 10000 - 319, 'o caixa fica líquido');
    await vaiFalhar(() => mov.cancelar(saida.id, { motivo: 'teste' }, ADMIN), 409, /A taxa da maquininha acompanha a venda/);
  });

  await t.test('correção na mesma forma: a taxa da época, mesmo com o cadastro mudado', async () => {
    await definirTaxa('credito', 500);
    await s.corrigirMovimento(vendaCredito.id, { valor: 80 }, { motivo: 'desconto' }, 'Dono', 'admin');
    const linhas = await doPagamento(vendaCredito.id);
    assert.deepEqual(linhas.filter((x) => x.status === 'cancelado').map((x) => x.origem), ['venda', 'taxa'], 'a venda e a taxa antigas saem juntas');
    const [venda, saida] = linhas.filter((x) => x.status === 'ativo');
    assert.deepEqual(venda.detalhes.taxa, { bp: 319, fixa: 0, valor: 255, modo: 'lancar' }, '3,19% de R$ 80,00');
    assert.deepEqual([saida.origem, saida.valor], ['taxa', 255]);
  });

  await t.test('correção para outra forma: a taxa atual da forma nova', async () => {
    await definirTaxa('debito', 150, 10);
    await s.corrigirMovimento(vendaCredito.id, { forma: 'debito' }, { motivo: 'era débito' }, 'Ana', 'atendente');
    const [venda, saida] = await ativos(vendaCredito.id);
    assert.deepEqual(venda.detalhes.taxa, { bp: 150, fixa: 10, valor: 130, modo: 'lancar' }, '1,5% de R$ 80,00 + R$ 0,10');
    assert.deepEqual([saida.forma, saida.valor], ['debito', 130]);
  });

  await t.test('venda antiga sem fotografia: a correção na mesma forma fica sem taxa', async () => {
    await definirTaxa('pix', 0);
    const v = await s.vendaRapida({ descricao: 'Água', forma: 'pix', valor: 20 }, 'Ana');
    await definirTaxa('pix', 99);
    await s.corrigirMovimento(v.id, { valor: 18 }, { motivo: 'troco' }, 'Dono', 'admin');
    const linhas = await ativos(v.id);
    assert.equal(linhas.length, 1);
    assert.equal('taxa' in linhas[0].detalhes, false);
    await definirTaxa('pix', 0);
  });

  await t.test('venda rápida desfeita: a taxa sai junto', async () => {
    const v = await s.vendaRapida({ descricao: 'Bala', forma: 'debito', valor: 10 }, 'Ana');
    assert.equal((await ativos(v.id)).length, 2);
    await s.desfazerVendaRapida(String(v.id), { motivo: 'errado' }, 'Ana');
    assert.deepEqual((await ativos(v.id)), []);
  });

  await t.test('Frente de caixa com várias formas: uma taxa por parte', async () => {
    const preco = Math.round((bebida.preco + agua.preco) * 100);
    const debito = Math.round(bebida.preco * 100);
    const p = await s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 1 }, { id: agua.id, qtd: 1 }],
      pagamentos: [{ forma: 'debito', valor: debito / 100 }, { forma: 'credito', valor: (preco - debito) / 100 }] }, 'Ana', 'atendente');
    const { rows } = await db.query("SELECT origem, forma, valor::int AS valor FROM caixa_movimentos WHERE pedido = $1 AND status = 'ativo' ORDER BY id", [p.num]);
    assert.deepEqual(rows.filter((x) => x.origem === 'taxa').map((x) => [x.forma, x.valor]),
      [['debito', taxas.calcular(debito, 150, 10)], ['credito', taxas.calcular(preco - debito, 500, 0)]]);
  });

  await t.test('mesa paga em partes: uma taxa por parte; o dinheiro não tem taxa', async () => {
    await definirTaxa('dinheiro', 100); // mesmo configurada por engano, dinheiro não tem taxa
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES (8, $1, 90)', [{ mesa: 8, rodadas: [], abertaPor: 'equipe', abertaEm: Date.now() }]);
    await s.fecharComanda(8, { pagamentos: [{ forma: 'dinheiro', valor: 40, recebido: 50 }, { forma: 'debito', valor: 30 }, { forma: 'credito', valor: 20 }], pessoas: 3, esperado: 90 }, 'Gil', 'garcom');
    const { rows } = await db.query("SELECT origem, forma, valor::int AS valor FROM caixa_movimentos WHERE comanda IS NOT NULL AND status = 'ativo' AND origem = 'taxa' ORDER BY id");
    assert.deepEqual(rows.map((x) => [x.forma, x.valor]), [['debito', 55], ['credito', 100]]);
    await definirTaxa('dinheiro', 0);
  });

  await t.test('"Pago no app": a comissão do app', async () => {
    await db.query("UPDATE formas_pagamento SET ativa = true, caixas = $1, taxa_bp = 1200 WHERE codigo = 'app'", [[banco]]);
    formas.invalidar();
    /* Pedido de outro app lançado pela loja, já pago ("Já foi pago" com o total mostrado) */
    const total = Math.round((bebida.preco + loja.obter().cardapio.lanchonete.taxaEntrega) * 100) / 100;
    const pedido = await s.criarPedido({ painel: true, modo: 'entrega', cliente: 'App', telefone: '17992319542', rua: 'Rua 6', numero: '10', bairro: 'Centro', pag: 'app',
      itens: [{ id: bebida.id, qtd: 1 }], pagoAntes: { forma: 'app', esperado: total } }, { equipe: true, por: 'Dono', perfil: 'admin' });
    const { rows } = await db.query("SELECT cat.codigo, m.valor::int AS valor, m.descricao FROM caixa_movimentos m JOIN caixa_categorias cat ON cat.id = m.categoria WHERE m.pedido = $1 AND m.origem = 'taxa'", [pedido.num]);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].codigo, 'comissao_app');
    assert.match(rows[0].descricao, /^Comissão do app · /);
    await db.query("UPDATE formas_pagamento SET ativa = false, taxa_bp = 0 WHERE codigo = 'app'");
    formas.invalidar();
  });

  let pagoAntes;
  await t.test('pago antes e cancelado no mesmo dia: o estorno leva a taxa junto', async () => {
    const entrega = { painel: true, modo: 'entrega', cliente: 'Rita', telefone: '17992319542', rua: 'Rua 6', numero: '10', bairro: 'Centro', pag: 'credito', itens: [{ id: bebida.id, qtd: 1 }] };
    const p = await s.criarPedido(entrega, { equipe: true, por: 'Ana' });
    await s.pagarPedido(p.num, { forma: 'credito', esperado: p.total }, 'Ana');
    const { rows: antes } = await db.query("SELECT origem FROM caixa_movimentos WHERE pedido = $1 AND status = 'ativo' ORDER BY id", [p.num]);
    assert.ok(antes.some((x) => x.origem === 'taxa'));
    await s.cancelarPedido(p.num, 'Ana', 'Cliente desistiu');
    const { rows } = await db.query("SELECT origem FROM caixa_movimentos WHERE pedido = $1 AND status = 'ativo'", [p.num]);
    assert.deepEqual(rows, []);
    /* Outro, pago antes, que será devolvido amanhã */
    pagoAntes = await s.criarPedido(entrega, { equipe: true, por: 'Ana' });
    await s.pagarPedido(pagoAntes.num, { forma: 'credito', esperado: pagoAntes.total }, 'Ana');
  });

  await t.test('conferência do fechamento continua bruta', async () => {
    /* O crédito passa a entrar também na gaveta (caixa que abre e fecha): a venda e a taxa caem na sessão dela */
    await db.query("UPDATE formas_pagamento SET caixas = array_append(caixas, $1) WHERE codigo = 'credito'", [gaveta]);
    formas.invalidar();
    const v = await s.vendaRapida({ descricao: 'Combo', forma: 'credito', valor: 40, caixa: gaveta }, 'Ana');
    const [venda, saida] = await ativos(v.id);
    assert.deepEqual([venda.caixa, saida.caixa, saida.sessao, saida.origem, saida.valor], [gaveta, gaveta, venda.sessao, 'taxa', 200]);
    const { rows: [sessao] } = await db.query('SELECT id FROM caixa_sessoes WHERE caixa = $1 AND aberta', [gaveta]);
    const { rows: [bruto] } = await db.query(`SELECT COALESCE(sum(valor), 0)::int AS v FROM caixa_movimentos
      WHERE sessao = $1 AND status = 'ativo' AND origem = 'venda' AND forma = 'credito'`, [sessao.id]);
    assert.ok(bruto.v >= 4000);
    assert.equal((await sessoes.totais(db, sessao.id)).credito, bruto.v, 'o esperado do cartão é o bruto (a taxa não desconta)');
  });

  await t.test('relatório "Formas de pagamento": Bruto, Taxa e Líquido', async () => {
    const r = await require('../src/caixa/relatorios').gerar('formas', { periodo: '7dias' }, ADMIN);
    const credito = r.formas.find((x) => x.forma === 'credito');
    const { rows: [tx] } = await db.query(`SELECT COALESCE(sum((detalhes->'taxa'->>'valor')::int), 0)::int AS v FROM caixa_movimentos
      WHERE status = 'ativo' AND origem = 'venda' AND forma = 'credito' AND detalhes ? 'taxa'`);
    assert.equal(credito.taxa, tx.v);
    assert.ok(credito.taxa > 0);
    assert.equal(credito.liquido, credito.bruto - credito.taxa);
    assert.equal(r.liquido, r.total - r.taxa);
  });

  await t.test('devolução de outro dia: a taxa não é devolvida', async () => {
    const pendentes = (await db.query("SELECT num, status FROM pedidos WHERE status NOT IN ('concluido', 'cancelado')")).rows;
    await db.query("UPDATE pedidos SET status = 'concluido' WHERE num = ANY($1)", [pendentes.map((x) => x.num)]);
    const g = (await mov.saldosPorForma(db, [gaveta]))[gaveta];
    const { rows: [sess] } = await db.query('SELECT id FROM caixa_sessoes WHERE caixa = $1 AND aberta', [gaveta]);
    const tot = await sessoes.totais(db, sess.id);
    await fecharGaveta(s, { contado: g.dinheiro / 100, credito: tot.credito / 100, debito: tot.debito / 100 }, 'Ana');
    for (const x of pendentes) await db.query('UPDATE pedidos SET status = $2 WHERE num = $1', [x.num, x.status]);
    await abrirGaveta(s, g.dinheiro / 100);
    await s.cancelarPedido(pagoAntes.num, 'Ana', 'Cliente desistiu');
    const { rows } = await db.query("SELECT origem, direcao, status FROM caixa_movimentos WHERE pedido = $1 ORDER BY id", [pagoAntes.num]);
    assert.deepEqual(rows.map((x) => [x.origem, x.status]), [['venda', 'ativo'], ['venda', 'ativo'], ['taxa', 'ativo'], ['estorno', 'ativo']], 'a venda (lanche e taxa de entrega) fica, a taxa da maquininha fica e a devolução sai à parte');
  });

  await t.test('modo relatório: fotografia sem saída', async () => {
    await taxas.definirModo({ modo: 'relatorio' }, ADMIN);
    assert.equal(loja.obter().config.caixa.taxaModo, 'relatorio');
    const v = await s.vendaRapida({ descricao: 'Combo', forma: 'credito', valor: 50 }, 'Ana');
    const linhas = await doPagamento(v.id);
    assert.equal(linhas.length, 1, 'só a venda: o caixa fica bruto');
    assert.deepEqual(linhas[0].detalhes.taxa, { bp: 500, fixa: 0, valor: 250, modo: 'relatorio' });
    await vaiFalhar(() => taxas.definirModo({ modo: 'outro' }, ADMIN), 400, /Escolha como a taxa entra/);
    await vaiFalhar(() => taxas.definirModo({ modo: 'lancar' }, ATENDENTE), 403);
    await taxas.definirModo({ modo: 'lancar' }, ADMIN);
  });

  await t.test('a configuração guarda só os dois modos', async () => {
    await loja.salvarConfigCompleta({ ...loja.obter().config, caixa: { ...loja.obter().config.caixa, taxaModo: 'qualquer' } });
    assert.equal(loja.obter().config.caixa.taxaModo, 'lancar');
    assert.equal(loja.configPublica(loja.obter().config).caixa.taxaModo, 'lancar');
  });
});

/* ---------- Lote 3c: correções da revisão do lote 3 ---------- */
test('etapa 5 · lote 3c: modo da época, nomes da saída, auditoria, devolução no caixa líquido e relatório', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const formas = require('../src/formas');
  const mov = require('../src/caixa/movimentos');
  const taxas = require('../src/caixa/taxas');
  const configAntes = structuredClone(loja.obter().config);
  t.after(() => loja.salvarConfigCompleta(configAntes));
  const maq = (await db.query("SELECT id FROM caixa_contas WHERE papel = 'maquininha'")).rows[0].id;
  const definirTaxa = async (codigo, bp, fixa = 0) => {
    await db.query('UPDATE formas_pagamento SET taxa_bp = $2, taxa_fixa = $3 WHERE codigo = $1', [codigo, bp, fixa]);
    formas.invalidar();
  };
  const linhas = async (ref) => (await db.query(`SELECT origem, valor::int AS valor, status, descricao, detalhes->'taxa' AS taxa
    FROM caixa_movimentos WHERE detalhes->>'ref' = $1 ORDER BY id`, [String(ref)])).rows;
  const ativas = async (ref) => (await linhas(ref)).filter((x) => x.status === 'ativo');
  await abrirGaveta(s, 0);
  await definirTaxa('credito', 319);

  await t.test('A. venda no modo lançar, modo trocado para relatório, correção na mesma forma: continua lançada (modo da época)', async () => {
    await taxas.definirModo({ modo: 'lancar' }, ADMIN);
    const v = await s.vendaRapida({ descricao: 'Combo', forma: 'credito', valor: 100 }, 'Ana');
    await taxas.definirModo({ modo: 'relatorio' }, ADMIN);
    await s.corrigirMovimento(v.id, { valor: 99.99 }, { motivo: 'valor' }, 'Dono', 'admin');
    const a = await ativas(v.id);
    assert.deepEqual(a.map((x) => [x.origem, x.valor]), [['venda', 9999], ['taxa', 319]]);
    assert.equal(a[0].taxa.modo, 'lancar');
  });

  await t.test('A2. venda no modo relatório, modo trocado para lançar, correção na mesma forma: continua sem saída', async () => {
    await taxas.definirModo({ modo: 'relatorio' }, ADMIN);
    const v = await s.vendaRapida({ descricao: 'Combo', forma: 'credito', valor: 50 }, 'Ana');
    await taxas.definirModo({ modo: 'lancar' }, ADMIN);
    await s.corrigirMovimento(v.id, { valor: 49 }, { motivo: 'valor' }, 'Dono', 'admin');
    const a = await ativas(v.id);
    assert.deepEqual(a.map((x) => x.origem), ['venda']);
    assert.equal(a[0].taxa.modo, 'relatorio');
    /* Forma diferente: o modo atual (lançar) */
    await definirTaxa('debito', 100);
    await s.corrigirMovimento(v.id, { forma: 'debito' }, { motivo: 'era débito' }, 'Ana', 'atendente');
    assert.deepEqual((await ativas(v.id)).map((x) => [x.origem, x.valor]), [['venda', 4900], ['taxa', 49]]);
  });

  await t.test('a troca do modo fica na auditoria (quem, quando, antes e depois)', async () => {
    const { rows } = await db.query("SELECT por, antes, depois FROM caixa_auditoria WHERE acao = 'taxa_modo' ORDER BY id");
    assert.deepEqual(rows.slice(-2).map((x) => [x.antes.taxaModo, x.depois.taxaModo]), [['lancar', 'relatorio'], ['relatorio', 'lancar']]);
    assert.equal(rows.at(-1).por, ADMIN.nome);
  });

  await t.test('o nome da saída segue o tipo da forma', async () => {
    await definirTaxa('pix', 99);
    const v = await s.vendaRapida({ descricao: 'Água', forma: 'pix', valor: 10 }, 'Ana');
    assert.match((await ativas(v.id))[1].descricao, /^Taxa do Pix · /);
    assert.equal(taxas.nomeDaTaxa('credito'), 'Taxa da maquininha');
    assert.equal(taxas.nomeDaTaxa('vale_refeicao'), 'Taxa do vale');
    assert.equal(taxas.nomeDaTaxa('app'), 'Comissão do app');
    await definirTaxa('pix', 0);
  });

  await t.test('relatório: o líquido do total é sobre o total das formas', async () => {
    const r = await require('../src/caixa/relatorios').gerar('formas', { periodo: '7dias' }, ADMIN);
    assert.equal(r.liquido, r.totalFormas - r.taxa);
  });

  await t.test('devolução de outro dia num caixa líquido: a mensagem explica a taxa já descontada', async () => {
    const { rows: [{ num }] } = await db.query("INSERT INTO pedidos (modo, status, dados, total) VALUES ('local', 'preparo', $1, 100) RETURNING num", [{ modo: 'local', itens: [], cliente: 'Hugo', pag: 'credito' }]);
    /* A maquininha só com esta venda: esvazia o cartão que já estava nela (vai para o banco, como no fechamento) */
    const cartao = (await mov.saldosPorForma(db, [maq]))[maq].cartao;
    if (cartao > 0) {
      const banco = (await db.query("SELECT id FROM caixa_contas WHERE papel = 'banco'")).rows[0].id;
      await require('../src/caixa/repasses').repassarTela({ origem: maq, destino: banco, valor: cartao, forma: 'credito', descricao: 'esvaziar', chave: `esv-${Date.now()}` }, ADMIN);
    }
    await s.pagarPedido(num, { forma: 'credito', esperado: 100 }, 'Ana');
    assert.equal((await mov.saldosPorForma(db, [maq]))[maq].cartao, 10000 - 319);
    const pend = (await db.query("SELECT num, status FROM pedidos WHERE status NOT IN ('concluido', 'cancelado')")).rows;
    await db.query("UPDATE pedidos SET status = 'concluido' WHERE num = ANY($1)", [pend.map((x) => x.num)]);
    const gaveta = (await db.query("SELECT id FROM caixa_contas WHERE papel = 'gaveta'")).rows[0].id;
    await fecharGaveta(s, { contado: (await mov.saldoDinheiro(db, gaveta)) / 100 }, 'Ana');
    for (const x of pend) await db.query('UPDATE pedidos SET status = $2 WHERE num = $1', [x.num, x.status]);
    await abrirGaveta(s, (await mov.saldoDinheiro(db, gaveta)) / 100);
    await vaiFalhar(() => s.cancelarPedido(num, 'Dono', 'Cliente desistiu', { caixa: maq, usuario: ADMIN }), 409,
      /^Não há R\$ 100,00 em cartão em Maquininha \(a receber\): a taxa da maquininha já foi descontada \(faltam R\$ 3,19\)\. Escolha outro caixa ou faça um repasse antes\.$/);
  });
});
