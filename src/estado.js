// GET /api/estado: tudo que a tela precisa, de acordo com quem está usando.
// As telas pedem de novo a cada 3 segundos (o "tempo real" do sistema).
//   • cliente (sem login): o cardápio, os próprios pedidos e a comanda da mesa
//   • garçom: as comandas e se o caixa está aberto
//   • motoboy: os pedidos de entrega e se o caixa está aberto
//   • administrador: tudo, mais clientes, equipe, caixa completo e o resumo do dia
const db = require('./db');
const loja = require('./loja');
const { pedidoDaLinha, comandaDaLinha, comandaDaEquipe, clienteParaTela } = require('./servicos');
/* Pedido para as telas: sem pagamentoConvenio (fase C), que liga a venda no convênio ao turno e é só do servidor
   (traz o nome de quem recebeu e o motivo de estorno; o cliente não deve ver). Na gravação o servidor usa pedidoDaLinha inteiro. */
const pedidoParaTela = (r) => {
  const { pagamentoConvenio: _, recebendo, envio: _envio, ...p } = pedidoDaLinha(r); // envio: a chave de envio (Lote 3C) fica no servidor
  /* Itens acrescentados na Frente de caixa (07/12): a chave de envio e o conteúdo de cada acréscimo também ficam no servidor */
  if (Array.isArray(p.acrescimos)) p.acrescimos = p.acrescimos.map(({ chave: _c, hash: _h, ...x }) => x);
  /* Recebida junto com outras contas (07/12): sem a chave de envio nem o conteúdo */
  if (p.recebidoJunto) { const { chave: _c, hash: _h, ...x } = p.recebidoJunto; p.recebidoJunto = x; }
  /* Etapa 3: o aviso "em recebimento no caixa" vai para a equipe só enquanto vale (2 minutos, renovado pela tela) */
  if (recebendo && Number(recebendo.ate) > Date.now()) p.recebendo = { por: recebendo.por, quem: recebendo.quem, ate: recebendo.ate };
  return p;
};
/* App do cliente (segunda revisão da junção): do estorno vai só o que a tela dele pode usar (quando, quanto e a forma).
   Ficam no servidor o caixa, o nome do caixa, o lançamento e quem fez a devolução. */
/* Terceira revisão: do desconto ou do "outro valor" vai só a conta (sem o motivo interno nem quem deu); os históricos ficam no servidor */
/* Etapa 3: a chave da venda da Frente de caixa e o aviso "em recebimento" também ficam com a equipe */
const pedidoParaCliente = (r) => {
  /* 07/12: quem acrescentou itens na Frente de caixa (e o motivo de tirar) fica com a equipe; o cliente vê os itens */
  const { ajusteValorHistorico: _h, ajustePedidoHistorico: _hp, frenteChave: _fc, frenteHash: _fh, recebendo: _rc, acrescimos: _ac, recebidoJunto: _rj, ...p } = pedidoParaTela(r);
  if (p.estorno) p.estorno = { em: p.estorno.em, valor: p.estorno.valor, forma: p.estorno.forma, ...(p.estorno.devolucao ? { devolucao: true } : {}) };
  /* Venda da frente desfeita (revisão): só quando; o motivo interno, quem desfez e os caixas da devolução ficam com a equipe */
  if (p.desfeita) p.desfeita = { em: p.desfeita.em, ...(p.desfeita.devolucao ? { devolucao: true } : {}) };
  if (p.ajusteValor) p.ajusteValor = { total: p.ajusteValor.total, cobrado: p.ajusteValor.cobrado, diferenca: p.ajusteValor.diferenca };
  if (p.ajustePedido) p.ajustePedido = { tipo: p.ajustePedido.tipo, valor: p.ajustePedido.valor, ...(p.ajustePedido.percentual ? { percentual: p.ajustePedido.percentual } : {}) };
  return p;
};
/* Motoboy e atendente que não vê o caixa da devolução: sem o caixa, o nome do caixa e o lançamento do estorno.
   caixasVistos: ids dos caixas que a pessoa vê (null = todos, o administrador). */
const semCaixaDoEstorno = (p, caixasVistos) => {
  /* Venda da frente desfeita num dia fechado (revisão): o mesmo para cada devolução (uma por forma) */
  if (p.desfeita?.devolucoes && caixasVistos) {
    p = { ...p, desfeita: { ...p.desfeita, devolucoes: p.desfeita.devolucoes.map((d) => {
      if (caixasVistos.has(Number(d.caixa))) return d;
      const { caixa: _c, caixaNome: _n, movimento: _m, ...resto } = d;
      return resto;
    }) } };
  }
  if (!p.estorno?.caixa || (caixasVistos && caixasVistos.has(Number(p.estorno.caixa)))) return p;
  const { caixa: _c, caixaNome: _n, movimento: _m, ...estorno } = p.estorno;
  return { ...p, estorno };
};
const { inicioDoDia, dispositivoDe, arred, separarNumero } = require('./util');
const turno = require('./turno');
const avaliacoes = require('./avaliacoes');
const estoque = require('./estoque');
const ponte = require('./caixa/ponte');
const pagamentos = require('./caixa/pagamentos');
const mov = require('./caixa/movimentos');
const permissoes = require('./permissoes');
const { dia: diaCalendario } = require('./caixa/dinheiro');

/* Pedidos que as telas da equipe recebem: os que ainda estão andando e os ENCERRADOS (concluídos
   ou cancelados) desde o começo do dia. Vale a hora em que o pedido foi encerrado, não a hora em
   que foi feito: um pedido de ontem retirado hoje tem que aparecer em Concluídos (ajuste 76).
   $1 = começo do dia (ou a abertura do caixa, se ele está aberto desde ontem). */
const ENCERRADO_EM = `to_timestamp(COALESCE(NULLIF(dados->>'entregueEm', '')::bigint, NULLIF(dados->>'canceladoEm', '')::bigint,
  (extract(epoch FROM atualizado_em) * 1000)::bigint) / 1000.0)`;
const PEDIDOS_DO_DIA = `(status NOT IN ('concluido', 'cancelado') OR criado_em >= $1 OR ${ENCERRADO_EM} >= $1)`;
/* Motoboy: os cancelados não interessam para ele */
const ENTREGAS_DO_DIA = `status <> 'cancelado' AND ${PEDIDOS_DO_DIA}`;

/** Começo do "dia" das listas: meia-noite, ou a abertura do caixa se ele ficou aberto desde ontem
    (loja que passa da meia-noite continua vendo os pedidos encerrados do mesmo turno). */
async function comecoDoTurno() {
  const hoje = inicioDoDia();
  const { rows } = await db.query('SELECT dados FROM caixas WHERE aberto');
  const abertoEm = Number(rows[0]?.dados?.abertoEm) || 0;
  return abertoEm && abertoEm < hoje.getTime() ? new Date(abertoEm) : hoje;
}

async function caixaResumido(nome) {
  const { rows } = await db.query('SELECT dados FROM caixas WHERE aberto');
  const r = { aberto: rows[0] ? { abertoEm: rows[0].dados.abertoEm, fundo: 0, movimentos: [] } : null };
  /* Dia da loja de hoje, de um dia anterior (atrasado) ou fechado: as telas avisam e travam os botões */
  r.turno = turno.situacao(rows[0]?.dados || null);
  /* Caixas do restaurante: os abertos que recebem (para escolher onde entra o pagamento) e os caixas da pessoa */
  r.receber = await ponte.caixasParaReceber();
  r.meus = await ponte.caixasDaPessoa(nome);
  return r;
}

async function comandasDoDia(usuario, desde = inicioDoDia()) {
  const { rows: abertas } = await db.query('SELECT * FROM comandas WHERE aberta ORDER BY mesa');
  const { rows: fechadas } = await db.query('SELECT * FROM comandas WHERE NOT aberta AND fechada_em >= $1 ORDER BY fechada_em DESC', [desde]);
  const tela = (l) => ({ ...comandaDaEquipe(l, usuario), fechadaEm: l.dados.fechadaEm || new Date(l.fechada_em).getTime() });
  /* Canceladas (mesa liberada sem conta) vêm à parte: não são venda, mas aparecem em Concluídos com o motivo */
  return {
    abertas: abertas.map((l) => comandaDaEquipe(l, usuario)),
    fechadas: fechadas.filter((l) => !l.dados.cancelada).map(tela),
    canceladas: fechadas.filter((l) => l.dados.cancelada).map(tela),
  };
}

const desde = (data) => data.toLocaleDateString('pt-BR', { month: 'short', year: 'numeric' }).replace(/\.| de /g, (m) => (m === '.' ? '' : '/'));
function quando(ms) {
  if (!ms) return '-';
  const dias = Math.floor((inicioDoDia().getTime() - new Date(ms).setHours(0, 0, 0, 0)) / 86400000);
  return dias <= 0 ? 'Hoje' : dias === 1 ? 'Ontem' : `Há ${dias} dias`;
}

/**
 * Clientes com tudo que a gestão precisa: pedidos, gasto, ticket, frequência,
 * último pedido, produtos favoritos e o segmento (Fiel, Novo, Em risco, Sumido).
 * Os dias de "sumido" vêm da configuração da mensagem automática.
 */
let cacheClientes = { em: 0, lista: null };
async function clientesComResumo() {
  /* Conta todos os pedidos de cada cliente: guarda por 1 minuto para o painel não refazer a cada atualização */
  if (cacheClientes.lista && Date.now() - cacheClientes.em < 60000) return cacheClientes.lista;
  cacheClientes = { em: Date.now(), lista: await calcularClientes() };
  return cacheClientes.lista;
}
async function calcularClientes() {
  const { aCobrar } = require('./servicos');
  const diasSumido = loja.obter().config.clientes?.reativacao?.dias || 30;
  const DIA = 86400000;
  const agora = Date.now();
  const { rows: clientes } = await db.query('SELECT telefone, nome, cpf, enderecos, criado_em, convenio, contato FROM clientes ORDER BY nome LIMIT 5000');
  const { rows: peds } = await db.query(
    `SELECT telefone, total, criado_em, dados->'itens' AS itens, dados->'ajusteValor' AS ajuste, dados->'ajustePedido' AS "ajustePedido" FROM pedidos
      WHERE telefone IS NOT NULL AND status <> 'cancelado' ORDER BY criado_em`);
  const porTel = {};
  for (const p of peds) (porTel[p.telefone] ||= []).push(p);
  return clientes.map((c) => {
    const lista = porTel[c.telefone] || [];
    /* Dinheiro final (07/12): o gasto é o que foi cobrado (o outro valor do pagamento, senão o total com o desconto ou
       acréscimo do pedido), não o total bruto. Igual ao valor pago das telas (Fomito.pedidos.valorPago). */
    const gasto = arred(lista.reduce((s, p) => s + Number(p.ajuste?.cobrado ?? aCobrar(p)), 0));
    const datas = lista.map((p) => new Date(p.criado_em).getTime());
    const primeiro = datas[0] || null;
    const ultimoTs = datas[datas.length - 1] || null;
    const diasSem = ultimoTs ? Math.floor((agora - ultimoTs) / DIA) : null;
    const intervalo = datas.length > 1 ? Math.round((ultimoTs - primeiro) / DIA / (datas.length - 1)) : null;
    const ultimos60 = datas.filter((t) => agora - t <= 60 * DIA).length;
    /* Produtos que ele mais pede */
    const contagem = {};
    for (const p of lista) for (const i of p.itens || []) contagem[i[5] || i[0]] = (contagem[i[5] || i[0]] || 0) + Number(i[1] || 1);
    const favoritos = Object.entries(contagem).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([nome, qtd]) => ({ nome, qtd }));
    const segmento = !lista.length ? 'sem'
      : diasSem >= diasSumido ? 'sumido'
      : primeiro && agora - primeiro <= 30 * DIA && lista.length <= 2 ? 'novo'
      : ultimos60 >= 3 ? 'fiel'
      : diasSem >= Math.round(diasSumido * 0.6) || (intervalo && diasSem > intervalo * 2 && lista.length >= 2) ? 'risco'
      : 'ativo';
    return {
      telefone: c.telefone, nome: c.nome, cpf: c.cpf || '', desde: desde(c.criado_em),
      convenio: c.convenio ? { ativo: !!c.convenio.ativo, empresa: c.convenio.empresa || '', limite: c.convenio.limite || 0, diaFechamento: c.convenio.diaFechamento || 1 } : null,
      pedidos: lista.length, gasto, ticket: lista.length ? arred(gasto / lista.length) : 0,
      ultimo: quando(ultimoTs), ultimoTs, primeiroTs: primeiro, diasSem, intervalo, ultimos60, favoritos, segmento,
      reativadoEm: c.contato?.reativadoEm || null,
      enderecos: c.enderecos.map(({ dispositivos, ...e }) => (e.numero ? e : { ...e, ...separarNumero(e.rua) })),
    };
  });
}

/** Números da Visão geral: hoje, ontem, o gráfico (hoje por hora, 7 e 30 dias), categorias e mais vendidos. */
const DIAS_CURTOS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const dataCurta = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
async function relatorio(cardapio) {
  const inicio = inicioDoDia(29); // o gráfico do mês volta 30 dias (hoje incluído)
  const { rows: pedidos } = await db.query(`SELECT dados, total, status, modo, criado_em FROM pedidos WHERE status <> 'cancelado' AND criado_em >= $1`, [inicio]);
  const { rows: comandas } = await db.query('SELECT dados, total, aberta, aberta_em, fechada_em FROM comandas WHERE (fechada_em >= $1 AND NOT (dados ? \'cancelada\')) OR aberta', [inicio]);
  const dia = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
  const hoje = inicioDoDia().getTime();
  const ontem = inicioDoDia(1).getTime();

  /* Faturamento = o que já foi vendido e pago (pedido concluído, mesa fechada), igual ao caixa.
     Antes entravam também pedidos ainda na cozinha ou na rua e mesas abertas, e a Visão geral
     não batia com o Caixa. O tempo de preparo continua contando todos, menos o que não passa pela cozinha
     (Lote 10: rodada e pedido semCozinha já nascem ou ficam prontos na hora e puxariam a média para zero). */
  const vendas = []; // { dia, valor, canal, itens: [{id, qtd, valor}] }
  for (const p of pedidos) {
    if (p.status !== 'concluido') {
      if (p.dados.prontoEm && !p.dados.semCozinha) vendas.push({ dia: dia(p.criado_em), valor: 0, canal: null, concluido: false, preparo: (p.dados.prontoEm - p.dados.criadoEm) / 60000, itens: [], soPreparo: true });
      continue;
    }
    /* Com desconto ou valor a mais no recebimento (item 20), vale o que foi cobrado, igual ao caixa */
    vendas.push({ dia: dia(p.dados.entregueEm || p.criado_em), hora: new Date(p.dados.entregueEm || p.criado_em).getHours(), valor: p.dados.ajusteValor?.cobrado ?? Number(p.total), canal: p.modo === 'entrega' ? 'entrega' : p.dados.origem === 'frente' ? 'frente' : 'retirada', concluido: true,
      preparo: p.dados.prontoEm && !p.dados.semCozinha ? (p.dados.prontoEm - p.dados.criadoEm) / 60000 : null,
      itens: p.dados.itens.map(([id, qtd, , , preco]) => ({ id, qtd, valor: (preco || 0) * qtd })) });
  }
  for (const c of comandas) {
    if (!c.aberta) vendas.push({ dia: dia(c.fechada_em), hora: new Date(c.fechada_em).getHours(), valor: c.dados.ajusteValor?.cobrado ?? Number(c.total), canal: 'local', concluido: true,
      preparo: null, itens: c.dados.rodadas.flatMap((r) => r.itens.map((i) => ({ id: i.id, qtd: i.qtd, valor: i.preco * i.qtd }))) });
    c.dados.rodadas.forEach((r) => { if (r.prontoEm && !r.semCozinha) vendas.push({ dia: dia(r.hora), valor: 0, canal: null, concluido: false, preparo: (r.prontoEm - r.hora) / 60000, itens: [], soPreparo: true }); });
  }

  const doDia = (d) => vendas.filter((v) => v.dia === d && !v.soPreparo);
  const numeros = (d) => {
    const lista = doDia(d);
    const faturamento = arred(lista.reduce((s, v) => s + v.valor, 0));
    const tempos = vendas.filter((v) => v.dia === d && v.preparo != null && v.preparo >= 0).map((v) => v.preparo);
    return {
      pedidos: lista.length, faturamento,
      ticket: lista.length ? arred(faturamento / lista.length) : 0,
      preparo: tempos.length ? Math.round(tempos.reduce((s, t) => s + t, 0) / tempos.length) : null,
    };
  };

  /* Gráfico de faturamento: um ponto por dia (7 ou 30 dias) ou por hora (hoje).
     Cada ponto leva o rótulo do eixo, o texto da bolinha (data/hora), o valor e quantas vendas. */
  const pontoDoDia = (i) => {
    const d = inicioDoDia(i);
    const lista = doDia(d.getTime());
    const nome = i === 0 ? 'Hoje' : i === 1 ? 'Ontem' : DIAS_CURTOS[d.getDay()];
    return { rotulo: i === 0 ? 'Hoje' : DIAS_CURTOS[d.getDay()], data: dataCurta(d), titulo: `${nome}, ${dataCurta(d)}`,
      valor: arred(lista.reduce((s, v) => s + v.valor, 0)), vendas: lista.length };
  };
  const dias = (n) => Array.from({ length: n }, (_, k) => pontoDoDia(n - 1 - k));
  const semana = dias(7);
  const mes = dias(30);
  /* Hoje por hora: da abertura (ou da 1ª venda, se veio antes) até a hora atual */
  const vendasHoje = doDia(hoje);
  const agoraH = new Date().getHours();
  const abreH = /^(\d{1,2}):/.test(cardapio.lanchonete?.abre || '') ? Number(cardapio.lanchonete.abre.split(':')[0]) : 0;
  const de = Math.min(abreH, agoraH, ...vendasHoje.map((v) => v.hora));
  const ate = Math.max(agoraH, de + 1);
  const porHora = [];
  for (let h = de; h <= ate; h++) {
    const lista = vendasHoje.filter((v) => v.hora === h);
    porHora.push({ rotulo: `${h}h`, data: `${h}h`, titulo: `Hoje, das ${h}h às ${h + 1}h`, valor: arred(lista.reduce((s, v) => s + v.valor, 0)), vendas: lista.length });
  }

  const itensHoje = doDia(hoje).flatMap((v) => v.itens);
  const porCategoria = {};
  const porProduto = {};
  for (const i of itensHoje) {
    const cat = cardapio.produtos.find((p) => p.id === i.id)?.cat || 'outros';
    porCategoria[cat] = (porCategoria[cat] || 0) + i.valor;
    porProduto[i.id] = (porProduto[i.id] || 0) + i.qtd;
  }
  const totalCat = Object.values(porCategoria).reduce((s, v) => s + v, 0);
  const categorias = cardapio.categorias.map((c) => [c.nome, totalCat ? Math.round((porCategoria[c.id] || 0) * 100 / totalCat) : 0]);
  /* Entrega, retirada/balcão (pedido) e mesa (comanda): antes a retirada contava como "No local".
     Etapa 3 (decisão do dono): a venda da Frente de caixa é um canal próprio, fora da Retirada */
  const canais = doDia(hoje).reduce((s, v) => { if (v.canal) s[v.canal] += v.valor; return s; }, { entrega: 0, retirada: 0, local: 0, frente: 0 });
  const somaCanais = canais.entrega + canais.retirada + canais.local + canais.frente;

  return {
    hoje: numeros(hoje), ontem: numeros(ontem), semana, grafico: { hoje: porHora, semana, mes }, categorias,
    entrega: somaCanais ? Math.round(canais.entrega * 100 / somaCanais) : 0,
    local: somaCanais ? Math.round(canais.local * 100 / somaCanais) : 0,
    retirada: somaCanais ? Math.round(canais.retirada * 100 / somaCanais) : 0,
    frente: somaCanais ? Math.round(canais.frente * 100 / somaCanais) : 0,
    maisVendidos: Object.entries(porProduto).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, qtd]) => [Number(id), qtd]),
  };
}

/* "Os mais pedidos" do cardápio: os 5 produtos mais vendidos nos últimos 30 dias
   (entrega, balcão e mesas). Recalcula a cada 5 minutos. */
let cacheMaisPedidos = { em: 0, ids: [] };
async function maisPedidos() {
  if (Date.now() - cacheMaisPedidos.em < 5 * 60 * 1000) return cacheMaisPedidos.ids;
  const { rows } = await db.query(`
    SELECT (item->>0)::int AS id, sum((item->>1)::int) AS qtd
      FROM pedidos, jsonb_array_elements(dados->'itens') AS item
     WHERE status <> 'cancelado' AND criado_em > now() - interval '30 days'
     GROUP BY 1
    UNION ALL
    SELECT (item->>'id')::int, sum((item->>'qtd')::int)
      FROM comandas, jsonb_array_elements(dados->'rodadas') AS rodada, jsonb_array_elements(rodada->'itens') AS item
     WHERE aberta_em > now() - interval '30 days'
     GROUP BY 1`);
  const soma = {};
  rows.forEach((x) => { soma[x.id] = (soma[x.id] || 0) + Number(x.qtd); });
  cacheMaisPedidos = { em: Date.now(), ids: Object.entries(soma).sort((a, b) => b[1] - a[1]).map(([id]) => Number(id)) };
  return cacheMaisPedidos.ids;
}

/* Lote 3A: versão publicada (commit do Render ou a do package.json), resumida e sem revelar o commit.
   Quando muda com a tela aberta, a faixa do topo oferece "Atualizar". */
const SISTEMA = require('crypto').createHash('sha256')
  .update(String(process.env.RENDER_GIT_COMMIT || require('../package.json').version)).digest('hex').slice(0, 10);

async function estado(req, res) {
  /* O cardápio do cliente (?tela=cliente) recebe sempre a visão de CLIENTE, mesmo com a equipe logada
     no mesmo navegador (ajuste 81): antes, quem estava no painel via em "Meus pedidos" os pedidos da loja toda. */
  const u = req.query.tela === 'cliente' ? null : req.usuario;
  const atual = loja.obter();
  /* Etapa 4: a sessão leva o perfil, as permissões efetivas e o teto (as telas do lote 5 usam). Vêm do banco a cada
     chamada (lerSessao): o administrador muda a permissão e o painel recebe a nova no próximo /estado, sem novo login. */
  const r = { sessao: u ? { nome: u.nome, usuario: u.usuario, perfil: u.perfil, perfilNome: u.perfilNome || null, permissoes: u.permissoes || [], teto: u.teto ?? null } : null, versao: atual.versao, agora: Date.now(), sistema: SISTEMA };
  /* Cliente do cardápio identificado (vale também se a equipe está logada no mesmo navegador) */
  r.cliente = req.cliente ? clienteParaTela(req.cliente, req.cliente.expiraEm) : null;

  if (String(req.query.v) !== String(atual.versao)) {
    r.config = permissoes.pode(u, 'tela.configuracoes') ? { ...atual.config, estoque: { ...(atual.config.estoque || {}), ligado: loja.estoqueLigado() } } : loja.configPublica(atual.config, { cliente: !u });
    /* A ficha técnica fica só com o administrador. O cliente (cardápio online e QR da mesa) não recebe os itens
       "Somente na loja" (Etapa 3); a equipe (garçom, atendente, motoboy) recebe todos. */
    r.cardapio = permissoes.pode(u, 'tela.cardapio') ? atual.cardapio : u ? loja.cardapioPublico() : loja.cardapioDoCliente();
    /* Etapa 5 · lote 8: as formas do cadastro, com os canais (as telas listam por elas: Fomito.formasDoCanal). Sem taxa,
       prazo nem caixas (paraTelas). Junção com a Etapa 4: a equipe recebe todas (cobra nas telas dela e lê o nome das
       desligadas no histórico); o cliente, só as ligadas do cardápio online, que é onde ele escolhe a forma. */
    const telas = await require('./formas').paraTelas();
    r.formas = u ? telas : telas.filter((f) => f.ativa && f.tipo !== 'convenio' && f.canais.includes('online'));
  }
  r.maisPedidos = await maisPedidos();
  /* Revisão da Etapa 3: o cliente não recebe os itens "Somente na loja" também na lista dos mais pedidos */
  if (!u) {
    const soLoja = new Set(atual.cardapio.produtos.filter((p) => p.online === false).map((p) => p.id));
    if (soLoja.size) r.maisPedidos = r.maisPedidos.filter((id) => !soLoja.has(id));
  }
  r.loja = loja.funcionamento(); // aberto agora? (horário + "Recebendo pedidos")

  // Mesa do QR Code (?m=código). Vale também para a equipe testar o cardápio como cliente.
  const mesaQR = await loja.mesaDoCodigo(String(req.query.m || ''));
  r.mesaQR = mesaQR;
  if (!u) {
    // Cliente: os pedidos deste aparelho e a comanda da mesa do QR Code
    const disp = dispositivoDe(req);
    /* Quem entrou (sessão de 30 min, ajustes 66 e 77): os pedidos vêm SÓ da CONTA dele (pelo celular),
       iguais em qualquer aparelho ou navegador. Sem entrar, aparece só o que ainda está em andamento
       e foi feito neste aparelho nas últimas 12 horas (ex.: a entrega a caminho depois que a sessão venceu). */
    const tel = req.cliente?.telefone || null;
    /* Cadastro com código (07/12, decisão do dono; item 24): a conta vê só o que foi feito a partir de clientes.conta_desde.
       Vazio = o histórico todo (1º acesso por código de um cadastro que a loja criou). Vale para os pedidos, as mesas pagas
       e as avaliações (src/avaliacoes.js, daConta): pedido antigo do mesmo celular (ex.: no balcão) não aparece na conta nova. */
    const desde = tel ? req.cliente.conta_desde || null : null;
    r.pedidos = [];
    r.comandas = { abertas: [], fechadas: [] };
    if (disp || tel) {
      const { rows } = tel
        ? await db.query(`SELECT * FROM pedidos WHERE telefone = $1 AND criado_em > now() - interval '90 days' AND ($2::timestamptz IS NULL OR criado_em >= $2)
                           ORDER BY criado_em DESC LIMIT 40`, [tel, desde])
        : await db.query(`SELECT * FROM pedidos WHERE dispositivo = $1 AND status NOT IN ('concluido', 'cancelado') AND criado_em > now() - interval '12 hours' ORDER BY criado_em DESC LIMIT 10`, [disp]);
      r.pedidos = rows.map(pedidoParaCliente);
      /* A avaliação de cada pedido (ajuste 74): mostra as estrelas ou o botão "Avaliar" */
      const notas = await avaliacoes.dosPedidos(r.pedidos.map((p) => p.num));
      r.pedidos.forEach((p) => { p.avaliacao = notas[p.num] || null; });
    }
    /* Mesa ABERTA fica no aparelho que está na mesa (o deste aparelho e a do QR lido). Depois de paga, vai para a conta. */
    const { rows: abertas } = await db.query(`SELECT * FROM comandas WHERE aberta AND ((dados->'dispositivos') ? $1 OR mesa = $2)`, [disp || '-', mesaQR || 0]);
    /* Mesas já pagas: só com a conta, aquelas em que a pessoa pediu com o celular dela (iguais em qualquer aparelho) */
    const { rows: fechadas } = tel
      ? await db.query(`SELECT * FROM comandas WHERE NOT aberta AND NOT (dados ? 'cancelada') AND dados->'rodadas' @> jsonb_build_array(jsonb_build_object('telefone', $1::text)) AND fechada_em > now() - interval '90 days'
                           AND ($2::timestamptz IS NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements(dados->'rodadas') rd
                                 WHERE rd->>'telefone' = $1 AND (rd->>'hora')::numeric >= extract(epoch FROM $2::timestamptz) * 1000))
                         ORDER BY fechada_em DESC LIMIT 20`, [tel, desde])
      : { rows: [] };
    /* A comanda da mesa do QR que este celular ainda não faz parte: só o aviso de que ela existe
       (sem itens, valores nem palavra-chave). Para pedir nela, a pessoa digita a palavra-chave. */
    const daMesa = (linha) => ((linha.dados.dispositivos || []).includes(disp)
      ? comandaDaLinha(linha)
      : {
        mesa: linha.mesa, abertaEm: linha.dados.abertaEm, trancada: true, nome: String(linha.dados.nome || '').split(' ')[0], rodadas: [],
        /* O resumo do cartão "Sua comanda" (sem itens nem palavra): os pedidos só aparecem depois da palavra-chave */
        resumo: {
          pedidos: linha.dados.rodadas.length,
          itens: linha.dados.rodadas.reduce((s, r) => s + r.itens.reduce((t, i) => t + i.qtd, 0), 0),
          total: Number(linha.total), ultimo: linha.dados.rodadas.at(-1)?.status || 'recebido', pediuConta: !!linha.dados.pediuConta,
        },
      });
    r.comandas = { abertas: abertas.map(daMesa), fechadas: fechadas.map((linha) => {
      /* Marca as rodadas que a pessoa pediu (o celular não vai para a tela): é o que ela avalia */
      const f = comandaDaLinha(linha);
      f.rodadas.forEach((rd, i) => { const d = linha.dados.rodadas[i]; rd.minha = d?.telefone === tel && avaliacoes.daConta(d.hora, desde); });
      return f;
    }) };
    /* A avaliação de cada mesa paga (a parte de quem entrou) */
    const notasMesas = await avaliacoes.dasComandas(r.comandas.fechadas.map((f) => f.numero), tel);
    r.comandas.fechadas.forEach((f) => { f.avaliacao = notasMesas[f.numero] || null; });
    return res.json(r);
  }

  if (u.perfil === 'garcom') {
    r.comandas = await comandasDoDia(u);
    r.caixa = await caixaResumido(u.nome);
    return res.json(r);
  }

  if (u.perfil === 'motoboy') {
    const { rows } = await db.query(`SELECT * FROM pedidos WHERE modo = 'entrega' AND ${ENTREGAS_DO_DIA} ORDER BY criado_em DESC LIMIT 300`, [await comecoDoTurno()]);
    r.pedidos = rows.map(pedidoParaTela).map((p) => semCaixaDoEstorno(p, new Set())); // motoboy: nenhum caixa da loja
    r.caixa = await caixaResumido(u.nome);
    return res.json(r);
  }

  // Administrador: tudo. Atendente: pelas permissões do perfil (Etapa 4).
  /* Revisão de segurança do lote 2: cada parte vai só para quem tem uma tela que a usa (o atendente migrado tem todas).
     Sem a permissão, a parte vem vazia (a tela não quebra) e a consulta nem é feita. */
  const ve = (...chaves) => permissoes.podeAlguma(u, chaves);
  /* Perfil Cozinha (07/12, PLANO seção 26): sem "Ver valores dos pedidos", os pedidos e as comandas vão só com os itens,
     as observações e o tempo; sem o caixa do dia nem os clientes (Pedidos e Comandas não os usam sem os valores) */
  const valores = permissoes.veValores(u);
  const desde = await comecoDoTurno();
  const todos = mov.todosOsCaixas(u);
  if (ve('tela.pedidos', 'tela.frente', 'tela.comandas')) {
    /* Andando + encerrados no dia (concluídos e cancelados, que ficam em Concluídos com a tag vermelha).
       O mais recente primeiro pela hora em que foi ENCERRADO, para nenhum concluído ficar de fora do limite. */
    const { rows: pedidos } = await db.query(`SELECT * FROM pedidos WHERE ${PEDIDOS_DO_DIA} ORDER BY GREATEST(criado_em, ${ENCERRADO_EM}) DESC LIMIT 400`, [desde]);
    /* Atendente: só os caixas liberados para ele aparecem no estorno do pedido (terceira revisão) */
    const vistos = todos ? null : new Set((await db.query('SELECT id FROM caixa_contas WHERE atendente')).rows.map((k) => Number(k.id)));
    r.pedidos = pedidos.map(pedidoParaTela).map((p) => (vistos ? semCaixaDoEstorno(p, vistos) : p));
    if (!valores) r.pedidos = r.pedidos.map(permissoes.pedidoSemValores);
  } else r.pedidos = [];
  r.comandas = ve('tela.comandas', 'tela.frente') ? await comandasDoDia(u, desde) : { abertas: [], fechadas: [], canceladas: [] };
  if (!valores) r.comandas = permissoes.comandasSemValores(r.comandas);
  const { rows: aberto } = await db.query('SELECT id, dados FROM caixas WHERE aberto');
  /* Fase C: os 30 fechamentos completos não vão mais a cada 3 s (P5): nenhuma tela os usa.
     P6: a lista de pagamentos do turno também não vai mais. Vai só o resumo das vendas, quantos pagamentos o dia tem
     e a versão da lista (cx.resumo); "Pagamentos do dia" pede a lista (GET /api/caixa/pagamentos) quando está aberto.
     O resto do turno vai como antes (no turno antigo, inclusive motoboys e garcons, que a tela usa nos dias antigos). */
  const t = aberto[0] || null;
  let abertoTela = null;
  if (t) {
    const { movimentos: _m, ...dados } = t.dados;
    abertoTela = { ...dados, id: t.id, resumo: pagamentos.resumoDoTurno(await pagamentos.listaDoTurno(db, t)) };
  }
  /* Sem "Ver saldos" (PLANO, seção 23): o resumo do turno só com as quantidades, e o turno sem o fundo e as bolsas em R$ */
  if (abertoTela && req.semSaldos) {
    const { fundo: _f, motoboys: _mb, garcons: _g, resumo, ...resto } = abertoTela;
    abertoTela = permissoes.esconderSaldos({ ...resto, resumo: permissoes.resumoSemValores(resumo) });
  }
  /* Sem valores (Cozinha): só o que diz se o caixa está aberto e de que dia (aceitar pedido pede o caixa de hoje) */
  if (abertoTela && !valores) abertoTela = { id: abertoTela.id, abertoEm: abertoTela.abertoEm, dia: abertoTela.dia, ...(abertoTela.dias ? { dias: abertoTela.dias } : {}) };
  r.caixa = { aberto: abertoTela, turno: turno.situacao(t?.dados || null) };
  /* Os caixas do dia e onde o pagamento entra: só para quem tem uma tela que recebe ou mexe no caixa */
  if (ve('tela.frente', 'tela.caixas', 'tela.movimentacoes', 'tela.fechamentos', 'tela.convenios') || (valores && ve('tela.pedidos', 'tela.comandas'))) {
    /* Caixa novo (fase 2): gaveta (abriu com, entrou, saiu, deveria ter), bolsas, Pix e cartão do dia e as últimas movimentações */
    const diasDoTurno = aberto[0] ? (aberto[0].dados.dias?.length ? aberto[0].dados.dias : [aberto[0].dados.dia]) : [diaCalendario()];
    r.caixa.novo = await ponte.resumoDoDia(db, { dias: diasDoTurno, atendente: !todos });
    /* Sem "Ver saldos": abre e fecha às cegas */
    if (req.semSaldos) r.caixa.novo = permissoes.semSaldosNoResumo(r.caixa.novo);
    /* Caixas abertos que recebem: balcão, venda rápida, convênio e mesa fechada pelo painel escolhem onde entra */
    r.caixa.receber = await ponte.caixasParaReceber();
  } else {
    r.caixa.novo = { caixas: [] };
    r.caixa.receber = [];
  }
  /* Clientes (com CPF e endereços): só com uma tela que usa o cadastro */
  r.clientes = ve('tela.clientes', 'tela.frente') || (valores && ve('tela.pedidos')) ? await clientesComResumo() : [];
  /* A equipe (nomes e logins): é o efeito de "Ver a equipe" (tela.equipe) */
  /* Revisão final (lote 6b): com Configurações (e sem "Ver a equipe"), só o nome e o tipo, para escolher "quem usa" cada caixa */
  /* Segurança final (07/12): os logins só para o administrador. Quem só tem "Ver a equipe" vê o nome e o tipo, como quem tem
     Configurações: a lista de logins facilitava travar o administrador de propósito com senhas erradas */
  r.usuarios = u?.perfil === 'admin' ? (await db.query("SELECT nome, usuario, perfil FROM usuarios ORDER BY perfil = 'admin' DESC, nome")).rows
    : ve('tela.equipe', 'tela.configuracoes') ? (await db.query("SELECT nome, perfil FROM usuarios ORDER BY perfil = 'admin' DESC, nome")).rows : [];
  r.mesas = ve('tela.comandas', 'tela.frente') ? await loja.mesas() : [];
  /* Revisão do perfil Cozinha: sem os valores, as mesas vão sem o código do QR (a grade usa só o número). Com o código, a
     pessoa abriria o cardápio da mesa (?tela=cliente&m=código) e veria o total da comanda */
  if (!valores) r.mesas = r.mesas.map(({ numero }) => ({ numero }));
  /* sem o módulo (Produção): nada de estoque nas telas; itens do estoque: avisos de estoque baixo, venda rápida e a página Estoque */
  r.estoque = loja.estoqueLigado() && ve('tela.estoque') ? await estoque.listarItens() : [];
  if (permissoes.pode(u, 'tela.visao_geral')) r.relatorio = await relatorio(atual.cardapio);
  res.json(r);
}

const limparCacheClientes = () => { cacheClientes.em = 0; };
/** Quando a lista de clientes do painel foi refeita pela última vez (0: ainda não, ou já marcada para refazer) */
const recargaClientesEm = () => cacheClientes.em;
/* PEDIDOS_DO_DIA e comecoDoTurno: também a notinha de quem não vê valores (servicos.pedidoParaImpressao, só os pedidos do quadro) */
module.exports = { limparCacheClientes, recargaClientesEm, estado, PEDIDOS_DO_DIA, comecoDoTurno };
