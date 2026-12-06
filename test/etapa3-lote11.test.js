// Etapa 3 · Lote 11: correções da revisão dos lotes 9 e 10.
//   1. o tempo médio de preparo da Visão geral ignora o que não passa pela cozinha (semCozinha);
//   2. pedir a conta de novo mantém a hora e quem pediu primeiro;
//   11. "Já foi pago": a permissão do desconto é conferida antes do total mostrado (o atendente recebe 403);
//   10 e 12 (telas): numeração das rodadas divididas e o comprovante da conta sem duas linhas iguais.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');
const { prepararFrente, vaiFalhar } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });
const LEO = { usuario: 'leo', nome: 'Leo', perfil: 'garcom' };

test('Lote 11: correções da revisão dos lotes 9 e 10', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const { bebida, lanche, restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  await abrirGaveta(s, 0);
  const { estado } = require('../src/estado');
  const relatorio = async () => {
    let e;
    await estado({ query: { v: '' }, usuario: { nome: 'Dono', usuario: 'dono', perfil: 'admin' }, cliente: null, get: () => '', ip: '127.0.0.1' }, { json: (x) => { e = x; } });
    return e.relatorio;
  };

  await t.test('1. tempo médio de preparo: a parte sem cozinha (mesa) e o pedido aceito já pronto não entram', async () => {
    await s.lancarNaComanda(4, [{ id: bebida.id, qtd: 2 }], { por: 'garcom', nome: 'Mesa quatro', quem: 'Leo', usuario: LEO });
    const p = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Retirada', itens: [{ id: bebida.id, qtd: 1 }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    assert.equal((await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente')).semCozinha, true);
    assert.equal((await relatorio()).hoje.preparo, null, 'só itens sem cozinha: não há tempo de preparo');
    /* Uma rodada de cozinha até o pronto passa a contar */
    await s.lancarNaComanda(5, [{ id: lanche.id, qtd: 1 }], { por: 'garcom', nome: 'Mesa cinco', quem: 'Leo', usuario: LEO });
    await s.statusRodada(5, 0, 'preparo', 'atendente', 'Ana');
    await s.statusRodada(5, 0, 'pronto', 'atendente', 'Ana');
    assert.notEqual((await relatorio()).hoje.preparo, null, 'a rodada da cozinha entra no tempo médio');
  });

  await t.test('2. pedir a conta de novo mantém a hora e quem pediu primeiro; desfazer e pedir de novo recomeça', async () => {
    const primeiro = await s.pedirConta(4, true, { tipo: 'cliente' });
    await new Promise((ok) => setTimeout(ok, 15));
    const denovo = await s.pedirConta(4, true, { tipo: 'garcom', quem: 'Leo' });
    assert.equal(denovo.contaPedidaEm, primeiro.contaPedidaEm, 'a mesa não perde o lugar na fila');
    assert.deepEqual(denovo.contaPedidaPor, { tipo: 'cliente' }, 'fica quem pediu primeiro');
    await s.pedirConta(4, false, { tipo: 'garcom', quem: 'Leo' });
    await new Promise((ok) => setTimeout(ok, 15));
    const outra = await s.pedirConta(4, true, { tipo: 'garcom', quem: 'Leo' });
    assert.ok(outra.contaPedidaEm > primeiro.contaPedidaEm);
    assert.deepEqual(outra.contaPedidaPor, { tipo: 'garcom', quem: 'Leo' });
  });

  await t.test('11. "Já foi pago" com desconto pelo atendente: 403 (a permissão vem antes do total)', async () => {
    const corpo = { modo: 'local', painel: true, cliente: 'Retirada', itens: [{ id: lanche.id, qtd: 1 }], pagoAntes: { forma: 'pix', ajuste: { cobrado: 1, motivo: 'combinado' } } };
    await vaiFalhar(() => s.criarPedido(corpo, { equipe: true, por: 'Ana', perfil: 'atendente' }), 403);
    await vaiFalhar(() => s.criarPedido(corpo, { equipe: true, por: 'Dono', perfil: 'admin' }), 400, /Confira o total antes de dar desconto/);
  });
});

/* Telas (sem banco): compartilhado/js/comandas.js e alertas.js num contexto isolado */
function telas() {
  const R = path.join(__dirname, '..', 'public', 'compartilhado', 'js');
  const ctx = { console, document: { addEventListener() {}, getElementById() { return null; } }, Date, JSON, Math, Number, String, Map, Set, Array, Object, RegExp };
  ctx.window = ctx;
  ctx.Fomito = {
    moeda: (n) => `R$ ${n.toFixed(2)}`,
    estado: { comandas: { abertas: [] }, cardapio: { produtos: [{ id: 1, nome: 'Lanche', preco: 20 }, { id: 2, nome: 'Refri', preco: 6 }], formasPagamento: [{ id: 'dinheiro', nome: 'Dinheiro' }], adicionais: {}, lanchonete: {} } },
    config: { ler: () => ({ impressao: { modelo: { topo: ['LOJA'], fim: [], rotulos: { total: 'Subtotal' } } }, marca: { nome: 'Loja' } }) },
  };
  vm.createContext(ctx);
  for (const f of ['dados.js', 'comandas.js']) vm.runInContext(fs.readFileSync(path.join(R, f), 'utf8'), ctx);
  vm.runInContext("Fomito.ajustesDoItem = () => ({ adicionais: [], sem: [], incluso: '', obs: '' });", ctx);
  vm.runInContext(fs.readFileSync(path.join(R, 'alertas.js'), 'utf8'), ctx);
  return ctx.Fomito;
}

test('10. numeração: a parte sem cozinha da mesma rodada é o complemento do mesmo pedido', () => {
  const { comandas } = telas();
  const c = { rodadas: [
    { hora: 1, por: 'garcom', itens: [] }, { hora: 1, por: 'garcom', semCozinha: true, itens: [] }, // 1º pedido dividido
    { hora: 2, por: 'qr', semCozinha: true, itens: [] }, // 2º: só bebidas
    { hora: 3, por: 'garcom', itens: [] }, // 3º
  ] };
  assert.deepEqual(c.rodadas.map((_, i) => comandas.rotuloPedido(c, i)), ['1º pedido', '1º pedido · itens prontos', '2º pedido', '3º pedido']);
});

test('12. comprovante da conta: com o TOTAL renomeado para "Subtotal", não saem duas linhas iguais', () => {
  const F = telas();
  const conta = (ajuste) => F.alertas.textoCupomConta({ mesa: 7, numero: 1, fechadaEm: Date.now(), total: 26,
    rodadas: [{ itens: [{ id: 1, qtd: 1, preco: 20, nome: 'Lanche' }] }, { semCozinha: true, itens: [{ id: 2, qtd: 1, preco: 6, nome: 'Refri' }] }],
    ...(ajuste ? { ajusteValor: { cobrado: 24, diferenca: -2 } } : {}), pagamentos: [{ forma: 'dinheiro', valor: ajuste ? 24 : 26, recebido: 30, troco: ajuste ? 6 : 4 }] });
  const sem = conta(false).split('\n').filter((l) => /^Subtotal/.test(l));
  assert.equal(sem.length, 1, 'sem desconto: uma linha só (o total)');
  const com = conta(true);
  assert.equal(com.split('\n').filter((l) => /^Subtotal/.test(l)).length, 1);
  assert.match(com, /^Consumo\s+R\$ 26,00$/m);
  assert.match(com, /^Desconto\s+- 2,00$/m);
});
