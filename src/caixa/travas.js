// Trava do mês (seção 6.4 do plano do Lucas e decisão 6: feita à mão pelo administrador).
//   • Mês travado = fechado para conferência/contador: nada com data dentro dele entra, sai, muda ou é revisado.
//     gravar(), estornar() e editar() de movimentos.js chamam exigirAberto() com a data do movimento.
//   • Só se trava mês que já acabou e que não tem caixa (gaveta ou bolsa) aberto com o dia dentro dele.
//   • Destravar pede motivo. Travar e destravar ficam na auditoria (alvo "mes").
//   • Revisar um fechamento de mês travado não mexe no passado: vira um ajuste novo na data de hoje,
//     com referência à sessão original (revisao.js).
const db = require('../db');
const { falhar, texto } = require('../util');
const { pode } = require('../permissoes');
const { dia } = require('./dinheiro');
const { auditar, historico } = require('./auditoria');

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
/** "2026-11" → "novembro de 2026" */
const nomeMes = (mes) => `${MESES[Number(mes.slice(5, 7)) - 1]} de ${mes.slice(0, 4)}`;
const mesDe = (data) => String(data || '').slice(0, 7);

async function mesTravado(c, data) {
  const mes = mesDe(data);
  if (!MES.test(mes)) return false;
  const { rows } = await c.query('SELECT 1 FROM caixa_meses WHERE mes = $1 AND travado', [mes]);
  return rows.length > 0;
}

/** Recusa mexer em algo com data dentro de mês travado */
async function exigirAberto(c, data) {
  if (await mesTravado(c, data)) {
    falhar(409, `O mês de ${nomeMes(mesDe(data))} está travado: nada com data dentro dele pode ser lançado, cancelado ou alterado. Só o administrador destrava (Histórico de fechamentos → Travar mês).`);
  }
}

/** Os meses que já têm movimento até o mês passado (os que podem ser travados) e o estado de cada um */
async function listar() {
  const atual = mesDe(dia());
  const { rows: [p] } = await db.query("SELECT to_char(min(data), 'YYYY-MM') AS primeiro FROM caixa_movimentos WHERE status = 'ativo'");
  const { rows: salvos } = await db.query('SELECT mes, travado, em, por, motivo FROM caixa_meses ORDER BY mes DESC');
  const porMes = Object.fromEntries(salvos.map((x) => [x.mes, x]));
  const meses = new Set(salvos.map((x) => x.mes).filter((m) => m < atual));
  if (p.primeiro) {
    let [a, m] = p.primeiro.split('-').map(Number);
    for (let i = 0; i < 120; i++) {
      const mes = `${a}-${String(m).padStart(2, '0')}`;
      if (mes >= atual) break;
      meses.add(mes);
      m += 1; if (m > 12) { m = 1; a += 1; }
    }
  }
  /* Mês passado sempre aparece, mesmo sem movimento (é o que se trava na virada) */
  const [aa, mm] = atual.split('-').map(Number);
  meses.add(mm === 1 ? `${aa - 1}-12` : `${aa}-${String(mm - 1).padStart(2, '0')}`);
  return {
    atual,
    meses: [...meses].sort().reverse().map((mes) => {
      const x = porMes[mes];
      return { mes, nome: nomeMes(mes), travado: !!x?.travado, em: x ? new Date(x.em).getTime() : null, por: x?.por || null, motivo: x?.motivo || '' };
    }),
  };
}

function conferirMes(mes) {
  if (!MES.test(String(mes || ''))) falhar(400, 'Escolha o mês.');
  return mes;
}

/** Trava o mês. Só mês que já acabou e sem caixa aberto com o dia dentro dele. */
async function travar(corpo, usuario) {
  if (!pode(usuario, 'financeiro.gerenciar')) falhar(403, 'Só o administrador trava o mês.'); // Etapa 4: financeiro.gerenciar
  const mes = conferirMes(corpo.mes);
  if (mes >= mesDe(dia())) falhar(409, 'Só é possível travar um mês que já acabou.');
  const por = usuario.nome || 'Administrador';
  const motivo = texto(corpo.motivo, 200);
  return db.tx(async (c) => {
    await c.query('LOCK TABLE caixa_meses IN EXCLUSIVE MODE');
    const { rows: abertos } = await c.query(
      `SELECT k.nome FROM caixa_sessoes s JOIN caixa_contas k ON k.id = s.caixa WHERE s.aberta AND left(s.dados->>'dia', 7) = $1`, [mes]);
    if (abertos.length) falhar(409, `${abertos.map((x) => x.nome).join(', ')} ainda ${abertos.length > 1 ? 'estão abertos' : 'está aberto'} com o dia em ${nomeMes(mes)}. Feche antes de travar o mês.`);
    const { rows: [antes] } = await c.query('SELECT travado FROM caixa_meses WHERE mes = $1', [mes]);
    if (antes?.travado) falhar(409, `${nomeMes(mes)} já está travado.`);
    await c.query(
      `INSERT INTO caixa_meses (mes, travado, em, por, motivo) VALUES ($1, true, now(), $2, $3)
       ON CONFLICT (mes) DO UPDATE SET travado = true, em = now(), por = $2, motivo = $3`, [mes, por, motivo || null]);
    await auditar(c, { por, acao: 'travar', alvo: 'mes', alvoId: mes, antes: { travado: false }, depois: { travado: true }, motivo: motivo || null });
    return { mes, nome: nomeMes(mes), travado: true };
  });
}

/** Destrava o mês (motivo obrigatório) */
async function destravar(mesParam, corpo, usuario) {
  if (!pode(usuario, 'financeiro.gerenciar')) falhar(403, 'Só o administrador destrava o mês.');
  const mes = conferirMes(mesParam);
  const motivo = texto(corpo?.motivo, 200);
  if (!motivo) falhar(400, 'Informe o motivo para destravar o mês.');
  const por = usuario.nome || 'Administrador';
  return db.tx(async (c) => {
    const { rows: [x] } = await c.query('SELECT travado FROM caixa_meses WHERE mes = $1 FOR UPDATE', [mes]);
    if (!x?.travado) falhar(409, `${nomeMes(mes)} não está travado.`);
    await c.query('UPDATE caixa_meses SET travado = false, em = now(), por = $2, motivo = $3 WHERE mes = $1', [mes, por, motivo]);
    await auditar(c, { por, acao: 'destravar', alvo: 'mes', alvoId: mes, antes: { travado: true }, depois: { travado: false }, motivo });
    return { mes, nome: nomeMes(mes), travado: false };
  });
}

const historicoMes = (mes) => historico(db, 'mes', conferirMes(mes));

module.exports = { nomeMes, mesDe, mesTravado, exigirAberto, listar, travar, destravar, historicoMes };
