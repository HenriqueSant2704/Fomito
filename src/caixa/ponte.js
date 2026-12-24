// Ponte entre a loja (pedidos, mesas, venda rápida, convênio) e o caixa novo.
//
// O "caixa do dia" de antes (tabela caixas) continua sendo o TURNO (o dia da loja): abre sozinho quando
// o primeiro caixa abre, termina quando o último fecha, trava os pedidos sem nenhum caixa aberto, junta o
// dia de ontem e guarda o registro das vendas (Concluídos, página do dia). O DINHEIRO mora no caixa novo.
//
// CAIXAS DO RESTAURANTE (01/12): quem recebe ESCOLHE o caixa (m.caixa). Sem escolha, vale a regra de
// compartilhado/js/caixas-receber.js (o caixa da pessoa; senão um sem dono; senão o primeiro aberto que
// aceita a forma). Convênio não entra em caixa nenhum (é a receber; entra quando o cliente paga).
// Categoria pela origem: entrega = Vendas delivery (a taxa de entrega à parte, "Taxa de entrega recebida"),
// mesa = Vendas no salão, balcão/retirada = Vendas balcão, venda rápida = Revenda, convênio pago = Recebimento de convênio.
// Desconto ou valor a mais (item 20): o movimento entra com o valor cobrado de verdade; o desconto fica nos detalhes.
//
// Cada pagamento do turno tem uma chave (cx<turno>:<pagamento>:<versão>): rodar de novo não lança duas vezes.
// Correção = cancela o movimento e lança o certo, ligados por "substitui".
// Abrir e fechar: CADA caixa abre e fecha sozinho (abrirSessao / fecharSessao), com a contagem dele.
const db = require('../db');
const { falhar, texto } = require('../util');
const { dia: diaHoje } = require('./dinheiro');
const mov = require('./movimentos');
const sessoes = require('./sessoes');
const categorias = require('./categorias');
const { repassar } = require('./repasses');
const contasCaixa = require('../../public/compartilhado/js/contas-caixa.js');
const receber = require('../../public/compartilhado/js/caixas-receber.js');
const formas = require('../formas'); // Etapa 5 · lote 2: a lista de caixas e o caixa padrão de cada forma vêm do cadastro
const taxas = require('./taxas'); // Etapa 5 · lote 3: a taxa da forma (fotografia e a saída "Taxa da maquininha")

const cent = (v) => Math.round(Number(v || 0) * 100);
const CATEGORIA_DO_TIPO = { entrega: 'venda_delivery', comanda: 'venda_salao', balcao: 'venda_balcao', rapida: 'revenda', convenio: 'convenio' };
const PAPEL_DA_FORMA = { pix: 'banco', credito: 'maquininha', debito: 'maquininha' };
const NOME_TIPO = { motoboy: 'motoboy', garcom: 'garçom' };

/* ---------- Caixas ---------- */

async function contaPorPapel(c, papel) {
  const { rows: [k] } = await c.query('SELECT id FROM caixa_contas WHERE papel = $1', [papel]);
  if (!k) falhar(500, `O caixa do sistema "${papel}" não existe.`);
  return mov.travarCaixa(c, k.id);
}

/** A bolsa (caixa) de um motoboy ou garçom. criar: cria se ainda não existe. Volta travada. */
async function bolsa(c, tipo, nome, { criar = true } = {}) {
  const pessoa = texto(nome, 60);
  if (!pessoa) falhar(400, 'Informe de quem é a bolsa.');
  const t = tipo === 'garcom' ? 'garcom' : 'motoboy';
  const achar = async () => (await c.query("SELECT id FROM caixa_contas WHERE papel = 'bolsa' AND pessoa_tipo = $1 AND lower(pessoa) = lower($2)", [t, pessoa])).rows[0];
  let k = await achar();
  if (!k && criar) {
    for (const nomeConta of [`Bolsa · ${pessoa}`, `Bolsa · ${pessoa} (${NOME_TIPO[t]})`]) {
      ({ rows: [k] } = await c.query(
        `INSERT INTO caixa_contas (nome, tipo, controla_sessao, permite_negativo, atendente, papel, pessoa, pessoa_tipo, ordem)
         VALUES ($1, 'entregador', true, false, true, 'bolsa', $2, $3, 50) ON CONFLICT DO NOTHING RETURNING id`, [nomeConta, pessoa, t]));
      if (k) break;
      k = await achar(); // outro aparelho criou a mesma bolsa agora
      if (k) break;
    }
  }
  return k ? mov.travarCaixa(c, k.id) : null;
}

/** Garante a sessão aberta de um caixa que abre e fecha (a bolsa reabre sozinha se recebeu depois de conferida) */
async function garantirSessao(c, conta, { dia, por, em = null, livre = false }) {
  const s = await sessoes.aberta(c, conta.id);
  if (s) return s;
  /* Reabre "contando" só o DINHEIRO: a abertura compara com o dinheiro do caixa. O saldo total também tem cartão e Pix,
     e num caixa que recebe tudo (ex.: bolsa do motoboy) isso virava uma diferença falsa e a correção falhava. */
  return sessoes.abrir(c, conta, { contado: await mov.saldoDinheiro(c, conta.id), por: por || 'Sistema', dia, dados: { reaberta: true, troco: 0 }, em, livre });
}

/** Dia do caixa (dia da loja) do turno */
const diaDoTurno = (turno) => turno?.dados?.dia || turno?.dados?.dias?.[turno.dados.dias.length - 1] || diaHoje();

/* ---------- Pagamentos → movimentos ---------- */

async function jaLancado(c, chave) {
  const { rows } = await c.query('SELECT id FROM caixa_movimentos WHERE chave = ANY($1::text[]) LIMIT 1', [[chave, `${chave}:taxa`, `${chave}:s`, `${chave}:maq`, `${chave}:serv`]]);
  return rows.length > 0;
}

/**
 * Próxima versão de um pagamento do turno, contada no banco: a maior versão já lançada + 1 (0 se nunca foi lançado).
 * Antes vinha de m.correcoes.length (o JSON do caixa antigo), que some na fase C. A maior + 1, e não a contagem,
 * porque um pagamento pode nascer já na versão 1 (parte nova da redivisão) e a contagem repetiria a chave.
 */
async function proximaVersao(c, turnoId, ref) {
  const prefixo = `cx${turnoId}:${ref}:`;
  const { rows: [x] } = await c.query(`
    SELECT COALESCE(max(split_part(chave, ':', 3)::int) + 1, 0) AS v FROM caixa_movimentos
    WHERE detalhes ? 'ref' AND detalhes->>'turno' = $1 AND detalhes->>'ref' = $2
      AND left(chave, length($3)) = $3 AND split_part(chave, ':', 3) ~ '^[0-9]+$'`, [String(turnoId), String(ref), prefixo]);
  return Number(x.v);
}

/**
 * Lança no caixa novo um pagamento do turno (o mesmo objeto que vai para caixas.dados.movimentos).
 *   turno: { id, dados } (a linha da tabela caixas)
 *   migrar: { historico } → o que não é dinheiro físico (e a sangria) vai para o caixa "Histórico do caixa antigo"
 *   corrigindo: chamado pela correção (corrigir): a versão vem do banco e a troca de caixa entra no registro da correção
 */
async function espelhar(c, turno, m, { migrar = null, substitui = null, corrigindo = false } = {}) {
  const versao = corrigindo ? await proximaVersao(c, turno.id, m.id) : (m.correcoes || []).length;
  const chave = `cx${turno.id}:${m.id}:${versao}`;
  if (await jaLancado(c, chave)) {
    /* Turno marcado (fase C): o caixa novo é a única fonte. Um pagamento novo cuja chave já existe é um id repetido
       (dois servidores no mesmo milissegundo): recusa com erro para a pessoa tentar de novo, em vez de sumir sem aviso. */
    if (!migrar && !corrigindo && versao === 0 && turno.dados?.contabilidade === 'nova') {
      falhar(409, 'Não foi possível registrar o pagamento agora. Tente novamente.');
    }
    return [];
  }
  const data = diaDoTurno(turno);
  const livre = !!migrar;

  if (m.tipo === 'sangria' || m.tipo === 'suprimento') {
    const gaveta = await contaPorPapel(c, 'gaveta');
    await garantirSessao(c, gaveta, { dia: data, por: m.por, em: m.hora, livre });
    const outro = migrar ? await mov.travarCaixa(c, migrar.historico) : m.conta ? await mov.travarCaixa(c, m.conta) : await contaPorPapel(c, 'cofre');
    const [o, d] = m.tipo === 'sangria' ? [gaveta, outro] : [outro, gaveta];
    const r = await repassar(c, { origem: o.id, destino: d.id, valor: cent(m.valor), data, descricao: m.ref, por: m.por, chave, criadoEm: m.hora, livre, detalhes: { ref: m.id, turno: String(turno.id), tipo: m.tipo } }, { [o.id]: o, [d.id]: d });
    return [r.saida, r.entrada];
  }

  const codigo = CATEGORIA_DO_TIPO[m.tipo];
  if (!codigo || m.forma === 'convenio' || !(Number(m.valor) > 0)) return [];

  /* Em qual caixa entra: o escolhido por quem recebeu (ou o padrão). A migração segue a regra antiga. */
  const ultima = migrar ? null : (m.correcoes || [])[(m.correcoes || []).length - 1] || null;
  /* Caixa de antes da correção: corrigirMovimento só anota em "antes" quando pediu outro caixa; senão é o de m */
  const caixaAntes = ultima?.antes && 'caixa' in ultima.antes ? ultima.antes.caixa : (m.caixa ?? null);
  let conta;
  if (migrar) {
    if (m.forma === 'dinheiro') {
      const d = contasCaixa.VENDAS.includes(m.tipo) ? contasCaixa.destino(turno.dados, m) : null;
      conta = d ? await bolsa(c, d.tipo, d.nome) : await contaPorPapel(c, 'gaveta');
    } else if (PAPEL_DA_FORMA[m.forma]) conta = await mov.travarCaixa(c, migrar.historico);
    else return [];
    if (conta.controla_sessao) await garantirSessao(c, conta, { dia: data, por: m.por, em: m.hora, livre });
  } else {
    /* Forma que não entra em caixa (convênio; vale e app desligados): nada a lançar. Etapa 5 · lote 2: pelo cadastro.
       Lote 3b (revisão do lote 2): RELANÇAMENTO (correção, redivisão, versão > 0) de uma venda que já entrou: basta a forma
       existir no cadastro e não ser convênio, mesmo desligada depois (senão a correção cancelava e o dinheiro sumia). */
    const relancando = corrigindo || !!substitui || versao > 0 || (m.correcoes || []).length > 0;
    const fCad = await formas.porCodigo(m.forma, { c });
    const entra = relancando ? !!fCad && fCad.tipo !== 'convenio' : formas.recebivel(fCad);
    if (!receber.grupo(m.forma) && !entra) return [];
    conta = await destinoDoPagamento(c, m, { dia: data, corrigindo: corrigindo || !!substitui || versao > 0 });
    m.caixa = conta.id;
    m.caixaNome = conta.nome;
  }

  /* Entrega: a taxa de entrega entra à parte. Com desconto, o desconto sai primeiro do lanche. */
  const total = cent(m.valor);
  let taxa = 0;
  /* Entrega recebida em partes (17/12): cada parte traz a sua fatia da taxa (taxaParte, reais), para a taxa não ser contada
     uma vez em cada forma. A fatia fica nos detalhes e volta na correção (pagamentos.remontarUm). */
  if (m.tipo === 'entrega' && m.taxaParte != null) taxa = Math.min(total, Math.max(0, cent(m.taxaParte)));
  else if (m.tipo === 'entrega' && m.pedido) {
    const { rows: [p] } = await c.query("SELECT dados->>'taxa' AS taxa FROM pedidos WHERE num = $1", [Number(m.pedido)]);
    taxa = Math.min(total, Math.max(0, cent(p?.taxa)));
  }
  /* Fase C (P1): o caixa novo guarda tudo o que o pagamento do caixa antigo tem, para remontá-lo sem o JSON
     (src/caixa/pagamentos.js): tipo, hora, recebido e troco, cliente, estoque da venda rápida e a correção que fez esta versão */
  let correcao = ultima;
  /* A troca de caixa da correção: o mesmo que corrigirMovimento anota em "depois" (só se mudou de caixa) */
  if (corrigindo && correcao && (m.caixa ?? null) !== caixaAntes) correcao = { ...correcao, depois: { ...correcao.depois, caixa: m.caixa ?? null, caixaNome: m.caixaNome || null } };
  /* antecipado (junção com a main, 02/12): pedido pago antes da entrega ou da retirada, recebido pela loja e não pelo motoboy
     frente (Etapa 3): venda direta da Frente de caixa (pedido já concluído); Movimentações oferece "Desfazer venda" */
  const detalhes = { ref: m.id, turno: String(turno.id), tipo: m.tipo, ...(m.hora ? { hora: m.hora } : {}), ...(m.antecipado ? { antecipado: true } : {}),
    ...(m.frente ? { frente: true } : {}),
    ...(m.ajuste ? { ajuste: m.ajuste } : {}), ...(m.divisao != null ? { divisao: m.divisao } : {}),
    ...(m.telefone ? { telefone: m.telefone } : {}), ...(m.cliente ? { cliente: m.cliente } : {}), ...(m.descricao ? { itens: m.descricao } : {}),
    ...(m.recebido != null ? { recebido: m.recebido } : {}), ...(m.troco != null ? { troco: m.troco } : {}), ...(m.taxaParte != null ? { taxaParte: m.taxaParte } : {}),
    ...(m.estoque?.length ? { estoque: m.estoque } : {}), ...(correcao ? { correcao } : {}) };
  const base = { direcao: 'entrada', origem: 'venda', data, forma: m.forma, descricao: m.ref || '', pedido: m.pedido ?? null, comanda: m.comanda ?? null,
    detalhes, criadoEm: m.hora || null, substitui };
  /* Etapa 5 · lote 3: a fotografia da taxa da forma vai no PRIMEIRO lançamento do pagamento (a migração não tem taxa) */
  const foto = migrar ? null : await taxas.fotografia(c, { turno, m, versao, total });
  /* Etapa 5 · lote 4: a previsão do recebimento vai em TODAS as linhas da venda (o "A receber" soma o valor de cada uma) */
  /* Lote 9b: o prazo conta da data REAL da venda (a hora do pagamento no fuso da loja), não do dia do turno */
  const receb = migrar ? null : await taxas.recebimento(c, { turno, m, versao, data: m.hora ? diaHoje(new Date(m.hora)) : data });
  const comReceb = (d) => (receb ? { ...d, recebimento: receb } : d);
  const comFoto = (d) => comReceb(foto ? { ...d, taxa: foto } : d);
  const feitos = [];
  /* Etapa 5 · lote 6: o serviço da mesa (m.servico, reais) entra numa linha à parte (:serv, categoria taxa_servico),
     com a divisão por garçom (m.servicoPor = os pesos de quem lançou). O consumo fica na linha principal. */
  const serv = migrar ? 0 : Math.min(total - taxa, Math.max(0, cent(m.servico)));
  if (total - taxa - serv > 0) feitos.push(await mov.gravar(c, conta, { ...base, detalhes: comFoto(detalhes), valor: total - taxa - serv, categoria: await categorias.porCodigo(c, codigo), chave }, m.por, { livre }));
  if (taxa > 0) feitos.push(await mov.gravar(c, conta, { ...base, detalhes: feitos.length ? comReceb(detalhes) : comFoto(detalhes), valor: taxa, categoria: await categorias.porCodigo(c, 'taxa_entrega'), descricao: `Taxa de entrega · ${m.ref || ''}`, chave: `${chave}:taxa`, substitui: feitos.length ? null : substitui }, m.por, { livre }));
  if (serv > 0) {
    const servico = { ...(m.servicoBp != null ? { bp: m.servicoBp } : {}), pesos: m.servicoPor || [], partes: require('../servico').partes(serv, m.servicoPor) };
    feitos.push(await mov.gravar(c, conta, { ...base, detalhes: { ...(feitos.length ? comReceb(detalhes) : comFoto(detalhes)), servico }, valor: serv,
      categoria: await categorias.porCodigo(c, 'taxa_servico'), descricao: `Serviço · ${m.ref || ''}`, chave: `${chave}:serv`, substitui: feitos.length ? null : substitui }, m.por, { livre }));
  }
  /* Modo "lançar": a saída "Taxa da maquininha" no mesmo caixa, forma, sessão e data (chave :maq) */
  if (feitos.length) await taxas.lancarSaida(c, conta, { foto, venda: feitos[0], m, turno, chave, data, por: m.por });
  /* Venda rápida desfeita (na migração): entra e já sai cancelada, como foi */
  if (m.desfeita) for (const f of feitos) await mov.estornar(c, conta, f, { por: m.desfeita.por, motivo: m.desfeita.motivo || 'Venda rápida desfeita', livre: true, tipo: m.desfeita.estorno ? 'estorno' : 'desfeita' });
  return feitos;
}

/**
 * Cancela o que um pagamento do turno lançou no caixa novo (correção, venda rápida desfeita, redivisão, estorno).
 * tipo: correcao (vem outra versão no lugar) | desfeita (venda rápida desfeita) | estorno (pedido pago e cancelado)
 *       | juntada (a conta em partes foi paga numa forma só: o valor passou para outro pagamento da mesma venda).
 * Devolve os movimentos cancelados (o primeiro vira o "substitui" do lançamento certo).
 */
async function cancelarEspelho(c, turno, mId, { motivo, por, tipo = 'correcao' }) {
  const { rows } = await c.query(
    `SELECT ${'id, caixa, direcao, valor, origem, repasse, sessao, data::text AS data, status'} FROM caixa_movimentos
     WHERE detalhes->>'turno' = $1 AND detalhes->>'ref' = $2 AND status = 'ativo' ORDER BY id`, [String(turno.id), String(mId)]);
  const feitos = [];
  for (const r of [...new Set(rows.map((x) => x.repasse).filter(Boolean))]) {
    await c.query("UPDATE caixa_repasses SET status = 'cancelado' WHERE id = $1", [r]);
  }
  for (const x of rows) {
    const conta = await mov.travarCaixa(c, x.caixa);
    /* Bolsa já conferida: reabre para a diferença aparecer na próxima conferência */
    if (conta.controla_sessao) await garantirSessao(c, conta, { dia: diaDoTurno(turno), por });
    await mov.estornar(c, conta, { ...x, id: Number(x.id), valor: Number(x.valor) }, { por, motivo: texto(motivo, 200) || 'Correção', livre: true, tipo });
    feitos.push(Number(x.id));
  }
  return feitos;
}

/** Correção de um pagamento: cancela o lançamento antigo e lança o certo, ligados */
async function corrigir(c, turno, m, { motivo, por }) {
  const cancelados = await cancelarEspelho(c, turno, m.id, { motivo, por, tipo: 'correcao' });
  return espelhar(c, turno, m, { substitui: cancelados[0] || null, corrigindo: true });
}

/* ---------- Em qual caixa entra um recebimento ---------- */

const NOME_GRUPO = receber.NOMES;

/** Caixas que podem receber agora: ativos, que aceitam alguma forma e (os que abrem e fecham) abertos.
    Etapa 5 · lote 2: cada um com as formas do cadastro que entram nele (formas) e as de que ele é o padrão (padraoDas);
    compartilhado/js/caixas-receber.js escolhe por elas (no servidor e nas telas). */
async function caixasParaReceber(c = db) {
  const doCadastro = await formas.formasDosCaixas(c === db ? {} : { c });
  const { rows } = await c.query(`
    SELECT k.id, k.nome, k.recebe, k.usuarios, k.controla_sessao FROM caixa_contas k
    LEFT JOIN caixa_sessoes s ON s.caixa = k.id AND s.aberta
    WHERE k.ativo AND (cardinality(k.recebe) > 0 OR k.id = ANY($1::int[])) AND (NOT k.controla_sessao OR s.id IS NOT NULL)
    ORDER BY k.ordem, k.nome`, [[...doCadastro.keys()]]);
  return rows.map((k) => ({
    id: k.id, nome: k.nome, recebe: k.recebe, usuarios: k.usuarios, abreEFecha: k.controla_sessao,
    formas: doCadastro.get(k.id)?.formas || [], padraoDas: doCadastro.get(k.id)?.padraoDas || [],
  }));
}

/**
 * O caixa (travado) onde entra o pagamento m: o escolhido (m.caixa) ou o padrão da pessoa (m.por).
 * corrigindo: correção de um pagamento já lançado. Se o caixa dele já fechou, ele reabre sozinho
 * para a diferença aparecer no próximo fechamento (o dinheiro nunca fica fora da conta).
 */
async function destinoDoPagamento(c, m, { dia, corrigindo = false } = {}) {
  const g = receber.grupo(m.forma);
  /* Etapa 5 · lote 2: a forma no cadastro (lista de caixas e caixa padrão). Os nomes das mensagens continuam os do grupo. */
  const f = await formas.porCodigo(m.forma, { c });
  /* Lote 3b: forma no cadastro → o nome dela ("Maquininha Stone não recebe Crédito Stone"); fora dele, o do grupo */
  const nome = f?.nome || NOME_GRUPO[g] || m.forma;
  let id = m.caixa ? Number(m.caixa) : null;
  if (id) {
    const { rows: [k] } = await c.query('SELECT id, nome, ativo, recebe FROM caixa_contas WHERE id = $1', [id]);
    if (!k) falhar(400, 'Esse caixa não existe mais. Escolha outro caixa.');
    if (!k.ativo) falhar(409, `O caixa ${k.nome} foi desativado. Escolha outro caixa.`);
    if (!(f ? f.caixas.includes(k.id) : (k.recebe || []).includes(g))) falhar(400, `${k.nome} não recebe ${nome}. Escolha outro caixa.`);
  } else {
    const k = receber.padrao(await caixasParaReceber(c), m.forma, m.por);
    if (k) id = k.id;
    else if (corrigindo) {
      const { rows: [x] } = f
        ? await c.query('SELECT id FROM caixa_contas WHERE ativo AND id = ANY($1::int[]) ORDER BY ordem, nome LIMIT 1', [f.caixas])
        : await c.query('SELECT id FROM caixa_contas WHERE ativo AND $1 = ANY(recebe) ORDER BY ordem, nome LIMIT 1', [g]);
      id = x?.id || null;
    }
    if (!id) falhar(409, `Nenhum caixa aberto recebe ${nome}. Abra um caixa no painel (Caixa › Caixas) ou marque em Configurações › Pagamentos qual caixa recebe ${nome} (peça ao administrador).`);
  }
  const conta = await mov.travarCaixa(c, id);
  if (conta.controla_sessao && !(await sessoes.aberta(c, conta.id))) {
    if (!corrigindo) falhar(409, `${conta.nome} está fechado. Escolha outro caixa ou solicite a abertura no painel.`);
    await garantirSessao(c, conta, { dia, por: m.por });
  }
  return conta;
}

/* ---------- Abrir e fechar UM caixa ---------- */

/** Caixas que abrem e fecham e estão abertos agora (ids) */
async function sessoesAbertas(c) {
  const { rows } = await c.query('SELECT s.caixa FROM caixa_sessoes s WHERE s.aberta ORDER BY s.caixa');
  return rows.map((x) => x.caixa);
}

/** Confere o outro caixa de um repasse: ativo e, se abre e fecha, aberto */
async function outroCaixa(c, id, conta, papel) {
  const k = await mov.travarCaixa(c, id);
  if (k.id === conta.id) falhar(400, `Escolha outro caixa ${papel === 'origem' ? 'de onde sai o troco' : 'como destino do repasse'}.`);
  if (!k.ativo) falhar(409, `O caixa ${k.nome} está desativado.`);
  if (k.controla_sessao && !(await sessoes.aberta(c, k.id))) falhar(409, `${k.nome} está fechado. Abra ele antes${papel === 'origem' ? ' de tirar o troco dele' : ''}.`);
  return k;
}

/**
 * Abre a sessão de um caixa (já travado): contado (centavos) e motivo se não bater.
 * troco: { de, valor } = troco que vem de outro caixa na hora (ex.: do Cofre). É repasse: sai de um e entra no outro.
 */
async function abrirSessao(c, conta, { contado, motivo, por, dia, turno, troco = null }) {
  if (!conta.ativo) falhar(409, `O caixa ${conta.nome} está desativado.`);
  const s = await sessoes.abrir(c, conta, { contado, motivo, por, dia, dados: { turno } });
  if (troco && troco.valor > 0) {
    if (!troco.de) falhar(400, `Escolha de qual caixa sai o troco de ${conta.nome}.`);
    const de = await outroCaixa(c, troco.de, conta, 'origem');
    await repassar(c, { origem: de.id, destino: conta.id, valor: troco.valor, data: dia, descricao: `Troco para ${conta.nome} (vindo de ${de.nome})`, por }, { [de.id]: de, [conta.id]: conta });
    await sessoes.atualizarDados(c, conta.id, { troco: { de: de.id, deNome: de.nome, valor: troco.valor } });
  }
  return s;
}

/** O que não é dinheiro num caixa (cartão, Pix, vales, app): o que vai para a conta no fechamento, por forma.
    Etapa 5 · lote 2: as formas do cadastro (ex.: "Crédito Stone"). Lote 3b (revisão do lote 2 e plano, item 3):
    vales e app também vão (a gaveta não acumula), e o valor é o LÍQUIDO de cada grupo: uma forma negativa (ex.: uma
    saída no crédito) desconta das positivas do mesmo grupo, que levam até o seu saldo, na ordem em que entraram.
    Assim a saída nunca passa do que o grupo tem (antes, "Crédito Stone" + 100 e crédito − 40 davam 409). */
async function outrosDoCaixa(c, caixa) {
  const { rows } = await c.query(`SELECT m.forma, ${mov.SQL_GRUPO} AS grupo, sum(CASE WHEN m.direcao = 'entrada' THEN m.valor ELSE -m.valor END) AS s
    FROM caixa_movimentos m WHERE m.caixa = $1 AND m.status = 'ativo' AND m.forma IS NOT NULL
    GROUP BY 1, 2 ORDER BY min(m.id)`, [caixa]);
  const naoDinheiro = rows.filter((x) => ['cartao', 'pix', 'outros'].includes(x.grupo)).map((x) => ({ forma: x.forma, grupo: x.grupo, s: Number(x.s) }));
  const resta = {};
  for (const x of naoDinheiro) resta[x.grupo] = (resta[x.grupo] || 0) + x.s;
  const r = {};
  for (const x of naoDinheiro) {
    if (!(x.s > 0) || !(resta[x.grupo] > 0)) continue;
    const leva = Math.min(x.s, resta[x.grupo]);
    r[x.forma] = leva;
    resta[x.grupo] -= leva;
  }
  return r;
}

/**
 * Fecha a sessão de um caixa (já travado). contado = o DINHEIRO contado (centavos); motivo se não bater.
 * Depois de contar, com a sessão ainda aberta:
 *   levar: { destino, valor } → dinheiro que vai para outro caixa (ex.: o Cofre), com origem e destino.
 *   outrosPara: id → o cartão e o Pix que estão no caixa vão para esse caixa (ex.: a conta do banco).
 */
async function fecharSessao(c, conta, { contado, motivo, por, extra = {}, levar = null, outrosPara = null }) {
  const s0 = await sessoes.aberta(c, conta.id);
  if (!s0) falhar(409, `${conta.nome} já está fechado.`);
  return sessoes.fechar(c, conta, {
    contado, motivo, por, extra,
    antesDeFechar: async (s) => {
      const feito = {};
      if (levar && levar.valor > 0) {
        if (!levar.destino) falhar(400, 'Escolha o caixa de destino do repasse.');
        if (levar.valor > contado) falhar(400, `O repasse não pode ser maior que o saldo de ${conta.nome}.`);
        const para = await outroCaixa(c, levar.destino, conta, 'destino');
        await repassar(c, { origem: conta.id, destino: para.id, valor: levar.valor, data: s.dados.dia, descricao: `${conta.nome} → ${para.nome} no fechamento`, por }, { [conta.id]: conta, [para.id]: para });
        Object.assign(feito, { levouCofre: levar.valor, levouPara: para.id, levouParaNome: para.nome, ficou: contado - levar.valor });
      }
      if (outrosPara) {
        const para = await outroCaixa(c, outrosPara, conta, 'destino');
        const saldos = await outrosDoCaixa(c, conta.id);
        const nomes = await formas.nomes({ c }); // Etapa 5 · lote 2: formas novas pelo nome do cadastro
        for (const [forma, valor] of Object.entries(saldos)) {
          const nomeForma = { pix: 'Pix', credito: 'Crédito', debito: 'Débito' }[forma] || nomes[forma] || forma;
          await repassar(c, { origem: conta.id, destino: para.id, valor, data: s.dados.dia, forma, descricao: `${nomeForma} de ${conta.nome} → ${para.nome} no fechamento`, por }, { [conta.id]: conta, [para.id]: para });
        }
        if (Object.keys(saldos).length) Object.assign(feito, { outrosPara: para.id, outrosParaNome: para.nome, outros: saldos });
      }
      return feito;
    },
  });
}

/* ---------- Resumo para as telas ---------- */

const ultimaSessao = (u) => (u ? {
  id: u.id, em: new Date(u.fechada_em).getTime(), por: u.fechada_por, contado: Number(u.contado), esperado: Number(u.esperado), diferenca: Number(u.diferenca),
  motivo: u.dados?.motivo || '', levou: Number(u.dados?.levouCofre || 0), levouPara: u.dados?.levouParaNome || null, sozinha: !!u.dados?.sozinha,
} : null);

/**
 * O Caixa do dia: cada caixa ativo (o atendente vê só os dele) com o saldo (e por forma), se está aberto,
 * a sessão (abriu com, entrou, saiu, deveria ter, cartão e Pix), o último fechamento e as entradas e saídas do dia (hoje).
 * Mais o Pix e o cartão do dia. dias: os dias do turno aberto (ou o de hoje).
 * (As "últimas movimentações" saíram na Etapa 1: a página Caixas não as mostra mais.)
 */
async function resumoDoDia(c = db, { dias = [diaHoje()], atendente = false } = {}) {
  const { rows: ks } = await c.query(`
    SELECT k.*, s.id AS sessao, s.aberta_em, s.aberta_por, s.dados AS sdados,
      (SELECT row_to_json(f) FROM (SELECT x.id, x.fechada_em, x.fechada_por, x.contado, x.esperado, x.diferenca, x.dados FROM caixa_sessoes x
        WHERE x.caixa = k.id AND NOT x.aberta ORDER BY x.fechada_em DESC LIMIT 1) f) AS ultima
    FROM caixa_contas k LEFT JOIN caixa_sessoes s ON s.caixa = k.id AND s.aberta
    WHERE k.ativo AND k.papel IS DISTINCT FROM 'historico' ${atendente ? 'AND k.atendente' : ''} ORDER BY k.ordem, k.nome`);
  /* Velocidade (07/12): as consultas abaixo não dependem uma da outra e, no pool (c = db), vão ao banco juntas (antes,
     uma por vez: cada ida ao Neon custa dezenas de milissegundos e este resumo vai em todo /estado do painel).
     Revisão (07/12): numa transação (c ≠ db) vão uma de cada vez, como em vendas.carregar. Mandar várias consultas
     juntas no mesmo client é obsoleto no pg 8 (aviso de depreciação) e deixa de funcionar no pg 9. */
  const juntas = c === db;
  const ler = (fns) => (juntas ? Promise.all(fns.map((fn) => fn())) : fns.reduce(async (acc, fn) => [...(await acc), await fn()], []));
  const ids = ks.map((k) => k.id);
  const [porForma, aReceber, { rows: doDia }, totaisDaSessao, { rows: [f] }] = await ler([
    () => mov.saldosPorForma(c, ids),
    /* Etapa 5 · lote 4: "A receber R$ X · próximo R$ Y em dd/mm" na linha do caixa (só leitura) */
    () => require('./receber').listar(c, { caixas: ids, guardar: true }).then((r) => r.porCaixa), // lote 9b: o mesmo "hoje" do relatório (o dia do calendário)
    /* Entradas e saídas do dia de cada caixa, em todas as formas (página Caixas: resumo dos que ficam sempre abertos).
       Só leitura: não entra em saldo nem em sessão. */
    () => c.query(`
    SELECT m.caixa, COALESCE(sum(m.valor) FILTER (WHERE m.direcao = 'entrada'), 0) AS entradas, COALESCE(sum(m.valor) FILTER (WHERE m.direcao = 'saida'), 0) AS saidas
    FROM caixa_movimentos m WHERE m.caixa = ANY($1::int[]) AND m.status = 'ativo' AND m.data = ANY($2::date[]) GROUP BY m.caixa`, [ids, dias]),
    () => ler(ks.map((k) => () => (k.sessao ? sessoes.totais(c, k.sessao) : null))),
    () => c.query(`
    SELECT COALESCE(sum(m.valor) FILTER (WHERE ${mov.SQL_GRUPO} = 'pix'), 0) AS pix, COALESCE(sum(m.valor) FILTER (WHERE ${mov.SQL_GRUPO} = 'cartao'), 0) AS cartao,
           COALESCE(sum(m.valor) FILTER (WHERE ${mov.SQL_TIPO} = 'credito'), 0) AS credito, COALESCE(sum(m.valor) FILTER (WHERE ${mov.SQL_TIPO} = 'debito'), 0) AS debito,
           COALESCE(sum(m.valor) FILTER (WHERE m.forma = 'dinheiro'), 0) AS dinheiro
    FROM caixa_movimentos m
    WHERE m.status = 'ativo' AND m.origem = 'venda' AND m.data = ANY($1::date[]) AND m.direcao = 'entrada'`, [dias]),
  ]);
  const hojeDo = Object.fromEntries(doDia.map((x) => [x.caixa, { entradas: Number(x.entradas), saidas: Number(x.saidas) }]));
  const caixas = [];
  ks.forEach((k, i) => {
    let sessao = null;
    if (k.sessao) {
      const t = totaisDaSessao[i];
      const ab = k.sdados?.abertura || {};
      sessao = { id: k.sessao, abertaEm: new Date(k.aberta_em).getTime(), abertaPor: k.aberta_por, dia: k.sdados?.dia || null,
        abriuCom: Number(ab.contado ?? 0), esperadoAbertura: Number(ab.esperado ?? 0), diferencaAbertura: Number(ab.diferenca ?? 0), motivoAbertura: ab.motivo || '',
        troco: k.sdados?.troco?.valor ? k.sdados.troco : null, ...t };
    }
    caixas.push({ id: k.id, nome: k.nome, tipo: k.tipo, papel: k.papel, controlaSessao: k.controla_sessao, recebe: k.recebe || [], usuarios: k.usuarios || [],
      destinoOutros: k.destino_outros || null, atendente: k.atendente, saldo: Number(k.saldo), saldos: porForma[k.id], aberto: !!k.sessao, sessao, ultima: ultimaSessao(k.ultima),
      hoje: hojeDo[k.id] || { entradas: 0, saidas: 0 }, ...(aReceber[k.id] ? { aReceber: aReceber[k.id] } : {}) });
  });
  return {
    caixas,
    hoje: { pix: Number(f.pix), cartao: Number(f.cartao), credito: Number(f.credito), debito: Number(f.debito), dinheiro: Number(f.dinheiro) },
  };
}

/** Os caixas de uma pessoa (ela está em "quem usa"), para o celular do garçom e do motoboy: saldo e se está aberto */
async function caixasDaPessoa(nome) {
  if (!nome) return [];
  const { rows } = await db.query(`
    SELECT k.id, k.nome, k.saldo, k.controla_sessao, s.id AS sessao FROM caixa_contas k LEFT JOIN caixa_sessoes s ON s.caixa = k.id AND s.aberta
    WHERE k.ativo AND EXISTS (SELECT 1 FROM unnest(k.usuarios) u WHERE lower(u) = lower($1)) ORDER BY k.ordem, k.nome`, [nome]);
  const [porForma, totaisDaSessao] = await Promise.all([ // velocidade (07/12): juntas, não uma por vez
    mov.saldosPorForma(db, rows.map((k) => k.id)),
    Promise.all(rows.map((k) => (k.sessao ? sessoes.totais(db, k.sessao) : null))),
  ]);
  const lista = [];
  for (const [i, k] of rows.entries()) {
    const t = totaisDaSessao[i];
    lista.push({ id: k.id, nome: k.nome, abreEFecha: k.controla_sessao, aberto: !k.controla_sessao || !!k.sessao, saldo: Number(k.saldo), saldos: porForma[k.id],
      sessao: t ? { credito: t.credito, debito: t.debito, pix: t.pix, vendas: t.vendas } : null });
  }
  return lista;
}

module.exports = {
  CATEGORIA_DO_TIPO, cent, contaPorPapel, bolsa, garantirSessao, diaDoTurno,
  espelhar, cancelarEspelho, corrigir,
  caixasParaReceber, destinoDoPagamento, sessoesAbertas, abrirSessao, fecharSessao, outrosDoCaixa,
  resumoDoDia, caixasDaPessoa,
};
