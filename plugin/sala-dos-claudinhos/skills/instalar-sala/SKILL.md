---
name: instalar-sala
description: Instala o que falta e sobe a Sala dos Claudinhos neste computador (confere o Node.js, instala sem admin se faltar, sobe o servidor local da sala, põe esta conversa na sala e entrega o link). Use quando a pessoa pedir para instalar, configurar, subir, ligar, abrir ou consertar a Sala dos Claudinhos, ou disser que o /sala-dos-claudinhos reclamou do Node.
---

# Instalar e subir a Sala dos Claudinhos

A sala é um servidor local (só em 127.0.0.1) que vem dentro deste plugin. Ela precisa do **Node.js 22 ou mais novo**. Fale com a pessoa em português, em frases curtas. Não mostre comandos longos para ela; rode você mesmo.

**Antes de baixar ou instalar qualquer coisa, peça confirmação à pessoa** (diga o quê, de onde e para qual pasta) e espere o "sim". Conferir versão, ler arquivos e subir a sala não precisam de confirmação.

## Onde estão as coisas

- Pasta do plugin: duas pastas acima da pasta desta skill (a "Base directory" que o Claude Code mostra ao carregar a skill termina em `skills\instalar-sala`; o plugin é o que vem antes de `skills`).
- Iniciador: `<pasta do plugin>\servidor\iniciar.mjs`.
- Dados da pessoa: `%USERPROFILE%\.sala-dos-claudinhos` (token, lista da ponte, log `sala.log`).
- Caminho de um Node instalado fora do PATH: `%USERPROFILE%\.sala-dos-claudinhos\node.txt` (uma linha só, o caminho completo do `node.exe`). O comando `/sala-dos-claudinhos` usa esse arquivo quando não há `node` no PATH.

## 1. Achar um Node que sirva

Tente, nesta ordem, e fique com o primeiro que responder `v22` ou mais (`<caminho> --version`):

1. `node` (o do PATH);
2. o caminho escrito em `%USERPROFILE%\.sala-dos-claudinhos\node.txt`, se o arquivo existir;
3. `%LOCALAPPDATA%\Programs\node\node.exe`.

Achou: pule para o passo 3.

## 2. Instalar o Node sem admin (só com o "sim" da pessoa)

Muitos computadores da empresa não têm admin. Explique em uma frase e pergunte: "Posso instalar o Node.js LTS só para o seu usuário, sem admin?"

**2a. winget, escopo de usuário.** Se `winget` existir:

```powershell
winget install --id OpenJS.NodeJS.LTS --scope user --silent
```

Se o winget pedir para aceitar os termos da fonte ou do pacote, mostre isso à pessoa e só repita com `--accept-source-agreements --accept-package-agreements` se ela concordar. Se ele pedir elevação (UAC), falhar ou não existir, vá para 2b. Depois de instalar, a janela atual não vê o PATH novo: procure o `node.exe` (por exemplo em `%LOCALAPPDATA%\Programs\nodejs\` ou dentro de `%LOCALAPPDATA%\Microsoft\WinGet\Packages\`), confira `--version` e grave o caminho em `node.txt` (passo 2c).

**2b. Zip oficial do nodejs.org.** Só de `https://nodejs.org/dist/`, nunca de outro site:

1. Leia `https://nodejs.org/dist/index.json` e pegue a primeira versão com `lts` diferente de `false` (ex.: `v24.11.1`).
2. Arquitetura: `arm64` se `$env:PROCESSOR_ARCHITECTURE` for `ARM64`, senão `x64`. Arquivo: `node-<versão>-win-<arq>.zip`.
3. Baixe `https://nodejs.org/dist/<versão>/SHASUMS256.txt` e o zip para uma pasta temporária nova e vazia.
4. Confira o SHA-256 do zip (`Get-FileHash -Algorithm SHA256`) com a linha do `SHASUMS256.txt`. **Diferente: apague o zip, avise a pessoa e pare.**
5. Descompacte (`Expand-Archive`) na pasta temporária e mova o **conteúdo** da pasta `node-<versão>-win-<arq>` para `%LOCALAPPDATA%\Programs\node` (crie a pasta; se já existir uma versão velha lá, pergunte antes de substituir).
6. Confira `%LOCALAPPDATA%\Programs\node\node.exe --version` e apague a pasta temporária.

**2c. Gravar o caminho.** Escreva o caminho completo do `node.exe` que funcionou em `%USERPROFILE%\.sala-dos-claudinhos\node.txt` (crie a pasta se faltar). Não mexa no PATH do sistema.

## 3. Subir a sala e pôr esta conversa nela

Rode o iniciador com o Node achado (o id desta conversa está na variável `CLAUDE_CODE_SESSION_ID`):

```powershell
& "<node>" "<pasta do plugin>\servidor\iniciar.mjs" subir --sessao $env:CLAUDE_CODE_SESSION_ID --json
```

- Sem `CLAUDE_CODE_SESSION_ID`: rode sem `--sessao` e peça à pessoa para digitar `/sala-dos-claudinhos` nesta conversa.
- Porta: a padrão é 4777. Se a pessoa trocou a porta nas configurações do plugin, acrescente `--porta <n>`.
- A resposta é uma linha JSON com `ok`, `estado`, `mensagem` e `url`. O servidor sobe desligado desta conversa: continua no ar quando ela fechar.
- `estado: "antiga"`: há uma sala mais velha no ar; ofereça trocar e, com o "sim", rode o mesmo comando com `reiniciar` no lugar de `subir`.
- `estado: "ocupada"`: outro programa usa a porta; sugira trocar a porta nas configurações do plugin.
- `ok: false` em outro caso: leia as últimas linhas de `%USERPROFILE%\.sala-dos-claudinhos\sala.log` e explique.

## 4. Entregar

Diga à pessoa, curto:

- o endereço (`url`, normalmente http://localhost:4777) para abrir no navegador;
- que esta conversa já está na sala, e que outras entram com `/sala-dos-claudinhos` nelas ou pelo botão **Chamar** da sala;
- se ela quiser a sala sempre no ar quando o Windows ligar: `/sala-dos-claudinhos sempre`.

Se a ponte desta conversa não aparecer em alguns segundos, peça `/reload-plugins` (no app desktop, depois de instalar o plugin, às vezes é preciso).
