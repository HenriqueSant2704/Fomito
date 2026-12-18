// Mesa: uma parte paga agora e o resto depois (Miguel, 18/12: "metade no Pix e a outra metade só depois, em qualquer forma").
//   • pagarParteMesa: cada forma entra no caixa na hora ("pago antes"), a mesa continua aberta com o que falta.
//   • Fechar conta: os pagamentos de agora completam o resto; a parte de antes passa a ser da comanda fechada.
//   • Com parte paga: sem separar por pessoa, sem mudar o serviço, a conta não fica menor que o já pago, nem cancela.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');
const { vaiFalhar } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('mesa: paga uma parte agora e o resto depois', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const mov = require('../src/caixa/movimentos');
  await abrirGaveta(s, 0);
  let mesaN = 30;
  const item = (id, preco, qtd = 1) => ({ id, qtd, preco, nome: `Item ${id}` });
  const comanda = async (rodadas) => {
    const mesa = ++mesaN;
    const total = rodadas.reduce((s2, r) => s2 + r.itens.reduce((a, i) => a + i.preco * i.qtd, 0), 0);
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES ($1, $2, $3)', [mesa, { mesa, rodadas, abertaPor: 'equipe', abertaEm: 222, nome: 'Mesa teste' }, total]);
    return mesa;
  };
  const aberta = async (mesa) => (await db.query('SELECT * FROM comandas WHERE mesa = $1 AND aberta', [mesa])).rows[0];
  const vendas = async (cond, args) => (await db.query(`SELECT id, forma, valor::int AS valor, comanda, descricao, detalhes FROM caixa_movimentos WHERE ${cond} AND status = 'ativo' AND origem = 'venda' ORDER BY id`, args)).rows;

  await t.test('metade no Pix agora; a mesa continua aberta; depois o resto no cartão fecha a conta', async () => {
    const mesa = await comanda([{ por: 'garcom', quem: 'Gil', status: 'servido', itens: [item(1, 30), item(2, 10, 2)] }]); // 50
    await vaiFalhar(() => s.pagarParteMesa(mesa, { pagamentos: [{ forma: 'pix', valor: 50 }], esperado: 50, abertaEm: 222 }, 'Gil', 'garcom'), 400, /fica paga/);
    await vaiFalhar(() => s.pagarParteMesa(mesa, { pagamentos: [{ forma: 'pix', valor: 20 }], esperado: 40, abertaEm: 222 }, 'Gil', 'garcom'), 409, /A conta mudou/);
    await vaiFalhar(() => s.pagarParteMesa(mesa, { pagamentos: [{ forma: 'convenio', valor: 20 }], esperado: 50 }, 'Gil', 'garcom'), 400, /Convênio/);
    const r = await s.pagarParteMesa(mesa, { pagamentos: [{ forma: 'pix', valor: 25 }], esperado: 50, abertaEm: 222 }, 'Gil', 'garcom');
    assert.equal(r.pago, 25);
    assert.equal(r.falta, 25);
    assert.equal(r.comanda.parteAntes.pagamentos.length, 1);
    const l = await aberta(mesa);
    assert.ok(l, 'a mesa continua aberta');
    const antes = await vendas("comanda IS NULL AND descricao LIKE $1", [`Mesa ${mesa} · parte paga antes`]);
    assert.deepEqual(antes.map((x) => [x.forma, x.valor, x.detalhes.antecipado]), [['pix', 2500, true]], 'o Pix entrou no caixa na hora');

    /* Mais um pouco agora, em dinheiro com troco */
    await s.pagarParteMesa(mesa, { pagamentos: [{ forma: 'dinheiro', valor: 5, recebido: 10 }], esperado: 50 }, 'Gil', 'garcom');
    /* Com parte paga: separar por pessoa e cancelar recusam; tirar item que deixa a conta menor que o pago, também */
    await vaiFalhar(() => s.receberParte(mesa, { itens: [{ rodada: 0, item: 0, qtd: 1, id: 1 }], pagamentos: [{ forma: 'pix', valor: 30 }], esperado: 30 }, 'Gil', 'garcom'), 409, /pagos antes/);
    await vaiFalhar(() => s.cancelarComanda(mesa, { motivo: 'teste' }, 'Dono'), 409, /pagos antes/);
    await vaiFalhar(() => s.tirarItemComanda(mesa, 0, 0, { motivo: 'teste' }, 'Dono', { perfil: 'admin', usuario: 'dono', nome: 'Dono' }), 409, /não pode ficar menor/);
    /* Tirar 1 refri (fica 40, pago 30): pode */
    await s.tirarItemComanda(mesa, 0, 1, { qtd: 1, motivo: 'teste' }, 'Dono', { perfil: 'admin', usuario: 'dono', nome: 'Dono' });

    /* Fechar mandando o total inteiro (tela antiga): recusa dizendo o que falta */
    await vaiFalhar(() => s.fecharComanda(mesa, { pagamentos: [{ forma: 'credito', valor: 40 }], esperado: 40 }, 'Gil', 'garcom'), 400, /falta R\$ 10,00/);
    const f = await s.fecharComanda(mesa, { pagamentos: [{ forma: 'credito', valor: 10 }], esperado: 40, abertaEm: 222 }, 'Gil', 'garcom');
    assert.equal(await aberta(mesa), undefined, 'mesa livre');
    assert.equal(f.forma, 'misto');
    assert.deepEqual(f.pagamentos.map((p) => [p.forma, p.valor, !!p.antes]), [['pix', 25, true], ['dinheiro', 5, true], ['credito', 10, false]]);
    const ls = await vendas('comanda = $1', [f.numero]);
    assert.deepEqual(ls.map((x) => [x.forma, x.valor]), [['pix', 2500], ['dinheiro', 500], ['credito', 1000]], 'as partes de antes passam a ser da comanda');
    assert.ok(ls.every((x) => x.descricao === `Mesa ${mesa} · comanda #${f.numero}`), 'mesma descrição em todas');
    /* Movimentações: o detalhe junta as 3 partes */
    const d = await mov.detalhe(ls[0].id, { perfil: 'admin', usuario: 'dono', nome: 'Dono' });
    assert.equal(d.emPartes.partes.length, 3);
    assert.equal(d.emPartes.total, 4000);
  });

  await t.test('sem parte paga, o fechar conta continua igual', async () => {
    const mesa = await comanda([{ por: 'garcom', quem: 'Gil', status: 'servido', itens: [item(1, 30)] }]);
    const f = await s.fecharComanda(mesa, { pagamentos: [{ forma: 'pix', valor: 30 }], esperado: 30 }, 'Gil', 'garcom');
    assert.equal(f.forma, 'pix');
    assert.equal(f.pagamentos.length, 1);
  });
});
