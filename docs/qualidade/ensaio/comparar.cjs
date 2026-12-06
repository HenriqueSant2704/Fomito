// Fomito · Compara duas fotografias (JSON gerado por fotografia.cjs --json). Não acessa banco nenhum.
// Uso: node docs/qualidade/ensaio/comparar.cjs antes.json depois.json [--ignorar meta]
// Saída: cada caminho que mudou (antes → depois). Código de saída 0 = idênticas (fora o ignorado), 1 = há diferença.
'use strict';

const fs = require('fs');

const [, , a, b, ...resto] = process.argv;
if (!a || !b) { console.error('Uso: comparar.cjs antes.json depois.json [--ignorar chave1,chave2]'); process.exit(2); }
const iIgn = resto.indexOf('--ignorar');
const ignorar = new Set(['meta', ...(iIgn >= 0 ? String(resto[iIgn + 1] || '').split(',') : [])].filter(Boolean));

const antes = JSON.parse(fs.readFileSync(a, 'utf8'));
const depois = JSON.parse(fs.readFileSync(b, 'utf8'));

const difs = [];
const ehObj = (v) => v && typeof v === 'object';
function cmp(x, y, caminho) {
  if (caminho.length === 1 && ignorar.has(caminho[0])) return;
  if (ehObj(x) && ehObj(y) && Array.isArray(x) === Array.isArray(y)) {
    const chaves = new Set([...Object.keys(x), ...Object.keys(y)]);
    for (const k of chaves) cmp(x[k], y[k], [...caminho, k]);
    return;
  }
  if (JSON.stringify(x) !== JSON.stringify(y)) difs.push({ caminho: caminho.join('.'), antes: x, depois: y });
}
cmp(antes, depois, []);

const curto = (v) => { const s = JSON.stringify(v); return s === undefined ? '(não existe)' : s.length > 80 ? s.slice(0, 77) + '...' : s; };
console.log(`Comparando "${antes.meta?.rotulo || a}" (${antes.meta?.em}) × "${depois.meta?.rotulo || b}" (${depois.meta?.em}) · banco ${antes.meta?.banco} × ${depois.meta?.banco}`);
if (!difs.length) console.log('IDÊNTICAS: nenhuma diferença (fora: ' + [...ignorar].join(', ') + ').');
else { console.log(`${difs.length} diferença(s):`); for (const d of difs) console.log(`  ${d.caminho}: ${curto(d.antes)} → ${curto(d.depois)}`); }
process.exit(difs.length ? 1 : 0);
