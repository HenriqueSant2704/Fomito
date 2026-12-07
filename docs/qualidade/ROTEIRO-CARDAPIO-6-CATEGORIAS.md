# Roteiro · Cardápio em 6 categorias

**Para quem:** Miguel, no servidor Teste. No dia da publicação, os mesmos passos valem para a produção (passo H+25 do `PACOTE-PUBLICACAO.md`).
**Decisão:** aprovada pelo Lucas em 06/12/2026 (`PLANO-CAIXA-E-CONFIGURACOES.md`, seção 15).
**Tempo:** cerca de 15 minutos.

## Por que é preciso fazer à mão

1. **O cardápio é dado, não código.** Ele fica gravado no banco de cada servidor. A branch `sistema-real` já tem o código final, mas o banco do Teste continua com as 15 categorias antigas, porque nenhuma mudança de código mexe no cardápio que já está salvo.
2. **Foi decidido aplicar pelo painel** (decisão D15), e não por script ou carga automática:
   - **Nada muda no código** às vésperas da publicação.
   - **Usa as funções do painel que já foram testadas.** "Mover e excluir" leva os produtos para outra categoria sem perder preço, foto, tamanhos, adicionais nem ficha técnica. Nenhum produto é excluído.
   - **Script direto no banco é arriscado.** O servidor guarda o cardápio na memória enquanto está ligado e regravaria o antigo por cima. O painel grava pelo próprio servidor, então não há esse risco.
   - **Fazer no Teste é o ensaio do dia da publicação.** Se algum passo estiver confuso, corrigimos o roteiro antes.
3. **A ordem dos passos importa:**
   - Ao excluir uma categoria, os produtos dela vão para o **fim** da categoria de destino. A ordem das exclusões define a ordem dos itens no cardápio, e por isso quase não é preciso usar as setas.
   - **Renomear em vez de criar** mantém a categoria original com os adicionais dela. "Lanches na Chapa" vira "Lanches" e continua com Ovo, Bacon, Cheddar etc. Uma categoria criada do zero começaria sem adicionais.
   - "Porções da Casa" só pode virar "Porções" **depois** de excluir a categoria "Porções", que até ali ocupa o nome.
   - O passo E (Bebidas fora da cozinha) é necessário porque os sucos saem prontos do balcão. Sem ele, a Frente de caixa não vende bebida direto.

## Cuidados

- **Uma pessoa só** mexendo no cardápio enquanto isso. Cada passo grava na hora.
- **Na janela de exclusão, o destino que vem marcado é a primeira categoria da lista.** Confira o destino em **todos** os passos antes de tocar em "Mover e excluir".
- **Antes de começar:** em **Cardápio › Produtos › Todos**, confira **80** produtos.

## Passos

### A. Lanches (14)
1. **Categorias › Lanches na Chapa › Editar** (lápis): nome **Lanches**, ícone de lanches › **Salvar categoria**.
2. **Promoções › Excluir** › mover os produtos para **Lanches** › **Mover e excluir**.
3. **Lanches na Brasa › Excluir** › **Lanches**.
4. **Churrascos › Excluir** › **Lanches**.
5. **Produtos › filtro Lanches:** na linha do **Hambúrguer Caseiro**, em Ordem, escolha **1º**.

### B. Porções (20), com as Porções da Casa primeiro
6. **Porções › Excluir** › mover para **Porções da Casa**.
7. **Porções Especiais › Excluir** › **Porções da Casa**.
8. **Porções da Casa › Editar**: nome **Porções**; confira o ícone de porções › **Salvar categoria**.

### C. Bebidas (30), nesta ordem
9. **Refrigerantes e água › Editar**: nome **Bebidas** › **Salvar categoria**.
10. **Sucos › Excluir** › **Bebidas**.
11. **Energéticos › Excluir** › **Bebidas**.
12. **Cervejas › Excluir** › **Bebidas**.
13. **Cervejas zero álcool › Excluir** › **Bebidas**.

### D. Ordem das categorias
14. Em **Categorias**, a lista estará assim: Jantinha, Lanches, Porções, Espetos, Bebidas, Doces. Toque em **subir** 1 vez em **Lanches** e 1 vez em **Espetos**. Resultado: **Lanches, Jantinha, Espetos, Porções, Bebidas, Doces**.

### E. Bebidas fora da cozinha
15. **Produtos › filtro Bebidas › Vai para a cozinha · Bebidas › Desmarcar todos**.

## Conferência

- **Produtos › Todos: 80.** Por filtro:

  | Lanches | Jantinha | Espetos | Porções | Bebidas | Doces |
  |---:|---:|---:|---:|---:|---:|
  | 14 | 2 | 13 | 20 | 30 | 1 |

- **Filtro Lanches:** 1º Hambúrguer Caseiro.
- **Filtro Porções:** 1º Caixa 3 Irmãos e 6º Porção de Batata Simples.
- **Filtro Bebidas:** 11º Suco de laranja, 18º Monster, 20º Skol e 30º Amstel zero álcool.
- **Adicionais:** abrir um Brasa Burguer e o Churrasco Cheddar. Os adicionais continuam: Ovo, Bacon, Cheddar, Catupiry, Cebola roxa, Batata palha e Hambúrguer.
- **Cardápio do cliente no celular:**
  - 6 abas, na ordem acima;
  - Jantinha M mostra "Escolha seu espeto" com os 13 espetos.
- **App do garçom e Lançar pedido:** as mesmas 6 abas e a mesma ordem.
- **Frente de caixa:** buscar "coca" e "skol". Os dois aparecem para venda direta.

**Se a contagem não bater ou algum passo não aparecer como descrito:** pare e mande ao Lucas o número do passo e o que aparece na tela.

**O que não muda:** preço, foto, tamanhos, ficha técnica, destaque, esgotado, vitrine, sacolas abertas e comandas em andamento.

**Nota (08/12, promoção no produto):** depois desta versão, "Promoções" é uma categoria automática: aparece sozinha, em primeiro, quando há produto em promoção. O passo 2 (excluir a categoria comum "Promoções" e mover os produtos para Lanches) continua valendo. **Faça o passo 2 antes de ligar a primeira promoção; senão o cliente vê duas abas Promoções.** Para pôr um item em promoção, use o botão **Promoção** no produto (Produtos › produto › cartão Promoção).
