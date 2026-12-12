// Etapa 5 · lote 9b: os cenários da revisão independente dos lotes 4 (prazo e "A receber") e 6 (serviço da mesa), com o
// comportamento corrigido e as decisões do dono (seção 24): o serviço conta como venda; o acréscimo não aumenta o serviço;
// 31/12 não é dia útil.
process.env.ESTOQUE = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, pagamentosAbertos, ADMIN, pular } = require('./ajuda-banco');
if (!pular) require('./ajuda-servir').servirAntesDeFechar(require('../src/servicos')); // 12/12: a mesa só fecha servida (ajuda-servir.js)
const { vaiFalhar } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('lote 9b: feriados e dias úteis (datas conhecidas; 31/12 não é dia útil)', () => {
  const d = require('../src/caixa/dinheiro');
  const esperado = { 2024: '2024-03-31', 2025: '2025-04-20', 2026: '2026-04-05', 2027: '2027-03-28', 2028: '2028-04-16', 2029: '2029-04-01', 2030: '2030-04-21', 2031: '2031-04-13', 2032: '2032-03-28', 2033: '2033-04-17', 2035: '2035-03-25', 2038: '2038-04-25' };
  for (const [a, p] of Object.entries(esperado)) assert.equal(d.pascoa(Number(a)), p, `Páscoa ${a}`);
  const f27 = d.feriados(2027);
  const f28 = d.feriados(2028);
  for (const x of ['2027-02-08', '2027-02-09', '2027-03-26', '2027-05-27', '2027-12-31']) assert.ok(f27.has(x), x);
  for (const x of ['2028-02-28', '2028-02-29', '2028-04-14', '2028-06-15']) assert.ok(f28.has(x), x);
  assert.ok(!f27.has('2027-02-10'), 'quarta de cinzas é dia útil');
  assert.equal(d.diaUtil('2026-12-31'), false, '31/12 não é dia útil (decisão do dono)');
  assert.equal(d.somarDiasUteis('2026-12-30', 1), '2027-01-04', 'pula o 31/12, o 1º/1 e o fim de semana');
  assert.equal(d.somarDiasUteis('2026-12-31', 1), '2027-01-04');
  assert.equal(d.somarDiasUteis('2027-12-31', 1), '2028-01-03');
  assert.equal(d.somarDiasUteis('2028-02-25', 1), '2028-03-01', 'Carnaval 2028 em ano bissexto');
  assert.equal(d.somarDiasUteis('2030-04-19', 1), '2030-04-22', 'Sexta Santa 2030');
});

test('lote 9b: serviço da mesa (revisão dos lotes 4 e 6)', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const sv = require('../src/servico');
  const rel = require('../src/caixa/relatorios');
  const configAntes = structuredClone(loja.obter().config);
  t.after(() => loja.salvarConfigCompleta(configAntes));
  await loja.salvarConfigCompleta({ ...loja.obter().config, mesa: { servico: { ativo: true, bp: 1000, modo: 'incluso' } } });
  await abrirGaveta(s, 0);
  const TEL = '11987654321';
  await s.definirConvenio(TEL, { ativo: true, cpf: '52998224725', limite: 0, diaFechamento: 10, empresa: 'Oficina', nome: 'Carlos' }, 'Dono');
  let mesaN = 10;
  const it = (v) => [{ id: 1, qtd: 1, preco: v, nome: 'Item' }];
  const comanda = async (rodadas, extra = {}) => {
    const mesa = ++mesaN;
    const total = Math.round(rodadas.reduce((s2, r) => s2 + r.itens.reduce((a, i) => a + i.preco * i.qtd, 0), 0) * 100) / 100;
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES ($1, $2, $3)', [mesa, { mesa, rodadas, abertaPor: 'equipe', abertaEm: Date.now(), ...extra }, total]);
    return mesa;
  };
  const linhasDa = async (numero) => (await db.query(`SELECT m.forma, m.valor::int AS valor, m.detalhes, cat.codigo AS categoria FROM caixa_movimentos m
    JOIN caixa_categorias cat ON cat.id = m.categoria WHERE m.comanda = $1 AND m.status = 'ativo' AND m.origem = 'venda' ORDER BY m.id`, [numero])).rows;
  const { rows: [{ id: idGil }] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ('Gil', 'gil_l46', 'x', 'garcom') ON CONFLICT (usuario) DO UPDATE SET nome = 'Gil' RETURNING id");
  t.after(() => db.query('DELETE FROM usuarios WHERE id = $1', [idGil]));
  const gil = (v) => ({ por: 'garcom', quem: 'Gil', perfil: 'garcom', login: 'gil_l46', itens: it(v) });
  const leo = (v) => ({ por: 'garcom', quem: 'Léo', perfil: 'garcom', itens: it(v) });
  const conferir = (l) => {
    for (const x of l.filter((y) => y.categoria === 'taxa_servico')) assert.equal(x.detalhes.servico.partes.reduce((a, p) => a + p.valor, 0), x.valor, 'partes = linha :serv');
  };

  await t.test('3 formas, desconto de 7% e dinheiro com troco: centavos exatos', async () => {
    const mesa = await comanda([gil(50), leo(37.37)]); // 87,37 + 8,74 = 96,11
    const f = await s.fecharComanda(mesa, { pagamentos: [{ forma: 'dinheiro', valor: 30, recebido: 50 }, { forma: 'credito', valor: 30 }, { forma: 'pix', valor: 29.38 }], pessoas: 3, esperado: 96.11, ajuste: { cobrado: 89.38, motivo: 'desconto 7%' } }, 'Dono', 'admin', ADMIN);
    const l = await linhasDa(f.numero);
    conferir(l);
    assert.equal(l.filter((x) => x.categoria === 'taxa_servico').reduce((a, x) => a + x.valor, 0), Math.round(f.servicoCobrado * 100));
    assert.equal(l.reduce((a, x) => a + x.valor, 0), 8938);
    assert.ok(f.servicoCobrado < f.servico, 'o desconto continua rateado');
  });

  await t.test('acréscimo: o serviço continua no valor cheio (o acréscimo é da loja)', async () => {
    const mesa = await comanda([gil(100)]);
    const f = await s.fecharComanda(mesa, { pagamentos: [{ forma: 'pix', valor: 120 }], esperado: 110, ajuste: { cobrado: 120, motivo: 'arredondou' } }, 'Dono', 'admin', ADMIN);
    assert.deepEqual([f.servico, f.servicoCobrado], [10, 10]);
    assert.deepEqual((await linhasDa(f.numero)).map((x) => [x.categoria, x.valor]), [['venda_salao', 11000], ['taxa_servico', 1000]]);
  });

  let numConv;
  await t.test('convênio + dinheiro: o relatório soma a parte do serviço no convênio ("no convênio")', async () => {
    const mesa = await comanda([gil(100)]);
    const f = await s.fecharComanda(mesa, { pagamentos: [{ forma: 'convenio', valor: 55, telefone: TEL }, { forma: 'dinheiro', valor: 55, recebido: 100 }], pessoas: 2, esperado: 110 }, 'Gil', 'garcom', { nome: 'Gil', usuario: 'gil_l46', perfil: 'garcom' });
    numConv = f.numero;
    conferir(await linhasDa(f.numero));
    const r = await rel.gerar('servico', { periodo: '7dias' }, ADMIN);
    const g = r.lista.find((x) => x.usuario === 'gil_l46');
    assert.ok(g.noConvenio >= 500, 'a metade do serviço da conta paga no convênio');
    assert.equal(g.valor, g.noCaixa + g.noConvenio);
    assert.equal(r.noConvenio, r.lista.reduce((a, x) => a + x.noConvenio, 0));
  });

  await t.test('garçom renomeado: o relatório agrupa pelo login e mostra o nome atual', async () => {
    await db.query("UPDATE usuarios SET nome = 'Gilberto' WHERE usuario = 'gil_l46'");
    const r = await rel.gerar('servico', { periodo: '7dias' }, ADMIN);
    const doGil = r.lista.filter((x) => x.usuario === 'gil_l46');
    assert.equal(doGil.length, 1);
    assert.equal(doGil[0].nome, 'Gilberto');
    await db.query("UPDATE usuarios SET nome = 'Gil' WHERE usuario = 'gil_l46'");
  });

  await t.test('relatório de formas: um pagamento conta uma vez (consumo e serviço)', async () => {
    const r = await rel.gerar('formas', { periodo: '7dias' }, ADMIN);
    const { rows: [x] } = await db.query("SELECT count(DISTINCT detalhes->>'ref')::int AS n FROM caixa_movimentos WHERE status = 'ativo' AND origem = 'venda' AND forma = 'pix'");
    assert.equal(r.formas.find((y) => y.forma === 'pix').qtd, x.n);
  });

  await t.test('estado do cliente: sem quem incluiu ou retirou e sem a divisão por garçom', async () => {
    const mesa = await comanda([gil(20)]);
    await s.servicoNaComanda(mesa, { aplicar: false }, 'Gil');
    const { rows: [l] } = await db.query('SELECT * FROM comandas WHERE mesa = $1 AND aberta', [mesa]);
    const doCliente = s.comandaDaLinha(l);
    assert.deepEqual(doCliente.servicoMesa, { aplicado: false });
    assert.equal(s.comandaDaLinha(l, { equipe: true }).servicoMesa.historico.length, 1, 'a equipe vê o histórico');
    await s.servicoNaComanda(mesa, { aplicar: true }, 'Gil');
    const f = await s.fecharComanda(mesa, { pagamentos: [{ forma: 'pix', valor: 22 }], esperado: 22 }, 'Gil', 'garcom');
    const { rows: [l2] } = await db.query('SELECT * FROM comandas WHERE numero = $1', [f.numero]);
    assert.equal('servicoPor' in s.comandaDaLinha(l2), false);
    assert.ok(s.comandaDaLinha(l2, { equipe: true }).servicoPor);
  });

  await t.test('modo trocado com a comanda aberta: a escolha fica gravada e a comanda não muda', async () => {
    const mesa = await comanda([gil(50)]);
    const c1 = await s.servicoNaComanda(mesa, { aplicar: true }, 'Gil'); // já estava aplicado (incluso): grava mesmo assim
    assert.equal(c1.servicoMesa.aplicado, true);
    assert.deepEqual(c1.servicoMesa.historico, [], 'o histórico só tem o que mudou');
    await loja.salvarConfigCompleta({ ...loja.obter().config, mesa: { servico: { ...loja.obter().config.mesa.servico, modo: 'opcional' } } });
    const { rows: [l] } = await db.query('SELECT * FROM comandas WHERE mesa = $1 AND aberta', [mesa]);
    assert.deepEqual(require('../src/regras').servicoDaMesa(l), { bp: 1000, valor: 5, aplicado: true });
    await loja.salvarConfigCompleta({ ...loja.obter().config, mesa: { servico: { ...loja.obter().config.mesa.servico, modo: 'incluso' } } });
  });

  await t.test('comanda aberta antes de ligar o serviço não ganha serviço sozinha; a que abre depois guarda o estado', async () => {
    await loja.salvarConfigCompleta({ ...loja.obter().config, mesa: { servico: { ativo: false, bp: 1000, modo: 'incluso' } } });
    const antes = await comanda([gil(30)], { abertaEm: Date.now() - 1000 });
    await loja.salvarConfigCompleta({ ...loja.obter().config, mesa: { servico: { ativo: true, bp: 1000, modo: 'incluso' } } });
    assert.ok(loja.obter().config.mesa.servico.ligadoEm > 0);
    const { rows: [l] } = await db.query('SELECT * FROM comandas WHERE mesa = $1 AND aberta', [antes]);
    assert.equal(require('../src/regras').servicoDaMesa(l).aplicado, false);
    /* Aberta pelo garçom com o serviço ligado: o estado fica na comanda */
    const produto = loja.obter().cardapio.produtos.find((p) => !p.esgotado && !(p.tamanhos || []).length && !p.escolha);
    const c = await s.lancarNaComanda(2, [{ id: produto.id, qtd: 1 }], { nome: 'Mesa 2', por: 'garcom', quem: 'Gil', usuario: { nome: 'Gil', usuario: 'gil_l46', perfil: 'garcom' } });
    assert.equal(c.servicoMesa.aplicado, true);
    /* Lote 10b: o login fica gravado na comanda (a resposta, que também vai para o cliente, não o leva) */
    const { rows: [gravada] } = await db.query('SELECT dados FROM comandas WHERE mesa = 2 AND aberta');
    assert.equal(gravada.dados.rodadas[0].login, 'gil_l46', 'a rodada guarda o login');
    assert.equal(c.rodadas[0].login, undefined);
  });

  await t.test('PUT /config/servico: fora da faixa é 400 (não volta a 10% em silêncio)', () => {
    assert.throws(() => sv.validar({ bp: 99999 }), (e) => e.status === 400 && /entre 0% e 30%/.test(e.message));
    assert.throws(() => sv.validar({ bp: 10.5 }), (e) => e.status === 400);
    assert.throws(() => sv.validar({ ativo: 'sim' }), (e) => e.status === 400 && /ligado/.test(e.message));
    assert.throws(() => sv.validar({ modo: 'x' }), (e) => e.status === 400);
    assert.doesNotThrow(() => sv.validar({ ativo: true, bp: 1200, modo: 'opcional' }));
  });

  await t.test('pesos com o login: rodada nova pelo login; antiga sem login pelo perfil e login da equipe', async () => {
    const p = await sv.pesos({ rodadas: [gil(10), { por: 'garcom', quem: 'Gil', itens: it(10) }] }, { nome: 'Ana', perfil: 'atendente' },
      async () => ({ perfil: 'garcom', usuario: 'gil_l46' }));
    assert.deepEqual(p, [{ nome: 'Gil', usuario: 'gil_l46', peso: 2000 }], 'as duas rodadas no mesmo garçom');
    assert.deepEqual(sv.partes(1000, p), [{ nome: 'Gil', usuario: 'gil_l46', valor: 1000 }]);
  });

  void numConv;
});

test('lote 9b: "A receber" (hoje do calendário, devolução de outro dia, índice)', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const formas = require('../src/formas');
  const mov = require('../src/caixa/movimentos');
  const receber = require('../src/caixa/receber');
  const { dia } = require('../src/caixa/dinheiro');
  const idDo = async (papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;
  const gaveta = await idDo('gaveta');
  const maq = await idDo('maquininha');

  await t.test('o índice parcial existe', async () => {
    const { rows } = await db.query("SELECT 1 FROM pg_indexes WHERE indexname = 'caixa_movimentos_a_receber'");
    assert.equal(rows.length, 1);
  });

  await t.test('sem nada a receber, a lista vem vazia (sem consultar o resto)', async () => {
    const r = await receber.listar();
    assert.deepEqual([r.itens, r.total, r.proximo, r.devolvidas], [[], { bruto: 0, taxa: 0, liquido: 0 }, null, { qtd: 0, bruto: 0 }]);
    assert.equal(r.hoje, dia(), 'o hoje é o dia do calendário');
  });

  await t.test('devolução de outro dia: a venda sai do "A receber" e aparece em devolvidas', async () => {
    await db.query("UPDATE formas_pagamento SET prazo_dias = 30 WHERE codigo = 'credito'");
    formas.invalidar();
    await abrirGaveta(s, 0);
    const { rows: [{ num }] } = await db.query("INSERT INTO pedidos (modo, status, dados, total) VALUES ('local', 'preparo', $1, 40) RETURNING num", [{ modo: 'local', itens: [], cliente: 'Hugo', pag: 'credito' }]);
    await s.pagarPedido(num, { forma: 'credito', esperado: 40 }, 'Ana');
    const v = (await db.query("SELECT detalhes FROM caixa_movimentos WHERE pedido = $1 AND origem = 'venda'", [num])).rows[0];
    assert.equal(v.detalhes.recebimento.previsto, require('../src/caixa/dinheiro').somarDias(dia(new Date(v.detalhes.hora)), 30), 'o prazo conta da data real da venda');
    assert.equal((await receber.listar()).total.bruto, 4000);
    /* Fecha o dia e cancela no dia seguinte: devolução de outro dia, da maquininha */
    await db.query("UPDATE pedidos SET status = 'concluido' WHERE num = $1", [num]);
    await fecharGaveta(s, { contado: (await mov.saldoDinheiro(db, gaveta)) / 100 }, 'Ana');
    await db.query("UPDATE pedidos SET status = 'preparo' WHERE num = $1", [num]);
    await abrirGaveta(s, (await mov.saldoDinheiro(db, gaveta)) / 100);
    await s.cancelarPedido(num, 'Dono', 'Cliente desistiu', { caixa: maq, usuario: ADMIN });
    const r = await receber.listar();
    assert.equal(r.total.bruto, 0, 'não promete o que foi devolvido');
    assert.deepEqual(r.devolvidas, { qtd: 1, bruto: 4000 });
    void pagamentosAbertos;
  });

  await t.test('a página Caixas usa o mesmo "hoje" e o resultado guardado por alguns segundos', async () => {
    const r1 = await receber.listar(db, { caixas: [maq], guardar: true });
    const r2 = await receber.listar(db, { caixas: [maq], guardar: true });
    assert.equal(r1, r2, 'o mesmo resultado (guardado)');
    receber.esquecer();
    const ponte = require('../src/caixa/ponte');
    const d = await ponte.resumoDoDia(db, { dias: ['2000-01-01'] });
    assert.equal('aReceber' in d.caixas.find((k) => k.id === maq), false, 'os dias do turno não mudam o "hoje" do A receber');
    void vaiFalhar;
  });
});
