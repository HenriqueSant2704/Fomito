// Notificações PUSH (11/12, decisão do Miguel): o aviso chega no celular ou no computador mesmo com o Fomito fechado,
// igual às notificações do YouTube e do Mercado Livre. No lugar das mensagens de andamento do pedido no WhatsApp.
//
// • CLIENTE: pedido recebido, em preparo, saiu para entrega, pronto para retirar, entregue/retirado (com o convite
//   para avaliar), cancelado e juntado a outro; na mesa (QR Code), o pedido pronto e a conta paga (convite para avaliar).
//   O aviso vai para os aparelhos da CONTA do cliente (celular do pedido). Mesa sem conta: o aparelho que pediu.
// • EQUIPE (cada pessoa liga no próprio aparelho, menu da conta › Notificações):
//     administrador e atendente → pedido novo pelo app, mesa pediu pelo QR Code, mesa pediu a conta;
//     garçom → mesa pediu pelo QR Code, pedido da mesa pronto para servir, mesa pediu a conta;
//     entregador (motoboy) → pedido pronto para entrega; pedido que estava com ele foi cancelado.
//   O atendente só recebe o que o perfil dele deixa ver (Pedidos ou Comandas); sem "Ver valores", o aviso vai sem valor.
// • Padrão Web Push (VAPID). As chaves nascem sozinhas na primeira vez e ficam no banco (push_config), o mesmo par para
//   sempre (trocar as chaves desligaria todos os aparelhos). Quem quiser fixar pelo Render: VAPID_PUBLIC_KEY e
//   VAPID_PRIVATE_KEY. No iPhone (iOS 16.4 ou mais novo) só funciona com o site na Tela de Início.
// • Nunca atrapalha o pedido: tudo aqui roda depois de gravar, sem esperar, e um erro só vai para o log.
// • Aparelho que trocou de navegador ou tirou a permissão: o serviço de push responde 404/410 e a inscrição é apagada.
// • Testes: PUSH_SIMULAR=1 não chama a internet; os envios ficam em enviados() (test/push.test.js).
const db = require('./db');
const { soDigitos, mascararCelulares } = require('./util');

let webpush = null;
let chaves = null; // { publica, privada }
let preparando = null;
const simulados = [];
const simular = () => process.env.PUSH_SIMULAR === '1';

/* Só os serviços de push dos navegadores (Chrome/Android, Apple, Firefox, Edge/Windows). Evita que alguém cadastre um
   endereço qualquer para o servidor chamar (SSRF). */
const SERVICOS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)notify\.windows\.com$/];
function endpointValido(endpoint) {
  if (typeof endpoint !== 'string' || endpoint.length > 1000) return false;
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && SERVICOS.some((r) => r.test(u.hostname));
  } catch { return false; }
}

/** Liga as chaves VAPID (cria e guarda no banco na primeira vez). Seguro com dois servidores subindo juntos. */
async function preparar() {
  if (chaves) return chaves;
  if (preparando) return preparando;
  preparando = (async () => {
    webpush ||= require('web-push');
    if (process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY) {
      chaves = { publica: process.env.VAPID_PUBLIC_KEY, privada: process.env.VAPID_PRIVATE_KEY };
      return chaves;
    }
    const novo = webpush.generateVAPIDKeys();
    await db.query('INSERT INTO push_config (id, publica, privada) VALUES (1, $1, $2) ON CONFLICT (id) DO NOTHING', [novo.publicKey, novo.privateKey]);
    const { rows: [r] } = await db.query('SELECT publica, privada FROM push_config WHERE id = 1');
    chaves = { publica: r.publica, privada: r.privada };
    return chaves;
  })().finally(() => { preparando = null; });
  return preparando;
}

/* "Quem manda" o aviso (exigência do padrão): o endereço do sistema; sem ele, um e-mail genérico */
function assunto() {
  if (process.env.VAPID_SUBJECT) return process.env.VAPID_SUBJECT;
  const url = require('./seguranca').urlPublica();
  return /^https:\/\//.test(url || '') ? url : 'mailto:avisos@fomito.app';
}

/* ---------- Inscrições ---------- */
const MAX_POR_DONO = 8; // aparelhos por cliente ou por pessoa da equipe; o mais antigo sai

/**
 * Guarda (ou atualiza) a inscrição deste aparelho. quem: 'cliente' ou 'equipe'.
 * Cliente: liga ao celular da conta aberta (sem conta, só ao aparelho). Equipe: à pessoa logada.
 */
async function inscrever({ inscricao, quem }, { cliente = null, usuario = null, dispositivo = null } = {}) {
  const endpoint = inscricao?.endpoint;
  const { p256dh, auth } = inscricao?.keys || {};
  if (!endpointValido(endpoint) || typeof p256dh !== 'string' || typeof auth !== 'string' || p256dh.length > 200 || auth.length > 100) {
    const e = new Error('Este navegador não enviou uma inscrição válida para as notificações.');
    e.status = 400;
    throw e;
  }
  const equipe = quem === 'equipe';
  if (equipe && !usuario) { const e = new Error('Entre com o seu usuário para ligar as notificações da equipe.'); e.status = 401; throw e; }
  const telefone = !equipe && cliente?.telefone ? soDigitos(cliente.telefone) : null;
  const { rows: [r] } = await db.query(
    `INSERT INTO push_inscricoes (endpoint, chaves, quem, telefone, dispositivo, usuario_id, sessao_versao)
     VALUES ($1, $2, $3, $4, $5, $6, (SELECT sessao_versao FROM usuarios WHERE id = $6))
     ON CONFLICT (endpoint) DO UPDATE SET chaves = EXCLUDED.chaves, quem = EXCLUDED.quem,
       telefone = CASE WHEN EXCLUDED.quem = 'cliente' THEN COALESCE(EXCLUDED.telefone, push_inscricoes.telefone) ELSE NULL END,
       dispositivo = COALESCE(EXCLUDED.dispositivo, push_inscricoes.dispositivo),
       usuario_id = EXCLUDED.usuario_id, sessao_versao = EXCLUDED.sessao_versao, atualizado_em = now()
     RETURNING telefone, usuario_id`,
    [endpoint, { p256dh, auth }, equipe ? 'equipe' : 'cliente', telefone, dispositivo, equipe ? usuario.id : null]);
  /* Muitos aparelhos do mesmo dono (navegadores reinstalados): ficam os mais recentes */
  const [coluna, valor] = equipe ? ['usuario_id', usuario.id] : r.telefone ? ['telefone', r.telefone] : [null, null];
  if (coluna) {
    await db.query(`DELETE FROM push_inscricoes WHERE ${coluna} = $1 AND endpoint NOT IN (
      SELECT endpoint FROM push_inscricoes WHERE ${coluna} = $1 ORDER BY atualizado_em DESC LIMIT ${MAX_POR_DONO})`, [valor]);
  }
  return { ligado: true, conta: !!r.telefone };
}

/** Cliente saiu da conta neste aparelho: o aparelho deixa de receber os avisos da conta (continua com o dele) */
async function soltarConta(endpoint) {
  if (!endpointValido(endpoint)) return;
  await db.query("UPDATE push_inscricoes SET telefone = NULL, atualizado_em = now() WHERE endpoint = $1 AND quem = 'cliente'", [endpoint]);
}

/** Desligou as notificações (ou saiu da equipe neste aparelho) */
async function sair(endpoint) {
  if (typeof endpoint !== 'string') return;
  await db.query('DELETE FROM push_inscricoes WHERE endpoint = $1', [endpoint]);
}

/* ---------- Envio ---------- */
async function enviarPara(lista, aviso) {
  if (!lista.length) return 0;
  const corpo = JSON.stringify({
    titulo: String(aviso.titulo).slice(0, 120), texto: String(aviso.texto || '').slice(0, 300),
    url: aviso.url || '/', tag: aviso.tag || undefined, ...(aviso.acao ? { acao: aviso.acao } : {}),
  });
  if (simular()) {
    lista.forEach((i) => simulados.push({ endpoint: i.endpoint, ...JSON.parse(corpo) }));
    return lista.length;
  }
  const { publica, privada } = await preparar();
  let foram = 0;
  await Promise.all(lista.map(async (i) => {
    try {
      await webpush.sendNotification({ endpoint: i.endpoint, keys: i.chaves }, corpo, {
        TTL: aviso.validade ?? 3600, urgency: 'high', vapidDetails: { subject: assunto(), publicKey: publica, privateKey: privada },
        ...(aviso.tag ? { topic: String(aviso.tag).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || undefined } : {}),
      });
      foram++;
    } catch (err) {
      /* 404/410: o aparelho não aceita mais (desinstalou, limpou os dados, tirou a permissão) */
      if ([404, 410].includes(err.statusCode)) await sair(i.endpoint).catch(() => {});
      else console.error(`Push: falhou (${err.statusCode || err.code || ''})`, mascararCelulares(String(err.body || err.message || '')).slice(0, 200));
    }
  }));
  return foram;
}

/** Roda sem segurar quem chamou (o pedido já foi gravado); erro só vai para o log */
const emSegundoPlano = (fn) => { Promise.resolve().then(fn).catch((err) => console.error('Push:', mascararCelulares(err.message))); };

/* ---------- Avisos do CLIENTE ---------- */
const PRIMEIRO = (nome) => String(nome || '').replace(/^Balcão · /, '').trim().split(/\s+/)[0] || '';
const nomeLoja = () => { try { return require('./loja').obter()?.config?.marca?.nome || 'Fomito'; } catch { return 'Fomito'; } };

/** Título e texto de cada etapa do pedido (textos simples, para qualquer pessoa entender) */
function textoDoPedido(p, tipo) {
  const n = `#${p.num}`;
  const oi = PRIMEIRO(p.cliente);
  const loja = nomeLoja();
  const avaliar = { url: `/cliente/?avaliar=${p.num}`, acao: 'avaliar' };
  const t = {
    recebido: { titulo: `Pedido ${n} recebido`, texto: `${oi ? `${oi}, ` : ''}a ${loja} recebeu o seu pedido. Avisamos aqui a cada etapa.` },
    preparo: { titulo: `Pedido ${n} em preparo`, texto: 'A loja aceitou o seu pedido e já está preparando.' },
    preparo_balcao: { titulo: `Pedido ${n} em preparo`, texto: 'A loja aceitou o seu pedido e já está preparando. Avisamos quando estiver pronto para retirar.' },
    saiu: { titulo: `Pedido ${n} saiu para entrega`, texto: `${p.motoboy ? `${PRIMEIRO(p.motoboy)} está` : 'O entregador está'} a caminho do seu endereço.` },
    pronto_balcao: { titulo: `Pedido ${n} pronto para retirar`, texto: 'Seu pedido já está esperando por você na loja. Ao chegar, diga o seu nome ou o número do pedido.' },
    entregue: { titulo: `Pedido ${n} entregue`, texto: 'Bom apetite! Toque aqui para dar a sua nota ao pedido.', ...avaliar },
    retirado: { titulo: `Pedido ${n} retirado`, texto: 'Bom apetite! Toque aqui para dar a sua nota ao pedido.', ...avaliar },
    cancelado: { titulo: `Pedido ${n} cancelado`, texto: p.motivoCancelamento ? `Motivo: ${p.motivoCancelamento}` : 'A loja cancelou o seu pedido. Toque para ver os detalhes.' },
    mesclado: { titulo: `Pedidos juntados no ${n}`, texto: 'A loja juntou os seus pedidos em um só, para você receber e pagar tudo de uma vez.' },
  }[tipo];
  if (!t) return null;
  return { url: '/cliente/?pedidos=1', ...t, tag: `pedido-${p.num}` };
}

/**
 * Avisa o cliente da etapa do pedido (entrega ou retirada). Vai para os aparelhos da conta (celular do pedido);
 * pedido sem celular: o aparelho em que foi feito. Nada acontece se o cliente não ligou as notificações.
 */
function cliente(pedido, tipo) {
  if (!pedido || pedido.mesa != null || pedido.origem === 'frente') return; // Frente de caixa: o cliente está no balcão
  const aviso = textoDoPedido(pedido, tipo);
  if (!aviso) return;
  const tel = soDigitos(pedido.telefone || '');
  emSegundoPlano(async () => {
    const { rows } = tel
      ? await db.query("SELECT endpoint, chaves FROM push_inscricoes WHERE quem = 'cliente' AND telefone = $1", [tel])
      : pedido.dispositivo ? await db.query("SELECT endpoint, chaves FROM push_inscricoes WHERE quem = 'cliente' AND telefone IS NULL AND dispositivo = $1", [pedido.dispositivo]) : { rows: [] };
    await enviarPara(rows, aviso);
  });
}

/** Mesa (QR Code): pedido pronto e conta paga (com o convite para avaliar). Só para quem pediu com a conta aberta. */
function mesa(comanda, rodada, tipo) {
  if (rodada?.por !== 'qr') return;
  const tel = soDigitos(rodada.telefone || '');
  if (!tel) return;
  const m = `Mesa ${String(comanda.mesa).replace(/^Mesa\s*/i, '').padStart(2, '0')}`;
  const aviso = {
    mesa_pronto: { titulo: `${m}: seu pedido está pronto`, texto: 'O garçom já vai levar até a sua mesa.', url: '/cliente/?pedidos=1', tag: `mesa-${comanda.numero || comanda.mesa}` },
    mesa_fechada: { titulo: 'Obrigado pela visita!', texto: 'Conta paga. Toque aqui para dar a sua nota.', url: `/cliente/?avaliar=m${comanda.numero}`, tag: `mesa-${comanda.numero || comanda.mesa}`, acao: 'avaliar' },
  }[tipo];
  if (!aviso || (tipo === 'mesa_fechada' && !comanda.numero)) return;
  emSegundoPlano(async () => {
    const { rows } = await db.query("SELECT endpoint, chaves FROM push_inscricoes WHERE quem = 'cliente' AND telefone = $1", [tel]);
    await enviarPara(rows, aviso);
  });
}

/* ---------- Avisos da EQUIPE ---------- */
/**
 * Quem da equipe recebe cada evento: perfis fixos (garçom, motoboy) e, para o atendente, a tela que o perfil dele deixa ver.
 * O administrador recebe os da loja (pedido novo, mesa, conta), não os do entregador.
 */
const PARA = {
  pedido_novo: { perfis: ['admin'], atendente: 'tela.pedidos' },
  mesa_pedido: { perfis: ['admin', 'garcom'], atendente: 'tela.comandas' },
  mesa_conta: { perfis: ['admin', 'garcom'], atendente: 'tela.comandas' },
  mesa_pronto: { perfis: ['garcom'] },
  entrega_pronta: { perfis: ['motoboy'] },
  entrega_cancelada: { perfis: ['motoboy', 'admin'] },
};

async function inscricoesDaEquipe(evento, { exceto = null, nome = null } = {}) {
  const regra = PARA[evento];
  const permissoes = require('./permissoes');
  const { rows } = await db.query(
    `SELECT i.endpoint, i.chaves, u.id, u.nome, u.usuario, u.sessao_versao, ${permissoes.CAMPOS_PESSOA}
       FROM push_inscricoes i JOIN usuarios u ON u.id = i.usuario_id ${permissoes.JUNTAR_PERFIL}
      WHERE i.quem = 'equipe' AND i.sessao_versao = u.sessao_versao`);
  return rows
    .map((r) => ({ ...r, pessoa: { id: r.id, nome: r.nome, perfil: r.perfil, ...permissoes.daLinha(r) } }))
    .filter((r) => r.id !== exceto && (!nome || r.nome === nome))
    .filter((r) => regra.perfis.includes(r.pessoa.perfil) || (regra.atendente && r.pessoa.perfil === 'atendente' && permissoes.pode(r.pessoa, regra.atendente)));
}

const reais = (v) => `R$ ${Number(v || 0).toFixed(2).replace('.', ',')}`;
const listaItens = (itens) => (itens || []).map((it) => `${it.qtd}× ${it.nome}`).join(', ');
const mesaDe = (n) => `Mesa ${String(n).padStart(2, '0')}`;

/**
 * Avisa a equipe. dados: o pedido ou a comanda do evento. exceto: id de quem fez a ação (não avisa a si mesmo).
 */
function equipe(evento, dados, { exceto = null } = {}) {
  if (!PARA[evento] || !dados) return;
  emSegundoPlano(async () => {
    const valores = require('./permissoes').veValores;
    const so = evento === 'entrega_cancelada' ? dados.motoboy : null;
    if (evento === 'entrega_cancelada' && !so) return;
    const lista = await inscricoesDaEquipe(evento, { exceto, nome: so });
    if (!lista.length) return;
    const montar = (pessoa) => {
      switch (evento) {
        case 'pedido_novo': {
          const tipo = dados.modo === 'entrega' ? 'Entrega' : 'Retirada';
          const bairro = dados.modo === 'entrega' && dados.bairro ? ` · ${dados.bairro}` : '';
          return { titulo: `Pedido novo #${dados.num}`, texto: `${tipo} · ${PRIMEIRO(dados.cliente) || 'Cliente'}${bairro}${valores(pessoa) ? ` · ${reais(dados.total)}` : ''}`, url: '/painel/', tag: `novo-${dados.num}` };
        }
        case 'mesa_pedido':
          return { titulo: `${mesaDe(dados.mesa)} fez um pedido pelo QR Code`, texto: listaItens(dados.itens) || 'Toque para ver.', url: pessoa.perfil === 'garcom' ? '/garcom/' : '/painel/', tag: `mesa-pedido-${dados.mesa}` };
        case 'mesa_conta':
          return { titulo: `${mesaDe(dados.mesa)} pediu a conta`, texto: valores(pessoa) && dados.total ? `Total: ${reais(dados.total)}` : 'Toque para ver a mesa.', url: pessoa.perfil === 'garcom' ? '/garcom/' : '/painel/', tag: `conta-${dados.mesa}` };
        case 'mesa_pronto':
          return { titulo: `${mesaDe(dados.mesa)}: pronto para servir`, texto: listaItens(dados.itens) || 'Toque para ver.', url: '/garcom/', tag: `mesa-${dados.mesa}-${dados.indice ?? Date.now()}` };
        case 'entrega_pronta':
          return { titulo: `Pedido #${dados.num} pronto para entrega`, texto: `${dados.bairro || 'Toque para ver'} · ${PRIMEIRO(dados.cliente) || 'Cliente'}`, url: '/motoboy/', tag: `pronto-${dados.num}` };
        case 'entrega_cancelada':
          return { titulo: `Pedido #${dados.num} foi cancelado`, texto: `Não entregue. ${dados.motivoCancelamento ? `Motivo: ${dados.motivoCancelamento}. ` : ''}Combine com a loja a volta do pedido.`, url: '/motoboy/', tag: `cancelado-${dados.num}` };
        default: return null;
      }
    };
    /* Um envio por grupo de texto igual (com e sem valores) */
    const grupos = new Map();
    for (const i of lista) {
      const aviso = montar(i.pessoa);
      const k = JSON.stringify(aviso);
      if (!grupos.has(k)) grupos.set(k, { aviso, lista: [] });
      grupos.get(k).lista.push(i);
    }
    for (const g of grupos.values()) await enviarPara(g.lista, { ...g.aviso, validade: 15 * 60 });
  });
}

/** Aviso de teste para ESTE aparelho (botão "Enviar aviso de teste") */
const TELAS = ['/cliente/', '/painel/', '/garcom/', '/motoboy/'];
async function teste(endpoint, tela) {
  const { rows } = await db.query('SELECT endpoint, chaves, quem FROM push_inscricoes WHERE endpoint = $1', [endpoint]);
  if (!rows[0]) { const e = new Error('As notificações não estão ligadas neste aparelho.'); e.status = 404; throw e; }
  const foi = await enviarPara(rows, { titulo: 'Aviso de teste', texto: 'As notificações estão funcionando neste aparelho.', tag: `teste-${Date.now()}`, url: TELAS.includes(tela) ? tela : rows[0].quem === 'cliente' ? '/cliente/' : '/portal/', validade: 120 });
  return { enviado: foi > 0 };
}

module.exports = {
  preparar, chavePublica: async () => (await preparar()).publica, inscrever, soltarConta, sair, teste,
  cliente, mesa, equipe, textoDoPedido, endpointValido,
  enviados: () => simulados, limparEnviados: () => { simulados.length = 0; },
};
