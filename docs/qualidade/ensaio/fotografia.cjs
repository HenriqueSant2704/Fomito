// Fomito · Fotografia do banco (SÓ LEITURA) para o "caixa zerado" e a conferência da publicação.
//
// Uso (na pasta do projeto):
//   node --env-file=C:/dev/Delivery/Fomito-sistema-real/.env docs/qualidade/ensaio/fotografia.cjs fomito_ensaio [--json <arquivo>] [--rotulo <texto>] [--so-json]
//   node --env-file=... docs/qualidade/ensaio/fotografia.cjs fomito --somente-leitura      (outro banco LOCAL: exige a flag)
//
// Garantias:
//   - Só conecta no Postgres LOCAL (127.0.0.1/localhost, porta 5443); troca só o nome do banco do DATABASE_URL.
//   - Tudo numa transação REPEATABLE READ READ ONLY (o servidor recusa qualquer escrita) terminada em ROLLBACK.
//   - Não imprime URL, senha, nomes, celulares, endereços, CPF: só contagens, somas, datas e "impressões digitais"
//     (md5 do conteúdo de cada tabela), que servem para provar que nada mudou sem mostrar o conteúdo.
//   - Para comparar duas fotografias: docs/qualidade/ensaio/comparar.cjs antes.json depois.json
'use strict';

const fs = require('fs');
const { Client } = require('pg');
const { BANCO_ENSAIO, urlPara, falhar } = require('./_conexao.cjs');

// ---------- argumentos ----------
const args = process.argv.slice(2);
const banco = args.find((a) => !a.startsWith('--') && !isValor(a));
function isValor(a) { const i = args.indexOf(a); return i > 0 && ['--json', '--rotulo'].includes(args[i - 1]); }
const valor = (flag) => { const i = args.indexOf(flag); return i >= 0 ? args[i + 1] : undefined; };
const arquivoJson = valor('--json');
const rotulo = valor('--rotulo') || '';
const soJson = args.includes('--so-json');
if (!banco) falhar('informe o nome do banco (ex.: fomito_ensaio).');
if (banco !== BANCO_ENSAIO && !args.includes('--somente-leitura')) {
  falhar(`só ${BANCO_ENSAIO} é aceito sem a flag --somente-leitura (para fotografar outro banco local, passe a flag).`);
}

// Tabelas do inventário do roteiro (ROTEIRO-CAIXA-ZERADO.md 1.2 e o passo 3 do bloco)
const FICAM = ['loja', 'imagens', 'mesas', 'usuarios', 'wa_auth', 'clientes', 'clientes_excluidos', 'caixa_contas', 'caixa_categorias', 'caixa_marcos',
  'push_config', 'push_inscricoes', 'estoque_itens', 'estoque_movimentos', 'fornecedores', 'compras', 'perfis', 'formas_pagamento'];
const ZERADAS = ['pedidos', 'comandas', 'caixas', 'avaliacoes', 'convenio_pagamentos', 'caixa_sessoes', 'caixa_movimentos',
  'caixa_repasses', 'caixa_anexos', 'caixa_meses', 'caixa_auditoria', 'wa_envios'];
const ALVOS_MOVIMENTO = ['movimento', 'sessao', 'repasse', 'mes'];

const reais = (centavos) => (Number(centavos) / 100).toFixed(2);

async function main() {
  const url = urlPara(banco);
  const c = new Client({ connectionString: url, application_name: 'fomito-fotografia' });
  await c.connect();
  const q = async (sql, p) => (await c.query(sql, p)).rows;
  const um = async (sql, p) => (await q(sql, p))[0];
  try {
    await c.query('BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    await c.query("SET LOCAL statement_timeout = '120s'");
    const meta = await um(`SELECT current_database() AS banco, current_setting('transaction_read_only') AS so_leitura,
      split_part(version(), ' ', 2) AS postgres, to_char(now() AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI:SS') AS em`);
    if (meta.banco !== banco) falhar('o banco conectado não é o pedido.');
    if (meta.so_leitura !== 'on') falhar('a transação não ficou só leitura.');
    const existe = async (t) => !!(await um('SELECT to_regclass($1) AS r', [`public.${t}`])).r;

    // ---------- tabelas: linhas e impressão digital ----------
    const nomes = (await q(`SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1`)).map((r) => r.table_name);
    const tabelas = {};
    for (const t of nomes) {
      tabelas[t] = await um(`SELECT count(*)::int AS linhas,
        COALESCE(md5(string_agg(x::text, '|' ORDER BY x::text)), 'vazia') AS hash FROM ${c.escapeIdentifier(t)} x`);
    }
    const fora = nomes.filter((t) => !FICAM.includes(t) && !ZERADAS.includes(t));

    // ---------- cadastros (impressões digitais específicas, para provar "intacto") ----------
    const cadastros = {
      // caixas cadastrados sem a coluna saldo e sem o "Histórico do caixa antigo": tem de ficar IGUAL depois do zerar
      caixa_contas_sem_saldo_sem_historico: (await um(`SELECT count(*)::int AS n,
        COALESCE(md5(string_agg((to_jsonb(k) - 'saldo')::text, '|' ORDER BY k.id)), 'vazia') AS hash
        FROM caixa_contas k WHERE papel IS DISTINCT FROM 'historico'`)),
      // auditoria de conta/categoria (fica); a de movimento sai
      auditoria_que_fica: (await um(`SELECT count(*)::int AS n,
        COALESCE(md5(string_agg(a::text, '|' ORDER BY a.id)), 'vazia') AS hash
        FROM caixa_auditoria a WHERE alvo <> ALL ($1) AND acao <> 'zerar'`, [ALVOS_MOVIMENTO])),
      // marcos de antes (sem o caixa_zerado_v1)
      marcos_sem_zerado: (await um(`SELECT count(*)::int AS n,
        COALESCE(md5(string_agg(m::text, '|' ORDER BY m.nome)), 'vazia') AS hash
        FROM caixa_marcos m WHERE nome <> 'caixa_zerado_v1'`)),
    };

    // ---------- loja / cardápio ----------
    const loja = await um(`SELECT versao,
      jsonb_array_length(COALESCE(cardapio->'produtos', '[]')) AS produtos,
      jsonb_array_length(COALESCE(cardapio->'categorias', '[]')) AS categorias,
      CASE WHEN jsonb_typeof(cardapio->'formasPagamento') = 'array' THEN jsonb_array_length(cardapio->'formasPagamento') END AS formas_no_cardapio,
      md5(config::text) AS hash_config, md5(cardapio::text) AS hash_cardapio FROM loja WHERE id = 1`);

    // ---------- usuários por perfil ----------
    const usuarios = await q(`SELECT perfil, count(*)::int AS n, count(*) FILTER (WHERE sessao_versao = 0)::int AS sessao_versao_0
      FROM usuarios GROUP BY perfil ORDER BY perfil`);

    // ---------- caixas e saldos (centavos; sem o nome do caixa: bolsa leva nome de pessoa) ----------
    const caixasSaldo = await q(`SELECT id, papel, tipo, ativo, saldo::bigint AS saldo FROM caixa_contas ORDER BY id`);
    const somaSaldos = await um(`SELECT COALESCE(sum(saldo), 0)::bigint AS total,
      COALESCE(sum(saldo) FILTER (WHERE ativo), 0)::bigint AS ativos FROM caixa_contas`);
    const difSaldo = await um(`SELECT count(*)::int AS n FROM (
      SELECT k.id FROM caixa_contas k LEFT JOIN caixa_movimentos m ON m.caixa = k.id GROUP BY k.id
      HAVING k.saldo <> COALESCE(SUM(CASE WHEN m.direcao = 'entrada' THEN m.valor ELSE -m.valor END) FILTER (WHERE m.status = 'ativo'), 0)) d`);

    // ---------- abertos / em andamento ----------
    const abertos = await um(`SELECT
      (SELECT count(*) FROM caixas WHERE aberto)::int AS dias_abertos,
      (SELECT count(*) FROM caixas WHERE aberto AND dados->>'contabilidade' = 'nova')::int AS dias_abertos_nova,
      (SELECT count(*) FROM caixa_sessoes WHERE aberta)::int AS caixas_abertos,
      (SELECT count(*) FROM comandas WHERE aberta)::int AS comandas_abertas,
      (SELECT COALESCE(sum(total), 0) FROM comandas WHERE aberta)::numeric(12,2) AS comandas_abertas_total,
      (SELECT count(*) FROM pedidos WHERE status NOT IN ('concluido','cancelado'))::int AS pedidos_em_andamento,
      (SELECT COALESCE(sum(total), 0) FROM pedidos WHERE status NOT IN ('concluido','cancelado'))::numeric(12,2) AS pedidos_em_andamento_total`);
    const sessoesAbertas = await q(`SELECT s.caixa, k.papel, to_char(s.aberta_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI') AS aberta_em
      FROM caixa_sessoes s JOIN caixa_contas k ON k.id = s.caixa WHERE s.aberta ORDER BY s.caixa`);
    const turnosAbertos = await q(`SELECT id, to_char(aberto_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI') AS aberto_em,
      COALESCE(dados->>'contabilidade', '(sem marca)') AS contabilidade,
      CASE WHEN jsonb_typeof(dados->'dias') = 'array' THEN jsonb_array_length(dados->'dias') END AS dias
      FROM caixas WHERE aberto ORDER BY id`);
    const pedidosStatus = await q(`SELECT status, count(*)::int AS n, COALESCE(sum(total), 0)::numeric(12,2) AS total,
      min(num) AS menor_num, max(num) AS maior_num FROM pedidos GROUP BY status ORDER BY status`);
    const comandas = await um(`SELECT count(*)::int AS n, count(*) FILTER (WHERE aberta)::int AS abertas,
      COALESCE(sum(total), 0)::numeric(12,2) AS total, min(numero) AS menor_numero, max(numero) AS maior_numero FROM comandas`);

    // ---------- movimentos e auditoria ----------
    const movimentos = await q(`SELECT origem, status, count(*)::int AS n, COALESCE(sum(valor), 0)::bigint AS soma_centavos
      FROM caixa_movimentos GROUP BY 1, 2 ORDER BY 1, 2`);
    const auditoria = await q(`SELECT alvo, count(*)::int AS n FROM caixa_auditoria GROUP BY 1 ORDER BY 1`);

    // ---------- sequências (próximo número) ----------
    const seqs = (await q(`SELECT sequencename AS nome, increment_by::bigint AS inc FROM pg_sequences WHERE schemaname = 'public' ORDER BY 1`));
    const sequencias = {};
    for (const s of seqs) {
      const r = await um(`SELECT last_value::bigint AS ultimo, is_called FROM ${c.escapeIdentifier(s.nome)}`);
      sequencias[s.nome] = { last_value: Number(r.ultimo), is_called: r.is_called, proximo: r.is_called ? Number(r.ultimo) + Number(s.inc) : Number(r.ultimo) };
    }

    // ---------- marcos (nome e data; os dados não são impressos) ----------
    const marcos = await q(`SELECT nome, to_char(em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM-DD HH24:MI') AS em FROM caixa_marcos ORDER BY em, nome`);

    // ---------- clientes e convênio (só valores) ----------
    const clientes = await um(`SELECT count(*)::int AS n, count(*) FILTER (WHERE convenio IS NOT NULL)::int AS com_convenio FROM clientes`);
    /* Ensaio final (07/12): a mesma conta do servicos.js (movimentosConvenio) depois do "convênio com crédito":
       compras − pagamentos − descontos + desconto devolvido nos estornos (estornoConvenio.descontoDevolvido).
       Devido negativo = crédito a favor do cliente (contado à parte; não abate a dívida de outro). */
    const convenio = await um(`SELECT count(*) FILTER (WHERE dev > 0.005)::int AS conveniados_devendo,
      COALESCE(sum(dev) FILTER (WHERE dev > 0.005), 0)::numeric(12,2) AS total_devido,
      count(*) FILTER (WHERE dev < -0.005)::int AS conveniados_com_credito,
      COALESCE(-sum(dev) FILTER (WHERE dev < -0.005), 0)::numeric(12,2) AS total_credito FROM (
      SELECT c.telefone,
        COALESCE((SELECT sum(total) FROM pedidos p WHERE p.telefone = c.telefone AND p.dados->>'pag' = 'convenio' AND p.status <> 'cancelado'), 0)
      + COALESCE((SELECT sum((x->>'valor')::numeric) FROM comandas m, jsonb_array_elements(COALESCE(m.dados->'pagamentos', '[]')) x
                   WHERE NOT m.aberta AND x->>'forma' = 'convenio' AND x->>'telefone' = c.telefone), 0)
      - COALESCE((SELECT sum(valor + COALESCE(desconto, 0)) FROM convenio_pagamentos g WHERE g.telefone = c.telefone), 0)
      + COALESCE((SELECT sum((p.dados->'estornoConvenio'->>'descontoDevolvido')::numeric) FROM pedidos p
                   WHERE p.telefone = c.telefone AND p.dados->>'pag' = 'convenio' AND p.status = 'cancelado'
                     AND p.dados->'estornoConvenio' ? 'descontoDevolvido'), 0) AS dev
      FROM clientes c WHERE c.convenio IS NOT NULL) t`);

    // ---------- Etapas 4 e 5 (se existirem) ----------
    const etapas = {
      perfis: (await existe('perfis')) ? (await um('SELECT count(*)::int AS n FROM perfis')).n : null,
      formas_pagamento: (await existe('formas_pagamento'))
        ? await um('SELECT count(*)::int AS n, count(*) FILTER (WHERE ativa)::int AS ativas FROM formas_pagamento').catch(() => null) : null,
    };

    /* ---------- o que sobra de propósito (roteiro, Z2 e Z8; ensaio final de 07/12) ----------
       Só configuração: taxa e prazo das formas, serviço da mesa, modo da taxa, perfis (sem nomes de pessoas) */
    const sobra = {
      formas: await q(`SELECT codigo, ativa, taxa_bp, taxa_fixa::int AS taxa_fixa, prazo_dias, prazo_tipo, caixa_padrao, caixas
        FROM formas_pagamento ORDER BY ordem, id`).catch(() => null),
      servico_mesa: (await um(`SELECT config->'mesa'->'servico'->'ativo' AS ativo, config->'mesa'->'servico'->'bp' AS bp,
        config->'mesa'->'servico'->>'modo' AS modo, config->'caixa'->>'taxaModo' AS taxa_modo FROM loja WHERE id = 1`)),
      perfis: (await existe('perfis')) ? await q(`SELECT p.nome, COALESCE(p.sistema, '') AS sistema, cardinality(p.permissoes) AS permissoes,
        ('pedidos.valores' = ANY(p.permissoes)) AS ve_valores, p.teto_ajuste::float AS teto,
        (SELECT count(*)::int FROM usuarios u WHERE u.perfil_id = p.id) AS pessoas FROM perfis p ORDER BY p.id`) : null,
      bebidas_sem_cozinha: (await um(`SELECT count(*)::int AS n FROM loja, jsonb_array_elements(cardapio->'produtos') x
        WHERE (x->>'cozinha') = 'false'`)).n,
    };
    /* Índices que a versão final cria (PLANO 3.4, item 13, + comandas_aberta_em da revisão de 07/12) */
    const INDICES = ['caixa_mov_comanda', 'pedidos_convenio_turno', 'comandas_convenio_turno', 'pedidos_frente_chave', 'pedidos_envio',
      'convenio_pagamentos_chave', 'caixa_movimentos_a_receber', 'pedidos_recebido_junto', 'comandas_recebido_junto', 'comandas_aberta_em'];
    const indicesExistem = (await q('SELECT indexname FROM pg_indexes WHERE schemaname = $1 AND indexname = ANY($2)', ['public', INDICES])).map((r) => r.indexname);
    const indices = { existem: indicesExistem.length, faltam: INDICES.filter((i) => !indicesExistem.includes(i)) };

    const foto = {
      meta: { ...meta, rotulo }, sobra, indices,
      tabelas, tabelas_fora_do_roteiro: fora, cadastros, loja, usuarios,
      caixas: caixasSaldo.map((k) => ({ ...k, saldo: Number(k.saldo) })),
      saldos: { total_centavos: Number(somaSaldos.total), ativos_centavos: Number(somaSaldos.ativos), caixas_com_diferenca_saldo_x_movimentos: difSaldo.n },
      abertos: { ...abertos, comandas_abertas_total: Number(abertos.comandas_abertas_total), pedidos_em_andamento_total: Number(abertos.pedidos_em_andamento_total) },
      sessoes_abertas: sessoesAbertas, turnos_abertos: turnosAbertos,
      pedidos_por_status: pedidosStatus.map((p) => ({ ...p, total: Number(p.total) })),
      comandas: { ...comandas, total: Number(comandas.total) },
      movimentos_por_origem: movimentos.map((m) => ({ ...m, soma_centavos: Number(m.soma_centavos) })),
      auditoria_por_alvo: auditoria, sequencias, marcos, clientes,
      convenio: { conveniados_devendo: convenio.conveniados_devendo, total_devido: Number(convenio.total_devido),
        conveniados_com_credito: convenio.conveniados_com_credito, total_credito: Number(convenio.total_credito) },
      etapas,
    };
    await c.query('ROLLBACK');
    return foto;
  } finally {
    await c.end().catch(() => {});
  }
}

function imprimir(f) {
  const L = [];
  const p = (s = '') => L.push(s);
  p(`=== Fotografia ${f.meta.rotulo ? `"${f.meta.rotulo}" ` : ''}· banco ${f.meta.banco} · PostgreSQL ${f.meta.postgres} · ${f.meta.em} (Brasília) · só leitura: ${f.meta.so_leitura}`);
  p('\n-- Tabelas (linhas · impressão digital)');
  for (const [t, v] of Object.entries(f.tabelas)) {
    const classe = ZERADAS.includes(t) ? 'sai ' : FICAM.includes(t) ? 'fica' : 'FORA';
    p(`  ${classe}  ${t.padEnd(22)} ${String(v.linhas).padStart(6)}  ${v.hash.slice(0, 12)}`);
  }
  p(`  Tabelas fora do roteiro: ${f.tabelas_fora_do_roteiro.length ? f.tabelas_fora_do_roteiro.join(', ') : 'nenhuma'}`);
  p('\n-- Cadastros (impressões digitais que não podem mudar com o zerar)');
  for (const [k, v] of Object.entries(f.cadastros)) p(`  ${k.padEnd(38)} n=${v.n}  ${v.hash.slice(0, 12)}`);
  p(`  loja: versão ${f.loja.versao} · ${f.loja.produtos} produtos · ${f.loja.categorias} categorias · formas no cardápio ${f.loja.formas_no_cardapio ?? '-'} · config ${f.loja.hash_config.slice(0, 12)} · cardápio ${f.loja.hash_cardapio.slice(0, 12)}`);
  p(`  usuários por perfil: ${f.usuarios.map((u) => `${u.perfil}=${u.n} (sessao_versao 0: ${u.sessao_versao_0})`).join(' · ')}`);
  p(`  Etapa 4 perfis: ${f.etapas.perfis ?? 'não existe'} · Etapa 5 formas_pagamento: ${f.etapas.formas_pagamento ? `${f.etapas.formas_pagamento.n} (${f.etapas.formas_pagamento.ativas} ativas)` : 'não existe'}`);
  p('\n-- Caixas e saldos (R$)');
  for (const k of f.caixas) p(`  #${k.id} ${String(k.papel ?? '-').padEnd(10)} ${k.tipo.padEnd(17)} ${k.ativo ? 'ativo     ' : 'desativado'} ${reais(k.saldo).padStart(10)}`);
  p(`  Soma: R$ ${reais(f.saldos.total_centavos)} (ativos R$ ${reais(f.saldos.ativos_centavos)}) · caixas com diferença saldo × movimentos: ${f.saldos.caixas_com_diferenca_saldo_x_movimentos}`);
  p('\n-- Abertos / em andamento');
  const a = f.abertos;
  p(`  dias (turnos) abertos: ${a.dias_abertos} (com marca nova: ${a.dias_abertos_nova}) · caixas abertos: ${a.caixas_abertos} · comandas abertas: ${a.comandas_abertas} (R$ ${a.comandas_abertas_total.toFixed(2)}) · pedidos em andamento: ${a.pedidos_em_andamento} (R$ ${a.pedidos_em_andamento_total.toFixed(2)})`);
  for (const s of f.sessoes_abertas) p(`  sessão aberta: caixa #${s.caixa} (${s.papel}) desde ${s.aberta_em}`);
  for (const t of f.turnos_abertos) p(`  turno aberto: #${t.id} desde ${t.aberto_em} · contabilidade ${t.contabilidade} · dias ${t.dias ?? '-'}`);
  p('\n-- Pedidos por situação');
  for (const s of f.pedidos_por_status) p(`  ${s.status.padEnd(12)} ${String(s.n).padStart(4)}  R$ ${s.total.toFixed(2).padStart(9)}  (#${s.menor_num} a #${s.maior_num})`);
  p(`  Comandas: ${f.comandas.n} (abertas ${f.comandas.abertas}) R$ ${f.comandas.total.toFixed(2)} · números ${f.comandas.menor_numero ?? '-'} a ${f.comandas.maior_numero ?? '-'}`);
  p('\n-- Movimentos por origem (soma em R$)');
  for (const m of f.movimentos_por_origem) p(`  ${m.origem.padEnd(18)} ${m.status.padEnd(9)} ${String(m.n).padStart(4)}  R$ ${reais(m.soma_centavos).padStart(9)}`);
  p(`  Auditoria por alvo: ${f.auditoria_por_alvo.map((x) => `${x.alvo}=${x.n}`).join(' · ') || 'vazia'}`);
  p('\n-- Sequências (próximo número)');
  for (const [n, s] of Object.entries(f.sequencias)) if (['pedidos_num', 'comandas_num'].includes(n)) p(`  ${n.padEnd(14)} last_value=${s.last_value} is_called=${s.is_called} → próximo ${s.proximo}`);
  p(`  (demais: ${Object.entries(f.sequencias).filter(([n]) => !['pedidos_num', 'comandas_num'].includes(n)).map(([n, s]) => `${n}→${s.proximo}`).join(', ')})`);
  p('\n-- Marcos');
  for (const m of f.marcos) p(`  ${m.nome.padEnd(20)} ${m.em}`);
  if (f.sobra) {
    p('\n-- O que sobra de propósito (conferir no Z2 e no Z8)');
    const sm = f.sobra.servico_mesa || {};
    p(`  serviço da mesa: ativo=${sm.ativo} bp=${sm.bp} modo=${sm.modo} · modo da taxa: ${sm.taxa_modo} · produtos sem cozinha: ${f.sobra.bebidas_sem_cozinha}`);
    for (const x of f.sobra.formas || []) p(`  forma ${String(x.codigo).padEnd(9)} ${x.ativa ? 'ativa     ' : 'desligada '} taxa ${(x.taxa_bp / 100).toFixed(2)}% + R$ ${(x.taxa_fixa / 100).toFixed(2)} · prazo ${x.prazo_dias} ${x.prazo_tipo} · caixas ${JSON.stringify(x.caixas)}`);
    for (const x of f.sobra.perfis || []) p(`  perfil ${String(x.nome).padEnd(10)} ${x.sistema ? `(sistema ${x.sistema}) ` : ''}${x.permissoes} permissões · vê valores: ${x.ve_valores} · teto ${x.teto ?? '-'} · pessoas ${x.pessoas}`);
  }
  if (f.indices) p(`  índices da versão final: ${f.indices.existem} de 10${f.indices.faltam.length ? ` · FALTAM: ${f.indices.faltam.join(', ')}` : ''}`);
  p('\n-- Clientes e convênio');
  p(`  clientes: ${f.clientes.n} (com convênio: ${f.clientes.com_convenio}) · conveniados devendo: ${f.convenio.conveniados_devendo} · total em aberto: R$ ${f.convenio.total_devido.toFixed(2)} · com crédito a favor: ${f.convenio.conveniados_com_credito ?? '-'} (R$ ${(f.convenio.total_credito ?? 0).toFixed(2)})`);
  return L.join('\n');
}

main().then((f) => {
  if (arquivoJson) fs.writeFileSync(arquivoJson, JSON.stringify(f, null, 2));
  if (soJson) console.log(JSON.stringify(f, null, 2));
  else { console.log(imprimir(f)); if (arquivoJson) console.log(`\n(JSON gravado em ${arquivoJson})`); }
}).catch((e) => { console.error('Erro na fotografia:', e.message); process.exit(1); });
