// Taxa da forma de pagamento (Etapa 5 · lote 3): a taxa da maquininha (ou a comissão do app) de cada venda.
//
// Decisão do dono (05/12): o comerciante escolhe o modo (config.caixa.taxaModo):
//   • 'lancar' (padrão): a cada venda entra uma SAÍDA "Taxa da maquininha" (origem 'taxa'), no mesmo caixa, forma,
//     sessão e data da venda. O caixa fica líquido e bate com o extrato da maquininha;
//   • 'relatorio': nada sai do caixa (caixa bruto); a taxa só aparece no relatório "Formas de pagamento".
// Nos dois modos a venda guarda a FOTOGRAFIA da taxa em detalhes.taxa = { bp, fixa, valor, modo } (centavos), no primeiro
// lançamento do pagamento. Assim o relatório e as correções usam a taxa da época, mesmo que o cadastro mude depois.
//
// Cálculo (centavos inteiros): min(valor, round(valor × bp / 10000) + fixa). Ex.: 3,19% = 319 bp.
// Correção: mesma forma → a taxa da época (sem fotografia: 0, venda de antes da Etapa 5); forma diferente → a taxa atual.
// Dinheiro e convênio não têm taxa. Sem taxa no cadastro (a carga da Etapa 5 vem zerada), nada muda.
// A saída é cancelada junto com a venda (correção, desfeita, estorno: ponte.cancelarEspelho cancela tudo do pagamento).
// A devolução de outro dia não devolve a taxa (a maquininha não devolve). A conferência do fechamento continua bruta.
const { falhar } = require('../util');
const formas = require('../formas');
const categorias = require('./categorias');
const { somarDias, somarDiasUteis } = require('./dinheiro');

const MODOS = ['lancar', 'relatorio'];
/** O nome da saída pelo tipo da forma (lote 3c): cartão, Pix, vale e app */
const nomeDaTaxa = (tipo) => (tipo === 'app' ? 'Comissão do app' : tipo === 'pix' ? 'Taxa do Pix'
  : tipo === 'vale_refeicao' || tipo === 'vale_alimentacao' ? 'Taxa do vale' : 'Taxa da maquininha');
const loja = () => require('../loja'); // na hora: a loja carrega depois
/** O modo da loja: 'lancar' (padrão) ou 'relatorio' */
const modo = () => (loja().obter()?.config?.caixa?.taxaModo === 'relatorio' ? 'relatorio' : 'lancar');

/** Taxa de um valor (centavos): min(valor, round(valor × bp / 10000) + fixa), nunca negativa */
function calcular(valor, bp, fixa) {
  const v = Math.round(Number(valor) || 0);
  if (!(v > 0)) return 0;
  const t = Math.round((v * (Number(bp) || 0)) / 10000) + Math.round(Number(fixa) || 0);
  return Math.max(0, Math.min(v, t));
}

/* ---------- Uma passada dividida entre várias contas (receber várias contas juntas, 07/12) ----------
   A maquininha cobra a taxa UMA vez pela passada: min(valor, round(valor × bp / 10000) + fixa) sobre o valor inteiro da forma.
   Quando a passada é dividida entre contas (cada conta é um pagamento do turno), a taxa é calculada uma vez e repartida:
     • a fixa vai inteira numa fatia só: a primeira de uma conta já FECHADA (mesa ou retirada pronta, que não se cancela;
       07/12, conferência), para o cancelamento de uma retirada ainda não pronta não devolver a fixa. Sem conta fechada
       (ou sem a lista), a primeira. A fatia precisa caber a taxa; se nenhuma couber, a maior;
     • o percentual, proporcional ao valor de cada fatia, pelo maior resto (a soma bate exatamente com o cálculo único).
   Quem recebe as contas juntas roda cada conta dentro de comPartes(fila, fn): a fotografia do primeiro lançamento de cada
   fatia usa o valor repartido (e guarda parte.fixa: a fixa que ficou nela), em vez de calcular de novo com a fixa.
   Cancelar ou estornar uma conta cancela a venda dela e a taxa da fatia dela, como sempre. A fixa fica numa conta fechada
   sempre que o conjunto tem uma. Desde o dinheiro final (07/12) o recebimento conjunto recusa mais de uma retirada não
   pronta (servicos.receberJuntas): com duas ou mais contas, há sempre uma fechada. Sobra uma borda: a fatia da conta
   fechada menor que a taxa (ex.: mesa de R$ 0,30 com fixa de R$ 0,50); aí a fixa vai para a retirada e voltaria se ela
   fosse cancelada (a diferença apareceria na conferência da maquininha). */
const { AsyncLocalStorage } = require('node:async_hooks');
const contexto = new AsyncLocalStorage();

/**
 * Reparte a taxa de uma passada (centavos) entre as fatias (centavos): a soma é calcular(soma das fatias, bp, fixa).
 * fechadas (opcional): por fatia, true quando a conta dela já fica fechada (a fixa vai na primeira dessas).
 */
function repartir(valores, bp, fixa, fechadas = null) {
  const v = valores.map((x) => Math.max(0, Math.round(Number(x) || 0)));
  const total = v.reduce((a, b) => a + b, 0);
  const p = calcular(total, bp, fixa);
  const fixaUsada = Math.min(Math.round(Number(fixa) || 0), p);
  const q = p - fixaUsada;
  if (!total) return v.map(() => 0);
  const exatos = v.map((x) => (q * x) / total);
  const partes = exatos.map(Math.floor);
  let sobra = q - partes.reduce((a, b) => a + b, 0);
  const ordem = exatos.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; sobra > 0; k = (k + 1) % ordem.length, sobra--) partes[ordem[k][1]]++;
  const indices = v.map((_, i) => i);
  const ordemDaFixa = fechadas ? [...indices.filter((i) => fechadas[i]), ...indices.filter((i) => !fechadas[i])] : indices;
  const cabe = ordemDaFixa.find((i) => v[i] >= partes[i] + fixaUsada);
  const daFixa = cabe ?? v.indexOf(Math.max(...v));
  partes[daFixa] += fixaUsada;
  return partes.map((t, i) => ({ taxa: t, fixa: i === daFixa ? fixaUsada : 0 }));
}

/** Roda fn com a fila das fatias desta conta: [{ forma, valor (centavos), taxa, fixa }] (a fotografia consome a sua) */
const comPartes = (fila, fn) => contexto.run({ fila: [...fila] }, fn);
/** A fatia repartida deste lançamento (forma e valor iguais, a primeira da fila), ou null */
function fatiaDe(m, total) {
  const fila = contexto.getStore()?.fila;
  if (!fila) return null;
  const i = fila.findIndex((x) => x.forma === m.forma && x.valor === total);
  return i < 0 ? null : fila.splice(i, 1)[0];
}

/** A versão anterior do mesmo pagamento (a que a correção cancelou): forma, taxa e recebimento da época, ou null */
async function anterior(c, { turno, m, versao }) {
  if (!(versao > 0)) return null;
  const { rows } = await c.query(`SELECT forma, chave, detalhes->'taxa' AS taxa, detalhes->'recebimento' AS recebimento FROM caixa_movimentos
    WHERE origem = 'venda' AND detalhes->>'turno' = $1 AND detalhes->>'ref' = $2 ORDER BY id`, [String(turno.id), String(m.id)]);
  const ant = rows.map((x) => ({ ...x, v: Number(String(x.chave || '').split(':')[2]) })).filter((x) => Number.isInteger(x.v) && x.v < versao);
  if (!ant.length) return null;
  const ultima = Math.max(...ant.map((x) => x.v));
  const daUltima = ant.filter((x) => x.v === ultima);
  return { forma: daUltima[0].forma, taxa: daUltima.find((x) => x.taxa)?.taxa || null, recebimento: daUltima.find((x) => x.recebimento)?.recebimento || null };
}

/**
 * A fotografia da taxa de um pagamento do turno (m) que está sendo lançado, ou null (sem taxa).
 *   total: o valor do pagamento em centavos (com a taxa de entrega, se houver);
 *   versao: a versão do lançamento (0 = primeiro). Com versão anterior, decide pela forma de antes.
 */
async function fotografia(c, { turno, m, versao, total }) {
  const f = await formas.porCodigo(m.forma, { c });
  if (!f || f.tipo === 'dinheiro' || f.tipo === 'convenio') return null;
  let bp = f.taxaBp;
  let fixa = f.taxaFixa;
  let modoDaTaxa = modo(); // lote 3c: o modo atual; na mesma forma com fotografia, o da época
  {
    const a = await anterior(c, { turno, m, versao });
    if (a) {
      if (a.forma === m.forma) {
        /* Mesma forma: a taxa da época. Venda de antes (sem fotografia): 0 */
        const foto = a.taxa;
        if (!foto) return null;
        bp = Number(foto.bp) || 0;
        /* Fatia de uma passada dividida (receber juntas): a correção leva só a fixa que ficou nesta fatia */
        fixa = foto.parte ? Number(foto.parte.fixa) || 0 : Number(foto.fixa) || 0;
        /* Lote 3c (revisão do lote 3): o MODO também é o da época (venda lançada líquida continua líquida, e a do
           relatório continua sem saída), mesmo que o comerciante tenha trocado o modo depois */
        if (MODOS.includes(foto.modo)) modoDaTaxa = foto.modo;
      }
    }
  }
  if (!(bp > 0 || fixa > 0)) return null;
  /* Primeiro lançamento de uma fatia (receber juntas): a taxa repartida da passada */
  const fatia = !(versao > 0) ? fatiaDe(m, total) : null;
  if (fatia) return { bp, fixa, valor: Math.min(total, fatia.taxa), modo: modoDaTaxa, parte: { fixa: fatia.fixa } };
  return { bp, fixa, valor: calcular(total, bp, fixa), modo: modoDaTaxa };
}

/**
 * Lança a saída da taxa (modo 'lancar') junto com a venda já gravada (venda = o primeiro movimento do pagamento).
 * Mesma forma, caixa, sessão e data; chave da venda + ":maq"; categoria taxa_cartao (no app, comissao_app).
 * livre: acompanha a venda sempre (o valor nunca passa do que acabou de entrar).
 */
async function lancarSaida(c, conta, { foto, venda, m, turno, chave, data, por }) {
  if (!foto || foto.modo !== 'lancar' || !(foto.valor > 0)) return null;
  const tipo = await formas.tipo(m.forma, { c });
  const app = tipo === 'app';
  const { gravar } = require('./movimentos');
  return gravar(c, conta, {
    direcao: 'saida', origem: 'taxa', data, forma: m.forma, valor: foto.valor, sessao: venda.sessao ?? null,
    categoria: await categorias.porCodigo(c, app ? 'comissao_app' : 'taxa_cartao'),
    descricao: `${nomeDaTaxa(tipo)} · ${m.ref || ''}`,
    pedido: m.pedido ?? null, comanda: m.comanda ?? null,
    detalhes: { ref: m.id, turno: String(turno.id), tipo: m.tipo, taxa: foto, venda: Number(venda.id) },
    chave: `${chave}:maq`, criadoEm: m.hora || null,
  }, por, { livre: true });
}

/** Muda o modo (só o administrador). Vale para as vendas daqui em diante. */
async function definirModo(corpo, usuario) {
  /* Lote 10b (revisão final; a confirmar com o dono): só o administrador (a rota confere antes; aqui de novo) */
  if (usuario?.perfil !== 'admin') falhar(403, 'Só o administrador decide como a taxa da maquininha entra no caixa.');
  const novo = corpo?.modo;
  if (!MODOS.includes(novo)) falhar(400, 'Escolha como a taxa entra: lançar no caixa ou só no relatório.');
  const l = loja();
  const config = l.obter().config;
  const antes = modo();
  await l.salvarConfig(config, { taxaModo: novo }); // lote 10b: só aqui muda o modo (PUT /config mantém o que está)
  /* Lote 3c: quem trocou o modo, quando, o de antes e o novo (auditoria do caixa) */
  if (antes !== novo) await require('./auditoria').auditar(require('../db'), { por: usuario?.nome || 'Administrador', acao: 'taxa_modo', alvo: 'config', alvoId: 'caixa.taxaModo', antes: { taxaModo: antes }, depois: { taxaModo: novo } });
  return { taxaModo: modo() };
}

/**
 * Etapa 5 · lote 4: a fotografia do RECEBIMENTO da venda = { prazo, tipo, previsto } (previsto = AAAA-MM-DD), ou null.
 * O prazo e o tipo (dias corridos ou úteis) vêm da forma no cadastro; dias úteis pulam fins de semana e os feriados
 * bancários nacionais (dinheiro.somarDiasUteis). Sem prazo (a carga vem com 0): null, nada muda.
 * Correção na mesma forma: a previsão da época; forma diferente: a da forma nova, contada do dia da venda.
 */
async function recebimento(c, { turno, m, versao, data }) {
  const f = await formas.porCodigo(m.forma, { c });
  if (!f || f.tipo === 'dinheiro' || f.tipo === 'convenio') return null;
  const a = await anterior(c, { turno, m, versao });
  if (a && a.forma === m.forma) return a.recebimento || null;
  if (!(f.prazoDias > 0)) return null;
  const tipo = f.prazoTipo === 'uteis' ? 'uteis' : 'corridos';
  return { prazo: f.prazoDias, tipo, previsto: tipo === 'uteis' ? somarDiasUteis(data, f.prazoDias) : somarDias(data, f.prazoDias) };
}

module.exports = { MODOS, modo, nomeDaTaxa, calcular, repartir, comPartes, fotografia, recebimento, lancarSaida, definirModo };
