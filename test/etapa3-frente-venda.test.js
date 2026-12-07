// Etapa 3 · Lote 2: venda direta da Frente de caixa (venderNaFrente, POST /frente/vender).
// A venda é um pedido já concluído (origem 'frente'), paga em uma ou mais formas, numa transação só, com o turno
// travado e a chave da venda contra reenvio. Conta como venda normal e não vai para a cozinha.
process.env.ESTOQUE = '1'; // estoque desligado por padrão desde 06/12/2026: estes testes cobrem a baixa automática
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pagamentosAbertos, pular } = require('./ajuda-banco');
const { prepararFrente, chave, vaiFalhar, contagem, saldo, turnoAntigo, cent, reais } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const CPF = '52998224725';

test('frente de caixa: venda direta (turno da contabilidade nova)', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const contas = require('../public/compartilhado/js/contas-caixa.js');
  const { estado } = require('../src/estado');
  const { bebida, agua, lanche, acabou, restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  await abrirGaveta(s, 0);
  const turno = async () => (await db.query('SELECT id, dados FROM caixas WHERE aberto')).rows[0];
  assert.equal((await turno()).dados.contabilidade, 'nova');
  const total2b1a = reais(2 * cent(bebida.preco) + cent(agua.preco));

  await t.test('dinheiro com troco + Pix: um pedido concluído, dois pagamentos, cada um no seu caixa', async () => {
    const gaveta0 = await saldo(db, 'gaveta');
    const banco0 = await saldo(db, 'banco');
    const emDinheiro = 5;
    const noPix = reais(cent(total2b1a) - cent(emDinheiro));
    const p = await s.venderNaFrente({
      chave: chave(), itens: [{ id: bebida.id, qtd: 2 }, { id: agua.id, qtd: 1 }],
      pagamentos: [{ forma: 'dinheiro', valor: emDinheiro, recebido: 10 }, { forma: 'pix', valor: noPix }],
    }, 'Ana', 'atendente');
    assert.equal(p.status, 'concluido');
    assert.equal(p.modo, 'local');
    assert.equal(p.origem, 'frente');
    assert.equal(p.cliente, 'Consumidor final');
    assert.equal(p.total, total2b1a);
    assert.equal(p.pagoCom, 'misto');
    assert.equal(p.pagamentos.length, 2);
    assert.deepEqual(p.pagamentos.map((x) => x.forma), ['dinheiro', 'pix']);
    assert.equal(p.recebido, 10);
    assert.equal(p.trocoDado, 5);
    assert.ok(p.entregueEm, 'conta como entregue (Concluídos e Visão geral usam essa hora)');
    assert.equal(await saldo(db, 'gaveta'), gaveta0 + cent(emDinheiro), 'só o valor (sem o troco) fica na gaveta');
    assert.equal(await saldo(db, 'banco'), banco0 + cent(noPix));
    const movs = (await pagamentosAbertos(db)).filter((m) => m.pedido === p.num);
    assert.equal(movs.length, 2);
    assert.ok(movs.every((m) => m.tipo === 'balcao' && m.frente === true), 'o caixa novo guarda e devolve "frente"');
    assert.deepEqual(movs.map((m) => m.id).sort(), p.pagamentos.map((x) => x.id).sort(), 'o pedido guarda o id de cada pagamento');
    const r = contas.resumoVendas(await pagamentosAbertos(db));
    assert.equal(r.vendas, total2b1a, 'entra no Total de vendas');
    assert.equal(r.rapidas.qtd, 0, 'não é venda rápida');
  });

  await t.test('conta como venda normal: Visão geral, mais vendidos, Concluídos e histórico do cliente; sem cozinha', async () => {
    const tel = '17988887777';
    await db.query("INSERT INTO clientes (telefone, nome) VALUES ($1, 'Rita Souza') ON CONFLICT DO NOTHING", [tel]);
    const p = await s.venderNaFrente({ chave: chave(), telefone: tel, itens: [{ id: agua.id, qtd: 3 }], pagamentos: [{ forma: 'credito', valor: reais(3 * cent(agua.preco)) }] }, 'Ana', 'atendente');
    assert.equal(p.cliente, 'Rita Souza', 'o nome vem do cadastro');
    assert.equal(p.pagoCom, 'credito');
    const { rows: [linha] } = await db.query('SELECT telefone, status FROM pedidos WHERE num = $1', [p.num]);
    assert.equal(linha.telefone, tel, 'entra no histórico do cliente informado');
    let e;
    await estado({ query: { v: '' }, usuario: { nome: 'Dono', usuario: 'dono', perfil: 'admin' }, cliente: null, get: () => '', ip: '127.0.0.1' }, { json: (x) => { e = x; } });
    const naTela = e.pedidos.find((x) => x.num === p.num);
    assert.equal(naTela.status, 'concluido', 'aparece em Pedidos › Concluídos');
    assert.equal(naTela.origem, 'frente');
    /* Visão geral redesenhada (07/12): GET /api/visao-geral, em centavos */
    const vg = await require('../src/visao-geral').visaoGeral({ periodo: 'hoje' }, { nome: 'Dono', usuario: 'dono', perfil: 'admin' });
    assert.ok(vg.numeros.faturamento >= cent(total2b1a) + 3 * cent(agua.preco), 'entra no faturamento da Visão geral');
    assert.ok(vg.maisVendidos.quantidade.some((x) => x.id === agua.id), 'entra nos mais vendidos');
    assert.equal(vg.numeros.canais.frente.pedidos, 2, 'no canal Frente de caixa');
    assert.equal(e.pedidos.filter((x) => x.status === 'novo').length, 0, 'nada fica para a cozinha (sem som de pedido novo)');
    /* O app do cliente: o pedido aparece em "Meus pedidos", sem a chave e sem convite para avaliar */
    let cli;
    await estado({ query: { v: '', tela: 'cliente' }, usuario: null, cliente: { telefone: tel, nome: 'Rita Souza', enderecos: [] }, get: () => '', ip: '127.0.0.1' }, { json: (x) => { cli = x; } });
    const meu = cli.pedidos.find((x) => x.num === p.num);
    assert.ok(meu, 'histórico do cliente');
    assert.equal(meu.frenteChave, undefined, 'a chave fica com a equipe');
    const avaliacoes = require('../src/avaliacoes');
    await vaiFalhar(() => avaliacoes.avaliar(p.num, { nota: 5 }, tel), 409, /não recebe avaliação/);
  });

  await t.test('recusas não gravam nada (cozinha, esgotado, sem itens, sem pagamento, forma inválida, dinheiro sem o valor entregue)', async () => {
    const antes = await contagem(db);
    const pix = (v) => [{ forma: 'pix', valor: v }];
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), itens: [{ id: lanche.id, qtd: 1 }], pagamentos: pix(lanche.preco) }, 'Ana', 'atendente'), 409, /Lance pelo pedido para ir à cozinha/);
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), itens: [{ id: acabou.id, qtd: 1 }], pagamentos: pix(acabou.preco) }, 'Ana', 'atendente'), 409, /esgot/);
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), itens: [], pagamentos: pix(1) }, 'Ana', 'atendente'), 400);
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 1 }], pagamentos: [] }, 'Ana', 'atendente'), 400, /pagamento/);
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 1 }], pagamentos: [{ forma: 'cheque', valor: bebida.preco }] }, 'Ana', 'atendente'), 400, /inválida/);
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 1 }], pagamentos: [{ forma: 'dinheiro', valor: bebida.preco }] }, 'Ana', 'atendente'), 400, /valor entregue/);
    await vaiFalhar(() => s.venderNaFrente({ chave: 'curta', itens: [{ id: bebida.id, qtd: 1 }], pagamentos: pix(bebida.preco) }, 'Ana', 'atendente'), 400, /Atualize/);
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), itens: [{ id: 999999, qtd: 1 }], pagamentos: pix(1) }, 'Ana', 'atendente'), 400);
    assert.deepEqual(await contagem(db), antes);
  });

  await t.test('soma errada dos pagamentos: 400 e nada é gravado', async () => {
    const antes = await contagem(db);
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 2 }], pagamentos: [{ forma: 'pix', valor: bebida.preco }, { forma: 'credito', valor: 0.01 }] }, 'Ana', 'atendente'), 400, /somam/);
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 1 }], pagamentos: [{ forma: 'pix', valor: reais(cent(bebida.preco) + 1) }] }, 'Ana', 'atendente'), 400, /somam/);
    assert.deepEqual(await contagem(db), antes);
  });

  await t.test('desconto: o atendente recebe 403; o administrador dá, com motivo, e os pagamentos somam o valor cobrado', async () => {
    const antes = await contagem(db);
    const total = reais(2 * cent(bebida.preco));
    const cobrado = reais(cent(total) - 100);
    const ajuste = { cobrado, motivo: 'Cliente da casa' };
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), ajuste, itens: [{ id: bebida.id, qtd: 2 }], pagamentos: [{ forma: 'pix', valor: cobrado }] }, 'Ana', 'atendente'), 403, /não permite dar desconto/);
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), ajuste: { cobrado }, itens: [{ id: bebida.id, qtd: 2 }], pagamentos: [{ forma: 'pix', valor: cobrado }] }, 'Dono', 'admin'), 400, /motivo/);
    /* Revisão: desconto só com o total que a tela mostrava (esperado); sem ele, 400; com outro total, 409 */
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), ajuste, itens: [{ id: bebida.id, qtd: 2 }], pagamentos: [{ forma: 'pix', valor: cobrado }] }, 'Dono', 'admin'), 400, /Confira o total antes de dar desconto/);
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), ajuste, esperado: reais(cent(total) - 1), itens: [{ id: bebida.id, qtd: 2 }], pagamentos: [{ forma: 'pix', valor: cobrado }] }, 'Dono', 'admin'), 409, /A conta mudou/);
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), ajuste, esperado: total, itens: [{ id: bebida.id, qtd: 2 }], pagamentos: [{ forma: 'pix', valor: total }] }, 'Dono', 'admin'), 400, /somam/);
    assert.deepEqual(await contagem(db), antes);
    const p = await s.venderNaFrente({ chave: chave(), ajuste, esperado: total, itens: [{ id: bebida.id, qtd: 2 }], pagamentos: [{ forma: 'pix', valor: 0.5 }, { forma: 'dinheiro', valor: reais(cent(cobrado) - 50), recebido: 50 }] }, 'Dono', 'admin');
    assert.equal(p.ajusteValor.cobrado, cobrado);
    assert.equal(p.ajusteValor.diferenca, -1);
    const movs = (await pagamentosAbertos(db)).filter((m) => m.pedido === p.num);
    assert.equal(movs.filter((m) => m.ajuste).length, 1, 'o desconto fica só no primeiro pagamento');
    assert.equal(movs.find((m) => m.ajuste).ajuste.diferenca, -1);
    assert.equal(reais(movs.reduce((x, m) => x + cent(m.valor), 0)), cobrado);
  });

  await t.test('convênio: cliente conveniado, forma única, sem ajuste; a venda vai para a conta do cliente', async () => {
    const tel = '17977776666';
    await s.definirConvenio(tel, { ativo: true, cpf: CPF, limite: 0, diaFechamento: 10, empresa: 'Oficina', nome: 'Carlos' }, 'Dono');
    const antes = await contagem(db);
    const itens = [{ id: bebida.id, qtd: 1 }];
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), itens, pagamentos: [{ forma: 'convenio' }] }, 'Ana', 'atendente'), 400, /conveniado/);
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), telefone: tel, itens, pagamentos: [{ forma: 'convenio' }, { forma: 'pix', valor: 1 }] }, 'Ana', 'atendente'), 400, /uma forma só/);
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), telefone: tel, itens, esperado: bebida.preco, ajuste: { cobrado: reais(cent(bebida.preco) - 50), motivo: 'Desconto' }, pagamentos: [{ forma: 'convenio' }] }, 'Dono', 'admin'), 400, /convênio/);
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), telefone: '17911112222', itens, pagamentos: [{ forma: 'convenio' }] }, 'Ana', 'atendente'), 403, /convênio/);
    assert.deepEqual(await contagem(db), antes);
    const p = await s.venderNaFrente({ chave: chave(), telefone: tel, itens, pagamentos: [{ forma: 'convenio' }] }, 'Ana', 'atendente');
    assert.equal(p.pag, 'convenio');
    assert.equal(p.pagoCom, 'convenio');
    assert.equal(p.cliente, 'Carlos');
    const { rows: [n] } = await db.query('SELECT count(*)::int AS n FROM caixa_movimentos WHERE pedido = $1', [p.num]);
    assert.equal(n.n, 0, 'convênio não entra em caixa nenhum');
    const ext = await s.extratoConvenio(tel);
    assert.ok(ext.compras.some((x) => x.num === p.num), 'a venda entra no extrato do convênio');
    assert.equal(ext.devido, bebida.preco);
    const m = (await pagamentosAbertos(db)).find((x) => x.pedido === p.num);
    assert.equal(m.forma, 'convenio', 'a venda no convênio fica no turno (guardada no pedido)');
    assert.equal(m.frente, true);
  });

  await t.test('chave repetida (reenvio, duas abas ao mesmo tempo): uma venda só', async () => {
    const k = chave();
    const corpo = { chave: k, itens: [{ id: agua.id, qtd: 1 }], pagamentos: [{ forma: 'pix', valor: agua.preco }] };
    const banco0 = await saldo(db, 'banco');
    const [a, b] = await Promise.all([s.venderNaFrente(corpo, 'Ana', 'atendente'), s.venderNaFrente(corpo, 'Ana', 'atendente')]);
    assert.equal(a.num, b.num);
    assert.ok(a.repetida || b.repetida, 'a segunda recebe a venda que já existe');
    /* Revisão: a mesma chave com outro conteúdo não devolve a venda antiga em silêncio */
    await vaiFalhar(() => s.venderNaFrente({ ...corpo, pagamentos: [{ forma: 'pix', valor: 999 }] }, 'Ana', 'atendente'), 409, new RegExp(`já foi registrada \\(#${a.num}\\) com outros itens ou valores`));
    const { rows: [x] } = await db.query("SELECT count(*)::int AS n FROM pedidos WHERE dados->>'frenteChave' = $1", [k]);
    assert.equal(x.n, 1);
    assert.equal(await saldo(db, 'banco'), banco0 + cent(agua.preco), 'o dinheiro entrou uma vez');
  });

  await t.test('sem caixa para a forma: recusa e nada é gravado', async () => {
    const antes = await contagem(db);
    const { rows: [g] } = await db.query("SELECT id FROM caixa_contas WHERE papel = 'gaveta'");
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), itens: [{ id: agua.id, qtd: 1 }], pagamentos: [{ forma: 'pix', valor: agua.preco, caixa: g.id }] }, 'Ana', 'atendente'), 400, /não recebe Pix/);
    await db.query("UPDATE caixa_contas SET ativo = false WHERE papel = 'maquininha'");
    try {
      await vaiFalhar(() => s.venderNaFrente({ chave: chave(), itens: [{ id: agua.id, qtd: 1 }], pagamentos: [{ forma: 'debito', valor: agua.preco }] }, 'Ana', 'atendente'), 409, /Nenhum caixa aberto recebe/);
    } finally {
      await db.query("UPDATE caixa_contas SET ativo = true WHERE papel = 'maquininha'");
    }
    assert.deepEqual(await contagem(db), antes, 'o pedido também não ficou gravado (transação única)');
  });

  await t.test('estoque: com a baixa automática, os itens da ficha saem na venda', async () => {
    const estoque = require('../src/estoque');
    const item = await estoque.criarItem({ nome: `Lata teste ${Date.now()}`, unidade: 'un', tipo: 'revenda', atual: 10 }, 'Dono');
    const cardapio = structuredClone(loja.obter().cardapio);
    cardapio.produtos = cardapio.produtos.map((p) => (p.id === bebida.id ? { ...p, ficha: [{ item: item.id, qtd: 1, rotulo: item.nome, mostra: false, tira: false }] } : p));
    await loja.salvarCardapio(cardapio);
    await loja.salvarConfig({ ...loja.obter().config, estoque: { automatico: true } });
    const p = await s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 3 }], pagamentos: [{ forma: 'pix', valor: reais(3 * cent(bebida.preco)) }] }, 'Ana', 'atendente');
    assert.deepEqual(p.estoque.baixado, [[item.id, 3]], "o que saiu do estoque (volta se a venda for desfeita)");
    const { rows: [it] } = await db.query('SELECT atual FROM estoque_itens WHERE id = $1', [item.id]);
    assert.equal(Number(it.atual), 7);
    await loja.salvarConfig({ ...loja.obter().config, estoque: { automatico: false } });
    const q = await s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 1 }], pagamentos: [{ forma: 'pix', valor: bebida.preco }] }, 'Ana', 'atendente');
    assert.equal(q.estoque, undefined, 'no modo manual não baixa');
  });

  await t.test('turno atrasado (caixa de ontem aberto): 409 e nada é gravado', async () => {
    const t0 = await turno();
    const antes = await contagem(db);
    await db.query("UPDATE caixas SET dados = dados || '{\"dia\": \"2020-01-01\", \"dias\": [\"2020-01-01\"]}'::jsonb WHERE id = $1", [t0.id]);
    try {
      await vaiFalhar(() => s.venderNaFrente({ chave: chave(), itens: [{ id: agua.id, qtd: 1 }], pagamentos: [{ forma: 'pix', valor: agua.preco }] }, 'Ana', 'atendente'), 409);
    } finally {
      await db.query('UPDATE caixas SET dados = $2 WHERE id = $1', [t0.id, t0.dados]);
    }
    assert.deepEqual(await contagem(db), antes);
  });
});

test('frente de caixa: venda direta no turno antigo (sem a marca)', { skip: pular }, async () => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const pagamentos = require('../src/caixa/pagamentos');
  const contas = require('../public/compartilhado/js/contas-caixa.js');
  const { bebida, agua, restaurar } = await prepararFrente(db, loja);
  try {
    const turnoId = await turnoAntigo(db);
    await abrirGaveta(s, 0);
    const t = async () => (await db.query('SELECT id, dados FROM caixas WHERE id = $1', [turnoId])).rows[0];
    assert.equal((await t()).dados.contabilidade, undefined, 'turno antigo');
    const total = reais(cent(bebida.preco) + cent(agua.preco));
    const p = await s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 1 }, { id: agua.id, qtd: 1 }],
      pagamentos: [{ forma: 'dinheiro', valor: bebida.preco, recebido: 50 }, { forma: 'debito', valor: agua.preco }] }, 'Ana', 'atendente');
    const json = (await t()).dados.movimentos.filter((m) => m.pedido === p.num);
    assert.equal(json.length, 2, 'o JSON do turno antigo recebe os dois pagamentos');
    assert.ok(json.every((m) => m.frente === true && m.tipo === 'balcao'));
    assert.equal(contas.resumo((await t()).dados).vendas, total);
    /* O caixa novo tem os mesmos pagamentos (o adaptador remonta igual ao JSON) */
    const novo = (await pagamentos.doTurno(db, turnoId)).filter((m) => m.pedido === p.num);
    const campos = (m) => ({ id: m.id, tipo: m.tipo, pedido: m.pedido, forma: m.forma, valor: m.valor, frente: m.frente, recebido: m.recebido, troco: m.troco, caixa: m.caixa, por: m.por, ref: m.ref });
    assert.deepEqual(novo.map(campos), json.map(campos));
    const { rows: [n] } = await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE pedido = $1 AND status = 'ativo'", [p.num]);
    assert.equal(n.n, 2);
  } finally {
    await restaurar();
  }
});
