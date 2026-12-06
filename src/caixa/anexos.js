// Comprovantes (fase 4): foto ou PDF da nota, do recibo, do comprovante do depósito.
//   • Ficam no movimento (lançamento manual) ou no repasse (os dois lados mostram o mesmo).
//   • Podem vir junto do lançamento (mesma transação) ou depois, pelo detalhe do movimento.
//   • Anexar não muda saldo: vale até em mês travado (o comprovante costuma chegar depois).
//   • Nada é apagado: tirar um comprovante só marca "removido", com motivo e auditoria.
//   • Caixa com "Pedir comprovante" (exige_comprovante): saída manual e repasse que sai dele
//     só entram com pelo menos um comprovante.
const db = require('../db');
const { falhar, texto } = require('../util');
const { auditar } = require('./auditoria');

const TIPOS = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' };
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB cada (a foto já chega diminuída pelo navegador)
const MAX_POR_MOV = 5;

/** "data:image/jpeg;base64,..." → { tipo, dados (Buffer), nome } (recusa o que não for foto ou PDF) */
function ler(a) {
  const m = /^data:([a-z]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(String(a?.dados || ''));
  if (!m) falhar(400, 'Comprovante inválido: envie uma foto ou um PDF.');
  const tipo = m[1].toLowerCase();
  if (!TIPOS[tipo]) falhar(400, 'O comprovante precisa ser uma foto (JPG, PNG) ou um PDF.');
  const dados = Buffer.from(m[2], 'base64');
  if (!dados.length) falhar(400, 'O comprovante está vazio.');
  if (dados.length > MAX_BYTES) falhar(413, 'Comprovante muito grande (máximo 5 MB).');
  /* Confere o começo do arquivo: não aceita outro arquivo com nome de foto */
  const assinatura = { 'image/jpeg': [0xff, 0xd8], 'image/png': [0x89, 0x50], 'image/webp': [0x52, 0x49], 'application/pdf': [0x25, 0x50] }[tipo];
  if (dados[0] !== assinatura[0] || dados[1] !== assinatura[1]) falhar(400, 'O arquivo não parece ser o que diz (foto ou PDF).');
  return { tipo, dados, nome: texto(a.nome, 80) || `comprovante.${TIPOS[tipo]}` };
}

/** Lê a lista que veio da tela (no máximo 5). Lista vazia = sem comprovante. */
function lerLista(lista) {
  if (lista == null) return [];
  if (!Array.isArray(lista)) falhar(400, 'Comprovantes inválidos.');
  if (lista.length > MAX_POR_MOV) falhar(400, `No máximo ${MAX_POR_MOV} comprovantes por lançamento.`);
  return lista.map(ler);
}

/** Grava os comprovantes (já lidos com lerLista) dentro da transação de quem chamou. */
async function gravar(c, lidos, { movimento = null, repasse = null }, por) {
  const ids = [];
  for (const a of lidos) {
    const { rows: [x] } = await c.query(
      'INSERT INTO caixa_anexos (movimento, repasse, tipo, nome, tamanho, dados, por) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id',
      [movimento, repasse, a.tipo, a.nome, a.dados.length, a.dados, por || null]);
    ids.push(Number(x.id));
    await auditar(c, { por, acao: 'anexar', alvo: repasse ? 'repasse' : 'movimento', alvoId: repasse || movimento, depois: { anexo: Number(x.id), nome: a.nome, tipo: a.tipo, tamanho: a.dados.length } });
  }
  return ids;
}

/** Comprovantes de um movimento (os do repasse dele também), sem o arquivo */
async function doMovimento(m, c = db, { comRemovidos = true } = {}) {
  const { rows } = await c.query(
    `SELECT id, tipo, nome, tamanho, por, em, status, removido FROM caixa_anexos
     WHERE (movimento = $1 OR ($2::int IS NOT NULL AND repasse = $2)) ${comRemovidos ? '' : "AND status = 'ativo'"} ORDER BY id`,
    [m.id, m.repasse ?? null]);
  return rows.map((x) => ({ id: Number(x.id), tipo: x.tipo, nome: x.nome, tamanho: x.tamanho, por: x.por, em: new Date(x.em).getTime(), status: x.status, removido: x.removido }));
}

/* Movimento + caixa, para conferir quem pode ver ou mexer */
async function movimentoEConta(c, id) {
  const n = Number(id);
  if (!Number.isSafeInteger(n)) falhar(404, 'Movimento não encontrado.');
  const mov = require('./movimentos');
  const { rows: [linha] } = await c.query('SELECT id, caixa, sessao, data::text AS data, origem, status, repasse FROM caixa_movimentos WHERE id = $1', [n]);
  if (!linha) falhar(404, 'Movimento não encontrado.');
  const { rows: [conta] } = await c.query('SELECT * FROM caixa_contas WHERE id = $1', [linha.caixa]);
  return { mov, m: { ...linha, id: Number(linha.id) }, conta };
}

/**
 * Anexa comprovantes a um movimento que já existe (pelo detalhe).
 * Administrador: qualquer um. Atendente: só o que ele ainda pode mexer (do dia ou da sessão aberta).
 */
async function anexar(id, corpo, usuario) {
  const por = usuario?.nome || 'Equipe';
  const lidos = lerLista(corpo?.anexos);
  if (!lidos.length) falhar(400, 'Escolha a foto ou o PDF do comprovante.');
  return db.tx(async (c) => {
    const { mov, m, conta } = await movimentoEConta(c, id);
    await mov.podeMexer(c, usuario, conta, m);
    if (m.status === 'cancelado') falhar(409, 'Esse lançamento foi cancelado.');
    const ja = (await doMovimento(m, c, { comRemovidos: false })).length;
    if (ja + lidos.length > MAX_POR_MOV) falhar(400, `No máximo ${MAX_POR_MOV} comprovantes por lançamento.`);
    const alvo = m.repasse ? { repasse: m.repasse } : { movimento: m.id };
    await gravar(c, lidos, alvo, por);
    return { anexos: await doMovimento(m, c) };
  });
}

/** Tira um comprovante (só o administrador, com motivo). Ele continua guardado, marcado como removido. */
async function remover(id, corpo, usuario) {
  const por = usuario?.nome || 'Equipe';
  if (!require('../permissoes').pode(usuario, 'financeiro.gerenciar')) falhar(403, 'Só o administrador pode remover um comprovante.'); // Etapa 4
  const motivo = texto(corpo?.motivo, 200);
  if (!motivo) falhar(400, 'Informe o motivo.');
  return db.tx(async (c) => {
    const { rows: [a] } = await c.query('SELECT id, movimento, repasse, status, nome FROM caixa_anexos WHERE id = $1 FOR UPDATE', [Number(id) || 0]);
    if (!a) falhar(404, 'Comprovante não encontrado.');
    if (a.status === 'removido') falhar(409, 'Este comprovante já foi removido.');
    await c.query("UPDATE caixa_anexos SET status = 'removido', removido = $2 WHERE id = $1", [a.id, { em: Date.now(), por, motivo }]);
    await auditar(c, { por, acao: 'tirar_anexo', alvo: a.repasse ? 'repasse' : 'movimento', alvoId: a.repasse || a.movimento, antes: { anexo: Number(a.id), nome: a.nome }, motivo });
    return { ok: true };
  });
}

/** O arquivo do comprovante (para abrir na tela). Confere se a pessoa vê o caixa. */
async function arquivo(id, usuario) {
  const { rows: [a] } = await db.query('SELECT id, movimento, repasse, tipo, nome, dados FROM caixa_anexos WHERE id = $1', [Number(id) || 0]);
  if (!a) falhar(404, 'Comprovante não encontrado.');
  const mov = require('./movimentos');
  const { rows: caixas } = await db.query(
    `SELECT k.* FROM caixa_contas k WHERE k.id IN (SELECT caixa FROM caixa_movimentos WHERE id = $1 OR ($2::int IS NOT NULL AND repasse = $2))`,
    [a.movimento, a.repasse]);
  /* Repasse: basta ver um dos dois caixas */
  if (!caixas.some((k) => { try { mov.podeVer(usuario, k); return true; } catch { return false; } })) falhar(403, 'Seu acesso não permite ver este comprovante.');
  return a;
}

module.exports = { TIPOS, MAX_BYTES, MAX_POR_MOV, lerLista, gravar, doMovimento, anexar, remover, arquivo };
