# Fomito · Plano: novo caixa e configurações por estabelecimento

| | |
|---|---|
| Situação | proposta, aguardando aprovação do dono |
| Data | 02/12/2026 |
| Base | branch `qualidade`, após a fase A do lote 6 (`c2f2922`) |

## 1. Pedido do dono

1. Reformular o módulo de caixa com os **7 itens sugeridos** (todos aceitos):
   1. uma contabilidade só;
   2. formas de pagamento detalhadas;
   3. taxas e prazos;
   4. fechamento às cegas;
   5. fundo de troco e limite da gaveta;
   6. permissões por usuário;
   7. contas a pagar e a receber.
2. **Taxas e formas de pagamento configuráveis em menus próprios**, e não fixas no código.
3. Tudo o que for interessante **personalizar por estabelecimento** deve ser configurável dentro do próprio sistema.

## 2. Como está hoje

- **Formas de pagamento:** uma lista fixa de 4 (dinheiro, Pix, crédito, débito), que só pode ser ligada ou desligada. Os caixas só sabem receber "dinheiro", "cartão" e "Pix".
- **Configurações:** 4 abas (Sua marca, WhatsApp, Impressora e som, Loja e entrega). A taxa de entrega é **um valor único** para todos os bairros.
- **Fixo no código, sem como o dono mudar:**
  - motivos rápidos de cancelamento, desconto, acréscimo e sangria;
  - limite do acréscimo (R$ 200);
  - ausência de taxa de serviço na mesa;
  - tempo de alerta de pedido parado;
  - regras de quem pode o quê.
- **Caixa:** duas contabilidades em paralelo (o "caixa do dia" antigo e o caixa novo, sincronizados por uma ponte). É a principal fonte dos bugs de caixa e da lentidão no pico.
- **Instalação:** uma por estabelecimento (um banco e um servidor por loja). "Configurável por estabelecimento" funciona naturalmente nesse modelo: cada loja tem as suas configurações.

## 3. Novo menu "Configurações"

Organizado em grupos. **Novo** = não existe hoje. **Amplia** = já existe e ganha opções.

| Grupo | Menu | O que se configura |
|---|---|---|
| Loja | Sua marca | (existe) nome, logo, cores, fontes |
| Loja | Funcionamento | (existe) horário, endereço, "recebendo pedidos" |
| **Vendas** | **Formas de pagamento** (novo) | nome; tipo base (dinheiro, crédito, débito, Pix, vale-refeição, vale-alimentação, pago no app, convênio, outro); ativa; **onde aparece** (cardápio online, balcão, entrega, mesa); pede troco; ícone; ordem; caixa de destino padrão |
| **Vendas** | **Taxas** (novo) | **taxa de cada forma de pagamento** (% e/ou valor fixo, prazo de recebimento em dias); **taxas de entrega por bairro ou região** (valor, pedido mínimo, tempo estimado, atende sim ou não); **taxa de serviço da mesa** (%, opcional ao cliente) |
| Vendas | Motivos rápidos (novo) | listas editáveis de motivos de cancelamento, desconto, acréscimo, sangria e correção |
| Vendas | Regras de pedido (novo) | alerta de pedido parado (minutos), som até iniciar, limite de desconto e acréscimo, auto-iniciar pedido (sim ou não) |
| **Caixa** | **Caixas** (amplia) | nome, **descrição**, tipo, saldo de abertura, **fundo de troco padrão**, **limite de dinheiro** (alerta de sangria), formas que recebe, caixa de destino no fechamento, ativo |
| Caixa | **Permissões por caixa** (novo) | por usuário: ver saldo, registrar, abrir e fechar, repassar |
| Caixa | Fechamento (novo) | **fechamento às cegas** (sim ou não), motivo obrigatório acima de R$ X de diferença |
| Caixa | Categorias financeiras | (existe) entradas e saídas |
| **Financeiro** | **Contas a pagar e a receber** (novo) | fornecedores, vencimentos, recorrência (aluguel, energia), baixa com lançamento no caixa |
| Comunicação | WhatsApp | (existe) conexão e mensagens |
| Equipe | Equipe | (existe) usuários e perfis |
| Equipamentos | Impressora e som | (existe) |

## 4. Fases propostas

Cada fase segue o mesmo processo:

- testes automáticos novos;
- revisão independente;
- registro em `RELATORIO-MUDANCAS.md`;
- commit local separado;
- conferência do dono no navegador.

| Fase | Conteúdo | Por que nessa ordem |
|---|---|---|
| **C · Uma contabilidade só** | Pedidos, mesas, venda rápida, convênio, fechamento e bolsas passam a usar só o caixa novo. O "caixa do dia" antigo vira só o **turno** (dia da loja aberto ou fechado), sem movimentos. Os dados antigos continuam legíveis. | Tudo o que vem depois (formas novas, taxas, permissões) teria que ser feito **duas vezes** se a duplicação continuar. É a fase de maior risco, então vai primeiro, com a suíte atual de testes protegendo. |
| **B1 · Formas de pagamento e Taxas** | Menus novos; cadastro de formas em tabela própria, migrando as 4 atuais sem perder histórico; taxa e prazo por forma; **valor líquido e "a receber"** nos caixas; taxa de entrega por bairro e pedido mínimo no cardápio; taxa de serviço da mesa | Base do caixa e do cardápio |
| **B2 · Cadastro de caixa ampliado** | descrição, fundo de troco, limite de dinheiro, formas que recebe (ligadas às formas cadastradas) | Depende de B1 |
| **D · Controles** | fechamento às cegas, alerta e sugestão de sangria, **permissões por usuário em cada caixa** | Depende de B2 |
| **E · Contas a pagar e a receber** | cadastro, vencimentos, recorrência, baixa no caixa, avisos de vencimento na Visão geral | Módulo novo, independente |
| **F · Personalizações gerais** | motivos rápidos e regras de pedido configuráveis | Pode correr em paralelo com D e E |

## 5. Riscos e cuidados

- **Conflito com o desenvolvedor.** O desenvolvedor segue alterando a `sistema-real`, inclusive o caixa. Uma reformulação deste tamanho em paralelo vai gerar conflitos grandes no merge. **Recomendação:** alinhar com o gestor e congelar o caixa do lado dele durante as fases C e B1.
- **Dados da loja real.** A migração (formas, caixas, fim do caixa antigo) precisa rodar sozinha ao ligar e não pode perder histórico. Antes de produção, ensaiar sobre uma **cópia do Neon**, como a que já temos localmente.
- **Cardápio do cliente.** Formas de pagamento e taxa por bairro mudam o checkout do cliente. Precisam de teste de ponta a ponta.

## 6. Decisões do dono (02/12/2026)

| Tema | Decisão |
|---|---|
| Itens aceitos | os 7 itens sugeridos, mais menus próprios para **Formas de pagamento** e **Taxas**, mais personalizações por estabelecimento |
| Ordem | **Fase C primeiro** (uma contabilidade só), depois B1, B2, D, E e F |
| Menu Taxas | os três itens: **taxas das formas de pagamento** (% e valor fixo, prazo), **taxa de entrega por bairro** (valor, pedido mínimo, tempo e bairros atendidos) e **taxa de serviço da mesa** (%, opcional ao cliente) |
| Formas de pagamento | habilitadas **por canal**: cardápio online, balcão, entrega e mesa |
| Conflitos com o desenvolvedor | **seguir local** e resolver os conflitos no merge. Antes do merge, trazer as mudanças da `sistema-real` e conciliar |
| Bairro fora da lista (entrega) | o pedido é aceito com uma **taxa padrão configurável**, e o painel destaca o pedido como "bairro fora da lista" para a loja confirmar |
| Taxa de serviço da mesa | **configurável em Configurações**: ativa ou não, percentual, e se a conta já vem com a taxa (o garçom retira) ou sem ela (o garçom inclui). Toda retirada ou inclusão fica registrada |
| **Nova organização (02/12/2026)** | **Relatórios** ganham menu próprio, reunindo caixa, vendas, produtos, clientes, equipe, estoque e avaliações. **Operação do dia e Fechamentos viram uma página só**, chamada Caixa, com seletor de dia (hoje ao vivo e dias anteriores) |
| **Frente de caixa (PDV)** | **Substitui a venda rápida**. Puxa uma comanda ou um pedido e acrescenta itens avulsos no fechamento (água, chiclete, paçoca); depois vai **bipar produtos** (leitor de código de barras) e dar baixa no estoque. O histórico das vendas rápidas continua nos relatórios |
| **Fechamento da conta da mesa** | **Continua como hoje: o garçom (pelo celular) e o balcão (frente de caixa) podem fechar a conta**, com a trava de segurança que impede cobrança em dobro. O garçom e o cliente (pelo app) podem pedir a conta, e o aviso chega também no balcão com alerta sonoro |
| **Nota fiscal (NFC-e)** | **não é prioridade** por enquanto |
| Próximo passo | **mockup** (rascunho visual navegável) das telas novas, para aprovação antes de programar |
| Taxa da maquininha e do app | **lançada no caixa**: a venda entra pelo valor cheio e o sistema lança junto uma saída automática "Taxa da maquininha" (categoria de despesa), deixando o saldo líquido. O prazo aparece como **"a receber"**, com a data prevista |
