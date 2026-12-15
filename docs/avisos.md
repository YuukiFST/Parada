# Aviso com o Parada fechado

"Me avise" num ponto também chega com o Parada fechado e a tela bloqueada, no Android e no iPhone com o Parada na Tela de Início (ROTEIRO A3 e A5).
O aviso é de um ponto e de uma linha e sentido: toca quando um ônibus dela chega naquele ponto, e vale 2 horas.
Não há aviso por minutos: contra a chegada real, os de 3, 5 e 10 min acertavam a até 1 min só 59, 48 e 29 de cada 100.

## Como funciona

1. **No aparelho.** Ao ativar o aviso, o app pede a permissão de notificação, assina o push do navegador com a chave pública do servidor e calcula uma **cerca**: o trecho da linha (até 20 pontos, 900 m antes do alvo e 350 m depois), a distância `alvoM` ao longo dele em que o aviso deve sair, a distância `ateParadaM` do alvo ao ponto e o sentido `d`.
   O alvo fica 225 m antes do ponto: 45 s de atraso típico da fonte (`LATENCIA_TIPICA_S`) a 18 km/h.
   Com o Parada aberto, o aparelho roda a mesma regra sobre os ônibus que recebe (`src/state/alertWatch.ts`); a linha que o motor inferiu entra como a tabela de última linha do servidor.
   Num ponto a menos de 275 m do começo da linha não há trecho antes do alvo para o servidor vigiar: o aviso só funciona com o Parada aberto, e o alvo é o próprio ponto, para um ônibus parado no terminal antes dele não tocar o aviso.
2. **No servidor.** `POST /api/aviso` guarda só o endereço da assinatura e a cerca, por até 2 horas.
   Um Durable Object (`worker/avisos.ts`, classe `Avisos`) acorda a cada 16 s **somente enquanto houver aviso**, lê a frota na fonte e dispara quando um ônibus, em duas leituras seguidas, avança e cruza o alvo.
   Dispara também, na hora, quando a primeira leitura de um ônibus já o mostra entre o alvo e 50 m depois do ponto (a reserva): é o ônibus que sai de um terminal ou volta de uma falha de sinal.
   A reserva exige o sentido do aviso e uma posição de até 180 s; sem sentido informado, exige o rumo.
   O cruzamento em duas leituras vale com qualquer sentido informado, porque a fonte às vezes o erra (`docs/limitacoes.md`).
   No alvo ou além dele, uma leitura no outro sentido, ou recusada pela reserva por idade ou rumo, não conta como já vista: a próxima boa passa pela reserva, assim como a que salta mais de 600 m.
   Conta o ônibus de linha informada.
   Sem linha, ele só conta se a última linha que informou no dia for a do aviso (o coletor guarda essa tabela no D1), a até 50 m do trecho e a até 50° do sentido dele, e o aviso sai como "provável".
   Sem o banco ou sem a tabela, ônibus sem linha não conta.
3. **O push vai vazio** (RFC 8030, assinatura VAPID da RFC 8292, `Urgency: high`, `TTL: 120`): sem criptografia e sem texto.
4. **No service worker** (`public/sw-notify.js`), ao receber o push, lê o texto que o app guardou no cache `parada-avisos`, pergunta ao servidor quais avisos dispararam (`GET /api/aviso?ids=`) e mostra a notificação: "O 205 chegou em [ponto]", com "Linha 205 para [destino]." e a logo do app.
   No Android, o ícone pequeno da barra é a silhueta do ônibus (`public/icons/badge-96-*.png`).
   Se o servidor não responde ou não há texto guardado, mostra uma notificação genérica, que não diz qual ônibus nem se a linha é provável, porque o Safari revoga a assinatura de quem recebe push e não mostra nada.
   Quando o ônibus só tem linha provável, o título começa com "Linha provável:".

O servidor não roda o motor de previsão: a posição e a previsão mostradas continuam sendo as do app.
O push mostrado diz que o ônibus chegou, nunca minutos.

## Casos sem suporte (A5)

Uma frase sob o formulário diz o que vale para este aparelho (`SUPPORT_TEXT` em `src/ui/views/stop/Alert.tsx`):

| Caso                                  | O que o aviso faz                            |
| ------------------------------------- | -------------------------------------------- |
| Android e iPhone instalado, permitido | Chega com o Parada fechado; "Testar aviso"   |
| iPhone fora da Tela de Início         | Só com o Parada aberto; diz como instalar    |
| iOS anterior ao 16.4                  | Só com o Parada aberto                       |
| Navegador sem push                    | Só com o Parada aberto                       |
| Notificações bloqueadas               | Só com o Parada aberto; diz onde liberar     |
| Servidor sem chaves ou sem o Durable Object | Só com o Parada aberto                 |

Quando o registro de um aviso no servidor falha (falta de rede, erro do servidor, limite), a linha do aviso diz o motivo e "Só com o Parada aberto" na cor de alerta, com "Tentar de novo"; enquanto o pedido está a caminho ela diz "Registrando…".
O app tenta de novo sozinho após 3, 10 e 30 s, e outra vez a cada volta ao Parada ou quando a internet volta, até o aviso estar no servidor, tocar ou vencer (`registerOnServer` em `src/state/push.ts`).

"Testar aviso" (`POST /api/aviso/teste`) manda um push de verdade; a tela diz "Enviado", "O aviso chegou" ou "Nada chegou em 20 segundos".
Há um teste a cada 20 s por assinatura.

## Limites e custo

- 5 avisos por aparelho, 30 por endereço de rede (um `/64` no IPv6, só na memória, nunca guardado) e 150 no servidor; passando disso o app avisa que o aviso só chega com o Parada aberto.
- No máximo 40 pushes por ciclo (o Worker tem 50 subpedidos, e um é a leitura da frota).
- Um Durable Object ativo o dia todo gasta 5.400 alarmes por dia; sem aviso ele não acorda.
- Só endereços de serviços de push de navegadores são aceitos (`enderecoPermitido`), para o servidor não virar um disparador de pedidos.
- **Privacidade:** o servidor guarda o endereço da assinatura e a cerca (um trecho de linha, com a distância até o ponto), sem identificação do ponto, nome ou conta, por até 2 horas; avisos já disparados ficam 10 min para o service worker perguntar quais foram.

## Medido

`pnpm eval:cerca --check` repete as gravações de `fixtures/live/` contra a cerca e falha com menos de 98 % disparados ou 90 % a até 1 min.
Pontos a menos de 1,5 km do começo da linha ficam de fora, porque a gravação não acompanha o ônibus até eles:

- chegada: 520 casos, 100 % disparam, 98 % a até 1 min e 99 % a até 2 min de o ônibus passar no ponto, mediana de 15 s depois, com o ônibus 68 m além do ponto (10 a 90 %: 70 m antes a 302 m depois);
- outro sentido: em 3 dos 520, um ônibus que a fonte punha no outro trajeto da linha dispararia o aviso, porque o cruzamento vale com qualquer sentido informado;
- "provável", com as linhas das gravações escondidas: 516 avisos, 214 disparam, nenhum por ônibus de outra linha.
  As gravações são curtas e quase não têm troca de linha no terminal, então esse zero não vale para o dia inteiro.

`node scripts/aviso/cpu.ts` mede o alarme no Node com 150 avisos e até 40 pushes por ciclo, em 1.600 ciclos por rodada.
Em cinco rodadas nesta máquina, o p99 de todos os ciclos ficou entre 5,5 e 5,9 ms (mediana de 1,7 ms ou menos) e o dos ciclos com 40 pushes, entre 2,4 e 2,9 ms.
Isto é o Node, não a CPU da Cloudflare: o número que vale sai depois de publicar.

Não medido: a CPU real por ciclo na Cloudflare e a entrega em aparelhos reais.

`node scripts/aviso/local.ts` roda o Worker e o Durable Object de verdade (workerd, sem conta) contra uma frota e um serviço de push de mentira e confere o push único e vazio, o cabeçalho VAPID, o 410, os limites por aparelho e por endereço e os 50 avisos.

## Publicar

O build do Cloudflare publica o Worker e o Durable Object (migração `avisos-v1` em `wrangler.jsonc`).
Depois dele, com a conta da Cloudflare conectada ao Wrangler:

1. `node scripts/aviso/gerar-chaves.ts` cria o par de chaves VAPID e o grava direto nos segredos do Worker.
   A chave privada não aparece na tela nem vai para arquivo.
2. `npx wrangler deploy -c coletor/wrangler.jsonc`, para o coletor passar a guardar a última linha de cada ônibus.
3. Conferir a CPU: no painel, o p99 do Durable Object `Avisos` abaixo de 8 ms (folga para o limite de 10 ms), e a do coletor como no passo 5 de `coletor/README.md`.
4. Num Android e num iPhone instalado, ativar um aviso num ponto e tocar em "Testar aviso".

Sem as chaves, `GET /api/aviso` responde `disponivel: false` e o app mostra que o aviso só vale com o Parada aberto.
Rodar o `gerar-chaves.ts` de novo troca as chaves.
Trocar as chaves invalida as assinaturas feitas com as antigas: quem tem aviso ativo o refaz.

## Voltar atrás

Apague os dois segredos: o app passa a dizer que o aviso só vale com o Parada aberto, e o Durable Object não recebe mais pedido.
