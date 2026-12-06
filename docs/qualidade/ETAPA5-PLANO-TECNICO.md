# Etapa 5 · B1 · Formas de pagamento e taxas · plano técnico

Substitui `FASE-B1-PLANO-TECNICO.md`.

Base:
- decisões do dono em PLANO-CAIXA-E-CONFIGURACOES.md, seções 3, 6, 8 e 11 a 14;
- mockup ConfigCaixa;
- ganchos da Etapa 3: `formasDaFrente()` e `servicoDaMesa()`.

Estado de partida: `qualidade` em `340c860`.

## Princípios

- **Publicação neutra.** Depois da carga, nada muda até o dono configurar: taxa 0, prazo 0, caixa padrão "Caixa de quem recebe", serviço da mesa desligado, mesma taxa de entrega.
- **Um ponto só para o dinheiro.** A taxa da forma, o serviço e o prazo são gravados em `ponte.espelhar`, na mesma transação e com a mesma chave da venda (sufixos `:maq` e `:serv`). Assim valem para todos os canais, inclusive a Frente de caixa.
- **O histórico não é reescrito.** Pagamentos antigos guardam o código da forma como texto. O nome mostrado é o atual. O passado fica sem taxa e sem previsão.

## Como funciona hoje (resumo; mapeamento completo no relato do planejamento de 05/12)

- **Formas:**
  - 4 formas fixas no JSON do cardápio (`src/padrao/cardapio.json` ~447), editadas em Configurações › "Loja e entrega" (`painel.js` ~1856-1898) e salvas pelo `PUT /cardapio`;
  - `regras.FORMAS` (~92) e `conferirPagamento` (~99);
  - `movimentos.js` `FORMAS`/`GRUPOS`/`SQL_GRUPO` (~14-36), onde `vale` e `app` já existem;
  - `ponte.js` `PAPEL_DA_FORMA`, `destinoDoPagamento` (~220) e `outrosDoCaixa` (~279);
  - `contas.js` `RECEBE` (~29);
  - `sessoes.totais` (~119) e `revisao.RESUMO` (~28);
  - relatórios e exportações com listas fixas;
  - nas telas: `Fomito.formasAtivas` (`dados.js` ~20), `caixas-receber.js`, `compartilhado/js/caixa.js` `FORMAS`, `financeiro.js` `FORMAS_FIN`/`RECEBE_FIN`, e o garçom e o motoboy mostram até as formas desligadas.
- **Taxa de entrega:** já é única (`cardapio.lanchonete.taxaEntrega`, `loja.js` ~301).
- **Serviço da mesa:** não existe (`fecharComanda`, `taxa = 0`).
- **Categorias:** `taxa_cartao` já existe; "Comissão de app" existe, mas sem código.

## Desenho

1. **Tabela `formas_pagamento`** (não destrutiva)
   - Campos: `codigo` único, nome, descrição, ícone, ordem, `tipo` (dinheiro, crédito, débito, Pix, vale-refeição, vale-alimentação, app, convênio, outro), `grupo` gerado a partir do tipo, `ativa`, `canais[]` (online, balcão, entrega, mesa), `caixas[]`, `caixa_padrao` (nulo = "Caixa de quem recebe"), `taxa_bp` (319 = 3,19%), `taxa_fixa` (centavos), `prazo_dias` e `prazo_tipo` (corridos ou úteis).
   - Regras do cadastro:
     - o dinheiro é único e tem o código `dinheiro`;
     - o convênio é do sistema;
     - formas novas recebem o código `f<id>`, o que permite, por exemplo, "Crédito Cielo" e "Crédito Stone";
     - o tipo fica travado depois do primeiro uso;
     - não se apaga uma forma, só se desativa.
   - Carga única, com o marco `formas_b1`: as 4 atuais, `vale` ("Vale-refeição") e `app` ("Pago no app") desligadas, e o convênio. Os `caixas[]` vêm do `recebe` de hoje.
   - Cache em `src/formas.js` e dois espelhos, para as telas antigas e a versão anterior continuarem funcionando:
     - `cardapio.formasPagamento`;
     - `caixa_contas.recebe`.

     `salvarCardapio` deixa de gravar formas e taxa de entrega.
2. **Caixa de cada forma.** O caixa padrão sai de uma regra só:
   1. o padrão da forma, se estiver aberto;
   2. o caixa da pessoa, se estiver na lista da forma;
   3. um caixa sem dono;
   4. o primeiro da lista.

   Com mais de uma opção, o operador escolhe na hora.
3. **Contas pelo tipo.**
   - O crédito soma todas as formas de crédito (o mesmo vale para débito e Pix). Os vales entram à parte, só como informação. Também há uma divisão por forma.
   - `SQL_GRUPO` passa a vir do cadastro.
4. **Canais.** `formas.doCanal(canal, {antecipado})`:
   - cardápio online = online;
   - entrega e motoboy = entrega;
   - retirada, balcão e Frente de caixa = balcão;
   - garçom e conta de mesa = mesa.

   "Pago no app" só aparece em pagamento antecipado no painel. O servidor recusa uma forma fora do canal com 400.
5. **Taxa da forma e modo configurável** (`config.caixa.taxaModo = 'lancar' | 'relatorio'`, decisão do dono).
   - A taxa é `min(valor, round(valor × bp / 10000) + fixa)`.
   - A venda guarda a fotografia da taxa em `detalhes.taxa`.
   - No modo `lancar`, entra a saída "Taxa da maquininha · {ref}" (origem `taxa`, categoria `taxa_cartao`; no app, `comissao_app`), cancelada junto com a venda.
   - Correção na mesma forma usa a taxa da época. Em forma diferente, usa a taxa atual.
   - A devolução de outro dia continua bruta.
   - A conferência do fechamento continua bruta.
   - O relatório de formas mostra Bruto, Taxa e Líquido.
6. **Prazo e "A receber".**
   - A venda guarda a fotografia `detalhes.recebimento = {prazo, tipo, previsto}`. Para dias úteis, `somarDiasUteis` considera os feriados bancários nacionais.
   - `GET /financeiro/receber` mostra a linha da página Caixas ("A receber R$ X · próximo R$ Y em dd/mm") e o relatório.
   - Não muda saldo nem fechamento. A baixa fica para a fase E.
7. **Serviço da mesa.**
   - Configuração: `config.mesa.servico = {ativo, bp, modo: incluso|opcional}`.
   - Por comanda: `dados.servico = {aplicado, historico}`. Retirar ou incluir registra quem fez, sem pedir motivo.
   - Total = consumo + serviço. O desconto é calculado sobre esse total.
   - No fechamento, o serviço é dividido entre os pagamentos e lançado numa linha à parte (`:serv`, categoria `taxa_servico`).
   - Relatório "Serviço por garçom".
   - **Decisões do dono (05/12):**
     - o serviço vai para os garçons **na proporção do que cada um lançou**. O que o cliente pediu pelo QR vai para quem fechou a conta; se quem fechou foi o caixa, é dividido entre os garçons da mesa. Atendente e administrador não recebem;
     - com desconto, o **serviço diminui na mesma proporção** do consumo (o desconto é rateado entre consumo e serviço). Isso substitui a regra "o desconto sai primeiro do consumo" para o serviço; a taxa de entrega continua com a regra antiga.
8. **Taxa de entrega única.**
   - Nova aba **Entrega** (taxa e tempo estimado), salva por `PUT /loja/entrega`.
   - "Loja e entrega" vira **Funcionamento**.
   - `criarPedido` aceita `taxaVista` e responde 409 se a taxa mudou.
9. **Telas.**
   - Configurações › Caixa, conforme o mockup:
     - **Formas de pagamento:** tabela, "Como mostrar a taxa" e a edição de cada forma;
     - **Serviço da mesa**;
     - **Caixas:** "Formas que entram aqui".
   - Telas de pagamento por canal: Frente de caixa, Pagamento do pedido, garçom com serviço, motoboy, cardápio online e QR.
   - Os nomes passam a vir de `Fomito.formaPag`.

## Lotes (um commit cada)

| Lote | Conteúdo | Depende de |
|---|---|---|
| 0 | Juntar a produção e criar o teste de referência "publicação neutra" | – |
| 1 | Tabela, carga, cache e espelhos; `salvarCardapio` ignora formas e taxa | – |
| 2 | Servidor usando o cadastro: tipo e grupo, totais, padrão e lista, canal, relatórios | 1 e lote 2 da Etapa 3 |
| 3 | Taxa e modo (origem `taxa`, `:maq`, fotografia, correção, estorno, relatório) | 2 |
| 4 | Prazo e "A receber" | 3 |
| 5 | Entrega (`PUT /loja/entrega`, `taxaVista`) | 1 |
| 6 | Serviço no servidor (decisões acima) | lote 4 da Etapa 3 |
| 7 | Telas de Configurações | 3, 5, 6 e Etapa 4 |
| 8 | Telas de pagamento por canal | 2, 7 e lotes 6 e 7 da Etapa 3 |
| 9 | Telas do serviço, "A receber" e relatórios | 4, 6, 8 |
| 10 | Revisão independente, registro e roteiro | todos |

## Riscos

- **Dinheiro.**
  - Valores em centavos inteiros, com a taxa limitada ao valor.
  - A venda e as linhas `:maq` e `:serv` ficam na mesma transação e são canceladas juntas.
  - As partes do serviço precisam somar o valor exato.
  - Revisão independente obrigatória.
- **Relatórios antigos.** Os códigos não mudam, mas `vale` passa a se chamar "Vale-refeição". Conferir os lançamentos manuais com `vale` antes de publicar.
- **Fechamento.** Se a lista forma × caixas mudar com a sessão aberta, a tela avisa.
- **Publicação.** A carga é neutra.
  - Trocar o CHECK e criar a tabela travam a escrita por um instante: publicar fora do pico.
  - Voltar à versão anterior só com o dia fechado.
- **Garçom com o app antigo.** É recusado ao fechar a conta com serviço. Só ligar o serviço depois de atualizar os aparelhos.
- **Conflitos.** `servicos.js` e `ponte.js` também mudam na Etapa 3. Os lotes 2 e 6 vêm depois dos lotes correspondentes dela.

## A confirmar com o dono (lote 10b, revisão final)

**Quem mexe nas formas de pagamento e no modo da taxa.** A Etapa 4 deu "Configurações" (`tela.configuracoes`) a perfis que não são o administrador. A forma decide em qual caixa o dinheiro entra e quanto sai de taxa. Enquanto o dono não decidir, vale a opção mais segura:
- **Criar e editar formas de pagamento e mudar "Como mostrar a taxa": só o administrador.** A rota tem a guarda `admin` e o serviço confere de novo. A tela mostra a aba Formas de pagamento só ao administrador.
- **Serviço da mesa e Entrega:** continuam com `tela.configuracoes`.
- **Taxa fixa por venda:** no máximo R$ 10,00. Antes eram R$ 100,00.
- **"Formas que entram aqui" (Caixas, lote 10c):** só o administrador. `contas.salvar` responde 403 ao campo `formas` de quem não é administrador e ignora o `recebe` da tela antiga; na tela, a seção aparece só para o administrador.

Se o dono quiser liberar, basta trocar a guarda das quatro rotas (`/financeiro/formas` e `/financeiro/taxa-modo`) por `exigirPode('tela.configuracoes')`, a checagem em `formas.salvarForma` e em `taxas.definirModo`, e o `souAdmin()` da aba em `public/painel/financeiro.js`.
