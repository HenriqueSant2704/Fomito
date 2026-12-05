# Fomito · Relatório de mudanças da Qualidade

Registro de **tudo que a Qualidade mudou no código**, com o motivo de cada mudança, para revisar com o gestor do projeto antes do merge.

| | |
|---|---|
| Responsável | Lucas (dono do comércio e Qualidade), com apoio do Claude Code |
| Base | branch `sistema-real`, commit `711e4be` (02/12/2026 01:42 UTC) |
| Branch de trabalho | `qualidade` (local; envio ao GitHub desativado até o merge combinado) |
| Destino | `main` (produção no Render), só no momento decidido pelo Lucas |

---

## 0. Como chegamos aqui

### 0.1 Auditoria (02/12/2026)

Quatro revisões independentes leram o código inteiro: servidor e segurança, regras de pedido e estoque, caixa e telas.

- **Conclusão:** a base é boa e acima da média. O preço é sempre calculado no servidor, o SQL é parametrizado, o caixa usa centavos inteiros, nada é apagado e quem fez cada coisa fica registrado.
- **Achados:** 12 bloqueadores antes de entregar ao cliente, mais itens importantes e lacunas de processo.
- **Organização:** os bloqueadores foram divididos em 4 lotes:
  1. Segurança
  2. Pedido e dinheiro
  3. Telas e rede
  4. Proteção dos testes

### 0.2 Ambiente local de trabalho

- O banco local é uma **cópia somente leitura do Neon** (PostgreSQL 18, em Docker, `127.0.0.1:5443`), com um banco `fomito_teste` separado para os testes.
- O Neon e o Render **não foram alterados**.

### 0.3 Decisões do Lucas (dono)

| Data | Decisão |
|---|---|
| 02/12/2026 | Trabalho local na branch `qualidade`; o merge para a `main` acontece só no momento combinado |
| 02/12/2026 | **Desconto e acréscimo: só o administrador.** Motoboy (e demais perfis) só registram o valor informado, sem alterar (entra no lote 2) |
| 02/12/2026 | Código de recuperação de senha do cliente passa de **4 para 6 números** |
| 02/12/2026 | **Desconto no próprio pedido:** botão "Pagamento" no cartão, só para o administrador, em **R$ ou %**, **com motivo**, do início até o pedido ser pago. O total é atualizado em todas as telas. Vale para **entrega e retirada**; a mesa continua com desconto no fechamento da conta (só admin) |
| 02/12/2026 | No cartão da coluna "Novos", o botão **"Aceitar" passa a se chamar "Iniciar"** |
| 02/12/2026 | O botão "Pagamento" passa a oferecer **desconto, acréscimo e registro do pagamento** a qualquer momento do pedido, e não só no fim. **Registrar pagamento: administrador e atendente.** Desconto e acréscimo: só administrador |
| 02/12/2026 | **Pedido pago e depois cancelado: o pagamento é estornado no caixa** automaticamente, com confirmação. A devolução ao cliente é feita pela loja |
| 02/12/2026 | Linguagem do sistema: tom **profissional e cordial** (sem gírias nem exclamações em excesso; cliente tratado com cortesia; equipe com instruções diretas) |
| 02/12/2026 | **Reforma do caixa e das configurações** com os 7 itens sugeridos; **Formas de pagamento** (por canal) e **Taxas** (formas, entrega por bairro, serviço da mesa) em menus próprios; personalizações por estabelecimento. Começa pela **fase C** (uma contabilidade só). Plano em [`PLANO-CAIXA-E-CONFIGURACOES.md`](PLANO-CAIXA-E-CONFIGURACOES.md) |
| 02/12/2026 | Conflitos com o desenvolvedor: **seguir local e resolver no merge** |

---

## Lote 1 · Segurança ✅ (commit local `4741c98`)

### 1.1 Texto do cliente virando código nas telas (XSS)

- **Problema:** o sistema só tirava `<` e `>` dos textos. As aspas passavam, então um cliente podia cadastrar um nome que "fecha" um atributo HTML e injeta código.
- **Prova:** a tela do motoboy mostrava esse nome dentro de `aria-label="Ligar para ..."`. O código rodaria no celular do motoboy, ou do admin se ele abrisse essa tela, e poderia finalizar entregas, criar usuários e baixar a lista de clientes.
- **O que mudou:**
  - O filtro central de todas as telas (`api.js`) passou a trocar a aspa reta `"` pela tipográfica `”`. Isso vale para tudo que vem de pedidos, comandas, clientes e caixa, em todas as telas de uma vez.
  - Criada a função única `Fomito.esc` (`utils.js`), que escapa `& < > " '`. Ela deve substituir, com o tempo, as 31 funções de escape locais que existem hoje, cada uma com regras diferentes.
  - A tela do motoboy usa `Fomito.esc` nos dois pontos vulneráveis (nome do cliente e bairro).
- **Arquivos:** `public/compartilhado/js/api.js`, `public/compartilhado/js/utils.js`, `public/motoboy/motoboy.js`
- **Efeito visível:** um nome com aspas, como `Bar do "Zé"`, aparece com aspas tipográficas, `Bar do ”Zé”`.
- **Pendente (manutenção):** trocar os 31 escapes locais por `Fomito.esc` e adicionar uma política de segurança (CSP) nas páginas.

### 1.2 Invasão de conta do cliente pelo "Esqueci a senha"

- **Problema:** o limite de pedidos de código usava o telefone como foi digitado. Bastava variar o formato (`5511...`, `(11) ...`, `11...`) para fugir do limite. Com um código de só 4 números, a chance de invadir uma conta em um dia passava de 50%. De quebra, o ataque disparava dezenas de mensagens no WhatsApp da loja, o que arrisca o banimento do número.
- **O que mudou:**
  - O limite passa a contar pelo **celular normalizado**: 6 códigos por hora **e 10 por dia** por conta.
  - O código passa a ter **6 números**, tanto para criar ou trocar a senha quanto para trocar o celular. As telas do cliente foram ajustadas: campo com 6 dígitos e textos atualizados.
- **Arquivos:** `src/rotas.js`, `src/servicos.js`, `public/cliente/cliente.js`
- **Efeito:** a chance de acertar o código cai de mais de 50% por dia para menos de 0,01% por dia.

### 1.3 Servidor inteiro caindo por uma falha do banco no WhatsApp

- **Problema:** quando o WhatsApp salvava a sessão e o banco falhava naquele instante, o erro não era tratado e o Node derrubava o processo. Todas as telas caíam e o Render precisava religar o servidor.
- **O que mudou:**
  - O salvamento da sessão e o tratamento de conexão do WhatsApp passaram a ter tratamento de erro.
  - Uma proteção global (`unhandledRejection`) registra no terminal qualquer erro desse tipo sem derrubar a loja.
- **Arquivos:** `src/whatsapp.js`, `src/server.js`

### 1.4 Erro do banco deslogando todo mundo

- **Problema:** se o banco demorava ou falhava ao conferir a sessão, o sistema apagava o login. Garçom, motoboy, atendente e clientes caíam para a tela de login no meio do serviço.
- **O que mudou:**
  - Só sai do login quem tem sessão **vencida ou adulterada**.
  - Falha do banco responde "O sistema perdeu a conexão por um instante. Tente de novo." e a pessoa continua logada.
  - Erros do tipo "fora do ar por um instante" (503) agora mostram essa mensagem clara, em vez de "Algo deu errado no servidor".
- **Arquivos:** `src/auth.js`, `src/server.js`

### Testes do lote 1

- **Novo arquivo** `test/seguranca.test.js`, com 8 verificações:
  - sessão mantida quando o banco cai (equipe e cliente);
  - sessão adulterada ou vencida continua saindo;
  - código com 6 números;
  - código errado ou incompleto é recusado;
  - formatos diferentes do mesmo celular somam no mesmo limite.
- **Suíte completa:** **97 de 97 passando** (eram 89).

---

## Lote 4 · Proteção dos testes ✅ (commit local `4741c98`)

- **Problema:** os testes apagam tabelas (caixa, pedidos, comandas) do banco indicado em `DATABASE_URL_TESTE`, sem conferir nada. Colar a URL de produção por engano apagaria os dados reais.
- **O que mudou:** os testes só rodam se o banco tiver nome terminado em `_teste` (ou `_test`) **e** for diferente do `DATABASE_URL`. Caso contrário, param com uma mensagem explicando o motivo.
- **Arquivo:** `test/ajuda-banco.js`
- **Verificado:** apontar para o banco de uso (`fomito`) é recusado.

---

## Lote 2 · Pedido e dinheiro ✅ (local, revisado, aguardando commit)

### 2.1 "Aceitar" em dois aparelhos fazia o pedido pular para "pronto"

- **Problema:** o servidor avançava o pedido a partir do status atual, sem saber o que a tela mostrava. Quando o balcão e a cozinha tocavam "Aceitar" quase juntos, o primeiro toque levava a "em preparo" e o segundo a "pronto".
- **Consequências:** o pedido sumia da fila da cozinha, o motoboy era avisado e o cliente recebia no WhatsApp "pronto" com o lanche ainda na chapa. Na retirada por convênio, um terceiro toque concluía o pedido sem pagamento.
- **O que mudou:**
  - A tela envia o status que estava mostrando (`de`).
  - Se outro aparelho já mudou o pedido, o servidor recusa com "O pedido #X já mudou em outro aparelho. A tela vai atualizar."
  - Pedido sem essa informação, vindo de uma tela antiga, também é recusado e pede para atualizar a página.
- **Arquivos:** `src/servicos.js`, `public/compartilhado/js/pedidos.js`, `public/painel/painel.js`

### 2.2 Desconto e valor a mais: só o administrador (decisão do dono)

- **Problema:** motoboy, garçom e atendente podiam registrar qualquer valor menor que o pedido (ex.: R$ 1) com um motivo qualquer. A bolsa dele fechava "batendo".
- **O que mudou:**
  - **Servidor:** mudar o valor cobrado (desconto ou a mais) só é aceito do perfil **administrador**, em **cinco caminhos**:
    - entrega (motoboy);
    - fechar conta da mesa (garçom);
    - retirada no balcão;
    - "dar de desconto" ao receber o convênio;
    - **"Corrigir pagamento" no caixa.** O atendente continua corrigindo forma, troco e caixa, mas não o valor de uma venda de pedido ou mesa. Esse caminho foi apontado pela revisão independente.

    Os outros perfis recebem: "Só o administrador pode dar desconto ou cobrar outro valor. Cobre o valor do pedido ou chame o administrador."
  - **Telas:**
    - O link "Cobrar outro valor" e a opção "Dar de desconto" do convênio **só aparecem para o administrador**.
    - No "Corrigir pagamento", o campo valor fica travado para os demais.
- **Arquivos:** `src/regras.js`, `src/servicos.js`, `src/rotas.js`, `public/compartilhado/js/ajuste-valor.js`, `public/painel/convenios.js`, `public/painel/caixa.js`
- **Como fica a operação:** o desconto é dado pelo administrador **no próprio pedido** (botão "Pagamento", item 2.6), antes de o motoboy sair ou o cliente retirar. Quem recebe já cobra o valor com desconto.

### 2.3 Valor digitado com ponto virava 100 vezes maior

- **Problema:** as telas tratavam todo ponto como separador de milhar. Num celular cujo teclado mostra ".", "50.00" virava R$ 5.000. Isso errava o troco calculado e, no fechamento, "220.50" virava R$ 22.050.
- **O que mudou:** criada a função única `Fomito.valor`, que aceita vírgula ou ponto como decimal:
  - `50,00` e `50.00` → 50
  - `1.500,00` e `1.500` → 1.500

  Ela substitui 13 leituras de valor: motoboy, garçom, janela de pagamento do painel, caixa, "cobrar outro valor", preço do produto, preço por tamanho, preço de adicional (2), limite do convênio, "troco para" do cliente, troco do pedido lançado no painel e taxa de entrega.
- **Arquivos:** `public/compartilhado/js/utils.js`, `public/motoboy/motoboy.js`, `public/garcom/garcom.js`, `public/painel/painel.js`, `public/painel/caixa.js`, `public/painel/cardapio.js`, `public/painel/convenios.js`, `public/compartilhado/js/ajuste-valor.js`

### 2.4 Corrigir um pagamento depois que o caixa fechou dava erro

- **Problema:** para lançar a correção num caixa já fechado, o sistema reabre esse caixa sozinho. Na reabertura, ele "contava" o saldo total (dinheiro, cartão e Pix) e comparava só com o dinheiro. Em caixas que guardam cartão ou Pix, como a bolsa do motoboy, a diferença falsa travava a correção com "escreva o motivo da diferença".
- **O que mudou:** a reabertura conta só o dinheiro do caixa. Não aparece diferença falsa nem ajuste de abertura indevido.
- **Arquivo:** `src/caixa/ponte.js`

### 2.5 Revisar um fechamento já acertado na abertura seguinte contava a diferença duas vezes

- **Problema:**
  1. Dia 1 fechou com falta de R$ 20.
  2. O dia 2 abriu contando R$ 20 a mais, e a abertura acertou a diferença.
  3. Depois, o admin revisou o dia 1.
  4. O caixa passava a "ter" R$ 20 que não existiam, e o próximo fechamento mostrava uma falta falsa na conta de quem fechou.

  O mesmo acontecia ao cancelar um lançamento daquele dia.
- **O que mudou:**
  - Se a abertura **imediatamente seguinte** já acertou a diferença, revisar o fechamento antigo ou cancelar lançamento dele é recusado, com a explicação.
  - Quando a abertura seguinte bateu, a revisão continua permitida, mesmo que outro dia mais adiante tenha diferença.
- **Arquivos:** `src/caixa/sessoes.js`, `src/caixa/revisao.js`, `src/caixa/movimentos.js`

### 2.6 Botão "Pagamento" no cartão do pedido: desconto do início ao fim (pedido do dono)

- **Como funciona:**
  - No cartão do pedido (entrega e retirada), o **administrador** vê o ícone de moeda "Pagamento". Ele também aparece como botão "Dar desconto" no detalhe do pedido.
  - O botão acompanha o pedido em **Novos → Em preparo → Pronto → Em rota**, até ele ser pago.
  - Na janela, o admin escolhe **R$ ou %**, digita o valor, vê o **novo total na hora** e escreve o **motivo**. Há atalhos: cortesia da casa, cliente fiel, atraso na entrega e produto com problema.
  - Dá para **mudar** ou **tirar** o desconto enquanto o pedido não foi pago. Cada mudança fica no histórico do pedido, com quem fez e quando.
- **Onde o novo total aparece:**
  - **Painel:** cartão com o valor riscado e o novo total, faixa "Desconto de R$ X (10%) · motivo", troco a separar ou a levar, detalhe do pedido, janela "Cliente retirou" e **cupom** impresso (linhas "Desconto" e "A COBRAR").
  - **Motoboy:** "Cobrar em dinheiro · com desconto", valor a cobrar, troco a levar e janela de finalizar a entrega.
  - **Cliente (cardápio):** acompanhamento e "Meus pedidos" mostram "Valor do pedido", "Desconto da loja" e "Total a pagar". O motivo não aparece para o cliente.
  - **WhatsApp:** as mensagens com `{total}` passam a usar o valor com desconto.
- **No pagamento:**
  - Quem recebe cobra o valor com desconto **sem precisar fazer nada**.
  - O desconto entra no caixa como o "ajuste" que já existia: caixa, bolsas e relatório "Descontos e valores a mais" continuam funcionando.
  - O movimento guarda **quem autorizou** (`autorizadoPor`).
- **Regras:**
  - Só administrador.
  - O desconto precisa ser maior que 0 e menor que o valor do pedido; a porcentagem fica entre 0 e 100.
  - Motivo com pelo menos 3 letras.
  - Pedido pago ou cancelado não muda mais.
  - **Pedido de convênio não tem desconto aqui**: ele é dado ao receber o convênio, na página Convênios.
- **Fora do escopo, por decisão do dono:** mesas. O desconto da mesa continua no fechamento da conta, só pelo administrador.
- **Arquivos:**
  - **Servidor:** `src/servicos.js` (`descontoPedido`, `aCobrar`), `src/rotas.js` (`POST /api/pedidos/:num/desconto`, só admin), `src/regras.js`, `src/whatsapp.js`
  - **Telas:** `public/compartilhado/js/pedidos.js`, `public/painel/painel.js`, `public/painel/pedido.js`, `public/motoboy/motoboy.js`, `public/cliente/cliente.js`, `public/compartilhado/js/alertas.js`, `public/compartilhado/css/base.css`

### 2.7 "Aceitar" passa a se chamar "Iniciar" (pedido do dono)

- **O que mudou:**
  - O botão do cartão na coluna "Novos" agora diz **"Iniciar"**, tanto para pedidos quanto para rodadas de mesa.
  - O título do cupom impresso nesse momento passa a ser "Pedido iniciado".
  - O comportamento não mudou: o pedido vai para "Em preparo" e, se configurado, imprime o cupom.
- **Arquivos:** `public/painel/painel.js`, `public/painel/comandas.js`

### 2.8 Ajustes da revisão independente

Um revisor independente conferiu os lotes 1 e 2. Os achados e o que foi feito com cada um:

- **ALTO, corrigido:** "Corrigir pagamento" permitia ao atendente mudar o valor da venda, o que era um quinto caminho para dar desconto. Ver 2.2.
- **MÉDIO, corrigido:** a trava da revisão olhava qualquer abertura futura e acabava bloqueando todo o histórico. Agora olha só a abertura seguinte. Ver 2.5.
- **MÉDIO, corrigido:** o teste de cancelamento não testava o código novo. Agora usa um lançamento manual.
- **BAIXO, corrigido:** nomes da equipe com aspas deixavam de bater com os pedidos (ex.: as entregas do motoboy sumiam da tela dele). O filtro de aspas passou a valer também para a sessão e a lista da equipe.
- **BAIXO, corrigido:** 5 campos de valor ainda usavam a leitura antiga. Ver 2.3.
- **BAIXO, corrigido:** faltavam testes para a retirada e para o "Corrigir pagamento" feitos por quem não é admin. Os testes foram criados.
- **BAIXO, risco registrado e não corrigido:** o limite de códigos de senha fica na memória do servidor.
  - Ele zera quando o servidor reinicia, e o plano grátis do Render reinicia com frequência.
  - Alguém pode gastar os 10 códigos do dia de um cliente, que fica sem recuperar a senha até o dia seguinte.
  - **Para decidir:** guardar a contagem no banco.

### Testes do lote 2

- **Novo arquivo** `test/pedido-dinheiro.test.js`, com 12 verificações:
  - leitura de valores digitados;
  - desconto recusado para motoboy, garçom e atendente e aceito para o admin;
  - dois "Iniciar" simultâneos resultam num aceite só;
  - motoboy, balcão e "Corrigir pagamento" barrados ao tentar desconto;
  - botão "Pagamento": desconto em % e R$, mudança, histórico, motoboy cobrando o valor com desconto, caixa recebendo o valor certo, pedido pago travado, tirar o desconto e convênio recusado;
  - reabertura sem diferença falsa;
  - revisão e cancelamento conforme a abertura seguinte.
- **Suíte completa:** **109 de 109 passando**.
- **Ainda não verificado no navegador:** o visual do botão "Pagamento" e da janela. Esse teste fica com o Lucas.

---

## Lote 2b · Pagamento a qualquer momento, acréscimo e estorno ✅ (local)

Substitui o desconto do item 2.6: o pedido agora guarda um **ajuste** (desconto **ou** acréscimo) no lugar do antigo campo de desconto.

### Botão "Pagamento" do cartão (entrega e retirada)

- **O que cada perfil vê:**
  - **Administrador:** a janela mostra o valor do pedido, o ajuste atual e o valor a cobrar, com as opções:
    - **Registrar pagamento**;
    - **Aplicar ou alterar desconto**;
    - **Aplicar ou alterar acréscimo**;
    - **Remover** o desconto ou acréscimo (só quando o pedido tem um).
  - **Atendente:** vai direto para **Registrar pagamento**.
- **Desconto e acréscimo:**
  - em R$ ou %, com motivo obrigatório e prévia do novo valor;
  - um ajuste por vez: um novo substitui o anterior;
  - o acréscimo tem limite de R$ 200,00;
  - tudo fica no histórico do pedido.
- **Registrar pagamento:**
  - Usa a mesma janela de pagamento do balcão: forma, valor recebido, troco e caixa.
  - O valor **entra no caixa na hora**, no caixa de quem registrou. Não vai para a bolsa do motoboy.
  - O cartão mostra a etiqueta **"Pago"** e a faixa "Pagamento recebido: R$ X em Pix · Ana às 19:40. Não cobrar novamente".
- **Depois de pago:**
  - O pedido segue normalmente na cozinha.
  - **Motoboy:** vê "Pagamento já recebido pela loja · Não cobrar na entrega" e só **confirma a entrega**. Nada entra na bolsa dele.
  - **Retirada:** "Cliente retirou" conclui sem pedir pagamento.
  - **Cupom:** imprime "PAGO - NAO COBRAR" e não mostra troco.
  - Desconto, acréscimo e novo pagamento ficam bloqueados.

### Cancelar um pedido já pago

- A janela de cancelamento avisa que o pagamento será **estornado no caixa** e que a devolução ao cliente deve ser feita pela loja.
- Ao confirmar:
  - o lançamento no caixa é **cancelado**, mas não é apagado: fica riscado como "Pagamento estornado", com o motivo e quem cancelou;
  - o fechamento e as bolsas deixam de contá-lo;
  - o pedido guarda o estorno (valor, forma, quem e quando).
- **Exceção:** se o pagamento foi registrado num caixa que **já fechou**, o cancelamento é recusado com a orientação de estornar pelo caixa antes.

### Arquivos

- **Servidor:** `src/servicos.js` (`ajustarPedido`, `pagarPedido`, entrega, retirada e cancelamento), `src/rotas.js` (`POST /api/pedidos/:num/ajuste`, só admin; `POST /api/pedidos/:num/pagar`, admin e atendente), `src/regras.js`, `src/whatsapp.js`
- **Telas:** `public/compartilhado/js/pedidos.js`, `public/compartilhado/js/contas-caixa.js`, `public/compartilhado/js/alertas.js`, `public/painel/painel.js`, `public/painel/pedido.js`, `public/painel/caixa.js`, `public/motoboy/motoboy.js`, `public/cliente/cliente.js`

### Testes

- **Desconto:** em % e R$, mudança e histórico; motoboy cobrando o valor com desconto; caixa recebendo o valor certo; bloqueado depois de pago.
- **Acréscimo:** com limite; substitui o desconto anterior; remoção; convênio recusado.
- **Pagamento antecipado:** caixa recebe na hora com o acréscimo; pagamento duplicado bloqueado; motoboy só confirma, sem cobrar de novo; retirada paga só confirma.
- **Cancelamento de pedido pago:** estorno no caixa, lançamento cancelado e não apagado, resumo do caixa sem o valor, saldos conferidos.
- **Suíte completa:** **111 de 111 passando**.
- **Ainda não verificado no navegador:** a janela "Pagamento" e as faixas novas do cartão.

---

## Lote 5 · Linguagem profissional e cordial ✅ (local)

Decisão do dono: tom **profissional e cordial**. As regras, o vocabulário e os exemplos aprovados estão em [`GUIA-LINGUAGEM.md`](GUIA-LINGUAGEM.md).

### O que mudou

- **Cerca de 1.100 textos revisados em 54 arquivos.** Foi trocado só o texto que as pessoas leem. Lógica, identificadores, status e dados ficaram como estavam.

| Parte | Textos |
|---|---|
| Telas do cliente e portal | ~115 |
| Painel de pedidos, cardápio, clientes, comandas e avaliações | ~250 |
| Caixa, financeiro, fechamentos, relatórios, estoque e convênios | ~490 |
| Garçom, motoboy, componentes compartilhados e cupom | ~95 |
| Mensagens do servidor | ~125 |
| Mensagens de WhatsApp | 14 modelos, mais a reativação |

- **Exemplos:**
  - "Recebi e entreguei" → "Confirmar entrega e recebimento"
  - "Pode vir buscar na loja" → "Seu pedido está pronto para retirada."
  - "Algo deu errado no servidor. Tente de novo." → "Não foi possível concluir a operação. Tente novamente."
  - "Escreva o motivo" → "Informe o motivo"
  - "Bateu certinho" → "Sem diferença"
  - "Deveria ter" → "Saldo esperado"
- **WhatsApp:**
  - **Textos:** sem gírias ("na chapa", "Boa notícia", "Oi, tudo bem?", "Bom apetite"), no máximo um emoji no fim e exclamação só na saudação ou no agradecimento.
  - **Cliente sem nome:** a mensagem usa "Cliente". Antes saía "tudo bem, seu pedido...".
  - **Mensagens já salvas na loja (decisão do dono, opção "a"):** ao ligar, o sistema troca pelo texto novo as mensagens que ainda estão com um texto padrão antigo. Mensagens personalizadas pelo dono são preservadas. A lista de textos antigos está em `src/padrao/whatsapp-textos-antigos.json`. Na cópia local, a troca já foi feita.
  - **Status "pedido recebido":** o texto da tela do cliente foi alinhado com o do WhatsApp ("Em breve iniciaremos o preparo").

### Deixados de propósito

- O slogan da marca ("Lanches na chapa desde 2012").
- Os rótulos do cupom que o dono pode editar e o rodapé "Obrigado pela preferência!".
- Os textos usados como dado pelo código: "Iniciar", "Produto esgotado", "Pedido cancelado", "Casa", "Trabalho", "Outro" e "Retirada".
- Os comentários do código.
- O texto de reativação que o dono já salvou. Só o padrão desse texto mudou.

### Testes

- **Mensagens de erro:** 3 testes que conferiam esses textos foram atualizados.
- **Novo** `test/linguagem.test.js`: um texto antigo vira o novo e um texto personalizado é preservado.
- **Suíte completa:** **112 de 112**.

### Pontos de redação para o dono decidir

> **Respondidos em 05/12/2026** (PLANO-CAIXA-E-CONFIGURACOES.md, seção 8): 1 "Bem-vindo"; 2 "Marcar pronto"; 3 "Sumidos"; 4 "Comer no local" nos dois; 5 manter; 6 "Registrar"; 7 manter os novos; 8 "Maquininha"; 9 manter um emoji no fim. Os itens 4 e 6 pedem ajuste de texto, a fazer num lote de redação.

1. Saudação no masculino ("Bem-vindo, {nome}!") ou neutra ("Boas-vindas")?
2. "Marcar pronto" ou "Concluir preparo"?
3. "Sumidos" ou "Inativos", no segmento de clientes?
4. "Comer no local" (cliente) e "Consumo no local" (painel): alinhar?
5. "Bateu" / "Bateu com ajuste" passaram a "Sem diferença" / "Conferido com ajuste". Está bom assim?
6. Padronizar "Registrar" no lugar de "Lançar" em todo o caixa e no estoque?
7. Os cabeçalhos do CSV de Fechamentos mudaram ("Abriu com" → "Valor de abertura"). Alguma planilha depende dos nomes antigos?
8. "Maquininha" ou "Máquina de cartão"?
9. Manter um emoji no fim de algumas mensagens de WhatsApp (🛵, 💛, 😊)?

---

## Lote 6 · Reformulação do caixa

A proposta tem quatro fases:

- **A:** telas pedidas pelo dono;
- **B:** novo cadastro de caixa;
- **C:** fim da contabilidade duplicada, entre o caixa do dia antigo e o caixa novo;
- **D:** fechamento às cegas e sugestão de sangria.

As fases B a D aguardam a escolha do dono sobre os itens sugeridos.

### Fase A ✅ (local)

- **Visão geral: quadro "Saldo dos caixas".**
  - Lista cada caixa ativo com o **tipo**, a **situação** (aberto, fechado ou "sempre disponível", para quem não abre e fecha) e o saldo em **dinheiro**, **cartão** e **Pix**.
  - Mostra o **saldo atual** de cada caixa e uma linha de **total**.
  - Atualiza sozinho a cada movimentação, porque usa os dados de tempo real que a tela já recebe.
  - Tem um botão "Ver movimentações".
- **Movimentações: o rodapé mostra só os totais do filtro.**
  - O rodapé fica com **Entradas − Saídas = Consolidado**.
  - Saíram da página o "Saldo inicial", o "Saldo final", a coluna "Saldo" (acumulado linha a linha) e o "saldo atual" no subtítulo.
  - O saldo de cada caixa agora fica na Visão geral.
  - **Não mudou:** a exportação em CSV e PDF de Movimentações continua com os saldos. Se o dono quiser, ela também pode ser alterada.
- **Arquivos:** `public/painel/painel.js` (Visão geral) e `public/painel/financeiro.js` (Movimentações)
- **Testes:** 112 de 112. As mudanças são só de tela e os cálculos não mudaram. Falta a conferência visual no navegador.

### Fase C · P0 a P2 ✅ (local)

Primeiros passos do plano técnico [`FASE-C-PLANO-TECNICO.md`](FASE-C-PLANO-TECNICO.md). Nada muda para quem usa: o caixa antigo continua sendo gravado e lido como antes. Estes passos preparam o caixa novo para ser a única fonte.

- **P0 · Teste de referência** (`test/fase-c-equivalencia.test.js`)
  - Um dia completo de operação com os serviços de verdade: juntar o dia de ontem com o de hoje, entrega em dinheiro com taxa, retirada no Pix, pagamento antecipado com cancelamento e estorno, mesa dividida em 3 com uma parte no convênio, redivisão 3 → 4, correção de débito para Pix com troca de caixa, venda rápida com estoque desfeita, venda rápida no Pix, retirada no convênio, convênio recebido com desconto e fechamento do dia.
  - Registra o que o caixa antigo produz: os pagamentos do dia, o resumo (vendas, formas, vendas rápidas, ajustes e convênio recebido), o fechamento guardado, os pagamentos da comanda e os campos dos pedidos.
  - Confere a coerência com o caixa novo: saldo guardado = soma dos movimentos, e a soma de cada caixa igual à do caixa antigo.
- **P1 · O caixa novo guarda o que faltava** (lacunas 1 a 5 do plano), sem mudar o comportamento:
  - cada lançamento de pagamento guarda o tipo, a hora, o valor recebido e o troco, o cliente, o estoque da venda rápida, a divisão da mesa e a correção que criou aquela versão (antes, depois, quem, quando, motivo e a troca de caixa);
  - o cancelamento guarda o tipo: correção, venda rápida desfeita ou estorno;
  - **versão da correção vinda do banco** (a maior já lançada + 1), e não mais da lista de correções do caixa antigo. Sem isso, quando o caixa antigo deixar de ser gravado, a segunda correção do mesmo pagamento repetiria a chave e o pagamento sumiria do caixa. O plano falava em "contagem"; foi usada a maior versão + 1 porque a parte nova de uma redivisão já nasce na versão 1 e a contagem repetiria a chave;
  - índice por comanda em `caixa_movimentos`.
- **P2 · Adaptador** (`src/caixa/pagamentos.js`): remonta, a partir do caixa novo, os pagamentos no mesmo formato do caixa antigo.
  - `doTurno` (todos os pagamentos de um turno), `porRef` (um pagamento) e `daComanda` (os pagamentos de uma mesa, com a parte do convênio e o telefone).
  - A entrega com taxa (duas linhas) volta a ser um pagamento só; as correções saem das versões ligadas por "substitui"; o cancelamento por desfeita ou estorno volta a ser "desfeita".
  - **Provisório (lacuna 6):** a venda paga com convênio não entra em caixa nenhum e ainda não está ligada ao turno no caixa novo. Por enquanto ela vem do registro do turno antigo, isolada numa função própria, até o P4.
- **Diferenças conhecidas entre o adaptador e o caixa antigo:**
  - a hora do "desfeita" é a do cancelamento no caixa novo, alguns milissegundos depois;
  - o motivo do "desfeita" vem do cancelamento, que guarda até 160 caracteres do motivo digitado (o caixa antigo guarda até 200);
  - o nome do caixa é o atual (se o caixa for renomeado, o caixa antigo mostra o nome da época);
  - lançamentos gravados antes do P1 não têm recebido, troco, tipo e hora: o adaptador só deve ser usado em turnos abertos depois do P1 (é a marca por turno prevista no P4).
- **Arquivos:** `src/caixa/ponte.js`, `src/caixa/movimentos.js` (tipo do cancelamento), `src/caixa/pagamentos.js` (novo), `src/caixa/index.js` (lista), `src/servicos.js` (só passa o tipo do cancelamento), `src/schema.sql` (índice), `test/fase-c-equivalencia.test.js` (novo)
- **Testes:**
  - as linhas novas trazem os campos; duas correções seguidas do mesmo pagamento, inclusive sem o histórico do caixa antigo e na parte nova da redivisão;
  - adaptador comparado lado a lado com o caixa antigo: mesmos pagamentos, campos e ordem, e o mesmo resumo do dia, num turno fechado e num turno aberto com novas correções;
  - **suíte completa: 138 de 138.**

### Fase C · P3 a P5 ✅ (local)

O caixa novo passa a ser a única fonte dos pagamentos, mas **só nos turnos abertos depois da publicação**. As telas não mudaram: elas recebem os pagamentos no mesmo formato de antes.

- **Marca por turno** (`dados.contabilidade = 'nova'`)
  - O turno aberto pelo primeiro caixa já nasce marcado. Um helper único (`pagamentos.turnoNovo`) decide o caminho.
  - Turno sem a marca segue **inteiro no caminho antigo**: lê e grava o JSON como antes. Isso vale para os turnos antigos e para o que estiver aberto no dia da publicação.
- **P3 · O servidor lê do caixa novo** (só no turno marcado)
  - Usam o adaptador: corrigir pagamento, desfazer venda rápida, refazer a divisão da mesa, estorno do pedido pago e cancelado, pagamentos da comanda e o retrato do fechamento do dia.
  - Continua valendo a regra de só mexer nos pagamentos do turno aberto.
- **P4 · Fim da gravação no JSON** (só no turno marcado)
  - O turno guarda só o turno: dias, abertura e o fechamento. Ele não tem mais `movimentos`, `motoboys` nem `garcons`.
  - O id do pagamento continua `m<hora>-<n>`, gerado no servidor, e é o `detalhes.ref` do caixa novo. Sem a lista do JSON, o `n` vem de um contador do servidor, que desempata pagamentos do mesmo milissegundo.
  - **Venda paga com convênio (lacuna 6):** ela fica guardada com o id do turno no pedido (`pagamentoConvenio`) ou na comanda (`pagamentosConvenio` e `turnoConvenio`). A refação da divisão regrava a parte do convênio. Esses campos da comanda não vão para as telas.
  - **Pedido tirado do convênio:** com o turno ainda aberto, a venda sai da lista do dia. Ela fica marcada como estornada no pedido e nada é apagado. Com o turno já fechado, a venda continua no dia em que foi vendida, como já acontecia no caminho antigo.
  - Na troca de nome de garçom ou motoboy, o turno marcado não mexe no JSON. A bolsa no caixa novo continua sendo renomeada.
  - Dois índices parciais novos em `schema.sql`, para achar a venda no convênio pelo turno.
- **P5 · Tempo real e página do dia**
  - Administrador e atendente: com o turno marcado, `caixa.aberto.movimentos` vem do adaptador, no mesmo formato de antes.
  - **Os 30 fechamentos completos deixaram de ir a cada 3 s**, para todos os perfis. Conferido com `grep` em `public/`: nenhuma tela usa. O único lugar é `renderCaixa`, que lê `fechamentos` e não usa. A página Fechamentos e a página do dia pedem os dados ao servidor.
  - Página do dia (`fechamentoCompleto`): o turno marcado usa o adaptador e o turno antigo continua lendo o JSON guardado.
- **Diferenças entre o caminho antigo e o novo que continuam**
  - As três do P2: a hora do "desfeita", que fica alguns milissegundos depois; o motivo do "desfeita", com até 160 caracteres; e o nome atual do caixa.
  - **Troca de nome de garçom ou motoboy com o turno marcado aberto:** os pagamentos já feitos continuam com o nome da época. No caminho antigo, eles passavam para o nome novo. Por isso, a conta antiga das "bolsas" por nome, que é calculada na tela, separa a mesma pessoa em duas até o turno fechar. O dinheiro no caixa novo não muda.
  - O contador do id parte do princípio de **um servidor só**, como hoje no Render. Com dois servidores, dois pagamentos no mesmo milissegundo poderiam repetir o id.
- **Ficou para o P6 (telas):**
  - a comanda, o resumo do caixa e o agrupamento por caixa ainda somam `aberto.movimentos` no navegador;
  - o painel ainda recebe todos os pagamentos do turno a cada 3 s, agora montados pelo adaptador;
  - "Pagamentos do dia" ainda não é carregado só quando aberto;
  - o valor padrão `caixa.fechamentos` em `api.js` e `caixa.js` e a variável sem uso em `renderCaixa` saem junto com o resto.
- **Riscos para a publicação**
  - **Turno aberto no dia:** ele termina no caminho antigo. O próximo turno, aberto depois que o último caixa fechar, já nasce marcado. Não é preciso fechar o dia antes de publicar.
  - **Voltar à versão anterior com um turno marcado aberto quebra os recebimentos**, porque o código antigo espera `dados.movimentos`. Se for preciso voltar, feche o dia antes. Mesmo assim, os turnos marcados já fechados ficam sem os pagamentos no JSON, e a página desses dias perde a lista na versão antiga.
  - Na primeira subida, o `schema.sql` cria os dois índices novos em `pedidos` e `comandas`. É rápido em tabelas pequenas, mas trava as escritas nessas tabelas durante a criação. Por isso, publique fora do horário de pico.
- **Arquivos:** `src/servicos.js`, `src/caixa/pagamentos.js` (marca e convênio gravado), `src/estado.js`, `src/rotas.js` (troca de nome), `src/schema.sql` (índices), `test/ajuda-banco.js` (`pagamentosAbertos`), `test/pedido-dinheiro.test.js` (lê pelos dois caminhos), `test/fase-c-equivalencia.test.js`
- **Testes:**
  - a marca: o turno novo nasce marcado e o turno aberto à moda antiga continua sem a marca;
  - o teste de referência roda num turno à moda antiga, inserido sem a marca;
  - P3: com o JSON esvaziado, o turno marcado corrige, refaz a divisão, desfaz, estorna e fecha o dia lendo do caixa novo;
  - **P4: o roteiro do P0 num turno marcado dá exatamente o mesmo resultado do turno antigo.** São comparados os pagamentos, o resumo do dia, o fechamento, a comanda com o telefone do convênio, os pedidos, o estoque devolvido, o convênio quitado, a conferência vazia e a soma por caixa. O turno marcado fica sem `movimentos` no JSON;
  - P4: pedido tirado do convênio com o turno aberto e com o turno fechado;
  - P5: o estado de cada perfil vem sem `fechamentos`, e `aberto.movimentos` é igual ao adaptador; a página do dia funciona nos dois caminhos;
  - **suíte completa: 157 de 157.**

### Fase C · revisão independente ✅ (local)

Um revisor independente, com olhar de auditoria financeira, conferiu do P0 ao P5.

- **Conclusão:** **sem defeito crítico ou alto.** O dinheiro bate entre os dois caminhos nos cenários do roteiro e em outros quatro que o revisor montou:
  - entrega com taxa corrigida duas vezes e estornada;
  - correção abaixo da taxa;
  - venda rápida corrigida e desfeita;
  - mesa 100% no convênio, redividida e corrigida.

  O turno antigo não regrediu, e a transição entre o dia antigo e o dia novo funciona.
- **MÉDIO, corrigido: pagamento sumindo com id repetido.**
  - **Problema:** no dia novo, o caixa novo é a única fonte dos pagamentos. Se dois servidores gerassem o mesmo id de pagamento no mesmo milissegundo (por exemplo, numa sobreposição durante um deploy), o segundo pagamento era descartado sem aviso.
  - **Correção:**
    - o id ganhou 3 dígitos sorteados, o que torna a repetição quase impossível e mantém a ordem;
    - se a repetição acontecer mesmo assim, o lançamento é **recusado com erro** ("Não foi possível registrar o pagamento agora. Tente novamente."), em vez de sumir.
  - **Teste novo:** `test/fase-c-id-repetido.test.js`.
- **BAIXO, corrigido: dados internos do convênio na tela do cliente.** O pedido enviado às telas, inclusive ao cliente, levava a ligação interna do convênio com o dia, com o nome de quem recebeu. Agora esse dado é retirado na saída para as telas. O servidor continua guardando o dado.
- **BAIXOS para o P6:**
  - **Correção de mesa lenta:** a correção de uma mesa no dia novo ainda consulta o histórico antigo à toa. O resultado está certo, mas fica mais lento conforme o histórico cresce.
  - **Troca de nome de garçom ou motoboy com o dia novo aberto:** os pagamentos já feitos mantêm o nome antigo. Uma correção que troca a forma sem escolher o caixa pode cair no caixa padrão do nome antigo.
- **Suíte completa: 160 de 160.**

### Fase C · P6 (telas) ✅ (local, conferido pelo dono no navegador em 02/12/2026)

As telas mostram as mesmas informações de antes. O que mudou é **de onde** elas tiram os dados: deixam de somar a lista antiga de pagamentos no navegador e deixam de receber essa lista a cada atualização do tempo real.

- **Comanda fechada** (Comandas › Concluídas e "Ver a comanda" no Caixa)
  - O bloco "Pagamento" vem dos pagamentos guardados na própria comanda. O servidor já os atualiza a cada correção e a cada nova divisão.
  - "Correções no caixa" vem das correções guardadas na comanda. A partir de agora, cada correção de pagamento de mesa também fica registrada nela. A nova divisão continua no histórico da divisão, como antes.
  - Só a equipe recebe essas correções. O cliente não vê quem corrigiu nem o motivo.
  - A página de um dia anterior continua usando os pagamentos daquele dia.
- **Contas do caixa** (`contas-caixa.js`) em duas partes:
  - `resumoVendas`: vendas, formas de pagamento, vendas rápidas, ajustes e convênio recebido. Vale para qualquer dia.
  - `gavetaEBolsas`: o legado da gaveta e das bolsas por nome, usado só nos dias antes de 01/12.
  - `resumo()` continua dando o mesmo resultado. Ele foi comparado com a versão anterior em 20 mil listas aleatórias.
- **Agrupamento por caixa:** quando o pagamento já traz o caixa (todos desde 01/12), a tela não usa mais a conta antiga das bolsas por nome. Saíram a variável `fechamentos` sem uso e o valor padrão `caixa.fechamentos`.
- **"Pagamentos do dia" sob demanda**
  - A cada atualização, o painel recebe só um resumo pronto do servidor: o total de vendas, as vendas rápidas, os descontos, quantos pagamentos o dia tem e uma "versão" da lista.
  - A lista completa vem de `GET /api/caixa/pagamentos?turno=`, nos mesmos perfis de antes (administrador e atendente). Ela é pedida só quando o bloco está aberto ou quando uma janela precisa dela (corrigir, refazer a divisão, desfazer ou ver a correção). Depois disso, só é pedida de novo quando a versão muda.
  - Com o bloco fechado, nada é pedido.
  - Com o bloco aberto, a lista aparece um instante depois, com o aviso "Carregando os pagamentos…". O resto do bloco é igual ao de antes: foi comparado com a versão anterior com os mesmos pagamentos.
  - Dia já fechado (ou outro dia): a rota responde "Este dia da loja já foi fechado. Atualize a tela."
  - A página do dia continua pedindo os dados dela ao servidor, como já fazia.
- **Quanto o tempo real ficou mais leve:** a lista de pagamentos do turno deixou de ir a cada 3 s (ou a cada aviso de mudança) para o administrador e o atendente.
  - São cerca de 220 bytes por pagamento, ou seja, uns 34 KB num dia com 150 pagamentos (mais nos que têm correções).
  - No lugar dela vai um resumo de cerca de 450 bytes.
  - O servidor ainda monta a lista para calcular o resumo, mas não a envia.
- **BAIXOS da revisão, corrigidos**
  - **Correção de mesa lenta:** no dia novo, a correção de mesa não consulta mais o histórico antigo de todos os dias.
  - **Troca de nome com o dia novo aberto:** as vendas do garçom (mesas) ou do motoboy (entregas) no dia aberto passam para o nome novo, inclusive a parte paga no convênio, como acontecia no dia antigo.
  - **Diferença:** no dia antigo, o garçom só era renomeado nos pagamentos se tivesse bolsa. No dia novo, ele é renomeado sempre, para a correção sugerir o caixa certo.
- **O que não mudou de propósito**
  - O garçom e o motoboy continuam recebendo `movimentos: []`, como antes.
  - `Fomito.caixa.resumo` continua disponível, sem uso no Caixa do dia.
- **Transição no dia da publicação:** as correções de mesa feitas **antes** da publicação, no dia que estiver aberto, não aparecem em "Correções no caixa" no detalhe da comanda, porque não foram guardadas nela. Os pagamentos aparecem corretos, e a página do dia, depois de fechado, mostra tudo. A partir da publicação, todas as correções aparecem.
- **Arquivos:** `public/compartilhado/js/contas-caixa.js`, `public/compartilhado/js/caixa.js`, `public/compartilhado/js/api.js`, `public/painel/caixa.js`, `public/painel/comandas.js`, `src/caixa/pagamentos.js`, `src/estado.js`, `src/servicos.js`, `src/rotas.js`, `test/contas-caixa.test.js` (novo), `test/fase-c-p6.test.js` (novo), `test/fase-c-equivalencia.test.js` (P5: o estado sem a lista)
- **Testes:**
  - unidade do resumo das vendas, do legado, do resumo completo e dos cartões;
  - `daComanda` sem varrer o histórico;
  - troca de nome pela rota de verdade;
  - comanda com as correções, sem elas para o cliente;
  - `GET /caixa/pagamentos`: perfis, dia errado e a mesma versão do resumo;
  - dia antigo aberto lendo do registro antigo;
  - **suíte completa: 171 de 171.**

#### Roteiro de conferência no navegador (para o dono)

Use um dia aberto com algumas vendas: mesa dividida, entrega, retirada e venda rápida.

1. **Painel › Caixa.** A linha "Vendas do dia" (total, vendas rápidas e desconto) e o título "Pagamentos do dia · N pagamentos" mostram os mesmos números de antes.
2. **Abra "Pagamentos do dia".** Aparece "Carregando os pagamentos…" por um instante e depois a lista, com os mesmos cartões, filtros e contagens. Cada cartão mostra "em Caixa X" e o "Registro de correções" aparece no fim.
3. **Com o bloco aberto, registre uma venda rápida.** Ao fechar a janela, a venda aparece na lista e o total de vendas rápidas sobe.
4. **Corrija um pagamento** (lápis) trocando, por exemplo, cartão por Pix. A janela mostra os dados do pagamento. Depois de salvar, o cartão ganha a etiqueta "Corrigido" e a correção entra no registro.
5. **Num cartão de mesa:**
   - "Refazer a divisão" mostra o total e as partes corretas;
   - "Ver a comanda" mostra o bloco "Pagamento" com as formas atuais e, depois de uma correção feita no passo 4, o bloco "Correções no caixa".
6. **Desfaça uma venda rápida.** Ela fica riscada, com "Desfeita".
7. **Comandas › Concluídas › toque numa comanda paga.** Os blocos "Pagamento" e "Correções no caixa" aparecem como no passo 5.
8. **Caixa › Fechamentos › toque num dia.** A página do dia mostra tudo como antes, inclusive "Ver a comanda" e as movimentações.
9. **Equipe, com o dia aberto: troque o nome de um motoboy que já fez entrega hoje.** Em "Pagamentos do dia", as entregas dele passam a mostrar o nome novo.
10. **Entre como atendente.** O Caixa do dia e "Pagamentos do dia" funcionam igual. As telas do garçom e do motoboy não mudam.
11. **Opcional,** nas ferramentas do navegador (F12 › Rede):
    - `/api/estado` não leva mais `movimentos` em `caixa.aberto`; leva `resumo`;
    - `/api/caixa/pagamentos` só aparece quando o bloco é aberto ou uma janela de correção é usada.

---

## Próximos lotes

| Lote | Conteúdo | Situação |
|---|---|---|
| 6 · Reformulação do caixa | Proposta em discussão: página inicial com o saldo de cada caixa, rodapé de Movimentações (entradas, saídas e consolidado), novo cadastro de caixa e fim da contabilidade duplicada | Aguardando escolhas do dono |
| 3 · Telas e rede | Tela travada ou desatualizada sem aviso com rede ruim; avisos do motoboy e do garçom no Android | A fazer |

## Pontos para discutir com o gestor

- O repositório `HenriqueSant2704/Fomito` é **público**. Para um produto comercial, deveria ser privado.
- O plano grátis do Render "dorme" sem acesso. Para a loja em produção, é preciso um plano pago.
- As credenciais do Neon passaram por uma conversa: **trocar a senha do banco e o `JWT_SECRET`** antes da produção.
- A senha mínima da equipe é de 4 caracteres, inclusive para o admin, e a conta da equipe não trava após várias tentativas erradas. Isso entra num próximo lote.
