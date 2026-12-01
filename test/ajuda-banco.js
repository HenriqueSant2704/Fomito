// Banco para os testes automáticos do caixa.
// Usa DATABASE_URL_TESTE (um Postgres SÓ de teste: as tabelas do caixa são apagadas e recriadas).
// Sem a variável, os testes do banco são pulados.
//   Ex.: DATABASE_URL_TESTE=postgres://postgres:pg@localhost/fomito_teste npm test
const fs = require('fs');
const path = require('path');

const URL_TESTE = process.env.DATABASE_URL_TESTE;
if (URL_TESTE) process.env.DATABASE_URL = URL_TESTE;
process.env.TZ ||= 'America/Sao_Paulo';
process.env.JWT_SECRET ||= 'segredo-so-dos-testes-123';

const TABELAS = ['caixa_anexos', 'caixa_meses', 'caixa_marcos', 'caixa_auditoria', 'caixa_movimentos', 'caixa_repasses', 'caixa_sessoes', 'caixa_categorias', 'caixa_contas'];

/** Zera as tabelas do caixa novo e recria caixas e categorias do sistema. */
async function zerar({ loja = false } = {}) {
  const db = require('../src/db');
  await db.query(`DROP TABLE IF EXISTS ${TABELAS.join(', ')} CASCADE`);
  /* Fase 2: os testes da loja (caixa do dia, pedidos, mesas) começam sem nada */
  await db.query("DO $$ BEGIN IF to_regclass('caixas') IS NOT NULL THEN TRUNCATE caixas, pedidos, comandas, convenio_pagamentos RESTART IDENTITY; END IF; END $$");
  await db.query(fs.readFileSync(path.join(__dirname, '..', 'src', 'schema.sql'), 'utf8'));
  await require('../src/caixa').preparar();
  return db;
}

const ADMIN = { nome: 'Dono', perfil: 'admin' };
const ATENDENTE = { nome: 'Ana', perfil: 'atendente' };

module.exports = { URL_TESTE, zerar, ADMIN, ATENDENTE, pular: !URL_TESTE && 'Defina DATABASE_URL_TESTE para rodar os testes do caixa' };
