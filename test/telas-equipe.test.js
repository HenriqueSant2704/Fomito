// Etapa 4 · lote 6 e padronização de 07/12: tela Equipe com Pessoas e Perfis (teste estático e das funções da tela, sem navegador).
//   • equipe.js é carregado antes do painel.js e é o único renderEquipe; só o administrador gere (quem tem "Ver a
//     equipe" vê a mesma tabela, sem ações); usa a API do lote 4 (GET/POST/PUT/DELETE /usuarios e /perfis).
//   • Pessoas em tabela: chips por tipo de acesso (lembrado por usuário), busca, "Novo acesso"; tipo de acesso
//     (Administrador, cada perfil, Garçom, Motoboy).
//   • Janela da pessoa: a lista de marcar preenchida pelo perfil; marcar o que o perfil não dá libera, desmarcar o que ele dá
//     bloqueia, "Voltar ao perfil" desfaz; trocar o perfil mantém só o que continua diferente. O que é gravado
//     (permissoes_mais, permissoes_menos, teto_ajuste) é IGUAL ao da janela antiga (5d715cc, guardada em
//     test/referencias/equipe-5d715cc.js e aberta aqui com um DOM falso) para as mesmas escolhas.
//   • Perfis: número de pessoas, editar, duplicar e excluir em ícones (excluir só sem ninguém, o do sistema sem excluir),
//     a lista por grupo com "Marcar todos" e o limite de desconto na linha do desconto.
//   • A conta das permissões efetivas da tela é a mesma do servidor.
//   • Configurações › Caixa leva para Equipe › Perfis (o interruptor saiu da tela).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ler = (rel) => fs.readFileSync(path.join(__dirname, '..', 'public', rel), 'utf8');
const catalogo = require('../public/compartilhado/js/permissoes.js');
const servidor = require('../src/permissoes');

/* Perfis e pessoas de exemplo (como os da loja) */
const gerente = catalogo.CHAVES.filter((k) => !['tela.equipe', 'tela.configuracoes'].includes(k));
const caixa = catalogo.limpar(['tela.frente', 'tela.pedidos', 'tela.comandas', 'tela.caixas', 'caixa.abrir_fechar', 'caixa.movimentar', 'tela.movimentacoes', 'pedidos.cancelar']);
const PERFIS = [
  { id: 1, nome: 'Atendente', sistema: 'atendente', pessoas: 2, permissoes: catalogo.padraoDoAtendente(false), teto: null },
  { id: 2, nome: 'Gerente', sistema: null, pessoas: 0, permissoes: gerente, teto: 10 },
  { id: 3, nome: 'Caixa', sistema: null, pessoas: 0, permissoes: caixa, teto: null },
];
const MARIA = { usuario: 'maria', nome: 'Maria', perfil: 'atendente', perfilId: 1, perfilNome: 'Atendente', mais: ['pedidos.desconto'], menos: ['tela.equipe'], tetoProprio: 8 };
const BIA = { usuario: 'bia', nome: 'Bia', perfil: 'atendente', perfilId: 1, perfilNome: 'Atendente', mais: [], menos: [], tetoProprio: null };
const PESSOAS = [
  { usuario: 'dono', nome: 'Dono', perfil: 'admin' }, MARIA, BIA,
  { usuario: 'gil', nome: 'Gil', perfil: 'garcom' }, { usuario: 'ze', nome: 'Zé', perfil: 'motoboy' },
];

/** Roda um equipe.js num contexto com um DOM falso mínimo (o bastante para a janela da pessoa e as tabelas) */
function contexto(codigo) {
  const enviados = [];
  const el = () => ({ value: '', textContent: '', hidden: false, innerHTML: '', title: '', addEventListener() {}, focus() {} });
  let teto = null; // o campo #eqTeto, que existe enquanto a lista de ajustes o tiver
  const ajustes = {
    set innerHTML(html) { const m = /id="eqTeto"[^>]*?value="([^"]*)"/.exec(html) || /value="([^"]*)"[^>]*?id="eqTeto"/.exec(html); teto = m ? { ...el(), value: m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&amp;/g, '&') } : null; },
    get innerHTML() { return ''; },
  };
  const campos = { '#eqNome': { ...el(), value: 'Nome' }, '#eqUsuario': { ...el(), value: 'pessoa' }, '#eqSenha': el(), '#eqTipo': el() };
  const fixos = { '[data-eq-resumo]': el(), '[data-eq-teto-dica]': el(), '[data-eq-erro]': el(), '#avatar': el(), '[data-secao="equipe"].secao': el() };
  const handlers = {};
  let aoSalvar = null;
  const camada = {
    className: '', innerHTML: '',
    addEventListener: (tipo, fn) => { handlers[tipo] = fn; },
    querySelector: () => ({ addEventListener: (_t, fn) => { aoSalvar = fn; } }),
    remove() {},
  };
  const ctx = {
    console, localStorage: { getItem: () => null, setItem() {} },
    document: { addEventListener() {}, createElement: () => camada, body: { appendChild() {} }, activeElement: null },
    $: (sel) => (sel === '#eqTeto' ? teto : sel === '[data-eq-ajustes]' ? ajustes : campos[sel] || fixos[sel] || null),
    icone: () => '', toast() {}, souAdmin: () => true, abrirSecao() {},
    usuarioLogado: { usuario: 'dono', nome: 'Dono' },
    sessao: { usuarios: () => PESSOAS.map(({ nome, usuario, perfil }) => ({ nome, usuario, perfil })), removerUsuario() {} },
    Fomito: {
      valor: (t) => Number(String(t).replace(',', '.')),
      paraBusca: (t) => String(t || '').toLowerCase(),
      acao: async (metodo, rota, corpo) => { enviados.push(structuredClone(corpo)); throw new Error('parar aqui'); },
      api: async () => ({}), sincronizar: async () => {},
    },
  };
  vm.runInNewContext(`${codigo}\n;this.eq = eq;`, ctx);
  Object.assign(ctx.eq, { perfis: PERFIS, pessoas: PESSOAS, catalogo: catalogo.CATALOGO, grupos: catalogo.GRUPOS });
  return {
    ctx,
    /** A janela de verdade (a antiga): cada passo é o que a pessoa faz nela */
    abrir(u) {
      teto = null; // janela nova: o campo ainda não existe (como num DOM de verdade)
      ctx.janelaPessoa(u);
      const alvo = (k, valor) => ({ closest: (s) => (s === '[data-eq-ajuste]' ? { dataset: { eqAjuste: k, valor }, parentElement: { querySelectorAll: () => [] } } : null) });
      return {
        botao: (k, valor) => handlers.click({ target: alvo(k, valor) }),
        tipo: (v) => handlers.change({ target: { id: 'eqTipo', value: v } }),
        teto: (v) => { teto.value = v; handlers.input({ target: { id: 'eqTeto' } }); },
        salvar: async () => { const n = enviados.length; await aoSalvar({ preventDefault() {} }); return enviados.length > n ? enviados.at(-1) : null; },
      };
    },
  };
}

const ANTIGA = contexto(fs.readFileSync(path.join(__dirname, 'referencias', 'equipe-5d715cc.js'), 'utf8'));
const NOVA = contexto(`${ler('painel/equipe.js')}
;Object.assign(this, { eqEstadoDaPessoa, eqMarcar, eqMarcadaNaPessoa, eqVoltarAoPerfil, eqTrocarPerfil, eqCorpoDoPerfil, eqEfetivas, eqResumoCurto,
  eqResumoTexto, tabelaPessoas, abaPerfis, eqListaDeMarcar, EQ_CURTO, mudarFiltroEq });`).ctx;

/** A janela nova, pelas mesmas funções que os cliques chamam (marcar, "Marcar todos", "Voltar ao perfil", trocar o perfil) */
function janelaNova(u) {
  const st = NOVA.eqEstadoDaPessoa(u);
  let teto = u?.tetoProprio != null ? String(u.tetoProprio).replace('.', ',') : '';
  const perfil = () => (st.tipo.startsWith('p:') ? PERFIS.find((p) => p.id === Number(st.tipo.slice(2))) : null);
  const doGrupo = (g) => catalogo.CATALOGO.filter((c) => c.grupo === g).map((c) => c.chave);
  return {
    marcar: (k) => NOVA.eqMarcar(st.ajuste, perfil(), k, !NOVA.eqMarcadaNaPessoa(perfil(), st.ajuste, k)), // clique na caixa
    todos: (g, marcar) => doGrupo(g).forEach((k) => NOVA.eqMarcar(st.ajuste, perfil(), k, marcar)),
    voltar: (g) => { NOVA.eqVoltarAoPerfil(st.ajuste, doGrupo(g)); if (g === 'pedidos') teto = ''; },
    tipo: (v) => { st.tipo = v; if (perfil()) NOVA.eqTrocarPerfil(st.ajuste, perfil()); },
    teto: (v) => { teto = v; },
    marcadas: () => catalogo.CHAVES.filter((k) => NOVA.eqMarcadaNaPessoa(perfil(), st.ajuste, k)),
    salvar: () => (st.tipo.startsWith('p:') ? NOVA.eqCorpoDoPerfil(st, teto) : { perfil: st.tipo }),
  };
}
/** O que o servidor grava com o corpo (src/permissoes.js › lerAcesso: liberadas e bloqueadas na ordem do catálogo, o teto em número) */
const gravado = (corpo) => ({ perfil: corpo.perfil, ...(corpo.perfil === 'atendente' ? servidor.lerAcesso(corpo) : {}) });

test('equipe.js: carregado antes do painel.js, único renderEquipe, só o administrador gere', () => {
  const html = ler('painel/index.html');
  assert.ok(html.indexOf('"equipe.js"') > 0 && html.indexOf('"equipe.js"') < html.indexOf('"painel.js"'));
  const painel = ler('painel/painel.js');
  assert.doesNotMatch(painel, /function renderEquipe|function editarMembro|TIPOS_FUNCIONARIO/, 'a Equipe antiga saiu do painel.js');
  assert.match(painel, /equipe: renderEquipe,/);
  const eq = ler('painel/equipe.js');
  assert.match(eq, /function renderEquipe\(\) \{\s*const secao = [^;]+;\s*if \(!souAdmin\(\)\) return equipeSoLeitura\(secao\);/);
  assert.match(eq, /if \(!e\.target\.closest\?\.\('\[data-secao="equipe"\]\.secao'\) \|\| !souAdmin\(\)\) return;/, 'os cliques de gestão só para o administrador');
  for (const rota of ['"GET", "/usuarios"', '"GET", "/perfis"', '"POST", "/usuarios"', '"PUT", `/usuarios/', '"POST", "/perfis"', '"PUT", `/perfis/', '"DELETE", `/perfis/']) {
    assert.ok(eq.includes(rota), rota);
  }
});

test('Pessoas: tabela com chips, busca e "Novo acesso"; quem só vê recebe a mesma tabela sem ações', () => {
  const gerir = NOVA.tabelaPessoas(PESSOAS, true);
  for (const th of ['<th>Nome</th>', '<th>Usuário</th>', '<th>Acesso</th>', '<th class="dir">Ações</th>']) assert.ok(gerir.includes(th), th);
  for (const chip of ['Todos', 'Administradores', 'Painel', 'Garçom', 'Motoboy']) assert.match(gerir, new RegExp(`data-eq-filtro="[a-z]+"[^>]*>${chip}<span class="chip-forma__n">`), chip);
  assert.match(gerir, /data-eq-filtro="atendente"[^>]*>Painel<span class="chip-forma__n">2</);
  assert.match(gerir, /id="buscaEquipe" placeholder="Buscar" title="Nome ou usuário"/);
  assert.match(gerir, /data-eq-nova-pessoa>.*Novo acesso/);
  assert.equal((gerir.match(/data-eq-editar-pessoa=/g) || []).length, 5);
  assert.equal((gerir.match(/data-eq-remover=/g) || []).length, 4, 'o administrador não tem o botão remover');
  assert.match(gerir, /class="tag eq-tag--azul" title="[^"]*">Atendente</, 'etiqueta do perfil com a cor dele (não a do garçom)');
  assert.match(gerir, /title="Só desta pessoa: 1 liberada, 1 bloqueada, limite de 8%">Com ajustes</);
  assert.match(gerir, /class="tag tag--laranja"[^>]*>Garçom</);

  const so = NOVA.tabelaPessoas(NOVA.sessao?.usuarios?.() || PESSOAS.map(({ nome, usuario, perfil }) => ({ nome, usuario, perfil })), false);
  assert.doesNotMatch(so, /data-eq-editar-pessoa|data-eq-remover|data-eq-nova-pessoa|Ações/, 'só leitura: sem ações');
  assert.match(so, /<th>Nome<\/th><th>Usuário<\/th><th>Acesso<\/th><\/tr>/);
  assert.match(so, /data-eq-filtro="todos"/, 'os chips e a busca também para quem só vê');
  assert.match(so, />Painel<\/span>/, 'quem só vê não recebe o perfil: "Painel"');

  /* O chip filtra e fica lembrado por usuário (como em Clientes) */
  const eqjs = ler('painel/equipe.js');
  assert.match(eqjs, /const chaveFiltroEq = \(\) => `fomito\.filtroEquipe\.\$\{usuarioLogado\.usuario \|\| usuarioLogado\.nome \|\| ""\}`;/);
  assert.match(eqjs, /localStorage\.setItem\(chaveFiltroEq\(\), JSON\.stringify\(\{ tipo: eqFiltroAtual \}\)\)/);
  NOVA.mudarFiltroEq('garcom');
  const filtrada = NOVA.tabelaPessoas(PESSOAS, true);
  assert.equal((filtrada.match(/data-eq-editar-pessoa=/g) || []).length, 1);
  assert.match(filtrada, /data-eq-filtro="garcom" aria-pressed="true"/);
  NOVA.mudarFiltroEq('todos');

  /* Janela da pessoa: tipo de acesso, o próprio tipo não muda, o nome no subtítulo */
  assert.match(eqjs, /opcaoTipo\("admin", "Administrador"\)/);
  assert.match(eqjs, /<optgroup label="Painel, pelo perfil">/);
  assert.match(eqjs, /opcaoTipo\("garcom", "Garçom"\)\}\$\{opcaoTipo\("motoboy", "Motoboy"\)/);
  assert.match(eqjs, /\$\{euMesmo \? "disabled" : ""\}/, 'o próprio tipo não muda');
  assert.match(eqjs, /<h2>\$\{u \? "Editar acesso" : "Novo acesso"\}<\/h2>\$\{u \? `<span class="pequeno suave">\$\{eqEsc\(u\.nome\)\}<\/span>` : ""\}/, 'o nome no subtítulo, como em Convênios');
  const semComentarios = eqjs.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  assert.doesNotMatch(semComentarios, /Como no perfil|data-eq-ajuste=|O que a pessoa pode|<details/, 'os três botões por permissão e o resumo saíram');
});

test('janela da pessoa: lista de marcar com "Só desta pessoa", "Voltar ao perfil" e o limite na linha do desconto', () => {
  const perfil = PERFIS[0];
  const st = NOVA.eqEstadoDaPessoa(MARIA);
  const html = NOVA.eqListaDeMarcar({
    marcada: (k) => NOVA.eqMarcadaNaPessoa(perfil, st.ajuste, k),
    so: (k) => (st.ajuste[k] === 'mais' ? 'Liberado só para esta pessoa' : st.ajuste[k] === 'menos' ? 'Bloqueado só para esta pessoa' : ''),
    teto: '<span class="eq-teto">até</span>',
  });
  assert.equal((html.match(/<h3>/g) || []).length, Object.keys(catalogo.GRUPOS).length, 'um título por grupo');
  assert.equal((html.match(/type="checkbox"/g) || []).length, catalogo.CHAVES.length);
  assert.match(html, /data-eq-chave="pedidos\.desconto" checked><span>Dar desconto ou acréscimo<\/span><\/label>\s*<span class="eq-teto">até<\/span>\s*<span class="tag eq-tag--so" title="Liberado só para esta pessoa">Só desta pessoa<\/span>/);
  assert.match(html, /data-eq-chave="tela\.equipe" ><span>Ver a equipe<\/span><\/label>\s*<span class="tag eq-tag--so" title="Bloqueado só para esta pessoa">/);
  assert.match(html, /data-eq-chave="tela\.pedidos" checked><span>Pedidos<\/span><\/label>\s*<\/div>/, 'igual ao perfil: sem etiqueta');
  assert.equal((html.match(/data-eq-voltar=/g) || []).length, 2, '"Voltar ao perfil" só nos grupos com diferença (Telas e Pedidos)');
  assert.match(html, /data-eq-todos="gestao" data-marcar="true">Marcar todos/);
  const eqjs = ler('painel/equipe.js');
  /* Limite só da pessoa: as regras de hoje (obrigatório quando só ela tem desconto; em branco, o do perfil) */
  assert.match(eqjs, /aria-label="Limite de desconto e acréscimo só desta pessoa, em %" title="\$\{eqEsc\(dicaTeto\(\)\)\}"/);
  assert.match(eqjs, /data-eq-teto-campo \$\{comDesconto \|\| t !== "" \? "" : "hidden"\}/, 'o limite aparece com o desconto ou se já tem número');
  assert.match(eqjs, /Object\.assign\(corpo, eqCorpoDoPerfil\(st, t\)\);/);
  assert.match(eqjs, /return \{ perfil: "atendente", perfilId: Number\(st\.tipo\.slice\(2\)\), mais, menos, teto: t === "" \? null : t \};/, 'o corpo do lote 4');
});

test('janela da pessoa: o que é gravado é igual ao da janela antiga para as mesmas escolhas', async (t) => {
  /* Cada caso: os passos na janela nova e as mesmas escolhas na antiga (Como no perfil / Liberar / Bloquear) */
  const CASOS = [
    ['liberar uma tela', BIA, (n) => n.marcar('tela.relatorios'), (a) => a.botao('tela.relatorios', 'mais')],
    ['bloquear uma tela e uma ação', BIA, (n) => { n.marcar('tela.pedidos'); n.marcar('exportar'); }, (a) => { a.botao('tela.pedidos', 'menos'); a.botao('exportar', 'menos'); }],
    ['marcar e desmarcar de novo = como no perfil', BIA, (n) => { n.marcar('tela.relatorios'); n.marcar('tela.relatorios'); n.marcar('tela.clientes'); n.marcar('tela.clientes'); },
      (a) => { a.botao('tela.relatorios', 'mais'); a.botao('tela.relatorios', 'perfil'); a.botao('tela.clientes', 'menos'); a.botao('tela.clientes', 'perfil'); }],
    ['voltar ao perfil num grupo', BIA, (n) => { n.marcar('tela.relatorios'); n.marcar('caixa.todos'); n.marcar('exportar'); n.voltar('caixa'); },
      (a) => { a.botao('tela.relatorios', 'mais'); a.botao('caixa.todos', 'mais'); a.botao('exportar', 'menos'); a.botao('caixa.todos', 'perfil'); a.botao('exportar', 'perfil'); }],
    ['abrir e salvar sem mexer (ajustes e limite que já tinha)', MARIA, () => {}, () => {}],
    ['voltar ao perfil em Pedidos (o limite só dela também)', MARIA, (n) => n.voltar('pedidos'), (a) => { a.botao('pedidos.desconto', 'perfil'); a.teto(''); }],
    ['desmarcar o desconto liberado mantém o limite digitado (o servidor recusa, como antes)', MARIA, (n) => n.marcar('pedidos.desconto'), (a) => a.botao('pedidos.desconto', 'perfil')],
    ['liberar o desconto com o limite só dela', BIA, (n) => { n.marcar('pedidos.desconto'); n.teto('15'); }, (a) => { a.botao('pedidos.desconto', 'mais'); a.teto('15'); }],
    ['marcar todos em Gestão', BIA, (n) => n.todos('gestao', true), (a) => ['convenios.gerenciar', 'estoque.gerenciar', 'clientes.reativacao', 'avaliacoes.ocultar'].forEach((k) => a.botao(k, 'mais'))],
    ['desmarcar todos em Caixa e financeiro', BIA, (n) => n.todos('caixa', false), (a) => ['caixa.abrir_fechar', 'caixa.movimentar', 'caixa.saldos', 'exportar'].forEach((k) => a.botao(k, 'menos'))],
    /* Trocar o perfil: fica o que continua diferente do novo perfil (o Gerente já dá Relatórios e Clientes; não dá Ver a equipe) */
    ['trocar de perfil (Atendente → Gerente)', BIA, (n) => { n.marcar('tela.relatorios'); n.marcar('tela.clientes'); n.marcar('tela.equipe'); n.tipo('p:2'); },
      (a) => { a.botao('tela.relatorios', 'mais'); a.botao('tela.clientes', 'menos'); a.botao('tela.equipe', 'menos'); a.tipo('p:2'); a.botao('tela.relatorios', 'perfil'); a.botao('tela.equipe', 'perfil'); }],
    ['trocar de perfil com ajustes que já tinha (Atendente → Caixa) e o limite', MARIA, (n) => n.tipo('p:3'), (a) => { a.tipo('p:3'); a.botao('tela.equipe', 'perfil'); }],
    ['trocar de perfil e mexer depois', BIA, (n) => { n.marcar('caixa.todos'); n.tipo('p:3'); n.marcar('tela.frente'); n.marcar('tela.estoque'); },
      (a) => { a.botao('caixa.todos', 'mais'); a.tipo('p:3'); a.botao('tela.frente', 'menos'); a.botao('tela.estoque', 'mais'); }],
    ['passar para Administrador', MARIA, (n) => n.tipo('admin'), (a) => a.tipo('admin')],
    ['passar para Garçom e voltar a um perfil', BIA, (n) => { n.marcar('tela.relatorios'); n.tipo('garcom'); n.tipo('p:1'); }, (a) => { a.botao('tela.relatorios', 'mais'); a.tipo('garcom'); a.tipo('p:1'); }],
  ];
  for (const [nome, pessoa, nova, antiga] of CASOS) {
    await t.test(nome, async () => {
      const n = janelaNova(pessoa);
      nova(n);
      const a = ANTIGA.abrir(pessoa);
      antiga(a);
      const corpoNovo = n.salvar();
      const corpoAntigo = await a.salvar();
      assert.ok(corpoAntigo, 'a janela antiga salvou');
      assert.deepEqual(gravado(corpoNovo), gravado(corpoAntigo));
      /* E a lista mostra o que a pessoa passa a poder (a mesma conta do servidor) */
      if (corpoNovo.perfil === 'atendente') {
        const p = PERFIS.find((x) => x.id === corpoNovo.perfilId);
        assert.deepEqual(n.marcadas(), servidor.efetivas(p.permissoes, corpoNovo.mais, corpoNovo.menos));
      }
    });
  }
  await t.test('trocar de perfil não muda o que a pessoa pode nas chaves que tinham ajuste', async () => {
    /* Na antiga, sem os cliques de "Como no perfil", o que ficou igual ao Gerente continuava gravado; o resultado é o mesmo */
    const n = janelaNova(BIA);
    n.marcar('tela.relatorios'); n.marcar('tela.clientes'); n.marcar('tela.equipe'); n.tipo('p:2');
    const a = ANTIGA.abrir(BIA);
    a.botao('tela.relatorios', 'mais'); a.botao('tela.clientes', 'menos'); a.botao('tela.equipe', 'menos'); a.tipo('p:2');
    const antigo = await a.salvar();
    const novo = n.salvar();
    assert.deepEqual(servidor.efetivas(gerente, novo.mais, novo.menos), servidor.efetivas(gerente, antigo.mais, antigo.menos));
    assert.deepEqual([[...novo.mais], [...novo.menos]], [[], ['tela.clientes']], 'fica só o que continua diferente do Gerente');
  });
});

test('Perfis: tabela com pessoas e ações em ícones; excluir só sem ninguém, com o motivo no title', () => {
  const html = NOVA.abaPerfis();
  assert.match(html, /<th>Perfil<\/th><th class="dir">Pessoas<\/th><th>O que pode<\/th><th class="dir">Ações<\/th>/);
  assert.equal((html.match(/class="btn-icone btn-icone--sm" data-eq-editar-perfil=/g) || []).length, 3);
  assert.equal((html.match(/class="btn-icone btn-icone--sm" data-eq-duplicar-perfil=/g) || []).length, 3);
  assert.match(html, /data-eq-excluir-perfil="1" disabled title="O perfil do sistema não se exclui \(pode ser editado\)"/);
  assert.match(html, /data-eq-excluir-perfil="3" title="Excluir"/, 'sem ninguém: pode excluir');
  assert.match(html, /<span class="tag tag--cinza" title="Perfil de quem entra como atendente">Do sistema<\/span>/);
  assert.match(html, />13 telas · 14 ações · desconto até 10%<\/td>/, '"O que pode" numa linha, com o detalhe no title');
  const eq = ler('painel/equipe.js');
  assert.match(eq, /p\.sistema \? "O perfil do sistema não se exclui \(pode ser editado\)" : p\.pessoas \? "Troque o perfil das pessoas antes de excluir" : ""/);
  assert.match(eq, /Cópia de \$\{p\.nome\}/);
});

test('janela do perfil: grupos com título, "Marcar todos", rótulos curtos e o limite na linha do desconto', () => {
  const html = NOVA.eqListaDeMarcar({ marcada: (k) => k === 'pedidos.desconto', teto: '[limite]' });
  assert.doesNotMatch(html, /Só desta pessoa|data-eq-voltar/, 'no perfil não há ajuste de pessoa');
  assert.match(html, /<h3>Pedidos e pagamentos<\/h3>/);
  assert.match(html, /data-eq-todos="telas" data-marcar="true">Marcar todos/);
  /* Rótulo curto na tela e o nome completo do catálogo (que o servidor e as mensagens usam) no title; as chaves não mudam */
  assert.match(html, /<label class="check-linha" title="Dar desconto ou acréscimo \(até o teto em %\)"><input type="checkbox" data-eq-chave="pedidos\.desconto" checked><span>Dar desconto ou acréscimo<\/span><\/label>\s*\[limite\]/);
  assert.match(html, /title="Revisar fechamento, travar mês, alterar dias anteriores, remover comprovante"><input type="checkbox" data-eq-chave="financeiro\.gerenciar" ><span>Revisar e travar o mês</);
  for (const [chave, curto] of Object.entries(NOVA.EQ_CURTO)) {
    const c = catalogo.CATALOGO.find((x) => x.chave === chave);
    assert.ok(c, `${chave} existe no catálogo`);
    assert.ok(curto.length < c.nome.length, `${chave}: o rótulo curto é mais curto`);
  }
  assert.equal(catalogo.CATALOGO.find((x) => x.chave === 'pedidos.desconto').nome, 'Dar desconto ou acréscimo (até o teto em %)', 'o catálogo compartilhado não mudou');
  const eq = ler('painel/equipe.js');
  assert.match(eq, /id="eqPerfilTeto" inputmode="decimal" aria-label="Limite de desconto e acréscimo do perfil, em %" title="Obrigatório, de 0% a 100%\. Para não limitar o desconto, informe 100%\. O acréscimo vai até R\$ 200,00\."/);
  assert.match(eq, /data-eq-teto-campo \$\{comDesconto\(\) \? "" : "hidden"\}/, 'o limite só com "Dar desconto ou acréscimo"');
  assert.match(eq, /teto: comDesconto\(\) && t !== "" \? t : null/);
  assert.match(eq, /title="Perfil de quem entra como atendente\. &quot;Ajustar a diferença do fechamento&quot; aqui também muda a opção de Configurações › Caixa\.">Do sistema/, 'a nota do perfil do sistema no title');
});

test('a conta das permissões efetivas da tela é a mesma do servidor', () => {
  const perfil = { permissoes: ['tela.pedidos', 'tela.frente', 'exportar'] };
  for (const [mais, menos] of [[[], []], [['pedidos.desconto', 'tela.pedidos'], ['exportar']], [['caixa.todos'], ['caixa.todos']], [[], catalogo.CHAVES]]) {
    assert.deepEqual([...NOVA.eqEfetivas(perfil, mais, menos)], servidor.efetivas(perfil.permissoes, mais, menos), JSON.stringify([mais, menos]));
  }
  assert.equal(NOVA.eqResumoCurto(['tela.pedidos', 'tela.frente', 'pedidos.desconto'], 10), '2 telas · 1 ação · desconto até 10%');
  assert.equal(NOVA.eqResumoCurto(['tela.pedidos'], null), '1 tela');
  assert.equal(NOVA.eqResumoTexto(['tela.pedidos', 'pedidos.desconto', 'caixa.ajustar_diferenca'], 5), 'Telas: Pedidos\nPedidos e pagamentos: Dar desconto ou acréscimo (até 5%)\nCaixa e financeiro: Ajustar a diferença');
});

test('Configurações › Caixa leva para Equipe › Perfis (o interruptor saiu da tela)', () => {
  const fin = ler('painel/financeiro.js');
  assert.doesNotMatch(fin, /data-ajuste-atendente|mudarQuemAjusta/);
  assert.match(fin, /data-ir-equipe-perfis/);
  assert.match(ler('painel/equipe.js'), /\[data-ir-equipe-perfis\]"\)\) \{ eq\.aba = "perfis"; return abrirSecao\("equipe"\); \}/);
  /* A rota continua no servidor (compatibilidade), só para o administrador */
  assert.match(fs.readFileSync(path.join(__dirname, '..', 'src', 'caixa', 'rotas.js'), 'utf8'), /r\.put\('\/ajustes\/quem', admin,/);
});

test('CSS da Equipe: o que saiu da tela saiu do painel.css', () => {
  const css = ler('painel/painel.css');
  assert.doesNotMatch(css, /\.membro|\.eq-ajustes|\.eq-ajuste\b|\.eq-resumo|\.eq-grupo--caixas/);
  for (const classe of ['eq-barra', 'tabela--equipe', 'tabela--perfis', 'eq-grupo__topo', 'eq-checks--telas', 'eq-check--desconto', 'eq-tag--so', 'eq-teto']) assert.ok(css.includes(`.${classe}`), classe);
});
