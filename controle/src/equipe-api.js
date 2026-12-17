/* O que a tela do controle (Miguel e Lucas) usa. Tudo exige login. */
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./banco');
const regras = require('./regras');
const { novaChave } = require('./restaurante-api');

const r = express.Router();
const SEGREDO = () => process.env.JWT_SECRET;
const COOKIE = 'controle_sessao';
const OPCOES = { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: 12 * 3600e3 };

r.use(express.json({ limit: '100kb' }));
/* Só aceita gravação em JSON vinda da própria tela (protege contra formulário de outro site) */
r.use((req, res, next) => {
  if (req.method !== 'GET' && !req.is('application/json')) return res.status(403).json({ erro: 'Requisição recusada.' });
  next();
});

r.post('/entrar', async (req, res, next) => {
  try {
    const nome = String(req.body?.nome || '').trim(), senha = String(req.body?.senha || '');
    const { rows } = await db.query('SELECT * FROM usuarios WHERE lower(nome) = lower($1)', [nome]);
    const u = rows[0];
    if (u?.travado_ate && new Date(u.travado_ate) > new Date())
      return res.status(429).json({ erro: 'Muitas tentativas erradas. Espere 15 minutos.' });
    if (!u || !(await bcrypt.compare(senha, u.senha_hash))) {
      if (u) await db.query(`UPDATE usuarios SET erros = CASE WHEN erros + 1 >= 5 THEN 0 ELSE erros + 1 END,
        travado_ate = CASE WHEN erros + 1 >= 5 THEN now() + interval '15 minutes' END WHERE id = $1`, [u.id]);
      return res.status(401).json({ erro: 'Nome ou senha errados.' });
    }
    await db.query('UPDATE usuarios SET erros = 0, travado_ate = NULL WHERE id = $1', [u.id]);
    res.cookie(COOKIE, jwt.sign({ id: u.id, nome: u.nome }, SEGREDO(), { expiresIn: '12h' }), OPCOES);
    res.json({ nome: u.nome });
  } catch (e) { next(e); }
});
r.post('/sair', (req, res) => { res.clearCookie(COOKIE, OPCOES); res.json({ ok: true }); });

/* Daqui para baixo, só logado */
r.use((req, res, next) => {
  try { req.usuario = jwt.verify(req.cookies?.[COOKIE] || '', SEGREDO()); next(); }
  catch { res.status(401).json({ erro: 'Entre de novo.' }); }
});

r.get('/eu', (req, res) => res.json({ nome: req.usuario.nome }));

r.post('/minha-senha', async (req, res, next) => {
  try {
    const { atual, nova } = req.body || {};
    if (!nova || String(nova).length < 6) return res.status(400).json({ erro: 'A senha nova precisa de 6 caracteres ou mais.' });
    const { rows } = await db.query('SELECT senha_hash FROM usuarios WHERE id = $1', [req.usuario.id]);
    if (!rows[0] || !(await bcrypt.compare(String(atual || ''), rows[0].senha_hash)))
      return res.status(400).json({ erro: 'A senha atual está errada.' });
    await db.query('UPDATE usuarios SET senha_hash = $2 WHERE id = $1', [req.usuario.id, await bcrypt.hash(String(nova), 10)]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

/** Tudo que a tela precisa de uma vez (são poucos restaurantes; o comprovante em si não vem aqui) */
r.get('/tudo', async (req, res, next) => {
  try {
    await regras.gerarFaturas();
    const rg = await regras.lerRegras();
    const [rests, fats, recs, lembs] = await Promise.all([
      db.query('SELECT id, nome, cidade, responsavel, whatsapp, valor, promo_valor, promo_meses, inicio, ativo, chave_fim, cancelado_em, cancelado_por, cancelado_motivo, cobrar_desde FROM restaurantes ORDER BY nome'),
      db.query(`SELECT id, restaurante_id, referencia, vencimento, valor, estado, data_pagamento, observacao, enviado_em,
                  confirmado_em, confirmado_por, recusa_motivo, comprovante_nome, comprovante_tipo, origem, criado_em, criado_por, nota,
                  cancelada_em, cancelada_por, cancelada_motivo, cancelada_junto FROM faturas ORDER BY referencia`),
      db.query('SELECT fatura_id, motivo, por, em FROM recusas ORDER BY em'),
      db.query('SELECT fatura_id, por, em FROM lembretes ORDER BY em'),
    ]);
    const h = regras.hoje();
    const faturas = fats.rows.map((f) => ({
      ...f, situacao: regras.situacao(f, h),
      recusas: recs.rows.filter((x) => x.fatura_id === f.id),
      lembretes: lembs.rows.filter((x) => x.fatura_id === f.id),
    }));
    res.json({
      hoje: h, eu: req.usuario.nome, regras: rg,
      restaurantes: rests.rows.map((x) => ({ ...x, faturas: faturas.filter((f) => f.restaurante_id === x.id) })),
    });
  } catch (e) { next(e); }
});

function dadosRestaurante(b) {
  const nome = String(b.nome || '').trim();
  const valor = Number(b.valor);
  const inicio = String(b.inicio || '');
  if (!nome) return { erro: 'Falta o nome do restaurante.' };
  if (!(valor > 0)) return { erro: 'Valor da mensalidade inválido.' };
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(inicio)) return { erro: 'Mês da primeira mensalidade inválido.' };
  /* Promoção: valor vazio ou 0 = sem promoção */
  const promoValor = b.promo_valor == null || b.promo_valor === '' ? null : Number(b.promo_valor);
  const promoMeses = Math.round(Number(b.promo_meses) || 0);
  const temPromo = promoValor > 0 && promoMeses > 0;
  if (promoValor != null && promoValor !== 0 && !(promoValor > 0)) return { erro: 'Valor da promoção inválido.' };
  if (temPromo && promoMeses > 36) return { erro: 'A promoção pode ter no máximo 36 meses.' };
  return {
    nome, valor, inicio, promo_valor: temPromo ? promoValor : null, promo_meses: temPromo ? promoMeses : 0,
    cidade: String(b.cidade || '').trim(), responsavel: String(b.responsavel || '').trim(),
    whatsapp: String(b.whatsapp || '').trim(), ativo: b.ativo !== false,
  };
}

r.post('/restaurantes', async (req, res, next) => {
  try {
    const d = dadosRestaurante(req.body || {});
    if (d.erro) return res.status(400).json(d);
    const k = novaChave();
    const { rows } = await db.query(
      `INSERT INTO restaurantes (nome, cidade, responsavel, whatsapp, valor, inicio, ativo, chave_hash, chave_fim, promo_valor, promo_meses)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [d.nome, d.cidade, d.responsavel, d.whatsapp, d.valor, d.inicio, d.ativo, k.hash, k.fim, d.promo_valor, d.promo_meses]);
    res.json({ id: rows[0].id, chave: k.chave });
  } catch (e) { next(e); }
});

r.put('/restaurantes/:id', async (req, res, next) => {
  try {
    const d = dadosRestaurante(req.body || {});
    if (d.erro) return res.status(400).json(d);
    /* Valor e promoção novos valem para as faturas em aberto e as próximas; pagas e em análise ficam como estão */
    const id = Number(req.params.id) || 0;
    const { rowCount } = await db.query(
      `UPDATE restaurantes SET nome=$2, cidade=$3, responsavel=$4, whatsapp=$5, valor=$6, inicio=$7, promo_valor=$8, promo_meses=$9 WHERE id=$1`,
      [id, d.nome, d.cidade, d.responsavel, d.whatsapp, d.valor, d.inicio, d.promo_valor, d.promo_meses]);
    if (!rowCount) return res.status(404).json({ erro: 'Restaurante não encontrado.' });
    await regras.revalorizarAbertas(id);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

/* Cancelar restaurante: sai dos ativos e não gera mais faturas. O que já foi pago (e o que está em análise) fica como está.
   As faturas em aberto que ainda não venceram são canceladas junto; as vencidas continuam a cobrar, a não ser que peça para cancelar também. */
r.post('/restaurantes/:id/cancelar', async (req, res, next) => {
  const id = Number(req.params.id) || 0, b = req.body || {};
  const motivo = String(b.motivo || '').trim().slice(0, 300);
  if (!motivo) return res.status(400).json({ erro: 'Escreva o motivo do cancelamento.' });
  const c = await db.pool.connect();
  try {
    await c.query('BEGIN');
    const { rows } = await c.query(
      `UPDATE restaurantes SET ativo=false, cancelado_em=now(), cancelado_por=$2, cancelado_motivo=$3 WHERE id=$1 AND ativo RETURNING id`,
      [id, req.usuario.nome, motivo]);
    if (!rows[0]) { await c.query('ROLLBACK'); return res.status(409).json({ erro: 'Este restaurante já está cancelado.' }); }
    const h = regras.hoje();
    const { rowCount } = await c.query(
      `UPDATE faturas SET estado='cancelada', cancelada_em=now(), cancelada_por=$2, cancelada_motivo=$3, cancelada_junto=true
        WHERE restaurante_id=$1 AND estado='aberta' AND (vencimento >= $4 OR $5)`,
      [id, req.usuario.nome, 'Restaurante cancelado: ' + motivo, h, b.cancelar_vencidas === true]);
    await c.query('COMMIT');
    res.json({ ok: true, faturas_canceladas: rowCount });
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); next(e); } finally { c.release(); }
});

/* Reativar: volta a cobrar a partir do mês escolhido. Os meses em que ficou cancelado não viram fatura;
   as faturas canceladas junto com o restaurante, desse mês em diante, voltam a valer. */
r.post('/restaurantes/:id/reativar', async (req, res, next) => {
  const id = Number(req.params.id) || 0, desde = String(req.body?.desde || '');
  if (!MES.test(desde)) return res.status(400).json({ erro: 'Escolha o mês em que a cobrança volta.' });
  const c = await db.pool.connect();
  try {
    await c.query('BEGIN');
    const { rows } = await c.query(
      `UPDATE restaurantes SET ativo=true, cobrar_desde=$2, cancelado_em=NULL, cancelado_por=NULL, cancelado_motivo=NULL WHERE id=$1 AND NOT ativo RETURNING id`,
      [id, desde]);
    if (!rows[0]) { await c.query('ROLLBACK'); return res.status(409).json({ erro: 'Este restaurante já está ativo.' }); }
    await c.query(
      `UPDATE faturas SET estado='aberta', cancelada_em=NULL, cancelada_por=NULL, cancelada_motivo=NULL, cancelada_junto=false
        WHERE restaurante_id=$1 AND estado='cancelada' AND cancelada_junto AND referencia >= $2`, [id, desde]);
    await c.query('COMMIT');
    await regras.gerarFaturas(id);
    res.json({ ok: true });
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); next(e); } finally { c.release(); }
});

/* Chave nova: a antiga para de funcionar na hora */
r.post('/restaurantes/:id/chave', async (req, res, next) => {
  try {
    const k = novaChave();
    const { rowCount } = await db.query('UPDATE restaurantes SET chave_hash=$2, chave_fim=$3 WHERE id=$1',
      [Number(req.params.id) || 0, k.hash, k.fim]);
    if (!rowCount) return res.status(404).json({ erro: 'Restaurante não encontrado.' });
    res.json({ chave: k.chave });
  } catch (e) { next(e); }
});

/* ---------- Fatura lançada à mão (17/12) ----------
   Uma fatura por mês por restaurante: se o mês já tem fatura (lançada à mão ou automática), recusa.
   Como a automática usa a mesma regra, ela nunca cria outra do mês que vocês já lançaram. */
const MES = /^\d{4}-(0[1-9]|1[0-2])$/, DATA = /^\d{4}-\d{2}-\d{2}$/;
const NOMES_MES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const nomeMes = (ref) => NOMES_MES[+ref.slice(5, 7) - 1] + '/' + ref.slice(0, 4);
const SIT_TXT = { aberta: 'em aberto', analise: 'em análise', paga: 'paga' };

r.post('/restaurantes/:id/faturas', async (req, res, next) => {
  try {
    const id = Number(req.params.id) || 0, b = req.body || {};
    const ref = String(b.referencia || ''), valor = Number(b.valor);
    if (!MES.test(ref)) return res.status(400).json({ erro: 'Escolha o mês da fatura.' });
    if (!(valor > 0)) return res.status(400).json({ erro: 'Valor da fatura inválido.' });
    const rg = await regras.lerRegras();
    const venc = DATA.test(b.vencimento || '') ? b.vencimento : regras.vencimentoDe(ref, rg.dia_vencimento);
    const nota = b.nota ? String(b.nota).trim().slice(0, 300) || null : null;
    const { rows: rs } = await db.query('SELECT id FROM restaurantes WHERE id = $1', [id]);
    if (!rs[0]) return res.status(404).json({ erro: 'Restaurante não encontrado.' });
    await regras.gerarFaturas(id); // as automáticas que já deviam existir entram antes da conferência
    const { rows: ex } = await db.query('SELECT id, estado FROM faturas WHERE restaurante_id = $1 AND referencia = $2', [id, ref]);
    if (ex[0] && ex[0].estado !== 'cancelada')
      return res.status(409).json({ erro: `Já existe a fatura de ${nomeMes(ref)} (${SIT_TXT[ex[0].estado]}). Abra ela para editar.`, fatura_id: ex[0].id });
    let fid;
    if (ex[0]) { /* o mês tinha uma fatura cancelada: ela volta, lançada à mão */
      await db.query(`UPDATE faturas SET estado='aberta', valor=$2, vencimento=$3, nota=$4, origem='manual', criado_em=now(), criado_por=$5,
        cancelada_em=NULL, cancelada_por=NULL, cancelada_motivo=NULL, recusa_motivo=NULL, comprovante=NULL, comprovante_nome=NULL,
        comprovante_tipo=NULL, enviado_em=NULL, data_pagamento=NULL, observacao=NULL WHERE id=$1`, [ex[0].id, valor, venc, nota, req.usuario.nome]);
      fid = ex[0].id;
    } else {
      const { rows } = await db.query(
        `INSERT INTO faturas (restaurante_id, referencia, vencimento, valor, origem, criado_por, nota) VALUES ($1,$2,$3,$4,'manual',$5,$6)
         ON CONFLICT (restaurante_id, referencia) DO NOTHING RETURNING id`, [id, ref, venc, valor, req.usuario.nome, nota]);
      if (!rows[0]) return res.status(409).json({ erro: `Já existe a fatura de ${nomeMes(ref)}.` });
      fid = rows[0].id;
    }
    res.json({ id: fid });
  } catch (e) { next(e); }
});

/* Editar uma fatura em aberto (valor, vencimento, nota) */
r.put('/faturas/:id', async (req, res, next) => {
  try {
    const b = req.body || {}, valor = Number(b.valor);
    if (!(valor > 0)) return res.status(400).json({ erro: 'Valor da fatura inválido.' });
    if (!DATA.test(b.vencimento || '')) return res.status(400).json({ erro: 'Data de vencimento inválida.' });
    const { rows } = await db.query(
      `UPDATE faturas SET valor=$2, vencimento=$3, nota=$4, origem='manual' WHERE id=$1 AND estado='aberta' RETURNING id`,
      [Number(req.params.id) || 0, valor, b.vencimento, b.nota ? String(b.nota).trim().slice(0, 300) || null : null]);
    if (!rows[0]) return res.status(409).json({ erro: 'Só dá para editar fatura em aberto.' });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

/* Cancelar uma fatura em aberto: some para o restaurante e a automática não cria outra do mesmo mês */
r.post('/faturas/:id/cancelar', async (req, res, next) => {
  try {
    const motivo = String(req.body?.motivo || '').trim().slice(0, 300);
    if (!motivo) return res.status(400).json({ erro: 'Escreva o motivo do cancelamento.' });
    const { rows } = await db.query(
      `UPDATE faturas SET estado='cancelada', cancelada_em=now(), cancelada_por=$2, cancelada_motivo=$3 WHERE id=$1 AND estado='aberta' RETURNING id`,
      [Number(req.params.id) || 0, req.usuario.nome, motivo]);
    if (!rows[0]) return res.status(409).json({ erro: 'Só dá para cancelar fatura em aberto.' });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

r.get('/faturas/:id/comprovante', async (req, res, next) => {
  try {
    const { rows } = await db.query('SELECT comprovante, comprovante_tipo FROM faturas WHERE id = $1', [Number(req.params.id) || 0]);
    if (!rows[0]?.comprovante) return res.sendStatus(404);
    res.set('Content-Type', rows[0].comprovante_tipo);
    res.set('Cache-Control', 'private, max-age=300');
    res.send(rows[0].comprovante);
  } catch (e) { next(e); }
});

r.post('/faturas/:id/confirmar', async (req, res, next) => {
  try {
    const { rows } = await db.query(
      `UPDATE faturas SET estado='paga', confirmado_em=now(), confirmado_por=$2 WHERE id=$1 AND estado='analise' RETURNING id`,
      [Number(req.params.id) || 0, req.usuario.nome]);
    if (!rows[0]) return res.status(409).json({ erro: 'Esta fatura não está esperando conferência.' });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

r.post('/faturas/:id/recusar', async (req, res, next) => {
  try {
    const motivo = String(req.body?.motivo || '').trim().slice(0, 300);
    if (!motivo) return res.status(400).json({ erro: 'Escreva o motivo da recusa.' });
    const { rows } = await db.query(
      `UPDATE faturas SET estado='aberta', recusa_motivo=$2 WHERE id=$1 AND estado='analise' RETURNING id`,
      [Number(req.params.id) || 0, motivo]);
    if (!rows[0]) return res.status(409).json({ erro: 'Esta fatura não está esperando conferência.' });
    await db.query('INSERT INTO recusas (fatura_id, motivo, por) VALUES ($1,$2,$3)', [rows[0].id, motivo, req.usuario.nome]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

/* Anota que o lembrete foi mandado (a tela abre o WhatsApp com a mensagem pronta) */
r.post('/faturas/:id/lembrete', async (req, res, next) => {
  try {
    const { rows } = await db.query(`SELECT id FROM faturas WHERE id=$1 AND estado='aberta'`, [Number(req.params.id) || 0]);
    if (!rows[0]) return res.status(409).json({ erro: 'Esta fatura não está em aberto.' });
    await db.query('INSERT INTO lembretes (fatura_id, por) VALUES ($1,$2)', [rows[0].id, req.usuario.nome]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

r.put('/regras', async (req, res, next) => {
  try {
    const b = req.body || {};
    const int = (v, min, max) => { const n = Math.round(Number(v)); return n >= min && n <= max ? n : null; };
    const v = {
      dia: int(b.dia_vencimento, 1, 28), fat: int(b.dias_fatura, 1, 60), avi: int(b.dias_aviso, 1, 60),
      dep: int(b.lembrete_depois, 0, 30), cada: int(b.lembrete_cada, 1, 30), max: int(b.lembrete_max, 0, 20),
    };
    const valor = Number(b.valor_padrao);
    if (Object.values(v).some((x) => x === null) || !(valor > 0)) return res.status(400).json({ erro: 'Confira os números das regras.' });
    await db.query(
      `UPDATE regras SET dia_vencimento=$1, dias_fatura=$2, dias_aviso=$3, lembrete_depois=$4, lembrete_cada=$5,
         lembrete_max=$6, valor_padrao=$7, pix_tipo=$8, pix_chave=$9, pix_nome=$10, texto_lembrete=$11 WHERE id=1`,
      [v.dia, v.fat, v.avi, v.dep, v.cada, v.max, valor, String(b.pix_tipo || 'Telefone').slice(0, 40),
        String(b.pix_chave || '').slice(0, 120), String(b.pix_nome || '').slice(0, 120), String(b.texto_lembrete || '').slice(0, 2000)]);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

module.exports = { router: r, COOKIE };
