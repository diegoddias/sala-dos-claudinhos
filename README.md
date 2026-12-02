# Sala dos Claudinhos

Uma sala de escritório em pixel art, no navegador, onde cada conversa do Claude Code vira um claudinho:
quem está trabalhando senta e digita, quem tem dúvida levanta a mão, quem terminou toma café. Clique num
claudinho para ver a conversa e responder por ali; a resposta entra na conversa como se você tivesse digitado.

Tudo roda no seu computador. O plugin traz a sala inteira (o servidor e a página) e a ponte que entrega as
respostas. Não precisa clonar repositório nem rodar `npm`.

## Pré-requisito

**Node.js 22 ou mais novo** (a versão LTS de https://nodejs.org). Sem admin, dá para usar o zip para Windows
descompactado em `%LOCALAPPDATA%\Programs\node`. Se não souber, peça para o Claude (abaixo): ele confere e instala.

## Peça para o Claude instalar

Numa conversa do Claude Code, cole:

> Instala o plugin da Sala dos Claudinhos de https://github.com/diegoddias/sala-dos-claudinhos e sobe a sala para mim.

O Claude instala o plugin pela linha de comando:

```
claude plugin marketplace add diegoddias/sala-dos-claudinhos
claude plugin install sala-dos-claudinhos@sala-dos-claudinhos
```

No app desktop, depois disso, rode `/reload-plugins` (ou abra uma conversa nova) para o plugin ligar. Aí peça
"sobe a Sala dos Claudinhos": o Claude confere o Node (e, com o seu ok, instala sem admin), sobe a sala, põe a
conversa nela e te dá o link.

## Instalar à mão

- Num terminal com o Claude Code:

  ```
  /plugin marketplace add diegoddias/sala-dos-claudinhos
  /plugin install sala-dos-claudinhos@sala-dos-claudinhos
  ```

  No app desktop: **+** ao lado da caixa de mensagem, **Plugins**, **Add marketplace** com `diegoddias/sala-dos-claudinhos`, depois **Add plugin**.

## Primeiros passos

1. Numa conversa, digite `/sala-dos-claudinhos` (ou `/sala-dos-claudinhos apelido`). A conversa entra na sala e,
   se a sala não estiver no ar, ela sobe sozinha.
2. Abra o endereço que aparece: http://localhost:4777.
3. Para pôr outras conversas: rode o comando nelas ou use o botão **Chamar** da sala.

Outros comandos:

| Comando | O que faz |
| --- | --- |
| `/sala-dos-claudinhos sair` | tira esta conversa da sala |
| `/sala-dos-claudinhos estado` | diz se a sala está no ar |
| `/sala-dos-claudinhos reiniciar` | troca a sala no ar pela versão do plugin (o plugin avisa quando a do ar é mais velha) |
| `/sala-dos-claudinhos sempre` | Windows: a sala sobe sozinha quando o computador liga e volta se cair |
| `/sala-dos-claudinhos sempre desligar` | desfaz o "sempre" |

A sala continua no ar quando a conversa fecha. Ao abrir uma conversa que já está na sala, o plugin sobe a sala
se ela tiver caído. A porta (4777) muda nas configurações do plugin (`/config`, sala-dos-claudinhos), se outro
programa já usar essa.

Só no Windows: abrir conversa nova no app pela sala, a janela de escolher pasta e o "sempre". Em outro sistema
eles aparecem desligados, com aviso.

## Privacidade

- O servidor escuta só em `127.0.0.1`. Nada sai do seu computador e não há servidor na nuvem.
- Só aparecem na sala as conversas que você pôs nela. As outras não são mostradas nem recebem respostas.
- Responder pela sala exige um token secreto gerado na primeira vez em `%USERPROFILE%\.sala-dos-claudinhos\token`;
  outro site aberto no navegador não consegue mandar nada para as suas conversas.
- Seus dados da sala (lista de conversas, respostas na fila, anexos por 7 dias, mural, `sala.log` sem conteúdo
  de conversa) ficam em `%USERPROFILE%\.sala-dos-claudinhos`.

## Desinstalar

1. Se ligou o "sempre": `/sala-dos-claudinhos sempre desligar`.
2. Desinstale o plugin (`/plugin uninstall sala-dos-claudinhos@sala-dos-claudinhos`, ou pela tela de Plugins).
3. A sala no ar some quando você desligar o computador (ou feche o processo `node` dela no Gerenciador de
   Tarefas).
4. Para apagar tudo: apague a pasta `%USERPROFILE%\.sala-dos-claudinhos`.

## Para quem quer mexer no código

O código-fonte, os testes e como gerar o plugin estão em [DESENVOLVIMENTO.md](DESENVOLVIMENTO.md).

## Licença

Código aberto sob a licença [MIT](LICENSE): use, copie, modifique e distribua à vontade, mantendo o aviso de copyright.
