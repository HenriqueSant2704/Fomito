// ESTOQUE (ajuste 80): itens, baixa automática pela ficha técnica, compras (manual ou XML da nota),
// fornecedores, contagem opcional e relatório.
//
// Como a baixa funciona:
//   • Cada produto do cardápio tem a FICHA TÉCNICA: linhas { item, qtd, rotulo, mostra, tira }.
//     item = id do item do estoque, qtd = quanto vai em UMA unidade do produto (g, ml ou un do item).
//   • Quando o pedido vai para o PREPARO (aceitar no painel, ou a rodada da mesa), sai do estoque
//     tudo que a ficha diz, vezes a quantidade pedida, mais os adicionais escolhidos.
//     O ingrediente que o cliente TIROU (ex.: "sem cebola") não sai.
//   • Se o pedido for cancelado antes de sair da cozinha para o cliente (em preparo ou pronto),
//     os ingredientes voltam. Depois de entregue ou servido, não voltam.
//   • O estoque NUNCA bloqueia uma venda: pode ficar negativo, e o painel avisa.
// Tudo roda dentro da transação do pedido (c = cliente da transação), para baixa e pedido
// gravarem juntos. Os itens são travados sempre na mesma ordem (id crescente).
const db = require('./db');
const { falhar, texto, arred } = require('./util');
const U = require('../public/compartilhado/js/estoque-unidades.js');

const q3 = U.arred3;
/* Números do estoque com 3 casas (ex.: 0,125 kg); "1.250,5" ou "1250.5" */
const numero = (v) => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  const t = String(v ?? '').trim();
  const n = parseFloat(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : NaN;
};
/* Só os dígitos (CNPJ tem 14: não dá para usar o soDigitos do telefone, que corta em 11) */
const soDigitos = (t) => String(t || '').replace(/\D/g, '');
const UNIDADES = ['g', 'ml', 'un'];

/* ==========================================================================
   Formatos para as telas
   ========================================================================== */
const itemDaLinha = (r) => ({
  id: r.id, nome: r.nome, unidade: r.unidade, tipo: r.tipo,
  atual: Number(r.atual), minimo: Number(r.minimo), custo: Number(r.custo),
  precoVenda: r.preco_venda == null ? null : Number(r.preco_venda),
  situacao: U.situacao({ atual: Number(r.atual), minimo: Number(r.minimo), movimentou: r.movimentou }),
  vinculos: (r.codigos || []).length,
});

async function listarItens(c = db) {
  const { rows } = await c.query('SELECT i.*, EXISTS (SELECT 1 FROM estoque_movimentos m WHERE m.item = i.id) AS movimentou FROM estoque_itens i WHERE ativo ORDER BY lower(nome)');
  return rows.map(itemDaLinha);
}

/* ==========================================================================
   Quanto cada item do pedido consome
   ========================================================================== */

/** Item de pedido (lista [id, qtd, extras, obs, preco, nome, sem]) ou da mesa ({ id, qtd, extras, sem }) */
const normalizar = (i) => (Array.isArray(i)
  ? { id: Number(i[0]), qtd: Number(i[1]) || 1, extras: i[2] || [], sem: i[6] || [] }
  : { id: Number(i.id), qtd: Number(i.qtd) || 1, extras: i.extras || [], sem: i.sem || [] });

/**
 * O que UMA unidade do item consome: [[idDoEstoque, qtd], ...].
 * Usa a ficha de agora (o pedido guarda o resultado, então mudar a ficha depois não mexe nele).
 */
function consumoPorUnidade(cardapio, itemPedido) {
  const i = normalizar(itemPedido);
  const p = cardapio.produtos.find((x) => x.id === i.id);
  if (!p) return [];
  const soma = {};
  const por = (id, qtd) => { if (id && qtd > 0) soma[id] = q3((soma[id] || 0) + qtd); };
  for (const l of p.ficha || []) {
    if (l.tira !== false && l.rotulo && i.sem.includes(l.rotulo)) continue; // o cliente tirou
    por(l.item, Number(l.qtd));
  }
  const adicionais = cardapio.adicionais?.[p.cat] || [];
  for (const id of i.extras) {
    const a = adicionais.find((x) => x.id === id);
    if (a) por(a.item, Number(a.qtd));
  }
  return Object.entries(soma).map(([id, qtd]) => [Number(id), qtd]);
}

/** Junta [[id, qtd]] repetidos (soma) */
function juntar(lista) {
  const soma = {};
  for (const [id, qtd] of lista) soma[id] = q3((soma[id] || 0) + qtd);
  return Object.entries(soma).map(([id, qtd]) => [Number(id), qtd]).filter(([, qtd]) => qtd !== 0);
}

/* ==========================================================================
   Entradas e saídas (sempre dentro de uma transação)
   ========================================================================== */

/**
 * Aplica [[id, qtd]] no estoque (qtd positivo entra, negativo sai) e registra cada movimento.
 * Item que foi excluído do estoque é ignorado (o pedido nunca trava por causa do estoque).
 */
async function aplicar(c, lista, { tipo, ref = '', origem = {}, por = '', custo = null }) {
  const feitos = [];
  for (const [id, qtd] of juntar(lista).sort((a, b) => a[0] - b[0])) {
    const { rows } = await c.query('UPDATE estoque_itens SET atual = atual + $2 WHERE id = $1 RETURNING atual, custo', [id, qtd]);
    if (!rows[0]) continue;
    await c.query('INSERT INTO estoque_movimentos (item, tipo, qtd, saldo, custo, ref, origem, por) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
      [id, tipo, qtd, rows[0].atual, custo ?? rows[0].custo, texto(ref, 120), origem, por || null]);
    feitos.push([id, qtd]);
  }
  return feitos;
}

/** Pedido de entrega/balcão entrou no preparo: tira do estoque. Devolve o que saiu (fica no pedido). */
async function baixarPedido(c, cardapio, pedido, por) {
  const consumo = juntar(pedido.itens.flatMap((i) => consumoPorUnidade(cardapio, i).map(([id, q]) => [id, q3(q * normalizar(i).qtd)])));
  if (!consumo.length) return null;
  const feitos = await aplicar(c, consumo.map(([id, q]) => [id, -q]), { tipo: 'baixa', ref: `Pedido #${pedido.num}`, origem: { pedido: pedido.num }, por });
  return { baixado: feitos.map(([id, q]) => [id, -q]), em: Date.now() };
}

/** Pedido cancelado ainda na cozinha: devolve o que tinha saído */
async function devolverPedido(c, pedido, por) {
  const e = pedido.estoque;
  if (!e?.baixado?.length || e.devolvidoEm) return e || null;
  await aplicar(c, e.baixado, { tipo: 'devolucao', ref: `Pedido #${pedido.num} cancelado`, origem: { pedido: pedido.num }, por });
  return { ...e, devolvidoEm: Date.now() };
}

/**
 * Rodada da mesa entrou no preparo: cada item guarda o que UMA unidade dele consumiu (item.estoque),
 * para devolver certo se tirarem só parte da quantidade depois.
 */
async function baixarRodada(c, cardapio, mesa, rodada, por) {
  const total = [];
  for (const item of rodada.itens) {
    const porUnidade = consumoPorUnidade(cardapio, item);
    if (!porUnidade.length) continue;
    item.estoque = porUnidade;
    total.push(...porUnidade.map(([id, q]) => [id, q3(-q * item.qtd)]));
  }
  if (total.length) await aplicar(c, total, { tipo: 'baixa', ref: `Mesa ${String(mesa).padStart(2, '0')}`, origem: { mesa }, por });
}

/** Itens tirados da mesa (ou pedido/comanda cancelados): volta o que saiu, se ainda estava na cozinha */
async function devolverDaMesa(c, mesa, tirados, por) {
  const lista = tirados
    .filter((t) => ['preparo', 'pronto'].includes(t.statusRodada) && Array.isArray(t.item.estoque))
    .flatMap((t) => t.item.estoque.map(([id, q]) => [id, q3(q * t.item.qtd)]));
  if (lista.length) await aplicar(c, lista, { tipo: 'devolucao', ref: `Mesa ${String(mesa).padStart(2, '0')} · tirado da conta`, origem: { mesa }, por });
}

/* ==========================================================================
   Itens do estoque
   ========================================================================== */
function lerItem(d = {}, atual = null) {
  const nome = texto(d.nome ?? atual?.nome, 60);
  if (nome.length < 2) falhar(400, 'Informe o nome do item.');
  const unidade = d.unidade ?? atual?.unidade;
  if (!UNIDADES.includes(unidade)) falhar(400, 'Escolha a unidade: gramas, mililitros ou unidades.');
  const tipo = ['revenda', 'uso'].includes(d.tipo ?? atual?.tipo) ? (d.tipo ?? atual?.tipo) : 'ingrediente';
  const minimo = d.minimo == null ? Number(atual?.minimo || 0) : numero(d.minimo);
  if (!(minimo >= 0)) falhar(400, 'Estoque mínimo inválido.');
  let precoVenda = d.precoVenda === undefined ? (atual?.preco_venda ?? null) : (d.precoVenda === null || d.precoVenda === '' ? null : numero(d.precoVenda));
  if (precoVenda != null && !(precoVenda >= 0)) falhar(400, 'Preço de venda inválido.');
  if (tipo !== 'revenda') precoVenda = null;
  return { nome, unidade, tipo, minimo: q3(minimo), precoVenda };
}

async function criarItem(d, por, c = db) {
  const it = lerItem(d);
  const inicial = d.atual == null || d.atual === '' ? 0 : numero(d.atual);
  if (!(inicial >= 0)) falhar(400, 'Quantidade inicial inválida.');
  const custo = d.custo == null || d.custo === '' ? 0 : numero(d.custo);
  try {
    const { rows } = await c.query('INSERT INTO estoque_itens (nome, unidade, tipo, minimo, preco_venda, custo) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *',
      [it.nome, it.unidade, it.tipo, it.minimo, it.precoVenda, custo >= 0 ? custo : 0]);
    if (inicial > 0) await aplicar(c, [[rows[0].id, q3(inicial)]], { tipo: 'entrada', ref: 'Estoque inicial', por });
    const { rows: fim } = await c.query('SELECT * FROM estoque_itens WHERE id = $1', [rows[0].id]);
    return itemDaLinha(fim[0]);
  } catch (err) {
    if (err.code === '23505') falhar(409, `Já existe um item chamado "${it.nome}" no estoque.`);
    throw err;
  }
}

async function editarItem(id, d) {
  const { rows: [atual] } = await db.query('SELECT * FROM estoque_itens WHERE id = $1 AND ativo', [Number(id)]);
  if (!atual) falhar(404, 'Item não encontrado no estoque.');
  const it = lerItem(d, atual);
  /* Trocar a unidade depois de ter movimento mudaria o sentido de tudo que já entrou e saiu */
  if (it.unidade !== atual.unidade) {
    const { rows } = await db.query('SELECT 1 FROM estoque_movimentos WHERE item = $1 LIMIT 1', [atual.id]);
    if (rows[0]) falhar(409, 'Este item já tem entradas e saídas, por isso a unidade não pode ser alterada. Se necessário, crie um item novo.');
  }
  try {
    const { rows } = await db.query('UPDATE estoque_itens SET nome = $2, unidade = $3, tipo = $4, minimo = $5, preco_venda = $6 WHERE id = $1 RETURNING *',
      [atual.id, it.nome, it.unidade, it.tipo, it.minimo, it.precoVenda]);
    return itemDaLinha(rows[0]);
  } catch (err) {
    if (err.code === '23505') falhar(409, `Já existe um item chamado "${it.nome}" no estoque.`);
    throw err;
  }
}

/** Excluir = deixar de usar (o histórico continua). Não deixa se ainda está numa ficha técnica ou adicional. */
async function excluirItem(id, cardapio) {
  const n = Number(id);
  const usos = [
    ...cardapio.produtos.filter((p) => (p.ficha || []).some((l) => l.item === n)).map((p) => p.nome),
    ...Object.values(cardapio.adicionais || {}).flat().filter((a) => a.item === n).map((a) => `adicional ${a.nome}`),
  ];
  if (usos.length) falhar(409, `Esse item está em ${[...new Set(usos)].slice(0, 3).join(', ')}${usos.length > 3 ? '...' : ''}. Remova-o de lá antes de excluir.`);
  const { rowCount } = await db.query('UPDATE estoque_itens SET ativo = false WHERE id = $1 AND ativo', [n]);
  if (!rowCount) falhar(404, 'Item não encontrado no estoque.');
}

/** Entrada ou saída manual (ex.: quebrou, venceu, levou para casa, achou mais uma caixa) */
const AJUSTES = { entrada: 1, saida: -1, perda: -1 };
async function ajustar(id, { tipo, qtd, motivo }, por) {
  if (!AJUSTES[tipo]) falhar(400, 'Escolha entrada, saída ou perda.');
  const v = numero(qtd);
  if (!(v > 0)) falhar(400, 'Informe a quantidade.');
  /* Saída = pegou para usar (embalagem, óleo, ketchup): o motivo é opcional */
  const porque = texto(motivo, 120) || (tipo === 'saida' ? 'Uso na cozinha' : '');
  if (!porque) falhar(400, 'Informe o motivo.');
  return db.tx(async (c) => {
    const feitos = await aplicar(c, [[Number(id), q3(v * AJUSTES[tipo])]], { tipo, ref: porque, por });
    if (!feitos.length) falhar(404, 'Item não encontrado no estoque.');
    const { rows } = await c.query('SELECT * FROM estoque_itens WHERE id = $1', [Number(id)]);
    return itemDaLinha(rows[0]);
  });
}

/**
 * Contagem (opcional, ex.: no fechamento): a pessoa diz quanto tem de cada item que contou.
 * A diferença para o que o sistema achava vira um movimento "contagem" (falta = perda, sobra = entrada).
 */
async function contar({ itens, obs }, por) {
  if (!Array.isArray(itens) || !itens.length) falhar(400, 'Informe a contagem de pelo menos um item.');
  return db.tx(async (c) => {
    const resultado = [];
    const lista = itens.map((x) => ({ id: Number(x.item), contado: numero(x.contado) })).filter((x) => x.contado >= 0).sort((a, b) => a.id - b.id);
    for (const x of lista) {
      const { rows: [it] } = await c.query('SELECT * FROM estoque_itens WHERE id = $1 AND ativo FOR UPDATE', [x.id]);
      if (!it) continue;
      const dif = q3(x.contado - Number(it.atual));
      resultado.push({ id: it.id, nome: it.nome, unidade: it.unidade, antes: Number(it.atual), contado: q3(x.contado), diferenca: dif });
      if (dif !== 0) await aplicar(c, [[it.id, dif]], { tipo: 'contagem', ref: texto(obs, 80) || (dif < 0 ? 'Contagem: faltou' : 'Contagem: sobrou'), por });
    }
    return { itens: resultado, em: Date.now() };
  });
}

/* ==========================================================================
   Fornecedores
   ========================================================================== */
const fornecedorDaLinha = (r) => ({ id: r.id, nome: r.nome, fantasia: r.fantasia, cnpj: r.cnpj || '', telefone: r.telefone, email: r.email, endereco: r.endereco, obs: r.obs });

function lerFornecedor(d = {}) {
  const nome = texto(d.nome, 100);
  if (nome.length < 2) falhar(400, 'Informe o nome do fornecedor.');
  const cnpj = soDigitos(d.cnpj);
  if (cnpj && cnpj.length !== 14 && cnpj.length !== 11) falhar(400, 'CNPJ (ou CPF) inválido.');
  return { nome, fantasia: texto(d.fantasia, 100), cnpj: cnpj || null, telefone: texto(d.telefone, 30), email: texto(d.email, 100), endereco: texto(d.endereco, 200), obs: texto(d.obs, 300) };
}

async function listarFornecedores() {
  const { rows } = await db.query(`
    SELECT f.*, count(c.id) FILTER (WHERE c.cancelada IS NULL) AS compras, coalesce(sum(c.total) FILTER (WHERE c.cancelada IS NULL), 0) AS gasto,
           max(c.data) FILTER (WHERE c.cancelada IS NULL) AS ultima
      FROM fornecedores f LEFT JOIN compras c ON c.fornecedor = f.id
     WHERE f.ativo GROUP BY f.id ORDER BY lower(f.nome)`);
  return rows.map((r) => ({ ...fornecedorDaLinha(r), compras: Number(r.compras), gasto: Number(r.gasto), ultima: r.ultima ? diaLocal(r.ultima) : null }));
}

async function salvarFornecedor(id, d, c = db) {
  const f = lerFornecedor(d);
  try {
    const { rows } = id
      ? await c.query('UPDATE fornecedores SET nome=$2, fantasia=$3, cnpj=$4, telefone=$5, email=$6, endereco=$7, obs=$8 WHERE id=$1 AND ativo RETURNING *', [Number(id), f.nome, f.fantasia, f.cnpj, f.telefone, f.email, f.endereco, f.obs])
      : await c.query('INSERT INTO fornecedores (nome, fantasia, cnpj, telefone, email, endereco, obs) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *', [f.nome, f.fantasia, f.cnpj, f.telefone, f.email, f.endereco, f.obs]);
    if (!rows[0]) falhar(404, 'Fornecedor não encontrado.');
    return fornecedorDaLinha(rows[0]);
  } catch (err) {
    if (err.code === '23505') falhar(409, 'Já existe um fornecedor com esse CNPJ.');
    throw err;
  }
}

async function excluirFornecedor(id) {
  const { rowCount } = await db.query('UPDATE fornecedores SET ativo = false, cnpj = NULL WHERE id = $1 AND ativo', [Number(id)]);
  if (!rowCount) falhar(404, 'Fornecedor não encontrado.');
}

/* ==========================================================================
   Nota fiscal (XML da NF-e ou NFC-e): lê e monta a compra já preenchida
   ========================================================================== */
const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodificar = (t) => String(t || '').replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => (e[0] === '#'
  ? String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10))
  : ENTIDADES[e] ?? m)).trim();
/* Conteúdo da primeira tag com esse nome (aceita prefixo, ex.: <nfe:xProd>) */
const tag = (xml, nome) => {
  const m = new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`).exec(xml || '');
  return m ? m[1] : '';
};
const tags = (xml, nome) => [...String(xml || '').matchAll(new RegExp(`<(?:\\w+:)?${nome}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${nome}>`, 'g'))].map((m) => m[1]);
const valorTag = (xml, nome) => decodificar(tag(xml, nome));

/* Unidade comercial da nota → unidade de compra do sistema */
function unidadeDaNota(uCom) {
  const u = String(uCom || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (['KG', 'KGS', 'QUILO', 'K'].includes(u)) return 'kg';
  if (['G', 'GR', 'GRS', 'GRAMA'].includes(u)) return 'g';
  if (['L', 'LT', 'LTS', 'LITRO'].includes(u)) return 'L';
  if (['ML'].includes(u)) return 'ml';
  if (['DZ', 'DUZ', 'DUZIA'].includes(u)) return 'dz';
  if (['CX', 'CXA', 'CAIXA'].includes(u)) return 'cx';
  if (['PCT', 'PT', 'PACOTE', 'PAC', 'SC', 'SACO', 'BD', 'BDJ'].includes(u)) return 'pct';
  if (['FD', 'FARDO'].includes(u)) return 'fd';
  return 'un';
}
const unidadeItemDa = (uc) => ({ kg: 'g', g: 'g', L: 'ml', ml: 'ml' }[uc] || 'un');

/* Parecença entre nomes (palavras em comum), para sugerir o item do estoque */
const palavras = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w));
function parecido(a, b) {
  const A = new Set(palavras(a));
  const B = new Set(palavras(b));
  if (!A.size || !B.size) return 0;
  let comum = 0;
  for (const w of B) if ([...A].some((x) => x === w || (x.length >= 4 && w.length >= 4 && (x.startsWith(w) || w.startsWith(x))))) comum++;
  return comum / B.size;
}

/* "REFRIG LATA CX 12" ou "PAO PCT 6UN": quantas unidades vêm na embalagem (sugestão; a pessoa confere) */
function fatorDoNome(nome) {
  const t = String(nome || '').toUpperCase();
  const m = /\b(?:CX|CXA|PCT|PC|FD|FARDO|C\/|COM)\s*(\d{1,3})\b/.exec(t) || /\b(\d{1,3})\s*(?:UN|UND|UNID|UNIDADES)\b/.exec(t);
  const n = m ? Number(m[1]) : 0;
  return n >= 2 && n <= 500 ? n : null;
}

/** Lê o XML e devolve a compra montada para a pessoa conferir (nada é gravado aqui) */
async function lerNota(xml) {
  const conteudo = String(xml || '');
  if (conteudo.length > 3 * 1024 * 1024) falhar(413, 'Arquivo muito grande para uma nota fiscal.');
  const inf = tag(conteudo, 'infNFe');
  if (!inf) falhar(400, 'Este arquivo não parece ser o XML de uma nota fiscal (NF-e). Baixe o XML no site da nota ou solicite ao fornecedor.');
  const chave = (/Id="NFe(\d{44})"/.exec(conteudo) || [])[1] || soDigitos(valorTag(conteudo, 'chNFe')).slice(0, 44) || null;
  const ide = tag(inf, 'ide');
  const emit = tag(inf, 'emit');
  const end = tag(emit, 'enderEmit');
  const cnpj = soDigitos(valorTag(emit, 'CNPJ') || valorTag(emit, 'CPF'));
  const fornecedorNota = {
    nome: valorTag(emit, 'xNome'), fantasia: valorTag(emit, 'xFant'), cnpj,
    telefone: valorTag(end, 'fone'),
    endereco: [[valorTag(end, 'xLgr'), valorTag(end, 'nro')].filter(Boolean).join(', '), valorTag(end, 'xBairro'), [valorTag(end, 'xMun'), valorTag(end, 'UF')].filter(Boolean).join('/')].filter(Boolean).join(' · '),
  };
  const { rows: [fornecedor] } = cnpj ? await db.query('SELECT * FROM fornecedores WHERE cnpj = $1 AND ativo', [cnpj]) : { rows: [] };
  const { rows: [jaLancada] } = chave ? await db.query('SELECT id, data, em FROM compras WHERE chave = $1 AND cancelada IS NULL', [chave]) : { rows: [] };
  const itensEstoque = (await db.query('SELECT * FROM estoque_itens WHERE ativo')).rows;

  const itens = tags(inf, 'det').map((det) => {
    const prod = tag(det, 'prod');
    const cprod = valorTag(prod, 'cProd');
    const xprod = valorTag(prod, 'xProd');
    const unidade = unidadeDaNota(valorTag(prod, 'uCom'));
    const qtd = Number(valorTag(prod, 'qCom')) || 0;
    const total = Number(valorTag(prod, 'vProd')) || 0;
    const valorUnit = Number(valorTag(prod, 'vUnCom')) || (qtd ? total / qtd : 0);
    /* 1º: o mesmo produto desse fornecedor já foi ligado a um item numa nota anterior */
    const ligado = itensEstoque.find((it) => (it.codigos || []).some((k) => k.cnpj === cnpj && k.cprod === cprod));
    const vinculo = ligado?.codigos.find((k) => k.cnpj === cnpj && k.cprod === cprod);
    /* 2º: o nome parecido */
    let sugerido = ligado || null;
    if (!sugerido) {
      const melhor = itensEstoque.map((it) => ({ it, nota: parecido(xprod, it.nome) })).sort((a, b) => b.nota - a.nota)[0];
      if (melhor && melhor.nota >= 0.5) sugerido = melhor.it;
    }
    const unidadeCompra = vinculo?.unidade || unidade;
    return {
      cprod, xprod, uCom: valorTag(prod, 'uCom'), qtd, valorUnit: arred(valorUnit * 10000) / 10000, total: arred(total),
      item: sugerido?.id || null, certeza: ligado ? 'ligado' : sugerido ? 'parecido' : 'novo',
      unidade: sugerido && !U.DE_COMPRA[sugerido.unidade].some((u) => u[0] === unidadeCompra) ? U.DE_COMPRA[sugerido.unidade][0][0] : unidadeCompra,
      fator: vinculo?.fator || ((['cx', 'pct', 'fd'].includes(unidadeCompra) && (!sugerido || sugerido.unidade === 'un')) ? fatorDoNome(xprod) : null),
      novo: { nome: xprod.slice(0, 60), unidade: unidadeItemDa(unidade), tipo: 'ingrediente' },
    };
  });
  if (!itens.length) falhar(400, 'A nota não tem produtos.');
  const emissao = valorTag(ide, 'dhEmi') || valorTag(ide, 'dEmi');
  return {
    chave, numero: valorTag(ide, 'nNF'), serie: valorTag(ide, 'serie'), data: emissao.slice(0, 10) || null,
    total: Number(valorTag(tag(inf, 'ICMSTot'), 'vNF')) || arred(itens.reduce((s, i) => s + i.total, 0)),
    fornecedor: fornecedor ? fornecedorDaLinha(fornecedor) : null,
    fornecedorNota, fornecedorNovo: !fornecedor,
    jaLancada: jaLancada ? { id: jaLancada.id, data: diaLocal(jaLancada.data) } : null,
    itens,
  };
}

/* ==========================================================================
   Compras
   ========================================================================== */

/**
 * Lança a compra: entra no estoque e atualiza o custo médio de cada item.
 * corpo: { fornecedor (id) | fornecedorNovo {nome, cnpj...}, numero, data, chave, origem, obs,
 *          itens: [{ item (id) | novo {nome, unidade, tipo}, qtd, unidade, fator, valorUnit, total, cprod, xprod }] }
 */
async function registrarCompra(corpo, por) {
  const itens = Array.isArray(corpo.itens) ? corpo.itens : [];
  if (!itens.length) falhar(400, 'Adicione pelo menos um item à compra.');
  if (itens.length > 200) falhar(400, 'A compra tem itens demais (máximo de 200).');
  const data = /^\d{4}-\d{2}-\d{2}$/.test(String(corpo.data || '')) ? corpo.data : diaLocal(new Date());
  const chave = /^\d{44}$/.test(String(corpo.chave || '')) ? corpo.chave : null;
  const origem = corpo.origem === 'xml' ? 'xml' : 'manual';

  return db.tx(async (c) => {
    if (chave) {
      const { rows } = await c.query('SELECT id FROM compras WHERE chave = $1 AND cancelada IS NULL', [chave]);
      if (rows[0]) falhar(409, 'Esta nota já foi registrada. Confira em Estoque → Compras.');
    }
    /* Fornecedor: o escolhido, ou cadastra o novo (pela nota já vem com CNPJ, nome e endereço) */
    let fornecedor = corpo.fornecedor ? Number(corpo.fornecedor) : null;
    let cnpjFornecedor = '';
    if (!fornecedor && corpo.fornecedorNovo?.nome) {
      const cnpj = soDigitos(corpo.fornecedorNovo.cnpj);
      const { rows: [existe] } = cnpj ? await c.query('SELECT id FROM fornecedores WHERE cnpj = $1 AND ativo', [cnpj]) : { rows: [] };
      fornecedor = existe?.id || (await salvarFornecedor(null, corpo.fornecedorNovo, c)).id;
    }
    if (fornecedor) {
      const { rows: [f] } = await c.query('SELECT cnpj FROM fornecedores WHERE id = $1 AND ativo', [fornecedor]);
      if (!f) falhar(404, 'Fornecedor não encontrado.');
      cnpjFornecedor = f.cnpj || '';
    }

    const gravados = [];
    for (const [n, x] of itens.entries()) {
      const linha = `Linha ${n + 1}`;
      let it;
      if (x.item) {
        ({ rows: [it] } = await c.query('SELECT * FROM estoque_itens WHERE id = $1 AND ativo FOR UPDATE', [Number(x.item)]));
        if (!it) falhar(404, `${linha}: item não encontrado no estoque.`);
      } else if (x.novo?.nome) {
        const { rows: [mesmo] } = await c.query('SELECT * FROM estoque_itens WHERE lower(nome) = lower($1) AND ativo FOR UPDATE', [texto(x.novo.nome, 60)]);
        it = mesmo || (await c.query('INSERT INTO estoque_itens (nome, unidade, tipo, minimo) VALUES ($1, $2, $3, $4) RETURNING *', [lerItem(x.novo).nome, lerItem(x.novo).unidade, lerItem(x.novo).tipo, lerItem(x.novo).minimo])).rows[0];
      } else falhar(400, `${linha}: escolha o item do estoque.`);
      const qtd = numero(x.qtd);
      if (!(qtd > 0)) falhar(400, `${linha} (${it.nome}): informe a quantidade.`);
      const fator = U.fatorDe(it.unidade, x.unidade, x.fator);
      if (!fator) falhar(400, `${linha} (${it.nome}): diga quanto vem em cada ${x.unidade === 'cx' ? 'caixa' : x.unidade === 'fd' ? 'fardo' : 'pacote'} (em ${U.UNIDADES[it.unidade].nome}).`);
      const totalDado = numero(x.total);
      const valorUnit = numero(x.valorUnit);
      const total = totalDado >= 0 && x.total !== '' && x.total != null ? arred(totalDado) : arred((valorUnit >= 0 ? valorUnit : 0) * qtd);
      const base = q3(qtd * fator);
      /* Custo médio: o que já tinha (a preço antigo) + o que entrou (a preço novo) */
      const atual = Math.max(0, Number(it.atual));
      const custoNovo = base > 0 ? total / base : 0;
      const custoMedio = atual > 0 && Number(it.custo) > 0 ? (atual * Number(it.custo) + total) / (atual + base) : custoNovo;
      await c.query('UPDATE estoque_itens SET custo = $2 WHERE id = $1', [it.id, custoMedio]);
      /* Liga o produto da nota ao item: na próxima nota desse fornecedor já vem certo */
      if (cnpjFornecedor && x.cprod) {
        const codigos = (it.codigos || []).filter((k) => !(k.cnpj === cnpjFornecedor && k.cprod === String(x.cprod)));
        codigos.push({ cnpj: cnpjFornecedor, cprod: texto(x.cprod, 60), unidade: x.unidade, fator });
        await c.query('UPDATE estoque_itens SET codigos = $2 WHERE id = $1', [it.id, JSON.stringify(codigos.slice(-30))]);
      }
      gravados.push({ item: it.id, nome: it.nome, unidadeItem: it.unidade, xprod: texto(x.xprod, 120), qtd, unidade: x.unidade, fator, base, valorUnit: qtd ? arred((total / qtd) * 10000) / 10000 : 0, total });
    }
    const total = arred(gravados.reduce((s, x) => s + x.total, 0));
    const { rows: [compra] } = await c.query(
      'INSERT INTO compras (fornecedor, numero, chave, data, total, itens, origem, obs, por) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id',
      [fornecedor, texto(corpo.numero, 20), chave, data, total, JSON.stringify(gravados), origem, texto(corpo.obs, 300), por]);
    for (const g of gravados) {
      await aplicar(c, [[g.item, g.base]], { tipo: 'compra', ref: `Compra #${compra.id}${corpo.numero ? ` · nota ${texto(corpo.numero, 20)}` : ''}`, origem: { compra: compra.id }, por, custo: g.base ? g.total / g.base : 0 });
    }
    return { id: compra.id, total, itens: gravados.length };
  });
}

const compraDaLinha = (r) => ({
  id: r.id, fornecedor: r.fornecedor, fornecedorNome: r.fornecedor_nome || '', numero: r.numero, chave: r.chave, data: diaLocal(r.data),
  total: Number(r.total), itens: r.itens, origem: r.origem, obs: r.obs, por: r.por, em: new Date(r.em).getTime(), cancelada: r.cancelada,
});

async function listarCompras({ fornecedor } = {}) {
  const { rows } = await db.query(`SELECT c.*, coalesce(nullif(f.fantasia, ''), f.nome) AS fornecedor_nome FROM compras c LEFT JOIN fornecedores f ON f.id = c.fornecedor
    ${fornecedor ? 'WHERE c.fornecedor = $1' : ''} ORDER BY c.data DESC, c.id DESC LIMIT 200`, fornecedor ? [Number(fornecedor)] : []);
  return rows.map(compraDaLinha);
}

/** Compra lançada errado: tira do estoque o que ela tinha colocado (fica riscada, com o motivo) */
async function cancelarCompra(id, { motivo }, por) {
  const porque = texto(motivo, 200);
  if (!porque) falhar(400, 'Informe o motivo.');
  return db.tx(async (c) => {
    const { rows: [compra] } = await c.query('SELECT * FROM compras WHERE id = $1 FOR UPDATE', [Number(id)]);
    if (!compra) falhar(404, 'Compra não encontrada.');
    if (compra.cancelada) falhar(409, 'Essa compra já foi cancelada.');
    await aplicar(c, compra.itens.map((x) => [x.item, -x.base]), { tipo: 'compra', ref: `Compra #${compra.id} cancelada · ${porque}`, origem: { compra: compra.id, cancelada: true }, por });
    await c.query('UPDATE compras SET cancelada = $2 WHERE id = $1', [compra.id, { em: Date.now(), por, motivo: porque }]);
    return true;
  });
}

/* ==========================================================================
   Movimentações e relatório
   ========================================================================== */
const dataOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
/* Dia no fuso da loja (TZ do servidor = America/Sao_Paulo). toISOString() é UTC: depois das 21h
   já dava o dia seguinte (compra lançada à noite ficava com a data de amanhã). */
const diaLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function periodo({ de, ate }) {
  const fim = dataOk(ate) ? new Date(`${ate}T23:59:59.999`) : new Date();
  const inicio = dataOk(de) ? new Date(`${de}T00:00:00`) : new Date(fim.getFullYear(), fim.getMonth(), fim.getDate() - 6);
  return [inicio, fim];
}

async function movimentos(filtro = {}) {
  const [inicio, fim] = periodo(filtro);
  const params = [inicio, fim];
  let onde = 'm.em BETWEEN $1 AND $2';
  if (filtro.item) { params.push(Number(filtro.item)); onde += ` AND m.item = $${params.length}`; }
  if (filtro.tipo) { params.push(String(filtro.tipo)); onde += ` AND m.tipo = $${params.length}`; }
  const { rows } = await db.query(`SELECT m.*, i.nome, i.unidade FROM estoque_movimentos m JOIN estoque_itens i ON i.id = m.item WHERE ${onde} ORDER BY m.em DESC, m.id DESC LIMIT 400`, params);
  return rows.map((r) => ({ id: r.id, item: r.item, nome: r.nome, unidade: r.unidade, tipo: r.tipo, qtd: Number(r.qtd), saldo: Number(r.saldo), custo: Number(r.custo || 0), ref: r.ref, origem: r.origem, por: r.por, em: new Date(r.em).getTime() }));
}

/**
 * Retirada do dia e sobra (ajuste 84, modo manual): a cozinha tira de uma vez o que vai usar
 * (80 pães, 5 kg de carne) e, se quiser, devolve o que sobrou no fim do dia.
 * modo 'retirada' tira; 'sobra' devolve. itens: [{ item, qtd }] na unidade do item.
 */
async function lote(modo, itens, obs, por) {
  if (!['retirada', 'sobra'].includes(modo)) falhar(400, 'Escolha retirada ou sobra.');
  const lista = (Array.isArray(itens) ? itens : []).map((x) => [Number(x.item), numero(x.qtd)]).filter(([id, q]) => Number.isInteger(id) && q > 0);
  if (!lista.length) falhar(400, 'Informe a quantidade de pelo menos um item.');
  if (lista.length > 200) falhar(400, 'Itens demais de uma vez.');
  const sinal = modo === 'retirada' ? -1 : 1;
  const ref = texto(obs, 80) || (modo === 'retirada' ? 'Retirada do dia' : 'Sobra voltou ao estoque');
  return db.tx(async (c) => {
    const feitos = await aplicar(c, juntar(lista.map(([id, q]) => [id, q3(q * sinal)])), { tipo: modo, ref, por });
    if (!feitos.length) falhar(404, 'Itens não encontrados no estoque.');
    return { itens: feitos.length };
  });
}

/**
 * Relatório do período: por item, quanto entrou (compras), quanto saiu nas vendas
 * (pedidos e vendas rápidas, já tirando o que voltou), as perdas e o custo do que foi usado.
 */
async function relatorio(filtro = {}) {
  const [inicio, fim] = periodo(filtro);
  const { rows } = await db.query(`
    SELECT i.id, i.nome, i.unidade, i.tipo, i.atual, i.custo,
      coalesce(sum(m.qtd) FILTER (WHERE m.tipo = 'compra'), 0) AS compras,
      coalesce(-sum(m.qtd) FILTER (WHERE m.tipo IN ('baixa', 'devolucao')), 0) AS pedidos,
      coalesce(-sum(m.qtd) FILTER (WHERE m.tipo = 'venda'), 0) AS vendas,
      coalesce(-sum(m.qtd) FILTER (WHERE m.tipo = 'saida'), 0) AS saidas,
      coalesce(-sum(m.qtd) FILTER (WHERE m.tipo IN ('retirada', 'sobra')), 0) AS retiradas,
      coalesce(-sum(m.qtd) FILTER (WHERE m.tipo = 'perda' OR (m.tipo = 'contagem' AND m.qtd < 0)), 0) AS perdas,
      coalesce(sum(m.qtd) FILTER (WHERE m.tipo = 'entrada' OR (m.tipo = 'contagem' AND m.qtd > 0)), 0) AS sobras,
      coalesce(-sum(m.qtd * coalesce(m.custo, i.custo)) FILTER (WHERE m.tipo IN ('baixa', 'devolucao', 'venda', 'saida', 'retirada', 'sobra')), 0) AS custo_usado,
      coalesce(-sum(m.qtd * coalesce(m.custo, i.custo)) FILTER (WHERE m.tipo = 'perda' OR (m.tipo = 'contagem' AND m.qtd < 0)), 0) AS custo_perdas
    FROM estoque_itens i LEFT JOIN estoque_movimentos m ON m.item = i.id AND m.em BETWEEN $1 AND $2
    WHERE i.ativo GROUP BY i.id ORDER BY lower(i.nome)`, [inicio, fim]);
  const { rows: compras } = await db.query(`
    SELECT coalesce(nullif(f.fantasia, ''), f.nome, 'Sem fornecedor') AS nome, count(*) AS qtd, sum(c.total) AS total
      FROM compras c LEFT JOIN fornecedores f ON f.id = c.fornecedor
     WHERE c.cancelada IS NULL AND c.data BETWEEN $1::date AND $2::date GROUP BY 1 ORDER BY 3 DESC`, [diaLocal(inicio), diaLocal(fim)]);
  const itens = rows.map((r) => ({
    id: r.id, nome: r.nome, unidade: r.unidade, tipo: r.tipo, atual: Number(r.atual), custo: Number(r.custo),
    compras: q3(r.compras), pedidos: q3(r.pedidos), vendas: q3(r.vendas), saidas: q3(r.saidas), retiradas: q3(r.retiradas), perdas: q3(r.perdas), sobras: q3(r.sobras),
    custoUsado: arred(Number(r.custo_usado)), custoPerdas: arred(Number(r.custo_perdas)),
  }));
  return {
    de: diaLocal(inicio), ate: diaLocal(fim),
    itens,
    fornecedores: compras.map((x) => ({ nome: x.nome, compras: Number(x.qtd), total: arred(Number(x.total)) })),
    totais: {
      compras: arred(compras.reduce((s, x) => s + Number(x.total), 0)),
      custoUsado: arred(itens.reduce((s, x) => s + x.custoUsado, 0)),
      custoPerdas: arred(itens.reduce((s, x) => s + x.custoPerdas, 0)),
      valorEmEstoque: arred(itens.reduce((s, x) => s + Math.max(0, x.atual) * x.custo, 0)),
    },
  };
}

module.exports = {
  listarItens, criarItem, editarItem, excluirItem, ajustar, contar, lote,
  consumoPorUnidade, baixarPedido, devolverPedido, baixarRodada, devolverDaMesa, aplicar,
  listarFornecedores, salvarFornecedor, excluirFornecedor,
  lerNota, registrarCompra, listarCompras, cancelarCompra,
  movimentos, relatorio,
};
