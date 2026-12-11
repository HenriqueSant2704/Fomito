// WhatsApp da loja: mensagens automáticas para o cliente (pedido recebido, em preparo, saiu, entregue).
// Funciona como no BarberFlow: o dono lê um QR Code uma vez (como o WhatsApp Web) e o servidor
// fica conectado. A "chave" da conexão fica no banco (tabela wa_auth), então quando o Render
// reinicia o WhatsApp volta sozinho, sem ler o QR Code de novo. Não precisa de nenhuma API paga.
// Não é a API oficial da Meta: o ideal é usar um chip só para isso, não o WhatsApp pessoal.
const QRCode = require('qrcode');
const { mascararCelulares } = require('./util');
const db = require('./db');
const loja = require('./loja');

/* Decisão do Miguel (11/12): o WhatsApp da loja manda SÓ o que é da conta do cliente (código para criar a conta,
   código de "esqueci a senha" e a senha da conta criada pelo painel). Saíram: andamento do pedido e da mesa, comprovante
   e extrato do convênio e a mensagem para clientes sumidos. Motivo: o WhatsApp segura mensagens que ninguém responde
   (limite para conversas novas) e elas deixavam de chegar. O andamento passa a ir por notificação no celular (push) e o
   convênio aparece no perfil do cliente. Os textos das mensagens continuam gravados: para religar, false aqui e
   MOSTRAR_MENSAGENS_PEDIDO (painel/painel.js), MOSTRAR_ENVIO_SUMIDOS (painel/clientes.js) e MOSTRAR_WHATS_CONVENIO
   (painel/convenios.js) em true. */
let SO_CONTA = true; // "let" só para os testes automáticos religarem as mensagens antigas (_teste.soConta)

let B = null; // biblioteca Baileys (só existe como módulo ESM, por isso o import dinâmico)
const lib = async () => (B ||= await import('@whiskeysockets/baileys'));

/* A biblioteca escreve muita coisa técnica no log. Antes ficava tudo em silêncio, e por isso uma mensagem recusada
   pelo WhatsApp (ex.: código 463, limite de conversas novas) não aparecia em lugar nenhum (10/12). Agora só os avisos
   e erros vão para o log do Render, sem celulares e no máximo um igual a cada 5 minutos. */
const semNumeros = (t) => mascararCelulares(String(t ?? '')).replace(/\d{6,}(?=[:@])/g, (d) => `***${d.slice(-4)}`);
const vistosNoLog = new Map();
function logBiblioteca(nivel, obj, msg) {
  const texto = typeof obj === 'string' ? obj : (msg || obj?.msg || '');
  if (!texto) return;
  const agora = Date.now();
  if (agora - (vistosNoLog.get(texto) || 0) < 5 * 60000) return;
  if (vistosNoLog.size > 300) vistosNoLog.clear();
  vistosNoLog.set(texto, agora);
  const o = obj && typeof obj === 'object' ? obj : {};
  const extra = o.err?.message || o.error?.message || (o.attrs ? JSON.stringify(o.attrs) : '');
  console[nivel](`WhatsApp (biblioteca): ${semNumeros(texto)}${extra ? ` · ${semNumeros(extra)}` : ''}`);
}
const LOG = {
  level: 'warn', child: () => LOG, trace() {}, debug() {}, info() {},
  warn: (o, m) => logBiblioteca('warn', o, m), error: (o, m) => logBiblioteca('error', o, m), fatal: (o, m) => logBiblioteca('error', o, m),
};

// estado: 'off' (desconectado) | 'conectando' | 'qr' (esperando ler) | 'on' (conectado)
const st = { estado: 'off', qr: null, numero: '', nome: '', erro: '' };
let sock = null;
let querLigado = false;
let tentativas = 0;
let timerReconectar = null;
let timerSaude = null;
let temSessao = false; // já leu o QR Code uma vez (a sessão está no banco): quedas reconectam sozinhas
/* O que o próprio WhatsApp diz sobre este número (10/12): limite de mensagens para conversas novas e bloqueio temporário */
const saude = { limite: null, bloqueio: null };

const info = () => ({ estado: st.estado, conectado: st.estado === 'on', qr: st.estado === 'qr' ? st.qr : null, numero: st.numero, nome: st.nome, erro: st.erro, saude });

/** Guarda no banco se está conectado e o número (a tela de Configurações mostra). */
async function marcar(estado, erro = '') {
  st.estado = estado;
  st.erro = erro;
  const w = loja.obter()?.config?.whatsapp;
  const conectado = estado === 'on';
  if (w && (w.conectado !== conectado || (conectado && w.numero !== st.numero))) {
    await loja.marcarWhatsApp(conectado, st.numero).catch(() => {});
  }
}

/** Sessão do WhatsApp no Neon em vez de arquivos (o disco do Render some a cada reinício). */
async function sessaoNoBanco() {
  const { initAuthCreds, BufferJSON, proto } = await lib();
  const enc = (v) => JSON.stringify(v, BufferJSON.replacer);
  const dec = (v) => JSON.parse(v, BufferJSON.reviver);
  const gravar = (k, v) => db.query('INSERT INTO wa_auth (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [k, enc(v)]);
  const { rows } = await db.query("SELECT value FROM wa_auth WHERE key = 'creds'");
  const creds = rows[0] ? dec(rows[0].value) : initAuthCreds();
  return {
    creds,
    state: {
      creds,
      keys: {
        get: async (tipo, ids) => {
          const out = {};
          if (!ids.length) return out;
          const { rows: r } = await db.query('SELECT key, value FROM wa_auth WHERE key = ANY($1)', [ids.map((id) => `${tipo}:${id}`)]);
          const m = new Map(r.map((x) => [x.key, x.value]));
          for (const id of ids) {
            let v = m.has(`${tipo}:${id}`) ? dec(m.get(`${tipo}:${id}`)) : null;
            if (v && tipo === 'app-state-sync-key') v = proto.Message.AppStateSyncKeyData.fromObject(v);
            out[id] = v;
          }
          return out;
        },
        set: async (dados) => {
          const tarefas = [];
          for (const cat in dados) {
            for (const id in dados[cat]) {
              const v = dados[cat][id];
              tarefas.push(v ? gravar(`${cat}:${id}`, v) : db.query('DELETE FROM wa_auth WHERE key = $1', [`${cat}:${id}`]));
            }
          }
          await Promise.all(tarefas);
        },
      },
    },
    salvarCreds: () => gravar('creds', creds),
  };
}

const apagarSessao = () => db.query('DELETE FROM wa_auth').catch(() => {});

async function ligar() {
  querLigado = true;
  clearTimeout(timerReconectar);
  if (sock) return;
  const { default: makeWASocket, DisconnectReason, fetchLatestBaileysVersion, Browsers } = await lib();
  const auth = await sessaoNoBanco();
  let version;
  try { ({ version } = await fetchLatestBaileysVersion()); } catch { /* usa a versão que vem na biblioteca */ }
  if (st.estado !== 'qr') st.estado = 'conectando';
  const s = makeWASocket({
    auth: auth.state, logger: LOG, version, browser: Browsers.ubuntu('Fomito'),
    markOnlineOnConnect: false, syncFullHistory: false, shouldSyncHistoryMessage: () => false,
    /* Quando o celular do cliente não consegue abrir a mensagem (estava desligado, sem internet, trocou de aparelho),
       ele pede de novo. Sem isto o sistema só conseguia reenviar nos 5 primeiros minutos e, depois de reiniciar,
       nunca: a mensagem ficava "Aguardando mensagem" para sempre no celular do cliente (10/12). */
    getMessage: (key) => mensagemGuardada(key?.id),
  });
  sock = s;
  let viuQr = false;
  /* O Baileys não espera estas funções: uma falha do banco aqui não pode derrubar o servidor */
  s.ev.on('creds.update', () => auth.salvarCreds().catch((err) => console.error('WhatsApp da loja: não consegui salvar a sessão:', err.message)));
  /* Chegou, foi lida ou o WhatsApp recusou: fica registrado (painel → Configurações → WhatsApp e no pedido) */
  s.ev.on('messages.update', (lista) => {
    for (const { key, update } of lista || []) {
      if (key?.fromMe && update?.status != null) atualizarEnvio(key.id, update).catch((err) => console.error('WhatsApp (situação da mensagem):', err.message));
    }
  });
  s.ev.on('message-capping.update', (c) => aplicarLimite(c));
  async function aoMudarConexao(u) {
    if (sock !== s) return;
    if (u.reachoutTimeLock) aplicarBloqueio(u.reachoutTimeLock);
    if (u.qr) {
      viuQr = true;
      st.qr = await QRCode.toDataURL(u.qr, { margin: 1, width: 300 });
      st.estado = 'qr';
    }
    if (u.connection === 'open') {
      tentativas = 0;
      temSessao = true;
      st.qr = null;
      st.numero = String(s.user?.id || '').split(/[:@]/)[0];
      st.nome = s.user?.name || s.user?.verifiedName || '';
      await marcar('on');
      /* Pergunta ao WhatsApp se o número está limitado; de novo a cada 30 minutos */
      clearInterval(timerSaude);
      setTimeout(() => conferirSaude(s), 8000).unref?.();
      timerSaude = setInterval(() => conferirSaude(s), 30 * 60000);
      timerSaude.unref?.();
    }
    if (u.connection === 'close') {
      sock = null;
      clearInterval(timerSaude);
      const code = u.lastDisconnect?.error?.output?.statusCode;
      /* Só o "saiu pelo celular" (401) apaga a sessão. Antes o código 500 também apagava: é um erro genérico do servidor
         do WhatsApp (às vezes passageiro), e a loja tinha de ler o QR Code de novo sem necessidade (10/12). */
      if (code === DisconnectReason.loggedOut) {
        querLigado = false; temSessao = false; st.numero = ''; st.nome = '';
        await apagarSessao();
        return marcar('off', 'O WhatsApp foi desconectado pelo celular. Toque em Conectar e leia o QR Code novamente.');
      }
      if (!querLigado) return marcar('off');
      if (code === DisconnectReason.restartRequired) return ligar().catch(falhou); // acontece logo depois de ler o QR Code
      if (!auth.creds.me) {
        querLigado = false;
        if (!viuQr) console.error('WhatsApp da loja:', mascararCelulares(u.lastDisconnect?.error?.message));
        return marcar('off', viuQr ? 'O QR Code expirou. Toque em Conectar para gerar outro.' : 'Não foi possível se comunicar com o WhatsApp agora. Tente novamente em alguns minutos.');
      }
      tentativas += 1;
      const motivo = semNumeros(u.lastDisconnect?.error?.message || '');
      console.warn(`WhatsApp da loja: a conexão caiu (código ${code ?? '?'}${motivo ? `, ${motivo}` : ''}); tentativa ${tentativas} de reconectar.`);
      /* Depois de ~5 minutos sem voltar, o painel passa a mostrar que caiu (antes continuava "Conectado" e as mensagens
         eram descartadas em silêncio). O sistema continua tentando sozinho. */
      if (tentativas >= 6) await marcar('conectando', 'O WhatsApp da loja caiu e o sistema está tentando reconectar sozinho. Se não voltar em alguns minutos, toque em Desconectar e conecte de novo.');
      else st.estado = 'conectando';
      /* 440: outro servidor entrou com a mesma sessão. Acontece por alguns segundos durante a atualização no Render
         (o servidor novo sobe antes de o antigo desligar). Esperar mais evita os dois ficarem se derrubando. */
      const espera = code === DisconnectReason.connectionReplaced ? 45000 : Math.min(120000, 3000 * 2 ** Math.min(tentativas, 6));
      timerReconectar = setTimeout(() => ligar().catch(falhou), espera);
    }
  }
  s.ev.on('connection.update', (u) => aoMudarConexao(u).catch((err) => console.error('WhatsApp da loja:', mascararCelulares(err.message))));
}

function falhou(err) {
  sock = null;
  console.error('WhatsApp da loja:', mascararCelulares(err.message));
  /* Já conectado antes (a sessão está no banco): um erro passageiro (ex.: o banco demorou ao reiniciar) não desliga
     de vez; tenta de novo sozinho. Antes ficava desconectado até alguém reconectar na mão (10/12). */
  if (querLigado && temSessao) {
    tentativas += 1;
    st.estado = 'conectando';
    clearTimeout(timerReconectar);
    timerReconectar = setTimeout(() => ligar().catch(falhou), Math.min(120000, 3000 * 2 ** Math.min(tentativas, 6)));
    return;
  }
  marcar('off', 'Não foi possível conectar ao WhatsApp agora. Tente novamente em alguns minutos.');
}

/** Dono tocou em "Conectar": gera o QR Code (a tela pergunta o status até aparecer). */
async function conectar() {
  if (st.estado === 'on' || st.estado === 'qr') return info();
  st.erro = '';
  await ligar().catch(falhou);
  return info();
}

/** Dono tocou em "Desconectar": sai do WhatsApp e apaga a sessão. */
async function desconectar() {
  querLigado = false;
  temSessao = false;
  clearTimeout(timerReconectar);
  const s = sock; sock = null;
  if (s) { try { await s.logout(); } catch { try { s.end(undefined); } catch { /* já fechou */ } } }
  await apagarSessao();
  st.numero = ''; st.nome = ''; st.qr = null;
  await marcar('off');
  return info();
}

const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

/** Manda um texto para um celular brasileiro (só os números, com DDD). */
/* Só para testar no computador, sem celular conectado: WHATSAPP_SIMULAR=1 mostra as mensagens no terminal */
const SIMULAR = process.env.WHATSAPP_SIMULAR === '1';

/* B5 (segurança antes da publicação): no modo simulado o log não grava a senha em texto claro (segredos: a senha da conta
   nova vira "••••") e mostra o celular só com os 4 últimos números. O código de 6 números continua aparecendo: é o que
   permite testar o primeiro acesso sem celular. */
/* Só a senha, onde ela aparece na mensagem (em negrito: *senha*). Antes, a mesma sequência em outro lugar do texto também
   sumia (uma senha "1234" apagava parte do celular ou do total) */
const textoDoLog = (texto, segredos = []) => segredos.filter((x) => String(x || '').length).reduce((t, x) => t.split(`*${x}*`).join('*••••*'), String(texto));

/* ---------- Registro das mensagens enviadas (tabela wa_envios, 10/12) ---------- */
const ORDEM_SITUACAO = { enviando: 0, enviada: 1, entregue: 2, lida: 3 };
const SITUACAO_DO_STATUS = { 2: 'enviada', 3: 'entregue', 4: 'lida', 5: 'lida' }; // 0 = ERROR (recusada) é tratado à parte

/** O que o código de recusa do WhatsApp quer dizer, em palavras simples */
function motivoDaRecusa(codigo) {
  if (String(codigo) === '463') return 'o WhatsApp bloqueou por um tempo as mensagens para quem nunca conversou com a loja';
  if (String(codigo) === '479') return 'o WhatsApp recusou a mensagem (o aparelho do cliente estava com a conexão desatualizada)';
  return `o WhatsApp recusou a mensagem (código ${codigo || '?'})`;
}
/** Motivo de não ter enviado, para quem lê o painel */
function motivoDoErro(err) {
  if (err?.status === 409) return 'o WhatsApp da loja estava desconectado';
  if (/não tem WhatsApp/.test(err?.message || '')) return 'este número não tem WhatsApp';
  if (/incompleto/.test(err?.message || '')) return 'o telefone do cliente está incompleto';
  return `não foi possível enviar (${semNumeros(err?.message || 'erro desconhecido')})`;
}

const novoIdLocal = () => `local-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
async function registrarEnvio(id, reg, digitos, situacao = 'enviando', erro = null) {
  await db.query(
    `INSERT INTO wa_envios (id, pedido, tipo, titulo, nome, final_tel, situacao, erro) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (id) DO NOTHING`,
    [id, reg.pedido ?? null, reg.tipo || 'outro', reg.titulo || 'Mensagem', reg.nome || null, String(digitos || '').slice(-4) || null, situacao, erro],
  ).catch((err) => console.error('WhatsApp (registro):', err.message));
}

/** O conteúdo guardado de uma mensagem enviada, para reenviar quando o celular do cliente pede de novo */
async function mensagemGuardada(id) {
  if (!id) return undefined;
  try {
    const { rows } = await db.query('SELECT mensagem FROM wa_envios WHERE id = $1 AND mensagem IS NOT NULL', [id]);
    if (!rows[0]) return undefined;
    const { proto, BufferJSON } = await lib();
    return proto.Message.fromObject(JSON.parse(rows[0].mensagem, BufferJSON.reviver));
  } catch (err) {
    console.error('WhatsApp (reenvio):', err.message);
    return undefined;
  }
}

/** Marca no pedido a situação da última mensagem (o cartão e o detalhe do pedido mostram). Não mexe em atualizado_em: ele conta como a hora em que o pedido foi encerrado (estado.js) */
const marcarNoPedido = (num, campos) => db.query('UPDATE pedidos SET dados = dados || $2::jsonb WHERE num = $1', [num, JSON.stringify(campos)])
  .catch((err) => console.error(`WhatsApp (pedido #${num}):`, err.message));

/** Chegou no celular, foi lida ou o WhatsApp recusou */
async function atualizarEnvio(id, update) {
  const recusada = update.status === 0;
  const nova = recusada ? 'falhou' : SITUACAO_DO_STATUS[update.status];
  if (!nova) return;
  const { rows } = await db.query('SELECT pedido, titulo, situacao FROM wa_envios WHERE id = $1', [id]);
  const r = rows[0];
  if (!r || r.situacao === 'falhou') return;
  if (!recusada && ORDEM_SITUACAO[nova] <= (ORDEM_SITUACAO[r.situacao] ?? 0)) return;
  const codigo = recusada ? (update.messageStubParameters || [])[0] : null;
  const erro = recusada ? motivoDaRecusa(codigo) : null;
  await db.query('UPDATE wa_envios SET situacao = $2, erro = $3, atualizado = now() WHERE id = $1', [id, nova, erro]);
  if (recusada) {
    console.warn(`WhatsApp: a mensagem "${r.titulo}"${r.pedido ? ` do pedido #${r.pedido}` : ''} NÃO chegou ao cliente: ${erro} (código ${codigo || '?'}).`);
    if (sock) conferirSaude(sock);
  }
  if (r.pedido) {
    const { rows: p } = await db.query("SELECT dados->>'whatsId' AS id FROM pedidos WHERE num = $1", [r.pedido]).catch(() => ({ rows: [] }));
    if (p[0]?.id === id) await marcarNoPedido(r.pedido, { whatsSit: nova, whatsErro: erro });
  }
}

/* ---------- Saúde do número: o que o WhatsApp diz sobre limites e bloqueios ---------- */
function aplicarLimite(c) {
  if (!c || typeof c !== 'object') return;
  const antes = saude.limite?.situacao;
  saude.limite = {
    usado: c.used_quota ?? null,
    total: c.total_quota ?? null,
    situacao: c.capping_status || 'NONE',
    fim: c.cycle_end_timestamp ? new Date(Number(c.cycle_end_timestamp) * 1000).toISOString() : null,
    em: new Date().toISOString(),
  };
  if (saude.limite.situacao !== 'NONE' && saude.limite.situacao !== antes) {
    console.warn(`WhatsApp: limite de mensagens para conversas novas: ${saude.limite.situacao} (${saude.limite.usado ?? '?'} de ${saude.limite.total ?? '?'}).`);
  }
}
function aplicarBloqueio(b) {
  const antes = saude.bloqueio?.ativo;
  saude.bloqueio = { ativo: !!b.isActive, ate: b.timeEnforcementEnds ? new Date(b.timeEnforcementEnds).toISOString() : null, tipo: b.enforcementType || 'DEFAULT', em: new Date().toISOString() };
  if (saude.bloqueio.ativo && !antes) console.warn(`WhatsApp: o número da loja está BLOQUEADO para conversas novas até ${saude.bloqueio.ate || '?'} (${saude.bloqueio.tipo}).`);
  if (!saude.bloqueio.ativo && antes) console.log('WhatsApp: o bloqueio do número terminou.');
}
let conferindo = false;
async function conferirSaude(s) {
  if (conferindo || !s || sock !== s) return;
  conferindo = true;
  try {
    /* Nem todo número tem estas consultas (são novas no WhatsApp): sem resposta, o painel só não mostra o limite */
    const c = await s.fetchNewChatMessageCap?.().catch(() => null);
    if (c) aplicarLimite(c);
    await s.fetchAccountReachoutTimelock?.().catch(() => null); // a resposta chega pelo connection.update
  } finally {
    conferindo = false;
  }
}

/* ---------- Envio ---------- */
/* Uma mensagem por vez (10/12): antes, ao despachar vários pedidos juntos, saíam todas no mesmo instante,
   o que parece robô para o WhatsApp. Na fila, cada uma espera a anterior terminar. */
let fila = Promise.resolve();
function naFila(tarefa) {
  const vez = fila.then(tarefa, tarefa);
  fila = vez.catch(() => {});
  return vez;
}
/** Se a conexão caiu por um instante (ex.: o Render reiniciou), espera ela voltar em vez de perder a mensagem */
async function esperarConexao(fim) {
  while ((st.estado !== 'on' || !sock) && querLigado && Date.now() < fim) await esperar(2000);
}

/** Manda um texto para um celular brasileiro (só os números, com DDD). Volta o id da mensagem no WhatsApp. */
async function enviar(telefone, texto, { segredos = [], registro = {}, esperarAte = 0, guardar: podeGuardar = true } = {}) {
  if (SIMULAR) { console.log(`[WhatsApp simulado] para ${mascararCelulares(telefone)}: ${textoDoLog(texto, segredos)}`); return { id: null }; }
  if (!querLigado && st.estado !== 'on') throw Object.assign(new Error('O WhatsApp da loja está desconectado.'), { status: 409 });
  /* O prazo conta da hora do pedido de envio: com várias na fila, a espera não soma (a mensagem não sai 10 min atrasada) */
  const prazo = esperarAte ? Date.now() + esperarAte : 0;
  return naFila(async () => {
    if (prazo) await esperarConexao(prazo);
    const s = sock;
    if (st.estado !== 'on' || !s) throw Object.assign(new Error('O WhatsApp da loja está desconectado.'), { status: 409 });
    let d = String(telefone || '').replace(/\D/g, '');
    if (d.length >= 12 && d.startsWith('55')) d = d.slice(2);
    if (d.length < 10) throw Object.assign(new Error('Telefone incompleto.'), { status: 400 });
    // Pergunta ao WhatsApp qual é o número certo (alguns celulares antigos não têm o 9 na conta)
    const [r] = await s.onWhatsApp('55' + d);
    if (!r || !r.exists) throw Object.assign(new Error('Este número não tem WhatsApp.'), { status: 400 });
    const { generateMessageIDV2, BufferJSON } = await lib();
    const id = generateMessageIDV2(s.user?.id);
    await registrarEnvio(id, registro, d);
    try {
      // Mostra "digitando…" por alguns segundos, como uma pessoa faria
      await s.sendPresenceUpdate('composing', r.jid).catch(() => {});
      await esperar(1200 + Math.min(3000, texto.length * 20));
      await s.sendPresenceUpdate('paused', r.jid).catch(() => {});
      const msg = await s.sendMessage(r.jid, { text: texto }, { messageId: id });
      /* Guarda o conteúdo para o reenvio (getMessage), menos quando tem senha ou código */
      const guardar = !podeGuardar || segredos.some((x) => String(x || '').length) ? null : JSON.stringify(msg?.message || null, BufferJSON.replacer);
      await db.query("UPDATE wa_envios SET mensagem = $2, situacao = CASE WHEN situacao = 'enviando' THEN 'enviada' ELSE situacao END, atualizado = now() WHERE id = $1", [id, guardar])
        .catch((err) => console.error('WhatsApp (registro):', err.message));
      return { id };
    } catch (err) {
      await db.query("UPDATE wa_envios SET situacao = 'falhou', erro = $2, atualizado = now() WHERE id = $1", [id, motivoDoErro(err)]).catch(() => {});
      throw Object.assign(err, { idEnvio: id });
    }
  });
}

/* Limpeza: o registro fica 7 dias; o conteúdo das mensagens, 3 dias (só serve para o reenvio) */
async function limparRegistro() {
  await db.query("DELETE FROM wa_envios WHERE criado < now() - interval '7 days'").catch(() => {});
  await db.query("UPDATE wa_envios SET mensagem = NULL WHERE mensagem IS NOT NULL AND criado < now() - interval '3 days'").catch(() => {});
}

/** Últimas mensagens e o resumo de hoje (painel → Configurações → WhatsApp) */
async function envios() {
  const { rows } = await db.query(
    `SELECT id, pedido, tipo, titulo, nome, final_tel, situacao, erro, criado FROM wa_envios ORDER BY criado DESC LIMIT 40`,
  );
  const { rows: r } = await db.query(
    `SELECT situacao, count(*)::int AS n FROM wa_envios WHERE criado >= date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') AT TIME ZONE 'America/Sao_Paulo' GROUP BY situacao`,
  );
  const n = Object.fromEntries(r.map((x) => [x.situacao, x.n]));
  const hoje = {
    total: r.reduce((t, x) => t + x.n, 0),
    chegaram: (n.entregue || 0) + (n.lida || 0),
    lidas: n.lida || 0,
    aguardando: (n.enviando || 0) + (n.enviada || 0),
    falharam: n.falhou || 0,
  };
  return { ...info(), hoje, envios: rows.map((x) => ({ ...x, criado: x.criado.toISOString() })) };
}

const moeda = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const montar = (texto, dados) => texto.replace(/\{(\w+)\}/g, (_, k) => dados[k] ?? `{${k}}`);

/**
 * Convite para avaliar (ajustes 74 e 81): vai no fim da mensagem de "Entregue", "Retirado" e
 * "Mesa fechada", com o link que leva a "Meus pedidos" (lá a pessoa entra na conta e avalia).
 * Desliga em Configurações → WhatsApp.
 */
function conviteAvaliar(pedido, tipo) {
  const av = require('./avaliacoes');
  const link = ['entregue', 'retirado'].includes(tipo) && pedido.num && pedido.mesa == null ? av.link(pedido.num)
    : tipo === 'mesa_fechada' && pedido.comanda ? av.linkComanda(pedido.comanda) : null;
  if (!link) return '';
  const { config } = loja.obter();
  const modelo = config.whatsapp.modelos.avaliar;
  if (!modelo?.ativo) return '';
  const texto = modelo.texto.includes('{link}') ? modelo.texto : `${modelo.texto}\n{link}`;
  return '\n\n' + montar(texto, { nome: String(pedido.cliente || '').split(' ')[0] || '', pedido: pedido.num, loja: config.marca.nome, link });
}

/** Linha do pagamento na mensagem "Pronto para retirada" (Miguel, 10/12): já pago, convênio ou o valor a pagar ao retirar */
function pagamentoNaRetirada(pedido, aPagar, forma) {
  if (pedido.pagoAntes || pedido.pagoAntecipado) return 'Pagamento já recebido: não é necessário pagar novamente.';
  if (pedido.pag === 'convenio') return 'Pagamento no convênio: não é necessário pagar na retirada.';
  const como = forma ? ` (${forma.nome}${pedido.pag === 'dinheiro' && pedido.troco ? `, troco para ${moeda(pedido.troco)}` : ''})` : '';
  return `Valor a pagar na retirada: ${moeda(aPagar)}${como}.`;
}

/**
 * Avisa o cliente sobre o pedido (recebido, preparo, saiu, entregue).
 * Roda em segundo plano: se o WhatsApp falhar, o pedido segue normal.
 */
async function avisar(pedido, tipo) {
  if (SO_CONTA) return; // 11/12: andamento do pedido e da mesa não vai mais pelo WhatsApp
  try {
    const { config, cardapio } = loja.obter();
    const modelo = config.whatsapp.modelos[tipo];
    /* Conexão caindo e voltando (st.estado 'conectando') não descarta mais a mensagem: ela espera até 2 minutos */
    if (!modelo?.ativo || (st.estado !== 'on' && !querLigado && !SIMULAR) || !pedido.telefone) return;
    /* Etapa 5 · lote 8: o nome da forma pelo cadastro (formas novas também); o espelho do cardápio fica de reserva */
    const fCad = pedido.pag && pedido.pag !== 'convenio' ? await require('./formas').porCodigo(pedido.pag).catch(() => null) : null;
    const forma = fCad ? { id: fCad.codigo, nome: fCad.nome } : cardapio.formasPagamento.find((f) => f.id === pedido.pag);
    /* Com desconto ou acréscimo do pedido, o valor a pagar */
    const aPagar = pedido.ajusteValor?.cobrado ?? (Number(pedido.total || 0) + (pedido.ajustePedido ? (pedido.ajustePedido.tipo === 'acrescimo' ? 1 : -1) * pedido.ajustePedido.valor : 0));
    const texto = montar(modelo.texto, {
      nome: String(pedido.cliente || '').replace(/^(Balcão · )?(Retirada$)?/, '').split(' ')[0] || 'Cliente', // retirada lançada no painel sem nome ("Retirada") e pedidos antigos ("Balcão · Marcos")
      pedido: pedido.num ?? '',
      loja: config.marca.nome,
      total: moeda(aPagar),
      previsao: cardapio.lanchonete.tempoEntrega,
      mesa: pedido.mesa || '',
      endereco: cardapio.lanchonete.endereco || 'nossa loja',
      motivo: String(pedido.motivoCancelamento || '').replace(/[.!\s]+$/, ''), // o ponto final já está no texto
      /* Convênio não está nas formas do cardápio: sem isto a mensagem saía "Pagamento na entrega: -" */
      pagamento: pedido.pag === 'convenio' ? 'convênio (não é necessário pagar na entrega)'
        : forma ? forma.nome + (pedido.pag === 'dinheiro' && pedido.troco ? `, troco para ${moeda(pedido.troco)}` : '') : '-',
      /* Pronto para retirada (10/12): o que o cliente paga ao chegar, ou que não precisa pagar */
      pagamento_retirada: pagamentoNaRetirada(pedido, aPagar, forma),
      /* Mesclar pedidos (11/12): "#1050 e #1051", os números que viraram um pedido só */
      pedidos: Array.isArray(pedido.juntados) && pedido.juntados.length ? [pedido.num, ...pedido.juntados.map((j) => j.num)].map((n) => `#${n}`).join(', ').replace(/, ([^,]*)$/, ' e $1') : `#${pedido.num ?? ''}`,
    });
    const doPedido = pedido.mesa == null && pedido.num; // no pedido (entrega e retirada) fica marcada a última mensagem; a mesa não guarda
    const nome = String(pedido.cliente || '').replace(/^(Balcão · )?(Retirada$)?/, '').split(' ')[0] || null;
    try {
      const { id } = await enviar(pedido.telefone, texto + conviteAvaliar(pedido, tipo), {
        registro: { pedido: doPedido ? pedido.num : null, tipo, titulo: modelo.titulo, nome }, esperarAte: 120000,
      });
      if (doPedido) await marcarNoPedido(pedido.num, { whats: modelo.titulo, whatsId: id, whatsSit: 'enviada', whatsErro: null });
    } catch (err) {
      /* Antes o erro só ia para o log do Render; agora o painel mostra no pedido que a mensagem não foi */
      if (!err.idEnvio && !SIMULAR) await registrarEnvio(novoIdLocal(), { pedido: doPedido ? pedido.num : null, tipo, titulo: modelo.titulo, nome }, pedido.telefone, 'falhou', motivoDoErro(err));
      if (doPedido) await marcarNoPedido(pedido.num, { whats: modelo.titulo, whatsId: err.idEnvio || null, whatsSit: 'falhou', whatsErro: motivoDoErro(err) });
      throw err;
    }
  } catch (err) {
    console.error(`WhatsApp (pedido #${pedido.num}, ${tipo}):`, mascararCelulares(err.message)); // B5: celular só com os 4 últimos números
  }
}

/**
 * Manda uma mensagem de um modelo (ex.: comprovante do convênio) com os dados já prontos.
 * Volta false quando o modelo está desligado (a não ser que a loja mande na mão: forcar).
 */
async function enviarModelo(tipo, telefone, dados, { forcar = false } = {}) {
  if (SO_CONTA) return false; // 11/12: o comprovante do convênio não vai mais pelo WhatsApp (fica no perfil do cliente)
  const { config } = loja.obter();
  const modelo = config.whatsapp.modelos[tipo];
  if (!modelo || (!modelo.ativo && !forcar)) return false;
  /* O comprovante do convênio vai sempre: se tiraram o {comprovante} do texto, entra no fim */
  const texto = tipo === 'convenio_pago' && !modelo.texto.includes('{comprovante}') ? `${modelo.texto}\n\n{comprovante}` : modelo.texto;
  await enviar(telefone, montar(texto, { loja: config.marca.nome, ...dados }), { registro: { tipo, titulo: modelo.titulo, nome: dados.nome } });
  return true;
}

/** Mensagem de teste do painel (Configurações → WhatsApp) */
async function testar(numero) {
  const { config } = loja.obter();
  await enviar(numero, `Teste do ${config.marca.nome}: as mensagens automáticas dos pedidos estão funcionando. ✅`, { registro: { tipo: 'teste', titulo: 'Mensagem de teste' } });
  return { ok: true };
}

/** Ao ligar o servidor: se já tinha um WhatsApp conectado, reconecta sozinho. */
async function iniciar() {
  limparRegistro();
  setInterval(limparRegistro, 12 * 3600000).unref?.();
  try {
    const { rows } = await db.query("SELECT 1 FROM wa_auth WHERE key = 'creds' AND value LIKE '%\"me\"%'");
    if (rows[0]) { temSessao = true; await ligar(); }
    else if (loja.obter()?.config?.whatsapp?.conectado) await marcar('off'); // banco dizia conectado, mas não há sessão
  } catch (err) { falhou(err); }
}

/* Atualização no Render: o servidor antigo recebe SIGTERM. Fecha a conexão (sem sair do WhatsApp) para não disputar
   a mesma sessão com o servidor novo, o que embaralhava as chaves de criptografia de alguns clientes (10/12). */
process.once('SIGTERM', () => {
  querLigado = false;
  clearTimeout(timerReconectar);
  clearInterval(timerSaude);
  const s = sock; sock = null;
  try { s?.end(undefined); } catch { /* já fechou */ }
  setTimeout(() => process.exit(0), 500);
});

/* Só para os testes automáticos (test/whatsapp-entrega.test.js): uma conexão de mentira, sem celular */
const _teste = {
  usarConexao(falsa) { sock = falsa; st.estado = falsa ? 'on' : 'off'; querLigado = !!falsa; temSessao = !!falsa; },
  cair() { st.estado = 'conectando'; },
  voltar(falsa) { sock = falsa; st.estado = 'on'; },
  atualizarEnvio, mensagemGuardada, aplicarBloqueio, aplicarLimite,
  soConta(v) { SO_CONTA = !!v; },
};

module.exports = { get SO_CONTA() { return SO_CONTA; }, _teste, envios, enviarTexto: (telefone, texto, opcoes) => enviar(telefone, texto, { registro: { tipo: 'avulsa', titulo: opcoes?.segredos?.length ? 'Senha ou código de acesso' : 'Mensagem avulsa' }, ...opcoes }), textoDoLog, avisar, enviarModelo, conectar, desconectar, testar, iniciar, status: async () => info() };
