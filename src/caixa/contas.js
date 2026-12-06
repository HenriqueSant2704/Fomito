// Cadastro de caixas: cada lugar onde fica dinheiro da loja (seção 3 do plano do Lucas).
// QUEM MONTA OS CAIXAS É O RESTAURANTE (01/12): uns fazem tudo num caixa só, outros têm um caixa por
// atendente, por motoboy, por maquininha, um cofre... O sistema não cria caixas sozinho: numa loja nova
// começa só com o "Caixa 1" (abre e fecha, recebe dinheiro, cartão e Pix) e o "Cofre". Dali em diante o
// administrador cria, edita, desativa e exclui.
//   • recebe:   o que o caixa aceita num recebimento (dinheiro, cartao, pix). Quem recebe escolhe o caixa
//               entre os abertos que aceitam aquela forma.
//   • usuarios: quem da equipe usa o caixa: é o que já vem marcado quando essa pessoa recebe.
//   • destino_outros: no fechamento, o cartão e o Pix vão para esse caixa (ex.: a conta do banco).
//   • Excluir: caixa que nunca teve movimento some de verdade. Com movimento, é desativado (sai das
//     escolhas, mas o extrato, os fechamentos e os relatórios continuam certos).
// O campo "papel" ficou só para a migração dos caixas antigos (gaveta, cofre, bolsa, histórico).
const db = require('../db');
const { falhar, texto } = require('../util');
const { centavos, dia, diaValido } = require('./dinheiro');
const { auditar } = require('./auditoria');
const mov = require('./movimentos');
const categorias = require('./categorias');
const formas = require('../formas'); // Etapa 5: o "recebe" do caixa e as formas que entram nele andam juntos

const TIPOS = {
  dinheiro_fisico: 'Dinheiro físico',
  conta_bancaria: 'Conta bancária',
  carteira_digital: 'Maquininha / carteira digital',
  app_delivery: 'App de delivery',
  entregador: 'Caixa do entregador',
  outro: 'Outro',
};
/* O que um caixa pode receber nos pagamentos */
const RECEBE = { dinheiro: 'Dinheiro', cartao: 'Cartão', pix: 'Pix' };
/* Padrão do Lucas: dinheiro físico e entregador abrem e fecham e não ficam negativos */
const comSessaoPadrao = (tipo) => tipo === 'dinheiro_fisico' || tipo === 'entregador';
const recebePadrao = (tipo) => ({ dinheiro_fisico: ['dinheiro', 'cartao', 'pix'], entregador: ['dinheiro', 'cartao', 'pix'], conta_bancaria: ['pix'], carteira_digital: ['cartao'] }[tipo] || []);

/* Loja nova: só estes dois. O resto o restaurante cria. */
const PADRAO = [
  { papel: 'gaveta', nome: 'Caixa 1', tipo: 'dinheiro_fisico', controla_sessao: true, atendente: true, recebe: ['dinheiro', 'cartao', 'pix'], ordem: 1 },
  { papel: 'cofre', nome: 'Cofre', tipo: 'dinheiro_fisico', controla_sessao: false, atendente: false, recebe: [], ordem: 2 },
];

/** Cria as categorias e, numa loja sem nenhum caixa, o Caixa 1 e o Cofre (roda ao ligar o servidor). */
async function preparar(c = db) {
  await categorias.preparar(c);
  const { rows: [n] } = await c.query("SELECT count(*)::int AS n FROM caixa_contas WHERE papel IS DISTINCT FROM 'historico'");
  if (n.n) return;
  for (const k of PADRAO) {
    await c.query(
      `INSERT INTO caixa_contas (papel, nome, tipo, controla_sessao, atendente, recebe, ordem) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`,
      [k.papel, k.nome, k.tipo, k.controla_sessao, k.atendente, k.recebe, k.ordem]);
  }
}

/**
 * Uma vez só (marco "caixas_restaurante"): os caixas que o sistema tinha criado sozinho passam a ser caixas comuns,
 * recebendo o mesmo que recebiam antes: a gaveta e as bolsas o dinheiro, o banco o Pix, a maquininha o cartão.
 * A bolsa fica marcada como o caixa da pessoa dona dela.
 */
async function migrarRestaurante() {
  return db.tx(async (t) => {
    await t.query('LOCK TABLE caixa_marcos IN EXCLUSIVE MODE');
    const { rows: ja } = await t.query("SELECT 1 FROM caixa_marcos WHERE nome = 'caixas_restaurante'");
    if (ja.length) return null;
    const recebe = { gaveta: ['dinheiro'], bolsa: ['dinheiro'], banco: ['pix'], maquininha: ['cartao'] };
    let n = 0;
    for (const [papel, formas] of Object.entries(recebe)) {
      const r = await t.query("UPDATE caixa_contas SET recebe = $2 WHERE papel = $1 AND recebe = '{}'", [papel, formas]);
      n += r.rowCount;
    }
    await t.query("UPDATE caixa_contas SET usuarios = ARRAY[pessoa] WHERE papel = 'bolsa' AND pessoa IS NOT NULL AND usuarios = '{}'");
    await t.query("INSERT INTO caixa_marcos (nome, dados) VALUES ('caixas_restaurante', $1)", [{ caixas: n }]);
    return { caixas: n };
  });
}

const daLinha = (x) => ({
  id: x.id, nome: x.nome, tipo: x.tipo, tipoNome: TIPOS[x.tipo], controlaSessao: x.controla_sessao, permiteNegativo: x.permite_negativo,
  atendente: x.atendente, exigeComprovante: !!x.exige_comprovante, saldo: Number(x.saldo), papel: x.papel, pessoa: x.pessoa, responsavel: x.responsavel, obs: x.obs, ativo: x.ativo, ordem: x.ordem,
  recebe: x.recebe || [], usuarios: x.usuarios || [], destinoOutros: x.destino_outros || null,
  ...(x.saldo_inicial !== undefined ? {
    saldoInicial: x.saldo_inicial == null ? 0 : Number(x.saldo_inicial), dataSaldoInicial: x.data_saldo_inicial || null,
    outrosMovimentos: Number(x.outros || 0) > 0, sessaoAberta: x.sessao_aberta || null, temMovimento: Number(x.todos || 0) > 0,
  } : {}),
});

const SELECT = `
  SELECT k.*,
    (SELECT CASE WHEN m.direcao = 'entrada' THEN m.valor ELSE -m.valor END FROM caixa_movimentos m
      WHERE m.caixa = k.id AND m.origem = 'saldo_inicial' AND m.status = 'ativo' ORDER BY m.id DESC LIMIT 1) AS saldo_inicial,
    (SELECT m.data::text FROM caixa_movimentos m
      WHERE m.caixa = k.id AND m.origem = 'saldo_inicial' AND m.status = 'ativo' ORDER BY m.id DESC LIMIT 1) AS data_saldo_inicial,
    (SELECT count(*) FROM caixa_movimentos m WHERE m.caixa = k.id AND m.origem <> 'saldo_inicial') AS outros,
    (SELECT count(*) FROM caixa_movimentos m WHERE m.caixa = k.id) + (SELECT count(*) FROM caixa_sessoes s WHERE s.caixa = k.id) AS todos,
    (SELECT s.id FROM caixa_sessoes s WHERE s.caixa = k.id AND s.aberta) AS sessao_aberta
  FROM caixa_contas k`;

/** Lista com o saldo agora (e por forma) e o total geral (o atendente vê só os caixas marcados para ele). */
async function listar(usuario) {
  const admin = mov.todosOsCaixas(usuario); // Etapa 4: "Usar todos os caixas"
  const { rows } = await db.query(`${SELECT} ${admin ? '' : 'WHERE k.atendente'} ORDER BY k.ativo DESC, k.ordem, k.nome`);
  const contas = rows.map(daLinha);
  const porForma = await mov.saldosPorForma(db, contas.map((k) => k.id));
  for (const k of contas) k.saldos = porForma[k.id];
  return { contas, total: contas.filter((k) => k.ativo).reduce((s, k) => s + k.saldo, 0), tipos: TIPOS, recebe: RECEBE };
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

/* O que o caixa recebe e quem usa: listas limpas */
const lerRecebe = (v, padrao) => (Array.isArray(v) ? [...new Set(v.filter((f) => RECEBE[f]))] : padrao);
const lerUsuarios = (v, padrao) => (Array.isArray(v) ? [...new Set(v.map((n) => texto(n, 60)).filter(Boolean))].slice(0, 30) : padrao);

/** Pelo menos um caixa ativo precisa abrir e fechar: é com ele que a loja abre o dia */
async function exigirUmQueAbre(c, menos) {
  const { rows: [x] } = await c.query('SELECT count(*)::int AS n FROM caixa_contas WHERE ativo AND controla_sessao AND id <> $1', [menos]);
  if (!x.n) falhar(409, 'É necessário manter pelo menos um caixa ativo que abre e fecha: é com ele que a loja inicia o dia.');
}

/** Para onde vai o cartão e o Pix no fechamento: outro caixa ativo (ou nenhum) */
async function lerDestino(c, v, id) {
  if (v === undefined) return undefined;
  if (v === null || v === '' || v === 0) return null;
  const n = Number(v);
  if (n === Number(id)) falhar(400, 'O cartão e o Pix não podem ir para o próprio caixa.');
  const { rows: [k] } = await c.query('SELECT id, ativo, controla_sessao FROM caixa_contas WHERE id = $1', [n]);
  if (!k || !k.ativo) falhar(400, 'Escolha um caixa ativo para o cartão e o Pix.');
  if (k.controla_sessao) falhar(400, 'O cartão e o Pix vão para um caixa que fica sempre aberto (ex.: a conta do banco).');
  return n;
}

/** Cria (id null) ou edita um caixa. Só o administrador. */
/* Revisão de segurança do lote 2 (usuario: quem pede pela tela; sem ele, o servidor e os testes, que podem tudo):
   o campo "atendente" (o caixa aparece para o atendente) só muda com "Usar todos os caixas" (caixa.todos) ou sendo o
   administrador. Sem isso, Configurações liberaria qualquer caixa para todos. Caixa que a pessoa não vê: recusa. */
const SO_COM_TODOS = 'Liberar um caixa para o atendente pede a permissão "Usar todos os caixas".';
function podeMexerNoCaixa(usuario, conta) {
  if (usuario) mov.podeVer(usuario, conta);
}
async function conferirDestinoVisivel(c, usuario, destino) {
  if (!usuario || !destino || mov.todosOsCaixas(usuario)) return;
  const { rows: [k] } = await c.query('SELECT * FROM caixa_contas WHERE id = $1', [destino]);
  if (k) mov.podeVer(usuario, k);
}

/* Lote 10c (conferência do 10b; A CONFIRMAR COM O DONO, como as formas no lote 10b): "Formas que entram aqui" decide em
   qual caixa o dinheiro de cada forma entra. Só o administrador manda o campo formas: para os outros, 403 (a tela nem
   mostra a seção; responder 403 em vez de ignorar deixa claro que nada mudou). O "recebe" da tela antiga é o caminho
   indireto para o mesmo (sincronizarCaixa põe o caixa nas formas do grupo): para os outros ele é ignorado, e o caixa novo
   começa sem receber nada (o administrador escolhe as formas depois). Sem usuario (servidor e testes): tudo, como antes. */
const SO_ADMIN_FORMAS = 'Só o administrador escolhe as formas de pagamento que entram num caixa.';
const escolheFormas = (usuario) => !usuario || usuario.perfil === 'admin';

async function salvar(id, corpo, por, usuario = null) {
  if (Array.isArray(corpo.formas) && !escolheFormas(usuario)) falhar(403, SO_ADMIN_FORMAS);
  if (!escolheFormas(usuario)) corpo = { ...corpo, recebe: undefined };
  const nome = texto(corpo.nome, 60);
  if (!nome) falhar(400, 'Informe o nome do caixa.');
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
        if (usuario && bool(corpo.atendente, false) && !mov.todosOsCaixas(usuario)) falhar(403, SO_COM_TODOS);
        const destino = await lerDestino(c, corpo.destinoOutros, 0);
        await conferirDestinoVisivel(c, usuario, destino);
        const { rows: [k] } = await c.query(
          `INSERT INTO caixa_contas (nome, tipo, controla_sessao, permite_negativo, atendente, responsavel, obs, exige_comprovante, recebe, usuarios, destino_outros, ordem)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, (SELECT COALESCE(max(ordem), 0) + 1 FROM caixa_contas WHERE papel IS DISTINCT FROM 'historico')) RETURNING *`,
          [nome, tipo, bool(corpo.controlaSessao, comSessaoPadrao(tipo)), bool(corpo.permiteNegativo, false), bool(corpo.atendente, false),
            texto(corpo.responsavel, 60), texto(corpo.obs, 300), bool(corpo.exigeComprovante, false),
            lerRecebe(corpo.recebe, escolheFormas(usuario) ? recebePadrao(tipo) : []), lerUsuarios(corpo.usuarios, []), destino ?? null]);
        /* Lote 7: "Formas que entram aqui" (o cadastro manda); tela antiga, pelo recebe */
        if (Array.isArray(corpo.formas)) await formas.definirFormasDoCaixa(c, k.id, corpo.formas); else await formas.sincronizarCaixa(c, k.id, null, k);
        await auditar(c, { por, acao: 'criar', alvo: 'conta', alvoId: k.id, depois: daLinha(k) });
        if (saldoInicial) await lancarSaldoInicial(c, k, saldoInicial, dataSaldo, por);
        return daLinha({ ...k, saldo: k.saldo });
      }
      const conta = await mov.travarCaixa(c, id);
      podeMexerNoCaixa(usuario, conta);
      if (conta.papel === 'historico') falhar(409, 'O caixa do histórico antigo não se altera.');
      const destino = await lerDestino(c, corpo.destinoOutros, conta.id);
      await conferirDestinoVisivel(c, usuario, destino);
      const novo = {
        nome, tipo,
        controla_sessao: bool(corpo.controlaSessao, conta.controla_sessao),
        permite_negativo: bool(corpo.permiteNegativo, conta.permite_negativo),
        atendente: bool(corpo.atendente, conta.atendente),
        responsavel: corpo.responsavel === undefined ? conta.responsavel : texto(corpo.responsavel, 60),
        obs: corpo.obs === undefined ? conta.obs : texto(corpo.obs, 300),
        ativo: bool(corpo.ativo, conta.ativo),
        exige_comprovante: bool(corpo.exigeComprovante, conta.exige_comprovante),
        recebe: lerRecebe(corpo.recebe, conta.recebe || []),
        usuarios: lerUsuarios(corpo.usuarios, conta.usuarios || []),
        destino_outros: destino === undefined ? conta.destino_outros : destino,
      };
      if (usuario && novo.atendente !== conta.atendente && !mov.todosOsCaixas(usuario)) falhar(403, SO_COM_TODOS);
      if (!novo.ativo && conta.ativo && Number(conta.saldo) !== 0) falhar(409, `${conta.nome} ainda tem saldo. Transfira o dinheiro para outro caixa antes de desativar.`);
      const aberta = await mov.sessaoAberta(c, conta.id);
      if (aberta && (!novo.controla_sessao || !novo.ativo)) falhar(409, `${conta.nome} está aberto. Feche o caixa antes de mudar isso.`);
      if (conta.ativo && conta.controla_sessao && (!novo.ativo || !novo.controla_sessao)) await exigirUmQueAbre(c, conta.id);
      if (!novo.permite_negativo && Number(conta.saldo) < 0) falhar(409, `${conta.nome} está negativo agora: não é possível desligar "pode ficar negativo".`);
      const { rows: [k] } = await c.query(
        `UPDATE caixa_contas SET nome = $2, tipo = $3, controla_sessao = $4, permite_negativo = $5, atendente = $6, responsavel = $7, obs = $8, ativo = $9, exige_comprovante = $10,
           recebe = $11, usuarios = $12, destino_outros = $13
         WHERE id = $1 RETURNING *`,
        [conta.id, novo.nome, novo.tipo, novo.controla_sessao, novo.permite_negativo, novo.atendente, novo.responsavel, novo.obs, novo.ativo, novo.exige_comprovante,
          novo.recebe, novo.usuarios, novo.destino_outros]);
      /* Desativado: os outros caixas que mandavam o cartão e o Pix para ele deixam de mandar */
      if (!k.ativo) await c.query('UPDATE caixa_contas SET destino_outros = NULL WHERE destino_outros = $1', [k.id]);
      if (Array.isArray(corpo.formas) && k.ativo) await formas.definirFormasDoCaixa(c, k.id, corpo.formas); else await formas.sincronizarCaixa(c, k.id, conta, k);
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
  } finally {
    formas.invalidar();
  }
}

/**
 * Exclui um caixa. Sem nenhum movimento nem abertura: apaga de verdade.
 * Com histórico: DESATIVA (some das escolhas, mas extrato, fechamentos e relatórios continuam certos).
 * Nos dois casos precisa estar fechado e com saldo zero.
 */
async function excluir(id, por, usuario = null) {
  try {
    return await excluirNaTx(id, por, usuario);
  } finally {
    formas.invalidar();
  }
}
async function excluirNaTx(id, por, usuario) {
  return db.tx(async (c) => {
    const conta = await mov.travarCaixa(c, id);
    podeMexerNoCaixa(usuario, conta);
    if (conta.papel === 'historico') falhar(409, 'O caixa do histórico antigo não se exclui.');
    if (await mov.sessaoAberta(c, conta.id)) falhar(409, `${conta.nome} está aberto. Feche o caixa antes de excluir.`);
    if (Number(conta.saldo) !== 0) falhar(409, `${conta.nome} ainda tem saldo. Transfira o dinheiro para outro caixa antes de excluir.`);
    if (conta.ativo && conta.controla_sessao) await exigirUmQueAbre(c, conta.id);
    const { rows: [u] } = await c.query(`SELECT
      (SELECT count(*) FROM caixa_movimentos WHERE caixa = $1) + (SELECT count(*) FROM caixa_sessoes WHERE caixa = $1)
      + (SELECT count(*) FROM caixa_repasses WHERE origem = $1 OR destino = $1) AS n`, [conta.id]);
    await c.query('UPDATE caixa_contas SET destino_outros = NULL WHERE destino_outros = $1', [conta.id]);
    await formas.tirarCaixa(c, conta.id); // sai das formas de pagamento (e deixa de ser o padrão de alguma)
    if (Number(u.n) === 0) {
      await c.query('DELETE FROM caixa_contas WHERE id = $1', [conta.id]);
      await auditar(c, { por, acao: 'excluir', alvo: 'conta', alvoId: conta.id, antes: daLinha(conta) });
      return { apagado: true, nome: conta.nome };
    }
    if (!conta.ativo) falhar(409, `${conta.nome} já está desativado.`);
    await c.query('UPDATE caixa_contas SET ativo = false WHERE id = $1', [conta.id]);
    await auditar(c, { por, acao: 'desativar', alvo: 'conta', alvoId: conta.id, antes: { ativo: true }, depois: { ativo: false } });
    return { desativado: true, nome: conta.nome };
  });
}

module.exports = { TIPOS, RECEBE, PADRAO, preparar, migrarRestaurante, listar, salvar, excluir, daLinha };
