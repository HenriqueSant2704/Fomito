// Etapa 4 · Permissões · lote 3: teto de desconto.
//   • regras.podeAjustar(quem): garçom e motoboy nunca; administrador sempre (sem teto); os demais pela chave pedidos.desconto.
//   • regras.conferirTeto(quem, total, cobrado): o desconto até o teto em % da pessoa (ou do perfil). Acréscimo sem teto em %,
//     mas com o limite de R$ 200 para todos (inclusive o administrador).
//   • O teto vale nos caminhos: venderNaFrente, pagarPedido, avancarPedido, concluirEntrega, criarPedido (pago antes),
//     fecharComanda, ajustarPedido (valor e %), corrigirMovimento (sobre a parte) e receberConvenio.
//   • A tela (ajuste-valor.js): o bloco aparece pela permissão e mostra "Seu limite: até 10% (R$ 4,50)".
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const jwt = require('jsonwebtoken');
const { zerar, pular, abrirGaveta, pagamentosAbertos } = require('./ajuda-banco');
const catalogo = require('../public/compartilhado/js/permissoes.js');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

/* Pessoas (como o lerSessao monta req.usuario) */
const GERENTE = { nome: 'Gil', usuario: 'gil', perfil: 'atendente', perfilId: 90, permissoes: [...catalogo.CHAVES], teto: 10 };
const SEM_TETO = { nome: 'Rui', usuario: 'rui', perfil: 'atendente', perfilId: 91, permissoes: ['tela.pedidos', 'pedidos.desconto'], teto: null };
const ATENDENTE = { nome: 'Ana', usuario: 'ana', perfil: 'atendente', perfilId: 92, permissoes: catalogo.padraoDoAtendente(false), teto: null };
const DONO = { nome: 'Dono', usuario: 'dono', perfil: 'admin', perfilId: null, permissoes: [...catalogo.CHAVES], teto: null };
const LIMITE = (onde = 'neste pedido') => new RegExp(`passa do seu limite de 10% \\(até R\\$\\s4,50 ${onde}\\)\\. Chame quem tem permissão\\.`);

test('regras: quem pode ajustar e o teto (valor, % e outro valor)', () => {
  const { podeAjustar, conferirTeto, conferirAjuste, limiteDe } = require('../src/regras');
  /* Quem pode */
  assert.equal(podeAjustar(DONO), true);
  assert.equal(podeAjustar('admin'), true, 'quem ainda chama com o texto do tipo');
  assert.equal(podeAjustar(GERENTE), true);
  assert.equal(podeAjustar(ATENDENTE), false, 'o atendente de hoje não dá desconto');
  assert.equal(podeAjustar('atendente'), false);
  assert.equal(podeAjustar({ perfil: 'atendente' }), false, 'sem perfil: o padrão de hoje');
  for (const perfil of ['garcom', 'motoboy']) assert.equal(podeAjustar({ perfil, permissoes: catalogo.CHAVES, teto: 50 }), false, `${perfil} nunca`);
  assert.equal(podeAjustar(null), false);

  /* Teto: 10% de R$ 45,00 = R$ 4,50 */
  conferirTeto(GERENTE, 45, 40.5); // exatamente o limite
  assert.throws(() => conferirTeto(GERENTE, 45, 40.49), (e) => e.status === 403 && LIMITE().test(e.message), 'um centavo a mais');
  assert.throws(() => conferirTeto(GERENTE, 45, 40, 'nesta conta'), (e) => LIMITE('nesta conta').test(e.message));
  conferirTeto(GERENTE, 45, 60); // acréscimo: sem teto em %
  conferirTeto(DONO, 45, 1); // administrador: sem teto
  conferirTeto(SEM_TETO, 45, 1); // a permissão sem teto definido: sem limite em %
  assert.throws(() => conferirTeto({ ...GERENTE, teto: 12.5 }, 40, 34.99), (e) => /limite de 12,5% \(até R\$\s5,00/.test(e.message));
  assert.deepEqual(limiteDe(GERENTE, 45), { teto: 10, maximo: 4.5 });
  assert.equal(limiteDe(DONO, 45), null);
  /* % com arredondamento: 10% de 33,35 = 3,335 → 3,34 (igual ao desconto em % do pedido) */
  conferirTeto(GERENTE, 33.35, 33.35 - 3.34);

  /* Outro valor (conferirAjuste): a ordem é permissão, R$ 200 a mais, motivo... e o teto */
  const motivo = 'Cliente da casa';
  assert.equal(conferirAjuste(45, { cobrado: 40.5, motivo }, 'Gil', GERENTE).diferenca, -4.5);
  assert.throws(() => conferirAjuste(45, { cobrado: 40.49, motivo }, 'Gil', GERENTE), (e) => e.status === 403 && LIMITE().test(e.message));
  assert.throws(() => conferirAjuste(45, { cobrado: 40, motivo }, 'Ana', ATENDENTE), (e) => e.status === 403 && /não permite dar desconto/.test(e.message));
  assert.throws(() => conferirAjuste(45, { cobrado: 246, motivo }, 'Gil', GERENTE), (e) => e.status === 400 && /R\$ 200/.test(e.message), 'acréscimo: R$ 200 para todos');
  assert.throws(() => conferirAjuste(45, { cobrado: 246, motivo }, 'Dono', DONO), (e) => e.status === 400, 'inclusive o administrador');
  assert.equal(conferirAjuste(45, { cobrado: 50, motivo }, 'Gil', GERENTE).diferenca, 5, 'acréscimo dentro dos R$ 200');
  assert.equal(conferirAjuste(45, { cobrado: 5, motivo }, 'Dono', DONO).diferenca, -40);
});

test('tela: o bloco "Cobrar outro valor" segue a permissão e mostra o limite', () => {
  const codigo = fs.readFileSync(path.join(__dirname, '..', 'public', 'compartilhado', 'js', 'ajuste-valor.js'), 'utf8');
  const tela = (sessao) => {
    const ctx = { Fomito: { estado: { sessao }, valor: (t) => Number(String(t).replace(',', '.')) }, icone: () => '' };
    vm.runInNewContext(codigo, ctx);
    return ctx.Fomito.ajusteValor;
  };
  assert.equal(tela({ perfil: 'admin', permissoes: catalogo.CHAVES }).permitido(), true);
  assert.equal(tela({ perfil: 'atendente', permissoes: catalogo.padraoDoAtendente(false) }).permitido(), false);
  assert.equal(tela({ perfil: 'garcom', permissoes: catalogo.CHAVES }).permitido(), false);
  assert.equal(tela({ perfil: 'motoboy', permissoes: catalogo.CHAVES }).permitido(), false);
  const g = tela({ perfil: 'atendente', permissoes: catalogo.CHAVES, teto: 10 });
  assert.equal(g.permitido(), true);
  assert.match(g.textoLimite(45), /^Seu limite: até 10% \(R\$\s4,50\)$/);
  assert.match(g.html({ aberto: true, cobrado: '', motivo: '' }, 45), /Seu limite: até 10%/);
  assert.equal(g.problema({ aberto: true, cobrado: '40,50', motivo: 'Cliente da casa' }, 45), null);
  assert.match(g.problema({ aberto: true, cobrado: '40,49', motivo: 'Cliente da casa' }, 45), /passa do seu limite de 10%/);
  assert.equal(g.problema({ aberto: true, cobrado: '60', motivo: 'Gorjeta' }, 45), null, 'acréscimo sem teto em %');
  assert.equal(tela({ perfil: 'admin', permissoes: catalogo.CHAVES }).textoLimite(45), '', 'administrador: sem limite');
  assert.equal(tela({ perfil: 'admin' }).html({ aberto: false }, 45) !== '', true);
  assert.equal(tela({ perfil: 'atendente', permissoes: [] }).html({ aberto: false }, 45), '', 'sem a permissão, o bloco nem aparece');
});

test('teto em todos os caminhos do servidor', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const { prepararFrente, chave, cent, reais } = require('./ajuda-frente');
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  const motivo = 'Cliente da casa';
  const pedido = async (modo, status, dados = {}, total = 45) => (await db.query(
    'INSERT INTO pedidos (modo, status, telefone, dados, total) VALUES ($1, $2, $3, $4, $5) RETURNING num',
    [modo, status, dados.telefone || null, { modo, cliente: 'João', taxa: 0, itens: [], pag: 'pix', ...dados }, total])).rows[0].num;
  const { bebida, restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  await abrirGaveta(s, 0, { por: 'Ana' });

  await t.test('ajustarPedido (desconto em valor e em %): até o teto; acréscimo até R$ 200', async () => {
    const num = await pedido('entrega', 'novo');
    const ajustar = (corpo, quem) => s.ajustarPedido(num, { motivo, ...corpo }, quem.nome, quem.perfil, quem);
    await vaiFalhar(() => ajustar({ tipo: 'desconto', modo: 'valor', valor: 1 }, ATENDENTE), 403, /não permite dar desconto/);
    await vaiFalhar(() => ajustar({ tipo: 'desconto', modo: 'valor', valor: 4.51 }, GERENTE), 403, LIMITE());
    await vaiFalhar(() => ajustar({ tipo: 'desconto', modo: 'percentual', valor: 11 }, GERENTE), 403, LIMITE());
    assert.equal((await ajustar({ tipo: 'desconto', modo: 'valor', valor: 4.5 }, GERENTE)).ajustePedido.valor, 4.5);
    assert.equal((await ajustar({ tipo: 'desconto', modo: 'percentual', valor: 10 }, GERENTE)).ajustePedido.valor, 4.5);
    assert.equal((await ajustar({ tipo: 'acrescimo', modo: 'valor', valor: 150 }, GERENTE)).ajustePedido.valor, 150, 'acréscimo sem teto em %');
    await vaiFalhar(() => ajustar({ tipo: 'acrescimo', modo: 'valor', valor: 201 }, GERENTE), 400, /R\$ 200/);
    assert.equal((await ajustar({ tipo: 'desconto', modo: 'valor', valor: 30 }, SEM_TETO)).ajustePedido.valor, 30, 'sem teto definido');
    assert.equal((await ajustar({ tipo: 'desconto', modo: 'percentual', valor: 90 }, DONO)).ajustePedido.valor, 40.5, 'administrador sem teto');
    /* Quem ainda chama com o texto do tipo continua como antes */
    await vaiFalhar(() => s.ajustarPedido(num, { tipo: 'desconto', modo: 'valor', valor: 1, motivo }, 'Ana', 'atendente'), 403, /não permite dar desconto/);
  });

  await t.test('pagarPedido (outro valor): até o teto', async () => {
    const num = await pedido('entrega', 'preparo');
    const pagar = (cobrado, quem) => s.pagarPedido(num, { forma: 'pix', esperado: 45, ajuste: { cobrado, motivo } }, quem.nome, quem.perfil, quem);
    await vaiFalhar(() => pagar(40, ATENDENTE), 403, /não permite dar desconto/);
    await vaiFalhar(() => pagar(40.49, GERENTE), 403, LIMITE());
    const p = await pagar(40.5, GERENTE);
    assert.equal(p.ajusteValor.cobrado, 40.5);
  });

  await t.test('avancarPedido (retirada): até o teto', async () => {
    const num = await pedido('local', 'pronto');
    const retirar = (cobrado, quem) => s.avancarPedido(num, { de: 'pronto', forma: 'pix', esperado: 45, ajuste: { cobrado, motivo } }, quem.nome, quem.perfil, quem);
    await vaiFalhar(() => retirar(40.49, GERENTE), 403, LIMITE());
    await vaiFalhar(() => retirar(40, ATENDENTE), 403, /não permite dar desconto/);
    const p = await retirar(40.5, GERENTE);
    assert.equal(p.status, 'concluido');
  });

  await t.test('concluirEntrega: o motoboy nunca; o administrador sem teto', async () => {
    const num = await pedido('entrega', 'rota', { motoboy: 'Leo' });
    await vaiFalhar(() => s.concluirEntrega(num, { forma: 'pix', ajuste: { cobrado: 44, motivo } }, 'Leo', 'motoboy', { nome: 'Leo', perfil: 'motoboy', permissoes: [] }), 403, /não permite dar desconto/);
    const p = await s.concluirEntrega(num, { forma: 'pix', ajuste: { cobrado: 20, motivo } }, 'Dono', 'admin', DONO);
    assert.equal(p.ajusteValor.cobrado, 20);
  });

  await t.test('criarPedido com "Já foi pago": até o teto', async () => {
    const itens = [{ id: bebida.id, qtd: 3 }];
    const total = reais(3 * cent(bebida.preco));
    const max = Math.round(total * 10) / 100;
    const criar = (cobrado, quem) => s.criarPedido({ modo: 'local', painel: true, itens, cliente: 'Zé', pagoAntes: { forma: 'pix', esperado: total, ajuste: { cobrado, motivo } } },
      { equipe: true, por: quem.nome, perfil: quem.perfil, usuario: quem });
    await vaiFalhar(() => criar(reais(cent(total) - cent(max) - 1), GERENTE), 403, /passa do seu limite de 10%/);
    await vaiFalhar(() => criar(reais(cent(total) - 1), ATENDENTE), 403, /não permite dar desconto/);
    const p = await criar(reais(cent(total) - cent(max)), GERENTE);
    assert.ok(p.pagoAntes);
  });

  await t.test('fecharComanda: até o teto ("nesta conta"); o garçom nunca', async () => {
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES (6, $1, 45)', [{ mesa: 6, rodadas: [], abertaPor: 'equipe', abertaEm: Date.now() }]);
    const fechar = (cobrado, quem) => s.fecharComanda(6, { pagamentos: [{ forma: 'pix', valor: cobrado }], ajuste: { cobrado, motivo }, esperado: 45 }, quem.nome, quem.perfil, quem);
    await vaiFalhar(() => fechar(40, { nome: 'Leo', usuario: 'leo', perfil: 'garcom', permissoes: [] }), 403, /não permite dar desconto/);
    await vaiFalhar(() => fechar(40.49, GERENTE), 403, LIMITE('nesta conta'));
    const f = await fechar(40.5, GERENTE);
    assert.ok(f);
  });

  await t.test('venderNaFrente: até o teto', async () => {
    const itens = [{ id: bebida.id, qtd: 4 }];
    const total = reais(4 * cent(bebida.preco));
    const max = Math.round(total * 10) / 100;
    const vender = (cobrado, quem) => s.venderNaFrente({ chave: chave(), itens, esperado: total, ajuste: { cobrado, motivo }, pagamentos: [{ forma: 'pix', valor: cobrado }] }, quem.nome, quem.perfil, quem);
    await vaiFalhar(() => vender(reais(cent(total) - cent(max) - 1), GERENTE), 403, /passa do seu limite de 10%/);
    await vaiFalhar(() => vender(reais(cent(total) - 1), ATENDENTE), 403, /não permite dar desconto/);
    const p = await vender(reais(cent(total) - cent(max)), GERENTE);
    assert.ok(p.num);
  });

  /* Lote 6b: o teto vale sobre a venda inteira (o pedido), não sobre a parte (ver permissoes-lote6b) */
  await t.test('corrigirMovimento (valor da venda): até o teto, sobre o pedido', async () => {
    const num = await pedido('entrega', 'preparo');
    await s.pagarPedido(num, { forma: 'pix', esperado: 45 }, 'Ana', 'atendente', ATENDENTE);
    const pag = (await pagamentosAbertos(db)).find((m) => m.pedido === num);
    assert.ok(pag, 'o pagamento está no caixa aberto');
    await vaiFalhar(() => s.corrigirMovimento(pag.id, { valor: 44 }, { motivo }, 'Ana', 'atendente', ATENDENTE), 403, /não permite dar desconto/);
    await vaiFalhar(() => s.corrigirMovimento(pag.id, { valor: 40.49 }, { motivo }, 'Gil', 'atendente', GERENTE), 403, LIMITE('neste pedido'));
    await s.corrigirMovimento(pag.id, { valor: 40.5 }, { motivo }, 'Gil', 'atendente', GERENTE);
    /* O atendente continua corrigindo a forma sem mudar o valor */
    const depois = (await pagamentosAbertos(db)).find((m) => m.pedido === num);
    await s.corrigirMovimento(depois.id, { forma: 'credito' }, { motivo: 'Foi no crédito' }, 'Ana', 'atendente', ATENDENTE);
  });

  await t.test('receberConvenio (desconto no acerto): até o teto, sobre o que o cliente devia', async () => {
    const TEL = '11987654321';
    await s.definirConvenio(TEL, { ativo: true, cpf: '52998224725', limite: 0, diaFechamento: 10, empresa: 'Oficina', nome: 'Carlos' }, 'Dono');
    const num = await pedido('local', 'pronto', { cliente: 'Carlos', pag: 'convenio', telefone: TEL }, 40);
    await s.avancarPedido(num, { de: 'pronto' }, 'Dono', 'admin', DONO);
    const receber = (valor, quem) => s.receberConvenio(TEL, { valor, forma: 'pix', desconto: { motivo } }, quem.nome, quem.perfil, quem);
    await vaiFalhar(() => receber(39, ATENDENTE), 403, /não permite dar desconto/);
    await vaiFalhar(() => receber(35.99, GERENTE), 403, /passa do seu limite de 10% \(até R\$\s4,00 nesta conta\)/);
    await receber(36, GERENTE);
  });

  await t.test('pela rota de verdade: o teto vem do perfil da pessoa (lerSessao), e a pessoa vale sobre o perfil', async () => {
    const permissoes = require('../src/permissoes');
    await permissoes.preparar();
    const { rows: [gerente] } = await db.query("SELECT id FROM perfis WHERE nome = 'Gerente'");
    assert.ok(gerente, 'o perfil pronto Gerente (teto 10%)');
    const SUFIXO = String(Date.now()).slice(-6);
    const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil, perfil_id) VALUES ('Teste Gil', $1, 'x', 'atendente', $2) RETURNING id", [`gil_l3_${SUFIXO}`, gerente.id]);
    t.after(async () => {
      await db.query('DELETE FROM usuarios WHERE id = $1', [u.id]);
      /* Os outros arquivos usam o mesmo banco: sem perfis nem marcos no fim */
      await db.query("UPDATE usuarios SET perfil_id = NULL, permissoes_mais = '{}', permissoes_menos = '{}', teto_ajuste = NULL");
      await db.query('DELETE FROM perfis');
      await db.query('DELETE FROM caixa_marcos WHERE nome = ANY($1)', [[permissoes.MARCO, permissoes.MARCO_PRONTOS]]);
    });
    const express = require('express');
    const cookieParser = require('cookie-parser');
    const { lerSessao } = require('../src/auth');
    const app = express();
    app.use(express.json());
    app.use(cookieParser());
    app.use('/api', lerSessao(db), require('../src/rotas'));
    app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message }));
    const servidor = await new Promise((ok) => { const sv = app.listen(0, () => ok(sv)); });
    servidor.keepAliveTimeout = 1;
    t.after(() => new Promise((ok) => servidor.close(ok)));
    const cookie = `fomito_sessao=${jwt.sign({ id: u.id }, process.env.JWT_SECRET)}`;
    const ajustar = async (num, valor) => {
      const r = await fetch(`http://127.0.0.1:${servidor.address().port}/api/pedidos/${num}/ajuste`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: JSON.stringify({ tipo: 'desconto', modo: 'valor', valor, motivo }) });
      return { status: r.status, corpo: await r.json() };
    };
    const num = await pedido('entrega', 'novo');
    const passou = await ajustar(num, 4.51);
    assert.equal(passou.status, 403);
    assert.match(passou.corpo.error, LIMITE());
    assert.equal((await ajustar(num, 4.5)).status, 200);
    /* Teto só desta pessoa (5%): vale sobre o do perfil, na próxima requisição */
    await db.query('UPDATE usuarios SET teto_ajuste = 5 WHERE id = $1', [u.id]);
    const cinco = await ajustar(num, 4.5);
    assert.equal(cinco.status, 403);
    assert.match(cinco.corpo.error, /limite de 5% \(até R\$\s2,25 neste pedido\)/);
    assert.equal((await ajustar(num, 2.25)).status, 200);
  });
});
