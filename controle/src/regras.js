/* Regras da cobrança: datas, geração das faturas e como cada fatura aparece (para nós e para o restaurante) */
const db = require('./banco');

const TEXTO_PADRAO = 'Olá, {responsavel}! Tudo bem? Aqui é do Fomito.\n\n' +
  'Vimos que a mensalidade de {mes} do {restaurante}, no valor de {valor}, venceu em {vencimento} e ainda está em aberto.\n\n' +
  'Se você já pagou, é só abrir Mensalidade no seu painel, clicar em Já paguei e anexar o comprovante.\n\n' +
  'Qualquer dúvida, estamos por aqui. Obrigado!';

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
const diasEntre = (de, ate) => Math.round((Date.parse(ate + 'T12:00:00Z') - Date.parse(de + 'T12:00:00Z')) / 864e5);

async function lerRegras() {
  const { rows } = await db.query('SELECT * FROM regras WHERE id = 1');
  const r = rows[0];
  if (!r.texto_lembrete) r.texto_lembrete = TEXTO_PADRAO;
  return r;
}

/** Cria as faturas que já devem existir: cada mês aparece X dias antes do vencimento (regra "dias_fatura").
 *  Não mexe nas que já existem. Restaurante desligado não ganha fatura nova. */
async function gerarFaturas(restauranteId) {
  const regras = await lerRegras();
  const h = hoje();
  const { rows } = await db.query(
    'SELECT id, inicio, valor FROM restaurantes WHERE ativo' + (restauranteId ? ' AND id = $1' : ''),
    restauranteId ? [restauranteId] : []);
  for (const r of rows) {
    let ref = r.inicio;
    for (let i = 0; i < 240; i++) {
      const venc = vencimentoDe(ref, regras.dia_vencimento);
      if (diasEntre(h, venc) > regras.dias_fatura) break;
      await db.query(
        `INSERT INTO faturas (restaurante_id, referencia, vencimento, valor) VALUES ($1, $2, $3, $4)
         ON CONFLICT (restaurante_id, referencia) DO NOTHING`, [r.id, ref, venc, r.valor]);
      ref = proximoMes(ref);
    }
  }
}

/** Situação que todos veem: paga, em_analise, vencida ou em_aberto */
function situacao(f, h = hoje()) {
  if (f.estado === 'paga') return 'paga';
  if (f.estado === 'analise') return 'em_analise';
  return f.vencimento < h ? 'vencida' : 'em_aberto';
}

/** A fatura no formato combinado com a página de Mensalidade do painel do restaurante */
function faturaParaRestaurante(f) {
  return {
    id: f.id,
    referencia: f.referencia,
    numero: 'FOM-' + f.referencia,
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

module.exports = { TEXTO_PADRAO, hoje, proximoMes, vencimentoDe, diasEntre, lerRegras, gerarFaturas, situacao, faturaParaRestaurante };
