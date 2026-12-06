/* ==========================================================================
   FOMITO · CATÁLOGO DE PERMISSÕES (um arquivo só para o servidor e as telas)
   --------------------------------------------------------------------------
   Etapa 4 (docs/qualidade/ETAPA4-PLANO-TECNICO.md). Cada pessoa do painel com
   tipo "atendente" tem um PERFIL (ex.: Gerente, Caixa, Atendente) com uma lista
   de chaves deste catálogo, mais os ajustes só dela:
     permissões efetivas = (perfil ∪ liberadas) − bloqueadas.
   O Administrador é fixo e pode tudo. Garçom e motoboy ficam fora deste modelo
   (cada um no seu app, com a regra fixa). Gerir a Equipe e os Perfis não é uma
   chave: só o Administrador faz.

   ATENDENTE_PADRAO é exatamente o que o atendente pode hoje (antes da Etapa 4).
   É o perfil "Atendente" criado pela migração (src/permissoes.js). "Ajustar a
   diferença do fechamento" fica fora do padrão: entra no perfil só se a loja
   tinha ligado config.caixa.atendenteAjusta (ver padraoDoAtendente).

   TELA_DA_SECAO liga cada página do painel (data-secao) à chave que a mostra.
   ========================================================================== */
(function (raiz) {
  "use strict";

  const GRUPOS = {
    telas: "Telas",
    pedidos: "Pedidos e pagamentos",
    caixa: "Caixa e financeiro",
    gestao: "Gestão",
  };

  /* Ordem do catálogo = ordem em que aparece na tela de Perfis */
  const CATALOGO = [
    { chave: "tela.visao_geral", nome: "Visão geral (faturamento)", grupo: "telas" },
    { chave: "tela.pedidos", nome: "Pedidos", grupo: "telas" },
    { chave: "tela.comandas", nome: "Comandas", grupo: "telas" },
    { chave: "tela.frente", nome: "Frente de caixa", grupo: "telas" },
    { chave: "tela.caixas", nome: "Caixas", grupo: "telas" },
    { chave: "tela.movimentacoes", nome: "Movimentações", grupo: "telas" },
    { chave: "tela.fechamentos", nome: "Histórico de fechamentos", grupo: "telas" },
    { chave: "tela.relatorios", nome: "Relatórios", grupo: "telas" },
    { chave: "tela.cardapio", nome: "Cardápio", grupo: "telas" },
    { chave: "tela.estoque", nome: "Estoque", grupo: "telas" },
    { chave: "tela.clientes", nome: "Clientes", grupo: "telas" },
    { chave: "tela.avaliacoes", nome: "Avaliações", grupo: "telas" },
    { chave: "tela.convenios", nome: "Convênios", grupo: "telas" },
    { chave: "tela.equipe", nome: "Ver a equipe", grupo: "telas" },
    { chave: "tela.configuracoes", nome: "Configurações", grupo: "telas" },
    { chave: "pedidos.desconto", nome: "Dar desconto ou acréscimo (até o teto em %)", grupo: "pedidos" },
    { chave: "pedidos.cancelar", nome: "Cancelar pedidos e mesas (inclui pedido pago, com devolução)", grupo: "pedidos" },
    { chave: "pagamentos.corrigir", nome: "Corrigir ou estornar pagamento", grupo: "pedidos" },
    { chave: "caixa.abrir_fechar", nome: "Abrir e fechar caixa", grupo: "caixa" },
    { chave: "caixa.movimentar", nome: "Registrar entrada, saída e repasse", grupo: "caixa" },
    { chave: "caixa.ajustar_diferenca", nome: "Ajustar a diferença do fechamento", grupo: "caixa" },
    { chave: "caixa.saldos", nome: "Ver saldos dos caixas", grupo: "caixa" },
    { chave: "caixa.todos", nome: "Usar todos os caixas", grupo: "caixa" },
    { chave: "exportar", nome: "Exportar (CSV e PDF)", grupo: "caixa" },
    { chave: "financeiro.gerenciar", nome: "Revisar fechamento, travar mês, alterar dias anteriores, remover comprovante", grupo: "caixa" },
    { chave: "convenios.gerenciar", nome: "Criar e editar convênios, retirar pedido do convênio", grupo: "gestao" },
    { chave: "estoque.gerenciar", nome: "Excluir item e fornecedor, cancelar compra, modo do estoque", grupo: "gestao" },
    { chave: "clientes.reativacao", nome: "Mensagem a clientes sumidos", grupo: "gestao" },
    { chave: "avaliacoes.ocultar", nome: "Ocultar comentário de avaliação", grupo: "gestao" },
  ];

  const CHAVES = CATALOGO.map((p) => p.chave);
  const existe = (chave) => CHAVES.includes(chave);

  /* O que o atendente pode hoje (sem "Ajustar a diferença", que depende da loja) */
  const ATENDENTE_PADRAO = [
    "tela.pedidos", "tela.comandas", "tela.frente", "tela.caixas", "tela.movimentacoes", "tela.fechamentos",
    "tela.estoque", "tela.clientes", "tela.avaliacoes", "tela.convenios", "tela.equipe",
    "pedidos.cancelar", "pagamentos.corrigir",
    "caixa.abrir_fechar", "caixa.movimentar", "caixa.saldos",
    "exportar",
  ];

  /** O padrão do atendente na loja: com "Ajustar a diferença" se ela estava ligada para o atendente */
  const padraoDoAtendente = (atendenteAjusta) =>
    CHAVES.filter((k) => ATENDENTE_PADRAO.includes(k) || (k === "caixa.ajustar_diferenca" && atendenteAjusta === true));

  /* Página do painel (data-secao) → chave que a mostra. "contas" é Configurações › Caixa. */
  const TELA_DA_SECAO = {
    dashboard: "tela.visao_geral",
    pedidos: "tela.pedidos",
    comandas: "tela.comandas",
    frente: "tela.frente",
    caixa: "tela.caixas",
    movimentacoes: "tela.movimentacoes",
    fechamentos: "tela.fechamentos",
    relatorios: "tela.relatorios",
    contas: "tela.configuracoes",
    cardapio: "tela.cardapio",
    estoque: "tela.estoque",
    clientes: "tela.clientes",
    avaliacoes: "tela.avaliacoes",
    convenios: "tela.convenios",
    equipe: "tela.equipe",
    configuracoes: "tela.configuracoes",
  };

  /** Só as chaves do catálogo, sem repetir, na ordem do catálogo (o que vier de fora é conferido aqui) */
  const limpar = (lista) => {
    const dadas = Array.isArray(lista) ? lista : [];
    return CHAVES.filter((k) => dadas.includes(k));
  };

  const api = { GRUPOS, CATALOGO, CHAVES, ATENDENTE_PADRAO, TELA_DA_SECAO, existe, padraoDoAtendente, limpar };
  if (typeof module === "object" && module.exports) module.exports = api;
  else { raiz.Fomito = raiz.Fomito || {}; raiz.Fomito.permissoes = api; }
})(typeof window !== "undefined" ? window : globalThis);
