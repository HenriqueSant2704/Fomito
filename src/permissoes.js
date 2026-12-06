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
const catalogo = require('../public/compartilhado/js/permissoes.js');

const MARCO = 'permissoes_v1';
const MARCO_PRONTOS = 'permissoes_v2_perfis_prontos';
const SISTEMA_ATENDENTE = 'atendente';

/* Perfis prontos (decisão do dono, 06/12, PLANO seção 22), criados uma vez, sem ninguém ligado. O dono ajusta ou apaga.
   Não são "do sistema" (sistema vazio): apagar ou renomear não faz voltar. Já existe um perfil com o mesmo nome: fica o dele.
     Gerente: quase tudo, menos Equipe e Configurações, com desconto até 10%.
     Caixa:   Frente de caixa, Pedidos, Comandas e Caixas, sem ver saldos (abre e fecha às cegas: por isso leva
              "Abrir e fechar caixa"), sem desconto. */
const PERFIS_PRONTOS = [
  { nome: 'Gerente', permissoes: catalogo.CHAVES.filter((k) => !['tela.equipe', 'tela.configuracoes'].includes(k)), teto: 10 },
  { nome: 'Caixa', permissoes: catalogo.limpar(['tela.frente', 'tela.pedidos', 'tela.comandas', 'tela.caixas', 'caixa.abrir_fechar']), teto: null },
];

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

/** Teto do desconto em %: o da pessoa; se ela não tiver, o do perfil; nenhum dos dois = null */
function tetoDe(tetoPessoa, tetoPerfil) {
  return numeroOuNada(tetoPessoa) ?? numeroOuNada(tetoPerfil);
}

/* Colunas e junção que o lerSessao do lote 2 precisa (u = usuarios, p = perfis); daLinha() monta o resultado */
const CAMPOS_PESSOA = `u.perfil, u.perfil_id, u.permissoes_mais, u.permissoes_menos, u.teto_ajuste,
  p.nome AS perfil_nome, p.permissoes AS perfil_permissoes, p.teto_ajuste AS perfil_teto`;
const JUNTAR_PERFIL = 'LEFT JOIN perfis p ON p.id = u.perfil_id';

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
  const doPerfil = base.perfilId === null ? padraoDaLoja() : u.perfil_permissoes;
  return { ...base, permissoes: efetivas(doPerfil, u.permissoes_mais, u.permissoes_menos), teto: tetoDe(u.teto_ajuste, u.perfil_teto) };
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
async function acertarTipo(c, id, perfil) {
  if (perfil === 'atendente') {
    await c.query('UPDATE usuarios SET perfil_id = COALESCE(perfil_id, (SELECT id FROM perfis WHERE sistema = $2)) WHERE id = $1',
      [id, SISTEMA_ATENDENTE]);
  } else {
    await c.query("UPDATE usuarios SET perfil_id = NULL, permissoes_mais = '{}', permissoes_menos = '{}', teto_ajuste = NULL WHERE id = $1", [id]);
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

/** Migração (uma vez) e ligação dos atendentes sem perfil (toda vez). Roda logo depois de loja.carregar(), antes de aceitar requisições. */
async function preparar() {
  const db = banco();
  const migrou = await db.tx(async (t) => {
    await t.query('LOCK TABLE caixa_marcos IN EXCLUSIVE MODE');
    const { rows: ja } = await t.query('SELECT 1 FROM caixa_marcos WHERE nome = $1', [MARCO]);
    if (ja.length) return null;
    /* Lê a opção direto do banco (não depende de a loja já estar na memória) */
    const { rows: [l] } = await t.query("SELECT (config->'caixa'->>'atendenteAjusta') = 'true' AS ajusta FROM loja WHERE id = 1");
    const ajusta = l?.ajusta === true;
    const permissoes = catalogo.padraoDoAtendente(ajusta);
    await t.query("INSERT INTO perfis (nome, permissoes, sistema) VALUES ('Atendente', $1, $2) ON CONFLICT DO NOTHING",
      [permissoes, SISTEMA_ATENDENTE]);
    const resumo = { permissoes, atendenteAjusta: ajusta };
    await t.query('INSERT INTO caixa_marcos (nome, dados) VALUES ($1, $2)', [MARCO, resumo]);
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
  const { rowCount: ligados } = await db.query(
    `UPDATE usuarios SET perfil_id = p.id FROM perfis p
      WHERE p.sistema = $1 AND usuarios.perfil = 'atendente' AND usuarios.perfil_id IS NULL`, [SISTEMA_ATENDENTE]);
  return { migrou, prontos, ligados };
}

/* ---------- Sem "Ver saldos dos caixas" (caixa.saldos) ----------
   Decisão do dono (05/12): quem não tem abre e fecha às cegas. Nenhuma resposta leva estas chaves, em qualquer nível
   (rotas.js aplica a todas as respostas JSON). A contagem e a diferença depois de confirmar continuam (decisão 14).
   O estado do painel tira à parte os totais do caixa aberto (semSaldosNoResumo), que somados dariam o esperado. */
const CHAVES_DE_SALDO = new Set(['saldo', 'saldos', 'saldoInicial', 'saldoFinal', 'saldoDepois', 'esperado', 'esperadoAbertura', 'esperadoCartao']);
function esconderSaldos(valor) {
  if (Array.isArray(valor)) return valor.map(esconderSaldos);
  if (!valor || typeof valor !== 'object' || valor instanceof Date || Buffer.isBuffer(valor)) return valor;
  const r = {};
  for (const [k, v] of Object.entries(valor)) if (!CHAVES_DE_SALDO.has(k)) r[k] = esconderSaldos(v);
  return r;
}

/** O resumo do caixa do dia (ponte.resumoDoDia) sem os números que revelam quanto cada caixa tem ou deveria ter */
function semSaldosNoResumo(novo) {
  if (!novo) return novo;
  const sessao = (x) => x && { id: x.id, abertaEm: x.abertaEm, abertaPor: x.abertaPor, dia: x.dia, qtd: x.qtd, vendas: x.vendas,
    diferencaAbertura: x.diferencaAbertura, motivoAbertura: x.motivoAbertura };
  const ultima = (x) => x && { id: x.id, em: x.em, por: x.por, motivo: x.motivo, sozinha: x.sozinha, diferenca: x.diferenca };
  const { hoje: _hoje, ...resto } = novo;
  return { ...resto, caixas: (novo.caixas || []).map(({ hoje: _h, saldo: _s, saldos: _ss, ...k }) => ({ ...k, sessao: sessao(k.sessao), ultima: ultima(k.ultima) })) };
}

/** Mensagem de erro sem o valor do caixa ("deveria ter R$ 50,00", "tem R$ 12,00", "saldo negativo (R$ -5,00)") */
function mensagemSemSaldo(msg) {
  return String(msg)
    .replace(/ deveria ter R\$\s?-?[\d.,]+/g, ' não bate com a contagem')
    .replace(/: tem R\$\s?-?[\d.,]+/g, '')
    .replace(/ \(R\$\s?-?[\d.,]+\)/g, '')
    .replace(/ maior que o saldo de /g, ' maior que o que há em ');
}

module.exports = {
  MARCO, MARCO_PRONTOS, SISTEMA_ATENDENTE, PERFIS_PRONTOS, ROTA_CHAVE, CAMPOS_PESSOA, JUNTAR_PERFIL, CHAVES_DE_SALDO,
  preparar, pode, podeAlguma, efetivas, tetoDe, daLinha, daPessoa, padraoDaLoja, acertarTipo, acertarAjusteDoAtendente,
  esconderSaldos, semSaldosNoResumo, mensagemSemSaldo,
};
