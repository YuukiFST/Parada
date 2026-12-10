# Aviso com o Parada fechado

"Me avise" num ponto também chega com o Parada fechado e a tela bloqueada, no Android e no iPhone com o Parada na Tela de Início (ROTEIRO A3 e A5).
O aviso vale 2 horas, por ponto da linha (o padrão) ou por 3, 5 ou 10 minutos.

## Como funciona

1. **No aparelho.** Ao ativar o aviso, o app pede a permissão de notificação, assina o push do navegador com a chave pública do servidor e calcula uma **cerca**: o trecho da linha (até 20 pontos, 900 m antes do alvo e 350 m depois) e a distância `alvoM` ao longo dele em que o aviso deve sair.
   Por ponto, o alvo é o ponto escolhido; a lista diz quantos minutos antes do seu cada um fica, pelo ritmo medido de cada trecho (`/api/ritmo`) e, sem ele, pela tabela horária, e sugere o mais perto de 8 min.
   Por minutos, é onde o ônibus estará quando faltarem N min, já descontados 45 s de atraso típico da fonte (`LATENCIA_TIPICA_S`) e a velocidade do ônibus que vem.
2. **No servidor.** `POST /api/aviso` guarda só o endereço da assinatura e a cerca, por até 2 horas.
   Um Durable Object (`worker/avisos.ts`, classe `Avisos`) acorda a cada 16 s **somente enquanto houver aviso**, lê a frota na fonte e dispara quando um ônibus, em duas leituras seguidas, avança e cruza o alvo.
   Conta o ônibus de linha informada.
   Sem linha, ele só conta se a última linha que informou no dia for a do aviso (o coletor guarda essa tabela no D1), a até 50 m do trecho e a até 50° do sentido dele, e o aviso sai como "provável".
   Sem o banco ou sem a tabela, ônibus sem linha não conta.
3. **O push vai vazio** (RFC 8030, assinatura VAPID da RFC 8292, `Urgency: high`, `TTL: 120`): sem criptografia e sem texto.
4. **No service worker** (`public/sw-notify.js`), ao receber o push, lê o texto que o app guardou no cache `parada-avisos`, pergunta ao servidor quais avisos dispararam (`GET /api/aviso?ids=`) e mostra a notificação: "O 205 está perto do seu ponto".
   Se o servidor não responde ou não há texto guardado, mostra uma notificação genérica, que não diz qual ônibus nem se a linha é provável, porque o Safari revoga a assinatura de quem recebe push e não mostra nada.
   Quando o ônibus só tem linha provável, o texto sai como "Linha provável" e "Previsão aproximada".

O servidor não roda o motor de previsão: a posição e a previsão mostradas continuam sendo as do app.
O push mostrado diz "perto do seu ponto" ou "Está a caminho", nunca minutos.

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

"Testar aviso" (`POST /api/aviso/teste`) manda um push de verdade; a tela diz "Enviado", "O aviso chegou" ou "Nada chegou em 20 segundos".
Há um teste a cada 20 s por assinatura.

## Limites e custo

- 5 avisos por aparelho, 30 por endereço de rede (um `/64` no IPv6, só na memória, nunca guardado) e 150 no servidor; passando disso o app avisa que o aviso só chega com o Parada aberto.
- No máximo 40 pushes por ciclo (o Worker tem 50 subpedidos, e um é a leitura da frota).
- Um Durable Object ativo o dia todo gasta 5.400 alarmes por dia; sem aviso ele não acorda.
- Só endereços de serviços de push de navegadores são aceitos (`enderecoPermitido`), para o servidor não virar um disparador de pedidos.
- **Privacidade:** o servidor guarda o endereço da assinatura e a cerca (um trecho de linha), sem ponto, nome ou conta, por até 2 horas; avisos já disparados ficam 10 min para o service worker perguntar quais foram.

## Medido

`pnpm eval:cerca --check` repete as gravações de `fixtures/live/` contra a cerca:

- por ponto: 209 casos, 100 % disparam, 96 % a até 2 min do cruzamento, mediana de 48 s;
- por 5 min: 220 casos, 99 % disparam, 98 % a até 2 min do cruzamento da cerca.
  Contra os 5 min reais antes da chegada, 76 % ficam a até 2 min: o limite é a previsão do motor, não a cerca;
- "provável", com as linhas das gravações escondidas: 319 avisos, 72 disparam, nenhum por ônibus de outra linha.
  As gravações são curtas e quase não têm troca de linha no terminal, então esse zero não vale para o dia inteiro.

`node scripts/aviso/cpu.ts` mede o alarme no Node com 150 avisos e até 40 pushes por ciclo, em 1.600 ciclos por rodada.
Em seis rodadas nesta máquina, o p99 de todos os ciclos ficou entre 7,0 e 7,6 ms (mediana de 2,5 ms ou menos) e o dos ciclos com 40 pushes, entre 3,2 e 10,7 ms.
A folga para os 8 ms é pequena: algumas posições da leitura passam de 10 ms no p99, e sem prioridade alta, com a máquina ocupada, o p99 geral chegou a 15 ms.

Não medido: a CPU real por ciclo na Cloudflare e a entrega em aparelhos reais.

`node scripts/aviso/local.ts` roda o Worker e o Durable Object de verdade (workerd, sem conta) contra uma frota e um serviço de push de mentira e confere o push único e vazio, o cabeçalho VAPID, o 410, os limites por aparelho e por endereço e os 50 avisos.

## Publicar

O build do Cloudflare publica o Worker e o Durable Object (migração `avisos-v1` em `wrangler.jsonc`).
Depois dele, com a conta da Cloudflare conectada ao Wrangler:

1. `node scripts/aviso/gerar-chaves.ts` cria o par de chaves VAPID e o grava direto nos segredos do Worker.
   A chave privada não aparece na tela nem vai para arquivo.
2. `npx wrangler deploy -c coletor/wrangler.jsonc`, para o coletor passar a guardar a última linha de cada ônibus.
3. Conferir a CPU: no painel, o p99 do coletor e do Durable Object `Avisos` abaixo de 8 ms (o limite é 10 ms).
4. Num Android e num iPhone instalado, ativar um aviso num ponto e tocar em "Testar aviso".

Sem as chaves, `GET /api/aviso` responde `disponivel: false` e o app mostra que o aviso só vale com o Parada aberto.
Rodar o `gerar-chaves.ts` de novo troca as chaves.
Trocar as chaves invalida as assinaturas feitas com as antigas: quem tem aviso ativo o refaz.

## Voltar atrás

Apague os dois segredos: o app passa a dizer que o aviso só vale com o Parada aberto, e o Durable Object não recebe mais pedido.
