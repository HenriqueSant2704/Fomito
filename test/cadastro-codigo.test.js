// Cadastro com código (07/12, decisão do dono; PENDENCIAS-DO-DONO item 24; achado A1 da revisão de segurança).
//   • Criar conta nova pede o código de 6 números que chegou no WhatsApp do próprio celular (POST /cliente/cadastro/codigo).
//   • A conta vê ("Meus pedidos", mesas pagas e avaliar) só o que foi feito depois de criada (clientes.conta_desde).
//   • 1º acesso por código de um cadastro que a loja criou sem senha: o código prova o celular e o histórico aparece inteiro.
//   • Os cadastros que já existiam valem desde a data em que foram criados (migração de uma vez no schema.sql).
// Arquivo próprio: o limite de códigos da loja (60 por hora) é um só no processo.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { zerar, pular } = require('./ajuda-banco');
const { subir, cookieDe } = require('./ajuda-servidor');

const SEM_CODIGO = 'Para criar a conta, informe o código de 6 números enviado para o seu WhatsApp.';
const MUITOS = 'Muitos pedidos de código agora. Tente novamente em alguns minutos.';

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('cadastro com código e "Meus pedidos" desde a criação da conta', { skip: pular }, async (t) => {
  const db = await zerar();
  await require('../src/loja').carregar();
  const whatsapp = require('../src/whatsapp');
  const enviadas = []; // { numero, texto, opcoes }
  let fora = false;
  const enviarDeVerdade = whatsapp.enviarTexto;
  whatsapp.enviarTexto = async (numero, texto, opcoes) => {
    if (fora) throw Object.assign(new Error('O WhatsApp da loja está desconectado.'), { status: 409 });
    enviadas.push({ numero, texto, opcoes });
  };
  /* Celulares de teste: 1196666xxxx */
  const TEL = {
    semCodigo: '11966660001', errado: '11966660002', novo: '11966660003', balcao: '11966660004', loja: '11966660005', fora: '11966660006', simulado: '11966660007',
  };
  TEL.frente = '11966660008';
  const LIMITE = Array.from({ length: 6 }, (_, i) => `1196666${String(1100 + i)}`);
  const REDE = Array.from({ length: 11 }, (_, i) => `1196666${String(1200 + i)}`); // R4: contas novas na mesma rede
  const TODOS = [...Object.values(TEL), ...LIMITE, ...REDE];
  await db.query('DELETE FROM clientes WHERE telefone = ANY($1)', [TODOS]);
  const sv = await subir(db);
  t.after(async () => {
    await sv.fechar();
    whatsapp.enviarTexto = enviarDeVerdade;
    await db.query('DELETE FROM avaliacoes WHERE telefone = ANY($1)', [TODOS]);
    await db.query('DELETE FROM clientes WHERE telefone = ANY($1)', [TODOS]);
  });

  /* Cada parte do teste usa a sua rede e o seu aparelho (os limites contam por eles) */
  const rede = (n) => ({ 'X-Forwarded-For': `198.51.100.${n}`, 'X-Dispositivo': `cad-aparelho-${n}` });
  const pedirCodigo = (telefone, n, rota = 'cadastro') => sv.chamar('POST', `/api/cliente/${rota}/codigo`, { corpo: { telefone }, headers: rede(n) });
  const entrar = (corpo, n) => sv.chamar('POST', '/api/cliente/entrar', { corpo, headers: rede(n) });
  const codigoDe = (tel) => enviadas.filter((e) => e.numero === tel).at(-1)?.texto.match(/\*(\d{6})\*/)[1];
  const existe = async (tel) => (await db.query('SELECT 1 FROM clientes WHERE telefone = $1', [tel])).rows.length > 0;
  const meus = async (cookie) => {
    const r = await sv.chamar('GET', '/api/estado?tela=cliente', { cookie });
    assert.equal(r.status, 200);
    return r.json;
  };
  /* Pedido de balcão já entregue, feito "dias" atrás com o celular (como o Lançar pedido ou a Frente gravam) */
  const pedido = async (tel, dias) => (await db.query(
    `INSERT INTO pedidos (modo, status, telefone, dados, total, criado_em) VALUES ('balcao', 'concluido', $1, $2, 25, now() - make_interval(days => $3)) RETURNING num`,
    [tel, { modo: 'balcao', cliente: 'Cliente Cadastro', retirada: true, entregueEm: Date.now(), itens: [[1, 1, 25, null, null, 'Lanche']] }, dias])).rows[0].num;
  /* Mesa paga com uma rodada pedida pelo QR com o celular, "dias" atrás */
  const mesaPaga = async (tel, dias, numero) => {
    const hora = Date.now() - dias * 86400000;
    await db.query(`INSERT INTO comandas (mesa, aberta, numero, dados, total, aberta_em, fechada_em) VALUES (3, false, $1, $2, 20, now(), now())`,
      [numero, { mesa: 3, nome: 'Cliente Cadastro', abertaEm: hora, fechadaEm: Date.now(), pediuConta: false, abertaPor: 'qr',
        rodadas: [{ hora, por: 'qr', nome: 'Cliente Cadastro', telefone: tel, status: 'servido', itens: [{ id: 1, nome: 'Lanche', qtd: 1, preco: 20 }] }] }]);
    return numero;
  };

  await t.test('sem código: recusado e nada é criado', async () => {
    const r = await entrar({ telefone: TEL.semCodigo, nome: 'Sem Código', senha: 'abcd1234' }, 1);
    assert.equal(r.status, 400);
    assert.equal(r.json.error, SEM_CODIGO);
    const chute = await entrar({ telefone: TEL.semCodigo, nome: 'Sem Código', senha: 'abcd1234', codigo: '123456' }, 1);
    assert.equal(chute.status, 400, 'código que ninguém pediu');
    assert.equal(chute.json.error, 'O código expirou. Solicite um novo.');
    assert.equal(await existe(TEL.semCodigo), false);
    assert.equal(enviadas.length, 0);
  });

  await t.test('código errado: recusado; no 5º erro o código deixa de valer', async () => {
    const p = await pedirCodigo(TEL.errado, 2);
    assert.equal(p.status, 200);
    assert.equal(p.json.enviadoPara, '(11) 96666-0002');
    const msg = enviadas.at(-1);
    assert.equal(msg.numero, TEL.errado);
    assert.match(msg.texto, /seu código para confirmar o cadastro é \*\d{6}\*\. Não compartilhe com ninguém\./);
    assert.equal(msg.opcoes?.segredos, undefined, 'o código não é segredo do log: no WHATSAPP_SIMULAR ele aparece para o teste');
    assert.equal(msg.opcoes?.guardar, false, 'o código não fica guardado no registro das mensagens (wa_envios)');
    /* Pedir outro em menos de 45 s: recusado, como o código de senha */
    const repetido = await pedirCodigo(TEL.errado, 2);
    assert.equal(repetido.status, 429);
    assert.match(repetido.json.error, /Aguarde alguns segundos/);
    const certo = codigoDe(TEL.errado);
    const errado = certo === '000000' ? '111111' : '000000';
    for (let i = 1; i <= 4; i++) {
      const r = await entrar({ telefone: TEL.errado, nome: 'Código Errado', senha: 'abcd1234', codigo: errado }, 2);
      assert.equal(r.status, 400, `erro ${i}`);
      assert.equal(r.json.error, 'Código incorreto. Confira a mensagem no WhatsApp.');
    }
    const quinto = await entrar({ telefone: TEL.errado, nome: 'Código Errado', senha: 'abcd1234', codigo: errado }, 2);
    assert.equal(quinto.status, 429);
    assert.equal(quinto.json.error, 'Código incorreto várias vezes. Solicite um novo.');
    const depois = await entrar({ telefone: TEL.errado, nome: 'Código Errado', senha: 'abcd1234', codigo: certo }, 2);
    assert.equal(depois.status, 400, 'o código certo já não vale');
    assert.equal(depois.json.error, 'O código expirou. Solicite um novo.');
    assert.equal(await existe(TEL.errado), false);
  });

  await t.test('código certo: cria a conta; nome ou senha fora da regra não gastam o código', async () => {
    assert.equal((await pedirCodigo(TEL.novo, 3)).status, 200);
    const codigo = codigoDe(TEL.novo);
    const semNome = await entrar({ telefone: TEL.novo, nome: '', senha: 'abcd1234', codigo }, 3);
    assert.equal(semNome.status, 400);
    assert.equal(semNome.json.error, 'Digite seu nome.');
    const curta = await entrar({ telefone: TEL.novo, nome: 'Conta Nova', senha: '12', codigo }, 3);
    assert.equal(curta.status, 400);
    const r = await entrar({ telefone: TEL.novo, nome: 'Conta Nova', senha: 'abcd1234', codigo }, 3);
    assert.equal(r.status, 200);
    assert.equal(r.json.novo, true);
    assert.equal(r.json.cliente.nome, 'Conta Nova');
    assert.ok(cookieDe(r.setCookie).includes('fomito_cliente='), 'já entra');
    const { rows: [c] } = await db.query('SELECT conta_desde, criado_em FROM clientes WHERE telefone = $1', [TEL.novo]);
    assert.ok(c.conta_desde && Math.abs(c.conta_desde - Date.now()) < 60000, 'a conta vale desde agora');
    /* Com cadastro: não há código de cadastro novo; quem tem a senha só entra */
    const ja = await pedirCodigo(TEL.novo, 3);
    assert.equal(ja.status, 409);
    assert.equal(ja.json.error, 'Este celular já tem cadastro. Informe a sua senha para entrar.');
    assert.equal((await entrar({ telefone: TEL.novo, senha: 'abcd1234' }, 3)).status, 200);
  });

  await t.test('"Meus pedidos" da conta nova não mostra o pedido antigo do mesmo celular, nem deixa avaliá-lo', async () => {
    /* Antes da conta: um pedido de balcão e uma mesa paga com este celular */
    const antigo = await pedido(TEL.balcao, 2);
    const mesaAntiga = await mesaPaga(TEL.balcao, 2, 9701);
    assert.equal((await pedirCodigo(TEL.balcao, 4)).status, 200);
    const r = await entrar({ telefone: TEL.balcao, nome: 'Outra Pessoa', senha: 'abcd1234', codigo: codigoDe(TEL.balcao) }, 4);
    assert.equal(r.status, 200);
    const cookie = cookieDe(r.setCookie);
    /* Depois da conta: um pedido novo e uma mesa nova */
    const novo = await pedido(TEL.balcao, 0);
    const mesaNova = await mesaPaga(TEL.balcao, 0, 9702);
    const e = await meus(cookie);
    assert.deepEqual(e.pedidos.map((p) => p.num), [novo], 'só o pedido feito depois de criar a conta');
    assert.deepEqual(e.comandas.fechadas.map((f) => f.numero), [mesaNova], 'só a mesa paga depois de criar a conta');
    assert.ok(e.comandas.fechadas[0].rodadas[0].minha);
    /* Avaliar: o antigo é recusado como "não é da sua conta"; o novo passa */
    const avAntigo = await sv.chamar('POST', `/api/avaliacoes/${antigo}`, { corpo: { nota: 1 }, cookie, headers: rede(4) });
    assert.equal(avAntigo.status, 403);
    assert.equal(avAntigo.json.error, 'Este pedido não é da sua conta.');
    const avMesa = await sv.chamar('POST', `/api/avaliacoes/comanda/${mesaAntiga}`, { corpo: { nota: 1 }, cookie, headers: rede(4) });
    assert.equal(avMesa.status, 403);
    assert.equal(avMesa.json.error, 'Esta comanda não é da sua conta.');
    assert.equal((await sv.chamar('POST', `/api/avaliacoes/${novo}`, { corpo: { nota: 5 }, cookie, headers: rede(4) })).status, 200);
    assert.equal((await sv.chamar('POST', `/api/avaliacoes/comanda/${mesaNova}`, { corpo: { nota: 5 }, cookie, headers: rede(4) })).status, 200);
    /* A equipe continua vendo o histórico todo do celular no painel */
    const { rows } = await db.query('SELECT num FROM pedidos WHERE telefone = $1', [TEL.balcao]);
    assert.equal(rows.length, 2);
  });

  await t.test('1º acesso por código (cadastro da loja sem senha): o histórico aparece inteiro; "esqueci a senha" não muda nada', async () => {
    await db.query("INSERT INTO clientes (telefone, nome) VALUES ($1, 'Cliente da Loja')", [TEL.loja]); // como a mesa e o balcão criam
    const antigo = await pedido(TEL.loja, 5);
    const conferir = await sv.chamar('POST', '/api/cliente/conferir', { corpo: { telefone: TEL.loja }, headers: rede(5) });
    assert.deepEqual(conferir.json, { cadastrado: true, nome: 'Cliente', temSenha: false });
    /* O código de cadastro novo não serve para quem já tem cadastro: vai pelo 1º acesso */
    const errado = await pedirCodigo(TEL.loja, 5);
    assert.equal(errado.status, 409);
    assert.equal(errado.json.error, 'Este celular já tem cadastro na loja. Crie a sua senha com o código de primeiro acesso.');
    assert.equal((await pedirCodigo(TEL.loja, 5, 'senha')).status, 200);
    assert.match(enviadas.at(-1).texto, /seu código para criar a senha é \*\d{6}\*/);
    const r = await sv.chamar('POST', '/api/cliente/senha', { corpo: { telefone: TEL.loja, codigo: codigoDe(TEL.loja), senha: 'abcd1234' }, headers: rede(5) });
    assert.equal(r.status, 200);
    const { rows: [c] } = await db.query('SELECT conta_desde FROM clientes WHERE telefone = $1', [TEL.loja]);
    assert.equal(c.conta_desde, null, 'o código provou o celular: o histórico todo');
    assert.deepEqual((await meus(cookieDe(r.setCookie))).pedidos.map((p) => p.num), [antigo]);
    /* "Esqueci a senha" numa conta criada pelo cardápio: a conta continua valendo desde a criação */
    const { rows: [antes] } = await db.query('SELECT conta_desde FROM clientes WHERE telefone = $1', [TEL.novo]);
    assert.equal((await pedirCodigo(TEL.novo, 6, 'senha')).status, 200);
    const esqueci = await sv.chamar('POST', '/api/cliente/senha', { corpo: { telefone: TEL.novo, codigo: codigoDe(TEL.novo), senha: 'nova1234' }, headers: rede(6) });
    assert.equal(esqueci.status, 200);
    const { rows: [depois] } = await db.query('SELECT conta_desde FROM clientes WHERE telefone = $1', [TEL.novo]);
    assert.deepEqual(depois.conta_desde, antes.conta_desde);
  });

  await t.test('WhatsApp fora do ar: 503, nada é guardado e o celular pede de novo em seguida', async () => {
    fora = true;
    const r = await pedirCodigo(TEL.fora, 7);
    fora = false;
    assert.equal(r.status, 503);
    const denovo = await pedirCodigo(TEL.fora, 7);
    assert.equal(denovo.status, 200, 'sem a espera de 45 s: o envio anterior não aconteceu');
  });

  await t.test('M4: o código do cadastro conta no mesmo limite (5 por aparelho na hora)', async () => {
    for (let i = 0; i < 5; i++) assert.equal((await pedirCodigo(LIMITE[i], 8)).status, 200, `código ${i + 1}`);
    const sexto = await pedirCodigo(LIMITE[5], 8);
    assert.equal(sexto.status, 429);
    assert.equal(sexto.json.error, MUITOS);
  });

  await t.test('R1: cadastro feito pela loja ("Cadastrar este cliente?" da Frente) vê a venda de antes do cadastro', async () => {
    /* Venda da Frente com o celular sem cadastro; depois a loja cadastra (a mesma função do "Novo cliente") */
    const { rows: [v] } = await db.query(
      `INSERT INTO pedidos (modo, status, telefone, dados, total, criado_em) VALUES ('balcao', 'concluido', $1, $2, 18, now() - interval '1 hour') RETURNING num`,
      [TEL.frente, { modo: 'balcao', origem: 'frente', cliente: 'Cliente Frente', itens: [[1, 1, 18, null, null, 'Lanche']] }]);
    const feito = await require('../src/servicos').criarClientePelaLoja({ telefone: TEL.frente, nome: 'Cliente Frente', senha: 'frente123' }, { link: 'http://loja.teste/' });
    assert.equal(feito.whatsapp, 'enviado');
    const { rows: [c] } = await db.query('SELECT conta_desde FROM clientes WHERE telefone = $1', [TEL.frente]);
    assert.equal(c.conta_desde, null, 'a loja atestou a pessoa: o histórico todo');
    const r = await entrar({ telefone: TEL.frente, senha: 'frente123' }, 9);
    assert.equal(r.status, 200);
    assert.deepEqual((await meus(cookieDe(r.setCookie))).pedidos.map((p) => p.num), [v.num], 'a venda da Frente aparece em "Meus pedidos"');
  });

  await t.test('R4: o limite de 10 contas novas por rede conta só a conta criada; rede cheia não gasta o código', async () => {
    const ip = '198.51.100.120';
    const daRede = (aparelho) => ({ 'X-Forwarded-For': ip, 'X-Dispositivo': `cad-r4-${aparelho}` });
    /* 12 tentativas sem conta criada (código que ninguém pediu): antes, cada uma gastava a vaga da rede */
    for (let i = 0; i < 12; i++) {
      const r = await sv.chamar('POST', '/api/cliente/entrar', { corpo: { telefone: REDE[10], nome: 'Tentativa', senha: 'abcd1234', codigo: '123456' }, headers: daRede(`erro-${i}`) });
      assert.equal(r.status, 400, `tentativa ${i + 1}`);
    }
    /* 10 contas criadas na mesma rede passam; a 11ª é recusada antes de conferir o código */
    for (let i = 0; i <= 10; i++) {
      const p = await sv.chamar('POST', '/api/cliente/cadastro/codigo', { corpo: { telefone: REDE[i] }, headers: daRede(`conta-${i}`) });
      assert.equal(p.status, 200, `código ${i + 1}`);
    }
    for (let i = 0; i < 10; i++) {
      const r = await sv.chamar('POST', '/api/cliente/entrar', { corpo: { telefone: REDE[i], nome: `Conta Rede ${i}`, senha: 'abcd1234', codigo: codigoDe(REDE[i]) }, headers: daRede(`conta-${i}`) });
      assert.equal(r.status, 200, `conta ${i + 1}`);
    }
    const corpo = { telefone: REDE[10], nome: 'Conta Rede 10', senha: 'abcd1234', codigo: codigoDe(REDE[10]) };
    const cheia = await sv.chamar('POST', '/api/cliente/entrar', { corpo, headers: daRede('conta-10') });
    assert.equal(cheia.status, 429);
    assert.equal(cheia.json.error, 'Limite de cadastros novos nesta rede atingido. Aguarde alguns minutos e tente novamente.');
    assert.equal(await existe(REDE[10]), false);
    /* O código não foi gasto: de outra rede, a mesma pessoa cria a conta com ele */
    assert.equal((await sv.chamar('POST', '/api/cliente/entrar', { corpo, headers: rede(11) })).status, 200);
  });

  await t.test('R3: a tela segue para o passo do código quando o código anterior ainda vale (429 dos 45 s)', () => {
    const tela = fs.readFileSync(path.join(__dirname, '..', 'public', 'cliente', 'cliente.js'), 'utf8');
    assert.match(tela, /if \(err\.status !== 429 \|\| !\/Aguarde alguns segundos\/\.test\(err\.message \|\| ""\)\) throw err;/);
    assert.match(tela, /if \(!quem\.cadastrado\) \{ await mandarOuSeguir\(\); return irPasso\("novo"\); \}/);
    assert.match(tela, /\/\* Cliente antigo sem senha: cria a senha com o código no WhatsApp dele \*\/\s+await mandarOuSeguir\(\);\s+return irPasso\("codigo"\);/);
  });

  await t.test('WHATSAPP_SIMULAR=1: o código do cadastro aparece no log, com o celular mascarado', () => {
    const { execFileSync } = require('child_process');
    const roteiro = `
      require('./test/ajuda-banco');
      (async () => {
        await require('./src/loja').carregar();
        await require('./src/servicos').pedirCodigoCadastro('${TEL.simulado}', { ip: '198.51.100.90', aparelho: 'cad-simulado' });
        await require('./src/db').pool.end();
      })().then(() => process.exit(0), (e) => { console.error(e.message); process.exit(1); });`;
    const saida = execFileSync(process.execPath, ['-e', roteiro], {
      /* Sem o DATABASE_URL (que aqui já é o de teste): o ajuda-banco do processo filho o preenche com o DATABASE_URL_TESTE */
      cwd: path.join(__dirname, '..'), env: { ...process.env, DATABASE_URL: '', WHATSAPP_SIMULAR: '1' }, encoding: 'utf8', timeout: 30000,
    });
    const linha = saida.split('\n').find((l) => l.startsWith('[WhatsApp simulado]'));
    assert.ok(linha, 'a mensagem foi para o log');
    assert.match(linha, /seu código para confirmar o cadastro é \*\d{6}\*/);
    assert.ok(!linha.includes(TEL.simulado), 'o celular não aparece inteiro');
  });
});

test('cadastros que já existiam: a conta vale desde a data em que foi criada (migração de uma vez)', { skip: pular }, async (t) => {
  const db = await zerar();
  const TEL = '11966660099';
  t.after(() => db.query('DELETE FROM clientes WHERE telefone = $1', [TEL]));
  const schema = fs.readFileSync(path.join(__dirname, '..', 'src', 'schema.sql'), 'utf8');
  await db.query('DELETE FROM clientes WHERE telefone = $1', [TEL]);
  /* Como o banco antes deste lote: sem a coluna */
  await db.query('ALTER TABLE clientes DROP COLUMN IF EXISTS conta_desde');
  await db.query("INSERT INTO clientes (telefone, nome, senha_hash, criado_em) VALUES ($1, 'Conta Antiga', 'x', now() - interval '40 days')", [TEL]);
  await db.query(schema);
  const ler = async () => (await db.query('SELECT conta_desde, criado_em FROM clientes WHERE telefone = $1', [TEL])).rows[0];
  const c = await ler();
  assert.deepEqual(c.conta_desde, c.criado_em, 'vale desde a criação, não desde a migração');
  /* Rodar o schema de novo (cada subida do servidor) não mexe em nada: nem num 1º acesso que já esvaziou a data */
  await db.query('UPDATE clientes SET conta_desde = NULL WHERE telefone = $1', [TEL]);
  await db.query(schema);
  assert.equal((await ler()).conta_desde, null);
  /* Cadastro novo depois da migração: a data de agora (o padrão da coluna) */
  await db.query("INSERT INTO clientes (telefone, nome) VALUES ('11966660098', 'Nova') ON CONFLICT DO NOTHING");
  const { rows: [n] } = await db.query("SELECT conta_desde FROM clientes WHERE telefone = '11966660098'");
  assert.ok(n.conta_desde && Math.abs(n.conta_desde - Date.now()) < 60000);
  await db.query("DELETE FROM clientes WHERE telefone = '11966660098'");
});
