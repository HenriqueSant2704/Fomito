# Caixa novo (plano do Lucas) · onde cada fase parou

Plano completo (Claude Doc): https://claude.ai/artifact/UipKqQj1wSSC4LdkXmu13Y
Instrução original do Lucas: módulo "Caixas e movimentações", seções 0 a 14 (critérios de aceite na 11, fases na 12).

## Ideia em uma frase

Cada lugar que guarda dinheiro é um **caixa com saldo próprio** (gaveta, cofre, conta Pix/banco, maquininha, bolsa de cada motoboy/garçom). Toda entrada e saída é um **movimento** com categoria; o saldo é sempre a soma dos movimentos ativos. Nada é apagado: lançou errado, cancela com motivo. Troco não aparece no caixa (fica só no pedido e na notinha).

## Decisões adotadas (Miguel, 01/12: "seguir pelas recomendações, ajustamos depois")

1. Cartão entra no caixa **Maquininha (a receber)**; quando a operadora paga, repasse para o banco e a taxa vira saída "Taxas de cartão e maquininha".
2. Cada **bolsa** (motoboy e garçom com pochete) vira um caixa do tipo Entregador, com abertura e fechamento; troco sai da gaveta por repasse e o dinheiro volta do mesmo jeito. Pix e cartão do motoboy vão direto para a conta e para a maquininha.
3. **Taxa de entrega** entra como movimento à parte, categoria "Taxa de entrega recebida".
4. Perfis: **atendente = operador**, **administrador = gerente e dono**.
5. Na virada, cofre, banco e maquininha começam em zero (o admin informa o saldo inicial quando quiser); a gaveta começa com o que ficou no último fechamento.
6. **Trava do mês** feita à mão pelo administrador (fase 3).
7. As 5 decisões padrão da seção 13 do Lucas ficam como estão.
8. Nomes simples nos botões: "Levar ao cofre" (sangria) e "Trazer troco" (suprimento), com o nome técnico pequeno.

## Trechos que vieram cortados no arquivo do Lucas (como foram preenchidos)

| Onde | Como ficou |
| --- | --- |
| Seção 3 ("Caixa com movimento nunca…") | Nunca é apagado, só desativado. Desativado não recebe movimento novo, mas continua no extrato e nos relatórios. |
| Seção 4 ("Edição: enquanto a sessão…") | Na sessão aberta (ou no mesmo dia, nos caixas sem sessão) edita descrição e categoria, com auditoria. Valor, forma ou caixa: cancela e lança de novo. Depois, só o administrador. |
| Seção 6 (6.2/6.3) | 6.2 durante a sessão: lançamentos ligados à sessão, "deveria ter" na hora. 6.3 fechamento: contado → ajuste se não bater. |
| Seção 7 (título) | "Repasse entre caixas". |
| Seção 8 ("O filtro escolhido fica lemb…") | O filtro fica lembrado por pessoa, no navegador. |

## Fases (5, adaptadas: a ligação com as vendas vem junto da troca)

| Fase | O que entra | Situação |
| --- | --- | --- |
| 1 · Base | Caixas, categorias, lançamento manual, cancelar, saldo na hora, auditoria, menu Caixa com subpáginas | **Feita no Teste (01/12)** |
| 2 · A troca | Sessão da gaveta (abertura/fechamento com ajuste, cédulas), sangria/suprimento/repasse, vendas + mesas + venda rápida + convênio entrando sozinhos, bolsas como caixas, correção = cancelar + lançar, migração dos fechamentos antigos; sai o caixa antigo | **Feita no Teste (01/12)** |
| 3 · Revisão | Revisar fechamento com versões; trava do mês; Fechamentos lendo as sessões | **Feita no Teste (01/12)** |
| 4 · Movimentações completas | Exportar CSV e PDF, anexo (foto do comprovante), filtros de vários caixas, sessão e comprovante | **Feita no Teste (01/12)** |
| 5 · Relatórios | Fluxo por categoria (diário/mensal), fluxo diário com gráfico, saldo por caixa numa data, sessões (sobras/faltas por pessoa), entradas por forma, descontos | **Feita no Teste (01/12)** |

## Fase 1: o que foi feito

**Servidor** (`src/caixa/`, rotas em `/api/financeiro/...`):
- `dinheiro.js`: centavos e datas no fuso de São Paulo (`dia()`, `periodo()` com hoje, ontem, mes, mes_anterior, personalizado).
- `categorias.js`: plano de contas do Lucas + Vendas no salão, Revenda, Recebimento de convênio. `codigo` = o sistema usa sozinho (renomeia, não desativa); `travada` = Repasse, Diferença de caixa, Saldo inicial, Estorno.
- `contas.js`: cria sozinho Gaveta do balcão (abre e fecha, atendente usa), Cofre, Conta Pix / Banco, Maquininha (campo `papel`). Cadastro com saldo inicial (vira movimento `saldo_inicial`; só muda enquanto não há outro movimento). Não desativa caixa com saldo nem os do sistema.
- `movimentos.js`: `gravar()` é a base de tudo (trava o caixa com `FOR UPDATE`, confere sessão aberta nos caixas que abrem e fecham, recusa saldo negativo, atualiza o saldo guardado, audita). `lancarManual` (chave de idempotência), `editar` (descrição e categoria), `cancelar` (motivo; repasse cancela os dois lados), `listar` (extrato com filtros, totais, saldo inicial/final e acumulado quando a sequência não quebra), `detalhe`, `conferir()` (saldo guardado × soma).
- `auditoria.js`: tabela `caixa_auditoria`.
- Tabelas novas no `schema.sql`: `caixa_contas`, `caixa_sessoes`, `caixa_categorias`, `caixa_repasses`, `caixa_movimentos`, `caixa_auditoria` (sessões e repasses já existem para a fase 2). A tabela antiga `caixas` continua mandando no caixa do dia.

**Telas** (`public/painel/financeiro.js` + CSS no fim de `painel.css`):
- Menu **Caixa** abre as subpáginas: Caixa do dia (o caixa de antes, sem a tabela de fechamentos), **Movimentações** (novo), **Fechamentos** (a tabela e a página do dia saíram do Caixa do dia), **Caixas e contas** (novo, só admin; abas Caixas e Categorias).
- Na fase 1 a Gaveta aparece com saldo R$ 0,00 e um aviso: o dinheiro dela continua no Caixa do dia até a fase 2. Ela não aparece em "Lançar" (abre e fecha, e ainda não tem sessão).

**Testes**: `npm test` (node:test). Os do banco usam um Postgres só de teste:
`DATABASE_URL_TESTE=postgres://usuario:senha@localhost/fomito_teste npm test`
(as tabelas do caixa novo são apagadas e recriadas). Cobertos na fase 1: critérios 1, 7, 8, 9, 10, 11 e o 12 no extrato, mais permissões do atendente e categorias. Faltam (fases seguintes): 2, 3, 4, 5, 6, 12 nos relatórios; 13 só vale com várias lojas no mesmo sistema.

## Fase 2: o que foi feito

**Ideia**: a tabela antiga `caixas` (JSON) continua sendo o TURNO e o registro das vendas (Fechamentos, notinhas, relatórios antigos leem dela). Todo dinheiro que passa por ela é espelhado no caixa novo na MESMA transação, por `ponte.espelhar()`, chamado dentro de `registrar()`. O saldo que vale agora é o do caixa novo (Gaveta, bolsas, Cofre, Banco, Maquininha).

**Servidor** (`src/caixa/`):
- `sessoes.js`: abrir/fechar a sessão de um caixa que abre e fecha (Gaveta e bolsas). Abertura: mostra o "deveria ter" (saldo), pede o contado; diferença = motivo obrigatório + `ajuste_abertura`. Fechamento igual, com `ajuste_fechamento` (depois dele o saldo = contado) e um gancho `antesDeFechar` (levar ao cofre, passar a bolsa para a gaveta). Uma sessão aberta por caixa (índice único). `dados.dia` = o dia da loja (data dos lançamentos).
- `repasses.js`: `repassar()` = dois movimentos ligados (saída na origem, entrada no destino, categoria Repasse). `repassarTela()` (rota `POST /api/financeiro/repasses`): admin entre quaisquer caixas; atendente só gaveta ↔ cofre. Idempotente por `chave`.
- `ponte.js` (o coração da fase 2): destino de cada pagamento (dinheiro → bolsa do motoboy/garçom com bolsa aberta, senão gaveta; pix → banco; crédito/débito → maquininha; convênio → nada, é a receber). Categoria pelo tipo (entrega = `venda_delivery` com a taxa à parte em `taxa_entrega`; comanda = `venda_salao`; balcão = `venda_balcao`; venda rápida = `revenda`; convênio recebido = `convenio`). Chave por pagamento `cx<turno>:<mov>:<versão>` (não lança duas vezes). Correção = cancela os lançamentos daquele pagamento e lança de novo (`substitui`). Bolsas: `abrirBolsa` (troco sai da gaveta por repasse), `conferirBolsa` (ajuste se não bater, "fica na bolsa" = troco que levou, o resto vai para a gaveta por repasse). `fecharGaveta` (cédulas, levar ao cofre). `resumoDoDia` alimenta a tela.
- `migracao.js`: roda UMA vez ao subir (marco `migracao_fase2` em `caixa_marcos`). Cada caixa antigo vira sessão da gaveta (e das bolsas) com as vendas; Pix/cartão de antes e as diferenças entre um fechamento e a próxima abertura vão para o caixa "Histórico do caixa antigo" (desativado no fim). Resultado: a Gaveta começa com o último contado, Cofre/Banco/Maquininha em R$ 0,00. Se der erro, o servidor sobe mesmo assim e loga.
- `servicos.js`: `abrirCaixa` (contado + motivo + bolsas), `fecharCaixa` (contado, cédulas, maquininha, levar ao cofre; recusa se tiver bolsa a conferir), `movimentoCaixa` (sangria/suprimento = repasse com o cofre; admin escolhe outro caixa), `trocoBolsa`, `fecharBolsa` (`fica`), `corrigirMovimento`, `redividirComanda`, `desfazerVendaRapida` e `juntarCaixa` passam pelo caixa novo. A conferência "disponível na gaveta" antiga saiu: quem manda é o saldo do caixa novo (não deixa ficar negativo).
- `estado.js`: `caixa.novo` (resumo do dia) para admin/atendente; motoboy e garçom recebem o saldo da própria bolsa.
- Renomear motoboy/garçom renomeia a bolsa dele.

**Telas**:
- Caixa do dia novo: status + botões (Venda rápida, Lançar despesa, Levar ao cofre, Trazer troco, Fechar), 4 números (Abriu com, Entrou, Saiu, Deveria ter agora), linha de vendas/Pix/cartão, bolsas em lista curta (A conferir / Conferida), últimas 5 movimentações (Ver todas leva a Movimentações no dia do caixa) e "Pagamentos do dia" recolhido (onde se corrige forma/valor).
- Janelas: Abrir caixa (deveria ter × contado, bolsas marcadas com o que já têm), Troco da bolsa, Conferir bolsa (deveria ter, contado, fica, vai para a gaveta), Levar ao cofre / Trazer troco, Fechar caixa (abriu/entrou/saiu/deveria ter, contado, cédulas opcionais que preenchem o contado, maquininha, motivo, levar ao cofre agora).
- Motoboy (aba Entregues) e garçom: só "Tem na bolsa" com o saldo.

**Testes**: `test/caixa-fase2.test.js` (critérios 2, 3, 5, 6, 9, 10 + abertura, bolsas, correção e migração). `npm test` roda os arquivos um de cada vez (`--test-concurrency=1`), porque usam o mesmo banco. Prints do dia simulado: `/mnt/project-files/caixa-fase2/`.

## Fase 3: o que foi feito

**Servidor** (`src/caixa/`, rotas em `/api/financeiro/...`):
- `revisao.js`: `listar` (GET `/sessoes`; `?turno=` devolve a gaveta daquele caixa do dia): cada fechamento da gaveta com abriu com, entrou, saiu (sem os ajustes e sem o que saiu depois de contar), deveria ter, contado, diferença, revisões e as bolsas conferidas enquanto ela estava aberta. `detalhe` (GET `/sessoes/:id`) com ajustes e auditoria. `revisar` (POST `/sessoes/:id/revisar`, só admin): novo `contado` (ou `diferenca`) + motivo obrigatório. Mês aberto: cancela o ajuste do fechamento e lança o certo na **data da sessão**, ligado por `substitui` (diferença zero = só cancela; não tinha = só cria). Mês travado: o passado não muda, entra um ajuste **hoje**, fora de sessão, com `detalhes.sessaoOriginal`. Cada revisão vira versão em `dados.revisoes` (antes, depois, quem, quando, motivo, ajustes) e `dados.contadoOriginal`, mais auditoria `revisar`. Recusa sessão aberta e revisão que deixaria o caixa negativo.
- `travas.js` + tabela `caixa_meses`: `travar` (só mês que já acabou e sem caixa aberto com o dia nele), `destravar` (motivo obrigatório), `listar`, `historicoMes`. `gravar()`, `estornar()` e `editar()` (movimentos.js) chamam `exigirAberto(data)`: nada com data em mês travado entra, sai ou muda. `gravar` ganhou `semSessao` (só o ajuste de revisão de mês travado).

**Telas** (`public/painel/fechamentos.js` + a lista e a página do dia em `caixa.js`; CSS no fim de `painel.css`):
- Fechamentos: cartão **Trava do mês** (admin; travar/destravar com motivo). Na tabela, "Dinheiro na gaveta" vem da sessão do caixa novo, com selos **Revisado** e **Mês travado**.
- Página do dia: cartão **Gaveta e bolsas** (abriu com, entrou, saiu, deveria ter, contado, resultado, motivo, o que foi ao cofre depois de contar) com **Revisar** (admin) e as versões. O topo e os números da gaveta usam a sessão (já com a revisão) e avisam quando foi revisado.
- Janela **Revisar fechamento**: deveria ter, contado atual, novo contado com o resultado na hora, motivos rápidos, aviso de mês travado.

**Testes**: `test/caixa-fase3.test.js` (critério 4 + trava do mês: 10 casos). Total: 40 passando. Prints: `/mnt/project-files/caixa-fase3/`.

## Fase 4: o que foi feito

**Servidor** (`src/caixa/`, rotas em `/api/financeiro/...`):
- `exportar.js`: `GET /movimentos/exportar?formato=csv|pdf&<o mesmo filtro da tela>`. Usa `movimentos.listar()` (até 20.000 linhas). Cabeçalho com loja, período, caixas, filtros aplicados (escritos por extenso), quem gerou e quando; no fim os totais (saldo no início/fim quando a tela também mostra). **CSV**: `;`, valor `1234,56` sem R$ e sem ponto de milhar, UTF-8 com BOM (acento certo no Excel), texto que começa com `= + - @` vira texto (não roda como fórmula). **PDF**: página HTML pronta para imprimir (A4 deitado) que abre a janela de impressão sozinha; "Salvar como PDF" no navegador. Sem biblioteca nova.
- `anexos.js` + tabela `caixa_anexos` (foto ou PDF guardados no banco, `bytea`): ligados ao movimento ou ao **repasse** (os dois lados mostram o mesmo). Vêm junto do lançamento manual (`anexos: [{ dados: "data:...", nome }]` no `POST /movimentos`) e do repasse (`POST /repasses`), na mesma transação, ou depois (`POST /movimentos/:id/anexos`). Aceita JPG, PNG, WEBP e PDF, confere o começo do arquivo, máximo 5 MB cada e 5 por lançamento. Abrir: `GET /anexos/:id` (confere se a pessoa vê o caixa). Tirar: `POST /anexos/:id/remover`, só admin, com motivo; continua guardado como "removido". Anexar e tirar vão para a auditoria. **Anexar vale até em mês travado** (não muda saldo).
- Caixa com **"Pedir comprovante"** (`caixa_contas.exige_comprovante`, em Caixas e contas): saída manual e repasse que sai dele só entram com comprovante.
- `movimentos.listar()`: filtro `comprovante=com|sem` (quebra a sequência do saldo, como os outros), conta de comprovantes por linha (`anexos`), lista de `sessoes` (dos caixas escolhidos, com movimento no período) para o filtro Sessão. `detalhe()` traz os comprovantes.

**Telas** (`public/painel/financeiro.js`, CSS no fim de `painel.css`):
- Movimentações: **Caixa** virou lista com caixinhas (um, vários ou todos); **Sessão** aparece quando os caixas escolhidos abrem e fecham; **Comprovante** (com/sem); botões **CSV** e **PDF** (exportam o que está na tela); clipe na linha que tem comprovante.
- Lançar entrada/saída e Repasse: campo **Comprovante** (tirar foto no celular ou escolher arquivo; a foto é diminuída no navegador). Fica obrigatório quando o caixa pede.
- Detalhe do movimento: **Comprovantes** (miniaturas que abrem em outra aba), **Anexar comprovante** e (admin) **Tirar um comprovante** com motivo; os tirados ficam recolhidos e o histórico mostra tudo.
- Caixas e contas: opção "Pedir a foto do comprovante nas saídas" e selo "Pede comprovante".

**Testes**: `test/caixa-fase4.test.js` (13 casos: comprovante no lançamento e no repasse, tipos e limites, anexar depois, tirar com motivo, permissão do atendente, caixa que pede comprovante, clique duplo com comprovante, filtros de vários caixas/sessão/comprovante, CSV com filtros e totais que fecham, CSV sem repasses, PDF escapado, atendente só exporta os caixas dele). Total: 53 passando. Prints e exemplos de CSV/PDF: `/mnt/project-files/caixa-fase4/`.

## Fase 5: o que foi feito

**Servidor** (`src/caixa/relatorios.js` e `src/caixa/relatorios-exportar.js`, rotas `GET /api/financeiro/relatorios/:tipo` e `GET /api/financeiro/relatorios/:tipo/exportar?formato=csv|pdf`, **só administrador**):
- Filtro comum: `caixas` (vazio = todos), `periodo` (padrão **mês atual**; hoje, ontem, mes, mes_anterior, personalizado com `de`/`ate`) e `ignorarRepasses` (**marcado** se não vier; `0` desmarca).
- `categorias` (10.1): `visao=dia` (uma coluna por dia, até 93 dias) ou `visao=mes` (até 36 meses). Entradas e saídas por grupo e categoria (pelo sentido do movimento), resultado, saldo no começo e no fim de cada coluna.
- `diario` (10.2): um item por dia (inclusive os parados), entradas, saídas, resultado e saldo no fim do dia; menor e maior saldo.
- `saldos` (10.3): `data` (padrão hoje, não aceita futuro); saldo de cada caixa no fim do dia e o saldo agora. Desativado só aparece se teve movimento.
- `sessoes` (10.4): sessões (gaveta e bolsas) com o dia no período: abriu com, deveria ter, contado, diferença, motivo, revisões. Sobras e faltas **por pessoa**: na bolsa conta o dono; na gaveta, quem fechou (contou). Bolsa fechada sozinha e vazia não conta.
- `formas` (10.5): entradas ativas por forma; o que entrou sem forma (saldo inicial, ajustes, repasses quando não escondidos) aparece à parte, por origem, para o total bater com o fluxo por categoria.
- `descontos`: vendas com "Cobrar outro valor" (item 20): pedido, cobrado, diferença, motivo e quem cobrou (um pagamento dividido em lanche + taxa conta uma vez).
- **A conta sempre fecha**: saldo no início + entradas − saídas (+ repasses) = saldo no fim. Com todos os caixas o repasse soma zero; com só alguns caixas e repasses escondidos, o que entrou ou saiu por repasse vira uma linha própria ("Repasses entre caixas"), então o saldo nunca muda com o "Ignorar repasses".
- Exportar: o mesmo molde da fase 4 (CSV com `;`, vírgula, BOM; PDF = página de impressão A4 deitada). O PDF do fluxo diário leva o gráfico do saldo.

**Telas** (`public/painel/relatorios.js`, CSS no fim de `painel.css`): subpágina **Relatórios** no menu Caixa (só admin), com abas Fluxo por categoria, Fluxo diário, Saldo numa data, Sessões e fechamentos, Formas de pagamento e Descontos. Filtros: caixas (um, vários, todos), período, colunas por dia/mês, "Ignorar repasses entre caixas" (marcado) e CSV/PDF. Topo com a conta "início + entradas − saídas = fim". Fluxo por categoria com a coluna das categorias parada ao rolar para o lado. Fluxo diário com gráfico (linha do saldo + barra do resultado do dia; passando o mouse mostra o dia). O filtro fica lembrado por pessoa no navegador.

**Testes**: `test/caixa-fase5.test.js` (11 casos: critério 12 em todos os relatórios, por coluna, com e sem repasses, todos/um/vários caixas; critério 6 nos relatórios; critério 7 com o último dia do mês; saldo numa data; sessões; formas = total de entradas; descontos; CSV/PDF de todos). Total: 64 passando. Prints: `/mnt/project-files/caixa-fase5/`.

## Pendente do Miguel (decidido pela recomendação; confirmar quando puder)

- (fase 5) Relatórios só para o **administrador**. Liberar algum para o atendente (ex.: Sessões)?
- (fase 5) Nas sobras e faltas, quem responde é **quem fechou a gaveta** (e o dono, na bolsa). Ou deve ser quem abriu?
- (fase 5) O saldo inicial cadastrado entra como entrada ("Do sistema · Saldo inicial") no período em que foi lançado. Esconder dos relatórios?

- (fase 4) Comprovante fica opcional em todos os caixas. Ligar "Pedir comprovante" em algum (ex.: Cofre, nas retiradas)?
- (fase 4) Só o administrador tira um comprovante (com motivo, e ele continua guardado). O atendente anexa no que é do dia.
- (fase 4) O PDF é a página de impressão do navegador ("Salvar como PDF"), sem arquivo .pdf pronto. Basta assim?

- Cartão na "Maquininha (a receber)" ou direto no banco?
- Bolsas como caixas próprios?
- Taxa de entrega em categoria própria? O 3 Irmãos paga o motoboy por entrega (vira despesa "Entregadores e motoboys")?
- Saldo inicial real do cofre e da conta do banco do 3 Irmãos.
- Perfil "Gerente" separado do dono, ou o administrador basta?
- (fase 2) O Cofre começa em R$ 0,00: "Trazer troco" é recusado até cadastrar o saldo inicial do cofre (Caixas e contas) ou levar algo ao cofre antes.
- (fase 2) Pix e cartão de ANTES da troca ficaram no caixa "Histórico do caixa antigo" (desativado), para o Banco e a Maquininha começarem do zero. Ele ainda entra no total de "Todos os caixas" em Movimentações; esconder dali?
- (fase 2) O dinheiro da bolsa agora VOLTA para a gaveta na conferência (fica na bolsa só o troco que levou, dá para mudar na hora). Antes ele só era "conferido".
- (fase 2) Troco padrão da gaveta para o dia seguinte: hoje fica o que sobrar depois de "levar ao cofre". Querer um valor fixo (ex.: R$ 200) sugerido?
- (fase 3) Revisar fechamento ficou só para o **administrador**. O atendente vê as revisões mas não revisa. Quer liberar para o atendente?
- (fase 3) Só dá para travar mês que **já acabou**. A trava é manual (não trava sozinho no dia 5, por exemplo). Quer uma trava automática?
- (fase 3) Revisão que deixaria a gaveta negativa é recusada (ex.: a sobra já foi levada ao cofre). Aí é preciso cancelar antes o repasse. Ok assim?

## Página Fechamentos reorganizada (01/12, pedido do Miguel)

- Servidor: `GET /api/caixa/fechamentos?periodo=7dias|30dias|mes|mes_anterior|personalizado&de=&ate=` (padrão 30 dias, sem a lista de movimentos) e `GET /api/financeiro/sessoes` aceita o mesmo período (dia da loja). `periodo()` ganhou `7dias` e `30dias`. Teste: `test/fechamentos-lista.test.js`.
- Tela (`public/painel/fechamentos.js`, seção 6): filtros no padrão de Movimentações (período; resultado Bateu / Com diferença / Faltou / Sobrou; onde conferiu gaveta / maquininha / bolsas; quem fechou; bolsa de; dia da semana; diferença a partir de R$; ordenar; buscar; marcas: correção de pagamento, revisado, observação, desconto, maquininha não conferida, dias juntos, mês travado). Números do topo (fechamentos, vendido, faltas e sobras clicáveis, resultado), lista uma linha por dia com faixa vermelha (faltou) ou amarela (sobrou), meses separados, CSV da lista filtrada. Trava do mês foi para o fim da página. O filtro fica lembrado por pessoa no navegador.

## Caixas do restaurante (01/12, pedido do Miguel, só no Teste)

- **Cadastro** (Caixa › Caixas e contas): o restaurante cria, edita e exclui os caixas. Loja nova começa com "Caixa 1" e "Cofre". Cada caixa diz o que recebe (dinheiro, cartão, Pix), quem usa (pessoas da equipe), para onde vai o cartão/Pix no fechamento, se abre e fecha e se o atendente vê. Excluir caixa com movimento = desativar (dá para reativar).
- **Abrir e fechar cada caixa** (Caixa › Caixa do dia): um cartão por caixa. "Abrir caixas" abre um ou vários, cada um com o valor contado e troco com origem (ex.: do Cofre). Fechar é por caixa: conta o dinheiro, confere a maquininha, leva a sobra para um destino escolhido. "Passar dinheiro" entre caixas sempre com origem e destino. O dia da loja abre com o primeiro caixa aberto e fecha quando o último fecha. Bolsas e fechamento conjunto saíram.
- **Fechamentos**: uma linha por fechamento de caixa, com filtro por caixa (além dos filtros de antes). A página do dia lista cada caixa.
- **Escolher o caixa ao receber**: balcão (venda rápida, pagamento de pedido, convênio, retirada), garçom (fechar conta, cada pagamento) e motoboy (finalizar entrega) escolhem em qual caixa entra. Vem marcado o caixa da pessoa; senão um caixa sem dono; senão o primeiro. Regra em `public/compartilhado/js/caixas-receber.js` (servidor e navegador). Garçom e motoboy veem "Seu caixa" com dinheiro, cartão e Pix.
- Corrigir pagamento também troca o caixa.
- Prints: `/mnt/project-files/caixas-restaurante/`.
