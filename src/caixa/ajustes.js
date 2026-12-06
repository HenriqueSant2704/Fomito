// AJUSTE DA DIFERENÇA de um fechamento (pedido do Miguel, 01/12).
//
// O fechamento continua registrando que faltou ou sobrou (contado e diferença NÃO mudam: é o histórico
// de que aquele dia não bateu). O ajuste é um movimento a mais, ligado à sessão, que faz o caixa voltar a
// bater: faltou R$ 5 → ENTRADA de R$ 5 (o dinheiro foi reposto); sobrou R$ 5 → SAÍDA de R$ 5 (a sobra foi tirada).
//   • Diferente da REVISÃO (revisao.js), que é para "contei errado / achei o dinheiro" e muda o contado.
//   • Origem 'ajuste_diferenca', categoria "Diferença de caixa", forma dinheiro, data = o dia da sessão:
//     a falta e o ajuste ficam no mesmo dia e no mesmo mês, e o mês bate.
//   • Observação opcional (o motivo da diferença já foi escrito no fechamento).
//   • Pode ser em partes (faltou R$ 5, ajusta R$ 3: ainda falta R$ 2), mas nunca passa da diferença
//     nem vai para o lado errado.
//   • Desfazer: cancela o movimento (fica riscado nas Movimentações), com motivo opcional.
//   • Quem pode: o administrador sempre; o atendente só se a loja ligar (config.caixa.atendenteAjusta).
//   • Mês travado: não entra nada com data dentro dele (destrave em Histórico de fechamentos → Travar mês).
//   • Fica na auditoria da sessão (acao 'ajustar' e 'desfazer_ajuste').
const db = require('../db');
const { falhar, texto } = require('../util');
const { centavos, reais, dia } = require('./dinheiro');
const { auditar } = require('./auditoria');
const mov = require('./movimentos');
const categorias = require('./categorias');
const travas = require('./travas');

const ORIGEM = 'ajuste_diferenca';
const dataCurta = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');

/** Quem pode ajustar: administrador sempre; atendente pela permissão "Ajustar a diferença do fechamento" (Etapa 4).
    O perfil "Atendente" acompanha o interruptor da loja (definirQuem); sem perfil, vale o interruptor (padrão de hoje). */
function podeAjustar(usuario) {
  return require('../permissoes').pode(usuario, 'caixa.ajustar_diferenca');
}
function exigirPermissao(usuario) {
  if (podeAjustar(usuario)) return;
  falhar(403, usuario?.perfil === 'atendente'
    ? 'Nesta loja só o administrador faz ajuste no fechamento.'
    : 'Sem acesso aos ajustes do fechamento.');
}

/** Soma dos ajustes ATIVOS da sessão (entrada +, saída −) */
async function somaAjustes(c, sessao) {
  const { rows: [x] } = await c.query(
    `SELECT COALESCE(sum(CASE WHEN direcao = 'entrada' THEN valor ELSE -valor END), 0) AS soma
     FROM caixa_movimentos WHERE sessao = $1 AND origem = $2 AND status = 'ativo'`, [sessao, ORIGEM]);
  return Number(x.soma);
}

/** Trava o caixa e a sessão (mesma ordem do resto do caixa: primeiro o caixa, depois a sessão) */
async function travarSessao(c, id) {
  const n = Number(id);
  if (!Number.isSafeInteger(n)) falhar(404, 'Fechamento não encontrado.');
  const { rows: [pre] } = await c.query('SELECT caixa FROM caixa_sessoes WHERE id = $1', [n]);
  if (!pre) falhar(404, 'Fechamento não encontrado.');
  const conta = await mov.travarCaixa(c, pre.caixa);
  const { rows: [s] } = await c.query('SELECT * FROM caixa_sessoes WHERE id = $1 FOR UPDATE', [n]);
  return { n, conta, s };
}

const textoDif = (d) => (d < 0 ? `faltou ${reais(-d)}` : `sobrou ${reais(d)}`);

/**
 * Faz um ajuste no fechamento da sessão.
 * corpo: { direcao: 'entrada' | 'saida', valor (centavos), obs? }
 */
async function ajustar(id, corpo, usuario) {
  exigirPermissao(usuario);
  const por = usuario.nome || 'Equipe';
  const direcao = corpo?.direcao;
  if (!['entrada', 'saida'].includes(direcao)) falhar(400, 'Escolha se o ajuste é entrada ou saída.');
  const valor = centavos(corpo?.valor);
  if (!(Number.isSafeInteger(valor) && valor > 0)) falhar(400, 'Informe o valor do ajuste.');
  const obs = texto(corpo?.obs, 200);

  return db.tx(async (c) => {
    const { n, conta, s } = await travarSessao(c, id);
    if (s.aberta) falhar(409, `${conta.nome} ainda está aberto: a diferença é acertada no fechamento.`);
    const diferenca = Number(s.diferenca || 0);
    if (!diferenca) falhar(409, 'Este fechamento bateu: não há diferença para ajustar.');
    const antes = await somaAjustes(c, n);
    const restante = diferenca + antes; // < 0 ainda falta; > 0 ainda sobra
    if (!restante) falhar(409, 'Esse fechamento já bateu com ajuste.');
    const certa = restante < 0 ? 'entrada' : 'saida';
    if (direcao !== certa) {
      falhar(400, restante < 0
        ? `Faltou ${reais(-restante)}: o ajuste para bater é uma ENTRADA (o dinheiro que voltou para o caixa).`
        : `Sobrou ${reais(restante)}: o ajuste para bater é uma SAÍDA (a sobra que foi tirada do caixa).`);
    }
    if (valor > Math.abs(restante)) falhar(400, `O ajuste passa da diferença: para bater, o máximo é ${reais(Math.abs(restante))}.`);

    const dados = s.dados || {};
    const diaSessao = dados.dia || dia(new Date(s.fechada_em));
    if (await travas.mesTravado(c, diaSessao)) {
      falhar(409, `O mês de ${travas.nomeMes(travas.mesDe(diaSessao))} está travado: destrave em Histórico de fechamentos → Travar mês para fazer o ajuste.`);
    }
    const categoria = await categorias.porCodigo(c, 'diferenca');
    const novo = await mov.gravar(c, conta, {
      direcao, origem: ORIGEM, valor, data: diaSessao, categoria, forma: 'dinheiro', sessao: n,
      descricao: `Ajuste ${direcao === 'entrada' ? 'da falta' : 'da sobra'} do fechamento de ${dataCurta(diaSessao)}${obs ? `: ${obs}` : ''}`,
      detalhes: { obs, diferenca },
    }, por);
    const depois = restante + (direcao === 'entrada' ? valor : -valor);
    await auditar(c, {
      por, acao: 'ajustar', alvo: 'sessao', alvoId: n,
      antes: { diferenca, ajustado: antes, restante },
      depois: { ajustado: antes + depois - restante, restante: depois, movimento: novo.id, direcao, valor },
      motivo: obs || null,
    });
    return { sessao: n, caixa: conta.nome, movimento: novo.id, direcao, valor, diferenca, ajustado: depois - diferenca, restante: depois, bateu: !depois };
  });
}

/** Desfaz um ajuste (cancela o movimento; ele continua riscado nas Movimentações). corpo: { motivo? } */
async function desfazer(id, movimento, corpo, usuario) {
  exigirPermissao(usuario);
  const por = usuario.nome || 'Equipe';
  const motivo = texto(corpo?.motivo, 200) || 'Ajuste desfeito';
  return db.tx(async (c) => {
    const { n, conta } = await travarSessao(c, id);
    const { rows: [m] } = await c.query(
      `SELECT id, caixa, direcao, valor, origem, data::text AS data, sessao, status FROM caixa_movimentos WHERE id = $1 FOR UPDATE`, [Number(movimento) || 0]);
    if (!m || m.sessao !== n || m.origem !== ORIGEM) falhar(404, 'Ajuste não encontrado neste fechamento.');
    if (m.status !== 'ativo') falhar(409, 'Esse ajuste já foi desfeito.');
    if (await travas.mesTravado(c, m.data)) {
      falhar(409, `O mês de ${travas.nomeMes(travas.mesDe(m.data))} está travado: destrave em Histórico de fechamentos → Travar mês para desfazer o ajuste.`);
    }
    await mov.estornar(c, conta, { ...m, id: Number(m.id), valor: Number(m.valor) }, { por, motivo });
    const restante = Number((await c.query('SELECT diferenca FROM caixa_sessoes WHERE id = $1', [n])).rows[0].diferenca || 0) + await somaAjustes(c, n);
    await auditar(c, { por, acao: 'desfazer_ajuste', alvo: 'sessao', alvoId: n, antes: { movimento: Number(m.id) }, depois: { restante }, motivo });
    return { sessao: n, caixa: conta.nome, desfeito: Number(m.id), restante, texto: restante ? textoDif(restante) : 'bateu' };
  });
}

/** Liga ou desliga "o atendente também faz ajuste" (só o administrador).
    Etapa 4: na mesma transação, põe ou tira "Ajustar a diferença" do perfil "Atendente" (sistema), para o
    interruptor e o perfil nunca ficarem diferentes. A memória só muda depois do commit (loja.gravar não mexe nela
    dentro da transação); se a transação falhar, a memória é relida do banco. */
async function definirQuem(corpo, usuario) {
  if (usuario?.perfil !== 'admin') falhar(403, 'Só o administrador decide quem faz ajuste.');
  const loja = require('../loja');
  const ligado = corpo?.atendente === true;
  try {
    await db.tx(async (t) => {
      await require('../permissoes').acertarAjusteDoAtendente(t, ligado);
      await loja.salvarConfig(loja.obter().config, { c: t, atendenteAjusta: ligado });
    });
    await loja.carregar();
  } catch (err) {
    await loja.carregar().catch(() => {});
    throw err;
  }
  return { atendenteAjusta: loja.obter().config.caixa.atendenteAjusta };
}

module.exports = { ORIGEM, podeAjustar, ajustar, desfazer, definirQuem };
