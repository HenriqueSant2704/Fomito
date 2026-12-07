# Primeira configuração · Administrador (dono)

Para o dono deixar o sistema com as taxas, os caixas e a equipe da loja.

| | |
|---|---|
| Sistema | Fomito, versão da publicação para o Grupo 3 Irmãos |
| Quem faz | o administrador (algumas telas só ele vê) |
| Aparelho | computador do balcão |
| Tempo | cerca de 1 hora, com a loja fechada |
| Base | guias de operação de 07/12/2026 e decisões do dono até a seção 26 do `PLANO-CAIXA-E-CONFIGURACOES.md` |

## Como o sistema chega

A publicação entra **neutra**. Nada disto muda sozinho:

- todas as formas de pagamento com **taxa 0** e **prazo 0** (o dinheiro "chega na hora");
- **Vale-refeição** e **Pago no app** desligadas;
- **serviço da mesa desligado**;
- todas as pessoas do painel no perfil **Atendente**, com o acesso de antes. Garçons e motoboys continuam com o acesso deles.

Sem esta configuração, o sistema funciona: o caixa fica com o valor bruto, sem taxa e sem serviço.

**Quando fazer.** O melhor é na noite da publicação, antes do caixa zerado. As vendas de teste somem no zerar, e o que você cadastrar fica: o zerar não mexe em formas, caixas, perfis, equipe nem configurações. Se fizer depois do zerar, as vendas de teste ficam registradas: desfaça cada uma (seção 11).

---

## 1. Folha para preencher antes

Preencha com o contrato ou o aplicativo de cada maquininha e do banco. Com a folha pronta, o cadastro leva poucos minutos.

**Prazo:** em quantos dias o dinheiro cai na conta. **Corridos** contam todos os dias. **Úteis** não contam sábado, domingo, feriados bancários nacionais nem 31/12.

| Forma | Nome na tela (ex.: "Crédito Stone") | Taxa (%) | Taxa fixa (R$) | Prazo (dias) | Corridos ou úteis | Caixa em que cai |
|---|---|---|---|---|---|---|
| Crédito · maquininha 1 | | | | | | |
| Débito · maquininha 1 | | | | | | |
| Crédito · maquininha 2 | | | | | | |
| Débito · maquininha 2 | | | | | | |
| Pix | | | | | | |
| Vale-refeição (se aceitar) | | | | | | |

Limites do sistema: taxa de 0 a 20%; taxa fixa até R$ 10,00 por venda; prazo de 0 a 365 dias (0 = na hora).

**Onde cada forma aparece** (marque para cada linha da tabela acima):

| Forma | Cardápio online | Retirada e Frente de caixa | Entrega | Mesa |
|---|---|---|---|---|
| | | | | |
| | | | | |
| | | | | |

Para aparecer no cardápio online, a forma precisa valer também na **Entrega** e na **Retirada**.

**Mais o que decidir:**

| Item | Sua escolha |
|---|---|
| Como mostrar a taxa: "Lançar no caixa a cada venda" ou "Mostrar só nos relatórios" (seção 3) | |
| Serviço da mesa: cobrar? Percentual (de 0 a 30%)? "Já vem incluído" ou "Só se o garçom incluir"? | |
| Taxa de entrega (R$, até R$ 100,00; 0 = frete grátis) e tempo estimado (ex.: "35–50 min") | |
| Horário: abre às, fecha às, dias de funcionamento | |
| Contato e endereço: rua, número, bairro, cidade, telefone, link do mapa | |

**Equipe** (uma linha por pessoa):

| Nome | Usuário | Tipo de acesso (Administrador, Atendente, Gerente, Caixa, Garçom ou Motoboy) | Limite de desconto (%) | Tem bolsa? |
|---|---|---|---|---|
| | | | | |
| | | | | |
| | | | | |

---

## 2. Caixas

Comece pelos caixas: as formas de pagamento escolhem em qual caixa o dinheiro entra.

Iniciais (no topo) › **Configurações** › aba **Caixas**.

1. Confira a lista: a gaveta do balcão, o cofre, a conta do banco ou do Pix, as maquininhas e uma bolsa para cada motoboy e garçom com pochete.
2. Para criar, toque em **Novo caixa**. Para mudar, toque no lápis da linha.
3. Preencha:
   - **Nome** e **Tipo** (Dinheiro físico, Caixa do entregador, Conta bancária, Maquininha / carteira digital, App de delivery, Outro);
   - **Formas que entram aqui**: marque as formas que podem cair neste caixa. Sem nenhuma marcada, o caixa só guarda valores, como o cofre;
   - **Usuários do caixa**: na bolsa do motoboy ou do garçom, marque a pessoa. Quando ela recebe, este caixa já vem marcado;
   - **Destino do cartão e do Pix no fechamento**: normalmente a conta do banco;
   - **Saldo inicial** e a data, se quiser acompanhar o cofre e o banco (só antes do primeiro movimento);
   - **Controlar abertura e fechamento**: ligado na gaveta e nas bolsas; desligado no cofre e no banco;
   - **Permitir que o atendente veja e use este caixa**;
   - **Exigir foto do comprovante nas saídas**, se quiser.
4. Toque em **Criar** ou **Salvar**.

**Formas que entram aqui** e **Entra nos caixas** (na forma de pagamento, seção 3) são a mesma ligação, vista dos dois lados. Só o administrador marca.

---

## 3. Formas de pagamento

Iniciais › **Configurações** › aba **Pagamentos**. Só o administrador vê esta aba.

A tabela mostra cada forma com **Quando chega**, **Taxa**, **Entra em** e **Situação**.

**Uma maquininha só:** edite as formas **Crédito** e **Débito** que já existem (lápis). Pode trocar o nome para "Crédito Stone".
**Duas maquininhas:** edite as que existem para a primeira e crie as da segunda em **Nova forma**.

Na janela da forma:
1. **Nome** (ex.: "Crédito Stone") e **Tipo** (Crédito, Débito, Pix, Vale-refeição, Vale-alimentação, App de delivery, Outro). O tipo não muda depois que a forma foi usada.
2. **Onde aparece**: Cardápio online, Retirada e Frente de caixa, Entrega, Mesa.
3. **Entra nos caixas**: os caixas em que o dinheiro pode cair (ex.: a maquininha e as bolsas).
4. **Caixa que já vem marcado**: o caixa sugerido na hora de receber, ou **Caixa de quem recebe**. Ele precisa estar entre os caixas marcados no passo 3.
5. **Taxa (%)** e **Taxa fixa por venda** (R$), da sua folha.
6. **Quando o dinheiro chega (dias)** e **Contando**: **Dias corridos** ou **Dias úteis**.
7. **Forma ativa**: ligada para usar; desligada some de todas as telas.
8. Toque em **Criar forma** ou **Salvar forma**. A mudança vale para os próximos pagamentos.

Repita para o **Pix** e, se aceitar, ligue o **Vale-refeição**. Dinheiro e Convênio não têm taxa.

**Pago no app** serve para pedidos de outros aplicativos, já pagos lá. Para usar, ligue a forma e marque um caixa. Ela aparece só no **Já foi pago** do Lançar pedido.

### Como mostrar a taxa

Na mesma aba, no cartão **Como mostrar a taxa**. Vale para todas as formas.

| Opção | O que acontece |
|---|---|
| **Lançar no caixa a cada venda** (o padrão) | Cada venda com taxa gera uma saída "Taxa da maquininha" no mesmo caixa. O saldo fica igual ao que cai na conta. |
| **Mostrar só nos relatórios** | O caixa fica com o valor cheio. A taxa aparece só nos Relatórios. |

**Exemplo:** venda de R$ 100,00 no crédito, com taxa de 3,19% + R$ 0,10 (R$ 3,29 de taxa).
- **Lançar no caixa a cada venda:** o caixa recebe R$ 100,00 e logo depois sai R$ 3,29 ("Taxa da maquininha"). O saldo sobe R$ 96,71, o mesmo valor que a maquininha deposita.
- **Mostrar só nos relatórios:** o caixa sobe R$ 100,00. Os R$ 3,29 aparecem só nos Relatórios, na linha da forma.

Nos dois modos, o fechamento confere a maquininha pelo valor cheio do extrato.

Escolha e toque em **Salvar alterações**, na faixa de baixo. A troca vale para as próximas vendas.

---

## 4. Loja e Entrega

Iniciais › **Configurações** › aba **Loja**. Três cartões:

1. **Contato e endereço**: rua, número, bairro, cidade, telefone e o link do Google Maps (opcional).
2. **Horário**: **Abre às**, **Fecha às** e os dias de funcionamento. A etiqueta ao lado do título mostra como fica no cardápio. Fora do horário, o cardápio não aceita pedido; pelo painel, a equipe continua lançando.
3. **Entrega**: **Taxa de entrega** (um valor para a cidade toda, até R$ 100,00; com 0, o cardápio mostra "Frete grátis") e **Tempo estimado** (obrigatório, ex.: "35–50 min").

Toque em **Salvar alterações**.

---

## 5. Perfis da equipe

Iniciais › **Equipe** › aba **Perfis**. Só o administrador muda.

Os quatro perfis prontos:

| Perfil | Para quem | Desconto |
|---|---|---|
| **Atendente** | quem atende e cuida dos pedidos. Vê os saldos, cancela, corrige pagamento, abre e fecha caixa | não |
| **Gerente** | quem cuida da loja na sua ausência. Quase tudo, menos Equipe e Configurações | até 10% |
| **Caixa** | quem só recebe. Abre e fecha o caixa **às cegas**, sem ver o saldo esperado | não |
| **Cozinha** | quem prepara. Só **Pedidos** (Iniciar e Marcar pronto) e **Comandas** (ver os pedidos das mesas), **sem valores**: vê os itens, as observações e o tempo, sem preço, total nem pagamento | não |

Para ajustar, toque no lápis do perfil:
1. Marque ou desmarque as permissões, por grupo. Cada grupo tem **Marcar todos** e **Desmarcar todos**.
2. Com **Dar desconto ou acréscimo** marcado, informe o limite em **até __ %**, de 0 a 100. **O número é obrigatório.** Para não limitar, informe 100. Com 0, a pessoa só dá acréscimo.
3. Toque em **Salvar perfil**.

Bom saber:
- O Gerente tem a tela **Cardápio**: pode mudar preços. O dono decidiu manter assim. Se não quiser, tire "Cardápio" do perfil.
- **Ver valores dos pedidos** (grupo Pedidos e pagamentos) mostra o preço, o total e o pagamento em Pedidos e Comandas. Todos os perfis têm, menos o Cozinha. Quem tem a **Frente de caixa** vê os valores mesmo sem ela (é onde se recebe; a janela avisa). Num perfil novo, marcar Pedidos ou Comandas já marca esta permissão: desmarque se o perfil for de cozinha.
- A mudança vale na hora. A pessoa vê "Seu acesso foi alterado pelo administrador." e o menu muda.

---

## 6. Pessoas da equipe

Iniciais › **Equipe** › aba **Pessoas**.

**Mudar o perfil de quem já existe:**
1. Toque no lápis da pessoa.
2. Em **Tipo de acesso**, escolha o perfil (Atendente, Gerente, Caixa ou Cozinha).
3. Se precisar, marque ou desmarque permissões só para ela. Elas ganham a etiqueta **Só desta pessoa**.
4. Toque em **Salvar**.

**Criar um acesso:**
1. Toque em **Novo acesso**.
2. Informe **Nome**, **Usuário** e **Senha** (pelo menos 4 caracteres).
3. Escolha o **Tipo de acesso**: Administrador, um perfil, **Garçom** ou **Motoboy**.
4. Toque em **Criar acesso** e entregue o usuário e a senha à pessoa.

**Quem fica em cada perfil:** quem atende o balcão e o telefone no **Atendente**; quem cuida da loja na sua ausência no **Gerente**; quem só recebe no **Caixa**; quem prepara os pedidos (cozinha e chapa) no **Cozinha**. A tela da cozinha (o computador com a impressora) entra com o usuário de quem está na cozinha.

Garçom e motoboy usam só o app deles e nunca dão desconto. Depois de criar um motoboy ou um garçom com pochete, volte à bolsa dele (seção 2) e marque o nome em **Usuários do caixa**.

---

## 7. WhatsApp

Iniciais › **Configurações** › aba **WhatsApp**. Use um número só da loja, nunca um WhatsApp pessoal.

1. Toque em **Conectar e gerar QR Code**.
2. No celular da loja, abra o WhatsApp › **Aparelhos conectados** › **Conectar aparelho** e leia o código.
3. A etiqueta muda para **Conectado**.
4. Em **Enviar mensagem de teste**, informe um celular da equipe e toque em **Enviar teste**.

**Mensagens automáticas:** cada mensagem tem um liga e desliga. Para mudar o texto, toque no nome da mensagem: aparecem o texto, os botões das variáveis (como {nome} e {pedido}) e a prévia. Toque em **Salvar alterações**.

Sem o WhatsApp conectado, os pedidos funcionam, mas o cliente não recebe as mensagens nem o código para criar a conta no cardápio.

---

## 8. Sua marca

Iniciais › **Configurações** › aba **Sua marca**.

- **Nome do restaurante** e **Frase de apresentação**;
- **Logo**: **Enviar imagem** (sem logo, aparece a inicial do nome);
- **Cor principal** e **Cor de destaque**, ou uma das **Combinações prontas**;
- **Fonte dos títulos** e **Fonte dos textos**.

A **Visualização do cliente**, ao lado, mostra como fica. Toque em **Salvar alterações**.

---

## 9. Impressora e som

Iniciais › **Configurações** › aba **Impressora e som**.

- **Imprimir o cupom ao iniciar o pedido**, **Largura do papel** e **Vias por pedido**. Imprima o cupom de teste.
- **Volume** do som de novo pedido e **Testar som**. O som liga e desliga no botão do som, no topo do painel. Cada computador escolhe o seu.

Toque em **Salvar alterações**.

---

## 10. Serviço da mesa (por último)

Iniciais › **Configurações** › aba **Mesa**.

**Ligue só depois de atualizar os celulares dos garçons.** Um celular com a versão antiga manda a conta sem o serviço, e ela é recusada com "A conta mudou".

Antes de ligar:
1. Peça a cada garçom para fechar o app "Garçom" e abrir de novo, ou tocar em **Atualizar** na faixa "Nova versão do sistema".
2. Faça uma mesa de teste com um garçom (seção 11).

Para ligar:
1. Ligue **Cobrar serviço na conta da mesa**.
2. Informe o **Percentual (%)**, de 0 a 30 (ex.: 10).
3. Em **Na conta**, escolha:
   - **Já vem incluído**: a conta já vem com o serviço, e o garçom pode retirar;
   - **Só se o garçom incluir**: a conta vem sem o serviço, e o garçom inclui quando for o caso.
4. Toque em **Salvar alterações**.

Cada mesa guarda o serviço de quando abriu. Mesa aberta antes de ligar não ganha o serviço sozinha: toque em **Incluir serviço**.

O serviço conta como venda. Ele é dividido entre os garçons da mesa, na proporção do que cada um lançou.

---

## 11. Como conferir

Faça uma venda de teste pequena em cada forma. Use um item que não vai para a cozinha (ex.: uma água).

1. Abra o caixa do balcão (Caixas › **Abrir caixa**).
2. **Frente de caixa** › **Nova venda**: adicione a água e toque em **Receber R$ …**.
3. Escolha a forma (ex.: "Crédito Stone"). Confira se o caixa em **Entra no caixa** é o da sua folha.
4. Toque em **Concluir venda**.
5. Repita para cada forma ativa: crédito e débito de cada maquininha, Pix e vale.

**O que olhar:**

| Onde | O que precisa aparecer |
|---|---|
| **Caixas** | Cada venda no caixa certo. Nos caixas com prazo, embaixo do saldo: "A receber R$ X · próximo R$ Y em dd/mm", na data da sua folha. |
| **Movimentações** | No modo "Lançar no caixa a cada venda", uma saída "Taxa da maquininha · …" logo depois de cada venda com taxa, no valor certo. Use o filtro Tipo › **Taxa da maquininha**. |
| **Relatórios › Vendas** | A tabela das formas de pagamento, com a venda, a taxa e o líquido de cada forma. |
| **Relatórios › A receber** | Cada venda a prazo, com a data prevista, o bruto, a taxa e o líquido. |
| **Configurações › Pagamentos** | A coluna **Taxa** (ex.: "3,19% + R$ 0,10") e **Quando chega** (ex.: "Cai em 30 dias") de cada forma. |

**Se fizer depois do caixa zerado:** desfaça cada venda de teste. Movimentações › toque na venda › **Desfazer venda**, com o motivo "Teste da configuração". A venda fica registrada como desfeita, e a taxa sai junto.

**Teste do serviço da mesa:** um garçom abre uma mesa, lança um item e toca em **Fechar conta**. A linha mostra "Serviço (10%): R$ … · consumo R$ …". Se aparecer "A conta mudou", o celular dele está com a versão antiga.

**Teste da equipe:** cada pessoa entra com o próprio usuário e confere o menu. O nome do perfil aparece no topo do menu das iniciais. Quem está no **Cozinha** abre em **Pedidos**, vê só Pedidos e Comandas, e nenhum preço ou total.

---

## 12. O que não mexer no primeiro dia

- **Serviço da mesa:** não ligue antes de todos os celulares dos garçons atualizados.
- **Como mostrar a taxa:** escolha uma vez e mantenha. Trocar no meio do dia mistura os dois jeitos no mesmo caixa.
- **Formas de pagamento:** não desligue nem mude taxa e prazo com a equipe atendendo. A tela aberta recebe "A forma … está desligada. Atualize a página e escolha outra forma de pagamento.".
- **Taxa de entrega:** não mude com pedidos sendo fechados. O cliente vê "A taxa de entrega mudou…" e precisa confirmar de novo.
- **Perfis e pessoas:** não troque durante o turno. O menu da pessoa muda na hora, no meio do atendimento.
- **Mensagem a clientes sumidos:** fica desligada até a política de privacidade.
- **Cardápio:** as 6 categorias e a ordem dos itens já foram aplicadas na publicação. Confira só se Bebidas está com **Vai para a cozinha** desmarcado.

---

## 13. Se acontecer…

| Situação | O que fazer |
|---|---|
| **"Nenhum caixa aberto recebe Crédito Stone"** (ou outra forma) | Nenhum caixa aberto está entre os caixas da forma. Abra um deles, ou marque a forma em **Formas que entram aqui** de um caixa aberto. |
| **Uma forma não aparece numa tela** | Confira se ela está **ativa** e marcada em **Onde aparece** para aquele canal. |
| **O saldo da maquininha não bate com as vendas** | No modo "Lançar no caixa a cada venda", o saldo já vem sem a taxa. Confira as saídas "Taxa da maquininha" em Movimentações. |
| **"Informe o limite de desconto do perfil, de 0% a 100%…"** | Com "Dar desconto ou acréscimo" marcado, o número é obrigatório. Para não limitar, informe 100. |
| **Caixa criado por outra pessoa não recebe nada** | Só o administrador marca as **Formas que entram aqui**. Abra o caixa no lápis e marque. |
| **Garçom recebe "A conta mudou" em toda mesa** | O celular dele está com a versão antiga. Peça para tocar em **Atualizar**. Enquanto isso, desligue o serviço ou receba a mesa pela Frente de caixa. |
| **WhatsApp aparece "Desconectado"** | **Conectar e gerar QR Code** e leia com o celular da loja. |

Os detalhes de cada tela estão no `GUIA-ADMINISTRADOR.md`, seções 2.9 e 2.10.
