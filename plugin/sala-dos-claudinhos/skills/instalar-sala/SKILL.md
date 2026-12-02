---
name: instalar-sala
description: Instala o que falta e sobe a Sala dos Claudinhos neste computador (Windows, macOS ou Linux; confere o Node.js, instala sem admin se faltar, sobe o servidor local da sala, põe esta conversa na sala e entrega o link). Use quando a pessoa pedir para instalar, configurar, subir, ligar, abrir ou consertar a Sala dos Claudinhos, ou disser que o /sala-dos-claudinhos reclamou do Node.
---

# Instalar e subir a Sala dos Claudinhos

A sala é um servidor local (só em 127.0.0.1) que vem dentro deste plugin. Ela precisa do **Node.js 22 ou mais novo**. Funciona no Windows, no macOS e no Linux. Fale com a pessoa em português, em frases curtas. Não mostre comandos longos para ela; rode você mesmo.

**Antes de baixar ou instalar qualquer coisa, peça confirmação à pessoa** (diga o quê, de onde e para qual pasta) e espere o "sim". Conferir versão, ler arquivos e subir a sala não precisam de confirmação.

Descubra o sistema primeiro (no Windows há `%LOCALAPPDATA%`; nos outros, `uname -s` responde `Darwin` no macOS e `Linux` no Linux) e siga só a parte dele.

## Onde estão as coisas

- Pasta do plugin: duas pastas acima da pasta desta skill (a "Base directory" que o Claude Code mostra ao carregar a skill termina em `skills\instalar-sala` ou `skills/instalar-sala`; o plugin é o que vem antes de `skills`).
- Iniciador: `<pasta do plugin>/servidor/iniciar.mjs`.
- Dados da pessoa (token, lista da ponte, log `sala.log`): `%USERPROFILE%\.sala-dos-claudinhos` no Windows, `~/.sala-dos-claudinhos` no macOS e no Linux.
- Caminho de um Node instalado fora do PATH: o arquivo `node.txt` nessa pasta (uma linha só, o caminho completo do `node.exe` ou do `node`). O comando `/sala-dos-claudinhos` usa esse arquivo quando não há `node` no PATH.

## 1. Achar um Node que sirva

Tente, nesta ordem, e fique com o primeiro que responder `v22` ou mais (`<caminho> --version`):

1. `node` (o do PATH);
2. o caminho escrito em `node.txt` (na pasta de dados), se o arquivo existir;
3. Windows: `%LOCALAPPDATA%\Programs\node\node.exe`;
   macOS e Linux: `~/.local/node/bin/node`, `/opt/homebrew/bin/node`, `/usr/local/bin/node`, `/usr/bin/node` e, se houver nvm, o node de `~/.nvm/versions/node/*/bin/` mais novo.

Achou: pule para o passo 3 (se ele não estiver no PATH, grave o caminho em `node.txt`, como no 2c).

## 2. Instalar o Node sem admin (só com o "sim" da pessoa)

Muitos computadores da empresa não têm admin. Explique em uma frase e pergunte: "Posso instalar o Node.js LTS só para o seu usuário, sem admin?"

### Windows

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

### macOS

**2a. Homebrew.** Se `brew` existir (`command -v brew`, ou `/opt/homebrew/bin/brew` nos Macs com chip Apple e `/usr/local/bin/brew` nos com Intel):

```sh
brew install node
```

Depois confira `/opt/homebrew/bin/node --version` (ou `/usr/local/bin/node`) e vá para 2c. O brew não precisa de admin depois de instalado; se ele não existir, **não instale o Homebrew** (pede admin): vá para 2b.

**2b. Arquivo oficial do nodejs.org.** Só de `https://nodejs.org/dist/`, nunca de outro site:

1. Leia `https://nodejs.org/dist/index.json` e pegue a primeira versão com `lts` diferente de `false` (ex.: `v24.11.1`).
2. Arquitetura: `uname -m` responde `arm64` (chip Apple) ou `x86_64` (Intel, use `x64`). Arquivo: `node-<versão>-darwin-<arq>.tar.gz`.
3. Numa pasta temporária nova e vazia (`mktemp -d`), baixe `https://nodejs.org/dist/<versão>/SHASUMS256.txt` e o arquivo (`curl -fsSLO <url>`).
4. Confira o SHA-256: `shasum -a 256 <arquivo>` tem de bater com a linha dele no `SHASUMS256.txt`. **Diferente: apague o arquivo, avise a pessoa e pare.**
5. Descompacte (`tar -xzf <arquivo>`) e mova o **conteúdo** da pasta `node-<versão>-darwin-<arq>` para `~/.local/node` (crie a pasta; se já existir uma versão velha lá, pergunte antes de substituir).
6. Confira `~/.local/node/bin/node --version` e apague a pasta temporária.
7. Para o terminal achar o Node, acrescente ao fim do `~/.zshrc` (o shell padrão do macOS), só se a linha ainda não estiver lá:

   ```sh
   export PATH="$HOME/.local/node/bin:$PATH"
   ```

**2c. Gravar o caminho.** Escreva o caminho completo do `node` que funcionou em `~/.sala-dos-claudinhos/node.txt` (crie a pasta se faltar). O app do Claude aberto pelo Dock não lê o `~/.zshrc`; o `node.txt` resolve isso.

### Linux

**2a. Pacote da distribuição.** Só se a pessoa tiver admin (sudo) e a versão do pacote for 22 ou mais (confira antes, por exemplo `apt-cache policy nodejs` ou `dnf info nodejs`). Pacote mais velho ou sem sudo: vá para 2b.

**2b. Arquivo oficial do nodejs.org.** Só de `https://nodejs.org/dist/`, nunca de outro site:

1. Leia `https://nodejs.org/dist/index.json` e pegue a primeira versão com `lts` diferente de `false` (ex.: `v24.11.1`).
2. Arquitetura: `uname -m` responde `x86_64` (use `x64`) ou `aarch64` (use `arm64`). Arquivo: `node-<versão>-linux-<arq>.tar.xz`.
3. Numa pasta temporária nova e vazia (`mktemp -d`), baixe `https://nodejs.org/dist/<versão>/SHASUMS256.txt` e o arquivo (`curl -fsSLO <url>`, ou `wget`).
4. Confira o SHA-256: `sha256sum <arquivo>` tem de bater com a linha dele no `SHASUMS256.txt`. **Diferente: apague o arquivo, avise a pessoa e pare.**
5. Descompacte (`tar -xJf <arquivo>`) e mova o **conteúdo** da pasta `node-<versão>-linux-<arq>` para `~/.local/node` (crie a pasta; se já existir uma versão velha lá, pergunte antes de substituir).
6. Confira `~/.local/node/bin/node --version` e apague a pasta temporária.
7. Para o terminal achar o Node, acrescente ao fim do `~/.bashrc` (e do `~/.zshrc`, se a pessoa usa zsh), só se a linha ainda não estiver lá:

   ```sh
   export PATH="$HOME/.local/node/bin:$PATH"
   ```

**2c. Gravar o caminho.** Escreva o caminho completo do `node` que funcionou em `~/.sala-dos-claudinhos/node.txt` (crie a pasta se faltar).

## 3. Subir a sala e pôr esta conversa nela

Rode o iniciador com o Node achado (o id desta conversa está na variável `CLAUDE_CODE_SESSION_ID`).

Windows (PowerShell):

```powershell
& "<node>" "<pasta do plugin>\servidor\iniciar.mjs" subir --sessao $env:CLAUDE_CODE_SESSION_ID --json
```

macOS e Linux:

```sh
"<node>" "<pasta do plugin>/servidor/iniciar.mjs" subir --sessao "$CLAUDE_CODE_SESSION_ID" --json
```

- Sem `CLAUDE_CODE_SESSION_ID`: rode sem `--sessao` e peça à pessoa para digitar `/sala-dos-claudinhos` nesta conversa.
- Porta: a padrão é 4777. Se a pessoa trocou a porta nas configurações do plugin, acrescente `--porta <n>`.
- A resposta é uma linha JSON com `ok`, `estado`, `mensagem` e `url`. O servidor sobe desligado desta conversa: continua no ar quando ela fechar.
- `estado: "antiga"`: há uma sala mais velha no ar; ofereça trocar e, com o "sim", rode o mesmo comando com `reiniciar` no lugar de `subir`.
- `estado: "ocupada"`: outro programa usa a porta; sugira trocar a porta nas configurações do plugin.
- `ok: false` em outro caso: leia as últimas linhas do `sala.log` (na pasta de dados) e explique.

## 4. Entregar

Diga à pessoa, curto:

- o endereço (`url`, normalmente http://localhost:4777) para abrir no navegador;
- que esta conversa já está na sala, e que outras entram com `/sala-dos-claudinhos` nelas ou pelo botão **Chamar** da sala;
- se ela quiser a sala sempre no ar quando o computador ligar: `/sala-dos-claudinhos sempre` (no Windows, um atalho na pasta Inicializar; no macOS, um LaunchAgent; no Linux, um serviço do systemd do usuário. No Linux, para ficar no ar mesmo sem ela entrar no computador: `loginctl enable-linger`).

Se a ponte desta conversa não aparecer em alguns segundos, peça `/reload-plugins` (no app desktop, depois de instalar o plugin, às vezes é preciso).
