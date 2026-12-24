/* Anexos opcionais (gastos): conferir o que chega e mostrar com segurança. Mesmos tipos e limite do comprovante. */
const { TIPOS, confere, LIMITE } = require('./restaurante-api');

/** Confere { nome, tipo, arquivo_base64 }. Devolve { nome, tipo, dados } ou { erro } */
function lerAnexo(a) {
  if (typeof a !== 'object' || !TIPOS.includes(a.tipo)) return { erro: 'O anexo precisa ser uma foto (JPG, PNG) ou um PDF.' };
  if (typeof a.arquivo_base64 !== 'string') return { erro: 'O anexo veio vazio.' };
  const dados = Buffer.from(a.arquivo_base64.replace(/^data:[^,]*,/, ''), 'base64');
  if (!dados.length) return { erro: 'O anexo veio vazio.' };
  if (dados.length > LIMITE) return { erro: 'O anexo passa de 8 MB.' };
  if (!confere(dados, a.tipo)) return { erro: 'O anexo não parece ser uma foto ou um PDF.' };
  return { nome: String(a.nome || 'anexo').slice(0, 120), tipo: a.tipo, dados };
}

/** Mostra um arquivo guardado: isolado (sem rodar nada) e só nos tipos aceitos.
 *  PDF fica sem "sandbox" porque o leitor de PDF do Chrome não abre com ele (o PDF já roda isolado no leitor) */
function mostrarArquivo(res, dados, tipo) {
  res.set('Content-Type', TIPOS.includes(tipo) ? tipo : 'application/octet-stream');
  if (tipo !== 'application/pdf') res.set('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'");
  res.set('Content-Disposition', 'inline');
  res.set('Cache-Control', 'private, max-age=300');
  res.send(dados);
}

module.exports = { lerAnexo, mostrarArquivo };
