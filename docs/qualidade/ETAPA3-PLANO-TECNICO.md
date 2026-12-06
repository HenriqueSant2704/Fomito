# Etapa 3 · Frente de caixa v1 · plano técnico

Base: mockup aprovado (FrenteCaixa, FrenteContas, FrenteReceber) e decisões do dono em PLANO-CAIXA-E-CONFIGURACOES.md, seções 6 a 11 (as mais recentes prevalecem). Estado de partida: `qualidade` em `b6a3ef9`, 237 testes.

## Como funciona hoje (mapeamento de 05/12/2026)

- **Venda rápida**
  - Tela: `janelaVendaRapida` (`public/painel/caixa.js` ~688-805). Descrição e valor livres, uma forma, caixa por `Fomito.caixasReceber`, itens de revenda vindos do estoque.
  - Página provisória: `renderFrente` (`caixa.js` ~1007).
  - Servidor: `POST /caixa/venda-rapida` (`src/rotas.js` ~414, perfil `balcao`) → `servicos.js` ~225-237: `exigirCaixa(doDia)`, `estoque.aplicar(...,'venda')`, `registrar(c, caixa, {tipo:'rapida'})`.
  - `registrar` (`servicos.js` ~65) chama `ponte.espelhar` (`src/caixa/ponte.js` ~99-170), que grava em `caixa_movimentos` com o destino de `destinoDoPagamento` (~220). No turno sem a marca, grava também o JSON.
  - Desfazer: `ponte.cancelarEspelho(tipo:'desfeita')` (`servicos.js` ~240). Corrigir: `corrigirMovimento` (~331).
  - Em Movimentações: `acoesPagamentoMov` e `foiEstorno` (`caixa.js`).
  - Fica fora do "Total de vendas" (`contas-caixa.js`, `resumoVendas`), da Visão geral e dos mais vendidos (`estado.js` ~142-227).
- **Mesa e comanda**
  - `fecharComanda` (`servicos.js` ~1435, `POST /comandas/:mesa/fechar`) aceita `pagamentos[]` e `ajuste` e faz um `registrar` por parte.
  - Serviço da mesa não existe (taxa = 0).
  - O garçom junta as partes no navegador (`garcom.js` ~480-699). O painel abre o garçom num iframe (`comandas.js` ~429).
- **Retirada a cobrar**
  - Botão "Pagamento" → `pagarPedido` (`servicos.js` ~776), uma forma, `pagamentoMov`.
  - "Confirmar retirada" → `avancarPedido` de `pronto` (~793), uma forma.
- **Travas atuais**: todo dinheiro trava a linha do turno (`caixaAberto(c,true)`), depois a comanda ou o pedido (`FOR UPDATE`), e `exigirEmAberto`/`jaPago` dentro da trava. Há chave única por lançamento. Falta: o aviso "em recebimento" e a conferência do total que a tela mostrou.
- **Cardápio**
  - É JSON em `loja.cardapio` (`schema.sql` ~20), salvo por `loja.salvarCardapio` (`loja.js` ~301).
  - Quem não é administrador recebe `cardapioPublico`.
  - Marcas existentes: `esgotado` e `destaque`. As chaves "Disponível para entrega/local" (`cardapio.js` ~279, 329) não fazem nada.
  - `montarItem` (`regras.js` ~33) valida no servidor.
- **Estoque**: baixa pela ficha técnica só com `baixaAutomatica()`. Em produção o estoque está desligado.
- **Permissão de desconto**: `regras.conferirAjuste` (só admin), `Fomito.ajusteValor.permitido()`.

## Desenho

- **Produto** (JSON, sem ALTER; padrão quando o campo falta = comportamento atual)
  - `online` (padrão `true`): `false` = "Somente na loja" (frente de caixa e garçom).
  - `cozinha` (padrão `true`, decisão do dono): "Vai para a cozinha".
  - `salvarCardapio` normaliza os dois campos. O cliente recebe um cardápio sem `online:false` (`loja.cardapioDoCliente()`, com cache próprio).
  - `montarItem` recusa item `online:false` em pedido do cliente (cardápio online e QR da mesa).
- **Venda direta = pedido concluído**: `modo='local'`, `status='concluido'`, `dados.origem='frente'`, itens do cardápio, cliente ("Consumidor final" ou o informado), `pagamentos[]`, `pagoCom` (forma ou `'misto'`), `ajusteValor`, `frenteChave`.
  - Entra na Visão geral, nos mais vendidos, no histórico do cliente, no convênio e em Pedidos › Concluídos com a etiqueta "Frente de caixa" (decisão do dono).
  - Não toca som nem vai para a cozinha. Sem convite para avaliar.
  - Pagamentos: um `registrar` por forma, `{tipo:'balcao', pedido, frente:true}`. `ponte.espelhar` e `pagamentos.remontarUm` guardam e devolvem `frente`.
  - Índice único `pedidos_frente_chave` em `schema.sql` (`CREATE UNIQUE INDEX IF NOT EXISTS`), contra reenvio.
- **Servidor**, seção "FRENTE DE CAIXA" em `servicos.js`
  - `venderNaFrente` (`POST /frente/vender`, `balcao`): uma transação com `exigirCaixa(doDia)` → `montarItens` sem extras → recusa `cozinha` (409 "Lance pelo pedido para ir à cozinha.") → `conferirAjuste` → `conferirPagamento` por parte, soma em centavos → INSERT do pedido → estoque (se `baixaAutomatica`) → N `registrar`.
    - Convênio: exige cliente conveniado, forma única e sem ajuste.
    - Chave repetida devolve o pedido que já existe.
  - `desfazerVendaFrente` (`POST /frente/desfazer`): só no turno aberto. Desfaz todas as partes e devolve o estoque. Convênio vai para Convênios.
  - `corrigirMovimento`: para venda com `pagamentos[]`, monta de novo `pagamentos/pagoCom` a partir das partes ativas (como o ramo da comanda).
  - Contas para receber reaproveitam as rotas atuais:
    - mesa: `/comandas/:mesa/fechar`;
    - retirada em preparo: `/pedidos/:num/pagar` (uma forma);
    - retirada pronta: `/pedidos/:num/avancar` `de:'pronto'`, que passa a aceitar `pagamentos[]`.

    As três recebem `esperado` (o total mostrado) e devolvem 409 "A conta mudou…".
  - Aviso "em recebimento": `POST /frente/reservar` e `/frente/liberar`, `dados.recebendo` com validade de 2 min renovada pela tela.
    - Outra pessoa recebe 409 "A Mesa 07 está sendo recebida no caixa por Ana."; o administrador pode assumir.
    - `fecharComanda`, `pagarPedido` e `avancarPedido` conferem o aviso.
    - Não vai para o cliente.
  - Acrescentar itens na conta (decisão do dono): rodada `servido`, `por:'caixa'`, só itens sem cozinha, com baixa de estoque na hora.
  - Ganchos:
    - Etapa 4: `regras.podeAjustar(quem)`.
    - Etapa 5: `formasDaFrente()` e `servicoDaMesa()`, que hoje devolve 0.
- **Tela** (`public/painel/frente.js` novo, `.frente-*` em `painel.css`)
  - Topo: caixa do operador, "Nova movimentação", "Lançar pedido".
  - Abas "Nova venda" e "Contas para receber (N)".
  - Busca com sugestões (mesma lógica de `selecao.js`). Itens com cozinha, escolha ou esgotados aparecem desativados, com o motivo.
  - Lista com − / +. Cliente opcional. Desconto ou acréscimo só com `permitido()`.
  - `janelaReceber`: várias formas, "Falta receber", troco, caixa por forma.
  - Contas para receber: mesas (com "pediu a conta" primeiro) e retiradas não pagas; detalhe, reserva e "Acrescentar item".
  - Garçom: "Em recebimento no caixa (Ana)" desativa "Fechar conta".
  - Sai `janelaVendaRapida`. A rota antiga fica, para o histórico e o dia aberto na publicação.
  - Cardápio: "Onde aparece" (Cardápio online e loja · Somente na loja), "Vai para a cozinha" e atalho para marcar ou desmarcar a categoria.

## Lotes (um commit cada)

0. Juntar a produção, se houver novidade.
1. **Cardápio `online` e `cozinha`.** Testes: normalização, cliente sem `online:false`, 409 no cardápio online e no QR, garçom e Lançar pedido aceitam.
2. **Venda direta no servidor.** Testes:
   - dinheiro com troco + Pix;
   - recusas sem gravar nada;
   - soma errada;
   - desconto do atendente 403;
   - convênio;
   - chave repetida;
   - turno sem a marca;
   - turno atrasado;
   - estoque;
   - sem caixa para a forma.
3. **Corrigir e desfazer.** Testes: corrigir uma parte, desfazer tudo, desfazer duas vezes, dia fechado, convênio, fechamento da gaveta batendo.
4. **Aviso "em recebimento" e conferência do total.** Testes: reserva × garçom, aviso vencido, admin assume, total mudou, `fecharComanda` concorrente, `pagarPedido` × `avancarPedido`, cliente sem `recebendo`.
5. **Retirada pronta em várias formas e acrescentar itens na conta.**
6. **Tela Nova venda e `janelaReceber`.**
7. **Tela Contas para receber e garçom "Em recebimento".**
8. **Registro, revisão independente (mexe em dinheiro) e roteiro de conferência.**

## Riscos

- **Dinheiro em dobro**: trava do turno, transação única, chave de reenvio, aviso "em recebimento" e conferência do total.
- **Estoque**: a venda direta segue `baixaAutomatica`. A venda rápida baixava a revenda sempre que o estoque estava ligado.
- **Produção**: com "Vai para a cozinha" ligado em todos, a Frente de caixa só vende depois que o dono desmarcar as bebidas (atalho por categoria). O índice novo trava `pedidos` por um instante: publicar fora do pico.
- **Telas antigas em cache**: protegidas pelo servidor (409 e filtro do cardápio).
