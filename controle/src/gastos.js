/* Ganhos, gastos e investimentos de todos os sistemas da neorq: quanto sobra em cada mês e a parte de cada sócio.
   Mensalidades pagas e ganhos avulsos entram; gastos (manter) e investimentos (crescer) saem. A sobra é uma só, da empresa inteira.
   As contas são feitas em centavos inteiros, para a soma das partes sempre bater com o total. */
const db = require('./banco');

const SOCIOS = ['Miguel', 'Lucas'];
const EQUIPE = 'equipe'; // pago com o dinheiro das mensalidades (conta da equipe)
const CATEGORIAS = ['Domínio', 'Servidor', 'Banco de dados', 'Programas e serviços', 'Divulgação', 'Equipamento', 'Impostos e taxas', 'Outros'];
/** De quantos em quantos meses o gasto se repete (0 = uma vez só) */
const REPETE = { uma_vez: 0, mes: 1, trimestre: 3, semestre: 6, ano: 12 };

const cent = (v) => Math.round(Number(v || 0) * 100);
const real = (c) => c / 100;
const mesDe = (data) => data.slice(0, 7);
function somaMeses(ref, n) {
  const [a, m] = ref.split('-').map(Number), t = a * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}
function diasDoMes(ref) { const [a, m] = ref.split('-').map(Number); return new Date(Date.UTC(a, m, 0)).getUTCDate(); }

/** O n-ésimo pagamento de um gasto certo (dia 31 em mês curto = último dia). null = não tem mais */
function pagamentoN(g, n) {
  const passo = REPETE[g.repete];
  if (!passo && n > 0) return null;
  const ref = somaMeses(mesDe(g.inicio), n * passo);
  return `${ref}-${String(Math.min(+g.inicio.slice(8), diasDoMes(ref))).padStart(2, '0')}`;
}
/** Datas dos pagamentos entre "de" e "ate" (inclusive) */
function datasEntre(g, de, ate) {
  const datas = [];
  for (let n = 0; n < 600; n++) {
    const d = pagamentoN(g, n);
    if (!d || d > ate) break;
    if (d >= de) datas.push(d);
  }
  return datas;
}
/** Próximo pagamento de um gasto certo depois de hoje, ou null */
function proximo(g, hoje) {
  if (g.tipo !== 'certo' || g.encerrado_em) return null;
  for (let n = 0; n < 600; n++) {
    const d = pagamentoN(g, n);
    if (!d) return null;
    if (d > hoje && !(g.gerar_desde && d < g.gerar_desde)) return d;
  }
  return null;
}

/** Como um pagamento entra nas contas: { "AAAA-MM": centavos }. O anual vira 12 pedaços; os centavos que sobram ficam nos primeiros */
function pedacos(p, repartir) {
  const total = cent(p.valor), n = repartir ? p.meses : 1, base = Math.floor(total / n), resto = total - base * n;
  const r = {};
  for (let i = 0; i < n; i++) r[somaMeses(mesDe(p.data), i)] = base + (i < resto ? 1 : 0);
  return r;
}

/** Quanto um gasto que varia deve dar no mês: a estimativa de vocês ou a média dos últimos 3 meses fechados com valor anotado. null = não dá para saber */
function estimativaDoMes(g, ref, pags, mesAtual) {
  if (g.estimativa > 0) return g.estimativa_por === 'dia' ? cent(g.estimativa) * diasDoMes(ref) : cent(g.estimativa);
  const porMes = {};
  for (const p of pags) if (mesDe(p.data) < mesAtual) porMes[mesDe(p.data)] = (porMes[mesDe(p.data)] || 0) + cent(p.valor);
  const ult = Object.keys(porMes).sort().slice(-3);
  return ult.length ? Math.round(ult.reduce((s, k) => s + porMes[k], 0) / ult.length) : null;
}

/** Porcentagem do Miguel no mês (a última divisão que já valia) */
function parteMiguel(divisoes, ref) {
  let pc = 50;
  for (const d of [...divisoes].sort((a, b) => (a.desde < b.desde ? -1 : 1))) if (d.desde <= ref) pc = d.miguel;
  return pc;
}
/** Divide a sobra: "lucro" = a parte dele na sobra; "bolso" = o que ele adiantou; "recebe" = o que ele tira da conta (negativo = precisa pôr) */
function dividir(sobra, pc, bolso) {
  const m = Math.round(sobra * pc / 100), partes = { Miguel: m, Lucas: sobra - m };
  return SOCIOS.map((nome) => ({ nome, pc: nome === 'Miguel' ? pc : 100 - pc, lucro: partes[nome], bolso: bolso[nome] || 0, recebe: partes[nome] + (bolso[nome] || 0) }));
}
const partesEmReais = (ps) => ps.map((p) => ({ ...p, lucro: real(p.lucro), bolso: real(p.bolso), recebe: real(p.recebe) }));

/** A conta de cada mês. Só faz conta (não lê o banco), para dar para testar com qualquer data.
 *  faturas: { referencia, vencimento, valor, situacao, data_pagamento, confirmado_em, restaurante, sistema_id }
 *  ganhos (avulsos): { id, data, descricao, valor, sistema_id } */
function calcular({ hoje, gastos, pagamentos, faturas, divisoes, repartir, ganhos = [] }) {
  const atual = mesDe(hoje);
  const doGasto = (id) => pagamentos.filter((p) => p.gasto_id === id);
  const pagas = faturas.filter((f) => f.situacao === 'paga' && f.data_pagamento).map((f) => ({ ...f, mes: mesDe(f.data_pagamento) }));

  let ref = [atual, ...pagamentos.map((p) => mesDe(p.data)), ...pagas.map((f) => f.mes), ...ganhos.map((g) => mesDe(g.data))].sort()[0];
  const limite = somaMeses(atual, -119); // no máximo 10 anos de tabela
  if (ref < limite) ref = limite;
  const partidos = pagamentos.map((p) => ({ p, em: pedacos(p, repartir) }));

  const porId = Object.fromEntries(gastos.map((g) => [g.id, g]));
  const meses = [];
  for (; ref <= atual; ref = somaMeses(ref, 1)) {
    const entradas = pagas.filter((f) => f.mes === ref);
    const avulsos = ganhos.filter((g) => mesDe(g.data) === ref);
    const mensalidades = entradas.reduce((s, f) => s + cent(f.valor), 0), entrou = mensalidades + avulsos.reduce((s, g) => s + cent(g.valor), 0);
    const itens = {}, bolso = {}, tipos = { certo: 0, varia: 0 };
    /* resultado de cada sistema ("geral" = da neorq) e a lista do mês, linha por linha */
    const sis = {}, lanc = [];
    const no = (id) => (sis[id ?? 'geral'] ||= { sistema_id: id ?? null, entrou: 0, manter: 0, investido: 0 });
    for (const f of entradas) { no(f.sistema_id).entrou += cent(f.valor); lanc.push({ tipo: 'ganho', data: f.data_pagamento, descricao: f.restaurante, referencia: f.referencia, sistema_id: f.sistema_id ?? null, fatura_id: f.id, valor: f.valor }); }
    for (const g of avulsos) { no(g.sistema_id).entrou += cent(g.valor); lanc.push({ tipo: 'ganho', data: g.data, descricao: g.descricao, sistema_id: g.sistema_id ?? null, ganho_id: g.id, valor: g.valor }); }
    for (const { p, em } of partidos) {
      const c = em[ref]; if (c == null) continue;
      itens[p.gasto_id] = (itens[p.gasto_id] || 0) + c;
      if (p.pago_por !== EQUIPE) bolso[p.pago_por] = (bolso[p.pago_por] || 0) + c;
      const g = porId[p.gasto_id] || {}, inv = !!g.investimento;
      no(g.sistema_id)[inv ? 'investido' : 'manter'] += c;
      /* gasto repartido: nos meses seguintes ele aparece no dia 1, com a parte daquele mês */
      if (c) lanc.push({ tipo: inv ? 'investimento' : 'gasto', data: mesDe(p.data) === ref ? p.data : ref + '-01', descricao: g.nome, sistema_id: g.sistema_id ?? null, gasto_id: p.gasto_id, pagamento_id: p.id,
        quem: p.pago_por, pago: !!p.pago_em, parte: repartir && p.meses > 1 ? p.meses : null, valor: real(c) });
    }
    for (const g of gastos) tipos[g.tipo] += itens[g.id] || 0;
    const gasto = tipos.certo + tipos.varia, investido = Object.values(sis).reduce((s, x) => s + x.investido, 0), sobra = entrou - gasto, pc = parteMiguel(divisoes, ref);
    /* Gasto que varia, em mês que já acabou, sem nenhum valor anotado: a sobra daquele mês está maior do que a de verdade */
    const falta = ref === atual ? [] : gastos.filter((g) => g.tipo === 'varia' && mesDe(g.gerar_desde || g.inicio) <= ref && !(g.encerrado_em && mesDe(g.encerrado_em) < ref)
      && !doGasto(g.id).some((p) => mesDe(p.data) === ref)).map((g) => g.id);
    const m = {
      ref, entrou, mensalidades, gasto, manter: gasto - investido, investido, certo: tipos.certo, varia: tipos.varia, sobra, pc, falta, bolso, partes: dividir(sobra, pc, bolso),
      saiu: pagamentos.filter((p) => p.pago_em && mesDe(p.pago_em) === ref).reduce((s, p) => s + cent(p.valor), 0), // o que foi pago de verdade no mês
      entradas: entradas.map((f) => ({ fatura_id: f.id, nome: f.restaurante, referencia: f.referencia, valor: f.valor })),
      sistemas: Object.values(sis).map((x) => ({ sistema_id: x.sistema_id, entrou: real(x.entrou), manter: real(x.manter), investido: real(x.investido), resultado: real(x.entrou - x.manter - x.investido) })),
      lancamentos: lanc.sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0)),
      itens: Object.entries(itens).map(([id, c]) => ({ gasto_id: +id, valor: real(c) })).sort((a, b) => b.valor - a.valor),
    };
    if (ref === atual) m.previsao = prever(m, { hoje, gastos, doGasto, faturas, repartir });
    meses.push(m);
  }

  const soma = (k) => meses.reduce((s, m) => s + m[k], 0);
  const total = {
    entrou: real(soma('entrou')), gasto: real(soma('gasto')), manter: real(soma('manter')), investido: real(soma('investido')), sobra: real(soma('sobra')),
    partes: partesEmReais(SOCIOS.map((nome, i) => {
      const t = (k) => meses.reduce((s, m) => s + m.partes[i][k], 0);
      return { nome, lucro: t('lucro'), bolso: t('bolso'), recebe: t('recebe') };
    })),
  };
  return {
    total, a_pagar: real(pagamentos.filter((p) => !p.pago_em).reduce((s, p) => s + cent(p.valor), 0)),
    meses: meses.map(({ bolso, ...m }) => ({ ...m, entrou: real(m.entrou), mensalidades: real(m.mensalidades), gasto: real(m.gasto), manter: real(m.manter), investido: real(m.investido), certo: real(m.certo), varia: real(m.varia), sobra: real(m.sobra), saiu: real(m.saiu), partes: partesEmReais(m.partes) })),
  };
}

/** Como o mês de agora deve terminar: o que já entrou e saiu, mais o que ainda falta até o último dia */
function prever(m, { hoje, gastos, doGasto, faturas, repartir }) {
  const fim = `${m.ref}-${diasDoMes(m.ref)}`;
  const receber = faturas.filter((f) => ['em_aberto', 'vencida', 'em_analise'].includes(f.situacao) && f.vencimento <= fim).reduce((s, f) => s + cent(f.valor), 0);
  const bolso = { ...m.bolso }, semPrevisao = [];
  let aVir = 0;
  for (const g of gastos) {
    if (g.encerrado_em) continue;
    let c = 0;
    if (g.tipo === 'certo') {
      for (const d of datasEntre(g, hoje, fim)) if (d > hoje && !(g.gerar_desde && d < g.gerar_desde)) c += pedacos({ data: d, valor: g.valor, meses: REPETE[g.repete] || 1 }, repartir)[m.ref];
    } else if (mesDe(g.inicio) <= m.ref) {
      const pags = doGasto(g.id), est = estimativaDoMes(g, m.ref, pags, m.ref);
      if (est == null) semPrevisao.push(g.id);
      else c = Math.max(0, est - pags.filter((p) => mesDe(p.data) === m.ref).reduce((s, p) => s + cent(p.valor), 0));
    }
    aVir += c;
    if (c && g.pago_por !== EQUIPE) bolso[g.pago_por] = (bolso[g.pago_por] || 0) + c;
  }
  const sobra = m.sobra + receber - aVir;
  return { receber: real(receber), gastos: real(aVir), sobra: real(sobra), partes: partesEmReais(dividir(sobra, m.pc, bolso)), sem_previsao: semPrevisao };
}

/** Lança sozinho os pagamentos dos gastos certos que já chegaram na data. Não repete os que já existem (nem os que vocês apagaram) */
async function lancarCertos(hoje) {
  const { rows } = await db.query(`SELECT * FROM gastos WHERE tipo = 'certo' AND excluido_em IS NULL AND encerrado_em IS NULL AND inicio <= $1`, [hoje]);
  if (!rows.length) return;
  const { rows: ja } = await db.query('SELECT gasto_id, parcela FROM gasto_pagamentos WHERE parcela IS NOT NULL');
  const tem = new Set(ja.map((p) => p.gasto_id + '|' + p.parcela));
  for (const g of rows) {
    const de = g.gerar_desde && g.gerar_desde > g.inicio ? g.gerar_desde : g.inicio;
    for (const d of datasEntre(g, de, hoje)) {
      if (tem.has(g.id + '|' + d)) continue;
      await db.query(`INSERT INTO gasto_pagamentos (gasto_id, data, valor, meses, pago_por, parcela) VALUES ($1,$2,$3,$4,$5,$2)
        ON CONFLICT (gasto_id, parcela) DO NOTHING`, [g.id, d, g.valor, REPETE[g.repete] || 1, g.pago_por]);
    }
  }
}

/** Tudo que a tela Gastos e sobra precisa */
async function ler(hoje, faturas, repartir) {
  await lancarCertos(hoje);
  const [gs, ps, ds, rs, av] = await Promise.all([
    db.query(`SELECT id, nome, categoria, sistema_id, investimento, tipo, repete, valor, estimativa, estimativa_por, pago_por, inicio, gerar_desde, nota, criado_em, criado_por, encerrado_em, encerrado_por
              FROM gastos WHERE excluido_em IS NULL ORDER BY lower(nome), id`),
    db.query(`SELECT p.id, p.gasto_id, p.data, p.valor, p.meses, p.pago_por, p.nota, p.criado_em, p.criado_por, p.parcela IS NOT NULL AS sozinho, p.anexo_nome,
              p.pago_em, p.pago_marcado_por, p.comprovante_nome
              FROM gasto_pagamentos p JOIN gastos g ON g.id = p.gasto_id WHERE p.removido_em IS NULL AND g.excluido_em IS NULL ORDER BY p.data DESC, p.id DESC`),
    db.query('SELECT desde, miguel, por, em FROM divisoes ORDER BY desde'),
    db.query('SELECT id, nome, sistema_id FROM restaurantes'),
    db.query('SELECT id, data, descricao, valor, sistema_id, restaurante_id, nota, criado_em, criado_por FROM ganhos WHERE removido_em IS NULL ORDER BY data DESC, id DESC'),
  ]);
  const cli = Object.fromEntries(rs.rows.map((x) => [x.id, x]));
  const conta = calcular({
    hoje, gastos: gs.rows, pagamentos: ps.rows, divisoes: ds.rows, repartir, ganhos: av.rows,
    faturas: faturas.map((f) => ({ ...f, restaurante: cli[f.restaurante_id].nome, sistema_id: cli[f.restaurante_id].sistema_id })),
  });
  return {
    ...conta, categorias: CATEGORIAS, divisoes: ds.rows, repartir, ganhos: av.rows,
    gastos: gs.rows.map((g) => ({ ...g, proximo: proximo(g, hoje), pagamentos: ps.rows.filter((p) => p.gasto_id === g.id) })),
  };
}

module.exports = { SOCIOS, EQUIPE, CATEGORIAS, REPETE, calcular, pedacos, datasEntre, proximo, lancarCertos, ler };
