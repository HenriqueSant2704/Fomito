/* Início: o caminho do dinheiro no mês (de onde veio, para onde foi), os meses, os sistemas e o que precisa de vocês.
   O app.js chama telaInicio(...) e passa as ferramentas dele. A faixa dos meses também é usada na tela Dinheiro. */
window.telaInicio = (C) => {
  const { esc, brl, br, svg, marca, mesDeAno, nomeRef, curtoRef, antRef, dias, plural, quantos, nomeS, sisDe, acharS } = C;
  const D = () => C.dados();
  const celular = () => window.matchMedia('(max-width: 860px)').matches;

  /* ---------- o caminho do dinheiro ----------
     Cada faixa tem a grossura do valor. À esquerda, os sistemas que trouxeram dinheiro; à direita, gastos, investimentos e a parte de cada sócio.
     Se saiu mais do que entrou, a diferença aparece à esquerda como "Faltou". */
  function lados(m) {
    const ent = m.sistemas.filter((x) => x.entrou > 0).sort((a, b) => b.entrou - a.entrou)
      .map((x) => ({ nome: x.sistema_id == null ? 'neorq' : nomeS(x.sistema_id), v: x.entrou, ir: `data-irgastos="${x.sistema_id ?? 'geral'}"`, cor: '#9B5CFF' }));
    if (ent.length > 4) { const r = ent.splice(3); ent.push({ nome: `Outros ${r.length}`, v: r.reduce((t, x) => t + x.v, 0), ir: 'data-irgastos="todos"', cor: '#9B5CFF' }); }
    if (m.sobra < 0) ent.push({ nome: 'Faltou', v: -m.sobra, ir: 'data-irgastos="todos"', cor: '#FF9C8F' });
    const sai = [['Gastos', m.manter, 'data-irtipo="gasto"', '#7E57E0'], ['Investimentos', m.investido, 'data-irtipo="investimento"', '#A877FF'],
      ...m.partes.map((p, i) => [p.nome, p.lucro, 'data-irtipo="socios"', i ? '#E2C8FF' : '#CFA6FF'])].filter((x) => x[1] > 0).map(([nome, v, ir, cor]) => ({ nome, v, ir, cor }));
    return { ent, sai };
  }
  function caminho(m, animar) {
    const { ent, sai } = lados(m), cel = celular();
    if (!ent.length) return `<div class="caminho vazio-cam">${svg('dinheiro')}<p>Nada entrou nem saiu em ${mesDeAno(m.ref).toLowerCase()}.</p></div>`;
    const W = cel ? 358 : 720, H = cel ? 292 : 330, LW = cel ? 99 : 168, slot = cel ? 48 : 54, vao = cel ? 12 : 16, meio = W / 2;
    const total = Math.max(ent.reduce((t, x) => t + x.v, 0), sai.reduce((t, x) => t + x.v, 0));
    const altura = (l, k) => l.reduce((t, x) => t + Math.max(x.v * k, slot), 0) + vao * (l.length - 1);
    let k = (H * .66) / total; while (k > 1e-6 && (altura(ent, k) > H - 8 || altura(sai, k) > H - 8)) k *= .94;
    const ht = total * k, topoMeio = (H - ht) / 2;
    const por = (l) => { let y = (H - altura(l, k)) / 2, c = topoMeio; return l.map((x) => { const e = Math.max(x.v * k, 3), s = Math.max(x.v * k, slot), n = { ...x, e, y: y + (s - e) / 2, c, em: x.v * k }; y += s + vao; c += x.v * k; return n; }); };
    const fita = (x1, a, ea, x2, b, eb) => { const mx = (x1 + x2) / 2; return `M${x1} ${a}C${mx} ${a} ${mx} ${b} ${x2} ${b}V${b + eb}C${mx} ${b + eb} ${mx} ${a + ea} ${x1} ${a + ea}z`; };
    const eixo = (x1, a, x2, b) => { const mx = (x1 + x2) / 2; return `M${x1} ${a}C${mx} ${a} ${mx} ${b} ${x2} ${b}`; };
    let defs = '', faixas = '', gotas = '', nos = '';
    const lado = (l, dir) => por(l).forEach((n, i) => {
      const id = (dir ? 's' : 'e') + i, x1 = dir ? meio + 7 : LW + 7, x2 = dir ? W - LW - 7 : meio - 7, ty = n.y + n.e / 2;
      defs += `<linearGradient id="g${id}"><stop stop-color="${dir ? '#8F47F7' : n.cor}"/><stop offset="1" stop-color="${dir ? n.cor : '#8F47F7'}"/></linearGradient>`;
      const p = dir ? fita(x1, n.c, n.em, x2, n.y, n.e) : fita(x1, n.y, n.e, x2, n.c, n.em), e = dir ? eixo(x1, n.c + n.em / 2, x2, ty) : eixo(x1, ty, x2, n.c + n.em / 2);
      faixas += `<path class="fita" d="${p}" fill="url(#g${id})" ${n.ir}><title>${esc(n.nome)}: ${brl(n.v)}</title></path>`;
      gotas += `<path d="${e}" style="animation-delay:-${(i * .7 + (dir ? .4 : 0)).toFixed(1)}s"/>`;
      const nx = dir ? W - LW - 7 : LW, tx = dir ? W - LW + 12 : LW - 11, an = dir ? 'start' : 'end';
      nos += `<g class="no" ${n.ir} tabindex="0" role="button" aria-label="${esc(n.nome)}: ${brl(n.v)}"><rect x="${dir ? W - LW : 0}" y="${ty - slot / 2}" width="${LW}" height="${slot}" fill="transparent"/><rect x="${nx}" y="${n.y}" width="7" height="${n.e}" rx="${Math.min(3.5, n.e / 2)}" fill="${n.cor}"/>
        <text x="${tx}" y="${ty - 4}" text-anchor="${an}">${esc(n.nome)}</text><text class="v" x="${tx}" y="${ty + (cel ? 14 : 17)}" text-anchor="${an}">${cel ? brl(n.v).replace('R$', '').trim() : brl(n.v)}</text></g>`;
    });
    lado(ent, false); lado(sai, true);
    /* o risco do meio é o caixa da neorq: tudo passa por ele */
    return `<svg class="caminho${animar ? ' abre' : ''}" viewBox="0 0 ${W} ${H}" role="group" aria-label="Caminho do dinheiro em ${mesDeAno(m.ref).toLowerCase()}"><defs>${defs}</defs>${faixas}<g class="gotas" aria-hidden="true">${gotas}</g>
      <rect x="${meio - 7}" y="${topoMeio - 6}" width="14" height="${ht + 12}" rx="7" fill="#fff"/>${nos}</svg>`;
  }

  /* ---------- faixa dos meses: tocar num mês muda a tela inteira ---------- */
  function meses(aberto) {
    const ms = D().dinheiro.meses, largos = celular() || ms.length <= 6, quantosM = largos ? 6 : 12, lista = ms.slice(-quantosM);
    let r = ms[0].ref; while (lista.length < quantosM) { r = antRef(r); lista.unshift({ ref: r, vazio: true }); }
    const mx = Math.max(1, ...lista.map((x) => (x.vazio ? 0 : Math.max(x.entrou, x.gasto))));
    const b = (v) => (v > 0 ? Math.max(3, Math.round((v / mx) * 34)) : 0);
    return `<div class="meses${largos ? ' largos' : ''}" role="group" aria-label="Escolher o mês">${lista.map((x) => (x.vazio ? `<span class="mes fora"><span class="mes__b"></span><small>${curtoRef(x.ref)}</small></span>`
      : `<button class="mes${x.ref === aberto ? ' ativo' : ''}" data-gmes="${x.ref}" aria-pressed="${x.ref === aberto}" title="${nomeRef(x.ref)}: entrou ${brl(x.entrou)}, saiu ${brl(x.gasto)}"><span class="mes__b"><i style="height:${b(x.entrou)}px"></i><u style="height:${b(x.gasto)}px"></u></span><small>${curtoRef(x.ref)}</small><b>${Math.round(x.sobra).toLocaleString('pt-BR').replace('-', '−')}</b></button>`)).join('')}</div>`;
  }

  /* ---------- a tela ---------- */
  const COR = { paga: 'paga', em_analise: 'analise', vencida: 'vencida', em_aberto: 'aberta' };
  /** Um risco por cliente, no mês aberto. No mês de agora, atraso de qualquer mês vem primeiro */
  function gota(r, ref) {
    const venc = ref === D().hoje.slice(0, 7) && r.faturas.find((f) => f.situacao === 'vencida'), f = venc || r.faturas.find((x) => x.referencia === ref && x.situacao !== 'cancelada');
    const nome = { paga: 'paga', em_analise: 'para conferir', vencida: 'vencida', em_aberto: 'a vencer' }[f?.situacao] || 'sem fatura no mês';
    return `<i class="gota ${COR[f?.situacao] || ''}" title="${esc(r.nome)}: ${nome}"></i>`;
  }
  function cartaoSistema(s, m) {
    const l = m.sistemas.find((x) => x.sistema_id === (s ? s.id : null)) || { entrou: 0, manter: 0, investido: 0, resultado: 0 };
    const cl = s ? D().restaurantes.filter((r) => r.ativo && r.sistema_id === s.id) : [];
    return `<button class="cartao sistema" ${s ? `data-irclientes="${s.id}"` : 'data-irgastos="geral"'}><span class="sistema__cab">${marca(s)}<span><b>${s ? esc(s.nome) : 'neorq'}</b><small>${s ? (cl.length ? quantos(s, cl.length) : `Nenhum ${esc(s.cliente_um)} ainda`) : 'Contas da empresa'}</small></span>${svg('seta')}</span>
      <span class="sistema__v num${l.resultado < 0 ? ' neg' : ''}">${brl(l.resultado)}</span><span class="sistema__s">Entrou ${brl(l.entrou)}, saiu ${brl(l.manter + l.investido)}</span>
      ${cl.length ? `<span class="gotas-l">${cl.slice(0, 24).map((r) => gota(r, m.ref)).join('')}${cl.length > 24 ? `<small>+${cl.length - 24}</small>` : ''}</span>` : ''}</button>`;
  }
  function tela(animar) {
    const m = C.mesAberto(), atual = m.ref === D().hoje.slice(0, 7), fs = C.todas(), anotar = C.faltasAnotar();
    const precisa = [...fs.filter((f) => f.situacao === 'em_analise'), ...fs.filter((f) => f.situacao === 'vencida').sort((a, b) => (a.vencimento < b.vencimento ? -1 : 1))];
    const porDia = {}; fs.filter((f) => f.situacao === 'em_aberto' && dias(D().hoje, f.vencimento) <= 30).forEach((f) => (porDia[f.vencimento] ||= []).push(f));
    const vem = Object.keys(porDia).sort();
    const nomes = (l) => l.slice(0, 3).map((f) => esc(f.r.nome)).join(', ') + (l.length > 3 ? ` e mais ${l.length - 3}` : '');
    const n = D().restaurantes.filter((r) => r.ativo).length;
    return {
      tit: `Olá, ${esc(D().eu)}`, classe: 'inicio', dir: `<button class="btn pri" data-lancarnovo>${svg('mais')}Lançar</button>`,
      palco: `<div class="abertura"><div class="abertura__n"><p>${m.sobra < 0 ? 'Faltou' : 'Sobrou'} em ${mesDeAno(m.ref).toLowerCase()}</p><strong data-conta="${Math.abs(m.sobra)}">${brl(Math.abs(m.sobra))}</strong>
          <dl><div><dt>Entrou</dt><dd>${brl(m.entrou)}</dd></div><div><dt>Saiu</dt><dd>${brl(m.gasto)}</dd></div>${atual && m.previsao.receber ? `<div><dt>Ainda vai entrar</dt><dd>${brl(m.previsao.receber)}</dd></div>` : ''}</dl></div>${caminho(m, animar)}</div>${meses(m.ref)}`,
      corpo: `${anotar ? `<div class="faixa mel">${svg('alerta')}<div><b>Falta anotar ${anotar === 1 ? 'o valor de um gasto' : `o valor de ${anotar} gastos`}</b>Sem isso, a sobra aparece maior do que é.</div><button class="btn peq" data-irtipo="contas">Anotar agora</button></div>` : ''}
      <div class="sistemas">${D().sistemas.map((s) => cartaoSistema(s, m)).join('')}${cartaoSistema(null, m)}</div>
      <div class="trio"><div>
       <section class="cartao lista"><div class="secao__cab"><h2>Precisa de vocês</h2>${precisa.length ? `<span class="conta">${precisa.length}</span>` : ''}</div>${precisa.slice(0, 5).map((f) => `<div class="acao clic" data-fat="${f.id}">${marca(sisDe(f.r))}<div class="acao__info"><b>${esc(f.r.nome)}</b><span>${f.situacao === 'em_analise' ? 'Mandou comprovante de ' + brl(f.valor) : `${brl(f.valor)}, venceu há ${plural(dias(f.vencimento, D().hoje), 'dia', 'dias')}`}</span></div>${f.situacao === 'em_analise' ? `<button class="btn peq pri" data-conf="${f.id}">Conferir</button>` : `<button class="btn peq lil" data-lemb="${f.id}">Lembrar</button>`}</div>`).join('')
        || `<div class="vazio">${svg('escudo')}${n ? 'Tudo em ordem. Nenhum comprovante esperando e ninguém atrasado.' : 'Nenhum cliente ainda. Cadastre o primeiro em Clientes.'}</div>`}</section>
       <section class="cartao lista"><div class="secao__cab"><h2>Vem por aí</h2></div>${vem.slice(0, 4).map((d) => `<div class="acao clic" data-ir="cobranca"><div class="data"><b>${d.slice(8)}</b><span>${curtoRef(d.slice(0, 7)).toLowerCase()}</span></div><div class="acao__info"><b class="num">${brl(porDia[d].reduce((t, f) => t + f.valor, 0))}</b><span>${nomes(porDia[d])}</span></div></div>`).join('') || '<p class="acao suave">Nada vence nos próximos 30 dias.</p>'}</section></div>
       <section class="cartao secao"><div class="secao__cab"><h2>Aconteceu há pouco</h2></div>${C.atividade(5)}</section></div>`,
    };
  }
  return { tela, meses, celular };
};
