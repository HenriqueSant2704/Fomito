// A conta da mesa só fecha com tudo servido (decisão do dono, 12/12): "a comanda tem que ser fechada quando o produto
// foi servido". Pedido não aceito, em preparo ou pronto (esperando o garçom levar) segura o fechamento: no Fechar conta,
// na conta separada por pessoa e no "Receber várias juntas" da Frente de caixa. Sem a ajuda-servir (a regra de verdade).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { zerar, abrirGaveta, ADMIN, pular } = require('./ajuda-banco');
const { vaiFalhar } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('mesa só fecha com tudo servido', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  await abrirGaveta(s, 0);
  let mesaN = 40;
  const item = (id, preco, qtd = 1) => ({ id, qtd, preco, nome: `Item ${id}` });
  const comanda = async (rodadas) => {
    const mesa = ++mesaN;
    const total = rodadas.reduce((s2, r) => s2 + r.itens.reduce((a, i) => a + i.preco * i.qtd, 0), 0);
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES ($1, $2, $3)', [mesa, { mesa, rodadas, abertaPor: 'equipe', abertaEm: 222 }, total]);
    return mesa;
  };
  const aberta = async (mesa) => (await db.query('SELECT * FROM comandas WHERE mesa = $1 AND aberta', [mesa])).rows[0];
  const movimentos = async () => Number((await db.query('SELECT count(*) FROM caixa_movimentos')).rows[0].count);

  await t.test('não aceito, em preparo ou pronto: o Fechar conta recusa e diz o que falta servir', async () => {
    for (const status of ['recebido', 'preparo', 'pronto']) {
      const mesa = await comanda([
        { por: 'garcom', quem: 'Gil', status: 'servido', itens: [item(1, 20)] },
        { por: 'garcom', quem: 'Gil', status, itens: [item(2, 15, 2)] },
      ]);
      const antes = await movimentos();
      const esperado = { recebido: 'ainda não aceito', preparo: 'em preparo', pronto: 'pronto, falta marcar como servido' }[status];
      await vaiFalhar(() => s.fecharComanda(mesa, { pagamentos: [{ forma: 'pix', valor: 50 }], esperado: 50 }, 'Gil', 'garcom'), 409,
        new RegExp(`Mesa ${mesa} só pode ser fechada depois que tudo for servido\\. Falta servir: 2× Item 2 \\(${esperado}\\)`));
      assert.ok(await aberta(mesa), 'a mesa continua aberta');
      assert.equal(await movimentos(), antes, 'nada entrou no caixa');
    }
  });

  await t.test('servido o que faltava, a conta fecha', async () => {
    const mesa = await comanda([
      { por: 'garcom', quem: 'Gil', status: 'servido', itens: [item(1, 20)] },
      { por: 'garcom', quem: 'Gil', status: 'pronto', semCozinha: true, itens: [item(3, 6)] },
    ]);
    await vaiFalhar(() => s.fecharComanda(mesa, { pagamentos: [{ forma: 'pix', valor: 26 }], esperado: 26 }, 'Gil', 'garcom'), 409, /Falta servir: 1× Item 3/);
    await s.statusRodada(mesa, 1, 'servido', 'garcom', 'Gil');
    const f = await s.fecharComanda(mesa, { pagamentos: [{ forma: 'pix', valor: 26 }], esperado: 26 }, 'Gil', 'garcom');
    assert.equal(f.total, 26);
    assert.equal(await aberta(mesa), undefined, 'mesa livre');
  });

  await t.test('cliente foi embora sem o pedido: tirar da conta libera o fechamento', async () => {
    const mesa = await comanda([
      { por: 'garcom', quem: 'Gil', status: 'servido', itens: [item(1, 20)] },
      { por: 'garcom', quem: 'Gil', status: 'preparo', itens: [item(4, 30)] },
    ]);
    await s.tirarItemComanda(mesa, 1, 0, { qtd: 1, motivo: 'Cliente desistiu' }, 'Ana', ADMIN);
    const f = await s.fecharComanda(mesa, { pagamentos: [{ forma: 'pix', valor: 20 }], esperado: 20 }, 'Ana', 'admin');
    assert.equal(f.total, 20);
  });

  await t.test('separar por pessoa: pronto também não sai antes de servido', async () => {
    const mesa = await comanda([
      { por: 'garcom', quem: 'Gil', status: 'servido', itens: [item(1, 20)] },
      { por: 'garcom', quem: 'Gil', status: 'pronto', itens: [item(5, 10)] },
    ]);
    await vaiFalhar(() => s.receberParte(mesa, { itens: [{ rodada: 1, item: 0, qtd: 1, id: 5 }], pagamentos: [{ forma: 'pix', valor: 10 }], esperado: 10 }, 'Gil', 'garcom'), 409, /não foram servidos/);
    /* quem já foi servido paga a sua parte normalmente */
    const r = await s.receberParte(mesa, { itens: [{ rodada: 0, item: 0, qtd: 1, id: 1 }], pessoa: 'João', pagamentos: [{ forma: 'pix', valor: 20 }], esperado: 20 }, 'Gil', 'garcom');
    assert.equal(r.tudo, false);
    assert.equal(Number((await aberta(mesa)).total), 10);
  });

  await t.test('Frente de caixa, receber várias juntas: mesa com pedido por servir recusa tudo', async () => {
    const m1 = await comanda([{ por: 'garcom', quem: 'Gil', status: 'servido', itens: [item(1, 20)] }]);
    const m2 = await comanda([{ por: 'garcom', quem: 'Gil', status: 'recebido', itens: [item(2, 15)] }]);
    const antes = await movimentos();
    await vaiFalhar(() => s.receberJuntas({ contas: [{ tipo: 'mesa', id: m1, esperado: 20 }, { tipo: 'mesa', id: m2, esperado: 15 }],
      pagamentos: [{ forma: 'pix', valor: 35 }], chave: 'juntas-servir-1234' }, 'Ana', 'admin', ADMIN), 409, new RegExp(`Mesa ${m2} só pode ser fechada`));
    assert.ok(await aberta(m1), 'a mesa servida também continua aberta (nada foi gravado)');
    assert.equal(await movimentos(), antes);
  });
});

test('telas: Fechar conta mostra o que falta servir (garçom, Comandas do painel e Frente de caixa)', () => {
  const ler = (f) => fs.readFileSync(path.join(__dirname, '..', 'public', f), 'utf8');
  const garcom = ler('garcom/garcom.js');
  assert.match(garcom, /if \(!parte && comandas\.faltaServir\(mesa\?\.comanda\)\.length\) return abrirFaltaServir\(mesa\);/);
  assert.match(garcom, /Ainda não dá para fechar a conta\./);
  assert.match(garcom, /const naCozinha = \(r\) => r\.status !== "servido";/);
  assert.match(ler('compartilhado/js/comandas.js'), /const faltaServir = \(c\) =>/);
  const frente = ler('painel/frente.js');
  assert.match(frente, /Falta servir/);
  assert.match(frente, /porServir/);
});
