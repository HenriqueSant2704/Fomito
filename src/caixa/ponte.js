// Ponte entre a loja (pedidos, mesas, venda rápida, convênio, bolsas) e o caixa novo (fase 2, "a troca").
//
// O "caixa do dia" de antes (tabela caixas) continua sendo o TURNO: abre e fecha o dia da loja,
// trava os pedidos sem caixa aberto, junta o dia de ontem e guarda o registro das vendas (Concluídos,
// página do dia). O DINHEIRO agora mora no caixa novo: cada pagamento vira um movimento no caixa certo,
// na mesma transação. É daqui que sai o "deveria ter" da gaveta e das bolsas.
//
// Para onde vai cada pagamento:
//   dinheiro → bolsa do motoboy (entrega), bolsa do garçom com bolsa (mesa dele) ou Gaveta do balcão
//   pix      → Conta Pix / Banco
//   crédito e débito → Maquininha (a receber)
//   convênio → nada (é a receber; entra quando o cliente paga o convênio)
// Categoria pela origem: entrega = Vendas delivery (a taxa de entrega à parte, "Taxa de entrega recebida"),
// mesa = Vendas no salão, balcão/retirada = Vendas balcão, venda rápida = Revenda, convênio pago = Recebimento de convênio.
// Desconto ou valor a mais (item 20): o movimento entra com o valor cobrado de verdade; o desconto fica nos detalhes.
//
// Cada pagamento do turno tem uma chave (cx<turno>:<pagamento>:<versão>): rodar de novo não lança duas vezes.
// Correção = cancela o movimento e lança o certo, ligados por "substitui".
const db = require('../db');
const { falhar, texto } = require('../util');
const { dia: diaHoje } = require('./dinheiro');
const mov = require('./movimentos');
const sessoes = require('./sessoes');
const categorias = require('./categorias');
const { repassar } = require('./repasses');
const contasCaixa = require('../../public/compartilhado/js/contas-caixa.js');

const cent = (v) => Math.round(Number(v || 0) * 100);
const CATEGORIA_DO_TIPO = { entrega: 'venda_delivery', comanda: 'venda_salao', balcao: 'venda_balcao', rapida: 'revenda', convenio: 'convenio' };
const PAPEL_DA_FORMA = { pix: 'banco', credito: 'maquininha', debito: 'maquininha' };
const NOME_TIPO = { motoboy: 'motoboy', garcom: 'garçom' };

/* ---------- Caixas ---------- */

async function contaPorPapel(c, papel) {
  const { rows: [k] } = await c.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel]);
  if (!k) falhar(500, `O caixa do sistema "${papel}" não existe.`);
  return mov.travarCaixa(c, k.id);
}

/** A bolsa (caixa) de um motoboy ou garçom. criar: cria se ainda não existe. Volta travada. */
async function bolsa(c, tipo, nome, { criar = true } = {}) {
  const pessoa = texto(nome, 60);
  if (!pessoa) falhar(400, 'Informe de quem é a bolsa.');
  const t = tipo === 'garcom' ? 'garcom' : 'motoboy';
  const achar = async () => (await c.query("SELECT id FROM caixa_contas WHERE papel = 'bolsa' AND pessoa_tipo = $1 AND lower(pessoa) = lower($2)", [t, pessoa])).rows[0];
  let k = await achar();
  if (!k && criar) {
    for (const nomeConta of [`Bolsa · ${pessoa}`, `Bolsa · ${pessoa} (${NOME_TIPO[t]})`]) {
      ({ rows: [k] } = await c.query(
        `INSERT INTO caixa_contas (nome, tipo, controla_sessao, permite_negativo, atendente, papel, pessoa, pessoa_tipo, ordem)
         VALUES ($1, 'entregador', true, false, true, 'bolsa', $2, $3, 50) ON CONFLICT DO NOTHING RETURNING id`, [nomeConta, pessoa, t]));
      if (k) break;
      k = await achar(); // outro aparelho criou a mesma bolsa agora
      if (k) break;
    }
  }
  return k ? mov.travarCaixa(c, k.id) : null;
}

/** Garante a sessão aberta de um caixa que abre e fecha (a bolsa reabre sozinha se recebeu depois de conferida) */
async function garantirSessao(c, conta, { dia, por, em = null, livre = false }) {
  const s = await sessoes.aberta(c, conta.id);
  if (s) return s;
  return sessoes.abrir(c, conta, { contado: Number(conta.saldo), por: por || 'Sistema', dia, dados: { reaberta: true, troco: 0 }, em, livre });
}

/** Dia do caixa (dia da loja) do turno */
const diaDoTurno = (turno) => turno?.dados?.dia || turno?.dados?.dias?.[turno.dados.dias.length - 1] || diaHoje();

/* ---------- Pagamentos → movimentos ---------- */

async function jaLancado(c, chave) {
  const { rows } = await c.query('SELECT id FROM caixa_movimentos WHERE chave = ANY($1::text[]) LIMIT 1', [[chave, `${chave}:taxa`, `${chave}:s`]]);
  return rows.length > 0;
}

/**
 * Lança no caixa novo um pagamento do turno (o mesmo objeto que vai para caixas.dados.movimentos).
 *   turno: { id, dados } (a linha da tabela caixas)
 *   migrar: { historico } → o que não é dinheiro físico (e a sangria) vai para o caixa "Histórico do caixa antigo"
 */
async function espelhar(c, turno, m, { migrar = null, substitui = null } = {}) {
  const versao = (m.correcoes || []).length;
  const chave = `cx${turno.id}:${m.id}:${versao}`;
  if (await jaLancado(c, chave)) return [];
  const data = diaDoTurno(turno);
  const livre = !!migrar;

  if (m.tipo === 'sangria' || m.tipo === 'suprimento') {
    const gaveta = await contaPorPapel(c, 'gaveta');
    await garantirSessao(c, gaveta, { dia: data, por: m.por, em: m.hora, livre });
    const outro = migrar ? await mov.travarCaixa(c, migrar.historico) : m.conta ? await mov.travarCaixa(c, m.conta) : await contaPorPapel(c, 'cofre');
    const [o, d] = m.tipo === 'sangria' ? [gaveta, outro] : [outro, gaveta];
    const r = await repassar(c, { origem: o.id, destino: d.id, valor: cent(m.valor), data, descricao: m.ref, por: m.por, chave, criadoEm: m.hora, livre, detalhes: { ref: m.id, turno: String(turno.id) } }, { [o.id]: o, [d.id]: d });
    return [r.saida, r.entrada];
  }

  const codigo = CATEGORIA_DO_TIPO[m.tipo];
  if (!codigo || m.forma === 'convenio' || !(Number(m.valor) > 0)) return [];

  /* Em qual caixa entra */
  let conta;
  if (m.forma === 'dinheiro') {
    const d = contasCaixa.VENDAS.includes(m.tipo) ? contasCaixa.destino(turno.dados, m) : null;
    conta = d ? await bolsa(c, d.tipo, d.nome) : await contaPorPapel(c, 'gaveta');
  } else if (PAPEL_DA_FORMA[m.forma]) {
    conta = migrar ? await mov.travarCaixa(c, migrar.historico) : await contaPorPapel(c, PAPEL_DA_FORMA[m.forma]);
  } else return [];
  if (conta.controla_sessao) await garantirSessao(c, conta, { dia: data, por: m.por, em: m.hora, livre });

  /* Entrega: a taxa de entrega entra à parte. Com desconto, o desconto sai primeiro do lanche. */
  const total = cent(m.valor);
  let taxa = 0;
  if (m.tipo === 'entrega' && m.pedido) {
    const { rows: [p] } = await c.query("SELECT dados->>'taxa' AS taxa FROM pedidos WHERE num = $1", [Number(m.pedido)]);
    taxa = Math.min(total, Math.max(0, cent(p?.taxa)));
  }
  const detalhes = { ref: m.id, turno: String(turno.id), ...(m.ajuste ? { ajuste: m.ajuste } : {}), ...(m.divisao > 1 ? { divisao: m.divisao } : {}),
    ...(m.telefone ? { telefone: m.telefone } : {}), ...(m.descricao ? { itens: m.descricao } : {}) };
  const base = { direcao: 'entrada', origem: 'venda', data, forma: m.forma, descricao: m.ref || '', pedido: m.pedido ?? null, comanda: m.comanda ?? null,
    detalhes, criadoEm: m.hora || null, substitui };
  const feitos = [];
  if (total - taxa > 0) feitos.push(await mov.gravar(c, conta, { ...base, valor: total - taxa, categoria: await categorias.porCodigo(c, codigo), chave }, m.por, { livre }));
  if (taxa > 0) feitos.push(await mov.gravar(c, conta, { ...base, valor: taxa, categoria: await categorias.porCodigo(c, 'taxa_entrega'), descricao: `Taxa de entrega · ${m.ref || ''}`, chave: `${chave}:taxa`, substitui: feitos.length ? null : substitui }, m.por, { livre }));
  /* Venda rápida desfeita (na migração): entra e já sai cancelada, como foi */
  if (m.desfeita) for (const f of feitos) await mov.estornar(c, conta, f, { por: m.desfeita.por, motivo: m.desfeita.motivo || 'Venda rápida desfeita', livre: true });
  return feitos;
}

/**
 * Cancela o que um pagamento do turno lançou no caixa novo (correção, venda rápida desfeita, redivisão).
 * Devolve os movimentos cancelados (o primeiro vira o "substitui" do lançamento certo).
 */
async function cancelarEspelho(c, turno, mId, { motivo, por }) {
  const { rows } = await c.query(
    `SELECT ${'id, caixa, direcao, valor, origem, repasse, sessao, data::text AS data, status'} FROM caixa_movimentos
     WHERE detalhes->>'turno' = $1 AND detalhes->>'ref' = $2 AND status = 'ativo' ORDER BY id`, [String(turno.id), String(mId)]);
  const feitos = [];
  for (const r of [...new Set(rows.map((x) => x.repasse).filter(Boolean))]) {
    await c.query("UPDATE caixa_repasses SET status = 'cancelado' WHERE id = $1", [r]);
  }
  for (const x of rows) {
    const conta = await mov.travarCaixa(c, x.caixa);
    /* Bolsa já conferida: reabre para a diferença aparecer na próxima conferência */
    if (conta.controla_sessao) await garantirSessao(c, conta, { dia: diaDoTurno(turno), por });
    await mov.estornar(c, conta, { ...x, id: Number(x.id), valor: Number(x.valor) }, { por, motivo: texto(motivo, 200) || 'Correção', livre: true });
    feitos.push(Number(x.id));
  }
  return feitos;
}

/** Correção de um pagamento: cancela o lançamento antigo e lança o certo, ligados */
async function corrigir(c, turno, m, { motivo, por }) {
  const cancelados = await cancelarEspelho(c, turno, m.id, { motivo, por });
  return espelhar(c, turno, m, { substitui: cancelados[0] || null });
}

/* ---------- Gaveta (sessão = o turno do caixa do dia) ---------- */

async function abrirGaveta(c, { contado, motivo, por, dia, turno }) {
  const gaveta = await contaPorPapel(c, 'gaveta');
  return { conta: gaveta, sessao: await sessoes.abrir(c, gaveta, { contado, motivo, por, dia, dados: { turno } }) };
}

/** O que deveria ter na gaveta agora (saldo) e a sessão aberta */
async function gaveta(c = db) {
  const { rows: [k] } = await c.query("SELECT * FROM caixa_contas WHERE papel = 'gaveta'");
  return { conta: k, saldo: Number(k?.saldo || 0), sessao: k ? await sessoes.aberta(c, k.id) : null };
}

/**
 * Fecha a gaveta: contado (centavos), motivo se não bater, cédulas e o que levar ao cofre (opcional).
 * O que vai ao cofre sai depois do ajuste, com a sessão ainda aberta.
 */
async function fecharGaveta(c, { contado, motivo, por, extra = {}, levarCofre = 0 }) {
  const g = await contaPorPapel(c, 'gaveta');
  await garantirSessao(c, g, { dia: diaHoje(), por });
  return sessoes.fechar(c, g, {
    contado, motivo, por, extra,
    antesDeFechar: async (s) => {
      if (!(levarCofre > 0)) return null;
      if (levarCofre > contado) falhar(400, 'Não dá para levar ao cofre mais do que tem na gaveta.');
      const cofre = await contaPorPapel(c, 'cofre');
      await repassar(c, { origem: g.id, destino: cofre.id, valor: levarCofre, data: s.dados.dia, descricao: 'Levar ao cofre no fechamento', por }, { [g.id]: g, [cofre.id]: cofre });
      return { levouCofre: levarCofre, ficouNaGaveta: contado - levarCofre };
    },
  });
}

/* ---------- Bolsas ---------- */

/**
 * Abre a bolsa (ou ajusta o troco dela com a bolsa aberta). troco em centavos = quanto a pessoa sai levando.
 * O que já estava na bolsa (contado na última conferência) continua nela; a diferença vem da gaveta
 * (ou volta para a gaveta, se ela leva menos). Gaveta e bolsa: repasse, nunca venda.
 */
async function abrirBolsa(c, { tipo, nome, troco, por, dia }) {
  if (!(Number.isSafeInteger(troco) && troco >= 0)) falhar(400, 'Informe o troco (pode ser R$ 0,00).');
  const b = await bolsa(c, tipo, nome);
  let s = await sessoes.aberta(c, b.id, { travar: true });
  let antes;
  if (s) antes = Number(s.dados.troco ?? 0);
  else {
    antes = Number(b.saldo);
    s = await sessoes.abrir(c, b, { contado: Number(b.saldo), por, dia, dados: { troco } });
  }
  const diferenca = troco - antes;
  if (diferenca) {
    const g = await contaPorPapel(c, 'gaveta');
    const [o, d] = diferenca > 0 ? [g, b] : [b, g];
    await repassar(c, { origem: o.id, destino: d.id, valor: Math.abs(diferenca), data: s.dados.dia || dia, descricao: diferenca > 0 ? `Troco para a bolsa de ${b.pessoa}` : `Troco que voltou da bolsa de ${b.pessoa}`, por }, { [g.id]: g, [b.id]: b });
  }
  await sessoes.atualizarDados(c, b.id, { troco });
  return { bolsa: b.id, troco, daGaveta: diferenca };
}

/**
 * Confere a bolsa: contado (centavos) contra o saldo dela. Não bateu: motivo e ajuste.
 * fica = o troco que continua na bolsa para o próximo turno (padrão: o troco que ela levou); o resto vai para a gaveta.
 */
async function conferirBolsa(c, { tipo, nome, contado, motivo, fica = null, por, extra = {} }) {
  const b = await bolsa(c, tipo, nome);
  const s0 = await garantirSessao(c, b, { dia: diaHoje(), por });
  const ficar = fica == null ? Math.min(contado, Number(s0.dados.troco || 0)) : fica;
  if (!(Number.isSafeInteger(ficar) && ficar >= 0)) falhar(400, 'Informe quanto fica na bolsa.');
  if (ficar > contado) falhar(400, 'Não dá para ficar na bolsa mais do que foi contado.');
  return sessoes.fechar(c, b, {
    contado, motivo, por, extra,
    antesDeFechar: async (s) => {
      const passar = contado - ficar;
      if (passar > 0) {
        const g = await contaPorPapel(c, 'gaveta');
        await repassar(c, { origem: b.id, destino: g.id, valor: passar, data: s.dados.dia, descricao: `Acerto da bolsa de ${b.pessoa}`, por }, { [g.id]: g, [b.id]: b });
      }
      return { passouGaveta: passar, ficou: ficar };
    },
  });
}

/** Bolsas que precisam ser conferidas antes de fechar a gaveta: sessão aberta com movimento ou com dinheiro */
async function bolsasPendentes(c) {
  const { rows } = await c.query(`
    SELECT k.id, k.pessoa, k.pessoa_tipo, k.saldo, s.id AS sessao,
      (SELECT count(*) FROM caixa_movimentos m WHERE m.sessao = s.id AND m.status = 'ativo' AND m.origem NOT IN ('ajuste_abertura')) AS qtd
    FROM caixa_contas k JOIN caixa_sessoes s ON s.caixa = k.id AND s.aberta
    WHERE k.papel = 'bolsa' ORDER BY k.pessoa`);
  return rows.map((x) => ({ id: x.id, nome: x.pessoa, tipo: x.pessoa_tipo, saldo: Number(x.saldo), sessao: x.sessao, qtd: Number(x.qtd) }));
}

/** Fecha sozinho as bolsas abertas que não têm nada (sem dinheiro e sem movimento) */
async function fecharBolsasVazias(c, por) {
  for (const b of await bolsasPendentes(c)) {
    if (b.saldo !== 0 || b.qtd > 0) continue;
    const conta = await mov.travarCaixa(c, b.id);
    await sessoes.fechar(c, conta, { contado: 0, por, extra: { sozinha: true } });
  }
}

/* ---------- Resumo para as telas ---------- */

const COLS = `m.id, m.caixa, k.nome AS caixa_nome, k.papel, m.direcao, m.origem, m.valor, m.data::text AS data, m.criado_em, m.forma, m.descricao,
  m.pedido, m.comanda, m.status, m.usuario, cat.nome AS categoria_nome`;
const linhaMov = (x) => ({ id: Number(x.id), caixa: x.caixa, caixaNome: x.caixa_nome, papel: x.papel, direcao: x.direcao, origem: x.origem, valor: Number(x.valor),
  data: x.data, criadoEm: new Date(x.criado_em).getTime(), forma: x.forma, descricao: x.descricao, pedido: x.pedido, comanda: x.comanda, status: x.status,
  usuario: x.usuario, categoria: x.categoria_nome });

/**
 * O Caixa do dia em números do caixa novo: gaveta (abriu com, entrou, saiu, deveria ter agora),
 * bolsas (saldo e se já foi conferida), Pix e cartão do dia e as últimas movimentações.
 * dias: os dias do turno aberto (ou o de hoje).
 */
async function resumoDoDia(c = db, { dias = [diaHoje()], atendente = false } = {}) {
  const g = await gaveta(c);
  let sessaoGaveta = null;
  if (g.sessao) {
    const t = await sessoes.totais(c, g.sessao.id);
    const ab = g.sessao.dados.abertura || {};
    sessaoGaveta = { id: g.sessao.id, abertaEm: g.sessao.abertaEm, abertaPor: g.sessao.abertaPor, dia: g.sessao.dados.dia,
      abriuCom: Number(ab.contado ?? 0), esperadoAbertura: Number(ab.esperado ?? 0), diferencaAbertura: Number(ab.diferenca ?? 0), motivoAbertura: ab.motivo || '',
      entrou: t.entrou, saiu: t.saiu };
  }
  /* O último fechamento da gaveta (para a tela de caixa fechado) */
  const { rows: [ug] } = g.conta ? await c.query(`SELECT fechada_em, fechada_por, contado, esperado, diferenca FROM caixa_sessoes
    WHERE caixa = $1 AND NOT aberta ORDER BY fechada_em DESC LIMIT 1`, [g.conta.id]) : { rows: [] };
  const ultimaGaveta = ug ? { em: new Date(ug.fechada_em).getTime(), por: ug.fechada_por, contado: Number(ug.contado), esperado: Number(ug.esperado), diferenca: Number(ug.diferenca) } : null;
  const { rows: bs } = await c.query(`
    SELECT k.id, k.nome, k.pessoa, k.pessoa_tipo, k.saldo, k.ativo, s.id AS sessao, s.aberta_em, s.dados AS sdados,
      (SELECT row_to_json(f) FROM (SELECT fechada_em, fechada_por, contado, esperado, diferenca, dados FROM caixa_sessoes x WHERE x.caixa = k.id AND NOT x.aberta ORDER BY x.fechada_em DESC LIMIT 1) f) AS ultima
    FROM caixa_contas k LEFT JOIN caixa_sessoes s ON s.caixa = k.id AND s.aberta
    WHERE k.papel = 'bolsa' AND k.ativo ORDER BY k.pessoa_tipo DESC, k.pessoa`);
  const bolsas = [];
  for (const x of bs) {
    const t = x.sessao ? await sessoes.totais(c, x.sessao) : null;
    /* Quantos recebimentos (a taxa de entrega é outro movimento do mesmo pedido: conta uma vez só) */
    const vendas = x.sessao ? Number((await c.query(`SELECT count(DISTINCT COALESCE(detalhes->>'ref', id::text)) AS n FROM caixa_movimentos
      WHERE sessao = $1 AND status = 'ativo' AND origem = 'venda'`, [x.sessao])).rows[0].n) : 0;
    const u = x.ultima;
    bolsas.push({ id: x.id, nome: x.nome, pessoa: x.pessoa, tipo: x.pessoa_tipo, saldo: Number(x.saldo), aberta: !!x.sessao,
      troco: x.sessao ? Number(x.sdados?.troco || 0) : 0, entrou: t?.entrou || 0, saiu: t?.saiu || 0, qtd: t?.qtd || 0, vendas, abertaEm: x.aberta_em ? new Date(x.aberta_em).getTime() : null,
      ultima: u ? { em: new Date(u.fechada_em).getTime(), por: u.fechada_por, contado: Number(u.contado), esperado: Number(u.esperado), diferenca: Number(u.diferenca),
        motivo: u.dados?.motivo || '', passouGaveta: Number(u.dados?.passouGaveta || 0), ficou: Number(u.dados?.ficou ?? u.contado), sozinha: !!u.dados?.sozinha } : null });
  }
  const { rows: [f] } = await c.query(`
    SELECT COALESCE(sum(m.valor) FILTER (WHERE k.papel = 'banco'), 0) AS pix, COALESCE(sum(m.valor) FILTER (WHERE k.papel = 'maquininha'), 0) AS cartao,
           COALESCE(sum(m.valor) FILTER (WHERE m.forma = 'credito'), 0) AS credito, COALESCE(sum(m.valor) FILTER (WHERE m.forma = 'debito'), 0) AS debito
    FROM caixa_movimentos m JOIN caixa_contas k ON k.id = m.caixa
    WHERE m.status = 'ativo' AND m.origem = 'venda' AND m.data = ANY($1::date[]) AND m.direcao = 'entrada'`, [dias]);
  /* Últimas movimentações do dia (o atendente vê só os caixas marcados para ele) */
  const { rows: ult } = await c.query(`
    SELECT ${COLS} FROM caixa_movimentos m JOIN caixa_contas k ON k.id = m.caixa LEFT JOIN caixa_categorias cat ON cat.id = m.categoria
    WHERE m.status = 'ativo' AND m.data = ANY($1::date[]) ${atendente ? 'AND k.atendente' : ''} ORDER BY m.id DESC LIMIT 5`, [dias]);
  return {
    gaveta: { id: g.conta?.id, nome: g.conta?.nome, saldo: g.saldo, sessao: sessaoGaveta, ultima: ultimaGaveta },
    bolsas, hoje: { pix: Number(f.pix), cartao: Number(f.cartao), credito: Number(f.credito), debito: Number(f.debito) },
    ultimos: ult.map(linhaMov),
  };
}

/** A bolsa de uma pessoa para o celular dela: só o saldo, se está aberta e a última conferência */
async function bolsaDaPessoa(tipo, nome) {
  const { rows: [k] } = await db.query("SELECT id, saldo FROM caixa_contas WHERE papel = 'bolsa' AND pessoa_tipo = $1 AND lower(pessoa) = lower($2)", [tipo, nome]);
  if (!k) return null;
  const s = await sessoes.aberta(db, k.id);
  const t = s ? await sessoes.totais(db, s.id) : null;
  return { saldo: Number(k.saldo), aberta: !!s, troco: s ? Number(s.dados.troco || 0) : 0, entrou: t?.entrou || 0 };
}

module.exports = {
  CATEGORIA_DO_TIPO, cent, contaPorPapel, bolsa, garantirSessao, diaDoTurno,
  espelhar, cancelarEspelho, corrigir,
  abrirGaveta, gaveta, fecharGaveta, abrirBolsa, conferirBolsa, bolsasPendentes, fecharBolsasVazias,
  resumoDoDia, bolsaDaPessoa,
};
