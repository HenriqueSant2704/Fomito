# Fomito · Relatório de mudanças da Qualidade

Registro de **tudo que a Qualidade mudou no código**, com o motivo de cada mudança, para revisar com o gestor do projeto antes do merge.

| | |
|---|---|
| Responsável | Lucas (dono do comércio e Qualidade), com apoio do Claude Code |
| Base | branch `sistema-real`, commit `711e4be` (02/12/2026 01:42 UTC) |
| Branch de trabalho | `qualidade` (local; envio ao GitHub desativado até o merge combinado) |
| Destino | `main` (produção no Render), só no momento decidido pelo Lucas |

---

## 0. Como chegamos aqui

### 0.1 Auditoria (02/12/2026)

Quatro revisões independentes leram o código inteiro: servidor e segurança, regras de pedido e estoque, caixa e telas.

- **Conclusão:** a base é boa e acima da média. O preço é sempre calculado no servidor, o SQL é parametrizado, o caixa usa centavos inteiros, nada é apagado e quem fez cada coisa fica registrado.
- **Achados:** 12 bloqueadores antes de entregar ao cliente, mais itens importantes e lacunas de processo.
- **Organização:** os bloqueadores foram divididos em 4 lotes:
  1. Segurança
  2. Pedido e dinheiro
  3. Telas e rede
  4. Proteção dos testes

### 0.2 Ambiente local de trabalho

- O banco local é uma **cópia somente leitura do Neon** (PostgreSQL 18, em Docker, `127.0.0.1:5443`), com um banco `fomito_teste` separado para os testes.
- O Neon e o Render **não foram alterados**.

### 0.3 Decisões do Lucas (dono)

| Data | Decisão |
|---|---|
| 02/12/2026 | Trabalho local na branch `qualidade`; o merge para a `main` acontece só no momento combinado |
| 02/12/2026 | **Desconto e acréscimo: só o administrador.** Motoboy (e demais perfis) só registram o valor informado, sem alterar (entra no lote 2) |
| 02/12/2026 | Código de recuperação de senha do cliente passa de **4 para 6 números** |

---

## Lote 1 · Segurança ✅ (local, aguardando commit)

### 1.1 Texto do cliente virando código nas telas (XSS)

- **Problema:** o sistema só tirava `<` e `>` dos textos. As aspas passavam, então um cliente podia cadastrar um nome que "fecha" um atributo HTML e injeta código.
- **Prova:** a tela do motoboy mostrava esse nome dentro de `aria-label="Ligar para ..."`. O código rodaria no celular do motoboy, ou do admin se ele abrisse essa tela, e poderia finalizar entregas, criar usuários e baixar a lista de clientes.
- **O que mudou:**
  - O filtro central de todas as telas (`api.js`) passou a trocar a aspa reta `"` pela tipográfica `”`. Isso vale para tudo que vem de pedidos, comandas, clientes e caixa, em todas as telas de uma vez.
  - Criada a função única `Fomito.esc` (`utils.js`), que escapa `& < > " '`. Ela deve substituir, com o tempo, as 31 funções de escape locais que existem hoje, cada uma com regras diferentes.
  - A tela do motoboy usa `Fomito.esc` nos dois pontos vulneráveis (nome do cliente e bairro).
- **Arquivos:** `public/compartilhado/js/api.js`, `public/compartilhado/js/utils.js`, `public/motoboy/motoboy.js`
- **Efeito visível:** um nome com aspas, como `Bar do "Zé"`, aparece com aspas tipográficas, `Bar do ”Zé”`.
- **Pendente (manutenção):** trocar os 31 escapes locais por `Fomito.esc` e adicionar uma política de segurança (CSP) nas páginas.

### 1.2 Invasão de conta do cliente pelo "Esqueci a senha"

- **Problema:** o limite de pedidos de código usava o telefone como foi digitado. Bastava variar o formato (`5511...`, `(11) ...`, `11...`) para fugir do limite. Com um código de só 4 números, a chance de invadir uma conta em um dia passava de 50%. De quebra, o ataque disparava dezenas de mensagens no WhatsApp da loja, o que arrisca o banimento do número.
- **O que mudou:**
  - O limite passa a contar pelo **celular normalizado**: 6 códigos por hora **e 10 por dia** por conta.
  - O código passa a ter **6 números**, tanto para criar ou trocar a senha quanto para trocar o celular. As telas do cliente foram ajustadas: campo com 6 dígitos e textos atualizados.
- **Arquivos:** `src/rotas.js`, `src/servicos.js`, `public/cliente/cliente.js`
- **Efeito:** a chance de acertar o código cai de mais de 50% por dia para menos de 0,01% por dia.

### 1.3 Servidor inteiro caindo por uma falha do banco no WhatsApp

- **Problema:** quando o WhatsApp salvava a sessão e o banco falhava naquele instante, o erro não era tratado e o Node derrubava o processo. Todas as telas caíam e o Render precisava religar o servidor.
- **O que mudou:**
  - O salvamento da sessão e o tratamento de conexão do WhatsApp passaram a ter tratamento de erro.
  - Uma proteção global (`unhandledRejection`) registra no terminal qualquer erro desse tipo sem derrubar a loja.
- **Arquivos:** `src/whatsapp.js`, `src/server.js`

### 1.4 Erro do banco deslogando todo mundo

- **Problema:** se o banco demorava ou falhava ao conferir a sessão, o sistema apagava o login. Garçom, motoboy, atendente e clientes caíam para a tela de login no meio do serviço.
- **O que mudou:**
  - Só sai do login quem tem sessão **vencida ou adulterada**.
  - Falha do banco responde "O sistema perdeu a conexão por um instante. Tente de novo." e a pessoa continua logada.
  - Erros do tipo "fora do ar por um instante" (503) agora mostram essa mensagem clara, em vez de "Algo deu errado no servidor".
- **Arquivos:** `src/auth.js`, `src/server.js`

### Testes do lote 1

- **Novo arquivo** `test/seguranca.test.js`, com 8 verificações:
  - sessão mantida quando o banco cai (equipe e cliente);
  - sessão adulterada ou vencida continua saindo;
  - código com 6 números;
  - código errado ou incompleto é recusado;
  - formatos diferentes do mesmo celular somam no mesmo limite.
- **Suíte completa:** **97 de 97 passando** (eram 89).

---

## Lote 4 · Proteção dos testes ✅ (local, aguardando commit)

- **Problema:** os testes apagam tabelas (caixa, pedidos, comandas) do banco indicado em `DATABASE_URL_TESTE`, sem conferir nada. Colar a URL de produção por engano apagaria os dados reais.
- **O que mudou:** os testes só rodam se o banco tiver nome terminado em `_teste` (ou `_test`) **e** for diferente do `DATABASE_URL`. Caso contrário, param com uma mensagem explicando o motivo.
- **Arquivo:** `test/ajuda-banco.js`
- **Verificado:** apontar para o banco de uso (`fomito`) é recusado.

---

## Próximos lotes

| Lote | Conteúdo | Situação |
|---|---|---|
| 2 · Pedido e dinheiro | "Aceitar" em dois aparelhos pula para "pronto"; **desconto/acréscimo só pelo admin**; valor com ponto (`50.00`) virando R$ 5.000; reabertura e revisão do caixa | A fazer |
| 3 · Telas e rede | Tela travada ou desatualizada sem aviso com rede ruim; avisos do motoboy e do garçom no Android | A fazer |

## Pontos para discutir com o gestor

- O repositório `HenriqueSant2704/Fomito` é **público**. Para um produto comercial, deveria ser privado.
- O plano grátis do Render "dorme" sem acesso. Para a loja em produção, é preciso um plano pago.
- As credenciais do Neon passaram por uma conversa: **trocar a senha do banco e o `JWT_SECRET`** antes da produção.
- A senha mínima da equipe é de 4 caracteres, inclusive para o admin, e a conta da equipe não trava após várias tentativas erradas. Isso entra num próximo lote.
