# Fomito · Plano de publicação da versão `qualidade`

Roteiro para levar a branch `qualidade` à produção (`main` → Render → Neon) com segurança, do ensaio à primeira semana de uso, incluindo o **caixa zerado** na noite da publicação.

| | |
|---|---|
| Situação | **Rascunho para aprovação do dono**, atualizado em 07/12/2026 com a versão final da `qualidade`: **Etapas 3, 4 e 5 e Lote 3 completo (3A, 3B e 3C) juntos, 688 testes**, mais as decisões das seções 15 a 24 do `PLANO-CAIXA-E-CONFIGURACOES.md`. As perguntas ainda abertas para o dono estão em `PENDENCIAS-DO-DONO.md`. **Nada aqui foi executado.** |
| Base lida | `qualidade` em `e211364` (Etapa 5 · lote 10c), com as branches `etapa4` e `etapa5` já juntadas; `main` conhecida localmente em `d29f3b4` (último `fetch` em 05/12 22:48; não atualizado nesta revisão) |
| Destino | `main` (o Render publica sozinho a cada mudança: `render.yaml`, `branch: main`, `autoDeploy: true`) |
| Quem autoriza | **Lucas (dono)**: merge, deploy, troca de credenciais, caixa zerado (GO no momento), restauração de banco e aceite de risco |
| Regra do dono | O Grupo 3 Irmãos **só usa o sistema depois da publicação da versão completa** (Etapas 3, 4 e 5 + Lote 3 + preparação) e **começa com o caixa zerado**. `PLANO-CAIXA-E-CONFIGURACOES.md`, seções 12, 17 e 19 |

**Legenda.** "**A confirmar**" marca o que não foi possível verificar daqui (sem acesso ao Render, ao Neon nem ao GitHub pela rede) ou que só o ensaio mede. Nenhum valor de credencial aparece neste documento: os comandos usam marcadores como `<URL_NEON>`.

---

## 0. Como a publicação acontece hoje (o que o código mostra)

Fatos que orientam todo o plano:

1. **Merge na `main` = deploy automático.** `render.yaml`: `plan: free`, `branch: main`, `autoDeploy: true`, `buildCommand: npm ci --omit=dev`, `startCommand: npm start`, `healthCheckPath: /saude`.
2. **O banco muda sozinho quando o servidor liga** (`src/server.js:108-123`, função `iniciar`), nesta ordem:
   1. `schema.sql` inteiro, numa chamada só (`server.js:109`). Vários comandos numa única chamada rodam no PostgreSQL como **uma transação implícita**: ou tudo entra, ou nada entra, e as travas de cada tabela ficam presas até o fim do arquivo;
   2. `loja.carregar()` (`src/loja.js`): configuração, cardápio, cargas do Grupo 3 Irmãos (com marcas próprias) e a troca dos textos antigos do WhatsApp (`loja.js:24-35` e `:55-57`);
   3. `prepararPermissoes()` (`server.js:97-105`, `src/permissoes.js` `preparar`): perfil "Atendente" com o marco `permissoes_v1`, perfis prontos Gerente e Caixa com o marco `permissoes_v2_perfis_prontos` e ligação dos atendentes sem perfil;
   4. `caixa.preparar()` (`src/caixa/index.js`): categorias e caixas padrão (com as categorias `taxa_servico` e `comissao_app`) e as migrações com marco em `caixa_marcos`;
   5. `prepararFormas()` (`server.js:84-91`, `src/formas.js` `preparar`): carga das formas de pagamento com o marco `formas_b1` e os espelhos; nos inícios seguintes, o acerto dos caixas mudados pela versão anterior;
   6. `criarAdminInicial()` (`src/setup-db.js:11-25`);
   7. `app.listen` (só aí `/saude` responde);
   8. `whatsapp.iniciar()` (reconecta pela sessão gravada na tabela `wa_auth`) e `reativacao.iniciar()` (mensagens a clientes sumidos, 2 min depois e a cada hora).

   **Atenção:** uma falha nos passos 3, 4 e 5 **não impede a subida**, só aparece no log ("a migração ... falhou", "Permissões da equipe: a preparação falhou (o sistema segue como antes)", "Formas de pagamento: a carga falhou"). O log precisa ser lido.
3. Se o passo 1, 2 ou 6 falhar, o processo sai (`server.js:125-128`, "Não consegui iniciar") e `/saude` nunca responde. **A confirmar:** que o Render, nesse caso, mantém a versão anterior no ar (é o comportamento esperado de um deploy com health check, mas não foi verificado neste serviço).
4. **`ADMIN_PASSWORD` só cria o primeiro administrador** (`setup-db.js:12`: se já existe um admin, não faz nada). Trocar a variável no Render **não troca** a senha do admin que já existe: a troca é pelo sistema (menu do usuário › Alterar minha senha, ou Equipe).
5. **Trocar o `JWT_SECRET` desconecta todo mundo** (`auth.js:5`): equipe e clientes logados no cardápio entram de novo. É esperado; só precisa ser avisado.
6. **A sessão do WhatsApp mora no banco** (`wa_auth`). Qualquer servidor que suba com uma cópia do banco de produção **reconecta o WhatsApp da loja** e pode derrubar a conexão de produção ou mandar mensagem a cliente real. Isso vale para o ensaio (seção 3) e para a sobreposição de servidores no deploy. O caixa zerado **nunca** toca `wa_auth`.
7. **Um servidor só.** O id dos pagamentos parte do princípio de uma instância (`RELATORIO-MUDANCAS.md`, Fase C P3-P5), e o aviso "em recebimento" da Frente de caixa (2 min) depende do relógio do servidor. A sobreposição curta do deploy está coberta, mas o serviço **não pode** ser escalado para duas instâncias.
8. **Há outro serviço no Render, o "Teste"** (`prontito.onrender.com`). **A confirmar:** de qual branch ele publica e qual banco usa. Com esta versão, o estoque só liga com `ESTOQUE=1` (`loja.js:122-124`): no Teste ele desliga, a menos que o Miguel ponha `ESTOQUE=1` no Environment desse serviço.
9. **Permissão no GitHub.** O push está desligado de propósito neste repositório local (`origin` com push `PUSH-DESATIVADO-trabalho-local`). O Lucas tem só leitura em `HenriqueSant2704/Fomito`. **Decidido (D5):** pedir acesso de escrita para a conta do dono ao Henrique/Miguel; o merge é feito pelo dono, com o Claude, no dia.
10. **Novo nesta versão: o que fica nos aparelhos** (Lote 3B):
    - `public/sw.js`, um Service Worker mínimo (sem `fetch`: nada fica guardado no aparelho), registrado **só** no garçom e no motoboy, com escopo `/garcom/` e `/motoboy/`, e só em HTTPS (`alertas.js:376-377`);
    - apps instaláveis "Garçom" e "Entregas" (`public/garcom/manifest.webmanifest`, `public/motoboy/manifest.webmanifest`) e ícones PNG em `public/compartilhado/img/`;
    - **depois de registrado, o Service Worker só sai com um `sw.js` que se remova** (`self.registration.unregister()`). Voltar o código não o tira dos celulares (ver 4.4).
11. **Aviso "Nova versão do sistema"** (Lote 3A): o `/estado` passa a levar `sistema`, um resumo do commit do Render (`estado.js:271-272`). As telas **desta** versão avisam "Nova versão do sistema. Toque para atualizar." (no computador: "Atualize a página.") quando o commit muda. As telas **antigas**, abertas na hora do deploy, não têm esse aviso: precisam ser recarregadas à mão (4.2, H+30).

---

## 1. Pré-requisitos (nada é publicado sem todos marcados)

### 1.1 Decisões

| # | Decisão | Situação |
|---|---|---|
| D1 | Publicação **completa**: Etapas 3, 4 e 5 + Lote 3 + preparação | ✅ Decidida (05/12, seção 12; Lote 3 na seção 17) |
| D2 | Merge e deploy **só com autorização do dono**; push local continua desligado até lá | ✅ Decidida |
| D3 | **Dados que já estão no Neon** | ✅ **Decidido (06/12, seções 17, 19 e 22): caixa zerado, opção B.** Apaga todo o movimento de teste (pedidos, comandas, turnos, sessões, lançamentos, repasses, comprovantes, meses travados, avaliações, pagamentos de convênio, auditoria de movimento) e o caixa "Histórico do caixa antigo"; mantém cardápio, configurações, equipe, mesas, caixas cadastrados (saldo zero), categorias, clientes, perfis, formas e marcos. Numeração recomeça (pedido #1001, comanda #2001). Não há dado real no Neon (inclusive os R$ 23,00 de convênio em aberto). **Quem executa: o Claude**, na noite da publicação, depois do teste com a equipe e do aceite do dono, com backup duplo, rodada a seco e GO explícito do dono no momento. Backup do período de teste: **guardar 30 dias e depois apagar**. Roteiro: `ROTEIRO-CAIXA-ZERADO.md` (corrigido); ensaio local aprovado: `ensaio/ENSAIO-CAIXA-ZERADO-LOCAL.md` |
| D4 | Data, horário (fora do pico, com o caixa do dia fechado) e duração da janela (deploy + teste com a equipe + caixa zerado: cerca de 4 h) | ❓ A decidir (horário de funcionamento da loja **a confirmar**) |
| D5 | Quem faz o merge na `main` e por qual caminho | ✅ **Decidido (06/12, seção 17):** o dono, com o Claude, no dia, depois de **pedir acesso de escrita** para a conta dele ao Henrique/Miguel. **A confirmar:** acesso concedido e caminho (PR da `qualidade` entregue no repositório) |
| D6 | Plano pago do Render (o atual `plan: free` dorme sem acesso e reinicia com frequência) | ✅ Combinado. **Plano exato e se o serviço é gerido pelo Blueprint (`render.yaml`) ou pelo painel: a confirmar** |
| D7 | Plano do Neon: janela de restauração (PITR), branch de segurança e limite de horas de computação. Com a loja aberta, o painel consulta o servidor e o WhatsApp grava a sessão, então o banco quase não "dorme" | ❓ **A confirmar** no painel do Neon. É pré-requisito dos dois backups (H-60 e Z4) |
| D8 | Repositório `HenriqueSant2704/Fomito` é **público**: tornar privado antes de um cliente pagante | ❓ A decidir com o gestor |
| D9 | Senha mínima de 4 caracteres e conta da equipe sem trava após tentativas erradas (`RELATORIO-MUDANCAS.md`, "Pontos para discutir com o gestor") | ❓ Publicar assim (aceite de risco do dono) ou corrigir antes |
| D10 | **Lote 3 · Telas e rede** | ✅ **Decidido (06/12, seções 17 e 18) e feito:** 3A (conexão e indicador), 3B (avisos no Android sem push) e 3C (chave de envio contra pedido, rodada e recebimento em dobro) estão na `qualidade`, com duas revisões independentes da 3C corrigidas. 3D (Web Push) fica no backlog |
| D11 | NFC-e: o Fomito **não emite** nota. Confirmar com o contador como a loja emite (outro sistema, maquininha) e se pode começar assim | ❓ Combinado; resposta do contador **a confirmar** |
| D12 | LGPD: o sistema guarda nome, telefone, endereços, histórico e avaliações de clientes e manda mensagens automáticas | ✅ **Política de privacidade: depois da publicação** (seção 17; Backlog). ❓ Mensagem automática a clientes sumidos: estava desligada na cópia de 02/12 (`ROTEIRO-CAIXA-ZERADO.md` 2.3); confirmar no Neon e decidir se fica desligada até haver a política |
| D13 | Congelamento combinado com o Miguel (ver 1.6) | ❓ A combinar |
| D14 | Serviço da mesa (Etapa 5) só é ligado **depois** que os celulares dos garçons estiverem com a versão nova (app antigo é recusado ao fechar conta com serviço) | Recomendação do plano da Etapa 5 |
| D15 | Cardápio em 6 categorias (seção 15) | ✅ **Decidido e preparado.** Aplicar **pelo painel, depois do deploy** (a ordenação dos itens dentro da categoria só existe na versão nova), seguindo o passo a passo A a E do `RELATORIO-MUDANCAS.md`, seção "Cardápio: ordenar itens dentro da categoria" › "Passo a passo para o dono aplicar em produção as 6 categorias", **incluindo desmarcar "Vai para a cozinha" em Bebidas** (sem isso a Frente de caixa não vende bebida e as bebidas da mesa vão para a cozinha). Ensaiar o passo a passo na cópia do ensaio (3.8). Substitui a ideia anterior de aplicar antes da cópia final |
| D16 | Pendências "para o dono decidir" do `RELATORIO-MUDANCAS.md` e das revisões finais das Etapas 4 e 5 | ❓ Fechar antes. **Lista completa, com contexto, opções, recomendação e o que acontece sem resposta: `PENDENCIAS-DO-DONO.md`.** Já respondidas: palavra-chave no "Acrescentar" (fica), cliente sem cadastro ("Cadastrar este cliente?"), estoque do convênio da Frente (volta), venda de dia fechado (devolve hoje), "Aceitar e marcar pronto" só com bebidas (fica, seção 21), rótulo "Confirmar entrega" do motoboy (seção 10), serviço como venda, acréscimo e 31/12 (seção 24). Ainda abertas, entre outras: quem mexe nas formas de pagamento, no modo da taxa e nas "Formas que entram aqui" (hoje só o administrador) e a taxa fixa máxima de R$ 10,00; o perfil Gerente com Cardápio; tirar item servido da mesa sem "Cancelar pedido"; correções e edições com desconto do administrador; perfil sem limite em %; "Já foi pago" reenviado com outro caixa ou valor; e as da Etapa 1, 2 e 3 (repasse, telas, relatório de descontos). Lembrete, não pergunta: avisar a equipe da troca do botão de dinheiro pelo "Pagamento" |
| D17 | **Estoque** | ✅ **Desligado até a segunda versão** (seção 17): só liga com `ESTOQUE=1`. Produção já estava desligada. ❓ Combinar com o Miguel se ele quer `ESTOQUE=1` no serviço Teste |
| D18 | **Celulares e avisos** | ✅ Decidido (seções 18 e 22): aparelhos Samsung, Motorola e iPhone; sem Web Push na v1 (com a tela bloqueada o aviso chega ao desbloquear; "Manter a tela acesa", de preferência no carregador); no iPhone, aviso só com o app aberto; motoboy com iPhone confere a aba "Para sair" ao voltar para a loja |
| D19 | **Sem internet (contingência)** | ✅ Decidido (seções 20 e 22): comandas de papel, cobrar normalmente na maquininha e no dinheiro; **o caixa registra depois pela Frente de caixa**, com a forma usada e a observação "Registrado depois · sem internet às HH:MM"; mesas já pagas não voltam para a cozinha |
| D20 | **Perfis prontos da Etapa 4** | ✅ Decidido (seção 22): **Gerente** (quase tudo, menos Equipe e Configurações; desconto até 10%) e **Caixa** (Frente de caixa, Pedidos, Comandas e Caixas; sem ver saldos, fecha às cegas; sem desconto), além do Atendente. Quantidade de mesas e QR junto da permissão de Comandas (seção 21) |
| D21 | **Banco `fomito_ensaio`** | ✅ Decidido (seção 22): fica até a publicação, para repetir o ensaio com a versão final; apagar depois (dados pessoais da cópia) |
| D22 | **Serviço da mesa e prazo** (seção 24) | ✅ Decidido (07/12): o serviço conta como venda; o acréscimo é da loja (o serviço fica no valor cheio); 31/12 não é dia útil. Já no código |
| D23 | **"Configurações" com poder sobre o dinheiro** (revisões finais da Etapa 5, lotes 10b e 10c) | ❓ **A confirmar com o dono.** Até ele responder vale a opção mais segura, já no código: formas de pagamento, "Como mostrar a taxa" e "Formas que entram aqui" só com o administrador; taxa fixa por venda até R$ 10,00. Serviço da mesa e Entrega continuam com quem tem "Configurações". `PENDENCIAS-DO-DONO.md`, item 5 |

### 1.1.1 O que o dono decidiu nas seções 15 a 24 e o efeito na publicação

| Seção | Decisão | Efeito neste plano |
|---|---|---|
| 15 | Cardápio em 6 categorias (Lanches, Jantinha, Espetos, Porções, Bebidas, Doces; 80 itens, nenhum removido); Bebidas inteira "não vai para a cozinha" | D15; passo H+25 (4.2); ensaio 3.8 |
| 16 | Frente de caixa: acrescentar sem palavra-chave; "Cadastrar este cliente?"; venda de dia fechado devolve hoje; ativar e desativar caixa | Já no código da `qualidade`; roteiro do teste com a equipe (4.3) |
| 17 | Estoque desligado; Lote 3 antes da publicação; caixa zerado; política de privacidade depois; merge pelo dono com acesso de escrita | D3, D5, D10, D12, D17 |
| 18 | Web Push no backlog; celulares Samsung, Motorola e iPhone; escopo 3A, 3B e 3C | D10, D18; conferência nos celulares (1.5) |
| 19 | Caixa zerado: opção B, numeração recomeça, não há dado real, o Claude executa depois do teste e do aceite, com backup duplo, rodada a seco e GO | D3; passos Z0 a Z10 (4.2) |
| 20 | Bebidas da mesa já saem prontas; "Mandar para o caixa"; comprovante da mesa; contingência de papel; taxa de entrega (Etapa 5, lote 5) | Roteiro do teste (4.3); D19 |
| 21 | Entrega ou retirada só com bebidas: "Aceitar e marcar pronto"; mesas e QR com a permissão de Comandas | D16, D20 |
| 22 | Contingência: o caixa registra depois; motoboy iPhone confere "Para sair"; backup do teste por 30 dias; perfis Gerente e Caixa; `fomito_ensaio` até a publicação | D3, D18, D19, D20, D21; Z10 e 5.3 |
| 23 | Perfil Caixa com abrir e fechar, entrada, saída e repasse, Movimentações e cancelar pedido; Movimentações sem totais para quem não vê saldos; fechamento às cegas com até 3 recontagens | D20; teste com a equipe (4.3, item 4) |
| 24 | Serviço conta como venda; acréscimo é da loja; 31/12 não é dia útil | D22 |

### 1.2 Etapas concluídas

**Resumo em 07/12/2026: todas as etapas estão na `qualidade` (`e211364`), com 688 testes.** Falta a conferência do dono no navegador e nos celulares, as respostas de `PENDENCIAS-DO-DONO.md`, a junção com a `main` mais recente (se ela mudou), a revisão da versão final inteira e o ensaio final.

| Bloco | Situação em 07/12/2026 | Falta |
|---|---|---|
| Lotes 1, 2, 2b, 4 e 5 | ✅ Commitados na `qualidade` | Conferência no navegador onde indicado |
| Lote 3 · 3A e 3B (conexão, indicador, avisos no Android, Service Worker, apps instaláveis) | ✅ Na `qualidade` (`4543f83`, `9a25573`), revisão independente corrigida (`ddf52e8`) e junção com a Etapa 3 (`448800b`) | Conferência manual no computador e nos celulares Samsung, Motorola e iPhone (precisa de HTTPS) |
| Lote 3 · 3C (chave de envio) | ✅ Na `qualidade` (`1773a94`), com duas revisões independentes corrigidas (`3a9b1c4` e `1651d22`) e juntada às Etapas 4 e 5 | Conferência manual (roteiros da 3C no relatório) |
| Lote 3 · 3D (Web Push) | Backlog (decisão do dono) | — |
| Lote 6 · Fase A e Fase C (P0 a P6) | ✅ Commitados; Fase C conferida pelo dono (02/12) | — |
| Etapa 1, ajustes e Etapa 2 (Caixas, Movimentações, Nova movimentação) | ✅ Commitados | Conferência do dono no navegador |
| Junção com a produção (`main d29f3b4`) | ✅ 3 revisões independentes | Conferência no navegador; nova junção se a `main` mudou (1.6) |
| Telas mais limpas, filtro de Pedidos, Menu do usuário, Menu lateral, Ativar e desativar caixa | ✅ Commitados | Conferência no navegador |
| Cardápio: ordenar itens dentro da categoria | ✅ Na `qualidade`, revisão independente corrigida (326/326) | Conferência no navegador; aplicar em produção no dia (D15) |
| Estoque desligado até a segunda versão | ✅ Na `qualidade` (`c2fd26d`) | Avisar o Miguel (D17) |
| **Etapa 3 · Frente de caixa** | ✅ **Lotes 1 a 11 na `qualidade`**: servidor, tela (Nova venda, janela de receber, Contas para receber), bebidas sem cozinha na mesa, "Mandar para o caixa", comprovante da mesa. Revisões independentes do servidor (lote 8), final (lote 9) e dos lotes 9 e 10 (lote 11) feitas e corrigidas | Conferência do dono no navegador (roteiros da Etapa 3) |
| Caixa zerado (roteiro e ensaio local) | ✅ Roteiro corrigido (1 erro de SQL) e ensaio local **aprovado** em 06/12 no `fomito_ensaio`, com o código da `qualidade` **sem** as Etapas 4 e 5 | **Repetir o ensaio do caixa zerado no `fomito_ensaio` com a versão final** (3.7) |
| Guias de operação por função (`docs/operacao/`) | ✅ Atualizados em 07/12 com o sistema completo (`e211364`). O que espera o dono está marcado "(pode mudar: decisão do dono pendente)" | Ajustar depois das respostas do dono e da conferência no navegador |
| **Etapa 4 · Permissões** | ✅ **Lotes 1 a 6 na `qualidade`** (`0d05042`): catálogo e `pode()`, tabela `perfis` e colunas em `usuarios`, marcos `permissoes_v1` e `permissoes_v2_perfis_prontos` (perfis Gerente e Caixa), rotas protegidas e mapa de rotas, teto de desconto, API e tela da Equipe com Pessoas e Perfis, abrir e fechar às cegas. Revisão de segurança (lote 2b), revisão final (lote 6b) e conferência (lote 6c) corrigidas | Conferência do dono no navegador (roteiro dos lotes 5 e 6); respostas das pendências 1 a 4 e 7 |
| **Etapa 5 · Formas de pagamento e taxas** | ✅ **Lotes 0 a 10c na `qualidade`** (`e211364`): tabela `formas_pagamento` e marco `formas_b1`, servidor pelo cadastro, taxa e modo (origem `taxa`), prazo e "A receber", taxa de entrega única, serviço da mesa, telas de Configurações, de pagamento por canal e do serviço, relatórios, e as rotas sob as permissões da Etapa 4 (lote 10a). Revisões independentes dos lotes 2, 3, 4 e 6, 3b a 9, revisão final (lote 10b) e conferência (lote 10c) corrigidas. Teste "publicação neutra" sem regravar a referência | Conferência do dono no navegador (roteiros dos lotes 5, 7, 8, 9 e 9c); resposta da pendência 5 |

### 1.3 Revisões

- [x] Revisão independente da Etapa 3 (dinheiro): servidor (lote 8), final (lote 9) e lotes 9 e 10 (lote 11), corrigidas.
- [x] Revisão independente do Lote 3 (3A e 3B), corrigida.
- [x] Revisão independente da Etapa 4 (segurança e escalada de privilégio): lote 2b, revisão final (lote 6b) e conferência (lote 6c), corrigidas.
- [x] Revisão independente da Etapa 5 (dinheiro): lotes 3b, 3c, 9b e 9c, revisão final (lote 10b) e conferência (lote 10c), corrigidas.
- [x] Revisão independente do Lote 3 · 3C: duas revisões, corrigidas.
- [ ] Revisão independente **da versão final inteira** contra a `main` atualizada (`git diff origin/main..<commit final>`), com foco em: compatibilidade do banco com a versão anterior, migrações, `server.js`, rotas sem guarda e o `sw.js`.
- [x] Este plano revisado com o código final (07/12, `e211364`): seção 2 conferida no `schema.sql`, em `src/permissoes.js` e em `src/formas.js`.

### 1.4 Testes

- [x] Suíte completa com banco verde na `qualidade` com todas as etapas: **688 testes** em `e211364` (07/12) (`node --env-file=.env --test --test-concurrency=1 test/*.test.js`, banco de teste próprio; nunca o `fomito`).
- [ ] A mesma suíte verde no **commit candidato** (depois da junção com a `main` mais recente, se ela mudou).
- [ ] Testes de equivalência da Fase C (`test/fase-c-equivalencia.test.js`, com `ESTOQUE=1` só nele), do turno antigo (`test/juncao-turno-antigo.test.js`), da Etapa 3 (`test/etapa3-*.test.js`), do Lote 3 (`test/lote3-*.test.js` e `test/lote3c-chave.test.js`), do cardápio (`test/cardapio-ordem.test.js`), e os das etapas: migração, equivalência e mapa de rotas (Etapa 4, `test/permissoes-*.test.js`), "publicação neutra" (Etapa 5, `test/etapa5-publicacao-neutra.test.js`, referência **não regravada**) e os das revisões finais (`test/etapa5-revisao-final.test.js`, `test/etapa5-conferencia-10b.test.js`), conferidos no commit candidato.
- [ ] `node --check` em todos os JS alterados e `git diff --check` limpo no commit candidato.
- [ ] **Repetir o ensaio do caixa zerado no `fomito_ensaio` com a versão final** (`e211364` ou o commit candidato), seguindo a 3.7. Pode ser feito já, antes da cópia fresca do Neon: o `fomito_ensaio` atual está zerado desde o ensaio de 06/12, então é preciso recriá-lo a partir do `fomito` local (`criar-banco-ensaio.cjs`; apagar e criar banco no Docker pede autorização do Lucas no momento). Prova com as tabelas e os marcos reais das Etapas 4 e 5 (`perfis`, `formas_pagamento`, `permissoes_v1`, `permissoes_v2_perfis_prontos`, `formas_b1`) e com os movimentos de origem `taxa`.
- [ ] **Ensaio aprovado** (seção 3) com uma cópia do Neon de no máximo 48 h antes da publicação, **incluindo o caixa zerado com a versão final de novo** (3.7) e o cardápio em 6 categorias (3.8).

### 1.5 Conferência do dono no navegador

Roteiros já escritos e ainda pendentes no `RELATORIO-MUDANCAS.md`: Etapa 1, Etapa 1 ajustes e Etapa 2, enquadramento em notebook 14", junção com a produção, telas mais limpas, menu do usuário, menu lateral, ativar e desativar caixa, estoque desligado, **Frente de caixa** (roteiro dos lotes 6 e 7 e os acréscimos dos lotes 8, 9, 10 e 11), **cardápio: ordenar itens** (roteiro e acréscimos da revisão), **cardápio em 6 categorias** no banco local e **Lote 3 · roteiro de conferência manual** (computador com a aba Rede em Offline e Slow 3G; Samsung e Motorola no Chrome; iPhone no Safari e instalado na tela de início; precisa de HTTPS: Render de teste com a branch ou túnel). Mais os roteiros das Etapas 4 e 5 e da 3C, já escritos: **Etapa 4** ("Roteiro de conferência no navegador (lotes 5 e 6)": perfis, ajustes por pessoa, às cegas, perfil sem telas); **Etapa 5** (roteiros dos lotes 5, 7, 8, 9 e 9c: Entrega, Configurações › Caixa, formas por canal, serviço da mesa, "A receber", relatórios, forma desligada, fechamento com vale); **3C** (roteiro da 3C e os acréscimos das duas revisões: "Já estava registrado", mesa fechada e reaberta, convênio).

- [ ] Todos conferidos e com "OK do dono" registrado no relatório.

### 1.6 Preparação operacional

- [ ] **Henrique/Miguel:** acesso de escrita em `HenriqueSant2704/Fomito` para a conta do dono (D5).
- [ ] **Miguel:** combinar o congelamento da `main` (nenhuma subida a partir de D-2 até o aceite do dono e o caixa zerado), pedir a lista do que ele subiu desde 02/12 e fazer a junção na `qualidade` (com testes) antes do ensaio final. Avisar o que muda no trabalho dele: os testes dele foram reescritos para o caminho novo (`pago-antes.test.js`, `editar-pedido.test.js`) e passam a mandar o total mostrado (`esperado`) no Pix e no cartão; o botão de dinheiro do cartão saiu (fica o "Pagamento"); "Fechar conta" do Aguardando pagamento não reabre sozinha; o caixa tem uma contabilidade só; a venda rápida dá lugar à Frente de caixa; o estoque só liga com `ESTOQUE=1` (no Teste, pôr a variável se ele quiser o estoque lá); o cardápio passa a 6 categorias; há um Service Worker no garçom e no motoboy; as permissões vêm dos perfis (`perfis`, `src/permissoes.js`) e toda rota nova precisa de guarda declarada (o teste do mapa de rotas falha sem ela); as formas de pagamento vêm do cadastro (`formas_pagamento`), com o JSON do cardápio e o `recebe` dos caixas só como espelho; a taxa de entrega fica em Configurações › Loja (cartão Entrega); pedido, rodada e recebimento do convênio levam a chave de envio (3C). Depois da publicação, ele trabalha a partir da `main` nova.
- [ ] **Credenciais** trocadas (seção 4, D-1): senha do Neon, `JWT_SECRET`, senha do admin. Nenhum valor em conversa, documento ou commit.
- [ ] **Render:** plano pago ativo e confirmado (o serviço não dorme mais); **uma instância só**.
- [ ] **Neon:** os dois backups e o caminho de volta testados (seção 4.4): restauração de um ponto no tempo ou branch de segurança, **a confirmar** conforme o plano. Conexão **direta** (sem `-pooler`) separada para o bloco do caixa zerado (`ENSAIO-CAIXA-ZERADO-LOCAL.md`, 7.4).
- [ ] **Ferramentas do caixa zerado:** `psql` e `pg_dump` na versão do Neon ou mais nova; pasta **fora do repositório** para o `.dump` e para o `caixa-zerado.sql` com os marcadores preenchidos.
- [ ] **Aparelhos:** computador do balcão com a impressora configurada; celulares de garçons e motoboys (Samsung, Motorola, iPhone) com acesso, notificação permitida e, de preferência, o app instalado ("Garçom" ou "Entregas"); carregador para usar "Manter a tela acesa"; **celular do WhatsApp da loja à mão** no dia (pode ser preciso ler o QR Code de novo, inclusive depois do reinício do caixa zerado).
- [ ] **Equipe:** avisada do horário, com logins e senhas em mãos; cada pessoa ligada ao perfil certo (Atendente, Gerente, Caixa ou outro); guias de operação (`docs/operacao/`, atualizados em 07/12) entregues; contingência sem internet explicada (D19); quem testa o quê definido (seção 4.3).
- [ ] **Mensagem automática a clientes sumidos (adiada pelo dono em 07/12):** conferir no banco de produção, só leitura, `SELECT config->'clientes'->'reativacao'->>'ativo' FROM loja WHERE id = 1` e anotar o valor. O cartão que liga e desliga saiu da tela (aba Clientes › Reativar), então o dono não tem mais onde desligar. Por isso o servidor tem uma trava: `REATIVACAO_AUTOMATICA = false` em `src/reativacao.js` faz a rodada de hora em hora não enviar nada, mesmo com `ativo` = `true` no banco; o envio manual pela aba Reativar continua. Se o valor for `true`, registrar no relatório; não é preciso mudar o banco enquanto a trava estiver em `false`. Religar depois exige as duas constantes em `true` (`REATIVACAO_AUTOMATICA` e `MOSTRAR_MENSAGEM_AUTOMATICA` em `public/painel/clientes.js`) e a conferência deste valor.
- [ ] **Contato de suporte** configurado (Configurações › suporte; o padrão em `src/padrao/config.json` é o WhatsApp do Miguel). **A confirmar** quem atende no primeiro dia.

### 1.7 Variáveis do Render e medição do IP (segurança antes da publicação)

A branch `seguranca` (`RELATORIO-MUDANCAS.md`, "Segurança antes da publicação") passa a ler duas variáveis novas, `URL_PUBLICA` e `TRUST_PROXY`, e a avisar no log quando a configuração de produção está incompleta. Nenhum valor de credencial vai para conversa, documento ou commit.

| Variável | Valor em produção | Por quê |
|---|---|---|
| `NODE_ENV` | `production` (já está no `render.yaml`) | Cookie de sessão só em HTTPS e os avisos de produção no log |
| `URL_PUBLICA` | O endereço público completo, com `https://`, ex.: `https://fomito.onrender.com` (com ou sem a barra do fim; sem `https://` ela é ignorada e o log avisa "URL_PUBLICA inválida") | Os links do WhatsApp (conta nova e avaliação) deixam de usar o `Host` da requisição, que pode ser trocado por quem chama. Também vale como "próprio site" na trava de CSRF. Sem ela, o log mostra "⚠ URL_PUBLICA não definida" |
| `JWT_SECRET` | Novo, com 16 ou mais caracteres, trocado no D-1 (seção 4.2) | Assina as sessões. Trocar desconecta todo mundo (seção 0, item 5) |
| `ADMIN_PASSWORD` | Só para criar o primeiro administrador, com 6 ou mais caracteres | Se o admin já existe, a variável não muda nada (seção 0, item 4) |
| `WHATSAPP_SIMULAR` | **Ausente** (apagar a variável; não basta `0`) | Com `1`, nenhuma mensagem vai para o cliente e o log mostra "⚠ WHATSAPP_SIMULAR=1 em produção" |
| `TRUST_PROXY` | **Vazio até medir** (vale 1, o de hoje). Depois da medição, o valor medido | Diz quantos proxies há na frente do Fomito. Desse valor sai o IP que os limites usam: login, códigos no WhatsApp, trava do cliente e conexões do tempo real |

Continuam como estão: `DATABASE_URL`, `TZ`, `ADMIN_USER`, `ADMIN_NAME` e, se o Miguel quiser no Teste, `ESTOQUE=1`. Se o serviço for gerido pelo Blueprint (item 2 da seção 7), acrescentar `URL_PUBLICA` e `TRUST_PROXY` no `render.yaml` com `sync: false`.

**Medição do IP no Teste do Render (antes de publicar).** Não dá para medir daqui quantos proxies o Render põe na frente.
- Com o valor errado, todos os clientes podem parecer um IP só: os limites travariam a loja inteira, e a trava do cliente voltaria a valer para a conta toda.
- Com o valor errado no outro sentido, quem chama pode inventar o próprio IP pelo cabeçalho `X-Forwarded-For` e escapar dos limites.

Roteiro, no serviço Teste com a branch publicada, `TRUST_PROXY` vazio e `URL_PUBLICA` com o endereço do Teste:
1. Cadastre um cliente de teste no cardápio do Teste, com uma senha conhecida.
2. **Aparelho A** (celular no 4G): digite a senha errada 5 vezes. A 6ª tentativa, mesmo com a senha certa, mostra "Senha incorreta várias vezes. Aguarde 15 minutos…".
3. **Aparelho B** (computador em outra rede, Wi-Fi de casa): entre com a senha certa.
   - **Entrou:** o Fomito enxerga IPs diferentes. Siga para o passo 4.
   - **Recebeu "Senha incorreta várias vezes":** o Fomito está vendo o IP do proxy, igual para todos. Ponha `TRUST_PROXY=2`, publique de novo e repita do passo 2 com outro cliente de teste.
4. **Endereço inventado:** no computador do passo 3, erre a senha 5 vezes pelo cardápio, até travar. Depois, no terminal do mesmo computador, mande a senha certa com um IP inventado:
   `curl -s -X POST https://<endereço do Teste>/api/cliente/entrar -H "Content-Type: application/json" -H "X-Forwarded-For: 203.0.113.9" -d "{\"telefone\":\"<celular de teste>\",\"senha\":\"<senha certa>\"}"`
   - **Respondeu "Senha incorreta várias vezes":** certo, o IP inventado foi ignorado.
   - **Entrou:** o valor está alto demais. Diminua `TRUST_PROXY` (de 2 para 1) e repita.
5. Anote o valor que passou nos passos 3 e 4. Ele vai para o `TRUST_PROXY` de produção, no mesmo plano e com o mesmo caminho até o Fomito. Apague o cliente de teste.
6. **Uma escrita pelo navegador funciona no Teste, sem 403** (a trava de CSRF, M5). No computador, entre no painel do Teste pelo endereço público e faça uma ação que grava, por exemplo pausar e voltar a receber pedidos. Ela precisa dar certo. Se aparecer "Requisição recusada.", confira se a `URL_PUBLICA` é exatamente o endereço aberto no navegador, com `https://`, e se o Render entrega o `Host` original.

**Com a Cloudflare na frente** (domínio próprio com o proxy da Cloudflare ligado), o `X-Forwarded-For` chega com dois endereços: o do cliente, posto pela Cloudflare, e o da Cloudflare, posto pelo Render.
- O caminho é `TRUST_PROXY=2`, confirmado pelo mesmo roteiro, feito pelo domínio da Cloudflare.
- A Cloudflare também manda `CF-Connecting-IP`, com o IP do cliente. O Fomito **não** usa esse cabeçalho. Ele só seria confiável se toda chamada passasse pela Cloudflare, e o endereço `onrender.com` continua aberto: qualquer pessoa pode chamá-lo direto, com um `CF-Connecting-IP` inventado.

- [ ] Variáveis conferidas no Environment do Render de produção (tabela acima), sem copiar valores para fora do painel.
- [ ] IP medido no Teste do Render (passos 1 a 5) e `TRUST_PROXY` definido com o valor medido.
- [ ] Escrita pelo navegador sem 403 no Teste do Render (passo 6).
- [ ] Log da subida em produção sem as linhas "⚠ WHATSAPP_SIMULAR" e "⚠ URL_PUBLICA".

---

## 2. Inventário do que muda no banco

### 2.1 Como as mudanças rodam

- Tudo roda **ao ligar o servidor**, na ordem da seção 0.2. Não existe passo manual de migração (o `npm run db:setup` faz o mesmo que o servidor).
- O `schema.sql` é idempotente (`IF NOT EXISTS`) e roda **em toda subida**, inclusive na versão anterior se for preciso voltar. Por isso as mudanças precisam continuar **compatíveis com o `schema.sql` da versão anterior** (ver 2.5).
- Os índices são criados **sem** `CONCURRENTLY` (não é possível dentro da transação implícita): enquanto um índice é criado, **as escritas na tabela esperam**. As leituras continuam.
- `ALTER TABLE` pega trava exclusiva: **leituras e escritas** na tabela esperam até o fim do `schema.sql` inteiro.
- Durante o deploy, a versão anterior continua atendendo enquanto a nova sobe. As travas da nova podem atrasar por alguns segundos as requisições da anterior. Por isso: fora do pico e com a loja parada.
- O caixa zerado **não** é migração: é um bloco SQL manual, rodado depois do aceite (passos Z, seção 4.2).

### 2.2 Na branch `qualidade` desde antes das Etapas 4 e 5 (diferença para a `main d29f3b4`)

| # | Mudança | Onde | Trava | Tempo esperado | Volta atrás? | Risco |
|---|---|---|---|---|---|---|
| A1 | Coluna `usuarios.sessao_versao int NOT NULL DEFAULT 0` | `schema.sql:19` | Exclusiva em `usuarios` (todo pedido logado lê `usuarios` em `lerSessao`) | Instantâneo (default constante: só metadado, PostgreSQL 11+; versão do Neon **a confirmar**) | Sim: a versão anterior ignora a coluna | Baixo. Com 0, a marca da sessão é a mesma de antes (`auth.js:15-21`): **ninguém é deslogado**. Quem usar "Sair de todos" ou trocar a senha (versão > 0) sai se voltar a versão anterior; basta entrar de novo |
| A2 | Índice `caixa_mov_comanda` | `schema.sql:366` | Escrita em `caixa_movimentos` | Proporcional ao tamanho: **medir no ensaio** | Sim (`DROP INDEX`; a versão anterior ignora) | Baixo |
| A3 | Índice parcial `pedidos_convenio_turno` | `schema.sql:369` | Escrita em `pedidos` | Medir no ensaio (só linhas com `pagamentoConvenio` entram, mas a tabela inteira é lida) | Sim | Baixo; trava pedidos novos por instantes |
| A4 | Índice parcial `comandas_convenio_turno` | `schema.sql:370` | Escrita em `comandas` | Medir no ensaio | Sim | Baixo |
| A5 | *(já existe, roda em todo boot)* `DROP/ADD CONSTRAINT usuarios_perfil_check` | `schema.sql:15-16` | Exclusiva em `usuarios` + leitura da tabela | Instantâneo (tabela pequena) | — | Já acontece hoje em todo deploy. Fica registrado porque a Etapa 4 **não pode** mudar os valores de `perfil` (e não muda) |
| A6 | Índice **único** parcial `pedidos_frente_chave` em `pedidos ((dados->>'frenteChave')) WHERE dados ? 'frenteChave'` (Etapa 3) | `schema.sql:73` | Escrita em `pedidos` | Lê a tabela inteira; entra só quem tem `frenteChave` (nenhum hoje). Medir no ensaio | Sim (a versão anterior ignora) | Baixo. Não falha por repetição. A consulta da chave repete o predicado do índice (`servicos.js`, `vendaPelaChave`) |
| B1 | Textos padrão antigos das mensagens do WhatsApp trocados pelos novos (só os **iguais** ao padrão antigo; os escritos pelo dono ficam) | `loja.js:24-35` e `:55-57`; lista em `src/padrao/whatsapp-textos-antigos.json` | `UPDATE` em `loja` (1 linha) | Instantâneo | **Não volta sozinho** (só pelo backup ou editando à mão). Inofensivo: a versão anterior usa o texto gravado | Baixo |
| B2 | **Marca do turno** `caixas.dados.contabilidade = 'nova'` | `servicos.js:181` | — | — | **Não** é migração: acontece no **primeiro "Abrir caixa" depois da publicação** (no teste com a equipe e, depois do caixa zerado, no primeiro dia real). A partir daí, voltar a versão anterior **com esse dia aberto quebra os recebimentos**; com ele fechado, a página desse dia perde a lista de pagamentos na versão anterior | **Alto se voltar** com o dia aberto. É o ponto que define o caminho de volta (4.4). Depois do caixa zerado não sobra turno antigo: o risco da Fase C de um turno antigo aberto some |
| B3 | Migrações com marco que **já existem na `main`**: `migracao_fase2` e `caixas_restaurante`, ambas com `LOCK TABLE caixa_marcos` | — | — | Nada, se os marcos já estão no Neon | — | **A confirmar no ensaio:** `SELECT nome, em FROM caixa_marcos` deve listar as duas antes da subida. O bloco do caixa zerado **para** se faltar uma delas |
| B4 | Categorias do sistema e caixas padrão (`caixa/contas.js:41-50`) | — | `INSERT ... ON CONFLICT DO NOTHING` | Instantâneo | — | Nada muda numa loja que já tem caixas. Depois do zerar, "Caixa 1" e "Cofre" **não reaparecem** (os caixas ficam; ensaio 4.5) |
| B5 | Produto com `online` ("Onde aparece") e `cozinha` ("Vai para a cozinha") no JSON do cardápio (Etapa 3; sem `ALTER`; campo ausente = comportamento de hoje); `PUT /cardapio` aceita `versao` opcional (409 se o cardápio mudou em outro aparelho) | `loja.js` (`salvarCardapio`, `cardapioDoCliente`) | — | — | Sim (a versão anterior ignora os campos). Mas, na versão anterior, item "Somente na loja" **volta a aparecer** no cardápio do cliente e as bebidas voltam a ir para a cozinha | Médio na operação: com "Vai para a cozinha" ligado em tudo, a Frente de caixa só vende bebida depois do passo E de D15 |
| B6 | Campos novos no JSON de pedidos e comandas (Etapa 3): `origem: 'frente'`, `pagamentos[]`, `pagoCom: 'misto'`, `frenteChave`, `frenteHash`, `desfeita`, `recebendo` (aviso de 2 min), `contaPedidaPor`, rodadas `semCozinha` | — | — | — | São dados: ficam se voltar (exibição na versão anterior: V2) | Saem no caixa zerado junto com pedidos e comandas |

### 2.3 Etapas 4 e 5 e Lote 3C (na `qualidade` em `e211364`; conferido no código final)

Conferido em 07/12 no `src/schema.sql`, em `src/permissoes.js` (`preparar`), em `src/formas.js` (`cargaB1` e `preparar`) e em `src/caixa/categorias.js`.

| # | Mudança | Onde | Trava | Volta atrás? | Risco |
|---|---|---|---|---|---|
| C3 | Tabela nova **`perfis`** (`id serial`, `nome` único, `permissoes text[]`, `teto_ajuste numeric(5,2)` com CHECK 0 a 100, `sistema` único, `criado_em`). Em **`usuarios`**, colunas novas: `perfil_id int REFERENCES perfis(id)` **sem** `ON DELETE` (perfil com gente ligada não se exclui), `permissoes_mais` e `permissoes_menos` (`text[] NOT NULL DEFAULT '{}'`) e `teto_ajuste numeric(5,2)` (CHECK 0 a 100). `usuarios.perfil` não muda | `schema.sql:481-493` | Exclusiva em `usuarios` (instantâneo: defaults constantes; o CHECK e a chave estrangeira leem a tabela, que é pequena) | Sim: a versão anterior usa só `usuarios.perfil` | Baixo no banco |
| C4 | Migração **com marco `permissoes_v1`** e `LOCK TABLE caixa_marcos IN EXCLUSIVE MODE`: cria o perfil **"Atendente"** (`sistema = 'atendente'`) com o acesso de hoje (mais "Ajustar a diferença" se `config.caixa.atendenteAjusta` estiver ligado) e liga a ele os atendentes sem perfil, **na mesma transação do marco** (lote 6b). A ligação se repete a cada subida. Depois, com o marco **`permissoes_v2_perfis_prontos`**, cria uma vez os **perfis prontos**, sem ninguém ligado: **Gerente** (todas as permissões menos "Ver a equipe" e "Configurações", teto 10%) e **Caixa** (Frente de caixa, Pedidos, Comandas, Caixas, Movimentações, abrir e fechar caixa, registrar entrada, saída e repasse e cancelar pedidos; sem teto e sem ver saldos). Com `ON CONFLICT DO NOTHING`: se já existir um perfil com o nome, fica o que existe. Log: "✓ Perfil "Atendente" criado com N permissões (o acesso de hoje)" | `src/permissoes.js:297-327`, chamada por `prepararPermissoes()` (`server.js:97-105`), depois de `loja.carregar()` e antes de `caixa.preparar()` e do `listen` | `LOCK` próprio em `caixa_marcos`; `UPDATE` em `usuarios` | Sim (a versão anterior ignora `perfis`) | **Alto se errar:** "ninguém pode perder nem ganhar acesso". Coberto pelos testes de equivalência e pelo ensaio (3.4, item 6). **Falha não impede a subida** (try/catch): ler o log. Atendente migrado e sem perfil usa o perfil do sistema |
| C5 | Tabela nova **`formas_pagamento`** (`codigo` único com CHECK de formato; `tipo` com CHECK; `grupo` **gerado** do tipo; `canais[]` com CHECK; `caixas int[]`; `caixa_padrao` → `caixa_contas` com `ON DELETE SET NULL`; `taxa_bp` 0 a 10000 e `taxa_fixa` ≥ 0 em centavos; `prazo_dias` 0 a 365 e `prazo_tipo` corridos ou úteis; CHECKs "um dinheiro só", "um convênio só" e "padrão na lista"). Carga **com marco `formas_b1`** e `LOCK` em `caixa_marcos` e `caixa_contas`: as formas do JSON do cardápio, na ordem de lá; **"Vale-refeição"** (`vale`) e **"Pago no app"** (`app`, canais balcão e entrega) desligadas; o **Convênio** ligado. Os caixas de cada forma vêm de `caixa_contas.recebe`. A carga regrava o espelho do cardápio (`loja.versao` + 1). Log: "✓ Formas de pagamento cadastradas (N); o cardápio e os caixas continuam iguais". **Nos inícios seguintes**, `acertarCaixasDaVersaoAnterior` e `recalcularRecebe` acertam o que a versão anterior tiver mudado nos caixas, com os avisos "⚠ Caixa(s) desativado(s) fora do cadastro tirado(s)…", "⚠ Caixa(s) novo(s) ou reativado(s) fora do cadastro incluído(s)…" e "⚠ "Recebe" de N caixa(s) refeito pelo cadastro…" | `schema.sql:438-461`; `src/formas.js:329-370` (carga) e `:533-549` (`preparar`), chamada por `prepararFormas()` (`server.js:84-91`), **depois** de `caixa.preparar()` | Nenhuma em tabela existente fora o `LOCK` da carga e as linhas de `caixa_contas` (`FOR UPDATE` em ordem de id) | Sim | Médio: a carga precisa ser **neutra** (taxa 0, prazo 0, mesmo caixa padrão, serviço desligado). Coberto pelo teste "publicação neutra" e pelo ensaio. **Falha não impede a subida** (try/catch): ler o log |
| C6 | **CHECK de `caixa_movimentos.origem` com a origem nova `taxa`** (saída "Taxa da maquininha", "Taxa do Pix", "Taxa do vale" ou "Comissão do app" que acompanha a venda). Bloco `DO $$` que só troca o CHECK se ele ainda não tiver `'taxa'`; a lista nova contém todas as origens antigas | `schema.sql:463-471` (o bloco antigo do `ajuste_diferenca`, `:419-426`, não faz nada, porque o CHECK novo também tem `ajuste_diferenca`) | **Exclusiva em `caixa_movimentos`** + leitura da tabela inteira para validar (`ADD CONSTRAINT` direto, sem `NOT VALID`) | **Sim:** o bloco da versão anterior só recria o CHECK se ele **não** tiver `ajuste_diferenca`, e o novo tem. Os movimentos `taxa` gravados ficam (a versão anterior não os conhece: V2) | **Médio:** é a trava mais longa da publicação. **Medir no ensaio** com o tamanho do Neon |
| C7 | **Espelhos de compatibilidade**: as formas continuam gravadas também em `cardapio.formasPagamento` e o que cada caixa recebe em `caixa_contas.recebe` | `src/formas.js` (`espelharCardapio`, `recalcularRecebe`) | — | — | É o que deixa a versão anterior e as telas antigas em cache funcionando (ver 4.4) |
| C8 | Configuração nova no JSON da `loja`: **taxa de entrega única** por `PUT /loja/entrega` (Configurações › Loja, cartão Entrega; até R$ 100; quem tem "Configurações") e contato, endereço e horário por `PUT /loja/funcionamento` (quem tem "Configurações"; grava só esses campos da `lanchonete`), gravada em `cardapio.lanchonete.taxaEntrega`/`tempoEntrega` (`salvarCardapio` não grava mais a taxa: tela antiga recebe 409 "A taxa de entrega agora fica em Configurações › Loja. Atualize a página."); **`config.caixa.taxaModo`** (`lancar` ou `relatorio`; padrão `lancar`; só pelo `PUT /financeiro/taxa-modo`, só o administrador); **`config.mesa.servico`** (`ativo` falso por padrão, `bp`, `modo`, `ligadoEm`; só pelo `PUT /config/servico`, quem tem "Configurações"). O `PUT /config` mantém o serviço e o modo da taxa que já estavam (lote 10b) | `src/loja.js:233-257` e `:401-420`; `src/servico.js` | `UPDATE` em `loja` | Sim (a versão anterior ignora os campos novos e usa a taxa gravada) | Baixo. Publicação neutra: serviço desligado e taxas 0 |
| C9 | **Categorias**: nova `taxa_servico` ("Taxa de serviço (garçons)", Vendas, entrada) e o código `comissao_app` dado à categoria "Comissão de app de delivery" que já existia (sem duplicar; ela deixa de poder ser desativada) | `src/caixa/categorias.js:16` e `:26`, em `caixa.preparar()` | `INSERT`/`UPDATE` em `caixa_categorias` | Sim | Baixo |
| C10 | **Chave de envio (3C):** índice **único** parcial **`pedidos_envio`** em `pedidos ((dados->'envio'->>'chave')) WHERE dados ? 'envio'`; coluna **`convenio_pagamentos.chave text`** e índice único parcial **`convenio_pagamentos_chave`** (`WHERE chave IS NOT NULL`). A rodada da mesa guarda a chave dentro da comanda (`dados.rodadas[].chave`), sem mudança no banco | `schema.sql:495-502` | Escrita em `pedidos` (índice: lê a tabela inteira); exclusiva em `convenio_pagamentos` (instantâneo) | Sim (a versão anterior ignora) | Baixo. Nenhum pedido antigo tem `envio`: o índice nasce vazio |
| C11 | Índice parcial **`caixa_movimentos_a_receber`** em `caixa_movimentos (((detalhes->'recebimento'->>'previsto')))` só das vendas ativas com previsão ("A receber", lote 9b) | `schema.sql:473-475` | Escrita em `caixa_movimentos` (lê a tabela inteira) | Sim (`DROP INDEX`; a versão anterior ignora) | Baixo. Medir no ensaio junto com o C6 |

**Marcos novos em `caixa_marcos`:** `permissoes_v1`, `permissoes_v2_perfis_prontos` e `formas_b1`.

**Nenhuma tabela nova além de `perfis` e `formas_pagamento`.** O bloco do caixa zerado já as trata ("ficam": cadastro e marcos). O `ROTEIRO-CAIXA-ZERADO.md` (tabela das etapas, linha "5 · Formas e taxas") ainda diz "origem nova, a confirmar" para os movimentos de taxa: a origem é `taxa`, e eles saem com os movimentos. Atualizar a frase no roteiro antes do ensaio.

### 2.4 Ordem de execução na subida da versão final

1. `schema.sql` (uma transação), na ordem do arquivo: A5 (`:15-16`) → A1 (`:19`) → A6 (`:73`) → A2, A3, A4 (`:366-370`) → bloco `DO $$` do CHECK com `ajuste_diferenca` (`:419`, não muda nada) → C5 tabela `formas_pagamento` (`:438`) → C6 CHECK com `taxa` (`:465`) → C11 `caixa_movimentos_a_receber` (`:474`) → C3 `perfis` e colunas de `usuarios` (`:481-493`) → C10 `pedidos_envio`, `convenio_pagamentos.chave` e `convenio_pagamentos_chave` (`:498-501`). **Se qualquer comando falhar, nada entra e o servidor não sobe.**
2. `loja.carregar()`: cargas do Grupo 3 Irmãos (já aplicadas: nada muda) → B1.
3. `prepararPermissoes()` (C4): perfil "Atendente" e ligação dos atendentes (marco `permissoes_v1`), perfis prontos Gerente e Caixa (marco `permissoes_v2_perfis_prontos`). Falha só no log.
4. `caixa.preparar()`: B4 e C9 (categorias) → B3 (nada, se os marcos existem).
5. `prepararFormas()` (C5): carga das formas e espelhos (marco `formas_b1`). Falha só no log.
6. `criarAdminInicial()`: nada (já há admin).
7. `listen` → `/saude` responde → o Render passa o tráfego.
8. WhatsApp reconecta; reativação agenda a primeira rodada para 2 min depois.
9. **No primeiro "Abrir caixa"** (teste com a equipe): B2 (turno marcado). Depois do caixa zerado, o primeiro dia real também nasce marcado.

### 2.5 Resumo: o que volta pelo Render e o que só volta pelo backup

| Volta com o deploy anterior (o banco aceita a versão anterior) | Só volta restaurando o banco | Fica nos aparelhos |
|---|---|---|
| A1 a A4, A6, B5, C3, C5, C8, C9, C10, C11 (aditivas: a versão anterior ignora) | B1 (textos do WhatsApp; inofensivo) | Service Worker do garçom e do motoboy: só sai com um `sw.js` que se remova (0.10 e 4.4) |
| C6 (a lista nova contém as origens antigas: conferido no código) | Qualquer lançamento feito depois da publicação: vendas da Frente de caixa com várias formas, pagamentos com taxa (`origem = taxa`), serviço da mesa, perfis e permissões criados | Apps instalados "Garçom" e "Entregas" na tela de início (continuam abrindo `/garcom/` e `/motoboy/`) |
| O cardápio em 6 categorias (é dado: a versão anterior o mostra como está) | B2: dias marcados já fechados ficam sem a lista de pagamentos na página do dia da versão anterior | "Manter a tela acesa" (preferência guardada no aparelho) |
| | **O caixa zerado** (só pelo backup de Z4; ver `ROTEIRO-CAIXA-ZERADO.md` 3.7) | |

---

## 3. Ensaio na cópia local

Objetivo: subir a versão final sobre uma cópia **fresca** do Neon, medir o tempo da subida, provar que os números não mudam, simular a troca de versão com o dia aberto, ensaiar o cardápio em 6 categorias e **repetir o caixa zerado com a versão final**.

### 3.1 Regras do ensaio

- **Não usar o banco `fomito`** do container `fomito-db18`: ele é a cópia de referência, só leitura. O ensaio roda no **`fomito_ensaio`** (mesmo container, porta 5443). Nunca usar `fomito_teste` (os testes apagam tabelas).
- **O `fomito_ensaio` já existe** (criado no ensaio local de 06/12 a partir do `fomito`, hoje **zerado**) e fica até a publicação (D21). Para o ensaio final: apagá-lo e recriá-lo a partir da **cópia fresca do Neon** (3.2), com autorização do Lucas no momento (criar e apagar bancos no Docker). O `criar-banco-ensaio.cjs` copia do `fomito` local e para se o `fomito_ensaio` existir: para a cópia do Neon valem os comandos da 3.2. Os demais scripts de `docs/qualidade/ensaio/` (`fotografia.cjs`, `rodar-bloco.cjs`, `conferir-depois.cjs`, `comparar.cjs`, `servidor-ensaio.cjs`) só aceitam o `fomito_ensaio` em `127.0.0.1:5443` e servem para qualquer conteúdo dele.
- **Neutralizar o WhatsApp antes de ligar qualquer servidor** na cópia (0.6): apagar a sessão **só no banco do ensaio** e ligar o modo simulado (`WHATSAPP_SIMULAR=1`). O `servidor-ensaio.cjs` se recusa a subir com `wa_auth` cheia.
- Estoque igual ao da produção: desligado. Com esta versão ele só liga com `ESTOQUE=1`; deixar `ESTOQUE=0` explícito no `.env` do ensaio.
- `JWT_SECRET` do ensaio **diferente** do de produção (qualquer texto local com 16+ caracteres).
- O arquivo da cópia tem dados pessoais de clientes: guardar **fora do repositório** (o `.gitignore` não cobre `*.dump`) e apagar ao fim do trabalho, com autorização do Lucas.
- Quem roda os comandos que tocam no Neon e no Docker é o **Lucas** (ou o Claude, com autorização explícita no momento). A URL do Neon fica numa variável de ambiente da sessão, nunca colada em conversa ou arquivo.

### 3.2 Restaurar uma cópia fresca do Neon (comandos genéricos)

```sh
# 0. Versões: o pg_dump precisa ser da mesma versão do Neon ou mais nova (versão do Neon: a confirmar; a local é 18.7)
psql "$NEON_URL" -c "select version();"
pg_dump --version

# 1. Cópia do Neon (somente leitura do lado do Neon)
pg_dump "$NEON_URL" --format=custom --no-owner --no-privileges \
  --file="<PASTA_FORA_DO_REPO>/neon-<AAAAMMDD-HHMM>.dump"

# 2. Banco do ensaio no container local (porta 5443). Antes: apagar o fomito_ensaio atual (autorização do Lucas)
dropdb    -h 127.0.0.1 -p 5443 -U <USUARIO_LOCAL> fomito_ensaio
createdb  -h 127.0.0.1 -p 5443 -U <USUARIO_LOCAL> fomito_ensaio
pg_restore -h 127.0.0.1 -p 5443 -U <USUARIO_LOCAL> -d fomito_ensaio \
  --no-owner --no-privileges "<PASTA_FORA_DO_REPO>/neon-<AAAAMMDD-HHMM>.dump"

# 3. SÓ NO BANCO DO ENSAIO: tirar a sessão do WhatsApp da loja antes de ligar qualquer servidor
psql -h 127.0.0.1 -p 5443 -U <USUARIO_LOCAL> -d fomito_ensaio -c "DELETE FROM wa_auth;"
```

Variáveis do servidor no ensaio (num `.env` próprio da pasta do ensaio, **sem** copiar o `.env` de produção; o `servidor-ensaio.cjs` monta o mesmo na porta 3100):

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

Rodar no `fomito_ensaio` e anotar na tabela 3.4. No ensaio local, `fotografia.cjs fomito_ensaio --json <arquivo>` faz uma fotografia mais completa (linhas e md5 de todas as tabelas) e `comparar.cjs` lista as diferenças. As mesmas consultas abaixo, só leitura, servem no Neon no dia (seção 4.2); o script não acessa o Neon (**a confirmar** a forma da fotografia no Neon, item 12 da seção 7).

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
-- Estoque (o caixa zerado para se houver movimento de estoque ou compra)
SELECT (SELECT count(*) FROM estoque_itens) AS itens, (SELECT count(*) FROM estoque_movimentos) AS movimentos, (SELECT count(*) FROM compras) AS compras;
```

### 3.4 Lista de verificação (antes × depois)

| # | Verificação | Antes | Depois | Esperado |
|---|---|---|---|---|
| 1 | Subida: tempo até "Fomito rodando" e log sem "Não consegui iniciar", "a migração ... falhou", "Permissões da equipe: a preparação falhou", "Formas de pagamento: a carga falhou", "Erro não tratado" | — | __ s | Sem erro; tempo anotado (é a janela de travas do dia, com a troca do CHECK de origem e os índices novos). Esperado no log: "✓ Perfil "Atendente" criado com N permissões (o acesso de hoje)" e "✓ Formas de pagamento cadastradas (N); o cardápio e os caixas continuam iguais". Numa segunda subida, nenhum desses e nenhum aviso "⚠" das formas |
| 2 | Caixas: lista, tipo, ativo, `recebe`, `usuarios` | | | Iguais (com a Etapa 5: `recebe` igual, espelho C7) |
| 3 | Saldos: tabela de caixas e a consulta de diferença | | | Mesmos saldos; consulta de diferença **vazia**; `GET /api/financeiro/conferir` (admin) com `diferencas: []` |
| 4 | Movimentos por origem (quantidade e soma) | | | **Idênticos**: a subida não lança nada |
| 5 | Sessões abertas e turno aberto | | | Iguais; o turno aberto continua **sem** a marca `nova` |
| 6 | Usuários e acessos: quantidade por perfil; com a Etapa 4, entrar com **cada** pessoa e comparar o menu e as ações com a versão de produção | | | Mesmas pessoas e **mesmo acesso** de cada uma (ninguém perde nem ganha); `sessao_versao = 0` para todos; perfis "Atendente" (com os atendentes ligados), "Gerente" e "Caixa" (sem ninguém) |
| 7 | Formas de pagamento: lista, ativas, nomes; `formas_pagamento` | | | Mesmas formas ativas e na mesma ordem; "Vale-refeição" e "Pago no app" desligadas; Convênio ligado; taxa 0, prazo 0, serviço da mesa desligado ("publicação neutra"); categorias `taxa_servico` criada e `comissao_app` com código |
| 8 | Cardápio: versão, produtos, categorias, esgotados; cardápio do cliente e app do garçom | | | Mesmos produtos e categorias. A `versao` sobe **1** com a carga `formas_b1` (espelho regravado); outra mudança de versão: **conferir o motivo** |
| 9 | Pedidos por situação e comandas abertas | | | Iguais |
| 10 | Marcos | | | Os de antes + `permissoes_v1`, `permissoes_v2_perfis_prontos` e `formas_b1` |
| 11 | Mensagens do WhatsApp (Configurações › WhatsApp) | | | Textos padrão novos onde eram os antigos; os personalizados iguais |
| 12 | Login: um navegador logado na versão de produção continua logado depois de subir a nova | | | Continua logado (A1) |
| 13 | Índices, colunas, CHECK e tabelas novos existem | | | `SELECT indexname FROM pg_indexes WHERE indexname IN ('caixa_mov_comanda','pedidos_convenio_turno','comandas_convenio_turno','pedidos_frente_chave','pedidos_envio','convenio_pagamentos_chave','caixa_movimentos_a_receber');` devolve as 7; `to_regclass('public.perfis')` e `to_regclass('public.formas_pagamento')` não nulos; colunas `usuarios.perfil_id`, `permissoes_mais`, `permissoes_menos`, `teto_ajuste` e `convenio_pagamentos.chave`; `SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'caixa_movimentos_origem_check'` contém `'taxa'` |
| 14 | Tela aberta na versão de produção durante a troca (painel e garçom) | | | Painel antigo no Pix ou cartão: "A tela está desatualizada… Atualize a página"; garçom antigo com desconto: "A tela está desatualizada. Atualize a página." Nada cobrado em dobro. Depois de recarregar, tudo funciona |

### 3.5 Simulação da troca com o dia aberto (a "virada")

**Cenário V1 · publicar com o dia aberto** (prova a regra da Fase C, mesmo que o dono tenha decidido publicar com o caixa fechado):

1. Ligar a **versão de produção** no `fomito_ensaio`. Abrir o caixa (turno à moda antiga).
2. Lançar um de cada: entrega paga antes ("Já foi pago"), entrega a pagar com motoboy, retirada, mesa com comanda aberta (garçom), venda rápida, venda no convênio. Deixar um pedido em preparo e a comanda aberta.
3. Desligar a versão de produção e ligar a **versão final**.
4. Conferir: o turno segue sem a marca (consulta da 3.3); receber a comanda aberta; concluir a entrega; cancelar o pedido pago antes (estorno no turno antigo, `test/juncao-turno-antigo.test.js`); corrigir um pagamento; fechar todos os caixas; Histórico de fechamentos bate com o esperado.
5. Abrir o caixa de novo: o novo turno nasce com `contabilidade = 'nova'`. Repetir o passo 2 pelos canais novos (Frente de caixa: venda direta com duas formas e "Contas para receber"; mesa com bebida sem cozinha e "Mandar para o caixa"), fechar e conferir os saldos (item 3 da 3.4).

**Cenário V2 · voltar a versão anterior** (prova o caminho de volta da seção 4.4):

1. Com o turno marcado **fechado**, desligar a versão final e ligar a de produção: o sistema sobe? `schema.sql` antigo roda sem erro sobre o banco novo (com `perfis`, `formas_pagamento` e a coluna `perfil_id`)? Login, pedidos e caixa funcionam? Anotar o que aparece errado (página do dia marcado sem lista; vendas da Frente de caixa com `pagoCom = 'misto'`; formas novas criadas com código `f<id>`; lançamentos de taxa; item "Somente na loja" de volta no cardápio do cliente).
2. Com o turno marcado **aberto**, repetir: **esperado que o recebimento falhe** (`RELATORIO-MUDANCAS.md`, Fase C). Registrar a mensagem: é o que a equipe veria se alguém voltasse a versão no momento errado.

**Cenário V3 · dia aberto depois da meia-noite.** O dia da loja vira de madrugada (commit `a434519`): repetir o V1 com o turno aberto antes da meia-noite e a troca depois. **A confirmar** a forma mais simples de simular sem mexer no relógio da máquina.

**Cenário V4 · ensaio do caminho de volta pelo backup.** Restaurar o `.dump` do passo 3.2 num segundo banco (`fomito_ensaio_volta`) e cronometrar: é a estimativa do tempo de uma restauração completa (o tempo real no Neon depende do método: **a confirmar**). Vale também como o passo 9 do ensaio do caixa zerado (3.7).

### 3.6 Critério de aprovação do ensaio

- [ ] Itens 1 a 14 da 3.4 conforme o esperado, com os números anotados.
- [ ] V1 e V2 conforme o esperado; o que a versão anterior mostra errado está listado na seção 4.4.
- [ ] Cardápio em 6 categorias aplicado pelo passo a passo (3.8), com a conferência do relatório.
- [ ] Caixa zerado com a versão final (3.7) conforme o esperado.
- [ ] Tempo de subida, do bloco do caixa zerado e de restauração anotados.
- [ ] Registro do ensaio no `RELATORIO-MUDANCAS.md` (data, commit, cópia de que horário, números).

### 3.7 Ensaio do caixa zerado com a versão final

Já feito (06/12, `ensaio/ENSAIO-CAIXA-ZERADO-LOCAL.md`): bloco a seco e valendo no `fomito_ensaio` com a `qualidade` **sem** as Etapas 4 e 5. Resultado: **passou**, 36 de 36 na conferência, bloco em 0,16 s, `ROLLBACK` desfaz o `ALTER SEQUENCE … RESTART` (PostgreSQL 18.7), repetição impedida pelo marco `caixa_zerado_v1`, servidor sobe sem gravar nada. Uma correção de SQL no passo 5 do roteiro (IF aninhado para `formas_pagamento`).

**Passo novo: repetir o ensaio do caixa zerado no `fomito_ensaio` com a versão final** (`qualidade` em `e211364`, ou o commit candidato). Pode ser feito já, antes da cópia fresca do Neon, para achar cedo qualquer problema do bloco com as tabelas reais das Etapas 4 e 5: recriar o `fomito_ensaio` a partir do `fomito` local (`criar-banco-ensaio.cjs`, que para se o banco existir; apagar e criar o banco no Docker pede autorização do Lucas no momento), subir a versão final nele (`servidor-ensaio.cjs`) e seguir os passos 1 a 6 abaixo. Atualizar antes a frase "origem nova, a confirmar" do roteiro (a origem é `taxa`, seção 2.3).

Depois, repetir de novo no `fomito_ensaio` recriado do Neon (3.1), **depois** dos cenários V1 a V3 (o zerar exige tudo fechado e apaga o movimento), seguindo o `ROTEIRO-CAIXA-ZERADO.md`, seção 4:

1. Passo 2 com a **versão final**: marcos `permissoes_v1`, `permissoes_v2_perfis_prontos` e `formas_b1` gravados; os ramos do bloco para `perfis` e `formas_pagamento` exercitados com as tabelas reais.
2. Passo 4 **pelo sistema** (no ensaio anterior foi por SQL): lançar um pouco de tudo (inclusive uma forma com taxa, para haver movimento de origem `taxa`, e uma mesa com serviço), concluir ou cancelar os pedidos, fechar as comandas, **todas** as sessões (gaveta e bolsas) e o dia. Depois do zerar, conferir que os perfis, as formas (com a taxa e o prazo que estavam), os marcos e as categorias ficaram, e que o serviço da mesa e o modo da taxa continuam como estavam na configuração.
3. Passos 5 a 7 com `rodar-bloco.cjs` (`--a-seco`, depois `--valendo`) e `conferir-depois.cjs`.
4. Passo 8 · primeiro dia simulado: abrir com troco ("Início da operação"), dia com `contabilidade = 'nova'`, pedido #1001, comanda #2001 ao fechar, Frente de caixa com duas formas, convênio, "Conferir saldos" sem diferença.
5. Passo 9 · caminho de volta (V4).
6. Decidir as sugestões não aplicadas do ensaio (`ENSAIO-CAIXA-ZERADO-LOCAL.md` 5.1: marcadores de texto sem preencher, `caixa_contas.destino_outros` apontando para o histórico, texto do Z5 sobre a sequência da auditoria).

### 3.8 Ensaio do cardápio em 6 categorias

Na cópia fresca (que ainda terá as 15 categorias do Neon), com a versão final ligada, seguir o passo a passo A a E do `RELATORIO-MUDANCAS.md` ("Passo a passo para o dono aplicar em produção as 6 categorias") e a "Conferência depois de aplicar": 80 produtos (Lanches 14, Jantinha 2, Espetos 13, Porções 20, Bebidas 30, Doces 1), ordem das categorias Lanches, Jantinha, Espetos, Porções, Bebidas, Doces, adicionais preservados, "Escolha seu espeto" com 13 espetos, Frente de caixa vendendo "coca" e "skol" direto. Cronometrar (é o tempo do passo H+25 no dia). Se o dono mexeu no cardápio depois de 02/12, a contagem muda na mesma medida.

---

## 4. Dia da publicação

### 4.1 Papéis

| Quem | Faz |
|---|---|
| **Dono (Lucas)** | Autoriza cada passo marcado "GO"; **faz o merge** (D5), com o Claude; troca as credenciais; opera os painéis do Render e do Neon; faz os backups; aplica o cardápio em 6 categorias; decide parar ou voltar; dá o **GO do caixa zerado** no momento; avisa a equipe |
| **Miguel** | Mantém a `main` congelada; acompanha os logs junto; é o suporte da equipe no primeiro dia (**a confirmar**) |
| **Henrique/Miguel** | Concedem antes do dia o acesso de escrita à conta do dono (D5) |
| **Claude** | Prepara a descrição do PR e o checklist; roda os testes finais no commit candidato; acompanha o merge com o dono; confere as consultas antes/depois e analisa os logs que o dono compartilhar; **executa o caixa zerado** (Z3 a Z8: fotografia, montagem do `caixa-zerado.sql`, rodada a seco e bloco valendo pelo `psql`, conferência), sempre com o GO explícito do dono no momento e com a URL do Neon numa variável da sessão. **Não faz deploy nem restauração** |
| **Equipe** | Teste de 1 a 2 horas (4.3) |

### 4.2 Linha do tempo (H = hora do merge)

**Antes do dia**

| Quando | Passo | Quem | Parar se |
|---|---|---|---|
| D-7 ou antes | Pedir ao Henrique/Miguel **acesso de escrita** para a conta do dono (D5) e confirmar que funciona | Dono | Sem acesso: remarcar |
| D-7 ou antes | Plano pago do Render ativo; uma instância; health check em `/saude`. Se o serviço for gerido pelo Blueprint, ajustar o `plan` no `render.yaml` dentro do PR final (**a confirmar** o modo de gestão) | Dono | — |
| D-7 | Confirmar o plano do Neon: janela de restauração, branch de segurança e como restaurar (D7); versão do PostgreSQL e conexão direta | Dono | Sem forma de restauração confirmada |
| D-7 | Combinar com o Miguel: congelamento, `ESTOQUE=1` no Teste se ele quiser (D17), o que muda para ele (1.6) | Dono + Miguel | — |
| D-3 | `git fetch`; se a `main` mudou: junção na `qualidade`, testes, revisão | Claude + Miguel | Junção com conflito em dinheiro sem revisão |
| D-2 | **Congelamento da `main`** começa (Miguel confirma por escrito), até o fim do caixa zerado | Miguel | Sem confirmação |
| D-2 a D-1 | Ensaio final completo (seção 3) com cópia fresca no `fomito_ensaio` recriado: subida, V1 a V4, cardápio em 6 categorias (3.8) e caixa zerado com a versão final (3.7) | Dono + Claude | Ensaio reprovado |
| D-1, fora do horário | **Credenciais**, com a versão **atual** ainda no ar (assim uma falha de credencial não se mistura com a falha de código): 1) senha nova do Neon → atualizar `DATABASE_URL` no Render (reinicia o serviço) → `/saude` e login OK; 2) `JWT_SECRET` novo no Render (reinicia; todos entram de novo); 3) senha do admin pelo sistema (menu do usuário › Alterar minha senha, que desconecta os outros aparelhos). Anotar só **que** foi trocado e quando | Dono | `/saude` falha ou login falha → voltar a credencial anterior e investigar |
| D-1 | Revisar a lista "Parar e voltar" (4.4) com o Miguel; perguntas do caixa zerado respondidas (`ROTEIRO-CAIXA-ZERADO.md` seção 5: todas já respondidas nas seções 19 e 22) | Dono + Miguel | — |

**No dia: publicação**

| Hora | Passo | Quem | Parar se |
|---|---|---|---|
| H-90 min | Loja fechada ao público; **todos os caixas fechados e o dia fechado**: `caixa_sessoes WHERE aberta` = 0 linhas e `caixas WHERE aberto` = 0 linhas; sem pedido em andamento e sem comanda aberta | Dono | Algum caixa, dia, pedido ou comanda aberto |
| H-75 | Fotografia "antes" no Neon (consultas da 3.3, só leitura) | Dono → Claude confere | Diferença de saldo já existente (investigar antes) |
| H-60 | **Backup duplo da publicação**: 1) ponto de restauração do Neon (branch de segurança "antes-publicacao-AAAAMMDD" ou hora exata anotada para restauração no tempo, **a confirmar** conforme o plano); 2) `pg_dump` como na 3.2, guardado fora do repositório; conferir com `pg_restore --list` | Dono | Backup não confirmado |
| H-45 | Conferir: `git log origin/main` igual ao do congelamento; commit candidato = o do ensaio aprovado; testes verdes nesse commit | Claude + Miguel | Qualquer diferença |
| H-30 | Avisar a equipe: sistema indisponível por ~15 min; **fechar as telas abertas** (painel, garçom, motoboy) | Dono | — |
| H-15 | **GO do dono** para o merge | Dono | Sem GO |
| **H** | Merge do PR `qualidade` → `main` pelo dono, com o Claude (anotar o commit) | Dono + Claude | — |
| H+0 a H+10 | Render: build OK → log com "Fomito rodando" → deploy "Live". Procurar no log: "Não consegui iniciar", "migração ... falhou", "Permissões da equipe: a preparação falhou", "Formas de pagamento: a carga falhou", "Erro não tratado", "Banco indisponível" | Dono + Claude (com o log) | Ver 4.4, casos 1 e 2 |
| H+10 | `/saude` OK; **Ajuda e suporte** (admin) mostra a versão com o commit novo (`rotas.js:122-131`) | Dono | Commit errado |
| H+15 | Fotografia "depois" (mesmas consultas) e comparação com a 3.4 | Dono → Claude | Saldo, movimento ou acesso diferente → caso 3 |
| H+20 | WhatsApp: Configurações › WhatsApp conectado? Se não, ler o QR Code com o celular da loja | Dono | Não é motivo para voltar |
| H+25 | **Cardápio em 6 categorias pelo painel** (D15), uma só pessoa mexendo: passos A a D do relatório (categorias e ordem dos itens) e **passo E: Bebidas › Vai para a cozinha › Desmarcar todos**; depois a "Conferência depois de aplicar" (80 itens, contagem por categoria, ordem, adicionais, Jantinha com 13 espetos, Frente de caixa vendendo bebida). O backup de H-60 guarda o cardápio de antes. Conferir formas e caixas; **não** ligar o serviço da mesa (D14) | Dono (Claude acompanha) | Contagem diferente do esperado: parar e conferir antes do teste |
| H+30 | **Avisar a equipe e recarregar tudo**: todos recarregam as telas (computador: Ctrl+F5; celulares: fechar e abrir de novo) e entram de novo. Avisar que, sem recarregar, o **painel antigo** recebe "A tela está desatualizada… Atualize a página" ao cobrar no Pix ou no cartão e o **app antigo do garçom** recebe o aviso de tela desatualizada (com desconto). Nos celulares do garçom e do motoboy: "Ativar avisos", permitir a notificação, "Enviar aviso de teste", instalar o app (opcional) e "Manter a tela acesa" no carregador. Lembrar: com o iPhone, aviso só com o app aberto; motoboy com iPhone confere "Para sair" ao voltar | Equipe + Dono | — |
| H+30 a H+2h30 | **Teste com a equipe** (4.3) | Equipe + Dono | Ver 4.4 |
| H+2h30 | Fechar todos os caixas; Histórico de fechamentos e "Conferir saldos" sem diferença | Dono | Diferença sem explicação |
| H+2h45 | **Decisão do dono:** publicação aceita, ou voltar (4.4). **Se não for aceita, não zerar** (voltar com os dados intactos é mais simples) | Dono | — |

**Na mesma noite: caixa zerado** (`ROTEIRO-CAIXA-ZERADO.md`, seção 3; só depois do deploy, do teste com a equipe e do aceite do dono)

| Hora | Passo | Quem | Parar se |
|---|---|---|---|
| Z0 · H+2h50 | **GO do dono para iniciar o zerar** (separado do GO do merge) | Dono | Sem GO |
| Z1 | Loja fechada; equipe avisada para **fechar todas as telas** (painel, garçom, motoboy). Cardápio online sem pedidos chegando (se houver como marcar a loja fechada no cardápio, marcar; **a confirmar**) | Dono | — |
| Z2 | **Pelo sistema** (nunca por SQL): concluir ou cancelar todos os pedidos abertos do teste, fechar todas as comandas, fechar **todas** as sessões de caixa (gaveta e bolsas) e **o dia**. Conferir as quatro condições juntas com a consulta "Nada aberto" (`ROTEIRO-CAIXA-ZERADO.md` 3.3): o bloco confere na ordem dia → sessões → comandas → pedidos e mostra só a primeira que falhar | Dono | Algo que não fecha |
| Z3 | **Fotografia antes** no Neon (3.3 do roteiro, só leitura, pelo `psql` na conexão direta); montar o `caixa-zerado.sql` **fora do repositório** com os marcadores preenchidos com esses números | Claude, com o dono | Diferença de saldo já existente; tabela fora da lista; `wa_auth` vazia (no Neon ela precisa ter linhas) |
| Z4 | **Backup duplo do caixa zerado**: 1) ponto de restauração do Neon (branch de segurança "antes-caixa-zerado-AAAAMMDD-HHMM" ou hora anotada); 2) `pg_dump` fora do repositório; conferir com `pg_restore --list` | Dono | Backup não confirmado |
| Z5 | **Rodada a seco no Neon:** o bloco com `ROLLBACK` no lugar do `COMMIT`. Conferir a saída (sem "Sobrou movimento"; resumo como o esperado). Depois, `pedidos_num` e `comandas_num` continuam no último número (prova do `ROLLBACK` do `RESTART` na versão do Neon). Nada muda nos dados; só a sequência interna `caixa_auditoria_id_seq` avança 1 | Claude, com o dono | Qualquer erro: investigar, não insistir |
| Z6 | **GO final do dono, explícito e no momento** → o Claude roda o bloco com `COMMIT` | Dono (GO) → Claude | Sem GO |
| Z7 | Render › serviço › **Restart** (reinício, sem deploy: limpa os caches e reconecta o WhatsApp pela sessão gravada). Log sem "migração … falhou" | Dono | Erro no log |
| Z8 | **Fotografia depois** (3.6 do roteiro) e telas: Caixas tudo R$ 0,00; Movimentações, Fechamentos, Pedidos e Relatórios vazios; Visão geral zerada; Convênios devendo R$ 0,00; cardápio sem avaliações e com as 6 categorias; WhatsApp conectado; `GET /api/financeiro/conferir` com `diferencas: []` | Claude confere, com o dono | Diferença: caso 2 do roteiro 3.7 |
| Z9 | Primeiro dia real: abrir o caixa contando o troco de verdade (motivo "Início da operação"); saldo inicial do Cofre e do banco no cadastro, se o dono quiser acompanhar. Conferir que o dia nasceu com `contabilidade = 'nova'` e que o primeiro pedido é o #1001 | Dono / equipe | — |
| Z10 | Registro no `RELATORIO-MUDANCAS.md` (data, hora do GO, números antes e depois). **Os dois backups do período de teste** (H-60 e Z4: `.dump` e ponto ou branch do Neon) guardados **por 30 dias** fora do repositório e depois apagados, com autorização (dados pessoais). Anotar a data de apagar | Claude / Dono | — |
| Depois | Fim do congelamento: o Miguel passa a trabalhar a partir da `main` nova | Miguel | — |

### 4.3 Roteiro do teste com a equipe (1 a 2 horas)

Valores pequenos, motivo "Teste da publicação" em todo cancelamento ou estorno. Tudo o que for lançado aqui **sai no caixa zerado** (pedidos, comandas, caixas, avaliações). **Clientes ficam** (opção B): usar os cadastros que já existem ou celulares da própria equipe e, na Frente de caixa, responder "Agora não" em "Cadastrar este cliente?".

1. **Abrir o caixa** (cada caixa que abre e fecha). Conferir no Neon que o turno nasceu com `contabilidade = 'nova'`.
2. **Todos os canais:** cardápio online (entrega e retirada, com cliente cadastrado); QR da mesa; app do garçom (comanda, pedir mais, bebida que já sai pronta, "Mandar para o caixa" e Desfazer, pedir a conta); Lançar pedido no painel (retirada só de bebidas com "Aceitar e marcar pronto"); **Frente de caixa** (venda direta com duas formas e troco; Contas para receber: mesa e retirada; "em recebimento" com o garçom tentando fechar ao mesmo tempo; acrescentar item; comprovante da mesa; desfazer uma venda em Movimentações); motoboy (sair, entregar, receber, pago antes).
3. **Pagamentos:** cada forma ativa; pago antes; desconto e acréscimo por quem tem a permissão e recusa de quem não tem (teto); corrigir um pagamento; cancelar pedido pago (estorno).
4. **Permissões:** cada pessoa entra com o próprio login e confere o menu e as ações (ninguém perdeu nem ganhou acesso). Perfis Gerente e Caixa existem sem ninguém ligado. Se o dono ligar alguém ao perfil Caixa: abrir e fechar **às cegas** (recontagem até 3 vezes e o motivo depois da 3ª) e Movimentações sem totais. Desconto acima do limite recusado ("O desconto passa do seu limite…").
5. **Impressora:** cupom do pedido, da cozinha, da Frente de caixa e da conta da mesa ("Imprimir comprovante"), pelo computador do balcão.
6. **WhatsApp:** mensagens de recebido, em preparo, saiu, pronto e entregue chegam a um celular da equipe com os textos novos.
7. **Celulares e rede (Lote 3):** quadro de avisos do garçom e do motoboy (Samsung, Motorola, iPhone), "Enviar aviso de teste", "Testar em 10 segundos" com outro app aberto; desligar o Wi-Fi de um celular: faixa "Sem conexão…" e "Nada foi enviado" numa ação; religar: "Conexão restabelecida".
8. **Fechamento:** fechar cada caixa, repasse ao cofre, Histórico de fechamentos, Movimentações (rodapé de entradas, saídas e consolidado), Relatórios.

### 4.4 Parar e voltar

**Regra de ouro:** voltar o código só com **todos os caixas fechados e o dia fechado**. Com um dia marcado aberto, a versão anterior não recebe pagamentos (B2).

| # | Situação | O que fazer | Quem decide |
|---|---|---|---|
| 0 | Qualquer "Parar se" das tabelas 4.2 antes do merge | **Não publicar.** Remarcar | Dono |
| 1 | Build falhou ou o servidor não subiu (`/saude` não responde) | A versão anterior segue no ar (**a confirmar**, 0.3). O banco pode ter recebido o `schema.sql` (aditivo, compatível) ou nada (transação desfeita). Reverter o merge na `main` (`git revert -m 1 <merge>`) para o Render não tentar de novo a cada mudança; investigar no ensaio | Dono |
| 2 | Subiu, mas o log mostra "migração ... falhou", "Permissões da equipe: a preparação falhou" ou "Formas de pagamento: a carga falhou" | O sistema está no ar com o caixa, os perfis ou as formas possivelmente incompletos (a preparação tenta de novo no próximo início). **Não abrir o caixa.** Analisar o log; se não houver correção rápida: caso 4 | Dono + Claude |
| 3 | Subiu, mas a fotografia "depois" difere (saldo, movimento, acesso) **antes** de abrir o caixa | Nenhum dia marcado existe ainda: voltar pelo Render é seguro (caso 4) | Dono |
| 4 | **Voltar o código** | Render › serviço › Deploys › deploy anterior › Rollback (**a confirmar** se o Render desliga o autoDeploy ao fazer rollback) **e** `git revert` do merge na `main`, para o próximo deploy não republicar. Depois: `/saude`, login, Ajuda e suporte com o commit antigo. O **Service Worker** continua nos celulares do garçom e do motoboy (ver abaixo) | Dono |
| 5 | Problema grave **com o dia marcado aberto** | Primeiro tentar **fechar todos os caixas** na versão nova e só então o caso 4. Se não for possível fechar: corrigir na versão nova (correção rápida, testada) ou caso 6 | Dono |
| 6 | Dado corrompido ou perda de dinheiro sem correção possível, **antes do caixa zerado** | **Restaurar o banco** do backup de H-60 (decisão do dono, irreversível para o que foi lançado depois): 1) voltar o código (caso 4); 2) restaurar o Neon ao ponto anotado; 3) ligar de novo e conferir com a fotografia "antes"; 4) relançar à mão o que foi feito entre H e a volta (lista pelos pedidos e pelo extrato antes de restaurar) | Dono |
| 7 | Problema **no caixa zerado** | Erro antes do `COMMIT`: nada mudou, ler a mensagem e repetir do Z3. Depois do `COMMIT` e **antes da primeira venda real**: restaurar pelo ponto do Z4 (decisão do dono; o WhatsApp pode pedir o QR Code de novo). **Depois de começar a operação real: não restaurar** (apagaria vendas reais). Detalhes: `ROTEIRO-CAIXA-ZERADO.md` 3.7. Voltar o **código** depois do zerar segue a regra de ouro | Dono |
| — | WhatsApp desconectado, impressora, um texto errado, uma tela fora do lugar, aviso no celular que não toca com a tela bloqueada | **Não** são motivo para voltar: corrigir ou contornar (contingência de papel, D19, se faltar internet) | — |

**Service Worker no caminho de volta.** Voltando à versão anterior, o `/sw.js` deixa de existir no servidor, mas o Service Worker **continua registrado** nos celulares do garçom e do motoboy que abriram a versão nova (o navegador mantém o registro quando a atualização falha). É inofensivo: não tem `fetch`, então não guarda telas nem intercepta nada; só o toque na notificação continua com ele. Para tirá-lo dos aparelhos é preciso publicar no mesmo endereço (`/sw.js`) um arquivo que se remova (`self.registration.unregister()` no `activate`), por exemplo num commit só com esse arquivo sobre a versão anterior. Os apps instalados "Garçom" e "Entregas" continuam na tela de início e abrem `/garcom/` e `/motoboy/` normalmente.

**O que fica no banco depois de voltar o código e é inofensivo:** colunas, índices e tabelas novas (A1 a A4, A6, C3, C5, C10, C11), o CHECK de origem com `taxa` (C6), as categorias novas (C9), marcos, textos novos do WhatsApp (B1), campos novos no JSON (B5, B6, C8) e o cardápio em 6 categorias.

**O que a versão anterior mostra errado** (completar com o resultado do V2):

- página dos dias marcados já fechados sem a lista de pagamentos (os saldos e os movimentos no caixa novo continuam certos);
- vendas da Frente de caixa com várias formas (`pagamentos[]`, `pagoCom = 'misto'`): exibição **a confirmar**;
- formas criadas depois da publicação (código `f<id>`) e lançamentos de taxa e de serviço: a versão anterior não as conhece (**a confirmar** no V2);
- itens "Somente na loja" voltam ao cardápio do cliente, e as bebidas sem "Vai para a cozinha" voltam a ir para a cozinha;
- pessoas com perfil personalizado voltam ao acesso fixo do perfil `atendente` (inclusive quem estiver nos perfis Gerente ou Caixa);
- quem usou "Sair de todos os aparelhos" ou trocou a senha entra de novo.

**O que os espelhos de compatibilidade cobrem:**

| Espelho | Cobre | Não cobre |
|---|---|---|
| Fase C: adaptador `src/caixa/pagamentos.js` devolve os pagamentos do caixa novo no formato antigo | Telas antigas em cache continuam lendo os pagamentos enquanto o servidor novo está no ar | A **versão anterior do servidor**: ela lê o JSON do turno, que nos dias marcados não tem pagamentos |
| "Pago antes" grava os dois nomes (`pagoAntecipado` e `pagoAntes`) | Telas e servidor das duas origens (Qualidade e Miguel) entendem o pedido pago | — |
| `esperado` (total mostrado) opcional para dinheiro sem desconto e mesa sem desconto | Tela antiga em cache continua recebendo em dinheiro | Pix, cartão e qualquer desconto pela tela antiga: recusados com "A tela está desatualizada… Atualize a página" (nada cobrado em dobro) |
| Etapa 4: `usuarios.perfil` não muda | A versão anterior continua sabendo quem é admin, atendente, garçom e motoboy | Permissões por perfil e por pessoa, teto de desconto |
| Etapa 5: `cardapio.formasPagamento` e `caixa_contas.recebe` | A versão anterior e as telas antigas enxergam as formas e o que cada caixa recebe | Taxa, prazo, "A receber", serviço da mesa, canais; formas novas além das 4 de hoje (**a confirmar**) |

---

## 5. Depois de publicar

### 5.1 Primeiras horas e primeiro dia de uso real

| O que olhar | Onde | Sinal de alerta |
|---|---|---|
| Erros do servidor | Logs do Render | "Erro não tratado (o servidor segue no ar)", "Banco indisponível ao conferir a sessão", "Erro na conexão com o banco", "WhatsApp da loja:", os avisos "⚠ Caixa(s) desativado(s) fora do cadastro…", "⚠ Caixa(s) novo(s) ou reativado(s) fora do cadastro…" e "⚠ "Recebe" de N caixa(s) refeito…" (algo mexeu nos caixas fora do cadastro das formas), respostas 500 |
| Reinícios e memória | Métricas do Render | Reinício sem deploy; memória subindo sem parar (o Baileys mantém a conexão em memória) |
| Banco | Painel do Neon | Conexões no limite (o servidor usa até 5, `db.js:14`); uso de computação perto do limite do plano (D7) |
| WhatsApp | Configurações › WhatsApp | Desconectado; mensagens não chegando |
| Dinheiro | Caixas, Movimentações e `GET /api/financeiro/conferir` (admin) | Diferença entre saldo guardado e soma dos movimentos; pagamento "sumido"; venda da Frente de caixa em dobro; erro "Não foi possível registrar o pagamento agora" |
| Acessos | Reclamação da equipe | Alguém sem uma tela que tinha, ou com uma que não deveria ter |
| Rede e avisos | Equipe (garçom e motoboy) | Faixa "Sem conexão" frequente; avisos que não chegam com a tela acesa; "Sem resposta do servidor" repetido. Com a 3C, tocar de novo não lança em dobro ("Já estava registrado…"); mesmo assim, conferir a tela |
| Primeiro fechamento real | Ao vivo, com o dono | Diferença no fechamento sem explicação |

Rotina dos 7 primeiros dias: ao abrir, o log da noite; ao fechar, "Conferir saldos" e o Histórico de fechamentos; uma conversa rápida com a equipe sobre o que travou.

### 5.2 Suporte

- **Ajuda e suporte** no menu do usuário mostra o contato configurado e a versão (`rotas.js:122-131`). O padrão é o WhatsApp do Miguel (`src/padrao/config.json`, chave `suporte`), editável em Configurações. **A confirmar:** quem atende e em que horário.
- Caminho de um problema: equipe → suporte (Miguel) → dono (decisões de dinheiro, acesso, voltar ou não) → Claude (análise com o log e os dados que o dono compartilhar).
- Sem internet: contingência de papel (D19) e registro depois pela Frente de caixa.

### 5.3 Fechamento do trabalho

- [ ] Registro da publicação e do caixa zerado no `RELATORIO-MUDANCAS.md` (data, commit, números antes/depois, ocorrências).
- [ ] Apagar o `fomito_ensaio` e o `fomito_ensaio_volta` (dados pessoais da cópia) **depois da publicação**, com autorização do Lucas (D21).
- [ ] Apagar os `.dump` do ensaio, com autorização do Lucas.
- [ ] **Depois de 30 dias:** apagar os backups do período de teste (H-60 e Z4: `.dump` e ponto ou branch do Neon), com autorização do Lucas.
- [ ] Ligar o serviço da mesa só depois de todos os aparelhos atualizados (D14).
- [ ] Revisar os guias de operação com a versão publicada e com as respostas do dono (tirar os "(pode mudar: decisão do dono pendente)" respondidos).
- [ ] Decidir quando religar o push e como o trabalho segue (`qualidade` passa a partir da `main` nova).
- [ ] Backlog combinado: Web Push (3D), estoque e código de barras (segunda versão), política de privacidade (D12), Fases B2, D, E e F.

---

## 6. Checklist final

### Decisões e combinados
- [x] D3 · destino dos dados que já estão no Neon decidido (caixa zerado, opção B, numeração recomeça, backup por 30 dias)
- [ ] D4 · data e horário marcados, fora do pico, com o caixa do dia fechado e tempo para o caixa zerado
- [x] D5 · quem faz o merge decidido (o dono, com o Claude)
- [ ] D5 · acesso de escrita concedido à conta do dono pelo Henrique/Miguel
- [ ] D7 · plano do Neon, forma de restauração, versão do PostgreSQL e conexão direta confirmados
- [ ] D8 · repositório privado (ou decisão registrada)
- [ ] D9 · senha mínima e trava de tentativas: corrigido ou risco aceito pelo dono
- [x] D10 · Lote 3 (telas e rede): decidido que entra antes da publicação
- [ ] D11 · contador respondeu sobre a NFC-e
- [x] D12 · política de privacidade: decidido que fica para depois da publicação
- [ ] D12 · mensagem a clientes sumidos: conferida no Neon e decidida
- [ ] D13 · Miguel confirmou o congelamento e recebeu a lista do que mudou para ele
- [x] D15 · cardápio em 6 categorias decidido, com a ordenação dos itens pronta e o passo a passo escrito
- [ ] D16 · pendências do dono respondidas (`PENDENCIAS-DO-DONO.md`)
- [x] D17 · estoque desligado até a segunda versão
- [ ] D17 · Miguel decidiu sobre `ESTOQUE=1` no Teste
- [x] D18, D19, D20, D21 · celulares e avisos, contingência sem internet, perfis prontos e `fomito_ensaio` decididos
- [x] D22 · serviço como venda, acréscimo da loja e 31/12 decididos (seção 24)
- [ ] D23 · quem mexe nas formas de pagamento, no modo da taxa e nas "Formas que entram aqui", e a taxa fixa máxima, confirmados pelo dono

### Código
- [x] Etapa 3 completa (lotes 1 a 11), revisada e juntada na `qualidade`
- [x] Lote 3 · 3A e 3B, revisados e juntados na `qualidade`
- [x] Cardápio: ordenar itens dentro da categoria, revisado e na `qualidade`
- [x] Estoque desligado (só com `ESTOQUE=1`), ativar e desativar caixa, menu do usuário e menu lateral na `qualidade`
- [x] Roteiro do caixa zerado corrigido e ensaio local aprovado (`ensaio/ENSAIO-CAIXA-ZERADO-LOCAL.md`)
- [x] Lote 3 · 3C (chave de envio), com duas revisões, na `qualidade`
- [x] Etapa 4 completa (lotes 1 a 6, 6b e 6c, com os perfis prontos Gerente e Caixa), com revisão de segurança e revisão final, juntada na `qualidade`
- [x] Etapa 5 completa (lotes 0 a 10c), com teste "publicação neutra", revisões e revisão final, juntada na `qualidade`
- [x] Suíte completa verde na `qualidade` com todas as etapas: 688 testes em `e211364`
- [x] Seção 2.3 deste plano revisada com o código final (CHECK de `origem`, marcos, índices da 3C e do "A receber", ordem do `schema.sql`)
- [x] Guias de operação revisados com a versão final (07/12; o que espera o dono está marcado)
- [ ] Junção com a `main` mais recente feita e testada
- [ ] Suíte completa verde no commit candidato; `node --check` e `git diff --check` limpos
- [ ] Revisão independente da versão final
- [ ] Todas as conferências do dono no navegador e nos celulares com OK
- [ ] Código e guias ajustados às respostas do dono (`PENDENCIAS-DO-DONO.md`), se alguma mudar o comportamento

### Infraestrutura e segurança
- [ ] Render em plano pago, uma instância, health check em `/saude`
- [ ] Senha do Neon trocada e `DATABASE_URL` atualizada no Render
- [ ] `JWT_SECRET` trocado no Render
- [ ] Variáveis da seção 1.7 no Render: `NODE_ENV`, `URL_PUBLICA`, `JWT_SECRET`, `ADMIN_PASSWORD`, `WHATSAPP_SIMULAR` ausente e `TRUST_PROXY` com o valor medido
- [ ] IP medido no Teste do Render (seção 1.7) antes de publicar
- [ ] Senha do admin trocada pelo sistema
- [ ] Backup do Neon e restauração testados
- [ ] `psql` e `pg_dump` na versão do Neon (ou mais nova) e pasta fora do repositório para os backups e o `caixa-zerado.sql`

### Ensaio
- [x] `fomito_ensaio` criado e caixa zerado ensaiado com o código da `qualidade` (06/12, sem as Etapas 4 e 5)
- [ ] **Ensaio do caixa zerado repetido no `fomito_ensaio` com a versão final** (`e211364` ou o commit candidato; 3.7, passo novo)
- [ ] `fomito_ensaio` recriado com cópia fresca do Neon (≤ 48 h), com o WhatsApp neutralizado
- [ ] Verificações 1 a 14 conforme o esperado, com números anotados
- [ ] Cenários V1, V2, V3 e V4 feitos e registrados
- [ ] Cardápio em 6 categorias aplicado pelo passo a passo na cópia, com a conferência
- [ ] Caixa zerado repetido com a versão final na cópia fresca do Neon (fechamento pelo sistema, a seco, valendo, primeiro dia simulado, volta)
- [ ] Tempo de subida, do bloco e de restauração anotados

### Dia da publicação
- [ ] Loja fechada, caixas e dia fechados, sem pedido nem comanda em aberto
- [ ] Fotografia "antes" no Neon
- [ ] Backup duplo da publicação (ponto do Neon + `pg_dump`) confirmado
- [ ] `main` igual à do congelamento; commit candidato = o do ensaio
- [ ] GO do dono
- [ ] Merge feito pelo dono, com o Claude; commit anotado
- [ ] Deploy "Live" e log sem erro (inclusive permissões e formas)
- [ ] Ajuda e suporte mostra o commit novo
- [ ] Fotografia "depois" igual à "antes"
- [ ] WhatsApp conectado
- [ ] Cardápio em 6 categorias aplicado pelo painel, com a ordem dos itens e a conferência
- [ ] Bebidas com "Vai para a cozinha" desmarcado; serviço da mesa desligado
- [ ] Equipe avisada e todas as telas recarregadas; celulares com avisos ativados
- [ ] Teste com a equipe: canais, Frente de caixa, pagamentos, permissões, impressora, WhatsApp, celulares e rede, fechamento
- [ ] Caixas fechados sem diferença
- [ ] Decisão do dono: aceita ou voltar

### Caixa zerado (mesma noite)
- [ ] Z0 · GO do dono para iniciar
- [ ] Z1 e Z2 · telas fechadas; pelo sistema: pedidos concluídos ou cancelados, comandas fechadas, todas as sessões e o dia fechados ("Nada aberto" = 0 nas quatro)
- [ ] Z3 · fotografia antes no Neon e `caixa-zerado.sql` preenchido fora do repositório
- [ ] Z4 · backup duplo (ponto do Neon + `pg_dump` conferido)
- [ ] Z5 · rodada a seco sem erro; sequências no último número depois do `ROLLBACK`
- [ ] Z6 · GO final explícito do dono e bloco com `COMMIT` rodado pelo Claude
- [ ] Z7 · Restart do serviço e log sem erro
- [ ] Z8 · fotografia depois e telas conforme o esperado; WhatsApp conectado
- [ ] Z9 · primeiro dia real: troco contado, dia com `contabilidade = 'nova'`, pedido #1001
- [ ] Z10 · registro no relatório; data marcada para apagar os backups (30 dias)

### Depois
- [ ] Monitoramento das primeiras horas e do primeiro fechamento real
- [ ] Rotina dos 7 primeiros dias
- [ ] Registro no `RELATORIO-MUDANCAS.md`
- [ ] `fomito_ensaio`, `fomito_ensaio_volta` e `.dump` do ensaio apagados (com autorização)
- [ ] Backups do período de teste apagados depois de 30 dias (com autorização)
- [ ] Fim do congelamento combinado com o Miguel

---

## 7. Itens "a confirmar" (resumo)

1. Comportamento do Render quando a nova versão não passa no health check (mantém a anterior?) e se o rollback desliga o autoDeploy.
2. Plano atual do Render e se o serviço é gerido pelo Blueprint (`render.yaml`) ou pelo painel.
3. Plano do Neon: janela de restauração, branch de segurança, limite de computação; versão do PostgreSQL do Neon (o `ROLLBACK` desfazendo o `ALTER SEQUENCE … RESTART` foi provado no 18.7 local; conferir no Z5); URL direta × pooler para o bloco do caixa zerado (recomendado: direta).
4. Se os marcos `migracao_fase2` e `caixas_restaurante` já existem no Neon (consulta no ensaio; o bloco do caixa zerado para sem eles).
5. Serviço "Teste" do Render (`prontito.onrender.com`): branch, banco e se o Miguel quer `ESTOQUE=1` lá.
6. Acesso de escrita da conta do dono em `HenriqueSant2704/Fomito`, concedido pelo Henrique/Miguel, e o caminho do PR.
7. ~~Desenho final no banco~~ **Resolvido em 07/12** (seção 2.3, conferido no código de `e211364`): CHECK de origem com `taxa`, marco `permissoes_v2_perfis_prontos`, índices `pedidos_envio`, `convenio_pagamentos_chave` e `caixa_movimentos_a_receber`, ordem do `schema.sql`. Continua a confirmar só o **tempo** da troca do CHECK de origem e dos índices novos no tamanho do Neon (medir no ensaio, 3.4 item 1).
8. Como a versão anterior mostra vendas da Frente de caixa, formas novas e lançamentos de taxa (cenário V2).
9. Horário de funcionamento da loja e janela fora do pico (deploy + teste + caixa zerado: cerca de 4 h).
10. Quem atende o suporte no primeiro dia.
11. Forma de simular a virada da meia-noite no ensaio sem mexer no relógio da máquina.
12. **Fotografia no Neon:** o `fotografia.cjs` só aceita Postgres local; no dia, usar as consultas da 3.3 do roteiro pelo `psql "$NEON_URL"` ou uma variante autorizada do script (URL só numa variável da sessão, transação `READ ONLY`). O `caixa-zerado.sql` do Neon é montado e conferido à parte, fora do repositório.
13. Comportamento do editor SQL web do Neon com `BEGIN … COMMIT` em várias instruções (por isso o bloco roda pelo `psql`).
14. Como marcar a loja fechada no cardápio do cliente durante o Z1.
15. Sugestões do ensaio local não aplicadas ao roteiro (marcadores de texto sem preencher, `destino_outros` apontando para o histórico, texto do Z5): decisão do Lucas antes do ensaio final.
16. Se os 35 `estoque_itens` existem no Neon ou só na cópia local (o bloco os mantém; com movimento de estoque ou compra, ele para).
17. Lançamentos manuais com o código `vale` no Neon, que passa a se chamar "Vale-refeição" (risco da Etapa 5).
18. `wa_auth` com linhas no Neon antes e depois do caixa zerado (no ensaio local estava vazia).
19. Mensagem automática a clientes sumidos: ligada ou desligada no Neon (D12).
20. **Respostas do dono às perguntas de `PENDENCIAS-DO-DONO.md`** (D16 e D23). Sem resposta, o sistema sai como está hoje, descrito em cada item.
21. ~~Frase "origem nova, a confirmar" do roteiro~~ (corrigida em 07/12: a origem é `taxa`).
22. Quantos proxies o Render põe na frente do Fomito (e se haverá Cloudflare com domínio próprio): o valor de `TRUST_PROXY` sai da medição da seção 1.7, no Teste do Render.

## CI (testes automáticos no GitHub), 07/12

Arquivo `.github/workflows/testes.yml`: a cada envio para `main`, `qualidade` ou `sistema-real`, e em todo pedido de merge, o GitHub Actions sobe um PostgreSQL 18 descartável e roda a suíte inteira (`npm test`). Só valores de teste no arquivo; nenhuma credencial real.

Para valer como trava: em GitHub › Settings › Branches, proteger a `main` com "Require status checks to pass" marcando o check **Testes** (quem é administrador do repositório faz isso; combinar com o Henrique e o Miguel). Custo: minutos gratuitos do GitHub Actions (cerca de 5 min por rodada).

A primeira rodada no GitHub é a prova de que o arquivo funciona (não dá para rodar o Actions aqui).
