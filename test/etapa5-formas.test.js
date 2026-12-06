// Etapa 5 · lote 1 · cadastro das formas de pagamento (base, sem mudança visível).
//   • a carga única ("formas_b1") reproduz o JSON do cardápio (nome, ícone, texto, ativa e ordem) e o "recebe" dos caixas;
//   • vale ("Vale-refeição") e app ("Pago no app") entram desligadas; o convênio entra; taxa 0, prazo 0, padrão nulo;
//   • rodar de novo (ou duas ao mesmo tempo) não faz nada;
//   • o espelho cardapio.formasPagamento é regravado com versao + 1 e fica igual ao JSON de antes;
//   • PUT /cardapio (loja.salvarCardapio) não muda as formas;
//   • o "recebe" do caixa e as formas andam juntos: criar, editar, desativar, reativar e excluir caixa.
// A publicação neutra (os mesmos lançamentos e totais) está em etapa5-publicacao-neutra.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, ADMIN, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const TODOS_OS_CANAIS = ['online', 'balcao', 'entrega', 'mesa'];

/** Volta o banco para "antes da Etapa 5": sem formas, sem o marco, com este JSON de formas no cardápio */
async function antesDaEtapa5(db, formasDoJson) {
  const formas = require('../src/formas');
  await db.query('DELETE FROM formas_pagamento');
  await db.query("DELETE FROM caixa_marcos WHERE nome = 'formas_b1'");
  await db.query("UPDATE loja SET cardapio = jsonb_set(cardapio, '{formasPagamento}', $1::jsonb) WHERE id = 1", [JSON.stringify(formasDoJson)]);
  await require('../src/loja').carregar();
  formas.invalidar();
}

/** Os testes dividem o banco: cada um começa (e o primeiro termina) com as formas do JSON padrão */
async function comOPadrao(db) {
  await antesDaEtapa5(db, require('../src/padrao/cardapio.json').formasPagamento);
  await require('../src/formas').preparar();
}

const recebeDe = async (db) => Object.fromEntries((await db.query('SELECT nome, recebe FROM caixa_contas ORDER BY id')).rows.map((k) => [k.nome, k.recebe]));
const versao = async (db) => (await db.query('SELECT versao FROM loja WHERE id = 1')).rows[0].versao;
const linhas = async (db) => (await db.query('SELECT codigo, nome, tipo, grupo, ativa, canais, caixas, caixa_padrao, taxa_bp, taxa_fixa, prazo_dias, prazo_tipo, ordem FROM formas_pagamento ORDER BY ordem, id')).rows;

test('formas de pagamento · carga única igual ao JSON e ao recebe', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  const formas = require('../src/formas');
  await loja.carregar();
  const id = async (papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;
  t.after(() => comOPadrao(db));

  await t.test('zerar() já roda a carga: o marco existe e as 7 formas estão lá', async () => {
    assert.equal((await db.query("SELECT count(*)::int AS n FROM caixa_marcos WHERE nome = 'formas_b1'")).rows[0].n, 1);
    assert.deepEqual((await formas.lista()).map((f) => f.codigo).sort(), ['app', 'convenio', 'credito', 'debito', 'dinheiro', 'pix', 'vale']);
  });

  /* O JSON do cardápio como o dono deixou: crédito desligado, Pix renomeado e fora da ordem padrão */
  const doJson = [
    { id: 'dinheiro', nome: 'Dinheiro', icone: 'dinheiro', sub: 'Informe se precisa de troco', ativa: true },
    { id: 'credito', nome: 'Cartão de crédito', icone: 'cartao', sub: 'Maquininha na entrega', ativa: false },
    { id: 'pix', nome: 'Pix da loja', icone: 'pix', sub: 'QR Code na hora da entrega', ativa: true },
    { id: 'debito', nome: 'Cartão de débito', icone: 'cartao', sub: 'Maquininha na entrega', ativa: true },
  ];
  /* Os caixas como estavam: um desativado que recebia cartão (não entra) e um com o recebe fora da ordem da tela */
  await db.query(`INSERT INTO caixa_contas (nome, tipo, controla_sessao, atendente, recebe, ordem, ativo) VALUES
    ('Maquininha velha', 'carteira_digital', false, false, '{cartao}', 9, false),
    ('Caixa do salão', 'dinheiro_fisico', false, false, '{pix,dinheiro}', 8, true)`);
  await antesDaEtapa5(db, doJson);
  const recebeAntes = await recebeDe(db);
  const versaoAntes = await versao(db);
  const r = await formas.preparar();

  await t.test('a carga rodou uma vez e regravou o espelho com versao + 1', async () => {
    assert.equal(r.formas, 7);
    assert.equal(r.recebeMudou, 0, 'nenhum recebe mudou');
    assert.equal(await versao(db), versaoAntes + 1);
    assert.equal(r.versao, versaoAntes + 1);
  });

  await t.test('o espelho cardapio.formasPagamento é exatamente o JSON de antes (no banco e na memória)', async () => {
    const { rows: [l] } = await db.query("SELECT cardapio->'formasPagamento' AS f FROM loja WHERE id = 1");
    assert.deepEqual(l.f, doJson);
    assert.deepEqual(loja.obter().cardapio.formasPagamento, doJson);
    assert.equal(loja.obter().versao, versaoAntes + 1, 'a memória acompanha a versao (as telas buscam o cardápio de novo)');
  });

  await t.test('o cadastro: ordem, nome, ícone, texto e ativa do JSON; vale e app desligadas; convênio; taxa e prazo zerados', async () => {
    const gaveta = await id('gaveta');
    const banco = await id('banco');
    const maq = await id('maquininha');
    const { rows: [salao] } = await db.query("SELECT id FROM caixa_contas WHERE nome = 'Caixa do salão'");
    const neutra = { caixa_padrao: null, taxa_bp: 0, taxa_fixa: 0, prazo_dias: 0, prazo_tipo: 'corridos' };
    const tem = (ids) => [...ids].sort((a, b) => a - b);
    const l = (await linhas(db)).map((f) => ({ ...f, taxa_fixa: Number(f.taxa_fixa), caixas: tem(f.caixas) }));
    assert.deepEqual(l, [
      { codigo: 'dinheiro', nome: 'Dinheiro', tipo: 'dinheiro', grupo: 'dinheiro', ativa: true, canais: TODOS_OS_CANAIS, caixas: tem([gaveta, salao.id]), ordem: 1, ...neutra },
      { codigo: 'credito', nome: 'Cartão de crédito', tipo: 'credito', grupo: 'cartao', ativa: false, canais: TODOS_OS_CANAIS, caixas: [maq], ordem: 2, ...neutra },
      { codigo: 'pix', nome: 'Pix da loja', tipo: 'pix', grupo: 'pix', ativa: true, canais: TODOS_OS_CANAIS, caixas: tem([banco, salao.id]), ordem: 3, ...neutra },
      { codigo: 'debito', nome: 'Cartão de débito', tipo: 'debito', grupo: 'cartao', ativa: true, canais: TODOS_OS_CANAIS, caixas: [maq], ordem: 4, ...neutra },
      { codigo: 'vale', nome: 'Vale-refeição', tipo: 'vale_refeicao', grupo: 'outros', ativa: false, canais: TODOS_OS_CANAIS, caixas: [], ordem: 5, ...neutra },
      { codigo: 'app', nome: 'Pago no app', tipo: 'app', grupo: 'outros', ativa: false, canais: ['balcao', 'entrega'], caixas: [], ordem: 6, ...neutra },
      { codigo: 'convenio', nome: 'Convênio', tipo: 'convenio', grupo: 'convenio', ativa: true, canais: TODOS_OS_CANAIS, caixas: [], ordem: 7, ...neutra },
    ]);
    const f = await formas.porCodigo('pix');
    assert.equal(f.icone, 'pix');
    assert.equal(f.descricao, 'QR Code na hora da entrega');
  });

  await t.test('o recebe de todos os caixas continua igual (inclusive a ordem e o caixa desativado)', async () => {
    assert.deepEqual(await recebeDe(db), recebeAntes);
    assert.equal(await formas.recalcularRecebe(db), 0, 'o espelho do recebe já está em dia');
  });

  await t.test('rodar de novo não faz nada (nem muda a versao)', async () => {
    const v = await versao(db);
    assert.equal(await formas.preparar(), null);
    assert.equal(await formas.cargaB1(), null);
    assert.equal(await versao(db), v);
    assert.equal((await linhas(db)).length, 7);
    assert.deepEqual(await recebeDe(db), recebeAntes);
  });

  await t.test('o schema.sql roda a cada início sem mexer no cadastro', async () => {
    const antes = await linhas(db);
    await db.query(require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'schema.sql'), 'utf8'));
    assert.deepEqual(await linhas(db), antes);
  });

  await t.test('duas cargas ao mesmo tempo: só uma grava', async () => {
    await antesDaEtapa5(db, doJson);
    const v = await versao(db);
    const [a, b] = await Promise.all([formas.cargaB1(), formas.cargaB1()]);
    assert.equal([a, b].filter(Boolean).length, 1);
    assert.equal((await linhas(db)).length, 7);
    assert.equal(await versao(db), v + 1);
  });

  await t.test('loja sem as formas antigas no JSON: a que faltar entra desligada, com o texto padrão', async () => {
    await antesDaEtapa5(db, doJson.filter((f) => f.id !== 'debito'));
    await formas.preparar();
    const debito = await formas.porCodigo('debito');
    assert.equal(debito.ativa, false);
    assert.equal(debito.nome, 'Cartão de débito');
    /* o débito desligado continua no espelho (as telas antigas sempre mostraram as 4) */
    assert.deepEqual(loja.obter().cardapio.formasPagamento.map((x) => [x.id, x.ativa]), [['dinheiro', true], ['credito', false], ['pix', true], ['debito', false]]);
  });

  await t.test('espelho mexido por fora (ex.: a versão anterior): o próximo início regrava, com versao + 1', async () => {
    await db.query("UPDATE loja SET cardapio = jsonb_set(cardapio, '{formasPagamento,0,nome}', '\"Grana\"') WHERE id = 1");
    const v = await versao(db);
    assert.equal(await formas.preparar(), null, 'a carga não roda de novo');
    assert.equal(await versao(db), v + 1);
    assert.equal(loja.obter().cardapio.formasPagamento[0].nome, 'Dinheiro');
  });

  await t.test('uma forma só de dinheiro e um convênio só (o banco recusa outro)', async () => {
    await assert.rejects(db.query("INSERT INTO formas_pagamento (codigo, nome, tipo) VALUES ('f99', 'Dinheiro 2', 'dinheiro')"), /formas_pagamento_um_dinheiro/);
    await assert.rejects(db.query("INSERT INTO formas_pagamento (codigo, nome, tipo) VALUES ('f98', 'Convênio 2', 'convenio')"), /formas_pagamento_um_convenio/);
    await assert.rejects(db.query("UPDATE formas_pagamento SET caixa_padrao = (SELECT max(id) FROM caixa_contas) WHERE codigo = 'vale'"), /formas_pagamento_padrao_na_lista/);
  });
});

test('formas de pagamento · consultas do cadastro (cópia em memória)', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  await comOPadrao(db);
  const formas = require('../src/formas');
  const id = async (papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;

  await t.test('tipo, grupo e porCodigo (código que não existe: null)', async () => {
    assert.equal(await formas.tipo('vale'), 'vale_refeicao');
    assert.equal(await formas.grupo('credito'), 'cartao');
    assert.equal(await formas.grupo('vale'), 'outros');
    assert.equal(await formas.grupo('convenio'), 'convenio');
    assert.equal(await formas.porCodigo('cheque'), null);
    assert.equal(await formas.tipo('cheque'), null);
  });

  await t.test('doCanal: só as ligadas do canal; "Pago no app" só no pagamento antecipado', async () => {
    const codigos = async (canal, o) => (await formas.doCanal(canal, o)).map((f) => f.codigo);
    assert.deepEqual(await codigos('motoboy'), ['dinheiro', 'pix', 'credito', 'debito', 'convenio']);
    await db.query("UPDATE formas_pagamento SET ativa = true WHERE codigo = 'app'");
    formas.invalidar();
    assert.deepEqual(await codigos('entrega'), ['dinheiro', 'pix', 'credito', 'debito', 'convenio']);
    assert.deepEqual(await codigos('entrega', { antecipado: true }), ['dinheiro', 'pix', 'credito', 'debito', 'app', 'convenio']);
    assert.ok(!(await codigos('garcom', { antecipado: true })).includes('app'), 'app não é da mesa');
    await assert.rejects(formas.doCanal('fax'), /Canal de pagamento desconhecido/);
    await db.query("UPDATE formas_pagamento SET ativa = false WHERE codigo = 'app'");
    formas.invalidar();
  });

  await t.test('aceitaCaixa e o caixa que já vem marcado (padrão aberto › da pessoa › sem dono › primeiro)', async () => {
    const maq = await id('maquininha');
    const gaveta = await id('gaveta');
    assert.equal(await formas.aceitaCaixa('credito', maq), true);
    assert.equal(await formas.aceitaCaixa('credito', gaveta), false);
    /* Mais duas maquininhas: uma da Ana e uma de todos */
    const contas = require('../src/caixa/contas');
    const daAna = await contas.salvar(null, { nome: 'Maquininha da Ana', tipo: 'carteira_digital', recebe: ['cartao'], usuarios: ['Ana'] }, 'Dono');
    const geral = await contas.salvar(null, { nome: 'Maquininha geral', tipo: 'carteira_digital', recebe: ['cartao'] }, 'Dono');
    await db.query("UPDATE caixa_contas SET usuarios = '{Gil}' WHERE id = $1", [maq]);
    const abertos = [{ id: maq, usuarios: ['Gil'] }, { id: daAna.id, usuarios: ['Ana'] }, { id: geral.id, usuarios: [] }, { id: gaveta, usuarios: [] }];
    const marcado = async (pessoa) => (await formas.padraoDe('credito', abertos, pessoa))?.id;
    assert.equal(await marcado('ana'), daAna.id, 'o caixa da pessoa');
    assert.equal(await marcado('Bia'), geral.id, 'sem dono');
    assert.equal(await marcado('Gil'), maq);
    assert.deepEqual((await formas.opcoesDe('credito', abertos, 'Bia')).map((k) => k.id), [geral.id, maq, daAna.id], 'a gaveta não recebe cartão');
    await db.query("UPDATE formas_pagamento SET caixa_padrao = $1 WHERE codigo = 'credito'", [maq]);
    formas.invalidar();
    assert.equal(await marcado('Ana'), maq, 'o padrão da forma, se estiver aberto');
    assert.equal(await formas.padraoDe('credito', abertos.filter((k) => k.id !== maq), 'Ana').then((k) => k.id), daAna.id, 'padrão fechado: a regra de antes');
    assert.equal(await formas.padraoDe('vale', abertos, 'Ana'), null, 'nenhum caixa recebe vale');
  });

  await t.test('a cópia em memória não muda por fora; invalidar() lê de novo', async () => {
    const lista = await formas.lista();
    lista[0].nome = 'mexido';
    lista[0].caixas.push(999);
    assert.equal((await formas.porCodigo('dinheiro')).nome, 'Dinheiro');
    assert.ok(!(await formas.porCodigo('dinheiro')).caixas.includes(999));
    await db.query("UPDATE formas_pagamento SET nome = 'Espécie' WHERE codigo = 'dinheiro'");
    assert.equal((await formas.porCodigo('dinheiro')).nome, 'Dinheiro', 'ainda a cópia');
    formas.invalidar();
    assert.equal((await formas.porCodigo('dinheiro')).nome, 'Espécie');
    await db.query("UPDATE formas_pagamento SET nome = 'Dinheiro' WHERE codigo = 'dinheiro'");
    formas.invalidar();
  });
});

test('formas de pagamento · PUT /cardapio não muda as formas', { skip: pular }, async () => {
  const db = await zerar();
  const loja = require('../src/loja');
  const formas = require('../src/formas');
  await loja.carregar();
  await comOPadrao(db);
  const antes = structuredClone(loja.obter().cardapio.formasPagamento);
  const cadastro = await linhas(db);
  /* A tela antiga manda o cardápio inteiro com as formas mexidas (desligar, renomear, inventar uma) */
  const recebido = structuredClone(loja.obter().cardapio);
  recebido.formasPagamento = [
    ...recebido.formasPagamento.map((f) => ({ ...f, ativa: false, nome: `${f.nome} (mexido)` })),
    { id: 'cheque', nome: 'Cheque', icone: 'conta', sub: '', ativa: true },
  ];
  recebido.lanchonete.horario = 'Todo dia';
  await loja.salvarCardapio(recebido);
  assert.equal(loja.obter().cardapio.lanchonete.horario, 'Todo dia', 'o resto do cardápio foi salvo');
  assert.deepEqual(loja.obter().cardapio.formasPagamento, antes, 'as formas do cardápio continuam o espelho do cadastro');
  const { rows: [l] } = await db.query("SELECT cardapio->'formasPagamento' AS f FROM loja WHERE id = 1");
  assert.deepEqual(l.f, antes);
  assert.deepEqual(await linhas(db), cadastro, 'o cadastro não mudou');
  formas.invalidar();
  assert.equal(await formas.porCodigo('cheque'), null);
});

test('formas de pagamento · o recebe do caixa e as formas andam juntos', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  await comOPadrao(db);
  const formas = require('../src/formas');
  const contas = require('../src/caixa/contas');
  const mov = require('../src/caixa/movimentos');
  const categorias = require('../src/caixa/categorias');
  /** Os códigos das formas em que o caixa entra */
  const formasDo = async (caixa) => (await formas.lista()).filter((f) => f.caixas.includes(caixa)).map((f) => f.codigo);
  const recebe = async (caixa) => (await db.query('SELECT recebe FROM caixa_contas WHERE id = $1', [caixa])).rows[0].recebe;
  const emDia = async () => assert.equal(await formas.recalcularRecebe(db), 0, 'o espelho do recebe continua em dia');
  let k;

  await t.test('caixa novo: entra nas formas dos grupos que ele recebe', async () => {
    k = await contas.salvar(null, { nome: 'Maquininha Stone', tipo: 'carteira_digital', recebe: ['cartao', 'pix'] }, 'Dono');
    assert.deepEqual(await formasDo(k.id), ['pix', 'credito', 'debito']);
    const semNada = await contas.salvar(null, { nome: 'Gaveta reserva', tipo: 'outro' }, 'Dono');
    assert.deepEqual(await formasDo(semNada.id), [], 'o tipo "outro" começa sem receber nada');
    await emDia();
  });

  await t.test('editar o recebe: sai das formas do grupo tirado e entra nas do grupo novo', async () => {
    await contas.salvar(k.id, { nome: k.nome, tipo: k.tipo, recebe: ['pix', 'dinheiro'] }, 'Dono');
    assert.deepEqual(await formasDo(k.id), ['dinheiro', 'pix']);
    assert.deepEqual(await recebe(k.id), ['pix', 'dinheiro'], 'o recebe gravado é o da tela');
    await emDia();
  });

  await t.test('editar sem mexer no recebe não mexe nas formas (a lista fina de cada forma fica como está)', async () => {
    /* Ex.: o dono tirou este caixa só do Pix (lote 7). Salvar o nome do caixa não pode pô-lo de volta. */
    await db.query("UPDATE formas_pagamento SET caixas = array_remove(caixas, $1) WHERE codigo = 'pix'", [k.id]);
    formas.invalidar();
    await contas.salvar(k.id, { nome: 'Maquininha Stone 2', tipo: k.tipo }, 'Dono');
    assert.deepEqual(await formasDo(k.id), ['dinheiro']);
    await db.query("UPDATE formas_pagamento SET caixas = caixas || $1::int WHERE codigo = 'pix'", [k.id]);
    formas.invalidar();
    k = { ...k, nome: 'Maquininha Stone 2' };
  });

  await t.test('tirar o grupo de um caixa que era o padrão da forma: a forma volta a "Caixa de quem recebe"', async () => {
    await db.query("UPDATE formas_pagamento SET caixa_padrao = $1 WHERE codigo = 'pix'", [k.id]);
    formas.invalidar();
    await contas.salvar(k.id, { nome: k.nome, tipo: k.tipo, recebe: ['dinheiro'] }, 'Dono');
    const pix = await formas.porCodigo('pix');
    assert.equal(pix.caixaPadrao, null);
    assert.ok(!pix.caixas.includes(k.id));
    await emDia();
  });

  await t.test('desativar: sai de todas as listas; o recebe fica guardado; reativar põe de volta', async () => {
    await db.query("UPDATE formas_pagamento SET caixa_padrao = $1 WHERE codigo = 'dinheiro'", [k.id]);
    formas.invalidar();
    await contas.salvar(k.id, { nome: k.nome, tipo: k.tipo, ativo: false }, 'Dono');
    assert.deepEqual(await formasDo(k.id), []);
    assert.equal((await formas.porCodigo('dinheiro')).caixaPadrao, null);
    assert.deepEqual(await recebe(k.id), ['dinheiro'], 'o desativado guarda o que recebia');
    await emDia();
    /* A tela de ativar manda só nome, tipo e ativo */
    await contas.salvar(k.id, { nome: k.nome, tipo: k.tipo, ativo: true }, 'Dono');
    assert.deepEqual(await formasDo(k.id), ['dinheiro']);
    await emDia();
  });

  await t.test('excluir caixa com histórico (vira desativado): sai das listas', async () => {
    const cat = (await categorias.listar()).find((x) => x.direcao === 'entrada' && !x.travada);
    const saida = (await categorias.listar()).find((x) => x.direcao === 'saida' && !x.travada);
    await mov.lancarManual({ caixa: k.id, direcao: 'entrada', valor: 1000, categoria: cat.id, descricao: 'Teste' }, ADMIN);
    await mov.lancarManual({ caixa: k.id, direcao: 'saida', valor: 1000, categoria: saida.id, descricao: 'Teste' }, ADMIN);
    const r = await contas.excluir(k.id, 'Dono');
    assert.equal(r.desativado, true);
    assert.deepEqual(await formasDo(k.id), []);
    await emDia();
  });

  await t.test('excluir caixa sem histórico (apaga): sai das listas e deixa de ser o padrão', async () => {
    const novo = await contas.salvar(null, { nome: 'Pix do sócio', tipo: 'conta_bancaria' }, 'Dono');
    assert.deepEqual(await formasDo(novo.id), ['pix']);
    await db.query("UPDATE formas_pagamento SET caixa_padrao = $1 WHERE codigo = 'pix'", [novo.id]);
    formas.invalidar();
    const r = await contas.excluir(novo.id, 'Dono');
    assert.equal(r.apagado, true);
    const pix = await formas.porCodigo('pix');
    assert.ok(!pix.caixas.includes(novo.id));
    assert.equal(pix.caixaPadrao, null);
  });

  await t.test('erro no meio de salvar o caixa: nada muda nas formas (mesma transação)', async () => {
    const antes = await formas.lista();
    const gaveta = (await db.query("SELECT id, nome, tipo FROM caixa_contas WHERE papel = 'gaveta'")).rows[0];
    /* desativar o último caixa que abre e fecha é recusado depois de montar o novo cadastro */
    await assert.rejects(contas.salvar(gaveta.id, { nome: gaveta.nome, tipo: gaveta.tipo, ativo: false }, 'Dono'), (err) => err.status === 409);
    assert.deepEqual(await formas.lista(), antes);
    /* nome repetido (23505 no UPDATE): idem */
    await assert.rejects(contas.salvar(gaveta.id, { nome: 'Cofre', tipo: gaveta.tipo, recebe: ['pix'] }, 'Dono'), (err) => err.status === 409);
    assert.deepEqual(await formas.lista(), antes);
  });
});

/* ---------- Lote 5b (revisão independente) ---------- */

test('formas de pagamento · lote 5b: duas edições cruzadas de caixas ao mesmo tempo não dão deadlock', { skip: pular }, async () => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const formas = require('../src/formas');
  const novo = async (nome, recebe, ordem) => (await db.query(
    "INSERT INTO caixa_contas (nome, tipo, controla_sessao, atendente, recebe, ordem) VALUES ($1, 'conta_bancaria', false, false, $2, $3) RETURNING id", [nome, recebe, ordem])).rows[0].id;
  const a = await novo('Cruzado A', ['pix'], 20);
  const b = await novo('Cruzado B', ['cartao'], 21);
  await formas.sincronizarCaixa(db, a, null, { ativo: true, recebe: ['pix'] });
  await formas.sincronizarCaixa(db, b, null, { ativo: true, recebe: ['cartao'] });
  /* A troca Pix por cartão e B troca cartão por Pix, em duas transações abertas ao mesmo tempo.
     Antes (sem travar as formas numa ordem fixa), cada uma travava as linhas do seu grupo e esperava as da outra. */
  const c1 = await db.pool.connect();
  const c2 = await db.pool.connect();
  try {
    for (const c of [c1, c2]) {
      await c.query('BEGIN');
      await c.query("SET LOCAL deadlock_timeout = '100ms'");
      await c.query("SET LOCAL lock_timeout = '10s'"); // se travar de outro jeito, o teste falha em vez de ficar parado
    }
    await formas.sincronizarCaixa(c1, a, { ativo: true, recebe: ['pix'] }, { ativo: true, recebe: [] }); // A: sai do Pix
    const saiB = formas.sincronizarCaixa(c2, b, { ativo: true, recebe: ['cartao'] }, { ativo: true, recebe: [] }); // B: sai do cartão
    const segundo = saiB
      .then(() => formas.sincronizarCaixa(c2, b, { ativo: true, recebe: [] }, { ativo: true, recebe: ['pix'] })) // B: entra no Pix
      .then(() => c2.query('COMMIT'));
    /* Dá tempo de B travar o que conseguir antes de A continuar (sem a trava fixa, B trava o cartão e A fica preso nele) */
    await Promise.race([saiB, new Promise((ok) => setTimeout(ok, 300))]);
    const primeiro = formas.sincronizarCaixa(c1, a, { ativo: true, recebe: [] }, { ativo: true, recebe: ['cartao'] }) // A: entra no cartão
      .then(() => c1.query('COMMIT'));
    const r = await Promise.allSettled([primeiro, segundo]);
    assert.deepEqual(r.map((x) => x.status), ['fulfilled', 'fulfilled'], r.map((x) => x.reason?.code || x.reason?.message).filter(Boolean).join(', '));
  } finally {
    for (const c of [c1, c2]) { await c.query('ROLLBACK').catch(() => {}); c.release(); }
  }
  formas.invalidar();
  const caixasDe = async (codigo) => (await formas.porCodigo(codigo)).caixas;
  assert.ok((await caixasDe('credito')).includes(a) && (await caixasDe('debito')).includes(a) && !(await caixasDe('pix')).includes(a), 'A só no cartão');
  assert.ok((await caixasDe('pix')).includes(b) && !(await caixasDe('credito')).includes(b) && !(await caixasDe('debito')).includes(b), 'B só no Pix');
});

test('formas de pagamento · lote 5b: caixa mudado sem acertar as formas (versão anterior): o próximo início acerta pelo recebe', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const formas = require('../src/formas');
  const idDo = async (papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;
  const maq = await idDo('maquininha');
  const banco = await idDo('banco');
  const gaveta = await idDo('gaveta');
  const avisos = [];
  const warn = console.warn;
  console.warn = (...a) => avisos.push(a.join(' '));
  t.after(() => { console.warn = warn; });

  await t.test('em dia: o início não mexe em nada nem avisa', async () => {
    const antes = await linhas(db);
    assert.equal(await formas.preparar(), null);
    assert.deepEqual(await linhas(db), antes);
    assert.deepEqual(avisos, []);
  });

  await t.test('a versão anterior mexe nos caixas direto: as formas voltam a seguir o recebe, com aviso', async () => {
    await db.query("UPDATE formas_pagamento SET caixa_padrao = $1 WHERE codigo = 'pix'", [banco]); // o banco era o padrão do Pix
    await db.query("UPDATE caixa_contas SET recebe = '{cartao,pix}' WHERE id = $1", [maq]); // a maquininha passa a receber Pix
    await db.query('UPDATE caixa_contas SET ativo = false WHERE id = $1', [banco]); // o banco é desativado
    await db.query("UPDATE caixa_contas SET recebe = '{}' WHERE id = $1", [gaveta]); // a gaveta deixa de receber dinheiro
    const fora = await linhas(db).then((ls) => ls.filter((f) => ['vale', 'app', 'convenio'].includes(f.codigo)));
    const v = await versao(db);
    assert.equal(await formas.preparar(), null, 'a carga não roda de novo');
    formas.invalidar();
    const pix = await formas.porCodigo('pix');
    assert.ok(pix.caixas.includes(maq), 'a maquininha entrou no Pix');
    assert.ok(!pix.caixas.includes(banco), 'o banco desativado saiu do Pix');
    assert.equal(pix.caixaPadrao, null, 'o padrão que saiu da lista volta a "Caixa de quem recebe"');
    assert.ok(!(await formas.porCodigo('dinheiro')).caixas.includes(gaveta), 'a gaveta saiu do dinheiro');
    assert.ok((await formas.porCodigo('credito')).caixas.includes(maq), 'o cartão continua');
    assert.deepEqual(await linhas(db).then((ls) => ls.filter((f) => ['vale', 'app', 'convenio'].includes(f.codigo))), fora, 'vale, app e convênio não mudam');
    assert.equal(await formas.recalcularRecebe(db), 0, 'o recebe e as formas estão em dia');
    assert.equal(await versao(db), v, 'o espelho do cardápio não muda (as formas ligadas são as mesmas)');
    assert.equal(avisos.length, 1);
    assert.match(avisos[0], /acertadas pelo "recebe" dos caixas: dinheiro, pix/);
  });

  await t.test('rodar de novo não muda nada e não avisa', async () => {
    const antes = await linhas(db);
    await formas.preparar();
    assert.deepEqual(await linhas(db), antes);
    assert.equal(avisos.length, 1);
  });
});
