// ETAPA 4 · PERMISSÕES CONFIGURÁVEIS (docs/qualidade/ETAPA4-PLANO-TECNICO.md).
// Lote 1: a base, sem mudar o comportamento de nada (rotas, serviços, lerSessao e telas continuam como estavam).
//
//   • O catálogo das chaves fica em public/compartilhado/js/permissoes.js (o mesmo arquivo nas telas).
//   • Administrador pode tudo. Garçom e motoboy não entram no modelo (nenhuma chave do catálogo).
//   • Atendente: com a lista (usuario.permissoes), vale a lista. Sem a lista:
//       - SEM perfil (usuario.perfilId nulo ou ausente): vale o padrão de hoje (ATENDENTE_PADRAO e "Ajustar a
//         diferença" se a loja ligou config.caixa.atendenteAjusta). Quem ainda não foi ligado não perde nem ganha acesso;
//       - COM perfil (usuario.perfilId preenchido) e sem a lista: NEGA. A partir do lote 2, quem tem perfil sempre chega
//         com a lista (daLinha); lista faltando aí é erro de quem montou o usuário, e o erro fecha, não abre.
//   • Efetivas = (perfil ∪ mais) − menos, só com chaves do catálogo. Teto = o da pessoa; vazio = o do perfil.
//
// Migração (preparar): uma vez só, com o marco "permissoes_v1" em caixa_marcos e LOCK (dois servidores subindo
// juntos: só um migra), cria o perfil "Atendente" (sistema = 'atendente') com o que o atendente pode hoje.
// Depois, em TODA inicialização, liga a esse perfil os atendentes que ainda estão sem perfil.
/* O banco é carregado na hora do uso: auth.js usa este arquivo, e o teste de sessão roda sem banco */
const banco = () => require('./db');
const { falhar, texto } = require('./util');
const catalogo = require('../public/compartilhado/js/permissoes.js');

const MARCO = 'permissoes_v1';
const MARCO_PRONTOS = 'permissoes_v2_perfis_prontos';
/* Perfil pronto "Cozinha" e a chave "Ver valores dos pedidos" nos perfis de antes (decisão do dono, 07/12, PLANO seção 26) */
const MARCO_COZINHA = 'permissoes_v3_perfil_cozinha';
const CHAVE_VALORES = 'pedidos.valores';
const SISTEMA_ATENDENTE = 'atendente';

/* Perfis prontos (decisão do dono, 06/12, PLANO seção 22), criados uma vez, sem ninguém ligado. O dono ajusta ou apaga.
   Não são "do sistema" (sistema vazio): apagar ou renomear não faz voltar. Já existe um perfil com o mesmo nome: fica o dele.
     Gerente: quase tudo, menos Equipe e Configurações, com desconto até 10%.
     Caixa:   Frente de caixa, Pedidos, Comandas e Caixas, mais abrir e fechar caixa, registrar entrada, saída e repasse,
              ver Movimentações e cancelar pedido (decisão do dono de 07/12, PLANO seção 23); sem ver saldos (abre e
              fecha às cegas) e sem desconto. Vê os valores dos pedidos (é quem recebe).
   "Ver valores dos pedidos" (pedidos.valores) nasceu em 07/12, junto com o perfil Cozinha: entra nos dois, como em todos
   os perfis de antes (marco permissoes_v3_perfil_cozinha), para nada mudar para quem já usa. */
const PERFIS_PRONTOS = [
  { nome: 'Gerente', permissoes: catalogo.CHAVES.filter((k) => !['tela.equipe', 'tela.configuracoes'].includes(k)), teto: 10 },
  { nome: 'Caixa', permissoes: catalogo.limpar(['tela.frente', 'tela.pedidos', 'tela.comandas', 'tela.caixas', 'caixa.abrir_fechar', 'caixa.movimentar', 'tela.movimentacoes', 'pedidos.cancelar', CHAVE_VALORES]), teto: null },
];
/* Cozinha (decisão do dono, 07/12, PLANO seção 26): só Pedidos (Iniciar e Marcar pronto) e Comandas (ver as rodadas da
   mesa), SEM "Ver valores dos pedidos" (vê os itens, as observações e o tempo), sem caixa, clientes ou desconto.
   Criado uma vez (marco permissoes_v3_perfil_cozinha), sem ninguém ligado; o dono ajusta ou apaga em Equipe › Perfis. */
const PERFIL_COZINHA = { nome: 'Cozinha', permissoes: catalogo.limpar(['tela.pedidos', 'tela.comandas']), teto: null };

/** "Ajustar a diferença" ligada para o atendente nesta loja (Configurações › Caixa, antes da Etapa 4) */
const atendenteAjusta = () => require('./loja').obter()?.config?.caixa?.atendenteAjusta === true;

/** O que o atendente sem lista pode: exatamente o de hoje */
const padraoDaLoja = () => catalogo.padraoDoAtendente(atendenteAjusta());

function conferirChave(chave) {
  /* Chave errada numa guarda seria um buraco silencioso (o admin passaria e o resto não): falha na hora */
  if (!catalogo.existe(chave)) throw new Error(`Permissão desconhecida: ${chave}`);
}

/** A pessoa pode fazer isto? (usuario = { perfil, perfilId?, permissoes? }) */
function pode(usuario, chave) {
  conferirChave(chave);
  if (!usuario) return false;
  if (usuario.perfil === 'admin') return true;
  if (usuario.perfil !== 'atendente') return false;
  if (Array.isArray(usuario.permissoes)) return usuario.permissoes.includes(chave);
  if (usuario.perfilId !== null && usuario.perfilId !== undefined) return false; // tem perfil e a lista não veio: nega
  /* O padrão de hoje: só "Ajustar a diferença" depende da loja (o resto não precisa carregar a loja nem o banco) */
  return chave === 'caixa.ajustar_diferenca' ? atendenteAjusta() : catalogo.ATENDENTE_PADRAO.includes(chave);
}

/** Pode pelo menos uma destas? (aceita podeAlguma(u, 'a', 'b') ou podeAlguma(u, ['a', 'b'])) */
function podeAlguma(usuario, ...chaves) {
  const lista = chaves.flat();
  lista.forEach(conferirChave);
  return lista.some((k) => pode(usuario, k));
}

/** Permissões efetivas: (perfil ∪ mais) − menos, só chaves do catálogo, na ordem do catálogo */
function efetivas(doPerfil, mais, menos) {
  const tira = catalogo.limpar(menos);
  return catalogo.limpar([...catalogo.limpar(doPerfil), ...catalogo.limpar(mais)]).filter((k) => !tira.includes(k));
}

const numeroOuNada = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

/** Teto do desconto em %: o da pessoa; se ela não tiver, o do perfil; nenhum dos dois = null.
    soPelaLiberacao (07/12): a pessoa tem "Dar desconto" só porque foi liberada para ela (o perfil não dá). Sem limite
    próprio, fica com 0 (só acréscimo) até o administrador informar o dela: o perfil pode ter perdido o desconto depois. */
function tetoDe(tetoPessoa, tetoPerfil, soPelaLiberacao = false) {
  return numeroOuNada(tetoPessoa) ?? (soPelaLiberacao ? 0 : numeroOuNada(tetoPerfil));
}
const soPelaLiberacao = (doPerfil, mais) => !(doPerfil || []).includes('pedidos.desconto') && (mais || []).includes('pedidos.desconto');

/* Colunas e junção que o lerSessao do lote 2 precisa (u = usuarios, p = perfis); daLinha() monta o resultado */
const CAMPOS_PESSOA = `u.perfil, u.perfil_id, u.permissoes_mais, u.permissoes_menos, u.teto_ajuste,
  p.nome AS perfil_nome, p.permissoes AS perfil_permissoes, p.teto_ajuste AS perfil_teto,
  EXISTS (SELECT 1 FROM caixa_marcos WHERE nome = '${MARCO}') AS permissoes_migradas`;
/* Atendente sem perfil (ainda não ligado): junta o perfil do sistema, que vale para ele depois da migração (lote 6b) */
const JUNTAR_PERFIL = `LEFT JOIN perfis p ON p.id = COALESCE(u.perfil_id,
  CASE WHEN u.perfil = 'atendente' THEN (SELECT id FROM perfis WHERE sistema = '${SISTEMA_ATENDENTE}') END)`;

/**
 * Perfil, permissões efetivas e teto a partir de uma linha com CAMPOS_PESSOA (é o que vai para req.usuario no lote 2).
 *   admin → todas as chaves; garçom e motoboy → nenhuma;
 *   atendente sem perfil → o padrão de hoje com os ajustes dela; atendente com perfil → (perfil ∪ mais) − menos.
 *   Sempre devolve a lista: com ela, pode() nunca precisa do padrão para quem tem perfil.
 */
function daLinha(u) {
  const base = { perfilId: u.perfil_id ?? null, perfilNome: u.perfil_nome || null };
  if (u.perfil === 'admin') return { ...base, permissoes: [...catalogo.CHAVES], teto: null };
  if (u.perfil !== 'atendente') return { ...base, permissoes: [], teto: null };
  /* "Atendente sem perfil" não é uma forma de dar nem de tirar acesso:
       • antes da migração (marco permissoes_v1 ausente), o padrão de hoje, para ninguém perder acesso;
       • depois dela, vale o perfil do sistema ("Atendente"), que o JUNTAR_PERFIL já trouxe (revisão final, lote 6b:
         antes, um atendente que ficasse sem a ligação perdia todo o acesso). A migração liga e a Equipe exige o perfil;
       • migrado e sem nenhum perfil do sistema (não deve acontecer: ele nasce junto com o marco): não pode nada. */
  if (base.perfilId === null && u.permissoes_migradas) {
    if (!u.perfil_permissoes) return { ...base, permissoes: [], teto: null };
    return { ...base, permissoes: efetivas(u.perfil_permissoes, u.permissoes_mais, u.permissoes_menos), teto: tetoDe(u.teto_ajuste, u.perfil_teto, soPelaLiberacao(u.perfil_permissoes, u.permissoes_mais)) };
  }
  const doPerfil = base.perfilId === null ? padraoDaLoja() : u.perfil_permissoes;
  return { ...base, permissoes: efetivas(doPerfil, u.permissoes_mais, u.permissoes_menos), teto: tetoDe(u.teto_ajuste, u.perfil_teto, soPelaLiberacao(doPerfil, u.permissoes_mais)) };
}

/** daLinha() de uma pessoa da equipe, lida do banco (null se ela não existe) */
async function daPessoa(id, c = banco()) {
  const { rows: [u] } = await c.query(`SELECT ${CAMPOS_PESSOA} FROM usuarios u ${JUNTAR_PERFIL} WHERE u.id = $1`, [id]);
  return u ? daLinha(u) : null;
}

/**
 * Equipe (POST e PUT /usuarios): acerta o perfil depois de gravar o tipo da pessoa, na mesma transação.
 *   passou a ser (ou continua) atendente → fica no perfil que já tinha; sem perfil → o perfil do sistema ("Atendente");
 *   deixou de ser atendente → perfil, liberadas, bloqueadas e teto voltam a vazio (nada fica guardado para uma volta).
 */
async function acertarTipo(c, id, perfil, acesso = {}) {
  if (perfil !== 'atendente') {
    await c.query("UPDATE usuarios SET perfil_id = NULL, permissoes_mais = '{}', permissoes_menos = '{}', teto_ajuste = NULL WHERE id = $1", [id]);
    return;
  }
  /* Lote 4: o perfil escolhido (perfilId) ou, sem ele (corpo antigo { perfil: 'atendente' }), o que já tinha;
     sem nenhum, o perfil do sistema ("Atendente") */
  if (acesso.perfilId !== undefined) {
    /* FOR KEY SHARE: excluir este perfil ao mesmo tempo espera esta ligação (e depois vê a pessoa nele) */
    const { rows: [p] } = await c.query('SELECT id FROM perfis WHERE id = $1 FOR KEY SHARE', [acesso.perfilId]);
    if (!p) falhar(400, 'Perfil não encontrado. Atualize a página e escolha de novo.');
    await c.query('UPDATE usuarios SET perfil_id = $2 WHERE id = $1', [id, p.id]);
  } else {
    await c.query('UPDATE usuarios SET perfil_id = COALESCE(perfil_id, (SELECT id FROM perfis WHERE sistema = $2)) WHERE id = $1', [id, SISTEMA_ATENDENTE]);
  }
  if (acesso.mais !== undefined) await c.query('UPDATE usuarios SET permissoes_mais = $2 WHERE id = $1', [id, acesso.mais]);
  if (acesso.menos !== undefined) await c.query('UPDATE usuarios SET permissoes_menos = $2 WHERE id = $1', [id, acesso.menos]);
  if (acesso.teto !== undefined) await c.query('UPDATE usuarios SET teto_ajuste = $2 WHERE id = $1', [id, acesso.teto]);
  /* O teto só da pessoa só vale com "Dar desconto ou acréscimo" nas permissões efetivas dela (conferido quando o corpo
     mexe no acesso; o corpo antigo, sem nada disso, salva o resto como sempre) */
  if ([acesso.perfilId, acesso.mais, acesso.menos, acesso.teto].every((v) => v === undefined)) return;
  const p = await daPessoa(id, c);
  const { rows: [u] } = await c.query('SELECT teto_ajuste FROM usuarios WHERE id = $1', [id]);
  if (u.teto_ajuste != null && !p.permissoes.includes('pedidos.desconto')) falhar(400, SO_TETO_COM_DESCONTO);
  /* Revisão de 07/12 (P1): desconto liberado só para a pessoa (o perfil não tem) pede o limite só dela, como no perfil */
  if (u.teto_ajuste == null && p.permissoes.includes('pedidos.desconto')) {
    const { rows: [pf] } = await c.query('SELECT pf.permissoes FROM usuarios u JOIN perfis pf ON pf.id = u.perfil_id WHERE u.id = $1', [id]);
    if (!(pf?.permissoes || []).includes('pedidos.desconto')) falhar(400, TETO_DA_PESSOA);
  }
}

/**
 * Interruptor "o atendente também faz ajuste" (Configurações › Caixa), enquanto ele existir: põe ou tira
 * caixa.ajustar_diferenca do perfil do sistema, na mesma transação da configuração (ajustes.definirQuem).
 * Assim o interruptor e o perfil "Atendente" nunca ficam diferentes.
 */
async function acertarAjusteDoAtendente(c, ligado) {
  const CHAVE = 'caixa.ajustar_diferenca';
  await c.query(
    `UPDATE perfis SET permissoes = CASE WHEN $2 THEN (CASE WHEN $3 = ANY(permissoes) THEN permissoes ELSE array_append(permissoes, $3) END)
                                         ELSE array_remove(permissoes, $3) END
      WHERE sistema = $1`, [SISTEMA_ATENDENTE, ligado === true, CHAVE]);
}

/* ---------- Lote 4: API da Equipe e dos Perfis (só o administrador; as rotas ficam em src/rotas.js) ---------- */
const TETO_INVALIDO = 'O limite de desconto precisa ser de 0% a 100%.';
const TETO_DA_PESSOA = 'Informe o limite de desconto só desta pessoa, de 0% a 100%: o perfil dela não dá desconto. Para não limitar, informe 100%.';
const SO_TETO_COM_DESCONTO = 'O limite de desconto só vale com a permissão "Dar desconto ou acréscimo".';

/** Teto em %: undefined = não veio (não muda); null ou '' = sem teto (o do perfil); senão, de 0 a 100 (0 desde 07/12) */
function lerTeto(v) {
  if (v === undefined) return undefined;
  if (v === null || String(v).trim() === '') return null; // espaços também (Number('  ') daria 0)
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 100) falhar(400, TETO_INVALIDO);
  return Math.round(n * 100) / 100;
}
/* Decisão do dono de 07/12: no perfil, com "Dar desconto ou acréscimo", o limite é obrigatório, de 0 a 100 (sem limite = 100).
   Os perfis já gravados sem número ficam como estão até alguém salvar o perfil de novo. */
const TETO_DO_PERFIL = 'Informe o limite de desconto do perfil, de 0% a 100%. Para não limitar, informe 100%.';
function lerTetoDoPerfil(v, comDesconto) {
  const vazio = v === undefined || v === null || String(v).trim() === '';
  if (!comDesconto) {
    if (!vazio) falhar(400, SO_TETO_COM_DESCONTO);
    return null;
  }
  if (vazio) falhar(400, TETO_DO_PERFIL);
  const n = typeof v === 'number' ? v : Number(String(v).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > 100) falhar(400, TETO_DO_PERFIL);
  return Math.round(n * 100) / 100;
}
/** Lista de chaves: só do catálogo (chave desconhecida: 400); undefined = não veio */
function lerChaves(v) {
  if (v === undefined) return undefined;
  if (!Array.isArray(v)) falhar(400, 'Envie as permissões como uma lista.');
  for (const k of v) if (typeof k !== 'string' || !catalogo.existe(k)) falhar(400, `Permissão desconhecida: ${String(k).slice(0, 60)}`);
  return catalogo.limpar(v);
}
/** O acesso da pessoa vindo da Equipe: { perfilId, mais, menos, teto } (undefined = não veio, fica como está) */
function lerAcesso(corpo = {}) {
  let perfilId;
  if (corpo.perfilId !== undefined) {
    perfilId = Number(corpo.perfilId);
    if (corpo.perfilId === null || corpo.perfilId === '' || !Number.isSafeInteger(perfilId) || perfilId <= 0) falhar(400, 'Escolha o perfil desta pessoa.');
  }
  return { perfilId, mais: lerChaves(corpo.mais), menos: lerChaves(corpo.menos), teto: lerTeto(corpo.teto) };
}

const daPerfil = (p) => ({ id: p.id, nome: p.nome, permissoes: p.permissoes || [], teto: p.teto_ajuste == null ? null : Number(p.teto_ajuste), sistema: p.sistema || null, pessoas: Number(p.pessoas || 0) });
const SELECT_PERFIS = 'SELECT p.*, (SELECT count(*) FROM usuarios u WHERE u.perfil_id = p.id) AS pessoas FROM perfis p';

/** Os perfis (com quantas pessoas cada um tem) e o catálogo para a tela */
async function listarPerfis(c = banco()) {
  const { rows } = await c.query(`${SELECT_PERFIS} ORDER BY p.sistema IS NULL, p.nome`);
  return { perfis: rows.map(daPerfil), catalogo: catalogo.CATALOGO, grupos: catalogo.GRUPOS };
}

/**
 * Cria (id nulo) ou edita um perfil. nome de 2 a 40 letras, único; permissoes: chaves do catálogo, com pelo menos uma
 * tela; teto: de 0 a 100, obrigatório com "Dar desconto ou acréscimo" e só com ela (07/12). O perfil "Atendente" do sistema pode ser
 * editado (é o perfil dos atendentes de hoje), mas não perde a marca de sistema; mudar "Ajustar a diferença" nele
 * acerta junto o interruptor de Configurações › Caixa (os dois nunca ficam diferentes).
 */
async function salvarPerfil(id, corpo = {}) {
  const nome = texto(corpo.nome, 60).trim();
  if (nome.length < 2 || nome.length > 40) falhar(400, 'O nome do perfil precisa ter de 2 a 40 letras.');
  const lista = lerChaves(corpo.permissoes ?? []);
  if (!lista.some((k) => k.startsWith('tela.'))) falhar(400, 'Escolha pelo menos uma tela para o perfil.');
  const teto = lerTetoDoPerfil(corpo.teto, lista.includes('pedidos.desconto'));
  const loja = require('./loja');
  let mudouInterruptor = false;
  try {
    const p = await banco().tx(async (t) => {
      let linha;
      if (id == null) {
        ({ rows: [linha] } = await t.query('INSERT INTO perfis (nome, permissoes, teto_ajuste) VALUES ($1, $2, $3) RETURNING *', [nome, lista, teto]));
      } else {
        const n = Number(id);
        if (!Number.isSafeInteger(n)) falhar(404, 'Perfil não encontrado.');
        ({ rows: [linha] } = await t.query('UPDATE perfis SET nome = $2, permissoes = $3, teto_ajuste = $4 WHERE id = $1 RETURNING *', [n, nome, lista, teto]));
        if (!linha) falhar(404, 'Perfil não encontrado.');
        /* O perfil do sistema e o interruptor "o atendente também faz ajuste" andam juntos */
        if (linha.sistema === SISTEMA_ATENDENTE) {
          const ajusta = lista.includes('caixa.ajustar_diferenca');
          if (ajusta !== atendenteAjusta()) {
            await loja.salvarConfig(loja.obter().config, { c: t, atendenteAjusta: ajusta });
            mudouInterruptor = true;
          }
        }
      }
      const { rows: [comPessoas] } = await t.query(`${SELECT_PERFIS} WHERE p.id = $1`, [linha.id]);
      return daPerfil(comPessoas);
    });
    if (mudouInterruptor) await loja.carregar();
    return p;
  } catch (err) {
    if (mudouInterruptor) await loja.carregar().catch(() => {});
    if (err.code === '23505') falhar(409, 'Já existe um perfil com esse nome.');
    throw err;
  }
}

/** Exclui um perfil sem ninguém. O "Atendente" do sistema nunca se exclui. */
async function excluirPerfil(id) {
  const n = Number(id);
  if (!Number.isSafeInteger(n)) falhar(404, 'Perfil não encontrado.');
  return banco().tx(async (t) => {
    const { rows: [p] } = await t.query('SELECT * FROM perfis WHERE id = $1 FOR UPDATE', [n]);
    if (!p) falhar(404, 'Perfil não encontrado.');
    if (p.sistema) falhar(409, `O perfil ${p.nome} é o perfil do sistema para os atendentes e não pode ser excluído. Ele pode ser editado.`);
    const { rows: [q] } = await t.query('SELECT count(*)::int AS n FROM usuarios WHERE perfil_id = $1', [n]);
    if (q.n) falhar(409, `${p.nome} tem ${q.n} ${q.n === 1 ? 'pessoa' : 'pessoas'}. Troque o perfil delas antes de excluir.`);
    try {
      await t.query('DELETE FROM perfis WHERE id = $1', [n]);
    } catch (err) {
      /* Alguém foi ligado ao perfil no mesmo instante: o banco recusa (chave estrangeira) */
      if (err.code === '23503') falhar(409, `${p.nome} acabou de receber uma pessoa. Troque o perfil dela antes de excluir.`);
      throw err;
    }
    return { excluido: true, nome: p.nome };
  });
}

/** A Equipe com o acesso de cada um (tela Equipe › Pessoas) */
async function listarEquipe(c = banco()) {
  const { rows } = await c.query(`SELECT u.nome, u.usuario, ${CAMPOS_PESSOA} FROM usuarios u ${JUNTAR_PERFIL} ORDER BY u.perfil = 'admin' DESC, u.nome`);
  return rows.map((u) => ({
    nome: u.nome, usuario: u.usuario, perfil: u.perfil, ...daLinha(u),
    mais: u.permissoes_mais || [], menos: u.permissoes_menos || [], tetoProprio: u.teto_ajuste == null ? null : Number(u.teto_ajuste),
  }));
}

/*
 * Ações que o atendente faz hoje e que não têm chave própria no catálogo: usam a chave da tela onde estão.
 * Foi a base do mapa "rota → chave" do lote 2: as guardas estão nas rotas e a tabela completa em test/permissoes-lote2.test.js
 * (o /clientes/novo aceita também tela.frente, para o "Cadastrar este cliente?" da Frente de caixa).
 */
const ROTA_CHAVE = {
  'POST /loja/aberta': 'tela.pedidos', // pausar/retomar os pedidos (interruptor do topo do painel)
  'POST /loja/mesas': 'tela.comandas', // quantidade de mesas
  'GET /mesas/:numero/qr.svg': 'tela.comandas', // QR da mesa
  'GET /mesas/imprimir': 'tela.comandas', // imprimir os QR das mesas
  'POST /financeiro/movimentos/:id/anexos': 'tela.movimentacoes', // anexar comprovante a um lançamento
  'GET /financeiro/anexos/:id': 'tela.movimentacoes', // ver o comprovante
  'POST /clientes/novo': 'tela.clientes', // cadastrar cliente pelo painel
};

/* Liga ao perfil do sistema os atendentes sem perfil (na transação de quem chama) */
const ligarAtendentes = async (t) => (await t.query(
  `UPDATE usuarios SET perfil_id = p.id FROM perfis p
    WHERE p.sistema = $1 AND usuarios.perfil = 'atendente' AND usuarios.perfil_id IS NULL`, [SISTEMA_ATENDENTE])).rowCount;

/** Migração (uma vez) e ligação dos atendentes sem perfil (toda vez). Roda logo depois de loja.carregar(), antes de aceitar requisições.
    Revisão final (lote 6b): a ligação vai na MESMA transação do marco. Antes, se a subida falhasse entre o marco e a
    ligação, os atendentes ficavam migrados e sem perfil. */
async function preparar() {
  const db = banco();
  let ligados = 0;
  const migrou = await db.tx(async (t) => {
    await t.query('LOCK TABLE caixa_marcos IN EXCLUSIVE MODE');
    const { rows: ja } = await t.query('SELECT 1 FROM caixa_marcos WHERE nome = $1', [MARCO]);
    if (ja.length) { ligados = await ligarAtendentes(t); return null; }
    /* Lê a opção direto do banco (não depende de a loja já estar na memória) */
    const { rows: [l] } = await t.query("SELECT (config->'caixa'->>'atendenteAjusta') = 'true' AS ajusta FROM loja WHERE id = 1");
    const ajusta = l?.ajusta === true;
    const permissoes = catalogo.padraoDoAtendente(ajusta);
    await t.query("INSERT INTO perfis (nome, permissoes, sistema) VALUES ('Atendente', $1, $2) ON CONFLICT DO NOTHING",
      [permissoes, SISTEMA_ATENDENTE]);
    const resumo = { permissoes, atendenteAjusta: ajusta };
    await t.query('INSERT INTO caixa_marcos (nome, dados) VALUES ($1, $2)', [MARCO, resumo]);
    ligados = await ligarAtendentes(t);
    return resumo;
  });
  const prontos = await db.tx(async (t) => {
    await t.query('LOCK TABLE caixa_marcos IN EXCLUSIVE MODE');
    const { rows: ja } = await t.query('SELECT 1 FROM caixa_marcos WHERE nome = $1', [MARCO_PRONTOS]);
    if (ja.length) return null;
    const criados = [];
    for (const p of PERFIS_PRONTOS) {
      const r = await t.query('INSERT INTO perfis (nome, permissoes, teto_ajuste) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [p.nome, p.permissoes, p.teto]);
      if (r.rowCount) criados.push(p.nome);
    }
    await t.query('INSERT INTO caixa_marcos (nome, dados) VALUES ($1, $2)', [MARCO_PRONTOS, { criados }]);
    return criados;
  });
  /* Perfil Cozinha (07/12), uma vez, com o mesmo LOCK dos outros marcos (dois servidores subindo juntos: só um faz).
     Primeiro, todo perfil que já existe ganha "Ver valores dos pedidos" (só acrescenta a chave; o resto fica como está);
     depois nasce o Cozinha, sem ela. A loja já tem um perfil "Cozinha": fica o dela (que ganhou a chave, como os outros). */
  const cozinha = await db.tx(async (t) => {
    await t.query('LOCK TABLE caixa_marcos IN EXCLUSIVE MODE');
    const { rows: ja } = await t.query('SELECT 1 FROM caixa_marcos WHERE nome = $1', [MARCO_COZINHA]);
    if (ja.length) return null;
    const { rows: comValores } = await t.query(
      'UPDATE perfis SET permissoes = array_append(permissoes, $1) WHERE NOT ($1 = ANY(permissoes)) RETURNING nome', [CHAVE_VALORES]);
    /* Revisão: "cozinha" ou "COZINHA" da loja também conta como o dela (o nome único do banco diferencia maiúsculas) */
    const { rows: dela } = await t.query('SELECT 1 FROM perfis WHERE lower(nome) = lower($1)', [PERFIL_COZINHA.nome]);
    const r = dela.length ? { rowCount: 0 } : await t.query('INSERT INTO perfis (nome, permissoes, teto_ajuste) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
      [PERFIL_COZINHA.nome, PERFIL_COZINHA.permissoes, PERFIL_COZINHA.teto]);
    const resumo = { criado: r.rowCount > 0, comValores: comValores.map((x) => x.nome).sort() };
    await t.query('INSERT INTO caixa_marcos (nome, dados) VALUES ($1, $2)', [MARCO_COZINHA, resumo]);
    return resumo;
  });
  return { migrou, prontos, ligados, cozinha };
}

/* ---------- Sem "Ver valores dos pedidos" (pedidos.valores) ----------
   Decisão do dono (07/12, PLANO seção 26, perfil Cozinha): quem não tem vê só os itens, as observações e o tempo, sem
   preço, total, forma de pagamento, troco nem desconto. A Frente de caixa recebe (precisa dos valores): quem tem a tela
   Frente de caixa vê os valores mesmo sem a chave. Administrador, garçom e motoboy ficam fora dos perfis: veem como sempre.
   As telas usam a mesma regra (Fomito.veValores, em public/compartilhado/js/permissoes.js). */
function veValores(usuario) {
  if (!usuario || usuario.perfil !== 'atendente') return true;
  return podeAlguma(usuario, CHAVE_VALORES, 'tela.frente');
}

/* O que vai para quem não vê valores. Lista do que PODE ir (o que não está aqui não vai): um campo novo com valor no
   pedido ou na comanda não vaza por esquecimento. */
const CAMPOS_PEDIDO_SEM_VALORES = ['num', 'status', 'modo', 'origem', 'retirada', 'criadoEm', 'aceitoEm', 'prontoEm', 'saiuEm', 'entregueEm',
  'semCozinha', 'cliente', 'motoboy', 'retiradoPor', 'vendidoPor', 'editadoEm', 'editadoPor', 'canceladoEm', 'canceladoPor', 'motivoCancelamento'];
const CAMPOS_ITEM_SEM_VALORES = ['id', 'qtd', 'extras', 'obs', 'nome', 'sem', 'escolha', 'tam'];
const CAMPOS_RODADA_SEM_VALORES = ['hora', 'status', 'por', 'nome', 'quem', 'preparoEm', 'prontoEm', 'servidoEm', 'semCozinha'];
const CAMPOS_COMANDA_SEM_VALORES = ['mesa', 'numero', 'nome', 'abertaEm', 'fechadaEm', 'pediuConta', 'contaPedidaEm', 'contaPedidaPor'];
const escolher = (obj, campos) => Object.fromEntries(campos.filter((k) => obj?.[k] !== undefined).map((k) => [k, obj[k]]));
/** Item da comanda ({ id, qtd, ... }) sem o preço */
const itemSemValores = (it) => escolher(it, CAMPOS_ITEM_SEM_VALORES);

/** Pedido (entrega, retirada, Frente de caixa) para quem não vê valores: os itens vão sem o preço (5ª posição vazia) */
function pedidoSemValores(p) {
  if (!p || typeof p !== 'object') return p;
  const r = escolher(p, CAMPOS_PEDIDO_SEM_VALORES);
  /* Item do pedido: [id, qtd, extras, obs, preço, nome, sem] */
  r.itens = (Array.isArray(p.itens) ? p.itens : []).map((i) => (Array.isArray(i) ? [i[0], i[1], i[2], i[3], null, i[5], ...(i.length > 6 ? [i[6]] : [])] : i));
  r.semValores = true;
  return r;
}

/** Comanda da mesa (aberta, fechada ou cancelada) para quem não vê valores: as rodadas com os itens, sem preço, total,
    serviço, pagamentos, desconto, palavra-chave nem o celular */
function comandaSemValores(c) {
  if (!c || typeof c !== 'object') return c;
  const r = escolher(c, CAMPOS_COMANDA_SEM_VALORES);
  /* A rodada e os itens também levam a marca: as contas das telas (comandas.js) dão 0 em vez de somar pelo cardápio de agora */
  r.rodadas = (Array.isArray(c.rodadas) ? c.rodadas : []).map((rd) => ({ ...escolher(rd, CAMPOS_RODADA_SEM_VALORES), itens: (rd.itens || []).map((it) => ({ ...itemSemValores(it), semValores: true })), semValores: true }));
  /* Mesa liberada sem conta e itens tirados: o que saiu, quem e por quê (sem o valor) */
  if (c.cancelada) r.cancelada = escolher(c.cancelada, ['em', 'por', 'motivo']);
  if (Array.isArray(c.cancelamentos)) {
    r.cancelamentos = c.cancelamentos.map((x) => ({ ...escolher(x, ['em', 'por', 'motivo']), ...(x.item ? { item: itemSemValores(x.item) } : {}), ...(Array.isArray(x.itens) ? { itens: x.itens.map(itemSemValores) } : {}) }));
  }
  r.semValores = true;
  return r;
}
/** As comandas do /estado ({ abertas, fechadas, canceladas }) sem valores */
const comandasSemValores = (lista) => Object.fromEntries(Object.entries(lista || {}).map(([k, v]) => [k, Array.isArray(v) ? v.map(comandaSemValores) : v]));

/* Filtro de cada rota para quem não vê valores (passo da rota depois da guarda, como tirarSaldos) */
const FILTROS_DE_VALORES = {
  pedido: (r) => (r && Array.isArray(r.itens) ? pedidoSemValores(r) : r),
  comanda: (r) => (r && Array.isArray(r.rodadas) ? comandaSemValores(r) : r), // mesa liberada ({ liberada: true }) passa como está
};
/** Passo da rota (depois da guarda): para quem não vê valores, a resposta JSON passa pelo filtro desta rota */
const tirarValores = (tipo) => {
  const filtro = FILTROS_DE_VALORES[tipo];
  if (!filtro) throw new Error(`Filtro de valores desconhecido: ${tipo}`);
  return (req, res, next) => {
    if (!veValores(req.usuario)) {
      const json = res.json.bind(res);
      res.json = (corpo) => json(res.statusCode >= 400 ? corpo : filtro(corpo));
    }
    next();
  };
};

/* ---------- Sem "Ver saldos dos caixas" (caixa.saldos) ----------
   Decisões do dono: quem não tem abre e fecha às cegas (05/12) e, em Movimentações, vê só os lançamentos do dia, sem
   totais nem o resumo em R$ do turno (07/12, PLANO seção 23). A contagem e a diferença depois de confirmar continuam.
   Revisão de segurança do lote 2: o filtro NÃO é mais aplicado a todas as respostas (apagava o "saldo" do estoque e o
   saldo inicial do cadastro). Cada rota do caixa escolhe o seu filtro (FILTROS_DE_SALDO), e o estado tira à parte. */
const CHAVES_DE_SALDO = new Set(['saldo', 'saldos', 'saldoInicial', 'saldoFinal', 'saldoDepois', 'esperado', 'esperadoAbertura', 'esperadoCartao']);
/* Numa sessão (aberta ou fechada) também saem os valores que, somados, dão o esperado (abriu com + entrou − saiu,
   o contado e o que ficou, que é o esperado da próxima abertura). Fica a diferença, os motivos e as quantidades. */
const CHAVES_DA_SESSAO = new Set([...CHAVES_DE_SALDO, 'abriuCom', 'entrou', 'saiu', 'ficou', 'contado', 'contadoOriginal', 'vendido',
  'credito', 'debito', 'pix', 'devolucoes', 'levouCofre', 'passouGaveta', 'levou', 'outros', 'cartao', 'troco', 'cedulas', 'ficouNaGaveta',
  'taxas']); // Etapa 5 · lote 3c: as taxas descontadas no caixa (somadas ao entrou/saiu, revelam o esperado)

/** Tira, em qualquer nível, as chaves do conjunto (só para respostas do caixa: no estoque, "saldo" é a quantidade) */
function semChaves(valor, chaves) {
  if (Array.isArray(valor)) return valor.map((x) => semChaves(x, chaves));
  if (!valor || typeof valor !== 'object' || valor instanceof Date || Buffer.isBuffer(valor)) return valor;
  const r = {};
  for (const [k, v] of Object.entries(valor)) if (!chaves.has(k)) r[k] = semChaves(v, chaves);
  return r;
}
const esconderSaldos = (valor) => semChaves(valor, CHAVES_DE_SALDO);
/** Uma sessão (Histórico de fechamentos, Caixas) sem os valores que dão o esperado */
const semSaldosNaSessao = (sessao) => semChaves(sessao, CHAVES_DA_SESSAO);

/** O resumo do caixa do dia (ponte.resumoDoDia) sem os números que revelam quanto cada caixa tem ou deveria ter */
function semSaldosNoResumo(novo) {
  if (!novo) return novo;
  const sessao = (x) => x && { id: x.id, abertaEm: x.abertaEm, abertaPor: x.abertaPor, dia: x.dia, qtd: x.qtd, vendas: x.vendas,
    diferencaAbertura: x.diferencaAbertura, motivoAbertura: x.motivoAbertura };
  const ultima = (x) => x && { id: x.id, em: x.em, por: x.por, motivo: x.motivo, sozinha: x.sozinha, diferenca: x.diferenca };
  const { hoje: _hoje, ...resto } = novo;
  /* Etapa 5 · lote 4: o "A receber" de cada caixa também sai (é o que o caixa ainda vai receber: valor do caixa) */
  return { ...resto, caixas: (novo.caixas || []).map(({ hoje: _h, saldo: _s, saldos: _ss, aReceber: _ar, ...k }) => ({ ...k, sessao: sessao(k.sessao), ultima: ultima(k.ultima) })) };
}

/** O resumo do turno (pagamentos.resumoDoTurno) só com as quantidades, sem valores em R$ (PLANO seção 23) */
function resumoSemValores(r) {
  if (!r) return r;
  return {
    qtdVendas: r.qtdVendas, qtdPagamentos: r.qtdPagamentos, versao: r.versao,
    rapidas: r.rapidas ? { qtd: r.rapidas.qtd, desfeitas: r.rapidas.desfeitas } : undefined,
    ajustes: r.ajustes ? { qtdDescontos: r.ajustes.qtdDescontos, qtdAcrescimos: r.ajustes.qtdAcrescimos } : undefined,
  };
}

/* Filtro de cada rota do caixa para quem não vê saldos (rotas.js e caixa/rotas.js: tirarSaldos('nome')) */
const FILTROS_DE_SALDO = {
  /* Lista de caixas: sem o saldo atual nem o total; o saldo inicial do cadastro fica (é configuração, não saldo de agora) */
  contas: (r) => {
    if (!r || typeof r !== 'object') return r;
    const semSaldo = ({ saldo: _s, saldos: _ss, ...k }) => k;
    if (Array.isArray(r.contas)) { const { total: _t, ...resto } = r; return { ...resto, contas: r.contas.map(semSaldo) }; }
    return semSaldo(r);
  },
  /* Extrato: o serviço já limita ao dia e tira os totais; aqui sai o que ainda for saldo */
  extrato: esconderSaldos,
  sessoes: (r) => (r && Array.isArray(r.fechamentos) ? { ...r, fechamentos: r.fechamentos.map(semSaldosNaSessao) } : semSaldosNaSessao(r)),
  sessao: semSaldosNaSessao,
  /* Abrir e fechar, "Devolver de", fechamentos antigos: respostas do caixa (o saldo de cada caixa e o esperado) */
  caixa: esconderSaldos,
  /* Etapa 5 · lote 4: "A receber" (GET /financeiro/receber). Sem "Ver saldos", nenhum valor: só quantos lançamentos e o próximo dia */
  receber: (r) => (r && typeof r === 'object' ? { semValores: true, qtd: (r.itens || []).reduce((s, x) => s + (Number(x.qtd) || 0), 0), proximo: r.proximo?.data ?? null } : r),
};

/** Passo da rota (depois da guarda): para quem não vê saldos, a resposta JSON passa pelo filtro desta rota */
const tirarSaldos = (tipo) => {
  const filtro = FILTROS_DE_SALDO[tipo];
  if (!filtro) throw new Error(`Filtro de saldo desconhecido: ${tipo}`);
  return (req, res, next) => {
    if (req.semSaldos) {
      const json = res.json.bind(res);
      res.json = (corpo) => json(res.statusCode >= 400 ? corpo : filtro(corpo));
    }
    next();
  };
};

/** Mensagem de erro sem o valor do caixa. Só nas mensagens de saldo: "deveria ter R$ 50,00",
    "Não há … suficiente em X: tem R$ 12,00 (em dinheiro)." e "com saldo negativo (R$ -5,00)". As outras ficam como estão. */
function mensagemSemSaldo(msg) {
  return String(msg)
    .replace(/ deveria ter R\$\s?-?[\d.,]+/g, ' não bate com a contagem')
    .replace(/(suficiente em [^:]+): tem R\$\s?-?[\d.,]+( em dinheiro)?\./g, '$1.')
    .replace(/(com saldo negativo) \(R\$\s?-?[\d.,]+\)/g, '$1');
}

module.exports = {
  MARCO, MARCO_PRONTOS, MARCO_COZINHA, CHAVE_VALORES, SISTEMA_ATENDENTE, PERFIS_PRONTOS, PERFIL_COZINHA, ROTA_CHAVE,
  veValores, pedidoSemValores, comandaSemValores, comandasSemValores, tirarValores, FILTROS_DE_VALORES, CAMPOS_PESSOA, JUNTAR_PERFIL, CHAVES_DE_SALDO, CHAVES_DA_SESSAO,
  preparar, pode, podeAlguma, efetivas, tetoDe, daLinha, daPessoa, padraoDaLoja, acertarTipo, acertarAjusteDoAtendente,
  esconderSaldos, semSaldosNaSessao, semSaldosNoResumo, resumoSemValores, FILTROS_DE_SALDO, tirarSaldos, mensagemSemSaldo,
  lerTeto, lerChaves, lerAcesso, listarPerfis, salvarPerfil, excluirPerfil, listarEquipe,
};
