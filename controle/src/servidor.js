/* neorq Controle (Miguel e Lucas): clientes, cobrança, ganhos, gastos e investimentos de todos os sistemas da empresa.
   Um sistema só, com banco próprio, separado dos clientes. O sistema de cada cliente conversa com ele pela chave dele. */
require('dotenv').config();
process.env.TZ ||= 'America/Sao_Paulo';

const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const bcrypt = require('bcryptjs');
const db = require('./banco');

if (!process.env.JWT_SECRET) { console.error('\n  Falta a variável JWT_SECRET. Veja o .env.example.\n'); process.exit(1); }

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN' });
  next();
});
app.use(cookieParser());

app.get('/saude', (req, res) => res.json({ ok: true }));
/* Sistemas dos clientes (com a chave deles). /api/restaurante é o endereço que o Fomito já usa: não mudar */
app.use(['/api/restaurante', '/api/cliente'], (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, require('./restaurante-api').router);
/* Sistema que atende vários clientes (SocietyClub): chave do sistema e o número do cliente no caminho */
app.use('/api/sistema', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, require('./restaurante-api').sistema);
/* Tela do controle (com login) */
app.use('/api', (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, require('./equipe-api').router);
app.use(express.static(path.join(__dirname, '..', 'public'), { index: 'index.html' }));

app.use((err, req, res, next) => {
  console.error(err);
  if (err.type === 'entity.too.large') return res.status(413).json({ erro: 'O arquivo passa do limite.' });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ erro: 'Dados inválidos.' });
  res.status(500).json({ erro: 'Algo deu errado. Tente de novo.' });
});

/** Cria quem está em ACESSOS ("Miguel:senha;Lucas:senha") e ainda não existe */
async function criarAcessos() {
  for (const par of String(process.env.ACESSOS || '').split(';')) {
    const i = par.indexOf(':');
    if (i < 1) continue;
    const nome = par.slice(0, i).trim(), senha = par.slice(i + 1);
    if (!nome || senha.length < 6) { console.warn(`Acesso "${nome}" ignorado: senha com menos de 6 caracteres.`); continue; }
    const { rowCount } = await db.query(
      'INSERT INTO usuarios (nome, senha_hash) VALUES ($1, $2) ON CONFLICT (nome) DO NOTHING', [nome, await bcrypt.hash(senha, 10)]);
    if (rowCount) console.log(`Acesso criado: ${nome}`);
  }
}

async function ligar(porta = process.env.PORT || 3100) {
  await db.prepararBanco();
  await criarAcessos();
  return new Promise((ok) => { const s = app.listen(porta, () => { console.log(`neorq Controle rodando na porta ${s.address().port}`); ok(s); }); });
}

if (require.main === module) ligar().catch((e) => { console.error('\n  Não foi possível ligar o controle:', e.message, '\n'); process.exit(1); });
module.exports = { app, ligar };
