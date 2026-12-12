// Mesa só fecha com tudo servido (decisão do dono, 12/12). Os testes antigos de dinheiro (caixa, serviço, descontos,
// relatórios) fecham mesas lançadas na hora, sem passar pelo garçom. Esta ajuda marca como servido o que está aberto
// antes de fechar a conta, para esses testes continuarem conferindo só o dinheiro. A regra em si é conferida em
// test/mesa-so-fecha-servida.test.js (sem esta ajuda).
// Uso: depois de require('./ajuda-banco') e de carregar ../src/servicos: require('./ajuda-servir').servirAntesDeFechar(s)
const SERVIR = `UPDATE comandas SET dados = jsonb_set(dados, '{rodadas}', COALESCE((
    SELECT jsonb_agg(CASE WHEN r->>'status' = 'servido' THEN r ELSE r || '{"status":"servido"}'::jsonb END ORDER BY o)
    FROM jsonb_array_elements(dados->'rodadas') WITH ORDINALITY AS t(r, o)), '[]'::jsonb))
  WHERE aberta AND jsonb_typeof(dados->'rodadas') = 'array' AND EXISTS (
    SELECT 1 FROM jsonb_array_elements(dados->'rodadas') r WHERE r->>'status' IS DISTINCT FROM 'servido')`;

function servirAntesDeFechar(s) {
  const db = require('../src/db');
  for (const nome of ['fecharComanda', 'receberParte', 'receberJuntas']) {
    const original = s[nome];
    if (typeof original !== 'function' || original.servirAntes) continue;
    const embrulho = async (...args) => { await db.query(SERVIR); return original(...args); };
    embrulho.servirAntes = true;
    s[nome] = embrulho;
  }
}

module.exports = { servirAntesDeFechar };
