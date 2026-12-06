// Avisos em tempo real (Server-Sent Events), igual ao BarberFlow.
// Quando algo muda (pedido novo, pronto, saiu, conta pedida...), o servidor avisa na hora
// todas as telas abertas, e elas buscam o estado novo. O aviso só diz "mudou": nenhum dado vai
// junto, então qualquer tela (até a do cliente) pode ouvir sem ver nada que não deve.
// Isso resolve a demora com o celular bloqueado ou a aba em segundo plano, quando o
// navegador segura os timers por até 1 minuto.
const ouvintes = new Set();

/* Lote 3A: em vez do comentário ": ping" (que o JavaScript da tela não vê), um evento "oi" a cada 20 s.
   A tela conta o tempo desde o último sinal e recria a conexão se ela ficar muda por mais de 45 s
   (conexão morta que não fechou, comum no celular trocando de rede). Os testes trocam o intervalo. */
const opcoes = { intervaloOi: 20000 };
function configurar(novas) { Object.assign(opcoes, novas); }

function assinar(req, res) {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();
  res.write('retry: 3000\n\n');
  const oi = () => res.write(`event: oi\ndata: ${Date.now()}\n\n`);
  oi(); // a tela já sabe que a conexão está viva
  const relogio = setInterval(oi, opcoes.intervaloOi); // mantém a conexão viva e prova que ela funciona
  ouvintes.add(res);
  req.on('close', () => { clearInterval(relogio); ouvintes.delete(res); });
}

let agendado = null;
/** Avisa todas as telas que algo mudou (junta vários avisos seguidos num só). */
function avisarMudanca() {
  if (agendado) return;
  agendado = setTimeout(() => {
    agendado = null;
    const msg = `event: mudou\ndata: ${Date.now()}\n\n`;
    for (const res of ouvintes) res.write(msg);
  }, 60);
}

module.exports = { assinar, avisarMudanca, configurar, total: () => ouvintes.size };
