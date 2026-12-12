// Etapa 3 · Lote 10 (decisões do dono, 06/12):
//   1. item sem "Vai para a cozinha" na mesa já sai pronto (rodada dividida: a parte sem cozinha nasce "pronto");
//      entrega/retirada só com itens sem cozinha: ao aceitar, o pedido já fica pronto;
//   2. "Mandar para o caixa" do garçom (pedirConta com quem mandou; desfazer);
//   3. o comprovante da conta da mesa usa a comanda fechada (os campos que a tela imprime).
process.env.ESTOQUE = '1'; // o caminho da baixa automática com o módulo de estoque ligado
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');
if (!pular) require('./ajuda-servir').servirAntesDeFechar(require('../src/servicos')); // 12/12: a mesa só fecha servida (ajuda-servir.js)
const { prepararFrente, cent, reais } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const LEO = { usuario: 'leo', nome: 'Leo', perfil: 'garcom' };
const DONO = { usuario: 'dono', nome: 'Dono', perfil: 'admin' };

test('Lote 10: bebidas sem cozinha, Mandar para o caixa e comprovante da mesa', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const estoque = require('../src/estoque');
  const { bebida, agua, lanche, restaurar } = await prepararFrente(db, loja);
  /* Estoque automático: a bebida e o lanche têm ficha (1 unidade de cada item do estoque) */
  const itemB = await estoque.criarItem({ nome: `Lata lote10 ${Date.now()}`, unidade: 'un', tipo: 'revenda', atual: 20 }, 'Dono');
  const itemL = await estoque.criarItem({ nome: `Pão lote10 ${Date.now()}`, unidade: 'un', tipo: 'insumo', atual: 20 }, 'Dono');
  const cardapio = structuredClone(loja.obter().cardapio);
  const ficha = (it) => [{ item: it.id, qtd: 1, rotulo: it.nome, mostra: false, tira: false }];
  cardapio.produtos = cardapio.produtos.map((x) => (x.id === bebida.id ? { ...x, ficha: ficha(itemB) } : x.id === lanche.id ? { ...x, ficha: ficha(itemL) } : x));
  await loja.salvarCardapio(cardapio);
  await loja.salvarConfig({ ...loja.obter().config, estoque: { automatico: true } });
  /* Na ordem: desliga a baixa automática (salvarConfig grava também o cardápio da memória) e DEPOIS devolve o cardápio e
     a configuração como estavam (senão os itens sem cozinha ficariam gravados para os outros arquivos de teste) */
  t.after(async () => { await loja.salvarConfig({ ...loja.obter().config, estoque: { automatico: false } }); await restaurar(); });
  const atual = async (it) => Number((await db.query('SELECT atual FROM estoque_itens WHERE id = $1', [it.id])).rows[0].atual);
  await abrirGaveta(s, 0);

  await t.test('rodada mista do garçom: a parte com cozinha segue o fluxo; a parte sem cozinha nasce pronta', async () => {
    const c = await s.lancarNaComanda(6, [{ id: lanche.id, qtd: 1 }, { id: bebida.id, qtd: 2 }], { por: 'garcom', nome: 'Mesa seis', quem: 'Leo', usuario: LEO });
    assert.equal(c.rodadas.length, 2, 'a rodada foi dividida em duas');
    const [cozinha, pronta] = c.rodadas;
    assert.equal(cozinha.status, 'recebido');
    assert.deepEqual(cozinha.itens.map((i) => i.id), [lanche.id]);
    assert.equal(pronta.status, 'pronto');
    assert.equal(pronta.semCozinha, true);
    assert.ok(pronta.prontoEm, 'pronta para o garçom servir');
    assert.deepEqual(pronta.itens.map((i) => [i.id, i.qtd]), [[bebida.id, 2]]);
    assert.equal(pronta.quem, 'Leo');
    assert.equal(cent(c.total), cent(lanche.preco) + 2 * cent(bebida.preco), 'o total é o das duas partes');
    /* Estoque: a bebida sai na hora (não passa pelo Iniciar); o lanche, só quando a cozinha inicia */
    assert.equal(await atual(itemB), 18);
    assert.equal(await atual(itemL), 20);
    await s.statusRodada(6, 0, 'preparo', 'atendente', 'Ana');
    assert.equal(await atual(itemL), 19);
    /* O garçom serve a parte pronta; a parte da cozinha continua no fluxo de sempre */
    const servida = await s.statusRodada(6, 1, 'servido', 'garcom', 'Leo');
    assert.equal(servida.rodadas[1].status, 'servido');
    await assert.rejects(() => s.statusRodada(6, 1, 'pronto', 'atendente', 'Ana'), (e) => e.status === 409, 'a parte sem cozinha não volta para a cozinha');
  });

  await t.test('só itens sem cozinha: uma rodada só, já pronta (garçom e QR da mesa)', async () => {
    const c = await s.lancarNaComanda(7, [{ id: agua.id, qtd: 1 }], { por: 'garcom', nome: 'Mesa sete', quem: 'Leo', usuario: LEO });
    assert.deepEqual(c.rodadas.map((r) => [r.status, !!r.semCozinha]), [['pronto', true]]);
    const lista = await s.lancarNaComanda(8, [{ id: bebida.id, qtd: 1 }, { id: lanche.id, qtd: 1 }], { por: 'qr', nome: 'Bia' });
    assert.deepEqual(lista.rodadas.map((r) => [r.status, r.nome, r.itens.map((i) => i.id)]), [['recebido', 'Bia', [lanche.id]], ['pronto', 'Bia', [bebida.id]]], 'pelo QR também, com o nome de quem pediu nas duas partes');
  });

  await t.test('só com cozinha: como antes (uma rodada recebida)', async () => {
    const c = await s.lancarNaComanda(9, [{ id: lanche.id, qtd: 2 }], { por: 'garcom', nome: 'Mesa nove', quem: 'Leo', usuario: LEO });
    assert.deepEqual(c.rodadas.map((r) => [r.status, !!r.semCozinha]), [['recebido', false]]);
  });

  await t.test('entrega ou retirada só com itens sem cozinha: ao aceitar, já fica pronta; com cozinha, em preparo', async () => {
    const so = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Retirada', itens: [{ id: bebida.id, qtd: 1 }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    assert.equal(so.status, 'novo', 'continua nascendo em Novos (a loja aceita)');
    const aceito = await s.avancarPedido(so.num, { de: 'novo' }, 'Ana', 'atendente');
    assert.equal(aceito.status, 'pronto');
    assert.ok(aceito.prontoEm && aceito.aceitoEm);
    const misto = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Retirada', itens: [{ id: bebida.id, qtd: 1 }, { id: lanche.id, qtd: 1 }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    assert.equal((await s.avancarPedido(misto.num, { de: 'novo' }, 'Ana', 'atendente')).status, 'preparo', 'com um item de cozinha, segue o fluxo de sempre');
  });

  await t.test('"Mandar para o caixa": guarda quem mandou; desfazer limpa', async () => {
    const c = await s.pedirConta(7, true, { tipo: 'garcom', quem: 'Leo' });
    assert.equal(c.pediuConta, true);
    assert.ok(c.contaPedidaEm);
    assert.deepEqual(c.contaPedidaPor, { tipo: 'garcom', quem: 'Leo' });
    const d = await s.pedirConta(7, false, { tipo: 'garcom', quem: 'Leo' });
    assert.equal(d.pediuConta, false);
    assert.equal(d.contaPedidaPor, undefined);
    const cli = await s.pedirConta(7, true, { tipo: 'cliente' });
    assert.deepEqual(cli.contaPedidaPor, { tipo: 'cliente' }, 'pelo celular do cliente');
  });

  await t.test('comprovante da mesa: a comanda fechada traz os campos que o cupom imprime', async () => {
    const c = await s.lancarNaComanda(10, [{ id: agua.id, qtd: 2 }], { por: 'garcom', nome: 'Mesa dez', quem: 'Leo', usuario: LEO });
    await s.lancarNaComanda(10, [{ id: agua.id, qtd: 1 }], { por: 'garcom', quem: 'Leo', usuario: LEO });
    const total = reais(3 * cent(agua.preco));
    const cobrado = reais(cent(total) - 50);
    const recebido = reais(cent(cobrado) + 1000); // o cliente entregou R$ 10,00 a mais
    const f = await s.fecharComanda(10, { pagamentos: [{ forma: 'dinheiro', valor: cobrado, recebido }], ajuste: { cobrado, motivo: 'cliente fiel' }, esperado: total }, 'Dono', 'admin', DONO);
    assert.ok(f.numero && f.fechadaEm);
    assert.equal(f.mesa, 10);
    assert.equal(f.rodadas.reduce((s2, r) => s2 + r.itens.reduce((q, i) => q + i.qtd, 0), 0), 3, 'os itens das duas rodadas');
    assert.equal(cent(f.total), cent(total), 'subtotal');
    assert.equal(cent(f.ajusteValor.diferenca), -50, 'desconto');
    assert.deepEqual(f.pagamentos.map((x) => [x.forma, cent(x.valor), cent(x.recebido), cent(x.troco)]), [['dinheiro', cent(cobrado), cent(recebido), 1000]], 'forma, recebido e troco');
    assert.ok(c);
  });
});
