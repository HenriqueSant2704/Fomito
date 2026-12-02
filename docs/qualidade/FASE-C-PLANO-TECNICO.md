# Fase C · Uma contabilidade só (plano técnico)

| | |
|---|---|
| Situação | proposta, aguardando aprovação do dono |
| Levantamento | 02/12/2026, feito só com leitura do código |
| Base | `3536b90` (suíte verde, 112 de 112) |

## Ideia central

Hoje cada pagamento é gravado **duas vezes**:

- no "caixa antigo": tabela `caixas`, com o JSON `dados.movimentos`;
- no "caixa novo": tabelas `caixa_*`, alimentadas pela ponte `src/caixa/ponte.js`.

A fase C deixa só o caixa novo. A tabela `caixas` passa a guardar só o **turno** (dia da loja aberto ou fechado).

Para não quebrar as telas de uma vez, o plano tem três peças:

- **Adaptador** (`src/caixa/pagamentos.js`): remonta, a partir de `caixa_movimentos`, a lista de pagamentos **no mesmo formato** do JSON antigo. As telas continuam funcionando enquanto a origem dos dados troca por baixo.
- **Marca por turno** (`dados.contabilidade = 'nova'`): só os turnos abertos depois da publicação usam a contabilidade única. O turno que estiver aberto na hora de publicar termina no caminho antigo.
- **Histórico preservado:** os turnos antigos continuam lendo o seu JSON. Nada é apagado e não há migração destrutiva. O dinheiro dos turnos antigos já foi copiado para o caixa novo na migração da fase 2.

## O que o caixa novo ainda não guarda (lacunas)

1. **Identidade do pagamento.** Uma entrega com taxa vira 2 linhas no caixa novo. Faltam um índice por comanda e a versão da correção calculada a partir do banco.
2. **Valores da conferência:** `recebido` e `troco`.
3. **Dados do pagamento:** `tipo` (mesa, entrega, balcão, venda rápida), `hora` e `cliente`.
4. **Histórico de correções:** antes e depois, quem, quando e o motivo, além do tipo de cancelamento (correção, desfeita ou estorno).
5. **Venda rápida:** o estoque que precisa voltar quando ela é desfeita.
6. **Venda paga com convênio:** ela não entra em caixa nenhum, mas aparece nas "Vendas do dia". É preciso ligá-la ao turno.
7. **Resumo do dia calculado pelo caixa novo,** separando venda, venda rápida e convênio recebido.
8. **Retrato do fechamento do dia e contagem de correções.**
9. **Telas que somam o JSON no navegador:** a tela de caixa do painel, o resumo do caixa e a comanda.

## Sequência (cada passo com a suíte verde)

| Passo | O que faz | Prova |
|---|---|---|
| **P0** | Teste de referência: um dia completo de operação, com o que o caixa antigo produz hoje | `test/fase-c-equivalencia.test.js` |
| **P1** | O caixa novo passa a gravar os dados que faltam (lacunas 1 a 5) e o tipo de cancelamento. Versão da correção vinda do banco. Índice por comanda | as linhas novas trazem os campos |
| **P2** | Adaptador `pagamentos.doTurno` / `porRef` / `daComanda` | adaptador = JSON antigo, comparados lado a lado |
| **P3** | Servidor lê do caixa novo: correção, desfazer venda rápida, redivisão, estorno, pagamentos da comanda, retrato do fechamento | testes atuais e o de referência |
| **P4** | Turno novo deixa de gravar no JSON (marca por turno). Convênio ligado ao turno | turno novo sem `movimentos`; o roteiro do P0 bate; turno antigo segue funcionando |
| **P5** | Tempo real: o painel recebe os pagamentos pelo adaptador e **deixa de receber os 30 fechamentos completos a cada 3 s**, que não são usados e são o maior peso. Página do dia: turno novo usa o adaptador, turno antigo usa o JSON | estado do administrador sem `fechamentos` |
| **P6** | Telas enxugadas uma a uma: comanda, resumo do caixa, agrupamento por caixa, "Pagamentos do dia" carregado só quando aberto | testes das funções puras e conferência do dono no navegador |
| **P7** (opcional) | Menos espera no pico: a trava do turno deixa de ser exclusiva para recebimentos | teste com dois recebimentos simultâneos |

## Remoções no fim

**Saem** depois que nenhum turno aberto estiver no caminho antigo:

- a gravação no JSON;
- funções sem uso (`bolsasDe`, `bolsasMotoboys`, `listarFechamentos`);
- a troca de nome de motoboy ou garçom no JSON;
- o envio dos `fechamentos` em tempo real.

**Ficam:**

- a tabela `caixas` como turno;
- `turno.js`, `exigirCaixa` e `juntarCaixa`;
- a migração da fase 2;
- a leitura do JSON para a página dos dias antigos.

## Riscos

- **Turno aberto na publicação:** resolvido pela marca por turno.
- **Correção com chave duplicada:** a versão precisa vir do banco (P1).
- **Totais do dia divergentes:** separar pela categoria do lançamento. O teste de referência protege.
- **Comanda com convênio:** não perder o telefone ao remontar os pagamentos, senão a dívida some do extrato do convênio.
- **Conflito de merge:** `servicos.js` e `painel/caixa.js` são os arquivos mais mexidos pelo desenvolvedor. Por isso os passos P1 a P5 vêm antes de mexer nas telas.
