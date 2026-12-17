// Mensalidade do Fomito (15/12): o restaurante vê e paga a mensalidade do sistema no próprio painel.
//
//   As faturas NÃO ficam no banco do restaurante: ficam no CONTROLE CENTRAL da equipe Fomito (pasta controle/, hospedagem
//   própria), que cuida de todos os restaurantes. Este arquivo é a ponte: o servidor do painel conversa com o controle e
//   a tela do painel só conversa com este servidor (o navegador nunca vê a chave).
//
//   Variáveis no Render do restaurante (as duas juntas; sem elas o campinho da mensalidade não aparece):
//     CONTROLE_URL    endereço do controle central, ex.: https://fomito-controle.onrender.com
//     CONTROLE_CHAVE  a chave secreta DESTE restaurante, gerada no controle (cada restaurante tem a sua)
//
//   O que o controle responde (combinado com a conversa do controle, 15/12), sempre com "Authorization: Bearer <chave>":
//     GET  /api/restaurante/mensalidade                → { restaurante, plano, pix, faturas[] } (mais nova primeiro)
//     POST /api/restaurante/faturas/:id/comprovante    { nome, tipo, arquivo_base64, data_pagamento, observacao } → a fatura
//     GET  /api/restaurante/faturas/:id/comprovante    → o arquivo
//   Situações da fatura: em_aberto, vencida, em_analise (comprovante enviado, falta a equipe conferir) e paga.
//   Quem confirma ou recusa o comprovante é a equipe Fomito, no controle. Aqui o restaurante só envia.
const { falhar, texto } = require('./util');

const ESPERA_MS = 8000; // o controle fora do ar não pode segurar a tela do restaurante
const GUARDAR_MS = 5 * 60 * 1000; // a lista fica guardada 5 minutos (o painel pergunta ao abrir e de tempos em tempos)
const MAX_BYTES = 5 * 1024 * 1024; // comprovante: até 5 MB (a foto já chega diminuída pelo navegador)
const TIPOS = { 'image/jpeg': [0xff, 0xd8], 'image/png': [0x89, 0x50], 'image/webp': [0x52, 0x49], 'application/pdf': [0x25, 0x50] };
const SITUACOES = ['em_aberto', 'vencida', 'em_analise', 'paga'];
const FORA_DO_AR = 'Não deu para carregar a mensalidade agora. Tente de novo em alguns minutos.';
const CHAVE_ERRADA = 'A chave da mensalidade deste sistema não confere. Avise a equipe Fomito.';

const config = () => ({
  url: String(process.env.CONTROLE_URL || '').trim().replace(/\/+$/, ''),
  chave: String(process.env.CONTROLE_CHAVE || '').trim(),
});
const ligada = () => { const c = config(); return !!(c.url && c.chave); };

let guardada = null; // { em, dados }
const esquecer = () => { guardada = null; };

/** Chama o controle com a chave deste restaurante. Erro de rede ou demora → 503 com a mensagem para quem usa. */
async function chamar(metodo, caminho, corpo) {
  const { url, chave } = config();
  let resp;
  try {
    resp = await fetch(url + caminho, {
      method: metodo,
      headers: { Authorization: `Bearer ${chave}`, Accept: 'application/json', ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
      signal: AbortSignal.timeout(ESPERA_MS),
      redirect: 'error',
    });
  } catch {
    falhar(503, FORA_DO_AR);
  }
  if (resp.status === 401 || resp.status === 403) falhar(503, CHAVE_ERRADA);
  return resp;
}
async function lerJson(resp) {
  try { return await resp.json(); } catch { return null; }
}
/** Erro que o controle explicou (409, 413, 400, 404): a mensagem dele vai para a tela; o resto vira "fora do ar" */
async function falharComoControle(resp) {
  const j = await lerJson(resp);
  const recado = j?.erro ?? j?.error; // o controle responde { erro }
  const msg = typeof recado === 'string' ? texto(recado, 200) : '';
  if ([400, 404, 409, 413].includes(resp.status)) falhar(resp.status, msg || 'O controle recusou o envio.');
  falhar(503, FORA_DO_AR);
}

/* O que vem do controle passa por aqui: só os campos combinados, com o tipo certo (a tela escapa os textos de novo) */
const dataIso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v ?? '').slice(0, 10)) ? String(v).slice(0, 10) : null);
const quando = (v) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
const numero = (v, padrao = 0) => (Number.isFinite(Number(v)) ? Number(v) : padrao);
function limparFatura(f) {
  return {
    id: numero(f?.id, null),
    referencia: /^\d{4}-\d{2}$/.test(String(f?.referencia)) ? f.referencia : '',
    numero: texto(f?.numero, 40),
    vencimento: dataIso(f?.vencimento),
    valor: numero(f?.valor),
    situacao: SITUACOES.includes(f?.situacao) ? f.situacao : 'em_aberto',
    data_pagamento: dataIso(f?.data_pagamento),
    enviado_em: quando(f?.enviado_em),
    confirmado_em: quando(f?.confirmado_em),
    observacao: texto(f?.observacao, 200),
    recusa_motivo: f?.recusa_motivo ? texto(f.recusa_motivo, 200) : null,
    comprovante: f?.comprovante ? { nome: texto(f.comprovante.nome, 120) || 'comprovante', tipo: TIPOS[f.comprovante.tipo] ? f.comprovante.tipo : '' } : null,
  };
}
function limpar(j) {
  const p = j?.plano || {}, x = j?.pix || {};
  return {
    ligada: true,
    /* Cancelado no controle (17/12): o campinho mostra "Cancelado"; o que ficou vencido continua para pagar */
    restaurante: { nome: texto(j?.restaurante?.nome, 80), cancelado: j?.restaurante?.cancelado === true, cancelado_em: quando(j?.restaurante?.cancelado_em) },
    plano: {
      nome: texto(p.nome, 60) || 'Plano Fomito',
      valor: numero(p.valor),
      dia_vencimento: numero(p.dia_vencimento, 5),
      dias_fatura: numero(p.dias_fatura, 20),
      dias_aviso: numero(p.dias_aviso, 10),
      cliente_desde: /^\d{4}-\d{2}$/.test(String(p.cliente_desde)) ? p.cliente_desde : null,
      /* Promoção (16/12): valor dos primeiros meses, até qual mês e quanto fica depois */
      promocao: p.promocao && /^\d{4}-\d{2}$/.test(String(p.promocao.ate)) && numero(p.promocao.valor) > 0
        ? { valor: numero(p.promocao.valor), meses: numero(p.promocao.meses), ate: p.promocao.ate, valor_depois: numero(p.promocao.valor_depois) }
        : null,
    },
    pix: { tipo: texto(x.tipo, 30), chave: texto(x.chave, 80), nome: texto(x.nome, 80) },
    faturas: (Array.isArray(j?.faturas) ? j.faturas : []).slice(0, 120).map(limparFatura).filter((f) => f.id != null && f.vencimento),
  };
}

/** A mensalidade deste restaurante. Sem as variáveis: { ligada: false } (o painel esconde o campinho). */
async function obter({ forcar = false } = {}) {
  if (!ligada()) return { ligada: false };
  if (!forcar && guardada && Date.now() - guardada.em < GUARDAR_MS) return guardada.dados;
  const resp = await chamar('GET', '/api/restaurante/mensalidade');
  if (!resp.ok) await falharComoControle(resp);
  const j = await lerJson(resp);
  if (!j) falhar(503, FORA_DO_AR);
  const dados = limpar(j);
  guardada = { em: Date.now(), dados };
  return dados;
}

const idDa = (id) => {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) falhar(404, 'Fatura não encontrada.');
  return n;
};

/** "Já paguei": manda o comprovante (foto ou PDF, data URL) ao controle. A fatura fica "Em análise". */
async function enviarComprovante(id, corpo) {
  if (!ligada()) falhar(404, 'A mensalidade não está ligada neste sistema.');
  const n = idDa(id);
  const m = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(corpo?.arquivo || ''));
  if (!m) falhar(400, 'Anexe o comprovante do pagamento (foto ou PDF).');
  const tipo = m[1].toLowerCase();
  if (!TIPOS[tipo]) falhar(400, 'O comprovante precisa ser uma foto (JPG, PNG) ou um PDF.');
  const dados = Buffer.from(m[2], 'base64');
  if (!dados.length) falhar(400, 'O comprovante está vazio.');
  if (dados.length > MAX_BYTES) falhar(413, 'Comprovante muito grande (máximo 5 MB).');
  if (dados[0] !== TIPOS[tipo][0] || dados[1] !== TIPOS[tipo][1]) falhar(400, 'O arquivo não parece ser o que diz (foto ou PDF).');
  const dataPagamento = dataIso(corpo?.data_pagamento);
  if (!dataPagamento) falhar(400, 'Informe a data do pagamento.');
  const resp = await chamar('POST', `/api/restaurante/faturas/${n}/comprovante`, {
    nome: texto(corpo?.nome, 120) || 'comprovante',
    tipo,
    arquivo_base64: dados.toString('base64'),
    data_pagamento: dataPagamento,
    observacao: texto(corpo?.observacao, 200),
  });
  esquecer(); // a próxima consulta já traz "Em análise"
  if (!resp.ok) await falharComoControle(resp);
  const j = await lerJson(resp);
  return { ok: true, fatura: j ? limparFatura(j.fatura || j) : null };
}

/** O comprovante enviado (para o restaurante ver de novo). Devolve { tipo, dados }. */
async function comprovante(id) {
  if (!ligada()) falhar(404, 'A mensalidade não está ligada neste sistema.');
  const resp = await chamar('GET', `/api/restaurante/faturas/${idDa(id)}/comprovante`);
  if (!resp.ok) await falharComoControle(resp);
  const tipo = String(resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!TIPOS[tipo]) falhar(404, 'Comprovante não encontrado.');
  const dados = Buffer.from(await resp.arrayBuffer());
  if (dados.length > 3 * MAX_BYTES) falhar(404, 'Comprovante não encontrado.');
  return { tipo, dados };
}

module.exports = { ligada, obter, enviarComprovante, comprovante, esquecer, MAX_BYTES };
