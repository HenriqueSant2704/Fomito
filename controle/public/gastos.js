/* Tela "Dinheiro": tudo que entra e sai da neorq, de todos os sistemas, quanto sobra no mês e a parte de cada um.
   As contas vêm prontas do servidor (D.dinheiro, feitas em src/gastos.js); aqui só mostra e grava.
   O app.js chama telaGastos(...) e passa as ferramentas dele (janelas, painel lateral, avisos...). */
window.telaGastos = (C) => {
  const { $, esc, brl, br, svg, seg, nomeRef, mesDeAno, curtoRef, proxRef, nomeS, acharR, dinheiro, plural, api, carregar, fazer, toast, abrir, fechar, cab, gaveta, fecharGaveta, render, lerArquivo } = C;
  const M = () => C.dados().dinheiro, hoje = () => C.dados().hoje, refHoje = () => hoje().slice(0, 7);
  let mes = null; // mês aberto na tela (null = o de agora)
  let aba = 'lanc'; // parte aberta: lanc (lançamentos), contas (a pagar e fixos), socios ou meses
  let tipo = 'tudo', sis = 'todos'; // filtros da lista; sis: 'todos', 'geral' (da neorq) ou o número do sistema

  const REPETE = { mes: ['Todo mês', 'por mês', 1], ano: ['Todo ano', 'por ano', 12], semestre: ['A cada 6 meses', 'a cada 6 meses', 6], trimestre: ['A cada 3 meses', 'a cada 3 meses', 3], uma_vez: ['Uma vez só', 'uma vez só', 1] };
  const ICONE = { 'Domínio': 'globo', 'Servidor': 'servidor', 'Banco de dados': 'banco', 'Programas e serviços': 'doc', 'Divulgação': 'divulgar', 'Equipamento': 'monitor', 'Impostos e taxas': 'carteira', 'Outros': 'alvo' };
  const SOCIOS = ['Miguel', 'Lucas'];
  const quem = (q) => (q === 'equipe' ? 'conta da equipe' : q);
  const acharG = (id) => M().gastos.find((g) => g.id === +id);
  const acharP = (id) => { for (const g of M().gastos) { const p = g.pagamentos.find((x) => x.id === +id); if (p) return { g, p }; } return null; };
  const somaRef = (r, n) => { for (let i = 0; i < n; i++) r = proxRef(r); return r; };
  const diasMes = (r) => new Date(Date.UTC(+r.slice(0, 4), +r.slice(5), 0)).getUTCDate();
  /** Lê o valor digitado: aceita 3,70 · 3.70 · 1.234,56 · R$ 40. Texto errado = NaN */
  function reais(v) {
    v = String(v || '').replace(/R\$|\s/g, '');
    if (/^\d+([.,]\d{1,2})?$/.test(v)) return parseFloat(v.replace(',', '.'));
    return /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(v) ? parseFloat(v.replace(/\./g, '').replace(',', '.')) : NaN;
  }
  const porMes = (g) => g.valor / REPETE[g.repete][2];
  /** Cobrança que ainda não foi paga (a de valor 0 é "não cobraram nada") */
  const devendo = (p) => !p.pago_em && p.valor > 0;
  const soma = (ps) => ps.reduce((s, p) => s + p.valor, 0);
  const pc = (v) => String(v).replace('.', ',') + '%';
  const neg = (v) => (v < 0 ? ' neg' : '');

  /* ---------- a tela ---------- */
  const TIPOS = { ganho: ['Ganho', 'subiu'], gasto: ['Gasto', 'desceu'], investimento: ['Investimento', 'broto'] };
  const selTipo = (t) => `<span class="tp ${t}">${svg(TIPOS[t][1], 2.2)}${TIPOS[t][0]}</span>`;
  const mesAberto = () => M().meses.find((m) => m.ref === mes) || M().meses.at(-1);
  const doSistema = (id) => sis === 'todos' || (sis === 'geral' ? id == null : id === +sis);
  const nomeSis = () => (sis === 'geral' ? 'neorq (geral)' : nomeS(+sis));
  const descricao = (l) => (l.fatura_id ? `Mensalidade, ${l.descricao}` : l.descricao);
  const lista = (m) => m.lancamentos.filter((l) => (tipo === 'tudo' || l.tipo === tipo) && doSistema(l.sistema_id));
  /** Gastos que variam sem valor anotado em meses que já fecharam */
  const faltas = () => M().meses.flatMap((x) => x.falta.map((id) => ({ ref: x.ref, g: acharG(id) }))).reverse();

  function tela() {
    const d = M(), m = mesAberto(), agora = m.ref === refHoje(), pv = m.previsao, ls = lista(m), fs = faltas();
    const s = sis === 'todos' ? { entrou: m.entrou, manter: m.manter, investido: m.investido, resultado: m.sobra } : m.sistemas.find((x) => (x.sistema_id ?? 'geral') === (sis === 'geral' ? 'geral' : +sis)) || { entrou: 0, manter: 0, investido: 0, resultado: 0 };
    const aviso = fs.length ? `<div class="faixa mel">${svg('alerta')}<div><b>Falta anotar ${fs.length === 1 ? 'um valor' : fs.length + ' valores'}</b>Sem isso, a sobra do mês aparece maior do que é.</div>
      <div class="faixa__b">${fs.slice(0, 4).map((f) => `<button class="btn peq" data-ganotar="${f.g.id}" data-ref="${f.ref}">${esc(f.g.nome)}, ${curtoRef(f.ref).toLowerCase()}/${f.ref.slice(2, 4)}</button>`).join('')}${fs.length > 4 ? `<span>e mais ${fs.length - 4}</span>` : ''}</div></div>` : '';

    /* a conta do mês, no fundo roxo: tocar em Ganhos, Gastos ou Investimentos já filtra a lista */
    const pedaco = (nome, v, t) => `<button data-irtipo="${t}"><span>${nome}</span><b class="num">${brl(v)}</b></button>`;
    const palco = `<div class="eq">${pedaco('Ganhos', s.entrou, 'ganho')}<i>−</i>${pedaco('Gastos', s.manter, 'gasto')}<i>−</i>${pedaco('Investimentos', s.investido, 'investimento')}<i>=</i>
      <div class="fim"><span>${sis === 'todos' ? (s.resultado < 0 ? 'Faltou' : 'Sobrou') : `Resultado, ${esc(nomeSis())}`}</span><b class="num" data-conta="${sis === 'todos' ? Math.abs(s.resultado) : s.resultado}">${brl(sis === 'todos' ? Math.abs(s.resultado) : s.resultado)}</b></div></div>
      ${agora && sis === 'todos' && (pv.receber || pv.gastos) ? `<p class="eq__pe">Até o fim do mês deve sobrar <b>${brl(pv.sobra)}</b>: ${pv.receber ? `ainda vai entrar ${brl(pv.receber)}` : 'não falta entrar nada'}${pv.gastos ? ` e ainda vêm uns ${brl(pv.gastos)} de gastos` : ''}.</p>` : ''}
      ${C.faixaMeses(m.ref)}`;

    const linha = (l) => `<tr class="clic" tabindex="0" ${l.fatura_id ? `data-fat="${l.fatura_id}"` : l.ganho_id ? `data-gganho="${l.ganho_id}"` : `data-gver="${l.gasto_id}"`}><td class="num suave" style="text-align:left">${br(l.data).slice(0, 5)}</td>
      <td class="t1"><b>${esc(descricao(l))}</b>${l.tipo !== 'ganho' && !l.pago ? ' <span class="tag manual">a pagar</span>' : ''}${l.parte ? ` <span class="tag">parte de ${l.parte} meses</span>` : ''}<small class="so-cel">${br(l.data).slice(0, 5)}, ${TIPOS[l.tipo][0].toLowerCase()}, ${esc(nomeS(l.sistema_id))}</small></td>
      <td>${selTipo(l.tipo)}</td><td>${esc(nomeS(l.sistema_id))}</td><td class="suave">${l.quem ? esc(l.quem === 'equipe' ? 'Conta da equipe' : l.quem) : ''}</td><td class="num t2"><b>${brl(l.tipo === 'ganho' ? l.valor : -l.valor)}</b></td></tr>`;
    const tabela = `<div class="ferr">${seg([['tudo', 'Tudo'], ['ganho', 'Ganhos'], ['gasto', 'Gastos'], ['investimento', 'Investimentos']], tipo, 'gtipo', 'Tipo')}${seg([['todos', 'Todos os sistemas'], ...C.dados().sistemas.map((x) => [x.id, x.nome]), ['geral', 'neorq']], sis, 'gsis', 'Sistema')}</div>
      <section class="cartao"><table class="stack"><thead><tr><th>Dia</th><th>Descrição</th><th>Tipo</th><th>Sistema</th><th>Quem pagou</th><th class="num">Valor</th></tr></thead><tbody>${ls.map(linha).join('') || `<tr><td colspan="6" class="vazio">${m.lancamentos.length ? 'Nada com esse filtro neste mês.' : 'Nada entrou nem saiu neste mês.'}</td></tr>`}</tbody></table></section>`;

    const abertas = d.gastos.flatMap((g) => g.pagamentos.filter(devendo).map((p) => ({ g, p }))).sort((a, b) => (a.p.data < b.p.data ? -1 : 1));
    const aPagar = abertas.length ? `<section class="cartao secao"><div class="secao__cab"><h2>A pagar</h2><span class="fraco">já cobraram e falta pagar, como o que está no cartão</span><div class="dir"><b class="num">${brl(d.a_pagar)}</b></div></div>
      ${abertas.map(({ g, p }) => `<div class="acao clic gasto" data-gver="${g.id}"><span class="ico ${g.investimento ? 'cheio' : 'roxo'}">${svg(ICONE[g.categoria] || 'alvo')}</span>
        <div class="acao__info"><b>${esc(g.nome)}</b><span>Cobrado em ${br(p.data).slice(0, 5)}, ${esc(quem(p.pago_por))}</span></div><b class="num">${brl(p.valor)}</b>
        <button class="btn peq" data-gpagar="${p.id}">${svg('ok', 2.2)}Marcar como pago</button></div>`).join('')}</section>` : '';

    const parte = (p, i) => `<section class="socio s${i}"><header><span class="socio__i">${esc(p.nome[0])}</span><h2>${esc(p.nome)}</h2><small>fica com ${pc(p.pc)}</small></header>
      <strong class="num">${brl(p.lucro)}</strong><p>Parte da sobra de ${mesDeAno(m.ref).toLowerCase()}</p>
      <dl><div><dt>Pagou do bolso</dt><dd class="num">${brl(p.bolso)}</dd></div><div class="t"><dt>${p.recebe < 0 ? 'Precisa pôr' : 'Recebe ao todo'}</dt><dd class="num">${brl(Math.abs(p.recebe))}</dd></div></dl></section>`;
    const partes = `<div class="ferr"><p class="suave">A sobra é da empresa toda, de todos os sistemas. Quem pagou algo do bolso recebe de volta.</p><button class="btn peq" id="gDividir">Mudar a divisão</button></div><div class="socios">${m.partes.map(parte).join('')}</div>`;

    const doMes = Object.fromEntries(m.itens.map((x) => [x.gasto_id, x.valor]));
    const linhaG = (g) => {
      const n = g.pagamentos.length, enc = !!g.encerrado_em;
      const sub = enc ? `Encerrado em ${br(g.encerrado_em)}` : g.tipo === 'certo' ? `${brl(g.valor)} ${REPETE[g.repete][1]}${g.proximo ? ', próximo em ' + br(g.proximo) : ''}` : n ? `Último: ${brl(g.pagamentos[0].valor)} em ${br(g.pagamentos[0].data).slice(0, 5)}` : 'Nenhum valor anotado ainda';
      return `<div class="acao clic gasto${enc ? ' enc' : ''}" data-gver="${g.id}"><span class="ico ${g.investimento ? 'cheio' : 'roxo'}">${svg(ICONE[g.categoria] || 'alvo')}</span><div class="acao__info"><b>${esc(g.nome)}</b><span>${sub}<br>${esc(nomeS(g.sistema_id))}, ${esc(quem(g.pago_por))}</span></div>
        <div class="gasto__v"><b class="num">${brl(doMes[g.id] || 0)}</b><small>em ${curtoRef(m.ref).toLowerCase()}</small></div>${g.tipo === 'varia' && !enc ? `<button class="btn peq" data-ganotar="${g.id}">Anotar valor</button>` : ''}</div>`;
    };
    /* os que se repetem ou variam ficam aqui; a compra de uma vez só já aparece no mês dela. Encerrado vai para o fim */
    const fixos = d.gastos.filter((g) => (g.repete !== 'uma_vez' || g.proximo) && doSistema(g.sistema_id)).sort((a, b) => (!!a.encerrado_em - !!b.encerrado_em) || (doMes[b.id] || 0) - (doMes[a.id] || 0));
    const cadastrados = `<section class="cartao secao"><div class="secao__cab"><h2>Gastos que voltam todo mês ou todo ano</h2></div>${fixos.map(linhaG).join('') || '<p class="suave">Nenhum ainda. Exemplo: o domínio, R$ 40 por ano, ou o servidor, que muda todo mês.</p>'}</section>`;

    const cel = (v) => `<td class="num${neg(v)}">${brl(v)}</td>`;
    const meses = `<section class="cartao lista"><div class="secao__cab"><h2>Mês a mês</h2><span class="fraco">a empresa toda</span></div>
      <table class="stack"><thead><tr><th>Mês</th><th class="num">Ganhos</th><th class="num">Gastos</th><th class="num">Investimentos</th><th class="num">Miguel</th><th class="num">Lucas</th><th class="num">Sobrou</th></tr></thead><tbody>
      ${[...d.meses].reverse().map((x) => `<tr class="clic${x === m ? ' sel' : ''}" data-gmes="${x.ref}" tabindex="0"><td class="t1"><b>${nomeRef(x.ref)}</b>${x.ref === refHoje() ? ' <span class="tag">até agora</span>' : ''}${x.falta.length ? ' <span class="tag manual">falta anotar</span>' : ''}<small class="so-cel">Entrou ${brl(x.entrou)}, saiu ${brl(x.gasto)}</small></td>${cel(x.entrou)}${cel(x.manter)}${cel(x.investido)}${x.partes.map((p) => cel(p.lucro)).join('')}<td class="num t2${neg(x.sobra)}"><b>${brl(x.sobra)}</b></td></tr>`).join('')}
      <tr class="total"><td class="t1">Total desde o começo</td>${cel(d.total.entrou)}${cel(d.total.manter)}${cel(d.total.investido)}${d.total.partes.map((p) => cel(p.lucro)).join('')}<td class="num t2${neg(d.total.sobra)}">${brl(d.total.sobra)}</td></tr></tbody></table></section>`;

    const abas = [['lanc', 'Lançamentos', ls.length], ['contas', 'A pagar e fixos', abertas.length], ['socios', 'Miguel e Lucas'], ['meses', 'Mês a mês']];
    return {
      tit: 'Dinheiro', dir: `<button class="btn so-pc" id="gPlanilha" ${ls.length ? '' : 'disabled'}>${svg('baixar')}Planilha</button><button class="btn pri" data-lancarnovo>${svg('mais')}Lançar</button>`, palco,
      corpo: `${aviso}<div class="abas" role="tablist">${abas.map(([k, n, q]) => `<button class="aba${aba === k ? ' ativo' : ''}" role="tab" aria-selected="${aba === k}" data-gaba="${k}">${n}${q ? `<span>${q}</span>` : ''}</button>`).join('')}</div>
      ${{ lanc: tabela, contas: `<div class="grade ${aPagar ? 'g2i' : ''}">${aPagar}${cadastrados}</div>`, socios: partes, meses }[aba]}`,
    };
  }

  /** Planilha do que está na tela (mês e filtros), no formato que o Excel brasileiro abre direto */
  function planilha() {
    const m = mesAberto();
    /* texto que começa com = + - @ viraria fórmula ao abrir */
    const cel = (v) => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"`; };
    const linhas = [['Dia', 'Descrição', 'Tipo', 'Sistema', 'Quem pagou', 'Situação', 'Valor'].map(cel).join(';'),
      ...lista(m).map((l) => [cel(br(l.data)), cel(descricao(l)), cel(TIPOS[l.tipo][0]), cel(nomeS(l.sistema_id)), cel(l.quem ? (l.quem === 'equipe' ? 'Conta da equipe' : l.quem) : ''), cel(l.tipo === 'ganho' ? 'Recebido' : l.pago ? 'Pago' : 'A pagar'), (l.tipo === 'ganho' ? '' : '-') + dinheiro(l.valor)].join(';'))];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `neorq-${m.ref}${sis === 'todos' ? '' : '-' + nomeSis().toLowerCase().replace(/[^a-z0-9]+/g, '')}${tipo === 'tudo' ? '' : '-' + tipo}.csv`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Planilha baixada.');
  }

  /* ---------- painel lateral de um gasto ---------- */
  /** Uma cobrança na lista: se foi paga, os arquivos e o que dá para fazer */
  function cobranca(p) {
    const ver = (qual, nome, txt) => (nome ? `<a class="btn peq" href="/api/pagamentos/${p.id}/${qual}" target="_blank" rel="noopener" title="${esc(nome)}">${svg('clip')}${txt}</a>` : '');
    const situacao = p.pago_em ? C.pilula('p-paga', 'ok', 'Pago em ' + br(p.pago_em)) : devendo(p) ? C.pilula('p-varia', 'relogio', 'A pagar') : '';
    return `<div class="acao cobr"><div class="cobr__l"><b class="num">${brl(p.valor)}</b>${situacao}</div>
      <div class="cobr__s">Cobrado em ${br(p.data)} · ${esc(quem(p.pago_por))} · ${p.sozinho ? 'entrou sozinho' : 'anotado por ' + esc(p.criado_por)}${p.nota ? '<br>' + esc(p.nota) : ''}</div>
      <div class="cobr__b">${devendo(p) ? `<button class="btn peq pri" data-gpagar="${p.id}">${svg('ok', 2.2)}Marcar como pago</button>` : ''}${ver('comprovante', p.comprovante_nome, 'Comprovante')}${p.pago_em ? `<button class="btn peq fant" data-gpagar="${p.id}">${p.comprovante_nome ? `${svg('editar')}Pagamento` : `${svg('clip')}Pôr comprovante`}</button>` : ''}${ver('anexo', p.anexo_nome, 'Anexo')}${p.anexo_nome ? '' : `<button class="btn peq fant" data-gpag="${p.id}">${svg('clip')}Anexar</button>`}<button class="btn peq fant" data-gpag="${p.id}">${svg('editar')}${p.pago_em ? 'Cobrança' : 'Corrigir'}</button></div></div>`;
  }
  function abrirGasto(id) {
    const g = acharG(id); if (!g) return false;
    const enc = !!g.encerrado_em, certo = g.tipo === 'certo', pagos = g.pagamentos.filter((p) => p.pago_em), abertas = g.pagamentos.filter(devendo);
    const est = g.estimativa ? `${brl(g.estimativa)} por ${g.estimativa_por === 'dia' ? 'dia' : 'mês'}` : '';
    const dados = [
      ['Já pagaram', brl(soma(pagos)), abertas.length ? `falta pagar ${brl(soma(abertas))}` : plural(pagos.length, 'pagamento', 'pagamentos')],
      certo ? ['Próxima cobrança', g.proximo ? br(g.proximo) : 'Nenhuma', g.proximo ? 'entra sozinho na data' : enc ? 'gasto encerrado' : 'não se repete'] : ['Costuma dar', est || 'Não sabem', est ? 'usado na previsão do mês' : 'usa a média dos últimos meses'],
      ['Quem paga', g.pago_por === 'equipe' ? 'Conta da equipe' : esc(g.pago_por), g.pago_por === 'equipe' ? 'com o dinheiro das mensalidades' : 'do bolso, recebe de volta na sobra'],
      ['Cadastrado por', esc(g.criado_por || 'sistema'), certo ? '' : 'começou em ' + br(g.inicio)],
    ];
    gaveta(`<div class="gaveta__cab"><div style="flex:1"><small>${esc(g.categoria)}, ${esc(nomeS(g.sistema_id))}</small><h2>${esc(g.nome)}</h2><div class="selos">${selTipo(g.investimento ? 'investimento' : 'gasto')}${C.pilula(enc ? 'p-cancelada' : certo ? 'p-aberto' : 'p-varia', enc ? 'cancel' : certo ? 'repete' : 'pulso', enc ? 'Encerrado' : certo ? 'Valor certo' : 'Valor que varia')}</div></div><button class="fechar" data-fgav aria-label="Fechar">${svg('x')}</button></div>
     <div class="gaveta__corpo">${certo ? `<div class="gaveta__valor num">${brl(g.valor)}</div><p class="suave" style="margin:4px 0 0">${REPETE[g.repete][0]}${REPETE[g.repete][2] > 1 && M().repartir ? `. Nas contas entra ${brl(porMes(g))} por mês.` : ''}</p>` : ''}
      ${enc ? `<div class="aviso vm" style="margin:16px 0">${svg('cancel')}<span>Encerrado por ${esc(g.encerrado_por)} em ${br(g.encerrado_em)}. O que já foi cobrado continua nas contas.</span></div>` : ''}
      ${g.nota ? `<div class="aviso rx">${svg('mao')}<span>${esc(g.nota)}</span></div>` : ''}
      <div class="dados">${dados.map(([a, b, c]) => `<div><span>${a}</span><b>${b}</b>${c ? `<small>${c}</small>` : ''}</div>`).join('')}</div>
      <h3>Cobranças</h3>
      ${g.pagamentos.length ? g.pagamentos.map(cobranca).join('') : `<p class="fraco">${certo ? 'A primeira entra sozinha em ' + br(g.inicio) + '.' : 'Quando a cobrança vier, clique em Anotar valor.'}</p>`}
     </div>
     <div class="gaveta__pe">${!certo && !enc ? `<button class="btn pri" data-ganotar="${g.id}">${svg('mais', 2.2)}Anotar valor</button>` : ''}<button class="btn" data-geditar="${g.id}">${svg('editar')}Editar</button>
      ${enc ? `<button class="btn" data-greabrir="${g.id}">Voltar a usar</button>` : !certo || g.proximo ? `<button class="btn" data-gfim="encerrar" data-id="${g.id}">Encerrar</button>` : ''}<button class="btn nao" data-gfim="excluir" data-id="${g.id}">Excluir</button></div>`, 'g' + g.id);
    return true;
  }

  /* ---------- janelas ---------- */
  const opcoes = (lista, atual) => lista.map(([v, t, info]) => `<option value="${esc(v)}" ${String(v) === String(atual) ? 'selected' : ''}${info ? ` data-info="${esc(info)}"` : ''}>${esc(t)}</option>`).join('');
  const campo = (id, rot, html, inteiro) => `<div${inteiro ? ' class="inteiro"' : ''}><label class="rot" for="${id}">${rot}</label>${html}</div>`;
  const selQuem = (id, atual) => `<select class="campo" id="${id}">${opcoes([['equipe', 'Conta da equipe'], ...SOCIOS.map((s) => [s, s, 'do bolso'])], atual)}</select>`;
  const campoAnexo = (rot, dica = 'A nota ou o print da cobrança.') => campo('gAnexo', rot, `<input class="campo" type="file" id="gAnexo" accept="image/jpeg,image/png,image/webp,application/pdf"><small class="fraco">${dica} Foto (JPG, PNG) ou PDF, até 8 MB.</small>`, true);
  /** Caixinha para tirar o arquivo que já está guardado */
  const tirar = (nome, rot) => (nome ? `<div class="motivos"><label><input type="checkbox" id="gTirar"><span>${rot} <small>(${esc(nome)})</small></span></label></div>` : '');
  const tirarArquivo = () => ($('#gTirar')?.checked ? null : undefined);
  /** Lê o arquivo escolhido na janela (undefined = nenhum). Arquivo errado avisa com a mensagem certa */
  async function arquivoEscolhido(oque) {
    const arq = $('#gAnexo')?.files[0];
    if (!arq) return undefined;
    if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(arq.type)) throw new Error(`${oque} precisa ser uma foto (JPG, PNG) ou um PDF.`);
    if (arq.size > 8 * 1024 * 1024) throw new Error(`${oque} passa de 8 MB.`);
    return { nome: arq.name, tipo: arq.type, arquivo_base64: await lerArquivo(arq) };
  }
  const pe = (id, txt, dataId, extra = '') => `<div class="erro" id="gErro"></div><div class="pe">${extra}<button class="btn" data-fechar>Voltar</button><button class="btn pri" id="${id}" data-id="${dataId || ''}">${txt}</button></div>`;

  const selSis = (id, atual) => `<select class="campo" id="${id}">${opcoes([['', 'neorq (geral)', 'da empresa'], ...C.dados().sistemas.map((x) => [x.id, x.nome])], atual ?? '')}</select>`;
  /** Sistema que já vem escolhido num lançamento novo: o do filtro da tela */
  const sisPadrao = () => (C.rota() === 'gastos' && +sis ? +sis : null);

  function formGasto(tipo, id, inv = false) {
    const g = id ? acharG(id) : inv ? { nome: '', categoria: 'Equipamento', tipo, repete: 'uma_vez', pago_por: 'equipe', estimativa_por: 'mes', inicio: hoje(), investimento: true, sistema_id: sisPadrao() } : { nome: '', categoria: tipo === 'varia' ? 'Servidor' : 'Domínio', tipo, repete: 'ano', pago_por: 'equipe', estimativa_por: 'dia', inicio: hoje(), sistema_id: sisPadrao() };
    const certo = g.tipo === 'certo', v = (x) => (x ? dinheiro(x) : '');
    const tipoCard = (t, tit, sub) => `<label><input type="radio" name="gTipo" value="${t}" ${g.tipo === t ? 'checked' : ''}><span><b>${tit}</b><small>${sub}</small></span></label>`;
    abrir(`${cab(`${id ? 'Editar' : 'Novo'} ${g.investimento ? 'investimento' : 'gasto'}`, id ? esc(g.nome) : g.investimento ? 'O que vocês compram para a empresa crescer' : 'O que vocês pagam para manter os sistemas e a empresa')}
     ${id ? '' : `<div class="motivos tipos">${tipoCard('certo', 'Valor certo', 'Já sabem quanto custa. Ex.: domínio, R$ 40 por ano.')}${tipoCard('varia', 'Valor que varia', 'Só sabem quando cobram. Ex.: Neon e Render.')}</div>`}
     <div class="campos">${campo('gNome', g.investimento ? 'O que é' : 'Nome do gasto', `<input class="campo" id="gNome" maxlength="80" value="${esc(g.nome)}" placeholder="${g.investimento ? 'Ex.: Impressora para demonstração' : certo ? 'Ex.: Domínio neorq.com.br' : 'Ex.: Neon'}">`)}
      ${campo('gCat', 'Categoria', `<select class="campo" id="gCat">${opcoes(M().categorias.map((c) => [c, c]), g.categoria)}</select>`)}
      ${certo ? campo('gValor', 'Valor de cada cobrança', `<input class="campo" id="gValor" inputmode="decimal" value="${v(g.valor)}" placeholder="0,00">`)
        + (id ? '' : campo('gRepete', 'Quando se repete', `<select class="campo" id="gRepete">${opcoes(Object.entries(REPETE).map(([k, x]) => [k, x[0]]), g.repete)}</select>`) + campo('gInicio', 'Data da primeira cobrança', `<input class="campo" type="date" id="gInicio" value="${g.inicio}">`))
        : campo('gEst', 'Costuma dar quanto? (opcional)', `<input class="campo" id="gEst" inputmode="decimal" value="${v(g.estimativa)}" placeholder="Ex.: 3,70">`)
        + campo('gEstPor', 'Esse valor é', `<select class="campo" id="gEstPor">${opcoes([['dia', 'Por dia'], ['mes', 'Por mês']], g.estimativa_por)}</select>`)
        + (id ? '' : campo('gInicio', 'Usam desde quando', `<input class="campo" type="date" id="gInicio" value="${g.inicio}" max="${hoje()}">`))}
      ${campo('gSis', 'De qual sistema', selSis('gSis', g.sistema_id))}
      ${campo('gQuem', 'Quem paga', selQuem('gQuem', g.pago_por))}
      ${campo('gNota', 'Anotação (opcional)', `<input class="campo" id="gNota" maxlength="300" value="${esc(g.nota || '')}">`, true)}
      ${certo && !id ? campoAnexo('Anexo da primeira cobrança (opcional)') : ''}</div>
     <div class="motivos"><label><input type="checkbox" id="gInv" ${g.investimento ? 'checked' : ''}><span><b>É um investimento</b><br><small>Dinheiro para crescer, como equipamento e divulgação. Aparece separado dos gastos de manter.</small></span></label></div>
     <div id="gPrevia" data-tipo="${g.tipo}" data-id="${id || ''}"></div>${pe('gSalvar', 'Salvar', id)}`);
    previa();
  }
  /* Explica, enquanto preenche, como o gasto vai entrar nas contas */
  function previa() {
    const cx = $('#gPrevia'); if (!cx) return;
    let t = '';
    if (cx.dataset.tipo === 'certo') {
      const val = reais($('#gValor').value), g = cx.dataset.id ? acharG(cx.dataset.id) : null, rep = REPETE[g ? g.repete : $('#gRepete').value], ini = $('#gInicio')?.value;
      if (g) t = val !== g.valor && val > 0 ? `O valor novo vale para as próximas cobranças${g.proximo ? `, a partir de ${br(g.proximo)}` : ''}. As que já entraram continuam com o valor de antes.` : 'Mudar o valor ou quem paga vale para as próximas cobranças. As que já entraram continuam como estão.';
      else if (val > 0 && ini) {
        t = `${brl(val)} ${rep[1]}. ${ini > hoje() ? `A primeira entra sozinha em ${br(ini)}.` : rep[0] === 'Uma vez só' ? `Entra em ${nomeRef(ini.slice(0, 7))}.` : `A primeira entra em ${br(ini)} e as próximas entram sozinhas.`}`;
        if (rep[2] > 1) t += M().repartir ? ` Nas contas pesa ${brl(val / rep[2])} por mês, de ${nomeRef(ini.slice(0, 7))} a ${nomeRef(somaRef(ini.slice(0, 7), rep[2] - 1))}.` : ' Nas contas entra inteiro no mês da cobrança.';
      }
    } else {
      const est = reais($('#gEst').value), porDia = $('#gEstPor').value === 'dia';
      t = 'Não entra nada sozinho: quando vier a cobrança, clique em Anotar valor. Se um mês acabar sem valor, a tela avisa.';
      if (est > 0) t = `${porDia ? `${brl(est)} por dia dá uns ${brl(est * diasMes(refHoje()))} neste mês. ` : ''}Esse valor só serve para a previsão. ${t}`;
    }
    cx.innerHTML = t ? `<div class="aviso az">${svg('cal')}<span>${esc(t)}</span></div>` : '';
  }

  /* Ganho avulso: o que entra fora da mensalidade */
  function formGanho(id) {
    const g = id ? M().ganhos.find((x) => x.id === +id) : { descricao: '', data: hoje(), sistema_id: sisPadrao(), restaurante_id: null, nota: '' };
    const clientes = C.dados().restaurantes.filter((r) => r.ativo || r.id === g.restaurante_id);
    abrir(`${cab(id ? 'Editar ganho' : 'Novo ganho', 'O que entra fora da mensalidade, como taxa de implantação')}
     <div class="campos">${campo('gaDesc', 'De onde veio', `<input class="campo" id="gaDesc" maxlength="120" value="${esc(g.descricao)}" placeholder="Ex.: Implantação do sistema">`, true)}
      ${campo('gaValor', 'Valor', `<input class="campo" id="gaValor" inputmode="decimal" value="${g.valor ? dinheiro(g.valor) : ''}" placeholder="0,00">`)}
      ${campo('gaData', 'Dia em que caiu', `<input class="campo" type="date" id="gaData" value="${g.data}" max="${hoje()}">`)}
      ${campo('gaCli', 'Cliente (opcional)', `<select class="campo" id="gaCli">${opcoes([['', 'Nenhum'], ...clientes.map((r) => [r.id, r.nome, nomeS(r.sistema_id)])], g.restaurante_id ?? '')}</select>`)}
      ${campo('gaSis', 'De qual sistema', selSis('gaSis', g.sistema_id))}
      ${campo('gaNota', 'Anotação (opcional)', `<input class="campo" id="gaNota" maxlength="300" value="${esc(g.nota || '')}">`, true)}</div>
     ${id ? `<p class="fraco" style="margin-top:12px">Anotado por ${esc(g.criado_por)}.</p>` : ''}
     ${pe('gaSalvar', id ? 'Salvar' : 'Anotar ganho', id, id ? `<button class="btn nao" id="gaExcluir" data-id="${id}" style="margin-right:auto">Excluir</button>` : '')}`);
    sistemaDoCliente();
  }
  /* o ganho de um cliente é sempre do sistema dele */
  function sistemaDoCliente() {
    const r = acharR($('#gaCli').value), s = $('#gaSis');
    s.disabled = !!r; if (r) s.value = r.sistema_id;
    window.Escolha.atualizar(s);
  }

  /** O botão Lançar: escolhe o que vai anotar */
  function escolherLancamento() {
    const op = (qual, cls, ic, t, s) => `<button data-glancar="${qual}"><span class="ico ${cls}">${svg(ic)}</span><span><b>${t}</b><small>${s}</small></span></button>`;
    abrir(`${cab('O que vocês querem lançar?')}<div class="lancar">
      ${op('ganho', '', 'subiu', 'Ganho', 'Dinheiro que entrou fora da mensalidade, como uma implantação')}
      ${op('gasto', 'roxo', 'desceu', 'Gasto', 'O que mantém os sistemas: servidor, domínio, internet')}
      ${op('investimento', 'cheio', 'broto', 'Investimento', 'O que faz a empresa crescer: equipamento, divulgação')}
      ${op('fatura', '', 'doc', 'Mensalidade à mão', 'A fatura de um cliente, sem esperar a cobrança automática')}</div>`);
  }

  function formPagamento(gid, pid, ref) {
    const { g, p } = pid ? acharP(pid) : { g: acharG(gid), p: null };
    /* mês fechado que ficou sem valor: já abre com o último dia dele */
    const data = p ? p.data : ref && ref < refHoje() ? `${ref}-${diasMes(ref)}` : hoje(), mesP = data.slice(0, 7);
    const ja = g.pagamentos.filter((x) => x.data.slice(0, 7) === mesP);
    abrir(`${cab(p ? 'Corrigir cobrança' : 'Anotar valor', esc(g.nome))}
     ${!p && ja.length ? `<p class="suave" style="margin:6px 0 0">${nomeRef(mesP)} já tem ${brl(ja.reduce((s, x) => s + x.valor, 0))}, em ${plural(ja.length, 'anotação', 'anotações')}. O valor novo soma com isso.</p>` : ''}
     <div class="campos">${campo('gpValor', 'Valor cobrado, em reais', `<input class="campo" id="gpValor" inputmode="decimal" value="${p ? dinheiro(p.valor) : ''}" placeholder="0,00">`)}
      ${campo('gpData', 'Data da cobrança', `<input class="campo" type="date" id="gpData" value="${data}" max="${hoje()}">`)}
      ${campo('gpQuem', 'Quem paga', selQuem('gpQuem', p ? p.pago_por : g.pago_por))}
      ${campo('gpNota', 'Anotação (opcional)', `<input class="campo" id="gpNota" maxlength="300" value="${esc(p?.nota || '')}">`)}
      ${campoAnexo(p?.anexo_nome ? 'Trocar o anexo (opcional)' : 'Anexo (opcional)')}</div>
     ${tirar(p?.anexo_nome, 'Tirar o anexo atual')}
     ${p ? '' : `<div class="aviso az">${svg('escudo')}<span>Entra como "a pagar". Quando pagar a fatura do cartão, clique em Marcar como pago. Se a cobrança é em dólar, anote quanto dá em reais e acerte o valor ao pagar. Mês sem cobrança: anote 0.</span></div>`}
     ${pe('gpSalvar', p ? 'Salvar' : 'Anotar', p ? '' : g.id, p ? `<button class="btn nao" id="gpExcluir" data-pid="${p.id}" style="margin-right:auto">Excluir</button>` : '')}`);
    $('#gpSalvar').dataset.pid = p ? p.id : '';
  }

  /* Marcar como pago, ou corrigir o pagamento já marcado */
  function formPagar(pid) {
    const { g, p } = acharP(pid), ja = !!p.pago_em;
    abrir(`${cab(ja ? 'Corrigir pagamento' : 'Marcar como pago', `${esc(g.nome)} · cobrado em ${br(p.data)}`)}
     <div class="campos">${campo('gkValor', 'Valor pago, em reais', `<input class="campo" id="gkValor" inputmode="decimal" value="${dinheiro(p.valor)}">`)}
      ${campo('gkData', 'Dia do pagamento', `<input class="campo" type="date" id="gkData" value="${p.pago_em || hoje()}" min="${p.data}" max="${hoje()}">`)}
      ${campo('gkQuem', 'Quem pagou', selQuem('gkQuem', p.pago_por), true)}
      ${campoAnexo(p.comprovante_nome ? 'Trocar o comprovante (opcional)' : 'Comprovante (opcional)', 'O comprovante do pagamento ou a fatura do cartão.')}</div>
     ${tirar(p.comprovante_nome, 'Tirar o comprovante atual')}
     ${ja ? '' : `<div class="aviso az">${svg('carteira')}<span>Se o valor que veio na fatura do cartão foi outro, acerte aqui. As contas do mês da cobrança mudam junto.</span></div>`}
     ${pe('gkSalvar', ja ? 'Salvar' : 'Marcar como pago', p.id, ja ? `<button class="btn nao" id="gkDesfazer" data-pid="${p.id}" style="margin-right:auto">Ainda não foi pago</button>` : '')}`);
  }

  function formFim(acao, id) {
    const g = acharG(id), enc = acao === 'encerrar', total = g.pagamentos.reduce((s, p) => s + p.valor, 0);
    abrir(`${cab(enc ? 'Encerrar gasto' : 'Excluir gasto', esc(g.nome))}
     <p class="suave" style="margin:6px 0 0">${enc ? 'Use quando vocês pararam de usar. Não entra mais nada, e o que já foi cobrado continua nas contas dos meses.' : `Use só se foi cadastrado por engano. Ele sai de todos os meses${total ? `, e os ${brl(total)} já cobrados somem das contas` : ''}. Se vocês só pararam de usar, prefira Encerrar.`}</p>
     <div class="erro" id="gErro"></div><div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn nao" id="gFimOk" data-acao="${acao}" data-id="${g.id}">${enc ? 'Encerrar' : 'Excluir'} ${esc(g.nome)}</button></div>`);
  }

  function formDivisao() {
    const d = M(), at = refHoje(), pcAt = d.meses.at(-1).pc, ult = d.divisoes.at(-1);
    const meses = [...d.meses.map((m) => m.ref).slice(-6), proxRef(at)];
    abrir(`${cab('Como dividir a sobra', 'A parte de cada um depois de tirar os gastos')}
     <div class="campos">${campo('gdM', 'Parte do Miguel (%)', `<input class="campo" id="gdM" inputmode="decimal" value="${String(pcAt).replace('.', ',')}">`)}
      ${campo('gdL', 'Parte do Lucas (%)', `<input class="campo" id="gdL" inputmode="decimal" value="${String(100 - pcAt).replace('.', ',')}">`)}
      ${campo('gdDesde', 'Vale a partir de', `<select class="campo" id="gdDesde">${opcoes(meses.map((r) => [r, nomeRef(r), r === at ? 'este mês' : '']), at)}</select>`, true)}</div>
     <label class="rot" style="margin-top:18px">Gasto que cobre vários meses, como o domínio anual</label>
     <div class="motivos" style="margin-top:0"><label><input type="radio" name="gdRep" value="1" ${d.repartir ? 'checked' : ''}><span><b>Um pedaço em cada mês</b><br><small class="suave">R$ 40 por ano pesa R$ 3,33 por mês.</small></span></label>
      <label><input type="radio" name="gdRep" value="" ${d.repartir ? '' : 'checked'}><span><b>Inteiro no mês da cobrança</b><br><small class="suave">Os R$ 40 saem todos da sobra daquele mês.</small></span></label></div>
     ${ult?.por ? `<p class="fraco" style="margin:12px 0 0">Última mudança: ${esc(ult.por)}, ${pc(ult.miguel)} para o Miguel desde ${nomeRef(ult.desde)}.</p>` : ''}${pe('gdSalvar', 'Salvar')}`);
  }

  /* ---------- cliques ---------- */
  /* Grava; se der erro, mostra dentro da janela (ou no aviso de baixo, se não tem janela) */
  const gravar = (b, fn) => fazer(b, async () => { try { await fn(); } catch (e) { const x = $('#gErro'); if (x) x.textContent = e.message; else throw e; } });
  const erro = (t, id) => { $('#gErro').textContent = t; $(id)?.focus(); };

  const CLIQUES = {
    '[data-ganotar]': (b) => formPagamento(b.dataset.ganotar, null, b.dataset.ref),
    '[data-gpagar]': (b) => formPagar(b.dataset.gpagar),
    '[data-gpag]': (b) => formPagamento(null, b.dataset.gpag),
    '#gPlanilha': planilha,
    '[data-gtipo]': (b) => { tipo = b.dataset.gtipo; render(); },
    '[data-gaba]': (b) => { aba = b.dataset.gaba; render(); },
    /* vem do Início e da conta do mês: abre a parte certa, já filtrada */
    '[data-irtipo]': (b) => { const t = b.dataset.irtipo; if (t === 'socios' || t === 'contas') aba = t; else { aba = 'lanc'; tipo = t; } if (C.rota() === 'gastos') render(); else { sis = 'todos'; C.ir('gastos'); } },
    '[data-gsis]': (b) => { sis = b.dataset.gsis; render(); },
    '[data-gganho]': (b) => formGanho(b.dataset.gganho),
    '[data-glancar]': (b) => { const q = b.dataset.glancar; if (q === 'ganho') formGanho(); else if (q === 'fatura') C.lancarFatura(); else formGasto('certo', null, q === 'investimento'); },
    '#gaSalvar': (b) => {
      const id = b.dataset.id, corpo = { descricao: $('#gaDesc').value.trim(), valor: reais($('#gaValor').value), data: $('#gaData').value, sistema_id: $('#gaSis').value || null, restaurante_id: $('#gaCli').value || null, nota: $('#gaNota').value };
      if (!corpo.descricao) return erro('Escreva de onde veio o ganho.', '#gaDesc');
      if (!(corpo.valor > 0)) return erro('Confira o valor. Exemplo: 600,00', '#gaValor');
      if (!corpo.data) return erro('Escolha o dia.', '#gaData');
      return gravar(b, async () => { await api(id ? '/ganhos/' + id : '/ganhos', corpo, id ? 'PUT' : 'POST'); fechar(); await carregar(); toast(id ? 'Ganho salvo.' : 'Ganho anotado.'); });
    },
    '#gaExcluir': (b) => {
      if (!b.dataset.certeza) { b.dataset.certeza = '1'; b.textContent = 'Clique de novo para excluir'; return null; }
      return gravar(b, async () => { await api(`/ganhos/${b.dataset.id}/excluir`, {}); fechar(); await carregar(); toast('Ganho excluído. Saiu das contas.'); });
    },
    '[data-geditar]': (b) => formGasto(null, b.dataset.geditar),
    '[data-gfim]': (b) => formFim(b.dataset.gfim, b.dataset.id),
    '[data-gmes]': (b) => { mes = b.dataset.gmes || null; render(); if (b.tagName === 'TR') window.scrollTo(0, 0); },
    '[data-gver]': (b) => abrirGasto(b.dataset.gver),
    '#gDividir': formDivisao,
    '[data-greabrir]': (b) => gravar(b, async () => { await api(`/gastos/${b.dataset.greabrir}/reabrir`, {}); await carregar(); toast('Voltou a contar a partir de hoje.'); }),
    '#gSalvar': (b) => {
      const tipo = $('#gPrevia').dataset.tipo, id = b.dataset.id;
      const corpo = { tipo, nome: $('#gNome').value.trim(), categoria: $('#gCat').value, pago_por: $('#gQuem').value, nota: $('#gNota').value, sistema_id: $('#gSis').value || null, investimento: $('#gInv').checked };
      if (!corpo.nome) return erro('Escreva o nome.', '#gNome');
      if (tipo === 'certo') {
        corpo.valor = reais($('#gValor').value);
        if (!(corpo.valor > 0)) return erro('Confira o valor. Exemplo: 40,00', '#gValor');
        if (!id) corpo.repete = $('#gRepete').value;
      } else if ($('#gEst').value.trim()) {
        corpo.estimativa = reais($('#gEst').value); corpo.estimativa_por = $('#gEstPor').value;
        if (!(corpo.estimativa > 0)) return erro('Confira quanto costuma dar, ou deixe vazio. Exemplo: 3,70', '#gEst');
      }
      if (!id) { corpo.inicio = $('#gInicio').value; if (!corpo.inicio) return erro('Escolha a data.', '#gInicio'); }
      return gravar(b, async () => {
        corpo.anexo = await arquivoEscolhido('O anexo');
        const j = await api(id ? '/gastos/' + id : '/gastos', corpo, id ? 'PUT' : 'POST');
        fechar(); await carregar(); if (!id) abrirGasto(j.id); toast(id ? 'Salvo.' : corpo.investimento ? 'Investimento cadastrado.' : 'Gasto cadastrado.');
      });
    },
    '#gpSalvar': (b) => {
      const corpo = { valor: reais($('#gpValor').value), data: $('#gpData').value, pago_por: $('#gpQuem').value, nota: $('#gpNota').value }, pid = b.dataset.pid;
      if (Number.isNaN(corpo.valor)) return erro('Confira o valor. Exemplo: 3,70', '#gpValor');
      if (!corpo.data) return erro('Escolha a data.', '#gpData');
      return gravar(b, async () => {
        corpo.anexo = await arquivoEscolhido('O anexo') ?? tirarArquivo();
        await api(pid ? '/pagamentos/' + pid : `/gastos/${b.dataset.id}/pagamentos`, corpo, pid ? 'PUT' : 'POST');
        fechar(); await carregar(); toast(pid ? 'Cobrança corrigida.' : 'Valor anotado. Está em A pagar.');
      });
    },
    '#gkSalvar': (b) => {
      const corpo = { valor: reais($('#gkValor').value), pago_em: $('#gkData').value, pago_por: $('#gkQuem').value };
      if (!(corpo.valor > 0)) return erro('Confira o valor pago. Exemplo: 21,69', '#gkValor');
      if (!corpo.pago_em) return erro('Escolha o dia do pagamento.', '#gkData');
      return gravar(b, async () => {
        corpo.comprovante = await arquivoEscolhido('O comprovante') ?? tirarArquivo();
        await api(`/pagamentos/${b.dataset.id}/pagar`, corpo); fechar(); await carregar(); toast('Marcado como pago.');
      });
    },
    '#gkDesfazer': (b) => {
      if (!b.dataset.certeza) { b.dataset.certeza = '1'; b.textContent = 'Clique de novo: o comprovante sai junto'; return null; }
      return gravar(b, async () => { await api(`/pagamentos/${b.dataset.pid}/desfazer-pago`, {}); fechar(); await carregar(); toast('Voltou para A pagar.'); });
    },
    '#gpExcluir': (b) => {
      if (!b.dataset.certeza) { b.dataset.certeza = '1'; b.textContent = 'Clique de novo para excluir'; return null; }
      return gravar(b, async () => { await api(`/pagamentos/${b.dataset.pid}/excluir`, {}); fechar(); await carregar(); toast('Cobrança excluída. Saiu das contas.'); });
    },
    '#gFimOk': (b) => gravar(b, async () => {
      const { acao, id } = b.dataset;
      await api(`/gastos/${id}/${acao}`, {}); fechar(); if (acao === 'excluir') fecharGaveta();
      await carregar(); toast(acao === 'excluir' ? 'Gasto excluído.' : 'Gasto encerrado.');
    }),
    '#gdSalvar': (b) => {
      const v = reais($('#gdM').value), at = refHoje(), desde = $('#gdDesde').value, corpo = { repartir: !!document.querySelector('[name=gdRep]:checked').value };
      if (!(v >= 0 && v <= 100)) return erro('A parte de cada um vai de 0 a 100.', '#gdM');
      /* só grava uma divisão nova se mexeu nela */
      if (v !== M().meses.at(-1).pc || desde !== at) Object.assign(corpo, { miguel: v, desde });
      return gravar(b, async () => { await api('/divisao', corpo, 'PUT'); fechar(); await carregar(); toast('Divisão salva.'); });
    },
  };
  document.addEventListener('click', (e) => {
    if (!C.dados()) return;
    /* o botão mais de dentro vale (Anotar valor fica dentro da linha que abre o gasto) */
    for (let el = e.target; el && el !== document; el = el.parentElement)
      for (const sel in CLIQUES) if (el.matches(sel)) { if (!el.disabled) CLIQUES[sel](el); return; }
  });
  document.addEventListener('input', (e) => {
    if (['gValor', 'gEst'].includes(e.target.id)) previa();
    /* as duas partes sempre somam 100 */
    const outro = { gdM: '#gdL', gdL: '#gdM' }[e.target.id];
    if (outro) { const v = reais(e.target.value); $(outro).value = v >= 0 && v <= 100 ? String(Math.round((100 - v) * 100) / 100).replace('.', ',') : ''; }
  });
  document.addEventListener('change', (e) => {
    if (e.target.id === 'gAnexo') $('#gErro').textContent = '';
    if (e.target.id === 'gaCli') sistemaDoCliente();
    if (e.target.name === 'gTipo') { const nome = $('#gNome').value, inv = $('#gInv').checked, s = $('#gSis').value; formGasto(e.target.value, null, inv); $('#gNome').value = nome; $('#gSis').value = s; window.Escolha.atualizar($('#gSis')); }
    if (['gRepete', 'gInicio', 'gEstPor'].includes(e.target.id)) previa();
  });

  return { tela, abrirGasto, faltas, mesAberto, escolherLancamento, filtrar: (s) => { sis = s; tipo = 'tudo'; aba = 'lanc'; } };
};
