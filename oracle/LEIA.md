# Atualização automática no Oracle

As máquinas podem aparecer como `neorq-sistema` e `neorq-banco` (nome novo, 22/12/2026): são as mesmas `fomito-sistema` e `fomito-banco` daqui.

Na máquina `fomito-sistema`, um programa confere o GitHub a cada minuto. Quando chega mudança, ele atualiza sozinho cada sistema que ela afeta. O repositório pode ficar privado: a máquina baixa com a chave de leitura (Deploy key "fomito-sistema Oracle").

## Quem ele atualiza
Todo sistema que tem as três coisas: pasta `/opt/fomito/<nome>` (baixada com git), `/etc/fomito/<nome>.env` com `PORT` e serviço `fomito@<nome>` ligado (`systemctl enable`). Sistema novo entra sozinho, sem mexer aqui.

Cada pasta segue o ramo em que foi baixada: Teste e financeiro seguem `sistema-real`; restaurante em produção deve ser baixado com `git clone -b main`.

## Como atualiza
1. Se a mudança não é daquele sistema, só acompanha a versão e não reinicia. O financeiro olha a pasta `controle/`; os restaurantes olham o resto, menos `docs/`, `test/`, `oracle/` e `.github/`.
2. Prepara a versão nova numa pasta ao lado, com o sistema no ar.
3. Troca a pasta, reinicia (alguns segundos) e confere `/saude`.
4. Se a nova não abrir, volta para a anterior e não insiste nela até chegar outra. Se a anterior também não abrir, o problema é outro (banco, máquina) e ele tenta de novo a cada 15 minutos.

A volta é só do código: o que a versão nova já mudou no banco fica. Por isso, mudança de banco tem que continuar funcionando com a versão anterior.

## Usar (na fomito-sistema)
    sudo fomito-atualiza lista                          versão de cada sistema
    sudo fomito-atualiza                                conferir agora
    sudo journalctl -u fomito-atualiza -n 50 -o short   o que ele fez
    sudo systemctl stop fomito-atualiza.timer           pausar (volta com start ou ao reiniciar a máquina)

Não edite o código direto na máquina: a próxima atualização apaga.

Aviso por e-mail (opcional): `AVISO_URL="https://hc-ping.com/..."` em `/etc/fomito-atualiza.conf`. Ele chama esse endereço quando está tudo certo e `/fail` quando uma versão não entrou.

## Instalar ou trocar este programa
Ele não troca a si mesmo. Na fomito-sistema:

    sudo -H -u fomito git -C /opt/fomito/teste fetch -q origin sistema-real && sudo -H -u fomito git -C /opt/fomito/teste show FETCH_HEAD:oracle/instalar.sh | sudo bash

## Restaurante em produção (`fomito-restaurante` e `copiar-banco.sh`)
Cada restaurante tem usuário (`fomito-<nome>`), pasta, `.env` e banco só dele: o código do Teste, que entra sozinho, não consegue ler as senhas nem trocar a pasta de um restaurante. Segue o ramo `main`.

Montar sem a loja usar (ensaio):
1. fomito-sistema: `sudo fomito-restaurante preparar <nome>`. Mostra a linha `SCRAM-SHA-256...` (não serve para entrar no banco).
2. fomito-banco: colar `copiar-banco.sh` com `@@MODO@@` = `ensaio`, `@@NOME@@`, `@@LOJA@@` = parte do nome da loja e `@@ANTIGO@@` = endereço antigo. Ele pede a linha do passo 1 e o DATABASE_URL. No Neon ele só lê. A sessão do WhatsApp e os aparelhos das notificações ficam de fora.
3. fomito-sistema: `sudo fomito-restaurante ligar <nome> <endereço>`. No ensaio, WhatsApp e notificações são simulados: nada chega aos clientes. A Mensalidade não aparece.

Dia da troca, com a loja fechada:
1. Render: criar a variável `MUDOU_PARA=https://<endereço>` (precisa da versão da `main` com `src/mudou.js`). O servidor antigo solta o banco e o WhatsApp e só leva para o endereço novo, inclusive o QR das mesas.
2. fomito-sistema: `sudo fomito-restaurante parar <nome>`.
3. fomito-banco: `copiar-banco.sh` com `@@MODO@@` = `valer`. Recusa se o endereço antigo ainda não leva ao novo. Apaga a cópia do ensaio e marca o banco como valendo: depois disso ele não aceita outra cópia por cima.
4. fomito-sistema: `sudo fomito-restaurante valer <nome>`.
5. No painel do restaurante, como administrador: Configurações › Financeiro, colar a chave que o neorq Controle mostrou ao cadastrar. A Mensalidade aparece na hora.

Depois da troca, todos entram de novo com a mesma senha e ligam de novo as notificações, porque o endereço mudou.
Voltar sem perder o que vendeu no Oracle:
1. fomito-sistema: `sudo fomito-restaurante parar <nome>`.
2. fomito-banco: colar `voltar-banco.sh` com `@@NOME@@` e `@@LOJA@@`. Guarda o que está no Neon em `/var/lib/postgresql/neon_<nome>_<data>.dump`, leva tudo do Oracle de uma vez (se falhar, o Neon fica como estava) e compara as tabelas. A sessão do WhatsApp vai junto.
3. Render: apagar `MUDOU_PARA`.

Trocar o `fomito-restaurante` pela versão nova (ele não se troca sozinho), na fomito-sistema:

    sudo -H -u fomito git -C /opt/fomito/teste fetch -q origin sistema-real && sudo -H -u fomito git -C /opt/fomito/teste show FETCH_HEAD:oracle/fomito-restaurante | sudo install -m 755 /dev/stdin /usr/local/sbin/fomito-restaurante

O Teste e o financeiro continuam os dois com o usuário `fomito`.
