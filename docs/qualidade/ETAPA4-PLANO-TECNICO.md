# Etapa 4 · Permissões configuráveis · plano técnico

Base: decisões do dono em PLANO-CAIXA-E-CONFIGURACOES.md, seções 6 a 13. A seção 13 define perfis livres, ajuste por pessoa e as ações que têm permissão própria. Ponto de partida: `qualidade` em `340c860`, com o menu do usuário ainda sem commit e a Etapa 3 em andamento na branch `etapa3`.

**Regra da publicação: ninguém pode perder nem ganhar acesso.**

## Como funciona hoje (mapeamento de 05/12/2026)

- **Tabela `usuarios`** (`schema.sql` 6-19): o perfil é `admin`, `atendente`, `garcom` ou `motoboy`.
- **Token** (`auth.js` 24): leva só `{id, v}`, que é a marca da sessão.
- **`lerSessao`** (`auth.js` 43-72): consulta o banco a cada requisição e preenche `req.usuario = {id, nome, usuario, perfil}`.
- **`exigir(...perfis)`** (`auth.js` 75), com os atalhos `admin`, `balcao`, `garcom` e `motoboy` (`rotas.js` 26-29; `caixa/rotas.js` 12-13).
- **Pontos que conferem o administrador no servidor:**
  - Equipe;
  - `/config` e `/cardapio`;
  - WhatsApp;
  - clientes sumidos;
  - desconto no pedido;
  - ocultar avaliação;
  - convênio (editar e estornar);
  - estoque (excluir, modo, fornecedor, cancelar compra);
  - cadastro de caixas e categorias;
  - remover comprovante;
  - quem ajusta a diferença;
  - revisar fechamento;
  - trava do mês;
  - relatórios e exportação;
  - conferir saldos.

  Os demais ficam em `balcao`.
- **Conferências nos serviços:**
  - `regras.conferirAjuste` (`regras.js` 120-132), chamada em `criarPedido` (pago antes), `pagarPedido`, `avancarPedido`, `concluirEntrega` e `fecharComanda`;
  - `ajustarPedido` (742), `corrigirMovimento` (346) e `receberConvenio` (1889);
  - `mov.podeVer` / `caixasVisiveis` (caixas com `atendente=true`);
  - `financeiro.gerenciar` implícito em `movimentos.js` (176, 204), `revisao.js`, `travas.js` e `anexos.js`;
  - `ajustes.podeAjustar` (`config.caixa.atendenteAjusta`).
- **Front:**
  - `SECOES_ATENDENTE` e `podeVer` (`painel.js` 25-26);
  - 32 pontos de `ehAdmin` (caixa, financeiro, fechamentos, clientes, convênios, estoque, avaliações);
  - `Fomito.ajusteValor.permitido()`;
  - garçom (`podeTirar`) e `turno.js`.

## Desenho

- **Tipo de acesso:** continua em `usuarios.perfil`, sem mudar os valores.
  - `atendente` passa a significar "pessoa do painel, com perfil".
  - O Administrador é fixo e pode tudo.
  - Garçom e motoboy ficam fora do modelo, nos apps deles: sem desconto, com a regra fixa.
- **Esquema** (não destrutivo):
  - tabela `perfis (id, nome único, permissoes text[], teto_ajuste numeric(5,2), sistema text unique)`;
  - em `usuarios`, as colunas `perfil_id`, `permissoes_mais`, `permissoes_menos` e `teto_ajuste`;
  - permissões efetivas = `(perfil ∪ mais) − menos`; o teto é o da pessoa ou, se ela não tiver, o do perfil.
- **Catálogo** em `public/compartilhado/js/permissoes.js`, usado pelo servidor e pelo navegador. A coluna "Atendente migrado" mostra exatamente o que o atendente pode hoje:

| Chave | Nome visível | Atendente migrado |
|---|---|---|
| `tela.visao_geral` | Visão geral (faturamento) | não |
| `tela.pedidos` | Pedidos | sim |
| `tela.comandas` | Comandas | sim |
| `tela.frente` | Frente de caixa | sim |
| `tela.caixas` | Caixas | sim |
| `tela.movimentacoes` | Movimentações | sim |
| `tela.fechamentos` | Histórico de fechamentos | sim |
| `tela.relatorios` | Relatórios | não |
| `tela.cardapio` | Cardápio | não |
| `tela.estoque` | Estoque | sim |
| `tela.clientes` | Clientes | sim |
| `tela.avaliacoes` | Avaliações | sim |
| `tela.convenios` | Convênios | sim |
| `tela.equipe` | Ver a equipe | sim |
| `tela.configuracoes` | Configurações | não |
| `pedidos.desconto` | Dar desconto ou acréscimo (até o teto em %) | não |
| `pedidos.cancelar` | Cancelar pedidos e mesas (inclui pedido pago, com devolução) | sim |
| `pagamentos.corrigir` | Corrigir ou estornar pagamento | sim |
| `caixa.abrir_fechar` | Abrir e fechar caixa | sim |
| `caixa.movimentar` | Registrar entrada, saída e repasse | sim |
| `caixa.ajustar_diferenca` | Ajustar a diferença do fechamento | igual ao `atendenteAjusta` de hoje |
| `caixa.saldos` | Ver saldos dos caixas | sim |
| `caixa.todos` | Usar todos os caixas | não |
| `exportar` | Exportar (CSV e PDF) | sim |
| `financeiro.gerenciar` | Revisar fechamento, travar mês, alterar dias anteriores, remover comprovante | não |
| `convenios.gerenciar` | Criar e editar convênios, retirar pedido do convênio | não |
| `estoque.gerenciar` | Excluir item e fornecedor, cancelar compra, modo do estoque | não |
| `clientes.reativacao` | Mensagem a clientes sumidos | não |
| `avaliacoes.ocultar` | Ocultar comentário de avaliação | não |

  Gerir a Equipe e os Perfis não é uma chave: só o Administrador faz.

  **Ações do atendente de hoje sem chave própria** (revisão do lote 1). Usam a chave da tela onde ficam, e o atendente migrado continua com todas. Estão em `ROTA_CHAVE` (`src/permissoes.js`), o começo do mapa "rota → chave" do lote 2:

  | Rota | Chave | Observação |
  |---|---|---|
  | `POST /loja/aberta` (pausar ou retomar pedidos) | `tela.pedidos` | O interruptor fica no topo do painel, visível em qualquer página. No lote 5, ele some para quem não tem `tela.pedidos`. |
  | `POST /loja/mesas` (quantidade de mesas) | `tela.comandas` | Mudar a quantidade de mesas mexe no salão e parece mais Configuração. Ficou em Comandas para manter o acesso de hoje. Se o dono quiser separar, vira uma chave nova (decisão dele, não do lote 2). |
  | `GET /mesas/:numero/qr.svg` e `GET /mesas/imprimir` | `tela.comandas` | |
  | `POST /financeiro/movimentos/:id/anexos` (anexar comprovante) | `tela.movimentacoes` | O serviço continua conferindo o caixa (`mov.podeMexer`). |
  | `GET /financeiro/anexos/:id` (ver comprovante) | `tela.movimentacoes` | Entrou junto com o anexar. O serviço confere se a pessoa vê o caixa. |
  | `POST /clientes/novo` | `tela.clientes` | Quando a Frente de caixa (Etapa 3) perguntar "Cadastrar este cliente?", o lote 2 deve aceitar `tela.clientes` **ou** `tela.frente` (`podeAlguma`). Senão, quem só tem a Frente não consegue cadastrar. |
- **Migração** (`src/permissoes.js` `preparar()`, chamada em `server.js` e `setup-db.js`; roda uma vez, com o marco `permissoes_v1` e `LOCK`):
  - cria o perfil "Atendente" (`sistema='atendente'`) com o padrão e com `caixa.ajustar_diferenca` se `atendenteAjusta` estiver ligado;
  - liga a esse perfil os atendentes sem perfil. Esse passo se repete em toda inicialização;
  - em `server.js`, uma falha avisa no log e não derruba a subida. Nada depende ainda dos perfis, e sem perfil o atendente fica com o acesso de hoje.
- **Enquanto existir o interruptor "o atendente também faz ajuste"** (Configurações › Caixa): `ajustes.definirQuem` põe ou tira `caixa.ajustar_diferenca` do perfil do sistema na mesma transação da configuração. O `PUT /config` não muda mais essa opção (fica a que estava).
- **Equipe:** `POST /usuarios` e `PUT /usuarios` chamam `permissoes.acertarTipo` na mesma transação:
  - atendente novo, ou que passou a ser atendente, entra no perfil do sistema na hora;
  - quem já era atendente fica no perfil dele;
  - quem deixa de ser atendente fica sem perfil, sem liberadas, sem bloqueadas e sem teto.
- **Servidor:**
  - `pode(usuario, chave)` central:
    - admin = sim;
    - tipo que não é atendente = não;
    - com a lista, consulta a lista;
    - sem a lista: **só quem não tem perfil (`perfilId` nulo) usa o padrão do atendente**. Quem tem perfil e chega sem a lista é negado (erro de quem montou o usuário; o erro fecha, não abre).
    - No lote 2, o `lerSessao` monta `req.usuario` com `daLinha()` (colunas `CAMPOS_PESSOA` e junção `JUNTAR_PERFIL`), que sempre traz `perfilId` e a lista.
  - Sem cache: `lerSessao` faz um JOIN com `perfis` a cada requisição, então uma mudança de permissão vale na próxima requisição sem derrubar a sessão.
  - Guardas marcadas (`exigirPode`, `painel`, `admin`, `publica`) e a tabela "rota → chave" do plano completo.
    - **Como ficou no lote 2:** as guardas são `publica`, `exigir(...tipos)`, `exigirPode` (pelo menos uma chave), `exigirTodas` e `exigirSalao` (o garçom passa pela regra fixa), em `src/auth.js`.
    - A tabela fixa das 132 rotas, com a guarda de antes e a nova, está em `test/permissoes-lote2.test.js`. O teste desce em todo sub-roteador e falha com um não listado. As rotas do `server.js` têm lista fixa própria.
    - **Lote 2b:** `exigirSeEquipe(quem, ...)` serve às rotas públicas que também atendem a equipe (`/clientes/buscar`, `POST /clientes`, `POST /pedidos` do painel, `/comandas/lancar` e `/comandas/conta`). O cliente e o garçom seguem iguais; a equipe precisa da chave.
  - Serviços repetem a conferência (`mov.podeVer` com `caixa.todos`; `financeiro.gerenciar`; `caixa.ajustar_diferenca`).
    - **Lote 2b:** o detalhe do fechamento confere `mov.podeVer`. Mudar o campo `atendente` de um caixa (ou criar um já liberado) pede `caixa.todos`.
  - **Estado por tela (lote 2b):** cada parte do `/estado` vai só para quem tem a tela que a usa:
    - clientes: `tela.clientes`, `tela.frente` ou `tela.pedidos`;
    - pedidos: `tela.pedidos`, `tela.frente` ou `tela.comandas`;
    - comandas e mesas: `tela.comandas` ou `tela.frente`;
    - equipe: `tela.equipe`;
    - estoque: `tela.estoque`;
    - caixas do dia: uma tela que recebe ou mexe no caixa.
  - Sem `caixa.saldos`, os saldos não saem no estado nem nas listas.
    - **Desde o lote 2b, o filtro é por rota** (`permissoes.tirarSaldos`), não em todas as respostas: o filtro global apagava o `saldo` do estoque e o saldo inicial do cadastro.
    - As sessões saem sem os valores que, somados, dão o esperado; fica a diferença.
    - Movimentações mostram só os lançamentos do dia e saem sem totais.
    - O resumo do turno sai só com as quantidades.
    - `/caixa/pagamentos` pede `pagamentos.corrigir`.
    - As mensagens de erro de saldo saem sem o valor.
    - (Decisão do dono de 07/12, PLANO seção 23, na `qualidade`.)
    - Os relatórios do caixa pedem `tela.relatorios` **e** `caixa.saldos`, porque todos mostram saldo ou esperado.
  - **Abrir e fechar às cegas (decisão do dono de 07/12; lote 2b, ajustado no lote 2c):** quem não vê saldos **pode** recontar até 3 vezes (`src/caixa/contagem-cega.js`).
    - Até a 3ª contagem errada, a resposta oferece contar de novo ou confirmar com o motivo (`recontar_ou_motivo`), e o motivo é aceito em qualquer tentativa.
    - Depois da 3ª, aceita só com o motivo (`motivo`). A contagem registrada é a última, e o esperado nunca aparece.
    - Todas as tentativas ficam na auditoria e na sessão.
- **Perfis prontos** (decisão do dono, PLANO seção 22): a migração cria uma vez (marco `permissoes_v2_perfis_prontos`), sem ninguém ligado.
  - **Gerente:** todas as chaves menos `tela.equipe` e `tela.configuracoes`, com teto de 10%.
  - **Caixa** (decisão do dono de 07/12, PLANO seção 23): `tela.frente`, `tela.pedidos`, `tela.comandas`, `tela.caixas`, `caixa.abrir_fechar`, `caixa.movimentar`, `tela.movimentacoes` e `pedidos.cancelar`. Fica sem `caixa.saldos` e sem desconto.
  - O dono ajusta ou apaga os dois; apagado ou renomeado não volta.
- **API da Equipe e dos Perfis (lote 4), só o administrador:**
  - Rotas: `GET /usuarios`, `GET/POST/PUT/DELETE /perfis`.
  - Validações dos perfis:
    - nome de 2 a 40 letras e único;
    - chaves do catálogo e pelo menos uma tela;
    - teto maior que 0 e até 100, só com `pedidos.desconto`.
  - Excluir perfil com gente: 409.
  - O "Atendente" do sistema não se exclui e não fica sem tela. Editar "Ajustar a diferença" nele acerta junto o interruptor de Configurações › Caixa.
  - `POST/PUT /usuarios` aceitam `perfilId`, `mais`, `menos` e `teto`; o corpo antigo `{ perfil: 'atendente' }` cai no perfil do sistema.
  - `PUT /financeiro/ajustes/quem` continua (compatibilidade, só o administrador).
- **Decisão: atendente sem perfil** (lote 4):
  - antes da migração, o padrão de hoje;
  - depois dela, todo atendente tem perfil (a migração liga e a Equipe exige). Um atendente com `perfil_id` nulo usa o perfil do sistema ("Atendente"). Revisão final (lote 6b): antes, ele não podia nada;
  - escolhida no lugar de uma restrição `NOT NULL` no banco, que exigiria validar as linhas antigas antes do backfill.
- **Para a junção com a Etapa 5:** `PUT /financeiro/taxa-modo` e `definirModo` passam a usar `tela.configuracoes` (guarda `exigirPode('tela.configuracoes')` e uma linha nova na tabela do mapa de rotas).
- **Teto** (`regras.js`):
  - `podeAjustar(quem)`: motoboy e garçom nunca; admin sempre; os demais pela chave.
  - `conferirTeto(quem, total, cobrado)`: 403 com a mensagem "O desconto passa do seu limite de 10% (até R$ 4,50 neste pedido)."
  - Vale em `venderNaFrente`, `pagarPedido`, `avancarPedido`, `concluirEntrega`, `criarPedido` (pago antes), `fecharComanda`, `ajustarPedido`, `corrigirMovimento` e `receberConvenio`.
  - `corrigirMovimento` (lote 6b): o teto e os R$ 200 a mais valem sobre a venda inteira. A base é `pedidos.total` ou `comandas.total` com o serviço, comparada com a soma das partes ativas depois da correção. Lote 6c: o serviço vem de `valorDoServico` (número ou `{ bp, valor, aplicado }`) ou do `dados.servico` gravado na comanda fechada. Base que não é número cai na conferência por parte. Venda não encontrada: R$ 200 a mais e, para quem tem teto, nada de diminuir.
  - Desconto em R$ dado por quem tem teto (lote 6b): o `ajustePedido` guarda o `teto`. `editarPedido` dá 409 quando o novo total faria o desconto passar dele.
  - O limite de R$ 200 no acréscimo continua para todos.
  - **Como ficou no lote 3:**
    - a mensagem termina com "Chame quem tem permissão." e diz "nesta conta" na mesa e no convênio, e "neste pagamento" na correção;
    - o máximo em reais usa o mesmo arredondamento do desconto em %;
    - quem tem a permissão num perfil sem teto definido não tem limite em % (a confirmar com o dono).
- **Telas:**
  - `Fomito.pode` e `Fomito.teto`; `podeVer` dinâmico por `TELA_DA_SECAO`.
  - O menu é refeito quando as permissões mudam, com o aviso "Seu acesso foi alterado pelo administrador.".
  - Os 32 `ehAdmin` passam a usar a chave certa; `ajusteValor` mostra o limite.
  - Equipe ganha duas abas:
    - **Pessoas:** tipo de acesso e o bloco "Ajustes só desta pessoa", com Como no perfil · Liberar · Bloquear e o teto próprio;
    - **Perfis:** criar, editar, duplicar e excluir (só perfil sem ninguém).
  - Configurações › Caixa: o bloco de permissão passa a levar para Equipe › Perfis.

## Lotes (um commit cada)

0. Juntar a produção, o menu do usuário e a Etapa 3 (pelo menos a venda direta no servidor).
1. Catálogo, `pode()`, esquema e migração, sem mudar o comportamento. Testes de migração e de equivalência com o atendente de hoje.
2. Proteção das rotas e dos serviços, `lerSessao` com permissões e estado filtrado.
   - Teste do **mapa de rotas**: toda rota precisa ter guarda declarada e bater com a tabela fixa.
   - Matriz de equivalência.
   - Mudança de permissão valendo sem novo login.
   - Sem saldos.
3. Teto de desconto em todos os caminhos.
4. API da Equipe e dos Perfis, com testes de escalada de privilégio.
5. Front: `Fomito.pode`, `podeVer` dinâmico e troca dos `ehAdmin`. Teste estático contra `ehAdmin` novo.
6. Tela Equipe (Pessoas e Perfis).
7. Registro, revisão independente de segurança e roteiro, incluindo um ensaio numa cópia do Neon.

## Riscos

- **Perda de acesso na publicação.** Coberta pela migração antes de aceitar requisições, pelo comportamento antigo quando `perfil_id` está vazio, pelos testes de equivalência e pelo ensaio.
- **Escalada de privilégio.** Equipe e Perfis ficam só com o admin; as chaves são conferidas contra o catálogo; o teste do mapa de rotas pega guarda esquecida.
- **Conflitos.** O menu do usuário mexe no mesmo `SELECT` de `auth.js`, e a Etapa 3 traz rotas novas.
- **"Ver saldos" pela metade.** As janelas de abrir e fechar mostram o esperado (ver decisões do dono).

## Decisões do dono

Respondidas em 05/12 (PLANO, seção 14): às cegas já nesta etapa; gerir Equipe e Perfis só o Administrador.

1. Quem não tem "Ver saldos" abre e fecha o caixa às cegas? A recomendação é sim, nesta etapa.
2. Gerir a Equipe e os Perfis pode ser dado a outro perfil? A recomendação é não: só o Administrador.
