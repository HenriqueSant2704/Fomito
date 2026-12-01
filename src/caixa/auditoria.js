// Auditoria do caixa: toda criação, edição, cancelamento, abertura, fechamento e revisão
// grava quem fez, quando, o antes, o depois e o motivo. A tabela só recebe linhas.
async function auditar(c, { por, acao, alvo, alvoId, antes = null, depois = null, motivo = null }) {
  await c.query(
    'INSERT INTO caixa_auditoria (por, acao, alvo, alvo_id, antes, depois, motivo) VALUES ($1, $2, $3, $4, $5, $6, $7)',
    [por || null, acao, alvo, alvoId == null ? null : String(alvoId), antes, depois, motivo || null]);
}

async function historico(c, alvo, alvoId) {
  const { rows } = await c.query('SELECT em, por, acao, antes, depois, motivo FROM caixa_auditoria WHERE alvo = $1 AND alvo_id = $2 ORDER BY id', [alvo, String(alvoId)]);
  return rows.map((x) => ({ ...x, em: new Date(x.em).getTime() }));
}

module.exports = { auditar, historico };
