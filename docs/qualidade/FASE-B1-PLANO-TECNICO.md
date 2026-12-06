# Fase B1 · Formas de pagamento e Taxas (plano técnico)

> **Substituído por `ETAPA5-PLANO-TECNICO.md` (05/12/2026).** Mantido só como histórico.

| | |
|---|---|
| Situação | levantamento feito em 02/12/2026, só com leitura do código, na base `b536753` (suíte 171/171) |
| Aprovação | **ainda não aprovado**. O dono pediu para reorganizar o módulo de caixa primeiro, e esta fase vai ser encaixada nessa nova organização |

## Modelo de dados proposto

### Formas de pagamento

- **Onde ficam:** numa tabela nova, `formas_pagamento`, e não no JSON da loja. Isso permite ligar a forma a um caixa, filtrar em relatórios e registrar alterações na auditoria. Também impede que a tela antiga do cardápio sobrescreva o cadastro.
- **Campos:**
  - `id`, que nunca muda;
  - nome e descrição;
  - **tipo**: dinheiro, crédito, débito, Pix, vale-refeição, vale-alimentação, online, convênio ou outro. O tipo não pode mais mudar depois que a forma tiver movimentos;
  - ativa;
  - **canais**: online, balcão, entrega e mesa;
  - troco (só no tipo dinheiro);
  - ícone e ordem;
  - **caixa padrão**;
  - **taxa %**, **taxa fixa** e **prazo em dias**.
- **Carga inicial:** as 4 formas atuais com os mesmos ids. Também entram `convenio` (do sistema) e `vale`/`app` inativas, para o histórico continuar legível.
- **Histórico:** `caixa_movimentos.forma` continua guardando o id como texto. Formas antigas nunca são apagadas, só desativadas.
- **Grupo de cada forma:** sai do tipo.
  - dinheiro → dinheiro;
  - crédito, débito e vales → cartão;
  - Pix → Pix;
  - online e outro → outros;
  - convênio → nenhum.

  O arquivo compartilhado novo `compartilhado/js/formas.js` faz esse mapeamento.

### Taxa da maquininha

- **Lançamento:** na mesma transação e no mesmo caixa da venda, entra uma **saída** com origem `taxa`, categoria `taxa_cartao` (que já existe) e a mesma forma da venda.
- **Cálculo:** valor cobrado × % + taxa fixa.
- **Integridade:** a venda e a taxa entram e saem juntas. O cancelamento já desfaz todas as linhas do pagamento, e a correção relança a taxa conforme a forma nova.
- **Conferência:** a conferência da maquininha continua pelo valor **bruto**, que é o que aparece no extrato dela.
- **"A receber":** é só uma leitura, com as vendas cuja data prevista ainda não chegou, menos as taxas delas. A baixa ("o dinheiro caiu na conta") fica para a fase E.

### Taxa de entrega por bairro

- **Onde fica:** em `loja.config.taxas.entrega = { padrao: {valor, minimo, tempo}, bairros: [{nome, valor, minimo, tempo, atende}] }`.
- **Arquivo compartilhado:** `entrega.js`, usado pelo servidor e pelo cliente, compara o bairro sem acento e sem diferença de maiúsculas.
- **Regras:**
  - quem decide a taxa é o servidor;
  - bairro fora da lista é aceito com a taxa padrão e marcado no pedido;
  - bairro marcado como "não atende" é recusado;
  - pedido abaixo do mínimo é recusado.
- **Taxa diferente da que o cliente viu:** se a taxa mudou depois que o cliente abriu o cardápio, o servidor recusa com 409 ("A taxa de entrega mudou para R$ X. Confira e confirme novamente").

### Taxa de serviço da mesa

- **Onde fica:** em `loja.config.taxas.servico = { ativa, pct, modo: 'inclusa' | 'opcional' }`.
- **Cálculo:** o valor é calculado no servidor ao fechar a conta, e quem retira ou inclui a taxa fica registrado.
- **Total da comanda:** consumo + serviço. A divisão da conta e o desconto passam a considerar o serviço.
- **No caixa:** o serviço vira uma linha à parte, com a categoria nova `taxa_servico`. Quando a conta é dividida, o serviço é repartido em proporção entre os pagamentos.
- **Relatório:** novo "Taxa de serviço por garçom".

## Sequência

Cada passo tem a suíte verde e commit próprio.

| Passo | Conteúdo | Tamanho |
|---|---|---|
| P0 | Teste de referência com as 4 formas, entrega com taxa, mesa dividida, correção, estorno e venda rápida | P |
| P1 | Tabela, carga inicial e cache. O cardápio monta a lista pela tabela e a tela antiga não sobrescreve o cadastro | M |
| P2 | O servidor lê as formas do cadastro: validação por canal, troco pelo tipo, grupos, relatórios e exportações | M |
| P3 | Menu **Configurações › Formas de pagamento** e todas as telas por canal | G |
| P4 | Caixa padrão da forma na escolha do caixa | P |
| P5 | **Taxa da forma**: saída automática e "a receber" | G |
| P6 | **Entrega por bairro**: configuração, checkout do cliente e destaque no painel | G |
| P7 | **Taxa de serviço da mesa** | G |
| P8 | Revisão independente, relatório e roteiro para o dono | P |

## Decisões pendentes do dono, com recomendação

> **Respondidas em 05/12/2026.** As respostas estão em PLANO-CAIXA-E-CONFIGURACOES.md, seção 8. Mudam este plano: caixa de destino configurável com várias maquininhas e contas Pix (item 1), prazo configurável por forma (item 4), entrega com **taxa única** sem bairros (itens 5, 6 e 7, e a seção "Taxa de entrega por bairro"), sem pedido mínimo, e retirada do serviço sem motivo (item 11). Este plano técnico precisa ser revisto antes da etapa 5.

1. **Caixa padrão da forma contra o caixa da pessoa:** recomendado que vença o caixa padrão da forma, quando estiver definido.
2. **"Pago no app/online":** usar só em pedidos lançados pelo painel (apps de terceiros), com "PAGO - NÃO COBRAR". Não aparece no cardápio.
3. **Taxa numa correção:** se a forma for a mesma, mantém a taxa da época da venda; se a forma mudar, usa a taxa atual da forma nova.
4. **Prazo de recebimento:** contar em dias corridos.
5. **Lista de bairros vazia:** vale a taxa única, sem o destaque de "fora da lista".
6. **Bairro no endereço do cliente:** lista com os bairros atendidos mais a opção "Outro bairro".
7. **Pedido mínimo:** definido por bairro e no padrão.
8. **Taxa de serviço:** nesta fase só registrar e mostrar o relatório por garçom. O repasse aos garçons fica para depois.
9. **Desconto:** calculado sobre o total já com o serviço.
10. **Conferência da maquininha:** somar por crédito e débito; os vales aparecem só como informação até a B2.
11. **Retirar a taxa de serviço:** exige motivo.

## Riscos

- **Checkout do cliente**, que muda em P3 e P6: precisa de teste com a rota de verdade e de conferência no celular.
- **Tela antiga do cardápio:** o `PUT /cardapio` precisa ignorar `formasPagamento` e `taxaEntrega` a partir do P1, senão sobrescreve o cadastro.
- **Voltar à versão anterior:** o código antigo não cancela a taxa numa correção. É preciso fechar o dia antes de voltar.
- **Banco:** a mudança do CHECK de `caixa_movimentos` trava a tabela por um instante. Publicar fora do pico.
- **Conflito de merge:** P3, P6 e P7 mexem nos arquivos mais alterados pelo desenvolvedor. Trazer as mudanças da `sistema-real` antes desses passos.

O mapa completo de onde cada coisa aparece no código (arquivo:linha) foi entregue pelo agente de planejamento e pode ser refeito na hora da implementação.
