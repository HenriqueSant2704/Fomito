// Ativar e desativar um caixa (pedido do dono, 06/12/2026): o interruptor "Caixa ativo" da janela de editar caixa
// e o botão "Ativar" da página Caixas usam o PUT de sempre (contas.salvar com "ativo").
//   • Não desativa com saldo, aberto, nem o último caixa ativo que abre e fecha (409, mensagem clara).
//   • Desativado: sai das escolhas (receber, página Caixas, lançar, repassar), mas o histórico continua.
//   • Ativar manda só nome, tipo e ativo: o resto do cadastro fica como estava.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, ADMIN, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('ativar e desativar caixa', { skip: pular }, async (t) => {
  await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  /* O dia da loja vira à meia-noite só na memória deste teste (como em etapa1-caixas.test.js) */
  Object.assign(loja.obter().cardapio.lanchonete, { abre: '00:01', fecha: '23:59' });
  const s = require('../src/servicos');
  const mov = require('../src/caixa/movimentos');
  const contas = require('../src/caixa/contas');
  const categorias = require('../src/caixa/categorias');
  const ponte = require('../src/caixa/ponte');
  const { repassarTela } = require('../src/caixa/repasses');

  const lista = async () => (await contas.listar(ADMIN)).contas;
  const porPapel = async (papel) => (await lista()).find((k) => k.papel === papel);
  const porNome = async (nome) => (await lista()).find((k) => k.nome === nome);
  /* O que a tela manda: o interruptor e o botão "Ativar" enviam só nome, tipo e ativo */
  const mudarAtivo = (k, ativo) => contas.salvar(k.id, { nome: k.nome, tipo: k.tipo, ativo }, 'Dono');
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  const cats = await categorias.listar();
  const catEntrada = cats.find((k) => k.direcao === 'entrada' && !k.travada);
  const catSaida = cats.find((k) => k.direcao === 'saida' && !k.travada);

  await t.test('o último caixa ativo que abre e fecha não se desativa (409)', async () => {
    const gaveta = await porPapel('gaveta');
    assert.equal(gaveta.controlaSessao, true);
    assert.equal(gaveta.saldo, 0);
    await vaiFalhar(() => mudarAtivo(gaveta, false), 409, /pelo menos um caixa ativo que abre e fecha/);
    assert.equal((await porPapel('gaveta')).ativo, true);
  });

  await t.test('com saldo não se desativa (409) e a mensagem pede o repasse', async () => {
    const cofre = await porPapel('cofre');
    await mov.lancarManual({ caixa: cofre.id, direcao: 'entrada', valor: 1500, categoria: catEntrada.id, descricao: 'Reforço' }, ADMIN);
    await vaiFalhar(() => mudarAtivo(cofre, false), 409, /ainda tem saldo\. Transfira o dinheiro para outro caixa antes de desativar\./);
    assert.equal((await porPapel('cofre')).ativo, true);
  });

  await t.test('aberto não se desativa (409), mesmo com saldo zero', async () => {
    const novo = await contas.salvar(null, { nome: 'Caixa 2', tipo: 'dinheiro_fisico', controlaSessao: true, recebe: ['dinheiro'] }, 'Dono');
    await s.abrirCaixas({ caixas: [{ id: novo.id, contado: 0 }] }, 'Ana');
    const k = await porNome('Caixa 2');
    assert.ok(k.sessaoAberta, 'Caixa 2 aberto');
    assert.equal(k.saldo, 0);
    await vaiFalhar(() => mudarAtivo(k, false), 409, /está aberto\. Feche o caixa/);
    assert.equal((await porNome('Caixa 2')).ativo, true);
  });

  await t.test('desativado: sai das escolhas, não recebe lançamento nem repasse, e o histórico continua', async () => {
    const banco = await porPapel('banco');
    const cofre = await porPapel('cofre');
    /* Movimento de hoje que zera: o caixa tem histórico e saldo zero */
    await mov.lancarManual({ caixa: banco.id, direcao: 'entrada', valor: 800, categoria: catEntrada.id, descricao: 'Pix de teste' }, ADMIN);
    await mov.lancarManual({ caixa: banco.id, direcao: 'saida', valor: 800, categoria: catSaida.id, descricao: 'Tarifa de teste' }, ADMIN);
    assert.ok((await ponte.caixasParaReceber()).some((k) => k.id === banco.id), 'antes: recebe Pix');

    const r = await mudarAtivo(await porPapel('banco'), false);
    assert.equal(r.ativo, false);

    assert.ok(!(await ponte.caixasParaReceber()).some((k) => k.id === banco.id), 'sai de "receber pagamento"');
    const dia = await ponte.resumoDoDia();
    assert.ok(!dia.caixas.some((k) => k.id === banco.id), 'sai da página Caixas (abrir, fechar, troco, repasse agora)');
    const todos = await contas.listar(ADMIN);
    const desativado = todos.contas.find((k) => k.id === banco.id);
    assert.equal(desativado.ativo, false, 'a lista do administrador ainda traz o caixa, marcado como desativado');
    assert.equal(todos.total, todos.contas.filter((k) => k.ativo).reduce((soma, k) => soma + k.saldo, 0), 'o total é só dos ativos');
    await vaiFalhar(() => mov.lancarManual({ caixa: banco.id, direcao: 'entrada', valor: 100, categoria: catEntrada.id }, ADMIN), 409, /desativado/);
    await vaiFalhar(() => repassarTela({ origem: cofre.id, destino: banco.id, valor: 100, forma: 'pix', descricao: 'Teste' }, ADMIN), 409, /desativado/);

    const extrato = await mov.listar({ periodo: 'hoje', caixas: String(banco.id) }, ADMIN);
    assert.deepEqual(extrato.itens.map((m) => m.descricao).sort(), ['Pix de teste', 'Tarifa de teste'], 'o histórico continua');
  });

  await t.test('reativar: volta às escolhas com o cadastro como estava', async () => {
    const banco = await porPapel('banco');
    assert.equal(banco.ativo, false);
    const r = await mudarAtivo(banco, true);
    assert.equal(r.ativo, true);
    const k = await porPapel('banco');
    assert.deepEqual([k.ativo, k.recebe, k.controlaSessao, k.tipo, k.nome], [true, ['pix'], false, 'conta_bancaria', 'Conta Pix / Banco'], 'só o "ativo" mudou');
    assert.ok((await ponte.caixasParaReceber()).some((x) => x.id === banco.id), 'volta a receber Pix');
    assert.ok((await ponte.resumoDoDia()).caixas.some((x) => x.id === banco.id), 'volta à página Caixas');
    await mov.lancarManual({ caixa: banco.id, direcao: 'entrada', valor: 100, categoria: catEntrada.id, descricao: 'Depois de ativar' }, ADMIN);
    assert.equal((await porPapel('banco')).saldo, 100);
  });

  await t.test('conferência: o saldo guardado bate com os movimentos', async () => {
    assert.deepEqual(await mov.conferir(), []);
  });
});
