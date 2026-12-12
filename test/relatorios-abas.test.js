// Relatórios em 4 abas (07/12, decisão do dono): os relatórios novos do servidor (src/caixa/relatorios.js).
//   • Vendas: o Total de vendas do período por dia, forma, canal, categoria e produto (= Visão geral);
//     a lista das vendas de uma forma ou de um dia (o detalhe ao tocar).
//   • Equipe: descontos e cancelamentos por pessoa; o serviço por garçom com as mesas de cada um.
//   • A receber: os convênios junto, só para quem vê Convênios.
//   • Desconto devolvido no convênio (decisão do dono, 07/12): linha negativa no relatório de descontos, no período do estorno.
//   • As exportações (CSV e PDF) dos relatórios novos e as permissões de sempre.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pagamentosAbertos, pular } = require('./ajuda-banco');
if (!pular) require('./ajuda-servir').servirAntesDeFechar(require('../src/servicos')); // 12/12: a mesa só fecha servida (ajuda-servir.js)
const { prepararFrente, chave } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });
const ADMIN = { usuario: 'dono', nome: 'Dono', perfil: 'admin' };
const GIL = { usuario: 'gil', nome: 'Gil', perfil: 'garcom' };
const c2 = (v) => Math.round(Number(v) * 100);

test('Relatórios em 4 abas: Vendas, lista, Equipe, A receber, desconto devolvido e exportações', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const rel = require('../src/caixa/relatorios');
  const relExp = require('../src/caixa/relatorios-exportar');
  const { visaoGeral } = require('../src/visao-geral');
  const { bebida, agua, restaurar } = await prepararFrente(db, loja);
  const configAntes = structuredClone(loja.obter().config);
  t.after(async () => { await loja.salvarConfigCompleta(configAntes); await restaurar(); });
  await abrirGaveta(s, 0);
  const hoje = (await visaoGeral({ periodo: 'hoje' }, ADMIN)).periodo.de;
  const P = { periodo: 'personalizado', de: hoje, ate: hoje };

  /* Mesa com serviço (garçom Gil), venda da Frente em Pix e uma mesa com desconto */
  await loja.salvarConfigCompleta({ ...loja.obter().config, mesa: { ...loja.obter().config.mesa, servico: { ativo: true, bp: 1000, modo: 'incluso' } } });
  await s.lancarNaComanda(3, [{ id: bebida.id, qtd: 2 }], { nome: 'Mesa', por: 'garcom', quem: 'Gil', usuario: GIL });
  const m3 = (await db.query('SELECT * FROM comandas WHERE mesa = 3 AND aberta')).rows[0];
  const comServico = c2(m3.total) + Math.round(c2(m3.total) / 10);
  const f3 = await s.fecharComanda(3, { pagamentos: [{ forma: 'pix', valor: comServico / 100 }], esperado: comServico / 100, abertaEm: m3.dados.abertaEm }, 'Dono', 'admin', ADMIN);
  await loja.salvarConfigCompleta({ ...loja.obter().config, mesa: configAntes.mesa });
  await s.venderNaFrente({ chave: chave(), itens: [{ id: agua.id, qtd: 1 }], pagamentos: [{ forma: 'pix', valor: agua.preco }] }, 'Ana', 'atendente');
  await s.lancarNaComanda(4, [{ id: bebida.id, qtd: 1 }], { nome: 'Mesa', por: 'garcom', quem: 'Gil', usuario: GIL });
  const m4 = (await db.query('SELECT * FROM comandas WHERE mesa = 4 AND aberta')).rows[0];
  await s.fecharComanda(4, { pagamentos: [{ forma: 'credito', valor: (c2(m4.total) - 100) / 100 }], ajuste: { cobrado: (c2(m4.total) - 100) / 100, motivo: 'cliente fiel' }, esperado: Number(m4.total), abertaEm: m4.dados.abertaEm }, 'Dono', 'admin', ADMIN);

  await t.test('Vendas: o mesmo da Visão geral e do Total de vendas; formas, canais, categorias e produtos', async () => {
    const v = await rel.vendas(P, ADMIN);
    const vg = (await visaoGeral({ periodo: 'hoje' }, ADMIN)).numeros;
    const total = require('../public/compartilhado/js/contas-caixa.js').resumoVendas(await pagamentosAbertos(db));
    assert.equal(v.totais.vendas, c2(total.vendas));
    assert.equal(v.totais.vendas, vg.faturamento);
    assert.equal(v.totais.pedidos, vg.pedidos);
    assert.equal(v.totais.descontos, vg.descontos);
    assert.equal(v.totais.servico, vg.servico);
    assert.equal(v.formas.reduce((a, x) => a + x.valor, 0), v.totais.vendas, 'as formas somam as vendas');
    assert.equal(v.porDia.reduce((a, x) => a + x.valor, 0), v.totais.vendas, 'os dias somam as vendas');
    assert.equal(v.totais.liquido, v.totais.vendas - v.totais.taxa);
    assert.equal(Object.values(v.canais).reduce((a, x) => a + x.valor, 0), v.totais.vendas);
    assert.equal(v.canais.mesa.pedidos, 2);
    assert.equal(v.canais.frente.pedidos, 1);
    assert.ok(v.categorias.every((k) => k.produtos.reduce((a, p) => a + p.valor, 0) === k.valor), 'cada categoria soma os produtos dela');
    /* Só um caixa: a venda no convênio (sem caixa) fica de fora; a conta continua fechando */
    const { rows: [banco] } = await db.query("SELECT id FROM caixa_contas WHERE papel = 'banco'");
    const soBanco = await rel.vendas({ ...P, caixas: String(banco.id) }, ADMIN);
    assert.ok(soBanco.totais.vendas > 0 && soBanco.totais.vendas <= v.totais.vendas);
    assert.ok(soBanco.formas.every((x) => x.forma === 'pix'), 'o banco recebe o Pix');
  });

  await t.test('lista: as vendas de uma forma e as de um dia (o detalhe ao tocar)', async () => {
    const v = await rel.vendas(P, ADMIN);
    const pix = await rel.lista({ ...P, forma: 'pix' }, ADMIN);
    assert.ok(pix.itens.length >= 2 && pix.itens.every((x) => x.forma === 'pix'));
    assert.equal(pix.total, v.formas.find((x) => x.forma === 'pix').valor);
    const doDia = await rel.lista({ ...P, dia: hoje }, ADMIN);
    assert.equal(doDia.total, v.totais.vendas);
    await assert.rejects(() => rel.lista(P, ADMIN), (e) => e.status === 400, 'sem forma nem dia');
  });

  await t.test('Equipe: o serviço com as mesas de cada garçom', async () => {
    const sv = await rel.servico(P, ADMIN);
    const gil = sv.lista.find((x) => x.nome === 'Gil');
    assert.ok(gil, 'o garçom Gil');
    const mesa = gil.detalhe.find((d) => d.comanda === f3.numero);
    assert.equal(mesa.mesa, 3);
    assert.equal(mesa.data, hoje);
    assert.equal(gil.detalhe.reduce((a, d) => a + d.valor, 0), gil.valor, 'as mesas somam o serviço dele');
  });

  /* ---------- Desconto devolvido no convênio (decisão do dono, 07/12) ---------- */
  const TEL = '62999995601';
  await s.definirConvenio(TEL, { ativo: true, cpf: '52998224725', limite: 0, diaFechamento: 10, empresa: 'Oficina', nome: 'Quênia' }, 'Dono');
  const a = await s.venderNaFrente({ itens: [{ id: bebida.id, qtd: 1 }], telefone: TEL, pagamentos: [{ forma: 'convenio' }], chave: chave() }, 'Dono', 'admin', ADMIN);
  const b = await s.venderNaFrente({ itens: [{ id: bebida.id, qtd: 2 }], telefone: TEL, pagamentos: [{ forma: 'convenio' }], chave: chave() }, 'Dono', 'admin', ADMIN);
  const devido = c2(a.total) + c2(b.total);
  const acerto = await s.receberConvenio(TEL, { valor: (devido - 300) / 100, forma: 'pix', desconto: { motivo: 'acerto do mês' }, chave: chave() }, 'Dono', 'admin', ADMIN);
  assert.equal(c2(acerto.desconto), 300, 'o acerto com desconto de R$ 3,00');
  const antes = await rel.descontos(P, ADMIN);

  await t.test('desconto devolvido: tirar o pedido devolve R$ 3,00 e o relatório ganha a linha negativa', async () => {
    const r = await s.estornarConvenio(TEL, { num: b.num, motivo: 'lançado errado' }, 'Dono');
    assert.equal(c2(r.descontoDevolvidoAgora), 300);
    const d = await rel.descontos(P, ADMIN);
    assert.equal(d.totais.descontos, antes.totais.descontos - 300, 'o total de descontos do período fica certo');
    assert.equal(d.totais.devolvido, 300);
    const linha = d.lista.find((x) => x.devolvido);
    assert.equal(linha.devolvido, 300);
    assert.equal(linha.pedido, b.num);
    assert.equal(linha.usuario, 'Dono');
    assert.equal(linha.cliente, 'Quênia');
    assert.equal(linha.data, hoje);
    assert.match(linha.motivo, new RegExp(`^− R\\$ 3,00 devolvido ao tirar o pedido #${b.num}`));
    /* A soma das linhas do cliente bate com a conta dele: desconto do acerto − desconto devolvido */
    const conta = await s.extratoConvenio(TEL);
    const daConta = c2(conta.pagos.reduce((x, p) => x + Number(p.desconto || 0), 0)) - c2(conta.descontoDevolvido);
    const doRelatorio = d.lista.filter((x) => x.devolvido ? x.pedido === b.num : /Quênia/.test(x.descricao)).reduce((x, l) => x + (l.devolvido ? -l.devolvido : -l.diferenca), 0);
    assert.equal(doRelatorio, daConta);
    assert.equal(daConta, 0);
    /* Visão geral e Relatórios › Vendas: o mesmo total de descontos */
    assert.equal((await visaoGeral({ periodo: 'hoje' }, ADMIN)).numeros.descontos, d.totais.descontos);
    assert.equal((await rel.vendas(P, ADMIN)).totais.descontos, d.totais.descontos);
    /* Só um caixa: a devolução não está em caixa nenhum (como o serviço no convênio) */
    const { rows: [gaveta] } = await db.query("SELECT id FROM caixa_contas WHERE papel = 'gaveta'");
    assert.ok(!(await rel.descontos({ ...P, caixas: String(gaveta.id) }, ADMIN)).lista.some((x) => x.devolvido));
    /* No período anterior ao estorno não aparece */
    const { somarDias } = require('../src/caixa/dinheiro');
    const ontem = somarDias(hoje, -1);
    assert.ok(!(await rel.descontos({ periodo: 'personalizado', de: ontem, ate: ontem }, ADMIN)).lista.some((x) => x.devolvido));
  });

  await t.test('Equipe: descontos e cancelamentos por pessoa (a linha devolvida não é desconto de ninguém)', async () => {
    const e = await rel.equipe(P, ADMIN);
    const dono = e.pessoas.find((p) => p.nome === 'Dono');
    assert.ok(dono.descontos >= 100 + 300, 'a mesa (R$ 1,00) e o acerto (R$ 3,00)');
    assert.ok(dono.itens.descontos.every((x) => !x.devolvido));
    assert.ok(dono.itens.cancelamentos.some((x) => x.num === b.num), 'o pedido tirado do convênio conta como cancelamento de quem tirou');
    assert.equal(e.totais.qtdCancelamentos, e.pessoas.reduce((x, p) => x + p.qtdCancelamentos, 0));
    assert.equal(e.totais.cancelamentos, e.pessoas.reduce((x, p) => x + p.cancelamentos, 0));
    assert.equal(e.totais.descontos, e.pessoas.reduce((x, p) => x + p.descontos, 0), 'os descontos dados por pessoa somam o total dado');
  });

  await t.test('A receber: os convênios junto, só para quem vê Convênios', async () => {
    const r = await rel.receber({}, ADMIN);
    assert.ok(r.convenios, 'o administrador vê');
    assert.ok(Array.isArray(r.convenios.lista));
    const semConvenios = { usuario: 'ana', nome: 'Ana', perfil: 'atendente', permissoes: ['tela.relatorios', 'caixa.saldos'] };
    assert.equal((await rel.receber({}, semConvenios)).convenios, null);
  });

  await t.test('permissões: Relatórios e Ver saldos, como antes (quem tem só Caixa sem saldos não recebe valores)', async () => {
    const soCaixa = { usuario: 'bia', nome: 'Bia', perfil: 'atendente', permissoes: ['tela.caixas', 'tela.relatorios'] };
    for (const tipo of ['vendas', 'lista', 'equipe']) await assert.rejects(() => rel.gerar(tipo, { ...P, dia: hoje }, soCaixa), (e) => e.status === 403, tipo);
  });

  await t.test('exportações: CSV e PDF de Vendas, Equipe e Descontos (com o desconto devolvido)', async () => {
    const csv = await relExp.csv('vendas', P, ADMIN);
    assert.match(csv.nome, /^relatorio_vendas_/);
    for (const parte of ['Vendas por dia', 'Formas de pagamento', 'Por canal', 'Categorias e produtos']) assert.ok(csv.conteudo.includes(parte), parte);
    assert.match((await relExp.pdf('vendas', P, ADMIN)).conteudo, /<h1>[^<]*<small>Vendas<\/small>/);
    const eq = await relExp.csv('equipe', P, ADMIN);
    assert.ok(eq.conteudo.includes('Descontos e cancelamentos por pessoa') && eq.conteudo.includes(`Pedido #${b.num}`));
    assert.match((await relExp.pdf('equipe', P, ADMIN)).conteudo, /Cancelamentos/);
    const d = await relExp.csv('descontos', P, ADMIN);
    assert.ok(d.conteudo.includes(`devolvido ao tirar o pedido #${b.num}`), 'a linha negativa sai no CSV');
    assert.ok(d.conteudo.includes('Já sem o desconto devolvido'));
    assert.ok((await relExp.pdf('descontos', P, ADMIN)).conteudo.includes('devolvido ao tirar o pedido'));
    /* Os de antes continuam iguais (mesmos dados) */
    for (const tipo of ['categorias', 'diario', 'saldos', 'sessoes', 'formas', 'receber', 'servico']) {
      const x = await relExp.csv(tipo, P, ADMIN);
      assert.ok(x.conteudo.length > 50, tipo);
    }
  });
});
