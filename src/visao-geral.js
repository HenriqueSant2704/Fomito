// Visão geral (redesenho de 07/12, decisão do dono): "o que está acontecendo agora e como está o dia".
// GET /api/visao-geral?periodo=hoje|ontem|7dias|30dias (Visão geral: tela.visao_geral).
//
// Os números vêm de src/caixa/vendas.js, a mesma conta do Total de vendas e de Relatórios › Vendas. Cada período é
// comparado com o mesmo período da semana anterior: Hoje × o mesmo dia da semana passada (até a mesma hora), Ontem × o
// mesmo dia da semana passada, 7 dias × os 7 anteriores, 30 dias × os 30 anteriores. Tudo em CENTAVOS.
// A faixa "Agora" (pedidos e mesas) vem do /estado, que a tela já recebe a cada 3 segundos.
const loja = require('./loja');
const permissoes = require('./permissoes');
const vendas = require('./caixa/vendas');
const { periodo, somarDias, hojeDaLoja } = require('./caixa/dinheiro');

const PERIODOS = ['hoje', 'ontem', '7dias', '30dias'];
const SEMANA = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
const SEMANA_CURTA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const diaSemana = (d) => new Date(`${d}T12:00:00Z`).getUTCDay();
const dataCurta = (d) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
/** "sábado passado", "sexta passada" */
const passado = (d) => { const s = diaSemana(d); return `${SEMANA[s]} ${s === 0 || s === 6 ? 'passado' : 'passada'}`; };
const horaTexto = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const horaDoTexto = (t) => (/^\d{1,2}:\d{2}$/.test(String(t || '')) ? Number(String(t).split(':')[0]) : null);

/** O período escolhido e o de comparação (com o rótulo de cada um) */
function periodos(nome, agora = new Date()) {
  const atual = periodo({ periodo: PERIODOS.includes(nome) ? nome : 'hoje' }, agora);
  const n = vendas.diasEntre(atual.de, atual.ate);
  const passo = n === 1 ? 7 : n;
  const anterior = { de: somarDias(atual.de, -passo), ate: somarDias(atual.ate, -passo) };
  anterior.rotulo = n === 1 ? passado(anterior.de) : `${n} dias anteriores`;
  return { atual, anterior, dias: n };
}

/** Gráfico: por hora (um dia) ou por dia (7 e 30 dias), cada ponto com o da comparação */
function grafico({ atual, anterior, dias }, a, b, { hoje, agoraMin, cardapio }) {
  if (dias === 1) {
    /* Da abertura (ou da 1ª venda) até o fechamento (ou a última venda), nos dois dias */
    const horas = [...a.numeros.vendas, ...b.numeros.vendas].map((v) => Math.floor(vendas.minutoDoDia(v.hora, v.data) / 60));
    const abre = horaDoTexto(cardapio.lanchonete?.abre);
    let fecha = horaDoTexto(cardapio.lanchonete?.fecha);
    if (abre != null && fecha != null && fecha <= abre) fecha += 24; // fecha depois da meia-noite
    const agoraH = hoje ? Math.floor(agoraMin / 60) : null;
    const de = Math.min(...[abre, agoraH, ...horas].filter((h) => h != null), 23);
    const ate = Math.max(de + 1, ...[fecha, agoraH, ...horas].filter((h) => h != null));
    const pa = vendas.porHora(a.numeros, de, ate, a.preparos);
    const pb = vendas.porHora(b.numeros, de, ate, b.preparos);
    return {
      por: 'hora',
      pontos: pa.map((x, i) => ({
        rotulo: `${x.hora % 24}h`, titulo: `${x.hora % 24}h às ${(x.hora + 1) % 24}h`,
        valor: x.valor, pedidos: x.pedidos, ticket: x.ticket, preparo: x.preparo,
        ...(hoje && x.hora > agoraH ? { futuro: true } : {}),
        anterior: { valor: pb[i].valor, pedidos: pb[i].pedidos },
      })),
    };
  }
  const pa = vendas.porDia(a.numeros, atual, a.preparos);
  const pb = vendas.porDia(b.numeros, anterior, b.preparos);
  return {
    por: 'dia',
    pontos: pa.map((x, i) => ({
      rotulo: dias <= 7 ? SEMANA_CURTA[diaSemana(x.data)] : dataCurta(x.data), titulo: `${SEMANA_CURTA[diaSemana(x.data)]}, ${dataCurta(x.data)}`, data: x.data,
      valor: x.valor, pedidos: x.pedidos, ticket: x.ticket, preparo: x.preparo,
      anterior: { titulo: `${SEMANA_CURTA[diaSemana(pb[i].data)]}, ${dataCurta(pb[i].data)}`, valor: pb[i].valor, pedidos: pb[i].pedidos },
    })),
  };
}

/** Os números que a tela mostra de um período. Sem o "por forma" (revisão de 07/12): a tela não usa, e a parte em dinheiro
    revela o esperado da gaveta a quem não vê os saldos (o mesmo cuidado de vendido, pix e credito em permissoes.js) */
const resumo = (x) => ({
  faturamento: x.numeros.total, pedidos: x.numeros.pedidos, ticket: x.numeros.ticket, preparo: x.preparo,
  canais: x.numeros.canais, descontos: x.numeros.descontos, servico: x.numeros.servico,
  cancelados: { qtd: x.cancelados.qtd, valor: x.cancelados.valor },
});

/** "Fechamento chegou" nos convênios: quantos e a soma do que venceu (só para quem vê Convênios) */
async function fechamentoChegou() {
  const lista = await require('./servicos').listarConvenios();
  const chegou = lista.filter((c) => Number(c.vencido) > 0.005);
  return { qtd: chegou.length, valor: chegou.reduce((s, c) => s + vendas.c100(c.vencido), 0) };
}

/** Os números de um período, iguais para todos (sem o que depende de quem pede) */
async function numerosDoPeriodo(nome, agora = new Date()) {
  /* "Hoje" é o dia da loja (src/turno.js), o mesmo do caixa aberto: quem fecha depois da meia-noite continua no dia.
     periodo() (src/caixa/dinheiro.js) já conta pelo dia da loja, como os Relatórios e as Movimentações */
  const ps = periodos(String(nome || 'hoje'), agora);
  const hoje = ps.atual.nome === 'hoje';
  const agoraMin = vendas.minutoDoDia(agora.getTime(), hojeDaLoja(agora));
  /* Cada período é lido uma vez só (revisão de 07/12). Hoje: a comparação vai até a mesma hora, com o corte feito em memória
     sobre o que já foi lido (o dia da semana passada inteiro fica só na linha do gráfico) */
  const [ba, bb] = await Promise.all([vendas.carregar(ps.atual), vendas.carregar(ps.anterior)]);
  const a = vendas.calcular(ba);
  const b = vendas.calcular(bb);
  const comparar = hoje ? vendas.calcular(bb, { ateMinuto: agoraMin }) : b;
  const g = grafico(ps, a, b, { hoje, agoraMin, cardapio: loja.obter().cardapio });
  const comPreparo = g.pontos.filter((x) => x.preparo != null);
  const pico = comPreparo.reduce((m, x) => (!m || x.preparo > m.preparo ? x : m), null);
  return {
    periodo: { nome: ps.atual.nome, de: ps.atual.de, ate: ps.atual.ate },
    anterior: { de: ps.anterior.de, ate: ps.anterior.ate, rotulo: ps.anterior.rotulo, ...(hoje ? { ateHora: horaTexto(agoraMin) } : {}) },
    numeros: resumo(a),
    comparacao: resumo(comparar),
    grafico: g,
    preparoPico: pico && comPreparo.length > 1 ? { rotulo: g.por === 'hora' ? `às ${pico.rotulo}` : pico.titulo, minutos: pico.preparo } : null,
    categorias: a.categorias.map(({ produtos: _p, ...k }) => k),
    maisVendidos: a.maisVendidos,
  };
}

async function visaoGeral(q = {}, usuario = null, agora = new Date()) {
  return { ...(await numerosDoPeriodo(q.periodo, agora)), convenios: permissoes.pode(usuario, 'tela.convenios') ? await fechamentoChegou() : null };
}

/* ---------- A rota guarda o resultado por uns 30 segundos (revisão de 07/12) ----------
   Várias telas abertas na Visão geral pedem os mesmos números. Cada período fica guardado por GUARDA ms e é jogado fora
   quando chega um aviso de mudança (src/avisos.js: toda rota que grava avisa as telas). */
const GUARDA = 30000;
const guardados = new Map(); // chave → { em, versao, promessa }
function guardado(chave, fazer) {
  const versao = require('./avisos').versao();
  const x = guardados.get(chave);
  if (x && x.versao === versao && Date.now() - x.em < GUARDA) return x.promessa;
  const promessa = fazer();
  guardados.set(chave, { em: Date.now(), versao, promessa });
  promessa.catch(() => guardados.delete(chave));
  return promessa;
}
async function visaoGeralGuardada(q = {}, usuario = null) {
  const nome = PERIODOS.includes(String(q.periodo)) ? String(q.periodo) : 'hoje';
  const base = await guardado(`p:${nome}`, () => numerosDoPeriodo(nome));
  const convenios = permissoes.pode(usuario, 'tela.convenios') ? await guardado('convenios', fechamentoChegou) : null;
  return { ...base, convenios };
}

module.exports = { visaoGeral, visaoGeralGuardada, periodos, PERIODOS, GUARDA };
