// Exportar os relatórios do caixa (fase 5) em CSV e PDF, no mesmo molde do extrato (exportar.js):
//   • CSV: separador ";", valor com vírgula e sem ponto de milhar, UTF-8 com BOM (acento certo no Excel).
//   • PDF: página pronta para imprimir ou "Salvar como PDF" (A4 deitado), sem biblioteca nova.
// Cada relatório vira um "quadro" (título, informações do filtro, tabelas, conta que fecha) e o quadro
// vira CSV ou PDF. Assim o arquivo mostra exatamente o que a tela mostra.
const db = require('../db');
const rel = require('./relatorios');
const formasCad = require('../formas'); // Etapa 5 · lote 2: o nome de cada forma vem do cadastro
const { celula, numero, esc, horaBR, dataBR, PERIODOS } = require('./exportar');

const NOMES = {
  categorias: 'Fluxo de caixa por categoria',
  diario: 'Fluxo de caixa diário',
  saldos: 'Saldo por caixa numa data',
  sessoes: 'Sessões e fechamentos',
  formas: 'Entradas por forma de pagamento',
  descontos: 'Descontos e valores a mais',
  receber: 'A receber',
  servico: 'Serviço por garçom',
  vendas: 'Vendas', // Relatórios › Vendas (07/12)
  equipe: 'Descontos e cancelamentos por pessoa', // Relatórios › Equipe (07/12)
};
const CANAIS = { entrega: 'Entrega', retirada: 'Retirada', mesa: 'Mesa', frente: 'Frente de caixa' };
const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const rotuloColuna = (id) => (id.length === 7 ? `${MESES[Number(id.slice(5, 7)) - 1]}/${id.slice(2, 4)}` : `${id.slice(8, 10)}/${id.slice(5, 7)}`);
const FORMAS = { dinheiro: 'Dinheiro', pix: 'Pix', debito: 'Débito', credito: 'Crédito', vale: 'Vale', app: 'App' };
const R = (v) => ({ v });          // célula de dinheiro (centavos)
const total = (arr) => arr.reduce((s, v) => s + v, 0);

/* ---------- Cada relatório vira um quadro ---------- */
const QUADROS = {
  categorias(r) {
    const cols = r.colunas.map((c) => rotuloColuna(c.id));
    const linhas = [];
    const linha = (nome, valores, tot, k = '') => linhas.push({ k, c: [nome, ...valores.map(R), R(tot)] });
    linha('Saldo no início', r.colunas.map((c) => c.saldoInicial), r.saldoInicial, 'saldo');
    for (const [titulo, lado] of [['ENTRADAS', r.entradas], ['SAÍDAS', r.saidas]]) {
      linha(titulo, lado.valores, lado.total, 'titulo');
      for (const g of lado.grupos) {
        linha(g.grupo, g.valores, g.total, 'grupo');
        for (const k of g.categorias) linha(k.nome, k.valores, k.total, 'cat');
      }
    }
    if (r.repasses && r.repasses.valores.some(Boolean)) linha('Repasses (entrou − saiu)', r.repasses.valores, r.repasses.total, 'sub');
    linha('Resultado (entradas − saídas)', r.resultado.valores, r.resultado.total, 'total');
    linha('Saldo no fim', r.colunas.map((c) => c.saldoFinal), r.saldoFinal, 'saldo');
    return {
      info: [['Visão', r.visao === 'mes' ? 'Mensal (uma coluna por mês)' : 'Diária (uma coluna por dia)']],
      tabelas: [{ colunas: ['Categoria', ...cols, 'Total'], linhas, larga: cols.length > 10 }],
      soma: somaPadrao(r.saldoInicial, r.entradas.total, r.saidas.total, r.repasses?.total, r.saldoFinal),
    };
  },
  diario(r) {
    const rep = r.ignorarRepasses && r.dias.some((d) => d.repasses);
    const linhas = r.dias.map((d) => ({ k: '', c: [dataBR(d.data), R(d.entradas), R(d.saidas), ...(rep ? [R(d.repasses)] : []), R(d.resultado), R(d.saldoFinal)] }));
    linhas.push({ k: 'total', c: ['Total', R(r.totais.entradas), R(r.totais.saidas), ...(rep ? [R(r.totais.repasses)] : []), R(r.totais.resultado), R(r.saldoFinal)] });
    return {
      grafico: r.dias,
      info: r.menor ? [['Menor saldo', `${dataBR(r.menor.data)}: R$ ${numero(r.menor.saldo)}`], ['Maior saldo', `${dataBR(r.maior.data)}: R$ ${numero(r.maior.saldo)}`]] : [],
      tabelas: [{ colunas: ['Dia', 'Entradas', 'Saídas', ...(rep ? ['Repasses'] : []), 'Resultado', 'Saldo no fim do dia'], linhas }],
      soma: somaPadrao(r.saldoInicial, r.totais.entradas, r.totais.saidas, r.totais.repasses, r.saldoFinal),
    };
  },
  saldos(r) {
    const linhas = r.lista.map((k) => ({ k: '', c: [k.nome + (k.ativo ? '' : ' (desativado)'), k.tipoNome, k.ultimo ? dataBR(k.ultimo) : '', R(k.saldo), R(k.saldoAgora)] }));
    linhas.push({ k: 'total', c: ['Total', '', '', R(r.total), R(r.totalAgora)] });
    return {
      tabelas: [{ colunas: ['Caixa', 'Tipo', 'Último movimento até a data', `Saldo em ${dataBR(r.data)}`, 'Saldo agora'], linhas }],
      soma: [['Total em ' + dataBR(r.data), r.total, 'total']],
    };
  },
  sessoes(r) {
    const t = r.totais;
    const porPessoa = r.porOperador.map((o) => ({ k: '', c: [o.operador, String(o.sessoes), String(o.comDiferenca), R(o.sobras), R(o.faltas), R(o.resultado)] }));
    porPessoa.push({ k: 'total', c: ['Total', String(t.sessoes), String(t.comDiferenca), R(t.sobras), R(t.faltas), R(t.resultado)] });
    const sess = r.lista.map((s) => ({ k: s.aberta ? 'fraco' : '', c: [
      s.dia ? dataBR(s.dia) : '', s.caixaNome, s.operador,
      `${horaBR(s.abertaEm)}${s.abertaPor ? ` · ${s.abertaPor}` : ''}`,
      s.aberta ? 'Aberta agora' : `${horaBR(s.fechadaEm)}${s.fechadaPor ? ` · ${s.fechadaPor}` : ''}`,
      R(s.abriuCom), s.esperado == null ? '' : R(s.esperado), s.contado == null ? '' : R(s.contado), s.diferenca == null ? '' : R(s.diferenca),
      [s.revisoes ? `Revisado ${s.revisoes}x` : '', s.motivo].filter(Boolean).join(' · '),
    ] }));
    return {
      info: [['Responsável', 'Na bolsa, o dono dela; na gaveta, quem fechou (contou) o caixa']],
      tabelas: [
        { titulo: 'Sobras e faltas por pessoa', colunas: ['Pessoa', 'Sessões', 'Com diferença', 'Sobras', 'Faltas', 'Resultado'], linhas: porPessoa },
        { titulo: 'Sessões', colunas: ['Dia', 'Caixa', 'Responsável', 'Abertura', 'Fechamento', 'Abriu com', 'Deveria ter', 'Contado', 'Diferença', 'Revisões e motivo'], linhas: sess },
      ],
      soma: [['Sobras', t.sobras, '−'], ['Faltas', t.faltas, '='], ['Resultado', t.resultado, 'total']],
    };
  },
  formas(r) {
    /* Etapa 5 · lote 3: Bruto, Taxa (da forma, na época da venda) e Líquido */
    const linhas = r.formas.map((x) => ({ k: '', c: [x.nome, String(x.qtd), R(x.valor), R(x.taxa || 0), R(x.valor - (x.taxa || 0)), `${String(x.pct).replace('.', ',')}%`] }));
    if (r.semForma.length) {
      const soma = total(r.semForma.map((x) => x.valor));
      linhas.push({ k: 'grupo', c: ['Sem forma de pagamento', String(total(r.semForma.map((x) => x.qtd))), R(soma), R(0), R(soma), ''] });
      for (const x of r.semForma) linhas.push({ k: 'cat', c: [x.nome, String(x.qtd), R(x.valor), R(0), R(x.valor), `${String(x.pct).replace('.', ',')}%`] });
    }
    linhas.push({ k: 'total', c: ['Total de entradas', String(total([...r.formas, ...r.semForma].map((x) => x.qtd))), R(r.total), R(r.taxa || 0), R(r.total - (r.taxa || 0)), r.total ? '100%' : ''] });
    return { tabelas: [{ colunas: ['Forma', 'Lançamentos', 'Bruto', 'Taxa', 'Líquido', 'Parte'], linhas }], soma: [['Total das formas', r.totalFormas, '−'], ['Taxas', r.taxa || 0, '='], ['Líquido', r.liquido ?? r.totalFormas - (r.taxa || 0), 'total']] };
  },
  /* Etapa 5 · lote 6: o serviço da mesa por garçom, no período */
  servico(r) {
    const linhas = r.lista.map((x) => ({ k: '', c: [x.nome, String(x.mesas), R(x.noCaixa || 0), R(x.noConvenio || 0), R(x.valor)] }));
    linhas.push({ k: 'total', c: ['Total', String(r.lista.reduce((s, x) => s + x.mesas, 0)), R(r.total - (r.noConvenio || 0)), R(r.noConvenio || 0), R(r.total)] });
    return { tabelas: [{ colunas: ['Garçom', 'Mesas', 'No caixa', 'No convênio', 'Serviço'], linhas }], soma: [['Total do serviço', r.total, 'total']] };
  },
  /* Etapa 5 · lote 4: o que ainda vai entrar (de hoje em diante), por data prevista, forma e caixa */
  receber(r) {
    const linhas = r.itens.map((x) => ({ k: '', c: [dataBR(x.previsto), x.nome, x.caixaNome, String(x.qtd), R(x.bruto), R(x.taxa), R(x.liquido)] }));
    linhas.push({ k: 'total', c: ['Total', '', '', String(r.itens.reduce((s, x) => s + x.qtd, 0)), R(r.total.bruto), R(r.total.taxa), R(r.total.liquido)] });
    /* 07/12 (revisão): os convênios em aberto, como a tela mostra (só vêm para quem vê Convênios: src/caixa/relatorios.js) */
    const conv = r.convenios;
    const tabConv = conv ? [{ titulo: 'Convênios em aberto', colunas: ['Cliente', 'Empresa', 'Fechamento', 'Compras', 'Fechamento chegou', 'Em aberto'],
      linhas: [...conv.lista.map((x) => ({ k: '', c: [x.nome, x.empresa || '', `Dia ${x.diaFechamento}`, String(x.compras ?? ''), x.vencido ? R(x.vencido) : '', R(x.devido)] })),
        { k: 'total', c: ['Total', '', '', '', R(conv.vencido), R(conv.devido)] }] }] : [];
    return {
      tabelas: [{ ...(conv ? { titulo: 'Maquininhas e Pix' } : {}), colunas: ['Previsto para', 'Forma', 'Caixa', 'Vendas', 'Bruto', 'Taxa', 'Líquido'], linhas }, ...tabConv],
      soma: [['Bruto', r.total.bruto, '−'], ['Taxas', r.total.taxa, '='], ['Líquido a receber', r.total.liquido, 'total']],
      info: [['A partir de', dataBR(r.data)], ...(r.proximo ? [['Próximo recebimento', `${dataBR(r.proximo.data)}: R$ ${numero(r.proximo.valor)}`]] : []),
        ...(conv ? [['Convênios em aberto', `R$ ${numero(conv.devido)} (${conv.lista.length})`], ['Fechamento chegou', `R$ ${numero(conv.vencido)} (${conv.qtdVencido})`]] : [])],
    };
  },
  descontos(r, nomesFormas = FORMAS) {
    const t = r.totais;
    /* 07/12: a correção de valor de pagamento entra com a origem no motivo */
    /* 07/12 (decisão do dono): o desconto devolvido ao tirar um pedido de um convênio quitado entra como linha negativa */
    const linhas = r.lista.map((x) => (x.devolvido
      ? { k: 'sub', c: [dataBR(x.data), '', x.descricao, '', x.usuario || '', '', '', R(-x.devolvido), `Desconto devolvido: ${x.motivo}`] }
      : { k: '', c: [dataBR(x.data), x.caixaNome, x.descricao, nomesFormas[x.forma] || '', x.usuario || '', R(x.total), R(x.cobrado), R(x.diferenca), x.correcao ? `Correção de pagamento (pago antes R$ ${numero(x.pagoAntes)}): ${x.motivo}` : x.motivo] }));
    return {
      tabelas: [{ colunas: ['Dia', 'Caixa', 'Venda', 'Forma', 'Quem cobrou', 'Valor do pedido', 'Cobrado', 'Diferença', 'Motivo'], linhas }],
      soma: [[`Descontos (${t.qtdDescontos})`, t.descontos, ''], ...(t.devolvido ? [[`Já sem o desconto devolvido (${t.qtdDevolvidos})`, -t.devolvido, '']] : []), [`Valores a mais (${t.qtdAMais})`, t.aMais, '']],
    };
  },
};

/* ---------- Vendas (07/12): o Total de vendas do período por dia, forma, canal, categoria e produto ---------- */
QUADROS.vendas = (r) => {
  const t = r.totais;
  const pct = (p) => `${String(p).replace('.', ',')}%`;
  return {
    info: [['Pedidos', String(t.pedidos)], ['Ticket médio', `R$ ${numero(t.ticket)}`], ['Descontos', `R$ ${numero(t.descontos)} (${t.qtdDescontos})`],
      ['Serviço da mesa', `R$ ${numero(t.servico)}`], ['Cancelados', `${t.cancelados.qtd} · R$ ${numero(t.cancelados.valor)}`]],
    tabelas: [
      { titulo: 'Vendas por dia', colunas: ['Dia', 'Vendas', 'Valor'], linhas: [...r.porDia.map((d) => ({ k: '', c: [dataBR(d.data), String(d.pedidos), R(d.valor)] })), { k: 'total', c: ['Total', String(t.pedidos), R(t.vendas)] }] },
      { titulo: 'Formas de pagamento', colunas: ['Forma', 'Pagamentos', 'Vendas', 'Taxa', 'Líquido', 'Parte'],
        linhas: [...r.formas.map((x) => ({ k: '', c: [x.nome, String(x.qtd), R(x.valor), R(x.taxa), R(x.liquido), pct(x.pct)] })), { k: 'total', c: ['Total', '', R(t.vendas), R(t.taxa), R(t.liquido), t.vendas ? '100%' : ''] }] },
      { titulo: 'Por canal', colunas: ['Canal', 'Pedidos', 'Vendas', 'Ticket'], linhas: Object.entries(CANAIS).map(([id, nome]) => ({ k: '', c: [nome, String(r.canais[id]?.pedidos || 0), R(r.canais[id]?.valor || 0), R(r.canais[id]?.ticket || 0)] })) },
      { titulo: 'Categorias e produtos (valor dos itens, antes do desconto)', colunas: ['Categoria / produto', 'Quantidade', 'Valor', 'Parte'],
        linhas: r.categorias.flatMap((k) => [{ k: 'grupo', c: [k.nome, String(k.qtd), R(k.valor), pct(k.pct)] }, ...k.produtos.map((p) => ({ k: 'cat', c: [p.nome, String(p.qtd), R(p.valor), ''] }))]) },
    ],
    soma: [['Vendas', t.vendas, '−'], ['Taxas', t.taxa, '='], ['Líquido', t.liquido, 'total']],
  };
};

/* ---------- Equipe (07/12): descontos e cancelamentos por pessoa ---------- */
QUADROS.equipe = (r) => {
  const t = r.totais;
  const linhas = r.pessoas.map((p) => ({ k: '', c: [p.nome, String(p.qtdDescontos), R(p.descontos), String(p.qtdAcrescimos), R(p.acrescimos), String(p.qtdCancelamentos), R(p.cancelamentos)] }));
  linhas.push({ k: 'total', c: ['Total', String(t.qtdDescontos), R(t.descontos), String(t.qtdAcrescimos), R(t.acrescimos), String(t.qtdCancelamentos), R(t.cancelamentos)] });
  const canc = r.pessoas.flatMap((p) => p.itens.cancelamentos.map((x) => ({ k: '', c: [dataBR(x.data), p.nome, x.tipo === 'mesa' ? `Mesa ${String(x.mesa).padStart(2, '0')} · comanda #${x.comanda}` : `Pedido #${x.num}`, CANAIS[x.canal] || '', R(x.valor), x.motivo] })));
  return {
    tabelas: [
      { colunas: ['Pessoa', 'Descontos', 'R$ descontos', 'Acréscimos', 'R$ acréscimos', 'Cancelamentos', 'R$ cancelados'], linhas },
      { titulo: 'Cancelamentos', colunas: ['Dia', 'Quem cancelou', 'Pedido ou mesa', 'Canal', 'Valor', 'Motivo'], linhas: canc },
    ],
    soma: [['Descontos dados', t.descontos, ''], ['Cancelados', t.cancelamentos, '']],
  };
};

/* saldo no início + entradas − saídas (± repasses) = saldo no fim */
function somaPadrao(ini, ent, sai, rep, fim) {
  return [['Saldo no início', ini, '+'], ['Entradas', ent, '−'], ['Saídas', sai, rep ? (rep > 0 ? '+' : '−') : '='],
    ...(rep ? [['Repasses', Math.abs(rep), '=']] : []), ['Saldo no fim', fim, 'total']];
}

async function montar(tipo, q, usuario) {
  const r = await rel.gerar(tipo, q, usuario);
  const q2 = QUADROS[tipo](r, { ...FORMAS, ...(await formasCad.nomes()) });
  const { rows: contas } = await db.query('SELECT id, nome FROM caixa_contas');
  const nome = Object.fromEntries(contas.map((k) => [k.id, k.nome]));
  const p = r.periodo;
  const info = [
    ...(p ? [['Período', `${p.de === p.ate ? dataBR(p.de) : `${dataBR(p.de)} a ${dataBR(p.ate)}`} (${PERIODOS[p.nome] || p.nome})`]] : [['Data', dataBR(r.data)]]),
    ['Caixas', r.todos ? 'Todos os caixas' : r.caixas.map((id) => nome[id]).join(', ')],
    ...(r.ignorarRepasses != null ? [['Repasses', r.ignorarRepasses ? 'Escondidos das entradas e saídas (o saldo não muda)' : 'Incluídos nas entradas e saídas']] : []),
    ...(q2.info || []),
  ];
  const sufixo = p ? `${p.de}${p.de === p.ate ? '' : `_a_${p.ate}`}` : r.data;
  return {
    ...q2, r, info, titulo: NOMES[tipo],
    loja: require('../loja').obter()?.config?.marca?.nome || 'Fomito',
    geradoEm: horaBR(Date.now()), geradoPor: usuario?.nome || 'Equipe',
    arquivo: `relatorio_${tipo}_${sufixo}`,
  };
}

/* ---------- CSV ---------- */
async function csv(tipo, q, usuario) {
  const x = await montar(tipo, q, usuario);
  const linha = (cols) => cols.map((v) => celula(v && typeof v === 'object' ? numero(v.v, false) : v)).join(';');
  const out = [linha([`${x.loja} · ${x.titulo}`]), ...x.info.map(([a, b]) => linha([a, b])), linha(['Gerado em', `${x.geradoEm} por ${x.geradoPor}`])];
  for (const t of x.tabelas) {
    out.push('');
    if (t.titulo) out.push(linha([t.titulo]));
    out.push(linha(t.colunas));
    for (const l of t.linhas) out.push(linha(l.k === 'cat' ? [`  ${l.c[0]}`, ...l.c.slice(1)] : l.c));
  }
  out.push('');
  for (const [rotulo, v] of x.soma) out.push(linha([rotulo, numero(v, false)]));
  return { nome: `${x.arquivo}.csv`, conteudo: `﻿${out.join('\r\n')}\r\n` };
}

/* ---------- PDF (página de impressão) ---------- */
/* Gráfico do saldo (fluxo diário), desenhado no servidor: linha do saldo e barras do resultado do dia */
function graficoSvg(dias) {
  if (dias.length < 2) return '';
  const L = 1000, A = 220, e = 70, d = 12, t = 14, meio = 150, base = 205;
  const saldos = dias.map((x) => x.saldoFinal);
  let lo = Math.min(0, ...saldos), hi = Math.max(0, ...saldos);
  if (hi === lo) hi = lo + 100;
  const x = (i) => e + (i * (L - e - d)) / (dias.length - 1);
  const y = (v) => t + (1 - (v - lo) / (hi - lo)) * (meio - t);
  const linha = saldos.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const res = dias.map((x2) => x2.resultado);
  const mr = Math.max(1, ...res.map(Math.abs));
  const zeroB = (meio + 12 + base) / 2, hb = (base - meio - 12) / 2;
  const larg = Math.max(2, Math.min(14, ((L - e - d) / dias.length) * 0.6));
  const barras = res.map((v, i) => v ? `<rect x="${(x(i) - larg / 2).toFixed(1)}" y="${(v > 0 ? zeroB - (v / mr) * hb : zeroB).toFixed(1)}" width="${larg.toFixed(1)}" height="${Math.max(1, (Math.abs(v) / mr) * hb).toFixed(1)}" rx="1.5" fill="${v > 0 ? '#22C55E' : '#EF4444'}" opacity=".75"/>` : '').join('');
  const salto = Math.ceil(dias.length / 10);
  const rot = dias.map((x2, i) => ((dias.length - 1 - i) % salto === 0 ? `<text x="${x(i).toFixed(1)}" y="${A - 1}" text-anchor="middle">${x2.data.slice(8, 10)}/${x2.data.slice(5, 7)}</text>` : '')).join('');
  const grade = [hi, (hi + lo) / 2, lo].map((v) => `<line x1="${e}" x2="${L - d}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="#e7e2f0" stroke-dasharray="${v === lo ? '0' : '3 4'}"/><text x="${e - 8}" y="${(y(v) + 3).toFixed(1)}" text-anchor="end">${numero(Math.round(v))}</text>`).join('');
  return `<figure class="graf"><figcaption>Saldo no fim de cada dia <span>· barras: resultado do dia (verde entrou mais, vermelho saiu mais)</span></figcaption>
    <svg viewBox="0 0 ${L} ${A}" role="img" aria-label="Saldo no fim de cada dia">${grade}
    ${lo < 0 ? `<line x1="${e}" x2="${L - d}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" stroke="#b91c1c" stroke-width=".8"/>` : ''}
    <path d="${linha} L${x(dias.length - 1).toFixed(1)},${y(lo).toFixed(1)} L${x(0).toFixed(1)},${y(lo).toFixed(1)} Z" fill="#4B2B8F" opacity=".08"/>
    <path d="${linha}" fill="none" stroke="#4B2B8F" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>
    <line x1="${e}" x2="${L - d}" y1="${zeroB}" y2="${zeroB}" stroke="#d9d3e6"/>${barras}${rot}</svg></figure>`;
}

async function pdf(tipo, q, usuario) {
  const x = await montar(tipo, q, usuario);
  const cel = (v, i) => (v && typeof v === 'object'
    ? `<td class="v ${v.v < 0 ? 'neg' : ''}">${v.v ? numero(v.v) : '<span class="z">–</span>'}</td>`
    : `<td class="${i ? '' : 'nome'}">${esc(v)}</td>`);
  const tabelas = x.tabelas.map((t) => `
    ${t.titulo ? `<h2>${esc(t.titulo)}</h2>` : ''}
    <table class="${t.larga ? 'larga' : ''}">
      <thead><tr>${t.colunas.map((c, i) => `<th class="${i && t.linhas.some((l) => l.c[i] && typeof l.c[i] === 'object') ? 'v' : ''}">${esc(c)}</th>`).join('')}</tr></thead>
      <tbody>${t.linhas.map((l) => `<tr class="${l.k}">${l.c.map(cel).join('')}</tr>`).join('') || `<tr><td colspan="${t.colunas.length}" class="vazio">Nada nesse período.</td></tr>`}</tbody>
    </table>`).join('');
  const soma = x.soma.map(([rot, v, op]) => `<div class="${op === 'total' ? 'total' : ''}"><span>${esc(rot)}</span><b class="${v < 0 ? 'neg' : ''}">R$ ${numero(v)}</b></div>${op && op !== 'total' ? `<i>${op}</i>` : ''}`).join('');
  const html = `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(x.titulo)} · ${esc(x.info[0][1])}</title>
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
  h2 { font-family: Nunito, Inter, sans-serif; font-size: 13px; color: #4B2B8F; margin: 18px 0 6px; }
  .gerado { text-align: right; color: #6b6280; font-size: 10px; }
  dl { display: grid; grid-template-columns: max-content 1fr; gap: 3px 12px; margin: 0 0 12px; }
  dt { color: #6b6280; } dd { margin: 0; font-weight: 600; }
  table { width: 100%; border-collapse: collapse; }
  table.larga { font-size: 8px; } table.larga td, table.larga th { padding: 3px 3px; }
  thead { display: table-header-group; }
  th { text-align: left; font-size: 9.5px; text-transform: uppercase; letter-spacing: .04em; color: #6b6280; border-bottom: 1px solid #d9d3e6; padding: 5px 6px; }
  table.larga th { font-size: 7.5px; letter-spacing: 0; }
  td { padding: 4px 6px; border-bottom: 1px solid #efebf5; vertical-align: top; }
  tr { break-inside: avoid; }
  .v, th.v { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .neg { color: #b91c1c; } .z { color: #c9c3d4; }
  tr.titulo td { background: #f4f0fb; color: #4B2B8F; font-weight: 800; letter-spacing: .03em; border-top: 1px solid #d9d3e6; }
  tr.grupo td { font-weight: 700; }
  tr.cat td.nome { padding-left: 18px; color: #4a4160; }
  tr.cat td { color: #4a4160; }
  tr.sub td { font-style: italic; color: #6b6280; }
  tr.total td { font-weight: 800; border-top: 1.5px solid #4B2B8F; }
  tr.saldo td { font-weight: 700; color: #4B2B8F; background: #faf8fd; }
  tr.fraco td { color: #9c95a8; }
  .soma { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 14px; margin-top: 14px; padding-top: 10px; border-top: 2px solid #4B2B8F; break-inside: avoid; }
  .soma div { display: flex; flex-direction: column; align-items: flex-end; } .soma span { color: #6b6280; font-size: 10px; }
  .soma b { font-size: 14px; font-variant-numeric: tabular-nums; } .soma .total b { font-size: 16px; color: #4B2B8F; } .soma i { color: #8a8299; font-style: normal; font-size: 14px; }
  .graf { margin: 4px 0 14px; break-inside: avoid; } .graf figcaption { font-weight: 700; color: #4B2B8F; margin-bottom: 4px; } .graf figcaption span { font-weight: 400; color: #8a8299; }
  .graf svg { width: 100%; height: auto; } .graf text { font-size: 10px; fill: #8a8299; font-family: Inter, Arial, sans-serif; }
  .vazio { text-align: center; color: #8a8299; padding: 24px; }
  @media print { body { padding: 0; } .barra { display: none; } }
</style></head>
<body>
  <div class="barra"><button class="sec" onclick="window.close()">Fechar</button><button onclick="window.print()">Imprimir ou salvar em PDF</button></div>
  <header>
    <h1>${esc(x.loja)}<small>${esc(x.titulo)}</small></h1>
    <div class="gerado">Gerado em ${esc(x.geradoEm)}<br>por ${esc(x.geradoPor)}</div>
  </header>
  <dl>${x.info.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl>
  ${x.grafico ? graficoSvg(x.grafico) : ''}
  ${tabelas}
  <div class="soma">${soma}</div>
  <script>if (!/[?&]semImprimir=1/.test(location.search)) addEventListener('load', () => setTimeout(() => window.print(), 300));</script>
</body></html>`;
  return { nome: `${x.arquivo}.pdf`, conteudo: html };
}

module.exports = { csv, pdf, montar, NOMES };
