// Segurança antes da publicação · M4: códigos no WhatsApp em massa (com as correções da revisão independente).
// Cada código conta, por hora, somando o de senha e o de troca de celular: 5 por aparelho (X-Dispositivo; sem ele, pelo IP),
// 30 por IP (cabe o Wi-Fi da loja) e 60 na loja toda (risco aceito, decisão do dono). Só conta o envio que deu certo.
// Arquivo próprio: o limite da loja é um só no processo, e este teste gasta os 60.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, pular } = require('./ajuda-banco');
const { subir } = require('./ajuda-servidor');

const MUITOS = 'Muitos pedidos de código agora. Tente novamente em alguns minutos.';

test('M4 · códigos no WhatsApp: 5 por aparelho, 30 por IP e 60 na loja por hora, contando só o que foi enviado', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const whatsapp = require('../src/whatsapp');
  const s = require('../src/servicos');
  const enviadas = [];
  let falhar = false;
  const enviarDeVerdade = whatsapp.enviarTexto;
  whatsapp.enviarTexto = async (numero) => {
    if (falhar) throw Object.assign(new Error('O WhatsApp da loja está desconectado.'), { status: 409 });
    enviadas.push(numero);
  };
  /* 90 clientes de teste: 1193000xxxx */
  const TELS = Array.from({ length: 90 }, (_, i) => `1193000${String(1000 + i)}`);
  await db.query('DELETE FROM clientes WHERE telefone = ANY($1)', [TELS]);
  await db.query("INSERT INTO clientes (telefone, nome) SELECT unnest($1::text[]), 'Cliente M4'", [TELS]);
  const sv = await subir(db);
  t.after(async () => {
    await sv.fechar();
    whatsapp.enviarTexto = enviarDeVerdade;
    await db.query('DELETE FROM clientes WHERE telefone = ANY($1)', [TELS]);
    await db.pool.end();
  });
  const pedir = (telefone, ip, aparelho) => sv.chamar('POST', '/api/cliente/senha/codigo', {
    corpo: { telefone }, headers: { 'X-Forwarded-For': ip, ...(aparelho ? { 'X-Dispositivo': aparelho } : {}) },
  });
  let usados = 0;
  const proximo = () => TELS[usados++];

  await t.test('por aparelho: o 6º código do mesmo celular na hora é recusado; outro aparelho na mesma rede continua', async () => {
    for (let i = 1; i <= 5; i++) assert.equal((await pedir(proximo(), '198.51.100.1', 'seg-m4-aparelho-a')).status, 200, `código ${i}`);
    const sexto = await pedir(proximo(), '198.51.100.1', 'seg-m4-aparelho-a');
    assert.equal(sexto.status, 429);
    assert.equal(sexto.json.error, MUITOS);
    assert.equal((await pedir(proximo(), '198.51.100.1', 'seg-m4-aparelho-b')).status, 200, 'o Wi-Fi da loja: outro cliente recebe');
    assert.equal(enviadas.length, 6, 'o recusado não foi enviado');
  });

  await t.test('sem o X-Dispositivo, o limite de 5 vale pelo IP', async () => {
    for (let i = 1; i <= 5; i++) assert.equal((await pedir(proximo(), '198.51.100.2')).status, 200);
    assert.equal((await pedir(proximo(), '198.51.100.2')).status, 429);
    assert.equal(enviadas.length, 11);
  });

  await t.test('não gasta o limite: celular sem cadastro, o mesmo celular em 45 s e o envio que falhou', async () => {
    const antes = enviadas.length;
    for (let i = 0; i < 8; i++) assert.equal((await pedir(`1192999${String(1000 + i)}`, '198.51.100.3', 'seg-m4-aparelho-c')).status, 404);
    const tel = proximo();
    assert.equal((await pedir(tel, '198.51.100.3', 'seg-m4-aparelho-c')).status, 200);
    const repetido = await pedir(tel, '198.51.100.3', 'seg-m4-aparelho-c');
    assert.equal(repetido.status, 429);
    assert.match(repetido.json.error, /Aguarde alguns segundos/);
    /* WhatsApp fora do ar: 503 e nada contado. Depois, o mesmo aparelho ainda tem as 4 vagas que sobravam */
    falhar = true;
    for (let i = 0; i < 6; i++) assert.equal((await pedir(proximo(), '198.51.100.3', 'seg-m4-aparelho-c')).status, 503);
    falhar = false;
    for (let i = 0; i < 4; i++) assert.equal((await pedir(proximo(), '198.51.100.3', 'seg-m4-aparelho-c')).status, 200, `vaga ${i + 2}`);
    assert.equal((await pedir(proximo(), '198.51.100.3', 'seg-m4-aparelho-c')).status, 429);
    assert.equal(enviadas.length, antes + 5);
  });

  await t.test('por IP: 30 na mesma rede, trocando de aparelho; o 31º é recusado', async () => {
    let enviadosDoIp = 0;
    for (let a = 0; a < 6; a++) for (let i = 0; i < 5; i++) {
      const r = await pedir(proximo(), '198.51.100.4', `seg-m4-girando-${a}`);
      if (r.status === 200) enviadosDoIp++;
    }
    assert.equal(enviadosDoIp, 30);
    const r = await pedir(proximo(), '198.51.100.4', 'seg-m4-girando-novo');
    assert.equal(r.status, 429);
    assert.equal(r.json.error, MUITOS);
  });

  await t.test('troca de celular: só com a sessão e para outro número; conta no mesmo limite', async () => {
    const semSessao = await sv.chamar('POST', '/api/cliente/telefone/codigo', { corpo: { telefone: '11988887777' } });
    assert.equal(semSessao.status, 401);
    await assert.rejects(() => s.pedirCodigoTroca(TELS[0], TELS[0], { ip: '198.51.100.5' }), /Esse já é o seu celular/);
    for (let i = 0; i < 5; i++) await s.pedirCodigoTroca(TELS[i], `1191888${String(1000 + i)}`, { ip: '198.51.100.5', aparelho: 'seg-m4-troca' });
    await assert.rejects(() => s.pedirCodigoSenha(proximo(), { ip: '198.51.100.5', aparelho: 'seg-m4-troca' }), (err) => err.status === 429 && err.message === MUITOS);
  });

  await t.test('na loja toda: passou de 60 na hora, nem uma rede nova recebe (risco aceito, decisão do dono)', async () => {
    assert.equal(enviadas.length, 51); // 6 + 5 + 5 + 30 + 5
    let ip = 10;
    while (enviadas.length < 60) {
      await s.pedirCodigoSenha(proximo(), { ip: `198.51.100.${ip}`, aparelho: `seg-m4-loja-${ip}` });
      ip++;
    }
    const recusado = await pedir(proximo(), '198.51.100.250', 'seg-m4-ultimo');
    assert.equal(recusado.status, 429);
    assert.equal(recusado.json.error, MUITOS);
    assert.equal(enviadas.length, 60);
  });
});
