// Etapa 5 · lote 7: o cadastro das formas pela tela (Configurações › Caixa).
//   • salvarForma: criar (código f<id>) e editar; um dinheiro e um convênio só; tipo travado depois do uso;
//     caixas ativos e o padrão dentro da lista; faixas da taxa (0 a 20%, até R$ 10,00 desde o lote 10b) e do prazo; só o administrador;
//   • na mesma transação: o "recebe" dos caixas recalculado, o espelho do cardápio regravado (versão + 1) e a auditoria;
//   • Caixas › "Formas que entram aqui" (contas.salvar com formas): o cadastro manda;
//   • paraTelas: as formas ligadas, com os canais (estado.formas).
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, ADMIN, ATENDENTE, pular } = require('./ajuda-banco');
const { vaiFalhar } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('etapa 5 · lote 7: cadastro das formas pela tela', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const formas = require('../src/formas');
  const contas = require('../src/caixa/contas');
  const s = require('../src/servicos');
  const idDo = async (papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;
  const maq = await idDo('maquininha');
  const banco = await idDo('banco');
  const gaveta = await idDo('gaveta');
  const recebe = async (id) => (await db.query('SELECT recebe FROM caixa_contas WHERE id = $1', [id])).rows[0].recebe;
  const versao = async () => (await db.query('SELECT versao FROM loja WHERE id = 1')).rows[0].versao;
  let stone;

  await t.test('criar "Crédito Stone": código f<id>, espelho regravado, recebe recalculado e auditoria', async () => {
    const v = await versao();
    const { rows: [{ id: novo }] } = await db.query("INSERT INTO caixa_contas (nome, tipo, recebe, ordem) VALUES ('Maquininha Stone', 'carteira_digital', '{}', 6) RETURNING id");
    stone = await formas.salvarForma(null, { nome: 'Crédito Stone', tipo: 'credito', canais: ['balcao', 'mesa'], caixas: [novo], caixaPadrao: novo, taxaBp: 299, taxaFixa: 10, prazoDias: 30, prazoTipo: 'corridos' }, ADMIN);
    assert.match(stone.codigo, /^f\d+$/);
    assert.deepEqual([stone.tipo, stone.grupo, stone.caixas, stone.caixaPadrao, stone.taxaBp, stone.taxaFixa, stone.prazoDias, stone.ativa], ['credito', 'cartao', [novo], novo, 299, 10, 30, true]);
    assert.deepEqual(await recebe(novo), ['cartao'], 'o caixa passa a receber cartão pelo cadastro');
    assert.equal(await versao(), v + 1, 'o espelho regravado (as telas buscam de novo)');
    assert.ok(loja.obter().cardapio.formasPagamento.some((f) => f.id === stone.codigo), 'forma nova ligada no espelho');
    const { rows: [a] } = await db.query("SELECT por, acao FROM caixa_auditoria WHERE alvo = 'forma' AND alvo_id = $1", [stone.codigo]);
    assert.deepEqual([a.por, a.acao], [ADMIN.nome, 'criar']);
    assert.ok((await formas.paraTelas()).some((f) => f.codigo === stone.codigo && f.canais.includes('mesa')));
  });

  await t.test('validações', async () => {
    const ok = { nome: 'X', tipo: 'debito', canais: ['balcao'], caixas: [maq] };
    await vaiFalhar(() => formas.salvarForma(null, ok, ATENDENTE), 403);
    await vaiFalhar(() => formas.salvarForma(null, { ...ok, nome: '' }, ADMIN), 400, /Informe o nome/);
    await vaiFalhar(() => formas.salvarForma(null, { ...ok, tipo: 'dinheiro' }, ADMIN), 400, /Já existe a forma Dinheiro/);
    await vaiFalhar(() => formas.salvarForma(null, { ...ok, tipo: 'convenio' }, ADMIN), 400, /convênio é do sistema/);
    await vaiFalhar(() => formas.salvarForma(null, { ...ok, tipo: 'cheque' }, ADMIN), 400, /Escolha o tipo/);
    await vaiFalhar(() => formas.salvarForma(null, { ...ok, canais: [] }, ADMIN), 400, /pelo menos um canal/);
    await vaiFalhar(() => formas.salvarForma(null, { ...ok, caixaPadrao: banco }, ADMIN), 400, /caixa padrão precisa estar entre/);
    await vaiFalhar(() => formas.salvarForma(null, { ...ok, caixas: [99999] }, ADMIN), 400, /não existe ou está desativado/);
    await vaiFalhar(() => formas.salvarForma(null, { ...ok, taxaBp: 2001 }, ADMIN), 400, /entre 0% e 20%/);
    await vaiFalhar(() => formas.salvarForma(null, { ...ok, taxaFixa: 1001 }, ADMIN), 400, /R\$ 10,00/); // lote 10b: até R$ 10,00
    assert.equal((await formas.salvarForma(null, { ...ok, nome: 'Débito R$ 10', taxaFixa: 1000 }, ADMIN)).taxaFixa, 1000);
    await vaiFalhar(() => formas.salvarForma(null, { ...ok, prazoDias: 400 }, ADMIN), 400, /entre 0 e 365/);
    await vaiFalhar(() => formas.salvarForma('nao-existe', ok, ADMIN), 404);
    await vaiFalhar(() => formas.salvarForma('dinheiro', { nome: 'Dinheiro', tipo: 'pix' }, ADMIN), 400, /não pode ser alterado/);
    await vaiFalhar(() => formas.salvarForma('convenio', { nome: 'Convênio', caixas: [gaveta] }, ADMIN), 400, /não entra em caixa/);
  });

  await t.test('tipo travado depois do primeiro uso; antes do uso pode mudar', async () => {
    const outra = await formas.salvarForma(null, { nome: 'Débito Stone', tipo: 'debito', canais: ['balcao'], caixas: [maq] }, ADMIN);
    const mudou = await formas.salvarForma(outra.codigo, { nome: 'Débito Stone', tipo: 'credito' }, ADMIN);
    assert.equal(mudou.tipo, 'credito');
    await require('./ajuda-banco').abrirGaveta(s, 0);
    await s.vendaRapida({ descricao: 'Refri', forma: outra.codigo, valor: 5 }, 'Ana');
    await vaiFalhar(() => formas.salvarForma(outra.codigo, { nome: 'Débito Stone', tipo: 'debito' }, ADMIN), 400, /já foi usada/);
    const cfg = await formas.paraConfig();
    assert.equal(cfg.formas.find((f) => f.codigo === outra.codigo).tipoTravado, true);
    assert.equal(cfg.formas.find((f) => f.codigo === 'dinheiro').tipoTravado, true);
    /* Desligar: as telas recebem com ativa false (não listam; o nome continua no histórico) */
    await formas.salvarForma(outra.codigo, { nome: 'Débito Stone', ativa: false }, ADMIN);
    assert.equal((await formas.paraTelas()).find((f) => f.codigo === outra.codigo).ativa, false);
  });

  await t.test('Caixas › "Formas que entram aqui": o cadastro manda e o recebe sai dele', async () => {
    const k = (await db.query('SELECT * FROM caixa_contas WHERE id = $1', [banco])).rows[0];
    await contas.salvar(banco, { nome: k.nome, tipo: k.tipo, formas: ['pix', stone.codigo] }, 'Dono');
    formas.invalidar();
    assert.ok((await formas.porCodigo(stone.codigo)).caixas.includes(banco));
    assert.ok((await formas.porCodigo('pix')).caixas.includes(banco));
    assert.deepEqual(await recebe(banco), ['pix', 'cartao']);
    /* Tirar o caixa de uma forma em que ele era o padrão: a forma volta a "Caixa de quem recebe" */
    await formas.salvarForma('pix', { nome: (await formas.porCodigo('pix')).nome, caixas: [banco], caixaPadrao: banco }, ADMIN);
    await contas.salvar(banco, { nome: k.nome, tipo: k.tipo, formas: [stone.codigo] }, 'Dono');
    formas.invalidar();
    const pix = await formas.porCodigo('pix');
    assert.deepEqual([pix.caixas.includes(banco), pix.caixaPadrao], [false, null]);
    assert.deepEqual(await recebe(banco), ['cartao']);
    /* Tela antiga (sem "formas"): continua pelo recebe */
    await contas.salvar(banco, { nome: k.nome, tipo: k.tipo, recebe: ['cartao', 'pix'] }, 'Dono');
    formas.invalidar();
    assert.ok((await formas.porCodigo('pix')).caixas.includes(banco));
  });
});
