// Rotas do caixa novo: /api/financeiro/...
//   administrador → tudo (cadastro de caixas e categorias, qualquer extrato, cancelar depois do dia)
//   atendente     → pelas permissões do perfil dele (Etapa 4). Sem "Usar todos os caixas", só os caixas marcados
//                   para o atendente; sem "Revisar fechamento, travar mês, alterar dias anteriores", só o que é do dia.
//   Cada rota declara a guarda (src/auth.js) e o teste do mapa de rotas confere com a tabela fixa.
const express = require('express');
const { exigir, exigirPode, exigirTodas } = require('../auth');
const { tirarSaldos } = require('../permissoes');
const contas = require('./contas');
const categorias = require('./categorias');
const mov = require('./movimentos');

const r = express.Router();
/* Segurança antes da publicação (A2): ok → leitura; grava → avisa as telas que algo mudou (ver src/avisos.js) */
const avisos = require('../avisos');
const ok = (fn) => avisos.responder(fn);
const grava = (fn) => avisos.responder(fn, 'telas');
const admin = exigir('admin'); // só o que mexe em permissão ("o atendente também faz ajuste" muda o perfil Atendente)
/* Listas que várias telas do caixa usam (caixas, categorias, meses travados): basta ter uma delas */
const telasDoCaixa = exigirPode('tela.caixas', 'tela.movimentacoes', 'tela.fechamentos', 'tela.relatorios', 'tela.configuracoes', 'tela.frente');
const nome = (req) => req.usuario?.nome || 'Equipe';

/* Sem "Ver saldos": sem o saldo de cada caixa e sem o total (o saldo inicial do cadastro fica) */
r.get('/contas', telasDoCaixa, tirarSaldos('contas'), ok((req) => contas.listar(req.usuario)));
/* Revisão de segurança do lote 2: liberar um caixa para o atendente pede "Usar todos os caixas"; caixa que a pessoa não vê, recusa */
r.post('/contas', exigirPode('tela.configuracoes'), tirarSaldos('contas'), grava((req) => contas.salvar(null, req.body || {}, nome(req), req.usuario)));
r.put('/contas/:id', exigirPode('tela.configuracoes'), tirarSaldos('contas'), grava((req) => contas.salvar(req.params.id, req.body || {}, nome(req), req.usuario)));
/* Excluir: sem histórico apaga; com histórico desativa (caixas do restaurante, 01/12) */
r.post('/contas/:id/excluir', exigirPode('tela.configuracoes'), grava((req) => contas.excluir(req.params.id, nome(req), req.usuario)));

r.get('/categorias', telasDoCaixa, ok(() => categorias.listar()));
r.post('/categorias', exigirPode('tela.configuracoes'), grava((req) => categorias.salvar(null, req.body || {}, nome(req))));
r.put('/categorias/:id', exigirPode('tela.configuracoes'), grava((req) => categorias.salvar(req.params.id, req.body || {}, nome(req))));

r.get('/movimentos', exigirPode('tela.movimentacoes'), tirarSaldos('extrato'), ok((req) => mov.listar(req.query, req.usuario)));
r.get('/movimentos/usuarios', exigirPode('tela.movimentacoes'), ok(() => mov.usuarios()));

/* Fase 4: exportar o extrato (o mesmo filtro da tela) e os comprovantes */
const exportar = require('./exportar');
const anexos = require('./anexos');
r.get('/movimentos/exportar', exigirTodas('tela.movimentacoes', 'exportar'), async (req, res, next) => {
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
r.post('/movimentos/:id/anexos', exigirPode('tela.movimentacoes'), grava((req) => anexos.anexar(req.params.id, req.body || {}, req.usuario)));
r.get('/anexos/:id', exigirPode('tela.movimentacoes'), async (req, res, next) => {
  try {
    const a = await anexos.arquivo(req.params.id, req.usuario);
    res.set({ 'Cache-Control': 'private, max-age=86400', 'X-Content-Type-Options': 'nosniff', 'Content-Disposition': `inline; filename="${encodeURIComponent(a.nome)}"` });
    if (a.tipo !== 'application/pdf') res.set('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
    res.type(a.tipo).send(a.dados);
  } catch (err) { next(err); }
});
r.post('/anexos/:id/remover', exigirPode('financeiro.gerenciar'), grava((req) => anexos.remover(req.params.id, req.body || {}, req.usuario)));
r.get('/movimentos/:id', exigirPode('tela.movimentacoes'), tirarSaldos('extrato'), ok((req) => mov.detalhe(req.params.id, req.usuario)));
r.post('/movimentos', exigirPode('caixa.movimentar'), grava((req) => mov.lancarManual(req.body || {}, req.usuario)));
r.put('/movimentos/:id', exigirPode('caixa.movimentar'), grava((req) => mov.editar(req.params.id, req.body || {}, req.usuario)));
r.post('/movimentos/:id/cancelar', exigirPode('caixa.movimentar'), grava((req) => mov.cancelar(req.params.id, req.body || {}, req.usuario)));

/* Repasse entre caixas (fase 2): o administrador entre quaisquer caixas; o atendente só gaveta ↔ cofre */
r.post('/repasses', exigirPode('caixa.movimentar'), grava((req) => require('./repasses').repassarTela(req.body || {}, req.usuario)));

/* Fechamentos (fase 3): a gaveta e as bolsas de cada dia, revisão da diferença (só admin) e trava do mês */
const revisao = require('./revisao');
const travas = require('./travas');
r.get('/sessoes', exigirPode('tela.fechamentos', 'tela.caixas'), tirarSaldos('sessoes'), ok((req) => revisao.listar(req.query, req.usuario)));
r.get('/sessoes/:id', exigirPode('tela.fechamentos', 'tela.caixas'), tirarSaldos('sessao'), ok((req) => revisao.detalhe(req.params.id, req.usuario)));
/* Ajuste da diferença (01/12): administrador sempre; atendente se a loja ligar (ajustes.js confere) */
const ajustes = require('./ajustes');
r.post('/sessoes/:id/ajustar', exigirPode('tela.fechamentos'), grava((req) => ajustes.ajustar(req.params.id, req.body || {}, req.usuario)));
r.post('/sessoes/:id/ajustes/:mov/desfazer', exigirPode('tela.fechamentos'), grava((req) => ajustes.desfazer(req.params.id, req.params.mov, req.body || {}, req.usuario)));
r.put('/ajustes/quem', admin, grava((req) => ajustes.definirQuem(req.body || {}, req.usuario)));
/* Etapa 5 · lote 7: Configurações › Caixa › Formas de pagamento e (lote 3) como a taxa da forma entra no caixa.
   Lote 10b (revisão final; A CONFIRMAR COM O DONO): só o administrador, porque a forma decide em qual caixa o dinheiro
   entra e quanto sai de taxa. "Configurações" sozinha não mexe no dinheiro (o serviço confere de novo). */
r.get('/formas', admin, ok(() => require('../formas').paraConfig()));
r.post('/formas', admin, grava((req) => require('../formas').salvarForma(null, req.body || {}, req.usuario)));
r.put('/formas/:codigo', admin, grava((req) => require('../formas').salvarForma(req.params.codigo, req.body || {}, req.usuario)));
r.put('/taxa-modo', admin, grava((req) => require('./taxas').definirModo(req.body || {}, req.usuario)));
/* Etapa 5 · lote 4: "A receber" (o que as maquininhas, o Pix e os vales ainda vão depositar). Junção com a Etapa 4: telas
   Caixas ou Relatórios; só os caixas que a pessoa usa (sem "Usar todos os caixas": os do atendente); sem "Ver saldos",
   os valores saem (tirarSaldos('receber'): fica só que existe algo a receber, sem quanto). */
r.get('/receber', exigirPode('tela.caixas', 'tela.relatorios'), tirarSaldos('receber'), ok(async (req) => {
  const ids = mov.todosOsCaixas(req.usuario) ? null : (await require('../db').query('SELECT id FROM caixa_contas WHERE atendente')).rows.map((x) => x.id);
  return require('./receber').listar(undefined, { caixas: ids });
}));
r.post('/sessoes/:id/revisar', exigirPode('financeiro.gerenciar'), grava((req) => revisao.revisar(req.params.id, req.body || {}, req.usuario)));
r.get('/travas', telasDoCaixa, ok(() => travas.listar()));
r.get('/travas/:mes', exigirPode('financeiro.gerenciar'), ok((req) => travas.historicoMes(req.params.mes)));
r.post('/travas', exigirPode('financeiro.gerenciar'), grava((req) => travas.travar(req.body || {}, req.usuario)));
r.post('/travas/:mes/destravar', exigirPode('financeiro.gerenciar'), grava((req) => travas.destravar(req.params.mes, req.body || {}, req.usuario)));

/* Relatórios (fase 5): fluxo por categoria, fluxo diário, saldo numa data, sessões, formas e descontos.
   Etapa 4: "Relatórios" e "Ver saldos" (todos os relatórios mostram saldo, esperado ou o saldo inicial e final); exportar pede também "Exportar". */
const relatorios = require('./relatorios');
const relExportar = require('./relatorios-exportar');
r.get('/relatorios/:tipo/exportar', exigirTodas('tela.relatorios', 'caixa.saldos', 'exportar'), async (req, res, next) => {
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
r.get('/relatorios/:tipo', exigirTodas('tela.relatorios', 'caixa.saldos'), ok((req) => relatorios.gerar(req.params.tipo, req.query, req.usuario)));

/* Conferência: o saldo guardado de cada caixa bate com a soma dos movimentos? (lista vazia = tudo certo) */
r.get('/conferir', exigirTodas('financeiro.gerenciar', 'caixa.saldos'), ok(async () => ({ diferencas: await mov.conferir() })));

module.exports = r;
