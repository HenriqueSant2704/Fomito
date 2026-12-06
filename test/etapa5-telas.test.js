// Etapa 5 · lote 8: as telas listam as formas pelo cadastro (compartilhado/js/dados.js e caixas-receber.js), sem navegador.
//   • Fomito.formasDoCanal: só as ligadas do canal; "Pago no app" só no antecipado; sem a lista (servidor antigo), as do cardápio;
//   • Fomito.nomeForma / NOMES_FORMAS / iconeForma: o nome e o ícone pelo cadastro (também as desligadas, no histórico);
//   • caixas-receber: "Entra no caixa" para qualquer forma do cadastro (com o nome dela), e nada para o convênio.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const FORMAS = [
  { codigo: 'dinheiro', nome: 'Dinheiro', icone: 'dinheiro', tipo: 'dinheiro', grupo: 'dinheiro', canais: ['online', 'balcao', 'entrega', 'mesa'], ativa: true },
  { codigo: 'credito', nome: 'Cartão de crédito', icone: 'cartao', tipo: 'credito', grupo: 'cartao', canais: ['online', 'balcao', 'entrega', 'mesa'], ativa: false },
  { codigo: 'f90', nome: 'Crédito Stone', icone: 'cartao', tipo: 'credito', grupo: 'cartao', canais: ['balcao', 'mesa'], ativa: true },
  { codigo: 'vale', nome: 'Vale-refeição', icone: 'cartao', tipo: 'vale_refeicao', grupo: 'outros', canais: ['mesa'], ativa: true },
  { codigo: 'app', nome: 'Pago no app', icone: 'telefone', tipo: 'app', grupo: 'outros', canais: ['balcao', 'entrega'], ativa: true },
  { codigo: 'convenio', nome: 'Convênio', icone: 'conta', tipo: 'convenio', grupo: 'convenio', canais: ['online', 'balcao', 'entrega', 'mesa'], ativa: true },
];

function carregar(estado) {
  const ctx = { window: {}, console };
  ctx.window.Fomito = { estado };
  ctx.Fomito = ctx.window.Fomito;
  vm.createContext(ctx);
  for (const arq of ['dados.js', 'caixas-receber.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'compartilhado', 'js', arq), 'utf8'), ctx, { filename: arq });
  }
  ctx.Fomito.caixasReceber = ctx.window.Fomito.caixasReceber;
  return ctx.Fomito;
}
const cardapio = { produtos: [], adicionais: {}, formasPagamento: [{ id: 'dinheiro', nome: 'Dinheiro', icone: 'dinheiro', sub: '', ativa: true }, { id: 'pix', nome: 'Pix', icone: 'pix', sub: '', ativa: true }] };

test('etapa 5 · lote 8: formas por canal nas telas', () => {
  const F = carregar({ cardapio, formas: FORMAS });
  const ids = (canal, op) => F.formasDoCanal(canal, op).map((f) => f.id);
  assert.deepEqual(ids('online'), ['dinheiro'], 'crédito desligado não aparece; convênio fica de fora');
  assert.deepEqual(ids('frente'), ['dinheiro', 'f90']);
  assert.deepEqual(ids('mesa'), ['dinheiro', 'f90', 'vale']);
  assert.deepEqual(ids('entrega'), ['dinheiro']);
  assert.deepEqual(ids('entrega', { antecipado: true }), ['dinheiro', 'app'], '"Pago no app" só no antecipado');
  assert.equal(F.nomeForma('credito'), 'Cartão de crédito', 'o nome da desligada continua (histórico)');
  assert.equal(F.NOMES_FORMAS.f90, 'Crédito Stone');
  assert.equal(F.NOMES_FORMAS.convenio, 'Convênio');
  assert.equal(F.iconeForma('app'), 'telefone');
  assert.deepEqual(F.formasDoHistorico().map(([c]) => c), ['dinheiro', 'credito', 'f90', 'vale', 'app']);
  /* Servidor antigo (sem estado.formas): as formas do cardápio, como antes */
  const V = carregar({ cardapio });
  assert.deepEqual(V.formasDoCanal('mesa').map((f) => f.id), ['dinheiro', 'pix']);
});

test('etapa 5 · lote 8: "Entra no caixa" para as formas do cadastro', () => {
  const F = carregar({ cardapio, formas: FORMAS });
  const CR = F.caixasReceber;
  const lista = [
    { id: 1, nome: 'Gaveta', recebe: ['dinheiro'], usuarios: ['Ana'], formas: ['dinheiro', 'vale'], padraoDas: [] },
    { id: 2, nome: 'Stone', recebe: ['cartao'], usuarios: [], formas: ['f90'], padraoDas: ['f90'] },
  ];
  assert.match(CR.html('vale', 'Ana', 1, lista), /data-caixa-receber="1"/);
  assert.match(CR.html('f90', 'Ana', 2, lista), /data-caixa-receber="2"/);
  assert.equal(CR.html('convenio', 'Ana', null, lista), '');
  assert.match(CR.html('app', 'Ana', null, lista), /Nenhum caixa aberto recebe Pago no app/);
  assert.equal(CR.problema('vale', null, 'Ana', lista), 'Escolha o caixa que vai receber o valor.');
  assert.equal(CR.problema('app', null, 'Ana', lista), 'Nenhum caixa aberto recebe Pago no app.');
});

test('etapa 5 · lote 9: total da conta com o serviço da mesa (compartilhado/js/comandas.js)', () => {
  const ctx = { window: {}, console };
  ctx.window.Fomito = { estado: { cardapio, comandas: { abertas: [], fechadas: [] } } };
  ctx.Fomito = ctx.window.Fomito;
  vm.createContext(ctx);
  for (const arq of ['dados.js', 'comandas.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'compartilhado', 'js', arq), 'utf8'), ctx, { filename: arq });
  const C = ctx.window.Fomito.comandas;
  const conta = { rodadas: [{ itens: [{ id: 1, qtd: 2, preco: 25 }] }], servicoConta: { bp: 1000, valor: 5, aplicado: true } };
  assert.equal(C.total(conta), 50);
  assert.equal(C.totalComServico(conta), 55, 'o esperado do fechamento inclui o serviço');
  assert.equal(C.textoServico(conta.servicoConta), 'Serviço (10%)');
  assert.equal(C.totalComServico({ ...conta, servicoConta: { bp: 1000, valor: 0, aplicado: false } }), 50, 'retirado');
  assert.equal(C.totalComServico({ rodadas: conta.rodadas }), 50, 'serviço desligado na loja');
});

test('lote 9c: NOMES_FORMAS de forma vazia ou desconhecida é undefined (o "|| \'-\'" de quem lê funciona)', () => {
  const F = carregar({ cardapio, formas: FORMAS });
  assert.equal(F.NOMES_FORMAS[null], undefined, 'forma vazia não vira "null"');
  assert.equal(F.NOMES_FORMAS[undefined], undefined);
  assert.equal(F.NOMES_FORMAS.f999, undefined, 'código desconhecido');
  assert.equal(['Lançamento', 'Gás', F.NOMES_FORMAS[null]].filter(Boolean).join(' · '), 'Lançamento · Gás');
  assert.equal(F.NOMES_FORMAS.credito, 'Cartão de crédito', 'a desligada continua com o nome');
  assert.equal(F.NOMES_FORMAS.pix, 'Pix', 'fora do cadastro, a do cardápio');
  assert.equal(F.NOMES_FORMAS.convenio, 'Convênio');
  assert.equal(F.nomeForma('f999'), 'f999', 'nomeForma continua devolvendo o código');
});

test('lote 9c: cupom da conta e notinha da rodada com o serviço da mesa (compartilhado/js/alertas.js)', () => {
  const ctx = { window: {}, console, document: { addEventListener() {} } };
  const config = { marca: { nome: 'Loja' }, impressao: { modelo: { topo: [], fim: [], rotulos: { total: 'Subtotal' } } } };
  ctx.window.Fomito = { estado: { cardapio, formas: FORMAS, comandas: { abertas: [], fechadas: [] } }, moeda: (n) => `R$ ${n}`, config: { ler: () => config }, ajustesDoItem: () => ({ adicionais: [], sem: [] }) };
  ctx.Fomito = ctx.window.Fomito;
  vm.createContext(ctx);
  for (const arq of ['dados.js', 'comandas.js', 'alertas.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'compartilhado', 'js', arq), 'utf8'), ctx, { filename: arq });
  const A = ctx.window.Fomito.alertas;
  const rodadas = [{ itens: [{ id: 1, nome: 'Lanche', qtd: 2, preco: 25 }] }];
  /* Conta fechada (total já com o serviço) com desconto e o rótulo do total renomeado para "Subtotal": uma linha "Consumo" só */
  const fechada = { mesa: 3, numero: 9, rodadas, total: 55, servico: 5, servicoBp: 1000, ajusteValor: { diferenca: -5, cobrado: 50 }, pagamentos: [{ forma: 'dinheiro', valor: 50 }] };
  const texto = A.textoCupomConta(fechada);
  assert.equal((texto.match(/^Consumo /gm) || []).length, 1, texto);
  assert.match(texto, /^Consumo +R\$ 50,00$/m);
  assert.match(texto, /^Servico \(10%\) +R\$ 5,00$/m);
  assert.match(texto, /^Total da conta +R\$ 55,00$/m);
  assert.match(texto, /^Subtotal +R\$ 50,00$/m, 'o total pago, com o rótulo do dono');
  /* Notinha da rodada: o total da comanda com o serviço (como nas telas) */
  const aberta = { mesa: 3, rodadas, servicoConta: { bp: 1000, valor: 5, aplicado: true } };
  const rodada = A.textoCupomComanda(aberta, 0);
  assert.match(rodada, /^Servico \(10%\) +R\$ 5,00$/m);
  assert.match(rodada, /^Total da comanda +R\$ 55,00$/m);
  assert.match(A.textoCupomComanda({ mesa: 3, rodadas, servicoConta: { bp: 1000, valor: 0, aplicado: false } }, 0), /^Total da comanda +R\$ 50,00$/m, 'serviço retirado');
});
