# Fomito · Perguntas que o dono ainda precisa responder

| | |
|---|---|
| Nome da branch | Desde 07/12 a branch `qualidade` se chama **`lucas`** (decisão do Lucas). As situações abaixo mantêm o nome da época. |
| Situação | Lista para o dono, em 07/12/2026, com a branch `qualidade` em `e211364` (Etapas 3, 4 e 5 e Lote 3 completo; 688 testes). **Acréscimo depois do PR #35:** a `main` está em `30fbea2` desde 06/12 às 18:34; a candidata é a `da85504` (847 testes). Itens novos 29 a 32 (seção E). **Atualização da publicação (07/12, tarde):** a versão a publicar é a `qualidade` em `e797d8a` (975 testes); **o Miguel faz o deploy** e roda o caixa zerado com o agente Claude dele, com o GO do dono em cada passo; janela de manhã, antes de abrir. Passo a passo em `PACOTE-PUBLICACAO.md`. Itens de publicação revistos (15, 17, 19 a 22 e 29 a 32) e novos 33 e 34 (seção F) |
| De onde vieram | `RELATORIO-MUDANCAS.md` (revisões finais e lotes 6b, 6c, 10b e 10c; "Pontos para o dono decidir"), `ETAPA4-PLANO-TECNICO.md`, `ETAPA5-PLANO-TECNICO.md` ("A confirmar com o dono"), `PLANO-DE-PUBLICACAO.md` (decisões D4 a D23), `ensaio/ENSAIO-CAIXA-ZERADO-LOCAL.md` e `PROPOSTA-CATEGORIAS-CARDAPIO.md` |
| Como responder | Basta o número e a letra da opção (ex.: "1B, 2A, 5A"). Cada resposta vai para o `PLANO-CAIXA-E-CONFIGURACOES.md`, como as outras decisões |

Nenhuma destas perguntas impede o sistema de funcionar. Sem resposta, ele sai **como está hoje**, descrito em cada item. Nos guias de operação, o que depende delas está marcado "(pode mudar: decisão do dono pendente)".

**Recomendação** é a sugestão de quem preparou o sistema. Não é decisão.

## Resumo

| Nº | Pergunta | Hoje, sem resposta | Recomendação | Quando |
|---:|---|---|---|---|
| 1 | Tirar item já servido da mesa deve pedir "Cancelar pedidos e mesas"? | Basta a tela Comandas | B: pedir a permissão | Antes de publicar |
| 2 | O perfil Gerente fica com o Cardápio (pode mudar preços)? | Fica | Tirar, se o gerente não cuida do cardápio | Antes de ligar alguém ao Gerente |
| 3 | Quem tem limite pode corrigir um pedido com desconto maior dado pelo administrador? | Não pode diminuir | A: manter travado | Pode ficar para depois |
| 4 | Desconto em R$ do administrador pode crescer em % quando o pedido é editado para menos? | Pode | B: travar | Antes de publicar |
| 5 | Formas de pagamento, modo da taxa e "Formas que entram aqui" só com o administrador? Taxa fixa até R$ 10,00? | Só o administrador; até R$ 10,00 | A: confirmar | Antes de publicar |
| 6 | "Já foi pago" reenviado com outro caixa ou valor: travar os campos? | Devolve o pedido já registrado | A: manter | Pode ficar para depois |
| 7 | Perfil com desconto e limite em branco: sem limite ou sem desconto? | Sem limite | B: exigir o número | Antes de publicar |
| 8 | "Pago no app" em pedido lançado antes da publicação | Não aparece | A: manter | Pode ficar para depois |
| 9 | Primeira configuração: taxas reais, modo da taxa, serviço da mesa, perfis da equipe | Tudo neutro (taxa 0, serviço desligado) | Preencher antes do primeiro dia | Antes do primeiro dia |
| 10 | Repasse: comprovante para todos e motivo obrigatório | Os dois valem | Manter | Pode ficar para depois |
| 11 | Caixa escolhido em Movimentações não fica lembrado | Volta a "todos" | Manter | Pode ficar para depois |
| 12 | Detalhes de tela (lápis, Situação em duas linhas, chips, tablet) | Como está | Manter | Pode ficar para depois |
| 13 | Correção de valor no relatório de descontos | Não entra | Manter agora; entrar depois | Depois da publicação |
| 14 | Item servido pelo caixa e tirado depois: estoque não volta | Não volta | Resolver com o estoque (2ª versão) | Segunda versão |
| 15 | Data da publicação | ✅ Janela decidida: **de manhã, antes de abrir** (seção 26). Dia ainda não marcado | Combinar o dia com o Miguel | Antes de publicar |
| 16 | Senha mínima de 4 caracteres e conta sem trava | Publicar assim | Aceitar agora, corrigir logo depois | Antes de publicar |
| 17 | Repositório público no GitHub | Público, **provisoriamente**; o Miguel vai voltar para privado | Privado logo depois da publicação, com a `main` protegida pelo CI | Logo depois de publicar |
| 18 | Nota fiscal (NFC-e): resposta do contador | Sem resposta | Perguntar já | Antes de publicar |
| 19 | Mensagem automática a clientes sumidos | ✅ **Adiada** (07/12): trava `REATIVACAO_AUTOMATICA = false` no código; nada é enviado sozinho | — | Resolvida |
| 20 | Suporte no primeiro dia | ✅ **Contato fixo: WhatsApp do Miguel** (seção 26) | — | Resolvida |
| 21 | Combinados com o Miguel | ✅ Quem publica: **o Miguel** (seção 26). Falta ele confirmar por escrito o congelamento da `main` e o dia | Confirmar por escrito | Antes de publicar |
| 22 | Sugestões do ensaio do caixa zerado | ✅ **Aplicadas** no roteiro | — | Resolvida |
| 23 | Sugestões de nome e destaque no cardápio | Não aplicadas | Opcional | Quando quiser |
| 29 | Confirmar com o Miguel qual serviço publica a `main` e o commit da produção | Não se sabe | O Miguel confirma no Render (`PACOTE-PUBLICACAO.md`, 1.2) | Já |
| 30 | Próximo merge na `main` | ✅ **Decidido:** o próximo merge é o da publicação, feito pelo Miguel com o seu GO, no dia marcado | O Miguel confirma por escrito que nada entra na `main` até lá | Já |
| 31 | Branch do Neon anterior a 18:34 de 06/12 | Não existe | Criar, se o Neon tiver recebido a `30fbea2` (a confirmar) | Depois do item 32 |
| 32 | Conferência só de leitura no Neon | Não feita | **O Miguel roda** (ou o agente dele) e envia o resultado (`PACOTE-PUBLICACAO.md`, 1.3) | Já |
| 33 | Render no plano gratuito | Gratuito (o serviço dorme sem acesso) | Decidir se publica assim ou com plano pago | Antes de publicar |
| 34 | Ensaio do caixa zerado na cópia fresca do Neon | Feito só na cópia local | Decidir se o Miguel faz antes do dia ou se fica dispensado | Antes de publicar |

---

## A. Perguntas das revisões finais (Etapas 4 e 5 e Lote 3C)

### 1. (Etapa 4) Tirar item já servido da mesa deve pedir "Cancelar pedidos e mesas"?

**Contexto.** Na conta da mesa, a lixeira **Tirar da conta** tira um item, com quantidade e motivo. Hoje basta a pessoa ter a tela **Comandas**, mesmo com o item já servido. Tirar item servido diminui a conta: na prática, é um desconto sem limite, dado sem a permissão de desconto. O motivo e quem fez ficam registrados.

Nos perfis prontos isso não muda nada, porque Atendente, Caixa e Gerente já têm "Cancelar pedidos e mesas". Só pesa num perfil que o dono criar com Comandas e sem essa permissão.

Achado junto: nesse mesmo perfil, os botões **Cancelar este pedido** e **Cancelar a comanda** aparecem na mesa, mas o sistema recusa, porque eles pedem "Cancelar pedidos e mesas". O certo é o botão nem aparecer.

**Opções.**
- **A.** Manter: basta Comandas.
- **B.** Pedir "Cancelar pedidos e mesas" para tirar item **já servido**. Item que ainda não saiu continua só com Comandas.
- **C.** Pedir a permissão para tirar qualquer item.

**Recomendação.** B, e esconder os botões de cancelar de quem não tem a permissão.

**Se não responder.** Fica A: quem tem Comandas tira qualquer item, servido ou não.

### 2. (Etapa 4) O perfil Gerente fica com o Cardápio?

**Contexto.** O perfil pronto **Gerente** tem todas as telas menos Equipe e Configurações, com desconto até 10%. Isso inclui o **Cardápio**. Quem muda o preço de um item pode vender mais barato sem passar pelo limite de desconto.

**Opções.**
- **A.** Manter o Cardápio no Gerente.
- **B.** Tirar o Cardápio do Gerente. O dono faz isso sozinho em Equipe › Perfis › Gerente › Editar, sem mudar o sistema.
- **C.** Criar uma permissão só para mudar preço, separada do resto do cardápio. Exige programação.

**Recomendação.** B, se o gerente não precisa cuidar do cardápio no dia a dia. Se precisar, A, conferindo de vez em quando quem mexeu.

**Se não responder.** Fica A: o Gerente muda preços.

### 3. (Etapa 4) Correção num pedido com desconto maior dado pelo administrador

**Contexto.** O limite de desconto vale sobre a venda inteira, somando as correções. Exemplo: o administrador deu 30% num pedido de R$ 100 (o cliente pagou R$ 70). Depois, o gerente (limite de 10%) precisa corrigir o pagamento para R$ 68. Hoje ele não consegue: o desconto total ficaria em 32%, acima dos 10% dele. Corrigir para cima continua livre.

**Opções.**
- **A.** Manter travado: só o administrador corrige para baixo esse pedido.
- **B.** Deixar quem tem limite corrigir até o limite dele **sobre o valor já autorizado** (no exemplo, até 10% de R$ 70).

**Recomendação.** A, por ser raro e seguro. Se acontecer com frequência, B.

**Se não responder.** Fica A. A mensagem é "O desconto passa do seu limite…", e o administrador faz a correção.

### 4. (Etapa 4) Desconto em R$ do administrador quando o pedido é editado para menos

**Contexto.** Quando quem tem limite dá um desconto em R$, o sistema guarda o limite. Se alguém editar o pedido para menos e o desconto passar desse limite, a edição para com "Remova ou altere o desconto antes de editar o pedido: ele passaria do limite de 10%.". O desconto do administrador não tem limite em %. Exemplo: ele dá R$ 20 num pedido de R$ 100 (20%). O atendente edita o pedido para R$ 40, e os mesmos R$ 20 passam a ser 50%. Hoje isso passa; só trava se o desconto ficar maior que o novo total. A edição só é possível em pedido novo, ainda não iniciado e não pago.

**Opções.**
- **A.** Manter: o desconto em R$ do administrador fica, qualquer que seja o novo total.
- **B.** Travar como no desconto de quem tem limite: se o % aumentar, pedir para remover ou refazer o desconto antes de editar.
- **C.** Ao editar, converter o desconto do administrador para o mesmo %.

**Recomendação.** B: é a mesma regra que a equipe já conhece, e o desconto volta a passar pelo administrador.

**Se não responder.** Fica A.

### 5. (Etapa 5) Quem mexe nas formas de pagamento, no modo da taxa e nas "Formas que entram aqui"

**Contexto.** A permissão **Configurações** pode ser dada a quem não é administrador. Mas a forma de pagamento decide em qual caixa o dinheiro entra e quanto sai de taxa. Na revisão final, ficou a opção mais segura até o dono decidir:
- criar e editar **formas de pagamento** e mudar **Como mostrar a taxa**: só o administrador. A aba nem aparece para os outros;
- **Formas que entram aqui**, no cadastro de cada caixa: só o administrador. Os outros veem "As formas de pagamento que entram neste caixa são escolhidas pelo administrador.", e o caixa que eles criam começa sem receber nada;
- **taxa fixa por venda**: no máximo R$ 10,00 (antes, R$ 100,00);
- **Serviço da mesa** e **Entrega** continuam com quem tem Configurações.

**Opções.**
- **A.** Confirmar como está: formas, modo da taxa e "Formas que entram aqui" só com o administrador; taxa fixa até R$ 10,00.
- **B.** Liberar para quem tem Configurações. A mudança no sistema é pequena (trocar a guarda de quatro rotas e da tela).
- **C.** Criar uma permissão própria, "Formas de pagamento e taxas", para dar só a quem o dono quiser. Exige mais programação.
- Sobre a taxa fixa: manter R$ 10,00 ou voltar a R$ 100,00. As maquininhas costumam cobrar centavos por venda, então R$ 10,00 já sobra.

**Recomendação.** A agora. Se o gerente precisar cuidar das maquininhas, C depois.

**Se não responder.** Fica A.

### 6. (Lote 3C) "Já foi pago" reenviado com outro caixa ou valor recebido

**Contexto.** No Lançar pedido › **Já foi pago**, se o envio fica sem resposta e a pessoa toca de novo, o sistema reconhece o mesmo envio e não lança em dobro. Se, antes de tocar de novo, ela trocar o **caixa** ou o **valor recebido**, o sistema devolve o pedido que já tinha registrado, com o caixa antigo, e avisa: "Já estava registrado (#N às HH:MM; pagamento registrado no caixa …). Confira antes de lançar de novo.". A troca é ignorada. Trocar a forma ou os itens conta como pedido novo. No recebimento do convênio vale o mesmo para o caixa, o valor entregue e a observação.

**Opções.**
- **A.** Manter: não há pedido nem pagamento em dobro, e o aviso diz em qual caixa ficou. Se estiver errado, corrige-se em Movimentações › Corrigir pagamento.
- **B.** Travar o caixa e o valor recebido depois de um "sem resposta": a pessoa só pode tocar de novo igual, ou fechar a janela.

**Recomendação.** A, explicando à equipe (está no guia do Atendente e Caixa).

**Se não responder.** Fica A.

### 7. (Etapa 4) Perfil com desconto e o limite em branco

**Contexto.** Em Equipe › Perfis, com "Dar desconto ou acréscimo" marcado, aparece **Desconto e acréscimo: até __ %**. Hoje, em branco quer dizer **sem limite em %** (a tela diz "Em branco: sem limite em %."). O risco é o dono marcar a permissão, esquecer o número e liberar desconto de até 100%. Nos perfis prontos não pesa: o Gerente tem 10% e os outros não dão desconto. O limite só da pessoa, em branco, segue o do perfil.

**Opções.**
- **A.** Manter: em branco é sem limite.
- **B.** Exigir o número para salvar. Quem quiser sem limite escreve 100.
- **C.** Em branco é 0%: a pessoa só dá acréscimo.

**Recomendação.** B: ninguém fica sem limite por esquecimento.

**Se não responder.** Fica A.

### 8. (Etapa 5) "Pago no app" em pedido lançado antes da publicação

**Contexto.** "Pago no app" (pedido de outro aplicativo, já pago lá) aparece no "Já foi pago" e no botão **Pagamento** só de pedidos lançados pela loja no painel. A partir desta versão, esses pedidos ganham uma marca (`painel`). Pedidos lançados antes não têm a marca e recebem "Pago no app só vale para pedidos de outros apps lançados pela loja no painel.". Só afeta pedidos abertos na hora da publicação. Como o caixa zerado apaga os pedidos de teste, na prática não sobra nenhum.

**Opções.**
- **A.** Manter.
- **B.** Aceitar "Pago no app" em qualquer pedido antigo, inclusive os do cardápio online. O sistema não sabe distinguir os antigos do painel dos do cardápio.

**Recomendação.** A.

**Se não responder.** Fica A.

## B. Primeira configuração (antes do primeiro dia)

### 9. Taxas, modo da taxa, serviço da mesa e perfis da equipe

**Contexto.** A publicação é "neutra": as formas entram com taxa 0 e prazo 0, o serviço da mesa desligado, "Vale-refeição" e "Pago no app" desligadas, e cada atendente no perfil "Atendente" com o acesso de hoje. Nada disso muda sozinho.

**O que o dono precisa decidir e cadastrar:**
- taxa (%) e taxa fixa de cada maquininha e do Pix, e o prazo em dias corridos ou úteis (Configurações › Pagamentos);
- **Como mostrar a taxa**: lançar a saída a cada venda (o saldo bate com o extrato; é o padrão) ou só nos relatórios;
- ligar ou não "Vale-refeição" e "Pago no app";
- serviço da mesa: cobrar ou não, o percentual, "Já vem incluído" ou "Só entra se o garçom incluir" e **o dia de ligar**, só depois de todos os celulares dos garçons atualizados;
- quem fica em cada perfil (Atendente, Gerente, Caixa ou outro) e o limite de desconto de cada um.

**Recomendação.** Cadastrar as taxas e os perfis no dia da publicação, depois do caixa zerado e antes do primeiro dia. Ligar o serviço da mesa só depois de conferir os celulares.

**Se não responder.** O sistema funciona sem taxa (o caixa fica com o valor bruto), sem serviço da mesa e com todos os atendentes no perfil "Atendente".

## C. Pontos abertos das Etapas 1, 2 e 3

### 10. Repasse: comprovante para todos e motivo obrigatório

**Contexto.** A janela nova de repasse mostra o campo de **comprovante** para todos (antes, o atendente não tinha o campo, e o caixa que exige comprovante travava o repasse dele). E o **motivo** passou a ser obrigatório, pela decisão de 05/12 ("sempre com motivo e registro de quem fez").

**Opções.** A: manter os dois. B: comprovante só para o administrador. C: motivo opcional.

**Recomendação.** A.

**Se não responder.** Fica A.

### 11. Caixa escolhido em Movimentações não fica lembrado

**Contexto.** Em Movimentações, o filtro de caixa volta a "todos os caixas" quando a pessoa sai da página. Os outros filtros (período, tipo, busca) ficam lembrados.

**Opções.** A: manter. B: lembrar também o caixa.

**Recomendação.** A, porque abrir com todos os caixas evita esquecer um.

**Se não responder.** Fica A.

### 12. Detalhes de tela da página Caixas e do Histórico de fechamentos

**Contexto e opções.**
- Em notebook (até 1536 px), o botão **Editar** aparece só com o lápis. Com o texto, a coluna precisa de mais espaço.
- A situação do caixa aparece em duas linhas ("Aberto" e, embaixo, "desde 07:30"), em vez da etiqueta única decidida antes.
- Em telas de 1280 px, o último chip do filtro **Resultado** ("Com sobra") desce para a segunda linha. Para caber, seria preciso encurtar um texto ou trocar os chips por uma lista.
- Tablet (761 a 1279 px) ficou fora do pedido: a tabela pode rolar para o lado.

**Recomendação.** Manter tudo como está.

**Se não responder.** Fica como está.

### 13. Correção de valor no relatório de descontos

**Contexto.** Corrigir o valor de um pagamento muda o que o cliente pagou, mas essa diferença não entra no total de "Descontos e acréscimos". Ela aparece em Movimentações, nos filtros "Corrigidos" e "Com ajuste de valor". Era assim antes, para entrega e retirada.

**Opções.** A: manter. B: contar a diferença da correção também no relatório de descontos.

**Recomendação.** A para publicar; B depois da publicação.

**Se não responder.** Fica A.

### 14. Item servido pelo caixa e tirado depois

**Contexto.** O item que o caixa acrescenta na conta já entra como servido. Se for tirado da conta depois, o estoque não volta (é a regra para item servido). Como o estoque está desligado até a segunda versão, hoje isso não tem efeito.

**Recomendação.** Resolver junto com o estoque, na segunda versão.

**Se não responder.** Fica como está.

## D. Publicação

### 15. Data, horário e duração da janela

**Contexto.** A publicação, o teste com a equipe e o caixa zerado levam cerca de 4 horas, com a loja fechada e o caixa do dia fechado. Falta o horário de funcionamento da loja para escolher a janela (`PLANO-DE-PUBLICACAO.md`, D4).

**Recomendação.** Um dia de pouco movimento, depois do fechamento, com o Miguel disponível.

**Se não responder.** A publicação não acontece.

**Situação (07/12).** Janela **decidida**: de manhã, antes de abrir, com publicação, teste com a equipe e caixa zerado antes da abertura (`PLANO-CAIXA-E-CONFIGURACOES.md`, seção 26). Falta só **o dia**, a combinar com o Miguel. Começar pelo menos 4 horas antes de abrir (`PACOTE-PUBLICACAO.md`, seção 2).

### 16. Senha mínima de 4 caracteres e conta da equipe sem trava

**Contexto.** A senha da equipe pode ter 4 caracteres, inclusive a do administrador, e a conta não trava depois de várias tentativas erradas (D9).

**Opções.** A: publicar assim e aceitar o risco. B: corrigir antes (senha maior e trava por tentativas).

**Recomendação.** A, com senhas fortes para o administrador e o gerente, e B logo depois da publicação.

**Se não responder.** Fica A, e o aceite de risco precisa ficar registrado.

### 17. Repositório público no GitHub

**Contexto.** O repositório `HenriqueSant2704/Fomito` é público: qualquer pessoa vê o código (D8). Não há senha nele, mas, para um produto vendido, o certo é privado.

**Recomendação.** Combinar com o Henrique e tornar privado antes do primeiro cliente pagante.

**Se não responder.** Continua público.

**Situação (07/12).** O repositório está público **provisoriamente**, e o Miguel vai voltar para privado. No `PACOTE-PUBLICACAO.md` (seção 5), isso vem logo depois da publicação, junto com a proteção da `main` pelo CI ("Require status checks to pass" com o check **Testes**). Com o repositório privado, o Lucas precisa continuar com acesso de leitura para ver os PRs.

### 18. Nota fiscal (NFC-e)

**Contexto.** O Fomito não emite nota (D11). Falta o contador dizer como a loja emite hoje (outro sistema ou maquininha) e se pode começar assim.

**Recomendação.** Perguntar ao contador antes de marcar a data.

**Se não responder.** A loja continua emitindo como emite hoje, fora do Fomito.

### 19. Mensagem automática a clientes sumidos

**Contexto.** O sistema pode mandar, pelo WhatsApp, uma mensagem a clientes que não pedem há um tempo. A política de privacidade ficou para depois da publicação (D12). Na cópia de 02/12, a mensagem estava desligada; falta conferir no Neon.

**Opções.** A: deixar desligada até haver a política. B: ligar já.

**Recomendação.** A.

**Se não responder.** Fica como estiver no Neon.

**Situação (07/12). Resolvida:** a mensagem automática foi **adiada** pelo dono. O servidor tem a trava `REATIVACAO_AUTOMATICA = false` (`src/reativacao.js`): a rodada de hora em hora não envia nada, mesmo com a opção ligada no banco. O envio manual pela aba Reativar continua (`PLANO-DE-PUBLICACAO.md`, 1.6).

### 20. Suporte no primeiro dia

**Contexto.** **Ajuda e suporte** mostra o WhatsApp do Miguel (o padrão). Falta confirmar quem atende a equipe no primeiro dia e em que horário.

**Recomendação.** O Miguel, no horário da loja, nos primeiros dias. Se for outra pessoa, trocar o contato em Configurações.

**Se não responder.** A equipe chama o Miguel.

**Situação (07/12). Resolvida:** o contato de "Ajuda e suporte" **fica fixo** no WhatsApp do Miguel e só muda por mudança no sistema (seção 26).

### 21. Combinados com o Miguel

**Contexto.** Antes do dia é preciso combinar com o Miguel (D13 e D17):
- não subir nada na `main` de dois dias antes da publicação até o fim do caixa zerado;
- a lista do que ele subiu desde 02/12, para juntar na `qualidade`;
- se ele quer o estoque ligado (`ESTOQUE=1`) no serviço "Teste" do Render;
- o acesso de escrita da conta do dono no GitHub (D5);
- depois do PR #35: o congelamento de novo, o serviço e o commit da produção (item 29) e o próximo merge na `main` (item 30).

**Recomendação.** Combinar tudo na mesma conversa, por escrito.

**Se não responder.** A publicação não acontece.

**Situação (07/12).** Decidido depois da conversa com o Miguel: **o Miguel faz o deploy desta versão** (a conta do Render é gratuita e não é compartilhada) e roda o **caixa zerado com o agente Claude dele**, com o seu GO em cada passo e o seu "pode seguir" antes do bloco valendo (seção 26). Com isso, o acesso de escrita da sua conta no GitHub (D5) deixa de ser necessário para a publicação. O estoque continua desligado em produção; no Teste, o Miguel decide. Falta o Miguel confirmar **por escrito**: o congelamento da `main` até o fim do caixa zerado e o dia da publicação. O que ele faz, passo a passo: `PACOTE-PUBLICACAO.md`.

### 22. Sugestões do ensaio do caixa zerado

**Contexto.** O ensaio local passou. Ele deixou três sugestões para o roteiro (`ensaio/ENSAIO-CAIXA-ZERADO-LOCAL.md`, 5.1):
- parar o bloco se um marcador de texto (data e hora do GO, nome de quem autorizou) ficar sem preencher. Hoje ele grava o texto do marcador;
- parar se algum caixa tiver como destino o "Histórico do caixa antigo";
- explicar no Z5 que a rodada a seco avança em 1 um contador interno, sem efeito.

**Recomendação.** Aplicar as três antes do ensaio final.

**Se não responder.** O roteiro roda como está (é seguro, mas os dois primeiros casos passariam sem aviso).

**Situação (07/12). Resolvida:** respondida (aplicar as três) e aplicada no roteiro na branch `cadastro`, já na `qualidade`. O ensaio final de 07/12 testou as recusas novas (`ensaio/ENSAIO-FINAL-CAIXA-ZERADO-0712.md`, 4.3). Ver `RELATORIO-MUDANCAS.md`, "Cadastro com código e roteiro (07/12)".

### 23. Sugestões de nome e destaque no cardápio (opcional)

**Contexto.** A proposta das 6 categorias foi aprovada. Ficaram sugestões que não mudam nenhuma categoria (`PROPOSTA-CATEGORIAS-CARDAPIO.md`, 3.2 e 3.3):
- nomes: "Lanche Churrasco Cheddar" e "Lanche Churrasco ao Queijo", "Energético Monster 473 ml" e "Energético TNT 473 ml", e indicar a promoção no Hambúrguer Caseiro;
- destaque "Mais pedido": manter um só entre Chapa Burguer #3 e Brasa Burguer #3 e avaliar marcar a Jantinha M.

**Recomendação.** Opcional. O dono muda pelo painel quando quiser.

**Se não responder.** Fica como está.

---

## E. Depois do PR #35 (06/12, 18:34)

**O que é certo:** a `main` recebeu o PR #35 (`30fbea2`) às 18:34 de 06/12. **O que o Miguel disse:** ele não alterou a produção, só o serviço Teste do Render. **O que não se sabe:** qual serviço do Render publica a `main` e qual commit a produção roda. O `render.yaml` diz que o serviço "fomito" publica a `main` sozinho, mas a produção pode estar em outro branch ou com o publicar automático desligado no painel. `PLANO-DE-PUBLICACAO.md`, quadro do início e 1.8.

### 29. Confirmar com o Miguel qual serviço publica a `main` e o commit da produção

**Contexto.** O plano tem dois caminhos. Com a produção na `d29f3b4`, vale o caminho original. Com a produção na `30fbea2`, vale o caminho novo, e a `30fbea2` subiu sem backup, sem caixa zerado e sem as variáveis novas. Também é preciso saber qual banco o serviço Teste usa: se for o Neon da produção, o Neon recebeu a `30fbea2` mesmo com a produção parada na `d29f3b4`.

**Recomendação.** Pedir ao Miguel, por escrito: o serviço e o branch de produção no Render, se o publicar automático está ligado, o commit do último deploy e o banco do serviço Teste. Conferir no painel do Render (Settings › Branch e Auto-Deploy; Events).

**Se não responder.** A próxima publicação não tem como ser planejada com segurança.

**Situação (07/12).** Continua aberta. Está no `PACOTE-PUBLICACAO.md` (1.2) como o primeiro passo do Miguel antes do dia. O banco do Teste também decide o item 1.6 do pacote: o Teste só passa para a `qualidade` com um banco separado do da produção.

**Atualização (07/12).** O Lucas confirmou que o servidor Teste usa **banco separado** do da produção. O Teste publica a branch `sistema-real`, que o Miguel mantém igual à `qualidade` (em 07/12, `0e171d8`). O item 1.6 do pacote está atendido quanto ao banco. Continua aberto saber qual commit a produção roda: a `main` recebeu a `qualidade` de 06/12 (`c4298ad`) pela PR #36, em 07/12. O cardápio do Teste ainda está nas 15 categorias, porque as 6 categorias são dado e não código (D15: aplicar pelo painel, passo a passo A a E do `RELATORIO-MUDANCAS.md`).

### 30. Combinar o próximo merge na `main`

**Contexto.** Se o Miguel estiver certo, a `main` está à frente da produção. Um deploy da `main` na produção, manual ou automático, publicaria a `30fbea2` sem backup, sem caixa zerado, sem as variáveis novas e sem o teste com a equipe. O congelamento combinado também foi quebrado pelo PR #35.

**Recomendação.** Combinar com o Miguel, junto com o item 21: nada entra na `main` e nada é publicado na produção até os testes terminarem; o próximo merge é o da publicação, no dia marcado, com o seu GO. Se o Claude fizer a próxima publicação, registrar isso também.

**Se não responder.** Qualquer merge ou deploy na `main` pode publicar sem os cuidados do plano.

**Situação (07/12). Decidido:** o próximo merge é o do PR `qualidade` → `main`, feito **pelo Miguel**, no dia marcado, com o CI verde e o seu GO (`PACOTE-PUBLICACAO.md`, seção 2). Falta só a confirmação dele, por escrito, de que nada entra na `main` até lá.

### 31. Branch do Neon anterior a 18:34

**Contexto.** Se o Neon recebeu a `30fbea2` (pela produção ou por um Teste ligado ao mesmo banco), não existe backup do estado de antes, o da `d29f3b4`. O Neon permite criar um branch de um ponto passado, mas só dentro da janela de histórico do plano, que pode ser curta. Criar o branch não muda os dados de produção. **A confirmar:** se o Neon recebeu a `30fbea2` (item 32) e a janela de histórico do plano.

**Opções.** A: criar o branch do ponto 18:30 de 06/12, se o item 32 mostrar a `30fbea2` no Neon. B: não criar.

**Recomendação.** A, só se o item 32 mostrar a `30fbea2` no Neon. Se o Neon estiver na `d29f3b4`, não é preciso.

**Se não responder.** Quando a janela passar, o estado `d29f3b4` só existe no que o Neon ainda guardar (se guardar).

### 32. Conferência só de leitura no Neon

**Contexto.** São consultas que só leem (`PLANO-DE-PUBLICACAO.md`, 1.8). Mostram se o Neon recebeu a `30fbea2` e, se recebeu, se a subida completou: marcos, perfis, formas, atendentes ligados, a regra de origem com `taxa`, `clientes.conta_desde`, regras de `usuarios` sem duplicata e se há dia aberto (com ou sem a marca nova).

**Opções.** A: você roda e manda o resultado. B: o Claude roda, com o seu GO no momento e a URL do Neon numa variável da sessão.

**Recomendação.** Fazer já, por A ou B. A resposta do item 31 depende dela.

**Se não responder.** Não se sabe em que estado está o banco da produção.

**Situação (07/12).** Com o Miguel publicando (o acesso ao Neon é dele), **quem roda é o Miguel**, ou o agente Claude dele, e envia o resultado a você, sem nomes nem celulares. As consultas estão prontas para copiar no `PACOTE-PUBLICACAO.md` (1.3), com uma leitura a mais: se o Neon já tiver o marco `permissoes_v3_perfil_cozinha`, um servidor com a `qualidade` já subiu sobre o banco de produção.

---

## F. Publicação pelo Miguel (07/12)

### 33. Render no plano gratuito

**Contexto.** O plano previa o Render pago (D6): o serviço gratuito "dorme" depois de um tempo sem acesso. Cada vez que acorda, ele reconecta o WhatsApp e roda as preparações do banco, com uma trava curta nas tabelas (`PLANO-DE-PUBLICACAO.md`, 2.1). Com a loja aberta e o painel aberto, ele tende a ficar acordado; fora do horário, um pedido do cardápio online pode esperar alguns segundos. A conta do Render é do Miguel, gratuita e não compartilhada.

**Opções.**
- **A.** Publicar no plano gratuito e rever com o segundo cliente.
- **B.** Combinar com o Miguel o plano pago antes de publicar.

**Recomendação.** A só se você aceitar a demora ao acordar e os reinícios. Para um cliente pagante, B.

**Se não responder.** Publica no gratuito, como está.

### 34. Ensaio do caixa zerado na cópia fresca do Neon

**Contexto.** O bloco do caixa zerado passou no ensaio final de 07/12 (43 de 43), mas numa cópia **local** que não representava o Neon (`ensaio/ENSAIO-FINAL-CAIXA-ZERADO-0712.md`, seção 1). O plano pedia repetir numa cópia do Neon de no máximo 48 horas (1.4 e 3.7). Os scripts do ensaio só aceitam o banco local; no Neon, o pacote usa o `psql` com a fotografia, a rodada a seco e a conferência, que já protegem o dia (a rodada a seco é feita no próprio Neon, terminando em `ROLLBACK`).

**Opções.**
- **A.** Dispensar: a rodada a seco no Neon, no dia, faz esse papel.
- **B.** O Miguel (ou o agente dele) restaura o `pg_dump` do teste de backup (`PACOTE-PUBLICACAO.md`, 1.4) num banco descartável e roda ali os passos 1 a 8 da seção 3.2 do pacote antes do dia.

**Recomendação.** B, se houver tempo: mostra os números reais e o tempo antes da manhã da publicação. Sem tempo, A.

**Se não responder.** Fica A.

---

## Já respondidas ou conferidas (não precisam de resposta)

- **Quem publica (07/12, seção 26):** o Miguel faz o deploy desta versão; o caixa zerado fica com o Miguel e o agente Claude dele, com o seu GO em cada passo. Passo a passo em `PACOTE-PUBLICACAO.md`.
- **Janela da publicação (07/12, seção 26):** de manhã, antes de abrir. Falta só o dia (item 15).
- **Perfil Cozinha (07/12, seção 26):** criado como perfil pronto, só Pedidos e Comandas, sem valores; sem os controles de mesas, QR e "Recebendo pedidos". Entra na publicação pelo marco `permissoes_v3_perfil_cozinha`.
- **Contato de suporte, mensagem a clientes sumidos e sugestões do ensaio:** itens 19, 20 e 22, resolvidos.
- **Pedido mínimo:** decidido "sem pedido mínimo" (`PLANO-CAIXA-E-CONFIGURACOES.md`, seção 8). Não há texto de pedido mínimo no código.
- **Serviço como venda, acréscimo da loja e 31/12:** decididos na seção 24 e já no código.
- **Rótulo "Confirmar entrega" do motoboy:** decidido na seção 10.
- **Palavra-chave no "Acrescentar", cliente sem cadastro, estoque do convênio da Frente, venda de dia fechado, "Aceitar e marcar pronto":** decididos nas seções 16 e 21.
- **Backup do período de teste:** guardar 30 dias e apagar (seção 22).
- **Perguntas do roteiro do caixa zerado:** todas respondidas (seções 19 e 22).

**Lembrete (não é pergunta):** avisar a equipe que o botão de dinheiro do cartão do pedido saiu e ficou o **Pagamento** (decisão de 05/12).

---

Atualizado em 07/12/2026 com o sistema completo (Etapas 3, 4 e 5 e Lote 3)

## Segurança (revisão geral de 07/12; já existem hoje em produção)

### 24. Cadastro de cliente sem confirmar o celular
- **Contexto:** qualquer pessoa cria conta com o celular de outra (que já fez pedido sem cadastro, por exemplo no balcão) e passa a ver os pedidos e o endereço dela, e pode avaliar em nome dela.
- **Opções:** (a) exigir o código de 6 números pelo WhatsApp no cadastro novo; (b) mostrar em "Meus pedidos" só o que foi feito depois de criar a conta.
- **Recomendação:** (a), e (b) junto como proteção extra.
- **Sem resposta:** fica como hoje (risco de dados pessoais de clientes).
- **Situação (07/12):** respondida (a e b) e aplicada na branch `cadastro`. Ver `RELATORIO-MUDANCAS.md`, "Cadastro com código e roteiro (07/12)".

### 25. QR e palavra-chave da mesa
- **Contexto:** o link do QR de cada mesa nunca muda e a palavra-chave tem só 48 possibilidades. Quem já sentou na mesa guarda o link e, de fora da loja, vê o primeiro nome e o total de quem está lá e consegue abrir comanda numa mesa vazia e mandar pedido para a cozinha.
- **Opções:** (a) gerar um código novo da mesa quando a conta fecha; (b) palavra-chave com mais combinações (duas palavras ou 4 números); (c) não mostrar o resumo da mesa para quem ainda não entrou nela.
- **Recomendação:** as três.
- **Sem resposta:** fica como hoje.

### 26. Botões de cancelar no app do garçom
- **Contexto:** para quem não tem a permissão "Cancelar pedidos e mesas", o app do garçom ainda mostra "Cancelar este pedido" e "Cancelar a comanda"; o servidor recusa ao tocar.
- **Decisão técnica (sem necessidade de resposta):** esconder os botões para quem não tem a permissão. Será feito no próximo lote.

### 27. Bloqueio de login por erros de senha (segurança)
- **Contexto:** para impedir que alguém adivinhe senhas, depois de 5, 10 e 20 erros a conta da equipe espera 1, 5 e até 15 minutos. Quem tenta de outra rede, ou de um aparelho onde a pessoa já entrou antes, continua conseguindo. Alguém de fora ainda pode atrapalhar um funcionário que use um aparelho novo, por até 15 minutos.
- **Recomendação:** cada funcionário entrar uma vez no aparelho do dia a dia (ele fica "conhecido" por 180 dias).
- **Sem resposta:** fica como está.

### 28. Limite de códigos pelo WhatsApp
- **Contexto:** para o número da loja não ser usado para mandar mensagens em massa, a loja envia no máximo 60 códigos por hora (cadastro novo, 1º acesso, esqueci a senha, troca de celular), 30 por rede e 5 por aparelho. Em um ataque, o 1º acesso de clientes legítimos pode esperar até a hora virar.
- **Com o cadastro por código (07/12):** sem o WhatsApp da loja conectado, ou com os 60 códigos da hora esgotados, **nenhum cliente novo cria conta pelo cardápio** até o WhatsApp voltar ou a hora virar. Nesse tempo, a equipe cadastra o cliente no painel, em Clientes › **Novo cliente** (ou em "Cadastrar este cliente?", depois de uma venda na Frente de caixa). Com o WhatsApp da loja fora, a tela oferece **Enviar pelo meu WhatsApp**, ou a equipe informa a senha cadastrada diretamente ao cliente.
- **Recomendação:** manter; rever se a loja tiver muitos cadastros por hora.
- **Sem resposta:** fica como está.
