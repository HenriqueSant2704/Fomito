# Fomito · Pacote de publicação (para o Miguel)

> **Nome da branch (07/12, decisão do Lucas):** a branch `qualidade` passou a se chamar **`lucas`**, nos dois repositórios. Onde este documento fala da branch `qualidade`, leia `lucas`. A pasta `docs/qualidade/` continua com o mesmo nome.

| | |
|---|---|
| Para | **Miguel** (Render e Neon), trabalhando com o agente Claude dele |
| Versão | Branch `lucas`, antiga `qualidade` (`e797d8a` e o commit deste pacote), em `HenriqueSant2704/Fomito`, por PR para a `main` |
| Quem decide | **Lucas (dono)**: dá o GO de cada passo de produção, no momento. O Miguel executa |
| Plano completo | `PLANO-DE-PUBLICACAO.md` (os números de seção entre parênteses apontam para ele) e `ROTEIRO-CAIXA-ZERADO.md` |

## Resumo

1. O Miguel publica a `lucas` na produção por um PR para a `main`, **de manhã, antes de a loja abrir**, no dia combinado com o Lucas.
2. Antes do dia, o Miguel faz a conferência só de leitura no Neon, prepara e testa o backup, confere as variáveis do Render, monta o servidor Teste com banco separado e deixa o CI verde no PR.
3. No dia: backup, merge com o CI verde, leitura do log, conferências e teste com a equipe.
4. Com o aceite do Lucas, o agente Claude do Miguel roda o caixa zerado no Neon e **para antes do bloco valendo** até o "pode seguir" do Lucas.
5. Diante de qualquer dúvida em produção, parar e chamar o Lucas. Só ele decide voltar a versão ou restaurar o banco.

## Checklist

**Antes do dia**
- [ ] PR `lucas` → `main` aberto e link enviado ao Lucas (1.1)
- [ ] Serviço, branch e commit da produção confirmados no Render (1.2)
- [ ] Conferência só de leitura no Neon enviada ao Lucas (1.3)
- [ ] Backup testado: branch de segurança, `pg_dump` conferido e janela de restauração anotada (1.4)
- [ ] Variáveis do Render conferidas (1.5)
- [ ] Servidor Teste com banco separado e IP medido, ou Teste dispensado pelo Lucas (1.6)
- [ ] CI verde no PR (1.7)
- [ ] `main` congelada: nada entra nela até o fim do caixa zerado
- [ ] Data e hora combinadas com o Lucas; equipe avisada

**No dia** (seção 2)
- [ ] Loja, caixas e dia fechados · fotografia antes · backup
- [ ] GO do Lucas · merge · log sem erro · conferências
- [ ] Teste com a equipe · aceite do Lucas
- [ ] Caixa zerado (seção 3) · liberação

**Depois** (seção 5)
- [ ] Primeira configuração · primeiros dias · repositório privado · `main` protegida pelo CI

## Regras do começo ao fim

- **Nenhuma senha, chave ou endereço de banco** em conversa, documento, commit ou tela compartilhada. Este pacote usa marcadores, como `<URL_NEON_DIRETA>`.
- **Não rodar `npm test` com o Neon no `.env`** até este PR ser juntado. A `main` (`30fbea2`) ainda tem um teste que, com `DATABASE_URL_TESTE` definido e o `DATABASE_URL` apontando para o Neon, **apaga o caixa e os pedidos da produção**. A correção está na `qualidade` (`5b165f8`, `RELATORIO-MUDANCAS.md`, "Trava dos testes"). Os testes rodam no CI.
- **A `main` fica congelada** até o fim do caixa zerado: só este PR entra nela.
- **Cada passo de produção** (merge, deploy, mudança de variável, backup, restauração, caixa zerado) acontece só com o GO do Lucas no momento.
- Os comandos são de `bash` (Linux, macOS ou Git Bash no Windows), com `psql` e `pg_dump` na mesma versão do PostgreSQL do Neon ou mais nova.

---

## 1. Antes do dia

### 1.1 Acesso e PR

1. Abrir o PR `lucas` → `main` em `HenriqueSant2704/Fomito`, com o título "Publicação da versão do Lucas".
2. Enviar o link do PR ao Lucas. Ele confere o commit do topo e acompanha o CI.
3. Não juntar o PR antes do dia.

### 1.2 Serviço e commit da produção

No Render, no serviço de **produção**:
- **Settings** › Branch e Auto-Deploy: anotar o branch publicado e se o Auto-Deploy está ligado;
- **Events**: anotar o commit do último deploy (`d29f3b4`, `30fbea2` ou outro).

Enviar ao Lucas o serviço, o branch, o Auto-Deploy, o commit e **qual banco o serviço Teste usa** (o mesmo Neon da produção ou outro). Sem o commit confirmado, não seguir: o que esperar no log e o caminho de volta dependem dele.

### 1.3 Conferência só de leitura no Neon (1.8)

Só consultas, dentro de `BEGIN READ ONLY … ROLLBACK`. Rodar pelo `psql "$NEON_URL" -X` ou pelo SQL Editor do Neon e enviar o resultado ao Lucas, sem nomes nem celulares.

**Bloco 1** (vale em qualquer versão):

```sql
BEGIN READ ONLY;
-- 0. Diagnóstico. Neon na d29f3b4: as três vêm false. Neon com a 30fbea2: as três vêm true
SELECT to_regclass('public.perfis') IS NOT NULL           AS tem_perfis,
       to_regclass('public.formas_pagamento') IS NOT NULL AS tem_formas,
       EXISTS (SELECT 1 FROM information_schema.columns
                WHERE table_schema = current_schema() AND table_name = 'clientes' AND column_name = 'conta_desde') AS tem_conta_desde;
-- 1. Marcos
SELECT nome, em FROM caixa_marcos ORDER BY em;
-- 5. CHECK de origem (com a 30fbea2: tem_taxa = true)
SELECT pg_get_constraintdef(oid) LIKE '%''taxa''%' AS tem_taxa FROM pg_constraint WHERE conname = 'caixa_movimentos_origem_check';
-- 7. Constraints de usuarios sem duplicata (esperado: nenhuma linha)
SELECT pg_get_constraintdef(oid) AS definicao, count(*) AS vezes
  FROM pg_constraint WHERE conrelid = 'usuarios'::regclass GROUP BY 1 HAVING count(*) > 1;
-- 8. Dia e caixas abertos
SELECT id, aberto_em, dados->>'contabilidade' AS contabilidade FROM caixas WHERE aberto;
SELECT count(*) AS caixas_abertos FROM caixa_sessoes WHERE aberta;
-- Versão do PostgreSQL (para o pg_dump e o psql)
SELECT current_setting('server_version') AS postgres;
ROLLBACK;
```

**Bloco 2** (só se o diagnóstico mostrar `tem_perfis` e `tem_formas` = true):

```sql
BEGIN READ ONLY;
-- 2. Perfis. Esperado: Atendente (sistema = 'atendente'), Gerente e Caixa
SELECT id, nome, sistema, cardinality(permissoes) AS permissoes, teto_ajuste FROM perfis ORDER BY id;
-- 3. Formas. Esperado: 7, com vale e app desligadas, taxa 0 e prazo 0
SELECT codigo, ativa, taxa_bp, taxa_fixa, prazo_dias FROM formas_pagamento ORDER BY ordem, id;
-- 4. Atendentes sem perfil_id. Esperado: nenhuma linha
SELECT id FROM usuarios WHERE perfil = 'atendente' AND perfil_id IS NULL;
-- 6. conta_desde preenchida. Esperado: clientes = com_conta_desde
SELECT count(*) AS clientes, count(conta_desde) AS com_conta_desde FROM clientes;
ROLLBACK;
```

**Como ler.**
- **Neon na `d29f3b4`**: diagnóstico `false`; marcos só `migracao_fase2` e `caixas_restaurante`. Caminho original do plano.
- **Neon com a `30fbea2`**: diagnóstico `true`; marcos com `permissoes_v1`, `permissoes_v2_perfis_prontos` e `formas_b1`. Conferir o bloco 2.
- **Meio a meio** (tabelas sem os marcos, ou só parte dos marcos): uma subida falhou num preparo. Parar e avisar o Lucas.
- **Se aparecer `permissoes_v3_perfil_cozinha`**: um servidor com a `lucas` já subiu sobre o banco de produção (provavelmente o Teste). Parar e avisar o Lucas.
- **Dia aberto**: anotar. Ele precisa estar fechado no dia (seção 2, H-90).

### 1.4 Backup do Neon

Testar antes do dia, para saber que funciona e quanto tempo leva.

1. **Branch de segurança.** Neon › projeto › **Branches** › **Create branch**: origem no branch de produção, ponto atual ("head"), nome `teste-backup-<AAAAMMDD>`. Conferir que ele aparece na lista com a hora de criação. **Não ligar servidor nenhum nele**: ele tem a sessão do WhatsApp da loja (`wa_auth`) e reconectaria o WhatsApp de produção. Apagar o branch de teste depois.
2. **Janela de restauração (PITR).** Anotar a janela de histórico do plano do Neon (Settings do projeto) e **como restaurar** o branch de produção a partir de um ponto no tempo ou de um branch de segurança. Enviar ao Lucas. O caminho exato fica **a confirmar** no painel (D7).
3. **Cópia com `pg_dump`**, guardada **fora do repositório** (tem dados pessoais de clientes):

   ```sh
   pg_dump "$NEON_URL" --format=custom --no-owner --no-privileges \
     --file="<PASTA_FORA_DO_REPO>/neon-teste-<AAAAMMDD-HHMM>.dump"
   pg_restore --list "<PASTA_FORA_DO_REPO>/neon-teste-<AAAAMMDD-HHMM>.dump" | grep -c "TABLE DATA"
   ```

   Esperado: **26** (uma por tabela) com a versão atual de produção; 24 se ela ainda estiver na `d29f3b4` (sem `perfis` e `formas_pagamento`). Erro de versão do `pg_dump`: instalar a versão do Neon ou mais nova.

Os backups do período de teste ficam guardados **30 dias** e depois são apagados, com autorização do Lucas.

### 1.5 Variáveis do Render (1.7)

No Environment do serviço de **produção**. Conferir no painel, sem copiar valores para fora dele.

| Variável | Pôr ou conferir | Por quê |
|---|---|---|
| `NODE_ENV` | `production` | Cookie de sessão só em HTTPS e avisos de produção no log |
| `URL_PUBLICA` | `https://<URL_PRODUCAO>`, o endereço público completo, com `https://` | Links do WhatsApp e trava de CSRF. Sem ela, o log mostra "⚠ URL_PUBLICA não definida" |
| `TRUST_PROXY` | **Vazio até medir** (vale 1). Depois, o valor medido no Teste (1.6) | Desse valor sai o IP dos limites de login e de códigos no WhatsApp |
| `JWT_SECRET` | Existente, com 16 ou mais caracteres. Trocar só com o GO do Lucas, de preferência no D-1, com a versão atual no ar | Trocar desconecta todo mundo |
| `DATABASE_URL` | Neon de produção (pode ser a conexão com pooler) | — |
| `TZ` | `America/Sao_Paulo` | Dia da loja e horários |
| `ADMIN_USER`, `ADMIN_NAME`, `ADMIN_PASSWORD` | Como estão | Só criam o primeiro administrador; não mudam a senha do admin que já existe |

**Não pode existir em produção:**
- `WHATSAPP_SIMULAR` (apagar a variável; `0` não basta). Com `1`, nenhuma mensagem chega ao cliente;
- `ESTOQUE=1` (o estoque fica desligado até a segunda versão);
- `DATABASE_URL_TESTE`, nem a URL do Neon em qualquer `.env` usado para rodar testes.

Se o serviço for gerido pelo Blueprint (`render.yaml`), acrescentar `URL_PUBLICA` e `TRUST_PROXY` com `sync: false`. O `render.yaml` está com `plan: free`: o serviço gratuito **dorme** sem acesso e, a cada vez que acorda, reconecta o WhatsApp e roda as preparações do banco. Fica registrado como risco para o Lucas (`PENDENCIAS-DO-DONO.md`, item 33).

### 1.6 Servidor Teste para os celulares

Serve para conferir os celulares (avisos, app instalável, Service Worker: precisa de HTTPS) e para medir o IP do `TRUST_PROXY`.

- **Só com banco separado do da produção.** Antes de mudar o branch do Teste, conferir o `DATABASE_URL` dele no painel. Se for o mesmo banco da produção, **não apontar para a `lucas` nem para a `sistema-real`**: a subida mudaria o Neon de produção sem backup e sem o plano. **Sem banco separado, não fazer** e avisar o Lucas.
- **Banco separado recomendado:** um banco **vazio** novo no Neon (por exemplo `fomito_homologacao`). O Fomito cria as tabelas e o administrador na primeira subida. Não usar uma cópia da produção. Se não houver outro jeito, a cópia exige `DELETE FROM wa_auth;` **na cópia**, antes de ligar o Teste.
- **Variáveis do Teste:** `DATABASE_URL` do banco separado, `WHATSAPP_SIMULAR=1`, `JWT_SECRET` diferente do de produção, `URL_PUBLICA` com o endereço do Teste, `TRUST_PROXY` vazio.
- **Branch:** `sistema-real` (o Rafael a mantém igual à `lucas`; o Miguel também pode subir nela).
- **Medição do IP:** seguir os passos 1 a 6 da seção 1.7 do plano (cliente de teste, 4G × Wi-Fi, `X-Forwarded-For` inventado e escrita pelo navegador sem 403). O valor que passar vai para o `TRUST_PROXY` de produção antes de a loja abrir para os clientes.

### 1.7 CI verde no PR

O arquivo `.github/workflows/testes.yml` roda a suíte inteira (**975 testes**) num PostgreSQL descartável, em PR para a `main`, em envio na `main` e à mão (Actions › Testes › Run workflow). Leva cerca de 5 minutos.

1. Conferir que o Actions está ligado no repositório (Settings › Actions).
2. No PR, esperar o check **Testes** verde.
3. **Vermelho ou ausente:** não juntar. Enviar ao Lucas o link da rodada.

---

## 2. No dia, na ordem

H é a hora do merge. Começar pelo menos **4 horas antes de a loja abrir**. As consultas do dia rodam pelo `psql "$NEON_URL" -X`, com a conexão **direta** do Neon (seção 3.1).

| Hora | Passo | Quem | Parar se |
|---|---|---|---|
| H-90 | Loja fechada. **Caixas e dia fechados** desde a noite anterior; nenhum pedido em andamento nem comanda aberta. Conferir com a consulta "Nada aberto" (abaixo) | Lucas confere · Miguel roda | Algo aberto: fechar pelo sistema antes |
| H-75 | **Fotografia antes**: as consultas da seção 3.3 do plano, só leitura (abaixo) | Miguel (ou o agente) | Diferença de saldo já existente |
| H-60 | **Backup**: branch `antes-publicacao-<AAAAMMDD-HHMM>` no Neon e `pg_dump` conferido com `pg_restore --list` (1.4). Anotar a hora exata | Miguel | Backup não confirmado |
| H-45 | Conferir: CI verde no PR; o topo do PR é o commit combinado com o Lucas; a `main` igual à do congelamento | Miguel | Qualquer diferença |
| H-30 | Avisar a equipe: sistema fora por cerca de 15 minutos; **fechar todas as telas** (painel, garçom, motoboy) | Lucas | — |
| H-15 | **GO do Lucas para o merge** | Lucas | Sem GO |
| **H** | Juntar o PR com **"Create a merge commit"** (não usar squash nem rebase). Anotar o commit do merge. Se o Auto-Deploy da produção estiver desligado: Render › Manual Deploy › Deploy latest commit | Miguel | — |
| H a H+10 | **Log do Render** (abaixo) | Miguel, enviando ao Lucas | Sinal de parar: seção 4 |
| H+10 | `https://<URL_PRODUCAO>/saude` responde `{"ok":true}`. Com o administrador: menu do usuário › **Ajuda e suporte** mostra o commit do merge | Miguel ou Lucas | Commit errado |
| H+15 | **Conferências logo depois** (abaixo) e fotografia depois, comparada com a de H-75 | Miguel (ou o agente) | Saldo, movimento ou acesso diferente: seção 4 |
| H+20 | Configurações › WhatsApp conectado. Se não, ler o QR Code com o celular da loja | Lucas | Não é motivo para voltar |
| H+25 | Cardápio em 6 categorias, se ainda não estiver aplicado: `ROTEIRO-CARDAPIO-6-CATEGORIAS.md` (o mesmo passo a passo A a E do `RELATORIO-MUDANCAS.md`), **incluindo o passo E** (Bebidas › "Vai para a cozinha" › Desmarcar todos). Sem ele, a Frente de caixa não vende bebida | Lucas | Contagem diferente da esperada |
| H+30 | Todos recarregam as telas (computador: Ctrl+F5; celulares: fechar e abrir) e entram de novo; avisos ativados nos celulares | Equipe | — |
| H+30 a H+2h30 | **Teste com a equipe**: `ROTEIRO-DIA-DE-TESTE.md` (o roteiro fala em "noite"; vale a manhã). No fim, a seção 4 do roteiro: tudo fechado e as configurações como o Lucas quer para o primeiro dia | Lucas conduz | Seção 5 do roteiro |
| H+2h45 | **Decisão do Lucas:** publicação aceita ou voltar (seção 4). **Sem aceite, não zerar** | Lucas | — |
| H+2h50 | **Caixa zerado** (seção 3) | Miguel e o agente, com os GOs do Lucas | Ver seção 3 |
| Depois do Z8 | **Liberação** (abaixo) | Lucas | — |

**Nada aberto** (H-90; as quatro colunas devem dar 0):

```sql
BEGIN READ ONLY;
SELECT (SELECT count(*) FROM caixas WHERE aberto) AS dias_abertos,
       (SELECT count(*) FROM caixa_sessoes WHERE aberta) AS caixas_abertos,
       (SELECT count(*) FROM comandas WHERE aberta) AS comandas_abertas,
       (SELECT count(*) FROM pedidos WHERE status NOT IN ('concluido','cancelado')) AS pedidos_em_andamento;
ROLLBACK;
```

**Fotografia antes e depois do deploy** (H-75 e H+15). Gera o arquivo a partir do plano, numa transação só de leitura:

```sh
{ echo 'BEGIN READ ONLY;'
  git show origin/lucas:docs/qualidade/PLANO-DE-PUBLICACAO.md \
    | awk '/^### 3\.3 Fotografia/{s=1} s && /^```sql/{p=1; next} p && /^```/{exit} p'
  echo 'ROLLBACK;'; } > "<PASTA_FORA_DO_REPO>/foto-deploy.sql"
psql "$NEON_URL" -X -v ON_ERROR_STOP=1 -P pager=off -f "<PASTA_FORA_DO_REPO>/foto-deploy.sql" > "<PASTA_FORA_DO_REPO>/deploy-antes.txt" 2>&1
```

Depois do deploy, o mesmo comando gravando em `deploy-depois.txt`, e `diff` entre os dois. **Esperado: tudo igual**, menos:
- o tamanho das tabelas (primeira consulta);
- os marcos: entra `permissoes_v3_perfil_cozinha`. Vindo da `d29f3b4`, também `permissoes_v1`, `permissoes_v2_perfis_prontos` e `formas_b1`;
- a versão do cardápio: sobe 1 só vindo da `d29f3b4`.

Qualquer outra diferença em caixas, saldos, movimentos, pedidos ou equipe: parar e mostrar ao Lucas.

**Log do Render** (3.4, item 1). Render › serviço de produção › Logs, do início do deploy até "Live".

| O que deve aparecer | Sinal de parar |
|---|---|
| Build OK, `Fomito rodando:` e o deploy "Live" | `Não consegui iniciar` (seção 4, caso 1) |
| **Vindo da `30fbea2`:** nada sobre perfis nem formas | `a migração … falhou` (caso 2) |
| **Vindo da `d29f3b4`:** uma vez `✓ Perfil "Atendente" criado com N permissões (o acesso de hoje)` e `✓ Formas de pagamento cadastradas (N); o cardápio e os caixas continuam iguais` | `Permissões da equipe: a preparação falhou` (caso 2) |
| O perfil Cozinha **não escreve linha no log**: confere-se pelo marco (abaixo) | `Formas de pagamento: a carga falhou` (caso 2) |
| Na primeira subida, a configuração da loja é regravada uma vez para tirar a chave antiga do WhatsApp (`whatsapp.apiKey`), sem log e sem mudar a versão da loja (ajustes finais de 07/12) | |
| Sem `⚠ WHATSAPP_SIMULAR` e sem `⚠ URL_PUBLICA` | `Erro não tratado` ou `Banco indisponível` repetidos |
| — | `⚠ Caixa(s) … fora do cadastro` ou `⚠ "Recebe" de N caixa(s) refeito`: não abrir o caixa; mostrar ao Lucas |

**Conferências logo depois** (H+15, só leitura):

```sql
BEGIN READ ONLY;
-- Marcos. Esperado: 6 (migracao_fase2, caixas_restaurante, permissoes_v1,
-- permissoes_v2_perfis_prontos, formas_b1 e permissoes_v3_perfil_cozinha)
SELECT nome, em FROM caixa_marcos ORDER BY em;
-- Índices da versão final. Esperado: 10
SELECT count(*) AS indices FROM pg_indexes WHERE indexname IN ('caixa_mov_comanda','pedidos_convenio_turno',
  'comandas_convenio_turno','pedidos_frente_chave','pedidos_envio','convenio_pagamentos_chave',
  'caixa_movimentos_a_receber','pedidos_recebido_junto','comandas_recebido_junto','comandas_aberta_em');
-- Perfis. Esperado: Atendente, Gerente e Caixa com ve_valores = true; Cozinha com ve_valores = false e 0 pessoas
SELECT p.nome, p.sistema, ('pedidos.valores' = ANY (p.permissoes)) AS ve_valores,
       (SELECT count(*) FROM usuarios u WHERE u.perfil_id = p.id) AS pessoas FROM perfis p ORDER BY p.id;
-- Formas. Esperado: 7, com as mesmas ativas de antes
SELECT count(*) AS formas, count(*) FILTER (WHERE ativa) AS ativas FROM formas_pagamento;
ROLLBACK;
```

**Liberação.** Depois do Z8 (seção 3), o Lucas libera a loja:
- abrir o primeiro dia real contando o troco de verdade, com o motivo "Início da operação";
- conferir que o dia nasceu com `contabilidade = 'nova'` e que o primeiro pedido é o **#1001**;
- o dia da loja vira no meio do período em que ela fica fechada (sem horário cadastrado, às 05:00). Abrir o primeiro dia **depois** dessa virada, para ele nascer com a data certa.

---

## 3. Caixa zerado com o agente Claude

O caixa zerado apaga o movimento do período de teste (pedidos, comandas, turnos, sessões, lançamentos, repasses, avaliações, pagamentos de convênio) e mantém os cadastros: cardápio, configurações, equipe, mesas, caixas (com saldo zero), categorias, clientes, perfis, formas e marcos. A numeração recomeça em **#1001** (pedido) e **#2001** (comanda). É **irreversível** sem o backup.

### 3.1 Antes de abrir o agente (Miguel)

1. Pegar no Neon a conexão **direta**: Neon › Connect › desligar "Connection pooling". O endereço **não** pode ter `-pooler`.
2. Num terminal `bash`, guardar a conexão numa variável, sem que ela apareça na tela, e abrir o Claude Code **nesse mesmo terminal**, na pasta do repositório:

   ```sh
   read -rs NEON_URL && export NEON_URL    # colar <URL_NEON_DIRETA> e Enter; nada aparece
   export PGCLIENTENCODING=UTF8
   cd <PASTA_DO_REPOSITORIO> && claude
   ```

3. Não pôr a conexão no `.env` nem em arquivo nenhum.
4. Antes de começar o Z3, a equipe já fechou tudo **pelo sistema** (Z1 e Z2): pedidos do teste concluídos ou cancelados, comandas fechadas, todas as sessões de caixa (gaveta e bolsas) e o dia fechados. O Lucas já acertou pelo sistema o que fica (3.4).
5. Ter o **GO do Lucas para iniciar o caixa zerado** (Z0).

### 3.2 Instruções para colar no agente

````text
Você vai conduzir comigo (Miguel) o "caixa zerado" do Fomito no banco de PRODUÇÃO (Neon). Siga estas instruções,
a seção 3 de docs/qualidade/PACOTE-PUBLICACAO.md e as seções 3.2 a 3.7 de docs/qualidade/ROTEIRO-CAIXA-ZERADO.md,
na versão da origin/main. Leia os dois antes de começar. A conexão direta do Neon está na variável NEON_URL.

Os comandos abaixo estão recuados só para leitura: rode-os sem o recuo. O fim de cada heredoc ("SQL") fica no
começo da linha.

REGRAS
1. Só uma escrita no Neon: o bloco valendo (passo 6), depois do "pode seguir" do Lucas. O resto é leitura
   (BEGIN READ ONLY ... ROLLBACK) ou a rodada a seco (termina em ROLLBACK). Nenhum UPDATE, DELETE, INSERT, ALTER ou
   CREATE fora do bloco. Não rodar npm test, npm start, node src/... nem os scripts de docs/qualidade/ensaio/
   (eles só aceitam o banco local e recusam o Neon; aqui tudo é pelo psql). Não mudar arquivos do repositório
   (só git fetch e git show), o .env nem o Render.
2. Mostrar cada número: depois de cada passo, uma tabela "obtido x esperado" e a sua leitura (seguir ou parar).
   Não passar ao próximo passo sem o "ok" do Miguel.
3. ANTES DO PASSO 6, PARAR e perguntar: "O Lucas deu o pode seguir para o bloco valendo? Informe a data e a hora
   do GO (horário de Brasília, escritas à mão) e o nome de quem autorizou." Sem essa resposta escrita, não rodar.
   Não gerar a data pelo terminal (o date pode devolver o horário UTC).
4. Nunca mostrar a senha nem a URL: não usar echo $NEON_URL, env, printenv, set -x nem \conninfo; usar sempre
   psql "$NEON_URL" -X. Se um erro de conexão mostrar endereço ou usuário, resumir sem copiar.
5. Usar a conexão DIRETA do Neon (sem -pooler). Se NEON_URL tiver "-pooler", parar.
6. Resultado diferente do esperado, erro ou dúvida: parar, mostrar e esperar. Não repetir por conta própria e não
   "corrigir" dados.
7. Arquivos só em $PASTA, fora do repositório. Os .dump têm dados pessoais: não abrir, não copiar, não apagar.

PASSO 0 · Preparação (só leitura)
  set -o pipefail
  export PASTA="$HOME/fomito-caixa-zerado-<AAAAMMDD>" && mkdir -p "$PASTA" && chmod 700 "$PASTA"
  export PGCLIENTENCODING=UTF8
  test -n "$NEON_URL" && echo "NEON_URL definida" || echo "PARE: NEON_URL ausente"
  case "$NEON_URL" in *-pooler*) echo "PARE: conexão com pooler";; *) echo "Conexão direta";; esac
  psql --version; pg_dump --version
  psql "$NEON_URL" -X -At -c "select current_database() || ' | ' || current_setting('server_version')"
  git fetch origin
  git show origin/main:docs/qualidade/ROTEIRO-CAIXA-ZERADO.md > "$PASTA/roteiro.md"
  awk '/^### 3\.3 Fotografia antes/{s=1} s && /^```sql/{p=1; next} p && /^```/{exit} p' "$PASTA/roteiro.md" > "$PASTA/foto.sql"
  awk '/^### 3\.4/{s=1} s && /^```sql/{p=1; next} p && /^```/{exit} p' "$PASTA/roteiro.md" > "$PASTA/modelo.sql"
  sha256sum "$PASTA/foto.sql" "$PASTA/modelo.sql"      # no macOS: shasum -a 256
Esperado: "NEON_URL definida"; "Conexão direta"; psql e pg_dump com versão >= a do servidor; o nome do banco
(anote: é o BANCO_ALVO); hashes exatamente:
  89335c3cfc758f394039bcda3c57433812d0e3d6295b531136c04857a997de2a  foto.sql
  0194ee7c576867368ec8ec32a9af375a06f02d7e9c4ab3b2d972b5a39c146043  modelo.sql
Parar se: qualquer "PARE"; versão do cliente menor que a do servidor; hash diferente (o roteiro mudou depois do ensaio).

PASSO 1 · Z2 e Z3 · Fotografia antes e conferências (só leitura)
  psql "$NEON_URL" -X -v ON_ERROR_STOP=1 -P pager=off -f "$PASTA/foto.sql" 2>&1 | tee "$PASTA/1-foto-antes.txt"
  psql "$NEON_URL" -X -v ON_ERROR_STOP=1 -P pager=off 2>&1 <<'SQL' | tee "$PASTA/1-extra-antes.txt"
  BEGIN READ ONLY;
  SELECT perfil, count(*) AS pessoas FROM usuarios GROUP BY perfil ORDER BY perfil;
  SELECT count(*) FILTER (WHERE (convenio->>'ativo')::boolean) AS convenios_ativos FROM clientes;
  SELECT 'pedidos_num' AS seq, last_value, is_called FROM pedidos_num
   UNION ALL SELECT 'comandas_num', last_value, is_called FROM comandas_num;
  ROLLBACK;
SQL
Esperado:
- "Nada aberto": dias_abertos, caixas_abertos, comandas_abertas e pedidos_em_andamento = 0.
- Conferência saldo x movimentos: nenhuma linha.
- Marcos: migracao_fase2, caixas_restaurante, permissoes_v1, permissoes_v2_perfis_prontos,
  permissoes_v3_perfil_cozinha, formas_b1.
- Tabelas: exatamente as 26 da lista do passo 3 do bloco (modelo.sql). n_wa_auth > 0.
- Mostrar ao Miguel, para ele confirmar com o Lucas que é o que fica para o primeiro dia: taxa e prazo das formas,
  serviço da mesa (desligado), modo da taxa, perfis e pessoas por perfil, convênios ativos (os de teste desligados),
  convênio devendo e crédito a favor (se maior que zero, o Lucas confirma que não é dívida real).
Parar se: algo aberto; diferença de saldo; marco faltando; tabela fora da lista; n_wa_auth = 0; o Lucas quer
mudar algo (muda-se PELO SISTEMA, e depois este passo é refeito do começo).

PASSO 2 · Z4 · Backup
O Miguel cria no Neon o branch "antes-caixa-zerado-<AAAAMMDD-HHMM>" e confirma aqui. Depois:
  pg_dump "$NEON_URL" --format=custom --no-owner --no-privileges --file="$PASTA/neon-antes-caixa-zerado-<AAAAMMDD-HHMM>.dump"
  pg_restore --list "$PASTA/neon-antes-caixa-zerado-<AAAAMMDD-HHMM>.dump" | grep -c "TABLE DATA"
Esperado: o Miguel confirmou o branch; o pg_dump sem erro; a contagem = 26.
Parar se: branch não confirmado, erro no pg_dump ou contagem diferente de 26.

PASSO 3 · Montar os arquivos do bloco (nada roda no Neon)
Preencher com os números do passo 1 (n_pedidos, n_comandas, n_turnos, n_movimentos, n_clientes) e o banco do passo 0:
  BANCO=<nome do banco>; N_PEDIDOS=<n_pedidos>; N_COMANDAS=<n_comandas>; N_TURNOS=<n_turnos>
  N_MOVIMENTOS=<n_movimentos>; N_CLIENTES=<n_clientes>
  sed -e "s|<BANCO_ALVO>|$BANCO|g" -e "s|<N_PEDIDOS>|$N_PEDIDOS|g" -e "s|<N_COMANDAS>|$N_COMANDAS|g" \
      -e "s|<N_TURNOS>|$N_TURNOS|g" -e "s|<N_MOVIMENTOS>|$N_MOVIMENTOS|g" -e "s|<N_CLIENTES>|$N_CLIENTES|g" \
      -e "s|<N_CLIENTES_APAGAR_OU_0>|0|g" "$PASTA/modelo.sql" > "$PASTA/base.sql"
  grep -nE '<[A-Z0-9_]+>' "$PASTA/base.sql" | grep -vE '^[0-9]+:[[:space:]]*--'
  sed -e "s|<DATA_E_HORA_DO_GO>|Rodada a seco, sem GO|g" -e "s|<NOME_DE_QUEM_AUTORIZOU>|Rodada a seco|g" \
      -e 's/^COMMIT;.*$/ROLLBACK;   -- rodada a seco/' "$PASTA/base.sql" > "$PASTA/a-seco.sql"
  grep -nE '<[A-Z0-9_]+>' "$PASTA/a-seco.sql" | grep -vE '^[0-9]+:[[:space:]]*--'
  grep -nE '^(COMMIT|ROLLBACK);' "$PASTA/a-seco.sql"
Esperado: no base.sql, só as 4 linhas dos marcadores de texto (17, 19, 135 e 137); no a-seco.sql, nenhuma;
a última linha "161:ROLLBACK;   -- rodada a seco". Mostrar os 6 valores preenchidos ao lado da fotografia.
(Opção B, clientes mantidos: <N_CLIENTES_APAGAR_OU_0> = 0 e o passo 7 do bloco fica comentado.)

PASSO 4 · Z5 · Rodada a seco no Neon
  time psql "$NEON_URL" -X -v ON_ERROR_STOP=1 -P pager=off -f "$PASTA/a-seco.sql" 2>&1 | tee "$PASTA/4-a-seco.txt"
  psql "$NEON_URL" -X -v ON_ERROR_STOP=1 -P pager=off -f "$PASTA/foto.sql" 2>&1 | tee "$PASTA/4-foto-depois-a-seco.txt"
  diff "$PASTA/1-foto-antes.txt" "$PASTA/4-foto-depois-a-seco.txt" && echo "FOTOGRAFIA IGUAL"
Esperado: nenhum ERROR; a tabela zerar_antes com os números do passo 1; a linha "depois" com pedidos 0,
movimentos 0 e soma_saldos 0; a última saída "ROLLBACK"; tempo de poucos segundos; "FOTOGRAFIA IGUAL"
(ultimo_pedido e ultima_comanda no número de antes: prova de que o ROLLBACK desfez o RESTART). A única diferença
aceitável é n_wa_auth, porque a sessão do WhatsApp grava sozinha. Só a sequência interna caixa_auditoria_id_seq
avança 1; ela não aparece na fotografia.
Parar se: qualquer ERROR; "Sobrou movimento"; a fotografia mudou além de n_wa_auth (em especial ultimo_pedido ou
ultima_comanda: nesse caso, não seguir e chamar o Lucas). "Os números mudaram desde a fotografia aprovada": algo
entrou depois do passo 1 (por exemplo, um cadastro pelo cardápio); refazer do passo 1.

PASSO 5 · PARAR AQUI
Mostrar ao Miguel o resumo dos passos 1 a 4 e fazer a pergunta da regra 3. Esperar a resposta escrita.

PASSO 6 · Z6 · Bloco valendo (só com o "pode seguir" do Lucas)
  GO="<data e hora do GO, horário de Brasília, escrita à mão>"        # ex.: 12/12/2026 08:40
  QUEM="<nome>"                                                       # ex.: Lucas (GO) · executado por Miguel
  sed -e "s|<DATA_E_HORA_DO_GO>|$GO|g" -e "s|<NOME_DE_QUEM_AUTORIZOU>|$QUEM|g" "$PASTA/base.sql" > "$PASTA/caixa-zerado.sql"
  diff "$PASTA/a-seco.sql" "$PASTA/caixa-zerado.sql"
Os textos não podem ter aspas simples, |, & nem \. Esperado no diff: só as linhas 17, 19, 135, 137 (os textos) e
161 (ROLLBACK -> COMMIT). Mostrar o diff ao Miguel e esperar o "ok". Então:
  time psql "$NEON_URL" -X -v ON_ERROR_STOP=1 -P pager=off -f "$PASTA/caixa-zerado.sql" 2>&1 | tee "$PASTA/6-valendo.txt"
Esperado: a mesma saída da rodada a seco, terminando em "COMMIT"; na linha "depois": pedidos 0, movimentos 0,
soma_saldos 0, clientes = N_CLIENTES e wa_auth maior que 0; tempo de 1 a 2 segundos.
Parar se: qualquer ERROR. Nesse caso, nada mudou (a transação foi desfeita): mostrar a mensagem e esperar. Não repetir.
(Os marcadores <DATA_E_HORA_DO_GO> e <NOME_DE_QUEM_AUTORIZOU> são os mesmos que o rodar-bloco.cjs preenche com
--go e --quem no ensaio local.)

PASSO 7 · Z7 · Reinício
O Miguel faz Render > serviço de produção > Restart (sem deploy) e confirma o log sem "migração ... falhou" e sem
"Não consegui iniciar". Esperar a confirmação.

PASSO 8 · Z8 · Fotografia depois e conferência
  psql "$NEON_URL" -X -v ON_ERROR_STOP=1 -P pager=off -f "$PASTA/foto.sql" 2>&1 | tee "$PASTA/8-foto-depois.txt"
  psql "$NEON_URL" -X -v ON_ERROR_STOP=1 -P pager=off 2>&1 <<'SQL' | tee "$PASTA/8-extra-depois.txt"
  BEGIN READ ONLY;
  SELECT perfil, count(*) AS pessoas FROM usuarios GROUP BY perfil ORDER BY perfil;
  SELECT count(*) FILTER (WHERE (convenio->>'ativo')::boolean) AS convenios_ativos FROM clientes;
  SELECT 'pedidos_num' AS seq, last_value, is_called FROM pedidos_num
   UNION ALL SELECT 'comandas_num', last_value, is_called FROM comandas_num;
  SELECT count(*) AS indices FROM pg_indexes WHERE indexname IN ('caixa_mov_comanda','pedidos_convenio_turno',
    'comandas_convenio_turno','pedidos_frente_chave','pedidos_envio','convenio_pagamentos_chave',
    'caixa_movimentos_a_receber','pedidos_recebido_junto','comandas_recebido_junto','comandas_aberta_em');
  SELECT nome, dados->>'go' AS go FROM caixa_marcos WHERE nome = 'caixa_zerado_v1';
  ROLLBACK;
SQL
Montar a tabela antes x depois x esperado (seção 3.6 do roteiro):
- pedidos, comandas, turnos, sessões, movimentos, repasses, avaliações, pagamentos de convênio: 0;
- caixas cadastrados: os de antes menos o "Histórico do caixa antigo", se existia; todos com saldo 0;
  conferência saldo x movimentos sem linhas;
- marcos: os 6 de antes + caixa_zerado_v1 (com o "go" do passo 6);
- usuários, mesas, formas, perfis, clientes, pessoas por perfil e convênios ativos: iguais aos de antes;
- wa_auth: maior que 0 (não foi tocada; o número pode variar, porque a sessão do WhatsApp grava sozinha);
- pedidos_num last_value 1001 e comandas_num 2001, ambos com is_called = false (próximos: #1001 e #2001);
- convênio devendo e crédito a favor: R$ 0,00;
- índices: 10.
Opcional, com o "ok" do Miguel (só prova que repetir é recusado; termina em ROLLBACK):
  psql "$NEON_URL" -X -v ON_ERROR_STOP=1 -P pager=off -f "$PASTA/a-seco.sql" 2>&1 | tee "$PASTA/8-repetir.txt"
  Esperado: ERROR "O caixa já foi zerado (marco caixa_zerado_v1)."

PASSO 9 · Relatório
Entregar ao Miguel: a tabela antes x depois x esperado, os tempos da rodada a seco e do bloco, a hora do GO e a
lista de arquivos em $PASTA. Lembrar: o .dump e o branch do Neon ficam 30 dias e só são apagados com autorização
do Lucas. Não apagar nada.
````

### 3.3 O que esperar

Números do ensaio final de 07/12 (`ensaio/ENSAIO-FINAL-CAIXA-ZERADO-0712.md`), com a versão final numa cópia local:
- **rodada a seco:** 0,31 s; nada muda, só `caixa_auditoria_id_seq` avança 1;
- **bloco valendo:** **0,29 s** (menos de 1 s; no Neon soma a latência da rede);
- **conferência depois:** **43 de 43** pelo script local `conferir-depois.cjs`. No Neon, a conferência é a tabela do passo 8, feita pelo agente;
- **repetir:** recusado com "O caixa já foi zerado (marco caixa_zerado_v1).";
- **primeiro dia:** Frente de caixa **#1001**, comanda **#2001**, "Conferir saldos" sem diferença;
- **recusas** que o bloco faz sozinho, sem mudar nada: dia aberto, banco errado, marcador sem preencher, número diferente da fotografia, tabela fora da lista.

Os números do Neon serão outros: a cópia do ensaio não era a do Neon. Vale a fotografia do passo 1.

### 3.4 O que sobra de propósito (Z8)

O bloco apaga só o movimento. O que o teste com a equipe mexer **fica** e precisa ser acertado **pelo sistema antes do Z3** (e conferido no Z8):
- **formas:** taxa, taxa fixa, prazo e caixas de cada forma;
- **serviço da mesa** (desligado até os celulares atualizados) e **modo da taxa**;
- **perfis**, inclusive o Cozinha, e **pessoas** criadas no teste;
- **caixas e bolsas** criados no teste (ficam com saldo zero);
- **clientes** e **cadastros de convênio** criados no teste (o convênio continua ativo: desligar os de teste);
- **cardápio** ("Vai para a cozinha" de cada produto) e tudo o que mudou em Configurações;
- a auditoria de forma e de configuração, e as tentativas de senha e a última mensagem dos clientes.

---

## 4. Se algo der errado (parar e voltar)

**Quem decide voltar ou restaurar é o Lucas.** O Miguel mostra o que viu (log, mensagem, fotografia) e espera.

| # | Situação | O que fazer |
|---|---|---|
| 0 | Algum "Parar se" antes do merge | **Não publicar.** Remarcar |
| 1 | Build falhou ou `/saude` não responde | A versão anterior deve seguir no ar (**a confirmar** no Render). Reverter o merge na `main` (`git revert -m 1 <commit do merge>`, por PR) para não tentar de novo |
| 2 | Subiu, mas o log mostra "a migração … falhou", "a preparação falhou" ou "a carga falhou" | **Não abrir o caixa.** Enviar o log ao Lucas. Sem correção rápida: caso 4 |
| 3 | Fotografia depois diferente (saldo, movimento, acesso), antes de abrir o caixa | Voltar pelo Render é seguro (caso 4) |
| 4 | **Voltar o código** | Render › Deploys › deploy anterior › **Rollback** (**a confirmar** se o Rollback desliga o Auto-Deploy) **e** `git revert -m 1 <commit do merge>` na `main`. Conferir `/saude`, login e Ajuda e suporte com o commit antigo |
| 5 | Problema grave com o dia aberto | Primeiro fechar todos os caixas na versão nova; depois o caso 4 |
| 6 | Dado corrompido ou dinheiro perdido, **antes do caixa zerado** | **Restaurar** o Neon pelo backup de H-60 (irreversível para o que foi lançado depois). Primeiro o caso 4; depois restaurar; conferir com a fotografia de H-75; relançar à mão o que foi feito entre H e a volta |
| 7 | Problema **no caixa zerado** | Erro antes do `COMMIT`: nada mudou; repetir do passo 1. Depois do `COMMIT` e **antes da primeira venda real**: restaurar pelo backup do Z4 (o WhatsApp pode pedir o QR Code de novo). **Depois da primeira venda real: não restaurar** |
| — | WhatsApp desconectado, impressora, texto errado, tela fora do lugar, aviso que não toca com a tela bloqueada | **Não** são motivo para voltar: corrigir ou contornar |

**Para qual versão se volta.** Para a que a produção rodava antes (1.2).
- **Produção antes na `30fbea2`.** A volta funciona com o dia aberto, mas a `30fbea2` erra com os dados novos:
  - manda ao cliente os dados internos de "receber juntas" e dos itens acrescentados;
  - **corrigir uma fatia de "receber juntas" cobra a taxa fixa de novo** (R$ 0,50 a mais por correção no ensaio): não corrigir essas fatias na versão antiga;
  - telas da versão nova ainda abertas recebem erro nas rotas novas: recarregar;
  - não conhece a restrição "sem valores" do perfil Cozinha: não ligar ninguém a esse perfil antes do aceite.
- **Produção antes na `d29f3b4`.** Vale a **regra de ouro**: voltar só com **todos os caixas e o dia fechados**. Com um dia novo aberto, a `d29f3b4` não recebe pagamentos. Ela também:
  - perde a lista de pagamentos nas páginas dos dias novos;
  - mostra de novo no cardápio do cliente os itens "Somente na loja";
  - manda as bebidas para a cozinha;
  - devolve todo mundo ao acesso fixo do perfil antigo.
- **Nos dois casos:**
  - colunas, índices, tabelas e marcos novos ficam no banco e são inofensivos;
  - o **caixa zerado só volta pelo backup do Z4**;
  - o Service Worker continua nos celulares do garçom e do motoboy, sem efeito.

---

## 5. Depois

1. **Primeira configuração** (`docs/operacao/GUIA-PRIMEIRA-CONFIGURACAO.md`): taxas e prazos reais, modo da taxa, perfis e pessoas, WhatsApp e impressora. O melhor momento é **antes do Z3** (o zerar não mexe em configurações). O serviço da mesa só é ligado depois de todos os celulares atualizados (seção 10 do guia).
2. **Primeiros dias** (5.1 do plano):
   - ao abrir, ler o log da noite no Render;
   - ao fechar, "Conferir saldos" e o Histórico de fechamentos;
   - acompanhar ao vivo o primeiro fechamento real;
   - sinais de alerta: "Erro não tratado", "Banco indisponível", avisos "⚠ Caixa(s)…", diferença de saldo, pagamento em dobro, pessoa com acesso a mais ou a menos.
3. **Repositório privado:** voltar `HenriqueSant2704/Fomito` para privado (Settings › General › Change visibility) e manter o Lucas com acesso de leitura, para ele ver os PRs.
4. **Proteger a `main` com o CI obrigatório:** Settings › Branches (ou Rules) › regra para a `main` com "Require a pull request" e "Require status checks to pass", marcando o check do workflow **Testes** (job `testes`). Depois disso, nada entra na `main` com teste vermelho.
5. **Limpeza com autorização do Lucas, depois de 30 dias:** os `.dump` e os branches de segurança do Neon (`antes-publicacao-…` e `antes-caixa-zerado-…`).
6. **Fim do congelamento:** o Miguel volta a trabalhar a partir da `main` nova.

---

## 6. Contatos e decisões

| Quem | Papel |
|---|---|
| **Lucas (dono)** | Dá o GO de cada passo de produção, no momento: mudar o Teste, mudar variáveis ou credenciais, merge, iniciar o caixa zerado (Z0), o **"pode seguir" do bloco valendo** (Z6), voltar a versão, restaurar o banco e liberar a loja. Conduz o teste com a equipe e decide o aceite |
| **Miguel** | Executa: PR, Render, Neon, backups, merge, logs, conferências e o caixa zerado com o agente dele. Envia ao Lucas cada resultado, sem senha nem endereço de banco |
| **Agente Claude do Miguel** | Roda as consultas e o caixa zerado pela seção 3.2, mostra cada número ao Miguel e para antes do bloco valendo |
| **Equipe** | Teste de 1 a 2 horas (`ROTEIRO-DIA-DE-TESTE.md`) |

Um GO dado antes, num plano ou num ensaio, **não vale** para a produção. Na dúvida, parar e perguntar ao Lucas.
