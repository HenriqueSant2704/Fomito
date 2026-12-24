// Pedidos, comandas das mesas e caixa: tudo que muda dados importantes passa por aqui,
// sempre numa transação, para dois aparelhos ao mesmo tempo não baterem um no outro.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const db = require('./db');
const loja = require('./loja');
const whatsapp = require('./whatsapp');
const push = require('./push'); // notificações push (11/12): andamento do pedido ao cliente e avisos da equipe
const { erro, falhar, arred, numero, texto, soDigitos, formatarTelefone, separarNumero, contador, mascararCelulares } = require('./util');
const { montarItens, itemDoPedido, manterPrecosDoPedido, somaItens, resumoCaixa, conferirPagamento, conferirAjuste, ajusteDoMovimento, SO_ADMIN_AJUSTA, MAX_A_MAIS,
  opcoesEscolha, vaiParaCozinha, formasDaFrente, servicoDaMesa, valorDoServico, podeAjustar, conferirTeto, semTetoDe, limiteDe } = require('./regras');
const turno = require('./turno');
const { montarComprovante } = require('./comprovante-convenio');
const { situacaoFechamento } = require('./convenio-fechamento'); // "Fechamento chegou" na lista de convênios (07/12/2026)
const estoque = require('./estoque');
/* Caixa novo (fase 2): o dinheiro mora em src/caixa/. O caixa do dia daqui vira o TURNO (abre e fecha o dia). */
const ponte = require('./caixa/ponte');
const mov = require('./caixa/movimentos');
const cega = require('./caixa/contagem-cega'); // abrir e fechar às cegas: recontar até 3 vezes (PLANO, seção 23)
/** Conta às cegas quem não tem "Ver saldos" (sem usuário: o servidor e os testes, como sempre) */
const contaAsCegas = (usuario) => !!usuario && !require('./permissoes').pode(usuario, 'caixa.saldos');
const sessoes = require('./caixa/sessoes');
const categorias = require('./caixa/categorias'); // categoria do sistema "estorno" (devolução de pedido pago num caixa já fechado)
const formasPag = require('./formas'); // Etapa 5 · lote 2: o cadastro das formas de pagamento
const taxas = require('./caixa/taxas'); // receber juntas (07/12): a taxa de uma passada repartida entre as contas
const servicoMesa = require('./servico'); // Etapa 5 · lote 6: o serviço da mesa
const receber = require('../public/compartilhado/js/caixas-receber.js'); // caixa padrão da devolução (a mesma regra de quem recebe)
/* Fase C: os pagamentos do turno marcado vêm do caixa novo (adaptador); os do turno antigo, do JSON */
const pagamentos = require('./caixa/pagamentos');
const { turnoNovo } = pagamentos;
const { reais: emReais, periodo: periodoCaixa, FUSO } = require('./caixa/dinheiro');

const mesaTexto = (n) => `Mesa ${String(n).padStart(2, '0')}`;

/* ==========================================================================
   Formatos que as telas usam
   ========================================================================== */
const pedidoDaLinha = (r) => ({ ...r.dados, num: r.num, status: r.status, total: Number(r.total) });

function comandaDaLinha(r, { equipe = false, usuario = null } = {}) {
  /* pagamentosConvenio e turnoConvenio (fase C): a parte do convênio ligada ao turno, só para o servidor.
     recebendo (Etapa 3, "em recebimento no caixa"): só para a equipe, e só enquanto vale (o garçom desativa "Fechar conta") */
  const { dispositivos, telefone, erros, equipeLiberada, pagamentosConvenio: _pc, turnoConvenio: _tc, correcoes, recebendo: _rc, recebidoJunto, ...dados } = r.dados;
  /* Recebida junto com outras contas (07/12): só para a equipe, sem a chave de envio nem o conteúdo */
  if (equipe && recebidoJunto) { const { chave: _k, hash: _h, ...j } = recebidoJunto; dados.recebidoJunto = j; }
  const recebendo = equipe ? recebendoValido(r.dados) : null;
  /* Lote 9b (revisão): o celular do cliente não recebe quem incluiu ou retirou o serviço nem a divisão por garçom */
  if (!equipe) {
    delete dados.servicoPor;
    if (dados.servicoMesa) dados.servicoMesa = { aplicado: dados.servicoMesa.aplicado };
    /* 07/12 (revisão final de telas): da correção do valor da mesa vai só a conta, como no pedido (estado.js, pedidoParaCliente);
       o motivo interno, quem corrigiu e o histórico ficam com a equipe */
    delete dados.ajusteValorHistorico;
    if (dados.ajusteValor) dados.ajusteValor = { total: dados.ajusteValor.total, cobrado: dados.ajusteValor.cobrado, diferenca: dados.ajusteValor.diferenca };
    /* Itens tirados da conta e mesa liberada: o cliente vê o que saiu, sem quem tirou nem o motivo interno */
    if (dados.cancelamentos) dados.cancelamentos = dados.cancelamentos.map(({ em, item, itens }) => ({ em, ...(item ? { item } : {}), ...(itens ? { itens } : {}) }));
    if (dados.cancelada) dados.cancelada = { em: dados.cancelada.em };
    /* Parte paga antes (18/12): o cliente vê só a forma e o valor */
    if (dados.parteAntes) dados.parteAntes = { pagamentos: (dados.parteAntes.pagamentos || []).map(({ forma, valor }) => ({ forma, valor })) };
  }
  if (recebendo) dados.recebendo = { por: recebendo.por, quem: recebendo.quem, ate: recebendo.ate };
  /* Comanda aberta pelo cliente: garçom e atendente só veem a palavra-chave depois de digitá-la (o administrador vê sempre) */
  if (usuario && precisaPalavraEquipe(r.dados, usuario)) { delete dados.palavra; dados.palavraTrancada = true; }
  /* O celular de quem pediu pelo QR fica só no servidor (para o WhatsApp), não vai para as telas; a chave de envio (Lote 3C) também */
  /* Lote 10b (revisão final): fora da equipe, a rodada vai sem o login e o perfil de quem lançou (serviço por garçom) */
  const rodadas = (dados.rodadas || []).map(({ telefone: _t, chave: _k, ...rd }) => { if (!equipe) { delete rd.login; delete rd.perfil; } return rd; });
  /* O celular que o garçom anotou ao abrir a comanda só aparece para a equipe (painel e garçom), nunca no celular do cliente */
  /* As correções do caixa na comanda (quem corrigiu e o motivo) também são só da equipe */
  /* Etapa 5 · lote 6: na conta aberta, o serviço de agora (só com o serviço ligado na loja), para as telas */
  const servicoConta = r.aberta && servicoMesa.config().ativo ? servicoDaMesa(r) : null;
  return { ...dados, ...(equipe && telefone ? { telefone } : {}), ...(equipe && correcoes ? { correcoes } : {}), ...(servicoConta ? { servicoConta } : {}), rodadas, mesa: r.mesa, numero: r.numero || undefined, total: Number(r.total) };
}
const comandaDaEquipe = (r, usuario = null) => comandaDaLinha(r, { equipe: true, usuario });

/* Quem abriu a comanda: o cliente pelo QR ('qr') ou a equipe ('equipe'). As antigas olham o 1º pedido. */
const abertaPeloCliente = (d) => (d.abertaPor ? d.abertaPor === 'qr' : d.rodadas?.[0]?.por === 'qr');
/** Garçom e atendente precisam da palavra-chave para lançar numa comanda que o CLIENTE abriu,
    até digitá-la uma vez (ou trocá-la). Se foi a equipe que abriu, já sabem. O administrador nunca precisa. */
const precisaPalavraEquipe = (d, usuario) => ['garcom', 'atendente'].includes(usuario?.perfil)
  && abertaPeloCliente(d) && !(d.equipeLiberada || []).includes(usuario.usuario);

/* ==========================================================================
   CAIXA
   ========================================================================== */
async function caixaAberto(c, travar = false) {
  const { rows } = await c.query(`SELECT id, dados FROM caixas WHERE aberto ${travar ? 'FOR UPDATE' : ''}`);
  return rows[0] || null;
}

/**
 * Coloca um movimento no caixa aberto (dentro de uma transação que já travou o caixa).
 * Fase 2: o mesmo pagamento entra no caixa novo, no caixa certo (gaveta, bolsa, banco ou maquininha),
 * na mesma transação: ou grava os dois, ou nenhum.
 * Fase C (P4): no turno marcado o caixa novo é a única fonte e o JSON do turno não é mais gravado.
 */
async function registrar(c, caixa, movimento) {
  const agora = Date.now();
  const novo = { id: idNovo(caixa, agora), hora: agora, ...movimento };
  /* Primeiro o caixa novo: ele confere o caixa escolhido e anota nele (novo.caixa e novo.caixaNome) */
  await ponte.espelhar(c, caixa, novo);
  anotar(caixa, novo);
  await gravarTurno(c, caixa);
  if (!usaJson(caixa) && novo.forma === 'convenio') await guardarConvenio(c, caixa, [novo]);
  return novo;
}
/** Reais (da tela) → centavos (do caixa novo) */
const cent = ponte.cent;

/* ---------- Fase C: de onde vêm os pagamentos do turno ----------
   Turno marcado (pagamentos.turnoNovo): o servidor lê do caixa novo pelo adaptador (src/caixa/pagamentos.js),
   no mesmo formato do JSON, e não grava mais caixas.dados.movimentos. Turno antigo: continua lendo e gravando o JSON. */

/** O JSON do turno ainda é gravado? Só no turno antigo (sem a marca) */
const usaJson = (caixa) => !turnoNovo(caixa);

/* Id do pagamento: m<hora>-<n>, o detalhes.ref do caixa novo. No turno antigo n é a posição no JSON; no marcado,
   sem a lista, um contador do servidor desempata os pagamentos do mesmo milissegundo (o adaptador ordena por hora e por n).
   No marcado o n também leva 3 dígitos aleatórios no fim (contador × 1000 + sorteio): mantém a ordem dentro do servidor
   e torna quase impossível repetir o id entre dois servidores no mesmo milissegundo (ex.: sobreposição num deploy).
   Se repetir mesmo assim, ponte.espelhar recusa com erro em vez de descartar o pagamento. */
let sequencia = 0;
const idNovo = (caixa, agora) => `m${agora}-${usaJson(caixa) ? caixa.dados.movimentos.length : sequencia++ * 1000 + crypto.randomInt(1000)}`;

/**
 * Lacuna 6 (turno marcado): a venda paga com convênio não entra em caixa nenhum. Ela fica guardada, com o id do turno,
 * no pedido (dados.pagamentoConvenio) ou na comanda (dados.pagamentosConvenio, uma parte por pagamento), de onde o adaptador a lê.
 * A redivisão regrava as partes da comanda ela mesma (redividirComanda).
 */
async function guardarConvenio(c, caixa, lista) {
  const turnoId = String(caixa.id);
  const comComanda = lista.filter((m) => m.comanda != null);
  for (const m of lista.filter((x) => x.comanda == null && x.pedido != null)) {
    await c.query("UPDATE pedidos SET dados = dados || jsonb_build_object('pagamentoConvenio', $2::jsonb) WHERE num = $1", [Number(m.pedido), { turno: turnoId, ...m }]);
  }
  for (const numero of new Set(comComanda.map((m) => m.comanda))) {
    const partes = comComanda.filter((m) => m.comanda === numero).map((m) => ({ turno: turnoId, ...m }));
    await c.query(`UPDATE comandas SET dados = dados || jsonb_build_object('turnoConvenio', $2::text,
      'pagamentosConvenio', COALESCE(dados->'pagamentosConvenio', '[]'::jsonb) || $3::jsonb) WHERE numero = $1`, [Number(numero), turnoId, JSON.stringify(partes)]);
  }
}

/** Os pagamentos do turno, no formato do JSON */
const pagamentosDoTurno = (c, caixa) => pagamentos.listaDoTurno(c, caixa);

/** Um pagamento do turno pelo id (ou undefined). Turno marcado: uma cópia remontada; turno antigo: o próprio item do JSON. */
const pagamentoDoTurno = async (c, caixa, id) => (turnoNovo(caixa)
  ? (await pagamentos.porRef(c, caixa.id, id)) || undefined
  : caixa.dados.movimentos.find((x) => x.id === id));

/** Turno antigo: anota no JSON o pagamento novo (push) ou mudado (troca pelo id; m já é o item do JSON). Turno marcado: nada. */
function anotar(caixa, m) {
  if (!usaJson(caixa)) return;
  const lista = caixa.dados.movimentos;
  const i = lista.findIndex((x) => x.id === m.id);
  if (i < 0) lista.push(m); else lista[i] = m;
}
/** Grava o JSON do turno, quando ele ainda é usado */
const gravarTurno = async (c, caixa) => { if (usaJson(caixa)) await c.query('UPDATE caixas SET dados = $2 WHERE id = $1', [caixa.id, caixa.dados]); };

const CAIXA_FECHADO = 'O caixa ainda não foi aberto. Abra o caixa no painel (Caixa › Caixas) para aceitar e movimentar os pedidos.';

/**
 * Regra do caixa para a equipe mexer nos pedidos (ajuste 61):
 *   • sem caixa aberto, ninguém da loja aceita, prepara, serve nem despacha (o cliente continua pedindo);
 *   • doDia: para COMEÇAR algo novo (aceitar, lançar, sair para entrega), o caixa precisa ser de hoje.
 *     Caixa de um dia anterior que não foi fechado bloqueia até fechar ou juntar com o de hoje.
 *     O que já estava em andamento (marcar pronto, servir, receber a entrega, fechar a conta) continua,
 *     para dar para terminar e fechar o caixa antigo.
 * Trava o caixa (FOR UPDATE) na mesma ordem de sempre: caixa primeiro, depois o pedido ou a comanda.
 */
async function exigirCaixa(c, { doDia = false, travar = true } = {}) {
  const caixa = await caixaAberto(c, travar);
  if (!caixa) falhar(409, CAIXA_FECHADO);
  if (doDia) {
    const s = turno.situacao(caixa.dados);
    if (s.caixa === 'atrasado') falhar(409, turno.mensagemAtrasado(s));
  }
  return caixa;
}

/**
 * Abre um ou mais caixas (cada um com a sua contagem). Caixas do restaurante (01/12):
 *   caixas: [{ id, contado, motivo, troco: { de, valor } }] (valores em REAIS, como as outras telas)
 *     contado = o dinheiro que tem nele agora; não bateu com o que deveria ter: motivo obrigatório.
 *     troco   = dinheiro que vem de outro caixa na hora (ex.: do Cofre para o caixa do motoboy).
 * O dia da loja (turno) abre sozinho com o primeiro caixa. Com o dia já aberto, o caixa entra nele.
 * usuario: o atendente só abre os caixas marcados para ele.
 */
async function abrirCaixas({ caixas } = {}, por, usuario = null) {
  if (!Array.isArray(caixas) || !caixas.length) falhar(400, 'Escolha os caixas que vão abrir.');
  if (caixas.length > 50) falhar(400, 'Caixas demais de uma vez.');
  const itens = caixas.map((x) => {
    const id = Number(x.id);
    const contado = numero(x.contado);
    if (!Number.isSafeInteger(id)) falhar(400, 'Caixa inválido.');
    if (!(contado >= 0)) falhar(400, 'Informe o valor em cada caixa (pode ser R$ 0,00).');
    const troco = x.troco && numero(x.troco.valor) > 0 ? { de: Number(x.troco.de) || null, valor: cent(x.troco.valor) } : null;
    return { id, contado: cent(contado), motivo: texto(x.motivo, 200), troco };
  });
  if (new Set(itens.map((x) => x.id)).size !== itens.length) falhar(400, 'Um caixa apareceu duas vezes.');
  const cego = contaAsCegas(usuario);
  const feito = await db.tx(async (c) => {
    let caixa = await caixaAberto(c, true);
    /* Às cegas: confere e registra a contagem de cada caixa ANTES de abrir qualquer um (e antes de abrir o dia).
       Alguma não bateu: grava só as tentativas e devolve; o erro sai depois do commit (o registro fica). */
    const contagens = {};
    if (cego) {
      const falhas = [];
      for (const x of [...itens].sort((a, b) => a.id - b.id)) {
        const conta = await mov.travarCaixa(c, x.id);
        mov.podeVer(usuario, conta);
        if (!conta.controla_sessao || await sessoes.aberta(c, conta.id)) continue; // o passo de abrir dá a mensagem certa
        const esperado = await mov.saldoDinheiro(c, conta.id);
        const r = await cega.conferir(c, 'abertura', { caixa: conta.id, nome: conta.nome, contado: x.contado, bate: x.contado === esperado, motivo: x.motivo, por });
        if (r.aceita) contagens[conta.id] = r.contagens; else falhas.push(r);
      }
      if (falhas.length) return { falhas };
    }
    let novoDia = false;
    if (!caixa) {
      const dia = turno.diaDaLoja();
      /* Fase C: o turno novo nasce marcado (pagamentos.turnoNovo); o que já estava aberto continua no caminho antigo.
         Marcado, ele guarda só o turno: sem movimentos, motoboys e garcons (os pagamentos e as bolsas moram no caixa novo). */
      const dados = { abertoEm: Date.now(), por, fundo: 0, dia, dias: [dia], contabilidade: 'nova' };
      const { rows: [linha] } = await c.query('INSERT INTO caixas (dados) VALUES ($1) RETURNING id', [dados]);
      caixa = { id: linha.id, dados };
      novoDia = true;
    }
    const dia = ponte.diaDoTurno(caixa);
    const abertos = [];
    /* Na ordem do id: dois aparelhos abrindo ao mesmo tempo travam os caixas na mesma ordem */
    for (const x of [...itens].sort((a, b) => a.id - b.id)) {
      const { rows: [k] } = await c.query('SELECT id FROM caixa_contas WHERE id = $1', [x.id]);
      if (!k) falhar(404, 'Caixa não encontrado.');
      const conta = await mov.travarCaixa(c, x.id);
      mov.podeVer(usuario || { perfil: 'admin' }, conta);
      if (!conta.controla_sessao) falhar(409, `${conta.nome} fica sempre aberto: não é necessário abri-lo.`);
      const s = await ponte.abrirSessao(c, conta, { contado: x.contado, motivo: x.motivo, por, dia, turno: caixa.id, troco: x.troco });
      if (contagens[conta.id]) await sessoes.atualizarDados(c, conta.id, { contagensAbertura: contagens[conta.id] }); // todas as tentativas
      abertos.push({ id: conta.id, nome: conta.nome, sessao: s.id, abertura: s.dados.abertura });
    }
    return { turno: caixa.id, novoDia, dia, abertos };
  });
  if (feito.falhas) throw cega.erroDeRecontagem(feito.falhas);
  return feito;
}

/**
 * Juntar o caixa de um dia anterior (que não deu tempo de fechar) com o de hoje:
 * o mesmo caixa continua aberto, passa a cobrir também hoje e, no fim, fecha tudo de uma vez.
 */
async function juntarCaixa(por) {
  return db.tx(async (c) => {
    const caixa = await caixaAberto(c, true);
    if (!caixa) falhar(409, 'Não há caixa aberto.');
    const s = turno.situacao(caixa.dados);
    if (s.caixa !== 'atrasado') falhar(409, 'O caixa aberto já é de hoje.');
    const d = caixa.dados;
    d.dias = [...s.dias, s.hoje];
    d.dia = s.hoje;
    (d.juntados ||= []).push({ em: Date.now(), por, dia: s.hoje, de: s.dia });
    await c.query('UPDATE caixas SET dados = $2 WHERE id = $1', [caixa.id, d]);
    /* Caixa novo: a gaveta e as bolsas abertas passam a lançar no dia de hoje (a sessão cobre os dois dias) */
    await c.query("UPDATE caixa_sessoes SET dados = dados || jsonb_build_object('dia', $1::text, 'dias', $2::jsonb) WHERE aberta", [s.hoje, JSON.stringify(d.dias)]);
    return { dias: d.dias };
  });
}

/**
 * Venda rápida (ajuste 75): o que a loja vende fora dos lanches, como bala, chiclete ou refri
 * para quem entrou rápido. Entra no caixa do dia (gaveta ou maquininha do balcão), mas fica
 * separada das vendas de lanches e aparece com a descrição nas movimentações e no fechamento.
 * Como começa algo novo, o caixa precisa ser de hoje (ajuste 61).
 */
async function vendaRapida({ descricao, valor, forma, recebido, itens = [], caixa: noCaixa }, por) {
  /* Itens do estoque (ajuste 80): refri, bala... escolhidos da lista; saem do estoque na hora */
  const doEstoque = (loja.estoqueLigado() && Array.isArray(itens) ? itens : []).slice(0, 30)
    .map((x) => [Number(x.item), Math.round(Number(x.qtd))]).filter(([id, q]) => Number.isInteger(id) && q >= 1 && q <= 999);
  const desc = texto(descricao, 80).replace(/\s*·\s*/g, ', ');
  if (!desc) falhar(400, 'Informe o que foi vendido.');
  const pagamento = await conferirPagamento({ forma, valor, recebido, caixa: noCaixa }, { canal: 'balcao' });
  return db.tx(async (c) => {
    const caixa = await exigirCaixa(c, { doDia: true });
    const saiu = doEstoque.length ? await estoque.aplicar(c, doEstoque.map(([id, q]) => [id, -q]), { tipo: 'venda', ref: `Venda rápida · ${desc}`, origem: { venda: true }, por }) : [];
    return registrar(c, caixa, { tipo: 'rapida', ref: `Venda rápida · ${desc}`, descricao: desc, ...pagamento, ...(saiu.length ? { estoque: saiu.map(([id, q]) => [id, -q]) } : {}), por });
  });
}

/** Desfaz uma venda rápida lançada errado (ex.: lançou duas vezes). Não apaga: fica riscada, com o motivo. */
async function desfazerVendaRapida(id, { motivo }, por) {
  if (!texto(motivo)) falhar(400, 'Informe o motivo.');
  return db.tx(async (c) => {
    const caixa = await caixaAberto(c, true);
    if (!caixa) falhar(409, 'Só é possível desfazer com o caixa aberto.');
    const m = await pagamentoDoTurno(c, caixa, id);
    if (m?.tipo !== 'rapida') falhar(404, 'Essa venda rápida não está no caixa aberto.');
    if (m.desfeita) falhar(409, 'Essa venda rápida já foi desfeita.');
    m.desfeita = { em: Date.now(), por, motivo: texto(motivo, 200) };
    await ponte.cancelarEspelho(c, caixa, m.id, { motivo: `Venda rápida desfeita: ${texto(motivo, 160)}`, por, tipo: 'desfeita' });
    /* O que tinha saído do estoque volta (turno marcado: o estoque vem guardado no lançamento do caixa novo) */
    if (m.estoque?.length) await estoque.aplicar(c, m.estoque, { tipo: 'devolucao', ref: `Venda rápida desfeita · ${m.descricao}`, origem: { venda: true }, por });
    anotar(caixa, m);
    await gravarTurno(c, caixa);
    return { ...m };
  });
}

/**
 * Corrige um pagamento lançado errado. Nada é apagado: guarda o antes,
 * o depois, quem corrigiu, quando e o motivo (igual ao protótipo).
 */
/**
 * Refaz a divisão de uma comanda já paga (ex.: o garçom dividiu por 3, mas eram 4).
 * Só pelo caixa (administrador ou atendente), com motivo. Cada pagamento passa a ser a parte
 * nova; quem entrar na divisão vira um pagamento novo. Tudo fica no registro de correções.
 */
/* Pagamentos da comanda como estão no caixa. Mantém o telefone do convênio:
   sem ele, o que o cliente deve sumia do extrato depois de uma correção. */
const formatoComanda = (lista) => lista
  .filter((m) => !m.desfeita) // parte juntada numa forma só (24/12): não é mais um pagamento da conta
  .map(({ forma, valor, recebido, troco, telefone, cliente }) => Object.fromEntries(
    Object.entries({ forma, valor, recebido, troco, telefone, cliente }).filter(([, v]) => v != null)));
/** Turno marcado: do caixa novo (adaptador, com a parte do convênio); turno antigo: do JSON do turno aberto */
const pagamentosDaComanda = async (c, caixa, numero) => formatoComanda(turnoNovo(caixa)
  ? await pagamentos.daComanda(c, numero, { turno: caixa }) // turno marcado: sem varrer o JSON dos turnos antigos
  : caixa.dados.movimentos.filter((m) => m.tipo === 'comanda' && m.comanda === numero));

async function redividirComanda(numero, { pessoas, forma = 'pix', motivo }, por) {
  if (!texto(motivo)) falhar(400, 'Informe o motivo da correção.');
  return db.tx(async (c) => {
    const caixa = await caixaAberto(c, true);
    if (!caixa) falhar(409, 'Só é possível corrigir com o caixa aberto.');
    const { rows } = await c.query('SELECT * FROM comandas WHERE numero = $1 FOR UPDATE', [Number(numero)]);
    if (!rows[0]) falhar(404, 'Comanda não encontrada.');
    const linha = rows[0];
    /* Dinheiro final (07/12, A3): a mesa recebida junto com outras contas teve UMA passada por forma, dividida entre as
       contas. Refazer a divisão reescrevia a fatia do cartão desta mesa (o caixa deixava de bater com a maquininha). */
    if (linha.dados?.recebidoJunto) falhar(409, 'Esta mesa foi recebida junto com outras contas: use Corrigir pagamento.');
    /* Só os pagamentos do turno aberto (turno marcado: remontados do caixa novo) */
    const movs = (await pagamentosDoTurno(c, caixa)).filter((m) => m.tipo === 'comanda' && !m.desfeita && (m.comanda === Number(numero) || String(m.ref || '').endsWith(`comanda #${numero}`)));
    if (!movs.length) falhar(404, 'Os pagamentos dessa comanda não estão no caixa aberto.');
    const novas = parseInt(pessoas, 10);
    if (!(novas >= movs.length && novas <= 50)) falhar(400, `Escolha de ${movs.length} a 50 pessoas (já há ${movs.length} pagamento${movs.length > 1 ? 's' : ''}).`);
    /* Lote 10b (revisão final): divide a SOMA DAS PARTES ATIVAS (com as correções feitas depois do fechamento), não o que foi
       cobrado no fechamento. Antes, uma redivisão depois de uma correção mudava o valor da venda sem passar pelo desconto
       (pedidos.desconto) nem pelo teto. A soma não muda: a redivisão só reparte. */
    /* Lote 10c (conferência do 10b): a parte do CONVÊNIO fica como está (é o que o cliente deve na conta dele; mudar ela
       mudava a dívida dele sem ninguém ver). Só o resto é repartido, entre as outras pessoas. */
    const fixas = movs.filter((m) => m.forma === 'convenio');
    const livres = movs.filter((m) => m.forma !== 'convenio');
    if (!livres.length) falhar(400, 'Esta conta foi paga só no convênio: não há o que redividir.');
    const qtd = novas - fixas.length; // as partes que dividem o resto (as de agora, sem o convênio, e as novas)
    /* Dinheiro final (07/12): a conta em centavos inteiros (antes, Math.floor em reais podia errar um centavo pela vírgula
       flutuante). A soma bate exatamente; a diferença de centavos fica na última parte. */
    const totalC = livres.reduce((s, m) => s + cent(m.valor), 0);
    const parteC = Math.floor(totalC / qtd);
    const valores = Array.from({ length: qtd }, (_, i) => (i === qtd - 1 ? totalC - parteC * (qtd - 1) : parteC) / 100);
    const agora = Date.now();
    const registro = (antes, depois) => ({ em: agora, por, motivo: texto(motivo, 200), antes, depois });
    /* Serviço da mesa (lote 6): o serviço é redividido entre as partes, na proporção do valor de cada uma. Lote 10b: o serviço
       ATUAL das partes (depois das correções), não o do fechamento */
    const servRedividido = servicoMesa.ratear(livres.reduce((s, m) => s + cent(m.servico), 0), valores.map((v) => Math.round(v * 100)));
    const servDe = (i) => (servRedividido[i] > 0 ? { servico: servRedividido[i] / 100, servicoBp: linha.dados.servicoBp, servicoPor: linha.dados.servicoPor || [] } : null);
    for (const m of fixas) m.divisao = novas; // o convênio: só a divisão nova (valor e serviço ficam)
    livres.forEach((m, i) => {
      const antes = Object.fromEntries(CAMPOS.map((k) => [k, m[k] ?? null]));
      m.valor = valores[i];
      if (servDe(i)) Object.assign(m, servDe(i)); else delete m.servico;
      /* Dinheiro final (07/12): a parte em dinheiro fica com recebido = o valor novo e troco zero. Antes ela mantinha o
         recebido antigo quando era maior, e o troco crescia sem ninguém ter dado esse troco. Se houve troco de verdade,
         quem corrige informa o recebido em "Corrigir pagamento". */
      if (m.forma === 'dinheiro') { m.recebido = m.valor; m.troco = 0; }
      m.divisao = novas;
      (m.correcoes ||= []).push(registro(antes, Object.fromEntries(CAMPOS.map((k) => [k, m[k] ?? null]))));
    });
    /* Caixa novo: cada pagamento refeito = cancela e lança de novo, ligados */
    for (const m of livres) {
      await ponte.corrigir(c, caixa, m, { motivo: `Divisão refeita: ${texto(motivo, 160)}`, por });
      anotar(caixa, m);
    }
    /* Lote 3b (revisão do lote 2): a forma das partes novas vem das formas da mesa no cadastro; fora delas, Pix (como antes) */
    const f = (await formasPag.recebiveisDoCanal('mesa', { c })).includes(forma) ? forma : 'pix';
    const novos = [];
    for (let i = livres.length; i < qtd; i++) {
      const novo = { id: idNovo(caixa, agora), hora: agora, tipo: 'comanda', comanda: Number(numero), divisao: novas,
        ref: `${mesaTexto(linha.mesa)} · comanda #${numero}`, forma: f, valor: valores[i], ...(f === 'dinheiro' ? { recebido: valores[i], troco: 0 } : {}), ...(servDe(i) || {}), por };
      novo.correcoes = [registro({ forma: null, valor: null, recebido: null, troco: null, ref: null }, Object.fromEntries(CAMPOS.map((k) => [k, novo[k] ?? null])))];
      await ponte.espelhar(c, caixa, novo);
      anotar(caixa, novo);
      novos.push(novo);
    }
    await gravarTurno(c, caixa);
    const d = linha.dados;
    (d.historicoDivisao ||= []).push({ em: agora, por, de: d.divisao || movs.length, para: novas, motivo: texto(motivo, 200) });
    d.divisao = novas;
    /* Turno marcado: a lista refeita aqui mesmo (a parte do convênio não passa pelo caixa novo)
       e a parte do convênio, já com a divisão nova e a correção, volta para a comanda (lacuna 6) */
    d.pagamentos = turnoNovo(caixa) ? formatoComanda([...movs, ...novos].filter((m) => m.comanda === Number(numero))) : await pagamentosDaComanda(c, caixa, Number(numero));
    if (turnoNovo(caixa) && d.pagamentosConvenio) d.pagamentosConvenio = movs.filter((m) => m.forma === 'convenio').map((m) => ({ turno: String(caixa.id), ...m }));
    await c.query('UPDATE comandas SET dados = $2 WHERE id = $1', [linha.id, d]);
    return { divisao: novas, valores };
  });
}

/* Etapa 5 · lote 2: resumo do dia por TIPO (crédito soma "Crédito Cielo" e "Crédito Stone"), só quando o dia teve forma
   além das 4 de antes; sem elas, o resumo fica exatamente como antes ({}). porForma continua por código. */
async function porTipoDoDia(c, porForma) {
  const codigos = Object.keys(porForma || {}).filter((k) => k !== 'convenio'); // lote 3b: o convênio não conta (não é forma nova)
  if (codigos.every((k) => ['dinheiro', 'pix', 'credito', 'debito'].includes(k))) return {};
  const porTipo = {};
  for (const k of codigos) {
    const t = (await formasPag.tipo(k, { c })) || k;
    porTipo[t] = arred((porTipo[t] || 0) + porForma[k]);
  }
  return { porTipo };
}

const CAMPOS = ['forma', 'valor', 'recebido', 'troco', 'ref'];
/* Etapa 5 · lote 2: o canal de cada tipo de venda, para conferir a forma nova de uma correção */
const CANAL_DO_TIPO = { comanda: 'mesa', entrega: 'entrega', balcao: 'balcao', rapida: 'balcao' };

/**
 * A venda de um pagamento para a correção (lote 6b): base = o total do pedido (pedidos.total) ou da mesa e somaPartes =
 * a soma das partes ativas dessa venda no turno aberto (com a parte de agora ainda com o valor antigo). null quando a
 * venda não é achada (pagamento antigo sem ligação).
 * Mesa (junção com a Etapa 5): a comanda FECHADA grava total = consumo + serviço (fecharComanda) e o serviço cobrado em
 * dados.servico; a base é esse total, sem somar o serviço de novo. Comanda ainda aberta: o consumo mais o serviço de agora.
 */
async function vendaDaCorrecao(c, caixa, m) {
  if (m.tipo === 'comanda' && m.comanda) {
    const { rows: [cmd] } = await c.query('SELECT * FROM comandas WHERE numero = $1', [m.comanda]);
    if (!cmd) return null;
    const partes = (await pagamentosDaComanda(c, caixa, m.comanda)).filter((x) => !x.desfeita);
    const base = cmd.dados?.fechadaEm ? Number(cmd.total) : Number(cmd.total) + valorDoServico(servicoDaMesa(cmd));
    const autorizado = descontoAutorizado(await partesDaComanda(c, caixa, Number(m.comanda)));
    return { base: arred(base), somaPartes: arred(partes.reduce((t, x) => t + Number(x.valor), 0)), onde: 'nesta conta', autorizado };
  }
  if (['entrega', 'balcao'].includes(m.tipo) && m.pedido) {
    const { rows: [pl] } = await c.query('SELECT total FROM pedidos WHERE num = $1', [Number(m.pedido)]);
    if (!pl) return null;
    const partes = (await pagamentosDoTurno(c, caixa)).filter((x) => Number(x.pedido) === Number(m.pedido) && ['entrega', 'balcao'].includes(x.tipo) && !x.desfeita);
    return { base: arred(Number(pl.total)), somaPartes: arred(partes.reduce((t, x) => t + Number(x.valor), 0)), onde: 'neste pedido', autorizado: descontoAutorizado(partes) };
  }
  return null;
}
/**
 * Decisão do dono de 07/12 (correção de pagamento): o desconto em R$ que quem NÃO tem teto (administrador ou perfil sem
 * limite) já autorizou na venda. Vale o último ato dessa pessoa: o desconto dado na venda (ajuste.semTeto) ou a última
 * correção de valor dela (correcao.semTeto, com a base e a soma da venda logo depois). Correção de quem tem teto não muda
 * o autorizado: correções seguidas não somam (cada uma conta sobre o que foi autorizado, não sobre a correção anterior).
 * Venda de antes desta versão (sem as marcas): 0, como era.
 */
function descontoAutorizado(partes) {
  let ultimo = null;
  for (const x of partes) {
    if (x.ajuste?.semTeto && !ultimo) ultimo = { em: 0, valor: -Number(x.ajuste.diferenca) };
    for (const k of x.correcoes || []) {
      if (k.semTeto && k.venda && (!ultimo || Number(k.em) >= ultimo.em)) ultimo = { em: Number(k.em) || 0, valor: Number(k.venda.base) - Number(k.venda.soma) };
    }
  }
  return ultimo && ultimo.valor > 0.005 ? arred(ultimo.valor) : 0;
}
/** As partes ATIVAS de uma comanda no turno aberto, com o serviço de cada uma (como a redivisão: com a parte do convênio).
    São os objetos do turno: dá para relançá-los com ponte.corrigir. */
async function partesDaComanda(c, caixa, numero) {
  return (await pagamentosDoTurno(c, caixa)).filter((x) => x.tipo === 'comanda' && !x.desfeita && (x.comanda === Number(numero) || String(x.ref || '').endsWith(`comanda #${numero}`)));
}
/**
 * Lote 10b: o serviço de uma parte de mesa corrigida para "valor". cheio = o serviço cheio da conta (dados.servico, gravado
 * no fechamento); base = o total da conta (comandas.total, consumo + serviço). O serviço da conta é SEMPRE
 * total = min(cheio, round(cheio × soma das partes depois / base)).
 *   • Normalmente as outras partes ficam como estão e esta fica com a diferença (total − o das outras).
 *   • Lote 10c (conferência do 10b): se a diferença cai fora de [0, valor desta parte], o total é repartido entre TODAS as
 *     partes ativas na proporção do valor de cada uma (ratear, limitado ao valor), e as outras partes que mudaram voltam em
 *     "outras" para serem relançadas (a do convênio só muda o serviço, não o valor).
 * Devolve { total, parte, outras: [{ x, servico }] } em centavos, ou null (mesa sem serviço).
 */
async function servicoDaCorrecao(c, caixa, m, valor) {
  const { rows: [cmd] } = await c.query('SELECT total, dados FROM comandas WHERE numero = $1', [m.comanda]);
  const cheio = cent(cmd?.dados?.servico);
  const base = cent(cmd?.total);
  if (!(cheio > 0 && base > 0)) return null;
  const extra = { bp: cmd.dados.servicoBp, por: cmd.dados.servicoPor || [] };
  const outras = (await partesDaComanda(c, caixa, Number(m.comanda))).filter((x) => x.id !== m.id);
  const somaDepois = outras.reduce((s, x) => s + cent(x.valor), 0) + cent(valor);
  const total = Math.min(cheio, Math.round((cheio * somaDepois) / base));
  const dasOutras = outras.reduce((s, x) => s + cent(x.servico), 0);
  const parte = total - dasOutras;
  if (parte >= 0 && parte <= cent(valor)) return { total, parte, outras: [], ...extra };
  /* Borda: reparte o total entre todas as partes, na proporção do valor (a parte corrigida é a última da lista) */
  const valores = [...outras.map((x) => cent(x.valor)), cent(valor)];
  const novos = servicoMesa.ratear(total, valores).map((v, i) => Math.min(v, valores[i]));
  const mudaram = outras.map((x, i) => ({ x, servico: novos[i] })).filter(({ x, servico }) => servico !== cent(x.servico));
  return { total: novos.reduce((s, v) => s + v, 0), parte: novos.at(-1), outras: mudaram, ...extra };
}
/** O pagamento a corrigir, já conferido: o caixa (turno) aberto e travado e o pagamento ativo, que não é de convênio */
async function pagamentoParaCorrigir(c, id, formasNovas = []) {
  const caixa = await caixaAberto(c, true);
  if (!caixa) falhar(409, 'Só é possível corrigir com o caixa aberto.');
  const m = await pagamentoDoTurno(c, caixa, id);
  if (!m) falhar(404, 'Esse movimento não está no caixa aberto.');
  if (m.forma === 'convenio' || formasNovas.includes('convenio') || m.tipo === 'convenio') falhar(400, 'Pagamentos de convênio não são corrigidos aqui. Utilize a página Convênios.');
  if (m.tipo === 'comanda' && m.comanda == null && (m.parteMesa || m.antecipado)) falhar(409, 'Esta parte foi paga antes numa mesa que ainda está aberta. Para corrigir, feche a conta da mesa primeiro.');
  if (m.desfeita) falhar(409, m.desfeita.juntada ? 'Este pagamento já foi juntado em uma forma só.' : m.tipo === 'rapida' ? 'Essa venda rápida foi desfeita.' : m.frente ? 'Esta venda da Frente de caixa foi desfeita.' : 'Este pagamento foi estornado porque o pedido foi cancelado.');
  return { caixa, m };
}
/** Lote 9c (revisão): como no botão "Pagamento" (pagarPedido), "Pago no app" só para pedido lançado pela loja no painel */
async function conferirAppNaCorrecao(c, m, forma) {
  if ((await formasPag.tipo(forma, { c })) !== 'app') return;
  const { rows: [p] } = m.pedido ? await c.query("SELECT dados->>'painel' AS painel FROM pedidos WHERE num = $1", [Number(m.pedido)]) : { rows: [] };
  if (p?.painel !== 'true') falhar(400, 'Pago no app só vale para pedidos de outros apps lançados pela loja no painel.');
}

/* ---------- Corrigir em quantas formas a conta foi paga (Miguel, 24/12) ----------
   Ex.: o garçom recebeu R$ 77 no Pix e R$ 43 no cartão, mas registrou R$ 120 numa forma só. O total não muda (não é desconto):
     • corrigirEmPartes: UM pagamento vira 2 ou mais (novo.pagamentos). O original fica com a primeira parte e as outras são
       lançamentos novos, como na redivisão da mesa;
     • juntarPartes: a conta registrada em partes foi paga de uma vez só (novo.juntar). Um pagamento fica com o valor inteiro
       e os outros saem do caixa marcados "juntada".
   A taxa de entrega (taxaParte) e o serviço da mesa são repartidos, para contarem uma vez só. */
const VENDA_COM_PARTES = ['comanda', 'entrega', 'balcao'];
const fotoDoPagamento = (m) => ({ ...Object.fromEntries(CAMPOS.map((k) => [k, m[k] ?? null])), caixa: m.caixa ?? null, caixaNome: m.caixaNome || null });
/** Põe em m a forma, o valor, o dinheiro (recebido e troco) e o caixa de uma parte conferida (sem caixa escolhido e com a
    mesma forma, continua no caixa em que entrou; com outra forma, vai para o caixa padrão de quem recebeu) */
function porParte(m, x) {
  if (!x.caixa && x.forma === m.forma && m.caixa) x = { ...x, caixa: m.caixa };
  for (const k of ['recebido', 'troco', 'caixa', 'caixaNome']) delete m[k];
  return Object.assign(m, { forma: x.forma, valor: x.valor, ...(x.forma === 'dinheiro' ? { recebido: x.recebido, troco: x.troco } : {}), ...(x.caixa ? { caixa: x.caixa } : {}) });
}
/** A forma nova de um pagamento da venda, conferida pelo canal dela (a forma que já estava na venda vale mesmo desligada) */
async function conferirNaCorrecao(c, m, x, formasDeAntes) {
  if (x?.forma === 'convenio') falhar(400, 'Pagamentos de convênio não são corrigidos aqui. Utilize a página Convênios.');
  const jaTinha = formasDeAntes.includes(x?.forma);
  const conferida = await conferirPagamento(x || {}, { canal: CANAL_DO_TIPO[m.tipo], antecipado: !!m.antecipado, relancamento: jaTinha, c });
  if (!jaTinha) await conferirAppNaCorrecao(c, m, conferida.forma);
  return conferida;
}

async function corrigirEmPartes(id, partes, { motivo }, por) {
  if (partes.length < 2) falhar(400, 'Informe pelo menos duas formas de pagamento.');
  if (partes.length > 10) falhar(400, 'Utilize no máximo 10 formas de pagamento na mesma conta.');
  return db.tx(async (c) => {
    const { caixa, m } = await pagamentoParaCorrigir(c, id, partes.map((x) => x?.forma));
    if (!VENDA_COM_PARTES.includes(m.tipo)) falhar(400, 'Este pagamento não pode ser dividido em mais de uma forma.');
    const conferidas = [];
    for (const x of partes) conferidas.push(await conferirNaCorrecao(c, m, x, [m.forma]));
    const soma = conferidas.reduce((s, x) => s + cent(x.valor), 0);
    if (soma !== cent(m.valor)) falhar(400, `As formas somam ${reaisTexto(soma / 100)}, mas o pagamento é de ${reaisTexto(m.valor)}.`);
    /* O pagamento original fica com a parte da mesma forma (se houver): o histórico diz "Pix: R$ 120 → R$ 77" */
    const i0 = Math.max(0, conferidas.findIndex((x) => x.forma === m.forma));
    const ordem = [conferidas[i0], ...conferidas.filter((_, i) => i !== i0)];
    const valores = ordem.map((x) => cent(x.valor));
    let taxaFalta = null;
    if (m.tipo === 'entrega') {
      const { rows: [p] } = await c.query("SELECT dados->>'taxa' AS taxa FROM pedidos WHERE num = $1", [Number(m.pedido)]);
      taxaFalta = m.taxaParte != null ? cent(m.taxaParte) : Math.min(cent(m.valor), Math.max(0, cent(p?.taxa)));
    }
    const servicos = servicoMesa.ratear(cent(m.servico), valores);
    const comum = Object.fromEntries(['tipo', 'comanda', 'pedido', 'divisao', 'ref', 'antecipado', 'frente', 'telefone', 'cliente', 'por']
      .filter((k) => m[k] != null).map((k) => [k, m[k]]));
    const doServico = { servicoBp: m.servicoBp, servicoPor: m.servicoPor };
    const agora = Date.now();
    const antes = fotoDoPagamento(m);
    const registro = { em: agora, por, motivo: texto(motivo, 200), emPartes: ordem.length };
    const feitos = [];
    for (const [i, x] of ordem.entries()) {
      const alvo = porParte(i === 0 ? m : { id: idNovo(caixa, agora), ...comum, hora: m.hora + i }, x); // + i ms: a lista mantém a ordem das partes
      if (taxaFalta != null) {
        const t = Math.min(valores[i], taxaFalta);
        taxaFalta -= t;
        alvo.taxaParte = t / 100;
      }
      if (servicos[i] > 0) Object.assign(alvo, doServico, { servico: servicos[i] / 100 }); else delete alvo.servico;
      const correcao = { ...registro, antes: i === 0 ? antes : { forma: null, valor: null, recebido: null, troco: null, ref: null }, depois: fotoDoPagamento(alvo) };
      alvo.correcoes = [...(alvo.correcoes || []), correcao];
      if (i === 0) await ponte.corrigir(c, caixa, alvo, { motivo: registro.motivo, por });
      else await ponte.espelhar(c, caixa, alvo);
      Object.assign(correcao.depois, { caixa: alvo.caixa ?? null, caixaNome: alvo.caixaNome || null });
      anotar(caixa, alvo);
      feitos.push(alvo);
    }
    await gravarTurno(c, caixa);
    await trocarPartesDaVenda(c, caixa, m, [m.id], feitos, { ...registro, antes: { forma: antes.forma, valor: antes.valor } });
    return { ...m, partes: feitos.map(pagamentoDoPedido) };
  });
}

async function juntarPartes(id, x, { motivo }, por) {
  return db.tx(async (c) => {
    const { caixa, m } = await pagamentoParaCorrigir(c, id, [x?.forma]);
    if (!VENDA_COM_PARTES.includes(m.tipo)) falhar(400, 'Este pagamento não tem outras partes para juntar.');
    const daVenda = (p) => !p.desfeita && p.tipo === m.tipo && (m.tipo === 'comanda' ? Number(p.comanda) === Number(m.comanda) : Number(p.pedido) === Number(m.pedido));
    const partes = (await pagamentosDoTurno(c, caixa)).filter(daVenda);
    if (partes.length < 2) falhar(409, 'Esta conta já está em uma forma só. Atualize a tela.');
    if (partes.some((p) => p.forma === 'convenio')) falhar(400, 'Uma parte desta conta foi no convênio. Corrija cada pagamento separadamente.');
    if (m.tipo === 'comanda' && partes.some((p) => Number(p.divisao) > 1)) falhar(400, 'Esta conta foi dividida entre pessoas. Corrija o pagamento de cada uma.');
    if (partes.some((p) => !!p.antecipado !== !!m.antecipado || p.por !== m.por)) falhar(400, 'As partes desta conta foram recebidas em momentos diferentes. Corrija cada pagamento separadamente.');
    const totalC = partes.reduce((s, p) => s + cent(p.valor), 0);
    const total = totalC / 100;
    const conferida = await conferirNaCorrecao(c, m, { ...x, valor: total }, partes.map((p) => p.forma));
    /* Fica o pagamento com o desconto ou acréscimo da venda (ele só está em um); sem ajuste, o primeiro */
    const fica = partes.find((p) => p.ajuste) || partes[0];
    const saem = partes.filter((p) => p.id !== fica.id);
    const registro = { em: Date.now(), por, motivo: texto(motivo, 200), juntou: partes.length };
    const antesDeTudo = partes.map(({ forma, valor }) => ({ forma, valor }));
    for (const p of saem) {
      p.desfeita = { em: registro.em, por, motivo: registro.motivo, juntada: true };
      await ponte.cancelarEspelho(c, caixa, p.id, { motivo: `${pagamentos.MOTIVO_JUNTADA}${texto(motivo, 160)}`, por, tipo: 'juntada' });
      anotar(caixa, p);
    }
    const antes = fotoDoPagamento(fica);
    const servico = partes.reduce((s, p) => s + cent(p.servico), 0);
    const comServico = partes.find((p) => p.servico > 0);
    if (partes.some((p) => p.taxaParte != null)) fica.taxaParte = partes.reduce((s, p) => s + cent(p.taxaParte), 0) / 100;
    if (servico > 0) Object.assign(fica, { servico: servico / 100, servicoBp: comServico.servicoBp, servicoPor: comServico.servicoPor });
    porParte(fica, conferida);
    const correcao = { ...registro, antes, depois: fotoDoPagamento(fica) };
    fica.correcoes = [...(fica.correcoes || []), correcao];
    await ponte.corrigir(c, caixa, fica, { motivo: registro.motivo, por });
    Object.assign(correcao.depois, { caixa: fica.caixa ?? null, caixaNome: fica.caixaNome || null });
    anotar(caixa, fica);
    await gravarTurno(c, caixa);
    await trocarPartesDaVenda(c, caixa, fica, partes.map((p) => p.id), [fica], { ...registro, antes: { forma: 'misto', valor: total, partes: antesDeTudo } });
    return { ...fica };
  });
}

/** Numa lista de partes guardada no pedido, troca os pagamentos ids pelos novos, no lugar do primeiro deles */
function trocarNaLista(lista, ids, novos) {
  const i = lista.findIndex((x) => ids.includes(String(x.id)));
  return [...lista.slice(0, i).filter((x) => !ids.includes(String(x.id))), ...novos, ...lista.slice(i).filter((x) => !ids.includes(String(x.id)))];
}
/**
 * Parte paga antes de um pedido ainda aberto (adiantado): a correção muda só o adiantado; o pedido continua cobrando o resto
 * (sem pagoCom, que o daria como pago). Devolve os campos do pedido, ou null se os pagamentos não são do adiantado.
 */
function adiantadoCorrigido(dados, ids, novos) {
  const lista = dados.adiantado?.pagamentos;
  if (!Array.isArray(lista) || !lista.some((x) => ids.includes(String(x.id)))) return null;
  const trocada = trocarNaLista(lista, ids, novos.map(pagamentoDoPedido));
  return { adiantado: { ...dados.adiantado, pagamentos: trocada, valor: arred(trocada.reduce((s, x) => s + Number(x.valor), 0)) } };
}
/** O pedido ou a comanda da venda passa a mostrar as formas certas (Concluídos, detalhe, notinha e cancelamento) */
async function trocarPartesDaVenda(c, caixa, m, idsAntigos, novos, { em, por, motivo, antes }) {
  const ids = idsAntigos.map(String);
  const depois = novos.length > 1
    ? { forma: 'misto', valor: arred(novos.reduce((s, x) => s + Number(x.valor), 0)), partes: novos.map(({ forma, valor }) => ({ forma, valor })) }
    : { forma: novos[0].forma, valor: novos[0].valor };
  if (m.tipo === 'comanda') {
    const { rows: [cmd] } = await c.query('SELECT id, dados FROM comandas WHERE numero = $1 FOR UPDATE', [m.comanda]);
    if (!cmd) return;
    const pags = await pagamentosDaComanda(c, caixa, m.comanda);
    await c.query('UPDATE comandas SET dados = $2 WHERE id = $1', [cmd.id, { ...cmd.dados, pagamentos: pags, forma: pags.length > 1 ? 'misto' : pags[0].forma,
      correcoes: [...(cmd.dados.correcoes || []), { em, por, motivo, antes, depois }] }]);
    return;
  }
  const { rows: [pl] } = await c.query('SELECT dados FROM pedidos WHERE num = $1 FOR UPDATE', [Number(m.pedido)]);
  if (!pl) return;
  const d = pl.dados;
  const mud = adiantadoCorrigido(d, ids, novos) || {};
  const temLista = Array.isArray(d.pagamentos) && d.pagamentos.some((x) => ids.includes(String(x.id)));
  if (temLista || !mud.adiantado) Object.assign(mud, resumoDasPartes(temLista ? trocarNaLista(d.pagamentos, ids, novos) : novos));
  /* Pago antes: o cancelamento estorna os lançamentos guardados aqui (refsDoPago) */
  const refs = refsDoPago(d);
  if (refs.some((x) => ids.includes(x))) {
    mud.pagamentoMovs = trocarNaLista(refs.map((x) => ({ id: x })), ids, novos).map((x) => String(x.id));
    [mud.pagamentoMov] = mud.pagamentoMovs;
  }
  await c.query('UPDATE pedidos SET dados = dados || $2::jsonb, atualizado_em = now() WHERE num = $1', [m.pedido, mud]);
}

async function corrigirMovimento(id, novo, { motivo }, por, perfil = '', usuario = null) {
  if (!texto(motivo)) falhar(400, 'Informe o motivo da correção.');
  if (Array.isArray(novo.pagamentos)) return corrigirEmPartes(id, novo.pagamentos, { motivo }, por);
  if (novo.juntar) return juntarPartes(id, novo.juntar, { motivo }, por);
  return db.tx(async (c) => {
    const { caixa, m } = await pagamentoParaCorrigir(c, id, [novo.forma]);
    const antes = Object.fromEntries(CAMPOS.map((k) => [k, m[k] ?? null]));
    const depois = { ...antes };
    if (novo.valor !== undefined) depois.valor = numero(novo.valor);
    if (!(depois.valor > 0)) falhar(400, 'Informe o valor.');
    /* Mudar o VALOR de uma venda de pedido ou mesa é dar desconto (ou cobrar a mais): quem pode ajustar (Etapa 4: a
       permissão pedidos.desconto). O atendente sem ela continua corrigindo a forma, o recebido e o caixa.
       Venda rápida: o valor é o que se digitou na hora.
       Revisão final (lote 6b): o teto e o limite de R$ 200 a mais valem sobre a VENDA INTEIRA (o total do pedido ou da
       mesa contra a soma das partes ativas depois da correção). Conferido só sobre a parte, correções seguidas
       somavam mais que o teto (R$ 100 → 90 → 81 → …) e o acréscimo não tinha limite (R$ 100 → R$ 5.000). */
    let marcaDaVenda = {};
    if (['comanda', 'entrega', 'balcao'].includes(m.tipo) && Math.abs(depois.valor - Number(antes.valor)) >= 0.005) {
      const quem = usuario || perfil;
      if (!podeAjustar(quem)) falhar(403, SO_ADMIN_AJUSTA);
      const venda = await vendaDaCorrecao(c, caixa, m);
      /* Lote 6c: base que não é número cai na conferência por parte (abaixo), com o limite de R$ 200 */
      if (venda && Number.isFinite(venda.base) && Number.isFinite(venda.somaPartes)) {
        const somaDepois = arred(venda.somaPartes - Number(antes.valor) + depois.valor);
        if (somaDepois - venda.base > MAX_A_MAIS + 0.005) falhar(400, `O valor a mais passa de R$ ${MAX_A_MAIS},00 ${venda.onde}. Confira o valor digitado.`);
        /* O teto só pesa quando a correção diminui o que foi pago (um desconto dado antes por quem podia não trava a correção para cima).
           Decisão do dono de 07/12: o teto conta a mais sobre o desconto já autorizado por quem não tem teto (descontoAutorizado) */
        if (depois.valor < Number(antes.valor)) conferirTeto(quem, venda.base, somaDepois, venda.onde, venda.autorizado);
        /* A correção guarda a venda depois dela; a de quem não tem teto passa a ser o autorizado das próximas */
        marcaDaVenda = { venda: { base: venda.base, soma: somaDepois }, ...semTetoDe(quem) };
      } else {
        /* Venda não encontrada (pagamento antigo sem ligação), lote 6c: o limite de R$ 200 a mais vale; quem tem teto
           não diminui o valor (sem a venda, não há como somar as correções anteriores) */
        if (depois.valor - Number(antes.valor) > MAX_A_MAIS + 0.005) falhar(400, `O valor a mais passa de R$ ${MAX_A_MAIS},00 neste pagamento. Confira o valor digitado.`);
        if (depois.valor < Number(antes.valor) && limiteDe(quem, 1) !== null) falhar(403, 'Esta venda é antiga demais para corrigir o valor; peça ao administrador.');
      }
    }
    if (['comanda', 'entrega', 'balcao', 'rapida'].includes(m.tipo) && novo.forma) {
      /* Lote 3b: a MESMA forma da venda (só o valor ou o recebido mudou) vale mesmo desligada depois; forma nova, pelo canal */
      Object.assign(depois, await conferirPagamento({ forma: novo.forma, valor: depois.valor, recebido: novo.recebido }, { canal: CANAL_DO_TIPO[m.tipo], antecipado: !!m.antecipado, relancamento: novo.forma === antes.forma, c }));
      if (novo.forma !== antes.forma) await conferirAppNaCorrecao(c, m, novo.forma);
    }
    if (depois.forma !== 'dinheiro') Object.assign(depois, { recebido: null, troco: null });
    /* Caixa (caixas do restaurante): o escolhido na correção; trocou a forma e o caixa não recebe a nova: vai para o padrão */
    const antesCaixa = m.caixa ?? null;
    let novoCaixa = antesCaixa;
    if (novo.caixa) novoCaixa = Number(novo.caixa) || null;
    else if (antesCaixa && depois.forma !== antes.forma) {
      /* Lote 3b (revisão do lote 2): pela lista da forma nova no cadastro; o caixa de antes não está nela → o padrão da forma */
      if (!(await formasPag.aceitaCaixa(depois.forma, antesCaixa, { c }))) novoCaixa = null;
    }
    if (CAMPOS.every((k) => antes[k] === depois[k]) && novoCaixa === antesCaixa) falhar(400, 'Nada foi alterado.');
    CAMPOS.forEach((k) => { if (depois[k] == null) delete m[k]; else m[k] = depois[k]; });
    /* Serviço da mesa (lote 10b, revisão final; decisão 24): valor corrigido → o serviço da CONTA é refeito como no
       fechamento, servTotal = min(cheio, cheio × soma das partes depois / total da conta). O acréscimo não aumenta o
       serviço e tirar um acréscimo devolve o serviço cheio. Normalmente as outras partes ficam como estão e esta fica com a
       diferença; na borda (lote 10c), o total é repartido entre todas e as outras são relançadas (servicoDaCorrecao). */
    let servicoDaConta = null;
    if (m.tipo === 'comanda' && m.comanda && depois.valor !== Number(antes.valor)) servicoDaConta = await servicoDaCorrecao(c, caixa, m, depois.valor);
    /* O serviço de uma parte: com ele, a parte leva também o percentual e os pesos por garçom da conta */
    const comServico = (x, centavos) => {
      if (centavos > 0) Object.assign(x, { servico: centavos / 100, servicoBp: x.servicoBp ?? servicoDaConta.bp, servicoPor: x.servicoPor || servicoDaConta.por });
      else delete x.servico;
    };
    if (servicoDaConta) comServico(m, servicoDaConta.parte);
    if (novoCaixa) m.caixa = novoCaixa; else delete m.caixa;
    if (novoCaixa !== antesCaixa) Object.assign(antes, { caixa: antesCaixa, caixaNome: m.caixaNome || null });
    const correcao = { em: Date.now(), por, motivo: texto(motivo, 200), antes, depois, ...marcaDaVenda };
    (m.correcoes ||= []).push(correcao);
    /* Caixa novo: cancela o lançamento errado e lança o certo, ligados (nada some). Ele anota em m o caixa onde entrou. */
    await ponte.corrigir(c, caixa, m, { motivo: texto(motivo, 200), por });
    if (m.caixa !== antesCaixa) Object.assign(correcao.depois, { caixa: m.caixa ?? null, caixaNome: m.caixaNome || null });
    anotar(caixa, m);
    /* Lote 10c: na borda, as outras partes cujo serviço mudou são relançadas (como na redivisão); a do convênio não passa
       pelo caixa: o serviço dela muda em pagamentosConvenio, logo abaixo, e o valor dela fica */
    const convenioMudou = new Map();
    for (const { x, servico } of servicoDaConta?.outras || []) {
      comServico(x, servico);
      if (x.forma === 'convenio') { convenioMudou.set(String(x.id), x); continue; }
      await ponte.corrigir(c, caixa, x, { motivo: `Serviço da conta refeito: ${texto(motivo, 160)}`, por });
      anotar(caixa, x);
    }
    await gravarTurno(c, caixa);

    /* Mesa: a comanda fechada também passa a mostrar a forma certa (Concluídos, detalhe e notinha) */
    if (m.tipo === 'comanda' && m.comanda) {
      const { rows: [cmd] } = await c.query('SELECT id, total, dados FROM comandas WHERE numero = $1 FOR UPDATE', [m.comanda]);
      if (cmd) {
        const pags = await pagamentosDaComanda(c, caixa, m.comanda);
        const formas = [...new Set(pags.map((x) => x.forma))];
        /* A correção fica também na comanda (fase C, P6): o detalhe da comanda fechada mostra "Correções no caixa"
           sem precisar da lista de pagamentos do dia. A redivisão já fica em historicoDivisao. */
        const naComanda = { em: correcao.em, por, motivo: correcao.motivo, antes: { forma: antes.forma, valor: antes.valor }, depois: { forma: depois.forma, valor: depois.valor } };
        /* Dinheiro final (07/12, A1): valor corrigido → a comanda passa a dizer quanto foi cobrado de verdade, como o pedido
           (ramo abaixo). A Visão geral (estado.js) e a página do dia (caixa.js) leem ajusteValor.cobrado, senão o total.
           total = consumo + serviço (fecharComanda) e a soma das partes (com a do convênio) também traz o serviço: as duas
           contas batem com o Total de vendas. Soma igual ao cobrado do ajuste que já existia (ex.: o desconto do fechamento):
           ele fica; soma igual ao total: sem ajuste (null). O ajuste anterior vai para ajusteValorHistorico. */
        let ajusteDaConta = {};
        if (Math.abs(Number(depois.valor) - Number(antes.valor)) >= 0.005) {
          const total = arred(Number(cmd.total));
          const cobrado = arred(pags.reduce((s, x) => s + Number(x.valor), 0));
          const atual = cmd.dados.ajusteValor || null;
          const porque = texto(`Pagamento corrigido no caixa: ${texto(motivo, 160)}`, 200);
          const novo = atual && Math.abs(Number(atual.cobrado) - cobrado) < 0.005 ? atual
            : Math.abs(cobrado - total) < 0.005 ? null
              : { total, cobrado, diferenca: arred(cobrado - total), motivo: porque, por, em: correcao.em, correcao: true };
          if (novo !== atual) {
            ajusteDaConta = { ajusteValor: novo,
              ...(atual ? { ajusteValorHistorico: [...(cmd.dados.ajusteValorHistorico || []), { em: correcao.em, por, motivo: porque, antes: atual, depois: novo }] } : {}) };
          }
        }
        await c.query('UPDATE comandas SET dados = $2 WHERE id = $1', [cmd.id, { ...cmd.dados, pagamentos: pags, forma: pags.length > 1 ? 'misto' : formas[0], correcoes: [...(cmd.dados.correcoes || []), naComanda], ...ajusteDaConta,
          ...(servicoDaConta ? { servicoCobrado: servicoDaConta.total / 100 } : {}), // lote 10b: o serviço cobrado da conta acompanha
          /* Lote 10c: a parte do convênio com o serviço novo (o valor dela não muda) */
          ...(convenioMudou.size && Array.isArray(cmd.dados.pagamentosConvenio) ? { pagamentosConvenio: cmd.dados.pagamentosConvenio.map((p) => {
            const x = convenioMudou.get(String(p.id));
            if (!x) return p;
            const { servico: _s, ...resto } = p;
            return x.servico > 0 ? { ...resto, servico: x.servico, servicoBp: x.servicoBp, servicoPor: x.servicoPor } : resto;
          }) } : {}) }]);
      }
    }
    /* Entrega e balcão: o pedido também passa a mostrar a forma certa (e o acerto do motoboy) */
    if (['entrega', 'balcao'].includes(m.tipo) && m.pedido) {
      const { rows: [pl] } = await c.query('SELECT total, dados FROM pedidos WHERE num = $1 FOR UPDATE', [Number(m.pedido)]);
      /* Pedido pago em várias formas (Etapa 3: venda da Frente de caixa e retirada paga na hora em várias formas):
         como o ramo da comanda, pagamentos e pagoCom são remontados das partes ATIVAS do pedido no turno aberto
         (a correção já lançou a versão nova); o valor pago passa a ser a soma das partes. */
      /* Parte paga antes (24/12): a correção vale também para o adiantado; com o pedido ainda aberto, só para ele */
      const adiantado = pl ? adiantadoCorrigido(pl.dados, [String(m.id)], [m]) : null;
      if (adiantado && !Array.isArray(pl.dados.pagamentos)) {
        await c.query('UPDATE pedidos SET dados = dados || $2::jsonb, atualizado_em = now() WHERE num = $1', [m.pedido, adiantado]);
        return { ...m };
      }
      const partes = Array.isArray(pl?.dados.pagamentos)
        ? (await pagamentosDoTurno(c, caixa)).filter((x) => Number(x.pedido) === Number(m.pedido) && ['entrega', 'balcao'].includes(x.tipo) && !x.desfeita)
        : null;
      const mud = { ...(partes ? resumoDasPartes(partes) : { pagoCom: m.forma, recebido: m.recebido ?? null, trocoDado: m.troco ?? null }), ...adiantado };
      const valorPago = partes ? arred(partes.reduce((s, x) => s + Number(x.valor), 0)) : depois.valor;
      /* Valor corrigido (segunda revisão da junção): o pedido passa a dizer quanto foi pago de verdade. As telas leem
         Fomito.pedidos.valorPago (ajusteValor.cobrado, senão o valor a cobrar); a devolução lê do caixa (pagoDoPedido). */
      if (Math.abs(Number(depois.valor) - Number(antes.valor)) >= 0.005) {
        if (pl) {
          /* Terceira revisão: o ajuste é montado do zero (nada do anterior é espalhado). Valor corrigido igual ao valor a
             cobrar do pedido: vale o desconto ou acréscimo do pedido (ajusteDoPedido) ou nenhum; diferença zero não vira
             ajuste (nada de "R$ 0,00 a mais"). O ajuste anterior vai para ajusteValorHistorico, com o motivo e o autor. */
          const ped = { ...pl.dados, total: Number(pl.total) };
          const total = arred(ped.total);
          const em = Date.now();
          const porque = texto(`Pagamento corrigido no caixa: ${texto(motivo, 160)}`, 200);
          let novoAjuste = Math.abs(valorPago - aCobrar(ped)) < 0.005
            ? ajusteDoPedido(ped)
            : { total, cobrado: valorPago, diferenca: arred(valorPago - total), motivo: porque, por, em, correcao: true };
          /* Diferença zero: sem desconto no pedido, nenhum ajuste. Com desconto no pedido (ex.: o desconto não foi dado), fica
             o registro de que se pagou o total, para valorPago mostrar o valor pago de fato; as telas não mostram diferença zero. */
          if (novoAjuste && Math.abs(novoAjuste.diferenca) < 0.005) novoAjuste = ped.ajustePedido ? { ...novoAjuste, diferenca: 0 } : null;
          mud.ajusteValor = novoAjuste;
          if (pl.dados.ajusteValor) mud.ajusteValorHistorico = [...(pl.dados.ajusteValorHistorico || []), { em, por, motivo: porque, antes: pl.dados.ajusteValor, depois: novoAjuste }];
        }
      }
      await c.query(`UPDATE pedidos SET dados = dados || $2::jsonb, atualizado_em = now() WHERE num = $1`, [m.pedido, mud]);
    }
    return { ...m };
  });
}

/**
 * Um fechamento anterior completo (Caixa → Fechamentos anteriores → clicar no dia):
 * o caixa como foi fechado e tudo que aconteceu nele (pedidos, mesas e cancelados).
 * Entram os pedidos e as mesas do período em que o caixa ficou aberto e também os
 * que foram pagos nele (ex.: pedido feito antes de abrir o caixa).
 */
/**
 * Página Fechamentos: os caixas do dia já fechados num período (padrão: últimos 30 dias), mais novos primeiro.
 * Vai sem a lista de movimentos (a tela só precisa dos totais; o dia inteiro vem de fechamentoCompleto).
 */
async function listarFechamentos(q = {}) {
  const p = periodoCaixa({ periodo: q.periodo || '30dias', de: q.de, ate: q.ate });
  const { rows } = await db.query(`
    SELECT id, dados - 'movimentos' AS dados FROM caixas
    WHERE NOT aberto AND COALESCE(dados->>'dia', to_char(aberto_em AT TIME ZONE '${FUSO}', 'YYYY-MM-DD')) BETWEEN $1 AND $2
    ORDER BY fechado_em DESC LIMIT 1000`, [p.de, p.ate]);
  return { periodo: p, fechamentos: rows.map((x) => ({ ...x.dados, id: x.id })) };
}

/**
 * "Pagamentos do dia" (fase C, P6): a lista de pagamentos do turno aberto, pedida pela tela só quando precisa
 * (bloco aberto, correção, redivisão, desfazer), em vez de ir a cada atualização. Mesmo formato e mesma lista que
 * caixa.aberto.movimentos tinha. turno: o id que a tela conhece; se o dia já fechou ou é outro, avisa.
 * Os dias já fechados continuam em GET /caixa/fechamentos/:id (página do dia).
 */
async function pagamentosDoDia(turnoId) {
  const caixa = await caixaAberto(db);
  if (!caixa || (turnoId != null && turnoId !== '' && Number(turnoId) !== caixa.id)) falhar(409, 'Este dia da loja já foi fechado. Atualize a tela.');
  const lista = await pagamentosDoTurno(db, caixa);
  return { turno: caixa.id, versao: pagamentos.versaoDaLista(lista), pagamentos: lista };
}

async function fechamentoCompleto(id) {
  if (!Number.isInteger(id)) falhar(404, 'Fechamento não encontrado.');
  const { rows } = await db.query('SELECT id, dados, aberto_em, fechado_em FROM caixas WHERE id = $1 AND NOT aberto', [id]);
  if (!rows[0]) falhar(404, 'Fechamento não encontrado.');
  const cx = rows[0];
  /* Fase C (P5): turno marcado lê os pagamentos do caixa novo; turno antigo continua no JSON guardado no fechamento */
  const novo = turnoNovo(cx);
  const movs = novo ? await pagamentos.doTurno(db, cx.id) : cx.dados.movimentos || [];
  const nums = [...new Set(movs.map((m) => Number(m.pedido)).filter(Number.isInteger))];
  const numeros = [...new Set(movs.map((m) => Number(m.comanda)).filter(Number.isInteger))];
  const de = cx.aberto_em, ate = cx.fechado_em || new Date();
  const { rows: pedidos } = await db.query(
    'SELECT * FROM pedidos WHERE (criado_em BETWEEN $1 AND $2) OR num = ANY($3::int[]) ORDER BY criado_em', [de, ate, nums]);
  const { rows: comandas } = await db.query(
    'SELECT * FROM comandas WHERE NOT aberta AND ((fechada_em BETWEEN $1 AND $2) OR numero = ANY($3::int[])) ORDER BY fechada_em', [de, ate, numeros]);
  return {
    caixa: { ...cx.dados, ...(novo ? { movimentos: movs } : {}), id: cx.id },
    pedidos: pedidos.map((l) => semEnvio(pedidoDaLinha(l))), // sem a chave de envio (Lote 3C)
    comandas: comandas.map((linha) => {
      const c = comandaDaEquipe(linha);
      return { ...c, abertaEm: c.abertaEm || new Date(linha.aberta_em).getTime(), fechadaEm: c.fechadaEm || new Date(linha.fechada_em).getTime() };
    }),
  };
}

/** Cédulas e moedas da contagem (opcional): { "200": 1, "0.5": 4 } → soma em centavos */
const FACES = ['200', '100', '50', '20', '10', '5', '2', '1', '0.5', '0.25', '0.1', '0.05'];
function conferirCedulas(cedulas) {
  if (!cedulas || typeof cedulas !== 'object') return null;
  const lista = {};
  let soma = 0;
  for (const f of FACES) {
    const q = Number(cedulas[f] || 0);
    if (!Number.isInteger(q) || q < 0 || q > 100000) falhar(400, 'Quantidade de cédulas inválida.');
    if (q) { lista[f] = q; soma += Math.round(Number(f) * 100) * q; }
  }
  return Object.keys(lista).length ? { lista, soma } : null;
}

/** O que impede de encerrar o dia da loja: entrega na rua, pedido sem terminar, mesa aberta (ajuste 78) */
async function pendentesDoDia(c) {
  /* Entrega na rua: com o dia encerrado o motoboy não consegue finalizar e o dinheiro ficaria fora da conta */
  const { rows: naRua } = await c.query("SELECT num, dados->>'motoboy' AS motoboy FROM pedidos WHERE status = 'rota' ORDER BY num");
  if (naRua.length) return `Ainda há entrega em andamento (${naRua.map((p) => `#${p.num}${p.motoboy ? ` com ${p.motoboy}` : ''}`).join(', ')}). Aguarde o motoboy finalizar para fechar o último caixa.`;
  /* Pedido esquecido sem finalizar = dinheiro recebido que não entrou na conta, e o caixa não bate */
  const { rows: abertos } = await c.query("SELECT num FROM pedidos WHERE status IN ('novo', 'preparo', 'pronto') ORDER BY num");
  const { rows: mesas } = await c.query('SELECT mesa FROM comandas WHERE aberta ORDER BY mesa');
  if (abertos.length || mesas.length) {
    const partes = [];
    if (abertos.length) partes.push(`${abertos.length > 1 ? 'os pedidos' : 'o pedido'} ${abertos.map((p) => `#${p.num}`).join(', ')}`);
    if (mesas.length) partes.push(`${mesas.length > 1 ? 'as mesas' : 'a mesa'} ${mesas.map((m) => String(m.mesa).padStart(2, '0')).join(', ')}`);
    return `É o último caixa aberto: antes de fechar, finalize ou cancele ${partes.join(' e ')}.`;
  }
  return null;
}

/**
 * Fecha UM caixa (caixas do restaurante, 01/12): o fechamento é sempre individual, com a contagem dele.
 *   caixa: id · contado: o DINHEIRO contado (reais) · obs: motivo (obrigatório se algo não bater)
 *   cedulas (opcional) · credito/debito: o extrato da maquininha, quando entrou cartão nele
 *   levar: { destino, valor } → dinheiro que sai dele depois de contar (ex.: para o Cofre)
 *   outrosPara: caixa para onde vão o cartão e o Pix (padrão: o que está no cadastro dele; null = ficam)
 * O último caixa aberto encerra o dia da loja: aí não pode ter entrega na rua, pedido sem terminar nem mesa aberta.
 */
async function fecharUmCaixa({ caixa: id, contado, credito, debito, obs, cedulas, levar, outrosPara }, por, usuario = null) {
  const v = numero(contado);
  if (!(v >= 0)) falhar(400, 'Informe o valor em dinheiro no caixa.');
  const notas = conferirCedulas(cedulas);
  if (notas && notas.soma !== cent(v)) falhar(400, `A contagem das cédulas soma ${emReais(notas.soma)}, mas o valor contado é ${emReais(cent(v))}.`);
  const levarValor = levar && levar.valor !== undefined && levar.valor !== null && levar.valor !== '' ? numero(levar.valor) : 0;
  if (!(levarValor >= 0)) falhar(400, 'Valor de retirada do caixa inválido.');
  const cego = contaAsCegas(usuario);
  const feito = await db.tx(async (c) => {
    const dia = await caixaAberto(c, true); // o dia da loja (turno): trava primeiro, na ordem de sempre
    const conta = await mov.travarCaixa(c, id);
    mov.podeVer(usuario || { perfil: 'admin' }, conta);
    const s = await sessoes.aberta(c, conta.id);
    if (!s) falhar(409, `${conta.nome} já está fechado.`);
    const outrosAbertos = (await ponte.sessoesAbertas(c)).filter((k) => k !== conta.id);
    const ultimo = !outrosAbertos.length && !!dia;
    if (ultimo) { const p = await pendentesDoDia(c); if (p) falhar(409, p); }

    /* Cartão: o que entrou nele nesta abertura × o extrato da maquininha (só registro; diferença pede motivo) */
    const t = await sessoes.totais(c, s.id);
    const esperadoCartao = { credito: t.credito / 100, debito: t.debito / 100 };
    const cartao = { credito: numero(credito), debito: numero(debito) };
    for (const k of ['credito', 'debito']) {
      if (esperadoCartao[k] > 0 && !(cartao[k] >= 0)) falhar(400, `Informe o ${k === 'credito' ? 'crédito' : 'débito'} do extrato da maquininha.`);
      if (!(cartao[k] >= 0)) cartao[k] = 0;
    }
    const esperado = await mov.saldoDinheiro(c, conta.id);
    const bateDinheiro = cent(v) === esperado;
    const bateCartao = Math.abs(cartao.credito - esperadoCartao.credito) < 0.005 && Math.abs(cartao.debito - esperadoCartao.debito) < 0.005;
    /* Às cegas: até 3 recontagens; a que não bate fica registrada (auditoria e sessão) e a sessão continua aberta */
    let contagensFechamento = null;
    if (cego) {
      const r = await cega.conferir(c, 'fechamento', { caixa: conta.id, sessao: s.id, nome: conta.nome, contado: cent(v), bate: bateDinheiro && bateCartao, motivo: obs, por });
      if (!r.aceita) {
        await c.query(`UPDATE caixa_sessoes SET dados = dados || jsonb_build_object('contagensFechamento', COALESCE(dados->'contagensFechamento', '[]'::jsonb) || $2::jsonb) WHERE id = $1`,
          [s.id, JSON.stringify([{ contado: cent(v), em: Date.now(), por, bateu: false }])]);
        return { recontar: r };
      }
      contagensFechamento = r.contagens;
    }
    if ((!bateDinheiro || !bateCartao) && !texto(obs)) falhar(400, `${!bateDinheiro ? `O dinheiro de ${conta.nome}` : 'A maquininha'} não bateu: informe o motivo.`);
    const destinoOutros = outrosPara === undefined ? conta.destino_outros : (Number(outrosPara) || null);
    const sessao = await ponte.fecharSessao(c, conta, {
      contado: cent(v), motivo: texto(obs, 300), por,
      levar: levarValor > 0 ? { destino: Number(levar.destino) || null, valor: cent(levarValor) } : null,
      outrosPara: destinoOutros,
      extra: { turno: dia?.id ?? s.dados.turno ?? null, cedulas: notas?.lista || null, cartao: { esperado: esperadoCartao, contado: cartao }, pix: t.pix / 100, obs: texto(obs, 300),
        ...(contagensFechamento ? { contagensFechamento } : {}) },
    });

    let fechouDia = false;
    if (ultimo) {
      /* Último caixa: encerra o dia da loja com o resumo das vendas (Concluídos e a página do dia leem dele).
         Turno marcado: o retrato sai dos pagamentos remontados do caixa novo. */
      const movs = await pagamentosDoTurno(c, dia);
      const r = resumoCaixa({ ...dia.dados, movimentos: movs });
      const correcoes = movs.reduce((n, m) => n + (m.correcoes?.length || 0), 0);
      const fechamento = {
        ...dia.dados, fechadoEm: Date.now(), fechadoPor: por, vendas: r.vendas, porForma: r.porForma, correcoes,
        rapidas: r.rapidas, ajustes: r.ajustes, pix: r.pixTotal,
        caixasNovos: true, // fechamento de cada caixa: nas sessões (Fechamentos)
        ...(await porTipoDoDia(c, r.porForma)),
      };
      await c.query('UPDATE caixas SET aberto = false, fechado_em = now(), dados = $2 WHERE id = $1', [dia.id, fechamento]);
      fechouDia = true;
    }
    return { id: conta.id, nome: conta.nome, sessao: sessao.id, esperado: sessao.esperado, contado: sessao.contado, diferenca: sessao.diferenca, dados: sessao.dados, fechouDia };
  });
  if (feito.recontar) throw cega.erroDeRecontagem([feito.recontar]);
  return feito;
}

/* ==========================================================================
   PEDIDOS DE ENTREGA E BALCÃO
   ========================================================================== */

/* ---------- Chave de envio (Lote 3C) ----------
   A tela manda uma chave por envio (pedido, rodada da mesa, recebimento do convênio) e repete a MESMA chave quando
   a resposta se perde ("sem resposta"). O servidor grava a chave junto e, se ela já existe, devolve o que foi gravado
   em vez de gravar de novo. Modelo: a venda da Frente de caixa (frenteChave). Sem chave (tela antiga), nada muda. */
const CHAVE_ENVIO = /^[A-Za-z0-9_-]{8,80}$/;
const chaveValida = (chave) => typeof chave === 'string' && CHAVE_ENVIO.test(chave); // revisão: só texto (nada de lista ou objeto)
function chaveDoEnvio(chave) {
  if (chave == null || chave === '') return null;
  if (!chaveValida(chave)) falhar(400, 'A tela está desatualizada. Atualize a página e tente novamente.');
  return chave;
}
/* Revisão: só um envio RECENTE (menos de 10 minutos) é reenvio. Uma chave antiga que a tela guardou não pode engolir
   um pedido novo e igual (ex.: as mesmas 2 cervejas 40 minutos depois): recusa, e a tela gera outra chave. */
const RECENTE_ENVIO = 10 * 60 * 1000;
/* Hora "19:40" no fuso da loja (mensagens do servidor) */
const horaCurta = (ms) => new Date(Number(ms)).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit' });
/* Segunda revisão: o 409 diz o que JÁ foi registrado. rotulo: "#1042 às 19:40", "2º pedido da mesa 04 às 19:40"
   ou "recebimento #77 às 19:40". */
function exigirEnvioRecente(em, rotulo) {
  if (em && Date.now() - Number(em) > RECENTE_ENVIO) falhar(409, `Já foi registrado há mais de 10 minutos (${rotulo}). Confira antes de lançar de novo.`);
}
/** O conteúdo do pedido como a tela mandou (itens, modo, pagamento, endereço): a mesma chave com outro conteúdo é recusada */
/* Promoção (07/12, revisão): a tela do cliente manda o subtotal dos itens que mostrou (subtotalVisto), no molde do taxaVista.
   Se o preço de um item mudou com a tela aberta (ex.: a promoção foi desligada), recusa com 409 "preco_mudou" antes de gravar
   ou cobrar, para a pessoa conferir o novo total. Comparado em centavos. Sem o campo (tela antiga em cache), aceita. */
function conferirSubtotalVisto(visto, subtotal) {
  if (visto == null || visto === '') return;
  if (Math.round(numero(visto) * 100) === Math.round(subtotal * 100)) return;
  throw Object.assign(erro(409, `O preço de um item mudou: o valor dos itens agora é ${moedaTexto(subtotal)}. Confira o pedido e confirme novamente.`), { codigo: 'preco_mudou' });
}

function hashDoPedido(corpo, equipe) {
  const itens = (Array.isArray(corpo.itens) ? corpo.itens : []).map((i) => (Array.isArray(i) ? i : [i?.id, i?.qtd, i?.extras, i?.obs, i?.sem, i?.escolha, i?.tam])
    .map((v) => v ?? null));
  const base = {
    itens, modo: corpo.modo ?? null, pag: corpo.pag ?? null, troco: corpo.troco ?? null, endereco: corpo.enderecoId ?? null,
    telefone: equipe ? soDigitos(corpo.telefone) || null : null, painel: corpo.painel === true,
    pagoAntes: corpo.pagoAntes ? [corpo.pagoAntes.forma ?? null, corpo.pagoAntes.ajuste?.cobrado ?? null] : null,
  };
  /* Já foi pago em partes (18/12): as formas e os valores também decidem se é o mesmo envio */
  if (Array.isArray(corpo.pagoAntes?.pagamentos) && corpo.pagoAntes.pagamentos.length) {
    base.pagoAntes.push(corpo.pagoAntes.pagamentos.map((x) => [String(x?.forma ?? ''), x?.valor == null || x.valor === '' ? null : Math.round(numero(x.valor) * 100)]));
  }
  return crypto.createHash('sha256').update(JSON.stringify(base)).digest('base64url').slice(0, 32);
}
/* A chave de envio fica só no servidor: não vai para as telas (nem a dos itens acrescentados pela Frente de caixa) */
const acrescimosParaTela = (lista) => lista.map(({ chave: _c, hash: _h, ...a }) => a);
/* Receber várias contas juntas (07/12): a chave e o conteúdo do recebimento conjunto (recebidoJunto) também */
const juntoParaTela = (j) => { const { chave: _c, hash: _h, ...x } = j; return x; };
const semEnvio = ({ envio: _e, ...p }) => ({
  ...p,
  ...(Array.isArray(p.acrescimos) ? { acrescimos: acrescimosParaTela(p.acrescimos) } : {}),
  ...(p.recebidoJunto ? { recebidoJunto: juntoParaTela(p.recebidoJunto) } : {}),
});
/**
 * Pedido já gravado com esta chave (reenvio), ou null. Vale só para o mesmo dono: a equipe (Lançar pedido) ou o mesmo
 * cliente (celular da conta). Outro dono, ou o mesmo envio com outro conteúdo: 409. A consulta repete o predicado do
 * índice parcial pedidos_envio.
 */
async function pedidoPeloEnvio(c, chave, hash, { equipe, telefone }) {
  const { rows: [linha] } = await c.query("SELECT * FROM pedidos WHERE dados ? 'envio' AND dados->'envio'->>'chave' = $1", [chave]);
  if (!linha) return null;
  const p = pedidoDaLinha(linha);
  const dono = equipe ? p.envio.equipe === true : !p.envio.equipe && soDigitos(linha.telefone) === soDigitos(telefone);
  if (!dono) falhar(409, 'Este envio não pertence a esta conta. Atualize a página e tente novamente.');
  exigirEnvioRecente(p.criadoEm, `#${p.num} às ${horaCurta(p.criadoEm)}`);
  if (p.envio.hash !== hash) falhar(409, `Este pedido já foi registrado (#${p.num}) com outros itens.`);
  /* "Já foi pago" (sugestão da segunda revisão): o aviso da tela diz em qual caixa o pagamento ficou */
  let pagoNoCaixa;
  if (p.pagamentoMov) {
    const { rows: [cx] } = await c.query("SELECT k.nome FROM caixa_movimentos m JOIN caixa_contas k ON k.id = m.caixa WHERE m.pedido = $1 AND m.detalhes->>'ref' = $2 LIMIT 1", [p.num, String(p.pagamentoMov)]);
    pagoNoCaixa = cx?.nome;
  }
  return { ...semEnvio(p), repetido: true, ...(pagoNoCaixa ? { pagoNoCaixa } : {}) };
}
/** Para a rota: a chave já foi gravada? (só quando o limite de pedidos recusa: o reenvio não é barrado por ele) */
async function envioJaGravado(chave) {
  if (!chaveValida(chave)) return false;
  const { rows } = await db.query("SELECT 1 FROM pedidos WHERE dados ? 'envio' AND dados->'envio'->>'chave' = $1", [chave]);
  return !!rows[0];
}
/** Para a rota do QR: a rodada com esta chave já está na comanda aberta da mesa, ou numa fechada há menos de 10 minutos? (idem) */
async function rodadaJaGravada(mesa, chave) {
  if (!chaveValida(chave)) return false;
  const { rows } = await db.query(`SELECT 1 FROM comandas WHERE mesa = $1 AND (aberta OR fechada_em > now() - interval '10 minutes')
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(dados->'rodadas') r WHERE r->>'chave' = $2)`, [Number(mesa), chave]);
  return !!rows[0];
}
/**
 * Segunda revisão: a rodada pode ter entrado numa comanda que JÁ FOI FECHADA enquanto a resposta se perdia. O reenvio
 * não pode abrir uma comanda nova com a mesma rodada: 409 com o número e a hora do fechamento (só nos últimos 10 minutos).
 */
async function recusarRodadaDeComandaFechada(c, mesa, chave) {
  const { rows: [f] } = await c.query(`SELECT numero, fechada_em FROM comandas WHERE mesa = $1 AND NOT aberta AND fechada_em > now() - interval '10 minutes'
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(dados->'rodadas') r WHERE r->>'chave' = $2) ORDER BY fechada_em DESC LIMIT 1`, [mesa, chave]);
  if (f) falhar(409, `Esse pedido já entrou na comanda #${f.numero}, fechada às ${horaCurta(new Date(f.fechada_em).getTime())}.`);
}
/**
 * Rodada já lançada com esta chave na comanda (reenvio): a comanda como está, com o número do pedido da mesa e a hora
 * (a tela avisa "Já estava registrado"); null se não há. Envio antigo (10 minutos): 409.
 */
function repeticaoDaRodada(linha, chave) {
  const rodadas = linha?.dados?.rodadas || [];
  const i = rodadas.findIndex((r) => r.chave === chave);
  if (i < 0) return null;
  exigirEnvioRecente(rodadas[i].hora, `${i + 1}º pedido da mesa ${String(linha.mesa).padStart(2, '0')} às ${horaCurta(rodadas[i].hora)}`);
  return { ...comandaDaLinha(linha), repetida: true, repetidaEm: rodadas[i].hora, repetidaPedido: i + 1 };
}

/**
 * Cria um pedido. O preço sai do cardápio do servidor, nunca do navegador.
 * equipe = true quando foi lançado pelo painel (por telefone ou balcão).
 * corpo.chave (Lote 3C): reenvio com a mesma chave devolve o pedido já gravado (sem pedido em dobro).
 */
async function criarPedido(corpo, { equipe = false, dispositivo = null, cliente = null, por = '', perfil = '', usuario = null } = {}) {
  const { cardapio } = loja.obter();
  const chave = chaveDoEnvio(corpo?.chave);
  const hashEnvio = chave ? hashDoPedido(corpo || {}, equipe) : null;
  const donoEnvio = { equipe, telefone: equipe ? '' : cliente?.telefone };
  /* Cardápio do cliente (ajuste 66): entrega e retirada só com o cliente identificado (sessão de 30 min).
     Nome, celular e endereço saem da CONTA dele no servidor, não do que o navegador mandou. */
  if (!equipe) {
    if (!cliente) throw Object.assign(erro(401, 'Para finalizar, identifique-se com o celular e o nome.'), { codigo: 'identificar' });
    if (cliente.bloqueio) throw erroBloqueado(); // cliente bloqueado pela loja (menu Clientes): não pede pelo app
    corpo = { ...corpo, telefone: cliente.telefone, cliente: cliente.nome };
    if (corpo.modo !== 'retirada') {
      const end = (cliente.enderecos || []).map(limparEndereco).find((e) => e.id === Number(corpo.enderecoId));
      if (!end) falhar(400, 'Escolha um dos seus endereços ou cadastre um novo.');
      Object.assign(corpo, { rua: end.rua, numero: end.numero, compl: end.compl, bairro: end.bairro, ref: end.ref });
    }
  }
  /* Reenvio (a resposta se perdeu): devolve o pedido gravado ANTES de conferir de novo horário, itens e caixa */
  if (chave) {
    const ja = await pedidoPeloEnvio(db, chave, hashEnvio, donoEnvio);
    if (ja) return ja;
  }
  if (!equipe) {
    const f = loja.funcionamento(cardapio.lanchonete);
    if (f.pausada) falhar(409, 'A loja não está recebendo pedidos agora.');
    if (f.foraDoHorario) falhar(409, `A loja está fechada agora${f.abreEm ? `. Abre ${f.abreEm}` : ''}.`);
  }
  /* "local" = balcão: lançado pelo painel ou "Retirar no balcão" no cardápio */
  const retirada = corpo.modo === 'retirada';
  const modo = (equipe && corpo.modo === 'local') || retirada ? 'local' : 'entrega';
  /* Pedido do cliente (cardápio online): os itens "Somente na loja" são recusados (Etapa 3); o Lançar pedido aceita */
  const itens = montarItens(cardapio, (corpo.itens || []).map((i) => (Array.isArray(i) ? { id: i[0], qtd: i[1], extras: i[2], obs: i[3], sem: i[4], escolha: i[5], tam: i[6] } : i)), { cliente: !equipe });
  const subtotal = somaItens(itens);
  const taxa = modo === 'entrega' ? cardapio.lanchonete.taxaEntrega : 0;
  const total = arred(subtotal + taxa);
  /* Etapa 5 · lote 5: a tela manda a taxa que mostrou (taxaVista). Se a loja mudou a taxa com a tela aberta,
     recusa antes de gravar ou cobrar, para quem pede conferir o novo total. Sem o campo (tela antiga), aceita. */
  if (modo === 'entrega' && corpo.taxaVista != null && Math.round(numero(corpo.taxaVista) * 100) !== Math.round(taxa * 100)) {
    throw Object.assign(erro(409, `${taxa > 0 ? `A taxa de entrega mudou para ${moedaTexto(taxa)}` : 'A entrega passou a ser grátis'}. Confira o pedido e confirme novamente.`), { codigo: 'taxa_mudou' });
  }
  conferirSubtotalVisto(corpo.subtotalVisto, subtotal); // promoção (07/12): o preço de um item mudou com a tela aberta

  const dados = { modo, criadoEm: Date.now(), itens: itens.map(itemDoPedido), taxa }; // 7º: ingredientes tirados; 8º: vendido em promoção (07/12)
  if (chave) dados.envio = { chave, hash: hashEnvio, equipe }; // índice único pedidos_envio (fim do schema.sql)
  /* Convênio: só para o cliente conveniado. Pelo cardápio ele SEMPRE confirma com o CPF/CNPJ do convênio,
     mesmo que o aparelho esteja logado como equipe (foi assim que um pedido passou com CPF errado).
     Só o "Lançar pedido" do painel (painel: true, com login da loja) dispensa o documento. */
  const peloPainel = equipe && corpo.painel === true;
  /* "Lançar pedido" do painel: a loja só lança com o caixa de hoje aberto (o cliente pede sempre) */
  if (peloPainel) await exigirCaixa(db, { doDia: true, travar: false });
  const convenio = corpo.pag === 'convenio' && (modo === 'entrega' || retirada || peloPainel);
  if (corpo.pag === 'convenio') {
    if (!convenio) falhar(400, 'Convênio só vale para entrega, retirada ou pedido lançado pela loja.');
    const conv = await conferirConvenio(db, corpo.telefone, total, peloPainel ? null : String(corpo.cpf ?? ''));
    dados.convenio = { empresa: conv.empresa || '' };
  }
  const formasValidas = (lista) => (convenio ? [...lista, 'convenio'] : lista);
  /* Etapa 5 · lote 2: as formas ligadas do canal no cadastro (cardápio online, entrega ou balcão lançados pela loja).
     "Pago no app" só no "Já foi pago" do Lançar pedido. */
  const canalDoPedido = !equipe ? 'online' : modo === 'entrega' ? 'entrega' : 'balcao';
  const formasDoCanal = (await formasPag.doCanal(canalDoPedido, { antecipado: !!(peloPainel && corpo.pagoAntes) })).map((f) => f.codigo);
  if (modo === 'entrega') {
    const tel = soDigitos(corpo.telefone);
    if (tel.length < 10) falhar(400, 'Informe o celular com DDD.');
    const formas = formasValidas(formasDoCanal);
    if (!formas.includes(corpo.pag)) falhar(400, 'Escolha a forma de pagamento.');
    const troco = corpo.pag === 'dinheiro' && corpo.troco ? numero(corpo.troco) : null;
    if (troco !== null && !(troco >= total)) falhar(400, 'O troco precisa ser para um valor maior que o total.');
    Object.assign(dados, {
      cliente: texto(corpo.cliente, 80), telefone: formatarTelefone(tel),
      /* Rua e número chegam separados; no pedido ficam juntos ("Rua X, 120"), como a notinha e o motoboy usam */
      rua: [texto(corpo.rua, 120), texto(corpo.numero, 12)].filter(Boolean).join(', '), numero: texto(corpo.numero, 12),
      compl: texto(corpo.compl, 60), bairro: texto(corpo.bairro, 60), ref: texto(corpo.ref, 120),
      pag: corpo.pag, troco,
    });
    if (!dados.cliente || !dados.rua || !separarNumero(dados.rua).numero || !dados.bairro) falhar(400, 'Preencha o nome, a rua, o número e o bairro.');
  } else if (retirada) {
    const tel = soDigitos(corpo.telefone);
    if (tel.length < 10) falhar(400, 'Informe o celular com DDD.');
    const formas = formasValidas(formasDoCanal);
    if (!formas.includes(corpo.pag)) falhar(400, 'Escolha a forma de pagamento.');
    const troco = corpo.pag === 'dinheiro' && corpo.troco ? numero(corpo.troco) : null;
    if (troco !== null && !(troco >= total)) falhar(400, 'O troco precisa ser para um valor maior que o total.');
    Object.assign(dados, { cliente: texto(corpo.cliente, 80), telefone: formatarTelefone(tel), retirada: true, pag: corpo.pag, troco });
    if (dados.cliente.length < 2) falhar(400, 'Digite seu nome.');
  } else if (convenio) {
    /* Balcão lançado pela loja para um cliente conveniado */
    const tel = soDigitos(corpo.telefone);
    const { rows: [cli] } = await db.query('SELECT nome FROM clientes WHERE telefone = $1', [tel]);
    Object.assign(dados, { cliente: texto(corpo.cliente, 80) || cli?.nome || 'Convênio', telefone: formatarTelefone(tel), pag: 'convenio' });
  } else {
    /* Balcão lançado pela loja: o celular é opcional (para ligar se precisar e, com o WhatsApp da loja, os avisos de retirada) */
    const tel = soDigitos(corpo.telefone);
    if (tel && (tel.length < 10 || tel.length > 11)) falhar(400, 'Celular inválido: use DDD + número, ou deixe em branco.');
    Object.assign(dados, { cliente: texto(corpo.cliente, 80) || 'Retirada', pag: null, ...(tel ? { telefone: formatarTelefone(tel) } : {}) });
  }

  /* "Já foi pago" no Lançar pedido (02/12): o cliente pagou antes (ex.: Pix por telefone).
     O pagamento entra no caixa agora e o motoboy (ou a retirada) não cobra nada. Convênio não paga antes. */
  const antes = peloPainel && dados.pag !== 'convenio' && corpo.pagoAntes ? corpo.pagoAntes : null;
  let pagamentoAntes = null;
  let partesAntes = null; // pago em mais de uma forma (18/12)
  let ajusteAntes = null;
  let adiantadoAntes = null; // pago só uma parte antes (18/12)
  if (antes && antes.parcial === true && Array.isArray(antes.pagamentos) && antes.pagamentos.length) {
    /* "Já foi pago" só em parte: o resto fica para a entrega ou a retirada (em qualquer forma). Sem desconto aqui. */
    if (antes.ajuste) falhar(400, 'Para pagar só uma parte antes, não use "Cobrar outro valor". Dê o desconto no pedido antes.');
    conferirTotal(antes.esperado, total, { exigir: true });
    adiantadoAntes = await conferirPartes(antes.pagamentos, total, { canal: modo === 'entrega' ? 'entrega' : 'balcao', antecipado: true, parcial: true });
    dados.troco = null; // o troco do resto o motoboy vê na hora
  } else if (antes && Array.isArray(antes.pagamentos) && antes.pagamentos.length) {
    /* "Já foi pago" em partes (Miguel, 18/12): ex.: R$ 17 no Pix e R$ 100 em dinheiro. As partes somam o valor a cobrar;
       cada forma vira um lançamento no caixa (registrarPagoAntesPartes). O total mostrado é obrigatório. */
    ajusteAntes = conferirAjuste(total, antes.ajuste, por, usuario || perfil);
    conferirTotal(antes.esperado, total, { ajuste: antes.ajuste, exigir: true });
    partesAntes = await conferirPartes(antes.pagamentos, ajusteAntes ? ajusteAntes.cobrado : total, { canal: modo === 'entrega' ? 'entrega' : 'balcao', antecipado: true });
    Object.assign(dados, camposPagoPartes(ajusteAntes, por));
    if (dados.pag !== partesAntes[0].forma) Object.assign(dados, { pag: partesAntes[0].forma, troco: null });
  } else if (antes) {
    /* Primeiro a permissão do desconto (o atendente recebe o 403 certo), depois o total que a janela "Já foi pago" mostrava
       (esperado; revisão final). Com desconto, obrigatório (400 sem ele); no Pix e no cartão também; no dinheiro o valor
       entregue já protege. Mudou: 409 "A conta mudou". */
    ajusteAntes = conferirAjuste(total, antes.ajuste, por, usuario || perfil); // outro valor: pedidos.desconto, até o teto (Etapa 4)
    conferirTotal(antes.esperado, total, { ajuste: antes.ajuste, exigir: antes.forma !== 'dinheiro' });
    pagamentoAntes = await conferirPagamento({ forma: antes.forma, valor: ajusteAntes ? ajusteAntes.cobrado : total, recebido: antes.recebido, caixa: antes.caixa }, { canal: modo === 'entrega' ? 'entrega' : 'balcao', antecipado: true });
    Object.assign(dados, camposPago(pagamentoAntes, ajusteAntes, por));
    /* Lote 3b (revisão do lote 2): o combinado do pedido passa a ser a forma do pagamento registrado ("Já foi pago") */
    if (dados.pag !== pagamentoAntes.forma) Object.assign(dados, { pag: pagamentoAntes.forma, troco: null });
  }
  /* Lote 3b: pedido lançado pela loja no painel (o "Pago no app" do botão "Pagamento" só vale para estes) */
  if (peloPainel) dados.painel = true;
  const inserir = (c) => c.query(
    `INSERT INTO pedidos (modo, status, telefone, dispositivo, dados, total) VALUES ($1, 'novo', $2, $3, $4, $5) RETURNING *`,
    [modo, soDigitos(dados.telefone) || null, dispositivo, dados, total]);
  let pedido;
  try {
    pedido = !antes
      ? pedidoDaLinha((await inserir(db)).rows[0])
      : await db.tx(async (c) => {
        const caixa = await exigirCaixa(c, { doDia: true });
        const p = pedidoDaLinha((await inserir(c)).rows[0]);
        if (adiantadoAntes) return registrarAdiantado(c, caixa, p, adiantadoAntes, por);
        return partesAntes
          ? registrarPagoAntesPartes(c, caixa, p, partesAntes, ajusteAntes, por)
          : registrarPagoAntes(c, caixa, p, pagamentoAntes, ajusteAntes, por);
      });
  } catch (err) {
    /* Duas tentativas com a mesma chave ao mesmo tempo: a segunda esbarra no índice e devolve a que gravou */
    if (err.code !== '23505' || err.constraint !== 'pedidos_envio') throw err;
    const ja = await pedidoPeloEnvio(db, chave, hashEnvio, donoEnvio);
    if (!ja) throw err;
    return ja;
  }
  whatsapp.avisar(pedido, 'recebido'); // entrega, retirada e balcão com celular (sem celular, não envia)
  push.cliente(pedido, 'recebido');
  if (!equipe) push.equipe('pedido_novo', pedido); // pedido pelo app: avisa o administrador e o atendente
  return semEnvio(pedido);
}

/* ---------- Pedido pago antes da entrega ou da retirada ----------
   Dois caminhos feitos em paralelo em 02/12 e juntados aqui (junção com a main d29f3b4):
     • Qualidade: botão "Pagamento" do cartão → pagarPedido (campos pagoAntecipado, pagoEm, pagoPor e pagamentoMov);
     • Miguel: "Já foi pago" no Lançar pedido (criarPedido com corpo.pagoAntes) e "cliente já pagou" (campo pagoAntes).
   Os dois gravam os MESMOS campos, com os dois nomes, para todas as telas e para os pedidos já pagos em produção
   (que só têm pagoAntes). O pagamento entra no caixa na hora, por registrar() (turno marcado: só no caixa novo),
   e o id do lançamento fica em pagamentoMov: o cancelamento estorna exatamente esse lançamento (cancelarPedido). */
const jaPago = (p) => !!(p.pagoAntecipado || p.pagoAntes);
/* ---------- Pago só uma parte antes (Miguel, 18/12) ----------
   Ex.: o cliente paga R$ 80 no Pix antes e os R$ 20 que faltam na entrega (ao motoboy) ou na retirada, em qualquer forma.
   O pedido guarda adiantado { valor, em, por, pagamentos, taxa } e pagamentoMov(s) (para o estorno, como o pago antes).
   Enquanto ele está aberto, a cobrança (motoboy, retirada, Registrar pagamento) é só do que falta (aReceber).
   Com parte paga, o pedido não recebe desconto, não é editado, não é mesclado e não vai para a Frente de caixa. */
const valorAdiantado = (p) => (p.adiantado && !jaPago(p) && !['concluido', 'cancelado'].includes(p.status) ? Number(p.adiantado.valor) || 0 : 0);
const aReceber = (p) => arred(aCobrar(p) - valorAdiantado(p));
function semAdiantado(p, oQue) {
  if (valorAdiantado(p) > 0) falhar(409, `O pedido #${p.num} já tem ${reaisTexto(valorAdiantado(p))} pagos antes. ${oQue}`);
}
/* Corrida (revisão da junção): a tela de cobrar estava aberta quando a loja registrou o pagamento. Se a entrega
   ou a retirada chega com forma ou valor recebido, o pedido já pago recusa, em vez de ignorar a cobrança em silêncio. */
const JA_PAGO_NAO_COBRAR = 'Este pedido já foi pago. Não cobre o cliente de novo.';
const trouxeCobranca = ({ forma, recebido }) => !!forma || (recebido != null && recebido !== '');
const camposPago = (pagamento, ajusteValor, por) => {
  const em = Date.now();
  return {
    pagoCom: pagamento.forma, recebido: pagamento.recebido ?? null, trocoDado: pagamento.troco ?? null,
    pagoEm: em, pagoPor: por, pagoAntecipado: true, pagoAntes: { em, por }, ...(ajusteValor ? { ajusteValor } : {}),
  };
};
/* No caixa: quem recebeu foi a loja, não o motoboy ("antecipado" tira da bolsa do motoboy nos dias antigos, contas-caixa.js) */
const movimentoPago = (p, pagamento, ajusteValor, por) => ({
  tipo: p.modo === 'entrega' ? 'entrega' : 'balcao', antecipado: true, pedido: p.num,
  ref: `${p.modo === 'entrega' ? 'Entrega' : 'Retirada'} #${p.num} · ${String(p.cliente || '').replace(/^Balcão · /, '')} · pagamento antecipado`,
  ...pagamento, ...ajusteDoMovimento(ajusteValor), por,
});
/** Lança o pagamento antecipado no caixa (na transação que já travou o caixa e o pedido) e guarda o id dele no pedido */
async function registrarPagoAntes(c, caixa, p, pagamento, ajusteValor, por) {
  const m = await registrar(c, caixa, movimentoPago(p, pagamento, ajusteValor, por));
  await c.query("UPDATE pedidos SET dados = dados || jsonb_build_object('pagamentoMov', $2::text) WHERE num = $1", [p.num, m.id]);
  return { ...p, pagamentoMov: m.id };
}

/* ---------- Pago antes em mais de uma forma (Miguel, 18/12) ----------
   "Já foi pago" (Lançar pedido) e "Registrar pagamento" (botão Pagamento do cartão) também em partes, como a retirada e a
   entrega (receber em partes, 17/12): ex.: R$ 17 no Pix e R$ 100 em dinheiro. Cada forma vira um lançamento antecipado no
   caixa (o desconto ou acréscimo só no primeiro; na entrega, a taxa repartida pelas partes com taxaParte, para contar uma
   vez só). O pedido guarda pagamentoMov (o primeiro, como antes) e pagamentoMovs (todos): o cancelamento estorna TODOS no
   turno aberto, ou devolve hoje cada forma no seu caixa (devolverHoje). pagamentos/pagoCom 'misto' como nas outras partes. */
const camposPagoPartes = (ajusteValor, por) => {
  const em = Date.now();
  return { pagoEm: em, pagoPor: por, pagoAntecipado: true, pagoAntes: { em, por }, ...(ajusteValor ? { ajusteValor } : {}) };
};
/** Os ids dos lançamentos do pagamento antecipado (um ou vários) */
const refsDoPago = (p) => (Array.isArray(p.pagamentoMovs) && p.pagamentoMovs.length ? p.pagamentoMovs.map(String) : p.pagamentoMov ? [String(p.pagamentoMov)] : []);
async function registrarPagoAntesPartes(c, caixa, p, conferidas, ajusteValor, por) {
  let taxaFalta = p.modo === 'entrega' ? cent(Math.max(0, Number(p.taxa) || 0)) : 0;
  const lancados = [];
  for (const [i, x] of conferidas.entries()) {
    const extra = {};
    if (p.modo === 'entrega') {
      const t = Math.min(cent(x.valor), taxaFalta);
      taxaFalta -= t;
      extra.taxaParte = t / 100;
    }
    lancados.push(await registrar(c, caixa, { ...movimentoPago(p, x, i === 0 ? ajusteValor : null, por), ...extra }));
  }
  const mud = { ...resumoDasPartes(lancados), pagamentoMov: String(lancados[0].id), pagamentoMovs: lancados.map((m) => String(m.id)) };
  await c.query('UPDATE pedidos SET dados = dados || $2::jsonb WHERE num = $1', [p.num, mud]);
  return { ...p, ...mud };
}

/**
 * Pago só uma parte antes (18/12), ou mais uma parte de um pedido que já tinha parte paga. Lança cada forma no caixa (como o
 * pago antes; na entrega, a taxa vai nas primeiras partes até completar, contando o que já foi), soma ao adiantado e, se
 * completou o valor a cobrar, o pedido passa a ser "já pago" (os mesmos campos do pago antes, com todas as partes).
 */
async function registrarAdiantado(c, caixa, p, conferidas, por) {
  const ant = p.adiantado && !jaPago(p) ? p.adiantado : null;
  const taxaPedido = p.modo === 'entrega' ? cent(Math.max(0, Number(p.taxa) || 0)) : 0;
  let taxaFeita = Number(ant?.taxa) || 0;
  const ajusteValor = ant ? null : ajusteDoPedido(p); // o desconto ou acréscimo do pedido vai no primeiro lançamento
  const lancados = [];
  for (const [i, x] of conferidas.entries()) {
    const extra = {};
    if (p.modo === 'entrega') {
      const t = Math.min(cent(x.valor), Math.max(0, taxaPedido - taxaFeita));
      taxaFeita += t;
      extra.taxaParte = t / 100;
    }
    lancados.push(await registrar(c, caixa, { ...movimentoPago(p, x, i === 0 ? ajusteValor : null, por), ...extra }));
  }
  const todos = [...(ant?.pagamentos || []), ...lancados.map(pagamentoDoPedido)];
  const movs = [...refsDoPago(p).filter(() => !!ant), ...lancados.map((m) => String(m.id))];
  const valor = arred(todos.reduce((s2, x) => s2 + Number(x.valor), 0));
  const agora = Date.now();
  let mud;
  if (Math.abs(valor - aCobrar(p)) < 0.005) {
    /* Completou: vira "já pago" (o motoboy e a retirada não cobram mais nada) */
    mud = { ...resumoDasPartes(todos), pagoEm: agora, pagoPor: por, pagoAntecipado: true, pagoAntes: { em: agora, por },
      ...(ajusteDoPedido(p) ? { ajusteValor: ajusteDoPedido(p) } : {}), pagamentoMov: movs[0], pagamentoMovs: movs, adiantado: null, recebendo: null };
  } else {
    mud = { adiantado: { valor, em: ant?.em ?? agora, por: ant?.por ?? por, pagamentos: todos, taxa: taxaFeita, ...(ant ? { ultimoEm: agora, ultimoPor: por } : {}) },
      pagamentoMov: movs[0], pagamentoMovs: movs, ...(ajusteValor ? { ajusteValor } : {}), recebendo: null };
  }
  await c.query('UPDATE pedidos SET dados = (dados || $2::jsonb) - \'recebendo\' WHERE num = $1', [p.num, mud]);
  const { recebendo: _r, ...resto } = mud;
  return { ...p, ...resto };
}
/** Depois de receber o que faltava (entrega ou retirada): o pedido mostra todas as partes, as de antes e as de agora */
async function juntarComAdiantado(c, p, ant, lancados) {
  const todos = [...(ant.pagamentos || []), ...lancados.map(pagamentoDoPedido)];
  const mud = resumoDasPartes(todos);
  await c.query('UPDATE pedidos SET dados = dados || $2::jsonb WHERE num = $1', [p.num, mud]);
  return { ...p, ...mud };
}

/** Roda fn na transação de quem chama (c) ou numa nova (receber várias contas juntas: tudo ou nada, 07/12) */
const emTx = (c, fn) => (c ? fn(c) : db.tx(fn));

/** Muda o pedido dentro de uma transação, com ele travado. */
async function alterarPedido(c, num, fn) {
  if (!Number.isInteger(Number(num))) falhar(404, 'Pedido não encontrado.');
  const { rows } = await c.query('SELECT * FROM pedidos WHERE num = $1 FOR UPDATE', [Number(num)]);
  if (!rows[0]) falhar(404, `Pedido #${num} não encontrado.`);
  const p = pedidoDaLinha(rows[0]);
  const mudancas = await fn(p);
  const novo = { ...p, ...mudancas };
  const { num: _n, status, total, ...dados } = novo;
  await c.query('UPDATE pedidos SET status = $2, dados = $3, atualizado_em = now() WHERE num = $1', [p.num, status, dados]);
  return semEnvio(novo); // a chave de envio (Lote 3C) fica gravada, mas não volta para a tela
}

/* ---------- Botão "Pagamento" do cartão do pedido (regra do dono, 02/12/2026) ----------
   Entrega e retirada. Enquanto o pedido não foi pago:
     • o ADMINISTRADOR aplica desconto ou acréscimo (R$ ou %, com motivo): o valor a cobrar muda em todas as telas;
     • o ADMINISTRADOR ou o ATENDENTE registra o pagamento a qualquer momento (o cliente pagou antes do fim):
       o valor entra no caixa na hora e, na entrega ou na retirada, nada mais é cobrado.
   No pagamento, o desconto ou acréscimo vira o "ajuste" do item 20 (caixa, bolsas e relatório continuam iguais).
   Pedido pago e depois cancelado: o pagamento é estornado no caixa (cancelarPedido). */
const difAjuste = (a) => (a ? (a.tipo === 'acrescimo' ? a.valor : -a.valor) : 0);
const aCobrar = (p) => arred(Number(p.total) + difAjuste(p.ajustePedido));
const ajusteDoPedido = (p) => (p.ajustePedido
  ? { total: arred(Number(p.total)), cobrado: aCobrar(p), diferenca: arred(difAjuste(p.ajustePedido)), motivo: p.ajustePedido.motivo, por: p.ajustePedido.por, em: p.ajustePedido.em, doPedido: true,
    ...(p.ajustePedido.semTeto ? { semTeto: true } : {}) } // 07/12: dado por quem não tem teto (a correção conta o teto a mais)
  : null);
const NOME_AJUSTE = { desconto: 'desconto', acrescimo: 'acréscimo' };

/** Pedido ainda aberto para mudar o valor ou receber: nem pago, nem concluído, nem cancelado */
function exigirEmAberto(p, acao) {
  if (p.status === 'cancelado') falhar(409, `O pedido #${p.num} foi cancelado.`);
  if (p.status === 'concluido' || p.pagoCom || jaPago(p)) falhar(409, `O pagamento do pedido #${p.num} já foi registrado. Não é possível ${acao}.`);
}

/** Desconto ou acréscimo no pedido. corpo: { tipo: 'desconto' | 'acrescimo', modo: 'valor' | 'percentual', valor, motivo } ou { remover: true }.
    Etapa 4: administrador, ou quem tem pedidos.desconto (o desconto até o teto em %; o acréscimo até R$ 200, como sempre). */
async function ajustarPedido(num, { tipo, modo, valor, motivo, remover } = {}, por, perfil, usuario = null) {
  const quem = usuario || perfil;
  if (!podeAjustar(quem)) falhar(403, SO_ADMIN_AJUSTA);
  return db.tx((c) => alterarPedido(c, num, async (p) => {
    exigirEmAberto(p, 'alterar o valor');
    semAdiantado(p, 'Não é possível dar desconto ou acréscimo depois de receber uma parte.');
    if (p.pag === 'convenio') falhar(400, 'Pedidos de convênio não recebem desconto ou acréscimo nesta tela. Utilize a página Convênios no recebimento.');
    const antes = p.ajustePedido || null;
    const historico = [...(p.ajustePedidoHistorico || [])];
    if (remover) {
      if (!antes) falhar(400, 'Este pedido não possui desconto nem acréscimo.');
      historico.push({ em: Date.now(), por, antes, depois: null });
      return { ajustePedido: null, ajustePedidoHistorico: historico };
    }
    if (!NOME_AJUSTE[tipo]) falhar(400, 'Informe se é desconto ou acréscimo.');
    const nome = NOME_AJUSTE[tipo];
    const total = Number(p.total);
    const n = numero(valor);
    const percentual = modo === 'percentual' ? n : null;
    if (percentual !== null && !(percentual > 0 && percentual < 100)) falhar(400, 'Informe uma porcentagem maior que 0 e menor que 100.');
    const v = percentual !== null ? arred((total * percentual) / 100) : n;
    if (!(v > 0)) falhar(400, `Informe o valor do ${nome}.`);
    if (tipo === 'desconto' && v > total - 0.01) falhar(400, `O desconto deve ser menor que o valor do pedido (R$ ${total.toFixed(2).replace('.', ',')}).`);
    if (tipo === 'acrescimo' && v > MAX_A_MAIS) falhar(400, `O acréscimo não pode passar de R$ ${MAX_A_MAIS},00.`);
    if (tipo === 'desconto') conferirTeto(quem, total, arred(total - v));
    const porque = texto(motivo, 200);
    if (porque.length < 3) falhar(400, `Informe o motivo do ${nome}.`);
    /* Lote 6b: desconto em R$ dado por quem tem teto guarda o teto (editar o pedido depois não pode fazê-lo passar dele) */
    const tetoDeQuem = tipo === 'desconto' && percentual === null ? limiteDe(quem, total)?.teto ?? null : null;
    /* 07/12: desconto de quem não tem teto fica marcado (semTeto): é o desconto já autorizado na correção de pagamento */
    const ajustePedido = { tipo, valor: v, ...(percentual !== null ? { percentual } : {}), ...(tetoDeQuem !== null ? { teto: tetoDeQuem } : {}),
      ...(tipo === 'desconto' ? semTetoDe(quem) : {}), motivo: porque, por, em: Date.now() };
    historico.push({ em: ajustePedido.em, por, antes, depois: ajustePedido });
    return { ajustePedido, ajustePedidoHistorico: historico };
  }));
}

/**
 * Administrador ou atendente: registra o pagamento antes do fim (o cliente pagou no balcão, no Pix...).
 * ajuste (opcional, "cobrar outro valor" da janela de pagamento): só o administrador (lote 2).
 * Sem ele, vale o desconto ou acréscimo do pedido (botão "Pagamento").
 */
/* pagamentos (18/12): [{ forma, valor, recebido, caixa }] em mais de uma forma (registrarPagoAntesPartes) */
/* parcial (18/12): as partes podem somar menos que o valor a cobrar; o resto fica para a entrega ou a retirada (adiantado).
   Pedido que já tem parte paga: cobra só o que falta (aReceber); completou, vira "já pago" (registrarAdiantado). */
async function pagarPedido(num, { forma, recebido, ajuste, caixa: noCaixa, esperado, pagamentos: partes, parcial = false } = {}, por, perfil = '', usuario = null, { c: tx = null } = {}) {
  const variasFormas = Array.isArray(partes) && partes.length > 0;
  return emTx(tx, async (c) => {
    const caixa = await exigirCaixa(c); // caixa primeiro, depois o pedido (mesma ordem de sempre)
    let pagamento, ajusteValor;
    let conferidas = null;
    let adiantar = null; // pago só uma parte (ou o resto de quem já tinha parte paga)
    const p = await alterarPedido(c, num, async (atual) => {
      exigirEmAberto(atual, 'registrar outro pagamento');
      if (atual.pag === 'convenio') falhar(400, 'Pedidos de convênio são pagos no fechamento do convênio, não no pedido.');
      /* Etapa 3: aviso "em recebimento" de outra pessoa e o total que a tela mostrava (Contas para receber) */
      conferirRecebendo(atual, usuario || { nome: por }, `O pedido #${atual.num} está sendo recebido`);
      conferirEsperado(esperado, aReceber(atual));
      const canal = atual.modo === 'entrega' ? 'entrega' : 'balcao';
      if (parcial === true || valorAdiantado(atual) > 0) {
        if (ajuste) falhar(400, 'Com pagamento em parte, não use "Cobrar outro valor". Dê o desconto no pedido antes de receber.');
        if (parcial === true && !variasFormas) falhar(400, 'Informe as formas do pagamento.');
        adiantar = variasFormas
          ? await conferirPartes(partes, aReceber(atual), { c, canal, antecipado: true, parcial: parcial === true })
          : [await conferirPagamento({ forma, valor: aReceber(atual), recebido, caixa: noCaixa }, { canal, antecipado: true, c })];
        if (!atual.painel) for (const x of adiantar) if ((await formasPag.tipo(x.forma, { c })) === 'app') falhar(400, 'Pago no app só vale para pedidos de outros apps lançados pela loja no painel.');
        conferirTotal(esperado, aReceber(atual), { exigir: true });
        return { recebendo: undefined };
      }
      ajusteValor = conferirAjuste(atual.total, ajuste, por, usuario || perfil) || ajusteDoPedido(atual);
      if (variasFormas) {
        conferidas = await conferirPartes(partes, ajusteValor ? ajusteValor.cobrado : atual.total, { c, canal: atual.modo === 'entrega' ? 'entrega' : 'balcao', antecipado: true });
        if (!atual.painel) for (const x of conferidas) if ((await formasPag.tipo(x.forma, { c })) === 'app') falhar(400, 'Pago no app só vale para pedidos de outros apps lançados pela loja no painel.');
        conferirTotal(esperado, aCobrar(atual), { ajuste, exigir: true });
        return { ...camposPagoPartes(ajusteValor, por), recebendo: undefined };
      }
      pagamento = await conferirPagamento({ forma, valor: ajusteValor ? ajusteValor.cobrado : atual.total, recebido, caixa: noCaixa }, { canal: atual.modo === 'entrega' ? 'entrega' : 'balcao', antecipado: true, c });
      /* Lote 3b (decisão do dono): "Pago no app" só para pedido de outro app lançado pela loja no painel, não para o do cardápio online */
      if (!atual.painel && (await formasPag.tipo(pagamento.forma, { c })) === 'app') falhar(400, 'Pago no app só vale para pedidos de outros apps lançados pela loja no painel.');
      /* Revisão: o total mostrado é obrigatório com desconto e no Pix e no cartão (o valor da maquininha foi o da tela) */
      conferirTotal(esperado, aCobrar(atual), { ajuste, exigir: pagamento.forma !== 'dinheiro' });
      return { ...camposPago(pagamento, ajusteValor, por), recebendo: undefined };
    });
    if (adiantar) return registrarAdiantado(c, caixa, p, adiantar, por);
    return conferidas ? registrarPagoAntesPartes(c, caixa, p, conferidas, ajusteValor, por) : registrarPagoAntes(c, caixa, p, pagamento, ajusteValor, por);
  });
}

/**
 * Notinha impressa (revisão do perfil Cozinha, decisão do dono de 07/12): o pedido com o que o cupom usa (cliente, endereço,
 * celular, itens com o preço, taxa, total, forma, troco, desconto e o que já foi pago). Para a tela de quem não vê os valores
 * montar a notinha completa que vai com a sacola. Só os campos do cupom (alertas.js, partesCupom): sem históricos nem quem fez.
 * soDoQuadro (quem não vê valores; conferência de 07/12): só os pedidos do quadro de agora, com o mesmo critério do /estado
 * (PEDIDOS_DO_DIA desde o começo do turno) e em Novos, Em preparo ou Pronto (Pronto: imprimir de novo). Fora disso, a mesma
 * resposta de pedido inexistente (404), para não dar pista: sem isso, a pessoa percorreria 1, 2, 3… e leria o histórico
 * inteiro, com celular, endereço e valores.
 */
const NAO_ACHOU = 'Pedido não encontrado.';
async function pedidoParaImpressao(num, { soDoQuadro = false } = {}) {
  const n = Number(num);
  if (!Number.isSafeInteger(n)) falhar(404, NAO_ACHOU);
  let linha;
  if (soDoQuadro) {
    const { PEDIDOS_DO_DIA, comecoDoTurno } = require('./estado');
    ({ rows: [linha] } = await db.query(`SELECT * FROM pedidos WHERE ${PEDIDOS_DO_DIA} AND num = $2 AND status IN ('novo', 'preparo', 'pronto')`, [await comecoDoTurno(), n]));
  } else ({ rows: [linha] } = await db.query('SELECT * FROM pedidos WHERE num = $1', [n]));
  if (!linha) falhar(404, NAO_ACHOU);
  const p = pedidoDaLinha(linha);
  const campos = ['num', 'status', 'modo', 'origem', 'criadoEm', 'cliente', 'telefone', 'rua', 'numero', 'compl', 'bairro', 'ref', 'itens', 'taxa', 'total',
    'pag', 'troco', 'pagoCom', 'pagoAntecipado', 'recebido', 'trocoDado'];
  const r = Object.fromEntries(campos.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]));
  if (p.ajustePedido) r.ajustePedido = { tipo: p.ajustePedido.tipo, valor: p.ajustePedido.valor };
  if (p.ajusteValor) r.ajusteValor = { cobrado: p.ajusteValor.cobrado, diferenca: p.ajusteValor.diferenca };
  if (p.pagoAntes) r.pagoAntes = { em: p.pagoAntes.em ?? null };
  if (p.convenio) r.convenio = { empresa: p.convenio.empresa || '' };
  if (valorAdiantado(p) > 0) r.adiantado = { valor: p.adiantado.valor, pagamentos: (p.adiantado.pagamentos || []).map((x) => ({ forma: x.forma, valor: x.valor })) }; // 18/12
  if (Array.isArray(p.pagamentos)) r.pagamentos = p.pagamentos.map((x) => ({ forma: x.forma, valor: x.valor, ...(x.recebido != null ? { recebido: x.recebido, troco: x.troco ?? 0 } : {}) }));
  return r;
}

/** Lote 10: todos os itens do pedido são sem cozinha (item fora do cardápio conta como cozinha) */
const pedidoSemCozinha = (cardapio, p) => (p.itens || []).length > 0 && p.itens.every((i) => { const prod = cardapio.produtos.find((x) => x.id === Number(i[0])); return !!prod && !vaiParaCozinha(prod); });

/** Painel: aceitar (preparo), marcar pronto e, no balcão, cliente retirou. */
const STATUS_AVANCAR = ['novo', 'preparo', 'pronto'];
/* pagamentos (Etapa 3): a retirada pronta paga na hora em várias formas ([{ forma, valor, recebido, caixa }]),
   pela Frente de caixa (Contas para receber). Sem ele, uma forma só (forma, recebido), como antes. */
/* tx e semAviso (receber várias contas juntas, 07/12): dentro da transação de quem chama, e o WhatsApp fica com ele (depois de gravar) */
async function avancarPedido(num, { forma, recebido, ajuste, caixa: noCaixa, de, esperado, pagamentos: partes } = {}, por = '', perfil = '', usuario = null, { c: tx = null, semAviso = false } = {}) {
  /* "de": o status que a tela mostrava. Sem ele, dois aparelhos tocando "Aceitar" juntos
     faziam o pedido pular de "novo" direto para "pronto" (o segundo toque avançava de novo). */
  if (!STATUS_AVANCAR.includes(de)) falhar(400, 'A tela está desatualizada. Atualize a página e tente novamente.');
  /* Perfil Cozinha (07/12, PLANO seção 26): sem "Ver valores dos pedidos", Iniciar e Marcar pronto; a retirada (que recebe) não */
  if (de === 'pronto' && usuario && !require('./permissoes').veValores(usuario)) falhar(403, 'Seu acesso não mostra os valores dos pedidos. Chame quem recebe no caixa.');
  const variasFormas = Array.isArray(partes) && partes.length > 0;
  const pedido = await emTx(tx, async (c) => {
    /* Balcão/retirada: quando o cliente retira, o pagamento entra no caixa (como a entrega e a mesa) */
    /* Sem caixa aberto, a loja não mexe no pedido. Para ACEITAR, o caixa tem que ser de hoje. */
    const caixa = await exigirCaixa(c); // trava o caixa antes do pedido, na mesma ordem da entrega
    let pagamento = null;
    let conferidas = null; // várias formas
    let ajusteValor = null;
    let ant = null; // parte paga antes (18/12): na retirada, cobra só o que falta
    const p = await alterarPedido(c, num, async (atual) => {
      if (atual.status !== de) falhar(409, `O pedido #${atual.num} já mudou em outro aparelho. A tela vai atualizar.`);
      if (atual.status === 'novo') {
        const s = turno.situacao(caixa.dados);
        if (s.caixa === 'atrasado') falhar(409, turno.mensagemAtrasado(s));
        /* Estoque (ajuste 80): os ingredientes da ficha técnica saem agora, junto com o aceite */
        const baixa = loja.baixaAutomatica() ? await estoque.baixarPedido(c, loja.obter().cardapio, atual, por) : null; // modo manual: não baixa
        /* Lote 10: entrega ou retirada em que TODOS os itens são sem cozinha (ex.: só bebidas) não espera a cozinha: ao
           aceitar, o pedido já fica pronto. Ele continua nascendo em Novos (a loja aceita, com o caixa de hoje, como sempre). */
        const agoraAceito = Date.now();
        const soSemCozinha = pedidoSemCozinha(loja.obter().cardapio, atual);
        return { status: soSemCozinha ? 'pronto' : 'preparo', aceitoEm: agoraAceito, ...(soSemCozinha ? { prontoEm: agoraAceito, semCozinha: true } : {}), ...(baixa ? { estoque: baixa } : {}) };
      }
      if (atual.status === 'preparo') return { status: 'pronto', prontoEm: Date.now() };
      if (atual.status === 'pronto' && atual.modo === 'local') {
        /* Já pago antes (botão "Pagamento" ou "Já foi pago"): o cliente só retira, nada é cobrado de novo */
        if (jaPago(atual)) {
          if (trouxeCobranca({ forma, recebido }) || variasFormas) falhar(409, JA_PAGO_NAO_COBRAR);
          return { status: 'concluido', entregueEm: Date.now(), retiradoPor: por, recebendo: undefined };
        }
        /* Etapa 3: aviso "em recebimento" de outra pessoa e o total que a tela mostrava (Contas para receber) */
        conferirRecebendo(atual, usuario || { nome: por }, `O pedido #${atual.num} está sendo recebido`);
        conferirEsperado(esperado, atual.pag === 'convenio' ? atual.total : aReceber(atual));
        if (variasFormas && atual.pag === 'convenio') falhar(400, 'Pedidos de convênio não são pagos na retirada.');
        if (valorAdiantado(atual) > 0) {
          if (ajuste) falhar(400, 'Este pedido já tem parte paga antes: receba só o que falta, sem "Cobrar outro valor".');
          ant = atual.adiantado;
        }
        /* Desconto ou valor a mais (item 20): não vale no convênio, que não cobra na hora */
        ajusteValor = atual.pag === 'convenio' || ant ? null : (conferirAjuste(atual.total, ajuste, por, usuario || perfil) || ajusteDoPedido(atual)); // sem outro valor na hora, vale o desconto ou acréscimo do pedido
        const cobrar = ant ? aReceber(atual) : ajusteValor ? ajusteValor.cobrado : atual.total;
        /* Várias formas (Etapa 3): as partes somam o valor a cobrar, em centavos; os campos do pedido vêm depois de lançar */
        if (variasFormas) {
          conferidas = await conferirPartes(partes, cobrar, { c });
          conferirTotal(esperado, aReceber(atual), { ajuste, exigir: true }); // revisão: o total mostrado é obrigatório
          return { status: 'concluido', entregueEm: Date.now(), retiradoPor: por, ...(ajusteValor ? { ajusteValor } : {}), recebendo: undefined };
        }
        pagamento = atual.pag === 'convenio' ? { forma: 'convenio', valor: atual.total } : await conferirPagamento({ forma, valor: cobrar, recebido, caixa: noCaixa }, { canal: 'balcao', c });
        /* Revisão: o total mostrado é obrigatório com desconto e no Pix e no cartão (convênio não cobra na hora) */
        if (atual.pag !== 'convenio') conferirTotal(esperado, aReceber(atual), { ajuste, exigir: pagamento.forma !== 'dinheiro' });
        return { status: 'concluido', entregueEm: Date.now(), pagoCom: pagamento.forma, recebido: pagamento.recebido ?? null, trocoDado: pagamento.troco ?? null, retiradoPor: por, ...(ajusteValor ? { ajusteValor } : {}), recebendo: undefined };
      }
      falhar(409, `O pedido #${atual.num} já mudou em outro aparelho. A tela vai atualizar.`);
    });
    const refRetirada = `Retirada #${p.num} · ${String(p.cliente || '').replace(/^Balcão · /, '')}`;
    if (pagamento) {
      const m = await registrar(c, caixa, { tipo: 'balcao', pedido: p.num, ref: refRetirada, ...pagamento, ...ajusteDoMovimento(ajusteValor), ...(pagamento.forma === 'convenio' ? { telefone: soDigitos(p.telefone), cliente: p.cliente } : {}), por });
      if (ant) return juntarComAdiantado(c, p, ant, [m]); // 18/12: as partes de antes e a de agora
    }
    if (conferidas) {
      /* Um pagamento por forma (o desconto ou acréscimo só no primeiro, como na mesa); o pedido guarda as partes */
      const lancados = [];
      for (const [i, x] of conferidas.entries()) lancados.push(await registrar(c, caixa, { tipo: 'balcao', pedido: p.num, ref: refRetirada, ...x, ...(i === 0 ? ajusteDoMovimento(ajusteValor) : {}), por }));
      if (ant) return juntarComAdiantado(c, p, ant, lancados);
      const mud = resumoDasPartes(lancados);
      await c.query('UPDATE pedidos SET dados = dados || $2::jsonb WHERE num = $1', [p.num, mud]);
      return { ...p, ...mud };
    }
    return p;
  });
  /* Mensagem certa para cada tipo: entrega (preparo; saiu e entregue vêm do motoboy) e retirada no balcão */
  const tipo = pedido.modo === 'entrega'
    ? ({ preparo: 'preparo' }[pedido.status] || (de === 'novo' ? 'preparo' : undefined)) // aceito já pronto (Lote 10): o cliente recebe o "em preparo" de sempre
    : { preparo: 'preparo_balcao', pronto: 'pronto_balcao', concluido: 'retirado' }[pedido.status];
  if (tipo && !semAviso) whatsapp.avisar(pedido, tipo);
  if (tipo && !semAviso) push.cliente(pedido, tipo);
  if (pedido.modo === 'entrega' && pedido.status === 'pronto') push.equipe('entrega_pronta', pedido); // avisa os entregadores
  return pedido;
}

/**
 * Painel: editar um pedido que ainda está em NOVOS (Miguel, 02/12). Ex.: o cliente ligou para trocar
 * o lanche ou pôr mais um refrigerante. Só antes de aceitar: depois do aceite a notinha já saiu para a cozinha.
 * Troca a lista de itens (preço do cardápio de agora) e, na entrega/retirada paga na hora, a forma de pagamento e o troco.
 * O cliente, o endereço e a taxa de entrega ficam como estavam. Guarda quem editou e como estava antes.
 */
const moedaTexto = (v) => `R$ ${Number(v).toFixed(2).replace('.', ',')}`;
/**
 * Limite em % de quem edita um pedido com desconto em R$ (07/12): administrador → null (livre); quem tem "Dar desconto ou
 * acréscimo" → o teto dele (null num perfil antigo sem limite); quem não tem a permissão → 0 (não faz o desconto crescer).
 */
const tetoDaEdicao = (usuario) => (usuario?.perfil === 'admin' ? null : !podeAjustar(usuario) ? 0 : limiteDe(usuario, 1)?.teto ?? null);
/* usuario (07/12): quem edita, obrigatório (o limite do desconto é o dele) */
async function editarPedido(num, corpo = {}, por = '', usuario = null) {
  if (!usuario) falhar(403, 'Não foi possível identificar quem está editando o pedido. Entre de novo e tente novamente.');
  const { cardapio } = loja.obter();
  return db.tx(async (c) => {
    let mudou = null;
    const p = await alterarPedido(c, num, async (atual) => {
      if (atual.status !== 'novo') falhar(409, `O pedido #${atual.num} já foi iniciado e não pode mais ser editado. A tela será atualizada.`);
      /* Já pago antes (02/12): o valor já entrou no caixa; mudar o total deixaria o caixa errado */
      if (jaPago(atual)) falhar(409, `O pedido #${atual.num} já foi pago. Para mudar os itens, cancele o pedido (o pagamento é estornado no caixa) e lance novamente.`);
      semAdiantado(atual, 'Para mudar os itens, cancele o pedido (o que foi pago é estornado no caixa) e lance novamente.');
      /* O que o cliente já tinha pedido pode continuar no pedido, mesmo que tenha esgotado depois */
      const jaTinha = (atual.itens || []).map((i) => Number(i[0]));
      const tamanhosQueTinha = (atual.itens || []).map((i) => `${Number(i[0])}|${i[5]}`); // o nome do item leva o tamanho
      /* Decisão do Lucas (07/12, "Mantém o preço do pedido"): o que já estava no pedido e não foi mexido fica com o preço
         com que foi pedido (o gravado, nunca o da tela); só o item novo ou alterado entra com o preço de agora */
      const itens = manterPrecosDoPedido(atual.itens, montarItens(cardapio, (corpo.itens || []).map((i) => (Array.isArray(i) ? { id: i[0], qtd: i[1], extras: i[2], obs: i[3], sem: i[4], escolha: i[5], tam: i[6] } : i)), { aceitarEsgotados: jaTinha, aceitarTamanhos: tamanhosQueTinha }));
      const taxa = atual.modo === 'entrega' ? Number(atual.taxa ?? cardapio.lanchonete.taxaEntrega) || 0 : 0;
      const total = arred(somaItens(itens) + taxa);
      const mudancas = { itens: itens.map(itemDoPedido) };
      /* Desconto ou acréscimo do pedido (botão "Pagamento", junção com a main): em %, acompanha o novo total;
         o desconto precisa continuar menor que o pedido. O troco é conferido com o valor a cobrar. */
      let ajustePedido = atual.ajustePedido || null;
      if (ajustePedido?.percentual) {
        const antesAjuste = ajustePedido;
        ajustePedido = { ...ajustePedido, valor: arred((total * ajustePedido.percentual) / 100) };
        mudancas.ajustePedido = ajustePedido;
        /* Histórico do desconto ou acréscimo (revisão da junção): o valor novo fica registrado, com quem e quando,
           no mesmo formato de ajustarPedido ({ em, por, antes, depois }) e o motivo "Pedido editado" */
        if (antesAjuste.valor !== ajustePedido.valor) {
          mudancas.ajustePedidoHistorico = [...(atual.ajustePedidoHistorico || []), { em: Date.now(), por, antes: antesAjuste, depois: ajustePedido, motivo: 'Pedido editado' }];
        }
      }
      /* Desconto em R$ e edição (regra final do dono, 07/12, depois da revisão): o limite é sempre o de QUEM EDITA
         (tetoDaEdicao); o teto guardado no desconto não vale aqui. Só trava quando o desconto CRESCE em % (o pedido diminui:
         o mesmo R$ pesa mais) e, depois de editar, passa desse limite. Acrescentar item (o % cai) ou editar sem mudar o
         total passa sempre. Em %, o desconto acompanha o total. */
      const teto = tetoDaEdicao(usuario);
      const cresceEmPercentual = total < Number(atual.total) - 0.005;
      if (ajustePedido?.tipo === 'desconto' && !ajustePedido.percentual && teto != null && cresceEmPercentual && ajustePedido.valor > arred((total * teto) / 100) + 0.005) {
        falhar(409, teto === 0 && !podeAjustar(usuario)
          ? 'Remova ou altere o desconto antes de editar o pedido: com o pedido menor, ele passaria a pesar mais, e seu acesso não permite dar desconto.'
          : `Remova ou altere o desconto antes de editar o pedido: ele passaria do limite de ${Number(teto).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%.`);
      }
      if (ajustePedido?.tipo === 'desconto' && ajustePedido.valor > total - 0.01) falhar(409, `O desconto do pedido #${atual.num} (${moedaTexto(ajustePedido.valor)}) ficaria maior que o novo total. Remova ou altere o desconto antes de editar.`);
      const cobrar = arred(total + difAjuste(ajustePedido));
      /* Pagamento: só quando o pedido já tem uma forma (entrega e retirada do cardápio). Balcão da loja paga na retirada. */
      if (atual.pag === 'convenio') {
        /* Convênio: o pedido já conta no "em aberto"; confere só a diferença com o limite */
        if (total > atual.total) await conferirConvenio(c, atual.telefone, arred(total - atual.total), null);
      } else if (atual.pag) {
        const formas = (await formasPag.doCanal(atual.modo === 'entrega' ? 'entrega' : 'balcao', { c })).map((f) => f.codigo); // Etapa 5 · lote 2: do cadastro
        const pag = corpo.pag === undefined ? atual.pag : corpo.pag;
        if (!formas.includes(pag) && pag !== atual.pag) falhar(400, 'Escolha a forma de pagamento.');
        const troco = pag === 'dinheiro' ? (corpo.troco === undefined ? atual.troco : (corpo.troco ? numero(corpo.troco) : null)) : null;
        if (troco != null && !(troco >= cobrar)) falhar(400, `O troco é para ${moedaTexto(troco)}, mas o pedido agora custa ${moedaTexto(cobrar)}. Altere o valor do troco ou deixe o campo vazio.`);
        Object.assign(mudancas, { pag, troco: troco ?? null });
      }
      const antes = { em: Date.now(), por, itens: atual.itens, total: atual.total, ...(atual.pag ? { pag: atual.pag, troco: atual.troco ?? null } : {}) };
      mudou = { total };
      return { ...mudancas, editadoEm: antes.em, editadoPor: por, edicoes: [...(atual.edicoes || []), antes].slice(-5) };
    });
    await c.query('UPDATE pedidos SET total = $2 WHERE num = $1', [p.num, mudou.total]);
    return { ...p, total: mudou.total };
  });
}

/* ---------- Mesclar pedidos (Miguel, 11/12) ----------
   O cliente fez um pedido, esqueceu a Coca e fez outro só com ela: na página Pedidos, a loja junta os dois num pedido só.
   POST /pedidos/:num/mesclar { com, pag, troco }. Regras:
     • os dois do mesmo cliente (mesmo celular; pedido sem celular, lançado pela loja, também pode), em Novos, Em preparo ou
       Pronto, sem pagamento registrado, sem desconto/acréscimo e sem ninguém recebendo no caixa; convênio só com convênio;
     • FICA o pedido de entrega (se um dos dois for entrega) ou, entre dois iguais, o mais antigo (número menor). O outro
       SAI: é encerrado como cancelado, com o motivo "Mesclado no pedido #N" e a marca juntadoNo (não conta como cancelamento
       nos relatórios, não manda o "cancelado" no WhatsApp e não devolve estoque: o que saiu do estoque passa para o que fica);
     • taxa de entrega uma vez só (a do pedido que fica); total = itens dos dois + essa taxa;
     • status: os dois em Novos → Novos. Um já aceito → o pedido fica aceito: Em preparo, ou Pronto se os itens que ainda não
       tinham sido aceitos não vão para a cozinha (ex.: só a Coca). Os dois aceitos → Em preparo se um ainda está em preparo;
     • pagamento: o do pedido que fica (ou o escolhido na janela); troco "para" conferido com o novo total.
   No pedido que fica: dados.juntados [{ num, em, por, itens, total, taxa, modo, status, pag, troco, antes }]. */
const ORDEM_MESCLAR = { novo: 0, preparo: 1, pronto: 2 };
const taxaDe = (p) => (p.modo === 'entrega' ? Number(p.taxa ?? 0) || 0 : 0);
/** Por que este pedido não pode ser mesclado (texto para a tela), ou null */
function motivoNaoMescla(p, usuario) {
  if (p.origem === 'frente') return `O pedido #${p.num} é uma venda da Frente de caixa e não pode ser mesclado.`;
  if (p.status === 'rota') return `O pedido #${p.num} já saiu para entrega e não pode ser mesclado.`;
  if (p.status === 'cancelado') return `O pedido #${p.num} foi cancelado.`;
  if (!(p.status in ORDEM_MESCLAR)) return `O pedido #${p.num} já foi finalizado.`;
  if (jaPago(p) || p.pagoCom) return `O pedido #${p.num} já foi pago. Pedidos pagos não podem ser mesclados.`;
  if (valorAdiantado(p) > 0) return `O pedido #${p.num} já tem parte paga. Pedidos pagos não podem ser mesclados.`;
  if (p.ajustePedido) return `O pedido #${p.num} tem ${p.ajustePedido.tipo === 'acrescimo' ? 'acréscimo' : 'desconto'}. Remova pelo botão "Pagamento" antes de mesclar.`;
  const r = recebendoValido(p);
  if (r && r.quem !== quemE(usuario)) return `O pedido #${p.num} está sendo recebido no caixa por ${r.por}.`;
  return null;
}
/** Qual fica: entrega antes de retirada; entre dois iguais, o mais antigo */
const ordemDeFicar = (a, b) => ((a.modo === 'entrega') !== (b.modo === 'entrega') ? (a.modo === 'entrega' ? [a, b] : [b, a]) : a.num < b.num ? [a, b] : [b, a]);

async function mesclarPedidos(num, corpo = {}, por = '', usuario = null) {
  if (!usuario) falhar(403, 'Não foi possível identificar quem está mesclando. Entre de novo e tente novamente.');
  const nA = Number(num);
  const nB = Number(corpo.com);
  if (!Number.isSafeInteger(nA) || !Number.isSafeInteger(nB)) falhar(400, 'Escolha o pedido que vai ser mesclado.');
  if (nA === nB) falhar(400, 'Escolha outro pedido: um pedido não pode ser mesclado com ele mesmo.');
  const { cardapio } = loja.obter();
  let saiu = null;
  const pedido = await db.tx(async (c) => {
    /* Os dois travados, sempre na mesma ordem (número menor primeiro): dois aparelhos ao mesmo tempo não se travam */
    const { rows } = await c.query('SELECT * FROM pedidos WHERE num = ANY($1::int[]) ORDER BY num FOR UPDATE', [[nA, nB]]);
    const a = rows.find((r) => r.num === nA);
    const b = rows.find((r) => r.num === nB);
    if (!a || !b) falhar(404, `Pedido #${!a ? nA : nB} não encontrado.`);
    const [fica, sai] = ordemDeFicar(pedidoDaLinha(a), pedidoDaLinha(b));
    for (const p of [fica, sai]) { const m = motivoNaoMescla(p, usuario); if (m) falhar(409, m); }
    const telFica = soDigitos(fica.telefone);
    const telSai = soDigitos(sai.telefone);
    if (telFica && telSai && telFica !== telSai) falhar(409, `Os pedidos #${fica.num} e #${sai.num} são de clientes diferentes (celulares diferentes). Só é possível mesclar pedidos do mesmo cliente.`);
    const convenio = fica.pag === 'convenio';
    if (convenio !== (sai.pag === 'convenio')) falhar(409, `Só um dos pedidos é no convênio. Para mesclar, os dois precisam ser no convênio (ou nenhum).`);

    const itens = [...(fica.itens || []), ...(sai.itens || [])];
    const taxa = taxaDe(fica);
    const total = arred(Number(fica.total) - taxa + Number(sai.total) - taxaDe(sai) + taxa);

    /* Status do pedido mesclado (regra no topo) */
    const aceito = (p) => p.status !== 'novo';
    let status;
    if (!aceito(fica) && !aceito(sai)) status = 'novo';
    else if (aceito(fica) && aceito(sai)) status = ORDEM_MESCLAR[fica.status] <= ORDEM_MESCLAR[sai.status] ? fica.status : sai.status;
    else {
      const ja = aceito(fica) ? fica : sai;
      const naoAceito = aceito(fica) ? sai : fica;
      status = ja.status === 'pronto' && pedidoSemCozinha(cardapio, naoAceito) ? 'pronto' : 'preparo';
    }
    const em = Date.now();
    const mud = { itens };
    if (status !== 'novo') {
      mud.aceitoEm = fica.aceitoEm ?? sai.aceitoEm ?? em;
      mud.prontoEm = status === 'pronto' ? (fica.prontoEm ?? sai.prontoEm ?? em) : undefined;
      mud.semCozinha = status === 'pronto' && pedidoSemCozinha(cardapio, { itens }) ? true : undefined;
    }
    /* O cliente esperou desde o primeiro pedido: o prazo (pedido atrasado) conta dele */
    mud.criadoEm = Math.min(Number(fica.criadoEm) || em, Number(sai.criadoEm) || em);
    if (!telFica && telSai) mud.telefone = sai.telefone;
    if ((!fica.cliente || fica.cliente === 'Retirada') && sai.cliente && sai.cliente !== 'Retirada') mud.cliente = sai.cliente;

    /* Estoque (só com a baixa automática): o que já saiu continua saído e passa para o pedido que fica; o pedido que
       ainda não tinha sido aceito, se o mesclado já está aceito, tem os itens baixados agora (como no aceite) */
    const baixados = [...(fica.estoque?.baixado || []), ...(sai.estoque?.baixado || [])];
    if (status !== 'novo' && loja.baixaAutomatica()) {
      for (const p of [fica, sai].filter((x) => !aceito(x))) {
        const baixa = await estoque.baixarPedido(c, cardapio, { num: fica.num, itens: p.itens }, por);
        if (baixa) baixados.push(...baixa.baixado);
      }
    }
    if (fica.estoque || sai.estoque || baixados.length) mud.estoque = { ...(fica.estoque || sai.estoque || {}), baixado: baixados, em: (fica.estoque || sai.estoque)?.em ?? em };

    /* Pagamento: o do pedido que fica (sem forma, o do outro); a janela pode trocar. Troco conferido com o novo total. */
    if (convenio) Object.assign(mud, { pag: 'convenio', troco: null });
    else {
      const padrao = fica.pag || sai.pag || null;
      const pedida = corpo.pag == null || corpo.pag === '' ? padrao : String(corpo.pag);
      if (pedida) {
        const formas = (await formasPag.doCanal(fica.modo === 'entrega' ? 'entrega' : 'balcao', { c })).map((f) => f.codigo);
        if (!formas.includes(pedida) && pedida !== fica.pag && pedida !== sai.pag) falhar(400, 'Escolha a forma de pagamento.');
        let troco = null;
        if (pedida === 'dinheiro') {
          troco = corpo.troco !== undefined ? (corpo.troco === null || corpo.troco === '' ? null : numero(corpo.troco)) : trocoSugerido(fica, sai, total);
          if (troco != null && !(troco >= total)) falhar(400, `O troco é para ${moedaTexto(troco)}, mas o pedido mesclado custa ${moedaTexto(total)}. Altere o valor do troco ou deixe o campo vazio.`);
        }
        Object.assign(mud, { pag: pedida, troco });
      }
    }

    const registro = {
      num: sai.num, em, por, itens: sai.itens, total: Number(sai.total), taxa: taxaDe(sai), modo: sai.modo, status: sai.status,
      pag: sai.pag ?? null, troco: sai.troco ?? null, criadoEm: sai.criadoEm,
      antes: { total: Number(fica.total), status: fica.status, pag: fica.pag ?? null, troco: fica.troco ?? null, criadoEm: fica.criadoEm },
    };
    mud.juntados = [...(fica.juntados || []), registro];
    const novo = { ...fica, ...mud, status };
    const { num: _n, status: _s, total: _t, ...dados } = novo;
    await c.query('UPDATE pedidos SET status = $2, dados = $3, total = $4, telefone = COALESCE(telefone, $5), atualizado_em = now() WHERE num = $1',
      [fica.num, status, JSON.parse(JSON.stringify(dados)), total, soDigitos(novo.telefone) || null]);
    /* O que sai: encerrado (cancelado), com a marca de onde foi parar. Nada de caixa: nenhum dos dois estava pago. */
    const { num: _n2, status: _s2, total: _t2, ...dadosSai } = {
      ...sai, canceladoEm: em, canceladoPor: por, motivoCancelamento: `Mesclado no pedido #${fica.num}`, statusAntes: sai.status,
      juntadoNo: { num: fica.num, em, por }, recebendo: undefined, ...(sai.estoque ? { estoque: { ...sai.estoque, passouPara: fica.num } } : {}),
    };
    await c.query("UPDATE pedidos SET status = 'cancelado', dados = $2, atualizado_em = now() WHERE num = $1", [sai.num, JSON.parse(JSON.stringify(dadosSai))]);
    saiu = sai.num;
    return semEnvio({ ...novo, total });
  });
  whatsapp.avisar(pedido, 'mesclado'); // "Juntamos os seus pedidos #1050 e #1051 em um só" (sem celular, não envia)
  push.cliente(pedido, 'mesclado');
  return { ...pedido, mesclou: saiu };
}

/** Troco sugerido: os dois no dinheiro com troco → a soma (o cliente vai pagar com as duas notas); senão o do pedido que fica */
function trocoSugerido(fica, sai, total) {
  const tf = fica.pag === 'dinheiro' && fica.troco ? Number(fica.troco) : null;
  const ts = sai.pag === 'dinheiro' && sai.troco ? Number(sai.troco) : null;
  if (tf != null && ts != null && tf + ts >= total) return arred(tf + ts);
  if (tf != null && tf >= total) return tf;
  if (ts != null && ts >= total) return ts;
  return null;
}

/** Agradece no WhatsApp cada pessoa da mesa que pediu pelo QR e deixou o celular (uma vez cada) */
function agradecerMesa(fechada, rodadas, cobrar) {
  const vistos = new Set();
  for (const r of rodadas || []) {
    if (r.por !== 'qr' || !r.telefone || vistos.has(r.telefone)) continue;
    vistos.add(r.telefone);
    avisarMesa(fechada, r, 'mesa_fechada', cobrar);
  }
}

/** Mensagem do WhatsApp para quem pediu pela mesa (QR Code) e deixou o celular. O garçom não avisa ninguém. */
function avisarMesa(comanda, rodada, tipo, total) {
  if (rodada?.por !== 'qr' || !rodada.telefone) return;
  push.mesa(comanda, rodada, tipo); // pedido pronto e conta paga (com o convite para avaliar)
  whatsapp.avisar({ cliente: rodada.nome || comanda.nome, telefone: rodada.telefone, mesa: mesaTexto(comanda.mesa), total, comanda: comanda.numero }, tipo);
}

/**
 * Painel: cancela o pedido com o motivo, que vai para o cliente no WhatsApp e fica no pedido.
 * Pedido já pago (pagamento antecipado), duas situações:
 *   • pago no turno aberto: o pagamento é estornado no caixa (o lançamento fica riscado, com o motivo; nada é apagado);
 *   • pago num caixa que JÁ FECHOU (decisão do dono, 05/12, "Cancelar e devolver hoje"): o caixa do dia do pagamento
 *     não muda; a devolução entra HOJE como saída "Estorno do pedido #N" (devolverHoje).
 * A devolução do dinheiro ao cliente (Pix, cartão, espécie) é feita pela loja.
 */
const SEM_CAIXA_PARA_DEVOLVER = 'Abra o caixa para registrar a devolução e depois cancele o pedido.';
const NOME_GRUPO_DEV = { dinheiro: 'dinheiro', cartao: 'cartão', pix: 'Pix' };
/* Lote 3b (revisão do lote 2): a forma da venda pode ser devolvida hoje se existe no cadastro e não é convênio (ex.: "Crédito Stone") */
const devolvivel = async (c, forma) => { const f = await formasPag.porCodigo(forma, { c }); return !!f && f.tipo !== 'convenio'; };
const reaisTexto = (v) => `R$ ${arred(v).toFixed(2).replace('.', ',')}`;

/** O pagamento antecipado do pedido no turno aberto (para o estorno do próprio lançamento) ou null */
async function pagamentoNoTurnoAberto(c, caixa, p) {
  /* Turno marcado: remontado do caixa novo, pelo id guardado no pedido. Pedido pago em produção antes da junção
     (caminho do Miguel: só pagoAntes, sem pagamentoMov): procura no JSON do turno antigo, como ele fazia. */
  if (caixa && p.pagamentoMov) return (await pagamentoDoTurno(c, caixa, p.pagamentoMov)) || null;
  if (caixa && usaJson(caixa)) return caixa.dados.movimentos.find((m) => m.antecipado && m.pedido === p.num && !m.desfeita) || null;
  /* Turno marcado e pedido sem pagamentoMov (terceira revisão): a venda ativa do pedido marcada como antecipada neste turno */
  if (caixa) {
    const { rows: [v] } = await c.query(`SELECT detalhes->>'ref' AS ref FROM caixa_movimentos
      WHERE pedido = $1 AND origem = 'venda' AND status = 'ativo' AND detalhes->>'antecipado' = 'true' AND detalhes->>'turno' = $2 LIMIT 1`, [p.num, String(caixa.id)]);
    if (v?.ref) return (await pagamentoDoTurno(c, caixa, v.ref)) || null;
  }
  return null;
}

/**
 * Pago antes em partes (18/12): TODOS os lançamentos do pagamento no turno aberto ([] se o pagamento é de um caixa que já
 * fechou). Uma forma só: o mesmo de pagamentoNoTurnoAberto. Achou só uma parte: recusa (nunca estorna pela metade).
 */
async function pagamentosNoTurnoAberto(c, caixa, p) {
  const refs = refsDoPago(p);
  if (caixa && refs.length > 1) {
    const achados = [];
    for (const r of refs) { const m = await pagamentoDoTurno(c, caixa, r); if (m) achados.push(m); }
    if (!achados.length) return [];
    if (achados.length < refs.length) falhar(409, PAGAMENTO_NAO_LOCALIZADO);
    return achados;
  }
  const m = await pagamentoNoTurnoAberto(c, caixa, p);
  return m ? [m] : [];
}

const PAGAMENTO_JA_ESTORNADO = 'O pagamento deste pedido já foi estornado.';
const PAGAMENTO_NAO_LOCALIZADO = 'Não foi possível localizar o pagamento deste pedido no caixa. Peça ao administrador para conferir em Movimentações.';
/**
 * Quanto do pagamento antecipado entrou no caixa, e em qual forma (segunda revisão da junção): os lançamentos ATIVOS
 * da venda do pedido no caixa novo (origem venda; uma correção no caixa cancela a versão antiga e lança a certa).
 * Com pagamentoMov, só os lançamentos desse pagamento (detalhes.ref). Pedido de produção sem lançamento na tabela:
 * o JSON dos turnos antigos (com pagamentoMov, o item desse id; sem, o pagamento antecipado do pedido).
 * Terceira revisão: se o pagamento já foi estornado, ou se não dá para achá-lo com segurança, RECUSA (nunca adivinha
 * pelo valor a cobrar do pedido).
 */
/* Pago em partes (18/12): todos os lançamentos do pagamento (pagamentoMovs); formas = [{ forma, valor }] por forma, a maior
   primeiro (uma forma só: uma linha). forma = a de maior valor, como antes. */
async function pagoDoPedido(c, p) {
  const refs = refsDoPago(p);
  const { rows } = await c.query(`SELECT forma, status, sum(valor)::bigint AS v FROM caixa_movimentos
    WHERE pedido = $1 AND origem = 'venda' AND direcao = 'entrada' ${refs.length ? "AND detalhes->>'ref' = ANY($2::text[])" : ''}
    GROUP BY forma, status`, refs.length ? [p.num, refs] : [p.num]);
  const ativas = rows.filter((x) => x.status === 'ativo').sort((a, b) => Number(b.v) - Number(a.v));
  if (ativas.length) {
    return { valor: ativas.reduce((s, x) => s + Number(x.v), 0) / 100, forma: ativas[0].forma, formas: ativas.map((x) => ({ forma: x.forma, valor: Number(x.v) / 100 })) };
  }
  if (rows.length) falhar(409, PAGAMENTO_JA_ESTORNADO); // há lançamentos desse pagamento, mas nenhum ativo
  if (refs.length > 1) {
    /* Turno antigo (JSON) com o pagamento em partes: cada id uma vez (o turno mais novo) */
    const { rows: js } = await c.query(`SELECT x FROM caixas t, jsonb_array_elements(COALESCE(t.dados->'movimentos', '[]'::jsonb)) x
      WHERE x->>'pedido' = $1 AND x->>'id' = ANY($2::text[]) ORDER BY t.id DESC`, [String(p.num), refs]);
    const porId = new Map();
    for (const { x } of js) if (!porId.has(x.id)) porId.set(x.id, x);
    if ([...porId.values()].some((x) => x.desfeita)) falhar(409, PAGAMENTO_JA_ESTORNADO);
    if (porId.size === refs.length && [...porId.values()].every((x) => Number(x.valor) > 0 && x.forma)) {
      const soma = new Map();
      for (const x of porId.values()) soma.set(x.forma, arred((soma.get(x.forma) || 0) + Number(x.valor)));
      const formas = [...soma.entries()].map(([forma, valor]) => ({ forma, valor })).sort((a, b) => b.valor - a.valor);
      return { valor: arred(formas.reduce((s, x) => s + x.valor, 0)), forma: formas[0].forma, formas };
    }
    falhar(409, PAGAMENTO_NAO_LOCALIZADO);
  }
  const ref = refs[0] || null;
  const { rows: [j] } = await c.query(`SELECT x FROM caixas t, jsonb_array_elements(COALESCE(t.dados->'movimentos', '[]'::jsonb)) x
    WHERE x->>'pedido' = $1 AND ${ref ? "x->>'id' = $2" : "x->>'antecipado' = 'true'"} ORDER BY t.id DESC LIMIT 1`, ref ? [String(p.num), ref] : [String(p.num)]);
  if (j?.x.desfeita) falhar(409, PAGAMENTO_JA_ESTORNADO);
  if (j && Number(j.x.valor) > 0 && j.x.forma) return { valor: Number(j.x.valor), forma: j.x.forma, formas: [{ forma: j.x.forma, valor: Number(j.x.valor) }] };
  falhar(409, PAGAMENTO_NAO_LOCALIZADO);
}

/** O atendente só usa os caixas liberados para ele (igual a mov.podeVer); sem usuário (servidor, testes): todos.
    Etapa 4: com "Usar todos os caixas" (caixa.todos), todos. */
const podeUsarCaixa = (u, k) => !u || mov.todosOsCaixas(u) || (u.perfil === 'atendente' && !!k.atendente);

/**
 * Caixas de onde pode sair a devolução de hoje: ativos, abertos (os que abrem e fecham) e que guardam a forma do pagamento
 * (recebem essa forma ou têm saldo nela), com o saldo nela (centavos). Só os que a pessoa pode usar.
 * padrao: dinheiro → a gaveta de quem cancela (regra de caixas-receber); Pix e cartão → o "destino do cartão e do Pix"
 * do caixa de quem cancela, senão o caixa de papel banco (Pix) ou maquininha (cartão). Se o padrão não tem saldo,
 * vem marcado o primeiro que tem.
 */
async function caixasParaDevolver(c, forma, por, usuario, valorCent) {
  const g = await mov.grupoDe(c, forma); // Etapa 5 · lote 2: pelo cadastro
  const { rows } = await c.query(`SELECT k.*, s.id AS sessao_aberta FROM caixa_contas k LEFT JOIN caixa_sessoes s ON s.caixa = k.id AND s.aberta
    WHERE k.ativo AND k.papel IS DISTINCT FROM 'historico' AND (NOT k.controla_sessao OR s.id IS NOT NULL) ORDER BY k.ordem, k.nome`);
  const saldos = await mov.saldosPorForma(c, rows.map((k) => k.id));
  const lista = rows.filter((k) => podeUsarCaixa(usuario, k) && ((k.recebe || []).includes(g) || saldos[k.id][g] > 0))
    .map((k) => ({ id: k.id, nome: k.nome, papel: k.papel, saldo: saldos[k.id][g], recebe: k.recebe || [], usuarios: k.usuarios || [], abreEFecha: k.controla_sessao, destinoOutros: k.destino_outros || null }));
  const preferidos = [];
  if (g === 'dinheiro') preferidos.push(receber.padrao(lista, forma, por)?.id);
  else {
    const { rows: meus } = await c.query('SELECT destino_outros FROM caixa_contas WHERE ativo AND EXISTS (SELECT 1 FROM unnest(usuarios) u WHERE lower(u) = lower($1)) ORDER BY ordem, nome', [por || '']);
    meus.forEach((k) => preferidos.push(k.destino_outros));
    preferidos.push(lista.find((k) => k.papel === (g === 'pix' ? 'banco' : 'maquininha'))?.id);
    preferidos.push(receber.padrao(lista, forma, por)?.id);
  }
  const candidatos = preferidos.filter(Boolean).map((id) => lista.find((k) => k.id === Number(id))).filter(Boolean);
  const comSaldo = (k) => k.saldo >= valorCent;
  const padrao = candidatos.find(comSaldo) || lista.find(comSaldo) || candidatos[0] || lista[0] || null;
  /* O caixa preferido não tem saldo e veio marcado outro (terceira revisão): a janela explica a troca */
  const trocado = candidatos[0] && padrao && padrao.id !== candidatos[0].id ? { de: candidatos[0].nome, saldo: candidatos[0].saldo, para: padrao.nome } : null;
  return { grupo: g, lista, padrao: padrao?.id ?? null, ...(trocado ? { trocado } : {}) };
}

/**
 * Painel, janela de cancelar: o pedido pago precisa de devolução de hoje? (o pagamento não está no turno aberto)
 * Devolve { precisa, valor, forma, caixas: [{ id, nome, saldo }], padrao } para o campo "Devolver de".
 */
async function opcoesDevolucao(num, usuario) {
  return db.tx(async (c) => {
    const caixa = await caixaAberto(c);
    const { rows: [linha] } = await c.query('SELECT * FROM pedidos WHERE num = $1', [Number(num)]);
    if (!linha) falhar(404, `Pedido #${num} não encontrado.`);
    const p = pedidoDaLinha(linha);
    if (!(jaPago(p) || valorAdiantado(p) > 0) || ['concluido', 'cancelado'].includes(p.status) || (await pagamentosNoTurnoAberto(c, caixa, p)).length) return { precisa: false };
    if (!caixa) return { precisa: true, semCaixa: true, mensagem: SEM_CAIXA_PARA_DEVOLVER };
    const { valor, forma, formas } = await pagoDoPedido(c, p);
    /* Pago em partes (18/12): um "Devolver de" para cada forma */
    if (formas.length > 1) {
      const partes = [];
      for (const x of formas) {
        const ops = await caixasParaDevolver(c, x.forma, usuario?.nome, usuario, cent(x.valor));
        partes.push({ forma: x.forma, valor: x.valor, grupo: ops.grupo, padrao: ops.padrao, ...(ops.trocado ? { trocado: ops.trocado } : {}), caixas: ops.lista.map(({ id, nome, saldo }) => ({ id, nome, saldo })) });
      }
      return { precisa: true, valor, forma: 'misto', partes };
    }
    const ops = await caixasParaDevolver(c, forma, usuario?.nome, usuario, cent(valor));
    return { precisa: true, valor, forma, grupo: ops.grupo, padrao: ops.padrao, ...(ops.trocado ? { trocado: ops.trocado } : {}), caixas: ops.lista.map(({ id, nome, saldo }) => ({ id, nome, saldo })) };
  });
}

/**
 * Devolução de hoje de um pedido pago num caixa que já fechou (dentro da transação que já travou o turno e o pedido).
 * Saída "Estorno do pedido #N" no caixa novo (caixa_movimentos, origem e categoria do sistema "estorno"), na MESMA forma
 * e no MESMO valor que entraram no caixa (pagoDoPedido), no caixa escolhido em "Devolver de" (ou no padrão).
 * É o mesmo caminho das saídas do caixa (mov.gravar) nos dois tipos de turno: as saídas nunca foram para o JSON do
 * turno antigo. O caixa e o fechamento do dia do pagamento não mudam. A chave "pedido:N:devolucao" impede lançar duas vezes.
 */
/* caixas (18/12, pago em partes): { forma: id do caixa } escolhido em cada "Devolver de" (sem ele, o padrão de cada forma) */
const caixaValido = (k) => k == null || k === '' || (Number.isSafeInteger(Number(k)) && Number(k) > 0);
async function devolverHoje(c, caixa, p, porque, por, { caixa: escolhido = null, caixas: escolhidos = null, usuario = null } = {}) {
  /* Caixa escolhido: um id (inteiro positivo) ou nada (vale o padrão) */
  if (!caixaValido(escolhido)) falhar(400, 'Caixa inválido.');
  if (escolhidos != null && (typeof escolhidos !== 'object' || Array.isArray(escolhidos) || !Object.values(escolhidos).every(caixaValido))) falhar(400, 'Caixa inválido.');
  if (!caixa) falhar(409, SEM_CAIXA_PARA_DEVOLVER);
  const { valor, forma, formas } = await pagoDoPedido(c, p);
  if (formas.length > 1) {
    /* Uma saída por forma, cada uma no caixa escolhido para ela (a chave de cada forma impede lançar duas vezes) */
    const partes = [];
    for (const x of formas) {
      if (!(await devolvivel(c, x.forma)) || !(x.valor > 0)) falhar(409, PAGAMENTO_NAO_LOCALIZADO);
      const k = escolhidos && Object.hasOwn(escolhidos, x.forma) ? escolhidos[x.forma] : null;
      const s = await saidaDeDevolucao(c, caixa, p, {
        forma: x.forma, valor: x.valor, escolhido: k === '' ? null : k, por, usuario, chave: `pedido:${p.num}:devolucao:${x.forma}`,
        descricao: `Estorno do pedido #${p.num} · ${porque}`,
        detalhes: { devolucao: true, pedido: p.num, motivo: porque, pagoEm: p.pagoEm ?? p.pagoAntes?.em ?? null, pagamentoMov: p.pagamentoMov ?? null, pagamentoMovs: refsDoPago(p) },
      });
      partes.push({ forma: x.forma, valor: x.valor, ...s });
    }
    return { em: Date.now(), por, valor, forma: 'misto', devolucao: true, partes, caixaNome: [...new Set(partes.map((x) => x.caixaNome))].join(', '), dia: partes[0].dia };
  }
  if (!(await devolvivel(c, forma)) || !(valor > 0)) falhar(409, PAGAMENTO_NAO_LOCALIZADO);
  const s = await saidaDeDevolucao(c, caixa, p, {
    forma, valor, escolhido, por, usuario, chave: `pedido:${p.num}:devolucao`,
    descricao: `Estorno do pedido #${p.num} · ${porque}`,
    detalhes: { devolucao: true, pedido: p.num, motivo: porque, pagoEm: p.pagoEm ?? p.pagoAntes?.em ?? null, pagamentoMov: p.pagamentoMov ?? null },
  });
  return { em: Date.now(), por, valor, forma, devolucao: true, ...s };
}

/**
 * A saída de devolução de HOJE (o mesmo caminho para o pedido pago cancelado e para a venda da Frente de caixa desfeita
 * num dia já fechado): confere a chave (não lança duas vezes), o caixa escolhido (ou o padrão de caixasParaDevolver),
 * que a pessoa pode usá-lo, que está aberto, que guarda a forma e que tem saldo nela; grava a saída de origem e categoria
 * "estorno" em caixa_movimentos (mov.gravar), no dia do turno aberto. Dentro da transação que já travou o turno e o pedido.
 * acao: o que a pessoa está fazendo, para as mensagens ('cancelar' o pedido ou 'desfazer' a venda).
 */
async function saidaDeDevolucao(c, caixa, p, { forma, valor, escolhido, por, usuario, chave, descricao, detalhes, acao = 'cancelar' }) {
  const g = await mov.grupoDe(c, forma); // Etapa 5 · lote 2: pelo cadastro
  /* Lote 3b: nas mensagens, dinheiro/cartão/Pix; vale, app e outras formas pelo nome do cadastro */
  const nomeG = NOME_GRUPO_DEV[g] || (await formasPag.porCodigo(forma, { c }))?.nome || forma;
  const { rows: [ja] } = await c.query("SELECT id FROM caixa_movimentos WHERE chave = $1 AND status = 'ativo'", [chave]);
  if (ja) falhar(409, `A devolução do pedido #${p.num} já foi registrada no caixa.`);
  const ops = await caixasParaDevolver(c, forma, por, usuario, cent(valor));
  const id = escolhido ? Number(escolhido) : ops.padrao;
  if (!id) {
    falhar(409, usuario?.perfil === 'atendente'
      ? `Nenhum caixa que você pode usar guarda ${nomeG} para devolver o pedido #${p.num}. Peça ao administrador para ${acao === 'desfazer' ? 'desfazer a venda' : 'cancelar o pedido'}.`
      : `Nenhum caixa aberto guarda ${nomeG} para devolver o pedido #${p.num}. Abra o caixa ou faça um repasse antes de ${acao}.`);
  }
  /* O caixa escolhido: existe, a pessoa pode usar, está aberto e guarda essa forma (a mesma lista da janela) */
  const conta = await mov.travarCaixa(c, id);
  mov.podeVer(usuario || { perfil: 'admin' }, conta);
  const op = ops.lista.find((k) => k.id === conta.id);
  if (!op) {
    if (!conta.ativo) falhar(409, `O caixa ${conta.nome} está desativado. Escolha outro caixa.`);
    if (conta.controla_sessao && !(await sessoes.aberta(c, conta.id))) falhar(409, `${conta.nome} está fechado. Escolha outro caixa ou abra-o antes.`);
    falhar(400, `${conta.nome} não guarda ${nomeG}. Escolha outro caixa.`);
  }
  if (op.saldo < cent(valor)) {
    /* Lote 3c (revisão do lote 3): no caixa líquido (modo "lançar"), a falta pode ser a taxa da maquininha já descontada */
    const { rows: [tx] } = await c.query(`SELECT COALESCE(sum(m.valor), 0)::bigint AS v FROM caixa_movimentos m
      WHERE m.caixa = $1 AND m.status = 'ativo' AND m.origem = 'taxa' AND ${mov.SQL_GRUPO} = $2`, [conta.id, g]);
    const falta = cent(valor) - op.saldo;
    if (Number(tx.v) > 0 && falta <= Number(tx.v)) {
      falhar(409, `Não há ${reaisTexto(valor)} em ${nomeG} em ${conta.nome}: a taxa da maquininha já foi descontada (faltam ${reaisTexto(falta / 100)}). Escolha outro caixa ou faça um repasse antes.`);
    }
    falhar(409, `Não há ${reaisTexto(valor)} em ${nomeG} em ${conta.nome} para devolver o pedido #${p.num}. Escolha outro caixa ou faça um repasse antes.`);
  }
  const dia = ponte.diaDoTurno(caixa);
  const m = await mov.gravar(c, conta, {
    direcao: 'saida', origem: 'estorno', valor: cent(valor), data: dia, categoria: await categorias.porCodigo(c, 'estorno'), forma,
    descricao: texto(descricao, 200), pedido: p.num, chave, detalhes,
  }, por);
  return { movimento: m.id, caixa: conta.id, caixaNome: conta.nome, dia };
}

/**
 * opcoes: { caixa } = o caixa escolhido em "Devolver de" (pedido pago num caixa que já fechou) e { usuario } = quem cancela.
 */
/* caixas (18/12): no pago em partes, o caixa de cada forma ({ forma: id }) */
async function cancelarPedido(num, por, motivo, { caixa: devolverDe = null, caixas: devolverDeCada = null, usuario = null } = {}) {
  const porque = texto(motivo, 200);
  if (!porque) falhar(400, 'Informe o motivo do cancelamento.');
  const pedido = await db.tx(async (c) => {
    const caixa = await caixaAberto(c, true); // caixa primeiro, depois o pedido (para o estorno)
    let estornar = []; // pago em partes (18/12): todos os lançamentos do pagamento
    const p = await alterarPedido(c, num, async (atual) => {
      if (['concluido', 'cancelado'].includes(atual.status)) falhar(409, 'Este pedido já foi finalizado.');
      let devolucao = null;
      if (jaPago(atual) || valorAdiantado(atual) > 0) { // 18/12: a parte paga antes também volta
        estornar = await pagamentosNoTurnoAberto(c, caixa, atual);
        if (estornar.some((m) => m.desfeita)) falhar(409, `O pagamento do pedido #${atual.num} já foi estornado no caixa.`);
        /* Não está no turno aberto: o caixa do pagamento já fechou (ou não há caixa aberto) → devolve hoje */
        if (!estornar.length) devolucao = await devolverHoje(c, caixa, atual, porque, por, { caixa: devolverDe, caixas: devolverDeCada, usuario });
      }
      /* Estoque: ainda na cozinha (em preparo ou pronto), os ingredientes voltam. Depois que saiu para entrega, não. */
      const devolvido = ['preparo', 'pronto'].includes(atual.status) ? await estoque.devolverPedido(c, atual, por) : null;
      const estorno = estornar.length === 1 ? { em: Date.now(), por, valor: estornar[0].valor, forma: estornar[0].forma }
        : estornar.length > 1 ? { em: Date.now(), por, valor: arred(estornar.reduce((s, m) => s + Number(m.valor), 0)), forma: 'misto', partes: estornar.map((m) => ({ forma: m.forma, valor: m.valor })) }
          : devolucao;
      return {
        status: 'cancelado', canceladoEm: Date.now(), canceladoPor: por, motivoCancelamento: porque, statusAntes: atual.status, ...(devolvido ? { estoque: devolvido } : {}),
        ...(estorno ? { estorno } : {}),
        /* Telas do Miguel: "devolva o valor ao cliente" e "o pagamento já saiu do caixa" */
        ...(estorno ? { pagoAntes: { ...(atual.pagoAntes || { em: atual.pagoEm ?? atual.adiantado?.em, por: atual.pagoPor ?? atual.adiantado?.por }), devolver: true, saiuDoCaixa: true } } : {}),
      };
    });
    if (estornar.length) {
      for (const m of estornar) {
        m.desfeita = { em: Date.now(), por, motivo: `Pedido cancelado: ${porque}`, estorno: true };
        await ponte.cancelarEspelho(c, caixa, m.id, { motivo: `Estorno · pedido #${p.num} cancelado: ${texto(porque, 160)}`, por, tipo: 'estorno' });
        anotar(caixa, m);
      }
      await gravarTurno(c, caixa);
    }
    return p;
  });
  whatsapp.avisar(pedido, 'cancelado');
  push.cliente(pedido, 'cancelado');
  if (pedido.statusAntes === 'rota') push.equipe('entrega_cancelada', pedido); // o entregador que está com ele fica sabendo
  return pedido;
}

/** O motoboy sai com um ou mais pedidos prontos. */
async function sairParaEntrega(nums, motoboy) {
  if (!Array.isArray(nums) || !nums.length) falhar(400, 'Escolha os pedidos.');
  const saidos = await db.tx(async (c) => {
    /* Só sai com o dia de hoje aberto (algum caixa aberto). Em qual caixa o dinheiro entra, ele escolhe ao finalizar. */
    await exigirCaixa(c, { doDia: true });
    const lista = [];
    for (const num of nums) {
      lista.push(await alterarPedido(c, num, (p) => {
        if (p.modo !== 'entrega' || p.status !== 'pronto') falhar(409, `O pedido #${p.num} não está mais disponível para saída (outro motoboy pode ter assumido a entrega).`);
        return { status: 'rota', motoboy, saiuEm: Date.now() };
      }));
    }
    return lista;
  });
  saidos.forEach((p) => { whatsapp.avisar(p, 'saiu'); push.cliente(p, 'saiu'); });
  return saidos;
}

/** Entregou e recebeu: o pedido vira concluído e o pagamento entra no caixa. */
/* pagamentos (Miguel, 17/12, "receber em partes"): o cliente paga a entrega em mais de uma forma, ex.: R$ 17 no Pix e
   R$ 100 em dinheiro ([{ forma, valor, recebido, caixa }]). Cada forma vira um lançamento no caixa, como na retirada e
   na Frente de caixa (o dinheiro vai para a bolsa do motoboy, o Pix e o cartão para o caixa escolhido). A taxa de entrega
   é repartida entre as partes (taxaParte), para não ser contada uma vez em cada forma. Sem ele, uma forma só, como antes. */
async function concluirEntrega(num, { forma, recebido, ajuste, caixa: noCaixa, pagamentos: partes }, por, perfil = 'motoboy', usuario = null) {
  const variasFormas = Array.isArray(partes) && partes.length > 0;
  const pedido = await db.tx(async (c) => {
    const caixa = await exigirCaixa(c); // entrega que já saiu termina mesmo com o caixa de ontem aberto
    let pagamento;
    let conferidas = null; // várias formas
    let ajusteValor = null;
    let ant = null; // parte paga antes (18/12): o motoboy cobra só o que falta
    const p = await alterarPedido(c, num, async (atual) => {
      if (atual.modo !== 'entrega' || atual.status === 'concluido' || atual.status === 'cancelado') falhar(409, `O pedido #${atual.num} já foi finalizado.`);
      /* Só finaliza o que saiu para entrega, e o motoboy só finaliza a entrega dele.
         O administrador pode finalizar por ele: o dinheiro vai para a bolsa de quem levou. */
      if (atual.status !== 'rota') falhar(409, `O pedido #${atual.num} ainda não saiu para entrega.`);
      if (perfil === 'motoboy' && atual.motoboy && atual.motoboy !== por) falhar(403, `O pedido #${atual.num} está com ${atual.motoboy}.`);
      /* Já pago antes (botão "Pagamento" ou "Já foi pago"): o motoboy só confirma a entrega, nada é cobrado nem entra na bolsa dele */
      if (jaPago(atual)) {
        if (trouxeCobranca({ forma, recebido }) || variasFormas) falhar(409, JA_PAGO_NAO_COBRAR);
        pagamento = null;
        return { status: 'concluido', entregueEm: Date.now(), motoboy: atual.motoboy || por, ...(atual.motoboy && atual.motoboy !== por ? { finalizadoPor: por } : {}) };
      }
      if (variasFormas && atual.pag === 'convenio') falhar(400, 'Pedidos de convênio não são cobrados na entrega.');
      if (valorAdiantado(atual) > 0) {
        if (ajuste) falhar(400, 'Este pedido já tem parte paga na loja: cobre só o que falta, sem "Cobrar outro valor".');
        ant = atual.adiantado;
      }
      /* Desconto ou valor a mais autorizado na porta do cliente (item 20). Convênio não cobra na hora. */
      ajusteValor = atual.pag === 'convenio' || ant ? null : (conferirAjuste(atual.total, ajuste, por, usuario || perfil) || ajusteDoPedido(atual)); // sem outro valor na hora, vale o desconto ou acréscimo do pedido
      const cobrar = ant ? aReceber(atual) : ajusteValor ? ajusteValor.cobrado : atual.total;
      if (variasFormas) {
        /* As partes somam o valor a cobrar (em centavos); os campos do pagamento no pedido vêm depois de lançar */
        conferidas = await conferirPartes(partes, cobrar, { c, canal: 'entrega' });
        return {
          status: 'concluido', entregueEm: Date.now(), motoboy: atual.motoboy || por, ...(atual.motoboy && atual.motoboy !== por ? { finalizadoPor: por } : {}),
          ...(ajusteValor ? { ajusteValor } : {}),
        };
      }
      pagamento = atual.pag === 'convenio' ? { forma: 'convenio', valor: atual.total } : await conferirPagamento({ forma, valor: cobrar, recebido, caixa: noCaixa }, { canal: 'entrega', c });
      return {
        status: 'concluido', entregueEm: Date.now(), motoboy: atual.motoboy || por, pagoCom: pagamento.forma,
        recebido: pagamento.recebido ?? null, trocoDado: pagamento.troco ?? null, ...(atual.motoboy && atual.motoboy !== por ? { finalizadoPor: por } : {}),
        ...(ajusteValor ? { ajusteValor } : {}),
      };
    });
    /* Parte paga antes (18/12): a taxa de entrega que ainda não entrou no caixa (o resto dela vai no que o motoboy recebe) */
    const taxaQueFalta = ant ? Math.max(0, cent(Math.max(0, Number(p.taxa) || 0)) - (Number(ant.taxa) || 0)) : null;
    if (pagamento) {
      const m = await registrar(c, caixa, { tipo: 'entrega', pedido: p.num, ref: `Entrega #${p.num} · ${p.cliente}`, ...pagamento, ...ajusteDoMovimento(ajusteValor), ...(pagamento.forma === 'convenio' ? { telefone: soDigitos(p.telefone) } : {}),
        ...(ant ? { taxaParte: Math.min(cent(pagamento.valor), taxaQueFalta) / 100 } : {}), por: p.motoboy });
      if (ant) return juntarComAdiantado(c, p, ant, [m]);
    }
    if (conferidas) {
      /* Um lançamento por forma (o desconto ou acréscimo só no primeiro, como na retirada e na mesa). A taxa de entrega vai
         nas primeiras partes até completar (taxaParte, em reais): somadas, as linhas "Taxa de entrega" dão a taxa do pedido. */
      let taxaFalta = ant ? taxaQueFalta : cent(Math.max(0, Number(p.taxa) || 0));
      const lancados = [];
      for (const [i, x] of conferidas.entries()) {
        const taxaParte = Math.min(cent(x.valor), taxaFalta);
        taxaFalta -= taxaParte;
        lancados.push(await registrar(c, caixa, { tipo: 'entrega', pedido: p.num, ref: `Entrega #${p.num} · ${p.cliente}`, ...x, taxaParte: taxaParte / 100, ...(i === 0 ? ajusteDoMovimento(ajusteValor) : {}), por: p.motoboy }));
      }
      if (ant) return juntarComAdiantado(c, p, ant, lancados);
      const mud = resumoDasPartes(lancados);
      await c.query('UPDATE pedidos SET dados = dados || $2::jsonb WHERE num = $1', [p.num, mud]);
      return { ...p, ...mud };
    }
    return p;
  });
  whatsapp.avisar(pedido, 'entregue');
  push.cliente(pedido, 'entregue');
  return pedido;
}

/* ==========================================================================
   COMANDAS DAS MESAS
   ========================================================================== */
/* ---------- Palavra-chave da comanda ----------
   Cada comanda nasce com uma palavra simples. Quem lê o QR da mesa e quer pedir numa comanda
   que já está aberta precisa digitar a palavra (assim quem está na mesa ao lado não pede na
   conta dos outros). Quem abriu a comanda pelo QR, e quem já entrou com a palavra, não digita de novo.
   A equipe (garçom, atendente e administrador) vê a palavra e pode trocar. */
const PALAVRAS = ['fome', 'lanche', 'comida', 'sabor', 'pastel', 'queijo', 'batata', 'bacon', 'molho', 'tempero',
  'chapa', 'brasa', 'pizza', 'bolo', 'doce', 'suco', 'mel', 'uva', 'caju', 'coco', 'milho', 'pipoca', 'sol', 'lua',
  'mar', 'flor', 'gato', 'pato', 'bola', 'festa', 'amigo', 'feliz', 'sorriso', 'alegria', 'praia', 'verde', 'azul',
  'rosa', 'ouro', 'prata', 'casa', 'rua', 'janta', 'almoco', 'sabado', 'domingo', 'bomdia', 'boanoite'];
const sortearPalavra = (diferente = '') => {
  const lista = PALAVRAS.filter((p) => p !== diferente);
  return lista[crypto.randomInt(lista.length)];
};
/* Sem acento, sem espaço e minúscula: "Bom Dia" = "bomdia", "Almoço" = "almoco" */
const limparPalavra = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const ERROS_PALAVRA = 6; // errou tantas vezes neste aparelho: só com ajuda do garçom (ele troca a palavra)

async function comandaAberta(c, mesa) {
  const { rows } = await c.query('SELECT * FROM comandas WHERE mesa = $1 AND aberta FOR UPDATE', [mesa]);
  return rows[0] || null;
}

/** Lança uma rodada. Se a mesa não tem comanda aberta, abre uma. */
async function lancarNaComanda(mesa, itensRecebidos, { nome = '', por = 'qr', quem = '', telefone = '', dispositivo = null, palavra = '', usuario = null, chave: chaveRecebida = null, subtotalVisto = null } = {}) {
  const { cardapio } = loja.obter();
  /* Lote 3C: as partes da rodada (com e sem cozinha) levam a MESMA chave; o reenvio não cria nenhuma das duas de novo */
  const chave = chaveDoEnvio(chaveRecebida);
  const n = Number(mesa);
  if (!Number.isInteger(n) || n < 1 || n > cardapio.lanchonete.mesas) falhar(400, 'Mesa inválida.');
  /* Revisão: o reenvio é conferido ANTES do caixa, dos itens (esgotado) e do horário da loja, que podem ter mudado
     depois da 1ª tentativa. Leitura sem trava (só devolve o que já está gravado), com o mesmo acesso da trava abaixo:
     o celular já faz parte da comanda, ou a equipe não precisa da palavra. Sem achar, segue o caminho normal, que
     confere de novo com a comanda travada. A trava não vem antes do caixa para não inverter a ordem das travas. */
  if (chave) {
    const { rows: [aberta] } = await db.query('SELECT * FROM comandas WHERE mesa = $1 AND aberta', [n]);
    const pode = aberta && (por === 'qr' ? !!dispositivo && (aberta.dados.dispositivos || []).includes(dispositivo) : !precisaPalavraEquipe(aberta.dados, usuario));
    const ja = pode ? repeticaoDaRodada(aberta, chave) : null;
    if (ja) return ja;
    if (!ja && !(aberta && (aberta.dados.rodadas || []).some((r) => r.chave === chave))) await recusarRodadaDeComandaFechada(db, n, chave);
  }
  if (por === 'qr' && cardapio.lanchonete.aberta === false) falhar(409, 'A loja não está recebendo pedidos agora. Chame o garçom.');
  /* Fora do horário: quem já está com a comanda aberta ainda pede; mesa nova pelo QR, não */
  if (por === 'qr' && loja.funcionamento(cardapio.lanchonete).foraDoHorario) {
    const { rows } = await db.query('SELECT 1 FROM comandas WHERE mesa = $1 AND aberta', [n]);
    if (!rows[0]) falhar(409, 'A loja está fechada agora. Chame o garçom.');
  }
  /* Pelo QR (cliente), os itens "Somente na loja" são recusados (Etapa 3); o garçom e o painel lançam todos */
  const itens = montarItens(cardapio, itensRecebidos, { cliente: por === 'qr' });
  conferirSubtotalVisto(subtotalVisto, somaItens(itens)); // promoção (07/12): pelo QR, o subtotal que a tela mostrou
  /* Lote 10 (decisão do dono): item sem "Vai para a cozinha" (bebida, item pronto) já sai pronto para servir. A rodada é
     DIVIDIDA em duas: a parte com cozinha segue como hoje (recebido › Iniciar › Marcar pronto, notinha da cozinha) e a
     parte sem cozinha vira uma rodada própria já "pronto" (semCozinha), que não entra na fila nem na notinha da cozinha
     e aparece para o garçom como pronta para servir. Escolhemos dividir (e não marcar item por item) porque status, aviso,
     impressão, servir e cancelar já funcionam por rodada em todas as telas. */
  const agora = Date.now();
  const comCozinha = itens.filter((i) => vaiParaCozinha(cardapio.produtos.find((p) => p.id === i.id)));
  const semCozinha = itens.filter((i) => !comCozinha.includes(i));
  const base = { hora: agora, por, ...(quem ? { quem } : {}), ...(chave ? { chave } : {}), ...(por !== 'qr' && usuario?.perfil ? { perfil: usuario.perfil } : {}), ...(por !== 'qr' && usuario?.usuario ? { login: usuario.usuario } : {}) }; // quem: nome do garçom/atendente que lançou; chave (Etapa 4, lote 3c): envio repetido; perfil e login (Etapa 5, lotes 6 e 9b): serviço por garçom
  const rodadas = [
    ...(comCozinha.length ? [{ ...base, status: 'recebido', itens: comCozinha }] : []),
    ...(semCozinha.length ? [{ ...base, status: 'pronto', prontoEm: agora, semCozinha: true, itens: semCozinha }] : []),
  ];
  const rodada = rodadas[0]; // a primeira leva o nome e o celular de quem pediu pelo QR (avisos)
  /* Pelo QR, cada pedido guarda QUEM pediu (nome obrigatório), mesmo numa comanda aberta por outra pessoa.
     O celular é opcional: com ele, a pessoa recebe os avisos no WhatsApp e o cadastro dela é criado ou encontrado. */
  const tel = por === 'qr' ? soDigitos(telefone) : '';
  if (por === 'qr') {
    if (texto(nome, 60).length < 2) falhar(400, 'Informe seu nome para fazer o pedido.');
    if (tel && (tel.length < 10 || tel.length > 11)) falhar(400, 'Celular inválido. Use DDD + número, ou deixe em branco.');
    for (const r of rodadas) Object.assign(r, { nome: texto(nome, 60), ...(tel ? { telefone: tel } : {}) });
  }
  /* Garçom ou painel abrindo a comanda (cliente não usou o QR): o NOME é obrigatório e o celular, opcional.
     Fica só nesta comanda, para a equipe saber quem é e poder ligar. Não cria cadastro de cliente
     nem entra na Gestão de clientes, e não manda WhatsApp (o cliente não pediu pelo QR). */
  const nomeEquipe = por !== 'qr' ? texto(nome, 60) : '';
  const telEquipe = por !== 'qr' ? soDigitos(telefone) : '';
  if (telEquipe && (telEquipe.length < 10 || telEquipe.length > 11)) falhar(400, 'Celular inválido. Use DDD + número, ou deixe em branco.');

  const tentar = () => db.tx(async (c) => {
    /* Garçom e painel só lançam com o caixa de hoje aberto. O cliente pelo QR continua pedindo:
       a rodada chega no painel, que só aceita depois de abrir o caixa. */
    if (por !== 'qr') await exigirCaixa(c, { doDia: true });
    let linha = await comandaAberta(c, n);
    if (por !== 'qr' && !linha?.dados.nome && nomeEquipe.length < 2) falhar(400, 'Informe o nome do cliente para abrir a comanda.');
    if (!linha) {
      const dados = { nome: texto(nome, 60), pessoas: 2, abertaEm: Date.now(), pediuConta: false, rodadas: [], dispositivos: [], palavra: sortearPalavra(), abertaPor: por === 'qr' ? 'qr' : 'equipe',
        ...(servicoMesa.aoAbrir() ? { servicoMesa: servicoMesa.aoAbrir() } : {}) }; // lote 9b: o serviço como estava ao abrir
      ({ rows: [linha] } = await c.query('INSERT INTO comandas (mesa, dados) VALUES ($1, $2) RETURNING *', [n, dados]));
    } else if (por === 'qr' && !(dispositivo && (linha.dados.dispositivos || []).includes(dispositivo))) {
      /* Comanda já aberta e este celular ainda não faz parte dela: precisa da palavra-chave */
      const erro = await conferirPalavra(c, linha, dispositivo, palavra);
      if (erro) return { erro };
    } else if (por !== 'qr' && precisaPalavraEquipe(linha.dados, usuario)) {
      /* Garçom ou atendente lançando numa comanda que o cliente abriu: pergunta a palavra ao cliente */
      const erro = await conferirPalavra(c, linha, `equipe:${usuario.usuario}`, palavra);
      if (erro) return { erro: erro[0] === 403 && !limparPalavra(palavra) ? [403, 'Esta comanda foi aberta pelo cliente. Solicite a palavra-chave ao cliente para lançar.'] : erro };
      (linha.dados.equipeLiberada ||= []).push(usuario.usuario);
    }
    const d = linha.dados;
    /* Reenvio da mesma rodada (a resposta se perdeu): devolve a comanda como está, sem rodada nova nem aviso */
    const ja = chave ? repeticaoDaRodada(linha, chave) : null;
    if (ja) return ja;
    if (chave) await recusarRodadaDeComandaFechada(c, n, chave); // a comanda fechou e reabriu (ou foi aberta agora) no meio
    d.palavra ||= sortearPalavra();
    d.dispositivos ||= [];
    if (nome && !d.nome) d.nome = texto(nome, 60);
    if (telEquipe && !d.telefone) d.telefone = telEquipe;
    if (dispositivo && !d.dispositivos.includes(dispositivo)) d.dispositivos.push(dispositivo);
    /* Estoque: a parte sem cozinha não passa pelo "Iniciar" (onde a baixa acontece): sai na hora, como no acrescentar do caixa */
    for (const r of rodadas) {
      if (r.status === 'pronto' && loja.baixaAutomatica()) await estoque.baixarRodada(c, cardapio, linha.mesa, r, quem || (por === 'qr' ? 'QR da mesa' : por));
      d.rodadas.push(r);
    }
    const total = arred(d.rodadas.reduce((s, r) => s + somaItens(r.itens), 0));
    const { rows } = await c.query('UPDATE comandas SET dados = $2, total = $3 WHERE id = $1 RETURNING *', [linha.id, d, total]);
    return comandaDaLinha(rows[0]);
  });
  let comanda;
  try {
    comanda = await tentar();
  } catch (err) {
    if (err.code !== '23505') throw err;
    comanda = await tentar(); // duas pessoas abriram a mesma mesa no mesmo instante (a mesma chave: a segunda vira reenvio)
  }
  if (comanda.erro) falhar(...comanda.erro); // palavra-chave: o erro conta mesmo sem gravar o pedido
  if (comanda.repetida) return comanda;
  if (por === 'qr' && tel) await cadastroDaMesa(tel, rodada.nome);
  avisarMesa(comanda, rodada, 'mesa_recebido', comanda.total);
  if (por === 'qr') push.equipe('mesa_pedido', { mesa: comanda.mesa, itens: rodadas.flatMap((x) => x.itens) }); // garçom e quem cuida das comandas
  /* A parte sem cozinha (bebidas) já nasce pronta: o garçom leva (o garçom que lançou não precisa do aviso) */
  if (por === 'qr') rodadas.forEach((x, k) => { if (x.status === 'pronto') push.equipe('mesa_pronto', { mesa: comanda.mesa, itens: x.itens, indice: comanda.rodadas.length - rodadas.length + k }); });
  return comanda;
}

/**
 * Confere a palavra-chave de quem ainda não faz parte da comanda.
 * Devolve [status, mensagem] se não pode entrar (e grava a tentativa errada), ou null se a palavra está certa.
 */
async function conferirPalavra(c, linha, dispositivo, palavra) {
  const d = linha.dados;
  d.palavra ||= sortearPalavra();
  const chave = dispositivo || 'sem-aparelho';
  const erros = d.erros?.[chave] || 0;
  /* Muitas tentativas erradas na mesa toda (vários celulares): trava até o garçom trocar a palavra */
  if (Object.values(d.erros || {}).reduce((s, x) => s + x, 0) >= ERROS_PALAVRA * 3) return [429, 'Limite de tentativas atingido nesta mesa. Chame o garçom.'];
  const daEquipe = String(dispositivo || '').startsWith('equipe:');
  const ajuda = daEquipe ? 'Peça ao cliente para conferir a palavra no celular dele, ou troque a palavra.' : 'Peça ajuda ao garçom.';
  if (erros >= ERROS_PALAVRA) return [429, `Palavra-chave incorreta várias vezes. ${ajuda}`];
  if (!limparPalavra(palavra)) return [403, `A ${mesaTexto(linha.mesa)} já tem uma comanda aberta. Digite a palavra-chave dela para entrar.`];
  if (limparPalavra(palavra) !== limparPalavra(d.palavra)) {
    (d.erros ||= {})[chave] = erros + 1;
    await c.query('UPDATE comandas SET dados = $2 WHERE id = $1', [linha.id, d]);
    return [403, erros + 1 >= ERROS_PALAVRA ? `Palavra-chave incorreta várias vezes. ${ajuda}` : daEquipe ? 'Palavra-chave incorreta. Confirme com o cliente: ela aparece no celular dele.' : 'Palavra-chave incorreta. Confira com quem abriu a comanda ou com o garçom.'];
  }
  if (d.erros) delete d.erros[chave];
  return null;
}

/** Cliente que leu o QR de uma mesa com comanda aberta digita a palavra-chave: a comanda fica liberada neste celular
    (vê os pedidos, pede mais e pede a conta), sem precisar digitar de novo. */
async function entrarNaComanda(mesa, palavra, dispositivo) {
  if (!dispositivo) falhar(400, 'Atualize a página e tente novamente.');
  const r = await db.tx(async (c) => {
    const linha = await comandaAberta(c, Number(mesa));
    if (!linha) falhar(404, `A ${mesaTexto(mesa)} não tem comanda aberta. Faça um pedido normalmente para abrir uma.`);
    const d = linha.dados;
    if ((d.dispositivos ||= []).includes(dispositivo)) return comandaDaLinha(linha);
    const erro = await conferirPalavra(c, linha, dispositivo, palavra);
    if (erro) return { erro };
    d.dispositivos.push(dispositivo);
    const { rows } = await c.query('UPDATE comandas SET dados = $2 WHERE id = $1 RETURNING *', [linha.id, d]);
    return comandaDaLinha(rows[0]);
  });
  if (r.erro) falhar(...r.erro);
  return r;
}

/** Garçom ou atendente digita a palavra-chave que o cliente falou: a comanda fica liberada para ele lançar itens. */
async function liberarParaEquipe(mesa, palavra, usuario) {
  const r = await db.tx(async (c) => {
    const linha = await comandaAberta(c, Number(mesa));
    if (!linha) falhar(404, `A ${mesaTexto(mesa)} não tem comanda aberta.`);
    const d = linha.dados;
    if (!precisaPalavraEquipe(d, usuario)) return comandaDaEquipe(linha, usuario);
    const erro = await conferirPalavra(c, linha, `equipe:${usuario.usuario}`, palavra);
    if (erro) return { erro };
    (d.equipeLiberada ||= []).push(usuario.usuario);
    const { rows } = await c.query('UPDATE comandas SET dados = $2 WHERE id = $1 RETURNING *', [linha.id, d]);
    return comandaDaEquipe(rows[0], usuario);
  });
  if (r.erro) falhar(...r.erro);
  return r;
}

/** Pediu pela mesa com o celular: cria o cadastro (nome + celular, sem endereço). Se já existe, fica como está. */
async function cadastroDaMesa(tel, nome) {
  try {
    await db.query('INSERT INTO clientes (telefone, nome) VALUES ($1, $2) ON CONFLICT (telefone) DO NOTHING', [tel, nome]);
  } catch (err) {
    console.error('Não consegui salvar o cadastro da mesa:', mascararCelulares(err.message)); // o pedido já foi; o cadastro não pode travar a mesa
  }
}

/** Garçom, atendente ou administrador troca a palavra-chave da comanda (o cliente esqueceu, ou alguém de fora ficou sabendo). */
async function trocarPalavra(mesa, nova, por, usuario = null) {
  const escolhida = limparPalavra(nova);
  if (nova && (escolhida.length < 3 || escolhida.length > 15)) falhar(400, 'Use uma palavra de 3 a 15 letras, sem espaço.');
  return db.tx(async (c) => {
    const linha = await comandaAberta(c, Number(mesa));
    if (!linha) falhar(404, `A ${mesaTexto(mesa)} não tem comanda aberta.`);
    const d = linha.dados;
    d.palavra = escolhida || sortearPalavra(d.palavra);
    delete d.erros; // quem errou demais pode tentar de novo com a palavra nova
    (d.palavraTrocas ||= []).push({ em: Date.now(), por });
    if (usuario?.usuario && !(d.equipeLiberada ||= []).includes(usuario.usuario)) d.equipeLiberada.push(usuario.usuario); // quem trocou sabe a nova
    const { rows } = await c.query('UPDATE comandas SET dados = $2 WHERE id = $1 RETURNING *', [linha.id, d]);
    return comandaDaLinha(rows[0]);
  });
}

/** Quem pode mudar o quê numa rodada: o painel faz a cozinha, o garçom serve. */
const PASSOS = { recebido: 'preparo', preparo: 'pronto', pronto: 'servido' };
async function statusRodada(mesa, indice, status, perfil, por = '') {
  return db.tx(async (c) => {
    /* Aceitar (em preparo) pede o caixa de hoje; pronto e servido, só o caixa aberto */
    await exigirCaixa(c, { doDia: status === 'preparo' });
    const linha = await comandaAberta(c, Number(mesa));
    if (!linha) falhar(404, `A ${mesaTexto(mesa)} não tem comanda aberta.`);
    const r = linha.dados.rodadas[Number(indice)];
    if (!r) falhar(404, 'Pedido da comanda não encontrado.');
    if (PASSOS[r.status] !== status) falhar(409, 'Esse pedido já mudou em outro aparelho. A tela vai atualizar.');
    if (perfil === 'garcom' && status !== 'servido') falhar(403, 'Somente o atendente marca o pedido como em preparo ou pronto, pelo painel.');
    r.status = status;
    r[`${status}Em`] = Date.now();
    /* Estoque (ajuste 80): a rodada foi para o preparo, os ingredientes saem */
    if (status === 'preparo' && loja.baixaAutomatica()) await estoque.baixarRodada(c, loja.obter().cardapio, linha.mesa, r, por);
    const { rows } = await c.query('UPDATE comandas SET dados = $2 WHERE id = $1 RETURNING *', [linha.id, linha.dados]);
    const comanda = comandaDaLinha(rows[0]);
    const tipo = { preparo: 'mesa_preparo', pronto: 'mesa_pronto' }[status];
    if (tipo) avisarMesa(comanda, r, tipo, comanda.total);
    if (status === 'pronto') push.equipe('mesa_pronto', { mesa: comanda.mesa, itens: r.itens, indice: Number(indice) }); // chama o garçom
    return comanda;
  });
}

/**
 * Tira um item da conta da mesa (lançado errado, cliente desistiu, acabou na cozinha).
 * Só atendente e administrador, com motivo. Nada some: fica em "cancelamentos" com quem, quando e por quê.
 * Pode tirar só parte da quantidade (ex.: 1 de 3 refris). Se a mesa ficar sem nada, a comanda é encerrada sem conta.
 * usuario (decisão do dono de 07/12): item já servido só sai com "Cancelar pedidos e mesas" (na prática, é um desconto);
 * item que ainda não foi servido continua só com a tela Comandas. usuario é obrigatório (revisão de 07/12).
 */
async function tirarItemComanda(mesa, rodadaI, itemI, { qtd, motivo }, por, usuario = null) {
  if (!usuario) falhar(403, 'Não foi possível identificar quem está tirando o item. Entre de novo e tente novamente.');
  return mexerNaComanda(mesa, motivo, por, (d) => {
    const r = d.rodadas[Number(rodadaI)];
    const item = r?.itens[Number(itemI)];
    if (!item) falhar(409, 'Esse item já mudou em outro aparelho. A tela vai atualizar.');
    if (r.status === 'servido' && !require('./permissoes').pode(usuario, 'pedidos.cancelar')) {
      falhar(403, 'Este item já foi servido. Para tirá-lo da conta, é preciso a permissão "Cancelar pedidos e mesas".');
    }
    const q = qtd == null ? item.qtd : parseInt(qtd, 10);
    if (!(q >= 1 && q <= item.qtd)) falhar(400, `Escolha de 1 a ${item.qtd}.`);
    const tirados = [{ rodada: Number(rodadaI) + 1, statusRodada: r.status, item: { ...item, qtd: q } }];
    if (q === item.qtd) r.itens.splice(Number(itemI), 1); else item.qtd -= q;
    if (!r.itens.length) d.rodadas.splice(Number(rodadaI), 1);
    return tirados;
  });
}

/** Cancela um pedido inteiro da mesa (uma rodada), com motivo. Os itens ficam em "Tirados da conta". */
async function cancelarRodada(mesa, rodadaI, { motivo }, por) {
  return mexerNaComanda(mesa, motivo, por, (d) => {
    const i = Number(rodadaI);
    const r = d.rodadas[i];
    if (!r) falhar(409, 'Esse pedido da mesa já mudou em outro aparelho. A tela vai atualizar.');
    d.rodadas.splice(i, 1);
    return r.itens.map((item) => ({ rodada: i + 1, statusRodada: r.status, pedidoInteiro: true, item: { ...item } }));
  });
}

/** Cancela a comanda inteira (ex.: aberta por engano): todos os itens saem e a mesa fica livre, sem venda. */
async function cancelarComanda(mesa, { motivo }, por) {
  return mexerNaComanda(mesa, motivo, por, (d) => {
    const itens = d.rodadas.flatMap((r, i) => r.itens.map((item) => ({ rodada: i + 1, statusRodada: r.status, comandaInteira: true, item: { ...item } })));
    d.rodadas = [];
    return itens;
  });
}

/**
 * Tira itens da comanda aberta (um item, um pedido ou tudo). Só atendente e administrador, com motivo.
 * Não mexe em dinheiro (a mesa ainda não pagou), por isso funciona mesmo com o caixa fechado, como cancelar pedido.
 * Nada some: fica em "cancelamentos" com quem, quando e por quê. Se a mesa ficar sem nada, ela é liberada sem conta.
 */
async function mexerNaComanda(mesa, motivo, por, tirar) {
  const porque = texto(motivo, 200);
  if (!porque) falhar(400, 'Informe o motivo.');
  return db.tx(async (c) => {
    const linha = await comandaAberta(c, Number(mesa));
    if (!linha) falhar(404, `A ${mesaTexto(mesa)} não tem comanda aberta.`);
    const d = linha.dados;
    const em = Date.now();
    const tirados = tirar(d);
    /* Mesa com uma parte paga antes: a conta não pode ficar menor que o que já foi pago (nem a mesa ser cancelada) */
    const jaPagoAntes = valorParteAntes(d);
    if (jaPagoAntes > 0) {
      const consumo = arred(d.rodadas.reduce((s, x) => s + somaItens(x.itens), 0));
      const comServico = arred(consumo + valorDoServico(servicoDaMesa({ ...linha, dados: d, total: consumo })));
      if (!d.rodadas.length || comServico < jaPagoAntes - 0.005) falhar(409, `A ${mesaTexto(linha.mesa)} já tem ${reaisTexto(jaPagoAntes)} pagos antes. A conta não pode ficar menor que isso: feche a conta (com desconto, se precisar).`);
    }
    /* Estoque: o que já tinha saído e ainda estava na cozinha volta (servido não volta) */
    await estoque.devolverDaMesa(c, linha.mesa, tirados, por);
    (d.cancelamentos ||= []).push(...tirados.map((t) => ({ em, por, motivo: porque, ...t })));
    const total = arred(d.rodadas.reduce((s, x) => s + somaItens(x.itens), 0));
    if (!d.rodadas.length) {
      /* Mesa ficou sem nada: libera sem conta (fica guardada como cancelada, não entra em vendas) */
      d.cancelada = { em, por, motivo: porque };
      d.pediuConta = false;
      await c.query('UPDATE comandas SET aberta = false, fechada_em = now(), dados = $2, total = 0 WHERE id = $1', [linha.id, d]);
      return { liberada: true };
    }
    const { rows } = await c.query('UPDATE comandas SET dados = $2, total = $3 WHERE id = $1 RETURNING *', [linha.id, d, total]);
    return comandaDaLinha(rows[0]);
  });
}

/* quem (Lote 10): { tipo: 'cliente' | 'garcom' | 'equipe', quem } — o garçom "Mandar para o caixa" mostra "Enviado ao caixa às HH:MM".
   Desfazer (sim = false) tira o pedido de conta e quem mandou. */
async function pedirConta(mesa, sim = true, quem = null) {
  return db.tx(async (c) => {
    const linha = await comandaAberta(c, Number(mesa));
    if (!linha) falhar(404, 'Essa comanda já foi fechada.');
    /* Pedir de novo uma conta já pedida (o cliente e depois o garçom, ou o mesmo toque repetido): fica o primeiro pedido,
       com a hora e quem pediu (a mesa não perde o lugar na fila de Contas para receber) */
    const jaPedida = !!linha.dados.pediuConta;
    linha.dados.pediuConta = !!sim;
    if (sim && !jaPedida) Object.assign(linha.dados, { contaPedidaEm: Date.now(), contaPedidaPor: { tipo: quem?.tipo || 'cliente', ...(quem?.quem ? { quem: texto(quem.quem, 60) } : {}) } });
    if (!sim) delete linha.dados.contaPedidaPor; // desfazer
    const { rows } = await c.query('UPDATE comandas SET dados = $2 WHERE id = $1 RETURNING *', [linha.id, linha.dados]);
    const comanda = comandaDaLinha(rows[0]);
    if (sim && !jaPedida) push.equipe('mesa_conta', { mesa: comanda.mesa, total: comanda.total }, { exceto: quem?.id ?? null }); // quem pediu não é avisado
    return comanda;
  });
}

/**
 * Fecha a conta: confere que os pagamentos cobrem o total (com ou sem os 10%),
 * a comanda vira um pedido antigo e cada pagamento entra no caixa.
 */
/* usuario (Etapa 3): quem fecha. Com o aviso "em recebimento" de outra pessoa valendo, recusa (409).
   esperado (Etapa 3): o total que a tela mostrava; se a conta mudou nesse meio tempo, recusa (409) para conferir. */
/* tx e semAviso (receber várias contas juntas, 07/12): dentro da transação de quem chama, e o agradecimento fica com ele */
async function fecharComanda(mesa, { pagamentos, pessoas = 1, ajuste, esperado, abertaEm }, por, perfil = '', usuario = null, { c: tx = null, semAviso = false } = {}) {
  if (!Array.isArray(pagamentos) || !pagamentos.length) falhar(400, 'Informe o pagamento.');
  return emTx(tx, async (c) => {
    const caixa = await exigirCaixa(c); // a mesa de ontem ainda fecha no caixa de ontem
    const linha = await comandaAberta(c, Number(mesa));
    if (!linha) falhar(404, 'Essa comanda já foi fechada.');
    /* Lote 3C: a tela manda qual comanda estava vendo (abertaEm; a comanda aberta ainda não tem número). Uma nova
       tentativa depois de "sem resposta" não fecha a comanda seguinte da mesma mesa. */
    if (abertaEm != null && linha.dados.abertaEm && Number(abertaEm) !== Number(linha.dados.abertaEm)) falhar(409, 'Esta mesa foi fechada e reaberta. Confira a conta.');
    exigirTudoServido(linha);
    conferirRecebendo(linha.dados, usuario || { nome: por }, `A ${mesaTexto(linha.mesa)} está sendo recebida`);
    return fecharLinhaComanda(c, caixa, linha, { pagamentos, pessoas, ajuste, esperado }, por, perfil, usuario, semAviso);
  });
}

/* Conta da mesa só fecha com tudo servido (decisão do dono, 12/12): "a comanda tem que ser fechada quando o produto foi
   servido". Pedido ainda não aceito, em preparo ou pronto (esperando o garçom levar) segura o fechamento, na mesa inteira
   e na conta separada por pessoa. Se o cliente desistiu ou foi embora, tira o item da conta ou cancela o pedido (com motivo). */
const ESPERANDO = { recebido: 'ainda não aceito', preparo: 'em preparo', pronto: 'pronto, falta marcar como servido' };
function faltaServir(rodadas) {
  return (rodadas || []).filter((r) => r.status !== 'servido');
}
function exigirTudoServido(linha) {
  const faltam = faltaServir(linha.dados.rodadas);
  if (!faltam.length) return;
  const itens = faltam.flatMap((r) => r.itens.map((i) => `${i.fracao ? '' : `${i.qtd}× `}${i.nome || 'item'} (${ESPERANDO[r.status] || r.status})`));
  const lista = itens.length > 6 ? `${itens.slice(0, 6).join(', ')} e mais ${itens.length - 6}` : itens.join(', ');
  falhar(409, `A conta da ${mesaTexto(linha.mesa)} só pode ser fechada depois que tudo for servido. Falta servir: ${lista}. Se o cliente desistiu, tire o item da conta.`);
}

/**
 * O fechamento em si (sem procurar a comanda): confere os pagamentos, dá o número, grava e lança cada pagamento no caixa.
 * Usado pelo fechar conta de sempre e pela conta separada por pessoa (receberParte, 11/12), que fecha uma comanda
 * nova só com os itens daquela pessoa.
 */
async function fecharLinhaComanda(c, caixa, linha, { pagamentos, pessoas = 1, ajuste, esperado }, por, perfil = '', usuario = null, semAviso = false) {
  /* Serviço da mesa (Etapa 5 · lote 6): total = consumo + serviço; o esperado da tela inclui o serviço */
  const sv = servicoDaMesa(linha);
  const taxa = valorDoServico(sv); // junção com a Etapa 4 (lote 6c): o valor nos dois formatos de servicoDaMesa
  const totalFinal = arred(Number(linha.total) + taxa);
  conferirEsperado(esperado, totalFinal);
  const conferidos = [];
  for (const p of pagamentos) {
    if (p.forma !== 'convenio') { conferidos.push(await conferirPagamento(p, { canal: 'mesa', c })); continue; }
    const v = numero(p.valor);
    if (!(v > 0)) falhar(400, 'Informe o valor do convênio.');
    const conv = await conferirConvenio(c, p.telefone, v, null);
    conferidos.push({ forma: 'convenio', valor: v, telefone: conv.telefone, cliente: conv.nome });
  }
  /* Desconto ou valor a mais na conta da mesa (item 20): os pagamentos somam o valor cobrado */
  const ajusteValor = conferirAjuste(totalFinal, ajuste, por, usuario || perfil, 'nesta conta');
  /* Revisão: desconto ou acréscimo só com o total que a tela mostrava (senão um item acrescentado vira desconto) */
  conferirTotal(esperado, totalFinal, { ajuste, telaAntiga: true });
  const cobrar = ajusteValor ? ajusteValor.cobrado : totalFinal;
  const pago = arred(conferidos.reduce((s, p) => s + p.valor, 0));
  /* Mesa com uma parte paga antes (Miguel, 18/12: "metade no Pix agora e o resto depois"): os pagamentos de agora
     completam o que falta. As partes de antes já estão no caixa (pagarParteMesa) e entram na conta fechada. */
  const antes = linha.dados.parteAntes?.pagamentos || [];
  const jaPago = arred(antes.reduce((s, p) => s + Number(p.valor), 0));
  if (jaPago > cobrar + 0.005) falhar(409, `A ${mesaTexto(linha.mesa)} já tem ${reaisTexto(jaPago)} pagos antes, mais que a conta (${reaisTexto(cobrar)}).`);
  if (Math.abs(pago + jaPago - cobrar) > 0.02) {
    if (jaPago > 0) falhar(400, `A ${mesaTexto(linha.mesa)} já tem ${reaisTexto(jaPago)} pagos antes: falta ${reaisTexto(arred(cobrar - jaPago))}. Atualize a tela e confira.`);
    falhar(400, `Os pagamentos somam ${pago.toFixed(2).replace('.', ',')}, mas a conta é ${cobrar.toFixed(2).replace('.', ',')}.`);
  }

  /* Serviço (lote 6): o desconto (ou acréscimo) é rateado na mesma proporção entre consumo e serviço; o serviço cobrado
     é dividido entre os pagamentos (centavos exatos) e, em cada um, por garçom (servicoPor) */
  /* Lote 9b (decisão do dono, seção 24): o ACRÉSCIMO é da loja e não aumenta o serviço (fica no consumo); o desconto continua rateado */
  const servCobrado = taxa > 0 ? Math.min(cent(taxa), Math.round((cent(taxa) * cent(cobrar)) / cent(totalFinal))) : 0;
  /* A parte paga antes já levou a fatia dela do serviço: os pagamentos de agora levam o resto */
  const servAntes = antes.reduce((s, p) => s + cent(p.servico || 0), 0);
  const servPartes = servicoMesa.ratear(Math.max(0, servCobrado - servAntes), conferidos.map((p) => cent(p.valor)));
  const servicoPor = servCobrado > 0 ? await servicoMesa.pesos(linha.dados, { nome: por, perfil: usuario?.perfil || perfil, usuario: usuario?.usuario || null },
    async (quem) => (await c.query('SELECT perfil, usuario FROM usuarios WHERE lower(nome) = lower($1) LIMIT 1', [quem])).rows[0] || null) : [];

  const { rows: [{ n }] } = await c.query("SELECT nextval('comandas_num')::int AS n");
  const daAntes = antes.map((p) => ({ forma: p.forma, valor: Number(p.valor), ...(p.recebido != null ? { recebido: p.recebido } : {}), ...(p.troco != null ? { troco: p.troco } : {}),
    ...(p.caixa != null ? { caixa: p.caixa, caixaNome: p.caixaNome || '' } : {}), antes: true }));
  const todos = [...daAntes, ...conferidos];
  const forma = todos.length > 1 ? 'misto' : todos[0].forma;
  const divisao = Math.min(50, Math.max(1, parseInt(pessoas, 10) || 1)); // em quantas pessoas a conta foi dividida
  const dados = { ...linha.dados, numero: n, fechadaEm: Date.now(), forma, pagamentos: todos, servico: taxa, divisao, por, pediuConta: false, ...(ajusteValor ? { ajusteValor } : {}), recebendo: undefined,
    ...(taxa > 0 ? { servicoBp: sv.bp, servicoCobrado: servCobrado / 100, servicoPor } : {}) };
  const { rows } = await c.query(
    'UPDATE comandas SET aberta = false, numero = $2, fechada_em = now(), dados = $3, total = $4 WHERE id = $1 RETURNING *',
    [linha.id, n, dados, totalFinal]);
  /* O ajuste fica só no 1º pagamento da mesa, para não contar o desconto uma vez por pessoa */
  for (const [i, p] of conferidos.entries()) {
    const servico = servPartes[i] > 0 ? { servico: servPartes[i] / 100, servicoBp: sv.bp, servicoPor } : {};
    await registrar(c, caixa, { tipo: 'comanda', comanda: n, divisao, ref: `${mesaTexto(linha.mesa)}${linha.dados.pessoa ? ` · ${linha.dados.pessoa}` : ''} · comanda #${n}`, ...p, ...servico, ...(i === 0 ? ajusteDoMovimento(ajusteValor) : {}), por });
  }
  /* A parte paga antes passa a ser desta comanda (Movimentações junta as partes pelo número da comanda) */
  for (const p of antes) await ligarParteAntes(c, caixa, p.id, n, `${mesaTexto(linha.mesa)}${linha.dados.pessoa ? ` · ${linha.dados.pessoa}` : ''} · comanda #${n}`);
  const fechada = comandaDaLinha(rows[0]);
  /* Conta separada por pessoa: quem já recebeu o agradecimento numa parte não recebe de novo no fim */
  const ja = new Set(linha.dados.agradecidos || []);
  const rodadasAviso = (rows[0].dados.rodadas || []).filter((r) => !ja.has(r.telefone));
  if (!semAviso) agradecerMesa(fechada, rodadasAviso, cobrar);
  /* semAviso: quem chama agradece depois de gravar tudo (as rodadas com o celular ficam só no servidor) */
  return semAviso ? { fechada, cobrar, agradecer: () => agradecerMesa(fechada, rodadasAviso, cobrar) } : fechada;
}

/**
 * Conta separada por pessoa (pedido do dono, 11/12): na mesa com várias pessoas, o garçom (ou o painel, em Comandas)
 * marca os itens de uma pessoa e recebe só deles. Esses itens saem da conta da mesa e viram uma comanda própria, já
 * fechada e paga (número, pagamentos no caixa e comprovante, como qualquer conta de mesa). A mesa continua aberta com
 * o resto, até a última pessoa pagar. Marcar tudo o que falta é o fechar conta de sempre.
 *   itens: [{ rodada, item, qtd, id }] (índices da comanda aberta; id confere que o item é o mesmo)
 *   pessoa: o nome de quem está pagando (opcional, aparece no caixa, na notinha e na conta da mesa)
 *   esperado: o total desta parte que a tela mostrava (consumo + serviço); mudou, recusa (409)
 * Só itens já servidos (12/12; antes valia também o pronto): o que ainda não foi servido continua na conta da mesa.
 */
/**
 * Dividir um item entre pessoas (pedido do dono, 11/12): ex.: a porção que o João e a Fernanda dividem. Uma unidade do
 * item vira N partes ("1/2 de Porção de Batata"), com o preço dividido em centavos exatos (o centavo que sobra fica nas
 * últimas partes). Cada pessoa marca a sua parte no "Separar por pessoa".
 * Dividir de novo uma parte: se o item ainda está inteiro na mesa (nenhuma parte paga), as partes se juntam e o item é
 * dividido do zero (de 2 para 3 pessoas: 1/3 para cada); se alguém já pagou, divide só aquela parte (1/2 em 2 = 1/4).
 * fracao no item: { grupo, num, den, nome (o nome do item inteiro), unit (o preço do item inteiro, em centavos) }.
 */
const mdc = (a, b) => (b ? mdc(b, a % b) : a);
const nomeFracao = (num, den, nome) => { const g = mdc(num, den); return `${num / g}/${den / g} de ${nome}`; };
function partesDoPreco(centavos, n) {
  const base = Math.floor(centavos / n);
  const sobra = centavos - base * n;
  return Array.from({ length: n }, (_, k) => base + (k >= n - sobra ? 1 : 0));
}
async function dividirItemComanda(mesa, rodadaI, itemI, { partes, id, abertaEm } = {}, por, usuario = null) {
  const n = Number(partes);
  if (!Number.isInteger(n) || n < 2 || n > 20) falhar(400, 'Escolha em quantas pessoas dividir (de 2 a 20).');
  return db.tx(async (c) => {
    const linha = await comandaAberta(c, Number(mesa));
    if (!linha) falhar(404, 'Essa comanda já foi fechada.');
    if (abertaEm != null && linha.dados.abertaEm && Number(abertaEm) !== Number(linha.dados.abertaEm)) falhar(409, 'Esta mesa foi fechada e reaberta. Confira a conta.');
    conferirRecebendo(linha.dados, usuario || { nome: por }, `A ${mesaTexto(linha.mesa)} está sendo recebida`);
    const d = linha.dados;
    const ri = Number(rodadaI);
    const ii = Number(itemI);
    const rod = Number.isInteger(ri) ? d.rodadas[ri] : null;
    const it = rod && Number.isInteger(ii) ? rod.itens[ii] : null;
    if (!it || (id != null && String(id) !== String(it.id))) falhar(409, 'A conta da mesa mudou em outro aparelho. Confira os itens.');
    if (!['pronto', 'servido'].includes(rod.status)) falhar(409, 'Este item ainda está na cozinha. Ele pode ser dividido depois de pronto.');
    const { fracao: _f, ...semFracao } = it;
    const peca = (num, den, nome, unit, grupo, centavos) => ({ ...semFracao, qtd: 1, preco: centavos / 100, nome: nomeFracao(num, den, nome), fracao: { grupo, num, den, nome, unit } });
    let inicio = ii;
    let novos;
    if (it.fracao) {
      const f = it.fracao;
      const irmas = rod.itens.map((x, k) => [x, k]).filter(([x]) => x.fracao?.grupo === f.grupo);
      const soma = irmas.reduce((t, [x]) => t + x.fracao.num / x.fracao.den, 0);
      if (Math.abs(soma - 1) < 1e-9) {
        /* O item ainda está inteiro na mesa: junta as partes e divide do zero */
        inicio = irmas[0][1];
        irmas.map(([, k]) => k).sort((a, b) => b - a).forEach((k) => rod.itens.splice(k, 1));
        novos = partesDoPreco(f.unit, n).map((cv) => peca(1, n, f.nome, f.unit, f.grupo, cv));
      } else {
        rod.itens.splice(ii, 1);
        novos = partesDoPreco(cent(it.preco), n).map((cv) => peca(f.num, f.den * n, f.nome, f.unit, f.grupo, cv));
      }
    } else {
      const unit = cent(it.preco);
      const grupo = `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      const nome = it.nome || loja.obter().cardapio.produtos.find((p) => Number(p.id) === Number(it.id))?.nome || 'Item';
      if (it.qtd > 1) { it.qtd -= 1; inicio = ii + 1; } else rod.itens.splice(ii, 1);
      novos = partesDoPreco(unit, n).map((cv) => peca(1, n, nome, unit, grupo, cv));
    }
    rod.itens.splice(inicio, 0, ...novos);
    (d.divisoesItens ||= []).push({ em: Date.now(), por, item: novos[0].fracao.nome, partes: n });
    d.divisoesItens = d.divisoesItens.slice(-50);
    const total = arred(d.rodadas.reduce((t, x) => t + somaItens(x.itens), 0));
    const { rows: [nova] } = await c.query('UPDATE comandas SET dados = $2, total = $3 WHERE id = $1 RETURNING *', [linha.id, d, total]);
    return comandaDaEquipe(nova, usuario);
  });
}

/* chave: a chave de envio (Lote 3C). A resposta se perdeu e a tela mandou de novo: devolve a parte que já foi paga
   (com repetida: true), sem cobrar outra vez. */
async function receberParte(mesa, { itens: escolhidos, pessoa, pagamentos, ajuste, esperado, abertaEm, chave: chaveRecebida } = {}, por, perfil = '', usuario = null) {
  if (!Array.isArray(escolhidos) || !escolhidos.length) falhar(400, 'Marque os itens desta pessoa.');
  if (!Array.isArray(pagamentos) || !pagamentos.length) falhar(400, 'Informe o pagamento.');
  if (escolhidos.length > 300) falhar(400, 'Itens demais.');
  const nomePessoa = texto(pessoa, 60);
  const chave = chaveDoEnvio(chaveRecebida);
  const r = await db.tx(async (c) => {
    const caixa = await exigirCaixa(c);
    if (chave) {
      const { rows: [ja] } = await c.query("SELECT * FROM comandas WHERE mesa = $1 AND NOT aberta AND fechada_em > now() - interval '1 day' AND dados->>'chaveParte' = $2", [Number(mesa), chave]);
      if (ja) {
        const atual = await comandaAberta(c, Number(mesa));
        return { fechada: comandaDaLinha(ja), repetida: true, tudo: !atual, comanda: atual ? comandaDaEquipe(atual, usuario) : null, agradecer: () => {} };
      }
    }
    const linha = await comandaAberta(c, Number(mesa));
    if (!linha) falhar(404, 'Essa comanda já foi fechada.');
    if (abertaEm != null && linha.dados.abertaEm && Number(abertaEm) !== Number(linha.dados.abertaEm)) falhar(409, 'Esta mesa foi fechada e reaberta. Confira a conta.');
    conferirRecebendo(linha.dados, usuario || { nome: por }, `A ${mesaTexto(linha.mesa)} está sendo recebida`);
    const d = linha.dados;
    if (valorParteAntes(d) > 0) falhar(409, `A ${mesaTexto(linha.mesa)} já tem ${reaisTexto(valorParteAntes(d))} pagos antes. Feche a conta da mesa inteira (Uma forma só ou Mais de uma forma).`);
    const mudou = () => falhar(409, 'A conta da mesa mudou em outro aparelho. Confira os itens e marque de novo.');
    const marcados = new Map();
    for (const e of escolhidos) {
      const ri = Number(e?.rodada);
      const ii = Number(e?.item);
      const q = Number(e?.qtd);
      const rod = Number.isInteger(ri) ? d.rodadas[ri] : null;
      const it = rod && Number.isInteger(ii) ? rod.itens[ii] : null;
      if (!it || (e.id != null && String(e.id) !== String(it.id))) mudou();
      if (!Number.isInteger(q) || q < 1 || q > it.qtd) mudou();
      if (rod.status !== 'servido') falhar(409, 'Há itens marcados que ainda não foram servidos. Eles só podem ser pagos depois de servidos na mesa.');
      const k = `${ri}:${ii}`;
      if (marcados.has(k)) falhar(400, 'O mesmo item foi marcado duas vezes.');
      marcados.set(k, { ri, ii, q });
    }
    const qtdMesa = d.rodadas.reduce((s, x) => s + x.itens.reduce((t, i) => t + i.qtd, 0), 0);
    const qtdMarcada = [...marcados.values()].reduce((s, x) => s + x.q, 0);
    /* Marcou tudo o que falta: é o fechar conta de sempre (a mesa fica livre) */
    if (qtdMarcada === qtdMesa) {
      if (nomePessoa) d.pessoa = nomePessoa;
      if (chave) d.chaveParte = chave;
      const x = await fecharLinhaComanda(c, caixa, linha, { pagamentos, pessoas: 1, ajuste, esperado }, por, perfil, usuario, true);
      return { ...x, tudo: true };
    }
    /* As rodadas desta pessoa (cópias só com os itens marcados) */
    const parteRodadas = [];
    d.rodadas.forEach((rod, ri) => {
      const itens = rod.itens.map((it, ii) => (marcados.has(`${ri}:${ii}`) ? { ...it, qtd: marcados.get(`${ri}:${ii}`).q } : null)).filter(Boolean);
      if (itens.length) parteRodadas.push({ ...rod, itens });
    });
    /* E saem da conta da mesa (de trás para frente, para os índices não mudarem no meio) */
    [...marcados.values()].sort((a, b) => b.ri - a.ri || b.ii - a.ii).forEach(({ ri, ii, q }) => {
      const it = d.rodadas[ri].itens[ii];
      if (q === it.qtd) d.rodadas[ri].itens.splice(ii, 1); else it.qtd -= q;
    });
    d.rodadas = d.rodadas.filter((x) => x.itens.length);
    const dadosParte = {
      nome: nomePessoa || d.nome || '', ...(nomePessoa ? { pessoa: nomePessoa } : {}), parteDe: { abertaEm: d.abertaEm, nome: d.nome || '' },
      abertaEm: d.abertaEm, abertaPor: d.abertaPor, pessoas: 1, pediuConta: false, rodadas: parteRodadas,
      ...(d.servicoMesa ? { servicoMesa: d.servicoMesa } : {}), ...(d.telefone ? { telefone: d.telefone } : {}), ...(chave ? { chaveParte: chave } : {}),
    };
    const totalParte = arred(parteRodadas.reduce((s, x) => s + somaItens(x.itens), 0));
    const { rows: [nova] } = await c.query('INSERT INTO comandas (mesa, aberta, dados, total, aberta_em) VALUES ($1, false, $2, $3, $4) RETURNING *',
      [linha.mesa, dadosParte, totalParte, linha.aberta_em]);
    const x = await fecharLinhaComanda(c, caixa, nova, { pagamentos, pessoas: 1, ajuste, esperado }, por, perfil, usuario, true);
    /* A conta da mesa guarda quem já pagou (aparece no garçom e no painel) */
    const tels = [...new Set(parteRodadas.filter((p) => p.por === 'qr' && p.telefone).map((p) => p.telefone))];
    (d.partesPagas ||= []).push({ numero: x.fechada.numero, pessoa: nomePessoa, valor: x.cobrar, em: Date.now(), por, formas: x.fechada.pagamentos.map((p) => p.forma) });
    d.agradecidos = [...new Set([...(d.agradecidos || []), ...tels])];
    const total = arred(d.rodadas.reduce((s, y) => s + somaItens(y.itens), 0));
    const { rows: [aberta] } = await c.query('UPDATE comandas SET dados = $2, total = $3 WHERE id = $1 RETURNING *', [linha.id, d, total]);
    return { ...x, comanda: comandaDaEquipe(aberta, usuario) };
  });
  r.agradecer();
  return { parte: r.fechada, tudo: !!r.tudo, comanda: r.comanda || null, ...(r.repetida ? { repetida: true } : {}) };
}

/* ---------- Mesa: uma parte paga agora, o resto depois (Miguel, 18/12) ----------
   Ex.: a mesa paga metade no Pix agora e o resto mais tarde, em qualquer forma. Cada forma entra no caixa na hora
   (venda do salão, "pago antes"), fica em dados.parteAntes da comanda aberta e a mesa continua aberta com o que falta.
   No fechar conta, os pagamentos de agora completam o resto e a parte de antes passa a ser da comanda fechada.
   Enquanto houver parte paga: sem separar por pessoa, sem mudar o serviço, e a conta não fica menor que o já pago. */
const valorParteAntes = (d) => arred((d?.parteAntes?.pagamentos || []).reduce((s, p) => s + Number(p.valor), 0));
async function ligarParteAntes(c, caixa, id, numero, ref) {
  if (!id) return;
  await c.query(`UPDATE caixa_movimentos SET comanda = $1,
      descricao = CASE WHEN descricao LIKE 'Serviço · %' THEN 'Serviço · ' || $2 ELSE $2 END
    WHERE origem = 'venda' AND comanda IS NULL AND pedido IS NULL AND detalhes->>'ref' = $3`, [Number(numero), ref, String(id)]);
  if (usaJson(caixa)) {
    const m = caixa.dados.movimentos.find((x) => x.id === id);
    if (m) { m.comanda = Number(numero); m.ref = ref; delete m.parteMesa; await gravarTurno(c, caixa); }
  }
}
async function pagarParteMesa(mesa, { pagamentos, esperado, abertaEm } = {}, por, perfil = '', usuario = null) {
  if (!Array.isArray(pagamentos) || !pagamentos.length) falhar(400, 'Informe o pagamento.');
  if (pagamentos.length > 10) falhar(400, 'Formas demais.');
  if (pagamentos.some((p) => p?.forma === 'convenio')) falhar(400, 'Convênio não entra numa parte paga antes. Use o convênio no fechar conta.');
  return db.tx(async (c) => {
    const caixa = await exigirCaixa(c);
    const linha = await comandaAberta(c, Number(mesa));
    if (!linha) falhar(404, 'Essa comanda já foi fechada.');
    if (abertaEm != null && linha.dados.abertaEm && Number(abertaEm) !== Number(linha.dados.abertaEm)) falhar(409, 'Esta mesa foi fechada e reaberta. Confira a conta.');
    conferirRecebendo(linha.dados, usuario || { nome: por }, `A ${mesaTexto(linha.mesa)} está sendo recebida`);
    const sv = servicoDaMesa(linha);
    const taxa = valorDoServico(sv);
    const totalFinal = arred(Number(linha.total) + taxa);
    conferirEsperado(esperado, totalFinal);
    const conferidos = [];
    for (const p of pagamentos) conferidos.push(await conferirPagamento(p, { canal: 'mesa', c }));
    const d = linha.dados;
    const jaPago = valorParteAntes(d);
    const agora = arred(conferidos.reduce((s, p) => s + p.valor, 0));
    if (arred(jaPago + agora) >= totalFinal - 0.005) falhar(400, `Com ${reaisTexto(agora)} a conta fica paga. Use "Confirmar pagamento e liberar mesa".`);
    /* O serviço: cada parte leva a sua fatia (proporcional), para o serviço não ser contado duas vezes no fechamento */
    const servPartes = taxa > 0 ? servicoMesa.ratear(Math.round((cent(taxa) * cent(agora)) / cent(totalFinal)), conferidos.map((p) => cent(p.valor))) : [];
    const servicoPor = taxa > 0 ? await servicoMesa.pesos(d, { nome: por, perfil: usuario?.perfil || perfil, usuario: usuario?.usuario || null },
      async (quem) => (await c.query('SELECT perfil, usuario FROM usuarios WHERE lower(nome) = lower($1) LIMIT 1', [quem])).rows[0] || null) : [];
    const ref = `${mesaTexto(linha.mesa)}${d.pessoa ? ` · ${d.pessoa}` : ''} · parte paga antes`;
    const em = Date.now();
    d.parteAntes ||= { pagamentos: [] };
    for (const [i, p] of conferidos.entries()) {
      const servico = servPartes[i] > 0 ? { servico: servPartes[i] / 100, servicoBp: sv.bp, servicoPor } : {};
      const novo = await registrar(c, caixa, { tipo: 'comanda', comanda: null, parteMesa: true, antecipado: true, ref, ...p, ...servico, por });
      d.parteAntes.pagamentos.push({ id: novo.id, forma: p.forma, valor: p.valor, ...(p.recebido != null ? { recebido: p.recebido, troco: p.troco } : {}),
        caixa: novo.caixa ?? null, caixaNome: novo.caixaNome || '', ...(servPartes[i] > 0 ? { servico: servPartes[i] / 100 } : {}), por, em });
    }
    const { rows: [nova] } = await c.query('UPDATE comandas SET dados = $2 WHERE id = $1 RETURNING *', [linha.id, d]);
    return { comanda: comandaDaEquipe(nova, usuario), pago: agora, falta: arred(totalFinal - jaPago - agora) };
  });
}

/**
 * Serviço da mesa (Etapa 5 · lote 6): incluir ou retirar o serviço da conta aberta. Sem motivo (decisão do dono):
 * registra quem fez e quando em dados.servicoMesa.historico. Respeita o "em recebimento" (outra pessoa recebendo: 409).
 */
async function servicoNaComanda(mesa, { aplicar } = {}, por, usuario = null) {
  const cfg = servicoMesa.config();
  if (!cfg.ativo) falhar(409, 'O serviço da mesa está desligado nas configurações.');
  if (typeof aplicar !== 'boolean') falhar(400, 'Informe se o serviço entra na conta.');
  return db.tx(async (c) => {
    const linha = await comandaAberta(c, Number(mesa));
    if (!linha) falhar(404, 'Essa comanda já foi fechada.');
    conferirRecebendo(linha.dados, usuario || { nome: por }, `A ${mesaTexto(linha.mesa)} está sendo recebida`);
    const d = linha.dados;
    if (valorParteAntes(d) > 0) falhar(409, 'O serviço só pode ser incluído ou retirado antes do 1º pagamento.');
    const antes = servicoMesa.aplicado(d, cfg);
    /* Lote 9b: a escolha fica SEMPRE gravada na comanda (trocar o modo da loja depois não muda esta conta); o histórico
       ganha uma linha só quando mudou. A resposta vem do que foi gravado. */
    d.servicoMesa = { ...(d.servicoMesa || {}), aplicado: aplicar, bp: servicoMesa.daComanda(linha, cfg).bp, // lote 10b: o percentual fica gravado
      historico: [...(d.servicoMesa?.historico || []), ...(antes !== aplicar ? [{ em: Date.now(), por, aplicado: aplicar }] : [])].slice(-50) };
    const { rows: [nova] } = await c.query('UPDATE comandas SET dados = $2 WHERE id = $1 RETURNING *', [linha.id, d]);
    return comandaDaEquipe(nova);
  });
}

/* ==========================================================================
   FRENTE DE CAIXA (Etapa 3)
   --------------------------------------------------------------------------
   Venda direta (aba "Nova venda"): itens do cardápio que NÃO vão para a cozinha (bebidas, itens prontos),
   pagos na hora em uma ou mais formas. A venda é um PEDIDO JÁ CONCLUÍDO (modo 'local', dados.origem = 'frente'):
   conta como venda normal (Total de vendas, Visão geral, mais vendidos, Pedidos › Concluídos, histórico do
   cliente informado e convênio). Não vai para a cozinha, não toca som e não convida para avaliar.
   Cada forma é um pagamento do caixa (registrar), {tipo: 'balcao', pedido, frente: true}, como as outras vendas.
   Dinheiro nunca em dobro: tudo numa transação, com o turno travado (exigirCaixa), e a chave da venda (frenteChave,
   índice único pedidos_frente_chave): reenviar a mesma venda devolve o pedido que já existe.
   ========================================================================== */
const CONSUMIDOR_FINAL = 'Consumidor final';
const CHAVE_FRENTE = /^[A-Za-z0-9_-]{8,80}$/;

/* ---------- Aviso "em recebimento" e conferência do total (Contas para receber) ----------
   Quem abre a conta de uma mesa ou de uma retirada para receber na Frente de caixa reserva a conta por 2 minutos
   (a tela renova enquanto está aberta): dados.recebendo = { por, quem, em, ate }. Enquanto vale, outra pessoa
   (o garçom fechando a conta, outro caixa) recebe 409 "A Mesa 07 está sendo recebida no caixa por Ana.".
   O administrador pode assumir. O aviso não vai para o cliente. Vencido, deixa de valer sozinho.
   Além do aviso, o fechamento confere o total que a tela mostrava (esperado): mudou, recusa para conferir. */
const RECEBENDO_MS = 2 * 60 * 1000;
/** Quem é a pessoa (login; sem login, o nome) */
const quemE = (u) => String(u?.usuario || u?.nome || '');
/** O aviso "em recebimento" que ainda vale, ou null */
function recebendoValido(d, agora = Date.now()) {
  const r = d?.recebendo;
  return r && Number(r.ate) > agora ? r : null;
}
/** Recusa se outra pessoa está recebendo esta conta agora. alvo: "A Mesa 07 está sendo recebida" */
function conferirRecebendo(d, usuario, alvo) {
  const r = recebendoValido(d);
  if (r && r.quem !== quemE(usuario)) falhar(409, `${alvo} no caixa por ${r.por}.`);
}
/** O total que a tela mostrava (opcional; telas antigas não mandam) × o de agora, em centavos */
function conferirEsperado(esperado, valor) {
  if (esperado == null || esperado === '') return;
  const e = numero(esperado);
  if (!Number.isFinite(e) || cent(e) !== cent(valor)) falhar(409, `A conta mudou: o valor agora é ${reaisTexto(valor)}. Confira os itens antes de receber.`);
}
/**
 * Revisão independente da Etapa 3: o total mostrado (esperado) passa a ser OBRIGATÓRIO
 *   • com desconto ou acréscimo ("outro valor" fixo sobre um total que mudou virava um desconto maior, em silêncio):
 *     400 "Confira o total antes de dar desconto.";
 *   • quando quem chama pede (exigir): Pix e cartão de um pedido (o valor cobrado na maquininha foi o da tela) e as
 *     várias formas. Tela antiga, que não manda: 400 para atualizar a página; nada é gravado.
 * Com o esperado, mudou: 409 "A conta mudou…" (conferirEsperado). Chamar DEPOIS de conferirAjuste (403 e motivo primeiro).
 */
/* telaAntiga (revisão final): fechar a conta da mesa com desconto e sem o total mostrado só acontece com o garçom antigo
   (em cache; as telas novas sempre mandam o esperado): a mensagem pede para atualizar a página. */
function conferirTotal(esperado, valor, { ajuste = null, exigir = false, telaAntiga = false } = {}) {
  if (esperado == null || esperado === '') {
    const cobrado = ajuste && ajuste.cobrado != null && ajuste.cobrado !== '' ? numero(ajuste.cobrado) : null;
    if (cobrado != null && cent(cobrado) !== cent(valor)) falhar(400, telaAntiga ? 'A tela está desatualizada. Atualize a página.' : 'Confira o total antes de dar desconto.');
    if (exigir) falhar(400, 'A tela está desatualizada: o total da conta não foi enviado. Atualize a página e tente novamente.');
    return;
  }
  conferirEsperado(esperado, valor);
}

/**
 * Reserva (ou renova) a conta para receber: { mesa } ou { pedido } (retirada ainda não paga).
 * assumir: o administrador toma a conta de outra pessoa (Etapa 4: quem tem financeiro.gerenciar). Devolve o aviso e o total de agora.
 */
async function reservarRecebimento({ mesa, pedido, assumir = false } = {}, usuario) {
  const quem = quemE(usuario);
  if (!quem) falhar(401, 'Entre novamente para continuar.');
  const agora = Date.now();
  const marca = { por: usuario.nome || quem, quem, em: agora, ate: agora + RECEBENDO_MS };
  /* A pessoa que já está recebendo renova; outra recebe 409; o administrador pode assumir */
  const tomar = (d, alvo) => {
    const r = recebendoValido(d, agora);
    if (r && r.quem === quem) marca.em = r.em;
    else if (r) {
      if (!(assumir && mov.gerencia(usuario))) falhar(409, `${alvo} no caixa por ${r.por}.`);
      marca.assumiuDe = r.por;
    }
    return marca;
  };
  return db.tx(async (c) => {
    if (mesa != null && mesa !== '') {
      const linha = await comandaAberta(c, Number(mesa));
      if (!linha) falhar(404, `A ${mesaTexto(mesa)} não tem conta aberta.`);
      linha.dados.recebendo = tomar(linha.dados, `A ${mesaTexto(linha.mesa)} está sendo recebida`);
      const { rows: [nova] } = await c.query('UPDATE comandas SET dados = $2 WHERE id = $1 RETURNING *', [linha.id, linha.dados]);
      return { mesa: nova.mesa, recebendo: marca, total: arred(Number(nova.total) + valorDoServico(servicoDaMesa(nova))) }; // comanda aberta: o consumo + o serviço de agora
    }
    let total = 0;
    const p = await alterarPedido(c, pedido, async (atual) => {
      if (atual.modo !== 'local') falhar(409, `O pedido #${atual.num} é uma entrega: o pagamento fica com o motoboy.`);
      exigirEmAberto(atual, 'receber de novo');
      semAdiantado(atual, 'Receba o que falta em Pedidos (Cliente retirou).'); // 18/12: fora da Frente de caixa
      total = atual.pag === 'convenio' ? Number(atual.total) : aCobrar(atual);
      return { recebendo: tomar(atual, `O pedido #${atual.num} está sendo recebido`) };
    });
    return { pedido: p.num, recebendo: marca, total };
  });
}

/** Libera a conta (a tela fechou a janela de receber). Só quem reservou, o administrador, ou um aviso vencido. */
async function liberarRecebimento({ mesa, pedido } = {}, usuario) {
  const quem = quemE(usuario);
  const pode = (d) => { const r = recebendoValido(d); return !!d?.recebendo && (!r || r.quem === quem || mov.gerencia(usuario)); };
  return db.tx(async (c) => {
    if (mesa != null && mesa !== '') {
      const linha = await comandaAberta(c, Number(mesa));
      if (!linha || !pode(linha.dados)) return { liberado: false };
      delete linha.dados.recebendo;
      await c.query('UPDATE comandas SET dados = $2 WHERE id = $1', [linha.id, linha.dados]);
      return { liberado: true };
    }
    if (!Number.isInteger(Number(pedido))) falhar(404, 'Pedido não encontrado.');
    const { rows: [linha] } = await c.query('SELECT dados FROM pedidos WHERE num = $1 FOR UPDATE', [Number(pedido)]);
    if (!linha || !pode(linha.dados)) return { liberado: false };
    await c.query("UPDATE pedidos SET dados = dados - 'recebendo' WHERE num = $1", [Number(pedido)]);
    return { liberado: true };
  });
}

/**
 * Itens que a Frente de caixa lança direto (acrescentar na mesa ou na retirada): só os que NÃO vão para a cozinha e sem
 * escolha incluída. Monta com o preço do cardápio de agora (esgotado, tamanho e quantidade: montarItens), sem adicionais
 * nem observação.
 */
function itensSemCozinha(cardapio, itensRecebidos) {
  if (!Array.isArray(itensRecebidos) || !itensRecebidos.length) falhar(400, 'Escolha pelo menos um item.');
  for (const i of itensRecebidos) {
    const p = cardapio.produtos.find((x) => x.id === Number(i?.id));
    if (!p) continue; // montarItens dá a mensagem certa
    if (vaiParaCozinha(p)) falhar(409, `${p.nome} vai para a cozinha. Lance pelo pedido para ir à cozinha.`);
    /* Revisão: produto com escolha incluída fica de fora mesmo quando as opções esgotaram (vem de um pedido) */
    if (p.escolha?.cat) falhar(409, `${p.nome} tem um item incluso para escolher. Lance pelo pedido.`);
  }
  return montarItens(cardapio, itensRecebidos.map((i) => ({ id: i?.id, qtd: i?.qtd, tam: i?.tam })));
}

/**
 * Acrescentar itens na conta da mesa pela Frente de caixa (decisão do dono, quarta rodada): POST /frente/acrescentar.
 * Ex.: o cliente vai pagar e leva uma água. Só itens que NÃO vão para a cozinha, lançados como uma rodada já servida
 * (por: 'caixa', quem lançou em "quem"), sem adicionais nem observação. A comanda precisa estar aberta.
 * Estoque: com a baixa automática, os itens saem na hora (a rodada não passa pela cozinha).
 * O total da mesa muda: quem estiver recebendo com o total antigo recebe "A conta mudou" (esperado).
 */
async function acrescentarNaConta(mesa, itensRecebidos, por) {
  const { cardapio } = loja.obter();
  const n = Number(mesa);
  if (!Number.isInteger(n) || n < 1) falhar(400, 'Mesa inválida.');
  const itens = itensSemCozinha(cardapio, itensRecebidos);
  return db.tx(async (c) => {
    await exigirCaixa(c, { doDia: true }); // como lançar na mesa: o caixa de hoje aberto
    const linha = await comandaAberta(c, n);
    if (!linha) falhar(404, `A ${mesaTexto(n)} não tem conta aberta.`);
    const agora = Date.now();
    const rodada = { hora: agora, por: 'caixa', quem: por, status: 'servido', servidoEm: agora, itens };
    if (loja.baixaAutomatica()) await estoque.baixarRodada(c, cardapio, linha.mesa, rodada, por);
    const d = linha.dados;
    d.rodadas.push(rodada);
    const total = arred(d.rodadas.reduce((s, r) => s + somaItens(r.itens), 0));
    const { rows: [nova] } = await c.query('UPDATE comandas SET dados = $2, total = $3 WHERE id = $1 RETURNING *', [linha.id, d, total]);
    return comandaDaEquipe(nova);
  });
}

/* ---------- Acrescentar item na retirada (decisão do dono, 07/12; PLANO, seção 26) ----------
   O cliente que vai retirar quer levar um refrigerante: na Frente de caixa (Contas para receber), quem abriu a conta do
   pedido acrescenta o item. Só itens que saem prontos, como na mesa (itensSemCozinha); um lanche a mais é pedido novo.
   Vale em qualquer status antes de concluir (Novos, Em preparo, Pronto): não é a edição do pedido (Pedidos › Editar,
   só em Novos). O pedido precisa ser de retirada (modo 'local'), sem convênio, não pago e com a conta reservada por quem
   mexe. Cada acréscimo fica em dados.acrescimos: { id, em, por, quem, itens, estoque?, trocoAntes?, tirado? } (quem e
   quando, com os itens); a chave de envio e o conteúdo (chave, hash) ficam só no servidor (semEnvio e estado.js). */
const hashDoAcrescimo = (itens) => crypto.createHash('sha256')
  .update(JSON.stringify((Array.isArray(itens) ? itens : []).map((i) => [Number(i?.id), Number(i?.qtd), i?.tam ?? null])))
  .digest('base64url').slice(0, 32);

/** O acréscimo já gravado com esta chave neste pedido (reenvio): o pedido como está, marcado "repetido"; null se não há */
function acrescimoRepetido(p, chave, hash) {
  const a = (p.acrescimos || []).find((x) => x.chave === chave);
  if (!a) return null;
  exigirEnvioRecente(a.em, `acréscimo no pedido #${p.num} às ${horaCurta(a.em)}`);
  if (a.hash !== hash) falhar(409, `Este acréscimo já foi registrado no pedido #${p.num} com outros itens.`);
  return { ...semEnvio(p), repetido: true, repetidoEm: a.em };
}

/** Retirada ainda em aberto (sem convênio) e com a conta reservada por quem mexe, como em Contas para receber */
function exigirRetiradaReservada(p, usuario, acao) {
  if (p.modo !== 'local') falhar(409, `O pedido #${p.num} é uma entrega. Só é possível ${acao} em pedidos de retirada.`);
  exigirEmAberto(p, acao);
  if (p.pag === 'convenio') falhar(409, `O pedido #${p.num} é de convênio e não é recebido na Frente de caixa.`);
  const r = recebendoValido(p);
  if (r && r.quem !== quemE(usuario)) falhar(409, `O pedido #${p.num} está sendo recebido no caixa por ${r.por}.`);
  if (!r) falhar(409, `Abra a conta do pedido #${p.num} em Contas para receber antes de ${acao}.`);
}

/** Desconto ou acréscimo em % acompanha o total novo (o % não muda, então nenhum teto é passado); em R$, fica como está */
function ajusteNoTotalNovo(p, total, por, motivo) {
  const a = p.ajustePedido;
  if (!a?.percentual) return {};
  const novo = { ...a, valor: arred((total * a.percentual) / 100) };
  if (novo.valor === a.valor) return {};
  return { ajustePedido: novo, ajustePedidoHistorico: [...(p.ajustePedidoHistorico || []), { em: Date.now(), por, antes: a, depois: novo, motivo }] };
}

/** O pedido gravado com as mudanças (total à parte, na coluna) */
async function gravarPedido(c, p, total) {
  const { num: _n, status: _s, total: _t, ...dados } = p;
  await c.query('UPDATE pedidos SET dados = $2, total = $3, atualizado_em = now() WHERE num = $1', [p.num, dados, total]);
  return semEnvio({ ...p, total });
}

/**
 * POST /frente/pedidos/:num/acrescentar { itens: [{ id, qtd, tam }], chave }.
 * Total: sobe com os itens; troco "para" menor que o novo valor sai do pedido (fica em trocoAntes do acréscimo).
 * Estoque, como o acréscimo na mesa (só com a baixa automática): em Novos nada sai agora, porque a baixa do aceite já
 *   inclui os itens novos; em preparo ou pronto (o aceite já baixou), os itens saem na hora e somam em dados.estoque
 *   (o cancelamento devolve tudo). soAcrescimos: o aceite não baixou nada e só os acréscimos saíram.
 * chave (Lote 3C): o reenvio com a mesma chave devolve o pedido sem acrescentar de novo (10 minutos; outro conteúdo: 409).
 */
async function acrescentarNaRetirada(num, { itens: itensRecebidos, chave } = {}, por, usuario = null) {
  if (!usuario) falhar(401, 'Entre novamente para continuar.');
  /* Revisão (07/12): como receber a retirada na Frente, mexer no pedido pede também "Pedidos" */
  if (!require('./permissoes').pode(usuario, 'tela.pedidos')) falhar(403, 'Para acrescentar itens na retirada, é preciso a permissão "Pedidos".');
  const k = chaveDoEnvio(chave);
  const hash = hashDoAcrescimo(itensRecebidos);
  const n = Number(num);
  if (!Number.isInteger(n)) falhar(404, 'Pedido não encontrado.');
  /* Reenvio (a resposta se perdeu): devolve o pedido ANTES de conferir de novo os itens (podem ter esgotado), o pedido e o caixa */
  if (k) {
    const { rows: [linha] } = await db.query('SELECT * FROM pedidos WHERE num = $1', [n]);
    const ja = linha ? acrescimoRepetido(pedidoDaLinha(linha), k, hash) : null;
    if (ja) return ja;
  }
  const { cardapio } = loja.obter();
  const itens = itensSemCozinha(cardapio, itensRecebidos);
  return db.tx(async (c) => {
    await exigirCaixa(c, { doDia: true }); // como na mesa: o caixa de hoje aberto (o caixa primeiro, depois o pedido)
    const { rows: [linha] } = await c.query('SELECT * FROM pedidos WHERE num = $1 FOR UPDATE', [n]);
    if (!linha) falhar(404, `Pedido #${n} não encontrado.`);
    const p = pedidoDaLinha(linha);
    if (k) { const ja = acrescimoRepetido(p, k, hash); if (ja) return ja; } // duas tentativas juntas: a segunda esperou a primeira
    exigirRetiradaReservada(p, usuario, 'acrescentar itens');
    const novos = itens.map(itemDoPedido); // o formato dos itens do pedido
    const total = arred(Number(p.total) + somaItens(itens));
    const mud = { itens: [...p.itens, ...novos], ...ajusteNoTotalNovo(p, total, por, 'Item acrescentado na Frente de caixa') };
    const cobrar = arred(total + difAjuste(mud.ajustePedido || p.ajustePedido));
    const trocoAntes = p.troco != null && Number(p.troco) < cobrar ? p.troco : null;
    if (trocoAntes != null) mud.troco = null;
    let baixa = null;
    if (['preparo', 'pronto'].includes(p.status) && loja.baixaAutomatica()) {
      baixa = await estoque.baixarPedido(c, cardapio, { num: p.num, itens: novos }, por);
      if (baixa) mud.estoque = p.estoque ? { ...p.estoque, baixado: [...(p.estoque.baixado || []), ...baixa.baixado] } : { ...baixa, soAcrescimos: true };
    }
    /* Revisão (07/12): o total e o desconto em R$ de antes (com o em do desconto, que o identifica), para tirar o acréscimo
       voltar a um estado já autorizado */
    const descontoAntes = p.ajustePedido?.tipo === 'desconto' && !p.ajustePedido.percentual ? Number(p.ajustePedido.valor) : null;
    const acrescimo = {
      id: crypto.randomBytes(6).toString('base64url'), em: Date.now(), por, quem: quemE(usuario), itens: novos,
      antes: { total: Number(p.total), ...(descontoAntes != null ? { desconto: descontoAntes, descontoEm: p.ajustePedido.em ?? null } : {}) },
      ...(baixa ? { estoque: baixa.baixado } : {}), ...(trocoAntes != null ? { trocoAntes } : {}), ...(k ? { chave: k, hash } : {}),
    };
    mud.acrescimos = [...(p.acrescimos || []), acrescimo];
    return gravarPedido(c, { ...p, ...mud }, total);
  });
}

/**
 * Desfazer na Frente de caixa (POST /frente/pedidos/:num/tirar { acrescimo, motivo }): tira um acréscimo inteiro (os
 * itens que entraram juntos), com motivo. Mesma regra de tirar da mesa um item já servido: a permissão "Cancelar pedidos
 * e mesas" (pedidos.cancelar). A retirada continua aberta e reservada por quem tira. O acréscimo fica no pedido, com
 * tirado: { em, por, motivo, estoque? }.
 * Desconto em R$: com o pedido menor ele pesa mais; vale o limite de quem tira, como na edição do pedido (tetoDaEdicao).
 * Estoque: volta o que saiu com o acréscimo; acrescentado em Novos, saiu no aceite junto com o pedido e volta o consumo dele.
 */
async function tirarAcrescimoRetirada(num, { acrescimo, motivo } = {}, por, usuario = null) {
  if (!usuario) falhar(401, 'Entre novamente para continuar.');
  if (!require('./permissoes').pode(usuario, 'pedidos.cancelar')) falhar(403, 'Para tirar um item acrescentado, é preciso a permissão "Cancelar pedidos e mesas".');
  if (!require('./permissoes').pode(usuario, 'tela.pedidos')) falhar(403, 'Para tirar itens da retirada, é preciso a permissão "Pedidos".');
  const porque = texto(motivo, 200);
  if (!porque) falhar(400, 'Informe o motivo.');
  const n = Number(num);
  if (!Number.isInteger(n)) falhar(404, 'Pedido não encontrado.');
  const { cardapio } = loja.obter();
  return db.tx(async (c) => {
    const { rows: [linha] } = await c.query('SELECT * FROM pedidos WHERE num = $1 FOR UPDATE', [n]);
    if (!linha) falhar(404, `Pedido #${n} não encontrado.`);
    const p = pedidoDaLinha(linha);
    exigirRetiradaReservada(p, usuario, 'tirar itens');
    const lista = p.acrescimos || [];
    const a = lista.find((x) => x.id === String(acrescimo ?? '') && !x.tirado);
    if (!a) falhar(409, 'Esse item já mudou em outro aparelho. A tela vai atualizar.');
    /* Os itens do acréscimo, juntos e iguais (o último trecho igual). Mudaram (o pedido foi editado em Novos): recusa */
    const alvo = JSON.stringify(a.itens);
    let pos = -1;
    for (let j = p.itens.length - a.itens.length; j >= 0 && pos < 0; j--) if (JSON.stringify(p.itens.slice(j, j + a.itens.length)) === alvo) pos = j;
    if (pos < 0) falhar(409, `Os itens deste acréscimo mudaram depois que o pedido #${p.num} foi editado. Confira o pedido na página Pedidos.`);
    const itens = [...p.itens.slice(0, pos), ...p.itens.slice(pos + a.itens.length)];
    if (!itens.length) falhar(409, `O pedido #${p.num} ficaria sem itens. Para isso, cancele o pedido na página Pedidos.`);
    const total = arred(Number(p.total) - a.itens.reduce((s, x) => s + Number(x[4]) * Number(x[1]), 0));
    const mud = { itens, ...ajusteNoTotalNovo(p, total, por, 'Item acrescentado tirado na Frente de caixa') };
    const aj = mud.ajustePedido || p.ajustePedido;
    const teto = tetoDaEdicao(usuario);
    /* Revisão e conferência (07/12): tirar volta a um estado já autorizado quando o desconto em R$ em vigor é O MESMO (o mesmo
       "em") de antes de um acréscimo, e, depois de tirar, pesa no máximo o que pesava antes dele (em %). Vale o primeiro
       acréscimo feito com esse desconto em vigor (ativo ou já tirado): assim a ordem de tirar não importa. Desconto trocado,
       removido ou aumentado depois do acréscimo não conta (vale o limite de quem tira), nem acréscimo de antes desta regra. */
    const referencia = aj?.tipo === 'desconto' && !aj.percentual && aj.em != null
      ? lista.find((x) => x.antes?.desconto != null && x.antes.descontoEm != null && x.antes.descontoEm === aj.em && Number(x.antes.total) > 0)
      : null;
    const voltaAoAutorizado = !!referencia && Number(aj.valor) === Number(referencia.antes.desconto)
      && Number(aj.valor) / total <= Number(referencia.antes.desconto) / Number(referencia.antes.total) + 1e-9;
    if (aj?.tipo === 'desconto' && !aj.percentual && teto != null && !voltaAoAutorizado && aj.valor > arred((total * teto) / 100) + 0.005) {
      falhar(409, teto === 0 && !podeAjustar(usuario)
        ? 'Remova ou altere o desconto antes de tirar o item: com o pedido menor, ele passaria a pesar mais, e seu acesso não permite dar desconto.'
        : `Remova ou altere o desconto antes de tirar o item: ele passaria do limite de ${Number(teto).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%.`);
    }
    if (aj?.tipo === 'desconto' && aj.valor > total - 0.01) falhar(409, `O desconto do pedido #${p.num} (${moedaTexto(aj.valor)}) ficaria maior que o novo total. Remova ou altere o desconto antes de tirar o item.`);
    /* Revisão (07/12): o troco "para" que o acréscimo tirou volta, se cobrir o valor a cobrar de novo */
    if (a.trocoAntes != null && p.troco == null && p.pag === 'dinheiro' && Number(a.trocoAntes) >= arred(total + difAjuste(aj)) - 0.005) mud.troco = a.trocoAntes;
    /* Estoque: o que saiu com o acréscimo (em preparo ou pronto) ou, acrescentado em Novos, o que saiu no aceite por ele */
    const saiuNoAceite = !a.estoque && p.estoque?.baixado?.length && !p.estoque.soAcrescimos && Number(p.aceitoEm) > Number(a.em);
    const devolver = a.estoque || (saiuNoAceite
      ? a.itens.flatMap((it) => estoque.consumoPorUnidade(cardapio, it).map(([id, q]) => [id, Math.round(q * Number(it[1]) * 1000) / 1000]))
      : []);
    if (devolver.length && p.estoque && !p.estoque.devolvidoEm) {
      await estoque.aplicar(c, devolver, { tipo: 'devolucao', ref: `Pedido #${p.num} · item tirado`, origem: { pedido: p.num }, por });
      mud.estoque = { ...p.estoque, baixado: [...(p.estoque.baixado || []), ...devolver.map(([id, q]) => [id, -q])] }; // o cancelamento devolve só o resto
    }
    const em = Date.now();
    mud.acrescimos = lista.map((x) => (x === a ? { ...x, tirado: { em, por, motivo: porque, ...(mud.estoque ? { estoque: devolver } : {}) } } : x));
    return gravarPedido(c, { ...p, ...mud }, total);
  });
}

/* ---------- Receber várias contas juntas (decisão do dono, 07/12; PLANO, seção 26) ----------
   "Na Frente de caixa deve ter a opção de puxar dois ou mais pedidos": o cliente paga duas ou mais contas (retiradas não
   pagas e mesas) num pagamento só. POST /frente/receber-juntas { contas: [{ tipo, id, esperado }], pagamentos, chave }.
   Uma transação só: cada conta é recebida pelo caminho de sempre (fecharComanda, avancarPedido ou pagarPedido, dentro desta
   transação), com a sua parte do pagamento. Serviço da mesa, caixa novo (ponte.espelhar), taxa da maquininha, prazo e
   "A receber" seguem cada conta como se ela fosse recebida sozinha. Qualquer recusa (conta mudou, reservada por outra
   pessoa, caixa sem a forma...) desfaz tudo.
   Taxa da forma (revisão): uma passada só por forma; a taxa é calculada uma vez e repartida pelas fatias (taxas.repartir).
   Regra de divisão (dividirPartes): as contas na ordem em que foram abertas (a mais antiga primeiro); as formas na ordem em
   que vieram, com o dinheiro por último. Cada conta é preenchida forma por forma até fechar o valor dela, em centavos; o que
   sobra da forma passa para a conta seguinte. Assim o dinheiro fica nas últimas contas e o troco inteiro fica numa conta só:
   a última que recebe aquele dinheiro (nas partes de dinheiro anteriores, recebido = valor e troco zero).
   Fora do conjunto, de propósito:
     • convênio (forma ou pedido de convênio): a conta vai para um cliente conveniado e não se mistura com outras;
     • desconto ou acréscimo na hora: cada conta tem o seu antes (o desconto do pedido, do botão "Pagamento", vale);
     • retirada ainda não pronta (Novos ou Em preparo) só entra com UMA forma de pagamento, como quando é recebida sozinha
       ("Registrar pagamento": o pagamento antecipado do pedido é um lançamento só, que o cancelamento estorna).
   Cada conta guarda a marca dados.recebidoJunto { em, por, total, contas, pagamentos } ("recebida junto com…"); a chave de
   envio e o conteúdo (chave, hash) ficam só no servidor. */
const semChaveJuntas = ({ chave: _c, hash: _h, ...j }) => j;
const hashDasJuntas = ({ contas, pagamentos: partes }) => {
  const c2 = (v) => (v == null || v === '' ? null : cent(numero(v)));
  return crypto.createHash('sha256').update(JSON.stringify({
    contas: (Array.isArray(contas) ? contas : []).map((x) => [String(x?.tipo ?? ''), Number(x?.id), c2(x?.esperado), x?.abertaEm == null ? null : Number(x.abertaEm)]),
    pagamentos: (Array.isArray(partes) ? partes : []).map((x) => [String(x?.forma ?? ''), c2(x?.valor), c2(x?.recebido), x?.caixa ?? null]),
  })).digest('base64url').slice(0, 32);
};

/**
 * Divide as partes do pagamento entre as contas, em centavos e na ordem (regra acima).
 * valores: o valor de cada conta; partes: o valor de cada forma (o dinheiro por último). Devolve, por conta, [{ parte, valor }].
 */
function dividirPartes(valores, partes) {
  const sobra = [...partes];
  let k = 0;
  return valores.map((v) => {
    const lista = [];
    let falta = v;
    while (falta > 0) {
      while (k < sobra.length && sobra[k] === 0) k++;
      if (k >= sobra.length) falhar(400, 'Os pagamentos não cobrem as contas.');
      const usa = Math.min(falta, sobra[k]);
      lista.push({ parte: k, valor: usa });
      sobra[k] -= usa;
      falta -= usa;
    }
    return lista;
  });
}

/** As contas de um recebimento conjunto como estão agora (resposta e reenvio) */
async function contasDasJuntas(c, j) {
  const contas = [];
  for (const x of j.contas || []) {
    if (x.tipo === 'mesa') {
      const { rows: [l] } = await c.query('SELECT * FROM comandas WHERE numero = $1', [Number(x.numero)]);
      if (l) contas.push({ tipo: 'mesa', id: x.id, comanda: comandaDaEquipe(l) });
    } else {
      const { rows: [l] } = await c.query('SELECT * FROM pedidos WHERE num = $1', [Number(x.id)]);
      if (l) contas.push({ tipo: 'pedido', id: x.id, pedido: semEnvio(pedidoDaLinha(l)) });
    }
  }
  return contas;
}

/**
 * O recebimento conjunto já gravado com esta chave (reenvio): o que foi gravado, marcado "repetido"; null se não há.
 * Procura só nos últimos 15 minutos (o reenvio vale por 10, exigirEnvioRecente). Outro conteúdo: 409.
 */
async function juntasPelaChave(c, chave, hash) {
  /* Os índices parciais pedidos_recebido_junto e comandas_recebido_junto (fim do schema.sql): o mesmo predicado */
  const { rows: [linha] } = await c.query(`SELECT dados->'recebidoJunto' AS j FROM pedidos
      WHERE dados ? 'recebidoJunto' AND dados->'recebidoJunto'->>'chave' = $1 AND atualizado_em > now() - interval '15 minutes'
    UNION ALL SELECT dados->'recebidoJunto' FROM comandas
      WHERE dados ? 'recebidoJunto' AND dados->'recebidoJunto'->>'chave' = $1 AND NOT aberta AND fechada_em > now() - interval '15 minutes'
    LIMIT 1`, [chave]);
  if (!linha) return null;
  const j = linha.j;
  exigirEnvioRecente(j.em, `recebimento conjunto às ${horaCurta(j.em)}`);
  if (j.hash !== hash) falhar(409, 'Este recebimento conjunto já foi registrado com outras contas ou valores.');
  return { recebidoJunto: semChaveJuntas(j), contas: await contasDasJuntas(c, j), repetido: true };
}

/**
 * POST /frente/receber-juntas (mesma permissão de receber uma conta na Frente: tela.frente; com retirada, também "Pedidos",
 * como o receber da retirada sozinha). contas: [{ tipo: 'mesa' | 'pedido', id: mesa ou número do pedido, esperado }];
 * pagamentos: [{ forma, valor, recebido, caixa }] (as formas da janela de receber); chave: obrigatória (uma por recebimento).
 */
async function receberJuntas({ contas, pagamentos: partes, chave } = {}, por, perfil = '', usuario = null) {
  if (!usuario) falhar(401, 'Entre novamente para continuar.');
  const k = chaveDoEnvio(chave);
  if (!k) falhar(400, 'A tela está desatualizada. Atualize a página e tente novamente.');
  const hash = hashDasJuntas({ contas, pagamentos: partes });
  /* Segurança final (07/12): a permissão vem antes do reenvio. Antes, quem não tem "Pedidos" recebia pela chave o
     recebimento com retirada que outra pessoa registrou */
  if (Array.isArray(contas) && contas.some((x) => x?.tipo === 'pedido') && !require('./permissoes').pode(usuario, 'tela.pedidos')) falhar(403, 'Para receber retiradas, é preciso a permissão "Pedidos".');
  /* Reenvio (a resposta se perdeu): devolve o que foi gravado antes de conferir qualquer coisa de novo */
  const antes = await juntasPelaChave(db, k, hash);
  if (antes) return antes;
  if (!Array.isArray(contas) || contas.length < 2) falhar(400, 'Escolha pelo menos duas contas para receber juntas.');
  if (contas.length > 20) falhar(400, 'Receba no máximo 20 contas juntas.');
  const lista = contas.map((x) => ({ tipo: ['mesa', 'pedido'].includes(x?.tipo) ? x.tipo : null, id: Number(x?.id), esperado: x?.esperado, abertaEm: x?.abertaEm ?? null }));
  if (lista.some((x) => !x.tipo || !Number.isInteger(x.id) || x.esperado == null || x.esperado === '')) falhar(400, 'A tela está desatualizada. Atualize a página e tente novamente.');
  if (new Set(lista.map((x) => `${x.tipo}:${x.id}`)).size !== lista.length) falhar(400, 'A mesma conta foi escolhida duas vezes.');
  if (!Array.isArray(partes) || !partes.length) falhar(400, 'Informe o pagamento.');
  if (partes.some((x) => x?.forma === 'convenio')) falhar(400, 'O convênio não entra no recebimento conjunto. Receba a conta do convênio sozinha.');
  const feito = await db.tx(async (c) => {
    await exigirCaixa(c); // o caixa primeiro (a mesma ordem de sempre); a segunda tentativa ao mesmo tempo espera aqui
    const ja = await juntasPelaChave(c, k, hash);
    if (ja) return ja;
    /* As contas de agora, travadas: abertas, sem convênio, não reservadas por outra pessoa e com o valor que a tela mostrava */
    for (const x of lista) {
      if (x.tipo === 'mesa') {
        const linha = await comandaAberta(c, x.id);
        if (!linha) falhar(404, `A ${mesaTexto(x.id)} não tem conta aberta.`);
        /* Lote 3C (revisão, 07/12): a comanda que a tela mostrava (abertaEm). Fechada e reaberta com o mesmo total: 409 */
        if (x.abertaEm != null && linha.dados.abertaEm && Number(x.abertaEm) !== Number(linha.dados.abertaEm)) falhar(409, `A ${mesaTexto(linha.mesa)} foi fechada e reaberta. Confira a conta.`);
        exigirTudoServido(linha); // 12/12: mesa só fecha com tudo servido (a mesma regra do fechar conta)
        conferirRecebendo(linha.dados, usuario, `A ${mesaTexto(linha.mesa)} está sendo recebida`);
        Object.assign(x, {
          valor: arred(Number(linha.total) + valorDoServico(servicoDaMesa(linha))), rotulo: mesaTexto(linha.mesa), oQue: `a ${mesaTexto(linha.mesa)}`,
          desde: Number(linha.dados.abertaEm) || new Date(linha.aberta_em).getTime() || 0,
        });
      } else {
        const { rows: [linha] } = await c.query('SELECT * FROM pedidos WHERE num = $1 FOR UPDATE', [x.id]);
        if (!linha) falhar(404, `Pedido #${x.id} não encontrado.`);
        const p = pedidoDaLinha(linha);
        if (p.modo !== 'local') falhar(409, `O pedido #${p.num} é uma entrega: o pagamento fica com o motoboy.`);
        exigirEmAberto(p, 'receber de novo');
        semAdiantado(p, 'Receba o que falta em Pedidos (Cliente retirou).'); // 18/12: fora da Frente de caixa
        if (p.pag === 'convenio') falhar(409, `O pedido #${p.num} é de convênio: receba-o sozinho.`);
        conferirRecebendo(p, usuario, `O pedido #${p.num} está sendo recebido`);
        Object.assign(x, { valor: aCobrar(p), desde: Number(p.criadoEm) || 0, status: p.status, rotulo: `Pedido #${p.num}`, oQue: `o pedido #${p.num}` });
      }
      const e = numero(x.esperado);
      if (!Number.isFinite(e) || cent(e) !== cent(x.valor)) falhar(409, `A conta mudou: ${x.oQue} agora é ${reaisTexto(x.valor)}. Confira as contas antes de receber.`);
    }
    const ordem = [...lista].sort((a, b) => a.desde - b.desde); // a mais antiga primeiro (empate: a ordem da tela)
    const total = arred(ordem.reduce((s, x) => s + x.valor, 0));
    /* Só mesas: as formas da mesa (como receber a mesa sozinha); com retirada, as da Frente de caixa */
    const canal = ordem.every((x) => x.tipo === 'mesa') ? 'mesa' : 'frente';
    const conferidas = await conferirPartes(partes, total, { c, canal }); // formas, caixas e a soma exata em centavos
    const naoProntas = ordem.filter((x) => x.tipo === 'pedido' && x.status !== 'pronto');
    /* Dinheiro final (07/12, A2): no máximo uma retirada não pronta. Com duas, nenhuma conta do conjunto ficava fechada e a
       fixa da taxa ia para uma que ainda pode ser cancelada (cancelar devolvia a fixa que a maquininha não devolve).
       Com uma só, há sempre outra conta fechada (mesa ou retirada pronta) para levar a fixa (taxas.repartir). */
    if (naoProntas.length > 1) {
      falhar(400, `Os pedidos ${naoProntas.map((x) => `#${x.id}`).join(', ').replace(/, (#\d+)$/, ' e $1')} ainda não estão prontos. No recebimento conjunto entra só uma retirada que não está pronta: receba as outras sozinhas ou quando ficarem prontas.`);
    }
    const naoPronta = naoProntas[0];
    if (naoPronta && conferidas.length > 1) falhar(400, `O pedido #${naoPronta.id} ainda não está pronto: com ele, receba as contas em uma forma só.`);
    /* Divisão: o dinheiro por último; o troco de cada parte de dinheiro fica na última fatia dela */
    const formas = [...conferidas.filter((x) => x.forma !== 'dinheiro'), ...conferidas.filter((x) => x.forma === 'dinheiro')];
    const divisao = dividirPartes(ordem.map((x) => cent(x.valor)), formas.map((x) => cent(x.valor)));
    const ultima = new Map();
    divisao.forEach((l, i) => l.forEach((f, j) => ultima.set(f.parte, `${i}:${j}`)));
    const fatias = divisao.map((l, i) => l.map((f, j) => {
      const x = formas[f.parte];
      const valor = f.valor / 100;
      const base = { forma: x.forma, valor, ...(x.caixa != null ? { caixa: x.caixa } : {}) };
      if (x.forma !== 'dinheiro') return base;
      return { ...base, recebido: ultima.get(f.parte) === `${i}:${j}` ? arred(valor + Number(x.troco || 0)) : valor };
    }));
    /* Taxa da forma (revisão, 07/12): uma passada só por forma. Calculada uma vez sobre o valor inteiro da forma e repartida
       pelas fatias (taxas.repartir: a fixa na primeira, o percentual pelo maior resto). Cada conta grava a sua fatia. */
    const taxaDe = new Map();
    for (const [k, x] of formas.entries()) {
      const fc = await formasPag.porCodigo(x.forma, { c });
      if (!fc || fc.tipo === 'dinheiro' || fc.tipo === 'convenio' || !(fc.taxaBp > 0 || fc.taxaFixa > 0)) continue;
      const posicoes = [];
      divisao.forEach((l, i) => l.forEach((fa, j) => { if (fa.parte === k) posicoes.push([i, j, fa.valor]); }));
      /* A fixa numa conta já fechada (mesa ou retirada pronta): a retirada não pronta pode ser cancelada depois */
      const rep = taxas.repartir(posicoes.map((p) => p[2]), fc.taxaBp, fc.taxaFixa, posicoes.map((p) => ordem[p[0]].tipo === 'mesa' || ordem[p[0]].status === 'pronto'));
      posicoes.forEach(([i, j, valor], n) => taxaDe.set(`${i}:${j}`, { forma: x.forma, valor, ...rep[n] }));
    }
    const filaDa = (i) => divisao[i].map((_, j) => taxaDe.get(`${i}:${j}`)).filter(Boolean);
    /* Cada conta pelo caminho de sempre, nesta transação */
    const depois = [];
    for (const [i, x] of ordem.entries()) {
      const fs = fatias[i];
      if (x.tipo === 'mesa') {
        const r = await taxas.comPartes(filaDa(i), () => fecharComanda(x.id, { pagamentos: fs, pessoas: 1, esperado: x.valor, abertaEm: x.abertaEm }, por, perfil, usuario, { c, semAviso: true }));
        x.numero = r.fechada.numero;
        depois.push(r.agradecer);
      } else if (x.status === 'pronto') {
        const p = await taxas.comPartes(filaDa(i), () => avancarPedido(x.id, { de: 'pronto', esperado: x.valor, pagamentos: fs }, por, perfil, usuario, { c, semAviso: true }));
        depois.push(() => { whatsapp.avisar(p, 'retirado'); push.cliente(p, 'retirado'); });
      } else {
        const f = fs[0];
        await taxas.comPartes(filaDa(i), () => pagarPedido(x.id, { forma: f.forma, recebido: f.recebido, caixa: f.caixa, esperado: x.valor }, por, perfil, usuario, { c }));
      }
      x.partes = fs.map((f) => ({ forma: f.forma, valor: f.valor, ...(f.recebido != null ? { recebido: f.recebido, troco: arred(f.recebido - f.valor) } : {}) }));
    }
    /* A marca "recebida junto com…" em cada conta (a chave e o conteúdo, só no servidor) */
    const j = {
      chave: k, hash, em: Date.now(), por, total,
      contas: ordem.map((x) => ({ tipo: x.tipo, id: x.id, ...(x.numero ? { numero: x.numero } : {}), rotulo: x.rotulo, valor: x.valor, partes: x.partes })),
      pagamentos: conferidas.map((x) => ({ forma: x.forma, valor: x.valor, ...(x.forma === 'dinheiro' ? { recebido: x.recebido, troco: x.troco } : {}) })),
    };
    for (const x of ordem) {
      if (x.tipo === 'mesa') await c.query("UPDATE comandas SET dados = dados || jsonb_build_object('recebidoJunto', $2::jsonb) WHERE numero = $1", [x.numero, j]);
      else await c.query("UPDATE pedidos SET dados = dados || jsonb_build_object('recebidoJunto', $2::jsonb), atualizado_em = now() WHERE num = $1", [x.id, j]);
    }
    return { recebidoJunto: semChaveJuntas(j), contas: await contasDasJuntas(c, j), depois };
  });
  if (feito.repetido) return feito;
  /* WhatsApp só depois de gravar tudo (retirado, agradecimento da mesa) */
  for (const f of feito.depois) { try { f(); } catch { /* o aviso não desfaz o recebimento */ } }
  const { depois: _d, ...resposta } = feito;
  return resposta;
}

/**
 * O conteúdo da venda (revisão independente): itens (id, quantidade, tamanho), formas e valores, ajuste e telefone.
 * Fica no pedido (dados.frenteHash): o reenvio com a MESMA chave só devolve a venda gravada se o conteúdo for o mesmo.
 */
function hashDaVenda({ itens, pagamentos: partes, ajuste, telefone }) {
  const c2 = (v) => (v == null || v === '' ? null : cent(numero(v)));
  const base = {
    itens: (Array.isArray(itens) ? itens : []).map((i) => [Number(i?.id), Number(i?.qtd), i?.tam ?? null]),
    pagamentos: (Array.isArray(partes) ? partes : []).map((x) => [String(x?.forma ?? ''), c2(x?.valor)]),
    ajuste: ajuste ? c2(ajuste.cobrado) : null,
    telefone: soDigitos(telefone) || null,
  };
  return crypto.createHash('sha256').update(JSON.stringify(base)).digest('base64url').slice(0, 32);
}

/**
 * A venda da frente já gravada com esta chave (reenvio), ou null. A consulta repete o predicado do índice parcial
 * (dados ? 'frenteChave') para usar pedidos_frente_chave (revisão). Revisão: a mesma chave com outro conteúdo, ou com a
 * venda já desfeita, recusa (409) em vez de devolver a venda antiga como se fosse a mesma.
 */
async function vendaPelaChave(c, chave, hash = null) {
  const { rows: [linha] } = await c.query("SELECT * FROM pedidos WHERE dados ? 'frenteChave' AND dados->>'frenteChave' = $1", [chave]);
  if (!linha) return null;
  const p = pedidoDaLinha(linha);
  if (hash && p.frenteHash && p.frenteHash !== hash) falhar(409, `Esta venda já foi registrada (#${p.num}) com outros itens ou valores.`);
  if (p.status === 'cancelado') falhar(409, `A venda #${p.num} já foi registrada e depois desfeita. Comece uma nova venda.`);
  return { ...p, repetida: true };
}

/** Os pagamentos que o pedido guarda (sem o caixa): o id do lançamento, a forma, o valor e, no dinheiro, recebido e troco */
const pagamentoDoPedido = (m) => ({ id: m.id, forma: m.forma, valor: m.valor, ...(m.forma === 'dinheiro' && m.recebido != null ? { recebido: m.recebido, troco: m.troco ?? 0 } : {}) });
/** Campos do pedido que resumem as partes: pagoCom (a forma ou 'misto'), recebido e troco do dinheiro */
function resumoDasPartes(partes) {
  const dinheiro = partes.filter((x) => x.forma === 'dinheiro');
  return {
    pagamentos: partes.map(pagamentoDoPedido),
    pagoCom: partes.length > 1 ? 'misto' : partes[0]?.forma ?? null,
    recebido: dinheiro.length ? arred(dinheiro.reduce((s, x) => s + Number(x.recebido ?? x.valor), 0)) : null,
    trocoDado: dinheiro.length ? arred(dinheiro.reduce((s, x) => s + Number(x.troco || 0), 0)) : null,
  };
}

/**
 * Confere as partes do pagamento (várias formas) contra o valor a cobrar, em centavos.
 * Convênio: só como forma única (a conta vai para o cliente conveniado). Devolve as partes conferidas.
 */
/* canal (receber juntas, 07/12): 'frente' (padrão); um conjunto só de mesas confere pelo canal da mesa */
/* parcial (18/12, pago só uma parte antes): as partes podem somar MENOS que a conta (o resto fica para depois), nunca mais */
async function conferirPartes(partes, cobrar, { aceitaConvenio = false, c = null, canal = 'frente', antecipado = false, parcial = false } = {}) {
  if (!Array.isArray(partes) || !partes.length) falhar(400, 'Informe o pagamento.');
  if (partes.length > 10) falhar(400, 'Utilize no máximo 10 formas de pagamento na mesma conta.');
  /* Lote 3b (revisão do lote 2): as formas que não são convênio são conferidas por conferirPagamento (canal balcão), que dá
     a mensagem certa ("Débito do salão não é aceito no balcão"); aqui só o convênio, que é à parte */
  for (const x of partes) if (x?.forma === 'convenio' && !aceitaConvenio) falhar(400, 'Forma de pagamento inválida.');
  if (partes.some((x) => x.forma === 'convenio')) {
    if (partes.length > 1) falhar(400, 'No convênio, a conta é paga com uma forma só.');
    return null; // quem chama confere o convênio (cliente, limite)
  }
  const conferidas = [];
  for (const x of partes) conferidas.push(await conferirPagamento(x, { canal, antecipado, c })); // antecipado: pago antes (18/12)
  const soma = conferidas.reduce((s, x) => s + cent(x.valor), 0);
  if (parcial) {
    if (soma > cent(cobrar)) falhar(400, `Os pagamentos somam ${reaisTexto(soma / 100)}, mas a conta é ${reaisTexto(cobrar)}.`);
  } else if (soma !== cent(cobrar)) falhar(400, `Os pagamentos somam ${reaisTexto(soma / 100)}, mas a conta é ${reaisTexto(cobrar)}.`);
  return conferidas;
}

/**
 * Nova venda (POST /frente/vender, administrador e atendente).
 *   itens: [{ id, qtd, tam }] (sem adicionais, observação nem escolha: personalizar só na janela de pedidos)
 *   telefone, cliente (opcionais): o cliente informado; em branco, "Consumidor final"
 *   pagamentos: [{ forma, valor, recebido, caixa }] (convênio: [{ forma: 'convenio' }], com o cliente conveniado)
 *   ajuste: { cobrado, motivo } (desconto ou acréscimo: regras.podeAjustar, pedidos.desconto até o teto em %)
 *   chave: gerada pela tela a cada venda (reenvio da mesma venda devolve o pedido que já existe)
 */
async function venderNaFrente({ itens, telefone, cliente: nomeCliente, pagamentos: partes, ajuste, chave, esperado } = {}, por, perfil = '', usuario = null) {
  const { cardapio } = loja.obter();
  const k = String(chave ?? '');
  if (!CHAVE_FRENTE.test(k)) falhar(400, 'A tela está desatualizada. Atualize a página e tente novamente.');
  const hash = hashDaVenda({ itens, pagamentos: partes, ajuste, telefone });
  /* Reenvio de uma venda já gravada (a resposta se perdeu): devolve a venda ANTES de conferir de novo os itens e o
     pagamento. Se o cardápio mudou nesse meio tempo (ex.: esgotou), a tela não pode achar que a venda falhou e cobrar de novo.
     Revisão: só se o conteúdo for o mesmo (frenteHash) e a venda não tiver sido desfeita; senão, 409. */
  const jaFeita = await vendaPelaChave(db, k, hash);
  if (jaFeita) return jaFeita;
  if (!Array.isArray(itens) || !itens.length) falhar(400, 'Adicione pelo menos um item à venda.');
  /* Item que vai para a cozinha (ou que tem escolha incluída) vem de um pedido (decisão do dono, 05/12) */
  for (const i of itens) {
    const p = cardapio.produtos.find((x) => x.id === Number(i?.id));
    if (!p) continue; // montarItens dá a mensagem certa
    if (vaiParaCozinha(p)) falhar(409, `${p.nome} vai para a cozinha. Lance pelo pedido para ir à cozinha.`);
    if (p.escolha?.cat) falhar(409, `${p.nome} tem um item incluso para escolher. Lance pelo pedido.`); // revisão: mesmo sem opções
  }
  const montados = montarItens(cardapio, itens.map((i) => ({ id: i?.id, qtd: i?.qtd, tam: i?.tam })));
  const total = somaItens(montados);
  const ajusteValor = conferirAjuste(total, ajuste, por, usuario || perfil);
  /* Revisão: desconto ou acréscimo só com o total dos itens que a tela mostrava (preço mudou: 409 "A conta mudou") */
  conferirTotal(esperado, total, { ajuste });
  const cobrar = ajusteValor ? ajusteValor.cobrado : total;
  const conferidas = await conferirPartes(partes, cobrar, { aceitaConvenio: true });
  const convenio = !conferidas;
  if (convenio && ajusteValor) falhar(400, 'Venda no convênio não recebe desconto nem acréscimo na Frente de caixa.');
  const tel = soDigitos(telefone);
  if (tel && (tel.length < 10 || tel.length > 11)) falhar(400, 'Celular inválido: use DDD + número, ou deixe em branco.');
  if (convenio && !tel) falhar(400, 'Para vender no convênio, informe o cliente conveniado.');
  if (convenio && partes[0].valor != null && partes[0].valor !== '' && cent(numero(partes[0].valor)) !== cent(total)) {
    falhar(400, `O convênio recebe a venda inteira (${reaisTexto(total)}).`);
  }

  try {
    return await db.tx(async (c) => {
      const caixa = await exigirCaixa(c, { doDia: true }); // trava o turno: duas vendas ao mesmo tempo esperam uma pela outra
      const repetida = await vendaPelaChave(c, k, hash);
      if (repetida) return repetida;
      let nome = texto(nomeCliente, 80);
      if (tel) {
        const { rows: [cli] } = await c.query('SELECT nome FROM clientes WHERE telefone = $1', [tel]);
        if (cli?.nome) nome = cli.nome;
      }
      let pags = conferidas;
      let conv = null;
      if (convenio) {
        conv = await conferirConvenio(c, tel, total, null);
        pags = [{ forma: 'convenio', valor: total, telefone: conv.telefone, cliente: conv.nome }];
        nome = conv.nome || nome;
      }
      nome ||= CONSUMIDOR_FINAL;
      const agora = Date.now();
      const dados = {
        modo: 'local', origem: 'frente', criadoEm: agora, entregueEm: agora,
        itens: montados.map(itemDoPedido), taxa: 0,
        cliente: nome, ...(tel ? { telefone: formatarTelefone(tel) } : {}),
        pag: convenio ? 'convenio' : null, ...(conv ? { convenio: { empresa: conv.empresa || '' } } : {}),
        ...(ajusteValor ? { ajusteValor } : {}), vendidoPor: por, retiradoPor: por, frenteChave: k, frenteHash: hash,
      };
      const { rows: [linha] } = await c.query(
        `INSERT INTO pedidos (modo, status, telefone, dispositivo, dados, total) VALUES ('local', 'concluido', $1, NULL, $2, $3) RETURNING *`,
        [tel || null, dados, total]);
      const p = pedidoDaLinha(linha);
      /* Estoque: a baixa pela ficha técnica segue o modo da loja (como o aceite de um pedido) */
      const baixa = loja.baixaAutomatica() ? await estoque.baixarPedido(c, cardapio, p, por) : null;
      const ref = `Frente de caixa #${p.num} · ${nome}`;
      const lancados = [];
      for (const [i, x] of pags.entries()) {
        lancados.push(await registrar(c, caixa, { tipo: 'balcao', frente: true, pedido: p.num, ref, ...x, ...(i === 0 ? ajusteDoMovimento(ajusteValor) : {}), por }));
      }
      const mud = { ...resumoDasPartes(lancados), ...(baixa ? { estoque: baixa } : {}) };
      await c.query('UPDATE pedidos SET dados = dados || $2::jsonb WHERE num = $1', [p.num, mud]);
      return { ...p, ...mud };
    });
  } catch (err) {
    /* Duas abas mandando a mesma venda ao mesmo tempo: a segunda bate no índice único e recebe a que já foi gravada */
    if (err.code === '23505' && /pedidos_frente_chave/.test(`${err.constraint} ${err.message}`)) {
      const ja = await vendaPelaChave(db, k, hash);
      if (ja) return ja;
    }
    throw err;
  }
}

/**
 * Desfaz uma venda da Frente de caixa lançada errado (POST /frente/desfazer, em Movimentações › lançamento › "Desfazer venda").
 * Só com o dia da venda ainda aberto. Todas as partes do pagamento saem do caixa (canceladas como "desfeita", com o
 * motivo; nada é apagado), o que saiu do estoque volta e o pedido fica cancelado (sai das vendas e da Visão geral).
 * Venda no convênio não se desfaz aqui: vai pela página Convênios (retirar o pedido do convênio), como os outros pedidos.
 */
/** A venda da frente pode ser desfeita? (não é, já foi, ou é do convênio: recusa com a mensagem certa) */
function exigirVendaFrenteAberta(atual) {
  if (atual.origem !== 'frente') falhar(404, `O pedido #${atual.num} não é uma venda da Frente de caixa.`);
  if (atual.status === 'cancelado') falhar(409, `A venda #${atual.num} já foi desfeita.`);
  if (atual.pag === 'convenio') falhar(409, `A venda #${atual.num} foi no convênio. Para desfazer, retire o pedido do convênio na página Convênios.`);
}

/**
 * As partes da venda no turno aberto: todas (o dia da venda está aberto: desfaz os próprios lançamentos) ou nenhuma
 * (o dia já fechou: devolução de hoje). Parte sim, parte não: não dá para saber com segurança (409).
 */
async function partesNoTurnoAberto(c, caixa, p) {
  const ids = (p.pagamentos || []).map((x) => x.id);
  const achadas = [];
  if (caixa) for (const id of ids) { const m = await pagamentoDoTurno(c, caixa, id); if (m) achadas.push(m); }
  if (ids.length && achadas.length === ids.length) return achadas;
  if (achadas.length) falhar(409, PAGAMENTO_NAO_LOCALIZADO);
  return null;
}

/**
 * Venda de um dia já fechado (decisão do dono, 06/12, "igual ao pedido pago"): o quanto ainda está no caixa, por forma,
 * pelos lançamentos ATIVOS da venda (uma correção cancela a versão antiga e lança a certa; vale a certa).
 */
async function pagoDaVendaFrente(c, p) {
  const refs = (p.pagamentos || []).map((x) => String(x.id));
  const { rows } = await c.query(`SELECT forma, status, sum(valor)::bigint AS v FROM caixa_movimentos
    WHERE pedido = $1 AND origem = 'venda' AND direcao = 'entrada' AND detalhes->>'ref' = ANY($2::text[])
    GROUP BY forma, status ORDER BY forma`, [p.num, refs]);
  const ativas = rows.filter((x) => x.status === 'ativo' && Number(x.v) > 0);
  if (!ativas.length) falhar(409, rows.length ? PAGAMENTO_JA_ESTORNADO : PAGAMENTO_NAO_LOCALIZADO);
  return ativas.map((x) => ({ forma: x.forma, valor: Number(x.v) / 100 }));
}

/** O caixa escolhido para a forma: escolhas.caixas[forma] (um por forma) ou escolhas.caixa (o mesmo para todas); ou nada (o padrão) */
function caixaDaForma({ caixas = null, caixa = null } = {}, forma) {
  const v = caixas && typeof caixas === 'object' && caixas[forma] != null && caixas[forma] !== '' ? caixas[forma] : caixa;
  if (v == null || v === '') return null;
  if (!(Number.isSafeInteger(Number(v)) && Number(v) > 0)) falhar(400, 'Caixa inválido.');
  return Number(v);
}

/**
 * Devolução de HOJE da venda da Frente de caixa de um dia já fechado: uma saída "estorno" POR FORMA (dinheiro sai de um
 * caixa que tem dinheiro, Pix de um que guarda Pix...), cada uma no caixa escolhido para aquela forma em "Devolver de"
 * (ou no padrão), pelo mesmo caminho do pedido pago cancelado (saidaDeDevolucao). Chave por forma
 * "frente:N:devolucao:<forma>". O caixa e o fechamento do dia da venda não mudam.
 */
async function devolverVendaHoje(c, caixa, p, porque, por, { escolhas = {}, usuario = null } = {}) {
  if (!caixa) falhar(409, 'Abra o caixa para registrar a devolução e depois desfaça a venda.');
  const lista = [];
  for (const { forma, valor } of await pagoDaVendaFrente(c, p)) {
    if (!(await devolvivel(c, forma))) falhar(409, PAGAMENTO_NAO_LOCALIZADO);
    const s = await saidaDeDevolucao(c, caixa, p, {
      forma, valor, escolhido: caixaDaForma(escolhas, forma), por, usuario, chave: `frente:${p.num}:devolucao:${forma}`, acao: 'desfazer',
      descricao: `Estorno da venda #${p.num} (Frente de caixa) · ${porque}`,
      detalhes: { devolucao: true, frente: true, pedido: p.num, motivo: porque, vendidaEm: p.criadoEm ?? null },
    });
    lista.push({ forma, valor, ...s });
  }
  return lista;
}

/**
 * Janela "Desfazer venda" (GET /frente/:num/desfazer): a venda, as formas e, se o dia dela já fechou, de onde sai a
 * devolução de cada forma ("Devolver de": os caixas abertos que a pessoa pode usar e que guardam a forma, com o saldo).
 */
async function opcoesDesfazerFrente(num, usuario) {
  if (!Number.isInteger(Number(num))) falhar(404, 'Pedido não encontrado.');
  return db.tx(async (c) => {
    const caixa = await caixaAberto(c);
    const { rows: [linha] } = await c.query('SELECT * FROM pedidos WHERE num = $1', [Number(num)]);
    if (!linha) falhar(404, `Pedido #${num} não encontrado.`);
    const p = pedidoDaLinha(linha);
    exigirVendaFrenteAberta(p);
    const base = { num: p.num, cliente: p.cliente, valor: valorPagoVenda(p), formas: (p.pagamentos || []).map(({ forma, valor }) => ({ forma, valor })) };
    if (!caixa) return { ...base, hoje: false, semCaixa: true, mensagem: 'Abra o caixa para registrar a devolução e depois desfaça a venda.' };
    if (await partesNoTurnoAberto(c, caixa, p)) return { ...base, hoje: true };
    const devolver = [];
    for (const { forma, valor } of await pagoDaVendaFrente(c, p)) {
      const ops = await caixasParaDevolver(c, forma, usuario?.nome, usuario, cent(valor));
      devolver.push({ forma, valor, grupo: ops.grupo, padrao: ops.padrao, ...(ops.trocado ? { trocado: ops.trocado } : {}), caixas: ops.lista.map(({ id, nome, saldo }) => ({ id, nome, saldo })) });
    }
    return { ...base, hoje: false, devolver };
  });
}
/** O valor pago da venda (o "outro valor", senão o total) */
const valorPagoVenda = (p) => Number(p.ajusteValor?.cobrado ?? p.total);

/* hoje (revisão final): a janela abriu no caso "dia da venda aberto" (desfaz os lançamentos, sem "Devolver de"). Se o dia
   fechou com a janela aberta, recusa em vez de devolver de um caixa que a pessoa não escolheu. */
async function desfazerVendaFrente(num, { motivo, caixas = null, caixa: umCaixa = null, hoje = false } = {}, por, usuario = null) {
  const porque = texto(motivo, 200);
  if (!porque) falhar(400, 'Informe o motivo.');
  return db.tx(async (c) => {
    const caixa = await caixaAberto(c, true); // turno primeiro, depois o pedido (a ordem de sempre)
    if (!caixa) falhar(409, 'Só é possível desfazer com o caixa aberto.');
    const em = Date.now();
    let partes = [];
    const p = await alterarPedido(c, num, async (atual) => {
      exigirVendaFrenteAberta(atual);
      /* O dia da venda aberto: desfaz os próprios lançamentos. Dia já fechado (decisão do dono, 06/12): devolve hoje. */
      const doTurno = await partesNoTurnoAberto(c, caixa, atual);
      if (hoje === true && !doTurno) falhar(409, 'O dia da venda já foi fechado. Abra de novo para escolher de onde devolver.');
      const devolucoes = doTurno ? null : await devolverVendaHoje(c, caixa, atual, porque, por, { escolhas: { caixas, caixa: umCaixa }, usuario });
      partes = (doTurno || []).filter((m) => !m.desfeita);
      /* Estoque: o que saiu na venda volta (uma vez só: devolverPedido marca devolvidoEm) */
      const estoqueVolta = atual.estoque ? await estoque.devolverPedido(c, atual, por) : null;
      return {
        status: 'cancelado', canceladoEm: em, canceladoPor: por, motivoCancelamento: porque, statusAntes: atual.status,
        desfeita: { em, por, motivo: porque, ...(devolucoes ? { devolucao: true, devolucoes } : {}) }, ...(estoqueVolta ? { estoque: estoqueVolta } : {}),
      };
    });
    for (const m of partes) {
      m.desfeita = { em, por, motivo: porque };
      await ponte.cancelarEspelho(c, caixa, m.id, { motivo: `Venda desfeita: ${texto(porque, 160)}`, por, tipo: 'desfeita' });
      anotar(caixa, m);
    }
    await gravarTurno(c, caixa);
    return p;
  });
}

/* ==========================================================================
   CLIENTES (cadastro pelo telefone)
   ========================================================================== */

/** Endereços que este aparelho pode ver (a equipe vê todos). */
const enderecosVisiveis = (cliente, dispositivo) => (dispositivo === '*'
  ? cliente.enderecos
  : cliente.enderecos.filter((e) => (e.dispositivos || []).includes(dispositivo)));

/* Endereços antigos tinham "Rua X, 120" num campo só: separa o número do fim, sem perder nada */
const limparEndereco = ({ dispositivos, ...e }) => (e.numero ? e : { ...e, ...separarNumero(e.rua) });

/** Procura o cadastro pelo celular (em qualquer aparelho): nome completo e endereços salvos. */
async function buscarCliente(telefone) {
  const tel = soDigitos(telefone);
  if (tel.length < 10) falhar(400, 'Digite o celular com DDD.');
  const { rows } = await db.query('SELECT * FROM clientes WHERE telefone = $1', [tel]);
  if (!rows[0]) return null;
  return { telefone: tel, nome: rows[0].nome, enderecos: rows[0].enderecos.map(limparEndereco), convenio: !!rows[0].convenio?.ativo,
    ...(rows[0].bloqueio ? { bloqueado: { motivo: rows[0].bloqueio.motivo, em: rows[0].bloqueio.em } } : {}) }; // Lançar pedido: aviso para a equipe
}

/* ---------- Entrar como cliente (janelinha "Quem é você?", ajustes 66 e 72) ----------
   1) O cliente digita o celular (conferirCelular): cadastrado mostra o nome e pede a SENHA;
      celular novo recebe o código no WhatsApp (pedirCodigoCadastro) e pede nome + uma senha criada na hora + o código
      (cadastro com código, 07/12).
   2) Cliente antigo sem senha (cadastrado pela loja, pela mesa ou antes do ajuste 72) e "Esqueci a senha":
      chega um código no WhatsApp DO PRÓPRIO número e ele cria a senha (definirSenhaComCodigo).
   A senha fica criptografada (bcrypt), como a da equipe. */
const SENHA_MIN = 4;
const ERROS_SENHA = 5;
/* Senhas erradas seguidas ficam no cadastro (clientes.erros_senha = { ips: { marca do IP: { n, ate } } }, B6): reiniciar o servidor não zera a trava */
const lerSenha = (v) => {
  const senha = String(v ?? '');
  if (senha.length < SENHA_MIN) falhar(400, `A senha precisa ter pelo menos ${SENHA_MIN} caracteres.`);
  if (senha.length > 60) falhar(400, 'Senha muito longa.');
  return senha;
};
const telDoCliente = (telefone) => {
  const tel = soDigitos(telefone);
  if (tel.length < 10 || tel.length > 11) falhar(400, 'Digite o celular com DDD.');
  return tel;
};

/** Digitou o celular: diz se tem cadastro, o nome e se já tem senha */
async function conferirCelular(telefone) {
  const tel = telDoCliente(telefone);
  const { rows } = await db.query('SELECT nome, senha_hash, bloqueio FROM clientes WHERE telefone = $1', [tel]);
  if (!rows[0]) return { cadastrado: false };
  /* Bloqueado pela loja: o app mostra o aviso com o contato da loja (sem o nome e sem o motivo) */
  if (rows[0].bloqueio) return { cadastrado: true, bloqueado: true, mensagem: BLOQUEADO_TEXTO };
  /* Só o primeiro nome: quem digita um celular qualquer não descobre o nome completo do dono (o resto vem depois da senha) */
  return { cadastrado: true, nome: String(rows[0].nome || '').trim().split(/\s+/)[0], temSenha: !!rows[0].senha_hash };
}

/* B6 (segurança antes da publicação): a trava das 5 senhas erradas conta POR IP. Antes ela valia para a conta inteira:
   qualquer pessoa que soubesse o celular de alguém digitava 5 senhas erradas e deixava o dono sem entrar por 15 minutos.
   Agora cada rede tem a sua contagem dentro do cadastro (erros_senha = { ips: { marca do IP: { n, ate } } }): quem erra
   trava só as próprias tentativas, e o dono, em outra rede, entra normalmente. O IP não fica gravado: vai só uma marca
   (HMAC com o JWT_SECRET, 16 caracteres). Quem tenta de muitas redes continua limitado pelos outros limites do /cliente/entrar
   (20 por aparelho em 15 minutos e 600 por rede em 1 hora) e, com cada rede, por esta trava. A trava antiga ({ n, ate },
   sem "ips") deixa de valer. No Wi-Fi da loja todos saem pelo mesmo IP: ali a trava vale para quem está na loja. */
const MAX_REDES_TRAVADAS = 50;
const marcaDoIp = (ip) => crypto.createHmac('sha256', String(process.env.JWT_SECRET || '')).update(String(ip || '-')).digest('base64url').slice(0, 16);
function travasVigentes(erros) {
  const agora = Date.now();
  return Object.fromEntries(Object.entries(erros?.ips || {}).filter(([, t]) => t && t.ate > agora)); // trava vencida não conta mais
}

async function entrarCliente({ telefone, nome, senha, codigo }, { ip, reservarConta = null } = {}) {
  const tel = telDoCliente(telefone);
  const { rows } = await db.query('SELECT * FROM clientes WHERE telefone = $1', [tel]);
  const cli = rows[0];
  if (cli) {
    if (cli.bloqueio) throw erroBloqueado();
    if (!cli.senha_hash) falhar(409, 'Primeiro acesso: crie sua senha com o código enviado para o seu WhatsApp.');
    const rede = marcaDoIp(ip);
    const travas = travasVigentes(cli.erros_senha);
    const t = travas[rede];
    if ((t?.n || 0) >= ERROS_SENHA) falhar(429, 'Senha incorreta várias vezes. Aguarde 15 minutos ou toque em "Esqueci minha senha".');
    if (!(await bcrypt.compare(String(senha ?? ''), cli.senha_hash))) {
      travas[rede] = { n: (t?.n || 0) + 1, ate: Date.now() + 15 * 60 * 1000 };
      /* Muitas redes ao mesmo tempo: ficam as travas que vencem por último */
      const ips = Object.fromEntries(Object.entries(travas).sort(([, a], [, b]) => b.ate - a.ate).slice(0, MAX_REDES_TRAVADAS));
      await db.query('UPDATE clientes SET erros_senha = $2 WHERE telefone = $1', [tel, { ips }]);
      falhar(401, 'Senha incorreta. Confira e tente novamente.');
    }
    /* Acertou: zera só a contagem desta rede (as outras continuam até vencer) */
    if (t || (cli.erros_senha && !cli.erros_senha.ips)) {
      delete travas[rede];
      await db.query('UPDATE clientes SET erros_senha = $2 WHERE telefone = $1', [tel, Object.keys(travas).length ? { ips: travas } : null]);
    }
    return { cliente: cli, novo: false };
  }
  /* Celular novo: cadastro com nome + senha + o código que chegou no WhatsApp deste número (vai para Clientes do painel).
     Cadastro com código (07/12, decisão do dono; item 24): sem o código, qualquer pessoa criava a conta com o celular de outra
     e via os pedidos feitos com ele (inclusive no balcão). O código é conferido por último: nome ou senha fora da regra não
     gastam a tentativa. A conta nova vê só o que for feito daqui em diante (clientes.conta_desde = agora, o padrão). */
  const n = texto(nome, 80);
  if (n.length < 2 || !/[A-Za-zÀ-ÿ]{2}/.test(n)) falhar(400, 'Digite seu nome.');
  const senhaNova = lerSenha(senha);
  if (!String(codigo ?? '').replace(/\D/g, '')) falhar(400, CADASTRO_SEM_CODIGO);
  /* R4 (correções da revisão): a vaga de conta nova da rede (rotas.js) é reservada antes do código, sem nada assíncrono entre
     as duas conferências, e devolvida se o código não conferir ou a conta não for criada. Rede cheia não gasta o código. */
  const devolverVaga = reservarConta ? reservarConta() : () => {};
  let criado;
  try {
    usarCodigo(codigosCadastro, tel, codigo);
    const hash = await bcrypt.hash(senhaNova, 10);
    ({ rows: [criado] } = await db.query(
      `INSERT INTO clientes (telefone, nome, senha_hash) VALUES ($1, $2, $3)
       ON CONFLICT (telefone) DO NOTHING RETURNING *`, [tel, n, hash]));
  } catch (err) { devolverVaga(); throw err; }
  if (!criado) { devolverVaga(); falhar(409, 'Este celular acabou de ser cadastrado. Digite a senha cadastrada.'); }
  return { cliente: criado, novo: true };
}

/* Código de 6 números no WhatsApp do próprio cliente: criar a senha (1º acesso), esqueci a senha e trocar a senha */
const codigosSenha = new Map(); // celular → { codigo, ate, erros, enviadoEm }
/* M4 (segurança antes da publicação, com as correções da revisão): WhatsApp em massa. Além do limite por celular
   (rotas.js), cada código conta, por hora, SOMANDO os três tipos (senha, cadastro novo e troca de celular):
     • 5 por aparelho (X-Dispositivo; sem ele, 5 pelo IP)
     • 30 por IP: cabe o Wi-Fi da loja, onde todos saem pelo mesmo IP (com 5 por IP, o 6º cliente da loja ficava sem código)
     • 60 na loja toda. RISCO ACEITO, DECISÃO DO DONO: quem tiver 2 redes e celulares cadastrados pode gastar os 60 da hora,
       e nesse tempo ninguém recebe código (o cliente vê a mensagem abaixo e tenta depois).
   Só conta o código que o WhatsApp enviou: o código de senha para celular sem cadastro, o de cadastro novo para celular que
   já tem cadastro, o pedido repetido em 45 s e o envio que falhou não gastam nada. Com os 60 da hora esgotados (ou o WhatsApp
   da loja fora do ar), nenhum cliente novo cria conta pelo cardápio: a equipe usa "Novo cliente" no painel.
   A vaga é reservada antes do envio e devolvida se ele falhar: chamadas ao mesmo tempo não passam do limite. */
const MUITOS_CODIGOS = 'Muitos pedidos de código agora. Tente novamente em alguns minutos.';
const HORA = 60 * 60 * 1000;
const LIMITES_CODIGO = { aparelho: 5, ip: 30, loja: 60 };
const codigosPorAparelho = contador(LIMITES_CODIGO.aparelho, HORA);
const codigosPorIp = contador(LIMITES_CODIGO.ip, HORA);
const codigosNaLoja = contador(LIMITES_CODIGO.loja, HORA);
/** Reserva a vaga do código (429 se não houver) e devolve a função que a devolve, para o envio que falhou */
function reservarCodigo({ ip, aparelho } = {}) {
  const vagas = [[codigosPorAparelho, aparelho ? `aparelho|${aparelho}` : `ip|${ip || '-'}`], [codigosPorIp, String(ip || '-')], [codigosNaLoja, 'loja']];
  if (vagas.some(([c, k]) => c.cheio(k))) falhar(429, MUITOS_CODIGOS);
  vagas.forEach(([c, k]) => c.somar(k));
  return () => vagas.forEach(([c, k]) => c.somar(k, -1));
}
/** Envia o código: a vaga só fica gasta se o WhatsApp aceitou */
async function enviarCodigo(origem, numero, texto, mensagemFora) {
  const devolver = reservarCodigo(origem);
  try {
    await whatsapp.enviarTexto(numero, texto, { guardar: false, registro: { tipo: 'codigo', titulo: 'Código de acesso' } }); // o código não fica guardado no banco
  } catch (err) {
    devolver();
    falhar(err.status === 400 ? 400 : 503, err.status === 400 ? err.message : mensagemFora);
  }
}
/** Confere o código guardado em "mapa" (10 minutos; 5 erros apagam o código) e o tira do mapa quando acerta */
function usarCodigo(mapa, chave, codigo) {
  const p = mapa.get(chave);
  if (!p || p.ate < Date.now()) { mapa.delete(chave); falhar(400, 'O código expirou. Solicite um novo.'); }
  if (String(codigo || '').replace(/\D/g, '') !== p.codigo) {
    if (++p.erros >= 5) { mapa.delete(chave); falhar(429, 'Código incorreto várias vezes. Solicite um novo.'); }
    falhar(400, 'Código incorreto. Confira a mensagem no WhatsApp.');
  }
  mapa.delete(chave);
  return p;
}
/** Sorteia e manda o código de 6 números para o próprio celular; o código só vale depois que o WhatsApp aceitou o envio */
async function mandarCodigo(mapa, tel, para, origem) {
  const atual = mapa.get(tel);
  if (atual && atual.enviadoEm > Date.now() - 45000) falhar(429, 'Aguarde alguns segundos para solicitar outro código.');
  const codigo = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const { config } = loja.obter();
  await enviarCodigo(origem, tel, `${config.marca.nome}: seu código para ${para} é *${codigo}*. Não compartilhe com ninguém. Se não foi você, ignore esta mensagem.`,
    'Não foi possível enviar o código agora (WhatsApp da loja fora do ar). Tente mais tarde ou entre em contato com a loja.');
  mapa.set(tel, { codigo, ate: Date.now() + 10 * 60 * 1000, erros: 0, enviadoEm: Date.now() });
  return { enviadoPara: formatarTelefone(tel) };
}
async function pedirCodigoSenha(telefone, origem = {}) {
  const tel = telDoCliente(telefone);
  const { rows } = await db.query('SELECT bloqueio FROM clientes WHERE telefone = $1', [tel]);
  if (!rows[0]) falhar(404, 'Este celular não tem cadastro. Faça o cadastro com nome e senha.');
  if (rows[0].bloqueio) throw erroBloqueado(); // não gasta código nem WhatsApp com quem não pode entrar
  return mandarCodigo(codigosSenha, tel, 'criar a senha', origem);
}
/* Cadastro com código (07/12, decisão do dono): o celular SEM cadastro recebe o código para criar a conta (entrarCliente).
   Mesmo envio, mesmos limites (M4) e o mesmo prazo do código de senha, num mapa próprio: um não serve no lugar do outro. */
const codigosCadastro = new Map(); // celular → { codigo, ate, erros, enviadoEm }
const CADASTRO_SEM_CODIGO = 'Para criar a conta, informe o código de 6 números enviado para o seu WhatsApp.';
async function pedirCodigoCadastro(telefone, origem = {}) {
  const tel = telDoCliente(telefone);
  const { rows } = await db.query('SELECT senha_hash FROM clientes WHERE telefone = $1', [tel]);
  if (rows[0]) {
    falhar(409, rows[0].senha_hash ? 'Este celular já tem cadastro. Informe a sua senha para entrar.'
      : 'Este celular já tem cadastro na loja. Crie a sua senha com o código de primeiro acesso.');
  }
  return mandarCodigo(codigosCadastro, tel, 'confirmar o cadastro', origem);
}
async function definirSenhaComCodigo({ telefone, codigo, senha }) {
  const tel = telDoCliente(telefone);
  const nova = lerSenha(senha);
  const { rows: [antes] } = await db.query('SELECT bloqueio FROM clientes WHERE telefone = $1', [tel]);
  if (antes?.bloqueio) throw erroBloqueado(); // criar a senha já entra na conta
  usarCodigo(codigosSenha, tel, codigo);
  /* 1º acesso (o cadastro não tinha senha: a loja ou a mesa criou): o código prova que o celular é desta pessoa, e o
     histórico do cadastro passa a aparecer inteiro (conta_desde vazio). "Esqueci a senha" não muda o que a conta vê.
     No UPDATE, o "senha_hash" do CASE é o valor de antes da troca. */
  const { rows } = await db.query(
    `UPDATE clientes SET senha_hash = $2, erros_senha = NULL, conta_desde = CASE WHEN senha_hash IS NULL THEN NULL ELSE conta_desde END
      WHERE telefone = $1 RETURNING *`, [tel, await bcrypt.hash(nova, 10)]);
  if (!rows[0]) falhar(404, 'Cadastro não encontrado.');
  return rows[0];
}

/** Perfil do cliente: trocar o nome */
async function trocarNomeCliente(tel, nome) {
  const n = texto(nome, 80);
  if (n.length < 2 || !/[A-Za-zÀ-ÿ]{2}/.test(n)) falhar(400, 'Digite seu nome.');
  const { rows } = await db.query('UPDATE clientes SET nome = $2 WHERE telefone = $1 RETURNING *', [tel, n]);
  if (!rows[0]) falhar(404, 'Cadastro não encontrado.');
  return rows[0];
}

/* Trocar o celular (WhatsApp) da conta: manda um código de 6 números para o NÚMERO NOVO e só troca
   depois que a pessoa digita o código. Os códigos ficam na memória por 10 minutos. */
const codigosTroca = new Map(); // celular atual → { novo, codigo, ate, erros }
async function pedirCodigoTroca(tel, novoTelefone, origem = {}) {
  const novo = soDigitos(novoTelefone);
  if (novo.length < 10 || novo.length > 11) falhar(400, 'Digite o celular novo com DDD.');
  if (novo === tel) falhar(400, 'Esse já é o seu celular.');
  const { rows } = await db.query('SELECT 1 FROM clientes WHERE telefone = $1', [novo]);
  if (rows[0]) falhar(409, 'Esse celular já tem outro cadastro na loja. Use outro número ou entre em contato com a loja.');
  const atual = codigosTroca.get(tel);
  if (atual && atual.novo === novo && atual.enviadoEm > Date.now() - 45000) falhar(429, 'Aguarde alguns segundos para solicitar outro código.');
  const codigo = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const { config } = loja.obter();
  /* M4: o mesmo limite do código de senha (por aparelho, por IP e na loja toda) */
  await enviarCodigo(origem, novo, `${config.marca.nome}: seu código para confirmar este WhatsApp é *${codigo}*. Se não foi você, ignore esta mensagem.`,
    'Não foi possível enviar o código agora (WhatsApp da loja fora do ar). Tente mais tarde.');
  codigosTroca.set(tel, { novo, codigo, ate: Date.now() + 10 * 60 * 1000, erros: 0, enviadoEm: Date.now() });
  return { enviadoPara: formatarTelefone(novo) };
}
async function confirmarTrocaTelefone(tel, codigo) {
  const { novo } = usarCodigo(codigosTroca, tel, codigo);
  return db.tx(async (c) => {
    const { rows: ja } = await c.query('SELECT 1 FROM clientes WHERE telefone = $1', [novo]);
    if (ja[0]) falhar(409, 'Esse celular já tem outro cadastro na loja.');
    const { rows: [cli] } = await c.query('UPDATE clientes SET telefone = $2 WHERE telefone = $1 RETURNING *', [tel, novo]);
    if (!cli) falhar(404, 'Cadastro não encontrado.');
    /* O histórico acompanha o número novo: pedidos, convênio e os pedidos feitos na mesa */
    await c.query("UPDATE pedidos SET telefone = $2, dados = jsonb_set(dados, '{telefone}', to_jsonb($3::text)) WHERE telefone = $1", [tel, novo, formatarTelefone(novo)]);
    await c.query('UPDATE convenio_pagamentos SET telefone = $2 WHERE telefone = $1', [tel, novo]);
    const { rows: cms } = await c.query("SELECT id, dados FROM comandas WHERE dados->'rodadas' @> jsonb_build_array(jsonb_build_object('telefone', $1::text))", [tel]);
    for (const cm of cms) {
      cm.dados.rodadas.forEach((r) => { if (r.telefone === tel) r.telefone = novo; });
      await c.query('UPDATE comandas SET dados = $2 WHERE id = $1', [cm.id, cm.dados]);
    }
    return cli;
  });
}

/** O cadastro como o celular do cliente vê (sem os aparelhos de cada endereço) */
const clienteParaTela = (c, expiraEm) => (c ? {
  telefone: c.telefone, nome: c.nome, enderecos: (c.enderecos || []).map(limparEndereco), convenio: !!c.convenio?.ativo, ...(expiraEm ? { expiraEm } : {}),
  ...(c.bloqueio ? { bloqueado: true } : {}), // bloqueado pela loja: o app avisa ao finalizar (o motivo não vai)
} : null);

function lerEndereco(e = {}) {
  const end = {
    apelido: ['Casa', 'Trabalho', 'Outro'].includes(e.apelido) ? e.apelido : (texto(e.apelido, 30) || 'Casa'),
    rua: texto(e.rua, 120), numero: texto(e.numero, 12), bairro: texto(e.bairro, 60), compl: texto(e.compl, 60), ref: texto(e.ref, 120),
  };
  if (!end.numero) Object.assign(end, separarNumero(end.rua));
  if (!end.rua || !end.numero || !end.bairro) falhar(400, 'Preencha a rua, o número e o bairro.');
  return end;
}

/**
 * Cadastra o cliente, soma um endereço ou edita um endereço salvo (enderecoId).
 * Se o telefone já existe e veio um nome, o nome é atualizado.
 */
async function salvarCliente({ telefone, nome, endereco, enderecoId, cpf }, dispositivo) {
  const tel = soDigitos(telefone);
  if (tel.length < 10) falhar(400, 'Digite o celular com DDD.');
  const end = lerEndereco(endereco);
  /* CPF (opcional): só a equipe manda, no cadastro pelo Lançar pedido */
  const doc = dispositivo === '*' ? lerCpf(cpf) : null;
  return db.tx(async (c) => {
    const { rows } = await c.query('SELECT * FROM clientes WHERE telefone = $1 FOR UPDATE', [tel]);
    let cliente = rows[0];
    const n = texto(nome, 80);
    if (!cliente) {
      if (n.length < 2) falhar(400, 'Digite seu nome.');
      ({ rows: [cliente] } = await c.query('INSERT INTO clientes (telefone, nome, cpf) VALUES ($1, $2, $3) RETURNING *', [tel, n, doc]));
    } else if (n.length >= 2 && n !== cliente.nome) {
      await c.query('UPDATE clientes SET nome = $2 WHERE telefone = $1', [tel, n]);
      cliente.nome = n;
    }
    const lista = cliente.enderecos;
    const editando = enderecoId != null ? lista.find((e) => e.id === Number(enderecoId)) : null;
    if (enderecoId != null && !editando) falhar(404, 'Esse endereço não está mais no cadastro.');
    const igual = editando || lista.find((e) => e.rua.toLowerCase() === end.rua.toLowerCase() && e.bairro.toLowerCase() === end.bairro.toLowerCase() && (e.compl || '') === end.compl);
    let id;
    if (editando) {
      Object.assign(editando, end);
      id = editando.id;
    } else if (igual) {
      Object.assign(igual, { ...end, apelido: igual.apelido });
      if (!(igual.dispositivos ||= []).includes(dispositivo)) igual.dispositivos.push(dispositivo);
      id = igual.id;
    } else {
      id = Math.max(0, ...lista.map((e) => e.id)) + 1;
      lista.push({ ...end, id, dispositivos: [dispositivo] });
    }
    await c.query('UPDATE clientes SET enderecos = $2 WHERE telefone = $1', [tel, JSON.stringify(lista)]);
    return { telefone: tel, nome: cliente.nome, enderecos: lista.map(limparEndereco), enderecoId: id };
  });
}

/* Remove um endereço salvo (menu Clientes › ficha, admin e atendente). Os pedidos já feitos guardam
   o endereço deles, então não mudam; o endereço só some do cadastro e do app do cliente. */
async function removerEnderecoCliente(telefone, enderecoId) {
  const tel = soDigitos(telefone);
  return db.tx(async (c) => {
    const { rows } = await c.query('SELECT nome, enderecos FROM clientes WHERE telefone = $1 FOR UPDATE', [tel]);
    if (!rows[0]) falhar(404, 'Cliente não encontrado.');
    const lista = rows[0].enderecos || [];
    const resto = lista.filter((e) => e.id !== Number(enderecoId));
    if (resto.length === lista.length) falhar(404, 'Esse endereço não está mais no cadastro.');
    await c.query('UPDATE clientes SET enderecos = $2 WHERE telefone = $1', [tel, JSON.stringify(resto)]);
    return { telefone: tel, nome: rows[0].nome, enderecos: resto.map(limparEndereco) };
  });
}

/* ---------- Bloquear e excluir cliente (menu Clientes › ficha, 11/12) ----------
   BLOQUEAR: o cliente continua cadastrado, com todo o histórico, mas não entra no app nem faz pedido de entrega ou
   retirada por ele (o servidor recusa; o app mostra o aviso com o contato da loja). A loja continua podendo lançar pedido
   para ele pelo painel. Desbloquear volta tudo como era. O motivo e quem fez ficam no cadastro (clientes.bloqueio).
   EXCLUIR: apaga o cadastro (nome, senha, endereços, CPF). Os pedidos, as mesas, o caixa e o faturamento NÃO mudam: cada
   pedido guarda o nome e o celular da hora. Uma cópia do cadastro (sem a senha) vai para clientes_excluidos, com o motivo
   e quem excluiu. Recusa quando apagar perderia algo: convênio ativo ou com valor em aberto (ou crédito), pedido em
   andamento ou cliente bloqueado (excluir tiraria o bloqueio: o celular poderia criar uma conta nova e pedir). */
const BLOQUEADO_TEXTO = 'Este cadastro está bloqueado para pedidos pelo app. Para fazer um pedido, fale com a loja.';
const erroBloqueado = () => Object.assign(erro(403, BLOQUEADO_TEXTO), { codigo: 'bloqueado' });
const lerMotivo = (v, acao) => {
  const m = texto(v, 200);
  if (m.length < 3) falhar(400, `Escreva o motivo para ${acao} o cliente.`);
  return m;
};
async function bloquearCliente(telefone, { motivo } = {}, por) {
  const tel = soDigitos(telefone);
  const m = lerMotivo(motivo, 'bloquear');
  const bloqueio = { motivo: m, por: texto(por, 80) || '', em: Date.now() };
  const { rows: [cli] } = await db.query('UPDATE clientes SET bloqueio = $2 WHERE telefone = $1 RETURNING telefone, nome', [tel, bloqueio]);
  if (!cli) falhar(404, 'Cliente não encontrado.');
  return { telefone: cli.telefone, nome: cli.nome, bloqueio };
}
async function desbloquearCliente(telefone) {
  const tel = soDigitos(telefone);
  const { rows: [cli] } = await db.query('UPDATE clientes SET bloqueio = NULL WHERE telefone = $1 RETURNING telefone, nome', [tel]);
  if (!cli) falhar(404, 'Cliente não encontrado.');
  return { telefone: cli.telefone, nome: cli.nome, bloqueio: null };
}
async function excluirCliente(telefone, { motivo } = {}, por) {
  const tel = soDigitos(telefone);
  const m = lerMotivo(motivo, 'excluir');
  return db.tx(async (c) => {
    const { rows: [cli] } = await c.query('SELECT * FROM clientes WHERE telefone = $1 FOR UPDATE', [tel]);
    if (!cli) falhar(404, 'Cliente não encontrado. Ele pode já ter sido excluído.');
    if (cli.bloqueio) falhar(409, 'Este cliente está bloqueado. Excluir apagaria o bloqueio, e o celular poderia criar outra conta e voltar a pedir. Para impedir os pedidos, mantenha bloqueado; para excluir, desbloqueie antes.');
    if (cli.convenio?.ativo) falhar(409, 'Este cliente tem convênio ativo. Desative o convênio na ficha (ou em Convênios) antes de excluir.');
    if (cli.convenio) {
      const { devido } = await movimentosConvenio(c, tel);
      if (devido > 0.005) falhar(409, `Este cliente ainda deve ${moedaTexto(devido)} no convênio. Receba ou acerte o valor em Convênios antes de excluir.`);
      if (devido < -0.005) falhar(409, `Este cliente tem ${moedaTexto(-devido)} de crédito no convênio. Acerte o crédito em Convênios antes de excluir.`);
    }
    const { rows: andando } = await c.query("SELECT num FROM pedidos WHERE telefone = $1 AND status NOT IN ('concluido', 'cancelado') ORDER BY num LIMIT 3", [tel]);
    if (andando.length) falhar(409, `Este cliente tem pedido em andamento (${andando.map((p) => `#${p.num}`).join(', ')}). Conclua ou cancele o pedido antes de excluir.`);
    const { senha_hash: _s, erros_senha: _e, ...cadastro } = cli;
    await c.query('INSERT INTO clientes_excluidos (telefone, nome, cadastro, motivo, por) VALUES ($1, $2, $3, $4, $5)', [tel, cli.nome, cadastro, m, texto(por, 80) || '']);
    await c.query('DELETE FROM clientes WHERE telefone = $1', [tel]);
    await c.query('DELETE FROM push_inscricoes WHERE telefone = $1', [tel]); // as notificações do pedido param nos aparelhos dele
    return { telefone: tel, nome: cli.nome, excluido: true };
  });
}

/* ---------- Novo cliente pelo painel (menu Clientes, admin e atendente) ----------
   A loja cria a mesma conta do cardápio: celular + senha (criptografada, bcrypt). CPF e endereço são
   opcionais. Com o WhatsApp da loja conectado, o cliente recebe na hora a senha e como entrar no app;
   sem ele, o painel oferece mandar a mesma mensagem pelo WhatsApp de quem está atendendo. */
const lerCpf = (v) => {
  const d = digitosDoc(v);
  if (!d) return null;
  if (!cpfValido(d)) falhar(400, 'CPF inválido. Confira os números ou deixe o campo vazio (o CPF não é obrigatório).');
  return d;
};
const mensagemNovaConta = ({ nome, telefone, senha, link }) => {
  const nomeLoja = loja.obter().config.marca.nome;
  return `Olá, ${String(nome).trim().split(/\s+/)[0]}! Seu cadastro no *${nomeLoja}* está pronto.\n\n`
    + `Para fazer pedidos pelo nosso app:\n`
    + `1. Abra este link: ${link}\n`
    + `2. Quando o app pedir, digite o seu celular: ${formatarTelefone(telefone)}\n`
    + `3. Depois, digite a sua senha: *${senha}*\n\n`
    + `Guarde esta senha e não a compartilhe com ninguém. Se preferir, você pode trocá-la depois, no seu perfil do app.`;
};
async function criarClientePelaLoja({ telefone, nome, senha, cpf, endereco }, { link }) {
  const tel = telDoCliente(telefone);
  const n = texto(nome, 80);
  if (n.length < 2 || !/[A-Za-zÀ-ÿ]{2}/.test(n)) falhar(400, 'Digite o nome do cliente.');
  const s = lerSenha(senha);
  const doc = lerCpf(cpf);
  /* Endereço: opcional, mas se começou a preencher, precisa de rua, número e bairro */
  const comEndereco = endereco && ['rua', 'numero', 'bairro', 'compl', 'ref'].some((k) => String(endereco[k] ?? '').trim());
  const enderecos = comEndereco ? [{ ...lerEndereco({ apelido: 'Casa', ...endereco }), id: 1, dispositivos: [] }] : [];
  const { rows: ja } = await db.query('SELECT nome FROM clientes WHERE telefone = $1', [tel]);
  if (ja[0]) falhar(409, `Este celular já está cadastrado, no nome de ${ja[0].nome}. Procure por ele na lista de clientes.`);
  /* R1 (correções da revisão do cadastro com código): conta_desde vazio. A loja atestou a pessoa, como no 1º acesso de um
     cadastro da loja sem senha: o histórico do celular aparece inteiro (ex.: a venda da Frente antes de "Cadastrar") */
  const { rows: [criado] } = await db.query(
    `INSERT INTO clientes (telefone, nome, senha_hash, cpf, enderecos, conta_desde) VALUES ($1, $2, $3, $4, $5, NULL)
     ON CONFLICT (telefone) DO NOTHING RETURNING telefone`, [tel, n, await bcrypt.hash(s, 10), doc, JSON.stringify(enderecos)]);
  if (!criado) falhar(409, 'Este celular acabou de ser cadastrado. Procure por ele na lista de clientes.');
  const mensagem = mensagemNovaConta({ nome: n, telefone: tel, senha: s, link });
  /* enviado | desconectado (WhatsApp da loja fora) | sem-whatsapp (o número não tem WhatsApp) | falhou */
  let envio = 'enviado';
  await whatsapp.enviarTexto(tel, mensagem, { segredos: [s], registro: { tipo: 'conta_nova', titulo: 'Senha da conta nova', nome: n.split(' ')[0] } }).catch((err) => { // B5: no modo simulado, a senha não vai para o log
    envio = err.status === 409 ? 'desconectado' : /não tem WhatsApp/.test(err.message) ? 'sem-whatsapp' : 'falhou';
  });
  return { telefone: tel, nome: n, whatsapp: envio, mensagem };
}

/* ==========================================================================
   CONVÊNIO (o cliente compra agora e paga no fechamento)
   ========================================================================== */
/* Números do CPF (11) ou CNPJ (14). Não usa o soDigitos, que é de telefone (corta em 11). */
const digitosDoc = (v) => String(v ?? '').replace(/\D/g, '').slice(0, 14);
const cpfValido = (cpf) => {
  const d = digitosDoc(cpf);
  if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const dig = (n) => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return dig(9) === Number(d[9]) && dig(10) === Number(d[10]);
};
const cnpjValido = (cnpj) => {
  const d = digitosDoc(cnpj);
  if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const dig = (n) => {
    const pesos = n === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const r = pesos.reduce((s, p, i) => s + Number(d[i]) * p, 0) % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return dig(12) === Number(d[12]) && dig(13) === Number(d[13]);
};
/** Documento do convênio: CPF (pessoa) ou CNPJ (empresa) */
const documentoValido = (doc) => (digitosDoc(doc).length === 14 ? cnpjValido(doc) : cpfValido(doc));

/** Um pedido do convênio como compra do extrato e do comprovante (linha de pedidos: num, status, total, criado_em, dados) */
const compraDoPedido = (p) => ({ tipo: 'pedido', num: p.num, em: new Date(p.criado_em).getTime(), valor: Number(p.total), status: p.status,
  descricao: `${p.dados.origem === 'frente' ? 'Frente de caixa' : p.dados.modo === 'entrega' ? 'Entrega' : 'Retirada'} #${p.num}`,
  itens: (p.dados.itens || []).map((i) => `${i[1]}× ${i[5]}`) });

/** Tudo que o cliente comprou no convênio (pedidos e comandas) e tudo que já pagou. */
async function movimentosConvenio(c, tel) {
  const { rows: peds } = await c.query(
    `SELECT num, status, total, criado_em, dados FROM pedidos WHERE telefone = $1 AND dados->>'pag' = 'convenio' AND status <> 'cancelado' ORDER BY criado_em`, [tel]);
  const { rows: cmds } = await c.query(
    `SELECT numero, mesa, fechada_em, dados FROM comandas WHERE NOT aberta AND dados->'pagamentos' @> $1::jsonb ORDER BY fechada_em`,
    [JSON.stringify([{ forma: 'convenio', telefone: tel }])]);
  const { rows: pags } = await c.query('SELECT id, valor, forma, por, obs, em, recebido, troco, comprovante_em, desconto, motivo_desconto FROM convenio_pagamentos WHERE telefone = $1 ORDER BY em, id', [tel]);
  const compras = [
    ...peds.map(compraDoPedido),
    ...cmds.map((m) => ({ tipo: 'comanda', num: m.numero, em: new Date(m.fechada_em).getTime(), status: 'concluido',
      valor: arred(m.dados.pagamentos.filter((p) => p.forma === 'convenio' && p.telefone === tel).reduce((s, p) => s + p.valor, 0)),
      /* Conta dividida: o cliente do convênio paga só a parte dele; os itens são da mesa toda */
      descricao: `${mesaTexto(m.mesa)} · comanda #${m.numero}${m.dados.pagamentos.length > 1 ? ` · conta dividida (total da mesa R$ ${arred(m.dados.pagamentos.reduce((s, p) => s + p.valor, 0)).toFixed(2).replace('.', ',')})` : ''}`,
      itens: (m.dados.rodadas || []).flatMap((r) => r.itens.map((i) => `${i.qtd}× ${i.nome}`)) })),
  ].sort((a, b) => a.em - b.em);
  const pagos = pags.map((p) => ({ tipo: 'pagamento', id: p.id, em: new Date(p.em).getTime(), valor: Number(p.valor), forma: p.forma, por: p.por, obs: p.obs || '',
    ...(p.recebido != null ? { recebido: Number(p.recebido), troco: Number(p.troco || 0) } : {}),
    ...(Number(p.desconto) > 0 ? { desconto: Number(p.desconto), motivoDesconto: p.motivo_desconto || '' } : {}),
    comprovanteEm: p.comprovante_em ? new Date(p.comprovante_em).getTime() : null }));
  /* Convênio com crédito (decisão do dono, 07/12): pedido tirado depois de pago. O pedido já saiu das compras, então o
     devido fica negativo sozinho (crédito a favor do cliente) e as próximas compras o abatem. A lista "creditos" só mostra
     no extrato de onde veio o crédito: o valor do crédito não entra na conta (senão contaria duas vezes).
     Revisão (C1): o crédito é só o dinheiro que o cliente pagou. O desconto do acerto que sobraria no "a favor" volta para
     a conta (descontoDevolvido, gravado no estorno) e entra aqui: compras − pagamentos − descontos + desconto devolvido. */
  const { rows: tirados } = await c.query(
    `SELECT num, dados->'estornoConvenio' AS e FROM pedidos WHERE telefone = $1 AND dados->>'pag' = 'convenio' AND status = 'cancelado'
       AND ((dados->'estornoConvenio'->>'credito') IS NOT NULL OR (dados->'estornoConvenio'->>'descontoDevolvido') IS NOT NULL)
     ORDER BY (dados->'estornoConvenio'->>'em')::bigint`, [tel]);
  const creditos = tirados.map((p) => ({ tipo: 'credito', num: p.num, em: Number(p.e.em), valor: Number(p.e.credito) || 0,
    ...(Number(p.e.descontoDevolvido) > 0 ? { descontoDevolvido: Number(p.e.descontoDevolvido) } : {}), por: p.e.por || '', motivo: p.e.motivo || '' }));
  const descontoDevolvido = arred(creditos.reduce((s, k) => s + (k.descontoDevolvido || 0), 0));
  /* O desconto dado no acerto também baixa a conta (mas não entrou dinheiro) */
  const devido = arred(compras.reduce((s, x) => s + x.valor, 0) - pagos.reduce((s, x) => s + x.valor + (x.desconto || 0), 0) + descontoDevolvido);
  return { compras, pagos, creditos, descontoDevolvido, devido };
}

/** Confere se o cliente pode comprar no convênio: ativo, CPF certo (pelo cardápio) e dentro do limite. */
async function conferirConvenio(c, telefone, valor, cpf) {
  const tel = soDigitos(telefone);
  const { rows: [cli] } = await c.query('SELECT telefone, nome, convenio FROM clientes WHERE telefone = $1', [tel]);
  const conv = cli?.convenio;
  if (!conv?.ativo) falhar(403, 'Esse cliente não tem convênio com a loja.');
  if (cpf !== null && (!digitosDoc(cpf) || digitosDoc(cpf) !== conv.cpf)) falhar(403, 'O CPF ou CNPJ não confere com o cadastro do convênio.');
  if (conv.limite > 0) {
    const { devido } = await movimentosConvenio(c, tel);
    /* Convênio com crédito (07/12): o devido pode ser negativo. O limite é o máximo que o cliente pode ficar devendo,
       então com crédito ele compra até o limite + o crédito (o crédito é dinheiro que ele já pagou). */
    if (devido + valor > conv.limite + 0.005) falhar(409, `Passa do limite do convênio (${conv.limite.toFixed(2).replace('.', ',')}). ${devido < -0.005 ? `Crédito a favor: ${(-devido).toFixed(2).replace('.', ',')}` : `Em aberto: ${devido.toFixed(2).replace('.', ',')}`}.`);
  }
  return { ...conv, telefone: tel, nome: cli.nome };
}

/** Liga, muda ou desliga o convênio de um cliente (só o administrador) */
async function definirConvenio(telefone, { ativo, cpf, limite, diaFechamento, empresa, nome, manterCpf }, por) {
  const tel = soDigitos(telefone);
  if (tel.length < 10) falhar(400, 'Digite o celular com DDD.');
  return db.tx(async (c) => {
    let { rows: [cli] } = await c.query('SELECT * FROM clientes WHERE telefone = $1 FOR UPDATE', [tel]);
    if (!cli) {
      const n = texto(nome, 80);
      if (n.length < 2) falhar(400, 'Digite o nome do cliente.');
      ({ rows: [cli] } = await c.query('INSERT INTO clientes (telefone, nome) VALUES ($1, $2) RETURNING *', [tel, n]));
    }
    const atual = cli.convenio || {};
    if (!ativo) {
      await c.query('UPDATE clientes SET convenio = $2 WHERE telefone = $1', [tel, { ...atual, ativo: false, desligadoEm: Date.now(), desligadoPor: por }]);
      return { telefone: tel, ativo: false };
    }
    /* Editando sem digitar o CPF de novo: fica o que já estava */
    const doc = manterCpf && !digitosDoc(cpf) && atual.cpf ? atual.cpf : digitosDoc(cpf);
    if (!documentoValido(doc)) falhar(400, doc.length === 14 ? 'CNPJ inválido. Confira os números.' : 'CPF inválido. Confira os números.');
    const dia = parseInt(diaFechamento, 10);
    const conv = {
      ...atual, ativo: true, cpf: doc, empresa: texto(empresa, 80),
      limite: Math.max(0, numero(limite) || 0), diaFechamento: dia >= 1 && dia <= 28 ? dia : 1,
      desde: atual.desde || Date.now(), por,
    };
    await c.query('UPDATE clientes SET convenio = $2 WHERE telefone = $1', [tel, conv]);
    return { telefone: tel, ativo: true };
  });
}

/** Conveniados com o que devem (para a página Convênios) */
async function listarConvenios() {
  const { rows } = await db.query("SELECT telefone, nome, convenio FROM clientes WHERE convenio IS NOT NULL ORDER BY nome");
  const lista = [];
  for (const r of rows) {
    const m = await movimentosConvenio(db, r.telefone);
    const ultima = m.compras[m.compras.length - 1];
    const { cpf, ...conv } = r.convenio;
    lista.push({ telefone: r.telefone, nome: r.nome, ...conv, cpfFinal: !cpf ? '' : cpf.length === 14 ? `**.${cpf.slice(2, 5)}.${cpf.slice(5, 8)}/****-**` : `***.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-**`, tipoDoc: cpf?.length === 14 ? 'CNPJ' : 'CPF', devido: m.devido, compras: m.compras.length, ultimaCompra: ultima?.em || null,
      ...situacaoFechamento(m, conv.diaFechamento) }); // ultimoFechamento, vencido e abertoDesde
  }
  return lista;
}

/** Extrato completo de um conveniado */
async function extratoConvenio(telefone) {
  const tel = soDigitos(telefone);
  const { rows: [cli] } = await db.query('SELECT telefone, nome, convenio FROM clientes WHERE telefone = $1', [tel]);
  if (!cli?.convenio) falhar(404, 'Esse cliente não tem convênio.');
  const { cpf, ...conv } = cli.convenio;
  return { telefone: tel, nome: cli.nome, ...conv, ...(await movimentosConvenio(db, tel)) };
}

/**
 * "Meu convênio" no perfil do cliente (decisão do dono, 11/12): no lugar do extrato e do comprovante no WhatsApp, o próprio
 * cliente vê no cardápio quanto deve, as compras e os pagamentos. Só leitura e só da conta logada (a rota usa o telefone da
 * sessão). Vai só o que é do cliente: sem o CPF, sem quem recebeu, sem observação interna e sem o motivo do desconto.
 */
async function convenioDoCliente(cli) {
  const conv = cli?.convenio;
  if (!conv?.ativo) falhar(404, 'Sua conta não tem convênio com a loja.');
  const tel = soDigitos(cli.telefone);
  const m = await movimentosConvenio(db, tel);
  const { ultimoFechamento, vencido } = situacaoFechamento(m, conv.diaFechamento);
  const nomesFormas = new Map();
  for (const p of m.pagos) if (!nomesFormas.has(p.forma)) nomesFormas.set(p.forma, (await formasPag.porCodigo(p.forma))?.nome || '');
  const limite = Number(conv.limite) || 0;
  return {
    empresa: conv.empresa || '', limite, diaFechamento: conv.diaFechamento || 1, desde: conv.desde || null,
    devido: m.devido, disponivel: limite > 0 ? Math.max(0, arred(limite - m.devido)) : null, ultimoFechamento, vencido,
    compras: m.compras.map((x) => ({ em: x.em, valor: x.valor, descricao: x.descricao, itens: x.itens || [] })),
    pagos: m.pagos.map((p) => ({ em: p.em, valor: p.valor, forma: nomesFormas.get(p.forma) || 'Pagamento', ...(p.desconto ? { desconto: p.desconto } : {}) })),
    creditos: m.creditos.map((k) => ({ em: k.em, num: k.num, valor: k.valor, ...(k.descontoDevolvido ? { descontoDevolvido: k.descontoDevolvido } : {}) })),
  };
}

/**
 * Recebe o pagamento do convênio: baixa o que ele deve e o dinheiro entra no caixa aberto.
 * Pagou menos que o devido: a diferença fica em aberto para o próximo acerto (padrão) ou,
 * com desconto ({ motivo }), a loja dá a diferença de desconto e a conta fica quitada (item 20).
 */
async function receberConvenio(telefone, { valor, forma, recebido, obs, desconto, caixa: noCaixa, chave: chaveRecebida }, por, perfil = '', usuario = null) {
  const tel = soDigitos(telefone);
  /* Lote 3C: o reenvio com a mesma chave devolve o recebimento já gravado (sem receber em dobro) */
  const chave = chaveDoEnvio(chaveRecebida);
  const jaRecebido = async () => {
    if (!chave) return null;
    const { rows: [p] } = await db.query('SELECT * FROM convenio_pagamentos WHERE chave = $1', [chave]);
    if (!p) return null;
    if (p.telefone !== tel) falhar(409, 'Este envio não pertence a este cliente. Atualize a página e tente novamente.');
    exigirEnvioRecente(new Date(p.em).getTime(), `recebimento #${p.id} às ${horaCurta(new Date(p.em).getTime())}`);
    if (cent(Number(p.valor)) !== cent(numero(valor)) || p.forma !== String(forma ?? '')) falhar(409, 'Este recebimento já foi registrado com outro valor ou forma.');
    const { devido } = await movimentosConvenio(db, tel);
    return { id: p.id, em: new Date(p.em).getTime(), devido, desconto: Number(p.desconto) || 0, forma: p.forma, valor: Number(p.valor), ...(p.recebido != null ? { recebido: Number(p.recebido), troco: Number(p.troco) || 0 } : {}), comprovante: 'desligado', repetido: true };
  };
  const repetido = await jaRecebido();
  if (repetido) return repetido;
  let feito;
  try {
    feito = await receberConvenioNovo(tel, { valor, forma, recebido, obs, desconto, noCaixa, chave }, por, perfil, usuario); // usuario: o teto (Etapa 4)
    if (feito.jaGravado) return await jaRecebido(); // revisão: a 2ª tentativa achou a chave depois de travar o cliente
  } catch (err) {
    if (err.code !== '23505' || err.constraint !== 'convenio_pagamentos_chave') throw err;
    const ja = await jaRecebido(); // as duas tentativas ao mesmo tempo: a segunda devolve a primeira
    if (!ja) throw err;
    return ja;
  }
  /* Comprovante no WhatsApp do cliente (depois de gravar: se o WhatsApp falhar, o pagamento continua valendo) */
  const w = await whatsapp.status();
  const vaiEnviar = !whatsapp.SO_CONTA && !!((w.conectado || process.env.WHATSAPP_SIMULAR === '1') && loja.obter().config.whatsapp.modelos.convenio_pago?.ativo);
  if (vaiEnviar) enviarComprovanteConvenio(tel, feito.id).catch((err) => console.error(`WhatsApp (comprovante do convênio ${mascararCelulares(tel)}):`, mascararCelulares(err.message)));
  return { ...feito, comprovante: vaiEnviar ? 'enviando' : 'desligado' };
}
async function receberConvenioNovo(tel, { valor, forma, recebido, obs, desconto, noCaixa, chave }, por, perfil, usuario = null) {
  return db.tx(async (c) => {
    const caixa = await caixaAberto(c, true);
    if (!caixa) falhar(409, CAIXA_FECHADO);
    const { rows: [cli] } = await c.query('SELECT nome, convenio FROM clientes WHERE telefone = $1 FOR UPDATE', [tel]);
    if (!cli?.convenio) falhar(404, 'Esse cliente não tem convênio.');
    /* Revisão (Lote 3C): com o cliente travado, a mesma chave pode ter sido gravada pela tentativa que estava na frente.
       Sem esta conferência, o devido já baixado dava um 400 falso ("não é possível receber um valor maior"). */
    if (chave && (await c.query('SELECT 1 FROM convenio_pagamentos WHERE chave = $1', [chave])).rows[0]) return { jaGravado: true };
    const { devido } = await movimentosConvenio(c, tel);
    const pagamento = await conferirPagamento({ forma, valor, recebido, caixa: noCaixa }, { canal: 'balcao', c });
    /* Convênio com crédito (07/12): sem nada a pagar, nada a receber (a tela nem mostra o botão) */
    if (devido < 0.005) falhar(400, devido < -0.005 ? `O cliente não deve nada: tem ${reaisTexto(-devido)} de crédito a favor, que abate as próximas compras.` : 'O cliente não deve nada neste convênio.');
    if (pagamento.valor > devido + 0.005) falhar(400, `O cliente deve R$ ${devido.toFixed(2).replace('.', ',')}. Não é possível receber um valor maior.`);
    const falta = arred(devido - pagamento.valor);
    let dado = 0, motivo = null;
    if (desconto && falta > 0.005) {
      if (!podeAjustar(usuario || perfil)) falhar(403, SO_ADMIN_AJUSTA); // desconto: pedidos.desconto (Etapa 4)
      conferirTeto(usuario || perfil, devido, pagamento.valor, 'nesta conta'); // o teto em % sobre o que o cliente devia
      motivo = texto(desconto.motivo, 200);
      if (motivo.length < 3) falhar(400, 'Informe o motivo do desconto.');
      dado = falta;
    }
    const { rows: [novo] } = await c.query('INSERT INTO convenio_pagamentos (telefone, valor, forma, por, obs, recebido, troco, desconto, motivo_desconto, chave) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id',
      [tel, pagamento.valor, pagamento.forma, por, texto(obs, 200), pagamento.recebido ?? null, pagamento.troco ?? null, dado || null, motivo, chave]);
    await registrar(c, caixa, { tipo: 'convenio', telefone: tel, ref: `Convênio · ${cli.nome}`, ...pagamento,
      ...(dado ? ajusteDoMovimento({ total: devido, diferenca: arred(-dado), motivo }) : {}), por });
    return { id: novo.id, devido: arred(falta - dado), desconto: dado, ...pagamento };
  });
}

/** Texto do comprovante de um pagamento do convênio (com os valores do banco) */
async function textoComprovanteConvenio(c, tel, id) {
  const { rows: [cli] } = await c.query('SELECT nome, convenio FROM clientes WHERE telefone = $1', [tel]);
  if (!cli?.convenio) falhar(404, 'Esse cliente não tem convênio.');
  const { compras, pagos, creditos } = await movimentosConvenio(c, tel);
  const pagamento = pagos.find((p) => p.id === Number(id));
  if (!pagamento) falhar(404, 'Pagamento não encontrado.');
  /* Ajustes finais (07/12): o "em aberto na hora" é como estava no momento do pagamento. O pedido tirado do convênio
     DEPOIS deste pagamento (estornoConvenio.em) ainda estava na conta: volta para a lista deste comprovante. O tirado
     antes já não estava (e o desconto devolvido nesse estorno, abertoNaHora já conta só se foi antes do pagamento). */
  const { rows: tiradosDepois } = await c.query(
    `SELECT num, status, total, criado_em, dados FROM pedidos WHERE telefone = $1 AND dados->>'pag' = 'convenio' AND status = 'cancelado'
       AND CASE WHEN jsonb_typeof(dados->'estornoConvenio'->'em') = 'number' THEN (dados->'estornoConvenio'->>'em')::numeric END > $2`, [tel, pagamento.em]);
  const naHora = [...compras, ...tiradosDepois.map(compraDoPedido)].sort((a, b) => a.em - b.em);
  const { texto: comprovante } = montarComprovante({ loja: loja.obter().config.marca.nome, nome: cli.nome, empresa: cli.convenio.empresa, compras: naHora, pagos, creditos, pagamento: { ...pagamento, nomeForma: (await formasPag.porCodigo(pagamento.forma))?.nome } });
  return { nome: cli.nome, comprovante };
}

/**
 * Manda o comprovante do pagamento no WhatsApp do cliente. Sozinho ao receber (se o modelo estiver ligado)
 * ou pelo botão do extrato (manda mesmo com o modelo desligado). Um envio por pagamento a cada minuto.
 */
const ultimoComprovante = new Map();
async function enviarComprovanteConvenio(telefone, id, { forcar = false } = {}) {
  if (whatsapp.SO_CONTA) falhar(409, SEM_WHATS_CONVENIO);
  const tel = soDigitos(telefone);
  const chave = `${tel}:${id}`;
  const desde = Date.now() - (ultimoComprovante.get(chave) || 0);
  if (desde < ESPERA_EXTRATO) falhar(429, `O comprovante foi enviado há pouco. Aguarde ${Math.ceil((ESPERA_EXTRATO - desde) / 1000)} segundos para enviar novamente.`);
  ultimoComprovante.set(chave, Date.now());
  try {
    const { nome, comprovante } = await textoComprovanteConvenio(db, tel, id);
    const foi = await whatsapp.enviarModelo('convenio_pago', tel, { nome: String(nome || '').split(' ')[0] || 'Cliente', comprovante }, { forcar });
    if (!foi) { ultimoComprovante.delete(chave); return { ok: false }; }
    await db.query('UPDATE convenio_pagamentos SET comprovante_em = now() WHERE id = $1', [id]);
    return { ok: true };
  } catch (err) {
    ultimoComprovante.delete(chave);
    throw err;
  }
}

/**
 * Tira um pedido do convênio (pedido de teste ou lançado errado): o pedido fica cancelado,
 * sai do que o cliente deve e, se a venda estava no caixa aberto, sai do caixa. Fica registrado.
 * Convênio já pago (decisão do dono, 07/12): o pedido sai do mesmo jeito e o que ele já tinha pago fica de crédito
 * a favor do cliente (o devido fica negativo); as próximas compras abatem. O dinheiro do acerto não se mexe no caixa.
 */
async function estornarConvenio(telefone, { num, motivo }, por) {
  const tel = soDigitos(telefone);
  if (!texto(motivo)) falhar(400, 'Informe o motivo.');
  return db.tx(async (c) => {
    /* Revisão: o turno primeiro, depois o pedido (a ordem de sempre; o contrário podia travar com outra operação) */
    const caixa = await caixaAberto(c, true);
    /* Convênio com crédito (07/12): o cliente travado, como no recebimento (a mesma ordem: turno, cliente), para o crédito
       gravado ser o da conta de agora mesmo com um recebimento ao mesmo tempo */
    await c.query('SELECT 1 FROM clientes WHERE telefone = $1 FOR UPDATE', [tel]);
    const { rows: [p] } = await c.query('SELECT * FROM pedidos WHERE num = $1 FOR UPDATE', [Number(num)]);
    if (!p || p.telefone !== tel || p.dados.pag !== 'convenio') falhar(404, 'Esse pedido não está no convênio deste cliente.');
    if (p.status === 'cancelado') falhar(409, 'Este pedido já foi retirado do convênio.');
    /* Convênio com crédito (decisão do dono, 07/12; antes, o A4 recusava): o crédito gerado é só o que o pedido tirado
       aumenta no "a favor" do cliente. Ex.: pagou 50 de 30 + 20, tira o de 20 → crédito de 20; pagou 40 dos 50 → 10.
       Revisão (C1): o "a favor" nunca passa do dinheiro pago menos as compras que ficam. O desconto do acerto não vira
       crédito: a parte dele que sobraria volta para a conta (descontoDevolvido). Ex.: compras de 30 + 60, pagou 87 e
       ganhou 3 de desconto; tira o de 60 → crédito de 57 (87 − 30) e os 3 de desconto voltam. Só desconto (pagou 0):
       crédito 0. O desconto continua no relatório de descontos: foi dado e registrado na hora do acerto.
       Fica gravado com quem tirou, quando, o motivo e os valores (o extrato mostra). O caixa não muda: nada é devolvido. */
    const m = await movimentosConvenio(c, tel);
    const total = Number(p.total);
    const devidoDepois = arred(m.devido - total);
    const comprasDepois = arred(m.compras.reduce((s, x) => s + x.valor, 0) - total);
    const pagoEmDinheiro = arred(m.pagos.reduce((s, x) => s + x.valor, 0));
    const teto = Math.max(0, arred(pagoEmDinheiro - comprasDepois)); // o maior "a favor" possível
    const descontoDevolvido = Math.max(0, arred(-devidoDepois - teto));
    const credito = Math.max(0, arred(Math.max(0, -arred(devidoDepois + descontoDevolvido)) - Math.max(0, -m.devido)));
    const estorno = { em: Date.now(), por, motivo: texto(motivo, 200), ...(credito > 0.005 ? { credito } : {}),
      ...(descontoDevolvido > 0.005 ? { descontoDevolvido } : {}) };
    const dados = { ...p.dados, statusAntes: p.status, canceladoEm: estorno.em, canceladoPor: por, estornoConvenio: estorno };
    /* Venda da Frente de caixa no convênio (decisão do dono, 06/12): o que saiu do estoque volta, como ao desfazer a venda */
    if (p.dados.origem === 'frente' && p.dados.estoque) {
      const volta = await estoque.devolverPedido(c, { ...p.dados, num: p.num }, por);
      if (volta) dados.estoque = volta;
    }
    await c.query("UPDATE pedidos SET status = 'cancelado', dados = $2, atualizado_em = now() WHERE num = $1", [p.num, dados]);
    /* Turno marcado: a venda está no próprio pedido. Com o turno dela ainda aberto, ela sai da lista do turno
       (fica marcada como estornada, nada é apagado). Turno já fechado: continua no dia em que foi vendida, como no JSON. */
    if (turnoNovo(caixa) && p.dados.pagamentoConvenio?.turno === String(caixa.id)) {
      await c.query("UPDATE pedidos SET dados = jsonb_set(dados, '{pagamentoConvenio,estornado}', $2::jsonb) WHERE num = $1",
        [p.num, { em: Date.now(), por, motivo: texto(motivo, 200) }]);
    } else if (caixa && usaJson(caixa)) {
      const i = caixa.dados.movimentos.findIndex((m) => m.pedido === p.num && m.forma === 'convenio');
      if (i >= 0) {
        const [m] = caixa.dados.movimentos.splice(i, 1);
        (caixa.dados.estornos ||= []).push({ ...m, estornadoEm: Date.now(), estornadoPor: por, motivo: texto(motivo, 200) });
        await c.query('UPDATE caixas SET dados = $2 WHERE id = $1', [caixa.id, caixa.dados]);
      }
    }
    return { num: p.num, credito: estorno.credito || 0, descontoDevolvidoAgora: estorno.descontoDevolvido || 0, ...(await movimentosConvenio(c, tel)) };
  });
}

/** Manda o extrato para o cliente no WhatsApp da loja */
/* Evita mandar o mesmo extrato várias vezes seguidas (duplo clique, dois aparelhos): o WhatsApp pode bloquear por spam */
const ultimoExtrato = new Map();
const ESPERA_EXTRATO = 60 * 1000;
/* 11/12 (decisão do Miguel): o convênio não vai mais pelo WhatsApp; o cliente vê o que deve no perfil dele */
const SEM_WHATS_CONVENIO = 'O convênio não é mais enviado pelo WhatsApp. Imprima o extrato ou mostre ao cliente.';
async function enviarExtratoConvenio(telefone, textoExtrato) {
  if (whatsapp.SO_CONTA) falhar(409, SEM_WHATS_CONVENIO);
  const tel = soDigitos(telefone);
  if (!texto(textoExtrato, 4000)) falhar(400, 'O extrato está vazio.');
  const desde = Date.now() - (ultimoExtrato.get(tel) || 0);
  if (desde < ESPERA_EXTRATO) falhar(429, `O extrato foi enviado para este cliente há pouco. Aguarde ${Math.ceil((ESPERA_EXTRATO - desde) / 1000)} segundos para enviar novamente.`);
  ultimoExtrato.set(tel, Date.now());
  try {
    await whatsapp.enviarTexto(tel, String(textoExtrato).slice(0, 4000), { registro: { tipo: 'extrato', titulo: 'Extrato do convênio' } });
  } catch (err) {
    ultimoExtrato.delete(tel); // não foi: pode tentar de novo na hora
    throw err;
  }
}

module.exports = {
  fechamentoCompleto, listarFechamentos, pagamentosDoDia,
  definirConvenio, listarConvenios, extratoConvenio, convenioDoCliente, receberConvenio, enviarExtratoConvenio, estornarConvenio, enviarComprovanteConvenio, textoComprovanteConvenio,
  mesaTexto, pedidoDaLinha, comandaDaLinha, comandaDaEquipe, pedidoParaImpressao,
  abrirCaixas, fecharUmCaixa, juntarCaixa, vendaRapida, desfazerVendaRapida, corrigirMovimento, redividirComanda,
  venderNaFrente, desfazerVendaFrente, opcoesDesfazerFrente, reservarRecebimento, liberarRecebimento, acrescentarNaConta, acrescentarNaRetirada, tirarAcrescimoRetirada, receberJuntas, dividirPartes,
  criarPedido, envioJaGravado, rodadaJaGravada, editarPedido, mesclarPedidos, avancarPedido, ajustarPedido, pagarPedido, aCobrar, aReceber, valorAdiantado, cancelarPedido, opcoesDevolucao, sairParaEntrega, concluirEntrega,
  lancarNaComanda, entrarNaComanda, liberarParaEquipe, trocarPalavra, statusRodada, pedirConta, fecharComanda, receberParte, pagarParteMesa, dividirItemComanda, servicoNaComanda, tirarItemComanda, cancelarRodada, cancelarComanda,
  buscarCliente, salvarCliente, removerEnderecoCliente, bloquearCliente, desbloquearCliente, excluirCliente, criarClientePelaLoja, entrarCliente, clienteParaTela, trocarNomeCliente, pedirCodigoTroca, confirmarTrocaTelefone, conferirCelular, pedirCodigoSenha, pedirCodigoCadastro, definirSenhaComCodigo,
};
