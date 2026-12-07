# Observações de tempo real entre pontos

Este documento descreve o que `scripts/eval/aprendizado/` extrai das gravações da frota: quanto tempo cada ônibus levou de um ponto ao seguinte, o que é descartado e por quê.
Nenhum modelo estatístico é treinado aqui; o modelo que vier depois lê estes arquivos.
Todos os números vêm das três gravações de sábado, 2026-12-05 (`fixtures/live/`): **a** (12:13–12:58), **b** (14:44–15:14) e **noite** (23:13–23:28, sem nenhuma linha informada).
Não há gravação de dia útil nem de horário de pico, então todo limite abaixo precisa ser conferido de novo com a gravação contínua.

## Comandos

```
node scripts/eval/aprendizado/observar.mjs <gravações>... --saida=<pasta>   # gera AAAA-MM-DD.ndjson
node scripts/eval/aprendizado/resumo.mjs <pasta> [--top=15]                 # por hora, linha, trecho, descarte, desvio
node scripts/eval/aprendizado/precisao.mjs                                  # precisão dos ônibus sem linha
node scripts/eval/aprendizado/conferir.mjs [--gravar]                       # conferência fixa, roda no pnpm check
```

`observar` aceita `gravacoes/AAAA-MM-DD/HH.ndjson.gz` e `fixtures/live/`.
Ele lê um arquivo `.gz` cortado até onde dá e conta a última linha como ilegível.
As linhas de silêncio do gravador (`gap`) não são ilegíveis: cada bloco soma o silêncio nosso e o da fonte, e nenhuma passagem é calculada por cima de um deles quando um envio do ônibus se perdeu ali (mais de 45 s entre as posições).
Nove horas simuladas (a gravação **a** repetida, no formato do gravador) levaram 10 s.

## Definições

- **Segmento**: um trajeto mais o índice do primeiro ponto (`"200:14"`); pertence a uma linha só.
- **Trecho**: o mesmo pedaço de rua, no mesmo sentido, usado por um ou mais segmentos; o id é `pontoA>pontoB`.
- **Observação**: um ônibus saiu do primeiro ponto do segmento e chegou ao segundo.
- **Passagem**: o instante em que o ônibus cruza um ponto.
- **Bloco**: um pedaço contínuo de gravação; termina com 10 min sem dados ou à meia-noite local.

A posição ao longo do trajeto, o limite de 60 m e o sentido vêm do próprio motor (`createEngine`, `fixMatch`, `trajetoOf`), sem cópia da lógica.

## Segmentos e trechos

| O quê | Número |
| --- | --- |
| Trajetos | 270 |
| Segmentos | 7 714 |
| Sem uso: ponto a mais de 60 m do trajeto cadastrado | 315 |
| Sem uso: os dois pontos caem no mesmo lugar (menos de 20 m) | 9 |
| Trechos | 4 053 |
| Trechos usados por duas ou mais linhas | 1 174 |
| Quilômetros de segmento | 3 617 |
| Quilômetros em trechos de duas ou mais linhas | 1 662 (**45,9 %**) |

Variantes com o mesmo número público contam como uma linha só.
Dois segmentos são o mesmo trecho quando as pontas e o caminho inteiro ficam a até **25 m** um do outro.
Entre segmentos de linhas diferentes com o mesmo par de pontos (3 298 comparações), 93 % ficam a até 25 m; de 25 para 60 m entram só mais 5 %, e esses já são outra rua ou outro retorno.
Um segundo caminho entre os mesmos pontos vira outro trecho, com o sufixo `~<comprimento em dezenas de metros>`.
Pela geometria pura, 74,8 % da quilometragem passa por rua que outra linha também usa.
A diferença para 45,9 % são linhas que param em pontos diferentes na mesma rua; juntar esses casos exigiria dividir a rua em pedaços menores que o intervalo entre pontos, e isso não foi feito.
O id do trecho depende dos ids de ponto da MTU; cada bloco guarda a versão da rede (`rede`).

## Como o tempo é medido

A fonte atualiza a cada 15,9 s, mas **cada ônibus envia uma posição a cada 30 s** (mediana; 60 s no p90, quando um envio se perde).
Um ônibus desligado envia a cada 600 s.

- **Passagem comum**: interpolada em linha reta entre a posição antes e a posição depois do ponto.
- **Erro máximo da passagem**: o maior desvio possível se o ônibus nunca passa de 80 km/h; mediana de **16 s** em cada ponta.
- **Erro típico, medido**: escondendo uma posição e interpolando um intervalo de 60 s, o erro foi de 7,5 s (a) e 6,1 s (b) na mediana, e 21 s e 19 s no p90.
  Com o intervalo normal de 30 s deve ficar perto da metade disso (hipótese).
- O erro do GPS e do relógio do ônibus não entra nesses limites.

A mediana do tempo entre pontos é 53 s (a) e 50 s (b), então **uma observação sozinha diz pouco; o valor está em juntar muitas**.

### Parada e movimento

Uma parada de 10 a 20 s não aparece com uma posição a cada 30 s.
A parada só é separada quando duas ou mais posições caem a até 30 m do ponto (a tolerância de ruído do motor).
Nesse caso `run` vai da saída de um ponto à chegada no outro, e `dwell` guarda o tempo entre a primeira e a última posição no ponto, que é um mínimo.
Isso acontece em 182 de 3 027 observações (a) e 73 de 1 569 (b), cerca de 6 %.
Nas outras `dwell` é nulo e a parada curta está dentro de `run`.
Não dá para separar parada de semáforo ao lado do ponto.
No último ponto do trajeto, ou a partir de 240 s, a espera é descanso e `dwell` fica nulo.

Quando os dois pontos caem entre as mesmas duas posições, a divisão do tempo entre eles é suposta; a observação fica, com a marca `g` (175 em a, 101 em b).
Descartá-las tiraria mais os ônibus rápidos e deixaria a média lenta demais.

## Descartes

Candidatas com linha: 5 059 (a 3 328 e b 1 731); válidas: **4 596** (91 %).
Cada candidata conta em uma regra só, na ordem da tabela.

| Regra | Limite | Tirou (a + b) | Por quê |
| --- | --- | --- | --- |
| `linha-trocada` | número público do trajeto diferente do da linha informada | 0 + 0 | eram 26 (carros 2081, 2141 e 2096) quando o trajeto vinha do número da MTU; agora vem da linha informada (`src/engine/feedTrajeto.ts`) |
| `garagem` | parado, ou fora do trajeto, dentro de um pátio | 0 + 0 | nenhum ônibus com linha atravessou um segmento assim |
| `fora-do-trajeto` | mais de 60 m (motor) entre as duas passagens | 82 + 52 | o ônibus não andou pela rua do trecho |
| `contramao` | o motor não sabe o sentido, ou o ônibus anda para trás | 15 + 22 | tempo sem significado |
| `salto` | mais de 80 km/h em linha reta ou ao longo do trajeto | 73 + 40 | 99,9 % dos pares andam a até 78 km/h; acima disso só há casos isolados, até 296; ao longo do trajeto chega a 868, que é encaixe errado |
| `posicao-antiga` | mais de 180 s ao ser recebida (motor) | 2 + 0 | 98 posições em 29 060 |
| `lacuna` | mais de 75 s entre posições com o ônibus andando | 129 + 47 | tolera um envio perdido (60 s), não dois (90 s) |
| `terminal` | 90 s parado a até 150 m da ponta do trajeto, fora do ponto | 0 + 0 | perto das pontas, as paradas ou duram até 60 s ou passam de 400 s |
| `parado` | 240 s parado entre dois pontos | 0 + 1 | no meio do segmento, 99 % das paradas duram até 150 s (a) e 299 s (b) |

Três exemplos por regra (`resumo.mjs` imprime os de qualquer pasta):

- `fora-do-trajeto`: carro 1085, A22C, 199:6, 12:53:22; carro 1116, 205, 149:16 e 149:17, 12:49:53.
- `contramao`: carro 3096, 517, segmentos 134:47, 134:48 e 134:49, a partir de 12:47:33.
- `salto`: carro 1085, A22C, 200:7 (12:14:38), 199:3 (12:49:45) e 199:4 (12:50:50).
- `posicao-antiga`: carro 2077, A10, 5:7 e 5:8, 12:10:43 (só existem dois).
- `lacuna`: carro 1085, A22C, 200:10 (12:20:36); carro 1121, 308B, 205:8 e 205:9 (12:17:27).
- `parado`: carro 3083, 735, 121:18, 14:53:58 (só existe um).
- `linha-trocada`, `garagem` e `terminal`: nenhum caso nas gravações; a espera nos terminais acontece no próprio ponto e já sai do tempo como parada.

Quando a fonte erra o sentido e o motor corrige, a observação fica, com a marca `c` (46 em a, 22 em b): o ônibus andou mesmo naquela rua.

Os cinco pátios de `regras.ts` foram achados pelos dados (muitos carros sem linha parados à noite, longe de início de trajeto); ninguém confirmou que são garagens.

## Desvios

A ideia do dono era descartar todo ônibus que sai da rota, supondo obra.

Nas gravações, 94 vezes um ônibus saiu do trajeto e voltou, e 20 vezes saiu e não foi visto voltando.
Motivo provável das 94: 70 desconhecido, 21 GPS (uma posição só, no limite dos 60 m ou com o ônibus parado), 2 rótulo errado, 1 garagem.
São descartados os segmentos pulados, não o ônibus: 62 de 153 ônibus saíram do trajeto ao menos uma vez, e descartar esses ônibus inteiros jogaria fora mais de um terço das observações válidas (1 704 de 4 572 na primeira medida).

### Evento de desvio

Um evento é **N = 2** ônibus diferentes seguidos, da mesma linha e sentido, que saem e voltam na mesma parte do trajeto, pelas mesmas ruas (até 150 m entre os caminhos), com no máximo **3 h** entre um e outro.

- **Por que 2**: há 20 pares de saídas de ônibus diferentes no mesmo trajeto, e por acaso só 2 se sobreporiam; exigir também as mesmas ruas reduz ainda mais.
  Com N = 3 sobraria só a linha 306, e no sábado o terceiro ônibus chega cerca de 1 h 30 depois do primeiro.
- **Por que 3 h**: é o dobro do intervalo p90 entre partidas no sábado (88 min; 66 min em dia útil), para tolerar uma viagem não vista.
- Um ônibus da linha visto no meio da parte pulada encerra a sequência; um que só aparece antes e depois não prova nada.

Cada evento traz uma leitura:

- `desvio`: a linha usava o trajeto antes, e ninguém foi visto na rua pulada.
- `via-aberta`: outro ônibus foi visto na rua pulada, então ela não estava fechada.
- `desde-o-inicio`: nenhum ônibus da linha foi visto ali antes; é desvio antigo ou trajeto cadastrado errado.

Resultado: **7 eventos em 6 lugares, todos `desde-o-inicio`, nenhum `desvio`**.

| Linha | Do ponto → ao ponto | Vistos | Carros | Segundos | Pulados |
| --- | --- | --- | --- | --- | --- |
| 008A volta (35) | Av. Isaac Póvoas Centro Sul → Av. Dom Bosco, 861 | 12:14–15:03 | 261, 203, 261 | 83, 112, 114 | 0 |
| 306 volta (157) | Av. Miguel Sutil, 4356 → Av. Dante de Oliveira (Safira) | 12:22–15:12 | 1117, 1119, 1091 | 243, ?, 226 | 2 |
| A08 volta (21) | R. J, 7 → R. Paraíba | 12:31–15:10 | 2084, 2084, 2080 | 189, 142, 181 | 1 |
| 205 volta (149) | próx. Av. Monte Líbano → A 38-186 | 12:51–14:59 | 1116, 1124 | 220, 122 | 1 |
| A02 ida (207) | próx. R. 20 → Av. José Torquato, 95 | 12:53–14:59 | 1199, 1089 | 116, 153 | 2 |
| 605 volta (82), dois eventos | Quadra, 02 → Ponto Inicial Sta Terezinha | 14:56–15:04 | 4017, 4013 | ? | 0 |

A linha `evento` do arquivo traz as coordenadas `[lng, lat]` do trajeto cadastrado e do caminho de cada ônibus, prontas para o mapa.
Entre 12:58 e 14:44 não há gravação, então "seguidos" não está provado para os eventos que atravessam esse intervalo.

**Veredito**: sair da rota não indica obra; o que se repete nestas gravações parece trajeto cadastrado que não segue a rua.
O detector vale a pena para separar os dois casos, mas a leitura `desvio` só disparou num teste com desvio simulado (todos os ônibus deslocados num raio de 600 m: linha 711, uma passagem normal antes, dois carros depois).

## Ônibus sem linha

A hipótese era medir a rua sem adivinhar a linha.
Cada trajeto próximo é testado como caminho: até 25 m de distância, avanço compatível com o deslocamento, direção não contrária.
Um trecho só é emitido quando **todos** os caminhos que sobram passam por ele e medem a mesma distância.

**Precisão exigida: 99 %.**

| Configuração | a, linha escondida | b, linha escondida | Noite, linha da operadora |
| --- | --- | --- | --- |
| Caminho de 4 posições e 600 m | 98,3 % | 98,1 % | 253 de 274 (92,3 %) |
| Caminho de 8 posições e 1 500 m | 98,6 % | 98,6 % | 235 de 245 (95,9 %) |
| **Caminho de 12 posições e 3 000 m** | **99,4 %** (1 148 de 1 155) | **99,5 %** (571 de 574) | **175 de 175** |

De dia, "certo" quer dizer o mesmo trecho e o mesmo horário (até 15 s) que a linha conhecida dá.
À noite, "certo" quer dizer que o trecho é da linha que a operadora informava (`labels.json`), um teste mais fraco, mas feito em ônibus realmente sem linha.
Ficaram sem referência 272 (a), 68 (b) e 41 (noite).

Ganho: **426 (a), 228 (b) e 216 (noite)** observações, marcadas com `n` e sem linha nem segmento.
De dia é 14 % a mais; elas cobrem 196 (a) e 108 (b) trechos que nenhum ônibus com linha cobriu naquela gravação.
À noite é tudo o que existe.
Nos trechos em comum, o tempo delas é 0,97 (a) e 1,06 (b) do tempo dos ônibus com linha, na mediana.

Recomendação: usar, mantendo a marca `n` separada até haver uma segunda noite gravada.

## Formato do arquivo

Um `AAAA-MM-DD.ndjson` por dia local (America/Cuiaba).
Cada linha é independente e começa pelo tipo, então arquivos podem ser concatenados.
`observar` regrava o dia inteiro; passe todas as horas do dia juntas.
As três gravações dão 462 kB.

```
["o", segmento, trecho, linha, sentido, carro, enter, run, enterErr, exitErr, dwell, marcas]
```

| Campo | Conteúdo |
| --- | --- |
| `enter` | saída do primeiro ponto, segundos desde a meia-noite local (`meiaNoite` do bloco) |
| `run` | segundos até chegar ao segundo ponto |
| `enterErr`, `exitErr` | erro máximo de cada passagem, em segundos |
| `dwell` | parada vista no segundo ponto, em segundos (mínimo), ou nulo |
| marcas | `g` os dois pontos entre as mesmas posições; `c` sentido corrigido; `n` sem linha |

- `{"k":"bloco"}` vem antes das observações dele: dia, tipo de dia (`util`, `sabado`, `domingo`), meia-noite, versão da rede, segundos de silêncio (`silencioNosso`, `silencioDaFonte`), contagem e exemplos de descartes.
- `{"k":"desvio"}`: um ônibus que saiu e voltou, com o motivo provável.
- `{"k":"evento"}`: um evento de desvio, com pontos, carros, tempos e coordenadas.

## Conferência fixa

`conferir.mjs` roda a gravação **b** e compara com `referencia.json`: válidas, sem linha, mediana de segundos, desvios, eventos e cada descarte.
Uma contagem pode mudar 1 % ou 2 unidades, o que for maior.
Ela faz parte do `pnpm check` (cerca de 2 s, em paralelo).
Testada com o limite do motor em 45 m em vez de 60 m: falhou, com 1 539 válidas em vez de 1 571.
Se a mudança for de propósito, rode com `--gravar` e explique no commit.

## Hipóteses

- Os limites valem em dia útil e no pico; em especial, 240 s parado pode ser congestionamento.
- Os cinco pátios são garagens.
- Os seis lugares com evento têm o trajeto cadastrado errado; precisa de alguém olhar no mapa ou na rua.
- A precisão de 99 % dos ônibus sem linha se mantém: a configuração foi escolhida nas mesmas gravações em que foi medida, e 175 acertos em 175 ainda permitem até cerca de 2 % de erro.
- Ônibus sem linha param como os que têm linha; a diferença de tempo é pequena, mas são só 290 comparações.
- O horário que o ônibus envia é o do GPS; um atraso fixo não muda o tempo entre pontos, um variável muda.
- Os ids de ponto da MTU continuam os mesmos quando a rede é atualizada.
