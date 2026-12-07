# Fomito · Guia de design

Uma página para quem mexe nas telas (painel, garçom, motoboy, cardápio do cliente e QR da mesa). Vale junto com o [Guia de linguagem](GUIA-LINGUAGEM.md), que cuida do texto. Aprovado pelo dono em 07/12/2026 (seção 26 do `PLANO-CAIXA-E-CONFIGURACOES.md`).

**Princípio:** telas limpas. Cada tela mostra o que a pessoa precisa para agir; explicação longa vai para o `title`/`aria-label`. Em 1280 e 1366 px nada rola para o lado nem quebra; em 390 px a página não rola para o lado (tabela larga rola dentro do cartão ou vira cartões).

## 1. Cores (`compartilhado/css/tokens.css`)

Nunca escreva hex no CSS nem no JS: use o token. A marca do restaurante troca `--roxo*` e `--laranja*` (Configurações › Marca), então o que usa token acompanha a marca.

| Sentido | Token |
|---|---|
| Ação e seleção (botão principal, chip escolhido, item ativo) | `--roxo`, `--roxo-claro`, `--roxo-medio`, `--roxo-escuro` |
| Novidade (pedido novo, aviso de chegada), com moderação | `--laranja`, `--laranja-claro`, `--laranja-borda`, `--laranja-escuro` |
| Concluído, aberto, entrada de dinheiro | `--verde-escuro` (texto), `--verde-claro` (fundo), `--verde-borda` |
| Erro, cancelado, saída, ação destrutiva | `--vermelho-escuro`, `--vermelho-claro`, `--vermelho-borda` |
| Em preparo, atenção, diferença no caixa | `--amarelo-escuro`, `--amarelo-claro`, `--amarelo-borda`, `--amarelo` (ponto) |
| Mesa servida, "Pediu a conta", aguardando pagamento | `--azul`, `--azul-claro` |
| Pix e mesa nos caixas e movimentações | `--verde-azulado`, `--verde-azulado-claro`, `--verde-azulado-borda` |
| Inativo, livre | `--texto-fraco`, `--superficie-2` (etiqueta `tag--cinza`) |
| Avisos de apoio (troco, correção) | `--creme`, `--creme-borda`, `--creme-texto` |
| Estrelas das avaliações / botão do WhatsApp | `--estrela` / `--whatsapp` |

Ficam fora da regra, de propósito: o branco do texto sobre cor (`#fff`), a tinta do cupom impresso, os balões que imitam o WhatsApp e as cores de cada perfil da Equipe.

## 2. Fontes

- **Marca** (`--fonte-marca`): h1/h2, número do KPI, nome do produto no cardápio do cliente. **Texto** (`--fonte-texto`): o resto.
- Escala (px): **11** cabeçalho de tabela · **12** `.pequeno` e etiquetas · **13** secundário e chips · **14** corpo · **15** h3 · **18** título de janela no celular · **22** título de janela e h2 · **28** h1 e KPI. Campo de digitar no celular fica com 16 (o celular não aproxima a tela ao tocar).
- Número com `num` (algarismos de mesma largura), à direita nas tabelas (`dir`). Negativo: "− R$ 10,00" (`Fomito.moeda`).

## 3. Forma

- Raios: `--raio-sm` (6) botão pequeno e campo · `--raio-md` (10) campo, aviso e bloco · `--raio-lg` (14) cartão interno · `--raio-xl` (20) janela · `--raio-pill` chip e etiqueta. Sombras: `--sombra-sm`, `--sombra-md`, `--sombra-lg`.
- Espaços e alinhamento: classes de `base.css` em vez de `style=""`: `gap-0/2/4/6/8/10/12/16`, `flex-1`, `flex-none`, `min-0`, `quebra`, `sem-quebra`, `centro`, `a-direita`, `alinha-centro/topo/fim`, `largura-total`, `margem-0`. `style=""` só para valor calculado (largura de barra, cor do dado).

## 4. Componentes

| Para | Use |
|---|---|
| Lista com colunas | `tabela` dentro de `card painel-card`; no celular, cartões (`data-rotulo` em cada `td`, modelo de Caixas e Produtos) |
| Filtrar | chips `filtros-forma` + `chip-forma` (roxo cheio quando escolhido, 32 px, contador `chip-forma__n`) |
| Trocar a visão ou o modo (Por dia/Por mês, R$/%) | segmentado `filtros` + `filtro` |
| Seções da página | abas sublinhadas `abas` + `aba` |
| Número de destaque | KPI: rótulo + ícone `ic--sm` + valor `num` |
| Ação | 1 `btn--primario` por área; os outros `btn--contorno`; destrutivo `btn--perigo-texto`; só ícone `btn-icone` com `aria-label` |
| Valor em reais | `campo-moeda` (`Fomito.campoMoeda`), o "R$" dentro do campo |
| Liga/desliga | `interruptor` sempre com rótulo |
| Ordem | ▲ posição ▼ (`controleOrdem` em `cardapio.js`) |
| Janela | título + ✕ no topo; embaixo "Cancelar" à esquerda e a ação à direita (`Fomito.dialogo`); sem "Fechar" repetindo o ✕ |
| Vazio e carregando | `Fomito.vazio(texto, { icone, titulo, acao })` e `Fomito.carregando(texto)` |
| Exportar | `Fomito.menuExportar(itens)` |
| Topo dos apps garçom e motoboy | `topo-app` |

## 5. Ícones (`compartilhado/js/icones.js`)

Novo `mais` · editar `editar` · excluir `lixo` · fechar `fechar` · voltar `voltar` · ordem `cima`/`baixo` · imprimir `impressora` · WhatsApp `whatsapp` · buscar `busca` · pagamento `moeda`. Não repita o ícone de um item do menu com outro sentido. Tamanho: `ic--sm` (16 px) nos botões, KPIs e listas; 18 px só no menu e no topo.

## 6. Termos

Retirada · Mesa · Caixas · Frente de caixa · Em aberto nos convênios · "Pediu a conta" (azul) para a mesa pronta para pagar. **Excluir** apaga cadastro; **Remover** tira de uma lista; **Cancelar** fecha sem salvar; **Cancelar pedido** cancela o pedido. "Salvar" em janela, "Salvar alterações" em página. Botão no infinitivo, sem ponto final.

## 7. Antes de publicar uma tela

- 1280, 1366 e 390 px: sem rolagem lateral da página, sem texto quebrando no meio do nome.
- Tab e Enter alcançam tudo; botão só com ícone tem `aria-label`.
- Nenhum hex novo, nenhum `style=""` que uma classe resolve.
- O teste `linguagem` passa.
