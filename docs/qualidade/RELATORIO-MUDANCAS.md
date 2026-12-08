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

### Etapa 1 · Menu e páginas do caixa ✅ (local, aguardando a conferência do dono no navegador)

Primeira etapa da ordem aprovada em 05/12/2026 (PLANO-CAIXA-E-CONFIGURACOES.md, seção 7), executada pelo plano técnico [`ETAPA1-PLANO-TECNICO.md`](ETAPA1-PLANO-TECNICO.md), com o mockup v3 aprovado e as decisões das seções 6 a 8. **Muda a organização das telas, não a contabilidade:** nenhuma regra de saldo, sessão ou pagamento foi alterada. No servidor entraram só a busca em Movimentações, o campo `hoje` (somente leitura) no resumo dos caixas e a exportação sem saldos.

- **Menu**
  - O grupo **Caixa** reúne **Frente de caixa**, **Caixas** e **Movimentações**. Tocar no grupo abre Caixas.
  - **Relatórios** virou item próprio em Gestão.
  - **Fechamentos** e **Caixas e contas** saíram do menu. As páginas continuam existindo, com os mesmos ids (`fechamentos` e `contas`): o Histórico de fechamentos abre pela página Caixas e o cadastro dos caixas, por Configurações › Caixa. Nessas páginas o menu marca o item de onde se chega a elas (Caixas e Configurações).
  - O atendente ganhou a Frente de caixa. Relatórios e Configurações continuam só para o administrador.
- **Página Caixas** (era "Caixa do dia")
  - Tabela com uma linha por caixa, nos grupos **"Dinheiro · gavetas e bolsas"** (gaveta, cofre e bolsas dos entregadores) e **"Contas e maquininhas"** (banco, maquininha, apps).
  - Colunas: **Caixa · Situação · Resumo de hoje · Saldo · Ações**.
  - **Situação:** "Aberto desde 07:30" (verde, com quem abriu), "Fechado" (cinza) ou "Sempre aberto" (verde).
  - **Resumo de hoje:** caixa aberto mostra abertura, entradas e saídas em dinheiro (e, embaixo, cartão, Pix, vendas, troco recebido e diferença na abertura, como antes); caixa fechado mostra o último fechamento; caixa sempre aberto mostra as entradas e saídas do dia em todas as formas.
  - **Regra do "hoje":** o resumo soma **todos os dias do dia da loja aberto**. Num dia juntado (ontem unido a hoje) ou num dia de ontem ainda aberto, os caixas sempre abertos mostram as entradas e saídas desses dias juntos, e não só as da data do calendário.
  - **Saldo:** nas gavetas e bolsas é o **dinheiro que deve estar no caixa**, com cartão e Pix numa linha menor (decisão do dono). Na maquininha, o rótulo é **"A receber"** (sem data: a data é da B1). Caixa fechado mostra o rótulo **"Ficou no caixa"** (o dinheiro que está nele); a data e quem fechou ficam no Resumo de hoje.
  - **Ações:** Movimentações (abre a lista só daquele caixa, no dia aberto), Entrada ou saída (só em caixa aberto ou sempre aberto) e o botão principal Abrir caixa ou Fechar caixa, com as mesmas janelas de antes.
  - **Topo:** a situação do dia em uma linha ("Dia aberto", desde quando, quantos caixas abertos, Unir ao dia de hoje, Abrir caixas), e os botões **Histórico de fechamentos** e **+ Novo caixa** (só administrador).
  - Continuam a linha "Vendas do dia" e o aviso de mesas abertas. **Saíram** "Últimas movimentações" e "Pagamentos do dia" (as correções foram para Movimentações). A venda rápida saiu desta página e ficou na Frente de caixa.
  - A página se redesenha sozinha quando os caixas mudam (venda, abertura, fechamento, lançamento). No celular, cada linha vira um cartão.
- **"Entrada ou saída de dinheiro" (provisório até a Etapa 2):** uma janela pergunta **Entrada, Saída ou Passar para outro caixa** e abre a janela de sempre (Registrar entrada, Registrar saída, Repassar dinheiro ou, para o administrador em Movimentações, Repasse entre caixas com forma e comprovante).
- **Movimentações**
  - Topo com **Exportar** (menu com Planilha CSV e PDF) e **Entrada ou saída de dinheiro**.
  - Filtros à vista: período (**Hoje, Ontem, 7 dias, Escolher datas**), Caixa, **Tipo** (a origem do lançamento ou, nas vendas, **"Corrigidos"** e **"Com ajuste de valor"**, decisão do dono) e **Buscar**. Os demais (Mostrar, Categoria, Forma, Responsável, Comprovante, Sessão, Mostrar cancelados) ficam em **"Mais filtros"**, que abre sozinho quando algum deles está ligado. Um período salvo antigo (Mês atual, Mês anterior) vira Hoje.
  - Acima da tabela: o contador **"N lançamentos"** e a caixa **"Ocultar movimentações entre caixas"** (o antigo "Ignorar repasses").
  - Tabela **Hora · Lançamento (descrição e, embaixo, tipo · categoria · forma) · Caixa · Por · Valor**, com "+" verde e "−" vermelho. Rodapé igual: Entradas − Saídas = Consolidado.
  - A busca procura um instante depois que a pessoa para de digitar, sem tirar o foco do campo. Trocar outro filtro ou "Limpar todos os filtros" cancela a busca que ainda estava esperando.
  - **Tipo › Corrigidos:** vendas cujo pagamento foi corrigido (a versão atual traz a correção que a criou). **Tipo › Com ajuste de valor:** vendas com desconto ou acréscimo. É a mesma regra dos filtros do antigo "Pagamentos do dia", agora no servidor, só nos caixas que a pessoa pode ver.
  - **Exportação CSV e PDF sem saldos**, igual à tela: Entradas, Saídas e Consolidado (decisão do dono).
- **Corrigir pagamento em Movimentações** (decisão do dono): o detalhe de uma venda do dia aberto ganhou o bloco **"Pagamento"**, com as ações que ficavam em "Pagamentos do dia": **Corrigir pagamento, Ver a correção, Refazer a divisão, Ver a comanda e Desfazer venda rápida**. O lançamento acha o pagamento pelo `detalhes.ref` e pelo dia (`detalhes.turno`), com `GET /api/caixa/pagamentos?turno=`, e usa as mesmas janelas de correção. As regras são as de antes: só o dia aberto; convênio e venda desfeita não se corrigem. Venda de dia já fechado mostra o aviso de que não pode mais ser corrigida e aponta o Histórico de fechamentos. Venda sem a ligação com o pagamento (lançamento antigo) ou cujo pagamento não está na lista do dia mostra "Esta venda é corrigida pelo pagamento do pedido ou da mesa."
- **Histórico de fechamentos:** a mesma página de antes, com o link **"‹ Caixas"** no topo.
- **Configurações › Caixa:** nova aba "Caixa" em Configurações. Ela abre o cadastro dos caixas (a página "Caixas e contas"), com a mesma barra de abas de Configurações em cima e, embaixo, Caixas ou Categorias. "Ver extrato" de um caixa abre Movimentações do dia 1 do mês até hoje, como antes.
- **Frente de caixa provisória:** aviso de que a nova frente chega na próxima etapa, com **Venda rápida** e **Registrar pedido no balcão** (a janela de lançar pedido, já em Retirada).
- **Textos** (GUIA-LINGUAGEM): menções às telas antigas atualizadas ("Caixa do dia" → página Caixas; "Caixas e contas" → Configurações › Caixa; "Fechamentos" → Histórico de fechamentos, nas telas) e **"Registrar"** no lugar de "Lançar" nos botões e títulos tocados (Registrar entrada, Registrar saída).

#### O que mudou, por arquivo

- `public/painel/index.html`: itens do grupo Caixa, Relatórios em Gestão e a seção nova `frente`.
- `public/painel/painel.js`: títulos e subtítulos das páginas; `MENU_PAI` (fechamentos → Caixas, contas → Configurações) usado em `abrirSecao` e no grupo do menu; `frente` no atendente e nos renderizadores; barra de abas de Configurações compartilhada (`ABAS_CONFIG`, `barraAbasConfig`, `irAbaConfig`) com a aba Caixa.
- `public/painel/caixa.js`: a página Caixas em lista (`paginaCaixas`, `tabelaCaixas`, `linhaCaixa`, `topoCaixas` e as colunas), o redesenho ao mudar `caixa.novo`, a Frente de caixa provisória (`renderFrente`), a janela provisória `janelaEntradaSaida`, o bloco "Pagamento" do detalhe de Movimentações (`acoesPagamentoMov`, `ligarAcoesPagamentoMov`), o link "‹ Caixas" e os cliques novos. Saíram os cartões do Caixa do dia, "Últimas movimentações" e o bloco "Pagamentos do dia" (a lista sob demanda continua: as janelas de correção a pedem quando precisam). `renderTelasCaixa` também atualiza Movimentações depois de uma correção. Na revisão saiu o código morto: os ramos com botões de correção de `cartaoMovimento` e `blocoVendasRapidas` (hoje só a página do dia, só leitura, os usa), os tratadores `data-passar-de`, `data-lancar-despesa`, `data-ver-movimentacoes`, `data-corrigir`, `data-historico`, `data-redividir`, `data-desfazer-rapida` e `data-ver-comanda` (nenhum botão os gera nas seções que escutam; conferido com grep) e o ouvinte do antigo item de menu Fechamentos.
- `public/painel/financeiro.js`: Movimentações (filtros à vista e "Mais filtros", busca, contador, "Ocultar movimentações entre caixas", tabela nova, menu Exportar, botão único); detalhe com o bloco "Pagamento"; atalhos `verMovimentacoesDoCaixa` e `novoCaixaPelaPagina`; Configurações › Caixa com a barra de abas; textos "Registrar". Os períodos de Relatórios não mudaram (lista própria, `PERIODOS_FIN`).
- `public/painel/pedido.js`: `abrirLancarPedido` aceita `{ modo: "balcao" }` para abrir já em Retirada (sem nada, começa em Entrega, como antes).
- `public/painel/fechamentos.js`: texto da trava do mês e saída do ouvinte do antigo item de menu Fechamentos (o botão "Histórico de fechamentos" da página Caixas já pede a lista de novo).
- `public/compartilhado/js/caixas-receber.js`: só o texto que citava o Caixa do dia.
- `public/painel/painel.css`: lista de caixas (e cartões no celular), menu Exportar, "Mais filtros", contador, link "‹ Caixas", Frente de caixa e as colunas novas da tabela de Movimentações.
- `src/caixa/movimentos.js`: filtro `busca` em `listar` (descrição, quem lançou e nome da categoria; `ILIKE` com `%`, `_` e `\` escapados; até 60 caracteres). A busca conta como filtro que quebra a sequência do saldo, como os outros. Filtro `marca` (`corrigidos` ou `ajuste`), com SQL fixo de uma lista (nada da tela entra na consulta; valor desconhecido é ignorado). Textos de erro com as telas novas ("Configurações › Caixa" e "Histórico de fechamentos").
- `src/caixa/ponte.js`: `resumoDoDia` traz `hoje: { entradas, saidas }` em cada caixa, de uma consulta agrupada dos movimentos ativos dos dias do turno, em todas as formas. Só leitura. Saiu `ultimos` (as 5 últimas movimentações): a tela não usa mais e a consulta rodava a cada `/api/estado` (conferido com grep: nenhum outro lugar lê o campo). Texto de erro com as telas novas.
- `src/caixa/exportar.js`: CSV e PDF sem a coluna Saldo e sem "Saldo no início" e "Saldo no fim"; o total passa a se chamar **Consolidado**; período "7 dias" e a busca escritos no cabeçalho; "Repasses entre caixas escondidos" → "Movimentações entre caixas ocultas"; o filtro Corrigidos ou Com ajuste de valor escrito no cabeçalho; a linha "nenhum movimento" do PDF ocupa o número certo de colunas.
- `src/caixa/ajustes.js` e `src/caixa/travas.js`: "Fechamentos → Trava do mês" → "Histórico de fechamentos → Trava do mês".

#### Testes

- **Novo:** `test/etapa1-caixas.test.js` (17 testes): período "7 dias", "hoje", "ontem" e período desconhecido; busca na descrição sem diferenciar maiúsculas e com os totais do que foi achado; busca pela categoria e por quem lançou; `%` e `_` como texto; busca vazia e o limite de 60 caracteres; busca com cancelados (aparece e não soma); atendente só nos caixas dele; campo `hoje` por caixa (todas as formas, sem cancelados, com os dias juntados); `hoje` não mexe em saldo nem na conferência; CSV e PDF sem saldo, com Consolidado e a busca no cabeçalho. Depois da revisão: busca com `\`; o resumo visto pelo atendente (só os caixas dele, o mesmo `hoje` do administrador e sem `ultimos`); Tipo › Corrigidos (só a versão nova do pagamento corrigido); Tipo › Com ajuste de valor (desconto e acréscimo entram; diferença zero, valor estranho e venda sem ajuste não; valor de filtro desconhecido é ignorado; atendente só nos caixas dele; filtro no cabeçalho do CSV).
- **Ajustado (revisão):** `test/caixa-ajuste-diferenca.test.js` reconhecia "Fechamentos" na mensagem do servidor; agora reconhece "Histórico de fechamentos".
- **Ajustado (decisão do dono):** `test/caixa-fase4.test.js` esperava a coluna Saldo, o "Saldo no início/fim", "Resultado" e "Repasses entre caixas escondidos". Agora confere que não há saldo, que Entradas − Saídas = Consolidado e o texto novo.
- **Suíte completa: 188 de 188** (171 de antes + 17 novos), com `node --env-file=.env --test --test-concurrency=1 test/*.test.js` (`DATABASE_URL_TESTE` apontando para `fomito_teste`). O `npm test` sem a variável no ambiente pula os testes de banco.
- `node --check` sem erro em `caixa.js`, `financeiro.js`, `painel.js`, `pedido.js`, `fechamentos.js` e `caixas-receber.js`. As telas foram desenhadas num teste de fumaça fora do repositório (Caixas aberto e fechado, Frente, Movimentações, Configurações › Caixa e o bloco Pagamento), conferindo o escape dos nomes e descrições. Falta a conferência no navegador.

#### Desvios do plano (opção mais conservadora)

1. **Corrigir pagamento também no dia aberto à moda antiga.** O plano fala em "dia com a contabilidade nova", mas o painel não recebe a marca do dia. As ações aparecem para toda venda do **dia aberto** que tenha a ligação com o pagamento (`detalhes.ref`), como "Pagamentos do dia" fazia nos dois caminhos. Lançamentos antigos sem essa ligação mostram só a linha "Esta venda é corrigida pelo pagamento do pedido ou da mesa."
2. **"Registrar pedido no balcão"** no lugar de "Lançar pedido no balcão", pela decisão de padronizar "Registrar" no caixa. A janela aberta é a mesma de "Lançar pedido" (o botão de Pedidos não mudou).
3. **Venda rápida saiu da página Caixas** e ficou só na Frente de caixa. "Registrar despesa" e "Repassar dinheiro" do topo viraram "Entrada ou saída" em cada linha e em Movimentações. Saída sem caixa escolhido continua indo para o caixa aberto da pessoa, como o antigo "Registrar despesa".
4. **"Passar para outro caixa":** na página Caixas abre "Repassar dinheiro" (só dinheiro, como antes); em Movimentações, o administrador continua com "Repasse entre caixas" (forma e comprovante, o antigo "Novo repasse") e o atendente com "Repassar dinheiro".
5. **Relatórios mantêm os períodos** Mês atual e Mês anterior. Só Movimentações passou para Hoje, Ontem, 7 dias e Escolher datas. "Ver extrato" do cadastro, que abria o mês atual, abre "Escolher datas" do dia 1 até hoje (mesmo período).
6. **CSV:** além de tirar os saldos, o total "Resultado" virou "Consolidado". As demais colunas do CSV ficaram (data do caixa, lançado em, categoria, grupo, forma, origem, situação, motivo, comprovantes e nº). O PDF também ficou com as colunas de antes, sem a de saldo.
7. **Ver o dia de um dia sem a marca nova:** o plano dizia que as correções desses dias ficariam no "Ver o dia" do Histórico. Não ficam: a página do dia é só leitura. A correção de um turno aberto sem a marca funciona por Movimentações, porque o espelho ao vivo também grava o `ref`. O plano técnico (passo 5) foi corrigido.

#### Revisão independente e decisões do dono

Um revisor independente avaliou a etapa (184 de 184, nada crítico nem alto). O dono respondeu os pontos em aberto.

- **Decisões do dono:**
  1. Correções do dia aberto: **filtro em Movimentações** (Tipo › Corrigidos e Com ajuste de valor). Feito.
  2. CSV e PDF: **manter as colunas extras**; só os saldos saem. Já estava assim.
  3. a 6. Soluções conservadoras: rótulo "Ficou no caixa" no caixa fechado; a regra do "hoje" mantida e registrada acima; a busca continua em descrição, quem lançou e categoria; a venda rápida continua só na Frente de caixa.
- **MÉDIO, corrigido:** a busca que esperava o fim da digitação reaplicava o texto antigo depois de "Limpar" ou de outra mudança de filtro. Agora outra mudança cancela a espera e, na hora de procurar, vale o que está no campo.
- **MÉDIO, corrigido:** o detalhe de uma venda sem a ligação com o pagamento, ou cujo pagamento não está na lista do dia, ficava sem ação e sem explicação. Agora mostra "Esta venda é corrigida pelo pagamento do pedido ou da mesa."
- **BAIXOS, corrigidos:** `ultimos` fora do resumo; regra do "hoje" registrada; rótulo "Ficou no caixa"; código morto removido; "Histórico de fechamentos →" nas mensagens do servidor; `colspan` do PDF; passo 5 do plano técnico; testes da busca com `\` e do resumo visto pelo atendente.

#### Roteiro de conferência no navegador (para o dono)

Use um dia aberto com algumas vendas (mesa, entrega, retirada e venda rápida), um cofre e uma maquininha cadastrados. Antes, corrija um pagamento e registre uma venda com desconto, para os filtros novos terem o que mostrar.

**Como administrador**

1. **Menu.** O grupo Caixa mostra Frente de caixa, Caixas e Movimentações. Relatórios aparece em Gestão. Fechamentos e Caixas e contas não aparecem mais.
2. **Toque em "Caixa".** Abre a página **Caixas**, com o subtítulo "Abra, acompanhe e feche cada caixa. O saldo se atualiza a cada venda." e, no topo, a situação do dia e os botões Histórico de fechamentos e + Novo caixa.
3. **Lista.** Confira os dois grupos, as colunas Caixa, Situação, Resumo de hoje, Saldo e Ações, as etiquetas ("Aberto desde…", "Fechado", "Sempre aberto") e os rótulos do saldo ("Saldo atual", "A receber", "Ficou no caixa"). Num caixa fechado, o Resumo de hoje mostra quando e por quem ele foi fechado. Na gaveta, o saldo é só o dinheiro; cartão e Pix aparecem embaixo, menores.
4. **Abra um caixa fechado** pelo botão da linha. A janela de abrir vem com esse caixa marcado. Depois de abrir, a linha mostra "Aberto desde HH:MM" e o resumo com a abertura.
5. **Registre uma venda** (venda rápida pela Frente de caixa ou um pedido). Volte para Caixas: o saldo e o resumo da linha mudaram sozinhos, sem atualizar a página.
6. **"Entrada ou saída" numa linha.** Aparecem as três opções. Escolha **Saída**: abre "Registrar saída" com o caixa já escolhido. Registre e confira o saldo da linha.
7. **"Passar para outro caixa"** numa linha abre "Repassar dinheiro" com a origem já escolhida.
8. **Cofre (sempre aberto):** o resumo mostra as entradas e saídas do dia (num dia juntado, dos dias juntos).
9. **"Movimentações" numa linha** abre Movimentações só daquele caixa, no dia de hoje.
10. **Movimentações.** Confira os chips Hoje, Ontem, 7 dias e Escolher datas; Caixa, Tipo e Buscar; "Mais filtros"; o contador "N lançamentos"; "Ocultar movimentações entre caixas"; a tabela Hora, Lançamento, Caixa, Por e Valor, com "+" verde e "−" vermelho; e o rodapé Entradas − Saídas = Consolidado.
11. **Busca.** Digite parte de uma descrição (ex.: "gás"): a lista filtra sem tirar o cursor do campo. Teste também o nome de uma categoria e o nome de quem lançou. Digite um texto e, logo em seguida, toque em "Mais filtros › Limpar todos os filtros": o campo fica vazio e a busca antiga não volta.
    - **Tipo › Corrigidos:** a lista mostra só as vendas com pagamento corrigido (a versão nova). **Tipo › Com ajuste de valor:** só as vendas com desconto ou acréscimo. Voltar para "Todos os tipos" mostra tudo de novo. Exporte com um desses filtros: o cabeçalho do CSV diz qual.
12. **Exportar.** Baixe o CSV e abra o PDF: não há coluna nem linha de saldo; o fim mostra Entradas, Saídas e Consolidado; os filtros (e a busca) aparecem no cabeçalho.
13. **Toque numa venda de hoje.** O detalhe mostra o bloco "Pagamento".
    - "Corrigir pagamento" abre a janela de correção. Troque cartão por Pix e salve: a lista se atualiza (com "Mostrar cancelados", a versão antiga aparece riscada).
    - Numa mesa: "Refazer a divisão" e "Ver a comanda". Numa venda rápida: "Desfazer venda rápida". Depois de uma correção: "Ver a correção".
14. **Toque numa venda de um dia já fechado** (período Ontem): aparece o aviso de que não pode mais ser corrigida. Numa venda antiga, sem a ligação com o pagamento, aparece "Esta venda é corrigida pelo pagamento do pedido ou da mesa."
15. **Caixas › Histórico de fechamentos.** O título é "Histórico de fechamentos", o menu marca Caixas e o link "‹ Caixas" volta. Tocar num dia abre a página do dia, como antes.
16. **Feche o último caixa aberto.** Tudo como antes (pendências, conferência, fechamento do dia). A lista mostra "Fechado" e o resumo do fechamento.
17. **+ Novo caixa** abre a janela de cadastro. O caixa criado aparece na lista.
18. **Configurações › aba Caixa.** Abre "Configurações · Caixa" com a mesma barra de abas (Caixa marcada) e o menu em Configurações. Troque entre Caixas e Categorias, use "Ver extrato" (Movimentações do dia 1 do mês até hoje) e volte para outra aba de Configurações.
19. **Frente de caixa.** Mostra o aviso e as opções Venda rápida e Registrar pedido no balcão (a janela abre já em Retirada).
20. **Celular ou janela estreita:** em Caixas, cada linha vira um cartão com o nome de cada coluna.
21. **Filtro antigo:** se antes Movimentações estava em "Mês atual", agora abre em Hoje.

**Como atendente**

22. **Menu:** o grupo Caixa com os três itens; sem Relatórios e sem Configurações.
23. **Caixas:** só os caixas liberados para o atendente; sem "+ Novo caixa"; com Histórico de fechamentos; abrir e fechar funcionam.
24. **Movimentações:** só os caixas dele, inclusive em Tipo › Corrigidos e Com ajuste de valor. "Entrada ou saída de dinheiro" → "Passar para outro caixa" abre "Repassar dinheiro".
25. **Corrija um pagamento** de uma venda de hoje pelo detalhe. Funciona como antes (o valor de pedido ou mesa continua travado para o atendente).
26. **Endereço com `?secao=contas`:** o atendente cai em Pedidos.

#### Pontos em aberto

Os seis pontos da primeira entrega foram respondidos pelo dono (acima). Nenhum ponto novo ficou em aberto nesta etapa; falta a conferência no navegador.

### Etapa 1 · ajustes da conferência do dono e Etapa 2 (janela única) ✅ (local, aguardando nova conferência)

O dono conferiu a Etapa 1 no navegador (commit `44ef5d9`) e pediu os ajustes abaixo. A Etapa 2 (janela única de entrada, saída e repasse) entrou junto. **A contabilidade não muda:** a janela nova usa as rotas que já existiam, com as mesmas regras e permissões.

#### Página Caixas

- **Editar caixa:** cada linha ganhou "Editar" (só administrador), que abre a mesma janela de Configurações › Caixa.
- **Saiu "Entrada ou saída" das linhas.** Ficam Movimentações, Editar e Abrir/Fechar caixa, alinhados à direita.
- **Três grupos**, pelo tipo e pela sessão (não pelo nome, que o comerciante escolhe):
  - **"Dinheiro · gavetas e bolsas":** dinheiro físico que abre e fecha, e as bolsas dos entregadores;
  - **"Cofre":** dinheiro físico que não abre nem fecha (sempre aberto);
  - **"Contas e maquininhas":** banco, maquininhas, apps e outros.
- **Topo sem textos:** sem subtítulo e sem a faixa explicativa do dia. Ficam só os botões: "Unir ao dia de hoje" (dia de ontem aberto), "Abrir caixas" (há caixa fechado), "Histórico de fechamentos" e "+ Novo caixa". A explicação do dia fechado ou atrasado continua na faixa do topo do painel. A linha "Vendas do dia" passou para baixo da tabela.
- **Rodapé com uma linha só, "Saldo total dos caixas"** (decisão do dono, depois da revisão): a soma do saldo **inteiro** de cada caixa que a pessoa vê (dinheiro, Pix, cartão e outros), inclusive contas e maquininhas. Sem subtotais por grupo. O atendente soma só os caixas dele. A coluna Saldo de cada linha continua igual (nas gavetas, o dinheiro em destaque e o cartão e o Pix pequenos embaixo); por isso o total é a soma do valor grande **mais** o cartão e o Pix das linhas pequenas.
- **Linha organizada**, uma informação principal por coluna:
  - **Caixa:** o nome em destaque e o tipo pequeno embaixo ("Dinheiro físico", "Cofre", "Maquininha / carteira digital"...);
  - **Situação:** só a etiqueta ("Aberto desde 07:30", "Fechado", "Sempre aberto"); quem abriu aparece ao passar o mouse;
  - **Resumo de hoje:** até duas linhas: "Abertura R$ 150,00" e "Entradas R$ 382,50 · Saídas R$ 120,00" (caixa aberto, só dinheiro); "Fechado hoje às 02:40 por Ana" e o resultado (caixa fechado); entradas e saídas do dia em todas as formas (sempre aberto);
  - **Saldo:** o valor grande, com números tabulares, e embaixo, pequeno, cartão e Pix (gavetas e bolsas), "a receber" (maquininha) ou a divisão por forma (conta que guarda mais de uma).
  - Saíram da linha os usuários, o que o caixa recebe, o troco recebido e a diferença da abertura (estão no cadastro e em Movimentações). O rótulo "Ficou no caixa" também saiu: a etiqueta "Fechado" já diz a situação.

#### Repasse e "Nova movimentação" (Etapa 2)

- **"Repasse" em todo lugar** que fala de passar dinheiro de um caixa para outro: "Ocultar repasses" (era "Ocultar movimentações entre caixas"), "Ignorar repasses" e "Repasses" em Relatórios, "Repasse agora" no fechamento do caixa, "repassados para" no histórico e no resumo, "Repasse no fechamento" (filtro e coluna do CSV de Fechamentos), "Repasses ocultos" no cabeçalho da exportação e as mensagens do servidor ("Abra o caixa para fazer o repasse.", "Escolha o caixa de destino do repasse.", "O repasse não pode ser maior que o saldo de …", "Escolha outro caixa como destino do repasse."). Os nomes internos de código e de banco não mudaram. A categoria do sistema "Repasse entre caixas" ficou como está, porque é um registro do banco.
- **Um botão só: "Nova movimentação"** (em Movimentações), que abre uma janela única:
  - no topo, o seletor **Entrada · Saída · Repasse**;
  - Entrada ou Saída: caixa, valor, **categoria (o motivo)**, forma, data (só administrador), observação opcional e comprovante;
  - Repasse: **De** e **Para**, valor, forma do repasse (só administrador; o atendente repassa dinheiro, como antes), **motivo** (com sugestões: Troco, Envio ao cofre, Depósito no banco, Acerto da bolsa), observação opcional e comprovante;
  - no fim: **"Fica registrado quem fez, quando e o motivo."**
  - O caixa já vem escolhido: o do filtro (quando é um só), senão o caixa aberto da pessoa.
- **Rotas:** entrada e saída usam `POST /financeiro/movimentos`; repasse usa `POST /financeiro/repasses`, para os dois perfis (já era a mesma rota nas duas janelas antigas). A diferença por perfil continua na tela: só o administrador escolhe a data e a forma do repasse.
- **Saíram** a janela provisória de três opções, "Registrar entrada", "Registrar saída", "Repassar dinheiro" e "Repasse entre caixas".

#### Movimentações

- **Períodos:** Hoje, Ontem, **Este mês** e **Período** (datas). Saiu "7 dias". Filtro salvo antigo: "Mês atual" vira "Este mês"; "7 dias", "Mês anterior" e outros viram Hoje. "Ver extrato" do cadastro abre Este mês.
- **Padrão: todos os caixas.** Pelo menu, a página abre sempre com todos os caixas. O caixa só vem escolhido quando se chega por um atalho (Movimentações de uma linha de Caixas ou "Ver extrato" do cadastro). Os outros filtros continuam lembrados.
- **Filtro Categoria ilegível, causa:** o painel troca todo `<select>` por uma caixa própria (`selecao.js`), que mostra as opções no formato "Nome · detalhe" com o detalhe em cinza, à direita. As opções eram "Saída · Aluguel": o tipo virava o nome e a categoria ia para o cinza, cortada pela largura. **Correção:** a opção agora é "Aluguel · saída" (a categoria em destaque, o tipo em cinza) e o campo ficou mais largo.
- **Coluna Data:** a data em destaque ("sex. 05/12", o dia do caixa) e a hora pequena embaixo (ou "lançado 06/12 às 00:30", quando foi registrado em outro dia).

#### Por arquivo

- `public/painel/caixa.js`: página Caixas (grupos, colunas, subtotais, total, topo só com botões, Editar); saíram `janelaEntradaSaida`, `janelaPassar` e ajudantes sem uso; textos de repasse no abrir e no fechar.
- `public/painel/financeiro.js`: `janelaNovaMov` (janela única) no lugar de `janelaLancarMov`, `lancarDespesaNaGaveta` e `janelaRepasse`; `editarCaixaPelaPagina`; períodos; caixa padrão; coluna Data; opções do filtro Categoria; textos de repasse.
- `public/painel/painel.js`: Caixas sem subtítulo.
- `public/painel/fechamentos.js` e `public/painel/relatorios.js`: textos de repasse.
- `public/painel/painel.css`: lista de Caixas (tipo, resumo, saldo, subtotal, total, celular), janela nova, coluna Data e largura do filtro Categoria.
- `src/caixa/exportar.js`: "Este mês" no cabeçalho de Movimentações (Relatórios continua com "Mês atual") e "Repasses ocultos".
- `src/caixa/relatorios.js` e `src/caixa/relatorios-exportar.js`: "Repasses".
- `src/caixa/repasses.js` e `src/caixa/ponte.js`: mensagens com "repasse".

#### Testes

- `test/etapa1-caixas.test.js` (+3): período "mes" (do dia 1 até hoje, "Este mês" no cabeçalho, o resto do cabeçalho igual); repasse para caixa fechado com a mensagem nova; repasse no fechamento com as três mensagens novas e nada mudando quando é recusado.
- Ajustados: `test/caixa-fase4.test.js` ("Repasses ocultos") e `test/caixa-fase5.test.js` ("Repasses;Escondidos").
- **Suíte completa: 191 de 191** (`node --env-file=.env --test --test-concurrency=1 test/*.test.js`, banco `fomito_teste`). `node --check` sem erro em `caixa.js`, `financeiro.js`, `painel.js`, `fechamentos.js` e `relatorios.js`. A janela "Nova movimentação" não passou pelo teste de fumaça (precisa de navegador): conferir no roteiro.

#### Roteiro de conferência no navegador (para o dono)

Atualize a página (F5). Use um dia aberto, com uma gaveta aberta, um cofre, uma maquininha e uma conta Pix.

**Como administrador**

1. **Caixas:** só o título "Caixas", sem subtítulo nem textos; no topo, os botões (Abrir caixas e Unir ao dia de hoje só quando cabem, Histórico de fechamentos e + Novo caixa).
2. **Grupos:** "Dinheiro · gavetas e bolsas", "Cofre" e "Contas e maquininhas", sem subtotais.
3. **Total:** a última linha mostra um valor só, "Saldo total dos caixas". Some de cabeça os valores grandes da coluna Saldo mais o cartão e o Pix das linhas pequenas das gavetas: dá o total. Entre como atendente: o total soma só os caixas dele.
4. **Leitura da linha:** nome em destaque e o tipo embaixo; só a etiqueta na Situação; o resumo em até duas linhas; o saldo grande com cartão e Pix pequenos embaixo; os botões à direita.
5. **Editar** numa linha abre o cadastro daquele caixa. Mude a observação, salve e veja a lista.
6. **Movimentações** numa linha abre a lista só daquele caixa. Saia pelo menu e volte em Caixa › Movimentações: a lista abre com todos os caixas.
7. **Movimentações › Período:** Hoje, Ontem, Este mês e Período (com as datas). Quem usava "7 dias" cai em Hoje.
8. **Filtro Categoria** (em "Mais filtros"): as opções mostram o nome da categoria e, em cinza, "entrada" ou "saída". Dá para ler e buscar.
9. **Coluna Data:** "sex. 05/12" em destaque e a hora pequena embaixo.
10. **"Ocultar repasses"** esconde os repasses da lista e dos totais.
11. **Nova movimentação › Saída:** caixa já escolhido, valor, categoria, forma, data, observação e comprovante. Registre: a linha aparece na lista e o saldo do caixa muda em Caixas.
12. **Nova movimentação › Entrada:** a categoria muda para as de entrada.
13. **Nova movimentação › Repasse:** De, Para, valor, forma do repasse, motivo (toque numa sugestão) e observação. Sem motivo, aparece "Informe o motivo do repasse.". Registre do cofre para a gaveta: as duas pontas aparecem na lista e o total dos caixas não muda.
14. **Troque o tipo no meio:** o valor e a observação continuam preenchidos.
15. **Fechar caixa:** o bloco opcional agora se chama "Repasse agora".
16. **Relatórios:** "Ignorar repasses" e a linha "Repasses".

**Como atendente**

17. **Caixas:** sem "Editar" e sem "+ Novo caixa".
18. **Nova movimentação › Repasse:** sem o campo "Forma do repasse" (vai em dinheiro, como antes); só os caixas liberados para o atendente.
19. **Nova movimentação › Saída:** sem o campo Data (registra no dia, como antes).

#### Pontos para o dono decidir

1. **Cartão e Pix nas gavetas fora do total.** ✅ **Respondido:** "somar tudo e mostrar somente um valor total (considerando dinheiro, Pix, cartão)". Feito: ver o rodapé acima.
2. **Comprovante no repasse do atendente.** A janela antiga do atendente ("Repassar dinheiro") não tinha o campo de comprovante; a nova mostra o campo para todos. O servidor já aceitava o comprovante do atendente e o exigia quando o caixa de origem pede comprovante. Antes, nesse caso, o atendente ficava sem como registrar. Confirmar.
3. **Motivo obrigatório no repasse.** A janela nova exige o motivo, pela decisão de 05/12 ("sempre com motivo e registro de quem fez"). Antes, a descrição do repasse era opcional.
4. **Caixa escolhido não fica lembrado.** Pela regra "padrão: todos os caixas", a escolha de caixa em Movimentações vale só até sair da página. Período, tipo, busca e os demais filtros continuam lembrados.

#### Revisão independente (191 de 191, nada crítico nem alto)

- **MÉDIO, corrigido:** na "Nova movimentação", trocar o tipo voltava a data escolhida, a forma e a forma do repasse ao padrão, sem aviso. Agora esses campos continuam como a pessoa deixou, como o valor e a observação.
- **BAIXOS, corrigidos:**
  - na saída e no repasse, a lista de caixas mostra o **dinheiro** de cada caixa ("R$ 120,00 em dinheiro"), como a antiga janela do atendente; nos caixas sem dinheiro físico (banco, maquininha) e na entrada, o saldo;
  - os nomes de caixa nos avisos de "registrada" passaram pelo escape de HTML;
  - Histórico de fechamentos: "cartão e Pix repassados para…" (faltava um "transferidos");
  - Movimentações aberta pelo menu zera o filtro de caixa **antes** de desenhar a tela, sem piscar a lista do filtro antigo;
  - clique duplo em "Nova movimentação" não abre duas janelas: o botão fica travado enquanto a janela carrega ou está aberta.
- **Decisões do dono sobre os dois pendentes:**
  - **Rótulo do total da página Caixas:** "somar tudo e mostrar somente um valor total (considerando dinheiro, Pix, cartão)". O rodapé ficou com a linha única "Saldo total dos caixas", soma de `k.saldo` (centavos) dos caixas que a pessoa vê; saíram os subtotais e as linhas "Em dinheiro" e "Em contas e a receber".
  - **Repasse em Pix ou cartão vindo do atendente:** "Deixar como está". O servidor continua aceitando a forma Pix ou cartão no repasse do atendente (`repasses.js`); a tela dele continua mandando dinheiro. Nada mudou.
- **Testes do total:** o teste do resumo visto pelo atendente confere que a soma do saldo dos caixas do resumo é igual à dos caixas ativos de cada perfil (atendente só os dele, administrador todos), em centavos inteiros.
- **Testes:** suíte completa **191 de 191**; `node --check` sem erro nos JS do front tocados.

**Roteiro extra no navegador:**

1. Nova movimentação › Saída: escolha uma data passada e a forma Pix; troque para Repasse e escolha a forma "Cartão de débito"; volte para Saída: a data e o Pix continuam; volte para Repasse: o débito continua.
2. Em Saída e em Repasse, a lista de caixas mostra "R$ … em dinheiro" nas gavetas, bolsas e cofre; em Entrada, o saldo.
3. Dê dois cliques rápidos em "Nova movimentação": abre uma janela só. Feche e abra de novo: abre normalmente.
4. Abra Movimentações de uma linha de Caixas, vá para outra página e volte pelo menu: a lista já aparece com todos os caixas, sem mostrar antes a do caixa anterior.
5. **Caixas, rodapé:** uma linha só, "Saldo total dos caixas", sem subtotais. O valor é a soma de dinheiro, Pix e cartão de todos os caixas da lista (os valores grandes mais o cartão e o Pix pequenos das gavetas). Como atendente, soma só os caixas dele.

### Ajustes de tela: enquadramento em notebook 14" e filtros do Histórico de fechamentos ✅ (local, aguardando a conferência do dono no navegador)

Pedido do dono (05/12/2026): "em histórico de fechamento, esconder os filtros e deixar visível os mais importantes" e "deixar as páginas enquadradas sem ficar quebrando linha na resolução normal (página Caixa, por exemplo, está quebrando). Considerar para um notebook de 14"". **Só tela:** nenhuma regra, cálculo, filtro ou rota mudou.

#### Histórico de fechamentos: filtros enxutos

- **À vista ficam só os principais:** Período (com De e Até no "Período personalizado"), Buscar e Resultado.
- **"Mais filtros"**, recolhido, com o mesmo desenho e as mesmas classes de Movimentações: Caixa, Conferência, Responsável pelo fechamento, Dia da semana, Diferença a partir de, Ordenar por e as marcas (Com ajuste, Revisado após o fechamento, Com observação, Repasse no fechamento, Cartão não conferido, Mês travado).
- **"Limpar filtros (n)" fora do "Mais filtros"**, na mesma linha, à direita: aparece sempre que houver qualquer filtro ligado (inclusive só Resultado ou Buscar), mesmo com o "Mais filtros" fechado. Movimentações ficou igual ("Limpar todos os filtros" fora do "Mais filtros", visível quando algum filtro está diferente do padrão).
- **Nenhum filtro fica ligado sem aparecer:** com algum filtro escondido ligado, o botão mostra a contagem ("Mais filtros (2)"), que muda na hora enquanto se digita a "Diferença a partir de". "Ordenar por" não entra na conta, porque não esconde fechamentos; "Diferença a partir de" com 0 ou 0,00 também não conta (não filtra nada). Um caixa salvo no filtro que não aparece mais na lista continua como opção (com o nome do cadastro ou "Caixa removido"), para o filtro ligado ficar à vista.
- **Aberto ou fechado, igual a Movimentações:** na primeira vez, abre sozinho se houver filtro escondido ligado; depois vale o que a pessoa escolheu ao clicar no título, enquanto o painel estiver aberto (não fica salvo no navegador, como em Movimentações). Os filtros continuam salvos por pessoa, como antes.
- A lógica de filtragem não mudou.

#### Enquadramento em notebook 14"

Larguras consideradas: janela de **1280 a 1536 px** (1366×768 a 100%; 1920×1080 a 125% = 1536 px; 1920×1080 ou 1920×1200 a 150% = 1280 px), com o menu lateral aberto (240 px) e a barra de rolagem do Windows (17 px). No celular as linhas continuam virando cartões.

**O que vale em qualquer tela (inclusive maiores que 1536 px):** na página Caixas, a Situação em duas linhas, os pedaços do Resumo e do saldo pequeno e as Ações numa linha só (a partir de 1280 px); o sinal "−"/"+" grudado no valor nos números do Histórico de fechamentos; o "Limpar filtros" fora do "Mais filtros". **O resto vale só de 761 a 1536 px.**

- **Todas as páginas (761 a 1536 px):** a margem da área principal mudou de 28 / 36 / 48 px (em cima / dos lados / embaixo) para 24 / 24 / 40 px (+24 px de largura para tabelas e filtros), o espaço entre os blocos de 24 para 20 px, e os números do topo (cartões de indicadores) ficaram com 16 px de margem interna.
- **Caixas:**
  - os botões de Ações ficam **sempre numa linha** (a partir de 1280 px); antes a coluna espremia os botões em duas ou três linhas;
  - até 1536 px, "Editar" fica só com o lápis, num botão quadrado de 36 px (o nome aparece ao passar o mouse e para leitores de tela); até 1366 px, "Abrir caixa"/"Fechar caixa" ficam sem o ícone;
  - **Situação:** a etiqueta "Aberto" e, embaixo, pequeno e inteiro, "desde 07:30" (ou "desde 04/12 às 22:10"), no mesmo estilo do tipo embaixo do nome. A etiqueta inteira "Aberto desde 04/12 às 22:10" ocupava cerca de 200 px; quem abriu continua aparecendo ao passar o mouse;
  - **Resumo de hoje e saldo pequeno:** o rótulo nunca se separa do valor ("Entradas R$ 382,50 ·" | "Saídas R$ 120,00"; "Fechado hoje às 02:40"; "repasse de R$ 500,00"; "Cartão R$ 50,00 ·" | "Pix R$ 30,00"). Os nomes de pessoa e de caixa ("por Ana", "para Cofre central") quebram como texto normal: nome de caixa pode ter até 60 letras;
  - colunas mais justas: 10 px de margem por célula, nome do caixa com no mínimo 160 px e cartão da tabela com 6 px de margem.
- **Movimentações:** a busca começa com 200 px (era 220), para Período, Caixa, Tipo e Buscar caberem numa linha em 1280 px. A tabela (coluna Data com o dia em destaque) já cabia.
- **Histórico de fechamentos:** as 8 colunas cabem sem rolar para o lado: 8 px de margem por célula, coluna Caixa com no mínimo 110 px, "contado de esperado" pode quebrar antes do "de", chips do Período e do Resultado um pouco mais estreitos e os valores dos números do topo em 22 px. O sinal do Resultado ("− R$ 15,00") vem com espaço inseparável, então não se separa do valor.
- **Relatórios:** os cinco números lado a lado (quando há repasses) ficam com 21 px e com menos espaço entre eles. O valor ("R$ 1.234,56") já não quebra: o espaço depois do "R$" é inseparável.
- **Configurações › Caixa e Frente de caixa:** conferidas nas contas abaixo; não precisaram de ajuste (grade de cartões de 270 e 280 px, que se reorganiza sozinha).

**Contas da página Caixas (janela de 1280 px, a pior largura):** 1280 − 17 (barra de rolagem) − 240 (menu) = 1023 px de área principal.

| | Antes | Depois |
|---|---|---|
| Margem da área principal | 2 × 36 = 72 | 2 × 24 = 48 |
| Margem e borda do cartão da tabela | 2 × 10 + 2 = 22 | 2 × 6 + 2 = 14 |
| **Largura da tabela** | **929 px** | **961 px** |
| Caixa (mín. do nome + margens) | 190 + 24 = 214 | 160 + 20 = 180 |
| Situação (etiqueta mais larga) | ~205 + 24 = ~229 | ~125 + 20 = ~145 |
| Saldo (linha pequena sem quebra) | ~195 + 24 = ~219 | ~115 + 20 = ~135 (quebra entre as formas) |
| Ações (3 botões numa linha) | 121 + 94 + 136 + 12 + 24 = 387 | 113 + 36 + 106 + 12 + 20 = 287 |
| **Soma sem o Resumo** | **~1049 px (não cabia: os botões quebravam)** | **~747 px** |
| Sobra para o Resumo de hoje | nenhuma | ~214 px (maior pedaço sem quebra: ~165 px, "Fechado em 04/12 às 18:30") |

Em 1366 px (1366 × 768 a 100%) a tabela fica com 1047 px e sobram ~300 px para o Resumo; em 1536 px, 1217 px. Os números de largura de texto são estimativas (fonte Inter: ~7 px por letra em 13 px, ~6,3 px em 12 px); por isso a conferência no navegador abaixo é necessária.

#### Por arquivo

- `public/painel/fechamentos.js`: `filtrosFech` com "Mais filtros" (`details.fin-mais.fech-mais`) e "Limpar filtros" fora dele (`.fin-filtros__mais`); `FECH_MAIS`, `ligadoFech` e `filtrosMaisLigadosFech` (contagem, sem contar "Diferença a partir de" zerada); opção do caixa salvo que sumiu da lista; `fech.maisAberto` gravado só no clique do título; a contagem acompanha a digitação; sinal "−"/"+" com espaço inseparável (` `) no Resultado, na linha do mês e no "Já ajustado".
- `public/painel/financeiro.js`: "Limpar todos os filtros" fora do "Mais filtros" (`filtrosMovLigados`); `fin.maisAberto` gravado só no clique do título (não reage ao "Mais filtros" do Histórico de fechamentos).
- `public/painel/caixa.js`: Situação em etiqueta + "desde"; Resumo e saldo pequeno em pedaços de rótulo + valor que não quebram por dentro (nomes fora dos pedaços); "Editar" com o texto num `span` (escondido até 1536 px) e `title`.
- `public/painel/painel.css`: bloco novo "Enquadramento em notebook 14"" no fim do arquivo (regras soltas que valem em qualquer tela, `@media (min-width: 1280px)`, `(min-width: 761px) and (max-width: 1536px)`, `(max-width: 1366px)` e ajustes do celular).

#### Revisão independente

| Achado | O que foi feito |
|---|---|
| Pedaços do Resumo com nome de pessoa ou de caixa ("por …", "para …") sem quebra: nome de até 60 letras faria a tabela rolar para o lado em 1280 px e vazar do cartão no celular | Os nomes saíram dos pedaços sem quebra; só "rótulo + valor" fica inteiro (Entradas, Saídas, Abertura, Falta/Sobra, repasse de R$, Fechado dd/mm) |
| "Limpar filtros" escondido dentro do "Mais filtros" fechado quando só Resultado ou Buscar estavam ligados | O botão saiu do "Mais filtros" e fica na mesma linha, à direita, sempre visível com filtro ligado; igual em Movimentações |
| Regra do lápis sem efeito (`.caixas-acoes .btn--sm` era mais forte) | `.caixas-acoes .caixas-acoes__editar { width: 36px; padding: 0; }` |
| "desde 04/12 às 22:10" podia quebrar | `.caixas-situacao .caixas-nome__tipo { white-space: nowrap; }` |
| O evento `toggle` disparado pelo próprio desenho (painel desenhado aberto) gravava "aberto" como se fosse escolha da pessoa e deixava o "Mais filtros" travado aberto | Nas duas telas, só o clique no título grava a escolha |
| Caixa salvo no filtro que não existe mais ficava ligado sem aparecer na lista; "Diferença a partir de" com 0 ou 0,00 contava como filtro | A opção do caixa salvo entra na lista; 0 não conta (e já não filtrava) |
| O sinal "−" dependia de `nowrap` no CSS | O sinal vem com espaço inseparável no JS; o `nowrap` saiu |
| Relatório dizia que telas maiores que 1536 px ficavam como antes e não citava as margens de cima e de baixo | Corrigido acima |

#### Testes

- **Suíte completa: 191 de 191** (`node --env-file=.env --test --test-concurrency=1 test/*.test.js`). `node --check` sem erro em `caixa.js`, `fechamentos.js` e `financeiro.js`; chaves do `painel.css` conferidas. As larguras foram calculadas a partir do CSS, sem navegador: conferir no roteiro.

#### Roteiro de conferência no navegador

Atualize a página (F5). Para testar as larguras no computador: F12 › ícone de celular/tablet (Ctrl+Shift+M) › "Responsive" e digite a largura; ou deixe a janela do navegador nessas larguras.

1. **Janela com ~1280 px**, menu aberto, **Caixas** com uma gaveta aberta, uma fechada, o cofre e uma maquininha: nenhuma barra de rolagem para o lado (nem na página nem na tabela); os botões Movimentações, lápis (quadrado) e Abrir/Fechar caixa numa linha só; a Situação mostra "Aberto" e "desde 07:30" embaixo; o resumo quebra só entre "Entradas …" e "Saídas …". Passe o mouse no lápis: aparece "Editar (nome do caixa)". Toque nele: abre o cadastro.
2. **Caixa com nome longo:** em Configurações › Caixa, renomeie um caixa para um nome comprido (perto de 60 letras) e feche um caixa repassando para ele. Em ~1280 px, a página Caixas continua sem rolagem para o lado: o nome quebra em linhas no Resumo ("para …") e na coluna Caixa. Confira também no celular: o cartão não vaza. Depois volte o nome.
3. **Mesma janela, ~1366 px:** tudo numa linha por coluna, com folga; o resumo da gaveta aberta em duas linhas.
4. **Janela grande (1920 px a 100%):** "Editar" escrito e o ícone no Abrir/Fechar caixa; Situação em duas linhas ("Aberto" e "desde …").
5. **Histórico de fechamentos:** à vista só Período, Buscar e Resultado, com "Mais filtros" fechado e sem "Limpar filtros". Escolha um Resultado ou digite na busca: aparece "Limpar filtros (1)" à direita do "Mais filtros", com ele fechado. Abra, escolha um caixa e marque "Com observação": o botão mostra "Mais filtros (2)". Feche o "Mais filtros": a contagem continua no botão. Vá para outra página e volte: os filtros continuam ligados e o "Mais filtros" como você deixou. "Limpar filtros" zera tudo (mantém o período). Digite um valor em "Diferença a partir de": a contagem muda na hora; com 0,00 não conta.
6. **Histórico de fechamentos em ~1280 px:** as oito colunas cabem sem rolar para o lado; o Resultado negativo ("− R$ …") numa linha só.
7. **Movimentações:** sem filtro mudado, não aparece "Limpar todos os filtros"; mude o período ou digite na busca: ele aparece à direita do "Mais filtros", com o "Mais filtros" fechado. Em ~1280 px, Período, Caixa, Tipo e Buscar na mesma linha. Abrir e fechar o "Mais filtros" daqui não abre nem fecha o do Histórico de fechamentos.
8. **Relatórios em ~1280 px:** escolha só um caixa (aparece "Repasses"): os cinco números lado a lado, cada valor numa linha só.
9. **Configurações › Caixa e Frente de caixa em ~1280 px:** sem rolagem para o lado.
10. **Celular:** a página Caixas continua com os cartões, com "Editar" escrito; a Situação mostra "Aberto" e "desde 07:30" lado a lado; "Mais filtros" e "Limpar filtros" na mesma linha nas duas telas de filtros.

#### Pontos para o dono decidir

1. **"Editar" só com o lápis** em notebook (até 1536 px de largura). Se preferir sempre com o texto, a coluna Ações precisa de mais ~56 px e o Resumo de hoje fica mais estreito.
2. **Situação em duas linhas** ("Aberto" e, embaixo, "desde 07:30"), em vez da etiqueta única "Aberto desde 07:30" decidida na Etapa 1. Vale em todas as telas.
3. **Chips do Resultado em 1280 px:** os sete chips somam ~970 px e a área do filtro tem ~930 px; na janela de 1280 px o último chip ("Com sobra") desce para uma segunda linha, alinhado (em 1366 px cabem numa linha). Para caber sempre numa linha seria preciso encurtar o texto de um chip (ex.: "Sem diferença no fechamento") ou trocar os chips por uma lista de escolha. No "Período personalizado", a busca desce para a linha de baixo, inteira.
4. **Tablet (761 a 1279 px):** fora do pedido. A tabela de Caixas pode rolar para o lado dentro do cartão entre ~760 e ~1000 px; os botões de Ações voltam a poder quebrar abaixo de 1280 px.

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

---

## Junção com a produção (main d29f3b4, mudanças do Miguel de 02/12) ✅ (local, branch `qualidade`; três revisões independentes feitas e corrigidas; 237/237 com banco em 05/12; aguardando a conferência no navegador)

A `main` (produção, commit `d29f3b4`) recebeu 15 commits do Miguel em 02/12 que não estavam na `qualidade`. Eles foram juntados na branch `junta-main` (criada da `qualidade` em `df14c6d`) com `git merge origin/main`. Regra seguida: **manter as duas intenções inteiras** (as funcionalidades do Miguel e as correções, os textos e a contabilidade nova da Qualidade), sem escolher um lado inteiro sem entender o outro.

### O que veio de produção

- **Pedidos:** o quadro rola para o lado (setas, arrastar com o mouse ou Shift + roda) e as colunas encolhem um pouco para sempre aparecer um pedaço de Concluídos; coluna nova **"Aguardando pagamento"** (mesa servida com a conta aberta); "Fechar conta" já abre a janela de fechar a conta.
- **Editar pedido** em Novos: a mesma janela do Lançar pedido, já com os itens do cliente (`POST /pedidos/:num/editar`, `editarPedido`). O cartão e o detalhe mostram quem editou e como era antes.
- **Adicionais com quantidade:** − / + em cada adicional ("2x Ovo") no cardápio do cliente e no Personalizar (painel, mesa e garçom); aparece no pedido, na comanda, na notinha e em Meus pedidos. O servidor confere até 10 de cada (`montarItem`).
- **Pedido já pago antes da entrega ou da retirada:** botão **"Já foi pago"** no Lançar pedido; motoboy, retirada, notinha e app do cliente mostram que não precisa cobrar; **cancelar pedido pago tira o pagamento do caixa**.
- **Clientes (ficha):** editar, somar e remover endereços (`DELETE /clientes/:telefone/enderecos/:id`, `removerEnderecoCliente`).
- **Testes novos:** `test/editar-pedido.test.js` e `test/pago-antes.test.js`.

### Ponto crítico: "pago antes" × contabilidade nova

**O que se encontrou:** a Qualidade e o Miguel fizeram, no mesmo dia, duas versões do mesmo recurso, com nomes diferentes e a **mesma rota** `POST /pedidos/:num/pagar`:

| | Qualidade (lote 2b) | Miguel (produção) |
|---|---|---|
| Servidor | `pagarPedido` | `pagarPedidoAntes` e `criarPedido` com `pagoAntes` |
| Campos no pedido | `pagoAntecipado`, `pagoEm`, `pagoPor`, `pagamentoMov` | `pagoAntes: { em, por }` |
| Tela | botão "Pagamento" do cartão (desconto, acréscimo e registrar pagamento) | botão de dinheiro no cartão, "Marcar como pago" no detalhe e "Já foi pago" no Lançar pedido |
| Cancelamento | estorna o lançamento pelo id (`pagamentoMov`), também no turno da contabilidade nova | procurava o pagamento em `caixas.dados.movimentos` |

**O problema do caminho do Miguel no turno novo:** no turno com `dados.contabilidade = 'nova'` o JSON do turno não guarda mais os pagamentos. Lá, `cancelarPedido` do Miguel lia `caixa.dados.movimentos.find(...)` de uma lista que não existe: o cancelamento de um pedido pago **daria erro** (e, se não desse, o pagamento ficaria no caixa novo). Além disso ele cancelava o espelho como "correção", e não como "estorno".

**Como ficou (um caminho só, em `src/servicos.js`):**

- `jaPago(p)` = `pagoAntecipado` **ou** `pagoAntes`. Vale em `avancarPedido` (retirada só confirma), `concluirEntrega` (motoboy só confirma), `editarPedido` (pedido pago não edita), `exigirEmAberto` (não paga duas vezes nem muda desconto depois de pago) e `cancelarPedido`.
- `camposPago` grava **os dois nomes** no pedido (`pagoAntecipado`, `pagoEm`, `pagoPor` e `pagoAntes: { em, por }`), além de `pagoCom`, `recebido`, `trocoDado` e `ajusteValor`. Assim todas as telas, das duas origens, funcionam.
- `movimentoPago` monta o pagamento do caixa: tipo `entrega` ou `balcao`, **`antecipado: true`** (quem recebeu foi a loja, não o motoboy), referência "Entrega #N · Cliente · pagamento antecipado".
- `registrarPagoAntes` lança o pagamento com `registrar()` (que chama `ponte.espelhar`: no turno marcado, só no caixa novo, em `caixa_movimentos`, no caixa escolhido ou no padrão de quem recebeu) e guarda o id do lançamento em `pagamentoMov`.
- **"Já foi pago" no Lançar pedido:** `criarPedido` com `corpo.pagoAntes` → `registrarPagoAntes`, na mesma transação que grava o pedido.
- **Pagar um pedido em andamento:** `pagarPedido` (rota `/pedidos/:num/pagar`, administrador e atendente). Aceita também o "cobrar outro valor" da janela do Miguel (`ajuste`), mas **só do administrador** (`conferirAjuste` com o perfil, regra do lote 2); sem ele, vale o desconto ou acréscimo do pedido. `pagarPedidoAntes` deixou de existir (era o mesmo que `pagarPedido`).
- **Cancelar pedido pago:** `cancelarPedido` acha o pagamento pelo `pagamentoMov` com `pagamentoDoTurno` (turno marcado: `pagamentos.porRef`, do caixa novo; turno antigo: o item do JSON) e estorna com `ponte.cancelarEspelho(..., { tipo: 'estorno' })`. O lançamento fica cancelado, não apagado, e o adaptador da fase C o devolve como `desfeita.estorno`. O pedido guarda `estorno` (Qualidade) e `pagoAntes.devolver` / `pagoAntes.saiuDoCaixa` (telas do Miguel).
- **Pedidos já pagos em produção** (só `pagoAntes`, sem `pagamentoMov`): se forem cancelados com o mesmo turno antigo ainda aberto, o pagamento é procurado no JSON desse turno, como o Miguel fazia, e estornado do mesmo jeito.
- **Sem lançamento em dobro:** o pagamento entra uma vez (no "Já foi pago" ou no "Pagamento"); entrega e retirada de pedido pago não chamam `registrar`; um segundo pagamento é recusado ("já foi registrado").
- **`antecipado` no caixa novo:** `ponte.espelhar` passou a guardar `detalhes.antecipado` e o adaptador (`src/caixa/pagamentos.js`) a devolvê-lo. Sem isso, o teste de equivalência da fase C (JSON × caixa novo) acusaria diferença e o resumo de dias antigos mandaria o pagamento para a "bolsa" de quem recebeu.
- **Telas:** `Fomito.pedidos.pagoAntes(p)` vale para os dois nomes, e `Fomito.pedidos.completar` preenche o nome que faltar (pedidos antigos de um lado ou de outro).

### Conflitos e como foram resolvidos

| Arquivo | Trechos | Decisão |
|---|---|---|
| `src/servicos.js` | 4 | Caminho único do pago antes (acima). `corrigirMovimento`: texto da Qualidade + mensagem do Miguel para pagamento estornado. `concluirEntrega`: `jaPago`. Exportações das duas listas (`editarPedido`, `ajustarPedido`, `pagarPedido`, `aCobrar`, `pagamentosDoDia`). |
| `src/rotas.js` | 1 | Uma rota `/pedidos/:num/pagar` → `pagarPedido` com o perfil; `/ajuste` (Qualidade) e `/editar` (Miguel); `avancarPedido` com o perfil. `POST /pedidos` passa também o perfil (para o "outro valor" do "Já foi pago"). |
| `src/regras.js` | 2 | Lógica do Miguel (esgotado aceito ao editar, adicionais com quantidade) com os textos da Qualidade. |
| `public/compartilhado/js/pedidos.js` | 1 | Exporta `editar` (Miguel) e `ajustar`, `pagar`, `aCobrar`, `difAjuste`, `pagoAntes` (Qualidade). `pagarAntes` saiu (igual a `pagar`). |
| `public/compartilhado/js/alertas.js` | 1 | Cupom: uma marca só de "já pago" (a do Miguel, `*** JA PAGO - NAO COBRAR ***`, com a forma de pagamento e rótulo editável); troco calculado sobre o valor a cobrar (Qualidade). |
| `public/painel/painel.js` | 8 | Fica o botão **"Pagamento"** da Qualidade no cartão; o botão de dinheiro do Miguel saiu (fazia o mesmo). Entraram a rolagem do quadro, a coluna Aguardando pagamento, o aviso "Editado" e o toast "Já estava pago". |
| `public/painel/pedido.js` | 3 | Editar pedido inteiro (Miguel) com os textos da Qualidade. "Marcar como pago" do detalhe saiu (o botão "Pagamento" faz o mesmo); o bloco "Já pago" do detalhe (Miguel) ficou. Na janela de cancelar, um aviso só. |
| `public/painel/painel.css` | 1 | Os dois blocos (Etapa 1 do caixa e quadro com 5 colunas). |
| `public/motoboy/motoboy.js` | 4 | Visual "pago" do Miguel com o valor a cobrar da Qualidade; total do dia sem os pagos antes (Miguel); textos da Qualidade. Havia **duas** `confirmarEntregaPaga`: ficou a da Qualidade (botão "Confirmar entrega"). |
| `public/cliente/cliente.js` | 4 | Adicionais com quantidade e textos de "já pago" do Miguel, com os títulos e o tom da Qualidade; troco e "valor pago" com o valor a cobrar (Qualidade). |

### Arquivos que juntaram sozinhos (revisados)

`base.css`, `compartilhado/js/comandas.js`, `contas-caixa.js`, `dados.js`, `personalizar.js`, `utils.js`, `garcom/garcom.js`, `painel/clientes.js` e `painel/comandas.js`. Achados:

- **`contas-caixa.js`:** a linha do Miguel `if (m.desfeita) continue;` repetia a regra que a Qualidade já tem e passaria a esconder também recebimentos de convênio. Saiu; fica a regra da Qualidade (só vendas estornadas deixam de contar). A regra do Miguel de não mandar o pago antes para a bolsa do motoboy ficou.
- **`garcom/garcom.js` (código já em produção):** o atalho "Fechar conta" do Aguardando pagamento fica dentro de `atualizarTudo()`, que roda a cada mudança nas comandas: a janela de fechar a conta **reabria sozinha**. Agora abre uma vez só.
- **`painel/comandas.js`:** o quadro do painel passa a redesenhar também quando o pedido é pago ou ganha desconto em outro aparelho (antes só status, motoboy e edição).
- Os outros juntaram certo (adicionais com quantidade, ficha do cliente e coluna Aguardando pagamento).

### Ajustes de texto nos textos novos do Miguel (guia de linguagem)

- Servidor: "já foi aceito: não dá mais para editar. A tela vai atualizar." → "já foi iniciado e não pode mais ser editado. A tela será atualizada."; "já foi pago: para mudar os itens, cancele (o pagamento sai do caixa) e lance de novo." → "já foi pago. Para mudar os itens, cancele o pedido (o pagamento é estornado no caixa) e lance novamente."; "o pedido agora dá X. Mude o valor do troco ou deixe vazio." → "o pedido agora custa X. Altere o valor do troco ou deixe o campo vazio."; "Esse pagamento foi desfeito (o pedido foi cancelado)." → "Este pagamento foi estornado porque o pedido foi cancelado.".
- Editar pedido: "Tire, troque ou adicione itens. Ao salvar, o pedido continua em Novos, esperando você aceitar." → "Remova, troque ou adicione itens. Ao salvar, o pedido continua em Novos, aguardando o início do preparo."; "Você tirou todos os itens. Clique em Adicionar num produto para pôr outro." → "Todos os itens foram removidos. Clique em Adicionar em um produto para incluir outro."; dica do botão "antes de aceitar" → "antes de iniciar o preparo"; avisos "não dá mais para editar" e "lance de novo" no mesmo padrão do servidor.
- Detalhe do pedido pago: "Já está no caixa." → "Valor já registrado no caixa."; "não paga de novo" → "não cobrar novamente"; "O pagamento já saiu do caixa." → "O pagamento foi estornado no caixa.". "Já foi pago" no Lançar pedido: "não paga de novo" → "não paga novamente".
- Motoboy: "Já pago · não cobrar / Pago na loja (pix). É só entregar." → "Pagamento já recebido pela loja / Não cobrar na entrega · Pix"; "Você não cobrou nada." → "Nada foi cobrado na entrega."; "Seu dia" → "Resumo do dia"; "Toque numa" → "Toque em uma".
- App do cliente: "Quer mais? Adicione" e "Turbine seu pedido" → "Deseja acrescentar algo?" e "Adicionais" (títulos da Qualidade); "Use o + para escolher quantos quer de cada" → "Use o botão + para escolher a quantidade de cada adicional."; "Você já tinha pago: a loja vai devolver o valor." → "O valor que você pagou será devolvido pela loja."; "Pedido cancelado: a loja devolve o valor que você pagou." → "Pedido cancelado. O valor que você pagou será devolvido pela loja."; "O entregador não vai cobrar nada." → "O entregador não fará nenhuma cobrança."; "Na retirada, você não paga de novo." → "Na retirada, não é necessário pagar novamente.".
- Aguardando pagamento: "esperando o cliente pedir a conta" → "aguardando o cliente pedir a conta". Texto do topo de Pedidos: a frase da Qualidade com a parte nova do Miguel sobre a mesa.
- Mantidos como o Miguel escreveu: "Já foi pago", "Lançar pedido já pago", "Lançar pedido pago" ("Lançar pedido" é o nome atual do botão), "Já estava pago", "Aguardando pagamento", "Fechar conta" e o aviso do garçom ao servir. "Retirada" no lugar de "Balcão" segue a decisão dele.

### Testes

- `node --check` sem erro em todos os JS alterados (front e servidor); nenhum marcador de conflito; `git diff --check` limpo.
- `npm test` (sem banco): **39 testes, 13 passaram, 0 falharam, 26 pulados** (precisam do `fomito_teste`).
- Checagem rápida sem banco: o servidor monta "2x Ovo + Bacon" com o preço certo, recusa produto esgotado e o aceita ao editar; o pagamento antecipado não vai para a bolsa do motoboy; o estornado não conta nas vendas.
- **Testes do Miguel ajustados** ao comportamento juntado: `pago-antes.test.js` passou a usar `pagarPedido`, os pagamentos do caixa novo (`pagamentosAbertos`), o `de` no avanço do pedido e o administrador no "outro valor" (o atendente recebe 403). Confere também `pagamentoMov`, os dois nomes do "pago antes", `antecipado` no caixa novo, o lanche e a taxa lançados uma vez só e o estorno sem nada ativo no caixa novo. `editar-pedido.test.js` ganhou: pedido pago pelo botão "Pagamento" não edita; desconto em % acompanha o novo total; desconto em R$ maior que o novo total é recusado.
- ✅ **Suíte completa com banco rodada:** **204 de 204** em 05/12, logo depois da junção (`node --env-file=.env --test --test-concurrency=1 test/*.test.js`, banco `fomito_teste`), incluindo `pago-antes`, `editar-pedido`, `pedido-dinheiro` e `fase-c-equivalencia`. Depois das correções da primeira revisão independente: **218 de 218**; da segunda: **227 de 227**; da terceira: **237 de 237**.

### Riscos e pontos para o dono decidir

1. **Um botão para "cliente já pagou".** No cartão ficou o botão "Pagamento" (administrador e atendente), que já fazia o mesmo que o botão de dinheiro do Miguel, mais desconto e acréscimo. A equipe que usa a produção desde 02/12 vai notar a troca. **Dono confirmou em 05/12: fica só o "Pagamento"; avisar a equipe da troca.**
2. **Cancelar pedido pago num caixa já fechado.** Na versão do Miguel o cancelamento passava e o pagamento ficava no caixa (só o aviso de devolver). Na junção ficou a regra da Qualidade (recusar e pedir estorno), confirmada numa primeira resposta do dono em 05/12. **Substituída pela segunda resposta do dono em 05/12: "Cancelar e devolver hoje"** (ver "Revisão independente da junção", item 2). ✅ Feito.
3. **Pedidos pagos em produção antes da publicação** (só `pagoAntes`): o cancelamento acha o pagamento no JSON do turno antigo aberto. ✅ **Comprovado pela revisão independente com teste**, que virou teste do repositório (`test/juncao-turno-antigo.test.js`).
4. **Editar pedido com desconto (regra nova da junção):** desconto em % é recalculado sobre o novo total; desconto em R$ maior que o novo total impede a edição até tirar ou mudar o desconto. **Dono confirmou em 05/12.**
5. **"Fechar conta" do Aguardando pagamento:** a correção da janela que reabria muda o comportamento que está em produção (para melhor). Avisar o Miguel.
6. **Os testes do Miguel foram reescritos** para o caminho novo. Combinar com ele antes do merge na `main`.

### Revisão independente da junção ✅ (05/12, 218 de 218)

Um revisor independente conferiu a junção (`8096da9`, trazida para a `qualidade` em `cd8abef`). Os achados e o que foi feito:

1. **Valor pago errado na tela.** Com "cobrar outro valor" no pagamento, o cartão do pedido e a confirmação do motoboy mostravam o valor a cobrar (ex.: R$ 30) enquanto o caixa recebeu R$ 25. **Corrigido:** criado `Fomito.pedidos.valorPago(p)` (o "outro valor" do pagamento, senão o valor a cobrar) e usado no cartão ("Pagamento recebido"), no detalhe ("Já pago"), na janela de cancelar, no motoboy (bloco "não cobrar" e folha de finalizar), no cupom (a mesma conta) e no app do cliente (`aPagar`).
2. **Cancelar pedido pago com o caixa do pagamento já fechado.** **Decisão do dono (05/12, segunda resposta): "Cancelar e devolver hoje"**, no lugar de "bloquear e pedir estorno". **Feito** (`devolverHoje` em `src/servicos.js`):
   - o pedido cancela normalmente, com as mesmas permissões e o mesmo motivo;
   - a devolução entra como **saída "Estorno do pedido #N · motivo"** no caixa aberto de hoje, na **mesma forma** e no **mesmo valor** que entraram no caixa, saindo do caixa escolhido em **"Devolver de"** (ver a segunda revisão, abaixo);
   - vai para `caixa_movimentos` pelo mesmo caminho das saídas do caixa (`mov.gravar`, origem e categoria do sistema "Estorno"), nos dois tipos de turno (as saídas nunca foram para o JSON do turno antigo);
   - o caixa e o fechamento do dia do pagamento **não mudam**;
   - o pedido grava `estorno` (com `devolucao`, `movimento`, `caixa`, `caixaNome` e `dia`) e `pagoAntes.devolver`; a chave `pedido:N:devolucao` impede lançar duas vezes;
   - sem caixa aberto: **"Abra o caixa para registrar a devolução e depois cancele o pedido."** (409), e o pedido continua como estava;
   - pago no turno aberto: continua o estorno do próprio lançamento.
   - Telas: a janela de cancelar avisa que, com o caixa do pagamento fechado, a devolução entra hoje como "Estorno do pedido #N"; o detalhe do pedido cancelado diz em qual caixa e a que horas a devolução foi registrada.
   - **Observação:** o último caixa só fecha sem pedido em andamento (`pendentesDoDia`). Na prática o caso aparece com pedidos de produção pagos num turno que já encerrou.
   - ~~Risco: caixa de hoje sem saldo na forma~~ → resolvido na segunda revisão (o caixa é escolhido, com o saldo à vista, e a mensagem diz o que fazer).
   - **Testes:** `test/cancelar-pago-outro-dia.test.js` (sem caixa aberto → 409 e nada muda; dinheiro → saída na gaveta de hoje, venda e fechamento do dia anterior intactos; repetir não duplica; Pix → saída da conta Pix; pago no turno aberto continua com o estorno do lançamento).
3. **Troco do Editar pedido com `parseFloat`.** "1.500,00" ou "50.00" eram lidos errado. **Corrigido:** `Fomito.valor(novo.troco) || null`. Os outros `parseFloat` do front (`numBR` do cupom de teste e `estNum` do estoque) já eram da nossa branch e tratam vírgula e milhar.
4. **Cupom de pedido pago com desconto ou acréscimo** imprimia "A COBRAR R$ X" e logo depois "*** JA PAGO - NAO COBRAR ***". **Corrigido:** pedido pago não imprime "A COBRAR"; imprime **"PAGO R$ X"** com o valor pago; a linha "Pagamento" fica só com a forma.
5. **Cobrança duplicada em corrida.** Com a tela de cobrar aberta enquanto a loja registrava o pagamento, a entrega ou a retirada mandava forma e valor e o servidor ignorava em silêncio. **Corrigido:** `concluirEntrega` e `avancarPedido` respondem **409 "Este pedido já foi pago. Não cobre o cliente de novo."** quando o pedido já pago chega com forma ou valor recebido. O motoboy e o painel mostram a mensagem, fecham a janela e atualizam o pedido. Teste em `pago-antes.test.js`.
6. **Troca de nome de usuário pulava `m.antecipado`.** O trecho só roda quando quem muda de nome é motoboy, e o pagamento antecipado é registrado por administrador ou atendente: o `por` dele nunca é o nome de um motoboy, e a condição não tinha efeito. Além disso, o caminho do turno novo (`renomearVendasDoTurno`) não faz essa exclusão. **Removida** para os dois caminhos ficarem iguais.
7. **Histórico do desconto ao editar.** O recálculo do desconto em % não entrava em `ajustePedidoHistorico`. **Corrigido:** entra uma linha `{ em, por, antes, depois, motivo: "Pedido editado" }`, no formato de `ajustarPedido`. Teste em `editar-pedido.test.js`.
8. **CSS órfão.** `.pedido__pag--pago` e `.pagar-antes` não eram usados (conferido com grep). **Removidos.**
9. **Toast repetido no garçom.** Com `conta=1` e o dia bloqueado, o aviso do turno aparecia a cada atualização. **Corrigido:** o parâmetro sai antes de conferir o turno; o aviso aparece uma vez.
10. **Estornos feitos em produção antes da publicação** (formato do Miguel, sem `estorno: true`) apareciam como "Venda desfeita". **Corrigido nas telas do caixa** (`foiEstorno` em `public/painel/caixa.js`): só venda rápida se desfaz, então um pagamento de pedido desfeito aparece como "Pagamento estornado". A migração antiga (`ponte.espelhar` com `migrar`) não foi mudada: ela só roda para os fechamentos de antes da fase 2.
11. **Folha do motoboy para pedido pago.** Na junção, a folha do Miguel virou uma confirmação simples. **Restaurada** com o visual e as informações dele (cliente, bairro, forma de pagamento) e o valor pago correto (item 1), mantendo a lógica da Qualidade. O botão ficou **"Confirmar entrega"** (guia de linguagem: sem primeira pessoa, como "Recebi e entreguei" → "Confirmar entrega e recebimento"); o do Miguel era "Entreguei". Confirmar com o dono.
12. **Risco 3 comprovado:** o teste da revisão (pedido só com `pagoAntes` no turno antigo) virou `test/juncao-turno-antigo.test.js`, junto com: estorno no JSON e no caixa novo do turno antigo, entrega paga antes fora da bolsa do motoboy, dois pagamentos ao mesmo tempo (só um entra), atendente sem "outro valor" no "Já foi pago", e desconto e edição recusados em pedido pago.

**Testes:** suíte completa **218 de 218** (`node --env-file=.env --test --test-concurrency=1 test/*.test.js`, banco `fomito_teste`); `node --check` sem erro nos JS alterados.

### Segunda revisão independente da junção ✅ (05/12, 227 de 227)

O revisor conferiu as correções acima. Aprovou tudo, menos dois defeitos comprovados no "Cancelar e devolver hoje", com mais dois pontos ligados a eles. O que foi feito:

1. **Valor da devolução.** A devolução usava o valor do pedido. Se o administrador corrigiu o pagamento no caixa (ex.: de R$ 20,99 para R$ 15,99), saía R$ 20,99. **Corrigido:**
   - `pagoDoPedido` tira o valor e a forma dos **lançamentos ativos da venda** do pedido em `caixa_movimentos` (origem venda); a correção cancela a versão antiga e lança a certa, então vale a certa;
   - pedido de produção sem lançamento na tabela: o JSON do turno antigo; por último, o que o pedido guarda;
   - `corrigirMovimento` passa a gravar no pedido o valor corrigido (`ajusteValor.cobrado`, motivo "Pagamento corrigido no caixa: …"), que é o que `Fomito.pedidos.valorPago` lê: o cartão, o detalhe, o motoboy, o cupom e o app do cliente mostram o valor certo;
   - o detalhe do pedido cancelado mostra `estorno.valor` em "devolva R$ … ao cliente".
2. **Pedido preso sem saldo e de qual caixa sai a devolução.** O caixa era o de quem cancela até no Pix e no cartão, e a falta de saldo dava uma mensagem sem contexto. **Novo desenho**, coerente com "o operador escolhe o caixa no momento do pagamento":
   - a janela de cancelar um pedido pago de outro dia ganhou o campo **"Devolver de"**, com os caixas abertos que guardam aquela forma (recebem a forma ou têm saldo nela) e o saldo ao lado, ex.: "Gaveta do balcão · R$ 50,00 em dinheiro" (`GET /pedidos/:num/devolucao`, `opcoesDevolucao`);
   - **vem marcado:** no dinheiro, a gaveta de quem cancela; no Pix e no cartão, o "destino do cartão e do Pix" do caixa de quem cancela, senão o caixa de papel banco (Pix) ou maquininha (cartão). Se o padrão não tem saldo, vem marcado o primeiro que tem (ex.: o Pix levado para o Cofre no fechamento; o crédito já liquidado no banco);
   - o **atendente** só vê e só escolhe os caixas liberados para ele; escolher outro dá 403. Se nenhum servir, a janela e o servidor pedem: "… Peça ao administrador para cancelar o pedido.";
   - o **servidor** recebe o caixa escolhido e confere que está aberto, que guarda a forma, que a pessoa pode usá-lo e que tem saldo;
   - **sem saldo:** "Não há R$ 20,99 em Pix em Caixa 1 para devolver o pedido #123. Escolha outro caixa ou faça um repasse antes." (409), e o pedido continua igual;
   - saiu a orientação de "registrar a devolução em Movimentações e depois cancelar", que levava a devolver em dobro;
   - pago no mesmo dia (turno aberto): continua o estorno do próprio lançamento, sem escolher caixa.
3. **Fechamento de hoje.** O esperado da maquininha e o "Pix: apenas registro" somavam só as vendas. **Corrigido** em `sessoes.totais`: crédito, débito e Pix vêm **líquidos** (vendas − devoluções de origem estorno) e as devoluções vêm à parte (`devolucoes`). A janela de fechar mostra a linha **"Devoluções de pedidos pagos em outro dia"**, e a conta bate com o "Destino do cartão e do Pix" (o saldo do caixa na forma). Quando só houve devolução em cartão e nenhuma venda, o esperado fica negativo e o fechamento pede motivo (raro).
4. **App do cliente.** `pedidoParaCliente` (`src/estado.js`) manda do estorno só `em`, `valor`, `forma` e `devolucao`; o caixa, o nome do caixa, o lançamento e quem fez ficam no servidor.

**Testes novos** em `test/devolucao-outro-dia.test.js` (base: testes da revisão):
- valor corrigido no caixa e depois a devolução de outro dia (sai o valor corrigido, e o pedido mostra o corrigido);
- caixa escolhido sem saldo (409 com a mensagem nova, pedido igual) e o padrão com saldo (Cofre);
- Pix com o padrão no caixa que guarda o Pix (banco; e o Cofre na loja nova);
- crédito liquidado no banco sai do banco;
- atendente escolhendo um caixa que não pode ver (403) e sem nenhum caixa possível (409, "Peça ao administrador");
- fechamento com devolução em cartão batendo (esperado líquido, linha de devoluções, destino do cartão e saldo zerado).

**Suíte completa: 227 de 227**; `node --check` sem erro nos JS alterados.

### Terceira revisão independente da junção ✅ (05/12, 237 de 237)

O revisor conferiu o commit `5f722f0` e aprovou o núcleo: não há devolução em dobro (nem com duas abas ao mesmo tempo), o valor está certo e a validação do caixa não se fura. Achou pontos de borda; o que foi feito:

1. **(média) Falta de cartão falsa no Histórico de fechamentos.** A consulta do histórico (`RESUMO` em `src/caixa/revisao.js`) somava o cartão e o Pix brutos, mas o fechamento grava os líquidos: uma venda de R$ 35,98 no crédito com devolução de R$ 20,99 aparecia como "extrato R$ 14,99 (falta R$ 20,99)". **Corrigido:** o resumo desconta as saídas de origem estorno por forma, como `sessoes.totais`, e devolve `devolucoes` à parte. O Histórico de fechamentos mostra a linha "Devoluções de pedidos pagos em outro dia" e o cartão de "Caixas do dia" diz "já descontadas R$ … de devoluções".
2. **(média) `pagoDoPedido` sem adivinhar.**
   - Com `pagamentoMov`, só os lançamentos daquele pagamento; se existem e nenhum está ativo: **409 "O pagamento deste pedido já foi estornado."**;
   - no JSON dos turnos antigos, com `pagamentoMov` só o item desse id;
   - não usa mais o valor a cobrar do pedido como último recurso: sem achar o pagamento com segurança, **409 "Não foi possível localizar o pagamento deste pedido no caixa. Peça ao administrador para conferir em Movimentações."**;
   - os pedidos de produção que só têm `pagoAntes` continuam funcionando pelos lançamentos do pedido ou pelo JSON (R7).
3. **(baixa) `corrigirMovimento`.** O `ajusteValor` é montado do zero (nada do anterior é espalhado). Valor corrigido igual ao valor a cobrar: vale o desconto ou acréscimo do pedido (`ajusteDoPedido`) ou nenhum. Diferença zero não vira ajuste, exceto quando o pedido tinha desconto e se cobrou o total: aí fica um registro com diferença zero, para o valor pago aparecer certo. As telas não mostram ajuste com diferença zero (`Fomito.ajusteValor.detalhe`, selo do cartão e motoboy). O ajuste anterior vai para `ajusteValorHistorico`, com o motivo e o autor.
4. **(baixa) Caixa escolhido inválido** (texto, zero ou negativo): **400 "Caixa inválido."**
5. **(baixa) Pedido sem `pagamentoMov` pago no turno marcado aberto:** `pagamentoNoTurnoAberto` procura a venda ativa do pedido marcada como antecipada neste turno e estorna o próprio lançamento, em vez de lançar uma devolução (R8).
6. **A saída de devolução não se cancela em Movimentações:** o servidor responde "Esta devolução faz parte do cancelamento do pedido #N e não pode ser cancelada aqui." e o detalhe do lançamento esconde o botão e mostra essa frase.
7. **Fechamento com esperado zero ou negativo:** com devolução em cartão ou Pix no dia, a janela de fechar mostra o bloco da maquininha (e a linha do Pix) mesmo com o esperado zero ou negativo, junto da linha "Devoluções", para conferir e, se for o caso, informar o motivo.
8. **Dados internos.**
   - App do cliente: do `ajusteValor` vão só `total`, `cobrado` e `diferenca`; do desconto do pedido, só o tipo e o valor; os históricos não vão.
   - Motoboy: o estorno vai sem o caixa, o nome do caixa e o lançamento.
   - Atendente: o mesmo, quando o caixa da devolução não é liberado para ele. O detalhe do pedido, sem o nome do caixa, diz "registrada como saída no caixa".
9. **Padrão trocado no "Devolver de":** quando o caixa preferido não tem saldo, a janela explica: "A sua gaveta não tem R$ X em dinheiro; foi sugerido o caixa Y." (no Pix e no cartão, "O caixa A não tem …").

**Testes:** `test/devolucao-bordas.test.js`, a partir dos testes R1–R8 do revisor:
- duas abas cancelando ao mesmo tempo;
- pagamento já estornado → 409;
- pagamento não localizado → 409;
- correções de forma, valor e caixa;
- Histórico de fechamentos sem falta falsa;
- ajuste de valor do zero com histórico;
- validações do caixa escolhido (desativado, não guarda a forma, inexistente, texto, negativo, atendente);
- pedido de produção num turno fechado e no turno aberto;
- devolução que não se cancela em Movimentações;
- padrão trocado explicado.

**Suíte completa: 237 de 237**; `node --check` sem erro nos JS alterados.

### Roteiro de conferência no navegador

Atualize a página (F5) e abra um dia novo (turno com a contabilidade nova): abra a gaveta e tenha uma conta Pix ou maquininha.

1. **"Já foi pago" com a contabilidade nova:** Lançar pedido › Entrega › escolha itens › **Já foi pago** › Pix › Lançar pedido pago. O cartão mostra a etiqueta "Pago" e "Pagamento recebido… Não cobrar novamente"; a notinha sai com "*** JA PAGO - NAO COBRAR ***". Em **Caixa › Movimentações** aparece a entrada "Entrega #N · … · pagamento antecipado" (e a taxa de entrega à parte) **uma vez só**, no caixa do Pix.
2. **Motoboy:** saia com esse pedido; a tela mostra "Pagamento já recebido pela loja · Não cobrar na entrega"; "Confirmar entrega" conclui sem pedir pagamento. Em Movimentações **nada novo** entra; em Entregues, "Já estava pago" e o total do dia sem esse valor.
3. **Retirada paga antes em dinheiro:** Lançar pedido › Retirada › Já foi pago › dinheiro, recebido R$ 50 (troco calculado). Inicie, marque pronto e "Confirmar retirada": conclui sem janela de pagamento; Movimentações com uma entrada só.
4. **Cancelar pedido pago e conferir Movimentações:** lance outro pedido "Já foi pago" no Pix; abra e **Cancelar**: a janela avisa "Este pedido já foi pago (… no Pix). Ao cancelar, o pagamento será estornado no caixa…". Confirme. Em Movimentações o lançamento aparece **cancelado (estorno)**, não apagado, e o saldo do caixa do Pix volta. O detalhe do pedido diz "devolva R$ … ao cliente. O pagamento foi estornado no caixa." e Meus pedidos do cliente diz que a loja devolve o valor.
5. **Botão "Pagamento" num pedido do cardápio:** como atendente, "Pagamento" vai direto para registrar; como administrador, aparecem desconto, acréscimo e registrar. Depois de pago, "Editar pedido" some do detalhe.
6. **Adicionais com quantidade:** no cardápio do cliente e no Personalizar do Lançar pedido, use − / + num adicional (ex.: 2 ovos). O preço soma cada unidade; o pedido, a comanda, a notinha e Meus pedidos mostram "2x Ovo".
7. **Editar pedido:** num pedido em Novos, detalhe › **Editar pedido**: troque e adicione itens e salve. O cartão mostra "Editado por … às …", o detalhe mostra como era antes e o total muda. Depois de **Iniciar**, o botão some. Com desconto de 10% no pedido, edite e confira que o desconto acompanha o novo total.
8. **Coluna Aguardando pagamento:** no garçom, sirva um pedido da mesa: ele vai para "Aguardando pagamento" no quadro do painel. "Fechar conta" abre a mesa já na janela de fechar a conta; feche a janela, lance um item na mesa e confira que a janela **não** reabre sozinha. Fechada a conta, a mesa vai para Concluídos. Com tela estreita, o quadro rola para o lado pelas setas ou arrastando.
9. **Endereços na ficha do cliente:** Clientes › ficha › Endereços: edite um, some um novo e remova outro. Confira no app do cliente que a lista mudou e que um pedido antigo continua com o endereço da época.

**Depois da revisão independente:**

10. **Valor pago com "outro valor":** como administrador, "Pagamento" › Registrar pagamento › "Cobrar outro valor" (ex.: pedido de R$ 30, cobrado R$ 25, com motivo). O cartão, o detalhe, a folha do motoboy e o app do cliente mostram **R$ 25**; o cupom imprime "PAGO R$ 25,00" e não imprime "A COBRAR".
11. **Folha do motoboy:** num pedido pago, "Finalizar entrega" abre a folha com cliente, bairro, forma e valor, e o botão "Confirmar entrega".
12. **Corrida:** abra a janela de cobrar no motoboy (ou "Confirmar retirada" no painel) e, em outro aparelho, registre o pagamento do mesmo pedido. Confirme na primeira tela: aparece "Este pedido já foi pago. Não cobre o cliente de novo.", a janela fecha e o pedido atualiza como pago.
13. **Cancelar e devolver hoje:** com um pedido pago cujo caixa já fechou, cancele: a janela avisa que o caixa do pagamento fechou e mostra **"Devolver de"** com os caixas e o saldo na forma (no Pix, vem marcada a conta Pix; no dinheiro, a sua gaveta). Confirme: em Movimentações aparece a saída "Estorno do pedido #N · motivo" hoje, no caixa escolhido e na mesma forma, e o fechamento do dia do pagamento continua igual. Escolha um caixa sem saldo: aparece "Não há R$ … em … para devolver o pedido #N. Escolha outro caixa ou faça um repasse antes." e o pedido não cancela. Sem caixa aberto: "Abra o caixa para registrar a devolução e depois cancele o pedido.". Como atendente, a lista mostra só os seus caixas.
15. **Valor corrigido:** corrija no caixa o valor de um pagamento antecipado (ex.: R$ 20,99 → R$ 15,99): o cartão e o detalhe passam a mostrar R$ 15,99; no dia seguinte, a devolução sai em R$ 15,99.
16. **Fechar o caixa depois de uma devolução em cartão ou Pix:** a janela mostra a linha "Devoluções de pedidos pagos em outro dia" e o esperado do cartão já descontado; informe o extrato líquido: fecha sem diferença, e o "Destino do cartão e do Pix" leva o mesmo valor.
14. **Editar pedido com desconto em %:** depois de salvar, o desconto do cartão acompanha o novo total. (O histórico do desconto, com a linha "Pedido editado", fica gravado no pedido; nenhuma tela o mostra hoje. Ele é conferido pelo teste.)

**Depois da terceira revisão:**

17. **Histórico de fechamentos:** no dia em que houve devolução em cartão, a linha do caixa mostra o cartão já líquido, "extrato … (sem diferença)" e a linha "Devoluções de pedidos pagos em outro dia"; o cartão de "Caixas do dia" diz "já descontadas R$ … de devoluções". Não aparece "falta".
18. **"Devolver de" com a gaveta vazia:** num pedido pago em dinheiro de outro dia, com a sua gaveta sem o valor, a janela vem com o Cofre (ou outro caixa com saldo) marcado e a frase "A sua gaveta não tem R$ … em dinheiro; foi sugerido o caixa …".
19. **Movimentações › a saída "Estorno do pedido #N":** abra o lançamento: não há botão de cancelar, e aparece "Esta devolução faz parte do cancelamento do pedido #N e não pode ser cancelada aqui.".
20. **Fechar um caixa só com devolução em cartão, sem venda em cartão:** o bloco da maquininha aparece com o esperado negativo e a linha "Devoluções"; se o extrato não bater, informe o motivo.
21. **Corrigir de volta ao total um pagamento com desconto:** o cartão do pedido não mostra "R$ 0,00 a mais"; o valor pago aparece como o total.

## Telas mais limpas, filtro de Pedidos e Fechamento e permissões em Configurações ✅ (local, branch `qualidade`; 237/237 em 05/12; aguardando a conferência no navegador)

Pedidos do dono (05/12/2026): tirar as descrições das páginas; filtro no quadro de Pedidos; todas as páginas com o enquadramento da página Caixas; as 5 colunas de Pedidos visíveis num notebook de 14" sem rolar para o lado; a permissão do atendente para o ajuste da diferença em Configurações; sem o cartão "Vendido nos caixas"; saldo dos caixas resumido na Visão geral. Decisão do dono no meio do trabalho: a **trava do mês continua no Histórico de fechamentos**, mas como um botão no topo, e não mais como um cartão na página.

### O que mudou, por arquivo

**`public/painel/index.html`**
- Saiu o parágrafo `#subtituloSecao` embaixo do título da página (o espaço que ele ocupava também).

**`public/painel/painel.js`**
- `titulos` (linha 60): cada página tem só o título. Sem a descrição, todas as páginas começam na mesma altura da página Caixas. A Visão geral também perdeu a linha "Resumo de hoje, …".
- Visão geral, `cardSaldosCaixas` (linha 355): colunas **Caixa · Situação · Saldo atual** e, no rodapé, **Saldo total dos caixas** (soma de `c.saldo`, a mesma conta da página Caixas). Saíram as colunas Dinheiro, Cartão e Pix. A coluna Tipo também saiu: o tipo aparece em letra pequena embaixo do nome do caixa, como na página Caixas. Assim, o cofre e a conta bancária continuam identificáveis e a tabela fica com três colunas. Saiu também a frase embaixo de "Saldo dos caixas".
- Pedidos, filtro (linhas 604–740): veja "Filtro de Pedidos" abaixo. `renderPedidos` agora desenha a moldura uma vez (botão Lançar pedido, barra de filtro, setas e quadro). A atualização de 3 s e o aviso do servidor redesenham só o miolo do quadro. Saiu a frase explicativa acima do quadro, e o botão "Lançar pedido" fica no topo à direita, como na página Caixas (`pagina-acoes`).
- `seloTipo` (linha 456): o detalhe do endereço leva o endereço completo no `title`. O nome do cliente no cartão leva o nome inteiro no `title`. Os dois são cortados com reticências no cartão estreito.
- Equipe e Configurações: saíram as frases embaixo de "Novo funcionário", "Identidade do restaurante", "WhatsApp da loja", "Impressora térmica", "Som de novo pedido" e "Formas de pagamento".

**`public/painel/fechamentos.js`**
- Trava do mês (linhas 187–262): saiu o cartão grande `cartaoTravas`. No lugar dele:
  - `botaoTravasFech`: botão **"Travar mês"** com o cadeado, só para o administrador. Quando o mês anterior já acabou e ainda não foi travado (o primeiro mês de `fech.travas.meses`), aparece um ponto laranja, com o `title` "Mês anterior aberto: ainda não foi travado";
  - `janelaTravasFech`: abre a janela com todos os meses, a situação de cada um (travado por quem e quando, destravado com o motivo, ou aberto) e os botões Travar e Destravar;
  - `janelaTravarMes`: é a mesma confirmação de antes (destravar continua pedindo o motivo), aberta por cima da lista. Ao confirmar, a situação dos meses é buscada de novo (`carregarTravasFech`) e a lista da janela se atualiza. Os endpoints não mudaram.
- A etiqueta "Mês travado" nas linhas do histórico continua.
- O texto do aviso de mês travado na janela de ajuste agora aponta para "Histórico de fechamentos → Travar mês".
- `kpisFech` (linha 476): saiu o cartão "Vendido nos caixas". Ficam Fechamentos, Faltas, Sobras e Resultado.
- `paginaFechamentos` (linha 614): sem o cartão da trava e sem o cartão da permissão.
- Também saíram a frase embaixo do título da lista ("Cada caixa é fechado separadamente…") e a de "Caixas do dia".
- `cartaoQuemAjusta` e `mudarQuemAjusta` saíram daqui (foram movidos, não copiados).

**`public/painel/financeiro.js`**
- Configurações › Caixa (seção `contas`), aba Caixas: novo bloco **"Fechamento e permissões"** depois da lista de caixas (`blocoFechamentoPermissoes`, linha 418). Ele tem a caixa de seleção "Permitir que o atendente faça o ajuste da diferença no fechamento" e, embaixo, a ajuda "O administrador sempre pode fazer ajustes. Cada ajuste fica registrado com o nome do responsável."
- `mudarQuemAjusta` (linha 431) veio do fechamentos.js sem mudança e usa o mesmo `PUT /financeiro/ajustes/quem`. Só o administrador vê o bloco, e a página Configurações › Caixa já é só dele.
- Movimentações: saiu "Toque em um lançamento para ver os detalhes…".
- Configurações › Caixa: o total ficou só com "N caixas ativos", sem a frase "o saldo corresponde à soma…".

**`public/painel/caixa.js`**
- Topo do Histórico de fechamentos (linha 75): "‹ Caixas" à esquerda e o botão "Travar mês" à direita.
- Página de um dia: saíram as frases dos cartões Descontos e acréscimos, Registro de correções, Bolsas, Conferência do caixa e Vendas rápidas.
- Em "Pedidos e mesas do dia" e "Movimentações do caixa" ficou só a contagem, sem a frase.

**Outras páginas** (só as frases de cabeçalho de cartão):
- `comandas.js`: Comandas fechadas hoje e QR Code das mesas; saiu também a dica "Toque em uma mesa…" no fim da página;
- `convenios.js`: Clientes com convênio;
- `clientes.js`: em Clientes, ficou só a contagem; saiu a frase de Reativar clientes;
- `relatorios.js`: Sobras e faltas por pessoa e Vendas cobradas com outro valor;
- `estoque.js`: Compras, Fornecedores, Movimentações e a frase do topo do Relatório;
- `cardapio.js`: saiu a apresentação da aba Adicionais. Com o estoque ligado, fica só a instrução do ícone de estoque.

**`public/painel/painel.css`**
- Saiu a regra `.principal:has(> .secao[data-secao="pedidos"]…) { max-width: 1800px }`. Agora Pedidos tem a mesma largura máxima das outras páginas.
- Novo bloco "PEDIDOS: AS 5 COLUNAS INTEIRAS A PARTIR DE 1280 PX" (linha 1765), com a conta das larguras no comentário:
  - a partir de 1280 px: `repeat(5, minmax(0, 1fr))`, espaço de 10 px entre as colunas, coluna com 8 px de margem interna, nome cortado com reticências, detalhe do endereço cortado e valores e números sem quebra;
  - de 1280 a 1536 px, cartão compacto: 10 px de margem interna. No rodapé, o valor fica numa linha e os botões vão embaixo, lado a lado; o botão principal ocupa a linha quando desce.
- Abaixo de 1280 px continua a regra do Miguel, com rolagem lateral, setas e arrastar.
- Barra de filtro de Pedidos (`.ped-filtros`) e topo do Histórico (`.fech-topo`, ponto do "Travar mês" e lista da janela em uma coluna).
- `.fech-kpis` com 4 colunas (2 até 1180 px e no celular), sem buraco.

**`src/caixa/travas.js` e `src/caixa/ajustes.js`**: só o texto das três mensagens 409 que mandavam destravar em "Histórico de fechamentos → Trava do mês". Agora o caminho é "→ Travar mês", porque o cartão não existe mais. Nenhum teste confere esse trecho.

### Filtro de Pedidos

A barra fica acima do quadro e segue o padrão de Movimentações (`fin-filtros` e chips):
- **Tipo:** Todos · Entrega · Retirada · Comer no local. Entrega é `modo` "entrega"; Retirada é o pedido de balcão (`modo` "local"); Comer no local são as mesas (rodadas das comandas, mesas aguardando pagamento e comandas fechadas ou canceladas);
- **Pagamento:** Todos · A cobrar · Já pago:
  - A cobrar: pedido em aberto sem pagamento registrado, rodadas e mesas com a conta aberta;
  - Já pago: pedido pago antes ou concluído, e comanda fechada;
  - em nenhum dos dois: cancelados e convênio (o convênio não se cobra na entrega);
- **Ordem:** Mais antigos primeiro (padrão, a fila) · Mais recentes primeiro. A ordem vale para Novos, Em preparo, Pronto/em rota e Aguardando pagamento. Em Aguardando pagamento, a mesa que pediu a conta continua em cima. **Concluídos fica sempre com o mais recente em cima**, porque é histórico e não fila;
  - mudança de comportamento: antes, as rodadas das mesas vinham antes dos pedidos e os pedidos do mais novo para o mais antigo. Agora tudo entra na ordem da hora do pedido;
- **Buscar:** número do pedido ou da mesa (começando pelos números digitados), "Mesa 5" (a mesa com esse número), celular (com 4 números ou mais e sem "#" na frente) ou nome do cliente ou da comanda (sem diferença de acento nem de maiúscula);
- **"Limpar filtros"** aparece quando algo está diferente do padrão;
- com cartões escondidos, a contagem da coluna mostra "2 de 5" (ajustado na revisão independente). Coluna vazia por causa do filtro mostra "Nenhum pedido com estes filtros";
- Tipo, Pagamento e Ordem ficam lembrados por pessoa neste computador (`fomito.filtroPedidos.<usuário>`, leitura e gravação em try/catch); a busca não fica (veja "Revisão independente" abaixo);
- tudo é feito na tela, sobre `Fomito.estado`, sem mudar o servidor;
- a barra é desenhada uma vez. A atualização de 3 s e o aviso do servidor só trocam o miolo do `.kanban`, então o texto da busca e o foco não se perdem. O `.kanban` também continua o mesmo elemento, então a rolagem lateral e o arrasto não são interrompidos;
- **"Atrasados" não entrou:** o sistema não tem a noção de pedido atrasado. O `tempoEntrega` da loja é um texto livre, como "30-40 min". Não foi inventada regra nova.

### Largura das páginas (o que era diferente)

Medido no navegador antes da mudança:
- **De 1280 a 1536 px, a largura útil já era a mesma em todas as páginas.** A `.principal` tem 24 px de margem nessa faixa (bloco do notebook 14").
- **A diferença era vertical:** a descrição embaixo do título empurrava o conteúdo para baixo. Com a janela de 1536 px, o conteúdo começava em 82 px em Caixas (que já não tinha descrição), em 96 px nas outras páginas e em 117 px no Histórico de fechamentos (descrição em duas linhas). Sem as descrições, todas começam em 82 px.
- O topo com a ação principal à direita (`pagina-acoes`) passou a ser usado também em Pedidos.
- **Acima de 1536 px, Pedidos ia até 1800 px** e as outras páginas, até 1360 px. Como as 5 colunas agora cabem a partir de 1280 px, a exceção saiu e Pedidos tem 1360 px como as outras.
- Convênios aparece 15 px mais larga só quando a página é curta e não tem barra de rolagem; não é diferença de layout.

Conferido em 1280, 1366, 1536 e 1920 px de janela:
- todas as páginas começam em 82 px, com a mesma largura e sem rolagem horizontal;
- as colunas de Pedidos medem 187 px (1280), 205 px (1366), 239 px (1536) e 250 px (1920), sem setas, sem rolagem lateral e sem nenhum elemento saindo do cartão;
- em 1100 px o quadro rola para o lado com as setas, como antes;
- no celular (390 px), sem rolagem horizontal.

### Mantido de propósito (item 1)

- **Avisos de estado:**
  - "Mês travado";
  - o caixa de um dia unido ao do dia seguinte;
  - "Fechado no momento. A abertura é feita na página Caixas.";
  - "Mensagem automática: Ativada/Desativada";
  - as faixas de turno e de mesas com comanda aberta.
- **Estados vazios:** "Nenhum pedido…", "Nenhuma compra registrada…", "Nenhum fornecedor…" etc.
- **Contagens e números:**
  - "3 de 10" em Clientes e nos cartões do dia;
  - "N no período";
  - "N dias com movimento";
  - o total e a média do gráfico;
  - os rótulos dos números de Avaliações.
- **Ajuda de campo e de janela que explica uma consequência:**
  - a lista de variáveis das Mensagens automáticas;
  - a instrução do editor do cupom ("Toque em qualquer parte sublinhada… os dados de exemplo… não criam pedido");
  - "As alterações se aplicam ao cardápio, ao Portal, ao painel e às comandas." (barra de Salvar);
  - "O que o atendente pode fazer" em Equipe;
  - as ajudas do cadastro de produto (Fotos, Tamanhos, Ficha técnica, Ingredientes, Adicionais, Item incluso, "Disponível agora", "Os mais pedidos");
  - "A ordem desta lista define a ordem das abas no cardápio";
  - as instruções das telas de Compra, Contagem e Retirada do estoque;
  - a explicação da vitrine (troca a cada 5 segundos e como reordenar);
  - a dica de cada segmento em Clientes;
  - a nota de repasses no Fluxo de caixa;
  - a nota de convênio e taxa em "Entradas por forma de pagamento";
  - "Categorias do sistema (não podem ser editadas…)";
  - a ajuda do bloco "Fechamento e permissões" e a explicação dentro da janela "Travar mês".
- **Subtítulos de janela:** Lançar pedido, Editar pedido, Novo cliente, Novo convênio, Pagamento, Cupom. Eles ficam dentro das janelas, não nas páginas.
- **Frente de caixa:** o conteúdo da página não foi mexido, porque a Frente de caixa está sendo planejada à parte. Só a descrição embaixo do título saiu, junto com as outras.
- **"Arraste o quadro ou use as setas para ver as outras colunas"** (Pedidos): só aparece abaixo de 1280 px, quando o quadro rola.
- **Casos de dúvida:**
  - "Na bolsa… na gaveta…" (Relatórios › Sobras e faltas por pessoa): saiu e voltou na revisão independente, como linha curta;
  - o "caixas · valores em R$ · uma coluna por dia" do Fluxo de caixa ficou, porque diz quais caixas entram no número.

### Testes

- `node --check` sem erro em todos os JS alterados.
- Suíte completa: `node --env-file=.env --test --test-concurrency=1 test/*.test.js` → **237 de 237** (`linguagem` passa).
- No navegador (dev, administrador), sem gravar nada no banco:
  - as 5 colunas inteiras em 1280 e 1366 px, sem elemento saindo do cartão;
  - o filtro: busca com foco mantido depois de redesenhar, chips, ordem, "Limpar filtros" e o filtro lembrado no navegador;
  - a janela "Travar mês" e a confirmação por cima dela, só aberta e fechada;
  - o bloco "Fechamento e permissões";
  - a Visão geral com 3 colunas e o total.

### Roteiro de conferência no navegador

Atualize a página (F5) como administrador.

1. **Títulos sem descrição:** passe por todas as páginas do menu. Só o título aparece, e o conteúdo começa na mesma altura de Caixas.
2. **Pedidos em 1280 px e em 1366 px** (janela do navegador nessa largura, menu aberto):
   - as 5 colunas aparecem inteiras, sem setas em cima e sem rolar para o lado;
   - nos cartões, o nome comprido termina em "…" e, passando o mouse, aparece inteiro; o mesmo vale para o endereço;
   - o valor e o número do pedido não quebram;
   - os botões do rodapé ficam embaixo do valor, sem sair do cartão.
3. **Pedidos abaixo de 1280 px** (ex.: 1100 px): o quadro volta a rolar para o lado, com as setas, arrastando com o mouse ou com Shift + roda.
4. **Filtro de Pedidos:**
   - Tipo "Entrega" deixa só as entregas, e as contagens das colunas mudam; "Comer no local" deixa só as mesas;
   - Pagamento "A cobrar" e "Já pago";
   - Ordem "Mais recentes primeiro" inverte Novos, Em preparo e Pronto; Concluídos continua com o mais recente em cima;
   - digite um nome, um número ou um celular na busca e espere a atualização de 3 s (ou chegue um pedido novo): o texto e o cursor continuam no campo;
   - "Limpar filtros" volta tudo ao padrão;
   - atualize a página: Tipo, Pagamento e Ordem continuam; a busca volta vazia.
5. **Visão geral:** "Saldo dos caixas" com Caixa, Situação e Saldo atual, e no rodapé "Saldo total dos caixas", com o mesmo valor do rodapé da página Caixas.
6. **Histórico de fechamentos:**
   - no topo, "‹ Caixas" à esquerda e "Travar mês" à direita;
   - com o mês anterior ainda aberto, há um ponto laranja no botão;
   - o botão abre a janela com os meses. "Travar" abre a confirmação, com motivo opcional; "Destravar" pede o motivo;
   - depois de confirmar, a lista da janela mostra a nova situação e o ponto some do botão quando o mês anterior é travado;
   - nas linhas, a etiqueta "Mês travado" continua;
   - os números do topo são 4 (Fechamentos, Faltas, Sobras, Resultado), sem "Vendido nos caixas" e sem buraco;
   - não há mais os cartões "Trava do mês" e "Permissão para ajuste da diferença" no fim da página.
7. **Configurações › Caixa:**
   - embaixo dos caixas, o bloco "Fechamento e permissões". Marque ou desmarque "Permitir que o atendente faça o ajuste da diferença no fechamento": aparece o aviso "O atendente agora também pode fazer ajustes" (ou "Somente o administrador pode fazer ajustes"), e a escolha continua marcada ao voltar à página;
   - entre como atendente: com a opção ligada, "Fazer ajuste" aparece no Histórico de fechamentos; desligada, não aparece.
8. **Celular (≤ 760 px):** Pedidos com a barra de filtro empilhada e o quadro em uma coluna; Visão geral e Histórico sem rolagem para o lado.

### Revisão independente ✅ (05/12; correções feitas)

A revisão aprovou a parte principal e apontou os pontos abaixo, todos corrigidos. Continuam como estão, por decisão: a ordem da fila (decisão em aberto com o dono) e a largura em tela grande.

**Defeitos**

1. **Busca por número trazia pedidos pelo celular.** Digitar "12" trazia o #12 e todo pedido com "12" no celular. Agora o celular só entra quando a busca tem 4 números ou mais e não começa com "#" (`painel.js:659`).
2. **Filtro salvo podia esconder pedido novo.**
   - O navegador guarda só Tipo, Pagamento e Ordem; a busca volta vazia ao abrir o painel (`painel.js:621` e `624`).
   - Com cartões escondidos, a contagem da coluna mostra "2 de 5", em roxo, com "N escondidos pelo filtro" no `title` (`painel.js:736`).
   - A barra fica com borda roxa enquanto algum filtro esconde cartões (`filtroPedEscondendo`, `painel.js:629` e `713`).
   - Quando a coluna Novos tem pedidos escondidos pelo filtro, a barra mostra em laranja "1 pedido novo escondido pelo filtro" (ou "N pedidos novos…") com o botão **Mostrar tudo** (`painel.js:694`, `723`, `729` e `788`). Mostrar tudo tira Tipo, Pagamento e busca e mantém a Ordem.
3. **"Mesa 5" não achava a Mesa 05.** A busca reconhece `^mesa\s*0*(\d+)$` e compara pelo número da mesa, exato: "mesa 5" não traz a mesa 50 (`painel.js:653`; o número da mesa vai em `buscaComanda`, `painel.js:674`).
4. **"Limpar filtros" no Safari.** Ao limpar, e também em Mostrar tudo, o campo de busca é apagado e perde o foco antes de redesenhar (`apagarBuscaPed`, `painel.js:638` e `721`).
5. **Texto da mesa.** O selo passou de "Consumo no local" para **"Comer no local"** (`TIPOS_PEDIDO.local`, `painel.js:453`). Esse selo aparece nos cartões das mesas no quadro, nas comandas e na ficha da comanda. O rótulo do cadastro de produto também mudou, para "Disponível para comer no local" (`cardapio.js:330`). O teste `linguagem` passa.

**Sugestões feitas**

6. **Ajudas sobre dinheiro voltaram**, em linha curta e discreta (`pequeno fraco`):
   - Vendas rápidas: "Entram no caixa, mas ficam separadas do total de vendas." (`caixa.js:665`);
   - Descontos e acréscimos: "O caixa e as bolsas já consideram o valor cobrado." (`caixa.js:247`);
   - Relatórios › Sobras e faltas por pessoa: "Sobra ou falta da bolsa: do responsável por ela. Da gaveta: de quem fechou (contou) o caixa." (`relatorios.js:300`);
   - Histórico de fechamentos: "contado de esperado" agora fica visível embaixo de Dinheiro e de Cartão, no cabeçalho da tabela (`fechamentos.js:587`, `.fech-th-sub` em `painel.css:1812`).
7. **Ordem da fila:** o `value` do `<select>` só é trocado quando é diferente (`painel.js:709`).
8. **Regex de acento:** a faixa de acentos está escrita como `̀-ͯ` (texto ASCII) no código (`painel.js:649`).
9. **Sobras de marcação:**
   - `relatorios.js:375`: saiu a `pilha` que tinha só o `h3`;
   - `comandas.js:305`: saiu o trecho vazio no fim do template;
   - `estoque.js:399`: os filtros de período do Relatório voltaram para a direita (`pagina-acoes`).
10. **Janela "Travar mês":**
    - mostra os últimos 12 meses (`fechamentos.js:215`);
    - o toque duplo não abre duas janelas: com a lista aberta ou carregando, o botão do topo é ignorado (`abrindoTravasFech`, `fechamentos.js:231`);
    - com a confirmação de um mês aberta (`data-confirma-trava`, `fechamentos.js:258`), outro toque em Travar ou Destravar na lista é ignorado (`fechamentos.js:243`).
11. **Roteiro, item 7:** o texto agora diz o que acontece de fato. Aparece o aviso "O atendente agora também pode fazer ajustes" (ou "Somente o administrador pode fazer ajustes").

**CSS** (`painel.css:1805–1812`): `.ped-filtros--ligado`, `.ped-filtros__aviso`, `.coluna__qtd--filtro` e `.fech-th-sub`.

**Testes:**
- `node --check` sem erro nos JS alterados;
- a função de busca foi conferida isolada no Node: "12" traz o #12 e não traz quem tem 12 no celular; "#1212" não procura no celular; "1212" procura; "Mesa 5" e "mesa 05" acham a Mesa 05; "mesa 5" não acha a Mesa 50; "jose" acha "José";
- suíte completa (`node --env-file=.env --test --test-concurrency=1 test/*.test.js`): **237 de 237**, com `linguagem` passando.

**Roteiro (acréscimos):**
1. Escolha Tipo "Entrega" e atualize a página. A barra continua com borda roxa, as colunas mostram "x de y" e a busca está vazia.
2. Com o filtro "Entrega" ligado, lance um pedido de retirada. A barra mostra "1 pedido novo escondido pelo filtro · Mostrar tudo"; o botão tira o filtro e o pedido aparece.
3. Busque "12": aparece o pedido #12, e não os pedidos com 12 no celular. Busque os 4 últimos números de um celular: o pedido aparece. Busque "Mesa 5": aparece a Mesa 05.
4. No Safari, digite na busca e toque em "Limpar filtros": o campo fica vazio.
5. Histórico: o cabeçalho mostra "contado de esperado" embaixo de Dinheiro e Cartão. Em "Travar mês", um toque duplo em "Travar" abre uma confirmação só.

---

## Etapa 3 · Frente de caixa · servidor (lotes 1 a 5) ✅ (local, branch `etapa3`; 282/282 em 05/12; tela nos lotes 6 e 7, 298/298 em 06/12; revisão independente do servidor corrigida no lote 8, 317/317 em 06/12; revisão final corrigida no lote 9, 322/322 em 06/12; lote 10 (bebidas sem cozinha, Mandar para o caixa e comprovante da mesa), 329/329 em 06/12; revisão dos lotes 9 e 10 corrigida no lote 11, 335/335 em 06/12)

Base: plano técnico `docs/qualidade/ETAPA3-PLANO-TECNICO.md` e decisões do dono das seções 9 a 13 de `PLANO-CAIXA-E-CONFIGURACOES.md`. Branch `etapa3`, criada da `qualidade` em `340c860`. Um commit por lote. Esta rodada fez **só o servidor** (e as telas pequenas que o dono precisa para testar: cardápio, Movimentações e garçom). A tela da Frente de caixa (Nova venda, janela de receber, Contas para receber) fica para os lotes 6 e 7.

Regras seguidas em todo o dinheiro: **turno travado** (`exigirCaixa`/`caixaAberto(c, true)`) antes do pedido ou da comanda; **uma transação** por operação; **chave contra reenvio** na venda; os mesmos caminhos de sempre (`registrar`, `conferirPagamento`, `conferirAjuste`, `destinoDoPagamento`, `montarItem`, `ponte.cancelarEspelho`, `ponte.corrigir`). Tudo funciona no turno com `contabilidade: 'nova'` e no turno antigo, sem a marca (há teste dos dois).

### Lote 1 · Cardápio "Onde aparece" e "Vai para a cozinha"

- **Produto** ganha dois campos no JSON do cardápio (sem ALTER). Campo ausente = comportamento de antes:
  - `online` (padrão `true`): `false` = **"Somente na loja"** (some do cardápio online e do QR da mesa; o garçom, a Frente de caixa e o Lançar pedido continuam vendendo);
  - `cozinha` (padrão `true`, decisão do dono): **"Vai para a cozinha"**. A Frente de caixa só vende direto o que estiver desmarcado.
- `src/regras.js:31-32`: `soNaLoja` e `vaiParaCozinha`. `montarItem` com `{ cliente: true }` recusa o item "Somente na loja" (409, `regras.js:46`); a escolha incluída do cliente não oferece esses itens (`opcoesEscolha`).
- `src/loja.js:326-327`: `salvarCardapio` normaliza (só `false` desliga). `loja.cardapioDoCliente()` (`loja.js:169`): o cardápio público sem os itens `online: false`, com cache próprio pela versão; o banner da vitrine que levava a um desses itens perde o link.
- `src/estado.js:269`: o cliente (sem login ou `?tela=cliente`) recebe `cardapioDoCliente`; a equipe recebe todos.
- Pedido do cliente: `criarPedido` (`servicos.js:608`, `cliente: !equipe`) e QR da mesa (`lancarNaComanda`, `servicos.js:1219`, `cliente: por === 'qr'`).
- **Painel › Cardápio** (`public/painel/cardapio.js`): as chaves "Disponível para entrega" e "Disponível para comer no local", que não faziam nada, saíram. No lugar: **"Onde aparece"** (Cardápio online e loja · Somente na loja, linha 349) e **"Vai para a cozinha"**. Na lista, as etiquetas "Somente na loja" e "Venda direta" (linha 62). Com uma categoria filtrada, o atalho **"Marcar todos / Desmarcar todos"** de "Vai para a cozinha" (`atalhoCozinhaCategoria`, linha 77; clique na linha 872).
- **Testes** (`test/etapa3-cardapio.test.js`): regra do `montarItem` sem banco; normalização; estado do cliente sem `online:false` (também com a equipe logada em `?tela=cliente`) e da equipe com todos; 409 no cardápio online e no QR sem gravar nada; garçom e Lançar pedido aceitam.

### Lote 2 · Venda direta no servidor

- `venderNaFrente` (`servicos.js:1699`), rota **`POST /frente/vender`** (administrador e atendente, `rotas.js:419`).
  - A venda é um **pedido já concluído**: `modo 'local'`, `status 'concluido'`, `dados.origem 'frente'`, `entregueEm`, `vendidoPor`, cliente ("Consumidor final" ou o do cadastro pelo celular), `pagamentos[]`, `pagoCom` (a forma ou `'misto'`), `recebido`/`trocoDado` do dinheiro, `ajusteValor`, `frenteChave`.
  - Itens: só id, quantidade e tamanho (sem adicionais, observação ou escolha). Item que vai para a cozinha: **409 "X vai para a cozinha. Lance pelo pedido para ir à cozinha."**; item com escolha incluída: 409; esgotado: o 409 de sempre.
  - Pagamento: `conferirPartes` (`servicos.js:1676`) confere cada parte com `conferirPagamento` e a soma **em centavos** contra o valor a cobrar. Desconto ou acréscimo por `conferirAjuste` (gancho `regras.podeAjustar`, hoje só o administrador; o atendente recebe 403).
  - **Convênio**: exige o cliente conveniado (403 sem convênio), forma única e sem ajuste; a venda entra no extrato do convênio (`pag: 'convenio'`) e não em caixa nenhum.
  - Numa transação: `exigirCaixa(doDia)` (trava o turno; turno atrasado dá 409) → INSERT do pedido → estoque pela ficha **só com `baixaAutomatica()`** → um `registrar` por forma, `{ tipo: 'balcao', pedido, frente: true }` (o desconto fica só no primeiro). Sem caixa para a forma: 409/400 e nada fica gravado (nem o pedido).
  - **Chave contra reenvio**: índice único `pedidos_frente_chave` em `schema.sql:70` (`CREATE UNIQUE INDEX IF NOT EXISTS`). A chave é procurada **antes** de conferir de novo itens e pagamento (se o cardápio mudou, o reenvio não vira erro nem segunda cobrança) e de novo dentro da transação; a corrida das duas abas cai no índice e devolve a venda gravada (`repetida: true`).
- `ponte.espelhar` guarda `detalhes.frente` (`ponte.js:159`) e `pagamentos.remontarUm` o devolve (`pagamentos.js:66`).
- **Conta como venda normal**: Total de vendas (`resumoVendas`), Visão geral e mais vendidos (`estado.relatorio`), Pedidos › Concluídos (status concluído), histórico do cliente (coluna `telefone`). Não vai para a cozinha nem toca som (o som só toca para pedido `novo`). **Sem convite para avaliar**: o servidor recusa (`avaliacoes.js:72`) e o app do cliente não oferece (`cliente.js:2174`). Não há WhatsApp.
- App do cliente: `frenteChave` e `recebendo` não vão (`estado.js:23`).
- Ganchos: `regras.podeAjustar` (Etapa 4, `regras.js:135`), `formasDaFrente()` e `servicoDaMesa()` (Etapa 5, `regras.js:154-155`; o serviço é 0).
- **Testes** (`test/etapa3-frente-venda.test.js`, ajuda em `test/ajuda-frente.js`): dinheiro com troco + Pix (cada parte no seu caixa); venda normal (Visão geral, mais vendidos, Concluídos, histórico, app do cliente sem a chave, avaliação recusada); recusas sem gravar nada (cozinha, esgotado, sem itens, sem pagamento, forma inválida, dinheiro sem valor entregue, chave inválida, produto inexistente); soma errada; desconto do atendente 403 e do administrador com motivo; convênio (recusas e extrato); chave repetida e duas abas ao mesmo tempo; sem caixa para a forma; estoque; turno atrasado; turno antigo (JSON e caixa novo iguais).

### Lote 3 · Corrigir e desfazer

- `corrigirMovimento` (`servicos.js:394`): para pedido com `pagamentos[]` (venda da frente e retirada em várias formas), remonta `pagamentos`, `pagoCom`, `recebido` e `trocoDado` a partir das **partes ativas** do pedido no turno aberto (como o ramo da comanda). O valor pago passa a ser a soma das partes (o `ajusteValor` é montado do zero, como na terceira revisão da junção). O pedido é travado depois do turno. A parte de uma venda desfeita não se corrige ("Esta venda da Frente de caixa foi desfeita.").
- `desfazerVendaFrente` (`servicos.js:1786`), rota **`POST /frente/desfazer`** (`rotas.js:421`): só com o dia da venda aberto (dia fechado: 409 "… é de um dia já fechado e não pode mais ser desfeita"); todas as partes saem do caixa com `ponte.cancelarEspelho(tipo: 'desfeita')`, motivo "Venda desfeita: …" (o adaptador devolve só o motivo, igual ao JSON); o estoque volta (`devolverPedido`); o pedido fica cancelado com `desfeita` e o motivo. Desfazer duas vezes (ou em duas abas): 409, o valor sai uma vez. **Convênio**: 409, desfazer pela página Convênios (retirar o pedido do convênio).
- `public/painel/caixa.js`: em Movimentações, o detalhe do lançamento de uma venda da frente mostra **"Desfazer venda"** (linha 1068), com a janela `janelaDesfazerFrente` (motivo obrigatório; linha 833). `foiEstorno` (linha 354) trata a venda da frente como "Venda desfeita", não "Pagamento estornado". `Fomito.caixa.desfazerFrente` em `compartilhado/js/caixa.js:43`.
- **Testes** (`test/etapa3-frente-desfazer.test.js`): corrigir uma parte (forma e valor; atendente 403 no valor; voltar ao valor cheio tira o ajuste); desfazer tudo (saldos voltam, partes "desfeita", fora do Total de vendas, lançamentos cancelados e não apagados); desfazer duas vezes e ao mesmo tempo; estoque volta; convênio pela página Convênios; pedido que não é da frente (404); fechamento da gaveta bate depois de vender e desfazer em dinheiro; dia fechado não desfaz nem corrige; turno antigo (JSON e caixa novo iguais).

### Lote 4 · Aviso "em recebimento" e conferência do total

- `reservarRecebimento` e `liberarRecebimento` (`servicos.js:1565` e `1600`), rotas **`POST /frente/reservar`** e **`/frente/liberar`** (`rotas.js:423-424`).
  - `dados.recebendo = { por, quem (login), em, ate }` na comanda aberta ou na retirada não paga (entrega não entra: o pagamento é do motoboy), **válido por 2 minutos**, renovado pela tela (quem renova mantém o `em`).
  - Outra pessoa: **409 "A Mesa 07 está sendo recebida no caixa por Ana."** (pedido: "O pedido #N está sendo recebido…"). O **administrador assume** com `assumir: true` (fica `assumiuDe`); o atendente não. Liberar: só quem reservou, o administrador, ou aviso vencido.
- `fecharComanda` (`servicos.js:1475`), `pagarPedido` (`788`) e `avancarPedido` (`810`, retirada pronta) conferem o aviso (`conferirRecebendo`, `1550`) e o **`esperado`** (o total que a tela mostrava; opcional, telas antigas não mandam): mudou, **409 "A conta mudou: o valor agora é R$ X. Confira os itens antes de receber."** (`conferirEsperado`, `1555`). Ao receber, o aviso sai. As rotas passam o usuário.
- `fecharComanda` usa o gancho `servicoDaMesa` (0 hoje), e o `esperado` é comparado com o total com o serviço.
- O aviso vai **só para a equipe e só enquanto vale** (`comandaDaLinha`, `servicos.js:32`; `estado.pedidoParaTela`, `estado.js:12`). O cliente não o recebe.
- **Garçom** (`public/garcom/garcom.js:252` e `484`): com o aviso de outra pessoa valendo, o botão vira **"Em recebimento no caixa (Ana)"**, desativado; o atalho do Aguardando pagamento também não abre a janela.
- **Testes** (`test/etapa3-recebimento.test.js`): reserva × garçom; aviso vencido (some das telas e outra pessoa pode reservar); o administrador assume e o atendente não; total mudou (nada gravado); `fecharComanda` em dois aparelhos ao mesmo tempo (um pagamento só); retirada com aviso e total errado em `pagarPedido` e `avancarPedido`; `pagarPedido` × `avancarPedido` ao mesmo tempo (o pagamento entra uma vez); o cliente não recebe o aviso (mesa pelo QR e retirada do cardápio).

### Lote 5 · Retirada pronta em várias formas e acrescentar itens na conta

- `avancarPedido` (`servicos.js:846` e `859`): a retirada pronta aceita **`pagamentos[]`**. As partes são conferidas em centavos contra o valor a cobrar (com o desconto do pedido ou o do administrador); um `registrar` por forma (o ajuste só no primeiro); o pedido guarda `pagamentos`, `pagoCom` (`'misto'` com mais de uma), `recebido` e `trocoDado`. Convênio e pedido já pago recusam. Sem `pagamentos[]`, continua uma forma, como antes. A retirada **em preparo** continua com uma forma (`/pedidos/:num/pagar`), como o plano manda.
- `acrescentarNaConta` (`servicos.js:1626`), rota **`POST /frente/acrescentar`** (`rotas.js:426`): rodada já **servida** na comanda aberta, `por: 'caixa'`, `quem` = quem lançou, só itens sem cozinha e sem escolha, sem adicionais nem observação; caixa de hoje aberto; **estoque sai na hora** com a baixa automática (`baixarRodada`). Quem estiver recebendo com o total antigo recebe "A conta mudou".
- Telas: a rodada do caixa aparece como "Caixa Ana" (`compartilhado/js/comandas.js`, `quemPediu`) e "Lançado pelo caixa" no garçom.
- **Testes** (`test/etapa3-retirada-acrescentar.test.js`): três formas (dinheiro com troco, Pix e crédito) e corrigir uma delas; soma errada, convênio e pedido já pago (nada gravado); desconto do administrador nas várias formas; acrescentar (rodada servida, recusa de item com cozinha, mesa sem conta, total novo e "A conta mudou"); estoque na hora; caixa de ontem aberto (409); turno antigo (JSON e caixa novo iguais).

### Testes

- `node --check` sem erro em todos os JS alterados.
- Suíte completa em banco de teste próprio (`fomito_e3_teste`): **282 de 282** (eram 237; 45 novos em 5 arquivos).

### Pontos para o dono decidir

1. **Palavra-chave no "Acrescentar item".** O caixa acrescenta itens em qualquer mesa aberta **sem** a palavra-chave da comanda aberta pelo cliente (o garçom e o atendente precisam dela para lançar). A ideia é que o cliente está no caixa pedindo. Confirmar, ou exigir a palavra também aqui. **Dono confirmou em 06/12: fica como está.**
2. **Cliente informado sem cadastro.** Na venda direta, com um celular que não tem cadastro, o nome é o que a tela mandar (ou "Consumidor final") e **nenhum cadastro é criado**; o pedido fica ligado ao celular. Confirmar, ou criar o cadastro na hora.
3. **Convênio na Frente de caixa.** Desfazer uma venda no convênio é pela página Convênios ("retirar do convênio"), como os outros pedidos; ali o **estoque não volta** (comportamento atual de `estornarConvenio`). **Dono decidiu em 06/12: o estoque volta quando o pedido for da Frente de caixa.** ✅ Feito no lote 8.
4. **Correção de valor e o relatório de descontos.** Corrigir o valor de uma parte (administrador) muda o valor pago do pedido, mas o lançamento corrigido não leva o `ajuste`: o total de "Descontos e acréscimos" do caixa não conta essa diferença. É o comportamento de antes para entrega e retirada.
5. **Item servido pelo caixa e tirado depois.** A rodada do caixa já nasce servida: se o item for tirado da conta, o estoque não volta (regra de sempre para rodada servida).

### Riscos

- **Produção, cozinha ligada em todos:** com "Vai para a cozinha" ligado em todos os produtos (decisão do dono), a venda direta só funciona depois que o dono desmarcar as bebidas (atalho por categoria).
- **Índice novo** `pedidos_frente_chave` (parcial, só pedidos com a chave): na publicação ele é criado vazio, mas trava `pedidos` por um instante. Publicar fora do pico.
- **`pagoCom: 'misto'` em pedido** é novo (antes só a comanda tinha). As telas de pedido (cartão, detalhe, cupom, histórico do cliente) ainda não sabem mostrar "misto" nem a lista de `pagamentos[]`: entra nos lotes 6 e 7.
- **Telas antigas em cache:** protegidas pelo servidor (cardápio do cliente filtrado, 409 no item "Somente na loja", aviso "em recebimento" conferido no servidor; o `esperado` é opcional).
- O aviso "em recebimento" depende do relógio do servidor (2 minutos). Duas instâncias do servidor com relógios diferentes podem encurtar ou alongar o aviso; o dinheiro continua protegido pelas travas e pelo `esperado`.

### O que fica para a tela (lotes 6 e 7)

- `public/painel/frente.js` (novo) e `.frente-*` em `painel.css`: topo com o caixa do operador, abas **Nova venda** e **Contas para receber (N)**; busca com sugestões (itens com cozinha, escolha ou esgotados desativados, com o motivo); lista com − / +; cliente opcional; desconto ou acréscimo só com `Fomito.ajusteValor.permitido()`; gerar a `chave` (`crypto.randomUUID()`) **uma vez por venda** e reenviar a mesma se a rede falhar.
- `janelaReceber`: várias formas, "Falta receber", troco, caixa por forma; manda `pagamentos[]` e `esperado`.
- Contas para receber: mesas (com "pediu a conta" primeiro) e retiradas não pagas; detalhe; **reservar ao abrir, renovar a cada ~60 s e liberar ao fechar** (`/frente/reservar`, `/frente/liberar`); "Assumir" para o administrador; "Acrescentar item" (`/frente/acrescentar`).
- Retirada: em preparo → `/pedidos/:num/pagar` (uma forma, com `esperado`); pronta → `/pedidos/:num/avancar` `{ de: 'pronto', pagamentos, esperado }`.
- Pedidos › Concluídos: etiqueta **"Frente de caixa"** (`p.origem === 'frente'`); "misto" e a lista de `pagamentos[]` no cartão, no detalhe, no cupom e no histórico do cliente.
- "Imprimir comprovante?" a cada venda (seção 13), reimprimir pelo pedido.
- Sai `janelaVendaRapida`; a rota antiga fica para o histórico e para o dia aberto na publicação.
- O garçom manda `esperado` ao fechar a conta (hoje ele não manda; o servidor aceita sem).
- Revisão independente (mexe em dinheiro) e roteiro de conferência no navegador (lote 8).

### Tela · lotes 6 e 7 (Nova venda, janela de receber e Contas para receber) ✅ (local, branch `etapa3`; 298/298 em 06/12; aguardando a conferência no navegador)

Base: mockups aprovados (FrenteCaixa, FrenteContas, FrenteReceber), no visual do painel atual, sem descrição de página (telas limpas), cabendo em notebook de 14" a partir de 1280 px com o menu aberto. Decisões do dono incluídas nesta rodada: **"Cadastrar este cliente?"** depois da venda de um celular sem cadastro; **acrescentar item sem a palavra-chave** da comanda aberta pelo QR, com "Lançado pelo caixa (Nome)"; e, da revisão do servidor, **`esperado` em todas as cobranças** e as regras da chave da venda.

**`public/painel/frente.js` (novo, carregado antes do `painel.js`)**
- **Topo** (`renderFrente`, linha 91): o caixa do operador ("Caixa Balcão · aberto por Diego às 07:30", pela regra de `Fomito.caixasReceber`; sem caixa aberto, o atalho para Caixas), **Nova movimentação** (a janela do `financeiro.js`) e **Lançar pedido** (a janela de pedido, já em Retirada, para itens com cozinha). Abas **Nova venda** e **Contas para receber (N)**; o número anda sozinho.
- **Busca no cardápio com sugestões** (`frBuscarCardapio`, linha 141): a mesma lógica do `selecao.js` (palavras, sem acento, `Fomito.paraBusca`); uma linha por tamanho; itens "Somente na loja" aparecem. Vão para a cozinha, têm escolha incluída ou estão esgotados: aparecem desativados, com o motivo ("Lance pelo pedido para ir à cozinha"). Setas andam pelos itens que podem ser escolhidos, Enter adiciona o destacado, Esc limpa.
- **Lista**: quantidade − / + (1 a 99), remover, unitário e total; se um item mudar no cardápio com a venda aberta (passou a ir para a cozinha, esgotou), a linha avisa e o "Receber" fica desativado.
- **Cliente opcional** (`frBuscarClientes`, linha 153): por nome ou celular na lista de clientes; etiqueta do convênio; em branco, "Consumidor final". Celular completo sem cadastro: "Usar o celular … sem cadastro", com o campo do nome (opcional).
- **Desconto ou acréscimo** (`frCalcAjuste`, linha 368): só com `Fomito.ajusteValor.permitido()` (hoje, o administrador); R$ ou %, motivo obrigatório; vai como `{ cobrado, motivo }`.
- **Receber a venda** (`frReceberVenda`, linha 483; `frEnviarVenda`, linha 449): um `POST /frente/vender` só, com `pagamentos[]`, `ajuste`, **`esperado`** (o total dos itens que a tela mostrava) e a **chave da venda**:
  - a chave é gerada uma vez por venda e nunca é reaproveitada depois de dar certo;
  - **sem resposta** (rede): a venda fica travada (`frVendaTravada`, linha 359), com o aviso no resumo e o botão "Confirmar a venda", que reenvia **exatamente o mesmo corpo com a mesma chave** (o servidor devolve a venda se ela já foi gravada; aviso "Esta venda já estava registrada como #N");
  - o servidor **respondeu** que não gravou (erro com código): a chave é descartada e a próxima tentativa gera outra;
  - "Limpar" com a venda travada pede confirmação (conferir em Pedidos › Concluídos antes).
- **Concluída** (`frVendaConcluida`, linha 464): o comprovante sai pelo cupom de sempre (`alertas.imprimirCupom`) se "Imprimir comprovante" estiver marcado (vem marcado, decisão do dono); aviso com o número e o troco; a venda é limpa. Se o cliente era um celular sem cadastro com nome, aparece **"Cadastrar este cliente?"** (nome e celular; Cadastrar / Agora não). Cadastrar abre o **Novo cliente** de Clientes já preenchido (mesma rota `POST /clientes/novo`, com a senha e a mensagem no WhatsApp). A pergunta vem depois da venda e do comprovante: não segura nada.
- **`janelaReceber`** (linha 546): formas acumuladas, cada uma com o seu caixa (`Fomito.caixasReceber`); "Falta receber"; no dinheiro, o valor recebido e o troco (com Valor exato e notas); "Adicionar R$ X e continuar" até cobrir o total; Remover uma parte. O envio é **um só**, no fim; se o servidor recusar, a janela continua aberta com as partes. Convênio: na venda, só com o cliente conveniado e sem desconto (forma única); na mesa, escolhendo o conveniado. Retirada em preparo: uma forma só.
- **Contas para receber** (`frContas`, linha 766): mesas abertas ("Pediu a conta" primeiro, com destaque) e retiradas não pagas (novo, preparo, pronto; sem convênio; entrega não entra). Quem está recebendo outra conta aparece como "Em recebimento · Ana".
  - **Abrir uma conta** reserva (`/frente/reservar`, `frAbrirConta` linha 920 e `frReservar` linha 928), renova a cada 60 s e libera ao fechar, trocar de conta, trocar de aba, sair da página (`sairDaFrente`, linha 977, chamada pelo `abrirSecao`) e ao fechar a aba (`pagehide`, linha 1096, com `keepalive`). 409 de outra pessoa: "Em recebimento no caixa por Ana."; o administrador tem **Assumir**.
  - Detalhe: itens da comanda e, à parte, "Lançado pelo caixa (Nome)"; **Acrescentar item** (`frAcrescentar`, linha 984; só itens sem cozinha, a mesma busca; `/frente/acrescentar`, sem a palavra-chave, decisão do dono); desconto conforme a permissão (a retirada que já tem desconto no pedido mostra esse desconto e não abre outro).
  - **Receber** (`frReceberConta`, linha 998), sempre com `esperado`: mesa → `/comandas/:mesa/fechar`; retirada em preparo (ou nova) → `/pedidos/:num/pagar` (uma forma); retirada pronta → `/pedidos/:num/avancar` com `pagamentos[]`. 409 ("A conta mudou", "está sendo recebida") ou 404: a janela fecha, o detalhe recarrega e o aviso aparece. Retirada recebida pode imprimir o comprovante.
- **Mesa pediu a conta** (`frAvisarContaPedida`, linha 1057): em qualquer página do painel, aviso "Mesa 07 pediu a conta" e o som do painel (`alertas.tocarAlerta`, só com o som ligado).

**Outros arquivos**
- `public/painel/caixa.js`: saíram `janelaVendaRapida`, as sugestões da venda rápida e o `renderFrente` provisório (e os dois cliques deles). Ficam o desfazer da venda rápida antiga e da venda da frente em Movimentações. Página de um dia (Histórico de fechamentos): "Frente de caixa", "vendido por" e "Dinheiro + Pix" (linhas 447-451).
- `public/painel/painel.js`: selo **"Frente de caixa"** no cartão (`TIPOS_PEDIDO.frente`, `seloDoPedido`); cartão de Concluídos com "Vendido às 14:05, por Ana · misto (dinheiro R$ 20,00 · Pix R$ 15,00)" e a retirada em várias formas (`situacaoEntrega`); `abrirSecao` chama `sairDaFrente`.
- `public/painel/pedido.js`: no detalhe, "Frente de caixa" no lugar de "Retirada", o andamento "Venda na Frente de caixa por Ana" e o bloco do pagamento com cada forma, recebido e troco (`blocoFormasPagas`).
- `public/compartilhado/js/pedidos.js`: `formasPagas(p)` e `textoFormas(p)` (a lista de `pagamentos[]` ou a forma única; "misto").
- `public/compartilhado/js/alertas.js`: o cupom da venda da frente diz "FRENTE DE CAIXA" no topo e, para quem pagou na hora em uma ou mais formas, mostra desconto, **PAGO** e cada forma (no dinheiro, recebido e troco). Convênio continua com "NAO COBRAR".
- `public/painel/clientes.js`: histórico do cliente com "Frente de caixa" e a forma ("Misto: Dinheiro + Pix"); `janelaNovoCliente({ nome, telefone })` aceita os dados já preenchidos.
- `public/painel/comandas.js` e `public/compartilhado/js/comandas.js`: "Lançado pelo caixa (Nome)"; a rodada do caixa não toca o aviso "Novo pedido de mesa"; `Fomito.comandas.fechar` passa o `esperado`.
- `public/garcom/garcom.js`: o garçom passa a mandar `esperado` ao fechar a conta e mostra "Lançado pelo caixa (Nome)".
- `public/painel/painel.css`: bloco `.frente-*` (no lugar de `.frente-opcoes`, `.rapida-*` e `.sugestoes-rapida`). Lista + resumo de 360 px a partir de 1100 px; abaixo disso, o resumo desce.

**Servidor (mínimo, só leitura):** `src/rotas.js:357-359`, o histórico do cliente devolve também `origem` e `formas` (para mostrar "Frente de caixa" e "misto"). Nada de dinheiro mudou no servidor. A venda já manda `esperado`; o servidor ainda não o confere (vem no lote da revisão).

**Verificação:** `node --check` sem erro em todos os JS alterados; suíte completa (`fomito_e3_teste`): **298 de 298**.

**Pontos de atenção**
- A conta de mesa paga pela Frente de caixa não tem comprovante (o cupom de hoje é só da cozinha, por rodada).
- O aviso "pediu a conta" aparece em qualquer página do painel; o som segue o botão de som do topo.

### Roteiro de conferência no navegador (Frente de caixa)

Antes: caixa de hoje aberto; em Cardápio, desmarque "Vai para a cozinha" das bebidas (atalho da categoria). Janela de 1280 px de largura, menu aberto.

1. **Venda em dinheiro com troco:** digite "agu", veja as sugestões, use as setas e Enter. Some + e −. Receber → Dinheiro, "Valor recebido" R$ 50,00: o troco aparece. Concluir venda: o comprovante sai (marcado), aparece "Venda #N registrada · troco R$ X", a venda fica limpa. Em Pedidos › Concluídos, o cartão tem o selo **Frente de caixa** e "Vendido às …, por …".
2. **Venda em duas formas:** Receber → Pix, troque o valor para uma parte → "Adicionar R$ … e continuar"; aparece "Falta receber". Dinheiro no resto → Concluir. O cartão mostra "misto (pix … · dinheiro …)"; o detalhe e o cupom listam as duas formas.
3. **Item de cozinha bloqueado:** busque um lanche: aparece desativado com "Lance pelo pedido para ir à cozinha"; Enter e clique não adicionam.
4. **Cliente e convênio:** busque um cliente pelo nome e depois pelo celular; o convênio aparece como etiqueta. Com cliente conveniado e sem desconto, o Convênio fica ativo na janela e leva a venda inteira; sem cliente, fica desativado com o motivo. Digite um celular sem cadastro, use "Usar o celular", informe o nome e conclua: aparece "Cadastrar este cliente?"; Cadastrar abre o Novo cliente preenchido; Agora não deixa só na venda.
5. **Desconto como administrador:** R$ e %, motivo obrigatório (sem motivo, o Receber fica desativado com a mensagem). Como atendente, o bloco não aparece.
6. **Comprovante:** desmarque "Imprimir comprovante" numa venda: não imprime. Reimprima pelo cartão do pedido.
7. **Desfazer em Movimentações:** abra o lançamento da venda e use "Desfazer venda"; o pedido fica cancelado e o valor sai do caixa.
8. **Conta de mesa com acrescentar item:** abra Contas para receber; a mesa que pediu a conta vem primeiro, com som (som ligado). Abra a mesa, acrescente uma água: aparece em "Lançado pelo caixa (Seu nome)" e o total muda. Receber → fechar a conta.
9. **Duas abas na mesma conta:** abra a mesma mesa em outra aba (outro usuário): aparece "Em recebimento no caixa por …"; como administrador, Assumir. Feche a conta na primeira aba e veja a segunda avisar.
10. **Retirada em duas formas:** lance um pedido de retirada, marque pronto, receba em Contas para receber em Pix + dinheiro; o pedido vai para Concluídos com "misto". Uma retirada em preparo recebe em uma forma só (fica paga e continua no quadro).
11. **"A conta mudou":** com a janela de receber aberta, acrescente um item pelo garçom: ao concluir, aparece "A conta mudou…" e o detalhe recarrega.
12. **Garçom vendo "Em recebimento":** com a mesa aberta na Frente de caixa, o celular do garçom mostra "Em recebimento no caixa (Nome)" e não deixa fechar; ao fechar o detalhe (ou trocar de página), libera. A rodada do caixa aparece como "Lançado pelo caixa (Nome)".
13. **Sem internet:** desligue a rede e conclua uma venda: aparece "Sem resposta do servidor…", a venda fica travada com "Confirmar a venda". Volte a rede e confirme: a venda é registrada uma vez só.
14. **1280 px:** nas duas abas e na janela de receber, nada rola para o lado; abaixo de 1100 px o resumo desce para baixo da lista.

### Revisão independente do servidor ✅ (06/12; lote 8: correções e devolução de venda de outro dia; 317/317)

O revisor conferiu o servidor dos lotes 1 a 5 com testes próprios (`rev3-achados`), que viraram `test/etapa3-revisao-servidor.test.js`. O que foi feito:

**Defeitos comprovados**

1. **[Dinheiro] Desconto sobre total velho.** Um "outro valor" fixo, mandado sem o total que a tela mostrava, virava um desconto maior em silêncio (R$ 1 combinado virou R$ 41 depois de acrescentarem itens). Agora (`conferirTotal`, `src/servicos.js:1589`):
   - com desconto ou acréscimo, o `esperado` é **obrigatório**: sem ele, **400 "Confira o total antes de dar desconto."**; diferente do total de agora, **409 "A conta mudou…"**. Vale em `fecharComanda` (`servicos.js:1516`), `pagarPedido` (`801`), `avancarPedido` (`850` e `855`) e também na venda da Frente de caixa (`1783`);
   - em `pagarPedido` e `avancarPedido`, **Pix e cartão** (uma forma) e as **várias formas** também exigem o `esperado` (o valor passado na maquininha foi o da tela). Sem ele: **400 "A tela está desatualizada: o total da conta não foi enviado. Atualize a página e tente novamente."**, e nada é gravado. Dinheiro sem desconto continua sem o `esperado` (o valor recebido já cobre o total), e a mesa sem desconto também (o total é conferido pelos pagamentos);
   - **clientes antigos:** a Frente de caixa e o garçom já mandavam o `esperado`. O painel passou a mandar no botão "Pagamento" (`public/painel/painel.js:933`) e no "Confirmar retirada" (`painel.js:1040`). Um painel antigo **em cache**, no Pix ou no cartão, recebe o 400 pedindo para atualizar a página (nada é cobrado em dobro nem perdido). O motoboy (`concluirEntrega`) não usa essas rotas e não muda;
   - a ordem das conferências ficou: permissão e motivo do desconto (403/400) → pagamento → total.
2. **Mesma chave com conteúdo diferente.** A venda guarda `dados.frenteHash` (itens com quantidade e tamanho, formas e valores, ajuste e telefone; `hashDaVenda`, `servicos.js:1696`; gravado na linha 1819). Mesma chave com outro conteúdo: **409 "Esta venda já foi registrada (#N) com outros itens ou valores."**; venda já desfeita: **409**, e não mais "repetida" (`vendaPelaChave`, `servicos.js:1712`). O reenvio igual continua devolvendo a venda gravada.
3. **Índice não usado.** A consulta da chave repete o predicado do índice parcial: `WHERE dados ? 'frenteChave' AND dados->>'frenteChave' = $1` (`servicos.js:1713`); o teste confere o plano com `pedidos_frente_chave`.
4. **Avaliações.** A taxa de resposta não conta mais a venda da frente (`src/avaliacoes.js:178`).

**Provável**

5. **Deadlock em `estornarConvenio`.** Travava o pedido antes do turno; agora o turno primeiro (`servicos.js:2442`), como todo o resto.

**Sugestões feitas**

- Escolha incluída bloqueada por `p.escolha?.cat`, mesmo quando as opções esgotaram, na venda (`servicos.js:1777`) e no acrescentar (`1674`).
- Extrato do convênio: "Frente de caixa #N" quando a compra foi na frente (`servicos.js:2281`).
- "Os mais pedidos" do cliente sem os itens "Somente na loja" (`src/estado.js:285`).
- A2 (parte de menos de 1 centavo) já era recusada (400, "Informe o valor do pagamento"): virou teste.

**Decisões do dono (06/12, PLANO seção 16)**

- **Venda da Frente de caixa de um dia já fechado: "igual ao pedido pago".** `desfazerVendaFrente` (`servicos.js:1941`) desfaz os próprios lançamentos quando o dia da venda está aberto e, com o dia já fechado, **devolve hoje**:
  - **uma saída por forma** (`devolverVendaHoje`, `servicos.js:1900`), porque cada forma só pode sair de um caixa que guarda aquela forma (a gaveta não guarda Pix, o banco não guarda dinheiro). A tela tem um "Devolver de" por forma (`caixas: { dinheiro: id, pix: id, … }`); a mesma escolha para todas não seria segura. Cada saída tem o seu caixa conferido e o seu saldo;
  - o valor de cada forma vem dos **lançamentos ativos** da venda (`pagoDaVendaFrente`, `1876`): uma correção feita no dia da venda vale (ex.: Pix corrigido para crédito devolve no crédito);
  - mesmo mecanismo do pedido pago: `saidaDeDevolucao` (`servicos.js:1076`), extraída de `devolverHoje` sem mudar as mensagens do pedido; caixa escolhido (ou o padrão de `caixasParaDevolver`, com a troca explicada), conferido (existe, aberto, guarda a forma, a pessoa pode usar, tem saldo); saída de origem e categoria "estorno" no dia de hoje; **chave por forma** `frente:N:devolucao:<forma>`; tudo na mesma transação, com o turno travado primeiro (uma forma recusada desfaz a outra);
  - o **atendente** só usa os caixas liberados para ele (escolher outro: 403; nenhum possível: "Peça ao administrador para desfazer a venda");
  - o caixa e o fechamento do dia da venda **não mudam**; o estoque volta; o pedido fica cancelado com `desfeita.devolucoes` (forma, valor, caixa, lançamento). Para o atendente que não vê o caixa, os caixas saem da tela (`estado.js:35`); para o cliente, só `desfeita.em` (`estado.js:26`);
  - parte da venda no turno aberto e parte não: 409 (não dá para saber com segurança, `partesNoTurnoAberto`, `1863`);
  - rotas: **`GET /frente/:num/desfazer`** (a janela: formas, caixas e saldo por forma; `rotas.js:489`) e **`POST /frente/desfazer`** com `caixas` (`rotas.js:490`). Convênio continua pela página Convênios.
  - Tela: em Movimentações, o lançamento de uma venda da frente de um dia já fechado mostra **"Desfazer venda (devolver hoje)"** (`public/painel/caixa.js:943`); no detalhe do pedido, **"Desfazer venda"** (`public/painel/pedido.js:36` e `136`), também no detalhe aberto pelo Histórico de fechamentos. A janela (`janelaDesfazerFrente`, `caixa.js:717`) pede o motivo e, com o dia fechado, o "Devolver de" de cada forma. O detalhe da venda desfeita mostra quem desfez, o motivo e as devoluções (`pedido.js:157`).
- **Convênio desfeito pela página Convênios:** o estoque volta quando o pedido é da Frente de caixa (`servicos.js:2449`).
- **Palavra-chave no "Acrescentar":** confirmada como está (teste A4).

**Testes**

- `test/etapa3-revisao-servidor.test.js` (19 novos): A1 a A7 do revisor (chave com outro conteúdo e venda desfeita; parte de menos de 1 centavo; desconto com total velho nas três rotas, Pix e cartão sem o total e dinheiro sem desconto; acrescentar sem a palavra-chave; plano com o índice; taxa de resposta; estoque da rodada servida e da venda desfeita), escolha sem opções, extrato "Frente de caixa #N", mais pedidos do cliente e, no dia já fechado: sem caixa aberto; janela com uma devolução por forma, o padrão trocado e a forma corrigida; atendente (403 e "peça ao administrador"); sem saldo, caixa que não guarda a forma e caixa inválido sem mudar nada (nem a forma que já tinha passado); devolução por forma com o fechamento do dia anterior igual e o estoque de volta; duas abas ao mesmo tempo; o que o atendente e o administrador recebem; venda do turno antigo desfeita no turno novo.
- Testes existentes que pagavam no Pix ou no cartão sem o total passaram a mandar o `esperado` (devolucao-bordas, editar-pedido, fase-c-equivalencia, fase-c-p6, juncao-turno-antigo, pago-antes, pedido-dinheiro e os da Etapa 3); `pago-antes` ganhou o 400 do desconto sem o total; `etapa3-frente-venda` troca "reenvio com outro conteúdo devolve a venda" pelo 409; `etapa3-frente-desfazer` deixa o "dia fechado não desfaz" (agora devolve hoje).
- `node --check` sem erro; suíte completa (`fomito_e3_teste`): **317 de 317** (eram 298).

**Roteiro de conferência no navegador (acréscimos)**

1. **Desconto com a conta mudando:** abra a conta de uma mesa na Frente de caixa, dê um desconto como administrador e, antes de concluir, acrescente um item pelo garçom: ao concluir, aparece "A conta mudou…"; o desconto não entra.
2. **Painel › Pedidos:** "Pagamento" no Pix e "Confirmar retirada" no cartão funcionam (o painel atualizado manda o total). Se outra aba antiga (sem atualizar desde a publicação) tentar, aparece "A tela está desatualizada… Atualize a página".
3. **Reenvio:** numa venda que deu "Sem resposta do servidor", troque um item e confirme: aparece "Esta venda já foi registrada (#N) com outros itens ou valores." (comece uma venda nova).
4. **Venda de ontem:** com uma venda da frente de um dia já fechado (Pix + dinheiro), abra o lançamento em Movimentações → "Desfazer venda (devolver hoje)": a janela mostra um "Devolver de" para o dinheiro e outro para o Pix, com o saldo; escolha um caixa sem saldo e veja a recusa; escolha os certos e confirme. Aparecem duas saídas "Estorno da venda #N (Frente de caixa)" hoje; o Histórico de fechamentos do dia da venda não muda; o pedido mostra as devoluções. O mesmo pelo detalhe do pedido.
5. **Atendente na venda de ontem:** no Pix (banco, que não é dele), a janela avisa "Peça ao administrador para desfazer a venda".
6. **Convênio da frente:** retire uma venda da frente do convênio na página Convênios: o estoque volta; no extrato, a compra aparece como "Frente de caixa #N".

### Revisão final independente ✅ (06/12; lote 9: correções; 322/322)

A revisão final da Etapa 3 rodou a suíte (317/317) e um teste próprio (`rev3b-achados`) e **não comprovou defeito de dinheiro**. Os pontos que ela deixou foram corrigidos no lote 9.

**Risco de cobrar duas vezes**
- **6. Chave descartada em erro do servidor.** Antes, qualquer erro com status zerava a chave da venda. Um 502/503/504 do proxy do Render (deploy ou reinício) depois de a venda já estar gravada levaria a uma chave nova e a uma venda em dobro.
  - `public/compartilhado/js/api.js:80-103`: o erro passa a dizer se **o nosso servidor respondeu** (`respondeu`: JSON com `error`). Também há o tempo opcional (`opcoes.tempo`, com AbortController); estourado, vira "sem resposta" (erro sem status). `Fomito.acao` e `Fomito.api` aceitam as opções (linhas 67 e 189).
  - `public/painel/frente.js:456-470` (`frServidorRecusou`, `frEnviarVenda`): a chave só é descartada num **4xx com a mensagem do servidor**. Ficam como "sem resposta" (venda pendente, reenvio idêntico com a mesma chave): 5xx, resposta sem JSON, rede, tempo esgotado e resposta de sucesso sem o número da venda. Só a venda tem chave na tela.
- **7. Enter duas vezes.** Depois de "Adicionar e continuar", nenhuma forma fica marcada (`frente.js:713`): o botão diz "Escolha a forma de pagamento" e fica desativado, e o foco vai para a primeira forma. O Enter é ignorado por 400 ms depois de redesenhar a janela, tanto no campo quanto num botão focado (`frente.js:651` e `:768`).
- **8. "Já foi pago" no Lançar pedido.**
  - `public/painel/pedido.js:727`: manda o total que a janela mostrava (`pagoAntes.esperado`).
  - `src/servicos.js:671` (`criarPedido`): `conferirTotal(esperado, total, { ajuste, exigir: forma !== 'dinheiro' })`.
    - Pix e cartão sem o total: 400 "A tela está desatualizada…".
    - Desconto sem o total: 400 "Confira o total antes de dar desconto.".
    - Total diferente: 409 "A conta mudou…".
    - Dinheiro sem o total continua aceito (o valor entregue protege).
  - Os testes antigos de Pix e cartão no "Já foi pago" passaram a mandar o esperado, como a tela: `pago-antes`, `devolucao-bordas`, `devolucao-outro-dia`, `cancelar-pago-outro-dia`, `juncao-turno-antigo` e `editar-pedido`.
  - O caso "desconto e Pix sem o total continuam aceitos" do teste temporário do revisor **agora falha de propósito**: ele registrava a falha que este item corrige.
- **11. Desfazer com o dia fechado e a janela aberta.**
  - A janela manda `hoje: true` quando abriu no caso "mesmo dia" (`public/painel/caixa.js:746`, `public/compartilhado/js/caixa.js:45`).
  - `src/servicos.js:1960`: se o dia fechou nesse meio tempo, responde 409 "O dia da venda já foi fechado. Abra de novo para escolher de onde devolver." e nada é gravado. Reaberta, a janela mostra "Devolver de".

**Função**
- **1. Escolha esgotada:** `frente.js:131` e `:143` usam `p.escolha?.cat`, como o servidor. O item com escolha fica desativado mesmo com as opções esgotadas.
- **9. Janela de receber da conta** (`frente.js:1058`): fecha só em "A conta mudou", "está sendo recebida" e 404. Os outros erros, como o limite do convênio, aparecem dentro da janela, com as partes mantidas.
- **10. Campo do desconto entre 1101 e 1536 px** (`public/painel/painel.css:1686-1689`): a linha quebra (`flex-wrap`), e o valor, com no mínimo 120 px, desce para uma linha própria quando não cabe ao lado dos botões.

**Texto**
- **2.** Convênio: sem "Valor já registrado no caixa." (`pedido.js:161`).
- **3.** Devolução de outro dia: "no caixa de 07/12 às 19:40", com a data de `d.dia` e a hora em que a venda foi desfeita (`diaDaDevolucao`, `pedido.js:149`).
- **4.** Espaço faltando em `comandas.js:192`.
- **5.** Espaço faltando em `clientes.js:295`. Os dois espaços tinham sido perdidos numa edição do lote 6, junto com `pedido.js:102` (`? \``), também corrigido.

**Sugestões feitas**
- A reserva é renovada a cada **40 s** (`frente.js:22`).
- `frente.recebida` é limpa no erro do envio e depois de usada (`frente.js:1051`, `:1073`, `:1119`).
- O 409 do reservar só vira "outra pessoa está recebendo" pela mensagem (`FR_SENDO_RECEBIDA`, `frente.js:969`). Os outros 409, como "pedido já pago", aparecem como erro, com "Tentar novamente".
- O reenvio da venda pendente não passa pela conferência de turno da tela (`frente.js:494`).
- **Tempo de 25 s** nos envios da Frente de caixa: venda, acrescentar, fechar mesa, pagar e avançar retirada (`FR_TEMPO_MS`, `frente.js:23`). A reserva e a liberação têm o mesmo tempo (`frPost`, `frente.js:59`).
- `pageshow` com `persisted`: a conta aberta é reservada de novo (`frente.js:1129`).
- **Garçom antigo com desconto e sem `esperado`:** 400 "A tela está desatualizada. Atualize a página." (`src/servicos.js:1592-1597`, `telaAntiga` em `fecharComanda`, linha 1519). O teste A3 do lote 8 passou a esperar essa mensagem.
- "entregue por undefined": a retirada concluída mostra "Pedido #N retirado, entregue por Ana" (`comandas.js:469`).
- **Decisão do dono: a Frente de caixa é um tipo próprio.**
  - Filtro Tipo de Pedidos: opção "Frente de caixa" (`painel.js:619`, `:681`).
  - Visão geral: canal "Frente de caixa", fora da Retirada (`src/estado.js:176` e `:233-242`; `painel.js:423`; `.divisao-canal` com 4 colunas, `painel.css:117`).

**Testes**
- `test/etapa3-revisao-final.test.js` (novo, 4 cenários):
  - item 11: 409 e nada gravado; reaberta, devolve hoje;
  - item 8: Pix e cartão sem o total, desconto sem o total, total errado (Pix e dinheiro), sem gravar nada; depois Pix, desconto e dinheiro aceitos;
  - garçom antigo;
  - canal "Frente de caixa" na Visão geral.
- `node --check` sem erro nos arquivos alterados.
- Suíte completa (`fomito_e3_teste`): **322 de 322**. Eram 317; +5 linhas no resumo do `node --test`: 4 cenários e o teste que os agrupa.

**Roteiro (acréscimos)**
1. Na janela de receber, registre uma parte com "Adicionar e continuar" e aperte Enter de novo: nada é concluído. O botão pede a forma; escolha Pix e conclua.
2. Lançar pedido › "Já foi pago" em Pix: o pedido entra pago. Com a janela aberta, mude o preço do item no Cardápio (outra aba) e confirme: aparece "A conta mudou".
3. Movimentações › "Desfazer venda" de uma venda de hoje: deixe a janela aberta, feche o caixa em outra aba e confirme. Aparece "O dia da venda já foi fechado. Abra de novo…"; reaberta, a janela mostra "Devolver de".
4. Pedidos › filtro Tipo › "Frente de caixa": só as vendas da frente. A Visão geral mostra a coluna "Frente de caixa".
5. Notebook de 1366 px: no resumo da venda, o campo do valor do desconto fica numa linha própria, com largura confortável.
6. Venda com a rede caindo no meio (ou o servidor reiniciando): aparece "Sem resposta do servidor…" e "Confirmar a venda" reenvia a mesma. Nunca aparece uma venda em dobro.

### Lote 10 · Bebidas sem cozinha na mesa, "Mandar para o caixa" e comprovante da mesa ✅ (06/12; decisões do dono; 329/329)

**1. Item sem "Vai para a cozinha" na mesa já sai pronto**
- **Forma escolhida: dividir a rodada em duas** (`lancarNaComanda`, `src/servicos.js:1249-1262` e `:1304`). Vale para o garçom, o QR da mesa e o painel.
  - A parte **com** cozinha segue como hoje: Novos › Iniciar › Marcar pronto, com a notinha da cozinha.
  - A parte **sem** cozinha vira uma rodada própria, já `pronto`, com `prontoEm` e `semCozinha: true`. Ela não entra na fila nem na notinha da cozinha (só sai notinha no Iniciar) e aparece para o garçom em **Prontos para servir**, com "Marcar como servido".
  - Por que dividir e não marcar item por item: status, aviso, impressão, servir, tirar item e cancelar já funcionam **por rodada** em todas as telas (painel, garçom, QR). Marcar por item mudaria todas elas e o servidor.
  - As duas partes guardam quem lançou. No QR, as duas guardam também o nome e o celular de quem pediu. O WhatsApp de "pedido recebido" sai uma vez.
- **Estoque:** a parte sem cozinha não passa pelo Iniciar (onde a baixa acontece hoje); por isso sai **na hora**, com a baixa automática, como no "Acrescentar item" do caixa. A parte com cozinha continua baixando no Iniciar. Tirar o item depois segue a regra de sempre da rodada pronta (o estoque volta). Testado com `ESTOQUE=1`.
- **Avisos:**
  - O garçom recebe "Mesa 05: pronto para servir", com som e vibração, também para a parte que já nasce pronta. Antes, uma mesa **nova** não avisava nada; agora avisa a parte pronta (`garcom.js:822`). O toast "pediu mais itens" não aparece na mesa nova.
  - O painel não toca "Novo pedido de mesa" para a parte sem cozinha (`painel/comandas.js:458`). No quadro de Pedidos, ela fica em "Pronto", aguardando o garçom.
- **Entrega e retirada:** continuam passando pela cozinha. Quando **todos** os itens são sem cozinha (ex.: só bebidas), o pedido **continua nascendo em Novos**. A loja aceita como sempre, com o caixa de hoje, e pode recusar. O botão vira **"Aceitar e marcar pronto"** e o aceite leva o pedido direto para **Pronto** (`pedidoSemCozinha`, `servicos.js:812` e `:840`; `painel.js:523` e `:530`).
  - Na entrega, os motoboys veem o pedido pronto, e o cliente recebe o "em preparo" de sempre (`servicos.js:886`). Na retirada, o cliente recebe "pronto para retirar".
  - Não fiz o pedido nascer pronto direto (sem o aceite) para não pular a loja: um pedido do cardápio online chegaria pronto sem ninguém ter visto, sem o caixa conferido e sem a baixa do estoque no aceite.

**2. "Mandar para o caixa" no app do garçom**
- Na mesa, o botão **Mandar para o caixa** (`garcom.js:249`, `blocoMandarCaixa` `:494`) marca "pediu a conta" pela rota de sempre (`/comandas/conta`).
  - O servidor guarda quem mandou: `contaPedidaPor: { tipo: 'garcom', quem }` (`pedirConta`, `servicos.js:1506-1511`; rota `rotas.js:448-454`). O cliente pelo QR fica com `tipo: 'cliente'`.
- **O que o garçom vê:** "Enviado ao caixa às 21:40 por Leo", com **Desfazer** (desfazer tira o pedido de conta). O aviso do topo "O cliente pediu a conta pelo celular" aparece só quando foi o cliente. Quem mandou não recebe o próprio aviso; os outros garçons recebem "Enviada ao caixa por Leo" (`garcom.js:834`).
- **Na Frente de caixa:** a mesa sobe para o topo de **Contas para receber**, destacada, com "Enviada ao caixa há 2 min por Leo" (`frente.js:835`), e toca o aviso e o som de "pediu a conta" em qualquer página do painel (o mesmo do lote 7).

**3. Comprovante da conta da mesa**
- Ao receber uma mesa em Contas para receber, a janela tem **Imprimir comprovante**, já marcado, como na venda (`frente.js:1040`).
- O comprovante (`alertas.textoCupomConta`, `alertas.js:257`; `imprimirConta` `:316`) usa a comanda fechada. Mostra a mesa e o número da comanda, a data, o cliente, os itens de todas as rodadas agrupados (iguais somam a quantidade; com adicionais e observação de cada um), o subtotal, o desconto ou acréscimo, o **TOTAL** pago, as formas e, no dinheiro, o recebido e o troco. O topo e o fim são os do modelo da notinha.

**Testes**
- `test/etapa3-lote10.test.js` (novo, com `ESTOQUE=1`):
  - rodada mista dividida, com a bebida baixando na hora e o lanche só no Iniciar;
  - servir a parte pronta; a parte sem cozinha não volta para a cozinha;
  - só sem cozinha (garçom e QR, com o nome nas duas partes);
  - só com cozinha, como antes;
  - retirada só de bebidas fica pronta ao aceitar, e a mista vai para preparo;
  - "Mandar para o caixa", desfazer e cliente;
  - comanda fechada com os campos do comprovante.
- **Achado nos testes:** dois testes guardavam o cardápio na ordem errada no fim: `etapa3-revisao-servidor` (dia fechado) e o novo. O `salvarConfig` grava também o cardápio da memória; rodando depois do `restaurar`, deixava as bebidas sem cozinha no banco de teste para os outros arquivos. Isso não fazia diferença até o aceite "já pronto" deste lote. Agora a limpeza é uma só, na ordem certa. O banco de teste teve a linha da loja recriada com o padrão (só o banco `fomito_e3_teste`).
- `node --check` sem erro. Suíte completa: **329 de 329** (eram 322; mais 7 linhas no resumo).

**Frases dos guias que precisam mudar** (os arquivos estão na `qualidade`; não editei)

`docs/operacao/GUIA-GARCOM.md`:
- 2.3, passo 6 e o parágrafo seguinte: "Toque em **Enviar para a cozinha**." / "Os itens entram no quadro de Pedidos do painel, para a cozinha e o balcão prepararem."
  - Acrescentar: "Itens que não vão para a cozinha (ex.: bebidas) já entram prontos: aparecem em **Prontos para servir** e o celular avisa. Se o pedido tiver lanche e bebida, a bebida vira um pedido à parte, já pronto."
- 2.4, passo 1: "Quando a cozinha marca pronto, o celular avisa…"
  - Acrescentar: "…ou na hora, para os itens que não vão para a cozinha."
- 2.5: trocar "O seu celular não tem botão para avisar o caixa: se o cliente pedir a conta a você, feche a conta na mesa (seção 2.6) ou leve o cliente ao caixa." por:
  - "Se o cliente pedir a conta a você, toque em **Mandar para o caixa**: a mesa aparece no topo de **Contas para receber** do caixa, com aviso e som. Na mesa aparece 'Enviado ao caixa às 21:40'. Toque em **Desfazer** se mandou por engano. Você também pode fechar a conta na mesa (seção 2.6)."
- 2.1 (filtros): a mesa enviada ao caixa também aparece em **Pediram a conta**.

`docs/operacao/GUIA-ATENDENTE-CAIXA.md`:
- 2.2, tabela, linha **Novos**:
  - Acrescentar: "Pedido só com itens que não vão para a cozinha (ex.: só bebidas): o botão é **Aceitar e marcar pronto** e o pedido vai direto para Pronto."
  - Linha **Pronto / em rota**: as bebidas das mesas aparecem aqui já prontas, aguardando o garçom.
- Contas para receber: trocar "Comprovante: sai na retirada. A conta da mesa não imprime comprovante." por:
  - "**Imprimir comprovante** vem marcado também na conta da mesa: sai com a mesa, os itens, o total, as formas, o recebido e o troco."
- "Mesa que pediu a conta": trocar "Quando um cliente toca em 'Pedir a conta' pelo QR da mesa, aparece…" por:
  - "Quando o cliente toca em 'Pedir a conta' pelo QR da mesa, ou o garçom toca em **Mandar para o caixa**, aparece…"
  - Acrescentar: "A lista mostra 'Enviada ao caixa por Leo' quando foi o garçom."

**Roteiro de conferência (Lote 10)**
1. Em Cardápio, deixe "Vai para a cozinha" desmarcado nas bebidas.
2. **Garçom, rodada mista:** lance 1 lanche e 2 refrigerantes numa mesa.
   - O garçom vê o refrigerante em **Prontos para servir**, com aviso e som.
   - O lanche aparece em Novos no painel; a notinha da cozinha sai só com o lanche, no Iniciar.
   - Marque o refrigerante como servido.
3. **Só bebida (mesa nova):** o garçom é avisado na hora, e o painel não toca "Novo pedido de mesa".
4. **QR da mesa:** o cliente pede bebida e lanche; a bebida fica pronta para o garçom.
5. **Retirada só de bebidas:** pelo Lançar pedido, o cartão mostra **Aceitar e marcar pronto**, e o pedido vai para Pronto. Com um lanche junto, volta o **Iniciar**.
6. **Mandar para o caixa:**
   - No garçom, toque em **Mandar para o caixa**: aparece "Enviado ao caixa às HH:MM".
   - No painel, aparecem o aviso e o som; em Contas para receber, a mesa vem primeiro, com "Enviada ao caixa … por …".
   - **Desfazer** no garçom tira a mesa do topo.
7. **Comprovante da mesa:** receba uma mesa com desconto (administrador) em dinheiro com troco + Pix, com "Imprimir comprovante" marcado. O comprovante sai com a mesa, os itens somados, o subtotal, o desconto, o total, as duas formas, o recebido e o troco.
8. **Estoque ligado** (Teste, baixa automática): o refrigerante da mesa baixa ao lançar; o lanche, no Iniciar.

### Lote 11 · Correções da revisão dos lotes 9 e 10 ✅ (06/12; 335/335)

A revisão independente dos lotes 9 e 10 não achou defeito de dinheiro nem de estoque. Os pontos de função e de texto foram corrigidos aqui. O "Aceitar e marcar pronto" em entrega e retirada só com bebidas (item 6) ficou como está, à espera da confirmação do dono.

**Função**
1. **Tempo médio de preparo** (`src/estado.js:173`, `:178`, `:184`): a rodada e o pedido `semCozinha` não entram no cálculo. Eles ficam prontos na hora e puxariam a média para zero.
2. **Pedir a conta de novo** (`src/servicos.js:1513-1516`): se a mesa já pediu, ficam a hora e quem pediu primeiro, e a mesa não perde o lugar na fila. Só o Desfazer limpa quem pediu.
3. **Quem mandou não recebe o próprio aviso pelo painel** (`frente.js:1094`). O bloco "Mandar para o caixa" não aparece no garçom embutido no painel (`garcom.js:505`): no painel, a pessoa já está no caixa.
4. **Bebidas pelo QR** (`painel/comandas.js:467-473`): a parte sem cozinha pedida pelo QR toca o som do painel e mostra "Mesa 05 pediu bebidas: pronto para servir".
5. **Aviso repetido ao garçom** (`garcom.js:498-501`, `:837`): as rodadas prontas já avisadas são guardadas pela chave mesa | hora | origem | parte, e não pela posição, que muda quando uma rodada é cancelada. Ao abrir a tela, o que já estava pronto não avisa.
11. **"Já foi pago"** (`servicos.js:672`): a permissão do desconto (`conferirAjuste`) vem antes do total mostrado, e o atendente recebe o 403 certo.

**Texto**
7. **Garçom lançando só bebidas** (`garcom.js:406`, `:476`): o botão vira "Enviar pedido" e a mensagem "Pedido da mesa X registrado: pronto para servir". Com algum item de cozinha, continua "Enviar para a cozinha".
8. **Conta mandada pelo garçom:**
   - a notificação e o toast do garçom dizem "Mesa 07 enviada ao caixa por Leo" (`garcom.js:846`);
   - no painel, o aviso da Frente de caixa (`frente.js:1098`) e o sininho (`painel.js:2178`) dizem o mesmo;
   - o cartão "Aguardando pagamento" mostra "Enviada ao caixa por Leo às HH:MM" (`contaEnviadaPor`, `painel/comandas.js:54`).
9. **Sem cozinha:**
   - a linha do tempo mostra "Aceito · pronto…", sem "em preparo", no detalhe do pedido (`pedido.js:25`) e no da rodada da mesa (`painel/comandas.js:178`);
   - o título do cupom no aceite passa a ser "Pedido aceito" (`painel.js:1207`).
10. **Numeração das rodadas.** Escolhi tratar a parte sem cozinha como **complemento do mesmo pedido**.
    - Se a rodada foi dividida (mesma hora e mesma origem, logo depois da parte da cozinha), as duas partes têm o mesmo número: "1º pedido" e "1º pedido · itens prontos". O seguinte é o "2º". Um pedido só de bebidas conta como um pedido próprio.
    - Assim a cozinha vê 1º, 2º, 3º sem pular número, e o garçom vê o mesmo número das duas partes.
    - Numerar só as rodadas da cozinha deixaria as bebidas sem número para o garçom, ou com números diferentes em cada tela.
    - `Fomito.comandas.ehComplemento`, `numeroPedido` e `rotuloPedido` (`compartilhado/js/comandas.js:153-160`) são usados em:
      - o cartão do quadro, o toast, o detalhe da rodada e o detalhe da comanda fechada (`painel/comandas.js:29`, `:147`, `:189`, `:393`);
      - a notinha da cozinha (`alertas.js:235`);
      - o garçom: Prontos para servir, Tirar da conta, a lista da comanda, Cancelar e a notificação de pronto;
      - a pergunta de cancelar.
12. **Comprovante da conta** (`alertas.js:289-291`): a linha "Subtotal" só aparece com desconto ou acréscimo; sem ajuste, ela repetiria o total. Se o dono renomeou o rótulo TOTAL para "Subtotal", a linha de cima vira "Consumo".

**Testes**
- `test/etapa3-lote11.test.js` (novo).
  - Com banco: tempo médio sem as partes sem cozinha; pedir a conta de novo; 403 do atendente no "Já foi pago".
  - Sem banco: a numeração e o comprovante com o rótulo renomeado.
- Os testes temporários do revisor (`rev3c`) passam: 8 de 8.
- O caso do revisor que regravava a hora no segundo envio era só um registro (`console.log`); agora a hora e quem pediu ficam.
- `node --check` sem erro. Suíte completa: **335 de 335** (eram 329; +6 linhas no resumo).

**Roteiro (acréscimos)**
1. Visão geral com só bebidas vendidas na mesa e na retirada: o tempo médio de preparo não muda (fica sem valor se não houve cozinha).
2. O cliente pede a conta pelo QR e depois o garçom toca em Mandar para o caixa: em Contas para receber, a mesa continua com "Pediu a conta há X min". No garçom, aparece "Conta pedida pelo cliente".
3. A atendente abre a mesa pelo painel (garçom embutido): não aparece "Mandar para o caixa".
4. O cliente pede só bebidas pelo QR: o painel toca o som e mostra "Mesa 05 pediu bebidas: pronto para servir".
5. Uma mesa com 3 pedidos: cancele o 1º. O garçom não recebe de novo o aviso de pronto dos outros.
6. O garçom lança só bebidas: o botão diz "Enviar pedido" e a mensagem "…registrado: pronto para servir".
7. O garçom manda a conta para o caixa: os outros garçons e o painel veem "Mesa 07 enviada ao caixa por Leo". No quadro, o cartão Aguardando pagamento diz "Enviada ao caixa por Leo às HH:MM".
8. Uma retirada só de bebidas aceita: a linha do tempo diz "Aceito · pronto para retirada", e o cupom do aceite tem o título "Pedido aceito".
9. Uma mesa com lanche + refrigerante e depois outro lanche: a cozinha vê "1º pedido" e "2º pedido". O garçom vê "1º pedido · itens prontos" no refrigerante.
10. Em Configurações › Impressora, renomeie TOTAL para "Subtotal" e receba uma mesa com desconto: o comprovante mostra "Consumo", "Desconto" e "Subtotal" (o valor pago), sem duas linhas iguais.

## Menu do usuário ✅ (local, branch `qualidade`; revisão independente feita e corrigida; 253/253 em 05/12; aguardando a conferência no navegador)

Pedido do dono (05/12/2026): "o ícone do usuário na parte superior do sistema não é clicável; deveria ter as opções da conta, alterar senha etc.". Opções escolhidas por ele: **Alterar minha senha**, **Sair de todos os aparelhos**, **atalhos do administrador (Equipe e Configurações)** e **Ajuda e suporte (contato e versão)**. Suporte, por enquanto: WhatsApp do Miguel, (17) 99202-0369, guardado como configuração da loja (não fixo na tela).

### O que mudou, por arquivo

**`src/schema.sql`** (linha 19)
- Coluna nova, não destrutiva: `ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS sessao_versao int NOT NULL DEFAULT 0`. Ela sobe 1 cada vez que a pessoa usa "Sair de todos os aparelhos" e também a cada troca de senha (pela rota própria ou pela Equipe; ver "Revisão independente").

**`src/auth.js`** (linhas 13–24, 57–72)
- **Marca da sessão.** Antes, o cookie levava `v` = os 12 primeiros caracteres do SHA-256 do hash da senha (`marcaDaSenha`): trocou a senha, a marca mudava e todo aparelho com a marca antiga saía. Agora a marca é `marcaDaSessao(u)`:
  - com `sessao_versao = 0`, é **exatamente a mesma marca de antes** (`marcaDaSenha(senha_hash)`). Na publicação, todo mundo está com 0, então **ninguém é deslogado por causa da coluna nova**;
  - com `sessao_versao > 0`, é `marcaDaSenha(senha_hash + "|" + versão)`.
- A marca muda, portanto, quando muda a senha **ou** a versão. `lerSessao` lê `sessao_versao` junto com a senha e compara. O cookie sem marca (de antes da marca da senha) continua aceito e ganha a marca atual, como já era.
- `req.usuario` continua só com `id, nome, usuario, perfil` (sem o hash e sem a versão).

**`src/rotas.js`**
- `POST /api/conta/senha` (linha 83), para qualquer pessoa logada (admin, atendente, garçom e motoboy):
  - mexe sempre na conta de quem está logado (`req.usuario.id`); nada no corpo do pedido escolhe outra pessoa;
  - exige a senha atual correta (bcrypt). Errada: **400** "A senha atual não confere. Confira e tente novamente." (não 401, porque o 401 faz a tela voltar ao Portal);
  - nova com pelo menos 4 caracteres (o mesmo mínimo da Equipe) e diferente da atual;
  - grava com `bcrypt.hash(nova, 10)`, como o resto, e abre a sessão de novo neste aparelho com a marca nova. Os outros aparelhos saem; este continua (igual a quando o administrador troca a própria senha na Equipe);
  - limite de tentativas, como no login: 10 a cada 15 minutos por pessoa (`limiteTrocaSenha`). Depois disso responde 429 "Limite de tentativas atingido…". Como a rota só serve a quem está logado, não há como descobrir por ela se um usuário existe.
- `POST /api/conta/sair-de-todos` (linha 118): `sessao_versao = sessao_versao + 1` e apaga o cookie deste aparelho. Todos os aparelhos saem, inclusive este.
- `GET /api/conta/ajuda` (linha 123): `{ versao, suporte: { nome, whatsapp, link } }`. A versão vem do `package.json` (hoje "1.0.0"). No Render, **só para o administrador**, vai junto o commit curto da publicação (`RENDER_GIT_COMMIT`), ex.: "1.0.0 (340c860)". O link é `https://wa.me/55` + os números do telefone.
- `PUT /api/usuarios/:usuario` (linha 223): ao reabrir a sessão do próprio administrador depois de trocar a senha, lê também `sessao_versao`. Sem isso, quem já tinha usado "Sair de todos" seria deslogado ao trocar a própria senha pela Equipe.

**`src/padrao/config.json`** (linha 123) e **`src/loja.js`** (linha 222)
- Configuração nova da loja: `"suporte": { "nome": "Miguel", "whatsapp": "(17) 99202-0369" }`. Ela entra sozinha nas lojas que já existem (a configuração salva é juntada com o padrão ao ligar).
- `salvarConfig` limpa os dois campos (até 60 e 30 caracteres). Em branco, volta ao padrão.
- Não há campo na tela de Configurações para editar o suporte: para mudar, basta trocar o padrão no `config.json` (vale para todas as lojas que não gravaram outro valor). Se o dono quiser editar pela tela, é um campo a mais em Configurações.
- O contato **não** vai para a configuração pública (`configPublica`): o cliente do cardápio não vê. Só a equipe logada recebe, pela rota `/conta/ajuda`.

**`public/compartilhado/js/conta.js`** (novo, usado pelo painel, pelo garçom e pelo motoboy)
- `ligarMenu(botao, { atalhos })` (linha 131): menu suspenso no botão, com:
  - cabeçalho com as iniciais, o nome, o perfil e o usuário;
  - Alterar minha senha e Sair de todos os aparelhos;
  - os atalhos da tela, quando houver;
  - Ajuda e suporte;
  - Sair (em vermelho).
- Acessibilidade:
  - o botão tem `aria-haspopup="menu"`, `aria-expanded` e `aria-controls`;
  - o menu tem `role="menu"` e os itens têm `role="menuitem"`;
  - ao abrir, o foco vai para o primeiro item; setas, Home e End andam pelos itens;
  - Esc fecha e devolve o foco ao botão. Tab também fecha;
  - tocar fora fecha;
  - a seta para baixo no botão abre o menu.
- O menu é posicionado embaixo do botão, alinhado à direita, igual ao painel de avisos. Funciona com o avatar no cabeçalho (computador) e na barra do topo (celular). Fecha se a largura da janela mudar.
- `alterarSenha` (linha 52): janela com Senha atual, Nova senha e Confirmar nova senha, cada uma com "Mostrar/Ocultar" (`aria-pressed`). Antes de enviar, a tela confere: senha atual em branco, nova com menos de 4 caracteres, confirmação diferente e nova igual à atual. O erro do servidor aparece dentro da janela (`role="alert"`) e a janela continua aberta. Se der certo, fecha e mostra o aviso "Senha alterada. Os outros aparelhos foram desconectados."
- `sairDeTodos` (linha 100): pede confirmação ("Você sairá deste e de todos os outros aparelhos. …"). Confirmado, sai como no botão "Sair" (`sessao.sair`, mesmo destino).
- `ajuda` (linha 110): janela com o contato do suporte, o botão "Falar com o suporte no WhatsApp" (abre `https://wa.me/5517992020369` em nova aba, `rel="noopener"`) e a versão do sistema.

**`public/compartilhado/css/base.css`** (linhas 325–351)
- `.campo-senha` saiu do `painel.css` e veio para cá, para o garçom e o motoboy usarem também. A regra é a mesma, e a Equipe continua igual.
- Estilos novos: `.avatar--botao` (cursor, anel ao passar o mouse e com o menu aberto, contorno de foco), `.conta-menu*` e `.conta-suporte*`.

**Painel** (`public/painel/index.html:73` e `108`; `public/painel/painel.js:2246–2261`)
- O avatar virou `<button>` ("Minha conta: nome"). Para o administrador, o menu tem os atalhos **Equipe** e **Configurações**, que abrem as seções. O atendente não tem esses atalhos.
- O botão **Sair** do menu lateral continua.

**Garçom e motoboy**
- Os dois entram pelo Portal com usuário e senha, e o menu compartilhado já servia sem ajuste. Por isso também ganharam o menu, sem os atalhos do administrador.
- **Garçom** (`public/garcom/index.html:24` e `68`; `garcom.js:740` e `745`): o avatar do topo virou o botão do menu.
- **Motoboy** (`public/motoboy/index.html:26` e `52`; `motoboy.js:500`): não tinha avatar. Entrou um botão "Minha conta" (ícone de pessoa) ao lado do Sair.
- Nos dois, o botão Sair que já existia continua.

**`test/conta.test.js`** (novo, 16 testes com banco: os 8 abaixo e os 8 da revisão independente). Ele confere:
- as rotas pedem login;
- senha atual errada responde 400, nova curta responde 400, nova igual à atual responde 400, e a senha não muda;
- a troca certa: entra com a nova e não com a antiga; o outro aparelho sai, este continua, e o cookie antigo não vale mais;
- "Sair de todos": derruba este e o outro aparelho, a versão vai a 1, o login novo funciona e a troca de senha depois disso mantém o aparelho;
- o atendente não troca a senha de outra pessoa: com a senha do outro, recebe 400; com a própria senha e o outro no corpo, muda só a dele; a sessão do outro continua; o `PUT /usuarios` continua 403 para ele;
- coluna nova: nasce com 0, e o cookie no formato antigo (marca = hash da senha) e o cookie sem marca continuam valendo. Depois de "Sair de todos", o antigo sai;
- Ajuda: Miguel, "(17) 99202-0369", `https://wa.me/5517992020369` e a versão do `package.json`.

**Verificação:**
- `node --check` sem erro em `conta.js`, `painel.js`, `garcom.js`, `motoboy.js`, `rotas.js`, `auth.js` e `loja.js`;
- suíte completa (`node --env-file=.env --test --test-concurrency=1 test/*.test.js`): **253 de 253** (237 de antes e os 16 novos), com `linguagem` passando.

**Publicação:** a coluna é criada sozinha ao ligar o servidor (`schema.sql` roda a cada início). Ela não apaga nem muda nada que já existe, e ninguém sai por causa dela.

### Roteiro de conferência no navegador

1. **Painel, administrador (computador):**
   - clique no avatar do topo à direita. Abre o menu com o seu nome, "Administrador · usuário", Alterar minha senha, Sair de todos os aparelhos, Equipe, Configurações, Ajuda e suporte e Sair;
   - clique fora do menu e ele fecha. Abra de novo e tecle Esc: ele fecha e o foco volta ao avatar;
   - pelo teclado: Tab até o avatar, Enter abre, setas andam pelos itens, Enter escolhe;
   - Equipe e Configurações abrem as seções.
2. **Alterar minha senha:**
   - deixe a senha atual em branco e envie. Aparece "Informe a senha atual.";
   - digite uma nova com 3 caracteres e envie. Aparece o aviso do mínimo de 4;
   - digite uma confirmação diferente da nova. Aparece o aviso de que a confirmação não confere;
   - digite uma senha atual errada. Aparece "A senha atual não confere…", e a janela continua aberta, sem voltar ao Portal;
   - "Mostrar" mostra a senha e o botão passa a dizer "Ocultar";
   - preencha certo. A janela fecha e aparece o aviso "Senha alterada. Os outros aparelhos foram desconectados.";
   - com outro navegador (ou janela anônima) logado com o mesmo usuário antes da troca: em alguns segundos ele volta ao Portal. Este navegador continua no painel;
   - saia e entre com a senha nova; a antiga não entra.
3. **Sair de todos os aparelhos:** aparece a confirmação "Você sairá deste e de todos os outros aparelhos…". Em "Voltar", nada acontece. Ao confirmar, este navegador sai como no botão "Sair", e o outro navegador logado com o mesmo usuário volta ao Portal em alguns segundos. Entre de novo normalmente.
4. **Ajuda e suporte:** a janela mostra "Miguel · (17) 99202-0369", o botão "Falar com o suporte no WhatsApp" (abre `wa.me/5517992020369` em nova aba) e "Versão do sistema: 1.0.0".
5. **Atendente:** o menu não tem Equipe nem Configurações. O resto é igual.
6. **Celular (painel ≤ 1024 px):** o avatar fica na barra do topo. Tocar abre o menu logo embaixo dele, dentro da tela, e tocar fora fecha.
7. **Garçom:** tocar no avatar do topo abre o mesmo menu, sem os atalhos. Alterar a senha e Ajuda funcionam, e o botão Sair ao lado continua.
8. **Motoboy:** o botão "Minha conta" (ícone de pessoa) ao lado do Sair abre o mesmo menu.
9. **Sessões que já existiam:** quem já estava logado antes de atualizar o servidor continua logado depois (a coluna nova começa em 0).

### Revisão independente ✅ (05/12; correções feitas)

A revisão de segurança não achou nada grave. Ela comprovou um defeito (S1) e apontou uma corrida provável (F1). Os cenários do teste temporário do revisor viraram testes do repositório (`test/conta.test.js`).

**Defeitos**

1. **S1. O cookie sem marca sobrevivia a "Sair de todos" e à troca de senha.** Um cookie de antes da marca da senha (sem `v`) era sempre aceito e ainda ganhava um cookie novo, já com a marca atual. Correção sem deslogar ninguém na publicação:
   - `lerSessao` (`auth.js:61`) recusa o cookie sem marca quando `sessao_versao > 0`. Com a versão 0 (todo mundo na publicação), ele continua valendo e ganhando a marca, como antes;
   - toda troca de senha também sobe a versão: `POST /conta/senha` (`rotas.js:98`) e `PUT /usuarios` com senha (`rotas.js:172`). A sessão de quem trocou continua, com a marca nova (`abrirSessao` lê a versão nova; `rotas.js:223` no PUT);
   - testes: antes de qualquer troca, o cookie sem marca vale como hoje. Depois de "Sair de todos", da troca pela rota própria e da troca pelo `PUT /usuarios` (do funcionário e do próprio administrador), ele responde 401 **sem Set-Cookie**.
2. **F1. Uma resposta atrasada apagava o cookie novo.** Com a marca divergente, `lerSessao` mandava apagar o cookie. Se um pedido feito com o cookie velho (por exemplo, a atualização de 3 em 3 segundos) fosse respondido depois da resposta da troca de senha, o navegador perdia o cookie novo. Agora, com a marca velha, a chamada só vale como sem login (`req.usuario = null`, e a rota responde 401 como já fazia), **sem apagar o cookie** (`auth.js:61-67`). O cookie só é apagado quando a pessoa foi removida da equipe (`auth.js:60`), quando o token é inválido ou vencido, e em "Sair"/"Sair de todos". Teste: depois da troca, um pedido com o cookie antigo recebe 401 sem Set-Cookie, e o cookie novo continua valendo.
3. **Volta ao Portal quando a sessão cai com a tela aberta** (`public/compartilhado/js/api.js:125-151`). Ao conferir o `api.js`, apareceu um ponto: o 401 só leva ao Portal se `Fomito.estado.sessao` ainda existir. Só que a atualização de 3 s (`GET /estado`) responde 200 com `sessao: null`, e isso zerava a sessão na tela; depois, nenhum 401 levava ao Portal. Isso já acontecia antes deste lote. Correção: no painel, no garçom e no motoboy, quando a sessão some na atualização, a tela confere de novo 1,5 s depois. Se continuar sem sessão, volta ao Portal. Se a sessão voltou (era a resposta atrasada da corrida F1), segue normal. Assim fica verdadeiro o passo do roteiro "o outro navegador volta ao Portal em alguns segundos".

**Sugestões feitas**

4. **Foco do erro** (`conta.js:94`): `/senha atual/i` no lugar de `/atual/i`. Com "A nova senha precisa ser diferente da atual", o foco não vai mais para "Senha atual".
5. **Tipos e tamanho** (`rotas.js:86-90`): `atual` e `nova` precisam ser texto (`typeof === 'string'`). Número, lista ou objeto dão 400, nunca 500. A nova pode ter no máximo 72 bytes (`Buffer.byteLength`, o limite do bcrypt), com a mensagem "A senha pode ter no máximo 72 caracteres." A senha atual não tem esse limite, para não travar quem já tem uma senha longa. Na tela, os três campos passaram de `maxlength="60"` para `72` (`conta.js:51`).
6. **Força bruta com sessão roubada** (`rotas.js:78-82` e `102-112`): a rota conta, por pessoa, os erros **seguidos** da senha atual. No 5º, a versão das sessões sobe (todas as sessões da pessoa saem), o cookie deste aparelho é apagado e a resposta é **401 "Por segurança, entre novamente."**. A pessoa precisa passar pelo login, que tem limite próprio. Acertar a senha atual zera a conta. O contador fica na memória do servidor, então reiniciar também zera. O limite de 10 tentativas em 15 minutos continua. Na tela, o erro aparece na janela e, 1,2 s depois, o `api.js` leva ao Portal (é um 401 com a sessão ainda na tela).
7. **Commit só para o administrador** (`rotas.js:127`): os demais veem só a versão (ex.: "1.0.0").
8. **Acessibilidade:**
   - `role="none"` no cabeçalho `.conta-menu__topo` (`conta.js:180`);
   - `aria-controls` só existe enquanto o menu está aberto: entra em `abrir` (`conta.js:197`) e sai em `fechar` (`conta.js:158`);
   - o Tab fica preso dentro da janela: `Fomito.prenderFoco` (`utils.js:78-93`) vale em `Fomito.dialogo`/`Fomito.confirmar` (`utils.js:130`, em todas as telas) e na `janela()` do `conta.js` (`conta.js:35`). Tab no último elemento volta ao primeiro, e Shift+Tab faz o caminho inverso. Com uma janela por cima de outra, só a de cima prende o foco.
9. **"Sair de todos" sai como o "Sair"** (`conta.js:109`): chama `Fomito.sessao.sair()`, o mesmo destino do botão Sair.

**Achados que não mudaram nada:** duas trocas ao mesmo tempo da mesma pessoa — só uma vence. A outra recebe 400 (a senha atual já mudou) ou 401 (a sessão dela caiu com a troca da primeira). Ficou como teste. O limite de 10 tentativas vale só para quem tentou: as outras pessoas e o login seguem normais.

**Testes novos (8):**
- S1: depois de "Sair de todos";
- S1: depois da troca pela rota própria;
- S1: depois da troca pelo `PUT /usuarios`;
- F1: o cookie antigo é recusado sem apagar;
- duas trocas ao mesmo tempo;
- 5 erros seguidos e a conta que zera ao acertar;
- tipos e 72 caracteres (72 passam; 73, 37 letras acentuadas e 5000 não);
- commit só para o administrador.

**Verificação:**
- `node --check` sem erro em `auth.js`, `rotas.js`, `loja.js`, `conta.js`, `utils.js`, `api.js`, `painel.js`, `garcom.js`, `motoboy.js` e `test/conta.test.js`;
- suíte completa: **253 de 253**.

**Roteiro (acréscimos):**
1. Na janela "Alterar minha senha", erre a senha atual 5 vezes seguidas: na 5ª aparece "Por segurança, entre novamente." e a tela vai para o Portal. O outro aparelho logado também sai. Entre de novo com a senha de sempre (ela não mudou).
2. Erre a senha atual 4 vezes, acerte uma vez (por exemplo, com a nova igual à atual) e erre de novo: a contagem recomeçou.
3. Na janela, com o foco no último botão, Tab volta ao primeiro campo; Shift+Tab no primeiro vai ao último. O mesmo vale na confirmação de "Sair de todos os aparelhos".
4. Ajuda e suporte: como garçom ou atendente, aparece só a versão; como administrador no Render, aparece a versão com o commit.

## Menu lateral reorganizado e sem a marca Fomito ✅ (local, branch `qualidade`; 253/253 em 05/12; aguardando a conferência no navegador)

**Pedido do dono (05/12/2026):** organizar o menu lateral com as mudanças recentes e remover a marca do Fomito do menu.

**Antes → depois**

| Antes | Depois |
|---|---|
| Logo da loja + selo "Fomito · Plano Pro" | Só o logo da loja (`#logo`) |
| **Operação:** Visão geral, Pedidos, Comandas, grupo **Caixa** que abre e fecha (Frente de caixa · Caixas · Movimentações) | **Visão geral** (primeiro item, sem título) |
| | **Atendimento:** Pedidos, Comandas, Frente de caixa |
| | **Caixa:** Caixas, Movimentações |
| **Gestão:** Relatórios, Cardápio, Estoque, Clientes, Avaliações, Convênios, Equipe, Configurações | **Gestão:** Relatórios, Clientes, Convênios, Avaliações |
| | **Cadastros:** Cardápio, Estoque (só com o estoque ligado), Equipe |
| Rodapé: Ver cardápio do cliente, Sair | Rodapé: **Configurações**, Ver cardápio do cliente, Sair |

**Motivo de cada grupo**
- **Visão geral no topo, sem título:** é a página inicial do administrador. O atendente não a vê, e para ele o primeiro item passa a ser Pedidos, que é a página inicial dele. Assim, para os dois perfis, o primeiro item do menu é a página em que o painel abre.
- **Atendimento:** o que se usa o dia todo para atender o cliente: Pedidos (com o selo de novos), Comandas (mesas) e Frente de caixa (a venda no balcão, Etapa 3). A Frente de caixa ficou só aqui, sem repetir no grupo Caixa: é uma tela de atender, não de conferir dinheiro, e um item duplicado deixaria dois lugares marcados para a mesma página.
- **Caixa:** abrir, fechar e conferir o dinheiro: Caixas (de onde se chega ao Histórico de fechamentos) e Movimentações. Com dois itens só, o grupo que abria e fechava deixou de fazer sentido: agora cada página está a um toque, sem abrir nada antes.
- **Gestão:** acompanhar a loja: Relatórios (só o administrador), Clientes, Convênios e Avaliações.
- **Cadastros:** o que se cadastra uma vez e se ajusta de vez em quando: Cardápio, Estoque (continua só com o estoque ligado, com o ponto de reposição) e Equipe (que ganhará a aba Perfis na Etapa 4).
- **Configurações no rodapé:** é usada poucas vezes (hoje com a aba Caixa; Entrega e Formas de pagamento virão) e o administrador também a encontra no menu do avatar. No rodapé fica junto do que é da loja e da conta (Ver cardápio do cliente, Sair) e não disputa espaço com o trabalho do dia.

**O que mudou no código**
- `public/painel/index.html:24-57`: saiu o bloco `.menu__loja` (símbolo e nome "Fomito" + "Plano Pro"); o menu ganhou os títulos Atendimento, Caixa, Gestão e Cadastros; Frente de caixa, Caixas e Movimentações viraram itens comuns (`.menu__item`, com ícones `loja`, `dinheiro` e `moeda`); Configurações foi para o rodapé (`#menuRodape`). Todos os `data-secao` e ids continuam os mesmos (`badgeNovos`, `pontoEstoque`, `btnSair`, `logo`, `menu`).
- `public/painel/painel.js:80-83`: comentário dos grupos atualizado. O mecanismo do grupo que abre e fecha (`mostrarGrupo`, `tocarGrupo`, `grupoDaSecao`) continua pronto, sem grupo em uso hoje. `MENU_PAI` (`painel.js:86`) não mudou: Histórico de fechamentos continua marcando Caixas, e Configurações › Caixa continua marcando Configurações (agora no rodapé).
- `public/painel/painel.js:130-136`: o clique vale também no rodapé (Configurações).
- `public/painel/painel.js:2272-2277`: título de grupo sem nenhum item visível some (proteção para perfis futuros; hoje, para o atendente, todos os títulos têm itens).
- `public/painel/painel.js:2122`: comentário corrigido (a função preenche a barra do celular com a marca da loja, não a do Fomito).
- `public/painel/painel.css`: saíram as regras `.menu__loja`, `.menu__loja-avatar`, `.menu__fomito` e `.menu__fomito-nome` (e as duas menções em `@media`, `painel.css:431` e `:660`); entrou `painel.css:45` (item do rodapé fica branco ao passar o mouse e quando é a página aberta); dois comentários atualizados (`:12` e `:35`).

**O que não mudou:** perfis e `podeVer` (o atendente vê exatamente as mesmas páginas: Pedidos, Comandas, Frente de caixa, Caixas, Movimentações, Clientes, Convênios, Avaliações, Estoque com o estoque ligado e Equipe); página inicial (admin: Visão geral; atendente: Pedidos); selo de novos pedidos; ponto do estoque; menu do avatar; barra do celular com o símbolo e o nome da loja.

**Onde mais a marca Fomito aparece (não mexido, só para registro):**
- título da aba de cada tela antes de carregar a loja (`<title>Fomito · …` em `painel`, `cliente`, `garcom`, `motoboy`, `portal`); o `config.js:133` troca pelo nome do restaurante;
- tela de carregamento: rodapé "Pedidos com Fomito" (`public/compartilhado/js/api.js:272`) e marca padrão "Fomito" enquanto a loja não carregou (`api.js:218`, `config.js:23`);
- notinha impressa: linha "Pedidos com Fomito" no fim, que o restaurante pode desligar (`public/compartilhado/js/alertas.js:94`, opção `mostrar.fomito`);
- ícone das notificações do navegador (`alertas.js:310`, `img/simbolo.svg`).

**Verificação**
- `node --check public/painel/painel.js` sem erro;
- suíte completa: **253 de 253**.

**Roteiro de conferência**
1. **Como administrador (computador):** o menu abre com o logo da loja e sem o selo "Fomito · Plano Pro". A ordem é: Visão geral; Atendimento (Pedidos, Comandas, Frente de caixa); Caixa (Caixas, Movimentações); Gestão (Relatórios, Clientes, Convênios, Avaliações); Cadastros (Cardápio, Estoque, Equipe); no rodapé, Configurações, Ver cardápio do cliente e Sair. O painel abre em Visão geral, marcada.
2. Toque em cada item: a página certa abre e só ela fica marcada. Em Caixas, abra o Histórico de fechamentos: Caixas continua marcado. Em Configurações, abra a aba Caixa: Configurações (no rodapé) continua marcado.
3. Com um pedido novo, o número aparece ao lado de Pedidos. Com o estoque ligado e um item abaixo do mínimo, o ponto aparece em Estoque; com o estoque desligado (Configurações), Estoque some do menu.
4. **Como atendente:** sem Visão geral, Relatórios, Cardápio e Configurações. O painel abre em Pedidos, o primeiro item. Os títulos Atendimento, Caixa, Gestão e Cadastros aparecem, cada um com os itens do atendente.
5. **No celular (ou janela estreita):** a barra do topo mostra o símbolo e o nome da loja e a página aberta. O ☰ abre a gaveta com o mesmo menu (títulos, itens e rodapé com Configurações), sem a marca Fomito. Tocar em um item, inclusive Configurações, abre a página e fecha a gaveta.

## Cardápio: ordenar itens dentro da categoria ✅ (local, branch `cardapio-ordem`, criada de `etapa3` em `ea82f0b`; 324/324 em 06/12; revisão independente corrigida, 326/326 em 06/12; aguardando a conferência no navegador)

**Decisão do dono (06/12/2026):** criar a opção de ordenar os itens dentro de cada categoria, para aplicar em produção a nova organização em 6 categorias com a ordem aprovada (`PLANO-CAIXA-E-CONFIGURACOES.md`, seção 15, e `PROPOSTA-CATEGORIAS-CARDAPIO.md`): Porções da Casa primeiro dentro de Porções; em Bebidas, refrigerantes e água, sucos, energéticos, cervejas e cervejas zero álcool.

**Como a ordem funciona**
- Não existe campo de ordem: a ordem de um produto é a **posição dele no array `cardapio.produtos`**. Cada tela que lista por categoria filtra esse array e mantém a posição.
- **Antes:** o painel não tinha como mudar essa posição. Ao mudar um produto de categoria (no cadastro do produto ou em "Excluir categoria › Mover os produtos para"), só o campo `cat` mudava: o produto ficava no mesmo lugar do array e, por isso, entrava **no meio** da categoria de destino, conforme a posição antiga. Exemplo: ao mover Promoções para Lanches, o Hambúrguer Caseiro entrava antes dos lanches da Chapa (estava antes no array); ao mover Porções para Porções da Casa, as porções avulsas entravam antes das porções da casa. O resultado dependia da ordem interna, que o dono não vê.
- **Agora:**
  1. Em **Cardápio › Produtos**, com uma categoria escolhida no filtro e sem busca, a lista ganha a coluna **Ordem** (primeira coluna), com seta para subir, seta para descer e a **posição** (1º, 2º...). Escolher **1º** leva o produto ao topo; escolher o último número leva ao fim (é o mesmo padrão da Vitrine). Mover troca só os lugares ocupados pelos produtos **da mesma categoria**: os produtos das outras categorias continuam exatamente onde estavam.
  2. Produto que **muda de categoria** vai para o **fim da categoria de destino**. Na exclusão de categoria, todos os produtos movidos vão juntos para o fim, **na mesma ordem entre si**. O texto da janela "Excluir ...?" e o aviso no fim dizem isso.
  3. Cada mudança **grava na hora** (`PUT /cardapio` com `Fomito.salvarCardapio()`), como a ordem das categorias; não há rascunho nem botão Salvar.
- Com "Todos", com busca ou com "Ficha incompleta", a lista não mostra a coluna (as posições não seriam as da categoria) e um aviso explica: "Para alterar a ordem dos produtos no cardápio, selecione uma categoria." ou "Para alterar a ordem dos produtos, limpe a busca."

**O que mudou no código**
- `public/painel/cardapio.js:47`: `ordenar` liga a coluna só com categoria escolhida, sem busca e sem "Ficha incompleta" (`podeOrdenarProdutos`, `:125`).
- `public/painel/cardapio.js:57`, `:60`, `:64` e `:72`: aviso acima da tabela (`avisoOrdemProdutos`, `:127-131`), cabeçalho "Ordem", célula da ordem em cada linha (`celulaOrdemProduto`, `:133-143`) e `colspan` da linha "Nenhum produto encontrado".
- `public/painel/cardapio.js:95-204`: bloco novo "Ordem dos produtos dentro da categoria":
  - `moverNaCategoria(produtos, id, para)` (`:103-114`): recalcula só os lugares da categoria do produto; posição fora da lista vira a primeira ou a última; devolve -1 quando nada muda;
  - `paraOFimDaCategoria(produtos, ids)` (`:117-122`): leva os produtos que mudaram de categoria ao fim do array (portanto, ao fim da categoria nova), na mesma ordem entre si, sem trocar o objeto do array (as telas guardam a referência);
  - `moverProduto` (`:151-176`): move, grava (uma gravação por vez e com a versão, consulte "Revisão independente"), redesenha e **devolve o foco** ao mesmo controle (se a seta ficou desativada no topo ou no fim, o foco vai para a posição), para quem usa o teclado continuar; mostra o aviso "X agora ocupa a 2ª posição de 19 em Bebidas";
  - `aplicarPosicao` (`:181-186`): confirmação do seletor de posição;
  - `anunciarCardapio` (`:194-204`): o mesmo aviso numa região `role="status"`/`aria-live` fora da seção (o aviso rápido não é lido pelo leitor de tela).
- `public/painel/cardapio.js:737-741` e `:746`: no cadastro do produto, trocou de categoria → `paraOFimDaCategoria`; o aviso passa a dizer "salvo no fim da categoria ...". Produto novo já entrava no fim (continua igual).
- `public/painel/cardapio.js:783-789`: clique nas setas, antes do `data-sem-abrir` (a célula da ordem não abre o editor do produto).
- `public/painel/cardapio.js:935` e `:1019-1036`: escolha da posição no seletor (mouse e toque na hora; teclado ao confirmar).
- `public/painel/cardapio.js:1129`, `:1136` e `:1143`: "Excluir categoria": texto da janela, produtos movidos para o fim do destino e aviso final com o nome da categoria de destino.
- `public/painel/painel.css:712-719`: `.ordem-produto` (setas e posição lado a lado). No celular e na tela de toque (`max-width: 900px` ou `pointer: coarse`), setas de 44 × 44 px e posição com 44 px de altura.
- Acessibilidade: setas são `<button>` com `aria-label` "Subir/Descer {produto}"; a posição é um `<select>` nativo com `aria-label` "Posição de {produto} em {categoria}, de 1 a N"; setas desativadas no topo e no fim; categoria com um só produto deixa a posição desativada.

**Servidor (conferido; a única mudança é a versão opcional da revisão independente)**
- `src/rotas.js:238`: `PUT /cardapio` (só administrador) chama `loja.salvarCardapio(req.body)`.
- `src/loja.js:305-365`: `salvarCardapio` monta `produtos` com `c.produtos.map(...)` (`:333`): **mesma ordem do que chegou**, sem `sort`. A normalização de `online` e `cozinha` (`:342-343`) acontece dentro desse `map`, produto a produto, e não muda a ordem. A conferência de código repetido (`:358`) só lê. `gravar` (`:207-215`) grava o objeto como está (o `jsonb` guarda a ordem do array).
- `src/loja.js:158-163` (`cardapioPublico`, equipe) e `:169-179` (`cardapioDoCliente`, cliente): `map` e `filter`, que mantêm a ordem; o cliente só não recebe os itens "Somente na loja".
- `src/estado.js:279`: administrador recebe o cardápio salvo; equipe, o público; cliente (inclusive `?tela=cliente` com a equipe logada), o do cliente.
- As cargas do Grupo 3 Irmãos (`src/cargas/grupo3irmaos.js`) reordenaram bebidas uma única vez (`bebidasV8`, marca em `cardapio.cargas`) e não rodam de novo.

**Onde a ordem aparece (conferido, sem mudança)**

| Tela | Onde | Como lista |
|---|---|---|
| Cardápio do cliente (online e QR da mesa) | `public/cliente/cliente.js:227-236` | abas na ordem das categorias; dentro de cada uma, `dados.produtos.filter(p.cat === c.id)` |
| Garçom (Lançar itens na mesa) | `public/garcom/garcom.js:364-365` | aba da categoria; `dados.produtos.filter(p.cat === categoria && !p.esgotado)` |
| Painel › Lançar pedido | `public/painel/pedido.js:551-554` | filtro da categoria; mesmo `filter` (com busca, todos os que combinam, na ordem do array) |
| Frente de caixa (busca) | `public/painel/frente.js:121-150` | não lista por categoria: a busca percorre `dados.produtos` na ordem do array, mostra primeiro os que podem ser vendidos direto e depois os desativados, no máximo 8 |
| "Escolha seu espeto" (item incluso) | `public/compartilhado/js/dados.js:60-65` e `src/regras.js:18-24` | os produtos da categoria escolhida, na ordem do array: a ordem de Espetos vale também aqui |

Efeitos para saber:
- A faixa **"Os mais pedidos"** do cliente (`cliente.js:160-164`) completa os 5 lugares com os produtos marcados como destaque **na ordem do array**. Depois de reorganizar, ela pode mostrar outros 5 entre os 6 destaques (consulte a seção 3.3 da proposta).
- O filtro **"Todos"** do painel mostra o array como está; depois de mover produtos entre categorias, os itens de uma categoria podem aparecer separados. A ordem de cada categoria é a que aparece com o filtro dela.

**Testes (novo arquivo `test/cardapio-ordem.test.js`, 7 testes; 9 depois da revisão)**
- Sem banco, com as funções copiadas do `cardapio.js` como estão (`vm`): mover dentro da categoria com categorias intercaladas (os lugares da outra categoria não mudam, posição além do fim, primeiro não sobe, mesma posição, produto inexistente, posição inválida, mesmo objeto); troca de categoria no cadastro vai para o fim; as exclusões do roteiro de produção dão a ordem aprovada (Porções da Casa + Porções + Porções Especiais; Bebidas na ordem aprovada; Lanches com o Hambúrguer Caseiro no fim, para levar a 1º).
- Com banco, por HTTP de verdade (Express com `lerSessao` e `rotas`, login de administrador e de garçom): `PUT /cardapio` sem login (401) e como garçom (403) não muda nada; ordem invertida dentro de cada categoria é gravada como veio, no estado e no banco, e **nenhum campo de nenhum produto muda** (comparação completa por produto, e categorias iguais); com um produto sem `online`/`cozinha`, um com valores inválidos e um "Somente na loja", a normalização acontece e a ordem não muda; administrador, garçom e cliente (`/api/estado?tela=cliente`, também com o dono logado) recebem a mesma ordem, inclusive categoria por categoria, e o cliente sem o item "Somente na loja".

**Verificação**
- `node --check` sem erro em `public/painel/cardapio.js` e `test/cardapio-ordem.test.js`;
- `test/cardapio-ordem.test.js`: 7 de 7;
- suíte completa: **324 de 324** (317 antes + 7 novos).

**Revisão independente (06/12) e correções**

A revisão simulou o passo a passo de produção sobre o cardápio real e o resultado saiu exatamente como aprovado. Os quatro pontos levantados foram corrigidos:

1. **Corrida ao gravar a cada clique.** Enter ou Espaço repetidos nas setas, ou o seletor, disparavam outra gravação enquanto a anterior ainda estava em andamento (o bloqueio de botões do painel vale para o mouse, não para o teclado), e um movimento se perdia.
   - `public/painel/cardapio.js:148` e `:151-176`: **uma gravação de ordem por vez**. Enquanto uma gravação (e o redesenho que vem depois) não termina, os novos movimentos são ignorados; a lista redesenhada mostra a ordem salva. Escolhi ignorar em vez de juntar os cliques com atraso: é mais simples, não deixa nada pendente se a pessoa sair da tela e cada movimento continua com o seu aviso.
   - **Versão no `PUT /cardapio`:** o painel manda a `versao` que conhece, só nos movimentos da ordem (`cardapio.js:159`; `public/compartilhado/js/dados.js:22-25`, `Fomito.salvarCardapio({ versao })`). No servidor (`src/loja.js:306-313`), com a versão diferente da atual, a resposta é **409 "O cardápio foi alterado em outro aparelho. A tela foi atualizada; repita a mudança."**. A versão é conferida de novo **no banco, ao gravar** (`src/loja.js:204-212`: `UPDATE ... WHERE versao = $3`), então dois envios ao mesmo tempo com a mesma versão não gravam os dois: o segundo recebe 409. Versão que não é número: 400. A versão não fica guardada no cardápio.
   - **Sem o campo** (os outros salvamentos do cardápio: produto, categorias, adicionais, vitrine, Configurações), grava como antes. `versao: null` vale como sem o campo.
   - No 409, o painel busca o cardápio salvo, redesenha a lista e mostra a mensagem (`cardapio.js:160-164`).
   - A versão é a da loja (`loja.versao`): sobe com qualquer gravação da loja, inclusive Configurações e abrir ou fechar a loja. Se isso acontecer no meio de um movimento, a pessoa vê a mensagem e repete o movimento, já com a tela atualizada.
2. **Seletor de posição movia a cada seta do teclado** (no Windows, Chrome e Firefox disparam `change` a cada seta com a lista fechada).
   - `cardapio.js:181-191` (`aplicarPosicao`), `:935` (`change`) e `:1019-1036` (teclado, toque e saída do campo): **pelo teclado**, a mudança só vale ao confirmar: **Enter**, ou **sair do campo** com o valor mudado; **Esc** desfaz. Ao sair do campo para outro controle da lista (seta, posição ou "Disponível"), o foco vai para esse controle depois do redesenho.
   - **Pelo mouse ou toque**, escolher um número na lista aberta já é a confirmação e move na hora (exigir Enter ou sair do campo aqui obrigaria a tocar fora do campo depois de escolher). Abrir a lista pelo teclado (Espaço, Alt+seta ou F4) e escolher nela também vale na hora.
   - As setas ↑ ↓ continuam como estavam.
3. **Adicionais órfãos.** O cardápio de produção guarda listas de adicionais de categorias que já não existem (`lanches` com 4 itens, `bebidas`, `sucos-1l`...), que não aparecem em nenhuma tela. O id de uma categoria nova vem do nome ("Lanches" → `lanches`), então uma categoria nova podia herdar em silêncio uma dessas listas.
   - **Escolha: limpar a chave** (`cardapio.js:1040-1048`, `novaCategoriaSemAdicionaisAntigos`, chamada em `:814`). Uma categoria nova começa sem adicionais, como o dono espera ao tocar em "Criar categoria". A lista antiga não aparece em lugar nenhum: um aviso falaria de algo que o dono não consegue ver nem conferir. Excluir uma categoria já apaga os adicionais dela, então limpar segue a mesma regra. Só a lista com o mesmo id é apagada; as outras listas antigas ficam como estão.
   - O passo a passo de produção **não é afetado**: ele renomeia categorias que já existem (Lanches na Chapa → Lanches mantém o id `chapa` e os adicionais dela) e não cria nenhuma categoria.
4. **Escape:** o nome da categoria entra no aviso acima da lista com `escTexto` (`cardapio.js:128`). Os avisos rápidos acrescentados nesta mudança também escapam o nome do produto e da categoria (`:172`, `:746` e `:1143`); o aviso para o leitor de tela usa `textContent`.

**Testes acrescentados** (`test/cardapio-ordem.test.js`, agora 9 testes):
- `:106-121`: categoria nova não herda a lista antiga com o mesmo id; os adicionais das categorias que existem e as outras listas antigas não mudam.
- `:249-291`: com a versão certa, grava (a versão sobe e não fica no cardápio, nem no banco); com a versão velha, **409** com a mensagem e nada muda (estado e banco); versão que não é número, 400; dois envios ao mesmo tempo com a mesma versão, um 200 e um 409, e só um grava; sem a versão ou com `versao: null`, grava como antes.

**Verificação da revisão**
- `node --check` sem erro em `src/loja.js`, `public/painel/cardapio.js`, `public/compartilhado/js/dados.js` e `test/cardapio-ordem.test.js`;
- `test/cardapio-ordem.test.js` e `test/etapa3-cardapio.test.js`: 16 de 16;
- suíte completa: **326 de 326** (317 + 9 deste item).

**Roteiro (acréscimos da revisão)**
1. Com uma categoria escolhida, pressione Enter várias vezes, bem rápido, na seta de descer: os toques durante a gravação são ignorados; no fim, a lista e o aviso mostram a posição salva, sem movimento perdido no meio.
2. No seletor de posição, use as setas do teclado: o número muda, mas o produto **não** se move. Pressione Enter: move. Mude de novo e pressione Esc: volta ao número de antes, sem mover. Mude e saia com Tab: move ao sair, e o foco fica na seta seguinte.
3. Com o mouse, abra o seletor e escolha um número: move na hora.
4. O 409 é coberto pelo teste automático. À mão é difícil de provocar, porque a tela se atualiza sozinha em instantes quando outro aparelho grava; se acontecer, aparece "O cardápio foi alterado em outro aparelho. A tela foi atualizada; repita a mudança." e a lista mostra a ordem salva.
5. Em Categorias, crie "Lanches" numa cópia do banco de produção: em Adicionais, a categoria nova aparece **sem** adicionais. Exclua a categoria de teste depois.

**Roteiro no navegador (local)**
1. **Cardápio › Produtos › Todos:** sem a coluna Ordem; aparece "Para alterar a ordem dos produtos no cardápio, selecione uma categoria."
2. Escolha uma categoria com 3 ou mais produtos (ex.: Bebidas): aparece a coluna **Ordem** e o texto "A ordem desta lista é a ordem dos produtos de Bebidas no cardápio...". O 1º tem a seta de subir desativada e o último, a de descer.
3. Toque na seta de descer do 1º: ele passa a 2º, o aviso confirma "... agora ocupa a 2ª posição de N em Bebidas" e o editor do produto **não** abre. Toque no nome do produto: o editor abre normalmente.
4. No último produto, escolha **1º** na posição: ele vai para o topo e os demais descem uma casa. Escolha o último número em outro produto: ele vai para o fim.
5. **Teclado:** com Tab, chegue à seta de descer e pressione Enter, esperando o aviso a cada vez: o produto desce uma posição por vez e o foco continua na seta; ao chegar ao fim, o foco vai para a posição. Na posição, as setas do teclado só mudam o número; Enter confirma e Esc desfaz.
6. Digite algo na busca com a categoria escolhida: a coluna some e aparece "Para alterar a ordem dos produtos, limpe a busca." Limpe a busca: a coluna volta.
7. **Celular (ou janela estreita):** a tabela rola para o lado; as setas e a posição têm 44 px de altura e são fáceis de tocar.
8. **Trocar de categoria no cadastro:** abra um produto de Bebidas, mude a categoria para outra e salve: o aviso diz "... salvo no fim da categoria ..." e, no filtro da categoria nova, ele é o último.
9. **Excluir categoria com produtos:** crie uma categoria de teste, mova 2 produtos para ela (eles ficam na ordem em que foram movidos), exclua-a movendo os produtos para outra: a janela avisa que eles entram no fim, na mesma ordem; o aviso final diz "... movidos para o fim de ...". Confira no filtro da categoria de destino.
10. **Cardápio do cliente:** a categoria mostra os produtos na ordem escolhida no painel (abra em outra aba e atualize). Um item "Somente na loja" não aparece, e os outros mantêm a ordem.
11. **Garçom:** em Lançar itens de uma mesa, a aba da categoria mostra a mesma ordem. **Painel › Lançar pedido:** o filtro da categoria mostra a mesma ordem. **Frente de caixa:** a busca lista os itens que combinam na ordem do cardápio (primeiro os que podem ser vendidos direto).
12. Na Jantinha (cardápio do cliente ou garçom), "Escolha seu espeto" segue a ordem da categoria Espetos.

**Passo a passo para o dono aplicar em produção as 6 categorias (depois da publicação desta versão, que é decisão do dono)**

Base: `PLANO-CAIXA-E-CONFIGURACOES.md`, seção 15 (aprovado em 06/12) e `PROPOSTA-CATEGORIAS-CARDAPIO.md` (seções 2.2 e 4). Os números abaixo são os do cardápio lido em 02/12 (versão 130); se o dono mudou algo depois, a contagem final muda na mesma medida.

Antes de começar:
- Fazer fora do horário de pico, com uma só pessoa mexendo no cardápio. Cada passo grava na hora.
- Em **Cardápio › Produtos › Todos**, conferir **80** produtos.
- Em **Cardápio › Adicionais**, conferir: Promoções, Lanches na Brasa e Churrascos com os mesmos adicionais de Lanches na Chapa; Porções, Porções Especiais, Sucos, Energéticos, Cervejas e Cervejas zero álcool sem adicionais. Ao excluir uma categoria, os adicionais **dela** são excluídos; se alguma tiver adicional que precise continuar, anote e cadastre de novo na categoria que fica.
- Na janela de exclusão, o destino que vem selecionado é a primeira categoria da lista: **confira o destino em todos os passos** antes de tocar em "Mover e excluir".

**A. Lanches (14)**
1. **Categorias › Lanches na Chapa › Editar** (lápis): nome **Lanches**, ícone de lanches › **Salvar categoria**.
2. **Promoções › Excluir** › Mover os produtos para **Lanches** › **Mover e excluir**. (O Hambúrguer Caseiro entra no fim de Lanches, como 6º.)
3. **Lanches na Brasa › Excluir** › **Lanches**.
4. **Churrascos › Excluir** › **Lanches**.
5. **Produtos › filtro Lanches:** na linha do **Hambúrguer Caseiro**, em Ordem, escolha **1º**. Resultado: Hambúrguer Caseiro; os 5 da Chapa (Chapa Burguer #1 a #4 e Burguer La Moda Chapeiro); os 5 da Brasa; Churrasco Cheddar, Churrasco ao Queijo e X Toscana.

**B. Porções (20), com as Porções da Casa primeiro**
6. **Porções › Excluir** › Mover os produtos para **Porções da Casa**. (As 9 porções entram depois das 5 da casa.)
7. **Porções Especiais › Excluir** › **Porções da Casa**. (As 6 entram no fim.)
8. **Porções da Casa › Editar**: nome **Porções**; confira o ícone de porções (o sugerido acompanha o nome) › **Salvar categoria**. (O nome "Porções" só fica livre depois do passo 6.)
   Resultado: Caixa 3 Irmãos, Porção Casal, Porção Resenha, Porção Familiar e Porção Moda da Casa; depois as 9 de Porções (Batata Simples ... Frango à Passarinho c/ Batata Frita Completa); depois as 6 de Porções Especiais (Frango à Passarinho c/ Batata Simples ... Porção de Frios). Nenhuma seta é necessária.

**C. Bebidas (30), na ordem aprovada**
9. **Refrigerantes e água › Editar**: nome **Bebidas** › **Salvar categoria**.
10. **Sucos › Excluir** › **Bebidas**.
11. **Energéticos › Excluir** › **Bebidas**.
12. **Cervejas › Excluir** › **Bebidas**.
13. **Cervejas zero álcool › Excluir** › **Bebidas**.
   Faça os passos 10 a 13 **nesta ordem**: cada grupo entra no fim. Resultado: os 10 refrigerantes e águas; os 7 sucos; Monster e TNT; as 9 cervejas (Skol ... Original); Heineken zero álcool e Amstel zero álcool. Nenhuma seta é necessária.

**D. Ordem das categorias**
14. Em **Categorias**, depois dos passos 1 a 13, a lista fica: Jantinha, Lanches, Porções, Espetos, Bebidas, Doces. Toque em **subir** em Lanches 1 vez e em Espetos 1 vez. Resultado: **Lanches, Jantinha, Espetos, Porções, Bebidas, Doces**. Se a lista estiver diferente, use as setas até chegar a essa ordem.

**E. Vai para a cozinha (Etapa 3)**
15. **Produtos › filtro Bebidas › Vai para a cozinha · Bebidas › Desmarcar todos** (seção 15: os sucos saem prontos do balcão). As bebidas passam a poder ser vendidas direto na Frente de caixa.

**Conferência depois de aplicar**
- **Produtos › Todos: 80.** Por filtro: Lanches 14, Jantinha 2, Espetos 13, Porções 20, Bebidas 30, Doces 1.
- Filtro **Porções**: 1º Caixa 3 Irmãos e 6º Porção de Batata Simples. Filtro **Bebidas**: 11º Suco de laranja, 18º Monster, 20º Skol e 30º Amstel zero álcool. Filtro **Lanches**: 1º Hambúrguer Caseiro.
- Abrir um Brasa Burguer e o Churrasco Cheddar: os adicionais (Ovo, Bacon, Cheddar, Catupiry, Cebola roxa, Batata palha, Hambúrguer) continuam.
- Cardápio do cliente no celular: 6 abas, na ordem acima, e a mesma ordem de itens do painel. Jantinha M: "Escolha seu espeto" com os 13 espetos.
- App do garçom e **Lançar pedido**: as mesmas 6 abas e a mesma ordem.
- **Frente de caixa:** buscar "coca" e "skol": aparecem para venda direta (Bebidas desmarcada no passo 15).
- Faixa **"Os mais pedidos"**: conferir quais 5 destaques aparecem; se o dono quiser outro conjunto, ajustar a marca "Mais pedido" (proposta, seção 3.3).

**O que não muda:** preço, foto, tamanhos, ficha técnica, estoque, destaque, esgotado, vitrine, sacolas abertas e comandas em andamento. Nenhum produto é excluído.
## Ativar e desativar caixa ✅ (local, branch `qualidade`; 260/260 em 06/12; aguardando a conferência no navegador)

**Pedido do dono:** "senti falta de ativar e desativar um caixa."

**O que já existia no servidor (não mudou):** `contas.salvar` (`src/caixa/contas.js:175-193`) já aceitava `ativo`, com as regras: não desativa com saldo diferente de zero (409), nem aberto (409), e mantém pelo menos um caixa ativo que abre e fecha (409, `exigirUmQueAbre`, `:120-123`). Desativado, os outros caixas deixam de mandar o cartão e o Pix para ele. Faltava a tela: a janela de editar só mostrava "Ativo (reativar este caixa)" num caixa já desativado, e a página Caixas escondia os desativados (o estado do painel, `ponte.resumoDoDia`, traz só os ativos) sem nenhum jeito de vê-los ou ativá-los ali.

**O que mudou**
- **Janela de editar caixa** (`public/painel/financeiro.js:862`): interruptor **Caixa ativo** (ligado/desligado) em todo caixa existente (menos o do histórico antigo), com a ajuda "Caixa desativado não aparece para abrir, receber nem lançar; o histórico continua." Substitui o antigo "Ativo (reativar este caixa)".
- **Salvar** (`financeiro.js:887-912`): o `ativo` só vai ao servidor quando o interruptor muda. Desligar pede confirmação ("Desativar …?"). A recusa do servidor (saldo, aberto, último que abre) aparece na própria janela, com a mensagem dele. Quando a recusa é de **saldo**:
  - caixa que fica sempre aberto (cofre, banco, maquininha): aparece o botão **Fazer repasse**, que fecha a janela e abre a **Nova movimentação** já em **Repasse**, com esse caixa na origem (ou no destino, se o saldo for negativo) e o motivo "Zerar o saldo antes de desativar …". Se o saldo está numa forma só (dinheiro, ou Pix para o administrador), o valor e a forma já vêm preenchidos (`financeiro.js:519-529` e `:923-929`);
  - caixa que abre e fecha: a mensagem explica que o dinheiro sai no fechamento, em "Repasse agora" (abrir e fechar, ou só fechar se já estiver aberto). Não há botão: o repasse de um caixa que abre e fecha só é possível com ele aberto, e aberto ele não pode ser desativado.
  - O aviso ao salvar diz "… desativado" ou "… ativado".
- **Nova movimentação** (`financeiro.js:501`, `:511`, `:519-529`): aceita um caixa já escolhido para o repasse (`{ de }` ou `{ para }` e o motivo). Sem isso, nada muda.
- **Página Caixas** (`public/painel/caixa.js:935-1007`), só para o administrador:
  - embaixo da tabela, discreto, **Mostrar desativados (N)**, que só aparece se houver desativados (vêm da lista do cadastro, `GET /financeiro/contas`, carregada ao abrir a página e de novo ao mostrar);
  - ligado, aparece o grupo **Desativados** depois dos três grupos, com as linhas acinzentadas, a etiqueta "Desativado" e as ações **Movimentações**, **Editar** e **Ativar** (sem confirmação; manda só nome, tipo e `ativo`, e o resto do cadastro fica como estava). O controle vira "Ocultar desativados";
  - o **Saldo total dos caixas** continua somando só os ativos; com os desativados à mostra, o rótulo vira "Saldo total dos caixas ativos";
  - o botão Editar das linhas virou `botaoEditarCaixa` (`caixa.js:906`), usado nas linhas ativas e nas desativadas.
  - **Para o atendente nada muda.**
  - Os cliques novos ficam num ouvinte próprio, junto da lista (`caixa.js:988-1007`), fora do bloco de cliques do fim do arquivo.
- **Na linha de cada caixa ativo não entrou "Desativar"**: com Movimentações, Editar e Abrir/Fechar caixa, a coluna Ações já está no limite em 1280 px. Desativar fica só no Editar, o que também evita clique acidental.
- `public/painel/painel.css:1603-1609`: linhas desativadas acinzentadas (as ações continuam normais) e o "Mostrar desativados" à direita, embaixo da tabela.

**Conferência: o caixa desativado aparece em alguma lista de escolha?** Não. Nenhuma correção foi necessária:
- abrir caixas, fechar (destino do "Repasse agora"), troco e a lista da página Caixas: vêm de `ponte.resumoDoDia` (`src/caixa/ponte.js:337`, `WHERE k.ativo`);
- receber pagamento (balcão, mesa, entrega, convênio, garçom e motoboy): `ponte.caixasParaReceber` (`ponte.js:210`, `WHERE k.ativo`) e `ponte.caixasDaPessoa` (`ponte.js:376`); pagamento num caixa escolhido que foi desativado é recusado (`ponte.js:226`);
- Nova movimentação (entrada, saída e repasse): `financeiro.js:514-516` filtra `k.ativo`; o servidor recusa lançamento (`src/caixa/movimentos.js:83`) e repasse (`src/caixa/repasses.js:25`) em caixa desativado;
- Devolver de (cancelar pedido pago num caixa que já fechou): `servicos.caixasParaDevolver` (`src/servicos.js:968`, `WHERE k.ativo`);
- destino do cartão e do Pix no cadastro: `financeiro.js:837` filtra `ativo` (e o servidor, `contas.js:132`);
- abrir sessão em caixa desativado é recusado (`ponte.js:267`);
- os filtros de caixa de Movimentações e Relatórios continuam listando os desativados, marcados "(desativado)": é o histórico.

**Testes** (`test/caixa-ativar-desativar.test.js`, novo, 7 testes): o último caixa ativo que abre e fecha não se desativa (409); com saldo não se desativa (409, mensagem do repasse); aberto não se desativa (409); desativado sai de `caixasParaReceber` e de `resumoDoDia`, continua na lista do administrador marcado como desativado, o total é só dos ativos, recusa lançamento e repasse e o extrato dele continua; reativar com só nome, tipo e `ativo` mantém o cadastro (recebe, abre e fecha, tipo, nome) e volta às escolhas; conferência do saldo guardado.

**Verificação**
- `node --check` em `public/painel/caixa.js`, `public/painel/financeiro.js` e no teste novo, sem erro;
- suíte completa: **260 de 260** (253 + 7 novos).

**Roteiro de conferência no navegador**
1. **Administrador › Caixas › Editar** um caixa sem saldo e fechado (ex.: uma maquininha zerada): o interruptor **Caixa ativo** está ligado, com a ajuda embaixo. Desligue e salve: aparece a confirmação "Desativar …?"; confirme. O aviso diz "… desativado" e o caixa sai da lista.
2. Embaixo da tabela aparece **Mostrar desativados (1)**. Toque: surge o grupo **Desativados**, com o caixa acinzentado e as ações Movimentações, Editar e Ativar. O "Saldo total dos caixas ativos" não muda.
3. Toque em **Ativar**: sem confirmação, o caixa volta ao grupo dele, com o cadastro como antes. Como não há mais desativados, o "Mostrar desativados" some.
4. Edite o **Cofre com saldo** e tente desativar: a janela continua aberta com "Cofre ainda tem saldo. Transfira o dinheiro para outro caixa antes de desativar." e o botão **Fazer repasse**. Toque: abre a Nova movimentação em Repasse, De: Cofre, com o motivo e (saldo só em dinheiro) o valor preenchidos. Registre, volte ao Editar e desative.
5. Tente desativar um **caixa aberto**: "… está aberto. Feche o caixa antes de mudar isso." Tente desativar o **único caixa que abre e fecha**: "É necessário manter pelo menos um caixa ativo que abre e fecha…".
6. Com um caixa desativado: ele não aparece em **Abrir caixas**, na escolha do caixa ao **receber um pagamento**, na **Nova movimentação** nem em **Devolver de**. Em **Movimentações**, o filtro de caixas ainda o mostra "(desativado)" e o extrato dele continua lá.
7. **Como atendente:** a página Caixas não tem "Mostrar desativados" nem o grupo Desativados; o resto está igual.

## Estoque desligado até a segunda versão ✅ (local, branch `qualidade`; 260/260 em 06/12)

**Pedido do dono (06/12/2026):** "deixe a janela estoque desativada por enquanto porque ela vai entrar na segunda versão."

- `src/loja.js`, `estoqueLigado()`: o módulo só liga com `ESTOQUE=1`. Antes, sem a variável, ele ligava no computador de desenvolvimento e no Teste (`prontito.onrender.com`); na Produção já vinha desligado.
- Com o estoque desligado (comportamento do ajuste 87):
  - o menu Estoque some, para o administrador e para o atendente;
  - somem os avisos de estoque no sininho;
  - não há baixa automática, revenda nem contagem no fechamento;
  - as rotas `/api/estoque` respondem 404.
- `test/fase-c-equivalencia.test.js` liga `ESTOQUE=1` só para ele, porque o dia de referência inclui a revenda do estoque.
- **Atenção, Teste do Miguel:** no `prontito.onrender.com`, o estoque também desliga depois da publicação. Para manter o estoque lá, basta pôr `ESTOQUE=1` no Environment desse serviço no Render.

**Roteiro:** Ctrl+F5 no painel. O menu não mostra Estoque, nem para o administrador nem para o atendente. O endereço `?secao=estoque` abre a página inicial.

## Cardápio do Grupo 3 Irmãos reorganizado em 6 categorias (só no banco local) ✅ (06/12)

**Decisão do dono:** PLANO-CAIXA-E-CONFIGURACOES.md, seção 15.

**O que foi feito.** No banco local `fomito` (cópia do Neon, localhost:5443), o cardápio passou da versão 130 para a 131. O servidor de desenvolvimento foi parado e religado com autorização do dono, porque `loja.carregar()` só lê o cardápio quando o servidor sobe.

**Antes e depois.**
- Antes: 15 categorias, 80 itens.
- Depois: 6 categorias, 80 itens: Lanches 14, Jantinha 2, Espetos 13, Porções 20, Bebidas 30, Doces 1.

**Como as categorias foram montadas.**
- Ids mantidos:
  - `chapa` → Lanches;
  - `porcoes` → Porções;
  - `refrigerantes` → Bebidas;
  - `jantinha`, `espetos` e `doces` sem mudança.
- Ordem dos itens: Porções começa pelas 5 porções da casa. Bebidas segue refrigerantes e água, sucos, energéticos, cervejas e zero álcool. A ordem é a posição no array `produtos`.

**Conferências, todas dentro da transação:**
- os mesmos 80 ids, cada produto igual ao anterior, exceto `cat`;
- os adicionais de cada produto iguais aos de antes. Os adicionais de Promoções, Chapa, Brasa e Churrascos eram idênticos, e os de Porções e Bebidas estavam vazios;
- a Jantinha M e a G continuam com 13 opções em "Escolha seu espeto";
- lanchonete, vitrine, formas de pagamento e cargas não mudaram.

O servidor religado serve a versão 131.

**Backup:** `C:\Users\Leticia\AppData\Local\Temp\claude\C--dev-Delivery\ea3b344b-4828-4aa4-9379-2f842666a8fb\scratchpad\cardapio-antes.json` (versão 130). Para desfazer, regrave esse JSON com o servidor parado.

**Efeito na vitrine.** A faixa "Os mais pedidos" completa os lugares vazios com os itens em destaque, na ordem do array. Com a ordem nova, a Porção Familiar 3 Irmãos entra no top 5 e a Porção de Frios sai.

**Em produção.** O painel não mudava a ordem dos itens dentro da categoria. O dono decidiu criar essa opção no Cardápio (setas para ordenar os itens). Depois que ela existir, ele aplica as categorias e a ordem pelo painel, com backup.

**Roteiro.** Ctrl+F5 no cardápio do cliente e no painel › Cardápio: 6 abas na ordem aprovada, 80 itens. A Jantinha continua oferecendo os 13 espetos.

## Guias rápidos de operação por função (rascunho, 06/12)

Nova pasta `docs/operacao/` com quatro guias, um por função: `GUIA-ATENDENTE-CAIXA.md`, `GUIA-GARCOM.md`, `GUIA-MOTOBOY.md` e `GUIA-ADMINISTRADOR.md`.

Cada guia cobre:
- entrar, trocar a senha e sair;
- a rotina do dia, com os nomes dos botões como aparecem na tela;
- o que fazer quando algo sai do normal ("Se acontecer…");
- onde pedir ajuda.

Os guias descrevem o sistema como ele vai estar na publicação. O que ainda depende das Etapas 4 e 5 e do Lote 3 está marcado "(em construção)". Eles precisam ser revisados depois dessas etapas e da conferência do dono.

## Etapa 5 · Formas de pagamento · lotes 0 e 1 (base, sem mudança visível) (local, branch `etapa5`; 289/289 em 06/12)

Base: `ETAPA5-PLANO-TECNICO.md` (lotes 0 e 1) e `PLANO-CAIXA-E-CONFIGURACOES.md`, seções 8 e 11 a 16. Os pagamentos, os totais, os relatórios e as telas **ainda não leem o cadastro novo**: isso é o lote 2, depois do lote 2 da Etapa 3.

### Lote 0 · teste de referência "publicação neutra"
- `test/etapa5-publicacao-neutra.test.js` (novo): um roteiro de vendas com os serviços de verdade, em dois dias:
  - dia 1: entrega em dinheiro com taxa de entrega e troco; entrega no crédito com taxa; retirada no Pix; retirada no débito corrigida para crédito (mesmo caixa); retirada no débito corrigida para Pix (troca de caixa); retirada em dinheiro com o valor corrigido pelo dono; mesa paga em dinheiro, débito e Pix; pagamento antecipado no crédito cancelado no mesmo dia (estorno); dois pagamentos antecipados (dinheiro e Pix); fechamento;
  - dia 2: a gaveta abre de novo; os dois pedidos pagos no dia 1 são cancelados (devolução de outro dia, do caixa que guarda cada forma); uma venda no débito; fechamento.
- Roda em dois cenários: **caixas separados** (gaveta só dinheiro, banco no Pix, maquininha no cartão) e **loja nova** ("Caixa 1" recebe tudo, então o fechamento dele confere cartão e Pix).
- Fica gravado em `test/referencias/etapa5-publicacao-neutra.json`:
  - os lançamentos de `caixa_movimentos` (caixa, valor, forma, categoria, descrição, chave, estado, correção);
  - os fechamentos de cada caixa (`caixa_sessoes`) e os totais de cada um (`sessoes.totais`);
  - o fechamento do dia (`caixas.dados`: vendas, por forma, correções);
  - o saldo de cada caixa por forma.
- A referência foi gravada **com o código de antes da Etapa 5** (commit do lote 0). Horários, datas e o id do pagamento no turno (que leva a hora) viram marcadores. Os números de pedido e de comanda começam sempre em 1001 e 2001.
- Para gravar de novo (só com o código de antes, nunca para "fazer passar"): `GRAVAR_REFERENCIA=1`.

### Lote 1 · cadastro, carga única, cópia em memória e espelhos

**Tabela `formas_pagamento`** (`src/schema.sql:425-458`, nova, não destrutiva):
- `codigo` único (o que fica gravado nos pagamentos), nome, descrição, ícone e ordem;
- `tipo` (dinheiro, crédito, débito, Pix, vale-refeição, vale-alimentação, app, convênio, outro) e `grupo` **gerado** a partir do tipo (dinheiro, cartao, pix, outros, convenio);
- `ativa`, `canais[]` (online, balcao, entrega, mesa), `caixas[]` e `caixa_padrao` (nulo = "Caixa de quem recebe");
- `taxa_bp` (319 = 3,19%), `taxa_fixa` (centavos), `prazo_dias` e `prazo_tipo` (corridos ou úteis);
- regras no banco: um dinheiro só, com o código `dinheiro`; um convênio só, com o código `convenio`; o caixa padrão precisa estar na lista de caixas da forma.

**`src/formas.js`** (novo):
- **Cópia em memória** (`:48-75`), com `invalidar()`. Uma leitura que começou antes de invalidar não guarda dado velho. Dentro de uma transação, as consultas aceitam `{ c }` e leem dela, sem guardar.
- **Consultas** (`:79-139`): `lista({ ativas })`, `porCodigo`, `tipo`, `grupo`, `doCanal(canal, { antecipado })`, `aceitaCaixa`, `opcoesDe` e `padraoDe`.
  - `doCanal` aceita online/cardapio, entrega/motoboy, balcao/retirada/frente e mesa/garcom/conta. "Pago no app" só aparece com `antecipado`.
  - `padraoDe` segue a regra do plano: o padrão da forma, se estiver aberto; o caixa da pessoa; um caixa sem dono; o primeiro da lista.
- **Espelho do cardápio** (`:148-178`): `cardapio.formasPagamento` no formato de antes (`{ id, nome, icone, sub, ativa }`).
  - Ficam de fora o convênio (as telas antigas o acrescentam à parte) e as formas desligadas que as telas antigas não conheciam (vale e app): o garçom e o motoboy mostram até as desligadas, e a versão anterior não as aceita.
  - Regravar aumenta a `versao` (as telas buscam o cardápio de novo) e a memória da loja acompanha (`loja.trocarFormas`).
- **Espelho do `recebe`** (`:183-197`, `recalcularRecebe`): cada caixa **ativo** recebe os grupos das formas que entram nele, mantendo a ordem gravada. O caixa desativado fica como estava: é o que volta a valer se ele for reativado.
- **Caixa ↔ forma** (`:201-226`):
  - `tirarCaixa`: o caixa sai das formas e deixa de ser o padrão delas;
  - `sincronizarCaixa`: só mexe no que **mudou** (grupo que entrou, grupo que saiu, desativado, reativado). Assim, salvar só o nome de um caixa não desfaz a lista de cada forma, que o lote 7 vai permitir editar.
- **Carga única** `cargaB1` (`:237-280`), com o marco `formas_b1` e LOCK (`caixa_marcos` e `caixa_contas`):
  - as 4 do JSON do cardápio, na ordem de lá, com o nome, o ícone, o texto e o `ativa` de lá. Uma antiga que faltar no JSON entra desligada, com o texto padrão;
  - `vale` ("Vale-refeição") e `app` ("Pago no app", canais balcão e entrega) desligadas, e o `convenio` ligado;
  - taxa 0, prazo 0 (corridos), caixa padrão nulo;
  - `caixas` = os caixas ativos cujo `recebe` contém o grupo da forma (vale, app e convênio ficam sem caixa);
  - na mesma transação: o `recebe` recalculado (fica igual) e o espelho do cardápio regravado (fica igual ao JSON, com `versao` + 1).
- **`preparar()`** (`:283-288`): a carga e, nos inícios seguintes, o espelho do cardápio regravado **só se estiver diferente** (ex.: alguém voltou à versão anterior e mexeu nas formas por lá).

**Onde a carga roda:**
- `src/server.js:83-92` e `:99`: ao ligar, depois da loja e dos caixas (a carga lê os dois). Se falhar, avisa no terminal e o sistema sobe como antes (nada ainda depende do cadastro); tenta de novo no próximo início;
- `src/setup-db.js:35`: no `npm run db:setup`.

**`src/caixa/contas.js`:**
- `:162` (caixa novo) e `:196` (caixa editado, inclusive desativar e reativar pelo interruptor): `formas.sincronizarCaixa`, na mesma transação;
- `:240` excluir (apagar ou desativar): `formas.tirarCaixa`, na mesma transação;
- `:212-214` e `:222-228`: a cópia em memória é esquecida depois da transação, gravando ou não.

**`src/loja.js`:**
- `:334-335`: `salvarCardapio` **não grava mais as formas**. O `PUT /cardapio` mantém o espelho que está no banco; o que vier da tela é ignorado. A taxa de entrega continua como estava (lote 5);
- `:167-170`: `trocarFormas`, para a cópia em memória da loja acompanhar o espelho regravado.

**`test/ajuda-banco.js:23` e `:43-44`:** `formas_pagamento` é apagada junto com as tabelas do caixa, e a carga roda **depois** dos `recebe` dos caixas do teste, como na publicação.

**Testes** (`test/etapa5-formas.test.js`, novo, 4 testes com 23 partes):
- carga igual ao JSON (ordem, nome, ícone, texto e `ativa`, com o crédito desligado e o Pix renomeado) e ao `recebe` (inclusive a ordem gravada e um caixa desativado, que não entra);
- vale e app desligadas, convênio, taxa e prazo zerados, padrão nulo;
- espelho igual ao JSON no banco e na memória, com `versao` + 1;
- idempotente: rodar de novo não muda nada, nem a `versao`; duas cargas ao mesmo tempo, só uma grava; o `schema.sql` roda a cada início sem mexer no cadastro;
- espelho mexido por fora: o próximo início regrava;
- um dinheiro só, um convênio só e o padrão na lista (o banco recusa);
- consultas: `tipo`, `grupo`, `doCanal` (app só antecipado), `aceitaCaixa`, a ordem do caixa marcado e a cópia em memória que não muda por fora;
- `PUT /cardapio` com as formas mexidas (desligadas, renomeadas e uma inventada): o resto do cardápio é salvo e as formas não mudam;
- caixa ↔ forma: caixa novo; editar o recebe; editar sem mexer no recebe não mexe nas formas; tirar o grupo do caixa padrão; desativar tira das listas e reativar põe de volta; excluir com histórico (desativa) e sem histórico (apaga); erro no meio de salvar não muda nada;
- **publicação neutra**: os dois cenários do lote 0 passam com a carga feita (ela roda dentro do `zerar()`).

**Verificação**
- `node --check` em `src/formas.js`, `src/server.js` e `src/setup-db.js`, sem erro;
- suíte completa: **289 de 289** (260 + 2 do lote 0 + 27 do lote 1, contando as partes).

### Atenção
- **O interruptor das formas em Configurações › "Loja e entrega" deixa de ter efeito até o lote 7.** Ele ainda aparece e o "Salvar" não dá erro, mas o servidor ignora as formas que vêm no `PUT /cardapio` (plano: "`salvarCardapio` deixa de gravar formas"). Nada disso vai para a produção antes da Etapa 5 completa. Se a branch for usada antes, dá para antecipar essa parte do lote 7 ou fazer uma ponte provisória (o `ativa` que vem da tela indo para o cadastro).
- **"Vale-refeição":** o código `vale` já existia no caixa novo (lançamentos manuais). Conferir os lançamentos com `vale` antes de publicar (risco do plano).
- Nada muda para quem usa o sistema: os pagamentos, os totais e as telas continuam lendo o JSON e as listas fixas; o espelho é igual ao JSON e o `recebe` dos caixas não muda.

### Para os lotes seguintes
- **Lote 2** (depois do lote 2 da Etapa 3): trocar pelo cadastro (`formas.grupo`, `formas.doCanal`, `formas.aceitaCaixa`, `formas.padraoDe`):
  - `regras.FORMAS` e `conferirPagamento`;
  - `movimentos.FORMAS`, `GRUPOS` e `SQL_GRUPO`;
  - `ponte.PAPEL_DA_FORMA`, `destinoDoPagamento` e `outrosDoCaixa`;
  - `contas.RECEBE`, `sessoes.totais` e `revisao.RESUMO`;
  - `servicos.js`: as formas do cardápio em `criarPedido` (~618 e ~633) e ~881.

  As consultas são assíncronas (`await`); dentro de uma transação, passar `{ c }`.
- **Conflitos esperados com a Etapa 3:**
  - `src/loja.js`: `salvarCardapio` (a Etapa 3 normaliza `online`/`cozinha` nos produtos; aqui mudou só a linha das formas, `:334-335`) e o `module.exports` (entrou `trocarFormas`);
  - `src/caixa/ponte.js`, `src/regras.js` e `src/servicos.js` **não foram tocados**; o lote 2 mexe neles depois da junção;
  - `test/ajuda-banco.js`: se a Etapa 3 mudar o `zerar()`, manter a carga das formas **depois** dos `recebe`.
- **Lote 7** (telas):
  - ao editar as formas, regravar o espelho (`formas.espelharCardapio()`) e o `recebe` (`formas.recalcularRecebe(c, ids)`) e chamar `formas.invalidar()` depois da transação;
  - ordem das travas: `caixa_contas` antes de `formas_pagamento` (como em `contas.salvar`);
  - `loja.gravar` regrava o cardápio inteiro a partir da memória: com as formas editadas com o sistema em uso, passar a regravação do espelho pelo mesmo caminho do `gravar` (ou ler o espelho do banco antes), para um não apagar o outro;
  - a tela Caixas › "Formas que entram aqui" passa a editar a lista de cada forma; `sincronizarCaixa` continua valendo para o `recebe` por grupo.
- **Lote 5** (entrega): `salvarCardapio` ainda grava `taxaEntrega` e `tempoEntrega` (`loja.js:305-306`).
- **Lote 3**: `taxa_bp`, `taxa_fixa`, `prazo_dias` e `prazo_tipo` já existem, todos zerados.

## Etapa 5 · lote 5: taxa de entrega única e aba Entrega (local, branch `etapa5`; 301/301 em 06/12; aguardando a conferência no navegador)

Base: `ETAPA5-PLANO-TECNICO.md` (desenho, item 8) e `PLANO-CAIXA-E-CONFIGURACOES.md`, seções 8 e 11: **uma taxa só para a cidade inteira**, sem bairros e sem pedido mínimo. A Etapa 4 (permissões) ainda não existe: a rota nova é só do administrador.

### O que mudou, por arquivo

**Servidor**
- `src/loja.js:343-362` (novo `salvarEntrega`):
  - grava `taxaEntrega` (em **reais**, como já era) e `tempoEntrega` em `cardapio.lanchonete`, onde o cardápio do cliente já lê; sobe a `versao` (as telas abertas buscam o cardápio de novo);
  - recusa com 400: taxa vazia ou que não é número ("Informe a taxa de entrega. Para frete grátis, use 0."), negativa, acima de **R$ 100,00** (`TAXA_ENTREGA_MAX`), tempo vazio ou com mais de 30 caracteres;
  - a taxa é arredondada aos centavos (`numero`) e aceita "7,50" e 7.5; 0 = frete grátis.
- `src/loja.js:305-306`: `salvarCardapio` **não grava mais** `taxaEntrega` nem `tempoEntrega`. Ficam os gravados (vêm do `...atual.cardapio.lanchonete`), para uma tela antiga (ou a versão anterior aberta num aparelho) não desfazer a mudança.
- `src/loja.js:433`: `salvarEntrega` no `module.exports`.
- `src/rotas.js:239-240`: `PUT /loja/entrega`, só o administrador (atendente: 403; sem login: 401). Responde `{ taxaEntrega, tempoEntrega, versao }`.
- `src/servicos.js:600-604` (`criarPedido`): aceita `taxaVista`.
  - Entrega com `taxaVista` diferente da taxa atual (comparação em centavos): **409** com `codigo: "taxa_mudou"` e a mensagem "A taxa de entrega mudou para R$ X. Confira o pedido e confirme novamente." Com a taxa zerada: "A entrega passou a ser grátis. Confira o pedido e confirme novamente.";
  - a recusa vem **antes** de gravar o pedido e antes do "Já foi pago" (nada entra no caixa);
  - sem o campo (ou `null`), aceita com a taxa atual (tela antiga). Retirada e balcão ignoram o campo;
  - o pedido continua guardando `dados.taxa`; a edição do pedido continua usando a taxa que ele já tinha.

**Telas**
- `public/cliente/cliente.js:1217-1231` (`confirmarPedido`): a entrega manda `taxaVista` (a taxa que a tela mostra). No 409, busca o cardápio de novo, redesenha o rodapé com o novo total e pergunta "Taxa de entrega atualizada · A taxa de entrega agora é R$ X. O novo total do pedido é R$ Y." Com "Confirmar pedido", envia de novo; com "Voltar", fica no finalizar.
- `public/painel/pedido.js:700-715` (Lançar pedido): o mesmo na entrega. A janela é redesenhada com o novo total e o botão é "Lançar pedido". No "Já foi pago", a pergunta avisa para registrar o pagamento de novo com o valor atualizado (a janela de pagamento abre outra vez com o total novo).
- `public/painel/painel.js`:
  - `:1437-1438`: as abas de Configurações ficam Sua marca, WhatsApp, Impressora e som, **Funcionamento** (era "Loja e entrega"; o id interno `loja` continua), **Entrega** e Caixa;
  - `configLoja` (antigo `:1889-1890`): os campos de taxa e tempo saíram de Funcionamento (o cartão "Formas de pagamento" continua lá até o lote 7);
  - `:1903-1923` (novo `configEntrega`): taxa de entrega (R$, com duas casas) e tempo estimado, com uma ajuda curta só sobre a consequência ("Valor único para toda a cidade. Com 0, o cardápio mostra "Frete grátis". Pedidos já feitos mantêm a taxa da época.");
  - `:2031-2041` (Salvar alterações): a entrega é salva **primeiro** (`PUT /loja/entrega`); com valor inválido, para ali e mostra a mensagem do servidor. A cópia de Funcionamento não devolve mais a taxa e o tempo antigos para a memória da tela;
  - `:2080`: os campos `data-entrega` atualizam o rascunho da aba.
- `public/painel/comandas.js:313`: o aviso dos QR Codes sem mesas apontava para "Configurações → Loja e entrega", aba que deixou de existir (e onde as mesas nunca estiveram). Agora: "Informe o número de mesas em "Mesas no salão"." (o controle fica na mesma página).

**Testes** (`test/etapa5-entrega.test.js`, novo, 11 partes):
- `PUT /loja/entrega` pela rota: sem login 401, atendente 403 (nada muda), administrador 200 com a `versao` + 1, no banco e na memória;
- validações: vazio, ausente, texto, booleano, negativo, acima de R$ 100,00, tempo vazio e longo (nada muda); 0, 100 e "6,499" (vira 6,50) valem;
- `PUT /cardapio` antigo com taxa 99 e outro tempo (e também sem os campos): a taxa e o tempo ficam, o resto é salvo;
- `taxaVista` igual (número e "7,50"): aceita e guarda a taxa; diferente: 409 com a mensagem exata e nenhum pedido gravado; diferente com "Já foi pago": nenhum lançamento no caixa; sem o campo ou `null`: aceita; balcão ignora;
- frete grátis: a mensagem "A entrega passou a ser grátis..." e o pedido com taxa 0;
- pedido antigo: a taxa muda para R$ 9,00 e o pedido continua com R$ 7,50 (no banco e ao editar);
- `POST /pedidos` pela rota: 409 com `codigo: "taxa_mudou"` e "R$ 9,00" na mensagem; com a taxa certa, 200;
- no fim, o teste devolve a loja como estava (o banco de teste é usado pelos outros arquivos).

**Verificação**
- `node --check` nos arquivos alterados, sem erro;
- suíte completa: **301 de 301** (289 + 12 deste lote).

### Roteiro de conferência no navegador
1. Painel como administrador › Configurações: as abas são Sua marca, WhatsApp, Impressora e som, **Funcionamento**, **Entrega** e Caixa. Em Funcionamento não há mais taxa nem tempo.
2. Aba Entrega: mude a taxa para 7,50 e o tempo para "40–55 min" › Salvar alterações. Recarregue: os valores ficam. No cardápio do cliente, o topo e o finalizar mostram R$ 7,50 e "40–55 min".
3. Ainda na aba Entrega: apague a taxa e salve (aviso "Informe a taxa de entrega..."); tente -1, 150 e um tempo vazio (mensagens de erro, nada muda). Com taxa 0, o cardápio mostra "Frete grátis".
4. Funcionamento: mude o horário e salve. A taxa e o tempo da aba Entrega continuam os mesmos.
5. Cardápio do cliente no finalizar (entrega). Em outra aba, mude a taxa para 9,00 e salve. Volte ao cardápio **sem recarregar** e toque logo em "Confirmar pedido" (antes da atualização automática; com a rede lenta fica mais fácil): aparece "Taxa de entrega atualizada" com a taxa e o total novos. "Voltar" fica no finalizar com o total atualizado; "Confirmar pedido" envia, e o pedido mostra R$ 9,00 de taxa.
6. Painel › Lançar pedido (entrega) aberto; mude a taxa em outra aba; toque em "Lançar pedido": a mesma pergunta, a janela mostra o total novo e o pedido entra com a taxa nova. Repita com "Já foi pago": depois da pergunta, a janela de pagamento abre de novo com o valor atualizado.
7. Um pedido feito antes da mudança continua com a taxa antiga no cartão, no detalhe e no cupom; editar esse pedido mantém a taxa antiga.
8. Entre como atendente: Configurações não aparece (como antes) e o `PUT /loja/entrega` é recusado.
9. Comandas sem mesas: o aviso dos QR Codes indica "Mesas no salão".

### Conflitos esperados com a Etapa 3
- `src/loja.js`, `salvarCardapio`: aqui só saíram as duas linhas de `tempoEntrega`/`taxaEntrega` (`:305-306`, viraram um comentário). A Etapa 3 normaliza `online`/`cozinha` nos **produtos**, outro trecho da mesma função: junção de texto simples. O `module.exports` ganhou `salvarEntrega` (a Etapa 3 pode ter mexido na mesma linha).
- `src/servicos.js`, `criarPedido`: entrou um bloco de 5 linhas logo depois de `const total` (`:600-604`). Se a recusa de item "Somente na loja" da Etapa 3 cair no mesmo ponto, manter as duas (a ordem não importa: as duas recusam antes de gravar).
- `src/rotas.js`: uma rota nova logo depois de `PUT /cardapio`.
- `public/cliente/cliente.js` (`confirmarPedido`) e `public/painel/pedido.js` (`confirmarNovo`): se a Etapa 3 mexer no envio do pedido, manter o `taxaVista` e o tratamento do 409.
- `public/painel/painel.js` (`ABAS_CONFIG`, `configLoja`, salvar): a Etapa 3 não deve mexer; a Etapa 4 (Permissões) entra na mesma lista de abas.

### Para os lotes seguintes
- **Etapa 4:** com as permissões, decidir se o atendente pode mudar a entrega (hoje, só o administrador).
- **Lote 7:** o cartão "Formas de pagamento" ainda está em Funcionamento, sem efeito desde o lote 1; sai para Configurações › Caixa.
- Garçom e motoboy não criam pedido de entrega, então não mandam `taxaVista`.

### Revisão independente (lotes 0, 1 e 5) · correções do lote 5b (06/12; 308/308)

A revisão aprovou a publicação neutra e a idempotência da carga. Os pontos abaixo foram corrigidos no commit "Lote 5b".

**Comprovados**
1. **[Dinheiro] O `taxaVista` era a taxa do clique, não a taxa mostrada.** O painel lia `dados` na hora do clique. Esses dados já podiam ter sido atualizados pela sincronização, sem a janela ter sido redesenhada.
   - `public/painel/pedido.js:605-617` (`avisoTaxaDoRodape`): o rodapé guarda a taxa que mostrou em `novo.taxaMostrada`, e é essa que vai no `taxaVista` (`:715`). Se a taxa muda com a janela aberta, o total passa a mostrar a nova, com o aviso "A taxa de entrega mudou de R$ X para R$ Y. Confira o total.", que fica até lançar. O rodapé é redesenhado na hora pelo `fomito:loja` (`:738`). Depois de confirmar o 409, a taxa confirmada passa a ser a mostrada (`:728`).
   - `public/cliente/cliente.js:575-593` (`avisoTaxaDoResumo`): no cardápio, o mesmo. O resumo do finalizar guarda `taxaMostrada`, que vai no `taxaVista` (`:1231`), e mostra "A taxa de entrega mudou para R$ Y. Confira o total." Tudo zera depois de enviar o pedido (`:1247-1248`).
   - **Sem teste automático:** são telas sem testes de navegador. O servidor (409 com a taxa diferente) já está coberto. Ficam no roteiro abaixo.
2. **[Dinheiro] O rascunho da aba Entrega regravava uma taxa velha.** `public/painel/painel.js`:
   - `:1909-1921`: o rascunho guarda o valor de quando foi criado (`de`);
   - `:2041-2051`: o Salvar só manda o `PUT /loja/entrega` se a taxa ou o tempo mudaram;
   - o rascunho é esquecido ao trocar de aba (`:1444`) e ao sair de Configurações (`abrirSecao`, `:104`).
3. **[Função] Deadlock em `sincronizarCaixa`/`tirarCaixa`.**
   - `src/formas.js:200-205` (`travarFormas`): `SELECT id FROM formas_pagamento ORDER BY id FOR UPDATE` no começo de `tirarCaixa` (`:209`) e de `sincronizarCaixa` quando algo muda (`:229`). A ordem das travas continua a mesma: `caixa_contas` antes das formas.
   - Teste novo: duas transações cruzadas (A troca Pix por cartão e B troca cartão por Pix). Sem a correção, dá `40P01` (deadlock): conferi tirando a trava. Com ela, as duas gravam.
   - O teste temporário do revisor (`rev45-e5.test.js`, primeira parte) agora **fica esperando para sempre**, e isso é esperado: ele espera o segundo `tirarCaixa` antes de fechar a primeira transação, e esse segundo agora espera a trava. As outras duas partes passam (a taxa "a5", "1.234,56" e outras recusadas; o tempo; a maquininha entrando no Pix).
4. **[Publicação] `recebe` e `formas.caixas` divergentes.**
   - `src/formas.js:291-322` (`acertarPeloRecebe`, chamado por `preparar()` nos inícios depois da carga, `:325-333`): as formas de dinheiro, cartão e Pix voltam a ter exatamente os caixas **ativos** cujo `recebe` tem o grupo delas. A ordem é mantida; o que sobra sai (o padrão também, se saiu da lista) e o que falta entra. O terminal mostra "⚠ Formas de pagamento acertadas pelo "recebe" dos caixas: ...". Vale, app e convênio não mudam.
   - **Vale só até o lote 7.** Lá, a lista de caixas de cada forma passa a ser editada na tela (por exemplo, tirar um caixa só do Pix) e o cadastro das formas passa a mandar. Esse acerto precisa sair, ou inverter o sentido (das formas para o `recebe`). Está escrito no comentário da função.
   - Teste novo: em dia, nada muda nem aparece aviso. Depois a versão anterior mexe direto: a maquininha passa a receber Pix, o banco (padrão do Pix) é desativado e a gaveta deixa de receber dinheiro. O início acerta tudo, com um aviso só, o `recebe` fica em dia e a `versao` do cardápio não muda. Rodar de novo não muda nada.

**Prováveis**
6. **[Dinheiro] Valor da taxa.** `src/loja.js:353-374` (`lerTaxaEntrega`):
   - texto só no formato `^\d+([.,]\d{1,2})?$`, com espaços em volta aceitos; número só finito, com até 2 casas;
   - o resto recebe "Informe a taxa em reais, por exemplo 7,50." Antes, "a5" virava frete grátis e "1.234,56" virava 1,23;
   - negativo ("-1", -1, "-0") tem mensagem própria; -0 (número) vira 0;
   - a tela confere o mesmo formato antes de enviar (`painel.js:1911` e `:2048`).
7. **[Função] Tela antiga com a taxa.**
   - `src/loja.js:291-297`: `PUT /cardapio` com `taxaEntrega` diferente da gravada responde **409** "A taxa de entrega agora fica em Configurações › Entrega. Atualize a página.", sem salvar nada. Com a mesma taxa, ou sem o campo, segue como antes (taxa e tempo preservados).
   - `public/compartilhado/js/dados.js:23-29`: o painel atual não manda mais a taxa no `PUT /cardapio`. Assim, uma tela que ainda não buscou a taxa nova não recebe esse 409.

**Sugestões**
8. **Tempo estimado:** o que não for texto (lista, objeto, número, booleano) recebe "Informe o tempo estimado como texto. Ex.: 35–50 min." (`src/loja.js:378`). O `<` e o `>` saem pelo `util.texto`, como no resto do sistema ("<b>30</b>" vira "b30/b").
9. **Risco já existente, não mudado agora:** `loja.gravar` regrava o JSON inteiro (`config` e `cardapio`) a partir da cópia em memória, sem conferir a `versao`. Duas gravações quase ao mesmo tempo (por exemplo, a aba Entrega e o cardápio, ou o espelho das formas) podem fazer a segunda desfazer a primeira. Hoje há um processo só e as gravações são curtas. A correção (gravar campo a campo com `jsonb_set`, ou conferir a `versao`) fica para depois. Ver também a nota do lote 7 sobre o espelho das formas.
5. **Interruptor das formas sem efeito até o lote 7:** continua documentado (seção dos lotes 0 e 1). **A `etapa5` só entra na `qualidade` com o lote 7.**

**Testes**
- `test/etapa5-entrega.test.js` (14 partes):
  - validações novas: as entradas estranhas da revisão e o tempo que não é texto;
  - bordas: -0, " 7 ", "7.5", "0,05", 1.15 e "100,00";
  - "6,499", que antes valia, agora é recusado;
  - `PUT /cardapio` com outra taxa: 409, sem salvar nada; com a mesma taxa ou sem ela: salva;
  - pela rota: "a5" dá 400, o cardápio antigo dá 409 e o painel atual (sem a taxa) dá 200.
- `test/etapa5-formas.test.js`: os dois testes novos acima (deadlock e acerto pelo `recebe`).
- **Suíte completa: 308 de 308.**

**Roteiro no navegador (acréscimos)**
1. Painel › Lançar pedido (entrega) aberto, com itens. Em outra aba, mude a taxa na aba Entrega e salve. Em até 20 segundos (ou na hora, com o aviso em tempo real), o total da janela muda e aparece em vermelho "A taxa de entrega mudou de R$ X para R$ Y. Confira o total.". Lance: o pedido entra com a taxa nova, sem a pergunta.
2. O mesmo com a rede desligada logo depois de mudar a taxa (a janela não recebe a mudança). Ao lançar, aparece a pergunta "Taxa de entrega atualizada"; confirme e o pedido entra com a taxa nova.
3. Cardápio do cliente no finalizar (entrega): mude a taxa em outra aba. O resumo mostra a taxa nova com o aviso "A taxa de entrega mudou para R$ Y. Confira o total.". Ao confirmar, o pedido sai com a taxa nova. Faça outro pedido: o aviso não aparece mais.
4. Aba Entrega: abra a aba, vá para Funcionamento, mude a taxa em outra aba do navegador, volte e salve só o horário. A taxa nova continua (o rascunho velho não regrava). Abra Entrega, não mude nada e salve: nenhuma mudança é gravada.
5. Aba Entrega: "a5", "1.234,56" e "7,555" dão o aviso "Informe a taxa em reais, por exemplo 7,50."; "7,5" e "7.50" salvam como R$ 7,50.
6. Cardápio do painel (produtos): salvar continua funcionando normalmente, mesmo logo depois de mudar a taxa em outra aba.

## Etapa 5 · junção com a `qualidade` (88da09e: Etapa 3 e o resto; local, branch `etapa5`; 399/399 em 06/12)

Conflitos resolvidos mantendo as duas intenções:
- `src/loja.js`, `salvarCardapio`: primeiro o 409 da tela antiga com outra taxa (lote 5b), depois a versão opcional da `qualidade` (409 "O cardápio foi alterado em outro aparelho", conferida de novo no `gravar`). A normalização `online`/`cozinha` e `cardapioDoCliente` entraram sem conflito; taxa e tempo continuam fora do `salvarCardapio`. O `module.exports` ficou com `cardapioDoCliente`, `trocarFormas` e `salvarEntrega`. O estoque só liga com `ESTOQUE=1` (da `qualidade`).
- `public/compartilhado/js/dados.js`: `salvarCardapio({ versao })` da `qualidade`, sem mandar a taxa de entrega (lote 5b).
- `public/painel/painel.js`, `abrirSecao`: o rascunho da aba Entrega é esquecido fora de Configurações e a Frente de caixa sai do "em recebimento" (`sairDaFrente`). As abas de Configurações, o filtro de Pedidos, a Frente de caixa e o menu do usuário entraram sem conflito.
- Este relatório: as seções da `qualidade` antes das da Etapa 5.

**Publicação neutra:** a `qualidade` passou a exigir o total mostrado (`esperado`) no Pix e no cartão. O roteiro do teste (`test/etapa5-publicacao-neutra.test.js`) passou a mandar o `esperado` em cada cobrança, como as telas novas. A referência **não foi regravada**: o resultado continua idêntico ao gravado com o código de antes da Etapa 5.

**Risco 9 da revisão (gravação do JSON inteiro):** a `qualidade` já trouxe a versão opcional no `gravar` (usada pela ordem dos produtos). O `PUT /loja/entrega` e o espelho das formas ainda gravam sem conferir a versão.

## Etapa 5 · lote 2: servidor pelo cadastro das formas (local, branch `etapa5`; 408/408 em 06/12)

Base: `ETAPA5-PLANO-TECNICO.md` (itens 2 a 4) e as notas dos lotes 1 e 5b. **Sem configurar nada, nada muda**: a publicação neutra passa com a referência gravada antes da Etapa 5. O que muda só aparece quando o cadastro tiver formas novas, canais restritos, um caixa padrão ou o vale ligado. Isso é o lote 7 (telas); até lá, só direto no banco.

### O que mudou, por arquivo
**`src/formas.js`**
- `:112-170` (novos):
  - `recebivel`: a forma pode entrar no caixa;
  - `conferirForma(codigo, { canal, antecipado, c })`;
  - `recebiveisDoCanal`, `nomes` e `formasDosCaixas`.
- **Regra do "recebível":** o convênio fica de fora (tratado à parte). As 4 formas de antes são aceitas **mesmo desligadas**, como sempre foram (o garçom e o motoboy mostram até as desligadas). Vale, app e as formas criadas no cadastro só entram ligadas. Rever no lote 8 (telas de pagamento por canal).
- **Canal fora da forma:** 400 "{nome} não é aceito {no balcão | na entrega | na mesa | no cardápio online}. Escolha outra forma de pagamento." "Pago no app" só no pagamento antecipado.

**`src/regras.js`**
- `:115` `conferirPagamento` passa a ser assíncrona e confere a forma pelo cadastro, com `{ canal, antecipado, c }`.
- `:160` `formasDaFrente()`: as do cadastro no canal balcão, mais o convênio.

**`src/servicos.js`** (cada recebimento com o seu canal)
- `:19`: `formasPag` (o cadastro).
- Balcão:
  - venda rápida (`:236`);
  - retirada e balcão (`:886-890`);
  - convênio recebido no painel (`:2443`);
  - Frente de caixa e várias formas (`conferirPartes`, `:1800-1810`, canal `frente` = balcão).
- Entrega: o motoboy (`:1224`).
- Mesa: `fecharComanda` (`:1567`).
- Correção (`:350` e `:368`): o canal do tipo da venda (`CANAL_DO_TIPO`), antecipado se a venda era antecipada.
- `criarPedido` (`:651-652`): as formas ligadas do canal no cadastro.
  - Canais: cliente = `online`; Lançar pedido = `entrega` ou `balcao`.
  - "Já foi pago": `antecipado` (`:686`). Botão "Pagamento": antecipado, pelo modo do pedido (`:815`).
- `editarPedido` (`:960`): a lista do canal do pedido.
- Devolução de outro dia (`caixasParaDevolver` e `saidaDeDevolucao`): o grupo pelo cadastro (`mov.grupoDe`).
- Resumo do dia (`porTipoDoDia`, `:337`): `porTipo` (crédito soma "Crédito Cielo" e "Crédito Stone"), **só quando o dia teve forma além das 4 de antes**. `porForma` continua por código.
- Comprovante do convênio (`:2473`): forma nova sai pelo nome do cadastro (`comprovante-convenio.js:71`).

**`src/caixa/movimentos.js`**
- `:38-46`: `SQL_GRUPO` pelo cadastro, com a regra de antes para código fora dele e para o convênio. `SQL_TIPO` e `grupoDe(c, forma)` são novos.
- O saldo de cada forma (saída que não pode deixar a forma negativa) usa `grupoDe`.
- Lançamento manual (`:171`) e filtro do extrato (`:322`): qualquer forma do cadastro, menos o convênio.

**`src/caixa/sessoes.js:123-142`** (`totais`) e **`src/caixa/revisao.js:30-36`** (`RESUMO`)
- Crédito, débito e Pix somam por **tipo**.
- Os vales ficam à parte, **só como informação** (`vales`), fora do esperado e só quando houver.

**`src/caixa/ponte.js`**
- `:140`: forma que não entra em caixa, pelo cadastro.
- `:212` `caixasParaReceber`: cada caixa vem com `formas` (as que entram nele) e `padraoDas` (as de que ele é o padrão). Entram também os caixas que só recebem formas novas.
- `:233` `destinoDoPagamento`:
  - o caixa escolhido precisa estar na lista da forma;
  - sem escolha, vem o padrão da forma (aberto), depois o da pessoa, um sem dono e o primeiro;
  - na correção, o primeiro caixa ativo da lista;
  - as mensagens continuam com o nome do grupo (dinheiro, cartão, Pix) e, para formas novas, com o nome da forma.
- `:295` `outrosDoCaixa`: o cartão e o Pix que vão para a conta no fechamento incluem as formas novas de grupo cartão e Pix (não os vales), em ordem fixa. A descrição usa o nome curto de antes nas 3 antigas e o nome do cadastro nas novas (`:327`).

**`public/compartilhado/js/caixas-receber.js:29-39`**
- Com `formas`/`padraoDas` na lista (que o servidor manda, inclusive para as telas em `estado.caixa.receber`), vale a lista de cada forma e o padrão da forma vem primeiro.
- Lista sem esses campos (devolução, tela antiga): a regra de antes, pelo `recebe`.
- O botão "Entra no caixa" das telas continua só para dinheiro, cartão e Pix. Formas novas nas telas: lote 8.

**Relatórios e exportações:** o nome vem do cadastro.
- Arquivos: `relatorios.js:264-272` ("Entradas por forma", na ordem de antes e as novas depois), `relatorios-exportar.js:114` (descontos) e `exportar.js:31` (extrato em CSV e PDF).
- **Muda o texto:** "Vale" vira "Vale-refeição", "App de delivery" vira "Pago no app", e no extrato exportado "Débito"/"Crédito" viram os nomes do cadastro ("Cartão de débito"/"Cartão de crédito", ou como o dono deixou).

**Frente de caixa:** o servidor confere o canal balcão. O caixa padrão da forma chega à tela pela lista `estado.caixa.receber` (a regra compartilhada). A lista de botões da tela (`frente.js`, `FR_FORMAS`) ainda é fixa: lote 8.

### Testes
- `test/etapa5-lote2.test.js` (novo, 8 partes), com "Crédito Stone" (só balcão, nas duas maquininhas, padrão a maquininha) e "Débito do salão" (só mesa) criados direto no banco:
  - canal (400 com a mensagem);
  - forma desligada: nova recusada, antiga aceita;
  - "Pago no app" só antecipado;
  - lista e padrão da forma antes do caixa da pessoa, e a regra antiga sem os campos;
  - venda no balcão no padrão, no escolhido e recusada fora da lista;
  - saldo por grupo, totais por tipo e vales à parte;
  - `outrosDoCaixa`;
  - mesa e Frente de caixa pelo canal;
  - criar pedido pelo canal;
  - relatório com os nomes e lançamento manual.
- `test/etapa5-publicacao-neutra.test.js`: continua idêntica à referência.
- Suíte completa: **408 de 408**.

### Para os lotes seguintes
- **Lote 3** (taxa da forma): `conferirPagamento` já devolve a forma conferida pelo cadastro. A fotografia da taxa entra em `ponte.espelhar`.
- **Lote 7** (telas de Configurações): ao editar as formas, chamar `formas.invalidar()` e regravar o espelho. O acerto pelo `recebe` no início (lote 5b) precisa sair ou inverter.
- **Lote 8** (telas por canal): a lista de formas de cada tela (Frente `FR_FORMAS`, garçom, motoboy, Lançar pedido) pelo cadastro e pelo canal, o botão "Entra no caixa" para formas novas e rever a regra "antigas aceitas mesmo desligadas".
- **Conflitos com a Etapa 4:** `servicos.js` mudou nas chamadas de `conferirPagamento` (agora com `await` e o canal) e em `conferirPartes` (assíncrona). `conferirAjuste` não foi tocada.

## Etapa 5 · lote 3: taxa da forma e modo configurável (local, branch `etapa5`; 425/425 em 06/12)

Base: `ETAPA5-PLANO-TECNICO.md`, item 5, e a decisão do dono na seção 13 de `PLANO-CAIXA-E-CONFIGURACOES.md`: **o comerciante escolhe** entre lançar a saída "Taxa da maquininha" a cada venda (caixa líquido, bate com o extrato) ou mostrar a taxa só no relatório (caixa bruto). **Sem taxa no cadastro (a carga vem zerada), nada muda**: a publicação neutra continua idêntica. A tela para configurar a taxa e o modo é o lote 7.

### O que mudou, por arquivo
**`src/caixa/taxas.js`** (novo)
- `:25` `calcular(valor, bp, fixa)`: centavos inteiros, `min(valor, round(valor × bp / 10000) + fixa)`, nunca negativa.
- `:37` `fotografia`: `{ bp, fixa, valor, modo }`.
  - Dinheiro e convênio não têm taxa, mesmo que alguém configure uma por engano.
  - Correção: com uma versão anterior do mesmo pagamento na **mesma forma**, vale a taxa da época (a fotografia dela). Sem fotografia (venda de antes, ou taxa zero na época), a taxa é 0. Em **forma diferente**, vale a taxa atual do cadastro.
  - Sem `bp` nem `fixa`: não há fotografia (publicação neutra).
- `:68` `lancarSaida` (modo `lancar`), a saída da taxa:
  - `direcao` saída, origem `taxa`, mesma forma, caixa, sessão e data da venda;
  - categoria `taxa_cartao` (no app, `comissao_app`, descrição "Comissão do app · ...");
  - descrição "Taxa da maquininha · {ref}", chave da venda + `:maq`, `detalhes.venda` = o id da venda;
  - grava sempre (`livre`): o valor nunca passa do que acabou de entrar.
- `:83` `definirModo`: só o administrador; aceita só `lancar` ou `relatorio`.

**`src/caixa/ponte.js`**
- `:77`: `jaLancado` também procura a chave `:maq`.
- `:170-176` (`espelhar`):
  - a fotografia vai no **primeiro** lançamento do pagamento: a linha principal ou, se só houver ela, a da taxa de entrega;
  - em seguida vem a saída de taxa;
  - a migração dos fechamentos antigos não tem taxa.
- **Cancelada junto com a venda:** `cancelarEspelho` já cancela tudo do mesmo pagamento (`detalhes.ref`), o que cobre a correção, a venda rápida desfeita, o estorno no mesmo dia e a redivisão. A devolução de outro dia (`saidaDeDevolucao`) é uma saída à parte e **não devolve a taxa**.

**Configuração**
- `src/padrao/config.json:122`: `caixa.taxaModo` vem `lancar` por padrão.
- `src/loja.js:245`: `salvarConfig` guarda só `lancar` ou `relatorio`.
- `src/loja.js:306`: `configPublica` leva o `taxaModo` para as telas.
- Rota: `src/caixa/rotas.js:73`, `PUT /api/financeiro/taxa-modo` com `{ modo }`, só o administrador.

**Banco**
- `src/schema.sql:463`: origem `taxa` no CHECK de `caixa_movimentos`, no modelo `DO $$` da `ajuste_diferenca`.
- **Publicação:** trocar o CHECK trava a escrita por um instante; publicar fora do pico (risco do plano).

**Caixa**
- `src/caixa/categorias.js:25` e `:50`: "Comissão de app de delivery" ganha o código `comissao_app`. Num banco onde ela já existe sem código, o código entra na mesma categoria, sem duplicar.
- `src/caixa/movimentos.js:17`: a origem `taxa` entra no filtro do extrato.
- `src/caixa/movimentos.js:262`: `cancelar` recusa a taxa com 409 ("A taxa da maquininha acompanha a venda: corrija ou desfaça o pagamento da venda."). `editar` já recusava o que não é manual.
- **Conferência do fechamento continua bruta:** `sessoes.totais` e `revisao.RESUMO` só somam as vendas no cartão e no Pix. A taxa fica fora da contagem de lançamentos (`sessoes.js:130`, `revisao.js:39`).
- **Saldo do caixa no modo `lancar`:** fica líquido, e o "destino do cartão e do Pix" no fechamento leva o líquido.
- `src/caixa/exportar.js:14`: no extrato exportado, a origem aparece como "Taxa da maquininha".

**Relatório "Formas de pagamento"**
- `src/caixa/relatorios.js:262-292`: cada forma tem `bruto`, `taxa` e `liquido`, com os totais `taxa` e `liquido`.
- A taxa vem das fotografias das vendas ativas do período, nos dois modos, sem contar duas vezes a saída do modo `lancar`.
- `src/caixa/relatorios-exportar.js:88-96`: o CSV e o PDF ganham as colunas Bruto, Taxa e Líquido e a soma "Total de entradas − Taxas = Líquido".
- A tela do relatório é o lote 9.

### Testes (`test/etapa5-taxas.test.js`, novo: 2 testes, 15 partes)
- Cálculo: 3,19% de R$ 100,00 = R$ 3,19; arredondamento; só a fixa; percentual + fixa; limitado ao valor; zero.
- Sem taxa no cadastro: sem fotografia e sem saída.
- Modo lançar:
  - fotografia `{ bp: 319, fixa: 0, valor: 319, modo: 'lancar' }`;
  - saída com mesma forma, caixa, sessão e data, categoria `taxa_cartao` e chave `:maq`;
  - o caixa fica líquido;
  - `mov.cancelar` recusa a taxa.
- Correção:
  - mesma forma, com o cadastro mudado para 5%: vale a taxa da época (3,19% do novo valor), e a venda e a taxa antigas são canceladas juntas;
  - para débito: vale a taxa atual do débito (1,5% + R$ 0,10);
  - venda sem fotografia: a correção fica sem taxa.
- Venda rápida desfeita: a taxa sai junto.
- **Frente de caixa com várias formas** (débito + crédito): uma taxa por parte.
- **Mesa paga em partes** (dinheiro + débito + crédito): uma taxa por parte; o dinheiro não tem taxa, mesmo configurado.
- "Pago no app" ("Já foi pago" no Lançar pedido): a comissão do app (`comissao_app`).
- Pago antes e cancelado no mesmo dia: o estorno leva a taxa.
- Conferência do fechamento: o crédito esperado é o bruto, com a venda e a taxa na mesma sessão da gaveta.
- Relatório: taxa = soma das fotografias; líquido = bruto − taxa.
- Devolução de outro dia: a venda e a taxa ficam, e a devolução sai à parte.
- Modo relatório: fotografia com `modo: 'relatorio'` e nenhuma saída. Modo inválido dá 400; atendente dá 403.
- A configuração guarda só os dois modos.

Publicação neutra: idêntica. **Suíte completa: 425 de 425.**

**Atenção (banco de teste):** a primeira versão deste teste devolvia a configuração depois do cardápio. Isso regravou o cardápio do Frente de caixa no banco `fomito_e5_teste` (produtos sem cozinha e esgotados), e `pago-antes` e `juncao-turno-antigo` falharam. O teste foi corrigido: restaura por último. O banco foi reparado: produtos 3001, 3034, 3003, 3004 e 3005 com a cozinha ligada e sem "esgotado". O horário do banco de teste ficou vazio (sempre aberto), como os testes da Frente deixam.

### Para os lotes seguintes
- **Lote 4** (prazo): a fotografia do recebimento entra no mesmo ponto (`ponte.espelhar`, primeiro lançamento).
- **Lote 7** (telas): editar `taxa_bp`, `taxa_fixa` e o modo (`PUT /api/financeiro/taxa-modo`) em Configurações › Caixa.
- **Lote 9:** a tela do relatório com Bruto, Taxa e Líquido.

### Revisão independente do lote 2 e correções (lote 3b, 06/12; 435/435)

A revisão leu os commits `9555e9d` (lote 2) e `d89f7db` (junção) e montou os cenários A–H. Eles viraram `test/etapa5-revisao-lote2.test.js` com o comportamento corrigido e foram conferidos junto com as taxas do lote 3.

**Dinheiro (comprovados)**
1. **Correção de uma venda numa forma desligada depois** (cenário G). A correção cancelava a venda e não lançava de novo, e o dinheiro sumia do caixa.
   - No relançamento (correção, redivisão, `substitui` ou versão > 0), basta a forma existir no cadastro e não ser convênio (`ponte.js:143-146`).
   - Na correção, a **mesma** forma da venda vale mesmo desligada: `conferirPagamento` ganhou `relancamento` (`regras.js:115-121`, `servicos.js:370`). Trocar **para** uma forma desligada continua recusado.
   - A taxa do relançamento é a da época (lote 3).
2. **"Pix e cartão do dia"** (`resumoDoDia.hoje`, cenário C): soma por grupo e por tipo do cadastro (`ponte.js:404-405`), e não mais pelos códigos fixos.

**Função (comprovados)**
3. **Devolução de outro dia de uma forma nova** (pedido pago antes e venda da Frente; cenário E). Antes dava 409 "Não foi possível localizar o pagamento". Agora vale qualquer forma do cadastro que não seja convênio (`devolvivel`, `servicos.js:1000`, usado nas duas devoluções).
4. **Correção que troca a forma sem escolher o caixa** (cenário B). Se o caixa de antes não está na lista da forma nova, a correção vai para o padrão dela (`formasPag.aceitaCaixa`, `servicos.js:379`).
5. **`outrosDoCaixa`** (`ponte.js:310`, cenários F e H).
   - Leva o **líquido** de cada grupo: uma forma negativa desconta das positivas do mesmo grupo, que levam até o seu saldo, na ordem em que entraram. Exemplo: "Crédito Stone" + 100 e crédito − 40 levam 60. Antes dava 409.
   - Passa a levar **tudo o que não é dinheiro**, inclusive vales e app (plano, item 3), para a gaveta não acumular. A descrição usa o nome do cadastro ("Vale-refeição de Gaveta do balcão → ...").
6. **`porTipo` do resumo do dia** (cenário A): ignora o convênio, para não gravar `porTipo` num dia sem forma nova (`servicos.js:339`).

**Texto**
7. Com a forma no cadastro, a mensagem usa o nome dela: "Gaveta do balcão não recebe Crédito Stone. Escolha outro caixa." (`ponte.js:246`).
8. Na Frente e no pagamento em várias formas, a mensagem é a do canal ("Débito do salão não é aceito no balcão."). Antes era "Forma de pagamento inválida." Agora `conferirPartes` só trata o convênio à parte (`servicos.js:1816`).
9. As mensagens da devolução usam "dinheiro", "cartão" ou "Pix"; vale, app e outras formas aparecem pelo nome do cadastro (`servicos.js:1125`).

**Prováveis (seguindo o plano e as decisões)**
- **Repasse manual** (`repasses.js:67-69`): aceita qualquer forma do cadastro, menos o convênio. Antes trocava por dinheiro.
- **Redivisão da mesa** (`servicos.js:313`): as partes novas usam as formas do canal mesa no cadastro. Fora delas, Pix, como antes.
- **"Pago no app" no botão "Pagamento"** (`servicos.js:836`): só para pedido lançado pela loja no painel (decisão do dono). O pedido lançado pelo painel passa a guardar `painel: true` (`servicos.js:707`). Pedido do cardápio online recebe 400 "Pago no app só vale para pedidos de outros apps lançados pela loja no painel.".
- **"Já foi pago"** (`servicos.js:704`): o `pag` do pedido passa a ser a forma do pagamento registrado (o troco combinado sai).
- **Antigas aceitas mesmo desligadas para a equipe:** continua para o lote 8.

**Testes**
- `test/etapa5-revisao-lote2.test.js` (novo, 9 partes): A a H, com as taxas do lote 3 em B (forma nova = taxa atual) e G (relançamento com a taxa da época), e o repasse manual com forma do cadastro.
- `test/etapa5-lote2.test.js`: duas expectativas mudaram com a revisão. Os vales agora vão no `outrosDoCaixa`, e a Frente dá a mensagem do canal.
- Suíte completa: **435 de 435**. Publicação neutra: idêntica.

### Revisão independente do lote 3 e correções (lote 3c, 06/12)

A revisão (commit `85d488c`) não achou defeito que duplique ou perca dinheiro nos fluxos principais. Correções:

1. **[Dinheiro] Correção na mesma forma usa o MODO da época** (`src/caixa/taxas.js:45`, `:62` e `:67`).
   - Com fotografia e na mesma forma, vale `foto.modo`. Assim uma venda lançada líquida continua líquida, e uma do modo relatório continua sem saída, mesmo que o comerciante tenha trocado o modo depois.
   - Em forma diferente ou sem fotografia, vale o modo atual.
   - Testes: cenários A (`lancar` › `relatorio` › corrigir) e A2 (`relatorio` › `lancar` › corrigir; e, em forma diferente, o modo atual).
2. **Movimentações** (`public/painel/financeiro.js:60` e `:672`):
   - a origem "Taxa da maquininha" aparece no lançamento e no filtro "Tipo" (o filtro usa a mesma lista);
   - no detalhe da saída de taxa, a explicação: "Acompanha a venda: corrija ou desfaça o pagamento.".
3. **Comentário de `sessoes.totais`** (`src/caixa/sessoes.js:133-138`): diz que a conferência continua bruta e que, no modo "lançar", o saldo e o "Destino do cartão e do Pix" já vêm sem a taxa.
   - `taxas` (`:130`, `:147`): o que saiu de taxa na sessão, só quando houve.
   - Na janela de fechamento (`public/painel/caixa.js:1178`), uma linha nova: "Taxa da maquininha descontada: R$ Y. O destino recebe o valor já sem a taxa." Só aparece com taxa lançada no modo "lançar".
4. **Devolução de outro dia num caixa líquido** (`src/servicos.js:1144-1152`): a recusa continua. Quando a falta cabe na taxa já descontada naquele caixa e grupo, a mensagem explica: "Não há R$ 100,00 em cartão em Maquininha (a receber): a taxa da maquininha já foi descontada (faltam R$ 3,19). Escolha outro caixa ou faça um repasse antes." (teste novo).
5. **`renomear`** (`src/caixa/pagamentos.js:200`): a saída de taxa acompanha a venda na troca do nome do garçom ou do motoboy.
6. **Mudança visível:** a categoria "Comissão de app de delivery" ganhou o código `comissao_app` no lote 3. Por isso **não pode mais ser desativada** (pode ser renomeada), como as outras categorias usadas pelo sistema.

**Sugestões feitas**
- **Auditoria** (`src/caixa/taxas.js:100`): a troca do modo grava quem fez, quando, o modo anterior e o novo (`caixa_auditoria`, ação `taxa_modo`).
- **Nome da saída pelo tipo** (`src/caixa/taxas.js:21`): "Taxa da maquininha" (cartão), "Taxa do Pix", "Taxa do vale" e "Comissão do app".
- **Relatório:** o "Líquido" do total passa a ser calculado sobre o total das **formas** (`relatorios.js:293`). Na exportação, a soma fica "Total das formas − Taxas = Líquido" (`relatorios-exportar.js:96`).

**Para a Etapa 4:** a rota `PUT /api/financeiro/taxa-modo` e a conferência de `taxas.definirModo` (hoje "só o administrador") passam a usar a permissão `tela.configuracoes`, como `ajustes.definirQuem`.

**Para os lotes 8 e 9:** a lista `FORMAS_FIN` das Movimentações (nomes das formas) ainda é fixa; passa a vir do cadastro.

**Testes:** `test/etapa5-taxas.test.js` ganhou um teste com 6 partes: A, A2, auditoria, nome pelo tipo, líquido do relatório e a mensagem da devolução no caixa líquido.

## Etapa 5 · lote 4: prazo e "A receber" (local, branch `etapa5`; 452/452 em 06/12; aguardando a conferência no navegador)

Base: `ETAPA5-PLANO-TECNICO.md`, item 6. **Sem prazo no cadastro (a carga vem com 0), nada muda**: nenhuma venda ganha fotografia e o "A receber" fica vazio. O prazo é configurado no lote 7.

### O que mudou, por arquivo
**`src/caixa/dinheiro.js:64-90`**
- `pascoa(ano)` (Meeus) e `feriados(ano)`: os feriados bancários nacionais, os fixos e os móveis pela Páscoa (Carnaval segunda e terça, Sexta-feira Santa e Corpus Christi). Feriado estadual e municipal não entra.
- `diaUtil` e `somarDiasUteis(dia, n)`: com `n` = 0, o próprio dia ou o próximo dia útil.

**`src/caixa/taxas.js`**
- `:37` `anterior`: a versão anterior do mesmo pagamento (forma, taxa e recebimento da época). A taxa (lote 3) e o prazo usam a mesma regra.
- `:118` `recebimento`: `{ prazo, tipo, previsto }`.
  - Vêm o prazo e o tipo da forma no cadastro: corridos com `somarDias`, úteis com `somarDiasUteis`, contados do dia da venda.
  - Correção na mesma forma: a **previsão da época**. Forma diferente: a da forma nova.
  - Dinheiro, convênio ou forma sem prazo: `null`.

**`src/caixa/ponte.js:177-182`** (`espelhar`): a previsão vai em **todas** as linhas da venda (o lanche e a taxa de entrega). A fotografia da taxa continua só na primeira.

**`src/caixa/receber.js`** (novo), `listar`: as vendas ativas com previsão de hoje em diante, agrupadas por data prevista, forma e caixa.
- Para cada grupo: bruto, taxa (a fotografia), líquido e quantidade.
- Também devolve o total, o próximo recebimento (data e líquido) e o resumo por caixa.
- Só leitura: **saldo, sessão e fechamento não mudam**. Venda desfeita, cancelada ou corrigida sai sozinha (só lançamentos ativos).

**Rotas e telas**
- `src/caixa/rotas.js:75`: `GET /api/financeiro/receber`. O atendente vê só os caixas liberados para ele.
- Página Caixas:
  - `ponte.resumoDoDia` (`ponte.js:387` e `:406`) leva `aReceber: { total, proximo }` em cada caixa, só quando há algo a receber;
  - na linha do caixa (`public/painel/caixa.js:826`), embaixo do saldo, aparece "A receber R$ X · próximo R$ Y em dd/mm", no lugar de "a receber" nas maquininhas.
- Relatório "A receber":
  - servidor: `relatorios.js:299`;
  - exportação CSV e PDF: `relatorios-exportar.js:100`, com Previsto para, Forma, Caixa, Vendas, Bruto, Taxa, Líquido e a soma Bruto − Taxas = Líquido a receber;
  - aba nova na tela: `public/painel/relatorios.js:25` e `:367`, com o total líquido, o próximo recebimento e a tabela. O período do filtro não se aplica (é sempre de hoje em diante); o filtro de caixas vale.

### Limites (para depois)
- A **devolução de outro dia** não tira a venda do "A receber": a venda continua ativa e a devolução é uma saída à parte. A maquininha costuma descontar o estorno do próximo depósito, e a fase E (baixa do recebido) acerta isso.
- Prazo em **dias corridos** não é empurrado para o próximo dia útil quando cai num fim de semana ou feriado. Se o dono quiser, isso entra junto com a tela (lote 7).
- A tela do relatório mostra o filtro de período, que não muda nada nesta aba.

### Testes (`test/etapa5-receber.test.js`, novo: 2 testes, 8 partes)
- Páscoa de 2024 a 2027, os feriados de 2026, e os dias úteis passando por Carnaval, Sexta-feira Santa, Corpus Christi, Natal, fim de semana e prazo 0 num sábado.
- Sem prazo no cadastro: nada muda.
- Crédito em 30 dias corridos (com taxa) e débito em 1 dia útil: a fotografia.
- Entrega com taxa de entrega: as duas linhas com a previsão, a taxa só na primeira.
- "A receber": itens, total, próximo e por caixa; a linha da página Caixas.
- Correção: a mesma forma mantém a previsão da época; outra forma usa a da forma nova.
- Venda desfeita sai do "A receber".
- Saldo e sessão não mudam.
- Relatório, exportação, filtro por caixa e 403 para o atendente.

**Roteiro no navegador** (com prazo e taxa colocados no banco até o lote 7):
1. Faça uma venda no crédito. A página Caixas mostra, na maquininha, "A receber R$ X · próximo R$ X em dd/mm".
2. Abra Relatórios › A receber: a linha da venda, com Bruto, Taxa e Líquido. Exporte em CSV e PDF.
3. Desfaça a venda: ela sai do relatório e da linha da página Caixas.

## Etapa 5 · lote 6: serviço da mesa (local, branch `etapa5`; 462/462 em 06/12; servidor pronto, telas do garçom e do painel no lote 9)

Base:
- `ETAPA5-PLANO-TECNICO.md`, item 7;
- decisões do dono nas seções 8, 11 e 14 de `PLANO-CAIXA-E-CONFIGURACOES.md`: retirar sem motivo, desconto sobre o total com serviço e **rateado na mesma proporção** entre consumo e serviço, divisão por garçom **na proporção do que cada um lançou**.

**Desligado por padrão: a publicação continua neutra.**

### O que mudou, por arquivo
**`src/servico.js`** (novo)
- `limpar` (`:25`): a configuração `{ ativo, bp (0 a 3000), modo: 'incluso' | 'opcional' }`.
- `aplicado` (`:37`): a escolha da comanda; sem escolha, vale o modo.
- `daComanda` (`:44`): `{ bp, valor, aplicado }` sobre o consumo.
- `ratear` (`:51`): divide em centavos exatos (maior resto).
- `pesos` (`:66`): quanto cada garçom lançou.
  - O que veio pelo QR, ou foi lançado pelo caixa, atendente ou administrador, vai para quem fechou a conta, se for garçom.
  - Se quem fechou foi o caixa, essa parte fica dividida entre os garçons da mesa na mesma proporção. Sem garçom, fica "Sem garçom".
  - Rodada antiga, sem perfil: o perfil é buscado pela equipe.
- `partes` (`:85`): o valor do serviço dividido pelos pesos.

**Configuração**
- `src/padrao/config.json`: `mesa.servico = { ativo: false, bp: 1000, modo: 'incluso' }`.
- `src/loja.js:247`: `salvarConfig` limpa a configuração do serviço.
- `src/loja.js:308`: `configPublica` leva a configuração para as telas.
- Rota `PUT /api/config/servico` (só o administrador; `src/rotas.js:239`).

**Na comanda**
- `servicoNaComanda` (`src/servicos.js:1645`) e `POST /api/comandas/:mesa/servico { aplicar }` (garçom, atendente e administrador; `src/rotas.js:469`):
  - incluir ou retirar **sem motivo**;
  - registra quem fez e quando em `dados.servicoMesa.historico`;
  - outra pessoa recebendo a conta ("em recebimento"): 409.
- A comanda aberta mostra `servicoConta: { bp, valor, aplicado }` às telas, quando o serviço está ligado (`servicos.js:47`).
- **Desvio do plano:** o estado da comanda fica em `dados.servicoMesa` (o plano dizia `dados.servico`), porque `dados.servico` já guarda o **valor** na comanda fechada e a tela do cliente lê esse campo ("Serviço (10%)").

**`servicoDaMesa`** (`src/regras.js:167`): o gancho da Etapa 3 passa a devolver `{ bp, valor, aplicado }`. A Frente de caixa ("Contas para receber") reserva a conta com o total já com o serviço (`servicos.js:1746`).

**Lançar na mesa** (`servicos.js:1311`): a rodada grava o `perfil` de quem lançou. Na rodada mista da Etapa 3, a parte sem cozinha também grava. A chave de envio da 3C entra no mesmo objeto `base`: conflito pequeno.

**`fecharComanda`** (`servicos.js:1589-1628`)
- Total = consumo + serviço. O **esperado inclui o serviço** (sem ele, 409 "A conta mudou").
- O desconto (ou acréscimo) é sobre o total com serviço, e o serviço cobrado é rateado na mesma proporção (110 → 88: serviço 10 → 8).
- O serviço cobrado é dividido entre os pagamentos, em centavos exatos e na proporção de cada um. Cada pagamento leva `servico`, `servicoBp` e `servicoPor` (os pesos).
- A comanda fechada guarda `servico` (o valor, como antes), `servicoCobrado`, `servicoBp` e `servicoPor`, só quando houve serviço.

**`src/caixa/ponte.js:183-190`** (`espelhar`)
- A parte do serviço entra numa linha à parte: chave `:serv`, categoria nova `taxa_servico` ("Taxa de serviço (garçons)", `categorias.js:16`).
- Essa linha leva `detalhes.servico = { bp, pesos, partes }`, com as partes por garçom.
- O consumo fica na linha principal. A taxa da forma (lote 3) é sobre o total do pagamento.
- `jaLancado` também procura `:serv`.

**Adaptador** (`src/caixa/pagamentos.js:34` e `:73`): a linha `:serv` faz parte do pagamento (o valor soma tudo), e o pagamento remontado volta com `servico`, `servicoPor` e `servicoBp`.

**Correção e redivisão**
- Correção do valor (`servicos.js:391`): a parte do serviço acompanha, na mesma proporção.
- Redivisão (`servicos.js:304`): o serviço cobrado é redividido entre as partes (centavos exatos), inclusive nas partes novas.

**Relatório "Serviço por garçom"**
- Servidor: `relatorios.js:300`. Exportação: `relatorios-exportar.js:101`. Aba na tela: `public/painel/relatorios.js:368`.
- Soma as linhas `:serv` ativas do período por garçom, com o valor e a quantidade de mesas.

### Limites (para depois)
- **Telas** (lote 9):
  - garçom: o botão "Retirar serviço" e o total com serviço;
  - painel e Frente: a conta com serviço;
  - Configurações › Caixa › Serviço da mesa (lote 7).
- **Garçom com o app antigo:** com o serviço ligado, o total que ele manda não inclui o serviço e a conta é recusada (409 "A conta mudou"). **Só ligar o serviço depois de atualizar os aparelhos** (risco do plano).
- A parte do serviço paga no **convênio** não entra no caixa, e por isso fica fora do relatório por garçom.
- O repasse aos garçons fica para depois (decisão do dono).

### Testes (`test/etapa5-servico.test.js`, novo: 2 testes, 8 partes)
- Regras:
  - rateio em centavos exatos e configuração limpa;
  - pesos: o QR vai para o garçom que fechou; o caixa fechando divide entre os garçons; sem garçom; rodada antiga pelo perfil da equipe; partes.
- Desligado (padrão): nada muda.
- Ligado (10%, incluso):
  - o esperado sem o serviço dá 409;
  - dois pagamentos com o serviço dividido (545 / 455), as linhas `:serv` e o adaptador.
- Desconto rateado (110 → 88: serviço 8,00), fechado pelo caixa, dividido 600 / 200 entre Gil e Léo.
- Opcional:
  - incluir e retirar com o histórico de quem fez;
  - "em recebimento" de outra pessoa dá 409;
  - a Frente reserva com o total com serviço.
- Correção do valor (serviço 10 → 9), com uma taxa da maquininha sobre o total.
- Redivisão (500 / 500).
- A rodada do garçom guarda o perfil.
- Relatório "Serviço por garçom" e exportação.

Publicação neutra: idêntica. **Suíte completa: 462 de 462.**

## Etapa 5 · lote 7: telas de Configurações (formas, serviço, caixas) (local, branch `etapa5`; 466/466 em 06/12; aguardando a conferência no navegador)

Base: `ETAPA5-PLANO-TECNICO.md`, item 9, e o mockup ConfigCaixa. **A partir deste lote o cadastro das formas manda.**

### Servidor
**`src/formas.js`**
- `:359` `paraTelas`: as formas ligadas, com tipo, grupo e canais. Vão para todas as telas em `estado.formas` (`src/estado.js:284`) junto com o cardápio.
- `:364` `codigosEmUso`: os códigos já usados em pagamentos do caixa ou em pedidos.
- `:371` `paraConfig`: todas as formas, com `tipoTravado`, os tipos, os canais e os limites.
- `:380` `lerForma` e `:406` `salvarForma` (criar ou editar, só o administrador). Validações:
  - **um dinheiro e um convênio só** (são do sistema);
  - **tipo travado depois do primeiro uso** (o do dinheiro e o do convênio, sempre);
  - pelo menos um canal;
  - caixas ativos e o **padrão dentro da lista**;
  - o convênio não entra em caixa;
  - **taxa de 0 a 20%** e fixa até R$ 100,00;
  - prazo de 0 a 365 dias, corridos ou úteis.
- Na mesma transação de `salvarForma`:
  - trava `caixa_contas` antes de `formas_pagamento`;
  - recalcula o "recebe" de todos os caixas;
  - regrava o espelho do cardápio (versão + 1: as telas buscam as formas de novo);
  - registra a **auditoria** (ação criar ou editar, alvo `forma`, com o antes e o depois).
  - Depois da transação, `invalidar()`.
  - A forma nova recebe o código `f<id>`.
- `:453` `definirFormasDoCaixa`: Caixas › "Formas que entram aqui". O caixa fica exatamente nas formas marcadas. Se saiu de uma forma em que era o padrão, ela volta a "Caixa de quem recebe". O "recebe" do caixa sai do cadastro.
- `:473` `preparar`: **o acerto pelo "recebe" do lote 5b saiu** (`acertarPeloRecebe` foi apagada). Nos inícios seguintes, o "recebe" de cada caixa ativo é que é refeito pelas formas, com aviso no terminal. Se a versão anterior mexer num caixa, vale o cadastro.

**`src/caixa/contas.js:163` e `:197`:** com `formas` no corpo (a tela nova), o cadastro manda. Sem ele (tela antiga), continua o acerto pelo "recebe", como antes.

**Rotas novas** (`src/caixa/rotas.js:74-76`): `GET /api/financeiro/formas`, `POST /api/financeiro/formas`, `PUT /api/financeiro/formas/:codigo`.

### Telas
**`public/painel/formas.js`** (novo, carregado depois de `financeiro.js`)
- **Formas de pagamento** (`:41`):
  - tabela Forma / Quando o dinheiro chega / Taxa / Entra em / Ativa / Editar. Exemplos: "Pede troco", "Na hora", "Cai em 30 dias", "Cobrado no fechamento do convênio"; "3,19% + R$ 0,10"; o caixa padrão ou "Caixa de quem recebe";
  - "Como mostrar a taxa", com os dois modos (`PUT /financeiro/taxa-modo`);
  - "+ Nova forma".
- **Editar forma** (`:73`):
  - nome; tipo (travado depois do uso, com o aviso);
  - "Onde aparece" (cardápio online, balcão e Frente de caixa, entrega, mesa);
  - "Entra nos caixas" e "Caixa que já vem marcado" (com a opção "Caixa de quem recebe");
  - taxa em % e fixa em R$; prazo em dias, corridos ou úteis; ativa;
  - o aviso "A mudança vale para os próximos pagamentos.".
- **Serviço da mesa** (`:132`): ligado, percentual e "Na conta" (já vem incluído / só entra se o garçom incluir), com a ajuda "Ligue só depois de atualizar os celulares dos garçons." (`PUT /config/servico`).

**`public/painel/financeiro.js`**
- `:84`: carrega o cadastro para o administrador.
- `:403`: as abas Caixas · Formas de pagamento · Serviço da mesa · Categorias.
- Caixas › Editar (`:835`, `:851`, `:894`): **"Formas que entram aqui"**, uma opção por forma do cadastro, no lugar de Dinheiro/Cartão/Pix. Num caixa novo, as marcadas seguem o tipo.

**`public/painel/painel.js:1876`:** o interruptor antigo das formas saiu de Configurações › Funcionamento.

Sem descrição de página. A tabela tem 6 colunas e cabe em 1280 px.

### Rotas que a Etapa 4 troca por `tela.configuracoes` (hoje, só o administrador)
| Rota | Lote |
|---|---|
| `GET /api/financeiro/formas`, `POST /api/financeiro/formas`, `PUT /api/financeiro/formas/:codigo` | 7 |
| `PUT /api/financeiro/taxa-modo` (`taxas.definirModo` confere `perfil === 'admin'`) | 3 |
| `PUT /api/config/servico` | 6 |
| `PUT /api/loja/entrega` | 5 |
| `GET /api/financeiro/relatorios/receber` e `/servico` (e as exportações) | 4 e 6 |

Ficam como estão: `GET /api/financeiro/receber` (administrador e atendente, este só com os seus caixas) e `POST /api/comandas/:mesa/servico` (garçom, atendente e administrador).

### Testes
- `test/etapa5-config.test.js` (novo, 5 partes): criar com código, espelho, recebe e auditoria; as validações; tipo travado depois do uso; forma desligada some das telas; "Formas que entram aqui", com o padrão que sai e a tela antiga.
- `test/etapa5-formas.test.js`: o teste do lote 5b (formas pelo recebe) virou o do lote 7 (o recebe pelo cadastro).
- **Suíte completa: 466 de 466.**

### Roteiro no navegador
1. Configurações › Caixa: as abas Caixas, Formas de pagamento, Serviço da mesa e Categorias.
2. Formas de pagamento:
   - a tabela com as formas da carga (taxa "—", "Na hora", "Caixa de quem recebe");
   - "+ Nova forma": Crédito Stone, crédito, só balcão e mesa, na Maquininha, taxa 2,99 + R$ 0,10, 30 dias;
   - salve: aparece na tabela.
3. Edite o Crédito, tente pôr o padrão fora dos caixas marcados (o aviso aparece) e depois salve certo.
4. Mude "Como mostrar a taxa" e recarregue: a escolha fica.
5. Serviço da mesa: ligue 10% "já vem incluído", salve e recarregue.
6. Caixas › Editar a Maquininha: "Formas que entram aqui" mostra as formas do cadastro. Desmarque o Débito e salve. Em Formas de pagamento, o Débito deixa de listar a Maquininha.
7. Configurações › Funcionamento não tem mais os interruptores das formas.

## Etapa 5 · lote 8: telas de pagamento por canal (local, branch `etapa5`; 468/468 em 06/12; aguardando a conferência no navegador)

As listas fixas de formas saíram das telas. **Cada tela lista as formas ligadas do seu canal, pelo cadastro.**

### O que mudou, por arquivo
**Base**
- `src/formas.js:362` `paraTelas`: todas as formas (as desligadas com `ativa: false`). Vão em `estado.formas` com o cardápio, e `public/compartilhado/js/api.js:122` passa a guardar essa chave.
- `public/compartilhado/js/dados.js:29-42`:
  - `Fomito.formasDoCanal(canal, { antecipado })`: só as ligadas do canal. "Pago no app" só no antecipado. Sem a lista (servidor antigo), as do cardápio, como antes;
  - `Fomito.nomeForma`, `Fomito.NOMES_FORMAS` (o mesmo jeito de ler dos mapas fixos de antes), `Fomito.iconeForma` e `Fomito.formasDoHistorico` (todas, para os filtros);
  - `Fomito.formaPag` (`:137`): pelo cadastro primeiro (formas novas também).
- Os canais: cardápio online = `online`; entrega e motoboy = `entrega`; retirada, balcão e Frente de caixa = `balcao`; garçom e conta da mesa = `mesa`.

**Telas**
- Cardápio do cliente (`public/cliente/cliente.js:855`): `online`. Os detalhes de "Meus pedidos" usam os nomes do cadastro.
- Garçom (`public/garcom/garcom.js:632`): `mesa`.
- Motoboy (`public/motoboy/motoboy.js:382`): `entrega`.
- Frente de caixa (`public/painel/frente.js`):
  - `FR_FORMAS` e `FR_ICONES` pelo cadastro;
  - `janelaReceber` recebe o canal (`:562`): nova venda = `frente`; Contas para receber: mesa = `mesa`, retirada = `balcao`.
- Janela Pagamento (`public/painel/painel.js:1068`), que ganhou `canal` e `antecipado`:
  - botão "Pagamento" do pedido: o canal do pedido, e antecipado só em pedido lançado pela loja (`p.painel`);
  - "Cliente retirou" e convênio: `balcao`.
- Lançar pedido (`public/painel/pedido.js:314` e `:396`): as formas do canal do pedido. O "Já foi pago" é o antecipado e tem "Pago no app". *(Correção no lote 9c: "Pago no app" também aparece no botão "Pagamento" de um pedido lançado pela loja no painel, `painel.js`; não é o único lugar.)*
- Correção do pagamento (`public/painel/caixa.js:1274`): as formas ligadas do canal da venda **mais a forma atual** (corrigir na mesma forma vale mesmo desligada).
- Redivisão (`caixa.js:1399`): as formas da mesa.
- Vendas rápidas: o resumo mostra também as formas novas.
- Os nomes curtos de antes continuam nas 4 formas antigas; as outras usam o nome e o ícone do cadastro.
- Comandas (`public/painel/comandas.js`), cupom (`alertas.js`, via `formaPag`), cupom de teste (`painel.js:1798`) e Movimentações (`public/painel/financeiro.js:59`: `FORMAS_FIN` pelo cadastro; os filtros e o lançamento manual por `formasDoHistorico`).
- `public/compartilhado/js/caixa.js:62`: `FORMAS` pelo cadastro. Lido como lista, dá as formas ligadas do balcão; lido como mapa, dá o nome.
- WhatsApp (`src/whatsapp.js:211`): o nome da forma pelo cadastro.
- **"Entra no caixa"** (`public/compartilhado/js/caixas-receber.js:57`): vale para todas as formas do cadastro (vale, app, "Crédito Stone"), com o nome delas na mensagem. Para o convênio, não aparece.

### A decisão "antigas aceitas mesmo desligadas", revista
- Até o lote 7, dinheiro, Pix, crédito e débito eram aceitos mesmo desligados, porque o garçom e o motoboy mostravam até os desligados.
- **Agora todas as telas listam pelo cadastro, e a forma desligada não aparece.** O servidor (`src/formas.js:121`) aceita só as ligadas.
- Uma **tela antiga em cache** que ainda ofereça uma desligada recebe 400: "{forma} está desligada. Atualize a página e escolha outra forma de pagamento." (`:130`). Nada é gravado. É o caminho seguro: o atendente atualiza e escolhe outra forma, e nenhum dinheiro entra numa forma que o dono desligou.
- **Continua valendo:** a correção na **mesma forma** de uma venda que já entrou, e o relançamento (correção e redivisão) do lote 3b. A venda não some do caixa porque a forma foi desligada depois.

### Testes
- `test/etapa5-telas.test.js` (novo, 2 testes, sem navegador): carrega `dados.js` e `caixas-receber.js` e confere:
  - as formas por canal, sem a desligada e sem o convênio;
  - "Pago no app" só no antecipado;
  - os nomes e ícones pelo cadastro e o servidor antigo;
  - "Entra no caixa" para vale e "Crédito Stone", e nada para o convênio.
- `test/etapa5-lote2.test.js`, `etapa5-revisao-lote2.test.js` e `etapa5-config.test.js`: as expectativas da forma desligada seguem a regra nova.
- **Suíte completa: 468 de 468.**

### Roteiro no navegador
1. Desligue o Crédito em Configurações › Caixa › Formas de pagamento. O crédito some do cardápio online, do garçom, do motoboy, da Frente de caixa, do Lançar pedido e da janela Pagamento.
2. Crie "Crédito Stone" só no balcão e na mesa. Ele aparece na Frente de caixa e no garçom, mas não no cardápio online nem no motoboy.
3. Na Frente de caixa, receba no Crédito Stone. "Entra no caixa" mostra os caixas dele, com o padrão marcado.
4. Ligue "Pago no app" (balcão e entrega, com um caixa). Ele aparece no "Já foi pago" do Lançar pedido e no botão "Pagamento" de um pedido lançado pela loja no painel (correção no lote 9c); não aparece no pedido do cardápio online.
5. Movimentações: o filtro "Forma" lista as formas do cadastro, inclusive as desligadas. Uma venda no Crédito Stone mostra o nome.
6. Corrija o valor de uma venda no Crédito depois de desligar o Crédito: a forma atual continua na lista e a correção passa.

## Etapa 5 · lote 9: telas do serviço e relatórios (local, branch `etapa5`; 469/469 em 06/12; aguardando a conferência no navegador)

### Serviço da mesa nas telas
- **`public/compartilhado/js/comandas.js:36-40`**:
  - `servico(c)`: o `servicoConta` que o servidor manda na conta aberta, com o serviço ligado;
  - `totalComServico(c)`: o que se cobra e o **esperado** do fechamento;
  - `textoServico` ("Serviço (10%)") e `servicoNaConta(mesa, aplicar)`.
- **Garçom** (`public/garcom/garcom.js`):
  - o total das mesas e da conta com o serviço (`:47`);
  - na janela Fechar conta, a linha "Serviço (10%): R$ X · consumo R$ Y" com **Retirar serviço / Incluir serviço** (`:590`, `:738`), só antes do 1º pagamento (depois, a correção é no Caixa);
  - o `esperado` do fechamento passa a ser o total com serviço.
- **Painel › Comandas** (`public/painel/comandas.js:79`, `:162`):
  - o cartão da mesa mostra "Total da mesa · com serviço (10%)" e o botão Retirar/Incluir;
  - o total em aberto e a lista de mesas somam o serviço;
  - o "Fechar conta" do painel abre o garçom embutido (mesmo caminho).
- **Frente de caixa › Contas para receber** (`public/painel/frente.js:805`, `:845`, `:914`): o total da mesa e o esperado com o serviço.
- **Cardápio do cliente (QR da mesa)** (`public/cliente/cliente.js:1119`, `:1341`): a linha "Serviço (10%)" e o total com serviço.
- **Conta impressa** (`public/compartilhado/js/alertas.js:275`): "Consumo" e "Servico (10%)" em linhas à parte; o total, como antes. O cupom fica sem acento, como os outros rótulos.

### Relatórios
- **"A receber"**:
  - na página Caixas, já estava desde o lote 4 (conferido);
  - na aba "A receber", **o filtro de período saiu**: aparece "De hoje em diante (o período não se aplica)" (`public/painel/relatorios.js:130`), e o período personalizado não trava a aba.
- **Formas de pagamento** (`relatorios.js:338-361`):
  - as formas novas têm cor e ícone;
  - no resumo, cada forma com taxa mostra "Taxa · líquido";
  - no fim, "Taxas das formas" e "Líquido das formas";
  - a exportação já tinha Bruto, Taxa e Líquido (lote 3).
- **Serviço por garçom**: a aba e a exportação desde o lote 6 (conferidas).

### Testes
- `test/etapa5-telas.test.js`: mais 1 teste (`comandas.js` sem navegador). O total com serviço é o esperado; serviço retirado e serviço desligado na loja também.
- **Suíte completa: 469 de 469.**

### Roteiro no navegador (com o serviço ligado em Configurações › Caixa › Serviço da mesa, 10%, já incluído)
1. **Garçom:**
   - lance itens numa mesa; o total da mesa já tem o serviço;
   - em Fechar conta, veja "Serviço (10%)"; toque em Retirar serviço, depois em Incluir serviço;
   - feche a conta com dois pagamentos.
2. **Painel › Comandas:** o cartão mostra "com serviço (10%)"; Retirar ou Incluir muda o total.
3. **Frente de caixa › Contas para receber:** a mesa aparece com o total com serviço; receba por ali (sem "A conta mudou").
4. **Cardápio do cliente pelo QR:** "Serviço (10%)" e o total da comanda.
5. **Conta impressa** (Frente, "Imprimir comprovante"): Consumo, Servico (10%) e Total.
6. **Relatórios:**
   - Serviço por garçom;
   - Formas de pagamento com uma forma com taxa (Taxa · líquido);
   - A receber, sem o filtro de período.

### Guias de operação (`docs/operacao`, na `qualidade`): o que precisa mudar quando a Etapa 5 for publicada
- **GUIA-ADMINISTRADOR.md**:
  - aviso do topo (l. 11): tirar formas de pagamento, maquininhas, entrega e serviço do "(em construção)";
  - l. 63: a taxa de entrega fica em Configurações › **Entrega**;
  - l. 135: os relatórios de taxa (Bruto/Taxa/Líquido), "A receber" e "Serviço por garçom" já existem;
  - tabela l. 164: "Loja e entrega" vira **Funcionamento**, mais a linha da aba **Entrega**; as formas saem de lá;
  - l. 170: no Editar caixa, "Formas de pagamento recebidas" vira **"Formas que entram aqui"**;
  - bloco l. 182-190 "Em construção (Etapa 5)": vira o texto definitivo, com Configurações › Caixa › Formas de pagamento (tabela, Nova forma, Editar, "Como mostrar a taxa"), Serviço da mesa ("Ligue só depois de atualizar os celulares dos garçons") e "A receber" na página Caixas;
  - l. 260: "Configurações › Loja e entrega" vira "Configurações › Funcionamento".
- **GUIA-ATENDENTE-CAIXA.md**:
  - l. 11: o aviso "(em construção)" das formas e taxas sai;
  - l. 124: "Pago no app" existe no "Já foi pago" do Lançar pedido e no botão "Pagamento" de um pedido lançado pela loja no painel (lote 9c);
  - l. 144: as formas são as do cadastro (as que o dono ligou);
  - l. 155: várias maquininhas e contas Pix por forma já existem, com o padrão marcado;
  - l. 182: o serviço da mesa na conta existe (Retirar/Incluir, sem motivo);
  - l. 291: a mensagem passa a citar o nome da forma (ex.: "Nenhum caixa aberto recebe Crédito Stone");
  - acrescentar o aviso "{forma} está desligada. Atualize a página".
- **GUIA-GARCOM.md**:
  - l. 11: o aviso "(em construção)" sai;
  - acrescentar o serviço na conta (Retirar/Incluir antes do 1º pagamento) e as formas do cadastro.
- **GUIA-MOTOBOY.md**: as formas que aparecem são as ligadas para a entrega.

### Revisão independente dos lotes 4 e 6 e correções (lote 9b, 06/12; 486/486)

A revisão leu os commits `5e29174` (lote 4) e `67db352` (lote 6). **Não achou erro de centavos nem dinheiro contado duas vezes.** As decisões do dono estão na seção 24 do PLANO, na `qualidade` (`2f022f8`):
- o serviço **conta como venda** (fica como está);
- o **acréscimo não aumenta o serviço**;
- **31/12 não é dia útil**.

Os cenários do revisor viraram `test/etapa5-revisao-l46.test.js`. O teste usa o banco `fomito_e5_teste`; o `fomito_rev46_teste` não foi usado.

**Dinheiro**
1. **Acréscimo** (`src/servicos.js`, `servCobrado`): `min(serviço cheio, rateio)`. Com acréscimo, o serviço fica no valor cheio e o acréscimo vai todo para o consumo. O desconto continua rateado. Teste: a conta de 110 cobrada a 120 dá serviço 10 e consumo 110.
2. **Relatório "Serviço por garçom"** (`src/caixa/relatorios.js`, `servico`): passa a somar a parte do serviço **paga no convênio**, que vem de `dados.pagamentosConvenio[].servico` com os pesos das comandas fechadas no período. Detalhes:
   - só entra com todos os caixas, porque o convênio não está em caixa nenhum;
   - cada garçom tem "no caixa", "no convênio" e o total;
   - a tela mostra "R$ X no convênio" e a exportação ganhou as colunas No caixa e No convênio.

**Função**

3. **"A receber" a cada 3 s:**
   - o índice parcial `caixa_movimentos_a_receber` fica no fim do `schema.sql`;
   - sem nenhuma venda com previsão de hoje em diante, a lista volta vazia depois de uma consulta só, que usa o índice;
   - a página Caixas guarda o resultado por 5 s (`guardar: true`, `src/caixa/receber.js`);
   - o relatório e a rota leem sempre o atual.
   - **Diferença do pedido:** o pedido sugeria pular quando nenhuma forma tem prazo. Em vez disso, a lista é pulada quando não há venda com previsão. Se o dono zerar o prazo depois de vender, as vendas antigas continuam no "A receber".
4. **Trocar o modo do serviço não muda comandas abertas** (`src/servico.js`, `aplicado` e `aoAbrir`):
   - a comanda grava o estado do serviço quando abre com ele ligado (`servicos.js`, em `lancarNaComanda`);
   - a escolha de incluir ou retirar fica sempre gravada (`servicoNaComanda`), e o histórico ganha linha só quando muda; a resposta vem do que foi gravado;
   - `config.mesa.servico.ligadoEm` (`src/loja.js`) marca quando o serviço foi ligado: comanda aberta antes disso não ganha serviço sozinha.
5. **Percentual inválido** (`src/servico.js`, `validar`; `src/rotas.js`, `PUT /config/servico`): responde 400 para percentual fora de 0 a 30% (ou não inteiro em pontos-base), `ativo` que não seja booleano e modo inválido.
6. **Data:**
   - "hoje" é o **dia do calendário** no relatório e na página Caixas (`ponte.resumoDoDia` não usa mais o último dia do turno);
   - o prazo conta da **data real da venda**, a hora do pagamento no fuso da loja (`ponte.espelhar`).
7. **Devolução de outro dia** (`src/caixa/receber.js`, `SEM_DEVOLUCAO`):
   - a venda que teve saída de estorno no mesmo pedido e na mesma forma **sai** do "A receber";
   - ela aparece à parte, em `devolvidas` (cartão "Fora: com devolução" na aba).
   - **Por que tirar, e não subtrair:** a maquininha estorna ou desconta, e o dinheiro devolvido já saiu do caixa. Prometer esse valor seria o erro perigoso. Subtrair só o devolvido poderia dar um número que não bate com o extrato (estorno parcial, em outro dia).
8. **Garçom renomeado:**
   - a rodada grava o `login` de quem lançou;
   - os pesos e as partes do serviço levam o `usuario`; nas rodadas antigas, ele vem da equipe pelo nome;
   - o relatório agrupa pelo login e mostra o **nome atual** (decisão da seção 8).
9. **31/12** é feriado bancário (`src/caixa/dinheiro.js`, `FIXOS`).

**Texto e privacidade**
10. **Celular do cliente** (`servicos.js`, `comandaDaLinha`): fora da equipe, a comanda vai sem `servicoPor` e sem o histórico de quem incluiu ou retirou o serviço (só `servicoMesa.aplicado`).
11. **"Serviço (10%)" fixo** em "Meus pedidos" do cliente (`public/cliente/cliente.js`): passa a usar o percentual da comanda (`servicoBp`). O lote 9 não tinha resolvido esta linha.
12. **Relatório de formas**: os lançamentos contam com `count(DISTINCT ref)`. Um pagamento conta uma vez, mesmo com as linhas de consumo, taxa de entrega e serviço.

**Testes**
- `test/etapa5-revisao-l46.test.js` (novo):
  - feriados e Páscoas de 2024 a 2038, Carnaval em ano bissexto e a virada de ano com o 31/12;
  - 3 formas com desconto de 7%; acréscimo; convênio no relatório; garçom renomeado; contagem do relatório de formas; privacidade do cliente;
  - modo trocado com a comanda aberta; comanda aberta antes de ligar; o 400 do percentual; pesos com login;
  - o índice; o "A receber" vazio e o hoje do calendário; a devolução de outro dia; o resultado guardado.
- `test/etapa5-receber.test.js`: o 31/12 na lista de feriados e a data da venda pela hora do pagamento.

### Revisão independente dos lotes 3b a 9 e correções (lote 9c, 06/12; 495/495)

A revisão leu os lotes 3b, 3c, 7, 8 e 9. Os cenários do revisor (`rev789-achados`, `rev789-deadlock` e `vm-nomes`) viraram `test/etapa5-revisao-telas.test.js` (novo) e dois testes novos em `test/etapa5-telas.test.js`. Os testes usam o banco `fomito_e5_teste`.

**Função (comprovado)**
1. **Correção na mesma forma depois de desligá-la** (`src/formas.js:162`, `formasDosCaixas`). A tela bloqueava e o servidor aceitava.
   - A lista dos caixas que recebem (`ponte.caixasParaReceber`) agora traz todas as formas que não são convênio, também as desligadas. Com isso, "Entra no caixa" da correção encontra o caixa.
   - Quem decide se a forma pode ser recebida continua sendo `conferirForma` e `destinoDoPagamento`. Pagamento novo numa forma desligada recebe 400.
   - Ao abrir o recebimento, a forma combinada só vem marcada se ainda vale no canal. Se não vale, nenhuma forma vem marcada e aparece o aviso **"A forma X foi desligada; escolha outra."**. Isso vale:
     - no motoboy (`public/motoboy/motoboy.js:330` e `:382`);
     - na janela Pagamento do painel (`public/painel/painel.js:1064` e `:1144`), que atende o botão "Pagamento", o "Cliente retirou" e o "Já foi pago".
   - Em Receber do convênio, o Pix é só a sugestão. Se estiver desligado, a janela abre sem forma e sem aviso (`public/painel/convenios.js:269`, `avisarForma: false`).
2. **Subida depois da versão anterior** (`src/formas.js:508`, `acertarCaixasDaVersaoAnterior`, chamada por `preparar` em `:532`). Antes, "o cadastro manda" apagava o que a versão anterior tinha feito nos caixas. Agora, antes de refazer o "recebe":
   - um caixa **desativado ou excluído** que ainda está em formas sai delas. Se era o padrão de uma forma, ela volta a "Caixa de quem recebe";
   - um caixa **ativo** que não está em forma nenhuma e tem "recebe" (criado ou reativado pela versão anterior) **entra nas formas dos grupos que recebe**, como `sincronizarCaixa` faria. O "recebe" dele não é mais zerado;
   - nos caixas que o cadastro já conhece, o cadastro continua mandando;
   - o terminal avisa o que foi tirado e o que foi incluído;
   - subir de novo não muda nada.
3. **Deadlock entre `salvarForma` e um pagamento** (`src/formas.js:274`, `:280` e `:440`).
   - `LOCK TABLE caixa_contas SHARE ROW EXCLUSIVE` virou `SELECT id FROM caixa_contas ORDER BY id FOR UPDATE` (`travarCaixas`). Um pagamento que já travou a linha do caixa termina, e a edição espera por ele.
   - Se o PostgreSQL ainda apontar deadlock (40P01), a edição tenta de novo uma vez (`txComCaixas`). A tentativa desfeita não grava nada, nem a auditoria.
   - `preparar` usa as mesmas travas.
4. **Forma vazia aparecia como "null"** (`public/compartilhado/js/dados.js:40`).
   - `NOMES_FORMAS` devolve `undefined` para código vazio ou desconhecido, como o mapa fixo de antes, e o `|| "-"` de quem lê volta a funcionar.
   - `Fomito.nomeForma` continua devolvendo o código.
   - Onde não havia `||`, ele foi acrescentado: na lista do caixa (`caixa.js`) e na Frente (`frente.js:625` e `:667`).

**Provável**

5. **P2 · Vale e app no fechamento** (`public/painel/caixa.js:1160` e `:1187`). O saldo `outros` (vale e app) entra em `temOutros` e no valor. O rótulo virou **"Destino do cartão, do Pix e dos vales"**. O servidor (`ponte.outrosDoCaixa`) já levava o grupo `outros`.
6. **P3 · "Pago no app" numa correção** (`src/servicos.js:383`). A correção para uma forma do tipo `app` é recusada quando o pedido não foi lançado pela loja no painel, com o mesmo 400 do botão "Pagamento". A janela Corrigir só oferece "Pago no app" nesse caso (`caixa.js:1277`).
7. **P4 · Forma no cardápio online** (`src/formas.js:416`, `lerForma`).
   - Com o canal online, a forma precisa valer também na entrega e no balcão, porque o pedido do cardápio pode ser entrega ou retirada.
   - Sem isso, o servidor responde 400 "Para aparecer no cardápio online a forma precisa valer também na entrega e na retirada.".
   - A tela confere antes e explica a regra embaixo dos canais (`public/painel/formas.js`).
8. **P5 · Lançar pedido** (`public/painel/pedido.js:396` e `:788`). Ao trocar entre entrega e retirada, se a forma escolhida não vale no canal novo, `novo.pag` passa para a primeira forma do canal e o troco é limpo. Antes, a lista mostrava a primeira forma, mas o pedido ia com a forma antiga.
9. **P1:** nada a fazer.

**Segurança (defesa em profundidade)**

10. O nome e o texto da forma são escapados ao montar o HTML:
    - no cardápio online (`public/cliente/cliente.js:858`);
    - no garçom (`public/garcom/garcom.js:643`);
    - no motoboy (`motoboy.js:387`; também o "Cobrar no …" e o "Combinado");
    - na Frente (`FR_FORMAS`, `frente.js:625` e `:667`);
    - na janela Pagamento (as formas, "Forma informada pelo cliente", o título e o subtítulo);
    - na janela Corrigir (`caixa.js:1283`, e o nome da forma no resumo);
    - no Lançar pedido (as opções da forma).

**Texto**

11. `src/formas.js:130`: "A forma {X} está desligada. Atualize a página e escolha outra forma de pagamento.".
12. Fechamento do caixa (`caixa.js:1185`):
    - "Taxa da maquininha descontada" virou **"Taxas descontadas"** (o vale também tem taxa);
    - "O destino recebe o valor já sem as taxas." só aparece quando há a escolha do destino.
13. **Total sem o serviço com o serviço ligado.** O total passa a ser `totalComServico`, com "(com serviço)" quando há serviço, em:
    - Comandas e Pedidos do painel (`public/painel/comandas.js:33` e `:205`);
    - o aviso das mesas abertas no caixa (`caixa.js:970`);
    - "Já na comanda" do cliente (`cliente.js:1163`);
    - a notinha da rodada (`alertas.js:244`), com a linha "Servico (10%)" antes do "Total da comanda".
    - O detalhe da comanda fechada (`comandas.js:405`) mostra Consumo e Serviço antes do Total.
14. **Frente de caixa, conta da mesa** (`frente.js:419` e `:1245`):
    - Consumo e Serviço aparecem em linhas à parte;
    - com a conta reservada, **Retirar/Incluir** fica ao lado do serviço (o mesmo `servicoNaConta` do painel, sem motivo);
    - o resumo da janela Receber também separa as duas linhas (`:1039`).
15. **Cupom da conta com o rótulo renomeado** (`alertas.js:297`). Com o serviço e um desconto, se o dono chamou o total de "Subtotal", a linha antes do ajuste vira **"Total da conta"**. Antes ficavam duas linhas "Consumo".
16. **Convênio em Configurações** (`public/painel/formas.js:87` e `:109`):
    - "Onde aparece" e "Forma ativa" saem da janela, com o aviso "O convênio é controlado em Convênios.";
    - a tela manda só o nome;
    - o servidor também mantém `ativa` e `canais` do convênio (`src/formas.js:445`).
17. **Relatório do lote 8 corrigido:** "Pago no app" também existe no botão "Pagamento" de um pedido lançado pela loja no painel. O texto do lote 8, o roteiro e a nota do guia do atendente foram ajustados.

**Testes**
- `test/etapa5-revisao-telas.test.js` (novo, 3 testes):
  - F1: a correção na forma desligada passa na tela e no servidor; a venda nova recebe 400 com o texto novo;
  - P3: "Pago no app" na correção é recusado no pedido do cardápio e aceito no do painel;
  - P4 e convênio: os canais do online e o convênio, que só muda o nome;
  - F2: caixa criado, caixa desativado (padrão do Pix), "recebe" mudado e caixa reativado pela versão anterior; subir duas vezes não muda nada;
  - F3: o cenário do revisor termina sem 40P01. Nele, o pagamento travou a linha do caixa e o dono edita o Débito para entrar nesse caixa;
  - nova tentativa: um 40P01 simulado tenta de novo uma vez, e a tentativa desfeita não deixa auditoria.
- `test/etapa5-telas.test.js`, 2 testes novos (sem navegador):
  - `NOMES_FORMAS[null]` e código desconhecido dão `undefined`;
  - o cupom da conta com serviço, desconto e "Subtotal" renomeado tem um "Consumo" só;
  - a notinha da rodada mostra o serviço.
- `test/etapa5-lote2.test.js`: o texto novo da forma desligada.
- **Suíte completa: 495 de 495.**

**Roteiro no navegador**
1. Faça uma venda rápida no Crédito, desligue o Crédito e corrija o valor dessa venda. "Entra no caixa" mostra a maquininha e a correção passa.
2. Faça um pedido de entrega no Crédito, desligue o Crédito e finalize no motoboy. Aparece o aviso "A forma Cartão de crédito foi desligada; escolha outra." e nenhuma forma vem marcada. Repita no "Cliente retirou" e no botão "Pagamento".
3. Feche um caixa com vale. O destino diz "Destino do cartão, do Pix e dos vales", com o valor do vale somado. Com taxa, aparece "Taxas descontadas".
4. Em Configurações › Caixa › Formas de pagamento, marque só "Cardápio online" e "Mesa" numa forma: a tela recusa e explica a regra. Abra o Convênio: só o nome pode ser editado.
5. No Lançar pedido, escolha uma forma que só vale na entrega e troque para retirada. A forma muda para a primeira da retirada.
6. Com o serviço ligado, abra uma mesa na Frente de caixa:
   - Consumo e Serviço aparecem em linhas à parte;
   - Retirar e Incluir mudam o total;
   - confira o total "com serviço" em Pedidos, em Comandas, no aviso do caixa, no "Já na comanda" do cliente e na notinha da rodada.
7. Imprima a conta de uma mesa com serviço e desconto, com o rótulo do total renomeado para "Subtotal". Deve haver uma linha "Consumo" só.
## Lote 3 · Telas e rede · 3A, 3B e 3C (local, branch `lote3`; aguardando a conferência no computador e nos celulares)

**Plano:** `LOTE3-TELAS-E-REDE-PLANO-TECNICO.md`. **Decisões do dono:** `PLANO-CAIXA-E-CONFIGURACOES.md`, seções 18 e 20 (Web Push fica no backlog; celulares da equipe: Samsung, Motorola e iPhone; sem internet, a contingência é o papel).

### 3A · Conexão e indicador

**Problema.** Nenhuma tela avisava quando a rede caía: as buscas falhavam em silêncio e a tela parecia viva. O envio não tinha prazo, então um POST pendurado travava todos os botões sem mensagem. O aviso em tempo real (SSE) não voltava depois de um 502 e não percebia uma conexão morta. Uma resposta antiga podia sobrescrever uma nova.

**O que mudou.**
- **`public/compartilhado/js/rede.js` (novo):** as regras puras da conexão, testadas no Node.
  - Prazos: GET 10 s, envio 20 s, envio grande 90 s (cardápio, configurações, anexos, corpo acima de 200 KB).
  - Recuo nas falhas: 2, 4, 8 e 15 s (30 s no cardápio do cliente), com variação de ±20 %. Volta ao normal no primeiro sucesso.
  - Saúde da conexão: `ok`; `instavel` com 2 falhas seguidas; `sem` com 3 falhas ou quando o aparelho avisa que está sem rede. Uma falha só (troca de Wi-Fi para 4G) não mostra nada.
  - Fila de uma busca por vez e número de sequência (resposta antiga é descartada).
  - Rotas críticas: pedido novo, pagar, entregar, avançar, cancelar, saída para entrega, rodada da mesa, fechar e cancelar conta, abrir e fechar caixa, venda rápida, convênio (receber e estornar), movimentos e repasses do caixa, venda e desfazer da Frente de caixa.
  - Textos da faixa e das mensagens.
- **`public/compartilhado/js/api.js`:**
  - Toda chamada tem prazo (AbortController). Os erros vêm marcados: `naoEnviado` (nada saiu do aparelho), `semResposta` (saiu e a resposta não veio), `status` e `respondeu` (a mensagem é do nosso servidor e não do proxy).
  - **Sem internet, nenhum envio sai:** "Sem conexão com a internet. Nada foi enviado. Confira a rede e tente novamente."
  - Com a conexão caída, as rotas críticas fazem antes uma busca rápida de 5 s em `/saude`. Sem resposta: "Sem conexão com o servidor. Nada foi enviado. Confira a rede e tente novamente."
  - Envio sem resposta no prazo, ou 502/503 do proxy: "Sem resposta do servidor. A operação pode ter sido registrada. Confira a tela antes de repetir." A tela busca o estado na hora.
  - `sincronizar()` faz uma busca por vez. Quando a sessão parece ter caído e não caiu (`sessaoCaiu`), a busca repete **dentro da mesma vez** (antes chamava `sincronizar()` de novo, o que com a fila travaria a tela para sempre; há teste específico).
  - Busca periódica com agenda: 3 s; 20 s com o aviso em tempo real ligado; recuo nas falhas. Voltar para a tela, a rede voltar, a página voltar do histórico e "Tentar agora" buscam na hora.
  - Vigia do aviso em tempo real: recria a conexão quando ela fecha de vez (ex.: 502 na publicação) ou fica muda por mais de 45 s, com recuo entre as tentativas.
  - Faixa fixa no topo (`role="status"`), com CSS próprio. Atributo `data-conexao` no `<html>` e evento `fomito:conexao`. O topo do garçom, do motoboy, do painel no celular, o menu do painel, a comanda do garçom, as abas do cardápio e o aviso rápido (toast) descem o tamanho da faixa.
    - "Conexão instável. Tentando novamente… Última atualização às 19:40."
    - "Sem conexão. As informações podem estar desatualizadas desde 19:40." e o botão **Tentar agora**.
    - "Conexão restabelecida. Informações atualizadas às 19:42." (some em 5 s).
    - "Nova versão do sistema. Toque para atualizar." e o botão **Atualizar** (quando a versão publicada muda com a tela aberta).
  - Abertura: sem resposta, tenta de novo sozinha (2, 4, 8 e 15 s) e mostra "Sem conexão com o servidor. Tentando novamente…" na tela de carregamento. Depois de 5 tentativas, a tela de erro abre sozinha quando a rede volta.
  - `acao()` atualiza a tela também no erro (ex.: outro aparelho já fez a operação).
  - `Fomito.api(metodo, url, corpo, { semTravar, manter, prazo })` para a Frente de caixa usar quando a Etapa 3 e a 3A estiverem juntas. `tempo` vale como `prazo` (nome usado pela Frente na Etapa 3). `manter` usa `keepalive`, sem prazo.
  - `Fomito.conexao`: `estado`, `ultimaAtualizacao` e `tentarAgora()`.
- **`src/avisos.js`:** o servidor troca o comentário `: ping` de 25 s, que o JavaScript não via, pelo evento `oi` ao conectar e a cada 20 s. O intervalo é configurável no teste (`configurar`).
- **`src/estado.js`:** `/estado` traz `sistema`, um resumo de 10 caracteres da versão publicada (commit do Render ou versão do `package.json`). O commit em si não aparece.
- **Os 5 `index.html`:** uma linha `<script src="../compartilhado/js/rede.js">` antes do `api.js`.

**Testes (sem banco).**
- `test/lote3-rede.test.js`: prazos, recuo e limites, saúde, fila, sequência, agenda com `mock.timers`, vigia, rotas críticas e textos sem exclamação.
- `test/lote3-avisos.test.js`: `retry`, `oi` com intervalo configurável, `mudou` e limpeza ao fechar.
- `test/lote3-api-navegador.test.js`: o `api.js` roda num navegador simulado (`node:vm`). Cobre:
  - a busca repetida depois de `sessaoCaiu` termina (com a recursão antiga, o teste acusa "travou");
  - sem internet nada é enviado;
  - rota crítica confere antes;
  - "sem resposta" e 502 do proxy;
  - `acao()` busca no erro;
  - `semTravar` e `manter`;
  - abertura que tenta de novo;
  - aviso de versão nova.

**Riscos.**
- O prazo de 20 s pode marcar como "sem resposta" um envio lento que foi gravado. A mensagem pede para conferir a tela, e a 3C (chave de envio) entra antes da publicação.
- A faixa desloca o topo pelos seletores conhecidos de cada tela. Depois da revisão, as folhas e janelas (`.sobreposicao`) também descem o tamanho da faixa.

### 3B · Avisos no Android, sem push

**Problema.**
- No Chrome do Android, `new Notification()` lança erro, então a notificação do garçom e do motoboy **nunca aparecia**.
- O Chrome ignora `vibrate` com a página escondida.
- O ícone era SVG, e o Android pede PNG.
- A `tag` fixa "pronto" do motoboy trocava a notificação anterior sem tocar.
- Não havia Service Worker, manifest nem Wake Lock.

**O que mudou.**
- **`public/sw.js` (novo, mínimo):**
  - só `install` e `activate` (`skipWaiting` e `clients.claim`) e `notificationclick` (volta para a tela que avisou ou abre a tela);
  - **sem handler de `fetch`**: nada fica guardado no aparelho;
  - registrado só no garçom e no motoboy, com o escopo da própria tela (`/garcom/` e `/motoboy/`), então não controla o cardápio nem o painel;
  - para remover no futuro, basta publicar um `sw.js` que chama `self.registration.unregister()`.
- **`public/compartilhado/js/alertas.js`, seção 4 (avisos):**
  - `avisar()` usa `registration.showNotification` com `renotify: true`, `tag` por pedido ou mesa, ícone PNG, selo PNG para a barra do Android e `data.url` da tela;
  - `new Notification` fica só como reserva no computador;
  - a vibração direta só acontece com a tela à vista (escondida, quem vibra é a notificação);
  - o som é retomado (`resume`) ao voltar para a tela;
  - **"Manter a tela acesa"** (Wake Lock): desligado por padrão, guardado no aparelho e pedido de novo a cada volta para a tela;
  - **quadro de avisos honesto** (`Fomito.alertas.quadroAvisos`). Mostra:
    - Som: liberado, ou "Toque em qualquer lugar da tela para liberar";
    - Notificação: permitida, bloqueada, ainda não permitida (com o botão **Permitir notificação**) ou indisponível;
    - Tela acesa: caixa **Manter a tela acesa**;
    - os botões **Enviar aviso de teste** e **Testar em 10 segundos** (para conferir com outro aplicativo aberto);
    - as explicações: como liberar a notificação no Android (no Chrome ou no app instalado); no iPhone, "os avisos chegam só com esta tela aberta"; com a tela bloqueada, o aviso chega ao desbloquear (textos ajustados na revisão, abaixo).
- **`public/garcom/garcom.js` (seção 7) e `public/motoboy/motoboy.js` (seção 9):** usam o quadro novo. No motoboy, a `tag` agora é por pedido (`pronto-1001`).
- **Apps instaláveis:**
  - `public/garcom/manifest.webmanifest` ("Garçom") e `public/motoboy/manifest.webmanifest` ("Entregas"), cada um com o próprio `id`;
  - linhas de manifest, ícone e `apple-touch-icon` nos dois `index.html`.
- **Ícones PNG** em `public/compartilhado/img/`, gerados a partir do `simbolo.svg` com o `sharp` que já estava no `node_modules` (dependência do Baileys), sem baixar nada:
  - `icone-192.png` e `icone-512.png`;
  - `icone-mascaravel-512.png` (Android recorta em círculo);
  - `icone-apple-180.png`;
  - `icone-selo-96.png` (barra de notificações).

**Testes (sem banco):** `test/lote3-avisos-celular.test.js`. O `alertas.js` e o `sw.js` rodam num celular simulado (`node:vm`). Cobre:
- notificação pelo Service Worker com tag, renotify, PNG e endereço;
- reserva no computador;
- vibração só com a tela à vista;
- Service Worker só no garçom e no motoboy;
- quadro em cada estado, inclusive iPhone;
- "Manter a tela acesa" e som retomado;
- aviso de teste;
- `sw.js` sem `fetch`;
- manifests e ícones (PNG e tamanhos).

**Limites que continuam (decisão do dono: Web Push no backlog).**
- Com a tela bloqueada, o Android congela a página e nada toca até desbloquear. "Manter a tela acesa" (de preferência no carregador) é a saída na v1.
- Economia de bateria agressiva (Samsung, Xiaomi) pode fechar o Chrome em segundo plano.
- No iPhone, a notificação só funciona com o app instalado na tela de início (iOS 16.4 ou mais novo).

### Revisão independente (07/12)

A revisão não achou nada que trave a tela. Achou 3 defeitos de função, com prova, e alguns ajustes. As provas do revisor viraram testes do repositório (nos três arquivos `lote3-*` que já existiam).

**Defeitos corrigidos.**
1. **A busca pedida pelo aviso em tempo real era cancelada.** Quando o "mudou" chegava enquanto outra busca terminava, o `sucesso()` dessa busca trocava a busca de 40 ms pela reserva de 20 s, e a tela atrasava até 20 s.
   - Correção: a agenda (`rede.js`, `criarAgenda`) ganhou a marca `urgente`. `agora()` liga a marca; `sucesso()` e `falha()` não trocam uma busca urgente pendente; a marca sai quando a busca roda.
2. **O quadro dizia "Toque em qualquer lugar da tela para liberar" depois do toque.** O estado do áudio só muda depois do `resume()`, que é assíncrono.
   - Correção: o quadro é refeito quando o áudio muda (`onstatechange` e o fim do `resume()`).
3. **"Manter a tela acesa" podia ficar presa.** Ligar e desligar rápido deixava a tela acesa com a caixa desmarcada.
   - Correção: um pedido de trava por vez; a trava que chega depois da caixa desmarcada é solta na hora; o `release` de uma trava velha não apaga a atual.

**Ajustes.**
- **O primeiro clique no quadro podia se perder.** O quadro era refeito entre o toque e o clique. Agora ele só é refeito depois do clique (ou em 1,5 s, sem clique).
- **A faixa cobria o topo das folhas e janelas.** Agora `.sobreposicao` também desce o tamanho medido da faixa.
- **iPhone.** O texto passou a ser: "No iPhone, os avisos chegam só com esta tela aberta. Com outro app aberto ou a tela bloqueada, não há aviso." O botão "Testar em 10 segundos" não aparece no iPhone.
- **Android.** A nota de como liberar a notificação só aparece no Android. No app instalado, o caminho é "Configurações › Apps › Garçom (ou Entregas) › Notificações".
- **Aparelho dizendo "sem internet".** O Chrome às vezes erra. Agora o envio confere o servidor (`/saude`, 5 s) antes de recusar, e a faixa não pisca.
- **Só "sem resposta" conta como falha de rede.** Um erro de JavaScript da tela ao aplicar o estado não vira mais "Sem conexão".
- **Rotas críticas** também incluem: juntar e redividir no caixa, ajuste e edição do pedido, tirar item da rodada, acrescentar na Frente, ajuste da sessão do caixa e edição de movimento (`PUT`).
- **Navegador sem AbortController.** A espera desiste no prazo com uma reserva (`Promise.race`).
- **`acao()`.** Os botões voltam assim que o servidor responde. A busca do estado continua, e quem chamou recebe a tela já atualizada.
- **Leitor de tela.** A faixa (`role="status"`) é criada vazia na abertura, porque a região `aria-live` precisa existir antes do primeiro aviso.
- **Painel no computador** (sem tela de toque): "Nova versão do sistema. Atualize a página."

**Mantido.** O prazo de 20 s continua sem chave de envio; a 3C resolve isso antes da publicação.

### Junção com a `qualidade` (07/12)

`git merge qualidade` dentro da `lote3`. A `qualidade` estava em `88da09e`: a Etapa 3 inteira (`9c47e17`) e mais três commits de documentação.

- **`api.js`:** ficou o lado `lote3`. A Etapa 3 tinha acrescentado `tempo`, `semResposta` e `respondeu`, e o `api.js` do Lote 3 já tem os três com o mesmo sentido. Há teste com a regra da Frente (`frServidorRecusou`) em `test/lote3-api-navegador.test.js`:
  - prazo pelo `tempo`;
  - 409 com a mensagem do servidor descarta a chave;
  - 404 e 502 do proxy mantêm a chave;
  - 503 do nosso servidor;
  - `naoEnviado`.
- **`alertas.js`:**
  - ficou a seção 4 da `lote3`;
  - a exportação leva as duas listas: `textoCupomConta` e `imprimirConta` (Etapa 3), e `quadroAvisos` e `manterTelaAcesa` (Lote 3);
  - conferido que `alertas.imprimirConta` (`frente.js`) e `alertas.quadroAvisos` (`garcom.js`, `motoboy.js`) existem;
  - o topo da seção de avisos passou a aceitar um contexto sem `location` e `navigator`, porque o teste `etapa3-lote11` carrega o `alertas.js` assim para conferir o cupom.
- **Frente de caixa (`frente.js`, `frEnviarVenda`):** com `err.naoEnviado` (sem internet, ou servidor fora numa rota crítica):
  - a chave da venda fica;
  - a venda **não** vira pendente;
  - aparece a mensagem do `api.js`: "Sem conexão com a internet. Nada foi enviado…".

  Os outros casos continuam como estavam.
- **Texto da Frente corrigido:** "toque em Receber" virou "toque em Confirmar a venda" (o botão que aparece nessa hora tem esse nome). Mudou na mensagem de "sem resposta" e no aviso de venda travada.
- **Estoque:** os testes que cobrem a baixa já ligam `ESTOQUE=1` na `qualidade`.
- Os demais arquivos (`garcom.js`, `estado.js`, `painel/index.html` e este relatório) juntaram sozinhos.

**Suíte depois da junção:** 400/400 (351 da `qualidade` e 49 do Lote 3). Antes da junção, depois das correções da revisão: 309/309.

**Pendente (resolvido, veja o fim desta seção).** A reserva e a liberação da Frente (`frPost`) ainda usavam `fetch` próprio. Passaram a usar `Fomito.api(..., { semTravar, manter })`.

### Roteiro de conferência manual

**Antes.** O celular precisa de **HTTPS** (Service Worker, notificação e Wake Lock não funcionam em `http://` com IP). Use o Render de teste com esta branch ou um túnel HTTPS para o computador. No computador, `http://localhost:3000` serve. Faça Ctrl+F5 em cada tela.

**Chave de envio (3C):** roteiro próprio no fim da subseção 3C, abaixo.

**Computador (Chrome, F12 › aba Rede/Network).**
1. Abra o painel, o garçom e o cardápio. Em Rede, escolha **Offline**.
   - Em até uns 15 s, a faixa vermelha "Sem conexão. As informações podem estar desatualizadas desde HH:MM." aparece com **Tentar agora**.
   - A faixa não cobre o topo do garçom, do motoboy nem do painel no celular (F12 › modo celular).
2. Ainda offline, tente uma ação (ex.: avançar um pedido). Aparece "Sem conexão com a internet. Nada foi enviado. Confira a rede e tente novamente." e nada muda no servidor.
3. Volte para **Sem limitação**. A faixa verde "Conexão restabelecida. Informações atualizadas às HH:MM." some em 5 s.
4. Em Rede, escolha **Slow 3G** (ou um perfil personalizado bem lento). A faixa amarela "Conexão instável…" pode aparecer. Um envio que passar de 20 s mostra "Sem resposta do servidor. A operação pode ter sido registrada. Confira a tela antes de repetir." Confira na tela se a operação entrou antes de repetir.
5. Com o servidor parado por alguns segundos (ou numa publicação no Render), a faixa aparece. Quando o servidor volta, a tela se atualiza sozinha, e o aviso em tempo real volta sem recarregar.
6. Abertura sem rede: com Offline marcado, recarregue a tela. Aparece "Sem conexão com o servidor. Tentando novamente…". Desmarque Offline e a tela abre sozinha.

**Celulares Samsung e Motorola (Chrome).**
1. Entre como garçom (ou motoboy) e toque em **Ativar avisos**. Permita a notificação.
2. Abra **Detalhes** no quadro. Confira Som "Liberado", Notificação "Permitida" e a caixa "Manter a tela acesa".
3. Toque em **Enviar aviso de teste**: a notificação aparece na barra, com o ícone laranja, e o celular toca e vibra.
4. Toque em **Testar em 10 segundos** e vá para outro aplicativo (tela acesa). Em 10 s, a notificação chega. Ao tocar nela, a tela do Fomito volta.
5. Marque **Manter a tela acesa** e deixe o celular parado. A tela não apaga. Troque de app e volte: continua acesa.
6. Instale o app: menu do Chrome › **Instalar app** (ou Adicionar à tela inicial). O ícone "Garçom" ou "Entregas" aparece. Abra pelo ícone e repita o passo 3.
7. Bloqueie a tela, peça para alguém marcar um pedido como pronto e desbloqueie. O aviso chega ao desbloquear. Esse é o limite da v1, sem Web Push.
8. Bloqueie a notificação nas configurações do site e volte. O quadro mostra "Bloqueada" e a explicação de como liberar.

**iPhone (Safari).**
1. No navegador, o quadro mostra a Notificação "Indisponível neste navegador" e a explicação do iPhone. O som toca com a tela aberta.
2. Compartilhar › **Adicionar à Tela de Início**. Abra pelo ícone, toque em **Ativar avisos** e permita. **Enviar aviso de teste** mostra a notificação com o app aberto (iOS 16.4 ou mais novo).
3. Com a tela bloqueada, não há aviso. Isso está escrito no quadro.

### Frente de caixa usa Fomito.api na reserva e liberação (07/12)

- **`frente.js`, `frPost`:** o `fetch` próprio saiu. A reserva, a renovação de 40 s e a liberação passam por `Fomito.api("POST", url, corpo, { semTravar: true, prazo: FR_TEMPO_MS })`. Ganham a conferência de "sem internet", as marcas `naoEnviado`, `semResposta`, `status` e `respondeu`, o cabeçalho do aparelho e a volta ao Portal no 401. A tela não fica "ocupada" a cada renovação.
- **Saída da página (`pagehide`):** a liberação vai com `manter: true`, que no `api.js` é `keepalive` e sem prazo. O `fetch` sai na hora, ainda dentro do `pagehide`, porque `/frente/liberar` não é rota crítica (não há conferência antes). Só com o aparelho sem internet o envio espera a conferência e pode não sair; aí a reserva vence sozinha no servidor em 2 minutos. Não foi preciso `fetch` próprio nem `sendBeacon`.
- **409 da reserva:** igual. "sendo recebida por X" mostra quem está recebendo e o botão **Assumir** do administrador, pela mensagem do servidor.
- **404:** só fecha a conta (ou para a renovação) quando a mensagem é do nosso servidor (`respondeu`). Um 404 do proxy virava "a conta não existe".
- **Sem resposta na reserva:** a tela mostra "Sem conexão com o servidor. Verifique a internet e tente novamente." com **Tentar novamente**, como antes. O texto do `api.js` ("pode ter sido registrada") é para vendas e pagamentos, e a reserva pode ser repetida sem risco.
- **Venda e cobranças:** já usavam `Fomito.acao` com `tempo: FR_TEMPO_MS`. A regra da chave não mudou: a chave só é descartada num 4xx com a mensagem do servidor; com `naoEnviado`, a chave fica e a venda não vira pendente.
- **Teste novo** em `test/lote3-api-navegador.test.js`: `frente.js` não tem `fetch(` próprio, e a liberação com `{ semTravar, manter }` sai no mesmo passo (`keepalive`, sem prazo, sem travar), mesmo com a conexão "sem".

### 3C · Chave de envio contra pedido, rodada e recebimento em dobro (07/12)

**Problema.** Quando a resposta de um envio se perdia ("sem resposta") e a pessoa tocava de novo, o servidor gravava duas vezes:
- `POST /pedidos` (cardápio e Lançar pedido): **pedido em dobro**;
- `POST /comandas/lancar` (QR, garçom e painel): **rodada em dobro na cozinha**;
- `POST /convenios/:tel/receber`: **recebimento em dobro**.

Além disso, "Fechar conta" ia só pelo número da mesa, e uma nova tentativa podia fechar a comanda seguinte da mesma mesa.

**Modelo.** A venda da Frente de caixa (`frenteChave`). A tela manda uma chave por envio e repete a MESMA chave depois de "sem resposta". O servidor devolve o que já gravou. Sem chave (tela antiga), nada muda.

**Servidor (`src/servicos.js`).**
- **Pedido (`criarPedido`, ~638):**
  - a chave vai em `dados.envio = { chave, hash, equipe }`, com índice único parcial `pedidos_envio` no fim do `schema.sql`;
  - antes de conferir de novo horário, itens e caixa, a função procura a chave (`pedidoPeloEnvio`, ~611) e devolve o pedido achado só para o mesmo dono: a equipe, no Lançar pedido, ou o mesmo cliente, pelo celular da conta. Outro dono: 409 "Este envio não pertence a esta conta…" (texto corrigido na revisão);
  - mesma chave com outro conteúdo (hash dos itens, modo, pagamento, endereço e "Já foi pago", como no `frenteHash`): 409 "Este pedido já foi registrado (#N) com outros itens.";
  - duas tentativas ao mesmo tempo: a segunda esbarra no índice (23505) e devolve a primeira;
  - limite de pedidos por hora: o limitador conta primeiro e, só quando ele recusa, um reenvio já gravado passa (`limiteOuReenvio`, `src/rotas.js`; corrigido na revisão);
  - a chave não vai para as telas: `pedidoParaTela` (`src/estado.js` ~13), a resposta do `criarPedido` e, depois da revisão, também as respostas da equipe (`alterarPedido` e o fechamento).
- **Rodada (`lancarNaComanda`, ~1308):**
  - a rodada leva a chave, e as DUAS partes da rodada mista (com e sem cozinha, lote 10 da Etapa 3) levam a mesma;
  - com a comanda travada, se já existe uma rodada com essa chave, a comanda volta como está, sem rodada nova, sem baixa de estoque e sem aviso (~1372);
  - mesa sem comanda com duas tentativas ao mesmo tempo: o 23505 de `comandas_uma_aberta_por_mesa` refaz uma vez, e a segunda vira reenvio;
  - pelo QR, o mesmo limite (o limitador primeiro; `rodadaJaGravada` só quando ele recusa);
  - a chave das rodadas não vai para as telas (`comandaDaLinha`, ~41).
- **Convênio (`receberConvenio`, ~2486):**
  - coluna `chave` em `convenio_pagamentos`, com índice único parcial `convenio_pagamentos_chave` no fim do schema;
  - o reenvio devolve o recebimento gravado (com o devido atual);
  - outro cliente: 409; outro valor ou forma: 409;
  - ao mesmo tempo: o 23505 devolve o primeiro;
  - a gravação ficou em `receberConvenioNovo` (~2516), sem mudar as regras.
- **Fechar conta (`fecharComanda`, ~1611):** a tela manda qual comanda estava vendo. Se não for a aberta, 409 "Esta mesa foi fechada e reaberta. Confira a conta.".
  - **Diferença do plano:** o plano falava no número da comanda, mas a comanda aberta ainda não tem número (ele sai no fechamento). Por isso a identificação é o `abertaEm` da comanda, que as telas já têm.

**Telas.**
- `Fomito.novaChave()` usa o mesmo código do `frChave`, e `Fomito.comChave(nome, corpo, enviar)` está no `api.js` (~643 e ~662).
- A chave fica guardada enquanto o conteúdo não muda. Ela é descartada depois do sucesso e quando o servidor responde 4xx com a mensagem dele. "Sem resposta" e "nada foi enviado" mantêm a chave.
- Nas rotas com chave, a mensagem de "sem resposta" é: "Sem resposta do servidor. A operação pode ter sido registrada. Toque novamente para confirmar: ela não será registrada duas vezes." (`rede.js` ~230).
- **Onde entrou:** nos envoltórios compartilhados, que cobrem todas as telas sem mexer nelas:
  - `pedidos.js` (`criar`): cardápio (`confirmarPedido`) e painel (Lançar pedido);
  - `comandas.js` (`lancar`): QR do cliente (`enviarParaComanda`), garçom (Enviar para a cozinha) e painel (lançar na mesa). A palavra-chave fica fora do conteúdo comparado;
  - `convenios.js`: convênio recebido no painel;
  - `comandas.js` (`fechar`) e `frente.js` mandam o `abertaEm`. Na Frente, o 409 "fechada e reaberta" fecha a janela, como "A conta mudou".

**Testes.**
- `test/lote3c-chave.test.js` (banco, 8):
  - mesma chave em sequência e em `Promise.all` gera 1 pedido (cliente e Lançar pedido);
  - chave de outro cliente ou da equipe dá 409;
  - outros itens dão 409;
  - chave inválida dá 400;
  - sem chave, continua como antes;
  - a chave não aparece no estado (equipe e cliente);
  - rodada com a mesma chave: 1 rodada, inclusive na mesa sem comanda ao mesmo tempo e na rodada mista (nenhuma das duas partes em dobro);
  - fechar com `abertaEm` de outra comanda dá 409;
  - convênio com a mesma chave: 1 recebimento e 1 lançamento no caixa, em sequência e ao mesmo tempo.
- `test/lote3-api-navegador.test.js`: a chave na tela. Mesma chave com o mesmo conteúdo; "sem resposta" e 502 mantêm; sucesso e 4xx do servidor descartam; conteúdo diferente gera chave nova; mensagem nova.

**Suíte:** 410/410 (401 da `qualidade` em `591f392`, mais 9).

**Limite (resolvido na revisão).** Antes, se o caixa fechasse ou um item esgotasse entre a 1ª tentativa e o reenvio da rodada, o reenvio era recusado. Agora a rodada repetida é conferida antes dessas conferências, como no pedido e no convênio.

**Roteiro da 3C (computador, F12 › Rede).**
1. **Cardápio do cliente.**
   - Monte uma retirada e, em Rede, crie um perfil lento (ex.: 30 s de latência) ou marque **Offline** logo depois de tocar em Confirmar.
   - Aparece "Sem resposta do servidor… Toque novamente para confirmar: ela não será registrada duas vezes.".
   - Volte a rede e toque de novo: um pedido só no painel.
2. **Garçom.** Faça o mesmo com "Enviar para a cozinha" numa mesa nova e numa rodada com bebida e lanche. Na cozinha, a rodada aparece uma vez só, e a bebida também.
3. **Painel.** Faça o mesmo com o Lançar pedido, o lançar na mesa e o "Receber" do convênio. O extrato mostra um recebimento só.
4. **Fechar conta.** Abra a conta de uma mesa em dois aparelhos. Feche num deles e abra a mesma mesa de novo. No outro aparelho, tente fechar: aparece "Esta mesa foi fechada e reaberta. Confira a conta.".

### Revisão independente da 3C e correções (07/12)

A revisão confirmou que o servidor deduplica certo. Ela achou **3 defeitos de dinheiro nas telas**, além de ajustes de função, segurança e texto. Os cenários do revisor viraram testes do repositório: `test/lote3c-chave.test.js` (banco) e `test/lote3-api-navegador.test.js` (tela).

**Dinheiro.**
1. **D1 · O "Fechar conta" do garçom reenviado fechava a comanda seguinte da mesa.**
   - Causa: o `comandas.fechar` lia o `abertaEm` do estado ao vivo, na hora do envio. Se a mesa fosse fechada e reaberta com o mesmo total enquanto a resposta se perdia, o reenvio fechava a comanda nova e lançava o pagamento de novo.
   - Correção: o garçom captura o `abertaEm` quando a janela de fechar abre (`garcom.js`, `abrirFechamento`) e o passa por parâmetro. A Frente de caixa já fazia assim.
   - O reenvio agora dá 409 e não lança nada.
2. **D2 · Uma chave antiga reaproveitada engolia um envio legítimo e igual.** Exemplos: as mesmas 2 cervejas 40 minutos depois; dois clientes sem nome no balcão com "Já foi pago".
   - **Na tela,** a chave vencia em 3 minutos depois da última tentativa sem resposta (trocado na segunda revisão, abaixo: com o formulário aberto, ela não vence). Ela é descartada ao fechar a janela de lançar (garçom, Lançar pedido e convênio). Fica também no `sessionStorage`, para resistir a um recarregar da página.
   - **No servidor,** só é reenvio o pedido, a rodada ou o recebimento com menos de 10 minutos. Depois disso, a mesma chave dá 409 "Este envio é antigo. Confira e lance de novo.", a tela descarta a chave e o próximo toque lança normalmente.
   - **Em todas as telas** (garçom, QR, Lançar pedido, convênio e cardápio do cliente), quando o servidor devolve o que já estava gravado, aparece "Já estava registrado (#N às HH:MM). Confira antes de lançar de novo." no lugar de "enviado" ou "lançado". Na rodada, o "#N" vira o número do pedido da mesa ("2º pedido da mesa 04 às 19:40"), porque a comanda aberta ainda não tem número. No convênio, vira "recebimento #N".
3. **D3 · No Lançar pedido › Mesa, a rodada que abre a comanda gerava chave nova no reenvio.**
   - Causa: a 1ª tentativa ia com o nome e o celular, e o reenvio ia sem, porque a mesa já tinha nome.
   - Correção: o nome e o celular saíram do conteúdo comparado da chave, como a palavra-chave.

**Função.**
- **F1:** no convênio, a chave é procurada de novo depois de travar o cliente. A 2ª tentativa ao mesmo tempo devolve o recebimento gravado, em vez de um 400 falso ("não é possível receber um valor maior").
- **F2:** na rodada, o reenvio é conferido antes do caixa, dos itens (esgotado) e do horário da loja.
  - A leitura é sem trava (só devolve o que já está gravado), com o mesmo acesso da trava: o celular já faz parte da comanda, ou a equipe não precisa da palavra.
  - A trava da comanda não foi colocada antes da do caixa, para não inverter a ordem das travas, o que poderia travar duas operações uma esperando a outra.
- **F3:** coberto pelo aviso "Já estava registrado".

**Segurança e texto.**
- A chave precisa ser texto (`typeof chave === 'string'`). Lista, objeto ou número dão 400.
- O `envio` saiu das respostas da equipe (`alterarPedido` e o fechamento).
- No limite de pedidos, o limitador conta primeiro, e a chave só é consultada quando ele recusa.
- **T1:** no convênio, a janela de pagamento envia com ela aberta. Com "sem resposta", ela continua aberta, com os campos, para tocar de novo (`janelaPagamento` com `enviar`, `painel.js`).
- **T2:** "não pertence a este aparelho" virou "não pertence a esta conta".

**"Já foi pago" no Lançar pedido.**
- A sugestão era travar os campos depois de "sem resposta". A solução adotada deixa o caixa e o valor recebido fora do conteúdo comparado da chave.
- Assim, trocar um deles no reenvio manda a MESMA chave, e o servidor devolve o pedido gravado, com o aviso "Já estava registrado". Não há pedido em dobro, e a tela não precisou de um estado novo.
- Trocar a forma de pagamento ou os itens continua sendo outro envio.

**Testes novos.**
- **Banco (7):**
  - **A:** fechar reenviado depois de reabrir com o mesmo total dá 409, sem lançamento;
  - **B:** a mesma rodada 40 minutos depois dá 409 "antigo" e, com chave nova, entra; dentro dos 10 minutos, volta com o número do pedido e a hora;
  - **C:** "Já foi pago" no balcão: a chave antiga dá 409, o 2º pedido entra (e no caixa); ao mesmo tempo, 1 pedido e 1 lançamento; outro caixa ou valor recebido no reenvio devolve o mesmo pedido;
  - **D (F1):** convênio quitado ao mesmo tempo com a mesma chave;
  - **E:** chave só como texto de 8 a 80; reenvio de pedido cancelado devolve o cancelado; texto "esta conta";
  - **F2:** reenvio da rodada com o item esgotado depois;
  - a chave fica fora das respostas da equipe.
- **Tela (4):**
  - validade de 3 minutos, `esquecerChave` e `sessionStorage`;
  - D1 (o `abertaEm` capturado) e D3 (a mesma chave sem o nome e com a palavra);
  - "Já foi pago" com outro caixa;
  - textos de "Já estava registrado".

**Suíte:** 421/421.

**Roteiro (acrescenta ao da 3C).**
1. **Garçom.**
   - Abra "Fechar conta", deixe a rede Offline logo depois de tocar em Confirmar e volte a rede.
   - Em outro aparelho, feche e reabra a mesa com o mesmo consumo.
   - No primeiro aparelho, toque de novo: aparece "Esta mesa foi fechada e reaberta. Confira a conta." e nada entra no caixa.
2. **Cardápio, garçom, Lançar pedido e convênio.**
   - Depois de um "sem resposta", toque de novo: aparece "Já estava registrado (…). Confira antes de lançar de novo.".
   - Feche a janela e lance de novo: entra como envio novo.
3. **Convênio.** Com Offline depois de "Receber pagamento", a janela continua aberta com os valores. Volte a rede e toque de novo.

### Segunda revisão da 3C e correções (07/12)

A segunda revisão confirmou as correções D1 e D3. Ela achou mais dois casos de duplicação, um aviso fraco e três problemas prováveis nas telas. Os cenários do revisor viraram testes do repositório.

**Duplicação.**
1. **A chave vencia em 3 minutos na tela, e um reenvio depois disso duplicava.**
   - Com o formulário aberto, a chave não vence mais (`api.js`).
   - Ela só é descartada no sucesso, num 4xx do servidor ou quando a janela fecha. Passados 10 minutos, quem recusa é o servidor.
   - Ao abrir a página, as chaves guardadas no `sessionStorage` há mais de 10 minutos não voltam.
2. **A rodada reenviada depois de a comanda fechar abria uma comanda nova em dobro.**
   - Se a chave não está na comanda aberta, o servidor procura também nas comandas fechadas há menos de 10 minutos, antes do caixa e dos itens e de novo com a comanda travada (`recusarRodadaDeComandaFechada`).
   - Achando, responde 409 "Esse pedido já entrou na comanda #N, fechada às HH:MM.". Isso vale também se outra pessoa já reabriu a mesa.
   - O `rodadaJaGravada` do limite do QR enxerga essas comandas.

**Aviso.**
3. **O 409 de envio antigo agora diz o que já foi registrado:** "Já foi registrado há mais de 10 minutos (#N às HH:MM). Confira antes de lançar de novo." Na rodada, o rótulo é "2º pedido da mesa 04 às 19:40"; no convênio, "recebimento #77 às 19:40". A tela mostra a mensagem do servidor.
- **Sugestão feita:** no "Já foi pago", o aviso de "Já estava registrado" diz em qual caixa o pagamento ficou, por exemplo "(#1042 às 19:40; pagamento registrado no caixa Gaveta do balcão)". O nome vem do lançamento do pedido no caixa novo.

**Telas.**
4. **Convênio:** a chave compara só o valor, a forma e o desconto, como no "Já foi pago". Mudar o caixa, o valor entregue ou a observação depois de "sem resposta" reenvia o MESMO recebimento.
5. **Fechar a janela durante o envio.**
   - O `Fomito.esquecerChave` não apaga uma chave com envio no ar; ela sai sozinha no sucesso ou no 4xx.
   - Com o envio no ar, a janela não fecha (Esc, fundo e botão fechar mostram "Aguarde: … ainda está sendo enviado."). Vale na janela de pagamento do painel (`janelaPagamento`), na janela de lançar do garçom e no Lançar pedido (fechar, Esc, abrir de novo e editar).
   - Como a janela não fecha, a resposta sempre chega com ela aberta. Por segurança, o Lançar pedido também não quebra se a janela já tiver saído: mostra o toast e atualiza a lista.
6. **Lançar pedido:** Esc e abrir a janela de novo descartam as chaves do pedido e da rodada, menos a que está com envio no ar.

**Testes.**
- **Banco (`test/lote3c-chave.test.js`, 2 novos e 3 atualizados):**
  - **X1:** o reenvio depois de fechar dá 409 com o número e a hora, sem comanda nova. Com a mesa já reaberta por outra pessoa, também dá 409 e a comanda nova não ganha a rodada. Depois de 10 minutos, entra como envio novo.
  - convênio antigo com "recebimento #id";
  - as mensagens novas de "antigo" na rodada e no pedido;
  - o caixa no "Já foi pago" repetido.
- **Tela (`test/lote3-api-navegador.test.js`):**
  - a chave não vence com o formulário aberto (30 minutos), resiste a recarregar a página, não volta guardada há mais de 10 minutos e morre ao fechar;
  - fechar com o envio no ar não apaga a chave;
  - o convênio compara valor, forma e desconto;
  - texto do caixa no aviso.

**Suíte:** 425/425.

## Etapa 4 · Permissões · lote 1 (base, sem mudar comportamento)

Branch `etapa4` (worktree a partir de `qualidade` em `6ce51d4`). Plano: `ETAPA4-PLANO-TECNICO.md`, lote 1. **Nenhuma rota, serviço, `lerSessao` ou tela mudou**: quem entra continua vendo e fazendo exatamente o mesmo. O lote só prepara o banco, o catálogo e as funções que os lotes 2 a 6 vão usar.

**O que mudou**
- **Catálogo** (`public/compartilhado/js/permissoes.js`, novo; o mesmo arquivo no servidor e nas telas, como `caixas-receber.js`):
  - `CATALOGO` (`:30-60`): as 29 chaves da tabela do plano, na mesma ordem, com nome visível e grupo (Telas; Pedidos e pagamentos; Caixa e financeiro; Gestão). A Frente de caixa usa a chave `tela.frente`;
  - `ATENDENTE_PADRAO` (`:66-72`): as 17 chaves marcadas "sim" na coluna "Atendente migrado". "Ajustar a diferença" fica fora; `padraoDoAtendente(atendenteAjusta)` (`:75-76`) devolve o padrão com ela quando a loja tinha ligado `config.caixa.atendenteAjusta`;
  - `TELA_DA_SECAO` (`:79-96`): cada página do painel (`data-secao` de `painel/index.html`) e a chave que a mostra. `dashboard` → `tela.visao_geral`; `caixa` → `tela.caixas`; `contas` (Configurações › Caixa) e `configuracoes` → `tela.configuracoes`;
  - `limpar(lista)` (`:99-102`): deixa só chaves do catálogo, sem repetir, na ordem do catálogo.
- **Banco** (`src/schema.sql:425-442`, não destrutivo, tudo com `IF NOT EXISTS`):
  - tabela `perfis` (`id`, `nome` único, `permissoes text[]`, `teto_ajuste numeric(5,2)` entre 0 e 100, `sistema` único, `criado_em`);
  - em `usuarios`: `perfil_id` (referência a `perfis`, **sem** `ON DELETE`: perfil com gente ligada não pode ser excluído), `permissoes_mais` e `permissoes_menos` (`text[]`, padrão vazio) e `teto_ajuste` (0 a 100). `usuarios.perfil` não mudou.
- **Servidor** (`src/permissoes.js`, novo):
  - `preparar()` (`:80-99`): **uma vez só**, com o marco `permissoes_v1` em `caixa_marcos` e `LOCK TABLE caixa_marcos IN EXCLUSIVE MODE` (o mesmo padrão de `contas.migrarRestaurante`), cria o perfil "Atendente" (`sistema = 'atendente'`) com o padrão e, se a loja tinha `config.caixa.atendenteAjusta` ligado, com `caixa.ajustar_diferenca`. A opção é lida direto do banco, não da memória. **Em toda inicialização**, liga ao perfil do sistema os atendentes ainda sem perfil. Perfil renomeado ou editado não volta ao original;
  - `pode(usuario, chave)` (`:32-39`): admin = sim; tipo que não é atendente = não; com `usuario.permissoes` (lista), consulta a lista; sem a lista, usa o padrão de hoje (`padraoDaLoja`, `:24`, que segue a opção `atendenteAjusta` como `ajustes.podeAjustar`). **Uma chave fora do catálogo gera um erro**, para que uma guarda com nome errado não vire um buraco silencioso;
  - `podeAlguma(usuario, ...chaves)` (`:42-46`), que também aceita uma lista;
  - `efetivas(doPerfil, mais, menos)` (`:49-52`) = `(perfil ∪ mais) − menos`, só com chaves do catálogo; `menos` vence `mais`;
  - `tetoDe(tetoPessoa, tetoPerfil)` (`:57-59`): o da pessoa; se ela não tiver, o do perfil; sem nenhum dos dois, `null`. Zero é um teto (não cai para o do perfil);
  - `daPessoa(id)` (`:65-77`): lê do banco o perfil, as efetivas e o teto da pessoa. O admin recebe todas as chaves; garçom e motoboy, nenhuma; o atendente sem perfil recebe o padrão de hoje com os ajustes dele. A consulta é a mesma que o `lerSessao` vai precisar no lote 2.
- **Inicialização**: `preparar()` é chamada logo depois de `loja.carregar()` em `src/server.js:87` (antes de aceitar requisições) e em `src/setup-db.js:33`.

**Testes** (`test/permissoes-lote1.test.js`, novo, 13 testes):
- **catálogo:** 29 chaves sem repetição, todas com nome e grupo; padrão com 17 chaves, sem "Ajustar a diferença"; toda página do `painel/index.html` tem chave em `TELA_DA_SECAO`; as telas do padrão são exatamente as `SECOES_ATENDENTE` de `painel.js`;
- **esquema:** roda de novo sem erro;
- **migração:**
  - sem `atendenteAjusta`, cria "Atendente" com exatamente `ATENDENTE_PADRAO`; com a opção ligada, cria o padrão mais `caixa.ajustar_diferenca`;
  - rodar duas vezes, ou com dois `preparar()` ao mesmo tempo, não duplica nem o perfil nem o marco;
  - um perfil renomeado e editado não volta ao original;
  - um atendente criado depois da migração é ligado na inicialização seguinte. Quem já tem outro perfil fica nele. Admin, garçom e motoboy não são tocados;
- **equivalência:** com e sem `atendenteAjusta`, para as 29 chaves, `pode({perfil:'atendente'})` sem lista dá o mesmo resultado que o atendente migrado. Também bate com `ajustes.podeAjustar` de hoje. O atendente sem perfil recebe as mesmas efetivas;
- **`pode`:**
  - admin pode tudo (até com uma lista vazia);
  - garçom, motoboy, `null` e um tipo desconhecido não podem nada, mesmo com a lista completa;
  - `podeAlguma` funciona;
  - uma chave errada gera um erro;
- **`efetivas` e `tetoDe`:**
  - `efetivas` respeita `mais` e `menos` (`menos` vence) e ignora chave inventada, nas funções e pelo banco;
  - `tetoDe` usa o teto da pessoa ou, se ela não tiver, o do perfil (zero conta como teto). Um teto acima de 100% o banco recusa;
- **exclusão:** perfil com gente ligada não pode ser excluído (o banco recusa).

**Verificação:** a suíte completa passou com **273 de 273** (260 + 13 novos).

**Para o lote 2 (proteção das rotas, `lerSessao` e estado)**
- ~~O interruptor de Configurações › Caixa muda só a configuração~~ e ~~a Equipe não preenche `perfil_id`~~: os dois pontos foram corrigidos no lote 1b (ver "Revisão independente" abaixo). Quando as guardas passarem a usar `pode()`, o interruptor ainda precisa levar a Equipe › Perfis, como está no plano.
- Se o perfil do sistema for excluído, a ligação da inicialização não faz nada, e os atendentes sem perfil ficam no padrão. O lote 4 decide se o perfil do sistema pode ser excluído.

### Revisão independente (lote 1b)

A revisão do commit `3a27eb6` **aprovou** a equivalência, a idempotência e o `pode()`. Ela também testou entradas estranhas: chave `null`, vazia, em maiúsculas ou `__proto__` geram erro, e um usuário mal formado é negado. Os pontos a corrigir foram estes:

1. **[Segurança latente] O interruptor e o perfil podiam ficar diferentes.** O perfil "Atendente" copiava `atendenteAjusta` só na migração, e o interruptor continuava mudando só a configuração.
   - `ajustes.definirQuem` (`src/caixa/ajustes.js:136-150`) agora faz, numa só transação, duas coisas: `permissoes.acertarAjusteDoAtendente` (`src/permissoes.js:108-114`) põe ou tira `caixa.ajustar_diferenca` do perfil `sistema='atendente'`, e `loja.salvarConfig` grava a configuração. Se a transação falhar, a config da memória é relida do banco.
   - `loja.salvarConfig` (`src/loja.js:197-231`) aceita a transação de quem chama, pela opção `c` (`gravar`, `:188`).
   - Também foi fechado um segundo caminho para a divergência. A tela de Configurações manda a config inteira no `PUT /config`, às vezes com um valor de antes do interruptor. Agora **só o `definirQuem` muda `atendenteAjusta`** (`:224`); nos demais casos fica o valor que já estava.
2. **[Função] Ações do atendente de hoje sem chave no catálogo.** Elas usam a chave da tela onde ficam, em `ROTA_CHAVE` (`src/permissoes.js:116-128`), o começo do mapa "rota → chave" do lote 2. A tabela e as observações estão no `ETAPA4-PLANO-TECNICO.md` (`:89-98`).

   | Rota | Chave |
   |---|---|
   | pausar a loja (`/loja/aberta`) | `tela.pedidos` |
   | mesas e QR | `tela.comandas` |
   | anexar comprovante e ver comprovante | `tela.movimentacoes` |
   | `/clientes/novo` | `tela.clientes` |

   O "ver comprovante" (`GET /financeiro/anexos/:id`) entrou junto com o anexar. Três pontos pedem atenção:
   - **mesas:** mudar a quantidade de mesas talvez mereça uma chave própria; isso é decisão do dono;
   - **cadastrar cliente:** na Frente de caixa, o lote 2 deve aceitar `tela.clientes` **ou** `tela.frente`;
   - **pausar a loja:** o interruptor do topo deve sumir para quem não tem `tela.pedidos` (lote 5).
3. **[Segurança] A Equipe liga o perfil na hora.** `POST /usuarios` (`src/rotas.js:145-155`, agora numa transação) e `PUT /usuarios` (`:185`) chamam `permissoes.acertarTipo` (`src/permissoes.js:94-101`):
   - atendente novo, ou que passou a ser atendente, entra no perfil do sistema;
   - quem continua atendente fica no perfil dele;
   - quem deixa de ser atendente fica com `perfil_id`, `permissoes_mais`, `permissoes_menos` e `teto_ajuste` zerados.
   - Sem o perfil do sistema, a pessoa entra sem perfil (com o padrão de hoje) e é ligada na próxima inicialização.
4. **Fallback de `pode()`.** Sem a lista, só quem **não tem perfil** (`perfilId` nulo ou ausente) usa o padrão de hoje. Quem tem perfil e chega sem a lista é **negado** (`src/permissoes.js:34-42`).
   - Hoje nada manda `perfilId`, então o comportamento não muda.
   - Para o lote 2 ficaram prontos `daLinha()` (`:75-81`) e as colunas `CAMPOS_PESSOA` com a junção `JUNTAR_PERFIL` (`:65-67`). `daLinha()` sempre devolve `perfilId` e a lista; `daPessoa()` passou a usá-la.
   - O plano foi atualizado (`ETAPA4-PLANO-TECNICO.md:109-114`).
5. **Subida.** Em `src/server.js:83-93`, a nova `prepararPermissoes()` envolve `preparar()` num try/catch, como a Etapa 5. Uma falha avisa no terminal, o servidor sobe como antes e tenta de novo no próximo início. O `setup-db.js`, que roda à mão, continua parando no erro.

**Testes** (`test/permissoes-lote1b.test.js`, novo, 9 testes):
- `ROTA_CHAVE`: cada chave está no padrão do atendente, e cada rota existe hoje com a guarda `balcao`;
- `pode()` com perfil e sem lista nega todas as chaves; sem perfil, dá o padrão. `daLinha()` sempre traz a lista;
- `server.js` chama a preparação só dentro do try/catch;
- **interruptor:** em cada passo (migrado, ligado, ligado de novo, desligado, religado), confere a config na memória e no banco, o perfil e `pode` com a lista igual a `pode` sem a lista nas 29 chaves. Também confere que o resultado é igual a `ajustes.podeAjustar`, que o `PUT /config` com a config velha não desfaz o interruptor e que o atendente não consegue mudá-lo (403). Se o interruptor mudar antes da migração, ela copia o valor do banco;
- **`POST /usuarios`:** atendente entra com o perfil do sistema; garçom, motoboy e admin entram sem perfil; usuário repetido continua 409;
- **`PUT /usuarios`:**
  - garçom que passa a atendente ganha o perfil na hora;
  - quem continua atendente fica no perfil próprio, com os ajustes;
  - quem vira motoboy, garçom ou admin fica com tudo zerado;
  - quem volta a ser atendente entra no perfil do sistema, sem nada de antes;
  - o perfil que ficou sem ninguém pode ser excluído;
- **sem o perfil do sistema:** o atendente é criado com o padrão e ligado na próxima inicialização.

**Verificação:**
- testes do lote e vizinhos: `permissoes-lote1`, `permissoes-lote1b`, `caixa-ajuste-diferenca`, `conta`, `fase-c-p6`, `seguranca` e o teste temporário do revisor passaram;
- no teste do revisor, o caso do interruptor agora dá "hoje true, sem lista true, perfil migrado true";
- suíte completa: **282 de 282** (273 + 9 novos).

## Etapa 4 · Permissões · lote 2 (proteção das rotas e serviços, `lerSessao` com permissões e estado filtrado)

Branch `etapa4`.
- Antes do lote, a `qualidade` (`88da09e`, com a Etapa 3) foi juntada no commit `f3b5029`. Os conflitos ficaram assim:
  - `src/loja.js`: `gravar(campos, versaoEsperada, c)` junta o 409 de versão da `qualidade` com a transação da Etapa 4;
  - neste relatório: as seções da `qualidade` vêm primeiro, e a Etapa 4 depois.
- A suíte da junção passou com 373 de 373.

**Regra da publicação mantida:** o atendente migrado responde igual a antes em todas as rotas (matriz de equivalência abaixo). Ninguém perde nem ganha acesso.

**O que mudou**
- **Sessão** (`src/auth.js:61-75`): o `lerSessao` junta o perfil na mesma consulta (`CAMPOS_PESSOA` e `JUNTAR_PERFIL`), sem cache.
  - `req.usuario` passa a levar `perfilId`, `perfilNome`, `permissoes` (sempre a lista, por `daLinha`) e `teto`.
  - Uma mudança de permissão vale na próxima requisição, sem novo login.
- **Guardas marcadas** (`src/auth.js:92-132`): toda guarda leva a marca `.guarda`, que o teste do mapa de rotas lê.
  - `publica`: sem login.
  - `exigir(...tipos)`.
  - `exigirPode(...)`: o administrador, ou o atendente com pelo menos uma das chaves.
  - `exigirTodas(...)`: o administrador, ou o atendente com todas as chaves.
  - `exigirSalao(...)`: o garçom, pela regra fixa; o administrador; ou o atendente com uma das chaves.
  - Uma chave errada numa guarda derruba a subida do servidor.
- **Rotas** (`src/rotas.js` e `src/caixa/rotas.js`): as 132 rotas declaram a guarda. A tabela completa (rota → guarda de antes → guarda nova) está em `test/permissoes-lote2.test.js`.
  - `balcao` e `garcom` viraram a chave da tela ou da ação. Todas essas chaves estão no padrão do atendente.
  - `admin` virou a chave de gestão, que o padrão do atendente não tem:
    - `tela.configuracoes`, `tela.cardapio`, `clientes.reativacao`, `pedidos.desconto`, `avaliacoes.ocultar`, `convenios.gerenciar`, `estoque.gerenciar` e `financeiro.gerenciar`;
    - relatórios: `tela.relatorios` + `caixa.saldos`;
    - conferir: `financeiro.gerenciar` + `caixa.saldos`.
  - Continuam só com o administrador: a Equipe (`/usuarios`) e `PUT /financeiro/ajustes/quem`, porque o interruptor muda o perfil "Atendente".
  - Etapa 3, conforme o pedido:
    - `/frente/vender`, `acrescentar`, `reservar` e `liberar` → `tela.frente`;
    - `/frente/desfazer` e `GET /frente/:num/desfazer` → `pagamentos.corrigir`;
    - `/clientes/novo` → `tela.clientes` ou `tela.frente`;
    - mandar a mesa para o caixa (`/comandas/conta`) segue com a regra de hoje (salão);
    - fechar a conta da mesa → `exigirSalao('tela.comandas', 'tela.frente')`.
  - Mesas e QR → `tela.comandas` (PLANO, seção 21).
  - Escolhas que valem conferir:
    - venda rápida → `tela.frente` ou `caixa.movimentar`; desfazê-la → `pagamentos.corrigir`;
    - tirar item da comanda → `tela.comandas`; cancelar rodada ou comanda → `pedidos.cancelar`;
    - ajuste da diferença: a rota pede `tela.fechamentos`, e o serviço confere `caixa.ajustar_diferenca`, com a mesma mensagem de antes;
    - listas usadas por várias telas do caixa (`/financeiro/contas`, `categorias` e `travas`) → qualquer tela do caixa (`telasDoCaixa`, `src/caixa/rotas.js:16`).
  - Duas conferências por dentro (`src/rotas.js:393` e `:449`):
    - o "Lançar pedido" do painel (`POST /pedidos` com `painel`) pede `tela.pedidos`;
    - lançar na mesa pelo painel (`POST /comandas/lancar`) pede `tela.comandas`.
    - O cliente e o garçom seguem iguais.
- **Serviços** (repetem a conferência; as mensagens ficaram as de antes):
  - `caixa.todos`:
    - `mov.podeVer` e `caixasVisiveis` (`src/caixa/movimentos.js:63-66` e `:281`);
    - `contas.listar` (`contas.js:97`), `repasses` (`:64`) e `revisao.listar` (`:96`);
    - `servicos.podeUsarCaixa` (`:1010`), em "Devolver de";
    - estado (`estado.js:367`).
  - `financeiro.gerenciar`:
    - lançar com data de outro dia e mexer no que não é do dia (`movimentos.js:181` e `:209`);
    - revisar fechamento (`revisao.js:131`);
    - travar e destravar o mês (`travas.js:69` e `:91`);
    - remover comprovante (`anexos.js:95`);
    - assumir o recebimento de outra pessoa (`servicos.js:1650` e `:1677`).
  - `caixa.ajustar_diferenca` (`ajustes.js:30`).
  - Relatórios: `tela.relatorios` + `caixa.saldos` (`relatorios.js:36-38`).
- **Estado filtrado** (`src/estado.js`):
  - `sessao` leva `perfilNome`, `permissoes` e `teto` (`:278`);
  - a configuração completa sai com `tela.configuracoes` (`:283`), e o cardápio completo, com a ficha, com `tela.cardapio` (`:286`);
  - os caixas e os estornos dependem de `caixa.todos` (`:367`);
  - a Visão geral sai com `tela.visao_geral` (`:395`).
- **Sem "Ver saldos"** (`caixa.saldos`):
  - ~~Em `src/rotas.js:30-37`, todas as respostas JSON de quem não tem a chave passam por `permissoes.esconderSaldos`.~~ **Corrigido no lote 2b (F1):** o filtro passou a ser por rota, e o estoque e o saldo inicial do cadastro ficam. Ver "Revisão de segurança do lote 2 e correções", abaixo.
  - No estado, `semSaldosNoResumo` (`:191-198`; `estado.js:387`) também tira os totais do caixa aberto, que somados dariam o esperado: entrou, saiu, abriu com, cartão, Pix, troco, as entradas e saídas do dia e o contado do último fechamento. A diferença depois de confirmar continua (decisão 14).
  - `/financeiro/contas` sai sem o `total` (`src/caixa/rotas.js:21`).
  - As mensagens de erro não dizem o valor: `src/rotas.js:551` usa `mensagemSemSaldo`, que tira, por exemplo, "deveria ter R$ …", "tem R$ …" e "(R$ …)".
- **Perfis prontos** (`src/permissoes.js:21-33` e `:159-169`, marco `permissoes_v2_perfis_prontos`):
  - criados uma vez, sem ninguém ligado:
    - **Gerente:** todas as chaves menos `tela.equipe` e `tela.configuracoes`, com teto de 10%;
    - **Caixa:** `tela.frente`, `tela.pedidos`, `tela.comandas`, `tela.caixas` e `caixa.abrir_fechar`, sem saldos e sem desconto;
  - um perfil apagado ou renomeado não volta;
  - se a loja já tem um perfil com o mesmo nome, fica o dela.
  - ~~Pus o `caixa.abrir_fechar` no Caixa porque "fecha às cegas" pressupõe fechar o caixa. **Confirmar com o dono.**~~ O dono decidiu em 07/12 (PLANO, seção 23): o Caixa também ganha `caixa.movimentar`, `tela.movimentacoes` e `pedidos.cancelar` (lote 2b).
- `src/permissoes.js:17` carrega o banco na hora do uso (o `auth.js` usa o arquivo, e o teste de sessão roda sem banco).
- O plano técnico foi atualizado (`ETAPA4-PLANO-TECNICO.md`, bloco "Servidor" e "Perfis prontos").

**Testes** (`test/permissoes-lote2.test.js`, novo, 12 testes):
- **mapa de rotas:** toda rota tem a guarda declarada como primeiro passo, e ela bate com a tabela fixa. Uma rota nova fora da tabela, ou uma rota da tabela que sumiu, faz o teste falhar. As chaves usadas existem no catálogo;
- **matriz de equivalência:** nas 132 rotas, com e sem "o atendente também faz ajuste", passa quem passava antes, para estes tipos:
  - administrador;
  - atendente migrado;
  - atendente sem perfil;
  - garçom;
  - motoboy;
  - quem não entrou.

  Atendente com perfil e sem lista só passa no que é público ou de qualquer pessoa da equipe;
- **sessão:** traz o perfil e as permissões, no `lerSessao` e no estado;
- **atendente migrado pelas rotas de verdade:**
  - o estado vem sem Visão geral, só com os caixas dele e com saldo;
  - contas, movimentos, sessões, avaliações e travas: 200;
  - relatórios, travar o mês, clientes sumidos, conferir e o interruptor: 403;
- **mudança sem novo login:**
  - tirar a chave do perfil nega na hora (o estado também);
  - liberar só para a pessoa volta a permitir;
  - bloquear vence liberar;
  - ganhar Relatórios vale na hora;
- **sem "Ver saldos":**
  - o estado, `/financeiro/contas`, o extrato, a lista de sessões e a sessão não trazem nenhuma chave de saldo, nem os totais do caixa aberto ou o `total`. **Mas não bastava:** as sessões ainda traziam abriu com, entrou e saiu, que somados davam o esperado. Corrigido no lote 2b (S2), com o teste da dedução;
  - a mensagem de saldo insuficiente sai sem "R$"; quem vê saldos continua vendo o valor;
  - os relatórios dão 403;
- **`caixa.todos` e `financeiro.gerenciar`:**
  - com as chaves, vê o Cofre (nas contas, no estado e no extrato), e travar e destravar o mês funciona pela rota;
  - sem elas, o serviço de travar recusa;
- **assumir recebimento:** o atendente comum recebe 409; com `financeiro.gerenciar`, assume e libera;
- **estado filtrado:** com Visão geral, Configurações e Cardápio, vem igual ao do administrador; o atendente migrado continua com a configuração pública;
- **conferências por dentro:** com só a Frente de caixa, "Lançar pedido" e lançar na mesa dão 403, e a Frente passa;
- **perfis prontos:** as chaves e o teto de cada um, ninguém ligado, roda uma vez, não volta e respeita o perfil da loja.

Também mudaram os testes anteriores:
- em `test/permissoes-lote1.test.js`, a contagem passa a ser só a do perfil do sistema, e o perfil de teste foi renomeado para "Gerente do teste";
- em `test/permissoes-lote1b.test.js`, o perfil foi renomeado, e o teste de `ROTA_CHAVE` passa a conferir a guarda `exigirPode` com a chave, em vez do antigo `balcao`.

**Verificação:**
- suíte completa: **385 de 385** (373 + 12 novos);
- `node --check` em todos os arquivos de `src/`.

**Para os próximos lotes**
- **Lote 3 (teto):** os descontos continuam só com o administrador nos serviços (`SO_ADMIN_AJUSTA`, `regras.podeAjustar`). A rota `/pedidos/:num/ajuste` já pede `pedidos.desconto`, então o Gerente passa na rota e ainda é recusado no serviço até o lote 3.
- **Lote 5 (telas):**
  - o painel ainda usa `SECOES_ATENDENTE` e `ehAdmin`. Uma pessoa do perfil Caixa ou Gerente veria telas com respostas 403 ou sem saldo; por isso os dois perfis ficam sem ninguém até o lote 6;
  - o interruptor "Recebendo pedidos" deve sumir sem `tela.pedidos`;
  - as telas de abrir e fechar precisam tratar a ausência de `saldo`, `esperado` e dos totais;
  - `estado.sessao.permissoes` já está pronto.
- ~~**Ainda passa para quem não vê saldos:** o resumo de vendas do turno e os valores dos pagamentos do dia.~~ **Corrigido no lote 2b (S5, decisão do dono de 07/12):** o resumo sai só com as quantidades, e `/caixa/pagamentos` pede `pagamentos.corrigir`.
- **Mensagens:** as recusas dos serviços ainda dizem "Só o administrador…" (as mesmas de antes). Trocar o texto fica para o lote das telas.

### Revisão de segurança do lote 2 e correções (lote 2b)

Uma revisão independente leu os commits `536bba1` e `f3b5029` e comprovou furos com testes próprios. Os cenários dela viraram testes do repositório (`test/permissoes-lote2b.test.js`). As correções vão por cima do lote 3, sem reescrever os commits revisados.

**Segurança**
- **S1. O `/estado` e as rotas públicas ignoravam o perfil.** Um perfil de lista vazia recebia clientes (com CPF e endereços), pedidos, equipe, mesas, estoque e o resumo do turno.
  - Agora cada parte do estado vai só para quem tem a tela que a usa (`src/estado.js:364-412`). Sem a permissão, a parte vem vazia e a consulta nem é feita.

    | Parte | Vai para quem tem |
    |---|---|
    | pedidos | `tela.pedidos`, `tela.frente` ou `tela.comandas` |
    | comandas e mesas | `tela.comandas` ou `tela.frente` |
    | clientes | `tela.clientes`, `tela.frente` ou `tela.pedidos` |
    | equipe | `tela.equipe` (é o efeito real de "Ver a equipe") |
    | estoque | `tela.estoque` |
    | caixas do dia e onde o pagamento entra | uma tela que recebe ou mexe no caixa |

  - As rotas públicas que também atendem a equipe ganharam a guarda nova `exigirSeEquipe` (`src/auth.js:140-158`), que entra na tabela fixa e na matriz:
    - `/clientes/buscar` e `POST /clientes` → `tela.clientes`, `tela.frente` ou `tela.pedidos` (`src/rotas.js:343` e `:348`);
    - `POST /pedidos` com `painel` → `tela.pedidos` (`:390`);
    - `/comandas/lancar` → `tela.comandas` (`:447`);
    - `/comandas/conta` → `tela.comandas` ou `tela.frente` (`:465`).
  - Sem a permissão, a resposta é 403. O cliente do cardápio (`X-Tela: cliente`) e o garçom seguem como antes. As duas conferências que ficavam por dentro das rotas viraram essa guarda.
  - O atendente migrado não perde nada.
- **S2. O esperado vazava por `/financeiro/sessoes`.**
  - Para quem não vê saldos, as sessões (abertas e fechadas, na lista e no detalhe) saem sem os valores que, somados, dão o esperado. `semSaldosNaSessao` (`src/permissoes.js:188-201`) tira, além do esperado, `abriuCom`, `entrou`, `saiu`, `ficou`, `contado`, `vendido`, `credito`, `debito`, `pix`, `levouCofre`, `cartao`, `troco` e `cedulas`. Ficam a diferença, os motivos e as quantidades.
  - O teste confere que `abriuCom + entrou − saiu` não dá mais conta nenhuma, e que nenhum número da sessão é o saldo; não confere só os nomes das chaves.
- **S3. O detalhe do fechamento não conferia o caixa.** Agora `revisao.detalhe` aplica `mov.podeVer` (`src/caixa/revisao.js:121`); um caixa que a pessoa não vê dá 403.
- **S4. Configurações liberava qualquer caixa para o atendente.**
  - Criar um caixa já liberado ou mudar o campo `atendente` agora pede `caixa.todos`, ou ser o administrador (`src/caixa/contas.js:141-198`).
  - Editar ou excluir um caixa que a pessoa não vê, ou mandar o cartão e o Pix para ele, é recusado (`:142-145`, `:181`, `:238`).
- **S5. Decisão do dono de 07/12 (PLANO, seção 23, na `qualidade`).** Para quem não tem `caixa.saldos`:
  - **Movimentações:** só os lançamentos do dia, do dia da loja (que vira de madrugada) até hoje, e sem os totais (`totais: null`, sem saldo inicial, final ou acumulado). O período pedido é ignorado. O detalhe de um lançamento de outro dia dá 403. A exportação sai sem as linhas de totais. Ver `src/caixa/movimentos.js:308-317`, `:393` e `:412`, e `src/caixa/exportar.js:105` e `:125`.
  - **Resumo do turno no estado:** só as quantidades, sem valores em R$, e o turno sai sem o fundo e as bolsas (`resumoSemValores`, `src/permissoes.js:214`; `src/estado.js:388`).
  - **`/caixa/pagamentos`:** pede `pagamentos.corrigir` (`src/rotas.js:519`).
- **S6.** Fica coberto pelo S1.

**Função**
- **F1. O filtro de saldos é por rota.** O filtro aplicado a todas as respostas apagava o `saldo` do estoque (a quantidade) e o saldo inicial do cadastro.
  - Agora `src/rotas.js:34` só marca `req.semSaldos`. Cada rota do caixa escolhe o filtro dela, com `tirarSaldos('contas' | 'extrato' | 'sessoes' | 'sessao' | 'caixa')` (`src/permissoes.js:224-251`).
  - As rotas com filtro:
    - contas (`src/caixa/rotas.js:21-24`);
    - extrato e detalhe (`:32` e `:60`);
    - sessões (`:71-72`);
    - abrir, fechar e juntar (`src/rotas.js:495-498`);
    - "Devolver de" (`:408` e `:509`);
    - fechamentos antigos (`:523-524`).
  - O `/estado` tira os saldos à parte (`semSaldosNoResumo`). Isso também resolve o custo de varrer o estado inteiro, com até 5.000 clientes.
  - O estoque e o saldo inicial do cadastro ficam.
- **F2. O mapa de rotas desce em todo sub-roteador.**
  - O teste (`test/permissoes-lote2.test.js`, `lerMapa`) agora percorre de forma recursiva toda camada com `handle.stack`, e falha com um sub-roteador não listado.
  - Um teste prova que uma rota fictícia em `r.use('/x', Router())` e uma rota com `r.all` são pegas.
  - Outro teste confere as rotas do `server.js` (`/saude`, `/api/eventos`, `/img/:id` e os redirecionamentos) contra uma lista fixa.
- **F3. Abrir e fechar às cegas** (decisão do dono de 07/12), no módulo novo `src/caixa/contagem-cega.js`:
  - quem não vê saldos e conta errado recebe "Conte de novo (tentativa 1 de 3)", sem o valor e com `codigo: 'recontar'`;
  - antes da 3ª contagem errada, nem com o motivo a contagem é aceita;
  - depois da 3ª, só com o motivo (`codigo: 'motivo'`), e a contagem registrada é a última;
  - toda tentativa (valor, horário e quem contou) fica na auditoria (`contagem_abertura` / `contagem_fechamento`) e na sessão (`dados.contagensAbertura` / `dados.contagensFechamento`);
  - a tentativa recusada é gravada e o erro sai depois do commit (`src/servicos.js:177-220` e `:556-616`);
  - quem vê saldos continua como antes: não bateu, pede o motivo na hora.

**Prováveis e sugestões**
- **P2:** um teste estático confere toda chave literal de `pode`, `podeAlguma`, `exigirPode`, `exigirTodas`, `exigirSalao`, `exigirSeEquipe` e `ve` em `src/`, sem os comentários, contra o catálogo.
- **P3:** dentro da transação de quem chama, `loja.gravar` não mexe mais na memória (`src/loja.js:214`), e o `definirQuem` recarrega depois do commit (`src/caixa/ajustes.js:145`).
- **Mensagens:** `mensagemSemSaldo` mexe só nas mensagens de saldo (`src/permissoes.js:255`). Antes apagava o "(R$ X)" de mensagens que não são de saldo, como "O desconto deve ser menor que o valor do pedido (R$ 45,00)".
- **Texto:** o comentário de `src/server.js:83` foi corrigido.
- **Anotado para o lote 4 (não feito aqui):**
  - proibir apagar o perfil "Atendente" do sistema;
  - não aceitar "atendente sem perfil" como forma de tirar acesso. Hoje um atendente com `perfil_id` nulo cai no padrão completo do atendente (17 permissões; o revisor confirmou).

**Perfil pronto "Caixa"** (decisão do dono de 07/12)
- Passa a ter `tela.frente`, `tela.pedidos`, `tela.comandas`, `tela.caixas`, `caixa.abrir_fechar`, `caixa.movimentar`, `tela.movimentacoes` e `pedidos.cancelar` (`src/permissoes.js:32`). Fica sem `caixa.saldos` e sem desconto.
- O marco `permissoes_v2_perfis_prontos` ainda não foi publicado, então só a definição mudou. Os testes recriam os perfis.

**Testes**
- `test/permissoes-lote2b.test.js` é novo, com 11 testes:
  - P2, sem banco;
  - S1, com o estado do perfil vazio, as rotas públicas da equipe e "Ver a equipe";
  - S2, com a dedução do esperado;
  - S3, S4 e S5;
  - F1, com o estoque e o cadastro;
  - F3, com o fechamento em 4 contagens, a abertura em 4 e a que bate de primeira, além de quem vê saldos;
  - P3.
- `test/permissoes-lote2.test.js` ganhou:
  - o mapa recursivo e os 2 testes novos (sub-roteador fictício e `server.js`);
  - a tabela com as 5 guardas `equipe(...)`;
  - na matriz, o atendente com lista vazia;
  - o perfil Caixa novo.
- Os testes temporários do revisor também rodaram: os cenários que provavam o furo agora falham (A, C e H), e os outros passam.

**Verificação:**
- os testes de permissões e os vizinhos passaram;
- suíte completa: **411 de 411** (398 + 11 novos + 2 novos no mapa).

### Lote 2c · ajuste do F3 (abrir e fechar às cegas)

O dono decidiu que a pessoa **pode** recontar até 3 vezes, não que **tem de** recontar 3 vezes. O lote 2b recusava o motivo antes da 3ª contagem; agora:
- **Contagem errada, até a 3ª:** a resposta (400, `codigo: 'recontar_ou_motivo'`) oferece as duas saídas: "Conte de novo (tentativa N de 3) ou confirme com o motivo da diferença". Com o motivo, aceita já na 1ª ou na 2ª contagem (`src/caixa/contagem-cega.js`, `conferir`).
- **Depois da 3ª contagem errada:** só aceita com o motivo (`codigo: 'motivo'`).
- **Como antes:**
  - a contagem registrada é a última;
  - todas as tentativas ficam na auditoria e na sessão;
  - o esperado nunca aparece, nem na mensagem nem na resposta.

**Teste** (`test/permissoes-lote2b.test.js`, F3):
- **Fechamento:**
  - 1ª e 2ª erradas dão `recontar_ou_motivo`; a 3ª dá `motivo`; a 4ª, com motivo, fecha com a última contagem;
  - as 4 tentativas ficam na sessão e na auditoria.
- **Abertura:**
  - uma errada e, na 2ª, o motivo: abre com a 2ª contagem;
  - errada já com o motivo na 1ª: abre de primeira.
- **Bate de primeira:** fecha sem recontar.
- **Quem vê saldos:** segue como antes.

O plano técnico foi atualizado.

## Etapa 4 · Permissões · lote 3 (teto de desconto)

Branch `etapa4`, por cima do lote 2 (`536bba1`, em revisão independente; não foi reescrito).

**Regra:**
- garçom e motoboy nunca dão desconto nem acréscimo;
- o administrador sempre, sem teto;
- os demais precisam da permissão **"Dar desconto ou acréscimo"** (`pedidos.desconto`), e o desconto vai até o teto em %: o da pessoa ou, se ela não tiver, o do perfil;
- o acréscimo não tem teto em %, mas continua com o limite de **R$ 200 para todos**, inclusive o administrador;
- o atendente de hoje não tem a chave, então continua recebendo "Só o administrador pode dar desconto…". **Ninguém ganha acesso.**

**O que mudou**
- **`src/regras.js`:**
  - `podeAjustar(quem)` (`:138`): garçom e motoboy nunca; os demais por `permissoes.pode(quem, 'pedidos.desconto')`.
  - `conferirTeto(quem, total, cobrado, onde)` (`:155`): quando o desconto (total − cobrado) passa de `arred(total × teto ÷ 100)`, devolve 403 com "O desconto passa do seu limite de 10% (até R$ 4,50 neste pedido). Chame quem tem permissão.". O arredondamento é o mesmo do desconto em %, para 10% exatos nunca serem recusados.
  - `limiteDe(quem, total)` (`:166`): o limite em % e em reais, ou `null` quando não há teto.
  - `conferirAjuste(total, ajuste, por, quem, onde)` (`:170-177`): passa a receber o **usuário**. A ordem das conferências é permissão (403), R$ 200 a mais (400), motivo (400) e teto (403). `quem` ainda pode vir como o texto do tipo (`'admin'`, `'atendente'`), para quem não mudou.
- **`src/servicos.js`:** o teto vale nos nove caminhos.

  | Caminho | Linha | Teto sobre | Texto |
  |---|---|---|---|
  | `corrigirMovimento` | `:352-354` | a parte | "neste pagamento" |
  | `criarPedido` (pago antes) | `:677` | o total do pedido | "neste pedido" |
  | `ajustarPedido` (desconto em valor e em %) | `:764-786` | o total do pedido | "neste pedido" |
  | `pagarPedido` | `:810` | o total do pedido | "neste pedido" |
  | `avancarPedido` | `:864` | o total do pedido | "neste pedido" |
  | `concluirEntrega` | `:1205` | o total do pedido | "neste pedido" |
  | `fecharComanda` | `:1557` | o total da conta | "nesta conta" |
  | `venderNaFrente` | `:1826` | o total da venda | "neste pedido" |
  | `receberConvenio` | `:2430-2431` | o que o cliente devia | "nesta conta" |

  - Na entrega, na prática, só o motoboy (nunca) e o administrador (sem teto) chegam ao `concluirEntrega`.
  - O desconto já dado no botão "Pagamento" (por quem tinha permissão) não é conferido de novo na hora de receber. Um "outro valor" na hora é comparado com o total original, então dois descontos não somam acima do teto.
- **`src/rotas.js`:** as rotas passam `req.usuario`, com o `teto` vindo do `lerSessao`:
  - `POST /pedidos` (`:397`) e `/pedidos/:num/ajuste` (`:403`);
  - `/pedidos/:num/entregar` (`:412`);
  - `/convenios/:telefone/receber` (`:489`);
  - `/caixa/corrigir` (`:503`);
  - `/frente/vender` (`:506`).
  - `pagar`, `avancar` e `fechar` já passavam o usuário.
- **`src/permissoes.js:54`:** sem a lista, `pode()` só consulta a loja para "Ajustar a diferença". Assim, `podeAjustar('atendente')` não carrega a loja nem o banco (o teste sem banco de `pedido-dinheiro` continua igual).
- **Tela** (`public/compartilhado/js/ajuste-valor.js`), só o simples:
  - `permitido()` (`:44`) segue a permissão: administrador; ou `pedidos.desconto` em `Fomito.estado.sessao.permissoes`; garçom e motoboy nunca;
  - `limite(total)` e `textoLimite(total)` (`:51-58`);
  - o bloco "Cobrar outro valor" mostra "Seu limite: até 10% (R$ 4,50)" (`:93`);
  - `problema()` (`:66`) recusa antes de enviar, com o mesmo texto do servidor.
  - Valem nas janelas que já usam o bloco (Pedidos, pagamento, retirada, mesa) e no "Corrigir pagamento" e no desconto do convênio, que já usavam `permitido()`.
  - A janela de desconto em % do botão "Pagamento" e a da Frente de caixa só ganham a permissão (o servidor recusa acima do teto); o limite visível nelas fica para o lote 5.
  - `Fomito.pode` também fica para o lote 5.

**Decisão a confirmar:** quem tem a permissão de desconto num perfil **sem teto definido** não tem limite em % (só os R$ 200 no acréscimo). Os perfis prontos já vêm com teto: o Gerente tem 10%, e o Caixa não tem a permissão. Se o dono preferir que "sem teto" seja "sem desconto", basta mudar `tetoDe` em `src/regras.js:146`.

**Testes** (`test/permissoes-lote3.test.js`, novo, 13 testes):
- **regras:**
  - quem pode: administrador, atendente de hoje, sem perfil, garçom e motoboy, mesmo com todas as chaves;
  - limite exato (R$ 4,50 passa; R$ 4,51 não);
  - "nesta conta", teto de 12,5%, acréscimo sem teto, administrador e perfil sem teto;
  - arredondamento do %;
  - `conferirAjuste` com o usuário (outro valor);
  - R$ 200 a mais para todos;
- **tela** (o `ajuste-valor.js` rodando de verdade):
  - permissão por tipo e pela chave;
  - "Seu limite: até 10% (R$ 4,50)";
  - `problema()` no limite e um centavo acima;
  - bloco escondido sem a permissão;
- **os nove caminhos do servidor, nos três modos:**
  - `ajustarPedido` em **valor** e em **%**, com acréscimo de até R$ 200;
  - **outro valor** em `pagarPedido`, `avancarPedido` (retirada), `criarPedido` (pago antes), `fecharComanda` ("nesta conta"; o garçom nunca), `venderNaFrente`, `corrigirMovimento` ("neste pagamento", sobre a parte; o atendente continua trocando a forma) e `receberConvenio` (sobre o que devia);
  - `concluirEntrega`: o motoboy nunca, o administrador sem teto;
- **pela rota de verdade:** uma pessoa do perfil pronto Gerente recebe 403 com a mensagem a R$ 4,51 e 200 a R$ 4,50. Com o teto só dela (5%), vale o dela na próxima requisição: 403 a R$ 4,50 com "até R$ 2,25" e 200 a R$ 2,25.

**Verificação:**
- testes do lote e vizinhos: `pedido-dinheiro`, `pago-antes`, `etapa3-frente-venda`, `fase-c-equivalencia`, as revisões da Etapa 3 e `permissoes-lote2` deram 133 de 133;
- suíte completa: **398 de 398** (385 + 13 novos).

**Para os próximos lotes**
- **Lote 5:**
  - `Fomito.pode`;
  - o limite visível na janela de desconto em %/R$ do botão "Pagamento" e na Frente de caixa (`frente.js` tem o bloco próprio);
  - trocar "Só o administrador pode dar desconto…" por um texto que sirva também para os perfis.
- **Lote 6:** o campo de teto da pessoa e do perfil na tela Equipe. O banco já aceita de 0 a 100.

## Etapa 4 · Permissões · lote 4 (API da Equipe e dos Perfis)

Branch `etapa4`, por cima do lote 2c (`e55ebd9`).

**Regra:** gerir a Equipe e os Perfis é **só do administrador** e não é uma permissão delegável. Uma pessoa do painel com todas as chaves do catálogo continua recebendo 403.

**O que mudou**
- **Rotas** (`src/rotas.js:146-150`, guarda `admin`). As cinco rotas novas entraram na tabela fixa do mapa de rotas, com o "antes" `nova-admin` (só o administrador passa).

  | Rota | O que faz |
  |---|---|
  | `GET /usuarios` | a Equipe com o acesso de cada um: perfil, efetivas, liberadas, bloqueadas e o teto próprio, sem senha |
  | `GET /perfis` | os perfis, com quantas pessoas cada um tem, mais o catálogo e os grupos para a tela |
  | `POST /perfis` | cria um perfil |
  | `PUT /perfis/:id` | edita um perfil |
  | `DELETE /perfis/:id` | exclui um perfil |

- **Validações dos perfis** (`src/permissoes.js:153-250`):
  - nome de 2 a 40 letras e único (repetido: 409);
  - só chaves do catálogo (chave desconhecida: 400) e pelo menos uma `tela.*` (400);
  - teto maior que 0 e até 100 (aceita "12,5"), e só com `pedidos.desconto` (400).
- **Excluir** (`:237-249`):
  - perfil com gente ligada: 409 ("tem N pessoas. Troque o perfil delas antes de excluir.");
  - **o "Atendente" do sistema nunca se exclui** (409), mesmo sem ninguém ligado;
  - ele pode ser editado, sem perder a marca de sistema, e não pode ficar sem nenhuma tela. Editar "Ajustar a diferença" nele acerta junto, na mesma transação, o interruptor de Configurações › Caixa (`:216`), e os dois nunca ficam diferentes.
- **Equipe** (`POST` e `PUT /usuarios`, `src/rotas.js:160-202`): aceitam `perfilId`, `mais`, `menos` e `teto`, validados por `lerAcesso` (`src/permissoes.js:172`); `acertarTipo` grava (`:114-138`).
  - O corpo antigo, só com `{ perfil: 'atendente' }`, fica no perfil que a pessoa já tinha ou cai no "Atendente" do sistema.
  - `perfilId: null` ou um perfil que não existe: 400.
  - O teto só da pessoa exige "Dar desconto ou acréscimo" nas permissões efetivas dela. É conferido quando o corpo mexe no acesso; o corpo antigo salva o resto como antes.
  - Quem deixa de ser atendente fica sem perfil, sem liberadas, sem bloqueadas e sem teto.
- **Decisão: "atendente sem perfil" não é uma forma de dar acesso** (`src/permissoes.js:82` e `:98`).
  - **Antes da migração** (marco `permissoes_v1` ausente, ou se a migração falhou na subida), `perfil_id` nulo continua dando o padrão de hoje, para ninguém perder acesso.
  - **Depois da migração**, todo atendente tem perfil: a migração liga, e a Equipe exige um perfil (`perfilId` nulo dá 400; o corpo antigo cai no do sistema). Se ainda assim aparecer um atendente com `perfil_id` nulo, ele **não pode nada**, e a próxima subida o liga ao "Atendente".
  - Escolhi a segunda saída das duas oferecidas: negar com `perfil_id` nulo depois da migração, em vez de uma restrição `NOT NULL` no banco. Uma restrição exigiria validar as linhas antigas antes do backfill, que roda depois do `schema.sql`.
  - O estado usa a mesma regra a cada requisição (a consulta do `lerSessao` lê o marco), sem depender da memória do processo.
- **`PUT /financeiro/ajustes/quem`** continua só para o administrador, por compatibilidade (`src/caixa/rotas.js:77`).
- **Anotado para a junção com a Etapa 5:** a rota do modo da taxa (`PUT /financeiro/taxa-modo`) e o `definirModo` devem usar `tela.configuracoes` (guarda `exigirPode('tela.configuracoes')`, e uma linha nova na tabela do mapa de rotas). Essa rota ainda não existe nesta branch.

**Testes** (`test/permissoes-lote4.test.js`, novo, 8 testes):
- **escalada:** uma pessoa com todas as chaves (perfil com tudo + liberadas com tudo) recebe 403 em `GET/POST/PUT/DELETE /usuarios`, `GET/POST/PUT/DELETE /perfis` e `PUT /financeiro/ajustes/quem`. Ela não vira administradora, não muda o perfil de ninguém e não cria ninguém;
- **perfis:**
  - 400 para chave desconhecida, lista que não é lista, teto 150, teto 0, teto sem desconto, sem tela, lista vazia e nome curto ou longo;
  - 409 para nome repetido;
  - criar (sem repetir, na ordem do catálogo, teto "12,5"), editar, 404 e listar (o do sistema primeiro, com os prontos, o catálogo e as pessoas);
- **excluir:** em uso 409; o "Atendente" do sistema 409, com ou sem gente; sem ninguém sai; de novo, 404;
- **o "Atendente" do sistema:** editar mantém a marca e acerta o interruptor na memória e no banco; sem nenhuma tela, 400;
- **`POST` e `PUT /usuarios`:**
  - o corpo antigo cai no sistema;
  - com o acesso, grava os quatro campos;
  - 400 sem criar ninguém para chave desconhecida, lista inválida, teto 150, perfil que não existe, `perfilId` nulo e teto sem desconto;
  - no `PUT`, o corpo antigo mantém tudo, a troca de perfil limpa, e `perfilId` nulo dá 400;
  - `GET /usuarios` traz o acesso, sem senha;
- **decisão:** atendente sem perfil depois da migração recebe a sessão sem permissões, e as rotas dão 403; a próxima subida o liga;
- **último administrador:** rebaixar a si mesmo ou se excluir dá 400. Rebaixar outro administrador coloca a pessoa no perfil do sistema.

Também mudaram:
- `test/permissoes-lote1.test.js`: o atendente sem perfil depois da migração passa a ter `[]`, e antes dela, o padrão;
- `test/permissoes-lote2.test.js`: as cinco rotas novas na tabela.
- `test/permissoes-lote2b.test.js` (F1): compara o movimento do item criado no teste, e não o primeiro da lista. Na suíte inteira, os outros arquivos deixam movimentos de estoque no mesmo banco, e a ordem mudava (falhou uma vez na suíte, passava sozinho).

**Verificação:**
- testes de permissões, `conta` e `fase-c-p6`;
- suíte completa: **419 de 419** (411 + 8 novos).

**Para os próximos lotes**
- **Lote 5 (telas):** `Fomito.pode`, `podeVer` dinâmico, a troca dos `ehAdmin` e as telas tratando `recontar_ou_motivo`/`motivo`, Movimentações sem totais e as partes vazias do estado.
- **Lote 6 (tela Equipe):** usar `GET /usuarios`, `GET /perfis` e o catálogo que ele traz. Quem já estiver ligado aos perfis prontos verá as telas antigas até o lote 5.

## Etapa 4 · Permissões · lote 5 (telas obedecem às permissões)

Branch `etapa4`, por cima do lote 4 (`92c3182`). O servidor continua conferindo tudo (lotes 2 a 4). Este lote faz as telas mostrarem só o que a pessoa pode usar.

**O que mudou**
- **`Fomito.pode(chave)` e `Fomito.teto()`** (`public/compartilhado/js/permissoes.js:125-126`):
  - leem `Fomito.estado.sessao`, que chega a cada `/estado`;
  - o administrador pode tudo, garçom e motoboy não podem nada do catálogo, e o atendente pode o que está na lista dele;
  - `ORDEM_DAS_SECOES` (`:105`) define a página inicial: a primeira permitida.
  - O catálogo passou a carregar no painel e no garçom, antes da sessão (`index.html`).
- **Painel** (`public/painel/painel.js`):
  - `pode` (`:24`), `souAdmin` (`:25`, só para gerir a Equipe e o interruptor) e `podeVer` pela tabela `TELA_DA_SECAO` (`:26`). A lista fixa `SECOES_ATENDENTE` saiu;
  - a página inicial é a primeira permitida (`:28` e `:2331`). Sem nenhuma tela, aparece o aviso "Seu perfil não tem telas liberadas. Fale com o administrador." (`semTelas`, `:125`);
  - `aplicarMenu` (`:137`) mostra só as páginas permitidas e esconde o interruptor "Recebendo pedidos" de quem não tem `tela.pedidos`;
  - quando as permissões mudam (a cada `/estado`), o menu é refeito e aparece "Seu acesso foi alterado pelo administrador." (`:155`). A página aberta que deixou de ser permitida dá lugar à primeira permitida;
  - os botões do aviso do turno (abrir, fechar, juntar) exigem `caixa.abrir_fechar` (`:209`);
  - registrar o pagamento exige `tela.pedidos` (`:611`);
  - no menu do usuário, o atalho Equipe é só do administrador, e Configurações exige `tela.configuracoes` (`:2316`). Os atalhos são conferidos a cada vez que o menu abre (`compartilhado/js/conta.js:176`), e o topo do menu mostra o nome do perfil da pessoa (`:175`).
- **Os `ehAdmin` viraram chaves:**

  | Tela | Ação | Chave |
  |---|---|---|
  | `avaliacoes.js` | ocultar | `avaliacoes.ocultar` |
  | `caixa.js` | editar e criar caixa, desativados | `tela.configuracoes` |
  | `caixa.js` e `pedido.js` | "Devolver de" | `caixa.todos` |
  | `clientes.js` | reativação | `clientes.reativacao` |
  | `clientes.js` | ligar convênio | `convenios.gerenciar` |
  | `convenios.js` | criar, editar e retirar pedido | `convenios.gerenciar` |
  | `estoque.js` | excluir, cancelar compra e modo | `estoque.gerenciar` |
  | `estoque.js` | aviso das fichas | `tela.cardapio` |
  | `fechamentos.js` | revisar e travar o mês | `financeiro.gerenciar` |
  | `fechamentos.js` | ajuste da diferença | `caixa.ajustar_diferenca` (`:723`) |
  | `financeiro.js` | data de outro dia, forma do repasse e remover comprovante | `financeiro.gerenciar` |
  | `frente.js` | assumir o recebimento | `financeiro.gerenciar` |

  - O bloco do interruptor em Configurações › Caixa continua com `souAdmin()`.
- **Botões que o servidor recusaria agora ficam escondidos:**

  | Botão | Chave |
  |---|---|
  | "Cancelar" do pedido (`pedido.js`) e da rodada da mesa (`comandas.js`) | `pedidos.cancelar` |
  | "Desfazer venda" da Frente e o bloco "Pagamento" das Movimentações (`caixa.js:1007`) | `pagamentos.corrigir` |
  | "Movimentações" da linha do caixa (`caixa.js:848`) | `tela.movimentacoes` |
  | "Histórico de fechamentos" (`:955`) | `tela.fechamentos` |
  | Abrir, fechar e "Unir ao dia de hoje" | `caixa.abrir_fechar` |
  | "Nova movimentação" (`financeiro.js:292`) | `caixa.movimentar` |
  | "Exportar" (`:232`) | `exportar` |

- **Garçom embutido no painel** (`public/garcom/garcom.js:19`): a pessoa do painel precisa de `tela.comandas`. Sem ela, a janela embutida mostra o aviso, e a página volta ao painel.
- **Às cegas** (sem `caixa.saldos`; `caixa.js:767`, `cego()`):
  - **Página Caixas:** sem a coluna Saldo e sem o total; o resumo de hoje mostra quantos lançamentos e, no fechado, a diferença; as "Vendas do dia" só com as quantidades.
  - **Abrir:** sem o "Saldo esperado" e sem a diferença na hora; a origem do troco aparece sem saldo. Quando o servidor responde `recontar_ou_motivo` ou `motivo` (`:1135`), aparece o campo Motivo e a mensagem do servidor ("Conte de novo (tentativa N de 3) ou confirme com o motivo da diferença.").
  - **Fechar:**
    - sem a conferência (abertura, entradas, saídas e esperado) e sem a diferença na hora;
    - a maquininha aparece sempre, sem o esperado (`blocoMaquininha(..., semEsperado)`, `:120`), e o crédito e o débito em branco valem 0;
    - a resposta `recontar_ou_motivo` / `motivo` (`:1233`) destaca o campo Motivo ("para confirmar sem contar de novo" ou obrigatório);
    - a diferença aparece no aviso depois de confirmar, com o valor do servidor.
  - **Movimentações** (`financeiro.js:143`): no lugar do filtro de período, a frase "Lançamentos de hoje"; sem o rodapé de totais (`:248`, `totais: null`); o extrato é buscado mesmo com um período personalizado guardado.
  - **Histórico de fechamentos:** um valor que não veio aparece como "—", não como R$ 0,00 (`fechamentos.js:55`).
  - **Partes vazias do estado** (pedidos, comandas, clientes, equipe, mesas, estoque, caixas): as telas recebem listas vazias e não quebram.
- **Limite de desconto visível:**
  - `Fomito.ajusteValor.passaDoLimite` (`compartilhado/js/ajuste-valor.js:60`) dá a mesma mensagem do servidor;
  - na janela de desconto do botão "Pagamento", aparecem "Seu limite: até 10% (R$ 4,50)" e a recusa antes de enviar (`painel.js:926`);
  - na Frente de caixa, o limite aparece embaixo do total, e a recusa sai na hora (`frente.js:385` e `:434`).
- **Texto do desconto:** "Só o administrador pode dar desconto…" virou "Seu acesso não permite dar desconto ou cobrar outro valor. Cobre o valor do pedido ou chame quem tem permissão." (`src/regras.js:135`). Quem tem a permissão e passa do teto recebe o texto do limite (lote 3).

**Testes** (`test/telas-permissoes.test.js`, novo, 8 testes, sem banco e sem navegador):
- **estáticos:**
  - nenhum `ehAdmin` nas telas;
  - comparações com o tipo `"admin"` só nos lugares de uma lista fixa, cada um com motivo;
  - toda chave literal de `pode("…")` nas telas existe no catálogo;
  - sem `SECOES_ATENDENTE`, com `podeVer` por `TELA_DA_SECAO`;
  - o catálogo carrega antes da sessão;
  - todos os arquivos das telas passam no `node --check`;
- **funções rodando de verdade (`vm`):**
  - `Fomito.pode` e `Fomito.teto` pela sessão, que vale na hora em que muda;
  - a página inicial: o administrador começa na Visão geral, o atendente de hoje em Pedidos, Frente e Caixas começa na Frente, e sem telas não há página;
  - o limite do desconto e o uso dele nas duas janelas;
- **às cegas e atalhos:** os códigos tratados no `caixa.js`, Movimentações sem totais, o garçom com `tela.comandas`, o interruptor "Recebendo pedidos" e os atalhos do menu.

Também mudaram:
- `test/permissoes-lote1.test.js`: a lista antiga `SECOES_ATENDENTE` fica fixa no teste, porque saiu do painel;
- o regex do texto do desconto em `pedido-dinheiro`, `pago-antes`, `etapa3-frente-venda` e `permissoes-lote3`.

**Verificação:**
- suíte completa: **427 de 427** (419 + 8 novos);
- `node --check` em todos os arquivos de `public/` (dentro do teste).

## Etapa 4 · Permissões · lote 6 (tela Equipe com Pessoas e Perfis)

Branch `etapa4`, por cima do lote 5 (`530588b`). A tela Equipe saiu do `painel.js` e foi para um arquivo próprio, `public/painel/equipe.js`, carregado antes do `painel.js`. Ela usa a API do lote 4.

**O que mudou**
- **Quem vê o quê:**
  - só o administrador gere a Equipe e os Perfis (`renderEquipe`, `:34`; os cliques de gestão, `:300`);
  - quem tem "Ver a equipe" e não é administrador vê só a lista: nome, usuário e tipo (`equipeSoLeitura`, `:43`).
- **Aba Pessoas** (`:90` e `:113`):
  - a lista com o tipo de cada pessoa (Administrador, o nome do perfil, Garçom ou Motoboy) e um resumo curto (ex.: "6 telas · 3 ações · desconto até 10% · com ajustes só desta pessoa");
  - **Novo acesso** e o lápis abrem a mesma janela, com nome, usuário, senha (em branco no editar: mantém) e **Tipo de acesso**: Administrador, cada perfil ("Painel, pelo perfil"), Garçom e Motoboy. O próprio tipo não muda;
  - **Ajustes só desta pessoa** (recolhido; abre sozinho se a pessoa já tem ajustes):
    - cada permissão do catálogo, por grupo, com **Como no perfil / Liberar / Bloquear**, e a marca "no perfil" nas que o perfil já tem;
    - **Desconto e acréscimo: até __ %**, só desta pessoa (em branco: o limite do perfil);
  - **O que a pessoa pode:** o resumo calculado na hora, por grupo, com o limite de desconto;
  - salva com `perfilId`, `mais`, `menos` e `teto` (lote 4). A lixeira remove o acesso (não aparece no administrador).
- **Aba Perfis** (`:223` e `:251`):
  - tabela com o perfil (o do sistema com a etiqueta "Do sistema"), o número de pessoas e o resumo do que o perfil pode;
  - ações Editar, **Duplicar** ("Cópia de …") e Excluir. Excluir fica desligado, com o motivo no título, quando há pessoas no perfil ou quando é o perfil do sistema;
  - a janela tem o nome, as caixas de seleção por grupo do catálogo e **Desconto e acréscimo: até __ %**, que só aparece com "Dar desconto ou acréscimo" marcado (em branco: sem limite em %);
  - no "Atendente" do sistema, uma linha avisa que "Ajustar a diferença do fechamento" também muda a opção de Configurações › Caixa (o servidor acerta os dois juntos, lote 4).
- **Configurações › Caixa › "Fechamento e permissões"** (`public/painel/financeiro.js:424`):
  - o cartão traz uma linha curta ("Ajustar a diferença, ver saldos e dar desconto ficam nos perfis da equipe.") e o botão **Abrir Equipe › Perfis**, que abre a Equipe já na aba Perfis;
  - **o interruptor saiu da tela.** Ficou redundante com o perfil "Atendente", que é onde a permissão mora agora, e dois lugares para a mesma coisa confundem;
  - a rota `PUT /financeiro/ajustes/quem` continua no servidor, por compatibilidade, só para o administrador.
- **Estilos** (`public/painel/painel.css:1901` em diante): a janela tem rolagem própria; os ajustes ficam numa grade de nome e botões; as caixas de seleção ficam em duas colunas, numa só abaixo de 620 px. As janelas têm 620 e 680 px, e a tabela de perfis tem quatro colunas: cabe em 1280 px.
- **Sem descrições de página:** as ajudas curtas ficam só onde explicam uma consequência (limite em branco, perfil do sistema e Configurações › Caixa).

**Testes** (`test/telas-equipe.test.js`, novo, 5 testes, sem banco e sem navegador):
- `equipe.js` carrega antes do `painel.js`, é o único `renderEquipe` e só o administrador gere; as rotas do lote 4 são usadas;
- Pessoas: os tipos de acesso, o bloco recolhido, Como no perfil / Liberar / Bloquear, o resumo, o corpo enviado e o próprio tipo travado;
- Perfis: pessoas, duplicar, excluir desligado com o motivo, caixas por grupo e o limite só com desconto;
- **a conta das permissões efetivas da tela é a mesma do servidor** (a função da tela rodando em `vm`, contra `src/permissoes.efetivas`);
- Configurações › Caixa leva para Equipe › Perfis, e a rota antiga continua no servidor.

Em `test/telas-permissoes.test.js`, a lista fixa das comparações com `"admin"` passa a incluir `equipe.js`.

Em `test/permissoes-lote2b.test.js` (F1), o teste pede os movimentos do estoque pelo item criado e até amanhã. Ele voltou a falhar na suíte inteira por dois motivos: a listagem tem limite de 400, e o fim padrão do período é o relógio do servidor, enquanto o movimento leva a hora do banco, que pode estar adiantada. Depois da correção, rodei o arquivo 3 vezes seguidas sem falha.

**Verificação:** suíte completa: **432 de 432** (427 + 5 novos).

### Roteiro de conferência no navegador (lotes 5 e 6)

Antes: na Equipe, crie três acessos.
- **Dono** (administrador): o que já existe.
- **Gerente**: tipo "Gerente", o perfil pronto, com desconto até 10%.
- **Caixa**: tipo "Caixa", o perfil pronto, sem ver saldos.

**1. Administrador**
1. O menu tem todas as páginas. As iniciais › atalhos **Equipe** e **Configurações**.
2. **Equipe › Pessoas:**
   - crie "Bia" como Caixa;
   - abra o lápis da Bia › **Ajustes só desta pessoa** › "Clientes" em **Liberar** e "Exportar" em **Bloquear**. O resumo muda na hora;
   - salve. A linha da Bia mostra "com ajustes só desta pessoa".
3. **Equipe › Perfis:**
   - **Duplicar** "Caixa" vira "Cópia de Caixa"; marque "Dar desconto ou acréscimo", e o campo "até __ %" aparece; ponha 5 e salve;
   - **Excluir** está desligado no "Atendente" e nos perfis com gente; num perfil vazio, exclui.
4. **Equipe › Perfis › Atendente:** marque "Ajustar a diferença do fechamento" e salve. Em Configurações › Caixa, o cartão "Fechamento e permissões" leva para cá.
5. Pedidos › um pedido › **Pagamento** › desconto: sem limite. A janela do Gerente, no roteiro 3, mostra o limite.

**2. Caixa (às cegas), entrando como a Bia**
1. **Menu:** Pedidos, Comandas, Frente de caixa, Caixas, Movimentações e Clientes (a liberada). Não aparecem Visão geral, Relatórios, Histórico de fechamentos, Cardápio, Estoque nem Equipe. A página inicial é Pedidos, e o interruptor "Recebendo pedidos" aparece. Nas iniciais, não há os atalhos Equipe e Configurações.
2. **Caixas:** sem a coluna Saldo e sem o total. O caixa aberto mostra "N lançamentos desde a abertura", e as "Vendas do dia" mostram só as quantidades. Sem "Histórico de fechamentos" e sem "Novo caixa".
3. **Fechar o caixa:**
   - não aparecem Abertura, Entradas, Saídas nem Saldo esperado, e a maquininha aparece sem o esperado;
   - informe um valor errado e toque em Fechar: "A contagem de … não bateu. Conte de novo (tentativa 1 de 3) ou confirme com o motivo da diferença.", com o campo Motivo em destaque;
   - informe o motivo e feche: o aviso diz a falta ou a sobra.
   - Em outro dia, erre 3 vezes: na 3ª, só fecha com o motivo.
4. **Abrir o caixa:** sem o "Saldo esperado". Com um valor errado, o campo Motivo aparece com a mesma mensagem.
5. **Movimentações:** no lugar do período, "Lançamentos de hoje"; sem o rodapé de totais e sem "Exportar" (bloqueado só para a Bia).
6. **Pedidos:**
   - o botão **Cancelar** aparece (a Caixa cancela pedidos);
   - "Pagamento" › sem desconto: "Cobrar outro valor" não aparece;
   - no detalhe de uma venda da Frente, sem "Desfazer venda" (falta "Corrigir pagamento").
7. **Mudança sem novo login:** com a Bia aberta, como administrador, bloqueie "Comandas" para ela. No próximo segundo, a tela da Bia mostra "Seu acesso foi alterado pelo administrador." e o menu perde Comandas. Se ela estava em Comandas, vai para a primeira página permitida.

**3. Gerente**
1. **Menu:** tudo, menos Equipe e Configurações. A página inicial é a Visão geral. Nas iniciais, não há os atalhos.
2. **Pedidos › Pagamento › desconto em %:** a janela mostra "Seu limite: até 10% (R$ X)"; com 11%, aparece a recusa antes de enviar; com 10%, aplica.
3. **Frente de caixa:** com um desconto, aparece "Seu limite: até 10% (R$ X)" embaixo do total; acima do limite, a mensagem aparece e "Receber" não vai.
4. **Caixas:** vê os saldos e todos os caixas; "Novo caixa" não aparece (falta Configurações).
5. **Histórico de fechamentos:** "Revisar" e "Travar mês" aparecem.
6. **Frente › Contas para receber:** consegue assumir uma conta que está "em recebimento" com outra pessoa.

**4. Perfil sem telas**
- Crie um perfil só com "Exportar" e ligue alguém a ele. Ao entrar, a pessoa vê "Seu perfil não tem telas liberadas. Fale com o administrador.", com o menu vazio.

### Guias de operação (`docs/operacao/` na `qualidade`): o que precisa mudar

Os guias não estão nesta branch e não foram editados. Ao juntar, é preciso atualizar:

- **GUIA-ADMINISTRADOR.md**
  - **§1 "Trocar a própria senha":** o atalho Equipe continua só para o administrador; Configurações aparece para quem tem a permissão.
  - **§2.9 "Equipe e perfis":** reescrever.
    - **Pessoas:** "Novo acesso" com o **Tipo de acesso** (Administrador, um perfil, Garçom, Motoboy); "Ajustes só desta pessoa" (Como no perfil / Liberar / Bloquear e o limite só dela) e o resumo "O que a pessoa pode".
    - **Perfis:**
      - os prontos (Atendente, Gerente e Caixa) e o que cada um pode;
      - criar, editar e duplicar;
      - excluir só sem ninguém;
      - o "Atendente" não se exclui;
      - "Desconto e acréscimo: até __ %".
    - Tirar a lista "O que cada tipo vê hoje", que agora depende do perfil, e o "(em construção)".
    - Avisar que a mudança vale na hora, sem a pessoa sair.
  - **§2.10 "Configurações" › Caixa:** o interruptor "Permitir que o atendente faça o ajuste…" saiu; o cartão "Fechamento e permissões" leva para Equipe › Perfis.
  - **§2.2 "Todo dia":** "Autorize descontos…" passa a valer também para quem tem a permissão, até o limite do perfil.
  - **§3 "Se acontecer…":** "Funcionário diz que não vê uma tela" (conferir o perfil e os ajustes da pessoa) e "Seu perfil não tem telas liberadas".
- **GUIA-ATENDENTE-CAIXA.md**
  - **Início:** as telas dependem do perfil (Atendente, Caixa, Gerente).
  - **§2.1 "Abrir o caixa":** para quem não vê saldos, sem o "Saldo esperado". Se a contagem não bater, a tela pede para contar de novo (até 3 vezes) ou confirmar com o motivo; depois da 3ª, só com o motivo.
  - **§2.4 "Frente de caixa":** trocar "Desconto… hoje, só o administrador… (em construção)" por "com a permissão, até o limite do perfil (aparece embaixo do total)".
  - **§2.8 "Conferir as movimentações":** quem não vê saldos vê só os lançamentos de hoje, sem os totais.
  - **§2.9 "Fechar o caixa":** trocar o "(em construção)" do fechamento às cegas pelos passos. Sem o quadro de Abertura, Entradas, Saídas e Saldo esperado, a maquininha sem o esperado (em branco vale 0,00) e a recontagem (até 3) ou o motivo. A falta ou a sobra aparece no aviso depois de fechar.
  - **§3 "Se acontecer…":** "Seu acesso foi alterado pelo administrador" (o menu muda na hora) e "Não vejo o botão Cancelar / Desfazer / Exportar" (é do perfil).
- **GUIA-GARCOM.md**
  - **§2.6 "Fechar a conta":** "Desconto ou outro valor: só o administrador" passa a "só quem tem a permissão de desconto no painel; o garçom não dá desconto".
  - **§3:** "Cliente desistiu de um item" continua com o caixa ou o administrador.
- **GUIA-MOTOBOY.md**
  - **§2.2:** a tabela "com desconto / com acréscimo" passa a "A loja mudou o valor"; quem muda não é só o administrador.
  - **§3:** "Cliente não tem o valor todo" passa a "Se a loja autorizar…", porque qualquer pessoa com a permissão pode.

## Etapa 4 · Junção da qualidade (2f022f8, Lote 3 completo)

A `qualidade` atual entrou na `etapa4`. Ela traz:
- o Lote 3A e 3B (rede, alertas, `sw.js` e apps instaláveis);
- o Lote 3C (chave de envio em `criarPedido`, `lancarNaComanda`, `receberConvenio` e `fecharComanda`, e o `limiteOuReenvio` nas rotas);
- a Frente de caixa com `Fomito.api` na reserva;
- documentos.

**Conflitos e como ficaram**
- **`src/estado.js`:** a sessão da Etapa 4 (perfil, permissões e teto) ganhou o campo `sistema` da `qualidade`.
- **`src/schema.sql`:** os dois blocos ficaram, um depois do outro: a Etapa 4 (`perfis` e as colunas novas de `usuarios`) e o Lote 3C (os índices de chave de envio e `convenio_pagamentos.chave`).
- **`src/servicos.js` (`receberConvenio`):** juntou a `chave` da 3C com o `usuario` da Etapa 4. A 3C passou o corpo para `receberConvenioNovo`, e o `usuario` (o teto do desconto) agora também é passado para ela. Sem isso, o desconto no acerto do convênio dava `usuario is not defined` (a suíte pegou).
- **Este relatório:** a seção do Lote 3 vem antes das seções da Etapa 4.

**O que se juntou sozinho e foi conferido**
- `POST /pedidos` e `/comandas/lancar`: a guarda `exigirSeEquipe` continua como primeiro passo da rota, antes do `limiteOuReenvio` da 3C.
- O `conferirAjuste(…, usuario || perfil)` continua nos nove caminhos.
- `garcom.js`, `pedido.js`, `convenios.js`, `painel.js` e `frente.js` ficaram com as duas mudanças: as permissões da Etapa 4 e a trava da janela durante o envio e o `esquecerChave` do Lote 3.
- `api.js` e `alertas.js` não tinham mudança da Etapa 4.
- O `sw.js` não guarda arquivos, e os arquivos novos (`permissoes.js` e `equipe.js`) não precisam entrar nele.

**Verificação**
- O mapa de rotas e a lista do `server.js` não mudaram: a 3C não criou rotas novas, e o `/sw.js` é estático.
- O teste estático de chaves e o `node --check` de todo `public/` e `src/` passaram.
- Suíte completa: **506 de 506** (425 da `qualidade` e os testes da Etapa 4).

### Revisão final e correções (lote 6b)

A revisão final da `etapa4` (em `cfadbb6`) deu "não pronta". Ela achou dois furos no teto de desconto, um furo na contagem às cegas e uma falha na subida. Os cenários do revisor viraram o teste `test/permissoes-lote6b.test.js`. Antes, os cenários passavam porque provavam o furo; agora eles provam que o furo fechou.

**Bloqueantes**
- **Correções seguidas passavam do teto** (`src/servicos.js`, `corrigirMovimento` e a nova `vendaDaCorrecao`):
  - antes, o teto era conferido só sobre a parte corrigida. Com teto de 10%, um pedido de R$ 100 recebido por R$ 90 podia ser corrigido para 81, depois 72,90, e assim por diante;
  - agora a conta é sobre a venda inteira. A base é `pedidos.total` no pedido, ou `comandas.total` mais o serviço na mesa. Ela é comparada com a soma das partes ativas depois da correção;
  - a mensagem diz "neste pedido" ou "nesta conta";
  - o teto só pesa quando a correção diminui o valor. Corrigir para cima, voltando para perto do total, continua livre.
- **Acréscimo sem limite na correção:** antes, um Gerente corrigia R$ 100 para R$ 5.000. Agora, passar de R$ 200 a mais sobre a venda dá 400 para todos, inclusive o administrador. É o mesmo limite do acréscimo no pedido.
- **Desconto em R$ e depois editar o pedido** (`ajustarPedido` e `editarPedido`):
  - o desconto em R$ dado por quem tem teto guarda esse teto em `ajustePedido.teto`;
  - ao editar, se o novo total fizer o desconto passar do teto, dá 409: "Remova ou altere o desconto antes de editar o pedido: ele passaria do limite de 10%.";
  - aumentar o pedido continua livre;
  - o desconto em % acompanha o novo total, como antes;
  - o administrador, sem teto, segue a regra de antes: só trava se o desconto ficar maior que o novo total.
  - Pedidos com desconto dado antes do lote 6b não têm `teto` guardado e seguem a regra antiga.

**Rápidas**
- **Contagem às cegas** (`src/caixa/contagem-cega.js`):
  - antes, depois da 3ª contagem errada, quem continuasse chutando valores acabava acertando e fechava sem motivo. A contagem funcionava como um oráculo sem limite;
  - agora vale `aceita = (bate && erradas < MAX_TENTATIVAS) || motivo`: depois da 3ª errada, só fecha com o motivo, mesmo que a contagem bata;
  - a mensagem depois da 3ª passou a ser neutra: "chegou ao limite de tentativas… Informe o motivo da diferença". Ela é igual com a contagem certa ou errada. Dizer "não bateu de novo" para uma contagem certa seria mentira, e mensagens diferentes revelariam o esperado.
- **Subida pela metade** (`src/permissoes.js`, `preparar` e `daLinha`):
  - a ligação dos atendentes ao perfil do sistema agora vai na mesma transação do marco `permissoes_v1`. Se o marco já existe, a ligação roda na transação que confere o marco;
  - o `JUNTAR_PERFIL` traz o perfil do sistema para o atendente ainda sem `perfil_id`;
  - na `daLinha`, um atendente migrado e sem perfil usa o perfil do sistema. Antes, ele não podia nada;
  - isso muda a decisão do lote 4 ("atendente sem perfil não pode nada"). O `ETAPA4-PLANO-TECNICO.md` foi atualizado, e os testes do lote 1 e do lote 4 que provavam a regra antiga também.
  - O comentário do `src/server.js` (`prepararPermissoes`) foi corrigido.

**Sugestões feitas**
- **Último administrador** (`src/rotas.js`, `PUT` e `DELETE /usuarios`):
  - o `PUT` trava os outros administradores com `FOR UPDATE` antes de contar;
  - o `DELETE` agora roda numa transação e também trava os administradores antes de contar;
  - assim, dois rebaixamentos ou duas remoções ao mesmo tempo não deixam a loja sem nenhum administrador.
- **Excluir perfil enquanto alguém é ligado a ele** (`src/permissoes.js`):
  - o `acertarTipo` lê o perfil com `FOR KEY SHARE`, e a exclusão (`FOR UPDATE`) espera a ligação terminar e depois conta a pessoa;
  - se ainda assim o banco recusar pela chave estrangeira (23503), a resposta é 409, não 500.
- **"Quem usa" o caixa em Configurações** (`src/estado.js`): com `tela.configuracoes` e sem `tela.equipe`, o `/estado` agora manda `usuarios` só com o nome e o tipo, sem o login. Antes, a lista vinha vazia e não dava para escolher quem usa cada caixa.
- **Nomes escapados na Equipe** (`public/painel/equipe.js`): as iniciais, os avisos (`toast`, que monta HTML) com nomes e as mensagens de erro do servidor agora são escapados em quem chama. O `toast` de `utils.js` não mudou.

**Deixado para o dono (sem mudança)**
- Tirar item já servido da mesa pede `pedidos.cancelar`.
- O perfil pronto Gerente tem `tela.cardapio`.

**Testes**
- Novo: `test/permissoes-lote6b.test.js`. Ele cobre os cenários A, B, C e D do revisor, a mesa dividida, a migração com a ligação, o atendente migrado sem perfil, o 409 ao excluir perfil em uso, os nomes para Configurações e o escape na Equipe.
- Ajustados:
  - `permissoes-lote3`: a correção agora é "sobre o pedido";
  - `permissoes-lote1` e `permissoes-lote4`: o atendente migrado sem perfil usa o do sistema.

### Conferência do lote 6b e ajustes (lote 6c)

A conferência do 6b (`46d6f13`) confirmou que os furos A, B, C e D fecharam. Ela deixou uma ressalva obrigatória e alguns ajustes pequenos. O teste novo é `test/permissoes-lote6c.test.js`.

**Obrigatório: base da mesa com o formato da Etapa 5**
- Na Etapa 5, `servicoDaMesa` passa a devolver `{ bp, valor, aplicado }`. A conta `Number(cmd.total) + servicoDaMesa(cmd)` virava NaN, e as duas conferências (teto e R$ 200) deixavam passar tudo.
- Nova função `valorDoServico` (`src/regras.js`): aceita os dois formatos (número ou objeto).
- `vendaDaCorrecao`: comanda fechada com `dados.servico` gravado usa esse valor (o que foi cobrado), sem recalcular.
- Base que não é número:
  - `corrigirMovimento` cai na conferência por parte;
  - `conferirTeto` dá 400 para quem tem teto ("Não foi possível conferir o valor desta venda…"). Antes, NaN contava como "sem desconto" e passava.
- O teste simula o formato de objeto trocando `regras.servicoDaMesa` antes de carregar `servicos`.
- Não mudou: `fecharComanda` e o "recebendo" da mesa ainda usam `servicoDaMesa(...) || 0`. Eles são da Etapa 5 e mudam na junção dela.

**Ajustes**
- **Venda não encontrada** (pagamento antigo sem ligação, `corrigirMovimento`):
  - vale o limite de R$ 200 a mais sobre o pagamento, para todos;
  - quem tem teto não pode diminuir o valor: "Esta venda é antiga demais para corrigir o valor; peça ao administrador.";
  - o administrador, sem teto, continua podendo.
- **Impasse ao rebaixar ou remover administradores** (`src/rotas.js`, `PUT` e `DELETE /usuarios`):
  - a pessoa alterada e os administradores são travados numa consulta só, em ordem de id (`WHERE perfil = 'admin' OR usuario = $1 ORDER BY id FOR UPDATE`), antes de ler a pessoa;
  - se ainda assim vier um impasse (`40P01`), a resposta é 409 "Tente de novo.", e não 500.
- **Contagem às cegas** (`contagem-cega.js`): o motivo agora também é gravado na auditoria quando a contagem bate depois da 3ª errada. Antes, só era gravado quando a contagem não batia.

**Deixado para o dono (sem mudança)**
- Pedido com desconto maior dado pelo administrador: quem tem teto não consegue corrigir o pagamento para baixo.
- Desconto em R$ do administrador: cresce em % quando o pedido diminui.

## Etapa 5 · Junção da `qualidade` (Etapa 4: permissões) (local, branch `etapa5`, 06/12)

A `etapa5` recebeu a `qualidade` em `0d05042`, com a Etapa 4 (permissões configuráveis). As duas intenções foram mantidas. Os conflitos e a solução de cada um estão abaixo.

**Servidor**
- **`src/regras.js`:** `formasDaFrente` e `servicoDaMesa` ficaram os da Etapa 5: o cadastro e `{ bp, valor, aplicado }`. `valorDoServico` (Etapa 4, lote 6c) também fica e lê os dois formatos. `conferirTeto` com base que não é número não mudou.
- **`src/servicos.js`:**
  - `corrigirMovimento`: entram o teto sobre a venda inteira (`vendaDaCorrecao`, Etapa 4) e, da Etapa 5, a forma desligada, o relançamento, o canal e "Pago no app" só no pedido do painel.
  - **Base da mesa (`vendaDaCorrecao`):** a comanda fechada grava `total = consumo + serviço` e o serviço cobrado em `dados.servico`, nas duas etapas. A base é esse total. A Etapa 4 somava o serviço gravado de novo, o que contava o serviço duas vezes; com o serviço sempre 0, isso não aparecia.
    - Numa conta já fechada, o serviço de agora (`servicoDaMesa`) não entra.
    - Comanda aberta: consumo + `valorDoServico(servicoDaMesa(...))`.
    - Os dois cenários de `test/permissoes-lote6c.test.js` foram ajustados a isso. O primeiro também confere que o serviço ligado hoje não muda a base de uma conta fechada. O segundo usa uma conta de 110 (100 + 10), que é o que `fecharComanda` grava.
  - `fecharComanda` e o "recebendo" da mesa (`reservarRecebimento`) usam `valorDoServico(servicoDaMesa(...))`.
  - `pagarPedido`: a regra da Etapa 4 (`conferirAjuste(…, usuario || perfil)`) junto com a da Etapa 5 (forma pelo canal, antecipado, "Pago no app" só no pedido do painel). Os seis `conferirAjuste` e os três `conferirTeto` recebem o usuário.
  - A rodada grava a `chave` do envio (Etapa 4) e o `perfil` e o `login` de quem lançou (Etapa 5).
  - `module.exports`: `envioJaGravado`, `rodadaJaGravada` e `servicoNaComanda`.
- **`src/estado.js`:** o cardápio segue a regra da Etapa 4 (`tela.cardapio`). Para `estado.formas`, a escolha foi:
  - **a equipe recebe todas as formas.** O lote 8 lista as formas de cobrança por elas, e todas as telas leem o nome das desligadas no histórico;
  - **o cliente recebe só as ligadas do cardápio online**, que é onde ele escolhe a forma;
  - `paraTelas` não leva taxa, prazo nem caixas.
- **`src/loja.js`:** `atendenteAjusta` só muda por `ajustes.definirQuem` (Etapa 4). `taxaModo` e o serviço da mesa, com `ligadoEm`, vêm da Etapa 5.
- **`src/server.js`:** `prepararFormas` e `prepararPermissoes`. A ordem é: loja, permissões, caixas, formas.
- **`src/schema.sql`:** os blocos das duas etapas, um depois do outro. São independentes.
- **`src/caixa/contas.js`:** `excluir(id, por, usuario)` (Etapa 4) continua com o `formas.invalidar()` no fim (Etapa 5).
- **`src/caixa/movimentos.js`:** as duas listas de exportação somadas: `grupoDe`, `SQL_TIPO`, `todosOsCaixas` e `gerencia`.

**Rotas da Etapa 5 com guarda marcada** (também em `test/permissoes-lote2.test.js`)
- `GET`, `POST` e `PUT /financeiro/formas`, `PUT /financeiro/taxa-modo`, `PUT /config/servico` e `PUT /loja/entrega`: `pode tela.configuracoes`.
- `GET /financeiro/receber`: `pode tela.caixas|tela.relatorios`.
  - Mostra só os caixas que a pessoa usa: sem "Usar todos os caixas", os caixas do atendente.
  - Para quem não tem "Ver saldos", `tirarSaldos('receber')` tira todos os valores e deixa só a quantidade de lançamentos e o próximo dia.
- `POST /comandas/:mesa/servico`: `salao tela.comandas|tela.frente`, como fechar a conta.
- Os relatórios "A receber" e "Serviço por garçom" passam por `/financeiro/relatorios/:tipo`, como os outros: `tela.relatorios` + `caixa.saldos`.
- **Conferência de novo no serviço:** `formas.salvarForma` e `taxas.definirModo` trocaram "só o administrador" por `pode(usuario, 'tela.configuracoes')`.

**Às cegas** (`src/permissoes.js`)
- `semSaldosNoResumo` tira também o `aReceber` de cada caixa. O "A receber R$ X" da página Caixas some para quem não vê saldos.
- `CHAVES_DA_SESSAO` ganhou `taxas`. Somadas ao entrou e ao saiu, elas revelariam o esperado.

**Telas**
- `public/painel/financeiro.js`: as abas Formas de pagamento e Serviço da mesa usam `pode("tela.configuracoes")`, não `ehAdmin`. O lançamento manual usa `formasDoHistorico()` com `pode("financeiro.gerenciar")` na data.
- `public/painel/caixa.js`, fechamento:
  - o extrato da maquininha às cegas (Etapa 4);
  - o vale no destino (Etapa 5, lote 9c);
  - "Taxas descontadas" escondida às cegas.
- `public/painel/painel.js`:
  - a primeira tela permitida (Etapa 4) e o rascunho da aba Entrega (Etapa 5);
  - `janelaPagamento` ficou com `enviar` (Etapa 4, lote 3C) e com `canal`, `antecipado` e `avisarForma` (Etapa 5).
- `public/painel/pedido.js`:
  - o "Lançar pedido" envia com a chave (Etapa 4) e trata a taxa de entrega que mudou (Etapa 5, `taxaVista`);
  - fechar a janela esquece as chaves (Etapa 4);
  - trocar o modo acerta a forma (Etapa 5, lote 9c).
- `public/compartilhado/js/comandas.js`: `esquecerRodada` (Etapa 4) junto com as funções do serviço (Etapa 5).

**Relatório:** as seções das duas etapas foram mantidas, a da Etapa 5 antes da Etapa 4.

### Lote 10a: rotas e telas da Etapa 5 sob as permissões da Etapa 4 (06/12)

As rotas, os serviços e as telas já ficaram certos na junção (seção acima). Este lote acrescenta os testes de ponta a ponta, com as rotas de verdade e a sessão do banco, em `test/etapa5-permissoes.test.js` (novo):
- **Quem tem "Configurações" sem ser administrador** (perfil só com `tela.configuracoes`):
  - lê e edita as formas e cria uma forma nova; a auditoria grava o nome da pessoa;
  - muda o modo da taxa, o serviço da mesa e a entrega.
- **Quem não tem "Configurações"** (o "Atendente" migrado e o perfil pronto "Caixa"):
  - recebe 403 nas seis rotas;
  - `formas.salvarForma` e `taxas.definirModo`, chamados direto, também recusam;
  - nada muda.
- **Perfil "Caixa" (sem "Ver saldos"):**
  - no `/estado`, a gaveta vem sem o `aReceber` e sem as `taxas` da sessão;
  - `GET /financeiro/receber` traz só `{ semValores, qtd, proximo }`;
  - os relatórios "A receber" e "Serviço por garçom" dão 403;
  - quem tem "Ver saldos" vê o "A receber" e as taxas da sessão, com os valores.
- **Teto na conta da mesa com o serviço** (`fecharComanda`, que a Frente de caixa usa): com consumo de R$ 100 e 10% de serviço, a conta é de R$ 110. O teto de 10% vale sobre ela:
  - R$ 98,99 é recusado ("até R$ 11,00 nesta conta");
  - R$ 99,00 passa, e o serviço cobrado fica rateado em R$ 9,00.

### Revisão final e correções (lote 10b, 06/12)

A revisão final da Etapa 5, sobre `eb795d1`, concluiu "não pronta". Os problemas eram poucos e localizados. Os cenários do revisor (`rev5f-dinheiro`) viraram `test/etapa5-revisao-final.test.js` (novo), com o resultado certo de cada um.

**Dinheiro**
1. **D1 · Correção de parte da mesa** (`src/servicos.js:425`, `servicoDaCorrecao`; chamada em `:498`). Antes, o serviço da parte acompanhava o valor dela na mesma proporção. Isso violava a decisão 24: com um acréscimo pela correção, o serviço passava do cheio; ao tirar um acréscimo, ele não voltava.
   - Agora o serviço da **conta** é refeito como no fechamento: `servTotal = min(cheio, round(cheio × soma das partes depois / total da conta))`. `cheio` é `dados.servico`; o total da conta é `comandas.total`, consumo + serviço.
   - O `servicoCobrado` da comanda acompanha (`:523`). A comanda fechada mostra o valor certo no painel e no cliente.
   - **Diferença do pedido:** o pedido era repartir o `servTotal` entre todas as partes ativas. As outras partes ficam como estão, e a parte corrigida fica com a diferença. Assim os lançamentos das outras partes (às vezes em outro caixa) não são cancelados e refeitos por uma correção que não é delas. O total do serviço e o rateio por garçom (os mesmos pesos em todas as partes) são os mesmos.
   - Exemplos dos testes:
     - 55 + 55 com a parte 1 corrigida para 75: o serviço continua 10,00 (antes, 11,82);
     - fechou em 120 com acréscimo e a correção volta a 110: o serviço volta a 10,00 (antes, 9,17);
     - corrigida para 100: 9,09.
2. **D2 · Rascunho velho de Configurações** (`src/loja.js:233`).
   - `salvarConfig` mantém o serviço da mesa e o modo da taxa que já estavam, como já fazia com `atendenteAjusta`. Só mudam pelas opções `servico` (`PUT /config/servico`, `src/rotas.js:278`) e `taxaModo` (`taxas.definirModo`, `src/caixa/taxas.js:107`).
   - `salvarConfigCompleta` (`:424`) grava a configuração inteira, também esses dois campos. É para restaurar uma cópia; os testes usam.
   - A tela pode continuar mandando a configuração inteira, porque o servidor ignora os dois campos.
3. **D3 · Redivisão** (`src/servicos.js:329` e `:336`). O problema vinha de antes da Etapa 5.
   - A redivisão reparte a **soma das partes ativas**, com as correções feitas depois do fechamento, e o **serviço atual** delas. Antes, ela repartia o valor cobrado no fechamento.
   - Com isso, uma redivisão depois de um acréscimo do dono voltava o valor da venda, o que era um desconto sem `pedidos.desconto` nem teto.
   - Como a soma não muda mais, não há ajuste a conferir.

**Segurança**

4. **S1 · Login da equipe no celular do cliente** (`src/servicos.js:52`). Fora da equipe, as rodadas vão sem `login` e sem `perfil`. A resposta de `lancarNaComanda` também, porque é a mesma visão; a comanda gravada guarda os dois.
5. **S2 · "Configurações" com poder sobre o dinheiro. A CONFIRMAR COM O DONO** (também no `ETAPA5-PLANO-TECNICO.md`). Até ele decidir, vale a opção mais segura:
   - criar e editar formas de pagamento e mudar o modo da taxa, **só o administrador**:
     - guarda `admin` nas rotas (`src/caixa/rotas.js:81` a `:84`);
     - o serviço confere de novo (`src/formas.js:438` e `src/caixa/taxas.js:101`);
   - o serviço da mesa e a Entrega continuam com `tela.configuracoes`;
   - **taxa fixa por venda: no máximo R$ 10,00** (`src/formas.js:381`). Antes era R$ 100,00;
   - na tela (`public/painel/financeiro.js:84`, `:409` e `:414`), a aba Formas de pagamento, onde fica "Como mostrar a taxa", aparece só para o administrador. Quem tem só Configurações vê Serviço da mesa e Entrega. O texto do topo de `public/painel/formas.js` foi atualizado;
   - o mapa de rotas (`test/permissoes-lote2.test.js`) e os testes do lote 10a foram atualizados.

**Sugestões feitas**
- **Percentual na comanda** (`src/servico.js:60` e `:63`). `aoAbrir` grava o `bp`, e `servicoNaComanda` grava o `bp` ao incluir ou retirar. Mudar o percentual com a mesa aberta não muda a conta dela. Uma comanda sem `bp` gravado, aberta antes desta versão, usa o da loja.
- **"Serviço por garçom"** (`public/painel/relatorios.js:384`). Sem todos os caixas, ou sem `caixa.todos`, aparece o aviso "A parte paga no convênio aparece só com todos os caixas.".
- **"A receber" guardado** (`src/caixa/movimentos.js:131` e `:152`). O resultado guardado é esquecido depois de um estorno ou de uma devolução de pedido. A venda estornada não fica até 5 s na página Caixas.
- **Às cegas** (`public/painel/caixa.js:1205`). O fechamento mostra "O cartão e o Pix seguem para o destino definido pelo administrador.".
- **Teste instável** (`test/permissoes-lote2.test.js:386`). `prepararFrente` vem antes de `abrirGaveta`. Assim o teste passa também entre 00:00 e a virada do dia.

**Testes**
- `test/etapa5-revisao-final.test.js` (novo):
  - cenários 1 e 7 (D1);
  - cenário 2, com as correções seguidas e o teto;
  - cenário 3, a taxa da época;
  - cenários 4 e 5 (D3);
  - cenário 6 (D2);
  - o percentual gravado e S1;
  - o "A receber" depois de um estorno.
- `test/etapa5-permissoes.test.js`: as formas e o modo da taxa só pelo administrador; quem tem só Configurações recebe 403 (rota e serviço).
- `test/etapa5-config.test.js`: a taxa fixa vai até R$ 10,00.
- `test/etapa5-servico.test.js` e `etapa5-revisao-l46.test.js`: o login e o perfil da rodada são conferidos na comanda gravada.
- Os testes da Etapa 5 que ligam o serviço usam `salvarConfigCompleta`.

### Conferência do 10b e borda (lote 10c, 06/12)

A conferência do lote 10b (`280252a`) aprovou D2, D3, S2 no geral, a regressão e a publicação neutra. Ficou uma borda no D1, que impedia a junção, e três ajustes. Os cenários do revisor (`rev10b-cenarios`, A e F) e os casos novos estão em `test/etapa5-conferencia-10b.test.js` (novo).

1. **Borda do serviço na correção** (`src/servicos.js:437`, `servicoDaCorrecao`). No 10b, as outras partes ficavam como estavam e a parte corrigida ficava com a diferença, limitada entre 0 e o valor dela. Quando a diferença caía fora desses limites, o serviço da conta deixava de seguir a fórmula:
   - cenário A: 55 + 55, a parte 2 vai a 255 e a parte 1 a 1. O serviço ficava em 6,00, e devia ser 10,00;
   - cenário F: fechou em 120 com acréscimo, depois 1 e 1. Ficava em 1,00, e devia ser 0,18.
   
   Agora:
   - nesse caso, o total da fórmula é repartido entre **todas** as partes ativas, na proporção do valor de cada uma (`ratear`, limitado ao valor);
   - as outras partes que mudaram são relançadas com `ponte.corrigir` (`:537`), como na redivisão;
   - a parte do convênio muda só o serviço, em `pagamentosConvenio` (`:554`). O valor dela, que é a dívida do cliente, não muda;
   - o serviço da conta é **sempre** `min(cheio, round(cheio × soma das partes / total))`, nas linhas `:serv`, na parte do convênio, no `servicoCobrado` e no serviço das partes. O teste confere isso a cada passo, junto com as partes por garçom (60% e 40%).
   
   Fora da borda, nada muda: as outras partes ficam como estão.
2. **"Formas que entram aqui" só do administrador. A CONFIRMAR COM O DONO**, como as formas no 10b. A nota no plano foi atualizada.
   - `contas.salvar` (`src/caixa/contas.js:157` e `:161`) responde 403 a quem não é administrador e manda o campo `formas`. **Por que 403 e não ignorar:** a pessoa fica sabendo que nada mudou, e a tela nem mostra a seção.
   - O `recebe` da tela antiga é o caminho indireto para o mesmo, porque `sincronizarCaixa` põe o caixa nas formas do grupo. Para quem não é administrador ele é **ignorado**, e o caixa novo começa sem receber nada. O administrador escolhe as formas depois.
   - Na tela (`public/painel/financeiro.js:841` e `:886`), quem não é administrador vê "As formas de pagamento que entram neste caixa são escolhidas pelo administrador.", e o `recebe` não vai junto.
3. **A redivisão alterava a parte do convênio.** O problema vinha de antes da Etapa 5. Agora (`src/servicos.js:331`):
   - a parte do convênio fica com o mesmo valor e o mesmo serviço;
   - só o resto é repartido, entre as outras pessoas, e `valores` devolve só essas partes;
   - conta paga só no convênio: 400 "Esta conta foi paga só no convênio: não há o que redividir.";
   - a janela avisa: "A parte do convênio fica como está…" (`public/painel/caixa.js:1431`).
4. **`souAdmin()`:**
   - o comentário de `public/painel/painel.js:23` passou a dizer onde ele é usado;
   - `test/telas-permissoes.test.js:53` conta as chamadas numa lista fixa: `painel/equipe.js` 2 e `painel/financeiro.js` 6.

**Testes** (`test/etapa5-conferencia-10b.test.js`)
- **Cenário A:** os quatro passos e a redivisão em 3 depois deles.
- **Cenário F:** a conta com acréscimo, 60 + 60, depois 1 e 1.
- **Borda com convênio:** 40 + 40 + 40 com acréscimo, depois 1 e 1. O serviço da conta é 3,82: 3,64 fica no convênio e 0,18 no caixa. O valor do convênio continua 40.
- **Redivisão com convênio:** 55 + 55 em 3 pessoas. O convênio fica, e o resto vai em 27,50 + 27,50. A conta paga só no convênio recebe 400.
- **"Formas que entram aqui":** 403 para quem tem só Configurações, o `recebe` ignorado, o caixa novo sem formas, e o administrador escolhe.
- **`test/fase-c-equivalencia.test.js`:** o roteiro do dia de referência redividia uma mesa com o convênio.
  - Agora ela fecha em 33,75 + 33,75 + 22,50 (convênio), e a redivisão em 4 dá 4 × 22,50 como antes. O resto do dia (vendas 180, convênio 37,50) fica igual.
  - Muda a contagem de correções: a parte do convênio não ganha registro.
  - Na segunda redivisão do turno marcado, em 5 pessoas, o convênio fica em 22,50 e o resto vai em 16,87 + 16,87 + 16,87 + 16,89.

## Segurança antes da publicação (branch `seguranca`, a partir da `qualidade` em `e211364`, 06/12)

A revisão de segurança transversal de 06/12 testou o sistema com um servidor de teste (`revseg/harness.js` e `revseg/sse.js`, fora do repositório). Este lote corrige só os **itens técnicos**. Os cenários que dava para repetir viraram testes do repositório. Os itens de regra de negócio ficaram para o dono, com a recomendação no fim da seção.

Depois do lote, uma revisão independente apontou três pontos que impediam a junção e alguns ajustes (`revseg2/`: `trava.cjs`, `hash.cjs`, `sse-real.cjs` e `m6.cjs`). Todos foram corrigidos, e o texto abaixo já descreve o estado corrigido. O resumo do que mudou está em "Correções da revisão independente", no fim dos itens.

Os passos novos do servidor ficam em `src/seguranca.js` (novo). O `src/server.js` usa os passos nesta ordem: cabeçalhos, M5, M6, cookies, aviso às telas e rotas. O teste do mapa confere essa ordem (`test/permissoes-lote2.test.js:325`).

### A2 · Recarga em massa das telas

**O problema.** Qualquer resposta 200 a um POST avisava todas as telas abertas ("mudou") e refazia a lista de clientes do painel. Um anônimo chamando `POST /api/cliente/sair` sem parar fazia cada tela buscar o estado de novo, várias vezes por segundo.

**Agora:**
- **Marcador por rota.** O passo final de cada rota diz se ela grava (`src/rotas.js:22-25` e `src/caixa/rotas.js:14-17`):
  - `ok`: leitura, não avisa;
  - `grava`: avisa as telas;
  - `gravaClientes`: avisa e refaz a lista de clientes, porque o cadastro de cliente ou os pedidos mudaram.
  
  A marca fica na função (`src/avisos.js:91`, `responder`). O aviso sai só quando a resposta termina bem (`src/avisos.js:100`, `aoTerminar`, ligado em `src/server.js:42`).
- **Revisão rota por rota.** Todas as escritas avisam, menos estas, cada uma com o motivo no teste: `/login`, `/logout`, `/cliente/sair`, `/cliente/conferir`, `/clientes/buscar`, os dois pedidos de código, `/cliente/senha`, `/whatsapp/teste` e `/estoque/compras/nota` (só lê o XML).
  - O `/cliente/entrar` avisa por dentro, só no cadastro novo (`src/rotas.js:350`).
  - "Alterar minha senha" e "Sair de todos os aparelhos" avisam: os outros aparelhos da pessoa voltam ao Portal na hora.
- **Lista de clientes.** É refeita só nas 20 rotas que mudam o cadastro de cliente ou os pedidos: pedidos, Frente de caixa, convênio, correção de pagamento, perfil do cliente e cadastro. A lista dessas rotas está no teste.
  - O `PUT /cliente/nome` sempre avisa as telas, mas só refaz a lista se a última recarga tiver mais de 1 segundo (`src/rotas.js:382-388`, `src/estado.js:431`). Ele também passou a ter o limite das outras rotas do cliente (`limiteClientes`).
- **Conexões do `/api/eventos` por IP** (`src/avisos.js:31`):
  - 60 conexões sem sessão da equipe, o que cabe um salão cheio no Wi-Fi da loja (`src/avisos.js:20`);
  - 40 conexões com a sessão da equipe, contadas à parte. A assinatura do cookie é conferida sem ir ao banco (`src/auth.js:57`, `temSessaoDaEquipe`).
  
  Passou do limite: 429. O celular seguinte fica sem o aviso na hora, e a tela dele busca o estado de 3 em 3 segundos. O `api.js` já faz isso quando o aviso não abre: funciona, só pesa um pouco mais no servidor. **Por que a equipe conta à parte:** no Wi-Fi da loja, todos saem pelo mesmo IP. Os clientes com o cardápio aberto não tiram o tempo real do garçom e do balcão.
- **Junção dos avisos** (`src/avisos.js:61-75`). Antes havia uma junção de 60 ms. Com gravações sem parar, ela deixava passar cerca de 16 avisos por segundo. Agora:
  - o primeiro aviso sai em 60 ms, como antes;
  - depois de um envio, uma pausa segura os próximos até completar 250 ms;
  - o que chegou durante a pausa sai uma vez só.
  
  Cada tela recebe no máximo 1 aviso a cada 250 ms.

### M6 · Tamanho do corpo

- O limite padrão do `express.json` passou a ser 100 kb (`src/seguranca.js:67-74`, ligado em `src/server.js:29`).
- 12 MB valem só nas rotas que mandam arquivo em base64 (`src/seguranca.js:57-64`):
  - `PUT /cardapio` (fotos);
  - `PUT /config` (logo);
  - `POST /financeiro/movimentos`, `POST /financeiro/repasses` e `POST /financeiro/movimentos/:id/anexos` (comprovantes);
  - `POST /estoque/compras/nota` (o XML, até 3 MB).
- 1 MB vale no `POST /estoque/compras`, que leva todos os itens da nota (`src/seguranca.js:66`).
- Conferido nas telas: `Fomito.lerImagem` é usado no cardápio, na logo e nos comprovantes, e o PDF do comprovante vai pelo `FileReader`. Não há outro envio de arquivo.
- Os limites de cada arquivo continuam nos serviços: 3 MB a foto, 5 MB o comprovante.
- Acima do limite, a resposta é 413 "O envio passou do tamanho permitido. Tente com menos itens ou uma imagem menor." (`src/seguranca.js:30`). O tratador de erros confere o 413 **antes** do ramo dos erros abaixo de 500 (`src/server.js:77`). Antes, o 413 do `express.json` caía nesse ramo e mostrava o texto técnico em inglês.

### M5 · CSRF

O cookie da sessão já é `SameSite=Lax`. Esta é a segunda camada (`src/seguranca.js:28-51`, ligada em `/api` em `src/server.js:27`, antes de ler o corpo). POST, PUT e DELETE recebem 403 "Requisição recusada." quando:
- o `Content-Type` não é `application/json`. Isso cobre o formulário de outro site (urlencoded, multipart e `text/plain`) e o POST sem corpo e sem tipo;
- o `Sec-Fetch-Site` é `cross-site`;
- o `Origin` existe e não é o deste servidor (`Host`) nem o da `URL_PUBLICA`. O `Origin: null` também é recusado. A porta padrão (`:443` no https, `:80` no http) é ignorada dos dois lados (`src/seguranca.js:35`).

Sem `Origin`, a chamada passa. Isso vale para chamadas de fora do navegador e para navegadores antigos, e o `SameSite` segura.

**Conferido nas telas:**
- toda escrita passa pelo `api.js`, com `Content-Type: application/json`: cardápio, QR, garçom, motoboy, painel e o login do Portal (`sessao.js`);
- o `keepalive` da liberação da Frente de caixa usa o mesmo `fetch`, com o mesmo cabeçalho;
- não há `sendBeacon`, `XMLHttpRequest` nem formulário enviado ao servidor;
- não existe rota de envio de arquivo com outro tipo. Por isso não há exceção.

### M4 · WhatsApp em massa

- Cada código conta, por hora, junto com o código de senha e o de troca de celular (`src/servicos.js:2507-2537`):
  - **5 por aparelho** (`X-Dispositivo`; sem ele, 5 pelo IP);
  - **30 por IP**, para caber o Wi-Fi da loja. Com 5 por IP, o 6º cliente da loja ficava sem código;
  - **60 na loja toda.**
- **Risco aceito, decisão do dono.** Quem tiver duas redes e celulares cadastrados pode gastar os 60 códigos da hora. Durante esse tempo, ninguém recebe código: o cliente vê a mensagem e tenta depois.
- **Só conta o código que o WhatsApp enviou.** Celular sem cadastro, pedido repetido em 45 s ou envio que falhou não gastam nada.
  - A vaga é reservada antes do envio e devolvida se ele falhar (`reservarCodigo` e `enviarCodigo`, `src/servicos.js:2522` e `:2529`). Assim, chamadas ao mesmo tempo não passam do limite.
  - `util.contador` faz essa conta (`src/util.js:59`).
- Mensagem: "Muitos pedidos de código agora. Tente novamente em alguns minutos."
- As rotas passam o IP e o aparelho (`src/rotas.js:369` e `:392`).
- **Troca de celular:** conferido que já pedia a sessão do cliente (`exigirCliente`) e um número diferente do atual ("Esse já é o seu celular."). O número novo também não pode ter cadastro. Isso já era assim; agora há teste.

### M2 · Login da equipe (só a parte técnica)

- **Limites do `/login`** (`src/rotas.js:50-57` e `:88-101`):
  - **60 por IP em 10 minutos**, certos e errados, de qualquer usuário. Sem esse limite, quem trocava o usuário a cada tentativa passava ileso e gastava CPU com o bcrypt do hash falso;
  - 10 por IP + usuário em 10 minutos, como antes;
  - a trava por usuário, com a regra abaixo.
- **A regra da trava por usuário** (`src/seguranca.js:76-135`, `criarTravaPorUsuario`). A versão anterior deixava o administrador de fora para sempre se alguém errasse a senha dele 1 vez a cada 15 minutos. Agora:
  1. **Espera crescente, com teto.** 5 erros na série dão 1 minuto; 10 erros, 5 minutos; 20 erros, 15 minutos. Cada erro a partir daí espera de novo. A espera conta do último erro e nunca passa de 15 minutos.
  2. **A série tem prazo.** Ela zera 1 hora depois do primeiro erro, quando a espera em curso termina, mesmo que os erros continuem espaçados. Quem erra 1 vez a cada 15 minutos não acumula para sempre. Acertar a senha também zera.
  3. **Só trava quem errou.** Com a conta travada, um IP que ainda não errou aquele usuário na série pode tentar, contido pelos 10 por IP + usuário. Ao errar, esse IP também fica travado. Quem ataca trocando de IP ganha 1 tentativa por IP novo enquanto a conta está travada.
  4. **O aparelho conhecido passa.** O aparelho que já entrou com sucesso naquele usuário ignora a trava por usuário (`src/auth.js:33-53`). Os outros limites continuam valendo para ele.
     - Ao entrar, ele ganha o cookie `fomito_aparelho`, assinado com o `JWT_SECRET`, com 180 dias e enviado só ao `/api/login`.
     - O cookie guarda só um HMAC do login, sem nome nem dado pessoal, e até 10 usuários por aparelho (o computador do balcão).
     - Sair não apaga o cookie.
     - Assim, o administrador entra do computador de sempre mesmo no Wi-Fi de quem está atacando.
  5. Conta o usuário digitado, exista ou não. A resposta não revela quem existe.
  6. Fica na memória: reiniciar o servidor zera.
- **Usuário que não existe** passa pelo bcrypt contra um hash falso fixo de custo 10 (`src/rotas.js:57` e `:95`), o mesmo custo das senhas de verdade. O tempo de resposta não revela quem existe.
- **A senha mínima não mudou.**

### M1 · `trust proxy`

- `app.set('trust proxy', …)` lê `TRUST_PROXY` (`src/server.js:21`, `src/seguranca.js:12`).
  - Vazio: 1, o valor de hoje.
  - Aceita `true`/`false`, um número de proxies ou uma lista de endereços.
- **Nada muda por padrão.** O valor certo depende de quantos proxies o Render põe na frente, e isso só se mede no Teste do Render. O roteiro da medição está no `PLANO-DE-PUBLICACAO.md` (1.7).
- **Cloudflare:** com a Cloudflare na frente do Render, o `X-Forwarded-For` chega com dois endereços (o do cliente e o da Cloudflare).
  - O caminho é aumentar `TRUST_PROXY` para 2, depois de medir.
  - O cabeçalho `CF-Connecting-IP` **não** foi usado. Ele só é confiável se toda chamada passar pela Cloudflare. O endereço `onrender.com` continua aberto, e qualquer pessoa pode mandar esse cabeçalho direto para ele.

### B4 · Cardápio público

- O cardápio do cliente sai sem `cardapio.arquivados` (os produtos antigos das cargas) e sem `cardapio.cargas` (`src/loja.js:174-178`).
- A config do cliente sai sem `caixa.taxaModo` (`src/loja.js:322-329`, `configPublica(config, { cliente })`; `src/estado.js:288`).
- Conferido que o `public/cliente/cliente.js` não usa nenhum dos três.
- A equipe recebe como antes: o administrador, o cardápio inteiro; o garçom, o motoboy e o atendente sem Configurações, o `taxaModo`.

### B5 · Logs

- **Celulares nos logs de erro só com os 4 últimos números** (`src/util.js:69-82`, `mascararCelulares`).
  - Só celular brasileiro: DDD válido (a lista da Anatel), depois o 9 e mais 8 números, com ou sem o 55 do Brasil, espaço, ponto, traço e parênteses.
  - Número de pedido, valor, hora, data em segundos ou milissegundos, CNPJ e chave de nota ficam como estão.
  - O telefone fixo (10 dígitos) não é mascarado. Não dá para separá-lo de um número qualquer de 10 dígitos, como uma data em segundos.
- A máscara vale em:
  - o erro 500 e a promessa sem tratamento (`src/server.js:14`, `:81` e `:89`). O "detail" do banco traz o celular, por exemplo `Key (telefone)=(…)`;
  - os erros do WhatsApp (`src/whatsapp.js:123`, `:131`, `:136` e `:239`);
  - o cadastro da mesa e o comprovante do convênio (`src/servicos.js:1744` e `:2886`);
  - o banco fora do ar na sessão (`src/auth.js:65`).
- **Com `WHATSAPP_SIMULAR=1`, a senha não vai para o log** (`src/whatsapp.js:166-174`).
  - A senha da conta nova é passada como segredo (`src/servicos.js:2729`). Só ela some, onde aparece na mensagem (`*senha*` vira `*••••*`); a mesma sequência em outro lugar do texto fica.
  - O celular aparece só com os 4 últimos números.
  - O código de 6 números continua aparecendo: é o que permite testar o primeiro acesso sem celular.
- **Aviso no log ao subir em produção** (`NODE_ENV=production`): com `WHATSAPP_SIMULAR=1` ligado, ou com `URL_PUBLICA` ausente ou inválida (`src/seguranca.js:149-158`, chamado em `src/server.js:124`). O sistema sobe mesmo assim.

### B1 · `URL_PUBLICA`

- Quando definida, `URL_PUBLICA` monta os links do WhatsApp (`src/seguranca.js:142-146`):
  - o link da conta nova criada pela loja (`src/rotas.js:423`);
  - os links de avaliação (`src/avaliacoes.js:24`, que já liam a variável e agora usam a mesma leitura).
- Só vale um endereço `http(s)` completo, conferido com `new URL`. Um texto como "fomito.com", sem `https://`, é ignorado e o log avisa.
- Sem ela, fica o comportamento de antes (o `Host` da requisição) e aparece o aviso do B5.
- Os QR Codes das mesas continuam pelo `Host`. Quem gera o QR é a equipe logada, que acessa pelo endereço certo.

### B6 · Trava das senhas erradas do cliente

**O problema.** A trava de 5 senhas erradas valia para a conta inteira. Quem soubesse o celular de alguém digitava 5 senhas erradas e deixava o dono sem entrar por 15 minutos.

**A solução** (`src/servicos.js:2456-2500`). A contagem passou a ser **por IP**, dentro do cadastro: `erros_senha = { ips: { marca do IP: { n, ate } } }`.
- Quem erra trava só as próprias tentativas. O dono, em outra rede, entra normalmente.
- Acertar zera só a contagem daquela rede.
- O IP não fica gravado. Vai só uma marca (HMAC com o `JWT_SECRET`, 16 caracteres), e ficam no máximo 50 redes travadas por conta.
- Quem tenta de muitas redes continua limitado pelos limites do `/cliente/entrar`: 20 por aparelho em 15 minutos e 600 por rede em 1 hora. Em cada rede, vale também esta trava.
- A trava antiga (`{ n, ate }`, sem `ips`) deixa de valer e é limpa no próximo acerto.
- **Limite:** no Wi-Fi da loja, todos saem pelo mesmo IP. Ali, quem errou 5 vezes trava quem está na loja tentando aquela conta.

### Garçom · botões de cancelar

- No app do garçom, "Cancelar este pedido" e "Cancelar a comanda" aparecem só para quem tem "Cancelar pedidos" (`public/garcom/garcom.js:154`, `:235` e `:258`, com `Fomito.pode("pedidos.cancelar")`). Antes os botões apareciam, e o servidor recusava ao tocar.
- "Tirar da conta" continua como estava, porque é uma decisão pendente com o dono.

### Correções da revisão independente

**Os três pontos que impediam a junção:**
1. **M2 · trava que podia durar para sempre.** A regra nova está na seção M2: teto de 15 minutos desde o último erro, série de 1 hora, trava só para quem errou e aparelho conhecido. O cenário do `trava.cjs` virou teste: 20 erros rápidos e depois 1 erro a cada 15 minutos por 6 horas.
   - O administrador entra 24 vezes em 24 de outro IP.
   - Entra também 24 em 24 do aparelho conhecido, no mesmo IP do atacante.
   - Rodado contra o código novo, o próprio `trava.cjs` dá `{ entrou: 24, recusado: 0 }`.
2. **Limite só por IP no `/login`:** 60 em 10 minutos.
3. **Ordem do 413:** a mensagem nova, antes do ramo dos erros abaixo de 500.

**Ajustes prováveis:**
- M4: 30 por IP com 5 por aparelho, contando só o envio que deu certo; os 60 na loja ficam registrados como risco aceito.
- `PUT /cliente/nome`: o limite das rotas do cliente e a recarga da lista no máximo 1 vez por segundo.

**Sugestões:**
- porta padrão no `Origin` e no `Host`;
- `URL_PUBLICA` validada;
- o passo "uma escrita pelo navegador funciona no Teste (sem 403)" no plano (1.7, passo 6);
- 60 conexões sem sessão no `/api/eventos`;
- 1 MB no `POST /estoque/compras`;
- a máscara só para celular com DDD;
- o log simulado mascarando só a senha.

### Testes

**Novos:**
- **`test/seguranca-publicacao.test.js`:**
  - A2:
    - as 60 conexões por IP e as vagas da equipe;
    - a junção de 250 ms;
    - as chamadas de verdade (`/cliente/sair` 10 vezes sem aviso; `/logout`, `/cliente/conferir` e `/estado` sem aviso; o 401 sem aviso; `/loja/aberta` com aviso e sem refazer a lista de clientes; o cadastro novo com aviso e a lista; entrar de novo sem aviso; trocar o nome com aviso, e sem refazer a lista se ela acabou de ser refeita).
  - M5:
    - o formulário urlencoded e o multipart com o cookie da equipe;
    - o `text/plain` com JSON;
    - o `Origin` de outro site, o `Origin: null` e o `Sec-Fetch-Site: cross-site`;
    - o DELETE;
    - o POST sem tipo;
    - o próprio site, a `URL_PUBLICA` e o GET com `Origin` de fora;
    - a porta padrão;
    - as telas só com JSON pelo `api.js`.
  - M6:
    - 200 kb recebe 413 nas rotas comuns;
    - 2 MB passa nas rotas de arquivo e 13 MB recebe 413;
    - a compra do estoque com 500 kb e 1,1 MB;
    - a mensagem do 413 e a ordem no `server.js`.
  - M1: a leitura do `TRUST_PROXY`.
  - M2:
    - as esperas com relógio falso;
    - o cenário do `trava.cjs`;
    - a série de 1 hora com erros espaçados e o IP que roda;
    - pelas rotas: o cookie do aparelho (`HttpOnly`, só no `/api/login`, sem o login); o IP que errou travado; o administrador entrando de outro IP e do aparelho conhecido no mesmo IP; 1 tentativa por IP novo com a conta travada; o 61º login do mesmo IP barrado;
    - o usuário inexistente passa pelo bcrypt de custo 10 e trava igual.
  - B6:
    - 5 erros de um IP travam aquele IP, e a dona entra de outra rede;
    - o IP não fica gravado;
    - a trava antiga deixa de valer.
  - B4: o cliente sem as três chaves; o administrador e o garçom como antes.
  - B5:
    - a máscara, com os casos do `hash.cjs`;
    - o log do modo simulado, num processo à parte com `WHATSAPP_SIMULAR=1`;
    - a senha que some só onde aparece;
    - os avisos de produção, com a `URL_PUBLICA` inválida.
  - B1: o link com o `Host` trocado.
- **`test/seguranca-codigos.test.js`** (M4):
  - 5 por aparelho, e outro aparelho na mesma rede continua;
  - sem `X-Dispositivo`, 5 pelo IP;
  - celular sem cadastro, repetição em 45 s e envio que falhou (WhatsApp fora do ar) não gastam o limite;
  - 30 por IP trocando de aparelho;
  - a troca de celular pede a sessão e outro número, e conta no mesmo limite;
  - o 61º código da hora é recusado mesmo de uma rede nova.
  
  Fica num arquivo próprio porque o limite da loja é um só no processo.
- **`test/ajuda-servidor.js`** (novo): o servidor de teste montado na ordem do `server.js`, com o mesmo tratador de erros (413 antes do "< 500", 503 repassado).

**Alterados:**
- **`test/permissoes-lote2.test.js`:**
  - o mapa lê também o último passo de cada rota;
  - teste novo: toda escrita da tabela avisa com o tipo certo, e `/logout`, `/cliente/sair` e as leituras não avisam (lista fixa com o motivo de cada exceção). O `PUT /cliente/nome` avisa sempre e refaz a lista por dentro;
  - a lista de passos do `server.js` ganhou o M5 e o M6.
- **`test/telas-permissoes.test.js`:** os botões de cancelar do garçom.

**Suíte:** 729 testes, todos passando (eram 688 na `e211364`).

### O que ficou para o dono (regras de negócio, não mexidas)

1. **A1 · Confirmar o celular no cadastro.**
   - Hoje, quem digita um celular sem cadastro cria a conta com nome e senha, sem provar que o número é dele. Com isso, passa a ver os pedidos já feitos com aquele número, inclusive endereço, complemento e referência, e pode avaliá-los (cenário 5 da revisão).
   - **Recomendação:** pedir o código de 6 números no WhatsApp do próprio número para criar a conta, o mesmo do "Esqueci a senha". Enquanto isso não for decidido, ligar os pedidos antigos à conta só depois do código.
   - Prioridade alta: é o único item que expõe dados de outra pessoa.
2. **M3 · Palavra-chave e QR da mesa.**
   - Com o código do QR, um visitante vê o resumo da comanda aberta. A palavra-chave pode ser tentada com um identificador de aparelho novo a cada palpite, porque a contagem é por aparelho (cenário 6).
   - **Recomendação:**
     - contar as tentativas da palavra por mesa e por IP, não por aparelho;
     - usar palavras mais longas, sorteadas de uma lista maior;
     - mostrar o resumo da comanda só a quem já entrou com a palavra;
     - trocar o código do QR quando a mesa for limpa e reimpressa.
3. **Senha mínima de 8.**
   - Hoje a senha mínima é de 4 caracteres para a equipe e para o cliente.
   - **Recomendação:** 8 para a equipe, sobretudo o administrador. A troca passa a valer na próxima senha, sem obrigar ninguém a trocar no dia. No cliente, pelo menos 6, para não dificultar o pedido.
4. **O resto do M2** (a parte que não é técnica).
   - **O risco real:** quem souber o login de um funcionário pode errar a senha dele de propósito e travá-lo por até 15 minutos de cada vez. O alcance é limitado:
     - a trava vale só para os IPs que erraram;
     - a série zera em 1 hora;
     - o funcionário entra normalmente de outra rede ou do aparelho em que já entrou antes (o cookie do aparelho);
     - quem ataca ganha só 1 tentativa por IP novo enquanto a conta está travada, e 60 por IP em 10 minutos no total.
   - O caso que sobra é o funcionário num aparelho novo, na mesma rede de quem ataca (por exemplo, o Wi-Fi da loja) e sem nunca ter entrado nesse aparelho. Ele espera a trava acabar, no máximo 15 minutos depois do último erro.
   - **Recomendação:**
     - aceitar a regra como está;
     - usar logins que não sejam o primeiro nome;
     - pedir que cada funcionário entre uma vez no aparelho que vai usar no dia a dia, para ele passar a ser conhecido.

## Lançar pedido sem textos de ajuda (07/12)

Pedido do dono: a janela Lançar pedido estava poluída. Saíram os textos explicativos (`public/painel/pedido.js`):
- a frase embaixo do título nas três formas da janela (Lançar pedido, Lançar itens da mesa e Editar pedido);
- as frases embaixo do celular (mesa e retirada);
- as instruções da lista vazia de itens (agora "Nenhum item ainda." e "Todos os itens foram removidos.");
- o texto do novo endereço ficou curto ("O endereço fica salvo no cadastro do cliente.").

Ficaram os avisos que mudam a ação (por exemplo, "A mesa já possui comanda aberta").

Roteiro: Pedidos › Lançar pedido, nas abas Entrega, Retirada e Mesa, e Editar em um pedido Novo.

---

## Cadastro com código e roteiro (07/12)

Branch `cadastro`, a partir da `qualidade` em `4b8e0cd` (729 testes). Duas decisões do dono de 07/12 (`PLANO-CAIXA-E-CONFIGURACOES.md`, seção 25):
- **Cadastro de cliente (item 24 de `PENDENCIAS-DO-DONO.md`; achado A1 da revisão de segurança):** criar conta exige o código de 6 números pelo WhatsApp, e "Meus pedidos" mostra só o que foi feito depois de criar a conta.
- **Roteiro do caixa zerado (item 22):** aplicar as três sugestões do ensaio local.

O QR e a palavra-chave da mesa (item 25) ficaram para o backlog e não foram mexidos.

### 1. Cadastro de cliente com código

**O problema.** Qualquer pessoa criava conta com o celular de outra, sem prova. Com a conta, via os pedidos feitos com aquele celular (inclusive no balcão, com endereço, complemento e referência) e podia avaliá-los em nome da outra pessoa.

**Como ficou para o cliente** (janela "Quem é você?" do cardápio):
1. Digita o celular e toca em **Continuar**.
2. Celular sem cadastro: o código vai na hora para o WhatsApp do próprio número, e a janela mostra "Crie seu cadastro", com o texto "Este é o seu primeiro acesso. Para confirmar que o celular é seu, enviamos um código de 6 dígitos para o WhatsApp (11) 9…. Informe seu nome, o código e crie uma senha.".
3. Preenche nome, código e senha e toca em **Criar cadastro e entrar**. Sem os 6 números, a tela avisa "Informe os 6 dígitos do código." antes de enviar.
4. **Não recebeu? Reenviar código** aparece nesse passo, como no primeiro acesso.

Celular com cadastro continua igual: com senha, pede a senha; sem senha (a loja ou a mesa cadastrou), manda o código do primeiro acesso.

**O que mudou no servidor:**
- **Rota nova `POST /cliente/cadastro/codigo`** (`src/rotas.js:374`). Manda o código só para celular **sem** cadastro (`src/servicos.js:2577`, `pedirCodigoCadastro`). Com cadastro, recusa com 409:
  - com senha: "Este celular já tem cadastro. Informe a sua senha para entrar.";
  - sem senha: "Este celular já tem cadastro na loja. Crie a sua senha com o código de primeiro acesso.".
- **Os mesmos limites do código de senha.** Por celular, somando com ele: 6 por hora e 10 por dia (`limiteCodigoSenha` e `limiteCodigoSenhaDia`). E o M4: 5 por aparelho, 30 por IP e 60 na loja por hora, somando os três tipos de código. A vaga é devolvida se o envio falhar. Pedido repetido em 45 s é recusado.
- **Mensagem do WhatsApp:** "Loja: seu código para confirmar o cadastro é \*123456\*. Não compartilhe com ninguém. Se não foi você, ignore esta mensagem.". Com `WHATSAPP_SIMULAR=1`, o código aparece no log com o celular mascarado, como os outros códigos.
- **`/cliente/entrar` com celular novo pede o código** (`src/servicos.js:2471`, `entrarCliente`; conferência em `:2500-2503`):
  - sem código: 400 "Para criar a conta, informe o código de 6 números enviado para o seu WhatsApp." (`src/servicos.js:2576`);
  - código errado: 400 "Código incorreto. Confira a mensagem no WhatsApp."; no 5º erro, 429 "Código incorreto várias vezes. Solicite um novo.", e o código deixa de valer;
  - código vencido (10 minutos) ou que ninguém pediu: 400 "O código expirou. Solicite um novo.";
  - o código é conferido **depois** do nome e da senha: nome ou senha fora da regra não gastam tentativa.
- **Código num só lugar.** A conferência dos três códigos (senha, cadastro e troca de celular) passou para `usarCodigo` (`src/servicos.js:2546`), e o envio dos códigos de senha e de cadastro, para `mandarCodigo` (`:2557`). Os textos, os prazos e as mensagens de erro continuam os mesmos. Cada tipo de código fica no seu mapa: o código do cadastro não serve para criar senha, e o contrário também não.
- **Tela** (`public/cliente/cliente.js`): campo do código também no passo "novo" (`:1766`), texto do passo (`:1786`), reenviar no passo "novo" (`:1799`), rota do código pelo tipo de celular (`:1808`), envio do código ao confirmar o celular novo (`:1840`), conferência dos 6 números (`:1847`) e o código no `entrar` (`:1850`; `public/compartilhado/js/clientes.js:63`).

**"Meus pedidos" desde a criação da conta** (decisão 2):
- **Coluna nova `clientes.conta_desde`** (`src/schema.sql:503-515`). A conta vê o que foi feito **a partir** dessa data. Vazio quer dizer "tudo".
  - **Conta nova:** a hora em que foi criada (padrão da coluna).
  - **Cadastros que já existiam:** a data em que foram criados (`criado_em`). A coluna é criada e preenchida juntas, uma vez só. Nas outras subidas do servidor, o bloco não faz nada.
  - **1º acesso por código** de um cadastro sem senha (a loja, a mesa ou o balcão criou): `conta_desde` fica vazio, e o histórico aparece inteiro (`src/servicos.js:2586-2597`, `definirSenhaComCodigo`). "Esqueci a senha" numa conta que já tinha senha não muda a data.
- **Onde vale o corte** (tudo o que a sessão do cliente vê de pedidos):
  - "Meus pedidos" (`src/estado.js:316-325`);
  - mesas pagas: só aparecem se a pessoa pediu nelas depois de criar a conta, e só essas rodadas ficam marcadas como dela (`src/estado.js:334-339` e `:357`);
  - avaliar pedido e mesa: o pedido de antes recebe 403 "Este pedido não é da sua conta."; a mesa, "Esta comanda não é da sua conta." (`src/avaliacoes.js:46-48`, `daConta`; `:72` e `:94`; rotas em `src/rotas.js:492-500`).
- **Endereços salvos:** não precisaram de corte. Eles ficam no próprio cadastro, e não nos pedidos do celular. A conta nova nasce sem endereço. O cadastro que já existia só abre com a senha dele ou com o código do primeiro acesso.
- **A equipe continua vendo tudo.** A ficha do cliente no painel (`GET /clientes/:telefone/historico`) mostra todos os pedidos do celular, como antes.

**Por que o primeiro acesso vê tudo e a conta nova não, se as duas provam o celular com o código.** O código prova que a pessoa tem o celular **hoje**. Não prova que foi ela quem fez os pedidos antigos com aquele número:
- a operadora reaproveita números de quem cancelou a linha;
- o celular pode ter sido digitado errado no balcão, ou ser de outra pessoa da casa.

No primeiro acesso, a loja já tinha ligado o cadastro a essa pessoa (nome e celular) quando ela pediu. O histórico é **do cadastro**, e o código confirma que quem entra é o dono desse cadastro. Por isso ele vê tudo, como o dono decidiu. Na conta nova, não existia cadastro: os pedidos antigos estão ligados só ao número, e a decisão 2 vale como proteção extra. O código e o corte juntos fecham o achado A1 mesmo nos casos em que o código sozinho não bastaria.

**Casos de borda conferidos:**
- **Troca de celular** pela conta: continua pedindo o código no número novo (`src/servicos.js:2629`). A conta leva a data dela. Os pedidos do número novo feitos depois dessa data passam a aparecer: o código provou o número novo, como no primeiro acesso.
- **Pedido do cardápio sem conta:** continua como antes. A mesa pelo QR funciona sem conta. Sem entrar, o aparelho vê só os pedidos dele em andamento nas últimas 12 horas. Entrega e retirada já pediam a conta.
- **QR da mesa e palavra-chave:** não foram mexidos (backlog).
- **"Novo cliente" do painel e "Cadastrar este cliente?" da Frente:** a loja cria a conta com senha e manda a senha pelo WhatsApp do cliente. A conta vê o histórico todo (R1, seção 3).

**Guias:**
- `docs/operacao/GUIA-ADMINISTRADOR.md:358` (Clientes) e `:395-396` (tabela "Se acontecer…"): o código para criar a conta e os pedidos antigos que não aparecem.
- `docs/operacao/GUIA-ATENDENTE-CAIXA.md:340-341`: o mesmo, para o balcão.
- `README.md:77`: a conta do cliente na lista de segurança. O item saiu dos "Próximos passos".

**Testes:**
- **Novo `test/cadastro-codigo.test.js`** (10 testes):
  - sem código: recusado, e nada é criado; código que ninguém pediu também;
  - código errado: recusado 4 vezes, o 5º dá 429, e o código certo não vale mais; pedido repetido em 45 s recusado;
  - código certo: cria a conta e já entra; nome ou senha fora da regra não gastam o código; `conta_desde` = agora; o celular com cadastro não recebe código de cadastro;
  - "Meus pedidos" da conta nova não mostra o pedido de balcão nem a mesa paga de antes e mostra os de depois; avaliar os de antes recebe 403, e os de depois passa; a equipe continua vendo os dois;
  - 1º acesso por código (cadastro sem senha): `conta_desde` vazio, e o pedido antigo aparece; o código de cadastro é recusado para esse celular; "Esqueci a senha" não muda a data;
  - WhatsApp fora do ar: 503, e o celular pede de novo em seguida;
  - M4: o 6º código do mesmo aparelho na hora é recusado;
  - `WHATSAPP_SIMULAR=1` (num processo à parte): o código aparece no log, sem o celular inteiro;
  - migração: o cadastro antigo vale desde `criado_em`; rodar o schema de novo não mexe em nada; cadastro novo vale desde agora.
- **Alterados:**
  - `test/permissoes-lote2.test.js:53` e `:262`: a rota nova no mapa (pública) e na lista das escritas que não avisam as telas (só manda o código). O `/cliente/entrar` continua avisando por dentro, só no cadastro novo;
  - `test/seguranca-publicacao.test.js:131-147` (A2): o cadastro novo pede o código antes; pedir o código não avisa nenhuma tela, e o cadastro avisa e refaz a lista de clientes, como antes.
- **Suíte depois do item 1:** 739 testes, todos passando (eram 729).

**Para o dono conferir no navegador** (servidor local com `WHATSAPP_SIMULAR=1`; o código aparece no terminal):
1. Abra o cardápio numa janela anônima e toque no ícone de usuário.
2. Digite um celular que nunca pediu na loja e toque em **Continuar**. Confira o título "Crie seu cadastro" e o campo **Código recebido no WhatsApp**. No terminal aparece "seu código para confirmar o cadastro é \*……\*".
3. Digite um código errado: aparece "Código incorreto. Confira a mensagem no WhatsApp.". Toque em **Não recebeu? Reenviar código**: antes de 45 s, aparece "Aguarde alguns segundos…".
4. Digite o código certo, o nome e a senha: aparece "Cadastro criado. Bem-vindo, …!".
5. Faça um pedido de retirada pelo próprio cardápio: ele aparece em **Meus pedidos** (foi feito depois da conta).
6. Com outro celular, faça antes uma venda na **Frente de caixa**: toque em "Usar o celular … sem cadastro" e, em **Cadastrar este cliente?**, toque em **Agora não**. Depois crie a conta desse celular pelo cardápio: **Meus pedidos** fica vazio, e a ficha do cliente no painel (depois de cadastrado) mostra a venda.
7. Primeiro acesso: use um celular que pediu pela mesa (QR) sem conta. No cardápio, ele pede o código do primeiro acesso; depois de criar a senha, **Meus pedidos** mostra os pedidos antigos.

### 2. Roteiro do caixa zerado: as três sugestões do ensaio

As três sugestões do ensaio local (`ensaio/ENSAIO-CAIXA-ZERADO-LOCAL.md`, 5.1) foram aplicadas no bloco único do roteiro (`ROTEIRO-CAIXA-ZERADO.md`, seção 3.4). O bloco continua um só, e o `rodar-bloco.cjs` continua lendo o SQL do próprio roteiro.

1. **Marcador de texto sem preencher para o bloco** (`ROTEIRO-CAIXA-ZERADO.md:243-251`, passo 0).
   - **Antes:** `'<DATA_E_HORA_DO_GO>'` e `'<NOME_DE_QUEM_AUTORIZOU>'` ficam entre aspas. Esquecidos, não davam erro de sintaxe, e o bloco gravava o texto do marcador no marco `caixa_zerado_v1` e na auditoria.
   - **Agora:** o passo 0, antes da trava e de qualquer gravação, para com "Marcador de texto sem preencher: data e hora do GO." ou "Marcador de texto sem preencher: nome de quem autorizou.". Vale também para o marcador preenchido com texto vazio ou só com espaços.
   - O cabeçalho do bloco diz isso (`:236`). Os marcadores numéricos continuam parando com erro de sintaxe.
2. **Caixa com destino no "Histórico do caixa antigo" para o bloco** (`ROTEIRO-CAIXA-ZERADO.md:304-308`, passo 3, "Condições").
   - **Antes:** `caixa_contas.destino_outros` é `ON DELETE SET NULL`. Se algum caixa mandasse o cartão e o Pix do fechamento para o "histórico", o `DELETE` do passo 5 esvaziaria esse destino sem avisar.
   - **Agora:** para com "Um caixa tem como destino o Histórico do caixa antigo: investigar.". Fica junto das outras condições, antes de qualquer `DELETE`. O caixa criado pela tela tem `papel` vazio: por isso a conferência usa `IS DISTINCT FROM 'historico'`, e não `<>`, que deixaria esses caixas de fora.
3. **Z5 explica o contador interno** (`ROTEIRO-CAIXA-ZERADO.md:170`). "Nada muda" virou "Nada muda nos dados", com a explicação: a sequência `caixa_auditoria_id_seq` (o `INSERT` da auditoria no passo 8) avança 1 a cada rodada a seco, porque o PostgreSQL não volta esse contador no `ROLLBACK`. Não tem efeito: o próximo registro da auditoria só pula um número, e isso aparece apenas numa comparação fina da fotografia.

**Junto:**
- Seção 4, passo 3 do roteiro (`:454-455`): os dois testes de recusa novos, com a mensagem esperada.
- `ensaio/rodar-bloco.cjs:12-13`: a ajuda do `--sem-preencher` diz a mensagem esperada para os marcadores de texto.
- `ensaio/ENSAIO-CAIXA-ZERADO-LOCAL.md:188`: a 5.1 registra que as sugestões 1, 2 e 3 foram aplicadas. A 4 (números da seção 1.2) continua só como observação.

**Prova, sem banco real.** Nada rodou no Neon, no `fomito_ensaio` nem no Docker. O teste novo **`test/roteiro-caixa-zerado.test.js`** lê o bloco do próprio roteiro, como o `rodar-bloco.cjs`, e roda no banco de teste (`fomito_cad_teste`) dentro de uma transação desfeita no fim. O `BEGIN` e o `COMMIT` do bloco saem; só as sequências avançam. Os marcadores numéricos são preenchidos com as contagens do momento.
- preenchido: o bloco roda até o fim, com a conferência do passo 9, e grava o GO informado no marco;
- data e hora do GO ou nome de quem autorizou sem preencher, vazio ou só com espaços: para no passo 0, com a mensagem de cada um;
- marcador numérico sem preencher: continua com erro de sintaxe;
- caixa com destino no histórico: para; o histórico sem ninguém apontando para ele sai normalmente no passo 5;
- o texto do Z5 tem a explicação do contador;
- no fim, o banco de teste não tem o marco nem o caixa histórico do teste.

De quebra, o teste confirma que o bloco roda até o fim com o esquema atual, com as tabelas das Etapas 4 e 5 (`perfis` e `formas_pagamento`).

**Para conferir** (não precisa de navegador): abra `ROTEIRO-CAIXA-ZERADO.md`, seção 3.2, e leia o Z5; na seção 3.4, procure "Marcador de texto sem preencher" (passo 0) e "Histórico do caixa antigo: investigar" (passo 3). O próximo ensaio local (`rodar-bloco.cjs --sem-preencher DATA_E_HORA_DO_GO --a-seco`) deve parar com a mensagem nova.

### 3. Correções da revisão independente

A revisão independente do lote deu "pronto para juntar" e pediu estes ajustes antes da junção. As linhas citadas nas seções 1 e 2 são as do commit delas (`0ea9c7d` e `0bec115`). As desta seção são as do commit das correções.

- **R1 · Cadastro feito pela loja vê o histórico todo** (`src/servicos.js:2757-2761`, `criarClientePelaLoja`). O "Novo cliente" do painel e o "Cadastrar este cliente?" da Frente de caixa gravam `conta_desde` vazio. A loja atestou a pessoa, como no 1º acesso de um cadastro da loja sem senha. Exemplo: a venda da Frente feita antes de "Cadastrar" aparece em "Meus pedidos".
- **R2 · Cadastros migrados que já tinham senha** (registro, sem mudança de código). Na migração, todo cadastro que já existia fica com o corte em `criado_em`, inclusive os que já tinham senha. Não dá para saber, pelo banco, se a senha veio de um cadastro pelo cardápio (sem prova do celular) ou de um 1º acesso por código. Por isso vale a regra mais segura, que é a decisão do dono: "a conta vale desde a data em que foi criada". O efeito é pequeno: só deixa de aparecer o pedido feito com o celular **antes** de o cadastro existir. A ficha do painel continua mostrando tudo.
- **R3 · Tela segue para o passo do código** (`public/cliente/cliente.js:1811-1820`, `mandarOuSeguir`; usado em `:1850` e `:1853`). Se o celular foi confirmado de novo em menos de 45 s, o servidor responde "Aguarde alguns segundos…". Agora a janela avança para o passo do código assim mesmo, porque o código anterior ainda vale, e mostra "O código enviado há pouco continua valendo. Confira o seu WhatsApp.". Vale para o cadastro novo e para o 1º acesso. Antes, a janela parava no celular.
- **R4 · Limite de contas novas por rede conta só a conta criada** (`src/rotas.js:64-77` e `:354-357`; `src/servicos.js:2503-2515`). Antes, cada tentativa com celular novo gastava 1 das 10 vagas da hora na rede, até com o código errado. Agora:
  - a vaga é reservada logo antes de conferir o código, sem nada assíncrono entre as duas conferências;
  - a vaga volta se o código não conferir ou a conta não for criada;
  - com a rede cheia, a resposta é 429 "Limite de cadastros novos nesta rede atingido. Aguarde alguns minutos e tente novamente.", e o código **não** é gasto.
- **R5 · Troca de celular numa conta com `conta_desde` vazio** (registro, sem mudança de código). A conta do 1º acesso ou do cadastro pela loja vê tudo. Se ela trocar de celular, passa a ver também o histórico do número novo, inclusive pedidos de antes. O risco é baixo e consciente: a troca exige a sessão da conta e o código no WhatsApp do número novo, e o número novo não pode ter cadastro. É o mesmo raciocínio do 1º acesso: quem provou o número novo e já é cliente atestado da loja.
- **R6 · Sem WhatsApp, sem cadastro novo pelo cardápio.** Sem o WhatsApp da loja conectado, ou com os 60 códigos da hora esgotados, nenhum cliente novo cria conta pelo cardápio. Nesse tempo, a equipe usa **Novo cliente** no painel (ou "Cadastrar este cliente?" da Frente). Registrado em:
  - `PENDENCIAS-DO-DONO.md`, item 28 (`:354-358`), que agora também cita o cadastro novo entre os códigos;
  - `docs/operacao/GUIA-ADMINISTRADOR.md:358` e `:395`;
  - `docs/operacao/GUIA-ATENDENTE-CAIXA.md:340`;
  - o comentário do M4 (`src/servicos.js:2526-2528`), que também passou a dizer o que não gasta código em cada tipo.
- **Segunda trava no teste do roteiro** (`test/roteiro-caixa-zerado.test.js:43-44`): o teste confere que o banco onde roda o bloco termina em `_teste`, além da trava do `ajuda-banco.js`.

**Testes novos** (`test/cadastro-codigo.test.js`):
- R1: venda da Frente com o celular sem cadastro; a loja cadastra (`criarClientePelaLoja`); `conta_desde` fica vazio, e a venda aparece em "Meus pedidos" (`:202`);
- R4: 12 tentativas sem conta criada não gastam a rede; 10 contas criadas na mesma rede passam; a 11ª recebe 429 sem gastar o código, e a mesma pessoa cria a conta de outra rede com ele (`:216`);
- R3: a tela segue para o passo do código no 429 dos 45 s, no cadastro novo e no 1º acesso (`:242`; conferência do texto da tela).

### Suíte

**748 testes, todos passando** (eram 729 na `4b8e0cd`): 13 do cadastro com código (`test/cadastro-codigo.test.js`, com os 3 das correções da revisão) e 6 do roteiro (`test/roteiro-caixa-zerado.test.js`). Saída da suíte inteira, depois das correções: `ℹ tests 748`, `ℹ pass 748`, `ℹ fail 0`, `ℹ cancelled 0`, `ℹ skipped 0`, `ℹ todo 0`.

## Telas Clientes e Convênios (07/12)

Pedido do dono: as duas telas no padrão de Caixas e Movimentações (números no topo, chips de filtro e tabela), limpas e inteiras num notebook de 14" (1280 e 1366 px com o menu aberto, sem rolar para o lado e sem quebrar linha em cabeçalho, filtro ou valor). No celular, a tabela de Clientes rola dentro do cartão e a de Convênios vira um cartão por cliente.

**Clientes** (`public/painel/clientes.js`, `painel.css`):
- Duas abas no topo, **Clientes** e **Reativar** (com a quantidade). Abre em Clientes; a aba, o filtro e a ordem ficam lembrados para cada pessoa neste computador (`fomito.filtroClientes.<usuário>`), como em Movimentações e Pedidos.
- O pódio saiu. No lugar, os números **Clientes**, **Ativos em 30 dias**, **Ticket médio** e **Para reativar** (este leva à aba Reativar). Os números são os mesmos de antes.
- Lista em tabela: Cliente (avatar com iniciais, nome, etiqueta do segmento e etiqueta Convênio, e o telefone embaixo), Pedidos, Ticket médio, Último pedido e Gasto total.
  - O título da coluna ordena; o segundo toque inverte; a seta mostra o sentido. O `<select>` de ordenar saiu. **Último pedido para cima** é a antiga ordem "Há mais tempo sem pedir" (o `title` do título diz isso). Quem nunca pediu fica sempre no fim. A ordem antiga guardada ("Há mais tempo sem pedir", "Pedido mais recente") é convertida.
  - **Mostrar mais** de 50 em 50. Busca por nome ou telefone e **Novo cliente** continuam; o clique na linha abre a ficha (a ficha não mudou).
- Pílulas Todos, Fiéis, Novos, Ativos, Em risco, Sumidos, Sem pedido e Convênio, com a contagem. A frase da dica embaixo saiu; a dica continua no `title`.
- Aba **Reativar**: o envio manual (Sumidos e Em risco), com a permissão `clientes.reativacao`. O cartão **Mensagem automática** saiu da tela (adiado pelo dono): o código, a rota e a configuração continuam; para religar, `MOSTRAR_MENSAGEM_AUTOMATICA = true` no topo do `clientes.js` (item no backlog).

**Relatórios › Clientes** (`public/painel/relatorios.js`): o ranking que era o pódio, numa tabela curta (Posição, Cliente, Pedidos, Em 60 dias, Gasto total) com o seletor **Gasta mais / Pede mais / Mais frequente** (lembrado com os filtros). Não usa caixa nem período e não vai ao servidor.
- **Permissão:** os números vêm de `Fomito.clientes.lista()`, e o servidor só manda a lista a quem tem Clientes, Frente de caixa ou Pedidos (`src/estado.js`). Com só a permissão de Relatórios a lista chegaria vazia. Por isso a aba aparece só para quem também tem `tela.clientes`; a aba lembrada sem essa permissão volta para Fluxo por categoria.

**Convênios** (`public/painel/convenios.js`, `painel.css`):
- Números do topo: **Conveniados**, **Em aberto nos convênios** (era "A receber", que confundia com o "A receber" das maquininhas), **Perto do limite** e **Fechamento chegou** (novo). Sem as frases embaixo; o detalhe fica no `title`. Os dois últimos filtram a lista com um toque.
- Chips com a contagem **Todos**, **Com saldo**, **Perto do limite** (90% ou mais), **Fechamento chegou** e **Desativados**, na mesma linha da busca e de **Novo convênio**.
- Tabela: Cliente (empresa e telefone embaixo), Em aberto, Limite (barra pequena e %, vermelha a partir de 90%; "Sem limite" quando 0), Fechamento (dia; com o valor vencido em vermelho embaixo), Última compra, Situação e as ações **Extrato**, **Receber pagamento** (só quando deve; no notebook o botão mostra "Receber" e o resto fica no `title`) e o lápis (com `convenios.gerenciar`). Ordem: ativos primeiro, depois o maior em aberto.
- Extrato, janela do convênio e recebimento não mudaram.

**Regra "Fechamento chegou"** (`src/convenio-fechamento.js`; o `GET /convenios` ganhou `ultimoFechamento`, `vencido` e `abertoDesde`):
- **Último dia de fechamento:** o dia mais recente, até hoje (inclusive), com o número do dia do fechamento. Dia 5: hoje 07/12 → 05/12; hoje 05/12 → 05/12; hoje 04/12 → 05/11.
- **Vencido** = compras feitas até o fim do último dia de fechamento − tudo o que já foi pago (pagamentos e descontos do acerto), nunca abaixo de zero. Os pagamentos abatem primeiro as compras mais antigas.
- **Fechamento chegou** = vencido maior que zero. O dia da compra é o do calendário no fuso da loja: compra às 23:30 do dia 5 entra; à 00:10 do dia 6 fica para o próximo fechamento.
- `abertoDesde`: a data da compra mais antiga que ainda não foi paga por inteiro.

**Testes:** `test/telas-clientes-convenios.test.js` (novo): a regra do fechamento (exemplos do dono, desconto, virada do dia, mês e ano anteriores), os campos novos do `GET /convenios` no banco, o ranking em Relatórios só com `tela.clientes`, a ordem das colunas de Clientes (inclusive "Há mais tempo sem pedir"), o cartão da mensagem automática fora da tela (e a constante que religa), o envio com `clientes.reativacao`, os filtros e números de Convênios e os botões por permissão. Conferido também num navegador sem tela (Chromium do Playwright, com a fonte Inter) em 1280, 1366, 1440, 1536 e 1920 px (sem rolagem lateral da página e sem quebra de linha em cabeçalho, filtro ou valor, com 1.400 clientes e valores de cinco dígitos) e em 390 px (celular: a página não rola para o lado).

**Roteiro para o dono conferir no navegador:**
1. Menu › **Clientes**: a página abre na aba Clientes, sem o pódio, com os quatro números e a tabela.
2. Toque em **Gasto total**, depois em **Último pedido** duas vezes: a seta inverte e, para cima, aparecem primeiro os que estão há mais tempo sem pedir.
3. Toque em **Sumidos** e busque um nome; toque na linha e confira a ficha.
4. Toque em **Para reativar**: abre a aba Reativar, sem o cartão "Mensagem automática". Saia e volte para Clientes: a aba escolhida continua.
5. Menu › **Relatórios** › **Clientes**: o ranking com Gasta mais, Pede mais e Mais frequente.
6. Menu › **Convênios**: os números do topo (com **Em aberto nos convênios**), os chips com a quantidade, a busca e **Novo convênio** numa linha.
7. Toque em **Fechamento chegou**: aparecem só os que devem compras de antes do último dia de fechamento, com o valor em vermelho embaixo do dia.
8. Em um conveniado que deve, toque em **Receber** e em **Extrato**: as janelas são as de sempre.
9. No notebook (1280 ou 1366 px), confira que nenhuma das duas telas rola para o lado.

### Correções da revisão independente (07/12)

A revisão aprovou a regra do fechamento e as permissões e apontou problemas de layout. Medido de novo no Chromium sem janela, pelo protocolo de depuração, com a barra de rolagem vertical clássica (área útil de 1265 px em 1280):
1. **Nome do cliente sumia no celular** (cliente com duas etiquetas). Abaixo de 1024 px, as etiquetas descem de linha e o nome fica com pelo menos 7em, com reticências; a partir de 1024 px, nome e etiquetas continuam numa linha. Menor nome visível: 95 px em 390, 700, 800, 1024, 1280, 1366 e 1536 px; nenhum com 0 px.
2. **Relatórios › Clientes no celular rolava a página para o lado**: o topo do cartão do ranking quebra linha (`flex-wrap`), como os outros. Em 390 px a página tem 390 de 390 px.
3. **Abas de Relatórios escondidas no notebook** (as nove mediam 1360 px). Os rótulos ficaram curtos, sem mudar o que cada aba faz: **Categorias** (era Fluxo por categoria), Fluxo diário, **Saldo** (Saldo em uma data), **Sessões** (Sessões e fechamentos), **Formas** (Formas de pagamento), Descontos, A receber, **Serviço** (Serviço por garçom) e Clientes. Agora as nove cabem numa linha em 1280, 1366 e 1536 px, sem rolagem interna. Se um dia não couberem, a barra quebra em duas linhas em vez de rolar escondida. O guia do administrador usa os nomes novos.
4. **Barra de Convênios em 1280 px**: chips mais justos e busca com no mínimo 100 px. Chips, busca e "Novo convênio" ficam numa linha em 1280 e 1366 px com 40 conveniados (contagens de dois dígitos) e com 140 (três dígitos), para quem tem `convenios.gerenciar`.
5. **Teste instável**: o `fase-c-p6` apaga o cliente do telefone dele antes de criar o convênio, e o `lote3c-chave` usa um telefone só dele (11912340303). Rodados um depois do outro, nas duas ordens, e com o cliente "Davi" deixado de propósito no telefone antigo: todos passam.
6. **Mensagem automática travada também no servidor**: `REATIVACAO_AUTOMATICA = false` em `src/reativacao.js`. A rodada de hora em hora não envia nada, mesmo com `config.clientes.reativacao.ativo` ligado no banco, já que o dono não tem mais o cartão para desligar. O envio manual pela aba Reativar continua. Há teste novo, um item no checklist do `PLANO-DE-PUBLICACAO.md` (conferir o valor no banco) e o backlog diz que religar o cartão exige religar a trava.
7. O `require` do `convenio-fechamento` foi para o topo de `src/servicos.js`. No guia, "passe o mouse" deu lugar à explicação de cada filtro, que vale também no tablet.

Roteiro para o dono (além do anterior): em **Relatórios**, conferir que as nove abas aparecem numa linha; em **Clientes**, no celular, conferir que o nome aparece mesmo com as etiquetas Convênio e do segmento.

## Respostas do dono (07/12)

Branch local `respostas`, criada da `qualidade` em `4b8e0cd`. Decisões da seção 25 do `PLANO-CAIXA-E-CONFIGURACOES.md` (itens 1, 3, 4, 7, 10, 11, 12 e 13 do `PENDENCIAS-DO-DONO.md`). O cadastro de cliente e o roteiro do caixa zerado ficaram de fora (outra branch).

### 1 · Tirar item já servido da conta da mesa

- **Servidor:** `tirarItemComanda` (`src/servicos.js`) recebe quem tira. Item de rodada **servida** pede "Cancelar pedidos e mesas"; sem ela, 403 com "Este item já foi servido. Para tirá-lo da conta, é preciso a permissão "Cancelar pedidos e mesas".". Item ainda não servido continua só com Comandas. O administrador pode tudo.
- A guarda da rota não mudou (`pode tela.comandas`): a conferência do item servido fica no serviço, porque depende da rodada. O mapa de rotas continua igual.
- **Tela:** no app do garçom (também dentro do painel, em Comandas e na Frente de caixa), a lixeira do item servido só aparece para quem tem a permissão (`podeTirarDa`, `public/garcom/garcom.js`).

### 2 · Correção de pagamento com desconto maior do administrador

- **Regra (decisão do dono, confirmada na revisão):** o limite de quem corrige vale sobre o **valor já autorizado**, não sobre o pedido inteiro.
  - Desconto máximo = desconto autorizado + limite % × (valor do pedido − desconto autorizado). O mínimo a cobrar é o valor autorizado menos o limite % dele.
  - Exemplo: pedido de R$ 100 com 30% do administrador, pago R$ 70. O Gerente (10%) corrige até **R$ 63**. Com 50% do administrador (R$ 50), até **R$ 45**.
  - Sem desconto autorizado, a regra é a de antes: o limite sobre o pedido inteiro (R$ 100 → até R$ 90).
  - Acréscimo do administrador não abre espaço para desconto: o limite vale sobre o pedido.
- **Como o sistema sabe o que foi autorizado:**
  - o desconto dado por quem não tem teto ganha a marca `semTeto` (no "Pagamento" do pedido e no "outro valor" da Frente, da mesa e da entrega);
  - a correção de valor guarda a venda logo depois dela (`venda: { base, soma }`) e, se foi feita por quem não tem teto, também `semTeto`;
  - vale o **último** ato de quem não tem teto (`descontoAutorizado`, `src/servicos.js`). Se o administrador desfaz o desconto (corrige para o valor cheio), o autorizado volta a zero.
- **Furos fechados nas revisões anteriores continuam fechados:**
  - correção de quem tem teto não muda o autorizado: correções seguidas não somam (cada uma conta sobre o autorizado, não sobre a anterior);
  - desconto dado por quem tem teto não abre espaço;
  - venda sem as marcas (de antes desta versão) segue a regra de antes.
- **Mensagem** (só quando há desconto autorizado): "O desconto passa do seu limite de 10% sobre o valor já autorizado (R$ 70,00): o mínimo a cobrar neste pedido é R$ 63,00. Chame quem tem permissão.". Sem desconto autorizado, a mensagem é a de antes.

### 3 · Edição de pedido com desconto em R$

- **Regra final:** o limite é sempre o de **quem edita** (`tetoDaEdicao`, `src/servicos.js`). O teto guardado no desconto continua gravado, mas não vale na edição.
  - administrador: sem limite, edita livre;
  - quem tem "Dar desconto ou acréscimo": o limite dele (um perfil antigo sem limite edita livre);
  - quem **não** tem a permissão de desconto (ex.: o Atendente padrão e o perfil Caixa): limite 0. Ele não pode fazer o desconto crescer em %.
- A edição só é recusada quando o desconto **cresce em %** (o pedido diminui, e o mesmo valor em R$ pesa mais) **e**, depois de editar, passa desse limite. Acrescentar item (o % cai) ou editar sem mudar o total é sempre permitido. Reduzir o pedido e passar do limite é recusado, mesmo que o % de antes já estivesse acima dele.
- Mensagens:
  - com limite: "Remova ou altere o desconto antes de editar o pedido: ele passaria do limite de 10%.";
  - sem a permissão de desconto: "Remova ou altere o desconto antes de editar o pedido: com o pedido menor, ele passaria a pesar mais, e seu acesso não permite dar desconto.".
- O desconto em % acompanha o total, como antes. O desconto continua sem poder ficar maior que o novo total.
- `editarPedido` e `tirarItemComanda` passaram a recusar (403) quando não recebem quem faz. As duas rotas passam a pessoa.

### 4 · Perfil com desconto e limite em branco

- **Servidor:** com "Dar desconto ou acréscimo", o limite é obrigatório, de 0 a 100 (`lerTetoDoPerfil`, `src/permissoes.js`). Em branco ou fora disso: 400 com "Informe o limite de desconto do perfil, de 0% a 100%. Para não limitar, informe 100%.".
- 0% passa a valer no perfil (a pessoa só dá acréscimo).
- Os perfis já gravados sem número ficam como estão: nada é reescrito. Só ao salvar esse perfil de novo o número é pedido.
- **Tela:** saiu "Em branco: sem limite em %."; entrou "Obrigatório, de 0% a 100%. Para não limitar o desconto, informe 100%. O acréscimo vai até R$ 200,00.". A tela confere antes de enviar.
- **Limite só da pessoa (Equipe › Pessoas › Ajustes só desta pessoa):**
  - aceita de 0% a 100% (antes, só acima de 0);
  - ao **Liberar** "Dar desconto ou acréscimo" para uma pessoa cujo perfil não dá desconto, o limite dela passa a ser obrigatório. Em branco, o servidor responde 400 com "Informe o limite de desconto só desta pessoa, de 0% a 100%: o perfil dela não dá desconto. Para não limitar, informe 100%.", e a tela avisa antes de enviar;
  - no perfil que já dá desconto, em branco continua valendo o limite do perfil;
  - se o perfil perde "Dar desconto" depois, quem tinha a permissão liberada só para si e sem limite próprio fica com **limite 0** (`tetoDe`, `src/permissoes.js`). A pessoa dá acréscimo, mas não desconto, até o administrador informar o limite dela. A tela da pessoa mostra "desconto até 0%" e avisa no campo do limite.

### 5 · Repasse com motivo opcional

- **Tela:** o Motivo do repasse virou "(opcional)". Sem motivo nem observação, o servidor descreve o repasse como "Origem → Destino".
- **Servidor:** nunca exigiu o motivo do repasse (a obrigação era só da tela). Entrada e saída continuam com a categoria; o comprovante continua valendo para todos.

### 6 · Movimentações lembra o caixa escolhido

- O filtro de caixa fica lembrado neste computador, como o período, o tipo e a busca. Antes, ao entrar pelo menu, ele voltava a "Todos os caixas".
- O caixa lembrado que não existe mais, ou que a pessoa não vê, sai do filtro (sem nenhum, volta a "Todos os caixas").
- A marca `fin.atalho`, que só servia para zerar o filtro, saiu.

### 7 · Correção de valor no relatório de descontos

- Uma conta só para o servidor e a tela: `correcoesDeValor` (`public/compartilhado/js/contas-caixa.js`).
  - Uma linha por venda (mesa ou pedido), somando as correções de valor de todas as partes.
  - Não entram: a redivisão da mesa (só reparte; a soma não muda), a troca só de forma ou de caixa, o pagamento desfeito ou estornado e a venda rápida.
  - A mesma correção regravada numa versão seguinte (serviço da conta refeito, lote 10c) conta uma vez.
- **O que a correção soma nos totais** (revisão R1): a venda é comparada com o valor dela.
  - A correção para cima abate primeiro o desconto daquela venda; só o que passar do valor da venda vira acréscimo.
  - Do mesmo jeito, a correção para baixo abate primeiro o acréscimo.
  - Exemplo: 50% do administrador (pago R$ 50), corrigido para R$ 100 e depois para R$ 90. Ficam R$ 10 de desconto e R$ 0 de acréscimo.
- **Relatórios › Descontos** (`src/caixa/relatorios.js`):
  - a linha da correção tem a etiqueta "Correção de pagamento" e mostra o valor do pedido (coluna "Pedido"), o pago antes, o cobrado agora e a diferença que a correção fez;
  - os totais e as quantidades são contados por venda: cada venda conta uma vez em "Descontos concedidos" ou em "Acréscimos cobrados" (revisão R2);
  - a linha entra quando a parte com a última correção está ativa num dos caixas e no período escolhidos.
- **Exportação (CSV e PDF):** "Valor do pedido" é o valor da venda, e o motivo da linha começa com "Correção de pagamento (pago antes R$ …):".
- **Página de um dia (Histórico):**
  - o bloco **Descontos e acréscimos** mostra as mesmas linhas ("Pedido R$ … · pago R$ … · corrigido para R$ …") e soma pelo mesmo critério;
  - o "já com R$ … de desconto" do card Total de vendas usa a mesma conta do bloco (revisão R3). Nessa página, os números são calculados na hora, a partir dos lançamentos do dia, também nos dias já fechados. Por isso, nenhum texto precisou mudar.
  - Na página Caixas (dia aberto), a linha "Vendas do dia … de desconto" usa a mesma conta: o servidor manda o número pronto no resumo do turno (`descontosDoDia`, com `contasCaixa.descontosComCorrecoes`). Quem não tem "Ver saldos" não recebe o valor.
  - O resumo gravado no fechamento do dia (`ajustes`) não mudou.
- **Nada conta em dobro:** o desconto dado na venda continua na linha dele (o `ajuste` do lançamento), e a correção entra só com o que ela muda.

### 8 · Histórico de fechamentos: chips do Resultado numa linha

- Textos: "Sem diferença no fechamento" → **"Sem diferença ao fechar"** e "Conferido com ajuste" → **"Com ajuste"**. Na tabela, a etiqueta continua "Conferido com ajuste".
- No notebook (761 a 1536 px), o chip tem 8 px de cada lado (eram 10 px) e não quebra o texto.
- Nenhum chip foi escondido. Estimativa: cerca de 850 px dos 931 px livres a 1280 px.

### Correções da revisão independente (07/12)

A revisão deu "não pronto". O que mudou:
- **A1 e A3:** na edição de pedido, o limite passou a ser sempre o de quem edita. Quem não dá desconto tem limite 0. Antes, o Atendente padrão e o perfil Caixa editavam sem limite, e o teto guardado no desconto valia no lugar do de quem edita.
- **A2:** a correção de pagamento passou a valer sobre o valor já autorizado (R$ 70 → até R$ 63). A primeira versão somava o limite ao desconto (R$ 50 → até R$ 40).
- **P1 e P2:** o limite só da pessoa passou a ser obrigatório quando só ela tem desconto e a aceitar 0%.
- **Guardas:** editar pedido e tirar item recusam sem saber quem faz.
- **R1, R2 e R3:** no relatório e na página do dia, a correção para cima abate primeiro o desconto da venda; os totais contam cada venda uma vez; a linha mostra o valor do pedido; e o card do dia bate com o bloco.

### Ajustes da conferência (07/12)

- **Página Caixas, dia aberto:** a linha "Vendas do dia … de desconto" passou a usar a mesma conta da página do dia (com as correções de valor).
- **Limite da liberação própria:** se o perfil perde "Dar desconto", quem tinha o desconto liberado só para si e sem limite próprio fica com 0% (só acréscimo).

### Testes

- **Novos:**
  - `test/respostas-dono-0712-descontos.test.js`: itens 1 a 4, o limite 0 da liberação própria e as correções A1, A2, A3, P1, P2 e das guardas, no servidor e nas telas. Inclui os cenários da revisão: E1 a E3 e C1, C2 e C5 a C7;
  - `test/respostas-dono-0712-caixa.test.js`: itens 5 a 8, com a conta `correcoesDeValor`, o relatório (inclusive o C1 da revisão), os totais por venda, a exportação, o card do dia, o repasse e as telas.
- **Alterados:**
  - `test/permissoes-lote4.test.js`: teto 0 passa a valer no perfil; em branco e −1 recusam; a mensagem do limite fora de 0 a 100;
  - `test/telas-permissoes.test.js`: a lixeira do item servido;
  - `test/etapa5-publicacao-neutra.test.js`: as marcas novas (`semTeto` e `venda`) ficam fora da comparação com a referência. Os lançamentos e os totais continuam iguais. A referência não foi gravada de novo;
  - `test/editar-pedido.test.js`, `test/etapa5-entrega.test.js`, `test/juncao-turno-antigo.test.js` e `test/permissoes-lote6b.test.js`: passam quem edita o pedido.
- **Suíte:** 747 testes no lote, todos passando (eram 729 na `4b8e0cd`; 18 novos nos dois arquivos). Depois da junção com o cadastro e as telas Clientes e Convênios, e com os ajustes da conferência: **773 testes, todos passando**.

### Roteiro curto para o dono conferir no navegador

1. **Tirar item servido:** num perfil com Comandas e sem "Cancelar pedidos e mesas", abra uma mesa com um item servido e outro ainda na cozinha. A lixeira aparece só no da cozinha. Com o administrador, aparece nos dois.
2. **Correção com desconto do administrador:**
   - como administrador, registre o pagamento de um pedido de R$ 100 cobrando R$ 70;
   - entre como Gerente (10%) e, em Movimentações, corrija o pagamento para R$ 63: passa;
   - tente R$ 62,99: aparece "o mínimo a cobrar neste pedido é R$ 63,00".
3. **Editar pedido:**
   - como administrador, dê R$ 30 de desconto num pedido novo de R$ 100;
   - como Atendente (sem desconto) ou como Gerente, tire itens do pedido: aparece "Remova ou altere o desconto…";
   - acrescente um item: a edição passa;
   - como administrador, tirar itens passa.
4. **Perfil e pessoa:**
   - em Equipe › Perfis › Novo perfil, marque "Dar desconto ou acréscimo" e deixe o limite em branco. Ao salvar, aparece a mensagem pedindo o número. Com 100, salva;
   - numa pessoa do perfil Atendente, em "Ajustes só desta pessoa", libere "Dar desconto ou acréscimo" e deixe o limite em branco. Ao salvar, aparece a mensagem pedindo o limite dela.
5. **Repasse:** em Nova movimentação › Repasse, registre sem motivo. Na lista, aparece "Origem → Destino".
6. **Movimentações:** escolha um caixa no filtro, vá para outra página e volte pelo menu: o caixa continua escolhido.
7. **Relatório de descontos:**
   - depois do passo 2, abra Relatórios › Descontos;
   - aparecem a linha do desconto de R$ 30 e a da correção, com "Correção de pagamento", "Pedido R$ 100,00" e "pago antes R$ 70,00";
   - o total de descontos é R$ 37,00, e a venda conta uma vez;
   - exporte em CSV e confira o motivo.
8. **Histórico de fechamentos:** num notebook de 1280 px (ou com a janela nessa largura), os sete chips de Resultado ficam numa linha só.

## Menu lateral mais curto (07/12)

Pedido do dono: Equipe, Configurações e Sair já estão no menu das iniciais (topo), então saíram do menu lateral (`public/painel/index.html`). O rodapé do menu ficou só com "Ver cardápio do cliente".
- O atalho **Equipe** no menu das iniciais passou a seguir a permissão da página ("Ver a equipe"), e não só o administrador: quem via a Equipe pelo menu lateral (só leitura) continua chegando a ela (`public/painel/painel.js`, `podeVer("equipe")`). O atalho Configurações segue a permissão dela, como antes.
- O botão Sair do menu lateral saiu; o Sair do menu das iniciais continua (e o do garçom e do motoboy não mudou).
- Guias atualizados (administrador e atendente/caixa).

Roteiro: entre como administrador e como atendente; confira o menu lateral sem Equipe, Configurações e Sair, e o menu das iniciais com Equipe (atendente: só a lista), Configurações (quem tem a permissão) e Sair. Repita no celular.

## Equipe padronizada (07/12)

Pedido do dono (seção 26 de `docs/qualidade/PLANO-CAIXA-E-CONFIGURACOES.md`): a tela Equipe no mesmo padrão de Caixas, Movimentações, Clientes e Convênios. **Só tela:** o servidor de permissões (`src/permissoes.js`) e as regras não mudaram. Continuam iguais:
- só o administrador cria, edita e exclui; quem tem "Ver a equipe" vê só a lista;
- os tipos de acesso (Administrador, perfil do painel, Garçom, Motoboy) e o perfil do sistema;
- o limite de desconto obrigatório no perfil e na liberação só da pessoa quando o perfil não dá desconto (0 a 100, com as mensagens de hoje);
- quem tem o desconto liberado só para si e sem limite próprio fica com 0;
- a senha e o "sair de todos".

### O que mudou

1. **Pessoas em tabela** (`public/painel/equipe.js`, `tabelaPessoas`):
   - dentro do cartão, uma barra com os chips **Todos**, **Administradores**, **Painel**, **Garçom** e **Motoboy** (com a contagem), a busca por nome ou usuário e **Novo acesso**;
   - colunas **Nome**, **Usuário**, **Acesso** e **Ações** (lápis e lixeira; o administrador sem lixeira);
   - cada perfil com a sua cor (azul, rosa, ardósia; depois, cinza), diferente do roxo do Administrador, do laranja do Garçom e do verde do Motoboy. O resumo do que a pessoa pode ("11 telas · 6 ações…" e a lista por grupo) foi para o `title` da etiqueta. Quem tem ajustes ganha a etiqueta **Com ajustes** (o `title` diz quantas liberadas, bloqueadas e o limite próprio);
   - o chip fica lembrado para cada usuário neste computador (`fomito.filtroEquipe.<usuário>`), como em Clientes;
   - quem só vê a equipe recebe a mesma tabela, com chips e busca, sem ações e sem "Novo acesso". O perfil não vem para essa pessoa: quem é de um perfil aparece como **Painel**;
   - no celular, cada pessoa vira um cartão (nome e ações em cima; usuário e acesso embaixo), sem apertar o nome.
2. **Perfis em tabela com ações em ícones** (`abaPerfis`): **Editar**, **Duplicar** (ícone novo `copiar` em `public/compartilhado/js/icones.js`) e **Excluir**, numa linha. "O que pode" numa linha, com a lista no `title`. O excluir desligado leva o motivo no `title` (no botão e no invólucro, porque botão desligado nem sempre mostra o `title`). No celular, cartões.
3. **Janela do perfil legível** (`janelaPerfil` e `eqListaDeMarcar`):
   - os grupos um embaixo do outro, cada um com o título em h3 e **Marcar todos** ou **Desmarcar todos**;
   - rótulos curtos só na tela (`EQ_CURTO`; ex.: "Revisar e travar o mês", "Gerenciar o estoque"), com o nome completo do catálogo no `title`. O catálogo compartilhado (`public/compartilhado/js/permissoes.js`), que o servidor e as mensagens usam, **não mudou**, nem as chaves;
   - o limite **até __ %** na linha de "Dar desconto ou acréscimo"; a dica do limite e a nota do perfil do sistema foram para o `title` (a nota, na etiqueta "Do sistema" do topo);
   - no computador (a partir de 900 px), as telas em três colunas e as ações em duas; no celular, uma.
4. **Janela da pessoa enxuta** (`janelaPessoa`):
   - os 29 conjuntos de três botões (Como no perfil / Liberar / Bloquear) viraram a mesma lista de marcar da janela do perfil, já preenchida com o que a pessoa pode;
   - marcar o que o perfil não dá = liberar (`mais`); desmarcar o que o perfil dá = bloquear (`menos`); o que fica igual ao perfil não grava nada (`eqMarcar`);
   - o que é diferente do perfil ganha a etiqueta **Só desta pessoa** (o `title` diz se foi liberado ou bloqueado, e o limite próprio na linha do desconto). O grupo com diferença ganha **Voltar ao perfil** (`eqVoltarAoPerfil`; em Pedidos e pagamentos, apaga também o limite só da pessoa);
   - o limite só da pessoa fica na linha do desconto, com as regras de hoje. Ele aparece com o desconto marcado ou quando já tem número (o servidor recusa limite sem desconto: o número fica à vista para apagar);
   - o resumo "O que a pessoa pode" saiu (a lista já mostra tudo). A frase "Você não pode mudar o seu próprio tipo de acesso" e as dicas foram para o `title`;
   - o nome da pessoa vai no subtítulo, como em Convênios. Nome, usuário, senha e tipo ficam numa linha no computador.
5. **Regra ao trocar o perfil na janela da pessoa** (corrigida na revisão, abaixo): trocar o perfil **não mexe** nos ajustes guardados, como na janela antiga. Só os cliques da pessoa mudam `mais` e `menos`. A lista mostra o resultado com o perfil escolhido.
6. **O PUT é o mesmo da janela antiga.** A janela continua guardando `{ chave: "mais" | "menos" }` e manda o mesmo corpo `{ perfil, perfilId, mais, menos, teto }` (`eqCorpoDoPerfil`). O teste e a conferência no navegador estão na parte "Correções da revisão", abaixo.
7. **CSS** (`public/painel/painel.css`): o bloco antigo da Equipe virou "EQUIPE PADRONIZADA", no mesmo lugar. Saíram `.membro`, `.membro__info`, `.membro__acoes`, `.eq-ajustes`, `.eq-ajuste`, `.eq-resumo` e `.eq-resumo__grupo` (procurados em todo `public/`: só a Equipe usava). Nenhuma regra compartilhada foi reescrita; as cores novas de etiqueta são `eq-tag--*`.

### Medidas (Chromium sem janela, painel de verdade com `/api/*` falso)

Área útil: 1265 px (1280), 1351 px (1366) e 1521 px (1536), com a barra de rolagem do Windows. Janela: altura do conteúdo / altura que cabe na tela.

| Tela | 390 px | 1280 px | 1366 px | 1536 px |
|---|---|---|---|---|
| Pessoas | sem rolagem lateral; cartões | sem rolagem lateral; 811 px | sem rolagem lateral; 811 px | sem rolagem lateral; 793 px |
| Pessoas (só ver) | sem rolagem lateral | sem rolagem lateral | sem rolagem lateral | sem rolagem lateral |
| Perfis | sem rolagem lateral; cartões | sem rolagem lateral | sem rolagem lateral | sem rolagem lateral |
| Janela da pessoa (existente) | tela cheia, 1555 px | **811 / 720** (antes 2466) | 811 / 720 (antes 2466) | 811 / 720 |
| Janela da pessoa (nova) | tela cheia, 1504 px | 802 / 720 (antes 604, com os ajustes recolhidos) | 802 / 720 | 802 / 720 |
| Janela do perfil | tela cheia, 1264 px | 811 / 720 (antes 926) | 811 / 720 (antes 926) | 811 / 720 |

- Em 1280, 1366 e 1536 px: nenhuma rolagem para o lado e nenhum cabeçalho, chip, rótulo, etiqueta ou botão quebrando linha. Antes, três rótulos da janela do perfil quebravam.
- Em 390 px: nenhuma rolagem para o lado. Duas linhas passam para baixo, sempre a do desconto (o rótulo em si não quebra):
  - na janela da pessoa, quando o desconto é só dela, a etiqueta "Só desta pessoa" desce para debaixo de "Dar desconto ou acréscimo até __ %";
  - na janela do perfil com desconto (ex.: Gerente), o campo "até __ % *" desce para debaixo de "Dar desconto ou acréscimo".
- Nos cartões de Perfis, "O que pode" tem uma linha própria.
- A janela nova da pessoa ficou mais alta que antes (604 → 802 px) porque a lista agora vem aberta, já marcada pelo perfil do sistema.

### Testes

- `test/telas-equipe.test.js` reescrito. Protege o que protegia: só o administrador gere, as rotas, os tipos, os ajustes, o limite. Novos: a tabela (com e sem ações), os chips lembrados, a lista de marcar, os rótulos curtos (o catálogo não muda), os ícones de Perfis e a **equivalência com a janela antiga** (refeita na revisão, abaixo).
- `test/respostas-dono-0712-descontos.test.js`: o resumo saiu da janela. A regra do 0% continua conferida pela dica do limite e pelo servidor.
- `test/telas-permissoes.test.js`: `equipe.js` passa a ter uma comparação com "admin" (o botão remover), e não duas; o resumo "Tudo" virou o `title` da etiqueta.
- Suíte: **793 testes, todos passando** (eram 773 na `5d715cc`; 20 a mais em `telas-equipe`, com os 15 casos de equivalência e a prova da troca de perfil). Código no commit `cc1ca6e`.

### Roteiro curto para o dono

1. **Pessoas:** Equipe › Pessoas. Toque em **Garçom**: só os garçons. Saia, entre de novo: o chip continua. Digite parte de um nome em **Buscar**. Pare o mouse sobre a etiqueta de um perfil: aparece o que a pessoa pode.
2. **Ajuste de uma pessoa:** no lápis de alguém do Atendente, marque **Relatórios** e desmarque **Exportar**. As duas linhas ganham "Só desta pessoa", e os grupos ganham **Voltar ao perfil**. Salve: a linha da pessoa mostra **Com ajustes**.
3. **Voltar ao perfil:** abra a mesma pessoa e toque em **Voltar ao perfil** em Telas: Relatórios volta a ficar desmarcado, sem etiqueta. Salve.
4. **Desconto só dela:** marque **Dar desconto ou acréscimo** numa pessoa do Atendente e salve com o limite em branco: aparece a mensagem pedindo o limite. Informe 10 e salve.
5. **Trocar o perfil:** numa pessoa do Atendente, marque **Relatórios** e desmarque **Clientes**. Troque o Tipo de acesso para **Gerente**: "Relatórios" fica marcado sem a etiqueta (o Gerente já dá; o mouse sobre o nome mostra "o perfil também dá"), "Clientes" continua desmarcado com a etiqueta. Volte para **Atendente**: as duas etiquetas voltam. Salve e abra de novo: Relatórios liberado e Clientes bloqueado.
6. **Perfis:** em Equipe › Perfis, os três ícones ficam numa linha. Pare o mouse sobre a lixeira desligada: aparece o motivo. Toque em **Editar** num perfil: os grupos com título, **Marcar todos** e o limite ao lado de "Dar desconto ou acréscimo".
7. **Celular:** repita 1 e 6 no celular: cartões, sem arrastar a tela para o lado.
8. **Quem só vê:** entre como Atendente e abra Equipe: a mesma tabela, sem lápis, sem lixeira e sem "Novo acesso".

### Correções da revisão independente (07/12)

A revisão deu "não pronto". O dono confirmou que as 3 colunas dentro do grupo ficam. O que mudou (`public/painel/equipe.js`):

1. **Trocar o perfil apagava ajustes (média-alta).** A regra da primeira versão tirava o ajuste que ficava igual ao perfil escolhido. Ao passar por um perfil e voltar, ele se perdia. Exemplos:
   - Gerente com desconto e Relatórios bloqueados → Caixa → Gerente gravava `mais: [], menos: []`: a pessoa ganhava desconto de 10% e Relatórios;
   - Atendente com Clientes bloqueado → Caixa → Atendente: a pessoa ganhava Clientes.

   **Regra nova, a da janela antiga:** trocar o perfil não mexe nos ajustes guardados. Só os cliques da pessoa mudam `mais` e `menos` (`eqTrocarPerfil` saiu).
   - A lista mostra o resultado com o perfil escolhido.
   - "Só desta pessoa" e "Voltar ao perfil" aparecem só quando o ajuste muda o resultado nesse perfil (`eqDiferenca`).
   - O ajuste que não muda nada no perfil escolhido continua gravado, como na antiga. Ex.: Pedidos liberado e o perfil já dá. A linha aparece como está, sem a etiqueta. O `title` do rótulo avisa: "Liberado só para esta pessoa (o perfil também dá)" ou "Bloqueado só para esta pessoa (o perfil também não dá)".
   - "Voltar ao perfil" desfaz só os ajustes que mudam o resultado no grupo.
   - "Marcar todos" mexe só nas caixas que mudam, como clicar em cada uma.
2. **Teste de equivalência de verdade.** As duas janelas de verdade (`janelaPessoa` da `5d715cc` e a nova) são abertas com um DOM falso. Cada uma é dirigida pelos eventos que escuta:
   - na nova: o `change` do select do perfil, o `checked` das caixas, o `data-marcar` de "Marcar todos", "Voltar ao perfil" e o limite;
   - na antiga: os botões Como no perfil, Liberar e Bloquear.

   Em cada caso o PUT é comparado como texto, caractere por caractere. Nenhum caso tem clique a mais na antiga. São 22 casos, mais o da chave fora do catálogo. Entre eles: Atendente → Gerente; trocar e voltar com bloqueio e com liberação; Gerente sem desconto → Caixa → Gerente; um terceiro perfil e volta; ajuste redundante (sem mexer, com "Marcar todos" e desmarcado); limite digitado num perfil que dá desconto. Testes à parte conferem:
   - as etiquetas ao trocar de perfil;
   - que "Voltar ao perfil" aparece ao digitar o limite;
   - os dois exemplos da revisão.

   No Chromium sem janela, com cliques de verdade, o PUT saiu igual nas duas janelas. O roteiro da revisão (Carla e Gui pelo teclado no Tipo de acesso) grava o que a pessoa já tinha.
3. **Chave fora do catálogo.** Uma permissão que saiu do catálogo e ficou guardada na pessoa voltava no PUT. O servidor recusa com 400 ("Permissão desconhecida"), e a pessoa não conseguia mais ser salva.
   - A janela nova abre só com as chaves do catálogo (`eqDoCatalogo` em `eqEstadoDaPessoa`); ao salvar, a chave antiga sai da pessoa.
   - A etiqueta "Com ajustes" também não conta essas chaves.
   - É uma melhoria sobre a antiga: no teste, esse caso compara com a antiga aberta com as chaves já filtradas.
4. **Detalhes:**
   - na própria pessoa, o rótulo diz "Tipo de acesso (o seu não muda)" (no celular não há `title`);
   - ao digitar o limite só da pessoa, a etiqueta e o "Voltar ao perfil" aparecem na hora (o cursor fica onde estava);
   - depois de "Voltar ao perfil", o foco vai para a caixa da primeira linha que voltou;
   - a quebra da linha do desconto na janela do perfil em 390 px foi acrescentada às medidas acima.

Medidas de novo (390, 1280, 1366 e 1536 px): iguais às de cima. A janela da própria pessoa (Administrador) tem 257 px e não quebra nada. Testes: `test/telas-equipe.test.js` (35 no arquivo). Suíte: **803 testes, todos passando** (eram 793).

## Configurações reorganizadas (07/12)

Branch local `config`, criada da `qualidade` em `5d715cc`. Decisões do dono da seção 26 do `PLANO-CAIXA-E-CONFIGURACOES.md`: uma linha de abas na ordem de montar a loja, um jeito só de salvar, telas limpas no padrão de Caixas e Convênios, e dois defeitos (etiqueta do papel e o som em dois lugares).

**Abas** (`public/painel/configuracoes.js`, novo; `painel.js`, `financeiro.js`, `formas.js`):
- Uma linha só: **Loja**, **Pagamentos**, **Caixas**, **Mesa**, **Impressora e som**, **WhatsApp** e **Sua marca**. A página abre na Loja.
- **Loja**: cartões **Contato e endereço** (rua e número, bairro e cidade, telefone e link do mapa), **Horário** (abre e fecha lado a lado, os dias embaixo; a etiqueta ao lado do título mostra como aparece no cardápio) e **Entrega** (taxa com o campo de moeda "R$" e tempo estimado). Antes, "Cidade" ficava ao lado de "Abre às".
- **Pagamentos**: a tabela das formas e **Como mostrar a taxa**.
- **Caixas**: a tabela dos caixas e as **Categorias**. A página "Configurações › Caixa", com abas em pílulas dentro das abas, saiu.
- **Mesa**: o serviço da mesa.
- A seção `contas` continua no `index.html` e no catálogo de permissões (o mapa de rotas depende dela), vazia: `abrirSecao("contas")` (link `?secao=contas`, `MENU_PAI`) abre Configurações na aba Caixas. Os nomes antigos das abas (`caixa`, `entrega`, `funcionamento`) também levam à aba certa.

**Permissões (não mudaram):**
- **Pagamentos** só para o administrador (`souAdmin()`), como as rotas `/financeiro/formas` e `/financeiro/taxa-modo`. As outras abas pedem `tela.configuracoes`, a mesma das rotas delas (`PUT /config`, `/config/servico`, `/loja/entrega`, cadastro de caixas e de categorias).
- "Formas que entram aqui" do caixa e o recebe: só o administrador (a janela do caixa não mudou). O botão **Permissões** (Equipe › Perfis) aparece só para ele.
- Cada aba aparece só para quem pode usá-la; sem nenhuma, a página não abre (vai para a primeira página permitida).
- Correção junto: o cadastro dos caixas não carregava para quem tem "Configurações" e não tem "Movimentações" (a lista de quem já lançou, de Movimentações, era pedida junto e recusada). Agora essa lista só é pedida com a permissão dela.

**Escolhas:**
- **Categorias ficam na aba Caixas**, num cartão abaixo da tabela (Entradas e Saídas lado a lado). Motivos: a mesma permissão do cadastro dos caixas; são o motivo do dinheiro que entra e sai dos caixas; mudam pouco; e uma oitava aba não cabia numa linha em 1280 px sem encolher as outras.
- **"Novo caixa" fica só em Configurações › Caixas** (saiu da página Caixas). A página Caixas é a do dia a dia (abrir, fechar, saldo, extrato); o cadastro é configuração e mora com o resto do cadastro. Na página Caixas continuam **Editar** e, em **Mostrar desativados**, **Ativar**. Desativar e ativar também pelo interruptor **Caixa ativo** da janela do caixa, como antes.
- **Som:** o sino do topo grava a escolha no navegador (`localStorage` `fomito.som`), por computador, e `Fomito.config.ler()` usa esse valor por cima do da configuração. O interruptor de Configurações gravava `som.ativo` no servidor, que só vale para o computador que nunca tocou no sino: os dois mexiam em lugares diferentes. Agora o liga/desliga é só o sino; Impressora e som fica com o **Volume** (na cor do sistema) e **Testar som**. O Salvar de Configurações manda o `som.ativo` que o servidor já tem (o rascunho não o muda). O título do cartão explica, no `title`, onde ligar e desligar. Não existe escolha de toque hoje (o som é um só); nada foi criado.

**Um jeito só de salvar** (`configuracoes.js › planoSalvarConfig`, `painel.js › salvarConfiguracoes`):
- Loja, "Como mostrar a taxa", Mesa, Impressora e som, WhatsApp e Sua marca salvam pela faixa **Salvar alterações**. Saíram o "Salvar serviço" e o "Como mostrar a taxa" que gravava na hora. A aba Caixas não tem faixa: os cadastros (formas, caixas e categorias) continuam em janela.
- A faixa manda, nesta ordem, só o que mudou: Entrega (`PUT /loja/entrega`), serviço da mesa (`PUT /config/servico`, só os campos mudados), modo da taxa (`PUT /financeiro/taxa-modo`), a configuração (`PUT /config`, só se mudou) e contato, endereço e horário (`PUT /cardapio`, como antes, só com os campos mudados sobre a loja de agora; o endereço vai inteiro). Sem mudança: "Nenhuma alteração para salvar.". Com a taxa, o tempo ou o percentual inválidos, nada é salvo. Cada parte que deu certo sai do rascunho; se uma falhar, as seguintes não vão.
- **Rascunho e taxa velha:** cada rascunho guarda o valor de quando foi criado. Trocar de aba não perde nada (inclusive a Entrega, que antes era esquecida ao sair da aba dela). O que a pessoa não mexeu acompanha o servidor ao voltar à aba e vai no Salvar com o valor de agora: se outra pessoa mudou a taxa para R$ 9 e aqui só o tempo mudou, a taxa vai como R$ 9, nunca a do rascunho. Sair de Configurações esquece os rascunhos da Entrega, do serviço e do modo da taxa (como o da Entrega antes, lote 5b). O 409 da taxa no `PUT /cardapio` continua: o painel nunca manda a taxa por lá.
- Antes, o Salvar mandava a loja inteira sempre que a aba Funcionamento tinha sido aberta, com as mesas e o resto de quando a aba abriu. Agora vão só os campos mudados.

**Visual** (`painel.css`, bloco próprio `cfg-*`; as regras compartilhadas não mudaram):
- Sem frases de ajuda: "Sem logo…", "Informe o código…", "Pronto para enviar…", "Funciona como o WhatsApp Web…", "Variáveis disponíveis…", "Toque em qualquer parte sublinhada…", "Exibição no cardápio…", "No Google Maps…", "Valor único para toda a cidade…", "As alterações se aplicam…", os textos dos cartões dos caixas, "Ajustar a diferença…", "Ligue só depois…" e "Categorias do sistema…". A explicação útil foi para o `title`. Fica um aviso curto no WhatsApp: "Use um número exclusivo da loja."
- **WhatsApp em lista**: conexão e teste de um lado, as mensagens do outro (uma linha por mensagem, com o nome e o liga/desliga; o topo conta as ligadas). Tocar no nome abre a edição na própria lista: botões das variáveis (que inserem no cursor; `{motivo}`, `{comprovante}` e `{link}` só nas mensagens delas), o texto e a prévia. A caixa de texto cresce com o texto. Nenhum texto padrão mudou (há teste).
- **Formas de pagamento**: uma linha por forma, sem quebra em 1280 px (nome numa linha, taxa como "1,39% + R$ 0,15", "No fechamento do convênio" no lugar de "Cobrado no fechamento do convênio"); **Situação** com a etiqueta Ativa ou Inativa e o lápis no lugar do botão Editar. No celular, cartões.
- **Caixas**: tabela com Caixa, Tipo, Quem usa, Formas que entram (até duas e "+N"; a lista inteira no `title`), Situação e o lápis. No celular, cartões.
- **Detalhes**: "Inverter as cores" com o ícone de duas setas (`trocar`, novo em `icones.js`); "Adicionar item" e "Alterar para retirada" lado a lado, e os dois links também; no celular, a faixa mostra só "Restaurar" (o nome inteiro fica no `title`); serviço da mesa com "Já vem incluído" e "Só se o garçom incluir"; o topo e o rodapé do cupom com a altura do texto.

**Defeitos:**
- A etiqueta da prévia do cupom mostra o papel escolhido (58mm ou 80mm) e muda na hora. O texto do cupom continua com 42 colunas nos dois papéis (como antes).
- O som em um lugar só (acima).

**Mensagens com o caminho novo:** "A taxa de entrega agora fica em Configurações › Loja." (`src/loja.js`), "…cadastro do caixa (Configurações › Caixas)." (`src/caixa/movimentos.js`) e "…marque em Configurações › Pagamentos qual caixa recebe…" (`src/caixa/ponte.js`); textos da página Caixas com "Configurações › Caixas".

**Testes:** `test/telas-configuracoes.test.js` (novo): as abas por permissão (administrador, só "Configurações" e sem ela) e a regra de cada uma igual à das rotas; a seção `contas` levando à aba Caixas; a faixa salvando a Entrega e o funcionamento só com o que mudou, o endereço inteiro, a taxa inválida sem salvar nada, o rascunho velho sem regravar a taxa e acompanhando o servidor; Mesa, modo da taxa e configuração (com o `som.ativo` do servidor); o som num lugar só; a etiqueta do papel; Caixas sem saldo e extrato e o "Novo caixa" num lugar só; WhatsApp com a lista, as variáveis e os textos padrão iguais aos do servidor. `test/telas-permissoes.test.js`: a lista fixa do `souAdmin()` (a aba Pagamentos foi para `configuracoes.js`). `test/etapa5-entrega.test.js`: a mensagem do 409 com "Configurações › Loja". Suíte inteira: 784 testes, 784 passaram (eram 773).

**Medidas** (Chromium sem janela, painel real com `/api/*` falso, barra de rolagem clássica: área útil de 1265 px em 1280, 1351 em 1366 e 1521 em 1536), em todas as abas, também com uma mensagem do WhatsApp aberta e pelo link antigo `contas`:
- **1280, 1366 e 1536 px:** nenhuma aba rola para o lado (1265 de 1265, 1351 de 1351 e 1521 de 1521 px) e nada quebra linha em cabeçalho, rótulo, botão, etiqueta, aba ou célula de tabela (o medidor confere também as células). As sete abas cabem numa linha. Na tabela das formas, em 1280 px, a tabela tinha 5 px a mais que o cartão: as colunas ficaram mais justas no notebook e agora cabe inteira.
- **390 px (celular):** a página não rola para o lado (390 de 390 px) em nenhuma aba. A linha de abas rola dentro dela (como nas outras páginas), as formas e os caixas viram cartões (no cartão, só "No fechamento do convênio" ocupa duas linhas, por estar em meia largura) e a faixa mostra "Restaurar" e "Salvar alterações" sem quebrar.
- Antes (auditoria): o WhatsApp tinha 3.837 px de altura em 1280 px; agora 1.057 (1.283 com uma mensagem aberta). A página do caixa tinha 1.419 px; a aba Caixas tem 1.195.

Também conferido no Chromium, clicando: Salvar sem mudança não manda nada; taxa "abc" não manda nada; taxa e horário mudados, trocar de aba e voltar mantém os dois; o Salvar manda, na ordem, `PUT /loja/entrega`, `/config/servico` (só `bp`), `/financeiro/taxa-modo`, `/config` (com `som.ativo` do servidor, mesmo com o sino desligado neste computador) e `/cardapio` (sem a taxa); quem tem só "Configurações" vê seis abas, não pede `/financeiro/formas` nem a lista de Movimentações e não manda o modo da taxa; sem "Configurações", `?secao=contas` vai para Pedidos.

**Roteiro para o dono:**
1. Iniciais › **Configurações**: uma linha de abas, começando em **Loja**, com Contato e endereço, Horário e Entrega.
2. Mude o horário e a taxa de entrega, passe para **WhatsApp** e volte: os dois continuam. Toque em **Salvar alterações**.
3. **WhatsApp**: toque no nome de uma mensagem, ponha o cursor no texto e toque em `{nome}`: a variável entra ali e a prévia muda.
4. **Impressora e som**: troque o papel para 58mm (a etiqueta da prévia muda); confira que o liga/desliga do som é o botão do topo e que aqui ficam o volume e **Testar som**.
5. **Mesa**: mude o percentual e salve pela faixa.
6. **Pagamentos**: as formas numa linha cada; troque "Como mostrar a taxa" e salve pela faixa.
7. **Caixas**: a tabela, **Novo caixa** e as Categorias embaixo; confira que a página Caixas não tem mais o "Novo caixa".
8. Entre como uma pessoa com "Configurações" (sem ser administrador): não aparece Pagamentos nem o botão Permissões.
9. No celular: as abas rolam na própria linha, as formas e os caixas viram cartões e a faixa mostra "Restaurar" e "Salvar alterações" lado a lado.

**Pendências e avisos:**
- ~~Quem tem "Configurações" e não tem "Cardápio" não grava contato, endereço e horário~~: resolvido nas correções da revisão (abaixo), com a rota própria `PUT /loja/funcionamento` (decisão do dono).
- A janela do perfil Atendente, em Equipe, ainda cita "Configurações › Caixa" (`equipe.js`, outra branch; ajustado na junção).

### Correções da revisão independente e horário com Configurações (07/12)

A revisão deu "não pronto". O que mudou:

**Decisão nova do dono: contato, endereço e horário com "Configurações"** (seção 26 do `PLANO-CAIXA-E-CONFIGURACOES.md`):
- Rota nova `PUT /loja/funcionamento` (`src/rotas.js`, `src/loja.js › salvarFuncionamento`), com `exigirPode('tela.configuracoes')` e aviso às telas (`grava`), como a da Entrega.
- Grava só rua, número, bairro, cidade, telefone, abre, fecha, dias, link do mapa e o texto do horário, sobre o que está gravado. Campo que não veio fica como está. Produtos, preços, categorias, mesas, "Recebendo pedidos", formas, taxa e tempo de entrega não mudam, mesmo se vierem no corpo. Horário fora do formato (ex.: 25:00) ou dias que não são lista: 400.
- O endereço completo é montado no servidor com os quatro campos.
- O painel salva a aba Loja por ela; Configurações não usa mais o `PUT /cardapio`. Quem não tem "Cardápio" continua sem mexer em produtos e preços.
- Mapa de rotas (`test/permissoes-lote2.test.js`): `PUT /loja/funcionamento` com `pode tela.configuracoes` e o aviso "telas".

**Achados:**
1. **(Alta) Falha no meio do Salvar.**
   - Antes, quando uma parte falhava, os rascunhos ficavam nulos sem a tela ser refeita: digitar depois quebrava (`TypeError`) e a edição se perdia. O rascunho da loja não era esquecido ao sair e travava os salvamentos seguintes.
   - Agora (`configuracoes.js › executarPlano`, `mensagemDoSalvar`, `passosSemPermissao`; `painel.js › salvarConfiguracoes`):
     - antes de enviar, confere a permissão de cada parte; se alguma for recusada, nada vai ("Sem permissão para salvar …. Nada foi salvo.");
     - cada parte gravada sai do rascunho; na primeira falha, as seguintes não vão, a tela é refeita e o rascunho da parte que falhou continua, para tentar de novo;
     - a mensagem diz o que foi salvo e o que não foi, com o motivo: "Salvo: Entrega e configurações. Não salvo: contato, endereço e horário (motivo).";
     - campo de um rascunho já esquecido refaz a tela em vez de quebrar;
     - sair de Configurações esquece também a loja.
2. **(Média, já existia) O `PUT /config` regravava a configuração inteira a partir da cópia de quando a tela abriu.** Agora o Salvar manda só as partes que a pessoa mudou (cada texto do WhatsApp, cada cor, o volume…), sobre a configuração de agora do servidor (`configComMudancas`). Ao abrir a página ou trocar de aba, a cópia acompanha o servidor no que a pessoa não mexeu. Ao sair de Configurações, a cópia sem mudança é esquecida. Exemplo testado: outro computador muda um texto do WhatsApp, esta tela muda só o volume, e o texto do outro fica.
3. **(Baixa)** A cor escolhida no seletor (que vem em minúsculas) é guardada em maiúsculas: escolher a mesma cor não conta como mudança.
4. **(Baixa)** O botão da variável, sem a pessoa ter posto o cursor no texto, coloca a variável no fim (antes ia para o começo). Com o cursor no texto, entra onde ele está.
5. **(Baixa)** Endereço: mexeu num campo, os outros três vão com o valor de agora do servidor (não com o do rascunho).
6. **(Baixa)** Configurações não usa mais o `PUT /cardapio` (item da decisão).
7. **Sugestões feitas:**
   - Pagamentos e Caixas mostram o erro com **Tentar de novo** quando o cadastro não carrega (antes ficava "Carregando…" para sempre se `GET /financeiro/formas` falhasse);
   - a mensagem "Nenhum caixa aberto recebe …" termina com "(peça ao administrador)";
   - o contador "X de Y ligadas" do WhatsApp muda ao ligar ou desligar.

**Testes** (`test/telas-configuracoes.test.js`):
- falha simulada em cada um dos cinco passos: o que foi antes fica salvo, o resto não vai, e a mensagem diz o quê;
- conferência de permissão antes de enviar;
- a configuração mesclada com a de outro computador;
- o endereço com o valor de agora;
- os botões e as mensagens novas;
- no banco: um perfil só com "Configurações" muda o horário e o endereço pela rota nova, recebe 403 no `PUT /cardapio`, e o cardápio (produtos, categorias, formas), a taxa, as mesas e "Recebendo pedidos" ficam intactos; sem "Configurações", 403.

Conferido também no Chromium sem janela com o roteiro do revisor (a rota da loja respondendo 403): a mensagem "Salvo: Entrega e configurações. Não salvo: contato, endereço e horário (…)", nenhum erro ao digitar depois, a segunda tentativa reenviando o horário e, depois de sair e voltar, o Salvar da marca sem a loja velha. Quem tem só "Configurações" agora manda o horário pela rota nova.

Suíte inteira: 788 testes, 788 passaram (eram 784).

**Roteiro para o dono** (além do anterior):
1. Entre como uma pessoa só com "Configurações", sem "Cardápio": em Configurações › Loja, mude o horário e o endereço e salve. Confira no cardápio do cliente; em Cardápio, essa pessoa continua sem acesso.
2. Em dois computadores: num, mude o texto de uma mensagem do WhatsApp e salve; no outro, já aberto em Configurações, mude só o volume e salve. O texto do primeiro continua.

## Frente de caixa: acrescentar item na retirada (07/12)

Pedido do dono: "Quando o pedido é para retirar no local, pode acontecer de o cliente querer que acrescente um refrigerante. Então, na Frente de caixa, deve ter a opção de abrir o pedido e acrescentar item." Decisão (seção 26 de `docs/qualidade/PLANO-CAIXA-E-CONFIGURACOES.md`): só itens que saem prontos, como no "Acrescentar item" da conta da mesa; um lanche a mais é pedido novo.

### O que mudou

1. **Servidor** (`src/servicos.js`, seção FRENTE DE CAIXA):
   - `POST /frente/pedidos/:num/acrescentar` (`acrescentarNaRetirada`). Mesma permissão do acréscimo na mesa ("Frente de caixa", `tela.frente`).
   - O item segue as regras da mesa (`itensSemCozinha`, agora usado pelas duas): não vai para a cozinha, sem escolha incluída, não esgotado, com o tamanho quando houver, quantidade de 1 a 99, sem adicionais nem observação. O caixa de hoje precisa estar aberto, como na mesa.
   - O pedido precisa ser de retirada (modo `local`: retirada do cardápio ou balcão lançado pela loja), sem convênio (a Frente não lista o convênio), não pago antes, nem concluído, nem cancelado, e com a conta **reservada por quem acrescenta** (`exigirRetiradaReservada`). Vale em Novos, Em preparo e Pronto: não usa a trava de status da edição do pedido.
   - **Total:** sobe com o item. Desconto (ou acréscimo) em R$ fica como está; em % acompanha o total novo (`ajusteNoTotalNovo`, com o registro no histórico do desconto). O % não muda, então nenhum limite de desconto é passado. Troco "para" menor que o novo valor sai do pedido e fica guardado no acréscimo (`trocoAntes`), para o cupom não mandar levar troco negativo.
   - **Registro:** cada acréscimo fica em `dados.acrescimos` com `id`, `em`, `por` (nome), `quem` (login) e os itens. A chave de envio e o conteúdo ficam só no servidor (`semEnvio` e `src/estado.js`). O app do cliente vê o item novo no pedido, mas não a lista de quem acrescentou.
   - **Estoque**, como na mesa (só com a baixa automática ligada): em Novos nada sai na hora, porque o aceite baixa o pedido inteiro, já com o item novo (sem baixa em dobro); em preparo ou pronto, o item sai na hora e soma no estoque do pedido, e o cancelamento devolve tudo.
   - **Repetição:** chave de envio do Lote 3C. A mesma chave devolve o pedido como está (`repetido`), mesmo que o item tenha esgotado no meio tempo; com outros itens, 409; com mais de 10 minutos, 409. Duas tentativas ao mesmo tempo acrescentam uma vez só (a segunda espera a trava do caixa e do pedido).
   - **Avisos:** a rota usa `gravaClientes` (como as outras rotas que mudam pedidos): avisa as telas e refaz a lista de clientes.
2. **Desfazer** (`POST /frente/pedidos/:num/tirar`, `tirarAcrescimoRetirada`): tira um acréscimo inteiro, com motivo. É simples e seguro porque mexe só no que o caixa acrescentou:
   - a mesma regra de tirar da mesa um item já servido: permissão "Cancelar pedidos e mesas" (`pedidos.cancelar`), conferida no servidor; a conta reservada por quem tira;
   - o total volta; o desconto em % acompanha; o desconto em R$ segue a regra da edição (o limite de quem tira, `tetoDaEdicao`);
   - o estoque que o item baixou volta (feito em Novos e já aceito: volta o consumo dele no aceite);
   - se o pedido foi editado depois e os itens mudaram, recusa e manda conferir em Pedidos; o acréscimo fica registrado com `tirado` (quem, quando, motivo).
3. **Tela** (`public/painel/frente.js`): em Contas para receber, a retirada aberta com a reserva sua mostra o mesmo campo **Acrescentar item do cardápio** da mesa (só itens sem cozinha). O item entra com a chave de envio (`Fomito.comChave`), a tela se atualiza com o item e o total novo, e o "esperado" do receber acompanha (o receber não dá 409 à toa). Os itens aparecem em "Do pedido" e "Lançado pelo caixa (Ana)", com a hora e o botão **Tirar** para quem tem a permissão.
4. **Cozinha e impressão:** o item sem cozinha não gera notinha nem passa pela cozinha. O cupom do pedido (impresso ao receber, ou pelo ícone de impressora) lista todos os itens do pedido, então já sai com o item acrescentado.

### Testes

- `test/frente-retirada-acrescentar.test.js` (novo, 11 testes): Novos, Em preparo e Pronto com o receber pelo novo total (e 409 com o antigo); o app do cliente e a equipe; recusas (item de cozinha, esgotado, quantidade, entrega, pago antes, concluído, cancelado, venda da Frente, sem reserva, reserva vencida, reserva de outra pessoa, sem login); a mesma chave duas vezes e ao mesmo tempo; desconto em R$ e em %; troco; estoque (preparo, Novos com aceite, cancelamento e baixa desligada); tirar (permissão, motivo, reserva, limite do desconto em R$, estoque); a rota (garçom 403, aviso com a lista de clientes); a tela num navegador de mentira (separação dos itens, botão Tirar, rota e chave).
- `test/permissoes-lote2.test.js`: as duas rotas no mapa (`pode tela.frente`, avisam com a lista de clientes).
- Suíte: **814 testes, todos passando** (eram 803).

### Roteiro curto para o dono

1. Lance uma retirada pelo **Lançar pedido** com um lanche. Em **Frente de caixa › Contas para receber**, toque no pedido.
2. Em **Acrescentar item do cardápio**, digite "refri" e escolha um refrigerante. Aparece "… acrescentado no pedido #N"; o item vai para "Lançado pelo caixa (seu nome)" e o total sobe.
3. Tente um lanche: aparece "Lance pelo pedido para ir à cozinha".
4. Toque em **Tirar** ao lado do refrigerante, escreva o motivo e confirme: o total volta.
5. Acrescente de novo, aceite o pedido em Pedidos (o refrigerante não vai para a cozinha) e acrescente outro com o pedido em preparo.
6. Receba: o valor da janela já é o novo. Marque **Imprimir comprovante**: o cupom sai com os refrigerantes.

## Frente de caixa: receber várias contas juntas (07/12)

Pedido do dono: "Na Frente de caixa deve ter a opção de puxar dois ou mais pedidos." Ele confirmou que é para **receber juntos num pagamento só** (seção 26 de `docs/qualidade/PLANO-CAIXA-E-CONFIGURACOES.md`).

### O que mudou

1. **Tela** (`public/painel/frente.js`, seção 5b): em Contas para receber, com duas contas ou mais, aparece **Receber várias juntas**.
   - Toque nas contas (retiradas não pagas e mesas): cada uma ganha a marca. O detalhe mostra a lista, o total e **Receber juntas (N) · R$ total**.
   - Ao tocar, todas as marcadas são reservadas por quem recebe, com a renovação de sempre. A que está em recebimento em outro computador fica de fora, e a tela diz qual ("Fora do recebimento conjunto: Mesa 03 (em recebimento com Bia)"). Se sobrarem menos de duas, nada é recebido.
   - Abre a janela de receber de sempre (várias formas, falta receber, troco, caixa por forma), com o total somado e uma linha por conta. Ela mostra só as formas que valem em todas as contas (Frente de caixa; com mesa, também as da mesa; com retirada não pronta, também as do balcão; só mesas: as da mesa).
   - Fechar a janela, **Cancelar**, trocar de aba ou sair da página libera todas as contas.
   - Com **Imprimir comprovante**, sai o comprovante de cada conta (o cupom do pedido ou o comprovante da mesa, cada um com a sua parte) e um resumo "RECEBIMENTO CONJUNTO" com as contas, o total, as formas, o recebido e o troco (`public/compartilhado/js/alertas.js`, `textoCupomJuntas`).
2. **Servidor** (`src/servicos.js`, `receberJuntas`): `POST /frente/receber-juntas` com `{ contas: [{ tipo, id, esperado }], pagamentos, chave }`. Mesma permissão de receber uma conta na Frente ("Frente de caixa"); com retirada, também "Pedidos", como o receber da retirada sozinha.
   - **Uma transação só.** Cada conta é recebida pelo caminho de sempre, dentro dela: a mesa por `fecharComanda` (serviço da mesa, número da comanda), a retirada pronta por `avancarPedido` (concluída, `pagamentos` por forma) e a retirada ainda não pronta por `pagarPedido` (pagamento antecipado). Os três ganharam o parâmetro da transação de quem chama (`emTx`); sozinhos, nada muda. Caixa novo (`ponte.espelhar`), prazo e "A receber" seguem cada conta como se ela fosse recebida sozinha. A taxa da maquininha (`:maq`), não: cada forma é **uma passada só**, então a taxa é calculada uma vez sobre o valor inteiro da forma e repartida entre as contas (correção da revisão, abaixo).
   - O valor de cada conta confere com o que a tela mostrava (`esperado`). Mudou: 409 "A conta mudou: o pedido #12 agora é R$ …" e **nada é gravado**. Qualquer outra recusa (reservada por outra pessoa, caixa sem a forma, soma errada) também desfaz tudo.
   - A soma das formas tem de bater **exatamente**, em centavos (`conferirPartes`).
   - **Regra de divisão** (`dividirPartes`): as contas na ordem em que foram abertas (a mais antiga primeiro); as formas na ordem em que vieram, com o **dinheiro por último**. Cada conta é preenchida forma por forma até fechar o valor dela; o que sobra da forma passa para a conta seguinte. Assim o troco inteiro fica numa conta só: a última que recebe dinheiro (nas partes de dinheiro anteriores, recebido = valor e troco zero). Exemplo: R$ 10,01 + R$ 20,02 + R$ 30,03 pagos com Pix R$ 30,00 e dinheiro R$ 30,06 (recebido R$ 50,00): a 1ª conta fica com Pix R$ 10,01; a 2ª com Pix R$ 19,99 e dinheiro R$ 0,03; a 3ª com dinheiro R$ 30,03, recebido R$ 49,97 e troco R$ 19,94.
   - **Chave de envio:** obrigatória. Uma nova tentativa com a mesma chave devolve o que foi gravado (`repetido`) e nunca cobra duas vezes; com outras contas ou valores, 409; depois de 10 minutos, 409. Duas tentativas ao mesmo tempo: a segunda espera a trava do caixa e devolve a primeira.
   - **Convênio fica de fora** (a regra mais simples e segura): a forma convênio e o pedido de convênio são recusados no conjunto. O convênio é a conta de um cliente conveniado e não pode se misturar com as contas de outros clientes; recebe-se sozinho, como hoje.
   - **Desconto ou acréscimo na hora: não.** Cada conta tem o seu antes (o desconto do pedido, pelo botão "Pagamento", vale e entra no valor da conta). A tela avisa: "No recebimento conjunto não há desconto, acréscimo nem convênio. Para isso, receba a conta sozinha."
   - **Retirada ainda não pronta** (Novos ou Em preparo) entra só com **uma forma** de pagamento, como quando é recebida sozinha ("Registrar pagamento"): o pagamento antecipado do pedido é um lançamento só, que o cancelamento estorna. Com ela, a janela abre em uma forma só.
   - **Marca no detalhe:** cada conta guarda `recebidoJunto` (quando, quem, o total, as contas com a parte de cada uma e as formas). A chave e o conteúdo ficam só no servidor; o app do cliente não recebe a marca.
   - WhatsApp ("pedido retirado", agradecimento da mesa) só depois de gravar tudo.
3. **Relatórios e caixa:** cada conta aparece como sempre, com a sua parte (um pagamento por forma em cada conta).

### Testes

- `test/frente-receber-juntas.test.js` (novo, 11 testes): a regra de divisão; duas retiradas; retirada + mesa com serviço em crédito e dinheiro com troco; três contas de valores quebrados em duas formas (a soma bate em centavos); taxa da maquininha e "A receber" por conta; 409 quando uma conta mudou (nada gravado), conta reservada por outra pessoa, soma errada, convênio (forma e pedido), menos de duas contas, conta repetida, sem chave, sem a permissão "Pedidos" e sem login; a mesma chave duas vezes e ao mesmo tempo; retirada em preparo (uma forma só); o app do cliente sem a marca; a tela num navegador de mentira (marcar, ordem, reserva com a conta de outra pessoa de fora, envio com a chave, impressão e liberar ao fechar).
- `test/permissoes-lote2.test.js`: a rota no mapa (`pode tela.frente`, avisa com a lista de clientes).
- Suíte: **825 testes, todos passando** (eram 814). Feito sobre a branch `frente-retirada` sem a `qualidade` nova (`ea5c730`): o merge não foi feito neste lote.

### Roteiro curto para o dono

1. Lance duas retiradas pelo **Lançar pedido** e deixe as duas prontas. Abra uma mesa com um item.
2. Em **Frente de caixa › Contas para receber**, toque em **Receber várias juntas** e marque as três contas. O detalhe mostra a lista e o total.
3. Toque em **Receber juntas (3)**. Receba parte no Pix e o resto em dinheiro, com troco. Marque **Imprimir comprovante**.
4. As três somem da lista. O comprovante sai com cada conta e o resumo do conjunto.
5. Em **Movimentações**, cada conta aparece com a sua parte; o troco ficou numa conta só.
6. Num outro computador, abra uma das contas e, neste, tente receber as duas juntas: a que está com a outra pessoa fica de fora, e a tela diz qual.

### Correções da revisão independente (07/12)

A revisão deu "não pronto" por um achado de dinheiro (D1). O resto foi comprovado: atomicidade, travas, troco, chave e caixa do dia iguais a receber uma conta por vez.

1. **D1 · taxa fixa multiplicada (bloqueava).** Uma passada de crédito de R$ 100,00 dividida em 3 contas lançava a fixa 3 vezes (1,99% + R$ 0,50 dava R$ 3,48; o certo é R$ 2,49).
   - Agora a taxa é calculada **uma vez por forma**, sobre o valor inteiro dela (`taxas.calcular`), e repartida pelas fatias (`src/caixa/taxas.js`, `repartir`):
     - a fixa vai inteira numa fatia só: a primeira de uma conta já fechada (mesa ou retirada pronta), que não se cancela; sem conta fechada, a primeira; se a fatia for menor que a taxa dela, a próxima que couber (ou a maior);
     - o percentual vai proporcional ao valor de cada fatia, pelo maior resto, e a soma bate exatamente com o cálculo único.
   - `receberJuntas` roda cada conta dentro de `taxas.comPartes`. A fotografia (`detalhes.taxa`) do primeiro lançamento de cada fatia usa o valor repartido e guarda `parte.fixa` (a fixa que ficou nela). A saída `:maq` usa esse valor. Uma correção do pagamento na mesma forma refaz o percentual da fatia e leva só a fixa que estava nela.
   - **Cancelamento ou estorno de uma conta:** cancela a venda e a taxa da fatia dela, como sempre. A única conta do conjunto que se cancela depois é a retirada ainda não pronta (paga antes), e a fixa nunca fica nela quando há uma conta fechada no conjunto (conferência, abaixo). Assim o cancelamento devolve só o percentual dela, e a fixa continua lançada uma vez.
2. **D2 · mesa fechada e reaberta durante o conjunto.** A tela manda o `abertaEm` de cada mesa, e o servidor confere como em `fecharComanda` (Lote 3C): comanda fechada e outra aberta na mesma mesa, mesmo com o mesmo total, dá 409 "A Mesa 07 foi fechada e reaberta. Confira a conta.", sem gravar nada. O `abertaEm` entra no conteúdo da chave.
3. **P1 · acrescentar e tirar na retirada pedem também "Pedidos"**, como receber a retirada (no serviço; a rota continua com "Frente de caixa"). Sem "Pedidos", a Frente não mostra o campo nem o **Tirar** na retirada.
4. **A1 · troco de volta.** Tirar o acréscimo devolve o troco "para" que ele tinha tirado, se cobrir o valor a cobrar de novo.
5. **A2 · tirar volta ao estado já autorizado.** O acréscimo guarda o total e o desconto em R$ de antes (`antes`). Tirar passa quando, depois de tirar, o desconto em R$ pesa no máximo o que pesava antes do acréscimo (em %). Exemplo: desconto de 30% dado pelo administrador; a atendente com limite de 10% acrescenta e tira. Se o desconto cresceu depois do acréscimo, vale o limite de quem tira, como antes.
6. **T1 · a marca "Recebida junto com…"** aparece no cartão da retirada concluída, no detalhe do pedido (bloco Pagamento), no cartão da comanda fechada e no detalhe da comanda (`Fomito.pedidos.textoJunto`). O cliente continua sem ver. Em Movimentações não entrou: o lançamento do caixa não guarda a marca, e trazê-la de lá pede uma consulta a mais por linha (fica para depois, se o dono quiser).
7. **T2 · só mesas:** o conjunto confere as formas pelo canal da mesa, na tela e no servidor (`conferirPartes` ganhou o canal).
8. **S1 · índices** `pedidos_recebido_junto` e `comandas_recebido_junto` (fim do `src/schema.sql`), parciais em `dados ? 'recebidoJunto'`. A consulta do reenvio repete o mesmo predicado.
9. **X1:** a linha da decisão "receber juntos" (seção 26 do plano) não foi tocada aqui.

Testes novos ou mudados:
- `test/frente-receber-juntas.test.js`: a repartição da taxa (com fixa, só percentual e a primeira fatia pequena); D1 no caixa (R$ 2,49 em 3 contas; R$ 1,52 em 6 partes de R$ 10,10; cancelar a conta em preparo devolve só a taxa dela); D2; T2.
- `test/frente-retirada-acrescentar.test.js`: P1, A1, A2 (cenário G3 e o desconto aumentado depois). O caso "desconto de 50% do administrador, a atendente tira" passou a ser aceito (volta ao estado autorizado).
- Cenários do revisor: B, C, D, E, F e G passam. O A falha só porque esperava a recusa de duas mesas numa forma só da mesa, que T2 passou a aceitar. O G3 do revisor usa uma pessoa sem "Pedidos" e agora recebe o 403 do P1.
- Suíte: **830 testes, todos passando** (eram 825).

### Ajustes da conferência (07/12)

A conferência deu "pronto", com três ajustes pequenos:

1. **"Volta ao autorizado" só com o mesmo desconto.** O acréscimo guarda também qual desconto em R$ estava em vigor (`antes.descontoEm`, o "em" do desconto). Tirar só passa pela regra do estado autorizado quando o desconto em vigor é o mesmo de antes do acréscimo. Antes, havia uma brecha:
   - o administrador dava 30% e a atendente (limite de 10%) acrescentava;
   - o administrador removia o desconto e a atendente dava 10% do total novo;
   - ao tirar o acréscimo, o pedido ficava com 16,5%. Agora recusa.

   Desconto removido, trocado ou aumentado depois do acréscimo segue o limite de quem tira.
2. **A ordem de tirar não importa.** A referência é o primeiro acréscimo feito com o desconto em vigor (ativo ou já tirado). Com dois acréscimos, tirar o 1º e depois o 2º (ou o contrário) volta ao total de antes, sem abrir a brecha do item 1.
3. **A fixa da taxa numa conta fechada.** `taxas.repartir` recebe quais fatias são de contas já fechadas (mesa ou retirada pronta) e põe a fixa na primeira delas, e não numa retirada ainda não pronta, que pode ser cancelada. Ex.: retirada em preparo de R$ 30,00 (a mais antiga) e retirada pronta de R$ 70,00 no crédito (1,99% + R$ 0,50): R$ 0,60 na primeira e R$ 1,89 (com a fixa) na segunda. Cancelar a primeira devolve só os R$ 0,60.

Testes:
- `test/frente-retirada-acrescentar.test.js`: os cenários A2a, A2b (nas duas ordens), A2c e A2d do revisor;
- `test/frente-receber-juntas.test.js`: a fixa numa conta fechada (`repartir` e no caixa, com o cancelamento).
- Suíte: **832 testes, todos passando** (eram 830).

## Dinheiro final (07/12)

A revisão final de dinheiro passou um dia de loja inteiro pelos serviços e achou quatro pontos (A1 a A4). O dono já tinha decidido quatro sugestões; foram feitas junto. Branch `final-dinheiro`, a partir da `qualidade` em `da85504`.

### Achados

1. **A1 (médio) · correção de valor numa mesa não chegava à Visão geral nem à lista da página do dia.**
   - Antes: o ramo da comanda em `corrigirMovimento` regravava pagamentos, forma, correções e serviço cobrado, mas não o `ajusteValor`. A Visão geral (`src/estado.js`) e a página do dia (`public/painel/caixa.js`) leem `ajusteValor.cobrado`, senão o total: a mesa continuava com o valor de antes da correção.
   - Agora (`src/servicos.js`, `corrigirMovimento`): com o valor corrigido, a comanda grava o `ajusteValor` como o pedido: `total`, `cobrado` (a soma das partes, com a do convênio), `diferenca`, `motivo` "Pagamento corrigido no caixa: …", `por`, `em` e `correcao: true`.
     - A soma igual ao cobrado do ajuste que já existia (ex.: o desconto do fechamento): ele fica como está.
     - A soma igual ao total: sem ajuste (`null`).
     - O ajuste anterior vai para `ajusteValorHistorico`, como no pedido.
   - **Serviço da mesa:** o `total` da comanda fechada já inclui o serviço (`fecharComanda` grava consumo + serviço), e cada parte paga também. Por isso o cobrado e o total ficam na mesma base, e a Visão geral bate com o Total de vendas (teste com serviço de 10%).
   - No dia completo do revisor, a soma da lista da página do dia era R$ 299,95 contra R$ 296,72 do Total de vendas. Agora as duas dão R$ 296,72.
2. **A2 (baixo) · duas retiradas não prontas recebidas juntas numa forma só.** Nenhuma conta do conjunto ficava fechada, e a fixa da taxa ia para uma retirada que ainda pode ser cancelada: cancelar a primeira devolvia a fixa, que a maquininha não devolve.
   - Escolha: recusar mais de uma retirada não pronta no conjunto. É a regra mais simples de explicar no balcão e resolve o caso: com uma só, há sempre outra conta fechada (mesa ou retirada pronta) para levar a fixa. A outra opção (exigir uma conta fechada só quando a forma tem taxa fixa) mudaria a regra conforme o cadastro da forma, o que confunde quem recebe.
   - Servidor (`receberJuntas`): 400 "Os pedidos #12 e #13 ainda não estão prontos. No recebimento conjunto entra só uma retirada que não está pronta: receba as outras sozinhas ou quando ficarem prontas." Nada é gravado.
   - Frente de caixa: com duas ou mais retiradas não prontas marcadas, o detalhe mostra o aviso e o botão fica desligado ("Deixe só uma retirada não pronta"). Desmarcando uma, volta a valer.
   - O comentário de `src/caixa/taxas.js` ("o que não acontece") foi acertado: conta a regra nova e a borda que sobra (a fatia da conta fechada menor que a taxa, ex.: mesa de R$ 0,30 com fixa de R$ 0,50).
3. **A3 (baixo/médio) · "Refazer a divisão" numa mesa recebida junto reescrevia a fatia do cartão da passada única.**
   - `redividirComanda` recusa quando a mesa tem `recebidoJunto`: 409 "Esta mesa foi recebida junto com outras contas: use Corrigir pagamento."
   - Em Movimentações, o detalhe da venda dessa mesa não mostra o botão **Refazer a divisão**.
4. **A4 (baixo) · tirar do convênio um pedido já quitado deixava o cliente devendo negativo, sem aviso.**
   - `estornarConvenio` recusa quando o devido do cliente ficaria negativo: 409 "Este convênio já foi pago: tirar o pedido #N deixaria o cliente com R$ X a favor dele. Para devolver, registre a saída no caixa." A página Convênios mostra a mensagem.
   - Outro fluxo que dependesse do saldo negativo: nenhum. O devido não fica negativo por outro caminho (`receberConvenio` não aceita mais que o devido), e os testes que tiram pedidos do convênio (Frente de caixa, fase C) usam pedidos ainda não pagos, que continuam saindo normalmente.

### Sugestões decididas pelo dono

1. **Redivisão em centavos inteiros** (`redividirComanda`): a conta é feita em centavos, a soma bate exatamente e a diferença de centavos fica na última parte. Antes, `Math.floor` em reais errava pela vírgula flutuante: R$ 0,58 por 2 dava 0,28 + 0,30; agora dá 0,29 + 0,29.
2. **Recebido e troco na redivisão:** a parte em dinheiro passa a ter recebido = o valor novo e troco zero. Antes ela mantinha o recebido antigo quando era maior, e o troco crescia sem ninguém ter dado esse troco. Se houve troco de verdade, informe o recebido em **Corrigir pagamento**.
   - `test/fase-c-equivalencia.test.js` esperava o comportamento antigo (recebido R$ 50,00 e troco R$ 27,50 numa parte de R$ 22,50) e passou a esperar recebido R$ 22,50 e troco zero.
3. **Gasto do cliente em Clientes** (`src/estado.js`, lista de clientes): soma o valor cobrado de cada pedido (`ajusteValor.cobrado`, senão o total com o desconto ou acréscimo do pedido), e não o total bruto. O ticket médio acompanha. A parte da Equipe do `estado.js` não foi tocada.
4. **Lançamento manual sem categoria** (`src/caixa/movimentos.js`): sem categoria, ou com uma que não é número, responde 400 "Escolha a categoria." em vez de 500.

### Testes

- `test/dinheiro-final.test.js` (novo, 12 testes):
  - A1: a correção na mesa grava o ajuste e a Visão geral e a página do dia batem com o Total de vendas; corrigida de volta ao total, o ajuste vira `null`, com o anterior no histórico; mesa com desconto no fechamento e duas partes (trocar só a forma mantém o ajuste; a correção de valor soma ao desconto); mesa com serviço;
  - redivisão em centavos (R$ 0,58 por 2 e por 3) e o recebido da parte em dinheiro;
  - A2: duas não prontas recusadas sem gravar nada; uma não pronta com uma mesa continua valendo, e a fixa fica na mesa depois de cancelar a retirada;
  - A2 na tela (navegador de mentira): aviso, botão desligado e nada reservado;
  - A3: recusa, e o crédito no caixa continua o que passou na maquininha;
  - A4: recusa com a orientação; um pedido ainda não pago sai normalmente;
  - gasto do cliente pelo valor cobrado;
  - lançamento manual sem categoria: 400.
- `test/fase-c-equivalencia.test.js`: o recebido e o troco da redivisão (sugestão 2).
- Material do revisor (no scratchpad, apontado para o worktree):
  - `achados.test.js`: A1 passa. A2, A3 e A4 terminam na recusa nova (o teste do revisor esperava a conta seguir; ele já aceitava "ou recusa").
  - `compat.test.js` (turno antigo em JSON + receber juntas + correção + cancelamento + fechamento): **4 de 4 passando**.
  - `dia-completo.test.js`: sem mudança, falha no passo da redivisão da mesa recebida junto (a recusa do A3), e os dois passos seguintes falham em cadeia (a gaveta esperava a redivisão: R$ 15,44 em vez de R$ 16,77). Com o passo trocado para esperar a recusa e a gaveta sem a redivisão (R$ 25,30 da mesa no dinheiro, em vez de R$ 12,00), **14 de 14 passando**. A soma da lista da página do dia passou a bater com o Total de vendas (R$ 296,72 nas duas).
- Suíte: **858 testes, todos passando** (eram 847), antes do teste da tela do A2, que entrou depois e passa (rodado com o `dinheiro-final.test.js`, o dia completo e o compat).

## Segurança final (07/12)

Correções da revisão final de segurança. Branch `final-seg`, criada da `qualidade` em `da85504`.

### A1 · XSS gravado por quem tem "Cardápio" ou "Configurações" (alto, bloqueava)

O servidor tirava "<" e ">" só de alguns textos. Fotos, categorias, vitrine, chaves extras do produto e boa parte da configuração eram gravadas como vieram e chegavam ao `innerHTML` das telas. Quem tem "Cardápio" (o perfil Gerente tem) ou "Configurações" podia rodar script no navegador do administrador e no celular dos clientes.

**Servidor (`src/loja.js`): uma lista do que é aceito, campo a campo.** Campo que não está na lista não é gravado.

| Campo | Aceito |
|---|---|
| `src` da foto e da vitrine, `marca.logo` | `/img/123` (imagem enviada pelo painel), `/compartilhado/img/...` (as fotos das cargas, sem `..`) ou um link `https://` sem aspas, espaço, `<` ou `>`. Outro endereço sai (`javascript:`, `data:`, `http:`, `//outro.com`) |
| Foto do produto | `src`, `desenho`, `cena` e `legenda` (120). Sem imagem aceita, a foto sai |
| Vitrine | a imagem, `titulo` (60), `texto` (200), `selo` (40), `produto` (número ou nada) e `oculto`. Sem imagem aceita, o banner fica com o título e a frase |
| Categoria | `id` só com letras sem acento, números, `_` e `-` (até 40); `nome` (60); `icone` no mesmo padrão, senão "cardapio". Código fora do padrão: **400** |
| Adicional | `id` no mesmo padrão (fora dele: **400**), `nome` (50), `preco`, `item` e `qtd` do estoque |
| Produto | `id`, `cat` (código; fora do padrão: **400**), `desenho`, `nome`, `desc`, `preco`, `esgotado`, `destaque`, `online`, `cozinha`, ficha técnica ou `ingredientes`/`fixos`, `fotos`, `adicionaisFora` (códigos), `tamanhos` e `escolha` (categoria em código). O resto (`...p`) não é gravado |
| Cardápio | `categorias`, `adicionais`, `lanchonete`, `produtos` e o espelho das formas. `arquivados` e `cargas` são do servidor: ficam os gravados, nunca os da tela |
| Marca | `nome`, `slogan`, `logo`, cores só `#RRGGBB`, fontes só as de `FONTES_TITULO` e `FONTES_TEXTO` (fora da lista volta à padrão) |
| Impressão | `aoAceitar`, `vias` (1 a 3), `largura` (80mm ou 58mm), `rodape` (200), topo e fim (até 40 linhas de 42 colunas, sem "<" e ">"), o que mostrar (as chaves conhecidas, só verdadeiro ou falso), as palavras do cupom (as chaves conhecidas, 40) e o exemplo da prévia |
| WhatsApp | só as mensagens que o sistema conhece, cada uma com ligada, título (120) e texto (1500); a conexão continua vindo do servidor |
| Som | ligado e volume de 0 a 1 |
| Configuração | `marca`, `whatsapp`, `impressao`, `som`, `clientes`, `estoque`, `caixa`, `mesa` e `suporte`. Chave desconhecida não é gravada. `mesclar` deixou de aceitar `__proto__` |

**Dados já gravados.** Conferência no banco local (cópia do Neon), só em leitura, com um banco de mentira para o que seria gravado: o salvar de antes e o de agora rodaram sobre o cardápio e a configuração atuais (80 produtos, 6 categorias, 5 imagens na vitrine, 90 fotos). **Nenhuma diferença** entre os dois, no cardápio e na configuração. Comparado ao que está no banco, a única diferença é `online` e `cozinha` = true nos 80 produtos, que o salvar de antes também já punha. Nada foi gravado no banco `fomito`.

**Telas: escape também ao desenhar.** `Fomito.imagemFoto` (`src` e `alt`), o símbolo da marca (logo, inicial, cor e fonte; fonte fora da lista volta à padrão também ao aplicar a marca), o nome do restaurante no logo e na aba Sua marca, as categorias e a vitrine do cliente, a legenda da galeria, a busca sem resultado, as categorias do garçom e do Lançar pedido, e no Cardápio do painel: filtros, categorias, adicionais, vitrine, nome do produto no editor e a legenda das fotos.

### S1 · Receber juntas: a permissão antes do reenvio

`receberJuntas` (`src/servicos.js`) confere "Pedidos" (quando há retirada) antes de devolver um reenvio pela chave. Antes, quem não tinha "Pedidos" recebia pela chave o recebimento que outra pessoa registrou.

### S2 · PUT /config e as permissões próprias

Quem tem "Configurações" e não tem "Excluir item e fornecedor, cancelar compra, modo do estoque" (`estoque.gerenciar`) não muda `estoque.automatico`; sem "Mensagem a clientes sumidos" (`clientes.reativacao`), não muda `clientes.reativacao`. Fica o valor gravado e o resto da configuração é salvo normalmente. O painel manda a configuração do servidor com as mudanças da pessoa (`configComMudancas`), então quem não mexeu nesses campos não percebe diferença.

### S3 · "Ver a equipe" sem os logins

Só o administrador recebe os logins da equipe (`src/estado.js`). Quem tem "Ver a equipe" ou "Configurações" recebe o nome e o tipo. A tabela só leitura da Equipe ficou sem a coluna Usuário. A lista de logins facilitava travar o administrador de propósito com senhas erradas.

### S5 · Fomito.toast com texto

A mensagem do aviso entra como texto e só o ícone é HTML. Os avisos que escapavam o nome por conta própria (Equipe, Cardápio, Financeiro e Caixas) deixaram de escapar, para não mostrar "&amp;". Nenhum aviso dependia de HTML.

### S6 · Sessão do cliente com a marca da senha

A sessão do cliente leva a marca da senha, como a da equipe. Trocou a senha ("Esqueci a senha" ou o perfil), as sessões antigas dele deixam de valer na hora, e o aparelho que trocou recebe a sessão nova. A sessão sem a marca (de antes desta correção) também deixa de valer: o cliente identificado na hora da publicação entra de novo (a sessão dura no máximo 30 minutos). O cookie velho não é apagado, pelo mesmo motivo da equipe (uma resposta atrasada apagaria o cookie novo).

### Fora desta etapa

- CPF completo para os perfis (S4): backlog, junto com a LGPD.
- `TRUST_PROXY` e `URL_PUBLICA`: configuração do Render.

### Testes

- `test/seguranca-final.test.js` (novo): a prova da revisão (fotos, categoria, vitrine, chave extra, logo e fonte) limpa ou recusada; códigos fora do padrão com 400; imagens aceitas e recusadas; a configuração pela lista; cardápio e configuração padrão sem mudança; fontes iguais às do painel; escape de `imagemFoto` e do símbolo da marca; toast com texto; S2; S3; S6.
- `test/frente-receber-juntas.test.js`: S1 (o reenvio pela chave sem "Pedidos" recebe 403).
- `test/telas-equipe.test.js` e `test/permissoes-lote6b.test.js`: ajustados ao S3 e ao S5.
- Suíte: **858 testes** (eram 847). Na rodada da suíte inteira, 856 passaram e 2 falharam: `permissoes-lote4` (o teste do perfil e o subteste) contou 36 pessoas no perfil "Atendente" em vez de 1. Eram pessoas que as primeiras rodadas do teste novo deixaram no banco de teste. O teste novo passou a apagar as pessoas e os perfis que cria, o banco de teste foi limpo, e `seguranca-final` (duas vezes seguidas) e `permissoes-lote4` passaram em seguida.

## Telas final (07/12)

Correção dos achados da revisão final de telas (painel, garçom, motoboy e cardápio do cliente), todos aprovados pelo dono. Padrão: telas limpas (frase explicativa no `title`), tudo enquadrado em 1280 e 1366 px (1265 e 1351 úteis) sem rolar para o lado e sem quebrar cabeçalho, rótulo, botão ou célula, e o celular (390 px) sem rolagem lateral.

### Medidas (antes → depois)

Medido com o material do revisor (Chromium sem janela, um por vez), o "antes" no código da `qualidade` (`e66f0bb`) e o "depois" no worktree, no mesmo horário e com os mesmos dados de mentira.

| Tela | 390 px | 1280 px | 1366 px |
|---|---|---|---|
| Visão geral › Últimos pedidos | tabela 585 px num cartão de 312 (rola por dentro) → 340 de 312 | coluna TOTAL cortada (tabela 585 de 559) e 5 nomes em duas linhas → cabe, nada quebra | 2 nomes em duas linhas → nada quebra |
| Pedidos (quadro) | sem mudança (uma coluna) | 4ª coluna cortada no meio e 5ª fora (até 1520 px numa tela de 1265) → as 5 colunas inteiras (169 px cada), sem setas | já cabia; continua cabendo |
| Detalhe do pedido | botões até 477 px numa folha de 390 (a folha rolava para o lado) → nada passa da folha | sem mudança | sem mudança |
| Relatórios › Sessões | tabela rola por dentro (857 → 967 px, as células não quebram mais) | 17 células quebradas → nenhuma (tabela 931 de 931) | 17 → nenhuma |
| Histórico de fechamentos | "Bolsa de Zé Motoca · motoboy" quebrava → o nome fica numa linha (o papel desce) | 5 células quebradas ("Fechado por" em 3 linhas com os repasses, "Bolsa de …") → nenhuma (tabela 931 de 931) | 5 → nenhuma |
| Caixas | sem mudança | "Caixa do motoboy" em 2 linhas → 1 linha | 2 → 1 linha |
| Janela de receber (Frente de caixa) | 847 → 844 px de altura | 702 → 676 px | 702 → 676 px |
| Personalizar item | 983 → 958 px | 961 → 935 px | 961 → 935 px |
| Garçom (abrir comanda e fechar conta) | 3 frases → nenhuma; fechar conta 1013 → 970 px | — | — |
| Motoboy (feitas) | 893 → 864 px | — | — |

Página com rolagem lateral: nenhuma, antes e depois, nas três larguras e nos quatro apps. Os dois cabeçalhos "Dinheiro / contado de esperado" e "Cartão / contado de esperado" do Histórico continuam em duas linhas de propósito (título e explicação).

Foco ao fechar (Chromium, clicando no botão e fechando pelo X): antes o foco ia para o `<body>` nas cinco janelas; depois volta para o botão que abriu (Lançar pedido, Receber, Novo acesso, Editar acesso e Novo perfil).

### O que mudou

**Layout**
1. **Visão geral › Últimos pedidos** (`painel.js`): sem a coluna Tipo; o tipo (Entrega · rua, Retirada, Frente de caixa) fica embaixo do nome. O nome fica numa linha, com reticências e o nome inteiro no `title`. A coluna do cliente fica com o espaço que sobra (`.ult-cliente`).
2. **Detalhe do pedido** (`painel.css`): `.acoes-pedido` com `flex-wrap: wrap`; até 640 px o botão principal ocupa a linha inteira.
3. **Relatórios › Sessões** (`relatorios.js`): Dia, Caixa, Abertura, Fechamento e Diferença em `nowrap`; quem abriu e quem fechou vão para o `title` da hora ("Aberto por …", "Fechado por …"), e o motivo da diferença para o `title` da diferença ("Motivo: …"). O responsável fica numa linha (até 160 px, com reticências). No notebook (761 a 1536 px) a tabela usa 8 px de margem nas células.
4. **Histórico de fechamentos** (`fechamentos.js`): os repasses ("R$ 500,00 repassados para Cofre · Cartão e Pix repassados para …") saíram da célula e ficam no `title` de "Fechado por". "R$ X de R$ Y", o nome do caixa e o de quem fechou ficam numa linha. "Bolsa de Zé Motoca · motoboy" vira o nome numa linha e "motoboy · …" na linha de baixo (com reticências; tudo no `title`). A observação fica numa linha com reticências.
5. **Pedidos** (`painel.css`): o bloco das 5 colunas inteiras passou de `min-width: 1280px` para `1240px`. Com a janela de 1280 px sobram 1265 px úteis; quando a conta da largura não inclui a barra de rolagem (zoom, janela quase cheia), a regra de 1280 não valia e o quadro rolava. "Aguardando pagamento" no topo da coluna ficou com 12,5 px para caber numa linha. Pedido antigo do dono atendido: todas as colunas visíveis no 14 polegadas, sem rolar para o lado. A frase "Arraste o quadro ou use as setas…" foi para o `title` das setas (que só aparecem abaixo de 1240 px).
6. **Caixas**: "Caixa do motoboy" (e os outros nomes) em `nowrap` a partir de 761 px.

**Coerência e texto**
7. **Relatórios:** a barra de filtros não mostra mais frase em aba nenhuma. A explicação útil de cada aba fica no `title` do botão da aba (Saldo, Sessões, Formas, A receber e Serviço). As notas de Categorias (linha Repasses), Sobras e faltas por pessoa, Formas e Serviço também foram para o `title`.
8. **"Balcão" → "Retirada"**: pagamentos do dia (`caixa.js`: tipo "Retirada"; o filtro e o resumo "Balcão e retirada" viram "Retirada") e o canal da forma (`formas.js`: "Retirada e Frente de caixa"; o aviso do canal online diz "na entrega e na retirada", igual à mensagem de erro). Nenhum teste dependia do texto antigo. A mensagem do servidor "… não é aceito no balcão" (`src/formas.js`, `NOME_CANAL`) ficou como está: os testes `etapa5-lote2` e `etapa5-revisao-lote2` conferem esse texto, e "balcão" é termo do negócio aceito pelo guia de linguagem.
9. **Caminhos citados batem com o menu** ("Caixa › Caixas", como em `ponte.js`): `src/servicos.js` (caixa fechado), `src/turno.js` (caixa atrasado), `painel.js` (pagamento com o caixa fechado), `caixas-receber.js` ("A conferência é feita no fechamento, em Caixa › Caixas." e "abra este caixa no painel, em Caixa › Caixas"), `turno.js` (bolsa do motoboy) e `garcom.js` (divisão bloqueada). Nenhum teste dependia do texto antigo.
10. **Janela de receber** (`frente.js`): sem valor nesta forma (Dinheiro sem o recebido, ou valor zero) o botão diz "Informe o valor recebido" (no Dinheiro) ou "Informe o valor" e fica desligado. Antes: "Adicionar R$ 0,00 e continuar", ligado.
11. **Toast do garçom:** "Mesa 03 enviada ao caixa" e "Envio da mesa 03 ao caixa desfeito" (`comandas.mesaTexto`).
12. **Frases explicativas para o `title`:** Pedidos (setas), Frente de caixa (cliente opcional, receber várias juntas), Caixas (mesas abertas: fica "2 mesas com comanda aberta (R$ 267,00)"; "Entram no caixa quando a conta for fechada." no `title`), fechar caixa (contar por cédula), Relatórios (item 7), Avaliações (como o cliente avalia: no `title` de "O que os clientes disseram"), Cardápio (ordem dos produtos: no `title` do cabeçalho Ordem ou Produto), Personalizar (ingredientes), garçom (mesa livre, nome e celular do cliente, valor nesta forma), "Entra no caixa" (maquininha de outra pessoa) e motoboy ("Toque em uma entrega…" saiu: repetia o óbvio). Na janela de receber, o motivo do convênio desligado já estava no `title` do botão e saiu da tela; fica só "Remova as outras formas para usar o convênio." (muda a ação). No receber várias juntas, a regra muda a ação e ficou curta: "Sem desconto, acréscimo ou convênio." (com "· pagamento em uma forma só" quando há retirada não pronta), com a frase inteira no `title`.
13. **Foco:** não há função comum de janela, então `public/compartilhado/js/foco.js` (novo, carregado no painel, garçom, motoboy e cardápio do cliente) observa as `.sobreposicao` do `<body>`: ao abrir, guarda o último botão ou campo usado fora dela; ao fechar, se o foco ficou perdido, devolve para ele (ou para o mesmo botão redesenhado, pelo id ou pelo primeiro `data-*`). No celular, não devolve para campo de texto (abriria o teclado).
14. **Ícone:** novo `registradora` (caixa registradora) em `icones.js`, usado no menu Frente de caixa, no selo "Frente de caixa" dos pedidos e no detalhe e nos pagamentos do dia. Configurações › Loja continua com `loja`.

**Da revisão de dinheiro**
15. **Correção do valor da mesa** (`src/servicos.js`, `comandaDaLinha`): fora da equipe, `ajusteValor` vai só com `total`, `cobrado` e `diferenca` (sem `motivo`, `por`, `em` e `correcao`), e `ajusteValorHistorico` não vai. Igual ao `pedidoParaCliente` do pedido.
16. **Centavos no fechamento** (`contas-caixa.js`, `resumoVendas`): `porForma`, `recebidoDinheiro` e `troco` arredondados como os outros totais.

### Guias
- `GUIA-ADMINISTRADOR.md`: Últimos pedidos; A receber (o período sem a frase na tela); canal "Retirada e Frente de caixa"; a dica da ordem dos produtos no cabeçalho Produto.
- `GUIA-ATENDENTE-CAIXA.md`: o botão "Informe o valor recebido"; a regra curta do receber várias juntas.

### Testes
- `test/telas-final.test.js` (novo, 3 testes): o cliente não recebe `ajusteValor.motivo`/`por` nem `ajusteValorHistorico` da comanda (a equipe recebe); `porForma`, recebido e troco arredondados (0,1 + 0,2 = 0,3); e as mudanças das telas lidas no código (sem a coluna Tipo, `flex-wrap`, corte de 1240 px, sem frase na barra dos Relatórios, "Retirada", caminhos, botão de receber, toast, `foco.js` nas quatro telas, ícone).
- Rodados durante o trabalho: `telas-*`, `linguagem`, `etapa5-telas`, `etapa5-revisao-telas`, `frente-receber-juntas`, `contas-caixa`, `respostas-dono-0712-caixa`, `fase-c-p6`, `etapa5-revisao-l46` e o novo: 133 de 133 passando.
- Suíte inteira (uma vez, antes do commit): **862 testes, todos passando** (0 falhas, 0 pulados).

## Ajustes da conferência de telas (07/12)

Três pontos baixos da conferência das correções de telas:
- **Itens tirados da mesa, no celular do cliente** (`src/servicos.js`, `comandaDaLinha`): o cliente via, em `cancelamentos` e `cancelada`, o nome de quem tirou o item e o motivo interno. Agora recebe só o que saiu e quando; a equipe continua vendo tudo. Teste em `test/telas-final.test.js`.
- **Mensagem de forma fora do canal** (`src/formas.js`, `NOME_CANAL`): "não é aceito no balcão" passou a "não é aceito na retirada e na Frente de caixa", como o nome do canal em Configurações › Pagamentos. Testes `etapa5-lote2` e `etapa5-revisao-lote2` atualizados.
- **Foco ao fechar janela** (`public/compartilhado/js/foco.js`): se outra janela abriu logo em seguida, o foco não volta para o botão de trás (coberto); assim um Enter não aciona um botão escondido.

## Convênio com crédito (07/12)

Decisão do dono (seção 26 do `PLANO-CAIXA-E-CONFIGURACOES.md`): "Convênio já pago e pedido lançado errado: tirar e deixar crédito. O pedido sai, o cliente fica com crédito mostrado no extrato e na lista, e as próximas compras abatem." Substitui a recusa do A4 da revisão final de dinheiro. Branch `final-convenio`, a partir da `qualidade` em `e8438f3`.

### O que mudou

- **Remover um pedido de um convênio já pago** (`estornarConvenio`, `src/servicos.js`): voltou a ser permitido, com a mesma permissão ("Criar e editar convênios, retirar pedido do convênio"). O pedido sai pelo caminho de sempre (cancelado, fora do turno aberto, o estoque da Frente volta). O caixa não se mexe: o dinheiro do acerto já entrou e nada é devolvido.
- **O crédito** é o quanto o pedido removido aumenta o "a favor" do cliente: pagou R$ 50 de R$ 30 + R$ 20 e removeu o de R$ 20 → R$ 20; pagou R$ 40 dos R$ 50 → R$ 10; pedido ainda não pago → nenhum. Fica gravado no pedido, em `estornoConvenio`: quem removeu (`por`), quando (`em`), o motivo e o `credito`.
- **O saldo** continua sendo compras − pagamentos. O pedido removido sai das compras, então o devido fica negativo sozinho (= crédito a favor) e as próximas compras o abatem, sem conta nova. `movimentosConvenio` passou a devolver também `creditos` (os pedidos removidos que geraram crédito), só para o extrato mostrar de onde veio: eles não entram na conta, senão o crédito contaria duas vezes.
- **Fechamento chegou** (`src/convenio-fechamento.js`): sem mudança de regra. O pagamento continua e o pedido removido sai das compras, então o que sobra do pagamento abate as compras mais antigas, como qualquer pagamento.
- **Limite na compra** (`conferirConvenio`): usa o devido real, que pode ser negativo. Escolha: o limite é o máximo que o cliente pode ficar devendo, e o crédito é dinheiro que ele já pagou; então, com crédito, ele compra até o limite + o crédito (R$ 20 de crédito e limite de R$ 100 → até R$ 120). Passando do limite com crédito, a mensagem diz "Crédito a favor: X" em vez de "Em aberto: -X".
- **Receber pagamento** (`receberConvenio`): com o devido em zero ou negativo, recusa com 400 "O cliente não deve nada: tem R$ X de crédito a favor, que abate as próximas compras." (ou "O cliente não deve nada neste convênio."). Antes, a mensagem era "O cliente deve R$ -20,00…".
- **Tela Convênios** (`public/painel/convenios.js`):
  - coluna Em aberto: "R$ X a favor", em verde, em vez de "−R$ X"; a barra do limite fica em 0%;
  - **Em aberto nos convênios** soma só quem deve. Escolha: o crédito de um cliente é dele e não abate a dívida de outro; somar tudo esconderia o que a loja ainda tem de receber. Com créditos, o título do número (ao parar o mouse) diz quanto há de crédito e que ele não entra;
  - **Receber pagamento** só aparece com devido acima de zero (na lista e no extrato); a janela de receber também para antes, com o aviso;
  - extrato: no topo, **A favor do cliente** em vez de Em aberto; o bloco **Crédito a favor** com o pedido removido, a data, quem removeu, o motivo e o valor ("Crédito a favor: R$ X");
  - texto do extrato (WhatsApp e impressão): as linhas "Crédito a favor" (pedido, valor e motivo) e, no fim, "A FAVOR DO CLIENTE R$ X" e "O crédito abate as próximas compras.";
  - a janela de remover avisa que, com o convênio já pago, o valor fica de crédito e o caixa não muda; o aviso depois diz o crédito gerado.

### Roteiro para o dono

1. Convênios › escolha um cliente com convênio ativo e lance duas compras no convênio pela Frente de caixa (ex.: R$ 30 e R$ 20).
2. Toque em **Receber pagamento** e receba os R$ 50 em Pix. A linha mostra R$ 0,00 em aberto.
3. Anote o saldo do caixa (Caixas). Abra o **Extrato**, toque na lixeira da compra de R$ 20 e informe o motivo.
4. Confira: o aviso diz "Crédito de R$ 20,00 a favor do cliente"; o extrato mostra **A favor do cliente R$ 20,00** e o bloco **Crédito a favor** com o pedido, seu nome e o motivo; não há **Receber pagamento**; o saldo do caixa é o mesmo do passo 3.
5. Feche o extrato: a linha mostra "R$ 20,00 a favor", em verde, e **Em aberto nos convênios** não diminuiu por causa dele.
6. Toque em **Enviar no WhatsApp** ou **Imprimir**: o texto termina com "A FAVOR DO CLIENTE R$ 20,00".
7. Lance uma compra de R$ 15 no convênio: fica "R$ 5,00 a favor". Lance outra de R$ 10: fica R$ 5,00 em aberto e o **Receber pagamento** volta.

### Testes

- `test/convenio-credito.test.js` (novo): pagou R$ 50 de 2 pedidos, removeu o de R$ 20 → crédito de R$ 20, o caixa igual e o registro gravado; o recebimento com crédito recusado; a compra de R$ 15 → R$ 5 a favor; a de R$ 10 → deve R$ 5 e o "Fechamento chegou" conta R$ 5; crédito parcial e crédito de uma compra paga pelo crédito; pedido ainda não pago sem crédito; o limite com crédito (compra até o limite + o crédito); o fechamento com crédito (`situacaoFechamento`); a tela (coluna, "Em aberto nos convênios", botões) e o extrato (bloco e texto, 42 colunas).
- `test/dinheiro-final.test.js`: o A4 agora espera o crédito (antes, a recusa).
- Suíte: **878 testes, todos passando** (eram 870). A trava do cliente em `estornarConvenio` (a mesma ordem do recebimento: turno, cliente) entrou durante a rodada; os 7 arquivos que tiram pedido do convênio e `telas-clientes-convenios` passaram de novo depois dela (129 testes).

### Revisão C1 · o desconto do acerto não vira crédito (07/12)

A revisão independente aprovou o crédito, menos um ponto. Compras A e B; o cliente pagou o total menos R$ 3 e o administrador deu os R$ 3 de desconto para quitar; depois B foi removido. O crédito saía com os R$ 3 (ex.: R$ 60 em vez de R$ 57): o desconto, que já está no relatório de descontos, virava dinheiro a favor do cliente, e a loja dava o desconto duas vezes. Causa: o crédito saía do devido, que conta o desconto como pago.

**Regra** (do coordenador, coerente com "o crédito é o que o cliente já pagou"): o "a favor" nunca passa do dinheiro pago (só os pagamentos, sem os descontos do acerto) menos as compras que ficam.

**Escolha: `descontoDevolvido` no estorno.**
- Ao remover o pedido, `estornarConvenio` calcula o maior "a favor" possível (dinheiro pago − compras que ficam). A parte do desconto que passaria disso volta para a conta e fica gravada no estorno, em `estornoConvenio.descontoDevolvido`, ao lado de `credito`.
- `movimentosConvenio`: devido = compras − pagamentos − descontos + desconto devolvido. O saldo do cliente fica exatamente no crédito real.
- O desconto do acerto não é mexido: continua em `convenio_pagamentos` e no relatório de descontos, como foi dado e registrado na hora.
- Por que assim, e não reduzir o desconto gravado no pagamento: o acerto e o relatório de descontos não mudam depois do fato, e a devolução fica junto do estorno que a causou (quem, quando e o motivo), sem uma tabela nova.
- O "Fechamento chegou" (`situacaoFechamento`) e o comprovante do acerto (`abertoNaHora`, para os estornos antes do pagamento) também descontam o devolvido. Sem isso, o fechamento e o comprovante dos acertos seguintes mostrariam menos em aberto.
- Exemplos: compras 30 + 60, pagou 87 com 3 de desconto, remove o de 60 → crédito 57 e 3 voltam; acerto só com desconto (pagou 0) → crédito 0 e o desconto inteiro volta; o caso da Frente do dia completo do revisor (14,66 + 5,00, pagou 15,00 com 4,66 de desconto, remove o de 14,66) → crédito 10,00.

**Extrato** (sugestão do revisor, feita junto): o bloco **Crédito a favor** (tela, WhatsApp e impressão) termina com **Já usado em compras: R$ X**, para os créditos − o já usado fecharem com o **A favor do cliente**. Embaixo do pedido removido aparece o desconto do acerto que voltou para a conta ("Desconto do acerto que voltou" no texto; "O desconto de R$ X dado no acerto voltou para a conta: o crédito é só o que o cliente pagou." na tela). Um pedido removido sem crédito mostra "sem crédito". O bloco aparece com crédito agora ou com um pedido removido no período e lista todos os pedidos removidos, senão a conta não fecharia num mês sem eles. O aviso depois de remover diz também o desconto que voltou.

**Roteiro para o dono (C1):**
1. Lance no convênio de um cliente duas compras (ex.: R$ 30 e R$ 60).
2. **Receber pagamento**: receba R$ 87 e dê os R$ 3 que faltam de desconto (motivo "acerto do mês").
3. No **Extrato**, remova a compra de R$ 60.
4. Confira: o aviso diz "Crédito de R$ 57,00 a favor do cliente. O desconto de R$ 3,00 do acerto voltou para a conta."; o topo mostra **A favor do cliente R$ 57,00**; o desconto de R$ 3 continua em Relatórios › Descontos.
5. Lance uma compra de R$ 15: o bloco mostra **Já usado em compras − R$ 15,00** e o topo, R$ 42,00 a favor.

**Testes:**
- `test/convenio-credito.test.js`: os cenários do revisor (R$ 57, com o caixa igual, o desconto ainda no acerto, a lista, o fechamento e o comprovante do acerto seguinte); o acerto só com desconto (crédito 0); o caso da Frente do dia completo (R$ 10,00); a tela e o texto com "Já usado em compras", "sem crédito" e o desconto que voltou.
- Os cenários do revisor rodaram contra esta versão: `credito.test.js` (4 de 4, o primeiro agora dá 5700 = 5700) e o dia completo (com a conferência do convênio trocada para o crédito de R$ 10,00, numa cópia: o original esperava o devido de −14,66, que era o erro).
- Suíte: **881 testes, todos passando** (eram 878).

## Visão geral e Relatórios redesenhados (07/12)

Decisão do dono (seção 26 do `PLANO-CAIXA-E-CONFIGURACOES.md`, "Visão geral e Relatórios: proposta aprovada"), seguindo o mockup aprovado (os números do mockup eram exemplo). Branch `painel-dados`, a partir da `qualidade` em `da1539b`.

### Visão geral

- **Faixa "Agora"** (do `/estado`, que a tela já recebe): **Novos** (o mais antigo há quanto tempo), **Em preparo** (média), **Prontos** (entrega, retirada, mesa), **Em rota** (com qual motoboy), **Mesas abertas** (de quantas) e **Contas pedidas** (a primeira mesa e há quanto tempo). Tocar abre a tela já no lugar: Pedidos na coluna certa (com um destaque rápido), Comandas. Cada item só aparece para quem vê a tela de destino (Pedidos ou Comandas).
- **Alertas** embaixo, só quando existem: convênios com **"Fechamento chegou"** (quantos e a soma; abre Convênios já nesse filtro; só para quem vê Convênios), **caixa aberto de dia anterior** (abre Caixas; só para quem vê Caixas). A conta pedida fica só na faixa, em **Contas pedidas** (revisão abaixo).
- **Período único**: Hoje, Ontem, 7 dias e 30 dias, para todos os números. Fica lembrado por pessoa neste computador (`fomito.visaoGeral.<usuário>`); o período do gráfico antigo (`fomito.periodoGrafico`) vira o da tela na primeira vez.
- **Comparação**: com o mesmo período da semana anterior. Hoje × o mesmo dia da semana passada **até a mesma hora** (o dia inteiro fica na linha do gráfico); Ontem × o mesmo dia da semana passada; 7 e 30 dias × os 7 e os 30 dias anteriores.
- **Números**: Faturamento, Pedidos, Ticket médio e Tempo de preparo, cada um com ▲/▼ verde ou vermelho pelo que é bom (no tempo de preparo, subir é ruim e a variação vai em minutos), a minilinha de tendência e uma linha curta embaixo (o valor da comparação; os pedidos por canal; o pico do preparo). Tocar abre **Relatórios › Vendas** no mesmo período (Hoje e 7 dias como os chips de lá; Ontem e 30 dias como datas).
- **Gráfico de faturamento**: por hora em Hoje e Ontem, por dia em 7 e 30 dias, com a linha tracejada da comparação. Passando o mouse ou tocando: o valor e os pedidos do ponto e os da comparação.
- **Por canal**, em R$ e %: Entrega, Retirada, Mesa e Frente de caixa (a barra e a lista); embaixo, **Descontos dados**, **Serviço da mesa** e **Cancelados** (quantidade e R$).
- **Categorias** em R$ e % (as 5 primeiras, com **ver todas**, que abre Relatórios › Vendas) e **Mais vendidos** (alterna Quantidade e Valor; a escolha fica lembrada).
- **"Últimos pedidos" saiu.** No lugar, a linha **Caixas**: o saldo de cada caixa pelas mesmas regras e números da página Caixas (`saldoMostrado`: o dinheiro nas gavetas, bolsas e cofre; o saldo inteiro nas contas e maquininhas), só para quem vê os saldos, com **abrir Caixas**.
- Os números chegam de `GET /api/visao-geral`, pedidos quando a página abre, quando muda o período, quando entra ou sai uma venda e a cada minuto com a página aberta. Antes eram refeitos a cada 3 segundos no `/estado` para quem tinha a Visão geral.

### Relatórios em 4 abas

- **Vendas** (Quanto vendi, de quê e como pagaram), **Caixa** (Onde está o dinheiro), **A receber** (maquininhas e convênios) e **Equipe** (serviço, descontos e cancelamentos por pessoa).
- **Filtro único no topo**, para todas as abas: período em chips (**Hoje**, **7 dias**, **Este mês**, **Mês passado**, **Período** com as datas), os caixas, **Comparar com o período anterior** (do mesmo tamanho, logo antes) e **Exportar** (o mesmo menu de Movimentações e Fechamentos: CSV e PDF de cada relatório da aba). Em A receber o período fica desligado (vai de hoje em diante).
- O filtro fica lembrado por pessoa (`fomito.filtroRel.<usuário>`, agora com `v: 2`). **O filtro salvo das 9 abas antigas é convertido** na primeira vez: a aba antiga vira a nova (Categorias, Fluxo diário, Saldo e Sessões → Caixa na subseção certa; Formas e Descontos → Vendas; A receber → A receber; Serviço → Equipe; Clientes → Vendas › O que mais vendeu › Clientes), e o período "Ontem" (que não é chip agora) vira "Hoje" (revisão abaixo).
- **Cada aba**: números no topo com a variação (com "Comparar" ligado), um gráfico e as tabelas. Vendas: **Vendas por dia** (barras, com a linha tracejada do período anterior; alterna **Valor** e **Pedidos**). Caixa: o saldo no fim de cada dia. A receber: os próximos recebimentos por data.
- **Detalhe ao tocar**: numa **janela lateral (folha)**, o mesmo jeito em todas: forma → as vendas daquela forma; categoria → os produtos; dia (barra ou linha) → as vendas do dia; garçom → as mesas dele; pessoa → os descontos e cancelamentos dela.
- **Equipe** (novo): **Descontos e cancelamentos por pessoa** (descontos e acréscimos de quem cobrou ou corrigiu; pedidos cancelados e mesas liberadas sem conta, por quem cancelou), ao lado do Serviço por garçom.
- **Permissões, como antes**: a página pede Relatórios e Ver saldos dos caixas (rotas `exigirTodas('tela.relatorios', 'caixa.saldos')`); sem Ver saldos, nenhum valor chega (só o ranking de clientes, para quem vê Clientes); o ranking de clientes só com `tela.clientes`; os convênios de A receber só com `tela.convenios`; a parte do serviço paga no convênio só com todos os caixas; Exportar pede "Exportar".

### Antes → depois (nada some)

| Antes | Depois |
|---|---|
| Relatórios › **Categorias** (fluxo de caixa realizado por categoria, por dia ou por mês) | Caixa › **Por categoria** (o mesmo, com Por dia/Por mês e Ignorar repasses) |
| Relatórios › **Fluxo diário** (saldo no início + entradas − saídas = saldo no fim, o gráfico do saldo e o Dia a dia) | Caixa › **Fluxo diário** (a conta no topo, com a variação de entradas e saídas; o gráfico; o Dia a dia). A conta do topo aparece em todas as subseções do Caixa |
| Relatórios › **Saldo** (saldo dos caixas no fim de uma data) | Caixa › **Saldo numa data** |
| Relatórios › **Sessões** (Sessões fechadas, Sobras, Faltas, Resultado; a tabela de sessões; Sobras e faltas por pessoa) | Caixa › **Sessões e fechamentos** (os mesmos números e as duas tabelas) |
| Relatórios › **Formas** (entradas por forma, com taxa e líquido, e as entradas sem forma) | Caixa › **Entradas por forma** (o mesmo). Novo em Vendas: **Formas de pagamento** só das vendas, com taxa, líquido e % |
| Relatórios › **Descontos** (Descontos concedidos, Acréscimos cobrados, Diferença; a tabela com as correções de pagamento) | Vendas › **Descontos e acréscimos** (os três números no topo do cartão e a mesma tabela), mais o número **Descontos** no topo da aba e a linha do desconto devolvido (abaixo) |
| Relatórios › **A receber** (A receber, Próximo recebimento, Fora: com devolução; a tabela por data) | **A receber** › Maquininhas e Pix (os mesmos números e a tabela), **Próximos recebimentos** (gráfico) e **Convênios** (Convênios em aberto, Fechamento chegou e a lista; só para quem vê Convênios) |
| Relatórios › **Serviço** (por garçom: mesas, serviço, no caixa e no convênio) | Equipe › **Serviço por garçom** (o mesmo; tocar mostra as mesas) |
| Relatórios › **Clientes** (ranking: Gasta mais, Pede mais, Mais frequente) | Vendas › O que mais vendeu › **Clientes** (só com a tela Clientes; sem Ver saldos, aparece sozinho) |
| Visão geral › Pedidos, Faturamento, Ticket médio e Tempo de preparo de **hoje × ontem** | Os mesmos quatro números no **período escolhido × o mesmo período da semana anterior**, com a minilinha |
| Visão geral › **Saldo dos caixas** (tabela com a situação e o total) | Linha **Caixas** (o saldo de cada um); a situação e o total ficam na página Caixas |
| Visão geral › gráfico com período próprio (Hoje, 7 dias, 30 dias) | Gráfico do período da tela, com a comparação tracejada |
| Visão geral › Vendas por categoria (% de hoje) e a divisão por canal (%) | **Categorias** e **Por canal** em R$ e %, no período |
| Visão geral › **Últimos pedidos** | Sai (decisão do dono): a página Pedidos e a faixa Agora |
| Visão geral › Mais vendidos hoje (quantidade) | **Mais vendidos** no período, por Quantidade ou Valor |

### Desconto devolvido no convênio (decisão do dono)

- O desconto que volta para a conta do cliente ao tirar um pedido de um convênio quitado com desconto (`estornoConvenio.descontoDevolvido`, revisão C1) entra como **linha negativa** no relatório de descontos, no período do estorno (o dia da loja em que o pedido foi tirado): "− R$ X devolvido ao tirar o pedido #N", com o cliente, a data do estorno e quem tirou.
- Sai do total de descontos (tela, CSV e PDF; na exportação, a soma ganha "Já sem o desconto devolvido"), da Visão geral (Descontos dados) e de Vendas. Não está em caixa nenhum: entra só com todos os caixas, como o serviço pago no convênio.
- Na Equipe, a linha devolvida não é desconto de ninguém: o "Descontos dados" por pessoa continua sendo o que cada um deu.

### O que foi acrescentado no servidor

- `src/caixa/vendas.js` (novo): as vendas de um período com a **mesma conta do Total de vendas** (os pagamentos remontados de `src/caixa/pagamentos.js`, as vendas no convênio no dia do turno e `contas-caixa.js` para descontos e correções): total, pedidos (cada venda uma vez), ticket, por forma (com a taxa), **por canal em R$**, descontos, acréscimos, serviço, taxas e líquido; categorias e produtos; tempo de preparo; **cancelados** (quantidade, R$ e quem cancelou); o desconto devolvido; pontos por dia e por hora; e o corte "até a mesma hora".
- `src/visao-geral.js` (novo) e **`GET /api/visao-geral?periodo=hoje|ontem|7dias|30dias`** (`exigirPode('tela.visao_geral')`): os **períodos Ontem, 7 e 30 dias**, a **comparação com a semana anterior por hora e por dia**, o gráfico, o pico do preparo e o "Fechamento chegou" dos convênios (só com `tela.convenios`). O `/estado` não leva mais `relatorio`.
- `src/caixa/relatorios.js`: os relatórios **`vendas`**, **`lista`** (as vendas de uma forma ou de um dia) e **`equipe`**; o `servico` com as mesas de cada garçom; o `receber` com os convênios (só com `tela.convenios`); o `descontos` com as linhas do desconto devolvido.
- `src/caixa/relatorios-exportar.js`: CSV e PDF de **Vendas** e de **Equipe**; a linha negativa do desconto devolvido em Descontos. `src/caixa/exportar.js`: os nomes dos períodos como os chips ("Este mês", "Mês passado", "30 dias").

### Medidas (Chromium sem janela, dados de exemplo)

Todas as telas (Visão geral em Hoje, 7 e 30 dias; Relatórios em Vendas, Vendas com Produtos, as cinco subseções do Caixa, A receber, Equipe e os detalhes de forma e de pessoa):

- **1280 px** e **1366 px**: sem rolar para o lado (largura da página = largura da janela), sem texto cortado. Visão geral com 1398 px de altura a 1280 e 1354 a 1366.
- **390 px**: sem rolagem lateral da página. As tabelas viram cartões; as linhas de chips (período e subseções do Caixa) rolam dentro delas; a tabela Por categoria (uma coluna por dia) rola dentro do cartão, como antes. Nesta rodada: o alerta do convênio quebra a linha (a soma aparecia cortada), os números da Visão geral e dos Relatórios ficam sem o ícone no celular (o rótulo e a variação cabiam com corte) e a conta do Caixa vai em duas linhas (os quatro números cortavam).

### Roteiro para o dono

1. Abra a **Visão geral**. Confira a faixa **Agora** com os pedidos e as mesas do momento; toque em **Novos**: abre Pedidos na coluna Novos.
2. Escolha **7 dias**. Os números, o gráfico, os canais e as categorias mudam juntos; a linha tracejada é a semana anterior. Saia e volte: continua em 7 dias.
3. Toque no **Faturamento**: abre Relatórios › Vendas nos mesmos 7 dias, com o mesmo total.
4. Em **Relatórios**, ligue **Comparar com o período anterior** e passe pelas 4 abas: os números mostram ▲/▼.
5. Em Vendas, toque numa forma de pagamento, numa categoria e numa barra do gráfico; em Equipe, num garçom e numa pessoa: o detalhe abre na janela lateral.
6. Toque em **Exportar** e baixe o CSV de Vendas e o PDF de Descontos e acréscimos.
7. Num convênio quitado com desconto (ex.: compras de R$ 30 e R$ 60, pagou R$ 87 e ganhou R$ 3 de desconto), tire a compra de R$ 60. Em Relatórios › Vendas, com todos os caixas, a tabela de descontos mostra "− R$ 3,00 devolvido ao tirar o pedido #N" e o total de descontos cai R$ 3.

### Testes

- `test/visao-geral.test.js` (novo): a Visão geral bate com o Total de vendas do caixa (faturamento, por forma, descontos e serviço) e com os relatórios do caixa no mesmo período (Vendas, Descontos e Serviço); os canais em R$ (a soma dá o faturamento); os cancelados; categorias e mais vendidos; o gráfico por hora com a semana passada; Hoje × o mesmo dia da semana passada até a mesma hora; Ontem, 7 e 30 dias × o período anterior; o "Fechamento chegou" (só para quem vê Convênios); a rota pede a Visão geral e o `/estado` não leva mais os números.
- `test/relatorios-abas.test.js` (novo): Vendas igual à Visão geral e ao Total de vendas; a lista de uma forma e de um dia; Equipe (serviço com as mesas; descontos e cancelamentos por pessoa); **o desconto devolvido** (acerto com R$ 3 de desconto, tirar um pedido devolve os R$ 3, a linha negativa e o total de descontos do período batendo com a conta do cliente); A receber com os convênios só para quem vê Convênios; as permissões; as exportações CSV e PDF de Vendas, Equipe e Descontos.
- `test/telas-visao-relatorios.test.js` (novo, telas): o período lembrado por pessoa e o do gráfico antigo; cada item do Agora só para quem vê o destino e os alertas só quando existem; a variação (no preparo, subir é ruim) e a linha Caixas pelas regras da página Caixas; **a conversão do filtro das 9 abas antigas**; cada aba pede os seus relatórios e o período anterior tem o mesmo tamanho; o detalhe na mesma folha; sem cor em hex e filtros em `chip-forma`.
- Atualizados, protegendo o mesmo de antes: `respostas-dono-0712-caixa` (o total de descontos ganhou `devolvido` e `qtdDevolvidos`, zerados ali), `dinheiro-final`, `etapa3-frente-venda`, `etapa3-lote11`, `etapa3-revisao-final`, `permissoes-lote2`, `telas-clientes-convenios` e `telas-final` (os números da Visão geral passaram do `/estado` para `GET /api/visao-geral`; as abas antigas viraram as novas).
- Suíte: **912 testes, todos passando** (eram 881).

### Revisão independente · correções (07/12)

A revisão confirmou que os números principais batem em centavos com o caixa, mas deu "não pronto". Corrigido:

**Números**
- **Mesa liberada sem conta** entrava em Cancelados com R$ 0 (ao liberar, o total da mesa vira 0). Agora vale a soma dos itens que saíram dela (`dados.cancelamentos`).
- **Cancelado pelo valor cobrado**, não pelo preço cheio. Vale o "outro valor" do recebimento (`ajusteValor.cobrado`); sem ele, o total com o desconto ou o acréscimo do pedido (`ajustePedido`). Ex.: venda da Frente cobrada R$ 20,00 e desfeita = R$ 20,00; a v1 do dia completo, cobrada R$ 25,50 = R$ 25,50, não R$ 28,33.
- **Venda no convênio com o caixa juntado**: ela mudava de dia, porque o `juntarCaixa` reescreve o dia do turno. Agora o dia é o dia da loja da hora da venda; sem a hora (registro antigo), vale o dia do turno. O Serviço por garçom (a parte paga no convênio) segue a mesma regra. Antes ele usava a data do relógio em que a mesa fechou e divergia da Visão geral entre a meia-noite e a virada do dia.
- **Quantidade de descontos**: Vendas conta como o relatório Descontos (por venda, com o ajuste e as correções; inclui o desconto do recebimento do convênio). Os acréscimos também.
- **Exportar › A receber** leva os convênios, como a tela: a tabela "Convênios em aberto" e os totais no cabeçalho. Só para quem vê Convênios.

**Permissão**
- `GET /api/visao-geral` não manda mais o **por forma**. A tela não usava, e a parte em dinheiro revelava o esperado da gaveta a quem não vê os saldos.
- A linha do desconto devolvido não leva mais o telefone do cliente.

**Desempenho** (o teste de volume do revisor: 1 ano, 55 mil pedidos, 14,6 mil mesas e 365 turnos antigos, no banco local)

| | Antes | Depois |
|---|---|---|
| Visão geral · Hoje | 256 / 195 ms | 375 / 269 ms |
| Visão geral · 7 dias | 360 / 430 ms | 327 / 308 ms |
| Visão geral · 30 dias | 2079 / 1132 ms | 353 / 381 ms |
| Relatórios › Vendas (mês) | 192 ms | 43 ms |

- Cada período é lido uma vez só. Em Hoje, o corte "até agora" da comparação é feito em memória (antes eram três leituras). O código fica em `src/caixa/vendas.js`: `carregar` e `calcular`.
- O tempo de preparo e as mesas leem só a faixa de datas, pelos índices de `criado_em` e de `aberta_em`. O índice `comandas_aberta_em` é novo, no fim do `schema.sql`. Também leem só os campos usados.
- O desconto devolvido usa o índice de status.
- A conta da hora de cada venda guarda o fuso por hora; era o que custava meio segundo em 30 dias.
- `porDia` e `porHora` agrupam com um `Map`.
- A rota guarda a Visão geral de cada período por 30 s e joga fora quando chega um aviso de mudança (`src/avisos.js`, `versao`).
- Vendas e Equipe (e o detalhe de uma forma ou de um dia) aceitam até 366 dias.

**Tela**
- **Folha do detalhe**:
  - o foco fica preso dentro dela (`Fomito.prenderFoco`);
  - ao fechar, o foco volta para a linha ou a barra que a abriu;
  - as linhas e as barras recebem o foco pelo teclado e abrem com Enter;
  - a folha não tem mais `style` fixo.
- O filtro antigo "Ontem" vira **Hoje** (antes virava uma data fixa).
- O redesenho de 30 s da Visão geral espera enquanto a dica do gráfico está aberta e desenha quando ela fecha (ao tirar o mouse ou tocar fora).
- **Contas pedidas** aparece só na faixa Agora (não mais também nos alertas).
- Os chips Quantidade e Valor, e os de Relatórios (Valor e Pedidos; Categorias, Produtos e Clientes), voltaram ao tamanho padrão de 13 px.
- Conferido no Chromium sem janela, em 1280 px: Enter na linha abre a folha, o Tab fica dentro dela e o Esc devolve o foco à linha (e à barra). A dica continua aberta durante o redesenho. Em 390, 1280 e 1366 px, nenhuma tela rola para o lado nem tem texto cortado.

**Testes**
- `test/visao-relatorios-revisao.test.js` (novo, os casos do revisor): a mesa liberada sem conta; a venda desfeita pelo valor cobrado (e a Equipe igual); a quantidade de descontos com o recebimento do convênio; a exportação de A receber com os convênios (e sem eles para quem não vê Convênios); a Visão geral sem o por forma e a linha devolvida sem o telefone; o caixa juntado; cada período lido uma vez; a rota guardada por 30 s e jogada fora no aviso; o limite de 366 dias e o `porDia` somando o total.
- `test/visao-relatorios-dia-completo.test.js` (novo, o dia completo do revisor): a Visão geral bate em centavos com o Total de vendas dos turnos, com Vendas, Descontos (valor e quantidade), Serviço, Equipe, o gráfico e o CSV. A conferência é feita antes de fechar, depois de fechar, no dia seguinte (desfazendo a v1, que entra em Cancelados por R$ 25,50) e em 7 dias.
- Atualizados:
  - `visao-geral.test.js`: o por forma conferido pelo módulo; o "até agora" contado depois da meia-noite;
  - `relatorios-abas.test.js`: a linha devolvida pelo número do pedido, sem o telefone;
  - `telas-visao-relatorios.test.js`: Ontem vira Hoje; sem o alerta de conta pedida; o teclado e o foco da folha.
- Suíte: **936 testes, todos passando** (eram 912), rodada depois da meia-noite (entre a meia-noite e a virada do dia da loja, onde estavam as diferenças de dia).

### Hoje pelo dia da loja em Relatórios e Movimentações (07/12, 2ª conferência)

**O que a conferência achou.** Relatórios e Movimentações contavam "Hoje" pela data do relógio. Entre a meia-noite e a virada do dia da loja (às 5h, sem horário cadastrado), o chip **Hoje** dos Relatórios mostrava o dia novo vazio, enquanto a Visão geral e o caixa estavam no dia anterior. Ex.: Relatórios › Caixa › Entradas por forma com a taxa 0. "7 dias" e "Este mês" também começavam um dia adiantados nessa janela.

**Correção.** A regra do dono para o caixa é o dia da loja.
- **Servidor:**
  - `periodo()` (`src/caixa/dinheiro.js`) conta Hoje, Ontem, 7 dias, 30 dias, Este mês e Mês passado sobre o dia da loja, pelo novo `hojeDaLoja()` (agora − virada).
  - Isso vale para tudo que usa o filtro de período: Relatórios, Movimentações (e as exportações delas) e Fechamentos.
  - A Visão geral passou a usar o mesmo `periodo()`, sem a conta própria.
  - O lançamento manual sem data também fica no dia da loja; o limite "não pode ser no futuro" continua sendo o relógio.
  - O "Saldo numa data" sem data continua sendo o saldo de agora: o fim do dia do relógio, que inclui tudo até aqui.
  - O lançamento manual de um caixa sem sessão pode ser alterado no dia da loja ou no dia do relógio.
- **Tela:** `diaHoje()` (`public/painel/financeiro.js`) usa o dia da loja que o servidor manda no `/estado` (`caixa.turno.hoje`). Valem o mesmo dia:
  - os limites dos campos de data de Relatórios, Movimentações e Fechamentos;
  - a data padrão do lançamento (o campo do Saldo numa data mostra a data que o servidor usou);
  - a barra de hoje no gráfico;
  - o atalho da Visão geral para Relatórios.

**Roteiro para o dono.**
1. Depois da meia-noite, com o caixa ainda aberto, abra a Visão geral, Relatórios e Movimentações em **Hoje**.
2. Confira que os três mostram o mesmo dia (o do caixa aberto) e os mesmos valores.
3. Depois das 5h (ou da virada da sua loja), os três passam para o dia novo.

**Teste:** `test/visao-relatorios-revisao.test.js`, "madrugada" (o cenário do revisor). Com o relógio às 00:30 do dia seguinte:
- Relatórios (Vendas e Caixa), Movimentações, Fechamentos e a Visão geral mostram o dia do caixa;
- Relatórios, a Visão geral e Movimentações mostram a mesma venda;
- 7 dias e Este mês terminam nesse dia.

Às 06:00, todos mostram o dia novo, sem vendas. O contorno do "Período" no dia da Visão geral saiu do teste: ele usa "Hoje" de verdade. Atualizado: `fechamentos-lista.test.js` (o padrão vai até o dia da loja). Suíte: **937 testes, todos passando**, rodada entre a meia-noite e a virada.

## Cardápio: ler o QR Code da mesa pela câmera (06/12)

Pedido do dono: "Quando entro no cardápio para pedir e vou em finalizar o pedido e escolho a opção comer no local, me parece faltar um botão para escanear o QR Code da mesa. Ele informa, mas não vejo o botão."

### O que mudou

- **Botão "Ler o QR Code da mesa"** no bloco "Sua mesa" (Finalizar › Comer no local, sem ter lido o QR), no lugar do aviso longo. É um `<button>` com o ícone de QR Code, sem texto de instrução embaixo (o dono pediu o cardápio sem instruções). Com a mesa lida ou com a comanda aberta neste celular, o botão não aparece.
- **Leitor dentro da página** (`public/cliente/leitor-qr.js` e `leitor-qr.css`, arquivos próprios): uma janela com a imagem da câmera traseira (`facingMode: environment`) e um quadro de mira. Lê com o `BarcodeDetector` do navegador (Chrome no Android); sem ele (Safari do iPhone), com o **jsQR 1.4.0** copiado no projeto, que só é baixado depois que a câmera abre (com a câmera negada, nada é baixado).
- **Só o QR desta loja:** o leitor aceita apenas o link do próprio cardápio (mesma origem da página, ou o `http:` do mesmo host quando a página está em `https`; endereço `/` ou `/cliente/`) com um código de mesa no formato do servidor (`m` com 4 a 12 letras minúsculas e números). Outro site, `javascript:`, link sem `m`, `m` vazio ou com caracteres estranhos: "Este QR Code não é de uma mesa desta loja." O leitor nunca navega para o endereço lido.
- **O mesmo caminho do link:** o código lido vai por `Fomito.usarMesa` (novo, em `api.js`), que faz o mesmo que abrir o link com `?m=`: guarda o código por 6 horas e põe o `?m=` no endereço, sem recarregar. A busca do estado leva o código e o servidor diz qual é a mesa. Código que o servidor não reconhece: o mesmo aviso, e nada muda. Deu certo: a tela volta ao finalizar com a mesa preenchida e o aviso "Você está na Mesa N.". A sacola continua como estava (não há recarga; ela também fica guardada no aparelho por 3 horas).
- **Câmera:** desliga ao fechar (✕, botão Fechar, toque fora, Esc, voltar do Android), ao ler, quando a página some (outro app, aba trocada, celular bloqueado: `visibilitychange` e `pagehide`) e também se a janela fechar antes de a pessoa liberar a câmera. Permissão negada, aparelho sem câmera ou página fora do HTTPS: a janela não fica aberta e o aviso aparece embaixo do botão: "Sem acesso à câmera. Libere a câmera para este site ou aponte a câmera do celular para o QR Code da mesa."
- **Acessibilidade:** a janela fecha com Esc e no ✕; o voltar do Android fecha a janela em vez de sair do cardápio (o mesmo padrão `pushState` da janela de avaliar); o Tab fica dentro dela; ao fechar, o foco volta ao botão (`foco.js`).
- **CSP e Permissions-Policy:** o servidor não envia CSP nem `Permissions-Policy` nas telas (só a CSP `default-src 'none'` nas fotos de `/img/`). O `X-Frame-Options: SAMEORIGIN` não afeta a câmera. Nada precisou mudar.
- **Endereço do QR impresso e URL_PUBLICA:** o QR das mesas vem do servidor (`/api/mesas/:numero/qr.svg` e `/api/mesas/imprimir`, em `src/rotas.js`), com `req.protocol://host` do pedido de quem abriu o painel, e não com a `URL_PUBLICA`. Se o proxy não avisar o `https`, o QR sai com `http:`; por isso o leitor aceita também o `http:` do **mesmo host** quando a página está em `https`. É seguro porque o leitor nunca abre o endereço lido: usa só o código, e quem confere a mesa é o servidor. O cardápio não recebe a `URL_PUBLICA`; a loja que imprimir os QR num endereço e abrir o cardápio em outro (ex.: domínio próprio e `onrender.com`) verá o aviso de QR de outra loja. Se isso acontecer, basta passar a `URL_PUBLICA` à tela e incluí-la em `origens` (`Fomito.leitorQR.abrir`).

### Biblioteca

`public/compartilhado/js/vendor/jsQR.min.js`: jsQR 1.4.0, licença Apache 2.0 (texto em `jsQR-LICENSE.txt`, na mesma pasta), copiado do `dist/jsQR.js` do pacote npm `jsqr@1.4.0` e só minificado (130 kB). Versão e licença no comentário do topo e uma linha no `README.md`. Escolhi a cópia na pasta `vendor/`, servida pelos arquivos estáticos que já existem, em vez de instalar pelo npm e criar uma rota: não muda o `package.json` nem o servidor, e nada vem de CDN.

### Roteiro para o dono

1. No celular, abra o cardápio no **Render Teste** (HTTPS), sem ter lido o QR de uma mesa.
2. Ponha um item na sacola e toque em **Finalizar** › **Comer no local**.
3. Toque em **Ler o QR Code da mesa** e permita a câmera.
4. Aponte para o QR Code de uma mesa (pode ser o da tela **Painel › Comandas**, em outro aparelho): a janela fecha, aparece "Você está na Mesa N." e o finalizar mostra o número da mesa. A sacola continua igual.
5. Teste também: um QR de outro site (aparece "Este QR Code não é de uma mesa desta loja." e nada abre); negar a câmera (o aviso aparece embaixo do botão); fechar no ✕ ou no voltar do Android (a luz da câmera apaga e o cardápio continua aberto).
6. No computador (`localhost`), a câmera do notebook também funciona para testar.

### Testes

- `test/leitor-qr.test.js` (novo, sem banco): a validação do conteúdo lido (aceita o link da loja com `m`; recusa outro domínio, `javascript:`, `data:`, link sem `m`, `m` vazio, com maiúsculas, caracteres estranhos ou repetido, outra porta e o painel) e a mesma regra do servidor; o botão aparece sem mesa e some com a mesa; num DOM de mentira, a câmera desliga com Esc, no ✕, no toque fora, ao ler e ao fechar antes da permissão; QR de outro site não é usado; o aviso sem permissão e fora do HTTPS; `usarMesaDoQR` mantém a sacola e não muda nada com código desconhecido; `Fomito.usarMesa` leva o `m=` na busca do estado; o jsQR tem versão e licença, lê um QR feito pela biblioteca do painel e é servido como JavaScript.
- Suíte: **899 testes, todos passando** (eram 885; 14 novos em `test/leitor-qr.test.js`).

### Ajustes da revisão (06/12)

A revisão independente deu "pronto para juntar" e pediu estes ajustes, todos feitos:

1. **A página some:** `visibilitychange` (com a página escondida) e `pagehide` fecham o leitor e desligam a câmera; os escutadores saem ao fechar.
2. **Voltar do Android** fecha a janela em vez de sair do cardápio: o leitor põe uma entrada no histórico (`pushState`, como a janela de avaliar) e a tira ao fechar pelo ✕, pelo Esc ou ao ler. O `?m=` da mesa volta ao endereço depois que o leitor fecha, e `esquecerMesa`/`usarMesa` preservam o `history.state`.
3. **Só o QR de outra loja (ou de mesa desconhecida) fica recusado.** Erro de conexão mostra a mensagem e o mesmo QR é conferido de novo depois de 2 segundos.
4. **`http:` do mesmo host** aceito com a página em `https` (o QR impresso usa `req.protocol://host`); o texto acima foi corrigido.
5. **jsQR só depois da câmera:** com a câmera negada, nada é baixado.
6. **Sem texto embaixo do botão.**
7. **`Fomito.usarMesa` valida o código** (`/^[a-z0-9]{4,12}$/`, o mesmo do servidor): fora do padrão, devolve `false` e nada muda.

Testes novos em `test/leitor-qr.test.js`: o voltar do Android, `visibilitychange` e `pagehide`, o erro de conexão que confere de novo, o jsQR que só é baixado com a câmera aberta, o `http:` do mesmo host (e não o de outra porta ou outro host, nem `https` a partir de `http`), a validação em `usarMesa` e o código fora do padrão em `usarMesaDoQR`.
- Suíte: **903 testes, todos passando** (eram 899; 4 novos em `test/leitor-qr.test.js`, que agora tem 18).

## Design · lote 1: textos, termos e ícones (07/12)

Base: a auditoria de design de 07/12 (tabelas A e B, itens 1 a 3 da proposta) e as decisões do dono na seção 26 do `PLANO-CAIXA-E-CONFIGURACOES.md`. Só aparência e texto: nenhuma regra, rota ou dado mudou. Branch `design`, criada da `qualidade`.

**Fora deste trabalho (redesenho aprovado, feito em outra branch):** a Visão geral (`renderDashboard`, `cardSaldosCaixas`, `renderGrafico` e o CSS deles) e `relatorios.js` (ícones das abas, seletor de período e Exportar). Por isso continuam como estavam: "Sempre disponível" e "Saldo atual" no card de saldos da Visão geral, a divisão "Mesas" da Frente de caixa, o ícone `alvo` × `moeda` do Ticket médio nos Relatórios e os KPIs da Visão geral.

### O que mudou

**Termos (um nome para cada ação)**
- Desistir de uma janela é sempre **Cancelar**: `Fomito.confirmar` (`utils.js`), cancelar pedido, cancelar rodada e comanda (`comandas.js` compartilhado), personalizar item, trocar e liberar palavra-chave (garçom e cliente), tirar acréscimo e reenviar venda (Frente), escolher a ação de pagamento (`painel.js`, que dizia "Fechar"). O "Desistir" da edição do pedido virou **Cancelar** (`pedido.js`).
- Cancelar pedido é **Cancelar pedido**: o botão do detalhe do pedido (`pedido.js`, antes "Cancelar") e o da rodada da mesa (`comandas.js` do painel); na janela, "Cancelar este pedido" e "Cancelar a comanda" viraram **Cancelar pedido** e **Cancelar comanda**. O link do garçom "Cancelar a comanda (aberta por engano)" virou **Cancelar comanda**, com o "aberta por engano" no `title`.
- Apagar cadastro é **Excluir**: adicional do cardápio (aviso "Adicional excluído"), acesso da Equipe ("Excluir acesso", antes "Remover acesso").
- Tirar de uma lista é **Remover**: item da conta da mesa no garçom ("Remover da conta", "Quantidade a remover", "Remover o item"), acréscimo da retirada na Frente ("Remover", "Remover do pedido"). Os tamanhos, ingredientes e imagens da vitrine já usavam "Remover".
- WhatsApp é **Enviar no WhatsApp**: Avaliações (antes "Enviar mensagem"), Clientes › Reativar ("Enviar no WhatsApp (3)"), senha do cliente novo (antes "Enviar pelo meu WhatsApp") e a ficha do cliente (antes só "WhatsApp"). Convênios já usava.
- Canal **Mesa** em todo lugar: o selo do pedido (`TIPOS_PEDIDO.local`), o filtro de Pedidos (antes "Comer no local"), Caixas › Fechamento do dia (filtro e linha, antes "Mesas") e o cardápio do cliente (antes "Comer no local").
- Pedido finalizado **Concluído**; **Entregue** só na entrega com motoboy: `Fomito.pedidos.STATUS.concluido` passou a "Concluído" e há `Fomito.pedidos.nomeStatus(status, modo)`; `tagStatus(status, modo)` (`painel.js`) mostra "Entregue" só com `modo === "entrega"` (detalhe do pedido e Fechamento do dia). No cliente, a retirada concluída diz "Concluído" (antes "Retirado").
- "Sempre aberto" no aviso de Caixas para receber (`caixas-receber.js`, garçom e motoboy): a etiqueta diz **Sempre aberto** (antes "Aberto" com a frase "Permanece sempre aberto.").
- **"(opcional)"** num formato só, em `<span class="fraco">`: Adicionais e Nota por item no cliente (antes "Opcional"), Contagem do estoque (antes etiqueta), Nº da nota, CNPJ e Nome fantasia do fornecedor (antes no `placeholder`), Repasse agora.
- **Ponto final nos avisos:** `Fomito.toast` põe o ponto quando a frase termina sem pontuação (cerca de 100 avisos montados com nomes e valores, num lugar só).
- **"Carregando…"** com reticências em todas as telas (antes 8 com "...", e também "Enviando…" e "Gerando o QR Code…").
- **Negativo sempre "− R$ 10,00"**: `Fomito.moeda` formata o negativo com o sinal de menos e um espaço que não quebra (antes "-R$ 10,00"). As telas que montavam o sinal à mão passaram a usar a mesma função (Frente › resumo, ajuste de valor, item tirado da mesa). O cupom impresso de convênio continua com "-" (42 colunas, sem caracteres novos).
- "1 produtos" virou **1 produto** (Categorias). A descrição do produto mostra "Descrição" e o contador **95/200** separado, à direita.

**Frases explicativas que sobraram foram para o `title`/`aria-label`**
- Painel: Categorias (ordem das abas, ícone sugerido, "em seguida cadastre os produtos"), Adicionais (consumo de estoque), Vitrine (o parágrafo foi para o cartão "Adicionar imagem"; o interruptor ganhou o rótulo **Mostrar**), ação de pagamento do pedido (as três descrições), KPIs de Avaliações (os subtítulos), "Abrir a mesa" (antes "Abrir a mesa (retirar item, lançar itens, fechar conta)"), e as frases "Toque em…" do editor de produto.
- Cliente: "Escolha 1…", "Toque no ingrediente…", "Use o botão +…", "A forma de recebimento…", "Seu nome aparecerá…", "Aparece no pedido…", "Opcional: receba avisos…", "Seus pedidos ficam salvos…", "Entre com o seu celular…", "Seus acompanhantes precisam dela…", "Toque nas estrelas…", "Dê sua nota…", "Seu comentário aparece…". O endereço vazio diz "Nenhum endereço salvo.".
- No computador, nada de "Toque em…": Estoque, Frente de caixa, editor do cupom e Clientes dizem "use", "clique" ou "selecione". Ficaram os textos de toque do celular que os testes de rede conferem (`rede.js`, `alertas.js`), que já escolhem "toque" ou "atualize a página" pelo tipo de tela.

**Ícones**
- Novos em `icones.js`: `adicionais` (aba Adicionais, antes `mais`, que é a ação "Novo"), `comentario` (KPI Avaliações, antes `pedidos`), `convenio` (menu Convênios, forma Convênio, avisos de convênio e convênio do cliente, antes `conta`, que agora é só a conta da mesa) e `movimentos` (menu Movimentações e "Nova movimentação", antes `moeda`, que agora é só valor e pagamento).
- Ticket médio de Clientes com `alvo` (o mesmo da Visão geral). "Ativos em 30 dias" com `relogio` (antes `sobe`, o ícone de Relatórios). CPF com `usuario`. Extrato do convênio com `nota`.
- KPIs com `ic--sm` e `num`: Comandas, Avaliações e Caixas (17 KPIs).
- O "✕" do garçom que voltava para as mesas virou a seta `voltar`.
- `toast(…, "alerta")` chamava um ícone inexistente (aviso sem ícone, em verde): a tela passou a pedir "info" e `Fomito.toast` troca qualquer ícone inexistente pelo aviso laranja.

### Medidas (antes → depois)

| Medida | Antes | Depois |
|---|---|---|
| "Toque" em texto do painel | 20 | 0 |
| "Carregando..." com três pontos | 8 | 0 |
| "Opcional" fora do formato "(opcional)" | 8 | 2 (dois `title`) |
| `cancelar: "Voltar"` em janelas | 9 | 0 |
| "Comer no local" na tela | 3 | 0 |
| Botões de WhatsApp com outro nome | 4 | 0 |
| KPIs sem `ic--sm` (fora da Visão geral e dos Relatórios) | 17 | 0 |
| Ícone inexistente no aviso | 1 | 0 |

Conferência visual (106 capturas em 1280 e 390 px, as mesmas da auditoria): nenhuma tela rola para o lado e nenhum erro de JavaScript.

### Guias de operação

`GUIA-ADMINISTRADOR.md` (Remover da conta, Excluir acesso, Enviar no WhatsApp), `GUIA-ATENDENTE-CAIXA.md` (filtro Mesa, Remover, Remover da conta, Cancelar pedido, Cancelar comanda) e `GUIA-GARCOM.md` (Cancelar comanda).

### Testes

- `test/permissoes-lote6b.test.js` e `test/seguranca-final.test.js`: o aviso (`Fomito.toast`) agora termina com ponto final. Os dois continuam conferindo o que protegem: a mensagem entra como texto (`append`), nunca no `innerHTML`, e o `<img onerror>` do teste não vira HTML.
- Suíte inteira: **885 testes, todos passando** (`ℹ tests 885 · pass 885 · fail 0`).

## Design · lote 2: componentes iguais (07/12)

Base: a auditoria de design de 07/12 e as decisões do dono (seção 26 do `PLANO-CAIXA-E-CONFIGURACOES.md`). Só aparência e código de estilo: nenhuma regra, rota ou dado mudou. Visão geral e `relatorios.js` continuam fora (redesenho em outra branch).

### O que mudou

**Componentes novos em um lugar só** (`base.css`, seção "Componentes compartilhados", e `utils.js`)
- **Chip de filtro** (`.filtros-forma` / `.chip-forma`): o filtro padrão, roxo cheio quando escolhido, 32 px de altura, contador em `.chip-forma__n` e ponto de cor em `.chip-forma__ponto` (a cor vem em `--cor`). `.filtros-forma--rolar` rola de lado numa linha só. O CSS saiu de `painel.css` para `base.css` (o garçom também usa).
- **Campo de valor** (`.campo-moeda`, `Fomito.campoMoeda(input)`): o "R$" dentro do campo. Passou de `painel.css` para `base.css`.
- **Ação destrutiva sem fundo** (`.btn--perigo-texto`) e `.texto-perigo` para texto de erro: passaram para `base.css`.
- **Vazio e carregando** (`Fomito.vazio(texto, { icone, titulo, acao, classe })`, `Fomito.carregando(texto)`, `.estado-vazio`, `--pagina`, `--compacto`, `.estado-carregando` com `role="status"`).
- **Menu Exportar** (`Fomito.menuExportar(itens)`, `.menu-exportar`): fecha ao clicar fora ou ao escolher.
- **Topo dos apps** (`.topo-app`): o mesmo do garçom e do motoboy.
- `Fomito.dialogo`: o campo `tipo: "moeda"` mostra o "R$" dentro; `tipo: "numero"` é o número sem "R$" (Número de pessoas, desconto em R$ ou %); `cancelar: ""` tira o botão de baixo (o ✕ continua no topo).

**Onde entrou**
- **Filtros em chips:** Clientes (antes pílulas `seg-pilula`), Avaliações (antes pílulas de 38 px e "Todas" com `#4B2B8F` fixo; agora "Todas" sem ponto, na cor da marca), Cardápio › Produtos (antes o segmentado cinza; "Ficha incompleta" com ponto amarelo), garçom › Mesas, Estoque (itens e período do relatório), Caixas › Fechamento do dia, Lançar pedido (categorias, rolando de lado). O segmentado cinza ficou só para trocar de modo: Manual/Automático (Estoque), R$/% (Frente) e Entrega/Retirada/Mesa (Lançar pedido).
- **Um controle de ordem (▲ posição ▼):** Produtos, Categorias (antes só ▲▼; agora também a posição, `moverCategoria` em `cardapio.js`, que com o passo 1 faz a mesma troca de antes) e Vitrine (antes ◀ posição ▶). Função única `controleOrdem` em `cardapio.js`. No celular, editar e excluir da categoria ficam do tamanho das setas (44 px).
- **R$ dentro do campo:** pagamento do pedido (valor pago e valor recebido), garçom (valor nesta forma e valor recebido), motoboy (valor recebido), ajuste de valor ("Valor que o cliente vai pagar") e o diálogo (Valor adicional, Preço na venda rápida). "Valor adicional (R$)" virou **Valor adicional**. "Para pagamento parcial, reduza o valor." foi para o `title` do rótulo.
- **`btn--perigo-texto` no lugar dos `style` vermelhos:** Cancelar pedido (detalhe e rodada da mesa), Desfazer venda, Excluir produto, Excluir item e fornecedor do estoque, Remover logo; o motivo do cancelamento na ficha do cliente usa `.texto-perigo` e as mensagens de WhatsApp do pedido usam `.texto-verde` (antes `#15803D` fixo).
- **Confirmar recebimento igual no garçom e no motoboy:** botão principal roxo, do mesmo tamanho (o motoboy era verde com 50 px de altura fixa).
- **Sem "Fechar" duplicado:** prévia do cupom (só "Imprimir" ou "Imprimir novamente"; fecha no ✕ ou fora), palavra-chave da mesa no garçom (só "Pronto"). A escolha da ação de pagamento já dizia "Cancelar" (lote 1).
- **Exportar igual:** Movimentações e Fechamentos usam o mesmo menu (Fechamentos: **Exportar › Planilha (CSV)**, antes o botão "CSV").
- **Vazio e carregando:** 11 avisos de "Carregando…" soltos e 9 estilos de vazio (`.vazio` do cliente, `.vazio-moto`, `.fech-vazio`, `.frente-vazio`, `.vazio-estoque`, `.vazio-sumidos`, `.avisos-vazio`, `.vazio__icone` do garçom e o `.vazio` de Avaliações) viraram o componente. Ficaram de fora a coluna vazia do quadro de Pedidos (`.vazio-coluna`, uma linha) e os de Relatórios (`.rel-vazio`, fora do escopo).
- **Topo do garçom igual ao do motoboy:** faixa roxa com o símbolo da marca, "Comandas", nome · perfil e os botões claros (Voltar ao painel, **Minha conta** com o ícone de pessoa no lugar das iniciais, Sair).
- **Botão desligado com uma cor só no cardápio do cliente:** o botão principal desligado fica sólido (roxo claro) em todas as telas do cliente, como já era o de avaliar (antes, os outros ficavam transparentes).
- **Ficha do cliente:** "Editar" do convênio com ícone; "Novo endereço" e "Ativar convênio" com contorno (antes roxo claro).
- **Avaliações:** a busca diz "Buscar avaliação" (o que ela procura foi para o `title`), sem ficar cortada.

### Mesa pronta para pagar: a escolha

Antes havia dois nomes e duas cores para a mesma situação: "Conta" laranja (Comandas e garçom), "Pediu a conta" laranja (Pedidos e Frente de caixa) e "Aguardando pagamento" azul (coluna de Pedidos). Ficou **"Pediu a conta", em azul**, em Pedidos, Comandas, Frente de caixa e garçom (etiqueta `tag--azul`, borda azul no cartão da mesa e na mini-mesa, `.pedido__situacao--conta` azul). Motivos:
- "Pediu a conta" diz o que aconteceu e o que fazer (fechar a conta); "Conta" sozinho não diz.
- O azul já era a cor de "Aguardando pagamento", a coluna onde a mesa fica; no guia, azul = mesa servida / aguardando pagamento.
- O laranja fica para novidade (novo pedido, aviso), sem disputar com a mesa.
O filtro do garçom continua "Pediram a conta".

### Medidas (antes → depois)

| Medida | Antes | Depois |
|---|---|---|
| Botões com `style` vermelho | 8 | 0 |
| Segmentado cinza usado como filtro | 7 lugares | 0 (ficou nos 3 seletores de modo) |
| Pílulas `seg-pilula` | 2 telas | 0 |
| Estilos de vazio no CSS | 9 | 1 (`.estado-vazio`) + a coluna do quadro |
| "Carregando…" sem o componente (fora de Relatórios) | 11 | 0 |
| Controles de ordem diferentes | 3 (▲▼, ▲ posição ▼, ◀ posição ▶) | 1 |
| Campos de valor sem o "R$" dentro | 8 | 0 |
| Menus Exportar diferentes (Movimentações, Fechamentos) | 2 | 1 |
| Nomes/cores da mesa pronta para pagar | 3 nomes, 2 cores | 1 nome, 1 cor |
| Cor do confirmar recebimento (garçom × motoboy) | roxo × verde | roxo |
| Altura dos chips de Avaliações | 38 px | 32 px |

Conferência visual (1280, 1366 e 390 px): Pedidos, Comandas, comanda da mesa, Cardápio (Produtos, ordem, Categorias, Vitrine), Avaliações, Clientes, Caixas, ficha do cliente, pagamento do pedido, garçom e motoboy. Nenhuma página rola para o lado e nenhum erro de JavaScript. No celular, os chips de Cardápio, Avaliações, Clientes e garçom rolam de lado numa linha (como os filtros antes).

### Guias de operação

`GUIA-GARCOM.md` (Minha conta no lugar das iniciais; "Pediu a conta" em azul) e `GUIA-ADMINISTRADOR.md` (ordem de Categorias e Vitrine com a posição).

### Testes

- Nenhum teste conferia os textos ou classes mudados.
- O banco de teste estava com a taxa de serviço ligada (deixada por uma execução interrompida antes deste lote): 61 testes do servidor falhavam por isso, sem relação com as telas. O banco de teste foi recriado limpo.
- Suíte inteira: **885 testes, todos passando** (`ℹ tests 885 · pass 885 · fail 0`).

## Design · menu lateral recolhível (07/12)

Pedido extra do dono (seção 26 do `PLANO-CAIXA-E-CONFIGURACOES.md`). Só aparência: as páginas, as permissões e o menu do celular não mudaram.

### O que mudou
- **Botão "Recolher menu"** no pé do menu do painel (`index.html`, `#recolherMenu`, `aria-controls="menuLateral"`, `aria-expanded`). Recolhido, o menu fica com 72 px, só com os ícones, e o botão vira **Expandir menu** (a seta gira).
- **Menu estreito** (`painel.css`, bloco "Menu recolhido", só em telas acima de 1024 px): o nome de cada item fica num `<span class="menu__texto">`, escondido só da tela (o leitor de tela continua lendo) e copiado para o `title` (o nome aparece ao parar o mouse); os títulos de grupo viram linhas separadoras; o item ativo mantém o destaque; o número de pedidos novos e o ponto do estoque ficam por cima do ícone; a marca mostra só o símbolo.
- **Lembrado por usuário neste computador** (`painel.js`, `recolherMenu` e `chaveMenuRecolhido`: `localStorage` `fomito.menuRecolhido.<usuário>`, cada acesso em `try/catch`; sem armazenamento, o menu abre aberto e o botão continua funcionando).
- **Celular e telas até 1024 px:** nada muda (a gaveta ☰); o botão não aparece.

### Conferência
- 1280 e 1366 px, aberto e recolhido (Pedidos, Cardápio, Caixas): nenhuma rolagem para o lado; recolhido, o menu mede 72 px e o conteúdo ganha 168 px.
- Teclado: Tab chega ao botão e Enter recolhe; o `aria-expanded` passa a "false"; recarregando a página, continua recolhido; expandir apaga a escolha guardada.
- 390 px: o botão não aparece.

### Guias de operação
`GUIA-ADMINISTRADOR.md` (Menu lateral estreito, em "Trocar a própria senha").

### Testes
- Novo `test/telas-design.test.js` (3 testes, lidos no código, sem navegador): o botão com `aria-controls`/`aria-expanded` no rodapé do menu e o nome de todo item num span; o CSS só acima de 1024 px, com o botão escondido no celular, grupos como separadores e os avisos à vista; a escolha por usuário em `localStorage` com `try/catch`, rodando a função num DOM mínimo (recolher, expandir e armazenamento bloqueado).
- Testes de tela e `linguagem`: 79 testes, todos passando. A suíte inteira roda no fim do lote 3.

## Design · lote 3: Cardápio e comanda do painel (07/12)

Só aparência e texto (a Visão geral continua fora). A única função nova é **editar um adicional**, pedida no lote ("Adicionais como tabela com editar e excluir"): a mesma janela do "Novo adicional", com o nome e o valor de agora; o código do adicional não muda, então os produtos que já o oferecem continuam com ele.

### O que mudou
- **Produtos › barra do topo** (`cardapio.js`, `abaProdutos`): busca à esquerda e **Novo produto** à direita, no topo (como em Clientes); os chips das categorias logo abaixo.
- **"Mais pedido" sem quebrar o nome:** o nome fica inteiro e as etiquetas (Mais pedido, Somente na loja, Venda direta) descem para a linha de baixo quando não cabem (`.produto-nome`, `painel.css`). Antes "Chapa Burguer #3 by China" quebrava em 3 linhas ao lado da etiqueta.
- **"Vai para a cozinha · Lanches" alinhado:** o texto à esquerda e "Marcar todos"/"Desmarcar todos" à direita, numa linha (`.painel-card--linha`). Antes o cartão herdava a coluna do `painel-card` e ficava centralizado.
- **Produtos no celular em cartões** (modelo de Caixas): `tabela--produtos` com `data-rotulo` em cada coluna; no celular, cada produto vira um cartão com o nome e a foto em cima, Categoria, Ingredientes/Ficha, Adicionais, Preço e Disponível com o nome da coluna em cima do valor, o lápis no canto e a Ordem embaixo.
- **Editor de produto limpo:** as 12 frases de ajuda embaixo dos títulos (Fotos, Tamanhos, Ingredientes/Ficha técnica, Adicionais, Item incluso, Prévia, os três interruptores da Disponibilidade, "Somente na loja" e as opções do item incluso) foram para o `title` do título ou do rótulo. Ficaram na tela só os avisos de situação (ex.: "Cada tamanho tem preço próprio", ficha incompleta).
- **Adicionais em tabela:** uma tabela por categoria (Adicional · Valor · ações), com **editar** (lápis, `data-editar-adicional`), o vínculo com o estoque (quando ligado) e **excluir** (lixeira vermelha). Categoria sem adicional mostra o vazio padrão.
- **Comanda da mesa no painel:** a janela mostra "Mesa 03" uma vez (a comanda embutida do garçom não repete "Comanda / Mesa 03", `garcom.css` `body.embutido`); no celular a barra do título acompanha o recuo da janela (antes passava 6 px da tela).
- Classe `.so-leitor` (texto só para leitor de tela), usada no cabeçalho "Ações" da tabela de adicionais.

### Medidas (antes → depois)

| Medida | Antes | Depois |
|---|---|---|
| Produtos em 390 px | tabela de 837 px rolando dentro do cartão | cartões, sem rolagem interna |
| Nome com "Mais pedido" em 1280 px | quebrado em até 3 linhas | inteiro (a etiqueta vai para baixo) |
| Comanda da mesa em 390 px | passava 6 px (396 > 390) | 390 |
| "Mesa 03" na janela da comanda | 2 vezes | 1 |
| Frases de ajuda à vista no editor de produto | 12 | 0 (no `title`) |
| Ações por adicional | excluir | editar e excluir |

Conferência visual em 1280, 1366 e 390 px (Produtos, ordem, editor, Categorias, Adicionais, Vitrine, Comandas e comanda da mesa): nenhuma página rola para o lado e nenhum erro de JavaScript. Editar adicional conferido no navegador: a janela abre com "Ovo" e "4,50" (com o R$ dentro do campo) e grava "Ovo caipira" por R$ 6,50 com o mesmo código.

### Guias de operação
`GUIA-ADMINISTRADOR.md` (Produtos: Novo produto no topo, cartões no celular, explicações no título; Adicionais: tabela com lápis e lixeira).

### Testes
- Nenhum teste conferia os textos, classes ou a tabela mudados.
- Suíte inteira: **888 testes, todos passando** (`ℹ tests 888 · pass 888 · fail 0`; os 3 a mais são os do menu recolhível).

## Design · lote 4: cores, tamanhos e o guia (07/12)

Só código de estilo: nenhuma regra, rota ou dado mudou. Visão geral e Relatórios (o CSS `.grafico`, `.barra-cat`, `.divisao-canal`, `.ranking`, `.ult-cliente`, `.variacao`, `.rel-*`, e `relatorios.js`) ficaram de fora, com o outro agente.

### O que mudou
- **Guia novo:** [`docs/qualidade/GUIA-DESIGN.md`](GUIA-DESIGN.md) (uma página: cores por sentido, escala de fontes, raios, utilitárias, componentes, ícones, termos e a conferência antes de publicar), citado no `README.md`.
- **Tokens novos** (`tokens.css`): `--verde-azulado` (+ `-claro`, `-borda`; Pix e mesa nos caixas e movimentações, antes `#0F766E` fixo em 5 lugares), `--estrela` (antes `#F5A524` em 12 lugares), `--whatsapp`, `--amarelo` (ponto de atenção) e as bordas dos avisos por sentido (`--verde-borda`, `--vermelho-borda`, `--amarelo-borda`, `--laranja-borda`, `--creme-borda`) e `--creme-texto`.
- **Cores escritas à mão viraram tokens, um tom por sentido** (`base.css`, `painel.css`, `cliente.css`, `garcom.css`, `motoboy.css`): 90 cores e 18 `rgba` trocados; os vários tons de cada sentido (ex.: verde `#16A34A`/`#15803D`/`#18794E`; borda creme `#F6E3CA`/`#EBD3B3`; atenção `#B45309`/`#8A6100`) ficaram num só. Nos scripts: pontos de cor de Avaliações e de Clientes (`avaliacoes.js`, `clientes.js`), o quadro de avisos (`alertas.js`) e a faixa de conexão (`api.js`, com a cor antiga como reserva, porque a faixa aparece até sem o CSS).
- **Fallbacks errados corrigidos:** 80 `var(--x, …)` com o token existente perderam a reserva (ex.: `var(--amarelo-escuro, #8A6100)`, que nem era o tom do token); 3 variáveis que não existiam viraram a certa (`--fundo-suave` → `--superficie-2`, `--raio` → `--raio-md`).
- **Cardápio do cliente seguindo a marca:** o creme dos avisos (troco, convite para avaliar) sai da cor de destaque da marca (`color-mix` com `--laranja`), o degradê da vitrine usa `--roxo-escuro` e a etapa feita do checkout (linha e círculo) usa a cor da marca (antes verde).
- **"Todas" de Avaliações** na cor da marca (`chip-forma`, desde o lote 2; o `#4B2B8F` fixo saiu).
- **Escala de fontes 11/12/13/14/15/18/22/28:** 156 tamanhos trocados pelo vizinho da escala (ex.: 11,5 → 12; 12,5 → 13; 13,5 → 14; 16 → 15; 17, 19 e 20 → 18; 24 → 22; 26 e 30 → 28). Ficaram o 16 dos campos no celular (o celular não aproxima a tela ao tocar), o 38 da nota grande do cliente e o 40 do Portal.
- **Raios pelos tokens:** 70 raios fixos (6 a 28 px e 99/999 px) viraram `--raio-sm/md/lg/xl/pill`; ficaram os detalhes de 2 a 4 px e os círculos (50%).
- **Classes utilitárias** (`base.css`, no fim): `gap-0/2/4/6/8/10/12/16`, `flex-1`, `flex-none`, `min-0`, `quebra`, `sem-quebra`, `centro`, `a-direita`, `alinha-centro/topo/fim`, `largura-total`, `margem-0` (com `!important`, porque fazem o papel do `style`). 348 declarações em 209 `style=""` dos scripts das telas viraram classe.

### Ficaram de propósito
O branco do texto sobre cor (`#fff`), a tinta do cupom impresso e o editor do cupom, os balões que imitam o WhatsApp, as cores de cada perfil da Equipe, as cores da marca que o dono escolhe (sugestões e prévia em Configurações › Marca), a tela de erro do `api.js` (aparece antes do CSS) e o que é da Visão geral e dos Relatórios.

### Medidas (antes → depois)

| Medida | Antes | Depois |
|---|---|---|
| Cores fixas em CSS/JS das telas (fora tokens, ilustrações e Relatórios), sem contar `#fff`/`#000` | 246 | 72 (as de propósito, acima) |
| `painel.css` / `cliente.css` / `base.css` / `garcom.css` / `motoboy.css` (todas as cores fixas) | 136 / 45 / 53 / 25 / 10 | 69 / 23 / 20 / 1 / 4 |
| Fallbacks `var(--x, …)` de token existente ou de variável inexistente | 83 | 0 (ficaram só os de variável local, como `--cor` e `--largura`, e o `.grafico` da Visão geral) |
| Tamanhos de fonte diferentes (fora Visão geral e Relatórios) | 26 | 11 (a escala de 8 + 16, 38 e 40) |
| Raios fixos de 6 px para cima | 70 | 0 |
| `style=""` em todas as telas | 376 | 166 |

### Conferência visual antes/depois
- 106 capturas em 1280 e 390 px antes e depois do lote (as mesmas telas da auditoria): nenhuma página rola para o lado, nenhum erro de JavaScript, nenhum item novo fora da tela. As tabelas que já rolavam dentro do cartão no celular mudaram poucos pixels de largura (ex.: Comandas 471 → 484 px), pela fonte do cabeçalho (11,5 → 12).
- As classes utilitárias foram conferidas à parte: os estilos calculados de todos os elementos visíveis em 50 telas (painel, garçom, motoboy e cliente, em 1280 e 390 px) ficaram **idênticos** antes e depois da troca dos `style=""`.

### Guias de operação
Nenhum nome de botão ou caminho mudou neste lote. O guia novo de design fica em `docs/qualidade/GUIA-DESIGN.md`.

### Testes
- `test/convenio-credito.test.js`: o valor "Já usado em compras" passou de `style="white-space:nowrap"` para a classe `sem-quebra`; o teste continua conferindo a linha e o valor "− R$ 15,00" no extrato.
- Suíte inteira: **888 testes, todos passando** (`ℹ tests 888 · pass 888 · fail 0`).

## Design · correções da revisão independente (07/12)

A revisão deu "pronto para juntar" com ressalvas. Valores dos campos de R$, ordem gravada, filtros e Exportar já tinham sido conferidos no navegador como idênticos à base.

### O que mudou
1. **Posição de Categorias e Vitrine pelo teclado** (`cardapio.js`): o seletor de posição segue a mesma regra de Produtos (`aplicarPosicao` e o `data-teclado`, agora para `[data-posicao-produto], [data-posicao-categoria], [data-posicao-slide]`). Com a caixa nativa do Windows, as setas só mudam o valor; Enter confirma, Esc desfaz e sair do campo com o valor mudado aplica. `moverCategoria` e `moverSlide` passam por `gravarOrdemLista`: uma gravação por vez (a mesma trava `salvandoOrdem` de Produtos), a tela volta ao que está salvo se a gravação falhar, o foco volta ao seletor (ou à seta) do item na posição nova e o leitor de tela recebe o aviso. Todo seletor de posição tem `data-atual` (`controleOrdem`).
2. **`Fomito.moeda`** (`utils.js`): o sinal segue o valor arredondado (`Math.round(Math.abs(v) * 100) > 0`): −0,004 sai "R$ 0,00" e −0,005 sai "− R$ 0,01". O espaço depois do "−" é ` ` (escrito como escape).
3. **Tirar ingrediente no cardápio do cliente** (`cliente.css`): os ingredientes que podem ser tirados mostram um "×" depois do nome; o tirado fica riscado com um "+" para pôr de volta (antes, nada mostrava que o chip era tocável).
4. **Avisos curtos de volta à tela** (`cliente.js`): na avaliação, "Aparece no cardápio só com o primeiro nome e a inicial do sobrenome." embaixo do comentário (ligado ao campo por `aria-describedby`); na comanda da mesa, "Seus acompanhantes precisam dela para pedir nesta comanda." embaixo da palavra-chave ("Somente o garçom pode alterá-la." ficou no `title`). São avisos sobre dado público e sobre a mesa, não instruções.
5. **Contraste dos pontos amarelos:** "Neutras" (Avaliações) e "Em risco" (Clientes) usam `--amarelo-escuro` (#A16207, 4,9:1 sobre branco).
6. **"Número de pessoas"** (Refazer a divisão, `caixa.js`): `tipo: "inteiro"` novo no `Fomito.dialogo`, com `inputmode="numeric"`.

### Conferência no navegador
- Categorias e Vitrine, com a caixa do sistema: duas setas abrem a lista e não gravam; Esc fecha sem mudar; Enter grava uma vez (1 `PUT /cardapio`) e o foco fica no seletor do item. Com o comportamento da caixa nativa do Windows simulado ("change" a cada seta): 0 gravações nas setas, Esc volta ao valor salvo, Enter grava uma vez e o foco vai para o seletor na posição nova. A seta ▼ grava uma vez e o foco fica na mesma seta, na posição nova.
- Produto no cliente (390 px): o "×" aparece em cada ingrediente que pode ser tirado; nenhuma rolagem para o lado.

### Junção com `painel-dados`
Este trabalho apagou o CSS `.fin-exportar__menu`, que os Relatórios da outra branch usam. A junção troca os Relatórios para `Fomito.menuExportar` (fica com o coordenador).

### Testes
- Relevantes (`linguagem`, `cardapio-ordem`, `telas-design`, `telas-final`): 17 testes, todos passando.
- Suíte inteira: **888 testes, todos passando** (`ℹ tests 888 · pass 888 · fail 0`).

### Visão geral e Relatórios no padrão do guia de design (07/12)

Depois da junção da `qualidade` (com a padronização de design) nesta branch:

- **Exportar dos Relatórios:**
  - **O que quebrou:** a padronização tirou o CSS do menu antigo (`.fin-exportar__menu`) e o fechamento ao clicar fora, e o menu aparecia como links soltos.
  - **A correção:** agora é o componente comum `Fomito.menuExportar` (o mesmo de Movimentações e Fechamentos). Ganhou um item `{ titulo }` (`.menu-exportar__titulo`, em `base.css`) para separar os relatórios da aba (ex.: "Vendas" e "Descontos e acréscimos", cada um com CSV e PDF).
  - **Conferido no Chromium** em 1280 (com o menu lateral aberto e recolhido), 1366 (recolhido) e 390 px: o menu abre sobreposto, dentro da tela, e fecha ao clicar fora. No celular, ele abre para a direita.
- **Guia de design:**
  - **Vazio e carregando:** `Fomito.vazio` (compacto) e `Fomito.carregando` no lugar dos textos soltos.
  - **Classes no lugar de `style=""`:** `gap-2`, `gap-10` e `rl-titulo-sub`. A linha-guia dos gráficos é escondida por atributo, sem `style`.
  - **Fontes na escala 11/12/13/14/15/18/22/28:** `.variacao`, a dica do gráfico, os números de `.rel-kpi`, a legenda, o "dia da semana" do fluxo e o título de grupo.
  - **CSS sem uso removido:** `.vg-vazio` e `.rl-exportar__nome`.
  - **Negativo:** sai do `Fomito.moeda` ("−" e espaço que não quebra), também na linha do desconto devolvido e nas taxas de Entradas por forma.
- **Medidas** (Chromium sem janela, dados de exemplo): Visão geral e Relatórios (Vendas, Caixa › Por categoria e Equipe) sem rolar para o lado e sem texto cortado. Larguras: 390 px, 1280 px com o menu lateral aberto e recolhido, e 1366 px recolhido.
- **Teste:** `telas-visao-relatorios.test.js` usa os componentes de verdade (`menuExportar`, `vazio`, `carregando`) e confere o menu comum com o título por relatório.
- Suíte: **958 testes, todos passando** (com o que veio da junção).

## Perfil pronto "Cozinha" e "Ver valores dos pedidos" (07/12)

Decisão do dono (PLANO, seção 26): perfil pronto **Cozinha** com só **Pedidos** (Iniciar e Marcar pronto) e **Comandas** (ver as rodadas da mesa), **sem valores** (só os itens, as observações e o tempo), sem caixa, clientes ou desconto. Branch `cozinha`, criada da `qualidade`.

### O que mudou
1. **Chave nova `pedidos.valores`, "Ver valores dos pedidos (preços, total e pagamento)"** (`public/compartilhado/js/permissoes.js`, grupo Pedidos e pagamentos). Não havia chave para isso ("Ver saldos" é dos caixas, não dos pedidos).
   - Fica no padrão do atendente (`ATENDENTE_PADRAO`) e nos perfis prontos Gerente e Caixa. O administrador sempre vê; garçom e motoboy ficam fora dos perfis e veem como sempre.
   - Quem tem a **Frente de caixa** vê os valores mesmo sem a chave: é onde se recebe, e ela usa os pedidos e as mesas com os valores. A regra é uma só, na tela (`Fomito.veValores` / `veValoresNaSessao`) e no servidor (`veValores`, `src/permissoes.js`).
2. **Perfil Cozinha** (`src/permissoes.js`, `preparar`): marco novo `permissoes_v3_perfil_cozinha`, com o mesmo `LOCK TABLE caixa_marcos IN EXCLUSIVE MODE` dos outros marcos (duas subidas juntas: só uma faz). Na mesma transação:
   - todo perfil que já existe ganha `pedidos.valores` no fim da lista (só acrescenta; nome, outras chaves, limite e as pessoas ficam como estão). Para quem já usa, nada muda;
   - nasce o **Cozinha** (`tela.pedidos`, `tela.comandas`, sem limite de desconto, ninguém ligado). Se a loja já tem um perfil "Cozinha", fica o dela. O dono ajusta ou apaga em Equipe › Perfis; apagado não volta.
3. **Servidor sem valores** (lista do que pode ir, não do que sai: campo novo com valor não vaza por esquecimento):
   - `/estado`: pedidos com número, situação, tipo, cliente (o nome), horas, motoboy, quem editou ou cancelou e os itens com o preço vazio (5ª posição `null`); comandas com a mesa, o nome, as horas, "pediu a conta" e as rodadas (itens sem preço, situação, horas e quem lançou). Saem total, preço, taxa, forma de pagamento, troco, pagamentos, desconto, serviço, palavra-chave, celular e endereço. Os dois vêm com `semValores: true`.
   - Sem o caixa do dia (`caixa.novo` e `caixa.receber` vazios; do turno, só se está aberto e de que dia) e sem os clientes.
   - As respostas de **Iniciar/Marcar pronto** (`POST /pedidos/:num/avancar`), da rodada (`POST /comandas/:mesa/rodadas/:i`) e dos cancelamentos passam pelo mesmo filtro (`tirarValores`, passo da rota depois da guarda, como o `tirarSaldos`).
   - **403** ("Seu acesso não mostra os valores dos pedidos. Chame quem recebe no caixa.") em: confirmar a retirada (recebe; conferido no serviço `avancarPedido`), registrar pagamento, desconto, editar pedido, devolução, Lançar pedido, buscar e salvar cliente pela tela Pedidos, lançar itens na mesa, mandar a mesa para o caixa, fechar a conta, serviço da mesa, tirar item, trocar e liberar a palavra-chave e os nomes do convênio. Cancelar pedido e mesa já pedem "Cancelar pedidos e mesas", que o Cozinha não tem.
   - As guardas das rotas (o primeiro passo) não mudaram: o teste do mapa de rotas continua igual, e a matriz de equivalência passa (o atendente de antes tem a chave).
4. **Telas sem valores** (`painel.js`, `pedido.js`, `comandas.js` do painel, `alertas.js`, `pedidos.js`, `comandas.js` e `utils.js` compartilhados):
   - **Pedidos:** o cartão mostra os itens, as observações e o tempo e, no lugar do preço, quantos itens o pedido tem; sem forma de pagamento, troco, botão Pagamento, "Confirmar retirada", Lançar pedido e o filtro de Pagamento. O detalhe fica sem os preços, o total, o bloco Pagamento e "Editar pedido".
   - **Comandas:** o cartão da rodada e o da mesa aguardando pagamento sem a conta, o serviço e "Fechar conta"; a página Comandas sem "Em aberto no salão" (fica "Fechadas hoje" em quantidade) e sem as colunas Pagamento e Total; a mesa abre uma ficha só para ver os pedidos (itens, observações, hora, situação, **Iniciar**, **Marcar pronto** e **Imprimir**), no lugar do app do garçom embutido. O detalhe da comanda fechada fica sem a conta e os pagamentos. O aviso "Mesa solicitou a conta" é de quem recebe.
   - **Notinha:** sai com os itens e as observações, sem preço, taxa, total, pagamento ou troco.
   - `Fomito.pedidos.total` e `aCobrar` não somam pelo cardápio de agora um pedido `semValores`.
5. **Equipe › Perfis:** o resumo diz "sem valores" (ex.: "2 telas · sem valores") quando o perfil tem Pedidos ou Comandas sem "Ver valores dos pedidos" e sem a Frente de caixa; o detalhe (title) explica. Rótulo curto: "Ver valores dos pedidos".
6. **Guias:** `FOLHA-RAPIDA-COZINHA.md` (agora o perfil Cozinha), `GUIA-ADMINISTRADOR.md` (tabela dos perfis prontos, a permissão nova e o "Sem Ver valores dos pedidos") e `GUIA-PRIMEIRA-CONFIGURACAO.md` (os quatro perfis prontos e quem fica em cada um).

### Roteiro para o dono
1. Equipe › **Perfis**: o **Cozinha** aparece com "2 telas · sem valores". Os outros perfis continuam como estavam, com "Ver valores dos pedidos" marcado.
2. Crie um acesso de teste no perfil **Cozinha** e entre com ele: o painel abre em **Pedidos**, o menu tem só Pedidos e Comandas e nenhum R$ aparece.
3. Faça um pedido de teste: a cozinha toca **Iniciar** (a notinha sai sem valores) e **Marcar pronto**. Numa mesa, Comandas › toque na mesa › **Iniciar** e **Marcar pronto**.
4. Retirada pronta: a cozinha não vê "Confirmar retirada"; quem recebe é o caixa.
5. Volte ao seu acesso: os valores continuam em todo lugar.

### Testes
- Novo `test/perfil-cozinha.test.js` (10 testes): a chave e a regra (tela e servidor iguais, Frente de caixa vê); o filtro do pedido e da comanda; o marco (cria uma vez com duas subidas juntas, os perfis antigos ganham só a chave, a pessoa não muda, apagado não volta, "Cozinha" da loja fica); o `/estado` sem valores, sem caixa e sem clientes; Iniciar, Marcar pronto e a rodada em preparo e pronta; os 403; as telas (cartão, detalhe, rodada, mesa, página Comandas, mesa aberta) e a notinha sem valores.
- Ajustados: `permissoes-lote1` (30 chaves, padrão com 18), `permissoes-lote2` (o Caixa pronto com a chave nova), `telas-equipe` (15 ações no Gerente, "sem valores" no resumo), `respostas-dono-0712-descontos` (o passo `comValores` na rota de tirar item) e `telas-clientes-convenios` (a regra dos clientes no `/estado`).
- Ficou como estava (não pedido): na página Comandas, a cozinha ainda vê o controle "Mesas no salão" (+/−) e o bloco dos QR das mesas (são da tela Comandas, sem valores); o interruptor "Recebendo pedidos" continua com quem tem Pedidos. Se o dono quiser tirar da cozinha, é um ajuste pequeno.
- Suíte inteira: **916 testes, todos passando** (`ℹ tests 916 · pass 916 · fail 0`; a `qualidade` tinha 906).

## Cardápio: a sacola guarda o tamanho e a escolha (07/12)

Defeito antigo: a sacola do cardápio do cliente fica guardada no aparelho por 3 horas, mas, ao recarregar a página, voltava sem o tamanho e sem a escolha incluída de cada item (`restaurarSacola`, `public/cliente/cliente.js`). Um suco de 1 litro voltava sem tamanho, e a jantinha sem o espeto escolhido.

### O que mudou
1. **Cada linha volta como foi montada:** tamanho, escolha incluída, adicionais (com a quantidade), ingredientes tirados e observação (`linhaGuardada`).
2. **Linha que mudou no cardápio sai, com um aviso curto** (`linhaValida` e `conferirSacola`, com as mesmas regras do servidor em `regras.js`): tamanho que não existe mais (ou produto que passou a pedir o tamanho), escolha que saiu ou esgotou, adicional ou ingrediente que não pode mais ser escolhido, produto esgotado ou fora do cardápio. O aviso diz o nome do item ("Suco de laranja saiu da sacola porque mudou no cardápio.") ou a quantidade ("2 itens saíram da sacola porque mudaram no cardápio.").
3. **A mesma conferência quando o dono muda o cardápio com a página aberta** (`fomito:loja`). Antes, ali só saía o produto apagado.

### Roteiro para o dono
1. No cardápio do cliente, ponha na sacola um **Suco de 1 litro** e uma **jantinha** com o espeto escolhido.
2. Recarregue a página: os dois continuam na sacola, com o tamanho e o espeto.
3. No painel, tire o tamanho de 1 litro do suco (ou esgote o espeto). Volte ao cardápio e recarregue: o item sai da sacola com o aviso, e o resto fica.

### Testes
- Novo `test/sacola-cliente.test.js` (3 testes, sem navegador): guarda e restaura com tamanho, escolha, adicionais, ingredientes e observação; o tamanho removido, a escolha esgotada, o adicional e o ingrediente que mudaram, o produto fora do cardápio e a linha antiga sem tamanho saem com o aviso; guardado com defeito ou vencido começa vazio; a conferência também na mudança do cardápio com a página aberta.
- Suíte inteira: **919 testes, todos passando** (`ℹ tests 919 · pass 919 · fail 0`).

## Perfil Cozinha: correções da revisão (07/12)

A revisão independente aprovou o servidor e a sacola; o perfil Cozinha ficou "não pronto". Decisões do dono e do coordenador aplicadas:

### O que mudou
1. **Três controles saem da Cozinha** (decisão do dono): **Mesas no salão** (+/−), os **QR das mesas** e o interruptor **Recebendo pedidos**.
   - Para quem não vê valores, `POST /loja/mesas`, `POST /loja/aberta`, `GET /mesas/imprimir` e `GET /mesas/:numero/qr.svg` dão 403 (passo `comValores` depois da guarda). As telas escondem os três.
   - No `/estado`, `r.mesas` vai sem o `codigo` do QR, só com o número. Isso fecha também o caminho `/estado?tela=cliente&m=<código>`, que mostrava o total da comanda.
2. **Frente de caixa vê sempre os valores** (confirmado pelo dono). Na janela do perfil, a linha "Ver valores dos pedidos" mostra "Com a Frente de caixa, fica sempre ligado." quando a Frente está marcada.
3. **A notinha impressa sai completa** (decisão do dono), com endereço, celular, total, forma e troco, porque vai com a sacola para o motoboy.
   - Rota só de impressão `GET /pedidos/:num/impressao`, com Pedidos (`s.pedidoParaImpressao`). Ela devolve só os campos do cupom e não entra no estado da tela.
   - A tela usa a rota quando o pedido vem `semValores` (`imprimirPedido`). A prévia na tela continua sem valores.
4. **App do garçom:** quem não vê valores volta para o painel (`garcom.js`). Em `comandas.js`, `precoItem`, `totalRodada`, `total` e `totalComServico` dão 0 ou null na comanda sem valores. A rodada e os itens também levam a marca `semValores`.
5. **"Servido":** a Cozinha só faz Iniciar e Marcar pronto. Marcar a rodada como servida dá 403 sem os valores; fica com o atendente e o garçom. O botão "Servido" só existe no app do garçom, que a Cozinha não abre mais.
6. **Perfil novo:** na janela do perfil, marcar Pedidos ou Comandas num perfil que não tinha nenhuma das duas também marca "Ver valores dos pedidos" (pode ser desmarcada). O nome da chave diz o que ela libera: "Ver valores dos pedidos (preços, total e pagamento; lançar e receber)".
7. **Pequenos:**
   - um perfil da loja com o nome "cozinha" em outra grafia conta como o dela, e nenhum "Cozinha" novo nasce;
   - na sacola do cliente, `renderCarrinho()` quando o cardápio muda com a pessoa na tela da sacola.
8. **Guias:** `FOLHA-RAPIDA-COZINHA.md` (notinha completa, servir e os controles que não são da cozinha), `GUIA-ADMINISTRADOR.md` e `GUIA-PRIMEIRA-CONFIGURACAO.md` (os controles, a notinha, o aviso da Frente e o perfil novo).

### Roteiro para o dono
1. Entre com um acesso do perfil **Cozinha**:
   - o topo fica sem "Recebendo pedidos";
   - em Comandas, sem "Mesas no salão" e sem os QR das mesas;
   - nenhum R$ aparece.
2. Toque em **Iniciar** num pedido de entrega, com "imprimir ao aceitar" ligado: a notinha impressa sai com endereço, celular, total e troco, e a prévia na tela, sem valores.
3. Abra `/garcom/` com esse acesso: volta para o painel.
4. Equipe › Perfis › **Novo perfil**:
   - marque Pedidos: "Ver valores dos pedidos" vem marcado junto;
   - marque a Frente de caixa: aparece o aviso "Com a Frente de caixa, fica sempre ligado.".

### Testes
- `test/perfil-cozinha.test.js` (agora 13 testes) acrescenta:
  - as 4 rotas e "servido" com 403 (e o atendente serve);
  - `r.mesas` sem `codigo` (o atendente com o código);
  - a notinha completa por `/pedidos/:num/impressao` (403 sem Pedidos, 404 de pedido que não existe, estado continua sem valores);
  - `/garcom/` volta para o painel;
  - perfil novo com Pedidos nasce com a chave e o aviso da Frente;
  - "COZINHA" da loja;
  - os controles escondidos na página Comandas;
  - os totais da comanda sem valores.
- Ajustados:
  - `permissoes-lote2`: a rota nova na tabela do mapa de rotas, `GET /pedidos/:num/impressao` → `pode tela.pedidos`;
  - `telas-permissoes`: a volta do app do garçom sem os valores.
- Suíte inteira: **922 testes, todos passando** (`ℹ tests 922 · pass 922 · fail 0`).

## Perfil Cozinha: impressão só dos pedidos de agora (07/12)

A conferência achou um ponto: a rota `GET /pedidos/:num/impressao` abria o histórico inteiro. Quem tem o perfil Cozinha podia percorrer os números 1, 2, 3… e receber todos os pedidos que a loja já teve, com celular, endereço e valores.

### O que mudou
1. **Quem não vê valores** só imprime os pedidos do quadro de agora (`s.pedidoParaImpressao(num, { soDoQuadro })`):
   - com o mesmo critério do `/estado` (`PEDIDOS_DO_DIA` desde `comecoDoTurno()`);
   - e só em **Novos**, **Em preparo** ou **Pronto** (Pronto: para imprimir de novo).
   - Fora disso, a resposta é a mesma do pedido que não existe (404, "Pedido não encontrado."), para não dar pista.
   - Quem vê os valores continua como antes.
2. **Limite por pessoa:** 60 notinhas em 10 minutos (o `limitador` do `util.js`). Depois disso, 429 "Limite de impressões atingido. Aguarde alguns minutos e tente novamente.".
3. **A área de impressão fica vazia depois de imprimir** (evento `afterprint` em `alertas.js`): a notinha completa não fica guardada na página.

### Roteiro para o dono
Nada muda no uso: a cozinha toca **Iniciar** e a notinha sai completa. Um pedido já concluído ou cancelado não abre para a cozinha. Para reimprimir esses, use o acesso do caixa ou o seu.

### Testes
- `test/perfil-cozinha.test.js` (14 testes) acrescenta:
  - a Cozinha pede um pedido concluído de ontem, um cancelado, um concluído hoje e um inexistente, e recebe 404 com a mesma mensagem;
  - a Cozinha pede um pedido em Novos e recebe o pedido completo;
  - o atendente pede o de ontem e recebe o pedido completo;
  - o limite: 60 passam, a 61ª dá 429, e outra pessoa continua passando;
  - a limpeza no `afterprint`.
- Suíte inteira: **923 testes, todos passando** (`ℹ tests 923 · pass 923 · fail 0`).

## Ensaio final do caixa zerado (07/12)

Ensaio do roteiro inteiro do caixa zerado com a versão final (`qualidade` em `852f24c`), no banco **`fomito_ensaio`**, recriado a partir da cópia local (`fomito`), só no computador e com autorização do dono. O código do sistema não mudou. Detalhes, comandos e tempos em `docs/qualidade/ensaio/ENSAIO-FINAL-CAIXA-ZERADO-0712.md`.

**Atenção à cópia:** às 02:43, antes do ensaio, o `fomito` já não era a cópia do Neon. As tabelas do caixa tinham os nomes da loja dos testes automáticos, os pedidos estavam vazios e havia 2 comandas criadas no mesmo segundo (02:39:23). Parece o `zerar()` dos testes rodado sobre o `fomito`; a causa não foi investigada. O ensaio vale para o bloco e para a versão final, mas os números não são os do Neon. O `fomito` não foi gravado pelo ensaio: a fotografia do início e a do fim são idênticas.

### Passos
1. **Banco:** `criar-banco-ensaio.cjs --recriar` apagou e recriou só o `fomito_ensaio` (nenhuma conexão nele; `pg_dump` só lendo o `fomito`), em 7,6 s. Cópia idêntica ao `fomito`.
2. **Subida da versão final:** 2 vezes pelo `servidor-ensaio.cjs` (porta 3100, 1,5 s e 1,0 s) e 1 por script (`schema.sql` 93 ms). Log só com "Fomito rodando", sem "✓ Perfil…", "✓ Formas…" nem "⚠" (a cópia já tinha os 6 marcos). Fotografias idênticas: **idempotente**. Marco novo `permissoes_v3_perfil_cozinha`, ensaiado sobre um estado igual ao do Neon de hoje: criou o "Cozinha" e pôs `pedidos.valores` em Atendente, Caixa e Gerente, uma vez só. **Não escreve linha no log.**
3. **Uso pelos serviços** (sem servidor HTTP; as rotas da Cozinha, Conferir saldos, Visão geral, Relatórios, Equipe, serviço e formas em processo), no dia aberto da cópia:
   - Frente #1135;
   - retirada #1136 com acréscimo;
   - mesa 5 com serviço de 10%;
   - receber juntas (R$ 44,38, crédito com taxa, `taxa.parte` em 4 fatias);
   - convênio com acerto com desconto e crédito de R$ 3,00 (`descontoDevolvido` R$ 3,00);
   - pessoa com o perfil Cozinha: `/estado` sem valores, Iniciar e Pronto 200, receber 403.

   Conferir saldos sem diferença; Visão geral = Relatórios = Total de vendas (R$ 523,18).
4. **Roteiro:**
   - recusas a seco com tudo aberto (dia aberto, banco errado, marcador numérico e de texto sem preencher), sem mudar nada;
   - **Z2 pelo sistema**: entrega cancelada, mesa 7 fechada, gaveta fechada com diferença 0 e o dia junto;
   - fotografia antes;
   - número errado recusado;
   - **a seco** e **valendo**, com os marcadores "07/12/2026 05:54 (GO do ensaio)" e "Ensaio local";
   - conferência **43 de 43**;
   - repetir: "O caixa já foi zerado";
   - religar o servidor: nada gravado.
5. **Primeiro dia:**
   - abrir sem motivo → 400; com "Início da operação" → dia `nova`, gaveta R$ 150,00;
   - Frente **#1001**, retirada #1002, mesa 3 → comanda **#2001**, receber juntas #1002 + mesa 4 → #2002;
   - Conferir saldos sem diferença; Visão geral = Relatórios = Total de vendas = **R$ 74,97**;
   - dia fechado com diferença 0.

### Números
| | Antes (aprovada) | Depois |
|---|---:|---:|
| Pedidos / comandas / turnos | 4 / 5 / 2 | 0 / 0 / 0 |
| Sessões / movimentos (taxa 2) | 2 / 25 | 0 / 0 |
| Avaliações / pagamentos de convênio | 10 / 1 | 0 / 0 |
| Auditoria | 39 | 2 (forma + zerar) |
| Caixas / soma dos saldos | 4 / R$ 528,38 | 4 / R$ 0,00 |
| Marcos | 6 | 7 (+ `caixa_zerado_v1`) |
| Perfis / formas / pessoas / clientes / loja | 4 / 7 / 6 / 6 / v341 | iguais |
| Convênio em aberto / crédito a favor | R$ 0,00 / R$ 3,00 | R$ 0,00 / R$ 0,00 |
| Próximo pedido / comanda | #1139 / #2218 | **#1001 / #2001** |

**Tempo do bloco:** a seco 0,31 s, valendo **0,29 s** (psql pelo `docker exec`, com a conexão). A seco só fez `caixa_auditoria_id_seq` avançar 1, e `pedidos_num`/`comandas_num` continuaram no último número. **Primeiro dia:** Frente **#1001** e comanda **#2001**.

### O que sobrou de propósito
Tudo igual antes e depois. É o que o Z8 confere:
- taxa, taxa fixa, prazo e caixas das formas (o crédito ficou com 1,99% + R$ 0,50 e 30 dias);
- serviço da mesa (ficou ligado, 10% incluso) e modo da taxa;
- perfis (Atendente, Gerente, Caixa, Cozinha) e a pessoa criada no teste;
- os 4 caixas com saldo 0;
- o cliente e o cadastro de convênio do teste (convênio ativo, sem o crédito);
- o "Vai para a cozinha" do cardápio e a versão da loja;
- a auditoria de forma.

**Nada não previsto sobrou ou sumiu.** O crédito a favor do convênio também vira R$ 0,00: é o que o roteiro ainda não dizia, e foi acrescentado.

### Ajustes feitos (só documentos e scripts de ensaio)
- **`ROTEIRO-CAIXA-ZERADO.md`:** o bloco 3.4 e o Z5 **não mudaram** (conferido byte a byte). Mudou:
  - 1.4: `taxa.parte`, convênio com crédito, perfil Cozinha e marco v3 (sem linha no log), índice `comandas_aberta_em`;
  - 2.3: marco v3 e o crédito a favor que zera;
  - 3.3: marco v3 nos esperados, convênio com desconto devolvido e crédito, consultas do que sobra;
  - 3.6: crédito R$ 0,00 e os 10 índices;
  - Z8 e seção 4 com o resultado do ensaio final;
  - pergunta 4 com o crédito a favor.
- **Scripts:**
  - `criar-banco-ensaio.cjs --recriar`;
  - `rodar-bloco.cjs --go/--quem` (obrigatórios com `--valendo`);
  - `fotografia.cjs`: convênio com crédito, o que sobra de propósito e os índices;
  - `conferir-depois.cjs`: sobra igual, crédito R$ 0,00, 10 índices;
  - `simular-uso.cjs` (novo).
- **Erro meu no ensaio:** o texto do GO saiu com a hora em UTC (05:54) em vez de Brasília (02:54), porque foi gerado pelo `date` do Git Bash. O `em` do marco está certo, e o registro não foi corrigido no banco. **No dia, escrever a data e a hora do GO à mão.**
- **Sugestões para o `PLANO-DE-PUBLICACAO.md` (não alterado):**
  - 2.3/2.4 com o marco v3 e `comandas_aberta_em`;
  - 3.4 itens 1, 10 e 13 (v3 sem linha no log; marcos; 10 índices);
  - 3.1 com o `--recriar`;
  - D15 passo E antes do primeiro dia (na cópia, todos os produtos vão para a cozinha e a Frente não vende nada sem ele);
  - Z2/Z8 com pessoas, perfis e convênios de teste.

### Parecer
**Roteiro pronto para a publicação**, com a versão final `852f24c`: o bloco não precisou de ajuste, recusa o que deve, zera só o movimento, deixa os cadastros, as Etapas 4 e 5 e o perfil Cozinha intactos, e o primeiro dia começa em #1001 e #2001 com tudo batendo.

Falta, antes da noite da publicação:
1. Conferir o `fomito` local, que parece ter sido sobrescrito às 02:39.
2. Repetir o ensaio na cópia fresca do Neon (plano 3.2), que também ensaia o marco v3 com os perfis reais.
3. Aplicar as sugestões ao plano.
4. No dia, escrever o GO à mão.

## Trava dos testes: o banco de uso era apagado (07/12)

**O que aconteceu.** Desde 06/12 04:43, o `test/permissoes-lote6c.test.js` carregava `../src/regras` (que carrega `formas` → `db`) **antes** de `./ajuda-banco`. A conexão do sistema nascia com o `DATABASE_URL` do `.env` (o banco de uso local, `fomito`), e o `zerar()` do teste apagava nele as tabelas do caixa e esvaziava pedidos, comandas, turnos e convênios. A trava que existia (nome terminado em `_teste` e diferente do `DATABASE_URL`) só valia para a URL, não para a conexão já criada. Toda rodada da suíte inteira desde então zerou o `fomito` local (a cópia do Neon usada no servidor de desenvolvimento). O Neon e a produção não foram tocados (o `.env` local aponta para o Postgres do Docker).

**Correção.**
- `test/permissoes-lote6c.test.js`: o `require('./ajuda-banco')` vem antes de qualquer `require('../src/…')`.
- `test/ajuda-banco.js`, trava 1: se o `src/db` já foi carregado quando a ajuda entra, o teste para com uma mensagem clara.
- `test/ajuda-banco.js`, trava 2: o `zerar()` confere no próprio banco (`current_database()`) que o nome termina em `_teste` antes de apagar qualquer coisa.
- Conferido: suíte inteira (975) com o `fomito` fotografado antes e depois, sem nenhuma mudança.

**Risco que existia fora daqui.** A `main` (`30fbea2`) tem o teste antigo. Rodar `npm test` com `DATABASE_URL_TESTE` definido e o `DATABASE_URL` apontando para o Neon apagaria o caixa e os pedidos da produção. Até esta correção chegar à `main`, ninguém deve rodar os testes com o Neon no `.env`.

**O que falta.** O `fomito` local precisa ser recriado a partir de uma cópia nova do Neon (com autorização do dono); os dados de teste que o dono tinha nele (pedidos, caixas, conferências) se perderam a cada rodada.

## Ajustes finais (07/12)

Os pontos pequenos que ficaram anotados nas revisões. Branch `ajustes`, criada da `qualidade` (`6821b80`).

1. **Leitor do QR Code da mesa sem "Fechar" embaixo** (`public/cliente/leitor-qr.js`). A janela tinha o ✕ no topo e um botão "Fechar" repetindo o ✕, contra o Guia de design. O botão de baixo saiu. A janela continua fechando pelo ✕, pelo Esc, pelo toque fora e pelo Voltar do Android, e a câmera desliga em todos. O foco vai para o ✕ ao abrir. Teste: `test/leitor-qr.test.js` confere que só o ✕ tem `data-fechar`.
2. **"Recebida junto" em Movimentações** (`src/caixa/movimentos.js`, `public/painel/financeiro.js`, `public/painel/painel.css`).
   - O lançamento não guarda a marca. A lista e o detalhe a leem do pedido (`m.pedido` = número do pedido) ou da comanda (`m.comanda` = número da comanda) da venda, numa consulta só para a página (`marcarJuntas`), sem uma consulta por linha.
   - Só nas vendas (a taxa e o estorno não levam a marca). Vai sem a chave e o conteúdo do envio, e sem as partes de cada conta. Movimentações é só da equipe: o cliente não vê nada.
   - Na linha: etiqueta cinza **Recebida junto** depois de tipo · categoria · forma, com o texto inteiro no `title`. Foi para a segunda linha porque, ao lado da descrição, um nome de cliente comprido a empurrava para outra linha. Conferido num Chrome sem janela, com a tabela na largura de 1280 px: fica na mesma linha mesmo com nome de 60 caracteres, e a linha da tabela cresce 2 px.
   - No detalhe do lançamento: linha **Recebimento conjunto**, "Recebida junto com Mesa 03 (comanda #5), num pagamento só de R$ 33,00." (o mesmo `Fomito.pedidos.textoJunto` do detalhe do pedido e da mesa).
   - Teste (`test/frente-receber-juntas.test.js`): uma retirada e uma mesa recebidas juntas. A lista e o detalhe trazem a marca nas duas vendas, a conta recebida sozinha não, e a página faz uma consulta só. A tela (linha e detalhe) sai com a etiqueta e o texto certos.
3. **WhatsApp sem `apiKey`** (`src/loja.js`, `src/padrao/config.json`, `public/compartilhado/js/config.js`).
   - Conferido antes: nenhuma tela e nada no servidor usam o campo. O Baileys conecta sem chave, e só um comentário antigo em `alertas.js` cita a chave da API de antes.
   - O `PUT /config` não aceita mais o campo (`salvarConfig` não o grava), e ele saiu do padrão. A chave que já estava gravada sai da memória e do banco ao carregar a loja, então o `/estado` não a devolve a ninguém.
   - Teste (`test/seguranca-final.test.js`): o `PUT` com `apiKey` grava sem ela, e o `/estado` de quem tem "Configurações" e o do cliente não a trazem. Uma chave gravada antes some ao carregar.
4. **Comprovante de convênio reenviado depois de tirar um pedido** (`src/servicos.js`, `textoComprovanteConvenio`).
   - O "em aberto na hora" agora mostra os pedidos como estavam no momento do pagamento. Um pedido tirado do convênio depois daquele pagamento (`estornoConvenio.em` maior que a hora do pagamento) volta para a lista daquele comprovante. Um pedido tirado antes continua fora.
   - O desconto devolvido num estorno só desconta o que foi pago se o estorno foi antes do pagamento (regra de antes). O crédito não entra na conta. Com o pedido de volta, o total e o saldo daquele momento também ficam como eram.
   - O extrato e o devido não mudam: `movimentosConvenio` continua sem os pedidos tirados. O mapeamento do pedido virou `compraDoPedido`, usado pelos dois.
   - Teste (`test/convenio-credito.test.js`): (a) pagou 40 de 30 + 20, tirou o de 20 (10 de crédito), e uma compra nova chegou depois. O reenvio do acerto sai igual ao original. (b) Caso C1: 30 + 60, pagou 87 com 3 de desconto, tirou o de 60 (os 3 voltam). O reenvio sai igual, com o total de R$ 90,00 e "quitado", e o comprovante do acerto seguinte não lista o pedido tirado antes dele.

**Guias:** `GUIA-ATENDENTE-CAIXA.md` (receber várias contas juntas) explica a etiqueta e a linha do detalhe em Movimentações. Os guias não citavam o botão "Fechar" do leitor nem a chave do WhatsApp.

## Roteiro do cardápio em 6 categorias para o Miguel (07/12)

**Pedido do dono:** formular os passos das 6 categorias para o Miguel aplicar no servidor Teste e explicar por que precisam ser feitos dessa forma.

- **Novo `docs/qualidade/ROTEIRO-CARDAPIO-6-CATEGORIAS.md`:** traz o porquê (o cardápio é dado, a decisão D15 manda aplicar pelo painel, script direto no banco é arriscado porque o servidor guarda o cardápio na memória e a ordem dos passos define a ordem dos itens), os cuidados, os 15 passos A a E e a conferência. O conteúdo é o do passo a passo da seção "Cardápio: ordenar itens dentro da categoria", sem mudança de regra.
- **`PACOTE-PUBLICACAO.md`, linha H+25:** aponta para o roteiro novo.
- **Contexto:** o Lucas confirmou que o Teste usa banco separado do de produção. O Teste publica a `sistema-real`, que estava igual à `qualidade`.
- **Sem mudança de código.**

## Velocidade das telas (mudança do Miguel, 07/12) e correções da revisão (07/12)

Branch `juntar-miguel`: a `qualidade` (`b79ee7b`) com o commit `863ba28` do agente do Miguel, juntado no merge `5a106ce`. A suíte inteira passou com ele (978 testes), e um revisor independente o aprovou com os 4 achados abaixo.

**O que o `863ba28` faz.**
- **`public/compartilhado/js/api.js`:** os scripts da tela começam a baixar juntos (`adiantarScripts`, um `<link rel="preload">` por arquivo) enquanto o `/estado` chega. Antes, cada arquivo só começava depois do anterior: 40 idas e voltas no painel, uns 9 s no Render.
- **`src/server.js`:** o HTML das 5 telas sai com `?v=<versão>` em cada `.js` e `.css` (a versão é o `RENDER_GIT_COMMIT`; no local, a hora em que o servidor subiu). Os arquivos com `?v=` saem com `Cache-Control: public, max-age=31536000, immutable`. O HTML continua `no-cache`.
- **`src/estado.js` e `src/caixa/ponte.js`:** as consultas independentes do `/estado` e do resumo dos caixas vão juntas ao banco (`Promise.all`), com a mesma resposta de antes.
- **`src/db.js`:** 10 conexões (antes 5).
- **Medição do Miguel, com a distância do Render:** entrar no painel 11,8 s → 3,0 s; abrir de novo 10,8 s → 1,0 s; cada atualização do estado 0,8 s → 0,24 s. O registro dele está em `docs/ajustes.md`.

**Achados da revisão.**
1. **Cache de 1 ano para qualquer `?v=`.** Durante uma publicação no Render, uma instância velha que recebesse o pedido com a versão nova responderia o arquivo antigo, e o navegador o guardaria por 1 ano.
2. **`immutable` também no servidor local.** Lá a versão é calculada uma vez ao subir. Mudar `painel.js`, `cliente.js`, `garcom.js` ou um `.css` não reinicia o `node --watch`, então o navegador ficaria com o arquivo velho.
3. **Scripts rodando todos juntos (`Promise.all`).** Se um arquivo falhasse ao baixar, os seguintes rodavam mesmo assim, sem as dependências, por baixo da tela de erro. Antes do commit, nada depois do arquivo que falhou era carregado.
4. **Consultas juntas num client de transação.** O comentário dizia que o client "enfileira, resultado igual", mas o pg 8.23 avisa que isso está obsoleto, e no pg 9 deixa de funcionar.

**O que foi corrigido.**
1. **Cache só na versão atual** (`src/versao-arquivos.js`, `cacheDoArquivo`, usado em `src/server.js:93`): `immutable` só quando a `?v=` é igual à versão deste servidor. Versão diferente, sem versão ou `?v=` repetido: `no-cache`. O HTML continua sempre `no-cache`, e as imagens e o manifest ficam com o padrão do express, como antes.
2. **Sem cache no local** (`src/server.js:73`, `PRODUCAO`): fora de `NODE_ENV=production`, os `.js` e `.css` saem sempre `no-cache`. Em produção, a versão continua vindo do `RENDER_GIT_COMMIT`.
3. **Scripts em ordem** (`public/compartilhado/js/api.js:644`): o `adiantarScripts` continua, mas os scripts voltaram a rodar um de cada vez, com `for (const src of scripts) await carregarScript(src);`. Como o preload já os baixou, cada um entra na hora. Se um falha, os seguintes não entram na página, e aparece a tela de erro.
4. **Transação em sequência** (`src/caixa/ponte.js:398-410`): no pool (`c === db`), as consultas do resumo dos caixas continuam juntas. Num client de transação, vão uma de cada vez, inclusive a soma de cada sessão aberta. É o mesmo padrão de `vendas.carregar`. O comentário foi corrigido.
- **Organização:** a versão, a reescrita do `?v=` e a regra do `Cache-Control` saíram do `server.js` para o novo `src/versao-arquivos.js`. São funções puras, e os testes as chamam sem subir o servidor. As rotas do `server.js` não mudaram.

**Arquivos:** `src/server.js`, `src/versao-arquivos.js` (novo), `public/compartilhado/js/api.js`, `src/caixa/ponte.js`, `test/velocidade-cache.test.js` (novo) e este relatório.

**Testes (`test/velocidade-cache.test.js`, 15).**
- **Versão:** o mesmo commit dá a mesma versão em todas as instâncias, e um commit novo dá versão nova. No local, a versão muda a cada vez que o servidor sobe.
- **`?v=` no HTML das 5 telas:** cada `.js` e `.css` local (inclusive a lista do `Fomito.iniciar`) leva a versão, na mesma ordem, sem versão dobrada, e o arquivo existe. Endereços de fora ficam iguais.
- **`Cache-Control`:** versão certa em produção → `immutable`; versão errada, sem versão ou repetida → `no-cache`; local, mesmo com a versão certa → `no-cache`; HTML → `no-cache`; imagem e manifest → padrão do express. Por texto: o `express.static` do `server.js` usa essa regra, e o único `immutable` que sobrou é o das fotos do cardápio (`/img/:id`).
- **Scripts (`api.js` em `node:vm`, com um `document` mínimo):**
  - os preloads de todos os scripts entram no `head` logo na abertura, antes do estado chegar;
  - cada script só entra depois que o anterior carregou, na ordem da lista;
  - se o segundo falha, o terceiro nunca entra na página, e aparece a tela de erro com o nome do arquivo.
- **Resumo dos caixas (banco de teste):** com a gaveta aberta, no pool há mais de uma consulta no ar ao mesmo tempo. Numa transação, nunca mais de uma, sem aviso de depreciação do pg, e o resultado é igual ao do pool.
- **Contraprova:** com o `api.js` e o `ponte.js` do `863ba28`, 4 desses testes falham: a ordem dos scripts, a parada na falha, o texto do laço e a transação.
- **Suíte inteira:** 993 testes (os 978 de antes e os 15 novos), 993 passaram, 0 falharam, 0 pulados.

## Editar item antes de enviar (07/12)

**Pedido do dono:** "quando o cliente envia os itens para a sacola não falta ter a opção de personalizar ali também caso esqueceu de algo". Branch `sacola-editar`, criada da `qualidade` (`b79ee7b`).

**Problema.** Na sacola do cliente, um item só podia ter a quantidade mudada ou ser removido. Para trocar um adicional, a escolha ou a observação, era preciso remover e montar de novo. No garçom e no Lançar pedido o item já abria a janela de personalizar, mas o botão dizia só "Salvar" e o ingrediente tirado pela observação ficava preso como "tocado" ao reabrir.

**O que mudou.**
1. **Cardápio do cliente** (`public/cliente/cliente.js`).
   - Cada item da sacola tem **Editar** (ícone editar, nome do item no `aria-label`). Ele abre a mesma janela do produto já preenchida: tamanho, escolha incluída, adicionais com as quantidades, ingredientes tirados, observação (com o "Entendemos: sem …") e quantidade. O botão de baixo vira **Salvar alterações · R$ X**.
   - Salvar troca o item no mesmo lugar (`trocarNaSacola`), grava a sacola no aparelho e volta para a sacola, sem a animação de "voar para a sacola", com o aviso "Item atualizado". Se o item editado ficar igual (mesma chave) a outra linha, as duas viram uma só, com as quantidades somadas, na posição da primeira.
   - O item é achado pelo próprio objeto, e não pela posição: se a sacola mudou enquanto editava (o cardápio mudou e uma linha saiu), salva no item certo; se o item saiu, avisa "Este item não está mais na sacola.".
   - Voltar (vai para a sacola) e Esc não mudam nada. O Esc também passou a fechar a janela do produto ao adicionar (volta ao cardápio); as janelinhas por cima dela tratam o Esc antes.
   - Ingredientes tirados: a linha guarda em `sem` o tocado e o escrito na observação juntos. Ao reabrir, `semObs` é lido de novo da observação pelo mesmo leitor (`Fomito.tiradosDaObs`) e `sem` fica só com o resto (`escolhaDoItem`). O riscado e o texto aparecem como antes e não duplicam. Apagar o "sem X" da observação devolve o ingrediente.
   - Produto que esgotou depois de entrar na sacola: o item mostra "Esgotado no momento", sem o Editar, e o − até a lixeira continua. Tocar no Editar nesse meio tempo avisa "X está esgotado no momento. Remova o item da sacola para continuar.". Produto que saiu do cardápio: a linha sai com o aviso de sempre de `conferirSacola`. Com o aviso do cardápio (`fomito:loja`), essas linhas já saem sozinhas, como antes.
   - Tamanho ou escolha que deixou de existir: a janela abre sem marcar e pede para escolher de novo, como ao adicionar. Adicional ou ingrediente que saiu não vem marcado.
2. **Janela de personalizar do garçom e do painel** (`public/compartilhado/js/personalizar.js`).
   - Editando, o botão é **Salvar alterações · R$ X** (era "Salvar · R$ X"). Produto novo continua "Adicionar · R$ X".
   - Mesma correção do `sem`/`semObs` do cliente.
   - `Fomito.avisoEsgotado`: o aviso do item esgotado ("X está esgotado no momento. Remova o item para continuar.") ou que saiu do cardápio ("Este item saiu do cardápio. Remova o item para continuar.").
3. **App do garçom** (`public/garcom/garcom.js`). A rodada que está sendo montada já usava a janela compartilhada e trocava o item no mesmo lugar. O botão de cada item ganhou o ícone editar, o nome no `aria-label` e a área de toque de 44 px. Item que esgotou depois de entrar na rodada não abre a janela (a cozinha recusaria ao enviar). Os itens já enviados continuam com **Remover da conta** (`abrirTirarItem`).
4. **Lançar pedido do painel** (`public/painel/pedido.js`). Igual ao garçom, também no Lançar itens da mesa e no Editar pedido. No Editar pedido, o item que o cliente já tinha pedido abre mesmo esgotado, porque o servidor aceita (`aceitarEsgotados`). Lançar pedido e Editar pedido continuam só para quem vê os valores (a janela mostra preços); a Cozinha não tem esses botões.
5. **Visual** (`public/compartilhado/css/base.css`): `.link-editar`, ação secundária com ícone, área de toque de 44 px e margens negativas para a linha do item não crescer.

**Decisões nos casos de borda.**
- **Garçom e painel:** ficam "Personalizar" no item sem mudança e "Editar" no já personalizado (decisão do Miguel de 02/12, citada nos guias), agora com o ícone editar. Editar no garçom e no painel não junta com outra linha igual na tela: ali cada item é uma linha à parte por decisão anterior, e os iguais já vão juntos para a cozinha (`paraEnviar`). Na sacola do cliente junta, como o dono pediu.
- **Item esgotado:** não abre a janela no cliente, no garçom e no Lançar pedido. No Editar pedido abre, se o pedido já tinha o produto.

**Servidor:** não mudou. O item editado sai com o mesmo formato de um item novo e passa pela mesma conferência (`montarItem`); o teste confere que os dois montam igual.

**Efeito visível.** Sacola com **Editar** embaixo do preço de cada item; a janela do produto abre preenchida com **Salvar alterações · R$ X** e volta para a sacola com "Item atualizado". No garçom e no Lançar pedido, o botão do item tem o ícone editar e a janela mostra **Salvar alterações · R$ X**. Conferido num Chromium sem janela, com dados falsos: sem rolagem lateral em 390, 1280 e 1366 px nas três telas, e o Editar com 44 px de altura.

**Testes.**
- `test/sacola-cliente.test.js` (ampliado): a janela e a sacola do `cliente.js` num `node:vm`, com uma tela de mentira para tocar nos botões. Casos: editar sem mudar nada mantém o item; trocar o adicional muda o preço e a quantidade editada vale; ficou igual a outra linha junta na posição da primeira; voltar e Esc não mudam nada; o tirado pela observação não duplica e volta ao apagar; produto esgotado ou fora do cardápio não abre a janela; tamanho ou escolha que saiu pede para escolher; o servidor monta o item editado igual a um novo.
- `test/editar-item-lancar.test.js` (novo): a janela compartilhada (com `Fomito.dialogo` de mentira), o Lançar itens do garçom e o `personalizarNovo` do painel, com os mesmos casos, mais o Editar pedido (item guardado pelo servidor reabre sem duplicar o tirado; esgotado só abre se o pedido já tinha), os itens enviados sem a janela e a regra dos valores.
- Suíte inteira: 997 testes, 997 passando (eram 978; 19 novos).

**Guias:** `GUIA-GARCOM.md` (2.2), `GUIA-ATENDENTE-CAIXA.md` (Lançar pedido, passo 7), `GUIA-ADMINISTRADOR.md` (2.6), `FOLHA-RAPIDA-ATENDENTE.md` e `FOLHA-RAPIDA-GARCOM.md`. Decisão registrada no `PLANO-CAIXA-E-CONFIGURACOES.md`, seção 26.

## Promoção no produto (07/12)

**Pedido do dono (07/12):** "no item em cardapio colocar um botão promoção e quando ligado ele vai para a categoria promoção e lá contem um campo de valor somente enquanto a promoção estiver ligada. [...] e essa categoria sempre fica em primeiro". Decisões na seção 26 do `PLANO-CAIXA-E-CONFIGURACOES.md`. Branch `promocao`, criada da `qualidade` (`b79ee7b`).

**Problema.** A promoção era uma categoria comum ("Promoções", da carga de 28/11), com o item cadastrado nela e o preço normal mudado à mão. O item saía da categoria dele, a promoção não tinha preço de/por e acabar a promoção exigia lembrar o preço antigo.

**O que mudou.**
- **Regras num arquivo só** (`public/compartilhado/js/promocao.js`), usado pelo servidor e pelas telas:
  - `precoPromo`, `preco` e `emPromocao`: ligada (`promo: true`), o preço promocional do produto (`precoPromo`) ou de cada tamanho (`tamanhos[].precoPromo`); tamanho sem preço promocional fica com o normal;
  - `conferir`: maior que zero, menor que o normal (em centavos) e, ligada, pelo menos um preço; mensagem clara;
  - `categorias` e `produtosDaCategoria`: a categoria automática (id reservado `promocoes-auto`, nunca gravado) em primeiro, só com item em promoção, e os itens na ordem do cardápio (categorias e posição);
  - `nomeReservado`: "Promoções", "Promoção" e variações sem acento.
- **Servidor cobra o promocional** (`src/regras.js`, `montarItem`): é o caminho de todos os pedidos (cardápio online, QR da mesa, garçom, Lançar pedido, Frente de caixa, editar pedido). A tela não manda preço; o que vier é ignorado. Adicionais com o preço normal. O item guarda o preço da hora e a marca `promo: true` (mesa) ou a 8ª posição `1` (pedido, `itemDoPedido`), para um relatório no futuro.
- **Gravação** (`src/loja.js`): `produtoLimpo` aceita `promo` e `precoPromo` (e o do tamanho em `tamanhosLimpos`) só com a promoção ligada, e confere com `promocao.conferir`; desligada, o preço promocional não é guardado. Categoria nova ou renomeada para "Promoções", categoria com o id reservado e produto nele são recusados ("A categoria Promoções é automática…"). A comum que já existia com esse nome continua salvando como está.
- **Painel › Cardápio** (`public/painel/cardapio.js`): cartão **Promoção** no produto, com o interruptor **Produto em promoção** e o **Preço promocional** (`campo-moeda`; um por tamanho, com o normal ao lado). Erro ao digitar e ao salvar. Prévia com de/por. Na lista, etiqueta **Promoção** e o filtro **Promoções** (sem ordem nem "Vai para a cozinha", que são da categoria). Em Categorias, a linha **Promoções · Automática** em primeiro, sem controles; a comum "Promoções" mostra "Promoções agora é automática: mova os produtos e exclua esta categoria". Criar ou renomear para "Promoções" é recusado na tela.
- **Cliente** (`public/cliente/cliente.js`, `cliente.css`): aba e seção **Promoções** em primeiro (fora da busca, para o item não vir duas vezes); preço de/por e selo **Promoção** na lista, no detalhe e em cada tamanho. A sacola guarda o preço de quando o item entrou (`precoVisto`) e mostra "O preço mudou de R$ X para R$ Y." quando a promoção é ligada ou desligada depois.
- **Equipe** (`garcom.js`, `pedido.js`, `personalizar.js`, `frente.js`): aba **Promoções** primeiro (garçom e Lançar pedido), preço promocional (também nos botões de tamanho) e a etiqueta **Promoção**, sem riscado. Na Frente de caixa, os itens em promoção vêm primeiro na busca, com a etiqueta, e "promo" na busca acha todos.
- **Compartilhado** (`dados.js`): `precoBase` e `precoVitrine` passam a dar o preço de agora; novas `precoDoTamanho`, `emPromocao`, `etiquetaPromocao`, `precoDePor`, `categoriasComPromocoes`, `produtosDaCategoria`, `categoriasDoLancar`, `produtosDoLancar` e `abaDoLancar`. `promocao.js` entra antes do `dados.js` no cliente, garçom, painel e motoboy.

**Efeito visível.**
- Painel: cartão Promoção no produto; etiqueta laranja **Promoção** na lista e o filtro **Promoções**; linha automática em Categorias.
- Cliente: **Promoções** é a primeira aba; o item mostra ~~R$ 20,00~~ **R$ 17,90** e o selo; a sacola avisa quando o preço mudou.
- Garçom, Lançar pedido e Frente de caixa: aba Promoções primeiro, preço promocional e etiqueta.
- Cozinha: nada muda (o item vai sem preço e sem a marca `promo`).
- Vitrine e "Os mais pedidos": sem selo nem de/por; mostram o preço de agora.

**Testes.** `test/promocao.test.js` (15): preço cobrado no pedido do cliente, no QR, no garçom, no Lançar pedido e pela rota com preço falso na tela; tamanho com e sem promoção no mesmo produto; adicionais com o normal; 14,99 × 3 com bacon de 2,50 = 52,47; desligar volta ao normal e o pedido e a rodada de antes ficam com o preço deles; recusa de igual, maior, zero, negativo, texto e ligado sem preço (também pela rota `PUT /cardapio`); a categoria automática não é gravada, aparece primeiro só com item em promoção e criar, renomear, o id reservado e o produto nele são recusados; a comum de antes continua; o cliente recebe o cardápio sem ela; cozinha sem preço e sem a marca; telas em `node:vm` (de/por, etiqueta, ordem, aba que some) e por texto; sacola com o aviso de preço mudado.

**Conferência no navegador** (medido com dados falsos em 1280, 1366 e 390 px: sem rolagem lateral nas telas novas; o editor de produto com ingredientes já tinha 3 px a mais em 390 px antes desta mudança):
1. Painel › Cardápio › Produtos › um lanche › **Promoção** › ligar › 17,90 › Salvar. A lista mostra a etiqueta e o filtro **Promoções**.
2. Tente 20,00 (o normal) e 0,00: a mensagem aparece e nada é salvo.
3. Um refrigerante por tamanho: preço promocional só na lata. O cardápio mostra "a partir de" com o de/por da lata; os outros tamanhos, o normal.
4. Cardápio do cliente (celular): **Promoções** é a primeira aba; o lanche aparece lá e em Lanches com o de/por. Ponha na sacola.
5. No painel, desligue a promoção. Na sacola do cliente, a linha mostra "O preço mudou de R$ 17,90 para R$ 20,00." e o subtotal muda.
6. Garçom e Lançar pedido: aba Promoções primeiro, com a etiqueta. Frente de caixa: busque "promo".
7. Categorias: a linha **Promoções · Automática**; tente criar "Promoções": recusado.
8. Perfil Cozinha: Pedidos e Comandas sem valores, como antes.

**Arquivos.** `public/compartilhado/js/promocao.js` (novo), `public/compartilhado/js/dados.js`, `public/compartilhado/js/personalizar.js`, `public/compartilhado/css/base.css`, `public/cliente/cliente.js`, `public/cliente/cliente.css`, `public/garcom/garcom.js`, `public/painel/cardapio.js`, `public/painel/pedido.js`, `public/painel/frente.js`, os `index.html` do cliente, garçom, painel e motoboy, `src/regras.js`, `src/loja.js`, `src/servicos.js`, `test/promocao.test.js` (novo). Documentos: `PLANO-CAIXA-E-CONFIGURACOES.md` (seção 26), `GUIA-ADMINISTRADOR.md` (2.11), `FOLHA-RAPIDA-ATENDENTE.md`, `FOLHA-RAPIDA-GARCOM.md`, `ROTEIRO-CARDAPIO-6-CATEGORIAS.md` (nota).

**Junção com o lote `sacola-editar`.** Em `cliente.js`, `abrirProduto` mudou em duas linhas (preço e tamanhos com `precoDePor`), `renderCarrinho` ganhou uma linha (`avisoPrecoDaLinha`) e `adicionarASacola` não mudou; o `precoVisto` é marcado em `atualizarBarraSacola`. Em `garcom.js` e `pedido.js`, só a lista de abas, a lista de produtos e as etiquetas.

**Junção com a `qualidade` (`b94253b`: velocidade das telas e botão Editar).**
- `promocao.js` entra nos `index.html` como os outros arquivos e ganha o `?v=` do servidor (`src/versao-arquivos.js`, `comVersao`).
- Na sacola, a linha mostra o preço, o aviso "O preço mudou" e o **Editar**, nessa ordem.
- `trocarNaSacola`: a linha editada mantém o `precoVisto` só se continua com o mesmo produto e tamanho. Trocou o produto ou o tamanho, ou juntou com outra linha, o `precoVisto` sai e é marcado de novo com o preço de agora (`atualizarBarraSacola`), o que a pessoa acabou de ver no "Salvar alterações · R$ X". Assim não aparece aviso falso.
- Juntar ao adicionar pelo cardápio (`adicionarASacola`) mantém o `precoVisto` da linha que já estava: aquelas unidades entraram com o preço antigo, e o aviso continua verdadeiro.
- O "Salvar alterações · R$ X" do cliente e da janela compartilhada (`personalizar.js`) usa `precoBase`, que já dá o preço promocional.
- Testes novos: em `test/sacola-cliente.test.js`, o botão com o preço promocional, trocar o tamanho, mexer só na quantidade, juntar no Editar e juntar ao adicionar; em `test/promocao.test.js`, a janela compartilhada com o preço promocional, inclusive por tamanho. Para isso, o contexto da tela do cliente em `sacola-cliente.test.js` passou a carregar `promocao.js`.
- Folhas rápidas e plano: ficaram as duas linhas (a do Editar, depois a das Promoções).

**Correções da revisão independente (07/12).** A revisão aprovou sem bloqueios; estas são as correções pedidas.
1. **O cliente pagava mais do que viu.** Com o finalizar aberto, se a promoção fosse desligada, as linhas dos itens continuavam com o preço antigo e o servidor cobrava o novo sem avisar.
   - O cliente agora manda o subtotal que o resumo mostrou (`subtotalVisto`) no pedido de entrega, na retirada e na rodada da mesa pelo QR (`comandas.lancar`, fora do conteúdo comparado).
   - O servidor (`conferirSubtotalVisto` em `src/servicos.js`, chamado em `criarPedido` e `lancarNaComanda`) compara em centavos e responde 409 `preco_mudou` sem gravar nada: "O preço de um item mudou: o valor dos itens agora é R$ X. Confira o pedido e confirme novamente."
   - Pedido sem o campo (tela antiga em cache) grava como antes.
   - No cliente, o 409 tem o mesmo tratamento da taxa (`precoMudou`): busca o cardápio, mostra as linhas e o total novos e pede "Confirmar pedido".
   - O `fomito:loja` passa a redesenhar também as linhas do resumo (`atualizarPrecosCheckout`), com o aviso "O preço de um item mudou. Confira o total.". O aviso só aparece quando o preço de uma linha mudou, e não quando uma linha saiu da sacola.
2. **"Os mais pedidos"** passam a mostrar o de/por e o selo **Promoção**, como na lista.
3. **Por tamanho, com a promoção fora do tamanho mais barato:** antes aparecia "a partir de R$ 8,00" sem riscado. Agora aparece o de/por do tamanho em promoção: "1 litro: ~~R$ 18,00~~ R$ 15,00". Cabe na linha em 390 px.
4. **`precoVisto` com a janela aberta:** a linha guarda o preço que a janela do produto mostrou ao abrir. Se a promoção for desligada com a janela aberta, a sacola avisa que o preço mudou.
5. **Roteiro do cardápio:** "Faça o passo 2 antes de ligar a primeira promoção; senão o cliente vê duas abas Promoções".
6. **Testes:**
   - em `test/promocao.test.js`:
     - subtotal visto igual grava (também como texto "52,47");
     - diferente, por 1 centavo, dá 409 `preco_mudou` sem gravar pedido nem comanda (entrega, retirada, QR e pela rota);
     - sem o campo, grava;
     - `editarPedido`, `venderNaFrente` e `acrescentarNaRetirada` cobram o preço promocional e põem a marca na 8ª posição;
     - o teste que só buscava texto deu lugar a testes que rodam o código das telas num `node:vm`: abas, lista e mais pedidos do cliente; o seletor do Lançar pedido; a busca da Frente de caixa; o cartão Promoção do painel. O garçom e os `index.html` continuam conferidos por texto, porque a lista do garçom fica dentro de `abrirLancamento`;
   - em `test/sacola-cliente.test.js`:
     - o `precoVisto` da janela aberta;
     - as linhas e o resumo do finalizar acompanhando a mudança de preço, sem aviso quando uma linha sai;
     - o teste "o servidor confere o item editado" compara a linha sem o `precoVisto`, que agora vem da janela.
7. **Editar um pedido já enviado mantém o preço do pedido** (decisão do Lucas, 07/12, a opção "Mantém o preço do pedido", registrada na seção 26 do plano). Antes, a edição recalculava tudo pelo cardápio de agora.
   - `manterPrecosDoPedido` em `src/regras.js` é chamado no `editarPedido`. O preço original vem dos itens gravados no banco, nunca da tela.
   - Linha com a mesma composição de uma linha do pedido mantém o preço unitário original. A composição é o produto, o nome (que leva o tamanho), os adicionais e a observação (que leva o SEM e o INCLUSO, ou seja, os ingredientes tirados e a escolha incluída).
   - Até a quantidade original, vale o preço original. As unidades a mais viram uma linha separada com o preço de agora.
   - Composição nova ou alterada entra com o preço de agora. A marca de promoção acompanha o preço.
   - Sem mudança de preço no cardápio, o pedido fica exatamente como antes, sem dividir a linha.
   - Os totais, a diferença, o caixa e o comprovante seguem o fluxo de sempre, com esses preços.
   - O `acrescentarNaRetirada` já mantinha os itens que estavam no pedido.
   - Limite: um produto renomeado depois do pedido conta como outra composição e entra com o preço de agora.
   - Testes em `test/promocao.test.js`:
     - promoção desligada e a edição acrescenta uma água: o lanche continua a 14,99 e a água entra no preço de agora;
     - o lanche passa de 1 para 2: uma unidade a 14,99 e uma a 20,00;
     - o adicional muda: a linha passa a 22,50;
     - o preço mandado pela tela é ignorado;
     - sem mudança de preço, o pedido fica igual;
     - a regra sozinha, com observação, adicional e duas linhas iguais.
   - Guia: `GUIA-ATENDENTE-CAIXA.md`, em Editar pedido.

## Correção de data nos registros (07/12)

Os lotes de hoje (velocidade das telas, Editar item antes de enviar e Promoção no produto) e o registro do banco separado do Teste foram anotados por engano com a data **08/12**. O trabalho e as decisões do Lucas são de **07/12/2026**. A data foi corrigida em 27 arquivos: documentos, comentários do código e títulos de testes. Os títulos dos commits já enviados continuam com 08/12, porque não se reescreve histórico enviado. Sem mudança de código.

## Conferência do dono no servidor Teste (07/12)

Com o servidor Teste na `2940d75` (branch `sistema-real`, banco separado), o Lucas testou e respondeu: "teste e funcionou". Vale para o botão Editar antes de enviar e para a Promoção no produto, que eram as novidades da versão.

Teste no celular (07/12): perguntado se já tinha testado no celular, cliente e garçom, a promoção e o botão Editar no servidor Teste, o Lucas respondeu "Já testei, funcionou". A conferência no celular deixa de ser pendência da publicação.

## Cardápio: "Marcar todos" e "Desmarcar todos" da cozinha voltam a funcionar (mudança do Miguel, 07/12)

- **Problema:** no painel › Cardápio › Produtos, com uma categoria escolhida no filtro, os botões "Marcar todos" e "Desmarcar todos" do quadro "Vai para a cozinha" não faziam nada. O código deles estava no ouvinte de `change`, que um clique de botão nunca dispara.
- **O que mudou:** o código passou para o ouvinte de `click`, com a função nova `cozinhaDaCategoria` (marca ou desmarca os produtos da categoria e devolve quantos são). O aviso ficou no singular quando a categoria tem um produto só.
- **Origem:** commit `28e56b9`, feito pelo agente do Miguel direto na `sistema-real`. O Rafael conferiu o diff e juntou na `qualidade`. Com o filtro "Promoções" (automático) o quadro não aparece, porque nenhum produto tem essa categoria; não há conflito com a promoção.
- **Arquivos:** `public/painel/cardapio.js` e `test/cardapio-cozinha-categoria.test.js` (novo).
- **Efeito visível:** os dois botões passam a marcar e desmarcar de uma vez "Vai para a cozinha" em todos os produtos da categoria, gravam e mostram o aviso.
- **Testes:** o arquivo novo prova a função e que os botões são tratados no clique; suíte inteira verde antes do envio.

## Branch `qualidade` passa a se chamar `lucas` (07/12)

- **Pedido do Lucas:** "pode renomear a branche minha para um nome mais adequado que identifique que é minha". Escolheu `lucas` e pediu para apagar a antiga no repositório do Miguel e avisá-lo.
- **O que mudou:** a branch de trabalho, revisada e testada, que vai para a `main` no dia da publicação, agora é a `lucas` nos dois repositórios. No `lucasnetico/fomito` ela foi renomeada e continua a principal. No `HenriqueSant2704/Fomito` foi criada a `lucas`, e a `qualidade` foi apagada. A `sistema-real` (servidor Teste) não muda.
- **Documentos:** o `PACOTE-PUBLICACAO.md` foi corrigido nos passos e comandos (PR `lucas` → `main`, `git show origin/lucas:...`, branch do Teste = `sistema-real`). O `PLANO-DE-PUBLICACAO.md` e o `PENDENCIAS-DO-DONO.md` ganharam um aviso no topo. Os registros antigos, incluindo este relatório, mantêm o nome da época. A pasta `docs/qualidade/` não muda.
- **Código e testes:** nada muda. O CI roda em PR e envio para a `main` e à mão, sem depender do nome da branch.
- **Para o Miguel:** onde o agente dele usava `qualidade`, agora é `lucas`. Quem já tem o repositório na máquina roda `git fetch --prune origin` para a antiga sumir.
