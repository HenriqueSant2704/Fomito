// Categorias do caixa (plano de contas simples, seção 9 do plano do Lucas).
//   • As de "codigo" o sistema usa sozinho (vendas, taxa de entrega, convênio): dá para renomear, não desativar.
//   • As "travadas" (Repasse, Diferença de caixa, Saldo inicial, Estorno) são do sistema: não se editam
//     nem se escolhem num lançamento manual.
const db = require('../db');
const { falhar, texto } = require('../util');
const { auditar } = require('./auditoria');

/* [grupo, nome, direcao, codigo?, travada?] na ordem em que aparecem */
const PADRAO = [
  ['Vendas', 'Vendas balcão', 'entrada', 'venda_balcao'],
  ['Vendas', 'Vendas delivery', 'entrada', 'venda_delivery'],
  ['Vendas', 'Vendas no salão (mesas)', 'entrada', 'venda_salao'],
  ['Vendas', 'Revenda (bebidas e doces)', 'entrada', 'revenda'],
  ['Vendas', 'Taxa de entrega recebida', 'entrada', 'taxa_entrega'],
  ['Vendas', 'Taxa de serviço (garçons)', 'entrada', 'taxa_servico'], // Etapa 5 · lote 6: o serviço da mesa
  ['Vendas', 'Recebimento de convênio', 'entrada', 'convenio'],
  ['Outras entradas', 'Repasse de app de delivery', 'entrada'],
  ['Outras entradas', 'Outras receitas', 'entrada'],
  ['Compras', 'Insumos e ingredientes', 'saida'],
  ['Compras', 'Bebidas para revenda', 'saida'],
  ['Compras', 'Embalagens', 'saida'],
  ['Operação', 'Entregadores e motoboys', 'saida'],
  ['Operação', 'Combustível', 'saida'],
  ['Operação', 'Taxas de cartão e maquininha', 'saida', 'taxa_cartao'],
  ['Operação', 'Comissão de app de delivery', 'saida', 'comissao_app'], // Etapa 5 · lote 3: código para a taxa do "Pago no app"
  ['Operação', 'Manutenção', 'saida'],
  ['Operação', 'Marketing', 'saida'],
  ['Despesas fixas', 'Aluguel', 'saida'],
  ['Despesas fixas', 'Energia, água e gás', 'saida'],
  ['Despesas fixas', 'Internet e telefone', 'saida'],
  ['Despesas fixas', 'Salários e encargos', 'saida'],
  ['Despesas fixas', 'Impostos', 'saida'],
  ['Sócios', 'Retirada dos sócios', 'saida'],
  ['Outras saídas', 'Outras despesas', 'saida'],
  ['Do sistema', 'Repasse entre caixas', 'ambas', 'repasse', true],
  ['Do sistema', 'Diferença de caixa', 'ambas', 'diferenca', true],
  ['Do sistema', 'Saldo inicial', 'ambas', 'saldo_inicial', true],
  ['Do sistema', 'Estorno', 'ambas', 'estorno', true],
];

/** Cria as categorias que faltam (pode rodar sempre: não mexe nas que já existem). */
async function preparar(c = db) {
  for (const [i, [grupo, nome, direcao, codigo = null, travada = false]] of PADRAO.entries()) {
    const ja = codigo
      ? await c.query('SELECT 1 FROM caixa_categorias WHERE codigo = $1', [codigo])
      : await c.query('SELECT 1 FROM caixa_categorias WHERE lower(nome) = lower($1) AND direcao = $2', [nome, direcao]);
    if (ja.rows.length) continue;
    /* Categoria que já existia sem código (ex.: "Comissão de app de delivery", Etapa 5 · lote 3): ganha o código, sem duplicar */
    if (codigo) {
      const r = await c.query('UPDATE caixa_categorias SET codigo = $1 WHERE codigo IS NULL AND lower(nome) = lower($2) AND direcao = $3 RETURNING id', [codigo, nome, direcao]);
      if (r.rowCount) continue;
    }
    await c.query(
      `INSERT INTO caixa_categorias (grupo, nome, direcao, codigo, travada, ordem) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT DO NOTHING`, [grupo, nome, direcao, codigo, travada, i + 1]);
  }
}

const daLinha = (x) => ({ id: x.id, grupo: x.grupo, nome: x.nome, direcao: x.direcao, codigo: x.codigo, travada: x.travada, ativo: x.ativo, ordem: x.ordem, usos: Number(x.usos || 0) });

async function listar() {
  const { rows } = await db.query(`
    SELECT k.*, (SELECT count(*) FROM caixa_movimentos m WHERE m.categoria = k.id) AS usos
    FROM caixa_categorias k ORDER BY k.ordem, k.id`);
  return rows.map(daLinha);
}

/** Id da categoria pelo código do sistema (ex.: "diferenca") */
async function porCodigo(c, codigo) {
  const { rows } = await c.query('SELECT id FROM caixa_categorias WHERE codigo = $1', [codigo]);
  if (!rows[0]) falhar(500, `Categoria do sistema "${codigo}" não existe.`);
  return rows[0].id;
}

/** Cria (id null) ou edita uma categoria. */
async function salvar(id, corpo, por) {
  const nome = texto(corpo.nome, 60);
  const grupo = texto(corpo.grupo, 40);
  if (!nome) falhar(400, 'Informe o nome da categoria.');
  if (!grupo) falhar(400, 'Escolha ou informe o grupo.');
  return db.tx(async (c) => {
    try {
      if (id == null) {
        const direcao = corpo.direcao;
        if (!['entrada', 'saida'].includes(direcao)) falhar(400, 'Informe se a categoria é de entrada ou de saída.');
        const { rows: [k] } = await c.query(
          `INSERT INTO caixa_categorias (grupo, nome, direcao, ordem)
           VALUES ($1, $2, $3, (SELECT COALESCE(max(ordem), 0) + 1 FROM caixa_categorias WHERE direcao = $3 AND NOT travada)) RETURNING *`,
          [grupo, nome, direcao]);
        await auditar(c, { por, acao: 'criar', alvo: 'categoria', alvoId: k.id, depois: daLinha(k) });
        return daLinha(k);
      }
      const { rows: [antes] } = await c.query('SELECT * FROM caixa_categorias WHERE id = $1 FOR UPDATE', [Number(id)]);
      if (!antes) falhar(404, 'Categoria não encontrada.');
      if (antes.travada) falhar(409, 'Essa categoria é do sistema e não se edita.');
      const ativo = corpo.ativo === undefined ? antes.ativo : corpo.ativo === true;
      if (!ativo && antes.codigo) falhar(409, 'O sistema usa esta categoria nas vendas: é possível renomear, mas não desativar.');
      const { rows: [k] } = await c.query('UPDATE caixa_categorias SET nome = $2, grupo = $3, ativo = $4 WHERE id = $1 RETURNING *', [antes.id, nome, grupo, ativo]);
      await auditar(c, { por, acao: 'editar', alvo: 'categoria', alvoId: k.id, antes: daLinha(antes), depois: daLinha(k) });
      return daLinha(k);
    } catch (err) {
      if (err.code === '23505') falhar(409, 'Já existe uma categoria com esse nome.');
      throw err;
    }
  });
}

module.exports = { PADRAO, preparar, listar, porCodigo, salvar };
