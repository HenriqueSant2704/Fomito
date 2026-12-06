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
function hostDe(url) {
  try { return new URL(url).host.toLowerCase(); } catch { return null; }
}
function origemConfere(req) {
  const origem = req.get('origin');
  if (origem === undefined) return true; // sem Origin: chamadas de fora do navegador e navegadores antigos (o SameSite segura)
  const host = hostDe(origem); // "null" (página sem endereço, iframe isolado) não vira host: recusa
  if (!host) return false;
  if (host === String(req.get('host') || '').toLowerCase()) return true;
  return !!process.env.URL_PUBLICA && host === hostDe(process.env.URL_PUBLICA);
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
   e o XML da nota fiscal do estoque (até 3 MB). Os limites de cada arquivo continuam nos serviços (3 MB a foto, 5 MB o comprovante). */
const CORPO_GRANDE = [
  ['PUT', /^\/api\/cardapio\/?$/i],
  ['PUT', /^\/api\/config\/?$/i],
  ['POST', /^\/api\/financeiro\/movimentos\/?$/i],
  ['POST', /^\/api\/financeiro\/repasses\/?$/i],
  ['POST', /^\/api\/financeiro\/movimentos\/[^/]+\/anexos\/?$/i],
  ['POST', /^\/api\/estoque\/compras\/nota\/?$/i],
];
const jsonPadrao = express.json({ limit: '100kb' });
const jsonGrande = express.json({ limit: '12mb' });
const corpoGrande = (req) => CORPO_GRANDE.some(([metodo, caminho]) => req.method === metodo && caminho.test(req.path));
function lerCorpo(req, res, next) {
  return (corpoGrande(req) ? jsonGrande : jsonPadrao)(req, res, next);
}

/* ---------- B5 e B1 · avisos ao subir em produção ---------- */
function avisosDaPublicacao(env = process.env) {
  if (env.NODE_ENV !== 'production') return [];
  const lista = [];
  if (env.WHATSAPP_SIMULAR === '1') lista.push('⚠ WHATSAPP_SIMULAR=1 em produção: nenhuma mensagem vai para os clientes (aparecem só no log). Remova a variável no Render.');
  if (!String(env.URL_PUBLICA || '').trim()) lista.push('⚠ URL_PUBLICA não definida: os links do WhatsApp usam o endereço que chegou na requisição. Defina URL_PUBLICA no Render (ex.: https://fomito.onrender.com).');
  return lista;
}

module.exports = { lerTrustProxy, recusarDeFora, origemConfere, lerCorpo, corpoGrande, CORPO_GRANDE, avisosDaPublicacao, RECUSADA };
