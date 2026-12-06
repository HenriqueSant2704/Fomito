// Etapa 5 · lote 10a: as rotas e as telas da Etapa 5 sob as permissões da Etapa 4 (rotas de verdade, com sessão).
//   • quem tem "Configurações" sem ser administrador edita o serviço da mesa e a entrega; as formas e o modo da taxa,
//     só o administrador (lote 10b, revisão final; a confirmar com o dono); quem não tem recebe 403 (rota e serviço);
//   • o perfil Caixa (sem "Ver saldos") não vê o "A receber" com valores nem as taxas descontadas do caixa;
//   • o teto do desconto vale na conta da mesa com o serviço (Frente de caixa: fecharComanda), sobre consumo + serviço.
const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');
const catalogo = require('../public/compartilhado/js/permissoes.js');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const SUFIXO = String(Date.now()).slice(-6);

test('lote 10a: Etapa 5 sob as permissões', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  const permissoes = require('../src/permissoes');
  const formas = require('../src/formas');
  const s = require('../src/servicos');
  await loja.carregar();
  const configAntes = structuredClone(loja.obter().config);
  const entregaAntes = { taxaEntrega: loja.obter().cardapio.lanchonete.taxaEntrega, tempoEntrega: loja.obter().cardapio.lanchonete.tempoEntrega };

  const criados = [];
  const limpar = async () => {
    await db.query("UPDATE usuarios SET perfil_id = NULL, permissoes_mais = '{}', permissoes_menos = '{}', teto_ajuste = NULL");
    await db.query('DELETE FROM perfis');
    await db.query('DELETE FROM caixa_marcos WHERE nome = ANY($1)', [[permissoes.MARCO, permissoes.MARCO_PRONTOS]]);
  };
  await limpar();
  t.after(async () => {
    if (criados.length) await db.query('DELETE FROM usuarios WHERE id = ANY($1)', [criados]);
    await limpar();
    await loja.salvarConfigCompleta(configAntes); // config antes do cardápio (a entrega), como nos outros testes
    await loja.salvarEntrega(entregaAntes);
  });

  const express = require('express');
  const cookieParser = require('cookie-parser');
  const { lerSessao } = require('../src/auth');
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', lerSessao(db), require('../src/rotas'));
  app.use((err, req, res, _next) => res.status(err.status || 500).json({ error: err.message }));
  const servidor = await new Promise((ok) => { const sv = app.listen(0, () => ok(sv)); });
  servidor.keepAliveTimeout = 1;
  t.after(() => new Promise((ok) => servidor.close(ok)));
  const base = `http://127.0.0.1:${servidor.address().port}/api`;

  const perfil = async (nome, lista, teto = null) => {
    const { rows: [p] } = await db.query('INSERT INTO perfis (nome, permissoes, teto_ajuste) VALUES ($1, $2, $3) RETURNING id', [`${nome} ${SUFIXO}`, catalogo.limpar(lista), teto]);
    return p.id;
  };
  const pessoa = async (tipo, perfilId = null) => {
    const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil, perfil_id) VALUES ($1, $2, 'x', $3, $4) RETURNING id",
      [`Teste ${tipo} ${criados.length}`, `${tipo.slice(0, 4)}_e5_${SUFIXO}_${criados.length}`, tipo, perfilId]);
    criados.push(u.id);
    return `fomito_sessao=${jwt.sign({ id: u.id }, process.env.JWT_SECRET)}`;
  };
  const chamar = async (metodo, url, cookie, corpo) => {
    const r = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    return { status: r.status, corpo: await r.json().catch(() => ({})) };
  };

  await permissoes.preparar(); // o perfil "Atendente" (o padrão de hoje, sem Configurações) e os prontos (Gerente, Caixa)
  const { rows: [sistema] } = await db.query("SELECT id FROM perfis WHERE sistema = 'atendente'");
  const { rows: [pCaixa] } = await db.query("SELECT id FROM perfis WHERE nome = 'Caixa'");
  const admin = await pessoa('admin');
  const config = await pessoa('atendente', await perfil('Configura', ['tela.configuracoes']));
  const atendente = await pessoa('atendente', sistema.id);
  const caixa = await pessoa('atendente', pCaixa.id);
  const comSaldos = await pessoa('atendente', await perfil('Caixa com saldos', ['tela.caixas', 'caixa.abrir_fechar', 'caixa.saldos']));
  await abrirGaveta(s, 0);

  await t.test('Configurações sem ser administrador: serviço e entrega; formas e modo da taxa, só o administrador', async () => {
    const pix = await formas.porCodigo('pix');
    /* Lote 10b (revisão final; a confirmar com o dono): as formas e o modo da taxa mexem no dinheiro: só o administrador */
    assert.equal((await chamar('GET', '/financeiro/formas', config)).status, 403);
    assert.equal((await chamar('PUT', '/financeiro/formas/pix', config, { nome: 'Pix da loja' })).status, 403);
    assert.equal((await chamar('POST', '/financeiro/formas', config, { nome: 'Vale da firma', tipo: 'vale_alimentacao', canais: ['mesa'] })).status, 403);
    assert.equal((await chamar('PUT', '/financeiro/taxa-modo', config, { modo: 'relatorio' })).status, 403);
    const comConfig = { nome: 'Cid', perfil: 'atendente', perfilId: 1, permissoes: ['tela.configuracoes'] };
    await assert.rejects(formas.salvarForma('pix', { nome: 'X' }, comConfig), (e) => e.status === 403 && /Só o administrador/.test(e.message));
    await assert.rejects(require('../src/caixa/taxas').definirModo({ modo: 'relatorio' }, comConfig), (e) => e.status === 403);
    /* O administrador continua */
    const lista = await chamar('GET', '/financeiro/formas', admin);
    assert.equal(lista.status, 200);
    assert.ok(lista.corpo.formas.some((f) => f.codigo === 'pix'));
    const salvo = await chamar('PUT', '/financeiro/formas/pix', admin, { nome: 'Pix da loja' });
    assert.equal(salvo.status, 200, JSON.stringify(salvo.corpo));
    assert.equal(salvo.corpo.nome, 'Pix da loja');
    assert.equal((await chamar('PUT', '/financeiro/taxa-modo', admin, { modo: 'relatorio' })).status, 200);
    assert.equal(loja.obter().config.caixa.taxaModo, 'relatorio');
    assert.equal((await chamar('PUT', '/financeiro/taxa-modo', admin, { modo: 'lancar' })).status, 200);
    /* O serviço da mesa e a entrega: quem tem Configurações */
    const sv = await chamar('PUT', '/config/servico', config, { ativo: false, bp: 1200, modo: 'opcional' });
    assert.equal(sv.status, 200, JSON.stringify(sv.corpo));
    assert.deepEqual([sv.corpo.bp, sv.corpo.modo], [1200, 'opcional']);
    const ent = await chamar('PUT', '/loja/entrega', config, { taxaEntrega: 6.5, tempoEntrega: '30–40 min' });
    assert.equal(ent.status, 200, JSON.stringify(ent.corpo));
    assert.equal(ent.corpo.taxaEntrega, 6.5);
    await formas.salvarForma('pix', { nome: pix.nome }, { nome: 'Dono', perfil: 'admin' });
  });

  await t.test('sem Configurações: 403 nas rotas e no serviço', async () => {
    for (const quem of [atendente, caixa]) {
      assert.equal((await chamar('GET', '/financeiro/formas', quem)).status, 403);
      assert.equal((await chamar('PUT', '/financeiro/formas/pix', quem, { nome: 'X' })).status, 403);
      assert.equal((await chamar('POST', '/financeiro/formas', quem, { nome: 'X', tipo: 'outro', canais: ['mesa'] })).status, 403);
      assert.equal((await chamar('PUT', '/financeiro/taxa-modo', quem, { modo: 'relatorio' })).status, 403);
      assert.equal((await chamar('PUT', '/config/servico', quem, { ativo: true })).status, 403);
      assert.equal((await chamar('PUT', '/loja/entrega', quem, { taxaEntrega: 1, tempoEntrega: '1 min' })).status, 403);
    }
    const semConfig = { nome: 'Ana', perfil: 'atendente', perfilId: 1, permissoes: catalogo.padraoDoAtendente(false) };
    await assert.rejects(formas.salvarForma('pix', { nome: 'X' }, semConfig), (e) => e.status === 403);
    await assert.rejects(require('../src/caixa/taxas').definirModo({ modo: 'relatorio' }, semConfig), (e) => e.status === 403);
    assert.equal((await formas.porCodigo('pix')).nome, 'Pix', 'nada mudou');
    assert.equal(loja.obter().config.caixa.taxaModo, 'lancar');
  });

  await t.test('perfil Caixa (sem "Ver saldos"): sem o "A receber" com valores e sem as taxas descontadas', async () => {
    const { rows: [g] } = await db.query("SELECT id FROM caixa_contas WHERE papel = 'gaveta'");
    /* Pix com taxa de 2% e prazo de 3 dias, entrando na gaveta (caixa do atendente) */
    await db.query("UPDATE formas_pagamento SET taxa_bp = 200, prazo_dias = 3, caixas = CASE WHEN $1 = ANY(caixas) THEN caixas ELSE caixas || $1 END WHERE codigo = 'pix'", [g.id]);
    formas.invalidar();
    await s.vendaRapida({ descricao: 'Refri', forma: 'pix', valor: 50, caixa: g.id }, 'Ana');
    /* Quem vê saldos: o "A receber" e as taxas da sessão */
    const ve = await chamar('GET', '/estado', comSaldos);
    const kVe = ve.corpo.caixa.novo.caixas.find((k) => k.id === g.id);
    assert.ok(kVe.aReceber?.total > 0, JSON.stringify(kVe.aReceber));
    assert.ok(kVe.sessao.taxas > 0, 'as taxas descontadas aparecem para quem vê saldos');
    const rv = await chamar('GET', '/financeiro/receber', comSaldos);
    assert.equal(rv.status, 200);
    assert.ok(rv.corpo.total.liquido > 0);
    /* Caixa: nada disso */
    const cego = await chamar('GET', '/estado', caixa);
    const kCego = cego.corpo.caixa.novo.caixas.find((k) => k.id === g.id);
    assert.ok(kCego, 'a gaveta aparece');
    assert.equal(kCego.aReceber, undefined, 'sem o "A receber"');
    assert.equal(kCego.sessao?.taxas, undefined, 'sem as taxas descontadas');
    const r = await chamar('GET', '/financeiro/receber', caixa);
    assert.equal(r.status, 200);
    assert.deepEqual(Object.keys(r.corpo).sort(), ['proximo', 'qtd', 'semValores'], 'sem nenhum valor em reais');
    assert.equal(r.corpo.qtd, 1);
    assert.equal((await chamar('GET', '/financeiro/relatorios/receber', caixa)).status, 403, 'o relatório pede Relatórios e Ver saldos');
    assert.equal((await chamar('GET', '/financeiro/relatorios/servico', caixa)).status, 403);
    await db.query("UPDATE formas_pagamento SET taxa_bp = 0, prazo_dias = 0 WHERE codigo = 'pix'");
    formas.invalidar();
  });

  await t.test('teto do desconto na conta da mesa com o serviço (Frente de caixa)', async () => {
    await loja.salvarConfigCompleta({ ...loja.obter().config, mesa: { servico: { ativo: true, bp: 1000, modo: 'incluso' } } });
    const GERENTE = { nome: 'Gil', usuario: 'gil', perfil: 'atendente', perfilId: 90, permissoes: ['tela.frente', 'pedidos.desconto'], teto: 10 };
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES (7, $1, 100)', [{ mesa: 7, rodadas: [], abertaPor: 'equipe', abertaEm: Date.now(), servicoMesa: { aplicado: true, historico: [] } }]);
    const ajuste = (cobrado) => ({ cobrado, motivo: 'Cliente da casa' });
    /* Conta 110 (100 + 10% de serviço): teto 10% = R$ 11,00 */
    await assert.rejects(s.fecharComanda(7, { pagamentos: [{ forma: 'dinheiro', valor: 98.99, recebido: 98.99 }], esperado: 110, ajuste: ajuste(98.99) }, 'Gil', 'atendente', GERENTE),
      (e) => e.status === 403 && /até R\$\s11,00 nesta conta/.test(e.message));
    const f = await s.fecharComanda(7, { pagamentos: [{ forma: 'dinheiro', valor: 99, recebido: 99 }], esperado: 110, ajuste: ajuste(99) }, 'Gil', 'atendente', GERENTE);
    assert.equal(f.total, 110);
    assert.equal(f.ajusteValor.cobrado, 99);
    assert.equal(f.servicoCobrado, 9, 'o desconto rateado: 10 × 99/110');
  });
});
