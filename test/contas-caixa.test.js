// Fase C, P6: as contas do caixa (public/compartilhado/js/contas-caixa.js) separadas em duas partes:
// o resumo das vendas (qualquer dia) e o legado da gaveta e das bolsas por nome (dias antes de 01/12).
// Só funções puras: não usa o banco.
const test = require('node:test');
const assert = require('node:assert/strict');
const contas = require('../public/compartilhado/js/contas-caixa.js');

/* Um dia pequeno com um pouco de tudo */
const DIA = [
  { id: 'm1-0', hora: 1, tipo: 'comanda', comanda: 7, ref: 'Mesa 03 · comanda #7', forma: 'dinheiro', valor: 30, recebido: 50, troco: 20, por: 'Bia', divisao: 2 },
  { id: 'm2-0', hora: 2, tipo: 'comanda', comanda: 7, ref: 'Mesa 03 · comanda #7', forma: 'pix', valor: 30, por: 'Bia', divisao: 2 },
  { id: 'm3-0', hora: 3, tipo: 'entrega', pedido: 41, ref: 'Pedido #41 · Carlos', forma: 'credito', valor: 52.5, por: 'Leo', ajuste: { total: 55, diferenca: -2.5, motivo: 'Cliente antigo' } },
  { id: 'm4-0', hora: 4, tipo: 'balcao', pedido: 42, ref: 'Pedido #42 · Rita', forma: 'pix', valor: 18, por: 'Ana', desfeita: { em: 9, por: 'Dono', motivo: 'Pedido cancelado: erro', estorno: true } },
  { id: 'm5-0', hora: 5, tipo: 'rapida', ref: 'Venda rápida · Bala', descricao: 'Bala', forma: 'dinheiro', valor: 2, recebido: 5, troco: 3, por: 'Ana' },
  { id: 'm6-0', hora: 6, tipo: 'rapida', ref: 'Venda rápida · Refri', descricao: 'Refri', forma: 'debito', valor: 6, por: 'Ana', desfeita: { em: 7, por: 'Ana', motivo: 'Duplicada' } },
  { id: 'm7-0', hora: 7, tipo: 'convenio', ref: 'Convênio · Carlos', forma: 'dinheiro', valor: 35, por: 'Ana', ajuste: { total: 37.5, diferenca: -2.5, motivo: 'Acerto' } },
  { id: 'm8-0', hora: 8, tipo: 'comanda', comanda: 8, ref: 'Mesa 04 · comanda #8', forma: 'convenio', valor: 22, por: 'Bia', telefone: '11999990000' },
  { id: 'm9-0', hora: 9, tipo: 'sangria', ref: 'Levar ao cofre', valor: 40, por: 'Ana' },
  { id: 'm10-0', hora: 10, tipo: 'suprimento', ref: 'Trazer troco', valor: 15, por: 'Ana' },
];

test('contas do caixa · resumo das vendas (só a lista de pagamentos)', () => {
  const r = contas.resumoVendas(DIA);
  assert.equal(r.vendas, 134.5, 'mesas, entrega e convênio da mesa; sem o estornado e sem as vendas rápidas');
  assert.equal(r.qtdVendas, 4);
  assert.deepEqual(r.porForma, { dinheiro: 30, pix: 30, credito: 52.5, debito: 0, convenio: 22 });
  assert.deepEqual([r.recebidoDinheiro, r.troco], [50, 20]);
  assert.deepEqual(r.rapidas, { total: 2, qtd: 1, porForma: { dinheiro: 2, pix: 0, credito: 0, debito: 0 }, recebido: 5, troco: 3, desfeitas: 1 });
  assert.deepEqual(r.ajustes, { descontos: 5, qtdDescontos: 2, acrescimos: 0, qtdAcrescimos: 0 }, 'o desconto da entrega e o do convênio recebido');
  assert.deepEqual([r.recebidoConvenio, r.convenioDinheiro, r.sangrias, r.suprimentos], [35, 35, 40, 15]);
  assert.equal('gaveta' in r || 'bolsas' in r, false, 'sem gaveta nem bolsas');
});

test('contas do caixa · resumo das vendas arredonda os centavos e aceita lista vazia', () => {
  const r = contas.resumoVendas([0.1, 0.2].map((valor, i) => ({ id: `m${i}`, tipo: 'balcao', forma: 'pix', valor })));
  assert.equal(r.vendas, 0.3);
  assert.equal(contas.resumoVendas(undefined).vendas, 0);
  assert.equal(contas.resumoVendas([]).qtdVendas, 0);
});

test('contas do caixa · legado: gaveta e bolsas por nome (dias antes de 01/12)', () => {
  const caixa = { fundo: 100, movimentos: DIA, motoboys: { Leo: { fundo: 20 } }, garcons: { Bia: { fundo: 10, definidoEm: 0 } } };
  const r = contas.resumoVendas(DIA);
  const l = contas.gavetaEBolsas(caixa, r);
  assert.deepEqual(l.gaveta, { dinheiro: 0, recebido: 0, troco: 0, credito: 0, debito: 0, pix: 0 }, 'mesa da garçonete com bolsa e entrega vão para as bolsas');
  assert.deepEqual([l.bolsas.Leo.credito, l.bolsas.Leo.entregas, l.bolsas.Leo.descontos, l.bolsas.Leo.esperado], [52.5, 1, 2.5, 20]);
  const bia = l.bolsasGarcons.Bia;
  assert.deepEqual([bia.dinheiro, bia.recebido, bia.troco, bia.pix, bia.convenio, bia.qtd, bia.mesas, bia.esperado], [30, 50, 20, 30, 22, 3, 2, 40], 'três pagamentos em duas mesas: a dividida conta uma vez');
  assert.deepEqual(l.bolsasPendentes, [{ tipo: 'motoboy', nome: 'Leo' }, { tipo: 'garcom', nome: 'Bia' }]);
  assert.equal(l.esperado, 112, 'fundo + convênio em dinheiro + venda rápida em dinheiro + suprimento − sangria');
  assert.deepEqual(l.cartoesEsperado, { credito: 0, debito: 0 });
  assert.equal(l.pixTotal, 30);
});

test('contas do caixa · resumo completo = vendas + legado (o mesmo resultado de antes da separação)', () => {
  const caixa = { fundo: 100, movimentos: DIA, motoboys: { Leo: { fundo: 20 } }, garcons: {} };
  const r = contas.resumoVendas(DIA);
  assert.deepEqual(contas.resumo(caixa), { ...r, ...contas.gavetaEBolsas(caixa, r) });
  /* Sem bolsa de garçom, a mesa entra na gaveta */
  const completo = contas.resumo(caixa);
  assert.deepEqual([completo.gaveta.dinheiro, completo.gaveta.recebido, completo.gaveta.pix, completo.esperado], [30, 50, 30, 142]);
  assert.equal(completo.vendas, 134.5);
});

test('contas do caixa · cartões de "Pagamentos do dia": comanda e entrega juntam, o resto fica sozinho', () => {
  assert.deepEqual(contas.grupo(DIA[0]), { chave: 'c7', comanda: 7 });
  assert.deepEqual(contas.grupo({ id: 'm1', tipo: 'comanda', ref: 'Mesa 02 · comanda #12' }), { chave: 'c12', comanda: 12 }, 'pagamento antigo sem o número: vem da descrição');
  assert.deepEqual(contas.grupo(DIA[2]), { chave: 'e41', comanda: null });
  assert.deepEqual(contas.grupo(DIA[3]), { chave: 'm4-0', comanda: null }, 'balcão: um cartão por pagamento');
  assert.equal(contas.qtdPagamentos(DIA), 7, 'comanda #7, entrega, balcão, 2 vendas rápidas, convênio e comanda #8; sem sangria e suprimento');
  assert.equal(contas.qtdPagamentos([]), 0);
});
