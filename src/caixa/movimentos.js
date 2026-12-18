// Movimentos do caixa: toda entrada e saída de dinheiro. São a ÚNICA fonte do saldo.
//   saldo do caixa = entradas ativas − saídas ativas (o saldo guardado em caixa_contas anda junto,
//   na mesma transação, com o caixa travado; conferir() refaz a soma e acusa diferença).
// Nada é apagado: lançou errado, cancela com motivo. O cancelado continua no extrato, riscado,
// e não entra no saldo nem nos totais.
const db = require('../db');
const { falhar, texto } = require('../util');
const { pode } = require('../permissoes');
const { centavos, reais, dia, hojeDaLoja, diaValido, periodo } = require('./dinheiro');
const { auditar, historico } = require('./auditoria');
const travas = require('./travas');
const anexos = () => require('./anexos'); // comprovantes (fase 4); carregado na hora para não dar volta nos require
const sessoes = () => require('./sessoes'); // idem (sessoes.js usa este arquivo)
const formasCad = require('../formas'); // Etapa 5 · lote 2: tipo e grupo de cada forma vêm do cadastro

/* As formas de antes da Etapa 5 (todas existem no cadastro; ficam como reserva se o cadastro não tiver o código) */
const FORMAS = ['dinheiro', 'pix', 'debito', 'credito', 'vale', 'app'];
const ORIGENS = ['manual', 'venda', 'repasse', 'ajuste_abertura', 'ajuste_fechamento', 'saldo_inicial', 'estorno', 'ajuste_diferenca', 'taxa'];

const COLUNAS = `m.id, m.caixa, m.sessao, m.direcao, m.origem, m.valor, m.data::text AS data, m.criado_em, m.categoria, m.forma,
  m.descricao, m.pedido, m.comanda, m.repasse, m.substitui, m.detalhes, m.status, m.cancelado, m.usuario`;

const doMov = (x) => ({
  id: Number(x.id), caixa: x.caixa, sessao: x.sessao, direcao: x.direcao, origem: x.origem, valor: Number(x.valor),
  data: x.data, criadoEm: new Date(x.criado_em).getTime(), categoria: x.categoria, forma: x.forma, descricao: x.descricao,
  pedido: x.pedido, comanda: x.comanda, repasse: x.repasse, substitui: x.substitui == null ? null : Number(x.substitui),
  detalhes: x.detalhes, status: x.status, cancelado: x.cancelado, usuario: x.usuario,
});
const efeito = (m) => (m.direcao === 'entrada' ? 1 : -1) * Number(m.valor);

/* ---------- Saldo por forma ----------
   Um caixa pode guardar dinheiro, cartão e Pix juntos (ex.: o Caixa 1 que recebe tudo, a bolsa do motoboy
   com a maquininha dele). O "deveria ter" da abertura e do fechamento é só o DINHEIRO; cartão e Pix se
   conferem à parte. Movimento sem forma (repasse antigo, ajuste, saldo inicial) é dinheiro. */
const GRUPOS = ['dinheiro', 'cartao', 'pix', 'outros'];
const grupoForma = (f) => (f === 'pix' ? 'pix' : f === 'credito' || f === 'debito' ? 'cartao' : f === 'vale' || f === 'app' ? 'outros' : 'dinheiro');
/* Etapa 5 · lote 2: o grupo vem do cadastro (formas_pagamento.grupo, gerado pelo tipo). Ex.: "Crédito Stone" (f12, tipo
   crédito) é cartão. Código fora do cadastro (ou o convênio): a regra de antes. */
const SQL_GRUPO_ANTES = "CASE WHEN m.forma = 'pix' THEN 'pix' WHEN m.forma IN ('credito', 'debito') THEN 'cartao' WHEN m.forma IN ('vale', 'app') THEN 'outros' ELSE 'dinheiro' END";
const SQL_GRUPO = `COALESCE((SELECT CASE WHEN fp.grupo IN ('dinheiro', 'cartao', 'pix', 'outros') THEN fp.grupo END FROM formas_pagamento fp WHERE fp.codigo = m.forma), ${SQL_GRUPO_ANTES})`;
/* O tipo da forma do movimento (credito, debito, pix, vale_refeicao...): os totais da conferência somam por tipo */
const SQL_TIPO = 'COALESCE((SELECT fp.tipo FROM formas_pagamento fp WHERE fp.codigo = m.forma), m.forma)';
/** O grupo de uma forma pelo cadastro (c: na transação); fora do cadastro, a regra de antes */
async function grupoDe(c, forma) {
  const f = forma ? await formasCad.porCodigo(forma, { c }) : null;
  return f && GRUPOS.includes(f.grupo) ? f.grupo : grupoForma(forma);
}
/** Formas de um grupo, para filtrar no banco (dinheiro inclui os movimentos sem forma) */
const SQL_DINHEIRO = "(m.forma IS NULL OR m.forma = 'dinheiro')";

/** Saldo de cada caixa separado por forma: { [id]: { dinheiro, cartao, pix, outros } } (centavos) */
async function saldosPorForma(c, ids) {
  const r = {};
  for (const id of ids) r[id] = { dinheiro: 0, cartao: 0, pix: 0, outros: 0 };
  if (!ids.length) return r;
  const { rows } = await c.query(`
    SELECT m.caixa, ${SQL_GRUPO} AS grupo, sum(CASE WHEN m.direcao = 'entrada' THEN m.valor ELSE -m.valor END) AS saldo
    FROM caixa_movimentos m WHERE m.caixa = ANY($1::int[]) AND m.status = 'ativo' GROUP BY 1, 2`, [ids]);
  for (const x of rows) r[x.caixa][x.grupo] = Number(x.saldo);
  return r;
}
/** Só o dinheiro (o que se conta na abertura e no fechamento) de um caixa */
async function saldoDinheiro(c, caixa) {
  const { rows: [x] } = await c.query(`SELECT COALESCE(sum(CASE WHEN direcao = 'entrada' THEN valor ELSE -valor END), 0) AS s
    FROM caixa_movimentos m WHERE caixa = $1 AND status = 'ativo' AND ${SQL_DINHEIRO}`, [caixa]);
  return Number(x.s);
}

/* ---------- Quem pode o quê ----------
   Administrador: tudo. Atendente (o "operador" do Lucas): só nos caixas marcados para ele, e só
   mexe no que é do dia (ou da sessão aberta, nos caixas que abrem e fecham).
   Etapa 4: "Usar todos os caixas" (caixa.todos) libera os caixas não marcados; "Revisar fechamento, travar mês,
   alterar dias anteriores" (financeiro.gerenciar) libera mexer no que não é do dia. O administrador tem as duas. */
const ehAdmin = (u) => u?.perfil === 'admin';
const todosOsCaixas = (u) => pode(u, 'caixa.todos');
const gerencia = (u) => pode(u, 'financeiro.gerenciar');
function podeVer(u, conta) {
  if (todosOsCaixas(u)) return;
  if (!(u?.perfil === 'atendente' && conta.atendente)) falhar(403, `Seu acesso não permite movimentar o caixa ${conta.nome}.`);
}

async function travarCaixa(c, id) {
  const { rows } = await c.query('SELECT * FROM caixa_contas WHERE id = $1 FOR UPDATE', [Number(id)]);
  if (!rows[0]) falhar(404, 'Caixa não encontrado.');
  return rows[0];
}

async function sessaoAberta(c, caixa) {
  const { rows } = await c.query('SELECT id FROM caixa_sessoes WHERE caixa = $1 AND aberta', [caixa]);
  return rows[0]?.id || null;
}

/**
 * Grava um movimento já conferido no caixa TRAVADO (travarCaixa na mesma transação),
 * atualiza o saldo e registra na auditoria. Base de tudo: manual, venda, repasse e ajustes.
 */
async function gravar(c, conta, mov, por, { livre = false, semSessao = false, podeFechado = false } = {}) {
  /* livre: só a migração dos fechamentos antigos (o passado já aconteceu: não confere saldo nem caixa desativado)
     semSessao: ajuste de revisão de um fechamento de mês travado (entra hoje, fora de qualquer sessão)
     podeFechado (pedido do Miguel, 11/12): entrada, saída ou repasse pela tela com o caixa FECHADO. Com o caixa aberto,
     entra na sessão aberta como sempre; fechado, fica fora de qualquer sessão (no dia da loja) e já muda o saldo:
     o "deveria ter" da próxima abertura conta com ele */
  if (!conta.ativo && !livre) falhar(409, `O caixa ${conta.nome} está desativado.`);
  await travas.exigirAberto(c, mov.data);
  let sessao = mov.sessao ?? null;
  if (conta.controla_sessao && mov.origem !== 'saldo_inicial' && !semSessao) {
    sessao = sessao || (await sessaoAberta(c, conta.id));
    if (!sessao && !livre && !podeFechado) falhar(409, `${conta.nome} está fechado. Abra o caixa para lançar nele.`);
  }
  if (!(Number.isSafeInteger(mov.valor) && mov.valor > 0)) falhar(400, 'Valor inválido para o caixa.');
  const delta = efeito(mov);
  const saldo = Number(conta.saldo) + delta;
  if (!livre && delta < 0 && saldo < 0 && !conta.permite_negativo) falhar(409, `Não há saldo suficiente em ${conta.nome}: tem ${reais(conta.saldo)}.`);
  /* Saída de dinheiro num caixa que também guarda cartão ou Pix: o dinheiro sozinho não pode ficar negativo */
  if (!livre && delta < 0 && !conta.permite_negativo) {
    const g = await grupoDe(c, mov.forma);
    const tem = (await saldosPorForma(c, [conta.id]))[conta.id][g];
    if (tem + delta < 0) {
      const nome = { dinheiro: 'dinheiro', cartao: 'cartão', pix: 'Pix', outros: 'saldo nessa forma' }[g];
      falhar(409, `Não há ${nome} suficiente em ${conta.nome}: tem ${reais(Math.max(0, tem))}${g === 'dinheiro' ? ' em dinheiro' : ''}.`);
    }
  }
  const { rows: [linha] } = await c.query(
    `INSERT INTO caixa_movimentos (caixa, sessao, direcao, origem, valor, data, categoria, forma, descricao, pedido, comanda, repasse, substitui, detalhes, usuario, chave, criado_em)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, COALESCE($17, now()))
     RETURNING ${COLUNAS.replace(/m\./g, '')}`,
    [conta.id, sessao, mov.direcao, mov.origem, mov.valor, mov.data, mov.categoria ?? null, mov.forma ?? null, mov.descricao || '',
      mov.pedido ?? null, mov.comanda ?? null, mov.repasse ?? null, mov.substitui ?? null, mov.detalhes ?? null, por || null, mov.chave ?? null,
      mov.criadoEm ? new Date(mov.criadoEm) : null]);
  await c.query('UPDATE caixa_contas SET saldo = saldo + $2 WHERE id = $1', [conta.id, delta]);
  conta.saldo = saldo;
  const m = doMov(linha);
  await auditar(c, { por, acao: 'lancar', alvo: 'movimento', alvoId: m.id, depois: m });
  if (m.direcao === 'saida' && m.pedido != null) esquecerReceber(); // lote 10b: devolução de pedido (o "A receber" guardado tira a venda)
  return m;
}

/**
 * Desfaz o efeito de um movimento no caixa travado (cancelar). Também respeita o "não fica negativo".
 * tipo (opcional, pagamentos da loja): correcao | desfeita | estorno. Fica no cancelado, para remontar o pagamento depois.
 */
async function estornar(c, conta, m, { por, motivo, livre = false, tipo = null }) {
  const data = m.data || (await c.query('SELECT data::text AS data FROM caixa_movimentos WHERE id = $1', [m.id])).rows[0]?.data;
  await travas.exigirAberto(c, data);
  const delta = -efeito(m);
  const saldo = Number(conta.saldo) + delta;
  if (!livre && delta < 0 && saldo < 0 && !conta.permite_negativo) {
    falhar(409, `Cancelar deixaria ${conta.nome} com saldo negativo (${reais(saldo)}). Cancele antes a saída que usou esse dinheiro.`);
  }
  const cancelado = { em: Date.now(), por, motivo, ...(tipo ? { tipo } : {}) };
  await c.query("UPDATE caixa_movimentos SET status = 'cancelado', cancelado = $2 WHERE id = $1", [m.id, cancelado]);
  await c.query('UPDATE caixa_contas SET saldo = saldo + $2 WHERE id = $1', [conta.id, delta]);
  conta.saldo = saldo;
  await auditar(c, { por, acao: 'cancelar', alvo: 'movimento', alvoId: m.id, antes: { status: 'ativo' }, depois: { status: 'cancelado' }, motivo });
  esquecerReceber(); // lote 10b: estorno (o "A receber" guardado por 5 s da página Caixas é refeito na próxima)
}
/* Lote 10b (revisão final): o "A receber" guardado (receber.js, 5 s) não mostra uma venda estornada ou devolvida */
const esquecerReceber = () => require('./receber').esquecer();

async function categoriaManual(c, id, direcao) {
  /* Dinheiro final (07/12): sem categoria (ou com uma que não é número), 400 com a mensagem; antes o NaN ia para o banco (500) */
  if (!Number.isInteger(Number(id)) || !(Number(id) > 0 && Number(id) <= 2147483647)) falhar(400, 'Escolha a categoria.');
  const { rows: [k] } = await c.query('SELECT * FROM caixa_categorias WHERE id = $1', [Number(id)]);
  if (!k || !k.ativo) falhar(400, 'Escolha a categoria.');
  if (k.travada) falhar(400, `A categoria ${k.nome} é só do sistema.`);
  if (k.direcao !== 'ambas' && k.direcao !== direcao) falhar(400, `A categoria ${k.nome} é de ${k.direcao === 'entrada' ? 'entrada' : 'saída'}.`);
  return k.id;
}

async function porChave(chave) {
  const { rows } = await db.query(`SELECT ${COLUNAS} FROM caixa_movimentos m WHERE chave = $1`, [chave]);
  return rows[0] ? { ...doMov(rows[0]), repetido: true } : null;
}

/** Lançamento manual (entrada ou saída) feito pela tela. */
async function lancarManual(corpo, usuario) {
  const por = usuario?.nome || 'Equipe';
  const direcao = corpo.direcao;
  if (!['entrada', 'saida'].includes(direcao)) falhar(400, 'Informe se é entrada ou saída.');
  const valor = centavos(corpo.valor);
  if (!(valor > 0)) falhar(400, 'Informe o valor.');
  if (valor > 100000000) falhar(400, 'Valor alto demais para um lançamento.');
  const forma = corpo.forma ? String(corpo.forma) : null;
  /* Etapa 5 · lote 2: qualquer forma do cadastro (menos o convênio), além das de antes */
  const doCadastro = forma ? await formasCad.porCodigo(forma) : null;
  if (forma && !FORMAS.includes(forma) && (!doCadastro || doCadastro.tipo === 'convenio')) falhar(400, 'Forma de pagamento inválida.');
  /* Sem data: o dia da loja (o mesmo do caixa aberto e do filtro "Hoje"; revisão de 07/12) */
  const hoje = hojeDaLoja();
  let data = corpo.data || hoje;
  if (!diaValido(data)) falhar(400, 'Data inválida.');
  if (data > dia()) falhar(400, 'Não é possível lançar com data no futuro.'); // o limite continua sendo o relógio
  const chave = texto(corpo.chave, 80) || null;
  if (chave) { const ja = await porChave(chave); if (ja) return ja; }
  const comprovantes = anexos().lerLista(corpo.anexos);
  try {
    return await db.tx(async (c) => {
      const conta = await travarCaixa(c, corpo.caixa);
      podeVer(usuario, conta);
      if (chave) { const { rows } = await c.query('SELECT 1 FROM caixa_movimentos WHERE chave = $1', [chave]); if (rows[0]) return null; }
      /* Caixa que abre e fecha, aberto: o lançamento é sempre do dia do caixa aberto (o "dia da loja", que pode passar da meia-noite).
         Fechado (pedido do Miguel, 11/12): lança mesmo assim, fora de qualquer sessão, com a regra da data dos caixas que não fecham */
      const { rows: [s] } = conta.controla_sessao
        ? await c.query("SELECT dados->>'dia' AS dia FROM caixa_sessoes WHERE caixa = $1 AND aberta", [conta.id]) : { rows: [] };
      const fechado = conta.controla_sessao && !s;
      if (s) data = s.dia || hoje;
      else if (!gerencia(usuario) && data !== hoje) falhar(403, 'Só o administrador lança com data de outro dia.');
      const categoria = await categoriaManual(c, corpo.categoria, direcao);
      if (direcao === 'saida' && conta.exige_comprovante && !comprovantes.length) falhar(400, `${conta.nome} pede a foto do comprovante nas saídas. Anexe a nota ou o recibo.`);
      const m = await gravar(c, conta, { direcao, origem: 'manual', valor, data, categoria, forma, descricao: texto(corpo.descricao, 200), chave,
        ...(fechado ? { detalhes: { caixaFechado: true } } : {}) }, por, { podeFechado: true });
      if (comprovantes.length) await anexos().gravar(c, comprovantes, { movimento: m.id }, por);
      return { ...m, anexos: comprovantes.length };
    }) || porChave(chave);
  } catch (err) {
    /* Dois envios iguais ao mesmo tempo: o segundo devolve o primeiro, em vez de lançar de novo */
    if (err.code === '23505' && chave) return porChave(chave);
    throw err;
  }
}

/* Lê o movimento, trava o caixa dele e lê de novo travado (ordem fixa: caixa, depois movimento) */
async function travarMovimento(c, id) {
  const n = Number(id);
  if (!Number.isSafeInteger(n)) falhar(404, 'Movimento não encontrado.');
  const { rows: [antes] } = await c.query('SELECT caixa FROM caixa_movimentos WHERE id = $1', [n]);
  if (!antes) falhar(404, 'Movimento não encontrado.');
  const conta = await travarCaixa(c, antes.caixa);
  const { rows: [linha] } = await c.query(`SELECT ${COLUNAS} FROM caixa_movimentos m WHERE id = $1 FOR UPDATE`, [n]);
  return { conta, m: doMov(linha) };
}

/** O atendente só mexe no que é dele: caixa marcado para ele e lançamento do dia (ou da sessão aberta). */
async function podeMexer(c, usuario, conta, m) {
  podeVer(usuario, conta);
  if (gerencia(usuario)) return;
  if (conta.controla_sessao && m.sessao) {
    const aberta = await sessaoAberta(c, conta.id);
    if (!aberta || m.sessao !== aberta) falhar(403, 'Este caixa já foi fechado: só o administrador pode alterar este lançamento.');
  } else if (m.data !== hojeDaLoja() && m.data !== dia()) falhar(403, 'Lançamento de outro dia: só o administrador pode alterá-lo.');
}

/** Edita o que não muda o saldo: descrição e categoria. Valor, forma ou caixa: cancela e lança de novo. */
async function editar(id, corpo, usuario) {
  const por = usuario?.nome || 'Equipe';
  return db.tx(async (c) => {
    const { conta, m } = await travarMovimento(c, id);
    if (m.status === 'cancelado') falhar(409, 'Esse lançamento foi cancelado.');
    if (m.origem !== 'manual') falhar(409, 'Só lançamentos manuais podem ser editados.');
    await travas.exigirAberto(c, m.data);
    await podeMexer(c, usuario, conta, m);
    const descricao = corpo.descricao === undefined ? m.descricao : texto(corpo.descricao, 200);
    const categoria = corpo.categoria === undefined ? m.categoria : await categoriaManual(c, corpo.categoria, m.direcao);
    if (descricao === m.descricao && categoria === m.categoria) falhar(400, 'Nada foi alterado.');
    await c.query('UPDATE caixa_movimentos SET descricao = $2, categoria = $3 WHERE id = $1', [m.id, descricao, categoria]);
    await auditar(c, { por, acao: 'editar', alvo: 'movimento', alvoId: m.id, antes: { descricao: m.descricao, categoria: m.categoria }, depois: { descricao, categoria } });
    return { ...m, descricao, categoria };
  });
}

/**
 * Cancela um lançamento (com motivo). Repasse cancela os DOIS lados juntos, nunca um só.
 * Ajustes de abertura/fechamento e saldo inicial têm caminho próprio.
 */
/** Saída "Estorno do pedido #N" lançada pelo cancelamento de um pedido pago num caixa que já fechou */
const ehDevolucaoDePedido = (m) => m.origem === 'estorno' && !!m.detalhes?.devolucao;

async function cancelar(id, corpo, usuario) {
  const por = usuario?.nome || 'Equipe';
  const motivo = texto(corpo?.motivo, 200);
  if (!motivo) falhar(400, 'Informe o motivo do cancelamento.');
  return db.tx(async (c) => {
    const { conta, m } = await travarMovimento(c, id);
    if (m.status === 'cancelado') falhar(409, 'Esse lançamento já foi cancelado.');
    if (m.origem === 'saldo_inicial') falhar(409, 'O saldo inicial se altera no cadastro do caixa (Configurações › Caixas).');
    if (m.origem === 'ajuste_abertura' || m.origem === 'ajuste_fechamento') falhar(409, 'Diferença de caixa se corrige em Histórico de fechamentos → Revisar fechamento.');
    if (m.origem === 'ajuste_diferenca') falhar(409, 'Ajuste da diferença se desfaz em Histórico de fechamentos, no fechamento daquele dia.');
    if (m.origem === 'venda') falhar(409, 'Venda se corrige pelo pagamento do pedido ou da mesa.');
    /* Etapa 5 · lote 3: a taxa da forma sai e volta junto com a venda */
    if (m.origem === 'taxa') falhar(409, 'A taxa da maquininha acompanha a venda: corrija ou desfaça o pagamento da venda.');
    /* Devolução de pedido pago num caixa que já fechou (chave pedido:N:devolucao): é parte do cancelamento do pedido.
       Cancelar só a saída deixaria o pedido cancelado sem a devolução registrada (terceira revisão da junção). */
    if (ehDevolucaoDePedido(m)) falhar(409, `Esta devolução faz parte do cancelamento do pedido #${m.pedido ?? m.detalhes?.pedido} e não pode ser cancelada aqui.`);
    await podeMexer(c, usuario, conta, m);
    /* Lançamento de uma sessão já fechada cuja diferença a abertura seguinte acertou: cancelar contaria duas vezes */
    if (m.sessao && m.sessao !== (await sessaoAberta(c, conta.id))) {
      const acertada = await sessoes().aberturaDepoisComDiferenca(c, conta.id, m.sessao);
      if (acertada) falhar(409, sessoes().msgAcertadaNaAbertura(conta, acertada));
    }
    if (m.repasse) {
      /* Os dois lados do repasse: trava os caixas sempre na mesma ordem (o menor id primeiro) */
      const { rows: lados } = await c.query(`SELECT ${COLUNAS} FROM caixa_movimentos m WHERE repasse = $1 AND status = 'ativo' ORDER BY caixa`, [m.repasse]);
      for (const lado of lados.map(doMov)) {
        const contaLado = lado.caixa === conta.id ? conta : await travarCaixa(c, lado.caixa);
        await estornar(c, contaLado, lado, { por, motivo });
      }
      await c.query("UPDATE caixa_repasses SET status = 'cancelado' WHERE id = $1", [m.repasse]);
      await auditar(c, { por, acao: 'cancelar', alvo: 'repasse', alvoId: m.repasse, motivo });
    } else {
      await estornar(c, conta, m, { por, motivo });
    }
    return { ...m, status: 'cancelado', cancelado: { em: Date.now(), por, motivo } };
  });
}

/* ---------- Extrato (tela Movimentações) ---------- */

/** Caixas que a pessoa pode ver (todos com "Usar todos os caixas"; senão os marcados para o atendente) */
async function caixasVisiveis(usuario) {
  const { rows } = await db.query(`SELECT id FROM caixa_contas ${todosOsCaixas(usuario) ? '' : 'WHERE atendente'} ORDER BY id`);
  return rows.map((x) => x.id);
}

const lista = (v) => String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean);

/* Filtro "Tipo" › Corrigidos e Com ajuste de valor (Etapa 1): só vendas. O valor do ajuste é conferido
   como número antes da conversão (CASE), para um JSON diferente não derrubar a consulta. */
const MARCAS = {
  corrigidos: "(m.origem = 'venda' AND m.detalhes ? 'correcao')",
  ajuste: `(m.origem = 'venda' AND CASE WHEN jsonb_typeof(m.detalhes->'ajuste'->'diferenca') = 'number'
    THEN (m.detalhes->'ajuste'->>'diferenca')::numeric <> 0 ELSE false END)`,
};

/**
 * Extrato com filtros. Devolve os movimentos (mais novos primeiro), os totais do filtro
 * (cancelados nunca somam) e, quando a sequência não quebra, o saldo inicial, o final e o acumulado.
 *   caixas: "1,3" (vazio = todos) · direcao · periodo/de/ate · origem · categoria · forma · usuario · sessao
 *   busca: texto (até 60 caracteres) procurado na descrição, em quem lançou e no nome da categoria.
 *   marca: corrigidos (venda cujo pagamento foi corrigido: a versão traz detalhes.correcao) | ajuste (venda com
 *          desconto ou acréscimo: detalhes.ajuste.diferenca ≠ 0). A mesma regra do antigo "Pagamentos do dia".
 *   ignorarRepasses=1 só esconde os repasses da lista e dos totais: o saldo do caixa não muda.
 *   cancelados=1 mostra os cancelados (riscados).
 */
/* Sem "Ver saldos" (decisão do dono de 07/12, PLANO seção 23): só os lançamentos do dia da loja, sem os totais
   (entradas, saídas e consolidado, que com o filtro certo dão o saldo) e sem saldo inicial, final ou acumulado.
   usuario nulo (servidor, testes): como sempre. */
const veSaldos = (usuario) => !usuario || pode(usuario, 'caixa.saldos');
/** "O dia" de quem não vê saldos: do dia da loja (que vira de madrugada) até hoje no calendário */
const doDia = () => {
  const hoje = dia();
  const daLoja = require('../turno').diaDaLoja();
  return { periodo: 'personalizado', de: daLoja < hoje ? daLoja : hoje, ate: hoje };
};

async function listar(q, usuario, { limite = 1000 } = {}) {
  if (!veSaldos(usuario)) q = { ...q, ...doDia() };
  const visiveis = await caixasVisiveis(usuario);
  const pedidos = lista(q.caixas).map(Number).filter(Number.isInteger);
  if (pedidos.some((id) => !visiveis.includes(id))) falhar(403, 'Seu acesso não permite ver um dos caixas escolhidos.');
  const caixas = pedidos.length ? pedidos : visiveis;
  const todos = !pedidos.length || visiveis.every((id) => pedidos.includes(id));
  const umCaixa = caixas.length === 1;
  const p = periodo(q);
  const codigos = new Set(Object.keys(await formasCad.nomes())); // Etapa 5 · lote 2: filtro por qualquer forma do cadastro

  const onde = ['m.caixa = ANY($1::int[])', 'm.data BETWEEN $2 AND $3'];
  const params = [caixas, p.de, p.ate];
  const add = (sql, v) => { params.push(v); onde.push(sql.replace('?', `$${params.length}`)); };
  const filtros = {
    direcao: ['entrada', 'saida'].includes(q.direcao) ? q.direcao : null,
    origem: lista(q.origem).filter((o) => ORIGENS.includes(o)),
    categoria: lista(q.categoria).map(Number).filter(Number.isInteger),
    forma: lista(q.forma).filter((f) => FORMAS.includes(f) || codigos.has(f)),
    usuario: texto(q.usuario, 60) || null,
    sessao: Number.isInteger(Number(q.sessao)) && q.sessao ? Number(q.sessao) : null,
    comprovante: ['com', 'sem'].includes(q.comprovante) ? q.comprovante : null,
    busca: texto(q.busca, 60) || null,
    marca: Object.hasOwn(MARCAS, String(q.marca)) ? String(q.marca) : null,
  };
  if (filtros.direcao) add('m.direcao = ?', filtros.direcao);
  if (filtros.origem.length) add('m.origem = ANY(?::text[])', filtros.origem);
  if (filtros.categoria.length) add('m.categoria = ANY(?::int[])', filtros.categoria);
  if (filtros.forma.length) add('m.forma = ANY(?::text[])', filtros.forma);
  if (filtros.usuario) add('m.usuario = ?', filtros.usuario);
  if (filtros.sessao) add('m.sessao = ?', filtros.sessao);
  if (filtros.comprovante) onde.push(`${filtros.comprovante === 'sem' ? 'NOT ' : ''}EXISTS (${TEM_ANEXO})`);
  if (filtros.busca) {
    /* % e _ digitados são procurados como texto, não como curinga do ILIKE */
    params.push(`%${filtros.busca.replace(/[\\%_]/g, (x) => `\\${x}`)}%`);
    const n = `$${params.length}`;
    onde.push(`(m.descricao ILIKE ${n} ESCAPE '\\' OR m.usuario ILIKE ${n} ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM caixa_categorias bc WHERE bc.id = m.categoria AND bc.nome ILIKE ${n} ESCAPE '\\'))`);
  }
  if (filtros.marca) onde.push(MARCAS[filtros.marca]); // SQL fixo da lista, sem nada vindo da tela
  const ignorarRepasses = q.ignorarRepasses === '1' || q.ignorarRepasses === true;
  if (ignorarRepasses) onde.push("m.origem <> 'repasse'");
  const comCancelados = q.cancelados === '1' || q.cancelados === true;

  const { rows } = await db.query(
    `SELECT ${COLUNAS}, (SELECT count(*) FROM caixa_anexos a WHERE ${ANEXO_DO_MOV}) AS anexos FROM caixa_movimentos m WHERE ${onde.join(' AND ')} ${comCancelados ? '' : "AND m.status = 'ativo'"}
     ORDER BY m.data DESC, m.id DESC LIMIT ${limite + 1}`, params);
  const { rows: [t] } = await db.query(
    `SELECT COALESCE(sum(valor) FILTER (WHERE direcao = 'entrada'), 0) AS entradas,
            COALESCE(sum(valor) FILTER (WHERE direcao = 'saida'), 0) AS saidas, count(*) AS qtd
     FROM caixa_movimentos m WHERE ${onde.join(' AND ')} AND m.status = 'ativo'`, params);
  const totais = { entradas: Number(t.entradas), saidas: Number(t.saidas), qtd: Number(t.qtd) };
  totais.resultado = totais.entradas - totais.saidas;

  /* Saldo inicial e final: com UM caixa ou TODOS, sem filtro que quebre a sequência.
     "Ignorar repasses" num caixa só quebra (some um lado); com todos, o repasse soma zero. */
  const quebra = filtros.direcao || filtros.origem.length || filtros.categoria.length || filtros.forma.length || filtros.usuario || filtros.sessao || filtros.comprovante || filtros.busca || filtros.marca;
  const comSaldo = !quebra && (umCaixa || todos) && !(ignorarRepasses && !todos);
  let saldoInicial = null, saldoFinal = null;
  if (comSaldo) {
    const saldoAte = async (sql, d) => Number((await db.query(
      `SELECT COALESCE(sum(CASE WHEN direcao = 'entrada' THEN valor ELSE -valor END), 0) AS s
       FROM caixa_movimentos WHERE caixa = ANY($1::int[]) AND status = 'ativo' AND data ${sql} $2`, [caixas, d])).rows[0].s);
    saldoInicial = await saldoAte('<', p.de);
    saldoFinal = await saldoAte('<=', p.ate);
  }
  const itens = rows.slice(0, limite).map((x) => ({ ...doMov(x), anexos: Number(x.anexos) }));
  await marcarJuntas(itens);
  await marcarPartes(itens); // 17/12: vendas pagas em partes (etiqueta na lista)
  /* Saldo acumulado (depois de cada linha): só com um caixa e sem nada escondido */
  if (comSaldo && umCaixa && !ignorarRepasses) {
    let s = saldoFinal;
    for (const m of itens) { m.saldoDepois = s; if (m.status === 'ativo') s -= efeito(m); }
  }
  /* Sessões (abertura → fechamento) dos caixas escolhidos que tiveram movimento no período: opções do filtro Sessão */
  const { rows: ses } = await db.query(
    `SELECT s.id, s.caixa, s.aberta, s.aberta_em, s.fechada_em, s.aberta_por, s.dados->>'dia' AS dia FROM caixa_sessoes s
     WHERE s.caixa = ANY($1::int[]) AND (s.id = $4 OR s.id IN (SELECT DISTINCT sessao FROM caixa_movimentos WHERE caixa = ANY($1::int[]) AND data BETWEEN $2 AND $3 AND sessao IS NOT NULL))
     ORDER BY s.aberta_em DESC LIMIT 200`, [caixas, p.de, p.ate, filtros.sessao || 0]);
  const sessoes = ses.map((s) => ({ id: s.id, caixa: s.caixa, aberta: s.aberta, abertaEm: new Date(s.aberta_em).getTime(), fechadaEm: s.fechada_em ? new Date(s.fechada_em).getTime() : null, abertaPor: s.aberta_por, dia: s.dia }));
  if (!veSaldos(usuario)) {
    for (const m of itens) delete m.saldoDepois;
    return { periodo: p, caixas, todos, itens, mais: rows.length > limite, totais: null, saldoInicial: null, saldoFinal: null, acumulado: false, filtros, ignorarRepasses, comCancelados, sessoes, soDoDia: true };
  }
  return { periodo: p, caixas, todos, itens, mais: rows.length > limite, totais, saldoInicial, saldoFinal, acumulado: comSaldo && umCaixa && !ignorarRepasses, filtros, ignorarRepasses, comCancelados, sessoes };
}

/* Receber várias contas juntas (ajustes finais, 07/12): o lançamento não guarda a marca "recebida junto com…"; ela vem do
   pedido (m.pedido = num) ou da comanda (m.comanda = numero) da venda, numa consulta só para a página inteira (nada de
   uma consulta por linha). Só nas vendas: a taxa e o estorno não levam a marca. Vai sem a chave e o conteúdo do envio
   (ficam no servidor) e sem as partes de cada conta. Movimentações é só da equipe: o cliente não vê nada disso. */
async function marcarJuntas(itens, c = db) {
  const vendas = itens.filter((m) => m.origem === 'venda' && (m.pedido != null || m.comanda != null));
  if (!vendas.length) return itens;
  const pedidos = [...new Set(vendas.filter((m) => m.pedido != null).map((m) => Number(m.pedido)))];
  const comandas = [...new Set(vendas.filter((m) => m.pedido == null).map((m) => Number(m.comanda)))];
  const { rows } = await c.query(`SELECT 'pedido' AS tipo, num AS n, dados->'recebidoJunto' AS j FROM pedidos
      WHERE num = ANY($1::int[]) AND dados ? 'recebidoJunto'
    UNION ALL SELECT 'mesa', numero, dados->'recebidoJunto' FROM comandas WHERE numero = ANY($2::int[]) AND dados ? 'recebidoJunto'`, [pedidos, comandas]);
  const marca = new Map();
  for (const x of rows) {
    if (!Array.isArray(x.j?.contas)) continue;
    marca.set(`${x.tipo}:${x.n}`, {
      em: x.j.em ?? null, por: x.j.por ?? null, total: x.j.total ?? null,
      contas: x.j.contas.map((k) => ({ tipo: k.tipo, id: k.id, ...(k.numero ? { numero: k.numero } : {}), rotulo: k.rotulo, valor: k.valor })),
    });
  }
  for (const m of vendas) {
    const j = marca.get(m.pedido != null ? `pedido:${m.pedido}` : `mesa:${m.comanda}`);
    if (j) m.recebidoJunto = j;
  }
  return itens;
}

/* ---------- Receber em partes (Miguel, 17/12) ----------
   Uma venda paga em mais de uma forma (ex.: R$ 17 no Pix e R$ 100 em dinheiro) vira um lançamento por forma, todos com o
   mesmo pedido (ou a mesma comanda) e o mesmo dia da loja (detalhes.turno). Cada pagamento tem o seu detalhes.ref (a taxa
   de entrega vai numa linha à parte com o mesmo ref). Aqui só se LÊ: nada muda no saldo, na sessão nem no fechamento. */
const SQL_PARTES = `m.origem = 'venda' AND m.direcao = 'entrada' AND m.status = 'ativo' AND m.detalhes ? 'ref' AND m.detalhes ? 'turno'`;

/** Lista: marca as vendas pagas em partes (partesQtd = quantas formas), numa consulta só para a página inteira */
async function marcarPartes(itens, c = db) {
  const vendas = itens.filter((m) => m.origem === 'venda' && m.detalhes?.turno != null && (m.pedido != null || m.comanda != null));
  if (!vendas.length) return itens;
  const pedidos = [...new Set(vendas.filter((m) => m.pedido != null).map((m) => Number(m.pedido)))];
  const comandas = [...new Set(vendas.filter((m) => m.pedido == null).map((m) => Number(m.comanda)))];
  const { rows } = await c.query(`SELECT CASE WHEN m.pedido IS NOT NULL THEN 'p' || m.pedido ELSE 'c' || m.comanda END AS k, m.detalhes->>'turno' AS turno,
      count(DISTINCT m.detalhes->>'ref')::int AS qtd
    FROM caixa_movimentos m WHERE ${SQL_PARTES} AND (m.pedido = ANY($1::int[]) OR (m.pedido IS NULL AND m.comanda = ANY($2::int[])))
    GROUP BY 1, 2 HAVING count(DISTINCT m.detalhes->>'ref') > 1`, [pedidos, comandas]);
  const qtd = new Map(rows.map((x) => [`${x.k}:${x.turno}`, x.qtd]));
  for (const m of vendas) {
    const q = qtd.get(`${m.pedido != null ? `p${m.pedido}` : `c${m.comanda}`}:${m.detalhes.turno}`);
    if (q) m.partesQtd = q;
  }
  return itens;
}

/**
 * Detalhe: as partes da venda deste lançamento ({ total, partes: [{ id, forma, valor, caixa, caixaNome, recebido, troco, por,
 * esta, podeAbrir }], cliente, telefone, pedido, comanda }), ou null se a venda foi paga numa forma só.
 * valor em centavos (como o resto de Movimentações). podeAbrir: a pessoa vê o caixa daquela parte (abre o detalhe dela).
 */
async function partesDaVenda(m, usuario, c = db) {
  if (m.origem !== 'venda' || m.detalhes?.turno == null || (m.pedido == null && m.comanda == null)) return null;
  const { rows } = await c.query(`SELECT m.id, m.caixa, k.nome AS caixa_nome, m.valor, m.forma, m.usuario, m.descricao, m.detalhes, k.atendente
    FROM caixa_movimentos m JOIN caixa_contas k ON k.id = m.caixa
    WHERE ${SQL_PARTES} AND m.detalhes->>'turno' = $1 AND ${m.pedido != null ? 'm.pedido = $2' : 'm.pedido IS NULL AND m.comanda = $2'}
    ORDER BY m.id`, [String(m.detalhes.turno), Number(m.pedido ?? m.comanda)]);
  const porRef = new Map();
  for (const x of rows) {
    const ref = x.detalhes.ref;
    if (!porRef.has(ref)) porRef.set(ref, []);
    porRef.get(ref).push(x);
  }
  if (porRef.size < 2) return null;
  const partes = [...porRef.entries()].map(([ref, linhas]) => {
    /* A linha principal é a do lanche (a da taxa de entrega tem a descrição "Taxa de entrega · …") */
    const p0 = linhas.find((x) => !/^Taxa de entrega · /.test(String(x.descricao ?? ''))) || linhas[0];
    const d = p0.detalhes || {};
    let podeAbrir = true;
    try { podeVer(usuario, { nome: p0.caixa_nome, atendente: p0.atendente }); } catch { podeAbrir = false; }
    return {
      id: Number(linhas[0].id), forma: p0.forma, valor: linhas.reduce((s, x) => s + Number(x.valor), 0), caixa: p0.caixa, caixaNome: p0.caixa_nome,
      ...(d.recebido != null ? { recebido: d.recebido } : {}), ...(d.troco != null ? { troco: d.troco } : {}),
      por: p0.usuario, hora: d.hora ?? null, esta: ref === m.detalhes.ref, podeAbrir,
      /* 18/12: a parte paga antes da retirada/entrega e quanto dela é taxa de entrega (a linha "Taxa de entrega · …") */
      ...(d.antecipado ? { antecipado: true } : {}),
      ...(linhas.length > 1 ? { taxa: linhas.filter((x) => x !== p0).reduce((s, x) => s + Number(x.valor), 0) } : {}),
    };
  });
  let cliente = null;
  let telefone = null;
  if (m.pedido != null) {
    const { rows: [p] } = await c.query("SELECT dados->>'cliente' AS cliente, dados->>'telefone' AS telefone FROM pedidos WHERE num = $1", [Number(m.pedido)]);
    cliente = p?.cliente || null;
    telefone = p?.telefone || null;
  } else {
    const { rows: [k] } = await c.query("SELECT dados->>'nome' AS nome, dados->>'pessoa' AS pessoa FROM comandas WHERE numero = $1", [Number(m.comanda)]);
    cliente = k?.pessoa || k?.nome || null;
  }
  /* Desconto ou valor a mais da venda (fica no lançamento da 1ª parte): o detalhe de qualquer parte mostra */
  const ajuste = rows.map((x) => x.detalhes?.ajuste).find((a) => a && Number(a.diferenca)) || null;
  return { total: partes.reduce((s, x) => s + x.valor, 0), partes, ...(ajuste ? { ajuste } : {}), cliente: cliente ? String(cliente).replace(/^Balcão · /, '') : null, telefone, pedido: m.pedido ?? null, comanda: m.comanda ?? null };
}

/* O comprovante é do movimento ou do repasse dele (os dois lados do repasse mostram o mesmo) */
const ANEXO_DO_MOV = "(a.movimento = m.id OR (m.repasse IS NOT NULL AND a.repasse = m.repasse)) AND a.status = 'ativo'";
const TEM_ANEXO = `SELECT 1 FROM caixa_anexos a WHERE ${ANEXO_DO_MOV}`;

/** Um movimento com o histórico dele (auditoria) e o que ele substituiu ou quem o substituiu. */
async function detalhe(id, usuario) {
  const n = Number(id);
  if (!Number.isSafeInteger(n)) falhar(404, 'Movimento não encontrado.');
  const { rows: [linha] } = await db.query(`SELECT ${COLUNAS} FROM caixa_movimentos m WHERE id = $1`, [n]);
  if (!linha) falhar(404, 'Movimento não encontrado.');
  const { rows: [conta] } = await db.query('SELECT * FROM caixa_contas WHERE id = $1', [linha.caixa]);
  podeVer(usuario, conta);
  if (!veSaldos(usuario) && String(linha.data).slice(0, 10) < doDia().de) falhar(403, 'Seu acesso mostra só os lançamentos de hoje.');
  const m = doMov(linha);
  const { rows: subst } = await db.query('SELECT id FROM caixa_movimentos WHERE substitui = $1', [m.id]);
  const hist = await historico(db, 'movimento', m.id);
  /* Repasse: o que aconteceu com o repasse (anexar, cancelar) aparece nos dois lados */
  if (m.repasse) hist.push(...(await historico(db, 'repasse', m.repasse)).filter((h) => h.acao === 'anexar' || h.acao === 'tirar_anexo'));
  hist.sort((a, b) => a.em - b.em);
  await marcarJuntas([m]);
  const emPartes = await partesDaVenda(m, usuario); // 17/12: a venda paga em mais de uma forma
  return { ...m, ...(emPartes ? { emPartes } : {}), historico: hist, substituidoPor: subst[0] ? Number(subst[0].id) : null, anexos: await anexos().doMovimento(m) };
}

/** Confere o saldo guardado de cada caixa contra a soma dos movimentos ativos. Devolve as diferenças. */
async function conferir(c = db) {
  const { rows } = await c.query(`
    SELECT k.id, k.nome, k.saldo, COALESCE(sum(CASE WHEN m.direcao = 'entrada' THEN m.valor ELSE -m.valor END) FILTER (WHERE m.status = 'ativo'), 0) AS soma
    FROM caixa_contas k LEFT JOIN caixa_movimentos m ON m.caixa = k.id GROUP BY k.id`);
  return rows.filter((x) => Number(x.saldo) !== Number(x.soma)).map((x) => ({ id: x.id, nome: x.nome, guardado: Number(x.saldo), soma: Number(x.soma) }));
}

/** Nomes de quem já lançou (para o filtro Usuário) */
async function usuarios() {
  const { rows } = await db.query('SELECT DISTINCT usuario FROM caixa_movimentos WHERE usuario IS NOT NULL ORDER BY usuario');
  return rows.map((x) => x.usuario);
}

module.exports = { GRUPOS, grupoForma, grupoDe, SQL_GRUPO, SQL_TIPO, SQL_DINHEIRO, saldosPorForma, saldoDinheiro, FORMAS, ORIGENS, ehAdmin, todosOsCaixas, gerencia, podeVer, podeMexer, travarCaixa, sessaoAberta, gravar, estornar, lancarManual, editar, cancelar, listar, detalhe, conferir, usuarios, doMov, efeito };
