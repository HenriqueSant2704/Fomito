// Respostas do dono de 07/12, parte 1 (permissões e descontos; PLANO-CAIXA-E-CONFIGURACOES.md, seção 25;
// PENDENCIAS-DO-DONO.md, itens 1, 3, 4 e 7):
//   1 · tirar item já servido da conta da mesa pede "Cancelar pedidos e mesas"; o que ainda não foi servido continua livre;
//   2 · correção de pagamento: o teto de quem corrige vale sobre o valor já autorizado por quem não tem teto;
//   3 · edição de pedido: o limite é sempre o de quem edita (sem a permissão de desconto: 0); só trava se o % cresce;
//   4 · perfil com "Dar desconto ou acréscimo": o limite é obrigatório (0 a 100); e o da pessoa, quando só ela dá desconto;
//   6 · editar pedido e tirar item recusam sem saber quem faz.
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
  /* 07/12 (perfil Cozinha): depois da guarda, o passo comValores (sem "Ver valores dos pedidos" não mexe na conta da mesa) */
  assert.match(rotas, /itens\/:j\/tirar', exigirPode\('tela\.comandas'\), comValores, grava\(\(req\) => s\.tirarItemComanda\([^)]*nome\(req\), req\.usuario\)\)/);
  assert.match(rotas, /s\.editarPedido\(req\.params\.num, req\.body \|\| \{\}, nome\(req\), req\.usuario\)/);
});

test('4 · Equipe › Perfis: o limite é obrigatório na tela', () => {
  const eq = ler('public/painel/equipe.js');
  assert.doesNotMatch(eq, /Em branco: sem limite em %/);
  assert.match(eq, /Obrigatório, de 0% a 100%\. Para não limitar o desconto, informe 100%\./);
  assert.match(eq, /if \(comDesconto\(\) && t === ""\) return erro\("Informe o limite de desconto do perfil/);
  /* P1 da revisão: desconto liberado só para a pessoa pede o limite dela. Desde a Equipe padronizada (07/12) o resumo saiu
     da janela: o 0% fica na dica do limite (title do campo) e no servidor (tetoDe) */
  assert.match(eq, /const tetoObrigatorio = \(\) => \{ const p = perfilEscolhido\(\); return !!p && !p\.permissoes\.includes\("pedidos\.desconto"\) && st\.ajuste\["pedidos\.desconto"\] === "mais"; \};/);
  assert.match(eq, /if \(tetoObrigatorio\(\) && t === ""\) return erro\("Informe o limite de desconto só desta pessoa/);
  assert.match(eq, /title="\$\{eqEsc\(dicaTeto\(\)\)\}"/);
  assert.match(eq, /Em branco, a pessoa fica com 0% \(dá acréscimo, mas não desconto\)/);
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

  await t.test('2 · correção: o teto vale sobre o valor já autorizado (R$ 70 → até R$ 63; R$ 50 → até R$ 45)', async () => {
    /* Exemplo do dono: 30% do administrador num pedido de R$ 100 (pago R$ 70) e Gerente com 10% */
    const c = await pedido(100);
    await s.pagarPedido(c, { forma: 'pix', esperado: 100, ajuste: { cobrado: 70, motivo } }, 'Dono', 'admin', DONO);
    assert.equal((await pagamentoDe(c)).ajuste.semTeto, true, 'o desconto de quem não tem teto fica marcado');
    const aos70 = /passa do seu limite de 10% sobre o valor já autorizado \(R\$\s70,00\): o mínimo a cobrar neste pedido é R\$\s63,00\./;
    await vaiFalhar(() => corr(c, 62.99), 403, aos70);
    await corr(c, 63);
    /* 50% do administrador (pago R$ 50): até R$ 45 */
    const num = await pedido(100);
    await s.pagarPedido(num, { forma: 'pix', esperado: 100, ajuste: { cobrado: 50, motivo } }, 'Dono', 'admin', DONO);
    const aos50 = /sobre o valor já autorizado \(R\$\s50,00\): o mínimo a cobrar neste pedido é R\$\s45,00\./;
    await vaiFalhar(() => corr(num, 44.99), 403, aos50);
    await corr(num, 45);
    /* Correções seguidas de quem tem teto não somam: cada uma conta sobre o autorizado, não sobre a anterior (C2 da revisão) */
    await vaiFalhar(() => corr(num, 44), 403, aos50);
    await corr(num, 100); // para cima: livre
    await vaiFalhar(() => corr(num, 40), 403, aos50);
    await corr(num, 45);
    /* O administrador corrige de novo (pago R$ 30): o autorizado passa a ser esse (até R$ 27) */
    await corr(num, 30, DONO);
    await vaiFalhar(() => corr(num, 26.99), 403, /\(R\$\s30,00\): o mínimo a cobrar neste pedido é R\$\s27,00/);
    await corr(num, 27);
    /* C1 da revisão: o administrador desfaz o desconto (corrige para R$ 100): o limite volta a ser sobre o pedido inteiro */
    await corr(num, 100, DONO);
    await vaiFalhar(() => corr(num, 89.99), 403, /passa do seu limite de 10% \(até R\$\s10,00 neste pedido\)/);
    await corr(num, 90);
    /* C6: perfil com 0% não diminui nada sobre o autorizado; para cima e de volta, sim */
    const ZERO = { nome: 'Zeca', usuario: 'zeca', perfil: 'atendente', perfilId: 96, permissoes: ['tela.pedidos', 'pedidos.desconto', 'pagamentos.corrigir', 'tela.movimentacoes'], teto: 0 };
    const d = await pedido(100);
    await s.pagarPedido(d, { forma: 'pix', esperado: 100, ajuste: { cobrado: 50, motivo } }, 'Dono', 'admin', DONO);
    await vaiFalhar(() => corr(d, 49.99, ZERO), 403, /limite de 0%/);
    await corr(d, 60, ZERO);
    await corr(d, 50, ZERO);
    /* C7: acréscimo do administrador não abre espaço para desconto: o teto vale sobre o pedido */
    const e = await pedido(100);
    await s.pagarPedido(e, { forma: 'pix', esperado: 100, ajuste: { cobrado: 120, motivo } }, 'Dono', 'admin', DONO);
    await vaiFalhar(() => corr(e, 89.99), 403, /\(até R\$\s10,00 neste pedido\)/);
    await corr(e, 90);
  });

  await t.test('2 · desconto do próprio teto não abre espaço; perfil sem limite autoriza; venda antiga sem a marca fica como era', async () => {
    const num = await pedido(100);
    await s.pagarPedido(num, { forma: 'pix', esperado: 100, ajuste: { cobrado: 90, motivo } }, 'Gil', 'atendente', GERENTE);
    assert.equal((await pagamentoDe(num)).ajuste.semTeto, undefined);
    await vaiFalhar(() => corr(num, 89.99), 403, /passa do seu limite de 10% \(até R\$\s10,00 neste pedido\)/);
    /* Perfil sem limite em % (gravado antes da decisão de 07/12) conta como autorizado: pago R$ 70 → até R$ 63 */
    const num2 = await pedido(100);
    await s.pagarPedido(num2, { forma: 'pix', esperado: 100, ajuste: { cobrado: 70, motivo } }, 'Rui', 'atendente', SEM_TETO);
    await corr(num2, 63);
    await vaiFalhar(() => corr(num2, 62.99), 403, /valor já autorizado \(R\$\s70,00\)/);
    /* Pagamento sem a marca (de antes desta versão): o teto vale sobre o total, como antes */
    const num3 = await pedido(100);
    await s.pagarPedido(num3, { forma: 'pix', esperado: 100, ajuste: { cobrado: 50, motivo } }, 'Dono', 'admin', DONO);
    await db.query("UPDATE caixa_movimentos SET detalhes = jsonb_set(detalhes, '{ajuste}', (detalhes->'ajuste') - 'semTeto') WHERE pedido = $1", [num3]);
    await vaiFalhar(() => corr(num3, 49), 403, /passa do seu limite de 10% \(até R\$\s10,00 neste pedido\)/);
  });

  await t.test('2 · desconto do botão "Pagamento" do administrador, mesa dividida e redivisão', async () => {
    const itens = [{ id: bebida.id, qtd: 10 }];
    const total = reais(10 * cent(bebida.preco));
    const p = await s.criarPedido({ modo: 'local', painel: true, itens, cliente: 'Zé' }, { equipe: true, por: 'Dono', perfil: 'admin', usuario: DONO });
    const aj = await s.ajustarPedido(p.num, { tipo: 'desconto', modo: 'percentual', valor: 50, motivo }, 'Dono', 'admin', DONO);
    assert.equal(aj.ajustePedido.semTeto, true);
    const pago = cent(total) - cent(aj.ajustePedido.valor);
    await s.pagarPedido(p.num, { forma: 'pix', esperado: reais(pago) }, 'Ana', 'atendente', { nome: 'Ana', perfil: 'atendente', perfilId: 92, permissoes: catalogo.padraoDoAtendente(false), teto: null });
    const minimo = reais(pago - Math.round(pago / 10)); // 10% sobre o que já foi autorizado
    await vaiFalhar(() => corr(p.num, reais(cent(minimo) - 1)), 403, /valor já autorizado/);
    await corr(p.num, minimo);

    /* Mesa de R$ 100 com 50% do administrador, paga em duas partes de R$ 25: até R$ 45 na conta */
    const m = await mesa(100, [25, 25], { cobrado: 50, motivo });
    const [p1, p2] = await m.lista();
    await s.corrigirMovimento(p1.id, { valor: 22 }, { motivo }, 'Gil', 'atendente', GERENTE); // conta: 47
    await vaiFalhar(() => s.corrigirMovimento(p2.id, { valor: 22.99 }, { motivo }, 'Gil', 'atendente', GERENTE), 403, /o mínimo a cobrar nesta conta é R\$\s45,00/);
    await s.corrigirMovimento(p2.id, { valor: 23 }, { motivo }, 'Gil', 'atendente', GERENTE); // 45
    assert.equal((await m.lista()).reduce((x, y) => x + y.valor, 0), 45);
    /* C5: redivisão depois do desconto do administrador: o autorizado continua o mesmo (até R$ 45) */
    const m2 = await mesa(100, [50], { cobrado: 50, motivo });
    await s.redividirComanda(m2.numero, { pessoas: 2, motivo: 'eram dois' }, 'Ana');
    const [, q2] = await m2.lista();
    await vaiFalhar(() => s.corrigirMovimento(q2.id, { valor: 19.99 }, { motivo }, 'Gil', 'atendente', GERENTE), 403, /nesta conta é R\$\s45,00/);
    await s.corrigirMovimento(q2.id, { valor: 20 }, { motivo }, 'Gil', 'atendente', GERENTE);
  });

  await t.test('3 · editar pedido: o limite é o de quem edita; só trava quando o desconto cresce em % e passa dele', async () => {
    const itens = [{ id: bebida.id, qtd: 10 }];
    const total = reais(10 * cent(bebida.preco));
    const pct = (p) => reais(Math.round(cent(total) * p));
    const novo = async (quem = DONO) => (await s.criarPedido({ modo: 'local', painel: true, itens, cliente: 'Zé' }, { equipe: true, por: quem.nome, perfil: quem.perfil, usuario: quem })).num;
    const descontoR = (num, valor, quem = DONO) => s.ajustarPedido(num, { tipo: 'desconto', modo: 'valor', valor, motivo }, quem.nome, quem.perfil, quem);
    const editar = (num, qtd, quem) => s.editarPedido(num, { itens: [{ id: bebida.id, qtd }] }, quem.nome, quem);
    const recusa = /Remova ou altere o desconto antes de editar o pedido: ele passaria do limite de 10%\./;
    const semDesconto = /Remova ou altere o desconto antes de editar o pedido: com o pedido menor, ele passaria a pesar mais, e seu acesso não permite dar desconto\./;
    const ATENDENTE = { nome: 'Ana', usuario: 'ana', perfil: 'atendente', perfilId: 92, permissoes: catalogo.padraoDoAtendente(false), teto: null };
    const CAIXA = { nome: 'Cid', usuario: 'cid', perfil: 'atendente', perfilId: 93, permissoes: catalogo.limpar(['tela.frente', 'tela.pedidos', 'tela.comandas', 'tela.caixas', 'caixa.abrir_fechar', 'caixa.movimentar', 'tela.movimentacoes', 'pedidos.cancelar']), teto: null };
    const VINTE = { nome: 'Vina', usuario: 'vina', perfil: 'atendente', perfilId: 95, permissoes: [...catalogo.CHAVES], teto: 20 };

    /* E1 da revisão: Atendente padrão e Caixa (sem a permissão de desconto) não fazem o desconto crescer em % */
    for (const quem of [ATENDENTE, CAIXA]) {
      const p = await novo();
      await descontoR(p, pct(0.3));
      await vaiFalhar(() => editar(p, 4, quem), 409, semDesconto);
      await editar(p, 12, quem); // acrescentar item: o % cai, sempre pode
      await editar(p, 12, quem); // sem mudar o total: pode
      await vaiFalhar(() => editar(p, 11, quem), 409, semDesconto);
    }
    /* Gerente (10%) com 30% do administrador */
    const p = await novo();
    await descontoR(p, pct(0.3));
    await vaiFalhar(() => editar(p, 8, GERENTE), 409, recusa);
    await editar(p, 12, GERENTE); // o % cai de 30% para 25%: passa, mesmo acima do teto
    await s.editarPedido(p, { itens: [{ id: bebida.id, qtd: 6 }, { id: bebida.id, qtd: 6 }] }, 'Gil', GERENTE); // mesmo total
    await vaiFalhar(() => editar(p, 11, GERENTE), 409, recusa); // 25% → 27,3%: cresce e passa do teto
    /* Sem teto (perfil antigo sem limite, administrador): livre */
    await editar(p, 8, SEM_TETO);
    await editar(p, 6, DONO);
    /* Desconto de um perfil de 20%, editado pelo Gerente (10%): vale o limite de quem edita (E2) */
    const v = await novo(VINTE);
    const aj = await descontoR(v, pct(0.1), VINTE);
    assert.equal(aj.ajustePedido.teto, 20, 'o teto de quem deu continua guardado, só não vale na edição');
    await vaiFalhar(() => editar(v, 8, GERENTE), 409, recusa); // 12,5%
    await editar(v, 8, VINTE); // 12,5% cabe nos 20% de quem edita
    /* Desconto do Gerente editado pelo administrador: passa (E3) */
    const g = await novo(GERENTE);
    await descontoR(g, pct(0.1), GERENTE);
    await editar(g, 5, DONO);
    /* Desconto em R$ do administrador que cabe no teto de quem edita: passa */
    const q = await novo();
    await descontoR(q, pct(0.05));
    await editar(q, 6, GERENTE); // 8,3%
    await vaiFalhar(() => editar(q, 4, GERENTE), 409, recusa); // 12,5%
    /* Desconto em %: acompanha o total, sem trava, para qualquer um */
    const r = await novo();
    await s.ajustarPedido(r, { tipo: 'desconto', modo: 'percentual', valor: 40, motivo }, 'Dono', 'admin', DONO);
    await editar(r, 2, ATENDENTE);
  });

  await t.test('6 · editarPedido e tirarItemComanda recusam sem saber quem faz', async () => {
    const p = await s.criarPedido({ modo: 'local', painel: true, itens: [{ id: bebida.id, qtd: 2 }], cliente: 'Zé' }, { equipe: true, por: 'Dono', perfil: 'admin', usuario: DONO });
    await vaiFalhar(() => s.editarPedido(p.num, { itens: [{ id: bebida.id, qtd: 1 }] }, 'Ana'), 403, /Não foi possível identificar quem está editando o pedido/);
    await vaiFalhar(() => s.tirarItemComanda(9, 0, 0, { qtd: 1, motivo: 'teste' }, 'Ana'), 403, /Não foi possível identificar quem está tirando o item/);
  });

  await t.test('4 e 5 · limite só da pessoa: obrigatório quando só ela tem desconto; aceita 0%', async () => {
    const permissoes = require('../src/permissoes');
    const SUF = String(Date.now()).slice(-6);
    await permissoes.preparar(); // outros arquivos apagam os perfis: garante o do sistema e os prontos
    const { rows: [sistema] } = await db.query("SELECT id FROM perfis WHERE sistema = 'atendente'");
    const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil) VALUES ('Teste 0712', $1, 'x', 'atendente') RETURNING id", [`p0712_${SUF}`]);
    t.after(() => db.query('DELETE FROM usuarios WHERE id = $1', [u.id]));
    const salvar = (corpo, perfilId = sistema.id) => db.tx((c) => permissoes.acertarTipo(c, u.id, 'atendente', permissoes.lerAcesso({ perfilId, ...corpo })));
    const tetoGravado = async () => (await db.query('SELECT teto_ajuste FROM usuarios WHERE id = $1', [u.id])).rows[0].teto_ajuste;
    /* O perfil do sistema (Atendente) não dá desconto: liberar só para a pessoa pede o limite dela */
    for (const teto of [undefined, null, '', '  ']) {
      await vaiFalhar(() => salvar({ mais: ['pedidos.desconto'], teto }), 400, /^Informe o limite de desconto só desta pessoa, de 0% a 100%: o perfil dela não dá desconto\. Para não limitar, informe 100%\.$/);
    }
    for (const teto of [-1, 101, 'dez']) await vaiFalhar(() => salvar({ mais: ['pedidos.desconto'], teto }), 400, /de 0% a 100%/);
    await salvar({ mais: ['pedidos.desconto'], teto: 0 });
    assert.equal(Number(await tetoGravado()), 0, '0%: só acréscimo');
    assert.equal((await permissoes.daPessoa(u.id)).teto, 0);
    await salvar({ mais: ['pedidos.desconto'], teto: '7,5' });
    assert.equal(Number(await tetoGravado()), 7.5);
    /* Sem a permissão, o limite não vale (como antes); de volta ao perfil, sem limite */
    await vaiFalhar(() => salvar({ mais: [], teto: 5 }), 400, /só vale com a permissão "Dar desconto/);
    await salvar({ mais: [], teto: null });
    assert.equal(await tetoGravado(), null);
    /* Lacuna do salvarPerfil: perfil com desconto, a pessoa liberada sem limite próprio; o perfil perde o desconto e a
       pessoa fica com 0 (dá acréscimo, não desconto) até o administrador informar o limite dela */
    const perfilDesc = await permissoes.salvarPerfil(null, { nome: `R0712 lib ${SUF}`, permissoes: ['tela.pedidos', 'pedidos.desconto'], teto: 15 });
    t.after(() => db.query('DELETE FROM perfis WHERE id = $1', [perfilDesc.id]));
    await salvar({ mais: ['pedidos.desconto'], teto: null }, perfilDesc.id); // o perfil dá desconto: em branco, vale o dele
    assert.equal((await permissoes.daPessoa(u.id)).teto, 15);
    await permissoes.salvarPerfil(perfilDesc.id, { nome: perfilDesc.nome, permissoes: ['tela.pedidos'] }); // o perfil perde o desconto
    const pessoa = await permissoes.daPessoa(u.id);
    assert.ok(pessoa.permissoes.includes('pedidos.desconto'), 'a liberação própria continua');
    assert.equal(pessoa.teto, 0, 'sem limite próprio: 0');
    const quem = { nome: 'Teste 0712', perfil: 'atendente', ...pessoa };
    const regras = require('../src/regras');
    assert.throws(() => regras.conferirTeto(quem, 100, 99.99), (e) => e.status === 403 && /limite de 0%/.test(e.message), 'nenhum desconto');
    assert.doesNotThrow(() => regras.conferirTeto(quem, 100, 120), 'acréscimo continua');
    assert.equal((await permissoes.listarEquipe()).find((x) => x.usuario === `p0712_${SUF}`).teto, 0, 'a tela da pessoa mostra 0%');
    /* Com o limite próprio informado, vale o dele */
    await salvar({ mais: ['pedidos.desconto'], teto: 8 }, perfilDesc.id);
    assert.equal((await permissoes.daPessoa(u.id)).teto, 8);
    /* No Gerente (que já dá desconto), em branco continua seguindo o perfil */
    const { rows: [gerente] } = await db.query("SELECT id FROM perfis WHERE nome = 'Gerente'");
    await salvar({ mais: [], teto: null }, gerente.id);
    assert.equal((await permissoes.daPessoa(u.id)).teto, 10);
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
