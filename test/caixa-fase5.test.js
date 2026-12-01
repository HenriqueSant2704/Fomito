// Fase 5 do caixa novo: relatórios de fluxo de caixa (seção 10 do plano do Lucas).
// Critérios cobertos aqui: 12 (todo relatório fecha: saldo inicial + entradas − saídas = saldo final,
// com e sem repasses), 6 nos relatórios ("Ignorar repasses" muda os totais, nunca o saldo) e 7 nos
// relatórios (o movimento do último dia do mês cai no mês certo).
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, ADMIN, ATENDENTE, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('caixa novo · fase 5 (relatórios)', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const s = require('../src/servicos');
  const mov = require('../src/caixa/movimentos');
  const contas = require('../src/caixa/contas');
  const categorias = require('../src/caixa/categorias');
  const repasses = require('../src/caixa/repasses');
  const rel = require('../src/caixa/relatorios');
  const relExp = require('../src/caixa/relatorios-exportar');
  const { dia, somarDias } = require('../src/caixa/dinheiro');

  const conta = async (papel) => (await contas.listar(ADMIN)).contas.find((k) => k.papel === papel);
  const cat = async (nome) => (await categorias.listar()).find((k) => k.nome === nome).id;
  const hoje = dia();
  const mesAtual = hoje.slice(0, 7);
  const ultimoDoMesPassado = somarDias(`${mesAtual}-01`, -1);
  /* De madrugada o dia da gaveta pode ser o de ontem: o período cobre os dois */
  const P = { periodo: 'personalizado', de: somarDias(ultimoDoMesPassado, -2), ate: hoje };

  const gaveta = await conta('gaveta'), cofre = await conta('cofre'), banco = await conta('banco');
  /* Cofre começa com R$ 1.000 três dias antes do fim do mês passado */
  await contas.salvar(cofre.id, { nome: cofre.nome, tipo: cofre.tipo, saldoInicial: 100000, dataSaldoInicial: somarDias(ultimoDoMesPassado, -2) }, 'Dono');
  /* Despesa do cofre no último dia do mês passado (critério 7: cai no mês passado, não no atual) */
  await mov.lancarManual({ caixa: cofre.id, direcao: 'saida', valor: 15000, categoria: await cat('Aluguel'), data: ultimoDoMesPassado, descricao: 'Aluguel' }, ADMIN);
  /* Hoje: abre a gaveta, vende em dinheiro e Pix, compra gás, leva ao cofre, deposita no banco e fecha com falta */
  await abrirGaveta(s, 0, { por: 'Ana' });
  await s.vendaRapida({ descricao: 'Refri', forma: 'dinheiro', valor: 50, recebido: 50 }, 'Ana');
  await s.vendaRapida({ descricao: 'Suco', forma: 'pix', valor: 20 }, 'Ana');
  await mov.lancarManual({ caixa: gaveta.id, direcao: 'saida', valor: 1000, categoria: await cat('Energia, água e gás'), descricao: 'Gás' }, ATENDENTE);
  await repasses.repassarTela({ origem: gaveta.id, destino: cofre.id, valor: 3000, descricao: 'Levar ao cofre' }, ADMIN);
  await repasses.repassarTela({ origem: cofre.id, destino: banco.id, valor: 20000, descricao: 'Depósito' }, ADMIN);
  await fecharGaveta(s, { contado: 8, obs: 'Faltou R$ 2' }, 'Ana');
  /* Venda com desconto (item 20) gravada direto no banco: pedido de R$ 30 cobrado R$ 25 */
  await db.tx(async (c) => {
    const k = await mov.travarCaixa(c, banco.id);
    await mov.gravar(c, k, { direcao: 'entrada', origem: 'venda', valor: 2500, data: hoje, forma: 'pix', categoria: await categorias.porCodigo(c, 'venda_balcao'), descricao: 'Pedido #9', detalhes: { ref: 'x1', turno: '99', ajuste: { total: 30, diferenca: -5, motivo: 'Cliente da casa' } } }, 'Ana');
  });

  /* O dia da gaveta pode ser o de ontem (de madrugada): o "levar ao cofre" entra na data dela */
  const { rows: [lev] } = await db.query("SELECT data::text AS data FROM caixa_movimentos WHERE caixa = $1 AND origem = 'repasse' AND direcao = 'entrada'", [cofre.id]);
  const levouNoMesPassado = lev.data <= ultimoDoMesPassado ? 3000 : 0;
  const fecha = (r, ini, ent, sai, rep, fim) => assert.equal(ini + ent - sai + (rep || 0), fim, `${r}: ${ini} + ${ent} − ${sai} + ${rep || 0} ≠ ${fim}`);
  const saldoReal = async (ids) => Number((await db.query("SELECT COALESCE(sum(CASE WHEN direcao='entrada' THEN valor ELSE -valor END),0) AS s FROM caixa_movimentos WHERE status='ativo' AND caixa = ANY($1::int[])", [ids])).rows[0].s);

  await t.test('só o administrador vê os relatórios', async () => {
    await assert.rejects(() => rel.diario(P, ATENDENTE), (e) => e.status === 403);
  });

  await t.test('critério 12: fluxo por categoria fecha (com e sem repasses, todos e um caixa só, por coluna também)', async () => {
    for (const caixas of ['', String(cofre.id), `${gaveta.id},${cofre.id}`]) {
      for (const ignorarRepasses of ['1', '0']) {
        for (const visao of ['dia', 'mes']) {
          const r = await rel.categorias({ ...P, caixas, ignorarRepasses, visao }, ADMIN);
          fecha(`categorias ${caixas || 'todos'} ${ignorarRepasses} ${visao}`, r.saldoInicial, r.entradas.total, r.saidas.total, r.repasses?.total, r.saldoFinal);
          r.colunas.forEach((c, i) => fecha(`coluna ${c.id}`, c.saldoInicial, r.entradas.valores[i], r.saidas.valores[i], r.repasses?.valores[i], c.saldoFinal));
          /* Grupos e categorias somam o total do lado */
          for (const lado of [r.entradas, r.saidas]) {
            assert.equal(lado.grupos.reduce((s2, g) => s2 + g.total, 0), lado.total);
            for (const g of lado.grupos) assert.equal(g.categorias.reduce((s2, k) => s2 + k.total, 0), g.total);
          }
          assert.equal(r.saldoFinal, await saldoReal(r.caixas), 'o saldo final é o saldo de verdade dos caixas');
        }
      }
    }
  });

  await t.test('critério 6: "Ignorar repasses" muda as entradas e saídas, nunca o saldo', async () => {
    const com = await rel.categorias({ ...P, ignorarRepasses: '0' }, ADMIN);
    const sem = await rel.categorias({ ...P }, ADMIN);
    assert.equal(sem.ignorarRepasses, true, 'vem marcado por padrão');
    assert.equal(com.entradas.total - sem.entradas.total, 20000 + 3000, 'depósito no banco e levar ao cofre');
    assert.equal(com.saidas.total - sem.saidas.total, 20000 + 3000);
    assert.equal(com.saldoFinal, sem.saldoFinal);
    assert.equal(sem.repasses.total, 0, 'com todos os caixas o repasse soma zero');
    /* Um caixa só (Cofre): o repasse vira linha própria e a conta continua fechando */
    const cofreSem = await rel.categorias({ ...P, caixas: String(cofre.id) }, ADMIN);
    const cofreCom = await rel.categorias({ ...P, caixas: String(cofre.id), ignorarRepasses: '0' }, ADMIN);
    assert.equal(cofreSem.repasses.total, 3000 - 20000);
    assert.equal(cofreSem.saldoFinal, cofreCom.saldoFinal);
    assert.equal(cofreSem.saldoFinal, 100000 - 15000 + 3000 - 20000);
  });

  await t.test('critério 7: o movimento do último dia do mês passado fica no mês passado', async () => {
    const r = await rel.categorias({ ...P, visao: 'mes', caixas: String(cofre.id) }, ADMIN);
    const passado = r.colunas.findIndex((c) => c.id === ultimoDoMesPassado.slice(0, 7));
    const aluguel = r.saidas.grupos.flatMap((g) => g.categorias).find((k) => k.nome === 'Aluguel');
    assert.equal(aluguel.valores[passado], 15000);
    assert.equal(aluguel.total, 15000);
    const mes = await rel.categorias({ periodo: 'mes', caixas: String(cofre.id) }, ADMIN);
    assert.ok(!mes.saidas.grupos.flatMap((g) => g.categorias).some((k) => k.nome === 'Aluguel'), 'não aparece no mês atual');
    assert.equal(mes.saldoInicial, 85000 + levouNoMesPassado, 'o mês atual começa com o saldo do fim do mês passado');
  });

  await t.test('fluxo diário: um dia por linha, saldo do fim de cada dia e a conta fecha', async () => {
    for (const ignorarRepasses of ['1', '0']) {
      for (const caixas of ['', String(cofre.id)]) {
        const r = await rel.diario({ ...P, caixas, ignorarRepasses }, ADMIN);
        assert.equal(r.dias.length, P.ate > P.de ? Math.round((Date.parse(P.ate) - Date.parse(P.de)) / 864e5) + 1 : 1, 'inclui os dias sem movimento');
        fecha('diário', r.saldoInicial, r.totais.entradas, r.totais.saidas, r.totais.repasses, r.saldoFinal);
        r.dias.forEach((d, i) => {
          fecha(`dia ${d.data}`, d.saldoInicial, d.entradas, d.saidas, d.repasses, d.saldoFinal);
          if (i) assert.equal(d.saldoInicial, r.dias[i - 1].saldoFinal);
        });
        assert.equal(r.saldoFinal, await saldoReal(r.caixas));
      }
    }
    const r = await rel.diario({ ...P }, ADMIN);
    assert.equal(r.dias.find((d) => d.data === somarDias(ultimoDoMesPassado, -2)).saldoFinal, 100000, 'saldo inicial do cofre no dia certo');
  });

  await t.test('saldo por caixa numa data: cada caixa e o total, de ontem e de hoje', async () => {
    const r = await rel.saldos({ data: ultimoDoMesPassado }, ADMIN);
    assert.equal(r.lista.find((k) => k.id === cofre.id).saldo, 85000 + levouNoMesPassado);
    assert.equal(r.lista.find((k) => k.id === banco.id).saldo, levouNoMesPassado ? 2000 : 0, 'o Pix da gaveta entra no dia dela');
    assert.equal(r.total, r.lista.reduce((s2, k) => s2 + k.saldo, 0));
    const agora = await rel.saldos({}, ADMIN);
    assert.equal(agora.total, await saldoReal(agora.lista.map((k) => k.id)));
    for (const k of agora.lista) assert.equal(k.saldo, k.saldoAgora, `${k.nome}: hoje = saldo agora`);
    await assert.rejects(() => rel.saldos({ data: somarDias(hoje, 1) }, ADMIN), (e) => e.status === 400);
  });

  await t.test('sessões: esperado, contado, diferença e a falta na conta de quem fechou', async () => {
    const r = await rel.sessoes({ ...P }, ADMIN);
    const g = r.lista.find((x) => x.papel === 'gaveta' && !x.aberta);
    assert.equal(g.esperado, 1000);
    assert.equal(g.contado, 800);
    assert.equal(g.diferenca, -200);
    assert.equal(g.operador, 'Ana');
    const ana = r.porOperador.find((o) => o.operador === 'Ana');
    assert.equal(ana.faltas, 200);
    assert.equal(ana.sobras, 0);
    assert.equal(r.totais.resultado, r.totais.sobras - r.totais.faltas);
  });

  await t.test('entradas por forma: dinheiro, Pix e o que veio sem forma somam o total de entradas', async () => {
    const r = await rel.formas({ ...P }, ADMIN);
    const forma = (id) => r.formas.find((x) => x.forma === id)?.valor || 0;
    assert.equal(forma('dinheiro'), 5000);
    assert.equal(forma('pix'), 2000 + 2500);
    const cat2 = await rel.categorias({ ...P }, ADMIN);
    assert.equal(r.total, cat2.entradas.total, 'o mesmo total do fluxo por categoria');
    assert.equal(r.total, r.totalFormas + r.semForma.reduce((s2, x) => s2 + x.valor, 0));
    const comRep = await rel.formas({ ...P, ignorarRepasses: '0' }, ADMIN);
    assert.equal(comRep.semForma.find((x) => x.origem === 'repasse').valor, 23000);
  });

  await t.test('descontos: o desconto da venda com o motivo', async () => {
    const r = await rel.descontos({ ...P }, ADMIN);
    assert.equal(r.lista.length, 1);
    assert.equal(r.lista[0].diferenca, -500);
    assert.equal(r.lista[0].cobrado, 2500);
    assert.equal(r.lista[0].motivo, 'Cliente da casa');
    assert.equal(r.totais.descontos, 500);
  });

  await t.test('exportar: CSV e PDF de todos os relatórios, com o filtro no cabeçalho e a conta no fim', async () => {
    for (const tipo of ['categorias', 'diario', 'saldos', 'sessoes', 'formas', 'descontos']) {
      const c = await relExp.csv(tipo, { ...P }, ADMIN);
      assert.ok(c.conteudo.startsWith('﻿'), `${tipo}: CSV com BOM`);
      assert.match(c.nome, new RegExp(`^relatorio_${tipo}_`));
      const p = await relExp.pdf(tipo, { ...P }, ADMIN);
      assert.match(p.conteudo, /Imprimir ou salvar em PDF/);
    }
    const c = await relExp.csv('categorias', { ...P }, ADMIN);
    assert.match(c.conteudo, /Repasses entre caixas;Escondidos/);
    const r = await rel.categorias({ ...P }, ADMIN);
    assert.ok(c.conteudo.includes(`Saldo no fim;${(r.saldoFinal / 100).toFixed(2).replace('.', ',')}`));
    assert.match((await relExp.pdf('diario', { ...P }, ADMIN)).conteudo, /<svg/);
    await assert.rejects(() => relExp.csv('nada', {}, ADMIN), (e) => e.status === 404);
  });
});
