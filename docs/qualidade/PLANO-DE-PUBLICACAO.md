# Fomito · Plano de publicação da versão `qualidade`

Roteiro para levar a branch `qualidade` à produção (`main` → Render → Neon) com segurança, do ensaio à primeira semana de uso.

| | |
|---|---|
| Situação | **Rascunho para aprovação do dono** (06/12/2026). Nada aqui foi executado. |
| Base lida | `qualidade` em `6ce51d4`; `main` conhecida localmente em `d29f3b4` (último `fetch` em 05/12 22:48); branch `etapa3` em `328278a` |
| Destino | `main` (o Render publica sozinho a cada mudança: `render.yaml`, `branch: main`, `autoDeploy: true`) |
| Quem autoriza | **Lucas (dono)**: merge, deploy, troca de credenciais, restauração de banco e aceite de risco |
| Regra do dono | O Grupo 3 Irmãos **só usa o sistema depois da publicação da versão completa** (Etapas 3, 4 e 5 + preparação). `PLANO-CAIXA-E-CONFIGURACOES.md`, seção 12 |

**Legenda.** "**A confirmar**" marca o que não foi possível verificar daqui (sem acesso ao Render, ao Neon nem ao GitHub pela rede) ou que depende de uma etapa ainda não implementada. Nenhum valor de credencial aparece neste documento: os comandos usam marcadores como `<URL_NEON>`.

---

## 0. Como a publicação acontece hoje (o que o código mostra)

Fatos que orientam todo o plano:

1. **Merge na `main` = deploy automático.** `render.yaml`: `plan: free`, `branch: main`, `autoDeploy: true`, `buildCommand: npm ci --omit=dev`, `startCommand: npm start`, `healthCheckPath: /saude`.
2. **O banco muda sozinho quando o servidor liga** (`src/server.js:84-97`, função `iniciar`), nesta ordem:
   1. `schema.sql` inteiro, numa chamada só (`server.js:85`). Vários comandos numa única chamada rodam no PostgreSQL como **uma transação implícita**: ou tudo entra, ou nada entra, e as travas de cada tabela ficam presas até o fim do arquivo;
   2. `loja.carregar()` (`src/loja.js`): configuração, cardápio, cargas do Grupo 3 Irmãos (com marcas próprias) e a troca dos textos antigos do WhatsApp (`loja.js:24-35` e `:57`);
   3. `caixa.preparar()` (`src/caixa/index.js:19-35`): categorias e caixas padrão e as migrações com marco em `caixa_marcos`. **Atenção:** uma falha nessas migrações **não impede a subida**, só aparece no log (`index.js:21-34`). O log precisa ser lido;
   4. `criarAdminInicial()` (`src/setup-db.js:11-25`);
   5. `app.listen` (só aí `/saude` responde);
   6. `whatsapp.iniciar()` (reconecta pela sessão gravada na tabela `wa_auth`, `whatsapp.js:255-261`) e `reativacao.iniciar()` (mensagens a clientes sumidos, 2 min depois e a cada hora, `reativacao.js:61-64`).
3. Se o passo 1 a 4 falhar, o processo sai (`server.js:99-102`) e `/saude` nunca responde. **A confirmar:** que o Render, nesse caso, mantém a versão anterior no ar (é o comportamento esperado de um deploy com health check, mas não foi verificado neste serviço).
4. **`ADMIN_PASSWORD` só cria o primeiro administrador** (`setup-db.js:12`: se já existe um admin, não faz nada). Trocar a variável no Render **não troca** a senha do admin que já existe: a troca é pelo sistema (menu do usuário › Alterar minha senha, ou Equipe).
5. **Trocar o `JWT_SECRET` desconecta todo mundo** (`auth.js:5`): equipe e clientes logados no cardápio entram de novo. É esperado; só precisa ser avisado.
6. **A sessão do WhatsApp mora no banco** (`wa_auth`). Qualquer servidor que suba com uma cópia do banco de produção **reconecta o WhatsApp da loja** e pode derrubar a conexão de produção ou mandar mensagem a cliente real. Isso vale para o ensaio (seção 3) e para a sobreposição de servidores no deploy.
7. **Um servidor só.** O id dos pagamentos parte do princípio de uma instância (`RELATORIO-MUDANCAS.md`, Fase C P3-P5). A sobreposição curta do deploy está coberta (id com 3 dígitos sorteados e recusa em caso de repetição), mas o serviço **não pode** ser escalado para duas instâncias.
8. **Há outro serviço no Render, o "Teste"** (`prontito.onrender.com`, citado em `loja.js:121-126`). **A confirmar:** de qual branch ele publica e qual banco usa.
9. **Permissão no GitHub.** O push está desligado de propósito neste repositório local (`origin` com push `PUSH-DESATIVADO-trabalho-local`). Pelo registro de 02/12, o Lucas tem só leitura em `HenriqueSant2704/Fomito`. **A confirmar:** quem faz o merge (Miguel ou o dono do repositório) e por qual caminho (PR a partir de um fork ou de uma branch entregue a ele).

---

## 1. Pré-requisitos (nada é publicado sem todos marcados)

### 1.1 Decisões

| # | Decisão | Situação |
|---|---|---|
| D1 | Publicação **completa**: Etapas 3, 4 e 5 + preparação | ✅ Decidida (05/12, seção 12 do plano do caixa) |
| D2 | Merge e deploy **só com autorização do dono**; push local continua desligado até lá | ✅ Decidida |
| D3 | **Dados que já estão no Neon** (pedidos, caixas e fechamentos feitos desde a entrada em produção, inclusive os de teste): ficam como estão ou o Grupo 3 Irmãos começa com o caixa zerado? | ❓ **A decidir.** Apagar dados é ação destrutiva: se for o caso, vira roteiro próprio, com backup e autorização explícita. A recomendação é **não apagar nada** e, se preciso, zerar saldos por lançamentos de ajuste com motivo |
| D4 | Data, horário (fora do pico, com o caixa do dia fechado) e duração da janela | ❓ A decidir (horário de funcionamento da loja **a confirmar**) |
| D5 | Quem faz o merge na `main` e por qual caminho (ver 0.9) | ❓ A confirmar com o Miguel |
| D6 | Plano pago do Render (o atual `plan: free` dorme sem acesso e reinicia com frequência; `RELATORIO-MUDANCAS.md`, "Pontos para discutir") | ✅ Combinado. **Plano exato e se o serviço é gerido pelo Blueprint (`render.yaml`) ou pelo painel: a confirmar** |
| D7 | Plano do Neon: janela de restauração (PITR) e limite de horas de computação. Com a loja aberta, o painel consulta o servidor a cada 3 s e o WhatsApp grava a sessão, então o banco quase não "dorme" | ❓ **A confirmar** no painel do Neon |
| D8 | Repositório `HenriqueSant2704/Fomito` é **público**: tornar privado antes de um cliente pagante | ❓ A decidir com o gestor |
| D9 | Senha mínima de 4 caracteres e conta da equipe sem trava após tentativas erradas (`RELATORIO-MUDANCAS.md`, "Pontos para discutir") | ❓ Publicar assim (aceite de risco do dono) ou corrigir antes |
| D10 | **Lote 3 · Telas e rede** (tela travada ou desatualizada sem aviso com rede ruim; avisos do motoboy e do garçom no Android). Era um dos 4 lotes de **bloqueadores** da auditoria e está "A fazer" em `RELATORIO-MUDANCAS.md`, "Próximos lotes" | ❓ **A decidir:** entra antes da publicação ou o dono aceita o risco |
| D11 | NFC-e: o Fomito **não emite** nota. Confirmar com o contador como a loja emite (outro sistema, maquininha) e se pode começar assim | ❓ Combinado; resposta do contador **a confirmar** |
| D12 | LGPD: o sistema guarda nome, telefone, endereços, histórico de pedidos e avaliações de clientes e manda mensagens automáticas (inclusive a clientes sumidos). **Não há política de privacidade no sistema** (busca por "privacidade" e "LGPD" em `public/` e `src/` sem resultado) | ❓ Redigir a política, decidir onde aparece (cardápio do cliente e cadastro: exige mudança de código, lote pequeno) e se a mensagem a clientes sumidos fica ligada |
| D13 | Congelamento combinado com o Miguel (ver 1.6) | ❓ A combinar |
| D14 | Serviço da mesa (Etapa 5) só é ligado **depois** que os celulares dos garçons estiverem com a versão nova (app antigo é recusado ao fechar conta com serviço) | Recomendação do plano da Etapa 5 |
| D15 | Organização do cardápio em 6 categorias (aprovada em 06/12): aplicar pelo painel em produção **antes** da última cópia para o ensaio, para o ensaio já cobrir o cardápio final; marcar Bebidas como "não vai para a cozinha" logo depois da publicação (sem isso a Frente de caixa não vende bebida: risco da Etapa 3) | ❓ A confirmar com o dono |
| D16 | Pendências de "Pontos para o dono decidir" ainda abertas no `RELATORIO-MUDANCAS.md` (ex.: rótulo "Confirmar entrega" do motoboy; aviso à equipe sobre a troca do botão de dinheiro pelo "Pagamento") | ❓ Fechar todas antes |

### 1.2 Etapas concluídas

| Bloco | Situação em 06/12/2026 | Falta |
|---|---|---|
| Lotes 1, 2, 2b, 4 e 5 | ✅ Commitados na `qualidade` | Conferência no navegador onde indicado |
| Lote 3 · Telas e rede | ⛔ **A fazer** | Ver D10 |
| Lote 6 · Fase A e Fase C (P0 a P6) | ✅ Commitados; Fase C conferida pelo dono (02/12) | — |
| Etapa 1, ajustes e Etapa 2 (Caixas, Movimentações, Nova movimentação) | ✅ Commitados | Conferência do dono no navegador |
| Junção com a produção (`main d29f3b4`) | ✅ 3 revisões independentes | Conferência no navegador; nova junção se a `main` mudou (1.6) |
| Telas mais limpas, filtro de Pedidos, Menu do usuário, Menu lateral, Ativar e desativar caixa | ✅ Commitados (260/260 em 06/12) | Conferência no navegador |
| **Etapa 3 · Frente de caixa** | 🟡 Lotes 1 a 5 (servidor) commitados na branch `etapa3`; lotes 6 a 8 (telas, registro, revisão) **em andamento**, com alterações não commitadas na pasta `Fomito-etapa3` | Lotes 6 a 8, revisão independente (mexe em dinheiro), junção na `qualidade` |
| **Etapa 4 · Permissões** | ⛔ Não iniciada (`etapa4` = `qualidade`) | Lotes 0 a 7, revisão de segurança, ensaio da migração de permissões |
| **Etapa 5 · Formas de pagamento e taxas** | ⛔ Não iniciada (`etapa5` = `qualidade`) | Lotes 0 a 10, teste "publicação neutra", revisão independente |

### 1.3 Revisões

- [ ] Revisão independente da Etapa 3 (dinheiro), da Etapa 4 (segurança e escalada de privilégio) e da Etapa 5 (dinheiro).
- [ ] Revisão independente **da versão final inteira** contra a `main` atualizada (`git diff origin/main..<commit final>`), com foco em: compatibilidade do banco com a versão anterior, migrações, `server.js` e rotas sem guarda.
- [ ] Este plano revisado depois que as Etapas 3, 4 e 5 estiverem prontas (a seção 2.3 é baseada nos planos técnicos, não no código final).

### 1.4 Testes

- [ ] Suíte completa com banco verde no commit final (`node --env-file=.env --test --test-concurrency=1 test/*.test.js`, banco `fomito_teste`). Referência: 260/260 na `qualidade` em 06/12.
- [ ] Testes de equivalência da Fase C (`test/fase-c-equivalencia.test.js`), do turno antigo (`test/juncao-turno-antigo.test.js`) e os novos das etapas: migração e equivalência de permissões e mapa de rotas (Etapa 4), "publicação neutra" (Etapa 5, lote 0).
- [ ] `node --check` em todos os JS alterados e `git diff --check` limpo.
- [ ] **Ensaio aprovado** (seção 3) com uma cópia do Neon de no máximo 48 h antes da publicação.

### 1.5 Conferência do dono no navegador

Roteiros já escritos e ainda pendentes no `RELATORIO-MUDANCAS.md`: Etapa 1 (seção "Roteiro de conferência", ~linha 614), Etapa 1 ajustes e Etapa 2 (~714), enquadramento em notebook 14" (~844), junção com a produção (~1070), telas mais limpas (~1240), menu do usuário (~1402), menu lateral e ativar/desativar caixa (fim do arquivo). Mais os roteiros que as Etapas 3, 4 e 5 vão gerar.

- [ ] Todos conferidos e com "OK do dono" registrado no relatório.

### 1.6 Preparação operacional

- [ ] **Miguel:** combinar o congelamento da `main` (nenhuma subida a partir de D-2 até o fim do teste com a equipe), pedir a lista do que ele subiu desde 02/12 e fazer a junção na `qualidade` (com testes) antes do ensaio final. Avisar o que muda no trabalho dele: os testes dele foram reescritos para o caminho novo (`pago-antes.test.js`, `editar-pedido.test.js`), o botão de dinheiro do cartão saiu (fica o "Pagamento"), "Fechar conta" do Aguardando pagamento mudou (não reabre sozinha), o caixa passa a ter uma contabilidade só e a venda rápida dá lugar à Frente de caixa. Depois da publicação, ele trabalha a partir da `main` nova.
- [ ] **Credenciais** trocadas (seção 4, D-1): senha do Neon, `JWT_SECRET`, senha do admin. Nenhum valor em conversa, documento ou commit.
- [ ] **Render:** plano pago ativo e confirmado (o serviço não dorme mais); **uma instância só**.
- [ ] **Neon:** backup e caminho de volta testados (seção 4.4): restauração de um ponto no tempo ou branch de segurança, **a confirmar** conforme o plano.
- [ ] **Aparelhos:** computador do balcão com a impressora configurada; celulares de garçons e motoboys com acesso; **celular do WhatsApp da loja à mão** no dia (pode ser preciso ler o QR Code de novo).
- [ ] **Equipe:** avisada do horário, com logins e senhas em mãos; quem testa o quê definido (seção 4.3).
- [ ] **Contato de suporte** configurado (Configurações › suporte; o padrão em `src/padrao/config.json` é o WhatsApp do Miguel). **A confirmar** quem atende no primeiro dia.

---

## 2. Inventário do que muda no banco

### 2.1 Como as mudanças rodam

- Tudo roda **ao ligar o servidor**, na ordem da seção 0.2. Não existe passo manual de migração (o `npm run db:setup` faz o mesmo que o servidor).
- O `schema.sql` é idempotente (`IF NOT EXISTS`) e roda **em toda subida**, inclusive na versão anterior se for preciso voltar. Por isso as mudanças precisam continuar **compatíveis com o `schema.sql` da versão anterior** (ver 2.5).
- Os índices são criados **sem** `CONCURRENTLY` (não é possível dentro da transação implícita): enquanto um índice é criado, **as escritas na tabela esperam**. As leituras continuam.
- `ALTER TABLE` pega trava exclusiva: **leituras e escritas** na tabela esperam até o fim do `schema.sql` inteiro.
- Durante o deploy, a versão anterior continua atendendo enquanto a nova sobe. As travas da nova podem atrasar por alguns segundos as requisições da anterior. Por isso: fora do pico e com a loja parada.

### 2.2 Já na branch `qualidade` (diferença para a `main d29f3b4`)

| # | Mudança | Onde | Trava | Tempo esperado | Volta atrás? | Risco |
|---|---|---|---|---|---|---|
| A1 | Coluna `usuarios.sessao_versao int NOT NULL DEFAULT 0` | `schema.sql:19` | Exclusiva em `usuarios` (todo pedido logado lê `usuarios` em `lerSessao`) | Instantâneo (default constante: só metadado, PostgreSQL 11+; versão do Neon **a confirmar**) | Sim: a versão anterior ignora a coluna | Baixo. Com 0, a marca da sessão é a mesma de antes (`auth.js:15-21`): **ninguém é deslogado**. Quem usar "Sair de todos" ou trocar a senha (versão > 0) sai se voltar a versão anterior; basta entrar de novo |
| A2 | Índice `caixa_mov_comanda` | `schema.sql:363` | Escrita em `caixa_movimentos` | Proporcional ao tamanho: **medir no ensaio** | Sim (`DROP INDEX`; a versão anterior ignora) | Baixo |
| A3 | Índice parcial `pedidos_convenio_turno` | `schema.sql:366` | Escrita em `pedidos` | Medir no ensaio (só linhas com `pagamentoConvenio` entram, mas a tabela inteira é lida) | Sim | Baixo; trava pedidos novos por instantes |
| A4 | Índice parcial `comandas_convenio_turno` | `schema.sql:367` | Escrita em `comandas` | Medir no ensaio | Sim | Baixo |
| A5 | *(já existe, roda em todo boot)* `DROP/ADD CONSTRAINT usuarios_perfil_check` | `schema.sql:15-16` | Exclusiva em `usuarios` + leitura da tabela | Instantâneo (tabela pequena) | — | Já acontece hoje em todo deploy. Fica registrado porque a Etapa 4 **não pode** mudar os valores de `perfil` |
| B1 | Textos padrão antigos das mensagens do WhatsApp trocados pelos novos (só os **iguais** ao padrão antigo; os escritos pelo dono ficam) | `loja.js:24-35` e `:57`; lista em `src/padrao/whatsapp-textos-antigos.json` | `UPDATE` em `loja` (1 linha) | Instantâneo | **Não volta sozinho** (só pelo backup ou editando à mão). Inofensivo: a versão anterior usa o texto gravado | Baixo |
| B2 | **Marca do turno** `caixas.dados.contabilidade = 'nova'` | `servicos.js:177` | — | — | **Não** é migração: acontece no **primeiro dia aberto depois da publicação**. A partir daí, voltar a versão anterior **com esse dia aberto quebra os recebimentos**; com ele fechado, a página desse dia perde a lista de pagamentos na versão anterior (`RELATORIO-MUDANCAS.md`, Fase C, "Riscos para a publicação") | **Alto se voltar** com o dia aberto. É o ponto que define o caminho de volta (4.4) |
| B3 | Migrações com marco que **já existem na `main`**: `migracao_fase2` (`caixa/migracao.js:100-111`) e `caixas_restaurante` (`caixa/contas.js:57-71`), ambas com `LOCK TABLE caixa_marcos` | — | — | Nada, se os marcos já estão no Neon | — | **A confirmar no ensaio:** `SELECT nome, em FROM caixa_marcos` deve listar as duas antes da subida |
| B4 | Categorias do sistema e caixas padrão (`caixa/contas.js:41-50`) | — | `INSERT ... ON CONFLICT DO NOTHING` | Instantâneo | — | Nada muda numa loja que já tem caixas |

### 2.3 Previstas nas Etapas 3, 4 e 5 (pelos planos técnicos; **revisar quando o código existir**)

| # | Mudança | Origem | Trava | Volta atrás? | Risco |
|---|---|---|---|---|---|
| C1 | Índice **único** parcial `pedidos_frente_chave` em `pedidos ((dados->>'frenteChave')) WHERE dados ? 'frenteChave'` | Etapa 3 (já no `schema.sql` da branch `etapa3`) | Escrita em `pedidos` | Sim (a versão anterior ignora) | Baixo. Nenhum pedido de hoje tem `frenteChave`, então não falha por repetição |
| C2 | Produto com `online` e `cozinha` no JSON do cardápio (sem `ALTER`; campo ausente = comportamento de hoje) | Etapa 3 | — | Sim (a versão anterior ignora os campos) | Médio na operação: com "Vai para a cozinha" ligado em tudo, a Frente de caixa só vende depois que o dono desmarcar as bebidas (D15) |
| C3 | Tabela nova `perfis`; colunas `perfil_id`, `permissoes_mais`, `permissoes_menos`, `teto_ajuste` em `usuarios` | Etapa 4 | Exclusiva em `usuarios` (instantâneo: colunas sem default) | Sim: `usuarios.perfil` não muda e a versão anterior usa só ele | Baixo no banco |
| C4 | Migração **com marco `permissoes_v1`** e `LOCK`: cria o perfil "Atendente" com exatamente o que o atendente pode hoje e liga a ele os atendentes sem perfil (este passo se repete a cada subida). Precisa rodar **antes** do `listen` | Etapa 4 (`src/permissoes.js preparar()`) | `LOCK` próprio | Sim (versão anterior ignora `perfis`) | **Alto se errar:** "ninguém pode perder nem ganhar acesso". Coberto por testes de equivalência e pelo ensaio (3.4, item 6) |
| C5 | Tabela nova `formas_pagamento` e carga **com marco `formas_b1`**: as 4 formas atuais, "Vale-refeição" e "Pago no app" desligadas e o convênio; os caixas de cada forma vêm de `caixa_contas.recebe` | Etapa 5 | Nenhuma em tabela existente | Sim | Médio: a carga precisa ser **neutra** (taxa 0, prazo 0, mesmo caixa padrão, serviço desligado). Coberto pelo teste "publicação neutra" e pelo ensaio |
| C6 | **Troca do CHECK de `caixa_movimentos.origem`** (o plano cria a origem `taxa`; **a confirmar** o desenho final) | Etapa 5 (e `FASE-B1-PLANO-TECNICO.md`, "Riscos") | **Exclusiva em `caixa_movimentos`** + leitura da tabela inteira para validar | Sim, se a nova lista **contiver** todas as origens antigas: o bloco `DO $$` da versão anterior (fim do `schema.sql`) só recria o CHECK se ele **não** tiver `ajuste_diferenca`; com a lista nova contendo `ajuste_diferenca`, a versão anterior o mantém | **Médio:** é a trava mais longa da publicação. Medir no ensaio. Sugestão para quem implementar: mesmo padrão do bloco atual (`IF NOT EXISTS ... LIKE '%taxa%'`) e, se o tempo medido for alto, `ADD CONSTRAINT ... NOT VALID` seguido de `VALIDATE CONSTRAINT` |
| C7 | **Espelhos de compatibilidade**: as formas continuam gravadas também em `cardapio.formasPagamento` e o que cada caixa recebe em `caixa_contas.recebe` | Etapa 5 | — | — | É o que deixa a versão anterior e as telas antigas em cache funcionando (ver 4.4) |
| C8 | Configurações novas no JSON da loja: `config.caixa.taxaModo`, `config.mesa.servico`; taxa de entrega passa a ser salva por `PUT /loja/entrega` | Etapa 5 | `UPDATE` em `loja` | Sim (a versão anterior ignora) | Baixo |
| C9 | Categorias de sistema novas (ex.: `taxa_servico`; `comissao_app` já existe sem código) | Etapa 5 | `INSERT` | Sim | Baixo |

### 2.4 Ordem de execução na subida da versão final

1. `schema.sql` (uma transação): A5 → A1 → (C3) → índices A2, A3, A4, (C1) → (tabelas `perfis`, `formas_pagamento`) → (C6) no bloco `DO $$` do fim. **Se qualquer comando falhar, nada entra e o servidor não sobe.**
2. `loja.carregar()`: cargas do Grupo 3 Irmãos (já aplicadas: nada muda) → B1.
3. `caixa.preparar()`: B4 → B3 (nada, se os marcos existem) → (C5, carga das formas, se for chamada aqui; **a confirmar** onde a Etapa 5 a coloca).
4. (C4, migração das permissões) — antes do `listen`.
5. `criarAdminInicial()`: nada (já há admin).
6. `listen` → `/saude` responde → o Render passa o tráfego.
7. WhatsApp reconecta; reativação agenda a primeira rodada para 2 min depois.
8. **No primeiro "Abrir caixa" do dia seguinte:** B2 (turno marcado).

### 2.5 Resumo: o que volta pelo Render e o que só volta pelo backup

| Volta com o deploy anterior (o banco aceita a versão anterior) | Só volta restaurando o banco |
|---|---|
| A1 a A4, C1, C3, C5, C8, C9 (aditivas: a versão anterior ignora) | B1 (textos do WhatsApp; inofensivo) |
| C6, **se** a lista nova contiver as origens antigas | Qualquer lançamento feito depois da publicação: pagamentos com taxa (`origem = taxa`), serviço da mesa, vendas da Frente de caixa com várias formas, perfis e permissões criados |
| | B2: dias marcados já fechados ficam sem a lista de pagamentos na página do dia da versão anterior |

---

## 3. Ensaio na cópia local

Objetivo: subir a versão final sobre uma cópia **fresca** do Neon, medir o tempo da subida, provar que os números não mudam e simular a troca de versão com o dia aberto.

### 3.1 Regras do ensaio

- **Não usar o banco `fomito`** do container `fomito-db18`: ele é a cópia de referência, só leitura. Criar um banco **separado**, por exemplo `fomito_ensaio`, no mesmo container (porta 5443). Nunca usar `fomito_teste` (os testes apagam tabelas).
- **Neutralizar o WhatsApp antes de ligar qualquer servidor** na cópia (0.6): apagar a sessão **só no banco do ensaio** e ligar o modo simulado (`WHATSAPP_SIMULAR=1` mostra as mensagens no terminal, `whatsapp.js:163-166`).
- Estoque igual ao da produção: `ESTOQUE=0` (sem a variável, o computador local liga o estoque sozinho, `loja.js:124-126`).
- `JWT_SECRET` do ensaio **diferente** do de produção (qualquer texto local com 16+ caracteres).
- O arquivo da cópia tem dados pessoais de clientes: guardar **fora do repositório** (o `.gitignore` não cobre `*.dump`) e apagar ao fim do trabalho, com autorização do Lucas.
- Quem roda os comandos que tocam no Neon e no Docker é o **Lucas** (ou o Claude, com autorização explícita no momento). A URL do Neon fica numa variável de ambiente da sessão, nunca colada em conversa ou arquivo.

### 3.2 Restaurar uma cópia fresca do Neon (comandos genéricos)

```sh
# 0. Versões: o pg_dump precisa ser da mesma versão do Neon ou mais nova (versão do Neon: a confirmar)
psql "$NEON_URL" -c "select version();"
pg_dump --version

# 1. Cópia do Neon (somente leitura do lado do Neon)
pg_dump "$NEON_URL" --format=custom --no-owner --no-privileges \
  --file="<PASTA_FORA_DO_REPO>/neon-<AAAAMMDD-HHMM>.dump"

# 2. Banco novo do ensaio no container local (porta 5443)
createdb  -h 127.0.0.1 -p 5443 -U <USUARIO_LOCAL> fomito_ensaio
pg_restore -h 127.0.0.1 -p 5443 -U <USUARIO_LOCAL> -d fomito_ensaio \
  --no-owner --no-privileges "<PASTA_FORA_DO_REPO>/neon-<AAAAMMDD-HHMM>.dump"

# 3. SÓ NO BANCO DO ENSAIO: tirar a sessão do WhatsApp da loja antes de ligar qualquer servidor
psql -h 127.0.0.1 -p 5443 -U <USUARIO_LOCAL> -d fomito_ensaio -c "DELETE FROM wa_auth;"
```

Variáveis do servidor no ensaio (num `.env` próprio da pasta do ensaio, **sem** copiar o `.env` de produção):

```
DATABASE_URL=postgres://<USUARIO_LOCAL>:<SENHA_LOCAL>@127.0.0.1:5443/fomito_ensaio
JWT_SECRET=<texto local qualquer, 16+ caracteres>
TZ=America/Sao_Paulo
ESTOQUE=0
WHATSAPP_SIMULAR=1
PORT=<porta livre, ex. 3100>
```

Duas pastas de código (sem mexer na `qualidade`): uma na versão de produção (`git worktree add <pasta> origin/main`) e outra no commit final candidato.

### 3.3 Fotografia "antes" (só leitura, antes de ligar qualquer servidor)

Rodar no `fomito_ensaio` e anotar na tabela 3.4. As mesmas consultas, só leitura, servem no Neon no dia (seção 4.2).

```sql
-- Tamanho das tabelas (para prever a trava dos índices)
SELECT relname, n_live_tup, pg_size_pretty(pg_total_relation_size(relid)) FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC;
-- Caixas e saldo guardado (centavos)
SELECT id, nome, tipo, ativo, controla_sessao, saldo, recebe, usuarios FROM caixa_contas ORDER BY id;
-- Saldo guardado x soma dos movimentos ativos (deve dar zero linhas)
SELECT k.id, k.nome, k.saldo, COALESCE(SUM(CASE WHEN m.direcao = 'entrada' THEN m.valor ELSE -m.valor END) FILTER (WHERE m.status = 'ativo'), 0) AS calculado
  FROM caixa_contas k LEFT JOIN caixa_movimentos m ON m.caixa = k.id GROUP BY k.id HAVING k.saldo <> COALESCE(SUM(CASE WHEN m.direcao = 'entrada' THEN m.valor ELSE -m.valor END) FILTER (WHERE m.status = 'ativo'), 0);
-- Movimentos por origem
SELECT origem, status, count(*), sum(valor) FROM caixa_movimentos GROUP BY 1, 2 ORDER BY 1, 2;
-- Sessões de caixa abertas e turno (dia da loja) aberto
SELECT id, caixa, aberta_em, aberta_por FROM caixa_sessoes WHERE aberta;
SELECT id, aberto_em, dados->>'contabilidade' AS contabilidade, dados->'dias' AS dias FROM caixas WHERE aberto;
-- Pedidos por situação e comandas abertas
SELECT status, count(*) FROM pedidos GROUP BY status ORDER BY 1;
SELECT count(*) AS comandas_abertas FROM comandas WHERE aberta;
-- Equipe (sem a coluna da senha)
SELECT perfil, count(*) FROM usuarios GROUP BY perfil;
-- Formas de pagamento e cardápio
SELECT versao, jsonb_array_length(cardapio->'produtos') AS produtos, jsonb_array_length(cardapio->'categorias') AS categorias, cardapio->'formasPagamento' AS formas FROM loja WHERE id = 1;
-- Marcos já aplicados
SELECT nome, em FROM caixa_marcos ORDER BY em;
-- Clientes e convênio
SELECT (SELECT count(*) FROM clientes) AS clientes, (SELECT count(*) FROM convenio_pagamentos) AS pagamentos_convenio;
```

### 3.4 Lista de verificação (antes × depois)

| # | Verificação | Antes | Depois | Esperado |
|---|---|---|---|---|
| 1 | Subida: tempo até "Fomito rodando" e log sem "Não consegui iniciar", "a migração ... falhou", "Erro não tratado" | — | __ s | Sem erro; tempo anotado (é a janela de travas do dia) |
| 2 | Caixas: lista, tipo, ativo, `recebe`, `usuarios` | | | Iguais (com a Etapa 5: `recebe` igual, espelho C7) |
| 3 | Saldos: tabela de caixas e a consulta de diferença | | | Mesmos saldos; consulta de diferença **vazia**; `GET /api/financeiro/conferir` (admin) com `diferencas: []` |
| 4 | Movimentos por origem (quantidade e soma) | | | **Idênticos**: a subida não lança nada |
| 5 | Sessões abertas e turno aberto | | | Iguais; o turno aberto continua **sem** a marca `nova` |
| 6 | Usuários e acessos: quantidade por perfil; com a Etapa 4, entrar com **cada** pessoa e comparar o menu e as ações com a versão de produção | | | Mesmas pessoas e **mesmo acesso** de cada uma (ninguém perde nem ganha); `sessao_versao = 0` para todos |
| 7 | Formas de pagamento: lista, ativas, nomes; com a Etapa 5, `formas_pagamento` | | | Mesmas formas ativas e na mesma ordem; taxa 0, prazo 0, serviço desligado ("publicação neutra") |
| 8 | Cardápio: versão, produtos, categorias, esgotados; cardápio do cliente e app do garçom | | | Iguais (a versão do cardápio pode subir 1 se B1 ou C2 gravarem; **conferir o motivo**) |
| 9 | Pedidos por situação e comandas abertas | | | Iguais |
| 10 | Marcos | | | Os de antes + `permissoes_v1` e `formas_b1` (quando existirem) |
| 11 | Mensagens do WhatsApp (Configurações › WhatsApp) | | | Textos padrão novos onde eram os antigos; os personalizados iguais |
| 12 | Login: um navegador logado na versão de produção continua logado depois de subir a nova | | | Continua logado (A1) |
| 13 | Índices e colunas novos existem | | | `SELECT indexname FROM pg_indexes WHERE indexname IN ('caixa_mov_comanda','pedidos_convenio_turno','comandas_convenio_turno','pedidos_frente_chave');` |

### 3.5 Simulação da troca com o dia aberto (a "virada")

**Cenário V1 · publicar com o dia aberto** (prova a regra da Fase C, mesmo que o dono tenha decidido publicar com o caixa fechado):

1. Ligar a **versão de produção** no `fomito_ensaio`. Abrir o caixa (turno à moda antiga).
2. Lançar um de cada: entrega paga antes ("Já foi pago"), entrega a pagar com motoboy, retirada, mesa com comanda aberta (garçom), venda rápida, venda no convênio. Deixar um pedido em preparo e a comanda aberta.
3. Desligar a versão de produção e ligar a **versão final**.
4. Conferir: o turno segue sem a marca (consulta da 3.3); receber a comanda aberta; concluir a entrega; cancelar o pedido pago antes (estorno no turno antigo, `test/juncao-turno-antigo.test.js`); corrigir um pagamento; fechar todos os caixas; Histórico de fechamentos bate com o esperado.
5. Abrir o caixa de novo: o novo turno nasce com `contabilidade = 'nova'`. Repetir o passo 2 pelos canais novos (Frente de caixa: venda direta com duas formas e "Contas para receber"), fechar e conferir os saldos (item 3 da 3.4).

**Cenário V2 · voltar a versão anterior** (prova o caminho de volta da seção 4.4):

1. Com o turno marcado **fechado**, desligar a versão final e ligar a de produção: o sistema sobe? `schema.sql` antigo roda sem erro sobre o banco novo? Login, pedidos e caixa funcionam? Anotar o que aparece errado (página do dia marcado sem lista; vendas da Frente de caixa; formas novas criadas com código `f<id>`; lançamentos de taxa).
2. Com o turno marcado **aberto**, repetir: **esperado que o recebimento falhe** (`RELATORIO-MUDANCAS.md`, Fase C). Registrar a mensagem: é o que a equipe veria se alguém voltasse a versão no momento errado.

**Cenário V3 · dia aberto depois da meia-noite.** O dia da loja vira de madrugada (commit `a434519`): repetir o V1 com o relógio do computador ou o turno aberto antes da meia-noite e a troca depois. **A confirmar** a forma mais simples de simular sem mexer no relógio da máquina.

**Cenário V4 · ensaio do caminho de volta pelo backup.** Restaurar o `.dump` do passo 3.2 num segundo banco (`fomito_ensaio_volta`) e cronometrar: é a estimativa do tempo de uma restauração completa (o tempo real no Neon depende do método: **a confirmar**).

### 3.6 Critério de aprovação do ensaio

- [ ] Itens 1 a 13 da 3.4 conforme o esperado, com os números anotados.
- [ ] V1 e V2 conforme o esperado; o que a versão anterior mostra errado está listado na seção 4.4.
- [ ] Tempo de subida e de restauração anotados.
- [ ] Registro do ensaio no `RELATORIO-MUDANCAS.md` (data, commit, cópia de que horário, números).

---

## 4. Dia da publicação

### 4.1 Papéis

| Quem | Faz |
|---|---|
| **Dono (Lucas)** | Autoriza cada passo marcado "GO"; troca as credenciais; opera os painéis do Render e do Neon; roda as consultas só leitura no Neon; decide parar ou voltar; avisa a equipe |
| **Miguel** | Mantém a `main` congelada; faz o merge, se for ele quem tem permissão (D5); acompanha os logs junto; é o suporte da equipe no primeiro dia (**a confirmar**) |
| **Claude** | Prepara a descrição do PR e o checklist; roda os testes finais no commit candidato; confere as consultas antes/depois que o dono colar; analisa os logs que o dono compartilhar. **Não faz merge nem deploy e não acessa Render ou Neon** |
| **Equipe** | Teste de 1 a 2 horas (4.3) |

### 4.2 Linha do tempo (H = hora do merge)

**Antes do dia**

| Quando | Passo | Quem | Parar se |
|---|---|---|---|
| D-7 ou antes | Plano pago do Render ativo; uma instância; health check em `/saude`. Se o serviço for gerido pelo Blueprint, ajustar o `plan` no `render.yaml` dentro do PR final (**a confirmar** o modo de gestão) | Dono | — |
| D-7 | Confirmar o plano do Neon: janela de restauração e como restaurar (D7) | Dono | Sem forma de restauração confirmada |
| D-3 | `git fetch`; se a `main` mudou: junção na `qualidade`, testes, revisão | Claude + Miguel | Junção com conflito em dinheiro sem revisão |
| D-2 | **Congelamento da `main`** começa (Miguel confirma por escrito) | Miguel | Sem confirmação |
| D-2 a D-1 | Ensaio final completo (seção 3) com cópia fresca | Dono + Claude | Ensaio reprovado |
| D-1, fora do horário | **Credenciais**, com a versão **atual** ainda no ar (assim uma falha de credencial não se mistura com a falha de código): 1) senha nova do Neon → atualizar `DATABASE_URL` no Render (reinicia o serviço) → `/saude` e login OK; 2) `JWT_SECRET` novo no Render (reinicia; todos entram de novo); 3) senha do admin pelo sistema (menu do usuário › Alterar minha senha, que desconecta os outros aparelhos). Anotar só **que** foi trocado e quando | Dono | `/saude` falha ou login falha → voltar a credencial anterior e investigar |
| D-1 | Revisar a lista "Parar e voltar" (4.4) com o Miguel | Dono + Miguel | — |

**No dia**

| Hora | Passo | Quem | Parar se |
|---|---|---|---|
| H-90 min | Loja fechada ao público; **todos os caixas fechados e o dia fechado** (decisão do dono): `caixa_sessoes WHERE aberta` = 0 linhas e `caixas WHERE aberto` = 0 linhas; sem pedido em andamento e sem comanda aberta | Dono | Algum caixa, dia, pedido ou comanda aberto |
| H-75 | Fotografia "antes" no Neon (consultas da 3.3, só leitura, pelo editor SQL do Neon) | Dono → Claude confere | Diferença de saldo já existente (investigar antes) |
| H-60 | **Backup duplo**: 1) ponto de restauração do Neon (branch de segurança "antes-publicacao-AAAAMMDD" ou hora exata anotada para restauração no tempo, **a confirmar** conforme o plano); 2) `pg_dump` como na 3.2, guardado fora do repositório | Dono | Backup não confirmado |
| H-45 | Conferir: `git log origin/main` igual ao do congelamento; commit candidato = o do ensaio aprovado; testes verdes nesse commit | Claude + Miguel | Qualquer diferença |
| H-30 | Avisar a equipe: sistema indisponível por ~15 min; fechar as telas abertas | Dono | — |
| H-15 | **GO do dono** para o merge | Dono | Sem GO |
| **H** | Merge do PR `qualidade` → `main` (anotar o commit) | Quem tem permissão (D5) | — |
| H+0 a H+10 | Render: build OK → log com "Fomito rodando" → deploy "Live". Procurar no log: "Não consegui iniciar", "migração ... falhou", "Erro não tratado", "Banco indisponível" | Dono + Claude (com o log) | Ver 4.4, casos 1 e 2 |
| H+10 | `/saude` OK; **Ajuda e suporte** (admin) mostra a versão com o commit novo (`rotas.js:123-131`) | Dono | Commit errado |
| H+15 | Fotografia "depois" (mesmas consultas) e comparação com a 3.4 | Dono → Claude | Saldo, movimento ou acesso diferente → caso 3 |
| H+20 | WhatsApp: Configurações › WhatsApp conectado? Se não, ler o QR Code com o celular da loja | Dono | Não é motivo para voltar |
| H+25 | Ajustes de configuração previstos: marcar Bebidas "não vai para a cozinha" (D15); conferir formas e caixas; **não** ligar o serviço da mesa ainda (D14) | Dono | — |
| H+30 | Todos recarregam as telas (painel, garçom, motoboy, cardápio do cliente) e entram de novo | Equipe | — |
| H+30 a H+2h30 | **Teste com a equipe** (4.3) | Equipe + Dono | Ver 4.4 |
| H+2h30 | Fechar todos os caixas; Histórico de fechamentos e "Conferir saldos" sem diferença | Dono | Diferença sem explicação |
| H+2h45 | **Decisão do dono:** publicação aceita, ou voltar (4.4) | Dono | — |
| Depois | Fim do congelamento: o Miguel passa a trabalhar a partir da `main` nova | Miguel | — |

### 4.3 Roteiro do teste com a equipe (1 a 2 horas)

Valores pequenos, motivo "Teste da publicação" em todo cancelamento ou estorno. Nada é apagado: tudo fica no histórico, com quem fez.

1. **Abrir o caixa** (cada caixa que abre e fecha). Conferir no Neon que o turno nasceu com `contabilidade = 'nova'`.
2. **Todos os canais:** cardápio online (entrega e retirada, com cliente cadastrado e novo); QR da mesa; app do garçom (comanda, pedir mais, pedir a conta); Lançar pedido no painel; **Frente de caixa** (venda direta com duas formas e troco; Contas para receber: mesa e retirada; "em recebimento" com o garçom tentando fechar ao mesmo tempo); motoboy (sair, entregar, receber, pago antes).
3. **Pagamentos:** cada forma ativa; pago antes; desconto e acréscimo por quem tem a permissão e recusa de quem não tem (teto); corrigir um pagamento; cancelar pedido pago (estorno).
4. **Permissões:** cada pessoa entra com o próprio login e confere o menu e as ações (ninguém perdeu nem ganhou acesso).
5. **Impressora:** cupom do pedido, da cozinha e da Frente de caixa ("Imprimir comprovante?"), pelo computador do balcão.
6. **WhatsApp:** mensagens de recebido, em preparo, saiu, pronto e entregue chegam a um celular da equipe com os textos novos.
7. **Fechamento:** fechar cada caixa, repasse ao cofre, Histórico de fechamentos, Movimentações (rodapé de entradas, saídas e consolidado), Relatórios.

### 4.4 Parar e voltar

**Regra de ouro:** voltar o código só com **todos os caixas fechados e o dia fechado**. Com um dia marcado aberto, a versão anterior não recebe pagamentos (B2).

| # | Situação | O que fazer | Quem decide |
|---|---|---|---|
| 0 | Qualquer "Parar se" das tabelas 4.2 antes do merge | **Não publicar.** Remarcar | Dono |
| 1 | Build falhou ou o servidor não subiu (`/saude` não responde) | A versão anterior segue no ar (**a confirmar**, 0.3). O banco pode ter recebido o `schema.sql` (aditivo, compatível) ou nada (transação desfeita). Reverter o merge na `main` (`git revert -m 1 <merge>`) para o Render não tentar de novo a cada mudança; investigar no ensaio | Dono |
| 2 | Subiu, mas o log mostra "migração ... falhou" | O sistema está no ar com o caixa possivelmente incompleto. **Não abrir o caixa.** Analisar o log; se não houver correção rápida: caso 4 | Dono + Claude |
| 3 | Subiu, mas a fotografia "depois" difere (saldo, movimento, acesso) **antes** de abrir o caixa | Nenhum dia marcado existe ainda: voltar pelo Render é seguro (caso 4) | Dono |
| 4 | **Voltar o código** | Render › serviço › Deploys › deploy anterior › Rollback (**a confirmar** se o Render desliga o autoDeploy ao fazer rollback) **e** `git revert` do merge na `main`, para o próximo deploy não republicar. Depois: `/saude`, login, Ajuda e suporte com o commit antigo | Dono |
| 5 | Problema grave **com o dia marcado aberto** | Primeiro tentar **fechar todos os caixas** na versão nova e só então o caso 4. Se não for possível fechar: corrigir na versão nova (correção rápida, testada) ou caso 6 | Dono |
| 6 | Dado corrompido ou perda de dinheiro sem correção possível | **Restaurar o banco** do backup de H-60 (decisão do dono, irreversível para o que foi lançado depois): 1) voltar o código (caso 4); 2) restaurar o Neon ao ponto anotado; 3) ligar de novo e conferir com a fotografia "antes"; 4) relançar à mão o que foi feito entre H e a volta (lista pelos pedidos e pelo extrato antes de restaurar) | Dono |
| — | WhatsApp desconectado, impressora, um texto errado, uma tela fora do lugar | **Não** são motivo para voltar: corrigir ou contornar | — |

**O que fica no banco depois de voltar o código e é inofensivo:** colunas, índices e tabelas novas (A1 a A4, C1, C3, C5), marcos, textos novos do WhatsApp (B1), configurações novas no JSON (C8).

**O que a versão anterior mostra errado** (completar com o resultado do V2):

- página dos dias marcados já fechados sem a lista de pagamentos (os saldos e os movimentos no caixa novo continuam certos);
- vendas da Frente de caixa com várias formas (`pagamentos[]`, `pagoCom = 'misto'`): exibição **a confirmar**;
- formas criadas depois da publicação (código `f<id>`) e lançamentos de taxa e de serviço: a versão anterior não as conhece (**a confirmar** no V2);
- pessoas com perfil personalizado voltam ao acesso fixo do perfil `atendente`;
- quem usou "Sair de todos os aparelhos" ou trocou a senha entra de novo.

**O que os espelhos de compatibilidade cobrem:**

| Espelho | Cobre | Não cobre |
|---|---|---|
| Fase C: adaptador `src/caixa/pagamentos.js` devolve os pagamentos do caixa novo no formato antigo | Telas antigas em cache continuam lendo os pagamentos enquanto o servidor novo está no ar | A **versão anterior do servidor**: ela lê o JSON do turno, que nos dias marcados não tem pagamentos |
| "Pago antes" grava os dois nomes (`pagoAntecipado` e `pagoAntes`, `servicos.js:687`) | Telas e servidor das duas origens (Qualidade e Miguel) entendem o pedido pago | — |
| Etapa 4: `usuarios.perfil` não muda | A versão anterior continua sabendo quem é admin, atendente, garçom e motoboy | Permissões por perfil e por pessoa, teto de desconto |
| Etapa 5: `cardapio.formasPagamento` e `caixa_contas.recebe` | A versão anterior e as telas antigas enxergam as formas e o que cada caixa recebe | Taxa, prazo, "A receber", serviço da mesa, canais; formas novas além das 4 de hoje (**a confirmar**) |

---

## 5. Depois de publicar

### 5.1 Primeiras horas e primeiro dia de uso real

| O que olhar | Onde | Sinal de alerta |
|---|---|---|
| Erros do servidor | Logs do Render | "Erro não tratado (o servidor segue no ar)", "Banco indisponível ao conferir a sessão", "Erro na conexão com o banco", "WhatsApp da loja:", respostas 500 |
| Reinícios e memória | Métricas do Render | Reinício sem deploy; memória subindo sem parar (o Baileys mantém a conexão em memória) |
| Banco | Painel do Neon | Conexões no limite (o servidor usa até 5, `db.js:14`); uso de computação perto do limite do plano (D7) |
| WhatsApp | Configurações › WhatsApp | Desconectado; mensagens não chegando |
| Dinheiro | Caixas, Movimentações e `GET /api/financeiro/conferir` (admin) | Diferença entre saldo guardado e soma dos movimentos; pagamento "sumido"; erro "Não foi possível registrar o pagamento agora" |
| Acessos | Reclamação da equipe | Alguém sem uma tela que tinha, ou com uma que não deveria ter |
| Primeiro fechamento real | Ao vivo, com o dono | Diferença no fechamento sem explicação |

Rotina dos 7 primeiros dias: ao abrir, o log da noite; ao fechar, "Conferir saldos" e o Histórico de fechamentos; uma conversa rápida com a equipe sobre o que travou.

### 5.2 Suporte

- **Ajuda e suporte** no menu do usuário mostra o contato configurado e a versão (`rotas.js:123-131`). O padrão é o WhatsApp do Miguel (`src/padrao/config.json`, chave `suporte`), editável em Configurações. **A confirmar:** quem atende e em que horário.
- Caminho de um problema: equipe → suporte (Miguel) → dono (decisões de dinheiro, acesso, voltar ou não) → Claude (análise com o log e os dados que o dono compartilhar).

### 5.3 Fechamento do trabalho

- [ ] Registro da publicação no `RELATORIO-MUDANCAS.md` (data, commit, números antes/depois, ocorrências).
- [ ] Apagar os `.dump` e os bancos `fomito_ensaio` e `fomito_ensaio_volta` (dados pessoais), com autorização do Lucas.
- [ ] Ligar o serviço da mesa só depois de todos os aparelhos atualizados (D14).
- [ ] Decidir quando religar o push e como o trabalho segue (`qualidade` passa a partir da `main` nova).

---

## 6. Checklist final

### Decisões e combinados
- [ ] D3 · destino dos dados que já estão no Neon decidido
- [ ] D4 · data e horário marcados, fora do pico, com o caixa do dia fechado
- [ ] D5 · quem faz o merge e por qual caminho confirmado
- [ ] D7 · plano do Neon e forma de restauração confirmados
- [ ] D8 · repositório privado (ou decisão registrada)
- [ ] D9 · senha mínima e trava de tentativas: corrigido ou risco aceito pelo dono
- [ ] D10 · Lote 3 (telas e rede): feito ou risco aceito pelo dono
- [ ] D11 · contador respondeu sobre a NFC-e
- [ ] D12 · política de privacidade redigida e publicada; mensagem a clientes sumidos decidida
- [ ] D13 · Miguel confirmou o congelamento e recebeu a lista do que mudou para ele
- [ ] D15 · cardápio em 6 categorias aplicado antes da cópia final
- [ ] D16 · pendências "para o dono decidir" do relatório fechadas

### Código
- [ ] Etapa 3 completa (lotes 6 a 8), revisada e juntada na `qualidade`
- [ ] Etapa 4 completa, com revisão de segurança
- [ ] Etapa 5 completa, com teste "publicação neutra" e revisão
- [ ] Junção com a `main` mais recente feita e testada
- [ ] Seção 2.3 deste plano revisada com o código final
- [ ] Suíte completa verde no commit candidato; `node --check` e `git diff --check` limpos
- [ ] Revisão independente da versão final
- [ ] Todas as conferências do dono no navegador com OK

### Infraestrutura e segurança
- [ ] Render em plano pago, uma instância, health check em `/saude`
- [ ] Senha do Neon trocada e `DATABASE_URL` atualizada no Render
- [ ] `JWT_SECRET` trocado no Render
- [ ] Senha do admin trocada pelo sistema
- [ ] Backup do Neon e restauração testados

### Ensaio
- [ ] Cópia fresca (≤ 48 h) restaurada em `fomito_ensaio`, com o WhatsApp neutralizado
- [ ] Verificações 1 a 13 conforme o esperado, com números anotados
- [ ] Cenários V1, V2, V3 e V4 feitos e registrados
- [ ] Tempo de subida e de restauração anotados

### Dia da publicação
- [ ] Loja fechada, caixas e dia fechados, sem pedido nem comanda em aberto
- [ ] Fotografia "antes" no Neon
- [ ] Backup duplo (ponto do Neon + `pg_dump`) confirmado
- [ ] `main` igual à do congelamento; commit candidato = o do ensaio
- [ ] GO do dono
- [ ] Merge feito; commit anotado
- [ ] Deploy "Live" e log sem erro
- [ ] Ajuda e suporte mostra o commit novo
- [ ] Fotografia "depois" igual à "antes"
- [ ] WhatsApp conectado
- [ ] Bebidas marcadas "não vai para a cozinha"; serviço da mesa desligado
- [ ] Teste com a equipe: canais, pagamentos, permissões, impressora, WhatsApp, fechamento
- [ ] Caixas fechados sem diferença
- [ ] Decisão do dono: aceita ou voltar

### Depois
- [ ] Monitoramento das primeiras horas e do primeiro fechamento real
- [ ] Rotina dos 7 primeiros dias
- [ ] Registro no `RELATORIO-MUDANCAS.md`
- [ ] Cópias com dados pessoais apagadas (com autorização)
- [ ] Fim do congelamento combinado com o Miguel

---

## 7. Itens "a confirmar" (resumo)

1. Comportamento do Render quando a nova versão não passa no health check (mantém a anterior?) e se o rollback desliga o autoDeploy.
2. Plano atual do Render e se o serviço é gerido pelo Blueprint (`render.yaml`) ou pelo painel.
3. Plano do Neon: janela de restauração, branch de segurança, limite de computação; versão do PostgreSQL do Neon.
4. Se os marcos `migracao_fase2` e `caixas_restaurante` já existem no Neon (consulta no ensaio).
5. Serviço "Teste" do Render (`prontito.onrender.com`): branch e banco.
6. Quem tem permissão de escrita no repositório e faz o merge.
7. Desenho final das Etapas 3, 4 e 5 no banco (seção 2.3), principalmente a troca do CHECK de `caixa_movimentos` e onde roda a carga das formas.
8. Como a versão anterior mostra vendas da Frente de caixa, formas novas e lançamentos de taxa (cenário V2).
9. Horário de funcionamento da loja e janela fora do pico.
10. Quem atende o suporte no primeiro dia.
11. Forma de simular a virada da meia-noite no ensaio sem mexer no relógio da máquina.
