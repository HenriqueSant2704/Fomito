// Etapa 3 · Lote 9: correções da revisão final independente (cenários do revisor, rev3b-achados).
//   item 8: "Já foi pago" no Lançar pedido confere o total mostrado (esperado), como as outras cobranças;
//   item 11: desfazer a venda da frente com a janela aberta no caso "mesmo dia" depois que o dia fechou: 409;
//   garçom antigo (sem esperado) com desconto: "A tela está desatualizada";
//   Visão geral: a venda da Frente de caixa é um canal próprio (decisão do dono).
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, pular } = require('./ajuda-banco');
if (!pular) require('./ajuda-servir').servirAntesDeFechar(require('../src/servicos')); // 12/12: a mesa só fecha servida (ajuda-servir.js)
const { prepararFrente, chave, vaiFalhar, contagem, cent, reais } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const LEO = { usuario: 'leo', nome: 'Leo', perfil: 'garcom' };
const DONO = { usuario: 'dono', nome: 'Dono', perfil: 'admin' };

test('revisão final da Etapa 3: correções', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const mov = require('../src/caixa/movimentos');
  const { bebida, agua, lanche, restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  await abrirGaveta(s, 0);
  /* Retirada lançada pelo painel com "Já foi pago" (o total é o do lanche: retirada não tem taxa) */
  const retirada = (pagoAntes) => ({ modo: 'local', painel: true, cliente: 'Retirada', itens: [{ id: lanche.id, qtd: 1 }], pagoAntes });
  const comoAdmin = { equipe: true, por: 'Dono', perfil: 'admin' };
  const comoAtendente = { equipe: true, por: 'Ana', perfil: 'atendente' };

  /* Primeiro: fechar o dia exige não ter pedido em aberto (os testes abaixo deixam retiradas pagas em Novos) */
  await t.test('item 11: o dia da venda fechou com a janela "mesmo dia" aberta: 409, nada muda', async () => {
    const v = await s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 1 }], pagamentos: [{ forma: 'pix', valor: bebida.preco }], esperado: bebida.preco }, 'Ana', 'atendente');
    const op = await s.opcoesDesfazerFrente(v.num, DONO);
    assert.equal(op.hoje, true, 'a janela abriu no caso "mesmo dia"');
    /* Enquanto a janela está aberta, o dia fecha e um novo abre */
    const gaveta = (await db.query("SELECT id FROM caixa_contas WHERE papel = 'gaveta'")).rows[0].id;
    const naGaveta = reais(await mov.saldoDinheiro(db, gaveta));
    await fecharGaveta(s, { contado: naGaveta });
    await abrirGaveta(s, naGaveta);
    const antes = await contagem(db);
    await vaiFalhar(() => s.desfazerVendaFrente(v.num, { motivo: 'duplicada', hoje: true }, 'Dono', DONO), 409, /^O dia da venda já foi fechado\. Abra de novo para escolher de onde devolver\.$/);
    assert.deepEqual(await contagem(db), antes, 'nenhuma devolução gravada');
    const { rows: [p] } = await db.query('SELECT status FROM pedidos WHERE num = $1', [v.num]);
    assert.equal(p.status, 'concluido', 'a venda continua valendo');
    /* Abrindo de novo, a janela muda para "dia já fechado" e a devolução de hoje funciona */
    const op2 = await s.opcoesDesfazerFrente(v.num, DONO);
    assert.equal(op2.hoje, false);
    const banco = (await db.query("SELECT id FROM caixa_contas WHERE papel = 'banco'")).rows[0].id;
    const feito = await s.desfazerVendaFrente(v.num, { motivo: 'duplicada', caixas: { pix: banco } }, 'Dono', DONO);
    assert.equal(feito.status, 'cancelado');
  });

  await t.test('item 8: "Já foi pago" confere o total que a janela mostrava', async () => {
    const total = lanche.preco;
    const antes = await contagem(db);
    /* Pix e cartão sem o total mostrado: tela antiga */
    await vaiFalhar(() => s.criarPedido(retirada({ forma: 'pix' }), comoAtendente), 400, /desatualizada/);
    await vaiFalhar(() => s.criarPedido(retirada({ forma: 'credito' }), comoAtendente), 400, /desatualizada/);
    /* Desconto sem o total mostrado: recusa */
    await vaiFalhar(() => s.criarPedido(retirada({ forma: 'pix', ajuste: { cobrado: 1, motivo: 'combinado' } }), comoAdmin), 400, /Confira o total antes de dar desconto/);
    /* O total mudou (ex.: o cardápio mudou de preço com a janela aberta): 409, nada gravado */
    await vaiFalhar(() => s.criarPedido(retirada({ forma: 'pix', esperado: reais(cent(total) + 100) }), comoAtendente), 409, /A conta mudou/);
    await vaiFalhar(() => s.criarPedido(retirada({ forma: 'dinheiro', recebido: 100, esperado: reais(cent(total) - 1) }), comoAtendente), 409, /A conta mudou/);
    assert.deepEqual(await contagem(db), antes, 'nenhuma recusa gravou pedido ou lançamento');
    /* Com o total certo: Pix, desconto do administrador e dinheiro (sem o total, o dinheiro continua aceito) */
    const pix = await s.criarPedido(retirada({ forma: 'pix', esperado: total }), comoAtendente);
    assert.ok(pix.pagoAntes || pix.pagoAntecipado);
    const desc = await s.criarPedido(retirada({ forma: 'pix', esperado: total, ajuste: { cobrado: 1, motivo: 'combinado' } }), comoAdmin);
    assert.equal(desc.ajusteValor.cobrado, 1);
    const din = await s.criarPedido(retirada({ forma: 'dinheiro', recebido: 100 }), comoAtendente);
    assert.ok(din.pagoAntes || din.pagoAntecipado, 'dinheiro sem o total mostrado: o valor entregue protege');
  });

  await t.test('garçom antigo (sem o total mostrado) com desconto: pede para atualizar a página', async () => {
    const c = await s.lancarNaComanda(5, [{ id: bebida.id, qtd: 2 }], { por: 'garcom', nome: 'Mesa cinco', quem: 'Leo', usuario: LEO });
    const cobrado = reais(cent(c.total) - 100);
    const antes = await contagem(db);
    await vaiFalhar(() => s.fecharComanda(5, { pagamentos: [{ forma: 'pix', valor: cobrado }], ajuste: { cobrado, motivo: 'cliente fiel' } }, 'Dono', 'admin', DONO), 400, /^A tela está desatualizada\. Atualize a página\.$/);
    assert.deepEqual(await contagem(db), antes);
    const f = await s.fecharComanda(5, { pagamentos: [{ forma: 'pix', valor: cobrado }], ajuste: { cobrado, motivo: 'cliente fiel' }, esperado: c.total }, 'Dono', 'admin', DONO);
    assert.equal(f.ajusteValor.diferenca, -1);
  });

  await t.test('Visão geral: a venda da Frente de caixa é um canal próprio, fora da Retirada', async () => {
    await s.venderNaFrente({ chave: chave(), itens: [{ id: agua.id, qtd: 1 }], pagamentos: [{ forma: 'pix', valor: agua.preco }], esperado: agua.preco }, 'Ana', 'atendente');
    /* Visão geral redesenhada (07/12): os canais em R$ (GET /api/visao-geral) */
    const r = (await require('../src/visao-geral').visaoGeral({ periodo: 'hoje' }, { nome: 'Dono', usuario: 'dono', perfil: 'admin' })).numeros;
    assert.ok(r.canais.frente.valor >= cent(agua.preco), 'a Frente de caixa tem a sua parte');
    assert.equal(r.canais.entrega.valor + r.canais.retirada.valor + r.canais.mesa.valor + r.canais.frente.valor, r.faturamento, 'os quatro canais somam o faturamento');
  });

});
