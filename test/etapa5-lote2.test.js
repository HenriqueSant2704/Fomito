// Etapa 5 · lote 2: o servidor pelo cadastro das formas de pagamento.
//   • conferirPagamento: a forma vem do cadastro e o canal é conferido (400 fora do canal); "Pago no app" só no antecipado;
//     desde o lote 8, só as ligadas (até o lote 7, as 4 antigas eram aceitas mesmo desligadas).
//   • grupo e tipo pelo cadastro: saldo por forma (SQL_GRUPO), totais da sessão por tipo (vales só como informação).
//   • caixa: a lista e o caixa padrão da forma (caixasParaReceber, destinoDoPagamento e compartilhado/js/caixas-receber.js).
//   • criar pedido, mesa e Frente de caixa pelo canal; "outros" do fechamento; relatório e lançamento manual com as formas novas.
// Sem configurar nada, nada muda: ver etapa5-publicacao-neutra.test.js.
process.env.ESTOQUE = '1'; // a Frente de caixa de teste usa o mesmo preparo da Etapa 3
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, ADMIN, pular } = require('./ajuda-banco');
const { prepararFrente, chave, vaiFalhar } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('etapa 5 · lote 2: servidor pelo cadastro das formas', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const formas = require('../src/formas');
  const regras = require('../src/regras');
  const mov = require('../src/caixa/movimentos');
  const sessoes = require('../src/caixa/sessoes');
  const ponte = require('../src/caixa/ponte');
  const receber = require('../public/compartilhado/js/caixas-receber.js');
  const { bebida, restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  const idDo = async (papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;
  const gaveta = await idDo('gaveta');
  const maq = await idDo('maquininha');
  const banco = await idDo('banco');
  await db.query("UPDATE caixa_contas SET usuarios = '{Ana}' WHERE id = $1", [gaveta]); // a gaveta é da Ana
  /* Formas novas como o lote 7 vai permitir: "Crédito Stone" só no balcão, nas duas maquininhas (gaveta e maquininha),
     com a maquininha de padrão; "Débito do salão" só na mesa */
  await db.query(`INSERT INTO formas_pagamento (codigo, nome, tipo, ativa, canais, caixas, caixa_padrao, ordem) VALUES
    ('f90', 'Crédito Stone', 'credito', true, '{balcao}', $1, $2, 20), ('f91', 'Débito do salão', 'debito', true, '{mesa}', $3, NULL, 21)`,
  [[gaveta, maq], maq, [maq]]);
  formas.invalidar();
  await abrirGaveta(s, 0);
  const sessaoGaveta = async () => (await db.query('SELECT id FROM caixa_sessoes WHERE caixa = $1 AND aberta', [gaveta])).rows[0].id;
  const ultimo = async () => (await db.query('SELECT caixa, forma, valor FROM caixa_movimentos ORDER BY id DESC LIMIT 1')).rows[0];

  await t.test('conferirPagamento: a forma do cadastro e o canal', async () => {
    await vaiFalhar(() => regras.conferirPagamento({ forma: 'f90', valor: 10 }, { canal: 'mesa' }), 400, /^Crédito Stone não é aceito na mesa\. Escolha outra forma de pagamento\.$/);
    assert.deepEqual(await regras.conferirPagamento({ forma: 'f90', valor: 10 }, { canal: 'frente' }), { forma: 'f90', valor: 10 });
    await vaiFalhar(() => regras.conferirPagamento({ forma: 'vale', valor: 10 }), 400, /^A forma Vale-refeição está desligada\. Atualize a página/); // desligada (lote 8)
    await vaiFalhar(() => regras.conferirPagamento({ forma: 'convenio', valor: 10 }), 400, /inválida/);
    await vaiFalhar(() => regras.conferirPagamento({ forma: 'cheque', valor: 10 }), 400, /inválida/);
    /* Lote 8: as de antes também só ligadas (tela antiga em cache recebe o aviso para atualizar; nada é gravado) */
    await db.query("UPDATE formas_pagamento SET ativa = false WHERE codigo = 'credito'");
    formas.invalidar();
    await vaiFalhar(() => regras.conferirPagamento({ forma: 'credito', valor: 10 }, { canal: 'entrega' }), 400, /está desligada\. Atualize a página/);
    /* A correção na mesma forma de uma venda que já entrou continua valendo */
    assert.equal((await regras.conferirPagamento({ forma: 'credito', valor: 10 }, { relancamento: true })).forma, 'credito');
    await db.query("UPDATE formas_pagamento SET ativa = true WHERE codigo = 'credito'");
    /* "Pago no app" ligado: só no pagamento antecipado */
    await db.query("UPDATE formas_pagamento SET ativa = true WHERE codigo = 'app'");
    formas.invalidar();
    await vaiFalhar(() => regras.conferirPagamento({ forma: 'app', valor: 10 }, { canal: 'entrega' }), 400, /^Pago no app não é aceito na entrega\./);
    assert.equal((await regras.conferirPagamento({ forma: 'app', valor: 10 }, { canal: 'entrega', antecipado: true })).forma, 'app');
    await db.query("UPDATE formas_pagamento SET ativa = false WHERE codigo = 'app'");
    formas.invalidar();
  });

  await t.test('caixa: a lista e o padrão da forma (antes do caixa da pessoa)', async () => {
    const lista = await ponte.caixasParaReceber();
    const daMaq = lista.find((k) => k.id === maq);
    assert.ok(daMaq.formas.includes('f90') && daMaq.formas.includes('credito'));
    assert.deepEqual(daMaq.padraoDas, ['f90']);
    assert.ok(!lista.find((k) => k.id === banco).formas.includes('f90'));
    /* A Ana é dona da gaveta, mas o padrão do Crédito Stone é a maquininha */
    assert.equal(receber.padrao(lista, 'f90', 'Ana').id, maq);
    assert.equal(receber.padrao(lista, 'dinheiro', 'Ana').id, gaveta, 'o dinheiro continua no caixa da pessoa');
    assert.deepEqual(receber.opcoes(lista, 'f90', 'Ana').map((k) => k.id), [maq, gaveta]);
    /* Lista sem os campos do cadastro (tela antiga): a regra de antes, pelo recebe */
    const antiga = lista.map(({ formas: _f, padraoDas: _p, ...k }) => k);
    assert.equal(receber.padrao(antiga, 'f90', 'Ana'), null);
    assert.equal(receber.padrao(antiga, 'credito', 'Ana').id, maq);
  });

  await t.test('venda no balcão: entra no caixa padrão da forma; o escolhido precisa estar na lista dela', async () => {
    await s.vendaRapida({ descricao: 'Refri', forma: 'f90', valor: 10 }, 'Ana');
    assert.deepEqual(await ultimo(), { caixa: maq, forma: 'f90', valor: '1000' });
    await s.vendaRapida({ descricao: 'Refri', forma: 'f90', valor: 7, caixa: gaveta }, 'Ana');
    assert.deepEqual(await ultimo(), { caixa: gaveta, forma: 'f90', valor: '700' });
    await vaiFalhar(() => s.vendaRapida({ descricao: 'Refri', forma: 'f90', valor: 7, caixa: banco }, 'Ana'), 400, /^Conta Pix \/ Banco não recebe Crédito Stone\. Escolha outro caixa\.$/);
    await vaiFalhar(() => s.vendaRapida({ descricao: 'Refri', forma: 'f91', valor: 7 }, 'Ana'), 400, /Débito do salão não é aceito na retirada e na Frente de caixa/);
  });

  await t.test('grupo e tipo pelo cadastro: saldo por forma, totais da sessão e os vales só como informação', async () => {
    assert.equal((await mov.saldosPorForma(db, [maq]))[maq].cartao, 1000, 'Crédito Stone é cartão');
    const t1 = await sessoes.totais(db, await sessaoGaveta());
    assert.equal(t1.credito, 700, 'crédito soma todas as formas de tipo crédito');
    assert.equal('vales' in t1, false, 'sem vale, o campo nem aparece (publicação neutra)');
    await db.query("UPDATE formas_pagamento SET ativa = true, caixas = $1 WHERE codigo = 'vale'", [[gaveta]]);
    formas.invalidar();
    await s.vendaRapida({ descricao: 'Almoço', forma: 'vale', valor: 25 }, 'Ana');
    assert.deepEqual(await ultimo(), { caixa: gaveta, forma: 'vale', valor: '2500' });
    const t2 = await sessoes.totais(db, await sessaoGaveta());
    assert.equal(t2.vales, 2500, 'os vales aparecem à parte');
    assert.equal(t2.credito, 700, 'e não entram no cartão');
    assert.equal(t2.entrou, t1.entrou, 'nem no dinheiro');
    assert.equal((await mov.saldosPorForma(db, [gaveta]))[gaveta].outros, 2500);
  });

  await t.test('fechamento: o cartão e o Pix do caixa (outrosDoCaixa) incluem as formas novas e, desde o lote 3b, os vales (plano, item 3)', async () => {
    const outros = await ponte.outrosDoCaixa(db, gaveta);
    assert.deepEqual(outros, { f90: 700, vale: 2500 });
  });

  await t.test('mesa e Frente de caixa pelo canal', async () => {
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES (7, $1, 20)', [{ mesa: 7, rodadas: [], abertaPor: 'equipe', abertaEm: Date.now() }]);
    await vaiFalhar(() => s.fecharComanda(7, { pagamentos: [{ forma: 'f90', valor: 20 }], esperado: 20 }, 'Gil', 'garcom'), 400, /Crédito Stone não é aceito na mesa/);
    const preco = bebida.preco;
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 1 }], pagamentos: [{ forma: 'f91', valor: preco }] }, 'Ana', 'atendente'), 400, /^Débito do salão não é aceito na retirada e na Frente de caixa./); // lote 3b: a mensagem do canal
    const p = await s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 1 }], pagamentos: [{ forma: 'f90', valor: preco }] }, 'Ana', 'atendente');
    assert.ok(p.num);
    assert.deepEqual(await ultimo(), { caixa: maq, forma: 'f90', valor: String(Math.round(preco * 100)) });
  });

  await t.test('criar pedido: as formas ligadas do canal no cadastro', async () => {
    const entrega = { painel: true, modo: 'entrega', cliente: 'Lucas', telefone: '17992319542', rua: 'Rua 6', numero: '10', bairro: 'Centro', itens: [{ id: bebida.id, qtd: 1 }] };
    await vaiFalhar(() => s.criarPedido({ ...entrega, pag: 'f90' }, { equipe: true, por: 'Ana' }), 400, /Escolha a forma de pagamento/);
    await db.query("UPDATE formas_pagamento SET canais = '{balcao,entrega}' WHERE codigo = 'f90'");
    formas.invalidar();
    assert.equal((await s.criarPedido({ ...entrega, pag: 'f90' }, { equipe: true, por: 'Ana' })).pag, 'f90');
  });

  await t.test('relatório de formas e lançamento manual com o cadastro', async () => {
    const r = await require('../src/caixa/relatorios').gerar('formas', { periodo: '7dias' }, ADMIN);
    const nomes = Object.fromEntries(r.formas.map((x) => [x.forma, x.nome]));
    assert.equal(nomes.f90, 'Crédito Stone');
    assert.equal(nomes.vale, 'Vale-refeição');
    await vaiFalhar(() => mov.lancarManual({ caixa: gaveta, direcao: 'entrada', valor: 5, forma: 'convenio', descricao: 'x' }, ADMIN), 400, /^Forma de pagamento inválida\.$/);
    await vaiFalhar(() => mov.lancarManual({ caixa: gaveta, direcao: 'entrada', valor: 5, forma: 'cheque', descricao: 'x' }, ADMIN), 400, /^Forma de pagamento inválida\.$/);
    /* f90 passa da forma (o erro, se houver, é de outro campo) */
    await assert.rejects(mov.lancarManual({ caixa: gaveta, direcao: 'entrada', valor: 5, forma: 'f90', descricao: '' }, ADMIN), (e) => !/Forma de pagamento/.test(e.message));
  });
});
