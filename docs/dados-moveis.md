# Dados móveis

O Parada é usado na rua, em plano de dados pré-pago.
Economia de dados é a terceira prioridade do produto (`AGENTS.md`): abaixo da precisão e do desempenho no celular, acima do acabamento visual.
Este documento descreve o que foi construído, quanto custa uma sessão antes e depois, o que a precisão pagou por isso e o que ainda não foi verificado.
Medidas de 2026-12-05, na máquina descrita em `docs/EVIDENCIAS.md`.

## O que o passageiro vê ao abrir

- Sem linha favorita: nenhum ônibus no mapa e nenhuma requisição ao feed ao vivo.
  O chip de status diz "Nenhuma linha no mapa" e Início começa com "O mapa mostra os ônibus de uma linha ou ponto que você abrir. Busque uma linha ou ponto, toque em Perto, ou marque linhas favoritas para vê-las aqui."
- Com linhas favoritas: só os ônibus delas, e Início diz "No mapa: os ônibus das suas linhas favoritas."
- Uma linha aberta: os ônibus dela.
  Um ponto: os ônibus das linhas que passam nele.
  Um ônibus: os ônibus da linha dele, ou só ele quando não informa linha.
- Perto, com localização: os ônibus das linhas que servem os pontos listados.
- Buscar: as favoritas; com um número digitado, a frota inteira (`todos=1`), porque a busca por carro precisa dela.

A regra está em `src/state/interest.ts` (`interestOf`), e o mapa desenha só esse escopo (`src/map/controller.ts`, `mapScope`).

## Como funciona

### Feed por subconjunto

`GET /api/vehicles` aceita `linhas`, `bbox`, `ids` e `amostra` (`src/realtime/subset.ts`).
A Function do Cloudflare e o proxy de desenvolvimento usam o mesmo handler (`src/realtime/proxy.ts`) e os mesmos testes.

- A Function continua buscando a fonte uma vez por ciclo e guardando a frota inteira, já reduzida, para todos os passageiros.
  Cada requisição recebe o filtro do seu subconjunto sobre essa cópia.
- `linhas`: ônibus que a fonte informa nessas linhas.
- `bbox`: ônibus sem linha dentro de uma caixa por linha pedida, a caixa dos trajetos dela mais 1000 m.
  São os candidatos à "linha provável" do motor.
- `ids`: carros pedidos pelo id, como o ônibus aberto.
- `amostra=2`: um em cada dois ônibus com linha das outras linhas, escolhido por hash do id, vai junto como sonda.
  Sondas alimentam o motor e nunca são desenhadas.
  O motivo está em "Precisão no subconjunto".
- A consulta é canônica (ordenada, caixas arredondadas para fora em 3 casas), então a mesma tela sempre faz a mesma URL.
- Pedido sem nenhum desses parâmetros recebe o formato antigo, a frota inteira.
  Parâmetro malformado ou acima dos limites recebe 400.

### Formato compacto

A resposta a um subconjunto vem em linhas de array (`f: 2`): id, linha, latitude e longitude em inteiros de 1e-6 grau, rumo, velocidade, idade relativa ao `updatedAt` e os campos de texto.
Sem os nomes de campo repetidos por ônibus, o corpo fica abaixo de 0,8 vez o formato antigo (teste em `src/realtime/subset.test.ts`).
O cliente expande de volta para o mesmo tipo (`expandCompact`), então o motor não muda.
O último campo é a empresa em uma letra (`COMPANIES` em `src/realtime/wire.ts`), cerca de 4 bytes por ônibus antes da compressão.

### ETag e 304

O proxy calcula um ETag do corpo filtrado.
O cliente manda `If-None-Match` e recebe 304, sem corpo, quando nada mudou no seu subconjunto.
Ao trocar de subconjunto o cliente não manda ETag, para não aproveitar uma resposta de outra tela.

### Quando o cliente não pergunta nada

`src/realtime/feed.ts` é uma máquina de estados com testes (`src/realtime/feed.test.ts`):

- subconjunto vazio: nenhuma requisição, frota vazia, status `paused`, mostrado como "Nenhuma linha no mapa";
- aba escondida ou sem conexão: nenhuma requisição;
- volta da aba, da conexão ou de um subconjunto vazio: pergunta na hora (150 ms de folga para juntar mudanças seguidas de tela);
- fora isso, o cliente segue o ciclo da fonte e pergunta logo depois de cada atualização prevista.

### Economia de dados

Um botão em Início → "Uso de dados" liga "Economia de dados" (`src/state/saver.ts`, chave `parada:economia`).
Sem escolha do passageiro, o modo segue `navigator.connection.saveData`, que é o mesmo sinal do cabeçalho `Save-Data`.

- Posições a cada 1 min, ainda logo depois de uma atualização da fonte, em vez de a cada ciclo (15 a 30 s).
- Fontes do sistema no lugar da Geist: as fontes saíram do precache e só são baixadas quando usadas.
- O aviso "Economia de dados ligada: as posições ao vivo chegam a cada 1 min." fica visível enquanto houver linha no mapa.
- Idades e confiança continuam vindo da idade real da posição, então uma posição de 50 s aparece como de 50 s.

O pedido de "não pré-carregar blocos do mapa" não tem o que desligar: o MapLibre GL 6.21 não tem opção de prefetch (nenhuma ocorrência de "prefetch" no `.d.ts` nem no bundle).
Os blocos do mapa base são de terceiros e ficam fora das medidas abaixo.

### Ritmo de agora (`/api/ritmo`)

`src/realtime/ritmo.ts` lê quanto os últimos ônibus levaram em cada trecho de uma linha (`coletor/README.md`).
Hoje só o formulário "Me avise" o usa, para dizer os minutos de cada ponto; as telas de linha não. As regras estão no leitor:

- com "Economia de dados", aba escondida ou sem conexão: nenhum pedido, e os minutos vêm da tabela horária;
- um pedido ao abrir e outro a cada 5 min; 10 min quando o servidor não tem ritmo;
- uma linha nova na tela pede antes, mas nunca dois pedidos no mesmo minuto;
- cerca de 435 B (gzip, sem cabeçalhos) para uma linha e 3,0 kB para dez, com ETag e 304.

O formulário pede uma vez quando se escolhe a linha, e no máximo uma vez por minuto: cerca de 435 B por aviso montado.

### Aviso com o Parada fechado (`/api/aviso`)

Sem aviso e com o formulário fechado, nenhum pedido (`docs/avisos.md`).
Tamanhos de corpo, sem os cabeçalhos:

| quando | pedido | tamanho |
| --- | --- | --- |
| abrir "Me avise" (uma vez por sessão) | `GET /api/aviso` (a chave pública) | resposta de cerca de 120 B |
| escolher a linha | `GET /api/ritmo` | cerca de 435 B |
| ativar o aviso | `POST /api/aviso` (a cerca) | cerca de 520 B, até 700 B |
| cancelar, ou o aviso já tocou | `DELETE /api/aviso?id=` | menos de 100 B |
| abrir ou voltar ao app com aviso no servidor, e ao chegar o push | `GET /api/aviso?ids=` | menos de 200 B |
| "Testar aviso" | `POST /api/aviso/teste` | cerca de 250 B |

### Rede estática e horários

- O build calcula um hash do conteúdo de `network.json` e `schedules.json` (`vite.config.ts`, `VITE_DATA_VERSION`) e o app pede `data/<arquivo>?v=<hash>`.
- O service worker guarda essa URL com cache-first: quem volta não baixa nem revalida a rede até um deploy mudar os dados.
- `schedules.json` só é pedido quando uma tela de linha ou ponto precisa dele.

## Bytes por sessão de 5 minutos

Método em `.perf/README.md` → grupo `data`: seis sessões reais de 5 minutos no build de produção, com `/api/vehicles` respondido pelo handler do app reproduzindo uma gravação da frota real (cerca de 310 ônibus).
Conta-se tudo o que vai e volta para a origem do app: linha de pedido, cabeçalhos e corpo como enviado (gzip).

O "antes" foi medido com o handler antigo e o cliente antigo, mas o harness da época desligava o cache HTTP do Chromium (roteamento de requisições do Playwright).
Isso fez a sessão fria baixar os arquivos com hash duas vezes (o precache não achou o cache HTTP) e as sessões quentes baixarem `network.json` inteiro em vez de um 304.
A coluna "antes, corrigido" tira esses dois efeitos: na fria, as cópias repetidas de arquivos já baixados; nas quentes, os 141,6 kB do `network.json` trocados por um 304 de cerca de 750 B.
O "depois" foi medido sem roteamento, com o cache HTTP ligado.

| sessão | antes, medido | antes, corrigido | depois | requisições antes → depois | feed antes → depois |
| --- | --- | --- | --- | --- | --- |
| fria, sem favoritas | 1.462.501 B | 918.931 B | 715.367 B | 49 → 19 | 183 kB → 0 |
| quente, sem favoritas | 343.646 B | 202.801 B | 1.459 B | 30 → 2 | 199 kB → 0 |
| quente, 2 favoritas | 335.625 B | 194.781 B | 94.263 B | 29 → 27 | 191 kB → 93 kB |
| uma linha | 353.316 B | 212.465 B | 121.686 B | 30 → 29 | 191 kB → 80 kB |
| um ponto | 353.435 B | 212.580 B | 131.238 B | 30 → 29 | 191 kB → 89 kB |
| economia, uma linha | 337.497 B | 196.640 B | 37.394 B | 28 → 8 | 175 kB → 18 kB |

O "antes" da sessão com economia não tinha o modo; é a sessão de linha de novo.
As sessões de linha e de ponto do "depois" incluem uma vez a Geist Mono (23 kB) e os horários (17,5 kB), que o passageiro baixa uma vez e o service worker guarda.

Por hora, só o feed (a parte que se repete):

| passageiro | antes | depois |
| --- | --- | --- |
| abre o app sem favoritas | 2,4 MB/h | 0 |
| acompanha 2 favoritas em Início (típico) | 2,3 MB/h | 1,1 MB/h |
| acompanha uma linha | 2,3 MB/h | 1,0 MB/h |
| acompanha uma linha com economia | 2,1 MB/h | 0,2 MB/h |

Saída completa: `.perf/runs/data-latest.json` (cada requisição com status, bytes e URL).

## Precisão no subconjunto

Medida com `node scripts/eval/subset.ts`, que reproduz cada gravação de `fixtures/live` duas vezes pelo motor real: com a frota inteira e filtrada como o servidor filtraria um pedido de cada linha sozinha.
Posição é o erro na hora do desenho; ETA é o p90 do erro aos 2, 5 e 10 minutos; inferência é cobertura, acerto e minutos de falso positivo (ônibus de outra linha atribuídos à linha pedida, que apareceriam no mapa dela).

| gravação | variante | posição p50/p90 | ETA p90 2/5/10 min | inferência cob. / acerto / falso+ | ônibus por pedido (p50) |
| --- | --- | --- | --- | --- | --- |
| a (92 linhas) | frota inteira | 73/203 m | 96/181/285 s | 0,348 / 0,981 / 16 min | 310 |
| a | linha + caixa 300 m | 73/204 m | 104/204/324 s | 0,347 / 0,981 / 22 min | 21 |
| a | linha + caixa 1000 m | 72/204 m | 103/203/325 s | 0,347 / 0,981 / 16 min | 28 |
| a | linha + caixa 1000 m + sondas 1/2 (adotada) | 73/203 m | 95/180/281 s | 0,347 / 0,981 / 16 min | 101 |
| b (87 linhas) | frota inteira | 65/195 m | 96/184/311 s | 0,345 / 0,973 / 15 min | 310 |
| b | linha + caixa 300 m | 65/197 m | 100/196/366 s | 0,343 / 0,979 / 17 min | 16 |
| b | linha + caixa 1000 m | 65/197 m | 102/198/365 s | 0,343 / 0,979 / 15 min | 22 |
| b | linha + caixa 1000 m + sondas 1/2 (adotada) | 65/196 m | 94/176/291 s | 0,343 / 0,979 / 15 min | 73 |

O que isso mostra:

- Só a linha pedida piora o ETA em 8 a 55 s no p90.
  O modelo de ritmo tem um fator da frota inteira, que precisa de muitos ônibus; com 20 ônibus ele erra.
- As sondas (um em dois ônibus com linha, de qualquer linha) devolvem esse fator: o ETA fica igual ou melhor que o da frota inteira nas duas gravações.
- A caixa de 300 m deixa entrar menos candidatos e sobe o falso positivo (a: 22 contra 16 min; b: 17 contra 15); com 1000 m volta ao da frota inteira.
- Restringir os candidatos da inferência às linhas pedidas (`candidateLines`) dá cobertura alta e 14.240 (a) e 5.216 (b) minutos de falso positivo: rejeitado.
  O motor continua considerando toda linha perto do ônibus, e o mapa mostra só as pedidas.
- Sondas de 1 em 4 ou 1 em 8 deram resultados ruidosos e inconsistentes entre as gravações.
- Diferenças restantes de 1 m na posição p90 (b: 196 contra 195) e de 0,002 a 0,006 na cobertura e no acerto estão dentro do ruído de amostra, com um n diferente.

A troca: as sondas são cerca de dois terços dos bytes do feed (cerca de 100 ônibus por pedido em vez de 25 a 30).
Sem elas o feed de uma linha cairia, por estimativa proporcional ao número de ônibus, para perto de 1,2 kB por pedido, mas o ETA pioraria; precisão vem antes de dados, então as sondas ficam.

O ratchet de precisão do motor (`engine.*` em `.perf/baselines.json`) mede a frota inteira e não mudou: o motor só ganhou o parâmetro opcional `candidateLines`, usado apenas na avaliação.

## Riscos abertos

- **Sem deploy real no Cloudflare.** O handler é o mesmo do proxy de desenvolvimento e passa nos mesmos testes, mas o comportamento do Cache API, do ETag e do gzip na borda do Cloudflare não foi observado.
- **Ciclo da fonte.** A fonte atualiza a cada cerca de 15,8 s, não 30 s como diz `AGENTS.md`; o cliente acompanha o ciclo real, então faz cerca de 23 a 25 pedidos por 5 minutos fora da economia.
- **Sondas custam bytes.** São o maior custo do feed por subconjunto (seção anterior).
- **Linha provável demora depois de trocar de tela.** Um ônibus sem linha só ganha uma linha provável depois de algumas posições; ao abrir uma linha nova, os inferidos dela aparecem com atraso.
- **Detector da convenção de rumo** vê menos ônibus por pedido do que antes.
- **Fontes fora do precache.** Quem abre uma tela nova offline pela primeira vez vê a fonte do sistema ali.
- **Busca por carro** com um número digitado ainda pede a frota inteira enquanto o campo estiver assim.
- **Save-Data no servidor.** O servidor não lê o cabeçalho; o cliente lê o mesmo sinal em `navigator.connection.saveData`, que não existe no Safari e no Firefox, onde só o botão liga o modo.
