// Ensaio do "caixa zerado" · liga/desliga UMA instância do servidor apontando para o fomito_ensaio (porta 3100)
// e faz o teste de fumaça. Nunca toca no servidor de desenvolvimento (porta 3000).
//
// Uso (na pasta do projeto):
//   node --env-file=C:/dev/Delivery/Fomito-sistema-real/.env docs/qualidade/ensaio/servidor-ensaio.cjs subir   <pasta-de-log>
//   node docs/qualidade/ensaio/servidor-ensaio.cjs fumaca  <pasta-de-log>
//   node docs/qualidade/ensaio/servidor-ensaio.cjs desligar <pasta-de-log>
// A pasta de log guarda servidor-ensaio.pid e servidor-ensaio.log (fora do repositório, ex.: scratchpad).
//
// Ambiente do servidor do ensaio: DATABASE_URL = a do .env com o banco trocado para fomito_ensaio (127.0.0.1:5443),
// PORT=3100, WHATSAPP_SIMULAR=1, ESTOQUE=0, MODO_DEMO vazio, JWT_SECRET local aleatório (diferente do .env).
// O WhatsApp só tenta conectar se wa_auth tiver uma sessão ('creds' com "me"): o script confere que wa_auth está VAZIA antes.
'use strict';

const fs = require('fs');
const path = require('path');
const net = require('net');
const crypto = require('crypto');
const { spawn, execSync } = require('child_process');

const PORTA = 3100;
const PROJETO = path.resolve(__dirname, '..', '..', '..');
const [, , acao, pasta] = process.argv;
if (!['subir', 'fumaca', 'desligar'].includes(acao) || !pasta) {
  console.error('Uso: servidor-ensaio.cjs subir|fumaca|desligar <pasta-de-log>'); process.exit(2);
}
const arqPid = path.join(pasta, 'servidor-ensaio.pid');
const arqLog = path.join(pasta, 'servidor-ensaio.log');

const portaOcupada = (p) => new Promise((res) => {
  const s = net.connect({ port: p, host: '127.0.0.1' }, () => { s.end(); res(true); });
  s.on('error', () => res(false));
});

/** PID que escuta na porta (Windows: netstat -ano). */
function pidNaPorta(p) {
  const out = execSync('netstat -ano -p TCP', { encoding: 'utf8' });
  const l = out.split(/\r?\n/).find((x) => new RegExp(`\\s(0\\.0\\.0\\.0|127\\.0\\.0\\.1):${p}\\s.*LISTENING\\s+(\\d+)`).test(x));
  return l ? Number(l.trim().split(/\s+/).pop()) : null;
}

async function subir() {
  const { Client } = require('pg');
  const { BANCO_ENSAIO, urlPara, conferirBancoDoEnsaio, falhar } = require('./_conexao.cjs');
  if (await portaOcupada(PORTA)) falhar(`a porta ${PORTA} já está em uso.`);
  const url = urlPara(BANCO_ENSAIO);
  const c = new Client({ connectionString: url });
  await c.connect();
  await conferirBancoDoEnsaio(c, url);
  const wa = (await c.query("SELECT count(*)::int AS n FROM wa_auth")).rows[0].n;
  await c.end();
  if (wa !== 0) falhar('wa_auth do fomito_ensaio não está vazia: o WhatsApp poderia conectar. Nada foi ligado.');

  fs.mkdirSync(pasta, { recursive: true });
  const log = fs.openSync(arqLog, 'w');
  const env = { ...process.env, DATABASE_URL: url, PORT: String(PORTA), WHATSAPP_SIMULAR: '1', ESTOQUE: '0', MODO_DEMO: '',
    TZ: 'America/Sao_Paulo', JWT_SECRET: 'ensaio-local-' + crypto.randomBytes(16).toString('hex') };
  delete env.DATABASE_URL_TESTE;
  const t0 = Date.now();
  const filho = spawn(process.execPath, ['src/server.js'], { cwd: PROJETO, env, detached: true, stdio: ['ignore', log, log], windowsHide: true });
  fs.writeFileSync(arqPid, String(filho.pid));
  filho.unref();
  // espera "Fomito rodando" (até 60 s)
  for (let i = 0; i < 120; i++) {
    await new Promise((r) => setTimeout(r, 500));
    const txt = fs.readFileSync(arqLog, 'utf8');
    if (/Fomito rodando/.test(txt)) { console.log(`✓ Servidor do ensaio no ar na porta ${PORTA} (pid ${filho.pid}) em ${((Date.now() - t0) / 1000).toFixed(1)} s`); return; }
    if (/Não consegui iniciar/.test(txt)) { console.error('O servidor do ensaio não subiu (ver log).'); process.exit(3); }
  }
  console.error('Tempo esgotado esperando o servidor (ver log).'); process.exit(3);
}

async function fumaca() {
  const base = `http://127.0.0.1:${PORTA}`;
  const pid = Number(fs.readFileSync(arqPid, 'utf8'));
  if (pidNaPorta(PORTA) !== pid) { console.error(`A porta ${PORTA} não é do servidor do ensaio (pid ${pid}).`); process.exit(3); }
  const r1 = await fetch(`${base}/saude`);
  const saude = await r1.json();
  console.log(`GET /saude → ${r1.status} ${JSON.stringify(saude)}`);
  const r2 = await fetch(`${base}/api/estado?tela=cliente`);
  const est = await r2.json();
  const card = est.cardapio || {};
  const produtos = Array.isArray(card.produtos) ? card.produtos.length : null;
  const categorias = Array.isArray(card.categorias) ? card.categorias.length : null;
  console.log(`GET /api/estado?tela=cliente → ${r2.status} · chaves: ${Object.keys(est).join(', ')}`);
  console.log(`  cardápio: ${produtos} produtos · ${categorias} categorias`);
  for (const k of ['avaliacoes', 'nota', 'maisPedidos', 'populares']) {
    if (k in est) console.log(`  ${k}: ${Array.isArray(est[k]) ? `${est[k].length} item(ns)` : JSON.stringify(est[k]).slice(0, 80)}`);
  }
  const ok = r1.status === 200 && saude.ok === true && r2.status === 200 && produtos === 80;
  console.log(ok ? 'FUMAÇA: PASSOU' : 'FUMAÇA: FALHOU');
  process.exitCode = ok ? 0 : 1; // sem process.exit: no Windows, sair com o fetch fechando dispara uma assertion do libuv
}

function desligar() {
  const pid = Number(fs.readFileSync(arqPid, 'utf8'));
  const naPorta = pidNaPorta(PORTA);
  const naDev = pidNaPorta(3000);
  if (!pid || naPorta !== pid || naDev === pid) {
    console.error(`Não desliguei: pid ${pid} não é o que escuta na ${PORTA} (escuta: ${naPorta}).`); process.exit(3);
  }
  process.kill(pid);
  console.log(`✓ Servidor do ensaio (pid ${pid}, porta ${PORTA}) encerrado; servidor de desenvolvimento (porta 3000, pid ${naDev}) não foi tocado.`);
}

Promise.resolve().then(() => ({ subir, fumaca, desligar })[acao]()).catch((e) => { console.error("Erro:", e.message); process.exit(1); });
