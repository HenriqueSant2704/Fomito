// Configurações reorganizadas (07/12/2026, pedido do dono; seção 26 do PLANO-CAIXA-E-CONFIGURACOES.md).
//   • Uma linha de abas: Loja, Pagamentos, Caixas, Mesa, Impressora e som, WhatsApp, Sua marca e Financeiro. Pagamentos e
//     Financeiro só para o
//     administrador (as rotas das formas e do modo da taxa são só dele); as outras com "Configurações". Sem nenhuma aba,
//     a página não abre. A antiga página "Configurações › Caixa" (seção contas) virou a aba Caixas (links antigos levam lá).
//   • Um jeito só de salvar (configuracoes.js › planoSalvarConfig): a faixa salva a Entrega (PUT /loja/entrega), o serviço
//     da mesa, o modo da taxa, a configuração e o funcionamento (PUT /loja/funcionamento), só o que mudou. Um rascunho velho não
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
const { zerar, pular } = require('./ajuda-banco');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });
const ler = (rel) => fs.readFileSync(path.join(__dirname, '..', rel), 'utf8');
const semComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

/** configuracoes.js num contexto com a sessão de mentira (souAdmin e pode vêm do painel.js) */
function carregar({ admin = false, permissoes = [] } = {}) {
  const ctx = { structuredClone, souAdmin: () => admin, pode: (k) => admin || permissoes.includes(k) };
  vm.runInNewContext(`${ler('public/painel/configuracoes.js')}
    ;this.api = { ABAS_CONFIG, ABAS_COM_FAIXA, abasConfigVisiveis, podeAbaConfig, planoSalvarConfig, acompanharServidor,
      novoRascunhoLoja, novoRascunhoEntrega, novoRascunhoServico, novoRascunhoTaxa, lojaMudada, CAMPOS_LOJA,
      configComMudancas, configMudou, executarPlano, mensagemDoSalvar, passosSemPermissao };`, ctx);
  /* O que sai do contexto vira objeto comum (o deepStrictEqual compara também o protótipo) */
  const comum = (x) => (x === undefined ? x : JSON.parse(JSON.stringify(x)));
  const api = { ...ctx.api };
  for (const k of ['abasConfigVisiveis', 'planoSalvarConfig', 'lojaMudada', 'configComMudancas', 'passosSemPermissao']) api[k] = (...a) => comum(ctx.api[k](...a));
  api.executarPlano = async (...a) => comum(await ctx.api.executarPlano(...a));
  for (const k of ['ABAS_CONFIG', 'ABAS_COM_FAIXA', 'CAMPOS_LOJA']) api[k] = comum(ctx.api[k]);
  return api;
}
const ids = (abas) => abas.map(([id]) => id);

test('abas: uma linha, na ordem de montar a loja, cada uma só para quem pode', () => {
  const admin = carregar({ admin: true });
  assert.deepEqual(ids(admin.abasConfigVisiveis()), ['loja', 'pagamentos', 'caixas', 'mesa', 'impressao', 'whatsapp', 'marca', 'financeiro']);
  assert.deepEqual(admin.ABAS_CONFIG.map(([, , nome]) => nome), ['Loja', 'Pagamentos', 'Caixas', 'Mesa', 'Impressora e som', 'WhatsApp', 'Sua marca', 'Financeiro']);
  /* Quem tem Configurações e não é administrador: tudo menos Pagamentos (formas e modo da taxa) */
  const config = carregar({ permissoes: ['tela.configuracoes'] });
  assert.deepEqual(ids(config.abasConfigVisiveis()), ['loja', 'caixas', 'mesa', 'impressao', 'whatsapp', 'marca']);
  assert.equal(config.podeAbaConfig('pagamentos'), false);
  assert.equal(config.podeAbaConfig('financeiro'), false);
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

test('faixa "Salvar alterações": Loja salva a Entrega (PUT /loja/entrega) e o funcionamento (PUT /loja/funcionamento), só o que mudou', () => {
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
  assert.deepEqual(passos.map((p) => [p.metodo, p.url]), [['PUT', '/loja/entrega'], ['PUT', '/loja/funcionamento']], 'a Entrega primeiro');
  assert.deepEqual(passos[0].corpo, { taxaEntrega: '7,50', tempoEntrega: '30–40 min' });
  assert.deepEqual(passos[1].corpo, { abre: '17:30', dias: [5, 6, 0, 4] }, 'só os campos mudados; nada de taxa, tempo ou mesas');
  /* Mexeu na rua: o endereço vai inteiro (o servidor monta o endereço completo com os quatro) */
  const e = rascunhos(api);
  e.loja.numero = '1600';
  assert.deepEqual(api.planoSalvarConfig(e, agora).passos[0].corpo, { numero: '1600', rua: 'Av. Brasil', bairro: 'Centro', cidade: 'São Paulo - SP' });
  /* Revisão: os do endereço que a pessoa não mexeu vão como estão no servidor agora (outra pessoa mudou o bairro) */
  assert.deepEqual(api.planoSalvarConfig(e, { ...agora, lanchonete: { ...LANCHONETE, bairro: 'Jardins' } }).passos[0].corpo,
    { numero: '1600', rua: 'Av. Brasil', bairro: 'Jardins', cidade: 'São Paulo - SP' });
  /* Endereço antigo num campo só: separado em rua, número e bairro, sem contar como mudança */
  const antigo = api.novoRascunhoLoja({ endereco: 'Rua das Flores, 25, Jardim', cidade: 'Jaborandi/SP' });
  assert.deepEqual([antigo.rua, antigo.numero, antigo.bairro], ['Rua das Flores', '25', 'Jardim']);
  assert.deepEqual(api.lojaMudada(antigo), {});
  /* O corpo da loja nunca leva a taxa, o tempo, as mesas ou o cardápio */
  for (const c of api.CAMPOS_LOJA) assert.ok(!/taxa|tempo|mesas|aberta|produtos/.test(c), c);
  /* Configurações não usa mais o PUT /cardapio */
  assert.doesNotMatch(ler('public/painel/painel.js').slice(ler('public/painel/painel.js').indexOf('8. CONFIGURAÇÕES')), /salvarCardapio\(|"\/cardapio"/);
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
  const configBase = structuredClone(config);
  /* Só o sino mexeu no som.ativo (neste computador): a configuração não conta como mudada */
  assert.deepEqual(api.planoSalvarConfig({ config: { ...config, som: { ...config.som, ativo: true } }, configBase }, { somAtivo: true, config: configBase }).passos, []);
  config.impressao = { largura: '58mm' };
  const { passos } = api.planoSalvarConfig({ servico, taxa, config, configBase }, { somAtivo: true, config: configBase });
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
  assert.match(painel, /function esquecerRascunhosDoServidor\(\) \{\s*rascunhoEntrega = null;/);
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

/* ---------- Correções da revisão independente (07/12) ---------- */
test('revisão: falha no meio do Salvar (cada passo): as partes de antes ficam salvas, as de depois não vão, a mensagem diz o quê', async () => {
  const api = carregar({ admin: true });
  const r = rascunhos(api);
  r.entrega.taxaEntrega = '7,50';
  r.loja.abre = '17:00';
  r.servico = api.novoRascunhoServico({ ativo: false, bp: 1000, modo: 'incluso' });
  r.servico.pct = '12';
  r.taxa = api.novoRascunhoTaxa('lancar');
  r.taxa.modo = 'relatorio';
  r.configBase = { marca: { nome: 'Loja' }, som: { ativo: true, volume: 0.6 } };
  r.config = { marca: { nome: 'Loja Nova' }, som: { ativo: true, volume: 0.6 } };
  const { passos } = api.planoSalvarConfig(r, { lanchonete: LANCHONETE, config: r.configBase, somAtivo: true });
  const ordem = passos.map((p) => p.qual);
  assert.deepEqual(ordem, ['entrega', 'servico', 'taxa', 'config', 'loja']);
  const NOMES = { entrega: 'Entrega', servico: 'serviço da mesa', taxa: 'modo da taxa', config: 'configurações', loja: 'contato, endereço e horário' };
  for (let k = 0; k < ordem.length; k++) {
    const enviados = [], gravados = [];
    const res = await api.executarPlano(passos, async (p) => { enviados.push(p.qual); if (p.qual === ordem[k]) throw new Error('Sem permissão.'); return {}; }, (p) => gravados.push(p.qual));
    assert.deepEqual(enviados, ordem.slice(0, k + 1), `falha em ${ordem[k]}: os seguintes não vão`);
    assert.deepEqual(gravados, ordem.slice(0, k), 'só as partes que deram certo saem do rascunho');
    assert.deepEqual(res, { salvos: ordem.slice(0, k), falhou: ordem[k], naoForam: ordem.slice(k + 1), erro: 'Sem permissão.' });
    const msg = api.mensagemDoSalvar(res);
    assert.ok(msg.includes(`Não salvo: ${NOMES[ordem[k]]}`), msg);
    assert.ok(msg.endsWith('(Sem permissão).'), msg);
    assert.equal(msg.startsWith('Salvo: Entrega'), k > 0, msg);
  }
  assert.equal(api.mensagemDoSalvar({ salvos: ['entrega'], falhou: 'loja', naoForam: [], erro: 'Sem permissão.' }), 'Salvo: Entrega. Não salvo: contato, endereço e horário (Sem permissão).');
  assert.equal(api.mensagemDoSalvar(await api.executarPlano(passos, async () => ({}))), 'Configurações salvas e aplicadas em todo o sistema');
  /* Antes de enviar: com uma parte que a pessoa não pode gravar, nada vai */
  assert.deepEqual(api.passosSemPermissao(passos, { admin: false, podeConfig: true }).map((p) => p.qual), ['taxa']);
  assert.deepEqual(api.passosSemPermissao(passos, { admin: true, podeConfig: true }), []);
  const painel = ler('public/painel/painel.js');
  assert.match(painel, /const semPermissao = passosSemPermissao\(plano\.passos,/);
  assert.match(painel, /if \(semPermissao\.length\) return toast\(/);
  /* Depois de uma falha a tela é refeita (os rascunhos esquecidos voltam) e digitar não quebra */
  assert.match(painel, /garantirRascunho\(\);\s*if \(!resultado\.falhou\) acompanharConfig\(\);/);
  assert.match(painel, /if \(secaoAtual === "configuracoes"\) renderConfiguracoes\(\);\s*toast\(mensagemDoSalvar\(resultado\)/);
  assert.match(painel, /if \(\(t\.dataset\.entrega && !rascunhoEntrega\) \|\| \(t\.dataset\.loja && !rascunhoLoja\) \|\| \(t\.dataset\.servico && !rascunhoServico\)\) return renderConfiguracoes\(\);/);
  /* Sair de Configurações esquece também a loja; a configuração, só sem mudança */
  assert.match(painel, /rascunhoEntrega = null; rascunhoServico = null; rascunhoTaxa = null; rascunhoLoja = null;\s*if \(!configMudou\(rascunho, rascunhoBase\)\) \{ rascunho = null; rascunhoBase = null; \}/);
});

test('revisão: o PUT /config leva só o que a pessoa mudou, sobre a configuração de agora (outro computador não é desfeito)', () => {
  const api = carregar({ admin: true });
  const base = { marca: { nome: 'Loja', corPrincipal: '#4B2B8F' }, whatsapp: { modelos: { recebido: { ativo: true, texto: 'A' }, saiu: { ativo: true, texto: 'B' } } }, som: { ativo: true, volume: 0.6 } };
  const rascunho = structuredClone(base);
  rascunho.som.volume = 0.9; // esta tela muda só o volume
  const agora = structuredClone(base);
  agora.whatsapp.modelos.recebido.texto = 'Texto do outro computador';
  agora.marca.nome = 'Nome novo do outro';
  const { passos } = api.planoSalvarConfig({ config: rascunho, configBase: base }, { config: agora, somAtivo: false });
  assert.equal(passos.length, 1);
  assert.equal(passos[0].corpo.whatsapp.modelos.recebido.texto, 'Texto do outro computador', 'o texto do outro fica');
  assert.equal(passos[0].corpo.marca.nome, 'Nome novo do outro');
  assert.equal(passos[0].corpo.som.volume, 0.9);
  assert.equal(passos[0].corpo.som.ativo, false, 'som.ativo do servidor');
  /* As duas mudaram coisas diferentes na mesma mensagem: desta tela, só o que ela mexeu */
  rascunho.whatsapp.modelos.saiu.ativo = false;
  const c = api.configComMudancas(rascunho, base, agora);
  assert.deepEqual(c.whatsapp.modelos, { recebido: { ativo: true, texto: 'Texto do outro computador' }, saiu: { ativo: false, texto: 'B' } });
  /* Sem mudança não há PUT; a cor do seletor (minúsculas) é guardada em maiúsculas */
  assert.equal(api.configMudou(base, structuredClone(base)), false);
  const painel = ler('public/painel/painel.js');
  assert.equal((painel.match(/rascunho\.marca\[t\.dataset\.marca\] = t\.type === "color" \? t\.value\.toUpperCase\(\) : t\.value;/g) || []).length, 2);
  /* Ao abrir a página ou trocar de aba, a cópia acompanha o servidor */
  assert.match(painel, /function abrirConfiguracoes\(\) \{\s*acompanharConfig\(\);/);
});

test('revisão: variável sem o cursor vai para o fim; contador das ligadas; Pagamentos com "Tentar de novo"', () => {
  const painel = ler('public/painel/painel.js');
  assert.match(painel, /const usouCursor = ta\.dataset\.cursor === "1";\s*const ini = usouCursor \? ta\.selectionStart : ta\.value\.length/);
  assert.match(painel, /if \(e\.target\.matches\?\.\("\.cfg-msg__texto"\)\) e\.target\.dataset\.cursor = "1";/);
  assert.match(painel, /const conta = \$\("#contaLigadas"\); if \(conta\) conta\.textContent = textoLigadas\(rascunho\.whatsapp\.modelos\);/);
  assert.match(painel, /if \(e\.target\.closest\("\[data-recarregar-cfg\]"\)\) \{ fin\.erro = ""; fin\.erroFormas = ""; return abrirConfiguracoes\(\); \}/);
  const fin = ler('public/painel/financeiro.js');
  assert.match(fin, /\(err\) => \{ fin\.erroFormas = err\.message; return fin\.formasCfg \|\| null; \}/);
  assert.match(fin, /data-recarregar-cfg>.*Tentar de novo/);
  assert.match(ler('public/painel/formas.js'), /if \(!cfg \|\| !fin\.contas\) return cadastroSemDados\(fin\.erro \|\| \(!cfg && fin\.erroFormas\) \|\| ""\);/);
  assert.match(ler('src/caixa/ponte.js'), /marque em Configurações › Pagamentos qual caixa recebe \$\{nome\} \(peça ao administrador\)\./);
});

test('decisão do dono: perfil só com "Configurações" muda horário e endereço (PUT /loja/funcionamento); o cardápio fica intacto', { skip: pular }, async (t) => {
  const db = await zerar();
  const jwt = require('jsonwebtoken');
  const catalogo = require('../public/compartilhado/js/permissoes.js');
  const loja = require('../src/loja');
  await loja.carregar();
  const { rows: [antes] } = await db.query('SELECT cardapio FROM loja WHERE id = 1');
  const SUF = String(Date.now()).slice(-6);
  const criados = [];
  t.after(async () => {
    if (criados.length) await db.query('DELETE FROM usuarios WHERE id = ANY($1)', [criados]);
    await db.query('DELETE FROM perfis WHERE nome LIKE $1', [`%${SUF}`]);
    await db.query('UPDATE loja SET cardapio = $1 WHERE id = 1', [antes.cardapio]);
    await loja.carregar();
  });
  const express = require('express');
  const app = express();
  app.use(express.json());
  app.use(require('cookie-parser')());
  app.use('/api', require('../src/auth').lerSessao(db), require('../src/rotas'));
  app.use((err, req, res, _n) => res.status(err.status || 500).json({ error: err.message }));
  const sv = await new Promise((ok) => { const s = app.listen(0, () => ok(s)); });
  sv.keepAliveTimeout = 1;
  t.after(() => new Promise((ok) => sv.close(ok)));
  const base = `http://127.0.0.1:${sv.address().port}/api`;
  const pessoa = async (lista) => {
    const { rows: [p] } = await db.query('INSERT INTO perfis (nome, permissoes) VALUES ($1, $2) RETURNING id', [`Perfil ${criados.length} ${SUF}`, catalogo.limpar(lista)]);
    const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil, perfil_id) VALUES ($1, $2, 'x', 'atendente', $3) RETURNING id",
      [`Teste cfg ${criados.length}`, `cfg_${SUF}_${criados.length}`, p.id]);
    criados.push(u.id);
    return `fomito_sessao=${jwt.sign({ id: u.id }, process.env.JWT_SECRET)}`;
  };
  const chamar = async (metodo, url, cookie, corpo) => {
    const r = await fetch(base + url, { method: metodo, headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    return { status: r.status, corpo: await r.json().catch(() => ({})) };
  };
  const config = await pessoa(['tela.configuracoes']);
  const sem = await pessoa(['tela.pedidos']);
  const cardapioAntes = structuredClone(loja.obter().cardapio);
  const l0 = cardapioAntes.lanchonete;

  /* Sem "Configurações": 403, nada muda */
  assert.equal((await chamar('PUT', '/loja/funcionamento', sem, { abre: '09:00' })).status, 403);
  /* Só com "Configurações": o PUT /cardapio continua recusado (produtos e preços), o funcionamento vai */
  assert.equal((await chamar('PUT', '/cardapio', config, { ...cardapioAntes })).status, 403);
  const r = await chamar('PUT', '/loja/funcionamento', config, {
    abre: '09:30', fecha: '22:00', dias: [1, 2, 3, 3, 9], rua: 'Rua Nova', numero: '77', bairro: 'Centro', cidade: 'Jaborandi/SP', horario: 'Seg a Qua · 9h30 às 22h',
    /* Campos que não são da aba: ignorados */
    taxaEntrega: 99, tempoEntrega: 'x', mesas: 99, aberta: false, produtos: [], formasPagamento: [],
  });
  assert.equal(r.status, 200, JSON.stringify(r.corpo));
  const depois = loja.obter().cardapio;
  const l = depois.lanchonete;
  assert.deepEqual([l.abre, l.fecha, l.dias, l.rua, l.numero, l.endereco, l.horario], ['09:30', '22:00', [1, 2, 3], 'Rua Nova', '77', 'Rua Nova, 77, Centro, Jaborandi/SP', 'Seg a Qua · 9h30 às 22h']);
  assert.deepEqual([l.taxaEntrega, l.tempoEntrega, l.mesas, l.aberta, l.telefone, l.mapa], [l0.taxaEntrega, l0.tempoEntrega, l0.mesas, l0.aberta, l0.telefone, l0.mapa], 'o resto da loja fica');
  assert.deepEqual(depois.produtos, cardapioAntes.produtos, 'produtos e preços intactos');
  assert.deepEqual(depois.categorias, cardapioAntes.categorias);
  assert.deepEqual(depois.formasPagamento, cardapioAntes.formasPagamento);
  /* Gravado no banco, não só na memória */
  const { rows: [gravado] } = await db.query('SELECT cardapio FROM loja WHERE id = 1');
  assert.equal(gravado.cardapio.lanchonete.abre, '09:30');
  /* Horário fora do formato e dias que não são lista: 400 */
  assert.equal((await chamar('PUT', '/loja/funcionamento', config, { abre: '25:00' })).status, 400);
  assert.equal((await chamar('PUT', '/loja/funcionamento', config, { dias: 'seg' })).status, 400);
});
