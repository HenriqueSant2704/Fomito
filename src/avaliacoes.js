// Avaliações dos pedidos (ajuste 70): estrelas e comentário/sugestão do cliente.
//
// • Só depois que o pedido termina (entregue ou retirado), até 30 dias depois.
// • A mensagem de "entregue"/"retirado" do WhatsApp leva um convite com o link /?avaliar=NUM-CÓDIGO.
//   O código prova que a pessoa recebeu a mensagem: abrir o link já entra na conta dela (como a
//   janelinha do celular) e cai direto no pedido, com as estrelas para tocar.
// • Cada produto do pedido pode ganhar estrelas próprias (opcional); sem isso vale a nota do pedido.
// • O cardápio mostra a média da loja e de cada produto, e os comentários (primeiro nome + inicial).
//   O administrador pode esconder um comentário do cardápio (a avaliação continua no painel).
const crypto = require('crypto');
const db = require('./db');
const { falhar, texto, arred, soDigitos } = require('./util');

const PRAZO = 30 * 86400000; // dá para avaliar (e mudar a avaliação) até 30 dias depois da entrega
const SEGREDO = () => process.env.JWT_SECRET;

/** Código do link de avaliação: muda com o número do pedido e o celular de quem pediu */
const codigo = (num, telefone) => crypto.createHmac('sha256', SEGREDO()).update(`avaliar:${num}:${soDigitos(telefone)}`).digest('base64url').slice(0, 10);

/* Endereço público do sistema para montar o link (ex.: https://prontito.onrender.com).
   Usa URL_PUBLICA do .env, se tiver; senão, o endereço pelo qual a equipe está usando o sistema. */
let origemVista = '';
function lembrarOrigem(req) {
  const host = req.get('host') || '';
  if (host && !/^(localhost|127\.|0\.0\.0\.0)/.test(host)) origemVista = `${req.protocol}://${host}`;
  else if (!origemVista) origemVista = `${req.protocol}://${host}`;
}
const origem = () => (process.env.URL_PUBLICA || origemVista || '').replace(/\/+$/, '');
const link = (num, telefone) => `${origem()}/?avaliar=${num}-${codigo(num, telefone)}`;

/** Lê "1234-abcdEFGH12" → { num, cod } */
function lerLink(valor) {
  const m = String(valor || '').match(/^(\d{1,9})-([\w-]{10})$/);
  return m ? { num: Number(m[1]), cod: m[2] } : null;
}

/** Nome que aparece no cardápio: "Ana Paula Souza" → "Ana S." */
function nomePublico(nome) {
  const partes = String(nome || '').trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return 'Cliente';
  return partes.length > 1 ? `${partes[0]} ${partes.at(-1)[0].toUpperCase()}.` : partes[0];
}

const nota = (v) => { const n = Math.round(Number(v)); return n >= 1 && n <= 5 ? n : null; };
const daLinha = (r) => ({
  num: r.pedido, nota: r.nota, comentario: r.comentario || '', itens: r.itens || [], oculta: r.oculta,
  em: new Date(r.criado_em).getTime(), editadaEm: r.editada_em ? new Date(r.editada_em).getTime() : null,
});

/** Quem pode avaliar este pedido: o dono do link, quem entrou com o celular do pedido ou o aparelho que pediu */
function podeAvaliar(pedido, { cod, telefone, dispositivo }) {
  if (cod && cod === codigo(pedido.num, pedido.telefone)) return true;
  if (telefone && pedido.telefone && telefone === pedido.telefone) return true;
  return !!(dispositivo && pedido.dispositivo && dispositivo === pedido.dispositivo);
}

async function buscarPedido(num) {
  if (!Number.isInteger(Number(num))) falhar(404, 'Pedido não encontrado.');
  const { rows } = await db.query('SELECT * FROM pedidos WHERE num = $1', [Number(num)]);
  if (!rows[0]) falhar(404, 'Pedido não encontrado.');
  return { ...rows[0].dados, num: rows[0].num, status: rows[0].status, telefone: rows[0].telefone, dispositivo: rows[0].dispositivo };
}

function conferirPrazo(p) {
  if (p.status !== 'concluido') falhar(409, 'Dá para avaliar depois que o pedido for entregue.');
  if (Date.now() - (p.entregueEm || 0) > PRAZO) falhar(409, 'O prazo para avaliar este pedido (30 dias) já passou.');
}

/** Abriu o link do WhatsApp: confere o código e devolve o pedido (a rota abre a sessão do cliente) */
async function abrirLink(valor) {
  const l = lerLink(valor);
  if (!l) falhar(400, 'Link de avaliação inválido.');
  const p = await buscarPedido(l.num);
  if (l.cod !== codigo(p.num, p.telefone)) falhar(403, 'Link de avaliação inválido.');
  return p;
}

/** Salva (ou muda) a avaliação do pedido */
async function avaliar(num, corpo, quem) {
  const p = await buscarPedido(num);
  const l = lerLink(corpo?.link);
  if (!podeAvaliar(p, { ...quem, cod: l && l.num === p.num ? l.cod : null })) falhar(403, 'Este pedido não é seu. Entre com o celular usado no pedido.');
  conferirPrazo(p);
  const n = nota(corpo?.nota);
  if (!n) falhar(400, 'Toque nas estrelas para dar a sua nota.');
  /* Estrelas por produto: só os produtos que estavam no pedido, uma vez cada */
  const doPedido = new Map((p.itens || []).map((i) => [Number(i[0]), i[5]]));
  const itens = [];
  for (const [id, nome] of doPedido) {
    const dado = (Array.isArray(corpo.itens) ? corpo.itens : []).find((x) => Number(x?.id) === id);
    itens.push({ id, nome, nota: nota(dado?.nota) });
  }
  const comentario = texto(corpo.comentario, 600).replace(/\s+\n/g, '\n');
  const { rows } = await db.query(`
    INSERT INTO avaliacoes (pedido, telefone, nome, nota, comentario, itens)
    VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (pedido) DO UPDATE SET nota = EXCLUDED.nota, comentario = EXCLUDED.comentario, itens = EXCLUDED.itens, editada_em = now()
    RETURNING *`, [p.num, p.telefone || null, texto(p.cliente, 80) || null, n, comentario, JSON.stringify(itens)]);
  limparCache();
  return daLinha(rows[0]);
}

/** As avaliações dos pedidos que o cliente está vendo (vão junto com "Meus pedidos") */
async function dosPedidos(nums) {
  if (!nums.length) return {};
  const { rows } = await db.query('SELECT * FROM avaliacoes WHERE pedido = ANY($1::int[])', [nums]);
  return Object.fromEntries(rows.map((r) => [r.pedido, daLinha(r)]));
}

/* ---------- O que o cardápio mostra (médias e comentários) ----------
   Fica guardado por 1 minuto; uma avaliação nova ou escondida refaz na hora. */
let cache = { em: 0, dados: null };
const limparCache = () => { cache.em = 0; };
async function publicas() {
  if (cache.dados && Date.now() - cache.em < 60000) return cache.dados;
  const { rows } = await db.query('SELECT * FROM avaliacoes ORDER BY criado_em DESC LIMIT 3000');
  const dist = [0, 0, 0, 0, 0];
  const produtos = {};
  const comentarios = [];
  for (const r of rows) {
    dist[r.nota - 1]++;
    for (const it of r.itens || []) {
      const n = it.nota || r.nota;
      const pr = (produtos[it.id] ||= { soma: 0, total: 0 });
      pr.soma += n; pr.total++;
    }
    if (r.comentario && !r.oculta) {
      comentarios.push({
        nome: nomePublico(r.nome), nota: r.nota, texto: r.comentario, em: new Date(r.criado_em).getTime(),
        itens: (r.itens || []).map((i) => ({ id: i.id, nome: i.nome, nota: i.nota })),
      });
    }
  }
  const total = rows.length;
  const soma = dist.reduce((s, q, i) => s + q * (i + 1), 0);
  cache = {
    em: Date.now(),
    dados: {
      loja: { media: total ? arred(soma / total) : 0, total, dist },
      produtos: Object.fromEntries(Object.entries(produtos).map(([id, v]) => [id, { media: arred(v.soma / v.total), total: v.total }])),
      comentarios: comentarios.slice(0, 300),
    },
  };
  return cache.dados;
}

/** Comentários do cardápio: da loja toda ou só dos pedidos que tinham um produto */
async function comentarios(produto) {
  const { comentarios: lista } = await publicas();
  const id = Number(produto);
  const filtrados = id ? lista.filter((c) => c.itens.some((i) => i.id === id)).map((c) => {
    const it = c.itens.find((i) => i.id === id);
    return { ...c, nota: it.nota || c.nota };
  }) : lista;
  return filtrados.slice(0, 40);
}

/* ---------- Painel ---------- */
async function doPainel() {
  const { rows } = await db.query(`
    SELECT a.*, p.modo, p.dados->>'retirada' AS retirada, p.dados->>'cliente' AS cliente_pedido, (p.dados->>'entregueEm')::bigint AS entregue_em, p.total
      FROM avaliacoes a LEFT JOIN pedidos p ON p.num = a.pedido
     ORDER BY a.criado_em DESC LIMIT 1000`);
  /* Quantos pedidos terminaram nos últimos 30 dias (para a "taxa de resposta") */
  const { rows: fim } = await db.query(`SELECT count(*)::int AS n FROM pedidos WHERE status = 'concluido' AND telefone IS NOT NULL AND (dados->>'entregueEm')::bigint > $1`, [Date.now() - PRAZO]);
  return {
    concluidos30: fim[0].n,
    lista: rows.map((r) => ({
      ...daLinha(r), telefone: r.telefone, nome: r.nome || r.cliente_pedido || 'Cliente',
      modo: r.modo === 'entrega' ? 'entrega' : 'retirada', entregueEm: r.entregue_em ? Number(r.entregue_em) : null, total: r.total != null ? Number(r.total) : null,
    })),
  };
}

async function ocultar(num, oculta) {
  const { rowCount } = await db.query('UPDATE avaliacoes SET oculta = $2 WHERE pedido = $1', [Number(num) || 0, !!oculta]);
  if (!rowCount) falhar(404, 'Avaliação não encontrada.');
  limparCache();
}

module.exports = { codigo, link, lembrarOrigem, abrirLink, avaliar, dosPedidos, publicas, comentarios, doPainel, ocultar, nomePublico, PRAZO };
