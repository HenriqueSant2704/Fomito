// Login da equipe (administrador, garçom e motoboy) com sessão num cookie protegido.
const jwt = require('jsonwebtoken');
const { erro } = require('./util');

const SECRET = process.env.JWT_SECRET;
if (!SECRET || SECRET.length < 16) {
  console.error('\n  Defina JWT_SECRET no .env com pelo menos 16 caracteres (veja o README).\n');
  process.exit(1);
}
const COOKIE = 'fomito_sessao';

function abrirSessao(res, usuario) {
  const token = jwt.sign({ id: usuario.id }, SECRET, { expiresIn: '30d' });
  res.cookie(COOKIE, token, {
    httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production',
    maxAge: 30 * 24 * 3600 * 1000, path: '/',
  });
}
function fecharSessao(res) { res.clearCookie(COOKIE, { path: '/' }); }

/**
 * Lê o cookie e coloca em req.usuario { id, nome, usuario, perfil } (ou null).
 * Confere no banco a cada vez: se o administrador removeu a pessoa, ela sai na hora.
 */
function lerSessao(db) {
  return async (req, res, next) => {
    req.usuario = null;
    const token = req.cookies && req.cookies[COOKIE];
    if (!token) return next();
    try {
      const { id } = jwt.verify(token, SECRET);
      const { rows } = await db.query('SELECT id, nome, usuario, perfil FROM usuarios WHERE id = $1', [id]);
      req.usuario = rows[0] || null;
      if (!req.usuario) fecharSessao(res);
    } catch {
      fecharSessao(res);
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
    try {
      const { tel, tipo, exp } = jwt.verify(token, SECRET);
      if (tipo !== 'cliente') throw new Error('sessão inválida');
      const { rows } = await db.query('SELECT * FROM clientes WHERE telefone = $1', [tel]);
      if (rows[0]) req.cliente = { ...rows[0], expiraEm: exp * 1000 };
      else fecharSessaoCliente(res); // o cadastro foi apagado
    } catch {
      fecharSessaoCliente(res); // passou dos 30 minutos
    }
    next();
  };
}

module.exports = { abrirSessao, fecharSessao, lerSessao, exigir, abrirSessaoCliente, fecharSessaoCliente, lerSessaoCliente };
