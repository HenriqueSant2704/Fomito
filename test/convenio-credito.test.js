// Convênio com crédito (decisão do dono, 07/12/2026, seção 26 do PLANO-CAIXA-E-CONFIGURACOES):
// convênio já pago e pedido lançado errado: tirar e deixar crédito. O pedido sai, o cliente fica com crédito mostrado no
// extrato e na lista, e as próximas compras abatem. O caixa não se mexe (o dinheiro já entrou no acerto).
//   • servidor: estornarConvenio grava o crédito gerado; o devido fica negativo; receberConvenio recusa sem nada a receber;
//     o limite usa o devido real (com crédito, compra até o limite + o crédito); "Fechamento chegou" trata o crédito como
//     pagamento; listarConvenios devolve o devido negativo.
//   • tela (sem navegador): "R$ X a favor" na coluna Em aberto, "Em aberto nos convênios" soma só quem deve, sem
//     "Receber pagamento" para quem tem crédito, e o extrato (tela e texto do WhatsApp/impressão) com a linha do crédito.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { zerar, abrirGaveta, pagamentosAbertos, pular } = require('./ajuda-banco');
const { prepararFrente, chave, vaiFalhar } = require('./ajuda-frente');
const { situacaoFechamento } = require('../src/convenio-fechamento');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });
const ADMIN = { usuario: 'dono', nome: 'Dono', perfil: 'admin' };
const c2 = (v) => Math.round(Number(v) * 100);
const arred2 = (v) => Math.round(v * 100) / 100;
const em = (t) => new Date(`${t.replace(' ', 'T')}:00-03:00`);

test('fechamento: o crédito abate as compras como um pagamento', () => {
  const agora = em('2026-12-07 12:00');
  /* Pagou 50 de 30 + 20; o de 20 saiu (crédito de 20). Depois comprou 15 (antes do fechamento) e 10 (depois). */
  const compras = [
    { em: em('2026-11-20 12:00').getTime(), valor: 30 },
    { em: em('2026-12-03 12:00').getTime(), valor: 15 },
    { em: em('2026-12-06 12:00').getTime(), valor: 10 },
  ];
  const pagos = [{ em: em('2026-11-25 12:00').getTime(), valor: 50 }];
  let r = situacaoFechamento({ compras, pagos }, 5, agora);
  assert.equal(r.vencido, 0, 'o crédito cobre a compra de 15: o fechamento não chegou');
  assert.equal(r.abertoDesde, compras[2].em, 'sobram 5 do crédito para a compra de 10: ela é a mais antiga em aberto');
  /* A compra de 10 antes do fechamento: deve 5 de compras até o dia 5 */
  r = situacaoFechamento({ compras: [...compras.slice(0, 2), { em: em('2026-12-04 12:00').getTime(), valor: 10 }], pagos }, 5, agora);
  assert.equal(r.vencido, 5);
});

test('convênio com crédito: tirar pedido já pago, próximas compras, lista, fechamento, recebimento e limite', { skip: pular }, async (t) => {
  const db = await zerar();
  const loja = require('../src/loja');
  await loja.carregar();
  const s = require('../src/servicos');
  const { bebida, restaurar } = await prepararFrente(db, loja);
  t.after(restaurar);
  await abrirGaveta(s, 0);
  /* Dia de fechamento diferente de hoje: o último fechamento fica antes de hoje e as compras "antigas" entram nele */
  const hoje = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', day: '2-digit' }).format(new Date()));
  const dia = (hoje % 28) + 1;
  const antiga = () => new Date(Date.now() - 40 * 864e5);
  const pedido = async (tel, total, quando = new Date()) => (await db.query(
    "INSERT INTO pedidos (modo, status, telefone, dados, total, criado_em) VALUES ('retirada', 'concluido', $1, $2, $3, $4) RETURNING num",
    [tel, { pag: 'convenio', modo: 'retirada', itens: [] }, total, quando])).rows[0].num;
  const novoConvenio = (tel, nome, limite = 0) => s.definirConvenio(tel, { ativo: true, cpf: '52998224725', limite, diaFechamento: dia, empresa: '', nome }, 'Dono');
  /* O dinheiro do caixa: os pagamentos do turno (sem as vendas no convênio, que não são dinheiro), os saldos e os movimentos */
  const dinheiro = async () => JSON.stringify({ pags: (await pagamentosAbertos(db)).filter((p) => p.forma !== 'convenio'),
    contas: (await db.query('SELECT id, saldo FROM caixa_contas ORDER BY id')).rows, movs: (await db.query('SELECT count(*)::int AS n FROM caixa_movimentos')).rows[0].n });
  const naLista = async (tel) => (await s.listarConvenios()).find((c) => c.telefone === tel);

  await t.test('pagou R$ 50 de 2 pedidos; tirar o de R$ 20 deixa R$ 20 de crédito; o caixa não muda; as próximas compras abatem', async () => {
    const TEL = '62988880001';
    await novoConvenio(TEL, 'Marta Crédito');
    await pedido(TEL, 30, antiga());
    const vinte = await pedido(TEL, 20, antiga());
    await s.receberConvenio(TEL, { valor: 50, forma: 'pix', chave: chave() }, 'Dono', 'admin', ADMIN);
    assert.equal((await s.extratoConvenio(TEL)).devido, 0);
    const caixaAntes = await dinheiro();

    const r = await s.estornarConvenio(TEL, { num: vinte, motivo: 'lançado no cliente errado' }, 'Dono');
    assert.equal(r.credito, 20);
    assert.equal(r.devido, -20, 'devido negativo = crédito a favor do cliente');
    assert.equal(await dinheiro(), caixaAntes, 'o caixa não muda: nada é devolvido');
    /* Registro: quem tirou, quando, o motivo e o crédito gerado */
    const { rows: [p] } = await db.query('SELECT status, dados FROM pedidos WHERE num = $1', [vinte]);
    assert.equal(p.status, 'cancelado');
    assert.equal(p.dados.estornoConvenio.por, 'Dono');
    assert.equal(p.dados.estornoConvenio.motivo, 'lançado no cliente errado');
    assert.equal(p.dados.estornoConvenio.credito, 20);
    assert.ok(Math.abs(p.dados.estornoConvenio.em - Date.now()) < 60000);
    const x = await s.extratoConvenio(TEL);
    assert.deepEqual(x.creditos.map((k) => ({ num: k.num, valor: k.valor, por: k.por, motivo: k.motivo })), [{ num: vinte, valor: 20, por: 'Dono', motivo: 'lançado no cliente errado' }]);
    assert.deepEqual(x.compras.map((c) => c.valor), [30], 'o pedido tirado sai das compras');
    let l = await naLista(TEL);
    assert.equal(l.devido, -20, 'a lista recebe o crédito (a tela mostra "R$ 20,00 a favor")');
    assert.equal(l.vencido, 0);

    /* Sem nada a receber: o servidor recusa (a tela nem mostra o botão) */
    await vaiFalhar(() => s.receberConvenio(TEL, { valor: 5, forma: 'pix', chave: chave() }, 'Dono', 'admin', ADMIN), 400,
      /^O cliente não deve nada: tem R\$ 20,00 de crédito a favor, que abate as próximas compras\.$/);
    assert.equal(await dinheiro(), caixaAntes);

    /* Próxima compra de R$ 15: sobra R$ 5 de crédito (e o fechamento não chega: o crédito cobre) */
    await pedido(TEL, 15, antiga());
    l = await naLista(TEL);
    assert.equal(l.devido, -5);
    assert.equal(l.vencido, 0, 'o crédito abate a compra como um pagamento');
    /* Outra de R$ 10: deve R$ 5, e o "Fechamento chegou" conta os R$ 5 */
    await pedido(TEL, 10, antiga());
    l = await naLista(TEL);
    assert.equal(l.devido, 5);
    assert.equal(l.vencido, 5);
    /* Agora há o que receber: até R$ 5 */
    await vaiFalhar(() => s.receberConvenio(TEL, { valor: 6, forma: 'pix', chave: chave() }, 'Dono', 'admin', ADMIN), 400, /^O cliente deve R\$ 5,00\./);
    const rec = await s.receberConvenio(TEL, { valor: 5, forma: 'pix', chave: chave() }, 'Dono', 'admin', ADMIN);
    assert.equal(rec.devido, 0);
  });

  await t.test('pagou só parte: o crédito é o que ele pagou a mais; tirar uma compra coberta pelo crédito aumenta o crédito', async () => {
    const TEL = '62988880002';
    await novoConvenio(TEL, 'Nilo Parcial');
    await pedido(TEL, 30, antiga());
    const vinte = await pedido(TEL, 20, antiga());
    await s.receberConvenio(TEL, { valor: 40, forma: 'pix', chave: chave() }, 'Dono', 'admin', ADMIN);
    let r = await s.estornarConvenio(TEL, { num: vinte, motivo: 'pedido de teste' }, 'Dono');
    assert.equal(r.credito, 10, 'devia 10; sem o pedido de 20, ficam 10 a favor');
    assert.equal(r.devido, -10);
    const quatro = await pedido(TEL, 4);
    assert.equal((await s.extratoConvenio(TEL)).devido, -6);
    r = await s.estornarConvenio(TEL, { num: quatro, motivo: 'lançado errado' }, 'Dono');
    assert.equal(r.credito, 4, 'a compra foi paga pelo crédito: o crédito volta');
    assert.equal(r.devido, -10);
    assert.deepEqual(r.creditos.map((k) => k.valor), [10, 4]);
  });

  await t.test('tirar um pedido ainda não pago continua como antes (sem crédito)', async () => {
    const TEL = '62988880003';
    await novoConvenio(TEL, 'Otávio Sem Pagar');
    await pedido(TEL, 30);
    const vinte = await pedido(TEL, 20);
    await s.receberConvenio(TEL, { valor: 10, forma: 'pix', chave: chave() }, 'Dono', 'admin', ADMIN);
    const r = await s.estornarConvenio(TEL, { num: vinte, motivo: 'lançado errado' }, 'Dono');
    assert.equal(r.credito, 0);
    assert.equal(r.devido, 20);
    assert.deepEqual(r.creditos, []);
    const { rows: [p] } = await db.query('SELECT dados FROM pedidos WHERE num = $1', [vinte]);
    assert.equal('credito' in p.dados.estornoConvenio, false);
    await vaiFalhar(() => s.estornarConvenio(TEL, { num: vinte, motivo: 'de novo' }, 'Dono'), 409, /^Este pedido já foi retirado do convênio\.$/);
  });

  await t.test('limite com crédito: compra até o limite + o crédito (o devido real contra o limite)', async () => {
    const TEL = '62988880004';
    const P = Number(bebida.preco);
    assert.ok(P > 0);
    await novoConvenio(TEL, 'Paula Limite', P);
    const antes = await pedido(TEL, arred2(3 * P));
    await s.receberConvenio(TEL, { valor: arred2(3 * P), forma: 'pix', chave: chave() }, 'Dono', 'admin', ADMIN);
    await s.estornarConvenio(TEL, { num: antes, motivo: 'lançado errado' }, 'Dono');
    assert.equal(c2((await s.extratoConvenio(TEL)).devido), -c2(3 * P), 'crédito de 3 bebidas');
    const vender = (qtd) => s.venderNaFrente({ itens: [{ id: bebida.id, qtd }], telefone: TEL, pagamentos: [{ forma: 'convenio' }], chave: chave() }, 'Dono', 'admin', ADMIN);
    /* 5 bebidas: ficaria devendo 2, acima do limite de 1 */
    await vaiFalhar(() => vender(5), 409, /^Passa do limite do convênio \([\d,]+\)\. Crédito a favor: [\d,]+\.$/);
    /* 4 bebidas: fica devendo 1, no limite */
    await vender(4);
    assert.equal(c2((await s.extratoConvenio(TEL)).devido), c2(P));
    await vaiFalhar(() => vender(1), 409, /^Passa do limite do convênio \([\d,]+\)\. Em aberto: [\d,]+\.$/);
  });

  /* ---------- Revisão C1: o desconto do acerto não vira crédito ---------- */
  await t.test('C1: compras de 30 + 60, pagou 87 com 3 de desconto; tirar o de 60 → crédito de 57 e os 3 voltam para a conta', async () => {
    const TEL = '62988880005';
    await novoConvenio(TEL, 'Quênia Desconto');
    await pedido(TEL, 30, antiga());
    const sessenta = await pedido(TEL, 60, antiga());
    const rec = await s.receberConvenio(TEL, { valor: 87, forma: 'pix', desconto: { motivo: 'acerto do mês' }, chave: chave() }, 'Dono', 'admin', ADMIN);
    assert.equal(rec.desconto, 3);
    /* Ajustes finais (07/12): o comprovante deste acerto, como saiu na hora (para comparar com o reenvio depois de tirar o pedido) */
    const comprovanteOriginal = (await s.textoComprovanteConvenio(db, TEL, rec.id)).comprovante;
    assert.match(comprovanteOriginal, new RegExp(`Retirada #${sessenta}: R\\$\\s60,00`));
    assert.match(comprovanteOriginal, /\*Total em aberto: R\$\s90,00\*/);
    const caixaAntes = await dinheiro();
    const r = await s.estornarConvenio(TEL, { num: sessenta, motivo: 'lançado errado' }, 'Dono');
    /* Reenviar o comprovante do acerto depois de tirar o pedido de 60 (com o desconto que voltou): a lista daquele momento
       fica igual à original, com o pedido tirado depois, o mesmo total, o desconto e "quitado" */
    assert.equal((await s.textoComprovanteConvenio(db, TEL, rec.id)).comprovante, comprovanteOriginal);
    assert.equal(r.credito, 57, 'o dinheiro pago (87) menos a compra que ficou (30)');
    assert.equal(r.devido, -57, 'o "a favor" é o crédito real');
    assert.equal(r.descontoDevolvidoAgora, 3);
    assert.equal(r.descontoDevolvido, 3);
    assert.equal(await dinheiro(), caixaAntes, 'o caixa não muda');
    const { rows: [p] } = await db.query('SELECT dados FROM pedidos WHERE num = $1', [sessenta]);
    assert.deepEqual([p.dados.estornoConvenio.credito, p.dados.estornoConvenio.descontoDevolvido], [57, 3], 'gravado no estorno');
    /* O desconto dado continua registrado no acerto (relatório de descontos sem mudança) */
    const { rows: [pg] } = await db.query('SELECT desconto, motivo_desconto FROM convenio_pagamentos WHERE id = $1', [rec.id]);
    assert.deepEqual([Number(pg.desconto), pg.motivo_desconto], [3, 'acerto do mês']);
    assert.deepEqual(r.creditos.map((k) => [k.num, k.valor, k.descontoDevolvido]), [[sessenta, 57, 3]]);
    /* Fechamento e lista: o mesmo "a favor" */
    let l = await naLista(TEL);
    assert.equal(l.devido, -57);
    assert.equal(l.vencido, 0);
    /* Compra nova de 60: deve 3; o fechamento chega com 3 e o comprovante do acerto mostra 3 em aberto */
    await pedido(TEL, 60, antiga());
    l = await naLista(TEL);
    assert.equal(l.devido, 3);
    assert.equal(l.vencido, 3, 'o desconto que voltou não conta mais como pago no fechamento');
    const rec2 = await s.receberConvenio(TEL, { valor: 3, forma: 'pix', chave: chave() }, 'Dono', 'admin', ADMIN);
    assert.equal(rec2.devido, 0);
    const { comprovante } = await s.textoComprovanteConvenio(db, TEL, rec2.id);
    assert.match(comprovante, /\*Total em aberto: R\$\s3,00\*/);
    assert.match(comprovante, /Convênio quitado/);
    assert.doesNotMatch(comprovante, new RegExp(`Retirada #${sessenta}:`), 'tirado antes deste acerto: não estava em aberto');
  });

  await t.test('ajustes finais: comprovante reenviado depois de tirar um pedido mostra o "em aberto" daquele momento', async () => {
    const TEL = '62988880008';
    await novoConvenio(TEL, 'Tina Reenvio');
    const trinta = await pedido(TEL, 30, antiga());
    const vinte = await pedido(TEL, 20, antiga());
    const rec = await s.receberConvenio(TEL, { valor: 40, forma: 'pix', chave: chave() }, 'Dono', 'admin', ADMIN);
    const original = (await s.textoComprovanteConvenio(db, TEL, rec.id)).comprovante;
    assert.match(original, new RegExp(`Retirada #${trinta}: R\\$\\s30,00[\\s\\S]*Retirada #${vinte}: R\\$\\s20,00`));
    assert.match(original, /Saldo que ficou em aberto: R\$\s10,00/);
    /* Tira o de 20 (pago em parte: 10 de crédito) */
    const r = await s.estornarConvenio(TEL, { num: vinte, motivo: 'lançado errado' }, 'Dono');
    assert.equal(r.credito, 10);
    const reenviado = (await s.textoComprovanteConvenio(db, TEL, rec.id)).comprovante;
    assert.equal(reenviado, original, 'o pedido tirado depois ainda aparece; o total e o saldo daquele momento ficam');
    /* Uma compra nova depois do acerto não entra no comprovante dele */
    await pedido(TEL, 15);
    assert.equal((await s.textoComprovanteConvenio(db, TEL, rec.id)).comprovante, original);
  });

  await t.test('C1: acerto só com desconto (pagou 0, o administrador deu o total); tirar o pedido → crédito 0', async () => {
    const TEL = '62988880006';
    await novoConvenio(TEL, 'Rui Só Desconto');
    const quarenta = await pedido(TEL, 40);
    await db.query("INSERT INTO convenio_pagamentos (telefone, valor, forma, por, desconto, motivo_desconto) VALUES ($1, 0, 'pix', 'Dono', 40, 'cortesia')", [TEL]);
    assert.equal((await s.extratoConvenio(TEL)).devido, 0);
    const r = await s.estornarConvenio(TEL, { num: quarenta, motivo: 'lançado errado' }, 'Dono');
    assert.equal(r.credito, 0, 'nenhum dinheiro entrou: nada a favor');
    assert.equal(r.devido, 0);
    assert.equal(r.descontoDevolvidoAgora, 40);
    assert.deepEqual(r.creditos.map((k) => [k.num, k.valor, k.descontoDevolvido]), [[quarenta, 0, 40]], 'o extrato mostra o desconto que voltou');
    const { rows: [p] } = await db.query('SELECT dados FROM pedidos WHERE num = $1', [quarenta]);
    assert.equal('credito' in p.dados.estornoConvenio, false);
    /* A próxima compra fica em aberto inteira */
    await pedido(TEL, 25);
    assert.equal((await s.extratoConvenio(TEL)).devido, 25);
  });

  await t.test('C1: o caso da Frente do dia completo do revisor (14,66 + 5,00; pagou 15,00 com 4,66 de desconto) → crédito de 10,00', async () => {
    const TEL = '62988880007';
    await novoConvenio(TEL, 'Sara Dia Completo');
    const frente = await pedido(TEL, 14.66, antiga());
    await pedido(TEL, 5, antiga());
    await s.receberConvenio(TEL, { valor: 15, forma: 'pix', desconto: { motivo: 'acerto do mês' }, chave: chave() }, 'Dono', 'admin', ADMIN);
    const r = await s.estornarConvenio(TEL, { num: frente, motivo: 'lançado errado' }, 'Dono');
    assert.equal(r.credito, 10);
    assert.equal(r.devido, -10);
    assert.equal(r.descontoDevolvidoAgora, 4.66);
  });
});

/* ---------- Tela (sem navegador): public/painel/convenios.js num contexto com o mínimo do painel ---------- */
function telaConvenios(permissoes = ['tela.convenios']) {
  const secao = { innerHTML: '', hidden: false };
  const ctx = vm.createContext({
    console,
    document: { addEventListener() {}, activeElement: null },
    $: () => secao,
    pode: (k) => permissoes.includes(k),
    icone: (n) => `[${n}]`,
    moeda: (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`,
    iniciais: (n) => String(n).slice(0, 2).toUpperCase(),
    toast() {},
    Fomito: {
      paraBusca: (t) => String(t || '').toLowerCase(),
      clientes: { formatarTelefone: (t) => String(t) },
      config: { ler: () => ({ marca: { nome: 'Fomito' } }) },
      caixa: { FORMAS_TODAS: { pix: 'Pix', dinheiro: 'Dinheiro' } },
    },
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'public', 'painel', 'convenios.js'), 'utf8'), ctx, { filename: 'convenios.js' });
  return { ctx, secao, rodar: (codigo) => vm.runInContext(codigo, ctx) };
}

test('tela: "R$ X a favor" na lista, "Em aberto nos convênios" só de quem deve e sem "Receber pagamento" com crédito', () => {
  const { ctx, secao, rodar } = telaConvenios();
  ctx.lista = [
    { telefone: '1', nome: 'Marta', empresa: '', ativo: true, limite: 100, devido: -20, vencido: 0, ultimoFechamento: '2026-12-05', diaFechamento: 5, ultimaCompra: Date.now() },
    { telefone: '2', nome: 'Nilo', empresa: '', ativo: true, limite: 0, devido: 30, vencido: 0, ultimoFechamento: '2026-12-05', diaFechamento: 5, ultimaCompra: Date.now() },
    { telefone: '3', nome: 'Otávio', empresa: '', ativo: true, limite: 0, devido: 0, vencido: 0, ultimoFechamento: '2026-12-05', diaFechamento: 5, ultimaCompra: null },
  ];
  rodar('listaConvenios = lista; filtroConvenios = "todos"; desenharConvenios()');
  const html = secao.innerHTML;
  assert.match(html, /R\$ 20,00 a favor/);
  assert.doesNotMatch(html, /-20|−R\$|R\$ -/, 'o crédito não aparece como valor negativo');
  assert.match(html, /Em aberto nos convênios[^]*?kpi__valor num">R\$ 30,00</, 'soma só quem deve: o crédito da Marta não abate a dívida do Nilo');
  assert.match(html, /o crédito de um cliente não abate a dívida de outro/);
  assert.equal((html.match(/data-receber-convenio=/g) || []).length, 1, '"Receber pagamento" só para o Nilo');
  assert.doesNotMatch(html, /data-receber-convenio="1"/);
  assert.match(html, /<span style="width:0%">/, 'a barra do limite fica em 0% com crédito');
  assert.deepEqual(JSON.parse(rodar('JSON.stringify(lista.filter(FILTROS_CONV.find(([i]) => i === "saldo")[2]).map((c) => c.nome))')), ['Nilo']);
});

test('tela: extrato com o crédito (bloco da tela e texto do WhatsApp e da impressão), "Já usado em compras" e o desconto que voltou', () => {
  const { ctx, rodar } = telaConvenios();
  const t0 = new Date(2026, 11, 3, 12).getTime();
  ctx.x = {
    nome: 'Marta', empresa: 'Oficina', diaFechamento: 5, devido: -20,
    compras: [{ tipo: 'pedido', num: 1, em: t0, descricao: 'Retirada #1', valor: 30, itens: [] }],
    pagos: [{ tipo: 'pagamento', id: 1, em: t0 + 1000, forma: 'pix', valor: 50 }],
    creditos: [{ tipo: 'credito', num: 2, em: t0 + 2000, valor: 20, por: 'Dono', motivo: 'lançado no cliente errado' }],
  };
  let texto = rodar('textoExtrato(x, null)');
  assert.match(texto, /\nCrédito a favor\n/);
  assert.match(texto, /03\/12 Pedido #2 removido +R\$ 20,00\n {2}Motivo: lançado no cliente errado\n/);
  assert.doesNotMatch(texto, /Já usado em compras/, 'nada usado ainda');
  assert.match(texto, /\nA FAVOR DO CLIENTE +R\$ 20,00\nO crédito abate as próximas compras\.\n/);
  assert.doesNotMatch(texto, /TOTAL EM ABERTO|-20,00/);
  assert.ok(texto.split('\n').every((l) => l.length <= 42), '42 colunas');
  let bloco = rodar('blocoCreditos(x, "2026-12")');
  assert.match(bloco, /Pedido #2 removido do convênio/);
  assert.match(bloco, /removido por Dono · “lançado no cliente errado”/);
  assert.match(bloco, /Crédito a favor: R\$ 20,00/);
  assert.doesNotMatch(bloco, /Já usado em compras/);
  assert.match(bloco, /A favor do cliente agora: R\$ 20,00\. O crédito abate as próximas compras\./);

  /* Compra de R$ 15 depois: "Já usado em compras" fecha a conta (20 − 15 = 5 a favor) */
  rodar(`x.compras.push({ tipo: 'pedido', num: 4, em: ${t0 + 3000}, descricao: 'Retirada #4', valor: 15, itens: [] }); x.devido = -5`);
  texto = rodar('textoExtrato(x, null)');
  assert.match(texto, /Pedido #2 removido +R\$ 20,00\n[^]*\nJá usado em compras +-R\$ 15,00\n-{42}\nA FAVOR DO CLIENTE +R\$ 5,00\n/);
  bloco = rodar('blocoCreditos(x, "2026-12")');
  assert.match(bloco, /Já usado em compras<\/span><span class="num forte sem-quebra">− R\$ 15,00/);
  assert.match(bloco, /A favor do cliente agora: R\$ 5,00\./);
  /* Outro mês, ainda com crédito: as linhas aparecem (todas), senão o "A favor do cliente" não fecharia */
  assert.match(rodar('textoExtrato(x, "2027-01")'), /Pedido #2 removido[^]*Já usado em compras/);

  /* O crédito todo usado: no mês dele continua no histórico; o saldo final volta a ser "TOTAL EM ABERTO" */
  rodar('x.devido = 5');
  texto = rodar('textoExtrato(x, null)');
  assert.match(texto, /Já usado em compras +-R\$ 20,00\n[^]*TOTAL EM ABERTO +R\$ 5,00/);
  assert.match(rodar('blocoCreditos(x, "2026-12")'), /O crédito já foi usado nas compras seguintes\./);
  /* Mês sem pedido removido e sem crédito agora: sem o bloco */
  assert.doesNotMatch(rodar('textoExtrato(x, "2027-01")'), /Pedido #2/);
  assert.equal(rodar('blocoCreditos(x, "2027-01")'), '');

  /* Revisão C1: o desconto do acerto que voltou para a conta aparece embaixo do pedido; sem crédito, "sem crédito" */
  ctx.y = { nome: 'Nilo', empresa: '', diaFechamento: 5, devido: 0, compras: [], pagos: [{ tipo: 'pagamento', id: 2, em: t0, forma: 'pix', valor: 0, desconto: 40 }],
    creditos: [{ tipo: 'credito', num: 7, em: t0 + 1000, valor: 0, descontoDevolvido: 40, por: 'Dono', motivo: 'teste' }] };
  texto = rodar('textoExtrato(y, null)');
  assert.match(texto, /Pedido #7 removido +sem crédito\n {2}Motivo: teste\n {2}Desconto do acerto que voltou +R\$ 40,00\n/);
  assert.ok(texto.split('\n').every((l) => l.length <= 42), '42 colunas');
  bloco = rodar('blocoCreditos(y, "2026-12")');
  assert.match(bloco, /O desconto de R\$ 40,00 dado no acerto voltou para a conta: o crédito é só o que o cliente pagou\./);
  assert.match(bloco, />Sem crédito</);
});
