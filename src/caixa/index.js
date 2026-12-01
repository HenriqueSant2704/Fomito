// Caixa novo (plano do Lucas): caixas com saldo próprio, movimentos, categorias e auditoria.
// Organização (um arquivo por assunto):
//   dinheiro.js   → centavos e datas no fuso da loja
//   auditoria.js  → quem fez o quê
//   categorias.js → plano de contas
//   contas.js     → cadastro de caixas e saldo
//   movimentos.js → lançar, editar, cancelar, extrato e conferência do saldo
//   rotas.js      → /api/financeiro/...
// Plano completo e onde cada fase parou: docs/caixa-plano.md
//   sessoes.js    → abertura e fechamento (gaveta e bolsas) com ajuste da diferença
//   repasses.js   → repasse entre caixas (levar ao cofre, trazer troco, troco e acerto das bolsas)
//   ponte.js      → a loja (pedidos, mesas, venda rápida, convênio, bolsas) lançando no caixa novo
//   migracao.js   → os caixas do dia de antes viram sessões e movimentos (roda uma vez)
//   revisao.js    → Fechamentos: gaveta e bolsas de cada dia e a revisão da diferença com versões (fase 3)
//   travas.js     → trava do mês: nada com data num mês travado entra, sai ou muda (fase 3)
//   anexos.js, exportar.js → comprovantes e exportar o extrato em CSV/PDF (fase 4)
//   relatorios.js, relatorios-exportar.js → relatórios de fluxo e exportação deles (fase 5)
async function preparar() {
  await require('./contas').preparar();
  /* A migração não pode impedir o sistema de subir: se falhar, avisa no terminal e o caixa novo segue do zero */
  try {
    const r = await require('./migracao').migrar();
    if (r) console.log(`  Caixa novo: ${r.caixas} caixa(s) antigo(s) migrado(s).`);
  } catch (err) {
    console.error('Caixa novo: a migração dos caixas antigos falhou:', err.message);
  }
}
module.exports = { preparar, rotas: require('./rotas') };
