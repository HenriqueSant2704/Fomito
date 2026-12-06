// Etapa 4 · Permissões · lote 2b: correções da revisão de segurança do lote 2 (cenários do revisor, agora no repositório).
//   S1 · /estado e as rotas públicas que também atendem a equipe respeitam o perfil (perfil de lista vazia não recebe nada).
//   S2 · sem "Ver saldos", /financeiro/sessoes não deixa deduzir o esperado (abriu com + entrou − saiu).
//   S3 · o detalhe de um fechamento confere se a pessoa vê o caixa.
//   S4 · liberar um caixa para o atendente pede "Usar todos os caixas"; caixa que a pessoa não vê, recusa.
//   S5 · sem "Ver saldos": Movimentações só do dia e sem totais; resumo do turno sem R$; /caixa/pagamentos pede pagamentos.corrigir.
//   F1 · o filtro de saldos é por rota: o "saldo" do estoque e o saldo inicial do cadastro ficam.
//   F3 · fechamento (e abertura) às cegas: até 3 recontagens, todas registradas; depois, só com o motivo.
//   P2 · toda chave literal usada nas conferências de src/ existe no catálogo.  P3 · a memória da loja só muda depois do commit.
process.env.ESTOQUE = '1'; // os cenários do estoque (F1) precisam do módulo ligado, como nos testes do estoque
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const jwt = require('jsonwebtoken');
const { zerar, pular, abrirGaveta } = require('./ajuda-banco');
const catalogo = require('../public/compartilhado/js/permissoes.js');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });
const SUF = String(Date.now()).slice(-6);

/* ---------- P2 (sem banco): toda chave literal das conferências existe no catálogo ---------- */
test('P2 · as chaves literais de pode, podeAlguma, exigirPode, exigirTodas, exigirSalao e exigirSeEquipe existem no catálogo', () => {
  const arquivos = [];
  const andar = (dir) => {
    for (const n of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, n.name);
      if (n.isDirectory()) andar(p); else if (n.name.endsWith('.js')) arquivos.push(p);
    }
  };
  andar(path.join(__dirname, '..', 'src'));
  const CHAMADA = /\b(?:pode|podeAlguma|exigirPode|exigirTodas|exigirSalao|exigirSeEquipe|ve)\(([^()]*)\)/g;
  const QUEM = new Set(['loja', 'painel', 'salao']); // o primeiro argumento de exigirSeEquipe
  let vistas = 0;
  for (const arq of arquivos) {
    /* Sem os comentários (a documentação cita exemplos como podeAlguma(u, 'a', 'b')) */
    const texto = fs.readFileSync(arq, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
    for (const m of texto.matchAll(CHAMADA)) {
      for (const [, chave] of m[1].matchAll(/'([^']+)'/g)) {
        if (QUEM.has(chave)) continue;
        vistas++;
        assert.ok(catalogo.existe(chave), `${path.relative(path.join(__dirname, '..'), arq)}: chave fora do catálogo: ${chave}`);
      }
    }
  }
  assert.ok(vistas > 100, `achou ${vistas} chaves literais`);
});

test('permissões · lote 2b (revisão de segurança)', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  const permissoes = require('../src/permissoes');
  const s = require('../src/servicos');
  await loja.carregar();
  const criados = [];
  const limpar = async () => {
    await db.query("UPDATE usuarios SET perfil_id = NULL, permissoes_mais = '{}', permissoes_menos = '{}', teto_ajuste = NULL");
    await db.query('DELETE FROM perfis');
    await db.query('DELETE FROM caixa_marcos WHERE nome = ANY($1)', [[permissoes.MARCO, permissoes.MARCO_PRONTOS]]);
  };
  await limpar();
  t.after(async () => { if (criados.length) await db.query('DELETE FROM usuarios WHERE id = ANY($1)', [criados]); await limpar(); });

  const express = require('express');
  const cookieParser = require('cookie-parser');
  const { lerSessao } = require('../src/auth');
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', lerSessao(db), require('../src/rotas'));
  app.use((err, req, res, next) => res.status(err.status || 500).json({ error: err.message, ...(err.codigo ? { codigo: err.codigo } : {}) }));
  const sv = await new Promise((ok) => { const x = app.listen(0, () => ok(x)); });
  sv.keepAliveTimeout = 1;
  t.after(() => new Promise((ok) => sv.close(ok)));
  const base = `http://127.0.0.1:${sv.address().port}/api`;
  const chamar = async (metodo, url, cookie, corpo) => {
    const r = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    return { status: r.status, corpo: await r.json().catch(() => ({})) };
  };
  const perfil = async (nome, lista) => (await db.query('INSERT INTO perfis (nome, permissoes) VALUES ($1, $2) RETURNING id', [`${nome} ${SUF}`, catalogo.limpar(lista)])).rows[0].id;
  const pessoa = async (tipo, perfilId = null) => {
    const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil, perfil_id) VALUES ($1, $2, 'x', $3, $4) RETURNING id",
      [`Teste ${tipo} ${criados.length}`, `${tipo.slice(0, 4)}_2b_${SUF}_${criados.length}`, tipo, perfilId]);
    criados.push(u.id);
    return `fomito_sessao=${jwt.sign({ id: u.id }, process.env.JWT_SECRET)}`;
  };
  const numeros = (v, lista = []) => {
    if (typeof v === 'number') lista.push(v);
    else if (Array.isArray(v)) v.forEach((x) => numeros(x, lista));
    else if (v && typeof v === 'object') Object.values(v).forEach((x) => numeros(x, lista));
    return lista;
  };

  await permissoes.preparar();
  const ajustes = require('../src/caixa/ajustes');
  const DONO = { nome: 'Dono', perfil: 'admin' };
  const ajustavaAntes = loja.obter().config.caixa?.atendenteAjusta === true;
  await ajustes.definirQuem({ atendente: false }, DONO);
  t.after(() => ajustes.definirQuem({ atendente: ajustavaAntes }, DONO));
  const semAjuste = catalogo.padraoDoAtendente(false);
  const { rows: [sistema] } = await db.query("SELECT id FROM perfis WHERE sistema = 'atendente'");
  const { rows: [pCaixa] } = await db.query("SELECT id FROM perfis WHERE nome = 'Caixa'");
  const admin = await pessoa('admin');
  const atendente = await pessoa('atendente', sistema.id); // o atendente migrado
  const caixaP = await pessoa('atendente', pCaixa.id); // o perfil pronto Caixa: sem "Ver saldos"
  const vazio = await pessoa('atendente', await perfil('Vazio', []));

  const { prepararFrente } = require('./ajuda-frente');
  const { bebida, restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  await abrirGaveta(s, 0);
  const { rows: [gaveta] } = await db.query("SELECT id FROM caixa_contas WHERE papel = 'gaveta'");
  const { rows: [cofre] } = await db.query("SELECT id, tipo FROM caixa_contas WHERE papel = 'cofre'");
  const { rows: [cat] } = await db.query("SELECT id FROM caixa_categorias WHERE ativo AND NOT travada AND direcao IN ('entrada', 'ambas') ORDER BY id LIMIT 1");
  const { rows: [catS] } = await db.query("SELECT id FROM caixa_categorias WHERE ativo AND NOT travada AND direcao IN ('saida', 'ambas') ORDER BY id LIMIT 1");
  /* O dia da gaveta: uma entrada, uma saída e uma venda em dinheiro na Frente (como o revisor montou) */
  assert.equal((await chamar('POST', '/financeiro/movimentos', admin, { caixa: gaveta.id, direcao: 'entrada', valor: 15730, forma: 'dinheiro', categoria: cat.id, descricao: 'Suprimento' })).status, 200);
  assert.equal((await chamar('POST', '/financeiro/movimentos', admin, { caixa: gaveta.id, direcao: 'saida', valor: 2010, forma: 'dinheiro', categoria: catS.id, descricao: 'Saída' })).status, 200);
  const preco = Math.round(bebida.preco * 100) / 100;
  await s.venderNaFrente({ chave: `l2b-${SUF}-1`, itens: [{ id: bebida.id, qtd: 3 }], pagamentos: [{ forma: 'dinheiro', valor: preco * 3, recebido: preco * 3, caixa: gaveta.id }] }, 'Ana', 'atendente');
  const gAdm = (await chamar('GET', '/financeiro/contas', admin)).corpo.contas.find((k) => k.id === gaveta.id);
  const saldoReal = gAdm.saldos?.dinheiro ?? gAdm.saldo;
  assert.ok(saldoReal > 0);

  await t.test('S1 · perfil de lista vazia: o /estado não leva clientes, pedidos, equipe, mesas, estoque nem os caixas', async () => {
    const tel = '11988776655';
    assert.equal((await chamar('POST', '/clientes', admin, { telefone: tel, nome: 'Fulana Teste', cpf: '52998224725', endereco: { rua: 'Rua Secreta', numero: '10', bairro: 'Centro' } })).status, 200);
    const e = await chamar('GET', '/estado', vazio);
    assert.equal(e.status, 200);
    assert.deepEqual(e.corpo.sessao.permissoes, []);
    assert.deepEqual(e.corpo.clientes, []);
    assert.deepEqual(e.corpo.pedidos, []);
    assert.deepEqual(e.corpo.usuarios, []);
    assert.deepEqual(e.corpo.mesas, []);
    assert.deepEqual(e.corpo.estoque, []);
    assert.deepEqual(e.corpo.comandas, { abertas: [], fechadas: [], canceladas: [] });
    assert.deepEqual(e.corpo.caixa.novo.caixas, []);
    assert.deepEqual(e.corpo.caixa.receber, []);
    assert.equal(JSON.stringify(e.corpo).includes('Rua Secreta'), false, 'nenhum endereço de cliente');
    /* O atendente migrado não perde nada */
    const m = await chamar('GET', '/estado', atendente);
    assert.ok(m.corpo.clientes.some((c) => String(c.telefone).includes('988776655')));
    assert.ok(m.corpo.usuarios.length > 0 && m.corpo.mesas.length > 0 && m.corpo.caixa.novo.caixas.length > 0 && m.corpo.caixa.receber.length > 0);
    assert.ok(Array.isArray(m.corpo.estoque));
    /* "Ver a equipe" tem efeito: só ela traz a lista da equipe */
    const soEquipe = await pessoa('atendente', await perfil('So equipe', ['tela.equipe']));
    const se = await chamar('GET', '/estado', soEquipe);
    assert.ok(se.corpo.usuarios.length > 0);
    assert.deepEqual(se.corpo.clientes, []);
  });

  await t.test('S1 · rotas públicas pelo caminho da equipe: /clientes/buscar, POST /clientes e /comandas/conta', async () => {
    const tel = '11988776655';
    assert.equal((await chamar('POST', '/clientes/buscar', vazio, { telefone: tel })).status, 403);
    assert.equal((await chamar('POST', '/clientes', vazio, { telefone: tel, nome: 'Nome trocado' })).status, 403);
    const { rows: [x] } = await db.query('SELECT nome FROM clientes WHERE telefone LIKE $1', ['%988776655']);
    assert.equal(x.nome, 'Fulana Teste', 'o cadastro não mudou');
    const b = await chamar('POST', '/clientes/buscar', atendente, { telefone: tel });
    assert.equal(b.status, 200);
    assert.equal(b.corpo.cliente?.nome, 'Fulana Teste', 'o atendente migrado continua buscando');
    /* Só a Frente de caixa também busca (a venda direta pergunta "Cadastrar este cliente?") */
    const frente = await pessoa('atendente', await perfil('So frente', ['tela.frente']));
    assert.equal((await chamar('POST', '/clientes/buscar', frente, { telefone: tel })).status, 200);
    /* Mandar a mesa para o caixa */
    await s.lancarNaComanda(4, [{ id: bebida.id, qtd: 1 }], { por: 'garcom', nome: 'Mesa 4', quem: 'Leo', usuario: { usuario: 'leo', nome: 'Leo', perfil: 'garcom' } });
    assert.equal((await chamar('POST', '/comandas/conta', vazio, { mesa: 4, sim: true })).status, 403);
    assert.equal((await chamar('POST', '/comandas/lancar', vazio, { mesa: 4, itens: [{ id: bebida.id, qtd: 1 }] })).status, 403);
    assert.equal((await chamar('POST', '/comandas/conta', atendente, { mesa: 4, sim: true })).status, 200);
    assert.equal((await chamar('POST', '/comandas/conta', frente, { mesa: 4, sim: false })).status, 200, 'a Frente de caixa também manda');
    /* O cliente do cardápio (X-Tela: cliente) segue o caminho dele, mesmo com a equipe logada no mesmo navegador */
    const cardapio = await fetch(`${base}/clientes/buscar`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: vazio, 'X-Tela': 'cliente' }, body: JSON.stringify({ telefone: tel }) });
    assert.equal(cardapio.status, 200);
    assert.equal((await cardapio.json()).cliente, null, 'como cliente sem sessão: nada');
    await s.cancelarComanda(4, { motivo: 'Teste' }, 'Dono');
  });

  await t.test('S2 · sem "Ver saldos", /financeiro/sessoes não deixa deduzir o esperado (abriu com + entrou − saiu)', async () => {
    const x = await chamar('GET', '/financeiro/sessoes?abertas=1', caixaP);
    assert.equal(x.status, 200);
    const g = x.corpo.fechamentos.find((f) => f.caixa === gaveta.id && f.aberta);
    assert.ok(g, 'a sessão aberta aparece');
    assert.ok(Number.isNaN(g.abriuCom + g.entrou - g.saiu), 'a conta do esperado não fecha com o que veio');
    for (const k of ['abriuCom', 'entrou', 'saiu', 'ficou', 'contado', 'vendido', 'credito', 'debito', 'pix', 'esperado']) assert.equal(g[k], undefined, k);
    assert.ok(!numeros(g).includes(saldoReal), 'nenhum número da sessão é o saldo');
    const d = await chamar('GET', `/financeiro/sessoes/${g.id}`, caixaP);
    assert.equal(d.status, 200);
    assert.ok(Number.isNaN(d.corpo.abriuCom + d.corpo.entrou - d.corpo.saiu), 'o detalhe também');
    assert.ok(!numeros(d.corpo).includes(saldoReal));
    /* Quem vê saldos: a conta fecha com o saldo (o revisor deduziu assim) */
    const a = (await chamar('GET', '/financeiro/sessoes?abertas=1', atendente)).corpo.fechamentos.find((f) => f.id === g.id);
    assert.equal(a.abriuCom + a.entrou - a.saiu, saldoReal);
  });

  await t.test('S3 · detalhe de fechamento de um caixa que a pessoa não vê: 403', async () => {
    const n = await chamar('POST', '/financeiro/contas', admin, { nome: `Gaveta 2 ${SUF}`, tipo: 'dinheiro_fisico', controlaSessao: true, atendente: false, recebe: ['dinheiro'] });
    assert.equal(n.status, 200, JSON.stringify(n.corpo));
    await s.abrirCaixas({ caixas: [{ id: n.corpo.id, contado: 0 }] }, 'Dono');
    const { rows: [ss] } = await db.query('SELECT id FROM caixa_sessoes WHERE caixa = $1 AND aberta', [n.corpo.id]);
    assert.ok(!(await chamar('GET', '/financeiro/sessoes?abertas=1', atendente)).corpo.fechamentos.some((f) => f.caixa === n.corpo.id), 'a lista já não mostrava');
    assert.equal((await chamar('GET', `/financeiro/sessoes/${ss.id}`, atendente)).status, 403);
    assert.equal((await chamar('GET', `/financeiro/sessoes/${ss.id}`, caixaP)).status, 403);
    assert.equal((await chamar('GET', `/financeiro/sessoes/${ss.id}`, admin)).status, 200);
    await s.fecharUmCaixa({ caixa: n.corpo.id, contado: 0 }, 'Dono');
    await db.query('UPDATE caixa_contas SET ativo = false WHERE id = $1', [n.corpo.id]);
  });

  await t.test('S4 · Configurações sem "Usar todos os caixas" não libera caixa para o atendente', async () => {
    const soConfig = await pessoa('atendente', await perfil('So config', ['tela.configuracoes']));
    const p = await chamar('PUT', `/financeiro/contas/${cofre.id}`, soConfig, { nome: 'Cofre', tipo: cofre.tipo, atendente: true });
    assert.equal(p.status, 403, 'o Cofre ela nem vê');
    assert.ok(!(await chamar('GET', '/financeiro/contas', atendente)).corpo.contas.some((k) => k.id === cofre.id), 'o Cofre continua fechado para o atendente');
    assert.equal((await chamar('POST', `/financeiro/contas/${cofre.id}/excluir`, soConfig)).status, 403);
    assert.equal((await chamar('POST', '/financeiro/contas', soConfig, { nome: `Liberado ${SUF}`, tipo: 'conta_bancaria', atendente: true })).status, 403);
    const novo = await chamar('POST', '/financeiro/contas', soConfig, { nome: `Fechado ${SUF}`, tipo: 'conta_bancaria', atendente: false });
    assert.equal(novo.status, 200, 'criar sem liberar continua');
    /* Na gaveta (que ela vê): mudar o nome pode; tirar ou pôr para o atendente, não */
    assert.equal((await chamar('PUT', `/financeiro/contas/${gaveta.id}`, soConfig, { nome: 'Gaveta do balcão', tipo: 'dinheiro_fisico', atendente: false })).status, 403);
    /* Com "Usar todos os caixas": pode */
    const todos = await pessoa('atendente', await perfil('Config todos', ['tela.configuracoes', 'caixa.todos']));
    const lib = await chamar('PUT', `/financeiro/contas/${novo.corpo.id}`, todos, { nome: `Fechado ${SUF}`, tipo: 'conta_bancaria', atendente: true });
    assert.equal(lib.status, 200, JSON.stringify(lib.corpo));
    await chamar('POST', `/financeiro/contas/${novo.corpo.id}/excluir`, admin);
  });

  await t.test('S5 · sem "Ver saldos": Movimentações só do dia e sem totais; o turno sem R$; /caixa/pagamentos pede pagamentos.corrigir', async () => {
    const movSemSaldo = await pessoa('atendente', await perfil('Mov sem saldo', semAjuste.filter((k) => k !== 'caixa.saldos')));
    const hoje = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    const m = await chamar('GET', `/financeiro/movimentos?caixas=${gaveta.id}&periodo=personalizado&de=2000-01-01&ate=${hoje}&forma=dinheiro`, movSemSaldo);
    assert.equal(m.status, 200, JSON.stringify(m.corpo));
    assert.equal(m.corpo.totais, null, 'sem o rodapé de totais (o Consolidado dava o saldo)');
    assert.equal(m.corpo.periodo.ate, hoje, 'só os lançamentos do dia (o período pedido, desde 2000, foi ignorado)');
    assert.ok(m.corpo.periodo.de >= new Date(Date.now() - 2 * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }));
    assert.equal(m.corpo.soDoDia, true);
    assert.ok(m.corpo.itens.length > 0);
    assert.ok(!numeros(m.corpo).includes(saldoReal));
    const comSaldo = await chamar('GET', `/financeiro/movimentos?caixas=${gaveta.id}&periodo=personalizado&de=2000-01-01&ate=${hoje}&forma=dinheiro`, atendente);
    assert.equal(comSaldo.corpo.totais.resultado, saldoReal, 'quem vê saldos continua com os totais');
    /* Lançamento de outro dia: o detalhe também não abre */
    const { rows: [ontem] } = await db.query("UPDATE caixa_movimentos SET data = data - 1 WHERE id = (SELECT id FROM caixa_movimentos WHERE caixa = $1 AND descricao = 'Saída' ORDER BY id DESC LIMIT 1) RETURNING id", [gaveta.id]);
    assert.equal((await chamar('GET', `/financeiro/movimentos/${ontem.id}`, movSemSaldo)).status, 403);
    assert.equal((await chamar('GET', `/financeiro/movimentos/${ontem.id}`, atendente)).status, 200);
    await db.query('UPDATE caixa_movimentos SET data = data + 1 WHERE id = $1', [ontem.id]);
    /* Exportar com o filtro do dia: sem as linhas de totais */
    const exp = await fetch(`${base}/financeiro/movimentos/exportar?caixas=${gaveta.id}`, { headers: { Cookie: movSemSaldo } });
    assert.equal(exp.status, 200);
    assert.doesNotMatch(await exp.text(), /Consolidado/);
    /* O resumo do turno no /estado: só quantidades */
    const e = await chamar('GET', '/estado', caixaP);
    const res = e.corpo.caixa.aberto?.resumo;
    assert.ok(res, 'o turno está aberto');
    assert.equal(typeof res.qtdVendas, 'number');
    for (const k of ['vendas', 'porForma', 'recebidoDinheiro', 'troco', 'sangrias', 'suprimentos']) assert.equal(res[k], undefined, k);
    assert.ok(!numeros(e.corpo.caixa).includes(saldoReal));
    const r2 = (await chamar('GET', '/estado', atendente)).corpo.caixa.aberto.resumo;
    assert.equal(typeof r2.vendas, 'number', 'quem vê saldos continua com o resumo em R$');
    /* /caixa/pagamentos: sem saldos, só com "Corrigir ou estornar pagamento" */
    assert.equal((await chamar('GET', '/caixa/pagamentos', caixaP)).status, 403);
    assert.equal((await chamar('GET', '/caixa/pagamentos', movSemSaldo)).status, 200, 'sem saldos, mas com pagamentos.corrigir');
    assert.equal((await chamar('GET', '/caixa/pagamentos', atendente)).status, 200);
  });

  await t.test('F1 · o filtro é por rota: o "saldo" do estoque e o saldo inicial do cadastro ficam', async () => {
    const semSaldo = await pessoa('atendente', await perfil('Config estoque', ['tela.configuracoes', 'tela.estoque']));
    const it = await chamar('POST', '/estoque/itens', admin, { nome: `Farinha ${SUF}`, unidade: 'g', minimo: 1 });
    assert.equal(it.status, 200, JSON.stringify(it.corpo));
    const id = it.corpo?.id ?? it.corpo?.item?.id;
    assert.equal((await chamar('POST', `/estoque/itens/${id}/ajuste`, admin, { qtd: 5, tipo: 'entrada', motivo: 'Compra' })).status, 200);
    const lista = (r) => r.corpo.itens || r.corpo.lista || r.corpo;
    /* O movimento do item deste teste (os outros arquivos deixam movimentos no mesmo banco; a ordem pode mudar).
       Até amanhã: o fim padrão do período é o relógio do servidor, e o movimento leva a hora do banco (pode estar adiantado) */
    const amanha = new Date(Date.now() + 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
    const doItem = (r) => lista(r).find((m) => Number(m.item) === Number(id));
    const ma = doItem(await chamar('GET', `/estoque/movimentos?item=${id}&ate=${amanha}`, admin));
    const mc = doItem(await chamar('GET', `/estoque/movimentos?item=${id}&ate=${amanha}`, semSaldo));
    assert.ok(ma && mc, 'o movimento do item aparece para os dois');
    assert.ok('saldo' in ma);
    assert.equal(mc.saldo, ma.saldo, 'o saldo do estoque (quantidade) continua para quem não vê saldos de caixa');
    /* O cadastro dos caixas: o saldo inicial fica; o saldo de agora e o total saem */
    await db.query("UPDATE caixa_contas SET atendente = true WHERE id = $1", [cofre.id]);
    const c = await chamar('GET', '/financeiro/contas', semSaldo);
    await db.query("UPDATE caixa_contas SET atendente = false WHERE id = $1", [cofre.id]);
    assert.equal(c.status, 200);
    assert.ok(c.corpo.contas.every((k) => !('saldo' in k) && !('saldos' in k)));
    assert.ok(c.corpo.contas.some((k) => 'saldoInicial' in k), 'o saldo inicial do cadastro fica');
    assert.equal(c.corpo.total, undefined);
  });

  await t.test('F3 · fechar e abrir às cegas: pode recontar até 3 vezes ou confirmar com o motivo; tudo registrado', async () => {
    const fechar = (contado, obs) => chamar('POST', '/caixa/fechar', caixaP, { caixa: gaveta.id, contado, ...(obs ? { obs } : {}) });
    const { rows: [ses] } = await db.query('SELECT id FROM caixa_sessoes WHERE caixa = $1 AND aberta', [gaveta.id]);
    /* 1ª e 2ª erradas, sem motivo: as duas saídas (contar de novo ou confirmar com o motivo), sem o valor */
    const r1 = await fechar(1);
    assert.equal(r1.status, 400);
    assert.equal(r1.corpo.codigo, 'recontar_ou_motivo');
    assert.match(r1.corpo.error, /Conte de novo \(tentativa 1 de 3\) ou confirme com o motivo da diferença/);
    assert.doesNotMatch(r1.corpo.error, /R\$/, 'sem o valor do caixa');
    const r2 = await fechar(2);
    assert.equal(r2.corpo.codigo, 'recontar_ou_motivo');
    assert.match(r2.corpo.error, /tentativa 2 de 3/);
    /* 3ª errada: daí em diante, só com o motivo */
    const r3 = await fechar(3);
    assert.equal(r3.corpo.codigo, 'motivo');
    assert.match(r3.corpo.error, /3ª de 3\)\. Informe o motivo da diferença para fechar o caixa/);
    assert.doesNotMatch(r3.corpo.error, /R\$/);
    const r4 = await fechar(4, 'Faltou troco');
    assert.equal(r4.status, 200, JSON.stringify(r4.corpo));
    assert.equal(r4.corpo.contado, 400, 'a contagem registrada é a última');
    assert.equal(r4.corpo.esperado, undefined, 'sem o esperado na resposta');
    const { rows: [fechada] } = await db.query('SELECT contado, dados FROM caixa_sessoes WHERE id = $1', [ses.id]);
    assert.equal(Number(fechada.contado), 400);
    assert.deepEqual(fechada.dados.contagensFechamento.map((x) => x.contado), [100, 200, 300, 400], 'todas as tentativas na sessão, com valor');
    assert.ok(fechada.dados.contagensFechamento.every((x) => x.em > 0 && x.por), 'e com horário e quem contou');
    const { rows: aud } = await db.query("SELECT depois FROM caixa_auditoria WHERE alvo = 'sessao' AND alvo_id = $1 AND acao = 'contagem_fechamento' ORDER BY id", [String(ses.id)]);
    assert.deepEqual(aud.map((x) => x.depois.contado), [100, 200, 300, 400], 'e na auditoria');

    /* Abrir às cegas (a gaveta ficou com R$ 4,00): errou a 1ª e já confirmou com o motivo na 2ª */
    const abrir = (contado, motivo) => chamar('POST', '/caixa/abrir', caixaP, { caixas: [{ id: gaveta.id, contado, ...(motivo ? { motivo } : {}) }] });
    const a1 = await abrir(5);
    assert.equal(a1.status, 400);
    assert.equal(a1.corpo.codigo, 'recontar_ou_motivo');
    assert.match(a1.corpo.error, /tentativa 1 de 3/);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM caixa_sessoes WHERE caixa = $1 AND aberta', [gaveta.id])).rows[0].n, 0, 'não abriu');
    const a2 = await abrir(6, 'Troco a mais');
    assert.equal(a2.status, 200, JSON.stringify(a2.corpo));
    assert.equal(a2.corpo.abertos[0].abertura.esperado, undefined, 'sem o esperado na resposta');
    const { rows: [aberta] } = await db.query('SELECT id, dados FROM caixa_sessoes WHERE caixa = $1 AND aberta', [gaveta.id]);
    assert.equal(aberta.dados.abertura.contado, 600, 'a contagem registrada é a última');
    assert.deepEqual(aberta.dados.contagensAbertura.map((x) => [x.contado, x.bateu]), [[500, false], [600, false]]);

    /* As duas tentativas da abertura também ficam na auditoria */
    const { rows: [aud1] } = await db.query("SELECT count(*)::int AS n FROM caixa_auditoria WHERE acao = 'contagem_abertura' AND alvo_id = $1", [String(gaveta.id)]);
    assert.equal(aud1.n, 2);

    /* Bateu de primeira: fecha sem recontar (a gaveta tem R$ 6,00) */
    const ok = await fechar(6);
    assert.equal(ok.status, 200, JSON.stringify(ok.corpo));
    const { rows: [f2] } = await db.query('SELECT dados FROM caixa_sessoes WHERE id = $1', [aberta.id]);
    assert.deepEqual(f2.dados.contagensFechamento.map((x) => [x.contado, x.bateu]), [[600, true]]);

    /* Errou e confirmou com o motivo já na 1ª contagem */
    const a3 = await abrir(7, 'Achei mais uma moeda');
    assert.equal(a3.status, 200, JSON.stringify(a3.corpo));
    const { rows: [aberta2] } = await db.query('SELECT id, dados FROM caixa_sessoes WHERE caixa = $1 AND aberta', [gaveta.id]);
    assert.deepEqual(aberta2.dados.contagensAbertura.map((x) => x.contado), [700]);
    assert.equal((await fechar(7)).status, 200);

    /* Quem vê saldos segue como antes: não bateu, pede o motivo na hora (sem recontagem) */
    await abrirGaveta(s, 7);
    const comSaldo = await chamar('POST', '/caixa/fechar', atendente, { caixa: gaveta.id, contado: 1 });
    assert.equal(comSaldo.status, 400);
    assert.match(comSaldo.corpo.error, /não bateu: informe o motivo/);
    assert.equal(comSaldo.corpo.codigo, undefined);
    assert.equal((await chamar('POST', '/caixa/fechar', atendente, { caixa: gaveta.id, contado: 7 })).status, 200);
  });

  await t.test('P3 · a memória da loja só muda depois do commit', async () => {
    const db2 = require('../src/db');
    const antes = loja.obter().config.marca.nome;
    await assert.rejects(db2.tx(async (t2) => {
      await loja.salvarConfig({ ...loja.obter().config, marca: { ...loja.obter().config.marca, nome: 'Nome que não vale' } }, { c: t2 });
      assert.equal(loja.obter().config.marca.nome, antes, 'dentro da transação, a memória não mudou');
      throw new Error('rollback de propósito');
    }), /rollback de propósito/);
    assert.equal(loja.obter().config.marca.nome, antes, 'depois do rollback, a memória continua a do banco');
    /* definirQuem: depois do commit, a memória acompanha o banco */
    await ajustes.definirQuem({ atendente: true }, DONO);
    assert.equal(loja.obter().config.caixa.atendenteAjusta, true);
    await ajustes.definirQuem({ atendente: false }, DONO);
    assert.equal(loja.obter().config.caixa.atendenteAjusta, false);
  });
});
