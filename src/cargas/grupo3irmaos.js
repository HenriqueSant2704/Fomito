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

module.exports = { MARCA, MARCA_V2, MARCA_V3, montar, montarV2, estoqueV3, corrigirRecortes, itens, categorias, adicionais };
