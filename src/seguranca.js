// Segurança antes da publicação (revisão de segurança transversal, 06/12). Passos do src/server.js:
//   M1 · trust proxy configurável (TRUST_PROXY), sem mudar o padrão antes de medir no Render
//   M5 · escrita na API só com JSON e do próprio site (contra CSRF)
//   M6 · corpo de até 100 kb; 12 MB só nas rotas que mandam fotos e comprovantes em base64
//   B5 e B1 · avisos no log ao subir em produção sem URL_PUBLICA ou com o WhatsApp simulado
const express = require('express');

/* ---------- M1 · trust proxy ----------
   Hoje: 1 (confia em um proxy na frente, o do Render). Não dá para medir o Render daqui: o valor fica numa variável e o
   padrão continua o de hoje. Ver PLANO-DE-PUBLICACAO.md (medir o IP no Teste do Render antes de publicar).
     TRUST_PROXY vazio → 1 | "true"/"false" | um número (quantos proxies) | uma lista de endereços ("loopback, 10.0.0.0/8") */
function lerTrustProxy(valor) {
  const v = String(valor ?? '').trim();
  if (!v) return 1;
  if (/^(true|false)$/i.test(v)) return v.toLowerCase() === 'true';
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}

/* ---------- M5 · escrita só com JSON e do próprio site ----------
   O cookie da sessão é SameSite=Lax, que já barra o POST de outro site na maior parte dos navegadores. Esta é a segunda
   camada: um formulário de outro site manda application/x-www-form-urlencoded, multipart/form-data ou text/plain (sem
   pedir licença ao navegador), e nenhum deles passa. Todas as telas mandam JSON pelo api.js (o keepalive da liberação da
   Frente de caixa também); não há rota de envio de arquivo com outro tipo: fotos e comprovantes vão em base64 no JSON.
     • Content-Type diferente de application/json → 403
     • Sec-Fetch-Site: cross-site (o navegador diz que veio de outro site) → 403
     • Origin presente e com outro endereço que não o deste servidor (Host) nem o da URL_PUBLICA → 403 */
const ESCRITA = new Set(['POST', 'PUT', 'DELETE', 'PATCH']);
const RECUSADA = 'Requisição recusada.';
const GRANDE_DEMAIS = 'O envio passou do tamanho permitido. Tente com menos itens ou uma imagem menor.';
function hostDe(url) {
  try { return new URL(url).host.toLowerCase(); } catch { return null; } // o URL já tira a porta padrão (:443 no https, :80 no http)
}
/* Host do cabeçalho sem a porta padrão: "loja.com:443" e "loja.com" são o mesmo site (revisão independente) */
const hostSemPortaPadrao = (host) => String(host || '').toLowerCase().replace(/:(80|443)$/, '');
function origemConfere(req) {
  const origem = req.get('origin');
  if (origem === undefined) return true; // sem Origin: chamadas de fora do navegador e navegadores antigos (o SameSite segura)
  const host = hostDe(origem); // "null" (página sem endereço, iframe isolado) não vira host: recusa
  if (!host) return false;
  if (hostSemPortaPadrao(host) === hostSemPortaPadrao(req.get('host'))) return true;
  const publica = urlPublica();
  return !!publica && hostSemPortaPadrao(host) === hostSemPortaPadrao(hostDe(publica));
}
function recusarDeFora(req, res, next) {
  if (!ESCRITA.has(req.method)) return next();
  const json = /^application\/json\s*(;|$)/i.test(String(req.get('content-type') || ''));
  const outroSite = String(req.get('sec-fetch-site') || '').toLowerCase() === 'cross-site';
  if (!json || outroSite || !origemConfere(req)) return res.status(403).json({ error: RECUSADA });
  next();
}

/* ---------- M6 · tamanho do corpo ----------
   Padrão 100 kb (pedido, comanda, caixa, cadastro: poucos kb). 12 MB só onde a tela manda arquivo em base64:
   fotos do cardápio (PUT /cardapio), logo da loja (PUT /config), comprovantes do caixa (lançamento, repasse e "anexar")
   o XML da nota fiscal do estoque (até 3 MB) e o comprovante da mensalidade do Fomito (até 5 MB). Os limites de cada arquivo continuam nos serviços (3 MB a foto, 5 MB o comprovante). */
const CORPO_GRANDE = [
  ['PUT', /^\/api\/cardapio\/?$/i],
  ['PUT', /^\/api\/config\/?$/i],
  ['POST', /^\/api\/financeiro\/movimentos\/?$/i],
  ['POST', /^\/api\/financeiro\/repasses\/?$/i],
  ['POST', /^\/api\/financeiro\/movimentos\/[^/]+\/anexos\/?$/i],
  ['POST', /^\/api\/estoque\/compras\/nota\/?$/i],
  ['POST', /^\/api\/mensalidade\/faturas\/[^/]+\/comprovante\/?$/i], // comprovante da mensalidade do Fomito (15/12)
];
/* 1 MB: a compra do estoque (POST /estoque/compras) leva todos os itens da nota (revisão independente) */
const CORPO_MEDIO = [['POST', /^\/api\/estoque\/compras\/?$/i]];
const jsonPadrao = express.json({ limit: '100kb' });
const jsonMedio = express.json({ limit: '1mb' });
const jsonGrande = express.json({ limit: '12mb' });
const casa = (lista, req) => lista.some(([metodo, caminho]) => req.method === metodo && caminho.test(req.path));
const corpoGrande = (req) => casa(CORPO_GRANDE, req);
function lerCorpo(req, res, next) {
  return (corpoGrande(req) ? jsonGrande : casa(CORPO_MEDIO, req) ? jsonMedio : jsonPadrao)(req, res, next);
}

/* ---------- M2 · login da equipe: trava por usuário, com espera crescente e com teto ----------
   Soma com os limites do src/rotas.js: 10 tentativas por IP + usuário em 10 minutos e 60 por IP em 10 minutos.
   Conta os erros do usuário digitado, exista ou não (a resposta não revela quem existe).

   A regra (correções da revisão independente: a versão anterior deixava o administrador de fora para sempre com
   1 erro a cada 15 minutos):
     • Espera: 5 erros na série → 1 minuto | 10 → 5 minutos | 20 → 15 minutos. Cada erro a partir daí espera de novo,
       mas a espera conta do último erro e NUNCA passa de 15 minutos.
     • A série zera 1 hora depois do primeiro erro dela (a espera em curso termina antes), mesmo que os erros continuem
       espaçados: quem erra 1 vez a cada 15 minutos não acumula para sempre. Acertar a senha também zera.
     • A trava vale só para quem já errou: com a conta travada, um IP que ainda não errou este usuário na série pode
       tentar (e fica contido pelos 10 em 10 minutos e, ao errar, entra na trava). Quem ataca trocando de IP ganha
       1 tentativa por IP novo enquanto a conta está travada.
     • Aparelho conhecido (já entrou com sucesso neste usuário: cookie assinado com o JWT_SECRET, ver src/auth.js)
       ignora a trava por usuário. O administrador entra do computador de sempre, mesmo no Wi-Fi do atacante.
   Fica na memória: reiniciar o servidor zera (um servidor só, ver PLANO-DE-PUBLICACAO.md). */
const { falhar } = require('./util');
const ESPERAS_LOGIN = [[20, 15], [10, 5], [5, 1]]; // [erros, minutos], do maior para o menor
const SERIE_LOGIN = 60 * 60 * 1000;
const MAX_IPS_POR_USUARIO = 200;
function criarTravaPorUsuario({ agora = () => Date.now(), serie = SERIE_LOGIN, maximo = 10000 } = {}) {
  const erros = new Map(); // usuário → { n, inicio, ultimo, ate, ips: Set }
  /* A série acabou: passou 1 hora do primeiro erro e a espera em curso já terminou */
  const vencida = (e, t) => t - e.inicio > serie && t >= e.ate;
  const daSerie = (usuario) => {
    const e = erros.get(usuario);
    if (e && vencida(e, agora())) { erros.delete(usuario); return null; }
    return e || null;
  };
  const relogio = setInterval(() => { const t = agora(); for (const [k, e] of erros) if (vencida(e, t)) erros.delete(k); }, 10 * 60 * 1000);
  relogio.unref?.();
  return {
    /** Antes de conferir a senha. ip: quem tenta; conhecido: aparelho que já entrou neste usuário. Travado: 429 */
    conferir(usuario, { ip = '-', conhecido = false } = {}) {
      const e = daSerie(usuario);
      if (!e || conhecido || !e.ips.has(ip)) return;
      const falta = e.ate - agora();
      if (falta > 0) {
        const min = Math.ceil(falta / 60000);
        falhar(429, `Limite de tentativas atingido para este usuário. Aguarde ${min} ${min === 1 ? 'minuto' : 'minutos'} e tente novamente.`);
      }
    },
    errou(usuario, ip = '-') {
      const t = agora();
      const e = daSerie(usuario) || { n: 0, inicio: t, ultimo: t, ate: 0, ips: new Set() };
      e.n += 1;
      e.ultimo = t;
      if (e.ips.size < MAX_IPS_POR_USUARIO || e.ips.has(ip)) e.ips.add(ip);
      const espera = ESPERAS_LOGIN.find(([n]) => e.n >= n);
      e.ate = espera ? t + espera[1] * 60000 : 0; // do último erro: nunca mais que 15 minutos
      erros.delete(usuario);
      erros.set(usuario, e); // o mais recente vai para o fim: com a lista cheia, sai o mais antigo
      if (erros.size > maximo) erros.delete(erros.keys().next().value);
      return e.n;
    },
    acertou(usuario) { erros.delete(usuario); },
    erros: (usuario) => daSerie(usuario)?.n || 0,
    ate: (usuario) => daSerie(usuario)?.ate || 0,
  };
}

/* ---------- B1 · endereço público ----------
   URL_PUBLICA (ex.: https://fomito.onrender.com), sem a barra do fim. Os links que vão no WhatsApp usam ela quando está
   definida: o Host da requisição pode ser trocado por quem faz a chamada. Sem ela, o comportamento de antes (o Host),
   e o aviso no log ao subir em produção (avisosDaPublicacao). */
/* Só vale um endereço http(s) completo; outro texto (ex.: "fomito.com" sem https://) é ignorado e o log avisa */
function urlValida(texto) {
  try { const u = new URL(texto); return /^https?:$/.test(u.protocol) ? u.origin : ''; } catch { return ''; }
}
const urlPublica = (env = process.env) => urlValida(String(env.URL_PUBLICA || '').trim());
const origemPublica = (req) => urlPublica() || `${req.protocol}://${req.get('host')}`;

/* ---------- B5 e B1 · avisos ao subir em produção ---------- */
function avisosDaPublicacao(env = process.env) {
  if (env.NODE_ENV !== 'production') return [];
  const lista = [];
  if (env.WHATSAPP_SIMULAR === '1') lista.push('⚠ WHATSAPP_SIMULAR=1 em produção: nenhuma mensagem vai para os clientes (aparecem só no log). Remova a variável no Render.');
  const url = String(env.URL_PUBLICA || '').trim();
  if (!url) lista.push('⚠ URL_PUBLICA não definida: os links do WhatsApp usam o endereço que chegou na requisição. Defina URL_PUBLICA no Render (ex.: https://fomito.onrender.com).');
  else if (!urlPublica(env)) lista.push('⚠ URL_PUBLICA inválida: informe o endereço completo, com https:// (ex.: https://fomito.onrender.com). Enquanto isso, os links do WhatsApp usam o endereço que chegou na requisição.');
  return lista;
}

module.exports = { urlPublica, origemPublica, lerTrustProxy, recusarDeFora, origemConfere, lerCorpo, corpoGrande, CORPO_GRANDE, criarTravaPorUsuario, avisosDaPublicacao, RECUSADA, GRANDE_DEMAIS };
