/* O que a tela do controle (Miguel e Lucas) usa. Tudo exige login. */
const crypto = require('crypto');
const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('./banco');
const regras = require('./regras');
const gastos = require('./gastos');
const ligacao = require('./ligacao');
const { mostrarArquivo } = require('./arquivos');
const { novaChave, TIPOS: TIPOS_COMP, confere, LIMITE: LIMITE_COMP } = require('./restaurante-api');

const r = express.Router();
const SEGREDO = () => process.env.JWT_SECRET;
const COOKIE = 'controle_sessao';
const OPCOES = { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', maxAge: 12 * 3600e3 };

/* Corpo até 100 kb; só o que leva arquivo ("Marcar como paga" e os gastos, com anexo) aceita mais, e só depois do login (lá embaixo) */
const COM_ARQUIVO = /^\/(faturas\/\d+\/pagar|gastos|gastos\/\d+\/pagamentos|pagamentos\/\d+(\/pagar)?)\/?$/;
const jsonPadrao = express.json({ limit: '100kb' }), jsonComprovante = express.json({ limit: '12mb' });
r.use((req, res, next) => (['POST', 'PUT'].includes(req.method) && COM_ARQUIVO.test(req.path) ? next() : jsonPadrao(req, res, next)));
/* Só aceita gravação em JSON vinda da própria tela (protege contra formulário de outro site) */
r.use((req, res, next) => {
  if (req.method !== 'GET' && !req.is('application/json')) return res.status(403).json({ erro: 'Requisição recusada.' });
  next();
});

/* Login: as tentativas são contadas na memória ANTES de conferir a senha (17/12, varredura).
   Antes, várias tentativas mandadas ao mesmo tempo eram todas conferidas e passavam da trava de 5 erros.
   Limites: 5 tentativas erradas por nome e 20 por endereço a cada 15 minutos (mais a trava guardada no banco). */
const JANELA_LOGIN = 15 * 60 * 1000;
const tentativas = new Map(); // "n:<nome>" ou "ip:<ip>" → { n, ate }
function contar(chave, max) {
  const agora = Date.now();
  let t = tentativas.get(chave);
  if (!t || t.ate < agora) { t = { n: 0, ate: agora + JANELA_LOGIN }; tentativas.set(chave, t); }
  t.n++;
  if (tentativas.size > 5000) for (const [k, v] of tentativas) if (v.ate < agora) tentativas.delete(k);
  return t.n <= max;
}
const HASH_FALSO = bcrypt.hashSync('nao-existe-' + Math.random(), 10); // nome que não existe gasta o mesmo tempo
/** "Versão" da senha dentro da sessão: trocar a senha derruba as sessões antigas */
const versaoSenha = (hash) => crypto.createHash('sha256').update(String(hash)).digest('hex').slice(0, 16);
const entrarComo = (res, u) => res.cookie(COOKIE, jwt.sign({ id: u.id, nome: u.nome, v: versaoSenha(u.senha_hash) }, SEGREDO(), { expiresIn: '12h' }), OPCOES);

r.post('/entrar', async (req, res, next) => {
  try {
    const nome = String(req.body?.nome || '').trim().slice(0, 60), senha = String(req.body?.senha || '').slice(0, 200);
    const chaveNome = 'n:' + nome.toLowerCase();
    const porIp = contar('ip:' + req.ip, 20), porNome = contar(chaveNome, 5);
    if (!porIp || !porNome) return res.status(429).json({ erro: 'Muitas tentativas erradas. Espere 15 minutos.' });
    const { rows } = await db.query('SELECT * FROM usuarios WHERE lower(nome) = lower($1)', [nome]);
    const u = rows[0];
    if (u?.travado_ate && new Date(u.travado_ate) > new Date())
      return res.status(429).json({ erro: 'Muitas tentativas erradas. Espere 15 minutos.' });
    const certa = await bcrypt.compare(senha, u ? u.senha_hash : HASH_FALSO);
    if (!u || !certa) {
      if (u) await db.query(`UPDATE usuarios SET erros = CASE WHEN erros + 1 >= 5 THEN 0 ELSE erros + 1 END,
        travado_ate = CASE WHEN erros + 1 >= 5 THEN now() + interval '15 minutes' ELSE travado_ate END WHERE id = $1`, [u.id]);
      return res.status(401).json({ erro: 'Nome ou senha errados.' });
    }
    tentativas.delete(chaveNome);
    await db.query('UPDATE usuarios SET erros = 0, travado_ate = NULL WHERE id = $1', [u.id]);
    entrarComo(res, u);
    res.json({ nome: u.nome });
  } catch (e) { next(e); }
});
r.post('/sair', (req, res) => { res.clearCookie(COOKIE, OPCOES); res.json({ ok: true }); });

/* Daqui para baixo, só logado */
r.use(async (req, res, next) => {
  let s;
  try { s = jwt.verify(req.cookies?.[COOKIE] || '', SEGREDO(), { algorithms: ['HS256'] }); }
  catch { return res.status(401).json({ erro: 'Entre de novo.' }); }
  try {
    /* A pessoa ainda existe e a senha é a mesma do login (trocou a senha = as outras sessões saem) */
    const { rows } = await db.query('SELECT id, nome, senha_hash FROM usuarios WHERE id = $1', [s.id]);
    if (!rows[0] || s.v !== versaoSenha(rows[0].senha_hash)) return res.status(401).json({ erro: 'Entre de novo.' });
    req.usuario = { id: rows[0].id, nome: rows[0].nome };
    next();
  } catch (e) { next(e); }
});

r.get('/eu', (req, res) => res.json({ nome: req.usuario.nome }));

r.post('/minha-senha', async (req, res, next) => {
  try {
    const { atual, nova } = req.body || {};
    if (!nova || String(nova).length < 6) return res.status(400).json({ erro: 'A senha nova precisa de 6 caracteres ou mais.' });
    const { rows } = await db.query('SELECT senha_hash FROM usuarios WHERE id = $1', [req.usuario.id]);
    if (!rows[0] || !(await bcrypt.compare(String(atual || ''), rows[0].senha_hash)))
      return res.status(400).json({ erro: 'A senha atual está errada.' });
    const hash = await bcrypt.hash(String(nova).slice(0, 200), 10);
    await db.query('UPDATE usuarios SET senha_hash = $2 WHERE id = $1', [req.usuario.id, hash]);
    entrarComo(res, { ...req.usuario, senha_hash: hash }); // esta tela continua entrada; as outras sessões saem
    res.json({ ok: true });
  } catch (e) { next(e); }
});

/** Tudo que a tela precisa de uma vez (são poucos restaurantes; o comprovante em si não vem aqui) */
r.get('/tudo', async (req, res, next) => {
  try {
    await regras.gerarFaturas();
    const rg = await regras.lerRegras();
    const [sistemas, rests, fats, recs, lembs] = await Promise.all([
      regras.lerSistemas(),
      db.query('SELECT id, sistema_id, externo_id, suspenso_em, suspenso_por, suspenso_motivo, nome, cidade, responsavel, whatsapp, valor, promo_valor, promo_meses, dia_vencimento, inicio, ativo, chave_fim, cancelado_em, cancelado_por, cancelado_motivo, cobrar_desde FROM restaurantes ORDER BY nome'),
      db.query(`SELECT id, restaurante_id, referencia, vencimento, valor, estado, data_pagamento, observacao, enviado_em,
                  confirmado_em, confirmado_por, recusa_motivo, comprovante_nome, comprovante_tipo, pago_por_nos, origem, criado_em, criado_por, nota,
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
    const dinheiro = await gastos.ler(h, faturas, rg.gasto_repartir);
    res.json({
      hoje: h, eu: req.usuario.nome, regras: rg, dinheiro,
      sistemas: sistemas.map((s) => ({ ...s, ligado: ligacao.ligado(s.codigo) })),
      restaurantes: rests.rows.map((x) => ({ ...x, faturas: faturas.filter((f) => f.restaurante_id === x.id) })),
    });
  } catch (e) { next(e); }
});

/* Mês "AAAA-MM" de um ano possível (2020 a 2099) */
const MES = /^20[2-9]\d-(0[1-9]|1[0-2])$/;
const { dataValida } = regras;
const vencValido = (d) => dataValida(d) && MES.test(d.slice(0, 7)); // o vencimento pode ser no futuro, mas não em 2206
/* Valores acima disso são erro de digitação (e não cabem no banco) */
const VALOR_MAX = 100000, valorOk = (v) => v >= 0.01 && v <= VALOR_MAX;

function dadosRestaurante(b) {
  const nome = String(b.nome || '').trim();
  const valor = Number(b.valor);
  const inicio = String(b.inicio || '');
  if (!nome) return { erro: 'Falta o nome do cliente.', campo: 'nome' };
  if (!valorOk(valor)) return { erro: 'Valor da mensalidade inválido.' };
  if (!MES.test(inicio)) return { erro: 'Mês da primeira mensalidade inválido.' };
  /* Promoção: valor vazio ou 0 = sem promoção */
  const promoValor = b.promo_valor == null || b.promo_valor === '' ? null : Number(b.promo_valor);
  const promoMeses = Math.round(Number(b.promo_meses) || 0);
  const temPromo = promoValor > 0 && promoMeses > 0;
  if (promoValor != null && promoValor !== 0 && !(promoValor > 0 && promoValor <= VALOR_MAX)) return { erro: 'Valor da promoção inválido.' };
  if (temPromo && promoMeses > 36) return { erro: 'A promoção pode ter no máximo 36 meses.' };
  /* Dia do vencimento do restaurante: vazio = o das regras */
  const dia = b.dia_vencimento == null || b.dia_vencimento === '' ? null : Number(b.dia_vencimento);
  if (dia !== null && !(Number.isInteger(dia) && dia >= 1 && dia <= 28)) return { erro: 'Dia do vencimento inválido (de 1 a 28).' };
  return {
    nome, valor, inicio, dia_vencimento: dia, promo_valor: temPromo ? promoValor : null, promo_meses: temPromo ? promoMeses : 0,
    cidade: String(b.cidade || '').trim(), responsavel: String(b.responsavel || '').trim(),
    whatsapp: String(b.whatsapp || '').trim(), ativo: b.ativo !== false,
  };
}

const acharSistema = async (id) => (await regras.lerSistemas()).find((x) => x.id === Number(id));
/** O que o outro sistema precisa para criar o cliente lá (contrato em docs/ligacao-sistemas.md) */
const paraCriarLa = (id, d, n) => ({
  referencia: String(id), nome: d.nome, cidade: d.cidade, endereco: String(n.endereco || '').trim(), cor: String(n.cor || '').trim(),
  admin_nome: d.responsavel, admin_email: String(n.admin_email || '').trim(),
});
/** Erro da ligação vira a mensagem dela; qualquer outro segue para o tratamento geral */
const erroDaLigacao = (res, next) => (e) => (e instanceof ligacao.ErroLigacao ? res.status(e.status).json({ erro: e.message, campo: e.campo }) : next(e));

/* Cadastrar cliente. sistema_id vazio = Fomito (como antes). Quando o sistema é ligado ao Controle:
   - no_sistema { endereco, cor, admin_email }: já cria lá. Se ele RECUSAR, nada é cadastrado aqui; se NÃO RESPONDER, o cliente fica
     cadastrado e dá para criar depois na ficha dele (repetir não duplica: a referência é a mesma).
   - externo_id: o cliente já existe lá, só liga os dois. */
r.post('/restaurantes', async (req, res, next) => {
  const b = req.body || {}, d = dadosRestaurante(b);
  if (d.erro) return res.status(400).json(d);
  let c;
  try {
    const sis = await acharSistema(b.sistema_id ?? 1);
    if (!sis) return res.status(400).json({ erro: 'Escolha o sistema que o cliente vai usar.' });
    const la = b.no_sistema && typeof b.no_sistema === 'object' ? b.no_sistema : null, ext = b.externo_id ? String(b.externo_id).slice(0, 40) : null;
    if ((la || ext) && !ligacao.ligado(sis.codigo)) return res.status(409).json({ erro: `O ${sis.nome} ainda não está ligado ao Controle.` });
    const k = sis.codigo === 'fomito' ? novaChave(sis.codigo) : null; // nos outros, a chave nasce quando pedirem na ficha
    c = await db.pool.connect();
    await c.query('BEGIN');
    const { rows } = await c.query(
      `INSERT INTO restaurantes (nome, cidade, responsavel, whatsapp, valor, inicio, ativo, chave_hash, chave_fim, promo_valor, promo_meses, dia_vencimento, sistema_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [d.nome, d.cidade, d.responsavel, d.whatsapp, d.valor, d.inicio, d.ativo, k?.hash ?? null, k?.fim ?? null, d.promo_valor, d.promo_meses, d.dia_vencimento, sis.id]);
    const id = rows[0].id, resp = { id, chave: k?.chave };
    if (la || ext) {
      try {
        const x = la ? await ligacao.criar(sis, paraCriarLa(id, d, la)) : await ligarExistente(sis, ext, id);
        await c.query('UPDATE restaurantes SET externo_id = $2 WHERE id = $1', [id, x.cliente.id]);
        resp.primeiro_acesso = x.primeiro_acesso;
      } catch (e) {
        if (!(e instanceof ligacao.ErroLigacao) || e.certeza) throw e;
        resp.aviso = `${d.nome} foi cadastrado aqui, mas ${e.message.charAt(0).toLowerCase()}${e.message.slice(1)} Depois, abra a ficha dele e conclua a ligação.`;
      }
    }
    await c.query('COMMIT');
    res.json(resp);
  } catch (e) {
    await c?.query('ROLLBACK').catch(() => {});
    if (e.code === '23505') return res.status(409).json({ erro: 'Este cliente já está ligado a outro cadastro do Controle.' });
    erroDaLigacao(res, next)(e);
  } finally { c?.release(); }
});

/* Liga um cliente que já existe no outro sistema. Se ele já aponta para outro cadastro nosso que existe, recusa */
async function ligarExistente(sis, ext, id) {
  const la = (await ligacao.listar(sis)).find((x) => x.id === ext);
  if (!la) throw new ligacao.ErroLigacao(404, `Este cliente não existe no ${sis.nome}.`, { certeza: true });
  if (la.referencia && la.referencia !== String(id)) {
    const { rows } = await db.query('SELECT nome FROM restaurantes WHERE id::text = $1 AND externo_id = $2', [la.referencia, ext]);
    if (rows[0]) throw new ligacao.ErroLigacao(409, `Ele já está ligado ao cadastro ${rows[0].nome}.`, { certeza: true });
  }
  return { ...(await ligacao.ligarReferencia(sis, ext, String(id))), primeiro_acesso: null };
}

/* Os clientes que existem no outro sistema, com os números (títulos, pessoas...). Pedido à parte: se ele estiver fora, o resto da tela abre */
r.get('/sistemas/:id/clientes', async (req, res, next) => {
  try {
    const sis = await acharSistema(req.params.id);
    if (!sis) return res.status(404).json({ erro: 'Sistema não encontrado.' });
    res.json({ clientes: await ligacao.listar(sis) });
  } catch (e) { erroDaLigacao(res, next)(e); }
});

/* Ações no outro sistema, pela ficha do cliente */
const noSistema = (fn) => async (req, res, next) => {
  try {
    const { rows } = await db.query('SELECT * FROM restaurantes WHERE id = $1', [Number(req.params.id) || 0]);
    if (!rows[0]) return res.status(404).json({ erro: 'Cliente não encontrado.' });
    await fn(req, res, rows[0], await acharSistema(rows[0].sistema_id));
  } catch (e) {
    if (e.code === '23505') return res.status(409).json({ erro: 'Este cliente já está ligado a outro cadastro do Controle.' });
    erroDaLigacao(res, next)(e);
  }
};
const precisaLigado = (res, cli, sis) => { if (cli.externo_id) return true; res.status(409).json({ erro: `Este cliente ainda não está no ${sis.nome}.` }); return false; };
r.post('/restaurantes/:id/no-sistema/criar', noSistema(async (req, res, cli, sis) => {
  if (cli.externo_id) return res.status(409).json({ erro: `Este cliente já está no ${sis.nome}.` });
  const x = await ligacao.criar(sis, paraCriarLa(cli.id, cli, req.body || {}));
  await db.query('UPDATE restaurantes SET externo_id = $2 WHERE id = $1', [cli.id, x.cliente.id]);
  res.json({ primeiro_acesso: x.primeiro_acesso });
}));
r.post('/restaurantes/:id/no-sistema/ligar', noSistema(async (req, res, cli, sis) => {
  if (cli.externo_id) return res.status(409).json({ erro: `Este cliente já está no ${sis.nome}.` });
  const x = await ligarExistente(sis, String(req.body?.externo_id || ''), cli.id);
  await db.query('UPDATE restaurantes SET externo_id = $2 WHERE id = $1', [cli.id, x.cliente.id]);
  res.json({ ok: true });
}));
r.post('/restaurantes/:id/no-sistema/suspender', noSistema(async (req, res, cli, sis) => {
  const motivo = String(req.body?.motivo || '').trim().slice(0, 300);
  if (!motivo) return res.status(400).json({ erro: 'Escreva o motivo.' });
  if (!precisaLigado(res, cli, sis)) return;
  await ligacao.suspender(sis, cli.externo_id);
  await db.query('UPDATE restaurantes SET suspenso_em = now(), suspenso_por = $2, suspenso_motivo = $3 WHERE id = $1', [cli.id, req.usuario.nome, motivo]);
  res.json({ ok: true });
}));
r.post('/restaurantes/:id/no-sistema/reativar', noSistema(async (req, res, cli, sis) => {
  if (!precisaLigado(res, cli, sis)) return;
  await ligacao.reativar(sis, cli.externo_id);
  await db.query('UPDATE restaurantes SET suspenso_em = NULL, suspenso_por = NULL, suspenso_motivo = NULL WHERE id = $1', [cli.id]);
  res.json({ ok: true });
}));
/* A senha nova só passa por aqui: não é guardada nem anotada em lugar nenhum */
r.post('/restaurantes/:id/no-sistema/nova-senha', noSistema(async (req, res, cli, sis) => {
  if (!precisaLigado(res, cli, sis)) return;
  res.json({ primeiro_acesso: await ligacao.novaSenha(sis, cli.externo_id) });
}));

/* ---------- Sistemas da empresa ---------- */
function dadosSistema(b) {
  const t = (v, max) => String(v ?? '').trim().slice(0, max);
  const d = { nome: t(b.nome, 40), um: t(b.cliente_um, 30).toLowerCase(), varios: t(b.cliente_varios, 30).toLowerCase(), texto: t(b.texto_lembrete, 2000), valor: b.valor_padrao == null || b.valor_padrao === '' ? null : Number(b.valor_padrao) };
  if (!d.nome) return { erro: 'Escreva o nome do sistema.' };
  if (!d.um || !d.varios) return { erro: 'Diga como vocês chamam o cliente deste sistema, no singular e no plural.' };
  if (d.valor !== null && !(d.valor > 0 && d.valor <= VALOR_MAX)) return { erro: 'Confira a mensalidade sugerida.' };
  return d;
}
const semAcento = (v) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
r.post('/sistemas', async (req, res, next) => {
  try {
    const d = dadosSistema(req.body || {});
    if (d.erro) return res.status(400).json(d);
    const codigo = semAcento(d.nome);
    if (!codigo) return res.status(400).json({ erro: 'O nome precisa ter letras ou números.' });
    /* começo do número da fatura: 3 letras do nome, sem repetir o de outro sistema */
    const usados = new Set((await regras.lerSistemas()).map((x) => x.prefixo)), base = codigo.toUpperCase().slice(0, 3).padEnd(3, 'X');
    let prefixo = base; for (let i = 2; usados.has(prefixo); i++) prefixo = base + i;
    const { rows } = await db.query(
      `INSERT INTO sistemas (codigo, nome, cliente_um, cliente_varios, prefixo, valor_padrao, texto_lembrete, criado_por) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (codigo) DO NOTHING RETURNING id`, [codigo, d.nome, d.um, d.varios, prefixo, d.valor, d.texto, req.usuario.nome]);
    if (!rows[0]) return res.status(409).json({ erro: 'Já existe um sistema com esse nome.' });
    res.json({ id: rows[0].id });
  } catch (e) { next(e); }
});
r.put('/sistemas/:id', async (req, res, next) => {
  try {
    const d = dadosSistema(req.body || {});
    if (d.erro) return res.status(400).json(d);
    const { rowCount } = await db.query('UPDATE sistemas SET nome=$2, cliente_um=$3, cliente_varios=$4, valor_padrao=$5, texto_lembrete=$6 WHERE id=$1',
      [Number(req.params.id) || 0, d.nome, d.um, d.varios, d.valor, d.texto]);
    if (!rowCount) return res.status(404).json({ erro: 'Sistema não encontrado.' });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

r.put('/restaurantes/:id', async (req, res, next) => {
  try {
    const d = dadosRestaurante(req.body || {});
    if (d.erro) return res.status(400).json(d);
    /* Valor e promoção novos valem para as faturas em aberto e as próximas; pagas e em análise ficam como estão.
       Dia do vencimento novo (17/12) vale só para as faturas que ainda vão nascer: as que já existem continuam com a data delas. */
    const id = Number(req.params.id) || 0;
    const { rowCount } = await db.query(
      `UPDATE restaurantes SET nome=$2, cidade=$3, responsavel=$4, whatsapp=$5, valor=$6, inicio=$7, promo_valor=$8, promo_meses=$9, dia_vencimento=$10 WHERE id=$1`,
      [id, d.nome, d.cidade, d.responsavel, d.whatsapp, d.valor, d.inicio, d.promo_valor, d.promo_meses, d.dia_vencimento]);
    if (!rowCount) return res.status(404).json({ erro: 'Cliente não encontrado.' });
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
    if (!rows[0]) { await c.query('ROLLBACK'); return res.status(409).json({ erro: 'Este cliente já está cancelado.' }); }
    const h = regras.hoje();
    const { rowCount } = await c.query(
      `UPDATE faturas SET estado='cancelada', cancelada_em=now(), cancelada_por=$2, cancelada_motivo=$3, cancelada_junto=true
        WHERE restaurante_id=$1 AND estado='aberta' AND (vencimento >= $4 OR $5)`,
      [id, req.usuario.nome, 'Cliente cancelado: ' + motivo, h, b.cancelar_vencidas === true]);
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
    if (!rows[0]) { await c.query('ROLLBACK'); return res.status(409).json({ erro: 'Este cliente já está ativo.' }); }
    await c.query(
      `UPDATE faturas SET estado='aberta', cancelada_em=NULL, cancelada_por=NULL, cancelada_motivo=NULL, cancelada_junto=false
        WHERE restaurante_id=$1 AND estado='cancelada' AND cancelada_junto AND referencia >= $2`, [id, desde]);
    await c.query('COMMIT');
    await regras.revalorizarAbertas(id); // a mensalidade pode ter mudado enquanto ele estava cancelado
    await regras.gerarFaturas(id);
    res.json({ ok: true });
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); next(e); } finally { c.release(); }
});

/* Chave nova: a antiga para de funcionar na hora */
r.post('/restaurantes/:id/chave', async (req, res, next) => {
  try {
    const { rows: sx } = await db.query('SELECT s.codigo FROM restaurantes r JOIN sistemas s ON s.id = r.sistema_id WHERE r.id = $1', [Number(req.params.id) || 0]);
    const k = novaChave(sx[0]?.codigo);
    const { rowCount } = await db.query('UPDATE restaurantes SET chave_hash=$2, chave_fim=$3 WHERE id=$1',
      [Number(req.params.id) || 0, k.hash, k.fim]);
    if (!rowCount) return res.status(404).json({ erro: 'Cliente não encontrado.' });
    res.json({ chave: k.chave });
  } catch (e) { next(e); }
});

/* ---------- Fatura lançada à mão (17/12) ----------
   Uma fatura por mês por restaurante: se o mês já tem fatura (lançada à mão ou automática), recusa.
   Como a automática usa a mesma regra, ela nunca cria outra do mês que vocês já lançaram. */
const NOMES_MES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const nomeMes = (ref) => NOMES_MES[+ref.slice(5, 7) - 1] + '/' + ref.slice(0, 4);
const SIT_TXT = { aberta: 'em aberto', analise: 'em análise', paga: 'paga' };

r.post('/restaurantes/:id/faturas', async (req, res, next) => {
  try {
    const id = Number(req.params.id) || 0, b = req.body || {};
    const ref = String(b.referencia || ''), valor = Number(b.valor);
    if (!MES.test(ref)) return res.status(400).json({ erro: 'Escolha o mês da fatura.' });
    if (!valorOk(valor)) return res.status(400).json({ erro: 'Valor da fatura inválido.' });
    if (b.vencimento && !vencValido(b.vencimento)) return res.status(400).json({ erro: 'Data de vencimento inválida.' });
    const rg = await regras.lerRegras();
    let venc = dataValida(b.vencimento) ? b.vencimento : null; // sem data: o dia do restaurante (abaixo)
    const nota = b.nota ? String(b.nota).trim().slice(0, 300) || null : null;
    const { rows: rs } = await db.query('SELECT id, dia_vencimento FROM restaurantes WHERE id = $1', [id]);
    if (!rs[0]) return res.status(404).json({ erro: 'Cliente não encontrado.' });
    if (!dataValida(b.vencimento)) venc = regras.vencimentoDe(ref, regras.diaDo(rs[0], rg));
    await regras.gerarFaturas(id); // as automáticas que já deviam existir entram antes da conferência
    const { rows: ex } = await db.query('SELECT id, estado FROM faturas WHERE restaurante_id = $1 AND referencia = $2', [id, ref]);
    if (ex[0] && ex[0].estado !== 'cancelada')
      return res.status(409).json({ erro: `Já existe a fatura de ${nomeMes(ref)} (${SIT_TXT[ex[0].estado]}). Abra ela para editar.`, fatura_id: ex[0].id });
    let fid;
    if (ex[0]) { /* o mês tinha uma fatura cancelada: ela volta, lançada à mão */
      await db.query(`UPDATE faturas SET estado='aberta', valor=$2, vencimento=$3, nota=$4, origem='manual', criado_em=now(), criado_por=$5,
        cancelada_em=NULL, cancelada_por=NULL, cancelada_motivo=NULL, cancelada_junto=false, recusa_motivo=NULL, comprovante=NULL, comprovante_nome=NULL,
        comprovante_tipo=NULL, enviado_em=NULL, data_pagamento=NULL, observacao=NULL, pago_por_nos=false, confirmado_em=NULL, confirmado_por=NULL
        WHERE id=$1 AND estado='cancelada'`, [ex[0].id, valor, venc, nota, req.usuario.nome]);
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
    if (!valorOk(valor)) return res.status(400).json({ erro: 'Valor da fatura inválido.' });
    if (!vencValido(b.vencimento)) return res.status(400).json({ erro: 'Data de vencimento inválida.' });
    const { rows } = await db.query(
      `UPDATE faturas SET valor=$2, vencimento=$3, nota=$4, origem='manual' WHERE id=$1 AND estado='aberta' RETURNING id`,
      [Number(req.params.id) || 0, valor, b.vencimento, b.nota ? String(b.nota).trim().slice(0, 300) || null : null]);
    if (!rows[0]) return res.status(409).json({ erro: 'Só dá para editar fatura em aberto.' });
    res.json({ ok: true });
  } catch (e) { next(e); }
});

/* Cancelar uma fatura em aberto: some para o restaurante e a automática não cria outra do mesmo mês.
   Fatura PAGA (17/12, ex.: pagamento de teste) também pode, mas pede a senha de quem está entrado e sai do total recebido. */
r.post('/faturas/:id/cancelar', async (req, res, next) => {
  try {
    const motivo = String(req.body?.motivo || '').trim().slice(0, 300);
    if (!motivo) return res.status(400).json({ erro: 'Escreva o motivo do cancelamento.' });
    const id = Number(req.params.id) || 0;
    const { rows: ex } = await db.query('SELECT estado FROM faturas WHERE id = $1', [id]);
    const paga = ex[0]?.estado === 'paga';
    if (paga) {
      const { rows: us } = await db.query('SELECT senha_hash FROM usuarios WHERE id = $1', [req.usuario.id]);
      if (!req.body?.senha || !us[0] || !(await bcrypt.compare(String(req.body.senha).slice(0, 200), us[0].senha_hash)))
        return res.status(400).json({ erro: 'Para cancelar uma fatura paga, digite a sua senha (a de entrar no Controle).', pede_senha: true });
    }
    const { rows } = await db.query(
      `UPDATE faturas SET estado='cancelada', cancelada_em=now(), cancelada_por=$2, cancelada_motivo=$3 WHERE id=$1 AND estado=$4 RETURNING id`,
      [id, req.usuario.nome, paga ? motivo + ' (estava paga)' : motivo, paga ? 'paga' : 'aberta']);
    if (!rows[0]) return res.status(409).json({ erro: 'Só dá para cancelar fatura em aberto, vencida ou paga. Em análise: confirme ou recuse antes.' });
    if (paga) console.log(`Fatura paga ${id} cancelada por ${req.usuario.nome}: ${motivo}`);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

r.get('/faturas/:id/comprovante', async (req, res, next) => {
  try {
    const { rows } = await db.query('SELECT comprovante, comprovante_tipo FROM faturas WHERE id = $1', [Number(req.params.id) || 0]);
    if (!rows[0]?.comprovante) return res.sendStatus(404);
    mostrarArquivo(res, rows[0].comprovante, rows[0].comprovante_tipo);
  } catch (e) { next(e); }
});

/* data_pagamento é opcional: o dia em que o dinheiro caiu, se o que o cliente informou estiver errado (é ele que decide o mês do ganho) */
r.post('/faturas/:id/confirmar', async (req, res, next) => {
  try {
    const caiu = req.body?.data_pagamento ?? null;
    if (caiu !== null && !dataValida(caiu)) return res.status(400).json({ erro: 'Confira o dia em que o dinheiro caiu.' });
    if (caiu > regras.hoje()) return res.status(400).json({ erro: 'O dia em que o dinheiro caiu não pode ser no futuro.' });
    const { rows } = await db.query(
      `UPDATE faturas SET estado='paga', pago_por_nos=false, data_pagamento=COALESCE($3::date, data_pagamento), confirmado_em=now(), confirmado_por=$2
       WHERE id=$1 AND estado='analise' RETURNING id`, [Number(req.params.id) || 0, req.usuario.nome, caiu]);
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

/* Marcar como paga por nós (17/12): o restaurante pagou e não mandou o comprovante. Vocês conferem no banco e
   anexam o comprovante (obrigatório). Só para fatura em aberto ou vencida; em análise usa Confirmar. */
r.post('/faturas/:id/pagar', jsonComprovante, async (req, res, next) => {
  try {
    const { nome, tipo, arquivo_base64, data_pagamento, observacao } = req.body || {};
    if (!TIPOS_COMP.includes(tipo)) return res.status(400).json({ erro: 'Anexe o comprovante: uma foto (JPG, PNG) ou um PDF.' });
    if (!arquivo_base64 || typeof arquivo_base64 !== 'string') return res.status(400).json({ erro: 'Anexe o comprovante do pagamento.' });
    const arquivo = Buffer.from(arquivo_base64.replace(/^data:[^,]*,/, ''), 'base64');
    if (!arquivo.length) return res.status(400).json({ erro: 'O comprovante veio vazio.' });
    if (arquivo.length > LIMITE_COMP) return res.status(413).json({ erro: 'O comprovante passa de 8 MB.' });
    if (!confere(arquivo, tipo)) return res.status(400).json({ erro: 'O arquivo não parece ser uma foto ou um PDF.' });
    if (!dataValida(data_pagamento)) return res.status(400).json({ erro: 'Informe a data em que o pagamento caiu.' });
    if (data_pagamento > regras.hoje()) return res.status(400).json({ erro: 'A data do pagamento não pode ser no futuro.' });
    const { rows } = await db.query(
      `UPDATE faturas SET estado='paga', pago_por_nos=true, comprovante=$2, comprovante_nome=$3, comprovante_tipo=$4, data_pagamento=$5,
         nota=COALESCE($6, nota), confirmado_em=now(), confirmado_por=$7, recusa_motivo=NULL
       WHERE id=$1 AND estado='aberta' RETURNING id`,
      [Number(req.params.id) || 0, arquivo, String(nome || 'comprovante').slice(0, 120), tipo, data_pagamento,
        observacao ? String(observacao).trim().slice(0, 300) || null : null, req.usuario.nome]);
    if (!rows[0]) return res.status(409).json({ erro: 'Só dá para marcar como paga uma fatura em aberto ou vencida. Se o cliente já mandou o comprovante, use Confirmar.' });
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
    /* Mensalidade sugerida e texto do lembrete agora ficam em cada sistema; se não vierem, estes (da versão anterior) ficam como estão */
    const atual = await regras.lerRegras();
    const valor = b.valor_padrao == null ? atual.valor_padrao : Number(b.valor_padrao);
    if (Object.values(v).some((x) => x === null) || !(valor > 0 && valor <= VALOR_MAX)) return res.status(400).json({ erro: 'Confira os números das regras.' });
    /* Trocar o Pix (para onde os restaurantes mandam o dinheiro) pede a senha de quem está entrado (17/12, varredura) */
    const pix = { tipo: String(b.pix_tipo || 'Telefone').slice(0, 40), chave: String(b.pix_chave || '').slice(0, 120), nome: String(b.pix_nome || '').slice(0, 120) };
    if (pix.tipo !== atual.pix_tipo || pix.chave !== atual.pix_chave || pix.nome !== atual.pix_nome) {
      const { rows: us } = await db.query('SELECT senha_hash FROM usuarios WHERE id = $1', [req.usuario.id]);
      if (!b.senha || !us[0] || !(await bcrypt.compare(String(b.senha).slice(0, 200), us[0].senha_hash)))
        return res.status(400).json({ erro: 'Para trocar o Pix, digite a sua senha (a de entrar no Controle).', pede_senha: true });
    }
    await db.query(
      `UPDATE regras SET dia_vencimento=$1, dias_fatura=$2, dias_aviso=$3, lembrete_depois=$4, lembrete_cada=$5,
         lembrete_max=$6, valor_padrao=$7, pix_tipo=$8, pix_chave=$9, pix_nome=$10, texto_lembrete=$11 WHERE id=1`,
      [v.dia, v.fat, v.avi, v.dep, v.cada, v.max, valor, pix.tipo, pix.chave, pix.nome, b.texto_lembrete == null ? atual.texto_lembrete : String(b.texto_lembrete).slice(0, 2000)]);
    if (pix.tipo !== atual.pix_tipo || pix.chave !== atual.pix_chave || pix.nome !== atual.pix_nome)
      console.log(`Pix da mensalidade trocado por ${req.usuario.nome}: ${pix.tipo} ${pix.chave} (${pix.nome})`);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

/* Ganhos, gastos, investimentos e divisão da sobra (já com login) */
r.use(require('./gastos-api').router);

module.exports = { router: r, COOKIE };
