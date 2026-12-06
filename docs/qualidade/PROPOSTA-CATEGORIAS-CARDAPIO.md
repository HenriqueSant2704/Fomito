# Proposta · Organização das categorias do cardápio

**Cliente:** Grupo 3 Irmãos (salão, telefone, WhatsApp e delivery)
**Data:** 05/12/2026
**Situação:** proposta para aprovação do dono. Nada foi alterado no sistema, no banco ou no cardápio.

**Pedido do dono:** "mandar uma proposta de organização do cardápio, preciso diminuir as categorias e não remover nenhum item do cardápio apenas organizar as categorias."

**Fonte dos dados:** banco local `fomito` (cópia do Neon de produção), tabela `loja`, coluna `cardapio`, versão 130 (gravada em 02/12/2026). A leitura foi feita somente com `SELECT`.

---

## 1. Situação atual

**15 categorias e 80 itens.** Nenhum item está esgotado, nenhum está marcado como "somente na loja" e todos têm foto. Nenhum item está sem categoria.

| # | Categoria atual | Itens | Observação |
|---|---|---:|---|
| 1 | Promoções | 1 | Hambúrguer Caseiro (Mais pedido) |
| 2 | Jantinha | 2 | Jantinha M e G. O preço inclui 1 espeto da categoria Espetos. Os adicionais são espetos extras |
| 3 | Lanches na Chapa | 5 | Chapa Burguer #3 marcado como Mais pedido |
| 4 | Lanches na Brasa | 5 | Brasa Burguer #3 marcado como Mais pedido |
| 5 | Churrascos | 3 | Sanduíches (pão, carne, filé) |
| 6 | Porções | 9 | |
| 7 | Porções Especiais | 6 | Porção de Frios marcada como Mais pedido |
| 8 | Porções da Casa | 5 | Caixa 3 Irmãos e Porção Familiar marcadas como Mais pedido |
| 9 | Espetos | 13 | |
| 10 | Sucos | 7 | Vendidos por tamanho (300 ml, 900 ml, 1 litro) |
| 11 | Refrigerantes e água | 10 | Vendidos por tamanho (lata, 600 ml, 1 litro...) |
| 12 | Cervejas zero álcool | 2 | |
| 13 | Cervejas | 9 | Vendidas por tamanho (lata, romarinho, long neck, 600 ml) |
| 14 | Energéticos | 2 | |
| 15 | Doces | 1 | Trufa |
| | **Total** | **80** | |

Pontos observados:

- Quatro categorias têm 1 ou 2 itens (Promoções, Jantinha, Cervejas zero álcool, Energéticos) e uma tem 1 item (Doces). No celular, cada uma ocupa uma aba inteira.
- Os lanches estão divididos em quatro abas (Promoções, Chapa, Brasa, Churrascos) e as porções em três.
- As bebidas já foram reunidas por tamanho na carga de 02/12 (`bebidasV8`): 11 categorias de bebida passaram a 5, sem perder produto. Esta proposta continua esse trabalho.
- Os adicionais de Promoções, Lanches na Chapa, Lanches na Brasa e Churrascos são **idênticos** (Ovo, Bacon, Cheddar, Catupiry, Cebola roxa, Batata palha e Hambúrguer, com os mesmos preços e o mesmo vínculo de estoque). Por isso, essas quatro podem ser unidas sem perder nenhum adicional.
- O histórico de pedidos do banco local (23 pedidos e 16 comandas, de 26/11 a 02/12) é quase todo de teste e de produtos antigos. Ele não serve para definir o carro-chefe; a ordem proposta segue a lógica de venda e a vitrine atual (Jantinha, Hambúrguer Caseiro, Caixa 3 Irmãos, Brasa e Porção Familiar).

---

## 2. Proposta: 8 categorias (15 → 8)

Ordem das abas no cardápio, pensada para quem pede pelo celular: primeiro a refeição individual (lanche e jantinha), depois o que se pede para dividir, e por último bebidas e doce.

| Ordem | Categoria nova | Ícone | Itens | Vem de |
|---|---|---|---:|---|
| 1 | **Lanches** | lanches | 14 | Promoções (1) + Lanches na Chapa (5) + Lanches na Brasa (5) + Churrascos (3) |
| 2 | **Jantinha** | marmita | 2 | Jantinha (2), sem mudança |
| 3 | **Espetos** | espeto | 13 | Espetos (13), sem mudança |
| 4 | **Porções da Casa** | combo | 5 | Porções da Casa (5), sem mudança |
| 5 | **Porções** | porcoes | 15 | Porções (9) + Porções Especiais (6) |
| 6 | **Bebidas** | bebidas | 19 | Refrigerantes e água (10) + Sucos (7) + Energéticos (2) |
| 7 | **Cervejas** | cerveja | 11 | Cervejas (9) + Cervejas zero álcool (2) |
| 8 | **Doces** | doces | 1 | Doces (1), sem mudança |
| | **Total** | | **80** | |

**Conferência:** 14 + 2 + 13 + 5 + 15 + 19 + 11 + 1 = **80 itens depois** = **80 itens antes**. Nenhuma categoria atual foi dividida; cada uma vai inteira para uma categoria nova. Nenhum item é removido, renomeado ou tem o preço alterado.

### 2.1 Mapeamento completo (categoria atual → categoria nova)

| Categoria atual | Itens | → Categoria nova |
|---|---:|---|
| Promoções | 1 | Lanches |
| Jantinha | 2 | Jantinha |
| Lanches na Chapa | 5 | Lanches |
| Lanches na Brasa | 5 | Lanches |
| Churrascos | 3 | Lanches |
| Porções | 9 | Porções |
| Porções Especiais | 6 | Porções |
| Porções da Casa | 5 | Porções da Casa |
| Espetos | 13 | Espetos |
| Sucos | 7 | Bebidas |
| Refrigerantes e água | 10 | Bebidas |
| Cervejas zero álcool | 2 | Cervejas |
| Cervejas | 9 | Cervejas |
| Energéticos | 2 | Bebidas |
| Doces | 1 | Doces |
| **Total** | **80** | |

### 2.2 Como cada categoria nova fica, item por item

A ordem dos itens dentro de cada categoria é a ordem interna atual do cardápio (o painel não tem, hoje, como mudar essa ordem; consulte a seção 4).

**1. Lanches (14)**
1. Hambúrguer Caseiro · R$ 14,99 · Mais pedido (vem de Promoções)
2. Chapa Burguer #1 by Tchety · R$ 20,00
3. Chapa Burguer #2 by Diego · R$ 23,00
4. Chapa Burguer #3 by China · R$ 32,00 · Mais pedido
5. Chapa Burguer #4 by China Triplo · R$ 45,00
6. Burguer La Moda Chapeiro · R$ 30,00
7. Brasa Burguer #1 by Tchety · R$ 20,00
8. Brasa Burguer #2 by Diego · R$ 23,00
9. Brasa Burguer #3 by China · R$ 32,00 · Mais pedido
10. Brasa Burguer #4 by China Triplo · R$ 45,00
11. Burguer La Moda Churrasqueiro · R$ 30,00
12. Churrasco Cheddar · R$ 28,00
13. Churrasco ao Queijo · R$ 25,00
14. X Toscana · R$ 25,00

**2. Jantinha (2)**
1. Jantinha M · R$ 27,00
2. Jantinha G · R$ 30,00

**3. Espetos (13)**
Carne Bovina, Cafta c/ Queijo, Cafta c/ Pimenta Biquinho, Frango, Medalhão de Frango, Linguiça Toscana, Linguiça Fina, Suíno, Cupim Bovino, Linguiça Codeguim Assada, Coração de Frango, Queijo Coalho e Pão de Alho (todos com o nome "Espeto de ...", sem mudança).

**4. Porções da Casa (5)**
1. Caixa 3 Irmãos · R$ 80,00 · Mais pedido
2. Porção Casal dos 3 Irmãos · R$ 63,00
3. Porção Resenha 3 Irmãos · R$ 92,00
4. Porção Familiar 3 Irmãos · R$ 130,00 · Mais pedido
5. Porção Moda da Casa 3 Irmãos · R$ 150,00

**5. Porções (15)**
1. Porção de Batata Simples · R$ 35,00
2. Porção de Anel de Cebola · R$ 35,00
3. Porção de Nugget Frito · R$ 45,00
4. Porção de Nugget Frito c/ Batata Completa · R$ 55,00
5. Porção de Batata Completa, Requeijão, Cheddar e Bacon · R$ 45,00
6. Porção de Mandioca Frita · R$ 30,00
7. 1 kg de Frango à Passarinho · R$ 45,00
8. Porção de Frango à Passarinho c/ Mandioca Frita · R$ 57,00
9. Porção de Frango à Passarinho c/ Batata Frita Completa · R$ 60,00
10. Porção de Frango à Passarinho c/ Batata Simples · R$ 55,00 (vem de Porções Especiais)
11. Porção de Torresmo de Rolo c/ Mandioca Frita ou Cozida · R$ 62,00 (vem de Porções Especiais)
12. Porção de Calabresa c/ Azeitona e Requeijão · R$ 50,00 (vem de Porções Especiais)
13. Porção de Filé de Tilápia · R$ 60,00 (vem de Porções Especiais)
14. Porção de Carne Bovina · R$ 70,00 (vem de Porções Especiais)
15. Porção de Frios · R$ 45,00 · Mais pedido (vem de Porções Especiais)

**6. Bebidas (19)**
1. Coca-Cola (KS 290 ml, lata, 600 ml, 1 litro, 2 litros)
2. Coca-Cola Zero (KS 290 ml, lata, 600 ml, 1 litro, 2 litros)
3. Coca-Cola Zero Cafeína (lata)
4. Poty (lata, 600 ml)
5. Poty Zero (lata)
6. Fys Guaraná (lata)
7. Fys Laranja e Pera (lata)
8. Fys Limão Siciliano (lata)
9. Água 510 ml
10. Água com gás 510 ml
11. Suco de laranja (300 ml, 900 ml, 1 litro) (vem de Sucos)
12. Suco de uva (300 ml, 900 ml, 1 litro) (vem de Sucos)
13. Suco de caju (300 ml, 900 ml, 1 litro) (vem de Sucos)
14. Suco de goiaba (300 ml) (vem de Sucos)
15. Suco de morango (900 ml, 1 litro) (vem de Sucos)
16. Suco de acerola (900 ml, 1 litro) (vem de Sucos)
17. Suco de tamarindo (1 litro) (vem de Sucos)
18. Monster 473 ml (vem de Energéticos)
19. TNT 473 ml (vem de Energéticos)

**7. Cervejas (11)**
1. Skol (lata, romarinho, garrafa 600 ml)
2. Antarctica Boa (lata, romarinho, garrafa 600 ml)
3. Heineken (lata, long neck, garrafa 600 ml)
4. Heineken Ultimate (lata)
5. Amstel (garrafa 600 ml)
6. Amstel Ultra (long neck)
7. Michelob Ultra (lata)
8. Império Ultra (long neck)
9. Original (romarinho)
10. Heineken zero álcool (vem de Cervejas zero álcool)
11. Amstel zero álcool (vem de Cervejas zero álcool)

**8. Doces (1)**
1. Trufa · R$ 7,00

---

## 3. Justificativa e cuidados

### 3.1 Por que cada junção

| Junção | Motivo | O que o cliente ganha |
|---|---|---|
| Promoções + Chapa + Brasa + Churrascos → **Lanches** | São todos sanduíches, com os mesmos adicionais. Os nomes já dizem "Chapa" ou "Brasa". Uma aba de promoção com 1 item ocupa espaço sem ajudar; o Hambúrguer Caseiro continua com o selo "Mais pedido", na vitrine e no topo da lista de Lanches. | Encontra todos os lanches numa aba só e compara chapa × brasa lado a lado, sem trocar de aba. |
| Porções + Porções Especiais → **Porções** | A diferença entre "porção" e "porção especial" não é clara para o cliente (ex.: o Frango à Passarinho aparece nas duas). | Uma lista única de porções avulsas, sem precisar adivinhar em qual aba está cada uma. |
| **Porções da Casa** continua separada | São as porções grandes e combinadas com a marca 3 Irmãos, de maior valor (R$ 63 a R$ 150), e duas delas estão na vitrine. Juntas com as outras 15, ficariam no fim de uma lista de 20 itens (consulte a seção 4). | Vê as porções da casa logo depois dos espetos, antes das avulsas. |
| **Jantinha** continua separada | Motivo técnico: os adicionais da Jantinha são espetos extras e existem só nessa categoria. Em outra categoria, a Jantinha perderia esses adicionais. | Continua escolhendo o espeto incluso e os espetos extras normalmente. |
| **Espetos** continua separada | Motivo técnico: a escolha "Escolha seu espeto" da Jantinha lista os itens da categoria Espetos. Se outro produto entrar nessa categoria, ele passa a aparecer como opção de espeto da Jantinha; se a categoria for excluída, a Jantinha perde a escolha. | Lista de espetos limpa, igual à de hoje. |
| Refrigerantes e água + Sucos + Energéticos → **Bebidas** | Bebidas sem álcool, todas de pronta escolha e quase todas por tamanho. Energéticos com 2 itens não justificam aba própria. | Uma aba para "algo para beber", com refrigerante, água, suco e energético. |
| Cervejas + Cervejas zero álcool → **Cervejas** | Quem procura cerveja zero procura na aba de cerveja. Os dois nomes já dizem "zero álcool". | Encontra todas as cervejas juntas; as zero ficam no fim da lista. |
| **Doces** continua separada | É a única sobremesa. Dentro de Bebidas ficaria escondida. Aba curta no fim do cardápio, que serve como convite para a sobremesa. | Encontra a sobremesa no lugar esperado, no fim. |

Resultado: de 15 para 8 abas (47% menos). No celular, a faixa de categorias passa a caber em praticamente duas telas de rolagem lateral, em vez de quatro. O mesmo vale para as abas do garçom e para os filtros do "Lançar pedido" no painel, que usam as mesmas categorias.

### 3.2 Nomes de itens que podem se perder na categoria maior (somente sugestão)

Nenhum item deve ser renomeado sem a aprovação do dono. Sugestões para avaliar:

- **Churrasco Cheddar** e **Churrasco ao Queijo** (em Lanches): o nome pode ser confundido com espeto ou prato. Sugestão: "Lanche Churrasco Cheddar" e "Lanche Churrasco ao Queijo". A descrição já começa com "Pão", então o ajuste é opcional.
- **Monster 473 ml** e **TNT 473 ml** (em Bebidas): o nome não diz que é energético. Sugestão: "Energético Monster 473 ml" e "Energético TNT 473 ml".
- **Hambúrguer Caseiro** (em Lanches): sem a aba Promoções, o preço promocional fica menos evidente. Sugestão: usar a descrição (que já começa com "Promoção da casa") ou um nome como "Hambúrguer Caseiro (promoção)".
- **Porção de Frango à Passarinho c/ Batata Simples** (vinda de Porções Especiais): fica separada das outras porções de frango pela ordem interna (posição 10, e as outras estão nas posições 7 a 9). Não exige ajuste de nome; ficaria melhor perto delas se a ordem dos itens puder ser mudada no futuro.
- **Promoções futuras**: quando houver mais de uma promoção ao mesmo tempo, vale criar de novo a categoria Promoções e colocá-la em primeiro lugar. Uma categoria sem produtos não aparece para o cliente, mas aparece para o garçom e no "Lançar pedido"; por isso a proposta é excluí-la agora e recriá-la quando for usada.

### 3.3 Destaque ("Mais pedido") sugerido

Hoje há 6 itens marcados como "Mais pedido": Hambúrguer Caseiro, Chapa Burguer #3, Brasa Burguer #3, Porção de Frios, Caixa 3 Irmãos e Porção Familiar 3 Irmãos.

A faixa "Os mais pedidos" no topo do cardápio mostra 5 itens: primeiro os mais vendidos de verdade e, se faltar, os marcados como destaque, na ordem do cardápio. Com a venda real ainda baixa, a faixa mostra hoje Hambúrguer Caseiro, Chapa #3, Brasa #3, Porção de Frios e Caixa 3 Irmãos; a **Porção Familiar fica de fora**, e o mesmo lanche aparece duas vezes (chapa e brasa).

Sugestão para o dono decidir (não muda nenhuma categoria):
- Manter o destaque em: Hambúrguer Caseiro, um só entre Chapa Burguer #3 e Brasa Burguer #3, Caixa 3 Irmãos e Porção Familiar 3 Irmãos.
- Avaliar marcar a **Jantinha M**, que é carro-chefe da vitrine ("Temos Jantinha") e hoje não tem destaque.
- A Porção de Frios pode continuar marcada; com o ajuste acima, ela entra se sobrar lugar.

### 3.4 Efeito na marca "Vai para a cozinha" (Etapa 3)

A Etapa 3 (`ETAPA3-PLANO-TECNICO.md`) prevê a marca "Vai para a cozinha" em cada produto, ligada por padrão em todos, com um atalho para marcar ou desmarcar a categoria inteira. A Frente de caixa só vende itens **sem** cozinha. Essa marca ainda não está no código desta versão; a proposta já deixa o cardápio pronto para ela.

| | Hoje (15 categorias) | Proposta (8 categorias) |
|---|---|---|
| Categorias que o dono precisa desmarcar | Sucos, Refrigerantes e água, Cervejas zero álcool, Cervejas, Energéticos e Doces (6 atalhos) | Bebidas, Cervejas e Doces (3 atalhos) |
| Categorias que continuam indo para a cozinha | Todas as de comida | Lanches, Jantinha, Espetos, Porções da Casa e Porções |

**Pergunta para o dono: os sucos são preparados na cozinha?**
- Se não forem (preparados no balcão ou servidos prontos): basta desmarcar Bebidas inteira.
- Se forem: desmarcar Bebidas inteira e marcar de novo os 7 sucos, um a um. Se o dono preferir evitar esse passo, a alternativa é manter **Sucos** como categoria própria (9 categorias em vez de 8: Bebidas com 12 itens e Sucos com 7). A contagem continua 80.

---

## 4. Como aplicar no sistema hoje

Tudo pode ser feito pelo painel, em **Cardápio › Categorias**, **sem mudança de código**. Cada exclusão de categoria com produtos abre a janela "Excluir ...?" com o campo "Mover os produtos para"; os produtos são movidos e **nenhum produto é excluído**. Cada passo grava na hora.

Recomendações antes de começar:
- Aplicar fora do horário de pico, com uma só pessoa mexendo no cardápio.
- Na janela de exclusão, o destino que vem selecionado é a **primeira categoria da lista**. Confira o destino em todos os passos antes de tocar em "Mover e excluir".

Passos:

1. **Lanches na Chapa** → Editar (lápis) → nome "Lanches" → Salvar categoria. Manter o ícone de lanches.
2. **Promoções** → Excluir → mover para **Lanches** → Mover e excluir.
3. **Lanches na Brasa** → Excluir → mover para **Lanches**.
4. **Churrascos** → Excluir → mover para **Lanches**.
5. **Porções Especiais** → Excluir → mover para **Porções**.
6. **Refrigerantes e água** → Editar → nome "Bebidas" → Salvar categoria.
7. **Sucos** → Excluir → mover para **Bebidas**. (Se o dono escolher manter Sucos separada, pular este passo.)
8. **Energéticos** → Excluir → mover para **Bebidas**.
9. **Cervejas zero álcool** → Excluir → mover para **Cervejas**.
10. Com as setas de subir e descer, deixar a ordem: Lanches, Jantinha, Espetos, Porções da Casa, Porções, Bebidas, Cervejas, Doces.
    - Depois dos passos 1 a 9, a lista fica: Jantinha, Lanches, Porções, Porções da Casa, Espetos, Bebidas, Cervejas, Doces.
    - Basta: subir Lanches 1 vez; subir Espetos 2 vezes; subir Porções da Casa 1 vez.

Conferência depois de aplicar:
- **Cardápio › Produtos**, filtro "Todos": **80**. Contagem em cada filtro: Lanches 14, Jantinha 2, Espetos 13, Porções da Casa 5, Porções 15, Bebidas 19, Cervejas 11, Doces 1.
- Abrir um Brasa Burguer e o Churrasco Cheddar: os adicionais (Ovo, Bacon, Cheddar, Catupiry, Cebola roxa, Batata palha, Hambúrguer) continuam lá.
- Abrir a Jantinha M no cardápio do cliente: "Escolha seu espeto" continua com os 13 espetos, e os espetos extras continuam como adicionais.
- Abrir o cardápio do cliente no celular e o app do garçom para conferir as 8 abas.

O que **não** muda: preço, foto, tamanhos, ficha técnica, estoque, destaque, esgotado, vitrine (os slides apontam para o produto, não para a categoria), sacolas abertas e comandas em andamento (usam o produto, não a categoria).

O que muda além das abas:
- O gráfico de vendas por categoria da Visão geral passa a mostrar as categorias novas, inclusive para vendas anteriores, porque o sistema consulta a categoria atual de cada produto.
- Ao excluir uma categoria, os adicionais dela também são excluídos. Nesta proposta isso não perde nada: os adicionais de Promoções, Brasa e Churrascos são idênticos aos de Lanches (antiga Chapa), e as demais categorias excluídas não têm adicionais.

### O que exigiria mudança de código (não necessário para aplicar a proposta)

- **Ordem dos itens dentro da categoria.** O painel não tem controle para mudar a posição de um produto; a ordem é a interna do cardápio. Na proposta essa ordem já é boa (promoção primeiro em Lanches, sucos depois dos refrigerantes, cervejas zero no fim). Com esse recurso, seria possível, por exemplo, juntar também Porções da Casa em Porções (7 categorias) colocando as porções da casa no topo.
- **"Vai para a cozinha" e o atalho por categoria** dependem da Etapa 3, ainda não publicada.
- **Resíduo técnico sem efeito para o cliente:** o cardápio guarda listas de adicionais vazias de categorias que já não existem (por exemplo `lanches`, `bebidas`, `sucos-300`, `cervejas-lata`). Não aparecem em nenhuma tela e não interferem na proposta.

---

## 5. Decisões pendentes do dono

1. Aprovar as 8 categorias e a ordem (ou a variante com Sucos separada, 9 categorias).
2. Informar se os sucos são preparados na cozinha (afeta a marca "Vai para a cozinha").
3. Decidir sobre as sugestões de nome (seção 3.2) e de destaque (seção 3.3). Nenhuma delas é necessária para reorganizar as categorias.
