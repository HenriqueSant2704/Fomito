// Visão geral e Relatórios redesenhados (07/12, decisão do dono): as telas rodam num contexto com o mínimo do painel.
//   • Visão geral: o período lembrado (e o do gráfico antigo convertido), a faixa "Agora" e os alertas só para quem vê a
//     tela de destino, a variação (no tempo de preparo, subir é ruim) e a linha Caixas com a conta da página Caixas.
//   • Relatórios: o filtro salvo das 9 abas antigas vira o das 4 novas; o período anterior do mesmo tamanho; os relatórios
//     que cada aba pede; o Exportar de cada aba; a mesma janela de detalhe em todas.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ler = (arq) => fs.readFileSync(path.join(__dirname, '..', 'public', arq), 'utf8');
const diaLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function contexto({ permissoes = [], telas = [], estado = {}, pedidos = [], abertas = [], guardado = {} } = {}) {
  const ctx = {
    console, Date, Math, JSON, URLSearchParams, setInterval() {}, setTimeout,
    document: { addEventListener() {}, activeElement: null, querySelector: () => null, querySelectorAll: () => [], visibilityState: 'visible' },
    localStorage: { getItem: (k) => guardado[k] ?? null, setItem: (k, v) => { guardado[k] = String(v); } },
    usuarioLogado: { usuario: 'ana', nome: 'Ana' },
    pode: (k) => permissoes.includes(k),
    podeVer: (s) => telas.includes(s),
    icone: (n) => `[${n}]`,
    moeda: (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`,
    moedaC: (c) => `R$ ${(Number(c) / 100).toFixed(2).replace('.', ',')}`,
    diaCurtoFin: (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`, diaLocal, diaHoje: () => diaLocal(new Date()),
    dataInteira: (iso) => iso.split('-').reverse().join('/'),
    finEsc: (t) => String(t ?? '').replace(/</g, '&lt;'), iniciais: (n) => String(n).slice(0, 2).toUpperCase(),
    lerPedidos: () => pedidos, colunas: [{ id: 'novo' }, { id: 'preparo' }, { id: 'pronto' }, { id: 'pagamento' }, { id: 'concluido' }],
    rodadasDaColuna: () => [],
    cego: () => !permissoes.includes('caixa.saldos'),
    /* A conta da página Caixas (caixa.js): o dinheiro nas gavetas e bolsas; o saldo inteiro nas contas */
    saldoMostrado: (k) => (k.tipo === 'dinheiro_fisico' ? k.saldos.dinheiro : k.saldo),
    fin: { contas: { contas: [] } }, finContas: () => [], finConta: () => null,
    $: () => null, abrirSecao() {}, toast() {},
    Fomito: {
      esc: (t) => String(t ?? '').replace(/</g, '&lt;'),
      estado, clientes: { lista: () => [] },
      comandas: { abertas: () => abertas, fechadas: () => [], totalMesas: () => 12, mesaTexto: (m) => `Mesa ${String(m).padStart(2, '0')}` },
    },
    guardado,
  };
  vm.createContext(ctx);
  /* Os componentes comuns de verdade (compartilhado/js/utils.js): o menu Exportar, o vazio e o carregando */
  ctx.Fomito.icone = (n) => `[${n}]`;
  const utils = ler('compartilhado/js/utils.js');
  for (const nome of ['menuExportar', 'vazio', 'carregando']) {
    const ini = utils.indexOf(`Fomito.${nome} = `);
    const fim = utils.indexOf(String.fromCharCode(10), utils.indexOf({ menuExportar: '</details>`;', vazio: '</div>`;', carregando: '</p>`;' }[nome], ini));
    vm.runInContext(utils.slice(ini, fim), ctx);
  }
  return ctx;
}
const rodar = (ctx, arquivo) => vm.runInContext(ler(arquivo), ctx, { filename: arquivo });
const valor = (ctx, codigo) => JSON.parse(vm.runInContext(`JSON.stringify(${codigo})`, ctx));

test('Visão geral: o período fica lembrado por pessoa; o do gráfico antigo vira o período da tela', () => {
  const ctx = contexto({ guardado: { 'fomito.periodoGrafico': 'semana' } });
  rodar(ctx, 'painel/visao-geral.js');
  assert.equal(valor(ctx, 'gostosVg().periodo'), '7dias');
  vm.runInContext('mudarGostosVg({ periodo: "30dias", mais: "valor" })', ctx);
  assert.deepEqual(JSON.parse(ctx.guardado['fomito.visaoGeral.ana']), { periodo: '30dias', mais: 'valor' });
  const outro = contexto({ guardado: { 'fomito.visaoGeral.ana': JSON.stringify({ periodo: 'xyz' }) } });
  rodar(outro, 'painel/visao-geral.js');
  assert.equal(valor(outro, 'gostosVg().periodo'), 'hoje', 'período que não existe volta para Hoje');
});

test('Visão geral › Agora: cada item só para quem vê a tela de destino; os alertas só quando existem', () => {
  const agora = Date.now();
  const pedidos = [
    { num: 1, status: 'novo', criadoEm: agora - 4 * 60000, modo: 'entrega' },
    { num: 2, status: 'preparo', aceitoEm: agora - 10 * 60000, criadoEm: agora - 12 * 60000, modo: 'local' },
    { num: 3, status: 'pronto', modo: 'entrega' }, { num: 4, status: 'pronto', modo: 'local' },
    { num: 5, status: 'rota', modo: 'entrega', motoboy: 'Zé' },
  ];
  const abertas = [{ mesa: 7, pediuConta: true, contaPedidaEm: agora - 2 * 60000, rodadas: [] }, { mesa: 2, pediuConta: false, rodadas: [] }];
  const hoje = diaLocal(new Date());
  const ontem = diaLocal(new Date(Date.now() - 86400000));
  const estado = {
    caixa: { turno: { hoje }, novo: { caixas: [
      { id: 1, nome: 'Gaveta', tipo: 'dinheiro_fisico', saldo: 15000, saldos: { dinheiro: 12000, pix: 3000 }, sessao: { dia: hoje } },
      { id: 2, nome: 'Caixa do motoboy', tipo: 'entregador', saldo: 2000, saldos: { dinheiro: 2000 }, sessao: { dia: ontem } },
      { id: 3, nome: 'Banco', tipo: 'conta_bancaria', saldo: 50000, saldos: { pix: 50000 } },
    ] } },
  };
  /* Tudo liberado */
  const tudo = contexto({ permissoes: ['caixa.saldos'], telas: ['pedidos', 'comandas', 'convenios', 'caixa'], estado, pedidos, abertas });
  rodar(tudo, 'painel/visao-geral.js');
  const itens = valor(tudo, 'itensAgoraVg()');
  assert.deepEqual(itens.map((x) => [x.id, x.n]), [['novo', 1], ['preparo', 1], ['pronto', 2], ['rota', 1], ['mesas', 2], ['contas', 1]]);
  assert.equal(itens[0].sub, 'mais antigo há 4 min');
  assert.equal(itens[1].sub, 'média de 10 min');
  assert.equal(itens[2].sub, '1 entrega · 1 retirada');
  assert.equal(itens[3].sub, 'com Zé');
  assert.equal(itens[4].sub, 'de 12 mesas');
  assert.equal(itens[5].sub, 'Mesa 07 · há 2 min');
  assert.deepEqual(itens.map((x) => x.ir), ['pedidos:novo', 'pedidos:preparo', 'pedidos:pronto', 'pedidos:pronto', 'comandas', 'comandas']);
  vm.runInContext('vg.dados = { convenios: { qtd: 2, valor: 18450 } }', tudo);
  const alertas = valor(tudo, 'alertasVg()');
  /* A conta pedida fica só na faixa (item "Contas pedidas"), não também no alerta (revisão de 07/12) */
  assert.deepEqual(alertas.map((a) => a.texto), ['2 convênios com fechamento chegou · R$ 184,50', 'Caixa do motoboy aberto desde ontem']);
  assert.deepEqual(alertas.map((a) => a.ir), ['convenios', 'caixa']);
  /* Só Pedidos: sem as mesas, sem os alertas de convênio, caixa e conta */
  const soPedidos = contexto({ telas: ['pedidos'], estado, pedidos, abertas });
  rodar(soPedidos, 'painel/visao-geral.js');
  vm.runInContext('vg.dados = { convenios: { qtd: 2, valor: 18450 } }', soPedidos);
  assert.deepEqual(valor(soPedidos, 'itensAgoraVg().map((x) => x.id)'), ['novo', 'preparo', 'pronto', 'rota']);
  assert.deepEqual(valor(soPedidos, 'alertasVg()'), []);
  /* Sem nada: a faixa nem aparece */
  const nada = contexto({ estado, pedidos, abertas });
  rodar(nada, 'painel/visao-geral.js');
  assert.equal(vm.runInContext('faixaAgoraVg()', nada), '');
  /* Sem convênio vencido: sem o alerta */
  vm.runInContext('vg.dados = { convenios: { qtd: 0, valor: 0 } }', tudo);
  assert.ok(!valor(tudo, 'alertasVg()').some((a) => a.ir === 'convenios'));
});

test('Visão geral: variação (no tempo de preparo, subir é ruim) e a linha Caixas pelas regras da página Caixas', () => {
  const estado = { caixa: { novo: { caixas: [
    { id: 1, nome: 'Gaveta', tipo: 'dinheiro_fisico', saldo: 15000, saldos: { dinheiro: 12000, pix: 3000 } },
    { id: 3, nome: 'Banco', tipo: 'conta_bancaria', saldo: 50000, saldos: { pix: 50000 } },
  ] } } };
  const ctx = contexto({ permissoes: ['caixa.saldos'], telas: ['caixa'], estado });
  rodar(ctx, 'painel/visao-geral.js');
  assert.match(vm.runInContext('variacaoVg(112, 100)', ctx), /vg-var--bom">▲ 12%/);
  assert.match(vm.runInContext('variacaoVg(90, 100)', ctx), /vg-var--ruim">▼ 10%/);
  assert.match(vm.runInContext('variacaoVg(18, 15, { menorMelhor: true, minutos: true })', ctx), /vg-var--ruim">▲ 3 min/);
  assert.match(vm.runInContext('variacaoVg(12, 15, { menorMelhor: true, minutos: true })', ctx), /vg-var--bom">▼ 3 min/);
  assert.match(vm.runInContext('variacaoVg(10, 0)', ctx), /title="Sem vendas no período de comparação">—/);
  const linha = vm.runInContext('linhaCaixasVg()', ctx);
  assert.match(linha, /Gaveta<\/span> <b class="num ">R\$ 120,00/, 'a gaveta mostra o dinheiro, como a página Caixas (não os R$ 150,00 do saldo inteiro)');
  assert.match(linha, /Banco<\/span> <b class="num ">R\$ 500,00/);
  assert.match(linha, /data-vg-ir="caixa">abrir Caixas/);
  /* Sem "Ver saldos": a linha não aparece */
  const cego = contexto({ telas: ['caixa'], estado });
  rodar(cego, 'painel/visao-geral.js');
  assert.equal(vm.runInContext('linhaCaixasVg()', cego), '');
  /* O código usa a função da página Caixas e não tem mais "Últimos pedidos" */
  const fonte = ler('painel/visao-geral.js');
  assert.match(fonte, /reaisVg\(saldoMostrado\(k\)\)/);
  assert.doesNotMatch(fonte, /<h3>Últimos pedidos/);
});

test('Relatórios: o filtro das 9 abas antigas vira o das 4 novas (e fica salvo assim)', () => {
  const casos = {
    categorias: ['caixa', 'categorias'], diario: ['caixa', 'diario'], saldos: ['caixa', 'saldos'], sessoes: ['caixa', 'sessoes'],
    formas: ['vendas', 'diario'], descontos: ['vendas', 'diario'], receber: ['receber', 'diario'], servico: ['equipe', 'diario'],
  };
  for (const [antiga, [aba, sub]] of Object.entries(casos)) {
    const guardado = { 'fomito.filtroRel.ana': JSON.stringify({ aba: antiga, periodo: 'mes_anterior', caixas: '', ignorarRepasses: false, visao: 'mes' }) };
    const ctx = contexto({ permissoes: ['tela.relatorios', 'caixa.saldos'], guardado });
    rodar(ctx, 'painel/relatorios.js');
    const f = valor(ctx, 'filtroRel()');
    assert.deepEqual([f.aba, f.sub, f.v], [aba, sub, 2], antiga);
    assert.equal(f.periodo, 'mes_anterior', 'o período continua');
    assert.equal(f.ignorarRepasses, false, 'as outras escolhas continuam');
    assert.equal(f.visao, 'mes');
    assert.equal(JSON.parse(guardado['fomito.filtroRel.ana']).v, 2, 'salvo já convertido');
  }
  /* "Ontem" não é mais um chip: vira "Hoje" (revisão de 07/12: uma data fixa ficaria presa no dia da conversão) */
  const ctx = contexto({ guardado: { 'fomito.filtroRel.ana': JSON.stringify({ aba: 'formas', periodo: 'ontem' }) } });
  rodar(ctx, 'painel/relatorios.js');
  assert.deepEqual(valor(ctx, '[filtroRel().periodo, filtroRel().de, filtroRel().ate]'), ['hoje', '', '']);
  /* O filtro novo (v: 2) fica como está */
  const novo = contexto({ guardado: { 'fomito.filtroRel.ana': JSON.stringify({ v: 2, aba: 'equipe', periodo: '7dias', comparar: true }) } });
  rodar(novo, 'painel/relatorios.js');
  assert.deepEqual(valor(novo, '[filtroRel().aba, filtroRel().periodo, filtroRel().comparar]'), ['equipe', '7dias', true]);
});

test('Relatórios: cada aba pede os seus relatórios; o período anterior tem o mesmo tamanho; Exportar por aba', () => {
  const ctx = contexto({ permissoes: ['tela.relatorios', 'caixa.saldos', 'exportar'] });
  rodar(ctx, 'painel/relatorios.js');
  const pede = (aba, sub = 'diario') => { vm.runInContext(`Object.assign(filtroRel(), { aba: "${aba}", sub: "${sub}" })`, ctx); return valor(ctx, 'relatoriosDaAba()'); };
  assert.deepEqual(pede('vendas'), [['vendas', 'vendas', true], ['descontos', 'descontos', false]]);
  assert.deepEqual(pede('caixa'), [['diario', 'diario', true]]);
  assert.deepEqual(pede('caixa', 'sessoes'), [['diario', 'diario', true], ['sessoes', 'sessoes', false]]);
  assert.deepEqual(pede('receber'), [['receber', 'receber', false]]);
  assert.deepEqual(pede('equipe'), [['servico', 'servico', true], ['equipe', 'equipe', true]]);
  assert.deepEqual(valor(ctx, 'periodoAnteriorRel({ de: "2026-12-01", ate: "2026-12-07" })'), { de: '2026-11-24', ate: '2026-11-30' });
  assert.deepEqual(valor(ctx, 'periodoAnteriorRel({ de: "2026-11-01", ate: "2026-11-30" })'), { de: '2026-10-02', ate: '2026-10-31' });
  assert.deepEqual(valor(ctx, 'periodoAnteriorRel({ de: "2026-12-07", ate: "2026-12-07" })'), { de: '2026-12-06', ate: '2026-12-06' });
  /* A consulta do anterior vai com as datas; a dos caixas e do repasse, igual */
  vm.runInContext('Object.assign(filtroRel(), { periodo: "mes", ignorarRepasses: true })', ctx);
  assert.equal(vm.runInContext('consultaRel("diario", { de: "2026-11-24", ate: "2026-11-30" })', ctx), 'periodo=personalizado&de=2026-11-24&ate=2026-11-30&ignorarRepasses=1');
  assert.equal(vm.runInContext('consultaRel("vendas")', ctx), 'periodo=mes');
  /* Exportar: o mesmo menu de Movimentações, um par CSV/PDF por relatório da aba */
  vm.runInContext('Object.assign(filtroRel(), { aba: "vendas" })', ctx);
  const menu = vm.runInContext('exportarRel()', ctx);
  /* O componente comum (Fomito.menuExportar), com um título por relatório */
  assert.match(menu, /<span class="rl-exportar"><details class="menu-exportar">/);
  assert.match(menu, /<span class="menu-exportar__titulo">Vendas<\/span>/);
  for (const tipo of ['vendas', 'descontos']) {
    assert.match(menu, new RegExp(`/api/financeiro/relatorios/${tipo}/exportar\\?formato=csv`));
    assert.match(menu, new RegExp(`/api/financeiro/relatorios/${tipo}/exportar\\?formato=pdf`));
  }
  vm.runInContext('Object.assign(filtroRel(), { aba: "caixa" })', ctx);
  assert.deepEqual(valor(ctx, 'exportaveisRel().map(([t]) => t)'), ['diario', 'categorias', 'formas', 'saldos', 'sessoes']);
  /* Sem "Exportar": sem o menu */
  const sem = contexto({ permissoes: ['tela.relatorios', 'caixa.saldos'] });
  rodar(sem, 'painel/relatorios.js');
  assert.equal(vm.runInContext('exportarRel()', sem), '');
});

test('Relatórios: o detalhe de forma, categoria, dia, garçom e pessoa abre na mesma janela lateral', () => {
  const fonte = ler('painel/relatorios.js');
  for (const tipo of ['forma', 'categoria', 'dia', 'garcom', 'pessoa']) assert.match(fonte, new RegExp(`data-detalhe-rel="${tipo}"`), tipo);
  assert.equal((fonte.match(/sobreposicao sobreposicao--lado/g) || []).length, 1, 'uma janela só (abrirDetalheRel)');
  assert.match(fonte, /if \(detalhe\) \{ rel\.origemDetalhe = detalhe; return detalheRel\(detalhe\.dataset\.detalheRel, detalhe\.dataset\.valor\); \}/);
  /* Revisão de 07/12: linhas e barras pelo teclado (tabindex e Enter), o foco preso na folha e de volta a quem abriu */
  assert.equal((fonte.match(/<tr class="linha-clicavel" data-detalhe-rel=/g) || []).length, 0, 'toda linha de detalhe tem tabindex');
  assert.equal((fonte.match(/<tr class="linha-clicavel" tabindex="0" data-detalhe-rel=/g) || []).length, 4);
  assert.match(fonte, /<rect class="rl-barra .{0,60} tabindex="0" role="button" data-detalhe-rel="dia"/);
  assert.match(fonte, /\[data-secao="relatorios"\]\.secao \[data-detalhe-rel\]'\);/, 'Enter abre o detalhe da linha ou da barra');
  const abrir = fonte.slice(fonte.indexOf('function abrirDetalheRel'), fonte.indexOf('const horaRel'));
  assert.match(abrir, /Fomito\.prenderFoco\(e, folha\)/, 'Tab fica dentro da folha');
  assert.match(abrir, /volta\?\.focus\(\)/, 'ao fechar, o foco volta para a linha ou a barra');
  assert.doesNotMatch(abrir, /style="/, 'sem style fixo na folha');
});

test('padrão de design: sem cor em hex no código novo; filtros em chip-forma', () => {
  for (const arq of ['painel/visao-geral.js', 'painel/relatorios.js']) assert.doesNotMatch(ler(arq), /#[0-9A-Fa-f]{6}\b|#[0-9A-Fa-f]{3}\b(?![\w-])/, arq);
  const css = ler('painel/painel.css');
  const bloco = css.slice(css.indexOf('VISÃO GERAL (redesenho aprovado pelo dono em 07/12/2026)'));
  assert.doesNotMatch(bloco, /#[0-9A-Fa-f]{3,6}\b/, 'os blocos novos do painel.css só usam os tokens');
  assert.match(ler('painel/visao-geral.js'), /class="chip-forma \$\{g\.periodo === id \? "ativo" : ""\}"/);
  assert.match(ler('painel/relatorios.js'), /class="chip-forma \$\{f\.periodo === id \? "ativo" : ""\}"/);
});
