// Repasse entre caixas (seção 7 do plano do Lucas): sangria (gaveta → cofre), suprimento (cofre → gaveta),
// depósito (cofre → banco), troco da bolsa (gaveta → bolsa) e o acerto da bolsa (bolsa → gaveta).
//   • UMA operação gera, na mesma transação, DOIS movimentos ligados pelo mesmo repasse:
//     saída na origem e entrada no destino, mesmo valor e mesma data, categoria "Repasse entre caixas".
//   • Não é receita nem despesa: somando todos os caixas, dá zero.
//   • Cancelar cancela os dois lados juntos (movimentos.cancelar).
const db = require('../db');
const { falhar, texto } = require('../util');
const { centavos, dia, hojeDaLoja } = require('./dinheiro');
const { auditar } = require('./auditoria');
const mov = require('./movimentos');
const categorias = require('./categorias');

/**
 * Faz o repasse dentro de uma transação. Trava os dois caixas na mesma ordem (menor id primeiro),
 * para dois repasses ao mesmo tempo não se travarem um esperando o outro.
 * contas: { [id]: conta já travada } para reaproveitar o que quem chamou já travou.
 */
async function repassar(c, { origem, destino, valor, data, descricao = '', por, chave = null, criadoEm = null, livre = false, detalhes = null, forma = 'dinheiro', podeFechado = false }, contas = {}) {
  const o = Number(origem), d = Number(destino);
  if (o === d) falhar(400, 'Escolha caixas diferentes para a origem e o destino.');
  if (!(Number.isSafeInteger(valor) && valor > 0)) falhar(400, 'Informe o valor do repasse.');
  for (const id of [o, d].sort((a, b) => a - b)) contas[id] ||= await mov.travarCaixa(c, id);
  const de = contas[o], para = contas[d];
  if (!livre && (!de.ativo || !para.ativo)) falhar(409, 'Um dos caixas está desativado.');
  const categoria = await categorias.porCodigo(c, 'repasse');
  const desc = texto(descricao, 200) || `${de.nome} → ${para.nome}`;
  const { rows: [r] } = await c.query(
    `INSERT INTO caixa_repasses (origem, destino, valor, data, descricao, usuario, criado_em) VALUES ($1, $2, $3, $4, $5, $6, COALESCE($7, now())) RETURNING id`,
    [o, d, valor, data, desc, por || null, criadoEm ? new Date(criadoEm) : null]);
  /* forma: o que muda de lugar (dinheiro, ou o cartão e o Pix que vão para a conta no fechamento) */
  const base = { origem: 'repasse', valor, data, categoria, descricao: desc, repasse: r.id, criadoEm, detalhes, forma: forma || 'dinheiro' };
  /* podeFechado (repasse pela tela): o lado cujo caixa está fechado fica fora de sessão, marcado "caixaFechado" */
  const lado = async (k) => (podeFechado && k.controla_sessao && !(await mov.sessaoAberta(c, k.id)) ? { ...(detalhes || {}), caixaFechado: true } : detalhes);
  const saida = await mov.gravar(c, de, { ...base, detalhes: await lado(de), direcao: 'saida', chave: chave ? `${chave}:s` : null }, por, { livre, podeFechado });
  const entrada = await mov.gravar(c, para, { ...base, detalhes: await lado(para), direcao: 'entrada', chave: chave ? `${chave}:e` : null }, por, { livre, podeFechado });
  await auditar(c, { por, acao: 'repassar', alvo: 'repasse', alvoId: r.id, depois: { origem: o, destino: d, valor, data, descricao: desc } });
  return { id: r.id, origem: o, destino: d, valor, data, descricao: desc, saida, entrada };
}

/**
 * Repasse pela tela ("Passar dinheiro": sempre de um caixa para outro). O administrador repassa entre
 * quaisquer caixas; o atendente entre os caixas marcados para ele. forma: dinheiro (padrão), credito, debito ou pix.
 * chave: uma por envio (clique duplo não repassa duas vezes).
 */
async function repassarTela(corpo, usuario) {
  const por = usuario?.nome || 'Equipe';
  const valor = centavos(corpo.valor);
  if (!(valor > 0)) falhar(400, 'Informe o valor.');
  if (valor > 100000000) falhar(400, 'Valor alto demais para um repasse.');
  const chave = texto(corpo.chave, 80) || null;
  const ja = async () => {
    if (!chave) return null;
    const { rows } = await db.query('SELECT repasse FROM caixa_movimentos WHERE chave = $1', [`${chave}:s`]);
    return rows[0] ? { id: rows[0].repasse, repetido: true } : null;
  };
  const antes = await ja();
  if (antes) return antes;
  const anexos = require('./anexos');
  const comprovantes = anexos.lerLista(corpo.anexos);
  try {
    return await db.tx(async (c) => {
      const contas = {};
      for (const id of [Number(corpo.origem), Number(corpo.destino)].sort((a, b) => a - b)) contas[id] = await mov.travarCaixa(c, id);
      const de = contas[Number(corpo.origem)], para = contas[Number(corpo.destino)];
      if (!mov.todosOsCaixas(usuario) && !(usuario?.perfil === 'atendente' && de.atendente && para.atendente)) {
        falhar(403, `Seu acesso não permite movimentar ${!de.atendente ? de.nome : para.nome}. Peça ao administrador para liberar esse caixa para o atendente.`);
      }
      /* Lote 3b (revisão do lote 2): qualquer forma do cadastro (menos o convênio), além das de antes; senão, dinheiro */
      const doCadastro = corpo.forma ? await require('../formas').porCodigo(corpo.forma, { c }) : null;
      const forma = ['dinheiro', 'credito', 'debito', 'pix'].includes(corpo.forma) || (doCadastro && doCadastro.tipo !== 'convenio') ? corpo.forma : 'dinheiro';
      /* Data: a do caixa aberto que abre e fecha; com os dois fechados (ou caixas que não fecham), o dia da loja.
         Caixa fechado (pedido do Miguel, 11/12): o repasse passa mesmo assim, fora de sessão nesse caixa */
      let data = null;
      for (const k of [de, para].filter((x) => x.controla_sessao)) {
        const { rows: [s] } = await c.query("SELECT dados->>'dia' AS dia FROM caixa_sessoes WHERE caixa = $1 AND aberta", [k.id]);
        if (s && !data) data = s.dia;
      }
      data ||= [de, para].some((x) => x.controla_sessao) ? hojeDaLoja() : dia(); // sem caixa que fecha: como antes
      if (de.exige_comprovante && !comprovantes.length) falhar(400, `${de.nome} exige a foto do comprovante nas saídas. Anexe o comprovante.`);
      const r = await repassar(c, { origem: de.id, destino: para.id, valor, data, descricao: corpo.descricao, por, chave, forma, podeFechado: true }, contas);
      if (comprovantes.length) await anexos.gravar(c, comprovantes, { repasse: r.id }, por);
      return { ...r, anexos: comprovantes.length };
    });
  } catch (err) {
    if (err.code === '23505' && chave) return ja();
    throw err;
  }
}

module.exports = { repassar, repassarTela };
