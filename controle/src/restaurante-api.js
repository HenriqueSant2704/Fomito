/* O que o sistema de cada restaurante pode pedir ao controle.
   Ele se identifica com a chave secreta dele (cabeçalho "Authorization: Bearer <chave>")
   e só enxerga as próprias faturas. Combinado com a página Mensalidade do painel. */
const crypto = require('crypto');
const express = require('express');
const db = require('./banco');
const regras = require('./regras');

const r = express.Router();
const LIMITE = 8 * 1024 * 1024; // 8 MB por comprovante
const TIPOS = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

const hashDaChave = (chave) => crypto.createHash('sha256').update(String(chave)).digest('hex');
/** Chave nova: "fmt_" + 48 letras/números. Só é mostrada uma vez; no banco fica só o hash. */
function novaChave() {
  const chave = 'fmt_' + crypto.randomBytes(24).toString('hex');
  return { chave, hash: hashDaChave(chave), fim: chave.slice(-4) };
}

/* Descobre o restaurante pela chave */
r.use(async (req, res, next) => {
  try {
    const m = /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '');
    if (!m) return res.status(401).json({ erro: 'Chave do restaurante não enviada.' });
    const { rows } = await db.query('SELECT * FROM restaurantes WHERE chave_hash = $1', [hashDaChave(m[1])]);
    if (!rows[0]) return res.status(401).json({ erro: 'Chave do restaurante inválida.' });
    req.restaurante = rows[0];
    next();
  } catch (e) { next(e); }
});

const COLUNAS = `id, restaurante_id, referencia, vencimento, valor, estado, data_pagamento, observacao, enviado_em,
  confirmado_em, recusa_motivo, comprovante_nome, comprovante_tipo`;

r.get('/mensalidade', async (req, res, next) => {
  try {
    const rest = req.restaurante;
    await regras.gerarFaturas(rest.id);
    const rg = await regras.lerRegras();
    const { rows } = await db.query(
      `SELECT ${COLUNAS} FROM faturas WHERE restaurante_id = $1 AND estado <> 'cancelada' ORDER BY referencia DESC`, [rest.id]);
    /* "valor" é o que ele paga agora (na promoção, o valor da promoção); "promocao" diz até quando e quanto fica depois */
    const fim = regras.fimPromocao(rest), mesAtual = regras.hoje().slice(0, 7);
    const naPromo = fim && mesAtual <= fim;
    res.json({
      restaurante: { nome: rest.nome },
      plano: {
        nome: 'Fomito', valor: naPromo ? rest.promo_valor : rest.valor, dia_vencimento: rg.dia_vencimento,
        promocao: naPromo ? { valor: rest.promo_valor, meses: rest.promo_meses, ate: fim, valor_depois: rest.valor } : null,
        dias_fatura: rg.dias_fatura, dias_aviso: rg.dias_aviso, cliente_desde: rest.inicio,
      },
      pix: { tipo: rg.pix_tipo, chave: rg.pix_chave, nome: rg.pix_nome },
      faturas: rows.map(regras.faturaParaRestaurante),
    });
  } catch (e) { next(e); }
});

r.post('/faturas/:id/comprovante', express.json({ limit: '12mb' }), async (req, res, next) => {
  try {
    const { nome, tipo, arquivo_base64, data_pagamento, observacao } = req.body || {};
    if (!TIPOS.includes(tipo)) return res.status(400).json({ erro: 'Envie uma foto (JPG, PNG) ou um PDF.' });
    if (!arquivo_base64 || typeof arquivo_base64 !== 'string') return res.status(400).json({ erro: 'Falta o comprovante.' });
    const arquivo = Buffer.from(arquivo_base64.replace(/^data:[^,]*,/, ''), 'base64');
    if (!arquivo.length) return res.status(400).json({ erro: 'O comprovante veio vazio.' });
    if (arquivo.length > LIMITE) return res.status(413).json({ erro: 'O comprovante passa de 8 MB.' });
    const data = /^\d{4}-\d{2}-\d{2}$/.test(data_pagamento || '') ? data_pagamento : regras.hoje();
    const { rows } = await db.query(
      `UPDATE faturas SET estado = 'analise', comprovante = $3, comprovante_nome = $4, comprovante_tipo = $5,
         data_pagamento = $6, observacao = $7, enviado_em = now(), recusa_motivo = NULL
       WHERE id = $1 AND restaurante_id = $2 AND estado = 'aberta'
       RETURNING ${COLUNAS}`,
      [Number(req.params.id) || 0, req.restaurante.id, arquivo, String(nome || 'comprovante').slice(0, 120), tipo,
        data, observacao ? String(observacao).slice(0, 500) : null]);
    if (rows[0]) return res.json(regras.faturaParaRestaurante(rows[0]));
    const { rows: ex } = await db.query(`SELECT estado FROM faturas WHERE id = $1 AND restaurante_id = $2 AND estado <> 'cancelada'`,
      [Number(req.params.id) || 0, req.restaurante.id]);
    if (!ex[0]) return res.status(404).json({ erro: 'Fatura não encontrada.' });
    res.status(409).json({ erro: ex[0].estado === 'paga' ? 'Esta fatura já está paga.' : 'Esta fatura já está em análise.' });
  } catch (e) { next(e); }
});

r.get('/faturas/:id/comprovante', async (req, res, next) => {
  try {
    const { rows } = await db.query(
      'SELECT comprovante, comprovante_tipo, comprovante_nome FROM faturas WHERE id = $1 AND restaurante_id = $2',
      [Number(req.params.id) || 0, req.restaurante.id]);
    if (!rows[0]?.comprovante) return res.status(404).json({ erro: 'Sem comprovante.' });
    res.set('Content-Type', rows[0].comprovante_tipo);
    res.set('Content-Disposition', `inline; filename="${encodeURIComponent(rows[0].comprovante_nome || 'comprovante')}"`);
    res.send(rows[0].comprovante);
  } catch (e) { next(e); }
});

module.exports = { router: r, novaChave, hashDaChave };
