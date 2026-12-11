// Etapa 1 · Menu e páginas do caixa (05/12/2026): o que mudou no servidor. A contabilidade não muda.
//   • Movimentações: busca por texto (descrição, quem lançou e categoria) e o período "7 dias".
//   • Página Caixas: entradas e saídas do dia de cada caixa (campo "hoje" do resumo), só leitura.
//   • Exportar Movimentações sem saldos, igual à tela: Entradas, Saídas e Consolidado.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, ADMIN, ATENDENTE, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('etapa 1 · busca, períodos, resumo de hoje e exportação sem saldos', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  /* O dia da loja vira de madrugada (src/turno.js); aqui ele vira à meia-noite, para "hoje" do calendário
     e o dia do caixa serem o mesmo em qualquer horário em que a suíte rodar (só na memória deste teste) */
  Object.assign(require('../src/loja').obter().cardapio.lanchonete, { abre: '00:01', fecha: '23:59' });
  const s = require('../src/servicos');
  const mov = require('../src/caixa/movimentos');
  const contas = require('../src/caixa/contas');
  const categorias = require('../src/caixa/categorias');
  const ponte = require('../src/caixa/ponte');
  const exportar = require('../src/caixa/exportar');
  const { repassarTela } = require('../src/caixa/repasses');
  const { dia, somarDias } = require('../src/caixa/dinheiro');

  const conta = async (papel) => (await contas.listar(ADMIN)).contas.find((k) => k.papel === papel);
  const cats = await categorias.listar();
  const catEntrada = cats.find((k) => k.direcao === 'entrada' && !k.travada);
  const catSaida = cats.find((k) => k.direcao === 'saida' && !k.travada);
  const hoje = dia();
  const ha3dias = somarDias(hoje, -3);
  const ha10dias = somarDias(hoje, -10);

  /* O cofre fica sempre aberto: o administrador lança nele com a data que quiser */
  const cofre = await conta('cofre');
  const gaveta = await conta('gaveta');
  const lancar = (corpo, u = ADMIN) => mov.lancarManual({ caixa: cofre.id, direcao: 'entrada', categoria: catEntrada.id, ...corpo }, u);
  const antigo = await lancar({ valor: 1000, descricao: 'Reforço antigo', data: ha10dias });
  const recente = await lancar({ valor: 2000, descricao: 'Reforço de troco', data: ha3dias });
  const deHoje = await lancar({ valor: 3000, descricao: 'Sobra 100% do evento_1' });
  const cancelado = await lancar({ valor: 700, descricao: 'Lançado em duplicidade' });
  await mov.cancelar(cancelado.id, { motivo: 'Duplicidade' }, ADMIN);
  const saida = await mov.lancarManual({ caixa: cofre.id, direcao: 'saida', valor: 500, categoria: catSaida.id, descricao: 'Gás da cozinha' }, ADMIN);

  await t.test('período "7 dias": de hoje − 6 até hoje', async () => {
    const e = await mov.listar({ periodo: '7dias', caixas: String(cofre.id) }, ADMIN);
    assert.deepEqual([e.periodo.de, e.periodo.ate], [somarDias(hoje, -6), hoje]);
    const ids = e.itens.map((m) => m.id);
    assert.ok(ids.includes(recente.id) && ids.includes(deHoje.id), 'o lançamento de 3 dias atrás entra');
    assert.ok(!ids.includes(antigo.id), 'o de 10 dias atrás fica de fora');
  });

  await t.test('períodos "hoje" e "ontem" e período desconhecido vira hoje', async () => {
    const h = await mov.listar({ periodo: 'hoje', caixas: String(cofre.id) }, ADMIN);
    assert.deepEqual([h.periodo.de, h.periodo.ate], [hoje, hoje]);
    assert.ok(!h.itens.some((m) => m.id === recente.id));
    const o = await mov.listar({ periodo: 'ontem' }, ADMIN);
    assert.deepEqual([o.periodo.de, o.periodo.ate], [somarDias(hoje, -1), somarDias(hoje, -1)]);
    assert.equal((await mov.listar({ periodo: 'qualquer' }, ADMIN)).periodo.nome, 'hoje');
  });

  await t.test('busca na descrição, sem diferenciar maiúsculas, e com os totais do que foi achado', async () => {
    const e = await mov.listar({ periodo: '7dias', busca: 'REFORÇO' }, ADMIN);
    assert.deepEqual(e.itens.map((m) => m.id), [recente.id]);
    assert.equal(e.totais.entradas, 2000);
    assert.equal(e.totais.saidas, 0);
    assert.equal(e.filtros.busca, 'REFORÇO');
  });

  await t.test('busca pelo nome da categoria e por quem lançou', async () => {
    const porCat = await mov.listar({ periodo: 'hoje', busca: catSaida.nome.slice(0, 5) }, ADMIN);
    assert.ok(porCat.itens.some((m) => m.id === saida.id), 'acha pela categoria');
    const porQuem = await mov.listar({ periodo: 'hoje', busca: 'don' }, ADMIN);
    assert.deepEqual(porQuem.itens.map((m) => m.id).sort(), [deHoje.id, saida.id].sort(), 'os dois lançamentos ativos de hoje são do Dono');
    assert.equal((await mov.listar({ periodo: 'hoje', busca: 'nada parecido' }, ADMIN)).itens.length, 0);
  });

  await t.test('% e _ são procurados como texto, não como curinga', async () => {
    assert.deepEqual((await mov.listar({ periodo: 'hoje', busca: '100%' }, ADMIN)).itens.map((m) => m.id), [deHoje.id]);
    assert.deepEqual((await mov.listar({ periodo: 'hoje', busca: 'evento_1' }, ADMIN)).itens.map((m) => m.id), [deHoje.id]);
    assert.equal((await mov.listar({ periodo: 'hoje', busca: '%' }, ADMIN)).itens.length, 1, 'só o que tem % de verdade');
    assert.equal((await mov.listar({ periodo: 'hoje', busca: '_' }, ADMIN)).itens.length, 1, 'só o que tem _ de verdade');
  });

  await t.test('busca vazia não filtra; a busca tem até 60 caracteres', async () => {
    const tudo = await mov.listar({ periodo: 'hoje' }, ADMIN);
    assert.equal((await mov.listar({ periodo: 'hoje', busca: '   ' }, ADMIN)).itens.length, tudo.itens.length);
    const longa = 'x'.repeat(80);
    assert.equal((await mov.listar({ periodo: 'hoje', busca: longa }, ADMIN)).filtros.busca.length, 60);
  });

  await t.test('busca com cancelados: o cancelado aparece, mas não soma', async () => {
    const e = await mov.listar({ periodo: 'hoje', busca: 'duplicidade', cancelados: '1' }, ADMIN);
    assert.deepEqual(e.itens.map((m) => m.id), [cancelado.id]);
    assert.equal(e.totais.entradas, 0);
  });

  await t.test('atendente: a busca só olha os caixas dele', async () => {
    const dele = (await contas.listar(ATENDENTE)).contas.map((k) => k.id);
    const e = await mov.listar({ periodo: 'hoje', busca: 'gás' }, ATENDENTE);
    assert.ok(e.itens.every((m) => dele.includes(m.caixa)));
    if (!dele.includes(cofre.id)) assert.equal(e.itens.length, 0, 'o cofre não é do atendente');
  });

  await t.test('resumo do dia: entradas e saídas de hoje de cada caixa, em todas as formas, sem cancelados', async () => {
    await abrirGaveta(s, 0, { por: 'Ana' });
    await s.vendaRapida({ descricao: 'Refri', forma: 'dinheiro', valor: 8, recebido: 10 }, 'Ana');
    const r = await ponte.resumoDoDia(db, { dias: [hoje] });
    const c = r.caixas.find((k) => k.id === cofre.id);
    assert.deepEqual(c.hoje, { entradas: 3000, saidas: 500 }, 'só os lançamentos de hoje, sem o cancelado');
    const g = r.caixas.find((k) => k.id === gaveta.id);
    assert.equal(g.hoje.entradas, 800);
    assert.equal(g.hoje.saidas, 0);
    assert.ok(r.caixas.every((k) => k.hoje && Number.isInteger(k.hoje.entradas) && Number.isInteger(k.hoje.saidas)), 'todo caixa traz o campo');
    /* Os outros dias do turno também entram (caixa juntado) */
    const dois = await ponte.resumoDoDia(db, { dias: [ha3dias, hoje] });
    assert.equal(dois.caixas.find((k) => k.id === cofre.id).hoje.entradas, 5000);
  });

  await t.test('o campo "hoje" é só leitura: saldos e conferência não mudam', async () => {
    const antes = (await contas.listar(ADMIN)).contas.map((k) => [k.id, k.saldo]);
    await ponte.resumoDoDia(db, { dias: [hoje] });
    assert.deepEqual((await contas.listar(ADMIN)).contas.map((k) => [k.id, k.saldo]), antes);
    assert.deepEqual(await mov.conferir(), []);
  });

  await t.test('exportar: CSV sem saldo, com Entradas, Saídas e Consolidado e a busca no cabeçalho', async () => {
    const { conteudo } = await exportar.csv({ periodo: '7dias', caixas: String(cofre.id), busca: 'reforço' }, ADMIN);
    const linhas = conteudo.slice(1).split('\r\n');
    assert.match(linhas[1], /\(7 dias\)/);
    assert.match(linhas[3], /Busca: reforço/);
    assert.doesNotMatch(conteudo, /Saldo no início|Saldo no fim|;Saldo;/);
    const pega = (rotulo) => linhas.find((l) => l.startsWith(`${rotulo};`))?.split(';')[1];
    assert.equal(pega('Entradas'), '20,00');
    assert.equal(pega('Saídas'), '0,00');
    assert.equal(pega('Consolidado'), '20,00');
  });

  await t.test('exportar: PDF de um caixa só, sem coluna de saldo, com o consolidado', async () => {
    const { conteudo } = await exportar.pdf({ periodo: 'hoje', caixas: String(cofre.id) }, ADMIN);
    assert.doesNotMatch(conteudo, /<th class="v">Saldo<\/th>|Saldo no início|Saldo no fim/);
    assert.match(conteudo, /<span>Consolidado<\/span><b>R\$ 25,00<\/b>/);
  });

  /* ---------- Ajustes da revisão independente ---------- */

  await t.test('busca com \\ procura a barra como texto', async () => {
    const barra = await lancar({ valor: 100, descricao: 'Nota C:\\pasta\\1' });
    assert.deepEqual((await mov.listar({ periodo: 'hoje', busca: '\\' }, ADMIN)).itens.map((m) => m.id), [barra.id]);
    assert.deepEqual((await mov.listar({ periodo: 'hoje', busca: 'c:\\PASTA' }, ADMIN)).itens.map((m) => m.id), [barra.id]);
    assert.equal((await mov.listar({ periodo: 'hoje', busca: '\\%' }, ADMIN)).itens.length, 0, '\\% não vira curinga');
  });

  await t.test('resumo do dia visto pelo atendente: só os caixas dele, com o "hoje" de cada um', async () => {
    const dele = (await contas.listar(ATENDENTE)).contas.map((k) => k.id);
    const adm = await ponte.resumoDoDia(db, { dias: [hoje] });
    const r = await ponte.resumoDoDia(db, { dias: [hoje], atendente: true });
    assert.ok(r.caixas.length && r.caixas.every((k) => dele.includes(k.id)), 'só os caixas liberados para o atendente');
    for (const k of r.caixas) assert.deepEqual(k.hoje, adm.caixas.find((x) => x.id === k.id).hoje, `${k.nome}: o mesmo "hoje" do administrador`);
    assert.equal(r.caixas.find((k) => k.id === gaveta.id).hoje.entradas, 800);
    assert.equal(r.ultimos, undefined, 'as últimas movimentações saíram do resumo');
    /* Saldo total da página Caixas (decisão do dono): a soma do saldo inteiro dos caixas que a pessoa vê, em centavos */
    const soma = (lista) => lista.reduce((t, k) => t + k.saldo, 0);
    const ativos = (u) => contas.listar(u).then((l) => l.contas.filter((k) => k.ativo && k.papel !== 'historico'));
    assert.equal(soma(r.caixas), soma(await ativos(ATENDENTE)), 'atendente: só os caixas dele');
    assert.equal(soma(adm.caixas), soma(await ativos(ADMIN)), 'administrador: todos os caixas');
    assert.ok(r.caixas.every((k) => Number.isSafeInteger(k.saldo)), 'centavos inteiros');
  });

  await t.test('Tipo › Corrigidos: só as vendas cujo pagamento foi corrigido', async () => {
    const certa = await s.vendaRapida({ descricao: 'Chiclete', forma: 'dinheiro', valor: 2, recebido: 2 }, 'Ana');
    const errada = await s.vendaRapida({ descricao: 'Pirulito', forma: 'dinheiro', valor: 3, recebido: 3 }, 'Ana');
    assert.equal((await mov.listar({ periodo: 'hoje', marca: 'corrigidos' }, ADMIN)).itens.length, 0, 'nada corrigido ainda');
    await s.corrigirMovimento(errada.id, { forma: 'dinheiro', valor: 4, recebido: 4 }, { motivo: 'Eram dois pirulitos' }, 'Dono', 'admin');
    const e = await mov.listar({ periodo: 'hoje', marca: 'corrigidos' }, ADMIN);
    assert.equal(e.itens.length, 1);
    assert.equal(e.itens[0].detalhes.ref, errada.id, 'a versão nova do pagamento corrigido');
    assert.equal(e.itens[0].valor, 400);
    assert.ok(!e.itens.some((m) => m.detalhes?.ref === certa.id));
    assert.equal(e.totais.entradas, 400);
    assert.equal(e.saldoInicial, null, 'o filtro quebra a sequência do saldo, como os outros');
    /* Com os cancelados: a versão antiga (sem a marca) não entra */
    assert.equal((await mov.listar({ periodo: 'hoje', marca: 'corrigidos', cancelados: '1' }, ADMIN)).itens.length, 1);
  });

  await t.test('Tipo › Com ajuste de valor: só vendas com desconto ou acréscimo', async () => {
    const venda = (ref, ajuste) => db.tx(async (c) => {
      const k = await mov.travarCaixa(c, cofre.id);
      return mov.gravar(c, k, { direcao: 'entrada', origem: 'venda', valor: 2500, data: hoje, forma: 'pix', categoria: await categorias.porCodigo(c, 'venda_balcao'), descricao: `Pedido ${ref}`, detalhes: { ref, turno: '99', ...(ajuste ? { ajuste } : {}) } }, 'Ana');
    });
    const comDesconto = await venda('a1', { total: 30, diferenca: -5, motivo: 'Cliente da casa' });
    const comAcrescimo = await venda('a2', { total: 20, diferenca: 5, motivo: 'Embalagem extra' });
    await venda('a3', { total: 25, diferenca: 0, motivo: '' });
    await venda('a4', { total: 25, diferenca: 'x', motivo: 'dado estranho' });
    await venda('a5', null);
    const e = await mov.listar({ periodo: 'hoje', marca: 'ajuste' }, ADMIN);
    assert.deepEqual(e.itens.map((m) => m.id).sort(), [comDesconto.id, comAcrescimo.id].sort());
    /* Valor desconhecido: ignorado, sem erro */
    assert.equal((await mov.listar({ periodo: 'hoje', marca: 'constructor' }, ADMIN)).filtros.marca, null);
    assert.equal((await mov.listar({ periodo: 'hoje', marca: "x' OR 1=1" }, ADMIN)).filtros.marca, null);
    /* Atendente: só nos caixas dele */
    const dele = (await contas.listar(ATENDENTE)).contas.map((k) => k.id);
    const doAtendente = await mov.listar({ periodo: 'hoje', marca: 'ajuste' }, ATENDENTE);
    assert.ok(doAtendente.itens.every((m) => dele.includes(m.caixa)));
    if (!dele.includes(cofre.id)) assert.equal(doAtendente.itens.length, 0, 'o cofre não é do atendente');
    /* Exportação com o filtro escrito no cabeçalho */
    assert.match((await exportar.csv({ periodo: 'hoje', marca: 'ajuste' }, ADMIN)).conteudo, /Só vendas com ajuste de valor/);
    assert.deepEqual(await mov.conferir(), []);
  });

  /* ---------- Conferência do dono: "Este mês" e "Repasse" nas mensagens ---------- */

  await t.test('período "mes" (Este mês): do dia 1 até hoje, e "Este mês" no cabeçalho da exportação', async () => {
    const primeiro = `${hoje.slice(0, 8)}01`;
    const e = await mov.listar({ periodo: 'mes', caixas: String(cofre.id) }, ADMIN);
    assert.deepEqual([e.periodo.de, e.periodo.ate, e.periodo.nome], [primeiro, hoje, 'mes']);
    assert.ok(e.itens.every((m) => m.data >= primeiro && m.data <= hoje));
    const ids = e.itens.map((m) => m.id);
    assert.equal(ids.includes(recente.id), recente.data >= primeiro, 'o lançamento de 3 dias atrás entra só se for deste mês');
    assert.equal(ids.includes(antigo.id), antigo.data >= primeiro);
    assert.ok(ids.includes(deHoje.id));
    const { conteudo } = await exportar.csv({ periodo: 'mes', caixas: String(cofre.id) }, ADMIN);
    assert.match(conteudo.slice(1).split('\r\n')[1], /\(Este mês\)/);
    assert.match((await exportar.csv({ periodo: 'personalizado', de: hoje, ate: hoje }, ADMIN)).conteudo, /\(Datas escolhidas\)/, 'o resto do cabeçalho não muda');
  });

  await t.test('repasse para um caixa fechado (pedido do Miguel, 11/12): passa, e o lado fechado fica fora de sessão', async () => {
    const bolsa = await contas.salvar(null, { nome: 'Bolsa de teste', tipo: 'entregador', controlaSessao: true, atendente: true }, 'Dono');
    const r = await repassarTela({ origem: cofre.id, destino: bolsa.id, valor: 1000 }, ADMIN);
    assert.equal(r.entrada.sessao, null);
    assert.equal(r.entrada.detalhes?.caixaFechado, true);
    assert.equal(r.saida.detalhes?.caixaFechado, undefined, 'o cofre não abre e fecha: sem a marca');
    assert.equal(r.data, require('../src/caixa/dinheiro').hojeDaLoja());
    await mov.cancelar(r.saida.id, { motivo: 'Só o teste' }, ADMIN); // desfaz os dois lados
  });

  await t.test('repasse no fechamento: mensagens com "repasse" e nada muda quando recusa', async () => {
    const antes = (await contas.listar(ADMIN)).contas.find((k) => k.id === gaveta.id);
    const falha = async (levar, texto) => assert.rejects(() => s.fecharUmCaixa({ caixa: gaveta.id, contado: 1, obs: 'Teste', levar }, 'Ana'),
      (err) => { assert.equal(err.status, 400); assert.match(err.message, texto); return true; });
    await falha({ valor: 0.5 }, /^Escolha o caixa de destino do repasse\.$/);
    await falha({ destino: cofre.id, valor: 5 }, /^O repasse não pode ser maior que o saldo de Gaveta do balcão\.$/);
    await falha({ destino: gaveta.id, valor: 0.5 }, /^Escolha outro caixa como destino do repasse\.$/);
    const depois = (await contas.listar(ADMIN)).contas.find((k) => k.id === gaveta.id);
    assert.ok(depois.sessaoAberta, 'a gaveta continua aberta');
    assert.equal(depois.saldo, antes.saldo, 'o saldo não mudou');
    assert.deepEqual(await mov.conferir(), []);
  });
});
