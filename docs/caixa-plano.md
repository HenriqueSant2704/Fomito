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
| 2 · A troca | Sessão da gaveta (abertura/fechamento com ajuste, cédulas), sangria/suprimento/repasse, vendas + mesas + venda rápida + convênio entrando sozinhos, bolsas como caixas, correção = cancelar + lançar, migração dos fechamentos antigos; sai o caixa antigo | A fazer |
| 3 · Revisão | Revisar fechamento com versões; trava do mês | A fazer |
| 4 · Movimentações completas | Exportar CSV e PDF, anexo (foto do comprovante) | A fazer (filtros e saldo já feitos na fase 1) |
| 5 · Relatórios | Fluxo por categoria (diário/mensal), fluxo diário com gráfico, saldo por caixa numa data, sessões (sobras/faltas por pessoa), entradas por forma, descontos | A fazer |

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

## Fase 2: por onde começar

Pontos do código antigo que passam a gravar no caixa novo (todos em `src/servicos.js`, usando `gravar()` dentro da mesma transação):
- `abrirCaixa` / `fecharCaixa` / `juntarCaixa` → sessão da Gaveta (`caixa_sessoes`), ajuste de abertura/fechamento (categoria `diferenca`). `exigirCaixa` passa a olhar a sessão da gaveta.
- `registrar()` (pagamentos de entrega, mesa e balcão) → movimento `venda` no caixa da forma: dinheiro → gaveta ou bolsa; pix → banco; crédito/débito → maquininha; convênio → nada (é a receber). Categoria pela origem (`venda_delivery`, `venda_salao`, `venda_balcao`) e a taxa de entrega à parte (`taxa_entrega`). Idempotência pelo pedido/pagamento.
- `vendaRapida` / `desfazerVendaRapida` → `revenda`; desfazer = cancelar.
- `movimentoCaixa` (sangria/suprimento) → repasse gaveta ↔ cofre.
- `trocoBolsa` / `fecharBolsa` → caixa da bolsa (papel `bolsa`, `pessoa`), repasse do troco e do acerto.
- `corrigirMovimento` / `redividirComanda` → cancelar + lançar de novo, ligados por `substitui`.
- Convênio recebido (`receberConvenio`) → `convenio` no caixa da forma.
- Pedido cancelado depois de pago → `estorno`.
- Migração única dos fechamentos antigos (`caixas` fechados) para sessões + movimentos.
- Telas: Caixa do dia novo (Abriu com, Entrou, Saiu, Deveria ter agora; bolsas em lista curta; últimas 5 movimentações), celular do motoboy/garçom só com o saldo da bolsa.

## Pendente do Miguel (decidido pela recomendação; confirmar quando puder)

- Cartão na "Maquininha (a receber)" ou direto no banco?
- Bolsas como caixas próprios?
- Taxa de entrega em categoria própria? O 3 Irmãos paga o motoboy por entrega (vira despesa "Entregadores e motoboys")?
- Saldo inicial real do cofre e da conta do banco do 3 Irmãos.
- Perfil "Gerente" separado do dono, ou o administrador basta?
