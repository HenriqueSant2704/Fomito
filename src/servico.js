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

/** A configuração limpa (o que vier de fora vira um valor válido). ligadoEm (lote 9b): quando o serviço foi ligado */
function limpar(s = {}) {
  const bp = Math.round(Number(s?.bp));
  return {
    ativo: s?.ativo === true,
    bp: Number.isFinite(bp) && bp >= 0 && bp <= BP_MAX ? bp : PADRAO.bp,
    modo: MODOS.includes(s?.modo) ? s.modo : PADRAO.modo,
    ...(Number(s?.ligadoEm) > 0 ? { ligadoEm: Number(s.ligadoEm) } : {}),
  };
}

/** Lote 9b (revisão): PUT /config/servico recusa o que estiver fora da faixa, em vez de voltar a 10% em silêncio */
function validar(corpo = {}) {
  const { falhar } = require('./util');
  if ('ativo' in corpo && typeof corpo.ativo !== 'boolean') falhar(400, 'Informe se o serviço da mesa está ligado.');
  if ('bp' in corpo && !(Number.isInteger(corpo.bp) && corpo.bp >= 0 && corpo.bp <= BP_MAX)) falhar(400, 'O percentual do serviço precisa estar entre 0% e 30%.');
  if ('modo' in corpo && !MODOS.includes(corpo.modo)) falhar(400, 'Escolha como o serviço entra na conta: incluído ou opcional.');
}
/** A configuração da loja agora */
const config = () => limpar(loja().obter()?.config?.mesa?.servico || PADRAO);

/**
 * O serviço está aplicado nesta comanda? (desligado na loja: nunca)
 * Lote 9b (revisão): a comanda guarda o estado dela (dados.servicoMesa.aplicado) quando abre com o serviço ligado e a
 * cada escolha. Trocar o modo depois não muda as comandas já abertas. Sem nada guardado: só vale o modo se a comanda abriu
 * depois que o serviço foi ligado (uma comanda aberta antes de ligar não ganha serviço sozinha).
 */
function aplicado(dados, cfg = config()) {
  if (!cfg.ativo) return false;
  const escolha = dados?.servicoMesa?.aplicado;
  if (typeof escolha === 'boolean') return escolha;
  if (cfg.ligadoEm && Number(dados?.abertaEm) > 0 && Number(dados.abertaEm) < cfg.ligadoEm) return false;
  return cfg.modo === 'incluso';
}
/** O estado do serviço para gravar numa comanda que abre agora (null: serviço desligado) */
/* Lote 10b (revisão final): grava também o percentual (bp): mudar o percentual com a mesa aberta não muda a conta dela */
const aoAbrir = (cfg = config()) => (cfg.ativo ? { aplicado: cfg.modo === 'incluso', modo: cfg.modo, bp: cfg.bp, historico: [] } : null);

/** O percentual da comanda: o gravado nela (lote 10b) ou, sem ele (comanda aberta antes), o da loja */
const bpDa = (dados, cfg = config()) => (Number.isInteger(dados?.servicoMesa?.bp) && dados.servicoMesa.bp >= 0 && dados.servicoMesa.bp <= BP_MAX ? dados.servicoMesa.bp : cfg.bp);

/** O serviço de uma comanda aberta: { bp, valor (reais), aplicado } sobre o consumo (comanda.total) */
function daComanda(comanda, cfg = config()) {
  const ap = aplicado(comanda?.dados || comanda, cfg);
  const consumo = cent(comanda?.total);
  const bp = bpDa(comanda?.dados || comanda, cfg);
  return { bp, valor: ap ? arred(Math.round((consumo * bp) / 10000) / 100) : 0, aplicado: ap };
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
 * Os pesos do serviço por garçom: [{ nome, usuario?, peso }] (peso = centavos que ele lançou; nome '' = sem garçom).
 * Lote 9b: com o login (usuario) quando se sabe (rodada nova ou a equipe pelo nome): o relatório agrupa pelo login e
 * mostra o nome atual, mesmo que o garçom seja renomeado (decisão do dono, seção 8).
 * fechou: { nome, perfil, usuario } de quem fechou a conta. perfilDe(nome): { perfil, usuario } (ou só o perfil) de uma
 * pessoa da equipe (rodadas antigas, sem perfil nem login).
 */
async function pesos(dados, fechou, perfilDe = async () => null) {
  const lancou = new Map();
  const somar = (nome, usuario, v) => {
    const k = usuario ? `u:${usuario.toLowerCase()}` : `n:${nome}`;
    const atual = lancou.get(k) || { nome, ...(usuario ? { usuario } : {}), peso: 0 };
    atual.peso += v;
    lancou.set(k, atual);
  };
  let semDono = 0;
  for (const r of dados?.rodadas || []) {
    const v = cent(somaItens(r.itens || []));
    if (!(v > 0)) continue;
    let perfil = r.perfil || null;
    let login = r.login || null;
    if (r.por !== 'qr' && r.por !== 'caixa' && r.quem && (!perfil || !login)) {
      const x = await perfilDe(r.quem);
      if (!perfil) perfil = typeof x === 'string' ? x : x?.perfil || null;
      if (!login && x && typeof x === 'object') login = x.usuario || null;
    }
    if (r.por !== 'qr' && perfil === 'garcom' && r.quem) somar(r.quem, login, v);
    else semDono += v;
  }
  if (semDono > 0) {
    if (fechou?.perfil === 'garcom' && fechou.nome) somar(fechou.nome, fechou.usuario || null, semDono);
    /* Quem fechou foi o caixa: a parte sem dono fica dividida entre os garçons da mesa na mesma proporção (os pesos não mudam) */
    else if (!lancou.size) somar('', null, semDono);
  }
  return [...lancou.values()];
}

/** As partes de um serviço (centavos) por garçom: [{ nome, usuario?, valor }] */
const partes = (valor, listaPesos) => {
  const p = listaPesos?.length ? listaPesos : [{ nome: '', peso: 1 }];
  const r = ratear(valor, p.map((x) => x.peso));
  return p.map((x, i) => ({ nome: x.nome, ...(x.usuario ? { usuario: x.usuario } : {}), valor: r[i] })).filter((x) => x.valor > 0);
};

module.exports = { PADRAO, MODOS, BP_MAX, limpar, validar, config, aplicado, aoAbrir, daComanda, ratear, pesos, partes };
