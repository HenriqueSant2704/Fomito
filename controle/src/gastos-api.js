/* Gravações da tela Ganhos e gastos. Entra no fim da equipe-api, então tudo aqui já passou pelo login. */
const express = require('express');
const db = require('./banco');
const regras = require('./regras');
const { lerAnexo, mostrarArquivo } = require('./arquivos');
const { SOCIOS, EQUIPE, CATEGORIAS, REPETE, lancarCertos } = require('./gastos');

const r = express.Router();
r.use(express.json({ limit: '12mb' })); // quem leva anexo chega aqui sem ter sido lido (ver COM_ARQUIVO na equipe-api)
const VALOR_MAX = 100000, DATA_MIN = '2020-01-01';
const rota = (fn) => (req, res, next) => fn(req, res).catch(next);
const recusa = (res, erro, status = 400) => res.status(status).json({ erro });
const texto = (v, max) => String(v ?? '').trim().slice(0, max);
/** Data de verdade "AAAA-MM-DD", de 2020 em diante */
function dataOk(d) {
  if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d) || d < DATA_MIN) return false;
  const t = new Date(d + 'T12:00:00Z');
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === d;
}
const quemOk = (q) => q === EQUIPE || SOCIOS.includes(q);
const valorOk = (v, min) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= VALOR_MAX;

/** Sistema do gasto ou do ganho: vazio = da neorq (geral). Devolve o número, null ou { erro } */
async function lerSistema(v) {
  if (v == null || v === '') return null;
  const { rows } = await db.query('SELECT id FROM sistemas WHERE id = $1', [Number.isInteger(Number(v)) ? Number(v) : 0]);
  return rows[0] ? rows[0].id : { erro: 'Escolha o sistema.' };
}

/** O que dá para mudar depois de cadastrado (nos dois tipos) */
function dadosComuns(b, tipo) {
  const d = { nome: texto(b.nome, 80), categoria: CATEGORIAS.includes(b.categoria) ? b.categoria : 'Outros', pago_por: b.pago_por, nota: texto(b.nota, 300) || null, valor: null, estimativa: null, estimativa_por: 'mes' };
  if (!d.nome) return { erro: 'Escreva o nome do gasto.' };
  if (!quemOk(d.pago_por)) return { erro: 'Escolha quem paga.' };
  if (tipo === 'certo') {
    if (!valorOk(b.valor, 0.01)) return { erro: 'Confira o valor do gasto.' };
    d.valor = b.valor;
  } else if (b.estimativa != null) {
    if (!valorOk(b.estimativa, 0.01)) return { erro: 'Confira quanto costuma dar (ou deixe vazio).' };
    d.estimativa = b.estimativa;
    d.estimativa_por = b.estimativa_por === 'dia' ? 'dia' : 'mes';
  }
  return d;
}
/** Grava ou tira o arquivo de uma cobrança: "anexo" (a nota ou o print) ou "comprovante" (do pagamento). undefined = não mexe; null = tira */
async function gravarArquivo(pagId, qual, a) {
  if (a === undefined) return;
  await db.query(`UPDATE gasto_pagamentos SET ${qual}=$2, ${qual}_nome=$3, ${qual}_tipo=$4 WHERE id=$1`, [pagId, a?.dados ?? null, a?.nome ?? null, a?.tipo ?? null]);
}
/** O arquivo do pedido: undefined (não veio), null (tirar), { dados... } ou { erro } */
const arquivoDe = (a) => (a == null ? a : lerAnexo(a));

async function acharGasto(id) {
  const { rows } = await db.query('SELECT * FROM gastos WHERE id = $1 AND excluido_em IS NULL', [Number(id) || 0]);
  return rows[0];
}

async function acharCobranca(id) {
  const { rows } = await db.query('SELECT id, data, pago_em FROM gasto_pagamentos WHERE id = $1 AND removido_em IS NULL', [Number(id) || 0]);
  return rows[0];
}

r.post('/gastos', rota(async (req, res) => {
  const b = req.body || {}, h = regras.hoje();
  if (!['certo', 'varia'].includes(b.tipo)) return recusa(res, 'Escolha o tipo do gasto.');
  const d = dadosComuns(b, b.tipo);
  if (d.erro) return recusa(res, d.erro);
  if (b.tipo === 'certo' && !Object.hasOwn(REPETE, b.repete || '')) return recusa(res, 'Escolha de quanto em quanto tempo ele se repete.');
  if (!dataOk(b.inicio)) return recusa(res, 'Confira a data.');
  if (b.tipo === 'varia' && b.inicio > h) return recusa(res, 'A data de quando começou não pode ser no futuro.');
  if (+b.inicio.slice(0, 4) > +h.slice(0, 4) + 2) return recusa(res, 'Confira o ano da data.');
  const anexo = arquivoDe(b.anexo); // vai para a primeira cobrança
  if (anexo?.erro) return recusa(res, anexo.erro);
  if (anexo && (b.tipo !== 'certo' || b.inicio > h)) return recusa(res, 'O anexo é de uma cobrança que já veio. Cadastre o gasto e anexe quando ela entrar.');
  const sis = await lerSistema(b.sistema_id);
  if (sis?.erro) return recusa(res, sis.erro);
  const { rows } = await db.query(
    `INSERT INTO gastos (nome, categoria, tipo, repete, valor, estimativa, estimativa_por, pago_por, inicio, nota, criado_por, sistema_id, investimento)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
    [d.nome, d.categoria, b.tipo, b.tipo === 'certo' ? b.repete : null, d.valor, d.estimativa, d.estimativa_por, d.pago_por, b.inicio, d.nota, req.usuario.nome, sis, b.investimento === true]);
  if (anexo) {
    await lancarCertos(h);
    const { rows: ps } = await db.query('SELECT id FROM gasto_pagamentos WHERE gasto_id=$1 AND parcela=$2', [rows[0].id, b.inicio]);
    await gravarArquivo(ps[0].id, 'anexo', anexo);
  }
  res.json({ id: rows[0].id });
}));

/* Editar: valor novo e "quem paga" valem para os próximos pagamentos; os que já foram lançados ficam como estão (corrige um por um) */
r.put('/gastos/:id', rota(async (req, res) => {
  const g = await acharGasto(req.params.id);
  if (!g) return recusa(res, 'Gasto não encontrado.', 404);
  const d = dadosComuns(req.body || {}, g.tipo);
  if (d.erro) return recusa(res, d.erro);
  await lancarCertos(regras.hoje()); // o que já venceu entra com o valor de antes
  /* sistema e "é investimento" valem para o gasto inteiro (meses anteriores também); se não vierem, ficam como estão */
  const b = req.body, sis = 'sistema_id' in b ? await lerSistema(b.sistema_id) : g.sistema_id;
  if (sis?.erro) return recusa(res, sis.erro);
  await db.query('UPDATE gastos SET nome=$2, categoria=$3, valor=$4, estimativa=$5, estimativa_por=$6, pago_por=$7, nota=$8, sistema_id=$9, investimento=$10 WHERE id=$1',
    [g.id, d.nome, d.categoria, d.valor, d.estimativa, d.estimativa_por, d.pago_por, d.nota, sis, typeof b.investimento === 'boolean' ? b.investimento : g.investimento]);
  res.json({ ok: true });
}));

/* Encerrar: vocês pararam de usar. Não lança mais nada; o que já foi pago continua nas contas */
r.post('/gastos/:id/encerrar', rota(async (req, res) => {
  const h = regras.hoje();
  await lancarCertos(h);
  const { rowCount } = await db.query('UPDATE gastos SET encerrado_em=$2, encerrado_por=$3 WHERE id=$1 AND encerrado_em IS NULL AND excluido_em IS NULL',
    [Number(req.params.id) || 0, h, req.usuario.nome]);
  if (!rowCount) return recusa(res, 'Este gasto já está encerrado.', 409);
  res.json({ ok: true });
}));
r.post('/gastos/:id/reabrir', rota(async (req, res) => {
  const { rowCount } = await db.query('UPDATE gastos SET encerrado_em=NULL, encerrado_por=NULL, gerar_desde=$2 WHERE id=$1 AND encerrado_em IS NOT NULL AND excluido_em IS NULL',
    [Number(req.params.id) || 0, regras.hoje()]);
  if (!rowCount) return recusa(res, 'Este gasto já está em uso.', 409);
  res.json({ ok: true });
}));
/* Excluir: cadastrado por engano. Sai de todas as contas, com os pagamentos (fica guardado no banco, só não aparece) */
r.post('/gastos/:id/excluir', rota(async (req, res) => {
  const { rowCount } = await db.query('UPDATE gastos SET excluido_em=now(), excluido_por=$2 WHERE id=$1 AND excluido_em IS NULL', [Number(req.params.id) || 0, req.usuario.nome]);
  if (!rowCount) return recusa(res, 'Gasto não encontrado.', 404);
  res.json({ ok: true });
}));

/** Cobrança: valor (0 vale, para "este mês não cobraram nada"), data que não seja no futuro, quem paga. Entra "a pagar"; o pagamento se marca em /pagar */
function dadosPagamento(b) {
  if (!valorOk(b.valor, 0)) return { erro: 'Confira o valor.' };
  if (!dataOk(b.data)) return { erro: 'Confira a data.' };
  if (b.data > regras.hoje()) return { erro: 'A data não pode ser no futuro.' };
  if (!quemOk(b.pago_por)) return { erro: 'Escolha quem paga.' };
  return { valor: b.valor, data: b.data, pago_por: b.pago_por, nota: texto(b.nota, 300) || null };
}
r.post('/gastos/:id/pagamentos', rota(async (req, res) => {
  const g = await acharGasto(req.params.id);
  if (!g) return recusa(res, 'Gasto não encontrado.', 404);
  if (g.tipo !== 'varia') return recusa(res, 'Este gasto se lança sozinho. Para corrigir um valor, corrija a cobrança dele.', 409);
  const d = dadosPagamento(req.body || {}), anexo = arquivoDe(req.body?.anexo);
  if (d.erro || anexo?.erro) return recusa(res, d.erro || anexo.erro);
  const { rows } = await db.query('INSERT INTO gasto_pagamentos (gasto_id, data, valor, pago_por, nota, criado_por) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
    [g.id, d.data, d.valor, d.pago_por, d.nota, req.usuario.nome]);
  await gravarArquivo(rows[0].id, 'anexo', anexo);
  res.json({ id: rows[0].id });
}));
r.put('/pagamentos/:id', rota(async (req, res) => {
  const d = dadosPagamento(req.body || {}), anexo = arquivoDe(req.body?.anexo);
  if (d.erro || anexo?.erro) return recusa(res, d.erro || anexo.erro);
  const p = await acharCobranca(req.params.id);
  if (!p) return recusa(res, 'Cobrança não encontrada.', 404);
  if (p.pago_em && p.pago_em < d.data) return recusa(res, 'A data da cobrança não pode ser depois do dia em que foi paga.');
  await db.query('UPDATE gasto_pagamentos SET data=$2, valor=$3, pago_por=$4, nota=$5 WHERE id=$1', [p.id, d.data, d.valor, d.pago_por, d.nota]);
  await gravarArquivo(Number(req.params.id), 'anexo', anexo);
  res.json({ ok: true });
}));
/* Marcar como paga (ou corrigir o que foi marcado): dia, valor que saiu de verdade (em dólar, só se sabe na fatura do cartão), quem pagou e o comprovante, se quiser */
r.post('/pagamentos/:id/pagar', rota(async (req, res) => {
  const b = req.body || {}, comprovante = arquivoDe(b.comprovante);
  const p = await acharCobranca(req.params.id);
  if (!p) return recusa(res, 'Cobrança não encontrada.', 404);
  if (!valorOk(b.valor, 0.01)) return recusa(res, 'Confira o valor pago.');
  if (!dataOk(b.pago_em)) return recusa(res, 'Confira o dia do pagamento.');
  if (b.pago_em > regras.hoje()) return recusa(res, 'O dia do pagamento não pode ser no futuro.');
  if (b.pago_em < p.data) return recusa(res, 'O dia do pagamento não pode ser antes da cobrança.');
  if (!quemOk(b.pago_por)) return recusa(res, 'Escolha quem pagou.');
  if (comprovante?.erro) return recusa(res, comprovante.erro.replace('O anexo', 'O comprovante'));
  await db.query('UPDATE gasto_pagamentos SET pago_em=$2, valor=$3, pago_por=$4, pago_marcado_por=$5 WHERE id=$1', [p.id, b.pago_em, b.valor, b.pago_por, req.usuario.nome]);
  await gravarArquivo(p.id, 'comprovante', comprovante);
  res.json({ ok: true });
}));
/* Marcou sem querer: volta para "a pagar" e o comprovante sai junto */
r.post('/pagamentos/:id/desfazer-pago', rota(async (req, res) => {
  const { rowCount } = await db.query(`UPDATE gasto_pagamentos SET pago_em=NULL, pago_marcado_por=NULL, comprovante=NULL, comprovante_nome=NULL, comprovante_tipo=NULL
    WHERE id=$1 AND pago_em IS NOT NULL AND removido_em IS NULL`, [Number(req.params.id) || 0]);
  if (!rowCount) return recusa(res, 'Esta cobrança já está a pagar.', 409);
  res.json({ ok: true });
}));
for (const qual of ['anexo', 'comprovante']) r.get(`/pagamentos/:id/${qual}`, rota(async (req, res) => {
  const { rows } = await db.query(`SELECT ${qual} AS dados, ${qual}_tipo AS tipo FROM gasto_pagamentos WHERE id=$1 AND removido_em IS NULL`, [Number(req.params.id) || 0]);
  if (!rows[0]?.dados) return res.sendStatus(404);
  mostrarArquivo(res, rows[0].dados, rows[0].tipo);
}));
r.post('/pagamentos/:id/excluir', rota(async (req, res) => {
  const { rowCount } = await db.query('UPDATE gasto_pagamentos SET removido_em=now(), removido_por=$2 WHERE id=$1 AND removido_em IS NULL', [Number(req.params.id) || 0, req.usuario.nome]);
  if (!rowCount) return recusa(res, 'Cobrança não encontrada.', 404);
  res.json({ ok: true });
}));

/* Ganhos avulsos: o que entra fora da mensalidade (implantação, treinamento...). Já contam no mês da data em que o dinheiro caiu */
async function dadosGanho(b) {
  const d = { descricao: texto(b.descricao, 120), valor: b.valor, data: b.data, nota: texto(b.nota, 300) || null, restaurante_id: null };
  if (!d.descricao) return { erro: 'Escreva de onde veio o ganho.' };
  if (!valorOk(d.valor, 0.01)) return { erro: 'Confira o valor.' };
  if (!dataOk(d.data)) return { erro: 'Confira a data.' };
  if (d.data > regras.hoje()) return { erro: 'A data não pode ser no futuro: anote quando o dinheiro cair.' };
  d.sistema_id = await lerSistema(b.sistema_id);
  if (d.sistema_id?.erro) return d.sistema_id;
  if (b.restaurante_id) { /* veio de um cliente: o sistema é o dele */
    const { rows } = await db.query('SELECT id, sistema_id FROM restaurantes WHERE id = $1', [Number(b.restaurante_id) || 0]);
    if (!rows[0]) return { erro: 'Cliente não encontrado.' };
    d.restaurante_id = rows[0].id; d.sistema_id = rows[0].sistema_id;
  }
  return d;
}
r.post('/ganhos', rota(async (req, res) => {
  const d = await dadosGanho(req.body || {});
  if (d.erro) return recusa(res, d.erro);
  const { rows } = await db.query('INSERT INTO ganhos (data, descricao, valor, sistema_id, restaurante_id, nota, criado_por) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
    [d.data, d.descricao, d.valor, d.sistema_id, d.restaurante_id, d.nota, req.usuario.nome]);
  res.json({ id: rows[0].id });
}));
r.put('/ganhos/:id', rota(async (req, res) => {
  const d = await dadosGanho(req.body || {});
  if (d.erro) return recusa(res, d.erro);
  const { rowCount } = await db.query('UPDATE ganhos SET data=$2, descricao=$3, valor=$4, sistema_id=$5, restaurante_id=$6, nota=$7 WHERE id=$1 AND removido_em IS NULL',
    [Number(req.params.id) || 0, d.data, d.descricao, d.valor, d.sistema_id, d.restaurante_id, d.nota]);
  if (!rowCount) return recusa(res, 'Ganho não encontrado.', 404);
  res.json({ ok: true });
}));
r.post('/ganhos/:id/excluir', rota(async (req, res) => {
  const { rowCount } = await db.query('UPDATE ganhos SET removido_em=now(), removido_por=$2 WHERE id=$1 AND removido_em IS NULL', [Number(req.params.id) || 0, req.usuario.nome]);
  if (!rowCount) return recusa(res, 'Ganho não encontrado.', 404);
  res.json({ ok: true });
}));

/* Divisão da sobra: vale do mês escolhido em diante; os meses anteriores ficam como eram.
   "repartir" (gasto anual aos pedaços ou inteiro) é só o jeito de mostrar e vale para todos os meses. */
r.put('/divisao', rota(async (req, res) => {
  const b = req.body || {}, mudaParte = b.miguel != null;
  if (mudaParte && (!valorOk(b.miguel, 0) || b.miguel > 100)) return recusa(res, 'A parte de cada um vai de 0 a 100%.');
  if (mudaParte && (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(b.desde || '') || b.desde > regras.proximoMes(regras.hoje().slice(0, 7)))) return recusa(res, 'Escolha a partir de que mês vale.');
  if (typeof b.repartir !== 'boolean') return recusa(res, 'Escolha como o gasto anual entra nas contas.');
  const c = await db.pool.connect();
  try {
    await c.query('BEGIN');
    if (mudaParte) {
      await c.query('DELETE FROM divisoes WHERE desde >= $1', [b.desde]);
      await c.query('INSERT INTO divisoes (desde, miguel, por) VALUES ($1,$2,$3)', [b.desde, b.miguel, req.usuario.nome]);
    }
    await c.query('UPDATE regras SET gasto_repartir=$1 WHERE id=1', [b.repartir]);
    await c.query('COMMIT');
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { c.release(); }
  res.json({ ok: true });
}));

module.exports = { router: r };
