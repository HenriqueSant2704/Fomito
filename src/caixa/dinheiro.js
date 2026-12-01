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

const DIA = /^\d{4}-\d{2}-\d{2}$/;
const diaValido = (t) => DIA.test(String(t || '')) && !Number.isNaN(Date.parse(`${t}T00:00:00Z`)) && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;

/** Soma dias a um AAAA-MM-DD (sem fuso: é só o calendário) */
function somarDias(t, n) {
  const d = new Date(`${t}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Período dos filtros: hoje | ontem | mes | mes_anterior | personalizado (de/até).
 * Sem nada, é hoje.
 */
function periodo({ periodo: nome, de, ate } = {}, agora = new Date()) {
  const hoje = dia(agora);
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

module.exports = { FUSO, centavos, reais, dia, diaValido, somarDias, periodo };
