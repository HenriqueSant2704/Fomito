/* Ligação com os outros sistemas da neorq (hoje, o SocietyClub), só de servidor para servidor.
   Liga quando existem as duas variáveis do sistema: <CODIGO>_URL (ex.: http://127.0.0.1:3004/api/neorq) e <CODIGO>_CHAVE.
   Contrato em docs/ligacao-sistemas.md. Sem as variáveis, ou com o outro sistema fora do ar, o Controle funciona normalmente. */
const ESPERA_MS = 5000;

const config = (codigo) => {
  const c = String(codigo).toUpperCase().replace(/[^A-Z0-9]/g, '_'), v = (k) => String(process.env[`${c}_${k}`] || '').trim();
  return { url: v('URL').replace(/\/+$/, ''), chave: v('CHAVE'), entrada: v('CHAVE_ENTRADA') };
};
/** Sentido contrário: a chave com que o outro sistema pede a mensalidade dos clientes dele (<CODIGO>_CHAVE_ENTRADA). Curta demais não vale */
const chaveEntrada = (codigo) => { const c = config(codigo).entrada; return c.length >= 32 ? c : null; };
const ligado = (codigo) => { const c = config(codigo); return !!(c.url && c.chave); };

/** Erro para mostrar na tela. "certeza" = o outro sistema respondeu que NÃO fez; sem ela, pode ter feito e a resposta se perdeu */
class ErroLigacao extends Error {
  constructor(status, msg, { certeza = false, campo } = {}) { super(msg); Object.assign(this, { status, certeza, campo }); }
}

async function chamar(sis, metodo, caminho, corpo) {
  const { url, chave } = config(sis.codigo);
  if (!url || !chave) throw new ErroLigacao(503, `O ${sis.nome} ainda não está ligado ao Controle.`, { certeza: true });
  let r, j;
  try {
    r = await fetch(url + caminho, {
      method: metodo, redirect: 'error', signal: AbortSignal.timeout(ESPERA_MS),
      headers: { Authorization: `Bearer ${chave}`, Accept: 'application/json', ...(corpo ? { 'Content-Type': 'application/json' } : {}) },
      body: corpo ? JSON.stringify(corpo) : undefined,
    });
    j = await r.json().catch(() => null);
  } catch { throw new ErroLigacao(502, `O ${sis.nome} não respondeu. Tente de novo em alguns minutos.`); }
  if (r.ok && j) return j;
  /* 401 daqui não pode virar 401 para a tela: ela entenderia que a pessoa saiu do Controle */
  if (r.status === 401) throw new ErroLigacao(502, `A chave da ligação com o ${sis.nome} não confere.`, { certeza: true });
  if (r.status === 503) throw new ErroLigacao(502, `O ${sis.nome} está sem a chave da ligação configurada.`, { certeza: true });
  if ([400, 404, 409, 422].includes(r.status)) {
    const msg = typeof j?.erro === 'string' ? j.erro.slice(0, 200) : `O ${sis.nome} recusou o pedido.`;
    throw new ErroLigacao(r.status === 422 ? 400 : r.status, msg, { certeza: true, campo: typeof j?.campo === 'string' ? j.campo : undefined });
  }
  throw new ErroLigacao(502, `O ${sis.nome} teve um problema agora. Tente de novo em alguns minutos.`);
}

/* O que vem de fora passa por aqui: só os campos combinados, no tipo certo. Link só http(s), porque vira link na tela */
const txt = (v, max = 120) => (typeof v === 'string' || typeof v === 'number' ? String(v).slice(0, max) : '');
const link = (v) => (/^https?:\/\/[^\s"'<>]+$/i.test(v || '') ? String(v).slice(0, 300) : null);
const cliente = (c) => ({
  id: txt(c?.id, 40), referencia: c?.referencia == null ? null : txt(c.referencia, 60), nome: txt(c?.nome), cidade: txt(c?.cidade),
  situacao: c?.situacao === 'suspenso' ? 'suspenso' : 'ativo', link: link(c?.link),
  numeros: (Array.isArray(c?.numeros) ? c.numeros : []).slice(0, 8).map((n) => ({ nome: txt(n?.nome, 40), valor: Number(n?.valor) || 0 })).filter((n) => n.nome),
});
const acesso = (a) => (a && typeof a === 'object' ? { link: link(a.link), usuario: txt(a.usuario, 200), senha: txt(a.senha, 200) } : null);
const id = (v) => encodeURIComponent(v);
const comCliente = async (p) => { const j = await p, c = cliente(j.cliente); if (!c.id) throw new ErroLigacao(502, 'O outro sistema respondeu de um jeito inesperado. Tente de novo.'); return { cliente: c, primeiro_acesso: acesso(j.primeiro_acesso) }; };

module.exports = {
  ligado, chaveEntrada, ErroLigacao,
  listar: async (s) => { const j = await chamar(s, 'GET', '/clientes'); return (Array.isArray(j.clientes) ? j.clientes : []).map(cliente).filter((c) => c.id); },
  criar: (s, d) => comCliente(chamar(s, 'POST', '/clientes', d)),
  ligarReferencia: (s, ext, referencia) => comCliente(chamar(s, 'PUT', `/clientes/${id(ext)}/referencia`, { referencia })),
  suspender: (s, ext) => comCliente(chamar(s, 'POST', `/clientes/${id(ext)}/suspender`, {})),
  reativar: (s, ext) => comCliente(chamar(s, 'POST', `/clientes/${id(ext)}/reativar`, {})),
  novaSenha: async (s, ext) => { const a = acesso((await chamar(s, 'POST', `/clientes/${id(ext)}/nova-senha`, {})).primeiro_acesso); if (!a?.senha) throw new ErroLigacao(502, `O ${s.nome} não devolveu a senha. Tente de novo.`); return a; },
};
