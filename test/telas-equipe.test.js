// Etapa 4 · lote 6 e padronização de 07/12: tela Equipe com Pessoas e Perfis (teste estático e das funções da tela, sem navegador).
//   • equipe.js é carregado antes do painel.js e é o único renderEquipe; só o administrador gere (quem tem "Ver a
//     equipe" vê a mesma tabela, sem ações); usa a API do lote 4 (GET/POST/PUT/DELETE /usuarios e /perfis).
//   • Pessoas em tabela: chips por tipo de acesso (lembrado por usuário), busca, "Novo acesso"; tipo de acesso
//     (Administrador, cada perfil, Garçom, Motoboy).
//   • Janela da pessoa: a lista de marcar preenchida pelo perfil; marcar o que o perfil não dá libera, desmarcar o que ele dá
//     bloqueia, "Voltar ao perfil" desfaz; trocar o perfil NÃO mexe nos ajustes (revisão de 07/12, como a janela antiga).
//     O PUT é IGUAL ao da janela antiga (5d715cc, guardada em test/referencias/equipe-5d715cc.js) com as mesmas ações:
//     as duas janelas de verdade (janelaPessoa) são abertas aqui com um DOM falso e dirigidas pelos eventos delas.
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
const pessoa = (usuario, perfilId, mais = [], menos = [], tetoProprio = null) => ({ usuario, nome: usuario, perfil: 'atendente', perfilId, perfilNome: PERFIS[perfilId - 1].nome, mais, menos, tetoProprio });
const MARIA = { ...pessoa('maria', 1, ['pedidos.desconto'], ['tela.equipe'], 8), nome: 'Maria' };
const BIA = { ...pessoa('bia', 1), nome: 'Bia' };
const CARLA = pessoa('carla', 1, [], ['tela.clientes']); // Atendente com Clientes bloqueado
const GUI = pessoa('gui', 2, [], ['pedidos.desconto', 'tela.relatorios']); // Gerente sem desconto e sem Relatórios
const RUI = pessoa('rui', 1, ['tela.pedidos']); // liberação redundante: o Atendente já dá Pedidos
const VELHO = pessoa('velho', 1, ['tela.relatorios', 'chave.antiga'], ['outra.antiga']); // chaves que saíram do catálogo
const PESSOAS = [
  { usuario: 'dono', nome: 'Dono', perfil: 'admin' }, MARIA, BIA,
  { usuario: 'gil', nome: 'Gil', perfil: 'garcom' }, { usuario: 'ze', nome: 'Zé', perfil: 'motoboy' },
];

/** Roda um equipe.js num contexto com um DOM falso mínimo (o bastante para a janela da pessoa e as tabelas) */
function contexto(codigo) {
  const enviados = [];
  const el = () => ({ value: '', textContent: '', hidden: false, innerHTML: '', title: '', addEventListener() {}, focus() {} });
  let teto = null; // o campo #eqTeto, que existe enquanto a lista de ajustes o tiver
  let lista = ''; // o HTML da lista de ajustes (o que a pessoa vê)
  const ajustes = {
    set innerHTML(html) {
      lista = html;
      const m = /id="eqTeto"[^>]*?value="([^"]*)"/.exec(html) || /value="([^"]*)"[^>]*?id="eqTeto"/.exec(html);
      teto = m ? { ...el(), id: 'eqTeto', value: m[1].replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&amp;/g, '&') } : null;
    },
    get innerHTML() { return lista; },
    contains: () => false,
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
      acao: async (metodo, rota, corpo) => { enviados.push(JSON.stringify({ metodo, rota, corpo })); throw new Error('parar aqui'); },
      api: async () => ({}), sincronizar: async () => {},
    },
  };
  vm.runInNewContext(`${codigo}\n;this.eq = eq;`, ctx);
  Object.assign(ctx.eq, { perfis: PERFIS, pessoas: PESSOAS, catalogo: catalogo.CATALOGO, grupos: catalogo.GRUPOS });
  const clique = (seletor, dataset) => handlers.click({ target: { closest: (s) => (s === seletor ? { dataset, parentElement: { querySelectorAll: () => [] } } : null) } });
  return {
    ctx,
    /** Abre a janela de verdade (janelaPessoa) e devolve as ações da pessoa nela, pelos eventos que a janela escuta */
    abrir(u) {
      teto = null; lista = ''; // janela nova: o campo ainda não existe (como num DOM de verdade)
      ctx.janelaPessoa(u);
      return {
        /* Janela antiga: os botões Como no perfil / Liberar / Bloquear */
        botao: (k, valor) => clique('[data-eq-ajuste]', { eqAjuste: k, valor }),
        /* Janela nova: a caixa da linha (change com o checked novo), "Marcar todos" (data-marcar) e "Voltar ao perfil" */
        caixa: (k) => {
          assert.ok(lista.includes(`data-eq-chave="${k}"`), `a caixa ${k} está na lista`);
          const marcada = lista.includes(`data-eq-chave="${k}" checked`);
          handlers.change({ target: { id: '', checked: !marcada, dataset: { eqChave: k }, matches: (s) => s === '[data-eq-chave]' } });
        },
        todos: (g) => {
          const m = new RegExp(`data-eq-todos="${g}" data-marcar="(true|false)"`).exec(lista);
          assert.ok(m, `"Marcar todos" de ${g} à vista`);
          clique('[data-eq-todos]', { eqTodos: g, marcar: m[1] });
        },
        voltar: (g) => { assert.ok(lista.includes(`data-eq-voltar="${g}"`), `"Voltar ao perfil" de ${g} à vista`); clique('[data-eq-voltar]', { eqVoltar: g }); },
        /* As duas: o select do tipo de acesso e o campo do limite */
        tipo: (v) => handlers.change({ target: { id: 'eqTipo', value: v, matches: () => false } }),
        teto: (v) => { teto.value = v; handlers.input({ target: teto }); },
        lista: () => lista,
        marcadas: () => [...lista.matchAll(/data-eq-chave="([^"]+)" checked/g)].map((m) => m[1]),
        salvar: async () => { const n = enviados.length; await aoSalvar({ preventDefault() {} }); return enviados.length > n ? enviados.at(-1) : null; },
      };
    },
  };
}

const ANTIGA = contexto(fs.readFileSync(path.join(__dirname, 'referencias', 'equipe-5d715cc.js'), 'utf8'));
const JANELA_NOVA = contexto(`${ler('painel/equipe.js')}
;Object.assign(this, { eqEstadoDaPessoa, eqMarcadaNaPessoa, eqCorpoDoPerfil, eqEfetivas, eqResumoCurto,
  eqResumoTexto, tabelaPessoas, abaPerfis, eqListaDeMarcar, EQ_CURTO, mudarFiltroEq, tagDaPessoa });`);
const NOVA = JANELA_NOVA.ctx;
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

  /* Segurança final (07/12): quem só vê a equipe recebe nome e tipo (sem o login): a tabela não tem a coluna Usuário */
  const so = NOVA.tabelaPessoas(NOVA.sessao?.usuarios?.() || PESSOAS.map(({ nome, perfil }) => ({ nome, perfil })), false);
  assert.doesNotMatch(so, /data-eq-editar-pessoa|data-eq-remover|data-eq-nova-pessoa|Ações/, 'só leitura: sem ações');
  assert.match(so, /<th>Nome<\/th><th>Acesso<\/th><\/tr>/);
  assert.doesNotMatch(so, /Usuário|eq-usuario|undefined/, 'sem a coluna dos logins');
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

test('janela da pessoa: o PUT é igual ao da janela antiga com as mesmas ações', async (t) => {
  /* Cada caso: as ações na janela nova (caixas, "Marcar todos", "Voltar ao perfil", tipo, limite) e as mesmas na antiga
     (Como no perfil / Liberar / Bloquear, tipo, limite). Nenhum clique a mais na antiga para "ficar igual". */
  const GESTAO = ['convenios.gerenciar', 'estoque.gerenciar', 'clientes.reativacao', 'clientes.gerenciar', 'avaliacoes.ocultar', 'mensalidade.ver'];
  const CASOS = [
    ['liberar uma tela', BIA, (n) => n.caixa('tela.relatorios'), (a) => a.botao('tela.relatorios', 'mais')],
    ['bloquear uma tela e uma ação', BIA, (n) => { n.caixa('tela.pedidos'); n.caixa('exportar'); }, (a) => { a.botao('tela.pedidos', 'menos'); a.botao('exportar', 'menos'); }],
    ['marcar e desmarcar de novo = como no perfil', BIA, (n) => { n.caixa('tela.relatorios'); n.caixa('tela.relatorios'); n.caixa('tela.clientes'); n.caixa('tela.clientes'); },
      (a) => { a.botao('tela.relatorios', 'mais'); a.botao('tela.relatorios', 'perfil'); a.botao('tela.clientes', 'menos'); a.botao('tela.clientes', 'perfil'); }],
    ['voltar ao perfil num grupo', BIA, (n) => { n.caixa('tela.relatorios'); n.caixa('caixa.todos'); n.caixa('exportar'); n.voltar('caixa'); },
      (a) => { a.botao('tela.relatorios', 'mais'); a.botao('caixa.todos', 'mais'); a.botao('exportar', 'menos'); a.botao('caixa.todos', 'perfil'); a.botao('exportar', 'perfil'); }],
    ['abrir e salvar sem mexer (ajustes e limite que já tinha)', MARIA, () => {}, () => {}],
    ['voltar ao perfil em Pedidos (o limite só dela também)', MARIA, (n) => n.voltar('pedidos'), (a) => { a.botao('pedidos.desconto', 'perfil'); a.teto(''); }],
    ['desmarcar o desconto liberado mantém o limite digitado (o servidor recusa, como antes)', MARIA, (n) => n.caixa('pedidos.desconto'), (a) => a.botao('pedidos.desconto', 'perfil')],
    ['liberar o desconto com o limite só dela', BIA, (n) => { n.caixa('pedidos.desconto'); n.teto('15'); }, (a) => { a.botao('pedidos.desconto', 'mais'); a.teto('15'); }],
    ['digitar o limite num perfil que dá desconto', GUI, (n) => { n.caixa('pedidos.desconto'); n.teto('7'); }, (a) => { a.botao('pedidos.desconto', 'perfil'); a.teto('7'); }],
    ['marcar todos em Gestão', BIA, (n) => n.todos('gestao'), (a) => GESTAO.forEach((k) => a.botao(k, 'mais'))],
    ['marcar todos e depois desmarcar todos em Caixa e financeiro', BIA, (n) => { n.todos('caixa'); n.todos('caixa'); },
      (a) => {
        ['caixa.ajustar_diferenca', 'caixa.todos', 'financeiro.gerenciar'].forEach((k) => a.botao(k, 'mais'));
        [['caixa.abrir_fechar', 'menos'], ['caixa.movimentar', 'menos'], ['caixa.ajustar_diferenca', 'perfil'], ['caixa.saldos', 'menos'], ['caixa.todos', 'perfil'], ['exportar', 'menos'], ['financeiro.gerenciar', 'perfil']].forEach(([k, v]) => a.botao(k, v));
      }],
    /* Trocar o perfil não mexe nos ajustes (como na antiga) */
    ['trocar de perfil (Atendente → Gerente)', BIA, (n) => { n.caixa('tela.relatorios'); n.caixa('tela.clientes'); n.caixa('tela.equipe'); n.tipo('p:2'); },
      (a) => { a.botao('tela.relatorios', 'mais'); a.botao('tela.clientes', 'menos'); a.botao('tela.equipe', 'menos'); a.tipo('p:2'); }],
    ['trocar e voltar com bloqueio (Atendente → Caixa → Atendente)', CARLA, (n) => { n.tipo('p:3'); n.tipo('p:1'); }, (a) => { a.tipo('p:3'); a.tipo('p:1'); }],
    ['trocar e voltar com liberação (Atendente → Gerente → Atendente)', BIA, (n) => { n.caixa('tela.relatorios'); n.tipo('p:2'); n.tipo('p:1'); }, (a) => { a.botao('tela.relatorios', 'mais'); a.tipo('p:2'); a.tipo('p:1'); }],
    ['Gerente sem desconto → Caixa → Gerente', GUI, (n) => { n.tipo('p:3'); n.tipo('p:2'); }, (a) => { a.tipo('p:3'); a.tipo('p:2'); }],
    ['terceiro perfil e volta (Atendente → Gerente → Caixa → Atendente)', MARIA, (n) => { n.tipo('p:2'); n.tipo('p:3'); n.tipo('p:1'); }, (a) => { a.tipo('p:2'); a.tipo('p:3'); a.tipo('p:1'); }],
    ['trocar de perfil e mexer depois', BIA, (n) => { n.caixa('caixa.todos'); n.tipo('p:3'); n.caixa('tela.frente'); n.caixa('tela.estoque'); },
      (a) => { a.botao('caixa.todos', 'mais'); a.tipo('p:3'); a.botao('tela.frente', 'menos'); a.botao('tela.estoque', 'mais'); }],
    ['ajuste redundante fica gravado', RUI, () => {}, () => {}],
    ['ajuste redundante e "Marcar todos" nas Telas', RUI, (n) => n.todos('telas'), (a) => ['tela.visao_geral', 'tela.relatorios', 'tela.cardapio', 'tela.configuracoes'].forEach((k) => a.botao(k, 'mais'))],
    ['ajuste redundante desmarcado vira bloqueio', RUI, (n) => n.caixa('tela.pedidos'), (a) => a.botao('tela.pedidos', 'menos')],
    ['passar para Administrador', MARIA, (n) => n.tipo('admin'), (a) => a.tipo('admin')],
    ['passar para Garçom e voltar a um perfil', BIA, (n) => { n.caixa('tela.relatorios'); n.tipo('garcom'); n.tipo('p:1'); }, (a) => { a.botao('tela.relatorios', 'mais'); a.tipo('garcom'); a.tipo('p:1'); }],
  ];
  for (const [nome, quem, nova, antiga] of CASOS) {
    await t.test(nome, async () => {
      const n = JANELA_NOVA.abrir(quem);
      nova(n);
      const a = ANTIGA.abrir(quem);
      antiga(a);
      const putNovo = await n.salvar();
      const putAntigo = await a.salvar();
      assert.ok(putAntigo, 'a janela antiga enviou');
      assert.equal(putNovo, putAntigo, 'o PUT é o mesmo, caractere por caractere');
      /* A lista mostra o que a pessoa passa a poder (a mesma conta do servidor) */
      const { corpo } = JSON.parse(putNovo);
      if (corpo.perfil === 'atendente') assert.deepEqual(n.marcadas(), servidor.efetivas(PERFIS[corpo.perfilId - 1].permissoes, corpo.mais, corpo.menos));
    });
  }

  await t.test('trocar e voltar não dá nada a mais (os exemplos da revisão)', async () => {
    for (const [quem, passos, perdidos] of [[GUI, ['p:3', 'p:2'], ['pedidos.desconto', 'tela.relatorios']], [CARLA, ['p:3', 'p:1'], ['tela.clientes']]]) {
      const n = JANELA_NOVA.abrir(quem);
      passos.forEach((v) => n.tipo(v));
      const { corpo } = JSON.parse(await n.salvar());
      assert.deepEqual([...corpo.menos], quem.menos, 'os bloqueios ficam');
      for (const k of perdidos) assert.ok(!n.marcadas().includes(k), `${k} continua desmarcado`);
    }
  });

  await t.test('etiquetas: "Só desta pessoa" só quando muda o resultado no perfil escolhido', async () => {
    const n = JANELA_NOVA.abrir(BIA);
    n.caixa('tela.relatorios'); n.caixa('tela.clientes'); n.caixa('tela.equipe');
    /* As linhas com a etiqueta "Só desta pessoa", na ordem da lista */
    const so = () => n.lista().split('<div class="eq-check').filter((l) => l.includes('eq-tag--so')).map((l) => /data-eq-chave="([^"]+)"/.exec(l)[1]);
    assert.deepEqual(so(), ['tela.relatorios', 'tela.clientes', 'tela.equipe'], 'no Atendente, as três mudam o resultado');
    n.tipo('p:2'); // o Gerente já dá Relatórios e já não dá Ver a equipe: só Clientes muda o resultado
    assert.deepEqual(so(), ['tela.clientes']);
    assert.match(n.lista(), /title="Relatórios\nLiberado só para esta pessoa \(o perfil também dá\)"><input type="checkbox" data-eq-chave="tela\.relatorios" checked>/);
    assert.match(n.lista(), /title="Ver a equipe\nBloqueado só para esta pessoa \(o perfil também não dá\)"><input type="checkbox" data-eq-chave="tela\.equipe" >/);
    n.tipo('p:1'); // de volta: as três de novo, nada se perdeu
    assert.deepEqual(so(), ['tela.relatorios', 'tela.clientes', 'tela.equipe']);
    /* Ajuste redundante desde a abertura: marcado, sem etiqueta e sem "Voltar ao perfil" */
    const r = JANELA_NOVA.abrir(RUI);
    assert.match(r.lista(), /title="Pedidos\nLiberado só para esta pessoa \(o perfil também dá\)"><input type="checkbox" data-eq-chave="tela\.pedidos" checked>/);
    assert.doesNotMatch(r.lista(), /eq-tag--so|data-eq-voltar/);
  });

  await t.test('limite digitado: "Voltar ao perfil" aparece na hora', async () => {
    const n = JANELA_NOVA.abrir(GUI);
    n.caixa('pedidos.desconto'); // o Gui tinha o desconto bloqueado: marcar volta ao perfil (o Gerente dá desconto)
    assert.doesNotMatch(n.lista(), /data-eq-voltar="pedidos"/);
    n.teto('7');
    assert.match(n.lista(), /data-eq-voltar="pedidos"/);
    assert.match(n.lista(), /title="limite só desta pessoa: 7%">Só desta pessoa/);
  });

  await t.test('chave fora do catálogo: a nova não reenvia (a antiga reenviava e o servidor recusava)', async () => {
    const n = JANELA_NOVA.abrir(VELHO);
    const a = ANTIGA.abrir({ ...VELHO, mais: ['tela.relatorios'], menos: [] }); // a antiga, com as chaves já filtradas
    const putNovo = await n.salvar();
    assert.equal(putNovo, await a.salvar());
    assert.deepEqual(gravado(JSON.parse(putNovo).corpo).mais, ['tela.relatorios']);
    const semFiltro = JSON.parse(await ANTIGA.abrir(VELHO).salvar()).corpo;
    assert.throws(() => servidor.lerAcesso(semFiltro), (err) => err.status === 400 && /Permissão desconhecida/.test(err.message));
    assert.doesNotMatch(NOVA.tagDaPessoa({ ...VELHO, mais: ['chave.antiga'], menos: ['outra.antiga'], permissoes: [] }), /Com ajustes/, '"Com ajustes" não conta chave fora do catálogo');
    assert.match(NOVA.tagDaPessoa({ ...VELHO, permissoes: [] }), /title="Só desta pessoa: 1 liberada">Com ajustes/);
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
  assert.match(html, />13 telas · 17 ações · desconto até 10%<\/td>/, '"O que pode" numa linha, com o detalhe no title'); // 17/12: + Ver a mensalidade do Fomito; 07/12: + Ver valores dos pedidos; 11/12: + Bloquear e excluir cliente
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
  assert.match(eq, /title="Perfil de quem entra como atendente\. &quot;Ajustar a diferença do fechamento&quot; aqui também acerta a opção antiga da loja com o mesmo nome.">Do sistema/, 'a nota do perfil do sistema no title');
});

test('a conta das permissões efetivas da tela é a mesma do servidor', () => {
  const perfil = { permissoes: ['tela.pedidos', 'tela.frente', 'exportar'] };
  for (const [mais, menos] of [[[], []], [['pedidos.desconto', 'tela.pedidos'], ['exportar']], [['caixa.todos'], ['caixa.todos']], [[], catalogo.CHAVES]]) {
    assert.deepEqual([...NOVA.eqEfetivas(perfil, mais, menos)], servidor.efetivas(perfil.permissoes, mais, menos), JSON.stringify([mais, menos]));
  }
  assert.equal(NOVA.eqResumoCurto(['tela.pedidos', 'tela.frente', 'pedidos.desconto'], 10), '2 telas · 1 ação · desconto até 10%');
  assert.equal(NOVA.eqResumoCurto(['tela.pedidos'], null), '1 tela · sem valores'); // 07/12: Pedidos sem "Ver valores dos pedidos"
  assert.equal(NOVA.eqResumoCurto(['tela.pedidos', 'pedidos.valores'], null), '1 tela · 1 ação');
  assert.equal(NOVA.eqResumoCurto(['tela.pedidos', 'tela.comandas'], null), '2 telas · sem valores', 'o perfil Cozinha');
  assert.equal(NOVA.eqResumoCurto(['tela.frente', 'tela.pedidos'], null), '2 telas', 'a Frente de caixa vê os valores');
  assert.equal(NOVA.eqResumoCurto(['tela.estoque'], null), '1 tela', 'sem Pedidos nem Comandas: nada a dizer');
  assert.equal(NOVA.eqResumoTexto(['tela.pedidos', 'pedidos.valores', 'pedidos.desconto', 'caixa.ajustar_diferenca'], 5), 'Telas: Pedidos\nPedidos e pagamentos: Ver valores dos pedidos, Dar desconto ou acréscimo (até 5%)\nCaixa e financeiro: Ajustar a diferença');
  assert.equal(NOVA.eqResumoTexto(['tela.pedidos', 'tela.comandas'], null), 'Telas: Pedidos, Comandas\nPedidos e Comandas sem valores: só os itens, as observações e o tempo');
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
