// Etapa 3 · Lote 8: correções da revisão independente do servidor (cenários do revisor, rev3-achados) e a devolução
// de hoje da venda da Frente de caixa de um dia já fechado (decisão do dono, 06/12: "igual ao pedido pago").
process.env.ESTOQUE = '1'; // estoque desligado por padrão desde 06/12/2026: estes testes cobrem a baixa automática
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, fecharGaveta, pular } = require('./ajuda-banco');
if (!pular) require('./ajuda-servir').servirAntesDeFechar(require('../src/servicos')); // 12/12: a mesa só fecha servida (ajuda-servir.js)
const { prepararFrente, chave, vaiFalhar, contagem, saldo, turnoAntigo, cent, reais } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const ANA = { usuario: 'ana', nome: 'Ana', perfil: 'atendente' };
const LEO = { usuario: 'leo', nome: 'Leo', perfil: 'garcom' };
const DONO = { usuario: 'dono', nome: 'Dono', perfil: 'admin' };
const CPF = '52998224725';

async function preparar() {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  return { db, loja, s, ...(await prepararFrente(db, loja)) };
}
const pedidoDe = async (db, s, num) => s.pedidoDaLinha((await db.query('SELECT * FROM pedidos WHERE num = $1', [num])).rows[0]);

test('revisão do servidor da Etapa 3: achados corrigidos', { skip: pular }, async (t) => {
  const { db, loja, s, bebida, agua, lanche, restaurar } = await preparar();
  t.after(restaurar);
  await abrirGaveta(s, 0);

  await t.test('A1: a mesma chave com outro conteúdo, ou com a venda desfeita, recusa (409)', async () => {
    const k = chave();
    const corpo = { chave: k, itens: [{ id: bebida.id, qtd: 1 }], pagamentos: [{ forma: 'pix', valor: bebida.preco }] };
    const v1 = await s.venderNaFrente(corpo, 'Ana', 'atendente');
    assert.ok(v1.frenteHash, 'o pedido guarda o conteúdo da venda');
    const igual = await s.venderNaFrente(corpo, 'Ana', 'atendente');
    assert.deepEqual([igual.num, igual.repetida], [v1.num, true], 'o reenvio igual devolve a venda gravada');
    const outra = { chave: k, itens: [{ id: agua.id, qtd: 3 }], pagamentos: [{ forma: 'credito', valor: reais(3 * cent(agua.preco)) }] };
    await vaiFalhar(() => s.venderNaFrente(outra, 'Ana', 'atendente'), 409, new RegExp(`já foi registrada \\(#${v1.num}\\) com outros itens ou valores`));
    await vaiFalhar(() => s.venderNaFrente({ ...corpo, telefone: '17911112222' }, 'Ana', 'atendente'), 409, /outros itens ou valores/);
    await s.desfazerVendaFrente(v1.num, { motivo: 'teste' }, 'Dono');
    await vaiFalhar(() => s.venderNaFrente(corpo, 'Ana', 'atendente'), 409, /desfeita/);
    const { rows: [n] } = await db.query("SELECT count(*)::int AS n FROM pedidos WHERE dados ? 'frenteChave' AND dados->>'frenteChave' = $1", [k]);
    assert.equal(n.n, 1);
  });

  await t.test('A2: parte de menos de 1 centavo é recusada e nada é gravado', async () => {
    const antes = await contagem(db);
    await vaiFalhar(() => s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 1 }], pagamentos: [{ forma: 'pix', valor: bebida.preco }, { forma: 'debito', valor: 0.004 }] }, 'Ana', 'atendente'), 400, /valor do pagamento/);
    assert.deepEqual(await contagem(db), antes);
  });

  await t.test('A3: desconto exige o total mostrado (fecharComanda, pagarPedido, avancarPedido)', async () => {
    const c = await s.lancarNaComanda(3, [{ id: bebida.id, qtd: 2 }], { por: 'garcom', nome: 'Mesa tres', quem: 'Leo', usuario: LEO });
    const cobrado = reais(cent(c.total) - 100); // R$ 1,00 de desconto combinado sobre o total que via
    const c2 = await s.acrescentarNaConta(3, [{ id: agua.id, qtd: 2 }], 'Ana'); // enquanto isso, o caixa acrescenta
    const antes = await contagem(db);
    const fechar = (extra) => s.fecharComanda(3, { pagamentos: [{ forma: 'pix', valor: cobrado }], ajuste: { cobrado, motivo: 'cliente fiel' }, ...extra }, 'Dono', 'admin', DONO);
    await vaiFalhar(() => fechar({}), 400, /A tela está desatualizada\. Atualize a página\./); // garçom antigo (revisão final)
    await vaiFalhar(() => fechar({ esperado: c.total }), 409, /A conta mudou/);
    assert.deepEqual(await contagem(db), antes, 'o desconto de R$ 41 não entrou em silêncio');
    const novoCobrado = reais(cent(c2.total) - 100);
    const f = await s.fecharComanda(3, { pagamentos: [{ forma: 'pix', valor: novoCobrado }], ajuste: { cobrado: novoCobrado, motivo: 'cliente fiel' }, esperado: c2.total }, 'Dono', 'admin', DONO);
    assert.equal(f.ajusteValor.diferenca, -1, 'o desconto combinado, sobre o total novo');
    /* Sem desconto, a mesa fecha sem o esperado (garçom em cache): o total é conferido pelos pagamentos */
    const m = await s.lancarNaComanda(4, [{ id: bebida.id, qtd: 1 }], { por: 'garcom', nome: 'Mesa quatro', quem: 'Leo', usuario: LEO });
    await s.fecharComanda(4, { pagamentos: [{ forma: 'pix', valor: m.total }] }, 'Leo', 'garcom', LEO);

    /* Pedido: desconto e Pix/cartão exigem o esperado; dinheiro sem desconto continua sem */
    const novo = async () => {
      const p = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Retirada', itens: [{ id: lanche.id, qtd: 1 }] }, { equipe: true, por: 'Ana', perfil: 'atendente' });
      await s.avancarPedido(p.num, { de: 'novo' }, 'Ana', 'atendente', ANA);
      await s.avancarPedido(p.num, { de: 'preparo' }, 'Ana', 'atendente', ANA);
      return p;
    };
    const p = await novo();
    const menos = reais(cent(p.total) - 100);
    await vaiFalhar(() => s.pagarPedido(p.num, { forma: 'pix' }, 'Ana', 'atendente', ANA), 400, /Atualize a página/);
    await vaiFalhar(() => s.pagarPedido(p.num, { forma: 'dinheiro', recebido: 100, ajuste: { cobrado: menos, motivo: 'Cortesia' } }, 'Dono', 'admin', DONO), 400, /Confira o total/);
    await vaiFalhar(() => s.avancarPedido(p.num, { de: 'pronto', forma: 'credito' }, 'Ana', 'atendente', ANA), 400, /Atualize a página/);
    await vaiFalhar(() => s.avancarPedido(p.num, { de: 'pronto', pagamentos: [{ forma: 'pix', valor: p.total }] }, 'Ana', 'atendente', ANA), 400, /Atualize a página/);
    await vaiFalhar(() => s.avancarPedido(p.num, { de: 'pronto', forma: 'dinheiro', recebido: 100, ajuste: { cobrado: menos, motivo: 'Cortesia' } }, 'Dono', 'admin', DONO), 400, /Confira o total/);
    const pago = await s.avancarPedido(p.num, { de: 'pronto', forma: 'dinheiro', recebido: 100 }, 'Ana', 'atendente', ANA);
    assert.equal(pago.status, 'concluido', 'dinheiro sem desconto continua sem o esperado (o recebido cobre o total)');
    const q = await novo();
    const ok = await s.pagarPedido(q.num, { forma: 'pix', esperado: q.total }, 'Ana', 'atendente', ANA);
    assert.ok(ok.pagoAntecipado);
    await s.avancarPedido(q.num, { de: 'pronto' }, 'Ana', 'atendente', ANA);
  });

  await t.test('A4 (decisão do dono, confirmado): o caixa acrescenta na comanda aberta pelo cliente sem a palavra-chave', async () => {
    await s.lancarNaComanda(5, [{ id: bebida.id, qtd: 1 }], { por: 'qr', nome: 'Cliente QR', dispositivo: 'aparelho-rev3a4' });
    await vaiFalhar(() => s.lancarNaComanda(5, [{ id: agua.id, qtd: 1 }], { por: 'atendente', quem: 'Ana', usuario: ANA }), 403, /palavra-chave/);
    const c = await s.acrescentarNaConta(5, [{ id: agua.id, qtd: 1 }], 'Ana');
    assert.equal(c.rodadas.length, 2);
    await s.cancelarComanda(5, { motivo: 'teste' }, 'Dono');
  });

  await t.test('A5: a consulta da chave usa o índice pedidos_frente_chave', async () => {
    await db.query('BEGIN');
    try {
      await db.query('SET LOCAL enable_seqscan = off');
      const { rows } = await db.query("EXPLAIN SELECT * FROM pedidos WHERE dados ? 'frenteChave' AND dados->>'frenteChave' = $1", ['abcdefgh']);
      assert.match(rows.map((r) => r['QUERY PLAN']).join(' | '), /pedidos_frente_chave/);
    } finally {
      await db.query('ROLLBACK');
    }
    const codigo = require('fs').readFileSync(require('path').join(__dirname, '..', 'src', 'servicos.js'), 'utf8');
    assert.match(codigo, /WHERE dados \? 'frenteChave' AND dados->>'frenteChave' = \$1/, 'o código usa o mesmo predicado');
  });

  await t.test('A6: a taxa de resposta das avaliações não conta a venda da frente', async () => {
    const avaliacoes = require('../src/avaliacoes');
    const antes = (await avaliacoes.doPainel()).concluidos30;
    await db.query("INSERT INTO clientes (telefone, nome) VALUES ('17977776661', 'Teo') ON CONFLICT DO NOTHING");
    await s.venderNaFrente({ chave: chave(), telefone: '17977776661', itens: [{ id: agua.id, qtd: 1 }], pagamentos: [{ forma: 'pix', valor: agua.preco }] }, 'Ana', 'atendente');
    assert.equal((await avaliacoes.doPainel()).concluidos30, antes);
  });

  await t.test('A7 (regra de sempre): rodada servida pelo caixa e tirada não devolve o estoque; venda da frente desfeita devolve', async () => {
    const estoque = require('../src/estoque');
    const item = await estoque.criarItem({ nome: `Copo rev3 ${Date.now()}`, unidade: 'un', tipo: 'revenda', atual: 10 }, 'Dono');
    const cardapio = structuredClone(loja.obter().cardapio);
    cardapio.produtos = cardapio.produtos.map((x) => (x.id === agua.id ? { ...x, ficha: [{ item: item.id, qtd: 1, rotulo: item.nome, mostra: false, tira: false }] } : x));
    await loja.salvarCardapio(cardapio);
    await loja.salvarConfig({ ...loja.obter().config, estoque: { automatico: true } });
    const atual = async () => Number((await db.query('SELECT atual FROM estoque_itens WHERE id = $1', [item.id])).rows[0].atual);
    try {
      await s.lancarNaComanda(7, [{ id: lanche.id, qtd: 1 }], { por: 'garcom', nome: 'Mesa sete', quem: 'Leo', usuario: LEO });
      const c = await s.acrescentarNaConta(7, [{ id: agua.id, qtd: 3 }], 'Ana');
      assert.equal(await atual(), 7);
      await s.cancelarRodada(7, c.rodadas.length - 1, { motivo: 'lançado na mesa errada' }, 'Ana');
      assert.equal(await atual(), 7, 'rodada servida: o estoque não volta');
      const v = await s.venderNaFrente({ chave: chave(), itens: [{ id: agua.id, qtd: 2 }], pagamentos: [{ forma: 'pix', valor: reais(2 * cent(agua.preco)) }] }, 'Ana', 'atendente');
      assert.equal(await atual(), 5);
      await s.desfazerVendaFrente(v.num, { motivo: 'teste' }, 'Dono');
      assert.equal(await atual(), 7);
      await s.cancelarComanda(7, { motivo: 'teste' }, 'Dono');

      /* Convênio desfeito pela página Convênios (decisão do dono, 06/12): o estoque da venda da frente volta */
      const tel = '17955554441';
      await s.definirConvenio(tel, { ativo: true, cpf: CPF, limite: 0, diaFechamento: 10, empresa: 'Oficina', nome: 'Carlos' }, 'Dono');
      const vc = await s.venderNaFrente({ chave: chave(), telefone: tel, itens: [{ id: agua.id, qtd: 2 }], pagamentos: [{ forma: 'convenio' }] }, 'Ana', 'atendente');
      assert.equal(await atual(), 5);
      const ext = await s.extratoConvenio(tel);
      assert.equal(ext.compras.find((x) => x.num === vc.num).descricao, `Frente de caixa #${vc.num}`, 'o extrato diz que foi na Frente de caixa');
      await s.estornarConvenio(tel, { num: vc.num, motivo: 'Lançado errado' }, 'Dono');
      assert.equal(await atual(), 7, 'o estoque volta');
      assert.ok((await pedidoDe(db, s, vc.num)).estoque.devolvidoEm);
    } finally {
      await loja.salvarConfig({ ...loja.obter().config, estoque: { automatico: false } });
    }
  });

  await t.test('escolha incluída bloqueada mesmo sem opções disponíveis (venda e acrescentar)', async () => {
    const cardapio = structuredClone(loja.obter().cardapio);
    cardapio.produtos = cardapio.produtos.map((x) => (x.id === bebida.id ? { ...x, escolha: { cat: 'categoria-sem-produtos', titulo: 'Escolha', fora: [] } } : x));
    await loja.salvarCardapio(cardapio);
    try {
      await vaiFalhar(() => s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 1 }], pagamentos: [{ forma: 'pix', valor: bebida.preco }] }, 'Ana', 'atendente'), 409, /item incluso/);
      await s.lancarNaComanda(8, [{ id: lanche.id, qtd: 1 }], { por: 'garcom', nome: 'Mesa oito', quem: 'Leo', usuario: LEO });
      await vaiFalhar(() => s.acrescentarNaConta(8, [{ id: bebida.id, qtd: 1 }], 'Ana'), 409, /item incluso/);
      await s.cancelarComanda(8, { motivo: 'teste' }, 'Dono');
    } finally {
      cardapio.produtos = cardapio.produtos.map((x) => (x.id === bebida.id ? { ...x, escolha: null } : x));
      await loja.salvarCardapio(cardapio);
    }
  });

  await t.test('mais pedidos do cliente sem os itens "Somente na loja"', async () => {
    const cardapio = structuredClone(loja.obter().cardapio);
    cardapio.produtos = cardapio.produtos.map((x) => (x.id === bebida.id ? { ...x, online: false } : x));
    await loja.salvarCardapio(cardapio);
    try {
      await s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 5 }], pagamentos: [{ forma: 'pix', valor: reais(5 * cent(bebida.preco)) }] }, 'Ana', 'atendente');
      const { estado } = require('../src/estado');
      const pedir = async (usuario, tela) => { let r; await estado({ query: { v: '', ...(tela ? { tela } : {}) }, usuario, cliente: null, get: () => '', ip: '127.0.0.1' }, { json: (x) => { r = x; } }); return r; };
      assert.ok((await pedir(DONO)).maisPedidos.includes(bebida.id), 'a equipe vê');
      assert.ok(!(await pedir(null)).maisPedidos.includes(bebida.id), 'o cliente não recebe');
      assert.ok(!(await pedir(DONO, 'cliente')).maisPedidos.includes(bebida.id));
    } finally {
      cardapio.produtos = cardapio.produtos.map((x) => (x.id === bebida.id ? { ...x, online: true } : x));
      await loja.salvarCardapio(cardapio);
    }
  });
});

test('venda da Frente de caixa de um dia já fechado: desfaz e devolve hoje (decisão do dono, 06/12)', { skip: pular }, async (t) => {
  const { db, loja, s, bebida, agua, restaurar } = await preparar();
  const estoque = require('../src/estoque');
  const mov = require('../src/caixa/movimentos');
  const item = await estoque.criarItem({ nome: `Lata dia fechado ${Date.now()}`, unidade: 'un', tipo: 'revenda', atual: 20 }, 'Dono');
  const cardapio = structuredClone(loja.obter().cardapio);
  cardapio.produtos = cardapio.produtos.map((x) => (x.id === bebida.id ? { ...x, ficha: [{ item: item.id, qtd: 1, rotulo: item.nome, mostra: false, tira: false }] } : x));
  await loja.salvarCardapio(cardapio);
  await loja.salvarConfig({ ...loja.obter().config, estoque: { automatico: true } });
  /* Lote 10: desliga a baixa e DEPOIS devolve o cardápio (salvarConfig grava o cardápio da memória; na ordem inversa,
     os itens sem cozinha ficavam gravados para os outros arquivos, e agora isso muda o aceite dos pedidos) */
  t.after(async () => { await loja.salvarConfig({ ...loja.obter().config, estoque: { automatico: false } }); await restaurar(); });
  const atual = async () => Number((await db.query('SELECT atual FROM estoque_itens WHERE id = $1', [item.id])).rows[0].atual);
  const idDo = async (papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;
  const [gaveta, cofre, banco, maq] = [await idDo('gaveta'), await idDo('cofre'), await idDo('banco'), await idDo('maquininha')];

  /* Dia 1: duas vendas na frente; a segunda corrigida (Pix → crédito) antes de fechar. No fechamento, todo o dinheiro
     da gaveta vai para o Cofre: no dia 2 a gaveta abre vazia */
  await abrirGaveta(s, 0);
  const total = reais(2 * cent(bebida.preco) + cent(agua.preco));
  const noPix = reais(cent(total) - cent(bebida.preco));
  const v = await s.venderNaFrente({ chave: chave(), itens: [{ id: bebida.id, qtd: 2 }, { id: agua.id, qtd: 1 }],
    pagamentos: [{ forma: 'dinheiro', valor: bebida.preco, recebido: 50 }, { forma: 'pix', valor: noPix }] }, 'Ana', 'atendente');
  const w = await s.venderNaFrente({ chave: chave(), itens: [{ id: agua.id, qtd: 1 }], pagamentos: [{ forma: 'pix', valor: agua.preco }] }, 'Ana', 'atendente');
  await s.corrigirMovimento(w.pagamentos[0].id, { forma: 'credito' }, { motivo: 'Foi no cartão' }, 'Ana', 'atendente');
  assert.equal(await atual(), 18);
  const naGaveta = reais(await mov.saldoDinheiro(db, gaveta));
  const fechado = await fecharGaveta(s, { contado: naGaveta, levar: { destino: cofre, valor: naGaveta } });
  assert.equal(fechado.fechouDia, true);
  const { rows: [diaFechado] } = await db.query('SELECT id, dados FROM caixas WHERE NOT aberto ORDER BY id DESC LIMIT 1');
  const { rows: [sessaoFechada] } = await db.query('SELECT esperado, contado, diferenca FROM caixa_sessoes WHERE caixa = $1 AND NOT aberta ORDER BY id DESC LIMIT 1', [gaveta]);

  await t.test('sem caixa aberto: a janela pede para abrir o caixa e o desfazer recusa', async () => {
    const op = await s.opcoesDesfazerFrente(v.num, DONO);
    assert.equal(op.semCaixa, true);
    await vaiFalhar(() => s.desfazerVendaFrente(v.num, { motivo: 'x' }, 'Dono', DONO), 409, /caixa aberto/);
  });

  await abrirGaveta(s, 0); // dia 2

  await t.test('a janela mostra uma devolução por forma, com os caixas, o saldo e o padrão', async () => {
    const op = await s.opcoesDesfazerFrente(v.num, DONO);
    assert.equal(op.hoje, false);
    assert.deepEqual(op.devolver.map((d) => [d.forma, d.valor]), [['dinheiro', bebida.preco], ['pix', noPix]]);
    const din = op.devolver.find((d) => d.forma === 'dinheiro');
    assert.equal(din.padrao, cofre, 'a gaveta abriu vazia: vem sugerido o Cofre, que tem o dinheiro');
    assert.ok(din.trocado, 'a janela explica a troca');
    assert.equal(op.devolver.find((d) => d.forma === 'pix').padrao, banco, 'Pix: o caixa do banco');
    assert.deepEqual((await s.opcoesDesfazerFrente(w.num, DONO)).devolver.map((d) => d.forma), ['credito'], 'vale o lançamento ativo (a correção do dia 1)');
  });

  await t.test('atendente: só os caixas liberados para ele (403 ao escolher outro; sem nenhum, pede o administrador)', async () => {
    const antes = await contagem(db);
    await vaiFalhar(() => s.desfazerVendaFrente(w.num, { motivo: 'x', caixas: { credito: maq } }, 'Ana', ANA), 403);
    await vaiFalhar(() => s.desfazerVendaFrente(w.num, { motivo: 'x' }, 'Ana', ANA), 409, /Peça ao administrador para desfazer a venda/);
    assert.equal((await s.opcoesDesfazerFrente(w.num, ANA)).devolver[0].caixas.length, 0, 'a janela do atendente não oferece a maquininha');
    assert.deepEqual(await contagem(db), antes);
  });

  await t.test('sem saldo, ou um caixa que não guarda a forma: recusa e nada muda (nem a forma que já tinha passado)', async () => {
    const antes = await contagem(db);
    await vaiFalhar(() => s.desfazerVendaFrente(v.num, { motivo: 'x', caixas: { dinheiro: gaveta, pix: banco } }, 'Dono', DONO), 409, /Não há .* em dinheiro em/);
    await vaiFalhar(() => s.desfazerVendaFrente(v.num, { motivo: 'x', caixas: { dinheiro: cofre, pix: maq } }, 'Dono', DONO), 400, /não guarda Pix/);
    await vaiFalhar(() => s.desfazerVendaFrente(v.num, { motivo: 'x', caixas: { dinheiro: 'abc' } }, 'Dono', DONO), 400, /Caixa inválido/);
    assert.deepEqual(await contagem(db), antes);
    assert.equal((await pedidoDe(db, s, v.num)).status, 'concluido');
    assert.equal(await atual(), 18, 'o estoque também não mudou');
  });

  await t.test('desfazer: uma saída por forma no caixa de hoje, estoque volta, o dia da venda não muda', async () => {
    const cofre0 = await saldo(db, 'cofre');
    const banco0 = await saldo(db, 'banco');
    const feito = await s.desfazerVendaFrente(v.num, { motivo: 'Cliente devolveu', caixas: { dinheiro: cofre, pix: banco } }, 'Dono', DONO);
    assert.equal(feito.status, 'cancelado');
    assert.equal(feito.desfeita.devolucao, true);
    assert.deepEqual(feito.desfeita.devolucoes.map((d) => [d.forma, d.valor, d.caixa]), [['dinheiro', bebida.preco, cofre], ['pix', noPix, banco]]);
    assert.equal(await saldo(db, 'cofre'), cofre0 - cent(bebida.preco));
    assert.equal(await saldo(db, 'banco'), banco0 - cent(noPix));
    const { rows: saidas } = await db.query("SELECT forma, chave, direcao, detalhes FROM caixa_movimentos WHERE pedido = $1 AND origem = 'estorno' ORDER BY forma", [v.num]);
    assert.deepEqual(saidas.map((x) => [x.forma, x.chave, x.direcao]), [['dinheiro', `frente:${v.num}:devolucao:dinheiro`, 'saida'], ['pix', `frente:${v.num}:devolucao:pix`, 'saida']]);
    assert.ok(saidas.every((x) => x.detalhes.devolucao && x.detalhes.frente));
    assert.equal(await atual(), 20, 'o estoque volta');
    const { rows: [dia1] } = await db.query('SELECT dados FROM caixas WHERE id = $1', [diaFechado.id]);
    assert.deepEqual([dia1.dados.vendas, dia1.dados.porForma], [diaFechado.dados.vendas, diaFechado.dados.porForma], 'o fechamento do dia da venda não muda');
    const { rows: [s1] } = await db.query('SELECT esperado, contado, diferenca FROM caixa_sessoes WHERE caixa = $1 AND NOT aberta ORDER BY id ASC LIMIT 1', [gaveta]);
    assert.deepEqual(s1, sessaoFechada);
    const { rows: [vendas1] } = await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE pedido = $1 AND origem = 'venda' AND status = 'ativo'", [v.num]);
    assert.equal(vendas1.n, 2, 'as vendas do dia 1 continuam no dia 1 (a devolução é de hoje)');
    await vaiFalhar(() => s.desfazerVendaFrente(v.num, { motivo: 'de novo' }, 'Dono', DONO), 409, /já foi desfeita/);
  });

  await t.test('duas abas ao mesmo tempo: devolve uma vez só', async () => {
    const maq0 = await saldo(db, 'maquininha');
    const r = await Promise.allSettled([
      s.desfazerVendaFrente(w.num, { motivo: 'Duplicada' }, 'Dono', DONO),
      s.desfazerVendaFrente(w.num, { motivo: 'Duplicada' }, 'Dono', DONO),
    ]);
    assert.equal(r.filter((x) => x.status === 'fulfilled').length, 1);
    assert.equal(r.find((x) => x.status === 'rejected').reason.status, 409);
    const feito = r.find((x) => x.status === 'fulfilled').value;
    assert.deepEqual(feito.desfeita.devolucoes.map((d) => [d.forma, d.caixa]), [['credito', maq]], 'na forma corrigida, do caixa padrão do cartão');
    assert.equal(await saldo(db, 'maquininha'), maq0 - cent(agua.preco));
  });

  await t.test('o app do cliente e o atendente sem o caixa não recebem os caixas da devolução', async () => {
    const { estado } = require('../src/estado');
    let r;
    await estado({ query: { v: '' }, usuario: ANA, cliente: null, get: () => '', ip: '127.0.0.1' }, { json: (x) => { r = x; } });
    const visto = r.pedidos.find((x) => x.num === v.num);
    assert.ok(visto, 'a venda desfeita aparece para a equipe');
    assert.ok(visto.desfeita.devolucoes.every((d) => d.caixa == null && d.caixaNome == null), 'o Cofre e o banco não são do atendente');
    let adm;
    await estado({ query: { v: '' }, usuario: DONO, cliente: null, get: () => '', ip: '127.0.0.1' }, { json: (x) => { adm = x; } });
    assert.ok(adm.pedidos.find((x) => x.num === v.num).desfeita.devolucoes.every((d) => d.caixaNome));
  });
});

test('venda feita no turno antigo e desfeita depois do fechamento, no turno novo', { skip: pular }, async () => {
  const { db, s, agua, restaurar } = await preparar();
  const mov = require('../src/caixa/movimentos');
  try {
    await turnoAntigo(db);
    await abrirGaveta(s, 0);
    const v = await s.venderNaFrente({ chave: chave(), itens: [{ id: agua.id, qtd: 2 }], pagamentos: [{ forma: 'dinheiro', valor: reais(2 * cent(agua.preco)), recebido: 100 }] }, 'Ana', 'atendente');
    const { rows: [g] } = await db.query("SELECT id FROM caixa_contas WHERE papel = 'gaveta'");
    await fecharGaveta(s, { contado: reais(await mov.saldoDinheiro(db, g.id)) });
    await abrirGaveta(s, reais(await mov.saldoDinheiro(db, g.id)));
    const { rows: [t] } = await db.query('SELECT dados FROM caixas WHERE aberto');
    assert.equal(t.dados.contabilidade, 'nova', 'o dia novo nasce marcado');
    const gaveta0 = await saldo(db, 'gaveta');
    const feito = await s.desfazerVendaFrente(v.num, { motivo: 'Devolvida' }, 'Dono', DONO);
    assert.deepEqual(feito.desfeita.devolucoes.map((d) => [d.forma, d.valor]), [['dinheiro', reais(2 * cent(agua.preco))]]);
    assert.equal(await saldo(db, 'gaveta'), gaveta0 - 2 * cent(agua.preco));
  } finally {
    await restaurar();
  }
});
