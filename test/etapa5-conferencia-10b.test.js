// Etapa 5 · lote 10c: a conferência do lote 10b.
//   • a borda do serviço na correção (cenários A e F do revisor e a parte do convênio): o serviço da conta é sempre
//     min(cheio, round(cheio × soma das partes / total)); quando a diferença não cabe na parte corrigida, ele é repartido
//     entre todas as partes (as outras são relançadas; a do convênio muda só o serviço, em pagamentosConvenio);
//   • a redivisão mantém a parte do convênio e reparte só o resto;
//   • "Formas que entram aqui" (contas.salvar com formas) só do administrador (a confirmar com o dono).
process.env.ESTOQUE = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pagamentosAbertos, pular } = require('./ajuda-banco');
if (!pular) require('./ajuda-servir').servirAntesDeFechar(require('../src/servicos')); // 12/12: a mesa só fecha servida (ajuda-servir.js)
const catalogo = require('../public/compartilhado/js/permissoes.js');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const DONO = { nome: 'Dono', usuario: 'dono', perfil: 'admin', perfilId: null, permissoes: [...catalogo.CHAVES], teto: null };
const motivo = 'conferência do 10b';

test('lote 10c: borda do serviço na correção, convênio na redivisão e as formas do caixa', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const { prepararFrente } = require('./ajuda-frente');
  const { restaurar } = await prepararFrente(db, loja);
  const configAntes = structuredClone(loja.obter().config);
  t.after(async () => { await loja.salvarConfigCompleta(configAntes); await restaurar(); });
  const s = require('../src/servicos');
  await loja.salvarConfig(loja.obter().config, { servico: { ativo: true, bp: 1000, modo: 'incluso' } });
  await abrirGaveta(s, 0);
  const TEL = '11987654321';
  await s.definirConvenio(TEL, { ativo: true, cpf: '52998224725', limite: 0, diaFechamento: 10, empresa: 'Oficina', nome: 'Carlos' }, 'Dono');

  let mesaN = 60;
  /* Gil lançou 60% e Léo 40%: os pesos do serviço por garçom */
  const comanda = async (v) => {
    const mesa = ++mesaN;
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES ($1, $2, $3)', [mesa, { mesa, rodadas: [
      { por: 'garcom', quem: 'Gil', perfil: 'garcom', itens: [{ id: 1, qtd: 1, preco: v * 0.6, nome: 'Item' }] },
      { por: 'garcom', quem: 'Léo', perfil: 'garcom', itens: [{ id: 1, qtd: 1, preco: v * 0.4, nome: 'Item' }] }], abertaPor: 'equipe', abertaEm: Date.now() }, v]);
    return mesa;
  };
  const estado = async (numero) => {
    const l = (await db.query(`SELECT m.direcao, m.valor::int AS valor, cat.codigo AS cat, m.detalhes FROM caixa_movimentos m
      LEFT JOIN caixa_categorias cat ON cat.id = m.categoria WHERE m.comanda = $1 AND m.status = 'ativo' ORDER BY m.id`, [numero])).rows;
    const servL = l.filter((x) => x.cat === 'taxa_servico');
    const { rows: [cmd] } = await db.query('SELECT total, dados FROM comandas WHERE numero = $1', [numero]);
    const ps = (await pagamentosAbertos(db)).filter((x) => x.comanda === numero && !x.desfeita).sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const conv = cmd.dados.pagamentosConvenio || [];
    const cent = (v) => Math.round(Number(v || 0) * 100);
    const somaPartes = ps.reduce((a, x) => a + cent(x.valor), 0);
    const cheio = cent(cmd.dados.servico);
    const porGarcom = {};
    for (const x of servL) for (const p of x.detalhes.servico.partes) porGarcom[p.nome] = (porGarcom[p.nome] || 0) + p.valor;
    return {
      entrada: l.filter((x) => x.direcao === 'entrada').reduce((a, x) => a + x.valor, 0),
      servLinhas: servL.reduce((a, x) => a + x.valor, 0),
      nLinhas: servL.length,
      partesOk: servL.every((x) => x.detalhes.servico.partes.reduce((a, p) => a + p.valor, 0) === x.valor),
      servConv: conv.reduce((a, x) => a + cent(x.servico), 0),
      somaServPartes: ps.reduce((a, x) => a + cent(x.servico), 0),
      cobrado: cent(cmd.dados.servicoCobrado),
      formula: Math.min(cheio, Math.round((cheio * somaPartes) / cent(cmd.total))),
      conv: conv.map((x) => [Number(x.valor), Number(x.servico || 0)]),
      porGarcom,
      ps,
    };
  };
  /* O serviço da conta segue a fórmula nas linhas :serv (mais a parte do convênio), no servicoCobrado e nas partes */
  const confere = (e, rotulo) => {
    assert.ok(e.partesOk, `${rotulo}: as partes por garçom somam cada linha`);
    assert.equal(e.servLinhas + e.servConv, e.formula, `${rotulo}: linhas :serv + convênio = fórmula`);
    assert.equal(e.cobrado, e.formula, `${rotulo}: servicoCobrado = fórmula`);
    assert.equal(e.somaServPartes, e.formula, `${rotulo}: o serviço das partes = fórmula`);
    const gil = e.porGarcom.Gil || 0;
    assert.equal(gil + (e.porGarcom['Léo'] || 0), e.servLinhas, `${rotulo}: por garçom soma as linhas`);
    assert.ok(Math.abs(gil - Math.round(e.servLinhas * 0.6)) <= e.nLinhas, `${rotulo}: Gil fica com 60% (${gil} de ${e.servLinhas})`);
  };
  const fechar = async (v, pags, extra = {}) => s.fecharComanda(await comanda(v), { pagamentos: pags, pessoas: pags.length, esperado: v * 1.1, ...extra }, 'Dono', 'admin', DONO);
  const corr = (id, novo) => s.corrigirMovimento(id, novo, { motivo }, 'Dono', 'admin', DONO);

  await t.test('A · a parte corrigida para quase nada e o corte em 0: o serviço segue a fórmula', async () => {
    const f = await fechar(100, [{ forma: 'pix', valor: 55 }, { forma: 'pix', valor: 55 }]);
    let e = await estado(f.numero);
    const [p1, p2] = e.ps;
    await corr(p2.id, { valor: 255 });
    e = await estado(f.numero); confere(e, 'A1'); assert.equal(e.servLinhas, 1000);
    await corr(p1.id, { valor: 1 }); // a diferença (5,00) não cabe em R$ 1,00: reparte entre as duas
    e = await estado(f.numero); confere(e, 'A2'); assert.equal(e.servLinhas, 1000, 'antes ficava em 6,00');
    assert.deepEqual(e.ps.map((x) => Number(x.servico || 0)).sort((a, b) => a - b), [0.04, 9.96]);
    await corr(p2.id, { valor: 55 });
    e = await estado(f.numero); confere(e, 'A3'); assert.equal(e.servLinhas, 509);
    await corr(p2.id, { valor: 1 });
    e = await estado(f.numero); confere(e, 'A4'); assert.equal(e.servLinhas, 18);
    const r = await s.redividirComanda(f.numero, { pessoas: 3, forma: 'pix', motivo }, 'Dono');
    assert.deepEqual(r.valores, [0.66, 0.66, 0.68]);
    e = await estado(f.numero); confere(e, 'A5'); assert.deepEqual([e.entrada, e.servLinhas, e.nLinhas], [200, 18, 3]);
  });

  await t.test('F · fechou com acréscimo e depois só descontos (60 + 60, depois 1 e 1)', async () => {
    const f = await fechar(100, [{ forma: 'pix', valor: 60 }, { forma: 'pix', valor: 60 }], { ajuste: { cobrado: 120, motivo } });
    let e = await estado(f.numero);
    confere(e, 'F0'); assert.equal(e.servLinhas, 1000);
    const [p1, p2] = e.ps;
    await corr(p1.id, { valor: 1 });
    e = await estado(f.numero); confere(e, 'F1'); assert.equal(e.servLinhas, 555);
    await corr(p2.id, { valor: 1 }); // a diferença ficaria negativa: reparte
    e = await estado(f.numero); confere(e, 'F2'); assert.equal(e.servLinhas, 18, 'antes ficava em 1,00');
    assert.deepEqual(e.ps.map((x) => Number(x.servico || 0)), [0.09, 0.09]);
  });

  await t.test('borda com a parte do convênio: muda só o serviço dela, não o valor', async () => {
    const f = await fechar(100, [{ forma: 'convenio', valor: 40, telefone: TEL }, { forma: 'pix', valor: 40 }, { forma: 'pix', valor: 40 }], { ajuste: { cobrado: 120, motivo } });
    let e = await estado(f.numero);
    confere(e, 'C0');
    const pix = e.ps.filter((x) => x.forma === 'pix');
    await corr(pix[0].id, { valor: 1 });
    e = await estado(f.numero); confere(e, 'C1');
    await corr(pix[1].id, { valor: 1 }); // o convênio ficou com serviço demais para a conta: reparte entre as três
    e = await estado(f.numero); confere(e, 'C2');
    assert.equal(e.formula, 382);
    assert.deepEqual(e.conv.map(([v]) => v), [40], 'o valor do convênio não muda');
    assert.equal(e.servConv, 364);
    assert.equal(e.servLinhas, 18);
    const { rows: [deve] } = await db.query("SELECT dados->'pagamentosConvenio'->0->>'valor' AS v FROM comandas WHERE numero = $1", [f.numero]);
    assert.equal(Number(deve.v), 40);
  });

  await t.test('redivisão: a parte do convênio fica; só o resto é repartido', async () => {
    const f = await fechar(100, [{ forma: 'convenio', valor: 55, telefone: TEL }, { forma: 'pix', valor: 55 }]);
    const antes = await estado(f.numero);
    const r = await s.redividirComanda(f.numero, { pessoas: 3, forma: 'pix', motivo }, 'Dono');
    assert.deepEqual(r.valores, [27.5, 27.5], 'os 55 que não são do convênio, entre duas pessoas');
    const e = await estado(f.numero);
    assert.deepEqual(e.conv, antes.conv, 'o convênio com o mesmo valor e o mesmo serviço');
    assert.deepEqual(e.ps.filter((x) => x.forma !== 'convenio').map((x) => [Number(x.valor), Number(x.servico)]), [[27.5, 2.5], [27.5, 2.5]]);
    assert.equal(e.entrada, 5500);
    confere(e, 'R');
    const so = await fechar(100, [{ forma: 'convenio', valor: 110, telefone: TEL }]);
    await assert.rejects(s.redividirComanda(so.numero, { pessoas: 2, forma: 'pix', motivo }, 'Dono'), (err) => err.status === 400 && /só no convênio/.test(err.message));
  });

  await t.test('"Formas que entram aqui": só o administrador (a confirmar com o dono)', async () => {
    const contas = require('../src/caixa/contas');
    const formas = require('../src/formas');
    const CONFIG = { nome: 'Cid', usuario: 'cid', perfil: 'atendente', perfilId: 77, permissoes: ['tela.configuracoes', 'caixa.todos'] };
    const { rows: [maq] } = await db.query("SELECT * FROM caixa_contas WHERE papel = 'maquininha'");
    const credito = async () => (await formas.porCodigo('credito')).caixas;
    const antes = await credito();
    await assert.rejects(contas.salvar(maq.id, { nome: maq.nome, tipo: maq.tipo, formas: [] }, 'Cid', CONFIG), (e) => e.status === 403 && /Só o administrador/.test(e.message));
    await contas.salvar(maq.id, { nome: 'Maquininha nova', tipo: maq.tipo, recebe: [] }, 'Cid', CONFIG); // o recebe da tela antiga: ignorado
    formas.invalidar();
    assert.deepEqual(await credito(), antes, 'a maquininha continua no crédito');
    const novo = await contas.salvar(null, { nome: 'Caixa do Cid', tipo: 'dinheiro_fisico', controlaSessao: false }, 'Cid', CONFIG);
    formas.invalidar();
    assert.deepEqual(novo.recebe, [], 'caixa novo de quem não é administrador começa sem receber nada');
    assert.ok(!(await formas.porCodigo('dinheiro')).caixas.includes(novo.id));
    /* O administrador escolhe */
    await contas.salvar(novo.id, { nome: 'Caixa do Cid', tipo: 'dinheiro_fisico', formas: ['dinheiro'] }, 'Dono', DONO);
    formas.invalidar();
    assert.ok((await formas.porCodigo('dinheiro')).caixas.includes(novo.id));
  });
});
