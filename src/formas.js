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

const NOME_CANAL = { online: 'no cardápio online', balcao: 'na retirada e na Frente de caixa', entrega: 'na entrega', mesa: 'na mesa' };
/**
 * A forma pode ser RECEBIDA (entrar no caixa)? O convênio não (vai para a conta do cliente; quem chama trata à parte).
 * Lote 8 (telas por canal): só as LIGADAS. Até o lote 7 as 4 antigas eram aceitas mesmo desligadas, porque o garçom e o
 * motoboy mostravam até as desligadas; agora todas as telas listam pelo cadastro (Fomito.formasDoCanal) e a forma
 * desligada não aparece. Tela antiga em cache que ainda ofereça uma desligada recebe 400 com o aviso para atualizar
 * (nada é gravado: é o caminho seguro). A correção na mesma forma de uma venda que já entrou continua valendo
 * (regras.conferirPagamento com relancamento; ponte.espelhar no relançamento).
 */
const recebivel = (f) => !!f && f.tipo !== 'convenio' && f.ativa === true;

/**
 * Confere a forma de um recebimento e devolve a forma do cadastro.
 * canal (opcional): online/cardapio, entrega/motoboy, balcao/retirada/frente, mesa/garcom/conta → 400 se a forma
 * não é aceita nesse canal. "Pago no app" (tipo app) só no pagamento antecipado (antecipado: true).
 */
async function conferirForma(codigo, { canal = null, antecipado = false, c = null } = {}) {
  const f = await porCodigo(codigo, { c });
  if (f && f.tipo !== 'convenio' && !f.ativa) falhar(400, `A forma ${f.nome} está desligada. Atualize a página e escolha outra forma de pagamento.`);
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
    /* Lote 9c (revisão): TODAS as que não são convênio, também as desligadas. A correção na mesma forma de uma venda
       que já entrou (relancamento) continua valendo depois de desligar; sem a forma aqui, "Entra no caixa" da tela
       recusava o que o servidor aceita. Quem diz se a forma pode ser recebida é conferirForma/destinoDoPagamento. */
    if (!f || f.tipo === 'convenio') continue;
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

/* Lote 9c (revisão): trava as LINHAS dos caixas, na ordem do id, em vez de LOCK TABLE caixa_contas SHARE ROW EXCLUSIVE.
   Com a trava da tabela, um pagamento que já tinha travado a linha do caixa (mov.travarCaixa) e ia gravar o saldo nela
   esperava a edição, que esperava a linha: deadlock (40P01). Travando linha a linha, a edição só espera o pagamento
   terminar. Caixa novo criado no meio não muda nada (ele ainda não está em forma nenhuma e o "recebe" dele é recalculado
   por quem o criou). */
async function travarCaixas(c) {
  await c.query('SELECT id FROM caixa_contas ORDER BY id FOR UPDATE');
}

/* Uma transação que trava caixas e formas: se mesmo assim o PostgreSQL apontar deadlock (40P01, por exemplo com uma
   transferência entre dois caixas), tenta de novo uma vez; a transação desfeita não gravou nada. */
async function txComCaixas(fn) {
  try {
    return await db.tx(fn);
  } catch (e) {
    if (e?.code !== '40P01') throw e;
    return db.tx(fn);
  }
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

/* Lote 7: o acerto pelo "recebe" (lote 5b, acertarPeloRecebe) saiu: agora o cadastro manda (ver preparar) */


/* ---------- Lote 7: o cadastro pela tela (Configurações › Caixa › Formas de pagamento) ----------
   A partir daqui o CADASTRO MANDA: a lista de caixas de cada forma é editada aqui (ou em Caixas › "Formas que entram
   aqui") e o "recebe" dos caixas é recalculado a partir dela. Ordem das travas: caixa_contas antes de formas_pagamento. */
const TAXA_BP_MAX = 2000;      // 20%
const TAXA_FIXA_MAX = 1000;    // R$ 10,00 (lote 10b, revisão final; a confirmar com o dono)
const PRAZO_MAX = 365;

/** As formas para as telas (estado): as ligadas, com o que cada tela precisa para listar pelo canal */
async function paraTelas() {
  /* Todas (as desligadas com ativa: false): as telas listam só as ligadas, mas o nome de uma desligada ainda aparece no histórico */
  return (await lista()).map((f) => ({ codigo: f.codigo, nome: f.nome, descricao: f.descricao, icone: f.icone, tipo: f.tipo, grupo: f.grupo, canais: f.canais, ativa: f.ativa }));
}

/** Os códigos já usados (pagamentos no caixa ou pedidos): o tipo deles fica travado */
async function codigosEmUso(c = db) {
  const { rows } = await c.query(`SELECT DISTINCT forma AS codigo FROM caixa_movimentos WHERE forma IS NOT NULL
    UNION SELECT DISTINCT dados->>'pag' FROM pedidos WHERE dados ? 'pag' AND dados->>'pag' IS NOT NULL`);
  return new Set(rows.map((x) => x.codigo));
}

/** A tela de Configurações: as formas (todas), os tipos e os canais */
async function paraConfig() {
  const emUso = await codigosEmUso();
  return {
    formas: (await lista()).map((f) => ({ ...f, tipoTravado: ['dinheiro', 'convenio'].includes(f.tipo) || emUso.has(f.codigo) })),
    tipos: TIPOS, canais: CANAIS, limites: { taxaBp: TAXA_BP_MAX, taxaFixa: TAXA_FIXA_MAX, prazo: PRAZO_MAX },
  };
}

/** Confere e limpa o que veio da tela */
function lerForma(corpo, antes) {
  const nome = texto(corpo.nome, 60);
  if (!nome) falhar(400, 'Informe o nome da forma de pagamento.');
  const tipo = corpo.tipo === undefined && antes ? antes.tipo : String(corpo.tipo || '');
  if (!TIPOS[tipo]) falhar(400, 'Escolha o tipo da forma de pagamento.');
  const canais = Array.isArray(corpo.canais) ? [...new Set(corpo.canais.filter((k) => CANAIS.includes(k)))] : (antes?.canais || []);
  if (!canais.length) falhar(400, 'Escolha pelo menos um canal onde a forma aparece.');
  /* Lote 9c (revisão): o pedido do cardápio online pode ser entrega ou retirada; o servidor confere a forma pelo canal do
     pedido (entrega ou balcão). Forma no online sem os dois: o cliente escolhia e o pedido era recusado. */
  if (canais.includes('online') && !(canais.includes('entrega') && canais.includes('balcao'))) falhar(400, 'Para aparecer no cardápio online a forma precisa valer também na entrega e na retirada.');
  const caixas = Array.isArray(corpo.caixas) ? [...new Set(corpo.caixas.map(Number).filter((k) => Number.isSafeInteger(k) && k > 0))] : (antes?.caixas || []);
  const caixaPadrao = corpo.caixaPadrao === undefined ? (antes?.caixaPadrao ?? null) : (corpo.caixaPadrao == null || corpo.caixaPadrao === '' ? null : Number(corpo.caixaPadrao));
  if (caixaPadrao != null && !caixas.includes(caixaPadrao)) falhar(400, 'O caixa padrão precisa estar entre os caixas em que a forma entra.');
  const taxaBp = corpo.taxaBp === undefined ? (antes?.taxaBp ?? 0) : Math.round(Number(corpo.taxaBp));
  if (!(Number.isSafeInteger(taxaBp) && taxaBp >= 0 && taxaBp <= TAXA_BP_MAX)) falhar(400, 'A taxa precisa estar entre 0% e 20%.');
  const taxaFixa = corpo.taxaFixa === undefined ? (antes?.taxaFixa ?? 0) : Math.round(Number(corpo.taxaFixa));
  if (!(Number.isSafeInteger(taxaFixa) && taxaFixa >= 0 && taxaFixa <= TAXA_FIXA_MAX)) falhar(400, 'A taxa fixa precisa estar entre R$ 0,00 e R$ 10,00.');
  const prazoDias = corpo.prazoDias === undefined ? (antes?.prazoDias ?? 0) : Math.round(Number(corpo.prazoDias));
  if (!(Number.isSafeInteger(prazoDias) && prazoDias >= 0 && prazoDias <= PRAZO_MAX)) falhar(400, 'O prazo precisa estar entre 0 e 365 dias.');
  const prazoTipo = (corpo.prazoTipo ?? antes?.prazoTipo) === 'uteis' ? 'uteis' : 'corridos';
  return { nome, descricao: texto(corpo.descricao ?? antes?.descricao ?? '', 120), tipo, canais, caixas, caixaPadrao, taxaBp, taxaFixa, prazoDias, prazoTipo, ativa: corpo.ativa === undefined ? (antes?.ativa ?? true) : corpo.ativa === true };
}

/**
 * Cria (codigo null) ou edita uma forma (só o administrador). Valida: um dinheiro e um convênio só (o sistema), tipo
 * travado depois do primeiro uso, caixas ativos e o padrão dentro da lista, faixas da taxa e do prazo. Na mesma
 * transação: o "recebe" dos caixas recalculado e o espelho do cardápio regravado (versão + 1: as telas buscam de novo).
 * Auditoria: quem, quando, antes e depois. A mudança vale para os próximos pagamentos (a venda guarda a fotografia).
 */
async function salvarForma(codigo, corpo = {}, usuario = null) {
  /* Lote 10b (revisão final; a confirmar com o dono): só o administrador (a rota confere antes; aqui de novo) */
  if (usuario?.perfil !== 'admin') falhar(403, 'Só o administrador muda as formas de pagamento.');
  const { auditar } = require('./caixa/auditoria');
  const feito = await txComCaixas(async (c) => {
    await travarCaixas(c); // caixa_contas antes das formas
    await travarFormas(c);
    const antes = codigo ? (await ler(c)).mapa.get(String(codigo)) : null;
    if (codigo && !antes) falhar(404, 'Forma de pagamento não encontrada.');
    /* Lote 9c (revisão): o convênio é controlado em Convênios; aqui ele não liga, desliga nem muda de canal */
    const f = lerForma(antes?.tipo === 'convenio' ? { ...corpo, ativa: antes.ativa, canais: antes.canais } : corpo, antes);
    if (!antes &&['dinheiro', 'convenio'].includes(f.tipo)) falhar(400, f.tipo === 'dinheiro' ? 'Já existe a forma Dinheiro: só pode haver uma.' : 'O convênio é do sistema e já existe.');
    if (antes && f.tipo !== antes.tipo) {
      if (['dinheiro', 'convenio'].includes(antes.tipo) || ['dinheiro', 'convenio'].includes(f.tipo)) falhar(400, 'O tipo desta forma não pode ser alterado.');
      if ((await codigosEmUso(c)).has(antes.codigo)) falhar(400, 'O tipo não pode mais ser alterado: a forma já foi usada em pagamentos.');
    }
    if (f.tipo === 'convenio' && f.caixas.length) falhar(400, 'O convênio não entra em caixa: é cobrado no fechamento do convênio.');
    if (f.caixas.length) {
      const { rows } = await c.query('SELECT id FROM caixa_contas WHERE ativo AND id = ANY($1::int[])', [f.caixas]);
      if (rows.length !== f.caixas.length) falhar(400, 'Um dos caixas escolhidos não existe ou está desativado.');
    }
    const valores = [f.nome, f.descricao, f.tipo, f.ativa, f.canais, f.caixas, f.caixaPadrao, f.taxaBp, f.taxaFixa, f.prazoDias, f.prazoTipo];
    let linha;
    if (antes) {
      ({ rows: [linha] } = await c.query(`UPDATE formas_pagamento SET nome = $2, descricao = $3, tipo = $4, ativa = $5, canais = $6, caixas = $7, caixa_padrao = $8,
        taxa_bp = $9, taxa_fixa = $10, prazo_dias = $11, prazo_tipo = $12, atualizado_em = now() WHERE codigo = $1 RETURNING *`, [antes.codigo, ...valores]));
    } else {
      const { rows: [{ id }] } = await c.query("SELECT nextval(pg_get_serial_sequence('formas_pagamento', 'id'))::int AS id");
      ({ rows: [linha] } = await c.query(`INSERT INTO formas_pagamento (id, codigo, nome, descricao, tipo, ativa, canais, caixas, caixa_padrao, taxa_bp, taxa_fixa, prazo_dias, prazo_tipo, icone, ordem)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, (SELECT COALESCE(max(ordem), 0) + 1 FROM formas_pagamento)) RETURNING *`,
      [id, `f${id}`, ...valores, ICONE_DO_TIPO[f.tipo] || 'cartao']));
    }
    await recalcularRecebe(c);
    const gravado = await gravarEspelho(c, { sempre: true });
    const depois = daLinha(linha);
    await auditar(c, { por: usuario?.nome || 'Administrador', acao: antes ? 'editar' : 'criar', alvo: 'forma', alvoId: depois.codigo, antes: antes || null, depois });
    return { forma: depois, gravado };
  });
  invalidar();
  aplicarEspelho(feito.gravado);
  return feito.forma;
}
const ICONE_DO_TIPO = { dinheiro: 'dinheiro', pix: 'pix', credito: 'cartao', debito: 'cartao', vale_refeicao: 'cartao', vale_alimentacao: 'cartao', app: 'telefone', convenio: 'conta', outro: 'cartao' };

/**
 * Caixas › "Formas que entram aqui": o caixa passa a estar exatamente nas formas da lista (as que não são convênio).
 * Saiu de uma forma em que era o padrão: ela volta a "Caixa de quem recebe". O "recebe" do caixa sai do cadastro.
 * Dentro da transação de contas.salvar (que já travou o caixa).
 */
async function definirFormasDoCaixa(c, id, codigos) {
  await travarFormas(c);
  const quero = new Set((codigos || []).map(String));
  const { rows } = await c.query("SELECT id, codigo, caixas, caixa_padrao FROM formas_pagamento WHERE tipo <> 'convenio' ORDER BY id");
  for (const f of rows) {
    const tem = (f.caixas || []).map(Number).includes(Number(id));
    if (quero.has(f.codigo) && !tem) await c.query('UPDATE formas_pagamento SET caixas = caixas || $2::int, atualizado_em = now() WHERE id = $1', [f.id, id]);
    if (!quero.has(f.codigo) && tem) {
      await c.query(`UPDATE formas_pagamento SET caixas = array_remove(caixas, $2::int), caixa_padrao = CASE WHEN caixa_padrao = $2::int THEN NULL ELSE caixa_padrao END,
        atualizado_em = now() WHERE id = $1`, [f.id, id]);
    }
  }
  await recalcularRecebe(c, [Number(id)]); // o espelho do cardápio não muda (ele não tem os caixas)
}

/**
 * O que a versão anterior (que não conhece formas_pagamento) pode ter feito nos caixas, acertado na subida:
 *   • caixa desativado (ou excluído) que ainda está em formas → sai delas (se era o padrão, a forma volta a
 *     "Caixa de quem recebe"), como tirarCaixa faria;
 *   • caixa ativo que não está em forma nenhuma e tem "recebe" (criado ou reativado por ela) → entra nas formas dos
 *     grupos que recebe, como sincronizarCaixa faria, em vez de ter o "recebe" apagado.
 * Nos caixas que o cadastro já conhece, o cadastro continua mandando (recalcularRecebe depois).
 * Devolve { tirados, incluidos } (ids). Na transação, com caixas e formas travados.
 */
async function acertarCaixasDaVersaoAnterior(c) {
  const { rows: contas } = await c.query('SELECT id, ativo, recebe FROM caixa_contas ORDER BY id');
  const { rows: fs } = await c.query("SELECT caixas FROM formas_pagamento WHERE tipo <> 'convenio'");
  const emForma = new Set(fs.flatMap((f) => (f.caixas || []).map(Number)));
  const ativos = new Set(contas.filter((k) => k.ativo).map((k) => k.id));
  const tirados = [...emForma].filter((id) => !ativos.has(id)).sort((a, b) => a - b);
  for (const id of tirados) await tirarCaixa(c, id);
  const incluidos = [];
  for (const k of contas) {
    const grupos = (k.recebe || []).filter((g) => GRUPOS_DO_CAIXA.includes(g));
    if (!k.ativo || emForma.has(k.id) || !grupos.length) continue;
    const { rowCount } = await c.query(`UPDATE formas_pagamento SET caixas = caixas || $1::int, atualizado_em = now()
      WHERE grupo = ANY($2::text[]) AND NOT ($1::int = ANY(caixas))`, [k.id, grupos]);
    if (rowCount) incluidos.push(k.id);
  }
  return { tirados, incluidos };
}

/**
 * Ao ligar o servidor (depois da loja e dos caixas): a carga única e o espelho do cardápio em dia.
 * Lote 7: o cadastro manda; o "recebe" de cada caixa ativo é refeito a partir das formas, com aviso no terminal.
 * Lote 9c (revisão): antes disso, o que a versão anterior fez nos caixas (criou, desativou, reativou) entra no cadastro
 * (acertarCaixasDaVersaoAnterior): um caixa criado por ela não perde o "recebe" e um desativado sai das formas.
 */
async function preparar() {
  const r = await cargaB1();
  if (!r) {
    const feito = await txComCaixas(async (c) => {
      await travarCaixas(c);
      await travarFormas(c);
      const acerto = await acertarCaixasDaVersaoAnterior(c);
      return { ...acerto, recebe: await recalcularRecebe(c) };
    });
    if (feito.tirados.length) console.warn(`⚠ Caixa(s) desativado(s) fora do cadastro tirado(s) das formas de pagamento: ${feito.tirados.join(', ')}.`);
    if (feito.incluidos.length) console.warn(`⚠ Caixa(s) novo(s) ou reativado(s) fora do cadastro incluído(s) nas formas do que recebem: ${feito.incluidos.join(', ')}.`);
    if (feito.recebe) console.warn(`⚠ "Recebe" de ${feito.recebe} caixa(s) refeito pelo cadastro das formas de pagamento (um caixa foi mudado fora dele, por exemplo pela versão anterior).`);
    await espelharCardapio();
  }
  invalidar();
  return r;
}

module.exports = {
  TIPOS, CANAIS, GRUPOS_DO_CAIXA, grupoDoTipo,
  lista, porCodigo, tipo, grupo, doCanal, aceitaCaixa, opcoesDe, padraoDe, invalidar,
  ANTIGAS, recebivel, conferirForma, recebiveisDoCanal, nomes, formasDosCaixas,
  paraTelas, paraConfig, codigosEmUso, salvarForma, definirFormasDoCaixa, TAXA_BP_MAX, TAXA_FIXA_MAX,
  espelho, espelharCardapio, recalcularRecebe, sincronizarCaixa, tirarCaixa,
  cargaB1, preparar,
};
