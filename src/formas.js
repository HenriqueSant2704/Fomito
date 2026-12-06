// Formas de pagamento (Etapa 5 · B1): o cadastro da tabela formas_pagamento, com uma cópia em memória.
//
// Antes eram 4 formas fixas no JSON do cardápio (cardapio.formasPagamento). Agora cada forma tem código, tipo,
// grupo (sai do tipo), canais, caixas, caixa padrão, taxa e prazo (ver o comentário da tabela em schema.sql e
// docs/qualidade/ETAPA5-PLANO-TECNICO.md).
//
// Lote 1 (base, sem mudança visível): a tabela, a carga única (marco "formas_b1"), esta cópia em memória e os
// dois ESPELHOS que deixam as telas antigas e a versão anterior funcionando como antes:
//   • loja.cardapio.formasPagamento: as formas que as telas antigas conhecem, no formato de antes ({ id, nome, icone, sub, ativa });
//   • caixa_contas.recebe: o que cada caixa recebe (dinheiro, cartao, pix), tirado das formas que entram nele.
// Quem muda o "recebe" de um caixa (Caixas › Editar, desativar, excluir) acerta as formas na mesma transação
// (sincronizarCaixa / tirarCaixa). Os pagamentos, os totais e as telas ainda não leem daqui: isso é o lote 2.
const { isDeepStrictEqual } = require('util');
const db = require('./db');
const { texto, falhar } = require('./util');
const CARDAPIO_PADRAO = require('./padrao/cardapio.json');

const TIPOS = {
  dinheiro: 'Dinheiro', credito: 'Crédito', debito: 'Débito', pix: 'Pix', vale_refeicao: 'Vale-refeição',
  vale_alimentacao: 'Vale-alimentação', app: 'App de delivery', convenio: 'Convênio', outro: 'Outro',
};
/* O grupo de cada tipo (o mesmo CASE da coluna gerada "grupo" em schema.sql) */
const GRUPO_DO_TIPO = { dinheiro: 'dinheiro', pix: 'pix', credito: 'cartao', debito: 'cartao', convenio: 'convenio' };
const grupoDoTipo = (tipo) => GRUPO_DO_TIPO[tipo] || 'outros';
/* Os grupos que um caixa "recebe" (caixa_contas.recebe), na ordem da tela */
const GRUPOS_DO_CAIXA = ['dinheiro', 'cartao', 'pix'];

const CANAIS = ['online', 'balcao', 'entrega', 'mesa'];
/* De onde vem o pagamento → canal da forma */
const CANAL = {
  online: 'online', cardapio: 'online',
  entrega: 'entrega', motoboy: 'entrega',
  balcao: 'balcao', retirada: 'balcao', frente: 'balcao',
  mesa: 'mesa', garcom: 'mesa', conta: 'mesa',
};

/* As 4 formas que já existiam no JSON do cardápio (o código e o tipo não mudam) */
const ANTIGAS = { dinheiro: 'dinheiro', pix: 'pix', credito: 'credito', debito: 'debito' };
/* As que entram na carga já existindo no sistema (vale e app já eram formas do caixa novo, sem tela) */
const NOVAS_DA_CARGA = [
  { codigo: 'vale', tipo: 'vale_refeicao', nome: 'Vale-refeição', icone: 'cartao', descricao: 'Maquininha do vale', ativa: false, canais: CANAIS },
  { codigo: 'app', tipo: 'app', nome: 'Pago no app', icone: 'telefone', descricao: 'Pedido de outro app, já pago (não cobrar)', ativa: false, canais: ['balcao', 'entrega'] },
  { codigo: 'convenio', tipo: 'convenio', nome: 'Convênio', icone: 'conta', descricao: 'O valor é lançado na sua conta do convênio e pago no fechamento', ativa: true, canais: CANAIS },
];

/* ---------- Cópia em memória ---------- */

let cache = null; // { lista, mapa }
let geracao = 0;  // muda a cada invalidar(): uma leitura que começou antes não guarda dado velho

const daLinha = (x) => ({
  id: x.id, codigo: x.codigo, nome: x.nome, descricao: x.descricao, icone: x.icone, ordem: x.ordem,
  tipo: x.tipo, grupo: x.grupo, ativa: x.ativa, canais: [...(x.canais || [])], caixas: (x.caixas || []).map(Number),
  caixaPadrao: x.caixa_padrao == null ? null : Number(x.caixa_padrao),
  taxaBp: Number(x.taxa_bp), taxaFixa: Number(x.taxa_fixa), prazoDias: Number(x.prazo_dias), prazoTipo: x.prazo_tipo,
});
const copia = (f) => (f ? { ...f, canais: [...f.canais], caixas: [...f.caixas] } : null);

/** Lê do banco. c: dentro de uma transação, lê dela e não guarda na memória. */
async function ler(c = null) {
  const g = geracao;
  const { rows } = await (c || db).query('SELECT * FROM formas_pagamento ORDER BY ordem, id');
  const lista = rows.map(daLinha);
  const r = { lista, mapa: new Map(lista.map((f) => [f.codigo, f])) };
  if (!c && g === geracao) cache = r;
  return r;
}
const garantir = (c = null) => (c ? ler(c) : cache ? Promise.resolve(cache) : ler());

/** Esquece a cópia em memória (chamar depois de qualquer mudança no cadastro, já com a transação gravada) */
function invalidar() {
  geracao += 1;
  cache = null;
}

/* ---------- Consultas ---------- */

/** Todas as formas, na ordem da tela. ativas: só as ligadas. c: ler dentro de uma transação. */
async function lista({ ativas = false, c = null } = {}) {
  const { lista: todas } = await garantir(c);
  return todas.filter((f) => !ativas || f.ativa).map(copia);
}

/** A forma pelo código (ligada ou não), ou null */
async function porCodigo(codigo, { c = null } = {}) {
  return copia((await garantir(c)).mapa.get(String(codigo)) || null);
}

/** O tipo da forma (dinheiro, credito, debito, pix, vale_refeicao...), ou null se o código não existe */
async function tipo(codigo, opcoes) {
  return (await porCodigo(codigo, opcoes))?.tipo ?? null;
}

/** O grupo da forma (dinheiro, cartao, pix, outros, convenio), ou null se o código não existe */
async function grupo(codigo, opcoes) {
  return (await porCodigo(codigo, opcoes))?.grupo ?? null;
}

/**
 * As formas ligadas de um canal, na ordem da tela.
 * canal: online/cardapio, entrega/motoboy, balcao/retirada/frente, mesa/garcom/conta.
 * "Pago no app" (tipo app) só aparece no pagamento antecipado lançado pelo painel (antecipado: true).
 */
async function doCanal(canal, { antecipado = false, c = null } = {}) {
  const k = CANAL[canal];
  if (!k) throw new Error(`Canal de pagamento desconhecido: ${canal}`);
  return (await lista({ ativas: true, c })).filter((f) => f.canais.includes(k) && (f.tipo !== 'app' || antecipado));
}

/* ---------- Lote 2: o servidor pelo cadastro ---------- */

const NOME_CANAL = { online: 'no cardápio online', balcao: 'no balcão', entrega: 'na entrega', mesa: 'na mesa' };
/**
 * A forma pode ser RECEBIDA (entrar no caixa)? O convênio não (vai para a conta do cliente; quem chama trata à parte).
 * As 4 formas antigas (dinheiro, Pix, crédito e débito) são aceitas mesmo desligadas, como antes da Etapa 5: o garçom
 * e o motoboy mostram até as desligadas, e desligar no cardápio nunca impediu de receber. As outras (vale, app e as
 * criadas no cadastro) só ligadas. Revisar no lote 8 (telas de pagamento por canal).
 */
const recebivel = (f) => !!f && f.tipo !== 'convenio' && (f.ativa || !!ANTIGAS[f.codigo]);

/**
 * Confere a forma de um recebimento e devolve a forma do cadastro.
 * canal (opcional): online/cardapio, entrega/motoboy, balcao/retirada/frente, mesa/garcom/conta → 400 se a forma
 * não é aceita nesse canal. "Pago no app" (tipo app) só no pagamento antecipado (antecipado: true).
 */
async function conferirForma(codigo, { canal = null, antecipado = false, c = null } = {}) {
  const f = await porCodigo(codigo, { c });
  if (!recebivel(f)) falhar(400, 'Forma de pagamento inválida.');
  if (canal) {
    const k = CANAL[canal];
    if (!k) throw new Error(`Canal de pagamento desconhecido: ${canal}`);
    if (!f.canais.includes(k) || (f.tipo === 'app' && !antecipado)) falhar(400, `${f.nome} não é aceito ${NOME_CANAL[k]}. Escolha outra forma de pagamento.`);
  }
  return f;
}

/** Os códigos que podem ser recebidos num canal (ligadas ou antigas, como conferirForma), na ordem da tela */
async function recebiveisDoCanal(canal, { antecipado = false, c = null } = {}) {
  const k = CANAL[canal];
  if (!k) throw new Error(`Canal de pagamento desconhecido: ${canal}`);
  return (await lista({ c })).filter((f) => recebivel(f) && f.canais.includes(k) && (f.tipo !== 'app' || antecipado)).map((f) => f.codigo);
}

/** { codigo: nome } de todas as formas (relatórios e exportações); código desconhecido fica de fora */
async function nomes({ c = null } = {}) {
  return Object.fromEntries((await lista({ c })).map((f) => [f.codigo, f.nome]));
}

/**
 * Para a lista dos caixas que podem receber (ponte.caixasParaReceber e as telas): em cada caixa, os códigos das
 * formas que entram nele (formas) e as de que ele é o padrão (padraoDas). compartilhado/js/caixas-receber.js usa.
 */
async function formasDosCaixas({ c = null } = {}) {
  const r = new Map();
  for (const f of await lista({ c })) {
    if (!recebivel(f)) continue;
    for (const id of f.caixas) {
      if (!r.has(id)) r.set(id, { formas: [], padraoDas: [] });
      r.get(id).formas.push(f.codigo);
      if (f.caixaPadrao === id) r.get(id).padraoDas.push(f.codigo);
    }
  }
  return r;
}

/** A forma pode entrar nesse caixa? */
async function aceitaCaixa(codigo, caixa, opcoes) {
  const f = await porCodigo(codigo, opcoes);
  return !!f && f.caixas.includes(Number(caixa));
}

const mesmoNome = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();

/**
 * Os caixas onde a forma pode entrar agora, o que já vem marcado primeiro:
 *   1. o caixa padrão da forma, se estiver aberto;
 *   2. o caixa da pessoa (ela está em "quem usa"), se estiver na lista da forma;
 *   3. um caixa sem dono;
 *   4. o primeiro da lista.
 * abertos: os caixas que podem receber agora ({ id, usuarios, ... }, como ponte.caixasParaReceber), na ordem da tela.
 */
async function opcoesDe(codigo, abertos, pessoa, opcoes) {
  const f = await porCodigo(codigo, opcoes);
  if (!f) return [];
  const daForma = (abertos || []).filter((k) => f.caixas.includes(Number(k.id)));
  const peso = (k) => (Number(k.id) === f.caixaPadrao ? 0
    : pessoa && (k.usuarios || []).some((u) => mesmoNome(u, pessoa)) ? 1
      : !(k.usuarios || []).length ? 2 : 3);
  return daForma.map((k, i) => [k, i]).sort((a, b) => peso(a[0]) - peso(b[0]) || a[1] - b[1]).map(([k]) => k);
}

/** O caixa que já vem marcado para a forma (ou null: nenhum caixa aberto recebe essa forma) */
async function padraoDe(codigo, abertos, pessoa, opcoes) {
  return (await opcoesDe(codigo, abertos, pessoa, opcoes))[0] || null;
}

/* ---------- Espelhos ---------- */

/**
 * Espelho para as telas antigas (cardapio.formasPagamento), no formato de antes.
 * Ficam de fora o convênio (as telas antigas o acrescentam à parte) e as formas desligadas que as telas antigas
 * não conheciam (vale e app): o garçom e o motoboy mostram até as desligadas, e a versão anterior não as aceita.
 */
const espelho = (formas) => formas
  .filter((f) => f.tipo !== 'convenio' && (f.ativa || ANTIGAS[f.codigo]))
  .map((f) => ({ id: f.codigo, nome: f.nome, icone: f.icone, sub: f.descricao, ativa: f.ativa }));

/**
 * Regrava cardapio.formasPagamento (com versao + 1, para as telas buscarem o cardápio de novo).
 * sempre: grava mesmo se já estiver igual. Devolve { formasPagamento, versao } se gravou, ou null.
 * A cópia em memória da loja acompanha depois que a transação grava (aplicarEspelho).
 */
async function gravarEspelho(c, { sempre = false } = {}) {
  const novo = espelho((await ler(c)).lista);
  const { rows: [l] } = await c.query('SELECT cardapio->\'formasPagamento\' AS formas FROM loja WHERE id = 1 FOR UPDATE');
  if (!l) return null; // loja ainda não criada: loja.carregar() cria com o padrão, que é igual a este espelho
  if (!sempre && isDeepStrictEqual(l.formas, novo)) return null; // jsonb não guarda a ordem das chaves: compara o conteúdo
  const { rows: [v] } = await c.query(
    "UPDATE loja SET cardapio = jsonb_set(cardapio, '{formasPagamento}', $1::jsonb), versao = versao + 1, atualizado_em = now() WHERE id = 1 RETURNING versao",
    [JSON.stringify(novo)]);
  return { formasPagamento: novo, versao: v.versao };
}
function aplicarEspelho(gravado) {
  if (gravado) require('./loja').trocarFormas(gravado.formasPagamento, gravado.versao);
}

/** Regrava o espelho do cardápio só se ele estiver diferente do cadastro */
async function espelharCardapio({ sempre = false } = {}) {
  const gravado = await db.tx((c) => gravarEspelho(c, { sempre }));
  aplicarEspelho(gravado);
  return gravado;
}

/**
 * Espelho caixa_contas.recebe: cada caixa ATIVO recebe os grupos (dinheiro, cartao, pix) das formas que entram nele.
 * Mantém a ordem que já estava gravada (só tira o que saiu e acrescenta o que entrou). O caixa desativado fica
 * como estava: é o que volta a valer se ele for reativado. ids: só esses caixas. Devolve quantos mudaram.
 */
async function recalcularRecebe(c, ids = null) {
  const { rows: contas } = await c.query(`SELECT id, recebe FROM caixa_contas WHERE ativo ${ids ? 'AND id = ANY($1::int[])' : ''} ORDER BY id`, ids ? [ids] : []);
  const { rows: fs } = await c.query('SELECT grupo, caixas FROM formas_pagamento');
  let n = 0;
  for (const k of contas) {
    const tem = new Set(fs.filter((f) => GRUPOS_DO_CAIXA.includes(f.grupo) && (f.caixas || []).includes(k.id)).map((f) => f.grupo));
    const antes = k.recebe || [];
    const novo = [...antes.filter((g) => tem.has(g)), ...GRUPOS_DO_CAIXA.filter((g) => tem.has(g) && !antes.includes(g))];
    if (JSON.stringify(novo) === JSON.stringify(antes)) continue;
    await c.query('UPDATE caixa_contas SET recebe = $2 WHERE id = $1', [k.id, novo]);
    n += 1;
  }
  return n;
}

/* ---------- Caixa ↔ forma ---------- */

/* Lote 5b (revisão): trava TODAS as formas numa ordem fixa antes de mexer nelas. Sem isso, duas edições cruzadas
   (um caixa troca Pix por cartão e outro, cartão por Pix, ao mesmo tempo) travavam linhas em ordens diferentes e davam
   deadlock. São poucas linhas; quem já travou caixa_contas (contas.salvar/excluir) trava as formas depois, sempre. */
async function travarFormas(c) {
  await c.query('SELECT id FROM formas_pagamento ORDER BY id FOR UPDATE');
}

/** O caixa sai de todas as formas (desativado ou excluído); se era o padrão de alguma, ela volta a "Caixa de quem recebe" */
async function tirarCaixa(c, id, grupos = null) {
  await travarFormas(c);
  await c.query(`UPDATE formas_pagamento SET caixas = array_remove(caixas, $1::int),
      caixa_padrao = CASE WHEN caixa_padrao = $1::int THEN NULL ELSE caixa_padrao END, atualizado_em = now()
    WHERE $1::int = ANY(caixas) ${grupos ? 'AND grupo = ANY($2::text[])' : ''}`, grupos ? [id, grupos] : [id]);
}

/**
 * O "recebe" de um caixa mudou (Caixas › Editar ou caixa novo): acerta as formas, na mesma transação.
 *   antes / depois: { ativo, recebe } (antes = null para um caixa novo).
 * Só mexe no que MUDOU: grupo que entrou → o caixa entra em todas as formas do grupo; grupo que saiu → sai delas;
 * desativado → sai de todas; reativado → entra nas formas dos grupos que ele recebe.
 */
async function sincronizarCaixa(c, id, antes, depois) {
  const grupos = (x) => (x && x.ativo ? (x.recebe || []).filter((g) => GRUPOS_DO_CAIXA.includes(g)) : []);
  if (!depois.ativo) return tirarCaixa(c, id);
  const eram = grupos(antes);
  const sao = grupos(depois);
  const sairam = eram.filter((g) => !sao.includes(g));
  const entraram = sao.filter((g) => !eram.includes(g));
  if (!sairam.length && !entraram.length) return;
  await travarFormas(c);
  if (sairam.length) await tirarCaixa(c, id, sairam);
  if (entraram.length) {
    await c.query(`UPDATE formas_pagamento SET caixas = caixas || $1::int, atualizado_em = now()
      WHERE grupo = ANY($2::text[]) AND NOT ($1::int = ANY(caixas))`, [id, entraram]);
  }
}

/* ---------- Carga única (marco "formas_b1") ---------- */

/**
 * Cria o cadastro a partir do que existe hoje, uma vez só:
 *   • as formas do JSON do cardápio (dinheiro, Pix, crédito, débito) com o nome, ícone, texto e "ativa" de lá;
 *   • vale ("Vale-refeição") e app ("Pago no app") desligadas, e o convênio;
 *   • taxa 0, prazo 0, caixa padrão nulo ("Caixa de quem recebe");
 *   • caixas = os caixas ativos cujo "recebe" contém o grupo da forma.
 * Depois regrava os dois espelhos (o do cardápio com versao + 1). Rodar de novo não faz nada.
 */
async function cargaB1() {
  const feito = await db.tx(async (c) => {
    await c.query('LOCK TABLE caixa_marcos IN EXCLUSIVE MODE');
    const { rows: ja } = await c.query("SELECT 1 FROM caixa_marcos WHERE nome = 'formas_b1'");
    if (ja.length) return null;
    await c.query('LOCK TABLE caixa_contas IN SHARE ROW EXCLUSIVE MODE'); // ninguém muda o "recebe" no meio da carga
    const { rows: [l] } = await c.query("SELECT cardapio->'formasPagamento' AS formas FROM loja WHERE id = 1");
    const doJson = Array.isArray(l?.formas) ? l.formas : CARDAPIO_PADRAO.formasPagamento;
    const padrao = Object.fromEntries(CARDAPIO_PADRAO.formasPagamento.map((f) => [f.id, f]));
    const { rows: contas } = await c.query('SELECT id, recebe FROM caixa_contas WHERE ativo ORDER BY ordem, nome, id');
    const caixasDo = (g) => contas.filter((k) => (k.recebe || []).includes(g)).map((k) => k.id);

    /* As do JSON, na ordem de lá; a antiga que faltar no JSON entra desligada, com o texto do padrão */
    const linhas = [];
    const vistos = new Set();
    for (const f of doJson) {
      if (!ANTIGAS[f?.id] || vistos.has(f.id)) continue;
      vistos.add(f.id);
      linhas.push({ codigo: f.id, tipo: ANTIGAS[f.id], nome: texto(f.nome, 60) || padrao[f.id].nome, icone: texto(f.icone, 30) || padrao[f.id].icone, descricao: texto(f.sub, 120), ativa: f.ativa !== false, canais: CANAIS });
    }
    for (const codigo of Object.keys(ANTIGAS).filter((k) => !vistos.has(k))) {
      const p = padrao[codigo];
      linhas.push({ codigo, tipo: ANTIGAS[codigo], nome: p.nome, icone: p.icone, descricao: p.sub, ativa: false, canais: CANAIS });
    }
    linhas.push(...NOVAS_DA_CARGA);

    let n = 0;
    for (const [i, f] of linhas.entries()) {
      const r = await c.query(
        `INSERT INTO formas_pagamento (codigo, nome, descricao, icone, ordem, tipo, ativa, canais, caixas)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (codigo) DO NOTHING`,
        [f.codigo, f.nome, f.descricao, f.icone, i + 1, f.tipo, f.ativa, f.canais, caixasDo(grupoDoTipo(f.tipo))]);
      n += r.rowCount;
    }
    const recebe = await recalcularRecebe(c);
    const gravado = await gravarEspelho(c, { sempre: true });
    await c.query("INSERT INTO caixa_marcos (nome, dados) VALUES ('formas_b1', $1)", [{ formas: n, recebeMudou: recebe }]);
    return { formas: n, recebeMudou: recebe, gravado };
  });
  invalidar();
  if (!feito) return null;
  aplicarEspelho(feito.gravado);
  return { formas: feito.formas, recebeMudou: feito.recebeMudou, versao: feito.gravado?.versao ?? null };
}

/**
 * Lote 5b (revisão): a versão anterior (sem a Etapa 5) muda o "recebe" dos caixas sem acertar as formas. Nos inícios
 * depois da carga, as formas de dinheiro, cartão e Pix voltam a ter exatamente os caixas ATIVOS cujo "recebe" tem o
 * grupo delas: mantém a ordem, tira o que sobra (e o padrão, se ele saiu), acrescenta o que falta. Avisa no terminal.
 * VALE SÓ ATÉ O LOTE 7: lá a lista de caixas de cada forma passa a ser editada na tela (ex.: tirar um caixa só do Pix)
 * e o cadastro das formas passa a mandar; este acerto precisa sair (ou passar a ir das formas para o "recebe").
 * Devolve os códigos das formas acertadas.
 */
async function acertarPeloRecebe() {
  const acertadas = await db.tx(async (c) => {
    await c.query('LOCK TABLE caixa_contas IN SHARE ROW EXCLUSIVE MODE'); // caixa_contas antes das formas, como em contas.salvar
    await travarFormas(c);
    const { rows: contas } = await c.query('SELECT id, recebe FROM caixa_contas WHERE ativo ORDER BY ordem, nome, id');
    const { rows: fs } = await c.query('SELECT id, codigo, grupo, caixas, caixa_padrao FROM formas_pagamento WHERE grupo = ANY($1::text[]) ORDER BY id', [GRUPOS_DO_CAIXA]);
    const lista = [];
    for (const f of fs) {
      const esperado = contas.filter((k) => (k.recebe || []).includes(f.grupo)).map((k) => k.id);
      const atuais = (f.caixas || []).map(Number);
      const novo = [...atuais.filter((id) => esperado.includes(id)), ...esperado.filter((id) => !atuais.includes(id))];
      if (JSON.stringify(novo) === JSON.stringify(atuais)) continue;
      const padrao = f.caixa_padrao != null && novo.includes(Number(f.caixa_padrao)) ? f.caixa_padrao : null;
      await c.query('UPDATE formas_pagamento SET caixas = $2, caixa_padrao = $3, atualizado_em = now() WHERE id = $1', [f.id, novo, padrao]);
      lista.push(f.codigo);
    }
    return lista;
  });
  if (acertadas.length) {
    console.warn(`⚠ Formas de pagamento acertadas pelo "recebe" dos caixas: ${acertadas.join(', ')} (um caixa foi mudado sem acertar as formas, por exemplo pela versão anterior).`);
  }
  return acertadas;
}

/** Ao ligar o servidor (depois da loja e dos caixas): a carga única, o acerto pelo "recebe" e o espelho do cardápio em dia */
async function preparar() {
  const r = await cargaB1();
  if (!r) {
    await acertarPeloRecebe();
    await espelharCardapio();
  }
  invalidar();
  return r;
}

module.exports = {
  TIPOS, CANAIS, GRUPOS_DO_CAIXA, grupoDoTipo,
  lista, porCodigo, tipo, grupo, doCanal, aceitaCaixa, opcoesDe, padraoDe, invalidar,
  ANTIGAS, recebivel, conferirForma, recebiveisDoCanal, nomes, formasDosCaixas,
  espelho, espelharCardapio, recalcularRecebe, sincronizarCaixa, tirarCaixa,
  cargaB1, acertarPeloRecebe, preparar,
};
