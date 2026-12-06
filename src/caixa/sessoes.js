// Sessões (abertura e fechamento) dos caixas que abrem e fecham (seção 6 do plano do Lucas):
// cada caixa que o restaurante marcou como "abre e fecha" (Caixa 1, caixa do motoboy, do garçom...).
// Cada um abre e fecha SOZINHO, com a sua contagem. O "deveria ter" é só o DINHEIRO do caixa;
// cartão e Pix que entraram nele se conferem à parte no fechamento.
//   • Só UMA sessão aberta por caixa (índice único no banco: nem dois cliques ao mesmo tempo abrem duas).
//   • Abertura: o sistema mostra o que deveria ter (o saldo do caixa) e a pessoa informa o contado.
//     Se não bater, o motivo é obrigatório e entra um AJUSTE_ABERTURA (sobra = entrada, falta = saída).
//   • Fechamento: igual, com AJUSTE_FECHAMENTO. Depois dele, o saldo do caixa = o contado.
//   • Fechada, a sessão não recebe mais lançamentos.
// Quem chama já abriu a transação e travou o caixa (mov.travarCaixa).
const { falhar, texto } = require('../util');
const { reais } = require('./dinheiro');
const { auditar } = require('./auditoria');
const mov = require('./movimentos');
const categorias = require('./categorias');

const daLinha = (s) => s && ({
  id: s.id, caixa: s.caixa, aberta: s.aberta, abertaEm: new Date(s.aberta_em).getTime(), abertaPor: s.aberta_por,
  fechadaEm: s.fechada_em ? new Date(s.fechada_em).getTime() : null, fechadaPor: s.fechada_por,
  esperado: s.esperado == null ? null : Number(s.esperado), contado: s.contado == null ? null : Number(s.contado),
  diferenca: s.diferenca == null ? null : Number(s.diferenca), dados: s.dados || {},
});

/** A sessão aberta do caixa (travada para atualizar), ou null */
async function aberta(c, caixa, { travar = false } = {}) {
  const { rows } = await c.query(`SELECT * FROM caixa_sessoes WHERE caixa = $1 AND aberta ${travar ? 'FOR UPDATE' : ''}`, [caixa]);
  return daLinha(rows[0]);
}

/** Lança o ajuste da diferença (sobra = entrada, falta = saída) ligado à sessão */
async function lancarAjuste(c, conta, { origem, diferenca, sessao, data, motivo, por, criadoEm, livre }) {
  if (!diferenca) return null;
  const categoria = await categorias.porCodigo(c, 'diferenca');
  const quando = origem === 'ajuste_abertura' ? 'na abertura' : 'no fechamento';
  return mov.gravar(c, conta, {
    direcao: diferenca > 0 ? 'entrada' : 'saida', origem, valor: Math.abs(diferenca), data, categoria, sessao, forma: 'dinheiro',
    descricao: `${diferenca > 0 ? 'Sobra' : 'Falta'} ${quando}${motivo ? `: ${motivo}` : ''}`, detalhes: { motivo }, criadoEm,
  }, por, { livre });
}

/**
 * Abre a sessão do caixa (já travado). contado em centavos; motivo obrigatório se não bater com o saldo.
 * dia = o dia do caixa (dia da loja): é a data dos lançamentos desta sessão.
 */
async function abrir(c, conta, { contado, motivo = '', por, dia, dados = {}, em = null, livre = false }) {
  if (!conta.controla_sessao) falhar(409, `${conta.nome} não abre e fecha.`);
  if (!Number.isSafeInteger(contado) || contado < 0) falhar(400, `Informe quanto tem em ${conta.nome} (pode ser R$ 0,00).`);
  if (await aberta(c, conta.id)) falhar(409, `${conta.nome} já está aberto.`);
  const esperado = await mov.saldoDinheiro(c, conta.id);
  const diferenca = contado - esperado;
  const porque = texto(motivo, 200);
  if (diferenca && !porque && !livre) falhar(400, `${conta.nome} deveria ter ${reais(esperado)}: informe o motivo da diferença.`);
  let s;
  try {
    ({ rows: [s] } = await c.query(
      `INSERT INTO caixa_sessoes (caixa, aberta_por, aberta_em, dados) VALUES ($1, $2, COALESCE($3, now()), $4) RETURNING *`,
      [conta.id, por || null, em ? new Date(em) : null, { ...dados, dia, abertura: { esperado, contado, diferenca, motivo: porque } }]));
  } catch (err) {
    if (err.code === '23505') falhar(409, `${conta.nome} já está aberto.`);
    throw err;
  }
  await lancarAjuste(c, conta, { origem: 'ajuste_abertura', diferenca, sessao: s.id, data: dia, motivo: porque, por, criadoEm: em, livre });
  await auditar(c, { por, acao: 'abrir', alvo: 'sessao', alvoId: s.id, depois: { caixa: conta.id, esperado, contado, diferenca }, motivo: porque || null });
  return daLinha(s);
}

/**
 * Fecha a sessão aberta do caixa (já travado). Se o contado não bater, motivo obrigatório e AJUSTE_FECHAMENTO:
 * depois disso o saldo do caixa = o contado. extra vai junto nos dados (cédulas, maquininha, observação).
 */
async function fechar(c, conta, { contado, motivo = '', por, extra = {}, em = null, livre = false, antesDeFechar = null }) {
  const s = await aberta(c, conta.id, { travar: true });
  if (!s) falhar(409, `${conta.nome} já está fechado.`);
  if (!Number.isSafeInteger(contado) || contado < 0) falhar(400, `Informe quanto tem em ${conta.nome}.`);
  const esperado = await mov.saldoDinheiro(c, conta.id);
  const diferenca = contado - esperado;
  const porque = texto(motivo, 300);
  if (diferenca && !porque && !livre) falhar(400, `${conta.nome} deveria ter ${reais(esperado)}: informe o motivo da diferença.`);
  await lancarAjuste(c, conta, { origem: 'ajuste_fechamento', diferenca, sessao: s.id, data: s.dados.dia, motivo: porque, por, criadoEm: em, livre });
  /* Com o saldo já igual ao contado e a sessão ainda aberta: ex.: levar o excedente ao cofre, passar o dinheiro da bolsa para a gaveta */
  const depois = antesDeFechar ? await antesDeFechar(s) : null;
  const dados = { ...s.dados, ...extra, ...(depois || {}), motivo: porque };
  await c.query(
    `UPDATE caixa_sessoes SET aberta = false, fechada_em = COALESCE($2, now()), fechada_por = $3, esperado = $4, contado = $5, diferenca = $6, dados = $7 WHERE id = $1`,
    [s.id, em ? new Date(em) : null, por || null, esperado, contado, diferenca, dados]);
  await auditar(c, { por, acao: 'fechar', alvo: 'sessao', alvoId: s.id, depois: { caixa: conta.id, esperado, contado, diferenca }, motivo: porque || null });
  return { ...s, aberta: false, fechadaPor: por, esperado, contado, diferenca, dados };
}

/**
 * Depois da sessão "sessao" (já fechada), o caixa abriu de novo COM diferença (ajuste de abertura ativo)?
 * Nesse caso a diferença daquele fechamento já foi acertada na abertura seguinte: revisar o fechamento
 * ou cancelar um lançamento dele agora contaria a mesma diferença duas vezes (e criaria uma falta que não existe).
 * Devolve o ajuste ({ valor, direcao, data }) ou null.
 */
async function aberturaDepoisComDiferenca(c, caixa, sessao) {
  /* Só a abertura IMEDIATAMENTE seguinte: a diferença de uma abertura de outro dia não tem a ver com este fechamento */
  const { rows: [a] } = await c.query(`
    WITH seguinte AS (SELECT id FROM caixa_sessoes WHERE caixa = $1 AND id > $2 ORDER BY id LIMIT 1)
    SELECT m.valor, m.direcao, m.data::text AS data FROM caixa_movimentos m JOIN seguinte s ON s.id = m.sessao
    WHERE m.origem = 'ajuste_abertura' AND m.status = 'ativo' LIMIT 1`, [caixa, sessao]);
  return a ? { valor: Number(a.valor), direcao: a.direcao, data: a.data } : null;
}

/** Mensagem para quando a diferença já foi acertada na abertura seguinte */
const msgAcertadaNaAbertura = (conta, a) => `${conta.nome} já foi aberto novamente depois desse fechamento e a diferença foi acertada na abertura `
  + `(${a.direcao === 'entrada' ? 'sobra' : 'falta'} de ${reais(a.valor)} em ${a.data.split('-').reverse().join('/')}). `
  + 'Alterar agora contaria a mesma diferença duas vezes. Se a abertura estava errada, fale com quem fez a abertura e corrija na próxima conferência.';

/** Muda dados da sessão aberta (ex.: dia da loja quando junta o caixa de ontem com o de hoje) */
async function atualizarDados(c, caixa, mudancas) {
  await c.query('UPDATE caixa_sessoes SET dados = dados || $2::jsonb WHERE caixa = $1 AND aberta', [caixa, mudancas]);
}

/**
 * Entradas e saídas de DINHEIRO de uma sessão (ativas), sem os ajustes de abertura:
 * abriu com + entrou − saiu = deveria ter. Junto, o cartão e o Pix que entraram nela (por forma).
 */
async function totais(c, sessao) {
  const { rows: [t] } = await c.query(`
    SELECT COALESCE(sum(valor) FILTER (WHERE direcao = 'entrada' AND origem <> 'ajuste_abertura' AND ${mov.SQL_DINHEIRO}), 0) AS entrou,
           COALESCE(sum(valor) FILTER (WHERE direcao = 'saida' AND origem <> 'ajuste_abertura' AND ${mov.SQL_DINHEIRO}), 0) AS saiu,
           COALESCE(sum(valor) FILTER (WHERE direcao = 'entrada' AND origem = 'venda' AND ${mov.SQL_TIPO} = 'credito'), 0) AS credito,
           COALESCE(sum(valor) FILTER (WHERE direcao = 'entrada' AND origem = 'venda' AND ${mov.SQL_TIPO} = 'debito'), 0) AS debito,
           COALESCE(sum(valor) FILTER (WHERE direcao = 'entrada' AND origem = 'venda' AND ${mov.SQL_TIPO} = 'pix'), 0) AS pix,
           COALESCE(sum(valor) FILTER (WHERE direcao = 'saida' AND origem = 'estorno' AND ${mov.SQL_TIPO} = 'credito'), 0) AS dev_credito,
           COALESCE(sum(valor) FILTER (WHERE direcao = 'saida' AND origem = 'estorno' AND ${mov.SQL_TIPO} = 'debito'), 0) AS dev_debito,
           COALESCE(sum(valor) FILTER (WHERE direcao = 'saida' AND origem = 'estorno' AND ${mov.SQL_TIPO} = 'pix'), 0) AS dev_pix,
           COALESCE(sum(CASE WHEN direcao = 'entrada' THEN valor ELSE -valor END) FILTER (WHERE origem IN ('venda', 'estorno') AND ${mov.SQL_TIPO} IN ('vale_refeicao', 'vale_alimentacao')), 0) AS vales,
           COALESCE(sum(valor) FILTER (WHERE direcao = 'saida' AND origem = 'taxa'), 0) AS taxas,
           count(*) FILTER (WHERE origem NOT IN ('ajuste_abertura', 'ajuste_fechamento', 'taxa')) AS qtd, -- a taxa acompanha a venda: não é lançamento à parte
           count(DISTINCT COALESCE(detalhes->>'ref', id::text)) FILTER (WHERE origem = 'venda') AS vendas
    FROM caixa_movimentos m WHERE sessao = $1 AND status = 'ativo'`, [sessao]);
  /* Devoluções de pedido pago num caixa que já fechou ("Estorno do pedido #N", origem estorno): saem do cartão e do Pix
     desta sessão. credito, debito e pix vêm sem as devoluções (vendas − devoluções), para o esperado da maquininha e o
     "Pix: apenas registro"; devolucoes: a linha à parte.
     Etapa 5 · lote 3: a taxa da forma NÃO sai daqui (a conferência continua bruta, como o extrato da maquininha mostra as
     vendas). No modo "lançar", o saldo do caixa (e o "Destino do cartão e do Pix") já vem sem a taxa: taxas = o que saiu
     de taxa nesta sessão, para a tela mostrar a linha "Taxa da maquininha descontada". */
  const dev = { credito: Number(t.dev_credito), debito: Number(t.dev_debito), pix: Number(t.dev_pix) };
  return {
    entrou: Number(t.entrou), saiu: Number(t.saiu), qtd: Number(t.qtd), vendas: Number(t.vendas),
    credito: Number(t.credito) - dev.credito, debito: Number(t.debito) - dev.debito, pix: Number(t.pix) - dev.pix,
    ...(dev.credito || dev.debito || dev.pix ? { devolucoes: dev } : {}),
    /* Etapa 5 · lote 2: por TIPO (todas as formas de crédito etc.); os vales só como informação, fora do esperado */
    ...(Number(t.vales) ? { vales: Number(t.vales) } : {}),
    ...(Number(t.taxas) ? { taxas: Number(t.taxas) } : {}), // lote 3c: só quando houve taxa lançada
  };
}

module.exports = { daLinha, aberta, abrir, fechar, atualizarDados, totais, aberturaDepoisComDiferenca, msgAcertadaNaAbertura };
