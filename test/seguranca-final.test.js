// Segurança final (07/12): os achados da revisão final de segurança viraram testes.
//   A1 · XSS gravado por quem tem "Cardápio" ou "Configurações": o servidor aceita, campo a campo, só o que está na lista
//        (fotos, vitrine, categorias, adicionais, chaves do produto, marca, fontes, cores, impressão, mensagens) e as telas
//        escapam ao desenhar (imagemFoto, símbolo da marca, categorias do cliente)
//   S2 · PUT /config sem "Estoque: modo" ou sem "Mensagem a clientes sumidos" mantém o que está gravado
//   S3 · "Ver a equipe" sem ser administrador: nome e tipo, sem os logins
//   S5 · Fomito.toast: a mensagem é texto
//   S6 · senha do cliente trocada ("Esqueci a senha"): as sessões antigas dele deixam de valer na hora
// (S1, o reenvio do recebimento conjunto, fica em test/frente-receber-juntas.test.js, com as contas de verdade)
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { zerar, pular } = require('./ajuda-banco');
const { subir, cookieDe } = require('./ajuda-servidor');

test.after(() => { if (!pular) return require('../src/db').pool.end(); });

const ler = (arq) => fs.readFileSync(path.join(__dirname, '..', 'public', arq), 'utf8');
/* Os cenários da prova (revisão final): atributo quebrado com aspas e tag com onerror */
const PAY_ATTR = 'x" onerror="window.__xss=1';
const PAY_TAG = '<img src=x onerror=window.__xss=2>';
const semTag = (t) => !/[<>]/.test(JSON.stringify(t));

/** Diferenças entre dois objetos (caminho com pontos) */
function diferencas(a, b, cam = [], out = []) {
  const obj = (x) => x && typeof x === 'object';
  if (obj(a) && obj(b) && Array.isArray(a) === Array.isArray(b)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diferencas(a[k], b[k], [...cam, k], out);
  } else if (JSON.stringify(a) !== JSON.stringify(b)) out.push(cam.join('.'));
  return out;
}

/* ---------- A1 · as telas escapam (sem banco) ---------- */
function janela() {
  const filhos = [];
  const elemento = () => ({ style: { setProperty() {} }, className: '', innerHTML: '', textos: [], append(t) { this.textos.push(t); }, remove() {}, set id(v) { this._id = v; } });
  const document = {
    readyState: 'complete', title: 'Fomito · Cardápio', documentElement: { style: { setProperty() {} } },
    head: { appendChild() {} }, body: { appendChild(el) { filhos.push(el); } },
    getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], createElement: elemento, addEventListener() {},
  };
  const ctx = { document, addEventListener() {}, requestAnimationFrame: () => 0, MutationObserver: class { observe() {} }, matchMedia: () => ({ matches: false, addEventListener() {} }), setTimeout: () => 0, localStorage: { getItem: () => null, setItem() {} }, structuredClone };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const arq of ['compartilhado/js/icones.js', 'compartilhado/js/utils.js', 'compartilhado/js/config.js']) vm.runInContext(ler(arq), ctx, { filename: arq });
  return { Fomito: ctx.Fomito, filhos };
}

test('A1 · telas: foto, símbolo da marca e fonte escapados; categorias do cliente com Fomito.esc', () => {
  const { Fomito } = janela();
  const img = Fomito.imagemFoto({ src: PAY_ATTR, legenda: PAY_ATTR });
  assert.doesNotMatch(img, /" onerror="/, 'src e alt não fecham o atributo');
  assert.match(img, /src="x&quot; onerror=&quot;window.__xss=1" alt="x&quot; onerror=&quot;window.__xss=1"/);
  assert.match(Fomito.imagemFoto({ src: 'https://images.exemplo.com/a.jpg?w=900&h=675', legenda: 'Lata 350 ml' }),
    /src="https:\/\/images\.exemplo\.com\/a\.jpg\?w=900&amp;h=675" alt="Lata 350 ml"/, 'a foto de verdade continua igual');

  const logo = Fomito.config.simbolo({ logo: PAY_ATTR, nome: 'Loja' });
  assert.doesNotMatch(logo, /" onerror="/);
  const svg = Fomito.config.simbolo({ logo: '', nome: '<b>X', corDestaque: '#FF8A00', fonteTitulo: "Inter'><img src=x onerror=window.__xss=4>" });
  assert.doesNotMatch(svg, /<img|<b>/, 'fonte fora da lista e inicial escapada');
  assert.match(svg, /font-family="'Nunito', sans-serif"/, 'fonte fora da lista volta à padrão');
  assert.match(svg, />&lt;<\/text>/);
  assert.match(Fomito.config.simbolo({ logo: '', nome: 'Grupo 3 Irmãos', corDestaque: '#FF8A00', fonteTitulo: 'Poppins' }), /font-family="'Poppins', sans-serif"[^>]*>G<\/text>/);

  const cliente = ler('cliente/cliente.js');
  assert.match(cliente, /data-cat="\$\{Fomito\.esc\(c\.id\)\}">\$\{icone\(c\.icone \|\| "cardapio", "ic--sm"\)\}<span>\$\{Fomito\.esc\(c\.nome\)\}<\/span>/, 'botões das categorias');
  assert.match(cliente, /<h3 class="secao__titulo">\$\{Fomito\.esc\(c\.nome\)\}<\/h3>/, 'título da categoria');
  assert.match(cliente, /aria-label="Ver \$\{Fomito\.esc\(v\.titulo\)\}"/, 'vitrine');
  assert.match(cliente, /\$\{Fomito\.esc\(f\.legenda\)\}<\/span>/, 'legenda da galeria');
  assert.match(ler('garcom/garcom.js'), /data-cat="\$\{Fomito\.esc\(c\.id\)\}">\$\{Fomito\.esc\(c\.nome\)\}<\/button>/);
  assert.match(ler('painel/cardapio.js'), /value="\$\{Fomito\.esc\(f\.legenda \|\| ""\)\}"/, 'legenda no editor de fotos');
});

test('S5 · Fomito.toast: a mensagem é texto, o ícone continua', () => {
  const { Fomito, filhos } = janela();
  Fomito.toast(`${PAY_TAG} adicionado`, 'check');
  const el = filhos.at(-1);
  assert.match(el.innerHTML, /^<svg class="ic ic--sm"/, 'o ícone é o único HTML');
  assert.doesNotMatch(el.innerHTML, /onerror/);
  assert.deepEqual(el.textos, [`${PAY_TAG} adicionado.`], 'a mensagem entra como texto (com o ponto final do lote 1 de design)');
  const painel = ['equipe.js', 'cardapio.js', 'financeiro.js', 'caixa.js'].map((a) => ler(`painel/${a}`)).join('\n');
  assert.doesNotMatch(painel, /toast\([^\n]*(eqEsc|escTexto|finEsc|escDia)\(/, 'sem escapar duas vezes (o aviso mostraria &amp;)');
});

test('A1 · fontes: a lista do servidor é a mesma do painel', () => {
  const loja = require('../src/loja');
  const cfg = ler('compartilhado/js/config.js');
  const lista = (nome) => JSON.parse(cfg.match(new RegExp(`const ${nome} = (\\[[^\\]]*\\]);`))[1]);
  assert.deepEqual(loja.FONTES_TITULO, lista('FONTES_TITULO'));
  assert.deepEqual(loja.FONTES_TEXTO, lista('FONTES_TEXTO'));
});

/* ---------- Com o banco ---------- */
test('segurança final · servidor', { skip: pular }, async (t) => {
  const db = await zerar();
  const jwt = require('jsonwebtoken');
  const catalogo = require('../public/compartilhado/js/permissoes.js');
  const loja = require('../src/loja');
  await loja.carregar();
  const { rows: [antes] } = await db.query('SELECT config, cardapio FROM loja WHERE id = 1');
  const sv = await subir(db);
  t.after(async () => {
    await sv.fechar();
    await db.query('UPDATE loja SET config = $1, cardapio = $2 WHERE id = 1', [antes.config, antes.cardapio]);
    await loja.carregar();
  });
  /** Pessoa da equipe com um perfil só destas permissões; devolve o cookie */
  const pessoa = async (nome, permissoes) => {
    const { rows: [p] } = await db.query('INSERT INTO perfis (nome, permissoes) VALUES ($1, $2) RETURNING id', [`${nome} ${Date.now()}`, catalogo.limpar(permissoes)]);
    const { rows: [u] } = await db.query("INSERT INTO usuarios (nome, usuario, senha_hash, perfil, perfil_id) VALUES ($1, $2, 'x', 'atendente', $3) RETURNING id, senha_hash, sessao_versao",
      [nome, `${nome.toLowerCase()}${Date.now()}`, p.id]);
    /* Sai no fim: os outros arquivos de teste contam as pessoas de cada perfil */
    t.after(async () => { await db.query('DELETE FROM usuarios WHERE id = $1', [u.id]); await db.query('DELETE FROM perfis WHERE id = $1', [p.id]); });
    return `fomito_sessao=${jwt.sign({ id: u.id, v: require('../src/auth').marcaDaSessao(u) }, process.env.JWT_SECRET)}`;
  };
  const doCliente = async () => (await sv.chamar('GET', '/api/estado?tela=cliente')).json;
  const restaurar = async () => { await db.query('UPDATE loja SET config = $1, cardapio = $2 WHERE id = 1', [antes.config, antes.cardapio]); await loja.carregar(); };

  await t.test('A1 · PUT /cardapio com só "Cardápio": a prova é limpa ou recusada', async () => {
    const gerente = await pessoa('Gerente', ['tela.cardapio']);
    const c0 = structuredClone(loja.obter().cardapio);
    const { taxaEntrega: _t, ...lanchonete } = c0.lanchonete;
    c0.lanchonete = lanchonete;
    c0.produtos[0].fotos = [{ src: PAY_ATTR, legenda: PAY_ATTR }, { src: '/img/12', legenda: `Foto ${PAY_TAG}` }];
    c0.produtos[0].extraCampo = PAY_TAG;
    c0.produtos[0].desenho = PAY_ATTR;
    c0.categorias[0] = { ...c0.categorias[0], nome: PAY_TAG, icone: PAY_ATTR, extra: PAY_TAG };
    c0.lanchonete.vitrine = [
      { titulo: PAY_TAG, imagem: PAY_ATTR },
      { src: 'javascript:alert(1)', titulo: 'Sem imagem válida' },
      { src: 'https://images.exemplo.com/a.jpg?w=900&h=675', titulo: PAY_TAG, texto: PAY_TAG, selo: PAY_TAG, produto: c0.produtos[0].id, oculto: false, extra: PAY_TAG },
    ];
    c0.extraTopo = PAY_TAG;
    c0.cargas = ['falsa'];
    const r = await sv.chamar('PUT', '/api/cardapio', { cookie: gerente, corpo: c0 });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const e = (await doCliente()).cardapio;
    const p = e.produtos.find((x) => x.id === c0.produtos[0].id);
    assert.deepEqual(p.fotos, [{ src: '/img/12', legenda: 'Foto img src=x onerror=window.__xss=2' }], 'a foto com src fora da lista sai; a legenda perde "<" e ">"');
    assert.ok(!('extraCampo' in p) && !('desenho' in p), 'chave desconhecida e desenho fora do padrão não são gravados');
    const cat = e.categorias.find((x) => x.id === c0.categorias[0].id);
    assert.deepEqual(cat, { id: c0.categorias[0].id, nome: 'img src=x onerror=window.__xss=2', icone: 'cardapio' });
    assert.deepEqual(e.lanchonete.vitrine, [
      { titulo: 'img src=x onerror=window.__xss=2', texto: '' }, // a chave "imagem" não existe: sai; o banner fica sem imagem
      { titulo: 'Sem imagem válida', texto: '' }, // javascript: não é imagem aceita
      { src: 'https://images.exemplo.com/a.jpg?w=900&h=675', titulo: 'img src=x onerror=window.__xss=2',
        texto: 'img src=x onerror=window.__xss=2', selo: 'img src=x onerror=window.__xss=2', produto: c0.produtos[0].id, oculto: false },
    ]);
    const gravado = loja.obter().cardapio;
    assert.ok(!('extraTopo' in gravado), 'chave desconhecida do cardápio não é gravada');
    assert.deepEqual(gravado.cargas, antes.cardapio.cargas, 'as marcas das cargas são do servidor');
    assert.ok(semTag(gravado.produtos) && semTag(gravado.categorias) && semTag(gravado.lanchonete.vitrine));
    await restaurar();
  });

  await t.test('A1 · PUT /cardapio: códigos fora do padrão são recusados (400); imagens aceitas e recusadas', async () => {
    const gerente = await pessoa('Gerente2', ['tela.cardapio']);
    const base = () => { const c = structuredClone(loja.obter().cardapio); delete c.lanchonete.taxaEntrega; return c; };
    const CODIGO = /código de categoria ou de adicional fora do padrão/;
    const c1 = base(); c1.categorias[0].id = `x" onclick="1`;
    const r1 = await sv.chamar('PUT', '/api/cardapio', { cookie: gerente, corpo: c1 });
    assert.equal(r1.status, 400); assert.match(r1.json.error, CODIGO);
    const c2 = base(); c2.produtos[0].cat = '<b>';
    assert.equal((await sv.chamar('PUT', '/api/cardapio', { cookie: gerente, corpo: c2 })).status, 400);
    const c3 = base(); c3.adicionais = { [c3.categorias[0].id]: [{ id: 'a" b', nome: 'Bacon', preco: 5 }] };
    assert.equal((await sv.chamar('PUT', '/api/cardapio', { cookie: gerente, corpo: c3 })).status, 400);
    assert.deepEqual(loja.obter().cardapio.categorias, antes.cardapio.categorias, 'nada foi gravado');

    const c4 = base();
    const fotos = ['/img/7', '/compartilhado/img/3irmaos/fotos/x-toscana.jpg', 'https://images.unsplash.com/photo-1?auto=format&fit=crop&w=900',
      'javascript:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=', '/compartilhado/img/../../src/db.js', 'http://inseguro.com/a.jpg', '//outro.com/a.jpg', 'https://x.com/a.jpg" onerror="1'];
    c4.produtos[0].fotos = fotos.map((src) => ({ src, legenda: '' }));
    c4.adicionais = { ...c4.adicionais, [c4.categorias[0].id]: [{ id: 'bacon_extra-2', nome: 'Bacon <extra>', preco: 5, item: 3, qtd: 30, extra: PAY_TAG }] };
    c4.produtos[0].adicionaisFora = ['bacon_extra-2', 'x" y'];
    c4.produtos[0].escolha = { titulo: 'Escolha', cat: 'a"b', fora: [] };
    assert.equal((await sv.chamar('PUT', '/api/cardapio', { cookie: gerente, corpo: c4 })).status, 200);
    const g = loja.obter().cardapio;
    assert.deepEqual(g.produtos[0].fotos.map((f) => f.src), fotos.slice(0, 3), 'só /img, /compartilhado/img e https');
    assert.deepEqual(g.adicionais[c4.categorias[0].id], [{ id: 'bacon_extra-2', nome: 'Bacon extra', preco: 5, item: 3, qtd: 30 }]);
    assert.deepEqual(g.produtos[0].adicionaisFora, ['bacon_extra-2']);
    assert.equal(g.produtos[0].escolha, null, 'escolha com categoria fora do padrão sai');
    await restaurar();
  });

  await t.test('A1 · PUT /config com só "Configurações": logo, fontes, cores e o resto passam pela lista', async () => {
    const cfgCookie = await pessoa('Config', ['tela.configuracoes']);
    const cfg = structuredClone(loja.obter().config);
    cfg.marca = { ...cfg.marca, logo: PAY_ATTR, fonteTitulo: "Inter'><img src=x onerror=window.__xss=4>", fonteTexto: 'Comic Sans', corPrincipal: 'red;background:url(x)', extra: PAY_TAG };
    cfg.impressao = { ...cfg.impressao, largura: PAY_ATTR, vias: '9', rodape: PAY_TAG, extra: PAY_TAG,
      modelo: { topo: [PAY_TAG, 'CNPJ 00.000.000/0001-00'], fim: null, mostrar: { observacoes: false, extra: PAY_TAG }, rotulos: { total: `TOTAL ${PAY_TAG}`, inventado: 'x' } } };
    cfg.whatsapp = { ...cfg.whatsapp, modelos: { ...cfg.whatsapp.modelos, inventado: { ativo: true, titulo: PAY_TAG, texto: 'x' }, recebido: { ...cfg.whatsapp.modelos.recebido, titulo: PAY_TAG, texto: `Olá ${PAY_TAG}` } } };
    cfg.som = { ativo: 'sim', volume: 9 };
    cfg.extraTopo = PAY_TAG;
    const r = await sv.chamar('PUT', '/api/config', { cookie: cfgCookie, corpo: cfg });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const pub = (await doCliente()).config;
    assert.deepEqual([pub.marca.logo, pub.marca.fonteTitulo, pub.marca.fonteTexto, pub.marca.corPrincipal], ['', 'Nunito', 'Inter', '#4B2B8F']);
    assert.ok(!('extra' in pub.marca));
    const g = loja.obter().config;
    assert.ok(!('extraTopo' in g) && !('extra' in g.impressao));
    assert.deepEqual([g.impressao.largura, g.impressao.vias, g.impressao.rodape], ['80mm', 3, 'img src=x onerror=window.__xss=2']);
    assert.deepEqual(g.impressao.modelo, { topo: ['img src=x onerror=window.__xss=2', 'CNPJ 00.000.000/0001-00'], fim: null, mostrar: { telefoneCliente: true, enderecoCliente: true, observacoes: false }, rotulos: { total: 'TOTAL img src=x onerror=window.__xss=2' } });
    assert.deepEqual(Object.keys(g.whatsapp.modelos), Object.keys(require('../src/padrao/config.json').whatsapp.modelos), 'só as mensagens que o sistema conhece');
    assert.deepEqual([g.whatsapp.modelos.recebido.titulo, g.whatsapp.modelos.recebido.texto], ['img src=x onerror=window.__xss=2', 'Olá img src=x onerror=window.__xss=2']);
    assert.deepEqual(g.som, { ativo: true, volume: 1 });
    assert.ok(semTag(g), 'nada com "<" ou ">" na configuração gravada');

    /* Logo enviada pelo painel (data:image → /img/123) e link https continuam valendo */
    const png = 'data:image/png;base64,' + Buffer.from('89504e470d0a1a0a', 'hex').toString('base64');
    assert.equal((await sv.chamar('PUT', '/api/config', { cookie: cfgCookie, corpo: { ...loja.obter().config, marca: { ...loja.obter().config.marca, logo: png, fonteTitulo: 'Bebas Neue', fonteTexto: 'DM Sans' } } })).status, 200);
    assert.match(loja.obter().config.marca.logo, /^\/img\/\d+$/);
    assert.deepEqual([loja.obter().config.marca.fonteTitulo, loja.obter().config.marca.fonteTexto], ['Bebas Neue', 'DM Sans']);
    await restaurar();
  });

  await t.test('A1 · o cardápio e a configuração padrão passam sem mudança', async () => {
    const CARDAPIO = require('../src/padrao/cardapio.json');
    const CONFIG = require('../src/padrao/config.json');
    const { taxaEntrega: _t, ...lanchonete } = structuredClone(CARDAPIO.lanchonete);
    await loja.salvarEntrega({ taxaEntrega: CARDAPIO.lanchonete.taxaEntrega, tempoEntrega: CARDAPIO.lanchonete.tempoEntrega });
    await loja.salvarCardapio({ ...structuredClone(CARDAPIO), lanchonete });
    const g = loja.obter().cardapio;
    assert.deepEqual(g.categorias, CARDAPIO.categorias);
    assert.deepEqual(g.adicionais, CARDAPIO.adicionais);
    assert.deepEqual(g.lanchonete.vitrine, CARDAPIO.lanchonete.vitrine, 'a vitrine de exemplo (desenho, cena, legenda, título e frase)');
    /* Todo campo do produto padrão fica igual; os que faltam ganham o valor padrão, como antes desta correção */
    const PADROES = { online: true, cozinha: true, destaque: false, adicionaisFora: [], escolha: null };
    assert.equal(g.produtos.length, CARDAPIO.produtos.length);
    g.produtos.forEach((p, i) => {
      const original = CARDAPIO.produtos[i];
      assert.deepEqual(Object.fromEntries(Object.keys(original).map((k) => [k, p[k]])), original, `produto ${original.nome}`);
      for (const k of Object.keys(p).filter((x) => !(x in original))) assert.deepEqual(p[k], PADROES[k], `${original.nome}: ${k} só com o valor padrão`);
    });

    await loja.salvarConfigCompleta(structuredClone(CONFIG));
    assert.deepEqual(diferencas(CONFIG, loja.obter().config), ['impressao.pedidoTeste'], 'igual ao padrão (o exemplo do cupom vazio vira null, como antes)');
    assert.equal(loja.obter().config.impressao.pedidoTeste, null);
    await restaurar();
  });

  await t.test('S2 · PUT /config sem a permissão própria mantém o modo do estoque e a mensagem a clientes sumidos', async () => {
    await loja.salvarConfigCompleta({ ...structuredClone(loja.obter().config), estoque: { automatico: false }, clientes: { reativacao: { ativo: false, dias: 30, intervalo: 30, texto: 'Texto gravado {nome}' } } });
    const so = await pessoa('SoConfig', ['tela.configuracoes']);
    const mudar = () => ({ ...structuredClone(loja.obter().config), estoque: { automatico: true }, clientes: { reativacao: { ativo: true, dias: 60, intervalo: 45, texto: 'Texto novo {nome}' } }, marca: { ...loja.obter().config.marca, slogan: 'Slogan novo' } });
    assert.equal((await sv.chamar('PUT', '/api/config', { cookie: so, corpo: mudar() })).status, 200);
    let g = loja.obter().config;
    assert.equal(g.marca.slogan, 'Slogan novo', 'o resto da configuração muda');
    assert.equal(g.estoque.automatico, false, 'sem "estoque.gerenciar": o modo gravado fica');
    assert.deepEqual(g.clientes.reativacao, { ativo: false, dias: 30, intervalo: 30, texto: 'Texto gravado {nome}' }, 'sem "clientes.reativacao": a mensagem gravada fica');

    const com = await pessoa('ComTudo', ['tela.configuracoes', 'estoque.gerenciar', 'clientes.reativacao']);
    assert.equal((await sv.chamar('PUT', '/api/config', { cookie: com, corpo: mudar() })).status, 200);
    g = loja.obter().config;
    assert.equal(g.estoque.automatico, true);
    assert.deepEqual(g.clientes.reativacao, { ativo: true, dias: 60, intervalo: 45, texto: 'Texto novo {nome}' });
    await restaurar();
  });

  await t.test('ajustes finais · whatsapp.apiKey: o PUT /config ignora o campo e o /estado não o traz para ninguém', async () => {
    const so = await pessoa('ConfigChave', ['tela.configuracoes']);
    const cfg = structuredClone(loja.obter().config);
    cfg.whatsapp = { ...cfg.whatsapp, apiKey: 'chave-que-nao-deve-ficar' };
    assert.equal((await sv.chamar('PUT', '/api/config', { cookie: so, corpo: cfg })).status, 200);
    assert.ok(!('apiKey' in loja.obter().config.whatsapp), 'não fica na memória');
    const { rows: [l] } = await db.query('SELECT config FROM loja WHERE id = 1');
    assert.ok(!('apiKey' in l.config.whatsapp), 'nem no banco');
    const estadoDe = async (cookie) => (await sv.chamar('GET', '/api/estado', { cookie })).json;
    const comConfig = await estadoDe(so);
    assert.ok(comConfig.config.whatsapp, 'quem tem "Configurações" recebe a configuração inteira');
    assert.ok(!('apiKey' in comConfig.config.whatsapp));
    assert.doesNotMatch(JSON.stringify(comConfig), /chave-que-nao-deve-ficar|apiKey/);
    assert.doesNotMatch(JSON.stringify(await doCliente()), /apiKey/);

    /* Chave gravada antes desta versão: sai da memória e do banco ao carregar a loja */
    await db.query("UPDATE loja SET config = jsonb_set(config, '{whatsapp,apiKey}', '\"chave-antiga\"') WHERE id = 1");
    await loja.carregar();
    assert.ok(!('apiKey' in loja.obter().config.whatsapp));
    assert.equal((await db.query("SELECT config->'whatsapp' ? 'apiKey' AS tem FROM loja WHERE id = 1")).rows[0].tem, false);
    assert.doesNotMatch(JSON.stringify(await estadoDe(so)), /chave-antiga|apiKey/);
    await restaurar();
  });

  await t.test('S3 · "Ver a equipe" sem ser administrador: nome e tipo, sem os logins; o administrador vê os logins', async () => {
    const { estado } = require('../src/estado');
    const pedir = async (usuario) => { let r; await estado({ query: { v: '' }, usuario, cliente: null, get: () => '', ip: '127.0.0.1' }, { json: (x) => { r = x; } }); return r; };
    const ve = await pedir({ id: 1, nome: 'Vê', usuario: 've', perfil: 'atendente', perfilId: 1, permissoes: ['tela.equipe'] });
    assert.ok(ve.usuarios.length > 0);
    assert.ok(ve.usuarios.every((x) => x.nome && x.perfil && !('usuario' in x)), 'sem o login de ninguém');
    const adm = await pedir({ id: 1, nome: 'Dono', usuario: 'dono', perfil: 'admin', perfilId: null, permissoes: [...catalogo.CHAVES] });
    assert.ok(adm.usuarios.every((x) => typeof x.usuario === 'string'));
  });

  await t.test('S6 · "Esqueci a senha": as sessões antigas do cliente deixam de valer na hora', async () => {
    const bcrypt = require('bcryptjs');
    const whatsapp = require('../src/whatsapp');
    const enviadas = [];
    const enviarDeVerdade = whatsapp.enviarTexto;
    whatsapp.enviarTexto = async (numero, texto) => { enviadas.push({ numero, texto }); };
    const TEL = '11966669901';
    await db.query('DELETE FROM clientes WHERE telefone = $1', [TEL]);
    await db.query('INSERT INTO clientes (telefone, nome, senha_hash) VALUES ($1, $2, $3)', [TEL, 'Cliente Sessão', await bcrypt.hash('senha-antiga-1', 10)]);
    t.after(async () => { whatsapp.enviarTexto = enviarDeVerdade; await db.query('DELETE FROM clientes WHERE telefone = $1', [TEL]); });
    const aparelho = (n) => ({ 'X-Forwarded-For': `198.51.100.${n}`, 'X-Dispositivo': `final-seg-aparelho-${n}` });
    const quem = async (cookie) => (await sv.chamar('GET', '/api/estado?tela=cliente', { cookie })).json.cliente?.telefone || null;

    const a = await sv.chamar('POST', '/api/cliente/entrar', { corpo: { telefone: TEL, senha: 'senha-antiga-1' }, headers: aparelho(71) });
    assert.equal(a.status, 200, JSON.stringify(a.json));
    const cookieA = cookieDe(a.setCookie);
    assert.equal(await quem(cookieA), TEL, 'o celular A está identificado');

    /* No celular B: "Esqueci a senha" com o código do WhatsApp */
    assert.equal((await sv.chamar('POST', '/api/cliente/senha/codigo', { corpo: { telefone: TEL }, headers: aparelho(72) })).status, 200);
    const codigo = enviadas.filter((e) => e.numero.endsWith(TEL)).at(-1).texto.match(/\*(\d{6})\*/)[1];
    const b = await sv.chamar('POST', '/api/cliente/senha', { corpo: { telefone: TEL, codigo, senha: 'senha-nova-22' }, headers: aparelho(72) });
    assert.equal(b.status, 200, JSON.stringify(b.json));
    const cookieB = cookieDe(b.setCookie);
    assert.equal(await quem(cookieB), TEL, 'o celular B entra com a senha nova');
    assert.equal(await quem(cookieA), null, 'a sessão antiga do celular A deixou de valer');

    /* Sessão sem a marca (de antes desta trava) também não vale */
    const semMarca = `fomito_cliente=${require('jsonwebtoken').sign({ tel: TEL, tipo: 'cliente' }, process.env.JWT_SECRET, { expiresIn: 600 })}`;
    assert.equal(await quem(semMarca), null);
  });
});
