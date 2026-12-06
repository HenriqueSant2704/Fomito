// Lote 2 de qualidade (pedido e dinheiro): "Aceitar" em dois aparelhos, desconto só do administrador,
// valor digitado com ponto, reabertura automática do caixa e revisão de fechamento já acertado na abertura.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { zerar, abrirGaveta, pagamentosAbertos, ADMIN, pular } = require('./ajuda-banco');

/* ---------- Telas: valor digitado (não precisa de banco) ---------- */
test('telas: valor em reais digitado com vírgula ou ponto', () => {
  /* utils.js mexe no document ao carregar: roda só a função Fomito.valor, copiada do arquivo como está */
  const codigo = fs.readFileSync(path.join(__dirname, '..', 'public', 'compartilhado', 'js', 'utils.js'), 'utf8');
  const trecho = codigo.match(/Fomito\.valor = \(texto\) => \{[\s\S]*?\n\};/);
  assert.ok(trecho, 'Fomito.valor está em utils.js');
  const tela = { Fomito: {} };
  vm.runInNewContext(trecho[0], tela);
  const valor = tela.Fomito.valor;
  assert.equal(valor('50,00'), 50);
  assert.equal(valor('50.00'), 50, 'o teclado do celular com ponto não vira R$ 5.000');
  assert.equal(valor('50.5'), 50.5);
  assert.equal(valor('1.500,00'), 1500);
  assert.equal(valor('1.500'), 1500);
  assert.equal(valor('R$ 12,5'), 12.5);
  assert.equal(valor('220.50'), 220.5);
  assert.equal(valor(''), 0);
  assert.equal(valor('abc'), 0);
});

/* ---------- Desconto: só o administrador (não precisa de banco) ---------- */
test('desconto e valor a mais: só o administrador', () => {
  const { conferirAjuste } = require('../src/regras');
  const desconto = { cobrado: 25, motivo: 'Cliente só tinha esse valor' };
  for (const perfil of ['motoboy', 'garcom', 'atendente', '', undefined]) {
    assert.throws(() => conferirAjuste(30, desconto, 'Leo', perfil), (err) => err.status === 403 && /não permite dar desconto/.test(err.message), String(perfil));
    assert.throws(() => conferirAjuste(30, { cobrado: 35, motivo: 'Gorjeta' }, 'Leo', perfil), (err) => err.status === 403, `a mais · ${perfil}`);
    assert.equal(conferirAjuste(30, { cobrado: 30, motivo: '' }, 'Leo', perfil), null, 'cobrar o valor do pedido continua livre');
    assert.equal(conferirAjuste(30, null, 'Leo', perfil), null);
  }
  const ok = conferirAjuste(30, desconto, 'Dono', 'admin');
  assert.equal(ok.diferenca, -5);
  assert.equal(ok.por, 'Dono');
});

/* ---------- Com banco: pedido e caixa ---------- */
test('pedido e caixa', { skip: pular }, async (t) => {
  const db = await zerar();
  t.after(() => db.pool.end());
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const mov = require('../src/caixa/movimentos');
  const contas = require('../src/caixa/contas');
  const sessoes = require('../src/caixa/sessoes');
  const ponte = require('../src/caixa/ponte');
  const revisao = require('../src/caixa/revisao');
  const categorias = require('../src/caixa/categorias');
  const { dia } = require('../src/caixa/dinheiro');
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  const novoPedido = async (status, dados = {}, total = 30) => (await db.query(
    'INSERT INTO pedidos (modo, status, dados, total) VALUES ($1, $2, $3, $4) RETURNING num',
    [dados.modo || 'entrega', status, { modo: 'entrega', cliente: 'João', taxa: 0, itens: [], pag: 'dinheiro', ...dados }, total])).rows[0].num;
  const statusDe = async (num) => (await db.query('SELECT status FROM pedidos WHERE num = $1', [num])).rows[0].status;

  await abrirGaveta(s, 0, { por: 'Ana' });

  await t.test('"Aceitar" tocado em dois aparelhos ao mesmo tempo: aceita uma vez só, não pula para pronto', async () => {
    const num = await novoPedido('novo');
    const r = await Promise.allSettled([
      s.avancarPedido(num, { de: 'novo' }, 'Ana', 'atendente'),
      s.avancarPedido(num, { de: 'novo' }, 'Dono', 'admin'),
    ]);
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
    const recusado = r.find((x) => x.status === 'rejected').reason;
    assert.equal(recusado.status, 409);
    assert.match(recusado.message, /outro aparelho/);
    assert.equal(await statusDe(num), 'preparo');
    /* A tela que ainda mostrava "novo" não consegue empurrar para "pronto" */
    await vaiFalhar(() => s.avancarPedido(num, { de: 'novo' }, 'Ana', 'atendente'), 409, /outro aparelho/);
    await s.avancarPedido(num, { de: 'preparo' }, 'Ana', 'atendente');
    assert.equal(await statusDe(num), 'pronto');
    /* Sem dizer o status que a tela mostrava: recusa (tela antiga, desatualizada) */
    await vaiFalhar(() => s.avancarPedido(num, {}, 'Ana', 'atendente'), 400, /desatualizada/);
  });

  await t.test('na porta do cliente: o motoboy cobra o valor do pedido; desconto, só o administrador', async () => {
    const num = await novoPedido('rota', { motoboy: 'Leo' });
    await vaiFalhar(() => s.concluirEntrega(num, { forma: 'dinheiro', recebido: 25, ajuste: { cobrado: 25, motivo: 'Autorizado pelo dono' } }, 'Leo', 'motoboy'), 403, /não permite dar desconto/);
    assert.equal(await statusDe(num), 'rota', 'nada mudou');
    const feito = await s.concluirEntrega(num, { forma: 'dinheiro', recebido: 25, ajuste: { cobrado: 25, motivo: 'Cortesia da casa' } }, 'Dono', 'admin');
    assert.equal(feito.ajusteValor.cobrado, 25);
    const outro = await novoPedido('rota', { motoboy: 'Leo' });
    const normal = await s.concluirEntrega(outro, { forma: 'dinheiro', recebido: 50 }, 'Leo', 'motoboy');
    assert.equal(normal.trocoDado, 20);

    /* "Corrigir pagamento" no caixa: o atendente corrige forma e troco, mas mudar o valor é desconto */
    const pag = (await pagamentosAbertos(db)).find((m) => m.pedido === outro);
    await vaiFalhar(() => s.corrigirMovimento(pag.id, { valor: 25 }, { motivo: 'Cliente reclamou' }, 'Ana', 'atendente'), 403, /não permite dar desconto/);
    await s.corrigirMovimento(pag.id, { forma: 'pix', valor: 30 }, { motivo: 'Foi no Pix' }, 'Ana', 'atendente');
    await s.corrigirMovimento(pag.id, { valor: 25 }, { motivo: 'Cortesia' }, 'Dono', 'admin');
  });

  await t.test('botão "Pagamento": desconto do administrador; quem recebe já cobra o valor com desconto', async () => {
    const num = await novoPedido('novo', { troco: 50 });
    await vaiFalhar(() => s.ajustarPedido(num, { tipo: 'desconto', modo: 'valor', valor: 5, motivo: 'Cliente fiel' }, 'Ana', 'atendente'), 403, /não permite dar desconto/);
    await vaiFalhar(() => s.ajustarPedido(num, { tipo: 'desconto', modo: 'valor', valor: 30, motivo: 'Cliente fiel' }, 'Dono', 'admin'), 400, /menor que o valor/);
    await vaiFalhar(() => s.ajustarPedido(num, { tipo: 'desconto', modo: 'percentual', valor: 100, motivo: 'Cliente fiel' }, 'Dono', 'admin'), 400, /porcentagem/);
    await vaiFalhar(() => s.ajustarPedido(num, { tipo: 'desconto', modo: 'valor', valor: 5, motivo: 'x' }, 'Dono', 'admin'), 400, /motivo/);
    await vaiFalhar(() => s.ajustarPedido(num, { tipo: 'brinde', modo: 'valor', valor: 5, motivo: 'Cliente fiel' }, 'Dono', 'admin'), 400, /desconto ou acréscimo/);
    const p = await s.ajustarPedido(num, { tipo: 'desconto', modo: 'percentual', valor: '10', motivo: 'Atraso na entrega' }, 'Dono', 'admin');
    assert.deepEqual([p.ajustePedido.valor, p.ajustePedido.percentual, s.aCobrar(p)], [3, 10, 27]);
    const p2 = await s.ajustarPedido(num, { tipo: 'desconto', modo: 'valor', valor: '5,00', motivo: 'Cliente fiel' }, 'Dono', 'admin');
    assert.equal(s.aCobrar(p2), 25);
    assert.equal(p2.ajustePedidoHistorico.length, 2, 'cada mudança fica no histórico');
    await s.avancarPedido(num, { de: 'novo' }, 'Ana', 'atendente');
    await s.avancarPedido(num, { de: 'preparo' }, 'Ana', 'atendente');
    await s.sairParaEntrega([num], 'Leo');
    const feito = await s.concluirEntrega(num, { forma: 'dinheiro', recebido: 50 }, 'Leo', 'motoboy');
    assert.equal(feito.trocoDado, 25);
    assert.equal(feito.ajusteValor.cobrado, 25);
    assert.equal(feito.ajusteValor.por, 'Dono', 'quem deu o desconto fica registrado');
    const { rows: [soma] } = await db.query("SELECT sum(valor)::int AS v FROM caixa_movimentos WHERE pedido = $1 AND status = 'ativo'", [num]);
    assert.equal(soma.v, 2500, 'no caixa entra o valor com desconto');
    await vaiFalhar(() => s.ajustarPedido(num, { remover: true }, 'Dono', 'admin'), 409, /já foi registrado/);
  });

  await t.test('botão "Pagamento": acréscimo, remoção e convênio', async () => {
    const num = await novoPedido('preparo');
    await vaiFalhar(() => s.ajustarPedido(num, { tipo: 'acrescimo', modo: 'valor', valor: 250, motivo: 'Item adicional' }, 'Dono', 'admin'), 400, /não pode passar/);
    const a = await s.ajustarPedido(num, { tipo: 'acrescimo', modo: 'valor', valor: 4, motivo: 'Embalagem adicional' }, 'Dono', 'admin');
    assert.equal(s.aCobrar(a), 34);
    /* Desconto depois do acréscimo: substitui (um ajuste por vez) */
    const d = await s.ajustarPedido(num, { tipo: 'desconto', modo: 'valor', valor: 2, motivo: 'Cortesia da casa' }, 'Dono', 'admin');
    assert.equal(s.aCobrar(d), 28);
    const sem = await s.ajustarPedido(num, { remover: true }, 'Dono', 'admin');
    assert.equal(sem.ajustePedido, null);
    assert.equal(s.aCobrar(sem), 30);
    const conv = await novoPedido('novo', { pag: 'convenio' });
    await vaiFalhar(() => s.ajustarPedido(conv, { tipo: 'desconto', modo: 'valor', valor: 4, motivo: 'Cortesia da casa' }, 'Dono', 'admin'), 400, /convênio/);
    await vaiFalhar(() => s.pagarPedido(conv, { forma: 'pix' }, 'Ana'), 400, /convênio/);
  });

  await t.test('pagamento antecipado: entra no caixa na hora e o motoboy só confirma a entrega', async () => {
    const num = await novoPedido('preparo', { troco: 50 });
    await s.ajustarPedido(num, { tipo: 'acrescimo', modo: 'valor', valor: 2, motivo: 'Embalagem adicional' }, 'Dono', 'admin');
    const pago = await s.pagarPedido(num, { forma: 'dinheiro', recebido: 40 }, 'Ana');
    assert.equal(pago.trocoDado, 8);
    assert.equal(pago.pagoAntecipado, true);
    assert.equal(pago.status, 'preparo', 'o pedido segue na cozinha');
    const { rows: [soma] } = await db.query("SELECT sum(valor)::int AS v FROM caixa_movimentos WHERE pedido = $1 AND status = 'ativo'", [num]);
    assert.equal(soma.v, 3200, 'no caixa entra o valor com acréscimo, na hora');
    await vaiFalhar(() => s.pagarPedido(num, { forma: 'pix' }, 'Ana'), 409, /já foi registrado/);
    await vaiFalhar(() => s.ajustarPedido(num, { tipo: 'desconto', modo: 'valor', valor: 2, motivo: 'Cortesia da casa' }, 'Dono', 'admin'), 409, /já foi registrado/);
    await s.avancarPedido(num, { de: 'preparo' }, 'Ana', 'atendente');
    await s.sairParaEntrega([num], 'Leo');
    const entregue = await s.concluirEntrega(num, {}, 'Leo', 'motoboy');
    assert.equal(entregue.status, 'concluido');
    const { rows: [depois] } = await db.query("SELECT sum(valor)::int AS v, count(*)::int AS n FROM caixa_movimentos WHERE pedido = $1 AND status = 'ativo'", [num]);
    assert.deepEqual([depois.v, depois.n], [3200, 1], 'a entrega não cobra de novo');

    /* Retirada paga antes: "Cliente retirou" não pede pagamento */
    const ret = await novoPedido('pronto', { modo: 'local', cliente: 'Balcão · Bia' });
    await s.pagarPedido(ret, { forma: 'pix', esperado: 30 }, 'Ana');
    const retirado = await s.avancarPedido(ret, { de: 'pronto' }, 'Ana', 'atendente');
    assert.equal(retirado.status, 'concluido');
    const { rows: [r2] } = await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE pedido = $1 AND status = 'ativo'", [ret]);
    assert.equal(r2.n, 1);
  });

  await t.test('pedido pago e cancelado: o pagamento é estornado no caixa', async () => {
    const num = await novoPedido('preparo');
    await s.pagarPedido(num, { forma: 'pix', esperado: 30 }, 'Ana');
    const cancelado = await s.cancelarPedido(num, 'Ana', 'Cliente desistiu do pedido');
    assert.equal(cancelado.status, 'cancelado');
    assert.equal(cancelado.estorno.valor, 30);
    const { rows: [ativos] } = await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE pedido = $1 AND status = 'ativo'", [num]);
    assert.equal(ativos.n, 0, 'o lançamento foi cancelado (estornado)');
    const { rows: [riscado] } = await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE pedido = $1 AND status = 'cancelado'", [num]);
    assert.equal(riscado.n, 1, 'nada é apagado: o lançamento fica cancelado, com o motivo');
    /* Os pagamentos do turno (turno marcado: do caixa novo; turno antigo: do JSON) */
    const { rows: [cx] } = await db.query('SELECT dados FROM caixas WHERE aberto');
    const dados = { ...cx.dados, movimentos: await pagamentosAbertos(db) };
    const m = dados.movimentos.find((x) => x.pedido === num);
    assert.ok(m.desfeita?.estorno);
    /* O resumo do caixa (fechamento, bolsas) não conta o pagamento estornado */
    const { resumoCaixa } = require('../src/regras');
    const semEle = { ...dados, movimentos: dados.movimentos.filter((x) => x !== m) };
    assert.deepEqual([resumoCaixa(dados).vendas, resumoCaixa(dados).porForma.pix], [resumoCaixa(semEle).vendas, resumoCaixa(semEle).porForma.pix]);
    assert.deepEqual(await mov.conferir(), []);
  });

  await t.test('retirada no balcão: o atendente cobra o valor do pedido; desconto, só o administrador', async () => {
    const num = await novoPedido('pronto', { modo: 'local', cliente: 'Balcão · Ana' });
    await vaiFalhar(() => s.avancarPedido(num, { de: 'pronto', forma: 'dinheiro', recebido: 25, ajuste: { cobrado: 25, motivo: 'Cliente fiel' } }, 'Ana', 'atendente'), 403, /não permite dar desconto/);
    assert.equal(await statusDe(num), 'pronto');
    await s.avancarPedido(num, { de: 'pronto', forma: 'dinheiro', recebido: 30 }, 'Ana', 'atendente');
    assert.equal(await statusDe(num), 'concluido');
  });

  /* Caixa que recebe dinheiro e cartão e abre e fecha (ex.: caixa do motoboy) */
  const novoCaixa = async (nome) => {
    await contas.salvar(null, { nome, tipo: 'entregador', recebe: ['dinheiro', 'cartao'] }, 'Dono');
    return (await contas.listar(ADMIN)).contas.find((k) => k.nome === nome);
  };
  const venda = (c, conta, valor, forma) => categorias.porCodigo(c, 'venda_delivery')
    .then((categoria) => mov.gravar(c, conta, { direcao: 'entrada', origem: 'venda', valor, data: dia(), forma, categoria, descricao: 'Entrega' }, 'Zé'));

  await t.test('correção depois que o caixa fechou: reabre contando só o dinheiro (cartão não vira diferença falsa)', async () => {
    const k = await novoCaixa('Caixa do Zé');
    await db.tx(async (c) => {
      const conta = await mov.travarCaixa(c, k.id);
      await sessoes.abrir(c, conta, { contado: 0, por: 'Ana', dia: dia() });
      await venda(c, conta, 4000, 'credito');
      await sessoes.fechar(c, conta, { contado: 0, por: 'Ana' }); // dinheiro: 0, o cartão continua no caixa
    });
    const conta = await db.tx(async (c) => ponte.destinoDoPagamento(c, { forma: 'dinheiro', caixa: k.id, por: 'Zé' }, { dia: dia(), corrigindo: true }));
    assert.equal(conta.id, k.id);
    const { rows: [sessao] } = await db.query('SELECT dados FROM caixa_sessoes WHERE caixa = $1 AND aberta', [k.id]);
    assert.equal(sessao.dados.abertura.diferenca, 0);
    assert.equal(sessao.dados.reaberta, true);
    const { rows: ajustes } = await db.query("SELECT 1 FROM caixa_movimentos WHERE caixa = $1 AND origem = 'ajuste_abertura'", [k.id]);
    assert.equal(ajustes.length, 0, 'sem ajuste de abertura falso');
    assert.deepEqual(await mov.conferir(), []);
  });

  /* Dia 1: deveria ter R$ 500, contou R$ 480 (falta R$ 20). Dia 2 abre contando X. */
  const doisDias = async (nome, contadoDia2) => {
    const k = await novoCaixa(nome);
    let dia1, manual;
    await db.tx(async (c) => {
      const conta = await mov.travarCaixa(c, k.id);
      dia1 = await sessoes.abrir(c, conta, { contado: 0, por: 'Ana', dia: dia() });
      await venda(c, conta, 49000, 'dinheiro');
      manual = await mov.gravar(c, conta, { direcao: 'entrada', origem: 'manual', valor: 1000, data: dia(), forma: 'dinheiro', categoria: await categorias.porCodigo(c, 'diferenca'), descricao: 'Troco que o dono deixou' }, 'Ana');
      await sessoes.fechar(c, conta, { contado: 48000, motivo: 'Faltou', por: 'Ana' });
      await sessoes.abrir(c, conta, { contado: contadoDia2, motivo: 'Achei embaixo da bandeja', por: 'Bia', dia: dia() });
    });
    return { k, dia1: dia1.id, manual: manual.id };
  };

  await t.test('revisar um fechamento cuja diferença a abertura seguinte já acertou: recusa (contaria duas vezes)', async () => {
    const { k, dia1, manual } = await doisDias('Caixa da Revisão', 50000);
    await vaiFalhar(() => revisao.revisar(dia1, { contado: 50000, motivo: 'Contou errado' }, ADMIN), 409, /duas vezes/);
    assert.equal((await contas.listar(ADMIN)).contas.find((x) => x.id === k.id).saldo, 50000, 'a gaveta continua com o que tem de verdade');
    /* Um lançamento manual daquele dia também não se cancela por fora */
    await vaiFalhar(() => mov.cancelar(manual, { motivo: 'Lançou errado' }, ADMIN), 409, /duas vezes/);
  });

  await t.test('só a abertura logo depois conta: uma diferença em outro dia não trava os fechamentos antigos', async () => {
    const { k, dia1 } = await doisDias('Caixa de Vários Dias', 48000); // dia 2 abriu batendo
    await db.tx(async (c) => {
      const conta = await mov.travarCaixa(c, k.id);
      await sessoes.fechar(c, conta, { contado: 48000, por: 'Bia' });
      await sessoes.abrir(c, conta, { contado: 48500, motivo: 'Sobra de outro dia', por: 'Bia', dia: dia() }); // dia 3: sobra que não tem a ver com o dia 1
    });
    const r = await revisao.revisar(dia1, { contado: 50000, motivo: 'Contou errado' }, ADMIN);
    assert.equal(r.depois.diferenca, 0);
  });

  await t.test('abertura seguinte bateu: revisar e cancelar continuam permitidos', async () => {
    const a = await doisDias('Caixa Sem Diferença', 48000);
    const r = await revisao.revisar(a.dia1, { contado: 50000, motivo: 'Contou errado' }, ADMIN);
    assert.equal(r.depois.diferenca, 0);
    assert.equal((await contas.listar(ADMIN)).contas.find((x) => x.id === a.k.id).saldo, 50000);
    const b = await doisDias('Caixa Sem Diferença 2', 48000);
    await mov.cancelar(b.manual, { motivo: 'Lançou errado' }, ADMIN);
    assert.deepEqual(await mov.conferir(), []);
  });
});
