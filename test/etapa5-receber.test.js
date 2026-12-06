// Etapa 5 · lote 4: prazo de recebimento e "A receber".
//   • dias úteis com os feriados bancários nacionais (fixos e os móveis pela Páscoa);
//   • a venda guarda detalhes.recebimento = { prazo, tipo, previsto } (todas as linhas da venda), só com prazo no cadastro;
//   • GET /financeiro/receber (receber.listar): por data prevista, forma e caixa, com bruto, taxa e líquido, total e próximo;
//   • a linha da página Caixas (resumoDoDia: aReceber por caixa), o relatório "A receber" e a exportação;
//   • correção mantém a previsão da época (mesma forma); venda desfeita sai; saldo, sessão e fechamento não mudam.
process.env.ESTOQUE = '1';
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, abrirGaveta, ADMIN, pular } = require('./ajuda-banco');
const { vaiFalhar } = require('./ajuda-frente');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('etapa 5 · lote 4: dias úteis e feriados bancários', () => {
  const d = require('../src/caixa/dinheiro');
  assert.deepEqual([d.pascoa(2024), d.pascoa(2025), d.pascoa(2026), d.pascoa(2027)], ['2024-03-31', '2025-04-20', '2026-04-05', '2027-03-28']);
  assert.deepEqual([...d.feriados(2026)].sort(), ['2026-01-01', '2026-02-16', '2026-02-17', '2026-04-03', '2026-04-21', '2026-05-01', '2026-06-04',
    '2026-09-07', '2026-10-12', '2026-11-02', '2026-11-15', '2026-11-20', '2026-12-25', '2026-12-31']); // 31/12: decisão do dono (lote 9b)
  assert.equal(d.somarDiasUteis('2026-12-04', 1), '2026-12-07', 'sexta + 1 = segunda');
  assert.equal(d.somarDiasUteis('2026-02-13', 1), '2026-02-18', 'Carnaval (segunda e terça)');
  assert.equal(d.somarDiasUteis('2026-04-02', 1), '2026-04-06', 'Sexta-feira Santa');
  assert.equal(d.somarDiasUteis('2026-06-03', 1), '2026-06-05', 'Corpus Christi');
  assert.equal(d.somarDiasUteis('2026-12-24', 1), '2026-12-28', 'Natal e fim de semana');
  assert.equal(d.somarDiasUteis('2026-12-01', 2), '2026-12-03');
  assert.equal(d.somarDiasUteis('2026-12-05', 0), '2026-12-07', 'prazo 0 num sábado: o próximo dia útil');
  assert.equal(d.diaUtil('2026-11-20'), false, 'Consciência Negra');
});

test('etapa 5 · lote 4: prazo e "A receber"', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const formas = require('../src/formas');
  const mov = require('../src/caixa/movimentos');
  const sessoes = require('../src/caixa/sessoes');
  const ponte = require('../src/caixa/ponte');
  const receber = require('../src/caixa/receber');
  const { somarDias, somarDiasUteis } = require('../src/caixa/dinheiro');
  const idDo = async (papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;
  const maq = await idDo('maquininha');
  const banco = await idDo('banco');
  const gaveta = await idDo('gaveta');
  const definir = async (codigo, campos) => {
    const sets = Object.keys(campos).map((k, i) => `${k} = $${i + 2}`).join(', ');
    await db.query(`UPDATE formas_pagamento SET ${sets} WHERE codigo = $1`, [codigo, ...Object.values(campos)]);
    formas.invalidar();
  };
  const linhas = async (ref) => (await db.query(`SELECT data::text AS data, valor::int AS valor, status, origem, detalhes FROM caixa_movimentos
    WHERE detalhes->>'ref' = $1 ORDER BY id`, [String(ref)])).rows;
  await abrirGaveta(s, 0);

  await t.test('sem prazo no cadastro: nada muda (sem fotografia, nada a receber)', async () => {
    const v = await s.vendaRapida({ descricao: 'Refri', forma: 'credito', valor: 10 }, 'Ana');
    const [l] = await linhas(v.id);
    assert.equal('recebimento' in l.detalhes, false);
    assert.deepEqual((await receber.listar()).itens, []);
  });

  let credito;
  let dataVenda;
  await t.test('crédito em 30 dias corridos (com taxa) e débito em 1 dia útil: a fotografia na venda', async () => {
    await definir('credito', { prazo_dias: 30, prazo_tipo: 'corridos', taxa_bp: 319 });
    await definir('debito', { prazo_dias: 1, prazo_tipo: 'uteis' });
    credito = await s.vendaRapida({ descricao: 'Combo', forma: 'credito', valor: 100 }, 'Ana');
    const [venda, saida] = await linhas(credito.id);
    dataVenda = require('../src/caixa/dinheiro').dia(new Date(venda.detalhes.hora)); // lote 9b: o prazo conta da data real da venda
    assert.deepEqual(venda.detalhes.recebimento, { prazo: 30, tipo: 'corridos', previsto: somarDias(dataVenda, 30) });
    assert.equal(saida.origem, 'taxa');
    const deb = await s.vendaRapida({ descricao: 'Água', forma: 'debito', valor: 20 }, 'Ana');
    assert.deepEqual((await linhas(deb.id))[0].detalhes.recebimento, { prazo: 1, tipo: 'uteis', previsto: somarDiasUteis(dataVenda, 1) });
  });

  await t.test('entrega com taxa de entrega: as duas linhas da venda têm a previsão (a taxa só na primeira)', async () => {
    const { rows: [{ num }] } = await db.query("INSERT INTO pedidos (modo, status, dados, total) VALUES ('entrega', 'preparo', $1, 50) RETURNING num", [{ modo: 'entrega', itens: [], cliente: 'Rita', taxa: 6, pag: 'credito' }]);
    await s.pagarPedido(num, { forma: 'credito', esperado: 50 }, 'Ana');
    const { rows } = await db.query("SELECT valor::int AS valor, detalhes FROM caixa_movimentos WHERE pedido = $1 AND origem = 'venda' ORDER BY id", [num]);
    assert.deepEqual(rows.map((x) => [x.valor, !!x.detalhes.recebimento, !!x.detalhes.taxa]), [[4400, true, true], [600, true, false]]);
  });

  await t.test('A receber: por data prevista, forma e caixa, com bruto, taxa e líquido, total, próximo e por caixa', async () => {
    const r = await receber.listar();
    const prevCredito = somarDias(dataVenda, 30);
    const prevDebito = somarDiasUteis(dataVenda, 1);
    assert.deepEqual(r.itens.map((x) => [x.previsto, x.forma, x.caixa, x.bruto, x.taxa, x.liquido, x.qtd]), [
      [prevDebito, 'debito', maq, 2000, 0, 2000, 1],
      [prevCredito, 'credito', maq, 15000, 319 + 160, 15000 - 479, 2],
    ].sort((a, b) => a[0].localeCompare(b[0])));
    assert.deepEqual(r.total, { bruto: 17000, taxa: 479, liquido: 16521 });
    assert.deepEqual(r.proximo, { data: prevDebito, valor: 2000 });
    assert.deepEqual(r.porCaixa[maq], { total: 16521, proximo: { data: prevDebito, valor: 2000 } });
    /* A linha da página Caixas */
    const dia = await ponte.resumoDoDia(db, { dias: [dataVenda] });
    assert.deepEqual(dia.caixas.find((k) => k.id === maq).aReceber, r.porCaixa[maq]);
    assert.equal('aReceber' in dia.caixas.find((k) => k.id === gaveta), false);
  });

  await t.test('correção: mesma forma mantém a previsão da época; outra forma, a da forma nova', async () => {
    await definir('credito', { prazo_dias: 2, prazo_tipo: 'uteis' });
    await s.corrigirMovimento(credito.id, { valor: 90 }, { motivo: 'desconto' }, 'Dono', 'admin');
    const ativa = (await linhas(credito.id)).find((x) => x.status === 'ativo' && x.origem === 'venda');
    assert.deepEqual(ativa.detalhes.recebimento, { prazo: 30, tipo: 'corridos', previsto: somarDias(dataVenda, 30) });
    await s.corrigirMovimento(credito.id, { forma: 'debito' }, { motivo: 'era débito' }, 'Ana', 'atendente');
    const outra = (await linhas(credito.id)).find((x) => x.status === 'ativo' && x.origem === 'venda');
    assert.deepEqual(outra.detalhes.recebimento, { prazo: 1, tipo: 'uteis', previsto: somarDiasUteis(dataVenda, 1) });
  });

  await t.test('venda desfeita sai do A receber', async () => {
    const v = await s.vendaRapida({ descricao: 'Bala', forma: 'debito', valor: 5 }, 'Ana');
    const antes = (await receber.listar()).total.bruto;
    await s.desfazerVendaRapida(String(v.id), { motivo: 'errado' }, 'Ana');
    assert.equal((await receber.listar()).total.bruto, antes - 500);
  });

  await t.test('saldo e sessão não mudam: só leitura', async () => {
    const { rows: [k] } = await db.query('SELECT saldo::int AS saldo FROM caixa_contas WHERE id = $1', [maq]);
    const { rows: [soma] } = await db.query("SELECT COALESCE(sum(CASE WHEN direcao = 'entrada' THEN valor ELSE -valor END), 0)::int AS v FROM caixa_movimentos WHERE caixa = $1 AND status = 'ativo'", [maq]);
    assert.equal(k.saldo, soma.v);
    const { rows } = await db.query("SELECT DISTINCT origem FROM caixa_movimentos WHERE caixa = $1", [maq]);
    assert.deepEqual(rows.map((x) => x.origem).sort(), ['taxa', 'venda']);
    const { rows: [sess] } = await db.query('SELECT id FROM caixa_sessoes WHERE caixa = $1 AND aberta', [gaveta]);
    assert.equal('aReceber' in (await sessoes.totais(db, sess.id)), false);
  });

  await t.test('relatório "A receber" e exportação; filtro por caixa', async () => {
    const rel = require('../src/caixa/relatorios');
    const r = await rel.gerar('receber', {}, ADMIN);
    assert.equal(r.tipo, 'receber');
    assert.deepEqual(r.total, (await receber.listar()).total);
    assert.deepEqual((await rel.gerar('receber', { caixas: String(banco) }, ADMIN)).itens, []);
    const arq = await require('../src/caixa/relatorios-exportar').csv('receber', {}, ADMIN);
    const texto = typeof arq === 'string' ? arq : arq.conteudo || arq.texto || JSON.stringify(arq);
    assert.match(texto, /A receber/);
    assert.match(texto, /Líquido/);
    await vaiFalhar(() => rel.gerar('receber', {}, { nome: 'Ana', perfil: 'atendente' }), 403);
  });
});
