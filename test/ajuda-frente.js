// Ajuda dos testes da Etapa 3 (Frente de caixa): prepara o cardápio da loja de teste com itens que não vão para a
// cozinha (venda direta) e devolve o cardápio e a configuração como estavam no fim (os outros arquivos usam o mesmo banco).
const assert = require('node:assert/strict');

const cent = (v) => Math.round(Number(v) * 100);
const reais = (c) => Math.round(c) / 100;

/**
 * bebida e agua: sem cozinha (vendem direto); lanche: vai para a cozinha; acabou: sem cozinha, mas esgotado.
 * A loja fica sem horário (aberta a qualquer hora no teste).
 */
async function prepararFrente(db, loja) {
  const { rows: [antes] } = await db.query('SELECT cardapio, config FROM loja WHERE id = 1');
  const base = structuredClone(loja.obter().cardapio);
  const simples = base.produtos.filter((p) => !p.esgotado && !(p.tamanhos || []).length && !p.escolha);
  assert.ok(simples.length >= 4, 'o cardápio de teste tem produtos simples');
  const [b, a, l, e] = simples;
  const produtos = base.produtos.map((p) => {
    if ([b.id, a.id].includes(p.id)) return { ...p, cozinha: false };
    if (p.id === e.id) return { ...p, cozinha: false, esgotado: true };
    if (p.id === l.id) return { ...p, cozinha: true };
    return p;
  });
  await loja.salvarCardapio({ ...base, produtos, lanchonete: { ...base.lanchonete, abre: '', fecha: '', aberta: true } });
  const doId = (id) => loja.obter().cardapio.produtos.find((p) => p.id === id);
  return {
    bebida: doId(b.id), agua: doId(a.id), lanche: doId(l.id), acabou: doId(e.id),
    restaurar: () => db.query('UPDATE loja SET cardapio = $1, config = $2 WHERE id = 1', [antes.cardapio, antes.config]),
  };
}

/** Uma chave nova de venda (a tela gera uma por venda) */
let n = 0;
const chave = () => `teste-${Date.now()}-${++n}`;

/** Erro esperado, com o status e (opcional) o texto */
const vaiFalhar = async (fn, status, texto) => {
  await assert.rejects(fn, (err) => { assert.equal(err.status, status, err.message); if (texto) assert.match(err.message, texto); return true; });
};

/** Quantas linhas há em pedidos e em caixa_movimentos (para conferir que uma recusa não gravou nada) */
async function contagem(db) {
  const { rows: [x] } = await db.query('SELECT (SELECT count(*) FROM pedidos)::int AS pedidos, (SELECT count(*) FROM caixa_movimentos)::int AS movimentos');
  return x;
}

/** Saldo (centavos) do caixa de um papel (gaveta, banco, maquininha, cofre) */
const saldo = async (db, papel) => Number((await db.query('SELECT saldo FROM caixa_contas WHERE papel = $1', [papel])).rows[0].saldo);

/* Turno "à moda antiga": já existe, sem dados.contabilidade, e a gaveta abre dentro dele */
async function turnoAntigo(db) {
  const dia = require('../src/turno').diaDaLoja();
  const { rows: [t] } = await db.query('INSERT INTO caixas (dados) VALUES ($1) RETURNING id',
    [{ abertoEm: Date.now(), por: 'Ana', fundo: 0, motoboys: {}, garcons: {}, movimentos: [], dia, dias: [dia] }]);
  return t.id;
}

module.exports = { prepararFrente, chave, vaiFalhar, contagem, saldo, turnoAntigo, cent, reais };
