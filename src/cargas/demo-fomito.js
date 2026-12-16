/* ==========================================================================
   FOMITO · CARDÁPIO DE DEMONSTRAÇÃO (16/12)
   --------------------------------------------------------------------------
   Só com MODO_DEMO=1 (ambiente para apresentar o sistema a outros restaurantes).
   Pedido do Miguel: a demonstração mostra TUDO o que o sistema tem (tamanhos com
   preço próprio, item incluso no preço, adicionais, promoção, vitrine, fotos), com
   nomes e fotos próprios, sem nada de cliente nenhum (nome, logo, produtos, fotos).

   Roda uma vez por banco (marca MARCA em cardapio.cargas). O que existia antes vai
   para cardapio.arquivados (nada é apagado); o que for editado depois no painel fica.
   Fotos: banco livre Unsplash (uso comercial liberado), servidas direto de lá.
   ========================================================================== */
const MARCA = 'demo-fomito-v2';
const NOME = 'Fomito';
const SLOGAN = 'Lanches, pizzas e porções feitos na hora';

const foto = (id, legenda = '') => ({ src: `https://images.unsplash.com/photo-${id}?auto=format&fit=crop&w=900&h=675&q=80`, legenda });
const F = {
  xburguer: '1572802419224-296b0aeee0d9', xsalada: '1586190848861-99aa4a171e90', xbacon: '1596662951482-0c4ba74a6df6',
  duplo: '1550547660-d9450f859349', monstro: '1607013251379-e6eecfffe234', misto: '1528735602780-2552fd46c7af',
  combo1: '1551782450-a2132b4ba21d', combo2: '1561758033-d89a9ad46330', combo3: '1594212699903-ec8a3eca50f5',
  hotdog: '1612392062631-94dd858cba88', hotdogCompleto: '1619740455993-9e612b1af08a',
  pizzaCalabresa: '1513104890138-7c749659a591', pizzaPortuguesa: '1565299624946-b28f40a0ae38', pizzaMargherita: '1574071318508-1cdbab80d002',
  batata: '1630384060421-cb20d0e0649d', batataCheddar: '1573080496219-bb080dd4f877', batataPorcao: '1576107232684-1279f390859f',
  aneis: '1639024471283-03518883512d', empanado: '1562967914-608f82629710', asinhas: '1567620832903-9fc6debc209f',
  frango: '1626645738196-c2a7c87a8f58', costela: '1529193591184-b1d58069ecdd', espetinho: '1603360946369-dc9bb6258143',
  salada: '1512621776951-a57141f2eefd', bowl: '1546069901-ba9599a7e63c',
  coca: '1554866585-cd94860890b7', cocas: '1622483767028-3f66f32aef97', laranja: '1600271886742-f049cd451bba', limonada: '1613478223719-2ab802602423',
  agua: '1548839140-29a749e1cf4d', chopp: '1535958636474-b021ee887b13', cerveja: '1608270586620-248524c67de9',
  oreo: '1572490122747-3968b75cc699', morango: '1579954115545-a95591f28bfc', brownie: '1606313564200-e75d5e30476c', asinhas2: '1608039755401-742074f0548d',
};

const categorias = [
  { id: 'lanches', nome: 'Lanches', icone: 'lanches' },
  { id: 'combos', nome: 'Combos', icone: 'combo' },
  { id: 'hotdog', nome: 'Cachorro-quente', icone: 'hotdog' },
  { id: 'pizzas', nome: 'Pizzas', icone: 'pizza' },
  { id: 'porcoes', nome: 'Porções', icone: 'porcoes' },
  { id: 'saudaveis', nome: 'Saladas e bowls', icone: 'saudavel' },
  { id: 'bebidas', nome: 'Bebidas', icone: 'bebidas' },
  { id: 'sobremesas', nome: 'Sobremesas', icone: 'sobremesa' },
];

const extrasLanche = [
  { id: 'ovo', nome: 'Ovo', preco: 3 }, { id: 'bacon', nome: 'Bacon', preco: 5 }, { id: 'cheddar', nome: 'Cheddar', preco: 4 },
  { id: 'catupiry', nome: 'Catupiry', preco: 4 }, { id: 'cebola-caramelizada', nome: 'Cebola caramelizada', preco: 4 },
  { id: 'hamburguer', nome: 'Hambúrguer extra', preco: 8 },
];
const adicionais = {
  lanches: extrasLanche, combos: extrasLanche,
  hotdog: [{ id: 'salsicha', nome: 'Salsicha extra', preco: 4 }, { id: 'cheddar', nome: 'Cheddar', preco: 4 }, { id: 'bacon', nome: 'Bacon', preco: 5 }],
  pizzas: [{ id: 'borda-catupiry', nome: 'Borda de catupiry', preco: 10 }, { id: 'borda-cheddar', nome: 'Borda de cheddar', preco: 10 }],
  porcoes: [{ id: 'cheddar', nome: 'Cheddar', preco: 5 }, { id: 'bacon', nome: 'Bacon', preco: 6 }, { id: 'molho', nome: 'Molho extra', preco: 3 }],
  saudaveis: [{ id: 'frango', nome: 'Frango grelhado', preco: 7 }, { id: 'ovo', nome: 'Ovo cozido', preco: 3 }],
  bebidas: [], sobremesas: [{ id: 'chantilly', nome: 'Chantilly', preco: 3 }, { id: 'sorvete', nome: 'Bola de sorvete', preco: 6 }],
};

const tam = (...lista) => lista.map(([nome, preco, precoPromo], i) => ({ id: `t${i + 1}`, nome, preco, ...(precoPromo ? { precoPromo } : {}) }));

/* [categoria, nome, preço, ingredientes, fotos, extras] — extras: destaque, tamanhos, promo, escolha */
const itens = [
  ['lanches', 'X-Burguer', 22, ['Pão brioche', 'Hambúrguer 150 g', 'Queijo', 'Maionese da casa'], [foto(F.xburguer)], { destaque: true }],
  ['lanches', 'X-Salada', 24, ['Pão brioche', 'Hambúrguer 150 g', 'Queijo', 'Alface', 'Tomate', 'Maionese da casa'], [foto(F.xsalada)]],
  ['lanches', 'X-Bacon', 27, ['Pão brioche', 'Hambúrguer 150 g', 'Queijo', 'Bacon crocante', 'Maionese da casa'], [foto(F.xbacon)]],
  ['lanches', 'X-Duplo Smash', 32, ['Pão brioche', '2 hambúrgueres smash', 'Queijo cheddar', 'Cebola', 'Picles'], [foto(F.duplo)], { destaque: true }],
  ['lanches', 'X-Monstro', 38, ['Pão brioche', '2 hambúrgueres 150 g', 'Queijo', 'Bacon', 'Ovo', 'Alface', 'Tomate'], [foto(F.monstro)], { promo: true, precoPromo: 34.9 }],
  ['lanches', 'Misto quente', 12, ['Pão de forma', 'Presunto', 'Queijo'], [foto(F.misto)]],
  ['combos', 'Combo X-Burguer', 34, ['X-Burguer', 'Batata frita pequena', 'Bebida à escolha'], [foto(F.combo1)], { escolha: true, destaque: true }],
  ['combos', 'Combo X-Bacon', 39, ['X-Bacon', 'Batata frita pequena', 'Bebida à escolha'], [foto(F.combo2)], { escolha: true }],
  ['combos', 'Combo Clássico', 36, ['X-Salada', 'Batata frita pequena', 'Bebida à escolha'], [foto(F.combo3)], { escolha: true }],
  ['hotdog', 'Cachorro-quente simples', 14, ['Pão', 'Salsicha', 'Molho de tomate', 'Batata palha'], [foto(F.hotdog)]],
  ['hotdog', 'Cachorro-quente completo', 20, ['Pão', '2 salsichas', 'Molho de tomate', 'Milho', 'Ervilha', 'Purê', 'Batata palha'], [foto(F.hotdogCompleto)]],
  ['pizzas', 'Pizza de calabresa', 35, ['Molho de tomate', 'Mussarela', 'Calabresa', 'Cebola', 'Orégano'], [foto(F.pizzaCalabresa)], { tamanhos: tam(['broto', 35], ['média', 48], ['grande', 60]), destaque: true }],
  ['pizzas', 'Pizza margherita', 35, ['Molho de tomate', 'Mussarela', 'Tomate', 'Manjericão'], [foto(F.pizzaMargherita)], { tamanhos: tam(['broto', 35], ['média', 48], ['grande', 60]) }],
  ['pizzas', 'Pizza portuguesa', 38, ['Molho de tomate', 'Mussarela', 'Presunto', 'Ovo', 'Cebola', 'Azeitona'], [foto(F.pizzaPortuguesa)], { tamanhos: tam(['broto', 38], ['média', 52], ['grande', 65]) }],
  ['porcoes', 'Batata frita', 18, ['Batata frita crocante', 'Sal'], [foto(F.batataPorcao), foto(F.batata)], { tamanhos: tam(['pequena', 18], ['média', 26], ['grande', 34]), destaque: true }],
  ['porcoes', 'Batata com cheddar e bacon', 24, ['Batata frita', 'Cheddar cremoso', 'Bacon'], [foto(F.batataCheddar)], { tamanhos: tam(['pequena', 24], ['grande', 38]) }],
  ['porcoes', 'Anéis de cebola', 24, ['Anéis de cebola empanados', 'Molho da casa'], [foto(F.aneis)]],
  ['porcoes', 'Frango empanado', 32, ['Tirinhas de frango empanadas', 'Molho da casa'], [foto(F.empanado)]],
  ['porcoes', 'Asinhas de frango', 36, ['Asinhas temperadas', 'Molho barbecue'], [foto(F.asinhas), foto(F.asinhas2)]],
  ['porcoes', 'Frango frito crocante', 39, ['Coxas e sobrecoxas empanadas', 'Molho da casa'], [foto(F.frango)]],
  ['porcoes', 'Costela no barbecue', 69, ['Costela suína assada', 'Molho barbecue'], [foto(F.costela)]],
  ['porcoes', 'Espetinho misto', 12, ['Carne', 'Frango', 'Pimentão', 'Cebola'], [foto(F.espetinho)]],
  ['saudaveis', 'Salada da casa', 22, ['Folhas verdes', 'Tomate', 'Abacate', 'Grão-de-bico', 'Molho de limão'], [foto(F.salada)]],
  ['saudaveis', 'Bowl de frango', 29, ['Arroz', 'Frango grelhado', 'Legumes', 'Folhas verdes'], [foto(F.bowl)]],
  ['bebidas', 'Coca-Cola', 6, [], [foto(F.coca, 'Lata 350 ml'), foto(F.cocas, '600 ml e 2 litros')], { tamanhos: tam(['lata 350 ml', 6], ['600 ml', 8], ['2 litros', 14]) }],
  ['bebidas', 'Suco de laranja natural', 8, [], [foto(F.laranja)], { tamanhos: tam(['300 ml', 8], ['500 ml', 11]) }],
  ['bebidas', 'Limonada', 8, [], [foto(F.limonada)], { tamanhos: tam(['300 ml', 8], ['500 ml', 11]) }],
  ['bebidas', 'Água mineral', 4, [], [foto(F.agua)], { tamanhos: tam(['sem gás 500 ml', 4], ['com gás 500 ml', 5]) }],
  ['bebidas', 'Chopp', 9, [], [foto(F.chopp)], { tamanhos: tam(['300 ml', 9], ['500 ml', 13, 11]), promo: true, adulto: true }],
  ['bebidas', 'Cerveja long neck', 10, [], [foto(F.cerveja)], { adulto: true }],
  ['sobremesas', 'Milkshake de Oreo', 16, ['Sorvete de creme', 'Biscoito Oreo', 'Chantilly'], [foto(F.oreo)], { tamanhos: tam(['300 ml', 16], ['500 ml', 21, 19]), promo: true, destaque: true }],
  ['sobremesas', 'Milkshake de morango', 15, ['Sorvete de morango', 'Chantilly'], [foto(F.morango)], { tamanhos: tam(['300 ml', 15], ['500 ml', 20]) }],
  ['sobremesas', 'Brownie', 12, ['Brownie de chocolate', 'Calda de chocolate'], [foto(F.brownie)]],
];

const frase = (l) => (l.length ? `${l.slice(0, -1).join(', ')}${l.length > 1 ? ' e ' : ''}${l[l.length - 1]}`.replace(/^./, (c) => c.toUpperCase()) + '.' : '');

/** Recebe o cardápio e a configuração de agora; devolve { cardapio, config } para gravar, ou null se já rodou */
function montar(atual, config) {
  if ((atual.cargas || []).includes(MARCA)) return null;
  const usados = [...(atual.produtos || []), ...((atual.arquivados || {}).produtos || [])].map((p) => Number(p.id) || 0);
  let id = Math.max(5000, ...usados);
  const produtos = itens.map(([cat, nome, preco, ingredientes, fotos, x = {}]) => ({
    id: ++id, cat, nome, preco, destaque: !!x.destaque, esgotado: false,
    desc: x.adulto ? 'Venda proibida para menores de 18 anos.' : frase(ingredientes.map((i) => i.toLowerCase())),
    ingredientes,
    ficha: ingredientes.map((rotulo) => ({ item: null, qtd: null, rotulo, mostra: true, tira: true })),
    fotos, adicionaisFora: [],
    ...(x.tamanhos ? { tamanhos: x.tamanhos } : {}),
    ...(x.promo ? { promo: true } : {}),
    ...(x.precoPromo ? { precoPromo: x.precoPromo } : {}),
  }));
  /* Item incluso no preço: os combos deixam o cliente escolher 1 bebida sem pagar a mais (sem as alcoólicas) */
  const semAlcool = produtos.filter((p) => p.cat === 'bebidas' && /Chopp|Cerveja/.test(p.nome)).map((p) => p.id);
  for (const p of produtos) if (itens.find((i) => i[1] === p.nome)[5]?.escolha) p.escolha = { titulo: 'Escolha sua bebida', cat: 'bebidas', fora: semAlcool };
  const porNome = (n) => produtos.find((p) => p.nome === n)?.id;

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
      nome: NOME, slogan: SLOGAN,
      telefone: '(11) 99999-0000', cidade: 'São Paulo/SP', endereco: 'Av. Brasil, 1500, Centro',
      vitrine: [
        { src: foto(F.monstro).src, selo: 'Promoção · R$ 34,90', titulo: 'X-Monstro', texto: 'Dois hambúrgueres, bacon, ovo e salada', legenda: '', produto: porNome('X-Monstro') },
        { src: foto(F.combo1).src, selo: 'Bebida inclusa', titulo: 'Combos', texto: 'Lanche + batata + a bebida que você escolher', legenda: '', produto: porNome('Combo X-Burguer') },
        { src: foto(F.pizzaCalabresa).src, selo: 'Novidade', titulo: 'Pizzas', texto: 'Broto, média ou grande', legenda: '', produto: porNome('Pizza de calabresa') },
        { src: foto(F.oreo).src, titulo: 'Milkshake de Oreo', texto: 'O de 500 ml está em promoção', legenda: '', produto: porNome('Milkshake de Oreo') },
      ],
    },
    cargas: [...(atual.cargas || []), MARCA],
  };
  const novaConfig = structuredClone(config);
  novaConfig.marca = { ...(novaConfig.marca || {}), nome: NOME, slogan: SLOGAN, logo: '' };
  return { cardapio, config: novaConfig };
}

module.exports = { MARCA, montar };
