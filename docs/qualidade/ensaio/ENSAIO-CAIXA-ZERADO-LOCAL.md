# Fomito · Ensaio local do "caixa zerado" (opção B)

| | |
|---|---|
| Data | 06/12/2026, das 02:02 às 02:10 (Brasília) |
| Banco | **`fomito_ensaio`**, criado neste ensaio como cópia do `fomito` local (container `fomito-db18`, PostgreSQL 18.7, `127.0.0.1:5443`) |
| Não tocados | `fomito` (servidor de desenvolvimento na porta 3000: ligado o tempo todo e não foi tocado), `fomito_teste`, Neon, containers (nenhum foi parado nem reiniciado) |
| Roteiro ensaiado | `docs/qualidade/ROTEIRO-CAIXA-ZERADO.md`, seção 3.4 (bloco único), lido direto do documento pelo `rodar-bloco.cjs` |
| Decisões aplicadas | `PLANO-CAIXA-E-CONFIGURACOES.md` seção 19: opção B, numeração recomeçando em #1001 e #2001, clientes mantidos (opção C não usada: `<N_CLIENTES_APAGAR_OU_0>` = 0) |
| Código | o código do sistema não foi alterado e nada foi commitado. Fora os scripts desta pasta, só o roteiro mudou, para corrigir 1 erro de SQL (seção 5) |
| Resultado | **PASSOU**, depois de 1 correção no bloco (erro de SQL no passo 5, que parava o bloco num banco sem a Etapa 5) |
| Banco do ensaio | **`fomito_ensaio` continua existindo** (zerado). Não foi apagado; apagar só com autorização do Lucas |

> Este ensaio **não vale como GO** de nada no Neon. O "GO" do bloco gravado no marco do ensaio é o texto `ENSAIO LOCAL sem GO (fomito_ensaio)`.

---

## 1. Scripts (pasta `docs/qualidade/ensaio/`)

| Arquivo | O que faz | Grava? |
|---|---|---|
| `_conexao.cjs` | Monta a URL a partir do `DATABASE_URL` do `.env` trocando **só o nome do banco**. Aborta se o host não for `localhost`/`127.0.0.1` ou se a porta não for 5443. Antes de gravar, confere `current_database() = 'fomito_ensaio'`. Nunca imprime URL, usuário nem senha | — |
| `criar-banco-ensaio.cjs` | `createdb -T template0 fomito_ensaio` e `pg_dump fomito \| psql fomito_ensaio` **dentro do container** (`docker exec -e PGUSER -e PGPASSWORD`: as credenciais vão só no ambiente do processo filho). Para se o `fomito_ensaio` já existir. Depois apaga `wa_auth` **só no fomito_ensaio** | Só cria/grava o `fomito_ensaio` |
| `fotografia.cjs` | Fotografia **só leitura** (`REPEATABLE READ READ ONLY` + `ROLLBACK`): linhas e impressão digital (md5) de **todas** as tabelas, tabelas fora do roteiro, cadastros (caixas sem saldo, auditoria que fica, marcos), loja e cardápio, usuários por perfil, saldos por caixa, saldo × movimentos, dias, sessões, comandas e pedidos abertos, pedidos por situação, movimentos por origem, auditoria por alvo, próximo número de cada sequência, marcos, clientes e convênio em aberto, Etapas 4 e 5 (se existirem). Saída em texto e `--json <arquivo>`. Aceita só `fomito_ensaio`; outro banco **local** só com `--somente-leitura` | Não |
| `comparar.cjs` | Compara duas fotografias JSON e lista cada diferença (sai com código 0 se forem idênticas) | Não (não acessa banco) |
| `conferir-depois.cjs` | Confere a tabela 3.6 do roteiro item a item (PASSOU/FALHOU) entre a fotografia "antes" e a "depois" | Não (não acessa banco) |
| `rodar-bloco.cjs` | Lê o bloco SQL da **seção 3.4 do roteiro**, preenche os marcadores com a fotografia "antes" e roda com `psql -v ON_ERROR_STOP=1` dentro do container, `--a-seco` (troca o `COMMIT` final por `ROLLBACK`) ou `--valendo`. Confere que o psql do container e a URL local apontam para **o mesmo banco no mesmo servidor** (oid do banco e hora de início do Postgres). Opções de teste de recusa: `--banco-alvo`, `--pedidos-errado`, `--sem-preencher` | Só no `fomito_ensaio` |
| `fechar-abertos-simulado.cjs` | Atalho **de ensaio**: fecha por SQL, no `fomito_ensaio`, o dia, as sessões, as comandas ou os pedidos em andamento (cancela). No dia real isso é feito **pelo sistema** (passo Z2) | Só no `fomito_ensaio` |
| `servidor-ensaio.cjs` | `subir` / `fumaca` / `desligar` uma instância do servidor na **porta 3100** apontando para o `fomito_ensaio` (`WHATSAPP_SIMULAR=1`, `ESTOQUE=0`, `MODO_DEMO` vazio, `JWT_SECRET` aleatório local). Antes de subir, confere que `wa_auth` está vazia. Só desliga o PID que escuta na 3100 e nunca o da 3000 | O próprio servidor (ver 4.5) |

Todos rodam da pasta do projeto com `node --env-file=C:/dev/Delivery/Fomito-sistema-real/.env docs/qualidade/ensaio/<script>`. As fotografias JSON do ensaio ficaram fora do repositório, na pasta temporária da sessão. Elas têm só contagens, somas, datas e md5, e os números estão neste relatório.

**Travas testadas** (todas abortam antes de conectar): `DATABASE_URL` com host externo → "o host do DATABASE_URL não é local"; porta 5432 → "a porta do DATABASE_URL não é 5443"; `fotografia.cjs fomito` sem a flag → "só fomito_ensaio é aceito sem a flag --somente-leitura".

---

## 2. Passos, comandos e tempos

| # | Passo | Comando (sem segredos) | Tempo | Resultado |
|---|---|---|---|---|
| 1 | Criar a cópia | `criar-banco-ensaio.cjs` | 3,2 s no total (cópia 1,8 s) | ✅ `fomito_ensaio` criado; `wa_auth` = 0 (já era 0 na cópia) |
| 2 | Fotografia inicial | `fotografia.cjs fomito_ensaio --json 00-inicial.json` | 0,7 s | ✅ (seção 3) |
| 3 | Recusas no estado da cópia (a seco) | `rodar-bloco.cjs --foto 00-inicial.json --a-seco` (+ opções) | 0,3 a 0,5 s cada | ✅ (4.1) |
| 4 | Fechamento simulado em 4 etapas, rodando o bloco entre elas | `fechar-abertos-simulado.cjs dia\|sessoes\|comandas\|pedidos` | < 0,3 s cada | ✅ (4.1) |
| 5 | Fotografia "antes" (aprovada) | `fotografia.cjs ... --json 10-antes.json` | 0,7 s | ✅ |
| 6 | Número errado de propósito | `rodar-bloco.cjs --foto 10-antes.json --a-seco --pedidos-errado` | 0,3 s | ✅ "Os números mudaram" |
| 7 | **Rodada a seco** | `rodar-bloco.cjs --foto 10-antes.json --a-seco` | 0,34 s (1ª: erro de SQL); **0,17 s** (2ª, depois da correção) | ❌ → corrigido no roteiro → ✅ (4.2) |
| 8 | **Rodada valendo** | `rodar-bloco.cjs --foto 10-antes.json --valendo` | **0,16 s** no psql (0,49 s com as conferências) | ✅ (4.3) |
| 9 | Conferência 3.6 | `conferir-depois.cjs 10-antes.json 20-depois.json` | — | ✅ **36 de 36** |
| 10 | Rodar de novo | `rodar-bloco.cjs ... --valendo` (2×) | 0,15 s | ✅ "O caixa já foi zerado" (4.4) |
| 11 | Servidor do ensaio (3100) e fumaça | `servidor-ensaio.cjs subir\|fumaca\|desligar <pasta>` | subida **1,0 s** | ✅ (4.5) |
| 12 | `fomito` intacto | `fotografia.cjs fomito --somente-leitura` × `00-inicial` | — | ✅ idêntico à cópia inicial |

---

## 3. Fotografia antes × depois (contagens)

"Inicial" é a cópia como veio do `fomito`. "Antes" é a mesma cópia depois do fechamento simulado (fotografia aprovada para o bloco). "Depois" é a fotografia logo depois do `COMMIT`.

| Item | Inicial | Antes | Depois | Esperado (3.6) |
|---|---:|---:|---:|---|
| `pedidos` | 28 | 28 (13 cancelados, 15 concluídos) | **0** | 0 |
| `comandas` | 16 (2 abertas) | 16 (0 abertas) | **0** | 0 |
| `caixas` (turnos) | 8 (1 aberto, sem a marca `nova`) | 8 (0 abertos) | **0** | 0 |
| `caixa_sessoes` | 22 (3 abertas) | 22 (0 abertas) | **0** | 0 |
| `caixa_movimentos` | 61 | 61 | **0** | 0 |
| `caixa_repasses` | 11 | 11 | **0** | 0 |
| `caixa_anexos` / `caixa_meses` | 0 / 0 | 0 / 0 | 0 / 0 | 0 |
| `avaliacoes` | 10 | 10 | **0** | 0 |
| `convenio_pagamentos` | 1 | 1 | **0** | 0 |
| `caixa_auditoria` | 120 (conta 5, movimento 61, repasse 11, sessão 43) | 120 | **6** (conta 5 + `sistema` 1) | conta/categoria + 1 |
| `caixa_contas` | 7 | 7 | **6** (sai o #5 "histórico") | antes − 1 |
| Soma dos saldos | R$ 1.376,82 (ativos R$ 411,99; histórico R$ 964,83) | igual | **R$ 0,00** | 0 |
| Saldo × movimentos (caixas com diferença) | 0 | 0 | 0 | 0 |
| `caixa_marcos` | 2 (`migracao_fase2`, `caixas_restaurante`) | 2 | **3** (+ `caixa_zerado_v1`) | antes + 1 |
| `caixa_categorias` | 28 | 28 | 28 (md5 igual) | igual |
| `usuarios` | 5 (admin 1, atendente 1, garçom 2, motoboy 1; `sessao_versao` 0) | 5 | 5 (md5 igual) | igual |
| `mesas` | 13 | 13 | 13 (md5 igual) | igual |
| `loja` | versão 131 · 80 produtos · 6 categorias · 4 formas | igual | igual (md5 de config e cardápio iguais) | igual |
| `imagens` | 3 | 3 | 3 (md5 igual) | igual |
| `clientes` | 5 (1 com convênio) | 5 | 5 (md5 igual) | igual (B) |
| `estoque_itens` / movimentos / fornecedores / compras | 35 / 0 / 0 / 0 | igual | igual | igual |
| `wa_auth` | 0 | 0 | 0 | não tocada |
| Convênio em aberto | 1 conveniado, R$ 23,00 | igual | **R$ 0,00** | R$ 0,00 |
| Próximo pedido (`pedidos_num`) | #1031 | #1031 | **#1001** (`last_value` 1001, `is_called` false) | #1001 |
| Próxima comanda (`comandas_num`) | #2012 | #2012 | **#2001** | #2001 |
| Tabelas fora do roteiro | nenhuma | nenhuma | nenhuma | nenhuma |

Saída do resumo do próprio bloco (`COMMIT`): `pedidos 0 · movimentos 0 · caixas 6 · soma_saldos 0 · clientes 5 · wa_auth 0`.

---

## 4. Verificações

### 4.1 Pré-condições e recusas (passo 4d e roteiro seção 4, passo 3)

O `fomito` local tem 1 dia aberto (turno #8, desde 01/12 12:09, **sem** a marca `contabilidade = 'nova'`, com 3 dias juntados), 3 sessões abertas (gaveta e as 2 bolsas), 2 comandas abertas (R$ 89,97) e 8 pedidos em andamento (R$ 308,91: 1 novo, 3 em preparo, 4 prontos). O bloco reagiu assim, **sempre sem mudar nada** (fotografia depois das recusas idêntica à inicial):

| Teste | Mensagem | Passou? |
|---|---|---|
| Marcador numérico sem preencher (`<N_PEDIDOS>`) | `syntax error at or near "<"` (no passo 3, depois da trava; tudo desfeito) | ✅ |
| `<BANCO_ALVO>` = `fomito` | `Banco errado: fomito_ensaio` | ✅ |
| Estado da cópia (tudo aberto) | `Há um dia aberto: feche todos os caixas antes.` | ✅ |
| Dia fechado, sessões abertas | `Há caixa aberto: feche todos antes.` | ✅ |
| Sessões fechadas, comandas abertas | `Há comanda aberta.` | ✅ |
| Comandas fechadas, pedidos em andamento | `Há pedido em andamento.` | ✅ |
| Tudo fechado, número da fotografia errado | `Os números mudaram desde a fotografia aprovada: {…só contagens…}` | ✅ |

**O que precisa ser fechado antes (no dia, pelo sistema, passo Z2):** o dia (turno), **todas** as sessões de caixa (gaveta e bolsas), todas as comandas e todos os pedidos (concluir ou cancelar). As condições são conferidas nessa ordem, e o bloco mostra só a primeira que falhar. Por isso, na tela, convém conferir as quatro com a consulta "Nada aberto" da 3.3 antes de rodar.

No ensaio, o fechamento foi **simulado por SQL** (`fechar-abertos-simulado.cjs`: turno e sessões fechados, comandas fechadas, os 8 pedidos em andamento **cancelados**). Como tudo isso é apagado em seguida, o resultado final é o mesmo. Fica sem ensaiar o fechamento **pelo sistema** (roteiro seção 4, passo 4).

### 4.2 Rodada a seco (`ROLLBACK`)

- **1ª tentativa: erro de SQL no passo 5** → `ERROR: relation "formas_pagamento" does not exist`. Os 11 `DELETE` e o `UPDATE` já tinham rodado, mas tudo foi desfeito (fotografia idêntica à "antes"). Causa e correção na seção 5.
- **2ª tentativa (roteiro corrigido):** bloco completo, código de saída 0, tempo 0,17 s. `DELETE` 0/61/11/22/0/115/8/10/1/16/28, `UPDATE 5`, `DELETE 1` (histórico), 2× `ALTER SEQUENCE`, 2× `INSERT`, conferência do passo 9 sem erro, resumo `depois` com tudo zerado e `ROLLBACK`.
- **Fotografia antes × depois do a seco:** todas as tabelas com o **mesmo md5**, mesmos saldos e marcos, **`pedidos_num` em 1030 e `comandas_num` em 2011 com `is_called` = true** (próximos #1031 e #2012). **O `ROLLBACK` desfaz o `ALTER SEQUENCE … RESTART`** (PostgreSQL 18). O passo 6 pode ficar no ensaio a seco do Neon (Z5), sem precisar do ajuste que o roteiro prevê.
- **Única diferença:** `caixa_auditoria_id_seq` avançou 1 (de 120 para 121). É o `nextval` do `INSERT` na auditoria (passo 8), e `nextval` nunca volta com `ROLLBACK`. O efeito é inofensivo: o próximo id da auditoria pula um número. No Neon, o "nada muda" do Z5 vale para os **dados**; essa sequência interna avança 1 a cada rodada a seco.

### 4.3 Rodada valendo (`COMMIT`)

`conferir-depois.cjs`: **PASSOU 36 de 36**.
- Movimento zerado: pedidos, comandas, turnos, sessões, movimentos, repasses, anexos, meses, avaliações e pagamentos de convênio = 0.
- Cadastros intactos (md5 igual): cardápio e configuração (`loja`, versão 131), usuários (e por perfil), mesas, categorias, imagens, estoque, clientes e `wa_auth`.
- Caixas: 6 cadastrados, com o mesmo cadastro de antes sem contar a coluna saldo, todos com saldo **0**; o "Histórico do caixa antigo" saiu.
- Marcos: os 2 de antes com o mesmo conteúdo, mais o `caixa_zerado_v1`.
- Auditoria: as 5 linhas de conta ficaram com o mesmo conteúdo, mais 1 linha `zerar`.
- Sequências: próximo pedido **#1001**, próxima comanda **#2001**.
- Convênio em aberto: R$ 23,00 → **R$ 0,00**.

### 4.4 Repetição impedida

Rodar o bloco de novo, com a fotografia antiga e também com uma nova, deu `O caixa já foi zerado (marco caixa_zerado_v1).` Fotografia depois das repetições idêntica à de logo após o `COMMIT`. ✅

### 4.5 Teste de fumaça com o servidor no `fomito_ensaio`

- Variável conferida em `src/whatsapp.js:163`: `WHATSAPP_SIMULAR === '1'`. Além disso, o WhatsApp só conecta sozinho se `wa_auth` tiver uma sessão (`whatsapp.js`, `iniciar`), e ela estava **vazia** (conferido pelo script antes de subir). O log não teve nenhuma linha de WhatsApp.
- Instância: `node src/server.js` com `PORT=3100`, `DATABASE_URL` do `fomito_ensaio`, `ESTOQUE=0`, `MODO_DEMO` vazio e `JWT_SECRET` aleatório local. Subiu em **1,0 s**. O log mostrou só "Fomito rodando", sem "Não consegui iniciar", sem "migração … falhou" e sem erro.
- `GET /saude` → 200 `{"ok":true}` ✅
- `GET /api/estado?tela=cliente` → 200, cardápio com **80 produtos** e 6 categorias, `maisPedidos` vazio ✅
- `GET /api/avaliacoes/resumo` → média 0, total 0; `GET /api/avaliacoes/comentarios` → 0 itens (cardápio sem as avaliações de teste) ✅
- **A subida do servidor não gravou nada:** fotografia com o servidor ligado idêntica à de depois do zerar. Nenhum "Caixa 1" ou "Cofre" novo, mesmos marcos, versão da loja 131 (roteiro 2.3, "Caixa 1 e Cofre automáticos não reaparecem").
- Encerrada só a instância iniciada aqui: PID conferido como o que escutava na 3100. O servidor de desenvolvimento seguiu escutando na 3000, com o mesmo PID de antes.

### 4.6 Teste extra do passo 5 com a tabela da Etapa 5

Numa transação desfeita (`ROLLBACK`), sem consumir sequência nenhuma, foi criada uma `formas_pagamento` mínima (`caixas int[]`, `caixa_padrao int`, as mesmas colunas da pasta `Fomito-etapa5`). Resultados do bloco corrigido:
- forma sem o "histórico" → passa ✅
- forma com o "histórico" em `caixas[]` → `Uma forma de pagamento usa o Histórico do caixa antigo: investigar.` ✅

Fotografia depois do teste idêntica à anterior.

---

## 5. Ajuste feito no roteiro

**Arquivo:** `docs/qualidade/ROTEIRO-CAIXA-ZERADO.md`, seção 3.4, passo 5 (bloco `DO` da conferência das formas de pagamento × "Histórico do caixa antigo").

**Erro:** num único `IF … AND EXISTS (SELECT … FROM formas_pagamento …)`, o PL/pgSQL prepara a expressão **inteira** antes de avaliar o `to_regclass`. Num banco sem a tabela `formas_pagamento` (antes da Etapa 5, como o `fomito` local hoje), o bloco para com `relation "formas_pagamento" does not exist`. É seguro, porque tudo é desfeito, mas impede o zerar.

**Antes:**
```sql
DO $$ BEGIN
  IF to_regclass('public.formas_pagamento') IS NOT NULL AND EXISTS (
       SELECT 1 FROM formas_pagamento f JOIN caixa_contas k ON k.id = f.caixa_padrao OR k.id = ANY (f.caixas)
        WHERE k.papel = 'historico') THEN
    RAISE EXCEPTION 'Uma forma de pagamento usa o Histórico do caixa antigo: investigar.'; END IF;
END $$;
```

**Depois:**
```sql
DO $$ BEGIN
  -- IF aninhado (ensaio local de 06/12): num IF único com "AND", o PL/pgSQL prepara a consulta inteira e dá
  -- 'relation "formas_pagamento" does not exist' num banco sem a Etapa 5. Assim ela só é lida quando a tabela existe.
  IF to_regclass('public.formas_pagamento') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM formas_pagamento f JOIN caixa_contas k ON k.id = f.caixa_padrao OR k.id = ANY (f.caixas)
                WHERE k.papel = 'historico') THEN
      RAISE EXCEPTION 'Uma forma de pagamento usa o Histórico do caixa antigo: investigar.'; END IF;
  END IF;
END $$;
```

Nenhuma outra linha do roteiro foi alterada. As condições das Etapas 4 e 5 no passo 3 (`to_regclass(...) IS NOT NULL AND NOT EXISTS (SELECT … FROM caixa_marcos …)`) **não** têm o problema, porque consultam só `caixa_marcos`, que sempre existe.

### 5.1 Sugestões

> **07/12/2026:** as sugestões 1, 2 e 3 foram aplicadas no roteiro, por decisão do dono (`PLANO-CAIXA-E-CONFIGURACOES.md`, seção 25; `PENDENCIAS-DO-DONO.md`, item 22). Detalhes e testes em `RELATORIO-MUDANCAS.md`, "Cadastro com código e roteiro (07/12)". A 4 continua como observação: os números da seção 1.2 do roteiro são indicativos.

1. **Marcadores de texto sem preencher não dão erro.** O cabeçalho do bloco diz que esquecer um marcador dá erro, e isso vale para os numéricos. Mas `'<DATA_E_HORA_DO_GO>'` e `'<NOME_DE_QUEM_AUTORIZOU>'` ficam entre aspas, então o bloco roda e grava o texto do marcador no marco e na auditoria (`'<BANCO_ALVO>'` sem preencher dá "Banco errado", o que é seguro). Sugestão: no passo 3, `IF '<DATA_E_HORA_DO_GO>' LIKE '<%' OR '<NOME_DE_QUEM_AUTORIZOU>' LIKE '<%' THEN RAISE EXCEPTION 'Marcador de texto sem preencher.'; END IF;`.
2. **`caixa_contas.destino_outros`** (chave para a própria tabela, `ON DELETE SET NULL`). Se algum caixa apontar para o "histórico", o `DELETE` do passo 5 limparia esse campo sem avisar. Na cópia nenhum caixa aponta para ele. Sugestão: no mesmo `DO` do passo 5, parar se `EXISTS (SELECT 1 FROM caixa_contas WHERE destino_outros IN (SELECT id FROM caixa_contas WHERE papel = 'historico'))`.
3. **Texto do Z5 ("Nada muda"):** acrescentar que a sequência interna `caixa_auditoria_id_seq` avança 1 em cada rodada a seco (4.2). É inofensivo, mas aparece numa comparação fina.
4. **Números da seção 1.2 do roteiro desatualizados na cópia:** a loja está na versão **131** (o roteiro diz 130) e o cardápio tem **6 categorias** (o roteiro diz 15, de antes da reorganização de 06/12). Os outros números conferem. Como o próprio roteiro diz, são indicativos.

---

## 6. O que não foi ensaiado aqui (roteiro, seção 4)

- **Passo 2 · versão final:** o ensaio usou o banco e o código atuais (`qualidade`, **sem** as Etapas 4 e 5). Os ramos do bloco para `perfis`/`permissoes_v1` e `formas_pagamento`/`formas_b1` só foram exercitados no teste isolado da 4.6. É preciso repetir o ensaio com o código final, com as tabelas e os marcos reais das Etapas 4 e 5.
- **Passo 4 · simular o dia pelo sistema:** lançamentos e fechamento de todos os caixas pelas telas. Aqui o fechamento foi por SQL.
- **Passo 8 · primeiro dia simulado:** abrir o caixa com troco, conferir o turno com `contabilidade = 'nova'`, o primeiro pedido #1001 e a comanda #2001 ao fechar, Frente de caixa, convênio e "Conferir saldos". A fumaça só confirmou o próximo número das sequências e a leitura do cardápio.
- **Passo 9 · caminho de volta:** restaurar a cópia num `fomito_ensaio_volta` e cronometrar.
- **Passo 10 · registro no `RELATORIO-MUDANCAS.md`:** não foi feito neste ensaio, porque o escopo permitia criar só os scripts e este relatório.

## 7. A confirmar para o Neon

1. **Fotografia no Neon:** `fotografia.cjs` aceita **só** Postgres local, por desenho. No dia, a fotografia do Neon (Z3 e Z8) precisa de uma das duas saídas: as consultas da 3.3 do roteiro pelo `psql "$NEON_URL"`, ou uma variante autorizada do script que leia a URL de uma variável da sessão, sem imprimi-la, mantendo a transação `READ ONLY`. As consultas da 3.3 não têm as impressões digitais (md5); a variante teria.
2. **Gerar o arquivo do bloco para o Neon:** `rodar-bloco.cjs` só roda no `fomito_ensaio`. No dia, o arquivo `caixa-zerado.sql` com os marcadores preenchidos pela fotografia do Neon precisa ser montado e conferido à parte, **fora do repositório**.
3. **Versão do PostgreSQL do Neon** e do `pg_dump` usado no backup (a cópia local é 18.7). O comportamento de `ALTER SEQUENCE … RESTART` desfeito pelo `ROLLBACK` foi provado no **18.7** e precisa ser conferido na versão do Neon, no próprio Z5: depois do a seco, `pedidos_num` e `comandas_num` continuam no último número.
4. **URL direta × pooler do Neon** para rodar o bloco: `LOCK`, tabela temporária e transação com várias instruções. Recomendo a conexão **direta** (sem `-pooler`).
5. **Tempo:** aqui o bloco levou 0,16 s com 28 pedidos e 61 movimentos. No Neon haverá mais linhas (uso desde 02/12 e o teste com a equipe) e latência de rede. Mesmo assim, deve ficar bem abaixo do `statement_timeout` de 5 min. A trava de 10 s (`lock_timeout`) só pesa se alguma tela estiver aberta.
6. **Números reais:** a fotografia do Neon no dia substitui todos os números deste ensaio. Em especial, conferir que `wa_auth` **tem** linhas e continua igual depois do zerar (aqui era 0).
7. **Etapas 4 e 5 no Neon:** depois da publicação, os marcos `permissoes_v1` e `formas_b1` precisam existir. O bloco para se a tabela existir sem o marco.
8. **Autorização:** este ensaio criou o banco `fomito_ensaio` no container a pedido da tarefa. A seção 4 do roteiro diz que criar ou apagar bancos no Docker exige autorização do Lucas no momento: confirmar que esse pedido a cobriu. Apagar o `fomito_ensaio` (tem dados pessoais da cópia: clientes) também depende do Lucas.

---

**Estado final:** o banco **`fomito_ensaio` existe** no container `fomito-db18`, zerado pela opção B, com o marco `caixa_zerado_v1` e próximos números #1001 e #2001. O `fomito` local está idêntico ao início do ensaio. Nenhum servidor do ensaio ficou ligado.
