// MUDANÇA DE ENDEREÇO: com MUDOU_PARA=https://endereco-novo, este servidor não abre o sistema nem o banco. Ele só leva
// quem chega para o mesmo caminho no endereço novo. Serve para deixar no Render quando a loja passa para o Oracle: os QR
// Codes já impressos nas mesas (/?m=codigo) e os links antigos continuam valendo. Para voltar atrás, é só apagar a variável.
const http = require('http');
const { urlPublica } = require('./seguranca');

const destinoValido = (texto) => urlPublica({ URL_PUBLICA: texto });

function criar(destino) {
  return http.createServer((req, res) => {
    const caminho = req.url.startsWith('/') ? req.url : '/';
    res.setHeader('Cache-Control', 'no-store');
    const json = (codigo, corpo) => { res.writeHead(codigo, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(corpo)); };
    if (caminho === '/saude') return json(200, { ok: true });
    /* Tela que ficou aberta no endereço antigo: não dá para levar a chamada, então ela mostra o recado */
    if (caminho.startsWith('/api/')) return json(503, { error: `O sistema mudou de endereço. Abra ${destino}` });
    /* 302 (e não 301): o navegador não guarda, então dá para voltar atrás */
    res.writeHead(302, { Location: destino + caminho });
    res.end();
  });
}

function iniciar(texto, porta) {
  const destino = destinoValido(texto);
  if (!destino) {
    console.error('\n  MUDOU_PARA precisa ser o endereço completo, com https:// (ex.: https://3irmaos.exemplo.com.br).\n');
    process.exit(1); // no Render, a publicação falha e a versão que estava no ar continua
  }
  return criar(destino).listen(porta, () => console.log(`\n  Fomito mudou de endereço: tudo o que chega aqui vai para ${destino}\n`));
}

module.exports = { criar, destinoValido, iniciar };
