# Impressão direta (Fomito Impressora)

O navegador não deixa um site escolher a impressora nem o tamanho do papel: quem manda é o driver do Windows.
No 3 Irmãos (Elgin i9 instalada como "USB", driver genérico) o Chrome só oferecia A4 e a notinha saía encavalada.

O programa **Fomito Impressora** resolve isso sem driver: o painel manda a notinha para `http://localhost:9123`,
e o programa envia direto para a impressora em ESC/POS (modo RAW do Windows): letra da própria impressora,
48 colunas na bobina de 80 mm, notinha centralizada e corte do papel no fim.

## Instalar (uma vez por computador)
1. Painel › Configurações › Impressora e som › Impressão direta › **Baixar o programa**.
2. Abrir o arquivo `instalar-fomito-impressora.cmd` (se o Chrome/Windows avisar, "Manter" e "Executar assim mesmo").
   Não precisa de administrador. Ele fica em `%LOCALAPPDATA%\FomitoImpressora` e liga sozinho com o Windows
   (atalho `FomitoImpressora.vbs` na pasta Inicializar).
3. Voltar ao painel, **Procurar de novo**, ligar "Usar a impressão direta neste computador" e escolher a impressora.
   Se o Chrome perguntar se o site pode acessar apps e serviços deste aparelho, **Permitir**.
4. **Imprimir cupom de teste**.

Se o programa não responder, o painel abre a impressão do navegador, como antes (nenhuma notinha se perde).

## Arquivos
- `public/impressora/instalar-fomito-impressora.cmd`: instalador (parte .cmd) + o programa em PowerShell (depois de `#FOMITO-PS1`).
- `public/compartilhado/js/alertas.js`: `impressaoDireta` (ler/salvar no localStorage, status, enviar) e `imprimirTexto`.
- `public/painel/painel.js`: cartão "Impressão direta" (`cartaoImpressaoDireta`, `procurarImpressaoDireta`).
- Registro do programa: `%LOCALAPPDATA%\FomitoImpressora\registro.txt`.
- Só aceitam mandar imprimir: sites `https://*.onrender.com`, o próprio computador e endereços em `origens.txt` na mesma pasta.
