// Segurança antes da publicação · M4: códigos no WhatsApp em massa.
// Cada código enviado conta por IP (5 por hora) e na loja toda (60 por hora), somando o código de senha e o de troca de celular.
// Arquivo próprio: o limite da loja é um só no processo, e este teste gasta os 60.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, pular } = require('./ajuda-banco');
const { subir } = require('./ajuda-servidor');

const MUITOS = 'Muitos pedidos de código agora. Tente novamente em alguns minutos.';

test('M4 · códigos no WhatsApp: 5 por IP e 60 na loja por hora', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const whatsapp = require('../src/whatsapp');
  const s = require('../src/servicos');
  const enviadas = [];
  const enviarDeVerdade = whatsapp.enviarTexto;
  whatsapp.enviarTexto = async (numero) => { enviadas.push(numero); };
  /* 70 clientes de teste: 1193000xxxx */
  const TELS = Array.from({ length: 70 }, (_, i) => `1193000${String(1000 + i)}`);
  await db.query('DELETE FROM clientes WHERE telefone = ANY($1)', [TELS]);
  await db.query("INSERT INTO clientes (telefone, nome) SELECT unnest($1::text[]), 'Cliente M4'", [TELS]);
  const sv = await subir(db);
  t.after(async () => {
    await sv.fechar();
    whatsapp.enviarTexto = enviarDeVerdade;
    await db.query('DELETE FROM clientes WHERE telefone = ANY($1)', [TELS]);
    await db.pool.end();
  });
  const pedir = (telefone, ip) => sv.chamar('POST', '/api/cliente/senha/codigo', { corpo: { telefone }, headers: { 'X-Forwarded-For': ip, 'X-Dispositivo': `seg-m4-${telefone}` } });
  let usados = 0;
  const proximo = () => TELS[usados++];

  await t.test('por IP: o 6º código da mesma rede na hora é recusado; outra rede continua', async () => {
    for (let i = 1; i <= 5; i++) assert.equal((await pedir(proximo(), '198.51.100.1')).status, 200, `código ${i}`);
    const sexto = await pedir(proximo(), '198.51.100.1');
    assert.equal(sexto.status, 429);
    assert.equal(sexto.json.error, MUITOS);
    assert.equal((await pedir(proximo(), '198.51.100.2')).status, 200);
    assert.equal(enviadas.length, 6, 'o recusado não foi enviado');
  });

  await t.test('não gasta o limite: celular sem cadastro e o mesmo celular em 45 s', async () => {
    const antes = enviadas.length;
    for (let i = 0; i < 8; i++) assert.equal((await pedir(`1192999${String(1000 + i)}`, '198.51.100.3')).status, 404);
    const tel = proximo();
    assert.equal((await pedir(tel, '198.51.100.3')).status, 200);
    const repetido = await pedir(tel, '198.51.100.3');
    assert.equal(repetido.status, 429);
    assert.match(repetido.json.error, /Aguarde alguns segundos/);
    assert.equal(enviadas.length, antes + 1);
  });

  await t.test('troca de celular: só com a sessão e para outro número; conta no mesmo limite', async () => {
    const semSessao = await sv.chamar('POST', '/api/cliente/telefone/codigo', { corpo: { telefone: '11988887777' } });
    assert.equal(semSessao.status, 401);
    await assert.rejects(() => s.pedirCodigoTroca(TELS[0], TELS[0], { ip: '198.51.100.4' }), /Esse já é o seu celular/);
    for (let i = 0; i < 5; i++) await s.pedirCodigoTroca(TELS[i], `1191888${String(1000 + i)}`, { ip: '198.51.100.4' });
    await assert.rejects(() => s.pedirCodigoSenha(proximo(), { ip: '198.51.100.4' }), (err) => err.status === 429 && err.message === MUITOS);
  });

  await t.test('na loja toda: passou de 60 na hora, nem uma rede nova recebe', async () => {
    let ip = 10;
    let enviados = enviadas.length; // 7 pelas rotas + 5 trocas = 12
    assert.equal(enviados, 12);
    while (enviados < 60) {
      for (let i = 0; i < 5 && enviados < 60; i++, enviados++) await s.pedirCodigoSenha(proximo(), { ip: `198.51.100.${ip}` });
      ip++;
    }
    const recusado = await pedir(proximo(), '198.51.100.250');
    assert.equal(recusado.status, 429);
    assert.equal(recusado.json.error, MUITOS);
    assert.equal(enviadas.length, 60);
  });
});
