/* Tela "Gastos e sobra" (23/12): o que custa manter o Fomito, quanto sobra no mês e a parte de cada um.
   As contas vêm prontas do servidor (D.dinheiro, feitas em src/gastos.js); aqui só mostra e grava.
   O app.js chama telaGastos(...) e passa as ferramentas dele (janelas, painel lateral, avisos...). */
window.telaGastos = (C) => {
  const { $, esc, brl, br, svg, nomeRef, curtoRef, proxRef, dinheiro, plural, api, carregar, fazer, toast, abrir, fechar, cab, gaveta, fecharGaveta, render, lerArquivo } = C;
  const M = () => C.dados().dinheiro, hoje = () => C.dados().hoje, refHoje = () => hoje().slice(0, 7);
  let mes = null; // mês aberto na tela (null = o de agora)

  const REPETE = { mes: ['Todo mês', 'por mês', 1], ano: ['Todo ano', 'por ano', 12], semestre: ['A cada 6 meses', 'a cada 6 meses', 6], trimestre: ['A cada 3 meses', 'a cada 3 meses', 3], uma_vez: ['Uma vez só', 'uma vez só', 1] };
  const ICONE = { 'Domínio': 'globo', 'Servidor': 'servidor', 'Banco de dados': 'banco', 'Programas e serviços': 'doc', 'Divulgação': 'sino', 'Equipamento': 'monitor', 'Impostos e taxas': 'carteira', 'Outros': 'alvo' };
  const SOCIOS = ['Miguel', 'Lucas'], COR = { Miguel: '#7A62B8', Lucas: '#C26800' };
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
  function tela() {
    const d = M(), i = Math.max(d.meses.findIndex((m) => m.ref === mes), -1), m = i < 0 ? d.meses.at(-1) : d.meses[i];
    const k = d.meses.indexOf(m), agora = m.ref === refHoje(), pv = m.previsao;
    const doMes = Object.fromEntries(m.itens.map((x) => [x.gasto_id, x.valor]));
    const certos = d.gastos.filter((g) => g.tipo === 'certo'), variam = d.gastos.filter((g) => g.tipo === 'varia');
    const faltas = d.meses.flatMap((x) => x.falta.map((id) => ({ ref: x.ref, g: acharG(id) }))).reverse();

    const pessoa = (p) => `<div class="socio"><div class="socio__top"><div class="av" style="background:${COR[p.nome]}">${p.nome[0]}</div><div><b>${p.nome}</b><small>${pc(p.pc)} da sobra</small></div></div>
      <div class="socio__v num${neg(p.lucro)}">${brl(p.lucro)}</div>
      ${p.bolso ? `<div class="socio__s">+ ${brl(p.bolso)} dos gastos por conta dele<br><b>${p.recebe < 0 ? 'Precisa pôr ' + brl(-p.recebe) : 'Recebe ' + brl(p.recebe)}</b></div>` : `<div class="socio__s">${p.recebe < 0 ? `<b>Precisa pôr ${brl(-p.recebe)}</b>` : 'Nenhum gasto por conta dele'}</div>`}</div>`;

    const faixa = `<div class="mes-faixa sobra-faixa"><div>
      <div class="mes-nav"><button data-gmes="${k > 0 ? d.meses[k - 1].ref : ''}" ${k > 0 ? '' : 'disabled'} aria-label="Mês anterior">${svg('volta', 2.2)}</button><b>${nomeRef(m.ref)}</b><button data-gmes="${agora ? '' : d.meses[k + 1].ref}" ${agora ? 'disabled' : ''} aria-label="Próximo mês">${svg('seta', 2.2)}</button></div>
      <div class="mes-faixa__rot">${agora ? 'Sobrou até agora' : 'Sobrou no mês'}</div>
      <div class="mes-faixa__valor num${neg(m.sobra)}">${brl(m.sobra)}</div>
      <div class="mes-faixa__de">Entrou <b>${brl(m.entrou)}</b> e os gastos foram <b>${brl(m.gasto)}</b></div>
      ${agora && (pv.receber || pv.gastos) ? `<div class="previsto">${svg('relogio')}<span>Até o fim do mês deve sobrar <b>${brl(pv.sobra)}</b>: ${pv.receber ? `falta receber ${brl(pv.receber)}` : 'não falta receber nada'}${pv.gastos ? ` e ainda vêm uns ${brl(pv.gastos)} de gastos` : ''}. Miguel <b>${brl(pv.partes[0].lucro)}</b>, Lucas <b>${brl(pv.partes[1].lucro)}</b>.</span></div>` : ''}
     </div>
     <div class="socios">${m.partes.map(pessoa).join('')}<button class="btn peq claro" id="gDividir">${svg('regras')}Mudar a divisão</button></div></div>`;

    const aviso = faltas.length ? `<div class="falta">${svg('alerta')}<div><b>Falta anotar ${faltas.length === 1 ? 'um valor' : faltas.length + ' valores'}</b><span>Sem isso, a sobra do mês aparece maior do que é.</span></div>
      <div class="falta__b">${faltas.slice(0, 4).map((f) => `<button class="btn peq" data-ganotar="${f.g.id}" data-ref="${f.ref}">${esc(f.g.nome)} de ${curtoRef(f.ref).toLowerCase()}/${f.ref.slice(2, 4)}</button>`).join('')}${faltas.length > 4 ? `<span class="fraco">e mais ${faltas.length - 4}</span>` : ''}</div></div>` : '';

    const metrica = (ic, cor, tit, v, s) => `<div class="cartao metrica"><div class="metrica__top"><span class="ico ${cor}">${svg(ic)}</span>${tit}</div><div class="metrica__v num">${brl(v)}</div><div class="metrica__s">${s}</div></div>`;
    const metricas = `<div class="metricas">
      ${metrica('receber', 'verde', 'Entrou no mês', m.entrou, m.entradas.length ? plural(m.entradas.length, 'mensalidade paga', 'mensalidades pagas') : 'Nenhuma mensalidade caiu')}
      ${metrica('cal', 'roxo', 'Gastos com valor certo', m.certo, d.repartir ? 'O anual conta um pedaço por mês' : 'O anual conta inteiro no mês pago')}
      ${metrica('pulso', 'laranja', 'Gastos que variam', m.varia, 'Soma do que vocês anotaram')}
      ${metrica('carteira', 'azul', 'Pago de verdade no mês', m.saiu, d.a_pagar ? `Falta pagar ${brl(d.a_pagar)}` : 'O dinheiro que saiu, sem repartir')}</div>`;

    const abertas = d.gastos.flatMap((g) => g.pagamentos.filter(devendo).map((p) => ({ g, p }))).sort((a, b) => (a.p.data < b.p.data ? -1 : 1));
    const aPagar = abertas.length ? `<div class="cartao secao"><div class="secao__cab"><div><h2>A pagar</h2><span class="fraco" style="margin:0">Já cobraram e falta pagar, como o que está no cartão.</span></div><div class="dir"><b class="num">${brl(d.a_pagar)}</b></div></div>
      ${abertas.map(({ g, p }) => `<div class="acao clic gasto" data-gver="${g.id}"><span class="ico laranja">${svg(ICONE[g.categoria] || 'alvo')}</span>
        <div class="acao__info"><b>${esc(g.nome)}</b><span>Cobrado em ${br(p.data)} · ${esc(quem(p.pago_por))}</span></div>
        <div class="gasto__v"><b class="num">${brl(p.valor)}</b></div>
        <button class="btn peq pri" data-gpagar="${p.id}">${svg('ok', 2.2)}Marcar como pago</button></div>`).join('')}</div>` : '';

    const linhaG = (g) => {
      const pagos = g.pagamentos.length, enc = !!g.encerrado_em;
      let sub;
      if (enc) sub = `Encerrado em ${br(g.encerrado_em)}`;
      else if (g.tipo === 'certo') sub = `${brl(g.valor)} ${REPETE[g.repete][1]}${g.proximo ? ' · próximo em ' + br(g.proximo) : g.repete === 'uma_vez' && pagos ? ' · cobrado em ' + br(g.pagamentos[0].data) : ''}`;
      else sub = pagos ? `Último: ${brl(g.pagamentos[0].valor)} em ${br(g.pagamentos[0].data)}` : 'Nenhum valor anotado ainda';
      return `<div class="acao clic gasto${enc ? ' enc' : ''}" data-gver="${g.id}"><span class="ico ${g.tipo === 'certo' ? 'roxo' : 'laranja'}">${svg(ICONE[g.categoria] || 'alvo')}</span>
        <div class="acao__info"><b>${esc(g.nome)}</b><span>${sub} · ${esc(quem(g.pago_por))}</span></div>
        <div class="gasto__v"><b class="num">${brl(doMes[g.id] || 0)}</b><small>em ${curtoRef(m.ref).toLowerCase()}</small></div>
        ${g.tipo === 'varia' && !enc ? `<button class="btn peq pri" data-ganotar="${g.id}">Anotar valor</button>` : ''}</div>`;
    };
    /* encerrado que não pesa no mês aberto vai para o fim da lista */
    const ordem = (l) => [...l].sort((a, b) => (!!a.encerrado_em - !!b.encerrado_em) || (doMes[b.id] || 0) - (doMes[a.id] || 0));
    const bloco = (tit, sub, lista, vazio, tipo) => `<div class="cartao secao"><div class="secao__cab"><div><h2>${tit}</h2><span class="fraco" style="margin:0">${sub}</span></div><div class="dir"><button class="btn peq" data-gnovo="${tipo}">${svg('mais', 2.2)}Adicionar</button></div></div>
      ${lista.length ? ordem(lista).map(linhaG).join('') : `<p class="fraco" style="margin:0">${vazio}</p>`}</div>`;

    const nomeG = (id) => esc(acharG(id).nome);
    const conta = `<div class="cartao secao"><div class="secao__cab"><h2>A conta de ${nomeRef(m.ref)}</h2></div><div class="conta">
      <div class="conta__t"><span>Entrou</span><b class="num">${brl(m.entrou)}</b></div>
      ${m.entradas.map((e) => `<div class="conta__l"><span>${esc(e.nome)} <small>mensalidade de ${nomeRef(e.referencia).toLowerCase()}</small></span><span class="num">${brl(e.valor)}</span></div>`).join('')}
      <div class="conta__t"><span>Gastos</span><b class="num">− ${brl(m.gasto)}</b></div>
      ${m.itens.map((x) => `<div class="conta__l"><span>${nomeG(x.gasto_id)}</span><span class="num">− ${brl(x.valor)}</span></div>`).join('') || '<div class="conta__l"><span>Nenhum gasto neste mês</span></div>'}
      <div class="conta__f"><span>Sobrou</span><b class="num${neg(m.sobra)}">${brl(m.sobra)}</b></div>
      ${m.partes.map((p) => `<div class="conta__l"><span>${p.nome} <small>${pc(p.pc)}</small></span><b class="num${neg(p.lucro)}">${brl(p.lucro)}</b></div>`).join('')}</div></div>`;

    const cel = (v) => `<td class="num${neg(v)}">${brl(v)}</td>`;
    const tabela = `<div class="cartao" style="margin-top:18px;overflow:hidden"><div class="secao" style="padding-bottom:4px"><div class="secao__cab" style="margin:0"><h2>Mês a mês</h2><span class="fraco">clique num mês para abrir</span></div></div>
      <table class="stack"><thead><tr><th>Mês</th><th class="num">Entrou</th><th class="num">Gastos</th><th class="num">Sobrou</th><th class="num">Parte do Miguel</th><th class="num">Parte do Lucas</th></tr></thead><tbody>
      ${[...d.meses].reverse().map((x) => `<tr class="clic${x === m ? ' escolhido' : ''}" data-gmes="${x.ref}"><td><b>${nomeRef(x.ref)}</b>${x.ref === refHoje() ? ' <span class="tag">até agora</span>' : ''}${x.falta.length ? ' <span class="tag manual">falta anotar</span>' : ''}</td>${cel(x.entrou)}${cel(x.gasto)}<td class="num${neg(x.sobra)}"><b>${brl(x.sobra)}</b></td>${x.partes.map((p) => cel(p.lucro)).join('')}</tr>`).join('')}
      <tr class="total"><td><b>Total desde o começo</b></td>${cel(d.total.entrou)}${cel(d.total.gasto)}${cel(d.total.sobra)}${d.total.partes.map((p) => cel(p.lucro)).join('')}</tr></tbody></table></div>`;

    return `${faixa}${aviso}${metricas}<div class="grade g2"><div class="grade">${aPagar}
      ${bloco('Valor certo', 'Vocês sabem quanto custa. Entra sozinho na data.', certos, 'Nenhum ainda. Exemplo: o domínio, R$ 40 por ano.', 'certo')}
      ${bloco('Valor que varia', 'Só dá para saber quando cobram. Vocês anotam cada cobrança.', variam, 'Nenhum ainda. Exemplo: Neon e Render, que cobram pelo uso.', 'varia')}
      </div><div class="grade">${conta}</div></div>${tabela}`;
  }

  /* ---------- painel lateral de um gasto ---------- */
  /** Uma cobrança na lista: se foi paga, os arquivos e o que dá para fazer */
  function cobranca(p) {
    const ver = (qual, nome, txt) => (nome ? `<a class="btn peq" href="/api/pagamentos/${p.id}/${qual}" target="_blank" rel="noopener" title="${esc(nome)}">${svg('clip')}${txt}</a>` : '');
    const situacao = p.pago_em ? `<span class="pill p-paga">Pago em ${br(p.pago_em)}</span>` : devendo(p) ? '<span class="pill p-varia">A pagar</span>' : '';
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
      certo ? ['Próxima cobrança', g.proximo ? br(g.proximo) : '—', g.proximo ? 'entra sozinho na data' : enc ? 'gasto encerrado' : 'não se repete'] : ['Costuma dar', est || '—', est ? 'usado na previsão do mês' : 'usa a média dos últimos meses'],
      ['Quem paga', g.pago_por === 'equipe' ? 'Conta da equipe' : esc(g.pago_por), g.pago_por === 'equipe' ? 'com o dinheiro das mensalidades' : 'do bolso, recebe de volta na sobra'],
      ['Cadastrado por', esc(g.criado_por || '—'), certo ? '' : 'começou em ' + br(g.inicio)],
    ];
    gaveta(`<div class="gaveta__cab"><div style="flex:1"><small>${esc(g.categoria)}</small><h2>${esc(g.nome)}</h2><div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap"><span class="pill ${enc ? 'p-cancelada' : certo ? 'p-aberto' : 'p-varia'}">${enc ? 'Encerrado' : certo ? 'Valor certo' : 'Valor que varia'}</span></div></div><button class="fechar" data-fgav aria-label="Fechar">×</button></div>
     <div class="gaveta__corpo">${certo ? `<div class="gaveta__valor num">${brl(g.valor)}</div><p class="suave" style="margin:4px 0 0">${REPETE[g.repete][0]}${REPETE[g.repete][2] > 1 && M().repartir ? `. Nas contas entra ${brl(porMes(g))} por mês.` : ''}</p>` : ''}
      ${enc ? `<div class="aviso vm" style="margin:16px 0">${svg('cancel')}<span>Encerrado por ${esc(g.encerrado_por)} em ${br(g.encerrado_em)}. O que já foi cobrado continua nas contas.</span></div>` : ''}
      ${g.nota ? `<div class="aviso lj">${svg('mao')}<span>${esc(g.nota)}</span></div>` : ''}
      <div class="dados">${dados.map(([a, b, c]) => `<div><span>${a}</span><b>${b}</b>${c ? `<small>${c}</small>` : ''}</div>`).join('')}</div>
      <h3 style="font-size:15px;margin:20px 0 4px">Cobranças</h3>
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
  const tirar = (nome, rot) => (nome ? `<div class="motivos"><label><input type="checkbox" id="gTirar"><span>${rot} <small class="suave">(${esc(nome)})</small></span></label></div>` : '');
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

  function formGasto(tipo, id) {
    const g = id ? acharG(id) : { nome: '', categoria: tipo === 'varia' ? 'Servidor' : 'Domínio', tipo, repete: 'ano', pago_por: 'equipe', estimativa_por: 'dia', inicio: hoje() };
    const certo = g.tipo === 'certo', v = (x) => (x ? dinheiro(x) : '');
    const tipoCard = (t, tit, sub) => `<label><input type="radio" name="gTipo" value="${t}" ${g.tipo === t ? 'checked' : ''}><span><b>${tit}</b><small>${sub}</small></span></label>`;
    abrir(`${cab(id ? 'Editar gasto' : 'Novo gasto', id ? esc(g.nome) : 'O que vocês pagam para manter o Fomito')}
     ${id ? '' : `<div class="motivos tipos">${tipoCard('certo', 'Valor certo', 'Já sabem quanto custa. Ex.: domínio, R$ 40 por ano.')}${tipoCard('varia', 'Valor que varia', 'Só sabem quando cobram. Ex.: Neon e Render.')}</div>`}
     <div class="campos">${campo('gNome', 'Nome do gasto', `<input class="campo" id="gNome" maxlength="80" value="${esc(g.nome)}" placeholder="${certo ? 'Ex.: Domínio neorq.com.br' : 'Ex.: Neon'}">`)}
      ${campo('gCat', 'Categoria', `<select class="campo" id="gCat">${opcoes(M().categorias.map((c) => [c, c]), g.categoria)}</select>`)}
      ${certo ? campo('gValor', 'Valor de cada cobrança', `<input class="campo" id="gValor" inputmode="decimal" value="${v(g.valor)}" placeholder="0,00">`)
        + (id ? '' : campo('gRepete', 'Quando se repete', `<select class="campo" id="gRepete">${opcoes(Object.entries(REPETE).map(([k, x]) => [k, x[0]]), g.repete)}</select>`) + campo('gInicio', 'Data da primeira cobrança', `<input class="campo" type="date" id="gInicio" value="${g.inicio}">`))
        : campo('gEst', 'Costuma dar quanto? (opcional)', `<input class="campo" id="gEst" inputmode="decimal" value="${v(g.estimativa)}" placeholder="Ex.: 3,70">`)
        + campo('gEstPor', 'Esse valor é', `<select class="campo" id="gEstPor">${opcoes([['dia', 'Por dia'], ['mes', 'Por mês']], g.estimativa_por)}</select>`)
        + (id ? '' : campo('gInicio', 'Usam desde quando', `<input class="campo" type="date" id="gInicio" value="${g.inicio}" max="${hoje()}">`))}
      ${campo('gQuem', 'Quem paga', selQuem('gQuem', g.pago_por))}
      ${campo('gNota', 'Anotação (opcional)', `<input class="campo" id="gNota" maxlength="300" value="${esc(g.nota || '')}">`, true)}
      ${certo && !id ? campoAnexo('Anexo da primeira cobrança (opcional)') : ''}</div>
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
    '[data-gnovo]': (b) => formGasto(b.dataset.gnovo),
    '[data-geditar]': (b) => formGasto(null, b.dataset.geditar),
    '[data-gfim]': (b) => formFim(b.dataset.gfim, b.dataset.id),
    '[data-gmes]': (b) => { mes = b.dataset.gmes || null; render(); if (b.tagName === 'TR') window.scrollTo({ top: 0 }); },
    '[data-gver]': (b) => abrirGasto(b.dataset.gver),
    '#gDividir': formDivisao,
    '[data-greabrir]': (b) => gravar(b, async () => { await api(`/gastos/${b.dataset.greabrir}/reabrir`, {}); await carregar(); toast('Voltou a contar a partir de hoje.'); }),
    '#gSalvar': (b) => {
      const tipo = $('#gPrevia').dataset.tipo, id = b.dataset.id;
      const corpo = { tipo, nome: $('#gNome').value.trim(), categoria: $('#gCat').value, pago_por: $('#gQuem').value, nota: $('#gNota').value };
      if (!corpo.nome) return erro('Escreva o nome do gasto.', '#gNome');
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
        fechar(); await carregar(); if (!id) abrirGasto(j.id); toast(id ? 'Gasto salvo.' : 'Gasto cadastrado.');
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
    if (e.target.name === 'gTipo') { const nome = $('#gNome').value; formGasto(e.target.value); $('#gNome').value = nome; }
    if (['gRepete', 'gInicio', 'gEstPor'].includes(e.target.id)) previa();
  });

  return { tela, abrirGasto };
};
