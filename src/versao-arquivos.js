/* Velocidade das telas (07/12, mudança do Miguel; correções da revisão em 08/12).
   As telas (HTML) saem com a versão publicada em cada .js e .css (ex.: painel.js?v=3f2a…). O HTML continua sem guardar
   (no-cache): depois de uma publicação ele já traz a versão nova. Os arquivos com a versão ATUAL ficam guardados no
   navegador por 1 ano, sem conferir com o servidor (antes, uma ida e volta por arquivo, mais de 50 no painel).

   Correções da revisão (08/12):
   - "immutable" só quando a ?v= é a versão deste servidor. Durante uma publicação no Render, uma instância velha que
     recebesse o pedido com a versão nova responderia o arquivo antigo, e o navegador o guardaria por 1 ano.
   - Fora de produção, nunca "immutable": no servidor local a versão é calculada uma vez ao subir, e mudar painel.js,
     cliente.js, garcom.js ou um .css não reinicia o node --watch (o navegador ficaria com o arquivo velho).
   Funções puras: os testes (test/velocidade-cache.test.js) chamam sem subir o servidor. */
const crypto = require('crypto');

const GUARDAR = 'public, max-age=31536000, immutable';
const SEM_GUARDAR = 'no-cache';

/** A versão dos arquivos: o commit publicado no Render (RENDER_GIT_COMMIT) ou, no local, a hora em que o servidor subiu */
function versaoDosArquivos(env = process.env, agora = Date.now()) {
  return crypto.createHash('sha256').update(String(env.RENDER_GIT_COMMIT || `local-${agora}`)).digest('hex').slice(0, 10);
}

/** Põe ?v=<versão> em cada .js e .css do próprio site citado entre aspas no HTML (src, href e a lista do Fomito.iniciar) */
function comVersao(html, versao) {
  return html.replace(/(["'])((?!https?:|\/\/)[\w./-]+\.(?:js|css))\1/g, (_, aspas, url) => `${aspas}${url}?v=${versao}${aspas}`);
}

/**
 * O Cache-Control de um arquivo das telas (express.static). null: não é .html, .js nem .css (fica o padrão do express).
 * v: a ?v= pedida; versao: a deste servidor; producao: NODE_ENV === 'production'.
 */
function cacheDoArquivo(arquivo, v, { versao, producao }) {
  if (!/\.(html|js|css)$/.test(arquivo)) return null;
  if (arquivo.endsWith('.html')) return SEM_GUARDAR;
  return producao && typeof v === 'string' && v === versao ? GUARDAR : SEM_GUARDAR;
}

module.exports = { GUARDAR, SEM_GUARDAR, versaoDosArquivos, comVersao, cacheDoArquivo };
