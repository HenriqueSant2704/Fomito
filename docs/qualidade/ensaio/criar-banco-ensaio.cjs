// Ensaio do "caixa zerado" · cria o banco fomito_ensaio como CÓPIA do fomito local.
// Uso (na pasta do projeto):
//   node --env-file=C:/dev/Delivery/Fomito-sistema-real/.env docs/qualidade/ensaio/criar-banco-ensaio.cjs
// O que faz (tudo dentro do container fomito-db18, sem parar nem reiniciar nada):
//   1. confere que o DATABASE_URL é local (127.0.0.1:5443) e que o fomito_ensaio AINDA NÃO existe (se existir, para);
//   2. createdb fomito_ensaio (template0);
//   3. pg_dump do fomito (só leitura: não derruba conexões nem trava escrita) | psql no fomito_ensaio;
//   4. SÓ no fomito_ensaio: apaga a sessão do WhatsApp (wa_auth), como manda o roteiro, antes de ligar servidor.
// Credenciais vão no ambiente do processo filho (docker exec -e PGUSER -e PGPASSWORD), nunca na linha de comando.
'use strict';

const { spawnSync } = require('child_process');
const { BANCO_ENSAIO, urlPara, credenciais, falhar } = require('./_conexao.cjs');

const CONTAINER = 'fomito-db18';
const ORIGEM = 'fomito';

urlPara(ORIGEM); // só valida host/porta locais (aborta se não for)
const env = { ...process.env, ...credenciais() };

function noContainer(script, rotulo) {
  const t0 = Date.now();
  const r = spawnSync('docker', ['exec', '-e', 'PGUSER', '-e', 'PGPASSWORD', CONTAINER, 'bash', '-c', script],
    { env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const ms = Date.now() - t0;
  if (r.status !== 0) {
    console.error((r.stderr || '').split('\n').slice(-15).join('\n'));
    falhar(`${rotulo} falhou (código ${r.status}).`);
  }
  console.log(`✓ ${rotulo} (${(ms / 1000).toFixed(1)} s)`);
  return r.stdout;
}

const existe = noContainer(`psql -d postgres -tAc "SELECT count(*) FROM pg_database WHERE datname = '${BANCO_ENSAIO}'"`, 'Conferir se o banco do ensaio já existe').trim();
if (existe !== '0') falhar(`o banco ${BANCO_ENSAIO} já existe. Nada foi feito (apagar/recriar só com autorização).`);

noContainer(`createdb -T template0 ${BANCO_ENSAIO}`, `Criar ${BANCO_ENSAIO}`);
noContainer(`set -o pipefail; pg_dump --no-owner --no-privileges -d ${ORIGEM} | psql -X -q -v ON_ERROR_STOP=1 -d ${BANCO_ENSAIO} >/dev/null`,
  `Copiar ${ORIGEM} → ${BANCO_ENSAIO} (pg_dump | psql)`);
const sqlWa = `DO $x$ BEGIN IF current_database() <> '${BANCO_ENSAIO}' THEN RAISE EXCEPTION 'Banco errado'; END IF; DELETE FROM wa_auth; END $x$; SELECT 'wa_auth=' || count(*) FROM wa_auth;`;
const wa = noContainer(`psql -X -v ON_ERROR_STOP=1 -d ${BANCO_ENSAIO} -tA <<'FIM'\n${sqlWa}\nFIM`,
  `Apagar a sessão do WhatsApp SÓ no ${BANCO_ENSAIO}`);
console.log(`  resultado: ${wa.trim().replace(/\n/g, ' | ')}`);
