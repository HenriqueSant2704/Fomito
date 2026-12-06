// Avaliações dos pedidos (ajustes 74 e 81): estrelas e comentário/sugestão do cliente.
//
// • Só depois que o pedido termina (entregue, retirado ou comanda da mesa paga), até 30 dias depois.
// • A mensagem de "entregue", "retirado" e "mesa fechada" do WhatsApp leva um convite com o link
//   /?avaliar=NUM (comanda: /?avaliar=mNUM). O link só leva a "Meus pedidos": para avaliar,
//   a pessoa ENTRA na conta (celular + senha). Ninguém avalia o pedido de outra pessoa.
// • Cada produto pode ganhar estrelas próprias (opcional); sem isso vale a nota do pedido.
// • Comanda da mesa: cada pessoa que pediu pelo QR com o celular avalia a sua parte (uma vez por comanda).
// • O cardápio mostra a média da loja e de cada produto, e os comentários (primeiro nome + inicial).
//   O administrador pode esconder um comentário do cardápio (a avaliação continua no painel).
const db = require('./db');
const { falhar, texto, arred } = require('./util');

const PRAZO = 30 * 86400000; // dá para avaliar (e mudar a avaliação) até 30 dias depois da entrega

/* Endereço público do sistema para montar o link (ex.: https://prontito.onrender.com).
   Usa URL_PUBLICA do .env, se tiver; senão, o endereço pelo qual a equipe está usando o sistema. */
let origemVista = '';
function lembrarOrigem(req) {
  const host = req.get('host') || '';
  if (host && !/^(localhost|127\.|0\.0\.0\.0)/.test(host)) origemVista = `${req.protocol}://${host}`;
  else if (!origemVista) origemVista = `${req.protocol}://${host}`;
}
const origem = () => require('./seguranca').urlPublica() || origemVista.replace(/\/+$/, ''); // B1: a mesma leitura do resto do sistema
/** Link do convite: leva a "Meus pedidos" (pede para entrar na conta) e destaca o pedido */
const link = (num) => `${origem()}/?avaliar=${num}`;
const linkComanda = (numero) => `${origem()}/?avaliar=m${numero}`;

/** Nome que aparece no cardápio: "Ana Paula Souza" → "Ana S." */
function nomePublico(nome) {
  const partes = String(nome || '').trim().split(/\s+/).filter(Boolean);
  if (!partes.length) return 'Cliente';
  return partes.length > 1 ? `${partes[0]} ${partes.at(-1)[0].toUpperCase()}.` : partes[0];
}

const nota = (v) => { const n = Math.round(Number(v)); return n >= 1 && n <= 5 ? n : null; };
const daLinha = (r) => ({
  id: r.id, num: r.pedido ?? null, comanda: r.comanda ?? null, nota: r.nota, comentario: r.comentario || '', itens: r.itens || [], oculta: r.oculta,
  em: new Date(r.criado_em).getTime(), editadaEm: r.editada_em ? new Date(r.editada_em).getTime() : null,
});

/** Só quem entrou na conta com o celular do pedido avalia */
function exigirConta(telefone) {
  if (!telefone) falhar(403, 'Entre na sua conta para avaliar o seu pedido.');
}
/* Cadastro com código (07/12, decisão do dono): a conta só vê, e só avalia, o que foi feito a partir de clientes.conta_desde
   (vazio = tudo). É o mesmo corte de "Meus pedidos" (src/estado.js). "em": milissegundos ou data. */
const daConta = (em, desde) => !desde || new Date(em).getTime() >= new Date(desde).getTime();

async function buscarPedido(num) {
  if (!Number.isInteger(Number(num))) falhar(404, 'Pedido não encontrado.');
  const { rows } = await db.query('SELECT * FROM pedidos WHERE num = $1', [Number(num)]);
  if (!rows[0]) falhar(404, 'Pedido não encontrado.');
  return { ...rows[0].dados, num: rows[0].num, status: rows[0].status, telefone: rows[0].telefone, criadoEm: rows[0].criado_em };
}

function conferirPrazo(fim) {
  if (Date.now() - (fim || 0) > PRAZO) falhar(409, 'O prazo para avaliar este pedido (30 dias) já passou.');
}

/** Estrelas por produto: só os produtos que estavam no pedido, uma vez cada */
function notasDosItens(produtos, corpo) {
  const enviados = Array.isArray(corpo.itens) ? corpo.itens : [];
  return [...produtos].map(([id, nome]) => ({ id, nome, nota: nota(enviados.find((x) => Number(x?.id) === id)?.nota) }));
}
const lerComentario = (corpo) => texto(corpo.comentario, 600).replace(/\s+\n/g, '\n');

/** Salva (ou muda) a avaliação do pedido de entrega/balcão */
async function avaliar(num, corpo, telefone, desde = null) {
  exigirConta(telefone);
  const p = await buscarPedido(num);
  if (!p.telefone || p.telefone !== telefone || !daConta(p.criadoEm, desde)) falhar(403, 'Este pedido não é da sua conta.');
  if (p.status !== 'concluido') falhar(409, 'A avaliação fica disponível depois que o pedido for entregue.');
  /* Venda direta da Frente de caixa (Etapa 3, decisão do dono): sem convite para avaliar */
  if (p.origem === 'frente') falhar(409, 'Esta compra foi feita no caixa da loja e não recebe avaliação.');
  conferirPrazo(p.entregueEm);
  const n = nota(corpo?.nota);
  if (!n) falhar(400, 'Toque nas estrelas para registrar a sua nota.');
  const itens = notasDosItens(new Map((p.itens || []).map((i) => [Number(i[0]), i[5]])), corpo);
  const { rows } = await db.query(`
    INSERT INTO avaliacoes (pedido, telefone, nome, nota, comentario, itens)
    VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (pedido) WHERE pedido IS NOT NULL DO UPDATE SET nota = EXCLUDED.nota, comentario = EXCLUDED.comentario, itens = EXCLUDED.itens, editada_em = now()
    RETURNING *`, [p.num, p.telefone, texto(p.cliente, 80) || null, n, lerComentario(corpo), JSON.stringify(itens)]);
  limparCache();
  return daLinha(rows[0]);
}

/** Salva (ou muda) a avaliação da comanda da mesa: a parte de quem pediu com este celular */
async function avaliarComanda(numero, corpo, telefone, desde = null) {
  exigirConta(telefone);
  const { rows: [c] } = await db.query('SELECT * FROM comandas WHERE numero = $1 AND NOT aberta', [Number(numero) || 0]);
  if (!c || c.dados.cancelada) falhar(404, 'Comanda não encontrada.');
  const minhas = (c.dados.rodadas || []).filter((r) => r.telefone === telefone && daConta(r.hora, desde));
  if (!minhas.length) falhar(403, 'Esta comanda não é da sua conta.');
  conferirPrazo(c.dados.fechadaEm);
  const n = nota(corpo?.nota);
  if (!n) falhar(400, 'Toque nas estrelas para registrar a sua nota.');
  const itens = notasDosItens(new Map(minhas.flatMap((r) => r.itens).map((i) => [Number(i.id), i.nome])), corpo);
  const { rows } = await db.query(`
    INSERT INTO avaliacoes (comanda, telefone, nome, nota, comentario, itens)
    VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (comanda, telefone) WHERE comanda IS NOT NULL DO UPDATE SET nota = EXCLUDED.nota, comentario = EXCLUDED.comentario, itens = EXCLUDED.itens, editada_em = now()
    RETURNING *`, [c.numero, telefone, texto(minhas[0].nome || c.dados.nome, 80) || null, n, lerComentario(corpo), JSON.stringify(itens)]);
  limparCache();
  return daLinha(rows[0]);
}

/** As avaliações das comandas pagas que o cliente está vendo (a dele em cada uma) */
async function dasComandas(numeros, telefone) {
  if (!numeros.length || !telefone) return {};
  const { rows } = await db.query('SELECT * FROM avaliacoes WHERE comanda = ANY($1::int[]) AND telefone = $2', [numeros, telefone]);
  return Object.fromEntries(rows.map((r) => [r.comanda, daLinha(r)]));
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
    SELECT a.*, p.modo, p.dados->>'cliente' AS cliente_pedido,
           COALESCE((p.dados->>'entregueEm')::bigint, (c.dados->>'fechadaEm')::bigint) AS entregue_em, COALESCE(p.total, c.total) AS total, c.mesa
      FROM avaliacoes a LEFT JOIN pedidos p ON p.num = a.pedido LEFT JOIN comandas c ON c.numero = a.comanda AND a.comanda IS NOT NULL
     ORDER BY a.criado_em DESC LIMIT 1000`);
  /* Quantos pedidos terminaram nos últimos 30 dias (para a "taxa de resposta") */
  /* Revisão da Etapa 3: a venda da Frente de caixa não recebe convite para avaliar, então não entra na conta */
  const { rows: fim } = await db.query(`SELECT count(*)::int AS n FROM pedidos WHERE status = 'concluido' AND telefone IS NOT NULL AND (dados->>'entregueEm')::bigint > $1
    AND dados->>'origem' IS DISTINCT FROM 'frente'`, [Date.now() - PRAZO]);
  return {
    concluidos30: fim[0].n,
    lista: rows.map((r) => ({
      ...daLinha(r), telefone: r.telefone, nome: r.nome || r.cliente_pedido || 'Cliente',
      modo: r.comanda ? 'mesa' : r.modo === 'entrega' ? 'entrega' : 'retirada', mesa: r.mesa ?? null, entregueEm: r.entregue_em ? Number(r.entregue_em) : null, total: r.total != null ? Number(r.total) : null,
    })),
  };
}

async function ocultar(id, oculta) {
  const { rowCount } = await db.query('UPDATE avaliacoes SET oculta = $2 WHERE id = $1', [Number(id) || 0, !!oculta]);
  if (!rowCount) falhar(404, 'Avaliação não encontrada.');
  limparCache();
}

module.exports = { link, linkComanda, lembrarOrigem, avaliar, avaliarComanda, dosPedidos, dasComandas, publicas, comentarios, doPainel, ocultar, nomePublico, daConta, PRAZO };
