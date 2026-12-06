// CONTAGEM ÀS CEGAS (decisão do dono de 07/12, PLANO seção 23; Etapa 4, revisão de segurança do lote 2).
// Quem não tem "Ver saldos dos caixas" (caixa.saldos) abre e fecha sem ver o esperado:
//   • contou e bateu: aceita;
//   • não bateu: a contagem é recusada e pede para contar de novo, sem dizer o valor ("tentativa 1 de 3", "2 de 3");
//   • depois da 3ª contagem que não bate, aceita só com o motivo da diferença, e a contagem registrada é a última.
// Toda tentativa (com o valor contado e o horário) fica na auditoria (acao 'contagem_abertura' ou 'contagem_fechamento')
// e, quando a sessão abre ou fecha, também na própria sessão (dados.contagensAbertura / dados.contagensFechamento).
// A tentativa recusada é gravada na transação de quem chama, que devolve { recontar } em vez de lançar o erro:
// assim o registro fica mesmo com a recusa (quem chama lança o erro DEPOIS do commit, com erroDeRecontagem).
const { auditar } = require('./auditoria');
const { erro } = require('../util');

const MAX_TENTATIVAS = 3;
const ACAO = { abertura: 'contagem_abertura', fechamento: 'contagem_fechamento' };

/** As contagens já feitas: na abertura, as do caixa desde o último fechamento dele; no fechamento, as da sessão */
async function anteriores(c, tipo, { caixa, sessao }) {
  const { rows } = tipo === 'fechamento'
    ? await c.query("SELECT em, por, depois FROM caixa_auditoria WHERE alvo = 'sessao' AND alvo_id = $1 AND acao = $2 ORDER BY id", [String(sessao), ACAO.fechamento])
    : await c.query(`SELECT em, por, depois FROM caixa_auditoria WHERE alvo = 'caixa' AND alvo_id = $1 AND acao = $2
        AND em > COALESCE((SELECT max(fechada_em) FROM caixa_sessoes WHERE caixa = $3), 'epoch'::timestamptz) ORDER BY id`, [String(caixa), ACAO.abertura, caixa]);
  return rows.map((x) => ({ contado: x.depois?.contado ?? null, em: new Date(x.em).getTime(), por: x.por, bateu: !!x.depois?.bateu }));
}

/**
 * Confere uma contagem às cegas e registra a tentativa.
 *   tipo: 'abertura' | 'fechamento' · caixa (id) · sessao (id, no fechamento) · nome (do caixa)
 *   contado (centavos) · bate: a contagem bateu com o esperado · motivo · por
 * Devolve { aceita: true, contagens } (todas, para guardar na sessão) ou { aceita: false, recontar } (a mensagem).
 */
async function conferir(c, tipo, { caixa, sessao, nome, contado, bate, motivo, por }) {
  const antes = await anteriores(c, tipo, { caixa, sessao });
  const erradas = antes.filter((x) => !x.bateu).length;
  const aceita = bate || (erradas >= MAX_TENTATIVAS && !!String(motivo || '').trim());
  const tentativa = { contado, em: Date.now(), por, bateu: bate };
  await auditar(c, {
    por, acao: ACAO[tipo], alvo: tipo === 'fechamento' ? 'sessao' : 'caixa', alvoId: tipo === 'fechamento' ? sessao : caixa,
    depois: { contado, bateu: bate, tentativa: antes.length + 1, aceita }, motivo: aceita && !bate ? String(motivo).trim() : null,
  });
  if (aceita) return { aceita: true, contagens: [...antes, tentativa] };
  const n = erradas + 1;
  const acao = tipo === 'fechamento' ? 'fechar' : 'abrir';
  return {
    aceita: false,
    pedeMotivo: n >= MAX_TENTATIVAS,
    recontar: n >= MAX_TENTATIVAS
      ? `A contagem de ${nome} não bateu de novo (${Math.min(n, MAX_TENTATIVAS)}ª de ${MAX_TENTATIVAS}). Informe o motivo da diferença para ${acao} o caixa.`
      : `A contagem de ${nome} não bateu. Conte de novo (tentativa ${n} de ${MAX_TENTATIVAS}).`,
  };
}

/** O erro para a tela (depois do commit): 400 com codigo 'recontar' ou 'motivo' */
function erroDeRecontagem(falhas) {
  const e = erro(400, falhas.map((f) => f.recontar).join(' '));
  e.codigo = falhas.some((f) => f.pedeMotivo) ? 'motivo' : 'recontar';
  return e;
}

module.exports = { MAX_TENTATIVAS, conferir, anteriores, erroDeRecontagem };
