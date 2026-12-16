/* Tela do controle de mensalidades (Miguel e Lucas).
   Pega tudo de /api/tudo e monta as telas: Visão geral, Restaurantes, Conferir comprovantes, Lembretes e Regras. */
{
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];
const CORES = ['#4B2B8F', '#C26800', '#0F766E', '#1D63C9', '#B91C1C', '#7A62B8', '#15803D', '#A16207'];
const brl = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const br = (s) => s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '';
const dia = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso)); // "AAAA-MM-DD" de uma data com hora
const hora = (iso) => new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const dias = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 864e5);
const nomeRef = (r) => MESES[+r.slice(5, 7) - 1] + '/' + r.slice(0, 4);
const proxRef = (r) => { let [y, m] = r.split('-').map(Number); m++; if (m > 12) { m = 1; y++; } return y + '-' + String(m).padStart(2, '0'); };
const antRef = (r) => { let [y, m] = r.split('-').map(Number); m--; if (!m) { m = 12; y--; } return y + '-' + String(m).padStart(2, '0'); };
const ini = (n) => n.split(' ').filter((w) => w && !['do', 'da', 'de', 'dos', 'das', 'e'].includes(w.toLowerCase())).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const cor = (r) => CORES[(r.id - 1) % CORES.length];
/* Promoção: nos primeiros N meses (da primeira mensalidade) paga o valor da promoção */
function fimPromo(r) { if (!(r.promo_meses > 0 && r.promo_valor > 0)) return null; let m = r.inicio; for (let i = 1; i < r.promo_meses; i++) m = proxRef(m); return m; }
const naPromo = (r) => { const f = fimPromo(r); return f && D.hoje.slice(0, 7) <= f; };
function textoPromo(valorNormal, promoValor, meses, inicio) {
  if (!(promoValor > 0 && meses > 0) || !inicio) return '';
  let fim = inicio; for (let i = 1; i < meses; i++) fim = proxRef(fim);
  return `${brl(promoValor)} ${meses === 1 ? 'em ' + nomeRef(inicio) : 'de ' + nomeRef(inicio) + ' a ' + nomeRef(fim)}, depois ${brl(valorNormal || 0)} por mês`;
}

let D = null;                 // dados do servidor
let tela = 'geral', filtro = 'todos', busca = '';

/* ---------- conversa com o servidor ---------- */
async function api(caminho, corpo, metodo) {
  const r = await fetch('/api' + caminho, {
    method: metodo || (corpo ? 'POST' : 'GET'),
    headers: corpo ? { 'Content-Type': 'application/json' } : {},
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && caminho !== '/entrar') { telaEntrar(); throw new Error('Entre de novo.'); }
  if (!r.ok) throw new Error(j.erro || 'Algo deu errado. Tente de novo.');
  return j;
}
async function carregar() { D = await api('/tudo'); render(); }

/* ---------- situações ---------- */
const SIT = {
  paga: { txt: 'Paga', cls: 'p-paga' }, em_analise: { txt: 'Em análise', cls: 'p-analise' },
  vencida: { txt: 'Vencida', cls: 'p-vencida' }, em_aberto: { txt: 'Em aberto', cls: 'p-aberto' },
};
function selo(f) {
  const s = SIT[f.situacao];
  let t = s.txt;
  if (f.situacao === 'vencida') { const a = dias(f.vencimento, D.hoje); t = 'Vencida há ' + a + (a === 1 ? ' dia' : ' dias'); }
  return `<span class="pill ${s.cls}">${esc(t)}</span>`;
}
function falta(f) {
  if (f.situacao !== 'em_aberto') return '';
  const d = dias(D.hoje, f.vencimento);
  return d <= D.regras.dias_aviso ? `<span class="vence">${d === 0 ? 'Vence hoje' : 'Vence em ' + d + (d === 1 ? ' dia' : ' dias')}</span>` : '';
}
const todas = () => D.restaurantes.flatMap((r) => r.faturas.map((f) => ({ ...f, r })));
function resumo(r) {
  const venc = r.faturas.filter((f) => f.situacao === 'vencida'), ana = r.faturas.filter((f) => f.situacao === 'em_analise'),
    abe = r.faturas.filter((f) => f.situacao === 'em_aberto');
  let st, txt, cls;
  if (!r.ativo) { st = 'desligado'; txt = 'Cobrança desligada'; cls = 'p-aberto'; }
  else if (venc.length) { st = 'vencida'; txt = venc.length > 1 ? venc.length + ' vencidas' : 'Vencida'; cls = 'p-vencida'; }
  else if (ana.length) { st = 'analise'; txt = 'Em análise'; cls = 'p-analise'; }
  else { st = 'dia'; txt = abe.length ? 'Em aberto' : 'Em dia'; cls = abe.length ? 'p-aberto' : 'p-dia'; }
  const devendo = [...venc, ...abe].reduce((s, f) => s + f.valor, 0);
  const aberta = [...r.faturas].find((f) => f.situacao !== 'paga');
  return { venc, ana, abe, st, txt, cls, devendo, prox: aberta ? aberta.vencimento : null };
}
/** Pelas regras, este lembrete já deveria sair hoje? (1 dia depois do vencimento, depois a cada X dias, no máximo N vezes) */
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
function linkZap(r, f) {
  let n = (r.whatsapp || '').replace(/\D/g, '');
  if (n.length === 10 || n.length === 11) n = '55' + n;
  return n ? `https://wa.me/${n}?text=${encodeURIComponent(mensagem(r, f))}` : null;
}

/* ---------- telas ---------- */
const T = {};
T.geral = () => {
  const ref = D.hoje.slice(0, 7);
  const doMes = todas().filter((f) => f.referencia === ref);
  const esperado = doMes.reduce((s, f) => s + f.valor, 0), recebido = doMes.filter((f) => f.situacao === 'paga').reduce((s, f) => s + f.valor, 0);
  const pend = todas().filter((f) => f.situacao === 'em_analise'), vencs = todas().filter((f) => f.situacao === 'vencida');
  const pc = esperado ? Math.round(recebido / esperado * 100) : 0;
  const ms = []; let m = ref; for (let i = 0; i < 6; i++) { ms.unshift(m); m = antRef(m); }
  const linhas = ms.map((rf) => {
    const fs = todas().filter((f) => f.referencia === rf), soma = (st) => fs.filter((f) => !st || f.situacao === st).reduce((s, f) => s + f.valor, 0);
    return { rf, tot: soma(), pg: soma('paga'), an: soma('em_analise'), ve: soma('vencida') };
  });
  const max = Math.max(...linhas.map((l) => l.tot), 1);
  const ativos = D.restaurantes.filter((r) => r.ativo);
  const precisa = [...pend, ...vencs];
  return `
  <div class="kpis">
   <div class="cartao kpi destaque"><span>Recebido em ${MESES[+ref.slice(5) - 1]}</span><b>${brl(recebido)}</b><small>de ${brl(esperado)} esperados · ${pc}%</small><div class="barra"><i style="width:${pc}%"></i></div></div>
   <div class="cartao kpi k-ver" data-ir="comprovantes"><span>Comprovantes para conferir</span><b style="color:var(--azul)">${pend.length}</b><small>${pend.length ? brl(pend.reduce((s, f) => s + f.valor, 0)) + ' esperando vocês' : 'Nada esperando'}</small></div>
   <div class="cartao kpi k-ver" data-ir="lembretes"><span>Mensalidades vencidas</span><b style="color:var(--vermelho-escuro)">${vencs.length}</b><small>${vencs.length ? brl(vencs.reduce((s, f) => s + f.valor, 0)) + ' em atraso' : 'Ninguém atrasado'}</small></div>
   <div class="cartao kpi k-ver" data-ir="restaurantes"><span>Restaurantes</span><b>${ativos.length}</b><small>${ativos.filter((r) => ['dia'].includes(resumo(r).st)).length} em dia</small></div>
  </div>
  <div class="grade2">
   <div class="cartao secao"><h2>Precisa de vocês agora</h2>
    ${precisa.length ? precisa.map((f) => `<div class="linha"><div class="ini" style="background:${cor(f.r)}">${esc(ini(f.r.nome))}</div><div class="info"><b>${esc(f.r.nome)}</b><span class="fraco">${nomeRef(f.referencia)} · ${brl(f.valor)} · ${f.situacao === 'em_analise' ? 'comprovante enviado em ' + br(dia(f.enviado_em)) : 'venceu em ' + br(f.vencimento)}</span></div>${selo(f)}${f.situacao === 'em_analise' ? `<button class="btn peq pri" data-conf="${f.id}">Conferir</button>` : `<button class="btn peq zap" data-lemb="${f.id}">Lembrar</button>`}</div>`).join('')
      : `<div class="vazio">${D.restaurantes.length ? 'Tudo certo por aqui. Nenhum comprovante esperando e ninguém atrasado.' : 'Nenhum restaurante cadastrado ainda. Comece em Restaurantes › Novo restaurante.'}</div>`}
   </div>
   <div class="cartao secao"><h2>Recebido por mês</h2>
    <div class="meses">${linhas.map((l) => `<div class="mes"><span>${nomeRef(l.rf).replace('/20', '/')}</span><div class="trilho" style="width:${l.tot / max * 100}%">${l.tot ? `<i style="width:${l.pg / l.tot * 100}%;background:var(--verde)"></i><i style="width:${l.an / l.tot * 100}%;background:var(--azul)"></i><i style="width:${l.ve / l.tot * 100}%;background:#F7C9C9"></i><i style="flex:1;background:var(--roxo-claro)"></i>` : ''}</div><span class="v">${brl(l.pg)}</span></div>`).join('')}</div>
    <div class="legenda"><span><i style="background:var(--verde)"></i>Pago</span><span><i style="background:var(--azul)"></i>Em análise</span><span><i style="background:#F7C9C9"></i>Vencido</span><span><i style="background:var(--roxo-claro)"></i>Ainda vai vencer</span></div>
   </div>
  </div>`;
};
T.restaurantes = () => {
  let lista = D.restaurantes.map((r) => ({ r, ...resumo(r) }));
  const ok = (t, k) => k === 'todos' || t.st === k;
  const cont = (k) => lista.filter((t) => ok(t, k)).length;
  const fil = lista.filter((t) => ok(t, filtro) && (!busca || (t.r.nome + ' ' + t.r.cidade + ' ' + t.r.responsavel).toLowerCase().includes(busca.toLowerCase())));
  const ch = [['todos', 'Todos'], ['dia', 'Em dia'], ['analise', 'Em análise'], ['vencida', 'Vencidos'], ['desligado', 'Desligados']].filter(([k]) => k !== 'desligado' || cont(k));
  return `<div class="ferr"><div class="chips">${ch.map(([k, n]) => `<button class="chip ${filtro === k ? 'ativo' : ''}" data-filtro="${k}">${n} (${cont(k)})</button>`).join('')}</div>
  <input class="busca" id="busca" placeholder="Buscar restaurante, cidade ou responsável" value="${esc(busca)}"><button class="btn pri" id="novo">+ Novo restaurante</button></div>
  <div class="cartao" style="overflow:hidden"><table class="stack"><thead><tr><th>Restaurante</th><th>Responsável</th><th class="num">Mensalidade</th><th>Situação</th><th>Próximo vencimento</th><th class="num">Em aberto</th></tr></thead><tbody>
  ${fil.map((t) => `<tr class="clicavel ${t.r.ativo ? '' : 'desligado'}" data-ver="${t.r.id}"><td><div class="nome"><div class="ini" style="background:${cor(t.r)}">${esc(ini(t.r.nome))}</div><div><b>${esc(t.r.nome)}</b><span class="fraco">${esc(t.r.cidade)}</span></div></div></td><td>${esc(t.r.responsavel)}<br><span class="fraco">${esc(t.r.whatsapp)}</span></td><td class="num">${naPromo(t.r) ? `${brl(t.r.promo_valor)}<br><span class="promo">promoção até ${nomeRef(fimPromo(t.r)).replace('/20', '/')}</span>` : brl(t.r.valor)}</td><td><span class="pill ${t.cls}">${esc(t.txt)}</span></td><td>${t.prox ? br(t.prox) : '<span class="fraco">—</span>'}</td><td class="num">${t.devendo ? `<b style="color:${t.venc.length ? 'var(--vermelho-escuro)' : 'inherit'}">${brl(t.devendo)}</b>` : '<span class="fraco">—</span>'}</td></tr>`).join('') || `<tr><td colspan="6" class="vazio">${D.restaurantes.length ? 'Nenhum restaurante aqui.' : 'Nenhum restaurante cadastrado ainda.'}</td></tr>`}
  </tbody></table></div>`;
};
const imagemComp = (f, alto) => f.comprovante_tipo === 'application/pdf'
  ? `<div class="img" style="height:${alto}px;cursor:default"><a class="btn" href="/api/faturas/${f.id}/comprovante" target="_blank" rel="noopener">Abrir o PDF do comprovante</a></div>`
  : `<div class="img" data-zoom="${f.id}" style="height:${alto}px" title="Clique para ampliar"><img src="/api/faturas/${f.id}/comprovante" alt="Comprovante enviado"></div>`;
T.comprovantes = () => {
  const pend = todas().filter((f) => f.situacao === 'em_analise').sort((a, b) => a.enviado_em < b.enviado_em ? -1 : 1);
  const feitos = [];
  todas().forEach((f) => {
    if (f.situacao === 'paga' && f.confirmado_em) feitos.push({ f, em: f.confirmado_em, por: f.confirmado_por, txt: 'Confirmado', cls: 'p-paga' });
    f.recusas.forEach((x) => feitos.push({ f, em: x.em, por: x.por, txt: 'Recusado: ' + x.motivo, cls: 'p-vencida' }));
  });
  feitos.sort((a, b) => a.em < b.em ? 1 : -1);
  return `<div class="fila">${pend.length ? pend.map((f) => {
    const ult = f.recusas.at(-1);
    const atras = dias(f.vencimento, dia(f.enviado_em));
    return `<div class="cartao comp">${imagemComp(f, 300)}
    <div style="display:flex;flex-direction:column"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><h3>${esc(f.r.nome)}</h3>${selo(f)}</div>
    <span class="suave">${esc(f.r.cidade)} · ${esc(f.r.responsavel)} · ${esc(f.r.whatsapp)}</span>
    <div class="dados"><div><span>Fatura</span><b>${nomeRef(f.referencia)}</b><div class="fraco">FOM-${f.referencia}</div></div><div><span>Valor da mensalidade</span><b>${brl(f.valor)}</b><div class="fraco">vence ${br(f.vencimento)}</div></div><div><span>Enviado pelo restaurante</span><b>${br(dia(f.enviado_em))} ${hora(f.enviado_em)}</b><div class="fraco">${f.data_pagamento ? 'diz que pagou em ' + br(f.data_pagamento) : ''}${atras > 0 ? ' · ' + atras + (atras === 1 ? ' dia' : ' dias') + ' depois do vencimento' : ''}</div></div></div>
    ${f.observacao ? `<div class="aviso am">Recado do restaurante: ${esc(f.observacao)}</div>` : ''}
    <div class="aviso az">Confira no extrato do banco se o valor caiu na conta antes de confirmar. Só depois disso o restaurante vê a fatura como Paga.</div>
    ${ult ? `<div class="aviso vm">Esta fatura já teve comprovante recusado: ${esc(ult.motivo)} (${br(dia(ult.em))}).</div>` : ''}
    <div class="acoes" style="margin-top:16px"><button class="btn ok" data-ok="${f.id}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 12l5 5 9-10"/></svg>Confirmar pagamento</button><button class="btn nao" data-rec="${f.id}">Recusar comprovante</button></div></div></div>`;
  }).join('') : '<div class="cartao vazio">Nenhum comprovante esperando. Quando um restaurante clicar em Já paguei e anexar o comprovante, ele aparece aqui.</div>'}</div>
  ${feitos.length ? `<div class="cartao secao" style="margin-top:20px"><h2>Já conferidos</h2><table class="stack"><thead><tr><th>Quando</th><th>Restaurante</th><th>Fatura</th><th>Resultado</th><th>Quem conferiu</th></tr></thead><tbody>${feitos.slice(0, 10).map((x) => `<tr><td>${br(dia(x.em))}</td><td>${esc(x.f.r.nome)}</td><td>${nomeRef(x.f.referencia)}</td><td><span class="pill ${x.cls}" style="white-space:normal">${esc(x.txt)}</span></td><td>${esc(x.por)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
};
T.lembretes = () => {
  const vencs = todas().filter((f) => f.situacao === 'vencida').sort((a, b) => a.vencimento < b.vencimento ? -1 : 1);
  const hoje = vencs.filter(lembrarHoje);
  const hist = todas().flatMap((f) => f.lembretes.map((l) => ({ f, ...l }))).sort((a, b) => a.em < b.em ? 1 : -1);
  const rg = D.regras;
  return `<div class="grade2"><div class="cartao secao"><h2>Mensalidades vencidas</h2>
  ${hoje.length ? `<div class="aviso am" style="margin:0 0 8px">Pelas regras, ${hoje.length === 1 ? '1 lembrete deve' : hoje.length + ' lembretes devem'} sair hoje (marcados com "Lembrar hoje").</div>` : ''}
  ${vencs.length ? vencs.map((f) => { const ult = f.lembretes.at(-1); return `<div class="linha"><div class="ini" style="background:${cor(f.r)}">${esc(ini(f.r.nome))}</div><div class="info"><b>${esc(f.r.nome)} · ${nomeRef(f.referencia)}</b><span class="fraco">${brl(f.valor)} · venceu em ${br(f.vencimento)} · ${ult ? 'último lembrete ' + br(dia(ult.em)) + ' por ' + esc(ult.por) + ` (${f.lembretes.length} de ${rg.lembrete_max})` : 'nenhum lembrete ainda'}</span></div>${lembrarHoje(f) ? '<span class="hojeLembrar">Lembrar hoje</span>' : ''}${selo(f)}<button class="btn peq zap" data-lemb="${f.id}">Lembrar</button></div>`; }).join('') : '<div class="vazio">Ninguém com mensalidade vencida.</div>'}
  </div>
  <div class="cartao secao"><h2>Como funciona</h2>
   <div class="regra"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg><div><b>Quando lembrar</b><div class="fraco">${rg.lembrete_depois} dia${rg.lembrete_depois === 1 ? '' : 's'} depois do vencimento e depois a cada ${rg.lembrete_cada} dias, no máximo ${rg.lembrete_max} vezes por fatura. Para quando o restaurante enviar o comprovante.</div></div></div>
   <p class="fraco" style="margin:10px 0 0">Clicar em Lembrar abre o WhatsApp de vocês com a mensagem pronta para o responsável do restaurante. O texto e os dias ficam em Regras da cobrança.</p>
   <h2 style="margin-top:22px">Últimos lembretes</h2>
   ${hist.length ? `<ul class="hist">${hist.slice(0, 12).map((h) => `<li><b>${br(dia(h.em))}</b> · ${esc(h.f.r.nome)} · ${nomeRef(h.f.referencia)} · <span class="suave">por ${esc(h.por)}</span></li>`).join('')}</ul>` : '<p class="fraco">Nenhum ainda.</p>'}
  </div></div>`;
};
T.ajustes = () => {
  const rg = D.regras;
  const sel = (id, lista, atual, txt) => `<select class="campo" id="${id}">${lista.map((d) => `<option value="${d}" ${d === atual ? 'selected' : ''}>${txt(d)}</option>`).join('')}</select>`;
  const com = (l, v) => l.includes(v) ? l : [...l, v].sort((a, b) => a - b);
  return `<div class="grade2"><div class="cartao secao"><h2>Datas, valor e Pix</h2>
  <div class="campos2"><div><label class="rot" for="aDia">Dia do vencimento</label>${sel('aDia', com([1, 5, 10, 15, 20], rg.dia_vencimento), rg.dia_vencimento, (d) => 'Todo dia ' + d)}</div>
  <div><label class="rot" for="aValor">Mensalidade padrão (novos restaurantes)</label><input class="campo" id="aValor" inputmode="decimal" value="${rg.valor_padrao.toFixed(2).replace('.', ',')}"></div>
  <div><label class="rot" for="aFat">Fatura aparece no painel do restaurante</label>${sel('aFat', com([10, 15, 20, 30], rg.dias_fatura), rg.dias_fatura, (d) => d + ' dias antes do vencimento')}</div>
  <div><label class="rot" for="aAvi">Aviso ao entrar no painel</label>${sel('aAvi', com([5, 7, 10, 15], rg.dias_aviso), rg.dias_aviso, (d) => d + ' dias antes, até pagar')}</div>
  <div><label class="rot" for="aDep">Primeiro lembrete</label>${sel('aDep', com([1, 2, 3, 5], rg.lembrete_depois), rg.lembrete_depois, (d) => d + (d === 1 ? ' dia' : ' dias') + ' depois do vencimento')}</div>
  <div><label class="rot" for="aCada">Depois, repete a cada</label>${sel('aCada', com([1, 2, 3, 5, 7], rg.lembrete_cada), rg.lembrete_cada, (d) => d + (d === 1 ? ' dia' : ' dias'))}</div>
  <div><label class="rot" for="aMax">No máximo</label>${sel('aMax', com([1, 2, 3, 4, 6], rg.lembrete_max), rg.lembrete_max, (d) => d + (d === 1 ? ' vez' : ' vezes') + ' por fatura')}</div>
  <div><label class="rot" for="aPixT">Tipo da chave Pix</label>${sel('aPixT', ['Telefone', 'CPF', 'CNPJ', 'E-mail', 'Chave aleatória'].includes(rg.pix_tipo) ? ['Telefone', 'CPF', 'CNPJ', 'E-mail', 'Chave aleatória'] : ['Telefone', 'CPF', 'CNPJ', 'E-mail', 'Chave aleatória', rg.pix_tipo], rg.pix_tipo, (d) => d)}</div>
  <div><label class="rot" for="aPix">Chave Pix</label><input class="campo" id="aPix" value="${esc(rg.pix_chave)}" placeholder="Ex.: (17) 99999-9999"></div>
  <div><label class="rot" for="aConta">Nome da conta</label><input class="campo" id="aConta" value="${esc(rg.pix_nome)}"></div></div>
  <p class="fraco" style="margin:6px 0 0">A chave Pix e o nome da conta são o que o restaurante vê ao clicar em Pagar.</p>
  <div class="aviso am" style="margin-top:14px">Sem juros e sem multa por enquanto. Quando passar do vencimento, a fatura só fica marcada como Vencida. Mudar o dia do vencimento vale para as faturas novas.</div>
  <div class="pe" style="justify-content:flex-start;margin-top:14px"><button class="btn pri" id="salvarR">Salvar regras</button></div></div>
  <div><div class="cartao secao"><h2>Texto do lembrete</h2>
  <label class="rot" for="aTexto">Mensagem que vai no WhatsApp do responsável</label><textarea class="campo" id="aTexto">${esc(rg.texto_lembrete)}</textarea>
  <div class="etiquetas"><span class="fraco">Clique para pôr no texto:</span>${['responsavel', 'restaurante', 'mes', 'valor', 'vencimento'].map((e) => `<code data-tag="{${e}}">{${e}}</code>`).join('')}</div>
  <label class="rot">Como chega (exemplo)</label><div class="zapbolha" id="previa"></div></div>
  <div class="cartao secao" style="margin-top:18px"><h2>Minha senha</h2>
  <div class="campos2"><div><label class="rot" for="sAtual">Senha atual</label><input class="campo" type="password" id="sAtual" autocomplete="current-password"></div>
  <div><label class="rot" for="sNova">Senha nova</label><input class="campo" type="password" id="sNova" autocomplete="new-password"></div></div>
  <div class="pe" style="justify-content:flex-start;margin-top:14px"><button class="btn" id="trocarSenha">Trocar minha senha</button></div></div></div></div>`;
};

/* ---------- janelas ---------- */
const J = $('#janela'), FJ = $('#fundoJ');
function abrir(html, larga) { J.className = 'janela' + (larga ? ' larga' : ''); J.innerHTML = html; FJ.classList.add('on'); J.querySelector('input,select,button:not(.fechar)')?.focus(); }
function fechar() { FJ.classList.remove('on'); J.innerHTML = ''; }
FJ.addEventListener('click', (e) => { if (e.target === FJ || e.target.closest('.fechar,[data-fechar]')) fechar(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fechar(); });
const cab = (t, s) => `<div class="cab"><div><h2>${t}</h2>${s ? `<div class="suave">${s}</div>` : ''}</div><button class="fechar" aria-label="Fechar">×</button></div>`;
const acharF = (id) => todas().find((f) => f.id === +id);

function verRest(id) {
  const r = D.restaurantes.find((x) => x.id === +id), s = resumo(r);
  const fs = [...r.faturas].reverse();
  abrir(`${cab(esc(r.nome), [r.cidade, r.responsavel, r.whatsapp].filter(Boolean).map(esc).join(' · '))}
  <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:8px 0 4px"><span class="pill ${s.cls}">${esc(s.txt)}</span><span class="suave">Mensalidade ${brl(r.valor)} · cliente desde ${nomeRef(r.inicio)}</span>${fimPromo(r) ? `<span class="promo-faixa">Promoção: ${esc(textoPromo(r.valor, r.promo_valor, r.promo_meses, r.inicio))}</span>` : ''}${s.devendo ? `<b style="margin-left:auto">${brl(s.devendo)} em aberto</b>` : ''}</div>
  ${fs.length ? fs.map((f) => `<div class="fatura ${f.situacao === 'paga' ? 'riscada' : ''}"><div class="top"><b>${nomeRef(f.referencia)}</b><span class="fraco">FOM-${f.referencia} · vence ${br(f.vencimento)} · ${brl(f.valor)}</span><div class="dir">${falta(f)}${selo(f)}
   ${f.situacao === 'em_analise' ? `<button class="btn peq pri" data-conf="${f.id}">Conferir comprovante</button>` : ''}
   ${f.situacao === 'paga' && f.comprovante_nome ? `<button class="btn peq" data-zoom="${f.id}">Comprovante</button>` : ''}
   ${f.situacao === 'vencida' ? `<button class="btn peq zap" data-lemb="${f.id}">Lembrar</button>` : ''}</div></div>
   ${f.recusas.length ? `<div class="det">${f.recusas.map((q) => `Comprovante recusado em ${br(dia(q.em))} por ${esc(q.por)}: ${esc(q.motivo)}`).join('<br>')}</div>` : ''}
   ${f.situacao === 'paga' ? `<div class="det">Pago em ${br(f.data_pagamento)} · confirmado por ${esc(f.confirmado_por)} em ${br(dia(f.confirmado_em))}</div>` : ''}
   ${f.lembretes.length ? `<div class="det">Lembretes: ${f.lembretes.map((q) => br(dia(q.em)).slice(0, 5) + ' (' + esc(q.por) + ')').join(', ')}</div>` : ''}</div>`).join('')
    : `<div class="fatura"><div class="det">Nenhuma fatura ainda. A primeira (${nomeRef(r.inicio)}) aparece ${D.regras.dias_fatura} dias antes do vencimento.</div></div>`}
  <div class="fatura"><div class="top"><b>Ligação com o sistema do restaurante</b><span class="fraco">${r.chave_fim ? 'Chave em uso termina em …' + esc(r.chave_fim) : 'Sem chave'}</span><div class="dir"><button class="btn peq" data-chave="${r.id}">Gerar chave nova</button></div></div>
  <div class="det">A chave fica nas configurações da hospedagem do restaurante. Gerar uma nova faz a antiga parar de funcionar na hora.</div></div>
  <div class="pe"><button class="btn" data-editar="${r.id}">Editar dados</button><button class="btn pri" data-fechar>Fechar</button></div>`, true);
}
function mostrarChave(r, chave, nova) {
  abrir(`${cab(nova ? 'Restaurante cadastrado' : 'Chave nova gerada', esc(r.nome))}
  <p style="margin:8px 0">Esta é a chave do sistema deste restaurante. <b>Ela só aparece agora</b>: copie e guarde.</p>
  <div class="chave" id="chaveTxt">${esc(chave)}</div>
  <div class="pe" style="justify-content:flex-start;margin-top:10px"><button class="btn pri" id="copiarChave">Copiar a chave</button></div>
  <p style="margin:16px 0 4px"><b>Onde colar</b> (na hospedagem do restaurante, no Render, em Environment):</p>
  <ol class="passos"><li>Crie <code>CONTROLE_URL</code> com o valor <code>${esc(location.origin)}</code></li><li>Crie <code>CONTROLE_CHAVE</code> com a chave acima</li><li>Salve. O Render reinicia o sistema do restaurante e a página Mensalidade passa a mostrar as faturas dele.</li></ol>
  ${nova ? '' : '<div class="aviso vm">A chave antiga já parou de funcionar. Troque no Render do restaurante.</div>'}
  <div class="pe"><button class="btn" data-fechar>Já copiei</button></div>`);
}
function conferir(id) {
  const f = acharF(id);
  abrir(`${cab('Conferir comprovante', esc(f.r.nome) + ' · ' + nomeRef(f.referencia) + ' · ' + brl(f.valor))}
  <div class="comp" style="padding:0;margin-top:10px">${imagemComp(f, 380)}
  <div><div class="dados" style="grid-template-columns:minmax(0,1fr) minmax(0,1fr)"><div><span>Fatura</span><b>FOM-${f.referencia}</b></div><div><span>Vencimento</span><b>${br(f.vencimento)}</b></div><div><span>Diz que pagou em</span><b>${br(f.data_pagamento)}</b></div><div><span>Enviado em</span><b>${br(dia(f.enviado_em))} ${hora(f.enviado_em)}</b></div></div>
  ${f.observacao ? `<div class="aviso am">Recado do restaurante: ${esc(f.observacao)}</div>` : ''}
  <div class="aviso az">Confira no extrato do banco se o valor caiu na conta.</div>
  <div class="acoes" style="margin-top:16px"><button class="btn ok" data-ok="${f.id}">Confirmar pagamento</button><button class="btn nao" data-rec="${f.id}">Recusar comprovante</button></div></div></div>`, true);
}
function zoom(id) { const f = acharF(id); abrir(`${cab('Comprovante', esc(f.r.nome) + ' · ' + nomeRef(f.referencia))}<div class="zoom" style="max-width:520px;margin:10px auto 0">${f.comprovante_tipo === 'application/pdf' ? `<a class="btn" href="/api/faturas/${f.id}/comprovante" target="_blank" rel="noopener">Abrir o PDF</a>` : `<img src="/api/faturas/${f.id}/comprovante" alt="Comprovante">`}</div>`); }
const MOTIVOS = ['A imagem está ilegível ou cortada', 'O valor é diferente da mensalidade', 'O comprovante é de outro mês', 'O pagamento não caiu na nossa conta'];
function recusar(id) {
  const f = acharF(id);
  abrir(`${cab('Recusar comprovante', esc(f.r.nome) + ' · ' + nomeRef(f.referencia))}
  <p class="suave" style="margin:6px 0 0">A fatura volta para ${f.vencimento < D.hoje ? 'Vencida' : 'Em aberto'} e o restaurante vê o motivo no painel, para mandar outro comprovante.</p>
  <div class="motivos">${MOTIVOS.map((m, i) => `<label><input type="radio" name="mot" value="${esc(m)}" ${i === 0 ? 'checked' : ''}>${m}</label>`).join('')}<label><input type="radio" name="mot" value="outro">Outro motivo</label></div>
  <textarea class="campo" id="motOutro" style="min-height:70px;margin-top:8px;display:none" placeholder="Escreva o motivo para o restaurante"></textarea>
  <div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn nao" id="confRec" data-id="${f.id}">Recusar comprovante</button></div>`);
}
function lembrar(id) {
  const f = acharF(id), link = linkZap(f.r, f);
  abrir(`${cab('Lembrar ' + esc(f.r.nome), f.r.whatsapp ? 'WhatsApp ' + esc(f.r.whatsapp) : 'Sem WhatsApp cadastrado')}
  <label class="rot">Mensagem</label><div class="zapbolha">${esc(mensagem(f.r, f))}</div>
  ${link ? '<p class="fraco">Vai abrir o WhatsApp de vocês com a mensagem pronta. É só apertar enviar lá.</p>' : '<div class="aviso vm">Cadastre o WhatsApp do responsável em Editar dados para poder lembrar.</div>'}
  <div class="pe"><button class="btn" data-fechar>Cancelar</button>${link ? `<button class="btn zap" id="envLemb" data-id="${f.id}">Abrir no WhatsApp</button>` : ''}</div>`);
}
function formRest(id) {
  const r = D.restaurantes.find((x) => x.id === +id) || { nome: '', cidade: '', responsavel: '', whatsapp: '', valor: D.regras.valor_padrao, inicio: proxRef(D.hoje.slice(0, 7)), ativo: true };
  let m = r.inicio < D.hoje.slice(0, 7) ? r.inicio : antRef(antRef(antRef(D.hoje.slice(0, 7))));
  const ops = []; for (let i = 0; i < 10; i++) { ops.push(m); m = proxRef(m); }
  if (!ops.includes(r.inicio)) ops.unshift(r.inicio);
  abrir(`${cab(id ? 'Editar restaurante' : 'Novo restaurante', '')}
  <div class="campos2"><div><label class="rot" for="fNome">Nome do restaurante</label><input class="campo" id="fNome" value="${esc(r.nome)}"></div>
  <div><label class="rot" for="fCid">Cidade</label><input class="campo" id="fCid" value="${esc(r.cidade)}" placeholder="Ex.: Bebedouro/SP"></div>
  <div><label class="rot" for="fResp">Responsável</label><input class="campo" id="fResp" value="${esc(r.responsavel)}"></div>
  <div><label class="rot" for="fZap">WhatsApp do responsável</label><input class="campo" id="fZap" value="${esc(r.whatsapp)}" inputmode="tel" placeholder="(17) 99999-9999"></div>
  <div><label class="rot" for="fVal">Mensalidade (valor normal)</label><input class="campo" id="fVal" inputmode="decimal" value="${Number(r.valor).toFixed(2).replace('.', ',')}"></div>
  <div><label class="rot" for="fIni">Primeira mensalidade</label><select class="campo" id="fIni">${ops.map((o) => `<option value="${o}" ${o === r.inicio ? 'selected' : ''}>${nomeRef(o)}</option>`).join('')}</select></div>
  <div><label class="rot" for="fPromoVal">Promoção: valor nos primeiros meses</label><input class="campo" id="fPromoVal" inputmode="decimal" placeholder="Sem promoção" value="${r.promo_valor > 0 ? Number(r.promo_valor).toFixed(2).replace('.', ',') : ''}"></div>
  <div><label class="rot" for="fPromoMes">Por quantos meses</label><select class="campo" id="fPromoMes">${[1, 2, 3, 4, 5, 6, 9, 12].map((n) => `<option value="${n}" ${n === (r.promo_meses || 3) ? 'selected' : ''}>${n === 1 ? 'Só o primeiro mês' : 'Os ' + n + ' primeiros meses'}</option>`).join('')}</select></div></div>
  <div class="aviso az" id="fPromoTxt" style="display:none"></div>
  ${id ? `<label class="motivos" style="margin-top:14px;display:flex"><input type="checkbox" id="fAtivo" ${r.ativo ? 'checked' : ''} style="width:18px;height:18px">Cobrança ligada (desligue se o restaurante parou de usar o Fomito)</label><p class="fraco" style="margin:6px 0 0">Mudar o valor ou a promoção muda as faturas em aberto e as próximas; as pagas e em análise ficam como estão.</p>` : ''}
  <div class="erro" id="fErro"></div>
  <div class="pe"><button class="btn" data-fechar>Cancelar</button><button class="btn pri" id="salvarRest" data-id="${id || ''}">Salvar</button></div>`);
  previaPromo();
}
/* Mostra, enquanto digita, como a promoção vai ficar */
function previaPromo() {
  const caixa = $('#fPromoTxt'); if (!caixa) return;
  const t = textoPromo(num($('#fVal').value), num($('#fPromoVal').value), +$('#fPromoMes').value, $('#fIni').value);
  caixa.style.display = t ? '' : 'none';
  caixa.textContent = t ? 'Vai ficar assim: ' + t + '.' + ($('#salvarRest').dataset.id ? ' As faturas em aberto já mudam para o valor certo; as pagas ficam como estão.' : '') : '';
}

/* ---------- ações ---------- */
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), 2800); }
const num = (v) => parseFloat(String(v).replace(/\./g, '').replace(',', '.'));
async function fazer(botao, fn) {
  if (botao) botao.disabled = true;
  try { await fn(); } catch (e) { toast(e.message); } finally { if (botao && botao.isConnected) botao.disabled = false; }
}

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-tela],[data-ir],[data-filtro],[data-ver],[data-conf],[data-ok],[data-rec],[data-zoom],[data-lemb],[data-editar],[data-chave],[data-tag],#novo,#confRec,#envLemb,#salvarRest,#salvarR,#copiarChave,#trocarSenha,#sair');
  if (!b || !D) return;
  const d = b.dataset;
  if (d.tela || d.ir) { tela = d.tela || d.ir; fechar(); render(); return; }
  if (d.filtro) { filtro = d.filtro; render(); return; }
  if (d.ver) return verRest(d.ver);
  if (d.conf) return conferir(d.conf);
  if (d.rec) return recusar(d.rec);
  if (d.zoom) return zoom(d.zoom);
  if (d.lemb) return lembrar(d.lemb);
  if (d.editar) return formRest(d.editar);
  if (d.tag) { const t = $('#aTexto'), p = t.selectionStart ?? t.value.length; t.value = t.value.slice(0, p) + d.tag + t.value.slice(p); t.focus(); previa(); return; }
  if (b.id === 'novo') return formRest(0);
  if (b.id === 'sair') return fazer(b, async () => { await api('/sair', {}); D = null; telaEntrar(); });
  if (d.ok) return fazer(b, async () => { const f = acharF(d.ok); await api(`/faturas/${d.ok}/confirmar`, {}); fechar(); await carregar(); toast(`Pagamento confirmado. ${f.r.nome} já vê ${nomeRef(f.referencia)} como Paga.`); });
  if (d.chave) {
    if (!b.dataset.certeza) { b.dataset.certeza = '1'; b.textContent = 'Clique de novo para confirmar'; b.classList.add('nao'); return; }
    return fazer(b, async () => { const r = D.restaurantes.find((x) => x.id === +d.chave); const j = await api(`/restaurantes/${d.chave}/chave`, {}); await carregar(); mostrarChave(r, j.chave, false); });
  }
  if (b.id === 'copiarChave') { navigator.clipboard?.writeText($('#chaveTxt').textContent).then(() => toast('Chave copiada.'), () => toast('Não deu para copiar. Selecione e copie à mão.')); return; }
  if (b.id === 'confRec') {
    const m = J.querySelector('[name=mot]:checked').value, mot = m === 'outro' ? $('#motOutro').value.trim() : m;
    if (!mot) { $('#motOutro').focus(); return; }
    return fazer(b, async () => { await api(`/faturas/${d.id}/recusar`, { motivo: mot }); fechar(); await carregar(); toast('Comprovante recusado. O restaurante vê o motivo e pode enviar outro.'); });
  }
  if (b.id === 'envLemb') {
    const f = acharF(d.id), janela = window.open(linkZap(f.r, f), '_blank', 'noopener');
    return fazer(b, async () => { await api(`/faturas/${d.id}/lembrete`, {}); fechar(); await carregar(); toast(janela === null ? 'Lembrete anotado.' : 'WhatsApp aberto e lembrete anotado.'); });
  }
  if (b.id === 'salvarRest') {
    const corpo = { nome: $('#fNome').value, cidade: $('#fCid').value, responsavel: $('#fResp').value, whatsapp: $('#fZap').value, valor: num($('#fVal').value), inicio: $('#fIni').value, promo_valor: $('#fPromoVal').value.trim() ? num($('#fPromoVal').value) : null, promo_meses: +$('#fPromoMes').value, ativo: $('#fAtivo') ? $('#fAtivo').checked : true };
    return fazer(b, async () => {
      try {
        if (d.id) { await api(`/restaurantes/${d.id}`, corpo, 'PUT'); fechar(); await carregar(); toast('Dados salvos.'); }
        else { const j = await api('/restaurantes', corpo); await carregar(); mostrarChave(D.restaurantes.find((x) => x.id === j.id), j.chave, true); }
      } catch (err) { $('#fErro').textContent = err.message; }
    });
  }
  if (b.id === 'salvarR') {
    const corpo = { dia_vencimento: +$('#aDia').value, valor_padrao: num($('#aValor').value), dias_fatura: +$('#aFat').value, dias_aviso: +$('#aAvi').value, lembrete_depois: +$('#aDep').value, lembrete_cada: +$('#aCada').value, lembrete_max: +$('#aMax').value, pix_tipo: $('#aPixT').value, pix_chave: $('#aPix').value.trim(), pix_nome: $('#aConta').value.trim(), texto_lembrete: $('#aTexto').value };
    return fazer(b, async () => { await api('/regras', corpo, 'PUT'); await carregar(); toast('Regras salvas.'); });
  }
  if (b.id === 'trocarSenha') return fazer(b, async () => { await api('/minha-senha', { atual: $('#sAtual').value, nova: $('#sNova').value }); $('#sAtual').value = $('#sNova').value = ''; toast('Senha trocada.'); });
});
J.addEventListener('change', (e) => { if (e.target.name === 'mot') { const o = $('#motOutro'); o.style.display = e.target.value === 'outro' ? 'block' : 'none'; if (e.target.value === 'outro') o.focus(); } });
document.addEventListener('input', (e) => {
  if (e.target.id === 'busca') { busca = e.target.value; const p = e.target.selectionStart; render(); const n = $('#busca'); n.focus(); n.setSelectionRange(p, p); }
  if (e.target.id === 'aTexto') previa();
  if (['fVal', 'fPromoVal'].includes(e.target.id)) previaPromo();
});
document.addEventListener('change', (e) => { if (['fPromoMes', 'fIni'].includes(e.target.id)) previaPromo(); });
function previa() {
  const p = $('#previa'), t = $('#aTexto'); if (!p) return;
  const r = D.restaurantes[0] || { nome: 'Restaurante Exemplo', responsavel: 'Carla' };
  p.textContent = mensagem(r, { referencia: D.hoje.slice(0, 7), valor: r.valor || D.regras.valor_padrao, vencimento: D.hoje.slice(0, 8) + String(D.regras.dia_vencimento).padStart(2, '0') }, t.value);
}

/* ---------- montagem ---------- */
const MENU = [
  ['geral', 'Visão geral', 'Como estão as mensalidades dos restaurantes', '<path d="M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-3H4zM14 7h6V4h-6z"/>'],
  ['restaurantes', 'Restaurantes', 'Clique num restaurante para ver as faturas dele', '<path d="M3 9l1.5-5h15L21 9M3 9v11h18V9M3 9h18M9 20v-6h6v6"/>'],
  ['comprovantes', 'Conferir comprovantes', 'Os restaurantes que clicaram em Já paguei e anexaram o comprovante', '<path d="M6 3h9l4 4v14H6zM14 3v5h5M9 13l2 2 4-4"/>'],
  ['lembretes', 'Lembretes', 'Avisar no WhatsApp quem deixou a mensalidade vencer', '<path d="M18 8a6 6 0 10-12 0c0 7-3 8-3 8h18s-3-1-3-8M13.7 20a2 2 0 01-3.4 0"/>'],
  ['ajustes', 'Regras da cobrança', 'Vencimento, avisos, Pix e texto do lembrete', '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>'],
];
const LOGO = '<svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="18" fill="#FF8A00"/><path d="M25 49V19h17M25 33.5h13" fill="none" stroke="#fff" stroke-width="8.5" stroke-linecap="round" stroke-linejoin="round"/><g stroke="#FFE2B8" stroke-width="3.4" stroke-linecap="round"><path d="M46 8.5l.8 4.4"/><path d="M53.5 11.8l-3 3.2"/><path d="M56.5 19.5l-4.3.6"/></g></svg>';

function render() {
  if (!D) return;
  const nc = todas().filter((f) => f.situacao === 'em_analise').length, nv = todas().filter((f) => f.situacao === 'vencida').length;
  const qtd = { comprovantes: nc, lembretes: nv };
  const [, tit, sub] = MENU.find((m) => m[0] === tela);
  $('#raiz').innerHTML = `<div class="app"><nav class="menu" aria-label="Menu"><div class="logo">${LOGO}<div><b>Fomito</b><small>Controle de mensalidades</small></div></div>
  ${MENU.map(([k, n, , ic]) => `<button data-tela="${k}" class="${tela === k ? 'ativo' : ''}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ic}</svg>${n}${qtd[k] ? `<span class="qtd">${qtd[k]}</span>` : ''}</button>`).join('')}
  <div class="rodape">Entrou como <b style="color:#fff">${esc(D.eu)}</b><br><button id="sair" style="padding:8px 0;color:#DCD3F3">Sair</button></div></nav>
  <main><header class="topo"><div><h1>${tit}</h1><p>${sub}</p></div><div class="dir"><span class="eu">Hoje é ${br(D.hoje)}</span></div></header>
  <section>${T[tela]()}</section></main></div>`;
  if (tela === 'ajustes') previa();
  if (location.hash.slice(1) !== tela) history.replaceState(null, '', '#' + tela);
}

function telaEntrar() {
  fechar();
  $('#raiz').innerHTML = `<div class="entrar"><form id="fEntrar"><div class="logo">${LOGO}<div><b>Fomito</b><small>Controle de mensalidades</small></div></div>
  <label class="rot" for="eNome">Nome</label><input class="campo" id="eNome" autocomplete="username" required>
  <label class="rot" for="eSenha">Senha</label><input class="campo" type="password" id="eSenha" autocomplete="current-password" required>
  <div class="erro" id="eErro"></div><button class="btn pri" style="width:100%;justify-content:center;margin-top:6px">Entrar</button></form></div>`;
  $('#eNome').focus();
  $('#fEntrar').addEventListener('submit', (e) => {
    e.preventDefault();
    fazer(e.submitter, async () => {
      try { await api('/entrar', { nome: $('#eNome').value, senha: $('#eSenha').value }); await carregar(); }
      catch (err) { $('#eErro').textContent = err.message; }
    });
  });
}

const h = location.hash.slice(1); if (MENU.some((m) => m[0] === h)) tela = h;
window.addEventListener('hashchange', () => { const n = location.hash.slice(1); if (D && MENU.some((m) => m[0] === n) && n !== tela) { tela = n; fechar(); render(); } });
carregar().catch(() => { if (!D) telaEntrar(); });
}
