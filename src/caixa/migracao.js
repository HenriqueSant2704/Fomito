// Migração única (fase 2): os caixas do dia de antes (tabela caixas) viram sessões e movimentos do caixa novo.
//   • Cada caixa antigo vira uma sessão da Gaveta do balcão (quem abriu, quem fechou, deveria ter, contado,
//     diferença e motivo), com os pagamentos dele. Cada bolsa vira uma sessão da bolsa da pessoa.
//   • O que não é dinheiro físico (Pix e cartão) e o que saiu da gaveta (sangria, e a diferença entre um
//     fechamento e a abertura seguinte) vai para o caixa "Histórico do caixa antigo", que fica desativado.
//     Assim Cofre, Conta Pix / Banco e Maquininha começam do zero na virada (decisão 5 do plano) e a gaveta
//     começa com o que ficou no último fechamento.
//   • Roda uma vez só (marco "migracao_fase2" em caixa_marcos). Caixa antigo aberto na hora da troca:
//     a gaveta e as bolsas ficam abertas no caixa novo e continuam dali.
const db = require('../db');
const turno = require('../turno');
const mov = require('./movimentos');
const sessoes = require('./sessoes');
const ponte = require('./ponte');
const { repassar } = require('./repasses');

const MARCO = 'migracao_fase2';
const cent = ponte.cent;

async function criarHistorico(c) {
  const { rows: [ja] } = await c.query("SELECT id FROM caixa_contas WHERE papel = 'historico'");
  if (ja) return ja.id;
  const { rows: [k] } = await c.query(
    `INSERT INTO caixa_contas (nome, tipo, controla_sessao, permite_negativo, atendente, papel, ordem, obs)
     VALUES ('Histórico do caixa antigo', 'outro', false, true, false, 'historico', 999,
       'Criado na troca para o caixa novo: o Pix, o cartão e o dinheiro que saiu da gaveta antes da troca. Não recebe lançamentos novos.')
     RETURNING id`);
  return k.id;
}

/** Leva o saldo do caixa (gaveta ou bolsa) até "valor", trocando a diferença com o Histórico */
async function igualar(c, conta, valor, { historico, data, em, por, descricao }) {
  const dif = valor - Number(conta.saldo);
  if (!dif) return;
  const h = await mov.travarCaixa(c, historico);
  const [o, d] = dif > 0 ? [h, conta] : [conta, h];
  /* Entre um fechamento e a abertura seguinte: fora de sessão (só a migração faz isso) */
  await repassar(c, { origem: o.id, destino: d.id, valor: Math.abs(dif), data, descricao, por, criadoEm: em, livre: true }, { [o.id]: o, [d.id]: d });
}

async function fecharSessaoSeAberta(c, conta, { contado, motivo, por, em, extra }) {
  if (!(await sessoes.aberta(c, conta.id))) return;
  await sessoes.fechar(c, conta, { contado: contado ?? Number(conta.saldo), motivo, por, em, livre: true, extra: { migrado: true, ...extra } });
}

async function migrarCaixa(c, linha, historico) {
  const t = { id: linha.id, dados: linha.dados };
  const d = linha.dados;
  const abertoEm = Number(d.abertoEm) || new Date(linha.aberto_em).getTime();
  const dia = d.dia || d.dias?.[0] || turno.diaDaLoja(abertoEm);
  const por = d.por || 'Caixa antigo';
  const ctx = { historico, data: dia, em: abertoEm, por };

  /* Gaveta: abre com o dinheiro inicial daquele dia */
  let gaveta = await ponte.contaPorPapel(c, 'gaveta');
  await fecharSessaoSeAberta(c, gaveta, { por, em: abertoEm });
  gaveta = await ponte.contaPorPapel(c, 'gaveta');
  await igualar(c, gaveta, cent(d.fundo), { ...ctx, descricao: 'Caixa antigo: diferença entre o fechamento anterior e esta abertura' });
  await sessoes.abrir(c, gaveta, { contado: cent(d.fundo), por, dia, em: abertoEm, livre: true, dados: { turno: linha.id, migrado: true } });

  /* Bolsas: abrem com o troco daquele dia */
  const eventos = [];
  for (const [tipo, chave] of [['motoboy', 'motoboys'], ['garcom', 'garcons']]) {
    for (const [nome, b] of Object.entries(d[chave] || {})) {
      const conta = await ponte.bolsa(c, tipo, nome);
      const em = Number(b.definidoEm) || abertoEm;
      await fecharSessaoSeAberta(c, conta, { por, em });
      await igualar(c, conta, cent(b.fundo), { ...ctx, em, descricao: `Caixa antigo: troco da bolsa de ${nome}` });
      const fresca = await mov.travarCaixa(c, conta.id);
      if (!(await sessoes.aberta(c, conta.id))) await sessoes.abrir(c, fresca, { contado: cent(b.fundo), por: b.por || por, dia, em, livre: true, dados: { troco: cent(b.fundo), migrado: true } });
      else await sessoes.atualizarDados(c, conta.id, { troco: cent(b.fundo) });
      if (b.fechamento) eventos.push({ hora: Number(b.fechamento.em) || 0, bolsa: { tipo, nome, f: b.fechamento } });
    }
  }
  for (const m of d.movimentos || []) eventos.push({ hora: Number(m.hora) || 0, m });
  eventos.sort((a, b) => a.hora - b.hora);

  for (const e of eventos) {
    if (e.m) { await ponte.espelhar(c, t, e.m, { migrar: { historico } }); continue; }
    const { tipo, nome, f } = e.bolsa;
    const conta = await ponte.bolsa(c, tipo, nome);
    await ponte.garantirSessao(c, conta, { dia, por, em: e.hora, livre: true });
    await sessoes.fechar(c, await mov.travarCaixa(c, conta.id), { contado: cent(f.contado), motivo: f.obs || (cent(f.contado) !== Number(conta.saldo) ? 'Conferência do caixa antigo' : ''), por: f.por || por, em: e.hora, livre: true,
      extra: { migrado: true, cartao: f.cartao || null, obs: f.obs || '', ficou: cent(f.contado), passouGaveta: 0 } });
  }

  if (linha.aberto) return; // continua aberto: a gaveta e as bolsas seguem abertas no caixa novo
  const fechadoEm = Number(d.fechadoEm) || new Date(linha.fechado_em || linha.aberto_em).getTime();
  const { rows: bolsasAbertas } = await c.query("SELECT k.id FROM caixa_contas k JOIN caixa_sessoes s ON s.caixa = k.id AND s.aberta WHERE k.papel = 'bolsa'");
  for (const b of bolsasAbertas) await fecharSessaoSeAberta(c, await mov.travarCaixa(c, b.id), { por: d.fechadoPor || por, em: fechadoEm });
  gaveta = await ponte.contaPorPapel(c, 'gaveta');
  const contado = d.contado == null ? Number(gaveta.saldo) : cent(d.contado);
  await sessoes.fechar(c, gaveta, { contado, motivo: d.obs || (contado !== Number(gaveta.saldo) ? 'Fechamento do caixa antigo' : ''), por: d.fechadoPor || por, em: fechadoEm, livre: true,
    extra: { turno: linha.id, migrado: true, cartao: d.cartao || null, obs: d.obs || '' } });
}

/** Roda a migração se ainda não rodou. Devolve um resumo (ou null se já tinha rodado). */
async function migrar() {
  return db.tx(async (c) => {
    await c.query('LOCK TABLE caixa_marcos IN EXCLUSIVE MODE'); // dois servidores subindo juntos: só um migra
    const { rows: ja } = await c.query('SELECT 1 FROM caixa_marcos WHERE nome = $1', [MARCO]);
    if (ja.length) return null;
    const { rows: antigos } = await c.query('SELECT id, aberto, dados, aberto_em, fechado_em FROM caixas ORDER BY aberto_em, id');
    let historico = null;
    if (antigos.length) {
      historico = await criarHistorico(c);
      for (const linha of antigos) await migrarCaixa(c, linha, historico);
      await c.query('UPDATE caixa_contas SET ativo = false WHERE id = $1', [historico]);
    }
    const resumo = { caixas: antigos.length, abertos: antigos.filter((x) => x.aberto).length, historico };
    await c.query('INSERT INTO caixa_marcos (nome, dados) VALUES ($1, $2)', [MARCO, resumo]);
    const dif = await mov.conferir(c);
    if (dif.length) throw new Error(`Migração do caixa: saldo não bate em ${dif.map((x) => x.nome).join(', ')}`);
    return resumo;
  });
}

module.exports = { migrar, MARCO };
