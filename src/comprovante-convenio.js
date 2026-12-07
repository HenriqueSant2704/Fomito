// Comprovante do pagamento do convênio (ajuste 68): vai no WhatsApp do cliente quando a loja recebe.
// Mostra o que estava em aberto (compras e itens), quanto pagou, a forma, o dinheiro entregue,
// o troco e o que sobrou. Os valores são sempre os do banco: o texto não é editável no painel.
const { arred } = require('./util');

const FORMAS = { dinheiro: 'Dinheiro', pix: 'Pix', credito: 'Cartão de crédito', debito: 'Cartão de débito' };
const LIMITE = 3500; // o WhatsApp aceita mais, mas a mensagem fica comprida demais para ler no celular

const moeda = (v) => Number(v).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const fuso = { timeZone: 'America/Sao_Paulo' };
const dia = (ms) => new Date(ms).toLocaleDateString('pt-BR', { ...fuso, day: '2-digit', month: '2-digit' });
const dataHora = (ms) => {
  const d = new Date(ms);
  return `${d.toLocaleDateString('pt-BR', fuso)} às ${d.toLocaleTimeString('pt-BR', { ...fuso, hour: '2-digit', minute: '2-digit' })}`;
};

/** Pagamentos antes deste (mesma hora: pelo número do registro) */
const antesDe = (pag) => (p) => p.em < pag.em || (p.em === pag.em && p.id < pag.id);

/**
 * O que estava em aberto na hora do pagamento: as compras até ali, menos o que os pagamentos
 * anteriores já cobriram (o mais antigo é pago primeiro). Uma compra paga em parte continua na lista.
 */
function abertoNaHora(compras, pagos, pag, creditos = []) {
  const anteriores = pagos.filter(antesDe(pag));
  /* Desconto dado também cobre; o que voltou para a conta num estorno antes deste pagamento (convênio com crédito, C1) não */
  const devolvido = creditos.filter((k) => k.em < pag.em).reduce((s, k) => s + (k.descontoDevolvido || 0), 0);
  let sobra = arred(anteriores.reduce((s, p) => s + p.valor + (p.desconto || 0), 0) - devolvido);
  const abertas = [];
  for (const c of compras.filter((x) => x.em <= pag.em)) {
    const cobre = Math.min(c.valor, sobra);
    sobra = arred(sobra - cobre);
    if (c.valor - cobre > 0.005) abertas.push({ ...c, jaPago: arred(cobre) });
  }
  const total = arred(abertas.reduce((s, c) => s + c.valor - c.jaPago, 0));
  return { abertas, total };
}

/** Linhas das compras; sem itens (ou só as primeiras compras) quando fica comprido demais */
function linhasCompras(abertas, comItens, max = abertas.length) {
  const linhas = [];
  for (const c of abertas.slice(0, max)) {
    linhas.push(`• ${dia(c.em)} · ${c.descricao}: ${moeda(c.valor)}`);
    if (comItens && c.itens?.length) linhas.push(`   ${c.itens.join(', ')}`);
    if (c.jaPago > 0) linhas.push(`   já pago antes: ${moeda(c.jaPago)} · faltava ${moeda(arred(c.valor - c.jaPago))}`);
  }
  const resto = abertas.slice(max);
  if (resto.length) linhas.push(`• e mais ${resto.length} compra${resto.length > 1 ? 's' : ''}: ${moeda(arred(resto.reduce((s, c) => s + c.valor - c.jaPago, 0)))}`);
  return linhas;
}

/**
 * Monta o comprovante.
 * @param {object} x { loja, nome, empresa, compras, pagos, pagamento } (compras e pagos de movimentosConvenio)
 */
function montarComprovante({ loja, nome, empresa, compras, pagos, creditos = [], pagamento: pag }) {
  const { abertas, total } = abertoNaHora(compras, pagos, pag, creditos);
  const saldo = arred(Math.max(0, total - pag.valor - (pag.desconto || 0)));
  const topo = [
    '*COMPROVANTE DE PAGAMENTO · CONVÊNIO*',
    loja,
    dataHora(pag.em),
    '',
    `Cliente: ${nome}${empresa ? ` · ${empresa}` : ''}`,
    '',
    '*O que estava em aberto*',
  ];
  const fim = [
    `*Total em aberto: ${moeda(total)}*`,
    '',
    '*Pagamento*',
    `Valor pago: ${moeda(pag.valor)}`,
    `Forma: ${FORMAS[pag.forma] || pag.nomeForma || pag.forma}`, // nomeForma: forma nova do cadastro (Etapa 5 · lote 2)
    ...(pag.forma === 'dinheiro' && pag.recebido > 0 ? [`Valor entregue: ${moeda(pag.recebido)}`, `Troco: ${moeda(pag.troco || 0)}`] : []),
    ...(pag.desconto > 0 ? [`Desconto: ${moeda(pag.desconto)}${pag.motivoDesconto ? ` (${pag.motivoDesconto})` : ''}`] : []),
    ...(pag.por ? [`Recebido por: ${pag.por}`] : []),
    ...(pag.obs ? [`Obs.: ${pag.obs}`] : []),
    '',
    saldo > 0.005 ? `*Saldo que ficou em aberto: ${moeda(saldo)}*` : '*Convênio quitado. Nada em aberto.* ✅',
  ];
  const juntar = (meio) => [...topo, ...(meio.length ? meio : ['Nenhuma compra em aberto']), ...fim].join('\n');
  let texto = juntar(linhasCompras(abertas, true));
  if (texto.length > LIMITE) texto = juntar(linhasCompras(abertas, false));
  for (let max = abertas.length - 1; texto.length > LIMITE && max > 0; max -= 1) texto = juntar(linhasCompras(abertas, false, max));
  return { texto, total, saldo };
}

module.exports = { montarComprovante, abertoNaHora };
