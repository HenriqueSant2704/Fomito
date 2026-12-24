/* Regras da cobrança: datas, geração das faturas e como cada fatura aparece (para nós e para o restaurante) */
const db = require('./banco');

const TEXTO_PADRAO = 'Olá, {responsavel}! Tudo bem? Aqui é do Fomito.\n\n' +
  'Vimos que a mensalidade de {mes} do {restaurante}, no valor de {valor}, venceu em {vencimento} e ainda está em aberto.\n\n' +
  'Se você já pagou, é só abrir Mensalidade no seu painel, clicar em Já paguei e anexar o comprovante.\n\n' +
  'Qualquer dúvida, estamos por aqui. Obrigado!';
/* Sistemas sem página de Mensalidade no painel: o Pix vai na própria mensagem */
const TEXTO_GERAL = 'Olá, {responsavel}! Tudo bem? Aqui é da neorq, do {sistema}.\n\n' +
  'Vimos que a mensalidade de {mes} do {cliente}, no valor de {valor}, venceu em {vencimento} e ainda está em aberto.\n\n' +
  'O Pix é {pix}. Se você já pagou, é só mandar o comprovante por aqui.\n\n' +
  'Qualquer dúvida, estamos à disposição. Obrigado!';

/** Hoje no fuso do Brasil, "AAAA-MM-DD" */
function hoje() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
}
const proximoMes = (ref) => {
  let [a, m] = ref.split('-').map(Number);
  m++; if (m > 12) { m = 1; a++; }
  return `${a}-${String(m).padStart(2, '0')}`;
};
/** Dia do vencimento no mês (se o mês for curto, usa o último dia) */
function vencimentoDe(ref, dia) {
  const [a, m] = ref.split('-').map(Number);
  const ultimo = new Date(a, m, 0).getDate();
  return `${ref}-${String(Math.min(dia, ultimo)).padStart(2, '0')}`;
}
/** Data de verdade "AAAA-MM-DD" (recusa 2026-02-30) de 2020 em diante: ano 0026 é erro de digitação, e o dinheiro sumiria das contas */
const DATA_MIN = '2020-01-01';
function dataValida(d) {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d) || d < DATA_MIN) return false;
  const t = new Date(d + 'T12:00:00Z');
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
}
const diasEntre = (de, ate) => Math.round((Date.parse(ate + 'T12:00:00Z') - Date.parse(de + 'T12:00:00Z')) / 864e5);

/** Quantos meses de "de" até "ate" (ambos "AAAA-MM") */
const mesesEntre = (de, ate) => { const [a1, m1] = de.split('-').map(Number), [a2, m2] = ate.split('-').map(Number); return (a2 - a1) * 12 + (m2 - m1); };
/** Último mês da promoção ("AAAA-MM") ou null */
function fimPromocao(r) {
  if (!(r.promo_meses > 0 && r.promo_valor > 0)) return null;
  let ref = r.inicio; for (let i = 1; i < r.promo_meses; i++) ref = proximoMes(ref);
  return ref;
}
/** Valor da mensalidade de um mês: na promoção, o valor dela; depois, o valor normal */
function valorDoMes(r, ref) {
  const i = mesesEntre(r.inicio, ref);
  return r.promo_meses > 0 && r.promo_valor > 0 && i >= 0 && i < r.promo_meses ? r.promo_valor : r.valor;
}
/** Depois de editar o restaurante: as faturas EM ABERTO passam a seguir o valor certo (pagas e em análise ficam como estão) */
async function revalorizarAbertas(restauranteId) {
  const { rows } = await db.query('SELECT id, inicio, valor, promo_valor, promo_meses FROM restaurantes WHERE id = $1', [restauranteId]);
  if (!rows[0]) return;
  /* As lançadas à mão guardam o valor que vocês escolheram */
  const { rows: fs } = await db.query(`SELECT id, referencia FROM faturas WHERE restaurante_id = $1 AND estado = 'aberta' AND origem = 'automatica'`, [restauranteId]);
  for (const f of fs) await db.query('UPDATE faturas SET valor = $2 WHERE id = $1', [f.id, valorDoMes(rows[0], f.referencia)]);
}

async function lerRegras() {
  const { rows } = await db.query('SELECT * FROM regras WHERE id = 1');
  const r = rows[0];
  if (!r.texto_lembrete) r.texto_lembrete = TEXTO_PADRAO;
  return r;
}

/** Os sistemas da neorq, com o texto do lembrete já resolvido (o próprio ou o padrão) */
async function lerSistemas() {
  const { rows } = await db.query('SELECT id, codigo, nome, cliente_um, cliente_varios, prefixo, valor_padrao, texto_lembrete FROM sistemas ORDER BY id');
  return rows.map((s) => ({ ...s, texto_lembrete: s.texto_lembrete || (s.codigo === 'fomito' ? TEXTO_PADRAO : TEXTO_GERAL) }));
}

/** Dia do vencimento do restaurante: o dele, se tiver; senão, o das regras */
const diaDo = (r, rg) => (r?.dia_vencimento >= 1 && r.dia_vencimento <= 28 ? r.dia_vencimento : rg.dia_vencimento);

/** Cria as faturas que já devem existir: cada mês aparece X dias antes do vencimento (regra "dias_fatura").
 *  Não mexe nas que já existem. Restaurante desligado não ganha fatura nova. */
async function gerarFaturas(restauranteId) {
  const regras = await lerRegras();
  const h = hoje();
  const { rows } = await db.query(
    'SELECT id, inicio, cobrar_desde, valor, promo_valor, promo_meses, dia_vencimento FROM restaurantes WHERE ativo' + (restauranteId ? ' AND id = $1' : ''),
    restauranteId ? [restauranteId] : []);
  for (const r of rows) {
    /* depois de reativado, só cobra a partir de cobrar_desde (os meses em que esteve cancelado não viram fatura) */
    let ref = r.cobrar_desde && r.cobrar_desde > r.inicio ? r.cobrar_desde : r.inicio;
    for (let i = 0; i < 240; i++) {
      /* Cada mês nasce com o dia de vencimento de agora; as que já existem não mudam (ON CONFLICT abaixo) */
      const venc = vencimentoDe(ref, diaDo(r, regras));
      if (diasEntre(h, venc) > regras.dias_fatura) break;
      await db.query(
        `INSERT INTO faturas (restaurante_id, referencia, vencimento, valor) VALUES ($1, $2, $3, $4)
         ON CONFLICT (restaurante_id, referencia) DO NOTHING`, [r.id, ref, venc, valorDoMes(r, ref)]);
      ref = proximoMes(ref);
    }
  }
}

/** Situação que todos veem: paga, em_analise, vencida ou em_aberto */
function situacao(f, h = hoje()) {
  if (f.estado === 'paga') return 'paga';
  if (f.estado === 'analise') return 'em_analise';
  if (f.estado === 'cancelada') return 'cancelada';
  return f.vencimento < h ? 'vencida' : 'em_aberto';
}

/** A fatura no formato combinado com a página de Mensalidade do painel do cliente. prefixo = o do sistema dele (Fomito = FOM) */
function faturaParaRestaurante(f, prefixo) {
  return {
    id: f.id,
    referencia: f.referencia,
    numero: `${prefixo}-${f.referencia}`,
    vencimento: f.vencimento,
    valor: f.valor,
    situacao: situacao(f),
    data_pagamento: f.data_pagamento || null,
    enviado_em: f.enviado_em || null,
    confirmado_em: f.confirmado_em || null,
    observacao: f.observacao || null,
    recusa_motivo: f.estado === 'aberta' ? (f.recusa_motivo || null) : null,
    comprovante: f.comprovante_nome ? { nome: f.comprovante_nome, tipo: f.comprovante_tipo } : null,
  };
}

module.exports = { lerSistemas, diaDo, mesesEntre, fimPromocao, valorDoMes, revalorizarAbertas, TEXTO_PADRAO, hoje, dataValida, proximoMes, vencimentoDe, diasEntre, lerRegras, gerarFaturas, situacao, faturaParaRestaurante };
