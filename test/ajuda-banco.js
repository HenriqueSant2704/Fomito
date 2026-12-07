// Banco para os testes automáticos do caixa.
// Usa DATABASE_URL_TESTE (um Postgres SÓ de teste: as tabelas do caixa são apagadas e recriadas).
// Sem a variável, os testes do banco são pulados.
//   Ex.: DATABASE_URL_TESTE=postgres://postgres:pg@localhost/fomito_teste npm test
const fs = require('fs');
const path = require('path');

const URL_TESTE = process.env.DATABASE_URL_TESTE;
/* Trava 1 (07/12): a conexão do sistema (src/db) é criada com o DATABASE_URL da hora em que é carregada.
   Se algum arquivo carregou o src (direta ou indiretamente) ANTES desta ajuda, a conexão já aponta para o banco
   de uso, e o zerar() apagaria esse banco. Por isso esta ajuda tem de ser o primeiro require do teste. */
if (URL_TESTE && require.cache[require.resolve('../src/db')]) {
  console.error('\n  Teste carregou o sistema (src/db) antes de test/ajuda-banco.js: a conexão apontaria para o banco de uso.\n  Ponha o require de ./ajuda-banco no topo do arquivo de teste, antes de qualquer require de ../src.\n');
  process.exit(1);
}
if (URL_TESTE) {
  /* Trava: os testes APAGAM tabelas. Só rodam num banco cujo nome termina em "_teste" (ou "_test")
     e que não seja o mesmo do DATABASE_URL (o banco de uso). Assim a URL de produção colada por engano não apaga nada. */
  let nome = '';
  try { nome = decodeURIComponent(new URL(URL_TESTE).pathname.replace(/^\//, '')); } catch { /* URL inválida: cai na trava */ }
  if (!/_teste?$/i.test(nome) || URL_TESTE.trim() === String(process.env.DATABASE_URL || '').trim()) {
    console.error(`\n  DATABASE_URL_TESTE recusado: o banco "${nome || '?'}" não parece ser só de teste.\n  Os testes apagam tabelas. Use um banco com nome terminado em "_teste" (ex.: fomito_teste) e diferente do DATABASE_URL.\n`);
    process.exit(1);
  }
  process.env.DATABASE_URL = URL_TESTE;
}
process.env.TZ ||= 'America/Sao_Paulo';
process.env.JWT_SECRET ||= 'segredo-so-dos-testes-123';

const TABELAS = ['formas_pagamento', 'caixa_anexos', 'caixa_meses', 'caixa_marcos', 'caixa_auditoria', 'caixa_movimentos', 'caixa_repasses', 'caixa_sessoes', 'caixa_categorias', 'caixa_contas'];

/**
 * Zera as tabelas do caixa novo e recria categorias e caixas.
 *   lojaNova: true → como uma loja nova: só o "Caixa 1" (recebe tudo) e o "Cofre".
 *   padrão       → os caixas como estavam no Teste antes dos caixas do restaurante: "Gaveta do balcão" (só dinheiro),
 *                  Cofre, "Conta Pix / Banco" (Pix) e "Maquininha (a receber)" (cartão). Os testes das fases 1 a 5 usam este.
 */
async function zerar({ lojaNova = false } = {}) {
  const db = require('../src/db');
  /* Trava 2 (07/12): confere no próprio banco, antes de apagar qualquer coisa, que é um banco só de teste */
  const { rows: [{ banco }] } = await db.query('SELECT current_database() AS banco');
  if (!/_teste?$/i.test(banco)) throw new Error(`zerar() recusado: o banco conectado é "${banco}", que não termina em _teste. Nada foi apagado.`);
  await db.query(`DROP TABLE IF EXISTS ${TABELAS.join(', ')} CASCADE`);
  /* Fase 2: os testes da loja (caixa do dia, pedidos, mesas) começam sem nada */
  await db.query("DO $$ BEGIN IF to_regclass('caixas') IS NOT NULL THEN TRUNCATE caixas, pedidos, comandas, convenio_pagamentos RESTART IDENTITY; END IF; END $$");
  await db.query(fs.readFileSync(path.join(__dirname, '..', 'src', 'schema.sql'), 'utf8'));
  await require('../src/caixa').preparar();
  if (!lojaNova) {
    await db.query("UPDATE caixa_contas SET nome = 'Gaveta do balcão', recebe = '{dinheiro}' WHERE papel = 'gaveta'");
    await db.query(`INSERT INTO caixa_contas (papel, nome, tipo, controla_sessao, atendente, recebe, ordem) VALUES
      ('banco', 'Conta Pix / Banco', 'conta_bancaria', false, false, '{pix}', 3), ('maquininha', 'Maquininha (a receber)', 'carteira_digital', false, false, '{cartao}', 4)`);
  }
  /* Etapa 5: as formas de pagamento saem dos caixas acima (a carga "formas_b1" lê o recebe de cada um), como na publicação */
  await require('../src/formas').preparar();
  return db;
}

/** Abre a gaveta (o caixa com papel "gaveta") com o contado em reais: o dia da loja abre junto */
async function abrirGaveta(s, contado, { motivo = '', por = 'Ana', troco = null } = {}) {
  const db = require('../src/db');
  const { rows: [g] } = await db.query("SELECT id FROM caixa_contas WHERE papel = 'gaveta'");
  const r = await s.abrirCaixas({ caixas: [{ id: g.id, contado, motivo, troco }] }, por);
  return { ...r, abertura: r.abertos[0].abertura };
}

/** Fecha a gaveta (contado em reais; os outros campos como na tela) */
async function fecharGaveta(s, corpo, por = 'Ana') {
  const db = require('../src/db');
  const { rows: [g] } = await db.query("SELECT id FROM caixa_contas WHERE papel = 'gaveta'");
  return s.fecharUmCaixa({ caixa: g.id, ...corpo }, por);
}

/** Os pagamentos do turno aberto, no formato do JSON: do caixa novo (turno marcado, fase C) ou do JSON (turno antigo) */
async function pagamentosAbertos(db = require('../src/db')) {
  const pagamentos = require('../src/caixa/pagamentos');
  const { rows: [t] } = await db.query('SELECT id, dados FROM caixas WHERE aberto');
  if (!t) return [];
  return pagamentos.turnoNovo(t) ? pagamentos.doTurno(db, t.id) : t.dados.movimentos;
}

const ADMIN = { nome: 'Dono', perfil: 'admin' };
const ATENDENTE = { nome: 'Ana', perfil: 'atendente' };

module.exports = { URL_TESTE, zerar, abrirGaveta, fecharGaveta, pagamentosAbertos, ADMIN, ATENDENTE, pular: !URL_TESTE && 'Defina DATABASE_URL_TESTE para rodar os testes do caixa' };
