# Lote 3 · Telas e rede · plano técnico

Origem:
- auditoria da Qualidade (`RELATORIO-MUDANCAS.md`, "Próximos lotes");
- D10 em `PLANO-DE-PUBLICACAO.md`: decidido em 06/12 que entra antes da publicação.

Base: `qualidade` em `cc1f674`.

## Como está hoje (06/12/2026)

- **Nenhuma tela avisa quando a rede cai.** As buscas de 3 s falham em silêncio (`api.js` ~328) e os contadores "há X min" continuam andando. A tela parece viva, mas está parada.
- **Envio sem prazo.**
  - O `fetch` não tem AbortController.
  - Um POST pendurado trava todos os botões (`body.ocupado`, `base.css` ~312) sem mensagem até o Chrome desistir.
  - Na abertura, a tela de carregamento pode girar para sempre.
- **SSE.**
  - Diante de uma resposta HTTP de erro (502/503 no deploy), o EventSource fecha de vez e não volta.
  - O `: ping` do servidor não é visto pelo JS, então uma conexão morta sem fechar não é percebida.
  - A reserva fica numa busca a cada 20 s.
- **Resposta antiga sobrescreve nova.** `aplicar()` não confere a ordem.
- **Envios que duplicam se a resposta se perde e a pessoa tenta de novo:**
  - `POST /pedidos` (cardápio do cliente e painel): **pedido em dobro**;
  - `POST /comandas/lancar` (QR, garçom, painel): **rodada em dobro na cozinha**;
  - `POST /convenios/:tel/receber`: recebimento em dobro.

  Já protegidos:
  - movimentação manual e repasse (`chave`);
  - venda da Frente de caixa (`frenteChave`, que é o modelo a seguir);
  - avançar, entregar, pagar, fechar conta e status da rodada (protegidos pelo status).
- **"Fechar conta" vai pelo número da mesa.** Uma nova tentativa poderia fechar outra comanda da mesma mesa. O `esperado` da Etapa 3 quase sempre barra isso.
- **Avisos no Android.**
  - `new Notification()` lança erro no Chrome do Android, então **a notificação nunca aparece**.
  - O Chrome ignora `vibrate` com a página escondida.
  - O ícone é SVG, e o Android pede PNG.
  - A `tag` fixa "pronto" do motoboy substitui a notificação anterior sem tocar.
  - Não há Service Worker, manifest, Wake Lock nem Web Push.
  - Com a tela bloqueada, a página é congelada e nada toca.

## Desenho

- **3A · Conexão e indicador** (`api.js`, novo `rede.js` com a lógica pura e testável, `avisos.js`):
  - prazos: GET 10 s, POST 20 s, envios grandes 90 s;
  - uma busca por vez, com número de sequência (descarta a resposta antiga);
  - recuo nas falhas: 2, 4, 8 e 15 s, com variação;
  - vigia do SSE com o evento `oi` a cada 20 s, recriando a conexão quando ela fecha ou fica muda;
  - estados de conexão `ok`, `instavel` e `sem`;
  - faixa no topo com a hora da última atualização e o botão "Tentar agora";
  - sem internet, nenhum envio sai;
  - rotas críticas (fechar conta, pagar, entregar, avançar, cancelar, abrir e fechar caixa, convênio, movimentos, venda da frente) fazem uma busca rápida antes de enviar;
  - "Sem resposta do servidor. A operação pode ter sido registrada. Confira a tela antes de repetir.";
  - `acao()` sincroniza também no erro;
  - a abertura tenta de novo sozinha;
  - opcional: aviso "Nova versão do sistema".
- **3B · Avisos no Android, sem push:**
  - `sw.js` mínimo, sem cópia offline;
  - `showNotification` com `renotify`, `tag` por pedido e PNG;
  - quadro de avisos honesto, com "Enviar aviso de teste";
  - "Manter a tela acesa" (Wake Lock);
  - som retomado ao voltar para a tela;
  - apps instaláveis "Garçom" e "Entregas" (manifest).
- **3C · Chave de envio** (depois da Etapa 3 juntada):
  - `POST /pedidos` com `dados.envio` e índice único parcial no fim do `schema.sql`;
  - rodada com `chave` dentro da trava da comanda;
  - convênio com `chave`;
  - "fechar conta" levando o `numero` da comanda;
  - telas guardando a chave enquanto o conteúdo não muda;
  - mensagens específicas para o 409 depois de uma tentativa "sem resposta".
- **3D · Web Push** (decisão do dono):
  - para garçom e motoboy, em três eventos: pronto para servir, conta pedida, pronto para entrega;
  - VAPID por variável de ambiente, com o recurso desligado sem ela;
  - tabela `push_inscricoes` e a biblioteca `web-push`;
  - a mensagem não leva dados do cliente;
  - "Sair" e a troca de senha apagam as inscrições da pessoa;
  - sem custo mensal; cerca de 1 a 1,5 dia;
  - não trava a publicação se não estiver conferido a tempo.

## Ordem

- **Juntos:** 3A e 3B podem começar já. A Etapa 3 não mexe em `api.js` nem em `avisos.js`.
- **Depois da Etapa 3 juntada:** 3C e 3D.
- **Frente de caixa:** ela usa `fetch` direto (`frPost`). A 3A oferece `Fomito.api(..., { semTravar, manter })`, e a Frente passa a usar quando as duas estiverem na `qualidade`.

## Testes

- `rede.js` puro, com `mock.timers`;
- `avisos.js` (`retry` e `oi`);
- 3C no banco: a mesma chave, em sequência e ao mesmo tempo, gera um pedido, uma rodada e um recebimento só; chave de outro aparelho dá 409; "fechar" com outro número dá 409;
- 3D com um enviador falso.

Roteiro manual no computador (aba Rede: Offline, Slow 3G) e nos celulares reais da equipe. O teste no celular precisa de HTTPS.

## Riscos

- A chamada repetida de `sincronizar` depois de `sessaoCaiu` com a regra de uma busca por vez precisa de teste.
- O prazo de 20 s pode marcar como "sem resposta" um envio lento. Por isso a 3C entra antes da publicação.
- A faixa fixa pode cobrir o topo do garçom e do motoboy.
- O Android varia por aparelho (congelamento, bateria agressiva da Xiaomi e da Samsung).
- Depois de registrado, o Service Worker só sai com um `sw.js` que se remove.

## Decisões do dono

Ver PLANO-CAIXA-E-CONFIGURACOES.md (Web Push na v1; limites do celular; aparelhos da equipe).
