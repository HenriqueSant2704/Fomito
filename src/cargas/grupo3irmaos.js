// Cardápio do Grupo 3 Irmãos (Jaborandi/SP), tirado das duas artes do cardápio que eles já usam.
// Entra UMA vez em cada banco (Teste e Produção), ao ligar o servidor:
//   • guarda a marca "grupo3irmaos-v1" em cardapio.cargas e não roda de novo,
//     então o que o restaurante mudar depois no painel nunca é sobrescrito;
//   • não apaga nada: os produtos e categorias que existiam antes (os de demonstração)
//     saem do cardápio e ficam guardados em cardapio.arquivados.
// Fotos: fotos reais de banco livre (Unsplash e Pexels, uso comercial liberado), em
// public/compartilhado/img/3irmaos/fotos/. Antes eram recortes da arte do cardápio (v1).
// O restaurante pode trocar qualquer foto, preço ou texto depois, no painel.

const MARCA = 'grupo3irmaos-v1';
const foto = (nome, legenda = '') => ({ src: `/compartilhado/img/3irmaos/fotos/${nome}.jpg`, legenda });

const categorias = [
  { id: 'chapa', nome: 'Lanches na Chapa', icone: 'lanches' },
  { id: 'brasa', nome: 'Lanches na Brasa', icone: 'chama' },
  { id: 'churrascos', nome: 'Churrascos', icone: 'carnes' },
  { id: 'porcoes', nome: 'Porções', icone: 'porcoes' },
  { id: 'especiais', nome: 'Porções Especiais', icone: 'estrela' },
  { id: 'combos', nome: 'Porções da Casa', icone: 'combo' },
];

/* Adicionais do cardápio: valem para lanches e churrascos (o restaurante pode mudar) */
const ADICIONAIS = [
  { id: 'ovo', nome: 'Ovo', preco: 4.5 },
  { id: 'bacon', nome: 'Bacon', preco: 5 },
  { id: 'cheddar', nome: 'Cheddar', preco: 5 },
  { id: 'catupiry', nome: 'Catupiry', preco: 5 },
  { id: 'cebola-roxa', nome: 'Cebola roxa', preco: 3 },
  { id: 'batata-palha', nome: 'Batata palha', preco: 4.5 },
  { id: 'hamburguer', nome: 'Hambúrguer', preco: 10 },
];
const adicionais = {
  chapa: ADICIONAIS, brasa: ADICIONAIS, churrascos: ADICIONAIS,
  porcoes: [], especiais: [], combos: [],
};

/* [categoria, nome, preço, ingredientes (como no cardápio), fotos, destaque] */
const BURGUER1 = ['Pão especial', 'hambúrguer caseiro', 'bacon', 'maionese caseira', 'alface americana', 'queijo (mussarela ou cheddar)'];
const BURGUER3 = ['Pão especial', '2 hambúrgueres caseiros', 'bacon', 'maionese caseira', 'batata palha', 'alface americana', 'tomate', 'cebola roxa', 'mussarela', 'cheddar', 'catupiry'];
const BURGUER4 = ['Pão especial', '3 hambúrgueres caseiros', 'bacon', 'maionese caseira', 'batata palha', 'alface americana', 'tomate', 'cebola roxa', 'mussarela', 'cheddar'];

const itens = [
  /* Lanches na Chapa */
  ['chapa', 'Chapa Burguer #1 by Tchefy', 20, BURGUER1, ['chapa1']],
  ['chapa', 'Chapa Burguer #2 by Diego', 23, ['Pão especial', 'hambúrguer caseiro', 'bacon', 'maionese caseira', 'alface americana', 'mussarela caseira', 'mussarela', 'cheddar', 'catupiry'], ['chapa2']],
  ['chapa', 'Chapa Burguer #3 by China', 32, BURGUER3, ['chapa3'], true],
  ['chapa', 'Chapa Burguer #4 by China Triplo', 45, BURGUER4, ['chapa4']],
  ['chapa', 'Burguer La Moda Chapeiro', 30, ['Hambúrguer recheado com queijo', 'tomate', 'rúcula', 'cebola roxa', 'queijo', 'cheddar', 'maionese caseira'], ['chapa-moda']],
  /* Lanches na Brasa */
  ['brasa', 'Brasa Burguer #1 by Tchefy', 20, BURGUER1, ['brasa1']],
  ['brasa', 'Brasa Burguer #2 by Diego', 23, BURGUER1, ['brasa2']],
  ['brasa', 'Brasa Burguer #3 by China', 32, BURGUER3, ['brasa3'], true],
  ['brasa', 'Brasa Burguer #4 by China Triplo', 45, BURGUER4, ['brasa4']],
  ['brasa', 'Burguer La Moda Churrasqueiro', 30, ['Pão especial', '2 hambúrgueres caseiros', 'bacon', 'rúcula', 'cebola roxa', 'queijo', 'cheddar', 'maionese caseira'], ['brasa-moda']],
  /* Churrascos */
  ['churrascos', 'Churrasco Chapa', 28, ['Pão', 'carne', 'filé', 'cheddar', 'batata palha', 'vinagrete'], ['churrasco-chapa']],
  ['churrascos', 'Churrasco ao Queijo', 25, ['Pão', 'carne', 'filé', 'mussarela', 'batata palha', 'vinagrete'], ['churrasco-queijo']],
  ['churrascos', 'X Toscana', 25, ['Pão', 'linguiça Toscana', 'queijo', 'mussarela', 'batata palha', 'vinagrete'], ['x-toscana']],
  /* Porções */
  ['porcoes', 'Porção de Batata Simples', 35, ['Batata frita'], ['batata']],
  ['porcoes', 'Porção de Anel de Cebola', 35, ['Anel de cebola'], ['anel-cebola']],
  ['porcoes', 'Porção de Nugget Frito', 45, ['Nugget frito'], ['nugget']],
  ['porcoes', 'Porção de Nugget Frito c/ Batata Completa', 55, ['Nugget frito', 'Batata completa'], ['nugget-batata']],
  ['porcoes', 'Porção de Batata Completa, Requeijão, Cheddar e Bacon', 45, ['Batata frita', 'Requeijão', 'Cheddar', 'Bacon'], ['batata-completa']],
  ['porcoes', 'Porção de Mandioca Frita', 30, ['Mandioca frita'], ['mandioca']],
  ['porcoes', '1 kg de Frango à Passarinho', 45, ['Frango à passarinho'], ['frango']],
  ['porcoes', 'Porção de Frango à Passarinho c/ Mandioca Frita', 57, ['Frango à passarinho', 'Mandioca frita'], ['frango-mandioca']],
  ['porcoes', 'Porção de Frango à Passarinho c/ Batata Frita Completa', 60, ['Frango à passarinho', 'Batata frita completa'], ['frango-batata-completa']],
  /* Porções Especiais */
  ['especiais', 'Porção de Frango à Passarinho c/ Batata Simples', 55, ['Frango à passarinho', 'Batata simples'], ['frango-batata']],
  ['especiais', 'Porção de Torresmo de Rolo c/ Mandioca Frita ou Cozida', 62, ['Torresmo de rolo', 'Mandioca frita ou cozida'], ['torresmo']],
  ['especiais', 'Porção de Calabresa c/ Azeitona e Requeijão', 50, ['Calabresa', 'Azeitona', 'Requeijão'], ['calabresa']],
  ['especiais', 'Porção de Filé de Tilápia', 60, ['Filé de tilápia'], ['tilapia']],
  ['especiais', 'Porção de Carne Bovina', 70, ['Carne bovina'], ['carne']],
  ['especiais', 'Porção de Frios', 45, ['Presunto', 'Mussarela', 'Azeitona verde', 'Salsicha hot dog', 'Cenoura palito', 'Tomate'], ['frios'], true],
  /* Porções da casa (as maiores, para dividir) */
  ['combos', 'Caixa 3 Irmãos', 80, ['1 kg de Frango', '1 kg de Batata Completa', '500 g de Mandioca Frita'], ['caixa'], true],
  ['combos', 'Porção Casal dos 3 Irmãos', 63, ['Frango à Passarinho', 'Calabresa Frita', 'Batata Completa'], ['casal']],
  ['combos', 'Porção Resenha 3 Irmãos', 92, ['Torresmo de Rolo', 'Frango à Passarinho', 'Mandioca Frita ou Batata Frita'], ['resenha']],
  ['combos', 'Porção Familiar 3 Irmãos', 130, ['1 kg de Frango à Passarinho', '500 g de Mandioca Frita', '1 kg de Batata Frita Completa', '500 g de Carne Bovina', 'Molho Branco Caseiro', 'Molho Vermelho Caseiro'], ['familiar'], true],
  ['combos', 'Porção Moda da Casa 3 Irmãos', 150, ['1 kg de Frango à Passarinho', '500 g de Mandioca Frita', '500 g de Carne Bovina', '1 kg de Batata Completa', '300 g de Calabresa Frita', '300 g de Anel de Cebola Frito', 'Molho Branco Caseiro', 'Molho Vermelho Caseiro'], ['moda-casa']],
];

/* "Pão especial, hambúrguer caseiro, bacon." (a linha do cardápio) */
const frase = (lista) => {
  const t = lista.join(', ');
  return `${t.charAt(0).toUpperCase()}${t.slice(1)}.`;
};

/* A vitrine é montada pela v2 (abaixo), já com os banners ligados aos produtos */
const vitrine = [];

/** Monta o cardápio novo a partir do atual. Devolve null se já foi aplicado. */
function montar(atual, config) {
  if ((atual.cargas || []).includes(MARCA)) return null;
  const usados = [...(atual.produtos || []), ...((atual.arquivados || {}).produtos || [])].map((p) => Number(p.id) || 0);
  let id = Math.max(3000, ...usados);
  const produtos = itens.map(([cat, nome, preco, ingredientes, fotos, destaque]) => ({
    id: ++id, cat, nome, preco, destaque: !!destaque, esgotado: false,
    desc: frase(ingredientes),
    ingredientes: ingredientes.map((i) => i.charAt(0).toUpperCase() + i.slice(1)),
    fotos: fotos.map((f) => foto(f)),
    adicionaisFora: [],
  }));
  const arquivados = atual.arquivados || {};
  const l = atual.lanchonete || {};
  const cardapio = {
    ...atual,
    categorias, adicionais, produtos,
    arquivados: {
      ...arquivados,
      produtos: [...(arquivados.produtos || []), ...(atual.produtos || [])],
      categorias: [...(arquivados.categorias || []), ...(atual.categorias || [])],
      adicionais: { ...(arquivados.adicionais || {}), ...(atual.adicionais || {}) },
      vitrine: [...(arquivados.vitrine || []), ...(l.vitrine || [])],
    },
    lanchonete: {
      ...l,
      telefone: l.telefone || '(17) 99232-7332',
      cidade: l.cidade || 'Jaborandi/SP',
      /* Endereço de demonstração some; o restaurante completa rua e número no painel */
      endereco: !l.endereco || l.endereco === 'Av. Brasil, 1500, Centro' ? 'Jaborandi/SP' : l.endereco,
      vitrine,
    },
    cargas: [...(atual.cargas || []), MARCA],
  };
  /* Nome e frase da marca: só troca se ainda estiver o padrão do Fomito */
  const novaConfig = structuredClone(config);
  if (!novaConfig.marca.nome || novaConfig.marca.nome === 'Fomito') novaConfig.marca.nome = 'Grupo 3 Irmãos';
  if (!novaConfig.marca.slogan || novaConfig.marca.slogan === 'Lanches na chapa desde 2012') novaConfig.marca.slogan = 'O sabor da brasa, do jeito que você gosta!';
  cardapio.lanchonete.nome = novaConfig.marca.nome;
  cardapio.lanchonete.slogan = novaConfig.marca.slogan;
  return { cardapio, config: novaConfig };
}


/* ---------- v2 (28/11): fotos reais, promoção e vitrine ligada aos produtos ----------
   Roda uma vez por banco, depois da v1. Só troca as fotos que ainda são os recortes da
   arte (pasta antiga); se o restaurante já trocou a foto de um produto, fica a dele. */
const MARCA_V2 = 'grupo3irmaos-v2-fotos';
const PASTA_ANTIGA = /^\/compartilhado\/img\/3irmaos\/(?!fotos\/)/;
const PROMO = 'Hambúrguer Caseiro';

function montarV2(atual) {
  if ((atual.cargas || []).includes(MARCA_V2)) return null;
  const fotosDe = Object.fromEntries(itens.map(([, nome, , , fotos]) => [nome, fotos]));
  let produtos = (atual.produtos || []).map((p) => {
    const recorte = (p.fotos || []).some((f) => PASTA_ANTIGA.test(f.src || ''));
    return recorte && fotosDe[p.nome] ? { ...p, fotos: fotosDe[p.nome].map((f) => foto(f)) } : p;
  });

  /* Promoção: categoria própria no topo do cardápio */
  let categoriasNovas = atual.categorias || [];
  if (!categoriasNovas.some((c) => c.id === 'promocoes')) categoriasNovas = [{ id: 'promocoes', nome: 'Promoções', icone: 'estrela' }, ...categoriasNovas];
  const adicionaisNovos = { ...(atual.adicionais || {}) };
  if (!adicionaisNovos.promocoes) adicionaisNovos.promocoes = ADICIONAIS;
  let promo = produtos.find((p) => p.nome === PROMO);
  if (!promo) {
    const usados = [...produtos, ...((atual.arquivados || {}).produtos || [])].map((p) => Number(p.id) || 0);
    const ingredientes = ['Pão fofinho', 'Hambúrguer caseiro 100 g', 'Alface crocante', 'Maionese caseira'];
    promo = {
      id: Math.max(3000, ...usados) + 1, cat: 'promocoes', nome: PROMO, preco: 14.99, destaque: true, esgotado: false,
      desc: 'Promoção da casa: pão fofinho, hambúrguer caseiro de 100 g, alface crocante e maionese caseira.',
      ingredientes, fotos: [foto('promo')], adicionaisFora: [],
    };
    produtos = [promo, ...produtos];
  }

  /* Vitrine: banners que levam direto ao produto; os que o restaurante criou continuam */
  const id = (nome) => produtos.find((p) => p.nome === nome)?.id || null;
  const banners = [
    { ...foto('promo'), selo: 'Promoção · R$ 14,99', titulo: 'Hambúrguer Caseiro', texto: 'Pão fofinho, hambúrguer de 100 g, alface crocante e maionese caseira', produto: promo.id },
    { ...foto('caixa'), titulo: 'Caixa 3 Irmãos', texto: '1 kg de frango, 1 kg de batata completa e 500 g de mandioca por R$ 80,00', produto: id('Caixa 3 Irmãos') },
    { ...foto('brasa3'), titulo: 'O sabor da brasa', texto: 'Lanches na brasa do jeito que você gosta', produto: id('Brasa Burguer #3 by China') },
    { ...foto('familiar'), titulo: 'Porção Familiar 3 Irmãos', texto: 'Para dividir com a família toda', produto: id('Porção Familiar 3 Irmãos') },
  ];
  const l = atual.lanchonete || {};
  const doRestaurante = (l.vitrine || []).filter((v) => !PASTA_ANTIGA.test(v.src || ''));
  return {
    cardapio: {
      ...atual, produtos, categorias: categoriasNovas, adicionais: adicionaisNovos,
      lanchonete: { ...l, vitrine: [...banners, ...doRestaurante] },
      cargas: [...(atual.cargas || []), MARCA_V2],
    },
  };
}


/* Recortes da arte que ficaram para trás (ex.: produto renomeado no painel antes da v2):
   acha o produto da v1 mais parecido na mesma categoria e põe a foto nova. Se não achar,
   tira a foto quebrada e o produto mostra a foto provisória. Roda a cada vez que o servidor
   liga, mas só grava quando ainda existe algum recorte antigo. */
function corrigirRecortes(atual) {
  const antigo = (f) => PASTA_ANTIGA.test(f?.src || '');
  /* O painel colocava sozinho um desenho de lanche em produto salvo sem foto: tira */
  const automatica = (p) => p.fotos?.length === 1 && p.fotos[0].desenho === 'xburguer' && p.fotos[0].cena === 'produto' && !p.fotos[0].src;
  if ((atual.cargas || []).includes(MARCA) && (atual.produtos || []).some(automatica)) {
    atual = { ...atual, produtos: atual.produtos.map((p) => (automatica(p) ? { ...p, fotos: [] } : p)) };
    if (!atual.produtos.some((p) => (p.fotos || []).some(antigo))) return { cardapio: atual };
  }
  if (!(atual.produtos || []).some((p) => (p.fotos || []).some(antigo))) return null;
  const simples = (t) => String(t).toLowerCase().normalize('NFD').replace(/[^a-z0-9#]/g, '');
  const parecido = (a, b) => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return i; };
  const produtos = atual.produtos.map((p) => {
    if (!(p.fotos || []).some(antigo)) return p;
    const nome = simples(p.nome);
    const melhor = itens.filter(([cat]) => cat === p.cat)
      .map(([, n, , , fotos]) => ({ fotos, nota: parecido(simples(n), nome) }))
      .sort((a, b) => b.nota - a.nota)[0];
    const novas = melhor && melhor.nota >= 8 ? melhor.fotos.map((f) => foto(f)) : [];
    return { ...p, fotos: [...novas, ...p.fotos.filter((f) => !antigo(f))] };
  });
  return { cardapio: { ...atual, produtos } };
}


/* ---------- v3 (30/11, ajuste 83): estoque montado pelo cardápio ----------
   Pedido do Miguel: cadastrar no estoque tudo o que o cardápio cita e ligar cada produto a esses itens.
   • O ingrediente do produto é o NOME EXATO do item do estoque ("Hambúrguer caseiro"); o jeito do
     cardápio ("2 hambúrgueres caseiros", "de 100 g") fica na descrição, que já tem a frase inteira.
   • Pão é um item só ("Pão"): o restaurante separa depois (brioche, especial...) se quiser.
   • Quantidade só onde o cardápio diz (1 pão por lanche, "1 kg de frango", "500 g de mandioca",
     hambúrguer de 100 g, ovo). O resto fica sem quantidade: aparece em amarelo para completar no painel
     e não baixa até lá.
   • "Batata completa" vira as partes: batata frita, requeijão, cheddar e bacon.
   • Roda uma vez por banco. Item com o mesmo nome que já existe é reaproveitado. Produto que o
     restaurante já ligou ao estoque (alguma linha com item) fica como está. */
const MARCA_V3 = 'grupo3irmaos-v3-estoque';

/* [nome no estoque, unidade] */
const ITENS_ESTOQUE = [
  ['Pão', 'un'], ['Hambúrguer caseiro', 'g'], ['Hambúrguer recheado com queijo', 'g'], ['Bacon', 'g'], ['Maionese caseira', 'g'],
  ['Alface americana', 'g'], ['Queijo', 'g'], ['Mussarela', 'g'], ['Mussarela caseira', 'g'], ['Cheddar', 'g'], ['Catupiry', 'g'],
  ['Batata palha', 'g'], ['Tomate', 'g'], ['Cebola roxa', 'g'], ['Rúcula', 'g'], ['Ovo', 'un'],
  ['Carne bovina', 'g'], ['Filé', 'g'], ['Linguiça toscana', 'g'], ['Vinagrete', 'g'],
  ['Batata frita', 'g'], ['Requeijão', 'g'], ['Anel de cebola', 'g'], ['Nugget', 'g'], ['Mandioca', 'g'], ['Frango à passarinho', 'g'],
  ['Torresmo de rolo', 'g'], ['Calabresa', 'g'], ['Azeitona', 'g'], ['Filé de tilápia', 'g'], ['Presunto', 'g'], ['Salsicha', 'g'],
  ['Cenoura', 'g'], ['Molho branco caseiro', 'g'], ['Molho vermelho caseiro', 'g'],
];

/* O que vem no centro do produto não se tira (pão, carne, a própria porção) */
const PRINCIPAIS = new Set(['Pão', 'Hambúrguer caseiro', 'Hambúrguer recheado com queijo', 'Carne bovina', 'Filé', 'Linguiça toscana', 'Batata frita', 'Anel de cebola', 'Nugget', 'Mandioca', 'Frango à passarinho', 'Torresmo de rolo', 'Calabresa', 'Filé de tilápia']);

const simplesV3 = (t) => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

/** "1 kg de Batata Completa" → [['Batata frita', null], ['Requeijão'], ...]; [nome, qtd] por linha */
function linhasDoTexto(texto, nomeProduto) {
  let t = simplesV3(texto);
  let qtd = null;
  const peso = t.match(/^(\d+(?:[.,]\d+)?)\s*(kg|g)\s+de\s+/);
  if (peso) { qtd = Number(peso[1].replace(',', '.')) * (peso[2] === 'kg' ? 1000 : 1); t = t.slice(peso[0].length); }
  if (/^\d+ hamburgueres/.test(t)) t = t.replace(/^\d+ /, ''); // "2 hambúrgueres caseiros": a conta em gramas fica para o restaurante
  if (/batata (frita )?completa/.test(t)) return [['Batata frita', null], ['Requeijão', null], ['Cheddar', null], ['Bacon', null]];
  const um = (nome, q = qtd) => [[nome, q]];
  if (/^pao/.test(t)) return um('Pão', 1);
  if (/^hamburguer caseiro 100 g/.test(t)) return um('Hambúrguer caseiro', 100);
  if (/^hamburguer recheado/.test(t)) return um('Hambúrguer recheado com queijo');
  if (/^hamburgue/.test(t)) return um('Hambúrguer caseiro');
  if (/^queijo/.test(t)) return um('Queijo');
  if (/^mussarela caseira/.test(t)) return um('Mussarela caseira');
  if (/^mussarela/.test(t)) return um('Mussarela');
  if (/^alface/.test(t)) return um('Alface americana');
  if (/^carne/.test(t)) return um('Carne bovina');
  if (/^file de tilapia/.test(t)) return um('Filé de tilápia');
  if (/^file/.test(t)) return um('Filé');
  if (/^linguica/.test(t)) return um('Linguiça toscana');
  if (/^anel de cebola/.test(t)) return um('Anel de cebola');
  if (/^nugget/.test(t)) return um('Nugget');
  if (/^mandioca/.test(t)) return um('Mandioca');
  if (/^batata/.test(t) && !/palha/.test(t)) return um('Batata frita');
  if (/^frango/.test(t)) return um('Frango à passarinho', qtd || (/^1 kg de frango/.test(simplesV3(nomeProduto)) ? 1000 : null));
  if (/^calabresa/.test(t)) return um('Calabresa');
  if (/^azeitona/.test(t)) return um('Azeitona');
  if (/^salsicha/.test(t)) return um('Salsicha');
  if (/^cenoura/.test(t)) return um('Cenoura');
  if (/^molho branco/.test(t)) return um('Molho branco caseiro');
  if (/^molho vermelho/.test(t)) return um('Molho vermelho caseiro');
  const exato = ITENS_ESTOQUE.find(([n]) => simplesV3(n) === t);
  return exato ? um(exato[0]) : [];
}

/* Adicionais → [item, quanto] (só o ovo tem conta certa: 1) */
const ADICIONAIS_ESTOQUE = { ovo: ['Ovo', 1], bacon: ['Bacon', null], cheddar: ['Cheddar', null], catupiry: ['Catupiry', null], 'cebola-roxa': ['Cebola roxa', null], 'batata-palha': ['Batata palha', null], hamburguer: ['Hambúrguer caseiro', null] };

async function estoqueV3(atual, db) {
  if ((atual.cargas || []).includes(MARCA_V3) || !(atual.cargas || []).includes(MARCA)) return null;
  /* 1) Itens: cria só os que ainda não existem (mesmo nome, sem diferença de maiúscula) */
  const ids = {};
  for (const [nome, unidade] of ITENS_ESTOQUE) {
    const { rows } = await db.query('SELECT id FROM estoque_itens WHERE ativo AND lower(nome) = lower($1)', [nome]);
    ids[nome] = rows[0]?.id || (await db.query("INSERT INTO estoque_itens (nome, unidade, tipo) VALUES ($1, $2, 'ingrediente') RETURNING id", [nome, unidade])).rows[0].id;
  }
  /* 2) Fichas: pelo texto do cardápio de cada produto (ainda sem nada ligado) */
  const textos = Object.fromEntries(itens.map(([, nome, , ingr]) => [nome, ingr]));
  textos[PROMO] = ['Pão fofinho', 'Hambúrguer caseiro 100 g', 'Alface crocante', 'Maionese caseira'];
  const produtos = (atual.produtos || []).map((p) => {
    const origem = textos[p.nome];
    if (!origem || (p.ficha || []).some((l) => l.item)) return p;
    const linhas = [];
    for (const [nome, qtd] of origem.flatMap((t) => linhasDoTexto(t, p.nome))) {
      if (linhas.some((l) => l.rotulo === nome)) continue;
      linhas.push({ item: ids[nome], qtd, rotulo: nome, mostra: true, tira: !PRINCIPAIS.has(nome) });
    }
    if (!linhas.length) return p;
    const mostra = linhas.filter((l) => l.mostra);
    return { ...p, ficha: linhas, ingredientes: mostra.map((l) => l.rotulo), fixos: mostra.filter((l) => !l.tira).map((l) => l.rotulo) };
  });
  /* 3) Adicionais: ligados ao item (quantidade a completar, menos o ovo) */
  const adicionaisNovos = Object.fromEntries(Object.entries(atual.adicionais || {}).map(([cat, lista]) => [cat, (lista || []).map((a) => {
    const liga = ADICIONAIS_ESTOQUE[a.id];
    return liga && !a.item ? { ...a, item: ids[liga[0]], qtd: liga[1] } : a;
  })]));
  return { cardapio: { ...atual, produtos, adicionais: adicionaisNovos, cargas: [...(atual.cargas || []), MARCA_V3] } };
}


/* ---------- v4 (01/12): bebidas, Jantinha e Espetos ----------
   O 3 Irmãos mandou os itens novos: bebidas (por tipo), a Jantinha (marmita M ou G com direito a 1 espeto
   da tabela) e a categoria Espetos (preços do banner, com cupim R$ 14 e coração R$ 12 corrigidos no
   WhatsApp, e os novos queijo coalho e pão de alho). Os espetos também são adicionais pagos da Jantinha.
   Roda uma vez por banco (só no do 3 Irmãos). Categoria ou produto que já existe (mesmo nome) fica como está. */
const MARCA_V4 = 'grupo3irmaos-v4-bebidas-jantinha';
const MAIORES = 'Venda proibida para menores de 18 anos.';

const CATEGORIAS_V4 = [
  { id: 'jantinha', nome: 'Jantinha', icone: 'marmita' },
  { id: 'espetos', nome: 'Espetos', icone: 'espeto' },
];
const BEBIDAS_V4 = [
  { id: 'cervejas-600', nome: 'Cervejas 600 ml', icone: 'cerveja' },
  { id: 'cervejas-lata', nome: 'Cervejas em lata', icone: 'cerveja' },
  { id: 'long-neck', nome: 'Long neck', icone: 'cerveja' },
  { id: 'romarinho', nome: 'Romarinho', icone: 'cerveja' },
  { id: 'cervejas-zero', nome: 'Cervejas zero álcool', icone: 'cerveja' },
  { id: 'refrigerantes', nome: 'Refrigerantes e água', icone: 'bebidas' },
  { id: 'sucos-300', nome: 'Sucos 300 ml', icone: 'bebidas' },
  { id: 'sucos-900', nome: 'Sucos 900 ml', icone: 'bebidas' },
  { id: 'sucos-1l', nome: 'Sucos 1 litro', icone: 'bebidas' },
  { id: 'energeticos', nome: 'Energéticos', icone: 'bebidas' },
  { id: 'doces', nome: 'Doces', icone: 'doces' },
];

/* [nome, preço, foto] da categoria Espetos (a ordem do banner) */
const ESPETOS = [
  ['Espeto de Carne Bovina', 10, 'espeto-carne'],
  ['Espeto de Cafta c/ Queijo', 10, 'espeto-cafta-queijo'],
  ['Espeto de Cafta c/ Pimenta Biquinho', 10, 'espeto-cafta-pimenta'],
  ['Espeto de Frango', 8, 'espeto-frango'],
  ['Espeto de Medalhão de Frango', 12, 'espeto-medalhao'],
  ['Espeto de Linguiça Toscana', 8, 'espeto-toscana'],
  ['Espeto de Linguiça Fina', 8, 'espeto-linguica-fina'],
  ['Espeto Suíno', 8, 'espeto-suino'],
  ['Espeto de Cupim Bovino', 14, 'espeto-cupim'],
  ['Espeto de Linguiça Codeguim Assada', 8, 'espeto-codeguim'],
  ['Espeto de Coração de Frango', 12, 'espeto-coracao'],
  ['Espeto de Queijo Coalho', 12, 'espeto-queijo-coalho'],
  ['Espeto de Pão de Alho', 5, 'espeto-pao-de-alho'],
];
const sabor = (fruta, ml, preco, foto) => [`Suco de ${fruta} ${ml}`, preco, foto, `Suco de ${fruta}, ${ml === '1 L' ? '1 litro' : ml}.`];
/* [categoria, nome, preço, foto (ou null), descrição] */
const BEBIDAS = [
  ...[['Skol 600 ml', 13, 'skol-600'], ['Antarctica Boa 600 ml', 13, 'antarctica-600'], ['Heineken 600 ml', 17, 'heineken-600'], ['Amstel 600 ml', 13, 'amstel-600']]
    .map(([n, p, f]) => ['cervejas-600', n, p, f, `Cerveja garrafa de 600 ml. ${MAIORES}`]),
  ...[['Skol lata 350 ml', 6, 'skol-lata'], ['Antarctica Boa lata 350 ml', 6, 'antarctica-lata'], ['Heineken lata 350 ml', 9, 'heineken-lata'], ['Michelob Ultra lata 350 ml', 10, 'michelob-lata'], ['Heineken Ultimate lata 350 ml', 9, 'heineken-ultimate-lata']]
    .map(([n, p, f]) => ['cervejas-lata', n, p, f, `Cerveja em lata de 350 ml. ${MAIORES}`]),
  ...[['Heineken long neck', 10, 'heineken-long-neck'], ['Império Ultra long neck', 8, 'imperio-long-neck'], ['Amstel Ultra long neck', 9, 'amstel-long-neck']]
    .map(([n, p, f]) => ['long-neck', n, p, f, `Cerveja long neck. ${MAIORES}`]),
  ...[['Skol romarinho', 6, 'skol-romarinho'], ['Antarctica Boa romarinho', 6, 'antarctica-romarinho'], ['Original romarinho', 6, 'original-romarinho']]
    .map(([n, p, f]) => ['romarinho', n, p, f, `Cerveja na garrafinha romarinho. ${MAIORES}`]),
  ['cervejas-zero', 'Heineken zero álcool', 9, 'heineken-zero', 'Cerveja sem álcool.'],
  ['cervejas-zero', 'Amstel zero álcool', 8, 'amstel-zero', 'Cerveja sem álcool.'],
  ...[
    ['Poty 600 ml', 7, 'poty-600'], ['Poty lata 350 ml', 5, 'poty-lata'], ['Poty Zero lata 350 ml', 5, 'poty-zero-lata'],
    ['Fys Guaraná lata 350 ml', 5, 'fys-guarana'], ['Fys Laranja e Pera lata 350 ml', 5, 'fys-laranja-pera'], ['Fys Limão Siciliano lata 350 ml', 5, 'fys-limao'],
    ['Coca-Cola 600 ml', 9, 'coca-600'], ['Coca-Cola Zero 600 ml', 9, 'coca-zero-600'], ['Coca-Cola 1 L', 11, 'coca-1l'], ['Coca-Cola Zero 1 L', 11, 'coca-zero-1l'],
    ['Coca-Cola lata 350 ml', 6, 'coca-lata'], ['Coca-Cola Zero lata 350 ml', 6, 'coca-zero-lata'], ['Coca-Cola Zero Cafeína lata 350 ml', 6, 'coca-zero-cafeina-lata'],
    ['Coca-Cola KS 290 ml', 7, 'coca-ks'], ['Coca-Cola Zero KS 290 ml', 7, 'coca-zero-ks'], ['Coca-Cola 2 L', 16, 'coca-2l'], ['Coca-Cola Zero 2 L', 16, 'coca-zero-2l'],
    ['Água 510 ml', 3, 'agua'], ['Água com gás 510 ml', 4, 'agua-gas'],
  ].map(([n, p, f]) => ['refrigerantes', n, p, f, '']),
  ...[sabor('caju', '300 ml', 8, 'suco-caju'), sabor('uva', '300 ml', 8, 'suco-uva'), sabor('laranja', '300 ml', 8, 'suco-laranja-300'), sabor('goiaba', '300 ml', 8, 'suco-goiaba')]
    .map(([n, p, f, d]) => ['sucos-300', n, p, f, d]),
  ...[sabor('laranja', '900 ml', 18, 'suco-laranja'), sabor('uva', '900 ml', 18, 'suco-uva'), sabor('morango', '900 ml', 18, 'suco-morango'), sabor('acerola', '900 ml', 18, 'suco-acerola'), sabor('caju', '900 ml', 18, 'suco-caju')]
    .map(([n, p, f, d]) => ['sucos-900', n, p, f, d]),
  ...[sabor('laranja', '1 L', 20, 'suco-laranja'), sabor('uva', '1 L', 20, 'suco-uva'), sabor('morango', '1 L', 20, 'suco-morango'), sabor('acerola', '1 L', 20, 'suco-acerola'), sabor('tamarindo', '1 L', 20, 'suco-tamarindo'), sabor('caju', '1 L', 20, 'suco-caju')]
    .map(([n, p, f, d]) => ['sucos-1l', n, p, f, d]),
  ['energeticos', 'Monster 473 ml', 14, 'monster', 'Energético em lata de 473 ml.'],
  ['energeticos', 'TNT 473 ml', 12, 'tnt', 'Energético em lata de 473 ml.'],
  ['doces', 'Trufa', 7, 'trufa', 'Trufa de chocolate. Sabores do dia: escreva na observação o sabor que prefere.'],
];
const JANTINHA = ['Arroz branco', 'Feijão tropeiro', 'Mandioca cozida', 'Vinagrete'];
const JANTINHAS = [['Jantinha M', 27, 'M'], ['Jantinha G', 30, 'G']];

/* Fotos de banco livre (Pexels e Unsplash, uso comercial liberado, sem exigir crédito), servidas direto do banco
   (como os próprios bancos recomendam) e cortadas em 4:3. Só ganha foto o produto que tem uma foto que mostra
   exatamente ele; o resto fica com a foto provisória até o restaurante pôr a dele (regra do Miguel: foto
   que não confunda). Lista com as fontes em public/compartilhado/img/3irmaos/fotos/FONTES.md. */
const PEXELS = (id, arquivo = `pexels-photo-${id}.jpeg`) => `https://images.pexels.com/photos/${id}/${arquivo}?auto=compress&cs=tinysrgb&w=900&h=675&fit=crop`;
const UNSPLASH = (id) => `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=900&h=675&q=80`;
/* Fotos genéricas (sem marca à mostra) para as bebidas de marca que não têm foto livre: mostram o formato certo
   (garrafa, long neck, lata, PET) sem mostrar outra marca. */
const GEN = {
  garrafa: UNSPLASH('1597822738124-151fb72dcb79'), longNeck: UNSPLASH('1593375548392-d3f977b8a2f0'),
  lataCerveja: UNSPLASH('1654263629887-743e41a86268'), guarana: UNSPLASH('1659605995805-8540fa7c9078'),
  cocaZero: UNSPLASH('1639389671456-cc5b29378601'), cocaZeroGarrafa: PEXELS(4089160),
  cocaPet: UNSPLASH('1770324920956-312012e91f1d'), agua: UNSPLASH('1616118132534-381148898bb4'),
  sucoUva: UNSPLASH('1693216644630-2c475769ab56'), caju: PEXELS(5768125),
};
const FOTOS_V4 = {
  'espeto-carne': PEXELS(36912020),
  'espeto-cafta-queijo': PEXELS(37058644, 'pexels-photo-37058644/free-photo-of-espetinhos-suculentos-grelhados-em-churrasqueira-ao-ar-livre.jpeg'),
  'espeto-cafta-pimenta': PEXELS(36169136, 'pexels-photo-36169136/free-photo-of-deliciosos-espetinhos-grelhados-em-uma-churrasqueira-defumada.jpeg'),
  'espeto-frango': PEXELS(31587881, 'pexels-photo-31587881/free-photo-of-close-up-de-espeto-de-frango-grelhado-na-churrasqueira.jpeg'),
  'espeto-medalhao': PEXELS(40646207, 'pexels-photo-40646207/free-photo-of-sizzling-bacon-wrapped-chicken-skewers.jpeg'),
  'espeto-toscana': PEXELS(4055116),
  'espeto-linguica-fina': UNSPLASH('1687814776679-8c81b753f870'),
  'espeto-suino': PEXELS(37924340, 'pexels-photo-37924340/free-photo-of-juicy-grilled-meat-skewers-on-charcoal-grill.jpeg'),
  'espeto-cupim': UNSPLASH('1748864222743-c3f47f0fc19d'),
  'espeto-codeguim': UNSPLASH('1695089028626-454c6abf5aa6'),
  'espeto-coracao': UNSPLASH('1755438538504-97119f066871'),
  'espeto-queijo-coalho': '/compartilhado/img/3irmaos/fotos/espeto-queijo-coalho.jpg',
  'espeto-pao-de-alho': PEXELS(37043987, 'pexels-photo-37043987/free-photo-of-close-up-de-paes-de-alho-recem-assados.jpeg'),
  jantinha: PEXELS(34284708),
  'skol-600': GEN.garrafa, 'antarctica-600': GEN.garrafa, 'amstel-600': GEN.garrafa, 'heineken-600': UNSPLASH('1618885472179-5e474019f2a9'),
  'skol-lata': GEN.lataCerveja, 'antarctica-lata': GEN.lataCerveja, 'michelob-lata': GEN.lataCerveja, 'heineken-ultimate-lata': GEN.lataCerveja,
  'heineken-lata': UNSPLASH('1591025106211-409d7cd59974'),
  'heineken-long-neck': PEXELS(34680305), 'imperio-long-neck': GEN.longNeck, 'amstel-long-neck': GEN.longNeck,
  'skol-romarinho': GEN.longNeck, 'antarctica-romarinho': GEN.longNeck, 'original-romarinho': GEN.longNeck,
  'heineken-zero': UNSPLASH('1776219848224-7aa3dee6b398'), 'amstel-zero': GEN.longNeck,
  'poty-600': GEN.guarana, 'poty-lata': GEN.guarana, 'poty-zero-lata': GEN.guarana,
  'fys-guarana': GEN.guarana, 'fys-laranja-pera': PEXELS(12987269), 'fys-limao': UNSPLASH('1536972990510-2ecb9d60ac4e'),
  'coca-600': GEN.cocaPet, 'coca-1l': GEN.cocaPet, 'coca-2l': GEN.cocaPet,
  'coca-zero-600': GEN.cocaZeroGarrafa, 'coca-zero-1l': GEN.cocaZeroGarrafa, 'coca-zero-2l': GEN.cocaZeroGarrafa, 'coca-zero-lata': GEN.cocaZero, 'coca-zero-cafeina-lata': GEN.cocaZero, 'coca-zero-ks': GEN.cocaZeroGarrafa,
  'coca-ks': PEXELS(27016918), 'coca-lata': PEXELS(4134246),
  agua: GEN.agua, 'agua-gas': GEN.agua,
  'suco-laranja-300': PEXELS(32751740), 'suco-laranja': UNSPLASH('1587015990127-424b954e38b5'),
  'suco-uva': GEN.sucoUva, 'suco-caju': GEN.caju, 'suco-goiaba': UNSPLASH('1658215248706-52550a0b1ef1'),
  'suco-morango': UNSPLASH('1647275485937-e82fb6a7b977'), 'suco-acerola': PEXELS(34303588), 'suco-tamarindo': UNSPLASH('1648071544737-7dc87aa1590a'),
  monster: PEXELS(8130174), tnt: UNSPLASH('1612094485240-e6249b81c0cc'),
  trufa: PEXELS(4115020),
};
const fotoSeTiver = (nome) => (FOTOS_V4[nome] ? [{ src: FOTOS_V4[nome], legenda: '' }] : []);

function montarV4(atual) {
  if ((atual.cargas || []).includes(MARCA_V4) || !(atual.cargas || []).includes(MARCA)) return null;
  const usados = [...(atual.produtos || []), ...((atual.arquivados || {}).produtos || [])].map((p) => Number(p.id) || 0);
  let id = Math.max(3000, ...usados);
  const produtos = [...(atual.produtos || [])];
  const simples = (t) => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  const novo = (cat, nome, preco, fotoNome, desc, extra = {}) => {
    if (produtos.some((p) => simples(p.nome) === simples(nome))) return produtos.find((p) => simples(p.nome) === simples(nome));
    const p = { id: ++id, cat, nome, preco, destaque: false, esgotado: false, desc, ingredientes: [], fotos: fotoSeTiver(fotoNome), adicionaisFora: [], ...extra };
    produtos.push(p);
    return p;
  };
  /* Categorias: Jantinha e Espetos logo depois das Promoções; bebidas e doces no fim */
  let categorias = [...(atual.categorias || [])];
  const tem = (c) => categorias.some((x) => x.id === c.id);
  const depois = categorias.findIndex((c) => c.id === 'promocoes') + 1;
  categorias.splice(depois, 0, ...CATEGORIAS_V4.filter((c) => !tem(c)));
  categorias = [...categorias, ...BEBIDAS_V4.filter((c) => !tem(c))];

  ESPETOS.forEach(([nome, preco, f]) => novo('espetos', nome, preco, f, `${nome.replace(/^Espeto (de )?/, '')} feito na brasa.`.replace(/^./, (c) => c.toUpperCase())));
  JANTINHAS.forEach(([nome, preco, t]) => novo('jantinha', nome, preco, 'jantinha', `Marmita ${t} com arroz branco, feijão tropeiro, mandioca cozida e vinagrete. Com direito a 1 espeto da tabela.`, {
    ingredientes: [...JANTINHA], escolha: { titulo: 'Escolha seu espeto', cat: 'espetos', fora: [] },
  }));
  BEBIDAS.forEach(([cat, nome, preco, f, desc]) => novo(cat, nome, preco, f, desc));

  /* Espetos como adicionais pagos da Jantinha (o restaurante pode mudar em Cardápio › Adicionais) */
  const adicionais = { ...(atual.adicionais || {}) };
  if (!adicionais.jantinha) adicionais.jantinha = ESPETOS.map(([nome, preco, f]) => ({ id: f, nome, preco }));
  BEBIDAS_V4.concat(CATEGORIAS_V4).forEach((c) => { if (!adicionais[c.id]) adicionais[c.id] = c.id === 'jantinha' ? adicionais.jantinha : []; });

  /* Banner da Jantinha na frente da vitrine (se tiver a foto) */
  const l = atual.lanchonete || {};
  const jantinhaM = produtos.find((p) => p.nome === 'Jantinha M');
  const banner = fotoSeTiver('jantinha').length && jantinhaM && !(l.vitrine || []).some((v) => v.produto === jantinhaM.id)
    ? [{ ...fotoSeTiver('jantinha')[0], selo: 'Novidade', titulo: 'Temos Jantinha', texto: 'Marmita M ou G com direito a 1 espeto da tabela', produto: jantinhaM.id }] : [];
  return {
    cardapio: {
      ...atual, categorias, produtos, adicionais,
      lanchonete: { ...l, vitrine: [...banner, ...(l.vitrine || [])] },
      cargas: [...(atual.cargas || []), MARCA_V4],
    },
  };
}


/* ---------- v5 (01/12): foto para todos os itens novos ----------
   Pedido do Miguel: nenhum item novo sem imagem. Põe a foto da lista acima nos produtos da v4 que ainda
   estão sem foto (o que o restaurante já colocou fica). Roda uma vez por banco. */
const MARCA_V5 = 'grupo3irmaos-v5-fotos-novos';
function fotosV5(atual) {
  if ((atual.cargas || []).includes(MARCA_V5) || !(atual.cargas || []).includes(MARCA_V4)) return null;
  const fotoDoNome = Object.fromEntries([
    ...ESPETOS.map(([nome, , f]) => [nome, f]),
    ...JANTINHAS.map(([nome]) => [nome, 'jantinha']),
    ...BEBIDAS.map(([, nome, , f]) => [nome, f]),
  ]);
  const produtos = (atual.produtos || []).map((p) => (!(p.fotos || []).length && fotoDoNome[p.nome] && FOTOS_V4[fotoDoNome[p.nome]]
    ? { ...p, fotos: fotoSeTiver(fotoDoNome[p.nome]) } : p));
  return { cardapio: { ...atual, produtos, cargas: [...(atual.cargas || []), MARCA_V5] } };
}

/* ---------- v6 (01/12): fotos que mostram bem o produto ----------
   Pedido do Miguel: espeto só o espeto (sem prato), bebida vista de lado e combinando com o produto
   (nada de lata vista de cima, Coca Zero vermelha ou caju com laranja) e trufa embrulhada. Troca só a
   foto que ainda é a antiga da v5 (se o restaurante já pôs a dele, fica). Roda uma vez por banco. */
const MARCA_V6 = 'grupo3irmaos-v6-fotos-melhores';
const FOTOS_V5_ANTIGAS = [
  '1629117407975-d3bdfd26aa86', '1766589152317-2bafe6f2923c', '1795704435715-2f28f72223f0', '1587676353811-1708ddf47031',
  '1585620384249-5cf9442c87f3', '1696739696220-8d2e27465662', '1654781639441-8ec50fdf6fd1', '1568657624422-1b8713e79461',
  '1543253687-c931c8e01820', '1705322149807-f5ef99a313f9', '1769433509476-bd68b1229916',
];
function fotosV6(atual) {
  if ((atual.cargas || []).includes(MARCA_V6) || !(atual.cargas || []).includes(MARCA_V4)) return null;
  const fotoDoNome = Object.fromEntries([
    ...ESPETOS.map(([nome, , f]) => [nome, f]),
    ...BEBIDAS.map(([, nome, , f]) => [nome, f]),
  ]);
  const antiga = (p) => (p.fotos || []).length === 1 && FOTOS_V5_ANTIGAS.some((id) => String(p.fotos[0].src || '').includes(id));
  const produtos = (atual.produtos || []).map((p) => (antiga(p) && fotoDoNome[p.nome] && FOTOS_V4[fotoDoNome[p.nome]]
    && FOTOS_V4[fotoDoNome[p.nome]] !== p.fotos[0].src ? { ...p, fotos: fotoSeTiver(fotoDoNome[p.nome]) } : p));
  return { cardapio: { ...atual, produtos, cargas: [...(atual.cargas || []), MARCA_V6] } };
}

/* ---------- v7 (01/12): queijo coalho tostado no palito ----------
   O Miguel mandou a foto certa do espeto de queijo coalho (dourado, no palito); a da v6 era queijo branco cru.
   Guardada na pasta de fotos com mais resolução. Troca só se ainda é uma das fotos antigas. */
const MARCA_V7 = 'grupo3irmaos-v7-queijo-coalho';
function fotosV7(atual) {
  if ((atual.cargas || []).includes(MARCA_V7) || !(atual.cargas || []).includes(MARCA_V4)) return null;
  const antiga = (p) => (p.fotos || []).length === 1 && ['5953719', '1795704435715-2f28f72223f0'].some((id) => String(p.fotos[0].src || '').includes(id));
  const produtos = (atual.produtos || []).map((p) => (p.nome === 'Espeto de Queijo Coalho' && antiga(p) ? { ...p, fotos: fotoSeTiver('espeto-queijo-coalho') } : p));
  return { cardapio: { ...atual, produtos, cargas: [...(atual.cargas || []), MARCA_V7] } };
}

/* ---------- v8 (02/12): bebidas juntas por tamanho ----------
   Pedido do Miguel: menos categorias e menos itens para rolar. Cada bebida/sabor vira UM produto com a
   escolha obrigatória de tamanho, e cada tamanho tem o seu preço (Suco de laranja: 300 ml R$ 8, 900 ml R$ 18,
   1 litro R$ 20). As 11 categorias de bebida viram 6: Cervejas, Cervejas zero álcool, Refrigerantes e água,
   Sucos, Energéticos e Doces.
   Cuidados: o preço de cada tamanho é o que o produto antigo tem AGORA (se o restaurante mudou, vale o dele);
   as fotos também vêm dos produtos antigos; o produto novo fica com o código do primeiro tamanho (avaliações e
   "mais pedidos" continuam) e os outros vão para cardapio.arquivados (nada apagado). Pedidos antigos
   guardam o nome da hora, então continuam certos. Roda uma vez por banco. */
const MARCA_V8 = 'grupo3irmaos-v8-bebidas-por-tamanho';
/* [categoria, nome do produto, descrição, [[nome do produto antigo, tamanho], ...]] (tamanhos do menor para o maior) */
const LATA = 'lata 350 ml';
const GRUPOS_V8 = [
  ['cervejas', 'Skol', MAIORES, [['Skol lata 350 ml', LATA], ['Skol romarinho', 'romarinho'], ['Skol 600 ml', 'garrafa 600 ml']]],
  ['cervejas', 'Antarctica Boa', MAIORES, [['Antarctica Boa lata 350 ml', LATA], ['Antarctica Boa romarinho', 'romarinho'], ['Antarctica Boa 600 ml', 'garrafa 600 ml']]],
  ['cervejas', 'Heineken', MAIORES, [['Heineken lata 350 ml', LATA], ['Heineken long neck', 'long neck'], ['Heineken 600 ml', 'garrafa 600 ml']]],
  ['cervejas', 'Heineken Ultimate', MAIORES, [['Heineken Ultimate lata 350 ml', LATA]]],
  ['cervejas', 'Amstel', MAIORES, [['Amstel 600 ml', 'garrafa 600 ml']]],
  ['cervejas', 'Amstel Ultra', MAIORES, [['Amstel Ultra long neck', 'long neck']]],
  ['cervejas', 'Michelob Ultra', MAIORES, [['Michelob Ultra lata 350 ml', LATA]]],
  ['cervejas', 'Império Ultra', MAIORES, [['Império Ultra long neck', 'long neck']]],
  ['cervejas', 'Original', MAIORES, [['Original romarinho', 'romarinho']]],
  ...['Coca-Cola', 'Coca-Cola Zero'].map((n) => ['refrigerantes', n, '', [[`${n} KS 290 ml`, 'KS 290 ml'], [`${n} lata 350 ml`, LATA], [`${n} 600 ml`, '600 ml'], [`${n} 1 L`, '1 litro'], [`${n} 2 L`, '2 litros']]]),
  ['refrigerantes', 'Coca-Cola Zero Cafeína', '', [['Coca-Cola Zero Cafeína lata 350 ml', LATA]]],
  ['refrigerantes', 'Poty', '', [['Poty lata 350 ml', LATA], ['Poty 600 ml', '600 ml']]],
  ['refrigerantes', 'Poty Zero', '', [['Poty Zero lata 350 ml', LATA]]],
  ['refrigerantes', 'Fys Guaraná', '', [['Fys Guaraná lata 350 ml', LATA]]],
  ['refrigerantes', 'Fys Laranja e Pera', '', [['Fys Laranja e Pera lata 350 ml', LATA]]],
  ['refrigerantes', 'Fys Limão Siciliano', '', [['Fys Limão Siciliano lata 350 ml', LATA]]],
  ...[['laranja', ['300 ml', '900 ml', '1 L']], ['uva', ['300 ml', '900 ml', '1 L']], ['caju', ['300 ml', '900 ml', '1 L']], ['goiaba', ['300 ml']],
    ['morango', ['900 ml', '1 L']], ['acerola', ['900 ml', '1 L']], ['tamarindo', ['1 L']]]
    .map(([fruta, mls]) => ['sucos', `Suco de ${fruta}`, '', mls.map((ml) => [`Suco de ${fruta} ${ml}`, ml === '1 L' ? '1 litro' : ml])]),
];
const CATEGORIAS_V8 = { cervejas: { id: 'cervejas', nome: 'Cervejas', icone: 'cerveja' }, sucos: { id: 'sucos', nome: 'Sucos', icone: 'bebidas' } };
/* Onde cada categoria nova entra (no lugar da primeira antiga) */
const ANTIGAS_V8 = { cervejas: ['cervejas-600', 'cervejas-lata', 'long-neck', 'romarinho'], sucos: ['sucos-300', 'sucos-900', 'sucos-1l'] };

/* Fotos de um produto com tamanhos: [[foto, tamanho], ...] → uma foto de cada, sem repetir. Com mais de uma,
   cada foto ganha na legenda os tamanhos que ela mostra ("900 ml · 1 litro"): o cliente escolhe o tamanho e a
   galeria vai para a foto dele. */
const maiuscula = (t) => t.charAt(0).toUpperCase() + t.slice(1);
function fotosDosTamanhos(pares) {
  const fotos = [];
  pares.forEach(([f, tam]) => {
    if (!f?.src) return;
    const ja = fotos.find((x) => x.src === f.src);
    if (ja) ja.tams.push(tam); else fotos.push({ ...f, tams: [tam] });
  });
  return fotos.map(({ tams, ...f }) => ({ ...f, legenda: fotos.length > 1 ? tams.map(maiuscula).join(' · ') : '' }));
}

function bebidasV8(atual) {
  if ((atual.cargas || []).includes(MARCA_V8) || !(atual.cargas || []).includes(MARCA_V4)) return null;
  let produtos = [...(atual.produtos || [])];
  const arquivar = [];
  const simples = (t) => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
  GRUPOS_V8.forEach(([cat, nome, desc, tamanhos]) => {
    const achados = tamanhos.map(([antigo, tam]) => [produtos.find((p) => simples(p.nome) === simples(antigo)), tam]).filter(([p]) => p);
    if (!achados.length || produtos.some((p) => simples(p.nome) === simples(nome))) return;
    const [primeiro] = achados[0];
    /* Fotos dos tamanhos, sem repetir; com mais de uma, cada foto ganha o nome do tamanho */
    const fotos = fotosDosTamanhos(achados.map(([p, tam]) => [p.fotos?.[0], tam]));
    const novo = {
      ...primeiro, cat, nome, desc,
      tamanhos: achados.map(([p, tam], i) => ({ id: `t${i + 1}`, nome: tam, preco: Number(p.preco) || 0 })),
      preco: Math.min(...achados.map(([p]) => Number(p.preco) || 0)),
      fotos: fotos.slice(0, 8),
      esgotado: achados.every(([p]) => p.esgotado),
      destaque: achados.some(([p]) => p.destaque),
    };
    const ids = new Set(achados.map(([p]) => p.id));
    produtos = produtos.flatMap((p) => (p.id === primeiro.id ? [novo] : ids.has(p.id) ? (arquivar.push(p), []) : [p]));
  });
  /* Ordem dentro de cada categoria: a da lista acima (Skol, Antarctica, Heineken...); o resto (água, por ex.) depois */
  const ordem = (p) => { const i = GRUPOS_V8.findIndex(([c, n]) => c === p.cat && n === p.nome); return i < 0 ? 1000 + produtos.indexOf(p) : i; };
  ['cervejas', 'refrigerantes', 'sucos'].forEach((cat) => {
    const lugares = produtos.map((p, i) => (p.cat === cat ? i : -1)).filter((i) => i >= 0);
    const emOrdem = lugares.map((i) => produtos[i]).sort((x, y) => ordem(x) - ordem(y));
    lugares.forEach((i, k) => { produtos[i] = emOrdem[k]; });
  });
  /* Categorias: Cervejas e Sucos no lugar das antigas; a antiga que ficou vazia sai (vai para os arquivados) */
  let categorias = [...(atual.categorias || [])];
  Object.entries(ANTIGAS_V8).forEach(([nova, antigas]) => {
    if (!categorias.some((c) => c.id === nova) && produtos.some((p) => p.cat === nova)) {
      const lugar = categorias.findIndex((c) => antigas.includes(c.id));
      categorias.splice(lugar < 0 ? categorias.length : lugar, 0, CATEGORIAS_V8[nova]);
    }
  });
  const vazias = categorias.filter((c) => Object.values(ANTIGAS_V8).flat().includes(c.id) && !produtos.some((p) => p.cat === c.id));
  categorias = categorias.filter((c) => !vazias.includes(c));
  const adicionais = { ...(atual.adicionais || {}) };
  Object.keys(CATEGORIAS_V8).forEach((id) => { if (!adicionais[id]) adicionais[id] = []; });
  const arquivados = atual.arquivados || {};
  return {
    cardapio: {
      ...atual, categorias, produtos, adicionais,
      arquivados: { ...arquivados, produtos: [...(arquivados.produtos || []), ...arquivar], categorias: [...(arquivados.categorias || []), ...vazias] },
      cargas: [...(atual.cargas || []), MARCA_V8],
    },
  };
}

/* ---------- v8b (02/12): legenda das fotos que servem a mais de um tamanho ----------
   Na v8, uma foto usada por dois tamanhos (ex.: suco de laranja 900 ml e 1 litro) ficou só com o primeiro na legenda.
   Refaz a legenda com todos os tamanhos daquela foto, olhando as fotos dos produtos antigos (arquivados).
   Só mexe se as legendas ainda são as da v8 (nomes de tamanho). Roda uma vez por banco. */
const MARCA_V8B = 'grupo3irmaos-v8b-legendas-tamanhos';
function legendasV8b(atual) {
  if ((atual.cargas || []).includes(MARCA_V8B) || !(atual.cargas || []).includes(MARCA_V8)) return null;
  const antigos = (atual.arquivados || {}).produtos || [];
  const produtos = (atual.produtos || []).map((p) => {
    const grupo = GRUPOS_V8.find(([c, n]) => c === p.cat && n === p.nome);
    if (!grupo || (p.fotos || []).length < 2 || !Array.isArray(p.tamanhos)) return p;
    const tams = grupo[3].map(([, tam]) => tam);
    if (!p.fotos.every((f) => tams.some((t) => maiuscula(t) === f.legenda))) return p; // o restaurante já mudou
    const pares = grupo[3].map(([antigo, tam]) => {
      const velho = antigos.find((x) => x.nome === antigo);
      return [velho ? velho.fotos?.[0] : p.fotos.find((f) => f.legenda === maiuscula(tam)), tam];
    }).filter(([f, tam]) => f && p.tamanhos.some((t) => t.nome === tam));
    const fotos = fotosDosTamanhos(pares);
    return fotos.length === p.fotos.length ? { ...p, fotos } : p;
  });
  return { cardapio: { ...atual, produtos, cargas: [...(atual.cargas || []), MARCA_V8B] } };
}

module.exports = { MARCA, MARCA_V2, MARCA_V3, MARCA_V4, MARCA_V5, MARCA_V6, MARCA_V7, MARCA_V8, MARCA_V8B, montar, montarV2, montarV4, fotosV5, fotosV6, fotosV7, bebidasV8, legendasV8b, estoqueV3, corrigirRecortes, itens, categorias, adicionais };
