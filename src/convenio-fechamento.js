// Convênio · "Fechamento chegou" (07/12/2026, filtro da página Convênios).
//
// Regra: o cliente deve algo comprado ATÉ o último dia de fechamento.
//   • Último dia de fechamento: o dia mais recente, até hoje (inclusive), com o número do "dia do fechamento" do convênio.
//     Fechamento dia 5: hoje 07/12 → 05/12; hoje 05/12 → 05/12; hoje 04/12 → 05/11. (O dia vai de 1 a 28: existe em todo mês.)
//   • Os pagamentos não apontam para uma compra: abatem sempre as compras mais antigas primeiro (ordem de chegada).
//     Pagamento e desconto do acerto contam igual (os dois baixam a conta, como no "devido").
//   • Em aberto até o fechamento (vencido) = compras feitas até o fim do último dia de fechamento − tudo o que já foi pago,
//     nunca abaixo de zero. "Fechamento chegou" = vencido maior que zero.
//   • O dia de cada compra é o dia do calendário no fuso da loja (America/Sao_Paulo), não o "dia da loja" do caixa.
//     Ex.: fechamento dia 5 e compra às 23:30 do dia 5 → entra; compra à 00:10 do dia 6 → fica para o próximo fechamento.
//   • abertoDesde: quando foi a compra mais antiga que ainda não foi paga por inteiro (ou null).
//   • Crédito a favor (convênio com crédito, decisão do dono de 07/12): o pedido tirado depois de pago sai das compras e o
//     pagamento continua. O que sobra do pagamento abate as compras seguintes, como qualquer pagamento.
//     O desconto do acerto que voltou para a conta no estorno (descontoDevolvido, revisão C1) deixa de contar como pago.
const { arred } = require('./util');
const { dia: diaNoFuso } = require('./caixa/dinheiro');

const doisDigitos = (n) => String(n).padStart(2, '0');

/** Último dia de fechamento até hoje ("AAAA-MM-DD"). hoje: "AAAA-MM-DD" (dia do calendário no fuso da loja). */
function ultimoFechamento(diaFechamento, hoje) {
  const d = Math.min(28, Math.max(1, parseInt(diaFechamento, 10) || 1));
  let [a, m, h] = String(hoje).split('-').map(Number);
  if (h < d) { m -= 1; if (m < 1) { m = 12; a -= 1; } }
  return `${a}-${doisDigitos(m)}-${doisDigitos(d)}`;
}

/**
 * Situação do fechamento de um conveniado.
 * movimentos: { compras: [{ em, valor }], pagos: [{ em, valor, desconto? }] } (o mesmo de movimentosConvenio)
 * → { ultimoFechamento, vencido, abertoDesde }
 */
function situacaoFechamento({ compras = [], pagos = [], descontoDevolvido = 0 }, diaFechamento, agora = new Date()) {
  const corte = ultimoFechamento(diaFechamento, diaNoFuso(agora));
  const totalPago = arred(pagos.reduce((s, p) => s + Number(p.valor || 0) + Number(p.desconto || 0), 0) - Number(descontoDevolvido || 0));
  let pago = totalPago;
  let ateCorte = 0;
  let abertoDesde = null;
  for (const c of [...compras].sort((x, y) => x.em - y.em)) {
    const valor = Number(c.valor || 0);
    if (diaNoFuso(new Date(c.em)) <= corte) ateCorte += valor;
    /* Ordem de chegada: o que já foi pago cobre esta compra inteira? */
    if (abertoDesde === null) {
      if (pago + 0.005 >= valor) pago = arred(pago - valor);
      else abertoDesde = c.em;
    }
  }
  const vencido = Math.max(0, arred(ateCorte - totalPago));
  return { ultimoFechamento: corte, vencido: vencido > 0.005 ? vencido : 0, abertoDesde };
}

module.exports = { ultimoFechamento, situacaoFechamento };
