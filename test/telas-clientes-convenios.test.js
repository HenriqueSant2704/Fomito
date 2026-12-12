// Telas Clientes e Convênios (07/12/2026, pedido do dono).
//   • Mensagem automática adiada: a trava do servidor (src/reativacao.js › REATIVACAO_AUTOMATICA) segura a rodada de hora em hora.
//   • "Fechamento chegou" (src/convenio-fechamento.js): o último dia de fechamento e o que ainda está em aberto de compras
//     feitas até esse dia (os pagamentos abatem as compras mais antigas primeiro); o GET /convenios traz os campos.
//   • Relatórios › Clientes (o ranking que era o pódio): só para quem também vê Clientes (a lista de clientes não chega
//     a quem tem só Relatórios); a aba lembrada volta para a primeira quando a permissão sai.
//   • Clientes: abas Clientes e Reativar, ordem pelo título da coluna ("Há mais tempo sem pedir" continua), o cartão
//     "Mensagem automática" fora da tela, o envio manual com clientes.reativacao.
//   • Convênios: filtros rápidos com contagem, "Em aberto nos convênios" e os botões por permissão.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { zerar, pular } = require('./ajuda-banco');

const ler = (rel) => fs.readFileSync(path.join(__dirname, '..', 'public', rel), 'utf8');
const { ultimoFechamento, situacaoFechamento } = require('../src/convenio-fechamento');
test.after(() => { if (!pular) return require('../src/db').pool.end(); });

/* Um momento no fuso da loja: "2026-12-07 12:00" → Date */
const em = (t) => new Date(`${t.replace(' ', 'T')}:00-03:00`);

test('fechamento: o último dia de fechamento até hoje', () => {
  assert.equal(ultimoFechamento(5, '2026-12-07'), '2026-12-05', 'exemplo do dono: dia 5, hoje 07/12');
  assert.equal(ultimoFechamento(5, '2026-12-05'), '2026-12-05', 'no próprio dia já conta');
  assert.equal(ultimoFechamento(5, '2026-12-04'), '2026-11-05', 'antes do dia: o do mês anterior');
  assert.equal(ultimoFechamento(10, '2026-01-03'), '2025-12-10', 'janeiro volta para dezembro do ano anterior');
  assert.equal(ultimoFechamento(28, '2026-03-01'), '2026-02-28');
  assert.equal(ultimoFechamento(undefined, '2026-12-07'), '2026-12-01', 'sem dia: 1, como na tela');
});

test('fechamento: em aberto de compras até o último fechamento (pagamentos abatem as mais antigas)', () => {
  const agora = em('2026-12-07 12:00');
  /* Exemplo do dono: fechamento dia 5, hoje 07/12 → compras até 05/12 ainda em aberto */
  const compras = [
    { em: em('2026-11-20 12:00').getTime(), valor: 30 },
    { em: em('2026-12-05 23:30').getTime(), valor: 20 }, // 23:30 do dia 5 ainda entra
    { em: em('2026-12-06 00:10').getTime(), valor: 50 }, // 00:10 do dia 6 fica para o próximo fechamento
  ];
  let r = situacaoFechamento({ compras, pagos: [] }, 5, agora);
  assert.deepEqual(r, { ultimoFechamento: '2026-12-05', vencido: 50, abertoDesde: compras[0].em });

  /* Pagou 40 (30 + 10 de desconto): quita a compra de 20/11 e 10 da de 05/12 */
  r = situacaoFechamento({ compras, pagos: [{ em: em('2026-12-06 10:00').getTime(), valor: 30, desconto: 10 }] }, 5, agora);
  assert.equal(r.vencido, 10);
  assert.equal(r.abertoDesde, compras[1].em, 'a mais antiga ainda em aberto é a de 05/12');

  /* Pagou tudo até o fechamento: o fechamento não "chegou", mesmo devendo a compra do dia 6 */
  r = situacaoFechamento({ compras, pagos: [{ em: agora.getTime(), valor: 50 }] }, 5, agora);
  assert.equal(r.vencido, 0);
  assert.equal(r.abertoDesde, compras[2].em);

  /* Antes do dia 5 de dezembro: o fechamento que vale é o de 05/11 */
  r = situacaoFechamento({ compras, pagos: [] }, 5, em('2026-12-04 09:00'));
  assert.equal(r.ultimoFechamento, '2026-11-05');
  assert.equal(r.vencido, 0, 'nenhuma compra até 05/11');

  /* Sem compras e pagamento a mais não deixam o valor negativo */
  assert.deepEqual(situacaoFechamento({ compras: [], pagos: [] }, 5, agora), { ultimoFechamento: '2026-12-05', vencido: 0, abertoDesde: null });
  assert.equal(situacaoFechamento({ compras: compras.slice(0, 1), pagos: [{ em: 0, valor: 100 }] }, 5, agora).vencido, 0);
});

test('GET /convenios traz ultimoFechamento, vencido e abertoDesde', { skip: pular }, async (t) => {
  const db = await zerar();
  const s = require('../src/servicos');
  await db.query("DELETE FROM clientes WHERE telefone IN ('17990000001', '17990000002')");
  /* Dia de fechamento diferente de hoje: o último fechamento fica antes de hoje e a compra de agora fica depois dele */
  const hoje = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', day: '2-digit' }).format(new Date()));
  const dia = (hoje % 28) + 1;
  const conv = (empresa) => ({ ativo: true, cpf: '52998224725', empresa, limite: 0, diaFechamento: dia, desde: Date.now() });
  await db.query('INSERT INTO clientes (telefone, nome, convenio) VALUES ($1, $2, $3), ($4, $5, $6)',
    ['17990000001', 'Ana Fechamento', conv('Metalúrgica'), '17990000002', 'Bruno Em Dia', conv('')]);
  const antiga = new Date(Date.now() - 40 * 864e5); // antes do último fechamento (ele tem no máximo 31 dias)
  const pedido = (tel, total, quando) => db.query(
    "INSERT INTO pedidos (modo, status, telefone, dados, total, criado_em) VALUES ('retirada', 'concluido', $1, $2, $3, $4)",
    [tel, { pag: 'convenio', modo: 'retirada', itens: [] }, total, quando]);
  for (const tel of ['17990000001', '17990000002']) { await pedido(tel, 30, antiga); await pedido(tel, 50, new Date()); }
  await db.query("INSERT INTO convenio_pagamentos (telefone, valor, forma, por) VALUES ('17990000001', 10, 'dinheiro', 'Teste'), ('17990000002', 30, 'pix', 'Teste')");

  const lista = await s.listarConvenios();
  const ana = lista.find((c) => c.telefone === '17990000001');
  const bruno = lista.find((c) => c.telefone === '17990000002');
  assert.match(ana.ultimoFechamento, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(Number(ana.ultimoFechamento.slice(8)), dia);
  assert.equal(ana.devido, 70);
  assert.equal(ana.vencido, 20, 'deve 20 da compra de antes do fechamento: fechamento chegou');
  assert.equal(ana.abertoDesde, antiga.getTime());
  assert.equal(bruno.devido, 50);
  assert.equal(bruno.vencido, 0, 'pagou o que era de antes do fechamento');
  assert.ok(bruno.abertoDesde > antiga.getTime());
  assert.equal('cpf' in ana, false, 'o CPF continua fora da lista');
});

/* ---------- Telas (sem navegador): os arquivos rodam num contexto com o mínimo do painel ---------- */
function contexto({ permissoes = [], clientes = [] } = {}) {
  const guardado = {};
  const ctx = {
    console,
    document: { addEventListener() {}, activeElement: null },
    localStorage: { getItem: (k) => guardado[k] ?? null, setItem: (k, v) => { guardado[k] = String(v); } },
    usuarioLogado: { usuario: 'ana', nome: 'Ana' },
    pode: (k) => permissoes.includes(k),
    icone: (n) => `[${n}]`,
    moeda: (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`,
    iniciais: (n) => String(n).slice(0, 2).toUpperCase(),
    toast() {},
    Fomito: {
      paraBusca: (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(),
      clientes: { lista: () => clientes, soDigitos: (t) => String(t || '').replace(/\D/g, ''), formatarTelefone: (t) => String(t) },
      config: { ler: () => ({ marca: { nome: 'Fomito' }, clientes: {} }) },
    },
    guardado,
  };
  ctx.finEsc = (t) => String(t ?? '').replace(/</g, '&lt;');
  ctx.diaLocal = (d) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  return vm.createContext(ctx);
}
const rodar = (ctx, arquivo) => vm.runInContext(ler(arquivo), ctx, { filename: arquivo });
const avaliar = (ctx, codigo) => vm.runInContext(codigo, ctx);
/* Valores de outro contexto (vm) passam por JSON para o deepEqual comparar só o conteúdo */
const valor = (ctx, codigo) => JSON.parse(vm.runInContext(`JSON.stringify(${codigo})`, ctx));

const CLIENTES = [
  { telefone: '1', nome: 'Ana', segmento: 'fiel', pedidos: 9, gasto: 300, ticket: 33.3, ultimoTs: 5000, ultimo: 'Hoje', diasSem: 0, ultimos60: 9, convenio: { ativo: true } },
  { telefone: '2', nome: 'Bruno', segmento: 'sumido', pedidos: 2, gasto: 500, ticket: 250, ultimoTs: 1000, ultimo: 'Há 90 dias', diasSem: 90, ultimos60: 0 },
  { telefone: '3', nome: 'Carla', segmento: 'sem', pedidos: 0, gasto: 0, ticket: 0, ultimoTs: null, ultimo: '-', diasSem: null, ultimos60: 0 },
  { telefone: '4', nome: 'Davi', segmento: 'risco', pedidos: 4, gasto: 120, ticket: 30, ultimoTs: 3000, ultimo: 'Há 20 dias', diasSem: 20, ultimos60: 1 },
];

test('Relatórios › Vendas › Clientes: o ranking só aparece para quem vê Clientes', () => {
  /* Só Relatórios: a lista de clientes não vem do servidor, então a opção Clientes de "O que mais vendeu" não aparece */
  const so = contexto({ permissoes: ['tela.relatorios', 'caixa.saldos'], clientes: CLIENTES });
  rodar(so, 'painel/relatorios.js');
  assert.equal(avaliar(so, 'relMaisOpcoes().some(([id]) => id === "clientes")'), false);
  /* O filtro salvo da aba antiga Clientes vira Vendas › Clientes; sem a permissão, volta para Categorias */
  so.localStorage.setItem('fomito.filtroRel.ana', JSON.stringify({ aba: 'clientes' }));
  assert.equal(avaliar(so, 'abaRelValida()'), 'vendas');
  assert.equal(avaliar(so, 'filtroRel().mais'), 'categorias', 'a opção lembrada sem permissão volta para a primeira');

  const com = contexto({ permissoes: ['tela.relatorios', 'caixa.saldos', 'tela.clientes'], clientes: CLIENTES });
  rodar(com, 'painel/relatorios.js');
  assert.equal(avaliar(com, 'relMaisOpcoes().some(([id]) => id === "clientes")'), true);
  /* Redesenho de 07/12: as quatro abas que são perguntas */
  assert.deepEqual(valor(com, 'relAbas().map(([, nome]) => nome)'), ['Vendas', 'Caixa', 'A receber', 'Equipe']);
  com.localStorage.setItem('fomito.filtroRel.ana', JSON.stringify({ aba: 'clientes' }));
  assert.equal(avaliar(com, 'abaRelValida()'), 'vendas');
  assert.equal(avaliar(com, 'filtroRel().mais'), 'clientes');
  /* Os 5 primeiros de cada critério (só quem tem valor) */
  assert.deepEqual(valor(com, 'topClientesRel(Fomito.clientes.lista(), "gasto").map((c) => c.nome)'), ['Bruno', 'Ana', 'Davi']);
  assert.deepEqual(valor(com, 'topClientesRel(Fomito.clientes.lista(), "pedidos").map((c) => c.nome)'), ['Ana', 'Davi', 'Bruno']);
  assert.deepEqual(valor(com, 'topClientesRel(Fomito.clientes.lista(), "frequencia").map((c) => c.nome)'), ['Ana', 'Davi']);
  const html = avaliar(com, 'relClientes()');
  assert.match(html, /Ranking dos clientes/);
  assert.match(html, /data-ranking-rel="gasto"/);
  assert.match(html, /data-cliente-rel="2"/);
  /* O ranking não vai ao servidor (vem de Fomito.clientes.lista) e abre a ficha só para quem vê Clientes */
  const fonte = ler('painel/relatorios.js');
  assert.match(fonte, /const top = topClientesRel\(Fomito\.clientes\.lista\(\), criterio\);/);
  assert.match(fonte, /if \(cliente && relVeClientes\(\)\) return abrirCliente/);
  /* Quem vê Relatórios sem os saldos não recebe valores; o ranking (sem caixa) continua para quem vê Clientes */
  assert.match(fonte, /Seu acesso não permite ver os valores dos relatórios/);
  assert.match(fonte, /if \(faltaData\(\) \|\| !relVeValores\(\)\) \{ rel\.dados = null; return; \}/);
  /* O motivo: o servidor só manda a lista de clientes a quem tem Clientes, Frente de caixa ou Pedidos */
  /* 07/12 (perfil Cozinha): Pedidos só traz os clientes com "Ver valores dos pedidos" */
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'src', 'estado.js'), 'utf8'), /ve\('tela\.clientes', 'tela\.frente'\) \|\| \(valores && ve\('tela\.pedidos'\)\) \? clientesComResumo\(\) : vazio\(\[\]\),/); // velocidade (07/12): junto com as outras consultas
});

test('Clientes: abas, ordem pelo título da coluna, sem pódio e sem a mensagem automática', () => {
  const ctx = contexto({ permissoes: ['tela.clientes'], clientes: CLIENTES });
  rodar(ctx, 'painel/clientes.js');
  const nomes = (ordem, sentido) => valor(ctx, `ordenarClientes(Fomito.clientes.lista(), "${ordem}", "${sentido}").map((c) => c.nome)`);
  assert.deepEqual(nomes('gasto', 'desc'), ['Bruno', 'Ana', 'Davi', 'Carla']);
  assert.deepEqual(nomes('ultimo', 'desc'), ['Ana', 'Davi', 'Bruno', 'Carla'], 'pedido mais recente; quem nunca pediu no fim');
  assert.deepEqual(nomes('ultimo', 'asc'), ['Bruno', 'Davi', 'Ana', 'Carla'], '"Há mais tempo sem pedir" continua (Último pedido para cima)');
  assert.deepEqual(nomes('ticket', 'desc'), ['Bruno', 'Ana', 'Davi', 'Carla']);
  assert.deepEqual(nomes('nome', 'asc'), ['Ana', 'Bruno', 'Carla', 'Davi']);
  assert.equal(avaliar(ctx, 'COLUNAS_CLIENTES.ultimo.textos.asc'), 'Há mais tempo sem pedir');
  /* Os números do topo */
  assert.deepEqual(valor(ctx, 'numerosClientes(Fomito.clientes.lista())'), { clientes: 4, ativos: 2, ticket: 920 / 15, reativar: 2 });
  /* A aba e a ordem ficam lembradas; a ordem antiga do <select> ("sumidos") vira Último pedido para cima */
  ctx.localStorage.setItem('fomito.filtroClientes.ana', JSON.stringify({ aba: 'reativar', ordem: 'sumidos' }));
  assert.deepEqual(valor(ctx, '(filtroCliAtual = null, filtroCli())'), { aba: 'reativar', segmento: 'todos', ordem: 'ultimo', sentido: 'asc' });
  ctx.localStorage.setItem('fomito.filtroClientes.ana', JSON.stringify({ aba: 'outra', ordem: 'xx' }));
  assert.deepEqual(valor(ctx, '(filtroCliAtual = null, filtroCli())'), { aba: 'clientes', segmento: 'todos', ordem: 'gasto', sentido: 'desc' });
  /* Tabela: colunas, título que ordena, "Novo cliente" e sem a frase da dica embaixo das pílulas */
  const lista = avaliar(ctx, 'blocoListaClientes(Fomito.clientes.lista())');
  for (const t of ['Cliente', 'Pedidos', 'Ticket médio', 'Último pedido', 'Gasto total']) assert.ok(lista.includes(`>${t}`), t);
  assert.match(lista, /data-ordem-cli="ultimo"/);
  assert.match(lista, /data-novo-cliente/);
  assert.match(lista, /data-segmento="convenio"/);
  assert.doesNotMatch(lista, /<p class="pequeno suave"/, 'a dica do segmento fica só no title');
  /* Pódio fora da página */
  const fonte = ler('painel/clientes.js');
  assert.doesNotMatch(fonte, /hero-ranking|podio|blocoRanking/);
  /* Reativar: o cartão "Mensagem automática" fica fora da tela (constante para religar); o envio segue a permissão */
  assert.match(fonte, /const MOSTRAR_MENSAGEM_AUTOMATICA = false;/);
  const semPermissao = avaliar(ctx, 'blocoSumidos(Fomito.clientes.lista())');
  assert.doesNotMatch(semPermissao, /Mensagem automática/);
  assert.doesNotMatch(semPermissao, /data-enviar-selecionados/, 'sem clientes.reativacao: sem o botão de envio');
  const com = contexto({ permissoes: ['tela.clientes', 'clientes.reativacao'], clientes: CLIENTES });
  rodar(com, 'painel/clientes.js');
  const comPermissao = avaliar(com, 'blocoSumidos(Fomito.clientes.lista())');
  /* 11/12 (decisão do Miguel): o envio para clientes sumidos foi cancelado; MOSTRAR_ENVIO_SUMIDOS religa o botão */
  assert.match(fonte, /const MOSTRAR_ENVIO_SUMIDOS = false;/);
  assert.doesNotMatch(comPermissao, /data-enviar-selecionados/, 'mesmo com a permissão, sem o botão de envio');
  const comBotao = contexto({ permissoes: ['tela.clientes', 'clientes.reativacao'], clientes: CLIENTES });
  vm.runInContext(fonte.replace('const MOSTRAR_ENVIO_SUMIDOS = false;', 'const MOSTRAR_ENVIO_SUMIDOS = true;'), comBotao);
  assert.match(avaliar(comBotao, 'blocoSumidos(Fomito.clientes.lista())'), /data-enviar-selecionados/, 'a constante religa o botão');
  assert.doesNotMatch(comPermissao, /Mensagem automática/, 'mesmo com a permissão, o cartão não aparece');
  const religado = contexto({ permissoes: ['tela.clientes', 'clientes.reativacao'], clientes: CLIENTES });
  vm.runInContext(fonte.replace('const MOSTRAR_MENSAGEM_AUTOMATICA = false;', 'const MOSTRAR_MENSAGEM_AUTOMATICA = true;'), religado);
  assert.match(avaliar(religado, 'blocoSumidos(Fomito.clientes.lista())'), /Mensagem automática/, 'a constante religa o cartão');
  /* O servidor da mensagem automática continua (não foi apagado) */
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'src', 'reativacao.js')));
});

test('Convênios: filtros rápidos, números do topo e botões por permissão', () => {
  const conv = [
    { telefone: '1', nome: 'Ana', empresa: 'Metalúrgica', ativo: true, limite: 100, devido: 95, vencido: 40, ultimoFechamento: '2026-12-05', diaFechamento: 5, ultimaCompra: Date.now() },
    { telefone: '2', nome: 'Bruno', empresa: '', ativo: true, limite: 0, devido: 0, vencido: 0, ultimoFechamento: '2026-12-05', diaFechamento: 5, ultimaCompra: null },
    { telefone: '3', nome: 'Carla', empresa: '', ativo: false, limite: 0, devido: 12, vencido: 12, ultimoFechamento: '2026-12-05', diaFechamento: 5, ultimaCompra: Date.now() },
    { telefone: '4', nome: 'Davi', empresa: '', ativo: true, limite: 500, devido: 300, vencido: 0, ultimoFechamento: '2026-12-05', diaFechamento: 5, ultimaCompra: Date.now() },
  ];
  const desenhar = (permissoes, filtro = 'todos') => {
    const ctx = contexto({ permissoes });
    const secao = { innerHTML: '', hidden: false };
    ctx.$ = () => secao;
    rodar(ctx, 'painel/convenios.js');
    ctx.lista = conv;
    avaliar(ctx, `listaConvenios = lista; filtroConvenios = "${filtro}"; desenharConvenios()`);
    return { html: secao.innerHTML, ctx };
  };
  const { html, ctx } = desenhar(['tela.convenios']);
  const filtro = (id) => valor(ctx, `lista.filter(FILTROS_CONV.find(([i]) => i === "${id}")[2]).map((c) => c.nome)`);
  assert.deepEqual(filtro('saldo'), ['Ana', 'Carla', 'Davi']);
  assert.deepEqual(filtro('limite'), ['Ana'], '90% ou mais do limite');
  assert.deepEqual(filtro('fechamento'), ['Ana', 'Carla'], 'deve algo comprado até o último fechamento');
  assert.deepEqual(filtro('desativados'), ['Carla']);
  assert.deepEqual(valor(ctx, 'lista.slice().sort(ordemConvenios).map((c) => c.nome)'), ['Davi', 'Ana', 'Bruno', 'Carla'], 'ativos primeiro, depois o maior em aberto');
  /* Números do topo: "Em aberto nos convênios" (não mais "A receber") e o novo "Fechamento chegou" */
  assert.match(html, /Em aberto nos convênios/);
  assert.doesNotMatch(html, />A receber/);
  assert.match(html, /Fechamento chegou/);
  assert.match(html, /data-filtro-conv="fechamento"[^>]*>Fechamento chegou<span class="chip-forma__n">2<\/span>/);
  assert.doesNotMatch(html, /class="variacao"/, 'sem as frases pequenas embaixo dos números');
  /* Colunas e botões */
  for (const t of ['Cliente', 'Em aberto', 'Limite', 'Fechamento', 'Última compra', 'Situação']) assert.ok(html.includes(`<th${t === 'Em aberto' ? ' class="dir"' : ''}>${t}</th>`), t);
  assert.match(html, /Sem limite/);
  assert.match(html, /conv-limite--alto/, 'vermelha a partir de 90%');
  assert.equal((html.match(/data-receber-convenio=/g) || []).length, 3, '"Receber pagamento" só para quem deve');
  assert.equal((html.match(/data-extrato=/g) || []).length, 4);
  assert.doesNotMatch(html, /data-editar-convenio|data-novo-convenio/, 'sem convenios.gerenciar: sem lápis e sem "Novo convênio"');
  const gerente = desenhar(['tela.convenios', 'convenios.gerenciar'], 'desativados').html;
  assert.match(gerente, /data-novo-convenio/);
  assert.equal((gerente.match(/data-editar-convenio=/g) || []).length, 1, 'filtro Desativados: só a Carla');
});

test('mensagem automática adiada: a rodada automática não envia (trava no servidor); o envio manual também foi cancelado (11/12)', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const whatsapp = require('../src/whatsapp');
  const reativacao = require('../src/reativacao');
  /* A tela e o servidor seguem a mesma decisão do dono: as duas constantes desligadas */
  assert.equal(reativacao.REATIVACAO_AUTOMATICA, false);
  assert.match(ler('painel/clientes.js'), /const MOSTRAR_MENSAGEM_AUTOMATICA = false;/);
  /* Mesmo com a mensagem automática ligada no banco (como pode ter ficado antes de o cartão sair da tela) */
  const config = loja.obter().config;
  const antes = config.clientes;
  const enviarAntes = whatsapp.enviarTexto;
  const enviadas = [];
  whatsapp.enviarTexto = async (telefone, texto) => { enviadas.push({ telefone, texto }); };
  t.after(() => { config.clientes = antes; whatsapp.enviarTexto = enviarAntes; });
  config.clientes = { ...(antes || {}), reativacao: { ativo: true, dias: 30, intervalo: 30, texto: 'Olá, {nome}. Sentimos sua falta na {loja}.' } };
  const TEL = '17990000003';
  await db.query('DELETE FROM clientes WHERE telefone = $1', [TEL]);
  await db.query("INSERT INTO clientes (telefone, nome) VALUES ($1, 'Rita Sumida')", [TEL]);
  await db.query("INSERT INTO pedidos (modo, status, telefone, dados, total, criado_em) VALUES ('retirada', 'concluido', $1, $2, 30, now() - interval '90 days')",
    [TEL, { modo: 'retirada', itens: [] }]);
  assert.ok((await reativacao.candidatos()).some((c) => c.telefone === TEL), 'a cliente está entre os sumidos');

  const auto = await reativacao.rodar();
  assert.deepEqual({ ...auto }, { enviados: 0, faltam: 0, travada: true });
  assert.equal(enviadas.length, 0, 'a rodada de hora em hora não manda nada');

  /* 11/12 (decisão do Miguel): nem pelo botão da aba Reativar (src/whatsapp.js › SO_CONTA) */
  const cancelado = await reativacao.rodar({ manual: true, telefones: [TEL] });
  assert.equal(cancelado.enviados, 0);
  assert.equal(cancelado.travada, true);
  assert.equal(enviadas.length, 0, 'o envio manual também não manda nada');
  /* Religado (SO_CONTA = false), o envio manual volta a funcionar como antes */
  whatsapp._teste.soConta(false);
  t.after(() => whatsapp._teste.soConta(true));
  const manual = await reativacao.rodar({ manual: true, telefones: [TEL] });
  assert.equal(manual.enviados, 1, 'religado, o envio pela aba Reativar volta');
  assert.equal(enviadas.length, 1);
  assert.equal(enviadas[0].telefone, TEL);
  assert.match(enviadas[0].texto, /^Olá, Rita\./);
});
