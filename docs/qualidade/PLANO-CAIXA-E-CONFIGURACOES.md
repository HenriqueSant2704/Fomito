# Fomito · Plano: novo caixa e configurações por estabelecimento

| | |
|---|---|
| Situação | proposta, aguardando aprovação do dono |
| Data | 02/12/2026 |
| Base | branch `qualidade`, após a fase A do lote 6 (`c2f2922`) |

## 1. Pedido do dono

1. Reformular o módulo de caixa com os **7 itens sugeridos** (todos aceitos):
   1. uma contabilidade só;
   2. formas de pagamento detalhadas;
   3. taxas e prazos;
   4. fechamento às cegas;
   5. fundo de troco e limite da gaveta;
   6. permissões por usuário;
   7. contas a pagar e a receber.
2. **Taxas e formas de pagamento configuráveis em menus próprios**, e não fixas no código.
3. Tudo o que for interessante **personalizar por estabelecimento** deve ser configurável dentro do próprio sistema.

## 2. Como está hoje

- **Formas de pagamento:** uma lista fixa de 4 (dinheiro, Pix, crédito, débito), que só pode ser ligada ou desligada. Os caixas só sabem receber "dinheiro", "cartão" e "Pix".
- **Configurações:** 4 abas (Sua marca, WhatsApp, Impressora e som, Loja e entrega). A taxa de entrega é **um valor único** para todos os bairros.
- **Fixo no código, sem como o dono mudar:**
  - motivos rápidos de cancelamento, desconto, acréscimo e sangria;
  - limite do acréscimo (R$ 200);
  - ausência de taxa de serviço na mesa;
  - tempo de alerta de pedido parado;
  - regras de quem pode o quê.
- **Caixa:** duas contabilidades em paralelo (o "caixa do dia" antigo e o caixa novo, sincronizados por uma ponte). É a principal fonte dos bugs de caixa e da lentidão no pico.
- **Instalação:** uma por estabelecimento (um banco e um servidor por loja). "Configurável por estabelecimento" funciona naturalmente nesse modelo: cada loja tem as suas configurações.

## 3. Novo menu "Configurações"

Organizado em grupos. **Novo** = não existe hoje. **Amplia** = já existe e ganha opções.

| Grupo | Menu | O que se configura |
|---|---|---|
| Loja | Sua marca | (existe) nome, logo, cores, fontes |
| Loja | Funcionamento | (existe) horário, endereço, "recebendo pedidos" |
| **Vendas** | **Formas de pagamento** (novo) | nome; tipo base (dinheiro, crédito, débito, Pix, vale-refeição, vale-alimentação, pago no app, convênio, outro); ativa; **onde aparece** (cardápio online, balcão, entrega, mesa); pede troco; ícone; ordem; caixa de destino padrão |
| **Vendas** | **Taxas** (novo) | **taxa de cada forma de pagamento** (% e/ou valor fixo, prazo de recebimento em dias); **taxas de entrega por bairro ou região** (valor, pedido mínimo, tempo estimado, atende sim ou não); **taxa de serviço da mesa** (%, opcional ao cliente) |
| Vendas | Motivos rápidos (novo) | listas editáveis de motivos de cancelamento, desconto, acréscimo, sangria e correção |
| Vendas | Regras de pedido (novo) | alerta de pedido parado (minutos), som até iniciar, limite de desconto e acréscimo, auto-iniciar pedido (sim ou não) |
| **Caixa** | **Caixas** (amplia) | nome, **descrição**, tipo, saldo de abertura, **fundo de troco padrão**, **limite de dinheiro** (alerta de sangria), formas que recebe, caixa de destino no fechamento, ativo |
| Caixa | **Permissões por caixa** (novo) | por usuário: ver saldo, registrar, abrir e fechar, repassar |
| Caixa | Fechamento (novo) | **fechamento às cegas** (sim ou não), motivo obrigatório acima de R$ X de diferença |
| Caixa | Categorias financeiras | (existe) entradas e saídas |
| **Financeiro** | **Contas a pagar e a receber** (novo) | fornecedores, vencimentos, recorrência (aluguel, energia), baixa com lançamento no caixa |
| Comunicação | WhatsApp | (existe) conexão e mensagens |
| Equipe | Equipe | (existe) usuários e perfis |
| Equipamentos | Impressora e som | (existe) |

## 4. Fases propostas

Cada fase segue o mesmo processo:

- testes automáticos novos;
- revisão independente;
- registro em `RELATORIO-MUDANCAS.md`;
- commit local separado;
- conferência do dono no navegador.

| Fase | Conteúdo | Por que nessa ordem |
|---|---|---|
| **C · Uma contabilidade só** | Pedidos, mesas, venda rápida, convênio, fechamento e bolsas passam a usar só o caixa novo. O "caixa do dia" antigo vira só o **turno** (dia da loja aberto ou fechado), sem movimentos. Os dados antigos continuam legíveis. | Tudo o que vem depois (formas novas, taxas, permissões) teria que ser feito **duas vezes** se a duplicação continuar. É a fase de maior risco, então vai primeiro, com a suíte atual de testes protegendo. |
| **B1 · Formas de pagamento e Taxas** | Menus novos; cadastro de formas em tabela própria, migrando as 4 atuais sem perder histórico; taxa e prazo por forma; **valor líquido e "a receber"** nos caixas; taxa de entrega por bairro e pedido mínimo no cardápio; taxa de serviço da mesa | Base do caixa e do cardápio |
| **B2 · Cadastro de caixa ampliado** | descrição, fundo de troco, limite de dinheiro, formas que recebe (ligadas às formas cadastradas) | Depende de B1 |
| **D · Controles** | fechamento às cegas, alerta e sugestão de sangria, **permissões por usuário em cada caixa** | Depende de B2 |
| **E · Contas a pagar e a receber** | cadastro, vencimentos, recorrência, baixa no caixa, avisos de vencimento na Visão geral | Módulo novo, independente |
| **F · Personalizações gerais** | motivos rápidos e regras de pedido configuráveis | Pode correr em paralelo com D e E |

## 5. Riscos e cuidados

- **Conflito com o desenvolvedor.** O desenvolvedor segue alterando a `sistema-real`, inclusive o caixa. Uma reformulação deste tamanho em paralelo vai gerar conflitos grandes no merge. **Recomendação:** alinhar com o gestor e congelar o caixa do lado dele durante as fases C e B1.
- **Dados da loja real.** A migração (formas, caixas, fim do caixa antigo) precisa rodar sozinha ao ligar e não pode perder histórico. Antes de produção, ensaiar sobre uma **cópia do Neon**, como a que já temos localmente.
- **Cardápio do cliente.** Formas de pagamento e taxa por bairro mudam o checkout do cliente. Precisam de teste de ponta a ponta.

## 6. Decisões do dono (02/12/2026)

| Tema | Decisão |
|---|---|
| Itens aceitos | os 7 itens sugeridos, mais menus próprios para **Formas de pagamento** e **Taxas**, mais personalizações por estabelecimento |
| Ordem | **Fase C primeiro** (uma contabilidade só), depois B1, B2, D, E e F |
| Menu Taxas | os três itens: **taxas das formas de pagamento** (% e valor fixo, prazo), **taxa de entrega por bairro** (valor, pedido mínimo, tempo e bairros atendidos) e **taxa de serviço da mesa** (%, opcional ao cliente) |
| Formas de pagamento | habilitadas **por canal**: cardápio online, balcão, entrega e mesa |
| Conflitos com o desenvolvedor | **seguir local** e resolver os conflitos no merge. Antes do merge, trazer as mudanças da `sistema-real` e conciliar |
| Bairro fora da lista (entrega) | o pedido é aceito com uma **taxa padrão configurável**, e o painel destaca o pedido como "bairro fora da lista" para a loja confirmar |
| Taxa de serviço da mesa | **configurável em Configurações**: ativa ou não, percentual, e se a conta já vem com a taxa (o garçom retira) ou sem ela (o garçom inclui). Toda retirada ou inclusão fica registrada |
| **Nova organização (02/12/2026)** | **Relatórios** ganham menu próprio, reunindo caixa, vendas, produtos, clientes, equipe, estoque e avaliações. **Operação do dia e Fechamentos viram uma página só**, chamada Caixa, com seletor de dia (hoje ao vivo e dias anteriores) |
| **Frente de caixa (PDV)** | **Substitui a venda rápida**. Puxa uma comanda ou um pedido e acrescenta itens avulsos no fechamento (água, chiclete, paçoca); depois vai **bipar produtos** (leitor de código de barras) e dar baixa no estoque, no módulo seguinte (ver decisão de 05/12). O histórico das vendas rápidas continua nos relatórios |
| **Fechamento da conta da mesa** | **Continua como hoje: o garçom (pelo celular) e o balcão (frente de caixa) podem fechar a conta**, com a trava de segurança que impede cobrança em dobro. O garçom e o cliente (pelo app) podem pedir a conta, e o aviso chega também no balcão com alerta sonoro |
| **Nota fiscal (NFC-e)** | **não é prioridade** por enquanto |
| Próximo passo | **mockup** (rascunho visual navegável) das telas novas, para aprovação antes de programar |
| Taxa da maquininha e do app | **lançada no caixa**: a venda entra pelo valor cheio e o sistema lança junto uma saída automática "Taxa da maquininha" (categoria de despesa), deixando o saldo líquido. O prazo aparece como **"a receber"**, com a data prevista |
| **Caixas e Movimentações (05/12/2026)** | Substitui a ideia de página única "Caixa": **uma página só dos caixas** (saldo atual, abrir, fechar, entrada/saída) e **uma página só das movimentações** (lista única com filtros e rodapé de entradas, saídas e consolidado). No menu, o grupo "Caixa" reúne Frente de caixa, Caixas e Movimentações. **Os caixas aparecem em lista** (uma linha por caixa), não em cartões |
| **Frente de caixa, primeira fase (05/12/2026)** | Vende **apenas os itens do cardápio**. **Sem cadastro de produto, estoque ou código de barras nesta fase**: isso fica para o próximo módulo. **Sem botões de itens e sem atalhos de teclado**: um campo de busca filtra o cardápio enquanto o operador digita, e o item escolhido entra na lista logo abaixo (quantidade editável, remover) |
| **Desconto e acréscimo por permissão (05/12/2026)** | O campo de desconto ou acréscimo (R$ ou %, com motivo) **só aparece para o operador autorizado**. **Altera a regra anterior** ("só o administrador dá desconto", hoje no código em `regras.conferirAjuste`): passa a ser uma permissão por usuário em Equipe, e o administrador a tem sempre. O motoboy continua sem desconto. A ser implementado junto com a Frente de caixa |
| **Cliente na venda (aprovado 05/12/2026)** | **Opcional**. Busca por nome ou telefone; em branco, a venda sai como "Consumidor final". Convênio exige o cliente identificado |
| **Entrada e saída de dinheiro (aprovado 05/12/2026)** | Janela única "Entrada ou saída de dinheiro", acessível pela Frente de caixa, por Caixas e por Movimentações, sempre com motivo e registro de quem fez. Quando o destino é outro caixa (ex.: cofre), as duas pontas são lançadas automaticamente |
| **Mockup aprovado (05/12/2026)** | Versão 3 do mockup aprovada pelo dono: https://claude.ai/artifact/5TjMPxpvRZGakSv8uzYQYt (8 telas: Caixas, Movimentações, Frente de caixa com venda avulsa e contas para receber, janela de pagamento, janela de entrada ou saída, Relatórios e Configurações › Caixa) |
| Em aberto (respondido na seção 8) | (1) itens que aparecem só na frente de caixa; (2) senha do administrador para saída grande |

## 7. Ordem de implementação (aprovada em 05/12/2026)

Cada etapa é um lote próprio: testes automáticos, revisão independente quando mexer em dinheiro, conferência no navegador e registro no RELATORIO-MUDANCAS.md.

| Etapa | O que entra | Observação |
|---|---|---|
| **1. Menu e páginas do caixa** | Grupo "Caixa" no menu com Frente de caixa, Caixas e Movimentações; página **Caixas** em lista (saldo, situação, abrir, fechar); página **Movimentações** com rodapé de entradas, saídas e consolidado; **Relatórios** como item próprio em Gestão; histórico de fechamentos acessível pela página Caixas; cadastro de caixas em Configurações › Caixa | Reaproveita as rotas e telas que já existem; muda a organização, não a contabilidade |
| **2. Entrada ou saída de dinheiro** | Janela única com motivo, caixa de origem e, quando houver, caixa de destino (as duas pontas automáticas) | Junta o lançamento manual e o repasse entre caixas numa tela só |
| **3. Frente de caixa v1** | Substitui a venda rápida. Aba "Nova venda" (busca no cardápio com sugestões filtradas, lista de itens, cliente opcional) e aba "Contas para receber" (mesas, comandas e pedidos, com a trava contra cobrança em dobro); janela de pagamento com várias formas e troco | Vende só os itens do cardápio |
| **4. Permissões configuráveis** | O comerciante define o que cada usuário (ou perfil) acessa: telas como Relatórios, Configurações e Movimentações, e a permissão de desconto ou acréscimo (o campo só aparece para quem a tem). O administrador tem tudo; o motoboy continua sem desconto | Altera `regras.conferirAjuste` (hoje só o administrador) |
| **5. B1 · Formas de pagamento e taxas** | Configurações › Caixa › Formas de pagamento (por canal, taxa, prazo configurável, caixas de destino), taxa de entrega única e serviço da mesa | Decisões respondidas na seção 8; o plano técnico da B1 precisa ser revisto (entrega sem bairro, várias maquininhas) |
| Próximo módulo | Cadastro de produtos, estoque e código de barras na frente de caixa | Fora deste plano |
| Depois | B2, D, E e F; nota fiscal (NFC-e) não é prioridade | |

## 8. Respostas do dono às pendências (05/12/2026)

### Caixa, frente de caixa e permissões

| Tema | Decisão |
|---|---|
| Itens só da frente de caixa | Todos os itens são cadastrados no **Cardápio**. Em cada item, o comerciante marca se ele está **disponível no cardápio online** ou **somente na frente de caixa**. O item "somente frente de caixa" **aparece também para o garçom** lançar na mesa; some só do cardápio online do cliente. Entra na Etapa 3 |
| Senha para saída grande | **Não.** Saída de dinheiro só registra quem fez, quando e o motivo. Substitui a sugestão "em aberto" (2) da seção 6 |
| Exportação de Movimentações | CSV e PDF **iguais à tela**: Entradas, Saídas e Consolidado, sem colunas de saldo. Entra na Etapa 1 |
| Nome do garçom renomeado | Confirmado: nos dias com a contabilidade nova, os pagamentos mostram o **nome atual** |
| Coluna "Saldo" da página Caixas | Para gavetas e bolsas: **dinheiro que deve estar na gaveta**; cartão e Pix em linha menor embaixo |
| "Pagamentos do dia" (corrigir pagamento) | Sai da página do caixa e vai para **Movimentações**: corrigir pagamento vira ação ao abrir o lançamento da venda. A página Caixas fica só com os caixas |
| O que o atendente acessa | **Configurável pelo comerciante.** As permissões de tela (Relatórios, Configurações, Movimentações etc.) e a de desconto ou acréscimo passam a ser definidas por ele. A Etapa 4 vira "Permissões configuráveis" |

### Formas de pagamento e taxas (fase B1)

| Tema | Decisão |
|---|---|
| Caixa de destino de cada forma | **Configurável pelo comerciante**, porque a loja pode ter várias maquininhas e várias contas Pix. Proposta de desenho (a confirmar no plano técnico da B1): cada maquininha ou conta Pix é um caixa; a forma lista em quais ela pode entrar; com mais de uma opção, o operador escolhe no momento do pagamento, já com a padrão marcada |
| "Pago no app" | Só no painel, para pedidos de outros apps lançados pela loja. Cupom com "PAGO - NÃO COBRAR". Não aparece no cardápio online |
| Taxa numa correção | Mesma forma: mantém a taxa da época da venda. Forma diferente: usa a taxa atual da forma nova |
| Prazo de recebimento | **Configurável por forma**: o comerciante escolhe os dias e se são corridos ou úteis |
| Taxa de entrega | **Primeira versão: taxa única para a cidade inteira**, com o valor configurado pelo comerciante. **Sem taxa por bairro e sem seleção de bairro** no cardápio online. Isso **substitui** as decisões de 02/12 sobre "taxa de entrega por bairro" e "bairro fora da lista" (ficam para uma versão futura) |
| Pedido mínimo | **Sem pedido mínimo** |
| Taxa de serviço da mesa | Cobrar, registrar por garçom e mostrar no relatório. O repasse aos garçons fica para depois |
| Retirar a taxa de serviço | **Sem motivo obrigatório**: só registra quem retirou |
| Desconto em conta com serviço | Calculado sobre o **total já com o serviço** |
| Conferência da maquininha | Soma separada de **crédito e débito**; vales só como informação até a B2 |

### Redação (pendências do lote 5)

| Ponto | Decisão |
|---|---|
| Saudação | "Bem-vindo, {nome}!" (como está) |
| Botão de pedido pronto | "Marcar pronto" |
| Segmento de clientes | "Sumidos" (como está) |
| Comer no local | **"Comer no local" no cliente e no painel** (alinhar o painel) |
| Resultado do fechamento | Manter "Sem diferença" e "Conferido com ajuste" |
| Cabeçalhos do CSV de Fechamentos | Manter os novos |
| Verbo no caixa e no estoque | Padronizar para **"Registrar"** |
| Máquina de cartão | "Maquininha" |
| Emoji no WhatsApp | Manter no máximo um, no fim |

## 9. Respostas do dono (05/12/2026, segunda rodada)

| Tema | Decisão |
|---|---|
| Item com preparo na Frente de caixa | **A venda vem de um pedido.** Item que precisa de preparo (ex.: lanche) é lançado primeiro na janela de pedidos e depois cobrado na Frente de caixa, em "Contas para receber". A Frente de caixa não manda nada para a cozinha |
| Personalizar item | **Só na janela de pedidos.** A Frente de caixa não tem Personalizar nem observação por item |
| Limite de desconto e acréscimo | **Teto em %** por usuário ou perfil, configurado pelo comerciante na tela (Etapa 4) |
| Mudanças da produção (Miguel) | **Puxar e juntar a produção na branch qualidade antes de cada etapa**, com os testes, para os conflitos ficarem pequenos |

## 10. Respostas do dono (05/12/2026, terceira rodada)

| Tema | Decisão |
|---|---|
| Item com preparo digitado na Frente de caixa | **Marcar e bloquear.** No cardápio, cada item ganha a marca "Vai para a cozinha". Na Frente de caixa esses itens não entram, com o aviso "Lance pelo pedido para ir à cozinha". Bebidas e itens prontos vendem direto |
| Contas para receber | **Mesa, comanda e retirada** ainda não pagas. Entrega fica com o motoboy |
| "Outro valor" no pagamento antecipado | **Só o administrador** até a Etapa 4 (permissão configurável, com teto em %) |
| Botão da folha do motoboy | **"Confirmar entrega"** (guia de linguagem) |

## 11. Respostas do dono (05/12/2026, quarta rodada)

| Tema | Decisão |
|---|---|
| Ordem das telas de Configurações | **Mantida** (seção 7): Permissões na Etapa 4; Formas de pagamento, taxas, entrega e serviço na Etapa 5 |
| Trava do mês | Fica no **Histórico de fechamentos**, como botão "Travar mês" no topo (é usada todo fim de mês). A permissão do atendente vai para Configurações › Caixa |
| Venda da Frente de caixa | **Venda normal**: Total de vendas, Visão geral, mais vendidos, Pedidos › Concluídos com a etiqueta "Frente de caixa" e histórico do cliente informado. Sem convite para avaliar |
| "Vai para a cozinha" nos produtos existentes | **Ligada em todos**, com atalho por categoria para desmarcar |
| Taxa de serviço da mesa | **Fora da Etapa 3**; entra configurável na Etapa 5 (a Frente de caixa fica preparada) |
| Acrescentar itens na conta pela Frente de caixa | **Sim, na Etapa 3**, só itens sem cozinha, lançados como servidos |
| Retirada paga antes de ficar pronta | Uma forma só na v1; várias formas quando o pedido é entregue na hora (recomendação do plano técnico, sem objeção do dono) |
| Menu do usuário (iniciais no topo) | Alterar minha senha, Sair de todos os aparelhos, atalhos do administrador (Equipe e Configurações) e Ajuda e suporte (contato e versão) |

## 12. Respostas do dono (05/12/2026, quinta rodada)

| Tema | Decisão |
|---|---|
| Publicação | O Grupo 3 Irmãos só usa o sistema depois da publicação da versão da `qualidade`, e ela sai **completa**: Etapas 3, 4 e 5 (completa) e a preparação (credenciais, servidor, ensaio, teste com a equipe, contador) |
| Estoque, cadastro de produtos e código de barras | **Depois da publicação** |
| Ordem da fila em Pedidos | **Mais antigos primeiro** (padrão); Concluídos com o mais recente em cima; em Aguardando pagamento, quem pediu a conta primeiro |

## 13. Respostas do dono (05/12/2026, sexta rodada)

| Tema | Decisão |
|---|---|
| Organização das permissões (Etapa 4) | **Perfis livres** criados pelo comerciante (ex.: Gerente, Caixa, Atendente), com o que cada um pode, **mais ajuste por pessoa**. Administrador pode tudo; garçom e motoboy seguem nos seus apps |
| Ações com permissão própria (Etapa 4) | Além das telas e do desconto/acréscimo com teto em %: **cancelar pedido**; **corrigir ou estornar pagamento**; **abrir e fechar caixa, ajustar diferença e repasses**; **ver saldos, relatórios e exportar** |
| Taxa da maquininha (Etapa 5) | **Configurável pelo comerciante**: escolher entre lançar a saída "Taxa da maquininha" a cada venda (caixa líquido, bate com o extrato) ou só mostrar no relatório (caixa bruto) |
| Comprovante na Frente de caixa | **Perguntar a cada venda** ("Imprimir comprovante?", com Sim marcado); reimprimir depois pelo pedido |

## 14. Respostas do dono (05/12/2026, sétima rodada)

| Tema | Decisão |
|---|---|
| Quem não tem "Ver saldos" (Etapa 4) | Abre e fecha o caixa **às cegas** já na Etapa 4: conta e confirma sem ver o esperado; a diferença aparece depois de confirmar |
| Gerir Equipe e Perfis (Etapa 4) | **Só o Administrador** (não é uma permissão delegável) |
| Serviço da mesa por garçom (Etapa 5) | **Proporcional ao que cada garçom lançou**; o pedido pelo QR vai para quem fechou a conta (se foi o caixa, divide entre os garçons da mesa); atendente e administrador não recebem |
| Desconto numa conta com serviço (Etapa 5) | O desconto é **rateado entre consumo e serviço na mesma proporção** (o serviço do garçom diminui junto) |

Planos técnicos: `ETAPA4-PLANO-TECNICO.md` e `ETAPA5-PLANO-TECNICO.md` (este substitui o `FASE-B1-PLANO-TECNICO.md`).

## 15. Organização do cardápio do Grupo 3 Irmãos (06/12/2026)

Proposta em `PROPOSTA-CATEGORIAS-CARDAPIO.md` (15 → 8 categorias). **Aprovada pelo dono com dois ajustes:** Porções da Casa e Porções numa categoria só; Bebidas e Cervejas numa categoria só. Resultado: **6 categorias, 80 itens, nenhum removido**:

| Ordem | Categoria | Itens | Junta |
|---|---|---:|---|
| 1 | Lanches | 14 | Promoções, Lanches na Chapa, Lanches na Brasa, Churrascos |
| 2 | Jantinha | 2 | (sem mudança; os adicionais de espeto só existem nela) |
| 3 | Espetos | 13 | (sem mudança; é a lista da escolha "Escolha seu espeto") |
| 4 | Porções | 20 | Porções da Casa, Porções, Porções Especiais |
| 5 | Bebidas | 30 | Refrigerantes e água, Sucos, Energéticos, Cervejas, Cervejas zero álcool |
| 6 | Doces | 1 | (sem mudança) |

Sucos saem prontos do balcão (não vão para a cozinha): Bebidas inteira fica marcada como "não vai para a cozinha" na Etapa 3. Atenção: o painel não reordena itens dentro da categoria; as porções da casa ficam na ordem em que forem movidas. **Atualização (06/12):** o painel passou a ordenar os itens dentro da categoria, e o produto movido para outra categoria vai para o fim dela; o passo a passo para aplicar as 6 categorias com a ordem aprovada está em `RELATORIO-MUDANCAS.md`, seção "Cardápio: ordenar itens dentro da categoria".
Sucos saem prontos do balcão (não vão para a cozinha): Bebidas inteira fica marcada como "não vai para a cozinha" na Etapa 3. Atenção: o painel não reordena itens dentro da categoria; as porções da casa ficam na ordem em que forem movidas.

## 16. Respostas do dono (06/12/2026, Frente de caixa)

| Tema | Decisão |
|---|---|
| Acrescentar item em comanda aberta pelo QR | O caixa acrescenta **sem pedir a palavra-chave**; fica registrado "Lançado pelo caixa (nome)" |
| Cliente sem cadastro na venda direta | **Perguntar ao operador** ao concluir: "Cadastrar este cliente?" |
| Venda da Frente de caixa de um dia já fechado | **Igual ao pedido pago**: cancela e devolve pelo caixa aberto de hoje, com "Devolver de"; o caixa do dia da venda não muda; o estoque volta |
| Ativar e desativar caixa | Pedido do dono: interruptor "Caixa ativo" no Editar e "Mostrar desativados" na página Caixas |

## 17. Respostas do dono (06/12/2026, publicação)

| Tema | Decisão |
|---|---|
| Estoque | **Desligado até a segunda versão** (só liga com `ESTOQUE=1`) |
| Lote 3 da auditoria (telas e rede) | **Entra antes da publicação** |
| Dados que já estão no Neon (D3) | **Começar com o caixa zerado.** Exige roteiro próprio, com backup e autorização explícita no momento (ação destrutiva/irreversível). O escopo exato (saldos, pedidos e fechamentos de teste) será proposto no roteiro para o dono aprovar |
| Política de privacidade (LGPD) | **Depois** da publicação |
| Merge para a `main` | **Pedir acesso de escrita** para a conta do dono; o merge é feito por ele, com o Claude, no dia |

## 18. Respostas do dono (06/12/2026, Lote 3 · telas e rede)

| Tema | Decisão |
|---|---|
| Web Push (aviso com a tela bloqueada) | **Backlog: fica para uma próxima etapa.** Na v1, com a tela bloqueada o aviso chega ao desbloquear; com a tela acesa (ou "Manter a tela acesa") os avisos funcionam |
| Celulares da equipe | **Android Samsung, Android Motorola/outros e iPhone.** O roteiro de conferência roda nesses aparelhos. No iPhone, sem Web Push, não há notificação em segundo plano: só som e aviso com o app aberto |
| Escopo da v1 do Lote 3 | 3A (conexão e indicador), 3B (avisos no Android sem push: notificação real, quadro honesto, Manter a tela acesa, app instalável) e 3C (chave de envio contra pedido/rodada/recebimento em dobro) |

## Backlog (depois da publicação)

- Web Push para garçom e motoboy (pronto para servir, conta pedida, pronto para entrega) — plano em `LOTE3-TELAS-E-REDE-PLANO-TECNICO.md`, item 3D.
- Estoque, cadastro de produtos e código de barras (segunda versão).
- Política de privacidade (LGPD).
- Fases B2, D, E e F (ver seção 4).
- QR e palavra-chave da mesa: código novo a cada conta fechada, palavra-chave mais difícil e resumo da mesa só para quem entrou (seção 25).
- Senha mínima de 8 caracteres para a equipe (seção 25).
- Mensagem automática a clientes sumidos, junto com a política de privacidade (seção 25).
- Religar o cartão Mensagem automática na aba Reativar (junto com a política de privacidade): em `public/painel/clientes.js`, `MOSTRAR_MENSAGEM_AUTOMATICA = true`, **e também a trava do servidor**, `REATIVACAO_AUTOMATICA = true` em `src/reativacao.js` (sem ela a rodada de hora em hora não envia nada). Antes de religar, conferir o `config.clientes.reativacao` (ativo, dias, intervalo e texto) com o dono.
- Nota fiscal (NFC-e) no Fomito (seção 25).
- Item servido pelo caixa e tirado depois devolver o estoque (junto com o estoque).
- Funcionamento: horário diferente por dia da semana, fechar em feriado e área/raio de entrega (seção 26).
- Coluna Concluídos de Pedidos recomeçar na virada do dia da loja (como o caixa), e não à meia-noite: hoje, se o dia é fechado depois da meia-noite, os pedidos da noite saem da tela (sugestão de 07/12; o dono vai testar como está).
- Mascarar o CPF dos clientes fora de Clientes e Convênios (junto com a LGPD).

## 19. Caixa zerado na publicação (06/12/2026)

Roteiro: `ROTEIRO-CAIXA-ZERADO.md`. Respostas do dono:

| Tema | Decisão |
|---|---|
| Escopo | **Opção B aprovada**: apaga todo o movimento de teste (pedidos, comandas, turnos, sessões, lançamentos, repasses, comprovantes, travas, avaliações, pagamentos de convênio, auditoria de movimento) e o caixa "Histórico do caixa antigo"; mantém cardápio, configurações, equipe, mesas, caixas cadastrados (saldo zero), categorias, clientes, perfis, formas e marcos |
| Numeração | **Recomeça**: pedido #1001 e comanda #2001 (o ensaio precisa provar que é seguro, inclusive o `ROLLBACK` da rodada a seco) |
| Dados reais no Neon | **Não há**: tudo é teste (inclusive os R$ 23,00 de convênio em aberto) |
| Quem executa | **O Claude**, na noite da publicação, depois do teste com a equipe e do aceite do dono, com backup duplo antes, rodada a seco com os números e **GO explícito do dono no momento** |
| Pendente | Por quanto tempo guardar o `.dump` do período de teste (tem dados pessoais) — perguntar no dia |

## 20. Respostas do dono (06/12/2026, guias de operação)

| Tema | Decisão |
|---|---|
| Itens sem "Vai para a cozinha" na mesa (garçom e QR) | **Já saem prontos**: não entram na fila nem no cupom da cozinha; rodada mista manda só a parte da cozinha |
| "Mandar para o caixa" no app do garçom | **Criar**: marca a mesa como "pediu a conta" e ela aparece em primeiro em Contas para receber, com aviso e som |
| Comprovante da conta de mesa na Frente de caixa | **Perguntar, igual à venda** ("Imprimir comprovante?" com Sim marcado) |
| Sem internet (contingência) | **Confirmado**: comandas de papel, cobrar normalmente na maquininha e no dinheiro, registrar no sistema quando a internet voltar (horário na observação) |
| Taxa de entrega (Etapa 5, lote 5) | Feito na `etapa5`: aba Entrega, limite de R$ 100, tempo estimado obrigatório, só o administrador altera (revisar na Etapa 4) |

## 21. Respostas do dono (06/12/2026)

| Tema | Decisão |
|---|---|
| Entrega ou retirada só com itens sem cozinha | **Fica como está**: o pedido chega em Novos e o botão "Aceitar e marcar pronto" leva direto para Pronto |
| Quantidade de mesas e QR das mesas (Etapa 4) | **Junto da permissão de Comandas** (`tela.comandas`), como hoje |

## 22. Respostas do dono (06/12/2026)

| Tema | Decisão |
|---|---|
| Sem internet: quem registra depois | **O caixa, pela Frente de caixa**, a partir das comandas de papel, com a forma usada e a observação "Registrado depois · sem internet às HH:MM"; mesas já pagas não voltam para a cozinha |
| Motoboy com iPhone na rua | **Ele confere a aba "Para sair" ao voltar** para a loja |
| Backup do período de teste (caixa zerado) | **Guardar 30 dias e depois apagar** (dados pessoais) |
| Perfis prontos (Etapa 4) | **Sim: Gerente e Caixa**, além do Atendente. Gerente: quase tudo, menos Equipe e Configurações, desconto até 10%. Caixa: Frente de caixa, Pedidos, Comandas e Caixas, sem ver saldos (fecha às cegas), sem desconto. O dono ajusta ou apaga |
| Ensaio local do caixa zerado | Passou no `fomito_ensaio` (1 correção de SQL no roteiro). **O banco `fomito_ensaio` fica até a publicação** (para repetir o ensaio com a versão final); apagar depois, porque tem dados pessoais da cópia |

## 23. Respostas do dono (07/12/2026, permissões)

| Tema | Decisão |
|---|---|
| Perfil pronto "Caixa" | Frente de caixa, Pedidos, Comandas e Caixas **+ abrir e fechar caixa, registrar entrada/saída/repasse, ver Movimentações e cancelar pedido**; sem ver saldos (fecha às cegas); sem desconto |
| Movimentações para quem não vê saldos | **Sem totais**: só os lançamentos do dia, sem rodapé de totais e sem o resumo em R$ do turno |
| Fechamento às cegas | **Pode recontar até 3 vezes**; todas as tentativas ficam registradas |

## 24. Respostas do dono (07/12/2026, serviço e prazo)

| Tema | Decisão |
|---|---|
| Serviço da mesa como venda | **Conta como venda** (Total de vendas, Visão geral e ticket médio incluem o serviço) |
| Acréscimo numa conta com serviço | **O acréscimo é da loja**: o serviço fica no valor cheio; o desconto continua reduzindo o serviço proporcionalmente (seção 14) |
| 31/12 no prazo em dias úteis | **Não conta** como dia útil (tratado como feriado bancário) |

## 25. Respostas do dono (07/12/2026, pendências e segurança)

Respostas à lista `PENDENCIAS-DO-DONO.md` (o número entre parênteses é o item da lista).

| Tema | Decisão |
|---|---|
| Cadastro de cliente (24) | **Exigir o código de 6 números pelo WhatsApp** para criar a conta; "Meus pedidos" mostra só o que foi feito depois de criar a conta |
| QR e palavra-chave da mesa (25) | **Backlog** (próxima onda) |
| Senha mínima da equipe (16) | **Backlog**; a trava de login por erros já entrou no lote de segurança |
| Formas de pagamento, modo da taxa e "Formas que entram aqui" (5) | **Só o administrador**; taxa fixa máxima R$ 10 por venda |
| Tirar item já servido da mesa (1) | **Exige "Cancelar pedidos e mesas"**; item ainda não servido continua livre |
| Gerente com Cardápio (2) | **Mantém** |
| Correção de pagamento com desconto maior dado pelo administrador (3) | **Quem tem limite pode corrigir até o seu limite a mais sobre o que já foi autorizado** |
| Correção: base do limite (3, esclarecido em 07/12) | **O limite vale sobre o valor já autorizado**: pedido de R$ 100 com 30% do administrador (pago R$ 70) → o Gerente (10%) corrige até **R$ 63** |
| Edição de pedido com desconto em R$ do administrador (4) | **Travar**: se o desconto passar do limite de quem edita, a edição pede para ajustar o desconto antes |
| Perfil com desconto e limite em branco (7) | **Exigir o número** para salvar; sem limite = 100 |
| "Já foi pago" reenviado (6) | **Mantém** (devolve o já registrado e avisa o caixa) |
| "Pago no app" em pedido antigo (8) | **Mantém** |
| Repasse (10) | **Motivo opcional** no repasse (entrada e saída continuam com motivo); comprovante para todos |
| Caixa em Movimentações (11) | **Lembrar** o caixa escolhido, como os outros filtros |
| Tela Caixas e Histórico (12) | **Chips do filtro Resultado numa linha só** no notebook de 1280 px; o resto fica como está |
| Correção de valor no relatório de descontos (13) | **Entra** no total de "Descontos e acréscimos" |
| Item servido pelo caixa e estoque (14) | Segunda versão, junto com o estoque |
| Mensagem automática a clientes sumidos (19) | **Backlog** (próximas ondas); na publicação fica **desligada** |
| Suporte no primeiro dia (20) | **Miguel**, no horário da loja |
| Sugestões do ensaio do caixa zerado (22) | **Aplicar as três** antes do ensaio final |
| NFC-e (18) | **Continua como hoje, fora do Fomito**; nota fiscal no Fomito vai para o backlog |
| Primeira configuração (9) | **O dono cadastra sozinho depois**; a publicação sai neutra (taxas 0, serviço desligado, todos no perfil Atendente) |
| Sugestões de nomes do cardápio (23) | **Não aplicar**; o dono muda pelo painel se quiser |
| Janela da publicação (15) | **Em aberto** |

## 26. Respostas do dono (07/12/2026, menu, Configurações e Equipe)

Base: auditoria das telas Configurações e Equipe (capturas em 1280, 1366 e 390 px).

| Tema | Decisão |
|---|---|
| Menu lateral | **Equipe, Configurações e Sair saem do menu lateral**; ficam só no menu das iniciais (topo) |
| Organização de Configurações | **Reorganizar tudo**: uma linha de abas na ordem de montar a loja — **Loja** (Funcionamento + Entrega), **Pagamentos**, **Caixas**, **Mesa** (serviço), **Impressora e som**, **WhatsApp**, **Sua marca**. "Caixa" deixa de abrir outra página (sem abas dentro de abas); o cadastro de caixas vira tabela simples (saldo e extrato só na página Caixas); um jeito só de salvar |
| Visual de Configurações | Tirar as frases de ajuda; WhatsApp em lista (nome + liga/desliga, editar com prévia e botões das variáveis); Formas sem quebra (cartões no celular); Funcionamento em dois cartões; detalhes de padrão (campo R$, volume, ícone, botões lado a lado) |
| Defeitos | Etiqueta "80mm" da prévia do cupom seguir o papel; o liga/desliga do som em um lugar só |
| Equipe | Pessoas em tabela (filtros, busca e "Novo acesso" na barra); Perfis com ações em ícones; janela do perfil legível (uma coluna por grupo, títulos visíveis, "marcar todos", nomes curtos, limite na linha do desconto); janela da pessoa enxuta (lista de marcar pré-preenchida pelo perfil, etiqueta "Só desta pessoa") |
| Contato, endereço e horário em Configurações › Loja | **Liberar para quem tem "Configurações"** (caminho próprio, como a Entrega); quem não tem Cardápio continua sem mexer em produtos e preços |
| Permissões em 3 colunas dentro de cada grupo (janelas do perfil e da pessoa) | **Está bom assim** |
| Frente de caixa: acrescentar item num pedido de retirada não pago | **Sim, só itens que saem prontos** (refrigerante, água, sucos prontos…), como na conta da mesa; lanche a mais = pedido novo |
| Frente de caixa: "puxar" dois ou mais pedidos | **Receber juntos num pagamento só**: escolher várias contas (retiradas e mesas) em Contas para receber, receber o total em uma ou mais formas e dar baixa em todas |
| Convênio já pago e pedido lançado errado | **Tirar e deixar crédito**: o pedido sai, o cliente fica com crédito mostrado no extrato e na lista; as próximas compras abatem |
| Padronização de design (auditoria de 07/12) | **Os 4 lotes**: textos, termos e ícones; componentes iguais; Cardápio e Visão geral (só a padronização; o redesenho da Visão geral e dos Relatórios ainda espera aprovação do mockup); cores e tamanhos no código + guia de design |
| Estilo de filtro padrão | **Roxo cheio quando escolhido** (o de Convênios, Equipe e Relatórios), na cor da marca |
| Nomes | Canal **"Mesa"**; pedido finalizado **"Concluído"** ("Entregue" só na entrega com motoboy) |
| Instruções no cardápio do cliente | **Tirar também** (cardápio limpo como o painel) |
| Visão geral e Relatórios | **Proposta aprovada** (mockup https://claude.ai/artifact/H2EnzuzRx1vAGwUJ1XL4QS): Visão geral com faixa Agora, período único com comparação, números clicáveis, gráfico com a semana anterior, canais e categorias em R$; Relatórios em 4 abas (Vendas, Caixa, A receber, Equipe) com filtro único e detalhe ao tocar |
| Quem publica em produção | **O Lucas, com o Claude** (não o Miguel); pedir ao Miguel acesso ao Render e ao Neon e que não junte nada na main até lá |
| Perfil Cozinha | **Criar perfil pronto "Cozinha"**: só Pedidos (Iniciar e Marcar pronto) e Comandas para ver as rodadas; **sem valores** (só itens, observações e tempo), sem caixa, clientes ou desconto |
| Contato de "Ajuda e suporte" | **Fica fixo** (WhatsApp do Miguel); troca só por mudança no sistema |
| Desconto devolvido no convênio | **Linha negativa no relatório de descontos** ("− R$ X devolvido ao tirar o pedido #N") |
| Ensaio final do caixa zerado | **Autorizado** recriar o fomito_ensaio a partir da cópia local, com a versão final |
| Janela da publicação | **De manhã, antes de abrir**: publicar, teste com a equipe e caixa zerado antes da abertura (dia a definir) |
| Perfil Cozinha: controles extras | **Tirar** Mesas no salão (+/−), QR das mesas e "Recebendo pedidos" do perfil Cozinha |
| Frente de caixa e valores | **Quem tem a Frente de caixa sempre vê os valores** dos pedidos |
| Notinha impressa pela cozinha | **Sai completa** (endereço, celular, total, troco), porque vai com a sacola para o motoboy; na tela a cozinha continua sem valores |
| Dia da loja na página inicial (madrugada) | **Fica como está** (mostra o dia anterior até a virada, sem aviso) |
| Quem publica em produção (revisto em 07/12, após conversa com o Miguel) | **O Miguel faz o deploy desta vez** (a conta do Render é gratuita e não é compartilhada). Com o segundo cliente, o dono muda para um método mais profissional. Substitui a decisão anterior ("Lucas com o Claude") |
| Horário por dia, feriado, área de entrega | **Backlog** |
| Contato, endereço e horário (Configurações › Loja) | **Passam a ser de quem tem "Configurações"** (revisão de 07/12): rota própria `PUT /loja/funcionamento` (`exigirPode('tela.configuracoes')`, aviso às telas), que grava só esses campos sobre o que está gravado; produtos, preços, mesas, `aberta`, formas e taxa não mudam; quem não tem Cardápio continua sem mexer em produtos e preços |
| Editar item antes de enviar (07/12), pedido do dono: "quando o cliente envia os itens para a sacola não falta ter a opção de personalizar ali também caso esqueceu de algo" | **Botão "Editar"** (ícone editar) em cada item ainda não enviado, abrindo **a mesma janela do produto já preenchida** (tamanho, escolha incluída, adicionais com as quantidades, ingredientes tirados, observação e quantidade); o botão vira **"Salvar alterações · R$ X"** e o item é **trocado no mesmo lugar**, sem duplicar. Vale no cardápio do cliente, no app do garçom e no Lançar pedido do painel (também no Editar pedido) |

### Promoção no produto (07/12/2026)

Palavras do dono: "no item em cardapio colocar um botão promoção e quando ligado ele vai para a categoria promoção e lá contem um campo de valor somente enquanto a promoção estiver ligada. [...] e essa categoria sempre fica em primeiro".

| Tema | Decisão |
|---|---|
| Botão "Promoção" no produto (Cardápio › Produtos) | **Interruptor com rótulo.** Ligado, mostra o campo **"Preço promocional"** (`campo-moeda`). O campo só existe enquanto a promoção está ligada |
| Onde o item aparece | **Nas duas**: na categoria **"Promoções"** e na categoria dele (ex.: Lanches). O preço promocional vale nos dois lugares |
| Categoria "Promoções" | **Automática**: só aparece com pelo menos um item em promoção; **sempre em primeiro**; não pode ser criada, renomeada, excluída nem reordenada à mão |
| Preço para o cliente | **De/por**: o normal riscado e o promocional em destaque, com o selo "Promoção" |
| Produtos por tamanho (sucos, refrigerantes, cervejas) | Ao ligar, **um preço promocional por tamanho**. Tamanho sem preço promocional continua com o normal. O item só entra em Promoções se pelo menos um tamanho tiver preço promocional |
| Quando | **Antes da publicação** |
| Editar um pedido já enviado (07/12, depois da revisão) | **"Mantém o preço do pedido"**: "Os itens que já estavam no pedido e não foram mexidos mantêm o preço com que foram pedidos. Só o item novo ou alterado entra com o preço de agora." O preço original vem do pedido gravado; até a quantidade original vale o preço original, e as unidades a mais entram numa linha separada com o preço de agora |
| Nome da branch de trabalho (07/12) | **`lucas`**, no lugar de `qualidade`, nos dois repositórios: "pode renomear a branche minha para um nome mais adequado que identifique que é minha". A `qualidade` antiga foi apagada no repositório do Miguel, e o Lucas avisa o Miguel |
| Miguel na `sistema-real` (07/12) | **"Pode subir na sistema-real"**: o Miguel pode subir direto na branch do servidor Teste; o Rafael confere, junta na `lucas` e roda a suíte antes de cada envio |
