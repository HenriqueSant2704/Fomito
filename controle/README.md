# neorq Controle

Sistema só do Miguel e do Lucas para gerir a neorq inteira: clientes, cobrança, ganhos, gastos e investimentos de todos os sistemas (Fomito, SocietyClub e os próximos).
Fica nesta pasta, mas é **outro sistema**: tem hospedagem e banco próprios, separados de todos os clientes. Nasceu como o controle de mensalidades do Fomito; por isso a tabela dos clientes ainda se chama `restaurantes`.

## Vários sistemas (24/12)

- **Sistemas** (tabela `sistemas`): nome, como chama o cliente (restaurante, clube), começo do número da fatura (`FOM`, `SOC`), mensalidade sugerida e texto do lembrete. Fomito e SocietyClub já vêm prontos; os outros se criam na tela Sistemas ou em Novo cliente › Outro sistema.
- **Cliente** (`restaurantes.sistema_id`): quem já existia ficou no Fomito. `externo_id` é o número dele no outro sistema, quando há ligação.
- **Ligação com o outro sistema** (`src/ligacao.js`): cria, suspende, libera e troca a senha do administrador lá. Liga com as variáveis `<CODIGO>_URL` e `<CODIGO>_CHAVE`. Contrato e como ligar um sistema novo: `docs/ligacao-sistemas.md`.
- **Ganhos** (tabela `ganhos`): o que entra fora da mensalidade, como implantação. **Investimento** é um gasto com a marca `investimento`.
- **Resultado por sistema** = o que entrou menos gastos e investimentos dele. O que não é de um sistema só fica em neorq (geral). A **sobra é uma só**, da empresa inteira, e é ela que se divide entre os dois (decisão do Miguel, 24/12).
- Marca: o Controle usa a da neorq; o cliente do Fomito continua vendo a do Fomito.
- O banco só ganhou tabelas e colunas: a versão anterior do código continua funcionando com ele.

## As telas (24/12)

Quatro partes no menu: **Início** (`public/inicio.js`: a sobra do mês, o caminho do dinheiro e o que precisa de vocês), **Clientes**, **Cobrança** (quadro do mês, comprovantes e lembretes) e **Dinheiro** (`public/gastos.js`). Sistemas e Regras ficam embaixo. `Ctrl K` abre a busca (`public/busca.js`).
O mês escolhido no Início é o mesmo do Dinheiro. As cores são as três da logo: menu grafite, topo roxo ("palco") e folha branca; vermelho só para o que venceu ou deu errado. São montados no `render()` de `public/app.js`; as cores ficam no começo de `public/estilo.css`. Os movimentos só acontecem ao trocar de tela ou de mês e param para quem pediu menos movimento no aparelho.

## Como ele se liga aos restaurantes

1. Ao cadastrar um restaurante aqui, o controle gera uma **chave** só dele (aparece uma vez).
2. No painel do restaurante, o administrador cola a chave em **Configurações › Financeiro** e toca em Conectar.
   No 3 Irmãos ela fica no servidor (`CONTROLE_CHAVE`), que vale mais do que a do painel. `CONTROLE_URL` só é preciso para usar outro endereço do controle.
3. A página **Mensalidade** do painel do restaurante pede ao controle as faturas daquele restaurante e envia o comprovante para cá.
   Quem pede é o servidor do restaurante, nunca o navegador. Cada chave só enxerga as faturas do próprio restaurante.

Endereços que o restaurante usa (cabeçalho `Authorization: Bearer <chave>`). `/api/cliente/...` responde igual e serve para sistemas com um servidor por cliente; o sistema que atende vários clientes (SocietyClub) usa `/api/sistema/...`, em [docs/ligacao-sistemas.md](docs/ligacao-sistemas.md); `/api/restaurante/...` **não pode mudar**, porque os restaurantes no ar dependem dele:

| Pedido | O que faz |
|---|---|
| `GET /api/restaurante/mensalidade` | Dados do plano, Pix e faturas (mais nova primeiro) |
| `POST /api/restaurante/faturas/:id/comprovante` | Envia o comprovante (`nome`, `tipo`, `arquivo_base64`, `data_pagamento`, `observacao`); a fatura fica Em análise |
| `GET /api/restaurante/faturas/:id/comprovante` | Devolve o arquivo do comprovante |

Situações: `em_aberto`, `vencida`, `em_analise`, `paga`. Respostas de erro: 401 chave errada, 404 fatura de outro, 409 já paga ou em análise, 413 arquivo acima de 8 MB.

## Regras (mudam na tela Regras da cobrança)

- Vence todo dia 5. A fatura aparece para o restaurante 20 dias antes; o aviso ao entrar no painel começa 10 dias antes.
- Sem juros nem multa. Depois do vencimento fica só "Vencida".
- Lembrete: 1 dia depois do vencimento, depois a cada 3 dias, no máximo 4 vezes. O botão Lembrar abre o WhatsApp com a mensagem pronta.

## Fatura lançada à mão, editar e cancelar

- **Lançar fatura** (`POST /api/restaurantes/:id/faturas` com `referencia`, `valor`, `vencimento`, `nota`): cria a fatura de um mês sem esperar a automática. Só existe uma fatura por restaurante e mês; se o mês já tem fatura (que não esteja cancelada), responde 409 com `fatura_id`. A automática usa `ON CONFLICT DO NOTHING`, então nunca cria outra para o mês lançado à mão. Fica marcada `origem = 'manual'`.
- **Editar** (`PUT /api/faturas/:id`): valor, vencimento e anotação, só de fatura em aberto. Depois de editada vira manual e não muda mais quando o valor do restaurante muda.
- **Cancelar** (`POST /api/faturas/:id/cancelar` com `motivo`): só em aberto. Some para o restaurante, a automática não recria; lançar o mês de novo reaproveita a fatura cancelada.

## Cancelar e reativar restaurante

- **Cancelar** (`POST /api/restaurantes/:id/cancelar` com `motivo` e `cancelar_vencidas`): sai dos ativos e não gera mais faturas. Pagas e em análise ficam; as em aberto que ainda não venceram são canceladas junto (`cancelada_junto`); as vencidas continuam a cobrar, a não ser com `cancelar_vencidas: true`.
- **Reativar** (`POST /api/restaurantes/:id/reativar` com `desde` = AAAA-MM): volta a cobrar a partir desse mês (`cobrar_desde`); os meses em que ficou cancelado não viram fatura, e as canceladas junto desse mês em diante voltam a valer.
- Editar os dados não muda mais se o restaurante está ativo.

## Cancelar fatura paga (17/12)

Na fatura paga, "Cancelar fatura paga": para pagamento de teste ou lançado por engano. Pede o motivo e a senha de quem está entrado. Os valores saem do total recebido, a fatura some da página do restaurante e a cobrança automática não cria outra do mesmo mês (dá para lançar o mês de novo à mão). Fatura em análise não cancela: confirme ou recuse antes.

## Atualiza sozinho (17/12)

A tela busca as novidades a cada 20 segundos e ao voltar para a aba. Comprovante novo mostra um aviso ("Chegou comprovante de ...") e o número de comprovantes esperando aparece na aba do navegador, ex.: "(2) neorq · Controle". Não atualiza com janela aberta, enquanto alguém digita ou na tela Regras da cobrança.

## Marcar como paga por vocês (17/12)

Na fatura em aberto ou vencida, "Marcar como paga": para quando o restaurante pagou e esqueceu de mandar o comprovante. Confira no extrato do banco, anexe o comprovante (obrigatório, foto ou PDF de verdade, até 8 MB), a data em que o Pix caiu (não pode ser no futuro) e, se quiser, uma anotação. A fatura fica Paga na hora, com "lançado por <nome>" no histórico, e o restaurante vê Paga e o comprovante. Fatura em análise continua com Confirmar.

## Dia do vencimento de cada restaurante (17/12)

Em Editar restaurante, "Dia do vencimento" (1 a 28). "Padrão" segue o dia das Regras da cobrança. Mudar o dia vale só para as faturas que ainda vão nascer: as que já apareceram continuam com a data delas. A fatura nova continua aparecendo X dias antes (regra "A fatura aparece"), contados do dia novo. O painel do restaurante mostra "Todo dia N" com o dia dele.

## Segurança (varredura de 17/12)

- Login: 5 tentativas erradas por nome (e 20 por endereço) a cada 15 minutos, contadas antes de conferir a senha. Várias tentativas ao mesmo tempo não passam da trava.
- Trocar a própria senha derruba as sessões antigas (em outros aparelhos). A tela onde a senha foi trocada continua entrada.
- Trocar o Pix (tipo, chave ou nome da conta) em Regras da cobrança pede a senha de quem está entrado, e fica anotado no registro do Render.
- Comprovante: só foto (JPG, PNG, WEBP) ou PDF de verdade (os primeiros bytes do arquivo são conferidos) e data do pagamento que não seja no futuro. A foto abre isolada no controle.
- Valores acima de R$ 100.000 e datas que não existem são recusados com mensagem.
- O controle não confere o banco: antes de clicar em Confirmar, conferir o Pix no extrato da conta.
- Ao confirmar, dá para acertar o **dia em que o dinheiro caiu** (já vem o que o cliente informou): é esse dia que decide o mês do ganho.
- Datas só de 2020 em diante e valores no formato 200, 200,50 ou 1.234,56 (24/12, varredura): o que não der para entender é recusado, nunca adivinhado. `test/pagamentos.test.js` compara 300 lançamentos misturados com uma conta feita por fora.

## Dinheiro (23/12, com ganhos e investimentos desde 24/12)

Tela para saber quanto entra, quanto sai e quanto sobra para o Miguel e para o Lucas em cada mês.

- **Valor certo** (ex.: domínio, R$ 40 por ano): todo mês, a cada 3 ou 6 meses, todo ano ou uma vez só. As cobranças entram sozinhas na data. Mudar o valor vale para os próximos; os que já entraram se corrigem um por um.
- **Valor que varia** (ex.: Neon, Render): vocês anotam cada cobrança em "Anotar valor". Mês que acabou sem valor aparece em "Falta anotar" (se não cobraram nada, anote 0). "Costuma dar" só serve para a previsão do mês.
- **Entrou** = mensalidades pagas, no mês em que o dinheiro caiu (data do pagamento), não no mês da fatura, mais os ganhos avulsos.
- **Gasto anual**: conta 1/12 em cada mês (padrão) ou inteiro no mês da cobrança. Muda em "Mudar a divisão" e vale para todos os meses.
- **Divisão**: metade para cada (padrão). A divisão nova vale do mês escolhido em diante. Quem paga um gasto do bolso (ou no cartão dele) recebe esse valor de volta, além da parte dele.
- **A pagar e pago**: toda cobrança entra "a pagar", porque no cartão de crédito só se paga no mês seguinte. "Marcar como pago" guarda o dia, o valor que saiu de verdade, quem pagou e o comprovante (opcional). A sobra conta o gasto no mês da cobrança, pago ou não; "Pago de verdade no mês" conta só o que já foi pago, no dia do pagamento.
- **Anexo** (opcional) em cada cobrança: a nota ou o print da cobrança, foto ou PDF de verdade, até 8 MB. Dá para pôr ao cadastrar ou anotar, ou depois em "Anexar", e trocar ou tirar em "Corrigir".
- **Encerrar** para de contar e guarda o que já foi cobrado. **Excluir** tira o gasto de todos os meses (fica guardado no banco, com quem excluiu).

As contas ficam em `src/gastos.js` (em centavos, sem ler o banco na função `calcular`), as gravações em `src/gastos-api.js` e a tela em `public/gastos.js`. Os restaurantes não recebem nada disso.

## Hospedagem

Desde 22/12/2026 fica no Oracle (serviço `fomito@financeiro`, na máquina fomito-sistema) e se atualiza sozinho quando a `sistema-real` muda: ver `oracle/LEIA.md`. O do Render está pausado; os passos abaixo ficam para referência.

- New › Web Service › repositório do Fomito
- Root Directory: `controle` · Build: `npm ci --omit=dev` · Start: `npm start` · Health Check Path: `/saude`
- Variáveis: `DATABASE_URL` (banco novo no Neon), `JWT_SECRET` (Generate), `ACESSOS` (`Miguel:senha;Lucas:senha`), `TZ=America/Sao_Paulo`, `NODE_ENV=production`
- As tabelas são criadas sozinhas ao ligar, sem apagar nada.

## Rodar no computador

```
cd controle
npm install
copie .env.example para .env e preencha
npm run dev        (abre em http://localhost:3100)
npm test           (precisa de um Postgres local de teste; nunca use o Neon)
```
