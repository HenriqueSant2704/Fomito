// Respostas do dono de 07/12, parte 2 (caixa, relatório e telas; PLANO-CAIXA-E-CONFIGURACOES.md, seção 25;
// PENDENCIAS-DO-DONO.md, itens 10 a 13):
//   5 · repasse sem motivo; 6 · Movimentações lembra o caixa; 7 · correção de valor no relatório de descontos;
//   8 · os chips do filtro Resultado do Histórico de fechamentos cabem numa linha a 1280 px.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { zerar, pular, abrirGaveta, pagamentosAbertos } = require('./ajuda-banco');
if (!pular) require('./ajuda-servir').servirAntesDeFechar(require('../src/servicos')); // 12/12: a mesa só fecha servida (ajuda-servir.js)
const catalogo = require('../public/compartilhado/js/permissoes.js');
const contasCaixa = require('../public/compartilhado/js/contas-caixa.js');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const ler = (arq) => fs.readFileSync(path.join(__dirname, '..', arq), 'utf8');
const GERENTE = { nome: 'Gil', usuario: 'gil', perfil: 'atendente', perfilId: 90, permissoes: [...catalogo.CHAVES], teto: 10 };
const DONO = { nome: 'Dono', usuario: 'dono', perfil: 'admin', perfilId: null, permissoes: [...catalogo.CHAVES], teto: null };
const motivo = 'Cliente da casa';


test('7 · página do dia: o card Total de vendas usa a mesma conta do bloco Descontos e acréscimos (R3)', () => {
  const cx = ler('public/painel/caixa.js');
  assert.match(cx, /const descontosDoDia = \(cx\) => Fomito\.contasCaixa\.descontosComCorrecoes\(cx\?\.movimentos \|\| \[\]\);/);
  /* Página Caixas, dia aberto: a linha "Vendas do dia" usa a mesma conta (vem pronta do servidor no resumo do turno) */
  assert.match(cx, /\$\{moeda\(r\.descontosDoDia \?\? r\.ajustes\.descontos\)\} de desconto/);
  assert.match(ler('src/caixa/pagamentos.js'), /descontosDoDia: contasCaixa\.descontosComCorrecoes\(movs\)/);
  assert.equal((cx.match(/já com \$\{moeda\(descontoDia\)\} de desconto/g) || []).length, 2, 'os dois cards do dia');
  assert.doesNotMatch(cx, /já com \$\{moeda\(r\.ajustes\.descontos\)\}/);
});

test('5 e 6 · repasse sem motivo obrigatório; Movimentações lembra o caixa', () => {
  const fin = ler('public/painel/financeiro.js');
  assert.doesNotMatch(fin, /Informe o motivo do repasse/);
  assert.match(fin, /<label for="nmMotivo">Motivo <span class="fraco">\(opcional\)<\/span><\/label>/);
  assert.match(fin, /descricao: \[motivo, obs\]\.filter\(Boolean\)\.join\(" · "\)/);
  /* Entrada e saída continuam com a categoria (o motivo delas) */
  assert.match(fin, /if \(!r\.categoria\) return erro\("Selecione a categoria\."\);/);
  /* Pelo menu, o caixa lembrado não volta mais para "todos"; o que sumiu ou não é deste acesso sai do filtro */
  assert.doesNotMatch(fin, /fin\.atalho/);
  assert.match(fin, /const validos = caixasDoFiltro\(\)\.join\(","\);/);
  assert.match(fin, /if \(validos !== String\(filtroMov\(\)\.caixas\)\) \{ Object\.assign\(filtroMov\(\), \{ caixas: validos, sessao: "" \}\); lembrarFiltroMov\(\);/);
});

test('8 · Histórico de fechamentos: os sete chips de Resultado cabem numa linha a 1280 px', () => {
  const fe = ler('public/painel/fechamentos.js');
  const lista = JSON.parse(/const FECH_RESULTADOS = (\[.*\]);/.exec(fe)[1]);
  assert.deepEqual(lista.map(([id]) => id), ['', 'bateu', 'verdade', 'ajustado', 'diferenca', 'faltou', 'sobrou'], 'nenhum chip escondido');
  /* Largura estimada com a Inter 13 px (média de 0,56 em por letra, 0,27 no espaço), o espaçamento do notebook (8 px de cada
     lado, mais a borda) e a bolinha (14 px). Cabe em 1280 − 240 (menu) − 48 (página) − 44 (cartão) − 17 (barra de rolagem) = 931 px. */
  const largura = lista.reduce((s, [id, t]) => s + [...t].reduce((a, ch) => a + (ch === ' ' ? 0.27 : 0.56), 0) * 13 + 18 + (id ? 14 : 0), 0) + 6 * (lista.length - 1);
  assert.ok(largura < 931 * 0.93, `os chips somam ${Math.round(largura)} px (folga de 7%)`);
  assert.match(ler('public/painel/painel.css'), /\.fech-filtros \.chip-forma \{[^}]*white-space: nowrap;/);
  assert.match(ler('public/painel/painel.css'), /\.fech-filtros \.chip-forma \{ padding: 6px 8px; \}/, 'no notebook (761 a 1536 px)');
});

test('7 · correcoesDeValor: uma linha por venda; redivisão, desfeita e venda rápida ficam de fora', () => {
  const c = (em, antes, depois, extra = {}) => ({ em, por: 'Gil', motivo: `m${em}`, antes: { forma: 'pix', valor: antes }, depois: { forma: 'pix', valor: depois }, ...extra });
  const movs = [
    /* Pedido 1: 100 → 90 → 85 (a segunda correção regravada na versão seguinte conta uma vez) */
    { id: 'a', tipo: 'entrega', pedido: 1, forma: 'pix', valor: 85, ref: 'Entrega #1', correcoes: [c(1, 100, 90), c(2, 90, 85), c(2, 90, 85)] },
    /* Mesa 7: redivisão de 2 para 3 (50/50 → 33,33/33,33/33,34): a soma não muda */
    { id: 'b', tipo: 'comanda', comanda: 7, forma: 'pix', valor: 33.33, ref: 'Mesa 07 · comanda #7', correcoes: [c(5, 50, 33.33)] },
    { id: 'c', tipo: 'comanda', comanda: 7, forma: 'pix', valor: 33.33, ref: 'Mesa 07 · comanda #7', correcoes: [c(5, 50, 33.33)] },
    { id: 'd', tipo: 'comanda', comanda: 7, forma: 'pix', valor: 33.34, ref: 'Mesa 07 · comanda #7', correcoes: [{ em: 5, por: 'Gil', motivo: 'm5', antes: { forma: null, valor: null }, depois: { forma: 'pix', valor: 33.34 } }] },
    /* Mesa 8: uma parte para cima (acréscimo de R$ 3) */
    { id: 'e', tipo: 'comanda', comanda: 8, forma: 'pix', valor: 53, ref: 'Mesa 08 · comanda #8', correcoes: [c(6, 50, 53)] },
    { id: 'f', tipo: 'comanda', comanda: 8, forma: 'credito', valor: 50, ref: 'Mesa 08 · comanda #8' },
    /* Só a forma mudou; pagamento estornado; venda rápida */
    { id: 'g', tipo: 'balcao', pedido: 2, forma: 'pix', valor: 30, correcoes: [{ em: 7, por: 'Gil', motivo: 'm7', antes: { forma: 'dinheiro', valor: 30 }, depois: { forma: 'pix', valor: 30 } }] },
    { id: 'h', tipo: 'balcao', pedido: 3, forma: 'pix', valor: 20, desfeita: { estorno: true }, correcoes: [c(8, 30, 20)] },
    { id: 'i', tipo: 'rapida', forma: 'pix', valor: 5, correcoes: [c(9, 6, 5)] },
    /* Revisão R1 (C1): 50% do administrador (pagou 50), corrigido para 100 e depois para 90: sobra R$ 10 de desconto, sem acréscimo */
    { id: 'j', tipo: 'entrega', pedido: 4, forma: 'pix', valor: 90, ajuste: { total: 100, diferenca: -50, motivo: 'adm' }, correcoes: [c(10, 50, 100), c(11, 100, 90)] },
    /* 50% do administrador corrigido para 110: o desconto some e só R$ 10 viram acréscimo */
    { id: 'k', tipo: 'balcao', pedido: 5, forma: 'pix', valor: 110, ajuste: { total: 100, diferenca: -50, motivo: 'adm' }, correcoes: [c(12, 50, 110)] },
    /* Acréscimo de R$ 20 do administrador, corrigido para 90: o acréscimo some e R$ 10 viram desconto */
    { id: 'l', tipo: 'balcao', pedido: 6, forma: 'pix', valor: 90, ajuste: { total: 100, diferenca: 20, motivo: 'adm' }, correcoes: [c(13, 120, 90)] },
  ];
  const r = contasCaixa.correcoesDeValor(movs);
  assert.deepEqual(r.map((v) => [v.m.id, v.base, v.antes, v.depois, v.diferenca, v.correcao.em, v.efeito.descontos, v.efeito.acrescimos]), [
    ['a', 100, 100, 85, -15, 2, 15, 0],
    ['e', 100, 100, 103, 3, 6, 0, 3],
    ['j', 100, 50, 90, 40, 11, -40, 0],
    ['k', 100, 50, 110, 60, 12, -50, 10],
    ['l', 100, 120, 90, -30, 13, 10, -20],
  ]);
});


/* ---------- Servidor ---------- */
test('respostas do dono de 07/12 · caixa e relatório (servidor)', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const { prepararFrente } = require('./ajuda-frente');
  const { restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  const vaiFalhar = async (fn, status, texto) => {
    await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
  };
  await abrirGaveta(s, 0, { por: 'Ana' });
  const pedido = async (total = 100) => (await db.query(
    'INSERT INTO pedidos (modo, status, telefone, dados, total) VALUES ($1, $2, NULL, $3, $4) RETURNING num',
    ['entrega', 'preparo', { modo: 'entrega', cliente: 'João', taxa: 0, itens: [], pag: 'pix' }, total])).rows[0].num;
  const pagamentoDe = async (num) => (await pagamentosAbertos(db)).find((x) => x.pedido === num && !x.desfeita);
  let mesaN = 40;
  const mesa = async (total, partes, ajuste = null, quem = DONO) => {
    const n = mesaN++;
    await db.query('INSERT INTO comandas (mesa, dados, total) VALUES ($1, $2, $3)', [n, { mesa: n, rodadas: [], abertaPor: 'equipe', abertaEm: Date.now() }, total]);
    const f = await s.fecharComanda(n, { pagamentos: partes.map((valor) => ({ forma: 'pix', valor })), esperado: total, ...(ajuste ? { ajuste } : {}) }, quem.nome, quem.perfil, quem);
    const lista = async () => (await pagamentosAbertos(db)).filter((x) => x.comanda === f.numero && !x.desfeita).sort((a, b) => String(a.id).localeCompare(String(b.id)));
    return { numero: f.numero, lista };
  };

  await t.test('5 · repasse sem motivo (o servidor descreve "Origem → Destino"); com comprovante exigido, continua pedindo', async () => {
    const repasses = require('../src/caixa/repasses');
    await s.vendaRapida({ descricao: 'Refri', forma: 'dinheiro', valor: 50, recebido: 50 }, 'Ana');
    const { rows: ks } = await db.query("SELECT id, nome, papel FROM caixa_contas WHERE papel IN ('gaveta', 'cofre')");
    const gaveta = ks.find((k) => k.papel === 'gaveta'), cofre = ks.find((k) => k.papel === 'cofre');
    const r = await repasses.repassarTela({ origem: gaveta.id, destino: cofre.id, valor: 1000 }, DONO);
    assert.equal(r.descricao, `${gaveta.nome} → ${cofre.nome}`);
    const r2 = await repasses.repassarTela({ origem: gaveta.id, destino: cofre.id, valor: 500, descricao: '  ' }, DONO);
    assert.equal(r2.descricao, `${gaveta.nome} → ${cofre.nome}`);
    await db.query('UPDATE caixa_contas SET exige_comprovante = true WHERE id = $1', [gaveta.id]);
    try {
      await vaiFalhar(() => repasses.repassarTela({ origem: gaveta.id, destino: cofre.id, valor: 100 }, DONO), 400, /exige a foto do comprovante/);
    } finally { await db.query('UPDATE caixa_contas SET exige_comprovante = false WHERE id = $1', [gaveta.id]); }
  });

  await t.test('7 · relatório de descontos: a correção de valor entra, marcada, sem contar duas vezes; a exportação acompanha', async () => {
    const rel = require('../src/caixa/relatorios');
    const relExp = require('../src/caixa/relatorios-exportar');
    const { dia, somarDias } = require('../src/caixa/dinheiro');
    const P = { periodo: 'personalizado', de: somarDias(dia(), -1), ate: dia() };
    /* Pedido com 10% do administrador e depois corrigido de 90 para 85 */
    const a = await pedido(100);
    await s.pagarPedido(a, { forma: 'pix', esperado: 100, ajuste: { cobrado: 90, motivo: 'Cliente fiel' } }, 'Dono', 'admin', DONO);
    await s.corrigirMovimento((await pagamentoDe(a)).id, { valor: 85 }, { motivo: 'Faltou um item' }, 'Gil', 'atendente', GERENTE);
    /* Pedido corrigido para cima (acréscimo) */
    const b = await pedido(100);
    await s.pagarPedido(b, { forma: 'pix', esperado: 100 }, 'Ana', 'atendente', null);
    await s.corrigirMovimento((await pagamentoDe(b)).id, { valor: 110 }, { motivo: 'Lançado a menos' }, 'Dono', 'admin', DONO);
    /* Mesa redividida (a soma não muda): não entra */
    const m = await mesa(60, [30, 30], null, { nome: 'Ana', perfil: 'atendente', perfilId: 92, permissoes: catalogo.padraoDoAtendente(false), teto: null });
    await s.redividirComanda(m.numero, { pessoas: 3, motivo: 'Eram três' }, 'Ana');
    /* C1 da revisão: 50% do administrador, ele corrige para 100 e o Gerente para 90 → R$ 10 de desconto, R$ 0 de acréscimo */
    const c1 = await pedido(100);
    await s.pagarPedido(c1, { forma: 'pix', esperado: 100, ajuste: { cobrado: 50, motivo: 'Metade' } }, 'Dono', 'admin', DONO);
    await s.corrigirMovimento((await pagamentoDe(c1)).id, { valor: 100 }, { motivo: 'Desfeito' }, 'Dono', 'admin', DONO);
    await s.corrigirMovimento((await pagamentoDe(c1)).id, { valor: 90 }, { motivo: 'Dez por cento' }, 'Gil', 'atendente', GERENTE);
    /* Só a forma mudou: não entra */
    const d = await pedido(40);
    await s.pagarPedido(d, { forma: 'pix', esperado: 40 }, 'Ana', 'atendente', null);
    await s.corrigirMovimento((await pagamentoDe(d)).id, { forma: 'credito' }, { motivo: 'Era cartão' }, 'Ana', 'atendente', null);

    const r = await rel.descontos({ ...P }, DONO);
    const de = (num) => r.lista.filter((x) => x.pedido === num);
    assert.deepEqual(de(a).map((x) => [x.diferenca, !!x.correcao, x.motivo]).sort(), [[-1000, false, 'Cliente fiel'], [-500, true, 'Faltou um item']].sort(), 'o desconto da venda e a correção, cada um uma vez');
    /* R2: a linha da correção mostra o valor do pedido (base), o pago antes e o pago agora */
    const corrA = de(a).find((x) => x.correcao);
    assert.deepEqual([corrA.total, corrA.pagoAntes, corrA.cobrado, corrA.usuario], [10000, 9000, 8500, 'Gil']);
    assert.deepEqual(de(b).map((x) => [x.diferenca, !!x.correcao, x.total]), [[1000, true, 10000]]);
    assert.equal(r.lista.filter((x) => x.comanda === m.numero).length, 0, 'redivisão não é desconto');
    assert.equal(de(d).length, 0, 'trocar só a forma não é desconto');
    /* C1: as duas linhas (−50 da venda, +40 da correção) dão R$ 10 de desconto e nada de acréscimo */
    assert.deepEqual(de(c1).map((x) => [x.diferenca, !!x.correcao]).sort(), [[-5000, false], [4000, true]].sort());
    /* Totais por venda (R1 e R2): a = 15, c1 = 10 de desconto; b = 10 de acréscimo; cada venda conta uma vez */
    /* 07/12 (Relatórios em 4 abas): o total ganhou o desconto devolvido no convênio (nenhum aqui) */
    assert.deepEqual(r.totais, { descontos: 2500, qtdDescontos: 2, devolvido: 0, qtdDevolvidos: 0, aMais: 1000, qtdAMais: 1 });
    /* R3: a conta da página do dia (ajustes + efeito das correções) dá o mesmo total */
    const movs = await pagamentosAbertos(db);
    const doDia = movs.filter((x) => !x.desfeita && x.ajuste?.diferenca < 0).reduce((s2, x) => s2 - x.ajuste.diferenca, 0)
      + contasCaixa.correcoesDeValor(movs).reduce((s2, v) => s2 + v.efeito.descontos, 0);
    assert.equal(Math.round(doDia * 100), r.totais.descontos);
    assert.equal(Math.round(contasCaixa.descontosComCorrecoes(movs) * 100), r.totais.descontos, 'a conta comum (bloco, card e Vendas do dia)');
    /* O resumo do turno (página Caixas) leva o mesmo número; o resumoVendas, que vai para o fechamento, fica como era */
    const resumo = require('../src/caixa/pagamentos').resumoDoTurno(movs);
    assert.equal(Math.round(resumo.descontosDoDia * 100), r.totais.descontos);
    assert.notEqual(Math.round(resumo.ajustes.descontos * 100), r.totais.descontos, 'sem as correções');
    assert.equal(require('../src/permissoes').resumoSemValores(resumo).descontosDoDia, undefined, 'sem "Ver saldos", o valor não vai');
    /* Filtrar por outro caixa tira a correção */
    const { rows: [cofre] } = await db.query("SELECT id FROM caixa_contas WHERE papel = 'cofre'");
    assert.equal((await rel.descontos({ ...P, caixas: String(cofre.id) }, DONO)).lista.length, 0);
    /* Exportação: a linha diz que veio de correção */
    const csv = await relExp.csv('descontos', { ...P }, DONO);
    assert.match(csv.conteudo, /Correção de pagamento \(pago antes R\$ 90,00\): Faltou um item/);
    assert.match(csv.conteudo, /Cliente fiel/);
  });
});
