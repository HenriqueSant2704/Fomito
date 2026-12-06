// Etapa 3 · Lote 3: corrigir e desfazer a venda da Frente de caixa.
// corrigirMovimento remonta pagamentos e pagoCom do pedido a partir das partes ativas (como a comanda);
// desfazerVendaFrente tira todas as partes do caixa (desfeita, com motivo), devolve o estoque e cancela o pedido,
// só com o dia da venda aberto. Convênio vai pela página Convênios.
process.env.ESTOQUE = '1'; // estoque desligado por padrão desde 06/12/2026: estes testes cobrem a baixa automática
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, pagamentosAbertos, pular } = require('./ajuda-banco');
const { prepararFrente, chave, vaiFalhar, saldo, turnoAntigo, cent, reais } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const CPF = '52998224725';

async function preparar() {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const frente = await prepararFrente(db, loja);
  return { db, loja, s, ...frente };
}

test('frente de caixa: corrigir e desfazer (turno da contabilidade nova)', { skip: pular }, async (t) => {
  const { db, loja, s, bebida, agua, restaurar } = await preparar();
  t.after(restaurar);
  const contas = require('../public/compartilhado/js/contas-caixa.js');
  await abrirGaveta(s, 0);
  const pedido = async (num) => s.pedidoDaLinha((await db.query('SELECT * FROM pedidos WHERE num = $1', [num])).rows[0]);
  const partesDo = async (num) => (await pagamentosAbertos(db)).filter((m) => m.pedido === num);
  const total = reais(cent(bebida.preco) + cent(agua.preco));
  const vender = (pags, extra = {}) => s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 1 }, { id: agua.id, qtd: 1 }], pagamentos: pags, ...extra }, 'Ana', 'atendente');

  await t.test('corrigir uma parte: a forma muda no caixa e no pedido (pagamentos e pagoCom remontados)', async () => {
    const p = await vender([{ forma: 'dinheiro', valor: bebida.preco, recebido: 50 }, { forma: 'pix', valor: agua.preco }]);
    const pix = p.pagamentos.find((x) => x.forma === 'pix');
    const banco0 = await saldo(db, 'banco');
    const maq0 = await saldo(db, 'maquininha');
    await s.corrigirMovimento(pix.id, { forma: 'credito' }, { motivo: 'Foi no cartão' }, 'Ana', 'atendente');
    assert.equal(await saldo(db, 'banco'), banco0 - cent(agua.preco));
    assert.equal(await saldo(db, 'maquininha'), maq0 + cent(agua.preco));
    const depois = await pedido(p.num);
    assert.deepEqual(depois.pagamentos.map((x) => [x.id, x.forma, x.valor]), [[p.pagamentos[0].id, 'dinheiro', bebida.preco], [pix.id, 'credito', agua.preco]]);
    assert.equal(depois.pagoCom, 'misto');
    assert.equal(depois.recebido, 50, 'o dinheiro continua com o valor entregue');
    assert.equal(depois.ajusteValor ?? null, null, 'mudar só a forma não vira desconto');
    /* Valor: só o administrador (é desconto); o pedido passa a dizer quanto foi pago */
    const din = p.pagamentos.find((x) => x.forma === 'dinheiro');
    await vaiFalhar(() => s.corrigirMovimento(din.id, { valor: reais(cent(bebida.preco) - 100) }, { motivo: 'Desconto' }, 'Ana', 'atendente'), 403);
    await s.corrigirMovimento(din.id, { valor: reais(cent(bebida.preco) - 100) }, { motivo: 'Desconto combinado' }, 'Dono', 'admin');
    const corrigido = await pedido(p.num);
    assert.equal(corrigido.ajusteValor.cobrado, reais(cent(total) - 100), 'valor pago = soma das partes');
    assert.equal(corrigido.ajusteValor.diferenca, -1);
    assert.equal(corrigido.pagamentos.find((x) => x.id === din.id).valor, reais(cent(bebida.preco) - 100), "a parte corrigida fica com o valor novo");
    /* Voltar ao valor cheio: sem ajuste de novo */
    await s.corrigirMovimento(din.id, { valor: bebida.preco }, { motivo: 'Desconto não foi dado' }, 'Dono', 'admin');
    assert.equal((await pedido(p.num)).ajusteValor, null);
  });

  await t.test('desfazer tudo: as partes saem do caixa, o pedido é cancelado e sai das vendas', async () => {
    const gaveta0 = await saldo(db, 'gaveta');
    const banco0 = await saldo(db, 'banco');
    const vendas0 = contas.resumoVendas(await pagamentosAbertos(db)).vendas;
    const p = await vender([{ forma: 'dinheiro', valor: bebida.preco, recebido: 20 }, { forma: 'pix', valor: agua.preco }]);
    assert.equal(contas.resumoVendas(await pagamentosAbertos(db)).vendas, reais(cent(vendas0) + cent(total)));
    await vaiFalhar(() => s.desfazerVendaFrente(p.num, { motivo: '' }, 'Ana'), 400, /motivo/);
    const feito = await s.desfazerVendaFrente(p.num, { motivo: 'Lançada em duplicidade' }, 'Ana');
    assert.equal(feito.status, 'cancelado');
    assert.equal(feito.desfeita.motivo, 'Lançada em duplicidade');
    assert.equal(await saldo(db, 'gaveta'), gaveta0);
    assert.equal(await saldo(db, 'banco'), banco0);
    const partes = await partesDo(p.num);
    assert.equal(partes.length, 2);
    assert.ok(partes.every((m) => m.desfeita && !m.desfeita.estorno && m.desfeita.motivo === 'Lançada em duplicidade'), 'as duas partes ficam como "Venda desfeita", com o motivo');
    assert.equal(contas.resumoVendas(await pagamentosAbertos(db)).vendas, vendas0, 'sai do Total de vendas');
    const { rows: [n] } = await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE pedido = $1 AND status = 'ativo'", [p.num]);
    assert.equal(n.n, 0);
    const { rows: [c] } = await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE pedido = $1 AND status = 'cancelado'", [p.num]);
    assert.equal(c.n, 2, 'nada é apagado: os lançamentos ficam cancelados');
    /* Uma parte desfeita não se corrige */
    await vaiFalhar(() => s.corrigirMovimento(p.pagamentos[1].id, { forma: 'credito' }, { motivo: 'x' }, 'Ana', 'atendente'), 409, /desfeita/);
  });

  await t.test('desfazer duas vezes (ou duas abas ao mesmo tempo): uma vez só', async () => {
    const p = await vender([{ forma: 'pix', valor: total }]);
    const banco0 = await saldo(db, 'banco');
    const r = await Promise.allSettled([s.desfazerVendaFrente(p.num, { motivo: 'Erro' }, 'Ana'), s.desfazerVendaFrente(p.num, { motivo: 'Erro' }, 'Ana')]);
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal(r.find((x) => x.status === 'rejected').reason.status, 409);
    await vaiFalhar(() => s.desfazerVendaFrente(p.num, { motivo: 'De novo' }, 'Ana'), 409, /já foi desfeita/);
    assert.equal(await saldo(db, 'banco'), banco0 - cent(total), 'o valor saiu do caixa uma vez só');
  });

  await t.test('estoque: o que saiu na venda volta ao desfazer', async () => {
    const estoque = require('../src/estoque');
    const item = await estoque.criarItem({ nome: `Garrafa teste ${Date.now()}`, unidade: 'un', tipo: 'revenda', atual: 5 }, 'Dono');
    const cardapio = structuredClone(loja.obter().cardapio);
    cardapio.produtos = cardapio.produtos.map((x) => (x.id === agua.id ? { ...x, ficha: [{ item: item.id, qtd: 1, rotulo: item.nome, mostra: false, tira: false }] } : x));
    await loja.salvarCardapio(cardapio);
    await loja.salvarConfig({ ...loja.obter().config, estoque: { automatico: true } });
    const atual = async () => Number((await db.query('SELECT atual FROM estoque_itens WHERE id = $1', [item.id])).rows[0].atual);
    const p = await s.venderNaFrente({ chave: chave(), itens: [{ id: agua.id, qtd: 2 }], pagamentos: [{ forma: 'pix', valor: reais(2 * cent(agua.preco)) }] }, 'Ana', 'atendente');
    assert.equal(await atual(), 3);
    const feito = await s.desfazerVendaFrente(p.num, { motivo: 'Cliente desistiu' }, 'Ana');
    assert.equal(await atual(), 5, 'o estoque volta');
    assert.ok(feito.estoque.devolvidoEm);
    await loja.salvarConfig({ ...loja.obter().config, estoque: { automatico: false } });
  });

  await t.test('convênio: não se desfaz aqui; vai pela página Convênios', async () => {
    const tel = '17955554444';
    await s.definirConvenio(tel, { ativo: true, cpf: CPF, limite: 0, diaFechamento: 10, empresa: 'Oficina', nome: 'Carlos' }, 'Dono');
    const p = await s.venderNaFrente({ chave: chave(), telefone: tel, itens: [{ id: agua.id, qtd: 1 }], pagamentos: [{ forma: 'convenio' }] }, 'Ana', 'atendente');
    await vaiFalhar(() => s.desfazerVendaFrente(p.num, { motivo: 'Erro' }, 'Ana'), 409, /Convênios/);
    await s.estornarConvenio(tel, { num: p.num, motivo: 'Lançado errado' }, 'Dono');
    assert.equal((await pedido(p.num)).status, 'cancelado');
    assert.equal((await s.extratoConvenio(tel)).devido, 0, 'sai do que o cliente deve');
    assert.ok(!(await pagamentosAbertos(db)).some((m) => m.pedido === p.num), 'sai da lista do turno');
  });

  await t.test('pedido que não é da frente: 404', async () => {
    const outro = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Balcão', itens: [{ id: agua.id, qtd: 1 }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    await vaiFalhar(() => s.desfazerVendaFrente(outro.num, { motivo: 'x' }, 'Ana'), 404);
    await s.cancelarPedido(outro.num, 'Ana', 'teste'); // não deixa pedido em aberto para o fechamento
  });

  await t.test('fechamento da gaveta bate depois de vender e desfazer em dinheiro; dia fechado não corrige', async () => {
    const p = await s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 1 }], pagamentos: [{ forma: 'dinheiro', valor: bebida.preco, recebido: 100 }] }, 'Ana', 'atendente');
    await s.desfazerVendaFrente(p.num, { motivo: 'Lançada errado' }, 'Ana');
    const fica = await s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 2 }], pagamentos: [{ forma: 'dinheiro', valor: reais(2 * cent(bebida.preco)), recebido: 100 }] }, 'Ana', 'atendente');
    const mov = require('../src/caixa/movimentos');
    const { rows: [g] } = await db.query("SELECT id FROM caixa_contas WHERE papel = 'gaveta'");
    const esperado = await mov.saldoDinheiro(db, g.id);
    const fechado = await fecharGaveta(s, { contado: reais(esperado) });
    assert.equal(fechado.diferenca, 0, 'a gaveta bate: a venda desfeita não ficou no esperado');
    assert.equal(fechado.fechouDia, true);
    /* Dia seguinte (outro turno): a venda do dia fechado não se corrige; desfazer vira devolução de hoje
       (decisão do dono, 06/12; testes em etapa3-revisao-servidor.test.js) */
    await abrirGaveta(s, reais(esperado));
    await vaiFalhar(() => s.corrigirMovimento(fica.pagamentos[0].id, { forma: 'pix' }, { motivo: 'x' }, 'Ana', 'atendente'), 404);
  });
});

test('frente de caixa: corrigir e desfazer no turno antigo (sem a marca)', { skip: pular }, async () => {
  const { db, s, bebida, agua, restaurar } = await preparar();
  try {
    const turnoId = await turnoAntigo(db);
    await abrirGaveta(s, 0);
    const turno = async () => (await db.query('SELECT dados FROM caixas WHERE id = $1', [turnoId])).rows[0].dados;
    const contas = require('../public/compartilhado/js/contas-caixa.js');
    const p = await s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 1 }, { id: agua.id, qtd: 1 }],
      pagamentos: [{ forma: 'dinheiro', valor: bebida.preco, recebido: 50 }, { forma: 'pix', valor: agua.preco }] }, 'Ana', 'atendente');
    await s.corrigirMovimento(p.pagamentos[1].id, { forma: 'debito' }, { motivo: 'Foi no débito' }, 'Ana', 'atendente');
    const ped = s.pedidoDaLinha((await db.query('SELECT * FROM pedidos WHERE num = $1', [p.num])).rows[0]);
    assert.deepEqual(ped.pagamentos.map((x) => x.forma), ['dinheiro', 'debito'], 'o pedido acompanha a correção (JSON do turno)');
    assert.equal(contas.resumo(await turno()).porForma.debito, agua.preco);
    await s.desfazerVendaFrente(p.num, { motivo: 'Duplicada' }, 'Ana');
    const json = (await turno()).movimentos.filter((m) => m.pedido === p.num);
    assert.ok(json.every((m) => m.desfeita?.motivo === 'Duplicada' && !m.desfeita.estorno), 'o JSON marca a venda desfeita');
    assert.equal(contas.resumo(await turno()).vendas, 0);
    /* O adaptador remonta igual ao JSON (o motivo sem o prefixo do caixa novo) */
    const novo = (await require('../src/caixa/pagamentos').doTurno(db, turnoId)).filter((m) => m.pedido === p.num);
    assert.deepEqual(novo.map((m) => [m.id, m.forma, m.desfeita?.motivo]), json.map((m) => [m.id, m.forma, m.desfeita?.motivo]));
    const { rows: [n] } = await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE pedido = $1 AND status = 'ativo'", [p.num]);
    assert.equal(n.n, 0);
  } finally {
    await restaurar();
  }
});
