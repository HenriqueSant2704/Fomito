// Fomito · Conferência "depois" do caixa zerado (ROTEIRO-CAIXA-ZERADO.md 3.6), por duas fotografias JSON.
// Não acessa banco: compara antes.json × depois.json (gerados por fotografia.cjs --json) e diz PASSOU/FALHOU item a item.
// Uso: node docs/qualidade/ensaio/conferir-depois.cjs antes.json depois.json [--clientes-apagados N] [--sem-recomecar-numeracao]
'use strict';

const fs = require('fs');

const [, , a, b, ...resto] = process.argv;
if (!a || !b) { console.error('Uso: conferir-depois.cjs antes.json depois.json [--clientes-apagados N] [--sem-recomecar-numeracao]'); process.exit(2); }
const iC = resto.indexOf('--clientes-apagados');
const apagados = iC >= 0 ? Number(resto[iC + 1]) : 0;
const recomeca = !resto.includes('--sem-recomecar-numeracao');
const A = JSON.parse(fs.readFileSync(a, 'utf8'));
const D = JSON.parse(fs.readFileSync(b, 'utf8'));

const itens = [];
const conf = (nome, ok, detalhe) => itens.push({ nome, ok: !!ok, detalhe });
const lin = (f, t) => (f.tabelas[t] ? f.tabelas[t].linhas : null);
const hash = (f, t) => (f.tabelas[t] ? f.tabelas[t].hash : null);

// 1. Movimento zerado
const ZERADAS = ['pedidos', 'comandas', 'caixas', 'caixa_sessoes', 'caixa_movimentos', 'caixa_repasses', 'caixa_anexos', 'caixa_meses', 'avaliacoes', 'convenio_pagamentos'];
for (const t of ZERADAS) conf(`${t} = 0`, lin(D, t) === 0, `${lin(A, t)} → ${lin(D, t)}`);

// 2. Caixas cadastrados: antes − histórico, saldo 0, cadastro igual (sem a coluna saldo)
const histAntes = A.caixas.filter((k) => k.papel === 'historico').length;
conf('caixa_contas = antes − histórico', lin(D, 'caixa_contas') === lin(A, 'caixa_contas') - histAntes, `${lin(A, 'caixa_contas')} → ${lin(D, 'caixa_contas')} (histórico antes: ${histAntes})`);
conf('nenhum "Histórico do caixa antigo" depois', !D.caixas.some((k) => k.papel === 'historico'), '');
conf('todos os saldos = 0', D.caixas.every((k) => k.saldo === 0) && D.saldos.total_centavos === 0, `soma R$ ${(A.saldos.total_centavos / 100).toFixed(2)} → R$ ${(D.saldos.total_centavos / 100).toFixed(2)}`);
conf('saldo × movimentos sem diferença', D.saldos.caixas_com_diferenca_saldo_x_movimentos === 0, `${D.saldos.caixas_com_diferenca_saldo_x_movimentos} caixa(s) com diferença`);
conf('cadastro dos caixas intacto (sem saldo/histórico)', A.cadastros.caixa_contas_sem_saldo_sem_historico.hash === D.cadastros.caixa_contas_sem_saldo_sem_historico.hash,
  `n=${A.cadastros.caixa_contas_sem_saldo_sem_historico.n} → ${D.cadastros.caixa_contas_sem_saldo_sem_historico.n}`);

// 3. Marcos: os de antes + caixa_zerado_v1
const nomesA = A.marcos.map((m) => m.nome);
const nomesD = D.marcos.map((m) => m.nome);
conf('marcos = antes + caixa_zerado_v1', nomesD.length === nomesA.length + 1 && nomesA.every((n) => nomesD.includes(n)) && nomesD.includes('caixa_zerado_v1') && !nomesA.includes('caixa_zerado_v1'),
  `${nomesA.join(', ')} → ${nomesD.join(', ')}`);
conf('marcos de antes intactos (conteúdo)', A.cadastros.marcos_sem_zerado.hash === D.cadastros.marcos_sem_zerado.hash, '');

// 4. Auditoria: só conta/categoria (intactas) + 1 linha "zerar"
conf('auditoria = a que fica (conta, categoria, forma, config…) + 1 (zerar)', lin(D, 'caixa_auditoria') === A.cadastros.auditoria_que_fica.n + 1, `${lin(A, 'caixa_auditoria')} → ${lin(D, 'caixa_auditoria')} (ficam ${A.cadastros.auditoria_que_fica.n})`);
conf('auditoria que fica intacta', A.cadastros.auditoria_que_fica.hash === D.cadastros.auditoria_que_fica.hash, '');

// 5. Cadastros e configuração iguais
for (const t of ['usuarios', 'mesas', 'caixa_categorias', 'loja', 'imagens', 'estoque_itens', 'wa_auth', 'perfis', 'formas_pagamento']) {
  if (!A.tabelas[t] && !D.tabelas[t]) continue;
  conf(`${t} intacta`, hash(A, t) === hash(D, t) && lin(A, t) === lin(D, t), `${lin(A, t)} → ${lin(D, t)}`);
}
conf('versão da loja igual', A.loja.versao === D.loja.versao, `${A.loja.versao} → ${D.loja.versao}`);
conf('cardápio: produtos e categorias iguais', A.loja.produtos === D.loja.produtos && A.loja.categorias === D.loja.categorias, `${D.loja.produtos} produtos, ${D.loja.categorias} categorias`);
conf('usuários por perfil iguais', JSON.stringify(A.usuarios) === JSON.stringify(D.usuarios), D.usuarios.map((u) => `${u.perfil}=${u.n}`).join(' '));

// 6. Clientes
conf(`clientes = antes − ${apagados}`, lin(D, 'clientes') === lin(A, 'clientes') - apagados, `${lin(A, 'clientes')} → ${lin(D, 'clientes')}`);
if (!apagados) conf('clientes intactos (conteúdo)', hash(A, 'clientes') === hash(D, 'clientes'), '');

// 7. Numeração
if (recomeca) {
  conf('próximo pedido #1001', D.sequencias.pedidos_num?.proximo === 1001, `${A.sequencias.pedidos_num?.proximo} → ${D.sequencias.pedidos_num?.proximo}`);
  conf('próxima comanda #2001', D.sequencias.comandas_num?.proximo === 2001, `${A.sequencias.comandas_num?.proximo} → ${D.sequencias.comandas_num?.proximo}`);
} else {
  conf('numeração mantida', D.sequencias.pedidos_num?.proximo === A.sequencias.pedidos_num?.proximo && D.sequencias.comandas_num?.proximo === A.sequencias.comandas_num?.proximo, '');
}

// 8. Nada aberto, convênio zerado, sem tabela fora do roteiro
conf('nada aberto', Object.entries(D.abertos).every(([, v]) => Number(v) === 0), JSON.stringify(D.abertos));
conf('convênio em aberto = R$ 0,00', D.convenio.total_devido === 0 && D.convenio.conveniados_devendo === 0, `R$ ${A.convenio.total_devido.toFixed(2)} → R$ ${D.convenio.total_devido.toFixed(2)}`);
conf('sem tabela fora do roteiro', D.tabelas_fora_do_roteiro.length === 0, D.tabelas_fora_do_roteiro.join(', '));

// 9. Ensaio final (07/12): o que sobra de propósito fica igual; crédito de convênio some; índices da versão final no lugar
if (A.sobra && D.sobra) {
  conf('formas: taxa, prazo e caixas iguais (sobra de propósito)', JSON.stringify(A.sobra.formas) === JSON.stringify(D.sobra.formas), (D.sobra.formas || []).map((x) => `${x.codigo} ${x.taxa_bp}bp+${x.taxa_fixa}`).join(' '));
  conf('serviço da mesa e modo da taxa iguais (sobra de propósito)', JSON.stringify(A.sobra.servico_mesa) === JSON.stringify(D.sobra.servico_mesa), JSON.stringify(D.sobra.servico_mesa));
  conf('perfis iguais (sobra de propósito)', JSON.stringify(A.sobra.perfis) === JSON.stringify(D.sobra.perfis), (D.sobra.perfis || []).map((x) => `${x.nome}:${x.pessoas}`).join(' '));
}
if (D.convenio.total_credito !== undefined) conf('crédito de convênio = R$ 0,00', D.convenio.total_credito === 0 && D.convenio.conveniados_com_credito === 0, `R$ ${(A.convenio.total_credito ?? 0).toFixed(2)} → R$ ${D.convenio.total_credito.toFixed(2)}`);
if (D.indices) conf('índices da versão final (10)', D.indices.faltam.length === 0 && D.indices.existem === 10, D.indices.faltam.join(', '));

const falhas = itens.filter((i) => !i.ok);
console.log(`Conferência depois do caixa zerado · "${A.meta.rotulo}" (${A.meta.em}) × "${D.meta.rotulo}" (${D.meta.em}) · ${D.meta.banco}`);
for (const i of itens) console.log(`  ${i.ok ? 'PASSOU' : 'FALHOU'}  ${i.nome}${i.detalhe ? `  (${i.detalhe})` : ''}`);
console.log(falhas.length ? `RESULTADO: FALHOU (${falhas.length} de ${itens.length})` : `RESULTADO: PASSOU (${itens.length} de ${itens.length})`);
process.exit(falhas.length ? 1 : 0);
