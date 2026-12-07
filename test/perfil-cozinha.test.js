// Perfil pronto "Cozinha" (decisão do dono, 07/12, PLANO seção 26) e a chave "Ver valores dos pedidos" (pedidos.valores).
//   • O marco permissoes_v3_perfil_cozinha cria o Cozinha uma vez (também com duas subidas ao mesmo tempo); os perfis de
//     antes ganham pedidos.valores e nada mais muda (nome, outras chaves, limite e as pessoas).
//   • Quem tem o Cozinha recebe no /estado os pedidos e as comandas sem valores (só itens, observações e tempo), sem o caixa
//     do dia nem os clientes; Iniciar, Marcar pronto e a rodada em preparo e pronta funcionam (respostas sem valores);
//     receber, cancelar, desconto, editar, lançar e mexer na conta da mesa dão 403.
//   • As telas (Pedidos, detalhe, Comandas e a notinha) escondem os valores; a página inicial é Pedidos.
// Atenção: zerar() não limpa "usuarios" nem "perfis": o teste limpa o que cria.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const jwt = require('jsonwebtoken');
const { zerar, abrirGaveta, pular } = require('./ajuda-banco');
const catalogo = require('../public/compartilhado/js/permissoes.js');

const SUFIXO = String(Date.now()).slice(-6);
const COZINHA = ['tela.pedidos', 'tela.comandas'];
/* Nada disto pode aparecer, em nível nenhum, nos pedidos e nas comandas de quem não vê valores */
const PROIBIDAS = ['total', 'preco', 'pag', 'troco', 'taxa', 'pagamentos', 'pagoCom', 'recebido', 'trocoDado', 'ajusteValor', 'ajustePedido',
  'ajusteValorHistorico', 'servicoConta', 'servicoMesa', 'servico', 'palavra', 'telefone', 'rua', 'endereco', 'pagoAntes', 'pagoAntecipado',
  'estorno', 'desfeita', 'convenio', 'acrescimos', 'recebidoJunto', 'edicoes', 'forma', 'correcoes', 'cobrado'];
const chaves = (v, achadas = new Set()) => {
  if (Array.isArray(v)) v.forEach((x) => chaves(x, achadas));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { achadas.add(k); chaves(x, achadas); }
  return achadas;
};
const proibidas = (v) => [...chaves(v)].filter((k) => PROIBIDAS.includes(k));

test('catálogo: "Ver valores dos pedidos" existe, fica no padrão do atendente e a regra é a mesma nas telas e no servidor', () => {
  const c = catalogo.CATALOGO.find((x) => x.chave === 'pedidos.valores');
  assert.ok(c, 'a chave nova está no catálogo');
  assert.equal(c.grupo, 'pedidos');
  assert.equal(c.nome, 'Ver valores dos pedidos (preços, total e pagamento; lançar e receber)');
  assert.ok(catalogo.ATENDENTE_PADRAO.includes('pedidos.valores'), 'o atendente sem perfil vê os valores, como sempre');
  assert.ok(catalogo.padraoDoAtendente(false).includes('pedidos.valores'));
  const servidor = require('../src/permissoes');
  const casos = [
    [null, true, 'cliente'],
    [{ perfil: 'admin', permissoes: [] }, true, 'administrador'],
    [{ perfil: 'garcom', permissoes: [] }, true, 'garçom (fora dos perfis)'],
    [{ perfil: 'motoboy', permissoes: [] }, true, 'motoboy (fora dos perfis)'],
    [{ perfil: 'atendente', perfilId: 1, permissoes: COZINHA }, false, 'Cozinha'],
    [{ perfil: 'atendente', perfilId: 1, permissoes: [...COZINHA, 'pedidos.valores'] }, true, 'com a chave'],
    [{ perfil: 'atendente', perfilId: 1, permissoes: ['tela.frente', 'tela.pedidos'] }, true, 'Frente de caixa vê os valores'],
    [{ perfil: 'atendente', perfilId: 1, permissoes: [] }, false, 'lista vazia'],
    [{ perfil: 'atendente' }, true, 'atendente sem perfil: o padrão de hoje'],
  ];
  for (const [u, ve, nome] of casos) {
    assert.equal(servidor.veValores(u), ve, `servidor: ${nome}`);
    /* Na tela, a sessão sempre vem com a lista (o servidor manda); o atendente sem perfil chega com o padrão */
    const sessao = u && u.perfil === 'atendente' && !u.permissoes ? { ...u, permissoes: catalogo.ATENDENTE_PADRAO } : u;
    assert.equal(catalogo.veValoresNaSessao(sessao), ve, `tela: ${nome}`);
  }
  /* Os perfis prontos */
  assert.deepEqual(servidor.PERFIL_COZINHA, { nome: 'Cozinha', permissoes: COZINHA, teto: null });
  for (const p of servidor.PERFIS_PRONTOS) assert.ok(p.permissoes.includes('pedidos.valores'), `${p.nome} vê os valores`);
  /* Página inicial: a primeira que o perfil vê (Pedidos), e o menu só com Pedidos e Comandas */
  const vistas = catalogo.ORDEM_DAS_SECOES.filter((s) => catalogo.podeNaSessao({ perfil: 'atendente', permissoes: COZINHA }, catalogo.TELA_DA_SECAO[s]));
  assert.deepEqual(vistas, ['pedidos', 'comandas']);
});

test('pedido e comanda sem valores: só o que a cozinha usa', () => {
  const { pedidoSemValores, comandaSemValores, tirarValores } = require('../src/permissoes');
  const pedido = {
    num: 7, status: 'novo', modo: 'entrega', criadoEm: 1, cliente: 'Ana', telefone: '(17) 99999-0000', rua: 'Rua 1, 10', bairro: 'Centro',
    itens: [[3, 2, ['ovo'], 'SEM cebola', 12.5, 'X-Burguer', ['cebola']], [4, 1, [], '', 6, 'Suco 300 ml']], taxa: 5, total: 36, pag: 'dinheiro', troco: 50,
    ajustePedido: { tipo: 'desconto', valor: 2 }, pagoAntes: { em: 1 }, editadoEm: 2, editadoPor: 'Bia', edicoes: [{ total: 30 }], whats: 'Recebido',
  };
  const p = pedidoSemValores(pedido);
  assert.deepEqual(proibidas(p), []);
  assert.deepEqual(p.itens, [[3, 2, ['ovo'], 'SEM cebola', null, 'X-Burguer', ['cebola']], [4, 1, [], '', null, 'Suco 300 ml']]);
  assert.equal(p.semValores, true);
  assert.deepEqual([p.num, p.status, p.modo, p.cliente, p.editadoPor], [7, 'novo', 'entrega', 'Ana', 'Bia']);
  assert.equal(p.bairro, undefined, 'sem o endereço do cliente');
  const comanda = {
    mesa: 3, nome: 'Mesa da Ana', abertaEm: 1, total: 40, palavra: 'batata', telefone: '17999990000', servicoConta: { bp: 1000, valor: 4 },
    pediuConta: true, pagamentos: [{ forma: 'pix', valor: 44 }], ajusteValor: { cobrado: 40 },
    rodadas: [{ hora: 2, status: 'recebido', por: 'qr', nome: 'Ana', login: 'x', itens: [{ id: 3, qtd: 2, preco: 20, nome: 'Lanche', obs: 'Sem sal', extras: [], tam: 'g' }] }],
    cancelamentos: [{ em: 3, por: 'Bia', motivo: 'Desistiu', item: { id: 4, qtd: 1, preco: 6, nome: 'Suco' } }],
  };
  const c = comandaSemValores(comanda);
  assert.deepEqual(proibidas(c), []);
  assert.deepEqual(c.rodadas[0].itens, [{ id: 3, qtd: 2, obs: 'Sem sal', nome: 'Lanche', extras: [], tam: 'g', semValores: true }]);
  assert.equal(c.rodadas[0].semValores, true);
  assert.equal(c.rodadas[0].login, undefined);
  assert.deepEqual(c.cancelamentos, [{ em: 3, por: 'Bia', motivo: 'Desistiu', item: { id: 4, qtd: 1, nome: 'Suco' } }]);
  assert.equal(c.pediuConta, true);
  /* O passo da rota: só para quem não vê valores, e não mexe nos erros */
  const enviado = [];
  const res = { statusCode: 200, json: (x) => enviado.push(x) };
  tirarValores('pedido')({ usuario: { perfil: 'atendente', permissoes: COZINHA } }, res, () => {});
  res.json(pedido);
  assert.equal(enviado.at(-1).total, undefined);
  const res2 = { statusCode: 200, json: (x) => enviado.push(x) };
  tirarValores('pedido')({ usuario: { perfil: 'atendente', permissoes: ['tela.pedidos', 'pedidos.valores'] } }, res2, () => {});
  res2.json(pedido);
  assert.equal(enviado.at(-1).total, 36, 'quem vê os valores recebe tudo');
  assert.throws(() => tirarValores('outro'), /desconhecido/);
});

test('perfil Cozinha (banco e rotas de verdade)', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  const permissoes = require('../src/permissoes');
  const s = require('../src/servicos');
  await loja.carregar();
  const MARCOS = [permissoes.MARCO, permissoes.MARCO_PRONTOS, permissoes.MARCO_COZINHA];
  const criados = [];
  const limpar = async () => {
    await db.query("UPDATE usuarios SET perfil_id = NULL, permissoes_mais = '{}', permissoes_menos = '{}', teto_ajuste = NULL");
    await db.query('DELETE FROM perfis');
    await db.query('DELETE FROM caixa_marcos WHERE nome = ANY($1)', [MARCOS]);
  };
  await limpar();
  t.after(async () => {
    if (criados.length) await db.query('DELETE FROM usuarios WHERE id = ANY($1)', [criados]);
    await limpar();
  });
  const pessoa = async (tipo, perfilId = null, { mais = [], menos = [] } = {}) => {
    const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil, perfil_id, permissoes_mais, permissoes_menos) VALUES ($1, $2, 'x', $3, $4, $5, $6) RETURNING id",
      [`Cozinha ${tipo} ${criados.length}`, `${tipo.slice(0, 4)}_cz_${SUFIXO}_${criados.length}`, tipo, perfilId, mais, menos]);
    criados.push(u.id);
    return { id: u.id, cookie: `fomito_sessao=${jwt.sign({ id: u.id }, process.env.JWT_SECRET)}` };
  };
  const perfilDe = async (nome) => (await db.query('SELECT * FROM perfis WHERE nome = $1', [nome])).rows[0];

  await t.test('o marco cria o Cozinha uma vez (duas subidas juntas); os perfis de antes ganham "Ver valores dos pedidos" e nada mais muda', async () => {
    /* A loja como estava antes: o Atendente do sistema, os prontos e um perfil da loja, sem a chave nova, e uma pessoa com ajustes */
    const antigo = catalogo.padraoDoAtendente(false).filter((k) => k !== 'pedidos.valores');
    const { rows: [sis] } = await db.query("INSERT INTO perfis (nome, permissoes, sistema) VALUES ('Atendente', $1, 'atendente') RETURNING id", [antigo]);
    const { rows: [balcao] } = await db.query("INSERT INTO perfis (nome, permissoes, teto_ajuste) VALUES ('Balcão', '{tela.pedidos,pedidos.desconto}', 5) RETURNING id");
    await db.query('INSERT INTO caixa_marcos (nome, dados) VALUES ($1, $2), ($3, $2)', [permissoes.MARCO, {}, permissoes.MARCO_PRONTOS]);
    const ana = await pessoa('atendente', balcao.id, { mais: ['tela.estoque'], menos: ['pedidos.desconto'] });
    const [r1, r2] = await Promise.all([permissoes.preparar(), permissoes.preparar()]);
    const feitos = [r1.cozinha, r2.cozinha].filter(Boolean);
    assert.equal(feitos.length, 1, 'só uma das subidas faz');
    assert.deepEqual(feitos[0], { criado: true, comValores: ['Atendente', 'Balcão'] });
    const { rows: cozinhas } = await db.query("SELECT * FROM perfis WHERE nome = 'Cozinha'");
    assert.equal(cozinhas.length, 1);
    assert.deepEqual(cozinhas[0].permissoes, COZINHA);
    assert.equal(cozinhas[0].teto_ajuste, null);
    assert.equal(cozinhas[0].sistema, null);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM usuarios WHERE perfil_id = $1', [cozinhas[0].id])).rows[0].n, 0, 'ninguém ligado');
    /* Os de antes: a mesma lista com a chave nova no fim; o resto como estava */
    const b = await perfilDe('Balcão');
    assert.deepEqual(b.permissoes, ['tela.pedidos', 'pedidos.desconto', 'pedidos.valores']);
    assert.equal(Number(b.teto_ajuste), 5);
    assert.deepEqual((await perfilDe('Atendente')).permissoes, [...antigo, 'pedidos.valores']);
    assert.equal((await perfilDe('Atendente')).sistema, 'atendente');
    const { rows: [u] } = await db.query('SELECT perfil_id, permissoes_mais, permissoes_menos FROM usuarios WHERE id = $1', [ana.id]);
    assert.deepEqual([u.perfil_id, u.permissoes_mais, u.permissoes_menos], [balcao.id, ['tela.estoque'], ['pedidos.desconto']], 'a pessoa não muda');
    const { rows: [marco] } = await db.query('SELECT dados FROM caixa_marcos WHERE nome = $1', [permissoes.MARCO_COZINHA]);
    assert.deepEqual(marco.dados, { criado: true, comValores: ['Atendente', 'Balcão'] });
    /* Roda uma vez só: apagado não volta, e a chave tirada de um perfil não volta */
    await db.query("UPDATE perfis SET permissoes = array_remove(permissoes, 'pedidos.valores') WHERE id = $1", [balcao.id]);
    await db.query("DELETE FROM perfis WHERE nome = 'Cozinha'");
    assert.equal((await permissoes.preparar()).cozinha, null);
    assert.equal(await perfilDe('Cozinha'), undefined, 'apagado não volta');
    assert.ok(!(await perfilDe('Balcão')).permissoes.includes('pedidos.valores'), 'o que o dono tirou não volta');
    /* Loja que já tinha um perfil "Cozinha": fica o dela (que ganha a chave, como os outros) */
    await db.query('DELETE FROM caixa_marcos WHERE nome = $1', [permissoes.MARCO_COZINHA]);
    const { rows: [dela] } = await db.query("INSERT INTO perfis (nome, permissoes) VALUES ('Cozinha', '{tela.pedidos,tela.estoque}') RETURNING id");
    const r3 = await permissoes.preparar();
    assert.equal(r3.cozinha.criado, false);
    assert.equal((await perfilDe('Cozinha')).id, dela.id);
    assert.deepEqual((await perfilDe('Cozinha')).permissoes, ['tela.pedidos', 'tela.estoque', 'pedidos.valores']);
    /* Revisão: "COZINHA" (outra grafia) também é o da loja: nenhum "Cozinha" novo */
    await db.query('DELETE FROM caixa_marcos WHERE nome = $1', [permissoes.MARCO_COZINHA]);
    await db.query("UPDATE perfis SET nome = 'COZINHA' WHERE id = $1", [dela.id]);
    assert.equal((await permissoes.preparar()).cozinha.criado, false);
    assert.equal(await perfilDe('Cozinha'), undefined);
    assert.equal((await perfilDe('COZINHA')).id, dela.id);
    await db.query('UPDATE usuarios SET perfil_id = NULL WHERE id = $1', [ana.id]);
  });

  /* Daqui em diante, a loja nova: os três marcos rodam do zero (Atendente, Gerente, Caixa e Cozinha) */
  await limpar();
  const r = await permissoes.preparar();
  assert.ok(r.migrou && r.prontos && r.cozinha?.criado);
  assert.deepEqual(r.cozinha.comValores, [], 'na loja nova, os perfis já nascem com a chave');
  const cozinha = await perfilDe('Cozinha');
  const { rows: [sistema] } = await db.query("SELECT id FROM perfis WHERE sistema = 'atendente'");
  const cz = await pessoa('atendente', cozinha.id);
  const atendente = await pessoa('atendente', sistema.id);

  const { subir } = require('./ajuda-servidor');
  const sv = await subir(db);
  t.after(sv.fechar);
  const chamar = async (metodo, url, quem, corpo) => {
    const x = await sv.chamar(metodo, `/api${url}`, { corpo, cookie: quem.cookie, headers: { 'X-Forwarded-For': `10.9.${criados.length}.1` } });
    return { status: x.status, corpo: x.json };
  };

  const { prepararFrente } = require('./ajuda-frente');
  const frente = await prepararFrente(db, loja);
  t.after(frente.restaurar);
  await abrirGaveta(s, 0);
  const { lanche, bebida } = frente;
  const entrega = await s.criarPedido({ painel: true, modo: 'entrega', cliente: 'Lucas', telefone: '17992319542', rua: 'Rua 6', numero: '10', bairro: 'Centro', pag: 'dinheiro', troco: 500, itens: [{ id: lanche.id, qtd: 2, obs: 'Bem passado' }] }, { equipe: true });
  const retirada = await s.criarPedido({ painel: true, modo: 'local', cliente: 'Bia', telefone: '17992319543', itens: [{ id: lanche.id, qtd: 1 }] }, { equipe: true });
  const GIL = { nome: 'Gil', usuario: 'gil', perfil: 'garcom' };
  await s.lancarNaComanda(4, [{ id: lanche.id, qtd: 3, obs: 'Sem sal' }, { id: bebida.id, qtd: 1 }], { nome: 'Mesa da Carla', por: 'garcom', quem: 'Gil', usuario: GIL });

  await t.test('/estado: pedidos e comandas sem valores, sem o caixa do dia e sem os clientes', async () => {
    const e = await chamar('GET', '/estado', cz);
    assert.equal(e.status, 200);
    assert.deepEqual(e.corpo.sessao.permissoes, COZINHA);
    assert.equal(e.corpo.sessao.perfilNome, 'Cozinha');
    const p = e.corpo.pedidos.find((x) => x.num === entrega.num);
    assert.ok(p && e.corpo.pedidos.every((x) => x.semValores), 'os pedidos vêm marcados');
    assert.deepEqual(proibidas(e.corpo.pedidos), [], 'pedidos');
    assert.deepEqual(p.itens[0].slice(0, 6), [lanche.id, 2, [], 'Bem passado', null, lanche.nome], 'o item sem o preço');
    assert.equal(p.cliente, 'Lucas');
    const mesa = e.corpo.comandas.abertas.find((c) => c.mesa === 4);
    assert.ok(mesa && mesa.semValores);
    assert.deepEqual(proibidas(e.corpo.comandas), [], 'comandas');
    assert.deepEqual(mesa.rodadas[0].itens.map((i) => [i.nome, i.qtd, i.obs]), [[lanche.nome, 3, 'Sem sal']]);
    assert.equal(mesa.rodadas[1].semCozinha, true, 'a bebida (sem cozinha) também aparece, sem valor');
    assert.deepEqual(e.corpo.clientes, [], 'sem os clientes');
    assert.deepEqual(e.corpo.caixa.novo, { caixas: [] }, 'sem o caixa do dia');
    assert.deepEqual(e.corpo.caixa.receber, []);
    assert.deepEqual(Object.keys(e.corpo.caixa.aberto).sort(), ['abertoEm', 'dia', 'id'].concat(e.corpo.caixa.aberto.dias ? ['dias'] : []).sort(), 'do turno, só se está aberto e de que dia');
    assert.equal(e.corpo.caixa.turno.caixa, 'aberto');
    assert.deepEqual(e.corpo.usuarios, []);
    /* Revisão: as mesas sem o código do QR (com ele, ?tela=cliente&m=código mostraria o total da comanda) */
    assert.ok(e.corpo.mesas.length > 0, 'a loja de teste tem mesas');
    assert.ok(e.corpo.mesas.every((m) => Object.keys(m).join() === 'numero'), JSON.stringify(e.corpo.mesas.slice(0, 2)));
    /* O atendente de antes (vê os valores) recebe tudo, como sempre */
    const a = await chamar('GET', '/estado', atendente);
    const pa = a.corpo.pedidos.find((x) => x.num === entrega.num);
    assert.equal(pa.total, entrega.total);
    assert.equal(pa.semValores, undefined);
    assert.ok(a.corpo.comandas.abertas.find((c) => c.mesa === 4).total > 0);
    assert.ok(a.corpo.clientes.length > 0 && a.corpo.caixa.novo.caixas.length > 0);
    assert.ok(a.corpo.mesas.every((m) => m.codigo), 'quem vê os valores recebe o código do QR');
  });

  await t.test('Iniciar, Marcar pronto e a rodada da mesa em preparo e pronta (respostas sem valores)', async () => {
    let x = await chamar('POST', `/pedidos/${entrega.num}/avancar`, cz, { de: 'novo' });
    assert.equal(x.status, 200, JSON.stringify(x.corpo));
    assert.equal(x.corpo.status, 'preparo');
    assert.deepEqual(proibidas(x.corpo), []);
    x = await chamar('POST', `/pedidos/${entrega.num}/avancar`, cz, { de: 'preparo' });
    assert.equal(x.status, 200);
    assert.equal(x.corpo.status, 'pronto');
    for (const de of ['novo', 'preparo']) assert.equal((await chamar('POST', `/pedidos/${retirada.num}/avancar`, cz, { de })).status, 200, `retirada ${de}`);
    x = await chamar('POST', '/comandas/4/rodadas/0', cz, { status: 'preparo' });
    assert.equal(x.status, 200, JSON.stringify(x.corpo));
    assert.equal(x.corpo.rodadas[0].status, 'preparo');
    assert.deepEqual(proibidas(x.corpo), [], 'a resposta da rodada sem valores');
    x = await chamar('POST', '/comandas/4/rodadas/0', cz, { status: 'pronto' });
    assert.equal(x.status, 200);
    assert.equal(x.corpo.rodadas[0].status, 'pronto');
  });

  await t.test('403 em receber, cancelar, desconto, editar, lançar e mexer na conta da mesa', async () => {
    const novo = await s.criarPedido({ painel: true, modo: 'local', cliente: 'Caio', telefone: '17992319544', itens: [{ id: lanche.id, qtd: 1 }] }, { equipe: true });
    const recusas = [
      ['POST', `/pedidos/${retirada.num}/avancar`, { de: 'pronto', forma: 'dinheiro', recebido: 100 }, 'receber a retirada'],
      ['POST', `/pedidos/${novo.num}/pagar`, { forma: 'pix', esperado: novo.total }, 'registrar pagamento'],
      ['POST', `/pedidos/${novo.num}/ajuste`, { tipo: 'desconto', modo: 'valor', valor: 1, motivo: 'Cliente fiel' }, 'desconto'],
      ['POST', `/pedidos/${novo.num}/cancelar`, { motivo: 'Cliente desistiu' }, 'cancelar'],
      ['GET', `/pedidos/${novo.num}/devolucao`, undefined, 'devolução'],
      ['POST', `/pedidos/${novo.num}/editar`, { itens: [{ id: lanche.id, qtd: 2 }] }, 'editar'],
      ['POST', '/pedidos', { painel: true, modo: 'local', cliente: 'Davi', telefone: '17992319545', itens: [{ id: lanche.id, qtd: 1 }] }, 'Lançar pedido'],
      ['POST', '/clientes/buscar', { telefone: '17992319542' }, 'buscar cliente'],
      ['POST', '/comandas/lancar', { mesa: 4, itens: [{ id: lanche.id, qtd: 1 }] }, 'lançar na mesa'],
      ['POST', '/comandas/conta', { mesa: 4 }, 'mandar a mesa para o caixa'],
      ['POST', '/comandas/4/fechar', { pagamentos: [{ forma: 'pix', valor: 1 }] }, 'fechar a conta'],
      ['POST', '/comandas/4/servico', { aplicar: false }, 'serviço da mesa'],
      ['POST', '/comandas/4/rodadas/0/itens/0/tirar', { qtd: 1, motivo: 'Acabou' }, 'tirar item'],
      ['POST', '/comandas/4/rodadas/0/cancelar', { motivo: 'Mesa incorreta' }, 'cancelar o pedido da mesa'],
      ['POST', '/comandas/4/cancelar', { motivo: 'Mesa incorreta' }, 'cancelar a comanda'],
      ['POST', '/comandas/4/palavra', { palavra: 'batata' }, 'trocar a palavra-chave'],
      ['GET', '/convenios/nomes', undefined, 'clientes do convênio'],
      ['GET', '/financeiro/contas', undefined, 'caixas'],
      /* Revisão (decisão do dono): mesas no salão, QR das mesas e "Recebendo pedidos"; servir a rodada fica com quem tem os valores */
      ['POST', '/loja/mesas', { mesas: 3 }, 'mesas no salão'],
      ['POST', '/loja/aberta', { aberta: false }, 'Recebendo pedidos'],
      ['GET', '/mesas/imprimir', undefined, 'imprimir os QR das mesas'],
      ['GET', '/mesas/1/qr.svg', undefined, 'QR de uma mesa'],
      ['POST', '/comandas/4/rodadas/0', { status: 'servido' }, 'marcar a rodada como servida'],
    ];
    for (const [metodo, url, corpo, nome] of recusas) {
      const x = await chamar(metodo, url, cz, corpo);
      assert.equal(x.status, 403, `${nome}: ${JSON.stringify(x.corpo)}`);
    }
    /* Nada mudou: o pedido continua novo, a retirada pronta e a mesa com os mesmos itens */
    const { rows: [n] } = await db.query('SELECT status, dados FROM pedidos WHERE num = $1', [novo.num]);
    assert.equal(n.status, 'novo');
    assert.equal(n.dados.itens[0][1], 1);
    assert.equal((await db.query('SELECT status FROM pedidos WHERE num = $1', [retirada.num])).rows[0].status, 'pronto');
    const { rows: [m] } = await db.query('SELECT aberta, dados FROM comandas WHERE mesa = 4 AND aberta');
    assert.equal(m.dados.rodadas.length, 2);
    assert.equal((await db.query('SELECT dados FROM comandas WHERE mesa = 4 AND aberta')).rows[0].dados.rodadas[0].status, 'pronto', 'a rodada não foi servida');
    assert.equal(loja.obter().cardapio.lanchonete.aberta !== false, true, 'a loja continua recebendo pedidos');
    /* O mesmo pedido, por quem vê os valores: passa */
    assert.equal((await chamar('POST', `/pedidos/${retirada.num}/avancar`, atendente, { de: 'pronto', forma: 'dinheiro', recebido: 100, esperado: retirada.total })).status, 200);
    assert.equal((await chamar('POST', '/comandas/4/rodadas/0', atendente, { status: 'servido' })).status, 200, 'o atendente serve');
  });

  await t.test('a notinha impressa sai completa: GET /pedidos/:num/impressao (só com Pedidos)', async () => {
    const x = await chamar('GET', `/pedidos/${entrega.num}/impressao`, cz);
    assert.equal(x.status, 200, JSON.stringify(x.corpo));
    assert.deepEqual([x.corpo.num, x.corpo.total, x.corpo.pag, x.corpo.troco, x.corpo.cliente, x.corpo.bairro], [entrega.num, entrega.total, 'dinheiro', 500, 'Lucas', 'Centro']);
    assert.match(x.corpo.telefone, /99231-9542/);
    assert.match(x.corpo.rua, /^Rua 6, 10$/);
    assert.equal(x.corpo.itens[0][4], lanche.preco, 'o item com o preço');
    assert.equal(x.corpo.envio, undefined, 'só os campos do cupom');
    assert.equal(x.corpo.edicoes, undefined);
    /* Quem não tem Pedidos não pede a notinha; e ela não entra no estado da tela */
    const estoque = await pessoa('atendente', (await db.query("INSERT INTO perfis (nome, permissoes) VALUES ($1, '{tela.estoque}') RETURNING id", [`Só estoque ${SUFIXO}`])).rows[0].id);
    assert.equal((await chamar('GET', `/pedidos/${entrega.num}/impressao`, estoque)).status, 403);
    assert.equal((await chamar('GET', '/pedidos/999999/impressao', cz)).status, 404);
    const e = await chamar('GET', '/estado', cz);
    assert.deepEqual(proibidas(e.corpo.pedidos), [], 'o estado continua sem valores');
  });

  await t.test('sem valores, a impressão só abre os pedidos do quadro de agora (conferência): o resto é 404, e há limite', async () => {
    const naoAchou = async (num, quem = cz) => {
      const x = await chamar('GET', `/pedidos/${num}/impressao`, quem);
      assert.equal(x.status, 404, `#${num}: ${JSON.stringify(x.corpo)}`);
      assert.equal(x.corpo.error, 'Pedido não encontrado.', 'a mesma resposta do pedido que não existe (sem pista)');
    };
    const pedido = (cliente) => s.criarPedido({ painel: true, modo: 'entrega', cliente, telefone: '17992319546', rua: 'Rua 8', numero: '20', bairro: 'Vila', pag: 'pix', itens: [{ id: lanche.id, qtd: 1 }] }, { equipe: true });
    /* Em Novos: completo */
    const novo = await pedido('Elisa');
    const x = await chamar('GET', `/pedidos/${novo.num}/impressao`, cz);
    assert.equal(x.status, 200);
    assert.deepEqual([x.corpo.total, x.corpo.pag, x.corpo.cliente], [novo.total, 'pix', 'Elisa']);
    assert.match(x.corpo.telefone, /99231-9546/);
    /* Concluído ontem (fora do quadro de hoje): 404 para a cozinha; quem vê os valores recebe completo */
    const ontem = await pedido('Fabio');
    const DIA = 86400000;
    await db.query("UPDATE pedidos SET status = 'concluido', criado_em = now() - interval '2 days', atualizado_em = now() - interval '36 hours', dados = dados || jsonb_build_object('entregueEm', $2::bigint) WHERE num = $1",
      [ontem.num, Date.now() - 1.5 * DIA]);
    await naoAchou(ontem.num);
    const a = await chamar('GET', `/pedidos/${ontem.num}/impressao`, atendente);
    assert.equal(a.status, 200);
    assert.deepEqual([a.corpo.num, a.corpo.total, a.corpo.cliente], [ontem.num, ontem.total, 'Fabio']);
    /* Cancelado hoje e concluído hoje (já saiu do quadro): 404 para a cozinha */
    const cancelado = await pedido('Gabi');
    await db.query("UPDATE pedidos SET status = 'cancelado' WHERE num = $1", [cancelado.num]);
    await naoAchou(cancelado.num);
    await naoAchou(retirada.num); // a retirada concluída no teste anterior
    await naoAchou(999999);
    /* Limite por pessoa: 60 notinhas em 10 minutos */
    const outra = await pessoa('atendente', cozinha.id);
    for (let i = 0; i < 60; i++) assert.equal((await chamar('GET', `/pedidos/${novo.num}/impressao`, outra)).status, 200, `impressão ${i + 1}`);
    const passou = await chamar('GET', `/pedidos/${novo.num}/impressao`, outra);
    assert.equal(passou.status, 429);
    assert.equal(passou.corpo.error, 'Limite de impressões atingido. Aguarde alguns minutos e tente novamente.');
    assert.equal((await chamar('GET', `/pedidos/${novo.num}/impressao`, cz)).status, 200, 'o limite é de cada pessoa');
  });
});

/* ---------- Telas (sem navegador: node:vm, com as funções de verdade) ---------- */
const PUBLIC = path.join(__dirname, '..', 'public');
const ler = (rel) => fs.readFileSync(path.join(PUBLIC, rel), 'utf8');
const PRODUTOS = [{ id: 3, nome: 'X-Burguer', preco: 20, cat: 'lanches', ingredientes: ['cebola'], fotos: [] }, { id: 4, nome: 'Suco', preco: 8, cat: 'bebidas', cozinha: false, fotos: [] }];

/** Painel no vm: os trechos de painel.js (cartões de Pedidos), pedido.js (detalhe) e comandas.js, com a sessão dada */
function painel(sessao) {
  const criados = [];
  const elemento = () => ({ innerHTML: '', className: '', addEventListener() {}, remove() {} });
  const ctx = {
    console, Date, JSON, Math, Number, String, Set, Map, Object, Array, Promise, Error, RegExp, Intl,
    document: { addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [], createElement: () => { const el = elemento(); criados.push(el); return el; }, body: { appendChild: (x) => x } },
    setInterval: () => 1, clearInterval() {}, setTimeout: () => 1, requestAnimationFrame: () => 1, MutationObserver: class { observe() {} }, navigator: {}, location: { search: '', pathname: '/painel/' }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, toast() {}, icone: (n) => `[${n}]`, addEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    moeda: (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`,
  };
  ctx.window = ctx;
  ctx.Fomito = { estado: { sessao, cardapio: { produtos: PRODUTOS, adicionais: {}, formasPagamento: [{ id: 'dinheiro', nome: 'Dinheiro', icone: 'dinheiro' }], lanchonete: { taxaEntrega: 5 } }, comandas: { abertas: [], fechadas: [] }, pedidos: [] } };
  vm.createContext(ctx);
  for (const arq of ['permissoes.js', 'dados.js', 'utils.js', 'pedidos.js', 'comandas.js', 'ajuste-valor.js']) vm.runInContext(ler(`compartilhado/js/${arq}`), ctx, { filename: arq });
  Object.assign(ctx.Fomito, { clientes: { buscar: () => null }, caixa: { aberto: () => true }, foto: () => '', config: { ler: () => ({ impressao: {} }) } });
  const fonte = ler('painel/painel.js');
  const de = fonte.indexOf('const TIPOS_PEDIDO = {');
  const ate = fonte.indexOf('/* ---------- Filtro do quadro');
  assert.ok(de > 0 && ate > de, 'o trecho dos cartões de Pedidos');
  vm.runInContext(`
    const pode = (chave) => Fomito.pode(chave);
    const veValores = () => Fomito.veValores();
    const dados = Fomito.dados;
    const precoItem = (item) => Fomito.pedidos.precoItem(item);
    const totalPedido = (p) => Fomito.pedidos.total(p);
    const nomeItem = (item) => item[5] || Fomito.produto(item[0]).nome;
    ${fonte.slice(de, ate)}`, ctx, { filename: 'painel.js (trecho)' });
  vm.runInContext(ler('painel/pedido.js'), ctx, { filename: 'pedido.js' });
  vm.runInContext(ler('painel/comandas.js'), ctx, { filename: 'comandas.js' });
  return { ctx, rodar: (codigo) => vm.runInContext(codigo, ctx), criados };
}

const PEDIDO = { num: 12, status: 'novo', modo: 'entrega', criadoEm: Date.now() - 60000, cliente: 'Lucas', telefone: '(17) 99231-9542', rua: 'Rua Pará, 77', bairro: 'Centro',
  itens: [[3, 2, [], 'Bem passado', 20, 'X-Burguer']], taxa: 5, total: 45, pag: 'dinheiro', troco: 100 };
const COMANDA = { mesa: 4, nome: 'Carla', abertaEm: Date.now() - 600000, total: 48, servicoConta: { bp: 1000, valor: 4.8, aplicado: true },
  rodadas: [{ hora: Date.now() - 300000, status: 'recebido', por: 'garcom', quem: 'Gil', itens: [{ id: 3, qtd: 2, preco: 20, nome: 'X-Burguer', obs: 'Sem sal' }] },
    { hora: Date.now() - 200000, status: 'servido', por: 'garcom', quem: 'Gil', servidoEm: Date.now() - 100000, itens: [{ id: 4, qtd: 1, preco: 8, nome: 'Suco' }] }] };

test('telas sem valores: cartão e detalhe do pedido, cartões e mesa das Comandas e a notinha', () => {
  const { pedidoSemValores, comandaSemValores } = require('../src/permissoes');
  const comValores = painel({ perfil: 'atendente', permissoes: ['tela.pedidos', 'tela.comandas', 'pedidos.valores'] });
  const semValores = painel({ perfil: 'atendente', permissoes: COZINHA });
  const dinheiro = /R\$ \d/;

  /* Cartão do pedido: quem vê os valores vê o preço, a forma e o troco; a cozinha vê os itens, sem nenhum valor */
  comValores.ctx.p = comValores.rodar('Fomito.pedidos.completar')(PEDIDO);
  const cartaoCom = comValores.rodar('cardPedido(p)');
  assert.match(cartaoCom, /R\$ 45,00/);
  assert.match(cartaoCom, /Troco para R\$ 100,00/);
  semValores.ctx.p = semValores.rodar('Fomito.pedidos.completar')(pedidoSemValores(PEDIDO));
  const cartao = semValores.rodar('cardPedido(p)');
  assert.doesNotMatch(cartao, dinheiro, cartao);
  assert.doesNotMatch(cartao, /data-pagamento|Troco|na entrega|Pagamento/);
  assert.match(cartao, /X-Burguer/);
  assert.match(cartao, /Bem passado/);
  assert.match(cartao, /2 itens/);
  assert.match(cartao, /data-avancar="12">Iniciar</);
  /* Retirada pronta: "Confirmar retirada" (recebe) só para quem vê os valores */
  const pronta = { ...PEDIDO, modo: 'local', status: 'pronto' };
  assert.equal(semValores.rodar('acaoDoPedido')(semValores.rodar('Fomito.pedidos.completar')(pedidoSemValores(pronta))), null);
  assert.equal(comValores.rodar('acaoDoPedido')(comValores.rodar('Fomito.pedidos.completar')(pronta)).texto, 'Confirmar retirada');

  /* Detalhe do pedido */
  semValores.ctx.Fomito.estado.pedidos = [pedidoSemValores(PEDIDO)];
  semValores.rodar('abrirPedido(12)');
  const detalhe = semValores.criados.at(-1).innerHTML;
  assert.doesNotMatch(detalhe, dinheiro, detalhe);
  assert.doesNotMatch(detalhe, /Subtotal|Total|Pagamento|Editar pedido|Taxa de entrega/);
  assert.match(detalhe, /2× X-Burguer/);
  assert.match(detalhe, /Andamento/);
  comValores.ctx.Fomito.estado.pedidos = [PEDIDO];
  comValores.rodar('abrirPedido(12)');
  assert.match(comValores.criados.at(-1).innerHTML, /Editar pedido[\s\S]*/);
  assert.match(comValores.criados.at(-1).innerHTML, /<span class="preco">R\$ 45,00<\/span>/);

  /* Comandas: o cartão da rodada, a mesa aguardando pagamento, a página Comandas e a mesa aberta */
  const mesa = comandaSemValores(COMANDA);
  semValores.ctx.Fomito.estado.comandas = { abertas: [mesa], fechadas: [] };
  const rodada = semValores.rodar('cardRodada')({ c: mesa, r: mesa.rodadas[0], i: 0 });
  assert.doesNotMatch(rodada, dinheiro, rodada);
  assert.match(rodada, /Iniciar/);
  assert.match(rodada, /Sem sal/);
  const aguardando = semValores.rodar('cardMesaAguardando')(mesa);
  assert.doesNotMatch(aguardando, dinheiro);
  assert.doesNotMatch(aguardando, /Fechar conta|serviço/);
  let pagina = '';
  semValores.ctx.$ = () => ({ set innerHTML(v) { pagina = v; } });
  semValores.ctx.Fomito.estado.mesas = [];
  semValores.ctx.Fomito.dados.lanchonete.mesas = 6;
  semValores.rodar('renderComandas()');
  assert.doesNotMatch(pagina, dinheiro, pagina);
  assert.doesNotMatch(pagina, /Em aberto no salão|<th>Pagamento<\/th>|<th class="dir">Total<\/th>/);
  assert.match(pagina, /Mesas ocupadas/);
  assert.doesNotMatch(pagina, /Mesas no salão|data-mesas=|QR Code das mesas/, 'sem os controles das mesas e os QR (revisão)');
  assert.equal(semValores.rodar('Fomito.comandas.total')(mesa), null, 'comanda sem valores: sem total');
  assert.equal(semValores.rodar('Fomito.comandas.totalRodada')(mesa.rodadas[0]), 0);
  assert.equal(semValores.rodar('Fomito.comandas.precoItem')(mesa.rodadas[0].itens[0]), 0, 'sem somar pelo cardápio de agora');
  let paginaCom = '';
  comValores.ctx.$ = () => ({ set innerHTML(v) { paginaCom = v; } });
  comValores.ctx.Fomito.estado.mesas = [{ numero: 1, codigo: 'abc123' }];
  comValores.ctx.Fomito.dados.lanchonete.mesas = 6;
  comValores.ctx.location = { origin: 'http://loja.teste' };
  comValores.ctx.Fomito.estado.comandas = { abertas: [COMANDA], fechadas: [] };
  comValores.rodar('renderComandas()');
  assert.match(paginaCom, /Mesas no salão[\s\S]*QR Code das mesas/, 'quem vê os valores continua com os controles');
  semValores.rodar('abrirComandaPainel(4)');
  const aberta = semValores.criados.at(-1).innerHTML;
  assert.doesNotMatch(aberta, /iframe|Fechar conta|Lançar/, 'sem o app do garçom embutido');
  assert.doesNotMatch(aberta, dinheiro);
  assert.match(aberta, /data-rodada="4,0"[^>]*>Iniciar</);
  assert.match(aberta, /2× <\/b> X-Burguer|<b class="num">2×<\/b> X-Burguer/);
  /* Quem vê os valores continua abrindo a mesa do garçom */
  comValores.ctx.Fomito.estado.comandas = { abertas: [COMANDA], fechadas: [] };
  comValores.rodar('abrirComandaPainel(4)');
  assert.match(comValores.criados.at(-1).innerHTML, /<iframe class="mesa-embutida"/);
});

test('notinha da cozinha sem valores (compartilhado/js/alertas.js)', () => {
  const { pedidoSemValores, comandaSemValores } = require('../src/permissoes');
  const ctx = { window: {}, console, document: { addEventListener() {} } };
  const config = { marca: { nome: 'Loja' }, impressao: { modelo: { topo: [], fim: [] } } };
  ctx.window.Fomito = { estado: { cardapio: { produtos: PRODUTOS, adicionais: {}, formasPagamento: [{ id: 'dinheiro', nome: 'Dinheiro' }], lanchonete: { taxaEntrega: 5 } }, comandas: { abertas: [], fechadas: [] } },
    moeda: (n) => `R$ ${n}`, config: { ler: () => config }, ajustesDoItem: (i) => ({ adicionais: [], sem: [], incluso: '', obs: Array.isArray(i) ? i[3] : i.obs }) };
  ctx.Fomito = ctx.window.Fomito;
  vm.createContext(ctx);
  for (const arq of ['dados.js', 'pedidos.js', 'comandas.js', 'alertas.js']) vm.runInContext(ler(`compartilhado/js/${arq}`), ctx, { filename: arq });
  const A = ctx.window.Fomito.alertas;
  const P = ctx.window.Fomito.pedidos;
  const com = A.textoCupom(P.completar(PEDIDO));
  assert.match(com, /TOTAL +R\$ 45,00/);
  const sem = A.textoCupom(P.completar(pedidoSemValores(PEDIDO)));
  assert.doesNotMatch(sem, /R\$|TOTAL|Troco|Pagamento|Taxa|\d+,\d\d/, sem);
  assert.match(sem, /^2x X-Burguer$/m);
  assert.match(sem, /OBS: Bem passado/);
  const rodada = A.textoCupomComanda(comandaSemValores(COMANDA), 0);
  assert.doesNotMatch(rodada, /R\$|Total|\d+,\d\d/, rodada);
  assert.match(rodada, /^2x X-Burguer$/m);
  assert.match(rodada, /MESA 04/);
  assert.match(A.textoCupomComanda(COMANDA, 0), /Total deste pedido +R\$ 40,00/, 'com valores, como sempre');
});

test('o app do garçom volta para o painel no perfil Cozinha (revisão)', () => {
  const rodar = (sessao) => {
    const ctx = { console, window: {}, location: { replace(u) { ctx.foiPara = u; } }, document: { body: {} } };
    ctx.window = ctx;
    ctx.top = ctx;
    ctx.Fomito = { estado: { sessao, cardapio: { produtos: [] } }, sessao: { exigir: () => sessao } };
    vm.createContext(ctx);
    vm.runInContext(ler('compartilhado/js/permissoes.js'), ctx);
    try { vm.runInContext(ler('garcom/garcom.js'), ctx, { filename: 'garcom.js' }); } catch (err) { ctx.erro = err.message; }
    return ctx;
  };
  const cozinha = rodar({ nome: 'Cleo', perfil: 'atendente', permissoes: COZINHA });
  assert.equal(cozinha.foiPara, '../painel/');
  assert.equal(cozinha.erro, 'Acesso restrito às comandas.');
  const atendente = rodar({ nome: 'Ana', perfil: 'atendente', permissoes: ['tela.comandas', 'pedidos.valores'] });
  assert.equal(atendente.foiPara, undefined, 'quem vê os valores continua no app');
});

test('janela do perfil: marcar Pedidos ou Comandas marca "Ver valores dos pedidos"; com a Frente, o aviso (revisão)', () => {
  const fonte = ler('painel/equipe.js');
  const de = fonte.indexOf('const EQ_TELAS_DE_PEDIDOS');
  const ate = fonte.indexOf('/* Janela de um perfil');
  assert.ok(de > 0 && ate > de);
  const ctx = { Set };
  vm.createContext(ctx);
  vm.runInContext(`${fonte.slice(de, ate)}; this.f = { eqValoresAoMarcar, eqAvisoValores };`, ctx);
  const { eqValoresAoMarcar, eqAvisoValores } = ctx.f;
  const novo = new Set(['tela.pedidos']);
  eqValoresAoMarcar(new Set(), novo);
  assert.ok(novo.has('pedidos.valores'), 'perfil novo com Pedidos nasce com a chave');
  const cozinha = new Set(['tela.pedidos', 'tela.comandas']);
  eqValoresAoMarcar(new Set(['tela.pedidos']), cozinha);
  assert.ok(!cozinha.has('pedidos.valores'), 'já tinha Pedidos (ex.: o Cozinha): marcar Comandas não religa a chave desmarcada');
  const estoque = new Set(['tela.estoque']);
  eqValoresAoMarcar(new Set(), estoque);
  assert.ok(!estoque.has('pedidos.valores'), 'sem Pedidos nem Comandas: nada muda');
  assert.equal(eqAvisoValores('pedidos.valores', new Set(['tela.frente'])), 'Com a Frente de caixa, fica sempre ligado.');
  assert.equal(eqAvisoValores('pedidos.valores', new Set(['tela.pedidos'])), '');
  assert.equal(eqAvisoValores('tela.frente', new Set(['tela.frente'])), '');
  assert.match(fonte, /eqListaDeMarcar\(\{ marcada: \(k\) => marcadas\.has\(k\), teto, aviso: \(k\) => eqAvisoValores\(k, marcadas\) \}\)/);
  assert.equal((fonte.match(/eqValoresAoMarcar\(antes, marcadas\);/g) || []).length, 2, 'na caixa e no "Marcar todos"');
});

test('as telas perguntam Fomito.veValores (o mesmo do servidor) nos lugares que mostram ou cobram valores', () => {
  /* Revisão: o interruptor "Recebendo pedidos" e a notinha completa pela rota de impressão */
  assert.match(ler('painel/painel.js'), /\.status-loja"\)\.hidden = !pode\("tela\.pedidos"\) \|\| !veValores\(\);/);
  assert.match(ler('painel/painel.js'), /p\.semValores \? Fomito\.pedidos\.completar\(await Fomito\.api\("GET", \x60\/pedidos\/\$\{p\.num\}\/impressao\x60\)\) : comTotal\(p\)/);
  assert.match(ler('painel/painel.js'), /imprimir: \(\) => imprimirPedido\(p\),/);
  /* Conferência: depois de imprimir, a área de impressão fica vazia (a notinha completa não fica na página) */
  assert.match(ler('compartilhado/js/alertas.js'), /window\.addEventListener\("afterprint", \(\) => \{ area\.textContent = ""; \}\);/);
  const painelJs = ler('painel/painel.js');
  assert.match(painelJs, /const veValores = \(\) => Fomito\.veValores\(\);/);
  assert.match(painelJs, /p\.modo === "local" && veValores\(\)\) return \{ texto: "Confirmar retirada"/);
  assert.match(painelJs, /pode\("tela\.pedidos"\) && veValores\(\); \/\/ Etapa 4: registrar o pagamento/);
  assert.match(painelJs, /\$\{veValores\(\) \? `<div class="pagina-acoes"><button class="btn btn--primario btn--sm" data-lancar-pedido>/, 'Lançar pedido só com os valores');
  assert.match(painelJs, /\$\{veValores\(\) \? `<div class="fin-filtro"><span>Pagamento<\/span>/, 'o filtro de pagamento só com os valores');
  assert.match(ler('painel/pedido.js'), /data-editar-pedido=/);
  assert.match(ler('painel/pedido.js'), /!Fomito\.pedidos\.pagoAntes\(p\) && valores \?/, 'Editar pedido só com os valores');
  assert.match(ler('compartilhado/js/permissoes.js'), /raiz\.Fomito\.veValores = \(\) => veValoresNaSessao\(raiz\.Fomito\.estado\?\.sessao\);/);
});
