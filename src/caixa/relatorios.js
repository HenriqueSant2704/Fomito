// Relatórios do caixa novo (fase 5, seção 10 do plano do Lucas). Só o administrador.
//
// Todos com: período (hoje, ontem, mês atual, mês anterior, datas escolhidas), caixas (um, vários ou todos)
// e "Ignorar repasses" MARCADO por padrão (ignorarRepasses=0 desmarca).
//   categorias → 10.1 fluxo realizado por categoria, visão diária (colunas = dias) ou mensal (colunas = meses)
//   diario     → 10.2 fluxo diário: entradas, saídas, resultado e saldo no fim de cada dia (gráfico na tela)
//   saldos     → 10.3 saldo de cada caixa numa data e o total
//   sessoes    → 10.4 sessões e fechamentos: esperado, contado, diferença, revisões; sobras e faltas por pessoa
//   formas     → 10.5 entradas por forma de pagamento
//   descontos  → descontos e valores a mais dados nas vendas (item 20), com o motivo
//   vendas     → Relatórios › Vendas (07/12): o Total de vendas do período por dia, forma, canal, categoria e produto
//   lista      → as vendas de uma forma ou de um dia (o detalhe ao tocar numa linha ou numa barra)
//   equipe     → descontos e cancelamentos por pessoa (07/12)
//
// A conta sempre fecha (critério 12): saldo inicial + entradas − saídas (+ repasses) = saldo final.
//   • O saldo NUNCA muda com "Ignorar repasses" (critério 6): ele é a soma de todos os movimentos ativos.
//   • Com todos os caixas, os repasses somam zero (saem de um, entram no outro).
//   • Com só alguns caixas e repasses escondidos, o que entrou ou saiu por repasse aparece numa linha
//     própria ("Repasses entre caixas") para a conta continuar fechando.
const db = require('../db');
const formasCad = require('../formas'); // Etapa 5 · lote 2: o nome de cada forma vem do cadastro
const { falhar } = require('../util');
const { pode } = require('../permissoes');
const { dia, diaValido, somarDias, periodo } = require('./dinheiro');
const { TIPOS } = require('./contas');
const revisao = require('./revisao');
const pagamentos = require('./pagamentos'); // 07/12: as correções de valor no relatório de descontos
const contasCaixa = require('../../public/compartilhado/js/contas-caixa.js');

const MAX_DIAS = 93;       // visão diária: até 3 meses de colunas
const MAX_DIAS_DIARIO = 400;
const MAX_MESES = 36;
const FORMAS = { dinheiro: 'Dinheiro', pix: 'Pix', debito: 'Cartão de débito', credito: 'Cartão de crédito', vale: 'Vale', app: 'App de delivery' };
const ORIGENS = { manual: 'Lançamentos sem forma', venda: 'Vendas sem forma', repasse: 'Repasses', ajuste_abertura: 'Ajustes na abertura', ajuste_fechamento: 'Sobras no fechamento', saldo_inicial: 'Saldo inicial', estorno: 'Estornos', ajuste_diferenca: 'Ajustes da diferença' };

const lista = (v) => String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const mesDe = (d) => d.slice(0, 7);
const proximoMes = (m) => { const [a, mm] = m.split('-').map(Number); return mm === 12 ? `${a + 1}-01` : `${a}-${String(mm + 1).padStart(2, '0')}`; };
const ultimoDiaDoMes = (m) => somarDias(`${proximoMes(m)}-01`, -1);

/* Etapa 4: "Relatórios" e "Ver saldos" (a rota confere o mesmo; o serviço repete para quem chama direto) */
function exigirAdmin(u) {
  if (!pode(u, 'tela.relatorios') || !pode(u, 'caixa.saldos')) falhar(403, 'Seu acesso não permite ver os relatórios do caixa.');
}

/** Filtro comum: caixas, período e "Ignorar repasses" (marcado se não vier nada) */
async function filtro(q, usuario, { comPeriodo = true } = {}) {
  exigirAdmin(usuario);
  const { rows: contas } = await db.query('SELECT id, nome, tipo, papel, ativo, controla_sessao, saldo FROM caixa_contas ORDER BY ativo DESC, ordem, nome');
  const ids = contas.map((k) => k.id);
  const pedidos = lista(q.caixas).map(Number).filter(Number.isInteger);
  if (pedidos.some((id) => !ids.includes(id))) falhar(400, 'Um dos caixas escolhidos não existe.');
  const caixas = pedidos.length ? pedidos : ids;
  const todos = !pedidos.length || ids.every((id) => pedidos.includes(id));
  const ignorarRepasses = !(q.ignorarRepasses === '0' || q.ignorarRepasses === false || q.ignorarRepasses === 'false');
  return { contas, caixas, todos, ignorarRepasses, periodo: comPeriodo ? periodo({ periodo: q.periodo || 'mes', de: q.de, ate: q.ate }) : null };
}

/** Saldo dos caixas escolhidos no FIM do dia d (todos os movimentos ativos com data ≤ d, repasses inclusive) */
async function saldoAte(caixas, d, c = db) {
  const { rows: [x] } = await c.query(
    `SELECT COALESCE(sum(CASE WHEN direcao = 'entrada' THEN valor ELSE -valor END), 0) AS s
     FROM caixa_movimentos WHERE caixa = ANY($1::int[]) AND status = 'ativo' AND data <= $2`, [caixas, d]);
  return Number(x.s);
}

/** Colunas do período: um por dia ou um por mês */
function colunasDo(p, visao) {
  const cols = [];
  if (visao === 'mes') {
    for (let m = mesDe(p.de); m <= mesDe(p.ate); m = proximoMes(m)) {
      cols.push({ id: m, de: m === mesDe(p.de) ? p.de : `${m}-01`, ate: m === mesDe(p.ate) ? p.ate : ultimoDiaDoMes(m) });
      if (cols.length > MAX_MESES) falhar(400, `Escolha no máximo ${MAX_MESES} meses.`);
    }
  } else {
    for (let d = p.de; d <= p.ate; d = somarDias(d, 1)) {
      cols.push({ id: d, de: d, ate: d });
      if (cols.length > MAX_DIAS_DIARIO) falhar(400, 'Período longo demais para a visão diária. Use a visão mensal.');
    }
  }
  return cols;
}

/**
 * Soma dos movimentos ATIVOS do período por coluna (dia ou mês), direção, categoria e se é repasse.
 * É a base do fluxo por categoria e do fluxo diário.
 */
async function somas(f, visao) {
  const chave = visao === 'mes' ? "to_char(m.data, 'YYYY-MM')" : 'm.data::text';
  const { rows } = await db.query(`
    SELECT ${chave} AS col, m.direcao, m.categoria, (m.origem = 'repasse') AS repasse, sum(m.valor) AS valor, count(*) AS qtd
    FROM caixa_movimentos m
    WHERE m.caixa = ANY($1::int[]) AND m.status = 'ativo' AND m.data BETWEEN $2 AND $3
    GROUP BY 1, 2, 3, 4`, [f.caixas, f.periodo.de, f.periodo.ate]);
  return rows.map((x) => ({ col: x.col, direcao: x.direcao, categoria: x.categoria, repasse: x.repasse, valor: Number(x.valor), qtd: Number(x.qtd) }));
}

/** Saldo no começo e no fim de cada coluna (o fim de uma é o começo da próxima) */
function saldosDasColunas(saldoInicial, cols, linhas) {
  let s = saldoInicial;
  return cols.map((col) => {
    const inicio = s;
    for (const l of linhas) if (l.col === col.id) s += (l.direcao === 'entrada' ? 1 : -1) * l.valor;
    return { inicio, fim: s };
  });
}

/* ---------- 10.1 Fluxo de caixa realizado por categoria ---------- */
async function categorias(q, usuario) {
  const f = await filtro(q, usuario);
  const visao = q.visao === 'mes' ? 'mes' : 'dia';
  const cols = colunasDo(f.periodo, visao);
  if (visao === 'dia' && cols.length > MAX_DIAS) falhar(400, `A visão diária mostra até ${MAX_DIAS} dias. Para um período maior, use a visão mensal.`);
  const linhas = await somas(f, visao);
  const saldoInicial = await saldoAte(f.caixas, somarDias(f.periodo.de, -1));
  const saldos = saldosDasColunas(saldoInicial, cols, linhas);
  const { rows: cats } = await db.query('SELECT id, grupo, nome, ordem FROM caixa_categorias');
  const cat = Object.fromEntries(cats.map((k) => [k.id, k]));
  const idx = Object.fromEntries(cols.map((c, i) => [c.id, i]));
  const vazio = () => cols.map(() => 0);

  /* Repasses escondidos: viram uma linha só (o que entrou − o que saiu por repasse), fora de entradas e saídas */
  const repasses = { valores: vazio(), total: 0 };
  const lado = (direcao) => {
    const grupos = new Map();
    for (const l of linhas.filter((x) => x.direcao === direcao)) {
      if (l.repasse && f.ignorarRepasses) {
        repasses.valores[idx[l.col]] += (direcao === 'entrada' ? 1 : -1) * l.valor;
        continue;
      }
      const k = cat[l.categoria] || { id: 0, grupo: 'Outros', nome: 'Sem categoria', ordem: 9999 };
      if (!grupos.has(k.grupo)) grupos.set(k.grupo, { grupo: k.grupo, ordem: k.ordem, categorias: new Map() });
      const g = grupos.get(k.grupo);
      g.ordem = Math.min(g.ordem, k.ordem);
      if (!g.categorias.has(k.id)) g.categorias.set(k.id, { id: k.id || null, nome: k.nome, ordem: k.ordem, valores: vazio(), qtd: 0 });
      const linha = g.categorias.get(k.id);
      linha.valores[idx[l.col]] += l.valor;
      linha.qtd += l.qtd;
    }
    const lista = [...grupos.values()].sort((a, b) => a.ordem - b.ordem).map((g) => {
      const categorias = [...g.categorias.values()].sort((a, b) => a.ordem - b.ordem)
        .map(({ ordem, ...k }) => ({ ...k, total: k.valores.reduce((s, v) => s + v, 0) }));
      const valores = cols.map((_, i) => categorias.reduce((s, k) => s + k.valores[i], 0));
      return { grupo: g.grupo, valores, total: valores.reduce((s, v) => s + v, 0), categorias };
    });
    const valores = cols.map((_, i) => lista.reduce((s, g) => s + g.valores[i], 0));
    return { grupos: lista, valores, total: valores.reduce((s, v) => s + v, 0) };
  };
  const entradas = lado('entrada');
  const saidas = lado('saida');
  repasses.total = repasses.valores.reduce((s, v) => s + v, 0);
  const resultado = cols.map((_, i) => entradas.valores[i] - saidas.valores[i]);
  return {
    tipo: 'categorias', visao, periodo: f.periodo, caixas: f.caixas, todos: f.todos, ignorarRepasses: f.ignorarRepasses,
    colunas: cols.map((c, i) => ({ ...c, saldoInicial: saldos[i].inicio, saldoFinal: saldos[i].fim })),
    saldoInicial, entradas, saidas,
    repasses: f.ignorarRepasses ? repasses : null,
    resultado: { valores: resultado, total: entradas.total - saidas.total },
    saldoFinal: saldos.length ? saldos[saldos.length - 1].fim : saldoInicial,
  };
}

/* ---------- 10.2 Fluxo diário ---------- */
async function diario(q, usuario) {
  const f = await filtro(q, usuario);
  const cols = colunasDo(f.periodo, 'dia');
  const linhas = await somas(f, 'dia');
  const saldoInicial = await saldoAte(f.caixas, somarDias(f.periodo.de, -1));
  const saldos = saldosDasColunas(saldoInicial, cols, linhas);
  const dias = cols.map((c, i) => {
    const doDia = linhas.filter((l) => l.col === c.id);
    const soma = (dir, rep) => doDia.filter((l) => l.direcao === dir && (rep === undefined || l.repasse === rep)).reduce((s, l) => s + l.valor, 0);
    const entradas = f.ignorarRepasses ? soma('entrada', false) : soma('entrada');
    const saidas = f.ignorarRepasses ? soma('saida', false) : soma('saida');
    const repasses = f.ignorarRepasses ? soma('entrada', true) - soma('saida', true) : 0;
    const qtd = doDia.filter((l) => !(f.ignorarRepasses && l.repasse)).reduce((s, l) => s + l.qtd, 0);
    return { data: c.id, entradas, saidas, repasses, resultado: entradas - saidas, saldoInicial: saldos[i].inicio, saldoFinal: saldos[i].fim, qtd };
  });
  const total = (k) => dias.reduce((s, d) => s + d[k], 0);
  const saldoFinal = saldos.length ? saldos[saldos.length - 1].fim : saldoInicial;
  const menor = dias.reduce((a, d) => (!a || d.saldoFinal < a.saldoFinal ? d : a), null);
  const maior = dias.reduce((a, d) => (!a || d.saldoFinal > a.saldoFinal ? d : a), null);
  return {
    tipo: 'diario', periodo: f.periodo, caixas: f.caixas, todos: f.todos, ignorarRepasses: f.ignorarRepasses, dias,
    saldoInicial, saldoFinal,
    totais: { entradas: total('entradas'), saidas: total('saidas'), repasses: total('repasses'), resultado: total('resultado') },
    menor: menor && { data: menor.data, saldo: menor.saldoFinal }, maior: maior && { data: maior.data, saldo: maior.saldoFinal },
  };
}

/* ---------- 10.3 Saldo por caixa numa data ---------- */
async function saldos(q, usuario) {
  const f = await filtro(q, usuario, { comPeriodo: false });
  /* Sem data: o saldo de agora (o fim do dia do relógio, que inclui tudo até aqui, também depois da meia-noite) */
  const data = q.data || dia();
  if (!diaValido(data)) falhar(400, 'Escolha a data.');
  if (data > dia()) falhar(400, 'A data não pode ser no futuro.');
  const { rows } = await db.query(`
    SELECT caixa,
      COALESCE(sum(CASE WHEN direcao = 'entrada' THEN valor ELSE -valor END) FILTER (WHERE data <= $2), 0) AS na_data,
      count(*) FILTER (WHERE data <= $2) AS qtd, max(data) FILTER (WHERE data <= $2)::text AS ultimo
    FROM caixa_movimentos WHERE caixa = ANY($1::int[]) AND status = 'ativo' GROUP BY caixa`, [f.caixas, data]);
  const porCaixa = Object.fromEntries(rows.map((x) => [x.caixa, x]));
  const caixas = f.contas.filter((k) => f.caixas.includes(k.id)).map((k) => {
    const x = porCaixa[k.id];
    return {
      id: k.id, nome: k.nome, tipo: k.tipo, tipoNome: TIPOS[k.tipo] || k.tipo, papel: k.papel, ativo: k.ativo,
      saldo: Number(x?.na_data || 0), saldoAgora: Number(k.saldo), movimentos: Number(x?.qtd || 0), ultimo: x?.ultimo || null,
    };
  /* Caixa desativado só aparece se teve movimento até a data */
  }).filter((k) => k.ativo || k.movimentos);
  return {
    tipo: 'saldos', data, caixas: f.caixas, todos: f.todos, lista: caixas,
    total: caixas.reduce((s, k) => s + k.saldo, 0), totalAgora: caixas.reduce((s, k) => s + k.saldoAgora, 0),
  };
}

/* ---------- 10.4 Sessões e fechamentos ---------- */
/* Quem responde pela diferença: na bolsa, o dono dela; na gaveta, quem fechou (contou) */
const operadorDe = (s) => (s.papel === 'bolsa' ? s.pessoa : s.fechadaPor || s.abertaPor) || 'Sem nome';

async function sessoes(q, usuario) {
  const f = await filtro(q, usuario);
  const travados = await revisao.mesesTravados();
  const { rows } = await db.query(`${revisao.RESUMO}
    WHERE s.caixa = ANY($1::int[])
      AND COALESCE(s.dados->>'dia', to_char(s.aberta_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD')) BETWEEN $2 AND $3
    GROUP BY s.id, k.id ORDER BY s.aberta_em DESC LIMIT 2000`, [f.caixas, f.periodo.de, f.periodo.ate]);
  const lista = rows.map((x) => revisao.daLinha(x, travados))
    /* Bolsa fechada sozinha sem nada dentro não conta */
    .filter((s) => !(s.sozinha && !s.qtd && !s.diferenca))
    .map((s) => ({
      id: s.id, caixa: s.caixa, caixaNome: s.caixaNome, papel: s.papel, dia: s.dia || null, aberta: s.aberta, operador: operadorDe(s),
      abertaEm: s.abertaEm, abertaPor: s.abertaPor, fechadaEm: s.fechadaEm, fechadaPor: s.fechadaPor,
      abriuCom: s.abriuCom, diferencaAbertura: s.diferencaAbertura, entrou: s.entrou, saiu: s.saiu,
      esperado: s.esperado, contado: s.contado, diferenca: s.diferenca, motivo: s.motivo,
      revisoes: s.revisoes.length, contadoOriginal: s.contadoOriginal, mesTravado: s.mesTravado,
    }));
  const fechadas = lista.filter((s) => !s.aberta);
  const somar = (arr) => ({
    sessoes: arr.length,
    comDiferenca: arr.filter((s) => s.diferenca).length,
    sobras: arr.reduce((t, s) => t + Math.max(0, s.diferenca || 0), 0),
    faltas: arr.reduce((t, s) => t + Math.max(0, -(s.diferenca || 0)), 0),
    revisadas: arr.filter((s) => s.revisoes).length,
  });
  const comResultado = (t) => ({ ...t, resultado: t.sobras - t.faltas });
  const nomes = [...new Set(fechadas.map((s) => s.operador))];
  const porOperador = nomes.map((nome) => ({ operador: nome, ...comResultado(somar(fechadas.filter((s) => s.operador === nome))) }))
    .sort((a, b) => a.resultado - b.resultado || b.sessoes - a.sessoes);
  return {
    tipo: 'sessoes', periodo: f.periodo, caixas: f.caixas, todos: f.todos, lista,
    abertas: lista.length - fechadas.length, totais: comResultado(somar(fechadas)), porOperador,
  };
}

/* ---------- 10.5 Entradas por forma de pagamento ---------- */
/* Só venda e lançamento contam como "entrada por forma". Repasse e ajuste também têm forma (dinheiro que muda de lugar,
   o cartão que vai para a conta no fechamento), mas não são recebimento: ficam à parte, por origem. */
const COM_FORMA = ['venda', 'manual'];
async function formas(q, usuario) {
  const f = await filtro(q, usuario);
  const { rows } = await db.query(`
    SELECT m.forma, m.origem, sum(m.valor) AS valor, count(DISTINCT COALESCE(m.detalhes->>'ref', m.id::text)) AS qtd -- lote 9b: um pagamento conta uma vez (lanche, taxa de entrega e serviço)
    FROM caixa_movimentos m
    WHERE m.caixa = ANY($1::int[]) AND m.status = 'ativo' AND m.direcao = 'entrada' AND m.data BETWEEN $2 AND $3
      ${f.ignorarRepasses ? "AND m.origem <> 'repasse'" : ''}
    GROUP BY 1, 2`, [f.caixas, f.periodo.de, f.periodo.ate]);
  const total = rows.reduce((s, x) => s + Number(x.valor), 0);
  /* Etapa 5 · lote 3: a taxa da forma de cada venda (a fotografia detalhes.taxa, nos dois modos), por forma.
     Bruto = o que entrou; Líquido = bruto − taxa. A devolução de outro dia não devolve a taxa. */
  const { rows: taxasRows } = await db.query(`
    SELECT m.forma, sum((m.detalhes->'taxa'->>'valor')::bigint) AS taxa
    FROM caixa_movimentos m
    WHERE m.caixa = ANY($1::int[]) AND m.status = 'ativo' AND m.direcao = 'entrada' AND m.origem = 'venda' AND m.data BETWEEN $2 AND $3
      AND m.detalhes ? 'taxa'
    GROUP BY 1`, [f.caixas, f.periodo.de, f.periodo.ate]);
  const taxaDe = Object.fromEntries(taxasRows.map((x) => [x.forma, Number(x.taxa) || 0]));
  /* Etapa 5 · lote 2: o nome do cadastro (ex.: "Vale-refeição", "Crédito Stone"); a ordem de antes e as formas novas depois */
  const doCadastro = await formasCad.nomes();
  const NOMES = { ...FORMAS, ...doCadastro };
  const formasLista = [...Object.keys(FORMAS), ...Object.keys(doCadastro).filter((id) => !FORMAS[id])].map((id) => {
    const r = rows.filter((x) => x.forma === id && COM_FORMA.includes(x.origem));
    const valor = r.reduce((s, x) => s + Number(x.valor), 0);
    const taxa = taxaDe[id] || 0;
    return { forma: id, nome: NOMES[id], valor, bruto: valor, taxa, liquido: valor - taxa, qtd: r.reduce((s, x) => s + Number(x.qtd), 0) };
  }).filter((x) => x.valor);
  /* O que entrou sem forma (ajustes, saldo inicial, repasses): aparece à parte, por origem, para o total bater */
  const semForma = Object.keys(ORIGENS).map((o) => {
    const r = rows.filter((x) => x.origem === o && !(NOMES[x.forma] && COM_FORMA.includes(x.origem)));
    return { origem: o, nome: ORIGENS[o], valor: r.reduce((s, x) => s + Number(x.valor), 0), qtd: r.reduce((s, x) => s + Number(x.qtd), 0) };
  }).filter((x) => x.valor);
  const pct = (v) => (total ? Math.round((v / total) * 1000) / 10 : 0);
  return {
    tipo: 'formas', periodo: f.periodo, caixas: f.caixas, todos: f.todos, ignorarRepasses: f.ignorarRepasses,
    formas: formasLista.map((x) => ({ ...x, pct: pct(x.valor) })),
    semForma: semForma.map((x) => ({ ...x, pct: pct(x.valor) })),
    totalFormas: formasLista.reduce((s, x) => s + x.valor, 0), total,
    /* Lote 3c: o líquido é sobre o total das FORMAS (o que tem taxa), não sobre o total de entradas */
    taxa: formasLista.reduce((s, x) => s + x.taxa, 0), liquido: formasLista.reduce((s, x) => s + x.valor - x.taxa, 0),
  };
}

/* ---------- Serviço por garçom (Etapa 5 · lote 6) ----------
   As linhas do serviço da mesa (:serv) ativas no período, divididas por garçom (detalhes.servico.partes). A parte do
   serviço paga no convênio não entra no caixa e fica de fora (aparece quando o convênio é pago, na fase E). */
async function servico(q, usuario) {
  const f = await filtro(q, usuario);
  const { rows } = await db.query(`
    SELECT m.valor, m.comanda, m.data::text AS data, m.detalhes->'servico' AS servico FROM caixa_movimentos m JOIN caixa_categorias cat ON cat.id = m.categoria
    WHERE m.caixa = ANY($1::int[]) AND m.status = 'ativo' AND m.origem = 'venda' AND cat.codigo = 'taxa_servico' AND m.data BETWEEN $2 AND $3`,
  [f.caixas, f.periodo.de, f.periodo.ate]);
  /* Lote 9b (revisão): a parte do serviço paga no CONVÊNIO não entra no caixa, mas é dos garçons: vem das comandas fechadas
     no período (dados.pagamentosConvenio[].servico, com os pesos), só com todos os caixas (ela não está em caixa nenhum) */
  /* Revisão de 07/12: o dia é o dia da loja da hora do pagamento (o mesmo da Visão geral e de Vendas: src/caixa/vendas.js);
     depois da meia-noite, a mesa fechada ainda é do dia anterior até a virada. Sem a hora, o dia da loja do fechamento. */
  const FUSO_ = require('./dinheiro').FUSO;
  const { rows: convTodos } = f.todos ? await db.query(`
    SELECT c.numero AS comanda, (extract(epoch FROM c.fechada_em) * 1000)::bigint AS fechada, p AS pagamento FROM comandas c, jsonb_array_elements(COALESCE(c.dados->'pagamentosConvenio', '[]'::jsonb)) p
    WHERE NOT c.aberta AND c.fechada_em >= ($1::date - 1)::timestamp AT TIME ZONE '${FUSO_}' AND c.fechada_em < ($2::date + 2)::timestamp AT TIME ZONE '${FUSO_}'
      AND (p->>'servico') IS NOT NULL`,
  [f.periodo.de, f.periodo.ate]) : { rows: [] };
  const diaDaLoja = (ms) => require('../turno').diaDaLoja(Number(ms));
  const conv = convTodos.map((x) => ({ ...x, data: diaDaLoja(Number(x.pagamento.hora) > 0 ? x.pagamento.hora : x.fechada) }))
    .filter((x) => x.data >= f.periodo.de && x.data <= f.periodo.ate);
  /* Lote 9b: agrupa pelo LOGIN quando há (o nome atual vem da equipe: garçom renomeado continua o mesmo); senão, pelo nome */
  const { rows: equipe } = await db.query('SELECT usuario, nome FROM usuarios');
  const nomeAtual = Object.fromEntries(equipe.map((u) => [String(u.usuario).toLowerCase(), u.nome]));
  const por = new Map();
  /* 07/12 (Relatórios › Equipe): o detalhe de cada garçom, mesa por mesa (comanda, dia e o serviço dele nela) */
  const somar = (p, comanda, onde, data) => {
    const k = p.usuario ? `u:${String(p.usuario).toLowerCase()}` : `n:${p.nome || ''}`;
    if (!por.has(k)) por.set(k, { nome: (p.usuario && nomeAtual[String(p.usuario).toLowerCase()]) || p.nome || 'Sem garçom', ...(p.usuario ? { usuario: p.usuario } : {}), valor: 0, noCaixa: 0, noConvenio: 0, mesas: new Set(), detalhe: new Map() });
    const g = por.get(k);
    const v = Number(p.valor) || 0;
    g.valor += v;
    g[onde] += v;
    if (comanda != null) {
      g.mesas.add(comanda);
      const d = g.detalhe.get(comanda) || { comanda, data, valor: 0, noConvenio: 0 };
      d.valor += v;
      if (onde === 'noConvenio') d.noConvenio += v;
      g.detalhe.set(comanda, d);
    }
  };
  for (const x of rows) {
    for (const p of x.servico?.partes?.length ? x.servico.partes : [{ nome: '', valor: Number(x.valor) }]) somar(p, x.comanda, 'noCaixa', x.data);
  }
  const servicoMesa = require('../servico');
  for (const x of conv) {
    const cents = Math.round(Number(x.pagamento.servico) * 100);
    for (const p of servicoMesa.partes(cents, x.pagamento.servicoPor || [])) somar(p, x.comanda, 'noConvenio', x.data);
  }
  const numeros = [...new Set([...por.values()].flatMap((g) => [...g.mesas]))];
  const { rows: mesasDe } = numeros.length ? await db.query('SELECT numero, mesa FROM comandas WHERE numero = ANY($1::int[])', [numeros]) : { rows: [] };
  const mesaDa = Object.fromEntries(mesasDe.map((x) => [x.numero, x.mesa]));
  const lista = [...por.values()].map((g) => ({ nome: g.nome, ...(g.usuario ? { usuario: g.usuario } : {}), valor: g.valor, noCaixa: g.noCaixa, noConvenio: g.noConvenio, mesas: g.mesas.size,
    detalhe: [...g.detalhe.values()].map((d) => ({ ...d, mesa: mesaDa[d.comanda] ?? null })).sort((a, b) => String(b.data).localeCompare(String(a.data)) || b.comanda - a.comanda) }))
    .sort((a, b) => b.valor - a.valor || a.nome.localeCompare(b.nome));
  return { tipo: 'servico', periodo: f.periodo, caixas: f.caixas, todos: f.todos, lista, total: lista.reduce((s, x) => s + x.valor, 0), noConvenio: lista.reduce((s, x) => s + x.noConvenio, 0) };
}

/* ---------- A receber (Etapa 5 · lote 4) ----------
   As vendas com prazo que ainda vão entrar, de hoje em diante (o período não se aplica), por data prevista, forma e caixa */
async function receber(q, usuario) {
  const f = await filtro(q, usuario, { comPeriodo: false });
  const r = await require('./receber').listar(db, { caixas: f.caixas });
  /* 07/12 (Relatórios › A receber): os convênios junto com as maquininhas, só para quem vê Convênios (a mesma lista da página) */
  let convenios = null;
  if (pode(usuario, 'tela.convenios')) {
    const lista = (await require('../servicos').listarConvenios()).filter((c) => Number(c.devido) > 0.005)
      .map((c) => ({ telefone: c.telefone, nome: c.nome, empresa: c.empresa || '', ativo: !!c.ativo, diaFechamento: c.diaFechamento || 1,
        devido: Math.round(Number(c.devido) * 100), vencido: Math.round(Number(c.vencido || 0) * 100), ultimoFechamento: c.ultimoFechamento || null, compras: c.compras }))
      .sort((a, b) => b.vencido - a.vencido || b.devido - a.devido || a.nome.localeCompare(b.nome, 'pt-BR'));
    convenios = { lista, devido: lista.reduce((s, c) => s + c.devido, 0), vencido: lista.reduce((s, c) => s + c.vencido, 0), qtdVencido: lista.filter((c) => c.vencido > 0).length };
  }
  return { tipo: 'receber', data: r.hoje, caixas: f.caixas, todos: f.todos, ...r, convenios };
}

/* Decisão do dono de 07/12: a correção de valor de pagamento entra em "Descontos e valores a mais" (redução = desconto,
   aumento = acréscimo), numa linha marcada correcao: true. A conta é a mesma da página do dia (contasCaixa.correcoesDeValor,
   uma linha por venda); entra a venda cuja parte com a última correção de valor está ativa num dos caixas e no período.
   Revisão (R1 e R2): a linha mostra o valor do pedido (base), o pago agora e o que a correção mudou (diferenca); os totais
   usam o efeito (a correção para cima abate primeiro o desconto da venda; só o que passa da base vira acréscimo). */
async function correcoesDeValor(f) {
  const { rows } = await db.query(`
    SELECT DISTINCT ON (m.detalhes->>'turno', m.detalhes->>'ref') m.id, m.data::text AS data, m.caixa, k.nome AS caixa_nome,
      m.detalhes->>'turno' AS turno, m.detalhes->>'ref' AS ref
    FROM caixa_movimentos m JOIN caixa_contas k ON k.id = m.caixa
    WHERE m.caixa = ANY($1::int[]) AND m.status = 'ativo' AND m.origem = 'venda' AND m.data BETWEEN $2 AND $3 AND m.detalhes ? 'correcao'
      AND m.detalhes->>'tipo' = ANY($4::text[])
    ORDER BY m.detalhes->>'turno', m.detalhes->>'ref', m.id`, [f.caixas, f.periodo.de, f.periodo.ate, contasCaixa.VENDAS]);
  const c = (v) => Math.round(Number(v || 0) * 100);
  const linhas = [];
  for (const turno of [...new Set(rows.map((x) => x.turno))]) {
    const ativos = new Map(rows.filter((x) => x.turno === turno).map((x) => [String(x.ref), x]));
    for (const v of contasCaixa.correcoesDeValor(await pagamentos.doTurno(db, turno))) {
      const x = ativos.get(String(v.m.id));
      if (!x) continue;
      linhas.push({
        id: Number(x.id), data: x.data, criadoEm: Number(v.correcao.em) || 0, caixa: x.caixa, caixaNome: x.caixa_nome, forma: v.m.forma,
        descricao: v.m.ref || '', pedido: v.m.pedido ?? null, comanda: v.m.comanda ?? null, usuario: v.correcao.por || null,
        total: c(v.base), pagoAntes: c(v.antes), cobrado: c(v.depois), diferenca: c(v.depois) - c(v.antes), motivo: v.correcao.motivo || '', correcao: true,
        venda: v.venda, efeito: { descontos: c(v.efeito.descontos), acrescimos: c(v.efeito.acrescimos) },
      });
    }
  }
  return linhas;
}

/* Desconto devolvido no convênio (decisão do dono, 07/12): src/caixa/vendas.js (descontosDevolvidos) */
const descontosDevolvidos = (f) => require('./vendas').descontosDevolvidos(f);

/* ---------- Descontos e valores a mais (item 20) ---------- */
async function descontos(q, usuario) {
  const f = await filtro(q, usuario);
  /* Um pagamento pode virar dois movimentos (lanche e taxa de entrega): conta uma vez só */
  const { rows } = await db.query(`
    SELECT DISTINCT ON (m.detalhes->>'turno', m.detalhes->>'ref') m.id, m.data::text AS data, m.criado_em, m.caixa, k.nome AS caixa_nome,
      m.forma, m.descricao, m.pedido, m.comanda, m.usuario, m.detalhes->'ajuste' AS ajuste
    FROM caixa_movimentos m JOIN caixa_contas k ON k.id = m.caixa
    WHERE m.caixa = ANY($1::int[]) AND m.status = 'ativo' AND m.origem = 'venda' AND m.data BETWEEN $2 AND $3 AND m.detalhes ? 'ajuste'
    ORDER BY m.detalhes->>'turno', m.detalhes->>'ref', m.id`, [f.caixas, f.periodo.de, f.periodo.ate]);
  const c = (v) => Math.round(Number(v || 0) * 100);
  const lista = rows.map((x) => ({
    id: Number(x.id), data: x.data, criadoEm: new Date(x.criado_em).getTime(), caixa: x.caixa, caixaNome: x.caixa_nome, forma: x.forma,
    descricao: x.descricao, pedido: x.pedido, comanda: x.comanda, usuario: x.usuario,
    total: c(x.ajuste?.total), diferenca: c(x.ajuste?.diferenca), motivo: x.ajuste?.motivo || '',
  })).map((x) => ({ ...x, cobrado: x.total + x.diferenca })).filter((x) => x.diferenca);
  lista.push(...(await correcoesDeValor(f)));
  const devolvidos = await descontosDevolvidos(f);
  lista.push(...devolvidos);
  lista.sort((a, b) => b.criadoEm - a.criadoEm);
  /* Totais por venda (R2): o desconto ou acréscimo da venda e o efeito das correções dela; cada venda conta uma vez */
  const porVenda = new Map();
  for (const x of lista.filter((l) => !l.devolvido)) {
    const k = x.venda || (x.comanda != null ? `c${x.comanda}` : x.pedido != null ? `p${x.pedido}` : `m${x.id}`);
    const v = porVenda.get(k) || { descontos: 0, aMais: 0 };
    if (x.correcao) { v.descontos += x.efeito.descontos; v.aMais += x.efeito.acrescimos; } else if (x.diferenca < 0) v.descontos -= x.diferenca; else v.aMais += x.diferenca;
    porVenda.set(k, v);
  }
  const vendas = [...porVenda.values()].map((v) => ({ descontos: Math.max(0, v.descontos), aMais: Math.max(0, v.aMais) }));
  const devolvido = devolvidos.reduce((s, x) => s + x.devolvido, 0);
  return {
    tipo: 'descontos', periodo: f.periodo, caixas: f.caixas, todos: f.todos, lista,
    totais: {
      /* O desconto devolvido no convênio sai do total (linha negativa) */
      descontos: vendas.reduce((s, v) => s + v.descontos, 0) - devolvido, qtdDescontos: vendas.filter((v) => v.descontos > 0).length,
      devolvido, qtdDevolvidos: devolvidos.length,
      aMais: vendas.reduce((s, v) => s + v.aMais, 0), qtdAMais: vendas.filter((v) => v.aMais > 0).length,
    },
  };
}

/* ---------- Vendas (Relatórios › Vendas, 07/12) ----------
   A mesma conta da Visão geral e do Total de vendas (src/caixa/vendas.js), nos caixas e no período escolhidos.
   A venda paga no convênio não está em caixa nenhum: entra só com todos os caixas. */
const vendasDoPeriodo = require('./vendas');
const nomesDasFormas = async () => ({ ...FORMAS, convenio: 'Convênio', ...(await formasCad.nomes()) });
/* Vendas, a lista e a Equipe leem cada venda do período: até 366 dias (revisão de 07/12; o caixa continua sem limite) */
const MAX_DIAS_VENDAS = 366;
async function filtroVendas(q, usuario) {
  const f = await filtro(q, usuario);
  if (vendasDoPeriodo.diasEntre(f.periodo.de, f.periodo.ate) > MAX_DIAS_VENDAS) falhar(400, `Escolha um período de até ${MAX_DIAS_VENDAS} dias.`);
  return f;
}
async function vendas(q, usuario) {
  const f = await filtroVendas(q, usuario);
  const x = await vendasDoPeriodo.doPeriodo(f.periodo, { caixas: f.todos ? null : f.caixas });
  const n = x.numeros;
  const NOMES = await nomesDasFormas();
  const pct = (v) => (n.total ? Math.round((v * 1000) / n.total) / 10 : 0);
  const formasLista = Object.entries(n.porForma).map(([forma, v]) => ({ forma, nome: NOMES[forma] || forma, valor: v.valor, qtd: v.qtd, taxa: v.taxa, liquido: v.valor - v.taxa, pct: pct(v.valor) }))
    .sort((a, b) => b.valor - a.valor);
  const canais = Object.fromEntries(Object.entries(n.canais).map(([k, v]) => [k, { ...v, ticket: v.pedidos ? Math.round(v.valor / v.pedidos) : 0 }]));
  return {
    tipo: 'vendas', periodo: f.periodo, caixas: f.caixas, todos: f.todos,
    totais: { vendas: n.total, pedidos: n.pedidos, ticket: n.ticket, taxa: n.taxa, liquido: n.liquido, descontos: n.descontos, qtdDescontos: n.qtdDescontos,
      acrescimos: n.acrescimos, qtdAcrescimos: n.qtdAcrescimos, servico: n.servico, cancelados: { qtd: x.cancelados.qtd, valor: x.cancelados.valor } },
    porDia: vendasDoPeriodo.porDia(n, f.periodo).map(({ data, valor, pedidos }) => ({ data, valor, pedidos })),
    formas: formasLista, canais, categorias: x.categorias, produtos: x.produtos.slice(0, 100), totalItens: x.totalItens,
  };
}

/* ---------- As vendas de uma forma ou de um dia (o detalhe de Relatórios › Vendas) ---------- */
async function listaVendas(q, usuario) {
  const f = await filtroVendas(q, usuario);
  const forma = q.forma ? String(q.forma) : null;
  const doDia = q.dia ? String(q.dia) : null;
  if (doDia && !diaValido(doDia)) falhar(400, 'Escolha o dia.');
  if (!forma && !doDia) falhar(400, 'Escolha a forma ou o dia.');
  const todos = await vendasDoPeriodo.pagamentosDoPeriodo(db, doDia ? { de: doDia, ate: doDia } : f.periodo);
  const pags = (f.todos ? todos : todos.filter((p) => p.caixa != null && f.caixas.includes(Number(p.caixa))))
    .filter((p) => contasCaixa.VENDAS.includes(p.tipo) && !p.desfeita && (!forma || p.forma === forma));
  const NOMES = await nomesDasFormas();
  const itens = pags.map((p) => ({ data: p.data, hora: p.hora || null, descricao: p.ref || '', canal: p.canal, forma: p.forma, formaNome: NOMES[p.forma] || p.forma,
    valor: Math.round(Number(p.valor) * 100), caixaNome: p.caixaNome || '', por: p.por || '', pedido: p.pedido ?? null, comanda: p.comanda ?? null,
    ...(p.ajuste?.diferenca ? { diferenca: Math.round(Number(p.ajuste.diferenca) * 100) } : {}) })).sort((a, b) => (b.hora || 0) - (a.hora || 0));
  return { tipo: 'lista', periodo: doDia ? { de: doDia, ate: doDia, nome: 'personalizado' } : f.periodo, caixas: f.caixas, todos: f.todos, forma, dia: doDia,
    itens, total: itens.reduce((s, x) => s + x.valor, 0) };
}

/* ---------- Descontos e cancelamentos por pessoa (Relatórios › Equipe, 07/12) ----------
   Descontos e acréscimos: as linhas do relatório de descontos (quem cobrou; na correção, quem corrigiu).
   Cancelamentos: os pedidos cancelados e as mesas liberadas sem conta do período (src/caixa/vendas.js), por quem cancelou.
   Não dependem de caixa: o filtro de caixas vale para os descontos. */
async function equipe(q, usuario) {
  const f = await filtroVendas(q, usuario);
  const d = await descontos(q, usuario);
  const x = await vendasDoPeriodo.doPeriodo(f.periodo, { caixas: f.todos ? null : f.caixas });
  const pessoas = new Map();
  const daPessoa = (nome) => {
    const k = String(nome || '').trim() || 'Sem nome';
    if (!pessoas.has(k)) pessoas.set(k, { nome: k, descontos: 0, qtdDescontos: 0, acrescimos: 0, qtdAcrescimos: 0, cancelamentos: 0, qtdCancelamentos: 0, itens: { descontos: [], cancelamentos: [] } });
    return pessoas.get(k);
  };
  for (const l of d.lista.filter((x) => !x.devolvido)) {
    const p = daPessoa(l.usuario);
    const desc = l.correcao ? l.efeito.descontos : Math.max(0, -l.diferenca);
    const mais = l.correcao ? l.efeito.acrescimos : Math.max(0, l.diferenca);
    if (desc) { p.descontos += desc; p.qtdDescontos += 1; }
    if (mais) { p.acrescimos += mais; p.qtdAcrescimos += 1; }
    p.itens.descontos.push(l);
  }
  for (const c of x.cancelados.lista) {
    const p = daPessoa(c.por);
    p.cancelamentos += c.valor;
    p.qtdCancelamentos += 1;
    p.itens.cancelamentos.push(c);
  }
  const listaPessoas = [...pessoas.values()].sort((a, b) => (b.descontos + b.cancelamentos) - (a.descontos + a.cancelamentos) || a.nome.localeCompare(b.nome, 'pt-BR'));
  return {
    tipo: 'equipe', periodo: f.periodo, caixas: f.caixas, todos: f.todos, pessoas: listaPessoas,
    totais: { descontos: d.totais.descontos + (d.totais.devolvido || 0), devolvido: d.totais.devolvido || 0, qtdDescontos: d.totais.qtdDescontos, acrescimos: d.totais.aMais, qtdAcrescimos: d.totais.qtdAMais,
      cancelamentos: x.cancelados.valor, qtdCancelamentos: x.cancelados.qtd },
  };
}

const RELATORIOS = { categorias, diario, saldos, sessoes, formas, descontos, receber, servico, vendas, lista: listaVendas, equipe };
function gerar(tipo, q, usuario) {
  if (!RELATORIOS[tipo]) falhar(404, 'Relatório não encontrado.');
  return RELATORIOS[tipo](q, usuario);
}

module.exports = { ...RELATORIOS, gerar, saldoAte, FORMAS, ORIGENS, MAX_DIAS };
