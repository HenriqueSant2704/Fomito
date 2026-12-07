# Fomito · Roteiro do dia de teste com a equipe

O teste com a equipe acontece na manhã da publicação, antes de a loja abrir: depois de o sistema subir e antes do caixa zerado. Ele mostra se a equipe consegue trabalhar com a versão nova. No fim, o dono decide se dá o GO do caixa zerado.

| | |
|---|---|
| Quando | Na manhã da publicação, de H+30 a H+2h30 (`PLANO-DE-PUBLICACAO.md`, 4.2) |
| Duração | 1 a 2 horas |
| Loja | Fechada ao público |
| Quem conduz | O dono |
| Base | `PLANO-DE-PUBLICACAO.md` 4.3, guias de `docs/operacao/` (07/12/2026) e roteiros de conferência do `RELATORIO-MUDANCAS.md` |

## Regras do teste

- **Valores pequenos.** Em todo cancelamento, estorno ou correção, use o motivo "Teste da publicação".
- **Tudo o que for lançado some no caixa zerado:** pedidos, comandas, vendas, caixas e avaliações.
- **O que fica depois do zerar:** clientes, equipe, perfis, formas de pagamento, caixas cadastrados e configurações. Por isso:
  - use clientes que já existem ou o celular de alguém da equipe;
  - na Frente de caixa, responda **Agora não** em "Cadastrar este cliente?";
  - o que mudar em Configurações (serviço da mesa, taxas, horário) não volta sozinho. No fim, deixe como o dono quer para o primeiro dia.
- **Uma pessoa anota tudo** o que der errado (seção 6).

## 1. Antes de começar (15 min)

Todos juntos, na ordem:

1. **Recarregar tudo.** No computador, Ctrl+F5. Nos celulares, fechar o navegador ou o app e abrir de novo.
2. **Entrar.** Cada pessoa entra com o próprio usuário e confere o menu. O nome do perfil aparece no topo do menu das iniciais.
3. **Celulares dos garçons e do motoboy:**
   1. tocar em **Ativar avisos** e permitir a notificação;
   2. tocar em **Detalhes** › **Enviar aviso de teste**: o celular toca, vibra e mostra a notificação;
   3. marcar **Manter a tela acesa**, de preferência no carregador;
   4. instalar o app: **Garçom** ou **Entregas** (Android: menu do Chrome › **Instalar app**; iPhone: Safari › **Compartilhar** › **Adicionar à Tela de Início**).
4. **Perfil Caixa.** A publicação deixa todos no perfil Atendente. Para testar o fechamento às cegas, o dono passa uma pessoa para o perfil **Caixa** (Equipe › Pessoas › lápis › **Tipo de acesso**). No fim, volta ao perfil que ela vai usar.
5. **Horário da loja.** Fora do horário, o cardápio online não aceita pedido ("Fora do horário"). Para o cenário 1, o dono ajusta o horário em Configurações › Loja só durante o teste e volta ao horário certo no fim.
6. **WhatsApp.** Configurações › WhatsApp está **Conectado**? Se não, ler o QR Code com o celular da loja.

## 2. Quem testa o quê e em qual aparelho

Distribua os aparelhos para que cada tipo seja usado pelo menos uma vez.

| Função | Aparelho | O que testa (cenários da seção 3) |
|---|---|---|
| **Atendente** | computador do balcão | Lançar pedido (1, 2, 5), quadro de Pedidos, cancelamento (7) |
| **Caixa** | computador do balcão (ou um segundo computador) | abrir o caixa, Frente de caixa, Contas para receber (2, 3, 4), convênio (6), correção (8), fechamento às cegas (9) |
| **Garçom 1** | **Samsung**, no Chrome, com o app "Garçom" instalado | mesa (3), sem internet (10), tela apagada (11) |
| **Garçom 2** | **iPhone**, no Safari e depois instalado na Tela de Início | mesa com dois garçons (3) |
| **Motoboy** | **Motorola**, no Chrome, com o app "Entregas" instalado | entrega com troco (5), tela apagada (11) |
| **Cozinha** | computador ou tela com o painel de **Pedidos** | **Iniciar** e **Marcar pronto** em todos os cenários |
| **Administrador** | computador | configurações do teste, desconto, conferência em Caixas, Movimentações e Relatórios, decisão final |
| **Cliente** | qualquer celular da equipe, no navegador | cardápio online (1, 5) e QR da mesa (3) |

Com mais gente, troque os aparelhos: o ideal é cada celular (Samsung, Motorola, iPhone) passar pelo garçom e pelo motoboy.

## 3. Cenários, na ordem

Comece abrindo o caixa: Caixas › **Abrir caixas**, marcando a gaveta do balcão e as bolsas de quem vai trabalhar, com o troco contado. Sem caixa aberto, a equipe não aceita, não prepara e não serve.

### 1. Pedido do cardápio online
1. No celular do "cliente", abrir o cardápio, entrar com a conta e fazer um pedido de **retirada**, pagando no Pix.
2. No painel, o pedido aparece em **Novos**, com som.
3. Cozinha: **Iniciar** (o cupom sai na impressora) e depois **Marcar pronto**.
4. Atendente: **Confirmar retirada** e receber.
5. O celular do cliente recebe as mensagens no WhatsApp (recebido, em preparo, pronto).

**Tem que dar certo:** pedido chega, cupom sai, mensagens chegam, pedido termina em **Concluídos**.

### 2. Retirada com refrigerante acrescentado pela Frente
1. Atendente: **Lançar pedido** › **Retirada**, com um lanche.
2. Cozinha: **Iniciar**.
3. Caixa: **Frente de caixa** › **Contas para receber** › toque no pedido › **Acrescentar item do cardápio** › um refrigerante.
4. Confira: o item aparece em "Lançado pelo caixa (nome)", com a hora, e o total muda. O refrigerante não vai para a cozinha.
5. Toque em **Tirar** no refrigerante, com o motivo, e acrescente de novo.
6. Cozinha: **Marcar pronto**. Caixa: **Receber e entregar**, com **Imprimir comprovante** marcado.

**Tem que dar certo:** o cupom sai com o refrigerante; o total certo; o lanche foi para a cozinha e o refrigerante não.

### 3. Mesa com dois garçons e serviço
1. Administrador: Configurações › **Mesa** › ligar **Cobrar serviço na conta da mesa**, 10%, **Já vem incluído** › **Salvar alterações**. Só depois de todos os celulares recarregados.
2. Garçom 1: abrir a mesa (nome do cliente), lançar um lanche e uma bebida › **Enviar para a cozinha**. A bebida já aparece em **Prontos para servir**.
3. Cliente: pelo QR da mesa, com a palavra-chave, pedir mais uma bebida.
4. Garçom 2 (iPhone): lançar mais um item na mesma mesa.
5. Cozinha: **Iniciar** e **Marcar pronto**. Os garçons recebem "Mesa …: pronto para servir" e tocam em **Marcar como servido**.
6. Garçom 1: **Fechar conta**. A linha mostra "Serviço (10%): R$ … · consumo R$ …".
7. Tocar em **Retirar serviço** e depois em **Incluir serviço**.
8. **Dividir a conta** em 2: uma parte no Pix, outra em dinheiro com troco › **Confirmar pagamento e liberar mesa**.
9. Abra outra mesa e teste **Mandar para o caixa** e **Desfazer**. Mande de novo: o caixa recebe o aviso com som e recebe a mesa em **Contas para receber**. Ao mesmo tempo, o garçom tenta fechar a conta: o botão mostra "Em recebimento no caixa (nome)".

**Tem que dar certo:** nenhum "A conta mudou"; o serviço entra e sai; a mesa fica livre; o serviço aparece por garçom em **Relatórios › Equipe**.

### 4. Receber várias contas juntas
1. Atendente: lançar duas retiradas pequenas. Cozinha: deixar as duas prontas.
2. Caixa: **Contas para receber** › **Receber várias juntas** › marcar as duas › **Receber juntas (2) · R$ …**.
3. Receber parte no Pix e o resto em dinheiro, com troco.

**Tem que dar certo:** as duas contas baixadas; sai o comprovante de cada uma e um resumo; o troco fica numa conta só.

### 5. Entrega com troco
1. Cliente: pelo cardápio online, um pedido de **entrega**, em dinheiro, com troco para R$ 50,00.
2. Cozinha: **Iniciar** e **Marcar pronto**. O celular do motoboy avisa.
3. Motoboy: aba **Para sair** › tocar no pedido › **Sair para entrega**. O cartão mostra "levar R$ X de troco".
4. Motoboy: aba **Em rota** › **Finalizar entrega** › **Valor recebido em dinheiro** R$ 50,00 › conferir o troco › **Confirmar entrega e recebimento**.
5. Faça também um pedido pago antes (Lançar pedido › **Já foi pago**): o motoboy vê "Não cobrar".

**Tem que dar certo:** "Pedido #N entregue"; o dinheiro aparece em **Seu caixa** do motoboy; o cliente recebe as mensagens de saiu e entregue; o pago antes não entra na bolsa.

### 6. Convênio
1. Use um conveniado que já existe. Se criar um só para o teste (Convênios › **Novo convênio**), desative no fim: lápis › desligar **Convênio ativo**.
2. Caixa: venda na Frente de caixa com esse cliente, na forma **Convênio**.
3. Garçom: feche uma mesa pequena também no Convênio.
4. Convênios › **Extrato**: as duas compras aparecem. Teste **Enviar no WhatsApp**.
5. **Receber pagamento** do valor em aberto, em dinheiro.

**Tem que dar certo:** compras no extrato; recebimento baixa o valor; "Em aberto" volta a R$ 0,00.

### 7. Cancelamento
1. Pedido ainda não pago: abrir o pedido › **Cancelar** › motivo › **Cancelar pedido**. O cliente recebe o motivo no WhatsApp.
2. Pedido já pago (Pix): cancelar. A janela avisa que o pagamento será estornado no caixa.
3. Venda da Frente de caixa: Movimentações › toque na venda › **Desfazer venda**, com o motivo.
4. Mesa: em Comandas, **Tirar da conta** um item com motivo.

**Tem que dar certo:** os estornos saem do caixa certo; a venda desfeita mostra quem desfez e o motivo.

### 8. Correção de pagamento
1. Faça uma venda no débito.
2. Movimentações › toque no lançamento › **Corrigir pagamento** › troque para crédito (ou para outro caixa) › motivo.
3. Administrador: dê um desconto com motivo. Depois, uma pessoa sem permissão de desconto tenta "Cobrar outro valor": aparece "Seu acesso não permite dar desconto…".

**Tem que dar certo:** a forma e o caixa corrigidos; o valor original continua registrado; quem não pode dar desconto é recusado.

### 9. Fechamento às cegas
1. Feche primeiro as bolsas do motoboy e dos garçons, uma por vez, contando com cada um.
2. A pessoa no perfil **Caixa** fecha a gaveta: Caixas › **Fechar caixa**. A janela não mostra o saldo esperado.
3. Informe de propósito um valor errado em **Dinheiro contado**. Aparece "A contagem de … não bateu. Conte de novo (tentativa 1 de 3)…".
4. Reconte e informe o valor certo. Informe **Crédito no extrato** e **Débito no extrato**. Toque em **Fechar …**.
5. Repasse ao cofre, se for o caso.

**Tem que dar certo:** o caixa fecha; o aviso mostra "sem diferença" ou a diferença com o motivo; Movimentações dessa pessoa mostra só os lançamentos do dia, sem totais.

### 10. Sem internet por 1 minuto
1. No celular do Garçom 1, desligar o Wi-Fi e os dados.
2. Em até 15 segundos, a faixa vermelha "Sem conexão. As informações podem estar desatualizadas desde HH:MM." aparece, com **Tentar agora**.
3. Tocar num botão (ex.: lançar um item). Aparece "Sem conexão com a internet. Nada foi enviado. Confira a rede e tente novamente.".
4. Depois de 1 minuto, religar. Aparece "Conexão restabelecida. Informações atualizadas às HH:MM.".
5. Repetir o envio. O item entra uma vez só.

**Tem que dar certo:** nada é enviado sem rede; nada entra em dobro depois.

### 11. Aviso no celular com a tela apagada (Android)
1. Samsung e Motorola: tocar em **Testar em 10 segundos** e abrir outro aplicativo. Em 10 segundos, a notificação chega. Ao tocar nela, o sistema volta.
2. Bloquear a tela. Alguém marca um pedido como pronto. Desbloquear.
3. O aviso chega **ao desbloquear**. É o limite desta versão, não é defeito.
4. Com **Manter a tela acesa** marcado, a tela não apaga e o aviso chega na hora.
5. iPhone: o aviso só chega com o app aberto na tela.

**Tem que dar certo:** o aviso chega com a tela acesa; com a tela bloqueada, chega ao desbloquear.

## 4. Fechar o teste

1. Concluir ou cancelar os pedidos abertos e fechar as mesas.
2. Fechar todos os caixas e o dia.
3. Conferir **Histórico de fechamentos**, **Movimentações** (Entradas − Saídas = Consolidado) e **Relatórios**.
4. Deixar para o primeiro dia:
   - serviço da mesa **desligado** (o dono liga depois, `GUIA-PRIMEIRA-CONFIGURACAO.md`, seção 10);
   - taxa e prazo das formas como o dono quer;
   - horário da loja certo;
   - cada pessoa no perfil que vai usar;
   - convênio de teste desativado, se foi criado.

## 5. Tem que dar certo (para o GO do caixa zerado)

O dono marca cada item. Com todos marcados, pode dar o GO.

- [ ] Todos entraram com o próprio usuário e viram o menu certo.
- [ ] O pedido do cardápio online chegou, com som e cupom.
- [ ] Os pedidos passaram por Novos, Em preparo, Pronto e Concluídos.
- [ ] A Frente de caixa vendeu e acrescentou item pronto numa retirada.
- [ ] A mesa com dois garçons e serviço fechou sem "A conta mudou".
- [ ] Várias contas foram recebidas juntas.
- [ ] A entrega com troco foi finalizada, e o dinheiro entrou na bolsa do motoboy.
- [ ] O convênio registrou e recebeu.
- [ ] Os cancelamentos e a correção de pagamento saíram do caixa certo.
- [ ] Quem não pode dar desconto foi recusado.
- [ ] O fechamento às cegas pediu nova contagem e fechou.
- [ ] Sem internet, nada foi enviado; com a volta, nada entrou em dobro.
- [ ] Os celulares receberam o aviso de teste e os avisos de pronto.
- [ ] A impressora imprimiu o cupom do pedido, da cozinha, da Frente de caixa e da conta da mesa.
- [ ] O WhatsApp mandou as mensagens ao cliente.
- [ ] Todos os caixas fecharam, e as diferenças têm explicação.

**Não são motivo para voltar a publicação** (`PLANO-DE-PUBLICACAO.md`, 4.4): WhatsApp desconectado, impressora, um texto errado, uma tela fora do lugar, aviso que não toca com a tela bloqueada. Corrija ou contorne.

**São motivo para parar e falar com o dono antes do GO:** dinheiro no caixa errado sem explicação, pagamento em dobro, pedido sumido, pessoa com acesso a mais ou a menos, caixa que não fecha.

## 6. O que anotar se der errado

Para cada problema, uma linha:

| Quem | Função e aparelho | O que fazia | Em qual tela | Mensagem que apareceu | Pedido ou mesa | Hora | Foto |
|---|---|---|---|---|---|---|---|
| | | | | | | | |
| | | | | | | | |
| | | | | | | | |

- **Tire foto da tela** com a mensagem, antes de tocar em qualquer coisa.
- Anote a mensagem exata, com as palavras da tela.
- Diga se aconteceu de novo ao repetir.
- Não repita uma cobrança sem conferir antes em Pedidos › Concluídos ou em Movimentações.
