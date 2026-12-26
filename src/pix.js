// Pix da mensalidade (26/12): monta o "Pix copia e cola" (BR Code estático do Banco Central) e o QR Code dele, com a chave
// e o valor já dentro. Não depende do banco nem da internet: quem confirma o pagamento continua sendo a equipe, pelo comprovante.
// Mesmo código do SocietyClub (src/utils/pix.js e chavePix), que paga para a mesma conta.
const QRCode = require('qrcode');

const campo = (id, valor) => id + String(valor.length).padStart(2, '0') + valor;
const limpar = (s, max) => String(s || '').normalize('NFD').replace(/[^\x20-\x7E]/g, '').toUpperCase().slice(0, max).trim();

function crc16(texto) {
  let crc = 0xffff;
  for (const c of Buffer.from(texto, 'utf8')) {
    crc ^= c << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** A chave no controle fica como a pessoa digitou; o banco só aceita no formato oficial. Não reconheceu → null (sem QR). */
function chavePix(tipo, chave) {
  const t = String(tipo || '').normalize('NFD').replace(/[^A-Za-z]/g, '').toLowerCase();
  const c = String(chave || '').trim(), so = c.replace(/\D/g, '');
  if (t === 'telefone' || t === 'celular') return /^(55)?\d{10,11}$/.test(so) ? `+${so.length > 11 ? so : `55${so}`}` : null;
  if (t === 'cpf') return so.length === 11 ? so : null;
  if (t === 'cnpj') { const n = c.replace(/[^A-Za-z0-9]/g, '').toUpperCase(); return n.length === 14 ? n : null; }
  if (t === 'email') return /^[^\s@]+@[^\s@]+$/.test(c) && c.length <= 77 ? c.toLowerCase() : null;
  return /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(c) ? c.toLowerCase() : null;
}

function copiaECola({ chave, nome, valor, identificador }) {
  const corpo = campo('00', '01')
    + campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', chave))
    + campo('52', '0000') + campo('53', '986') + campo('54', valor.toFixed(2)) + campo('58', 'BR')
    + campo('59', limpar(nome, 25) || 'NEORQ') + campo('60', 'BRASIL')
    + campo('62', campo('05', String(identificador || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***'))
    + '6304';
  return corpo + crc16(corpo);
}

/** { codigo, qr (imagem para o <img>) } ou null quando a chave não serve ou não há valor: a tela fica com a chave para digitar */
async function pixDaFatura(pix, fatura) {
  const chave = chavePix(pix?.tipo, pix?.chave);
  if (!chave || !(fatura.valor > 0)) return null;
  const codigo = copiaECola({ chave, nome: pix.nome, valor: fatura.valor, identificador: fatura.numero });
  const svg = await QRCode.toString(codigo, { type: 'svg', margin: 2, errorCorrectionLevel: 'M', color: { dark: '#1B1530', light: '#FFFFFF' } });
  return { codigo, qr: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}` };
}

module.exports = { chavePix, copiaECola, pixDaFatura };
