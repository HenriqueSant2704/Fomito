// Frente de caixa: acrescentar item num pedido de retirada ainda não pago (decisão do dono, 07/12; PLANO, seção 26).
// POST /frente/pedidos/:num/acrescentar (s.acrescentarNaRetirada) e o desfazer, POST /frente/pedidos/:num/tirar
// (s.tirarAcrescimoRetirada). Só itens sem cozinha, como na conta da mesa; em qualquer status antes de concluir.
process.env.ESTOQUE = '1'; // estoque desligado por padrão desde 06/12/2026: estes testes cobrem a baixa automática
const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');
const { prepararFrente, vaiFalhar, chave, cent, reais } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const ANA = { usuario: 'ana', nome: 'Ana', perfil: 'atendente' };
const BIA = { usuario: 'bia', nome: 'Bia', perfil: 'atendente' };
const DONO = { usuario: 'dono', nome: 'Dono', perfil: 'admin' };

test('frente de caixa: acrescentar item na retirada não paga', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const estoque = require('../src/estoque');
  const { bebida, agua, lanche, acabou, restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  await abrirGaveta(s, 0);
  const pedido = async (num) => s.pedidoDaLinha((await db.query('SELECT * FROM pedidos WHERE num = $1', [num])).rows[0]);

  /* Retirada lançada pelo painel (1 lanche), levada até o status pedido e reservada pela Ana */
  async function retirada(status = 'novo', { reservar = true, corpo = {} } = {}) {
    const p = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Retirada', itens: [{ id: lanche.id, qtd: 1 }], ...corpo }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    if (status !== 'novo') await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente', ANA);
    if (status === 'pronto') await s.avancarPedido(p.num, { de: 'preparo' }, 'Ana', 'atendente', ANA);
    if (reservar) await s.reservarRecebimento({ pedido: p.num }, ANA);
    return pedido(p.num);
  }
  const acrescentar = (num, itens, { usuario = ANA, k = chave() } = {}) => s.acrescentarNaRetirada(num, { itens, chave: k }, usuario.nome, usuario);

  await t.test('Novos, Em preparo e Pronto: o total sobe, o status fica e o receber vale com o novo total', async () => {
    for (const status of ['novo', 'preparo', 'pronto']) {
      const p = await retirada(status);
      const r = await acrescentar(p.num, [{ id: bebida.id, qtd: 2 }]);
      const novoTotal = reais(cent(p.total) + 2 * cent(bebida.preco));
      assert.equal(r.total, novoTotal, status);
      assert.equal(r.status, status, 'o acréscimo não mexe no status');
      assert.deepEqual(r.itens.at(-1).slice(0, 2), [bebida.id, 2]);
      assert.equal(r.itens.length, 2);
      const a = r.acrescimos.at(-1);
      assert.deepEqual([a.por, a.quem, a.itens.length], ['Ana', 'ana', 1], 'quem acrescentou e os itens');
      assert.ok(a.em && a.id);
      assert.ok(!('chave' in a) && !('hash' in a), 'a chave fica no servidor');
      const gravado = await pedido(p.num);
      assert.equal(gravado.total, novoTotal);
      assert.ok(gravado.acrescimos[0].chave, 'gravada no banco');
      /* O receber com o total antigo: "A conta mudou"; com o novo, passa */
      if (status === 'pronto') {
        await vaiFalhar(() => s.avancarPedido(p.num, { de: 'pronto', esperado: p.total, pagamentos: [{ forma: 'pix', valor: p.total }] }, 'Ana', 'atendente', ANA), 409, /A conta mudou/);
        const feito = await s.avancarPedido(p.num, { de: 'pronto', esperado: novoTotal, pagamentos: [{ forma: 'pix', valor: novoTotal }] }, 'Ana', 'atendente', ANA);
        assert.equal(feito.status, 'concluido');
      } else {
        await vaiFalhar(() => s.pagarPedido(p.num, { forma: 'pix', esperado: p.total }, 'Ana', 'atendente', ANA), 409, /A conta mudou/);
        const pago = await s.pagarPedido(p.num, { forma: 'pix', esperado: novoTotal }, 'Ana', 'atendente', ANA);
        assert.ok(pago.pagoAntecipado);
      }
    }
  });

  await t.test('o app do cliente vê o item novo, sem quem acrescentou; a equipe vê sem a chave', async () => {
    const tel = '11977776666';
    const p = await retirada('preparo', { corpo: { telefone: tel } });
    await acrescentar(p.num, [{ id: agua.id, qtd: 1 }]);
    const { estado } = require('../src/estado');
    const ler = (req) => new Promise((ok, falha) => { estado({ query: {}, get: () => '', ...req }, { json: ok }).catch(falha); });
    /* App do cliente (a conta dele, pelo celular): o item novo, sem a lista de quem acrescentou */
    const doCliente = (await ler({ query: { tela: 'cliente' }, usuario: null, cliente: { telefone: tel, nome: 'Retirada' } })).pedidos.find((x) => x.num === p.num);
    assert.equal(doCliente.itens.length, 2);
    assert.equal(doCliente.total, reais(cent(p.total) + cent(agua.preco)));
    assert.ok(!('acrescimos' in doCliente));
    /* Equipe: quem acrescentou, sem a chave nem o conteúdo */
    const daEquipe = (await ler({ usuario: DONO })).pedidos.find((x) => x.num === p.num);
    assert.equal(daEquipe.acrescimos[0].por, 'Ana');
    assert.ok(!('chave' in daEquipe.acrescimos[0]) && !('hash' in daEquipe.acrescimos[0]));
  });

  await t.test('recusas: nada muda no pedido', async () => {
    const p = await retirada('preparo');
    const igual = async () => { const x = await pedido(p.num); assert.equal(x.total, p.total); assert.equal(x.itens.length, 1); assert.ok(!x.acrescimos); };
    await vaiFalhar(() => acrescentar(p.num, [{ id: lanche.id, qtd: 1 }]), 409, /vai para a cozinha/);
    await vaiFalhar(() => acrescentar(p.num, [{ id: acabou.id, qtd: 1 }]), 409, /esgotar/);
    await vaiFalhar(() => acrescentar(p.num, [{ id: bebida.id, qtd: 0 }]), 400, /Quantidade/);
    await vaiFalhar(() => acrescentar(p.num, []), 400);
    await vaiFalhar(() => acrescentar(999999, [{ id: bebida.id, qtd: 1 }]), 404);
    await vaiFalhar(() => s.acrescentarNaRetirada(p.num, { itens: [{ id: bebida.id, qtd: 1 }] }, 'Ana', null), 401);
    /* Outra pessoa (Bia) com a conta reservada pela Ana; e sem reserva nenhuma */
    await vaiFalhar(() => acrescentar(p.num, [{ id: bebida.id, qtd: 1 }], { usuario: BIA }), 409, /sendo recebido no caixa por Ana/);
    await s.liberarRecebimento({ pedido: p.num }, ANA);
    await vaiFalhar(() => acrescentar(p.num, [{ id: bebida.id, qtd: 1 }]), 409, /Abra a conta do pedido/);
    /* Reserva vencida (2 minutos sem renovar) vale como sem reserva */
    await s.reservarRecebimento({ pedido: p.num }, ANA);
    await db.query("UPDATE pedidos SET dados = jsonb_set(dados, '{recebendo,ate}', to_jsonb(1)) WHERE num = $1", [p.num]);
    await vaiFalhar(() => acrescentar(p.num, [{ id: bebida.id, qtd: 1 }]), 409, /Abra a conta do pedido/);
    await igual();

    /* Entrega */
    const e = await s.criarPedido({ modo: 'entrega', painel: true, cliente: 'Caio', telefone: '11988887777', pag: 'pix', rua: 'Rua A', numero: '10', bairro: 'Centro', itens: [{ id: lanche.id, qtd: 1 }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    await vaiFalhar(() => acrescentar(e.num, [{ id: bebida.id, qtd: 1 }]), 409, /é uma entrega/);
    /* Pago antes (botão "Pagamento") */
    const pago = await retirada('preparo');
    await s.pagarPedido(pago.num, { forma: 'pix', esperado: pago.total }, 'Ana', 'atendente', ANA);
    await vaiFalhar(() => acrescentar(pago.num, [{ id: bebida.id, qtd: 1 }]), 409, /já foi registrado/);
    /* Concluído e cancelado */
    const fim = await retirada('pronto');
    await s.avancarPedido(fim.num, { de: 'pronto', esperado: fim.total, pagamentos: [{ forma: 'pix', valor: fim.total }] }, 'Ana', 'atendente', ANA);
    await vaiFalhar(() => acrescentar(fim.num, [{ id: bebida.id, qtd: 1 }]), 409, /já foi registrado/);
    const cancelado = await retirada('novo');
    await s.cancelarPedido(cancelado.num, 'Ana', 'Cliente desistiu', { usuario: ANA });
    await vaiFalhar(() => acrescentar(cancelado.num, [{ id: bebida.id, qtd: 1 }]), 409, /foi cancelado/);
    /* Venda da Frente (já concluída) também não */
    const venda = await s.venderNaFrente({ itens: [{ id: bebida.id, qtd: 1 }], pagamentos: [{ forma: 'pix', valor: bebida.preco }], chave: chave(), esperado: bebida.preco }, 'Ana', 'atendente', ANA);
    await vaiFalhar(() => acrescentar(venda.num, [{ id: agua.id, qtd: 1 }]), 409, /já foi registrado/);
  });

  await t.test('a mesma chave duas vezes (e duas ao mesmo tempo) acrescenta uma vez só', async () => {
    const p = await retirada('pronto');
    const k = chave();
    const itens = [{ id: bebida.id, qtd: 1 }];
    const r1 = await acrescentar(p.num, itens, { k });
    const r2 = await acrescentar(p.num, itens, { k });
    assert.ok(!r1.repetido);
    assert.equal(r2.repetido, true);
    assert.equal(r2.repetidoEm, r1.acrescimos[0].em);
    assert.equal(r2.total, r1.total);
    await vaiFalhar(() => acrescentar(p.num, [{ id: agua.id, qtd: 1 }], { k }), 409, /com outros itens/);
    /* O reenvio vale mesmo se o item esgotou nesse meio tempo (a resposta se perdeu; não pode parecer que falhou) */
    const k2 = chave();
    const juntos = await Promise.all([acrescentar(p.num, [{ id: agua.id, qtd: 2 }], { k: k2 }), acrescentar(p.num, [{ id: agua.id, qtd: 2 }], { k: k2 })]);
    assert.equal(juntos.filter((x) => x.repetido).length, 1);
    const x = await pedido(p.num);
    assert.equal(x.acrescimos.length, 2);
    assert.equal(x.total, reais(cent(p.total) + cent(bebida.preco) + 2 * cent(agua.preco)));
    /* Chave inválida: tela desatualizada */
    await vaiFalhar(() => acrescentar(p.num, itens, { k: 'x' }), 400, /desatualizada/);
    /* Envio antigo (mais de 10 minutos): recusa em vez de engolir um acréscimo novo e igual */
    await db.query("UPDATE pedidos SET dados = jsonb_set(dados, '{acrescimos,0,em}', to_jsonb((extract(epoch from now()) * 1000 - 11 * 60 * 1000)::bigint)) WHERE num = $1", [p.num]);
    await vaiFalhar(() => acrescentar(p.num, itens, { k }), 409, /mais de 10 minutos/);
  });

  await t.test('desconto em R$ fica; em % acompanha o total (o % não muda) e o receber usa o valor a cobrar', async () => {
    const emReais = await retirada('preparo');
    await s.ajustarPedido(emReais.num, { tipo: 'desconto', modo: 'valor', valor: 2, motivo: 'Cliente fiel' }, 'Dono', 'admin', DONO);
    await s.reservarRecebimento({ pedido: emReais.num }, ANA);
    /* A Ana (sem "Dar desconto") acrescenta: o desconto em R$ pesa menos, nenhum limite é passado */
    const r = await acrescentar(emReais.num, [{ id: bebida.id, qtd: 1 }]);
    assert.equal(r.ajustePedido.valor, 2);
    assert.equal(s.aCobrar(r), reais(cent(r.total) - 200));
    await s.pagarPedido(emReais.num, { forma: 'pix', esperado: s.aCobrar(r) }, 'Ana', 'atendente', ANA);

    const emPct = await retirada('pronto');
    await s.ajustarPedido(emPct.num, { tipo: 'desconto', modo: 'percentual', valor: 10, motivo: 'Cliente fiel' }, 'Dono', 'admin', DONO);
    await s.reservarRecebimento({ pedido: emPct.num }, ANA);
    const r2 = await acrescentar(emPct.num, [{ id: agua.id, qtd: 3 }]);
    assert.equal(r2.ajustePedido.percentual, 10);
    assert.equal(r2.ajustePedido.valor, reais(Math.round(cent(r2.total) * 0.1)));
    assert.equal(r2.ajustePedidoHistorico.at(-1).motivo, 'Item acrescentado na Frente de caixa');
    const cobrar = s.aCobrar(r2);
    const feito = await s.avancarPedido(emPct.num, { de: 'pronto', esperado: cobrar, pagamentos: [{ forma: 'pix', valor: cobrar }] }, 'Ana', 'atendente', ANA);
    assert.equal(feito.ajusteValor.cobrado, cobrar);
  });

  await t.test('troco "para" menor que o novo valor sai do pedido (fica no acréscimo)', async () => {
    const p = await s.criarPedido({ modo: 'retirada', painel: true, cliente: 'Bia', telefone: '11999990000', pag: 'dinheiro', troco: lanche.preco + 1, itens: [{ id: lanche.id, qtd: 1 }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    await s.reservarRecebimento({ pedido: p.num }, ANA);
    const r = await acrescentar(p.num, [{ id: bebida.id, qtd: 2 }]);
    assert.equal(r.troco, null);
    assert.equal(r.acrescimos[0].trocoAntes, lanche.preco + 1);
  });

  await t.test('estoque igual ao da mesa: em preparo sai na hora; em Novos sai no aceite; desligado não sai', async () => {
    const item = await estoque.criarItem({ nome: `Lata teste ${Date.now()}`, unidade: 'un', tipo: 'revenda', atual: 20 }, 'Dono');
    const atual = async () => Number((await db.query('SELECT atual FROM estoque_itens WHERE id = $1', [item.id])).rows[0].atual);
    const cardapio = structuredClone(loja.obter().cardapio);
    cardapio.produtos = cardapio.produtos.map((x) => (x.id === bebida.id ? { ...x, ficha: [{ item: item.id, qtd: 1, rotulo: item.nome, mostra: false, tira: false }] } : x));
    await loja.salvarCardapio(cardapio);
    await loja.salvarConfig({ ...loja.obter().config, estoque: { automatico: true } });
    try {
      /* Em preparo: sai na hora e soma no estoque do pedido; cancelar devolve tudo */
      const p = await retirada('preparo');
      const r = await acrescentar(p.num, [{ id: bebida.id, qtd: 3 }]);
      assert.equal(await atual(), 17);
      assert.deepEqual(r.acrescimos[0].estoque, [[item.id, 3]]);
      assert.ok(r.estoque.baixado.some(([id, q]) => id === item.id && q === 3));
      await s.cancelarPedido(p.num, 'Ana', 'Cliente desistiu', { usuario: ANA });
      assert.equal(await atual(), 20, 'o cancelamento devolve o que o acréscimo baixou');

      /* Em Novos: nada sai agora; o aceite baixa o pedido inteiro, com o item novo, uma vez só */
      const n = await retirada('novo');
      const rn = await acrescentar(n.num, [{ id: bebida.id, qtd: 2 }]);
      assert.equal(await atual(), 20);
      assert.ok(!rn.acrescimos[0].estoque);
      await s.avancarPedido(n.num, { de: 'novo' }, 'Ana', 'atendente', ANA);
      assert.equal(await atual(), 18);

      /* Tirar o acréscimo feito em Novos, depois do aceite: volta o consumo dele */
      await s.tirarAcrescimoRetirada(n.num, { acrescimo: rn.acrescimos[0].id, motivo: 'Lançado por engano' }, 'Ana', ANA);
      assert.equal(await atual(), 20);
      await s.cancelarPedido(n.num, 'Ana', 'teste', { usuario: ANA });
      assert.equal(await atual(), 20, 'o cancelamento não devolve de novo o que já voltou');

      /* Baixa automática desligada: não sai (como na mesa) */
      await loja.salvarConfig({ ...loja.obter().config, estoque: { automatico: false } });
      const d = await retirada('pronto');
      await acrescentar(d.num, [{ id: bebida.id, qtd: 1 }]);
      assert.equal(await atual(), 20);
    } finally {
      await loja.salvarConfig({ ...loja.obter().config, estoque: { automatico: false } });
    }
  });

  await t.test('revisão: acrescentar e tirar pedem também "Pedidos"; o troco volta; tirar volta ao desconto já autorizado (G3)', async () => {
    /* P1: sem "Pedidos" (como receber a retirada), nem acrescenta nem tira */
    const p = await retirada('preparo');
    const soFrente = { ...ANA, perfilId: 1, permissoes: ['tela.frente', 'pedidos.cancelar'] };
    await vaiFalhar(() => acrescentar(p.num, [{ id: bebida.id, qtd: 1 }], { usuario: soFrente }), 403, /Pedidos/);
    const r = await acrescentar(p.num, [{ id: bebida.id, qtd: 1 }]);
    await vaiFalhar(() => s.tirarAcrescimoRetirada(p.num, { acrescimo: r.acrescimos[0].id, motivo: 'Engano' }, 'Ana', soFrente), 403, /Pedidos/);
    assert.deepEqual(r.acrescimos[0].antes, { total: p.total }, 'o total de antes fica no acréscimo');

    /* A1: o troco "para" que o acréscimo tirou volta quando o acréscimo sai */
    const q = await s.criarPedido({ modo: 'retirada', painel: true, cliente: 'Bia', telefone: '11999990001', pag: 'dinheiro', troco: lanche.preco + 1, itens: [{ id: lanche.id, qtd: 1 }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
    await s.reservarRecebimento({ pedido: q.num }, ANA);
    const rq = await acrescentar(q.num, [{ id: bebida.id, qtd: 2 }]);
    assert.equal(rq.troco, null);
    const tq = await s.tirarAcrescimoRetirada(q.num, { acrescimo: rq.acrescimos[0].id, motivo: 'Desistiu' }, 'Ana', ANA);
    assert.equal(tq.troco, lanche.preco + 1, 'o troco de antes volta');

    /* A2 (cenário G3): desconto em R$ do administrador (30%), acréscimo e tirar por quem tem limite de 10%: só volta ao que
       já estava autorizado, então passa. Tirar o acréscimo DEPOIS de o administrador aumentar o desconto continua travado. */
    const d = await retirada('pronto');
    await s.ajustarPedido(d.num, { tipo: 'desconto', modo: 'valor', valor: reais(Math.round(cent(d.total) * 0.3)), motivo: 'Cliente' }, 'Dono', 'admin', DONO);
    await s.reservarRecebimento({ pedido: d.num }, ANA);
    const rd = await acrescentar(d.num, [{ id: bebida.id, qtd: 1 }]);
    const TETO = { ...ANA, perfilId: 1, permissoes: ['tela.frente', 'tela.pedidos', 'pedidos.cancelar', 'pedidos.desconto'], teto: 10 };
    const td = await s.tirarAcrescimoRetirada(d.num, { acrescimo: rd.acrescimos[0].id, motivo: 'Engano' }, 'Ana', TETO);
    assert.equal(td.total, d.total);
    const e = await retirada('pronto');
    await s.ajustarPedido(e.num, { tipo: 'desconto', modo: 'valor', valor: reais(Math.round(cent(e.total) * 0.3)), motivo: 'Cliente' }, 'Dono', 'admin', DONO);
    await s.reservarRecebimento({ pedido: e.num }, ANA);
    const re = await acrescentar(e.num, [{ id: bebida.id, qtd: 1 }]);
    await s.ajustarPedido(e.num, { tipo: 'desconto', modo: 'valor', valor: reais(Math.round(cent(e.total) * 0.4)), motivo: 'Mais desconto' }, 'Dono', 'admin', DONO);
    await s.reservarRecebimento({ pedido: e.num }, ANA);
    await vaiFalhar(() => s.tirarAcrescimoRetirada(e.num, { acrescimo: re.acrescimos[0].id, motivo: 'Engano' }, 'Ana', TETO), 409, /limite de 10%/);
  });

  await t.test('conferência: "volta ao autorizado" só com o MESMO desconto de antes; a ordem de tirar não importa', async () => {
    const TETO = { ...ANA, perfilId: 1, permissoes: ['tela.frente', 'tela.pedidos', 'pedidos.cancelar', 'pedidos.desconto'], teto: 10 };
    const desconto = (num, valor, usuario = DONO) => s.ajustarPedido(num, { tipo: 'desconto', modo: 'valor', valor, motivo: 'Cliente' }, usuario.nome, usuario.perfil, usuario);
    const tirar = (num, id) => s.tirarAcrescimoRetirada(num, { acrescimo: id, motivo: 'Engano' }, 'Ana', TETO);
    /* A2a: o administrador dá 30%, a atendente acrescenta, o administrador remove o desconto, a atendente dá 10% do total
       novo e tira o acréscimo: o desconto em vigor não é o de antes, vale o limite dela (passaria de 10%) */
    const a = await retirada('pronto');
    await desconto(a.num, reais(Math.round(cent(a.total) * 0.3)));
    await s.reservarRecebimento({ pedido: a.num }, ANA);
    const ra = await acrescentar(a.num, [{ id: bebida.id, qtd: 3 }], { usuario: TETO });
    assert.ok(ra.acrescimos[0].antes.descontoEm, 'guarda qual desconto estava em vigor');
    await s.ajustarPedido(a.num, { remover: true }, 'Dono', 'admin', DONO);
    await desconto(a.num, reais(Math.floor(cent(ra.total) * 0.1)), TETO);
    await s.reservarRecebimento({ pedido: a.num }, ANA);
    await vaiFalhar(() => tirar(a.num, ra.acrescimos[0].id), 409, /limite de 10%/);
    /* A2b: dois acréscimos com o desconto do administrador em vigor; tirar o 1º e depois o 2º (e na ordem contrária) */
    for (const ordem of [[0, 1], [1, 0]]) {
      const b = await retirada('pronto');
      await desconto(b.num, reais(Math.round(cent(b.total) * 0.3)));
      await s.reservarRecebimento({ pedido: b.num }, ANA);
      await acrescentar(b.num, [{ id: bebida.id, qtd: 1 }], { usuario: TETO });
      const rb = await acrescentar(b.num, [{ id: bebida.id, qtd: 2 }], { usuario: TETO });
      const ids = rb.acrescimos.map((x) => x.id);
      await tirar(b.num, ids[ordem[0]]);
      const tb = await tirar(b.num, ids[ordem[1]]);
      assert.equal(tb.total, b.total, `tirou os dois (ordem ${ordem.join(', ')})`);
    }
    /* A2c: o administrador aumenta o desconto depois do acréscimo: tirar passa a pesar o limite de quem tira */
    const c = await retirada('pronto');
    await desconto(c.num, reais(Math.round(cent(c.total) * 0.05)));
    await s.reservarRecebimento({ pedido: c.num }, ANA);
    const rc = await acrescentar(c.num, [{ id: bebida.id, qtd: 3 }], { usuario: TETO });
    await desconto(c.num, reais(Math.round(cent(rc.total) * 0.12)));
    await s.reservarRecebimento({ pedido: c.num }, ANA);
    await vaiFalhar(() => tirar(c.num, rc.acrescimos[0].id), 409, /limite de 10%/);
    /* A2d: a própria atendente dá 10%, acrescenta, aumenta o desconto até 10% do total novo e tira: recusa */
    const d = await retirada('pronto');
    await desconto(d.num, reais(Math.floor(cent(d.total) * 0.1)), TETO);
    await s.reservarRecebimento({ pedido: d.num }, ANA);
    const rd = await acrescentar(d.num, [{ id: bebida.id, qtd: 5 }], { usuario: TETO });
    await desconto(d.num, reais(Math.floor(cent(rd.total) * 0.1)), TETO);
    await s.reservarRecebimento({ pedido: d.num }, ANA);
    await vaiFalhar(() => tirar(d.num, rd.acrescimos[0].id), 409, /limite de 10%/);
  });

  await t.test('tirar um item acrescentado: com "Cancelar pedidos e mesas", motivo e a reserva; o total volta', async () => {
    const p = await retirada('pronto');
    await s.ajustarPedido(p.num, { tipo: 'desconto', modo: 'percentual', valor: 10, motivo: 'Cliente fiel' }, 'Dono', 'admin', DONO);
    await s.reservarRecebimento({ pedido: p.num }, ANA);
    const r = await acrescentar(p.num, [{ id: bebida.id, qtd: 1 }]);
    const id = r.acrescimos[0].id;
    const semCancelar = { ...ANA, perfilId: 1, permissoes: ['tela.frente', 'tela.pedidos'] };
    await vaiFalhar(() => s.tirarAcrescimoRetirada(p.num, { acrescimo: id, motivo: 'Engano' }, 'Ana', semCancelar), 403, /Cancelar pedidos e mesas/);
    await vaiFalhar(() => s.tirarAcrescimoRetirada(p.num, { acrescimo: id, motivo: '' }, 'Ana', ANA), 400, /motivo/);
    await vaiFalhar(() => s.tirarAcrescimoRetirada(p.num, { acrescimo: id, motivo: 'Engano' }, 'Bia', BIA), 409, /sendo recebido/);
    await vaiFalhar(() => s.tirarAcrescimoRetirada(p.num, { acrescimo: 'outro', motivo: 'Engano' }, 'Ana', ANA), 409, /já mudou/);
    const t1 = await s.tirarAcrescimoRetirada(p.num, { acrescimo: id, motivo: 'Lançado por engano' }, 'Ana', ANA);
    assert.equal(t1.total, p.total);
    assert.equal(t1.itens.length, 1);
    assert.equal(t1.ajustePedido.valor, reais(Math.round(cent(p.total) * 0.1)), 'o % acompanha de volta');
    assert.deepEqual([t1.acrescimos[0].tirado.por, t1.acrescimos[0].tirado.motivo], ['Ana', 'Lançado por engano']);
    await vaiFalhar(() => s.tirarAcrescimoRetirada(p.num, { acrescimo: id, motivo: 'De novo' }, 'Ana', ANA), 409, /já mudou/);
    const cobrar = s.aCobrar(t1);
    await s.avancarPedido(p.num, { de: 'pronto', esperado: cobrar, pagamentos: [{ forma: 'pix', valor: cobrar }] }, 'Ana', 'atendente', ANA);

    /* Desconto em R$ do administrador (50%) e quem não pode dar desconto: tirar só volta ao estado já autorizado (revisão,
       07/12), então passa. Aumentar o desconto depois e tirar continua travado (teste "revisão" acima). */
    const q = await retirada('preparo');
    await s.ajustarPedido(q.num, { tipo: 'desconto', modo: 'valor', valor: reais(Math.round(cent(q.total) * 0.5)), motivo: 'Cortesia' }, 'Dono', 'admin', DONO);
    await s.reservarRecebimento({ pedido: q.num }, ANA);
    const rq = await acrescentar(q.num, [{ id: bebida.id, qtd: 5 }]);
    const tq = await s.tirarAcrescimoRetirada(q.num, { acrescimo: rq.acrescimos[0].id, motivo: 'Engano' }, 'Ana', ANA);
    assert.equal(tq.total, q.total, 'volta ao total de antes do acréscimo');
  });

  await t.test('rota: garçom não entra (tela.frente); a resposta avisa as telas e refaz a lista de clientes', async () => {
    const { subir } = require('./ajuda-servidor');
    const sv = await subir(db);
    t.after(sv.fechar);
    const criados = [];
    t.after(() => db.query('DELETE FROM usuarios WHERE id = ANY($1)', [criados]));
    const sufixo = String(Date.now()).slice(-6);
    const pessoa = async (tipo) => {
      const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ($1, $2, 'x', $3) RETURNING id, usuario, nome",
        [`Teste ${tipo}`, `${tipo.slice(0, 4)}_fra_${sufixo}`, tipo]);
      criados.push(u.id);
      return { u, cookie: `fomito_sessao=${jwt.sign({ id: u.id }, process.env.JWT_SECRET)}` };
    };
    const garcom = await pessoa('garcom');
    const atendente = await pessoa('atendente');
    const p = await retirada('preparo', { reservar: false });
    const url = `/api/frente/pedidos/${p.num}/acrescentar`;
    const negado = await sv.chamar('POST', url, { corpo: { itens: [{ id: bebida.id, qtd: 1 }], chave: chave() }, cookie: garcom.cookie });
    assert.equal(negado.status, 403);
    await s.reservarRecebimento({ pedido: p.num }, { usuario: atendente.u.usuario, nome: atendente.u.nome, perfil: 'atendente' });
    const antes = sv.contagem.limpezas;
    const certo = await sv.chamar('POST', url, { corpo: { itens: [{ id: bebida.id, qtd: 1 }], chave: chave() }, cookie: atendente.cookie });
    assert.equal(certo.status, 200, JSON.stringify(certo.json));
    assert.equal(certo.json.itens.length, 2);
    assert.ok(!('chave' in certo.json.acrescimos[0]));
    await new Promise((ok) => setTimeout(ok, 50));
    assert.equal(sv.contagem.limpezas, antes + 1, 'gravaClientes: avisa as telas e refaz a lista de clientes');
    const tirar = await sv.chamar('POST', `/api/frente/pedidos/${p.num}/tirar`, { corpo: { acrescimo: certo.json.acrescimos[0].id, motivo: 'Engano' }, cookie: garcom.cookie });
    assert.equal(tirar.status, 403);
  });
});

/* A tela (public/painel/frente.js) num navegador de mentira (node:vm): sem banco nem servidor */
test('tela: a retirada mostra o acrescentado à parte, com "Tirar", e acrescenta com a chave de envio', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const vm = require('node:vm');
  const fonte = fs.readFileSync(path.join(__dirname, '..', 'public', 'painel', 'frente.js'), 'utf8');
  const chamadas = [];
  const avisos = [];
  let resposta = {};
  let permitido = true;
  const nada = { addEventListener() {} };
  const ctx = vm.createContext({
    console, Date, JSON, Math, Number, String, Set, Map, Proxy, Promise,
    document: nada, window: nada, setInterval: () => 0, clearInterval() {}, crypto: { randomUUID: () => 'chave-de-teste-1' },
    $: () => null, toast: (msg, tipo) => avisos.push([msg, tipo]), moeda: (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`,
    pode: (k) => (k === 'pedidos.cancelar' ? permitido : k === 'tela.pedidos'), icone: () => '',
    Fomito: {
      NOMES_FORMAS: {}, iconeForma: () => '', esc: (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'),
      produto: (id) => ({ id, nome: `Produto ${id}` }),
      pedidos: { precoItem: (i) => i[4] * i[1] },
      turno: { conferir: () => true },
      comandas: { mesaTexto: (n) => `Mesa ${String(n).padStart(2, '0')}` },
      comChave: async (nome, corpo, enviar) => { chamadas.push(['chave', nome]); return enviar({ ...corpo, chave: 'k-123456789' }, { comChave: true }); },
      acao: async (metodo, url, corpo, op) => { chamadas.push([metodo, url, corpo, op]); return resposta; },
    },
  });
  vm.runInContext(fonte, ctx);
  const rodar = (codigo) => vm.runInContext(codigo, ctx);

  const lanche = [10, 1, [], '', 25, 'X-Salada'];
  const coca = [20, 2, [], '', 6, 'Refrigerante lata'];
  const p = { num: 7, itens: [lanche, coca], acrescimos: [{ id: 'a1', em: Date.now(), por: 'Ana', itens: [coca] }] };
  ctx.pedidoTeste = p;
  ctx.lanche = lanche;
  const separado = rodar('frAcrescimosDoPedido(pedidoTeste)');
  assert.equal(JSON.stringify(separado.doPedido), JSON.stringify([lanche]));
  assert.equal(JSON.stringify(separado.acrescimos.map((a) => a.id)), '["a1"]');
  /* Pedido editado depois (o trecho mudou): os itens ficam com os do pedido */
  ctx.editado = { ...p, itens: [lanche, [20, 3, [], '', 6, 'Refrigerante lata']] };
  assert.equal(rodar('frAcrescimosDoPedido(editado)').acrescimos.length, 0);
  /* Tirado: não aparece */
  ctx.tirado = { ...p, itens: [lanche], acrescimos: [{ ...p.acrescimos[0], tirado: { em: 1, por: 'Ana', motivo: 'x' } }] };
  assert.equal(rodar('frAcrescimosDoPedido(tirado)').acrescimos.length, 0);

  rodar('frente.conta = { tipo: "pedido", id: 7, estado: "minha" }');
  let html = rodar('frItensConta({ tipo: "pedido", p: pedidoTeste })');
  assert.match(html, /Do pedido/);
  assert.match(html, /Lançado pelo caixa \(Ana\)/);
  assert.match(html, /2× Refrigerante lata/);
  assert.match(html, /data-fr-tirar-acrescimo="a1"/);
  permitido = false;
  html = rodar('frItensConta({ tipo: "pedido", p: pedidoTeste })');
  assert.doesNotMatch(html, /data-fr-tirar-acrescimo/, 'sem "Cancelar pedidos e mesas", sem o botão');
  rodar('frente.conta.estado = "outro"');
  permitido = true;
  assert.doesNotMatch(rodar('frItensConta({ tipo: "pedido", p: pedidoTeste })'), /data-fr-tirar-acrescimo/, 'sem a reserva, sem o botão');
  assert.doesNotMatch(rodar('frItensConta({ tipo: "pedido", p: { num: 8, itens: [lanche] } })'), /Lançado pelo caixa/);

  /* Acrescentar na retirada: a rota nova, com a chave de envio */
  rodar('frente.conta = { tipo: "pedido", id: 7, estado: "minha" }');
  await rodar('frAcrescentar({ id: 20, nome: "Refrigerante lata", tam: null })');
  assert.deepEqual(chamadas.at(-2), ['chave', 'frente-acrescentar-7']);
  assert.equal(JSON.stringify(chamadas.at(-1).slice(0, 3)), JSON.stringify(['POST', '/frente/pedidos/7/acrescentar', { itens: [{ id: 20, qtd: 1 }], chave: 'k-123456789' }]));
  assert.equal(chamadas.at(-1)[3].comChave, true);
  assert.deepEqual(avisos.at(-1), ['Refrigerante lata acrescentado no pedido #7', 'check']);
  resposta = { repetido: true, repetidoEm: Date.now() };
  await rodar('frAcrescentar({ id: 20, nome: "Refrigerante lata", tam: null })');
  assert.match(avisos.at(-1)[0], /já estava acrescentado no pedido #7 às \d\d:\d\d\. Confira antes de acrescentar novamente\./);
  /* Mesa: continua a rota de antes */
  rodar('frente.conta = { tipo: "mesa", id: 3, estado: "minha" }');
  await rodar('frAcrescentar({ id: 20, nome: "Refrigerante lata", tam: null })');
  assert.equal(JSON.stringify(chamadas.at(-1).slice(0, 3)), JSON.stringify(['POST', '/frente/acrescentar', { mesa: 3, itens: [{ id: 20, qtd: 1 }] }]));
  /* Sem a reserva, nada é enviado */
  const n = chamadas.length;
  rodar('frente.conta = { tipo: "pedido", id: 7, estado: "outro" }');
  await rodar('frAcrescentar({ id: 20, nome: "Refrigerante lata", tam: null })');
  assert.equal(chamadas.length, n);
  /* O campo "Acrescentar item do cardápio" vale para a mesa e para a retirada (com a conta reservada) */
  assert.match(fonte, /\$\{minha && \(alvo\.tipo === "mesa" \|\| pode\("tela\.pedidos"\)\) \? frCampoBusca\("conta", \{ id: "frBuscaConta", placeholder: "Acrescentar item do cardápio" \}\) : ""\}/);
});
