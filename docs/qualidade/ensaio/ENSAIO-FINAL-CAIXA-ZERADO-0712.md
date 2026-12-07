# Fomito · Ensaio final do "caixa zerado" (versão final)

| | |
|---|---|
| Data | 07/12/2026, das 02:43 às 02:56 (Brasília) |
| Código | `qualidade` em **`852f24c`** (versão final, com o perfil Cozinha). O código do sistema **não** foi alterado |
| Banco | **`fomito_ensaio`**, apagado e recriado neste ensaio como cópia do `fomito` local (container `fomito-db18`, PostgreSQL 18.7, `127.0.0.1:5443`), com autorização do dono para este ensaio |
| Não tocados | `fomito` (fotografia no início e no fim: idênticas), servidor de desenvolvimento na porta 3000 (PID 45180 o tempo todo), os outros bancos, o Neon, os containers |
| Roteiro | `docs/qualidade/ROTEIRO-CAIXA-ZERADO.md`; o bloco da seção 3.4 lido direto do documento pelo `rodar-bloco.cjs` (o texto do bloco não mudou neste ensaio) |
| Decisões aplicadas | Opção B, numeração recomeçando em #1001 e #2001, clientes mantidos (`<N_CLIENTES_APAGAR_OU_0>` = 0) |
| Resultado | **PASSOU.** Conferência depois: **43 de 43**. Nenhum ajuste de código necessário |
| Banco no fim | `fomito_ensaio` **existe**: zerado, com o primeiro dia simulado (pedidos #1001 e #1002, comandas #2001 e #2002) e o dia fechado. Fica até a publicação (decisão do dono) |

> Este ensaio **não vale como GO** de nada no Neon. O GO gravado no marco do ensaio é um texto de ensaio (ver 6.2).

---

## 1. A cópia usada (atenção)

A cópia `fomito` **não estava como a cópia do Neon** descrita no roteiro (1.2). Na fotografia só leitura das 02:43, antes de qualquer ação deste ensaio:
- as tabelas do caixa tinham os nomes da **loja de teste** dos testes automáticos (`Gaveta do balcão`, `Cofre`, `Conta Pix / Banco`, `Maquininha (a receber)`), sem as bolsas nem o "Histórico do caixa antigo";
- `pedidos` vazia; 2 comandas (#2213 e #2214, mesas 20 e 21, R$ 100,00 e R$ 110,00) abertas e fechadas no mesmo segundo, 02:39:23;
- os 6 marcos com data de 07/12 02:39; `loja` na versão 338 (era 131 em 06/12); 1 dia aberto (marcado `nova`) com a gaveta aberta;
- clientes (5) e equipe (5) iguais aos de antes.

Parece o resultado do `zerar()` dos testes automáticos (`test/ajuda-banco.js`) rodado sobre o `fomito` por volta das 02:39. **A causa não foi investigada** (fora do escopo; nada aqui grava no `fomito`). Consequências:
- o ensaio vale para o **bloco** e para a **versão final** com dados novos, mas os números não representam o Neon;
- o caminho "Histórico do caixa antigo" do passo 5 do bloco não foi exercitado com dado real aqui (está coberto pelo `test/roteiro-caixa-zerado.test.js`);
- **recomendação:** o Lucas conferir o `fomito` de uso (e o que rodou às 02:39); e repetir o ensaio na **cópia fresca do Neon** (`PLANO-DE-PUBLICACAO.md` 3.2) antes da publicação.

---

## 2. Scripts (pasta `docs/qualidade/ensaio/`)

Os de 06/12 continuam valendo (`ENSAIO-CAIXA-ZERADO-LOCAL.md`, seção 1). Mudanças deste ensaio:

| Arquivo | O que mudou |
|---|---|
| `criar-banco-ensaio.cjs` | Opção **`--recriar`**: apaga **só** o `fomito_ensaio` (nome da constante do ensaio, nunca a origem) e só se **ninguém** estiver conectado nele (`dropdb` sem `--force`: nenhuma conexão é derrubada). Sem a opção, continua parando se o banco existir. A cópia continua por `pg_dump fomito \| psql fomito_ensaio`, só lendo o `fomito` |
| `rodar-bloco.cjs` | Opções **`--go "<data e hora do GO>"`** e **`--quem "<quem autorizou>"`** para os marcadores de texto, como no dia. **`--valendo` exige as duas** (sem elas: "ABORTADO: --valendo exige…"). A seco, sem elas, continua o texto de ensaio de antes |
| `fotografia.cjs` | Convênio com a conta do sistema depois do "convênio com crédito" (desconto devolvido) e o **crédito a favor** (`conveniados_com_credito`, `total_credito`). Seção nova **"O que sobra de propósito"**: taxa, taxa fixa, prazo e caixas de cada forma; serviço da mesa e modo da taxa; perfis (permissões, se vê valores, teto, quantas pessoas, sem nomes); produtos sem cozinha. **Índices** da versão final (os 10) |
| `conferir-depois.cjs` | Itens novos: formas, serviço da mesa e perfis **iguais** antes e depois; **crédito de convênio = R$ 0,00**; **10 índices** no lugar. Texto da auditoria: "a que fica (conta, categoria, forma, config…)" |
| `simular-uso.cjs` (novo) | Sobe a versão e simula o uso **pelos serviços do sistema**, sem servidor HTTP no ar. Onde a regra mora na rota (Cozinha sem valores, "Conferir saldos", Visão geral, Relatórios, cadastro de pessoa, serviço da mesa, taxa da forma), monta as rotas **em processo** (`test/ajuda-servidor.js`, mesma ordem do `server.js`) numa porta efêmera que fecha no fim. Fases: `subir`, `neon-sem-v3`, `uso`, `fechar`, `primeiro-dia`, `conferir`. Mesmas travas: só `fomito_ensaio` local, `current_database()` conferido duas vezes, `wa_auth` vazia, WhatsApp simulado, `ESTOQUE=0`, `JWT_SECRET` aleatório |

Todos rodam da pasta do projeto com `node --env-file=C:/dev/Delivery/Fomito-sistema-real/.env docs/qualidade/ensaio/<script>`. As fotografias JSON ficaram fora do repositório (pasta temporária da sessão).

---

## 3. Passos e resultados

| # | Passo | Comando | Resultado |
|---|---|---|---|
| 1 | Recriar o banco | `criar-banco-ensaio.cjs --recriar` | ✅ 7,6 s no total (apagar 0,8 s, criar 1,9 s, cópia 2,8 s); 0 conexões no `fomito_ensaio` antes; `wa_auth` = 0; fotografia **idêntica** à do `fomito` |
| 2a | 1ª subida da versão final (porta **3100**) | `servidor-ensaio.cjs subir` + `fumaca` | ✅ "Fomito rodando" em 1,5 s; log sem erro; fumaça 80 produtos, 6 categorias; fotografia idêntica |
| 2b | 2ª subida | idem | ✅ 1,0 s; **idêntica** (idempotente) |
| 2c | 3ª subida, por script, com o tempo de cada parte | `simular-uso.cjs subir` | ✅ `schema.sql` 93 ms · loja 32 ms · permissões 31 ms · caixa 708 ms · formas 58 ms; nada criado; idêntica |
| 2d | Marco novo `permissoes_v3_perfil_cozinha` sobre um estado igual ao do Neon de hoje | `simular-uso.cjs neon-sem-v3`, depois `servidor-ensaio.cjs subir` | ✅ (ver 4.1) |
| 2e | Mais uma subida | `simular-uso.cjs subir` | ✅ nada muda (idêntica) |
| 3 | Uso com a versão final | `simular-uso.cjs uso` | ✅ (ver 4.2) |
| 4a | Fotografia com tudo aberto e recusas a seco | `fotografia.cjs`, `rodar-bloco.cjs --a-seco` (+ opções) | ✅ 5 recusas, nada mudou (4.3) |
| 4b | Fechar tudo **pelo sistema** (Z2) | `simular-uso.cjs fechar` | ✅ (4.3) |
| 4c | Fotografia antes (aprovada) | `fotografia.cjs ... 10-antes.json` | ✅ (seção 5) |
| 4d | Número errado de propósito | `rodar-bloco.cjs --a-seco --pedidos-errado` | ✅ "Os números mudaram desde a fotografia aprovada" |
| 4e | **Rodada a seco** | `rodar-bloco.cjs --a-seco --go … --quem "Ensaio local"` | ✅ **0,31 s**; só `caixa_auditoria_id_seq` avançou 1 (39 → 40); sequências dos números intactas |
| 4f | **Valendo** | `rodar-bloco.cjs --valendo --go "07/12/2026 05:54 (GO do ensaio)" --quem "Ensaio local"` | ✅ **0,29 s** (psql pelo `docker exec`, com a conexão) |
| 4g | Fotografia depois e conferência 3.6 | `conferir-depois.cjs 10-antes.json 20-depois.json` | ✅ **43 de 43** |
| 4h | Repetir o bloco (2×, com a fotografia antiga e com a nova) | `rodar-bloco.cjs --valendo …` | ✅ "O caixa já foi zerado (marco caixa_zerado_v1)."; fotografia idêntica |
| 4i | Z7: religar o servidor (3100) | `servidor-ensaio.cjs subir` / `fumaca` / `desligar` | ✅ 1,0 s; log sem erro; avaliações: média 0, total 0, 0 comentários; **nada gravado** (fotografia idêntica à de depois) |
| 5 | Primeiro dia depois do zerar | `simular-uso.cjs primeiro-dia`, depois `fechar` | ✅ (seção 6) |
| — | `fomito` intacto | `fotografia.cjs fomito --somente-leitura` × início | ✅ idêntica (só os campos novos do script) |

---

## 4. Verificações

### 4.1 Subida e o marco do perfil Cozinha

A cópia já tinha os 6 marcos (inclusive `permissoes_v3_perfil_cozinha`), então as subidas 2a a 2c são o caso "nada a fazer": **sem** "✓ Perfil…" e **sem** "✓ Formas…" no log, sem aviso "⚠", nenhuma diferença nas fotografias. É o esperado do `PLANO-DE-PUBLICACAO.md` 3.4, item 1 ("vindo da `30fbea2`").

O Neon de hoje **não tem** o marco v3 (a produção roda `30fbea2` ou `da85504`). Para ensaiar a primeira subida da `852f24c` lá, o `fomito_ensaio` foi deixado como o Neon (`neon-sem-v3`: perfil "Cozinha" apagado, sem pessoas; a chave `pedidos.valores` tirada de Atendente, Caixa e Gerente; marco v3 apagado). Na subida seguinte:
- o marco voltou com `{"criado": true, "comValores": ["Atendente", "Caixa", "Gerente"]}`;
- o "Cozinha" nasceu com `tela.pedidos` e `tela.comandas`, sem teto e sem ninguém ligado; os outros 3 ganharam a chave e nada mais mudou;
- **o log não tem nenhuma linha para isso** (o `server.js` só escreve para o "Atendente" e as formas). A conferência é pelo marco (`SELECT nome, dados FROM caixa_marcos`) ou pela tela Equipe › Perfis;
- a subida seguinte não fez nada (fotografia idêntica).

### 4.2 Uso simulado (dia aberto, versão final)

Dia aberto da cópia (turno #2, marcado `nova`, dia da loja 06/12, gaveta aberta). Pessoas: "Caixa (ensaio)" com as permissões do perfil **Caixa** do banco, administrador, garçom.

| Passo | Resultado |
|---|---|
| Cardápio: Água 510 ml, Água com gás e Heineken zero **sem cozinha** (como o passo E do D15) | versão 338 → 339. **Na cópia, os 80 produtos iam para a cozinha: sem isso, a Frente de caixa não vende nada** ("… vai para a cozinha. Lance pelo pedido") |
| Serviço da mesa ligado, 10% incluso (`PUT /config/servico`) | ✅ |
| Crédito com 1,99% + R$ 0,50 e 30 dias (`PUT /financeiro/formas/credito`) | ✅ (1 linha de auditoria `forma`) |
| Pessoa nova "Cozinha (ensaio)" com o perfil Cozinha (`POST /usuarios`) | ✅ |
| **Frente** #1135: 2 águas + 1 Heineken zero = R$ 15,00 (Pix R$ 5,00 + dinheiro R$ 10,00, troco R$ 10,00) | ✅ |
| **Pedido** de retirada #1136 (R$ 14,99). **Perfil Cozinha** pela rota: `/estado` sem valores (permissões `tela.pedidos` e `tela.comandas`, 0 clientes, nenhuma chave de valor em pedidos e comandas); Iniciar 200; Marcar pronto 200; receber 403 "Seu acesso não mostra os valores dos pedidos. Chame quem recebe no caixa." | ✅ |
| **Acréscimo** na retirada pronta (+1 água) | R$ 17,99, 1 acréscimo ✅ |
| **Mesa com serviço** (mesa 5, garçom): R$ 23,99 + 10% = R$ 26,39 | ✅ |
| **Receber juntas** retirada + mesa 5: R$ 44,38 (crédito R$ 30,00 + dinheiro) → comanda #2215 | taxa lançada R$ 1,10; 4 fatias com `taxa.parte` ✅ |
| **Convênio** (cliente "Conveniado (ensaio)"): Frente no convênio #1137 R$ 6,00; mesa 6 (#2216, R$ 8,80) com R$ 5,00 no convênio + Pix; devido R$ 11,00. Acerto: caixa sem permissão → 403; administrador recebe R$ 8,00 com R$ 3,00 de desconto → quitado. Tirar a #1137 → **crédito R$ 3,00**, devido −R$ 3,00, `descontoDevolvido` R$ 3,00 | ✅ |
| Deixados abertos para o Z2: entrega #1138 em preparo (a Cozinha iniciou) e mesa 7 (R$ 3,00) | ✅ |
| "Conferir saldos" | `diferencas: []` ✅ |
| Visão geral (hoje = dia 06/12) × Relatórios × Total de vendas dos turnos | R$ 523,18 nos três; serviço R$ 13,20 = relatório Serviço; taxa das formas R$ 1,10 = taxa lançada ✅ |

### 4.3 Recusas e o Z2 pelo sistema

Com o dia, a gaveta, a mesa 7 e a entrega abertos (fotografia `07`), todas a seco, **nada mudou** (fotografia `08` idêntica):

| Teste | Mensagem |
|---|---|
| Estado aberto | `Há um dia aberto: feche todos os caixas antes.` |
| `--banco-alvo fomito` | `Banco errado: fomito_ensaio` |
| `<N_PEDIDOS>` sem preencher | `syntax error at or near "<"` |
| `<DATA_E_HORA_DO_GO>` sem preencher | `Marcador de texto sem preencher: data e hora do GO.` |
| `<NOME_DE_QUEM_AUTORIZOU>` sem preencher | `Marcador de texto sem preencher: nome de quem autorizou.` |
| Número errado (depois do Z2) | `Os números mudaram desde a fotografia aprovada: {…só contagens…}` |
| `--valendo` sem `--go`/`--quem` | o script para antes de conectar |

**Z2 pelo sistema** (desta vez pelos serviços, não por SQL): entrega #1138 cancelada ("Fim do ensaio (Z2)"); mesa 7 fechada em dinheiro → comanda #2217 (R$ 3,30 com o serviço); gaveta fechada com R$ 35,68 contados, **diferença 0**, e o dia fechou junto. "Nada aberto" = 0 nas quatro. "Conferir saldos" sem diferença; Visão geral = Relatórios = Total de vendas = R$ 526,48.

---

## 5. Fotografia antes × depois

| Item | Cópia inicial | Antes (aprovada) | Depois | Esperado (3.6) |
|---|---:|---:|---:|---|
| `pedidos` | 0 | 4 (2 concluídos, 2 cancelados) | **0** | 0 |
| `comandas` | 2 | 5 (#2213 a #2217, R$ 248,49) | **0** | 0 |
| `caixas` (turnos) | 2 (1 aberto, `nova`) | 2 (0 abertos) | **0** | 0 |
| `caixa_sessoes` | 2 (1 aberta) | 2 | **0** | 0 |
| `caixa_movimentos` | 11 | 25 (venda 18 ativas R$ 529,48 e 5 canceladas; **taxa 2**, R$ 1,10) | **0** | 0 |
| `caixa_repasses` / `anexos` / `meses` | 0 / 0 / 0 | 0 / 0 / 0 | 0 / 0 / 0 | 0 |
| `avaliacoes` | 10 | 10 | **0** | 0 |
| `convenio_pagamentos` | 0 | 1 | **0** | 0 |
| `caixa_auditoria` | 23 | 39 (forma 1, movimento 30, sessão 8) | **2** (forma 1 + `zerar` 1) | a que fica + 1 |
| `caixa_contas` | 4 | 4 | 4 (cadastro igual sem o saldo) | antes − histórico (0) |
| Soma dos saldos | R$ 455,00 | R$ 528,38 (gaveta 35,68; banco 463,80; maquininha 28,90) | **R$ 0,00** | 0 |
| Saldo × movimentos | 0 | 0 | 0 | 0 |
| `caixa_marcos` | 6 | 6 | **7** (+ `caixa_zerado_v1`) | antes + 1 |
| `perfis` | 4 | 4 (Atendente 1 pessoa, Gerente 0, Caixa 0, Cozinha 1) | 4 (iguais) | igual |
| `formas_pagamento` | 7 (5 ativas) | 7 (crédito 1,99% + R$ 0,50, 30 dias) | 7 (iguais) | igual |
| `usuarios` | 5 | 6 | 6 | igual |
| `clientes` | 5 (1 convênio) | 6 (2 convênios) | 6 (iguais) | igual (B) |
| `loja` | versão 338 | versão 341 (serviço 10% incluso, 4 produtos sem cozinha) | 341 (igual) | igual |
| `mesas` / `caixa_categorias` / `imagens` / `estoque_itens` | 13 / 29 / 3 / 35 | iguais | iguais | igual |
| `wa_auth` | 0 | 0 | 0 | não tocada |
| Convênio: em aberto / crédito a favor | R$ 0,00 / — | R$ 0,00 / **R$ 3,00** (1) | **R$ 0,00 / R$ 0,00** | R$ 0,00 |
| Próximo pedido / comanda | #1135 / #2215 | #1139 / #2218 | **#1001 / #2001** | #1001 / #2001 |
| Índices da versão final | 10 de 10 | 10 de 10 | 10 de 10 | existem |
| Tabelas fora do roteiro | nenhuma | nenhuma | nenhuma | nenhuma |

Saída do bloco (valendo): `DELETE` 0/25/0/2/0/38/2/10/1/5/4, `UPDATE 3` (saldos), `DELETE 0` (sem histórico), 2× `ALTER SEQUENCE`, 2× `INSERT`; resumo `pedidos 0 · movimentos 0 · caixas 4 · soma_saldos 0 · clientes 6 · wa_auth 0`.

---

## 6. Primeiro dia depois do zerar

| Passo | Resultado |
|---|---|
| Abrir a gaveta com R$ 150,00 **sem motivo** | 400 "Gaveta do balcão deveria ter R$ 0,00: informe o motivo da diferença." ✅ |
| Abrir com o motivo "Início da operação" | dia novo (turno #4) **com `contabilidade = 'nova'`**, gaveta R$ 150,00 (ajuste de abertura) ✅ |
| **Frente**: 1 Heineken zero + 1 água = R$ 12,00 em dinheiro (recebido R$ 20,00) | **pedido #1001** ✅ |
| Pedido de retirada (painel): 2 Hambúrgueres, até pronto | #1002, R$ 29,98 ✅ |
| Mesa 3 (1 Hambúrguer + 2 águas, com serviço), fechada em Pix | **comanda #2001**, R$ 23,09 ✅ |
| **Receber juntas**: #1002 + mesa 4 (1 Heineken zero) = R$ 39,88, crédito R$ 20,00 + dinheiro | comanda #2002; taxa R$ 0,90 ✅ |
| "Conferir saldos" | `diferencas: []` ✅ |
| Visão geral (hoje) × Relatórios × Total de vendas | **R$ 74,97** nos três; 4 pedidos; serviço R$ 3,00 = relatório; taxa R$ 0,90 = lançada; descontos e cancelados 0 ✅ |
| Fechar o dia (gaveta contada R$ 181,88, diferença 0) | fechamento do dia com vendas R$ 74,97 (Pix 23,09 · crédito 20,00 · dinheiro 31,88); saldos sem diferença ✅ |

### 6.1 O dia da loja

O ensaio rodou de madrugada: a Visão geral "hoje" e os dois dias ficaram no **dia da loja 06/12** (a virada é de madrugada, commit `a434519`). Na noite da publicação, o primeiro dia real deve ser aberto depois da virada para nascer com a data certa.

### 6.2 O texto do GO gravado

O marcador `<DATA_E_HORA_DO_GO>` foi gerado pelo `date` do Git Bash com `TZ=America/Sao_Paulo`, que ali não tem a base de fusos e devolveu a hora **UTC**: o marco do ensaio guarda "07/12/2026 **05:54** (GO do ensaio)", mas o GO foi às **02:54** de Brasília (o `em` do marco está certo: 02:54:31). O registro do ensaio não foi corrigido no banco. **No dia: escrever a data e a hora do GO à mão, em Brasília**, sem gerar pelo terminal.

---

## 7. O que sobra de propósito (Z8)

Conferido igual antes e depois (`conferir-depois.cjs`, itens 9). Tudo o que o teste com a equipe mexer nisto continua depois do zerar:

| O quê | No ensaio ficou | Conferir no Z2 e no Z8 |
|---|---|---|
| Taxa, taxa fixa, prazo e caixas de cada forma | crédito 1,99% + R$ 0,50, 30 dias corridos | voltar ao que o dono quer para o 1º dia |
| Serviço da mesa (`config.mesa.servico`) e modo da taxa (`config.caixa.taxaModo`) | ligado, 10% incluso · `lancar` | serviço desligado até os aparelhos atualizados (D14) |
| Perfis | Atendente, Gerente, Caixa, Cozinha (com as permissões da subida) | perfis criados ou mexidos no teste |
| Pessoas | +1 ("Cozinha (ensaio)", perfil Cozinha) | pessoas de teste: tirar ou manter |
| Caixas e bolsas | 4, mesmo cadastro, saldo 0 | caixas e bolsas criados no teste |
| Clientes | +1 ("Conveniado (ensaio)") | só saem na opção C |
| Cadastro de convênio | o do teste continua **ativo** (limite R$ 100, dia 10), devendo R$ 0,00 e **sem o crédito** | desligar os convênios de teste |
| Cardápio (`loja`) | "Vai para a cozinha" desligado em 3 bebidas; versão 341 | o que o teste mudou no cardápio fica |
| Configurações | o bloco não toca na `loja` | tudo o que foi mexido em Configurações |
| Auditoria | a de forma (1 linha) + a linha `zerar` | — |
| `clientes.erros_senha` e `clientes.contato` | sem mudança | — |

**Nada não previsto sobrou** (nenhum movimento, sessão, pedido, comanda, pagamento de convênio, avaliação ou auditoria de movimento; nenhuma tabela fora do roteiro; os 10 índices ficaram vazios). **Nada não previsto sumiu**: o que saiu é o movimento. O único efeito que o roteiro ainda não dizia é o **crédito a favor** do convênio, que também vira R$ 0,00 (já acrescentado nas seções 1.4, 2.3, 3.3, 3.6 e na pergunta 4 do roteiro).

---

## 8. Ajustes feitos no roteiro (`ROTEIRO-CAIXA-ZERADO.md`)

O **bloco da seção 3.4 não mudou** (conferido byte a byte; o `test/roteiro-caixa-zerado.test.js` lê esse bloco e a linha do Z5, que também não mudou).
- **1.4:** linhas novas para `detalhes.taxa.parte`, o convênio com crédito (`estornoConvenio`), o perfil Cozinha (marco `permissoes_v3_perfil_cozinha`, sem linha no log) e o índice `comandas_aberta_em`.
- **2.3:** o marco v3 na lista dos marcos que ficam; o crédito a favor também vira R$ 0,00.
- **3.3:** marcos esperados com o v3; consulta do convênio com o desconto devolvido e o crédito a favor; 3 consultas novas do que sobra de propósito (formas, serviço e modo da taxa, perfis).
- **3.6:** crédito a favor R$ 0,00 e os 10 índices.
- **Z8:** aponta também para o resultado deste ensaio (perfis, pessoas e convênios de teste).
- **Seção 4:** "Resultado do ensaio final (07/12)".
- **Pergunta 4:** inclui o crédito a favor de conveniado.

## 9. Para o `PLANO-DE-PUBLICACAO.md` (não alterado aqui; sugestão)

1. **2.3 e 2.4:** registrar o que a `852f24c` acrescenta além da `da85504`: o marco `permissoes_v3_perfil_cozinha` (perfil Cozinha e `pedidos.valores` nos perfis que existem; roda uma vez, na mesma transação com `LOCK` em `caixa_marcos`) e o índice `comandas_aberta_em`.
2. **3.4, item 1:** o marco v3 **não escreve no log**; conferir pelo marco. **Item 10:** marcos + `permissoes_v3_perfil_cozinha`. **Item 13:** 10 índices (com `comandas_aberta_em`).
3. **3.1:** o `criar-banco-ensaio.cjs` agora recria com `--recriar` (só sem conexões no `fomito_ensaio`).
4. **D15 passo E antes do primeiro dia:** sem ele a Frente de caixa não vende (todos os produtos da cópia vão para a cozinha).
5. **Z2/Z8:** incluir pessoas, perfis e convênios de teste na lista do que fica.

## 10. O que não foi ensaiado aqui

- A cópia **fresca do Neon** (3.2 do plano): os números deste ensaio não são os do Neon (seção 1).
- O caminho de volta pelo backup (V4) e a troca de versão com o dia aberto (3.5 do plano).
- As telas no navegador: o uso foi pelos serviços e pelas rotas em processo.

**Estado final:** `fomito_ensaio` existe, zerado e com o primeiro dia simulado e fechado (marco `caixa_zerado_v1`; próximos números #1003 e #2003). `fomito` idêntico ao início. Nenhum servidor do ensaio ficou ligado (porta 3100 livre); o de desenvolvimento seguiu na 3000.
