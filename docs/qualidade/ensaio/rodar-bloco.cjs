// Ensaio do "caixa zerado" · roda o BLOCO SQL do roteiro (ROTEIRO-CAIXA-ZERADO.md, seção 3.4) no fomito_ensaio.
//
// O SQL é lido do PRÓPRIO roteiro (o primeiro bloco ```sql depois de "### 3.4"), para ensaiar exatamente o texto
// que será usado no dia. Os marcadores são preenchidos a partir de uma fotografia JSON (fotografia.cjs --json).
//
// Uso (na pasta do projeto):
//   node --env-file=C:/dev/Delivery/Fomito-sistema-real/.env docs/qualidade/ensaio/rodar-bloco.cjs --foto <antes.json> --a-seco
//   node --env-file=... docs/qualidade/ensaio/rodar-bloco.cjs --foto <antes.json> --valendo --go "<data e hora do GO>" --quem "<quem autorizou>"
//   (--go e --quem preenchem <DATA_E_HORA_DO_GO> e <NOME_DE_QUEM_AUTORIZOU>; obrigatórios com --valendo, opcionais a seco)
// Opções só para os TESTES DE RECUSA (roteiro, seção 4, passo 3): sempre a seco
//   --banco-alvo <nome>        preenche <BANCO_ALVO> com outro nome  → esperado "Banco errado"
//   --pedidos-errado           soma 1 ao número de pedidos           → esperado "Os números mudaram"
//   --sem-preencher <MARCADOR> deixa um marcador como está           → esperado erro de sintaxe (numéricos) ou
//                              "Marcador de texto sem preencher: …" (DATA_E_HORA_DO_GO e NOME_DE_QUEM_AUTORIZOU, 07/12)
//
// Segurança: confere (sem imprimir a URL) que o DATABASE_URL é 127.0.0.1/localhost:5443, conecta no fomito_ensaio
// e confere current_database(); depois roda o psql DENTRO do container fomito-db18 com -d fomito_ensaio e confere
// que é o mesmo servidor (mesmo oid do banco e mesma hora de início do Postgres). Qualquer diferença: aborta.
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { Client } = require('pg');
const { BANCO_ENSAIO, urlPara, credenciais, conferirBancoDoEnsaio, falhar } = require('./_conexao.cjs');

const CONTAINER = 'fomito-db18';
const ROTEIRO = path.join(__dirname, '..', 'ROTEIRO-CAIXA-ZERADO.md');

const args = process.argv.slice(2);
const valor = (f) => { const i = args.indexOf(f); return i >= 0 ? args[i + 1] : undefined; };
const tem = (f) => args.includes(f);
const arqFoto = valor('--foto');
const valendo = tem('--valendo');
const aSeco = tem('--a-seco');
const recusa = tem('--banco-alvo') || tem('--pedidos-errado') || tem('--sem-preencher');
if (!arqFoto) falhar('informe --foto <antes.json> (a fotografia aprovada).');
if (valendo === aSeco) falhar('escolha exatamente um: --a-seco ou --valendo.');
if (valendo && recusa) falhar('testes de recusa só a seco.');

// ---------- 1. SQL do roteiro ----------
const md = fs.readFileSync(ROTEIRO, 'utf8');
const ini = md.indexOf('### 3.4');
const abre = md.indexOf('```sql', ini);
const fecha = md.indexOf('```', abre + 6);
if (ini < 0 || abre < 0 || fecha < 0) falhar('não achei o bloco SQL da seção 3.4 no roteiro.');
let sql = md.slice(abre + 6, fecha).replace(/^\n/, '');

// ---------- 2. Marcadores ----------
const foto = JSON.parse(fs.readFileSync(arqFoto, 'utf8'));
if (foto.meta?.banco !== BANCO_ENSAIO) falhar(`a fotografia não é do ${BANCO_ENSAIO}.`);
const n = (t) => foto.tabelas[t].linhas;
/* Ensaio final (07/12): os marcadores de texto vêm da linha de comando, como no dia (data e hora do GO e quem autorizou).
   --valendo exige os dois; a seco, sem eles, vale o texto de ensaio de antes. */
const go = valor('--go');
const quem = valor('--quem');
if (valendo && (go === undefined || quem === undefined)) falhar('--valendo exige --go "<data e hora do GO>" e --quem "<quem autorizou>".');
const marcadores = {
  BANCO_ALVO: valor('--banco-alvo') || BANCO_ENSAIO,
  N_PEDIDOS: n('pedidos') + (tem('--pedidos-errado') ? 1 : 0),
  N_COMANDAS: n('comandas'),
  N_TURNOS: n('caixas'),
  N_MOVIMENTOS: n('caixa_movimentos'),
  N_CLIENTES: n('clientes'),
  DATA_E_HORA_DO_GO: go ?? 'ENSAIO LOCAL sem GO (fomito_ensaio)',
  NOME_DE_QUEM_AUTORIZOU: quem ?? 'ensaio-local',
  N_CLIENTES_APAGAR_OU_0: 0,
};
const deixar = valor('--sem-preencher');
for (const [k, v] of Object.entries(marcadores)) if (k !== deixar) sql = sql.split(`<${k}>`).join(String(v));
const sobrando = sql.split('\n').filter((l) => !l.trim().startsWith('--') && /<[A-Z_]+>/.test(l));
if (sobrando.length && !deixar) falhar(`marcador sem preencher no bloco: ${sobrando.map((l) => l.match(/<[A-Z_]+>/)[0]).join(', ')}`);

// ---------- 3. A seco: troca o COMMIT final por ROLLBACK ----------
const fim = /^COMMIT;.*$/m;
if (!fim.test(sql)) falhar('não achei a linha "COMMIT;" no fim do bloco.');
if (!valendo) sql = sql.replace(fim, 'ROLLBACK;   -- ensaio a seco (trocado pelo rodar-bloco.cjs)');
if ((sql.match(/^(COMMIT|ROLLBACK);/gm) || []).length !== 1) falhar('o bloco deveria ter exatamente um COMMIT/ROLLBACK no fim.');

(async () => {
  // ---------- 4. Conferência do banco (Node, pela URL local) ----------
  const url = urlPara(BANCO_ENSAIO);
  const c = new Client({ connectionString: url, application_name: 'fomito-ensaio-conferencia' });
  await c.connect();
  await conferirBancoDoEnsaio(c, url);
  const viaUrl = (await c.query(`SELECT d.oid::text AS oid, pg_postmaster_start_time()::text AS inicio
    FROM pg_database d WHERE d.datname = current_database()`)).rows[0];
  await c.end();

  const env = { ...process.env, ...credenciais() };
  const psql = (input, extra = []) => spawnSync('docker', ['exec', '-i', '-e', 'PGUSER', '-e', 'PGPASSWORD', CONTAINER,
    'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-d', BANCO_ENSAIO, ...extra], { env, input, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });

  const conf = psql(`SELECT current_database() || '|' || d.oid::text || '|' || pg_postmaster_start_time()::text FROM pg_database d WHERE d.datname = current_database();`, ['-tA']);
  const [bancoC, oidC, inicioC] = String(conf.stdout || '').trim().split('|');
  if (conf.status !== 0 || bancoC !== BANCO_ENSAIO || oidC !== viaUrl.oid || inicioC !== viaUrl.inicio) {
    falhar('o psql do container não está no mesmo banco/servidor conferido pela URL local. Nada foi rodado.');
  }
  console.log(`✓ Banco conferido: ${BANCO_ENSAIO} em 127.0.0.1:5443 (mesmo servidor do container ${CONTAINER})`);
  console.log(`  Modo: ${valendo ? 'VALENDO (COMMIT)' : 'A SECO (ROLLBACK)'}${recusa ? ' · teste de recusa' : ''} · marcadores: pedidos=${marcadores.N_PEDIDOS} comandas=${marcadores.N_COMANDAS} turnos=${marcadores.N_TURNOS} movimentos=${marcadores.N_MOVIMENTOS} clientes=${marcadores.N_CLIENTES} banco_alvo=${marcadores.BANCO_ALVO} go="${marcadores.DATA_E_HORA_DO_GO}" quem="${marcadores.NOME_DE_QUEM_AUTORIZOU}"${deixar ? ` · SEM preencher <${deixar}>` : ''}`);

  // ---------- 5. Roda o bloco ----------
  const t0 = process.hrtime.bigint();
  const r = psql(sql, ['-f', '-']);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  const saida = `${r.stdout || ''}${r.stderr ? `\n[stderr]\n${r.stderr}` : ''}`.trim();
  console.log('----- saída do psql -----');
  console.log(saida);
  console.log('-------------------------');
  console.log(`Código de saída do psql: ${r.status} · tempo: ${(ms / 1000).toFixed(2)} s`);
  process.exit(r.status === 0 ? 0 : 3);
})().catch((e) => { console.error('Erro:', e.message); process.exit(1); });
