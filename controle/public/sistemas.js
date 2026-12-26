/* Os sistemas da neorq no Controle: a tela Sistemas, o cadastro de cliente novo (de qualquer sistema) e a ligação com o outro sistema
   (números, link, senha nova, suspender). O app.js chama telaSistemas(...) e passa as ferramentas dele.
   Os dados do outro sistema são buscados à parte: se ele estiver fora do ar, o resto da tela funciona igual. */
window.telaSistemas = (C) => {
  const { $, esc, brl, br, dia, svg, marca, pilula, nomeRef, curtoRef, proxRef, antRef, vencDe, dinheiro, num, plural, quantos, maiuscula, acharS, acharR, textoPromo, mensagem, api, carregar, fazer, toast, ir, abrir, fechar, cab, render } = C;
  const D = () => C.dados();
  /* o que cada sistema ligado pede ao criar o cliente. Um sistema novo com outros campos entra aqui */
  const PEDE = { societyclub: { link: 'Link dos sócios', antes: '/socio/', cor: 'Cor do clube', quem: 'dos sócios' } };
  const CORES = [['#0B6E8F', 'Azul'], ['#1D4ED8', 'Azul forte'], ['#0F766E', 'Verde água'], ['#15803D', 'Verde'], ['#7E22CE', 'Roxo'], ['#B91C1C', 'Vermelho'], ['#C2410C', 'Laranja'], ['#334155', 'Cinza']];

  /* ---------- o que vem do outro sistema ---------- */
  const fora = {}; // { [sistema_id]: { em, clientes | erro } }
  async function buscar(id, denovo) {
    const f = fora[id] ||= {};
    if (f.indo || (!denovo && f.em && Date.now() - f.em < 60000)) return;
    f.indo = true;
    try { f.clientes = (await api(`/sistemas/${id}/clientes`)).clientes; f.erro = null; } catch (e) { f.erro = e.message; } finally { f.indo = false; f.em = Date.now(); }
    /* só refaz a tela se ela mostra isso e ninguém está escrevendo */
    if (D() && (['clientes', 'sistemas'].includes(C.rota()) || C.rota().startsWith('r-')) && !$('#fundoJ').classList.contains('on')) render();
  }
  const ligados = () => D().sistemas.filter((s) => s.ligado);
  const la = (r) => fora[r.sistema_id]?.clientes?.find((x) => x.id === r.externo_id);
  /** Clientes que existem no outro sistema e ainda não estão no Controle */
  const soltos = (s) => (fora[s.id]?.clientes || []).filter((x) => !D().restaurantes.some((r) => r.sistema_id === s.id && r.externo_id === x.id));

  function faltam(filtro) {
    return ligados().filter((s) => filtro === 'todos' || +filtro === s.id).map((s) => {
      buscar(s.id);
      const l = soltos(s); if (!l.length) return '';
      return `<div class="faixa">${marca(s)}<div><b>${quantos(s, l.length)} do ${esc(s.nome)} ainda não ${l.length === 1 ? 'está' : 'estão'} aqui</b>Traga para cobrar a mensalidade. Nada muda para o ${esc(s.cliente_um)}.</div>
        <div class="faixa__b">${l.slice(0, 4).map((x) => `<button class="btn peq" data-strazer="${esc(x.id)}" data-sis="${s.id}">Trazer ${esc(x.nome)}</button>`).join('')}${l.length > 4 ? `<span>e mais ${l.length - 4}</span>` : ''}</div></div>`;
    }).join('');
  }

  /** Títulos, pessoas, link e acesso do cliente lá, com os botões. "ficha" = na página dele (com mais explicação) */
  function noOutro(r, s, ficha) {
    if (!r.externo_id) return `<p class="suave">${maiuscula(s.cliente_um)} cadastrado só na cobrança, sem ligação com o ${esc(s.nome)}.</p><button class="btn cheio" data-scriar="${r.id}">${svg('mais')}Criar no ${esc(s.nome)}</button>${soltos(s).length ? `<button class="btn cheio" data-sligar="${r.id}">${svg('ligar')}Ligar a um que já existe</button>` : ''}`;
    buscar(s.id);
    const x = la(r), f = fora[s.id], susp = x ? x.situacao === 'suspenso' : !!r.suspenso_em;
    const quem = PEDE[s.codigo]?.quem;
    const numeros = x ? x.numeros.map((n) => `<div class="kv"><span>${esc(n.nome)}</span><b>${n.valor.toLocaleString('pt-BR')}</b></div>`).join('') + (x.link ? `<div class="kv"><span>Link ${quem || ''}</span><a href="${esc(x.link)}" target="_blank" rel="noopener">${esc(x.link.replace(/^https?:\/\/[^/]+/, '') || x.link)}</a></div>` : '')
      : `<p class="suave" style="padding:4px 0 12px">${!f?.em ? `Buscando no ${esc(s.nome)}...` : f.erro ? esc(f.erro) : `Este ${esc(s.cliente_um)} não apareceu no ${esc(s.nome)}.`}${f?.em ? ` <button class="btn peq" data-sdenovo="${s.id}">Tentar de novo</button>` : ''}</p>`;
    return `${numeros}<div class="kv"><span>Acesso</span>${susp ? pilula('p-vencida', 'cadeado', 'Suspenso') : pilula('p-paga', 'aberto', 'Liberado')}</div>
      ${susp && r.suspenso_em ? `<p class="fraco" style="margin:0 0 4px">Suspenso em ${br(dia(r.suspenso_em))} por ${esc(r.suspenso_por)}: ${esc(r.suspenso_motivo)}</p>` : ''}
      <button class="btn cheio" data-ssenha="${r.id}">${svg('chave')}Nova senha do administrador</button>
      ${susp ? `<button class="btn cheio pri" data-sreativar="${r.id}">${svg('aberto')}Liberar o acesso</button>` : `<button class="btn cheio nao" data-ssuspender="${r.id}">${svg('cadeado')}Suspender acesso</button>`}
      ${susp ? '' : `<p class="fraco">Suspender fecha a entrada do ${esc(s.cliente_um)}${quem ? ' e ' + quem : ''}. Os dados ficam guardados.</p>`}`;
  }
  const blocoPainel = (r, s) => (s.ligado || r.externo_id ? `<h3>No ${esc(s.nome)}</h3>${noOutro(r, s)}`
    : r.chave_fim ? `<h3>No ${esc(s.nome)}</h3><div class="kv"><span>Mensalidade no painel dele</span>${pilula('p-paga', 'ligar', 'Ligada')}</div>` : '');
  /* Chave: é com ela que o sistema do cliente busca as faturas e manda o comprovante. No Fomito cada restaurante tem a sua */
  function blocoFicha(r, s) {
    const chave = `<section class="cartao secao"><div class="secao__cab"><h2>Mensalidade no painel do cliente</h2></div>
      <div class="chave-box"><span class="ico ${r.chave_fim ? 'verde' : ''}">${svg('chave')}</span><div style="flex:1"><b>${r.chave_fim ? 'Chave em uso' : 'Sem chave'}</b><br>${r.chave_fim ? `<code>…${esc(r.chave_fim)}</code>` : `<span class="fraco">O cliente não vê as faturas no painel</span>`}</div><button class="btn peq" data-chave="${r.id}">${r.chave_fim ? 'Gerar chave nova' : 'Gerar chave'}</button></div>
      <p class="suave" style="margin-top:14px">${s.codigo === 'fomito' ? 'A chave é colada no painel do restaurante, em Configurações › Financeiro.' : 'A chave fica na configuração do sistema do cliente.'} É com ela que o painel dele mostra as faturas e manda os comprovantes para cá.</p>
      ${r.chave_fim ? `<div class="aviso am">${svg('alerta')}<span>Gerar uma chave nova faz a antiga parar na hora. Só gere se a antiga se perdeu ou vazou.</span></div>` : ''}</section>`;
    const outro = s.ligado || r.externo_id ? `<section class="cartao secao"><div class="secao__cab"><h2>No ${esc(s.nome)}</h2></div>${noOutro(r, s, true)}</section>` : '';
    return `<div class="grade">${outro}${chave}</div>`;
  }

  /* ---------- primeiro acesso: a senha aparece uma vez só ---------- */
  let acesso = null;
  function mostrarAcesso(r, s, a, novo) {
    acesso = { r, s, a };
    abrir(`${cab(novo ? `${maiuscula(s.cliente_um)} criado no ${esc(s.nome)}` : 'Senha nova do administrador', esc(r.nome))}
     <p style="margin-top:8px">Mande estes dados para ${esc(r.responsavel || 'o administrador')}. <b>A senha só aparece agora</b>: ela não fica guardada em lugar nenhum.</p>
     <div class="acesso">${a.link ? `<div class="kv"><span>Onde entra</span><a href="${esc(a.link)}" target="_blank" rel="noopener">${esc(a.link)}</a></div>` : ''}<div class="kv"><span>Usuário</span><b>${esc(a.usuario)}</b></div><div class="kv"><span>Senha provisória</span><b class="senha">${esc(a.senha)}</b></div></div>
     ${novo ? '' : `<div class="aviso am">${svg('alerta')}<span>A senha antiga parou de funcionar e quem estava usando saiu.</span></div>`}
     <div class="pe"><button class="btn" id="sCopiar">${svg('copiar')}Copiar para mandar</button><button class="btn pri" data-fechar>Já guardei</button></div>`);
  }
  const textoAcesso = ({ r, s, a }) => `Olá${r.responsavel ? ', ' + r.responsavel.split(' ')[0] : ''}! O acesso do ${r.nome} ao ${s.nome} está pronto.\n\n${a.link ? 'Entre em: ' + a.link + '\n' : ''}Usuário: ${a.usuario}\nSenha provisória: ${a.senha}\n\nTroque a senha no primeiro acesso.`;

  /* ---------- novo cliente ---------- */
  let N = null; // o que já foi preenchido: { sis (id ou 'outro'), trazer, v: { campo: valor }, linkMexido }
  const slug = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  const linkDe = (nome) => slug(nome.replace(/^\s*(clube|associação|associacao)\s+/i, '') || nome);
  const guardar = () => { document.querySelectorAll('.novo .campo[id]').forEach((c) => { if (c.id !== 'nLink' || N.linkMexido) N.v[c.id] = c.value; }); };
  const campo = (cls, id, rot, html) => `<div class="${cls}"><label class="rot" for="${id}">${rot}</label>${html}</div>`;
  const texto = (id, extra = '') => `<input class="campo" id="${id}" value="${esc(N.v[id] ?? '')}" ${extra}>`;
  const outro = () => N.sis === 'outro';
  const criaLa = (s) => !!s?.ligado && !N.trazer && !!PEDE[s.codigo];

  function novo() {
    N ||= { sis: D().sistemas[0].id, v: {} };
    const s = outro() ? null : acharS(N.sis), um = s?.cliente_um || 'cliente', h = D().hoje.slice(0, 7);
    if (N.valorDe !== N.sis) { if (N.v.nVal == null || N.v.nVal === N.valorSug) N.v.nVal = s?.valor_padrao ? dinheiro(s.valor_padrao) : ''; N.valorSug = N.v.nVal; N.valorDe = N.sis; }
    let m = antRef(antRef(h)); const ops = []; for (let i = 0; i < 12; i++) { ops.push(m); m = proxRef(m); }
    const ini = N.v.nIni || proxRef(h), p = criaLa(s) ? PEDE[s.codigo] : null, dv = D().regras.dia_vencimento;
    const cartao = (id, mk, t, sub) => `<button type="button" data-nsis="${id}" class="${String(id) === String(N.sis) ? 'ativo' : ''}" aria-pressed="${String(id) === String(N.sis)}">${mk}<span><b>${esc(t)}</b><small>${esc(sub)}</small></span></button>`;
    return {
      voltar: ['clientes', 'Clientes'], tit: N.trazer ? `Trazer ${esc(N.trazer.nome)}` : 'Novo cliente', sub: N.trazer ? `Ele já existe no ${esc(s.nome)}. Falta só combinar a cobrança.` : '',
      corpo: `${N.trazer ? '' : `<h2>Qual sistema ele vai usar?</h2><div class="op">${D().sistemas.map((x) => cartao(x.id, marca(x), x.nome, maiuscula(x.cliente_um))).join('')}${cartao('outro', marca(null), 'Outro sistema', 'Só a cobrança')}</div>`}
      <form class="novo" id="nForm" novalidate><section class="cartao novo__form">
       ${outro() ? `<h2>O sistema novo</h2><div class="g6">${campo('c2', 'nSisNome', 'Nome do sistema', texto('nSisNome', 'maxlength="40" placeholder="Ex.: Agenda"'))}${campo('c2', 'nSisUm', 'Como chamam um cliente dele', texto('nSisUm', 'maxlength="30" placeholder="Ex.: salão"'))}${campo('c2', 'nSisVar', 'E mais de um', texto('nSisVar', 'maxlength="30" placeholder="Ex.: salões"'))}</div>` : ''}
       <h2>Cliente e cobrança</h2><div class="g6">
        ${campo('c4', 'nNome', 'Nome', texto('nNome', 'maxlength="80" autocomplete="off"'))}${campo('c2', 'nCid', 'Cidade', texto('nCid', 'maxlength="60" autocomplete="off"'))}
        ${campo('c3', 'nResp', 'Responsável', texto('nResp', 'maxlength="80" autocomplete="off"'))}${campo('c3', 'nZap', 'WhatsApp', texto('nZap', 'inputmode="tel" autocomplete="off" placeholder="(17) 99999-9999"'))}
        ${campo('c2 meio', 'nVal', 'Mensalidade', texto('nVal', 'inputmode="decimal" placeholder="0,00"'))}
        ${campo('c2 meio', 'nDia', 'Vence todo dia', `<select class="campo" id="nDia">${Array.from({ length: 28 }, (_, i) => i + 1).map((d) => `<option value="${d}" ${d === +(N.v.nDia || dv) ? 'selected' : ''}>${d}</option>`).join('')}</select>`)}
        ${campo('c2', 'nIni', 'Primeira cobrança', `<select class="campo" id="nIni">${ops.map((o) => `<option value="${o}" ${o === ini ? 'selected' : ''}>${nomeRef(o).replace('/', ' de ')}</option>`).join('')}</select>`)}
        ${campo('c3', 'nPromo', 'Promoção no começo (opcional)', texto('nPromo', 'inputmode="decimal" placeholder="Valor mais baixo"'))}
        ${campo('c3', 'nPromoMes', 'Por quantos meses', `<select class="campo" id="nPromoMes">${[1, 2, 3, 4, 5, 6, 9, 12].map((n) => `<option value="${n}" ${n === +(N.v.nPromoMes || 3) ? 'selected' : ''}>${n === 1 ? 'Só o primeiro mês' : 'Os ' + n + ' primeiros meses'}</option>`).join('')}</select>`)}</div>
       ${p ? `<h2>No ${esc(s.nome)}</h2><div class="g6">
        ${campo('c4', 'nLink', p.link, `<div class="prefixo"><span>${p.antes}</span><input class="campo" id="nLink" maxlength="40" autocapitalize="none" spellcheck="false" autocomplete="off" value="${esc(N.linkMexido ? N.v.nLink : linkDe(N.v.nNome || ''))}"></div>`)}
        ${campo('c2', 'nCor', p.cor, `<select class="campo" id="nCor">${CORES.map(([c, t]) => `<option value="${c}" data-cor="${c}" ${c === (N.v.nCor || CORES[0][0]) ? 'selected' : ''}>${t}</option>`).join('')}</select>`)}
        ${campo('c6', 'nMail', 'E-mail do administrador', texto('nMail', 'type="email" maxlength="120" autocomplete="off" autocapitalize="none"'))}</div>` : ''}
      </section>
      <aside class="ao"><h2>Ao cadastrar</h2><div id="nAo"></div><div class="erro" id="nErro" role="alert"></div><button class="btn pri" id="nSalvar">${N.trazer ? 'Trazer para o Controle' : 'Cadastrar ' + esc(um)}</button></aside></form>`,
    };
  }
  /* A caixa escura diz, com o que está preenchido, o que vai acontecer */
  function aoCadastrar() {
    const cx = $('#nAo'); if (!cx) return;
    const s = outro() ? null : acharS(N.sis), ini = $('#nIni').value, venc = vencDe(ini, { dia_vencimento: +$('#nDia').value }), promo = textoPromo(num($('#nVal').value), num($('#nPromo').value), +$('#nPromoMes').value, ini);
    const l = (ic, t) => `<div class="ao__p">${svg(ic)}<div>${t}</div></div>`;
    cx.innerHTML = (criaLa(s) ? l('predio', `O ${esc(s.cliente_um)} é criado no ${esc(s.nome)}, já com o link ${PEDE[s.codigo].quem}.`) + l('chave', 'Aparece a senha provisória do administrador, uma única vez.')
      : N.trazer ? l('ligar', `Fica ligado ao ${esc(s.nome)}. Nada muda para quem já usa.`)
        : s?.codigo === 'fomito' ? l('chave', 'Aparece a chave que liga o painel do restaurante ao Controle, uma única vez.') : outro() ? l('sistemas', `O sistema ${esc($('#nSisNome').value.trim() || 'novo')} passa a ter resultado próprio na Visão geral.`) : '')
      + l('agenda', `A mensalidade de ${nomeRef(ini).split('/')[0].toLowerCase()} entra na cobrança com vencimento em ${br(venc).slice(0, 5)}.`) + (promo ? l('presente', esc(promo) + '.') : '');
  }
  const CAMPO_LA = { nome: '#nNome', cidade: '#nCid', endereco: '#nLink', cor: '#nCor', admin_nome: '#nResp', admin_email: '#nMail' };
  async function cadastrar() {
    guardar();
    const erro = (t, id) => { $('#nErro').textContent = t; $(id)?.focus(); $('#nErro').scrollIntoView({ block: 'nearest' }); };
    const v = (id) => ($('#' + id)?.value || '').trim();
    let s = outro() ? null : acharS(N.sis);
    const la = criaLa(s);
    $('#nErro').textContent = '';
    if (outro() && !v('nSisNome')) return erro('Escreva o nome do sistema.', '#nSisNome');
    if (!v('nNome')) return erro('Escreva o nome do cliente.', '#nNome');
    if (!(num(v('nVal')) > 0)) return erro('Confira a mensalidade. Exemplo: 390,00', '#nVal');
    if (v('nPromo') && Number.isNaN(num(v('nPromo')))) return erro('Confira o valor da promoção, ou deixe vazio. Exemplo: 100,00', '#nPromo');
    if (la) {
      if (!v('nCid')) return erro('Escreva a cidade.', '#nCid');
      if (!v('nResp')) return erro('Escreva o nome do responsável. Ele será o administrador.', '#nResp');
      if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(v('nLink'))) return erro('No link, use só letras minúsculas, números e hífen. Exemplo: lagoa-azul', '#nLink');
      if (!/^\S+@\S+\.\S+$/.test(v('nMail'))) return erro('Confira o e-mail do administrador.', '#nMail');
    }
    try {
      if (!s) {
        const j = await api('/sistemas', { nome: v('nSisNome'), cliente_um: v('nSisUm') || 'cliente', cliente_varios: v('nSisVar') || 'clientes' });
        await buscarTudo(); N.sis = N.valorDe = j.id; s = acharS(j.id); // se o cadastro abaixo falhar, o sistema já existe e fica escolhido
      }
      const j = await api('/restaurantes', {
        nome: v('nNome'), cidade: v('nCid'), responsavel: v('nResp'), whatsapp: v('nZap'), valor: num(v('nVal')), inicio: v('nIni'), dia_vencimento: +v('nDia') === D().regras.dia_vencimento ? null : +v('nDia'),
        promo_valor: v('nPromo') ? num(v('nPromo')) : null, promo_meses: +v('nPromoMes'), sistema_id: s.id, externo_id: N.trazer?.id,
        no_sistema: la ? { endereco: v('nLink'), cor: v('nCor'), admin_email: v('nMail') } : undefined,
      });
      const trouxe = !!N.trazer;
      N = null; if (fora[s.id]) fora[s.id].em = 0;
      await carregar(); ir('r-' + j.id);
      const r = acharR(j.id);
      /* espera a troca de tela, que fecha as janelas abertas */
      setTimeout(() => {
        if (j.primeiro_acesso) mostrarAcesso(r, s, j.primeiro_acesso, true);
        else if (j.aviso) abrir(`${cab('Cadastrado, falta ligar', esc(r.nome))}<div class="aviso am">${svg('alerta')}<span>${esc(j.aviso)}</span></div><div class="pe"><button class="btn pri" data-fechar>Entendi</button></div>`);
        else if (j.chave) C.mostrarChave(r, j.chave, true);
        else toast(trouxe ? `${r.nome} já está no Controle.` : `${r.nome} cadastrado.`);
      }, 60);
    } catch (e) {
      if ($('#nErro')) erro(e.message, CAMPO_LA[e.dados?.campo]); else throw e;
    }
  }
  /** Busca os dados de novo sem perder o que está no formulário */
  const buscarTudo = async () => { await carregar(); };

  /* ---------- tela Sistemas ---------- */
  function tela() {
    const cartao = (s) => {
      if (s.ligado) buscar(s.id);
      const ativos = D().restaurantes.filter((r) => r.sistema_id === s.id && r.ativo), mes = ativos.reduce((t, r) => t + r.valor, 0), f = fora[s.id];
      const estado = s.ligado ? (!f?.em ? pilula('p-cancelada', 'relogio', 'Conferindo') : f.erro ? pilula('p-vencida', 'alerta', 'Sem resposta') : pilula('p-paga', 'ligar', 'Ligado')) : s.codigo === 'fomito' ? pilula('p-paga', 'chave', 'Chave por restaurante') : pilula('p-cancelada', 'doc', 'Só a cobrança');
      return `<section class="cartao sis"><div class="sis__cab">${marca(s)}<div><h2>${esc(s.nome)}</h2><small>${ativos.length ? quantos(s, ativos.length) : `Nenhum ${esc(s.cliente_um)} ainda`}</small></div><button class="btn peq" data-seditar="${s.id}">${svg('editar')}Editar</button></div>
        <div class="kv"><span>Mensalidades por mês</span><b class="num">${brl(mes)}</b></div><div class="kv"><span>Mensalidade sugerida</span><b class="num">${s.valor_padrao ? brl(s.valor_padrao) : 'Sem sugestão'}</b></div><div class="kv"><span>Ligação</span>${estado}</div>
        ${f?.erro ? `<p class="fraco">${esc(f.erro)} <button class="btn peq" data-sdenovo="${s.id}">Tentar de novo</button></p>` : ''}</section>`;
    };
    return {
      tit: 'Sistemas', sub: 'O que a neorq vende e como cada um é cobrado', dir: `<button class="btn pri" data-seditar="">${svg('mais')}<span>Novo<span class="so-pc"> sistema</span></span></button>`,
      corpo: `<div class="grade g2i">${D().sistemas.map(cartao).join('')}</div>`,
    };
  }
  const TAGS = [['responsavel', 'nome do responsável'], ['cliente', 'nome do cliente'], ['mes', 'mês'], ['valor', 'valor'], ['vencimento', 'vencimento'], ['pix', 'Pix'], ['sistema', 'sistema']];
  function formSistema(id) {
    const s = acharS(id) || { nome: '', cliente_um: '', cliente_varios: '', valor_padrao: null, texto_lembrete: '' }, c = (idc, rot, html, inteiro) => `<div${inteiro ? ' class="inteiro"' : ''}><label class="rot" for="${idc}">${rot}</label>${html}</div>`;
    abrir(`${cab(id ? 'Editar ' + esc(s.nome) : 'Novo sistema', id ? '' : 'Depois de criar, ele já aparece em Novo cliente')}
     <div class="campos">${c('sNome', 'Nome do sistema', `<input class="campo" id="sNome" maxlength="40" value="${esc(s.nome)}">`)}
      ${c('sValor', 'Mensalidade sugerida (opcional)', `<input class="campo" id="sValor" inputmode="decimal" value="${s.valor_padrao ? dinheiro(s.valor_padrao) : ''}" placeholder="0,00">`)}
      ${c('sUm', 'Como chamam um cliente dele', `<input class="campo" id="sUm" maxlength="30" value="${esc(s.cliente_um)}" placeholder="Ex.: clube">`)}${c('sVar', 'E mais de um', `<input class="campo" id="sVar" maxlength="30" value="${esc(s.cliente_varios)}" placeholder="Ex.: clubes">`)}
      ${id ? `${c('sTexto', 'Lembrete no WhatsApp', `<textarea class="campo" id="sTexto" maxlength="2000">${esc(s.texto_lembrete)}</textarea>`, true)}
      <div class="inteiro etiquetas"><span class="fraco">Pôr no texto:</span>${TAGS.map(([t, n]) => `<button type="button" data-stag="{${t}}">${n}</button>`).join('')}</div>
      <div class="inteiro"><label class="rot">Como chega</label><div class="zapbolha" id="sPrevia"></div></div>` : ''}</div>
     <div class="erro" id="sErro"></div><div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn pri" id="sSalvar" data-id="${id || ''}">${id ? 'Salvar' : 'Criar sistema'}</button></div>`);
    previa();
  }
  function previa() {
    const p = $('#sPrevia'); if (!p) return;
    const id = +$('#sSalvar').dataset.id, h = D().hoje.slice(0, 7), r = D().restaurantes.find((x) => x.sistema_id === id && x.ativo) || { sistema_id: id, nome: 'Cliente Exemplo', responsavel: 'Carla', valor: acharS(id).valor_padrao || 100 };
    p.textContent = mensagem(r, { referencia: h, valor: r.valor, vencimento: vencDe(h, r) }, $('#sTexto').value);
  }

  /* ---------- janelas da ligação ---------- */
  const MOTIVOS = ['Mensalidade atrasada', 'O cliente pediu uma pausa', 'Parou de usar'];
  function formSuspender(r, s) {
    abrir(`${cab('Suspender o acesso', esc(r.nome))}
     <p class="suave" style="margin-top:6px">Quem trabalha no ${esc(s.cliente_um)} não entra mais no ${esc(s.nome)}${s.codigo === 'societyclub' ? ' e o link dos sócios para de abrir' : ''}, na hora. Os dados ficam guardados e dá para liberar de novo quando quiserem.</p>
     <div class="motivos">${MOTIVOS.map((m, i) => `<label><input type="radio" name="mot" value="${m}" ${i ? '' : 'checked'}>${m}</label>`).join('')}<label><input type="radio" name="mot" value="outro">Outro motivo</label></div>
     <textarea class="campo" id="motOutro" style="min-height:70px;margin-top:8px;display:none" placeholder="Escreva o motivo (só vocês veem)"></textarea>
     <div class="erro" id="sErro"></div><div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn nao" id="sSuspOk" data-id="${r.id}">${svg('cadeado')}Suspender ${esc(r.nome)}</button></div>`);
  }
  function formSenha(r, s) {
    abrir(`${cab('Nova senha do administrador', esc(r.nome))}<p class="suave" style="margin-top:6px">Use quando o administrador esqueceu a senha. A de agora para de funcionar na hora e a nova aparece aqui uma vez só, para vocês mandarem.</p>
     <div class="erro" id="sErro"></div><div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn pri" id="sSenhaOk" data-id="${r.id}">${svg('chave')}Criar senha nova</button></div>`);
  }
  function formCriar(r, s) {
    const p = PEDE[s.codigo] || {};
    abrir(`${cab(`Criar no ${esc(s.nome)}`, esc(r.nome))}<div class="campos">
      <div class="inteiro"><label class="rot" for="scLink">${p.link || 'Link'}</label><div class="prefixo"><span>${p.antes || '/'}</span><input class="campo" id="scLink" maxlength="40" autocapitalize="none" value="${esc(linkDe(r.nome))}"></div></div>
      <div><label class="rot" for="scMail">E-mail do administrador</label><input class="campo" type="email" id="scMail" maxlength="120"></div>
      <div><label class="rot" for="scCor">${p.cor || 'Cor'}</label><select class="campo" id="scCor">${CORES.map(([c, t]) => `<option value="${c}" data-cor="${c}">${t}</option>`).join('')}</select></div></div>
     ${r.cidade && r.responsavel ? '' : `<div class="aviso am">${svg('alerta')}<span>Antes, preencha a cidade e o responsável em Editar: o ${esc(s.nome)} precisa dos dois.</span></div>`}
     <div class="erro" id="sErro"></div><div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn pri" id="sCriarOk" data-id="${r.id}">Criar ${esc(s.cliente_um)}</button></div>`);
  }
  function formLigar(r, s) {
    abrir(`${cab(`Ligar ao ${esc(s.nome)}`, esc(r.nome))}<p class="suave" style="margin-top:6px">Escolha qual ${esc(s.cliente_um)} do ${esc(s.nome)} é este cliente. Nada muda para quem já usa.</p>
     <div class="motivos">${soltos(s).map((x, i) => `<label><input type="radio" name="ext" value="${esc(x.id)}" ${i ? '' : 'checked'}><span><b>${esc(x.nome)}</b><br><small>${esc(x.cidade)}</small></span></label>`).join('')}</div>
     <div class="erro" id="sErro"></div><div class="pe"><button class="btn" data-fechar>Voltar</button><button class="btn pri" id="sLigarOk" data-id="${r.id}">${svg('ligar')}Ligar</button></div>`);
  }

  /* ---------- cliques ---------- */
  const gravar = (b, fn) => fazer(b, async () => { try { await fn(); } catch (e) { const x = $('#sErro'); if (x) x.textContent = e.message; else throw e; } });
  const doBotao = (b, k) => { const r = acharR(b.dataset[k]); return [r, acharS(r.sistema_id)]; };
  /** Faz a ação no outro sistema e atualiza os números dele */
  const acao = (b, caminho, corpo, fim) => gravar(b, async () => { const r = acharR(b.dataset.id || b.dataset.sreativar), j = await api(`/restaurantes/${r.id}/no-sistema/${caminho}`, corpo); fechar(); await carregar(); await buscar(r.sistema_id, true); fim(acharR(r.id), acharS(r.sistema_id), j); });
  const CLIQUES = {
    '[data-nsis]': (b) => { guardar(); N.sis = b.dataset.nsis === 'outro' ? 'outro' : +b.dataset.nsis; render(); document.querySelector('[data-nsis].ativo')?.focus(); },
    '[data-strazer]': (b) => { const x = fora[b.dataset.sis].clientes.find((y) => y.id === b.dataset.strazer); N = { sis: +b.dataset.sis, trazer: x, v: { nNome: x.nome, nCid: x.cidade } }; ir('novo'); },
    '[data-sdenovo]': (b) => { fora[b.dataset.sdenovo].em = 0; render(); },
    '[data-seditar]': (b) => formSistema(b.dataset.seditar),
    '[data-stag]': (b) => { const t = $('#sTexto'), p = t.selectionStart ?? t.value.length; t.setRangeText(b.dataset.stag, p, t.selectionEnd ?? p, 'end'); t.focus(); previa(); },
    '[data-ssuspender]': (b) => formSuspender(...doBotao(b, 'ssuspender')),
    '[data-ssenha]': (b) => formSenha(...doBotao(b, 'ssenha')),
    '[data-scriar]': (b) => formCriar(...doBotao(b, 'scriar')),
    '[data-sligar]': (b) => formLigar(...doBotao(b, 'sligar')),
    '[data-sreativar]': (b) => acao(b, 'reativar', {}, (r) => toast(`Acesso de ${r.nome} liberado.`)),
    '#sSuspOk': (b) => { const m = document.querySelector('[name=mot]:checked').value, motivo = m === 'outro' ? $('#motOutro').value.trim() : m; if (!motivo) { $('#motOutro').focus(); return null; } return acao(b, 'suspender', { motivo }, (r) => toast(`Acesso de ${r.nome} suspenso.`)); },
    '#sSenhaOk': (b) => acao(b, 'nova-senha', {}, (r, s, j) => mostrarAcesso(r, s, j.primeiro_acesso, false)),
    '#sCriarOk': (b) => acao(b, 'criar', { endereco: $('#scLink').value.trim(), cor: $('#scCor').value, admin_email: $('#scMail').value.trim() }, (r, s, j) => (j.primeiro_acesso ? mostrarAcesso(r, s, j.primeiro_acesso, true) : toast(`${r.nome} está ligado ao ${s.nome}.`))),
    '#sLigarOk': (b) => acao(b, 'ligar', { externo_id: document.querySelector('[name=ext]:checked').value }, (r, s) => toast(`${r.nome} está ligado ao ${s.nome}.`)),
    '#sCopiar': () => navigator.clipboard?.writeText(textoAcesso(acesso)).then(() => toast('Copiado. É só colar na conversa.'), () => toast('Não deu para copiar. Selecione e copie à mão.')),
    '#sSalvar': (b) => gravar(b, async () => {
      const id = b.dataset.id, valor = $('#sValor').value.trim();
      if (valor && !(num(valor) > 0)) throw new Error('Confira a mensalidade sugerida, ou deixe vazia.');
      await api(id ? '/sistemas/' + id : '/sistemas', { nome: $('#sNome').value, cliente_um: $('#sUm').value, cliente_varios: $('#sVar').value, valor_padrao: valor ? num(valor) : null, texto_lembrete: $('#sTexto')?.value || '' }, id ? 'PUT' : 'POST');
      fechar(); await carregar(); toast(id ? 'Sistema salvo.' : 'Sistema criado.');
    }),
  };
  document.addEventListener('click', (e) => {
    if (!D()) return;
    if (e.target.closest('[data-fechar],.fechar')) acesso = null; // a senha não fica na memória da tela
    for (const sel in CLIQUES) { const b = e.target.closest(sel); if (b && !b.disabled) { CLIQUES[sel](b); return; } }
  });
  document.addEventListener('submit', (e) => { if (e.target.id === 'nForm') { e.preventDefault(); fazer($('#nSalvar'), cadastrar); } });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'sTexto') previa();
    if (!e.target.closest('#nForm')) return;
    if (e.target.id === 'nLink') N.linkMexido = e.target.value !== '';
    if (e.target.id === 'nNome' && $('#nLink') && !N.linkMexido) $('#nLink').value = linkDe(e.target.value);
    aoCadastrar();
  });
  document.addEventListener('change', (e) => { if (e.target.closest('#nForm')) aoCadastrar(); });

  return { novo, aoAbrirNovo: aoCadastrar, esquecerNovo: () => { N = null; }, tela, faltam, blocoPainel, blocoFicha };
};
