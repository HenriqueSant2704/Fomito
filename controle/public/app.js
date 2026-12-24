/* Controle de mensalidades do Fomito (Miguel e Lucas) · visual novo (17/12).
   Pega tudo de /api/tudo e monta as telas: Visão geral, Restaurantes (com a página de cada um),
   Conferir comprovantes, Lembretes e Regras. O detalhe de uma fatura abre num painel na lateral. */
{
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const CORES = ['#4B2B8F', '#C26800', '#0F766E', '#1D63C9', '#B91C1C', '#7A62B8', '#15803D', '#A16207'];
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const brlC = (v) => 'R$ ' + Math.round(v || 0).toLocaleString('pt-BR');
const br = (s) => s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '';
const dia = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso)); // "AAAA-MM-DD"
const hora = (iso) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const quando = (iso) => iso ? br(dia(iso)) + ' às ' + hora(iso) : '';
const dias = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
const somaDias = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const nomeRef = (r) => MESES[+r.slice(5, 7) - 1] + '/' + r.slice(0, 4);
const curtoRef = (r) => MESES[+r.slice(5, 7) - 1].slice(0, 3);
const proxRef = (r) => { let [y, m] = r.split('-').map(Number); m++; if (m > 12) { m = 1; y++; } return y + '-' + String(m).padStart(2, '0'); };
const antRef = (r) => { let [y, m] = r.split('-').map(Number); m--; if (!m) { m = 12; y--; } return y + '-' + String(m).padStart(2, '0'); };
const ini = (n) => n.split(' ').filter((w) => w && !['do', 'da', 'de', 'dos', 'das', 'e'].includes(w.toLowerCase())).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const cor = (r) => CORES[(r.id - 1) % CORES.length];
const av = (r, g) => `<div class="av${g ? ' g' : ''}" style="background:${cor(r)}">${esc(ini(r.nome))}</div>`;
const plural = (n, um, varios) => n + ' ' + (n === 1 ? um : varios);
const num = (v) => parseFloat(String(v).replace(/\./g, '').replace(',', '.'));
const dinheiro = (v) => Number(v).toFixed(2).replace('.', ',');

/* Ícones de linha (24x24) */
const ICO = {
  geral: '<path d="M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-3H4zM14 7h6V4h-6z"/>',
  rest: '<path d="M3 9l1.5-5h15L21 9M3 9v11h18V9M3 9h18M9 20v-6h6v6"/>',
  comp: '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13l2 2 4-4"/>',
  sino: '<path d="M18 8a6 6 0 10-12 0c0 7-3 8-3 8h18s-3-1-3-8M13.7 20a2 2 0 01-3.4 0"/>',
  regras: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  busca: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  mais: '<path d="M12 5v14M5 12h14"/>',
  ok: '<path d="M5 12l5 5 9-10"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  seta: '<path d="M9 6l6 6-6 6"/>',
  volta: '<path d="M15 6l-6 6 6 6"/>',
  doc: '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13h6M9 17h4"/>',
  mao: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/>',
  clip: '<path d="M21 11l-8.5 8.5a5 5 0 01-7-7L14 4a3.5 3.5 0 015 5l-8.5 8.5a2 2 0 01-3-3L15 7"/>',
  zap: '<path d="M4 20l1.3-3.9A8 8 0 1112 20a8 8 0 01-4.1-1.1z"/>',
  cancel: '<circle cx="12" cy="12" r="9"/><path d="M6 18L18 6"/>',
  carteira: '<path d="M3 7h16a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2zM3 7l12-4v4M16 13h2"/>',
  receber: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  alerta: '<path d="M12 3l10 18H2zM12 10v5M12 18h.01"/>',
  relogio: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  alvo: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  local: '<path d="M12 21s-7-6.2-7-12a7 7 0 0114 0c0 5.8-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
  pessoa: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  tel: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2"/>',
  cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  presente: '<path d="M4 11h16v10H4zM2 7h20v4H2zM12 7v14M12 7S10.5 3 8 3a2 2 0 000 4M12 7s1.5-4 4-4a2 2 0 010 4"/>',
  chave: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M17 6l3 3M14 9l2 2"/>',
  editar: '<path d="M16.5 3.5a2.1 2.1 0 013 3L7 19l-4 1 1-4z"/>',
  sair: '<path d="M15 4h4a1 1 0 011 1v14a1 1 0 01-1 1h-4M10 17l5-5-5-5M15 12H3"/>',
  escudo: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  globo: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  servidor: '<rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/>',
  banco: '<ellipse cx="12" cy="5.5" rx="8" ry="2.5"/><path d="M4 5.5v13C4 20 7.6 21 12 21s8-1 8-2.5v-13M4 12c0 1.5 3.6 2.5 8 2.5s8-1 8-2.5"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M9 20h6M12 16v4"/>',
  pulso: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  pix: '<path d="M12 3l4 4-4 4-4-4zM12 13l4 4-4 4-4-4zM3 12l4-4 4 4-4 4zM13 12l4-4 4 4-4 4z"/>',
};
const svg = (k, sw = 1.8) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[k]}</svg>`;

let D = null;                    // dados do servidor
let rota = 'geral';              // geral, restaurantes, comprovantes, lembretes, gastos, ajustes ou r-<id> (página do restaurante)
let filtro = 'ativos', busca = '', aba = 'faturas', filtroF = 'todas', compSel = null, gavetaId = null;

/* ---------- conversa com o servidor ---------- */
async function api(caminho, corpo, metodo) {
  const r = await fetch('/api' + caminho, {
    method: metodo || (corpo ? 'POST' : 'GET'),
    headers: corpo ? { 'Content-Type': 'application/json' } : {},
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && caminho !== '/entrar') { telaEntrar(); throw new Error('Entre de novo.'); }
  if (!r.ok) { const e = new Error(j.erro || 'Algo deu errado. Tente de novo.'); e.dados = j; throw e; }
  return j;
}
async function carregar() {
  D = await api('/tudo');
  render();
  reabrirGaveta();
}
/** Depois de buscar os dados de novo, atualiza o painel lateral que está aberto (fatura, ou gasto: "g" + id) */
function reabrirGaveta() {
  if (!gavetaId) return;
  if (String(gavetaId)[0] === 'g') { if (!Gastos.abrirGasto(gavetaId.slice(1))) fecharGaveta(); } else if (acharF(gavetaId)) abrirFatura(gavetaId); else fecharGaveta();
}

/* ---------- regras das mensalidades ---------- */
const SIT = {
  paga: { txt: 'Paga', cls: 'p-paga' }, em_analise: { txt: 'Em análise', cls: 'p-analise' },
  vencida: { txt: 'Vencida', cls: 'p-vencida' }, em_aberto: { txt: 'Em aberto', cls: 'p-aberto' },
  cancelada: { txt: 'Cancelada', cls: 'p-cancelada' },
};
function selo(f) {
  const s = SIT[f.situacao];
  let t = s.txt;
  if (f.situacao === 'vencida') { const a = dias(f.vencimento, D.hoje); t = 'Vencida há ' + plural(a, 'dia', 'dias'); }
  return `<span class="pill ${s.cls}">${esc(t)}</span>`;
}
function falta(f) {
  if (f.situacao !== 'em_aberto') return '';
  const d = dias(D.hoje, f.vencimento);
  return d <= D.regras.dias_aviso ? `<span class="vence">${d === 0 ? 'Vence hoje' : 'Vence em ' + plural(d, 'dia', 'dias')}</span>` : '';
}
/* Promoção: nos primeiros N meses (contados da primeira mensalidade) vale o valor da promoção */
function fimPromo(r) { if (!(r.promo_meses > 0 && r.promo_valor > 0)) return null; let m = r.inicio; for (let i = 1; i < r.promo_meses; i++) m = proxRef(m); return m; }
const valorDoMes = (r, ref) => { const f = fimPromo(r); return f && ref >= r.inicio && ref <= f ? r.promo_valor : r.valor; };
const valorAtual = (r) => valorDoMes(r, D.hoje.slice(0, 7));
const naPromo = (r) => { const f = fimPromo(r); return f && D.hoje.slice(0, 7) <= f; };
function textoPromo(valorNormal, promoValor, meses, inicio) {
  if (!(promoValor > 0 && meses > 0) || !inicio) return '';
  let fim = inicio; for (let i = 1; i < meses; i++) fim = proxRef(fim);
  return `${brl(promoValor)} ${meses === 1 ? 'em ' + nomeRef(inicio) : 'de ' + nomeRef(inicio) + ' a ' + nomeRef(fim)}, depois ${brl(valorNormal || 0)} por mês`;
}
/** Dia do vencimento do restaurante: o dele (17/12) ou o das regras */
const diaR = (r) => (r?.dia_vencimento >= 1 ? r.dia_vencimento : D.regras.dia_vencimento);
/** Vencimento de um mês para o restaurante (se o mês for curto, o último dia) */
function vencDe(ref, r) {
  const [y, m] = ref.split('-').map(Number), ult = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return ref + '-' + String(Math.min(diaR(r), ult)).padStart(2, '0');
}

const comR = (r) => r.faturas.map((f) => ({ ...f, r }));
const todasMesmo = () => D.restaurantes.flatMap(comR);                              // inclusive canceladas
const todas = () => todasMesmo().filter((f) => f.situacao !== 'cancelada');         // as que valem
const acharF = (id) => todasMesmo().find((f) => f.id === +id);
const acharR = (id) => D.restaurantes.find((x) => x.id === +id);
function resumo(r) {
  const fs = r.faturas.filter((f) => f.situacao !== 'cancelada');
  const venc = fs.filter((f) => f.situacao === 'vencida'), ana = fs.filter((f) => f.situacao === 'em_analise'),
    abe = fs.filter((f) => f.situacao === 'em_aberto'), pagas = fs.filter((f) => f.situacao === 'paga');
  let st, txt, cls;
  if (!r.ativo) { st = 'cancelado'; txt = 'Cancelado'; cls = 'p-cancelada'; }
  else if (venc.length) { st = 'vencida'; txt = venc.length > 1 ? venc.length + ' vencidas' : 'Vencida'; cls = 'p-vencida'; }
  else if (ana.length) { st = 'analise'; txt = 'Em análise'; cls = 'p-analise'; }
  else { st = 'dia'; txt = abe.length ? 'Em aberto' : 'Em dia'; cls = abe.length ? 'p-aberto' : 'p-dia'; }
  const devendo = [...venc, ...abe].reduce((s, f) => s + f.valor, 0);
  const aberta = fs.filter((f) => f.situacao !== 'paga').sort((a, b) => a.vencimento < b.vencimento ? -1 : 1)[0];
  const recebido = pagas.reduce((s, f) => s + f.valor, 0);
  const emDia = pagas.filter((f) => f.data_pagamento && f.data_pagamento <= f.vencimento).length;
  return { fs, venc, ana, abe, pagas, st, txt, cls, devendo, recebido, prox: aberta || null, pontual: pagas.length ? Math.round(emDia / pagas.length * 100) : null };
}
/** Próxima fatura que a cobrança automática vai criar (pula os meses que já têm fatura, inclusive lançada à mão) */
function proximaAuto(r) {
  if (!r.ativo) return null;
  const tem = new Set(r.faturas.map((f) => f.referencia));
  let ref = r.cobrar_desde && r.cobrar_desde > r.inicio ? r.cobrar_desde : r.inicio;
  for (let i = 0; i < 240; i++) {
    if (!tem.has(ref) && vencDe(ref, r) >= D.hoje) { const em = somaDias(vencDe(ref, r), -D.regras.dias_fatura); return { ref, em: em < D.hoje ? D.hoje : em }; }
    ref = proxRef(ref);
  }
  return null;
}
/** Pelas regras, o lembrete já deveria sair hoje? (X dias depois do vencimento, depois a cada Y dias, no máximo N vezes) */
function lembrarHoje(f) {
  if (f.situacao !== 'vencida') return false;
  const rg = D.regras, n = f.lembretes.length;
  if (n >= rg.lembrete_max) return false;
  if (!n) return dias(f.vencimento, D.hoje) >= rg.lembrete_depois;
  return dias(dia(f.lembretes[n - 1].em), D.hoje) >= rg.lembrete_cada;
}
function mensagem(r, f, texto = D.regras.texto_lembrete) {
  return texto.replace(/\{responsavel\}/g, (r.responsavel || '').split(' ')[0] || 'tudo bem').replace(/\{restaurante\}/g, r.nome)
    .replace(/\{mes\}/g, nomeRef(f.referencia)).replace(/\{valor\}/g, brl(f.valor)).replace(/\{vencimento\}/g, br(f.vencimento));
}
const numeroZap = (r) => { let n = (r.whatsapp || '').replace(/\D/g, ''); if (n.length === 10 || n.length === 11) n = '55' + n; return n; };
const linkZap = (r, f) => { const n = numeroZap(r); return n ? `https://wa.me/${n}?text=${encodeURIComponent(mensagem(r, f))}` : null; };

/** Tudo o que aconteceu com as faturas, do mais novo para o mais antigo */
function eventos(fs, comNome) {
  const ev = [];
  for (const f of fs) {
    const ref = nomeRef(f.referencia), de = comNome ? f.r.nome + ' · ' : '';
    if (f.origem === 'manual') ev.push({ em: f.criado_em, c: 'laranja', i: 'mao', t: `Fatura de ${ref} lançada à mão`, s: `${de}${brl(f.valor)}${f.criado_por ? ' · por ' + f.criado_por : ''}`, f });
    else if (f.criado_em) ev.push({ em: f.criado_em, c: '', i: 'doc', t: `Fatura de ${ref} criada`, s: `${de}${brl(f.valor)} · pela cobrança automática`, f, auto: true });
    f.recusas.forEach((x) => ev.push({ em: x.em, c: 'vermelho', i: 'x', t: `Comprovante de ${ref} recusado`, s: `${de}${x.motivo} · por ${x.por}`, f }));
    if (f.enviado_em) ev.push({ em: f.enviado_em, c: 'azul', i: 'clip', t: `Comprovante de ${ref} enviado`, s: `${de}pelo restaurante${f.data_pagamento ? ', diz que pagou em ' + br(f.data_pagamento) : ''}`, f });
    if (f.confirmado_em) ev.push(f.pago_por_nos
      ? { em: f.confirmado_em, c: 'verde', i: 'ok', t: `Pagamento de ${ref} lançado por vocês`, s: `${de}${brl(f.valor)} · pago em ${br(f.data_pagamento)} · comprovante anexado por ${f.confirmado_por}`, f }
      : { em: f.confirmado_em, c: 'verde', i: 'ok', t: `Pagamento de ${ref} confirmado`, s: `${de}${brl(f.valor)} · por ${f.confirmado_por}`, f });
    f.lembretes.forEach((x) => ev.push({ em: x.em, c: 'whats', i: 'zap', t: `Lembrete de ${ref} no WhatsApp`, s: `${de}por ${x.por}`, f }));
    if (f.cancelada_em) ev.push({ em: f.cancelada_em, c: 'cinza', i: 'cancel', t: `Fatura de ${ref} cancelada`, s: `${de}${f.cancelada_motivo || ''} · por ${f.cancelada_por}`, f });
  }
  return ev.filter((e) => e.em).sort((a, b) => a.em < b.em ? 1 : -1);
}
const linhaTempo = (ev, vazio) => ev.length
  ? `<ul class="tempo">${ev.map((e) => `<li><span class="tempo__p ${e.c}">${svg(e.i, 2.4)}</span><div><b>${esc(e.t)}</b></div><small>${esc(e.s)} · ${quando(e.em)}</small></li>`).join('')}</ul>`
  : `<p class="fraco" style="margin:0">${vazio}</p>`;

/* ---------- telas ---------- */
const T = {};

T.geral = () => {
  const ref = D.hoje.slice(0, 7);
  const doMes = todas().filter((f) => f.referencia === ref);
  const soma = (l) => l.reduce((s, f) => s + f.valor, 0);
  const por = (st) => soma(doMes.filter((f) => f.situacao === st));
  const esperado = soma(doMes), recebido = por('paga');
  const pc = esperado ? Math.round(recebido / esperado * 100) : 0;
  const pend = todas().filter((f) => f.situacao === 'em_analise'), vencs = todas().filter((f) => f.situacao === 'vencida');
  const abertas = todas().filter((f) => f.situacao === 'em_aberto' || f.situacao === 'vencida');
  const ativos = D.restaurantes.filter((r) => r.ativo);
  const receitaMes = ativos.reduce((s, r) => s + valorAtual(r), 0);
  const proximas = todas().filter((f) => f.situacao === 'em_aberto' && dias(D.hoje, f.vencimento) <= 30).sort((a, b) => a.vencimento < b.vencimento ? -1 : 1);
  const trilha = [['paga', 'var(--verde)', 'Pago'], ['em_analise', '#5B9BF0', 'Em análise'], ['vencida', '#F07A7E', 'Vencido'], ['em_aberto', '#9C86D6', 'Ainda vai vencer']];
  // últimos 6 meses
  const ms = []; let m = ref; for (let i = 0; i < 6; i++) { ms.unshift(m); m = antRef(m); }
  const cols = ms.map((rf) => {
    const fs = todas().filter((f) => f.referencia === rf), s = (st) => soma(fs.filter((f) => f.situacao === st));
    return { rf, tot: soma(fs), pg: s('paga'), an: s('em_analise'), ve: s('vencida'), ab: s('em_aberto') };
  });
  const max = Math.max(...cols.map((c) => c.tot), 1);
  const precisa = [...pend.map((f) => ({ f, ord: 0 })), ...vencs.map((f) => ({ f, ord: 1 }))];
  const atividade = eventos(todasMesmo(), true).filter((e) => !e.auto).slice(0, 7);
  return `
  <div class="mes-faixa">
   <div>
    <div class="mes-faixa__rot">Recebido em ${nomeRef(ref)}</div>
    <div class="mes-faixa__valor num">${brl(recebido)}</div>
    <div class="mes-faixa__de">de <b>${brl(esperado)}</b> previstos nas mensalidades que vencem neste mês</div>
    <div class="trilha">${esperado ? trilha.map(([st, c]) => `<i style="width:${por(st) / esperado * 100}%;background:${c}"></i>`).join('') : ''}</div>
    <div class="leg">${trilha.map(([st, c, n]) => `<span><i style="background:${c}"></i>${n} <b>${brl(por(st))}</b></span>`).join('')}</div>
   </div>
   <div class="anel" aria-label="${pc}% recebido">
    <svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="15.9155" fill="none" stroke="rgba(255,255,255,.14)" stroke-width="3.4"/>${pc ? `<circle cx="18" cy="18" r="15.9155" fill="none" stroke="#FF8A00" stroke-width="3.4" stroke-linecap="round" stroke-dasharray="${pc} ${100 - pc}"/>` : ''}</svg>
    <div class="anel__txt"><div><b>${pc}%</b><small>recebido</small></div></div>
   </div>
  </div>
  <div class="metricas">
   <div class="cartao metrica clic" data-ir="restaurantes"><div class="metrica__top"><span class="ico roxo">${svg('carteira')}</span>Receita por mês</div><div class="metrica__v num">${brl(receitaMes)}</div><div class="metrica__s">${plural(ativos.length, 'restaurante ativo', 'restaurantes ativos')}</div></div>
   <div class="cartao metrica"><div class="metrica__top"><span class="ico laranja">${svg('receber')}</span>A receber</div><div class="metrica__v num">${brl(soma(abertas))}</div><div class="metrica__s">${abertas.length ? plural(abertas.length, 'fatura em aberto', 'faturas em aberto') : 'Nenhuma fatura em aberto'}</div></div>
   <div class="cartao metrica clic" data-ir="comprovantes"><div class="metrica__top"><span class="ico azul">${svg('comp')}</span>Para conferir</div><div class="metrica__v num" style="color:var(--azul)">${pend.length}</div><div class="metrica__s">${pend.length ? brl(soma(pend)) + ' esperando vocês' : 'Nenhum comprovante esperando'}</div></div>
   <div class="cartao metrica clic" data-ir="lembretes"><div class="metrica__top"><span class="ico vermelho">${svg('alerta')}</span>Em atraso</div><div class="metrica__v num" style="color:var(--vermelho-escuro)">${brl(soma(vencs))}</div><div class="metrica__s">${vencs.length ? plural(vencs.length, 'fatura vencida', 'faturas vencidas') : 'Ninguém atrasado'}</div></div>
  </div>
  <div class="grade g2">
   <div class="grade">
    <div class="cartao secao"><div class="secao__cab"><h2>Precisa de vocês</h2>${precisa.length ? `<span class="fraco">${precisa.length}</span>` : ''}</div>
     ${precisa.length ? precisa.map(({ f }) => `<div class="acao">${av(f.r)}<div class="acao__info"><b>${esc(f.r.nome)}</b><span>${nomeRef(f.referencia)} · ${brl(f.valor)} · ${f.situacao === 'em_analise' ? 'comprovante enviado ' + quando(f.enviado_em) : 'venceu em ' + br(f.vencimento)}</span></div>${selo(f)}${f.situacao === 'em_analise' ? `<button class="btn peq pri" data-conf="${f.id}">Conferir</button>` : `<button class="btn peq zap" data-lemb="${f.id}">${svg('zap')}Lembrar</button>`}</div>`).join('')
      : `<div class="vazio">${svg('escudo')}${D.restaurantes.length ? 'Tudo certo por aqui. Nenhum comprovante esperando e ninguém atrasado.' : 'Nenhum restaurante cadastrado ainda. Comece em Restaurantes, no botão Novo restaurante.'}</div>`}
    </div>
    <div class="cartao secao"><div class="secao__cab"><h2>Próximos vencimentos</h2><span class="fraco">próximos 30 dias</span></div>
     ${proximas.length ? proximas.map((f) => `<div class="acao clic" data-fat="${f.id}" style="cursor:pointer"><div class="mesbloco ${f.situacao}"><b>${curtoRef(f.referencia).toUpperCase()}</b><span>${f.vencimento.slice(8)}</span></div><div class="acao__info"><b>${esc(f.r.nome)}</b><span>Mensalidade de ${nomeRef(f.referencia)} · vence ${br(f.vencimento)}</span></div>${falta(f)}<b class="num">${brl(f.valor)}</b></div>`).join('')
      : '<p class="fraco" style="margin:0">Nenhuma mensalidade vence nos próximos 30 dias.</p>'}
    </div>
   </div>
   <div class="grade">
    <div class="cartao secao"><div class="secao__cab"><h2>Recebido por mês</h2><span class="fraco">últimos 6 meses</span></div>
     <div class="barras">${cols.map((c) => `<div class="barra" title="${nomeRef(c.rf)}: ${brl(c.pg)} recebidos de ${brl(c.tot)}"><span class="barra__v">${c.pg ? brlC(c.pg) : '—'}</span><div class="barra__col" style="height:calc(${Math.max(c.tot / max * 100, 3)}% * .72)">${c.tot ? `<i style="height:${c.pg / c.tot * 100}%;background:var(--verde)"></i><i style="height:${c.an / c.tot * 100}%;background:#5B9BF0"></i><i style="height:${c.ve / c.tot * 100}%;background:#F07A7E"></i><i style="height:${c.ab / c.tot * 100}%;background:var(--roxo-borda)"></i>` : ''}</div><span class="barra__m">${curtoRef(c.rf)}</span></div>`).join('')}</div>
     <div class="leg claro"><span><i style="background:var(--verde)"></i>Pago</span><span><i style="background:#5B9BF0"></i>Em análise</span><span><i style="background:#F07A7E"></i>Vencido</span><span><i style="background:var(--roxo-borda)"></i>A vencer</span></div>
    </div>
    <div class="cartao secao"><div class="secao__cab"><h2>Atividade recente</h2></div>${linhaTempo(atividade, 'Nada aconteceu ainda.')}</div>
   </div>
  </div>`;
};

T.restaurantes = () => {
  const lista = D.restaurantes.map((r) => ({ r, ...resumo(r) }));
  const ok = (t, k) => k === 'ativos' ? t.r.ativo : k === 'cancelado' ? !t.r.ativo : t.r.ativo && t.st === k;
  const cont = (k) => lista.filter((t) => ok(t, k)).length;
  const b = busca.trim().toLowerCase();
  const fil = lista.filter((t) => ok(t, filtro) && (!b || (t.r.nome + ' ' + t.r.cidade + ' ' + t.r.responsavel).toLowerCase().includes(b)));
  const ch = [['ativos', 'Ativos'], ['dia', 'Em dia'], ['analise', 'Em análise'], ['vencida', 'Vencidos'], ['cancelado', 'Cancelados']];
  const ms = []; let m = D.hoje.slice(0, 7); for (let i = 0; i < 6; i++) { ms.unshift(m); m = antRef(m); }
  const pontos = (r) => `<div class="meses6">${ms.map((rf) => { const f = r.faturas.find((x) => x.referencia === rf); return `<i class="${f ? f.situacao : ''}" title="${nomeRef(rf)}: ${f ? SIT[f.situacao].txt : 'sem fatura'}"></i>`; }).join('')}</div>`;
  return `<div class="ferr"><div class="chips">${ch.map(([k, n]) => `<button class="chip ${filtro === k ? 'ativo' : ''}" data-filtro="${k}">${n}<span>${cont(k)}</span></button>`).join('')}</div>
  <div class="dir"><input class="campo-busca" id="busca" placeholder="Buscar por nome, cidade ou responsável" value="${esc(busca)}"><button class="btn pri" id="novo">${svg('mais', 2.2)}Novo restaurante</button></div></div>
  <div class="cartao" style="overflow:hidden"><table class="stack"><thead><tr><th>Restaurante</th><th class="num">Mensalidade</th><th>Últimos 6 meses</th><th>Situação</th><th>Próximo vencimento</th><th class="num">Em aberto</th><th></th></tr></thead><tbody>
  ${fil.map((t) => `<tr class="clic" data-ir="r-${t.r.id}"><td><div class="nome">${av(t.r)}<div><b>${esc(t.r.nome)}</b><span>${esc([t.r.cidade, t.r.responsavel].filter(Boolean).join(' · '))}</span></div></div></td>
   <td class="num"><b>${brl(valorAtual(t.r))}</b>${naPromo(t.r) ? `<br><span class="tag promo">promoção até ${curtoRef(fimPromo(t.r)).toLowerCase()}/${fimPromo(t.r).slice(2, 4)}</span>` : ''}</td>
   <td>${pontos(t.r)}</td><td><span class="pill ${t.cls}">${esc(t.txt)}</span></td>
   <td>${t.prox ? br(t.prox.vencimento) + (falta(t.prox) ? '<br>' + falta(t.prox) : '') : '<span class="fraco">—</span>'}</td>
   <td class="num">${t.devendo ? `<b style="color:${t.venc.length ? 'var(--vermelho-escuro)' : 'inherit'}">${brl(t.devendo)}</b>` : '<span class="fraco">—</span>'}</td>
   <td>${svg('seta').replace('<svg', '<svg class="seta"')}</td></tr>`).join('') || `<tr><td colspan="7" class="vazio">${D.restaurantes.length ? (filtro === 'cancelado' ? 'Nenhum restaurante cancelado.' : 'Nenhum restaurante com esse filtro.') : 'Nenhum restaurante cadastrado ainda.'}</td></tr>`}
  </tbody></table></div>`;
};

/* Página de um restaurante: dados, resumo dos pagamentos, faturas, histórico e ligação */
T.rest = (r) => {
  const s = resumo(r), fim = fimPromo(r);
  const todasR = comR(r).sort((a, b) => a.referencia < b.referencia ? 1 : -1);
  const FILT = { todas: () => true, pagar: (f) => ['em_aberto', 'vencida', 'em_analise'].includes(f.situacao), pagas: (f) => f.situacao === 'paga', canceladas: (f) => f.situacao === 'cancelada' };
  const fs = todasR.filter(FILT[filtroF] || FILT.todas);
  const cont = (k) => todasR.filter(FILT[k]).length;
  const pa = proximaAuto(r);
  const ev = eventos(todasR, false);
  if (r.cancelado_em) ev.unshift({ em: r.cancelado_em, c: 'vermelho', i: 'cancel', t: 'Restaurante cancelado', s: `${r.cancelado_motivo} · por ${r.cancelado_por}` });
  const meta = [[r.cidade, 'local'], [r.responsavel, 'pessoa'], [r.whatsapp, 'tel'], ['Cliente desde ' + nomeRef(r.inicio), 'cal']].filter(([v]) => v);
  let corpo = '';
  if (aba === 'faturas') {
    corpo = `<div class="cartao" style="overflow:hidden"><div class="secao" style="padding-bottom:6px"><div class="secao__cab" style="margin-bottom:6px"><div class="chips">${[['todas', 'Todas'], ['pagar', 'A pagar'], ['pagas', 'Pagas'], ['canceladas', 'Canceladas']].filter(([k]) => k !== 'canceladas' || cont(k)).map(([k, n]) => `<button class="chip ${filtroF === k ? 'ativo' : ''}" data-filtrof="${k}">${n}<span>${cont(k)}</span></button>`).join('')}</div>
      <div class="dir"><button class="btn pri peq" data-lancar="${r.id}">${svg('mais', 2.2)}Lançar fatura</button></div></div></div>
     <table class="stack"><thead><tr><th>Mês</th><th>Fatura</th><th>Vencimento</th><th class="num">Valor</th><th>Situação</th><th>Pagamento</th><th></th></tr></thead><tbody>
     ${fs.map((f) => `<tr class="clic fat-linha ${f.situacao}" data-fat="${f.id}"><td><div class="mesbloco ${f.situacao}"><b>${curtoRef(f.referencia).toUpperCase()}</b><span>${f.referencia.slice(2, 4)}</span></div></td>
      <td><b>${nomeRef(f.referencia)}</b><br><span class="fraco">FOM-${f.referencia}</span> ${f.origem === 'manual' ? '<span class="tag manual">Lançada à mão</span>' : ''}</td>
      <td>${br(f.vencimento)}${falta(f) ? '<br>' + falta(f) : ''}</td><td class="num valor"><b>${brl(f.valor)}</b></td><td>${selo(f)}</td>
      <td>${f.situacao === 'paga' ? `Pago em ${br(f.data_pagamento)}<br><span class="fraco">confirmado por ${esc(f.confirmado_por)}</span>` : f.situacao === 'em_analise' ? `Enviado ${br(dia(f.enviado_em))}<br><span class="fraco">esperando conferência</span>` : f.situacao === 'cancelada' ? `<span class="fraco">${esc(f.cancelada_motivo || '')}</span>` : f.recusa_motivo ? '<span style="color:var(--vermelho-escuro);font-size:13px">Comprovante recusado</span>' : '<span class="fraco">—</span>'}</td>
      <td>${svg('seta').replace('<svg', '<svg class="seta"')}</td></tr>`).join('') || `<tr><td colspan="7" class="vazio">${todasR.length ? 'Nenhuma fatura com esse filtro.' : `Nenhuma fatura ainda. A primeira (${nomeRef(r.inicio)}) aparece ${D.regras.dias_fatura} dias antes do vencimento, ou lance à mão.`}</td></tr>`}
     </tbody></table>
     ${pa ? `<div class="secao" style="border-top:1px solid var(--borda);padding-top:14px;padding-bottom:16px"><span class="fraco">${svg('relogio').replace('<svg', '<svg style="width:15px;height:15px;vertical-align:-3px;margin-right:6px"')}A próxima fatura automática é a de <b style="color:var(--texto)">${nomeRef(pa.ref)}</b> (${brl(valorDoMes(r, pa.ref))}). Ela aparece sozinha em ${br(pa.em)}. Os meses que já têm fatura lançada à mão são pulados.</span></div>` : ''}
    </div>`;
  } else if (aba === 'historico') {
    corpo = `<div class="cartao secao">${linhaTempo(ev, 'Nada aconteceu com este restaurante ainda.')}</div>`;
  } else {
    corpo = `<div class="grade g2i">
     <div class="cartao secao"><div class="secao__cab"><h2>Dados do restaurante</h2><div class="dir"><button class="btn peq" data-editar="${r.id}">${svg('editar')}Editar</button></div></div>
      <dl class="dl"><dt>Nome</dt><dd>${esc(r.nome)}</dd><dt>Cidade</dt><dd>${esc(r.cidade) || '—'}</dd><dt>Responsável</dt><dd>${esc(r.responsavel) || '—'}</dd><dt>WhatsApp</dt><dd>${esc(r.whatsapp) || '—'}</dd>
      <dt>Mensalidade normal</dt><dd>${brl(r.valor)}</dd><dt>Promoção</dt><dd>${fim ? esc(textoPromo(r.valor, r.promo_valor, r.promo_meses, r.inicio)) : 'Sem promoção'}</dd>
      <dt>Primeira mensalidade</dt><dd>${nomeRef(r.inicio)}</dd><dt>Situação</dt><dd>${r.ativo ? '<span class="pill p-dia">Ativo</span>' : `<span class="pill p-cancelada">Cancelado</span> <span class="fraco">desde ${br(dia(r.cancelado_em))}</span>`}</dd></dl>
      <div class="zona-perigo">${r.ativo ? `<div><b>Cancelar restaurante</b><span>Para de gerar faturas. O que ele já pagou continua guardado.</span></div><button class="btn nao peq" data-cancrest="${r.id}">Cancelar restaurante</button>` : `<div><b>Reativar restaurante</b><span>Volta a gerar as faturas a partir do mês que vocês escolherem.</span></div><button class="btn pri peq" data-reatrest="${r.id}">Reativar</button>`}</div></div>
     <div class="cartao secao"><div class="secao__cab"><h2>Ligação com o sistema do restaurante</h2></div>
      <div class="chave-box"><span class="ico ${r.chave_fim ? 'verde' : 'vermelho'}">${svg('chave')}</span><div style="flex:1"><b>${r.chave_fim ? 'Chave em uso' : 'Sem chave'}</b><br>${r.chave_fim ? `<code>fmt_…${esc(r.chave_fim)}</code>` : '<span class="fraco">Gere uma chave para ligar</span>'}</div><button class="btn peq" data-chave="${r.id}">Gerar chave nova</button></div>
      <p class="suave" style="font-size:14px;margin:14px 0 0">A chave fica nas configurações da hospedagem do restaurante (no Render, em Environment, como <b>CONTROLE_CHAVE</b>, junto com <b>CONTROLE_URL</b>). É com ela que a página Mensalidade do painel do restaurante busca as faturas e manda os comprovantes.</p>
      <div class="aviso am">${svg('alerta')}<span>Gerar uma chave nova faz a antiga parar de funcionar na hora. Só gere se a antiga se perdeu ou vazou.</span></div></div>
    </div>`;
  }
  return `
  <div class="cartao perfil">${av(r, true)}
   <div><div style="display:flex;gap:12px;align-items:center;flex-wrap:wrap"><h1>${esc(r.nome)}</h1><span class="pill ${s.cls}">${esc(s.txt)}</span></div>
    <div class="perfil__meta">${meta.map(([v, i]) => `<span>${svg(i)}${esc(v)}</span>`).join('')}</div></div>
   <div class="perfil__acoes">${numeroZap(r) ? `<a class="btn zap" href="https://wa.me/${numeroZap(r)}" target="_blank" rel="noopener">${svg('zap')}WhatsApp</a>` : ''}<button class="btn" data-editar="${r.id}">${svg('editar')}Editar</button>${r.ativo ? `<button class="btn nao" data-cancrest="${r.id}">Cancelar</button>` : ''}<button class="btn pri" data-lancar="${r.id}">${svg('mais', 2.2)}Lançar fatura</button></div>
  </div>
  ${r.ativo ? '' : `<div class="cancel-faixa">${svg('cancel')}<div style="flex:1"><b>Restaurante cancelado em ${br(dia(r.cancelado_em))}</b> por ${esc(r.cancelado_por)}: ${esc(r.cancelado_motivo)}.<br><span>Não gera mais faturas. ${s.venc.length ? `Ainda ${s.venc.length === 1 ? 'tem 1 fatura vencida' : 'tem ' + s.venc.length + ' faturas vencidas'} (${brl(s.devendo)}) para receber.` : 'O que ele já pagou continua guardado aqui.'}</span></div><button class="btn pri peq" data-reatrest="${r.id}">Reativar</button></div>`}
  ${fim ? `<div class="promo-faixa">${svg('presente')}<span>${naPromo(r) ? '<b>Em promoção:</b> ' : '<b>Promoção encerrada:</b> '}${esc(textoPromo(r.valor, r.promo_valor, r.promo_meses, r.inicio))}.</span></div>` : ''}
  <div class="metricas" style="margin-top:18px">
   <div class="cartao metrica"><div class="metrica__top"><span class="ico roxo">${svg('carteira')}</span>Mensalidade agora</div><div class="metrica__v num">${brl(valorAtual(r))}</div><div class="metrica__s">${!r.ativo ? 'cancelado, não gera mais faturas' : naPromo(r) ? 'na promoção, depois ' + brl(r.valor) : 'vence todo dia ' + diaR(r)}</div></div>
   <div class="cartao metrica"><div class="metrica__top"><span class="ico verde">${svg('ok', 2.2)}</span>Total recebido</div><div class="metrica__v num">${brl(s.recebido)}</div><div class="metrica__s">${s.pagas.length ? plural(s.pagas.length, 'mensalidade paga', 'mensalidades pagas') : 'Nenhuma paga ainda'}</div></div>
   <div class="cartao metrica"><div class="metrica__top"><span class="ico ${s.venc.length ? 'vermelho' : 'laranja'}">${svg('receber')}</span>Em aberto</div><div class="metrica__v num" style="${s.venc.length ? 'color:var(--vermelho-escuro)' : ''}">${brl(s.devendo)}</div><div class="metrica__s">${s.venc.length ? plural(s.venc.length, 'vencida', 'vencidas') + (s.abe.length ? ' e ' + plural(s.abe.length, 'a vencer', 'a vencer') : '') : s.abe.length ? plural(s.abe.length, 'fatura a vencer', 'faturas a vencer') : 'Nada em aberto'}${s.ana.length ? ' · ' + s.ana.length + ' em análise' : ''}</div></div>
   <div class="cartao metrica"><div class="metrica__top"><span class="ico azul">${svg('alvo')}</span>Pontualidade</div><div class="metrica__v num">${s.pontual == null ? '—' : s.pontual + '%'}</div><div class="metrica__s">${s.pontual == null ? 'Sem pagamentos ainda' : 'das mensalidades pagas até o vencimento'}</div></div>
  </div>
  <div class="abas" role="tablist">${[['faturas', 'Faturas', r.faturas.length], ['historico', 'Histórico', ev.length], ['dados', 'Dados e ligação']].map(([k, n, q]) => `<button class="aba ${aba === k ? 'ativo' : ''}" role="tab" aria-selected="${aba === k}" data-aba="${k}">${n}${q != null ? `<span>${q}</span>` : ''}</button>`).join('')}</div>
  ${corpo}`;
};

const imagemComp = (f, cls) => f.comprovante_tipo === 'application/pdf'
  ? `<div class="${cls}" style="cursor:default"><a class="btn" href="/api/faturas/${f.id}/comprovante" target="_blank" rel="noopener">${svg('doc')}Abrir o PDF do comprovante</a></div>`
  : `<div class="${cls}" data-zoom="${f.id}" title="Clique para ampliar"><img src="/api/faturas/${f.id}/comprovante" alt="Comprovante enviado pelo restaurante"></div>`;

T.comprovantes = () => {
  const pend = todas().filter((f) => f.situacao === 'em_analise').sort((a, b) => a.enviado_em < b.enviado_em ? -1 : 1);
  const feitos = [];
  todasMesmo().forEach((f) => {
    if (f.situacao === 'paga' && f.confirmado_em) feitos.push({ f, em: f.confirmado_em, por: f.confirmado_por, txt: 'Confirmado', cls: 'p-paga' });
    f.recusas.forEach((x) => feitos.push({ f, em: x.em, por: x.por, txt: 'Recusado: ' + x.motivo, cls: 'p-vencida' }));
  });
  feitos.sort((a, b) => a.em < b.em ? 1 : -1);
  if (!pend.some((f) => f.id === compSel)) compSel = pend[0]?.id || null;
  const f = pend.find((x) => x.id === compSel);
  let topo;
  if (f) {
    const ult = f.recusas.at(-1), atras = dias(f.vencimento, dia(f.enviado_em));
    topo = `<div class="inbox">
     <div class="cartao inbox__lista" role="listbox" aria-label="Comprovantes esperando">${pend.map((x) => `<button class="inbox__item ${x.id === compSel ? 'ativo' : ''}" data-csel="${x.id}" role="option" aria-selected="${x.id === compSel}">${av(x.r)}<div><b>${esc(x.r.nome)}</b><span>${nomeRef(x.referencia)} · ${br(dia(x.enviado_em))}</span></div><span class="valor">${brl(x.valor)}</span></button>`).join('')}</div>
     <div class="cartao visor">${imagemComp(f, 'visor__img')}
      <div><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><h2>${esc(f.r.nome)}</h2>${selo(f)}</div>
       <span class="suave">${esc([f.r.cidade, f.r.responsavel, f.r.whatsapp].filter(Boolean).join(' · '))}</span>
       <div class="dados"><div><span>Fatura</span><b>${nomeRef(f.referencia)}</b><small>FOM-${f.referencia}${f.origem === 'manual' ? ' · lançada à mão' : ''}</small></div>
        <div><span>Valor da mensalidade</span><b>${brl(f.valor)}</b><small>vence ${br(f.vencimento)}</small></div>
        <div><span>Diz que pagou em</span><b>${br(f.data_pagamento) || '—'}</b><small>${atras > 0 ? plural(atras, 'dia', 'dias') + ' depois do vencimento' : 'dentro do prazo'}</small></div>
        <div><span>Enviado pelo restaurante</span><b>${br(dia(f.enviado_em))}</b><small>às ${hora(f.enviado_em)}</small></div></div>
       ${f.observacao ? `<div class="aviso am">${svg('doc')}<span>Recado do restaurante: ${esc(f.observacao)}</span></div>` : ''}
       ${ult ? `<div class="aviso vm">${svg('alerta')}<span>Esta fatura já teve comprovante recusado: ${esc(ult.motivo)} (${br(dia(ult.em))}).</span></div>` : ''}
       <div class="aviso az">${svg('escudo')}<span>Confira no extrato do banco se o valor caiu na conta antes de confirmar. Só depois disso o restaurante vê a fatura como Paga.</span></div>
       <div class="acoes"><button class="btn ok" data-ok="${f.id}">${svg('ok', 2.4)}Confirmar pagamento</button><button class="btn nao" data-rec="${f.id}">Recusar</button><button class="btn fant" data-fat="${f.id}">Ver a fatura</button></div></div>
     </div></div>`;
  } else topo = `<div class="cartao vazio">${svg('escudo')}<b style="color:var(--texto);display:block;font-size:16px">Nenhum comprovante esperando</b>Quando um restaurante clicar em Já paguei e anexar o comprovante, ele aparece aqui.</div>`;
  return `${topo}
  ${feitos.length ? `<div class="cartao" style="margin-top:18px;overflow:hidden"><div class="secao" style="padding-bottom:4px"><div class="secao__cab" style="margin:0"><h2>Já conferidos</h2></div></div><table class="stack"><thead><tr><th>Quando</th><th>Restaurante</th><th>Fatura</th><th>Resultado</th><th>Quem conferiu</th></tr></thead><tbody>${feitos.slice(0, 10).map((x) => `<tr class="clic" data-fat="${x.f.id}"><td>${quando(x.em)}</td><td><div class="nome">${av(x.f.r)}<b>${esc(x.f.r.nome)}</b></div></td><td>${nomeRef(x.f.referencia)}</td><td><span class="pill ${x.cls}" style="white-space:normal">${esc(x.txt)}</span></td><td>${esc(x.por)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
};

T.lembretes = () => {
  const vencs = todas().filter((f) => f.situacao === 'vencida').sort((a, b) => a.vencimento < b.vencimento ? -1 : 1);
  const hoje = vencs.filter(lembrarHoje), outras = vencs.filter((f) => !lembrarHoje(f));
  const hist = eventos(todas(), true).filter((e) => e.i === 'zap').slice(0, 10);
  const rg = D.regras;
  const linha = (f) => { const ult = f.lembretes.at(-1); return `<div class="acao">${av(f.r)}<div class="acao__info"><b>${esc(f.r.nome)} · ${nomeRef(f.referencia)}</b><span>${brl(f.valor)} · venceu em ${br(f.vencimento)} · ${ult ? 'último lembrete ' + br(dia(ult.em)) + ' por ' + esc(ult.por) + ` (${f.lembretes.length} de ${rg.lembrete_max})` : 'nenhum lembrete ainda'}</span></div>${selo(f)}<button class="btn peq fant" data-fat="${f.id}">Ver</button><button class="btn peq zap" data-lemb="${f.id}">${svg('zap')}Lembrar</button></div>`; };
  return `<div class="grade g2"><div class="grade">
   <div class="cartao secao"><div class="secao__cab"><h2>Lembrar hoje</h2><span class="fraco">pelas regras</span></div>
    ${hoje.length ? hoje.map(linha).join('') : `<div class="vazio">${svg('ok')}Nenhum lembrete para hoje.</div>`}</div>
   ${outras.length ? `<div class="cartao secao"><div class="secao__cab"><h2>Outras vencidas</h2><span class="fraco">já lembradas recentemente ou no limite</span></div>${outras.map(linha).join('')}</div>` : ''}
  </div>
  <div class="grade">
   <div class="cartao secao"><div class="secao__cab"><h2>Como funciona</h2></div>
    <div class="acao" style="padding-top:2px"><span class="ico roxo">${svg('relogio')}</span><div class="acao__info"><b>Quando lembrar</b><span>${plural(rg.lembrete_depois, 'dia', 'dias')} depois do vencimento e depois a cada ${plural(rg.lembrete_cada, 'dia', 'dias')}, no máximo ${plural(rg.lembrete_max, 'vez', 'vezes')} por fatura. Para quando o restaurante envia o comprovante.</span></div></div>
    <div class="acao"><span class="ico verde">${svg('zap')}</span><div class="acao__info"><b>Como lembrar</b><span>Lembrar abre o WhatsApp de vocês com a mensagem pronta para o responsável. O texto e os dias ficam em Regras da cobrança.</span></div></div>
   </div>
   <div class="cartao secao"><div class="secao__cab"><h2>Últimos lembretes</h2></div>${linhaTempo(hist, 'Nenhum lembrete enviado ainda.')}</div>
  </div></div>`;
};

T.ajustes = () => {
  const rg = D.regras;
  const sel = (id, lista, atual, txt) => `<select class="campo" id="${id}">${lista.map((d) => `<option value="${esc(d)}" ${d === atual ? 'selected' : ''}>${esc(txt(d))}</option>`).join('')}</select>`;
  const com = (l, v) => l.includes(v) ? l : [...l, v].sort((a, b) => a - b);
  const tipos = ['Telefone', 'CPF', 'CNPJ', 'E-mail', 'Chave aleatória'];
  const campo = (id, rot, html, inteiro) => `<div${inteiro ? ' class="inteiro"' : ''}><label class="rot" for="${id}">${rot}</label>${html}</div>`;
  return `<div class="cartao">
   <div class="conf"><div><h3>Vencimento e faturas</h3><p>Quando a mensalidade vence e quando o restaurante começa a ver a fatura e o aviso no painel dele.</p></div>
    <div class="campos">${campo('aDia', 'Dia do vencimento', sel('aDia', com([1, 5, 10, 15, 20], rg.dia_vencimento), rg.dia_vencimento, (d) => 'Todo dia ' + d))}
     ${campo('aValor', 'Mensalidade padrão (para novos restaurantes)', `<input class="campo" id="aValor" inputmode="decimal" value="${dinheiro(rg.valor_padrao)}">`)}
     ${campo('aFat', 'Fatura aparece no painel do restaurante', sel('aFat', com([10, 15, 20, 30], rg.dias_fatura), rg.dias_fatura, (d) => d + ' dias antes do vencimento'))}
     ${campo('aAvi', 'Aviso ao entrar no painel', sel('aAvi', com([5, 7, 10, 15], rg.dias_aviso), rg.dias_aviso, (d) => d + ' dias antes, até pagar'))}
     <div class="inteiro"><div class="aviso am">${svg('alerta')}<span>Sem juros e sem multa por enquanto. Quando passa do vencimento, a fatura só fica marcada como Vencida. Mudar o dia do vencimento vale para as faturas novas (o restaurante que tem um dia próprio continua com o dele).</span></div></div></div></div>
   <div class="conf"><div><h3>Pix</h3><p>É o que o restaurante vê ao clicar em Pagar na página Mensalidade.</p></div>
    <div class="campos">${campo('aPixT', 'Tipo da chave', sel('aPixT', tipos.includes(rg.pix_tipo) ? tipos : [...tipos, rg.pix_tipo], rg.pix_tipo, (d) => d))}
     ${campo('aPix', 'Chave Pix', `<input class="campo" id="aPix" value="${esc(rg.pix_chave)}" placeholder="Ex.: (17) 99999-9999">`)}
     ${campo('aConta', 'Nome da conta', `<input class="campo" id="aConta" value="${esc(rg.pix_nome)}">`, true)}
     <div class="inteiro oculto" id="aPixSenhaBox"><label class="rot" for="aPixSenha">Sua senha (para trocar o Pix)</label><input class="campo" type="password" id="aPixSenha" autocomplete="current-password">
      <div class="aviso am" style="margin-top:8px">${svg('escudo')}<span>É para onde os restaurantes mandam o dinheiro. Por segurança, trocar o Pix pede a senha de quem está entrado.</span></div></div></div></div>
   <div class="conf"><div><h3>Lembretes</h3><p>Quando a tela Lembretes marca quem deve ser lembrado no WhatsApp.</p></div>
    <div class="campos">${campo('aDep', 'Primeiro lembrete', sel('aDep', com([1, 2, 3, 5], rg.lembrete_depois), rg.lembrete_depois, (d) => plural(d, 'dia', 'dias') + ' depois do vencimento'))}
     ${campo('aCada', 'Depois, repete a cada', sel('aCada', com([1, 2, 3, 5, 7], rg.lembrete_cada), rg.lembrete_cada, (d) => plural(d, 'dia', 'dias')))}
     ${campo('aMax', 'No máximo', sel('aMax', com([1, 2, 3, 4, 6], rg.lembrete_max), rg.lembrete_max, (d) => plural(d, 'vez', 'vezes') + ' por fatura'))}</div></div>
   <div class="conf"><div><h3>Texto do lembrete</h3><p>A mensagem que vai no WhatsApp do responsável. As palavras entre chaves são trocadas pelos dados da fatura.</p></div>
    <div class="campos"><div class="inteiro"><label class="rot" for="aTexto">Mensagem</label><textarea class="campo" id="aTexto">${esc(rg.texto_lembrete)}</textarea>
     <div class="etiquetas"><span class="fraco">Clique para pôr no texto:</span>${['responsavel', 'restaurante', 'mes', 'valor', 'vencimento'].map((e) => `<code data-tag="{${e}}">{${e}}</code>`).join('')}</div></div>
     <div class="inteiro"><label class="rot">Como chega (exemplo)</label><div class="zapbolha" id="previa"></div></div></div></div>
   <div class="barra-salvar"><button class="btn pri" id="salvarR">Salvar regras</button></div>
  </div>
  <div class="cartao" style="margin-top:18px">
   <div class="conf"><div><h3>Minha senha</h3><p>Entrou como <b>${esc(D.eu)}</b>. A senha nova vale no próximo login, e quem estiver entrado com a antiga em outro aparelho sai.</p></div>
    <div class="campos">${campo('sAtual', 'Senha atual', '<input class="campo" type="password" id="sAtual" autocomplete="current-password">')}
     ${campo('sNova', 'Senha nova', '<input class="campo" type="password" id="sNova" autocomplete="new-password">')}
     <div class="inteiro" style="margin-top:12px"><button class="btn" id="trocarSenha">Trocar minha senha</button></div></div></div>
  </div>`;
};

/* ---------- janelas ---------- */
const J = $('#janela'), FJ = $('#fundoJ');
function abrir(html, larga) { J.className = 'janela' + (larga ? ' larga' : ''); J.innerHTML = html; FJ.classList.add('on'); J.querySelector('input,select,textarea,button:not(.fechar)')?.focus(); }
function fechar() { FJ.classList.remove('on'); J.innerHTML = ''; }
FJ.addEventListener('click', (e) => { if (e.target === FJ || e.target.closest('.fechar,[data-fechar]')) fechar(); });
const cab = (t, s) => `<div class="cab"><div><h2>${t}</h2>${s ? `<div class="suave">${s}</div>` : ''}</div><button class="fechar" aria-label="Fechar">×</button></div>`;

/* Painel lateral com o detalhe da fatura */
const GF = document.createElement('div'); GF.className = 'gaveta-fundo';
const GV = document.createElement('aside'); GV.className = 'gaveta'; GV.setAttribute('aria-label', 'Detalhe');
document.body.append(GF, GV);
GF.addEventListener('click', () => fecharGaveta());
function fecharGaveta() { gavetaId = null; GV.classList.remove('on'); GF.classList.remove('on'); }
document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (FJ.classList.contains('on')) fechar(); else if (gavetaId) fecharGaveta(); else $('#buscaRes')?.classList.add('oculto'); });

function abrirFatura(id) {
  const f = acharF(id); if (!f) return;
  const jaAberta = gavetaId === f.id;
  gavetaId = f.id;
  const st = f.situacao, recusada = !!f.recusa_motivo && (st === 'em_aberto' || st === 'vencida');
  const etapa = (n, txt, sub, cls) => `<div class="etapa ${cls}"><i>${cls === 'feita' ? svg('ok', 3) : cls === 'erro' ? svg('x', 3) : n}</i><b>${txt}</b>${sub ? `<span>${sub}</span>` : ''}</div>`;
  const etapas = st === 'cancelada' ? '' : `<div class="etapas">
    ${etapa(1, f.origem === 'manual' ? 'Lançada' : 'Criada', br(dia(f.criado_em)), 'feita')}
    ${etapa(2, 'Comprovante', f.enviado_em ? br(dia(f.enviado_em)) : f.pago_por_nos ? 'anexado por vocês' : '', f.enviado_em || st === 'paga' ? (recusada ? 'erro' : 'feita') : 'agora')}
    ${etapa(3, 'Conferência', st === 'paga' ? br(dia(f.confirmado_em)) : recusada ? 'recusado' : '', st === 'paga' ? 'feita' : st === 'em_analise' ? 'agora' : recusada ? 'erro' : '')}
    ${etapa(4, 'Paga', st === 'paga' ? br(f.data_pagamento) : '', st === 'paga' ? 'feita' : '')}</div>`;
  const dadosF = [
    ['Restaurante', esc(f.r.nome), esc(f.r.cidade)],
    ['Vencimento', br(f.vencimento), st === 'em_aberto' ? 'faltam ' + plural(dias(D.hoje, f.vencimento), 'dia', 'dias') : st === 'vencida' ? 'há ' + plural(dias(f.vencimento, D.hoje), 'dia', 'dias') : ''],
    [f.origem === 'manual' ? 'Lançada à mão' : 'Criada', br(dia(f.criado_em)), f.origem === 'manual' ? (f.criado_por ? 'por ' + esc(f.criado_por) : '') : 'pela cobrança automática'],
    ['Pagamento', st === 'paga' ? br(f.data_pagamento) : st === 'em_analise' ? 'Em análise' : '—', st === 'paga' ? (f.pago_por_nos ? 'lançado por ' + esc(f.confirmado_por) + ' (o restaurante não enviou)' : 'confirmado por ' + esc(f.confirmado_por)) : st === 'em_analise' ? 'diz que pagou em ' + br(f.data_pagamento) : ''],
  ];
  let botoes = '';
  if (st === 'em_analise') botoes = `<button class="btn ok" data-ok="${f.id}">${svg('ok', 2.4)}Confirmar pagamento</button><button class="btn nao" data-rec="${f.id}">Recusar</button>`;
  else if (st === 'vencida') botoes = `<button class="btn ok" data-pagar="${f.id}">${svg('ok', 2.4)}Marcar como paga</button><button class="btn zap" data-lemb="${f.id}">${svg('zap')}Lembrar</button><button class="btn" data-editfat="${f.id}">${svg('editar')}Editar</button><button class="btn nao" data-cancfat="${f.id}">Cancelar fatura</button>`;
  else if (st === 'em_aberto') botoes = `<button class="btn ok" data-pagar="${f.id}">${svg('ok', 2.4)}Marcar como paga</button><button class="btn" data-editfat="${f.id}">${svg('editar')}Editar</button><button class="btn nao" data-cancfat="${f.id}">Cancelar fatura</button>`;
  else if (st === 'paga') botoes = `<button class="btn nao" data-cancfat="${f.id}">Cancelar fatura paga</button>`;
  else if (st === 'cancelada') botoes = `<button class="btn pri" data-lancar="${f.r.id}" data-ref="${f.referencia}">${svg('mais', 2.2)}Lançar este mês de novo</button>`;
  GV.innerHTML = `<div class="gaveta__cab"><div style="flex:1"><small>FOM-${f.referencia} · ${esc(f.r.nome)}</small><h2>Mensalidade de ${nomeRef(f.referencia)}</h2>
    <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px">${selo(f)}${falta(f)}${f.origem === 'manual' ? '<span class="tag manual">Lançada à mão</span>' : ''}${f.r.promo_valor && f.valor === f.r.promo_valor && fimPromo(f.r) && f.referencia <= fimPromo(f.r) ? '<span class="tag promo">Promoção</span>' : ''}</div></div>
    <button class="fechar" data-fgav aria-label="Fechar">×</button></div>
   <div class="gaveta__corpo">
    <div class="gaveta__valor num" style="${st === 'cancelada' ? 'text-decoration:line-through;color:var(--fraco)' : ''}">${brl(f.valor)}</div>
    ${etapas}
    ${st === 'cancelada' ? `<div class="aviso vm" style="margin:16px 0">${svg('cancel')}<span>Cancelada por ${esc(f.cancelada_por)} em ${quando(f.cancelada_em)}: ${esc(f.cancelada_motivo)}. O restaurante não vê mais esta fatura e a cobrança automática não cria outra deste mês.</span></div>` : ''}
    ${recusada ? `<div class="aviso vm">${svg('alerta')}<span>Último comprovante recusado: ${esc(f.recusa_motivo)}. O restaurante vê esse motivo e pode mandar outro.</span></div>` : ''}
    ${f.observacao && st !== 'cancelada' ? `<div class="aviso am">${svg('doc')}<span>Recado do restaurante: ${esc(f.observacao)}</span></div>` : ''}
    ${f.nota ? `<div class="aviso lj">${svg('mao')}<span>Anotação de vocês: ${esc(f.nota)}</span></div>` : ''}
    <div class="dados">${dadosF.map(([a, b, c]) => `<div><span>${a}</span><b>${b}</b>${c ? `<small>${c}</small>` : ''}</div>`).join('')}</div>
    ${f.comprovante_nome ? `<h3 style="font-size:15px;margin:18px 0 8px">Comprovante</h3>${imagemComp(f, 'mini-comp')}` : ''}
    <h3 style="font-size:15px;margin:20px 0 12px">Histórico</h3>
    ${linhaTempo(eventos([f], false), 'Nada aconteceu ainda.')}
    <p style="margin:18px 0 0"><button class="btn fant peq" data-ir="r-${f.r.id}">Abrir a página de ${esc(f.r.nome)} ${svg('seta')}</button></p>
   </div>
   ${botoes ? `<div class="gaveta__pe">${botoes}</div>` : ''}`;
  GF.classList.add('on'); GV.classList.add('on');
  if (!jaAberta) GV.querySelector('.fechar')?.focus();
}
/** Abre o painel lateral com outro conteúdo (a tela Gastos e sobra usa) */
function gaveta(html, id) {
  const jaAberta = gavetaId === id;
  gavetaId = id; GV.innerHTML = html;
  GF.classList.add('on'); GV.classList.add('on');
  if (!jaAberta) GV.querySelector('.fechar')?.focus();
}

/* Lançar fatura à mão (ou editar uma em aberto). O mês que já tem fatura fica bloqueado: assim não sai duas do mesmo mês. */
function formFatura(rid, fid, refQuer) {
  const f = fid ? acharF(fid) : null;
  const r = f ? f.r : acharR(rid) || D.restaurantes[0];
  if (!r) { toast('Cadastre um restaurante primeiro.'); return; }
  if (f) {
    abrir(`${cab('Editar fatura', esc(r.nome) + ' · ' + nomeRef(f.referencia))}
    <div class="campos"><div><label class="rot" for="ffVal">Valor</label><input class="campo" id="ffVal" inputmode="decimal" value="${dinheiro(f.valor)}"></div>
     <div><label class="rot" for="ffVenc">Vencimento</label><input class="campo" type="date" id="ffVenc" value="${f.vencimento}"></div>
     <div class="inteiro"><label class="rot" for="ffNota">Anotação (só vocês veem)</label><input class="campo" id="ffNota" maxlength="300" value="${esc(f.nota || '')}" placeholder="Ex.: combinado desconto de inauguração"></div></div>
    <div class="aviso az">${svg('escudo')}<span>O restaurante já vê o valor e o vencimento novos na página Mensalidade. Depois de editada, a fatura fica como lançada à mão e não muda mais sozinha se vocês mexerem na mensalidade do restaurante.</span></div>
    <div class="erro" id="ffErro"></div>
    <div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn pri" id="salvarFat" data-fid="${f.id}">Salvar</button></div>`);
    return;
  }
  abrir(`${cab('Lançar fatura', 'Criar a mensalidade de um mês à mão, sem esperar a cobrança automática')}
  <div class="campos"><div class="inteiro"><label class="rot" for="ffRest">Restaurante</label><select class="campo" id="ffRest">${D.restaurantes.map((x) => `<option value="${x.id}" ${x.id === r.id ? 'selected' : ''} data-info="${x.ativo ? esc(x.cidade) : 'cancelado'}">${esc(x.nome)}</option>`).join('')}</select></div>
   <div><label class="rot" for="ffRef">Mês da fatura</label><select class="campo" id="ffRef"></select></div>
   <div><label class="rot" for="ffVal">Valor</label><input class="campo" id="ffVal" inputmode="decimal"></div>
   <div><label class="rot" for="ffVenc">Vencimento</label><input class="campo" type="date" id="ffVenc"></div>
   <div><label class="rot" for="ffNota">Anotação (só vocês veem)</label><input class="campo" id="ffNota" maxlength="300" placeholder="Opcional"></div></div>
  <div id="ffInfo"></div>
  <div class="erro" id="ffErro"></div>
  <div class="pe"><button class="btn" data-fechar>Cancelar</button><button class="btn pri" id="salvarFat">${svg('mais', 2.2)}Lançar fatura</button></div>`);
  mesesDoForm(refQuer);
}
function mesesDoForm(refQuer) {
  const r = acharR($('#ffRest').value), atual = D.hoje.slice(0, 7);
  let ini = antRef(antRef(antRef(antRef(antRef(antRef(atual)))))); if (r.inicio < ini) ini = r.inicio;
  const fim = (() => { let m = atual; for (let i = 0; i < 12; i++) m = proxRef(m); return m; })();
  const ops = []; for (let m = ini; m <= fim; m = proxRef(m)) ops.push(m);
  const tem = (ref) => r.faturas.find((x) => x.referencia === ref && x.situacao !== 'cancelada');
  const livre = ops.filter((m) => !tem(m));
  const escolha = refQuer && !tem(refQuer) ? refQuer : livre.find((m) => m >= atual) || livre[0];
  $('#ffRef').innerHTML = ops.map((m) => { const x = tem(m); return `<option value="${m}" ${x ? 'disabled' : ''} ${m === escolha ? 'selected' : ''} data-info="${x ? 'já tem fatura · ' + SIT[x.situacao].txt : m === atual ? 'mês atual' : ''}">${nomeRef(m)}</option>`; }).join('');
  mesDoForm();
}
function mesDoForm() {
  const r = acharR($('#ffRest').value), ref = $('#ffRef').value;
  if (!ref) { $('#ffInfo').innerHTML = '<div class="aviso am">Todos os meses deste período já têm fatura.</div>'; return; }
  $('#ffVal').value = dinheiro(valorDoMes(r, ref));
  $('#ffVenc').value = vencDe(ref, r);
  const canc = r.faturas.find((x) => x.referencia === ref && x.situacao === 'cancelada');
  $('#ffInfo').innerHTML = `<div class="aviso az">${svg('escudo')}<span>A cobrança automática fica sabendo: ela <b>não cria outra fatura de ${nomeRef(ref)}</b> para ${esc(r.nome)}. O restaurante já vê esta fatura na página Mensalidade assim que vocês lançarem.${canc ? ' A fatura cancelada deste mês volta, com os dados novos.' : ''}</span></div>`;
}

function mostrarChave(r, chave, nova) {
  abrir(`${cab(nova ? 'Restaurante cadastrado' : 'Chave nova gerada', esc(r.nome))}
  <p style="margin:8px 0">Esta é a chave do sistema deste restaurante. <b>Ela só aparece agora</b>: copie e guarde.</p>
  <div class="chave" id="chaveTxt">${esc(chave)}</div>
  <div class="pe" style="justify-content:flex-start;margin-top:10px"><button class="btn pri" id="copiarChave">Copiar a chave</button></div>
  <p style="margin:16px 0 4px"><b>Onde colar</b> (na hospedagem do restaurante, no Render, em Environment):</p>
  <ol class="passos"><li>Crie <code>CONTROLE_URL</code> com o valor <code>${esc(location.origin)}</code></li><li>Crie <code>CONTROLE_CHAVE</code> com a chave acima</li><li>Salve. O Render reinicia o sistema do restaurante e a página Mensalidade passa a mostrar as faturas dele.</li></ol>
  ${nova ? '' : `<div class="aviso vm">${svg('alerta')}<span>A chave antiga já parou de funcionar. Troque no Render do restaurante.</span></div>`}
  <div class="pe"><button class="btn" data-fechar>Já copiei</button></div>`);
}
function zoom(id) { const f = acharF(id); abrir(`${cab('Comprovante', esc(f.r.nome) + ' · ' + nomeRef(f.referencia))}<div class="zoom" style="max-width:620px;margin:10px auto 0">${f.comprovante_tipo === 'application/pdf' ? `<a class="btn" href="/api/faturas/${f.id}/comprovante" target="_blank" rel="noopener">Abrir o PDF</a>` : `<img src="/api/faturas/${f.id}/comprovante" alt="Comprovante">`}</div>`, true); }
const MOTIVOS = ['A imagem está ilegível ou cortada', 'O valor é diferente da mensalidade', 'O comprovante é de outro mês', 'O pagamento não caiu na nossa conta'];
const MOTIVOS_CANC = ['Lançada por engano', 'O restaurante parou de usar o Fomito', 'Mês dado de cortesia', 'O valor foi combinado de outro jeito'];
const escolhas = (lista, txtOutro) => `<div class="motivos">${lista.map((m, i) => `<label><input type="radio" name="mot" value="${esc(m)}" ${i === 0 ? 'checked' : ''}>${m}</label>`).join('')}<label><input type="radio" name="mot" value="outro">Outro motivo</label></div>
  <textarea class="campo" id="motOutro" style="min-height:70px;margin-top:8px;display:none" placeholder="${txtOutro}"></textarea>`;
function motivoEscolhido() { const m = J.querySelector('[name=mot]:checked').value; return m === 'outro' ? $('#motOutro').value.trim() : m; }
function recusar(id) {
  const f = acharF(id);
  abrir(`${cab('Recusar comprovante', esc(f.r.nome) + ' · ' + nomeRef(f.referencia))}
  <p class="suave" style="margin:6px 0 0">A fatura volta para ${f.vencimento < D.hoje ? 'Vencida' : 'Em aberto'} e o restaurante vê o motivo no painel, para mandar outro comprovante.</p>
  ${escolhas(MOTIVOS, 'Escreva o motivo para o restaurante')}
  <div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn nao" id="confRec" data-id="${f.id}">Recusar comprovante</button></div>`);
}
/* Marcar como paga por vocês (17/12): o restaurante pagou e esqueceu de mandar o comprovante */
function marcarPaga(id) {
  const f = acharF(id);
  abrir(`${cab('Marcar como paga', esc(f.r.nome) + ' · ' + nomeRef(f.referencia) + ' · ' + brl(f.valor))}
  <div class="aviso am" style="margin-top:8px">${svg('alerta')}<span>Use quando o restaurante pagou e não mandou o comprovante. Confira antes no extrato do banco que o Pix caiu.</span></div>
  <div class="campos" style="margin-top:14px">
   <div class="inteiro"><label class="rot" for="mpArq">Comprovante (obrigatório)</label><input class="campo" type="file" id="mpArq" accept="image/jpeg,image/png,image/webp,application/pdf">
    <small class="fraco">Foto (JPG, PNG) ou PDF, até 8 MB.</small></div>
   <div><label class="rot" for="mpData">Data em que o pagamento caiu</label><input class="campo" type="date" id="mpData" value="${D.hoje}" max="${D.hoje}"></div>
   <div><label class="rot" for="mpNota">Anotação (só vocês veem)</label><input class="campo" id="mpNota" maxlength="300" placeholder="Ex.: Pix caiu e ele esqueceu de mandar"></div></div>
  <div class="erro" id="mpErro"></div>
  <div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn ok" id="confPagar" data-id="${f.id}">${svg('ok', 2.4)}Marcar como paga</button></div>`);
}
const lerArquivo = (arq) => new Promise((ok, falha) => { const l = new FileReader(); l.onload = () => ok(l.result); l.onerror = () => falha(new Error('Não deu para ler o arquivo.')); l.readAsDataURL(arq); });
const MOTIVOS_CANC_PAGA = ['Pagamento de teste', 'Marcada como paga por engano', 'O dinheiro foi devolvido ao restaurante'];
function cancelarFat(id) {
  const f = acharF(id), paga = f.situacao === 'paga';
  abrir(`${cab(paga ? 'Cancelar fatura paga' : 'Cancelar fatura', esc(f.r.nome) + ' · ' + nomeRef(f.referencia) + ' · ' + brl(f.valor))}
  ${paga ? `<div class="aviso vm" style="margin-top:8px">${svg('alerta')}<span>Esta fatura está <b>paga</b>. Cancelando, os ${brl(f.valor)} saem do total recebido, a fatura some da página do restaurante e a cobrança automática não cria outra deste mês. Use para pagamento de teste ou lançado por engano.</span></div>`
    : `<p class="suave" style="margin:6px 0 0">A fatura some da página Mensalidade do restaurante e a cobrança automática não cria outra deste mês. Se precisar, dá para lançar o mês de novo à mão.</p>`}
  ${escolhas(paga ? MOTIVOS_CANC_PAGA : MOTIVOS_CANC, 'Escreva o motivo (só vocês veem)')}
  ${paga ? `<label class="rot" for="cfSenha" style="margin-top:12px">Sua senha (a de entrar no controle)</label><input class="campo" type="password" id="cfSenha" autocomplete="current-password">` : ''}
  <div class="erro" id="cfErro"></div>
  <div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn nao" id="confCanc" data-id="${f.id}">Cancelar fatura</button></div>`);
}
const MOTIVOS_REST = ['Parou de usar o Fomito', 'Fechou o restaurante', 'Trocou de sistema', 'Não pagou as mensalidades'];
function cancelarRest(id) {
  const r = acharR(id), s = resumo(r);
  const aVencer = s.abe, vencidas = s.venc;
  abrir(`${cab('Cancelar restaurante', esc(r.nome))}
  <p class="suave" style="margin:6px 0 0">Ele sai dos ativos, vai para Cancelados e <b>não gera mais faturas</b>. Nada é apagado: dá para reativar depois.</p>
  <div class="dados" style="margin:14px 0 4px">
   <div><span>Continua guardado</span><b>${brl(s.recebido)}</b><small>${plural(s.pagas.length, 'mensalidade paga', 'mensalidades pagas')}${s.ana.length ? ' · ' + s.ana.length + ' em análise' : ''}</small></div>
   <div><span>Cancelada junto</span><b>${aVencer.length ? brl(aVencer.reduce((t, f) => t + f.valor, 0)) : '—'}</b><small>${aVencer.length ? plural(aVencer.length, 'fatura que ainda não venceu', 'faturas que ainda não venceram') : 'nenhuma fatura a vencer'}</small></div>
  </div>
  ${vencidas.length ? `<div class="motivos" style="margin-top:10px"><label><input type="checkbox" id="crVenc">Cancelar também ${vencidas.length === 1 ? 'a fatura vencida' : 'as ' + vencidas.length + ' faturas vencidas'} (${brl(vencidas.reduce((t, f) => t + f.valor, 0))}). Se não marcar, ${vencidas.length === 1 ? 'ela continua' : 'elas continuam'} para receber.</label></div>` : ''}
  <label class="rot" style="margin-top:14px">Motivo</label>
  ${escolhas(MOTIVOS_REST, 'Escreva o motivo (só vocês veem)')}
  <div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn nao" id="confCancRest" data-id="${r.id}">Cancelar restaurante</button></div>`);
}
function reativarRest(id) {
  const r = acharR(id);
  let m = D.hoje.slice(0, 7); if (vencDe(m, r) < D.hoje) m = proxRef(m);
  const ops = []; for (let i = 0; i < 12; i++) { ops.push(m); m = proxRef(m); }
  abrir(`${cab('Reativar restaurante', esc(r.nome))}
  <p class="suave" style="margin:6px 0 0">Volta para os ativos e as faturas voltam a ser criadas sozinhas. Os meses em que ficou cancelado não viram fatura.</p>
  <label class="rot" for="raDesde">Primeira fatura depois de reativar</label>
  <select class="campo" id="raDesde">${ops.map((o) => `<option value="${o}" data-info="vence ${br(vencDe(o, r))} · ${brl(valorDoMes(r, o))}">${nomeRef(o)}</option>`).join('')}</select>
  <div class="erro" id="raErro"></div>
  <div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn pri" id="confReat" data-id="${r.id}">Reativar</button></div>`);
}
function lembrar(id) {
  const f = acharF(id), link = linkZap(f.r, f);
  abrir(`${cab('Lembrar ' + esc(f.r.nome), f.r.whatsapp ? 'WhatsApp ' + esc(f.r.whatsapp) : 'Sem WhatsApp cadastrado')}
  <label class="rot">Mensagem</label><div class="zapbolha">${esc(mensagem(f.r, f))}</div>
  ${link ? '<p class="fraco">Vai abrir o WhatsApp de vocês com a mensagem pronta. É só apertar enviar lá.</p>' : `<div class="aviso vm">${svg('alerta')}<span>Cadastre o WhatsApp do responsável em Editar para poder lembrar.</span></div>`}
  <div class="pe"><button class="btn" data-fechar>Cancelar</button>${link ? `<button class="btn zap" id="envLemb" data-id="${f.id}">${svg('zap')}Abrir no WhatsApp</button>` : ''}</div>`);
}
function formRest(id) {
  const r = acharR(id) || { nome: '', cidade: '', responsavel: '', whatsapp: '', valor: D.regras.valor_padrao, inicio: proxRef(D.hoje.slice(0, 7)), ativo: true };
  let m = r.inicio < D.hoje.slice(0, 7) ? r.inicio : antRef(antRef(antRef(D.hoje.slice(0, 7))));
  const ops = []; for (let i = 0; i < 10; i++) { ops.push(m); m = proxRef(m); }
  if (!ops.includes(r.inicio)) ops.unshift(r.inicio);
  abrir(`${cab(id ? 'Editar restaurante' : 'Novo restaurante', id ? esc(r.nome) : 'Depois de salvar aparece a chave para ligar o sistema do restaurante')}
  <div class="campos"><div><label class="rot" for="fNome">Nome do restaurante</label><input class="campo" id="fNome" value="${esc(r.nome)}"></div>
  <div><label class="rot" for="fCid">Cidade</label><input class="campo" id="fCid" value="${esc(r.cidade)}" placeholder="Ex.: Bebedouro/SP"></div>
  <div><label class="rot" for="fResp">Responsável</label><input class="campo" id="fResp" value="${esc(r.responsavel)}"></div>
  <div><label class="rot" for="fZap">WhatsApp do responsável</label><input class="campo" id="fZap" value="${esc(r.whatsapp)}" inputmode="tel" placeholder="(17) 99999-9999"></div>
  <div><label class="rot" for="fVal">Mensalidade (valor normal)</label><input class="campo" id="fVal" inputmode="decimal" value="${dinheiro(r.valor)}"></div>
  <div><label class="rot" for="fIni">Primeira mensalidade</label><select class="campo" id="fIni">${ops.map((o) => `<option value="${o}" ${o === r.inicio ? 'selected' : ''}>${nomeRef(o)}</option>`).join('')}</select></div>
  <div><label class="rot" for="fDia">Dia do vencimento</label><select class="campo" id="fDia"><option value="" ${r.dia_vencimento ? '' : 'selected'} data-info="o das regras da cobrança">Padrão: todo dia ${D.regras.dia_vencimento}</option>${Array.from({ length: 28 }, (_, i) => i + 1).map((d) => `<option value="${d}" ${d === r.dia_vencimento ? 'selected' : ''}>Todo dia ${d}</option>`).join('')}</select></div>
  <div class="inteiro oculto" id="fDiaTxt"></div>
  <div><label class="rot" for="fPromoVal">Promoção: valor nos primeiros meses</label><input class="campo" id="fPromoVal" inputmode="decimal" placeholder="Sem promoção" value="${r.promo_valor > 0 ? dinheiro(r.promo_valor) : ''}"></div>
  <div><label class="rot" for="fPromoMes">Por quantos meses</label><select class="campo" id="fPromoMes">${[1, 2, 3, 4, 5, 6, 9, 12].map((n) => `<option value="${n}" ${n === (r.promo_meses || 3) ? 'selected' : ''}>${n === 1 ? 'Só o primeiro mês' : 'Os ' + n + ' primeiros meses'}</option>`).join('')}</select></div></div>
  <div class="aviso lj" id="fPromoTxt" style="display:none"></div>
  ${id ? `<p class="fraco" style="margin:12px 0 0">Mudar o valor ou a promoção muda as faturas automáticas em aberto e as próximas. As pagas, as em análise e as lançadas à mão ficam como estão. Mudar o dia do vencimento vale só para as faturas novas.</p>` : ''}
  <div class="erro" id="fErro"></div>
  <div class="pe"><button class="btn" data-fechar>Cancelar</button><button class="btn pri" id="salvarRest" data-id="${id || ''}">Salvar</button></div>`);
  previaPromo();
}
/* Mostra, enquanto digita, como a promoção vai ficar */
function previaPromo() {
  const caixa = $('#fPromoTxt'); if (!caixa) return;
  const t = textoPromo(num($('#fVal').value), num($('#fPromoVal').value), +$('#fPromoMes').value, $('#fIni').value);
  caixa.style.display = t ? '' : 'none';
  caixa.innerHTML = t ? svg('presente') + '<span>' + esc('Vai ficar assim: ' + t + '.') + '</span>' : '';
}

/* ---------- ações ---------- */
function toast(t, ms = 3000) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), ms); }
async function fazer(botao, fn) {
  if (botao) botao.disabled = true;
  try { await fn(); } catch (e) { toast(e.message); } finally { if (botao && botao.isConnected) botao.disabled = false; }
}
function ir(r) { if (location.hash.slice(1) === r) { aplicarRota(); return; } location.hash = r; }

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-ir],[data-filtro],[data-filtrof],[data-aba],[data-fat],[data-fgav],[data-conf],[data-csel],[data-ok],[data-rec],[data-zoom],[data-lemb],[data-editar],[data-chave],[data-tag],[data-lancar],[data-editfat],[data-cancfat],[data-pagar],#confPagar,[data-cancrest],[data-reatrest],#confCancRest,#confReat,#novo,#confRec,#confCanc,#envLemb,#salvarRest,#salvarFat,#salvarR,#copiarChave,#trocarSenha,#sair');
  if (!$('#buscaG')?.contains(e.target) && !e.target.closest('#buscaRes')) $('#buscaRes')?.classList.add('oculto');
  if (!b || !D) return;
  const d = b.dataset;
  if (d.ir) { fechar(); fecharGaveta(); ir(d.ir); return; }
  if (d.filtro) { filtro = d.filtro; render(); return; }
  if (d.filtrof) { filtroF = d.filtrof; render(); return; }
  if (d.aba) { aba = d.aba; render(); return; }
  if (d.fgav != null) return fecharGaveta();
  if (d.fat) return abrirFatura(d.fat);
  if (d.conf) { compSel = +d.conf; ir('comprovantes'); return; }
  if (d.csel) { compSel = +d.csel; render(); return; }
  if (d.rec) return recusar(d.rec);
  if (d.zoom) return zoom(d.zoom);
  if (d.lemb) return lembrar(d.lemb);
  if (d.editar) return formRest(d.editar);
  if (d.lancar != null) return formFatura(+d.lancar || (rota.startsWith('r-') ? +rota.slice(2) : 0), 0, d.ref);
  if (d.editfat) return formFatura(0, d.editfat);
  if (d.cancfat) return cancelarFat(d.cancfat);
  if (d.pagar) return marcarPaga(d.pagar);
  if (d.cancrest) return cancelarRest(d.cancrest);
  if (d.reatrest) return reativarRest(d.reatrest);
  if (d.tag) { const t = $('#aTexto'), p = t.selectionStart ?? t.value.length; t.value = t.value.slice(0, p) + d.tag + t.value.slice(p); t.focus(); previa(); return; }
  if (b.id === 'novo') return formRest(0);
  if (b.id === 'sair') return fazer(b, async () => { await api('/sair', {}); D = null; fecharGaveta(); telaEntrar(); });
  if (d.ok) return fazer(b, async () => { const f = acharF(d.ok); await api(`/faturas/${d.ok}/confirmar`, {}); fechar(); await carregar(); toast(`Pagamento confirmado. ${f.r.nome} já vê ${nomeRef(f.referencia)} como Paga.`); });
  if (d.chave) {
    if (!b.dataset.certeza) { b.dataset.certeza = '1'; b.textContent = 'Clique de novo para confirmar'; b.classList.add('nao'); return; }
    return fazer(b, async () => { const r = acharR(d.chave); const j = await api(`/restaurantes/${d.chave}/chave`, {}); await carregar(); mostrarChave(r, j.chave, false); });
  }
  if (b.id === 'copiarChave') { navigator.clipboard?.writeText($('#chaveTxt').textContent).then(() => toast('Chave copiada.'), () => toast('Não deu para copiar. Selecione e copie à mão.')); return; }
  if (b.id === 'confRec') {
    const mot = motivoEscolhido(); if (!mot) { $('#motOutro').focus(); return; }
    return fazer(b, async () => { await api(`/faturas/${d.id}/recusar`, { motivo: mot }); fechar(); await carregar(); toast('Comprovante recusado. O restaurante vê o motivo e pode enviar outro.'); });
  }
  if (b.id === 'confPagar') {
    const arq = $('#mpArq').files[0], erro = $('#mpErro'), f = acharF(d.id);
    erro.textContent = '';
    if (!arq) { erro.textContent = 'Anexe o comprovante do pagamento.'; $('#mpArq').focus(); return; }
    if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(arq.type)) { erro.textContent = 'O comprovante precisa ser uma foto (JPG, PNG) ou um PDF.'; return; }
    if (arq.size > 8 * 1024 * 1024) { erro.textContent = 'O comprovante passa de 8 MB.'; return; }
    if (!$('#mpData').value) { erro.textContent = 'Informe a data em que o pagamento caiu.'; return; }
    return fazer(b, async () => {
      try {
        const dados = await lerArquivo(arq);
        await api(`/faturas/${d.id}/pagar`, { nome: arq.name, tipo: arq.type, arquivo_base64: dados, data_pagamento: $('#mpData').value, observacao: $('#mpNota').value.trim() });
        fechar(); await carregar(); toast(`Marcada como paga. ${f.r.nome} já vê ${nomeRef(f.referencia)} como Paga.`);
      } catch (err) { erro.textContent = err.message; }
    });
  }
  if (b.id === 'confCanc') {
    const mot = motivoEscolhido(); if (!mot) { $('#motOutro').focus(); return; }
    const senha = $('#cfSenha')?.value;
    if ($('#cfSenha') && !senha) { $('#cfErro').textContent = 'Digite a sua senha para cancelar uma fatura paga.'; $('#cfSenha').focus(); return; }
    return fazer(b, async () => {
      try { await api(`/faturas/${d.id}/cancelar`, { motivo: mot, senha }); }
      catch (err) { $('#cfErro').textContent = err.message; return; }
      fechar(); await carregar(); toast(senha ? 'Fatura paga cancelada. Saiu do total recebido e da página do restaurante.' : 'Fatura cancelada. Ela sumiu da página do restaurante.');
    });
  }
  if (b.id === 'confCancRest') {
    const mot = motivoEscolhido(); if (!mot) { $('#motOutro').focus(); return; }
    return fazer(b, async () => { const j = await api(`/restaurantes/${d.id}/cancelar`, { motivo: mot, cancelar_vencidas: !!$('#crVenc')?.checked }); fechar(); await carregar(); toast('Restaurante cancelado. Não gera mais faturas' + (j.faturas_canceladas ? ` (${plural(j.faturas_canceladas, 'fatura cancelada', 'faturas canceladas')} junto).` : '.')); });
  }
  if (b.id === 'confReat') {
    return fazer(b, async () => { try { await api(`/restaurantes/${d.id}/reativar`, { desde: $('#raDesde').value }); fechar(); await carregar(); toast('Restaurante reativado.'); } catch (err) { $('#raErro').textContent = err.message; } });
  }
  if (b.id === 'envLemb') {
    const f = acharF(d.id), janela = window.open(linkZap(f.r, f), '_blank', 'noopener');
    return fazer(b, async () => { await api(`/faturas/${d.id}/lembrete`, {}); fechar(); await carregar(); toast(janela === null ? 'Lembrete anotado.' : 'WhatsApp aberto e lembrete anotado.'); });
  }
  if (b.id === 'salvarFat') {
    const corpo = { valor: num($('#ffVal').value), vencimento: $('#ffVenc').value, nota: $('#ffNota').value.trim() };
    return fazer(b, async () => {
      try {
        if (d.fid) { await api(`/faturas/${d.fid}`, corpo, 'PUT'); fechar(); await carregar(); toast('Fatura salva.'); }
        else {
          const rid = +$('#ffRest').value, ref = $('#ffRef').value;
          if (!ref) throw new Error('Escolha o mês da fatura.');
          const j = await api(`/restaurantes/${rid}/faturas`, { ...corpo, referencia: ref });
          fechar(); await carregar(); abrirFatura(j.id); toast(`Fatura de ${nomeRef(ref)} lançada.`);
        }
      } catch (err) {
        $('#ffErro').innerHTML = esc(err.message) + (err.dados?.fatura_id ? ` <button class="btn peq" data-fat="${err.dados.fatura_id}" data-fechar>Abrir a fatura</button>` : '');
      }
    });
  }
  if (b.id === 'salvarRest') {
    const corpo = { nome: $('#fNome').value, cidade: $('#fCid').value, responsavel: $('#fResp').value, whatsapp: $('#fZap').value, valor: num($('#fVal').value), inicio: $('#fIni').value, dia_vencimento: $('#fDia').value ? +$('#fDia').value : null, promo_valor: $('#fPromoVal').value.trim() ? num($('#fPromoVal').value) : null, promo_meses: +$('#fPromoMes').value };
    return fazer(b, async () => {
      try {
        if (d.id) { await api(`/restaurantes/${d.id}`, corpo, 'PUT'); fechar(); await carregar(); toast('Dados salvos.'); }
        else { const j = await api('/restaurantes', corpo); await carregar(); ir('r-' + j.id); mostrarChave(acharR(j.id), j.chave, true); }
      } catch (err) { $('#fErro').textContent = err.message; }
    });
  }
  if (b.id === 'salvarR') {
    const corpo = { dia_vencimento: +$('#aDia').value, valor_padrao: num($('#aValor').value), dias_fatura: +$('#aFat').value, dias_aviso: +$('#aAvi').value, lembrete_depois: +$('#aDep').value, lembrete_cada: +$('#aCada').value, lembrete_max: +$('#aMax').value, pix_tipo: $('#aPixT').value, pix_chave: $('#aPix').value.trim(), pix_nome: $('#aConta').value.trim(), texto_lembrete: $('#aTexto').value, senha: $('#aPixSenha').value };
    return fazer(b, async () => {
      try { await api('/regras', corpo, 'PUT'); }
      catch (err) { if (err.dados?.pede_senha) { $('#aPixSenhaBox').classList.remove('oculto'); $('#aPixSenha').focus(); } throw err; }
      await carregar(); toast('Regras salvas.');
    });
  }
  if (b.id === 'trocarSenha') return fazer(b, async () => { await api('/minha-senha', { atual: $('#sAtual').value, nova: $('#sNova').value }); $('#sAtual').value = $('#sNova').value = ''; toast('Senha trocada.'); });
});
J.addEventListener('change', (e) => {
  if (e.target.name === 'mot') { const o = $('#motOutro'); o.style.display = e.target.value === 'outro' ? 'block' : 'none'; if (e.target.value === 'outro') o.focus(); }
  if (e.target.id === 'ffRest') mesesDoForm();
  if (e.target.id === 'mpArq') $('#mpErro').textContent = '';
  if (e.target.id === 'ffRef') mesDoForm();
  if (['fPromoMes', 'fIni'].includes(e.target.id)) previaPromo();
  if (e.target.id === 'fDia') previaDia();
});
document.addEventListener('change', (e) => { if (e.target.id === 'aPixT') mostrarSenhaPix(); });
document.addEventListener('input', (e) => {
  if (e.target.id === 'busca') { busca = e.target.value; const p = e.target.selectionStart; render(); const n = $('#busca'); n.focus(); n.setSelectionRange(p, p); }
  if (e.target.id === 'buscaG') buscaGeral(e.target.value);
  if (e.target.id === 'aTexto') previa();
  if (e.target.id === 'cfSenha') $('#cfErro').textContent = '';
  if (['aPix', 'aConta'].includes(e.target.id)) mostrarSenhaPix();
  if (['fVal', 'fPromoVal'].includes(e.target.id)) previaPromo();
});
/* Mudou o dia do vencimento no Editar: mostra quais faturas ficam com a data antiga e quando a primeira com o dia novo aparece */
function previaDia() {
  const box = $('#fDiaTxt'), id = +$('#salvarRest')?.dataset.id; if (!box) return;
  const r = acharR(id); if (!r) { box.classList.add('oculto'); return; }
  const novo = { ...r, dia_vencimento: $('#fDia').value ? +$('#fDia').value : null };
  if (diaR(novo) === diaR(r)) { box.classList.add('oculto'); return; }
  const p = proximaAuto(novo);
  const ficam = r.faturas.filter((f) => f.situacao !== 'cancelada' && f.situacao !== 'paga' && f.origem === 'automatica');
  box.innerHTML = `<div class="aviso az">${svg('cal')}<span>${ficam.length ? `As faturas que já apareceram continuam com a data delas (${ficam.map((f) => nomeRef(f.referencia) + ' vence ' + br(f.vencimento)).join('; ')}). ` : ''}${p ? `A próxima, de <b>${nomeRef(p.ref)}</b>, já vem para <b>${br(vencDe(p.ref, novo))}</b> e aparece no painel do restaurante em ${br(p.em)} (${D.regras.dias_fatura} dias antes).` : ''}</span></div>`;
  box.classList.remove('oculto');
}
/* Trocar o Pix pede a senha: o campo aparece assim que muda algo do Pix */
function mostrarSenhaPix() {
  const rg = D.regras, box = $('#aPixSenhaBox'); if (!box) return;
  const mudou = $('#aPixT').value !== rg.pix_tipo || $('#aPix').value.trim() !== rg.pix_chave || $('#aConta').value.trim() !== rg.pix_nome;
  box.classList.toggle('oculto', !mudou);
}
function previa() {
  const p = $('#previa'), t = $('#aTexto'); if (!p) return;
  const r = D.restaurantes[0] || { nome: 'Restaurante Exemplo', responsavel: 'Carla', valor: D.regras.valor_padrao };
  p.textContent = mensagem(r, { referencia: D.hoje.slice(0, 7), valor: r.valor, vencimento: vencDe(D.hoje.slice(0, 7)) }, t.value);
}
/* Busca no topo: acha o restaurante e leva para a página dele */
function buscaGeral(v) {
  const caixa = $('#buscaRes'), b = v.trim().toLowerCase();
  if (!b) { caixa.classList.add('oculto'); return; }
  const achou = D.restaurantes.filter((r) => (r.nome + ' ' + r.cidade + ' ' + r.responsavel).toLowerCase().includes(b)).slice(0, 6);
  caixa.innerHTML = achou.length ? achou.map((r) => { const s = resumo(r); return `<button data-ir="r-${r.id}">${av(r)}<div style="flex:1"><b style="display:block;font-size:14px">${esc(r.nome)}</b><span class="fraco">${esc(r.cidade)}</span></div><span class="pill ${s.cls}">${esc(s.txt)}</span></button>`; }).join('')
    : '<p class="fraco" style="margin:8px">Nenhum restaurante com esse nome.</p>';
  caixa.classList.remove('oculto');
}
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'buscaG') { const p = $('#buscaRes button'); if (p) p.click(); }
});

/* ---------- montagem ---------- */
const MENU = [
  ['geral', 'Visão geral', 'Como estão as mensalidades dos restaurantes', 'geral'],
  ['restaurantes', 'Restaurantes', 'Os dados e os pagamentos de cada restaurante', 'rest'],
  ['comprovantes', 'Conferir comprovantes', 'Quem clicou em Já paguei e mandou o comprovante', 'comp'],
  ['lembretes', 'Lembretes', 'Avisar no WhatsApp quem deixou a mensalidade vencer', 'sino'],
  ['gastos', 'Gastos e sobra', 'Os gastos do Fomito e quanto sobra para cada um', 'carteira'],
  ['ajustes', 'Regras da cobrança', 'Vencimento, avisos, Pix e texto do lembrete', 'regras'],
];
const LOGO = '<img src="img/fomito-logo.png" alt="Fomito">'; // logo do Fomito (chapéu de chef, 16/12)
const DIAS_SEM = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/* Nas telas pequenas a tabela vira cartão: cada célula ganha o nome da coluna */
function rotular() {
  document.querySelectorAll('table.stack').forEach((t) => {
    const nomes = [...t.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    t.querySelectorAll('tbody tr').forEach((tr) => [...tr.children].forEach((td, i) => { if (nomes[i]) td.dataset.l = nomes[i]; }));
  });
}

function render() {
  if (!D) return;
  const nc = todas().filter((f) => f.situacao === 'em_analise').length, nv = todas().filter((f) => f.situacao === 'vencida' && lembrarHoje(f)).length;
  const qtd = { comprovantes: [nc, ''], lembretes: [nv, 'vm'] };
  const rest = rota.startsWith('r-') ? acharR(rota.slice(2)) : null;
  if (rota.startsWith('r-') && !rest) rota = 'restaurantes';
  const ativoMenu = rest ? 'restaurantes' : rota;
  const [, tit, sub] = MENU.find((m) => m[0] === ativoMenu);
  const navBtn = ([k, n, , ic]) => `<button class="nav ${ativoMenu === k ? 'ativo' : ''}" data-ir="${k}" ${ativoMenu === k ? 'aria-current="page"' : ''}>${svg(ic)}${n}${qtd[k] && qtd[k][0] ? `<span class="qtd ${qtd[k][1]}">${qtd[k][0]}</span>` : ''}</button>`;
  const hojeTxt = DIAS_SEM[new Date(D.hoje + 'T12:00:00').getDay()] + ', ' + +D.hoje.slice(8) + ' de ' + MESES[+D.hoje.slice(5, 7) - 1].toLowerCase();
  $('#raiz').innerHTML = `<div class="app"><nav class="lado" aria-label="Menu">
   <a class="lado__logo" href="#geral" data-ir="geral">${LOGO}</a><span class="lado__tag">${svg('escudo')}Controle de mensalidades</span>
   <div class="lado__sec">Cobrança</div>${MENU.slice(0, 4).map(navBtn).join('')}
   <div class="lado__sec">Dinheiro</div>${navBtn(MENU[4])}
   <div class="lado__sec">Configurar</div>${navBtn(MENU[5])}
   <div class="lado__eu"><div class="av" style="background:var(--roxo)">${esc(ini(D.eu))}</div><div style="flex:1"><b>${esc(D.eu)}</b><button id="sair">${svg('sair').replace('<svg', '<svg style="width:13px;height:13px;vertical-align:-2px;margin-right:4px"')}Sair</button></div></div>
  </nav>
  <main><header class="topo">
   <div class="topo__tit">${rest ? `<button class="topo__voltar" data-ir="restaurantes">${svg('volta').replace('<svg', '<svg style="width:15px;height:15px"')}Restaurantes</button><p style="margin:0">Dados, pagamentos e histórico do restaurante</p>` : `<h1>${tit}</h1><p>${sub}</p>`}</div>
   <div class="topo__dir"><div class="busca-g">${svg('busca')}<input id="buscaG" placeholder="Buscar restaurante" autocomplete="off" aria-label="Buscar restaurante"><div class="busca-res oculto" id="buscaRes"></div></div>
    <span class="hoje">${svg('cal').replace('<svg', '<svg style="width:14px;height:14px;vertical-align:-2px;margin-right:6px"')}${hojeTxt}</span>
    ${rota === 'gastos' ? `<button class="btn pri" data-gnovo="certo">${svg('mais', 2.2)}Novo gasto</button>` : `<button class="btn pri" data-lancar="${rest ? rest.id : ''}">${svg('mais', 2.2)}Lançar fatura</button>`}</div>
  </header>
  <section>${rest ? T.rest(rest) : T[rota]()}</section></main></div>`;
  if (rota === 'ajustes') previa();
  rotular();
  marcarAba();
}
function aplicarRota() {
  const h = location.hash.slice(1);
  const nova = MENU.some((m) => m[0] === h) || /^r-\d+$/.test(h) ? h : 'geral';
  if (nova !== rota) { if (nova.startsWith('r-')) { aba = 'faturas'; filtroF = 'todas'; } window.scrollTo(0, 0); }
  rota = nova;
  render();
}

function telaEntrar() {
  fechar();
  $('#raiz').innerHTML = `<div class="entrar"><div class="entrar__form"><form id="fEntrar">${LOGO}
   <h1>Entrar</h1><p>Controle de mensalidades dos restaurantes que usam o Fomito.</p>
   <label class="rot" for="eNome">Nome</label><input class="campo" id="eNome" autocomplete="username" required>
   <label class="rot" for="eSenha">Senha</label><input class="campo" type="password" id="eSenha" autocomplete="current-password" required>
   <div class="erro" id="eErro"></div><button class="btn pri" style="width:100%;margin-top:4px">Entrar</button>
   <p class="fraco" style="margin-top:18px">Só a equipe Santana tem acesso. Depois de 5 senhas erradas, o acesso trava por 15 minutos.</p></form></div>
   <div class="entrar__lado"><h2>Todas as mensalidades do Fomito num lugar só.</h2>
    <ul><li>${svg('comp')}<span><b>Comprovantes chegam sozinhos.</b> O restaurante clica em Já paguei, anexa o Pix e vocês só conferem.</span></li>
     <li>${svg('mao')}<span><b>Fatura à mão quando precisar.</b> Sem risco de sair duas do mesmo mês.</span></li>
     <li>${svg('zap')}<span><b>Lembrete pronto no WhatsApp</b> para quem deixou vencer.</span></li>
     <li>${svg('presente')}<span><b>Promoções por restaurante</b>, com o valor certo em cada mês.</span></li></ul></div></div>`;
  $('#eNome').focus();
  $('#fEntrar').addEventListener('submit', (e) => {
    e.preventDefault();
    fazer(e.submitter, async () => {
      try { await api('/entrar', { nome: $('#eNome').value, senha: $('#eSenha').value }); await carregar(); }
      catch (err) { $('#eErro').textContent = err.message; }
    });
  });
}

/* ---------- atualiza sozinho (17/12) ----------
   A cada 20 segundos (e ao voltar para a aba) busca as novidades. Não atualiza enquanto uma janela está aberta,
   enquanto alguém digita ou na tela de Regras, para não apagar o que está sendo preenchido.
   Comprovante novo: aviso na tela e o número na aba do navegador. */
const TITULO = document.title;
const emAnalise = () => new Set(todas().filter((f) => f.situacao === 'em_analise').map((f) => f.id));
function marcarAba() { const n = D ? emAnalise().size : 0; document.title = n ? `(${n}) ${TITULO}` : TITULO; }
let atualizando = false;
async function atualizarSozinho() {
  if (!D || atualizando || document.hidden || FJ.classList.contains('on') || rota === 'ajustes') return;
  const foco = document.activeElement;
  if (foco && /^(INPUT|TEXTAREA|SELECT)$/.test(foco.tagName) && foco.value) return;
  atualizando = true;
  try {
    const antes = emAnalise(), velho = JSON.stringify(D);
    const novo = await api('/tudo');
    if (JSON.stringify(novo) === velho) return;
    const y = window.scrollY;
    D = novo; render(); window.scrollTo(0, y);
    reabrirGaveta();
    const chegou = todas().filter((f) => f.situacao === 'em_analise' && !antes.has(f.id));
    if (chegou.length === 1) toast(`Chegou comprovante de ${chegou[0].r.nome} (${nomeRef(chegou[0].referencia)}). Está em Conferir comprovantes.`, 8000);
    else if (chegou.length > 1) toast(`Chegaram ${chegou.length} comprovantes novos. Estão em Conferir comprovantes.`, 8000);
  } catch { /* sem internet ou fora do ar: tenta de novo na próxima */ } finally { atualizando = false; marcarAba(); }
}
setInterval(atualizarSozinho, 20000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) atualizarSozinho(); });

/* Tela Gastos e sobra (gastos.js) */
const Gastos = window.telaGastos({ $, esc, brl, br, svg, nomeRef, curtoRef, proxRef, dinheiro, plural, api, carregar, fazer, toast, abrir, fechar, cab, gaveta, fecharGaveta, render, lerArquivo, dados: () => D });
T.gastos = Gastos.tela;

window.addEventListener('hashchange', () => { if (D) { fechar(); fecharGaveta(); aplicarRota(); } });
{ const h = location.hash.slice(1); if (MENU.some((m) => m[0] === h) || /^r-\d+$/.test(h)) rota = h; }
carregar().catch(() => { if (!D) telaEntrar(); });
}
