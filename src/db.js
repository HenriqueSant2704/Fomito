const { Pool, types } = require('pg');

// Valores em reais (numeric) voltam como número.
types.setTypeParser(1700, (v) => parseFloat(v));

if (!process.env.DATABASE_URL) {
  console.error('\n  Falta a variável DATABASE_URL no arquivo .env (veja o README).\n');
  process.exit(1);
}

// O Neon manda "sslmode=require"; deixamos explícito como conexão segura (verify-full).
const connectionString = process.env.DATABASE_URL.trim().replace(/sslmode=(prefer|require|verify-ca)\b/, 'sslmode=verify-full');

/* Velocidade (07/12): 10 conexões (antes 5), porque o /estado do painel agora faz as consultas juntas */
const pool = new Pool({ connectionString, max: 10, idleTimeoutMillis: 30000 });
pool.on('error', (err) => console.error('Erro na conexão com o banco:', err.message));

/* Gravações (19/12): sobe a cada transação que gravou e a cada INSERT/UPDATE/DELETE fora de transação.
   O /estado guarda a resposta do banco para todas as telas e a joga fora quando este número muda (src/estado.js, lembrar):
   assim nada gravado fica de fora, venha de onde vier (tela, aviso automático, rotina do servidor). */
let gravacoes = 0;
const GRAVA = /^\s*(insert|update|delete|with|truncate|alter|create|drop)\b/i;

/** Roda várias consultas numa transação: ou grava tudo, ou nada. */
async function tx(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    gravacoes += 1;
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

async function query(text, params) {
  const grava = GRAVA.test(typeof text === 'string' ? text : text?.text || '');
  try {
    return await pool.query(text, params);
  } finally {
    if (grava) gravacoes += 1;
  }
}

module.exports = { pool, query, tx, gravacoes: () => gravacoes };
