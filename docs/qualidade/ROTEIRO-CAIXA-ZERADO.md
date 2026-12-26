# Fomito · Roteiro do "caixa zerado"

Como o Grupo 3 Irmãos começa a operação real **sem** os pedidos, caixas e fechamentos feitos desde a entrada em produção (inclusive os de teste).

| | |
|---|---|
| Situação | **Proposta para aprovação do dono** (06/12/2026). **Nada aqui foi executado no Neon.** Nenhum banco foi alterado para escrever este roteiro. Depois do PR #35, a `main` está em `30fbea2`; o commit da produção está **a confirmar** (`PLANO-DE-PUBLICACAO.md`, quadro do início e 1.8). Em qualquer caso, o caixa **não** foi zerado. O bloco foi ensaiado de novo na revisão final de banco e no **ensaio final de 07/12 com a versão `852f24c`** (seção 4: passou, 43 de 43) |
| Decisão de origem | D3 do `PLANO-DE-PUBLICACAO.md` (06/12): "Começar com o caixa zerado". Combinado: roteiro próprio, backup antes, escopo exato aprovado pelo dono e execução **só com autorização explícita dele no momento** (ação destrutiva e irreversível) |
| Base lida | `qualidade` em `cc1f674`; `schema.sql`, `src/caixa/*`, `servicos.js`, `estado.js`, `loja.js`, `whatsapp.js`, `reativacao.js`, `avaliacoes.js`; planos das Etapas 3, 4 e 5 e as pastas `Fomito-etapa3/4/5` (tabelas novas `perfis` e `formas_pagamento`) |
| Números | Lidos **só para leitura** (`BEGIN READ ONLY … ROLLBACK`) na cópia local `fomito` (Neon de 02/12). **São indicativos**: no dia, a fotografia é refeita no Neon (seção 3, passo Z3) |
| Quem autoriza | **Lucas (dono)**: escopo, momento, backup, GO do bloco e qualquer restauração |

> ### ⛔ NÃO EXECUTAR SEM AUTORIZAÇÃO EXPLÍCITA DO DONO
> Todo comando que apaga ou altera dados neste documento (seção 3, passos Z5 e Z6) só roda com um "GO" do Lucas dado **no momento**, depois do backup confirmado. Um "ok" dado antes, num plano ou num ensaio, **não vale** como GO.

---

## 1. Inventário

### 1.1 Observações sobre a fonte

- Cópia local `fomito` (container `fomito-db18`, PostgreSQL 18), feita do Neon em 02/12. Depois disso ela foi usada localmente: o dia (turno) aberto aparece "juntado" até 05/12, o que não pode ter vindo do Neon. O Neon terá **mais** linhas (uso desde 02/12 e o teste com a equipe no dia da publicação).
- `wa_auth` está **vazia na cópia** (sessão do WhatsApp neutralizada). No Neon ela tem a sessão da loja: **não pode ser apagada nem alterada**.
- Datas no horário de Brasília. Valores de `caixa_*` em reais (o banco guarda centavos).

### 1.2 Tabelas

Legenda da coluna "Classe": **CONFIG** = configuração e cadastros da loja · **PESSOAS** = cadastro de clientes · **CONTROLE** = marcos técnicos · **MOVIMENTO** = movimento e histórico.

| Tabela | Linhas (cópia) | Período | O que contém | Classe | Na opção B |
|---|---:|---|---|---|---|
| `loja` | 1 | — (versão 130) | Configuração (`config`: som, caixa, marca, estoque, clientes, whatsapp, impressão) e cardápio (`cardapio`: 80 produtos, 15 categorias, adicionais, arquivados, `lanchonete` com mesas e taxa de entrega, `formasPagamento`, `cargas` já aplicadas) | CONFIG | Fica |
| `imagens` | 3 | 26 a 27/11 | Fotos e logo (2,4 MB) | CONFIG | Fica |
| `mesas` | 13 | — | Número e código do QR de cada mesa | CONFIG | Fica |
| `usuarios` | 5 | 26 a 30/11 | Equipe: 1 admin, 1 atendente, 2 garçons, 1 motoboy (`sessao_versao` = 0 em todos) | CONFIG | Fica |
| `wa_auth` | 0 na cópia | — | **Sessão do WhatsApp da loja** | CONFIG técnica | **Nunca tocar** |
| `push_config`, `push_inscricoes` | — (novas em 11/12) | a partir de 11/12 | Chaves das notificações push do servidor e os aparelhos que ligaram as notificações (cliente e equipe) | CONFIG técnica | Ficam (apagar `push_config` desliga as notificações de todos os aparelhos) |
| `mensalidade_conexao` | — (nova em 26/12) | a partir de 26/12 | Chave que liga o restaurante à mensalidade (Configurações › Financeiro). Vazia onde a chave fica no servidor | CONFIG técnica | Fica (apagar desliga a Mensalidade no painel) |
| `caixa_contas` | 7 | 30/11 e 01/12 | Caixas cadastrados: Balcão (gaveta), Cofre, Santander (banco), Máquina de Cartão (Cielo), "Histórico do caixa antigo" (desativado, criado pela migração), 2 bolsas (1 motoboy, 1 garçom). Guarda o **saldo** | CONFIG (com saldo) | Ficam, com saldo 0; o "Histórico do caixa antigo" sai |
| `caixa_categorias` | 28 | — | Plano de contas: 11 do sistema (com código), 4 travadas | CONFIG | Fica |
| `caixa_marcos` | 2 | 01/12 | `migracao_fase2` (6 turnos migrados, 1 aberto, histórico = caixa 5) e `caixas_restaurante` (5 caixas) | CONTROLE | **Fica (nunca apagar)** + entra `caixa_zerado_v1` |
| `clientes` | 5 | 26/11 a 01/12 | Celular, nome, endereços, senha (4), CPF (0), convênio (1 ativo), `contato` da mensagem a sumidos (0) | PESSOAS | Fica (opção C decide) |
| `estoque_itens` | 35 | 29/11 | Itens de estoque (ingredientes). **A confirmar no Neon**: podem ter sido criados só na cópia, quando o estoque ligava sozinho no computador local | CONFIG (estoque, 2ª versão) | Fica |
| `estoque_movimentos`, `fornecedores`, `compras` | 0, 0, 0 | — | Estoque desligado em produção | MOVIMENTO / CONFIG | Ficam (o bloco para se houver movimento de estoque) |
| `pedidos` | 28 | 26/11 a 01/12 | #1002 a #1030 · R$ 1.374,55 no total: 15 concluídos (R$ 790,20), 5 cancelados (R$ 275,44), **8 em andamento** (R$ 308,91). Inclui 3 pedidos de convênio (R$ 45,00) | MOVIMENTO | Sai |
| `comandas` | 16 | 26/11 a 01/12 | 14 fechadas (R$ 702,52; #2001 a #2011), **2 abertas** (mesas 1 e 10, R$ 89,97) | MOVIMENTO | Sai |
| `caixas` (turnos) | 8 | 26/11 a 01/12 | Dia da loja. 7 fechados e **1 aberto sem a marca `contabilidade = 'nova'`**. JSON `dados`: 36 movimentos no formato antigo, motoboys, garçons, bolsas, vendas, rápidas, correções, ajustes, dias juntados | MOVIMENTO | Sai |
| `caixa_sessoes` | 22 | 26/11 a 01/12 | Aberturas e fechamentos: 19 fechadas (16 vindas da migração), **3 abertas** (Balcão e as 2 bolsas) | MOVIMENTO | Sai |
| `caixa_movimentos` | 61 | 26/11 a 01/12 | Venda 34 (R$ 1.380,82) · repasse 22 (R$ 2.699,54, os dois lados) · ajuste de fechamento 3 (R$ 10,00) · ajuste da diferença 2 (R$ 6,00). 14 ligados a pedido, 8 a comanda, 34 a turno. Nenhum cancelado | MOVIMENTO | Sai |
| `caixa_repasses` | 11 | 26/11 a 01/12 | R$ 1.349,77 entre caixas | MOVIMENTO | Sai |
| `caixa_anexos` | 0 | — | Comprovantes | MOVIMENTO | Sai |
| `caixa_meses` | 0 | — | Meses travados | MOVIMENTO / CONTROLE | Sai |
| `wa_envios` | — (nova em 10/12) | últimos 7 dias | Registro das mensagens automáticas do WhatsApp ("As mensagens chegaram?"): pedido, tipo, situação. Sem a sessão do WhatsApp (essa é a `wa_auth`) | MOVIMENTO | Sai (fala de pedidos que saem; a numeração recomeça) |
| `caixa_auditoria` | 120 | 01 a 02/12 | Movimento 61, sessão 43, repasse 11, **conta 5** (criar, editar, excluir caixa) | MOVIMENTO (e cadastro) | Sai o de movimento, sessão, repasse e mês; fica o de conta, categoria, forma e config; entra 1 linha do zerar |
| `avaliacoes` | 10 | 29/11 | 7 de pedido, 3 de comanda, 6 com comentário (**aparecem no cardápio público**) | MOVIMENTO | Sai |
| `convenio_pagamentos` | 1 | 28/11 | R$ 22,00 | MOVIMENTO | Sai |

**Sequências:** `pedidos_num` em 1030 (o próximo pedido seria o **#1031**; a numeração foi desenhada para começar no #1001) e `comandas_num` em 2011 (próxima comanda **#2012**; começa em #2001). As demais são ids internos.

**Saldos guardados (cópia):** Balcão R$ 149,00 · Santander R$ 37,99 · Bolsa do motoboy R$ 125,00 · Bolsa do garçom R$ 100,00 · Cofre e Cielo R$ 0,00 → **R$ 411,99 nos caixas ativos**. "Histórico do caixa antigo" (desativado): R$ 964,83. Saldo guardado × soma dos movimentos: **sem diferença**.

**Convênio (cópia):** 1 conveniado, compras de R$ 45,00, pagou R$ 22,00 → **R$ 23,00 em aberto**. O devido não é guardado: é calculado dos pedidos e comandas pagos com convênio menos `convenio_pagamentos` (`servicos.js` `movimentosConvenio`).

### 1.3 JSON relevante

| Onde | O que guarda | Classe |
|---|---|---|
| `caixas.dados` | Turno: abertura, dias, fechamento e, no formato antigo, `movimentos`, `motoboys`, `garcons`, `bolsas`, `vendas`. Turno novo: só `contabilidade = 'nova'` e os dias | MOVIMENTO |
| `pedidos.dados` | Itens, endereço, pagamento, `pagamentoConvenio` (turno novo); Etapa 3: `origem = 'frente'`, `pagamentos[]`, `frenteChave` | MOVIMENTO |
| `comandas.dados` | Rodadas, pagamentos, `pagamentosConvenio`/`turnoConvenio`, aparelhos; Etapa 5: `servico` | MOVIMENTO |
| `caixa_movimentos.detalhes` | Turno, ref, desconto; Etapa 5: `taxa`, `recebimento` | MOVIMENTO |
| `loja.config` / `loja.cardapio` | Configurações e cardápio (Etapa 5: `config.caixa.taxaModo`, `config.mesa.servico`; espelho `cardapio.formasPagamento`) | CONFIG |
| `clientes.convenio` | Cadastro do convênio (CPF/CNPJ, limite, dia de fechamento) | PESSOAS |
| `clientes.contato`, `clientes.erros_senha` | Última mensagem a sumidos; tentativas de senha | PESSOAS |

### 1.4 O que as Etapas 3, 4 e 5 acrescentam

| Etapa | Novidade no banco | Classe | No zerar |
|---|---|---|---|
| 3 · Frente de caixa | Sem tabela nova. Venda direta = **pedido** concluído (`origem = 'frente'`); índice `pedidos_frente_chave` | MOVIMENTO | Sai junto com `pedidos` |
| 4 · Permissões | Tabela `perfis`; colunas `perfil_id`, `permissoes_mais`, `permissoes_menos`, `teto_ajuste` em `usuarios`; marcos `permissoes_v1` e `permissoes_v2_perfis_prontos` | CONFIG / CONTROLE | Fica |
| 5 · Formas e taxas | Tabela `formas_pagamento` (`caixa_padrao` → `caixa_contas` com `ON DELETE SET NULL`; `caixas int[]`); marco `formas_b1`; movimentos de taxa (origem `taxa`) e de serviço (linha `:serv`); serviço da mesa no JSON da comanda | CONFIG / CONTROLE / MOVIMENTO | Cadastro e marco ficam; taxas e serviço saem com os movimentos e as comandas |
| Lote 3C · Chave de envio | `pedidos.dados.envio` e o índice único `pedidos_envio`; coluna `convenio_pagamentos.chave` e o índice único `convenio_pagamentos_chave` | MOVIMENTO (os índices e a coluna são estrutura) | `dados.envio` sai com os pedidos e as chaves saem com os pagamentos de convênio; a coluna e os índices ficam, vazios |
| Cadastro com código | Coluna `clientes.conta_desde` | PESSOAS | Fica, nada a fazer |
| Frente de caixa · receber juntas e acrescentar (`da85504`) | Campos `acrescimos` e `recebidoJunto` no JSON de pedidos e comandas; índices `pedidos_recebido_junto` e `comandas_recebido_junto` (não únicos) | MOVIMENTO (os índices são estrutura) | Os campos saem com pedidos e comandas; os 2 índices ficam, vazios |
| Taxa por fatia (`da85504`) | `caixa_movimentos.detalhes.taxa.parte` (a parte da taxa de cada fatia de um recebimento conjunto) | MOVIMENTO | Sai com os movimentos (ensaio final de 07/12) |
| Convênio com crédito (07/12) | `pedidos.dados.estornoConvenio` (`credito`, `descontoDevolvido`, quem, quando, motivo) no pedido tirado do convênio | MOVIMENTO | Sai com os pedidos. O **crédito a favor** do cliente é calculado desses pedidos: depois do zerar ele também vira **R$ 0,00** (ensaio final: R$ 3,00 → R$ 0,00) |
| Perfil Cozinha (`852f24c`) | Perfil pronto **"Cozinha"** (só Pedidos e Comandas, sem valores), a chave `pedidos.valores` acrescentada aos perfis que já existiam e o marco **`permissoes_v3_perfil_cozinha`** | CONFIG / CONTROLE | Fica (perfis e marco). Na subida sobre o Neon de hoje, o marco roda uma vez (ensaio final: "Cozinha" criado e a chave entrou em Atendente, Caixa e Gerente). **Não escreve linha no log**: conferir pelo marco |
| Visão geral e Relatórios (07/12) | Índice `comandas_aberta_em` | Estrutura | Fica, vazio |

O bloco SQL (seção 3) **para sozinho** se encontrar uma tabela que não está nesta lista, para que nada criado depois deste roteiro fique de fora sem decisão.

---

## 2. Escopo: três opções

### 2.1 Comparação

| | **A · Zerar só os saldos** | **B · Apagar o movimento, manter cadastros** | **C · B + apagar clientes de teste** |
|---|---|---|---|
| Como | Pelo próprio sistema: um lançamento de ajuste por caixa com saldo, motivo "Início da operação" (detalhar se escolhida) | Um bloco SQL único e transacional (seção 3) | O mesmo bloco, com o passo 7 preenchido |
| Fica | Tudo | `loja`, `imagens`, `mesas`, `usuarios`, `wa_auth`, `caixa_contas` (saldo 0), `caixa_categorias`, `caixa_marcos`, `clientes`, estoque, `perfis`, `formas_pagamento`, auditoria de conta, categoria, forma e config, mais 1 linha `zerar` | Como B, menos os clientes da lista |
| Sai | Nada (entram lançamentos) | Pedidos, comandas, turnos, sessões, movimentos, repasses, anexos, meses travados, avaliações, pagamentos de convênio, auditoria de movimento, "Histórico do caixa antigo" | Como B + os clientes da lista |
| Saldos | 0 por ajuste | 0 (não há movimento) | 0 |
| Reversível | Sim (cancelar os ajustes) | Só pelo backup | Só pelo backup |

### 2.2 Prós e contras

**A · Zerar só os saldos**
- Prós: nada é apagado; histórico e auditoria preservados; desfaz cancelando os ajustes; sem SQL.
- Contras: **não entrega o "começar zerado"**: os pedidos de teste continuam na Visão geral, nos Relatórios (dezembro mistura teste e operação real), nos "mais pedidos" do cardápio, no histórico dos clientes e em Fechamentos; as **avaliações de teste continuam públicas** no cardápio; o convênio de teste segue devendo; os 8 pedidos em andamento e as 2 comandas abertas precisam ser concluídos ou cancelados um a um (os pagos geram estorno); o turno aberto no formato antigo precisa ser fechado; a numeração continua (#1031…).

**B · Apagar o movimento, manter cadastros**
- Prós: começo limpo em todas as telas (Caixas, Movimentações, Fechamentos, Pedidos, Relatórios, Visão geral, Convênios, cardápio sem avaliações de teste); o primeiro dia já nasce com `contabilidade = 'nova'` (some o risco da Fase C de um turno antigo aberto); cadastros, cardápio, equipe, caixas, permissões e formas intactos; o bloco é pequeno e conferido por dentro.
- Contras: **irreversível** sem o backup; o histórico do período de teste só existe no backup; se houve alguma venda **real** no período, ela também some (e uma conta de convênio real em aberto deixa de existir no sistema); clientes ficam sem histórico de pedidos (todos aparecem sem compras).

**C · B + clientes de teste**
- Prós: tira dados pessoais de pessoas de teste (bom para a LGPD, D12); página Clientes limpa.
- Contras: **não há como identificar o cliente de teste com segurança pelo banco**: não existe marca de teste, os 5 clientes da cópia têm cadastro completo e, depois de B, nenhum tem pedido. Só é seguro com **uma lista de celulares indicada pelo dono** (Painel › Clientes). Apagar um cliente real tira dele a senha, os endereços e o cadastro de convênio (ele se cadastra de novo).

### 2.3 Efeitos colaterais

| Assunto | A | B / C |
|---|---|---|
| **Numeração** | Continua (#1031, comanda #2012) | `DELETE` **não** volta a numeração. Para recomeçar: `ALTER SEQUENCE pedidos_num RESTART WITH 1001` e `comandas_num RESTART WITH 2001` (no bloco, opcional). O padrão do sistema é **#1001**, não #1. Seguro: o cliente acompanha o pedido pelo aparelho e pelo celular, e a avaliação exige o celular dono do pedido (`avaliacoes.js`), então um número repetido não mostra o pedido de outra pessoa. Só quem guardou uma mensagem antiga do WhatsApp com "#1005" pode estranhar ver o número de novo |
| **Marcos de migração** | Ficam | **Ficam todos** (`migracao_fase2`, `caixas_restaurante` e, depois da publicação, `permissoes_v1`, `permissoes_v2_perfis_prontos`, `permissoes_v3_perfil_cozinha` e `formas_b1`). Se `migracao_fase2` sumisse com turnos antigos no banco, a migração rodaria de novo e duplicaria movimentos. Com `caixas` vazia ela só gravaria o marco, mas não há motivo para arriscar. O bloco confere que os marcos existem e grava `caixa_zerado_v1` (impede rodar duas vezes) |
| **Caixa 1 e Cofre automáticos** | — | Não reaparecem: `contas.preparar()` só cria caixas quando não há **nenhum** caixa além do histórico, e os caixas ficam |
| **WhatsApp** | Nada | `wa_auth` não é tocada. O bloco não manda mensagem. Depois do reinício o WhatsApp reconecta pela sessão gravada (igual a um deploy). A mensagem a clientes sumidos só considera quem tem pedido (`reativacao.js`): sem pedidos, ninguém recebe até voltar a comprar (e hoje ela está desligada) |
| **Convênio em aberto** | Continua devendo | O devido vira **R$ 0,00** (na cópia: R$ 23,00 de 1 conveniado). O cadastro do convênio fica. Dívida **real** precisa ser cobrada ou anotada antes: não há como lançar um "saldo inicial" de convênio. O mesmo vale para o **crédito a favor** (convênio com crédito, 07/12): ele também vira R$ 0,00, porque sai junto com o pedido tirado do convênio. Crédito real precisa ser anotado ou devolvido antes |
| **Estoque desligado** | Nada | Itens ficam; não há movimento a apagar. O bloco **para** se encontrar movimento de estoque ou compra (não deveria existir com o estoque desligado) |
| **Caches do servidor** | — | Clientes (1 min), avaliações (1 min) e "mais pedidos" do cardápio (5 min) ficam em memória: **reiniciar o serviço** depois do bloco |
| **Cardápio** | Igual | "Os mais pedidos" some até haver vendas reais; nota da loja sem avaliações |
| **Dinheiro que existe de verdade** | — | "Zerado" é o sistema. O troco real da gaveta entra na **primeira abertura** (contagem ≠ R$ 0,00 → motivo "Início da operação"); saldos reais do Cofre ou do banco, se o dono quiser acompanhar, entram pelo "Saldo inicial" no cadastro do caixa |

### 2.4 Migrações das Etapas 3 a 5 rodando depois do zerar

| Migração | Efeito sobre um banco zerado |
|---|---|
| Etapa 3 · índice `pedidos_frente_chave` | Instantâneo (tabela vazia). Nada mais muda |
| Etapa 4 · `permissoes_v1` | Usa só `usuarios` e `perfis`, que ficam. Resultado igual ao de um banco não zerado |
| Etapa 5 · `formas_b1` | Lê `caixa_contas.recebe`, que fica. As formas nascem iguais. Se o zerar for **depois** da publicação (recomendado), o marco já existe e não roda de novo |
| Fase C · turno marcado | Sem turno nenhum, o primeiro "Abrir caixa" cria o dia já com `contabilidade = 'nova'` |
| `migracao_fase2`, `caixas_restaurante` | Não rodam (marcos ficam) |

Com a opção A nada muda nas migrações (rodam sobre o histórico, como no ensaio do plano de publicação).

### 2.5 Recomendação

**Opção B**, executada **na noite da publicação, depois do teste com a equipe e do aceite do dono**, com:
- numeração recomeçando em **#1001** e comanda **#2001** (se o dono concordar, pergunta 2);
- "Histórico do caixa antigo" apagado (é só um resto técnico da migração: desativado, sem uso depois de B);
- clientes **mantidos**; a opção C só para os celulares que o dono listar (inclusive os cadastrados no teste com a equipe).

Motivo de ser **depois** do deploy e do teste: o teste com a equipe (1 a 2 h, `PLANO-DE-PUBLICACAO.md` 4.3) lança pedidos, pagamentos e estornos reais na produção, que também precisam sair. Se o zerar viesse antes, seria preciso zerar duas vezes. Além disso, a "fotografia antes × depois" do deploy continua comparando dados de verdade, as migrações das Etapas 4 e 5 já terão rodado (seus marcos e cadastros ficam), e o caminho de volta do deploy (4.4 do plano) segue válido até o aceite.

---

## 3. Roteiro passo a passo (opção B)

### 3.1 Onde entra na publicação

| Quando (plano de publicação) | Passo |
|---|---|
| D-7 a D-1 | Dono responde às perguntas da seção 5; **ensaio do zerar aprovado** (seção 4) com o código final; bloco SQL da seção 3.4 ajustado ao escopo aprovado |
| Dia, H a H+2h30 | Publicação normal (merge, deploy, conferências, teste com a equipe, todos os caixas fechados) |
| H+2h45 | Decisão do dono: publicação aceita. **Se não for aceita, não zerar** (voltar a versão com os dados intactos é mais simples) |
| H+2h50 em diante | Passos Z0 a Z10 abaixo, antes do primeiro dia real |

**Servidor parado?** Não precisa. Desligar o serviço também derruba o WhatsApp sem ganho real. O que garante a consistência: loja fechada, telas fechadas, tudo fechado no sistema, e o bloco **trava as tabelas** (`ACCESS EXCLUSIVE`) e **desiste em 10 s** se alguém estiver usando. Depois do `COMMIT`, **reiniciar o serviço** no Render (limpa os caches e reconecta o WhatsApp pela sessão gravada).

### 3.2 Passos

| # | Passo | Quem | Parar se |
|---|---|---|---|
| Z0 | **GO do dono para iniciar o zerar** (separado do GO do merge) | Dono | Sem GO |
| Z1 | Loja fechada; equipe avisada para fechar todas as telas (painel, garçom, motoboy). Cardápio online sem pedidos chegando (se houver como marcar a loja fechada no cardápio, marcar; **a confirmar**) | Dono | — |
| Z2 | No sistema: concluir ou cancelar os pedidos do teste, fechar as comandas, **fechar todos os caixas e o dia**. Cobrar ou anotar convênio real em aberto (pergunta 4). Se for opção C: lista final de celulares de teste | Dono | Algo que não fecha |
| Z3 | **Fotografia antes** no Neon (3.3, só leitura). Preencher os marcadores do bloco com esses números | Dono → Claude confere | Diferença de saldo já existente; tabela fora da lista |
| Z4 | **Backup obrigatório** (3.5): ponto de restauração do Neon **e** `pg_dump`; conferir que o arquivo abre (`pg_restore --list`) | Dono | Backup não confirmado |
| Z5 | **Ensaio a seco no Neon:** rodar o bloco com `ROLLBACK` no lugar do `COMMIT`. Conferir a saída ("Sobrou movimento" não pode aparecer; números do resumo como o esperado). Nada muda nos dados. Só um contador interno avança 1 a cada rodada a seco (a sequência `caixa_auditoria_id_seq`, usada pelo `INSERT` da auditoria no passo 8): o PostgreSQL não volta esse contador no `ROLLBACK`. Não tem efeito: o próximo registro da auditoria só pula um número, e isso aparece apenas numa comparação fina da fotografia | Dono | Qualquer erro: investigar, não insistir |
| Z6 | **GO final do dono** → rodar o bloco com `COMMIT` | Dono | Sem GO |
| Z7 | Render › serviço › **Restart** (reinício, sem deploy). Log sem "migração … falhou" | Dono | Erro no log |
| Z8 | **Fotografia depois** (3.6) e telas: Caixas tudo R$ 0,00; Movimentações, Fechamentos, Pedidos e Relatórios vazios; Visão geral zerada; Convênios devendo R$ 0,00; cardápio sem avaliações; WhatsApp conectado; `GET /api/financeiro/conferir` com `diferencas: []`. Conferir **o que sobra de propósito** (seção 4, "Resultado do ensaio na revisão final de banco" e "Resultado do ensaio final (07/12)"), em especial a taxa e o prazo das formas, o serviço da mesa, os perfis e pessoas e os convênios cadastrados no teste | Dono → Claude confere | Diferença: caso 2 de 3.7 |
| Z9 | Primeiro dia real: abrir o caixa contando o troco de verdade (motivo "Início da operação"); saldo inicial do Cofre e do banco no cadastro, se o dono quiser acompanhar. Conferir que o dia nasceu com `contabilidade = 'nova'` e que o primeiro pedido é o #1001 | Dono / equipe | — |
| Z10 | Registro no `RELATORIO-MUDANCAS.md` (data, hora do GO, números antes e depois); `.dump` guardado **fora do repositório** pelo prazo que o dono decidir (tem dados pessoais) e depois apagado com autorização | Claude / Dono | — |

### 3.3 Fotografia antes (só leitura)

```sql
-- SÓ LEITURA. Rodar no Neon antes do backup; anotar tudo.
BEGIN READ ONLY;
SELECT current_database() AS banco,
  (SELECT count(*) FROM pedidos)              AS n_pedidos,
  (SELECT count(*) FROM comandas)             AS n_comandas,
  (SELECT count(*) FROM caixas)               AS n_turnos,
  (SELECT count(*) FROM caixa_movimentos)     AS n_movimentos,
  (SELECT count(*) FROM caixa_sessoes)        AS n_sessoes,
  (SELECT count(*) FROM caixa_repasses)       AS n_repasses,
  (SELECT count(*) FROM avaliacoes)           AS n_avaliacoes,
  (SELECT count(*) FROM convenio_pagamentos)  AS n_conv_pag,
  (SELECT count(*) FROM clientes)             AS n_clientes,
  (SELECT count(*) FROM usuarios)             AS n_usuarios,
  (SELECT count(*) FROM caixa_contas)         AS n_caixas_cadastrados,
  (SELECT count(*) FROM wa_auth)              AS n_wa_auth,
  (SELECT last_value FROM pedidos_num)        AS ultimo_pedido,
  (SELECT last_value FROM comandas_num)       AS ultima_comanda;
-- Nada aberto (as quatro devem dar 0)
SELECT (SELECT count(*) FROM caixas WHERE aberto) AS dias_abertos,
       (SELECT count(*) FROM caixa_sessoes WHERE aberta) AS caixas_abertos,
       (SELECT count(*) FROM comandas WHERE aberta) AS comandas_abertas,
       (SELECT count(*) FROM pedidos WHERE status NOT IN ('concluido','cancelado')) AS pedidos_em_andamento;
-- Caixas e saldos (centavos) + conferência saldo × movimentos (deve dar zero linhas)
SELECT id, nome, papel, ativo, saldo FROM caixa_contas ORDER BY id;
SELECT k.id, k.saldo, COALESCE(SUM(CASE WHEN m.direcao = 'entrada' THEN m.valor ELSE -m.valor END) FILTER (WHERE m.status = 'ativo'), 0) AS calculado
  FROM caixa_contas k LEFT JOIN caixa_movimentos m ON m.caixa = k.id GROUP BY k.id
HAVING k.saldo <> COALESCE(SUM(CASE WHEN m.direcao = 'entrada' THEN m.valor ELSE -m.valor END) FILTER (WHERE m.status = 'ativo'), 0);
-- Marcos (esperado: migracao_fase2, caixas_restaurante, permissoes_v1, permissoes_v2_perfis_prontos,
-- permissoes_v3_perfil_cozinha, formas_b1)
SELECT nome, em FROM caixa_marcos ORDER BY em;
-- Tabelas existentes (comparar com a lista do bloco, passo 3)
SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY 1;
-- Convênio por conveniado (sem nome nem celular: só valores). A conta do sistema depois do "convênio com crédito" (07/12):
-- compras − pagamentos − descontos + desconto devolvido nos estornos. Devido negativo = crédito a favor do cliente.
SELECT count(*) FILTER (WHERE dev > 0.005) AS conveniados_devendo, COALESCE(sum(dev) FILTER (WHERE dev > 0.005), 0) AS total_devido,
       count(*) FILTER (WHERE dev < -0.005) AS conveniados_com_credito, COALESCE(-sum(dev) FILTER (WHERE dev < -0.005), 0) AS total_credito FROM (
  SELECT c.telefone,
    COALESCE((SELECT sum(total) FROM pedidos p WHERE p.telefone = c.telefone AND p.dados->>'pag' = 'convenio' AND p.status <> 'cancelado'), 0)
  + COALESCE((SELECT sum((x->>'valor')::numeric) FROM comandas m, jsonb_array_elements(COALESCE(m.dados->'pagamentos', '[]')) x
               WHERE NOT m.aberta AND x->>'forma' = 'convenio' AND x->>'telefone' = c.telefone), 0)
  - COALESCE((SELECT sum(valor + COALESCE(desconto, 0)) FROM convenio_pagamentos g WHERE g.telefone = c.telefone), 0)
  + COALESCE((SELECT sum((p.dados->'estornoConvenio'->>'descontoDevolvido')::numeric) FROM pedidos p
               WHERE p.telefone = c.telefone AND p.dados->>'pag' = 'convenio' AND p.status = 'cancelado'
                 AND p.dados->'estornoConvenio' ? 'descontoDevolvido'), 0) AS dev
  FROM clientes c WHERE c.convenio IS NOT NULL) t;
-- O que sobra de propósito (Z2 e Z8): taxa e prazo das formas, serviço da mesa, modo da taxa e perfis
SELECT codigo, ativa, taxa_bp, taxa_fixa, prazo_dias, prazo_tipo FROM formas_pagamento ORDER BY ordem;
SELECT config->'mesa'->'servico' AS servico_mesa, config->'caixa'->>'taxaModo' AS taxa_modo FROM loja WHERE id = 1;
SELECT p.nome, p.sistema, cardinality(p.permissoes) AS permissoes, (SELECT count(*) FROM usuarios u WHERE u.perfil_id = p.id) AS pessoas FROM perfis p ORDER BY p.id;
ROLLBACK;
```

### 3.4 Bloco único (opção B, com C opcional)

Rodar com `psql` (não pelo editor web: o comportamento dele com `BEGIN … COMMIT` em várias instruções **está a confirmar**):

```sh
# A URL fica numa variável da sessão; nunca colada em arquivo ou conversa.
psql "$NEON_URL" -v ON_ERROR_STOP=1 -f "<PASTA_FORA_DO_REPO>/caixa-zerado.sql"
```

```sql
-- =====================================================================================
-- ⛔ NÃO EXECUTAR SEM AUTORIZAÇÃO EXPLÍCITA DO DONO (GO dado no momento, depois do backup)
-- Fomito · Caixa zerado · opção B (passo 7 = opção C, opcional) · bloco único
-- Marcadores <...> numéricos: preencher com a fotografia antes. Esquecer um = erro = nada acontece.
-- Marcadores de texto (data e hora do GO, nome de quem autorizou): esquecer um também para o bloco (passo 0).
-- Ensaio a seco (Z5 e seção 4): troque o COMMIT do fim por ROLLBACK.
-- =====================================================================================
BEGIN;
SET LOCAL lock_timeout = '10s';        -- alguém usando? desiste em vez de esperar
SET LOCAL statement_timeout = '5min';

-- 0. Banco certo (no ensaio: fomito_ensaio; nunca fomito nem fomito_teste) e marcadores de texto preenchidos
-- (decisão do dono de 07/12): entre aspas, um marcador esquecido não dá erro de sintaxe, e o bloco gravaria o próprio
-- texto do marcador no marco e na auditoria (passo 8). Vazio também para.
DO $$ BEGIN
  IF current_database() <> '<BANCO_ALVO>' THEN RAISE EXCEPTION 'Banco errado: %', current_database(); END IF;
  IF '<DATA_E_HORA_DO_GO>' LIKE '<%>' OR btrim('<DATA_E_HORA_DO_GO>') = '' THEN
    RAISE EXCEPTION 'Marcador de texto sem preencher: data e hora do GO.'; END IF;
  IF '<NOME_DE_QUEM_AUTORIZOU>' LIKE '<%>' OR btrim('<NOME_DE_QUEM_AUTORIZOU>') = '' THEN
    RAISE EXCEPTION 'Marcador de texto sem preencher: nome de quem autorizou.'; END IF;
END $$;

-- 1. Trava o que vai mudar (wa_auth NÃO entra: não é tocada)
LOCK TABLE pedidos, comandas, caixas, avaliacoes, convenio_pagamentos, clientes,
           caixa_contas, caixa_sessoes, caixa_movimentos, caixa_repasses, caixa_anexos,
           caixa_meses, caixa_auditoria, caixa_marcos
  IN ACCESS EXCLUSIVE MODE;

-- 2. Fotografia dentro da trava (some no fim da transação)
CREATE TEMP TABLE zerar_antes ON COMMIT DROP AS SELECT
  (SELECT count(*) FROM pedidos)             AS pedidos,
  (SELECT count(*) FROM comandas)            AS comandas,
  (SELECT count(*) FROM caixas)              AS turnos,
  (SELECT count(*) FROM caixa_movimentos)    AS movimentos,
  (SELECT count(*) FROM caixa_sessoes)       AS sessoes,
  (SELECT count(*) FROM caixa_repasses)      AS repasses,
  (SELECT count(*) FROM caixa_anexos)        AS anexos,
  (SELECT count(*) FROM caixa_meses)         AS meses,
  (SELECT count(*) FROM avaliacoes)          AS avaliacoes,
  (SELECT count(*) FROM convenio_pagamentos) AS convenio_pagamentos,
  (SELECT count(*) FROM caixa_auditoria)     AS auditoria,
  (SELECT count(*) FROM caixa_auditoria WHERE alvo IN ('movimento','sessao','repasse','mes')) AS auditoria_sai,
  (SELECT count(*) FROM caixa_contas)        AS contas,
  (SELECT count(*) FROM caixa_contas WHERE papel = 'historico') AS contas_historico,
  (SELECT COALESCE(sum(saldo), 0) FROM caixa_contas) AS soma_saldos,
  (SELECT count(*) FROM caixa_categorias)    AS categorias,
  (SELECT count(*) FROM caixa_marcos)        AS marcos,
  (SELECT count(*) FROM usuarios)            AS usuarios,
  (SELECT count(*) FROM clientes)            AS clientes,
  (SELECT count(*) FROM mesas)               AS mesas,
  (SELECT versao FROM loja WHERE id = 1)     AS loja_versao;
TABLE zerar_antes;

-- 3. Condições. Se qualquer uma falhar, a transação é desfeita e nada muda.
DO $$
DECLARE a record; fora text;
BEGIN
  SELECT * INTO a FROM zerar_antes;
  IF EXISTS (SELECT 1 FROM caixa_marcos WHERE nome = 'caixa_zerado_v1') THEN RAISE EXCEPTION 'O caixa já foi zerado (marco caixa_zerado_v1).'; END IF;
  IF EXISTS (SELECT 1 FROM caixas WHERE aberto) THEN RAISE EXCEPTION 'Há um dia aberto: feche todos os caixas antes.'; END IF;
  IF EXISTS (SELECT 1 FROM caixa_sessoes WHERE aberta) THEN RAISE EXCEPTION 'Há caixa aberto: feche todos antes.'; END IF;
  IF EXISTS (SELECT 1 FROM comandas WHERE aberta) THEN RAISE EXCEPTION 'Há comanda aberta.'; END IF;
  IF EXISTS (SELECT 1 FROM pedidos WHERE status NOT IN ('concluido','cancelado')) THEN RAISE EXCEPTION 'Há pedido em andamento.'; END IF;
  IF NOT EXISTS (SELECT 1 FROM caixa_marcos WHERE nome = 'migracao_fase2')
     OR NOT EXISTS (SELECT 1 FROM caixa_marcos WHERE nome = 'caixas_restaurante') THEN
    RAISE EXCEPTION 'Marco de migração ausente: pare e investigue.'; END IF;
  IF to_regclass('public.perfis') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM caixa_marcos WHERE nome = 'permissoes_v1') THEN
    RAISE EXCEPTION 'Etapa 4 no banco sem o marco permissoes_v1.'; END IF;
  IF to_regclass('public.formas_pagamento') IS NOT NULL AND NOT EXISTS (SELECT 1 FROM caixa_marcos WHERE nome = 'formas_b1') THEN
    RAISE EXCEPTION 'Etapa 5 no banco sem o marco formas_b1.'; END IF;
  IF EXISTS (SELECT 1 FROM estoque_movimentos) OR EXISTS (SELECT 1 FROM compras) THEN
    RAISE EXCEPTION 'Há movimento de estoque ou compra: decidir antes (o estoque deveria estar desligado).'; END IF;
  -- Caixa com destino no "Histórico do caixa antigo" (decisão do dono de 07/12): destino_outros é ON DELETE SET NULL,
  -- e o DELETE do passo 5 esvaziaria esse destino sem avisar. Caixa novo tem papel vazio: daí o IS DISTINCT FROM.
  IF EXISTS (SELECT 1 FROM caixa_contas k WHERE k.papel IS DISTINCT FROM 'historico'
               AND k.destino_outros IN (SELECT h.id FROM caixa_contas h WHERE h.papel = 'historico')) THEN
    RAISE EXCEPTION 'Um caixa tem como destino o Histórico do caixa antigo: investigar.'; END IF;
  SELECT string_agg(table_name, ', ') INTO fora FROM information_schema.tables
   WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name NOT IN (
     -- ficam
     'loja','imagens','mesas','usuarios','wa_auth','clientes','clientes_excluidos','caixa_contas','caixa_categorias','caixa_marcos',
     'estoque_itens','estoque_movimentos','fornecedores','compras','perfis','formas_pagamento','push_config','push_inscricoes','mensalidade_conexao',
     -- são zeradas
     'pedidos','comandas','caixas','avaliacoes','convenio_pagamentos','caixa_sessoes','caixa_movimentos',
     'caixa_repasses','caixa_anexos','caixa_meses','caixa_auditoria','wa_envios');
  IF fora IS NOT NULL THEN RAISE EXCEPTION 'Tabela fora do roteiro: %. Classifique antes de zerar.', fora; END IF;
  -- Os números são os da fotografia aprovada (nada entrou depois dela)
  IF (a.pedidos, a.comandas, a.turnos, a.movimentos, a.clientes)
     IS DISTINCT FROM (<N_PEDIDOS>::bigint, <N_COMANDAS>::bigint, <N_TURNOS>::bigint, <N_MOVIMENTOS>::bigint, <N_CLIENTES>::bigint) THEN
    RAISE EXCEPTION 'Os números mudaram desde a fotografia aprovada: %', row_to_json(a); END IF;
END $$;

-- 4. Apagar o movimento (na ordem das chaves estrangeiras)
DELETE FROM caixa_anexos;
DELETE FROM caixa_movimentos;          -- "substitui" aponta para a própria tabela: tudo sai no mesmo comando
DELETE FROM caixa_repasses;
DELETE FROM caixa_sessoes;
DELETE FROM caixa_meses;
DELETE FROM caixa_auditoria WHERE alvo IN ('movimento','sessao','repasse','mes');   -- fica o de conta, categoria, forma e config
DELETE FROM caixas;
DELETE FROM avaliacoes;
DELETE FROM convenio_pagamentos;
DELETE FROM comandas;
DELETE FROM pedidos;
DELETE FROM wa_envios;                 -- registro "As mensagens chegaram?" (7 dias): fala de pedidos que saem e de números que recomeçam

-- 5. Saldos a zero e o caixa técnico da migração
UPDATE caixa_contas SET saldo = 0 WHERE saldo <> 0;
DO $$ BEGIN
  -- IF aninhado (ensaio local de 06/12): num IF único com "AND", o PL/pgSQL prepara a consulta inteira e dá
  -- 'relation "formas_pagamento" does not exist' num banco sem a Etapa 5. Assim ela só é lida quando a tabela existe.
  IF to_regclass('public.formas_pagamento') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM formas_pagamento f JOIN caixa_contas k ON k.id = f.caixa_padrao OR k.id = ANY (f.caixas)
                WHERE k.papel = 'historico') THEN
      RAISE EXCEPTION 'Uma forma de pagamento usa o Histórico do caixa antigo: investigar.'; END IF;
  END IF;
END $$;
DELETE FROM caixa_contas WHERE papel = 'historico' AND NOT ativo;

-- 6. Numeração (só se o dono escolher recomeçar: pergunta 2; senão apague estas duas linhas)
-- RESTART regrava a sequência dentro da transação (o ROLLBACK desfaz; setval NÃO seria desfeito).
-- Confirmado no ensaio (seção 4, passo 5) antes de usar no ensaio a seco do Neon.
ALTER SEQUENCE pedidos_num RESTART WITH 1001;
ALTER SEQUENCE comandas_num RESTART WITH 2001;

-- 7. Opção C (só com a lista do dono; na opção B apague este passo e use 0 no passo 9)
-- DO $$ DECLARE n int; BEGIN
--   DELETE FROM clientes WHERE telefone IN (<'CELULAR1'>, <'CELULAR2'>);   -- só dígitos, como no cadastro
--   GET DIAGNOSTICS n = ROW_COUNT;
--   IF n <> <N_CLIENTES_APAGAR> THEN RAISE EXCEPTION 'Apagaria % clientes, a lista tem %.', n, <N_CLIENTES_APAGAR>; END IF;
-- END $$;

-- 8. Registro (marco impede rodar de novo; auditoria guarda o antes)
INSERT INTO caixa_marcos (nome, dados)
  SELECT 'caixa_zerado_v1', jsonb_build_object('motivo', 'Início da operação', 'decisao', '2026-12-06',
         'go', '<DATA_E_HORA_DO_GO>', 'antes', to_jsonb(z)) FROM zerar_antes z;
INSERT INTO caixa_auditoria (por, acao, alvo, alvo_id, antes, motivo)
  SELECT '<NOME_DE_QUEM_AUTORIZOU>', 'zerar', 'sistema', NULL, to_jsonb(z),
         'Início da operação: caixa zerado (decisão do dono de 06/12/2026)' FROM zerar_antes z;

-- 9. Conferência dentro da transação: se algo não bater, nada fica
DO $$ DECLARE a record; BEGIN
  SELECT * INTO a FROM zerar_antes;
  IF (SELECT count(*) FROM pedidos) + (SELECT count(*) FROM comandas) + (SELECT count(*) FROM caixas)
   + (SELECT count(*) FROM caixa_sessoes) + (SELECT count(*) FROM caixa_movimentos) + (SELECT count(*) FROM caixa_repasses)
   + (SELECT count(*) FROM caixa_anexos) + (SELECT count(*) FROM caixa_meses) + (SELECT count(*) FROM avaliacoes)
   + (SELECT count(*) FROM convenio_pagamentos) <> 0 THEN RAISE EXCEPTION 'Sobrou movimento.'; END IF;
  IF EXISTS (SELECT 1 FROM caixa_contas WHERE saldo <> 0) THEN RAISE EXCEPTION 'Sobrou saldo.'; END IF;
  IF (SELECT count(*) FROM caixa_contas) <> a.contas - a.contas_historico THEN RAISE EXCEPTION 'Caixas cadastrados mudaram.'; END IF;
  IF (SELECT count(*) FROM caixa_auditoria) <> a.auditoria - a.auditoria_sai + 1 THEN RAISE EXCEPTION 'Auditoria não bate.'; END IF;
  IF (SELECT count(*) FROM caixa_marcos) <> a.marcos + 1 THEN RAISE EXCEPTION 'Marcos não batem.'; END IF;
  IF (SELECT count(*) FROM usuarios) <> a.usuarios OR (SELECT count(*) FROM mesas) <> a.mesas
     OR (SELECT count(*) FROM caixa_categorias) <> a.categorias OR (SELECT versao FROM loja WHERE id = 1) <> a.loja_versao THEN
    RAISE EXCEPTION 'A configuração mudou: não deveria.'; END IF;
  IF (SELECT count(*) FROM clientes) <> a.clientes - <N_CLIENTES_APAGAR_OU_0> THEN RAISE EXCEPTION 'Clientes não batem.'; END IF;
END $$;

SELECT 'depois' AS momento, (SELECT count(*) FROM pedidos) AS pedidos, (SELECT count(*) FROM caixa_movimentos) AS movimentos,
       (SELECT count(*) FROM caixa_contas) AS caixas, (SELECT sum(saldo) FROM caixa_contas) AS soma_saldos,
       (SELECT count(*) FROM clientes) AS clientes, (SELECT count(*) FROM wa_auth) AS wa_auth;

COMMIT;   -- ensaio a seco: ROLLBACK
```

### 3.5 Backup obrigatório (antes do Z5)

```sh
# 1) Ponto de restauração no Neon: branch de segurança "antes-caixa-zerado-<AAAAMMDD-HHMM>"
#    ou hora exata anotada para restauração no tempo (conforme o plano do Neon: a confirmar, D7).

# 2) Cópia completa, guardada FORA do repositório (tem dados pessoais)
pg_dump "$NEON_URL" --format=custom --no-owner --no-privileges \
  --file="<PASTA_FORA_DO_REPO>/neon-antes-caixa-zerado-<AAAAMMDD-HHMM>.dump"

# 3) O arquivo abre e tem as tabelas
pg_restore --list "<PASTA_FORA_DO_REPO>/neon-antes-caixa-zerado-<AAAAMMDD-HHMM>.dump" | grep -c "TABLE DATA"
```

O `pg_dump` precisa ser da mesma versão do PostgreSQL do Neon ou mais nova (`PLANO-DE-PUBLICACAO.md` 3.2).

### 3.6 Conferência depois

Rodar as consultas da 3.3 de novo. Esperado:

| Item | Esperado |
|---|---|
| Pedidos, comandas, turnos, sessões, movimentos, repasses, anexos, meses, avaliações, pagamentos de convênio | **0** |
| Caixas cadastrados | Antes − 1 (sai o "Histórico do caixa antigo"); todos com saldo **0**; conferência saldo × movimentos sem linhas |
| Marcos | Os de antes + `caixa_zerado_v1` |
| Auditoria | Só as linhas de conta, categoria, forma e config + 1 linha `zerar` |
| Usuários, mesas, categorias, versão da loja, formas, perfis | **Iguais** aos de antes |
| Clientes | Iguais (B) ou antes − lista (C) |
| `wa_auth` | Com linhas (não foi tocada); WhatsApp conectado depois do reinício |
| Último pedido / comanda | Próximo pedido #1001 e comanda #2001 (se recomeçou); senão, a numeração de antes |
| Convênio em aberto | R$ 0,00 |
| Crédito a favor nos convênios | R$ 0,00 (sai com os pedidos tirados do convênio) |
| Índices da versão final | Os 10 existem, vazios (`PLANO-DE-PUBLICACAO.md` 3.4, item 13, mais `comandas_aberta_em`) |
| O que sobra de propósito | Conferido um a um (seção 4, "Resultado do ensaio final (07/12)") |

### 3.7 Como voltar

| # | Situação | O que fazer |
|---|---|---|
| 1 | Erro antes do `COMMIT` (condição, trava, número diferente) | Nada mudou: a transação foi desfeita. Ler a mensagem, corrigir a causa e repetir do Z3 |
| 2 | Depois do `COMMIT`, algo não bateu, **antes da primeira venda real** | Decisão do dono. Restaurar pelo **ponto do Neon** (branch de segurança ou restauração no tempo, a confirmar); conferir com a fotografia antes; reiniciar o serviço. Alternativa: restaurar o `.dump` num banco novo e apontar o `DATABASE_URL` para ele. A sessão do WhatsApp volta à de antes do zerar: pode ser preciso ler o QR Code de novo |
| 3 | Depois de começar a operação real | **Não restaurar** (apagaria vendas reais). O histórico do período de teste fica consultável no `.dump`, restaurado num banco à parte |

Voltar o **código** (rollback do deploy) depois do zerar continua seguindo a regra de ouro do plano: só com todos os caixas e o dia fechados.

---

## 4. Ensaio na cópia local

**Regras:** só no banco **`fomito_ensaio`** (container `fomito-db18`, porta 5443). Nunca no `fomito` (cópia de referência, só leitura) nem no `fomito_teste` (os testes apagam tabelas). Comandos que criam ou apagam bancos no Docker só com autorização do Lucas no momento.

1. **Montar o banco do ensaio.** De preferência com a cópia fresca do Neon (`PLANO-DE-PUBLICACAO.md` 3.2). Enquanto ela não existir, a partir da cópia local, só lendo o `fomito`:
   ```sh
   pg_dump -h 127.0.0.1 -p 5443 -U <USUARIO_LOCAL> -d fomito --format=custom --file="<PASTA_FORA_DO_REPO>/fomito-local.dump"
   createdb -h 127.0.0.1 -p 5443 -U <USUARIO_LOCAL> fomito_ensaio
   pg_restore -h 127.0.0.1 -p 5443 -U <USUARIO_LOCAL> -d fomito_ensaio --no-owner --no-privileges "<PASTA_FORA_DO_REPO>/fomito-local.dump"
   # Só no fomito_ensaio, antes de ligar qualquer servidor:
   psql -h 127.0.0.1 -p 5443 -U <USUARIO_LOCAL> -d fomito_ensaio -c "DELETE FROM wa_auth;"
   ```
2. **Subir a versão final** (com as Etapas 3, 4 e 5) no `fomito_ensaio`, com `.env` próprio (`DATABASE_URL` do ensaio, `WHATSAPP_SIMULAR=1`, `ESTOQUE=0`, `JWT_SECRET` local). Conferir no log que as migrações rodaram e que os marcos `permissoes_v1`, `permissoes_v2_perfis_prontos` e `formas_b1` foram gravados. É a mesma ordem do dia: publicar primeiro, zerar depois.
3. **Testes de recusa** (cada um deve parar com a mensagem certa e **nada** mudar; conferir com as contagens da 3.3):
   - marcador numérico sem preencher → erro de sintaxe;
   - marcador de texto sem preencher ou vazio (`<DATA_E_HORA_DO_GO>`, `<NOME_DE_QUEM_AUTORIZOU>`) → "Marcador de texto sem preencher: …";
   - um caixa com destino no "Histórico do caixa antigo" → "Um caixa tem como destino o Histórico do caixa antigo: investigar.";
   - `<BANCO_ALVO>` diferente → "Banco errado";
   - com o dia, o caixa, a comanda ou o pedido em andamento que a cópia já tem → "Há um dia aberto" e os outros;
   - número da fotografia errado de propósito → "Os números mudaram".
4. **Simular o dia:** no sistema do ensaio, lançar um pouco de tudo (como o teste com a equipe), concluir ou cancelar os pedidos, fechar as comandas e **todos os caixas**.
5. **Fotografia antes** (3.3) no `fomito_ensaio`, preencher os marcadores, **ensaio a seco** (`ROLLBACK`): as contagens continuam iguais depois **e `pedidos_num`/`comandas_num` continuam no último número** (prova que o `ROLLBACK` desfaz o `RESTART`). Se não continuarem, **tirar o passo 6 do ensaio a seco no Neon (Z5)**: lá a sequência voltaria a #1001 com pedidos existentes e o próximo pedido daria erro de número repetido.
6. **Rodar com `COMMIT`** e cronometrar. Conferência depois (3.6). Rodar outra vez: deve parar em "O caixa já foi zerado".
7. **Reiniciar o servidor** do ensaio: log sem "migração … falhou"; nenhum "Caixa 1" ou "Cofre" novo; marcos iguais.
8. **Primeiro dia simulado:** abrir o caixa com troco (motivo "Início da operação") → o dia nasce com `contabilidade = 'nova'`; pedido pelo cardápio (é o #1001?), mesa (comanda #2001 ao fechar), Frente de caixa com duas formas, convênio; fechar; "Conferir saldos" sem diferença; Relatórios, Visão geral, Clientes, Convênios e cardápio coerentes.
9. **Caminho de volta:** restaurar o `.dump` do passo 1 num segundo banco (`fomito_ensaio_volta`) e comparar com a fotografia antes; anotar o tempo.
10. **Registro** no `RELATORIO-MUDANCAS.md` (data, commit, tempos, números). Ao fim: apagar `fomito_ensaio`, `fomito_ensaio_volta` e os `.dump` (dados pessoais), com autorização do Lucas.

### Resultado do ensaio na revisão final de banco

- **A seco:** passou.
- **Valendo:** o bloco levou **48 ms**.
- **Primeiro dia:** a primeira venda da Frente de caixa foi o pedido **#1001**, e a primeira comanda, a **#2001**.
- **Rodar de novo:** recusado ("O caixa já foi zerado").

**O que sobra de propósito.** O bloco apaga só o movimento. Ficam, sem mudar, e precisam ser conferidos no Z8:
- a **taxa e o prazo das formas**, o **serviço da mesa** (`config.mesa.servico`) e o **modo da taxa** (`config.caixa.taxaModo`), se foram mexidos no teste com a equipe. Voltar ao valor certo pelo sistema antes do Z3 (o serviço da mesa fica desligado até os aparelhos atualizados, D14 do plano);
- **perfis, pessoas, caixas e bolsas** criados no teste;
- **clientes** cadastrados no teste (só saem na opção C, com a lista do dono);
- `clientes.erros_senha` e `clientes.contato` (tentativas de senha e última mensagem a sumidos);
- a **auditoria de forma e de config** (junto com a de conta e de categoria).

### Resultado do ensaio final (07/12)

Versão final `852f24c` no `fomito_ensaio` recriado a partir da cópia local, uso simulado pelos serviços do sistema, roteiro inteiro. Detalhes em `ensaio/ENSAIO-FINAL-CAIXA-ZERADO-0712.md`.

- **Subida:** idempotente (5 subidas, fotografias idênticas); o marco `permissoes_v3_perfil_cozinha` rodou uma vez sobre um estado igual ao do Neon de hoje e não escreve linha no log.
- **Recusas:** dia aberto, banco errado, marcador numérico e de texto sem preencher, número errado: todas pararam sem mudar nada.
- **A seco:** 0,31 s; só `caixa_auditoria_id_seq` avançou 1; `pedidos_num` e `comandas_num` continuaram no último número.
- **Valendo:** 0,29 s (psql pelo `docker exec`); conferência depois **43 de 43**.
- **Rodar de novo:** recusado ("O caixa já foi zerado").
- **Primeiro dia:** Frente **#1001**, pedido #1002, comanda **#2001**, receber juntas #2002; "Conferir saldos" sem diferença; Visão geral, Relatórios e Total de vendas batendo (R$ 74,97).

**O que sobra de propósito, para o Z8** (além da lista acima, todos conferidos iguais antes e depois no ensaio):
- **formas**: taxa, taxa fixa, prazo e caixas de cada forma (no ensaio, o crédito ficou com 1,99% + R$ 0,50 e 30 dias, como foi deixado);
- **serviço da mesa** ligado ou não, percentual e modo, e o **modo da taxa** (no ensaio ficou ligado, 10% incluso);
- **perfis**, inclusive o "Cozinha", e as **pessoas** criadas no teste (no ensaio, a "Cozinha (ensaio)");
- **cardápio**: o "Vai para a cozinha" de cada produto e a versão da loja (o bloco não toca na `loja`);
- **clientes** e **cadastros de convênio** criados no teste (o convênio fica ativo, com limite e dia de fechamento);
- a auditoria de **forma** (as de movimento e sessão saem).

---

## 5. Perguntas para o dono

1. **Escopo:** aprova a **opção B** (apagar o movimento, manter cadastros, apagar o "Histórico do caixa antigo")? Ou prefere A ou C?
2. **Numeração:** o próximo pedido volta a **#1001** (e a comanda a **#2001**) ou continua de onde parou?
3. **Clientes:** mantém todos (B) ou apaga os de teste (C)? Se C, mande a lista dos celulares de teste, incluindo os que forem cadastrados no teste com a equipe.
4. **Houve algo real no Neon desde 26/11** (venda, cliente, **convênio em aberto** ou **crédito a favor** de conveniado) que precise ser cobrado, devolvido ou anotado antes? Na cópia há 1 conveniado com R$ 23,00 em aberto, que deixa de existir no sistema.
5. **Momento e execução:** zerar na noite da publicação, depois do teste com a equipe e do seu aceite (recomendado)? Quem roda o bloco no Neon: você, ou o Claude com o seu GO no momento?
6. **Backup do período de teste:** por quanto tempo guardar o `.dump` (tem dados pessoais) antes de apagar?
