// Serviço da mesa (Etapa 5 · lote 6): a taxa de serviço dos garçons na conta da mesa.
//
// Configuração (config.mesa.servico, só o administrador muda): { ativo, bp, modo }.
//   • ativo: false por padrão (a publicação é neutra: nada muda até o dono ligar);
//   • bp: o percentual em pontos-base (1000 = 10%), de 0 a 3000;
//   • modo: 'incluso' (já vem na conta; o garçom pode retirar) ou 'opcional' (só entra se incluir).
// Na comanda: dados.servicoMesa = { aplicado, historico: [{ em, por, aplicado }] }. Retirar ou incluir NÃO pede motivo,
// só registra quem fez e quando (decisão do dono). Sem escolha, vale o modo.
// No fechamento (servicos.fecharComanda): total = consumo + serviço; o desconto é calculado sobre esse total e
// RATEADO na mesma proporção entre consumo e serviço (decisão do dono, seção 14); o serviço cobrado é dividido entre os
// pagamentos (centavos exatos) e cada parte entra no caixa numa linha à parte (chave :serv, categoria taxa_servico).
// Por garçom (decisão do dono): na proporção do que cada um LANÇOU. O que veio pelo QR (ou foi lançado por quem não é
// garçom: caixa, atendente, administrador) vai para quem fechou a conta, se for garçom; se quem fechou foi o caixa, fica
// dividido entre os garçons da mesa, na mesma proporção. Sem nenhum garçom: "Sem garçom". Atendente e administrador não recebem.
const { arred } = require('./util');
const { somaItens } = require('./regras');

const PADRAO = { ativo: false, bp: 1000, modo: 'incluso' };
const MODOS = ['incluso', 'opcional'];
const BP_MAX = 3000;
const cent = (v) => Math.round(Number(v || 0) * 100);
const loja = () => require('./loja'); // na hora: a loja carrega depois

/** A configuração limpa (o que vier de fora vira um valor válido) */
function limpar(s = {}) {
  const bp = Math.round(Number(s?.bp));
  return {
    ativo: s?.ativo === true,
    bp: Number.isFinite(bp) && bp >= 0 && bp <= BP_MAX ? bp : PADRAO.bp,
    modo: MODOS.includes(s?.modo) ? s.modo : PADRAO.modo,
  };
}
/** A configuração da loja agora */
const config = () => limpar(loja().obter()?.config?.mesa?.servico || PADRAO);

/** O serviço está aplicado nesta comanda? (desligado na loja: nunca) */
function aplicado(dados, cfg = config()) {
  if (!cfg.ativo) return false;
  const escolha = dados?.servicoMesa?.aplicado;
  return typeof escolha === 'boolean' ? escolha : cfg.modo === 'incluso';
}

/** O serviço de uma comanda aberta: { bp, valor (reais), aplicado } sobre o consumo (comanda.total) */
function daComanda(comanda, cfg = config()) {
  const ap = aplicado(comanda?.dados || comanda, cfg);
  const consumo = cent(comanda?.total);
  return { bp: cfg.bp, valor: ap ? arred(Math.round((consumo * cfg.bp) / 10000) / 100) : 0, aplicado: ap };
}

/** Divide um total em centavos na proporção dos pesos, com os centavos exatos (maior resto) */
function ratear(total, pesos) {
  const soma = pesos.reduce((s, p) => s + Math.max(0, p), 0);
  if (!(total > 0) || !(soma > 0)) return pesos.map(() => 0);
  const brutos = pesos.map((p) => (total * Math.max(0, p)) / soma);
  const partes = brutos.map(Math.floor);
  let falta = total - partes.reduce((s, x) => s + x, 0);
  const ordem = brutos.map((b, i) => [b - Math.floor(b), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (const [, i] of ordem) { if (falta <= 0) break; partes[i] += 1; falta -= 1; }
  return partes;
}

/**
 * Os pesos do serviço por garçom: [{ nome, peso }] (peso = centavos que ele lançou; '' = sem garçom).
 * fechou: { nome, perfil } de quem fechou a conta. perfilDe(nome): o perfil de uma pessoa da equipe (rodadas antigas, sem perfil).
 */
async function pesos(dados, fechou, perfilDe = async () => null) {
  const lancou = new Map();
  let semDono = 0;
  for (const r of dados?.rodadas || []) {
    const v = cent(somaItens(r.itens || []));
    if (!(v > 0)) continue;
    const perfil = r.perfil || (r.por !== 'qr' && r.por !== 'caixa' && r.quem ? await perfilDe(r.quem) : null);
    if (r.por !== 'qr' && perfil === 'garcom' && r.quem) lancou.set(r.quem, (lancou.get(r.quem) || 0) + v);
    else semDono += v;
  }
  if (semDono > 0) {
    if (fechou?.perfil === 'garcom' && fechou.nome) lancou.set(fechou.nome, (lancou.get(fechou.nome) || 0) + semDono);
    /* Quem fechou foi o caixa: a parte sem dono fica dividida entre os garçons da mesa na mesma proporção (os pesos não mudam) */
    else if (!lancou.size) lancou.set('', semDono);
  }
  return [...lancou].map(([nome, peso]) => ({ nome, peso }));
}

/** As partes de um serviço (centavos) por garçom: [{ nome, valor }] */
const partes = (valor, listaPesos) => {
  const p = listaPesos?.length ? listaPesos : [{ nome: '', peso: 1 }];
  const r = ratear(valor, p.map((x) => x.peso));
  return p.map((x, i) => ({ nome: x.nome, valor: r[i] })).filter((x) => x.valor > 0);
};

module.exports = { PADRAO, MODOS, BP_MAX, limpar, config, aplicado, daComanda, ratear, pesos, partes };
