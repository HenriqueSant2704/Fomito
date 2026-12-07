// Ensaio final do "caixa zerado" (07/12) · sobe a versão do sistema e simula o uso no fomito_ensaio, PELOS SERVIÇOS do
// próprio sistema (os mesmos que as rotas chamam), sem servidor HTTP no ar. Onde a regra mora na rota (perfil Cozinha sem
// valores, "Conferir saldos", Visão geral, Relatórios, cadastro de pessoa, serviço da mesa e taxa da forma), monta o app de
// rotas EM PROCESSO (test/ajuda-servidor.js, mesma ordem do src/server.js) numa porta efêmera, que fecha no fim. Nunca a 3000.
//
// Uso (na pasta do projeto), uma fase por vez:
//   node --env-file=C:/dev/Delivery/Fomito-sistema-real/.env docs/qualidade/ensaio/simular-uso.cjs subir         [--json <arq>]
//   ... simular-uso.cjs neon-sem-v3     prepara o fomito_ensaio como o Neon de hoje (sem o perfil Cozinha e o marco v3)
//   ... simular-uso.cjs uso             dia aberto: Frente, pedido com acréscimo, receber juntas, mesa com serviço,
//                                       convênio com crédito, perfil Cozinha; deixa 1 entrega em preparo e 1 mesa aberta
//   ... simular-uso.cjs fechar          Z2 pelo sistema: cancela/conclui os pedidos, fecha as mesas, fecha os caixas e o dia
//   ... simular-uso.cjs primeiro-dia    depois do zerar: abre com troco, Frente #1001, pedido, comanda #2001, receber juntas,
//                                       conferir saldos, Visão geral × Relatórios × Total de vendas; fecha o dia
//   ... simular-uso.cjs conferir        só confere (saldos, Visão geral × Relatórios), sem gravar
//
// Segurança: só o fomito_ensaio em 127.0.0.1:5443 (_conexao.cjs; current_database() conferido pelo pg e de novo pelo pool do
// sistema); wa_auth precisa estar vazia; WHATSAPP_SIMULAR=1, ESTOQUE=0, MODO_DEMO vazio, JWT_SECRET aleatório desta execução.
// Não imprime URL, senha, celular nem nome de cliente real (os clientes e pessoas criados aqui têm "(ensaio)" no nome).
'use strict';

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { Client } = require('pg');
const { BANCO_ENSAIO, urlPara, conferirBancoDoEnsaio, falhar } = require('./_conexao.cjs');

const PROJETO = path.resolve(__dirname, '..', '..', '..');
const src = (m) => require(path.join(PROJETO, 'src', m));
const args = process.argv.slice(2);
const fase = args[0];
const arqJson = (() => { const i = args.indexOf('--json'); return i >= 0 ? args[i + 1] : null; })();
const FASES = ['subir', 'neon-sem-v3', 'uso', 'fechar', 'primeiro-dia', 'conferir'];
if (!FASES.includes(fase)) falhar(`fase inválida. Use uma de: ${FASES.join(', ')}.`);

/* Produtos do cardápio da cópia (Grupo 3 Irmãos). As bebidas saem da cozinha como no passo E de D15 (fase "uso") */
const LANCHE = 3034; // Hambúrguer Caseiro, R$ 14,99 (vai para a cozinha)
const AGUA = 3084; // Água 510 ml, R$ 3,00
const AGUA_GAS = 3085; // Água com gás 510 ml, R$ 4,00
const ZERO = 3065; // Heineken zero álcool, R$ 9,00
const BEBIDAS = [AGUA, AGUA_GAS, ZERO];
const TEL_CONV = '62999990002'; // conveniado de ensaio (criado aqui)
const CPF_CONV = '52998224725'; // CPF de teste (válido pelo dígito, usado nos testes automáticos)
const TEL_ENTREGA = '62988887777';

const c2 = (v) => Math.round(Number(v) * 100);
const r2 = (c) => (Math.round(c) / 100).toFixed(2);
let n = 0;
const chave = () => `ensaio-${Date.now()}-${++n}`;
const resumo = { fase, inicio: new Date().toISOString(), passos: [], numeros: {} };
async function passo(nome, fn) {
  const t0 = Date.now();
  try {
    const r = await fn();
    const ms = Date.now() - t0;
    resumo.passos.push({ nome, ok: true, ms, ...(r && typeof r === 'object' && !Array.isArray(r) ? { r } : r !== undefined ? { r } : {}) });
    console.log(`✓ ${nome} (${ms} ms)${r !== undefined ? `  ${JSON.stringify(r)}` : ''}`);
    return r;
  } catch (e) {
    resumo.passos.push({ nome, ok: false, erro: `${e.status || ''} ${e.message}`.trim() });
    console.error(`✗ ${nome}: ${e.status || ''} ${e.message}`);
    throw e;
  }
}
const espera = async (fn, status, texto) => {
  try { await fn(); } catch (e) {
    if (e.status !== status || (texto && !texto.test(e.message))) throw new Error(`esperava ${status}${texto ? ` ${texto}` : ''}, veio ${e.status} ${e.message}`);
    return `${e.status} ${e.message}`;
  }
  throw new Error(`esperava recusa ${status}, mas passou`);
};

(async () => {
  /* ---------- 1. Banco certo antes de carregar o sistema ---------- */
  const url = urlPara(BANCO_ENSAIO);
  const k = new Client({ connectionString: url, application_name: 'fomito-ensaio-simular' });
  await k.connect();
  await conferirBancoDoEnsaio(k, url);
  const wa = (await k.query('SELECT count(*)::int AS n FROM wa_auth')).rows[0].n;
  await k.end();
  if (wa !== 0) falhar('wa_auth do fomito_ensaio não está vazia: nada foi feito.');
  Object.assign(process.env, { DATABASE_URL: url, JWT_SECRET: `ensaio-local-${crypto.randomBytes(16).toString('hex')}`, TZ: 'America/Sao_Paulo',
    WHATSAPP_SIMULAR: '1', ESTOQUE: '0', MODO_DEMO: '' });
  delete process.env.DATABASE_URL_TESTE;
  const db = src('db');
  const { rows: [b] } = await db.query('SELECT current_database() AS banco');
  if (b.banco !== BANCO_ENSAIO) falhar('o pool do sistema não está no fomito_ensaio.');

  let sv = null;
  try {
    if (fase === 'subir') await subir(db);
    else if (fase === 'neon-sem-v3') await neonSemV3(db);
    else {
      await src('loja').carregar();
      if (fase === 'uso') await uso(db);
      else if (fase === 'fechar') await fechar(db);
      else if (fase === 'primeiro-dia') await primeiroDia(db);
      if (['uso', 'fechar', 'primeiro-dia', 'conferir'].includes(fase)) {
        sv = await app(db);
        await conferir(db, sv, fase);
      }
    }
    resumo.ok = true;
  } catch (e) {
    resumo.ok = false;
    resumo.erro = e.message;
    process.exitCode = 1;
  } finally {
    if (sv) await sv.fechar();
    if (arqJson) fs.writeFileSync(arqJson, JSON.stringify(resumo, null, 2));
    await db.pool.end().catch(() => {});
    setTimeout(() => process.exit(process.exitCode || 0), 300).unref?.();
  }
})().catch((e) => { console.error('Erro:', e.message); process.exit(1); });

/* ---------- subir: o mesmo que o server.js faz antes do listen, com o tempo de cada parte ---------- */
async function subir(db) {
  const t = {};
  let t0 = Date.now();
  await db.query(fs.readFileSync(path.join(PROJETO, 'src', 'schema.sql'), 'utf8'));
  t.schema_ms = Date.now() - t0; t0 = Date.now();
  await src('loja').carregar();
  t.loja_ms = Date.now() - t0; t0 = Date.now();
  const p = await src('permissoes').preparar();
  t.permissoes_ms = Date.now() - t0; t0 = Date.now();
  await src('caixa').preparar();
  t.caixa_ms = Date.now() - t0; t0 = Date.now();
  const f = await src('formas').preparar();
  t.formas_ms = Date.now() - t0;
  const { criarAdminInicial } = src('setup-db');
  const admin = await criarAdminInicial();
  const log = [];
  if (p.migrou) log.push(`✓ Perfil "Atendente" criado com ${p.migrou.permissoes.length} permissões (o acesso de hoje)`);
  if (f) log.push(`✓ Formas de pagamento cadastradas (${f.formas}); o cardápio e os caixas continuam iguais`);
  resumo.numeros = { ...t, permissoes: { migrou: !!p.migrou, prontos: p.prontos, ligados: p.ligados, cozinha: p.cozinha }, formas: f || null, adminCriado: admin, linhasDoLog: log };
  console.log(JSON.stringify(resumo.numeros, null, 2));
}

/* ---------- neon-sem-v3: o fomito_ensaio como o Neon de hoje (produção sem a 852f24c: sem o perfil Cozinha nem o marco
   permissoes_v3_perfil_cozinha, e os perfis sem "Ver valores dos pedidos"), para ensaiar o marco novo na subida ---------- */
async function neonSemV3(db) {
  const r = await db.tx(async (c) => {
    const { rows: [x] } = await c.query('SELECT current_database() AS banco');
    if (x.banco !== BANCO_ENSAIO) throw new Error('banco errado');
    const { rows: coz } = await c.query("SELECT p.id, (SELECT count(*)::int FROM usuarios u WHERE u.perfil_id = p.id) AS pessoas FROM perfis p WHERE lower(nome) = 'cozinha'");
    if (coz.some((p) => p.pessoas > 0)) throw new Error('o perfil Cozinha tem pessoas ligadas: não apago');
    const apagados = (await c.query("DELETE FROM perfis WHERE lower(nome) = 'cozinha'")).rowCount;
    const semValores = (await c.query("UPDATE perfis SET permissoes = array_remove(permissoes, 'pedidos.valores') WHERE 'pedidos.valores' = ANY(permissoes) RETURNING nome")).rows.map((p) => p.nome).sort();
    const marco = (await c.query("DELETE FROM caixa_marcos WHERE nome = 'permissoes_v3_perfil_cozinha'")).rowCount;
    return { perfilCozinhaApagado: apagados, chaveTiradaDe: semValores, marcoV3Apagado: marco };
  });
  resumo.numeros = r;
  console.log(JSON.stringify(r));
}

/* ---------- pessoas (objetos como os da sessão; as permissões vêm dos perfis do banco) ---------- */
async function pessoas(db) {
  const perfil = async (nome) => (await db.query('SELECT id, permissoes, teto_ajuste FROM perfis WHERE nome = $1', [nome])).rows[0];
  const caixa = await perfil('Caixa');
  const gerente = await perfil('Gerente');
  const { rows: [adm] } = await db.query("SELECT id, usuario FROM usuarios WHERE perfil = 'admin' ORDER BY id LIMIT 1");
  return {
    ADMIN: { id: adm.id, usuario: adm.usuario, nome: 'Dono (ensaio)', perfil: 'admin' },
    CAIXA: { usuario: 'ensaio-caixa', nome: 'Caixa (ensaio)', perfil: 'atendente', perfilId: caixa.id, permissoes: caixa.permissoes, teto: null },
    GERENTE: { usuario: 'ensaio-gerente', nome: 'Gerente (ensaio)', perfil: 'atendente', perfilId: gerente.id, permissoes: gerente.permissoes, teto: Number(gerente.teto_ajuste) },
    GARCOM: { usuario: 'ensaio-garcom', nome: 'Garçom (ensaio)', perfil: 'garcom' },
  };
}
const idDo = async (db, papel) => (await db.query('SELECT id FROM caixa_contas WHERE papel = $1 AND ativo ORDER BY id LIMIT 1', [papel])).rows[0]?.id;
const saldo = async (db, id) => Number((await db.query('SELECT saldo FROM caixa_contas WHERE id = $1', [id])).rows[0].saldo);
const turnoAberto = async (db) => (await db.query('SELECT id, dados FROM caixas WHERE aberto')).rows[0];
const comandaAberta = async (db, mesa) => (await db.query('SELECT * FROM comandas WHERE mesa = $1 AND aberta', [mesa])).rows[0];
const pedidoNum = async (db, num) => src('servicos').pedidoDaLinha((await db.query('SELECT * FROM pedidos WHERE num = $1', [num])).rows[0]);
const valorDoPedido = (p) => Math.round(c2(p.total) - (p.ajustePedido ? c2(p.ajustePedido.valor) : 0)) / 100;
const mesaComServico = (m) => (c2(m.total) + Math.round(c2(m.total) * 0.1)) / 100; // serviço 10% incluso

/* ---------- app de rotas em processo (porta efêmera), com cookie assinado pelo JWT_SECRET desta execução ---------- */
async function app(db) {
  const jwt = require('jsonwebtoken');
  const { subir: subirApp } = require(path.join(PROJETO, 'test', 'ajuda-servidor.js'));
  const sv = await subirApp(db);
  const cookieDe = (id) => `fomito_sessao=${jwt.sign({ id }, process.env.JWT_SECRET)}`;
  sv.api = async (metodo, url, id, corpo) => {
    const r = await sv.chamar(metodo, `/api${url}`, { corpo, cookie: id ? cookieDe(id) : undefined, headers: { 'X-Forwarded-For': '10.77.0.1' } });
    return { status: r.status, corpo: r.json };
  };
  return sv;
}

/* ---------- uso: um dia de loja com a versão final ---------- */
async function uso(db) {
  const s = src('servicos');
  const loja = src('loja');
  const { ADMIN, CAIXA, GARCOM } = await pessoas(db);
  const gaveta = await idDo(db, 'gaveta');
  const sv = await app(db);
  const api = sv.api;
  const num = resumo.numeros;
  try {
    await passo('dia aberto (o da cópia, marcado "nova") com a gaveta aberta', async () => {
      const t = await turnoAberto(db);
      if (!t) throw new Error('a cópia não tem dia aberto');
      const ses = (await db.query('SELECT caixa FROM caixa_sessoes WHERE aberta ORDER BY caixa')).rows.map((x) => x.caixa);
      return { turno: t.id, contabilidade: t.dados.contabilidade || '(sem marca)', dia: t.dados.dia, sessoesAbertas: ses };
    });

    /* Configuração pelo administrador (fica depois do zerar: é o que o Z2 e o Z8 conferem) */
    await passo('Cardápio: 3 bebidas sem cozinha (como o passo E do D15)', async () => {
      const card = structuredClone(loja.obter().cardapio);
      const antes = loja.obter().versao;
      card.produtos = card.produtos.map((p) => (BEBIDAS.includes(p.id) ? { ...p, cozinha: false } : p));
      await loja.salvarCardapio(card);
      return { versaoAntes: antes, versaoDepois: loja.obter().versao };
    });
    await passo('Configurações: serviço da mesa ligado, 10% incluso (PUT /config/servico)', async () => {
      const r = await api('PUT', '/config/servico', ADMIN.id, { ativo: true, bp: 1000, modo: 'incluso' });
      if (r.status !== 200) throw new Error(`${r.status} ${JSON.stringify(r.corpo)}`);
      return r.corpo;
    });
    await passo('Formas: crédito com taxa 1,99% + R$ 0,50 e prazo de 30 dias (PUT /financeiro/formas/credito)', async () => {
      const r = await api('PUT', '/financeiro/formas/credito', ADMIN.id, { nome: 'Cartão de crédito', taxaBp: 199, taxaFixa: 50, prazoDias: 30, prazoTipo: 'corridos' });
      if (r.status !== 200) throw new Error(`${r.status} ${JSON.stringify(r.corpo)}`);
      src('formas').invalidar?.();
      return (await db.query("SELECT taxa_bp, taxa_fixa, prazo_dias FROM formas_pagamento WHERE codigo = 'credito'")).rows[0];
    });
    let cozinha;
    await passo('Equipe: pessoa nova com o perfil Cozinha (POST /usuarios)', async () => {
      const { rows: [p] } = await db.query("SELECT id FROM perfis WHERE nome = 'Cozinha'");
      const r = await api('POST', '/usuarios', ADMIN.id, { nome: 'Cozinha (ensaio)', usuario: 'ensaio-cozinha', senha: crypto.randomBytes(9).toString('base64url'), perfil: 'atendente', perfilId: p.id });
      if (r.status !== 200) throw new Error(`${r.status} ${JSON.stringify(r.corpo)}`);
      cozinha = (await db.query("SELECT id, perfil_id FROM usuarios WHERE usuario = 'ensaio-cozinha'")).rows[0];
      return { perfilId: cozinha.perfil_id };
    });

    let v1;
    await passo('Frente: 2 águas + 1 Heineken zero = R$ 15,00 em Pix R$ 5,00 + dinheiro R$ 10,00 (recebido R$ 20,00)', async () => {
      v1 = await s.venderNaFrente({ itens: [{ id: AGUA, qtd: 2 }, { id: ZERO, qtd: 1 }], pagamentos: [{ forma: 'pix', valor: 5 }, { forma: 'dinheiro', valor: 10, recebido: 20 }], esperado: 15, chave: chave() }, CAIXA.nome, 'atendente', CAIXA);
      return { pedido: v1.num, total: v1.total, troco: v1.trocoDado };
    });

    let ret;
    await passo('Pedido de retirada (painel): 1 Hambúrguer Caseiro', async () => {
      ret = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Retirada (ensaio)', itens: [[LANCHE, 1]] }, { equipe: true, por: CAIXA.nome, perfil: 'atendente', usuario: CAIXA });
      return { pedido: ret.num, total: ret.total };
    });
    await passo('Cozinha: /estado sem valores; Iniciar e Marcar pronto pela rota; receber recusado (403)', async () => {
      const e = await api('GET', '/estado', cozinha.id);
      if (e.status !== 200) throw new Error(`/estado ${e.status}`);
      const p = (e.corpo.pedidos || []).find((x) => x.num === ret.num);
      const proib = ['total', 'preco', 'pag', 'troco', 'pagamentos', 'pagoCom', 'recebido', 'ajusteValor', 'ajustePedido', 'acrescimos', 'recebidoJunto', 'convenio', 'forma', 'cobrado'];
      const chaves = new Set();
      const varrer = (v) => { if (Array.isArray(v)) v.forEach(varrer); else if (v && typeof v === 'object') for (const [kk, x] of Object.entries(v)) { chaves.add(kk); varrer(x); } };
      varrer(e.corpo.pedidos); varrer(e.corpo.comandas);
      const achadas = proib.filter((x) => chaves.has(x));
      if (!p || !p.semValores || achadas.length) throw new Error(`pedido sem valores? ${!!p?.semValores}; chaves com valor: ${achadas.join(', ')}`);
      const a1 = await api('POST', `/pedidos/${ret.num}/avancar`, cozinha.id, { de: 'novo' });
      const a2 = await api('POST', `/pedidos/${ret.num}/avancar`, cozinha.id, { de: 'preparo' });
      const pg = await api('POST', `/pedidos/${ret.num}/pagar`, cozinha.id, { forma: 'pix', esperado: 14.99 });
      if (a1.status !== 200 || a2.status !== 200 || pg.status !== 403) throw new Error(`avançar ${a1.status}/${a2.status}, pagar ${pg.status}`);
      return { perfilNome: e.corpo.sessao?.perfilNome, permissoes: e.corpo.sessao?.permissoes, semValores: true, clientes: (e.corpo.clientes || []).length, iniciar: a1.status, pronto: a2.status, pagar: `${pg.status} ${pg.corpo?.error}` };
    });
    await passo('Frente: acrescentar 1 água na retirada pronta (acrescimos)', async () => {
      await s.reservarRecebimento({ pedido: ret.num }, CAIXA);
      await s.acrescentarNaRetirada(ret.num, { itens: [{ id: AGUA, qtd: 1 }], chave: chave() }, CAIXA.nome, CAIXA);
      await s.liberarRecebimento({ pedido: ret.num }, CAIXA);
      const p = await pedidoNum(db, ret.num);
      return { total: p.total, acrescimos: (p.acrescimos || []).length };
    });

    await passo('Mesa 5 (garçom): 1 Hambúrguer + 1 Heineken zero, com o serviço ligado', async () => {
      await s.lancarNaComanda(5, [{ id: LANCHE, qtd: 1 }, { id: ZERO, qtd: 1 }], { nome: 'Mesa 5 (ensaio)', por: 'garcom', quem: GARCOM.nome, usuario: GARCOM });
      const m = await comandaAberta(db, 5);
      return { total: m.total, comServico: mesaComServico(m) };
    });
    let juntas;
    await passo('Receber juntas: retirada + mesa 5, crédito R$ 30,00 (com taxa) + dinheiro', async () => {
      const p = await pedidoNum(db, ret.num);
      const m = await comandaAberta(db, 5);
      const vp = valorDoPedido(p);
      const vm = mesaComServico(m);
      const total = c2(vp) + c2(vm);
      const din = total - 3000;
      juntas = await s.receberJuntas({
        contas: [{ tipo: 'pedido', id: ret.num, esperado: vp }, { tipo: 'mesa', id: 5, esperado: vm, abertaEm: m.dados.abertaEm }],
        pagamentos: [{ forma: 'credito', valor: 30 }, { forma: 'dinheiro', valor: din / 100, recebido: Math.ceil(din / 1000) * 10 }], chave: chave(),
      }, CAIXA.nome, 'atendente', CAIXA);
      const taxa = (await db.query("SELECT count(*)::int AS n, COALESCE(sum(valor),0)::int AS v FROM caixa_movimentos WHERE origem = 'taxa' AND status = 'ativo'")).rows[0];
      const partes = (await db.query("SELECT count(*)::int AS n FROM caixa_movimentos WHERE detalhes->'taxa' ? 'parte'")).rows[0].n;
      const mesa = juntas.contas.find((x) => x.tipo === 'mesa');
      return { total: r2(total), comanda: mesa?.comanda?.numero, taxaLancada: r2(taxa.v), movimentosTaxa: taxa.n, fatiasComTaxaParte: partes };
    });

    let vConv;
    await passo('Convênio: cadastro (ensaio), Frente no convênio 2 águas R$ 6,00, mesa 6 com R$ 5,00 no convênio', async () => {
      await s.definirConvenio(TEL_CONV, { ativo: true, cpf: CPF_CONV, limite: 100, diaFechamento: 10, empresa: 'Oficina (ensaio)', nome: 'Conveniado (ensaio)' }, ADMIN.nome);
      vConv = await s.venderNaFrente({ itens: [{ id: AGUA, qtd: 2 }], telefone: TEL_CONV, pagamentos: [{ forma: 'convenio' }], esperado: 6, chave: chave() }, CAIXA.nome, 'atendente', CAIXA);
      await s.lancarNaComanda(6, [{ id: AGUA_GAS, qtd: 2 }], { nome: 'Mesa 6 (ensaio)', por: 'garcom', quem: GARCOM.nome, usuario: GARCOM });
      const m6 = await comandaAberta(db, 6);
      const t6 = mesaComServico(m6);
      const f = await s.fecharComanda(6, { pagamentos: [{ forma: 'convenio', valor: 5, telefone: TEL_CONV }, { forma: 'pix', valor: Math.round(c2(t6) - 500) / 100 }], esperado: t6, abertaEm: m6.dados.abertaEm }, CAIXA.nome, 'atendente', CAIXA);
      const ex = await s.extratoConvenio(TEL_CONV);
      return { frente: vConv.num, comanda6: f.numero, totalMesa6: t6, devido: ex.devido };
    });
    await passo('Convênio: acerto de R$ 8,00 com R$ 3,00 de desconto (admin) e tirar a venda da Frente → crédito', async () => {
      const recusa = await espera(() => s.receberConvenio(TEL_CONV, { valor: 8, forma: 'dinheiro', recebido: 10, desconto: { motivo: 'acerto do mês (ensaio)' }, chave: chave() }, CAIXA.nome, 'atendente', CAIXA), 403);
      await s.receberConvenio(TEL_CONV, { valor: 8, forma: 'dinheiro', recebido: 10, desconto: { motivo: 'acerto do mês (ensaio)' }, chave: chave() }, ADMIN.nome, 'admin', ADMIN);
      const quitado = (await s.extratoConvenio(TEL_CONV)).devido;
      const r = await s.estornarConvenio(TEL_CONV, { num: vConv.num, motivo: 'lançado errado (ensaio)' }, ADMIN.nome);
      const { rows: [p] } = await db.query("SELECT dados->'estornoConvenio' AS e FROM pedidos WHERE num = $1", [vConv.num]);
      return { recusaSemPermissao: recusa, devidoDepoisDoAcerto: quitado, credito: r.credito, devido: r.devido, descontoDevolvido: p.e?.descontoDevolvido ?? null };
    });

    /* O que fica em aberto para o Z2 (fase "fechar") e para os testes de recusa do bloco */
    let ent;
    await passo('Fica em aberto: entrega em preparo (a Cozinha iniciou) e mesa 7 com 1 água', async () => {
      ent = await s.criarPedido({ modo: 'entrega', painel: true, cliente: 'Entrega (ensaio)', telefone: TEL_ENTREGA, rua: 'Rua A', numero: '10', bairro: 'Centro', itens: [[LANCHE, 1]], pag: 'dinheiro', troco: 50 },
        { equipe: true, por: CAIXA.nome, perfil: 'atendente', usuario: CAIXA });
      const a = await api('POST', `/pedidos/${ent.num}/avancar`, cozinha.id, { de: 'novo' });
      if (a.status !== 200) throw new Error(`Cozinha iniciar ${a.status}`);
      await s.lancarNaComanda(7, [{ id: AGUA, qtd: 1 }], { nome: 'Mesa 7 (ensaio)', por: 'garcom', quem: GARCOM.nome, usuario: GARCOM });
      return { entrega: ent.num, status: (await pedidoNum(db, ent.num)).status, mesa7: (await comandaAberta(db, 7))?.total };
    });
    num.gaveta = r2(await saldo(db, gaveta));
  } finally {
    await sv.fechar();
  }
}

/* ---------- fechar: o Z2 pelo sistema ---------- */
async function fechar(db) {
  const s = src('servicos');
  const { ADMIN, CAIXA } = await pessoas(db);
  await passo('Pedidos em andamento: cancelar (o que não foi pago) ou concluir', async () => {
    const { rows } = await db.query("SELECT num, status, dados FROM pedidos WHERE status NOT IN ('concluido','cancelado') ORDER BY num");
    const feitos = [];
    for (const p of rows) {
      await s.cancelarPedido(p.num, ADMIN.nome, 'Fim do ensaio (Z2)', { usuario: ADMIN });
      feitos.push(`#${p.num} ${p.status} → cancelado`);
    }
    return feitos;
  });
  await passo('Mesas abertas: fechar com pagamento (dinheiro)', async () => {
    const { rows } = await db.query('SELECT * FROM comandas WHERE aberta ORDER BY mesa');
    const feitos = [];
    for (const m of rows) {
      const t = mesaComServico(m);
      const f = await s.fecharComanda(m.mesa, { pagamentos: [{ forma: 'dinheiro', valor: t, recebido: Math.ceil(t) }], esperado: t, abertaEm: m.dados.abertaEm }, CAIXA.nome, 'atendente', CAIXA);
      feitos.push(`mesa ${m.mesa} → comanda #${f.numero} R$ ${t.toFixed(2)}`);
    }
    return feitos;
  });
  await passo('Caixas abertos: fechar todos (contado = o esperado); o último fecha o dia', async () => {
    const { rows } = await db.query('SELECT s.caixa, k.nome FROM caixa_sessoes s JOIN caixa_contas k ON k.id = s.caixa WHERE s.aberta ORDER BY s.caixa');
    const feitos = [];
    for (const x of rows) {
      const contado = (await saldo(db, x.caixa)) / 100;
      const f = await s.fecharUmCaixa({ caixa: x.caixa, contado, obs: 'Fim do ensaio (Z2)' }, ADMIN.nome, ADMIN);
      if (f.recontar) throw new Error(`caixa ${x.caixa} pediu recontagem`);
      feitos.push({ caixa: x.caixa, contado, diferenca: f.diferenca, fechouDia: f.fechouDia });
    }
    return feitos;
  });
  await passo('Nada aberto (as quatro da 3.3)', async () => {
    const { rows: [x] } = await db.query(`SELECT (SELECT count(*) FROM caixas WHERE aberto)::int AS dias, (SELECT count(*) FROM caixa_sessoes WHERE aberta)::int AS caixas,
      (SELECT count(*) FROM comandas WHERE aberta)::int AS comandas, (SELECT count(*) FROM pedidos WHERE status NOT IN ('concluido','cancelado'))::int AS pedidos`);
    if (Object.values(x).some(Boolean)) throw new Error(JSON.stringify(x));
    return x;
  });
}

/* ---------- primeiro dia depois do zerar ---------- */
async function primeiroDia(db) {
  const s = src('servicos');
  const loja = src('loja');
  const { ADMIN, CAIXA, GARCOM } = await pessoas(db);
  const gaveta = await idDo(db, 'gaveta');
  const num = resumo.numeros;
  await passo('Abrir o caixa: troco R$ 150,00 contado, motivo "Início da operação"', async () => {
    const semMotivo = await espera(() => s.abrirCaixas({ caixas: [{ id: gaveta, contado: 150 }] }, ADMIN.nome, ADMIN), 400);
    const r = await s.abrirCaixas({ caixas: [{ id: gaveta, contado: 150, motivo: 'Início da operação' }] }, ADMIN.nome, ADMIN);
    const t = await turnoAberto(db);
    return { recusaSemMotivo: semMotivo, novoDia: r.novoDia, turno: t.id, contabilidade: t.dados.contabilidade, gaveta: r2(await saldo(db, gaveta)) };
  });
  const card = loja.obter().cardapio.produtos;
  if (!BEBIDAS.every((id) => card.find((p) => p.id === id)?.cozinha === false)) throw new Error('as bebidas do ensaio voltaram para a cozinha');
  let v;
  await passo('Frente: 1 Heineken zero + 1 água = R$ 12,00 em dinheiro (recebido R$ 20,00)', async () => {
    v = await s.venderNaFrente({ itens: [{ id: ZERO, qtd: 1 }, { id: AGUA, qtd: 1 }], pagamentos: [{ forma: 'dinheiro', valor: 12, recebido: 20 }], esperado: 12, chave: chave() }, CAIXA.nome, 'atendente', CAIXA);
    num.primeiraVendaFrente = v.num;
    if (v.num !== 1001) throw new Error(`a primeira venda foi #${v.num}, não #1001`);
    return { pedido: v.num, total: v.total, troco: v.trocoDado };
  });
  let p;
  await passo('Pedido de retirada (painel): 2 Hambúrgueres, até pronto', async () => {
    p = await s.criarPedido({ modo: 'local', painel: true, cliente: 'Retirada (ensaio)', itens: [[LANCHE, 2]] }, { equipe: true, por: CAIXA.nome, perfil: 'atendente', usuario: CAIXA });
    for (const de of ['novo', 'preparo']) await s.avancarPedido(p.num, { de }, ADMIN.nome, 'admin', ADMIN);
    return { pedido: p.num, total: p.total };
  });
  await passo('Mesa 3: 1 Hambúrguer + 2 águas, fechada em Pix → comanda', async () => {
    await s.lancarNaComanda(3, [{ id: LANCHE, qtd: 1 }, { id: AGUA, qtd: 2 }], { nome: 'Mesa 3 (ensaio)', por: 'garcom', quem: GARCOM.nome, usuario: GARCOM });
    const m = await comandaAberta(db, 3);
    const t = mesaComServico(m);
    const f = await s.fecharComanda(3, { pagamentos: [{ forma: 'pix', valor: t }], esperado: t, abertaEm: m.dados.abertaEm }, CAIXA.nome, 'atendente', CAIXA);
    num.primeiraComanda = f.numero;
    if (f.numero !== 2001) throw new Error(`a primeira comanda foi #${f.numero}, não #2001`);
    return { comanda: f.numero, total: t };
  });
  await passo('Receber juntas: a retirada + mesa 4 (1 Heineken zero), crédito com taxa + dinheiro', async () => {
    await s.lancarNaComanda(4, [{ id: ZERO, qtd: 1 }], { nome: 'Mesa 4 (ensaio)', por: 'garcom', quem: GARCOM.nome, usuario: GARCOM });
    const m = await comandaAberta(db, 4);
    const pp = await pedidoNum(db, p.num);
    const vp = valorDoPedido(pp);
    const vm = mesaComServico(m);
    const total = c2(vp) + c2(vm);
    const j = await s.receberJuntas({
      contas: [{ tipo: 'pedido', id: p.num, esperado: vp }, { tipo: 'mesa', id: 4, esperado: vm, abertaEm: m.dados.abertaEm }],
      pagamentos: [{ forma: 'credito', valor: 20 }, { forma: 'dinheiro', valor: (total - 2000) / 100, recebido: Math.ceil((total - 2000) / 1000) * 10 }], chave: chave(),
    }, CAIXA.nome, 'atendente', CAIXA);
    return { total: r2(total), comanda: j.contas.find((x) => x.tipo === 'mesa')?.comanda?.numero, pedido: p.num };
  });
  num.gavetaAntesDeFechar = r2(await saldo(db, gaveta));
}

/* ---------- conferir: "Conferir saldos", Visão geral × Relatórios × Total de vendas dos turnos de hoje ---------- */
async function conferir(db, sv, rotulo) {
  const { ADMIN } = await pessoas(db);
  const pagamentos = src('caixa/pagamentos');
  const contas = require(path.join(PROJETO, 'public', 'compartilhado', 'js', 'contas-caixa.js'));
  const api = sv.api;
  const out = {};
  await passo(`[${rotulo}] Conferir saldos (GET /financeiro/conferir)`, async () => {
    const r = await api('GET', '/financeiro/conferir', ADMIN.id);
    if (r.status !== 200) throw new Error(`${r.status} ${JSON.stringify(r.corpo)}`);
    out.diferencas = r.corpo.diferencas;
    if (r.corpo.diferencas.length) throw new Error(`diferenças: ${JSON.stringify(r.corpo.diferencas)}`);
    return r.corpo;
  });
  await passo(`[${rotulo}] Visão geral (hoje) × Relatórios × Total de vendas dos turnos`, async () => {
    const vg = await api('GET', '/visao-geral?periodo=hoje', ADMIN.id);
    if (vg.status !== 200) throw new Error(`visão geral ${vg.status} ${JSON.stringify(vg.corpo)}`);
    const nn = vg.corpo.numeros;
    const q = `periodo=personalizado&de=${vg.corpo.periodo.de}&ate=${vg.corpo.periodo.ate}`;
    const rel = async (tipo) => { const r = await api('GET', `/financeiro/relatorios/${tipo}?${q}`, ADMIN.id); if (r.status !== 200) throw new Error(`relatório ${tipo} ${r.status} ${JSON.stringify(r.corpo)}`); return r.corpo; };
    const rv = await rel('vendas'); const rd = await rel('descontos'); const rs = await rel('servico'); const rf = await rel('formas');
    const { rows: turnos } = await db.query("SELECT * FROM caixas WHERE (dados->>'dia') BETWEEN $1 AND $2 ORDER BY id", [vg.corpo.periodo.de, vg.corpo.periodo.ate]);
    let totalTurnos = 0;
    for (const t of turnos) totalTurnos += c2(contas.resumoVendas(await pagamentos.listaDoTurno(db, t)).vendas);
    const falhas = [];
    const confere = (ok, msg) => { if (!ok) falhas.push(msg); };
    confere(nn.faturamento === rv.totais.vendas, `VG ${nn.faturamento} × Vendas ${rv.totais.vendas}`);
    confere(nn.descontos === rv.totais.descontos && nn.descontos === rd.totais.descontos, `descontos VG ${nn.descontos} × Vendas ${rv.totais.descontos} × Descontos ${rd.totais.descontos}`);
    confere(nn.servico === rs.total, `serviço VG ${nn.servico} × relatório ${rs.total}`);
    confere(Object.values(nn.canais).reduce((a, x) => a + x.valor, 0) === nn.faturamento, 'canais × faturamento');
    confere(vg.corpo.grafico.pontos.reduce((a, x) => a + x.valor, 0) === nn.faturamento, 'gráfico × faturamento');
    confere(totalTurnos === nn.faturamento, `Total de vendas dos turnos ${totalTurnos} × VG ${nn.faturamento}`);
    const taxaLancada = (await db.query("SELECT COALESCE(sum(valor),0)::int AS v FROM caixa_movimentos WHERE origem = 'taxa' AND status = 'ativo'")).rows[0].v;
    const r = { periodo: vg.corpo.periodo, faturamento: r2(nn.faturamento), pedidos: nn.pedidos, descontos: r2(nn.descontos), servico: r2(nn.servico), cancelados: nn.cancelados,
      totalTurnos: r2(totalTurnos), turnos: turnos.map((t) => t.id), relVendas: r2(rv.totais.vendas), relServico: r2(rs.total), taxaFormas: r2(rf.taxa || 0), taxaLancadaNoCaixa: r2(taxaLancada) };
    out.vg = r;
    if (falhas.length) throw new Error(`não bate: ${falhas.join(' | ')}`);
    return r;
  });
  resumo.numeros.conferencia = out;
}
