// Servidor de teste montado como o src/server.js (segurança antes da publicação): os passos de segurança na mesma ordem.
// subir(db) → { chamar(metodo, url, { corpo, headers, cookie }), contagem.limpezas, fechar(), base, host }.
// O IP de cada chamada sai do X-Forwarded-For (trust proxy ligado só aqui).
async function subir(db) {
  const express = require('express');
  const cookieParser = require('cookie-parser');
  const { lerSessao, lerSessaoCliente } = require('../src/auth');
  const avisos = require('../src/avisos');
  const seguranca = require('../src/seguranca');
  const contagem = { limpezas: 0 };
  const app = express();
  app.set('trust proxy', true); // os testes escolhem o IP pelo X-Forwarded-For
  /* A mesma ordem do src/server.js: M5 antes de ler o corpo, M6, cookies, aviso às telas, sessão e rotas */
  app.use('/api', seguranca.recusarDeFora);
  app.use(seguranca.lerCorpo);
  app.use(cookieParser());
  app.use('/api', avisos.aoTerminar(() => { contagem.limpezas++; }));
  app.use('/api', lerSessao(db), lerSessaoCliente(db), require('../src/rotas'));
  app.use((err, req, res, next) => { // a mesma ordem do src/server.js: o 413 do corpo antes do "< 500"
    if (err.type === 'entity.too.large') return res.status(413).json({ error: seguranca.GRANDE_DEMAIS });
    if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message });
    if (err.status === 503) return res.status(503).json({ error: err.message }); // como o server.js
    res.status(500).json({ error: err.message });
  });
  const sv = await new Promise((ok) => { const s = app.listen(0, () => ok(s)); });
  sv.keepAliveTimeout = 1;
  const base = `http://127.0.0.1:${sv.address().port}`;
  const chamar = async (metodo, url, { corpo, headers = {}, cookie } = {}) => {
    const h = { ...headers };
    /* Como o api.js: toda escrita vai com Content-Type JSON, mesmo sem corpo. null tira o cabeçalho */
    if (metodo !== 'GET' && h['Content-Type'] === undefined) h['Content-Type'] = 'application/json';
    if (h['Content-Type'] === null) delete h['Content-Type'];
    if (cookie) h.Cookie = cookie;
    const r = await fetch(base + url, { method: metodo, headers: h, body: corpo === undefined ? undefined : (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)) });
    const txt = await r.text();
    let json; try { json = JSON.parse(txt); } catch { json = txt; }
    return { status: r.status, json, setCookie: r.headers.get('set-cookie') };
  };
  const fechar = () => new Promise((ok) => sv.close(ok));
  return { chamar, contagem, fechar, base, host: base.replace("http://", "") };
}
const cookieDe = (sc) => (sc || '').split(/,(?=\s*fomito_)/).map((c) => c.split(';')[0].trim()).filter((c) => /=./.test(c)).join('; ');

module.exports = { subir, cookieDe };
