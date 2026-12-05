# Etapa 1 · Menu e páginas do caixa · plano técnico

Base: mockup aprovado (v3) e decisões do dono em PLANO-CAIXA-E-CONFIGURACOES.md, seções 6, 7 e 8. Esta etapa muda a **organização** das telas, não a contabilidade.

## Como funciona hoje (mapeamento de 05/12/2026)

- **Roteamento.** Cada página é um `<section class="secao" data-secao="x">` (`public/painel/index.html`), com um botão de menu de mesmo `data-secao`.
  - `abrirSecao(nome)` (`painel.js` ~94) usa `titulos` (~57-72), `podeVer` (~26) e `renderizadores[nome]` (~1983).
  - Grupo de menu: `data-grupo-menu` + `data-sub-menu`. `grupoDaSecao` (~80) acha o grupo pelo subitem no DOM, por isso uma seção sem item no menu fecha o grupo e não marca nada ativo. `tocarGrupo` (~87) abre o `data-secao` do botão do grupo.
  - Deep link: `?secao=` (~2017).
- **Perfis.** O painel aceita admin e atendente (~21). O atendente usa `SECOES_ATENDENTE` (~25). No servidor, `/caixa/*` exige `balcao`; cadastro de caixa e relatórios em `/financeiro/*` exigem `admin`. O atendente só vê caixas com `atendente=true`, porque `resumoDoDia` e `mov.listar` já filtram.
- **Abrir e fechar já são por caixa.**
  - `POST /caixa/abrir` (`abrirCaixas`, `servicos.js` ~156) recebe `[{id, contado, motivo, troco}]` e abre uma sessão por caixa.
  - `POST /caixa/fechar` (`fecharUmCaixa`, ~487) fecha um caixa. Só o último caixa aberto fecha o dia e exige que não haja pendências.
  - As janelas `janelaAbrir(preId)` (`caixa.js` ~1059), `janelaFechar(id)` (~1152), `janelaPassar(deId)` (~1117) e `janelaVendaRapida` (~703) podem ser usadas como estão. Os cliques ficam em ~1413, limitados às seções `caixa` e `fechamentos`.
- **Dados.** `Fomito.estado.caixa.novo.caixas` vem de `ponte.resumoDoDia` (`src/caixa/ponte.js` ~335), com valores em centavos.
  - Por caixa: `id, nome, tipo, papel, controlaSessao, recebe, usuarios, saldo, saldos{dinheiro,cartao,pix}, aberto, ultima{...}`.
  - Sessão aberta: `abertaEm, abertaPor, abriuCom, entrou, saiu (só dinheiro), credito, debito, pix, vendas, troco`.
- **Movimentações** (`financeiro.js`): `renderMovimentacoes` (~111), `filtrosMov` (~127), `rodapeMov` (~199, já com Entradas − Saídas = Consolidado), `desenharMovimentacoes` (~229). O filtro fica no `localStorage` (`filtroMov`). `mov.listar` (`src/caixa/movimentos.js` ~282) não tem busca por texto.
- **Pagamentos do dia** (`caixa.js`): carregado sob demanda por `GET /api/caixa/pagamentos?turno=`. Hoje é o único lugar onde ficam corrigir pagamento, refazer a divisão e desfazer venda rápida.

## Passos

1. **Menu e roteamento** (`index.html`, `painel.js`)
   - Grupo "Caixa": Frente de caixa (`frente`, nova), Caixas (mantém `data-secao="caixa"`) e Movimentações.
   - "Relatórios" vira item próprio em Gestão.
   - Fechamentos e Caixas e contas saem do menu. As seções `fechamentos` e `contas` continuam existindo, com os mesmos ids.
   - `titulos`: caixa → "Caixas", fechamentos → "Histórico de fechamentos", contas → "Configurações · Caixa".
   - Mapa `MENU_PAI = { fechamentos: "caixa", contas: "configuracoes" }`, usado em `abrirSecao` para marcar o item pai e abrir o grupo certo.
   - `frente` entra em `SECOES_ATENDENTE`.
   - O clique no grupo "Caixa" abre Caixas.
2. **Página Caixas em lista** (`caixa.js`, `painel.css`)
   - Tabela com dois grupos: "Dinheiro · gavetas e bolsas" (`dinheiro_fisico` e `entregador`) e "Contas e maquininhas" (os demais).
   - Colunas: Caixa, Situação, Resumo de hoje, Saldo, Ações.
   - **Saldo das gavetas e bolsas = dinheiro que deve estar na gaveta**, com cartão e Pix numa linha menor embaixo (decisão do dono). Maquininha: rótulo "A receber", sem data (a data é da B1).
   - Resumo de hoje: caixa aberto mostra abertura · entradas · saídas; fechado mostra o último fechamento; sempre aberto mostra o campo novo `hoje:{entradas,saidas}` em `resumoDoDia`, vindo de uma consulta agrupada.
   - Ações: Movimentações (filtra por esse caixa), Entrada ou saída, Abrir/Fechar. Abrir e Fechar reaproveitam `janelaAbrir` e `janelaFechar`.
   - Topo: situação do dia enxuta (unir ao dia, abrir caixas), "Histórico de fechamentos" e "+ Novo caixa" (só admin).
   - **Saem da página:** "Últimas movimentações" e "Pagamentos do dia" (o segundo vai para Movimentações, passo 5). Continuam a linha "Vendas do dia" e o aviso de mesas abertas.
   - Redesenhar ao mudar `caixa.novo.caixas` (ouvinte `fomito:estado`). No celular, cada linha vira um cartão.
3. **"Entrada ou saída" provisório.** Uma janelinha pergunta: Entrada, Saída ou Passar para outro caixa. Reaproveita `janelaLancarMov` e `janelaPassar`/`janelaRepasse`. A janela única é a Etapa 2.
4. **Movimentações** (`financeiro.js`, `src/caixa/movimentos.js`)
   - Períodos: Hoje, Ontem, 7 dias, Escolher datas. Um período salvo antigo vira "hoje".
   - Filtros visíveis: período, caixa, tipo (origem) e busca. Os demais filtros ficam em "Mais filtros", recolhível.
   - "Ocultar movimentações entre caixas".
   - Um botão "Entrada ou saída de dinheiro".
   - Busca: parâmetro `busca` no servidor (`ILIKE` com `%` e `_` escapados, até 60 caracteres).
   - **Exportação CSV e PDF sem colunas de saldo**, igual à tela: Entradas, Saídas e Consolidado (decisão do dono).
5. **Corrigir pagamento em Movimentações** (decisão do dono)
   - Ao abrir o lançamento de uma venda de dia com a contabilidade nova, aparecem as ações que hoje estão em "Pagamentos do dia": corrigir pagamento, refazer a divisão e desfazer venda rápida.
   - O lançamento acha o pagamento pelo `detalhes.ref` + turno, com `GET /api/caixa/pagamentos?turno=`, e reaproveita as janelas de correção de `caixa.js`.
   - Turno aberto sem a marca `contabilidade:'nova'`: a correção também funciona por Movimentações, porque o espelho ao vivo grava o `ref` (e o turno) nos lançamentos desse turno, e `GET /api/caixa/pagamentos?turno=` atende os dois caminhos.
   - Dia já fechado: nenhum pagamento é corrigido (regra de antes). A página do dia no Histórico de fechamentos é só leitura.
6. **Histórico de fechamentos.** Só o link "‹ Caixas" no topo.
7. **Configurações › Caixa.** Nova aba "Caixa" em Configurações que abre a seção `contas`, com a mesma barra de abas.
8. **Frente de caixa provisória.** Página simples com "Venda rápida" e "Lançar pedido no balcão", e o aviso de que a nova frente de caixa chega na próxima etapa.
9. **Textos.** Atualizar as menções às telas antigas, seguindo o GUIA-LINGUAGEM. Usar "Registrar" no lugar de "Lançar" nos botões tocados.
10. **Registro.** RELATORIO-MUDANCAS.md, com o roteiro de conferência no navegador.

## Testes

- Servidor: testes novos para `busca`, para os períodos e para o campo `hoje`. `npm test` deve continuar todo verde (hoje 171/171).
- Front: conferido no navegador pelo dono.

## Riscos

- Manter os ids das seções (`caixa`, `fechamentos`, `contas`): `comandas.js`, a faixa do turno e `renderTelasCaixa` dependem deles.
- `janelaConta` e `janelaLancarMov` precisam de `fin.contas` carregado (`carregarBaseFin`).
- As entradas e saídas da sessão contam só dinheiro; o `hoje` dos caixas sempre abertos conta todas as formas.
