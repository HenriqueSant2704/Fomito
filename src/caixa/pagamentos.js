// Pagamentos da loja remontados a partir do caixa novo (fase C, P2: o "adaptador").
//
// Devolve os pagamentos NO MESMO FORMATO de caixas.dados.movimentos (o JSON do caixa antigo), para o servidor
// e as telas continuarem iguais enquanto a origem dos dados troca por baixo (passos P3 a P6).
// Um pagamento = as linhas de caixa_movimentos com o mesmo detalhes.ref no turno:
//   • entrega com taxa: duas linhas por versão (lanche e taxa); o valor é a soma;
//   • correção: versão nova (chave cx<turno>:<ref>:<versão>) que "substitui" a anterior, cancelada.
//     A última versão é o pagamento de agora; correcoes[] = detalhes.correcao de cada versão, em ordem;
//   • a última versão cancelada como desfeita (venda rápida), estorno (pedido pago e cancelado) ou juntada (a conta foi
//     paga numa forma só, 24/12) vira "desfeita".
// Venda paga com convênio não entra em caixa nenhum (lacuna 6). No turno marcado (P4) ela fica guardada no
// próprio pedido ou na comanda, com o id do turno (convenioGravado); nos turnos antigos, vem do JSON (convenioDoJson).
// Sangria e suprimento do caixa antigo só existem em turnos de antes da fase 2 (que continuam lendo o JSON): ficam de fora.
const crypto = require('crypto');
const db = require('../db');
const contasCaixa = require('../../public/compartilhado/js/contas-caixa.js');

/**
 * Marca por turno (fase C): só o turno aberto com dados.contabilidade = 'nova' usa o caixa novo como fonte única.
 * Turno sem a marca (os antigos e o que estiver aberto na publicação) segue inteiro no caminho antigo, pelo JSON.
 */
const turnoNovo = (turno) => turno?.dados?.contabilidade === 'nova';

/* Linhas gravadas antes do P1 não têm tipo nem hora: o tipo sai da categoria e a hora, do lançamento */
const TIPO_DA_CATEGORIA = { venda_delivery: 'entrega', taxa_entrega: 'entrega', venda_salao: 'comanda', venda_balcao: 'balcao', revenda: 'rapida', convenio: 'convenio' };

const SQL_LINHAS = `
  SELECT m.id, m.caixa, k.nome AS caixa_nome, m.valor, m.forma, m.descricao, m.pedido, m.comanda, m.usuario, m.status, m.cancelado,
         m.substitui, m.chave, m.detalhes, m.criado_em, cat.codigo
  FROM caixa_movimentos m JOIN caixa_contas k ON k.id = m.caixa LEFT JOIN caixa_categorias cat ON cat.id = m.categoria
  WHERE m.origem = 'venda' AND m.detalhes ? 'ref'`;

/** Versão e se é a linha da taxa, pela chave (cx<turno>:<ref>:<versão>[:taxa]) */
/* Etapa 5 · lote 6: a linha do serviço da mesa (:serv) também faz parte do pagamento; extra = qualquer linha à parte */
const partes = (chave) => { const p = String(chave || '').split(':'); return { versao: Number(p[2]) || 0, taxa: p[3] === 'taxa', serv: p[3] === 'serv', extra: p[3] != null }; };

/* Conta registrada em partes que foi paga numa forma só (Miguel, 24/12): as partes que saíram do caixa */
const MOTIVO_JUNTADA = 'Pagamento juntado em uma forma só: ';

/** O "desfeita" do caixa antigo, a partir do cancelamento (o motivo volta a ser o que a tela mostrava) */
function desfeitaDe(cancelado) {
  if (!cancelado) return null;
  const motivo = String(cancelado.motivo || '');
  /* Cancelamento de antes do P1 (sem tipo): reconhece pelo começo do motivo */
  const tipo = cancelado.tipo || (/^Venda rápida desfeita/.test(motivo) ? 'desfeita' : /^Estorno · /.test(motivo) ? 'estorno' : 'correcao');
  /* Venda rápida desfeita ou venda da Frente de caixa desfeita (Etapa 3, "Venda desfeita: …") */
  if (tipo === 'desfeita') return { em: cancelado.em, por: cancelado.por, motivo: motivo.replace(/^Venda (rápida )?desfeita: /, '') };
  if (tipo === 'juntada') return { em: cancelado.em, por: cancelado.por, motivo: motivo.replace(MOTIVO_JUNTADA, ''), juntada: true };
  if (tipo === 'estorno') return { em: cancelado.em, por: cancelado.por, motivo: motivo.replace(/^Estorno · pedido #\d+ cancelado: /, 'Pedido cancelado: '), estorno: true };
  return null;
}

/** Um pagamento a partir das linhas dele (todas as versões) */
function remontarUm(linhas) {
  const versoes = new Map();
  for (const x of linhas) {
    const { versao } = partes(x.chave);
    if (!versoes.has(versao)) versoes.set(versao, []);
    versoes.get(versao).push(x);
  }
  /* A ordem das versões é a da cadeia "substitui": cada correção lança a versão seguinte (maior + 1) no lugar da anterior */
  const ordem = [...versoes.keys()].sort((a, b) => a - b).map((v) => versoes.get(v));
  const principal = (grupo) => grupo.find((x) => !partes(x.chave).extra) || grupo.find((x) => !partes(x.chave).taxa) || grupo[0];
  const atual = ordem[ordem.length - 1];
  const p0 = principal(atual);
  const d = p0.detalhes || {};
  const p = { id: d.ref, hora: d.hora ?? new Date(p0.criado_em).getTime(), tipo: d.tipo || TIPO_DA_CATEGORIA[p0.codigo] || null };
  if (p0.pedido != null) p.pedido = p0.pedido;
  if (p0.comanda != null) p.comanda = p0.comanda;
  if (d.divisao != null) p.divisao = d.divisao;
  if (d.antecipado) p.antecipado = true; // pedido pago antes (recebido pela loja, não pelo motoboy)
  if (d.frente) p.frente = true; // venda direta da Frente de caixa (Etapa 3)
  /* A taxa sozinha (entrega que só cobrou a taxa) guarda a descrição com o prefixo */
  p.ref = partes(p0.chave).taxa ? String(p0.descricao || '').replace(/^Taxa de entrega · /, '') : p0.descricao;
  p.forma = p0.forma;
  p.valor = atual.reduce((s, x) => s + Number(x.valor), 0) / 100;
  /* Serviço da mesa (lote 6): a parte do serviço e os pesos por garçom voltam para a correção e a redivisão */
  const servs = atual.filter((x) => partes(x.chave).serv);
  if (servs.length) {
    p.servico = servs.reduce((s, x) => s + Number(x.valor), 0) / 100;
    if (servs[0].detalhes?.servico?.pesos) p.servicoPor = servs[0].detalhes.servico.pesos;
    if (servs[0].detalhes?.servico?.bp != null) p.servicoBp = servs[0].detalhes.servico.bp;
  }
  if (d.recebido != null) p.recebido = d.recebido;
  if (d.troco != null) p.troco = d.troco;
  if (d.taxaParte != null) p.taxaParte = d.taxaParte; // entrega recebida em partes: a fatia da taxa desta parte (17/12)
  if (d.ajuste) p.ajuste = d.ajuste;
  if (d.telefone) p.telefone = d.telefone;
  if (d.cliente) p.cliente = d.cliente;
  if (d.itens) p.descricao = d.itens;
  if (d.estoque) p.estoque = d.estoque;
  if (p0.usuario != null) p.por = p0.usuario;
  p.caixa = p0.caixa;
  p.caixaNome = p0.caixa_nome;
  const correcoes = ordem.map((g) => principal(g).detalhes?.correcao).filter(Boolean);
  if (correcoes.length) p.correcoes = correcoes;
  /* Todas as linhas da versão atual canceladas sem versão nova: foi desfeita ou estornada */
  if (atual.every((x) => x.status === 'cancelado')) {
    const desfeita = desfeitaDe(p0.cancelado);
    if (desfeita) p.desfeita = desfeita;
  }
  return p;
}

/** Agrupa as linhas por pagamento (turno + ref) */
function remontar(linhas) {
  const grupos = new Map();
  for (const x of linhas) {
    const k = `${x.detalhes.turno}:${x.detalhes.ref}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(x);
  }
  return [...grupos.values()].map(remontarUm);
}

/* Mesma ordem do JSON: pela hora e, no mesmo instante, pelo número do fim do id (m<hora>-<posição>) */
const posicao = (id) => Number(String(id).split('-').pop()) || 0;
const emOrdem = (lista) => lista.sort((a, b) => (a.hora - b.hora) || (posicao(a.id) - posicao(b.id)));

/**
 * Turnos antigos (sem a marca): vendas pagas com convênio, que não entram em caixa nenhum, vêm do JSON do turno.
 * Filtro opcional: { ref } ou { comanda } (procura em qualquer turno).
 */
async function convenioDoJson(c, { turno = null, ref = null, comanda = null } = {}) {
  if (comanda != null) {
    const { rows } = await c.query(`
      SELECT x FROM caixas t, jsonb_array_elements(t.dados->'movimentos') x
      WHERE t.dados->'movimentos' @> $1::jsonb AND x->>'forma' = 'convenio' AND x->>'comanda' = $2 ORDER BY t.id`,
    [JSON.stringify([{ comanda: Number(comanda), forma: 'convenio' }]), String(Number(comanda))]);
    return rows.map((r) => r.x);
  }
  const { rows } = await c.query(`
    SELECT x FROM caixas t, jsonb_array_elements(t.dados->'movimentos') x
    WHERE t.id = $1 AND x->>'forma' = 'convenio' ${ref != null ? 'AND x->>\'id\' = $2' : ''}`, ref != null ? [Number(turno), String(ref)] : [Number(turno)]);
  return rows.map((r) => r.x);
}

/** O pagamento guardado no pedido ou na comanda, sem a ligação com o turno (o formato do JSON) */
const semTurno = ({ turno: _t, estornado: _e, ...m }) => m;

/**
 * Turno marcado (lacuna 6, P4): vendas pagas com convênio, guardadas com o id do turno
 * no pedido (dados.pagamentoConvenio) ou na comanda (dados.pagamentosConvenio). Filtro: { turno, ref } ou { comanda }.
 * Pedido tirado do convênio com o turno ainda aberto fica com "estornado" e sai da lista, como saía do JSON.
 */
async function convenioGravado(c, { turno = null, ref = null, comanda = null } = {}) {
  if (comanda != null) {
    const { rows } = await c.query(`SELECT x FROM comandas, jsonb_array_elements(dados->'pagamentosConvenio') x
      WHERE numero = $1 AND dados ? 'pagamentosConvenio'`, [Number(comanda)]);
    return rows.map((r) => semTurno(r.x));
  }
  const { rows } = await c.query(`
    SELECT dados->'pagamentoConvenio' AS x FROM pedidos
    WHERE dados ? 'pagamentoConvenio' AND dados->'pagamentoConvenio'->>'turno' = $1 AND NOT (dados->'pagamentoConvenio' ? 'estornado')
    UNION ALL
    SELECT x FROM comandas, jsonb_array_elements(dados->'pagamentosConvenio') x
    WHERE dados ? 'turnoConvenio' AND dados->>'turnoConvenio' = $1`, [String(turno)]);
  return rows.map((r) => r.x).filter((x) => ref == null || x.id === String(ref)).map(semTurno);
}

/** Vendas pagas com convênio de um turno: do JSON (turno antigo) e do pedido ou da comanda (turno marcado) */
const convenioDoTurno = async (c, filtro) => [...(await convenioDoJson(c, filtro)), ...(await convenioGravado(c, filtro))];

/** Os pagamentos de um turno (a linha de caixas), no formato de caixas.dados.movimentos */
async function doTurno(c = db, turnoId) {
  const { rows } = await c.query(`${SQL_LINHAS} AND m.detalhes->>'turno' = $1 ORDER BY m.id`, [String(turnoId)]);
  return emOrdem([...remontar(rows), ...(await convenioDoTurno(c, { turno: turnoId }))]);
}

/** Um pagamento do turno pelo id dele (m.id do caixa antigo = detalhes.ref), ou null */
async function porRef(c = db, turnoId, ref) {
  const { rows } = await c.query(`${SQL_LINHAS} AND m.detalhes->>'turno' = $1 AND m.detalhes->>'ref' = $2 ORDER BY m.id`, [String(turnoId), String(ref)]);
  if (rows.length) return remontarUm(rows);
  return (await convenioDoTurno(c, { turno: turnoId, ref }))[0] || null;
}

/**
 * Os pagamentos de uma comanda fechada (pelo número), com a parte do convênio, na ordem em que foram feitos.
 * turno: o turno em que a comanda foi paga, quando quem chama já sabe (ex.: correção no turno aberto).
 */
async function daComanda(c = db, numero, { turno = null } = {}) {
  const n = Number(numero);
  if (!Number.isInteger(n)) return [];
  const { rows } = await c.query(`${SQL_LINHAS} AND m.comanda = $1 ORDER BY m.id`, [n]);
  /* A parte do convênio da comanda paga num turno marcado fica gravada nela (lacuna 6). Só procura nos JSON de
     todos os turnos quando não achou e o turno não é sabidamente marcado: varrer o histórico fica mais lento
     conforme ele cresce (revisão da fase C), e numa mesa de turno marcado sem convênio não acharia nada mesmo. */
  const gravado = await convenioGravado(c, { comanda: n });
  const convenio = gravado.length || turnoNovo(turno) ? gravado : await convenioDoJson(c, { comanda: n });
  return emOrdem([...remontar(rows), ...convenio]).filter((m) => m.tipo === 'comanda');
}

/** Os pagamentos de um turno pelo caminho dele: marcado → caixa novo (adaptador); antigo → o JSON do turno */
const listaDoTurno = async (c, turno) => (turnoNovo(turno) ? doTurno(c, turno.id) : turno.dados.movimentos || []);

/** Versão da lista de pagamentos: muda com qualquer mudança nela (novo, correção, desfeita, nome trocado) */
const versaoDaLista = (movs) => crypto.createHash('sha1').update(JSON.stringify(movs)).digest('base64url').slice(0, 16);

/**
 * Fase C, P6: o que o Caixa do dia precisa a cada atualização no lugar da lista inteira de pagamentos:
 * o resumo das vendas (a mesma conta da tela), quantos cartões tem "Pagamentos do dia" e a versão da lista,
 * para a tela pedir a lista de novo (GET /api/caixa/pagamentos) só quando ela mudou e o bloco está aberto.
 */
/* 07/12 (revisão): descontosDoDia = os descontos com as correções de valor, para a linha "Vendas do dia" da página Caixas
   bater com a página do dia (o resumoVendas, que vai para o fechamento, fica como era) */
const resumoDoTurno = (movs) => ({ ...contasCaixa.resumoVendas(movs), qtdPagamentos: contasCaixa.qtdPagamentos(movs), versao: versaoDaLista(movs),
  descontosDoDia: contasCaixa.descontosComCorrecoes(movs) });

/**
 * Troca de nome de garçom ou motoboy com o turno marcado aberto: as vendas dele no turno (tipo 'comanda' ou 'entrega')
 * passam a ter o nome novo no "por", como o JSON fazia. O "por" sai de caixa_movimentos.usuario e, na venda paga com
 * convênio (que não entra em caixa), do pagamento guardado no pedido ou na comanda.
 */
async function renomear(c, turnoId, tipo, de, para) {
  const turno = String(turnoId);
  await c.query(`UPDATE caixa_movimentos SET usuario = $4
    WHERE origem IN ('venda', 'taxa') AND detalhes ? 'ref' AND detalhes->>'turno' = $1 AND detalhes->>'tipo' = $2 AND usuario = $3`, [turno, tipo, de, para]); // lote 3c: a taxa acompanha
  await c.query(`UPDATE pedidos SET dados = jsonb_set(dados, '{pagamentoConvenio,por}', to_jsonb($4::text))
    WHERE dados ? 'pagamentoConvenio' AND dados->'pagamentoConvenio'->>'turno' = $1
      AND dados->'pagamentoConvenio'->>'tipo' = $2 AND dados->'pagamentoConvenio'->>'por' = $3`, [turno, tipo, de, para]);
  await c.query(`UPDATE comandas SET dados = jsonb_set(dados, '{pagamentosConvenio}', (
      SELECT jsonb_agg(CASE WHEN x->>'tipo' = $2 AND x->>'por' = $3 THEN x || jsonb_build_object('por', $4::text) ELSE x END ORDER BY i)
      FROM jsonb_array_elements(dados->'pagamentosConvenio') WITH ORDINALITY AS t(x, i)))
    WHERE dados ? 'turnoConvenio' AND dados->>'turnoConvenio' = $1
      AND dados->'pagamentosConvenio' @> jsonb_build_array(jsonb_build_object('tipo', $2::text, 'por', $3::text))`, [turno, tipo, de, para]);
}

/* 07/12 (Visão geral e Relatórios › Vendas): o mesmo remontar, para as vendas de um período (src/caixa/vendas.js) */
module.exports = { MOTIVO_JUNTADA, SQL_LINHAS, remontarUm, convenioDoTurno, turnoNovo, doTurno, porRef, daComanda, convenioDoJson, convenioGravado, renomear, listaDoTurno, versaoDaLista, resumoDoTurno };
