/* ==========================================================================
   FOMITO · CONTROLE DE CAIXA
   --------------------------------------------------------------------------
   O caixa do dia:
     1. ABRIR            → cada caixa do restaurante, com o dinheiro contado e o troco (de qual caixa)
     2. PAGAMENTOS       → cada conta de mesa e entrega, com a forma, o valor
                           que o cliente deu e o troco devolvido
     3. PASSAR DINHEIRO  → de um caixa para outro (troco, levar ao cofre): /financeiro/repasses
     3b. VENDA RÁPIDA    → bala, chiclete, refri... fora dos lanches (tipo "rapida"):
                           descrição, valor e forma. Entra na gaveta/maquininha,
                           mas fica separada do "Total de vendas"
     4. CORRIGIR         → o responsável corrige um pagamento lançado errado
                           (ex.: o motoboy marcou cartão, mas foi Pix). O valor
                           original NUNCA é apagado: cada correção guarda o
                           antes, o depois, quem corrigiu, quando e o motivo.
     5. FECHAR           → um caixa por vez: conta o dinheiro e compara com o que deveria ter

   Deveria ter na gaveta (dinheiro) e na maquininha: veja contas-caixa.js

   O caixa fica no banco (tabela "caixas"). As contas são refeitas no
   servidor, que é quem grava; aqui elas servem para mostrar na tela.
   ========================================================================== */

window.Fomito = window.Fomito || {};

(() => {
  /* ---------- Contas do caixa ----------
     A conta (gaveta, maquininha e bolsas) é a MESMA do servidor: compartilhado/js/contas-caixa.js */
  const resumo = (caixa) => Fomito.contasCaixa.resumo(caixa);

  /* ---------- Consultas ---------- */
  const estado = () => Fomito.estado.caixa || { aberto: null };
  const aberto = () => estado().aberto;

  /* ---------- Ações (administrador) ---------- */
  /* Caixas do restaurante: abre os caixas escolhidos. caixas: [{ id, contado (reais), motivo, troco: { de, valor } }] */
  const abrir = ({ caixas }) => Fomito.acao("POST", "/caixa/abrir", { caixas });

  /** Venda rápida (fora dos lanches) e desfazer uma lançada errado (fica riscada, com o motivo) */
  const vendaRapida = ({ descricao, valor, forma, recebido, itens = [], caixa = null }) => Fomito.acao("POST", "/caixa/venda-rapida", { descricao, valor, forma, recebido, itens, caixa }); // itens: do estoque (ajuste 80)
  const desfazerRapida = (id, motivo) => Fomito.acao("POST", "/caixa/venda-rapida/desfazer", { id, motivo });
  /** Venda da Frente de caixa lançada errado (Etapa 3): desfaz a venda inteira (todas as formas), com o motivo */
  /* caixas: dia da venda já fechado, de onde sai a devolução de cada forma ({ dinheiro: id, pix: id, ... }, "Devolver de") */
  /* hoje: a janela abriu no caso "dia da venda aberto"; se o dia fechou enquanto ela estava aberta, o servidor recusa (409) */
  const desfazerFrente = (num, motivo, caixas = null, hoje = false) => Fomito.acao("POST", "/frente/desfazer", { num, motivo, ...(caixas ? { caixas } : {}), ...(hoje ? { hoje: true } : {}) });

  /** Corrige um pagamento. Retorna o movimento corrigido, ou a mensagem de erro (texto). */
  async function corrigir(id, novo, { motivo }) {
    try { return await Fomito.acao("POST", "/caixa/corrigir", { id, novo, motivo }); }
    catch (err) { return err.message; }
  }

  /** Todas as correções do caixa, da mais nova para a mais antiga (para o registro) */
  const correcoes = (caixa) => (caixa?.movimentos || [])
    .flatMap((m) => (m.correcoes || []).map((c) => ({ ...c, movimento: m })))
    .sort((a, b) => b.em - a.em);

  /** Fecha UM caixa: { caixa, contado, credito, debito, obs, cedulas, levar: { destino, valor }, outrosPara } (reais) */
  const fechar = (corpo) => Fomito.acao("POST", "/caixa/fechar", corpo);

  /* Etapa 5 · lote 8: os nomes pelo cadastro (Fomito.NOMES_FORMAS); quem lê FORMAS como lista recebe as formas ligadas do balcão */
  const FORMAS = new Proxy({}, {
    get: (_, k) => (typeof k === "string" ? Fomito.nomeForma(k) : undefined),
    ownKeys: () => Fomito.formasDoCanal("balcao").map((f) => f.id),
    getOwnPropertyDescriptor: (_, k) => ({ enumerable: true, configurable: true, value: Fomito.nomeForma(k) }),
  });
  /* Para mostrar (o convênio não é escolhido no caixa: vem do pedido ou da comanda) */
  const FORMAS_TODAS = Fomito.NOMES_FORMAS;
  /* Nomes que aparecem na tela (simples, para qualquer um entender) */
  const NOMES = { sangria: "Levar ao cofre", suprimento: "Trazer troco", fundo: "Abriu com" };

  Fomito.caixa = { estado, aberto, abrir, vendaRapida, desfazerRapida, desfazerFrente, corrigir, correcoes, fechar, resumo, FORMAS, FORMAS_TODAS, NOMES };
})();
