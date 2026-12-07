// Login da equipe (administrador, garçom e motoboy) com sessão num cookie protegido.
const jwt = require('jsonwebtoken');
const { erro } = require('./util');
const permissoes = require('./permissoes');

const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 16) {
  console.error('\n  Defina JWT_SECRET no .env com pelo menos 16 caracteres (veja o README).\n');
  process.exit(1);
}
const COOKIE = 'fomito_sessao';

/* Marca da senha atual dentro da sessão: trocou a senha, a marca muda e todo aparelho já logado sai */
const crypto = require('crypto');
const marcaDaSenha = (hash) => crypto.createHash('sha256').update(String(hash || '')).digest('base64url').slice(0, 12);
/* Marca da sessão: muda quando a senha muda e quando a pessoa usa "Sair de todos os aparelhos"
   (a coluna sessao_versao sobe). Com sessao_versao = 0, a marca é exatamente a de antes desta coluna:
   quem já estava logado continua logado depois da publicação. */
const marcaDaSessao = (u) => {
  const versao = Number(u.sessao_versao) || 0;
  return marcaDaSenha(versao ? `${u.senha_hash}|${versao}` : u.senha_hash);
};

function abrirSessao(res, usuario) {
  const token = jwt.sign({ id: usuario.id, v: marcaDaSessao(usuario) }, SECRET, { expiresIn: '30d' });
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production',
    maxAge: 30 * 24 * 3600 * 1000, path: '/',
  });
}
function fecharSessao(res) { res.clearCookie(COOKIE, { path: '/' }); }

/* Segurança antes da publicação (M2, correções da revisão): APARELHO CONHECIDO. Quem entra com sucesso ganha um cookie
   assinado com o JWT_SECRET (fomito_aparelho, 180 dias, só enviado ao /api/login) com a marca do usuário: um HMAC do
   login, sem nome nem dado pessoal. Esse aparelho ignora a trava por usuário (src/seguranca.js): o administrador entra
   do computador de sempre mesmo com alguém errando a senha dele de propósito. Guarda até 10 usuários (computador do
   balcão usado por várias pessoas). Sair não apaga: o aparelho continua conhecido. */
const COOKIE_APARELHO = 'fomito_aparelho';
const DURACAO_APARELHO = 180 * 24 * 3600 * 1000;
const marcaDoUsuario = (usuario) => crypto.createHmac('sha256', SECRET).update(`aparelho|${String(usuario || '').toLowerCase()}`).digest('base64url').slice(0, 16);
function marcasDoAparelho(req) {
  const token = req.cookies && req.cookies[COOKIE_APARELHO];
  if (!token) return [];
  try { const t = jwt.verify(token, SECRET); return Array.isArray(t.a) ? t.a.filter((x) => typeof x === 'string') : []; } catch { return []; }
}
const aparelhoConhecido = (req, usuario) => marcasDoAparelho(req).includes(marcaDoUsuario(usuario));
function lembrarAparelho(req, res, usuario) {
  const m = marcaDoUsuario(usuario);
  const lista = [m, ...marcasDoAparelho(req).filter((x) => x !== m)].slice(0, 10);
  res.cookie(COOKIE_APARELHO, jwt.sign({ a: lista }, SECRET, { expiresIn: Math.round(DURACAO_APARELHO / 1000) }), {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: DURACAO_APARELHO, path: '/api/login',
  });
}

/* Segurança antes da publicação (A2): o aviso em tempo real separa as conexões da equipe das demais, sem ir ao banco.
   Basta a assinatura do cookie valer (ninguém fabrica um cookie assinado sem o JWT_SECRET). */
function temSessaoDaEquipe(req) {
  const token = req.cookies && req.cookies[COOKIE];
  if (!token) return false;
  try { return !!jwt.verify(token, SECRET).id; } catch { return false; }
}

/* Falha do banco ao conferir a sessão: não é motivo para deslogar ninguém (antes o cookie era apagado) */
function bancoFora(err) {
  console.error('Banco indisponível ao conferir a sessão:', require('./util').mascararCelulares(err.message));
  return erro(503, 'O sistema perdeu a conexão por um instante. Tente novamente.');
}

/**
 * Lê o cookie e coloca em req.usuario { id, nome, usuario, perfil, perfilId, perfilNome, permissoes, teto } (ou null).
 * Confere no banco a cada vez: se o administrador removeu a pessoa ou trocou a senha dela,
 * ela sai na hora em todos os aparelhos.
 * Etapa 4: junta o perfil (perfis) na mesma consulta, sem cache. Mudou a permissão da pessoa ou do perfil dela:
 * vale na próxima requisição, sem novo login. permissoes vem sempre (permissoes.daLinha).
 */
function lerSessao(db) {
  return async (req, res, next) => {
    req.usuario = null;
    const token = req.cookies && req.cookies[COOKIE];
    if (!token) return next();
    let sessao;
    try {
      sessao = jwt.verify(token, SECRET);
    } catch {
      fecharSessao(res); // sessão vencida ou adulterada
      return next();
    }
    try {
      const { id, v } = sessao;
      const { rows } = await db.query(
        `SELECT u.id, u.nome, u.usuario, u.senha_hash, u.sessao_versao, ${permissoes.CAMPOS_PESSOA}
           FROM usuarios u ${permissoes.JUNTAR_PERFIL} WHERE u.id = $1`, [id]);
      const u = rows[0];
      if (!u) {
        fecharSessao(res); // a pessoa foi removida da equipe
      } else if (v ? v !== marcaDaSessao(u) : Number(u.sessao_versao) > 0) {
        /* Marca velha (senha trocada ou "Sair de todos os aparelhos"): esta chamada vale como sem login,
           mas o cookie NÃO é apagado. Uma resposta atrasada, de um pedido feito com o cookie velho, chegaria
           depois da resposta da troca de senha e apagaria o cookie novo deste aparelho.
           Cookie sem marca (de antes da marca da senha) só vale enquanto a versão é 0: qualquer troca de senha
           ou "Sair de todos" sobe a versão e ele deixa de valer. */
      } else {
        /* Sessão antiga (de antes desta marca, versão 0): ganha a marca da senha atual, sem pedir login de novo */
        if (!v) abrirSessao(res, u);
        req.usuario = { id: u.id, nome: u.nome, usuario: u.usuario, perfil: u.perfil, ...permissoes.daLinha(u) };
      }
    } catch (err) {
      return next(bancoFora(err)); // o banco falhou: a pessoa continua logada, só esta chamada falha
    }
    next();
  };
}

/* ---------- Guardas das rotas (Etapa 4) ----------
   Toda rota declara a sua guarda como primeiro passo, e a guarda leva a marca .guarda ({ tipo, ... }).
   O teste do mapa de rotas (test/permissoes-lote2.test.js) lê essas marcas e confere com a tabela fixa.
     publica          → sem login (a rota decide por dentro: cardápio, cliente, login)
     exigir(...tipos) → só estes tipos de acesso (ex.: exigir('admin') para a Equipe)
     exigirPode(...)  → administrador, ou atendente com PELO MENOS UMA destas permissões
     exigirTodas(...) → administrador, ou atendente com TODAS estas permissões
     exigirSalao(...) → garçom (o app dele, com a regra fixa), administrador, ou atendente com uma destas */
const marcar = (fn, guarda) => Object.assign(fn, { guarda });
const SEM_ACESSO = 'Seu acesso não permite fazer isso.';
const semLogin = (req, next) => (req.usuario ? false : (next(erro(401, 'Faça login para continuar.')), true));

/** Só deixa passar quem tem um destes tipos de acesso. */
const exigir = (...perfis) => marcar((req, res, next) => {
  if (semLogin(req, next)) return;
  if (!perfis.includes(req.usuario.perfil)) return next(erro(403, SEM_ACESSO));
  next();
}, { tipo: 'perfis', perfis });

const conferirChaves = (chaves) => { if (!chaves.length) throw new Error('Guarda sem permissão'); permissoes.podeAlguma(null, chaves); };

const exigirPode = (...chaves) => {
  conferirChaves(chaves); // chave errada derruba na subida, não vira buraco
  return marcar((req, res, next) => {
    if (semLogin(req, next)) return;
    if (!permissoes.podeAlguma(req.usuario, chaves)) return next(erro(403, SEM_ACESSO));
    next();
  }, { tipo: 'pode', chaves });
};

const exigirTodas = (...chaves) => {
  conferirChaves(chaves);
  return marcar((req, res, next) => {
    if (semLogin(req, next)) return;
    if (!chaves.every((k) => permissoes.pode(req.usuario, k))) return next(erro(403, SEM_ACESSO));
    next();
  }, { tipo: 'todas', chaves });
};

const exigirSalao = (...chaves) => {
  conferirChaves(chaves);
  return marcar((req, res, next) => {
    if (semLogin(req, next)) return;
    if (req.usuario.perfil !== 'garcom' && !permissoes.podeAlguma(req.usuario, chaves)) return next(erro(403, SEM_ACESSO));
    next();
  }, { tipo: 'salao', chaves });
};

const publica = marcar((req, res, next) => next(), { tipo: 'publica' });

/* Rota pública (cardápio, cliente) que também atende a equipe (revisão de segurança do lote 2): quando o pedido vem da
   equipe, pede a permissão. O cliente segue sem login, e o garçom pela regra fixa dele.
     'loja'   → administrador e atendente, fora do cardápio (cabeçalho X-Tela: cliente é sempre o cliente)
     'painel' → como 'loja', e só quando a tela do painel manda corpo.painel = true (Lançar pedido)
     'salao'  → garçom, atendente e administrador, fora do cardápio */
const doCardapio = (req) => (typeof req.get === 'function' ? req.get('X-Tela') : req.headers?.['x-tela']) === 'cliente';
const DA_EQUIPE = {
  loja: (req) => !doCardapio(req) && ['admin', 'atendente'].includes(req.usuario?.perfil),
  painel: (req) => DA_EQUIPE.loja(req) && req.body?.painel === true,
  salao: (req) => !doCardapio(req) && ['garcom', 'atendente', 'admin'].includes(req.usuario?.perfil),
};
const exigirSeEquipe = (quem, ...chaves) => {
  if (!DA_EQUIPE[quem]) throw new Error(`Guarda de equipe desconhecida: ${quem}`);
  conferirChaves(chaves);
  return marcar((req, res, next) => {
    if (!DA_EQUIPE[quem](req) || req.usuario.perfil === 'garcom') return next();
    if (!permissoes.podeAlguma(req.usuario, chaves)) return next(erro(403, SEM_ACESSO));
    next();
  }, { tipo: 'equipe', quem, chaves });
};

/* ---------- Sessão do CLIENTE do cardápio (ajuste 66) ----------
   O cliente se identifica pelo celular (janelinha "Quem é você?") e fica "logado" por 30 minutos.
   Pedidos, endereços e "Meus pedidos" ficam na conta dele (no banco), não no navegador:
   limpou o navegador ou trocou de celular, é só entrar de novo que volta tudo. */
const COOKIE_CLIENTE = 'fomito_cliente';
const DURACAO_CLIENTE = 30 * 60 * 1000;

/* Segurança final (07/12): a sessão do cliente leva a marca da senha, como a da equipe. Trocou a senha ("Esqueci a senha"
   ou o perfil), a marca muda e as sessões antigas dele deixam de valer na hora; este aparelho recebe a sessão nova.
   cliente: a linha do cadastro (telefone e senha_hash) */
const marcaDoCliente = (cliente) => marcaDaSenha(`cliente|${cliente?.senha_hash || ''}`);
function abrirSessaoCliente(res, cliente) {
  const expiraEm = Date.now() + DURACAO_CLIENTE;
  const token = jwt.sign({ tel: cliente.telefone, tipo: 'cliente', v: marcaDoCliente(cliente) }, SECRET, { expiresIn: Math.round(DURACAO_CLIENTE / 1000) });
  res.cookie(COOKIE_CLIENTE, token, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: DURACAO_CLIENTE, path: '/',
  });
  return expiraEm;
}
function fecharSessaoCliente(res) { res.clearCookie(COOKIE_CLIENTE, { path: '/' }); }

/** Lê o cookie do cliente e coloca em req.cliente { telefone, nome, enderecos, convenio, expiraEm } (ou null). */
function lerSessaoCliente(db) {
  return async (req, res, next) => {
    req.cliente = null;
    const token = req.cookies && req.cookies[COOKIE_CLIENTE];
    if (!token) return next();
    let sessao;
    try {
      sessao = jwt.verify(token, SECRET);
      if (sessao.tipo !== 'cliente') throw new Error('sessão inválida');
    } catch {
      fecharSessaoCliente(res); // passou dos 30 minutos
      return next();
    }
    try {
      const { rows } = await db.query('SELECT * FROM clientes WHERE telefone = $1', [sessao.tel]);
      if (!rows[0]) fecharSessaoCliente(res); // o cadastro foi apagado
      /* Marca velha (a senha mudou) ou sessão sem marca (de antes desta trava; duram no máximo 30 minutos): vale como sem
         identificação, mas o cookie NÃO é apagado. Uma resposta atrasada, de um pedido feito com o cookie velho, chegaria
         depois da resposta da troca de senha e apagaria o cookie novo deste aparelho (o mesmo cuidado da equipe). */
      else if (sessao.v === marcaDoCliente(rows[0])) req.cliente = { ...rows[0], expiraEm: sessao.exp * 1000 };
    } catch (err) {
      return next(bancoFora(err));
    }
    next();
  };
}

module.exports = {
  marcaDaSessao, abrirSessao, fecharSessao, temSessaoDaEquipe, aparelhoConhecido, lembrarAparelho, lerSessao, exigir, exigirPode, exigirTodas, exigirSalao, exigirSeEquipe, publica,
  abrirSessaoCliente, fecharSessaoCliente, lerSessaoCliente,
};
