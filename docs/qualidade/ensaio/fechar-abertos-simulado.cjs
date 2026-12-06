// Ensaio do "caixa zerado" · SIMULA, só no fomito_ensaio, o "fechar tudo" do passo Z2 do roteiro.
// No dia, isso é feito PELO SISTEMA (concluir/cancelar pedidos, fechar comandas, fechar todos os caixas e o dia).
// Aqui é um atalho de ensaio, por SQL, só para destravar as condições do bloco e ver cada uma reagir.
//
// Uso (na pasta do projeto), uma etapa por vez, na ordem das condições do bloco:
//   node --env-file=C:/dev/Delivery/Fomito-sistema-real/.env docs/qualidade/ensaio/fechar-abertos-simulado.cjs dia
//   ... sessoes | comandas | pedidos
'use strict';

const { Client } = require('pg');
const { BANCO_ENSAIO, urlPara, conferirBancoDoEnsaio, falhar } = require('./_conexao.cjs');

const ETAPAS = {
  dia: "UPDATE caixas SET aberto = false, fechado_em = now() WHERE aberto",
  sessoes: "UPDATE caixa_sessoes SET aberta = false, fechada_em = now(), fechada_por = 'ensaio-local' WHERE aberta",
  comandas: "UPDATE comandas SET aberta = false, fechada_em = now() WHERE aberta",
  pedidos: "UPDATE pedidos SET status = 'cancelado', atualizado_em = now() WHERE status NOT IN ('concluido','cancelado')",
};
const etapa = process.argv[2];
if (!ETAPAS[etapa]) falhar(`etapa inválida. Use uma de: ${Object.keys(ETAPAS).join(', ')}.`);

(async () => {
  const url = urlPara(BANCO_ENSAIO);
  const c = new Client({ connectionString: url, application_name: 'fomito-ensaio-fechar' });
  await c.connect();
  try {
    await c.query('BEGIN');
    await conferirBancoDoEnsaio(c, url); // aborta (sem gravar) se não for o fomito_ensaio local
    const r = await c.query(ETAPAS[etapa]);
    await c.query('COMMIT');
    console.log(`✓ ${BANCO_ENSAIO}: etapa "${etapa}" fechada por simulação (${r.rowCount} linha(s))`);
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await c.end();
  }
})().catch((e) => { console.error('Erro:', e.message); process.exit(1); });
