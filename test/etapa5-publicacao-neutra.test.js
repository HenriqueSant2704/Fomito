// Etapa 5 · lote 0 · teste de referência "publicação neutra".
// Um roteiro de vendas com os serviços de verdade (dinheiro, Pix, crédito, débito, entrega com taxa, mesa,
// correção, estorno no mesmo dia e devolução de outro dia) e o que ele grava no caixa novo: os lançamentos
// em caixa_movimentos, os fechamentos de cada caixa (caixa_sessoes), o fechamento do dia (caixas.dados) e o
// saldo de cada caixa por forma.
// A referência (test/referencias/etapa5-publicacao-neutra.json) foi gravada com o código de ANTES da Etapa 5.
// Cada lote da Etapa 5 tem que gerar exatamente os mesmos lançamentos e totais enquanto o dono não configurar
// nada (taxa 0, prazo 0, caixa padrão "Caixa de quem recebe", serviço da mesa desligado, mesma taxa de entrega).
// Para gravar de novo (só com o código de antes, nunca para "fazer passar"): GRAVAR_REFERENCIA=1.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { zerar, abrirGaveta, fecharGaveta, pagamentosAbertos, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const REFERENCIA = path.join(__dirname, 'referencias', 'etapa5-publicacao-neutra.json');

/** Tira o que muda a cada execução (horários, datas absolutas e o id do pagamento no turno, que leva a hora);
    o id do pagamento vira P1, P2... na ordem em que aparece. O resto fica igual. */
function normalizar(valor, base) {
  const { somarDias } = require('../src/caixa/dinheiro');
  const datas = new Map([-2, -1, 0, 1].map((n) => [somarDias(base, n), `D${n >= 0 ? '+' : ''}${n}`]));
  const pagamentos = new Map();
  const pagamento = (id) => { if (!pagamentos.has(id)) pagamentos.set(id, `P${pagamentos.size + 1}`); return pagamentos.get(id); };
  /* Respostas do dono de 07/12: as marcas novas do desconto autorizado (semTeto no ajuste e na correção, e a venda
     { base, soma } da correção de valor) não mudam lançamento nem total; ficam fora da comparação com a referência */
  const marca0712 = (k, v) => k === 'semTeto' || (k === 'venda' && v && typeof v === 'object' && 'base' in v && 'soma' in v);
  const ir = (v) => {
    if (Array.isArray(v)) return v.map(ir);
    if (v instanceof Date) return 'HORA';
    if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).filter((k) => !marca0712(k, v[k])).sort().map((k) => [k, ir(v[k])]));
    if (typeof v === 'number' && v > 1e12) return 'HORA';
    if (typeof v === 'string' && datas.has(v)) return datas.get(v);
    if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return 'HORA';
    if (typeof v === 'string') return v.replace(/\bm\d{12,}-\d+\b/g, pagamento);
    return v;
  };
  return ir(valor);
}

/** O dia do roteiro. Devolve a foto do caixa novo depois de fechar os dois dias. */
async function roteiro(db, s) {
  const turno = require('../src/turno');
  const mov = require('../src/caixa/movimentos');
  const sessoes = require('../src/caixa/sessoes');
  const base = turno.diaDaLoja();
  /* Números dos pedidos e das comandas iguais a cada execução (as tabelas acabaram de ser zeradas) */
  await db.query("SELECT setval('pedidos_num', 1001, false), setval('comandas_num', 2001, false)");
  const pedido = async (modo, status, dados, total) => (await db.query(
    'INSERT INTO pedidos (modo, status, telefone, dados, total) VALUES ($1, $2, $3, $4, $5) RETURNING num',
    [modo, status, dados.telefone || null, { modo, itens: [], ...dados }, total])).rows[0].num;
  const idDe = async (papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel])).rows[0].id;
  const ultimoMov = async () => (await pagamentosAbertos(db)).slice(-1)[0].id; // o id do pagamento no turno
  /** Fecha a gaveta contando o que ela deve ter e o cartão que entrou nela (os pedidos em aberto só "saem do caminho") */
  const fecharDia = async (emAberto = []) => {
    const g = await idDe('gaveta');
    const { rows: [sessao] } = await db.query('SELECT id FROM caixa_sessoes WHERE caixa = $1 AND aberta', [g]);
    const t = await sessoes.totais(db, sessao.id);
    const antes = (await db.query('SELECT num, status FROM pedidos WHERE num = ANY($1)', [emAberto])).rows;
    await db.query("UPDATE pedidos SET status = 'concluido' WHERE num = ANY($1)", [emAberto]);
    await fecharGaveta(s, { contado: (await mov.saldoDinheiro(db, g)) / 100, credito: t.credito / 100, debito: t.debito / 100 }, 'Ana');
    for (const x of antes) await db.query('UPDATE pedidos SET status = $2 WHERE num = $1', [x.num, x.status]);
  };

  /* ---------- Dia 1 ---------- */
  await abrirGaveta(s, 100, { por: 'Ana', motivo: 'Troco inicial' });

  /* Entrega em dinheiro com taxa de entrega (o motoboy não tem caixa: entra na gaveta), com troco */
  const A = await pedido('entrega', 'rota', { cliente: 'João', taxa: 5, motoboy: 'Leo', pag: 'dinheiro' }, 35);
  await s.concluirEntrega(A, { forma: 'dinheiro', recebido: 50, esperado: 35 }, 'Leo', 'motoboy');

  /* Entrega no crédito com taxa de entrega */
  const B = await pedido('entrega', 'rota', { cliente: 'Rita', taxa: 6, motoboy: 'Leo', pag: 'credito' }, 46);
  await s.concluirEntrega(B, { forma: 'credito', esperado: 46 }, 'Leo', 'motoboy');

  /* Retirada no Pix */
  const C = await pedido('local', 'pronto', { cliente: 'Balcão · Bia', pag: 'pix' }, 22);
  await s.avancarPedido(C, { de: 'pronto', forma: 'pix', esperado: 22 }, 'Ana', 'atendente');

  /* Retirada no débito, corrigida para crédito (mesmo caixa) e outra no débito corrigida para Pix (troca de caixa) */
  const D = await pedido('local', 'pronto', { cliente: 'Balcão · Duda', pag: 'debito' }, 18);
  await s.avancarPedido(D, { de: 'pronto', forma: 'debito', esperado: 18 }, 'Ana', 'atendente');
  await s.corrigirMovimento(await ultimoMov(), { forma: 'credito' }, { motivo: 'Era crédito' }, 'Ana', 'atendente');
  const E = await pedido('local', 'pronto', { cliente: 'Balcão · Eva', pag: 'debito' }, 27.5);
  await s.avancarPedido(E, { de: 'pronto', forma: 'debito', esperado: 27.5 }, 'Ana', 'atendente');
  await s.corrigirMovimento(await ultimoMov(), { forma: 'pix' }, { motivo: 'Cliente pagou no Pix' }, 'Ana', 'atendente');

  /* Retirada em dinheiro com o valor corrigido pelo dono (desconto combinado) */
  const F = await pedido('local', 'pronto', { cliente: 'Balcão · Fábio', pag: 'dinheiro' }, 30);
  await s.avancarPedido(F, { de: 'pronto', forma: 'dinheiro', recebido: 30, esperado: 30 }, 'Ana', 'atendente');
  await s.corrigirMovimento(await ultimoMov(), { valor: 28 }, { motivo: 'Desconto combinado' }, 'Dono', 'admin');

  /* Mesa paga em dinheiro, débito e Pix */
  await db.query('INSERT INTO comandas (mesa, dados, total) VALUES (5, $1, 90)', [{ mesa: 5, rodadas: [], abertaPor: 'equipe', abertaEm: Date.now() }]);
  await s.fecharComanda(5, { pagamentos: [{ forma: 'dinheiro', valor: 40, recebido: 50 }, { forma: 'debito', valor: 30 }, { forma: 'pix', valor: 20 }], pessoas: 3, esperado: 90 }, 'Gil', 'garcom');

  /* Pago antes no crédito e cancelado no mesmo dia: estorno */
  const G = await pedido('entrega', 'preparo', { cliente: 'Gabi', taxa: 6, pag: 'credito' }, 40);
  await s.pagarPedido(G, { forma: 'credito', esperado: 40 }, 'Ana');
  await s.cancelarPedido(G, 'Ana', 'Cliente desistiu');

  /* Pagos antes (dinheiro e Pix) que serão devolvidos no dia seguinte */
  const H = await pedido('entrega', 'preparo', { cliente: 'Hugo', taxa: 5, pag: 'dinheiro' }, 25);
  await s.pagarPedido(H, { forma: 'dinheiro', recebido: 25, esperado: 25 }, 'Ana');
  const I = await pedido('local', 'preparo', { cliente: 'Íris', pag: 'pix' }, 19.9);
  await s.pagarPedido(I, { forma: 'pix', esperado: 19.9 }, 'Ana');

  await fecharDia([H, I]);

  /* ---------- Dia 2: a gaveta abre de novo e os dois pedidos pagos ontem são devolvidos ---------- */
  await abrirGaveta(s, (await mov.saldoDinheiro(db, await idDe('gaveta'))) / 100 + 20, { por: 'Ana', motivo: 'Troco do cofre' });
  await s.cancelarPedido(H, 'Ana', 'Cliente desistiu');
  await s.cancelarPedido(I, 'Ana', 'Cliente desistiu');
  /* Uma venda no débito no dia 2 */
  const J = await pedido('local', 'pronto', { cliente: 'Balcão · Jó', pag: 'debito' }, 12);
  await s.avancarPedido(J, { de: 'pronto', forma: 'debito', esperado: 12 }, 'Ana', 'atendente');
  await fecharDia();

  /* ---------- A foto ---------- */
  const { rows: movimentos } = await db.query(`
    SELECT m.id, k.nome AS caixa, m.sessao, m.direcao, m.origem, m.valor, m.data::text AS data, cat.codigo AS categoria, cat.nome AS categoria_nome,
      m.forma, m.descricao, m.pedido, m.comanda, m.repasse, m.substitui, m.detalhes, m.status, m.cancelado, m.usuario, m.chave
    FROM caixa_movimentos m JOIN caixa_contas k ON k.id = m.caixa LEFT JOIN caixa_categorias cat ON cat.id = m.categoria ORDER BY m.id`);
  const { rows: fechamentos } = await db.query(`
    SELECT s.id, k.nome AS caixa, s.aberta, s.aberta_por, s.fechada_por, s.esperado, s.contado, s.diferenca, s.dados
    FROM caixa_sessoes s JOIN caixa_contas k ON k.id = s.caixa ORDER BY s.id`);
  const { rows: dias } = await db.query('SELECT id, aberto, dados FROM caixas ORDER BY id');
  const { rows: contas } = await db.query('SELECT id, nome, saldo, recebe FROM caixa_contas ORDER BY id');
  const porForma = await mov.saldosPorForma(db, contas.map((k) => k.id));
  const saldos = contas.map((k) => ({ caixa: k.nome, saldo: Number(k.saldo), recebe: k.recebe, ...porForma[k.id] }));
  const totais = [];
  for (const f of fechamentos) totais.push({ sessao: f.id, caixa: f.caixa, ...(await sessoes.totais(db, f.id)) });
  return normalizar({
    movimentos: movimentos.map((m) => ({ ...m, valor: Number(m.valor) })),
    fechamentos: fechamentos.map((f) => ({ ...f, esperado: Number(f.esperado), contado: Number(f.contado), diferenca: Number(f.diferenca) })),
    totais,
    dias: dias.map((d) => ({ id: d.id, aberto: d.aberto, vendas: d.dados.vendas, porForma: d.dados.porForma, correcoes: d.dados.correcoes, rapidas: d.dados.rapidas, ajustes: d.dados.ajustes, pix: d.dados.pix })),
    saldos,
  }, base);
}

/** Grava (GRAVAR_REFERENCIA=1) ou lê a referência de um cenário */
function referenciaDe(cenario, foto) {
  const todas = fs.existsSync(REFERENCIA) ? JSON.parse(fs.readFileSync(REFERENCIA, 'utf8')) : {};
  if (process.env.GRAVAR_REFERENCIA === '1') {
    todas[cenario] = foto;
    fs.mkdirSync(path.dirname(REFERENCIA), { recursive: true });
    fs.writeFileSync(REFERENCIA, `${JSON.stringify(todas, null, 1)}
`);
  }
  assert.ok(todas[cenario], `falta a referência do cenário "${cenario}"`);
  return todas[cenario];
}

/* Dois cenários: os caixas separados do Teste (gaveta só dinheiro, banco no Pix, maquininha no cartão)
   e a loja nova (o "Caixa 1" recebe tudo, então o fechamento dele confere cartão e Pix) */
for (const [cenario, lojaNova] of [['caixas separados', false], ['loja nova', true]]) {
  test(`publicação neutra · ${cenario} · o roteiro grava os mesmos lançamentos e totais da referência`, { skip: pular }, async () => {
    const db = await zerar({ lojaNova });
    const loja = require('../src/loja');
    await loja.carregar();
    /* O dia da loja vira de madrugada (src/turno.js); aqui ele vira à meia-noite, para "hoje" ser o do calendário */
    Object.assign(loja.obter().cardapio.lanchonete, { abre: '00:01', fecha: '23:59' });
    const foto = await roteiro(db, require('../src/servicos'));
    const referencia = referenciaDe(cenario, foto);
    /* Uma parte de cada vez: a mensagem de erro mostra onde mudou */
    assert.equal(foto.movimentos.length, referencia.movimentos.length, 'mesmo número de lançamentos');
    foto.movimentos.forEach((m, i) => assert.deepEqual(m, referencia.movimentos[i], `lançamento ${i + 1} (${m.descricao})`));
    assert.deepEqual(foto.fechamentos, referencia.fechamentos, 'fechamentos de cada caixa');
    assert.deepEqual(foto.totais, referencia.totais, 'totais de cada fechamento');
    assert.deepEqual(foto.dias, referencia.dias, 'fechamento do dia');
    assert.deepEqual(foto.saldos, referencia.saldos, 'saldo de cada caixa por forma');
    /* O roteiro passou por tudo que a referência promete */
    const ativos = foto.movimentos.filter((m) => m.status === 'ativo');
    for (const forma of ['dinheiro', 'pix', 'credito', 'debito']) assert.ok(ativos.some((m) => m.forma === forma && m.origem === 'venda'), `venda em ${forma}`);
    assert.ok(foto.movimentos.some((m) => m.substitui != null), 'correção');
    assert.ok(foto.movimentos.some((m) => m.comanda != null), 'mesa');
    assert.ok(foto.movimentos.some((m) => m.categoria === 'taxa_entrega'), 'entrega com taxa');
    assert.ok(foto.movimentos.some((m) => /devolucao$/.test(m.chave || '')), 'devolução de outro dia');
    assert.ok(foto.movimentos.some((m) => m.origem === 'estorno'), 'estorno');
    assert.equal(foto.fechamentos.filter((f) => !f.aberta).length, 2, 'dois fechamentos');
  });
}
