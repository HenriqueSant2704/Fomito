// Exportar o extrato de Movimentações (fase 4): CSV para o Excel e PDF (página pronta para imprimir
// ou "Salvar como PDF", como a notinha: sem biblioteca nova).
//   • Usa EXATAMENTE o filtro da tela (movimentos.listar), com os filtros escritos no cabeçalho.
//   • CSV: separador ";", valor com vírgula e sem ponto de milhar, UTF-8 com BOM (acento certo no Excel).
//   • Totais do filtro no fim; saldo do início e do fim quando a tela também mostra.
const db = require('../db');
const { FUSO } = require('./dinheiro');
const mov = require('./movimentos');

const LIMITE = 20000;
const FORMAS = { dinheiro: 'Dinheiro', pix: 'Pix', debito: 'Débito', credito: 'Crédito', vale: 'Vale', app: 'App' };
const ORIGENS = { manual: 'Lançamento', venda: 'Venda', repasse: 'Repasse', ajuste_abertura: 'Ajuste na abertura', ajuste_fechamento: 'Ajuste no fechamento', saldo_inicial: 'Saldo inicial', estorno: 'Estorno', ajuste_diferenca: 'Ajuste da diferença' };
const PERIODOS = { hoje: 'Hoje', ontem: 'Ontem', mes: 'Mês atual', mes_anterior: 'Mês anterior', personalizado: 'Datas escolhidas' };

const dataBR = (iso) => (iso ? iso.split('-').reverse().join('/') : '');
const horaBR = (ts) => new Intl.DateTimeFormat('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
/** 1234567 → "12.345,67" (PDF) · numero(…, false) → "12345,67" (CSV: o Excel lê como número) */
const numero = (c, milhar = true) => {
  const t = (Math.abs(c) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: milhar });
  return c < 0 ? `-${t}` : t;
};
const reais = (c) => `R$ ${numero(c)}`;

/** Lê o extrato e os nomes (caixas, categorias) para escrever o arquivo */
async function montar(q, usuario) {
  const e = await mov.listar(q, usuario, { limite: LIMITE });
  const { rows: contas } = await db.query('SELECT id, nome FROM caixa_contas');
  const { rows: cats } = await db.query('SELECT id, nome, grupo FROM caixa_categorias');
  const nomeCaixa = Object.fromEntries(contas.map((k) => [k.id, k.nome]));
  const cat = Object.fromEntries(cats.map((k) => [k.id, k]));

  /* Os filtros, escritos como a pessoa escolheu na tela */
  const f = e.filtros;
  const filtros = [];
  if (f.direcao) filtros.push(f.direcao === 'entrada' ? 'Só entradas' : 'Só saídas');
  if (f.categoria.length) filtros.push(`Categoria: ${f.categoria.map((id) => cat[id]?.nome || id).join(', ')}`);
  if (f.origem.length) filtros.push(`Origem: ${f.origem.map((o) => ORIGENS[o]).join(', ')}`);
  if (f.forma.length) filtros.push(`Forma: ${f.forma.map((x) => FORMAS[x]).join(', ')}`);
  if (f.usuario) filtros.push(`Quem lançou: ${f.usuario}`);
  if (f.sessao) {
    const s = e.sessoes.find((x) => x.id === f.sessao);
    filtros.push(`Sessão: ${s ? `${nomeCaixa[s.caixa]} aberta em ${horaBR(s.abertaEm)}${s.abertaPor ? ` por ${s.abertaPor}` : ''}` : `nº ${f.sessao}`}`);
  }
  if (f.comprovante) filtros.push(f.comprovante === 'com' ? 'Só com comprovante' : 'Só sem comprovante');
  if (e.ignorarRepasses) filtros.push('Repasses entre caixas escondidos');
  if (e.comCancelados) filtros.push('Mostrando os cancelados (não entram nos totais)');

  const p = e.periodo;
  return {
    e, nomeCaixa, cat,
    loja: require('../loja').obter()?.config?.marca?.nome || 'Fomito',
    periodo: `${p.de === p.ate ? dataBR(p.de) : `${dataBR(p.de)} a ${dataBR(p.ate)}`} (${PERIODOS[p.nome] || p.nome})`,
    caixas: e.todos ? 'Todos os caixas' : e.caixas.map((id) => nomeCaixa[id]).join(', '),
    filtros: filtros.length ? filtros.join(' · ') : 'Nenhum',
    geradoEm: horaBR(Date.now()),
    geradoPor: usuario?.nome || 'Equipe',
    linhas: e.itens.map((m) => ({
      m,
      data: dataBR(m.data),
      hora: horaBR(m.criadoEm),
      caixa: nomeCaixa[m.caixa] || '',
      descricao: m.descricao || ORIGENS[m.origem],
      categoria: cat[m.categoria]?.nome || '',
      grupo: cat[m.categoria]?.grupo || '',
      forma: FORMAS[m.forma] || '',
      origem: ORIGENS[m.origem],
      usuario: m.usuario || '',
      situacao: m.status === 'cancelado' ? 'Cancelado' : 'Ativo',
      motivo: m.cancelado?.motivo || '',
    })),
  };
}

/* ---------- CSV ---------- */
/* Texto que começa com = + - @ vira texto no Excel (não roda como fórmula); número negativo fica número */
const celula = (v) => {
  const t = String(v ?? '');
  if (/^-?\d+(,\d+)?$/.test(t)) return t;
  return /[;"\r\n]/.test(t) || /^[=+\-@]/.test(t) ? `"${(/^[=+\-@]/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"` : t;
};

async function csv(q, usuario) {
  const x = await montar(q, usuario);
  const { e } = x;
  const linha = (cols) => cols.map(celula).join(';');
  const out = [
    linha([`${x.loja} · Movimentações do caixa`]),
    linha(['Período', x.periodo]),
    linha(['Caixas', x.caixas]),
    linha(['Filtros', x.filtros]),
    linha(['Gerado em', `${x.geradoEm} por ${x.geradoPor}`]),
    '',
    linha(['Data do caixa', 'Lançado em', 'Caixa', 'Descrição', 'Categoria', 'Grupo', 'Forma', 'Origem', 'Quem lançou', 'Entrada', 'Saída', ...(e.acumulado ? ['Saldo'] : []), 'Situação', 'Motivo do cancelamento', 'Comprovantes', 'Nº']),
    ...x.linhas.map((l) => linha([
      l.data, l.hora, l.caixa, l.descricao, l.categoria, l.grupo, l.forma, l.origem, l.usuario,
      l.m.direcao === 'entrada' ? numero(l.m.valor, false) : '', l.m.direcao === 'saida' ? numero(l.m.valor, false) : '',
      ...(e.acumulado ? [l.m.status === 'cancelado' ? '' : numero(l.m.saldoDepois, false)] : []),
      l.situacao, l.motivo, l.m.anexos || '', l.m.id,
    ])),
    '',
    ...(e.saldoInicial != null ? [linha(['Saldo no início', numero(e.saldoInicial, false)])] : []),
    linha(['Entradas', numero(e.totais.entradas, false)]),
    linha(['Saídas', numero(e.totais.saidas, false)]),
    linha(['Resultado', numero(e.totais.resultado, false)]),
    ...(e.saldoFinal != null ? [linha(['Saldo no fim', numero(e.saldoFinal, false)])] : []),
    ...(e.mais ? [linha([`Atenção: mostrando só os ${LIMITE} movimentos mais novos. Diminua o período.`])] : []),
  ];
  return { nome: nomeArquivo(e, 'csv'), conteudo: `﻿${out.join('\r\n')}\r\n` };
}

const nomeArquivo = (e, ext) => `movimentacoes_${e.periodo.de}${e.periodo.de === e.periodo.ate ? '' : `_a_${e.periodo.ate}`}.${ext}`;

/* ---------- PDF (página de impressão) ---------- */
const esc = (t) => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

async function pdf(q, usuario) {
  const x = await montar(q, usuario);
  const { e } = x;
  const umCaixa = e.caixas.length === 1;
  const t = e.totais;
  const soma = [
    e.saldoInicial != null ? `<div><span>Saldo no início</span><b>${reais(e.saldoInicial)}</b></div><i>+</i>` : '',
    `<div><span>Entradas</span><b class="ent">${reais(t.entradas)}</b></div><i>−</i>`,
    `<div><span>Saídas</span><b class="sai">${reais(t.saidas)}</b></div><i>=</i>`,
    e.saldoFinal != null ? `<div class="total"><span>Saldo no fim</span><b>${reais(e.saldoFinal)}</b></div>` : `<div class="total"><span>Resultado</span><b>${reais(t.resultado)}</b></div>`,
  ].join('');
  const linhas = x.linhas.map((l) => `
    <tr class="${l.m.status === 'cancelado' ? 'canc' : ''}">
      <td class="n">${l.data}<small>${l.hora.startsWith(l.data) ? esc(l.hora.slice(12)) : `lançado ${esc(l.hora.slice(0, 5))}`}</small></td>
      ${umCaixa ? '' : `<td>${esc(l.caixa)}</td>`}
      <td>${esc(l.descricao)}${l.m.status === 'cancelado' ? `<small>Cancelado: ${esc(l.motivo)}</small>` : ''}${l.m.anexos ? `<small>${l.m.anexos} comprovante${l.m.anexos > 1 ? 's' : ''}</small>` : ''}</td>
      <td>${esc(l.categoria)}</td>
      <td>${esc(l.forma)}</td>
      <td>${esc(l.origem)}</td>
      <td>${esc(l.usuario)}</td>
      <td class="v ent">${l.m.direcao === 'entrada' ? numero(l.m.valor) : ''}</td>
      <td class="v sai">${l.m.direcao === 'saida' ? numero(l.m.valor) : ''}</td>
      ${e.acumulado ? `<td class="v">${l.m.status === 'cancelado' ? '' : numero(l.m.saldoDepois)}</td>` : ''}
    </tr>`).join('');
  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Movimentações · ${esc(x.periodo)}</title>
<style>
  @page { size: A4 landscape; margin: 12mm; }
  * { box-sizing: border-box; }
  body { font-family: Inter, "Segoe UI", Arial, sans-serif; color: #1f1633; margin: 0; padding: 24px; font-size: 11px; background: #fff; }
  .barra { display: flex; gap: 8px; justify-content: flex-end; margin-bottom: 16px; }
  .barra button { font: inherit; font-size: 13px; font-weight: 600; border-radius: 10px; padding: 9px 16px; cursor: pointer; border: 1px solid #4B2B8F; background: #4B2B8F; color: #fff; }
  .barra button.sec { background: #fff; color: #4B2B8F; }
  header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #4B2B8F; padding-bottom: 10px; margin-bottom: 12px; }
  h1 { font-family: Nunito, Inter, sans-serif; font-size: 20px; margin: 0; color: #4B2B8F; }
  h1 small { display: block; font-size: 12px; color: #6b6280; font-weight: 600; margin-top: 2px; }
  .gerado { text-align: right; color: #6b6280; font-size: 10px; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 3px 12px; margin: 0 0 12px; }
  dt { color: #6b6280; } dd { margin: 0; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; }
  th { text-align: left; font-size: 9.5px; text-transform: uppercase; letter-spacing: .04em; color: #6b6280; border-bottom: 1px solid #d9d3e6; padding: 5px 6px; }
  td { padding: 5px 6px; border-bottom: 1px solid #efebf5; vertical-align: top; }
  tr { break-inside: avoid; }
  td small { display: block; color: #8a8299; font-size: 9px; }
  .n { white-space: nowrap; } .v, th.v { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .ent { color: #15803d; } .sai { color: #b91c1c; }
  tr.canc td { color: #9c95a8; text-decoration: line-through; } tr.canc td small { text-decoration: none; }
  .soma { display: flex; align-items: center; justify-content: flex-end; gap: 14px; margin-top: 14px; padding-top: 10px; border-top: 2px solid #4B2B8F; break-inside: avoid; }
  .soma div { display: flex; flex-direction: column; align-items: flex-end; } .soma span { color: #6b6280; font-size: 10px; }
  .soma b { font-size: 14px; font-variant-numeric: tabular-nums; } .soma .total b { font-size: 16px; color: #4B2B8F; } .soma i { color: #8a8299; font-style: normal; font-size: 14px; }
  .nota { color: #8a8299; font-size: 10px; margin-top: 8px; }
  .vazio { text-align: center; color: #8a8299; padding: 24px; }
  @media print { body { padding: 0; } .barra { display: none; } }
</style></head>
<body>
  <div class="barra"><button class="sec" onclick="window.close()">Fechar</button><button onclick="window.print()">Imprimir ou salvar em PDF</button></div>
  <header>
    <h1>${esc(x.loja)}<small>Movimentações do caixa</small></h1>
    <div class="gerado">Gerado em ${esc(x.geradoEm)}<br>por ${esc(x.geradoPor)}</div>
  </header>
  <dl>
    <dt>Período</dt><dd>${esc(x.periodo)}</dd>
    <dt>Caixas</dt><dd>${esc(x.caixas)}</dd>
    <dt>Filtros</dt><dd>${esc(x.filtros)}</dd>
    <dt>Movimentos</dt><dd>${e.itens.length}${e.mais ? '+' : ''}</dd>
  </dl>
  <table>
    <thead><tr><th>Data</th>${umCaixa ? '' : '<th>Caixa</th>'}<th>Descrição</th><th>Categoria</th><th>Forma</th><th>Origem</th><th>Quem</th><th class="v">Entrada</th><th class="v">Saída</th>${e.acumulado ? '<th class="v">Saldo</th>' : ''}</tr></thead>
    <tbody>${linhas || `<tr><td colspan="10" class="vazio">Nenhum movimento nesse período.</td></tr>`}</tbody>
  </table>
  <div class="soma">${soma}</div>
  ${e.saldoFinal == null ? '<p class="nota">Com esses filtros a lista mostra só uma parte dos movimentos, então o saldo do início e do fim fica de fora.</p>' : ''}
  ${e.comCancelados ? '<p class="nota">Os cancelados aparecem riscados e não entram nos totais.</p>' : ''}
  ${e.mais ? `<p class="nota">Mostrando só os ${LIMITE} movimentos mais novos. Diminua o período para ver o resto.</p>` : ''}
  <script>if (!/[?&]semImprimir=1/.test(location.search)) addEventListener('load', () => setTimeout(() => window.print(), 300));</script>
</body></html>`;
  return { nome: nomeArquivo(e, 'pdf'), conteudo: html };
}

module.exports = { csv, pdf, montar, LIMITE, celula, numero, esc, horaBR, dataBR, PERIODOS };
