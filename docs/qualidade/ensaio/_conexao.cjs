// Ensaio do "caixa zerado" · conexão e travas de segurança (compartilhado pelos scripts desta pasta).
// Nunca imprime a URL, o usuário ou a senha. Só aceita o Postgres LOCAL do container fomito-db18 (127.0.0.1:5443).
'use strict';

const BANCO_ENSAIO = 'fomito_ensaio';
const HOSTS_LOCAIS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const PORTA_LOCAL = '5443';

function falhar(msg) {
  console.error(`ABORTADO: ${msg}`);
  process.exit(2);
}

/** URL do banco pedido, montada a partir do DATABASE_URL do .env trocando SÓ o nome do banco. */
function urlPara(banco) {
  if (!process.env.DATABASE_URL) falhar('DATABASE_URL ausente (rode com node --env-file=<.env>).');
  let u;
  try { u = new URL(process.env.DATABASE_URL.trim()); } catch { falhar('DATABASE_URL inválida.'); }
  if (!HOSTS_LOCAIS.has(u.hostname)) falhar('o host do DATABASE_URL não é local (localhost/127.0.0.1). Nada foi feito.');
  if (u.port !== PORTA_LOCAL) falhar(`a porta do DATABASE_URL não é ${PORTA_LOCAL}. Nada foi feito.`);
  if (!/^[a-z0-9_]+$/.test(banco)) falhar('nome de banco inválido.');
  u.pathname = '/' + banco;
  return u.toString();
}

/** Credenciais para o docker exec (vão só no ambiente do processo filho, nunca na linha de comando). */
function credenciais() {
  const u = new URL(process.env.DATABASE_URL.trim());
  return { PGUSER: decodeURIComponent(u.username), PGPASSWORD: decodeURIComponent(u.password) };
}

/** Conferência antes de gravar: o banco conectado é o fomito_ensaio e o host/porta são os locais. */
async function conferirBancoDoEnsaio(client, urlUsada) {
  const u = new URL(urlUsada);
  if (!HOSTS_LOCAIS.has(u.hostname) || u.port !== PORTA_LOCAL) falhar('conexão fora de 127.0.0.1:5443.');
  const { rows } = await client.query('SELECT current_database() AS banco');
  if (rows[0].banco !== BANCO_ENSAIO) falhar(`o banco conectado não é ${BANCO_ENSAIO} (é outro). Nada foi gravado.`);
  return rows[0].banco;
}

module.exports = { BANCO_ENSAIO, urlPara, credenciais, conferirBancoDoEnsaio, falhar };
