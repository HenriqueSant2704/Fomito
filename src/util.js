// Funções pequenas usadas pelo servidor inteiro.

/** Erro com status HTTP e mensagem clara para quem usa a tela. */
const erro = (status, mensagem) => Object.assign(new Error(mensagem), { status });
const falhar = (status, mensagem) => { throw erro(status, mensagem); };

/** Arredonda para centavos. */
const arred = (v) => Math.round(Number(v) * 100) / 100;
const numero = (v) => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.'));
  return Number.isFinite(n) ? arred(n) : NaN;
};

/** Celular só com números, sem o 55 do Brasil: "+55 (11) 98888-7777" → "11988887777" */
const soDigitos = (texto) => {
  let d = String(texto || '').replace(/\D/g, '');
  if (d.length >= 12 && d.startsWith('55')) d = d.slice(2);
  return d.slice(0, 11);
};
const formatarTelefone = (texto) => {
  const d = soDigitos(texto);
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
};

/** Texto curto e sem espaços sobrando (protege o banco de textos enormes). */
/* Texto livre (nomes, endereços, observações): sem "<" e ">", para nunca virar código nas telas */
const texto = (v, max = 200) => String(v ?? '').replace(/[<>]/g, '').trim().slice(0, max);

/** Meia-noite de hoje no fuso da loja (TZ=America/Sao_Paulo). */
const inicioDoDia = (diasAtras = 0) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - diasAtras);
  return d;
};

/** Identificador do aparelho do cliente (gerado no navegador e guardado nele). */
const dispositivoDe = (req) => {
  const d = String(req.get('X-Dispositivo') || '');
  return /^[A-Za-z0-9-]{8,64}$/.test(d) ? d : null;
};

/** Limite simples de tentativas por IP (protege contra pedidos de trote em massa). mensagem: a do 429, se for outra. */
function limitador(max, janelaMs, mensagem = 'Limite de tentativas atingido. Aguarde alguns minutos e tente novamente.') {
  const contagem = new Map();
  setInterval(() => contagem.clear(), janelaMs).unref();
  return (chave) => {
    const n = (contagem.get(chave) || 0) + 1;
    contagem.set(chave, n);
    if (n > max) falhar(429, mensagem);
  };
}

/* B5 · celulares nos logs: só os 4 últimos números. Pega 10 ou 11 números seguidos (com ou sem espaço, traço, parênteses)
   e 12 ou 13 começando com 55. Outros números (pedido #1234, valores, horas) ficam como estão. */
const CELULAR = /(?<![\d])(?:\+?55[\s.-]?)?(?:\(\d{2}\)|\d{2})[\s.-]?\d{4,5}[\s.-]?\d{4}(?![\d])/g;
const mascararCelulares = (texto) => String(texto ?? '').replace(CELULAR, (m) => {
  const d = m.replace(/\D/g, '');
  const ok = d.length === 10 || d.length === 11 || ((d.length === 12 || d.length === 13) && d.startsWith('55'));
  return ok ? `***${d.slice(-4)}` : m;
});

/**
 * Separa o número do fim do nome da rua (endereços antigos vinham juntos):
 * "Rua das Flores, 120" → { rua: "Rua das Flores", numero: "120" }. Sem número no fim, devolve a rua inteira.
 */
function separarNumero(rua) {
  const m = String(rua || '').trim().match(/^(.*?)[,\s]+(?:n[ºo°.]?\s*)?(\d+[A-Za-z]?(?:-\d+)?|s\/?n)\s*$/i);
  return m && m[1].trim() ? { rua: m[1].trim().replace(/,$/, ''), numero: m[2] } : { rua: String(rua || '').trim(), numero: '' };
}

module.exports = { erro, falhar, arred, numero, soDigitos, formatarTelefone, texto, inicioDoDia, dispositivoDe, limitador, mascararCelulares, separarNumero };
