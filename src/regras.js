// Regras de negócio que precisam valer no servidor (o navegador não decide preço nem caixa).
const { falhar, arred, numero, texto } = require('./util');
const { tiradosDaObs } = require('../public/compartilhado/js/tirar-da-obs.js');
const promocao = require('../public/compartilhado/js/promocao.js'); // 07/12: o preço promocional (o mesmo arquivo das telas)
const formas = require('./formas'); // Etapa 5 · lote 2: as formas de pagamento vêm do cadastro

/**
 * Adicionais que o cliente pode escolher num produto: os da categoria, menos os que o dono
 * desmarcou neste produto. Igual ao Fomito.adicionaisDo do navegador.
 */
function adicionaisDo(cardapio, p) {
  const fora = p.adicionaisFora || [];
  return (cardapio.adicionais[p.cat] || []).filter((a) => !fora.includes(a.id));
}

/**
 * Escolha incluída no preço (ex.: jantinha com direito a 1 espeto): os produtos da categoria
 * p.escolha.cat, menos os que o dono tirou (p.escolha.fora) e os esgotados. Igual ao Fomito.opcoesEscolha.
 */
function opcoesEscolha(cardapio, p, { cliente = false } = {}) {
  const e = p.escolha;
  if (!e || !e.cat) return [];
  const fora = e.fora || [];
  /* Pedido do cliente (cardápio online e QR da mesa): sem os itens "Somente na loja" (Etapa 3), que ele não vê */
  return cardapio.produtos.filter((x) => x.cat === e.cat && x.id !== p.id && !x.esgotado && !fora.includes(x.id) && !(cliente && soNaLoja(x)));
}

/* Etapa 3 (cardápio), dois campos no produto; campo ausente = comportamento de antes:
     online  (padrão true): aparece no cardápio online e no QR da mesa; false = "Somente na loja"
             (frente de caixa, garçom e Lançar pedido);
     cozinha (padrão true, decisão do dono): "Vai para a cozinha". A frente de caixa não vende esses itens
             direto: eles vêm de um pedido (janela de pedidos) e depois são cobrados em "Contas para receber". */
const soNaLoja = (p) => p?.online === false;
const vaiParaCozinha = (p) => p?.cozinha !== false;

/**
 * Monta um item com o preço do cardápio de agora (o que o cliente mandou só diz o quê e quanto).
 * Guarda o nome e o preço no item: se o produto mudar depois, o pedido antigo continua certo.
 */
/** Máximo de cada adicional num item (ex.: até 10 ovos). Igual ao Fomito.MAX_POR_ADICIONAL do navegador. */
const MAX_POR_ADICIONAL = 10;

/* aceitarEsgotados: produtos que podem passar mesmo esgotados (ao editar um pedido, o que o cliente já tinha pedido)
   aceitarTamanhos: o mesmo para um tamanho em falta (23/12): "id|nome com o tamanho" do que o pedido já tinha
   cliente: pedido do cliente (cardápio online ou QR da mesa), que recusa os itens "Somente na loja" (Etapa 3) */
function montarItem(cardapio, { id, qtd, extras = [], obs = '', sem = [], escolha = null, tam = null }, { aceitarEsgotados = [], aceitarTamanhos = [], cliente = false } = {}) {
  const p = cardapio.produtos.find((x) => x.id === Number(id));
  if (!p) falhar(400, 'Um dos produtos não está mais no cardápio. Atualize a página.');
  if (cliente && soNaLoja(p)) falhar(409, `${p.nome} não está mais disponível no cardápio online. Remova o item da sacola para continuar.`);
  if (p.esgotado && !aceitarEsgotados.includes(p.id)) falhar(409, `${p.nome} acabou de esgotar. Remova o item da sacola para continuar.`);
  const q = Number(qtd);
  if (!Number.isInteger(q) || q < 1 || q > 99) falhar(400, 'Quantidade inválida.');
  const opcoes = adicionaisDo(cardapio, p);
  /* Quantidade de cada adicional (02/12): o código vem repetido, uma vez por unidade (["ovo", "ovo"] = 2 ovos).
     Fica na ordem do cardápio e no máximo MAX_POR_ADICIONAL de cada. */
  const pedidos = (Array.isArray(extras) ? extras : []).reduce((m, e) => ((m[e] = (m[e] || 0) + 1), m), Object.create(null));
  const escolhidos = opcoes.flatMap((a) => Array(Math.min(MAX_POR_ADICIONAL, pedidos[a.id] || 0)).fill(a.id));
  /* Tamanho com preço próprio (ex.: suco 300 ml / 900 ml / 1 litro): obrigatório quando o produto tem;
     o preço do item é o do tamanho e o nome leva o tamanho ("Suco de laranja 300 ml"), para a cozinha e a conta */
  const tamanhos = Array.isArray(p.tamanhos) ? p.tamanhos : [];
  let tamanho = null;
  if (tamanhos.length) {
    const disponiveis = tamanhos.filter((t) => !t.esgotado); // sobrou um só: é ele (igual ao Fomito.tamanhoDo)
    tamanho = tamanhos.find((t) => t.id === String(tam ?? '')) || (tamanhos.length === 1 ? tamanhos[0] : disponiveis.length === 1 ? disponiveis[0] : null);
    if (!tamanho) falhar(400, `${p.nome}: escolha o tamanho.`);
    if (tamanho.esgotado && !aceitarTamanhos.includes(`${p.id}|${p.nome} ${tamanho.nome}`)) falhar(409, `${p.nome} ${tamanho.nome} acabou de esgotar. Remova o item da sacola para continuar.`);
  }
  /* Promoção (07/12): ligada e com preço promocional (no tamanho, quando tem), o item custa o promocional. Os adicionais
     continuam com o preço normal. A tela não manda preço: o que vale é o cardápio de agora, e o item guarda o preço da hora. */
  const promo = promocao.precoPromo(p, tamanho);
  const base = promo ?? (tamanho ? tamanho.preco : p.preco);
  const preco = arred(base + escolhidos.reduce((s, e) => s + opcoes.find((a) => a.id === e).preco, 0));
  /* Ingredientes que o cliente tirou: viram "SEM alface" na observação, que já aparece
     no painel, no garçom, na notinha da cozinha e no acompanhamento */
  const podeTirar = (p.ingredientes || []).filter((x) => !(p.fixos || []).includes(x));
  /* Ajuste 82: quem escreveu "sem cebola" na observação em vez de tocar no ingrediente também tira
     (não sai do estoque e aparece no "Remover" do pedido e da notinha). A observação fica como ele escreveu. */
  const pediu = [...(Array.isArray(sem) ? sem : []), ...tiradosDaObs(obs, podeTirar)];
  const tirados = podeTirar.filter((x) => pediu.includes(x));
  /* Escolha incluída: obrigatória quando o produto tem; vira "INCLUSO Espeto de Frango" na observação,
     logo depois do SEM, para aparecer no painel, no garçom e na notinha da cozinha */
  const podeEscolher = opcoesEscolha(cardapio, p, { cliente });
  let incluso = null;
  if (podeEscolher.length) {
    incluso = podeEscolher.find((x) => x.id === Number(escolha));
    if (!incluso) falhar(400, `${p.nome}: ${String(p.escolha.titulo || 'escolha uma opção').replace(/^./, (c) => c.toLowerCase())}.`);
  }
  const obsFinal = [tirados.map((x) => `SEM ${x.toLowerCase()}`).join(', '), incluso ? `INCLUSO ${incluso.nome}` : '', texto(obs, 140)].filter(Boolean).join(' · ');
  return { id: p.id, qtd: q, extras: escolhidos, obs: obsFinal, ...(tirados.length ? { sem: tirados } : {}), ...(incluso ? { escolha: incluso.id } : {}), ...(tamanho ? { tam: tamanho.id } : {}), preco, nome: tamanho ? `${p.nome} ${tamanho.nome}` : p.nome, ...(promo !== null ? { promo: true } : {}) };
}

/**
 * O item montado no formato dos itens do pedido: [id, qtd, extras, obs, preço, nome, sem, promo].
 * 7ª posição: os ingredientes tirados (null quando não tem e o item vai em promoção). 8ª (07/12): 1 = vendido em
 * promoção, para um relatório no futuro. Sem promoção e sem ingrediente tirado, fica com 6 posições, como antes.
 */
const itemDoPedido = (i) => [i.id, i.qtd, i.extras, i.obs, i.preco, i.nome, ...(i.sem || i.promo ? [i.sem || null] : []), ...(i.promo ? [1] : [])];

/**
 * Editar um pedido já enviado (decisão do Lucas, 07/12, "Mantém o preço do pedido"): os itens que já estavam no pedido e
 * não foram mexidos mantêm o preço com que foram pedidos; só o item novo ou alterado entra com o preço de agora.
 *   originais: os itens GRAVADOS do pedido ([id, qtd, extras, obs, preço, nome, sem, promo]), nunca os da tela;
 *   novos: os itens montados agora (montarItens), com o preço do cardápio de agora.
 * Mesma composição = mesmo produto, nome (que leva o tamanho), adicionais e observação (que leva o SEM e o INCLUSO, ou
 * seja, os ingredientes tirados e a escolha incluída). Até a quantidade original vale o preço original; as unidades a
 * mais viram uma linha separada com o preço de agora. Sem mudança de preço no cardápio, nada muda (nem a divisão).
 */
const chaveDaComposicao = (id, nome, extras, obs) => JSON.stringify([Number(id), String(nome ?? ''), [...(Array.isArray(extras) ? extras : [])].map(String).sort(), String(obs ?? '')]);
function manterPrecosDoPedido(originais, novos) {
  const guardados = new Map(); // composição → [{ preco, qtd, promo }] na ordem do pedido
  for (const o of Array.isArray(originais) ? originais : []) {
    if (!Array.isArray(o) || !(Number(o[1]) > 0) || !Number.isFinite(Number(o[4]))) continue;
    const k = chaveDaComposicao(o[0], o[5], o[2], o[3]);
    if (!guardados.has(k)) guardados.set(k, []);
    guardados.get(k).push({ preco: Number(o[4]), qtd: Number(o[1]), promo: o[7] === 1 });
  }
  const resultado = [];
  for (const item of novos) {
    const partes = [];
    let falta = item.qtd;
    const { promo: _p, ...semMarca } = item;
    for (const g of guardados.get(chaveDaComposicao(item.id, item.nome, item.extras, item.obs)) || []) {
      if (!falta) break;
      if (!g.qtd) continue;
      const q = Math.min(falta, g.qtd);
      g.qtd -= q;
      falta -= q;
      partes.push({ ...semMarca, qtd: q, preco: g.preco, ...(g.promo ? { promo: true } : {}) }); // o preço com que foi pedido
    }
    if (falta) partes.push({ ...item, qtd: falta }); // as unidades a mais (ou a composição nova): o preço de agora
    /* As partes da MESMA linha com o mesmo preço voltam a ser uma: sem mudança de preço no cardápio, o pedido fica como estava */
    for (const p of partes) {
      const igual = partes.indexOf(p) > 0 && resultado.at(-1);
      if (igual && igual.preco === p.preco && !!igual.promo === !!p.promo) igual.qtd += p.qtd;
      else resultado.push(p);
    }
  }
  return resultado;
}

function montarItens(cardapio, itens, opcoes = {}) {
  if (!Array.isArray(itens) || !itens.length) falhar(400, 'Escolha pelo menos um item.');
  if (itens.length > 60) falhar(400, 'O pedido excede o limite permitido. Entre em contato com a loja.');
  return itens.map((i) => montarItem(cardapio, i, opcoes));
}

const somaItens = (itens) => arred(itens.reduce((s, i) => s + i.preco * i.qtd, 0));

/* ---------- Caixa ---------- */
const VENDAS = ['comanda', 'entrega', 'balcao'];

/* A conta do caixa (gaveta, maquininha e bolsas de motoboys e garçons) fica num arquivo só,
   usado aqui e no painel: public/compartilhado/js/contas-caixa.js */
const contasCaixa = require('../public/compartilhado/js/contas-caixa.js');
const resumoCaixa = (caixa) => contasCaixa.resumo(caixa);
/** Bolsas de um tipo: 'motoboy' (padrão) ou 'garcom' */
const bolsasDe = (caixa, tipo = 'motoboy') => { const r = contasCaixa.resumo(caixa); return tipo === 'garcom' ? r.bolsasGarcons : r.bolsas; };
const bolsasMotoboys = (caixa) => bolsasDe(caixa, 'motoboy');

/* As 4 formas de antes da Etapa 5 (o cadastro manda desde o lote 2; ficam para quem ainda lê a lista) */
const FORMAS = ['dinheiro', 'pix', 'credito', 'debito'];

/**
 * Confere um pagamento: forma válida, valor positivo e, no dinheiro,
 * quanto o cliente deu (obrigatório) e o troco calculado aqui.
 * Etapa 5 · lote 2: a forma vem do cadastro (formas.conferirForma). canal: onde está sendo recebido
 * (online, entrega, balcao, mesa...); forma fora do canal = 400. antecipado: pagamento antes da entrega ou da
 * retirada (só nele vale "Pago no app"). c: dentro de uma transação.
 */
/* caixa: o caixa que quem recebeu escolheu (caixas do restaurante, 01/12). Sem ele, o servidor usa o padrão da pessoa. */
/* relancamento (lote 3b): a correção na MESMA forma da venda que já entrou: basta a forma existir e não ser convênio
   (a venda não pode sumir do caixa porque a forma foi desligada depois) */
async function conferirPagamento({ forma, valor, recebido, caixa }, { canal = null, antecipado = false, relancamento = false, c = null } = {}) {
  if (relancamento) {
    const f = await formas.porCodigo(forma, { c });
    if (!f || f.tipo === 'convenio') falhar(400, 'Forma de pagamento inválida.');
  } else await formas.conferirForma(forma, { canal, antecipado, c });
  const v = numero(valor);
  if (!(v > 0)) falhar(400, 'Informe o valor do pagamento.');
  const k = Number(caixa);
  const noCaixa = forma !== 'convenio' && Number.isSafeInteger(k) && k > 0 ? { caixa: k } : {};
  if (forma !== 'dinheiro') return { forma, valor: v, ...noCaixa };
  const deu = numero(recebido);
  if (!(deu >= v)) falhar(400, 'No pagamento em dinheiro, informe o valor entregue pelo cliente (deve cobrir o total).');
  return { forma, valor: v, recebido: deu, troco: arred(deu - v), ...noCaixa };
}

/**
 * Desconto ou valor a mais na hora de receber (item 20 da lista de 30/11).
 * Ex.: o lanche custa R$ 20, o cliente só tem R$ 15, o entregador liga para o dono e ele autoriza.
 * Quem recebe cobra o valor combinado (qualquer forma: dinheiro, Pix ou cartão) e escreve o motivo,
 * que fica no pedido, no caixa e na bolsa de quem recebeu. O pedido continua com o valor original.
 * Sem ajuste, ou com o mesmo valor do pedido: null.
 * Regra do dono (02/12/2026): só o administrador dava desconto ou cobrava a mais.
 * Etapa 4 (lote 3): o administrador sempre, sem teto; o atendente com a permissão "Dar desconto ou acréscimo"
 * (pedidos.desconto), até o teto em % da pessoa ou do perfil; garçom e motoboy nunca (cobram o valor do pedido).
 * O limite de R$ 200 no acréscimo continua para todos.
 */
const MAX_A_MAIS = 200;
/* Etapa 4 (lote 5): o texto fala da permissão (antes: "Só o administrador pode dar desconto…") */
const SO_ADMIN_AJUSTA = 'Seu acesso não permite dar desconto ou cobrar outro valor. Cobre o valor do pedido ou chame quem tem permissão.';
/* quem: o usuário (req.usuario: { perfil, permissoes, teto }) ou, de quem ainda chama com o texto, só o tipo ('admin', 'atendente') */
const quemE = (quem) => (typeof quem === 'string' ? { perfil: quem } : quem || null);
/** Pode dar desconto ou acréscimo? Garçom e motoboy nunca; administrador sempre; os demais pela permissão pedidos.desconto. */
function podeAjustar(quem) {
  const u = quemE(quem);
  if (!u || u.perfil === 'garcom' || u.perfil === 'motoboy') return false;
  return require('./permissoes').pode(u, 'pedidos.desconto');
}
const emReais = (v) => `R$ ${Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const emPercentual = (p) => `${Number(p).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
/** Teto do desconto da pessoa em % (null = sem teto: o administrador, ou quem tem a permissão sem teto definido) */
const tetoDe = (quem) => {
  const u = quemE(quem);
  if (!u || u.perfil === 'admin') return null;
  return u.teto ?? null;
};
/**
 * O desconto (total − cobrado) cabe no teto da pessoa? onde: "neste pedido", "nesta conta", "neste pagamento".
 * Acréscimo não tem teto em % (só o limite de R$ 200, conferido à parte). Passou: 403 com o limite em % e em reais.
 * autorizado (decisão do dono de 07/12, correção de pagamento): o desconto em R$ que quem não tem teto já autorizou nesta
 * venda. O teto da pessoa vale sobre o VALOR JÁ AUTORIZADO (o que sobra depois dele): desconto máximo = autorizado +
 * teto% × (total − autorizado). Ex.: R$ 100 com 30% do administrador (R$ 70) e teto de 10% → até R$ 63.
 */
function conferirTeto(quem, total, cobrado, onde = 'neste pedido', autorizado = 0) {
  const teto = tetoDe(quem);
  if (teto === null) return;
  /* Lote 6c: base que não é número (ex.: um formato novo do serviço da mesa) não pode virar "sem desconto" e passar */
  if (!Number.isFinite(Number(total)) || !Number.isFinite(Number(cobrado))) falhar(400, 'Não foi possível conferir o valor desta venda. Chame o administrador.');
  const desconto = arred(Number(total) - Number(cobrado));
  if (!(desconto > 0.005)) return;
  const jaAutorizado = Number(autorizado) > 0.005 ? arred(Number(autorizado)) : 0;
  const maximo = arred(jaAutorizado + arred(((Number(total) - jaAutorizado) * teto) / 100)); // o mesmo arredondamento do desconto em % (ajustarPedido)
  if (desconto > maximo + 0.005) {
    if (jaAutorizado) falhar(403, `O desconto passa do seu limite de ${emPercentual(teto)} sobre o valor já autorizado (${emReais(arred(Number(total) - jaAutorizado))}): o mínimo a cobrar ${onde} é ${emReais(arred(Number(total) - maximo))}. Chame quem tem permissão.`);
    falhar(403, `O desconto passa do seu limite de ${emPercentual(teto)} (até ${emReais(maximo)} ${onde}). Chame quem tem permissão.`);
  }
}
/** Quem dá o desconto não tem teto (administrador ou perfil sem limite)? Marca o ajuste: é desconto autorizado (07/12). */
const semTetoDe = (quem) => (tetoDe(quem) === null ? { semTeto: true } : {});
/** Limite visível ("Seu limite: até 10% (R$ 4,50)"): null quando não há teto */
const limiteDe = (quem, total) => {
  const teto = tetoDe(quem);
  return teto === null ? null : { teto, maximo: arred((Number(total) * teto) / 100) };
};
function conferirAjuste(total, ajuste, por, quem, onde = 'neste pedido') {
  if (!ajuste || ajuste.cobrado == null || ajuste.cobrado === '') return null;
  const cobrado = numero(ajuste.cobrado);
  if (!(cobrado > 0)) falhar(400, 'Informe o valor cobrado do cliente.');
  if (Math.abs(cobrado - total) < 0.005) return null;
  if (!podeAjustar(quem)) falhar(403, SO_ADMIN_AJUSTA);
  if (cobrado - total > MAX_A_MAIS) falhar(400, `O valor a mais passa de R$ ${MAX_A_MAIS},00. Confira o valor digitado.`);
  conferirTeto(quem, total, cobrado, onde);
  const motivo = texto(ajuste.motivo, 200);
  if (motivo.length < 3) falhar(400, cobrado < total ? 'Informe o motivo do desconto.' : 'Informe o motivo do valor a mais.');
  return { total: arred(total), cobrado, diferenca: arred(cobrado - total), motivo, por, em: Date.now(), ...semTetoDe(quem) };
}

/** O que o movimento do caixa guarda do ajuste (sem repetir quem e quando, que o movimento já tem).
    semTeto (07/12): dado por quem não tem teto; a correção de pagamento conta o teto a mais sobre ele. */
const ajusteDoMovimento = (a) => (a ? { ajuste: { total: a.total, diferenca: a.diferenca, motivo: a.motivo, ...(a.doPedido ? { autorizadoPor: a.por } : {}), ...(a.semTeto ? { semTeto: true } : {}) } } : {});

/* ---------- Frente de caixa (Etapa 3): ganchos da Etapa 5 ----------
   formasDaFrente: as formas que a Frente de caixa aceita. Etapa 5 · lote 2: as do cadastro no canal balcão
   (formas.recebiveisDoCanal) e o convênio (só como forma única, conferido à parte).
   servicoDaMesa: a taxa de serviço da mesa (Etapa 5 · lote 6): { bp, valor (reais), aplicado } da comanda aberta,
   pela configuração da loja (src/servico.js). Desligado (padrão): valor 0. */
const formasDaFrente = async ({ c = null } = {}) => [...(await formas.recebiveisDoCanal('frente', { c })), 'convenio'];
const servicoDaMesa = (comanda) => require('./servico').daComanda(comanda);
/** O valor do serviço nos dois formatos de servicoDaMesa: número (Etapa 4, antes da Etapa 5) ou { bp, valor, aplicado } (Etapa 5). Lote 6c. */
const valorDoServico = (sv) => Number(sv?.valor ?? sv) || 0;

module.exports = { adicionaisDo, opcoesEscolha, soNaLoja, vaiParaCozinha, bolsasMotoboys, bolsasDe, montarItem, montarItens, itemDoPedido, manterPrecosDoPedido, somaItens, resumoCaixa, conferirPagamento, conferirAjuste, ajusteDoMovimento, podeAjustar, conferirTeto, semTetoDe, limiteDe, formasDaFrente, servicoDaMesa, valorDoServico, SO_ADMIN_AJUSTA, MAX_A_MAIS, FORMAS, VENDAS };
