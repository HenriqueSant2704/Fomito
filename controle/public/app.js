/* neorq Controle (Miguel e Lucas).
   Pega tudo de /api/tudo e monta as telas: Clientes (com a ficha de cada um), Cobrança (quadro, comprovantes e lembretes) e Regras.
   Início fica em inicio.js; Dinheiro, em gastos.js; Novo cliente, Sistemas e a ligação com os outros sistemas, em sistemas.js; a busca, em busca.js.
   O detalhe de uma fatura ou de um gasto abre num painel na lateral. */
{
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const brl = (v) => (v < 0 ? '−' : '') + Math.abs(Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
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
const mesDeAno = (r) => MESES[+r.slice(5, 7) - 1] + ' de ' + r.slice(0, 4);
const plural = (n, um, varios) => n + ' ' + (n === 1 ? um : varios);
/** Lê o valor digitado: aceita 3,70 · 3.70 · 1.234,56 · R$ 40. Texto errado = NaN (antes, 150.50 virava 15.050) */
function num(v) {
  v = String(v ?? '').replace(/R\$|\s/g, '');
  if (/^\d+([.,]\d{1,2})?$/.test(v)) return parseFloat(v.replace(',', '.'));
  return /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(v) ? parseFloat(v.replace(/\./g, '').replace(',', '.')) : NaN;
}
const dinheiro = (v) => Number(v).toFixed(2).replace('.', ',');
const svg = (k, sw = 1.9) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${window.ICONES[k]}</svg>`;

let D = null;                    // dados do servidor
let rota = 'geral';              // geral, clientes, novo, cobranca, comprovantes, lembretes, gastos, sistemas, ajustes ou r-<id> (ficha do cliente)
let sisCli = 'todos', filtroCli = 'ativos', cliSel = null, busca = '', aba = 'faturas', filtroF = 'todas', compSel = null, gavetaId = null;

/* ---------- sistemas (Fomito, SocietyClub...) ---------- */
const MARCAS = { fomito: 'img/fomito-simbolo.png', societyclub: 'img/societyclub.svg' }; // os outros usam a marca da neorq
const marca = (s, cls = '') => { const k = s && MARCAS[s.codigo] ? s.codigo : 'neorq'; return `<span class="mk ${k}${cls ? ' ' + cls : ''}"><img src="${MARCAS[k] || 'img/neorq-simbolo.svg'}" alt=""></span>`; };
const acharS = (id) => D.sistemas.find((s) => s.id === +id);
const sisDe = (r) => acharS(r.sistema_id);
const nomeS = (id) => (id == null ? 'neorq (geral)' : acharS(id)?.nome || '');
const quantos = (s, n) => plural(n, s.cliente_um, s.cliente_varios);
const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const av = (r) => `<span class="ini" aria-hidden="true">${esc(r.nome.replace(/^(clube|restaurante|bar|lanchonete|pizzaria)\s+/i, '')[0] || '')}</span>`;
const numFat = (f) => sisDe(f.r).prefixo + '-' + f.referencia;
/** Botões de escolher um só (Todos, Fomito, SocietyClub...) */
const seg = (ops, atual, attr, nome) => `<div class="seg" role="group" aria-label="${nome}">${ops.map(([v, t, q]) => `<button data-${attr}="${v}" class="${String(v) === String(atual) ? 'ativo' : ''}" aria-pressed="${String(v) === String(atual)}">${esc(t)}${q != null ? `<span>${q}</span>` : ''}</button>`).join('')}</div>`;
const segSis = (atual, attr) => seg([['todos', 'Todos'], ...D.sistemas.map((s) => [s.id, s.nome])], atual, attr, 'Sistema');
const doSis = (atual, id) => atual === 'todos' || +atual === id;

/* ---------- conversa com o servidor ---------- */
async function api(caminho, corpo, metodo) {
  const r = await fetch('/api' + caminho, {
    method: metodo || (corpo ? 'POST' : 'GET'),
    headers: corpo ? { 'Content-Type': 'application/json' } : {},
    body: corpo ? JSON.stringify(corpo) : undefined,
  }).catch(() => { /* a internet caiu no meio: pode ter gravado ou não, então repetir sem olhar poderia lançar duas vezes */
    throw new Error(corpo ? 'A conexão caiu. Recarregue a página e confira se foi salvo antes de repetir.' : 'Sem conexão. Recarregue a página para ver o que há de novo.');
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
const SIT = { // o ícone acompanha a cor: dá para entender sem depender dela
  paga: { txt: 'Paga', cls: 'p-paga', i: 'ok' }, em_analise: { txt: 'Em análise', cls: 'p-analise', i: 'busca' },
  vencida: { txt: 'Vencida', cls: 'p-vencida', i: 'vencida' }, em_aberto: { txt: 'Em aberto', cls: 'p-aberto', i: 'relogio' },
  cancelada: { txt: 'Cancelada', cls: 'p-cancelada', i: 'cancel' },
};
const pilula = (cls, i, t) => `<span class="pill ${cls}">${svg(i)}${esc(t)}</span>`;
function selo(f) {
  const s = SIT[f.situacao];
  let t = s.txt;
  if (f.situacao === 'vencida') { const a = dias(f.vencimento, D.hoje); t = 'Vencida há ' + plural(a, 'dia', 'dias'); }
  return pilula(s.cls, s.i, t);
}
function falta(f) {
  if (f.situacao !== 'em_aberto') return '';
  const d = dias(D.hoje, f.vencimento);
  return d <= D.regras.dias_aviso ? `<span class="vence">${d === 0 ? 'Vence hoje' : 'Vence em ' + plural(d, 'dia', 'dias')}</span>` : '';
}
/* Promoção: nos primeiros N meses (contados da primeira mensalidade) vale o valor da promoção */
function fimPromo(r) { if (!(r.promo_meses > 0 && r.promo_valor > 0)) return null; let m = r.inicio; for (let i = 1; i < r.promo_meses; i++) m = proxRef(m); return m; }
const valorDoMes = (r, ref) => { const f = fimPromo(r); return f && ref >= r.inicio && ref <= f ? r.promo_valor : r.valor; };
/* quem ainda vai começar já mostra o valor do primeiro mês */
const valorAtual = (r) => { const h = D.hoje.slice(0, 7); return valorDoMes(r, h < r.inicio ? r.inicio : h); };
const naPromo = (r) => { const f = fimPromo(r); return f && D.hoje.slice(0, 7) <= f; };
function textoPromo(valorNormal, promoValor, meses, inicio) {
  if (!(promoValor > 0 && meses > 0) || !inicio) return '';
  let fim = inicio; for (let i = 1; i < meses; i++) fim = proxRef(fim);
  return `${brl(promoValor)} ${meses === 1 ? 'em ' + nomeRef(inicio) : 'de ' + nomeRef(inicio) + ' a ' + nomeRef(fim)}, depois ${brl(valorNormal || 0)} por mês`;
}
/** Dia do vencimento do cliente: o dele (17/12) ou o das regras */
const diaR = (r) => (r?.dia_vencimento >= 1 ? r.dia_vencimento : D.regras.dia_vencimento);
/** Vencimento de um mês para o cliente (se o mês for curto, o último dia) */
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
  let st, txt, cls, ic;
  if (!r.ativo) { st = 'cancelado'; txt = 'Cancelado'; cls = 'p-cancelada'; ic = 'cancel'; }
  else if (venc.length) { st = 'vencida'; txt = venc.length > 1 ? venc.length + ' vencidas' : 'Vencida'; cls = 'p-vencida'; ic = 'vencida'; }
  else if (ana.length) { st = 'analise'; txt = 'Em análise'; cls = 'p-analise'; ic = 'busca'; }
  else { st = 'dia'; txt = abe.length ? 'Em aberto' : 'Em dia'; cls = abe.length ? 'p-aberto' : 'p-dia'; ic = abe.length ? 'relogio' : 'ok'; }
  const devendo = [...venc, ...abe].reduce((s, f) => s + f.valor, 0);
  const aberta = fs.filter((f) => f.situacao !== 'paga').sort((a, b) => a.vencimento < b.vencimento ? -1 : 1)[0];
  const recebido = pagas.reduce((s, f) => s + f.valor, 0);
  const emDia = pagas.filter((f) => f.data_pagamento && f.data_pagamento <= f.vencimento).length;
  return { fs, venc, ana, abe, pagas, st, selo: pilula(cls, ic, txt), devendo, recebido, prox: aberta || null, pontual: pagas.length ? Math.round(emDia / pagas.length * 100) : null };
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
function mensagem(r, f, texto = sisDe(r).texto_lembrete) {
  const rg = D.regras, pix = rg.pix_chave ? `${rg.pix_chave}${rg.pix_nome ? ' (' + rg.pix_nome + ')' : ''}` : '(cadastre o Pix em Regras da cobrança)';
  return texto.replace(/\{responsavel\}/g, (r.responsavel || '').split(' ')[0] || 'tudo bem').replace(/\{(restaurante|cliente)\}/g, r.nome)
    .replace(/\{mes\}/g, nomeRef(f.referencia)).replace(/\{valor\}/g, brl(f.valor)).replace(/\{vencimento\}/g, br(f.vencimento))
    .replace(/\{sistema\}/g, sisDe(r).nome).replace(/\{pix\}/g, pix);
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
    if (f.enviado_em) ev.push({ em: f.enviado_em, c: 'azul', i: 'clip', t: `Comprovante de ${ref} enviado`, s: `${de}pelo cliente${f.data_pagamento ? ', diz que pagou em ' + br(f.data_pagamento) : ''}`, f });
    if (f.confirmado_em) ev.push(f.pago_por_nos
      ? { em: f.confirmado_em, c: 'verde', i: 'ok', t: `Pagamento de ${ref} lançado por vocês`, s: `${de}${brl(f.valor)} · pago em ${br(f.data_pagamento)} · comprovante anexado por ${f.confirmado_por}`, f }
      : { em: f.confirmado_em, c: 'verde', i: 'ok', t: `Pagamento de ${ref} confirmado`, s: `${de}${brl(f.valor)} · por ${f.confirmado_por}`, f });
    f.lembretes.forEach((x) => ev.push({ em: x.em, c: 'whats', i: 'conversa', t: `Lembrete de ${ref} no WhatsApp`, s: `${de}por ${x.por}`, f }));
    if (f.cancelada_em) ev.push({ em: f.cancelada_em, c: 'cinza', i: 'cancel', t: `Fatura de ${ref} cancelada`, s: `${de}${f.cancelada_motivo || ''} · por ${f.cancelada_por}`, f });
  }
  return ev.filter((e) => e.em).sort((a, b) => a.em < b.em ? 1 : -1);
}
const linhaTempo = (ev, vazio) => ev.length
  ? `<ul class="tempo">${ev.map((e) => `<li><span class="tempo__p ${e.c}">${svg(e.i, 2.4)}</span><div><b>${esc(e.t)}</b></div><small>${esc(e.s)} · ${quando(e.em)}</small></li>`).join('')}</ul>`
  : `<p class="fraco" style="margin:0">${vazio}</p>`;
/* ---------- telas ----------
   Cada tela devolve { tit, sub, dir, palco, corpo }: o título, a linha de baixo, os botões do topo, o que fica no fundo roxo e o conteúdo. */
const T = {};
const cadaMes = (n) => { const ms = []; let m = D.hoje.slice(0, 7); for (let i = 0; i < n; i++) { ms.unshift(m); m = antRef(m); } return ms; };

/** Situação do cliente no mês: atraso de qualquer mês vem primeiro */
function doMes(r) {
  const ref = D.hoje.slice(0, 7), s = resumo(r), f = s.fs.find((x) => x.referencia === ref);
  if (!r.ativo) return pilula('p-cancelada', 'cancel', 'Cancelado');
  if (s.venc.length) return pilula('p-vencida', 'vencida', s.venc.length > 1 ? s.venc.length + ' vencidas' : 'Vencida');
  if (f) return pilula(SIT[f.situacao].cls, SIT[f.situacao].i, SIT[f.situacao].txt);
  return `<span class="fraco">${r.inicio > ref ? 'Começa em ' + curtoRef(r.inicio).toLowerCase() + '/' + r.inicio.slice(2, 4) : 'Sem fatura'}</span>`;
}
const telaLarga = () => window.matchMedia('(min-width: 1241px)').matches;

/** Os últimos 6 meses do cliente, um traço por mês, na cor da situação */
const NOME_SIT = { paga: 'paga', em_analise: 'para conferir', vencida: 'vencida', em_aberto: 'a vencer' };
function seisMeses(r) {
  const porMes = Object.fromEntries(r.faturas.filter((f) => f.situacao !== 'cancelada').map((f) => [f.referencia, f]));
  return `<span class="tracos">${cadaMes(6).map((m) => { const f = porMes[m]; return `<span title="${nomeRef(m)}: ${f ? NOME_SIT[f.situacao] : 'sem fatura'}"><i class="gota ${f ? GOTA[f.situacao] : ''}"></i><small>${curtoRef(m).toLowerCase()}</small></span>`; }).join('')}</span>`;
}
const GOTA = { paga: 'paga', em_analise: 'analise', vencida: 'vencida', em_aberto: 'aberta' };

T.clientes = () => {
  const doFiltro = D.restaurantes.filter((r) => doSis(sisCli, r.sistema_id)), ativos = doFiltro.filter((r) => r.ativo), canc = doFiltro.length - ativos.length;
  const vencidos = ativos.filter((r) => resumo(r).venc.length);
  if (filtroCli === 'cancelados' && !canc) filtroCli = 'ativos';
  const b = busca.trim().toLowerCase(), base = filtroCli === 'cancelados' ? doFiltro.filter((r) => !r.ativo) : filtroCli === 'vencidos' ? vencidos : ativos;
  const lista = base.filter((r) => !b || [r.nome, r.cidade, r.responsavel].join(' ').toLowerCase().includes(b));
  if (!lista.some((r) => r.id === cliSel)) cliSel = lista[0]?.id || null;
  const sel = acharR(cliSel), todosAtivos = D.restaurantes.filter((r) => r.ativo);
  const porMes = (l) => l.reduce((t, r) => t + valorAtual(r), 0);
  /* cada sistema é um botão que filtra a lista e já conta quanto ele rende por mês */
  const filtroSis = (v, mk, nome, l, sub) => `<button class="fsis${String(sisCli) === String(v) ? ' ativo' : ''}" data-siscli="${v}" aria-pressed="${String(sisCli) === String(v)}">${mk}<span><b>${esc(nome)}</b><small>${sub}</small></span><strong class="num">${brl(porMes(l))}<small>por mês</small></strong></button>`;
  return {
    tit: 'Clientes', dir: `<button class="btn pri" data-ir="novo">${svg('mais')}<span>Novo<span class="so-pc"> cliente</span></span></button>`,
    palco: `<div class="fsiss">${filtroSis('todos', `<span class="mk todos">${svg('clientes')}</span>`, 'Todos', todosAtivos, plural(todosAtivos.length, 'cliente', 'clientes'))}${D.sistemas.map((s) => { const l = todosAtivos.filter((r) => r.sistema_id === s.id); return filtroSis(s.id, marca(s), s.nome, l, l.length ? quantos(s, l.length) : `Nenhum ${esc(s.cliente_um)} ainda`); }).join('')}</div>`,
    corpo: `${Sistemas.faltam(sisCli)}
    <div class="${sel ? 'dupla' : ''}"><section class="cartao lista-cli"><div class="ferr">${seg([['ativos', 'Ativos', ativos.length], ['vencidos', 'Vencidos', vencidos.length], ...(canc ? [['cancelados', 'Cancelados', canc]] : [])], filtroCli, 'filtro', 'Situação')}<div class="busca">${svg('busca')}<input class="campo" id="busca" type="search" placeholder="Filtrar por nome ou cidade" aria-label="Filtrar clientes" value="${esc(busca)}"></div></div>
     <table class="stack"><thead><tr><th>Cliente</th><th>Últimos 6 meses</th><th class="num">Mensalidade</th><th>${MESES[+D.hoje.slice(5, 7) - 1]}</th></tr></thead><tbody>
     ${lista.map((r) => `<tr class="clic${r.id === cliSel ? ' sel' : ''}" data-cli="${r.id}" tabindex="0"><td class="t1"><div class="nome">${av(r)}<div><b>${esc(r.nome)}</b>${r.suspenso_em ? ` <span class="tag susp">Acesso suspenso</span>` : ''}<small class="so-pc">${esc([sisDe(r).nome, r.cidade].filter(Boolean).join(', '))}</small><small class="so-cel">${brl(valorAtual(r))}</small></div></div></td>
      <td>${seisMeses(r)}</td><td class="num"><b>${brl(valorAtual(r))}</b>${naPromo(r) ? `<br><small class="suave">promoção até ${curtoRef(fimPromo(r)).toLowerCase()}/${fimPromo(r).slice(2, 4)}</small>` : ''}</td><td class="t2">${doMes(r)}</td></tr>`).join('')
      || `<tr><td colspan="4" class="vazio">${D.restaurantes.length ? 'Nenhum cliente com esse filtro.' : 'Nenhum cliente ainda. Clique em Novo cliente para começar.'}</td></tr>`}
    </tbody></table></section>${sel ? painelCliente(sel) : ''}</div>`,
  };
};
/* Resumo do cliente escolhido, ao lado da lista (no computador) */
function painelCliente(r) {
  const s = resumo(r), sis = sisDe(r);
  return `<aside class="cartao painel" aria-label="Resumo de ${esc(r.nome)}"><div class="nome">${av(r)}<div><h2>${esc(r.nome)}</h2><small>Cliente desde ${curtoRef(r.inicio).toLowerCase()}/${r.inicio.slice(0, 4)}</small></div></div>
   <div class="painel__v"><strong class="num">${brl(valorAtual(r))}</strong><span>por mês, todo dia ${diaR(r)}</span></div>${seisMeses(r)}
   <div class="kv"><span>${MESES[+D.hoje.slice(5, 7) - 1]}</span>${doMes(r)}</div>
   ${s.devendo ? `<div class="kv"><span>${s.venc.length ? 'Em aberto' : 'A vencer'}</span><b class="num${s.venc.length ? ' neg' : ''}">${brl(s.devendo)}</b></div>` : ''}
   ${Sistemas.blocoPainel(r, sis)}
   <button class="btn cheio" data-ir="r-${r.id}">${svg('doc')}Abrir a ficha completa</button></aside>`;
}

/* Ficha de um cliente: dados, resumo dos pagamentos, faturas, histórico e ligação */
T.rest = (r) => {
  const s = resumo(r), fim = fimPromo(r), sis = sisDe(r);
  const todasR = comR(r).sort((a, b) => (a.referencia < b.referencia ? 1 : -1));
  const FILT = { todas: () => true, pagar: (f) => ['em_aberto', 'vencida', 'em_analise'].includes(f.situacao), pagas: (f) => f.situacao === 'paga', canceladas: (f) => f.situacao === 'cancelada' };
  const fs = todasR.filter(FILT[filtroF] || FILT.todas), cont = (k) => todasR.filter(FILT[k]).length, pa = proximaAuto(r), ev = eventos(todasR, false);
  if (r.cancelado_em) ev.unshift({ em: r.cancelado_em, c: 'vermelho', i: 'cancel', t: 'Cliente cancelado', s: `${r.cancelado_motivo} · por ${r.cancelado_por}` });
  if (r.suspenso_em) ev.push({ em: r.suspenso_em, c: 'vermelho', i: 'cadeado', t: `Acesso suspenso no ${sis.nome}`, s: `${r.suspenso_motivo} · por ${r.suspenso_por}` });
  ev.sort((a, b) => (a.em < b.em ? 1 : -1));
  const meta = [[r.cidade, 'local'], [r.responsavel, 'pessoa'], [r.whatsapp, 'tel'], ['Cliente desde ' + nomeRef(r.inicio), 'cal']].filter(([v]) => v);
  const pagamento = (f) => (f.situacao === 'paga' ? `Pago em ${br(f.data_pagamento)}<br><span class="fraco">confirmado por ${esc(f.confirmado_por)}</span>` : f.situacao === 'em_analise' ? `Enviado ${br(dia(f.enviado_em))}<br><span class="fraco">esperando conferência</span>` : f.situacao === 'cancelada' ? `<span class="fraco">${esc(f.cancelada_motivo || '')}</span>` : f.recusa_motivo ? '<span class="neg">Comprovante recusado</span>' : '');
  let corpo;
  if (aba === 'faturas') {
    corpo = `<section class="cartao"><div class="secao ferr" style="margin:0;padding-bottom:12px">${seg([['todas', 'Todas'], ['pagar', 'A pagar'], ['pagas', 'Pagas'], ['canceladas', 'Canceladas']].filter(([k]) => k !== 'canceladas' || cont(k)).map(([k, n]) => [k, n, cont(k)]), filtroF, 'filtrof', 'Faturas')}</div>
     <table class="stack"><thead><tr><th>Mês</th><th>Vencimento</th><th>Pagamento</th><th class="num">Valor</th><th>Situação</th></tr></thead><tbody>
     ${fs.map((f) => `<tr class="clic fat-linha ${f.situacao}" data-fat="${f.id}" tabindex="0"><td class="t1"><b>${nomeRef(f.referencia)}</b> ${f.origem === 'manual' ? '<span class="tag manual">Lançada à mão</span>' : ''}<br><small class="suave">${numFat(f)}<span class="so-cel"> · ${brl(f.valor)}</span></small></td>
      <td>${br(f.vencimento)}${falta(f) ? '<br>' + falta(f) : ''}</td><td>${pagamento(f)}</td><td class="num valor"><b>${brl(f.valor)}</b></td><td class="t2">${selo(f)}</td></tr>`).join('') || `<tr><td colspan="5" class="vazio">${todasR.length ? 'Nenhuma fatura com esse filtro.' : `Nenhuma fatura ainda. A primeira (${nomeRef(r.inicio)}) aparece ${D.regras.dias_fatura} dias antes do vencimento, ou lance à mão.`}</td></tr>`}
     </tbody></table>${pa ? `<p class="eq__pe">A próxima fatura automática é a de <b>${nomeRef(pa.ref)}</b>, de ${brl(valorDoMes(r, pa.ref))}, e aparece sozinha em ${br(pa.em)}. Os meses que já têm fatura lançada à mão são pulados.</p>` : ''}</section>`;
  } else if (aba === 'historico') corpo = `<section class="cartao secao">${linhaTempo(ev, 'Nada aconteceu com este cliente ainda.')}</section>`;
  else {
    corpo = `<div class="grade g2i"><section class="cartao secao"><div class="secao__cab"><h2>Dados do cliente</h2><div class="dir"><button class="btn peq" data-editar="${r.id}">${svg('editar')}Editar</button></div></div>
      <dl class="dl"><dt>Sistema</dt><dd>${esc(sis.nome)}</dd><dt>Nome</dt><dd>${esc(r.nome)}</dd><dt>Cidade</dt><dd>${esc(r.cidade) || 'Não informada'}</dd><dt>Responsável</dt><dd>${esc(r.responsavel) || 'Não informado'}</dd><dt>WhatsApp</dt><dd>${esc(r.whatsapp) || 'Não informado'}</dd>
      <dt>Mensalidade normal</dt><dd>${brl(r.valor)}</dd><dt>Vence</dt><dd>Todo dia ${diaR(r)}</dd><dt>Promoção</dt><dd>${fim ? esc(textoPromo(r.valor, r.promo_valor, r.promo_meses, r.inicio)) : 'Sem promoção'}</dd><dt>Primeira mensalidade</dt><dd>${nomeRef(r.inicio)}</dd></dl>
      <div class="perigo">${r.ativo ? `<div><b>Cancelar cliente</b><span>Para de gerar faturas. O que ele já pagou continua guardado.</span></div><button class="btn nao peq" data-cancrest="${r.id}">Cancelar cliente</button>` : `<div><b>Reativar cliente</b><span>Volta a gerar as faturas a partir do mês que vocês escolherem.</span></div><button class="btn pri peq" data-reatrest="${r.id}">Reativar</button>`}</div></section>
     ${Sistemas.blocoFicha(r, sis)}</div>`;
  }
  const met = (t, v, x, cls = '') => `<div class="metrica"><span>${t}</span><b class="num ${cls}">${v}</b><small>${x}</small></div>`;
  return {
    voltar: ['clientes', 'Clientes'], tit: esc(r.nome), sub: `${esc(sis.nome)}, ${esc(sis.cliente_um)}`,
    dir: `<button class="btn pri" data-lancar="${r.id}">${svg('mais')}<span>Lançar<span class="so-pc"> fatura</span></span></button>`,
    palco: `<div class="perfil">${marca(sis, 'g')}<div><div class="selos">${s.selo}${r.suspenso_em ? pilula('p-vencida', 'cadeado', 'Acesso suspenso') : ''}</div><div class="perfil__meta">${meta.map(([v, i]) => `<span>${svg(i)}${esc(v)}</span>`).join('')}</div></div>
      <div class="perfil__acoes">${numeroZap(r) ? `<a class="btn" href="https://wa.me/${numeroZap(r)}" target="_blank" rel="noopener">${svg('conversa')}WhatsApp</a>` : ''}<button class="btn" data-editar="${r.id}">${svg('editar')}Editar</button></div></div>
     <div class="metricas">
      ${met('Mensalidade agora', brl(valorAtual(r)), !r.ativo ? 'cancelado, não gera mais faturas' : naPromo(r) ? 'na promoção, depois ' + brl(r.valor) : 'vence todo dia ' + diaR(r))}
      ${met('Total recebido', brl(s.recebido), s.pagas.length ? plural(s.pagas.length, 'mensalidade paga', 'mensalidades pagas') : 'Nenhuma paga ainda')}
      ${met('Em aberto', brl(s.devendo), (s.venc.length ? plural(s.venc.length, 'vencida', 'vencidas') + (s.abe.length ? ' e ' + s.abe.length + ' a vencer' : '') : s.abe.length ? plural(s.abe.length, 'fatura a vencer', 'faturas a vencer') : 'Nada em aberto') + (s.ana.length ? ', ' + s.ana.length + ' em análise' : ''), s.venc.length ? 'neg' : '')}
      ${met('Pontualidade', s.pontual == null ? 'Ainda não dá' : s.pontual + '%', s.pontual == null ? 'sem pagamentos para medir' : 'pagas até o vencimento')}</div>`,
    corpo: `
    ${r.ativo ? '' : `<div class="faixa vm">${svg('cancel')}<div><b>Cancelado em ${br(dia(r.cancelado_em))} por ${esc(r.cancelado_por)}: ${esc(r.cancelado_motivo)}</b>Não gera mais faturas. ${s.venc.length ? `Ainda ${s.venc.length === 1 ? 'tem 1 fatura vencida' : 'tem ' + s.venc.length + ' faturas vencidas'} (${brl(s.devendo)}) para receber.` : 'O que ele já pagou continua guardado aqui.'}</div><button class="btn peq" data-reatrest="${r.id}">Reativar</button></div>`}
    ${fim ? `<div class="faixa">${svg('presente')}<div>${naPromo(r) ? 'Em promoção: ' : 'Promoção encerrada: '}${esc(textoPromo(r.valor, r.promo_valor, r.promo_meses, r.inicio))}.</div></div>` : ''}
    <div class="abas" role="tablist">${[['faturas', 'Faturas', r.faturas.length], ['historico', 'Histórico', ev.length], ['dados', 'Dados e ligação']].map(([k, n, q]) => `<button class="aba ${aba === k ? 'ativo' : ''}" role="tab" aria-selected="${aba === k}" data-aba="${k}">${n}${q != null ? `<span>${q}</span>` : ''}</button>`).join('')}</div>${corpo}`,
  };
};

/* O dia em que o dinheiro caiu decide em que mês o ganho entra. Vem o que o cliente informou; dá para acertar antes de confirmar.
   O que foi mudado fica guardado aqui, para não voltar quando a tela se atualiza sozinha. */
const caiu = {};
const diaCaiu = (f) => caiu[f.id] ?? f.data_pagamento;
const campoCaiu = (f, id) => `<div class="caiu"><label class="rot" for="${id}">Dia em que o dinheiro caiu</label><input class="campo" type="date" id="${id}" data-caiu="${f.id}" value="${diaCaiu(f) || ''}" min="2020-01-01" max="${D.hoje}">
  <small class="fraco">Já vem o dia que o cliente disse. Se no extrato for outro, acerte aqui: o ganho entra no mês desse dia.</small></div>`;

const imagemComp = (f, cls) => f.comprovante_tipo === 'application/pdf'
  ? `<div class="${cls}" style="cursor:default"><a class="btn" href="/api/faturas/${f.id}/comprovante" target="_blank" rel="noopener">${svg('doc')}Abrir o PDF do comprovante</a></div>`
  : `<div class="${cls}" data-zoom="${f.id}" title="Clique para ampliar"><img src="/api/faturas/${f.id}/comprovante" alt="Comprovante enviado por ${esc(f.r.nome)}"></div>`;

/** As três partes da Cobrança: o quadro do mês, os comprovantes e os lembretes */
function abasCobranca(atual) {
  const q = esperando();
  return `<nav class="abas claras" aria-label="Partes da cobrança">${[['cobranca', 'Quadro do mês'], ['comprovantes', 'Comprovantes', q.comprovantes], ['lembretes', 'Lembretes', q.lembretes]].map(([k, n, x]) => `<button class="aba${k === atual ? ' ativo' : ''}" data-ir="${k}" ${k === atual ? 'aria-current="page"' : ''}>${n}${x ? `<span>${x}</span>` : ''}</button>`).join('')}</nav>`;
}
T.cobranca = () => {
  const ref = D.hoje.slice(0, 7), fs = todas(), porVenc = (a, b) => (a.vencimento < b.vencimento ? -1 : 1), soma = (l) => l.reduce((t, f) => t + f.valor, 0);
  const venc = fs.filter((f) => f.situacao === 'vencida').sort(porVenc), conf = fs.filter((f) => f.situacao === 'em_analise').sort((a, b) => (a.enviado_em < b.enviado_em ? -1 : 1));
  const abe = fs.filter((f) => f.situacao === 'em_aberto').sort(porVenc), pagas = fs.filter((f) => f.situacao === 'paga' && (f.data_pagamento || '').slice(0, 7) === ref).sort((a, b) => (a.data_pagamento < b.data_pagamento ? 1 : -1));
  /* na barra do mês só entra o que vence até o fim deste mês */
  const abeMes = abe.filter((f) => f.vencimento.slice(0, 7) <= ref), partes = [['paga', 'Recebido', soma(pagas)], ['analise', 'Para conferir', soma(conf)], ['aberta', 'A vencer', soma(abeMes)], ['vencida', 'Vencido', soma(venc)]], total = partes.reduce((t, x) => t + x[2], 0);
  const cartao = (f) => {
    const d = dias(D.hoje, f.vencimento), n = f.lembretes.length;
    const linha = { vencida: `Venceu há ${plural(-d, 'dia', 'dias')}${n ? `, ${plural(n, 'lembrete', 'lembretes')}` : ''}`, em_analise: `Mandou em ${br(dia(f.enviado_em || f.criado_em)).slice(0, 5)}`, em_aberto: d === 0 ? 'Vence hoje' : d === 1 ? 'Vence amanhã' : `Vence em ${plural(d, 'dia', 'dias')}`, paga: `Pagou em ${br(f.data_pagamento).slice(0, 5)}` }[f.situacao];
    return `<article class="ficha clic" data-fat="${f.id}" tabindex="0"><div class="nome">${av(f.r)}<div><b>${esc(f.r.nome)}</b><small>${esc(sisDe(f.r).nome)}, ${curtoRef(f.referencia).toLowerCase()}/${f.referencia.slice(0, 4)}</small></div></div><div class="ficha__v"><strong class="num">${brl(f.valor)}</strong><span>${linha}</span></div>
      ${f.situacao === 'vencida' ? `<button class="btn peq lil" data-lemb="${f.id}">${svg('conversa')}Lembrar no WhatsApp</button>` : f.situacao === 'em_analise' ? `<button class="btn peq pri" data-conf="${f.id}">${svg('ok', 2.4)}Conferir</button>` : ''}</article>`;
  };
  const coluna = (cls, nome, l, vazio) => `<section class="coluna ${cls}${l.length ? '' : ' sem'}"><header><i class="gota ${cls}"></i><h2>${nome}</h2><span>${l.length}</span><b class="num">${brl(soma(l))}</b></header>${l.slice(0, 12).map(cartao).join('') || `<p>${vazio}</p>`}${l.length > 12 ? `<p>e mais ${l.length - 12}</p>` : ''}</section>`;
  return {
    tit: 'Cobrança', dir: `<button class="btn pri" data-lancar="0">${svg('mais')}<span>Lançar<span class="so-pc"> fatura</span></span></button>`,
    palco: `<div class="mesbar"><div class="mesbar__t"><p>Recebido em ${mesDeAno(ref).toLowerCase()}</p><strong data-conta="${partes[0][2]}">${brl(partes[0][2])}</strong><span>de ${brl(total)}</span></div>
      <div class="mesbar__b" role="img" aria-label="${partes.map(([, n, v]) => `${n} ${brl(v)}`).join(', ')}">${partes.filter((x) => x[2] > 0).map(([c, n, v]) => `<i class="${c}" style="flex-grow:${v / total}" title="${n}: ${brl(v)}"></i>`).join('')}</div>
      <ul>${partes.filter((x, i) => !i || x[2] > 0).map(([c, n, v]) => `<li><i class="gota ${c}"></i>${n}<b class="num">${brl(v)}</b></li>`).join('')}</ul></div>${abasCobranca('cobranca')}`,
    corpo: `<div class="quadro">${coluna('vencida', 'Vencidas', venc, 'Ninguém atrasado.')}${coluna('analise', 'Para conferir', conf, 'Nenhum comprovante esperando.')}${coluna('aberta', 'A vencer', abe, 'Nenhuma fatura aberta.')}${coluna('paga', 'Pagas no mês', pagas, 'Ninguém pagou ainda neste mês.')}</div>`,
  };
};

T.comprovantes = () => {
  const pend = todas().filter((f) => f.situacao === 'em_analise').sort((a, b) => (a.enviado_em < b.enviado_em ? -1 : 1)), feitos = [];
  todasMesmo().forEach((f) => {
    if (f.situacao === 'paga' && f.confirmado_em) feitos.push({ f, em: f.confirmado_em, por: f.confirmado_por, selo: pilula('p-paga', 'ok', 'Confirmado') });
    f.recusas.forEach((x) => feitos.push({ f, em: x.em, por: x.por, motivo: x.motivo, selo: pilula('p-vencida', 'x', 'Recusado') }));
  });
  feitos.sort((a, b) => (a.em < b.em ? 1 : -1));
  if (!pend.some((f) => f.id === compSel)) compSel = pend[0]?.id || null;
  const f = pend.find((x) => x.id === compSel);
  let topo;
  if (f) {
    const ult = f.recusas.at(-1), atras = dias(f.vencimento, dia(f.enviado_em));
    topo = `<div class="${pend.length > 1 ? 'inbox' : ''}">${pend.length > 1 ? `<div class="cartao inbox__lista" role="listbox" aria-label="Comprovantes esperando">${pend.map((x) => `<button class="inbox__item ${x.id === compSel ? 'ativo' : ''}" data-csel="${x.id}" role="option" aria-selected="${x.id === compSel}">${av(x.r)}<div><b>${esc(x.r.nome)}</b><small>${nomeRef(x.referencia)}, enviado ${br(dia(x.enviado_em)).slice(0, 5)}</small></div><b class="num">${brl(x.valor)}</b></button>`).join('')}</div>` : ''}
     <section class="cartao visor">${imagemComp(f, 'visor__img')}
      <div><div class="nome">${av(f.r)}<div><h2>${esc(f.r.nome)}</h2><small>${esc([sisDe(f.r).nome, f.r.cidade, f.r.responsavel].filter(Boolean).join(', '))}</small></div></div>
       <div class="dados"><div><span>Fatura</span><b>${nomeRef(f.referencia)}</b><small>${numFat(f)}${f.origem === 'manual' ? ', lançada à mão' : ''}</small></div>
        <div><span>Valor da mensalidade</span><b>${brl(f.valor)}</b><small>vence ${br(f.vencimento)}</small></div>
        <div><span>Diz que pagou em</span><b>${br(f.data_pagamento) || 'Não disse'}</b><small>${atras > 0 ? plural(atras, 'dia', 'dias') + ' depois do vencimento' : 'dentro do prazo'}</small></div>
        <div><span>Enviado em</span><b>${br(dia(f.enviado_em))}</b><small>às ${hora(f.enviado_em)}</small></div></div>
       ${f.observacao ? `<div class="aviso rx">${svg('conversa')}<span>Recado do cliente: ${esc(f.observacao)}</span></div>` : ''}
       ${ult ? `<div class="aviso vm">${svg('alerta')}<span>Esta fatura já teve comprovante recusado: ${esc(ult.motivo)} (${br(dia(ult.em))}).</span></div>` : ''}
       ${campoCaiu(f, 'caiuV')}
       <div class="aviso am">${svg('escudo')}<span>Antes de confirmar, veja no extrato do banco se o valor caiu na conta. O cliente só vê a fatura como paga depois disso.</span></div>
       <div class="acoes"><button class="btn pri" data-ok="${f.id}">${svg('ok', 2.4)}Confirmar pagamento</button><button class="btn nao" data-rec="${f.id}">Recusar</button><button class="btn fant" data-fat="${f.id}">Ver a fatura</button></div></div></section></div>`;
  } else topo = `<section class="cartao vazio">${svg('comp')}<h2 style="color:var(--tinta);margin-bottom:6px">Nenhum comprovante esperando</h2>Quando um cliente mandar o comprovante pelo painel dele, ele aparece aqui para vocês conferirem.</section>`;
  return {
    tit: 'Cobrança', palco: abasCobranca('comprovantes'),
    corpo: `${topo}${feitos.length ? `<section class="cartao lista mt"><div class="secao__cab"><h2>Já conferidos</h2></div><table class="stack"><thead><tr><th>Cliente</th><th>Fatura</th><th>Quando</th><th>Quem conferiu</th><th>Resultado</th></tr></thead><tbody>${feitos.slice(0, 10).map((x) => `<tr class="clic" data-fat="${x.f.id}" tabindex="0"><td class="t1"><div class="nome">${av(x.f.r)}<div><b>${esc(x.f.r.nome)}</b><small class="so-cel">${nomeRef(x.f.referencia)}</small></div></div></td><td>${nomeRef(x.f.referencia)}</td><td>${quando(x.em)}</td><td>${esc(x.por)}</td><td class="t2">${x.selo}${x.motivo ? `<br><small class="suave so-pc">${esc(x.motivo)}</small>` : ''}</td></tr>`).join('')}</tbody></table></section>` : ''}`,
  };
};

T.lembretes = () => {
  const vencs = todas().filter((f) => f.situacao === 'vencida').sort((a, b) => (a.vencimento < b.vencimento ? -1 : 1));
  const hoje = vencs.filter(lembrarHoje), outras = vencs.filter((f) => !lembrarHoje(f)), hist = eventos(todas(), true).filter((e) => e.i === 'conversa').slice(0, 10), rg = D.regras;
  const linha = (f, pri) => { const ult = f.lembretes.at(-1); return `<div class="acao gasto">${av(f.r)}<div class="acao__info"><b>${esc(f.r.nome)}</b><span>${nomeRef(f.referencia)}, ${brl(f.valor)}, venceu há ${plural(dias(f.vencimento, D.hoje), 'dia', 'dias')}<br>${ult ? `Último lembrete em ${br(dia(ult.em)).slice(0, 5)} por ${esc(ult.por)} (${f.lembretes.length} de ${rg.lembrete_max})` : 'Nenhum lembrete ainda'}</span></div><button class="btn peq${pri ? ' pri' : ''}" data-lemb="${f.id}">${svg('conversa')}Lembrar</button><button class="btn peq fant so-pc" data-fat="${f.id}">Ver</button></div>`; };
  return {
    tit: 'Cobrança', palco: abasCobranca('lembretes'),
    corpo: `<div class="grade g2m"><div class="grade"><section class="cartao secao"><div class="secao__cab"><h2>Lembrar hoje</h2></div>${hoje.map((f) => linha(f, true)).join('') || `<div class="vazio">${svg('ok')}Ninguém para lembrar hoje.</div>`}</section>
     ${outras.length ? `<section class="cartao secao"><div class="secao__cab"><h2>Outras vencidas</h2><span class="fraco">já lembradas há pouco ou no limite</span></div>${outras.map((f) => linha(f)).join('')}</section>` : ''}</div>
    <div class="grade"><section class="cartao secao"><div class="secao__cab"><h2>Como funciona</h2></div>
      <p class="suave">O primeiro lembrete é ${plural(rg.lembrete_depois, 'dia', 'dias')} depois do vencimento. Depois, a cada ${plural(rg.lembrete_cada, 'dia', 'dias')}, no máximo ${plural(rg.lembrete_max, 'vez', 'vezes')} por fatura. Para quando o cliente manda o comprovante.</p>
      <p class="suave" style="margin-top:10px">Lembrar abre o WhatsApp de vocês com a mensagem pronta. Os dias ficam em <a href="#ajustes">Regras da cobrança</a> e o texto de cada sistema, em <a href="#sistemas">Sistemas</a>.</p></section>
     <section class="cartao secao"><div class="secao__cab"><h2>Últimos lembretes</h2></div>${linhaTempo(hist, 'Nenhum lembrete enviado ainda.')}</section></div></div>`,
  };
};

T.ajustes = () => {
  const rg = D.regras;
  const sel = (id, lista, atual, txt) => `<select class="campo" id="${id}">${lista.map((d) => `<option value="${esc(d)}" ${d === atual ? 'selected' : ''}>${esc(txt(d))}</option>`).join('')}</select>`;
  const com = (l, v) => (l.includes(v) ? l : [...l, v].sort((a, b) => a - b));
  const tipos = ['Telefone', 'CPF', 'CNPJ', 'E-mail', 'Chave aleatória'];
  const campo = (id, rot, html, inteiro) => `<div${inteiro ? ' class="inteiro"' : ''}><label class="rot" for="${id}">${rot}</label>${html}</div>`;
  return {
    tit: 'Regras da cobrança', sub: 'Valem para os clientes de todos os sistemas',
    corpo: `<section class="cartao">
   <div class="conf"><div><h3>Vencimento e faturas</h3><p>Quando a mensalidade vence e quando a fatura aparece.</p></div>
    <div class="campos">${campo('aDia', 'Dia do vencimento', sel('aDia', com([1, 5, 10, 15, 20], rg.dia_vencimento), rg.dia_vencimento, (d) => 'Todo dia ' + d))}
     ${campo('aFat', 'A fatura aparece', sel('aFat', com([10, 15, 20, 30], rg.dias_fatura), rg.dias_fatura, (d) => d + ' dias antes do vencimento'))}
     ${campo('aAvi', 'Aviso no painel do cliente', sel('aAvi', com([5, 7, 10, 15], rg.dias_aviso), rg.dias_aviso, (d) => d + ' dias antes, até pagar'))}
     <div class="inteiro"><div class="aviso rx">${svg('cal')}<span>Sem juros e sem multa: depois do vencimento a fatura só fica marcada como Vencida. Mudar o dia vale para as faturas novas, e o cliente que tem um dia próprio continua com o dele.</span></div></div></div></div>
   <div class="conf"><div><h3>Pix</h3><p>É para onde os clientes mandam o dinheiro. Aparece no painel deles e nas mensagens.</p></div>
    <div class="campos">${campo('aPixT', 'Tipo da chave', sel('aPixT', tipos.includes(rg.pix_tipo) ? tipos : [...tipos, rg.pix_tipo], rg.pix_tipo, (d) => d))}
     ${campo('aPix', 'Chave Pix', `<input class="campo" id="aPix" value="${esc(rg.pix_chave)}" placeholder="Ex.: (17) 99999-9999">`)}
     ${campo('aConta', 'Nome da conta', `<input class="campo" id="aConta" value="${esc(rg.pix_nome)}">`, true)}
     <div class="inteiro oculto" id="aPixSenhaBox"><label class="rot" for="aPixSenha">Sua senha (para trocar o Pix)</label><input class="campo" type="password" id="aPixSenha" autocomplete="current-password">
      <div class="aviso am">${svg('escudo')}<span>Por segurança, trocar o Pix pede a senha de quem está usando.</span></div></div></div></div>
   <div class="conf"><div><h3>Lembretes</h3><p>Quando a tela Lembretes marca quem deve ser avisado.</p></div>
    <div class="campos">${campo('aDep', 'Primeiro lembrete', sel('aDep', com([1, 2, 3, 5], rg.lembrete_depois), rg.lembrete_depois, (d) => plural(d, 'dia', 'dias') + ' depois do vencimento'))}
     ${campo('aCada', 'Depois, repete a cada', sel('aCada', com([1, 2, 3, 5, 7], rg.lembrete_cada), rg.lembrete_cada, (d) => plural(d, 'dia', 'dias')))}
     ${campo('aMax', 'No máximo', sel('aMax', com([1, 2, 3, 4, 6], rg.lembrete_max), rg.lembrete_max, (d) => plural(d, 'vez', 'vezes') + ' por fatura'))}
     <div class="inteiro"><p>O texto da mensagem e a mensalidade sugerida ficam em <a href="#sistemas">Sistemas</a>, porque cada sistema tem os seus.</p></div></div></div>
   <div class="barra-salvar"><button class="btn pri" id="salvarR">Salvar regras</button></div></section>
  <section class="cartao mt"><div class="conf"><div><h3>Minha senha</h3><p>Entrou como <b>${esc(D.eu)}</b>. Quem estiver usando a senha antiga em outro aparelho sai.</p></div>
    <div class="campos">${campo('sAtual', 'Senha atual', '<input class="campo" type="password" id="sAtual" autocomplete="current-password">')}
     ${campo('sNova', 'Senha nova', '<input class="campo" type="password" id="sNova" autocomplete="new-password">')}
     <div class="inteiro" style="margin-top:12px"><button class="btn" id="trocarSenha">Trocar minha senha</button></div></div></div></section>`,
  };
};

/* ---------- janelas ---------- */
const J = $('#janela'), FJ = $('#fundoJ');
function abrir(html, larga) { J.className = 'janela' + (larga ? ' larga' : ''); J.innerHTML = html; FJ.classList.add('on'); J.querySelector('input,select,textarea,button:not(.fechar)')?.focus(); }
function fechar() { FJ.classList.remove('on'); J.innerHTML = ''; }
FJ.addEventListener('click', (e) => { if (e.target === FJ || e.target.closest('.fechar,[data-fechar]')) fechar(); });
const cab = (t, s) => `<div class="cab"><div><h2>${t}</h2>${s ? `<div class="suave">${s}</div>` : ''}</div><button class="fechar" aria-label="Fechar">${svg('x')}</button></div>`;

/* Painel lateral com o detalhe da fatura */
const GF = document.createElement('div'); GF.className = 'gaveta-fundo';
const GV = document.createElement('aside'); GV.className = 'gaveta'; GV.setAttribute('aria-label', 'Detalhe');
document.body.append(GF, GV);
GF.addEventListener('click', () => fecharGaveta());
function fecharGaveta() { gavetaId = null; GV.classList.remove('on'); GF.classList.remove('on'); }
document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (FJ.classList.contains('on')) fechar(); else if (gavetaId) fecharGaveta(); });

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
    ['Cliente', esc(f.r.nome), esc([sisDe(f.r).nome, f.r.cidade].filter(Boolean).join(', '))],
    ['Vencimento', br(f.vencimento), st === 'em_aberto' ? 'faltam ' + plural(dias(D.hoje, f.vencimento), 'dia', 'dias') : st === 'vencida' ? 'há ' + plural(dias(f.vencimento, D.hoje), 'dia', 'dias') : ''],
    [f.origem === 'manual' ? 'Lançada à mão' : 'Criada', br(dia(f.criado_em)), f.origem === 'manual' ? (f.criado_por ? 'por ' + esc(f.criado_por) : '') : 'pela cobrança automática'],
    ['Pagamento', st === 'paga' ? br(f.data_pagamento) : st === 'em_analise' ? 'Em análise' : 'Ainda não', st === 'paga' ? (f.pago_por_nos ? 'lançado por ' + esc(f.confirmado_por) + ' (o cliente não enviou)' : 'confirmado por ' + esc(f.confirmado_por)) : st === 'em_analise' ? 'diz que pagou em ' + br(f.data_pagamento) : ''],
  ];
  let botoes = '';
  if (st === 'em_analise') botoes = `<button class="btn ok" data-ok="${f.id}">${svg('ok', 2.4)}Confirmar pagamento</button><button class="btn nao" data-rec="${f.id}">Recusar</button>`;
  else if (st === 'vencida') botoes = `<button class="btn ok" data-pagar="${f.id}">${svg('ok', 2.4)}Marcar como paga</button><button class="btn" data-lemb="${f.id}">${svg('conversa')}Lembrar</button><button class="btn" data-editfat="${f.id}">${svg('editar')}Editar</button><button class="btn nao" data-cancfat="${f.id}">Cancelar fatura</button>`;
  else if (st === 'em_aberto') botoes = `<button class="btn ok" data-pagar="${f.id}">${svg('ok', 2.4)}Marcar como paga</button><button class="btn" data-editfat="${f.id}">${svg('editar')}Editar</button><button class="btn nao" data-cancfat="${f.id}">Cancelar fatura</button>`;
  else if (st === 'paga') botoes = `<button class="btn nao" data-cancfat="${f.id}">Cancelar fatura paga</button>`;
  else if (st === 'cancelada') botoes = `<button class="btn pri" data-lancar="${f.r.id}" data-ref="${f.referencia}">${svg('mais', 2.2)}Lançar este mês de novo</button>`;
  GV.innerHTML = `<div class="gaveta__cab"><div style="flex:1"><small>${numFat(f)}, ${esc(f.r.nome)}</small><h2>Mensalidade de ${nomeRef(f.referencia)}</h2>
    <div class="selos">${selo(f)}${falta(f)}${f.origem === 'manual' ? '<span class="tag manual">Lançada à mão</span>' : ''}${f.r.promo_valor && f.valor === f.r.promo_valor && fimPromo(f.r) && f.referencia <= fimPromo(f.r) ? '<span class="tag promo">Promoção</span>' : ''}</div></div>
    <button class="fechar" data-fgav aria-label="Fechar">${svg('x')}</button></div>
   <div class="gaveta__corpo">
    <div class="gaveta__valor num" style="${st === 'cancelada' ? 'text-decoration:line-through;color:var(--fraco)' : ''}">${brl(f.valor)}</div>
    ${etapas}
    ${st === 'cancelada' ? `<div class="aviso vm" style="margin:16px 0">${svg('cancel')}<span>Cancelada por ${esc(f.cancelada_por)} em ${quando(f.cancelada_em)}: ${esc(f.cancelada_motivo)}. O cliente não vê mais esta fatura e a cobrança automática não cria outra deste mês.</span></div>` : ''}
    ${recusada ? `<div class="aviso vm">${svg('alerta')}<span>Último comprovante recusado: ${esc(f.recusa_motivo)}. O cliente vê esse motivo e pode mandar outro.</span></div>` : ''}
    ${f.observacao && st !== 'cancelada' ? `<div class="aviso rx">${svg('conversa')}<span>Recado do cliente: ${esc(f.observacao)}</span></div>` : ''}
    ${f.nota ? `<div class="aviso rx">${svg('mao')}<span>Anotação de vocês: ${esc(f.nota)}</span></div>` : ''}
    <div class="dados">${dadosF.map(([a, b, c]) => `<div><span>${a}</span><b>${b}</b>${c ? `<small>${c}</small>` : ''}</div>`).join('')}</div>
    ${st === 'em_analise' ? campoCaiu(f, 'caiuG') : ''}
    ${f.comprovante_nome ? `<h3>Comprovante</h3>${imagemComp(f, 'mini-comp')}` : ''}
    <h3>Histórico</h3>
    ${linhaTempo(eventos([f], false), 'Nada aconteceu ainda.')}
    <p style="margin-top:18px"><button class="btn peq" data-ir="r-${f.r.id}">Abrir a ficha de ${esc(f.r.nome)}${svg('seta')}</button></p>
   </div>
   ${botoes ? `<div class="gaveta__pe">${botoes}</div>` : ''}`;
  GF.classList.add('on'); GV.classList.add('on');
  if (!jaAberta) GV.querySelector('.fechar')?.focus();
}
/** Abre o painel lateral com outro conteúdo (a tela Ganhos e gastos usa) */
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
  if (!r) { toast('Cadastre um cliente primeiro.'); return; }
  if (f) {
    abrir(`${cab('Editar fatura', esc(r.nome) + ' · ' + nomeRef(f.referencia))}
    <div class="campos"><div><label class="rot" for="ffVal">Valor</label><input class="campo" id="ffVal" inputmode="decimal" value="${dinheiro(f.valor)}"></div>
     <div><label class="rot" for="ffVenc">Vencimento</label><input class="campo" type="date" id="ffVenc" value="${f.vencimento}"></div>
     <div class="inteiro"><label class="rot" for="ffNota">Anotação (só vocês veem)</label><input class="campo" id="ffNota" maxlength="300" value="${esc(f.nota || '')}" placeholder="Ex.: combinado desconto de inauguração"></div></div>
    <div class="aviso az">${svg('escudo')}<span>${r.chave_fim ? 'O cliente já vê o valor e o vencimento novos no painel dele. ' : ''}Depois de editada, a fatura fica como lançada à mão e não muda mais sozinha se vocês mexerem na mensalidade do cliente.</span></div>
    <div class="erro" id="ffErro"></div>
    <div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn pri" id="salvarFat" data-fid="${f.id}">Salvar</button></div>`);
    return;
  }
  abrir(`${cab('Lançar fatura', 'Criar a mensalidade de um mês à mão, sem esperar a cobrança automática')}
  <div class="campos"><div class="inteiro"><label class="rot" for="ffRest">Cliente</label><select class="campo" id="ffRest">${D.restaurantes.map((x) => `<option value="${x.id}" ${x.id === r.id ? 'selected' : ''} data-info="${x.ativo ? esc(sisDe(x).nome) : 'cancelado'}">${esc(x.nome)}</option>`).join('')}</select></div>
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
  $('#ffInfo').innerHTML = `<div class="aviso az">${svg('escudo')}<span>A cobrança automática fica sabendo: ela <b>não cria outra fatura de ${nomeRef(ref)}</b> para ${esc(r.nome)}.${r.chave_fim ? ' Ele já vê esta fatura no painel assim que vocês lançarem.' : ''}${canc ? ' A fatura cancelada deste mês volta, com os dados novos.' : ''}</span></div>`;
}

function mostrarChave(r, chave, nova) {
  const fom = sisDe(r).codigo === 'fomito';
  abrir(`${cab(nova ? `${maiuscula(sisDe(r).cliente_um)} cadastrado` : 'Chave nova gerada', esc(r.nome))}
  <p style="margin:8px 0">Esta é a chave que liga o sistema deste cliente ao Controle. <b>Ela só aparece agora</b>: copie e guarde.</p>
  <div class="chave" id="chaveTxt">${esc(chave)}</div>
  <button class="btn pri" id="copiarChave" style="margin-top:10px">${svg('copiar')}Copiar a chave</button>
  ${fom ? `<p style="margin:16px 0 4px"><b>Onde colar</b>, no painel do restaurante:</p>
  <ol class="passos"><li>Entre como administrador e abra <b>Configurações</b>.</li><li>Na aba <b>Financeiro</b>, cole a chave.</li><li>Toque em <b>Conectar</b>. A mensalidade aparece no menu dele na hora.</li></ol>`
    : `<p class="suave" style="margin-top:14px">Quem cuida do ${esc(sisDe(r).nome)} põe esta chave na configuração dele. Com ela, o sistema mostra as faturas ao cliente e recebe os comprovantes.</p>`}
  ${nova ? '' : `<div class="aviso vm">${svg('alerta')}<span>Se havia uma chave antiga, ela já parou de funcionar. ${fom ? 'Cole a nova no painel do restaurante. Se ele foi ligado direto no servidor, como o 3 Irmãos, a troca é lá.' : 'Troque na configuração do sistema do cliente.'}</span></div>`}
  <div class="pe"><button class="btn" data-fechar>Já copiei</button></div>`);
}
function zoom(id) { const f = acharF(id); abrir(`${cab('Comprovante', esc(f.r.nome) + ' · ' + nomeRef(f.referencia))}<div class="zoom" style="max-width:620px;margin:10px auto 0">${f.comprovante_tipo === 'application/pdf' ? `<a class="btn" href="/api/faturas/${f.id}/comprovante" target="_blank" rel="noopener">Abrir o PDF</a>` : `<img src="/api/faturas/${f.id}/comprovante" alt="Comprovante">`}</div>`, true); }
const MOTIVOS = ['A imagem está ilegível ou cortada', 'O valor é diferente da mensalidade', 'O comprovante é de outro mês', 'O pagamento não caiu na nossa conta'];
const MOTIVOS_CANC = ['Lançada por engano', 'O cliente parou de usar o sistema', 'Mês dado de cortesia', 'O valor foi combinado de outro jeito'];
const escolhas = (lista, txtOutro) => `<div class="motivos">${lista.map((m, i) => `<label><input type="radio" name="mot" value="${esc(m)}" ${i === 0 ? 'checked' : ''}>${m}</label>`).join('')}<label><input type="radio" name="mot" value="outro">Outro motivo</label></div>
  <textarea class="campo" id="motOutro" style="min-height:70px;margin-top:8px;display:none" placeholder="${txtOutro}"></textarea>`;
function motivoEscolhido() { const m = J.querySelector('[name=mot]:checked').value; return m === 'outro' ? $('#motOutro').value.trim() : m; }
function recusar(id) {
  const f = acharF(id);
  abrir(`${cab('Recusar comprovante', esc(f.r.nome) + ' · ' + nomeRef(f.referencia))}
  <p class="suave" style="margin:6px 0 0">A fatura volta para ${f.vencimento < D.hoje ? 'Vencida' : 'Em aberto'} e o cliente vê o motivo no painel, para mandar outro comprovante.</p>
  ${escolhas(MOTIVOS, 'Escreva o motivo para o cliente')}
  <div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn nao" id="confRec" data-id="${f.id}">Recusar comprovante</button></div>`);
}
/* Marcar como paga por vocês (17/12): o cliente pagou e esqueceu de mandar o comprovante */
function marcarPaga(id) {
  const f = acharF(id);
  abrir(`${cab('Marcar como paga', esc(f.r.nome) + ' · ' + nomeRef(f.referencia) + ' · ' + brl(f.valor))}
  <div class="aviso am" style="margin-top:8px">${svg('alerta')}<span>Use quando o cliente pagou e não mandou o comprovante por aqui. Confira antes no extrato do banco se o dinheiro caiu.</span></div>
  <div class="campos" style="margin-top:14px">
   <div class="inteiro"><label class="rot" for="mpArq">Comprovante (obrigatório)</label><input class="campo" type="file" id="mpArq" accept="image/jpeg,image/png,image/webp,application/pdf">
    <small class="fraco">Foto (JPG, PNG) ou PDF, até 8 MB.</small></div>
   <div><label class="rot" for="mpData">Data em que o pagamento caiu</label><input class="campo" type="date" id="mpData" value="${D.hoje}" max="${D.hoje}"></div>
   <div><label class="rot" for="mpNota">Anotação (só vocês veem)</label><input class="campo" id="mpNota" maxlength="300" placeholder="Ex.: Pix caiu e ele esqueceu de mandar"></div></div>
  <div class="erro" id="mpErro"></div>
  <div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn ok" id="confPagar" data-id="${f.id}">${svg('ok', 2.4)}Marcar como paga</button></div>`);
}
const lerArquivo = (arq) => new Promise((ok, falha) => { const l = new FileReader(); l.onload = () => ok(l.result); l.onerror = () => falha(new Error('Não deu para ler o arquivo.')); l.readAsDataURL(arq); });
const MOTIVOS_CANC_PAGA = ['Pagamento de teste', 'Marcada como paga por engano', 'O dinheiro foi devolvido ao cliente'];
function cancelarFat(id) {
  const f = acharF(id), paga = f.situacao === 'paga';
  abrir(`${cab(paga ? 'Cancelar fatura paga' : 'Cancelar fatura', esc(f.r.nome) + ' · ' + nomeRef(f.referencia) + ' · ' + brl(f.valor))}
  ${paga ? `<div class="aviso vm" style="margin-top:8px">${svg('alerta')}<span>Esta fatura está <b>paga</b>. Cancelando, os ${brl(f.valor)} saem do total recebido, o cliente deixa de ver a fatura e a cobrança automática não cria outra deste mês. Use para pagamento de teste ou lançado por engano.</span></div>`
    : `<p class="suave" style="margin:6px 0 0">O cliente deixa de ver a fatura e a cobrança automática não cria outra deste mês. Se precisar, dá para lançar o mês de novo à mão.</p>`}
  ${escolhas(paga ? MOTIVOS_CANC_PAGA : MOTIVOS_CANC, 'Escreva o motivo (só vocês veem)')}
  ${paga ? `<label class="rot" for="cfSenha" style="margin-top:12px">Sua senha (a de entrar no Controle)</label><input class="campo" type="password" id="cfSenha" autocomplete="current-password">` : ''}
  <div class="erro" id="cfErro"></div>
  <div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn nao" id="confCanc" data-id="${f.id}">Cancelar fatura</button></div>`);
}
const MOTIVOS_REST = ['Parou de usar o sistema', 'Fechou as portas', 'Trocou de sistema', 'Não pagou as mensalidades'];
function cancelarRest(id) {
  const r = acharR(id), s = resumo(r);
  const aVencer = s.abe, vencidas = s.venc;
  abrir(`${cab('Cancelar cliente', esc(r.nome))}
  <p class="suave" style="margin:6px 0 0">Ele sai dos ativos, vai para Cancelados e <b>não gera mais faturas</b>. Nada é apagado: dá para reativar depois.${r.externo_id && !r.suspenso_em ? ` Cancelar a cobrança não fecha o acesso dele ao ${esc(sisDe(r).nome)}: para isso, use Suspender acesso.` : ''}</p>
  <div class="dados" style="margin:14px 0 4px">
   <div><span>Continua guardado</span><b>${brl(s.recebido)}</b><small>${plural(s.pagas.length, 'mensalidade paga', 'mensalidades pagas')}${s.ana.length ? ' · ' + s.ana.length + ' em análise' : ''}</small></div>
   <div><span>Cancelada junto</span><b>${aVencer.length ? brl(aVencer.reduce((t, f) => t + f.valor, 0)) : 'Nada'}</b><small>${aVencer.length ? plural(aVencer.length, 'fatura que ainda não venceu', 'faturas que ainda não venceram') : 'nenhuma fatura a vencer'}</small></div>
  </div>
  ${vencidas.length ? `<div class="motivos" style="margin-top:10px"><label><input type="checkbox" id="crVenc">Cancelar também ${vencidas.length === 1 ? 'a fatura vencida' : 'as ' + vencidas.length + ' faturas vencidas'} (${brl(vencidas.reduce((t, f) => t + f.valor, 0))}). Se não marcar, ${vencidas.length === 1 ? 'ela continua' : 'elas continuam'} para receber.</label></div>` : ''}
  <label class="rot" style="margin-top:14px">Motivo</label>
  ${escolhas(MOTIVOS_REST, 'Escreva o motivo (só vocês veem)')}
  <div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn nao" id="confCancRest" data-id="${r.id}">Cancelar cliente</button></div>`);
}
function reativarRest(id) {
  const r = acharR(id);
  let m = D.hoje.slice(0, 7); if (vencDe(m, r) < D.hoje) m = proxRef(m);
  const ops = []; for (let i = 0; i < 12; i++) { ops.push(m); m = proxRef(m); }
  abrir(`${cab('Reativar cliente', esc(r.nome))}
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
  <div class="pe"><button class="btn" data-fechar>Cancelar</button>${link ? `<button class="btn pri" id="envLemb" data-id="${f.id}">${svg('conversa')}Abrir no WhatsApp</button>` : ''}</div>`);
}
function formRest(id) {
  const r = acharR(id);
  let m = r.inicio < D.hoje.slice(0, 7) ? r.inicio : antRef(antRef(antRef(D.hoje.slice(0, 7))));
  const ops = []; for (let i = 0; i < 10; i++) { ops.push(m); m = proxRef(m); }
  if (!ops.includes(r.inicio)) ops.unshift(r.inicio);
  abrir(`${cab('Editar cliente', esc(r.nome))}
  <div class="campos"><div><label class="rot" for="fNome">Nome</label><input class="campo" id="fNome" value="${esc(r.nome)}"></div>
  <div><label class="rot" for="fCid">Cidade</label><input class="campo" id="fCid" value="${esc(r.cidade)}" placeholder="Ex.: Bebedouro/SP"></div>
  <div><label class="rot" for="fResp">Responsável</label><input class="campo" id="fResp" value="${esc(r.responsavel)}"></div>
  <div><label class="rot" for="fZap">WhatsApp do responsável</label><input class="campo" id="fZap" value="${esc(r.whatsapp)}" inputmode="tel" placeholder="(17) 99999-9999"></div>
  <div><label class="rot" for="fVal">Mensalidade (valor normal)</label><input class="campo" id="fVal" inputmode="decimal" value="${dinheiro(r.valor)}"></div>
  <div><label class="rot" for="fIni">Primeira mensalidade</label><select class="campo" id="fIni">${ops.map((o) => `<option value="${o}" ${o === r.inicio ? 'selected' : ''}>${nomeRef(o)}</option>`).join('')}</select></div>
  <div><label class="rot" for="fDia">Dia do vencimento</label><select class="campo" id="fDia"><option value="" ${r.dia_vencimento ? '' : 'selected'}>Todo dia ${D.regras.dia_vencimento} (padrão)</option>${Array.from({ length: 28 }, (_, i) => i + 1).map((d) => `<option value="${d}" ${d === r.dia_vencimento ? 'selected' : ''}>Todo dia ${d}</option>`).join('')}</select></div>
  <div class="inteiro oculto" id="fDiaTxt"></div>
  <div><label class="rot" for="fPromoVal">Promoção: valor nos primeiros meses</label><input class="campo" id="fPromoVal" inputmode="decimal" placeholder="Sem promoção" value="${r.promo_valor > 0 ? dinheiro(r.promo_valor) : ''}"></div>
  <div><label class="rot" for="fPromoMes">Por quantos meses</label><select class="campo" id="fPromoMes">${[1, 2, 3, 4, 5, 6, 9, 12].map((n) => `<option value="${n}" ${n === (r.promo_meses || 3) ? 'selected' : ''}>${n === 1 ? 'Só o primeiro mês' : 'Os ' + n + ' primeiros meses'}</option>`).join('')}</select></div></div>
  <div class="aviso rx" id="fPromoTxt" style="display:none"></div>
  <p class="fraco" style="margin:12px 0 0">Mudar o valor ou a promoção muda as faturas automáticas em aberto e as próximas. As pagas, as em análise e as lançadas à mão ficam como estão. Mudar o dia do vencimento vale só para as faturas novas.</p>
  <div class="erro" id="fErro"></div>
  <div class="pe"><button class="btn" data-fechar>Cancelar</button><button class="btn pri" id="salvarRest" data-id="${id}">Salvar</button></div>`);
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
  const b = e.target.closest('[data-ir],[data-filtro],[data-siscli],[data-irclientes],[data-cli],[data-irgastos],[data-lancarnovo],[data-menu],[data-filtrof],[data-aba],[data-fat],[data-fgav],[data-conf],[data-csel],[data-ok],[data-rec],[data-zoom],[data-lemb],[data-editar],[data-chave],[data-lancar],[data-editfat],[data-cancfat],[data-pagar],#confPagar,[data-cancrest],[data-reatrest],#confCancRest,#confReat,#confRec,#confCanc,#envLemb,#salvarRest,#salvarFat,#salvarR,#copiarChave,#trocarSenha,#sair');
  if (!b || !D) return;
  const d = b.dataset;
  if (d.ir) { fechar(); fecharGaveta(); ir(d.ir); return; }
  if (d.filtro) { filtroCli = d.filtro; render(); return; }
  if (d.irclientes) { sisCli = d.irclientes; filtroCli = 'ativos'; ir('clientes'); return; }
  if (d.siscli) { sisCli = d.siscli; render(); return; }
  if (d.irgastos) { Gastos.filtrar(d.irgastos); ir('gastos'); return; }
  if (d.cli) { if (telaLarga()) { cliSel = +d.cli; render(); } else ir('r-' + d.cli); return; }
  if (d.lancarnovo != null) return Gastos.escolherLancamento();
  if (d.menu != null) return menuCelular();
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
  if (b.id === 'sair') return fazer(b, async () => { await api('/sair', {}); D = null; fecharGaveta(); telaEntrar(); });
  if (d.ok) return fazer(b, async () => {
    const f = acharF(d.ok); await api(`/faturas/${d.ok}/confirmar`, { data_pagamento: diaCaiu(f) }); delete caiu[d.ok]; fechar(); await carregar(); toast(`Pagamento confirmado. ${f.r.nome} já vê ${nomeRef(f.referencia)} como Paga.`);
  });
  if (d.chave) {
    if (!b.dataset.certeza) { b.dataset.certeza = '1'; b.textContent = 'Clique de novo para confirmar'; b.classList.add('nao'); return; }
    return fazer(b, async () => { const r = acharR(d.chave); const j = await api(`/restaurantes/${d.chave}/chave`, {}); await carregar(); mostrarChave(r, j.chave, false); });
  }
  if (b.id === 'copiarChave') { navigator.clipboard?.writeText($('#chaveTxt').textContent).then(() => toast('Chave copiada.'), () => toast('Não deu para copiar. Selecione e copie à mão.')); return; }
  if (b.id === 'confRec') {
    const mot = motivoEscolhido(); if (!mot) { $('#motOutro').focus(); return; }
    return fazer(b, async () => { await api(`/faturas/${d.id}/recusar`, { motivo: mot }); fechar(); await carregar(); toast('Comprovante recusado. O cliente vê o motivo e pode mandar outro.'); });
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
      fechar(); await carregar(); toast(senha ? 'Fatura paga cancelada. Saiu do total recebido e o cliente não vê mais.' : 'Fatura cancelada. O cliente não vê mais.');
    });
  }
  if (b.id === 'confCancRest') {
    const mot = motivoEscolhido(); if (!mot) { $('#motOutro').focus(); return; }
    return fazer(b, async () => { const j = await api(`/restaurantes/${d.id}/cancelar`, { motivo: mot, cancelar_vencidas: !!$('#crVenc')?.checked }); fechar(); await carregar(); toast('Cliente cancelado. Não gera mais faturas' + (j.faturas_canceladas ? ` (${plural(j.faturas_canceladas, 'fatura cancelada', 'faturas canceladas')} junto).` : '.')); });
  }
  if (b.id === 'confReat') {
    return fazer(b, async () => { try { await api(`/restaurantes/${d.id}/reativar`, { desde: $('#raDesde').value }); fechar(); await carregar(); toast('Cliente reativado.'); } catch (err) { $('#raErro').textContent = err.message; } });
  }
  if (b.id === 'envLemb') {
    const f = acharF(d.id), janela = window.open(linkZap(f.r, f), '_blank', 'noopener');
    return fazer(b, async () => { await api(`/faturas/${d.id}/lembrete`, {}); fechar(); await carregar(); toast(janela === null ? 'Lembrete anotado.' : 'WhatsApp aberto e lembrete anotado.'); });
  }
  if (b.id === 'salvarFat') {
    const corpo = { valor: num($('#ffVal').value), vencimento: $('#ffVenc').value, nota: $('#ffNota').value.trim() };
    if (!(corpo.valor > 0)) { $('#ffErro').textContent = 'Confira o valor. Exemplo: 200,00'; $('#ffVal').focus(); return; }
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
    if (!(corpo.valor > 0)) { $('#fErro').textContent = 'Confira a mensalidade. Exemplo: 200,00'; $('#fVal').focus(); return; }
    if (Number.isNaN(corpo.promo_valor)) { $('#fErro').textContent = 'Confira o valor da promoção, ou deixe vazio. Exemplo: 100,00'; $('#fPromoVal').focus(); return; }
    return fazer(b, async () => {
      try {
        await api(`/restaurantes/${d.id}`, corpo, 'PUT'); fechar(); await carregar(); toast('Dados salvos.');
      } catch (err) { $('#fErro').textContent = err.message; }
    });
  }
  if (b.id === 'salvarR') {
    const corpo = { dia_vencimento: +$('#aDia').value, dias_fatura: +$('#aFat').value, dias_aviso: +$('#aAvi').value, lembrete_depois: +$('#aDep').value, lembrete_cada: +$('#aCada').value, lembrete_max: +$('#aMax').value, pix_tipo: $('#aPixT').value, pix_chave: $('#aPix').value.trim(), pix_nome: $('#aConta').value.trim(), senha: $('#aPixSenha').value };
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
document.addEventListener('change', (e) => { if (e.target.id === 'aPixT') mostrarSenhaPix(); if (e.target.dataset?.caiu) caiu[e.target.dataset.caiu] = e.target.value; });
document.addEventListener('input', (e) => {
  if (e.target.id === 'busca') { busca = e.target.value; const p = e.target.selectionStart; render(); const n = $('#busca'); n.focus(); n.setSelectionRange(p, p); }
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
  box.innerHTML = `<div class="aviso az">${svg('cal')}<span>${ficam.length ? `As faturas que já apareceram continuam com a data delas (${ficam.map((f) => nomeRef(f.referencia) + ' vence ' + br(f.vencimento)).join('; ')}). ` : ''}${p ? `A próxima, de <b>${nomeRef(p.ref)}</b>, já vem para <b>${br(vencDe(p.ref, novo))}</b> e aparece em ${br(p.em)} (${D.regras.dias_fatura} dias antes).` : ''}</span></div>`;
  box.classList.remove('oculto');
}
/* Trocar o Pix pede a senha: o campo aparece assim que muda algo do Pix */
function mostrarSenhaPix() {
  const rg = D.regras, box = $('#aPixSenhaBox'); if (!box) return;
  const mudou = $('#aPixT').value !== rg.pix_tipo || $('#aPix').value.trim() !== rg.pix_chave || $('#aConta').value.trim() !== rg.pix_nome;
  box.classList.toggle('oculto', !mudou);
}
/* Linhas das tabelas também abrem pelo teclado */
document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || (e.key === ' ' && e.target.matches?.('g.no'))) && e.target.matches?.('tr.clic, article.clic, g.no')) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); } });

/* ---------- montagem ---------- */
const MENU = [ // rota, nome, ícone
  ['geral', 'Início', 'geral'], ['clientes', 'Clientes', 'clientes'], ['cobranca', 'Cobrança', 'comp'], ['gastos', 'Dinheiro', 'dinheiro'],
];
const MENU_PE = [['sistemas', 'Sistemas', 'sistemas'], ['ajustes', 'Regras', 'regras']]; // embaixo no menu; no celular, dentro de "Mais opções"
const LOGO = 'img/neorq-fundo-escuro.svg';
const esperando = () => ({ comprovantes: todas().filter((f) => f.situacao === 'em_analise').length, lembretes: todas().filter(lembrarHoje).length });
const parado = window.matchMedia('(prefers-reduced-motion: reduce)');
let vista = ''; // tela e mês mostrados por último: os movimentos de entrada só acontecem quando muda, nunca na atualização sozinha

/** Os números grandes sobem até o valor */
function contar() {
  document.querySelectorAll('[data-conta]').forEach((el) => {
    const fim = +el.dataset.conta, t0 = performance.now(), dura = 650;
    const passo = (t) => { if (!el.isConnected) return; const k = Math.min(1, (t - t0) / dura); el.textContent = brl(fim * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(passo); };
    requestAnimationFrame(passo);
  });
}

function render() {
  if (!D) return;
  const qtd = esperando(), cli = rota.startsWith('r-') ? acharR(rota.slice(2)) : null; qtd.cobranca = qtd.comprovantes + qtd.lembretes;
  if (rota.startsWith('r-') && !cli) rota = 'clientes';
  const agora = rota + (['geral', 'gastos'].includes(rota) ? Gastos.mesAberto().ref : ''), entrar = agora !== vista && !parado.matches; vista = agora;
  const ativo = cli || rota === 'novo' ? 'clientes' : ['comprovantes', 'lembretes'].includes(rota) ? 'cobranca' : rota, t = cli ? T.rest(cli) : T[rota](entrar);
  const nav = ([k, n, ic]) => `<button class="nav ${ativo === k ? 'ativo' : ''}" data-ir="${k}" ${ativo === k ? 'aria-current="page"' : ''}>${svg(ic)}${n}${qtd[k] ? `<span class="qtd">${qtd[k]}</span>` : ''}</button>`;
  const aba = ([k, n, ic]) => `<button data-ir="${k}" class="${ativo === k ? 'ativo' : ''}" ${ativo === k ? 'aria-current="page"' : ''}>${svg(ic)}${n}${qtd[k] ? `<i>${qtd[k]}</i>` : ''}</button>`;
  /* o que está sendo digitado na busca não pode perder o lugar quando a tela se refaz */
  const foco = document.activeElement?.id === 'busca' ? $('#busca').selectionStart : null;
  $('#raiz').innerHTML = `<div class="app t-${rota.startsWith('r-') ? 'ficha' : rota}${entrar ? ' entra' : ''}"><nav class="lado" aria-label="Menu"><a class="lado__logo" href="#geral"><img src="${LOGO}" alt="neorq"><b>Controle</b></a>${MENU.map(nav).join('')}
    <div class="lado__pe">${MENU_PE.map(nav).join('')}<div class="lado__eu"><span>${esc(D.eu[0])}</span><div><b>${esc(D.eu)}</b><button id="sair">Sair</button></div></div></div></nav>
   <main><div class="palco"><header class="topo"><div class="topo__tit">${t.voltar ? `<button class="topo__voltar" data-ir="${t.voltar[0]}">${svg('volta')}${t.voltar[1]}</button>` : ''}<h1>${t.tit}</h1>${t.sub ? `<p>${t.sub}</p>` : ''}</div>
     <div class="topo__dir"><button class="btn-busca" data-buscar aria-label="Buscar">${svg('busca')}<span>Buscar cliente, tela ou ação</span><kbd>Ctrl K</kbd></button>${t.dir || ''}<button class="topo__menu so-cel" data-menu aria-label="Mais opções">${svg('menu')}</button></div></header>${t.palco || ''}</div>
    <div class="folha">${t.corpo}</div></main>
   <nav class="barra-cel" aria-label="Menu">${MENU.slice(0, 2).map(aba).join('')}<button class="barra-cel__mais" data-lancarnovo aria-label="Lançar">${svg('mais', 2.4)}</button>${MENU.slice(2).map(aba).join('')}</nav></div>`;
  if (foco != null) { const b = $('#busca'); if (b) { b.focus(); b.setSelectionRange(foco, foco); } }
  /* no celular as abas rolam de lado: a aberta fica à vista */
  document.querySelectorAll('.abas').forEach((x) => { const a = x.querySelector('.ativo'); if (a) x.scrollLeft = a.offsetLeft - x.offsetLeft - 40; });
  if (entrar) contar();
  if (rota === 'novo') Sistemas.aoAbrirNovo();
  marcarAba();
}
/* No celular, o que não cabe na barra de baixo */
function menuCelular() {
  abrir(`${cab(esc(D.eu))}<div class="menu-cel">${MENU_PE.map(([k, n, ic]) => `<button data-ir="${k}">${svg(ic)}${n}</button>`).join('')}<button id="sair">${svg('sair')}Sair</button></div>`);
}
const rotaOk = (h) => (Object.hasOwn(T, h) && h !== 'rest') || /^r-\d+$/.test(h);
function aplicarRota() {
  let h = location.hash.slice(1); if (h === 'restaurantes') h = 'clientes'; // endereço antigo
  const nova = rotaOk(h) ? h : 'geral';
  if (nova !== rota) { if (nova.startsWith('r-')) { aba = 'faturas'; filtroF = 'todas'; } if (nova !== 'novo') Sistemas.esquecerNovo(); window.scrollTo(0, 0); }
  rota = nova;
  render();
}

function telaEntrar() {
  fechar(); fecharGaveta();
  $('#raiz').innerHTML = `<div class="entrar"><div class="entrar__marca" aria-hidden="true"><svg viewBox="806 34 209 260"><g fill="none" stroke="#fff"><ellipse stroke-width="51" cx="909" cy="131" rx="77" ry="71.5"/><path stroke-width="54" d="M988 42V236"/></g><rect x="961" y="208" width="54" height="86" rx="27" fill="#201D28"/></svg></div><form id="fEntrar"><img src="${LOGO}" alt="neorq"><div class="entrar__sub">Controle</div>
   <label for="eNome">Nome</label><input class="campo" id="eNome" autocomplete="username" autocapitalize="words" required>
   <label for="eSenha">Senha</label><div class="olho"><input class="campo" type="password" id="eSenha" autocomplete="current-password" required><button type="button" id="verSenha" aria-label="Mostrar a senha" aria-pressed="false">${svg('olho')}</button></div>
   <div class="erro" id="eErro" role="alert"></div><button class="btn pri">Entrar</button>
   <p class="entrar__pe">Depois de 5 senhas erradas, o acesso trava por 15 minutos.</p></form></div>`;
  $('#eNome').focus();
  $('#verSenha').addEventListener('click', (e) => { const c = $('#eSenha'), ver = c.type === 'password'; c.type = ver ? 'text' : 'password'; e.currentTarget.setAttribute('aria-pressed', ver); c.focus(); });
  $('#fEntrar').addEventListener('submit', (e) => {
    e.preventDefault();
    fazer(e.submitter, async () => {
      try { await api('/entrar', { nome: $('#eNome').value, senha: $('#eSenha').value }); await carregar(); }
      catch (err) { const x = $('#eErro'); if (x) x.textContent = err.message; else throw err; }
    });
  });
}

/* ---------- atualiza sozinho (17/12) ----------
   A cada 20 segundos (e ao voltar para a aba) busca as novidades. Não atualiza com uma janela aberta, enquanto alguém digita
   nem nas telas de preencher (Novo cliente e Regras), para não apagar o que está sendo escrito.
   Comprovante novo: aviso na tela e o número na aba do navegador. */
const TITULO = document.title;
const emAnalise = () => new Set(todas().filter((f) => f.situacao === 'em_analise').map((f) => f.id));
function marcarAba() { const n = D ? emAnalise().size : 0; document.title = n ? `(${n}) ${TITULO}` : TITULO; }
let atualizando = false;
async function atualizarSozinho() {
  const ocupado = () => !D || document.hidden || FJ.classList.contains('on') || ['ajustes', 'novo'].includes(rota) || (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && document.activeElement.value);
  if (atualizando || ocupado()) return;
  atualizando = true;
  try {
    const antes = emAnalise(), velho = JSON.stringify(D), novo = await api('/tudo');
    if (JSON.stringify(novo) === velho || ocupado()) return; // começou a preencher enquanto a resposta vinha: fica para a próxima
    const y = window.scrollY;
    D = novo; render(); window.scrollTo(0, y);
    reabrirGaveta();
    const chegou = todas().filter((f) => f.situacao === 'em_analise' && !antes.has(f.id));
    if (chegou.length === 1) toast(`Chegou o comprovante de ${chegou[0].r.nome} (${nomeRef(chegou[0].referencia)}). Está em Cobrança.`, 8000);
    else if (chegou.length > 1) toast(`Chegaram ${chegou.length} comprovantes novos. Estão em Cobrança.`, 8000);
  } catch { /* sem internet ou fora do ar: tenta de novo na próxima */ } finally { atualizando = false; marcarAba(); }
}
setInterval(atualizarSozinho, 20000);
/* o desenho do Início muda de formato entre computador e celular */
window.matchMedia('(max-width: 860px)').addEventListener('change', () => { if (['geral', 'gastos'].includes(rota)) render(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) atualizarSozinho(); });

/* Ganhos e gastos (gastos.js) e Novo cliente, Sistemas e ligação (sistemas.js) */
const ferramentas = { $, esc, brl, br, dia, svg, marca, av, seg, pilula, nomeRef, mesDeAno, curtoRef, proxRef, antRef, vencDe, dinheiro, num, plural, quantos, maiuscula, nomeS, acharS, acharR, sisDe, textoPromo, mensagem, api, carregar, fazer, toast, ir, abrir, fechar, cab, gaveta, fecharGaveta, render, lerArquivo, mostrarChave, lancarFatura: () => formFatura(rota.startsWith('r-') ? +rota.slice(2) : 0), dados: () => D, rota: () => rota,
  /* para o Início */ dias, todas, atividade: (n) => linhaTempo(eventos(todasMesmo(), true).filter((e) => !e.auto).slice(0, n), 'Nada aconteceu ainda.'), faltasAnotar: () => Gastos.faltas().length, mesAberto: () => Gastos.mesAberto(), faixaMeses: (r) => Inicio.meses(r) };
const Gastos = window.telaGastos(ferramentas), Sistemas = window.telaSistemas(ferramentas), Inicio = window.telaInicio(ferramentas);
window.buscaRapida(ferramentas);
T.geral = Inicio.tela; T.gastos = Gastos.tela; T.novo = Sistemas.novo; T.sistemas = Sistemas.tela;

window.addEventListener('hashchange', () => { if (D) { fechar(); fecharGaveta(); aplicarRota(); } });
{ const h = location.hash.slice(1); if (rotaOk(h)) rota = h; }
carregar().catch(() => { if (!D) telaEntrar(); });
}
