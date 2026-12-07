// Dinheiro e datas do caixa novo.
//   • Dinheiro sempre em CENTAVOS (número inteiro): R$ 12,50 = 1250. Nunca conta com vírgula.
//   • "Hoje", "ontem" e "mês atual" são do fuso da loja (America/Sao_Paulo), não do servidor.
const { falhar } = require('../util');

const FUSO = 'America/Sao_Paulo';

/** Valor em centavos que veio da tela: precisa ser inteiro. */
function centavos(v, { podeZero = false, podeNegativo = false } = {}) {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  if (!Number.isSafeInteger(n)) return NaN;
  if (!podeNegativo && n < 0) return NaN;
  if (!podeZero && n === 0) return NaN;
  return n;
}

/** "R$ 1.250,75" (para mensagens de erro do servidor) */
const reais = (c) => `R$ ${(Number(c) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Dia (AAAA-MM-DD) no fuso da loja. 23:30 do dia 31 continua sendo dia 31. */
const dia = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: FUSO, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

/**
 * O dia da loja agora (AAAA-MM-DD): o dia do caixa, que vira no meio do tempo em que a loja fica fechada (src/turno.js;
 * sem horário, às 5h). Decisão do dono para o caixa: entre a meia-noite e a virada, "hoje" ainda é o dia anterior.
 * É o "hoje" dos filtros de período (Relatórios, Movimentações, Fechamentos), o mesmo da Visão geral.
 */
const hojeDaLoja = (agora = new Date()) => dia(new Date(new Date(agora).getTime() - require('../turno').virada() * 60000));

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const diaValido = (t) => DIA.test(String(t || '')) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`)) && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;

/** Soma dias a um AAAA-MM-DD (sem fuso: é só o calendário) */
function somarDias(t, n) {
  const d = new Date(`${t}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Período dos filtros: hoje | ontem | 7dias | 30dias | mes | mes_anterior | personalizado (de/até).
 * Sem nada, é hoje. "Hoje" é o dia da loja (revisão de 07/12: antes era o do relógio, e entre a meia-noite e a virada
 * os Relatórios e as Movimentações mostravam o dia novo vazio, enquanto o caixa e a Visão geral estavam no anterior).
 */
function periodo({ periodo: nome, de, ate } = {}, agora = new Date()) {
  const hoje = hojeDaLoja(agora);
  const [a, m] = hoje.split('-').map(Number);
  const primeiro = (ano, mes) => `${ano}-${String(mes).padStart(2, '0')}-01`;
  switch (nome) {
    case 'ontem': { const o = somarDias(hoje, -1); return { de: o, ate: o, nome }; }
    case '7dias': return { de: somarDias(hoje, -6), ate: hoje, nome };
    case '30dias': return { de: somarDias(hoje, -29), ate: hoje, nome };
    case 'mes': return { de: primeiro(a, m), ate: hoje, nome };
    case 'mes_anterior': {
      const [aa, mm] = m === 1 ? [a - 1, 12] : [a, m - 1];
      return { de: primeiro(aa, mm), ate: somarDias(primeiro(a, m), -1), nome };
    }
    case 'personalizado': {
      if (!diaValido(de) || !diaValido(ate)) falhar(400, 'Escolha as datas De e Até.');
      if (de > ate) falhar(400, 'A data De precisa ser antes da data Até.');
      return { de, ate, nome };
    }
    default: return { de: hoje, ate: hoje, nome: 'hoje' };
  }
}

/* ---------- Dias úteis (Etapa 5 · lote 4: prazo de recebimento) ----------
   Feriados bancários nacionais: os fixos e os móveis pela Páscoa (Carnaval segunda e terça, Sexta-feira Santa e
   Corpus Christi). Feriado estadual ou municipal não entra (o banco da loja pode ter outros). */
/* 31/12 (decisão do dono, seção 24): sem expediente bancário, não é dia útil */
const FIXOS = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25', '12-31'];
/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher), AAAA-MM-DD */
function pascoa(ano) {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31), diaMes = ((h + l - 7 * m + 114) % 31) + 1;
  return `${ano}-${String(mes).padStart(2, '0')}-${String(diaMes).padStart(2, '0')}`;
}
const feriadosCache = new Map();
/** Os feriados bancários nacionais de um ano (Set de AAAA-MM-DD) */
function feriados(ano) {
  if (!feriadosCache.has(ano)) {
    const p = pascoa(ano);
    feriadosCache.set(ano, new Set([...FIXOS.map((x) => `${ano}-${x}`), somarDias(p, -48), somarDias(p, -47), somarDias(p, -2), somarDias(p, 60)]));
  }
  return feriadosCache.get(ano);
}
const diaDaSemana = (t) => new Date(`${t}T00:00:00Z`).getUTCDay();
/** É dia útil bancário? (segunda a sexta, fora dos feriados nacionais) */
const diaUtil = (t) => ![0, 6].includes(diaDaSemana(t)) && !feriados(Number(t.slice(0, 4))).has(t);
/** Soma n dias úteis a um AAAA-MM-DD (n = 0: o próprio dia, ou o próximo dia útil se ele não for) */
function somarDiasUteis(t, n) {
  let d = t;
  if (n <= 0) { while (!diaUtil(d)) d = somarDias(d, 1); return d; }
  for (let i = 0; i < n;) { d = somarDias(d, 1); if (diaUtil(d)) i += 1; }
  return d;
}

module.exports = { FUSO, centavos, reais, dia, hojeDaLoja, diaValido, somarDias, periodo, pascoa, feriados, diaUtil, somarDiasUteis };
