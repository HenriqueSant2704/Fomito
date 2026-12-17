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

   "Ver valores dos pedidos" (pedidos.valores, 07/12): sem ela, Pedidos e Comandas
   mostram só os itens, as observações e o tempo (perfil Cozinha). Veja
   veValoresNaSessao.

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
    { chave: "pedidos.valores", nome: "Ver valores dos pedidos (preços, total e pagamento; lançar e receber)", grupo: "pedidos" },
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
    { chave: "clientes.gerenciar", nome: "Bloquear e excluir cliente", grupo: "gestao" },
    { chave: "avaliacoes.ocultar", nome: "Ocultar comentário de avaliação", grupo: "gestao" },
    /* Mensalidade do Fomito (17/12, pedido do dono): o campinho abaixo da logo, o lembrete e a página com as faturas e o Pix.
       Fora do padrão do atendente: só quem receber no perfil (ou liberada só para a pessoa). O Administrador sempre vê. */
    { chave: "mensalidade.ver", nome: "Ver a mensalidade do Fomito (faturas, lembrete e pagamento)", grupo: "gestao" },
  ];

  const CHAVES = CATALOGO.map((p) => p.chave);
  const existe = (chave) => CHAVES.includes(chave);

  /* O que o atendente pode hoje (sem "Ajustar a diferença", que depende da loja) */
  const ATENDENTE_PADRAO = [
    "tela.pedidos", "tela.comandas", "tela.frente", "tela.caixas", "tela.movimentacoes", "tela.fechamentos",
    "tela.estoque", "tela.clientes", "tela.avaliacoes", "tela.convenios", "tela.equipe",
    "pedidos.valores", "pedidos.cancelar", "pagamentos.corrigir",
    "caixa.abrir_fechar", "caixa.movimentar", "caixa.saldos",
    "exportar",
  ];

  /** O padrão do atendente na loja: com "Ajustar a diferença" se ela estava ligada para o atendente */
  const padraoDoAtendente = (atendenteAjusta) =>
    CHAVES.filter((k) => ATENDENTE_PADRAO.includes(k) || (k === "caixa.ajustar_diferenca" && atendenteAjusta === true));

  /* Página do painel (data-secao) → chave que a mostra. "contas" era Configurações › Caixa: hoje abre a aba Caixas de Configurações (painel.js). */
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

  /* Ordem das páginas do painel: a primeira que a pessoa pode ver é a página inicial dela */
  const ORDEM_DAS_SECOES = ["dashboard", "pedidos", "comandas", "frente", "caixa", "movimentacoes", "fechamentos", "relatorios",
    "clientes", "convenios", "avaliacoes", "cardapio", "estoque", "equipe", "configuracoes", "contas"];

  /** A pessoa pode? (sessao = Fomito.estado.sessao: { perfil, permissoes }). Administrador: tudo; garçom e motoboy: nada
      do catálogo; atendente: a lista que o servidor mandou. O servidor confere tudo de novo (src/permissoes.js). */
  const podeNaSessao = (sessao, chave) => {
    if (!sessao) return false;
    if (sessao.perfil === "admin") return true;
    if (sessao.perfil !== "atendente") return false;
    return Array.isArray(sessao.permissoes) && sessao.permissoes.includes(chave);
  };
  /** Teto do desconto em % (null = sem teto: o administrador, ou quem tem a permissão sem teto) */
  const tetoNaSessao = (sessao) => (!sessao || sessao.perfil === "admin" ? null : sessao.teto ?? null);

  /** Vê os valores dos pedidos e das comandas (preço, total, forma de pagamento, troco)? Perfil Cozinha (07/12): não.
      Cliente, administrador, garçom e motoboy (fora dos perfis): sim. Atendente: com "Ver valores dos pedidos" ou com a
      Frente de caixa (é onde se recebe, e ela precisa dos valores). A mesma regra do servidor (veValores, src/permissoes.js). */
  const veValoresNaSessao = (sessao) => !sessao || sessao.perfil !== "atendente"
    || (Array.isArray(sessao.permissoes) && (sessao.permissoes.includes("pedidos.valores") || sessao.permissoes.includes("tela.frente")));

  const api = { GRUPOS, CATALOGO, CHAVES, ATENDENTE_PADRAO, TELA_DA_SECAO, ORDEM_DAS_SECOES, existe, padraoDoAtendente, limpar, podeNaSessao, tetoNaSessao, veValoresNaSessao };
  if (typeof module === "object" && module.exports) module.exports = api;
  else {
    raiz.Fomito = raiz.Fomito || {};
    raiz.Fomito.permissoes = api;
    /* Etapa 4 (lote 5): as telas perguntam aqui, sempre com a sessão mais nova (vem a cada /estado) */
    raiz.Fomito.pode = (chave) => podeNaSessao(raiz.Fomito.estado?.sessao, chave);
    raiz.Fomito.teto = () => tetoNaSessao(raiz.Fomito.estado?.sessao);
    raiz.Fomito.veValores = () => veValoresNaSessao(raiz.Fomito.estado?.sessao);
  }
})(typeof window !== "undefined" ? window : globalThis);
