// Rotas do caixa novo: /api/financeiro/...
//   administrador → tudo (cadastro de caixas e categorias, qualquer extrato, cancelar depois do dia)
//   atendente     → os caixas marcados para ele: ver, lançar e corrigir o que é do dia
const express = require('express');
const { exigir } = require('../auth');
const contas = require('./contas');
const categorias = require('./categorias');
const mov = require('./movimentos');

const r = express.Router();
const ok = (fn) => (req, res, next) => Promise.resolve(fn(req, res)).then((v) => { if (!res.headersSent) res.json(v ?? { ok: true }); }).catch(next);
const admin = exigir('admin');
const balcao = exigir('admin', 'atendente');
const nome = (req) => req.usuario?.nome || 'Equipe';

r.get('/contas', balcao, ok((req) => contas.listar(req.usuario)));
r.post('/contas', admin, ok((req) => contas.salvar(null, req.body || {}, nome(req))));
r.put('/contas/:id', admin, ok((req) => contas.salvar(req.params.id, req.body || {}, nome(req))));
/* Excluir: sem histórico apaga; com histórico desativa (caixas do restaurante, 01/12) */
r.post('/contas/:id/excluir', admin, ok((req) => contas.excluir(req.params.id, nome(req))));

r.get('/categorias', balcao, ok(() => categorias.listar()));
r.post('/categorias', admin, ok((req) => categorias.salvar(null, req.body || {}, nome(req))));
r.put('/categorias/:id', admin, ok((req) => categorias.salvar(req.params.id, req.body || {}, nome(req))));

r.get('/movimentos', balcao, ok((req) => mov.listar(req.query, req.usuario)));
r.get('/movimentos/usuarios', balcao, ok(() => mov.usuarios()));

/* Fase 4: exportar o extrato (o mesmo filtro da tela) e os comprovantes */
const exportar = require('./exportar');
const anexos = require('./anexos');
r.get('/movimentos/exportar', balcao, async (req, res, next) => {
  try {
    const formato = req.query.formato === 'pdf' ? 'pdf' : 'csv';
    const arq = await exportar[formato](req.query, req.usuario);
    res.set('Cache-Control', 'no-store');
    if (formato === 'csv') {
      res.set('Content-Disposition', `attachment; filename="${arq.nome}"`);
      return res.type('text/csv; charset=utf-8').send(arq.conteudo);
    }
    res.type('html').send(arq.conteudo);
  } catch (err) { next(err); }
});
r.post('/movimentos/:id/anexos', balcao, ok((req) => anexos.anexar(req.params.id, req.body || {}, req.usuario)));
r.get('/anexos/:id', balcao, async (req, res, next) => {
  try {
    const a = await anexos.arquivo(req.params.id, req.usuario);
    res.set({ 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `inline; filename="${encodeURIComponent(a.nome)}"` });
    if (a.tipo !== 'application/pdf') res.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
    res.type(a.tipo).send(a.dados);
  } catch (err) { next(err); }
});
r.post('/anexos/:id/remover', admin, ok((req) => anexos.remover(req.params.id, req.body || {}, req.usuario)));
r.get('/movimentos/:id', balcao, ok((req) => mov.detalhe(req.params.id, req.usuario)));
r.post('/movimentos', balcao, ok((req) => mov.lancarManual(req.body || {}, req.usuario)));
r.put('/movimentos/:id', balcao, ok((req) => mov.editar(req.params.id, req.body || {}, req.usuario)));
r.post('/movimentos/:id/cancelar', balcao, ok((req) => mov.cancelar(req.params.id, req.body || {}, req.usuario)));

/* Repasse entre caixas (fase 2): o administrador entre quaisquer caixas; o atendente só gaveta ↔ cofre */
r.post('/repasses', balcao, ok((req) => require('./repasses').repassarTela(req.body || {}, req.usuario)));

/* Fechamentos (fase 3): a gaveta e as bolsas de cada dia, revisão da diferença (só admin) e trava do mês */
const revisao = require('./revisao');
const travas = require('./travas');
r.get('/sessoes', balcao, ok((req) => revisao.listar(req.query, req.usuario)));
r.get('/sessoes/:id', balcao, ok((req) => revisao.detalhe(req.params.id, req.usuario)));
/* Ajuste da diferença (01/12): administrador sempre; atendente se a loja ligar (ajustes.js confere) */
const ajustes = require('./ajustes');
r.post('/sessoes/:id/ajustar', balcao, ok((req) => ajustes.ajustar(req.params.id, req.body || {}, req.usuario)));
r.post('/sessoes/:id/ajustes/:mov/desfazer', balcao, ok((req) => ajustes.desfazer(req.params.id, req.params.mov, req.body || {}, req.usuario)));
r.put('/ajustes/quem', admin, ok((req) => ajustes.definirQuem(req.body || {}, req.usuario)));
/* Etapa 5 · lote 3: como a taxa da forma entra no caixa ({ modo: 'lancar' | 'relatorio' }), só o administrador */
/* Etapa 5 · lote 7: Configurações › Caixa › Formas de pagamento (só o administrador; a Etapa 4 troca por tela.configuracoes) */
r.get('/formas', admin, ok(() => require('../formas').paraConfig()));
r.post('/formas', admin, ok((req) => require('../formas').salvarForma(null, req.body || {}, req.usuario)));
r.put('/formas/:codigo', admin, ok((req) => require('../formas').salvarForma(req.params.codigo, req.body || {}, req.usuario)));
r.put('/taxa-modo', admin, ok((req) => require('./taxas').definirModo(req.body || {}, req.usuario)));
/* Etapa 5 · lote 4: "A receber" (o que as maquininhas, o Pix e os vales ainda vão depositar). O atendente vê só os caixas dele */
r.get('/receber', balcao, ok(async (req) => {
  const ids = req.usuario.perfil === 'admin' ? null : (await require('../db').query('SELECT id FROM caixa_contas WHERE atendente')).rows.map((x) => x.id);
  return require('./receber').listar(undefined, { caixas: ids });
}));
r.post('/sessoes/:id/revisar', admin, ok((req) => revisao.revisar(req.params.id, req.body || {}, req.usuario)));
r.get('/travas', balcao, ok(() => travas.listar()));
r.get('/travas/:mes', admin, ok((req) => travas.historicoMes(req.params.mes)));
r.post('/travas', admin, ok((req) => travas.travar(req.body || {}, req.usuario)));
r.post('/travas/:mes/destravar', admin, ok((req) => travas.destravar(req.params.mes, req.body || {}, req.usuario)));

/* Relatórios (fase 5): fluxo por categoria, fluxo diário, saldo numa data, sessões, formas e descontos. Só o administrador. */
const relatorios = require('./relatorios');
const relExportar = require('./relatorios-exportar');
r.get('/relatorios/:tipo/exportar', admin, async (req, res, next) => {
  try {
    const formato = req.query.formato === 'pdf' ? 'pdf' : 'csv';
    const arq = await relExportar[formato](req.params.tipo, req.query, req.usuario);
    res.set('Cache-Control', 'no-store');
    if (formato === 'csv') {
      res.set('Content-Disposition', `attachment; filename="${arq.nome}"`);
      return res.type('text/csv; charset=utf-8').send(arq.conteudo);
    }
    res.type('html').send(arq.conteudo);
  } catch (err) { next(err); }
});
r.get('/relatorios/:tipo', admin, ok((req) => relatorios.gerar(req.params.tipo, req.query, req.usuario)));

/* Conferência: o saldo guardado de cada caixa bate com a soma dos movimentos? (lista vazia = tudo certo) */
r.get('/conferir', admin, ok(async () => ({ diferencas: await mov.conferir() })));

module.exports = r;
