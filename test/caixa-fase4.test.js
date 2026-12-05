// Fase 4 do caixa novo: Movimentações completas (seção 8 do plano do Lucas).
//   • Exportar o extrato em CSV e PDF com os filtros aplicados escritos no cabeçalho e os totais.
//   • Filtros novos: vários caixas, sessão e "com/sem comprovante".
//   • Comprovante (foto ou PDF) no lançamento e no repasse; caixa que pede comprovante nas saídas.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, ADMIN, ATENDENTE, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

/* Menor JPG/PNG/PDF que passam na conferência do começo do arquivo */
const JPG = `data:image/jpeg;base64,${Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]).toString('base64')}`;
const PDF = `data:application/pdf;base64,${Buffer.from('%PDF-1.4 teste').toString('base64')}`;
const FALSO = `data:image/jpeg;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}`;

test('caixa novo · fase 4 (exportar, filtros e comprovantes)', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const mov = require('../src/caixa/movimentos');
  const contas = require('../src/caixa/contas');
  const categorias = require('../src/caixa/categorias');
  const anexos = require('../src/caixa/anexos');
  const exportar = require('../src/caixa/exportar');
  const repasses = require('../src/caixa/repasses');

  const conta = async (papel) => (await contas.listar(ADMIN)).contas.find((k) => k.papel === papel);
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };

  /* Um dia: abre a gaveta, vende, lança uma despesa e um repasse do cofre para o banco */
  const gaveta = await conta('gaveta'), cofre = await conta('cofre'), banco = await conta('banco');
  await contas.salvar(cofre.id, { nome: cofre.nome, tipo: cofre.tipo, saldoInicial: 100000 }, 'Dono');
  await abrirGaveta(s, 0, { por: 'Ana' });
  await s.vendaRapida({ descricao: 'Refri', forma: 'dinheiro', valor: 80, recebido: 80 }, 'Ana');
  const gas = await mov.lancarManual({ caixa: gaveta.id, direcao: 'saida', valor: 3000, categoria: (await categorias.listar()).find((k) => k.direcao === 'saida' && !k.travada).id, descricao: '=gás; da "cozinha"', anexos: [{ dados: JPG, nome: 'nota.jpg' }] }, ATENDENTE);
  /* De madrugada o dia da loja (o da gaveta) ainda é o de ontem: o período vai do dia da gaveta até hoje */
  const hoje = require('../src/caixa/dinheiro').dia();
  const P = { periodo: 'personalizado', de: gas.data < hoje ? gas.data : hoje, ate: hoje };
  const rep = await repasses.repassarTela({ origem: cofre.id, destino: banco.id, valor: 20000, descricao: 'Depósito', anexos: [{ dados: PDF, nome: 'deposito.pdf' }] }, ADMIN);

  await t.test('comprovante entra junto com o lançamento e aparece no detalhe e na lista', async () => {
    assert.equal(gas.anexos, 1);
    const d = await mov.detalhe(gas.id, ATENDENTE);
    assert.equal(d.anexos.length, 1);
    assert.equal(d.anexos[0].nome, 'nota.jpg');
    assert.equal(d.anexos[0].tipo, 'image/jpeg');
    assert.ok(d.historico.some((h) => h.acao === 'anexar'), 'anexar fica na auditoria');
    const e = await mov.listar({ ...P }, ADMIN);
    assert.equal(e.itens.find((m) => m.id === gas.id).anexos, 1);
  });

  await t.test('repasse: o comprovante aparece nos dois lados', async () => {
    const lados = [rep.saida.id, rep.entrada.id];
    for (const id of lados) assert.equal((await mov.detalhe(id, ADMIN)).anexos[0].nome, 'deposito.pdf');
    const a = await anexos.arquivo((await mov.detalhe(rep.saida.id, ADMIN)).anexos[0].id, ADMIN);
    assert.equal(a.tipo, 'application/pdf');
    assert.equal(a.dados.toString().slice(0, 4), '%PDF');
  });

  await t.test('só aceita foto ou PDF de verdade, até 5 por lançamento', async () => {
    await vaiFalhar(() => anexos.anexar(gas.id, { anexos: [{ dados: FALSO }] }, ADMIN), 400, /não parece/);
    await vaiFalhar(() => anexos.anexar(gas.id, { anexos: [{ dados: 'data:text/html;base64,PGI+' }] }, ADMIN), 400, /foto/);
    await vaiFalhar(() => anexos.anexar(gas.id, { anexos: Array(5).fill({ dados: JPG }) }, ADMIN), 400, /No máximo 5/);
    await vaiFalhar(() => anexos.anexar(gas.id, { anexos: [] }, ADMIN), 400);
  });

  await t.test('anexar depois, pelo detalhe; tirar só o administrador, com motivo, e nada some', async () => {
    const r = await anexos.anexar(gas.id, { anexos: [{ dados: JPG, nome: 'recibo.jpg' }] }, ATENDENTE);
    assert.equal(r.anexos.length, 2);
    const id = r.anexos[1].id;
    await vaiFalhar(() => anexos.remover(id, { motivo: 'errado' }, ATENDENTE), 403);
    await vaiFalhar(() => anexos.remover(id, {}, ADMIN), 400, /motivo/);
    await anexos.remover(id, { motivo: 'Foto de outra nota' }, ADMIN);
    const d = await mov.detalhe(gas.id, ADMIN);
    assert.equal(d.anexos.length, 2, 'o tirado continua guardado');
    assert.equal(d.anexos[1].status, 'removido');
    assert.equal(d.anexos[1].removido.motivo, 'Foto de outra nota');
    assert.equal((await mov.listar({ ...P }, ADMIN)).itens.find((m) => m.id === gas.id).anexos, 1, 'a lista conta só os ativos');
    await vaiFalhar(() => anexos.remover(id, { motivo: 'de novo' }, ADMIN), 409);
  });

  await t.test('atendente não vê comprovante de caixa que não é dele', async () => {
    const idRep = (await mov.detalhe(rep.saida.id, ADMIN)).anexos[0].id;
    /* Cofre e banco: o atendente vê o cofre por padrão? Se nenhum dos dois for dele, recusa */
    const dele = (await contas.listar(ATENDENTE)).contas.map((k) => k.id);
    if (![cofre.id, banco.id].some((id) => dele.includes(id))) await vaiFalhar(() => anexos.arquivo(idRep, ATENDENTE), 403);
    else assert.ok(await anexos.arquivo(idRep, ATENDENTE));
  });

  await t.test('caixa que pede comprovante recusa saída manual e repasse sem ele', async () => {
    const g = await conta('gaveta');
    await contas.salvar(g.id, { nome: g.nome, tipo: g.tipo, exigeComprovante: true }, 'Dono');
    assert.equal((await conta('gaveta')).exigeComprovante, true);
    const saida = (await categorias.listar()).find((k) => k.direcao === 'saida' && !k.travada).id;
    const entrada = (await categorias.listar()).find((k) => k.direcao === 'entrada' && !k.travada).id;
    await vaiFalhar(() => mov.lancarManual({ caixa: g.id, direcao: 'saida', valor: 100, categoria: saida }, ATENDENTE), 400, /comprovante/);
    await vaiFalhar(() => repasses.repassarTela({ origem: g.id, destino: cofre.id, valor: 100 }, ADMIN), 400, /comprovante/);
    /* entrada não pede; com comprovante passa */
    assert.ok((await mov.lancarManual({ caixa: g.id, direcao: 'entrada', valor: 100, categoria: entrada }, ATENDENTE)).id);
    assert.ok((await mov.lancarManual({ caixa: g.id, direcao: 'saida', valor: 100, categoria: saida, anexos: [{ dados: JPG }] }, ATENDENTE)).id);
    await contas.salvar(g.id, { nome: g.nome, tipo: g.tipo, exigeComprovante: false }, 'Dono');
  });

  await t.test('clique duplo com comprovante: um movimento e um comprovante só', async () => {
    const g = await conta('gaveta');
    const saida = (await categorias.listar()).find((k) => k.direcao === 'saida' && !k.travada).id;
    const corpo = { caixa: g.id, direcao: 'saida', valor: 150, categoria: saida, chave: 'dobro-anexo', anexos: [{ dados: JPG }] };
    const [a, b] = await Promise.all([mov.lancarManual(corpo, ATENDENTE), mov.lancarManual(corpo, ATENDENTE)]);
    assert.equal(a.id, b.id);
    assert.equal((await mov.detalhe(a.id, ADMIN)).anexos.length, 1);
  });

  await t.test('filtros: vários caixas, sessão e com/sem comprovante', async () => {
    const g = await conta('gaveta');
    const dois = await mov.listar({ ...P, caixas: `${cofre.id},${banco.id}` }, ADMIN);
    assert.ok(dois.itens.length && dois.itens.every((m) => [cofre.id, banco.id].includes(m.caixa)));
    assert.equal(dois.saldoInicial, null, 'dois caixas (não todos): sem saldo do período');
    const ses = await mov.listar({ ...P, caixas: String(g.id) }, ADMIN);
    assert.equal(ses.sessoes.length, 1, 'a sessão da gaveta aparece como opção');
    const daSessao = await mov.listar({ ...P, caixas: String(g.id), sessao: String(ses.sessoes[0].id) }, ADMIN);
    assert.ok(daSessao.itens.length && daSessao.itens.every((m) => m.sessao === ses.sessoes[0].id));
    const com = await mov.listar({ ...P, comprovante: 'com' }, ADMIN);
    const sem = await mov.listar({ ...P, comprovante: 'sem' }, ADMIN);
    assert.ok(com.itens.every((m) => m.anexos > 0) && sem.itens.every((m) => m.anexos === 0));
    assert.equal(com.itens.length + sem.itens.length, (await mov.listar({ ...P }, ADMIN)).itens.length);
    assert.equal(com.saldoFinal, null, 'filtro de comprovante quebra a sequência');
  });

  await t.test('CSV: filtros no cabeçalho, ; como separador, vírgula no valor e totais que fecham', async () => {
    const g = await conta('gaveta');
    const { nome, conteudo } = await exportar.csv({ ...P, caixas: String(g.id), cancelados: '1' }, ADMIN);
    assert.match(nome, /^movimentacoes_\d{4}-\d{2}-\d{2}(_a_\d{4}-\d{2}-\d{2})?\.csv$/);
    assert.equal(conteudo[0], '﻿', 'BOM para o Excel ler acento');
    const linhas = conteudo.slice(1).split('\r\n');
    assert.match(linhas[1], /^Período;.*\(Datas escolhidas\)/);
    assert.equal(linhas[2], `Caixas;${g.nome}`);
    assert.match(linhas[3], /cancelados/);
    assert.match(linhas[6], /^Data do caixa;Lançado em;Caixa;Descrição/);
    assert.doesNotMatch(linhas[6], /;Saldo;/, 'sem coluna de saldo, igual à tela (decisão do dono, 05/12/2026)');
    /* texto que parece fórmula vira texto; aspas e ; ficam entre aspas */
    assert.ok(conteudo.includes(`"'=gás; da ""cozinha"""`));
    const pega = (rotulo) => linhas.find((l) => l.startsWith(`${rotulo};`))?.split(';')[1];
    const n = (t) => Math.round(Number(t.replace(',', '.')) * 100);
    const e = await mov.listar({ ...P, caixas: String(g.id) }, ADMIN);
    assert.equal(n(pega('Entradas')), e.totais.entradas);
    assert.equal(n(pega('Saídas')), e.totais.saidas);
    assert.equal(n(pega('Entradas')) - n(pega('Saídas')), n(pega('Consolidado')), 'entradas − saídas = consolidado');
    assert.equal(pega('Saldo no início'), undefined, 'sem saldo no início');
    assert.equal(pega('Saldo no fim'), undefined, 'sem saldo no fim');
    assert.ok(/;30,00;/.test(conteudo), 'valor com vírgula e sem R$');
  });

  await t.test('CSV com "Ignorar repasses" escrito no cabeçalho e sem os repasses', async () => {
    const { conteudo } = await exportar.csv({ ...P, ignorarRepasses: '1' }, ADMIN);
    assert.match(conteudo, /Movimentações entre caixas ocultas/);
    assert.ok(!conteudo.includes(';Repasse;'));
  });

  await t.test('PDF: página de impressão com loja, período, filtros, linhas e totais', async () => {
    const { conteudo } = await exportar.pdf({ ...P, direcao: 'saida' }, ADMIN);
    assert.match(conteudo, /<!doctype html>/);
    assert.match(conteudo, /Movimentações do caixa/);
    assert.match(conteudo, /Só saídas/);
    assert.match(conteudo, /=gás; da &quot;cozinha&quot;/, 'texto escapado');
    assert.ok(!conteudo.includes('<script>alert'), 'nada de html cru');
    assert.match(conteudo, /Consolidado/);
    assert.doesNotMatch(conteudo, /Saldo no|<th class="v">Saldo/, 'sem saldo, igual à tela');
    assert.match(conteudo, /window\.print/);
  });

  await t.test('atendente exporta só os caixas dele', async () => {
    await vaiFalhar(() => exportar.csv({ ...P, caixas: String(banco.id) }, ATENDENTE), 403);
    const { conteudo } = await exportar.csv({ ...P }, ATENDENTE);
    assert.ok(!conteudo.includes('Depósito'), 'repasse cofre → banco não é do atendente');
  });

  assert.deepEqual(await mov.conferir(), [], 'saldo guardado = soma dos movimentos');
});
