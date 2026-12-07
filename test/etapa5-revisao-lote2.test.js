// Etapa 5 · lote 3b: os cenários A–H da revisão independente do lote 2, com o comportamento corrigido, e conferidos
// junto com as taxas do lote 3.
//   A. porTipo não aparece num dia sem forma nova (dinheiro + convênio)
//   B. correção que troca a forma sem escolher o caixa vai para o padrão da forma nova (e a taxa é a da forma nova)
//   C. "Pix e cartão do dia" soma as formas novas pelo tipo e pelo grupo
//   D. forma fora do canal: 400 sem gravar nada, em todos os caminhos (na Frente e em várias formas, a mensagem do canal)
//   E. devolução de outro dia de uma forma nova (pedido pago antes e venda da Frente)
//   F. vale no fechamento: vai com o cartão e o Pix para o caixa de destino (a gaveta não acumula)
//   G. correção de uma venda numa forma desligada depois: relança (com a taxa da época), nada some do caixa
//   H. "outros" do fechamento pelo líquido do grupo: crédito negativo e Crédito Stone positivo na mesma gaveta
process.env.ESTOQUE = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, pagamentosAbertos, ADMIN, pular } = require('./ajuda-banco');
const { prepararFrente, chave, vaiFalhar, contagem } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const CPF = '52998224725';

test('etapa 5 · lote 3b: cenários da revisão do lote 2', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const formas = require('../src/formas');
  const ponte = require('../src/caixa/ponte');
  const mov = require('../src/caixa/movimentos');
  const sessoes = require('../src/caixa/sessoes');
  const { bebida, restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  const idDo = async (papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;
  const gaveta = await idDo('gaveta');
  const maq = await idDo('maquininha');
  const banco = await idDo('banco');
  /* Segunda maquininha (Stone): recebe cartão, mas a forma "credito" (Cielo) não a tem na lista */
  const { rows: [{ id: stone }] } = await db.query("INSERT INTO caixa_contas (nome, tipo, recebe, ordem) VALUES ('Maquininha Stone', 'carteira_digital', '{cartao}', 5) RETURNING id");
  await db.query(`INSERT INTO formas_pagamento (codigo, nome, tipo, ativa, canais, caixas, caixa_padrao, ordem) VALUES
    ('f90', 'Crédito Stone', 'credito', true, '{online,balcao,entrega,mesa}', $1, $2, 20),
    ('f91', 'Débito do salão', 'debito', true, '{mesa}', $3, NULL, 21)`, [[stone], stone, [maq]]);
  formas.invalidar();
  assert.deepEqual((await formas.porCodigo('credito')).caixas, [maq]);

  const pedido = async (modo, status, dados, total) => (await db.query(
    'INSERT INTO pedidos (modo, status, telefone, dados, total) VALUES ($1, $2, $3, $4, $5) RETURNING num',
    [modo, status, dados.telefone || null, { modo, itens: [], ...dados }, total])).rows[0].num;
  const fecharDia = async (emAberto = [], extra = {}) => {
    const { rows: [sessao] } = await db.query('SELECT id FROM caixa_sessoes WHERE caixa = $1 AND aberta', [gaveta]);
    const tt = await sessoes.totais(db, sessao.id);
    const antes = (await db.query('SELECT num, status FROM pedidos WHERE num = ANY($1)', [emAberto])).rows;
    await db.query("UPDATE pedidos SET status = 'concluido' WHERE num = ANY($1)", [emAberto]);
    await fecharGaveta(s, { contado: (await mov.saldoDinheiro(db, gaveta)) / 100, credito: tt.credito / 100, debito: tt.debito / 100, obs: 'x', ...extra }, 'Ana');
    for (const x of antes) await db.query('UPDATE pedidos SET status = $2 WHERE num = $1', [x.num, x.status]);
  };
  const ultimoPag = async () => (await pagamentosAbertos(db)).slice(-1)[0];
  const ultimaVenda = async () => (await db.query("SELECT caixa, forma, valor::int AS valor FROM caixa_movimentos WHERE origem = 'venda' ORDER BY id DESC LIMIT 1")).rows[0];
  const taxaDe = async (ref) => (await db.query("SELECT valor::int AS valor, forma, caixa FROM caixa_movimentos WHERE origem = 'taxa' AND status = 'ativo' AND detalhes->>'ref' = $1", [String(ref)])).rows;
  const definirTaxa = async (codigo, bp) => { await db.query('UPDATE formas_pagamento SET taxa_bp = $2 WHERE codigo = $1', [codigo, bp]); formas.invalidar(); };

  await t.test('A. dia só com dinheiro e convênio: o resumo do dia não ganha porTipo', async () => {
    await abrirGaveta(s, 0);
    const tel = '17977776666';
    await s.definirConvenio(tel, { ativo: true, cpf: CPF, limite: 0, diaFechamento: 10, empresa: 'Oficina', nome: 'Carlos' }, 'Dono');
    await s.venderNaFrente({ chave: chave(), telefone: tel, itens: [{ id: bebida.id, qtd: 1 }], pagamentos: [{ forma: 'convenio' }] }, 'Ana', 'atendente');
    await s.vendaRapida({ descricao: 'Água', forma: 'dinheiro', valor: 3, recebido: 3 }, 'Ana');
    await fecharDia();
    const { rows: [d] } = await db.query('SELECT dados FROM caixas ORDER BY id DESC LIMIT 1');
    assert.equal(d.dados.porTipo, undefined);
  });

  await t.test('B. correção que troca a forma sem escolher o caixa: o padrão da forma nova (e a taxa dela)', async () => {
    await abrirGaveta(s, (await mov.saldoDinheiro(db, gaveta)) / 100);
    await definirTaxa('credito', 100);
    await definirTaxa('f90', 200);
    await s.vendaRapida({ descricao: 'Refri', forma: 'credito', valor: 10 }, 'Ana');
    assert.equal((await ultimaVenda()).caixa, maq);
    const m = await ultimoPag();
    await s.corrigirMovimento(m.id, { forma: 'f90' }, { motivo: 'Foi na Stone' }, 'Ana', 'atendente');
    assert.deepEqual(await ultimaVenda(), { caixa: stone, forma: 'f90', valor: 1000 }, 'foi para a Stone, padrão do Crédito Stone');
    assert.deepEqual(await taxaDe(m.id), [{ valor: 20, forma: 'f90', caixa: stone }], 'forma diferente: a taxa atual da forma nova');
    /* O inverso: Crédito Stone (na Stone) → crédito (Cielo) */
    await s.vendaRapida({ descricao: 'Refri', forma: 'f90', valor: 10 }, 'Ana');
    assert.equal((await ultimaVenda()).caixa, stone);
    const m2 = await ultimoPag();
    await s.corrigirMovimento(m2.id, { forma: 'credito' }, { motivo: 'Foi na Cielo' }, 'Ana', 'atendente');
    assert.equal((await ultimaVenda()).caixa, maq);
    /* Caixa escolhido fora da lista da forma: a mensagem com o nome da forma */
    await vaiFalhar(() => s.corrigirMovimento(m2.id, { forma: 'f90', caixa: gaveta }, { motivo: 'x' }, 'Ana', 'atendente'), 400, /^Gaveta do balcão não recebe Crédito Stone\. Escolha outro caixa\.$/);
    await definirTaxa('credito', 0);
    await definirTaxa('f90', 0);
  });

  await t.test('C. "Pix e cartão do dia" soma as formas novas', async () => {
    await s.vendaRapida({ descricao: 'Refri', forma: 'f90', valor: 5 }, 'Ana');
    const r = await ponte.resumoDoDia(db, { dias: [require('../src/turno').diaDaLoja()] });
    const { rows: [x] } = await db.query("SELECT sum(valor) FILTER (WHERE forma IN ('credito','debito','f90'))::int AS cartao, sum(valor) FILTER (WHERE forma IN ('credito','f90'))::int AS credito FROM caixa_movimentos WHERE status = 'ativo' AND origem = 'venda' AND direcao = 'entrada' AND data = $1", [require('../src/turno').diaDaLoja()]);
    assert.equal(r.hoje.cartao, x.cartao);
    assert.equal(r.hoje.credito, x.credito);
  });

  await t.test('D. forma fora do canal: 400 sem gravar nada em todos os caminhos', async () => {
    await db.query("UPDATE formas_pagamento SET ativa = true WHERE codigo = 'app'");
    formas.invalidar();
    const E = await pedido('entrega', 'rota', { cliente: 'Rita', taxa: 0, motoboy: 'Leo', pag: 'debito' }, 20);
    const L = await pedido('local', 'pronto', { cliente: 'Balcão · Bia', pag: 'debito' }, 20);
    const P = await pedido('local', 'preparo', { cliente: 'Íris', pag: 'debito' }, 20);
    const tel = '17977776666';
    const antes = await contagem(db);
    await vaiFalhar(() => s.concluirEntrega(E, { forma: 'f91' }, 'Leo', 'motoboy'), 400, /Débito do salão não é aceito na entrega/);
    await vaiFalhar(() => s.concluirEntrega(E, { forma: 'app' }, 'Leo', 'motoboy'), 400, /Pago no app não é aceito/);
    await vaiFalhar(() => s.avancarPedido(L, { de: 'pronto', forma: 'f91', esperado: 20 }, 'Ana', 'atendente'), 400, /não é aceito na retirada e na Frente de caixa/);
    await vaiFalhar(() => s.avancarPedido(L, { de: 'pronto', pagamentos: [{ forma: 'f91', valor: 20 }], esperado: 20 }, 'Ana', 'atendente'), 400, /^Débito do salão não é aceito na retirada e na Frente de caixa\./);
    await vaiFalhar(() => s.avancarPedido(L, { de: 'pronto', forma: 'app', esperado: 20 }, 'Ana', 'atendente'), 400, /Pago no app/);
    await vaiFalhar(() => s.pagarPedido(P, { forma: 'f91', esperado: 20 }, 'Ana'), 400, /não é aceito na retirada e na Frente de caixa/);
    await vaiFalhar(() => s.receberConvenio(tel, { valor: 1, forma: 'f91' }, 'Ana'), 400, /não é aceito na retirada e na Frente de caixa/);
    await vaiFalhar(() => s.vendaRapida({ descricao: 'x', forma: 'app', valor: 1 }, 'Ana'), 400, /Pago no app/);
    await vaiFalhar(() => s.criarPedido({ painel: true, modo: 'local', itens: [{ id: bebida.id, qtd: 1 }], pagoAntes: { forma: 'f91', esperado: bebida.preco } }, { equipe: true, por: 'Ana', perfil: 'atendente' }), 400, /não é aceito na retirada e na Frente de caixa/);
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 1 }], esperado: bebida.preco, pagamentos: [{ forma: 'f91', valor: bebida.preco }] }, 'Ana', 'atendente'), 400, /^Débito do salão não é aceito na retirada e na Frente de caixa\./);
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES (9, $1, 20)', [{ mesa: 9, rodadas: [], abertaPor: 'equipe', abertaEm: Date.now() }]);
    await vaiFalhar(() => s.fecharComanda(9, { pagamentos: [{ forma: 'app', valor: 20 }], esperado: 20 }, 'Gil', 'garcom'), 400, /Pago no app não é aceito na mesa/);
    const m = await ultimoPag();
    await vaiFalhar(() => s.corrigirMovimento(m.id, { forma: 'f91' }, { motivo: 'x' }, 'Ana', 'atendente'), 400, /não é aceito na retirada e na Frente de caixa/);
    await vaiFalhar(() => s.corrigirMovimento(m.id, { forma: 'app' }, { motivo: 'x' }, 'Ana', 'atendente'), 400, /Pago no app/);
    /* "Pago no app" no botão "Pagamento": só em pedido lançado pela loja no painel */
    await vaiFalhar(() => s.pagarPedido(P, { forma: 'app', esperado: 20 }, 'Ana'), 400, /^Pago no app só vale para pedidos de outros apps lançados pela loja no painel\.$/);
    assert.deepEqual(await contagem(db), antes, 'nada gravado');
    /* Cardápio online: crédito desligado e app são recusados ao cliente */
    await db.query("UPDATE formas_pagamento SET ativa = false WHERE codigo = 'credito'");
    formas.invalidar();
    await vaiFalhar(() => s.criarPedido({ modo: 'retirada', pag: 'credito', itens: [{ id: bebida.id, qtd: 1 }] }, { equipe: false, cliente: { telefone: '17955554444', nome: 'Zé', enderecos: [] } }), 400, /Escolha a forma/);
    await vaiFalhar(() => s.criarPedido({ modo: 'retirada', pag: 'app', itens: [{ id: bebida.id, qtd: 1 }] }, { equipe: false, cliente: { telefone: '17955554444', nome: 'Zé', enderecos: [] } }), 400, /Escolha a forma/);
    await db.query("UPDATE formas_pagamento SET ativa = true WHERE codigo = 'credito'");
    /* "Já foi pago" no Lançar pedido: o pedido passa a dizer a forma registrada, e o "Pago no app" do botão "Pagamento" vale nele */
    const ja = await s.criarPedido({ painel: true, modo: 'local', cliente: 'App', itens: [{ id: bebida.id, qtd: 1 }], pagoAntes: { forma: 'pix', esperado: bebida.preco } }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    assert.deepEqual([ja.pag, ja.painel], ['pix', true]);
    const doPainel = await s.criarPedido({ painel: true, modo: 'local', cliente: 'iFood', itens: [{ id: bebida.id, qtd: 1 }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    await db.query("UPDATE formas_pagamento SET caixas = $1 WHERE codigo = 'app'", [[banco]]);
    formas.invalidar();
    const pago = await s.pagarPedido(doPainel.num, { forma: 'app', esperado: doPainel.total }, 'Ana');
    assert.equal(pago.pagoCom, 'app');
    await db.query("UPDATE formas_pagamento SET ativa = false WHERE codigo = 'app'");
    formas.invalidar();
    await db.query("UPDATE pedidos SET status = 'cancelado' WHERE num = ANY($1)", [[E, L, P, ja.num, doPainel.num]]);
    await db.query('DELETE FROM comandas WHERE mesa = 9');
  });

  let PAGO;
  let FRENTE;
  await t.test('E. pago antes em Crédito Stone e cancelado no dia seguinte: a devolução sai (pedido e Frente)', async () => {
    PAGO = await pedido('local', 'preparo', { cliente: 'Hugo', pag: 'pix' }, 25);
    await s.pagarPedido(PAGO, { forma: 'f90', esperado: 25 }, 'Ana');
    assert.equal((await ultimaVenda()).caixa, stone);
    FRENTE = await s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 1 }], esperado: bebida.preco, pagamentos: [{ forma: 'f90', valor: bebida.preco }] }, 'Ana', 'atendente');
    const concluidos = (await db.query("SELECT num FROM pedidos WHERE status NOT IN ('concluido', 'cancelado')")).rows.map((x) => x.num);
    await fecharDia(concluidos);
    await abrirGaveta(s, (await mov.saldoDinheiro(db, gaveta)) / 100);
    const ops = await s.opcoesDevolucao(PAGO, ADMIN);
    assert.deepEqual([ops.precisa, ops.forma, ops.grupo], [true, 'f90', 'cartao']);
    await s.cancelarPedido(PAGO, 'Dono', 'Cliente desistiu', { caixa: stone, usuario: ADMIN });
    const { rows: [dev] } = await db.query('SELECT caixa, forma, valor::int AS valor FROM caixa_movimentos WHERE chave = $1', [`pedido:${PAGO}:devolucao`]);
    assert.deepEqual(dev, { caixa: stone, forma: 'f90', valor: 2500 });
    await s.desfazerVendaFrente(FRENTE.num, { motivo: 'Erro', caixa: stone }, 'Dono', ADMIN);
    const { rows: [dev2] } = await db.query("SELECT forma FROM caixa_movimentos WHERE chave LIKE $1", [`frente:${FRENTE.num}:devolucao:%`]);
    assert.equal(dev2.forma, 'f90');
  });

  await t.test('F. vale na gaveta: no fechamento com "outros para o banco", o vale vai junto', async () => {
    await db.query("UPDATE formas_pagamento SET ativa = true, caixas = $1 WHERE codigo = 'vale'", [[gaveta]]);
    formas.invalidar();
    await s.vendaRapida({ descricao: 'Almoço', forma: 'vale', valor: 25 }, 'Ana');
    assert.equal((await ultimaVenda()).caixa, gaveta);
    const bancoAntes = (await mov.saldosPorForma(db, [banco]))[banco].outros;
    await fecharDia([], { outrosPara: banco });
    const sd = await mov.saldosPorForma(db, [gaveta, banco]);
    assert.equal(sd[gaveta].outros, 0, 'a gaveta não acumula o vale');
    assert.equal(sd[banco].outros, bancoAntes + 2500);
    const { rows: [rep] } = await db.query("SELECT descricao FROM caixa_movimentos WHERE origem = 'repasse' AND forma = 'vale' AND direcao = 'saida' ORDER BY id DESC LIMIT 1");
    assert.match(rep.descricao, /^Vale-refeição de Gaveta do balcão → Conta Pix \/ Banco no fechamento/);
  });

  await t.test('G. forma desligada depois da venda: a correção relança (com a taxa da época) e nada some', async () => {
    await abrirGaveta(s, (await mov.saldoDinheiro(db, gaveta)) / 100);
    await definirTaxa('vale', 200);
    const antesSaldo = (await mov.saldosPorForma(db, [gaveta]))[gaveta].outros;
    await s.vendaRapida({ descricao: 'Almoço', forma: 'vale', valor: 30 }, 'Ana');
    const m = await ultimoPag();
    assert.equal((await mov.saldosPorForma(db, [gaveta]))[gaveta].outros, antesSaldo + 3000 - 60);
    /* O dono desliga o vale e muda a taxa (o lote 7 vai permitir pela tela) */
    await db.query("UPDATE formas_pagamento SET ativa = false, taxa_bp = 500 WHERE codigo = 'vale'");
    formas.invalidar();
    /* Só o valor; e também mandando a mesma forma (como a tela manda) */
    await s.corrigirMovimento(m.id, { valor: 28 }, { motivo: 'Era 28' }, 'Ana', 'atendente');
    await s.corrigirMovimento(m.id, { forma: 'vale', valor: 27 }, { motivo: 'Era 27' }, 'Ana', 'atendente');
    const { rows } = await db.query("SELECT origem, valor::int AS valor FROM caixa_movimentos WHERE detalhes->>'ref' = $1 AND status = 'ativo' ORDER BY id", [m.id]);
    assert.deepEqual(rows, [{ origem: 'venda', valor: 2700 }, { origem: 'taxa', valor: 54 }], 'relançou, com a taxa da época (2%)');
    assert.equal((await mov.saldosPorForma(db, [gaveta]))[gaveta].outros, antesSaldo + 2700 - 54);
    assert.equal((await pagamentosAbertos(db)).find((x) => x.id === m.id).valor, 27);
    /* Trocar para a forma desligada continua recusado */
    const n = await s.vendaRapida({ descricao: 'Refri', forma: 'pix', valor: 5 }, 'Ana');
    await vaiFalhar(() => s.corrigirMovimento(n.id, { forma: 'vale' }, { motivo: 'x' }, 'Ana', 'atendente'), 400, /está desligada/);
    await definirTaxa('vale', 0);
  });

  await t.test('H. "outros" do fechamento pelo líquido do grupo: crédito negativo e Crédito Stone positivo na mesma gaveta', async () => {
    await db.query("UPDATE formas_pagamento SET caixas = $1 WHERE codigo = 'f90'", [[stone, gaveta]]);
    formas.invalidar();
    await s.vendaRapida({ descricao: 'Refri', forma: 'f90', valor: 100, caixa: gaveta }, 'Ana');
    const categoria = (await db.query("SELECT id FROM caixa_categorias WHERE ativo AND NOT travada AND direcao IN ('saida', 'ambas') ORDER BY id LIMIT 1")).rows[0].id;
    await mov.lancarManual({ caixa: gaveta, direcao: 'saida', valor: 40, forma: 'credito', descricao: 'Devolução no crédito', categoria }, ADMIN);
    const sd = (await mov.saldosPorForma(db, [gaveta]))[gaveta];
    const out = await ponte.outrosDoCaixa(db, gaveta);
    assert.deepEqual(out, { f90: sd.cartao, ...(sd.outros > 0 ? { vale: sd.outros } : {}) }, 'leva o líquido do cartão (100 − 40), pela forma positiva');
    await fecharDia([], { outrosPara: banco });
    const depois = (await mov.saldosPorForma(db, [gaveta]))[gaveta];
    assert.deepEqual([depois.cartao, depois.pix, depois.outros], [0, 0, 0], 'a gaveta fica só com o dinheiro');
  });

  await t.test('repasse manual com forma do cadastro', async () => {
    await abrirGaveta(s, (await mov.saldoDinheiro(db, gaveta)) / 100);
    await s.vendaRapida({ descricao: 'Refri', forma: 'f90', valor: 10 }, 'Ana');
    const r = await require('../src/caixa/repasses').repassarTela({ origem: stone, destino: banco, valor: 10, forma: 'f90', descricao: 'Stone para o banco', chave: `rep-${Date.now()}` }, ADMIN);
    const { rows } = await db.query('SELECT forma FROM caixa_movimentos WHERE repasse = $1', [r.id]);
    assert.ok(rows.length && rows.every((x) => x.forma === 'f90'));
  });
});
