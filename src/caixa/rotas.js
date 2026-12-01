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

r.get('/categorias', balcao, ok(() => categorias.listar()));
r.post('/categorias', admin, ok((req) => categorias.salvar(null, req.body || {}, nome(req))));
r.put('/categorias/:id', admin, ok((req) => categorias.salvar(req.params.id, req.body || {}, nome(req))));

r.get('/movimentos', balcao, ok((req) => mov.listar(req.query, req.usuario)));
r.get('/movimentos/usuarios', balcao, ok(() => mov.usuarios()));
r.get('/movimentos/:id', balcao, ok((req) => mov.detalhe(req.params.id, req.usuario)));
r.post('/movimentos', balcao, ok((req) => mov.lancarManual(req.body || {}, req.usuario)));
r.put('/movimentos/:id', balcao, ok((req) => mov.editar(req.params.id, req.body || {}, req.usuario)));
r.post('/movimentos/:id/cancelar', balcao, ok((req) => mov.cancelar(req.params.id, req.body || {}, req.usuario)));

/* Repasse entre caixas (fase 2): o administrador entre quaisquer caixas; o atendente só gaveta ↔ cofre */
r.post('/repasses', balcao, ok((req) => require('./repasses').repassarTela(req.body || {}, req.usuario)));

/* Conferência: o saldo guardado de cada caixa bate com a soma dos movimentos? (lista vazia = tudo certo) */
r.get('/conferir', admin, ok(async () => ({ diferencas: await mov.conferir() })));

module.exports = r;
