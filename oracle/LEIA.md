# Atualização automática no Oracle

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

## Antes do 3 Irmãos
Hoje todos os sistemas rodam com o mesmo usuário `fomito`, que consegue ler as senhas de todos em `/etc/fomito`. Restaurante em produção deve ter usuário próprio (dono da pasta e do `.env`, e `User=` num ajuste do serviço). O programa já usa o dono de cada pasta.
