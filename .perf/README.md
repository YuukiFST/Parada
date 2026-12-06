# `.perf/` — ratchet de desempenho do Parada

Uma linha de base commitada (`baselines.json`) e um comando que mede o app de novo e reprova quando
uma métrica piora além da tolerância dela. Modelado no ratchet do toolkit (decisão 0048), com as
métricas deste produto: bytes do build, carregamento em celular lento, fluidez do mapa com 450
ônibus, a precisão do motor e os dados móveis de uma sessão de passageiro.

## Comandos

| comando                                     | o que faz                                                                                            |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `pnpm perf`                                 | mede 5 rodadas e imprime mediana [mín–máx] de cada métrica; não compara nada                         |
| `pnpm perf --check`                         | mede 5 rodadas e compara com `baselines.json`; sai com 1 se alguma métrica piorou além da tolerância |
| `pnpm perf --update`                        | mede 5 rodadas e reescreve `baselines.json` com elas (mediana, faixa e tolerância de cada métrica)   |
| `--rounds N`                                | outro número de rodadas (a linha de base commitada usa 5)                                            |
| `--only build,load,ttu,runtime,engine,data` | só esses grupos; um `--update` parcial mantém os outros na linha de base                             |

Saídas: 0 passou, 1 regressão, 2 erro de medida ou de uso. As amostras da última execução ficam em
`.perf/runs/latest.json` (fora do git). Uma execução completa leva cerca de 8 minutos: as rodadas,
e depois o grupo `data` uma vez, com doze sessões de 5 minutos lado a lado.

## Quando rodar

- Antes de abrir um PR que mexe em dependência, build, mapa, estado ou motor: `pnpm perf --check`.
- A piora é intencional (uma função nova que custa bytes, por exemplo): diga no PR quanto custou e
  rode `pnpm perf --update` no mesmo commit. A linha de base só anda para trás com esse aceite.
- Uma melhora não sobe a linha de base sozinha: rode `--update` para travar o ganho.

## Métricas

| grupo   | métrica                                               | como é medida                                                                                                                                                                                                                                                        |
| ------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| build   | `entry_js_bytes`, `entry_js_gzip_bytes`               | o chunk de entrada que o `index.html` carrega, cru e em gzip -9                                                                                                                                                                                                      |
| build   | `app_js_gzip_bytes`                                   | todo JS do app fora do chunk do mapa (controller + MapLibre e o worker dele)                                                                                                                                                                                         |
| build   | `map_js_gzip_bytes`                                   | o chunk do mapa, que só carrega quando o mapa monta                                                                                                                                                                                                                  |
| build   | `css_gzip_bytes`, `network_json_gzip_bytes`           | todo CSS; `data/network.json`                                                                                                                                                                                                                                        |
| build   | `precache_bytes`, `precache_entries`                  | o que o service worker baixa na instalação (manifesto do `sw.js`)                                                                                                                                                                                                    |
| load    | `<perfil>.shell_ms`                                   | marca `parada:shell-visible`: primeiro quadro depois de o app desenhar o painel                                                                                                                                                                                      |
| load    | `<perfil>.interactive_ms`                             | marca `parada:panel-interactive`: primeira renderização do painel com a rede de linhas carregada                                                                                                                                                                     |
| load    | `<perfil>.vehicles_ms`                                | marca `parada:vehicles-drawn`: primeiro quadro desenhado com a frota (não vazia) carregada na fonte `parada-veh`                                                                                                                                                     |
| load    | `requests_to_shell`                                   | requisições iniciadas até o painel aparecer, o documento incluído                                                                                                                                                                                                    |
| ttu     | `first_panel_ms`, `search_ms`                         | tempo até usar, CPU 4× e 4G lento, primeira visita sem favoritas: primeiro quadro com o conteúdo do painel; "604" digitado em Linhas no quadro em que o campo aparece, até o primeiro resultado desenhado. Só registradas (`record: true`), sem catraca até a fase 2 |
| runtime | `longtasks_count`, `longtasks_ms`                     | tarefas longas (> 50 ms) durante 10 s de arrastar e dar zoom no mapa com 450 ônibus das fakes                                                                                                                                                                        |
| runtime | `frame_gap_p95_ms`                                    | p95 do intervalo entre quadros nesses 10 s                                                                                                                                                                                                                           |
| runtime | `heap_load_mb`, `heap_journey_mb`                     | heap JS usado depois de um GC forçado, ao fim do carregamento e ao fim dos 10 s                                                                                                                                                                                      |
| engine  | `position_p50_m`, `position_p90_m`                    | erro de posição na hora de desenhar, ônibus com trajeto, terço final da gravação (`scripts/eval/replay.ts`)                                                                                                                                                          |
| engine  | `eta_2min_p90_s`, `eta_5min_p90_s`, `eta_10min_p90_s` | erro absoluto do ETA p90, terço final da gravação                                                                                                                                                                                                                    |
| engine  | `sim_*`                                               | as mesmas medidas no simulador determinístico (`vitest run src/engine`)                                                                                                                                                                                              |
| engine  | `vitest_failed`, `views_450_ms`                       | testes do motor que falham; `views()` com 450 ônibus                                                                                                                                                                                                                 |
| engine  | `inv_<a\|b>.*`                                        | invariantes que o passageiro vê, em cada gravação de `fixtures/live/` (tabela abaixo)                                                                                                                                                                                |
| data    | `<sessão>.bytes`, `<sessão>.requests`                 | bytes e requisições para a origem do app numa sessão de 5 minutos (seção "Grupo data")                                                                                                                                                                               |

### Invariantes de precisão (`engine.inv_*`)

Lidas do bloco `invariants` de `node scripts/eval/replay.ts <gravação> --json`
(`scripts/eval/invariants.ts`), para as duas gravações listadas em `INVARIANT_RECORDINGS`
(`metrics.mjs`): `a` = `fixtures/live/vehicles-2026-12-05.ndjson` (45 min),
`b` = `fixtures/live/vehicles-2026-12-05-b.ndjson` (30 min). Todas são "menor é melhor" e
determinísticas (tolerância 0): qualquer piora reprova o `--check`. Frações em porcentagem, para o
arredondamento de 0,01 do ratchet não zerá-las.

| métrica                        | campo do relatório                 | o que conta                                                                        |
| ------------------------------ | ---------------------------------- | ---------------------------------------------------------------------------------- |
| `reverse_steps`                | `reverse.steps`                    | amostras em que o ônibus desenhado anda para trás no mesmo trajeto (> 2 m)         |
| `heading_matched_share90_pct`  | `heading.matched.share90`          | % de amostras no trajeto com o ônibus virado mais de 90° do deslocamento real      |
| `wrong_direction_share_pct`    | `wrong_direction.share`            | % do tempo de ônibus mostrado "no trajeto" no sentido contrário ao movimento       |
| `wrong_direction_switch_p90_s` | `wrong_direction.switch_p90_s`     | p90 dos segundos entre a primeira posição que mostra o sentido errado e a correção |
| `held_while_wrong`             | `wrong_direction.held_while_wrong` | amostras com o ônibus congelado no trajeto errado depois de a prova já ter chegado |
| `off_route_share_pct`          | `off_route.share`                  | % de amostras desenhadas a mais de 75 m do trajeto com as posições a até 30 m dele |
| `far_share_pct`                | `far.share`                        | % de amostras desenhadas a mais de 500 m de onde o ônibus estava                   |

Uma gravação nova entra em `INVARIANT_RECORDINGS` com um `--update` no mesmo PR; um campo que
faltar no relatório é erro de medida, nunca zero.

Perfis de rede (`load.*`), sempre com a CPU 4× mais lenta (DevTools `setCPUThrottlingRate`), tela de
390×844:

| perfil        | descida    | subida     | latência |
| ------------- | ---------- | ---------- | -------- |
| `unthrottled` | sem limite | sem limite | —        |
| `10mbit`      | 10 Mbit/s  | 5 Mbit/s   | 40 ms    |
| `1_6mbit`     | 1,6 Mbit/s | 750 kbit/s | 150 ms   |

## Condições da medida

- Build de produção novo a cada rodada, em `.perf/.dist` (nunca o `dist/` de quem trabalha), servido
  por `measure/server.mjs` com gzip, como a CDN serve.
- Carregamento: `/api/vehicles` responde a gravação `e2e/fixtures/vehicles-frame.json` (307 ônibus
  reais), no formato do app e com os horários deslocados para agora: o feed ao vivo nunca é chamado.
- Runtime: um segundo build, só de medida, em `.perf/.dist-fakes`, com as fakes compiladas
  (`VITE_PARADA_FAKES=1`, ver `src/state/deps.ts`), aberto em `?fake=1&frota=450`; a medida confere que
  o app acompanha 450 ônibus antes de começar. O build de produção continua sem as fakes: o
  `measure/build.mjs` falha se o texto de uma linha fake aparecer no JS dele. A rede das fakes é
  pequena (5 linhas), então o heap do runtime não mede a memória da rede real.
- Os tempos de carregamento são as marcas `performance.mark` do próprio app (`src/state/marks.ts`),
  lidas com `performance.getEntriesByName`; nada é interceptado na página.
- O mapa de fundo da OpenFreeMap é trocado por um estilo de uma camada só
  (`e2e/support/network.ts`): os números cobrem as camadas do app (ônibus, pontos, trajetos), não os
  blocos de terceiros.
- Service worker bloqueado nas medidas de carregamento: todo número é de primeira visita, e o
  limitador de rede do DevTools não alcança o que o service worker baixa.
- O motor é medido pelos relatórios que ele já imprime: `scripts/eval/replay.ts --json` (campos
  lidos pelo caminho; um campo que faltar dá erro em vez de zero) e o texto do `vitest run
src/engine` (linhas lidas pelo rótulo, com a mesma regra).

## Grupo data

Quanto um passageiro baixa (`measure/data.mjs`; desenho e números em `docs/dados-moveis.md`).

- Um build de produção à parte, em `.perf/.dist-data`, servido por `measure/server.mjs` com os
  cabeçalhos de cache e os 304 de `public/_headers`.
- `/api/vehicles` é o handler do próprio app (`src/realtime/proxy.ts`) alimentado por uma gravação da
  frota real (`fixtures/live`, cerca de 310 ônibus), quadro a quadro pelo `updatedAt` e no tempo
  real: o subconjunto, o formato compacto e o ETag são os de produção.
  `PARADA_PERF_PROXY=<arquivo>` troca o módulo do handler, para medir uma versão antiga dele.
- Doze sessões de 5 minutos em contextos próprios, lado a lado: fria sem favoritas, quente sem
  favoritas (as duas abrem em Linhas desde as cinco abas), quente com 2 favoritas (711 e 609B, abre
  em Favoritos), a aba Linhas, a aba Pontos, a categoria "Saúde", um lugar (Shopping Barão), uma
  linha (605), um ponto (Av. Gen. Mello, 66), a linha com "Economia de dados" e as duas de "Como
  chegar". "Quente" abre o app uma vez antes, deixa o service worker instalar
  e guardar a rede, fecha a página e só então conta.
- As duas sessões de "Como chegar" (`trip_warm`, `trip_follow`) rodam com o relógio da página e do
  feed começando numa quarta-feira às 10:00 de Cuiabá (9 de dezembro de 2026, `TRIP_CLOCK`) e andando
  no tempo real: o planejador mostra as mesmas opções e consulta as mesmas linhas a qualquer hora em
  que a medida rode.
- Cada requisição é contada pelo servidor, separada por um cookie (`parada_perf=<sessão>`) que o
  service worker também manda: linha de pedido e cabeçalhos, linha de status, cabeçalhos e corpo
  como enviado (gzip). O detalhe de cada requisição fica em `.perf/runs/data-latest.json`.
- Nada é roteado pelo Playwright, porque o roteamento desliga o cache HTTP do Chromium, e o cache HTTP
  é parte do que um passageiro que volta deixa de baixar. O host do mapa de fundo não resolve
  (regra de resolução do Chromium): os blocos de terceiros ficam fora dos números.
- Bytes não dependem da máquina, mas o ciclo da gravação faz o número de pedidos variar em um ou
  dois por sessão: os pisos são 3000 B e 2 requisições (`metrics.mjs`).
- Carregamento e runtime abrem o app com linhas favoritas (`LOAD_FAVS` e `FAKE_FAVS` em
  `measure/browser.mjs`), porque sem favoritas o mapa abre sem ônibus e a marca `parada:vehicles-drawn`
  nunca chegaria.

## Tolerância

Tolerância de cada métrica = maior entre a faixa (máx − mín) das 5 rodadas da linha de base e o piso
dela em `metrics.mjs`. Uma execução regride a métrica quando a mediana dela fica pior que a da linha
de base por mais que a tolerância.

- Bytes e precisão do motor são determinísticos (faixa 0): a tolerância é o piso — 0 byte; 1 m e 1 s,
  a resolução que os relatórios do motor imprimem.
- Tempo, heap e tarefas longas dependem da máquina: a linha de base guarda o ambiente (CPU, núcleos,
  memória, sistema) e, numa máquina diferente, essas métricas aparecem no relatório sem reprovar.
- Esta máquina é dividida com outras sessões de desenvolvimento; a faixa das 5 rodadas já carrega
  esse ruído, e a tolerância cresce com ele. Medir de novo com a máquina livre aperta a tolerância.
