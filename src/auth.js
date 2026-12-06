// Login da equipe (administrador, garçom e motoboy) com sessão num cookie protegido.
const jwt = require('jsonwebtoken');
const { erro } = require('./util');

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

/* Falha do banco ao conferir a sessão: não é motivo para deslogar ninguém (antes o cookie era apagado) */
function bancoFora(err) {
  console.error('Banco indisponível ao conferir a sessão:', err.message);
  return erro(503, 'O sistema perdeu a conexão por um instante. Tente novamente.');
}

/**
 * Lê o cookie e coloca em req.usuario { id, nome, usuario, perfil } (ou null).
 * Confere no banco a cada vez: se o administrador removeu a pessoa ou trocou a senha dela,
 * ela sai na hora em todos os aparelhos.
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
      const { rows } = await db.query('SELECT id, nome, usuario, perfil, senha_hash, sessao_versao FROM usuarios WHERE id = $1', [id]);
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
        const { senha_hash: _, sessao_versao: _v, ...semSenha } = u;
        req.usuario = semSenha;
      }
    } catch (err) {
      return next(bancoFora(err)); // o banco falhou: a pessoa continua logada, só esta chamada falha
    }
    next();
  };
}

/** Só deixa passar quem tem um destes perfis. */
const exigir = (...perfis) => (req, res, next) => {
  if (!req.usuario) return next(erro(401, 'Faça login para continuar.'));
  if (!perfis.includes(req.usuario.perfil)) return next(erro(403, 'Seu acesso não permite fazer isso.'));
  next();
};

/* ---------- Sessão do CLIENTE do cardápio (ajuste 66) ----------
   O cliente se identifica pelo celular (janelinha "Quem é você?") e fica "logado" por 30 minutos.
   Pedidos, endereços e "Meus pedidos" ficam na conta dele (no banco), não no navegador:
   limpou o navegador ou trocou de celular, é só entrar de novo que volta tudo. */
const COOKIE_CLIENTE = 'fomito_cliente';
const DURACAO_CLIENTE = 30 * 60 * 1000;

function abrirSessaoCliente(res, telefone) {
  const expiraEm = Date.now() + DURACAO_CLIENTE;
  const token = jwt.sign({ tel: telefone, tipo: 'cliente' }, SECRET, { expiresIn: Math.round(DURACAO_CLIENTE / 1000) });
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
      if (rows[0]) req.cliente = { ...rows[0], expiraEm: sessao.exp * 1000 };
      else fecharSessaoCliente(res); // o cadastro foi apagado
    } catch (err) {
      return next(bancoFora(err));
    }
    next();
  };
}

module.exports = { marcaDaSessao, abrirSessao, fecharSessao, lerSessao, exigir, abrirSessaoCliente, fecharSessaoCliente, lerSessaoCliente };
