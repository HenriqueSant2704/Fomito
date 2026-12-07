// Configurações (marca, WhatsApp, impressão, som) e cardápio da loja.
// Ficam numa linha da tabela "loja" e numa cópia em memória, atualizada a cada mudança.
const crypto = require('crypto');
const db = require('./db');
const { falhar, texto, numero, separarNumero } = require('./util');

const CONFIG_PADRAO = require('./padrao/config.json');
const CARDAPIO_PADRAO = require('./padrao/cardapio.json');
const TEXTOS_ANTIGOS = require('./padrao/whatsapp-textos-antigos.json');

let atual = null; // { config, cardapio, versao }

/** Junta o salvo com o padrão (campos novos sempre existem). */
function mesclar(base, extra) {
  const r = { ...base };
  for (const k in extra) {
    r[k] = extra[k] && typeof extra[k] === 'object' && !Array.isArray(extra[k]) && base[k] && typeof base[k] === 'object'
      ? mesclar(base[k], extra[k]) : extra[k];
  }
  return r;
}

/** Troca os textos padrão antigos das mensagens do WhatsApp pelos novos. Volta true se mudou algum. */
function atualizarTextosAntigos(config) {
  const modelos = config.whatsapp?.modelos || {};
  let mudou = false;
  for (const [id, antigos] of Object.entries(TEXTOS_ANTIGOS)) {
    const novo = CONFIG_PADRAO.whatsapp.modelos[id]?.texto;
    if (novo && modelos[id] && antigos.includes(modelos[id].texto)) {
      modelos[id] = { ...modelos[id], texto: novo };
      mudou = true;
    }
  }
  return mudou;
}

async function carregar() {
  await db.query(`INSERT INTO loja (id, config, cardapio) VALUES (1, $1, $2) ON CONFLICT (id) DO NOTHING`,
    [CONFIG_PADRAO, CARDAPIO_PADRAO]);
  const { rows } = await db.query('SELECT config, cardapio, versao FROM loja WHERE id = 1');
  atual = { config: mesclar(CONFIG_PADRAO, rows[0].config), cardapio: mesclar(CARDAPIO_PADRAO, rows[0].cardapio), versao: rows[0].versao };
  /* Adicionais avulsos (ajuste 34) foram desfeitos: some com o que tinha ficado salvo */
  if (atual.cardapio.avulsos || atual.cardapio.produtos.some((p) => p.avulsos)) {
    delete atual.cardapio.avulsos;
    atual.cardapio.produtos.forEach((p) => delete p.avulsos);
    await db.query("UPDATE loja SET cardapio = $1 WHERE id = 1", [atual.cardapio]);
  }
  /* "Balcão" virou "Retirada" (02/12): a mensagem de pronto para retirar que ainda está com o texto padrão antigo muda sozinha */
  const pronto = atual.config.whatsapp?.modelos?.pronto_balcao;
  if (pronto?.texto?.includes('Pode vir retirar no balcão da {loja} ({endereco}).')) {
    pronto.texto = pronto.texto.replace('Pode vir retirar no balcão da {loja} ({endereco}).', 'Pode vir retirar aqui na loja: {endereco}.');
    await db.query('UPDATE loja SET config = $1 WHERE id = 1', [atual.config]);
  }
  /* Tom profissional e cordial (02/12, ver docs/qualidade/GUIA-LINGUAGEM.md): mensagem do WhatsApp que ainda
     está com um texto padrão antigo (lista em padrao/whatsapp-textos-antigos.json) passa para o texto padrão novo.
     Só troca o texto que é IGUAL a um antigo; o que o dono escreveu do jeito dele fica como está. "ativo" não muda. */
  if (atualizarTextosAntigos(atual.config)) await db.query('UPDATE loja SET config = $1 WHERE id = 1', [atual.config]);
  /* Cardápio do primeiro restaurante cliente: entra uma vez só em cada banco (ver src/cargas/).
     Com MODO_DEMO=1 (ambiente para apresentar o sistema a outros restaurantes) não roda:
     fica o cardápio de exemplo do Fomito, com as ilustrações. */
  if (process.env.MODO_DEMO === '1') {
    console.log('✓ Modo demonstração: cardápio de exemplo do Fomito (sem carga de cliente)');
  } else {
    const carga = require('./cargas/grupo3irmaos').montar(atual.cardapio, atual.config);
    if (carga) {
      await gravar(carga);
      console.log('✓ Cardápio do Grupo 3 Irmãos cadastrado (os produtos antigos ficaram em cardapio.arquivados)');
    }
    const fotos = require('./cargas/grupo3irmaos').montarV2(atual.cardapio);
    if (fotos) {
      await gravar(fotos);
      console.log('✓ Grupo 3 Irmãos: fotos reais, promoção e vitrine ligada aos produtos');
    }
    const restantes = require('./cargas/grupo3irmaos').corrigirRecortes(atual.cardapio);
    if (restantes) await gravar(restantes);
    const novos = require('./cargas/grupo3irmaos').montarV4(atual.cardapio);
    if (novos) {
      await gravar(novos);
      console.log('✓ Grupo 3 Irmãos: bebidas, Jantinha (com 1 espeto incluso) e Espetos cadastrados');
    }
    const fotosNovos = require('./cargas/grupo3irmaos').fotosV5(atual.cardapio);
    if (fotosNovos) await gravar(fotosNovos);
    const fotosMelhores = require('./cargas/grupo3irmaos').fotosV6(atual.cardapio);
    if (fotosMelhores) await gravar(fotosMelhores);
    const queijoCoalho = require('./cargas/grupo3irmaos').fotosV7(atual.cardapio);
    if (queijoCoalho) await gravar(queijoCoalho);
    const porTamanho = require('./cargas/grupo3irmaos').bebidasV8(atual.cardapio);
    if (porTamanho) {
      await gravar(porTamanho);
      console.log('✓ Grupo 3 Irmãos: bebidas juntas por tamanho (6 categorias de bebida em vez de 11)');
    }
    const legendas = require('./cargas/grupo3irmaos').legendasV8b(atual.cardapio);
    if (legendas) await gravar(legendas);
  }
  /* Ícone próprio de espeto (02/12): categoria de espetos que ainda usa o ícone de carne passa a usar o do espeto.
     Só troca quem está com "carnes"; se o restaurante escolheu outro ícone na mão, fica como está. */
  const espetosComCarne = (atual.cardapio.categorias || []).filter((c) => c.icone === 'carnes' && /espet/i.test(`${c.id} ${c.nome}`));
  if (espetosComCarne.length) {
    const categorias = atual.cardapio.categorias.map((c) => (espetosComCarne.includes(c) ? { ...c, icone: 'espeto' } : c));
    await gravar({ cardapio: { ...atual.cardapio, categorias } });
  }
  /* Ajuste 83: estoque do 3 Irmãos montado pelo cardápio (uma vez; depois da migração da ficha abaixo) */
  const comEstoque = process.env.MODO_DEMO !== '1' && estoqueLigado();
  /* Estoque (ajuste 80): os ingredientes que eram só texto viram linhas da ficha técnica,
     com a mesma etiqueta para o cliente, esperando ser ligadas a um item do estoque */
  if (atual.cardapio.produtos.some((p) => !Array.isArray(p.ficha))) {
    const produtos = atual.cardapio.produtos.map((p) => (Array.isArray(p.ficha) ? p : { ...p, ficha: (p.ingredientes || []).map((rotulo) => ({ item: null, qtd: null, rotulo, mostra: true, tira: true })) }));
    await gravar({ cardapio: { ...atual.cardapio, produtos } });
  }
  if (comEstoque) {
    const estoque3 = await require('./cargas/grupo3irmaos').estoqueV3(atual.cardapio, db);
    if (estoque3) {
      await gravar(estoque3);
      console.log('✓ Grupo 3 Irmãos: itens do estoque cadastrados pelo cardápio e ligados aos produtos');
    }
  }
  await garantirMesas(atual.cardapio.lanchonete.mesas);
  return atual;
}

/* Módulo de estoque (ajuste 87): a Produção do cliente vai SEM estoque (decisão do Miguel, 30/11).
   Desde 06/12/2026 (decisão do Lucas): o estoque fica para a segunda versão e vem DESLIGADO em todo lugar,
   inclusive no Teste e no computador de desenvolvimento. Só liga com a variável ESTOQUE=1. */
const estoqueLigado = () => process.env.ESTOQUE === '1';
/* Baixa automática pela ficha: só com o módulo ligado e o modo Automático escolhido */
const baixaAutomatica = () => estoqueLigado() && atual?.config?.estoque?.automatico === true;

/* Ficha técnica de uma linha: item do estoque, quanto vai, a etiqueta que o cliente vê,
   se aparece no cardápio e se o cliente pode tirar */
function linhaFicha(l = {}) {
  const item = Number.isInteger(Number(l.item)) && Number(l.item) > 0 ? Number(l.item) : null;
  const qtd = Number(l.qtd) > 0 ? Math.round(Number(l.qtd) * 1000) / 1000 : null;
  return { item, qtd, rotulo: texto(l.rotulo, 60), mostra: l.mostra !== false, tira: l.tira !== false };
}

/* Etiquetas do cliente pela ficha: as linhas que aparecem; "fixos" = as que ele não pode tirar (ajuste 82) */
function etiquetasDaFicha(ficha) {
  const mostra = ficha.filter((l) => l.mostra && l.rotulo);
  return {
    ingredientes: [...new Set(mostra.map((l) => l.rotulo))].slice(0, 30),
    fixos: [...new Set(mostra.filter((l) => !l.tira).map((l) => l.rotulo))].slice(0, 30),
  };
}

/* Adicional: o item do estoque que ele gasta (opcional). Ligado sem a quantidade ainda = não baixa até completar. */
function adicionalLimpo(a = {}) {
  const r = { ...a, id: texto(a.id, 40), nome: texto(a.nome, 50), preco: Math.max(0, numero(a.preco) || 0) };
  const item = Number(a.item);
  if (Number.isInteger(item) && item > 0) Object.assign(r, { item, qtd: Number(a.qtd) > 0 ? Math.round(Number(a.qtd) * 1000) / 1000 : null });
  else { delete r.item; delete r.qtd; }
  return r;
}

/* O cardápio para quem não é administrador: sem a ficha técnica (receita e gramas são do restaurante) */
let publico = { versao: null, cardapio: null };
function cardapioPublico() {
  if (publico.versao === atual.versao) return publico.cardapio;
  const adicionais = Object.fromEntries(Object.entries(atual.cardapio.adicionais || {}).map(([cat, lista]) => [cat, (lista || []).map(({ item: _i, qtd: _q, ...a }) => a)]));
  publico = { versao: atual.versao, cardapio: { ...atual.cardapio, adicionais, produtos: atual.cardapio.produtos.map(({ ficha: _f, ...p }) => p) } };
  return publico.cardapio;
}

/* O cardápio do CLIENTE (cardápio online e QR da mesa, Etapa 3): o público sem os itens "Somente na loja" (online: false).
   Eles continuam para o garçom, a frente de caixa e o Lançar pedido (cardapioPublico). Cache próprio, pela versão.
   O banner da vitrine que levava a um item "Somente na loja" continua, mas sem o link para o produto. */
let doCliente = { versao: null, cardapio: null };
function cardapioDoCliente() {
  if (doCliente.versao === atual.versao) return doCliente.cardapio;
  const base = cardapioPublico();
  const fora = new Set(base.produtos.filter((p) => p.online === false).map((p) => p.id));
  const lanchonete = !fora.size ? base.lanchonete : {
    ...base.lanchonete,
    vitrine: (base.lanchonete?.vitrine || []).map((v) => (v && fora.has(Number(v.produto)) ? { ...v, produto: null } : v)),
  };
  /* B4 (segurança antes da publicação): sem os produtos arquivados e as marcas das cargas (cardapio.arquivados e cardapio.cargas):
     o cardápio do cliente (cliente.js) não usa nenhum dos dois, e os arquivados mostravam o cardápio antigo inteiro */
  const { arquivados: _arq, cargas: _cargas, ...semInternos } = base;
  doCliente = { versao: atual.versao, cardapio: !fora.size ? semInternos : { ...semInternos, lanchonete, produtos: base.produtos.filter((p) => !fora.has(p.id)) } };
  return doCliente.cardapio;
}

const obter = () => atual;

/** Etapa 5: src/formas.js regravou o espelho cardapio.formasPagamento no banco; a cópia em memória acompanha */
function trocarFormas(formasPagamento, versao) {
  if (atual) atual = { ...atual, cardapio: { ...atual.cardapio, formasPagamento }, versao };
}

/* ---------- Imagens: o painel manda "data:image/...", aqui viram /img/123 ---------- */
const TIPOS = { 'image/jpeg': 1, 'image/png': 1, 'image/webp': 1, 'image/gif': 1 };
async function extrairImagens(valor) {
  if (typeof valor === 'string') {
    const m = valor.match(/^data:(image\/[a-z+]+);base64,(.+)$/s);
    if (!m) return valor;
    if (!TIPOS[m[1]]) falhar(400, 'Envie a imagem em JPG, PNG ou WEBP.');
    const dados = Buffer.from(m[2], 'base64');
    if (dados.length > 3 * 1024 * 1024) falhar(413, 'Imagem muito grande (máximo 3 MB).');
    const { rows } = await db.query('INSERT INTO imagens (tipo, dados) VALUES ($1, $2) RETURNING id', [m[1], dados]);
    return `/img/${rows[0].id}`;
  }
  if (Array.isArray(valor)) return Promise.all(valor.map(extrairImagens));
  if (valor && typeof valor === 'object') {
    const r = {};
    for (const [k, v] of Object.entries(valor)) r[k] = await extrairImagens(v);
    return r;
  }
  return valor;
}

const CARDAPIO_ALTERADO = 'O cardápio foi alterado em outro aparelho. A tela foi atualizada; repita a mudança.';

/* versaoEsperada (opcional): só grava se a versão no banco ainda for essa (dois envios ao mesmo tempo: o segundo recebe 409).
   c (opcional): transação de quem chama (ex.: ajustes.definirQuem grava a config junto com o perfil "Atendente"). */
async function gravar(campos, versaoEsperada = null, c = db) {
  const novo = { ...atual, ...campos };
  const { rows } = await c.query(
    'UPDATE loja SET config = $1, cardapio = $2, versao = versao + 1, atualizado_em = now() WHERE id = 1 AND ($3::int IS NULL OR versao = $3::int) RETURNING versao',
    [novo.config, novo.cardapio, versaoEsperada]);
  if (!rows.length) falhar(409, CARDAPIO_ALTERADO);
  /* Dentro da transação de quem chama, a memória só muda depois do commit (quem chama recarrega: loja.carregar).
     Antes, um rollback deixava a memória com uma configuração que o banco não tinha (revisão de segurança do lote 2). */
  if (c !== db) return { ...novo, versao: rows[0].versao };
  atual = { ...novo, versao: rows[0].versao };
  return atual;
}

/* ---------- Configurações ----------
   opcoes.c: transação de quem chama (grava junto com o resto dela).
   opcoes.atendenteAjusta: só ajustes.definirQuem muda essa opção (junto com o perfil "Atendente", Etapa 4).
   Sem ela, fica a que já estava: a tela de Configurações (PUT /config) manda a config inteira, às vezes de antes
   de alguém mexer no interruptor, e não pode desfazer o interruptor nem deixar o perfil diferente dele.
   opcoes.servico e opcoes.taxaModo (lote 10b, revisão final): o mesmo tratamento para o serviço da mesa (só PUT
   /config/servico muda) e o modo da taxa (só taxas.definirModo muda). Sem elas, ficam os que já estavam: um rascunho
   velho de Configurações não desliga o serviço nem volta o modo da taxa. salvarConfigCompleta grava os dois também
   (restaurar uma configuração inteira). */
async function salvarConfig(recebida, { c = db, atendenteAjusta, servico, taxaModo } = {}) {
  if (!recebida || typeof recebida !== 'object') falhar(400, 'Configurações inválidas.');
  const config = mesclar(CONFIG_PADRAO, await extrairImagens(recebida));
  const m = config.marca;
  m.nome = texto(m.nome, 60) || 'Fomito';
  m.slogan = texto(m.slogan, 120);
  for (const c of ['corPrincipal', 'corDestaque']) if (!/^#[0-9a-f]{6}$/i.test(m[c])) m[c] = CONFIG_PADRAO.marca[c];
  // O navegador nunca decide se o WhatsApp está conectado: isso vem da conexão do servidor (src/whatsapp.js)
  config.whatsapp.conectado = atual.config.whatsapp.conectado;
  config.whatsapp.numero = atual.config.whatsapp.numero;
  config.whatsapp.apiUrl = texto(config.whatsapp.apiUrl, 300).replace(/\/+$/, '');
  config.whatsapp.instancia = texto(config.whatsapp.instancia, 60).replace(/[^\w.-]/g, '');
  /* Mensagem para clientes sumidos: dias entre 7 e 365; não repete para o mesmo cliente antes do intervalo */
  const rv = config.clientes.reativacao;
  rv.ativo = rv.ativo === true;
  rv.dias = Math.min(365, Math.max(7, parseInt(rv.dias, 10) || 30));
  rv.intervalo = Math.min(365, Math.max(7, parseInt(rv.intervalo, 10) || 30));
  rv.texto = texto(rv.texto, 600) || CONFIG_PADRAO.clientes.reativacao.texto;
  config.impressao.pedidoTeste = pedidoTesteLimpo(config.impressao.pedidoTeste);
  /* Estoque (ajuste 84): false = saída manual (retirada do dia); true = baixa automática pela ficha técnica */
  config.estoque = { automatico: config.estoque?.automatico === true };
  /* Ajuste da diferença no fechamento: o administrador sempre faz; o atendente só se a loja ligar */
  config.caixa = { ...(config.caixa || {}), atendenteAjusta: typeof atendenteAjusta === 'boolean' ? atendenteAjusta : atual.config.caixa?.atendenteAjusta === true,
    /* Etapa 5 · lote 3: a taxa da forma sai do caixa a cada venda ('lancar', padrão) ou só aparece no relatório */
    taxaModo: (taxaModo !== undefined ? taxaModo : atual.config.caixa?.taxaModo) === 'relatorio' ? 'relatorio' : 'lancar' };
  /* Etapa 5 · lote 6: serviço da mesa { ativo, bp, modo } (desligado por padrão) */
  /* ligadoEm (lote 9b): quando o serviço passa de desligado para ligado; comanda aberta antes disso não ganha serviço sozinha */
  const servicoNovo = require('./servico').limpar(servico !== undefined ? servico : atual.config.mesa?.servico);
  const servicoAntes = atual.config.mesa?.servico || {};
  if (servicoNovo.ativo) servicoNovo.ligadoEm = servicoAntes.ativo === true && Number(servicoAntes.ligadoEm) > 0 ? Number(servicoAntes.ligadoEm) : (servicoAntes.ativo === true ? servicoNovo.ligadoEm || Date.now() : Date.now());
  config.mesa = { ...(config.mesa || {}), servico: servicoNovo };
  /* Contato do suporte (menu do usuário → Ajuda e suporte). Em branco volta ao padrão de src/padrao/config.json */
  config.suporte = {
    nome: texto(config.suporte?.nome, 60) || CONFIG_PADRAO.suporte.nome,
    whatsapp: texto(config.suporte?.whatsapp, 30) || CONFIG_PADRAO.suporte.whatsapp,
  };
  const cardapio = { ...atual.cardapio, lanchonete: { ...atual.cardapio.lanchonete, nome: m.nome, slogan: m.slogan } };
  return gravar({ config, cardapio }, null, c);
}

/** Pedido de exemplo da prévia da notinha (Configurações > Impressora e som).
    Só texto curto: serve para a prévia e o cupom de teste, nunca para a notinha de um pedido real. */
function pedidoTesteLimpo(t) {
  if (!t || typeof t !== 'object' || !Array.isArray(t.itens) || !t.itens.length) return null;
  return {
    num: texto(t.num, 10), modo: t.modo === 'retirada' ? 'retirada' : 'entrega',
    cliente: texto(t.cliente, 60), telefone: texto(t.telefone, 30), endereco: texto(t.endereco, 200),
    pag: texto(t.pag, 30), troco: texto(t.troco, 15), taxa: texto(t.taxa, 15), total: texto(t.total, 15),
    itens: t.itens.slice(0, 30).map((i) => ({
      qtd: texto(i?.qtd, 5), nome: texto(i?.nome, 80), adicionais: texto(i?.adicionais, 300), obs: texto(i?.obs, 200), valor: texto(i?.valor, 15),
    })),
  };
}

/** Marca a conexão do WhatsApp (chamado pelo servidor, quando a conexão abre ou cai). */
/** Número de mesas do salão: cria o código do QR das mesas novas */
async function definirMesas(qtd) {
  const n = Math.min(200, Math.max(1, parseInt(qtd, 10) || 0));
  if (!n) falhar(400, 'Número de mesas inválido.');
  await garantirMesas(n);
  const cardapio = { ...atual.cardapio, lanchonete: { ...atual.cardapio.lanchonete, mesas: n } };
  return gravar({ cardapio });
}

/** Pausar ou voltar a receber pedidos (administrador ou atendente) */
async function definirAberta(aberta) {
  const cardapio = { ...atual.cardapio, lanchonete: { ...atual.cardapio.lanchonete, aberta: !!aberta } };
  return gravar({ cardapio });
}

async function marcarWhatsApp(conectado, numeroLoja = '') {
  const config = structuredClone(atual.config);
  config.whatsapp.conectado = conectado;
  config.whatsapp.numero = conectado ? numeroLoja : '';
  return gravar({ config });
}

/* Se o cliente vai mesmo receber as etapas no WhatsApp: só com o WhatsApp da loja conectado e
   pelo menos uma mensagem daquele tipo de pedido ligada. A tela de acompanhamento só promete o aviso quando é verdade. */
const MODELOS_DO_TIPO = { entrega: ['recebido', 'preparo', 'saiu', 'entregue'], retirada: ['recebido', 'preparo_balcao', 'pronto_balcao', 'retirado'] };
function avisosWhatsApp(config) {
  const w = config.whatsapp || {};
  const conectado = w.conectado === true || process.env.WHATSAPP_SIMULAR === '1';
  return Object.fromEntries(Object.entries(MODELOS_DO_TIPO).map(([tipo, ids]) => [tipo, conectado && ids.some((id) => w.modelos?.[id]?.ativo)]));
}

/** O que as telas sem login (e garçom/motoboy) podem ver: sem a chave do WhatsApp. */
/* B4: cliente (cardápio sem login) não recebe o modo da taxa da maquininha (config.caixa.taxaModo): é do caixa da loja.
   Garçom, motoboy e atendente sem Configurações continuam recebendo como antes. */
function configPublica(config, { cliente = false } = {}) {
  const { marca, impressao, som } = config;
  /* O exemplo da prévia da notinha pode ter dados de um cliente de verdade ("Usar o último pedido real"): fica só com o administrador */
  const { pedidoTeste: _exemplo, ...imp } = impressao || {};
  return { marca, impressao: imp, som, estoque: { automatico: config.estoque?.automatico === true, ligado: estoqueLigado() }, caixa: { atendenteAjusta: config.caixa?.atendenteAjusta === true, ...(cliente ? {} : { taxaModo: config.caixa?.taxaModo === 'relatorio' ? 'relatorio' : 'lancar' }) }, mesa: { servico: require('./servico').limpar(config.mesa?.servico) }, avisosWhatsApp: avisosWhatsApp(config) };
}

/* ---------- Cardápio ---------- */
async function salvarCardapio(recebido) {
  if (!recebido || !Array.isArray(recebido.produtos) || !Array.isArray(recebido.categorias)) falhar(400, 'Cardápio inválido.');
  /* Lote 5b (revisão): tela antiga que ainda edita a taxa aqui. Se mandar uma taxa diferente da gravada, avisa em vez de
     dizer "salvo" e ignorar. A mesma taxa (o painel atual manda o cardápio inteiro) ou sem o campo: segue normalmente. */
  const taxaRecebida = recebido.lanchonete?.taxaEntrega;
  if (taxaRecebida !== undefined && Math.round(numero(taxaRecebida) * 100) !== Math.round(Number(atual.cardapio.lanchonete.taxaEntrega || 0) * 100)) {
    falhar(409, 'A taxa de entrega agora fica em Configurações › Loja. Atualize a página.');
  }
  /* Ordem dos produtos (revisão independente, 06/12): o painel manda a "versao" que conhece e o servidor só grava se
     ninguém mudou a loja desde então (conferido de novo, no banco, ao gravar). Sem o campo (os outros salvamentos
     do cardápio), grava como sempre. A versão não fica guardada no cardápio. */
  const { versao: versaoRecebida, ...semVersao } = recebido;
  const versaoEsperada = versaoRecebida == null || versaoRecebida === '' ? null : Number(versaoRecebida);
  if (versaoEsperada !== null && !Number.isInteger(versaoEsperada)) falhar(400, 'Cardápio inválido.');
  if (versaoEsperada !== null && versaoEsperada !== Number(atual.versao)) falhar(409, CARDAPIO_ALTERADO);
  const c = await extrairImagens(semVersao);
  const l = c.lanchonete || {};
  const lanchonete = {
    ...atual.cardapio.lanchonete,
    /* Endereço da loja em partes (rua, número, bairro, cidade); o texto completo é montado aqui */
    rua: texto(l.rua, 120), numero: texto(l.numero, 12), bairro: texto(l.bairro, 60), cidade: texto(l.cidade, 60),
    endereco: l.rua ? [[texto(l.rua, 120), texto(l.numero, 12)].filter(Boolean).join(', '), texto(l.bairro, 60), texto(l.cidade, 60)].filter(Boolean).join(', ') : texto(l.endereco, 200),
    horario: texto(l.horario, 120),
    telefone: texto(l.telefone, 30),
    abre: texto(l.abre, 5),
    fecha: texto(l.fecha, 5),
    dias: Array.isArray(l.dias) ? [...new Set(l.dias.map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6) : (atual.cardapio.lanchonete.dias || []),
    mapa: /^https:\/\/[^\s"<>]+$/i.test(texto(l.mapa, 500)) ? texto(l.mapa, 500) : '', // link do Google Maps (opcional)
    /* Etapa 5 · lote 5: taxaEntrega e tempoEntrega não vêm mais daqui (aba Entrega, PUT /loja/entrega).
       Ficam os gravados ("...atual.cardapio.lanchonete" acima): uma tela antiga não desfaz a mudança */
    mesas: Math.min(200, Math.max(0, parseInt(l.mesas, 10) || 0)),
    aberta: l.aberta !== false,
    vitrine: Array.isArray(l.vitrine) ? l.vitrine.slice(0, 12) : [],
  };
  const produtos = c.produtos.map(({ avulsos: _avulsos, ...p }) => ({ // "avulsos" saiu (ajuste 34 desfeito)
    ...p,
    id: Number(p.id),
    nome: texto(p.nome, 80),
    desc: texto(p.desc, 400),
    preco: Math.max(0, numero(p.preco) || 0),
    esgotado: !!p.esgotado,
    destaque: !!p.destaque,
    /* Etapa 3: "Onde aparece" (false = Somente na loja) e "Vai para a cozinha". Sem o campo = como antes (true) */
    online: p.online !== false,
    cozinha: p.cozinha !== false,
    /* Ficha técnica (ajuste 80); as etiquetas do cliente saem dela (as linhas que aparecem) */
    ...(Array.isArray(p.ficha)
      ? (() => { const ficha = p.ficha.slice(0, 40).map(linhaFicha).filter((l) => l.item || l.rotulo); return { ficha, ...etiquetasDaFicha(ficha) }; })()
      : { ingredientes: (p.ingredientes || []).map((i) => texto(i, 60)).slice(0, 30) }),
    fotos: (p.fotos || []).slice(0, 10),
    /* Adicionais da categoria que este produto não oferece */
    adicionaisFora: (Array.isArray(p.adicionaisFora) ? p.adicionaisFora : []).map((x) => texto(x, 40)).slice(0, 60),
    /* Escolha incluída no preço (ex.: 1 espeto na jantinha): uma categoria do cardápio, menos os tirados */
    /* Tamanhos com preço próprio (ex.: suco 300 ml / 900 ml / 1 litro): o produto passa a custar "a partir" do menor */
    ...tamanhosLimpos(p),
    escolha: p.escolha && texto(p.escolha.cat, 40)
      ? { titulo: texto(p.escolha.titulo, 60) || 'Escolha uma opção', cat: texto(p.escolha.cat, 40), fora: (Array.isArray(p.escolha.fora) ? p.escolha.fora : []).map(Number).filter(Number.isInteger).slice(0, 100) }
      : null,
  }));
  if (new Set(produtos.map((p) => p.id)).size !== produtos.length || produtos.some((p) => !Number.isInteger(p.id))) falhar(400, 'Produtos com código repetido.');
  /* Etapa 5: as formas de pagamento moram no cadastro (src/formas.js); aqui fica só o espelho que ele grava */
  const formasPagamento = atual.cardapio.formasPagamento;
  const { avulsos: _semAvulsos, ...resto } = { ...atual.cardapio, ...c };
  const adicionais = Object.fromEntries(Object.entries(resto.adicionais || {}).map(([cat, lista]) => [cat, (Array.isArray(lista) ? lista : []).map(adicionalLimpo)]));
  const cardapio = { ...resto, adicionais, lanchonete, produtos, formasPagamento };
  await garantirMesas(lanchonete.mesas);
  return gravar({ cardapio }, versaoEsperada);
}

/* ---------- Entrega (Etapa 5 · lote 5): taxa única para a cidade inteira e tempo estimado ----------
   O dado continua em cardapio.lanchonete (o cardápio do cliente lê dali), com a taxa em reais, como antes.
   Sem bairros e sem pedido mínimo (decisão do dono, 05/12). Sobe a versão: as telas abertas buscam de novo.
   Os pedidos já feitos guardam a taxa da época (dados.taxa). */
const TAXA_ENTREGA_MAX = 100;
/* Lote 5b (revisão): a taxa em reais só com números e até 2 casas ("7,50", "7.5", 7.5). Antes "a5" virava 0
   (frete grátis) e "1.234,56" virava 1,23. Número negativo tem mensagem própria. */
const TAXA_EM_REAIS = /^\d+([.,]\d{1,2})?$/;
const TAXA_FORMATO = 'Informe a taxa em reais, por exemplo 7,50.';
function lerTaxaEntrega(bruto) {
  if (bruto == null || (typeof bruto === 'string' && !bruto.trim())) falhar(400, 'Informe a taxa de entrega. Para frete grátis, use 0.');
  let t;
  if (typeof bruto === 'number') {
    if (!Number.isFinite(bruto)) falhar(400, TAXA_FORMATO);
    if (bruto < 0) falhar(400, 'A taxa de entrega não pode ser negativa.');
    if (Math.abs(bruto * 100 - Math.round(bruto * 100)) > 1e-9) falhar(400, TAXA_FORMATO); // mais de 2 casas
    t = Math.round(bruto * 100) / 100;
  } else if (typeof bruto === 'string') {
    const s = bruto.trim();
    if (/^-/.test(s) && TAXA_EM_REAIS.test(s.slice(1))) falhar(400, 'A taxa de entrega não pode ser negativa.');
    if (!TAXA_EM_REAIS.test(s)) falhar(400, TAXA_FORMATO);
    t = Math.round(Number(s.replace(',', '.')) * 100) / 100;
  } else falhar(400, TAXA_FORMATO);
  if (t > TAXA_ENTREGA_MAX) falhar(400, `A taxa de entrega pode ser de no máximo R$ ${TAXA_ENTREGA_MAX},00.`);
  return t + 0; // -0 vira 0
}
/** A configuração inteira, também o serviço da mesa e o modo da taxa (restaurar uma cópia; os testes usam) */
const salvarConfigCompleta = (recebida, opcoes = {}) => salvarConfig(recebida, { ...opcoes, servico: recebida?.mesa?.servico ?? {}, taxaModo: recebida?.caixa?.taxaModo ?? 'lancar' });

async function salvarEntrega(corpo = {}) {
  const taxa = lerTaxaEntrega(corpo.taxaEntrega);
  /* Tempo: só texto; tira "<" e ">" como o resto do sistema (util.texto) */
  if (corpo.tempoEntrega != null && typeof corpo.tempoEntrega !== 'string') falhar(400, 'Informe o tempo estimado como texto. Ex.: 35–50 min.');
  if (String(corpo.tempoEntrega ?? '').trim().length > 30) falhar(400, 'O tempo estimado pode ter no máximo 30 caracteres.');
  const tempo = texto(corpo.tempoEntrega, 30);
  if (!tempo) falhar(400, 'Informe o tempo estimado de entrega. Ex.: 35–50 min.');
  const lanchonete = { ...atual.cardapio.lanchonete, taxaEntrega: taxa, tempoEntrega: tempo };
  const r = await gravar({ cardapio: { ...atual.cardapio, lanchonete } });
  return { taxaEntrega: taxa, tempoEntrega: tempo, versao: r.versao };
}

/* ---------- Funcionamento (Configurações › Loja; decisão do dono de 07/12) ----------
   Contato, endereço e horário com a permissão "Configurações" (o PUT /cardapio pede "Cardápio"). Grava só estes campos,
   sobre o que está gravado: campo que não veio fica como está, e produtos, preços, mesas, "aberta", formas, taxa e
   tempo de entrega não mudam. O endereço completo é montado aqui com rua, número, bairro e cidade. */
const CAMPOS_FUNCIONAMENTO = { rua: 120, numero: 12, bairro: 60, cidade: 60, telefone: 30, horario: 120 };
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
async function salvarFuncionamento(corpo = {}) {
  if (!corpo || typeof corpo !== 'object' || Array.isArray(corpo)) falhar(400, 'Dados da loja inválidos.');
  const veio = (c) => Object.prototype.hasOwnProperty.call(corpo, c);
  const l = { ...atual.cardapio.lanchonete };
  for (const [c, max] of Object.entries(CAMPOS_FUNCIONAMENTO)) if (veio(c)) l[c] = texto(corpo[c], max);
  for (const c of ['abre', 'fecha']) {
    if (!veio(c)) continue;
    const h = texto(corpo[c], 5);
    if (h && !HORA.test(h)) falhar(400, 'Informe o horário no formato 18:00.');
    l[c] = h;
  }
  if (veio('dias')) {
    if (!Array.isArray(corpo.dias)) falhar(400, 'Informe os dias de funcionamento.');
    l.dias = [...new Set(corpo.dias.map(Number))].filter((d) => Number.isInteger(d) && d >= 0 && d <= 6);
  }
  if (veio('mapa')) l.mapa = /^https:\/\/[^\s"<>]+$/i.test(texto(corpo.mapa, 500)) ? texto(corpo.mapa, 500) : '';
  if (['rua', 'numero', 'bairro', 'cidade'].some(veio) && l.rua) {
    l.endereco = [[l.rua, l.numero].filter(Boolean).join(', '), l.bairro, l.cidade].filter(Boolean).join(', ');
  }
  const r = await gravar({ cardapio: { ...atual.cardapio, lanchonete: l } });
  return { versao: r.versao };
}

/* Tamanhos do produto: [{ id, nome, preco }], sem nome repetido, até 12. Com tamanhos, preco = o menor. */
function tamanhosLimpos(p) {
  if (!Array.isArray(p.tamanhos)) return {};
  const vistos = new Set();
  const tamanhos = p.tamanhos.slice(0, 12).map((t, i) => ({
    id: /^[a-z0-9-]{1,20}$/i.test(String(t?.id || '')) ? String(t.id) : `t${i + 1}`,
    nome: texto(t?.nome, 40),
    preco: Math.max(0, numero(t?.preco) || 0),
  })).filter((t) => t.nome && t.preco > 0 && !vistos.has(t.nome.toLowerCase()) && vistos.add(t.nome.toLowerCase()));
  /* id repetido (cópia de outro tamanho): ganha um novo */
  const ids = new Set();
  tamanhos.forEach((t, i) => { if (ids.has(t.id)) t.id = `t${i + 1}x${Date.now().toString(36).slice(-3)}`; ids.add(t.id); });
  if (!tamanhos.length) return { tamanhos: [] };
  return { tamanhos, preco: Math.min(...tamanhos.map((t) => t.preco)) };
}

/* ---------- Mesas e códigos do QR ---------- */
const novoCodigo = () => crypto.randomBytes(5).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, 'x').slice(0, 6);
async function garantirMesas(qtd) {
  const { rows } = await db.query('SELECT numero FROM mesas');
  const tem = new Set(rows.map((r) => r.numero));
  for (let n = 1; n <= qtd; n++) {
    if (!tem.has(n)) await db.query('INSERT INTO mesas (numero, codigo) VALUES ($1, $2) ON CONFLICT DO NOTHING', [n, novoCodigo()]);
  }
}

async function mesas() {
  const { rows } = await db.query('SELECT numero, codigo FROM mesas WHERE numero <= $1 ORDER BY numero', [atual.cardapio.lanchonete.mesas]);
  return rows;
}

async function mesaDoCodigo(codigo) {
  if (!codigo || !/^[a-z0-9]{4,12}$/.test(codigo)) return null;
  const { rows } = await db.query('SELECT numero FROM mesas WHERE codigo = $1 AND numero <= $2', [codigo, atual.cardapio.lanchonete.mesas]);
  return rows[0]?.numero || null;
}

/* ---------- Funcionamento: aberto agora? ----------
   A loja fecha sozinha fora dos dias e do horário cadastrados (Configurações → Loja).
   "Recebendo pedidos" desligado no painel pausa mesmo dentro do horário.
   Horário que passa da meia-noite (ex.: 18:00 às 02:00) vale como o mesmo expediente. */
const DIAS_NOME = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const minutos = (hhmm) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const horaTexto = (min) => `${Math.floor(min / 60)}h${min % 60 ? String(min % 60).padStart(2, '0') : ''}`;
function funcionamento(l = atual?.cardapio?.lanchonete || {}, agora = new Date()) {
  const abre = minutos(l.abre);
  const fecha = minutos(l.fecha);
  const dias = Array.isArray(l.dias) && l.dias.length ? l.dias.map(Number) : [0, 1, 2, 3, 4, 5, 6];
  const pausada = l.aberta === false;
  let noHorario = true;
  let abreEm = '';
  if (abre != null && fecha != null && abre !== fecha) {
    const hoje = agora.getDay();
    const t = agora.getHours() * 60 + agora.getMinutes();
    const virada = fecha < abre; // fecha depois da meia-noite
    noHorario = virada
      ? (dias.includes(hoje) && t >= abre) || (dias.includes((hoje + 6) % 7) && t < fecha)
      : dias.includes(hoje) && t >= abre && t < fecha;
    if (!noHorario) {
      /* Próxima abertura: hoje mais tarde ou o próximo dia de funcionamento */
      for (let i = 0; i < 8; i++) {
        const d = (hoje + i) % 7;
        if (!dias.includes(d) || (i === 0 && t >= abre)) continue;
        abreEm = `${i === 0 ? 'hoje' : i === 1 ? 'amanhã' : DIAS_NOME[d]} às ${horaTexto(abre)}`;
        break;
      }
    }
  }
  return { aberta: !pausada && noHorario, pausada, foraDoHorario: !noHorario, abreEm };
}

module.exports = { estoqueLigado, baixaAutomatica, cardapioPublico, cardapioDoCliente, funcionamento, carregar, obter, trocarFormas, salvarConfig, salvarConfigCompleta, salvarCardapio, salvarEntrega, salvarFuncionamento, definirAberta, definirMesas, marcarWhatsApp, configPublica, mesas, mesaDoCodigo, mesclar };
