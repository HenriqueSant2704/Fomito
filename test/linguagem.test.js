// Tom profissional e cordial (02/12): as mensagens do WhatsApp que a loja ainda tem com o texto padrão
// antigo passam para o texto novo ao ligar o servidor; as que o dono escreveu do jeito dele ficam como estão.
const test = require('node:test');
const assert = require('node:assert/strict');
const { zerar, pular } = require('./ajuda-banco');

test('textos antigos do WhatsApp viram os novos', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar(); // garante a linha da loja
  const PADRAO = require('../src/padrao/config.json').whatsapp.modelos;
  const ANTIGOS = require('../src/padrao/whatsapp-textos-antigos.json');
  const { rows: [antes] } = await db.query('SELECT config FROM loja WHERE id = 1');
  t.after(() => db.query('UPDATE loja SET config = $1 WHERE id = 1', [antes.config]));

  const PERSONALIZADO = 'Olá, {nome}. Seu pedido #{pedido} foi cancelado por este motivo: {motivo}.';
  const config = structuredClone(antes.config);
  config.whatsapp = { ...config.whatsapp, modelos: {
    ...config.whatsapp?.modelos,
    preparo: { ativo: false, titulo: 'Em preparo (entrega)', texto: ANTIGOS.preparo[0] },
    avaliar: { ativo: true, titulo: 'Convite para avaliar', texto: ANTIGOS.avaliar[1] },
    /* Texto de antes de "Balcão" virar "Retirada": passa pelas duas trocas */
    pronto_balcao: { ativo: true, titulo: 'Pronto para retirar', texto: '{nome}, seu pedido #{pedido} está pronto! 🎉 Pode vir retirar no balcão da {loja} ({endereco}). Total: {total}.' },
    cancelado: { ativo: true, titulo: 'Pedido cancelado', texto: PERSONALIZADO },
  } };
  await db.query('UPDATE loja SET config = $1 WHERE id = 1', [config]);
  await loja.carregar();

  const { rows: [depois] } = await db.query('SELECT config FROM loja WHERE id = 1');
  for (const modelos of [loja.obter().config.whatsapp.modelos, depois.config.whatsapp.modelos]) {
    assert.equal(modelos.preparo.texto, PADRAO.preparo.texto, 'texto antigo vira o novo');
    assert.equal(modelos.preparo.ativo, false, '"ativo" não muda');
    assert.equal(modelos.avaliar.texto, PADRAO.avaliar.texto, 'qualquer versão antiga da lista vira a nova');
    assert.equal(modelos.pronto_balcao.texto, PADRAO.pronto_balcao.texto);
    assert.equal(modelos.cancelado.texto, PERSONALIZADO, 'texto personalizado pelo dono fica como está');
  }
});
