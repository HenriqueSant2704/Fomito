// Caixa novo (plano do Lucas): caixas com saldo próprio, movimentos, categorias e auditoria.
// Organização (um arquivo por assunto):
//   dinheiro.js   → centavos e datas no fuso da loja
//   auditoria.js  → quem fez o quê
//   categorias.js → plano de contas
//   contas.js     → cadastro de caixas e saldo
//   movimentos.js → lançar, editar, cancelar, extrato e conferência do saldo
//   rotas.js      → /api/financeiro/...
// Plano completo e onde cada fase parou: docs/caixa-plano.md
module.exports = { preparar: require('./contas').preparar, rotas: require('./rotas') };
