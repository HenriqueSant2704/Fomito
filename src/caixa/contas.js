// Cadastro de caixas: cada lugar onde fica dinheiro da loja (seção 3 do plano do Lucas).
// O sistema cria sozinho a Gaveta do balcão, o Cofre, a Conta Pix / Banco e a Maquininha.
// Esses têm "papel": é por ele que as vendas sabem onde entrar (fase 2). Dá para renomear,
// mas não desativar. Caixa com movimento nunca é apagado: só desativado.
const db = require('../db');
const { falhar, texto } = require('../util');
const { centavos, dia, diaValido } = require('./dinheiro');
const { auditar } = require('./auditoria');
const mov = require('./movimentos');
const categorias = require('./categorias');

const TIPOS = {
  dinheiro_fisico: 'Dinheiro físico',
  conta_bancaria: 'Conta bancária',
  carteira_digital: 'Carteira digital',
  app_delivery: 'App de delivery',
  entregador: 'Caixa do entregador',
  outro: 'Outro',
};
/* Padrão do Lucas: dinheiro físico e entregador abrem e fecham e não ficam negativos */
const comSessaoPadrao = (tipo) => tipo === 'dinheiro_fisico' || tipo === 'entregador';

const PADRAO = [
  { papel: 'gaveta', nome: 'Gaveta do balcão', tipo: 'dinheiro_fisico', controla_sessao: true, atendente: true, ordem: 1 },
  { papel: 'cofre', nome: 'Cofre', tipo: 'dinheiro_fisico', controla_sessao: false, atendente: false, ordem: 2 },
  { papel: 'banco', nome: 'Conta Pix / Banco', tipo: 'conta_bancaria', controla_sessao: false, atendente: false, ordem: 3 },
  { papel: 'maquininha', nome: 'Maquininha (a receber)', tipo: 'carteira_digital', controla_sessao: false, atendente: false, ordem: 4 },
];

/** Cria os caixas e as categorias do sistema que ainda não existem (roda ao ligar o servidor). */
async function preparar(c = db) {
  await categorias.preparar(c);
  for (const k of PADRAO) {
    const { rows } = await c.query('SELECT 1 FROM caixa_contas WHERE papel = $1', [k.papel]);
    if (rows.length) continue;
    await c.query(
      `INSERT INTO caixa_contas (papel, nome, tipo, controla_sessao, atendente, ordem) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
      [k.papel, k.nome, k.tipo, k.controla_sessao, k.atendente, k.ordem]);
  }
}

const daLinha = (x) => ({
  id: x.id, nome: x.nome, tipo: x.tipo, tipoNome: TIPOS[x.tipo], controlaSessao: x.controla_sessao, permiteNegativo: x.permite_negativo,
  atendente: x.atendente, exigeComprovante: !!x.exige_comprovante, saldo: Number(x.saldo), papel: x.papel, pessoa: x.pessoa, responsavel: x.responsavel, obs: x.obs, ativo: x.ativo, ordem: x.ordem,
  ...(x.saldo_inicial !== undefined ? {
    saldoInicial: x.saldo_inicial == null ? 0 : Number(x.saldo_inicial), dataSaldoInicial: x.data_saldo_inicial || null,
    outrosMovimentos: Number(x.outros || 0) > 0, sessaoAberta: x.sessao_aberta || null,
  } : {}),
});

const SELECT = `
  SELECT k.*,
    (SELECT CASE WHEN m.direcao = 'entrada' THEN m.valor ELSE -m.valor END FROM caixa_movimentos m
      WHERE m.caixa = k.id AND m.origem = 'saldo_inicial' AND m.status = 'ativo' ORDER BY m.id DESC LIMIT 1) AS saldo_inicial,
    (SELECT m.data::text FROM caixa_movimentos m
      WHERE m.caixa = k.id AND m.origem = 'saldo_inicial' AND m.status = 'ativo' ORDER BY m.id DESC LIMIT 1) AS data_saldo_inicial,
    (SELECT count(*) FROM caixa_movimentos m WHERE m.caixa = k.id AND m.origem <> 'saldo_inicial') AS outros,
    (SELECT s.id FROM caixa_sessoes s WHERE s.caixa = k.id AND s.aberta) AS sessao_aberta
  FROM caixa_contas k`;

/** Lista com o saldo agora e o total geral (o atendente vê só os caixas marcados para ele). */
async function listar(usuario) {
  const admin = mov.ehAdmin(usuario);
  const { rows } = await db.query(`${SELECT} ${admin ? '' : 'WHERE k.atendente'} ORDER BY k.ativo DESC, k.ordem, k.nome`);
  const contas = rows.map(daLinha);
  return { contas, total: contas.filter((k) => k.ativo).reduce((s, k) => s + k.saldo, 0), tipos: TIPOS };
}

/** Lança (ou troca) o saldo inicial: vira o movimento SALDO_INICIAL do caixa. */
async function lancarSaldoInicial(c, conta, valor, data, por) {
  const { rows: velhos } = await c.query(`SELECT ${'id, caixa, direcao, valor, sessao, data::text AS data, origem, status'} FROM caixa_movimentos WHERE caixa = $1 AND origem = 'saldo_inicial' AND status = 'ativo'`, [conta.id]);
  for (const v of velhos) await mov.estornar(c, conta, { ...v, id: Number(v.id), valor: Number(v.valor) }, { por, motivo: 'Saldo inicial alterado no cadastro do caixa' });
  if (!valor) return;
  if (valor < 0 && !conta.permite_negativo) falhar(400, `${conta.nome} não pode começar negativo.`);
  const categoria = await categorias.porCodigo(c, 'saldo_inicial');
  await mov.gravar(c, conta, { direcao: valor > 0 ? 'entrada' : 'saida', origem: 'saldo_inicial', valor: Math.abs(valor), data, categoria, descricao: 'Saldo inicial' }, por);
}

/** Cria (id null) ou edita um caixa. Só o administrador. */
async function salvar(id, corpo, por) {
  const nome = texto(corpo.nome, 60);
  if (!nome) falhar(400, 'Escreva o nome do caixa.');
  const tipo = corpo.tipo;
  if (!TIPOS[tipo]) falhar(400, 'Escolha o tipo do caixa.');
  const bool = (v, padrao) => (v === undefined ? padrao : v === true);
  const hoje = dia();
  const temSaldo = corpo.saldoInicial !== undefined && corpo.saldoInicial !== null && corpo.saldoInicial !== '';
  const saldoInicial = temSaldo ? centavos(corpo.saldoInicial, { podeZero: true, podeNegativo: true }) : null;
  if (temSaldo && !Number.isSafeInteger(saldoInicial)) falhar(400, 'Saldo inicial inválido.');
  const dataSaldo = corpo.dataSaldoInicial || hoje;
  if (temSaldo && (!diaValido(dataSaldo) || dataSaldo > hoje)) falhar(400, 'Data do saldo inicial inválida (não pode ser no futuro).');

  try {
    return await db.tx(async (c) => {
      if (id == null) {
        const { rows: [k] } = await c.query(
          `INSERT INTO caixa_contas (nome, tipo, controla_sessao, permite_negativo, atendente, responsavel, obs, exige_comprovante, ordem)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, (SELECT COALESCE(max(ordem), 0) + 1 FROM caixa_contas)) RETURNING *`,
          [nome, tipo, bool(corpo.controlaSessao, comSessaoPadrao(tipo)), bool(corpo.permiteNegativo, false), bool(corpo.atendente, false),
            texto(corpo.responsavel, 60), texto(corpo.obs, 300), bool(corpo.exigeComprovante, false)]);
        await auditar(c, { por, acao: 'criar', alvo: 'conta', alvoId: k.id, depois: daLinha(k) });
        if (saldoInicial) await lancarSaldoInicial(c, k, saldoInicial, dataSaldo, por);
        return daLinha({ ...k, saldo: k.saldo });
      }
      const conta = await mov.travarCaixa(c, id);
      const novo = {
        nome, tipo: conta.papel ? conta.tipo : tipo,
        controla_sessao: conta.papel === 'gaveta' ? true : bool(corpo.controlaSessao, conta.controla_sessao),
        permite_negativo: bool(corpo.permiteNegativo, conta.permite_negativo),
        atendente: bool(corpo.atendente, conta.atendente),
        responsavel: corpo.responsavel === undefined ? conta.responsavel : texto(corpo.responsavel, 60),
        obs: corpo.obs === undefined ? conta.obs : texto(corpo.obs, 300),
        ativo: bool(corpo.ativo, conta.ativo),
        exige_comprovante: bool(corpo.exigeComprovante, conta.exige_comprovante),
      };
      if (conta.papel && conta.papel !== 'bolsa' && !novo.ativo) falhar(409, `O sistema usa ${conta.nome} nas vendas: dá para renomear, mas não desativar.`);
      if (!novo.ativo && conta.ativo && Number(conta.saldo) !== 0) falhar(409, `${conta.nome} ainda tem saldo. Passe o dinheiro para outro caixa antes de desativar.`);
      const aberta = await mov.sessaoAberta(c, conta.id);
      if (aberta && (!novo.controla_sessao || !novo.ativo)) falhar(409, `${conta.nome} está aberto. Feche o caixa antes de mudar isso.`);
      if (!novo.permite_negativo && Number(conta.saldo) < 0) falhar(409, `${conta.nome} está negativo agora: não dá para desligar "pode ficar negativo".`);
      const { rows: [k] } = await c.query(
        `UPDATE caixa_contas SET nome = $2, tipo = $3, controla_sessao = $4, permite_negativo = $5, atendente = $6, responsavel = $7, obs = $8, ativo = $9, exige_comprovante = $10
         WHERE id = $1 RETURNING *`,
        [conta.id, novo.nome, novo.tipo, novo.controla_sessao, novo.permite_negativo, novo.atendente, novo.responsavel, novo.obs, novo.ativo, novo.exige_comprovante]);
      await auditar(c, { por, acao: 'editar', alvo: 'conta', alvoId: k.id, antes: daLinha(conta), depois: daLinha(k) });
      /* Saldo inicial: só se troca enquanto o caixa não tem outro movimento. Depois, a correção é por ajuste. */
      if (temSaldo) {
        const { rows: [atual] } = await c.query(`${SELECT} WHERE k.id = $1`, [k.id]);
        const a = daLinha(atual);
        if (a.saldoInicial !== saldoInicial || (saldoInicial && a.dataSaldoInicial !== dataSaldo)) {
          if (a.outrosMovimentos) falhar(409, 'Esse caixa já tem movimentos: o saldo inicial não se altera mais. Corrija com um lançamento.');
          await lancarSaldoInicial(c, k, saldoInicial, dataSaldo, por);
        }
      }
      return daLinha(k);
    });
  } catch (err) {
    if (err.code === '23505') falhar(409, 'Já existe um caixa com esse nome.');
    throw err;
  }
}

module.exports = { TIPOS, PADRAO, preparar, listar, salvar };
