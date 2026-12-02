# Sala dos Claudinhos

Uma sala de escritório em pixel art onde cada sessão do **Claude Code** com a ponte ligada vira um claudinho laranja.
Quem está trabalhando senta e digita; quem tem dúvida levanta, acena e ganha um balão de **?**; quem está de folga
toma café, rega a planta, olha a janela ou cochila no sofá. Subagentes viram agentes secretos de terno e óculos
escuros que rodeiam quem os chamou.

Clique num claudinho para abrir o crachá dele numa janela no meio da tela: estado, projeto, branch, o que está
fazendo agora, arquivos mexidos, a conversa ao vivo e uma caixa para responder. A sala fica escurecida atrás e
segue animando. Com largura sobrando, são duas colunas: à esquerda o crachá, o contexto e as respostas enviadas
(a mais nova em cima, com a situação de cada uma e Entregar agora, rolando sozinhas); à direita a conversa, com
toda a altura que sobra, e a caixa de resposta, que cresce com o texto. Ferramentas seguidas viram um grupo que
abre. A conversa desce sozinha para a última mensagem ao abrir e quando chega outra; se você subiu para ler,
aparece a pílula **↓ nova mensagem**. Com a janela estreita (menos de 600 px) ou no celular, uma coluna só:
crachá, conversa, resposta e as respostas enviadas (que fecham). Fecha com Esc, clique fora ou Fechar; o foco fica preso na janela e volta para onde
estava ao fechar.

Apertar e segurar um claudinho (uns 250 ms, ou apertar e arrastar mais de 6 px) pega ele no colo: sobe um
pouquinho, fica de olhos arregalados com as perninhas balançando, e os agentes secretos dele correm em volta,
aflitos. Ao soltar, cai, achata no chão e levanta uma poeirinha (com o som ligado, um tum grave). Cai sempre em
chão livre: em cima de mesa, móvel, parede ou da barra de controles, vai para o ponto livre mais perto. Depois
volta para a mesa, se está trabalhando, ou segue de folga. É só enfeite: não muda nada da sessão, do servidor ou
da ponte. Com movimento reduzido, só é posto no chão, sem queda nem poeira. Clique rápido abre o crachá como antes.

Os agentes secretos também vão para o colo do mesmo jeito: segurar (ou arrastar) um deles o levanta, aflito, de
óculos tortos, uma gota de suor e o braço do walkie-talkie abanando. Solto, desce devagarinho, achata, levanta uma
poeirinha menor (4 a 6 grãos) e volta correndo para a roda em volta do chefe, onde quer que o chefe esteja agora.
Cai nas mesmas regras de chão livre; com movimento reduzido, só é posto no chão. O agente pequeno tem uma folga em
volta para ser pego; em cima do desenho dele, ganha do chefe e da plaquinha, mas a folga nunca rouba o chefe.
Clique rápido num agente abre o dossiê dele como antes. Um de cada vez: enquanto um está no colo, o outro não é pego.

A janela se arrasta pela barra do crachá e se redimensiona pela borda direita, pela de baixo e pelo canto
(mínimo 420×320, máximo 92% × 86% da tela). A barra nunca sai da tela. Ao fechar, posição e tamanho ficam
guardados no navegador (`localStorage`, chave `sala.cracha.geo`) e a próxima conversa abre no mesmo lugar; se não
couber mais, é ajustada. **Centralizar** (ou clique duplo na barra) volta ao meio no tamanho padrão. As duas
colunas viram uma quando a janela fica estreita. No celular a janela ocupa a largura toda e não se arrasta.

Projeto pessoal, roda só na sua máquina. Não há servidor na nuvem, não há chamada de rede além de `127.0.0.1`.
Roda no Windows, no macOS e no Linux. Os caminhos deste README estão no jeito do Windows: no macOS e no Linux,
`%USERPROFILE%` é `~` e a barra é `/` (a pasta de dados é `~/.sala-dos-claudinhos`).

**Só aparecem as conversas com ponte.** A conta do Claude é dividida com outras pessoas, então a sala não mostra
tudo o que está no disco: uma conversa só entra quando está na lista da ponte e o mod dela está conectado
(veja [Quem aparece na sala](#quem-aparece-na-sala-a-lista-da-ponte)).

## Como rodar

Precisa de Node 22.18 ou mais novo (o servidor roda TypeScript direto no Node). Aqui: `C:\nvm4w\nodejs`, Node 24.

```powershell
cd C:\Github\sala-dos-claudinhos
npm install
npm start          # constrói o front e sobe em http://127.0.0.1:4777
```

Para mexer no código: `npm run dev` sobe o servidor com `--watch` e o Vite em http://127.0.0.1:5177
(o Vite repassa `/api` para a porta 4777).

Outros comandos: `npm test` (testes), `npm run typecheck`, `npm run serve` (sobe sem reconstruir),
`npm run ponte` (lista da ponte, abaixo).

A porta muda com `SALA_PORT`. O `.claude/launch.json` tem a configuração `sala` para abrir no painel de prévia.

Para conferir o visual sem depender das sessões reais, a página aceita:

- `?demo=18`: sala com 18 claudinhos inventados que mudam de estado sozinhos (não grava nada); o crachá de cada
  um traz uma conversa e respostas enviadas inventadas, e a conversa ganha uma mensagem a cada 14 s;
- `?hora=22`: força a hora do dia (manhã, tarde, pôr do sol, noite com abajures acesos, madrugada de pijama);
- `?vitrine`: folha com todas as poses, fantasias, o agente secreto e os balões, ampliada.

## Plugin único (para colegas)

`plugin/sala-dos-claudinhos` é a sala inteira num plugin do Claude Code, para instalar sem clonar o repositório
nem rodar `npm`: a ponte (a mesma de `mod/sala-ponte`), o servidor num arquivo só (`servidor/sala.mjs`), o
front construído (`servidor/web/`), o iniciador (`servidor/iniciar.mjs`), a vigia do "sempre no ar" e uma skill
(`instalar-sala`) que guia o Claude a instalar o Node sem admin (Windows, macOS e Linux) e subir a sala. O marketplace é
`plugin/.claude-plugin/marketplace.json`. O README dos colegas está em `plugin/sala-dos-claudinhos/README.md`.

- `npm run plugin` gera `servidor/`, `hooks/ponte.ts` (cópia da ponte do mod sem o comando e o session.start
  dele, entre as marcas `<so-no-mod>`) e a versão do `plugin.json` a partir do código (esbuild + vite). O pacote
  gerado fica versionado: a distribuição é a pasta. `hooks/register.ts`, a skill e o README são escritos à mão.
- O servidor responde `GET /api/versao` (sem token) e desliga com `POST /api/ponte/desligar` (token, `x-sala`,
  JSON). Empacotado, a configuração vai para `%USERPROFILE%\.sala-dos-claudinhos\config.json` em vez de
  `config.local.json`.
- O iniciador sobe o servidor desacoplado (`spawn` com `detached`, saída no `sala.log`, `unref`; igual nos três
  sistemas, sem `cmd` nem shell), põe uma conversa na lista (`--sessao`), reinicia (`reiniciar`) e liga ou
  desliga o "sempre" (`sempre`, `sempre-desligar`). A vigia lê `servidor.json` (o node, o servidor e a porta,
  regravados a cada subida, porque a pasta do plugin muda a cada versão), sobe a sala se ela cair e só espera se
  a porta estiver em uso. Desligar o "sempre" não derruba a sala no ar.
  - **Windows:** atalho "Sala dos Claudinhos (plugin).lnk" na pasta Inicializar e a vigia copiada para
    `%USERPROFILE%\.sala-dos-claudinhos\vigia.ps1`.
  - **macOS:** LaunchAgent `~/Library/LaunchAgents/io.github.diegoddias.sala-dos-claudinhos.plist` (RunAtLoad,
    KeepAlive), carregado com `launchctl bootstrap gui/<uid>` (ou `launchctl load -w`), que roda
    `~/.sala-dos-claudinhos/vigia.mjs` com o caminho absoluto do node (no Homebrew, `/opt/homebrew/bin/node`, não
    o do Cellar). Para tirar: `launchctl bootout` e o arquivo apagado.
  - **Linux:** serviço do systemd do usuário `~/.config/systemd/user/sala-dos-claudinhos.service`
    (`Restart=always`, `WantedBy=default.target`, `KillMode=process`), ligado com
    `systemctl --user enable --now`, que roda a mesma `vigia.mjs`. Para tirar: `disable --now` e o arquivo
    apagado. Sem login, só com `loginctl enable-linger`.
- O que muda de um sistema para outro está em `server/plataforma.ts` (abrir o link), `server/escolherPasta.ts`
  (a janela de pastas) e `server/sempre.ts` (o "sempre" do macOS e do Linux); tudo recebe o sistema e os
  comandos de fora, e os testes (`test/multiplataforma.test.ts`, `test/sempre.test.ts`) fingem um Mac e um
  Linux sem rodar nada.
- Testes: `claude plugin test plugin/sala-dos-claudinhos` (comando, Node nos três sistemas, porta, subir ao
  abrir, ponte) e `test/versao-e-iniciador.test.ts`.
- Migração do dono: com o plugin instalado, desinstale o `sala-ponte` (os dois registram `/sala-dos-claudinhos`)
  e tire a vigia antiga (`scripts\instalar-inicio.ps1 -Remover`) antes de ligar o "sempre" do plugin.

## Quem aparece na sala (a lista da ponte)

A ponte é ligada conversa por conversa. A lista fica em `%USERPROFILE%\.sala-dos-claudinhos\ponte-sessoes.json`:

```json
{ "sessoes": [ { "id": "00000000-0000-4000-8000-000000000001", "nome": "portal" } ] }
```

`nome` é opcional e vira a plaquinha da conversa na sala. Arquivo ausente, ilegível ou com qualquer item fora do
formato vale como lista vazia: ninguém tem ponte.

Regras:

- **O mod só liga nas conversas da lista.** Ele relê o arquivo a cada ~10 s. Fora da lista, o mod não faz nada:
  não se apresenta, não consulta e não faz nenhuma chamada de rede.
- **O servidor só aceita o mod das conversas da lista.** `registrar`, `respostas` e `confirmar` de um id fora dela
  levam 403. O servidor lê o mesmo arquivo (cache de 2 s).
- **A sala só mostra conversas com ponte conectada:** na lista e com o mod tendo se apresentado ou consultado nos
  últimos 10 min. Os 10 min de folga evitam que a conversa pisque quando o servidor reinicia ou a sessão fica
  quieta. Uma conversa cujo mod parou some depois disso. Sair da lista esconde na hora.
- Isso vale no servidor, não só na tela: `/api/sessions`, o SSE, a conversa e o estado do crachá nunca devolvem
  nada de uma conversa sem ponte (404). A tela de Ajustes também lista só essas.
- O último contato de cada mod fica em `%USERPROFILE%\.sala-dos-claudinhos\ponte-contatos-<porta>.json`, para
  a sala não esvaziar quando o servidor reinicia.

### Ligar e desligar de dentro da conversa

Com o mod instalado, na própria conversa:

```
/sala-dos-claudinhos [apelido]
/sala-dos-claudinhos sair
```

O comando é do mod (`$.command.register`), então sabe o id da própria conversa e não precisa procurar nada. Ele
grava a lista direto (funciona com a sala fechada), mantém as outras conversas e o nome delas, e a ponte começa
no ciclo seguinte (~2 s). O apelido vira a plaquinha (até 40 caracteres); repetir o comando com outro apelido o
troca. Lista malformada: o comando avisa e não mexe no arquivo. A gravação é um `write` inteiro, sem o
temporário + rename da linha de comando (a API de mods não tem rename); o servidor relê a cada 2 s.

Sessões abertas antes de atualizar o mod só ganham o comando depois de `/reload-plugins` (ou ao reabrir).

### Chamar e tirar pela tela

O botão **Chamar** da barra abre a lista das conversas deste PC que ainda não estão na sala (por padrão as das últimas 24 horas; dá para escolher 3, 7, 15, 30 dias ou todo o período;
mais recentes primeiro, com título, pasta e quando mexeu). Filtre, escolha uma, dê um nome curto opcional
(até 40 letras) e confirme: ela entra na lista da ponte e aparece assim que o mod dela responder. No crachá,
**Tirar da sala** (com confirmação) tira a conversa da lista. As rotas (`GET /api/ponte/candidatas`,
`POST /api/ponte/chamar`, `POST /api/ponte/tirar`) pedem o token e o `x-sala`, não mandam nada do conteúdo
das conversas e, como a linha de comando, nunca sobrescrevem uma lista fora do formato. 

Na aba **Conversa nova**, escolha uma pasta de trabalho conhecida (ou cole o caminho), dê um nome curto
opcional e toque em **Abrir no app**: a sala abre `claude://code/new?folder=<pasta>` no app desktop do Claude
(sem shell: `rundll32 url.dll,FileProtocolHandler` no Windows, `open` no macOS, `xdg-open` no Linux) e espera até
15 min. Quando você manda a primeira mensagem lá, a sessão
nova daquela pasta entra na lista da ponte sozinha (só uma criada depois do pedido; nunca uma antiga nem de
outra pasta). Rotas: `GET /api/ponte/pastas`, `GET`/`POST /api/ponte/nova`, `POST /api/ponte/nova-cancelar`;
o evento `ponte-nova` avisa a tela.

No Linux sem o app desktop (ninguém trata `claude://`, pelo `xdg-mime query default x-scheme-handler/claude`), a
aba vira **Esperar a conversa**: a sala guarda o pedido do mesmo jeito, mostra `cd '<pasta>' && claude` para
rodar num terminal (com **Copiar o comando**) e chama a sessão que nascer na pasta. O `GET /api/versao` diz o
modo (`modoNova`: `app`, `terminal` ou `desligada`) e se há janela de pastas.

O botão da pasta abre a janela de pastas do sistema: a do Explorer no Windows (PowerShell), a do Finder no macOS
(`osascript`, `choose folder`) e a do zenity (ou, sem ele, a do kdialog) no Linux. Cancelar não muda nada; sem
zenity nem kdialog, a sala pede para digitar o caminho. No macOS e no Linux o caminho tem de começar com `/`; no
macOS, como no Windows, maiúsculas não contam ao comparar pastas.


### Ligar e desligar pela linha de comando

```powershell
npm run ponte -- listar
npm run ponte -- adicionar <id | trecho do título> [nome]
npm run ponte -- remover <id>
```

- `adicionar` aceita o id exato ou um trecho do título (sem diferenciar maiúsculas), procurado entre as sessões
  locais com as mesmas fontes de título da sala. Se mais de uma combinar, lista as candidatas e não muda nada.
- Todos mostram o id, o título e o projeto.
- O arquivo é gravado de forma atômica (temporário + rename), e a pasta é criada se faltar. Se o arquivo
  existente estiver fora do formato, o comando para sem mexer nele.
- `SALA_HOME` troca a pasta (útil para testar sem mexer na lista de verdade).

Para o Claude ligar a ponte numa conversa, basta pedir: ele roda `npm run ponte -- adicionar <id da conversa>`.

## Pontinho azul: resposta nova

Quando o Claude termina a vez com uma resposta (`stop_reason: end_turn` com texto, no passo final; texto no meio
da vez, ferramentas, trecho ainda em streaming e mensagens sintéticas do app não contam) e você ainda não abriu o
crachá dele, aparece um pontinho azul no canto de cima à direita da cabeça (pulsa de leve; parado com movimento
reduzido), outro na plaquinha, um "● " na lista "Abrir um claudinho…" e a aba mostra "(N) Sala dos Claudinhos",
com N = quem tem dúvida ou resposta nova (a mesma conversa conta uma vez). O "?" da dúvida continua acima da
cabeça; uma vez que termina com pergunta mostra os dois. Com o som ligado, toca o plim quando um ponto acende.

O servidor manda `ultimaRespostaEm` (fim dessa última vez, em ms) em cada sessão. O que já foi visto fica no
navegador (`localStorage`, chave `sala.vistoEm`): abrir o crachá marca como visto. Na primeira visita, e para
conversas que entram na sala depois, tudo o que já estava lá conta como visto: só respostas novas acendem o
ponto. Trabalhando de novo, o ponto some até o fim da vez seguinte.

## Monitor em pé

Quando a tela é bem mais alta que larga (altura > 1,15 × largura), a sala é montada em retrato em vez de cortar
a de paisagem: a parede ganha duas faixas com a placa, o quadro de ponto, a janela, o quadro branco, o funcionário
do mês, o relógio e a porta; as mesas ficam em até 4 colunas e mais fileiras; e embaixo, logo acima da barra de
controles, há uma copa com estante, café e água, planta, sofá e tapete, onde quem está de folga prefere ficar.
A escala sai da largura (o mundo tem pelo menos 230 pontos de largura), então os bonecos não ficam enormes.
Girar o monitor ou redimensionar a janela troca de uma sala para a outra na hora. A paisagem é a de sempre
(test/fixtures/layout-paisagem.json confere).

## A sala reagindo ao trabalho

Tudo só enfeite, calculado no navegador (regras em `web/src/rotina.ts`, testes em `test/rotina.test.ts`):

- **Janela pela hora local:** manhã clara (5h30), tarde (12h), pôr do sol laranja (17h30 às 18h30), noite com
  estrelinhas piscando e os abajures mais quentes. De madrugada (0h às 5h), quem está de folga usa gorro de dormir.
- **Papel na mesa:** quem mexeu em arquivos hoje (`/api/dia`) ganha uma pilhinha de papel ao lado do notebook;
  com 10 ou mais ela fica um pouco mais alta, e não passa disso. Virou o dia, mesa limpa.
- **Fim do expediente:** depois das 17h, com dois ou mais na sala e todos de folga há mais de 2 min, eles se
  juntam no sofá e na cafeteira e conversam com reticências alternando. Acaba quando alguém volta a trabalhar.
- **Envelope:** resposta da sala esperando na fila daquela conversa (o "+N" da plaquinha) põe um envelopinho em
  cima da mesa dele até ser entregue.
- **Aceno na porta:** dúvida sem resposta há mais de 5 min leva o claudinho até a porta, acenando, com um toque
  baixinho uma vez (se o som estiver ligado). Para quando a dúvida acaba ou quando você abre o crachá dele.
- **Claude do dia no quadrinho dourado** da parede (entre o quadro branco e o relógio): o retrato do vencedor com
  a fantasia dele, uma coroinha e a plaquinha só com o apelido (o número fica no ranking); sem vencedor, a plaquinha
  "VAGA". Mouse ou clique nele abre o ranking do dia. O quadro de ponto mostra só o ponto.
- **Movimento reduzido:** nada fica se mexendo (estrelas, vez de falar); aparece o estado
  final parado.

## Brincadeiras: gato, bolinha de papel, plantinha, mural e foto

Tudo só enfeite (regras puras em `web/src/gato.ts`, `bola.ts`, `cesta.ts`, `cenas.ts`, `planta.ts`, `mural.ts` e
`foto.ts`; testes em `test/brincadeiras.test.ts`, `test/cesta.test.ts`, `test/cenas.test.ts` e `test/mural.test.ts`):

- **Gato da sala:** passeia pelo chão, deita no teclado de quem está de folga (desce quando o dono senta), derruba
  uma folha da pilhinha de papel da mesa, dorme no sofá e às vezes senta na janela. Clique: ronrona (corações e um
  "rrr"); botão direito: **Fazer carinho**. Segurar e arrastar pega no colo como um claudinho (mesma queda e
  poeirinha); arrastado 4 vezes em um minuto, fica de pelo arrepiado (carinho acalma).
  Cenas raras (sorteio a cada 5 s, nunca duas a menos de 4 min uma da outra; constantes em `web/src/cenas.ts`):
  um claudinho de folga perto do gato vai até ele e faz carinho (em média a cada ~10 min; corações, ronrono, os
  dois felizes); com mini agente secreto na sala, um deles rodeia e cutuca o gato, que arrepia, dá uma patada e
  foge, e o agente leva susto (em média a cada ~15 min). Nada de cena com a bolinha na sala, e só claudinho de
  folga participa. Para ver: `?demo=8&gato=carinho` ou `?demo=8&gato=agente` (repete a cada 15 s).
  A folha que o gato derruba da pilhinha fica no chão de 20 a 60 s; depois o claudinho de folga mais perto anda
  até ela, se abaixa, pega e leva de volta para a mesa (a pilhinha volta). Ninguém de folga: a folha espera.
  Um claudinho por tarefa (guardar a bolinha, juntar a folha, carinho no gato).
- **Bolinha de papel:** clique na lixeira (no chão, à esquerda da porta) e sai uma bolinha. Arraste e solte com
  velocidade para arremessar: quica no chão, nas paredes e nos móveis; quem leva bolada faz cara de susto.
  Claudinhos de folga e o gato correm atrás e chutam de volta. Parada 12 s, volta para a lixeira.
  Cada um perde o interesse depois de 3 chutes (descansa 30 s; o gato também); com 6 chutes na rodada, um
  claudinho de folga guarda a bolinha sozinho. Para guardar antes: arraste e solte em cima da lixeira (**cesta**,
  com "CESTA!"), ou botão direito na bolinha (**Jogar na lixeira**, **Mandar alguém guardar**: o de folga mais
  perto anda até ela, pega, leva e solta lá dentro; ninguém de folga, ela vai sozinha) ou na lixeira (**Guardar a
  bolinha** / **Tirar uma bolinha**). Regras puras em `web/src/cesta.ts` (testes em `test/cesta.test.ts`).
- **Plantinha:** a planta grande da copa cresce com os commits do dia (git commit e git push que deram certo, de
  todas as conversas da sala; `commits` no `/api/dia`): broto, muda (1), planta (3) e florida (6). De dia (8h às
  20h), sem ninguém trabalhando há 2 h, murcha um pouco. Virou o dia, volta ao broto.
- **Mural de recados:** um quadro de cortiça no primeiro vão da parede (sem vão, os bilhetes vão no quadro
  branco; sem quadro branco, num quadrinho pendurado na porta). Clique nele, ou no botão **Mural** da barra, para
  escrever um bilhete (até 280 caracteres, sem caracteres de controle), escolher a cor e pregar. Passar o mouse
  num bilhete mostra o texto. **Entregar para** um claudinho manda o texto como resposta pela ponte com o mesmo
  envio do crachá (`POST /api/ponte/enviar`, mesmas checagens; só conversa da lista) e depois marca o bilhete com o
  nome de quem recebeu (o servidor confere que a resposta está na fila daquela conversa, com o mesmo texto).
  Os bilhetes ficam em `%USERPROFILE%\.sala-dos-claudinhos\mural-<porta>.json` (gravação atômica, como a fila).
  Rotas (todas com token, `x-sala`, Host e Origin): `GET /api/ponte/mural`, `POST /api/ponte/mural/pregar`,
  `POST /api/ponte/mural/tirar`, `POST /api/ponte/mural/entregue`; o evento `mural` avisa as abas abertas.
- **Foto da equipe:** o botão **Foto** baixa um PNG da sala numa moldura de polaroid com a data e a hora
  (`sala-dos-claudinhos-AAAA-MM-DD-HHhMM.png`), pelo download do navegador; nada é enviado. Um flash branco rápido.
- **Movimento reduzido:** o gato fica parado (dormindo no sofá), a bolinha não quica (só vai ao chão), ninguém
  corre atrás dela, guardar a bolinha a faz sumir direto (sem arco nem andar até lá), as cenas do gato são só
  o estado final (cara feliz / pelo arrepiado, sem ninguém andar até ele), a folha caída volta para a mesa
  depois do tempo, sem ninguém ir buscar, e a foto não pisca.

## Consumo: limites do plano e contexto

Na parede há um telão de LED (na paisagem, embaixo da placa, à direita do café; no retrato, no vão que sobra
numa das faixas da parede) com os dois limites do plano: **5H** (a janela de 5 horas) e **7D** (a semanal),
cada um com uma barrinha, o percentual e a hora em que zera. A barra fica verde até 70%, amarela até 90% e
vermelha acima. A tela tem luz própria: à noite continua legível. Sem medida ainda, as barras ficam vazias com
"SEM MEDIDA". Numa tela estreita demais (celular em pé) o telão não cabe e fica só o botão.

- **Passar o mouse** no telão abre o painel ao lado; **tocar ou clicar** fixa o painel; o botão **Consumo** da
  barra faz o mesmo pelo teclado (Esc fecha e devolve o foco). O painel mostra os dois limites com o percentual
  exato e quando zeram ("zera hoje às 18:40", "zera seg, 07/12 às 09:00"), o contexto de cada claudinho
  ("contexto 142k / 200k · 71%", com o modelo) e o dos subagentes ("~51.000 tokens" quando o motor não dá a
  janela dele). Fechado, embaixo, fica um bloco com os tokens de hoje e o custo estimado.
- **No crachá**, o cartão de contexto ganha Contexto (barra), Plano ("5h 63% · semana 41%") e Tokens de hoje com
  **detalhes** (entrada, saída e cache de hoje, da última vez e de cada subagente, por modelo, e a estimativa).
- Com o som ligado, um plim e um aviso quando uma janela passa de 80% ou de 95% (uma vez por ciclo; a primeira
  leitura depois de abrir a sala não avisa).

De onde vêm os números:

- **Limites e contexto:** a `medida` que o mod da ponte publica (`session.measure` do Claude Code: `rateLimits`
  com `five_hour`/`seven_day`, `percentUsed` e `resetsAt`, e o enchimento do contexto). Os limites são da conta,
  então vale a medida mais nova entre as conversas. Sem `medida`, o contexto cai na estimativa do transcript.
- **Tokens (secundário):** `message.usage` das linhas `assistant` do transcript (`server/consumo.ts`). O app grava
  uma linha por bloco (thinking, texto, ferramenta) repetindo o mesmo `message.id` e o mesmo `usage`, então cada
  chamada conta uma vez, pelo `message.id` (sem ele, `requestId`); se duas linhas do mesmo id diferirem, fica o
  maior de cada número. Mensagens `<synthetic>` não contam. Total = entrada + saída + cache escrito + cache lido.
  "Hoje" é pelo relógio de São Paulo. Os subagentes (`subagents/*.jsonl`) somam no total da conversa e aparecem à
  parte. Contexto estimado = entrada + cache lido + cache escrito da última chamada.
- **Leitura incremental:** cada arquivo tem um leitor que guarda o último byte lido. Na primeira vez lê só os
  últimos 8 MB; depois, só o que cresceu (linha pela metade espera a próxima vez; arquivo menor recomeça). Se a
  janela começou no meio do dia, o número de hoje vem marcado como parcial. Só as sessões que a sala mostra são
  lidas.
- **Custo:** só estimativa, pela tabela de `shared/precos.ts` (preços da API por milhão de tokens, tirados da
  skill claude-api do Claude Code, cache de 06/10/2026; escrita de cache a 1,25× a entrada em 5 min e 2× em 1 h).
  Não é fatura: a assinatura não cobra por token. Para atualizar, edite a tabela e a data.
- `GET /api/consumo?sessionId=` devolve o detalhe de uma conversa com ponte (404 para as outras); sem
  `sessionId`, o de todas as que a sala mostra. O SSE leva só o resumo (`consumo: { hoje, contexto, parcial }`).
- Para conferir o visual: `?demo=8` (com medida), `?demo=8&plano=93` (janela de 5 h no vermelho),
  `?demo=8&semmedida`.

## De onde vêm os dados

Tudo é só leitura. A sala nunca escreve nos arquivos do Claude.

- **Sessões:** `%USERPROFILE%\.claude\projects\<pasta-do-projeto>\<sessionId>.jsonl`. Isso inclui as sessões
  da aba Code do app desktop. Conversas do claude.ai não aparecem.
  Entram todas as sessões do disco; a sala só mostra as da lista da ponte.
- **Subagentes:** `<sessionId>\subagents\agent-<agentId>.jsonl` (e `subagents\workflows\wf_*\...`), com um
  `agent-<agentId>.meta.json` ao lado que traz `toolUseId`, `description` e `agentType`. O `toolUseId` liga o
  subagente ao `tool_use` do Agent no transcript pai.
- **Títulos:** na ordem:
  1. `title` do índice do app desktop em `%APPDATA%\Claude*\claude-code-sessions\<conta>\<org>\local_<sessionId>.json`
     (o mesmo arquivo traz `cliSessionId`, `isArchived` e `lastActivityAt`). No macOS a pasta é
     `~/Library/Application Support/Claude*`; no Linux, `$XDG_CONFIG_HOME/Claude*` (ou `~/.config/Claude*`);
  2. a última linha `{"type":"custom-title","customTitle":...}` do JSONL (o app a repete a cada turno);
  3. `agent-name` ou `ai-title`;
  4. o começo da primeira mensagem.
- Arquivos grandes (há transcripts de 60 MB) nunca são lidos inteiros: a sala lê os últimos 512 KB
  (até 4 MB quando o final é só anexo) e, para o crachá, os últimos 2 MB.
- Mudanças chegam por `fs.watch` recursivo com espera de 0,5 s, mais uma varredura a cada 3 s. O navegador recebe
  tudo por Server-Sent Events.

### Formato do transcript, no que importa aqui

Cada linha é um JSON com `type`. As que a sala usa:

| `type` | O que traz |
| --- | --- |
| `user` | `message.content` em texto (você) ou blocos `tool_result`; `isMeta` marca texto injetado; `toolUseResult` traz o resultado estruturado (num Agent em segundo plano: `isAsync`, `status: "async_launched"`, `agentId`) |
| `assistant` | um bloco por linha: `thinking`, `text` ou `tool_use` (`id`, `name`, `input`); `message.stop_reason` é `end_turn` quando a vez acaba |
| `queue-operation` | prompts e notificações na fila; `<task-notification>` com `<tool-use-id>` e `<status>` avisa quando uma tarefa em segundo plano termina |
| `custom-title`, `ai-title`, `agent-name`, `last-prompt` | títulos e o último prompt |
| `system`, `attachment`, `mode`, `cost-state`... | ignorados |

Todas as linhas de conversa têm `timestamp`, `cwd`, `gitBranch` e `sessionId`.

## Como o estado é detectado

Pelo final do transcript (`server/transcript.ts`, coberto por testes):

- **DUVIDA**
  - há um `AskUserQuestion` ou `ExitPlanMode` sem `tool_result`. O crachá mostra a pergunta e as opções (respondíveis pela sala com o mod novo);
  - ou a última fala do Claude terminou a vez (`end_turn`) com uma pergunta (termina em "?", ou o último parágrafo pergunta "quer que eu…", "posso…", "prefere…");
  - ou uma ferramenta rápida (Edit, Write...) está sem resposta há mais de 45 s, o que provavelmente é um pedido de permissão;
  - ou o índice do app marca `interruptedAwaitingPerson`.
- **TRABALHANDO:**
  - há um `tool_use` sem resultado e o último evento é recente (até 10 min para Bash, Agent e outras ferramentas longas);
  - ou chegou mensagem sua ou resultado de ferramenta e o modelo ainda não respondeu (até 3 min).
- **PARADO:** todo o resto, inclusive uma vez interrompida.
- **Subagentes ativos:** `Agent`/`Task` sem `tool_result`, ou lançado em segundo plano e ainda sem `<task-notification>` de fim. Também conta um transcript de subagente escrito nos últimos 90 s. Um subagente em segundo plano cujo arquivo ficou 20 min parado é dado como encerrado.

### O que o claudinho está fazendo

A sala olha o último `tool_use`:

| Ferramenta | Na sala |
| --- | --- |
| Edit, Write, NotebookEdit | digita na mesa; o nome do arquivo aparece por alguns segundos |
| Read, Grep, Glob | lê um livro na mesa |
| Bash, PowerShell | terminal. Testes (`vitest`, `jest`, `npm test`...) têm um frasco borbulhando; `git commit`, um carimbo; `git push`, um foguetinho; build (`npm run build`, `tsc`, `dotnet build`...), um martelo |
| Agent, Task | assobia de pé e os agentes secretos saem |
| WebFetch, WebSearch | um globo |
| tarefa em segundo plano, Monitor | senta no sofá com café e uma ampulheta |

Sem conversa há mais de 2 horas, o claudinho cochila.

## Abrir no Claude

O app desktop registra o protocolo `claude://` (`HKCU\Software\Classes\claude`, abre `claude.exe "%1"`).
O pacote do app 4.29.0 trata estes endereços:

- `claude://code/continue?session=local_<sessionId>` abre uma sessão que o app conhece. O endereço só vale para
  ids `local_...` não arquivados, e o app pode ignorá-lo se os atalhos de entrada estiverem desligados.
- `claude://resume?session=<uuid>` importa e abre uma sessão do CLI.

O botão **Abrir no Claude** usa o primeiro quando a sessão está no índice do app e o segundo nos outros casos.
O navegador pergunta se pode abrir o app. Ao mesmo tempo, o botão copia `cd "<pasta>"; claude --resume <id>` para a
área de transferência, caso o link não funcione.

## Responder pela sala (a ponte)

Um programa de fora não consegue digitar numa sessão do Claude Code. Por isso a resposta passa por um **mod**
(plugin de hooks) que roda dentro de cada sessão: `mod/sala-ponte`.

Como funciona:

1. A cada ciclo o mod confere a lista da ponte. Fora dela, para aqui.
2. Ao iniciar (e a cada recarga), o mod se apresenta: `POST /api/ponte/registrar` com o `sessionId`.
3. A cada ~2 s ele consulta `GET /api/ponte/respostas?sessionId=...`. Com a sala fechada, espaça as tentativas
   até 1 min e fica quieto: nenhum aviso, nenhum erro.
4. Cada resposta entra como prompt da sessão (`$.prompt.submit`) quando ela estiver livre. O id vai para `$.store`
   antes do envio. Cada resposta entra uma vez só, mesmo que o mod recarregue no meio.
5. O mod mostra o aviso "Resposta enviada pela Sala".

### Na fila, aguardando a vez, entregue

`$.prompt.submit` só abre a vez quando a sessão está livre. Por isso a sala mostra três situações, e só diz
**entregue** quando é verdade:

- **na fila:** está no servidor; o mod ainda não pegou;
- **aguardando a vez:** o mod pegou (`POST /api/ponte/recebida`), mas a sessão está trabalhando, ou a vez aberta
  pela resposta ainda não começou. O mod acompanha a vez da sessão pelos hooks `turn.start` e `turn.complete` e,
  enquanto ela trabalha, **segura** a resposta (não chama `$.prompt.submit`). Quando a vez acaba, envia;
- **entregue:** o Claude está com ela. O mod só confirma (`POST /api/ponte/confirmar`, com `como: "vez"`) no
  `turn.start` da vez que a resposta abriu (achada pelo começo do texto; um comando ou skill vira outro texto,
  então vale a vez seguinte), ou depois de pô-la no meio da vez (`como: "no-meio"`).

Ao consultar, o mod diz se a sessão está numa vez (`&ocupada=1`), e o crachá usa isso para oferecer "Enviar agora".

### Entregar agora

Como alguém que digita no Claude Code enquanto ele trabalha: a mensagem entra na vez em andamento e o Claude a lê
no próximo passo, sem parar o que está fazendo.

- No crachá, cada resposta **na fila** ou **aguardando a vez** tem o botão **Entregar agora**
  (`POST /api/ponte/urgente`). Com a sessão trabalhando, a caixa ganha **Enviar agora** ao lado de Enviar (manda a
  resposta já com `urgente: true`).
- O mod usa `$.session.append` com uma linha de usuário: pela documentação da API de mods, a linha "entra na lista
  na hora e nos pedidos de uma vez em andamento a partir do próximo passo do laço". O texto vai com uma frase na
  frente dizendo que é da pessoa, enviada pela Sala durante o trabalho; na conversa aparece também o aviso "Mensagem
  da Sala entregue no meio da vez". Não interrompe: não há `turn.abort`.
- Com a sessão livre, é um envio normal.
- Entrega única: o mod só manda com `$.prompt.submit` quando a sessão está livre, então uma resposta que esperava a
  vez ainda não foi para o motor e pode ir no meio da vez; a que já foi (o id está em `$.store`) não vai de novo.
- Se a mensagem entrou depois do último passo da vez (ninguém a leu), ao fim da vez o mod abre uma vez curta pedindo
  que o Claude leia a mensagem acima.
- Um `/comando` ou skill desta sessão não entra no meio da vez: espera a vez dele, mesmo com Entregar agora.
- Se outro plugin recusar o `append`, a resposta volta a esperar a vez.

`$.prompt.submit` recusa texto que começa com `/` (o motor diz que isso rodaria um comando como se fosse a pessoa;
conferido com `claude plugin test`). Por isso uma resposta que começa com `/nome` vai por `$.command.run`, que roda
o comando ou a skill como se tivesse sido digitado, quando `nome` está no `$.command.list()` da sessão. Se não
estiver, vai como texto, com "(pela Sala)" na frente.

### Comandos e skills pela sala

O botão **/ Comandos e skills** abre um seletor com busca. Escolher um põe `/nome ` no começo da caixa (trocando
o comando que já estivesse lá); o resto da caixa vira os argumentos. A lista vem do próprio mod: ao se apresentar,
ele manda o `$.command.list()` da sessão, sem os comandos embutidos (`POST /api/ponte/comandos`), ou seja, as
skills e comandos de plugins ligados nela, os seus e os de MCP. Enquanto o mod não mandou, a sala mostra só as
skills de `%USERPROFILE%\.claude\skills\*\SKILL.md` (nome e descrição do cabeçalho), só leitura.

### Fotos e arquivos

Na caixa de resposta: botão **Anexar**, arrastar e soltar, ou colar (Ctrl+V de um print). Cada arquivo sobe na
hora (`POST /api/ponte/anexo`, em base64 dentro do JSON, com token) e aparece com miniatura (imagens) ou a
extensão, o tamanho e um ✕ para tirar. **Enviar** só sai depois que todos subiram; a resposta leva os ids, e a
lista mostra cada anexo com o que aconteceu com ele (abaixo). Pode enviar só anexo, sem texto.

- Tipos (tabela em `shared/anexos-tipos.ts`), cada um com uma dica na sala do que o Claude faz com ele:
  - imagens png, jpg, webp, gif (o Claude vê com Read); bmp e heic (ele converte antes); svg (lido como texto);
  - pdf; docx, xlsx, pptx (o Claude lê com as skills de documento);
  - texto txt, md, csv, json, log e código ts, tsx, js, mjs, py, sql, xml, yaml, yml, html, css;
  - áudio mp3, m4a, wav e vídeo mp4, webm: aceitos com o aviso de que o Claude não ouve nem assiste
    (no texto entregue também vai uma nota por tipo);
  - zip (ele lista e extrai; nada de dentro é executado).
  `.env`, executáveis e scripts de shell continuam fora. Até 10 MB por arquivo (25 MB para áudio e vídeo) e 5 por
  resposta.
- O servidor confere a extensão, o tipo que o navegador disse e o conteúdo pelos bytes do começo: imagem, pdf,
  zip, office (zip com `[Content_Types].xml` e a pasta `word/`, `xl/` ou `ppt/`), mp3, wav, mp4/m4a/heic (`ftyp`
  e a marca), webm; texto e código têm de ser UTF-8 sem byte nulo, svg ainda precisa de `<svg`. O nome é limpo
  (sem pasta, sem acento, só letras, números, espaço e `. _ - ( )`). Nada é executado.
- Ficam em `%USERPROFILE%\.sala-dos-claudinhos\anexos\<sessionId>\<uuid>-<nome>`, fora do repositório, e são
  apagados depois de 7 dias (na subida do servidor e a cada hora). A lista de respostas diz "expira em X dias".
- O que aconteceu com cada anexo aparece na lista de respostas enviadas: **enviado**, **entregue**, **lido pelo
  Claude** (a hora e a ferramenta: uma chamada de Read, Bash, Skill... citou o arquivo pelo nome `<uuid>-<nome>`,
  depois da entrega) ou **não lido** (a vez acabou sem citar; se for lido depois, vira lido). Os arquivos que o
  Claude escreveu (Write, Edit) na mesma vez aparecem como chips ✎. Tudo lido do transcript (`server/ciclo.ts`).
- Clicar no nome abre ou baixa o anexo (`GET /api/ponte/anexo-arquivo`, com token, Host, Origin e x-sala, só um
  arquivo da pasta da própria sessão): imagem raster abre numa aba; todo o resto, svg e html inclusive, vem como
  download (`Content-Disposition: attachment`, `application/octet-stream`), sempre com CSP `sandbox` e nosniff.

### Modelo, esforço e agente da resposta

Acima dos botões de envio: **Modelo** (padrão, Opus, Sonnet, Haiku, Fable), **Esforço** (padrão, baixo, médio,
alto, muito alto, máximo), **fixar para esta conversa** e **Agente**. Embaixo, o modelo de agora (o `message.model`
da última resposta no transcript, ex.: "Opus 5.5") e o que está fixado.

- O mod troca o modelo e o esforço no hook `turn.step` (a API de mods deixa reescrever `model` e `effort` de cada
  pedido ao modelo). Sem **fixar**, vale só para a vez que a resposta abrir (ou, com Entregar agora, para o resto
  da vez em andamento); depois volta ao modelo da sessão. Com **fixar**, vale para todas as vezes desta conversa
  (guardado no `$.store` do mod, por sessão) até mandar **padrão** com fixar. Fixar pode ir sem texto.
- Os nomes vão como os aliases que o motor aceita (`opus`, `sonnet`, `haiku`, `fable`). O esforço nunca vai para o
  Haiku e, sem troca de modelo, só quando o pedido já trazia um (o modelo aceita). Subagentes não são tocados.
- O modelo da sessão em si (o do `/model`) não muda: a API de mods não tem como, e `$.command.run` não roda
  comandos embutidos.
- **Agente:** a lista vem dos agentes que o motor oferece ao modelo nesta sessão (hook `agent.offer`: embutidos,
  de plugins e os seus), publicada pelo mod em `POST /api/ponte/agentes`; antes disso, os de
  `%USERPROFILE%\.claude\agents\*.md`. Escolher um põe no fim do texto um pedido para o Claude delegar a mensagem
  àquele subagente (ferramenta Agent, `subagent_type`) e trazer o resultado. Assim a resposta continua na
  conversa. Um `/comando` ignora o agente.

### Medida do plano

O mod publica em `POST /api/ponte/medida` os limites de 5 horas e semanal (`rateLimits`: `five_hour`,
`seven_day`, com o uso de 0 a 100 e quando recomeça), o contexto (`used`, `total`, `pct`), o custo e o modelo,
a cada `session.measure` do motor e ao se apresentar (`$.session.usage()`). O servidor guarda a última por sessão
(em memória e em `fila-<porta>.json`) e a manda como `medida` na sessão (snapshot e SSE). Formato em
`shared/types.ts` (`Medida`).

O contexto de cada subagente não tem medida própria na API: o mod soma os tokens de entrada do último pedido de
cada um (`turn.step`, `usage`) e só diz a janela (e o `pct`) quando o subagente usa o mesmo modelo da conversa.
- `$.prompt.submit` não aceita imagem nem anexo de plugin (o tipo diz que imagens coladas não se expandem num
  prompt de plugin). Então o mod põe os caminhos no fim do texto, "Anexos enviados pela Sala (abra com a
  ferramenta Read)", e o Claude lê os arquivos. O mod só aceita caminho dentro da pasta de anexos daquela sessão.

Como toda conversa na sala tem ponte, a caixa de resposta já vem ligada. No crachá aparece **ponte conectada**
(o mod consultou nos últimos 10 s) ou **ponte quieta** (a resposta espera na fila até o mod voltar). Cada resposta
mostra se está **na fila** ou **entregue**. Se uma resposta fica mais de 1 min na fila com a ponte conectada, o
crachá avisa **não entregue: a conversa precisa do /reload-plugins**: o mod consulta mas não entrega, sinal de mod
antigo que não entende o formato novo de resposta.
Na caixa, **Enter envia** e **Shift+Enter quebra linha** (Enter durante a composição de acentos ou IME não envia).
Texto vazio não sai, um envio por vez, e depois de enviar a caixa fica limpa e com o foco.
A caixa vale quando o Claude terminou a vez, com uma pergunta ou não.

### Perguntas com opções (AskUserQuestion)

A sessão fica parada no diálogo da pergunta, então uma resposta pela caixa não entraria. Por isso o mod trata
essa ferramenta à parte, com um hook `tool.call` em `AskUserQuestion`:

1. O mod publica a pergunta: `POST /api/ponte/pergunta` com `sessionId`, `toolUseId` e as perguntas (só se a
   sessão está na lista; com a sala fechada, segue só o diálogo, como sempre).
2. Ao mesmo tempo abre o diálogo normal do app (`next(e)`), com a linha "Também dá para responder pela Sala".
3. A cada 1,5 s pergunta `GET /api/ponte/pergunta-resposta`. Vale a primeira resposta:
   - **a sala respondeu:** o hook devolve `{ result: { questions, answers } }` sem esperar o diálogo. O formato é o
     do próprio diálogo: `answers` é `{ "<texto da pergunta>": "<rótulo>" }`, várias escolhas separadas por `, ` na
     ordem das opções, e o texto de "Outro" no lugar (ou no fim, numa pergunta de várias). Pela API de mods,
     devolver com o `next` pendente aborta o que roda embaixo, ou seja, o diálogo;
   - **o app respondeu:** o hook devolve o resultado do diálogo e para de consultar.
4. O mod avisa como acabou (`POST /api/ponte/pergunta-encerrar` com `como`: `sala`, `app` ou `cancelada`).

No crachá, a pergunta aparece com os chips, uma escolha como botões, várias como caixas de marcar e um campo
**Outro** por pergunta. **Responder** envia (`POST /api/ponte/responder-pergunta`); depois aparece
"esperando a sessão pegar", "respondida pela Sala", "respondida no app" ou "o diálogo foi fechado".
O servidor confere a resposta: todas as perguntas respondidas, escolhas só entre as opções, uma só numa
pergunta de uma escolha, Outro de até 2000 caracteres. Uma pergunta por sessão, só em memória; se o mod parar
de consultar por 30 s ela some do crachá.

Uma sessão com o mod antigo continua mostrando a pergunta só para leitura, com o botão Abrir no Claude.

Pedidos de permissão (o diálogo "Permitir esta ferramenta?") não passam pela sala: o motor desenha esse diálogo
sozinho. Um mod até poderia decidir (`tool.check` ou `classic.PermissionRequest`), mas não "abrir o diálogo e
cancelar se a sala responder"; fica para depois, se valer o risco.

### Instalar o mod

Num terminal com o Claude Code:

```
/plugin marketplace add C:\Github\sala-dos-claudinhos\mod
/plugin install sala-ponte@sala-dos-claudinhos
```

Pelo shell: `claude plugin marketplace add C:\Github\sala-dos-claudinhos\mod`, depois
`claude plugin install sala-ponte@sala-dos-claudinhos`.

No app desktop, onde `/plugin` não roda, há dois caminhos:

- instale pelo terminal no escopo de usuário (vale para as sessões da aba Code também);
- ou use **+** ao lado da caixa de prompt, depois **Plugins**, **Add marketplace** com a pasta `C:\Github\sala-dos-claudinhos\mod`, e então **Add plugin**.

Como o marketplace é uma pasta, o Claude Code lê o mod direto dela: editou, rode `/reload-plugins`.

Alternativa sem instalar: em `%USERPROFILE%\.claude\settings.json`, no bloco `env`:

```json
{ "env": { "CLAUDE_CODE_PLUGIN_DIRS": "C:\\Github\\sala-dos-claudinhos\\mod\\sala-ponte" } }
```

O mod é um plugin de hooks em função. Essa API do Claude Code ainda é acesso antecipado e pode mudar entre versões.
Conferido com `claude plugin validate` e `claude plugin test` (40 testes) no Claude Code 2.1.309.

## Segurança

Um endpoint local que injeta prompts em sessões do Claude é perigoso: qualquer site aberto no navegador poderia
tentar um POST para `127.0.0.1:4777`. As proteções (`server/security.ts`, testadas em `test/security.test.ts`):

- O servidor escuta só em `127.0.0.1`.
- **Token secreto:** na primeira execução o servidor gera 32 bytes aleatórios em
  `%USERPROFILE%\.sala-dos-claudinhos\token` (pasta do seu perfil, que só você lê). O mod lê o arquivo e manda o
  token no cabeçalho `x-sala-token`. A página da sala recebe o mesmo token embutido no HTML que o servidor serve.
  Toda rota `/api/ponte/*` exige o token, comparado em tempo constante.
- **Lista da ponte:** só os ids de `ponte-sessoes.json` falam com a ponte (403 para os outros), e só as conversas
  com ponte conectada aparecem em qualquer rota (404 para as outras). Testado em `test/ponte-filtro.test.ts`.
- **Host:** só `127.0.0.1:4777`, `localhost:4777` ou `[::1]:4777`. Isso barra DNS rebinding.
- **Origin e Referer:** quando vêm, têm de ser a própria origem da sala.
- **CSRF:** toda escrita exige o cabeçalho `x-sala: 1` e `content-type: application/json`. Isso obriga o navegador
  a fazer preflight de CORS, e o servidor nunca libera CORS (`OPTIONS` é recusado).
- A página vai com CSP `default-src 'self'` e `frame-ancestors 'none'` (`img-src` aceita `blob:` para as
  miniaturas dos anexos).
- Limites: resposta de até 8000 caracteres, no máximo 5 por sessão ainda não entregues (na fila ou aguardando a vez). `recebida` e `urgente` seguem as mesmas regras de token, Host, Origin, x-sala e lista.
- A fila (e as respostas da sala a perguntas com opções ainda não entregues) fica em
  `%USERPROFILE%\.sala-dos-claudinhos\fila-<porta>.json`, gravada a cada mudança de forma atômica (temporário +
  rename) e relida ao subir: reiniciar o servidor não perde resposta. As entregues ficam guardadas por 1 hora (para
  o crachá mostrar "entregue") e depois saem. O arquivo tem o texto das respostas; o log nunca tem.
- Nada de conteúdo vai para log: nem transcript, nem resposta. Erros registram só o tipo.
- O resumo enviado por SSE leva só "conectada", a contagem da fila e o id da pergunta aberta, nunca o texto, e só
  das conversas com ponte.
- Perguntas com opções: as rotas do mod exigem a lista da ponte (403 fora dela) e a da sala exige sessão com ponte
  (404). Até 4 perguntas e 6 opções, textos com limite, prévia das opções descartada; a resposta é conferida
  contra as opções no servidor e de novo no mod.

## Ajustes

A engrenagem abre a lista das conversas com ponte, agrupadas por projeto/repositório. Worktrees em `.claude\worktrees`
entram no grupo do repositório. Para cada sessão dá para escolher:

- se ela aparece na sala: Auto, Sempre ou Nunca;
- um apelido;
- a fantasia.

Também há:

- "Mostrar só as ativas nas últimas X horas" (padrão: 24 h);
- o máximo de claudinhos (padrão: 12);
- o plim de dúvida (desligado por padrão).

Tudo fica em `config.local.json`, fora do git.

A plaquinha de nome mostra o `nome` da lista da ponte; sem ele, o apelido; sem ele, o título cortado em 14
caracteres. Ao passar o mouse (e no crachá) aparece o título inteiro. A plaquinha usa no mínimo 2 px de tela por
ponto da fonte, o que a mantém legível em 1280×720.

Fantasias automáticas, pela palavra no título (e, se não houver, na pasta):

| Palavra | Fantasia |
| --- | --- |
| pinpad, cielo, pagamento, estorno | maquininha de cartão |
| atendimento, whatsapp, chat | headset |
| rpa, robô, automação | antena |
| chamado | capacete de obra |
| portal, agente | gravata |
| sem palavra | um chapéu sorteado pelo id: gorro, chapéu de festa, cartola, boina, boné ou coroa |

## Testes

`npm test` roda 426 testes (vitest), com JSONL sintéticos em `test/fixtures`, sem conteúdo real. Eles cobrem:

- estados, subagentes e perguntas abertas;
- atividade no código e arquivos mexidos;
- a heurística da pergunta no fim da vez;
- as mensagens do crachá (ferramentas seguidas em grupo, rolar sozinha ou mostrar a pílula), a visibilidade e o tamanho e o texto das plaquinhas;
- as teclas e o envio da caixa de resposta (Enter, Shift+Enter, IME, vazio, um envio por vez);
- a geometria da janela do crachá (caber na tela, arrastar, redimensionar, guardar e restaurar);
- a sala em retrato (escolha do layout, móveis inteiros na tela, caminhos) e a paisagem igual à de antes;
- a fila gravada em disco (reinício, poda de 1 hora, arquivo estragado, aviso de mod antigo);
- config, token, Host, Origin/Referer, CSRF e a fila da ponte;
- a lista da ponte (formato, gravação atômica) e o filtro do servidor: 403 para mod fora da lista, 404 para
  conversa sem ponte, a graça de 10 min e o SSE;
- perguntas com opções: formato, regras da resposta, as rotas (token, Host, Origin, lista) e o formulário do crachá;
- anexos (nome, tipo, conteúdo, tamanho, pasta, limpeza de 7 dias, rotas, nada no log) e o seletor de comandos;
- na fila, aguardando a vez, entregue e Entregar agora (Ponte, rotas com token, Host, Origin e lista, e o crachá).
- consumo: tokens do transcript sem contar duas vezes o mesmo `message.id`, a virada do dia em São Paulo, os subagentes somados ao pai, a leitura incremental, a rota `/api/consumo` (ponte, Host), a formatação pt-BR, os limites do plano e o telão na parede nas duas orientações, sem cobrir nada;
- pegar no colo: segurar x clicar, onde pode cair (chão livre, nunca na barra), a queda e a poeirinha (vida e teto).

O mod tem 40 testes próprios: `claude plugin test mod/sala-ponte` (inclusive: fora da lista, sem arquivo ou com
arquivo malformado, nenhuma chamada de rede; aguardando a vez e entregue só no `turn.start`; Entregar agora no meio
da vez, uma vez só, também numa resposta que já esperava; o empurrão quando a mensagem chega depois do último passo; a corrida da pergunta: a sala responde primeiro e o diálogo é
abortado, o app responde primeiro e a consulta para, resposta fora do formato ignorada; o `/sala-dos-claudinhos`
entrando, saindo, criando a lista e recusando lista malformada; `/skill` pela sala; e os anexos, só os da pasta
da sessão).

## Limites conhecidos

- O estado é heurístico. Um Bash longo sem saída parece trabalho por até 10 min. Uma permissão pendente só é
  percebida depois de 45 s parada numa ferramenta rápida, ou quando o app marca `interruptedAwaitingPerson`.
- "Terminou com pergunta" é uma heurística de texto: erra às vezes para os dois lados.
- Arquivos mexidos e subagentes vêm só do trecho lido (os últimos 512 KB).
- O índice do app desktop traz títulos só das sessões que o app conhece. As do CLI puro usam `custom-title`/`ai-title`.
- `claude://code/continue` depende do app aceitar atalhos de entrada. Se não abrir, o comando já está copiado.
- A ponte responde perguntas com opções, mas não pedidos de permissão.
- Que o diálogo do app some quando a sala responde primeiro vem da documentação da API de mods ("returning with
  `next` pending aborts what runs beneath") e dos testes do mod; não foi conferido numa sessão real ainda.
- O plim só toca depois de algum clique na página (regra de áudio do navegador).
- Entregar agora: que o Claude lê a linha no próximo passo vem da documentação de `$.session.append` e dos testes do
  mod; não foi conferido numa sessão real ainda. A linha entra como texto da pessoa que ela não vê como digitado
  (`isMeta`), não como um prompt digitado. A confirmação de "entregue" pela vez acha a resposta pelo começo do
  texto; sem bater, vale a vez seguinte (se a pessoa digitar no mesmo instante, pode marcar uma vez antes).

## Sala sempre no ar

`powershell -ExecutionPolicy Bypass -File scripts\instalar-inicio.ps1` põe um atalho escondido na pasta
Inicializar do Windows que roda `scripts\sala-sempre.ps1`: a sala sobe com o Windows e, se o servidor cair,
volta em 5 s. Se a porta 4777 já estiver em uso (outra sala no ar), a vigia só espera. Log em
`%USERPROFILE%\.sala-dos-claudinhos\sala.log`. Para tirar: o mesmo comando com `-Remover`.
