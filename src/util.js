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

/**
 * Contagem por janela fixa que só soma o que deu certo (M4, correções da revisão): reservar() conta antes de enviar e
 * devolve uma função que desfaz a reserva se o envio falhar. Duas chamadas ao mesmo tempo não passam do limite.
 */
function contador(max, janelaMs) {
  const contagem = new Map();
  setInterval(() => contagem.clear(), janelaMs).unref();
  return {
    cheio: (chave) => (contagem.get(chave) || 0) >= max,
    somar: (chave, d = 1) => { const n = (contagem.get(chave) || 0) + d; if (n > 0) contagem.set(chave, n); else contagem.delete(chave); },
    total: (chave) => contagem.get(chave) || 0,
  };
}

/* B5 · celulares nos logs: só os 4 últimos números. Só CELULAR brasileiro com DDD (correções da revisão: antes qualquer
   número de 10 ou 11 dígitos era mascarado):
     • DDD válido (lista da Anatel), depois o 9 e mais 8 números (11 dígitos);
     • com ou sem o 55 do Brasil, espaço, ponto, traço e parênteses.
   Número de pedido, valor, hora, data em segundos ou milissegundos, CNPJ e chave de nota ficam como estão.
   Telefone fixo (10 dígitos) não é mascarado: não dá para separá-lo de um número qualquer de 10 dígitos (ex.: data em segundos). */
const DDDS = new Set('11 12 13 14 15 16 17 18 19 21 22 24 27 28 31 32 33 34 35 37 38 41 42 43 44 45 46 47 48 49 51 53 54 55 61 62 63 64 65 66 67 68 69 71 73 74 75 77 79 81 82 83 84 85 86 87 88 89 91 92 93 94 95 96 97 98 99'.split(' '));
const CELULAR = /(?<![\d])(?:\+?55[\s.-]?)?(?:\(\d{2}\)|\d{2})[\s.-]?\d{4,5}[\s.-]?\d{4}(?![\d])/g;
const ehCelular = (d) => d.length === 11 && DDDS.has(d.slice(0, 2)) && d[2] === '9';
const mascararCelulares = (texto) => String(texto ?? '').replace(CELULAR, (m) => {
  const d = m.replace(/\D/g, '');
  const ok = ehCelular(d) || (d.length === 13 && d.startsWith('55') && ehCelular(d.slice(2)));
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

module.exports = { erro, falhar, arred, numero, soDigitos, formatarTelefone, texto, inicioDoDia, dispositivoDe, limitador, contador, mascararCelulares, separarNumero };
