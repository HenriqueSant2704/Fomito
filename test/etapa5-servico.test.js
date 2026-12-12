// Etapa 5 · lote 6: serviço da mesa.
//   • config.mesa.servico = { ativo:false, bp:1000, modo:'incluso'|'opcional' } (desligado por padrão: nada muda);
//   • na comanda, incluir ou retirar sem motivo (registra quem), respeitando o "em recebimento";
//   • fecharComanda: total = consumo + serviço (o esperado inclui o serviço); desconto rateado entre consumo e serviço;
//     serviço dividido entre os pagamentos (centavos exatos), em linhas :serv (categoria taxa_servico), por garçom;
//   • por garçom: na proporção do que cada um lançou; o QR vai para quem fechou; caixa fechando divide entre os garçons;
//   • correção e redivisão levam o serviço junto; a Frente de caixa vê o total com o serviço; relatório "Serviço por garçom".
process.env.ESTOQUE = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pagamentosAbertos, ADMIN, pular } = require('./ajuda-banco');
if (!pular) require('./ajuda-servir').servirAntesDeFechar(require('../src/servicos')); // 12/12: a mesa só fecha servida (ajuda-servir.js)
const { vaiFalhar } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('etapa 5 · lote 6: regras do serviço (rateio e pesos)', async () => {
  const sv = require('../src/servico');
  assert.deepEqual(sv.ratear(1000, [6000, 5000]), [545, 455]);
  assert.deepEqual(sv.ratear(100, [1, 1, 1]), [34, 33, 33], 'centavos exatos');
  assert.deepEqual(sv.ratear(0, [1, 2]), [0, 0]);
  assert.deepEqual(sv.limpar({ ativo: true, bp: 99999, modo: 'x' }), { ativo: true, bp: 1000, modo: 'incluso' });
  const it = (v) => [{ id: 1, qtd: 1, preco: v, nome: 'X' }];
  const rod = [
    { por: 'garcom', quem: 'Gil', perfil: 'garcom', itens: it(60) },
    { por: 'garcom', quem: 'Léo', perfil: 'garcom', itens: it(20) },
    { por: 'qr', itens: it(10) },
    { por: 'garcom', quem: 'Ana', perfil: 'atendente', itens: it(10) },
  ];
  /* Fechou o garçom Gil: o QR e o lançado pela atendente vão para ele */
  assert.deepEqual(await sv.pesos({ rodadas: rod }, { nome: 'Gil', perfil: 'garcom' }), [{ nome: 'Gil', peso: 8000 }, { nome: 'Léo', peso: 2000 }]);
  /* Fechou o caixa: os garçons da mesa na proporção do que lançaram (a parte sem dono não muda a proporção) */
  assert.deepEqual(await sv.pesos({ rodadas: rod }, { nome: 'Ana', perfil: 'atendente' }), [{ nome: 'Gil', peso: 6000 }, { nome: 'Léo', peso: 2000 }]);
  /* Só QR, fechado pelo caixa: sem garçom */
  assert.deepEqual(await sv.pesos({ rodadas: [rod[2]] }, { nome: 'Ana', perfil: 'atendente' }), [{ nome: '', peso: 1000 }]);
  /* Rodada antiga (sem perfil): o perfil pela equipe */
  assert.deepEqual(await sv.pesos({ rodadas: [{ por: 'garcom', quem: 'Gil', itens: it(10) }] }, { nome: 'Ana', perfil: 'admin' }, async (q) => (q === 'Gil' ? 'garcom' : null)),
    [{ nome: 'Gil', peso: 1000 }]);
  assert.deepEqual(sv.partes(1000, [{ nome: 'Gil', peso: 3 }, { nome: 'Léo', peso: 1 }]), [{ nome: 'Gil', valor: 750 }, { nome: 'Léo', valor: 250 }]);
});

test('etapa 5 · lote 6: serviço da mesa no caixa', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const formas = require('../src/formas');
  const sv = require('../src/servico');
  const configAntes = structuredClone(loja.obter().config);
  t.after(() => loja.salvarConfigCompleta(configAntes));
  const definir = (servico) => loja.salvarConfigCompleta({ ...loja.obter().config, mesa: { servico } });
  await abrirGaveta(s, 0);
  let mesaN = 10;
  const it = (v) => [{ id: 1, qtd: 1, preco: v, nome: 'Item' }];
  /** Abre uma comanda com as rodadas (total = soma) */
  const comanda = async (rodadas) => {
    const mesa = ++mesaN;
    const total = rodadas.reduce((s, r) => s + r.itens.reduce((a, i) => a + i.preco * i.qtd, 0), 0);
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES ($1, $2, $3)', [mesa, { mesa, rodadas, abertaPor: 'equipe', abertaEm: Date.now() }, total]);
    return mesa;
  };
  const linhasDa = async (numero) => (await db.query(`SELECT m.forma, m.valor::int AS valor, m.chave, m.detalhes, cat.codigo AS categoria FROM caixa_movimentos m
    JOIN caixa_categorias cat ON cat.id = m.categoria WHERE m.comanda = $1 AND m.status = 'ativo' AND m.origem = 'venda' ORDER BY m.id`, [numero])).rows;
  const gil = (v) => ({ por: 'garcom', quem: 'Gil', perfil: 'garcom', itens: it(v) });

  await t.test('desligado (padrão): nada muda', async () => {
    assert.deepEqual(sv.config(), { ativo: false, bp: 1000, modo: 'incluso' });
    const mesa = await comanda([gil(50)]);
    await vaiFalhar(() => s.servicoNaComanda(mesa, { aplicar: true }, 'Gil'), 409, /desligado/);
    const f = await s.fecharComanda(mesa, { pagamentos: [{ forma: 'pix', valor: 50 }], esperado: 50 }, 'Gil', 'garcom');
    assert.equal(f.servico, 0);
    assert.equal('servicoCobrado' in f, false);
    assert.deepEqual((await linhasDa(f.numero)).map((x) => [x.categoria, x.valor]), [['venda_salao', 5000]]);
  });

  await t.test('ligado (10%, incluso): o esperado inclui o serviço; dividido entre os pagamentos em linhas :serv', async () => {
    await definir({ ativo: true, bp: 1000, modo: 'incluso' });
    const mesa = await comanda([gil(60), { por: 'qr', itens: it(40) }]);
    await vaiFalhar(() => s.fecharComanda(mesa, { pagamentos: [{ forma: 'pix', valor: 100 }], esperado: 100 }, 'Gil', 'garcom'), 409, /A conta mudou: o valor agora é R\$ 110,00/);
    const f = await s.fecharComanda(mesa, { pagamentos: [{ forma: 'dinheiro', valor: 60, recebido: 60 }, { forma: 'credito', valor: 50 }], pessoas: 2, esperado: 110 }, 'Gil', 'garcom');
    assert.deepEqual([f.servico, f.servicoCobrado, f.servicoBp], [10, 10, 1000]);
    const l = await linhasDa(f.numero);
    assert.deepEqual(l.map((x) => [x.forma, x.categoria, x.valor, x.chave.split(':').slice(3).join(':')]), [
      ['dinheiro', 'venda_salao', 5455, ''], ['dinheiro', 'taxa_servico', 545, 'serv'],
      ['credito', 'venda_salao', 4545, ''], ['credito', 'taxa_servico', 455, 'serv']]);
    /* O QR foi para quem fechou (o garçom Gil) */
    assert.deepEqual(l.filter((x) => x.categoria === 'taxa_servico').map((x) => x.detalhes.servico.partes), [[{ nome: 'Gil', valor: 545 }], [{ nome: 'Gil', valor: 455 }]]);
    /* O adaptador do turno: o pagamento inteiro, com a parte do serviço */
    const pags = (await pagamentosAbertos(db)).filter((m) => m.comanda === f.numero);
    assert.deepEqual(pags.map((m) => [m.valor, m.servico]), [[60, 5.45], [50, 4.55]]);
  });

  await t.test('desconto rateado entre consumo e serviço; fechado pelo caixa, dividido entre os garçons da mesa', async () => {
    const mesa = await comanda([gil(60), { por: 'garcom', quem: 'Léo', perfil: 'garcom', itens: it(20) }, { por: 'qr', itens: it(20) }]);
    const f = await s.fecharComanda(mesa, { pagamentos: [{ forma: 'pix', valor: 88 }], esperado: 110, ajuste: { cobrado: 88, motivo: 'Cliente fiel' } }, 'Dono', 'admin', ADMIN);
    assert.equal(f.servicoCobrado, 8, 'o serviço diminui na mesma proporção (110 → 88: 10 → 8)');
    const [consumo, servico] = await linhasDa(f.numero);
    assert.deepEqual([consumo.valor, servico.valor], [8000, 800]);
    assert.deepEqual(servico.detalhes.servico.partes, [{ nome: 'Gil', valor: 600 }, { nome: 'Léo', valor: 200 }]);
  });

  await t.test('opcional: só entra se incluir; incluir e retirar sem motivo, com quem fez; "em recebimento" de outra pessoa: 409', async () => {
    await definir({ ativo: true, bp: 1000, modo: 'opcional' });
    const mesa = await comanda([gil(30)]);
    const { rows: [l] } = await db.query('SELECT * FROM comandas WHERE mesa = $1 AND aberta', [mesa]);
    assert.deepEqual(require('../src/regras').servicoDaMesa(l), { bp: 1000, valor: 0, aplicado: false });
    const c1 = await s.servicoNaComanda(mesa, { aplicar: true }, 'Gil');
    assert.deepEqual(c1.servicoConta, { bp: 1000, valor: 3, aplicado: true });
    assert.deepEqual(c1.servicoMesa.historico.map((h) => [h.por, h.aplicado]), [['Gil', true]]);
    await vaiFalhar(() => s.servicoNaComanda(mesa, { aplicar: 'sim' }, 'Gil'), 400);
    /* A Frente de caixa reserva a conta: o total já vem com o serviço */
    const r = await s.reservarRecebimento({ mesa }, { nome: 'Ana', usuario: 'ana', perfil: 'atendente' });
    assert.equal(r.total, 33);
    await vaiFalhar(() => s.servicoNaComanda(mesa, { aplicar: false }, 'Gil', { nome: 'Gil', usuario: 'gil', perfil: 'garcom' }), 409, /está sendo recebida/);
    const c2 = await s.servicoNaComanda(mesa, { aplicar: false }, 'Ana', { nome: 'Ana', usuario: 'ana', perfil: 'atendente' });
    assert.deepEqual(c2.servicoConta, { bp: 1000, valor: 0, aplicado: false });
    assert.deepEqual(c2.servicoMesa.historico.map((h) => [h.por, h.aplicado]), [['Gil', true], ['Ana', false]]);
    const f = await s.fecharComanda(mesa, { pagamentos: [{ forma: 'pix', valor: 30 }], esperado: 30 }, 'Ana', 'atendente', { nome: 'Ana', usuario: 'ana', perfil: 'atendente' });
    assert.equal(f.servico, 0);
    await definir({ ativo: true, bp: 1000, modo: 'incluso' });
  });

  let corrigida;
  await t.test('correção do valor: o serviço acompanha; a taxa da forma é sobre o total; redivisão divide o serviço', async () => {
    await db.query("UPDATE formas_pagamento SET taxa_bp = 319 WHERE codigo = 'credito'");
    formas.invalidar();
    const mesa = await comanda([gil(100)]);
    const f = await s.fecharComanda(mesa, { pagamentos: [{ forma: 'credito', valor: 110 }], esperado: 110 }, 'Gil', 'garcom');
    corrigida = f.numero;
    const { rows: maq } = await db.query("SELECT valor::int AS valor FROM caixa_movimentos WHERE comanda = $1 AND origem = 'taxa' AND status = 'ativo'", [f.numero]);
    assert.deepEqual(maq.map((x) => x.valor), [351], 'uma taxa da maquininha, sobre os R$ 110,00');
    const m = (await pagamentosAbertos(db)).find((x) => x.comanda === f.numero);
    await s.corrigirMovimento(m.id, { valor: 99 }, { motivo: 'desconto' }, 'Dono', 'admin');
    assert.deepEqual((await linhasDa(f.numero)).map((x) => [x.categoria, x.valor]), [['venda_salao', 9000], ['taxa_servico', 900]]);
    await db.query("UPDATE formas_pagamento SET taxa_bp = 0 WHERE codigo = 'credito'");
    formas.invalidar();
  });

  await t.test('redivisão da mesa: o serviço cobrado redividido entre as partes', async () => {
    const mesa = await comanda([gil(100)]);
    const f = await s.fecharComanda(mesa, { pagamentos: [{ forma: 'pix', valor: 110 }], esperado: 110 }, 'Gil', 'garcom');
    await s.redividirComanda(f.numero, { pessoas: 2, forma: 'pix', motivo: 'Eram dois' }, 'Ana');
    const l = await linhasDa(f.numero);
    assert.deepEqual(l.filter((x) => x.categoria === 'taxa_servico').map((x) => x.valor), [500, 500]);
    assert.equal(l.reduce((s2, x) => s2 + x.valor, 0), 11000);
  });

  await t.test('a rodada lançada pelo garçom guarda o perfil', async () => {
    const produto = loja.obter().cardapio.produtos.find((p) => !p.esgotado && !(p.tamanhos || []).length && !p.escolha);
    const c = await s.lancarNaComanda(1, [{ id: produto.id, qtd: 1 }], { nome: 'Mesa 40', por: 'garcom', quem: 'Gil', usuario: { nome: 'Gil', usuario: 'gil', perfil: 'garcom' } });
    /* Lote 10b: o perfil fica gravado na comanda (a resposta, que também vai para o cliente, não o leva) */
    const { rows: [gravada] } = await db.query('SELECT dados FROM comandas WHERE mesa = 1 AND aberta');
    assert.ok(gravada.dados.rodadas.every((r) => r.perfil === 'garcom' && r.quem === 'Gil'));
    assert.ok(c.rodadas.every((r) => r.perfil === undefined && r.quem === 'Gil'));
  });

  await t.test('relatório "Serviço por garçom" e exportação', async () => {
    const r = await require('../src/caixa/relatorios').gerar('servico', { periodo: '7dias' }, ADMIN);
    const { rows: [tot] } = await db.query(`SELECT COALESCE(sum(m.valor), 0)::int AS v FROM caixa_movimentos m JOIN caixa_categorias cat ON cat.id = m.categoria
      WHERE cat.codigo = 'taxa_servico' AND m.status = 'ativo'`);
    assert.equal(r.total, tot.v);
    assert.deepEqual(r.lista.map((x) => x.nome).sort(), ['Gil', 'Léo']);
    assert.ok(corrigida);
    const arq = await require('../src/caixa/relatorios-exportar').csv('servico', { periodo: '7dias' }, ADMIN);
    assert.match(typeof arq === 'string' ? arq : JSON.stringify(arq), /Serviço por garçom/);
  });
});
