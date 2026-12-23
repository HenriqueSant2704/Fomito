require('dotenv').config();
process.env.TZ ||= 'America/Sao_Paulo'; // "hoje" do caixa e dos relatórios é o dia da loja

/* A loja mudou de endereço: este servidor só leva para o novo (src/mudou.js), sem abrir o banco nem o WhatsApp */
if (process.env.MUDOU_PARA) {
  require('./mudou').iniciar(process.env.MUDOU_PARA, Number(process.env.PORT) || 3000);
  return;
}

const fs = require('fs');
const path = require('path');
const express = require('express');
const cookieParser = require('cookie-parser');
const db = require('./db');
const loja = require('./loja');
const { lerSessao, lerSessaoCliente, temSessaoDaEquipe } = require('./auth');
const { criarAdminInicial } = require('./setup-db');
const seguranca = require('./seguranca');
/* B5: erro no log com o celular só com os 4 últimos números (a pilha e o "detail" do banco vão juntos, como antes) */
const semCelulares = (err) => require('./util').mascararCelulares(require('util').inspect(err));

const app = express();
const PUBLIC = path.join(__dirname, '..', 'public');

app.disable('x-powered-by');
/* M1: quantos proxies na frente (o IP do cliente sai do X-Forwarded-For). Padrão 1, como antes; medir no Render antes de mudar */
app.set('trust proxy', seguranca.lerTrustProxy(process.env.TRUST_PROXY));
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN' });
  next();
});
/* M5: POST, PUT e DELETE na API só com JSON e do próprio site (403 "Requisição recusada."), antes de ler o corpo */
app.use('/api', seguranca.recusarDeFora);
/* M6: corpo de até 100 kb; 12 MB só nas rotas de fotos e comprovantes (lista em src/seguranca.js) */
app.use(seguranca.lerCorpo);
app.use(cookieParser());

app.get('/saude', (req, res) => res.json({ ok: true }));

/* Tempo real: as telas ficam ouvindo /api/eventos e cada ação que muda algo avisa todas na hora */
/* A2: limite de conexões por IP; a equipe (cookie assinado, sem banco) tem vagas próprias */
const avisos = require('./avisos');
app.get('/api/eventos', (req, res) => avisos.assinar(req, res, { equipe: temSessaoDaEquipe(req) }));
/* Endereço público (para o link de avaliação que vai no WhatsApp) */
app.use('/api', (req, res, next) => { require('./avaliacoes').lembrarOrigem(req); next(); });
/* A2: só a rota que grava de fato (marcada em src/rotas.js) avisa as telas; a lista de clientes do painel é refeita
   só quando o cadastro de cliente ou os pedidos mudaram. Antes, qualquer POST com resposta 200 fazia as duas coisas. */
app.use('/api', avisos.aoTerminar(() => require('./estado').limparCacheClientes()));

app.use('/api', lerSessao(db), lerSessaoCliente(db), (req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }, require('./rotas'));

// Fotos enviadas pelo painel (o endereço muda quando a foto muda, então pode guardar em cache)
app.get('/img/:id', async (req, res, next) => {
  try {
    const { rows } = await db.query('SELECT tipo, dados FROM imagens WHERE id = $1', [Number(req.params.id) || 0]);
    if (!rows[0]) return res.sendStatus(404);
    res.set({ 'Cache-Control': 'public, max-age=31536000, immutable', 'Content-Security-Policy': "default-src 'none'" });
    res.type(rows[0].tipo).send(rows[0].dados);
  } catch (err) { next(err); }
});

// O sistema começa pelo cardápio do cliente. O QR Code da mesa chega como /?m=codigo.
app.get(['/', '/index.html'], (req, res) => {
  const q = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  res.redirect(302, `/cliente/${q}`);
});
// /painel → /painel/ (as telas usam caminhos relativos como ../compartilhado/)
app.get(['/portal', '/painel', '/garcom', '/motoboy', '/cliente'], (req, res, next) => {
  if (req.originalUrl.split('?')[0].endsWith('/')) return next();
  const q = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  res.redirect(302, `${req.path}/${q}`);
});

/* Velocidade (07/12): as telas (HTML) saem com a versão publicada em cada .js e .css (ex.: painel.js?v=3f2a…).
   O HTML continua sem guardar (no-cache): depois de uma publicação ele já traz a versão nova, e os arquivos com a versão
   atual ficam guardados no navegador. Antes, cada arquivo era conferido com o servidor a cada abertura (uma ida e volta
   por arquivo, mais de 50 no painel). Regras e correções da revisão (07/12) em src/versao-arquivos.js. */
/* Cardápio na Tela de Início (11/12): o app leva o nome da loja. No iPhone, as notificações do pedido só funcionam assim. */
app.get('/cliente/manifest.webmanifest', (req, res) => {
  let nome = 'Cardápio';
  try { nome = loja.obter()?.config?.marca?.nome || nome; } catch { /* loja ainda carregando */ }
  res.set('Cache-Control', 'no-cache');
  res.type('application/manifest+json').send(JSON.stringify({
    name: nome, short_name: nome, description: `Cardápio e pedidos de ${nome}`,
    id: '/cliente/', start_url: './', scope: './', display: 'standalone', lang: 'pt-BR', background_color: '#FFFFFF', theme_color: '#FFFFFF',
    icons: [
      { src: '../compartilhado/img/icone-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '../compartilhado/img/icone-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '../compartilhado/img/icone-mascaravel-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }));
});

const versaoArquivos = require('./versao-arquivos');
const PRODUCAO = process.env.NODE_ENV === 'production';
const VERSAO_ARQUIVOS = versaoArquivos.versaoDosArquivos();
const comVersao = (html) => versaoArquivos.comVersao(html, VERSAO_ARQUIVOS);
const htmlGuardado = new Map();
app.get(['/cliente/', '/cliente/index.html', '/painel/', '/painel/index.html', '/garcom/', '/garcom/index.html', '/motoboy/', '/motoboy/index.html', '/portal/', '/portal/index.html'], (req, res, next) => {
  const tela = req.path.split('/')[1];
  let html = htmlGuardado.get(tela);
  if (!html) {
    try { html = comVersao(fs.readFileSync(path.join(PUBLIC, tela, 'index.html'), 'utf8')); } catch { return next(); }
    if (PRODUCAO) htmlGuardado.set(tela, html); // local: lê de novo a cada vez (edição na hora)
  }
  res.set('Cache-Control', 'no-cache');
  res.type('html').send(html);
});

app.use(express.static(PUBLIC, {
  extensions: ['html'],
  setHeaders: (res, arquivo) => {
    /* Guarda por 1 ano sem conferir só em produção e só com a versão DESTE servidor na ?v= (revisão 07/12: numa
       publicação, uma instância velha não pode entregar o arquivo antigo com a chave nova). O resto: no-cache. */
    const cache = versaoArquivos.cacheDoArquivo(arquivo, res.req?.query?.v, { versao: VERSAO_ARQUIVOS, producao: PRODUCAO });
    if (cache) res.set('Cache-Control', cache);
  },
}));

// Erros: mensagens claras para quem usa, detalhes técnicos só no terminal
app.use((err, req, res, next) => {
  /* Corpo acima do limite (M6): vem do express.json com status 413, então precisa vir antes do ramo "< 500", que mostrava
     o texto técnico em inglês (correções da revisão) */
  if (err.type === 'entity.too.large') return res.status(413).json({ error: seguranca.GRANDE_DEMAIS });
  if (err.status && err.status < 500) return res.status(err.status).json({ error: err.message, ...(err.codigo ? { codigo: err.codigo } : {}) });
  if (err.status === 502) return res.status(502).json({ error: `WhatsApp: ${err.message}` });
  if (err.status === 503) return res.status(503).json({ error: err.message }); // fora do ar por um instante (banco, WhatsApp): a mensagem já explica
  console.error(semCelulares(err)); // B5: o erro do banco pode trazer o celular (ex.: "Key (telefone)=(...)")
  res.status(500).json({ error: 'Não foi possível concluir a operação. Tente novamente.' });
});

const PORT = Number(process.env.PORT) || 3000;

/* Uma promessa que falhou sem ninguém tratar (ex.: o banco caiu enquanto o WhatsApp salvava a sessão)
   fica registrada no terminal, mas não derruba a loja inteira no meio do serviço */
process.on('unhandledRejection', (err) => console.error('Erro não tratado (o servidor segue no ar):', semCelulares(err)));

/* Etapa 5: formas de pagamento (carga única e espelhos). Depois da loja e dos caixas, porque a carga lê os dois.
   Se falhar, avisa no terminal e o sistema sobe como antes (nada ainda depende do cadastro); tenta de novo no próximo início. */
async function prepararFormas() {
  try {
    const r = await require('./formas').preparar();
    if (r) console.log(`✓ Formas de pagamento cadastradas (${r.formas}); o cardápio e os caixas continuam iguais`);
  } catch (err) {
    console.error('Formas de pagamento: a carga falhou:', err.message);
  }
}

/* Etapa 4: perfis do sistema e prontos (uma vez) e atendentes sem perfil ligados ao "Atendente". O marco, o perfil do
   sistema e a ligação vão numa transação só: não ficam pela metade. Se falhar, avisa no terminal e o sistema sobe mesmo
   assim (as rotas já conferem as permissões): sem a migração, o atendente fica com o acesso de hoje (o padrão);
   depois dela, quem ainda não estiver ligado usa o perfil do sistema. Tenta de novo no próximo início. */
async function prepararPermissoes() {
  try {
    const r = await require('./permissoes').preparar();
    if (r.migrou) console.log(`✓ Perfil "Atendente" criado com ${r.migrou.permissoes.length} permissões (o acesso de hoje)`);
  } catch (err) {
    console.error('Permissões da equipe: a preparação falhou (o sistema segue como antes):', err.message);
  }
}

// Ao ligar, garante as tabelas (é seguro rodar sempre): uma atualização, no Render ou no Oracle, já ajusta o banco sozinha.
async function iniciar() {
  await db.query(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  await loja.carregar();
  await prepararPermissoes();
  await require('./caixa').preparar(); // caixas e categorias do sistema (caixa novo)
  await prepararFormas();
  await criarAdminInicial();
  /* B5 e B1: em produção, avisa no log se o WhatsApp está simulado ou se falta a URL_PUBLICA (o sistema sobe mesmo assim) */
  for (const aviso of seguranca.avisosDaPublicacao()) console.warn(aviso);
  app.listen(PORT, () => {
    console.log('\n  Fomito rodando:');
    console.log(`  Cardápio do cliente: http://localhost:${PORT}`);
    console.log(`  Portal da equipe:    http://localhost:${PORT}/portal/\n`);
  });
  // Se a loja já tinha conectado o WhatsApp, reconecta sozinho (a sessão fica no banco)
  require('./whatsapp').iniciar();
  require('./reativacao').iniciar(); // mensagem automática para clientes sumidos (se ligada)
}

iniciar().catch((err) => {
  console.error('Não consegui iniciar:', err.message);
  process.exit(1);
});
