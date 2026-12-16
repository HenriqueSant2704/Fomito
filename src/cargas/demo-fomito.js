/* ==========================================================================
   FOMITO · CARDÁPIO DE DEMONSTRAÇÃO (16/12)
   --------------------------------------------------------------------------
   Só com MODO_DEMO=1 (ambiente para apresentar o sistema a outros restaurantes).
   Pedido do Miguel: a demonstração mostra TUDO o que o sistema tem (bebidas por
   tamanho, item incluso no preço, adicionais, promoção, vitrine, fotos), mas sem
   o nome e os dados do Grupo 3 Irmãos.

   Como funciona: o servidor monta o cardápio completo (as mesmas cargas do 3 Irmãos)
   e, logo depois, esta carga tira tudo que é do cliente: nome, telefone, cidade,
   nomes de pessoas nos lanches e "3 Irmãos" nos combos. Roda uma vez por banco
   (marca MARCA em cardapio.cargas); o que for editado depois no painel fica.
   ========================================================================== */
const MARCA = 'demo-fomito-v1';

const NOME = 'Fomito';
const SLOGAN = 'Lanches, porções e espetos feitos na hora';

/* Nomes de lanche e de combo que têm o nome do cliente ou de pessoas */
const NUMERO = { 1: 'Clássico', 2: 'Especial', 3: 'Duplo', 4: 'Triplo' };
function nomeLimpo(nome) {
  let n = String(nome || '');
  n = n.replace(/^(Chapa|Brasa) Burguer #(\d)\b.*$/, (_, tipo, num) => `${tipo} Burguer ${NUMERO[num] || num}`);
  n = n.replace(/^Caixa 3 Irmãos$/, 'Caixa da Casa');
  n = n.replace(/\s+(dos|do|da)?\s*3 Irmãos/gi, '');
  return n.replace(/\s{2,}/g, ' ').trim();
}

/** Recebe o cardápio e a configuração de agora; devolve { cardapio, config } para gravar, ou null se já rodou */
function montar(atual, config) {
  if ((atual.cargas || []).includes(MARCA)) return null;
  const cardapio = structuredClone(atual);
  const novaConfig = structuredClone(config);

  cardapio.produtos = (cardapio.produtos || []).map((p) => ({ ...p, nome: nomeLimpo(p.nome) }));

  /* Promoção do jeito novo (botão Promoção no produto): o Hambúrguer Caseiro sai da categoria
     "Promoções" gravada e vai para os lanches com preço promocional; a categoria Promoções
     passa a ser a automática do sistema. Também uma bebida com promoção em um tamanho. */
  const caseiro = cardapio.produtos.find((p) => p.nome === 'Hambúrguer Caseiro');
  if (caseiro) Object.assign(caseiro, { cat: 'chapa', preco: 19.99, promo: true, precoPromo: 14.99, desc: 'Pão fofinho, hambúrguer caseiro de 100 g, alface crocante e maionese caseira.' });
  const duplo = cardapio.produtos.find((p) => p.nome === 'Brasa Burguer Duplo');
  if (duplo && Number(duplo.preco) > 5) Object.assign(duplo, { promo: true, precoPromo: Math.round((Number(duplo.preco) - 4) * 100) / 100 });
  const bebida = cardapio.produtos.find((p) => Array.isArray(p.tamanhos) && p.tamanhos.length > 1 && !p.promo);
  if (bebida) {
    const maior = bebida.tamanhos[bebida.tamanhos.length - 1];
    if (Number(maior.preco) > 2) { bebida.promo = true; maior.precoPromo = Math.round((Number(maior.preco) - 1) * 100) / 100; }
  }
  if (!cardapio.produtos.some((p) => p.cat === 'promocoes')) cardapio.categorias = (cardapio.categorias || []).filter((c) => c.id !== 'promocoes');

  const l = cardapio.lanchonete || {};
  cardapio.lanchonete = {
    ...l,
    nome: NOME,
    slogan: SLOGAN,
    telefone: '(11) 99999-0000',
    cidade: 'São Paulo/SP',
    endereco: 'Av. Brasil, 1500, Centro',
    vitrine: (l.vitrine || []).map((v) => ({ ...v, titulo: nomeLimpo(v.titulo), selo: v.produto === caseiro?.id ? 'Promoção · R$ 14,99' : v.selo })),
  };
  novaConfig.marca = { ...(novaConfig.marca || {}), nome: NOME, slogan: SLOGAN };
  cardapio.cargas = [...(cardapio.cargas || []), MARCA];
  return { cardapio, config: novaConfig };
}

module.exports = { MARCA, montar, nomeLimpo };
