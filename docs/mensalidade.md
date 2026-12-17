# Mensalidade do Fomito no painel do restaurante

O dono do restaurante vê e paga a mensalidade do sistema no próprio painel. A equipe Fomito confere e confirma no
**controle central** (pasta `controle/`, hospedagem própria).

## Como os dois se juntam

```
Painel do restaurante (Render do restaurante)          Controle central (Render do controle)
  tela → /api/mensalidade (src/mensalidade.js)  ──────►  /api/restaurante/mensalidade
                                                 chave   /api/restaurante/faturas/:id/comprovante
```

- Cada restaurante tem uma **chave** própria, criada no controle quando o restaurante é cadastrado.
- No Render do restaurante, em *Environment*, ficam duas variáveis:
  - `CONTROLE_URL`: o endereço do controle (ex.: `https://fomito-controle.onrender.com`)
  - `CONTROLE_CHAVE`: a chave desse restaurante
- Sem as duas, o campinho da mensalidade não aparece e nada muda no painel.
- Quem conversa com o controle é o servidor do painel; o navegador nunca vê a chave.

## Quem vê

Permissão **Ver a mensalidade do Fomito** (`mensalidade.ver`, grupo Gestão da Equipe). O administrador sempre vê.
O atendente só vê se o perfil dele, ou a própria pessoa, tiver essa permissão (desligada no padrão do atendente).
Sem ela não aparecem o campinho, o lembrete, a faixa nem a página, e o servidor recusa `/api/mensalidade*`.
Se a permissão for tirada com o painel aberto, tudo some na próxima atualização do acesso.

## O que o restaurante vê

- Campinho **Mensalidade Fomito** abaixo da logo, com a situação: Em dia, Vence em N dias, Vencida há N dias, Em análise.
- A fatura aparece 20 dias antes do vencimento (todo dia 5). A partir de 10 dias antes: janela ao abrir o painel e faixa
  no topo das páginas, até informar o pagamento.
- **Pagar**: chave Pix, nome da conta e valor. **Já paguei**: comprovante obrigatório (foto ou PDF, até 5 MB) e a data.
  A fatura fica **Em análise** até a equipe confirmar no controle (vira **Paga**) ou recusar (volta com o motivo).
- O painel pergunta ao controle ao abrir e de 30 em 30 minutos (a resposta fica guardada 5 minutos no servidor).
  Se o controle estiver fora do ar, aparece "Não deu para carregar a mensalidade agora" e o resto do painel segue normal.

## Testes

`test/mensalidade.test.js` sobe um controle de mentira no mesmo formato e confere a ponte.
