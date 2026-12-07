// Telas final (07/12/2026): a revisão final de telas.
//   • o cliente não recebe o motivo interno nem quem corrigiu o valor da mesa (como já era no pedido);
//   • o fechamento arredonda os totais por forma (sem centavos quebrados);
//   • e o que as telas passaram a fazer (lidos no código, sem navegador).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pular } = require('./ajuda-banco');

const ler = (arq) => fs.readFileSync(path.join(__dirname, '..', arq), 'utf8');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

test('15 · correção do valor da mesa: o cliente recebe só a conta; a equipe recebe o motivo, quem corrigiu e o histórico', { skip: pular }, () => {
  const s = require('../src/servicos');
  const ajuste = { total: 50, cobrado: 45, diferenca: -5, motivo: 'Pagamento corrigido no caixa: cliente reclamou', por: 'Ana', em: 1, correcao: true };
  const linha = {
    mesa: 3, numero: 501, aberta: false, total: '50',
    dados: { rodadas: [], ajusteValor: ajuste, ajusteValorHistorico: [{ em: 1, por: 'Ana', motivo: 'interno', antes: { cobrado: 40 }, depois: ajuste }] },
  };
  const cliente = s.comandaDaLinha(linha);
  assert.deepEqual(cliente.ajusteValor, { total: 50, cobrado: 45, diferenca: -5 }, 'sem motivo, sem quem corrigiu');
  assert.equal('ajusteValorHistorico' in cliente, false, 'o histórico fica no servidor');
  const equipe = s.comandaDaEquipe(linha);
  assert.equal(equipe.ajusteValor.motivo, ajuste.motivo);
  assert.equal(equipe.ajusteValor.por, 'Ana');
  assert.equal(equipe.ajusteValorHistorico.length, 1);
  assert.equal(linha.dados.ajusteValor.motivo, ajuste.motivo, 'a linha do banco não é alterada');
});

test('itens tirados da mesa: o cliente vê o que saiu, sem quem tirou nem o motivo interno', { skip: pular }, () => {
  const s = require('../src/servicos');
  const item = { id: 1, qtd: 1, nome: 'Refri' };
  const linha = {
    mesa: 4, numero: 502, aberta: false, total: '0',
    dados: { rodadas: [], cancelamentos: [{ em: 2, por: 'Ana Souza', motivo: 'cortesia interna', item }], cancelada: { em: 3, por: 'Ana Souza', motivo: 'cortesia interna' } },
  };
  const cliente = s.comandaDaLinha(linha);
  assert.deepEqual(cliente.cancelamentos, [{ em: 2, item }]);
  assert.deepEqual(cliente.cancelada, { em: 3 });
  const equipe = s.comandaDaEquipe(linha);
  assert.equal(equipe.cancelamentos[0].motivo, 'cortesia interna');
  assert.equal(equipe.cancelada.por, 'Ana Souza');
  assert.equal(linha.dados.cancelamentos[0].por, 'Ana Souza', 'a linha do banco não é alterada');
});

test('16 · fechamento: os totais por forma vêm arredondados', () => {
  const contas = require('../public/compartilhado/js/contas-caixa.js');
  const r = contas.resumoVendas([
    { tipo: 'balcao', forma: 'pix', valor: 0.1 },
    { tipo: 'balcao', forma: 'pix', valor: 0.2 },
    { tipo: 'balcao', forma: 'dinheiro', valor: 0.1, recebido: 0.7, troco: 0.6 },
    { tipo: 'balcao', forma: 'dinheiro', valor: 0.2, recebido: 0.2 },
  ]);
  assert.equal(r.porForma.pix, 0.3);
  assert.equal(r.porForma.dinheiro, 0.3);
  assert.equal(r.recebidoDinheiro, 0.9);
  assert.equal(r.troco, 0.6);
});

test('telas: o que a revisão final mudou', () => {
  const painel = ler('public/painel/painel.js');
  const css = ler('public/painel/painel.css');
  /* 1 · "Últimos pedidos" saiu da Visão geral no redesenho de 07/12: no lugar, a linha Caixas com o saldo de cada caixa */
  assert.doesNotMatch(painel + ler('public/painel/visao-geral.js'), /<h3>Últimos pedidos<\/h3>/);
  assert.match(ler('public/painel/visao-geral.js'), /function linhaCaixasVg\(\)/);
  /* 2 · Detalhe do pedido: os botões descem de linha */
  assert.match(css, /\.acoes-pedido \{ flex-wrap: wrap; \}/);
  /* 5 · Pedidos: as 5 colunas inteiras a partir de 1240 px (1280 com a barra de rolagem) */
  assert.match(css, /@media \(min-width: 1240px\) \{\s*\.kanban \{ grid-template-columns: repeat\(5, minmax\(0, 1fr\)\)/);
  assert.doesNotMatch(painel, /<span class="pequeno fraco">Arraste o quadro/);
  /* 7 · Relatórios: nenhuma frase de aba na barra de filtros (a explicação fica no title da aba) */
  const rel = ler('public/painel/relatorios.js');
  assert.doesNotMatch(rel, /<span class="pequeno fraco">\$\{f\.aba === "saldos"/);
  assert.match(rel, /\["sessoes", "Sessões e fechamentos", "Cada sessão/); // 07/12: subseção da aba Caixa, a explicação no title
  /* 8 · "Balcão" virou "Retirada" */
  const caixa = ler('public/painel/caixa.js');
  assert.doesNotMatch(caixa, /Balcão e retirada|nome: "Balcão"/);
  assert.match(ler('public/painel/formas.js'), /balcao: "Retirada e Frente de caixa"/);
  /* 9 · Caminhos citados batem com o menu (Caixa › Caixas) */
  for (const arq of ['src/servicos.js', 'src/turno.js', 'public/painel/painel.js', 'public/compartilhado/js/caixas-receber.js', 'public/compartilhado/js/turno.js', 'public/garcom/garcom.js']) {
    assert.doesNotMatch(ler(arq), /menu Caixa\)|Caixa do painel|feita no Caixa\./, arq);
  }
  /* 10 · Receber: sem valor nesta forma, o botão pede o valor e fica desligado */
  const frente = ler('public/painel/frente.js');
  assert.match(frente, /"Informe o valor recebido"/);
  assert.match(frente, /ok\.disabled = botaoDesligado\(\);/);
  /* 11 · Toast do garçom com a mesa no formato "Mesa 03" */
  assert.match(ler('public/garcom/garcom.js'), /toast\(sim \? `\$\{comandas\.mesaTexto\(m\.numero\)\} enviada ao caixa`/);
  /* 13 · O foco volta para quem abriu a janela: foco.js carregado nas quatro telas */
  for (const app of ['painel', 'garcom', 'motoboy', 'cliente']) assert.match(ler(`public/${app}/index.html`), /"\.\.\/compartilhado\/js\/foco\.js"/, app);
  /* 14 · Frente de caixa com ícone próprio */
  assert.match(ler('public/compartilhado/js/icones.js'), /registradora: '/);
  assert.match(ler('public/painel/index.html'), /data-secao="frente"><i data-icone="registradora">/);
});
