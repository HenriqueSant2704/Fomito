// Avisos em tempo real (Server-Sent Events), igual ao BarberFlow.
// Quando algo muda (pedido novo, pronto, saiu, conta pedida...), o servidor avisa na hora
// todas as telas abertas, e elas buscam o estado novo. O aviso só diz "mudou": nenhum dado vai
// junto, então qualquer tela (até a do cliente) pode ouvir sem ver nada que não deve.
// Isso resolve a demora com o celular bloqueado ou a aba em segundo plano, quando o
// navegador segura os timers por até 1 minuto.
//
// Segurança antes da publicação (A2): o aviso sai só quando uma rota que GRAVA de fato termina bem.
// Cada rota declara isso (responder(fn, 'telas' | 'clientes'), ver src/rotas.js), e o teste do mapa de rotas confere.
// Antes, qualquer resposta 200 a um POST (até um "sair" sem login) avisava todas as telas e refazia a lista de clientes.
const ouvintes = new Set();

/* Lote 3A: em vez do comentário ": ping" (que o JavaScript da tela não vê), um evento "oi" a cada 20 s.
   A tela conta o tempo desde o último sinal e recria a conexão se ela ficar muda por mais de 45 s
   (conexão morta que não fechou, comum no celular trocando de rede). Os testes trocam o intervalo.
   A2: juntar (60 ms) junta avisos seguidos; intervaloMinimo (250 ms) é o espaço mínimo entre dois "mudou" para cada tela.
   porIp: conexões abertas por endereço (sem sessão da equipe); porIpEquipe: com a sessão da equipe.
   Correções da revisão: 60 sem sessão, para caber um salão cheio no Wi-Fi da loja (todos com o mesmo IP). Passou disso,
   o celular seguinte fica sem o aviso na hora e a tela dele busca o estado de 3 em 3 segundos (funciona, só pesa mais). */
const opcoes = { intervaloOi: 20000, juntar: 60, intervaloMinimo: 250, porIp: 60, porIpEquipe: 40 };
function configurar(novas) { Object.assign(opcoes, novas); }

/* Conexões abertas por IP, separadas: a equipe não perde o tempo real porque os clientes no Wi-Fi da loja lotaram as vagas */
const abertasPorIp = new Map();
const chaveIp = (req, equipe) => `${equipe ? 'equipe' : 'livre'}|${req.ip || '-'}`;

/**
 * Abre a conexão do aviso. equipe: a pessoa tem a sessão da equipe (assinatura conferida, sem banco).
 * Passou do limite do IP: 429 e a tela segue com a busca de 3 em 3 s (o api.js já faz isso quando o aviso não abre).
 */
function assinar(req, res, { equipe = false } = {}) {
  const chave = chaveIp(req, equipe);
  const abertas = abertasPorIp.get(chave) || 0;
  if (abertas >= (equipe ? opcoes.porIpEquipe : opcoes.porIp)) {
    if (typeof res.status === 'function') res.status(429).json({ error: 'Limite de conexões atingido nesta rede. A tela continua atualizando a cada poucos segundos.' });
    return false;
  }
  abertasPorIp.set(chave, abertas + 1);
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write('retry: 3000\n\n');
  const oi = () => res.write(`event: oi\ndata: ${Date.now()}\n\n`);
  oi(); // a tela já sabe que a conexão está viva
  const relogio = setInterval(oi, opcoes.intervaloOi); // mantém a conexão viva e prova que ela funciona
  ouvintes.add(res);
  req.on('close', () => {
    clearInterval(relogio);
    ouvintes.delete(res);
    const n = (abertasPorIp.get(chave) || 1) - 1;
    if (n > 0) abertasPorIp.set(chave, n); else abertasPorIp.delete(chave);
  });
  return true;
}

/* Junção: o primeiro aviso agenda o envio para daqui a 60 ms; os que chegam nesse meio vão juntos.
   Depois de um envio, a pausa segura os próximos até completar 250 ms; o que chegou na pausa sai logo depois, uma vez só.
   Assim cada tela recebe no máximo 1 "mudou" a cada 250 ms, mesmo com muitas gravações seguidas. */
let agendado = null;
let pausa = null;
let pendente = false;
function enviar() {
  agendado = null;
  const msg = `event: mudou\ndata: ${Date.now()}\n\n`;
  for (const res of ouvintes) res.write(msg);
  pausa = setTimeout(() => {
    pausa = null;
    if (pendente) { pendente = false; avisarMudanca(); }
  }, Math.max(0, opcoes.intervaloMinimo - opcoes.juntar));
}
/** Avisa todas as telas que algo mudou (junta vários avisos seguidos num só). */
/* Versão dos dados: sobe a cada aviso (a Visão geral joga fora o que guardou: src/visao-geral.js) */
let versao = 0;
function avisarMudanca() {
  versao += 1;
  if (pausa) { pendente = true; return; }
  if (agendado) return;
  agendado = setTimeout(enviar, opcoes.juntar);
}

/* O que mudou na resposta: 'telas' (só o aviso) ou 'clientes' (o aviso e a lista de clientes do painel refeita).
   'clientes' vale mais: uma rota que marca os dois fica com 'clientes'. */
const ORDEM = { telas: 1, clientes: 2 };
function marcar(res, tipo) {
  if (!ORDEM[tipo]) throw new Error(`Aviso desconhecido: ${tipo}`);
  if (!res.locals) res.locals = {};
  if ((ORDEM[res.locals.mudou] || 0) < ORDEM[tipo]) res.locals.mudou = tipo;
}

/**
 * Passo final de uma rota da API: roda fn, responde o JSON e, se a rota grava, marca o aviso ANTES de responder.
 * O aviso só sai quando a resposta termina bem (o server.js confere o status no "finish").
 * A marca .aviso fica na função: o teste do mapa de rotas lê e confere rota por rota.
 */
function responder(fn, aviso = null) {
  if (aviso && !ORDEM[aviso]) throw new Error(`Aviso desconhecido: ${aviso}`);
  return Object.assign((req, res, next) => Promise.resolve(fn(req, res)).then((v) => {
    if (aviso) marcar(res, aviso);
    if (!res.headersSent) res.json(v ?? { ok: true });
  }).catch(next), { aviso });
}

/** Passo do server.js em /api: no fim da resposta, avisa (e limpa a lista de clientes) só se a rota marcou e deu certo. */
function aoTerminar(limparClientes) {
  return (req, res, next) => {
    res.on('finish', () => {
      const tipo = res.locals?.mudou;
      if (!tipo || res.statusCode >= 400) return;
      if (tipo === 'clientes') limparClientes();
      avisarMudanca();
    });
    next();
  };
}

module.exports = { assinar, avisarMudanca, versao: () => versao, configurar, marcar, responder, aoTerminar, total: () => ouvintes.size, conexoesPorIp: () => new Map(abertasPorIp) };
