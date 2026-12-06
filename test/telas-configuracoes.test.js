// Configurações reorganizadas (07/12/2026, pedido do dono; seção 26 do PLANO-CAIXA-E-CONFIGURACOES.md).
//   • Uma linha de abas: Loja, Pagamentos, Caixas, Mesa, Impressora e som, WhatsApp e Sua marca. Pagamentos só para o
//     administrador (as rotas das formas e do modo da taxa são só dele); as outras com "Configurações". Sem nenhuma aba,
//     a página não abre. A antiga página "Configurações › Caixa" (seção contas) virou a aba Caixas (links antigos levam lá).
//   • Um jeito só de salvar (configuracoes.js › planoSalvarConfig): a faixa salva a Entrega (PUT /loja/entrega), o serviço
//     da mesa, o modo da taxa, a configuração e o funcionamento (PUT /cardapio), só o que mudou. Um rascunho velho não
//     regrava a taxa (o que a pessoa não mexeu vai com o valor de agora); a taxa inválida não deixa salvar nada.
//   • O som liga e desliga só no sino do topo (neste computador); Configurações fica com o volume e o teste, e o Salvar
//     manda o som.ativo que o servidor já tem.
//   • A etiqueta da prévia do cupom segue o papel escolhido (58 ou 80 mm).
//   • "Novo caixa" só em Configurações › Caixas; saldo e extrato só na página Caixas.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ler = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const semComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

/** configuracoes.js num contexto com a sessão de mentira (souAdmin e pode vêm do painel.js) */
function carregar({ admin = false, permissoes = [] } = {}) {
  const ctx = { structuredClone, souAdmin: () => admin, pode: (k) => admin || permissoes.includes(k) };
  vm.runInNewContext(`${ler('public/painel/configuracoes.js')}
    ;this.api = { ABAS_CONFIG, ABAS_COM_FAIXA, abasConfigVisiveis, podeAbaConfig, planoSalvarConfig, acompanharServidor,
      novoRascunhoLoja, novoRascunhoEntrega, novoRascunhoServico, novoRascunhoTaxa, marcaDaConfig, lojaMudada, CAMPOS_LOJA };`, ctx);
  /* O que sai do contexto vira objeto comum (o deepStrictEqual compara também o protótipo) */
  const comum = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
  const api = { ...ctx.api };
  for (const k of ['abasConfigVisiveis', 'planoSalvarConfig', 'lojaMudada']) api[k] = (...a) => comum(ctx.api[k](...a));
  for (const k of ['ABAS_CONFIG', 'ABAS_COM_FAIXA', 'CAMPOS_LOJA']) api[k] = comum(ctx.api[k]);
  return api;
}
const ids = (abas) => abas.map(([id]) => id);

test('abas: uma linha, na ordem de montar a loja, cada uma só para quem pode', () => {
  const admin = carregar({ admin: true });
  assert.deepEqual(ids(admin.abasConfigVisiveis()), ['loja', 'pagamentos', 'caixas', 'mesa', 'impressao', 'whatsapp', 'marca']);
  assert.deepEqual(admin.ABAS_CONFIG.map(([, , nome]) => nome), ['Loja', 'Pagamentos', 'Caixas', 'Mesa', 'Impressora e som', 'WhatsApp', 'Sua marca']);
  /* Quem tem Configurações e não é administrador: tudo menos Pagamentos (formas e modo da taxa) */
  const config = carregar({ permissoes: ['tela.configuracoes'] });
  assert.deepEqual(ids(config.abasConfigVisiveis()), ['loja', 'caixas', 'mesa', 'impressao', 'whatsapp', 'marca']);
  assert.equal(config.podeAbaConfig('pagamentos'), false);
  /* Sem Configurações: nenhuma aba (e a página não abre) */
  const sem = carregar({ permissoes: ['tela.pedidos', 'tela.caixas', 'financeiro.gerenciar'] });
  assert.deepEqual(sem.abasConfigVisiveis(), []);
  assert.equal(sem.podeAbaConfig('nao-existe'), false);
  /* Caixas só tem cadastros (salvam na janela): sem a faixa "Salvar alterações" */
  assert.deepEqual([...admin.ABAS_COM_FAIXA].sort(), ['impressao', 'loja', 'marca', 'mesa', 'pagamentos', 'whatsapp']);
});

test('abas: a regra de cada uma é a mesma das rotas que ela usa (servidor)', () => {
  const caixa = ler('src/caixa/rotas.js');
  const rotas = ler('src/rotas.js');
  /* Pagamentos: só o administrador */
  assert.match(caixa, /r\.get\('\/formas', admin,/);
  assert.match(caixa, /r\.put\('\/formas\/:codigo', admin,/);
  assert.match(caixa, /r\.put\('\/taxa-modo', admin,/);
  /* Loja, Mesa, Impressora e som, WhatsApp e Sua marca; Caixas (cadastro e categorias): quem tem Configurações */
  assert.match(rotas, /r\.put\('\/config', exigirPode\('tela\.configuracoes'\)/);
  assert.match(rotas, /r\.put\('\/config\/servico', exigirPode\('tela\.configuracoes'\)/);
  assert.match(rotas, /r\.put\('\/loja\/entrega', exigirPode\('tela\.configuracoes'\)/);
  for (const r of [/r\.post\('\/contas', exigirPode\('tela\.configuracoes'\)/, /r\.put\('\/contas\/:id', exigirPode\('tela\.configuracoes'\)/,
    /r\.post\('\/categorias', exigirPode\('tela\.configuracoes'\)/, /r\.put\('\/categorias\/:id', exigirPode\('tela\.configuracoes'\)/]) assert.match(caixa, r);
  /* "Formas que entram aqui" do caixa: só o administrador (o campo vai só dele) */
  const fin = ler('public/painel/financeiro.js');
  assert.match(fin, /\$\{!souAdmin\(\) \? `<p class="pequeno fraco">As formas de pagamento que entram neste caixa são escolhidas pelo administrador\.<\/p>`/);
  assert.match(fin, /\.\.\.\(souAdmin\(\) \? \{ recebe:/);
});

test('painel: a seção contas leva à aba Caixas; sem nenhuma aba, Configurações não abre', () => {
  const painel = ler('public/painel/painel.js');
  assert.match(painel, /const MENU_PAI = \{ fechamentos: "caixa", contas: "configuracoes" \};/);
  assert.match(painel, /if \(nome === "contas" && podeVer\("contas"\)\) \{ nome = "configuracoes"; abaConfig = "caixas"; \}/);
  assert.match(painel, /\(nome === "configuracoes" && !abasConfigVisiveis\(\)\.length\)\) nome = primeiraSecao\(\);/);
  assert.doesNotMatch(painel, /Configurações · Caixa/, 'sem o título da página antiga');
  assert.doesNotMatch(semComentarios(painel), /contas: render/, 'a seção contas não tem tela própria');
  /* Nomes antigos das abas também levam ao lugar certo */
  assert.match(painel, /if \(id === "caixa" \|\| id === "contas"\) id = "caixas";/);
  assert.match(painel, /if \(id === "funcionamento" \|\| id === "entrega"\) id = "loja";/);
  /* A barra mostra só as abas permitidas; nada de abas dentro de abas */
  assert.match(painel, /const barraAbasConfig = \(ativa\) => `<nav class="abas" aria-label="Configurações">\$\{abasConfigVisiveis\(\)\.map/);
  const fin = ler('public/painel/financeiro.js');
  assert.doesNotMatch(fin, /data-aba-contas|barraAbasConfig\(|aria-label="Cadastro do caixa"/);
  /* O catálogo continua com a seção (o teste do mapa de rotas e o index.html dependem disso) */
  assert.match(ler('public/painel/index.html'), /<section class="secao" data-secao="contas" hidden><\/section>/);
  assert.match(ler('public/painel/index.html'), /"configuracoes\.js",\s*"financeiro\.js",/);
});

const LANCHONETE = { rua: 'Av. Brasil', numero: '1500', bairro: 'Centro', cidade: 'São Paulo - SP', telefone: '(11) 3333-4444', abre: '18:00', fecha: '23:00', dias: [5, 6, 0], mapa: '', taxaEntrega: 5, tempoEntrega: '30–40 min', mesas: 12 };
const rascunhos = (api, extra = {}) => ({ loja: api.novoRascunhoLoja(LANCHONETE), entrega: api.novoRascunhoEntrega(LANCHONETE), servico: null, taxa: null, config: null, configBase: null, ...extra });

test('faixa "Salvar alterações": Loja salva a Entrega (PUT /loja/entrega) e o funcionamento (PUT /cardapio), só o que mudou', () => {
  const api = carregar({ admin: true });
  const agora = { lanchonete: LANCHONETE, somAtivo: true };
  /* Nada mudou: nada vai */
  assert.deepEqual(api.planoSalvarConfig(rascunhos(api), agora).passos, []);
  /* Taxa e horário */
  const r = rascunhos(api);
  r.entrega.taxaEntrega = '7,50';
  r.loja.abre = '17:30';
  r.loja.dias = [5, 6, 0, 4];
  const { passos } = api.planoSalvarConfig(r, agora);
  assert.deepEqual(passos.map((p) => [p.metodo, p.url]), [['PUT', '/loja/entrega'], ['PUT', '/cardapio']], 'a Entrega primeiro');
  assert.deepEqual(passos[0].corpo, { taxaEntrega: '7,50', tempoEntrega: '30–40 min' });
  assert.deepEqual(passos[1].corpo, { abre: '17:30', dias: [5, 6, 0, 4] }, 'só os campos mudados; nada de taxa, tempo ou mesas');
  /* Mexeu na rua: o endereço vai inteiro (o servidor monta o endereço completo com os quatro) */
  const e = rascunhos(api);
  e.loja.numero = '1600';
  assert.deepEqual(api.planoSalvarConfig(e, agora).passos[0].corpo, { numero: '1600', rua: 'Av. Brasil', bairro: 'Centro', cidade: 'São Paulo - SP' });
  /* Endereço antigo num campo só: separado em rua, número e bairro, sem contar como mudança */
  const antigo = api.novoRascunhoLoja({ endereco: 'Rua das Flores, 25, Jardim', cidade: 'Jaborandi/SP' });
  assert.deepEqual([antigo.rua, antigo.numero, antigo.bairro], ['Rua das Flores', '25', 'Jardim']);
  assert.deepEqual(api.lojaMudada(antigo), {});
  /* O corpo da loja nunca leva a taxa (o 409 do PUT /cardapio é para tela antiga que manda outra taxa) */
  for (const c of api.CAMPOS_LOJA) assert.ok(!/taxa|tempo|mesas/.test(c), c);
  assert.match(ler('public/compartilhado/js/dados.js'), /const \{ taxaEntrega: _taxa, \.\.\.lanchonete \} = Fomito\.dados\.lanchonete;/);
});

test('faixa: a taxa inválida não deixa salvar nada; o rascunho velho não regrava a taxa', () => {
  const api = carregar({ admin: true });
  const agora = { lanchonete: LANCHONETE, somAtivo: true };
  for (const [taxa, erro] of [['', 'Informe a taxa de entrega. Para frete grátis, use 0.'], ['abc', 'Informe a taxa em reais, por exemplo 7,50.'], ['7,505', 'Informe a taxa em reais, por exemplo 7,50.']]) {
    const r = rascunhos(api);
    r.entrega.taxaEntrega = taxa;
    r.loja.abre = '17:00'; // a mudança da loja também fica
    assert.deepEqual(api.planoSalvarConfig(r, agora), { erro }, taxa);
  }
  /* Outra pessoa mudou a taxa para 9 depois que este rascunho foi criado. Aqui só o tempo mudou:
     a taxa vai com o valor de agora (9), não com a do rascunho (5) */
  const r = rascunhos(api);
  r.entrega.tempoEntrega = '40–50 min';
  const depois = { ...agora, lanchonete: { ...LANCHONETE, taxaEntrega: 9 } };
  assert.deepEqual(api.planoSalvarConfig(r, depois).passos[0].corpo, { taxaEntrega: 9, tempoEntrega: '40–50 min' });
  /* Ao voltar à aba, o que a pessoa não mexeu acompanha o servidor; o que ela mexeu fica */
  api.acompanharServidor({ entrega: r.entrega }, depois);
  assert.equal(r.entrega.taxaEntrega, '9,00');
  assert.equal(r.entrega.tempoEntrega, '40–50 min');
  const l = rascunhos(api).loja;
  l.abre = '19:00';
  api.acompanharServidor({ loja: l }, { lanchonete: { ...LANCHONETE, fecha: '22:00', telefone: '(11) 4444-5555' } });
  assert.deepEqual([l.abre, l.fecha, l.telefone], ['19:00', '22:00', '(11) 4444-5555']);
  assert.deepEqual(api.lojaMudada(l), { abre: '19:00' }, 'o horário de fechar novo não volta ao antigo');
});

test('faixa: Mesa, "Como mostrar a taxa" e a configuração (o som.ativo é o do servidor)', () => {
  const api = carregar({ admin: true });
  const servico = api.novoRascunhoServico({ ativo: false, bp: 1000, modo: 'incluso' });
  servico.pct = '12,5';
  const taxa = api.novoRascunhoTaxa('lancar');
  taxa.modo = 'relatorio';
  const config = { marca: { nome: 'Loja' }, impressao: { largura: '80mm' }, som: { ativo: false, volume: 0.6 } };
  const configBase = api.marcaDaConfig(config);
  /* Só o sino mexeu no som.ativo (neste computador): a configuração não conta como mudada */
  assert.deepEqual(api.planoSalvarConfig({ config: { ...config, som: { ...config.som, ativo: true } }, configBase }, { somAtivo: true }).passos, []);
  config.impressao = { largura: '58mm' };
  const { passos } = api.planoSalvarConfig({ servico, taxa, config, configBase }, { somAtivo: true });
  assert.deepEqual(passos.map((p) => [p.qual, p.url]), [['servico', '/config/servico'], ['taxa', '/financeiro/taxa-modo'], ['config', '/config']]);
  assert.deepEqual(passos[0].corpo, { bp: 1250 }, 'só o que mudou');
  assert.deepEqual(passos[1].corpo, { modo: 'relatorio' });
  assert.equal(passos[2].corpo.som.ativo, true, 'o som.ativo que vai é o do servidor, não o do rascunho');
  assert.equal(passos[2].corpo.impressao.largura, '58mm');
  /* Percentual fora da faixa: nada é salvo */
  for (const pct of ['31', 'dez', '']) {
    const s = api.novoRascunhoServico({ ativo: true, bp: 1000, modo: 'opcional' });
    s.pct = pct;
    assert.match(api.planoSalvarConfig({ servico: s, taxa }, { somAtivo: true }).erro, /entre 0 e 30/, pct);
  }
  /* O serviço que a pessoa não mexeu acompanha o servidor */
  const s = api.novoRascunhoServico({ ativo: false, bp: 1000, modo: 'incluso' });
  s.modo = 'opcional';
  api.acompanharServidor({ servico: s }, { servico: { ativo: true, bp: 800, modo: 'incluso' } });
  assert.deepEqual([s.ativo, s.pct, s.modo], [true, '8', 'opcional']);
  assert.deepEqual(api.planoSalvarConfig({ servico: s }, { somAtivo: true }).passos[0].corpo, { modo: 'opcional' });
});

test('telas: um jeito só de salvar (sem "Salvar serviço" e sem o modo da taxa que gravava na hora)', () => {
  const formas = ler('public/painel/formas.js');
  assert.doesNotMatch(formas, /data-salvar-servico|Salvar serviço/);
  assert.doesNotMatch(formas, /Fomito\.api\("PUT", "\/financeiro\/taxa-modo"|Fomito\.api\("PUT", "\/config\/servico"/);
  assert.match(formas, /data-servico="ativo"/);
  assert.match(formas, /data-taxa-modo/);
  const painel = ler('public/painel/painel.js');
  assert.match(painel, /if \(e\.target\.closest\("#cfgSalvar"\)\) return salvarConfiguracoes\(/);
  assert.match(painel, /const plano = planoSalvarConfig\(/);
  assert.match(painel, /if \(t\.dataset\.taxaModo != null && t\.checked\) rascunhoTaxa\.modo = t\.value;/);
  /* Sair de Configurações esquece os rascunhos das rotas próprias (lote 5b), como fazia o da Entrega */
  assert.match(painel, /if \(nome !== "configuracoes"\) esquecerRascunhosDoServidor\(\);/);
  assert.match(painel, /function esquecerRascunhosDoServidor\(\) \{ rascunhoEntrega = null; rascunhoServico = null; rascunhoTaxa = null; \}/);
  /* A Entrega usa o campo de moeda padrão */
  assert.match(painel, /<div class="campo-moeda"><span>R\$<\/span><input id="cfgTaxa"/);
});

test('som num lugar só: o liga/desliga é o sino do topo; Configurações tem o volume e o teste', () => {
  const painel = ler('public/painel/painel.js');
  assert.doesNotMatch(painel, /id="sAtivo"|Tocar som a cada novo pedido|rascunho\.som\.ativo/);
  assert.match(painel, /<input id="sVolume" class="cfg-volume" type="range"/);
  assert.match(painel, /id="sTeste"/);
  /* O sino grava neste computador (fomito.som); o Salvar manda o valor do servidor */
  assert.match(painel, /Fomito\.config\.somNesteAparelho\(cfg\.som\.ativo\);/);
  assert.match(painel, /somAtivo: Fomito\.estado\.config\?\.som\?\.ativo !== false/);
  assert.match(ler('public/compartilhado/js/config.js'), /if \(local !== null\) c\.som\.ativo = local;/);
  assert.match(ler('public/painel/painel.css'), /\.cfg-volume \{[^}]*accent-color: var\(--roxo\);/);
});

test('etiqueta do papel: a prévia do cupom mostra a largura escolhida', () => {
  const painel = ler('public/painel/painel.js');
  assert.match(painel, /<span class="tag tag--cinza" id="etiquetaPapel" title="Largura do papel">\$\{escHtml\(imp\.largura \|\| "80mm"\)\}<\/span>/);
  assert.match(painel, /rascunho\.impressao\.largura = t\.value;\s*const etiqueta = \$\("#etiquetaPapel"\); if \(etiqueta\) etiqueta\.textContent = t\.value;/);
  assert.doesNotMatch(painel, /<span class="tag tag--cinza">80mm<\/span>/);
});

test('Caixas: tabela simples; "Novo caixa" só aqui; saldo e extrato só na página Caixas', () => {
  const fin = ler('public/painel/financeiro.js');
  const aba = fin.slice(fin.indexOf('function abaCaixasCfg()'), fin.indexOf('3. JANELAS'));
  assert.match(aba, /<thead><tr><th>Caixa<\/th><th>Tipo<\/th><th>Quem usa<\/th><th>Formas que entram<\/th><th>Situação<\/th><th><\/th><\/tr><\/thead>/);
  assert.match(aba, /data-nova-conta/);
  assert.doesNotMatch(fin, /data-extrato-conta|Saldo atual de todos os caixas|function cartaoConta/);
  /* A página Caixas não tem mais o "Novo caixa" (Editar e Ativar continuam lá) */
  const caixa = ler('public/painel/caixa.js');
  assert.doesNotMatch(caixa, /data-novo-caixa/);
  assert.match(caixa, /data-editar-caixa/);
  assert.match(caixa, /data-ativar-caixa/);
  /* Ativar e desativar: o interruptor "Caixa ativo" da janela do caixa continua */
  assert.match(fin, /<input type="checkbox" id="ctAtivo" aria-label="Caixa ativo"/);
  /* Configurações › Caixas não depende da lista de Movimentações (quem tem só Configurações) */
  assert.match(fin, /pode\("tela\.movimentacoes"\) \? Fomito\.api\("GET", "\/financeiro\/movimentos\/usuarios"\) : \[\]/);
});

test('WhatsApp: lista com liga/desliga, edição com variáveis; nenhum texto padrão mudou', () => {
  const painel = ler('public/painel/painel.js');
  assert.match(painel, /data-abrir-msg="\$\{id\}"/);
  assert.match(painel, /data-var="\{\$\{v\}\}"/);
  assert.match(painel, /ta\.setRangeText\(variavel, ini, fim, "end"\);/);
  /* Os textos padrão do painel são os do servidor (a revisão não mexeu em nenhum) */
  const el = () => ({ style: { setProperty() {} }, appendChild() {} });
  const ctx = { structuredClone, document: { documentElement: el(), head: el(), getElementById: () => ({}), querySelector: () => null, createElement: el, title: '' } };
  ctx.window = ctx;
  ctx.Fomito = {};
  vm.runInNewContext(ler('public/compartilhado/js/config.js'), ctx);
  const tela = ctx.Fomito.config.padrao().whatsapp.modelos;
  const servidor = require('../src/padrao/config.json').whatsapp.modelos;
  for (const [id, m] of Object.entries(tela)) assert.equal(m.texto, servidor[id]?.texto, id);
});
