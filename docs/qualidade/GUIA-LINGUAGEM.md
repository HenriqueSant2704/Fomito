# Fomito · Guia de linguagem

Este guia define o tom de todos os textos que aparecem para pessoas: telas, botões, avisos, mensagens de erro, cupom e WhatsApp.
Decisão do dono em 02/12/2026: o tom é **profissional e cordial**.

## 1. Princípios

1. **Claro e respeitoso.** Use frases completas, curtas e com a informação principal primeiro.
2. **Sem gírias nem informalidade.** Nada de "Opa", "Beleza", "tá", "pra", "a gente", "rapidinho", "bora", "show", "na chapa" ou "Pode vir buscar".
3. **Exclamação só em saudação ou agradecimento ao cliente**, e no máximo uma por mensagem. Erros e avisos nunca levam exclamação.
4. **Emojis só nas mensagens de WhatsApp para o cliente**, no máximo um por mensagem e no fim. Telas da equipe, cupom e mensagens de erro não levam emoji.
5. **Cliente:** trate por "você", com cortesia ("Agradecemos a preferência", "Pedimos desculpas pelo transtorno"). Não use intimidade ("tudo bem?", "Bom apetite").
6. **Equipe:** dê instruções diretas no infinitivo ou no imperativo formal ("Informe o motivo", "Abra o caixa para continuar"). Não use "você precisa..." quando uma instrução curta resolve.
7. **Mensagens de erro:** diga o que aconteceu e o que fazer, sem culpar a pessoa.
   - Ruim: "Você digitou errado."
   - Bom: "Código incorreto. Confira a mensagem no WhatsApp."
8. **Botões:** use verbo no infinitivo e o objeto ("Registrar pagamento", "Confirmar entrega", "Fechar conta"). Evite a primeira pessoa ("Recebi e entreguei").
9. **Valores e datas:** use "R$ 12,50" e horas no formato "19:40".
10. **Sem abreviações informais.** Use "Pedido nº", "#123" ou "pedido #123", mas nunca "ped." nem "qtd" em texto corrido.

## 2. Vocabulário padrão

| Use | Evite |
|---|---|
| Informe / Digite | Escreva aí, Bota |
| Tente novamente | Tente de novo |
| Aguarde | Espera, Espere um pouco |
| Não foi possível... | Deu ruim, Opa, Algo deu errado |
| Pedido pronto para retirada | Pode vir buscar |
| Pedido entregue | Chegou, Bom apetite |
| Em preparo | Na chapa, Já vai |
| Registrar / Confirmar | Lançar (no texto ao cliente), Marcar (quando houver termo melhor) |
| Motivo | Porquê |
| Entregador (texto ao cliente) | Motoboy (para o cliente) |

- Nas telas da equipe, **"motoboy"** continua sendo o nome do perfil. Mantenha.
- Mantenha também os termos do negócio já usados pela loja: pedido, comanda, mesa, rodada, caixa, gaveta, cofre, bolsa, convênio, retirada, entrega e balcão.

## 3. Exemplos aprovados

| Hoje | Novo |
|---|---|
| Recebi e entreguei | Confirmar entrega e recebimento |
| Pode vir buscar na loja | Seu pedido está pronto para retirada. |
| Entregue às 19:40. Bom apetite! | Pedido entregue às 19:40. Agradecemos a preferência. |
| Muitas tentativas seguidas. Espere alguns minutos e tente de novo. | Limite de tentativas atingido. Aguarde alguns minutos e tente novamente. |
| Algo deu errado no servidor. Tente de novo. | Não foi possível concluir a operação. Tente novamente. |
| Escreva o motivo do desconto. | Informe o motivo do desconto. |
| {nome}, seu pedido #{pedido} já está na chapa! 🔥 | {nome}, seu pedido #{pedido} está em preparo. Previsão de entrega: {previsao}. |

## 4. O que NUNCA mudar ao revisar textos

A revisão troca **só o texto que a pessoa lê**. Não mexa em:

- **Nomes internos:** identificadores, nomes de funções e variáveis, chaves de objeto, valores de status (`novo`, `preparo`, `pronto`, `rota`, `concluido`, `cancelado`), atributos `data-*`, `id`, `class`, nomes de rotas e de campos enviados ao servidor.
- **Textos que funcionam como dado.** Exemplos:
  - strings comparadas no código (`=== "Retirada"`, `.startsWith(...)`, `.includes(...)`);
  - expressões regulares;
  - variáveis de modelo como `{nome}`, `{pedido}`, `{total}`;
  - os rótulos do cupom em `ROTULOS`, que o dono pode trocar;
  - mensagens do servidor que outras partes do código ou os testes reconhecem.

  Antes de mudar um texto, procure se ele é usado em comparação, regex ou teste (`grep`). Se for, ajuste os dois juntos ou deixe como está.
- **Comentários do código.** Eles não aparecem para ninguém e ficam como estão.
- **O cupom** é impresso em 42 colunas e sem acento em alguns rótulos. Mantenha o tamanho e não acrescente acentos onde não havia.
