// Etapa 5 · lote 10b: os cenários da revisão final (rev5f, junção Etapa 4 × Etapa 5), com o comportamento corrigido.
//   D1 · correção de parte da mesa: o serviço da conta é refeito como no fechamento (min(cheio, cheio × soma / total)):
//        o acréscimo não aumenta o serviço e tirar um acréscimo devolve o serviço cheio (decisão 24);
//   D2 · PUT /config com um rascunho velho não regrava o serviço da mesa nem o modo da taxa;
//   D3 · a redivisão reparte a soma das partes ativas (com as correções), com o serviço atual delas;
//   S1 · o celular do cliente não recebe o login nem o perfil de quem lançou a rodada;
//   o percentual do serviço fica gravado na comanda aberta; o "A receber" guardado é esquecido depois de um estorno.
process.env.ESTOQUE = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pagamentosAbertos, pular } = require('./ajuda-banco');
if (!pular) require('./ajuda-servir').servirAntesDeFechar(require('../src/servicos')); // 12/12: a mesa só fecha servida (ajuda-servir.js)
const catalogo = require('../public/compartilhado/js/permissoes.js');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const GERENTE = { nome: 'Gil', usuario: 'gil', perfil: 'atendente', perfilId: 90, permissoes: [...catalogo.CHAVES], teto: 10 };
const SEMDESC = { nome: 'Ana', usuario: 'ana', perfil: 'atendente', perfilId: 92, permissoes: catalogo.CHAVES.filter((k) => k !== 'pedidos.desconto'), teto: null };
const DONO = { nome: 'Dono', usuario: 'dono', perfil: 'admin', perfilId: null, permissoes: [...catalogo.CHAVES], teto: null };
const motivo = 'revisão final';

test('lote 10b: revisão final (dinheiro, configuração e privacidade)', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const { prepararFrente } = require('./ajuda-frente');
  const { restaurar } = await prepararFrente(db, loja); // antes de abrir (horário vazio: o dia não vira no meio)
  const configAntes = structuredClone(loja.obter().config);
  t.after(async () => { await loja.salvarConfigCompleta(configAntes); await restaurar(); });
  const s = require('../src/servicos');
  const formas = require('../src/formas');
  await loja.salvarConfig(loja.obter().config, { servico: { ativo: true, bp: 1000, modo: 'incluso' } });
  await abrirGaveta(s, 0);
  let mesaN = 30;
  const comanda = async (v) => {
    const mesa = ++mesaN;
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES ($1, $2, $3)', [mesa, { mesa, rodadas: [{ por: 'garcom', quem: 'Gil', perfil: 'garcom', itens: [{ id: 1, qtd: 1, preco: v, nome: 'Item' }] }], abertaPor: 'equipe', abertaEm: Date.now() }, v]);
    return mesa;
  };
  const linhas = async (numero) => (await db.query(`SELECT m.forma, m.origem, m.direcao, m.valor::int AS valor, cat.codigo AS cat, m.detalhes
    FROM caixa_movimentos m LEFT JOIN caixa_categorias cat ON cat.id = m.categoria WHERE m.comanda = $1 AND m.status = 'ativo' ORDER BY m.id`, [numero])).rows;
  const resumo = async (numero) => {
    const l = await linhas(numero);
    const soma = (f) => l.filter(f).reduce((a, x) => a + x.valor, 0);
    return {
      entrada: soma((x) => x.direcao === 'entrada'),
      serv: soma((x) => x.cat === 'taxa_servico'),
      maq: soma((x) => x.origem === 'taxa'),
      nServ: l.filter((x) => x.cat === 'taxa_servico').length,
      nMaq: l.filter((x) => x.origem === 'taxa').length,
      partesOk: l.filter((x) => x.cat === 'taxa_servico').every((x) => x.detalhes.servico.partes.reduce((a, p) => a + p.valor, 0) === x.valor),
    };
  };
  const partes = async (numero) => (await pagamentosAbertos(db)).filter((x) => x.comanda === numero && !x.desfeita).sort((a, b) => a.id - b.id);
  const cobrado = async (numero) => Number((await db.query("SELECT dados->>'servicoCobrado' AS v FROM comandas WHERE numero = $1", [numero])).rows[0].v);

  await t.test('D1 · cenário 1: acréscimo pela correção não aumenta o serviço', async () => {
    const f = await s.fecharComanda(await comanda(100), { pagamentos: [{ forma: 'pix', valor: 55 }, { forma: 'pix', valor: 55 }], pessoas: 2, esperado: 110 }, 'Dono', 'admin', DONO);
    assert.equal((await resumo(f.numero)).serv, 1000);
    const [p1] = await partes(f.numero);
    await s.corrigirMovimento(p1.id, { valor: 75 }, { motivo }, 'Dono', 'admin', DONO);
    const r = await resumo(f.numero);
    assert.deepEqual([r.entrada, r.serv, r.nServ, r.partesOk], [13000, 1000, 2, true], 'o serviço continua o cheio (R$ 10,00), não 11,82');
    assert.equal(await cobrado(f.numero), 10);
  });

  await t.test('D1 · cenário 7: fechou com acréscimo e a correção tira o acréscimo: o serviço volta ao cheio', async () => {
    const f = await s.fecharComanda(await comanda(100), { pagamentos: [{ forma: 'pix', valor: 60 }, { forma: 'pix', valor: 60 }], pessoas: 2, esperado: 110, ajuste: { cobrado: 120, motivo } }, 'Dono', 'admin', DONO);
    assert.equal((await resumo(f.numero)).serv, 1000, 'o acréscimo não aumentou o serviço no fechamento');
    const [p1] = await partes(f.numero);
    await s.corrigirMovimento(p1.id, { valor: 50 }, { motivo }, 'Dono', 'admin', DONO); // conta 110
    let r = await resumo(f.numero);
    assert.deepEqual([r.entrada, r.serv, r.partesOk], [11000, 1000, true], 'antes ficava 917 (5,00 × 50/60 + 5,00)');
    await s.corrigirMovimento(p1.id, { valor: 40 }, { motivo }, 'Dono', 'admin', DONO); // conta 100 de 110: desconto
    r = await resumo(f.numero);
    assert.deepEqual([r.entrada, r.serv], [10000, 909], 'com desconto, o serviço cai na proporção (10 × 100/110)');
    assert.equal(await cobrado(f.numero), 9.09);
  });

  let numero2;
  await t.test('D1 · cenário 2: correções seguidas com serviço e desconto (teto de 10% sobre 110)', async () => {
    const f = await s.fecharComanda(await comanda(100), { pagamentos: [{ forma: 'pix', valor: 52 }, { forma: 'pix', valor: 52 }], pessoas: 2, esperado: 110, ajuste: { cobrado: 104, motivo } }, 'Gil', 'atendente', GERENTE);
    numero2 = f.numero;
    assert.equal((await resumo(f.numero)).serv, 945);
    const [p1] = await partes(f.numero);
    for (const v of [49, 48, 47]) await s.corrigirMovimento(p1.id, { valor: v }, { motivo }, 'Gil', 'atendente', GERENTE);
    await assert.rejects(s.corrigirMovimento(p1.id, { valor: 46.99 }, { motivo }, 'Gil', 'atendente', GERENTE), (e) => e.status === 403 && /11,00 nesta conta/.test(e.message));
    const r = await resumo(f.numero);
    assert.deepEqual([r.entrada, r.serv, r.nServ, r.partesOk], [9900, 900, 2, true], 'o serviço da conta: 10 × 99/110');
  });

  await t.test('cenário 3: troca de forma com taxa e depois o valor na mesma forma (taxa da época)', async () => {
    await formas.salvarForma('credito', { nome: 'Cartão de crédito', taxaBp: 300 }, DONO);
    const [, p2] = await partes(numero2);
    await s.corrigirMovimento(p2.id, { forma: 'credito' }, { motivo }, 'Gil', 'atendente', GERENTE);
    let r = await resumo(numero2);
    assert.deepEqual([r.nMaq, r.maq, r.serv], [1, 156, 900], 'só a forma mudou: o serviço fica');
    await formas.salvarForma('credito', { nome: 'Cartão de crédito', taxaBp: 500 }, DONO);
    await s.corrigirMovimento(p2.id, { valor: 50 }, { motivo }, 'Dono', 'admin', DONO);
    r = await resumo(numero2);
    assert.deepEqual([r.nMaq, r.maq, r.nServ, r.serv, r.partesOk], [1, 150, 2, 882, true], 'taxa da época (3%) sobre 50; serviço 10 × 97/110');
  });

  await t.test('D3 · cenário 4: a redivisão reparte a soma das partes ativas, com o serviço atual', async () => {
    const antes = await resumo(numero2);
    assert.equal(antes.entrada, 9700);
    const r = await s.redividirComanda(numero2, { pessoas: 3, forma: 'pix', motivo }, 'Ana');
    assert.deepEqual(r.valores, [32.33, 32.33, 32.34]);
    const depois = await resumo(numero2);
    assert.deepEqual([depois.entrada, depois.serv, depois.nServ, depois.partesOk], [9700, 882, 3, true], 'antes dividia o cobrado no fechamento (104)');
  });

  await t.test('D3 · cenário 5: redivisão por quem não dá desconto, depois de um acréscimo do dono: o valor fica', async () => {
    const f = await s.fecharComanda(await comanda(100), { pagamentos: [{ forma: 'pix', valor: 55 }, { forma: 'pix', valor: 55 }], pessoas: 2, esperado: 110 }, 'Dono', 'admin', DONO);
    const [p1] = await partes(f.numero);
    await s.corrigirMovimento(p1.id, { valor: 95 }, { motivo }, 'Dono', 'admin', DONO); // a conta passa a 150
    await assert.rejects(s.corrigirMovimento(p1.id, { valor: 55 }, { motivo }, 'Ana', 'atendente', SEMDESC), (e) => e.status === 403);
    const r = await s.redividirComanda(f.numero, { pessoas: 2, forma: 'pix', motivo }, 'Ana');
    assert.deepEqual(r.valores, [75, 75]);
    const depois = await resumo(f.numero);
    assert.deepEqual([depois.entrada, depois.serv], [15000, 1000], 'antes voltava a 110 (um desconto de 40 sem pedidos.desconto)');
  });

  await t.test('D2 · cenário 6: PUT /config com um rascunho velho mantém o serviço e o modo da taxa', async () => {
    const velho = structuredClone(loja.obter().config); // a cópia que a tela pegou
    await loja.salvarConfig(loja.obter().config, { servico: { ativo: true, bp: 1200, modo: 'opcional' } }); // PUT /config/servico
    await require('../src/caixa/taxas').definirModo({ modo: 'relatorio' }, DONO);
    velho.marca = { ...velho.marca, slogan: 'outro slogan' };
    velho.mesa.servico.ativo = false;
    velho.caixa.taxaModo = 'lancar';
    await loja.salvarConfig(velho);
    const c = loja.obter().config;
    assert.equal(c.marca.slogan, 'outro slogan', 'o resto do rascunho grava');
    assert.deepEqual([c.mesa.servico.ativo, c.mesa.servico.bp, c.mesa.servico.modo], [true, 1200, 'opcional']);
    assert.equal(c.caixa.taxaModo, 'relatorio');
    await require('../src/caixa/taxas').definirModo({ modo: 'lancar' }, DONO);
    await loja.salvarConfig(loja.obter().config, { servico: { ativo: true, bp: 1000, modo: 'incluso' } });
  });

  await t.test('percentual gravado na comanda aberta; S1: o cliente não recebe o login nem o perfil', async () => {
    const { bebida } = await prepararFrente(db, loja);
    await s.lancarNaComanda(9, [{ id: bebida.id, qtd: 2 }], { por: 'garcom', nome: 'Cliente 9', quem: 'Leo', usuario: { usuario: 'leo', nome: 'Leo', perfil: 'garcom' } });
    const linha = async () => (await db.query('SELECT * FROM comandas WHERE mesa = 9 AND aberta')).rows[0];
    assert.equal((await linha()).dados.servicoMesa.bp, 1000, 'o percentual de quando abriu');
    await loja.salvarConfig(loja.obter().config, { servico: { ativo: true, bp: 1500, modo: 'incluso' } });
    const sv = require('../src/regras').servicoDaMesa(await linha());
    assert.equal(sv.bp, 1000, 'mudar o percentual com a mesa aberta não muda a conta dela');
    assert.equal(sv.valor, Math.round(bebida.preco * 2 * 10) / 100);
    const equipe = s.comandaDaEquipe(await linha());
    assert.equal(equipe.rodadas[0].login, 'leo');
    const cliente = s.comandaDaLinha(await linha());
    assert.equal(cliente.rodadas[0].login, undefined);
    assert.equal(cliente.rodadas[0].perfil, undefined);
    assert.equal(cliente.rodadas[0].quem, 'Leo', 'o nome do garçom continua (já aparecia)');
    await loja.salvarConfig(loja.obter().config, { servico: { ativo: true, bp: 1000, modo: 'incluso' } });
  });

  await t.test('o "A receber" guardado é esquecido depois de um estorno', async () => {
    const receber = require('../src/caixa/receber');
    await db.query("UPDATE formas_pagamento SET prazo_dias = 2 WHERE codigo = 'credito'");
    formas.invalidar();
    const v = await s.vendaRapida({ descricao: 'Refri', forma: 'credito', valor: 30 }, 'Ana');
    const total = async () => (await receber.listar(undefined, { guardar: true })).total.bruto;
    const antes = await total();
    assert.ok(antes >= 3000);
    await s.desfazerVendaRapida(v.id, { motivo: 'errado' }, 'Ana');
    assert.equal(await total(), antes - 3000, 'sem esperar os 5 s');
    await db.query("UPDATE formas_pagamento SET prazo_dias = 0 WHERE codigo = 'credito'");
    formas.invalidar();
  });
});
