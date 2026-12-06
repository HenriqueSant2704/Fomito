// Fechamentos do caixa novo e a REVISÃO da diferença depois do fechamento (fase 3, seção 6.4 do plano do Lucas).
//
// Revisar (só o administrador): achou o dinheiro, ou descobriu um erro de contagem depois de fechar.
//   • Informa o novo contado (ou a nova diferença) e o motivo (obrigatório).
//   • O ajuste do fechamento daquela sessão é refeito do jeito do sistema (nada se apaga):
//       o ajuste antigo é CANCELADO e entra o novo, ligado a ele por "substitui", com a MESMA data
//       da sessão original. Diferença virou zero: só cancela. Não tinha ajuste: só cria.
//   • Cada revisão vira uma VERSÃO no histórico da sessão (dados.revisoes): contado e diferença de antes
//     e de depois, quem, quando, motivo, ajuste cancelado e ajuste novo. E vai para a auditoria.
//   • Como o saldo é a soma dos movimentos, o saldo de hoje e o dos dias seguintes se corrigem sozinhos.
//   • Mês travado: não mexe no passado. A correção entra como um ajuste NOVO na data de hoje,
//     fora de qualquer sessão, com referência à sessão original (detalhes.sessaoOriginal).
const db = require('../db');
const { falhar, texto } = require('../util');
const { centavos, reais, dia, periodo, FUSO } = require('./dinheiro');
const { auditar, historico } = require('./auditoria');
const mov = require('./movimentos');
const categorias = require('./categorias');
const travas = require('./travas');
const sessoes = require('./sessoes');

const dataCurta = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');

/* Uma sessão com o resumo: abriu com, entrou, saiu (só DINHEIRO, sem os ajustes), deveria ter, contado, diferença, versões.
   Cartão e Pix que entraram na sessão vêm à parte (conferidos no fechamento, não fazem parte do "deveria ter"). */
const RESUMO = `
  SELECT s.*, k.nome AS caixa_nome, k.papel, k.pessoa, k.pessoa_tipo, k.usuarios,
    COALESCE(sum(m.valor) FILTER (WHERE m.direcao = 'entrada' AND m.origem NOT IN ('ajuste_abertura', 'ajuste_fechamento', 'ajuste_diferenca') AND (m.forma IS NULL OR m.forma = 'dinheiro')), 0) AS entrou,
    COALESCE(sum(m.valor) FILTER (WHERE m.direcao = 'saida' AND m.origem NOT IN ('ajuste_abertura', 'ajuste_fechamento', 'ajuste_diferenca') AND (m.forma IS NULL OR m.forma = 'dinheiro')), 0) AS saiu,
    COALESCE(sum(m.valor) FILTER (WHERE m.direcao = 'entrada' AND m.origem = 'venda' AND ${mov.SQL_TIPO} = 'credito'), 0) AS credito,
    COALESCE(sum(m.valor) FILTER (WHERE m.direcao = 'entrada' AND m.origem = 'venda' AND ${mov.SQL_TIPO} = 'debito'), 0) AS debito,
    COALESCE(sum(m.valor) FILTER (WHERE m.direcao = 'entrada' AND m.origem = 'venda' AND ${mov.SQL_TIPO} = 'pix'), 0) AS pix,
    COALESCE(sum(m.valor) FILTER (WHERE m.direcao = 'saida' AND m.origem = 'estorno' AND ${mov.SQL_TIPO} = 'credito'), 0) AS dev_credito,
    COALESCE(sum(m.valor) FILTER (WHERE m.direcao = 'saida' AND m.origem = 'estorno' AND ${mov.SQL_TIPO} = 'debito'), 0) AS dev_debito,
    COALESCE(sum(m.valor) FILTER (WHERE m.direcao = 'saida' AND m.origem = 'estorno' AND ${mov.SQL_TIPO} = 'pix'), 0) AS dev_pix,
    COALESCE(sum(CASE WHEN m.direcao = 'entrada' THEN m.valor ELSE -m.valor END) FILTER (WHERE m.origem IN ('venda', 'estorno') AND ${mov.SQL_TIPO} IN ('vale_refeicao', 'vale_alimentacao')), 0) AS vales,
    COALESCE(sum(m.valor) FILTER (WHERE m.direcao = 'entrada' AND m.origem = 'venda'), 0) AS vendido,
    count(DISTINCT COALESCE(m.detalhes->>'ref', m.id::text)) FILTER (WHERE m.origem = 'venda') AS vendas,
    count(m.id) FILTER (WHERE m.origem NOT IN ('ajuste_abertura', 'ajuste_fechamento', 'ajuste_diferenca', 'taxa')) AS qtd,
    COALESCE(sum(CASE WHEN m.direcao = 'entrada' THEN m.valor ELSE -m.valor END) FILTER (WHERE m.origem = 'ajuste_diferenca'), 0) AS ajustado,
    count(m.id) FILTER (WHERE m.origem = 'ajuste_diferenca') AS qtd_ajustes
  FROM caixa_sessoes s JOIN caixa_contas k ON k.id = s.caixa
  LEFT JOIN caixa_movimentos m ON m.sessao = s.id AND m.status = 'ativo'`;

function daLinha(x, travados) {
  const d = x.dados || {};
  const ab = d.abertura || {};
  /* O que saiu DEPOIS de contar (levar ao cofre, acerto da bolsa) não entra no "deveria ter" do fechamento */
  const depois = Number(d.levouCofre || 0) + Number(d.passouGaveta || 0);
  const diaCx = d.dia || null;
  return {
    id: x.id, caixa: x.caixa, caixaNome: x.caixa_nome, papel: x.papel, pessoa: x.pessoa, pessoaTipo: x.pessoa_tipo, usuarios: x.usuarios || [],
    dia: diaCx, turno: d.turno ?? null, aberta: x.aberta,
    abertaEm: new Date(x.aberta_em).getTime(), abertaPor: x.aberta_por,
    fechadaEm: x.fechada_em ? new Date(x.fechada_em).getTime() : null, fechadaPor: x.fechada_por,
    abriuCom: Number(ab.contado ?? 0), diferencaAbertura: Number(ab.diferenca ?? 0), motivoAbertura: ab.motivo || '',
    entrou: Number(x.entrou), saiu: Number(x.saiu) - depois, qtd: Number(x.qtd),
    /* Cartão e Pix LÍQUIDOS (vendas − devoluções "Estorno do pedido #N"), como o fechamento conferiu (sessoes.totais);
       as devoluções vêm à parte, para a linha "Devoluções" (terceira revisão da junção) */
    credito: Number(x.credito || 0) - Number(x.dev_credito || 0), debito: Number(x.debito || 0) - Number(x.dev_debito || 0), pix: Number(x.pix || 0) - Number(x.dev_pix || 0),
    ...(Number(x.dev_credito || 0) + Number(x.dev_debito || 0) + Number(x.dev_pix || 0) > 0
      ? { devolucoes: { credito: Number(x.dev_credito || 0), debito: Number(x.dev_debito || 0), pix: Number(x.dev_pix || 0) } } : {}),
    /* Etapa 5 · lote 2: crédito, débito e Pix somam por TIPO (todas as formas de crédito etc.); os vales só como informação */
    ...(Number(x.vales || 0) ? { vales: Number(x.vales) } : {}),
    vendido: Number(x.vendido || 0), vendas: Number(x.vendas || 0),
    cartao: d.cartao || null, levouPara: d.levouParaNome || null, outrosPara: d.outrosParaNome || null, outros: d.outros || null, troco: d.troco || null,
    esperado: x.esperado == null ? null : Number(x.esperado), contado: x.contado == null ? null : Number(x.contado),
    diferenca: x.diferenca == null ? null : Number(x.diferenca), motivo: d.motivo || '',
    levouCofre: Number(d.levouCofre || 0), passouGaveta: Number(d.passouGaveta || 0), ficou: d.ficou == null ? null : Number(d.ficou),
    cedulas: d.cedulas || null, obs: d.obs || '', sozinha: !!d.sozinha, migrado: !!d.migrado,
    revisoes: d.revisoes || [], contadoOriginal: d.contadoOriginal ?? null,
    /* Ajuste da diferença (ajustes.js): a diferença fica registrada; ajustado = soma dos ajustes (entrada +, saída −);
       restante = o que ainda não bateu. diferença ≠ 0 e restante = 0 → "Bateu com ajuste". */
    ajustado: Number(x.ajustado || 0), qtdAjustes: Number(x.qtd_ajustes || 0),
    restante: x.diferenca == null ? null : Number(x.diferenca) + Number(x.ajustado || 0),
    mesTravado: !!(diaCx && travados.has(diaCx.slice(0, 7))),
  };
}

async function mesesTravados(c = db) {
  const { rows } = await c.query('SELECT mes FROM caixa_meses WHERE travado');
  return new Set(rows.map((x) => x.mes));
}

const exigirBalcao = (u) => { if (!['admin', 'atendente'].includes(u?.perfil)) falhar(403, 'Sem acesso aos fechamentos.'); };

/**
 * Fechamentos (mais novos primeiro): cada fechamento de CADA caixa é uma linha (caixas do restaurante, 01/12).
 *   caixas: "1,4" (vazio = todos) · periodo/de/ate (o dia da loja) · turno: os caixas de um dia da loja (página do dia)
 *   abertas=1 inclui os caixas abertos agora (sem contagem ainda). As vazias fechadas sozinhas não contam.
 * O atendente vê só os caixas marcados para ele.
 */
async function listar(q = {}, usuario) {
  exigirBalcao(usuario);
  const travados = await mesesTravados();
  const params = [];
  const onde = ["NOT COALESCE((s.dados->>'sozinha')::boolean, false)"];
  if (!(q.abertas === '1' || q.abertas === true)) onde.push('NOT s.aberta');
  if (!mov.todosOsCaixas(usuario)) onde.push('k.atendente'); // Etapa 4: "Usar todos os caixas"
  const ids = String(q.caixas ?? '').split(',').map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length) { params.push(ids); onde.push(`s.caixa = ANY($${params.length}::int[])`); }
  if (q.turno != null && q.turno !== '') { params.push(String(Number(q.turno))); onde.push(`s.dados->>'turno' = $${params.length}`); }
  /* Página Fechamentos: só os do período (o dia da loja; sem ele, o dia em que fechou) */
  const comPeriodo = !!(q.periodo || q.de || q.ate);
  if (comPeriodo) {
    const p = periodo(q);
    params.push(p.de, p.ate);
    onde.push(`COALESCE(s.dados->>'dia', to_char(COALESCE(s.fechada_em, s.aberta_em) AT TIME ZONE '${FUSO}', 'YYYY-MM-DD')) BETWEEN $${params.length - 1} AND $${params.length}`);
  }
  const limite = Math.min(Number(q.limite) || (comPeriodo ? 2000 : 200), 2000);
  const { rows } = await db.query(`${RESUMO} WHERE ${onde.join(' AND ')} GROUP BY s.id, k.id ORDER BY COALESCE(s.fechada_em, now()) DESC, s.id DESC LIMIT ${limite}`, params);
  return { fechamentos: rows.map((x) => daLinha(x, travados)), travados: [...travados], ...(comPeriodo ? { periodo: periodo(q) } : {}) };
}

/** Uma sessão (de qualquer caixa) com as versões, os ajustes e a auditoria */
async function detalhe(id, usuario) {
  exigirBalcao(usuario);
  const n = Number(id);
  if (!Number.isSafeInteger(n)) falhar(404, 'Fechamento não encontrado.');
  const { rows: [x] } = await db.query(`${RESUMO} WHERE s.id = $1 GROUP BY s.id, k.id`, [n]);
  if (!x) falhar(404, 'Fechamento não encontrado.');
  /* Revisão de segurança do lote 2: o caixa tem que ser um que a pessoa vê (como na lista) */
  const { rows: [conta] } = await db.query('SELECT * FROM caixa_contas WHERE id = $1', [x.caixa]);
  mov.podeVer(usuario, conta);
  const s = daLinha(x, await mesesTravados());
  const { rows: ajustes } = await db.query(`
    SELECT id, direcao, origem, valor, data::text AS data, status, descricao, cancelado, substitui, sessao, usuario, criado_em, detalhes
    FROM caixa_movimentos WHERE (sessao = $1 AND origem IN ('ajuste_fechamento', 'ajuste_diferenca')) OR detalhes->>'sessaoOriginal' = $2 ORDER BY id`, [n, String(n)]);
  return { ...s, ajustes: ajustes.map((a) => ({ ...a, id: Number(a.id), valor: Number(a.valor), criado_em: undefined, criadoEm: new Date(a.criado_em).getTime(), substitui: a.substitui == null ? null : Number(a.substitui) })), historico: await historico(db, 'sessao', n) };
}

/**
 * Revisa o fechamento de uma sessão. corpo: { contado } ou { diferenca } (centavos) e { motivo }.
 * Só o administrador (o "gerente/admin" do Lucas).
 */
async function revisar(id, corpo, usuario) {
  if (!mov.gerencia(usuario)) falhar(403, 'Só o administrador revisa um fechamento.'); // Etapa 4: financeiro.gerenciar
  const por = usuario.nome || 'Administrador';
  const motivo = texto(corpo?.motivo, 200);
  if (!motivo) falhar(400, 'Informe o motivo da revisão.');
  const n = Number(id);
  if (!Number.isSafeInteger(n)) falhar(404, 'Fechamento não encontrado.');

  return db.tx(async (c) => {
    /* Ordem das travas igual ao resto do caixa: primeiro o caixa, depois a sessão */
    const { rows: [pre] } = await c.query('SELECT caixa FROM caixa_sessoes WHERE id = $1', [n]);
    if (!pre) falhar(404, 'Fechamento não encontrado.');
    const conta = await mov.travarCaixa(c, pre.caixa);
    const { rows: [s] } = await c.query('SELECT * FROM caixa_sessoes WHERE id = $1 FOR UPDATE', [n]);
    if (s.aberta) falhar(409, `${conta.nome} ainda está aberto: a diferença é acertada no fechamento.`);
    /* A abertura seguinte já acertou a diferença deste fechamento: revisar agora contaria duas vezes */
    const acertada = await sessoes.aberturaDepoisComDiferenca(c, conta.id, n);
    if (acertada) falhar(409, sessoes.msgAcertadaNaAbertura(conta, acertada));
    const esperado = Number(s.esperado);
    const antes = { contado: Number(s.contado), diferenca: Number(s.diferenca) };

    let contado;
    if (corpo.contado !== undefined && corpo.contado !== null && corpo.contado !== '') contado = centavos(corpo.contado, { podeZero: true });
    else if (corpo.diferenca !== undefined && corpo.diferenca !== null && corpo.diferenca !== '') {
      const dif = centavos(corpo.diferenca, { podeZero: true, podeNegativo: true });
      contado = Number.isSafeInteger(dif) ? esperado + dif : NaN;
    }
    if (!Number.isSafeInteger(contado) || contado < 0) falhar(400, 'Informe o novo valor contado.');
    if (contado > 100000000) falhar(400, 'Valor alto demais.');
    const diferenca = contado - esperado;
    if (contado === antes.contado) falhar(400, `O contado já é ${reais(contado)}: nada mudou.`);

    const dados = s.dados || {};
    const diaSessao = dados.dia || dia(new Date(s.fechada_em));
    const travado = await travas.mesTravado(c, diaSessao);
    const categoria = await categorias.porCodigo(c, 'diferenca');
    const hoje = dia();
    const versao = (dados.revisoes || []).length + 1;
    const cancelados = [];
    let novo = null;

    if (!travado) {
      /* Cancela o(s) ajuste(s) do fechamento desta sessão e lança o certo, na data da sessão */
      const { rows: velhos } = await c.query(
        `SELECT id, caixa, direcao, valor, origem, data::text AS data, sessao FROM caixa_movimentos
         WHERE sessao = $1 AND origem = 'ajuste_fechamento' AND status = 'ativo' ORDER BY id`, [n]);
      for (const v of velhos) {
        try {
          await mov.estornar(c, conta, { ...v, id: Number(v.id), valor: Number(v.valor) }, { por, motivo: `Revisão do fechamento (versão ${versao}): ${motivo}` });
        } catch (err) {
          if (err.status === 409 && /negativo/.test(err.message)) {
            falhar(409, `A revisão deixaria ${conta.nome} com saldo negativo: o dinheiro dessa sobra já saiu do caixa. Cancele antes o repasse ou a saída que usou esse dinheiro.`);
          }
          throw err;
        }
        cancelados.push(Number(v.id));
      }
      if (diferenca) {
        novo = await mov.gravar(c, conta, {
          direcao: diferenca > 0 ? 'entrada' : 'saida', origem: 'ajuste_fechamento', valor: Math.abs(diferenca), data: diaSessao, categoria, sessao: n,
          descricao: `${diferenca > 0 ? 'Sobra' : 'Falta'} no fechamento (revisado): ${motivo}`,
          detalhes: { motivo, revisao: versao }, substitui: cancelados[0] || null,
        }, por);
      }
    } else {
      /* Mês travado: o passado fica como está; a correção entra hoje, com referência à sessão */
      const delta = contado - antes.contado;
      novo = await mov.gravar(c, conta, {
        direcao: delta > 0 ? 'entrada' : 'saida', origem: 'ajuste_fechamento', valor: Math.abs(delta), data: hoje, categoria, sessao: null,
        descricao: `Revisão do fechamento de ${dataCurta(diaSessao)} (mês travado): ${motivo}`,
        detalhes: { motivo, revisao: versao, sessaoOriginal: String(n) },
      }, por, { semSessao: true });
    }

    const registro = {
      versao, em: Date.now(), por, motivo, antes, depois: { contado, diferenca },
      ajusteCancelado: cancelados, ajusteNovo: novo?.id || null, mesTravado: travado, dataAjuste: novo ? novo.data : null,
    };
    const novosDados = { ...dados, revisoes: [...(dados.revisoes || []), registro], contadoOriginal: dados.contadoOriginal ?? antes.contado };
    await c.query('UPDATE caixa_sessoes SET contado = $2, diferenca = $3, dados = $4 WHERE id = $1', [n, contado, diferenca, novosDados]);
    await auditar(c, { por, acao: 'revisar', alvo: 'sessao', alvoId: n, antes, depois: { contado, diferenca, versao, ajusteNovo: registro.ajusteNovo, ajusteCancelado: cancelados, mesTravado: travado }, motivo });
    return { ...registro, sessao: n, caixa: conta.nome, saldo: Number(conta.saldo) };
  });
}

module.exports = { listar, detalhe, revisar, RESUMO, daLinha, mesesTravados };
