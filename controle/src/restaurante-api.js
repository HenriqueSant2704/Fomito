/* O que o sistema de cada cliente (restaurante do Fomito ou de outro sistema da neorq) pode pedir ao controle.
   Ele se identifica com a chave secreta dele (cabeçalho "Authorization: Bearer <chave>")
   e só enxerga as próprias faturas. Combinado com a página Mensalidade do painel.
   Um sistema que atende vários clientes no mesmo servidor (SocietyClub) usa /api/sistema: uma chave do sistema
   e o número do cliente no caminho. As rotas de fatura são as mesmas nos dois jeitos. */
const crypto = require('crypto');
const express = require('express');
const db = require('./banco');
const regras = require('./regras');
const ligacao = require('./ligacao');

const r = express.Router(); // mensalidade e faturas de req.restaurante, já identificado
const LIMITE = 8 * 1024 * 1024; // 8 MB por comprovante
const TIPOS = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
/* Primeiros bytes de cada tipo: o arquivo precisa ser mesmo uma foto ou um PDF (não basta dizer que é) */
const ASSINATURA = { 'image/jpeg': [0xff, 0xd8, 0xff], 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/webp': [0x52, 0x49, 0x46, 0x46], 'application/pdf': [0x25, 0x50, 0x44, 0x46] };
const confere = (buf, tipo) => ASSINATURA[tipo].every((b, i) => buf[i] === b);

const hashDaChave = (chave) => crypto.createHash('sha256').update(String(chave)).digest('hex');
/** Chave nova: "fmt_" (Fomito) ou "nrq_" (outros sistemas) + 48 letras/números. Só é mostrada uma vez; no banco fica só o hash. */
function novaChave(codigo = 'fomito') {
  const chave = (codigo === 'fomito' ? 'fmt_' : 'nrq_') + crypto.randomBytes(24).toString('hex');
  return { chave, hash: hashDaChave(chave), fim: chave.slice(-4) };
}

const chaveEnviada = (req) => /^Bearer\s+(\S+)$/i.exec(req.get('authorization') || '')?.[1];
const CLIENTE = 'SELECT r.*, s.nome AS sistema, s.prefixo FROM restaurantes r JOIN sistemas s ON s.id = r.sistema_id';

/* Descobre o restaurante pela chave */
const router = express.Router();
router.use(async (req, res, next) => {
  try {
    const chave = chaveEnviada(req);
    if (!chave) return res.status(401).json({ erro: 'Chave do restaurante não enviada.' });
    const { rows } = await db.query(`${CLIENTE} WHERE r.chave_hash = $1`, [hashDaChave(chave)]);
    if (!rows[0]) return res.status(401).json({ erro: 'Chave do restaurante inválida.' });
    req.restaurante = rows[0]; req.rotulo = 'restaurante';
    next();
  } catch (e) { next(e); }
}, r);

/* Descobre o sistema pela chave e o cliente pelo número. Cliente de outro sistema responde como se não existisse */
const sistema = express.Router();
sistema.use(async (req, res, next) => {
  try {
    const { rows } = await db.query('SELECT id, codigo FROM sistemas');
    const comChave = rows.filter((s) => ligacao.chaveEntrada(s.codigo));
    if (!comChave.length) return res.status(503).json({ erro: 'A chave desta ligação ainda não foi configurada no Controle.' });
    const chave = chaveEnviada(req);
    if (!chave) return res.status(401).json({ erro: 'Chave do sistema não enviada.' });
    const hash = Buffer.from(hashDaChave(chave));
    req.sistema = comChave.find((s) => crypto.timingSafeEqual(hash, Buffer.from(hashDaChave(ligacao.chaveEntrada(s.codigo)))));
    if (!req.sistema) return res.status(401).json({ erro: 'Chave do sistema inválida.' });
    next();
  } catch (e) { next(e); }
});
sistema.use('/clientes/:referencia', async (req, res, next) => {
  try {
    const { rows } = /^[1-9]\d{0,8}$/.test(req.params.referencia)
      ? await db.query(`${CLIENTE} WHERE r.id = $1 AND r.sistema_id = $2`, [req.params.referencia, req.sistema.id]) : { rows: [] };
    if (!rows[0]) return res.status(404).json({ erro: 'Cliente não encontrado.' });
    req.restaurante = rows[0]; req.rotulo = 'cliente';
    next();
  } catch (e) { next(e); }
}, r);
sistema.use((req, res) => res.status(404).json({ erro: 'Endereço não encontrado.' }));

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
      /* Cancelado (17/12): o painel do restaurante mostra "Cancelado" no campinho; vencidas que ficaram continuam para pagar */
      [req.rotulo]: { nome: rest.nome, cancelado: !rest.ativo, cancelado_em: rest.ativo ? null : rest.cancelado_em },
      plano: {
        nome: rest.sistema, valor: naPromo ? rest.promo_valor : rest.valor, dia_vencimento: regras.diaDo(rest, rg),
        promocao: naPromo ? { valor: rest.promo_valor, meses: rest.promo_meses, ate: fim, valor_depois: rest.valor } : null,
        dias_fatura: rg.dias_fatura, dias_aviso: rg.dias_aviso, cliente_desde: rest.inicio,
      },
      pix: { tipo: rg.pix_tipo, chave: rg.pix_chave, nome: rg.pix_nome },
      faturas: rows.map((f) => regras.faturaParaRestaurante(f, rest.prefixo)),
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
    if (!confere(arquivo, tipo)) return res.status(400).json({ erro: 'O arquivo não parece ser uma foto ou um PDF.' });
    /* Data do pagamento: data de verdade e não no futuro (amanhã ainda passa, por causa do fuso) */
    const valida = regras.dataValida(data_pagamento);
    const amanha = new Date(Date.parse(regras.hoje() + 'T12:00:00Z') + 864e5).toISOString().slice(0, 10);
    if (valida && data_pagamento > amanha) return res.status(400).json({ erro: 'A data do pagamento não pode ser no futuro.' });
    const data = valida ? data_pagamento : regras.hoje();
    const { rows } = await db.query(
      `UPDATE faturas SET estado = 'analise', comprovante = $3, comprovante_nome = $4, comprovante_tipo = $5,
         data_pagamento = $6, observacao = $7, enviado_em = now(), recusa_motivo = NULL
       WHERE id = $1 AND restaurante_id = $2 AND estado = 'aberta'
       RETURNING ${COLUNAS}`,
      [Number(req.params.id) || 0, req.restaurante.id, arquivo, String(nome || 'comprovante').slice(0, 120), tipo,
        data, observacao ? String(observacao).slice(0, 500) : null]);
    if (rows[0]) return res.json(regras.faturaParaRestaurante(rows[0], req.restaurante.prefixo));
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

module.exports = { router, sistema, novaChave, hashDaChave, TIPOS, confere, LIMITE };
