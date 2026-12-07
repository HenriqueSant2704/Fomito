// Etapa 4 · lote 6b: correções da revisão final (os cenários do revisor, agora provando que o furo fechou).
//   A · correções seguidas não somam mais que o teto (o teto vale sobre a venda inteira, não sobre a parte);
//   mesa dividida · o teto sobre a conta inteira, somando as partes;
//   B · acréscimo pela correção: o limite de R$ 200 vale para todos, inclusive o administrador;
//   C · desconto em R$ e depois editar o pedido: não passa do teto de quem deu o desconto (409);
//   D · às cegas: depois da 3ª contagem errada, nem a que bate passa sem o motivo (e a mensagem é a mesma);
//   4 · a migração liga os atendentes na mesma transação, e o migrado sem perfil usa o perfil do sistema;
//   sugestões · excluir perfil em uso (409), "quem usa" o caixa para Configurações, nomes escapados na Equipe.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { zerar, pular, abrirGaveta, pagamentosAbertos } = require('./ajuda-banco');
const catalogo = require('../public/compartilhado/js/permissoes.js');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const GERENTE = { nome: 'Gil', usuario: 'gil', perfil: 'atendente', perfilId: 90, permissoes: [...catalogo.CHAVES], teto: 10 };
const CAIXA = { nome: 'Cai', usuario: 'cai', perfil: 'atendente', perfilId: 93, permissoes: ['tela.frente', 'tela.pedidos', 'tela.comandas', 'tela.caixas', 'caixa.abrir_fechar', 'caixa.movimentar', 'tela.movimentacoes', 'pedidos.cancelar'], teto: null };
const DONO = { nome: 'Dono', usuario: 'dono', perfil: 'admin', perfilId: null, permissoes: [...catalogo.CHAVES], teto: null };
const ATENDENTE = { nome: 'Ana', usuario: 'ana', perfil: 'atendente', perfilId: 92, permissoes: catalogo.padraoDoAtendente(false), teto: null };
const motivo = 'Cliente da casa';
const LIMITE = (valor, onde) => new RegExp(`passa do seu limite de 10% \\(até R\\$\\s${valor} ${onde}\\)`);

test('nomes escapados na Equipe (iniciais e avisos)', () => {
  const eq = fs.readFileSync(path.join(__dirname, '..', 'public', 'painel', 'equipe.js'), 'utf8');
  assert.match(eq, /const eqIniciais = \(nome\) => eqEsc\(/);
  /* Segurança final (07/12): o aviso (Fomito.toast) passou a ser texto (textContent). O nome vai como está, sem escapar
     duas vezes (o aviso mostraria "&amp;"); test/seguranca-final.test.js confere o toast */
  assert.doesNotMatch(eq, /toast\([^\n]*eqEsc\(/, 'aviso sem escape (é texto)');
  const utils = fs.readFileSync(path.join(__dirname, '..', 'public', 'compartilhado', 'js', 'utils.js'), 'utf8');
  /* Design (lote 1): o toast acrescenta o ponto final, mas a mensagem continua entrando como texto (append), nunca no innerHTML */
  assert.match(utils, /el\.innerHTML = Fomito\.icone\(icone, "ic--sm"\);[^]*?const texto = String\(mensagem \?\? ""\)\.trim\(\);\s*el\.append\(texto && [^\n]*\);/, 'o toast põe a mensagem como texto');
  const toast = utils.slice(utils.indexOf('Fomito.toast ='), utils.indexOf('Fomito.paraBusca'));
  assert.doesNotMatch(toast, /innerHTML[^\n]*(mensagem|texto)/, 'a mensagem nunca vai para o innerHTML');
});

test('lote 6b · revisão final', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const permissoes = require('../src/permissoes');
  const { prepararFrente, cent, reais } = require('./ajuda-frente');
  const { bebida, restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  await abrirGaveta(s, 0, { por: 'Ana' });
  const pedido = async (modo, status, total = 100) => (await db.query(
    'INSERT INTO pedidos (modo, status, telefone, dados, total) VALUES ($1, $2, NULL, $3, $4) RETURNING num',
    [modo, status, { modo, cliente: 'João', taxa: 0, itens: [], pag: 'pix' }, total])).rows[0].num;
  const pagamentoDe = async (num) => (await pagamentosAbertos(db)).find((x) => x.pedido === num && !x.desfeita);

  await t.test('D · às cegas: depois da 3ª errada, a que bate também pede o motivo (e a mensagem não muda)', async () => {
    const { rows: [g] } = await db.query("SELECT id, saldo FROM caixa_contas WHERE papel = 'gaveta'");
    const fechar = (contado, obs) => s.fecharUmCaixa({ caixa: g.id, contado, obs }, 'Cai', CAIXA);
    const erros = [];
    for (const v of [1001, 1002, 1003, 1004]) {
      try { await fechar(v); } catch (e) { erros.push(e); }
    }
    assert.deepEqual(erros.map((e) => e.codigo), ['recontar_ou_motivo', 'recontar_ou_motivo', 'motivo', 'motivo']);
    const certa = Number(g.saldo) / 100;
    let comCerta;
    try { await fechar(certa); } catch (e) { comCerta = e; }
    assert.ok(comCerta, 'a contagem certa, sem o motivo, não passa depois da 3ª errada');
    assert.equal(comCerta.codigo, 'motivo');
    assert.equal(comCerta.message, erros[3].message, 'a mesma mensagem da errada: não revela que bateu');
    assert.doesNotMatch(comCerta.message, /R\$/);
    const r = await fechar(certa, 'Recontei com calma');
    assert.ok(r.sessao, 'com o motivo, fecha');
    await abrirGaveta(s, certa, { por: 'Ana' });
  });

  await t.test('A · correções seguidas não somam mais que o teto (a base é o pedido inteiro)', async () => {
    const num = await pedido('entrega', 'preparo', 100);
    await s.pagarPedido(num, { forma: 'pix', esperado: 100, ajuste: { cobrado: 90, motivo } }, 'Gil', 'atendente', GERENTE);
    let valor = 90;
    let aceitas = 0;
    for (let i = 0; i < 5; i++) {
      const m = await pagamentoDe(num);
      valor = Math.round(valor * 0.9 * 100) / 100;
      try { await s.corrigirMovimento(m.id, { valor }, { motivo }, 'Gil', 'atendente', GERENTE); aceitas++; } catch (e) {
        assert.equal(e.status, 403);
        assert.match(e.message, LIMITE('10,00', 'neste pedido'));
      }
    }
    assert.equal(aceitas, 0, 'nenhuma das 5 correções passou');
    assert.equal((await pagamentoDe(num)).valor, 90, 'o pedido de R$ 100 continua recebido por R$ 90 (10%)');
    /* Para cima pode (diminui o desconto), e de volta até o teto também */
    await s.corrigirMovimento((await pagamentoDe(num)).id, { valor: 95 }, { motivo }, 'Gil', 'atendente', GERENTE);
    await s.corrigirMovimento((await pagamentoDe(num)).id, { valor: 90 }, { motivo }, 'Gil', 'atendente', GERENTE);
    await vaiFalhar(() => pagamentoDe(num).then((m) => s.corrigirMovimento(m.id, { valor: 89.99 }, { motivo }, 'Gil', 'atendente', GERENTE)), 403, LIMITE('10,00', 'neste pedido'));
    /* O administrador continua sem teto */
    await s.corrigirMovimento((await pagamentoDe(num)).id, { valor: 50 }, { motivo }, 'Dono', 'admin', DONO);
  });

  await t.test('mesa dividida: o teto sobre a conta inteira, somando as partes', async () => {
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES (7, $1, 100)', [{ mesa: 7, rodadas: [], abertaPor: 'equipe', abertaEm: Date.now() }]);
    const f = await s.fecharComanda(7, { pagamentos: [{ forma: 'pix', valor: 50 }, { forma: 'pix', valor: 50 }], esperado: 100 }, 'Ana', 'atendente', ATENDENTE);
    const partes = async () => (await pagamentosAbertos(db)).filter((x) => x.comanda === f.numero && !x.desfeita);
    const [p1, p2] = await partes();
    await s.corrigirMovimento(p1.id, { valor: 45 }, { motivo }, 'Gil', 'atendente', GERENTE); // conta: 95 (5%)
    await vaiFalhar(() => s.corrigirMovimento(p2.id, { valor: 44 }, { motivo }, 'Gil', 'atendente', GERENTE), 403, LIMITE('10,00', 'nesta conta')); // 89 (11%)
    await s.corrigirMovimento(p2.id, { valor: 45 }, { motivo }, 'Gil', 'atendente', GERENTE); // 90 (10%): o teto
    assert.equal((await partes()).reduce((t2, x) => t2 + x.valor, 0), 90);
  });

  await t.test('B · acréscimo pela correção: até R$ 200 a mais na venda, para todos', async () => {
    const num = await pedido('entrega', 'preparo', 100);
    await s.pagarPedido(num, { forma: 'pix', esperado: 100 }, 'Gil', 'atendente', GERENTE);
    await vaiFalhar(() => pagamentoDe(num).then((m) => s.corrigirMovimento(m.id, { valor: 5000 }, { motivo }, 'Gil', 'atendente', GERENTE)), 400, /R\$ 200,00 neste pedido/);
    await vaiFalhar(() => pagamentoDe(num).then((m) => s.corrigirMovimento(m.id, { valor: 5000 }, { motivo }, 'Dono', 'admin', DONO)), 400, /R\$ 200,00/);
    assert.equal((await pagamentoDe(num)).valor, 100);
    await s.corrigirMovimento((await pagamentoDe(num)).id, { valor: 300 }, { motivo }, 'Gil', 'atendente', GERENTE); // exatamente R$ 200 a mais
    assert.equal((await pagamentoDe(num)).valor, 300);
    /* A mensagem do teto e do R$ 200 não muda quem não pode ajustar */
    await vaiFalhar(() => pagamentoDe(num).then((m) => s.corrigirMovimento(m.id, { valor: 250 }, { motivo }, 'Ana', 'atendente', ATENDENTE)), 403, /não permite dar desconto/);
  });

  await t.test('C · desconto em R$ e depois editar o pedido: o teto de quem deu vale no novo total (409)', async () => {
    const itens = [{ id: bebida.id, qtd: 10 }];
    const total = reais(10 * cent(bebida.preco));
    const dez = reais(Math.round(cent(total) / 10));
    const p = await s.criarPedido({ modo: 'local', painel: true, itens, cliente: 'Zé' }, { equipe: true, por: 'Gil', perfil: 'atendente', usuario: GERENTE });
    const aj = await s.ajustarPedido(p.num, { tipo: 'desconto', modo: 'valor', valor: dez, motivo }, 'Gil', 'atendente', GERENTE);
    assert.equal(aj.ajustePedido.teto, 10, 'o desconto guarda o teto de quem deu');
    await vaiFalhar(() => s.editarPedido(p.num, { itens: [{ id: bebida.id, qtd: 2 }] }, 'Gil', GERENTE), 409, /Remova ou altere o desconto antes de editar o pedido: ele passaria do limite de 10%\./);
    /* Aumentar o pedido continua livre (o desconto fica menor em %) */
    const maior = await s.editarPedido(p.num, { itens: [{ id: bebida.id, qtd: 12 }] }, 'Gil', GERENTE);
    assert.ok(Number(maior.total) > total);
    /* Desconto em %: acompanha o novo total (sem trava) */
    const q = await s.criarPedido({ modo: 'local', painel: true, itens, cliente: 'Zé' }, { equipe: true, por: 'Gil', perfil: 'atendente', usuario: GERENTE });
    await s.ajustarPedido(q.num, { tipo: 'desconto', modo: 'percentual', valor: 10, motivo }, 'Gil', 'atendente', GERENTE);
    await s.editarPedido(q.num, { itens: [{ id: bebida.id, qtd: 2 }] }, 'Gil', GERENTE);
    /* O administrador, sem teto: a regra de antes (só trava se o desconto passar do novo total) */
    const r = await s.criarPedido({ modo: 'local', painel: true, itens, cliente: 'Zé' }, { equipe: true, por: 'Dono', perfil: 'admin', usuario: DONO });
    const aj2 = await s.ajustarPedido(r.num, { tipo: 'desconto', modo: 'valor', valor: dez, motivo }, 'Dono', 'admin', DONO);
    assert.equal(aj2.ajustePedido.teto, undefined);
    await s.editarPedido(r.num, { itens: [{ id: bebida.id, qtd: 2 }] }, 'Dono', DONO);
    await vaiFalhar(() => s.editarPedido(r.num, { itens: [{ id: bebida.id, qtd: 1 }] }, 'Dono', DONO), 409, /ficaria maior que o novo total/); // desconto = o novo total
  });

  await t.test('4 · a migração liga os atendentes na mesma transação; migrado e sem perfil usa o do sistema', async () => {
    await db.query("UPDATE usuarios SET perfil_id = NULL, permissoes_mais = '{}', permissoes_menos = '{}', teto_ajuste = NULL");
    await db.query('DELETE FROM perfis');
    await db.query('DELETE FROM caixa_marcos WHERE nome = ANY($1)', [[permissoes.MARCO, permissoes.MARCO_PRONTOS]]);
    const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ('Teste 6b', $1, 'x', 'atendente') RETURNING id", [`at_6b_${Date.now()}`]);
    t.after(() => db.query('DELETE FROM usuarios WHERE id = $1', [u.id]));
    const r = await permissoes.preparar();
    assert.ok(r.migrou && r.ligados >= 1, 'migrou e ligou na mesma chamada');
    const { rows: [sis] } = await db.query("SELECT id, permissoes FROM perfis WHERE sistema = 'atendente'");
    assert.equal((await db.query('SELECT perfil_id FROM usuarios WHERE id = $1', [u.id])).rows[0].perfil_id, sis.id);
    /* Migrado e sem a ligação (ex.: criado por fora): o perfil do sistema, não "nada" */
    await db.query('UPDATE usuarios SET perfil_id = NULL WHERE id = $1', [u.id]);
    const p = await permissoes.daPessoa(u.id);
    assert.deepEqual(p.permissoes, catalogo.limpar(sis.permissoes));
    assert.equal(p.perfilNome, 'Atendente');
    assert.equal(p.perfilId, null, 'continua sem a ligação (a próxima subida liga)');
    const r2 = await permissoes.preparar();
    assert.equal(r2.migrou, null);
    assert.ok(r2.ligados >= 1);
  });

  await t.test('sugestões: excluir perfil em uso dá 409; Configurações recebe os nomes para "quem usa" o caixa', async () => {
    const { rows: [pf] } = await db.query("INSERT INTO perfis (nome, permissoes) VALUES ($1, '{tela.pedidos}') RETURNING id", [`Uso ${Date.now()}`]);
    const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil, perfil_id) VALUES ('Teste uso', $1, 'x', 'atendente', $2) RETURNING id", [`uso_6b_${Date.now()}`, pf.id]);
    t.after(async () => { await db.query('DELETE FROM usuarios WHERE id = $1', [u.id]); await db.query('DELETE FROM perfis WHERE id = $1', [pf.id]); });
    await vaiFalhar(() => permissoes.excluirPerfil(pf.id), 409);
    const { estado } = require('../src/estado');
    const pedir = async (usuario) => { let r; await estado({ query: { v: '' }, usuario, cliente: null, get: () => '', ip: '127.0.0.1' }, { json: (x) => { r = x; } }); return r; };
    const cfg = await pedir({ id: 1, nome: 'Cfg', usuario: 'cfg', perfil: 'atendente', perfilId: 1, permissoes: ['tela.configuracoes'] });
    assert.ok(cfg.usuarios.length > 0, 'os nomes, para escolher "quem usa" cada caixa');
    assert.ok(cfg.usuarios.every((x) => x.nome && !('usuario' in x)), 'sem o login de ninguém');
    const nada = await pedir({ id: 1, nome: 'Nada', usuario: 'nada', perfil: 'atendente', perfilId: 1, permissoes: ['tela.frente'] });
    assert.deepEqual(nada.usuarios, []);
  });
});
