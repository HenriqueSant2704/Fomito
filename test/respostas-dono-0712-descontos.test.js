// Respostas do dono de 07/12, parte 1 (permissões e descontos; PLANO-CAIXA-E-CONFIGURACOES.md, seção 25;
// PENDENCIAS-DO-DONO.md, itens 1, 3, 4 e 7):
//   1 · tirar item já servido da conta da mesa pede "Cancelar pedidos e mesas"; o que ainda não foi servido continua livre;
//   2 · correção de pagamento: o teto de quem corrige conta A MAIS sobre o desconto já autorizado por quem não tem teto;
//   3 · edição de pedido: o desconto em R$ sem teto guardado (do administrador) segue o teto de quem edita;
//   4 · perfil com "Dar desconto ou acréscimo": o limite é obrigatório (0 a 100).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { zerar, pular, abrirGaveta, pagamentosAbertos } = require('./ajuda-banco');
const catalogo = require('../public/compartilhado/js/permissoes.js');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const ler = (arq) => fs.readFileSync(path.join(__dirname, '..', arq), 'utf8');
const GERENTE = { nome: 'Gil', usuario: 'gil', perfil: 'atendente', perfilId: 90, permissoes: [...catalogo.CHAVES], teto: 10 };
const SEM_TETO = { nome: 'Rui', usuario: 'rui', perfil: 'atendente', perfilId: 91, permissoes: [...catalogo.CHAVES], teto: null };
const DONO = { nome: 'Dono', usuario: 'dono', perfil: 'admin', perfilId: null, permissoes: [...catalogo.CHAVES], teto: null };
const SO_COMANDAS = { nome: 'Bia', usuario: 'bia', perfil: 'atendente', perfilId: 94, permissoes: ['tela.comandas'], teto: null };
const motivo = 'Cliente da casa';

/* ---------- Telas (sem banco) ---------- */
test('1 · garçom: a lixeira do item servido só aparece com "Cancelar pedidos"', () => {
  const g = ler('public/garcom/garcom.js');
  assert.match(g, /const podeTirarDa = \(rodada\) => podeTirar && \(rodada\.status !== "servido" \|\| Fomito\.pode\("pedidos\.cancelar"\)\);/);
  assert.match(g, /\$\{podeTirarDa\(r\) \? `<button class="btn-icone btn-icone--sm tirar-item"/);
  const rotas = ler('src/rotas.js');
  assert.match(rotas, /itens\/:j\/tirar', exigirPode\('tela\.comandas'\), grava\(\(req\) => s\.tirarItemComanda\([^)]*nome\(req\), req\.usuario\)\)/);
  assert.match(rotas, /s\.editarPedido\(req\.params\.num, req\.body \|\| \{\}, nome\(req\), req\.usuario\)/);
});

test('4 · Equipe › Perfis: o limite é obrigatório na tela', () => {
  const eq = ler('public/painel/equipe.js');
  assert.doesNotMatch(eq, /Em branco: sem limite em %/);
  assert.match(eq, /Obrigatório, de 0% a 100%\. Para não limitar o desconto, informe 100%\./);
  assert.match(eq, /if \(comDesconto\(\) && t === ""\) return erro\("Informe o limite de desconto do perfil/);
});


/* ---------- Servidor ---------- */
test('respostas do dono de 07/12 · permissões e descontos (servidor)', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const { prepararFrente, cent, reais } = require('./ajuda-frente');
  const { bebida, restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  await abrirGaveta(s, 0, { por: 'Ana' });
  const pedido = async (total = 100) => (await db.query(
    'INSERT INTO pedidos (modo, status, telefone, dados, total) VALUES ($1, $2, NULL, $3, $4) RETURNING num',
    ['entrega', 'preparo', { modo: 'entrega', cliente: 'João', taxa: 0, itens: [], pag: 'pix' }, total])).rows[0].num;
  const pagamentoDe = async (num) => (await pagamentosAbertos(db)).find((x) => x.pedido === num && !x.desfeita);
  const corr = async (num, valor, quem = GERENTE) => s.corrigirMovimento((await pagamentoDe(num)).id, { valor }, { motivo }, quem.nome, quem.perfil, quem);
  let mesaN = 40;
  const mesa = async (total, partes, ajuste = null, quem = DONO) => {
    const n = mesaN++;
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES ($1, $2, $3)', [n, { mesa: n, rodadas: [], abertaPor: 'equipe', abertaEm: Date.now() }, total]);
    const f = await s.fecharComanda(n, { pagamentos: partes.map((valor) => ({ forma: 'pix', valor })), esperado: total, ...(ajuste ? { ajuste } : {}) }, quem.nome, quem.perfil, quem);
    const lista = async () => (await pagamentosAbertos(db)).filter((x) => x.comanda === f.numero && !x.desfeita).sort((a, b) => String(a.id).localeCompare(String(b.id)));
    return { numero: f.numero, lista };
  };

  await t.test('1 · tirar item já servido pede "Cancelar pedidos e mesas"; o que não foi servido continua livre', async () => {
    const LEO = { usuario: 'leo', nome: 'Leo', perfil: 'garcom' };
    await s.lancarNaComanda(9, [{ id: bebida.id, qtd: 3 }], { por: 'garcom', nome: 'Mesa nove', quem: 'Leo', usuario: LEO });
    const c = await s.acrescentarNaConta(9, [{ id: bebida.id, qtd: 2 }], 'Ana'); // o caixa acrescenta: já entra servido
    const servida = c.rodadas.length - 1;
    assert.equal(c.rodadas[servida].status, 'servido');
    assert.notEqual(c.rodadas[0].status, 'servido');
    const tirar = (ri, usuario, qtd = 1) => s.tirarItemComanda(9, ri, 0, { qtd, motivo: 'Cliente desistiu' }, usuario.nome, usuario);
    await vaiFalhar(() => tirar(servida, SO_COMANDAS), 403, /já foi servido\. Para tirá-lo da conta, é preciso a permissão "Cancelar pedidos e mesas"\./);
    await tirar(0, SO_COMANDAS); // ainda não servido: só Comandas
    await tirar(servida, { ...SO_COMANDAS, permissoes: ['tela.comandas', 'pedidos.cancelar'] });
    const fim = await tirar(servida, DONO); // o administrador pode tudo
    assert.equal(fim.rodadas.length, servida, 'a rodada servida ficou vazia e saiu da conta');
    const { rows: [cmd] } = await db.query('SELECT dados FROM comandas WHERE aberta AND mesa = 9');
    assert.deepEqual(cmd.dados.cancelamentos.map((x) => [x.por, x.statusRodada]), [['Bia', c.rodadas[0].status], ['Bia', 'servido'], ['Dono', 'servido']]);
    await s.cancelarComanda(9, { motivo: 'fim do teste' }, 'Dono');
  });

  await t.test('2 · correção: o teto conta a mais sobre o desconto já autorizado pelo administrador', async () => {
    const num = await pedido(100);
    await s.pagarPedido(num, { forma: 'pix', esperado: 100, ajuste: { cobrado: 50, motivo } }, 'Dono', 'admin', DONO); // 50% do administrador
    assert.equal((await pagamentoDe(num)).ajuste.semTeto, true, 'o desconto de quem não tem teto fica marcado');
    const passa = /passa do seu limite de 10% além dos R\$\s50,00 já autorizados \(até R\$\s60,00 de desconto neste pedido\)/;
    await vaiFalhar(() => corr(num, 39.99), 403, passa);
    await corr(num, 40); // 60%: o teto de 10% a mais
    /* Correções seguidas de quem tem teto não somam: cada uma conta sobre o autorizado, não sobre a anterior */
    await vaiFalhar(() => corr(num, 39), 403, passa);
    await corr(num, 45);
    await vaiFalhar(() => corr(num, 35), 403, passa);
    await corr(num, 40);
    assert.equal((await pagamentoDe(num)).valor, 40);
    /* O administrador corrige de novo (70%): o autorizado passa a ser esse */
    await corr(num, 30, DONO);
    await corr(num, 20); // 80%
    await vaiFalhar(() => corr(num, 19.99), 403, /além dos R\$\s70,00 já autorizados \(até R\$\s80,00/);
    /* Para cima continua livre */
    await corr(num, 90);
    /* Depois de o administrador subir (só 30% autorizados), quem tem teto vai até 40% */
    await corr(num, 70, DONO);
    await vaiFalhar(() => corr(num, 59.99), 403, /além dos R\$\s30,00 já autorizados/);
    await corr(num, 60);
  });

  await t.test('2 · desconto do próprio teto não abre espaço; perfil sem limite autoriza; venda antiga sem a marca fica como era', async () => {
    const num = await pedido(100);
    await s.pagarPedido(num, { forma: 'pix', esperado: 100, ajuste: { cobrado: 90, motivo } }, 'Gil', 'atendente', GERENTE);
    assert.equal((await pagamentoDe(num)).ajuste.semTeto, undefined);
    await vaiFalhar(() => corr(num, 89.99), 403, /passa do seu limite de 10% \(até R\$\s10,00 neste pedido\)/);
    /* Perfil sem limite em % (gravado antes da decisão de 07/12) conta como autorizado */
    const num2 = await pedido(100);
    await s.pagarPedido(num2, { forma: 'pix', esperado: 100, ajuste: { cobrado: 70, motivo } }, 'Rui', 'atendente', SEM_TETO);
    await corr(num2, 60);
    await vaiFalhar(() => corr(num2, 59.99), 403, /além dos R\$\s30,00 já autorizados/);
    /* Pagamento sem a marca (de antes desta versão): o teto vale sobre o total, como antes */
    const num3 = await pedido(100);
    await s.pagarPedido(num3, { forma: 'pix', esperado: 100, ajuste: { cobrado: 50, motivo } }, 'Dono', 'admin', DONO);
    await db.query("UPDATE caixa_movimentos SET detalhes = jsonb_set(detalhes, '{ajuste}', (detalhes->'ajuste') - 'semTeto') WHERE pedido = $1", [num3]);
    await vaiFalhar(() => corr(num3, 49), 403, /passa do seu limite de 10% \(até R\$\s10,00 neste pedido\)/);
  });

  await t.test('2 · desconto do botão "Pagamento" do administrador e mesa dividida', async () => {
    const itens = [{ id: bebida.id, qtd: 10 }];
    const total = reais(10 * cent(bebida.preco));
    const p = await s.criarPedido({ modo: 'local', painel: true, itens, cliente: 'Zé' }, { equipe: true, por: 'Dono', perfil: 'admin', usuario: DONO });
    const aj = await s.ajustarPedido(p.num, { tipo: 'desconto', modo: 'percentual', valor: 50, motivo }, 'Dono', 'admin', DONO);
    assert.equal(aj.ajustePedido.semTeto, true);
    const dado = cent(aj.ajustePedido.valor);
    await s.pagarPedido(p.num, { forma: 'pix', esperado: reais(cent(total) - dado) }, 'Ana', 'atendente', { nome: 'Ana', perfil: 'atendente', perfilId: 92, permissoes: catalogo.padraoDoAtendente(false), teto: null });
    const ate = reais(cent(total) - dado - Math.round(cent(total) / 10)); // 50% + 10%
    await vaiFalhar(() => corr(p.num, reais(cent(ate) - 1)), 403, /já autorizados/);
    await corr(p.num, ate);

    /* Mesa de R$ 100 com 50% do administrador, paga em duas partes de R$ 25 */
    const m = await mesa(100, [25, 25], { cobrado: 50, motivo });
    const [p1, p2] = await m.lista();
    await s.corrigirMovimento(p1.id, { valor: 20 }, { motivo }, 'Gil', 'atendente', GERENTE); // conta: 45 (55%)
    await vaiFalhar(() => s.corrigirMovimento(p2.id, { valor: 15 }, { motivo }, 'Gil', 'atendente', GERENTE), 403, /até R\$\s60,00 de desconto nesta conta/);
    await s.corrigirMovimento(p2.id, { valor: 20 }, { motivo }, 'Gil', 'atendente', GERENTE); // 40: 60%
    assert.equal((await m.lista()).reduce((x, y) => x + y.valor, 0), 40);
  });

  await t.test('3 · editar pedido: o desconto em R$ do administrador só trava quando cresce em % e passa do teto de quem edita', async () => {
    const itens = [{ id: bebida.id, qtd: 10 }];
    const total = reais(10 * cent(bebida.preco));
    const trinta = reais(Math.round(cent(total) * 0.3));
    const p = await s.criarPedido({ modo: 'local', painel: true, itens, cliente: 'Zé' }, { equipe: true, por: 'Dono', perfil: 'admin', usuario: DONO });
    const aj = await s.ajustarPedido(p.num, { tipo: 'desconto', modo: 'valor', valor: trinta, motivo }, 'Dono', 'admin', DONO);
    assert.equal(aj.ajustePedido.teto, undefined, 'o administrador não tem teto');
    const recusa = /Remova ou altere o desconto antes de editar o pedido: ele passaria do limite de 10%\./;
    await vaiFalhar(() => s.editarPedido(p.num, { itens: [{ id: bebida.id, qtd: 8 }] }, 'Gil', GERENTE), 409, recusa);
    /* Regra final do dono: acrescentar item (o % cai de 30% para 25%) passa, mesmo com o % acima do teto */
    await s.editarPedido(p.num, { itens: [{ id: bebida.id, qtd: 12 }] }, 'Gil', GERENTE);
    /* Editar sem mudar o total (troca a ordem dos mesmos itens): passa */
    await s.editarPedido(p.num, { itens: [{ id: bebida.id, qtd: 6 }, { id: bebida.id, qtd: 6 }] }, 'Gil', GERENTE);
    /* Reduzir o pedido: o % sobe (25% → 27,3%) e passa do teto, mesmo já estando acima dele antes: recusa */
    await vaiFalhar(() => s.editarPedido(p.num, { itens: [{ id: bebida.id, qtd: 11 }] }, 'Gil', GERENTE), 409, recusa);
    /* 50% do administrador: acrescentar item passa */
    const c50 = await s.criarPedido({ modo: 'local', painel: true, itens, cliente: 'Zé' }, { equipe: true, por: 'Dono', perfil: 'admin', usuario: DONO });
    await s.ajustarPedido(c50.num, { tipo: 'desconto', modo: 'valor', valor: reais(Math.round(cent(total) / 2)), motivo }, 'Dono', 'admin', DONO);
    await s.editarPedido(c50.num, { itens: [{ id: bebida.id, qtd: 11 }] }, 'Gil', GERENTE);
    /* Sem teto (perfil sem limite ou administrador): livre */
    await s.editarPedido(p.num, { itens: [{ id: bebida.id, qtd: 8 }] }, 'Rui', SEM_TETO);
    await s.editarPedido(p.num, { itens: [{ id: bebida.id, qtd: 6 }] }, 'Dono', DONO);
    /* Desconto em R$ do administrador que cabe no teto de quem edita: passa */
    const q = await s.criarPedido({ modo: 'local', painel: true, itens, cliente: 'Zé' }, { equipe: true, por: 'Dono', perfil: 'admin', usuario: DONO });
    await s.ajustarPedido(q.num, { tipo: 'desconto', modo: 'valor', valor: reais(Math.round(cent(total) * 0.05)), motivo }, 'Dono', 'admin', DONO);
    await s.editarPedido(q.num, { itens: [{ id: bebida.id, qtd: 6 }] }, 'Gil', GERENTE); // 8,3%
    await vaiFalhar(() => s.editarPedido(q.num, { itens: [{ id: bebida.id, qtd: 4 }] }, 'Gil', GERENTE), 409, recusa); // 12,5%
    /* Desconto em %: acompanha o total, sem trava */
    const r = await s.criarPedido({ modo: 'local', painel: true, itens, cliente: 'Zé' }, { equipe: true, por: 'Dono', perfil: 'admin', usuario: DONO });
    await s.ajustarPedido(r.num, { tipo: 'desconto', modo: 'percentual', valor: 40, motivo }, 'Dono', 'admin', DONO);
    await s.editarPedido(r.num, { itens: [{ id: bebida.id, qtd: 2 }] }, 'Gil', GERENTE);
  });

  await t.test('4 · perfil com desconto: limite obrigatório de 0 a 100; os gravados sem número ficam como estão', async () => {
    const permissoes = require('../src/permissoes');
    const SUF = String(Date.now()).slice(-6);
    t.after(() => db.query("DELETE FROM perfis WHERE nome LIKE 'R0712 %'"));
    const com = ['tela.pedidos', 'pedidos.desconto'];
    for (const teto of [undefined, null, '', '  ']) {
      await vaiFalhar(() => permissoes.salvarPerfil(null, { nome: `R0712 a ${SUF}`, permissoes: com, teto }), 400, /^Informe o limite de desconto do perfil, de 0% a 100%\. Para não limitar, informe 100%\.$/);
    }
    for (const teto of [-1, 100.01, 'dez']) await vaiFalhar(() => permissoes.salvarPerfil(null, { nome: `R0712 a ${SUF}`, permissoes: com, teto }), 400, /de 0% a 100%/);
    await vaiFalhar(() => permissoes.salvarPerfil(null, { nome: `R0712 a ${SUF}`, permissoes: ['tela.pedidos'], teto: 10 }), 400, /só vale com a permissão "Dar desconto/);
    assert.equal((await permissoes.salvarPerfil(null, { nome: `R0712 zero ${SUF}`, permissoes: com, teto: 0 })).teto, 0, '0: só acréscimo');
    const cem = await permissoes.salvarPerfil(null, { nome: `R0712 cem ${SUF}`, permissoes: com, teto: '100' });
    assert.equal(cem.teto, 100, 'sem limite = 100');
    assert.equal((await permissoes.salvarPerfil(null, { nome: `R0712 sem ${SUF}`, permissoes: ['tela.pedidos'] })).teto, null, 'sem desconto, sem limite');
    /* Perfil gravado antes, com desconto e sem número: nada é reescrito */
    await db.query("INSERT INTO perfis (nome, permissoes, teto_ajuste) VALUES ($1, $2, NULL)", [`R0712 antigo ${SUF}`, com]);
    await permissoes.preparar();
    const antigo = (await permissoes.listarPerfis()).perfis.find((p) => p.nome === `R0712 antigo ${SUF}`);
    assert.equal(antigo.teto, null);
    /* Salvar de novo esse perfil pede o número */
    await vaiFalhar(() => permissoes.salvarPerfil(antigo.id, { nome: antigo.nome, permissoes: com }), 400, /Informe o limite/);
  });
});
