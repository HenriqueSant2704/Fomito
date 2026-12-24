# Ligação do Controle com os outros sistemas

É assim que o Controle cria, suspende, libera e mostra os números de um cliente que mora em outro sistema da neorq. Hoje: SocietyClub. Serve de modelo para os próximos.

## Regras

- Só de servidor para servidor. `Authorization: Bearer <chave>`, JSON. A chave (32 letras ou mais) fica nas variáveis dos dois servidores e nunca vai para o navegador.
- No Controle: `<CODIGO>_URL` (ex.: `SOCIETYCLUB_URL=http://127.0.0.1:3004/api/neorq`) e `<CODIGO>_CHAVE`. O código é o da tabela `sistemas`, em maiúsculas.
- Sem resposta em 5 segundos, o Controle abre normalmente e avisa que aquele sistema não respondeu.
- Ficam só no Controle: responsável, WhatsApp, quem suspendeu e por quê.
- A senha do primeiro acesso aparece uma vez e não é guardada nem registrada.

## Pedidos

Cliente: `{ id, referencia, nome, cidade, situacao: "ativo"|"suspenso", link, criado_em, numeros: [{ nome, valor }] }`. `referencia` é o número do cliente no Controle, ou `null` nos que já existiam antes da ligação.

| Pedido | Resposta |
|---|---|
| `GET /clientes` | `{ clientes: [cliente] }` |
| `POST /clientes` `{ referencia, nome, cidade, endereco, cor, admin_nome, admin_email }` | 201 `{ cliente, primeiro_acesso: { link, usuario, senha } }`. A mesma `referencia` de novo: 200, o mesmo cliente e `primeiro_acesso: null` |
| `PUT /clientes/:id/referencia` `{ referencia }` | `{ cliente }` (liga um que já existe) |
| `POST /clientes/:id/nova-senha` | `{ primeiro_acesso }` do administrador principal |
| `POST /clientes/:id/suspender` e `/reativar` | `{ cliente }`; repetir não dá erro |

Erros: `{ erro, campo? }` com 401 (chave), 404, 409 (endereço, e-mail ou referência em uso; `nova-senha` sem administrador ativo), 422 (campo inválido) e 503 (sem chave configurada). O texto de `erro` aparece na tela do Controle: escreva para uma pessoa ler.

## Quando a resposta se perde

Se o outro sistema recusou, nada fica cadastrado no Controle. Se a resposta não chegou, o cliente fica no Controle sem ligação e a tela avisa; "Criar no ..." repete com a mesma `referencia` e encontra o que já foi criado, sem duplicar.

## Ligar um sistema novo

1. O sistema novo atende os pedidos acima.
2. Na tela Sistemas, criar o sistema. O código é o nome em minúsculas, sem acento nem espaço.
3. Pôr as duas variáveis no servidor do Controle e reiniciar.
4. Se ele pede endereço e cor ao criar, acrescentar o código em `PEDE`, no começo de `public/sistemas.js`. Sem isso, dá para trazer e ligar clientes, mas não criar.
