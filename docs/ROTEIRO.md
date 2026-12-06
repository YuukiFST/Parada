# Roteiro do Parada

Plano das ideias para melhorar o Parada em função, precisão, desempenho e recursos novos.
Temas, cores e fontes ficam de fora, a pedido do dono.
Levantamento de 2026-12-06, sobre o commit `3eb63a3`.
A ordem de construção está no fim, em "Ordem recomendada".

## Como ler

- **Custo**: S é até um dia de trabalho, M é de dois a cinco dias, L é mais de uma semana.
- **Hipótese** marca o que não foi medido nem lido numa fonte.
- **Medido aqui** marca uma conta feita neste levantamento, sobre `public/data/` e `fixtures/live/`, com scripts descartáveis que não ficaram no repositório.
- **Decisão do dono** marca dependência nova, dado pessoal num servidor, conta em serviço ou contato externo.
- Toda ideia respeita custo zero e as invariantes de precisão de `AGENTS.md`.
- Pela regra do projeto, a prova de cada ideia é uma catraca, um replay, um teste de regressão ou um e2e, nunca um teste de unidade novo.

## O que o levantamento achou de novo

Seis achados mudam a ordem das prioridades, e os quatro primeiros são defeitos pequenos de consertar.

| # | Achado | Base | Ideia |
| --- | --- | --- | --- |
| 1 | No Android, "Me avise" quase nunca mostra uma notificação do sistema, mesmo com permissão. O código usa `new Notification()`, que lança erro em quase todo navegador de celular, e cai para vibração e aviso na tela. | `src/state/notify.ts:152-165`; MDN, construtor `Notification` | A1 |
| 2 | O proxy supõe que a fonte atualiza a cada 30 s, mas ela atualiza a cada 15,9 s. Na simulação, 15 % a 30 % das respostas saem uma atualização atrasadas. | `src/realtime/proxy.ts:81-83`; medido aqui nas três gravações | P1 |
| 3 | 133 partidas da tabela têm duração com 24 h a mais, e 113 partidas caem depois das 28:00. Só o planejador corrige; quadro de horários, ponto, Linhas e motor leem o valor errado. | `src/plan/router-time.ts:59-67`; medido aqui em `schedules.json` | P2 |
| 4 | Em 148 de 29.722 posições com linha e trajeto, o trajeto informado pertence a outra linha. O motor usa o trajeto sem conferir. Os ids de trajeto vão de 0 a 270, o que sugere numeração por ordem de carga, que poderia mudar num GTFS novo (hipótese). | `src/engine/engine.ts:196`; medido aqui nas gravações do dia | P3 |
| 5 | O 304 de `/api/vehicles` só acontece quando o cliente pergunta antes da hora, porque o corpo leva o `updatedAt`. Uma linha parada baixa tudo de novo a cada ciclo. | `src/realtime/subset.ts:205` | M1 |
| 6 | Ligar o Workers Caching não aumenta a cota: acertos de cache são cobrados como pedidos, e os arquivos estáticos deixam de ser grátis. | Documentação do Cloudflare, lida em 2026-12-06 | "O que eu não faria" |

Um número do pedido não foi confirmado.
`load.1_6mbit.vehicles_ms` é 4.786 ms na linha de base dos quatro últimos commits, então o ganho de 37 ms não está gravado.
A piora que está registrada é a da fase 1, de 4.564 para 4.786 ms (`docs/design/review/r4-integracao.md`).

---

## 1. Precisão

Ponto de partida, em `.perf/baselines.json`: posição p50/p90 de 71/200 m; ETA p90 de 85, 158 e 235 s a 2, 5 e 10 min.
Todas as gravações somam 90 minutos de um único sábado.

### P1. Alinhar o proxy ao ciclo real da fonte

- **Ganho:** menos passageiros recebem uma posição 16 s mais velha que a disponível.
- **Como:** em `src/realtime/proxy.ts`, trocar `periodMs` de 30.000 para 15.900 e `ttlMs` de 10.000 para 20.000.
  Depois, aprender o período no proxy com `estimatePeriod` (`src/realtime/feed.ts:168`), para o valor não ficar preso se a fonte mudar.
- **Medido aqui:** chegadas aleatórias, um só cache, gravação `a`.

| Pedidos por min | Respostas atrasadas, hoje → proposto | Buscas na fonte por hora, hoje → proposto |
| --- | --- | --- |
| 6 | 15,4 % → 0,7 % | 181 → 184 |
| 30 | 30,3 % → 1,1 % | 303 → 238 |
| 120 | 28,2 % → 2,4 % | 341 → 263 |

- Clientes já sincronizados sofrem menos que a simulação, porque perguntam logo depois da atualização.
- **Custo:** S.
- **Risco:** se a fonte atrasar, o proxy confere de novo a cada 2 s; limitar a três conferências por ciclo.
- **Prova:** teste de regressão "um pedido logo depois da atualização da fonte não recebe a cópia anterior".
- **Depende de:** nada.

### P2. Corrigir as 24 h a mais da tabela num lugar só

- **Ganho:** somem horários falsos no quadro da linha, no ponto e na faixa de funcionamento de Linhas.
  Exemplo: a linha 380 tem no sábado uma partida às 32:02 com 1.489 min, que são 08:02 e 49 min.
- **Como:** mover a regra de `src/plan/router-time.ts` para `buildSchedules` em `scripts/network.ts`, e aplicá-la também em `src/data/codec.ts` ao decodificar, para valer antes do próximo `pnpm network`.
  Reordenar as partidas depois da correção, porque `Inferrer` faz busca binária em `depSecs`.
  Uma partida às 24:30 continua 24:30; só a duração perde 1.440 min.
- **Custo:** S.
- **Risco:** muda a evidência de tabela do motor; `infer_night_*` não pode piorar.
- **Prova:** regressão "nenhuma viagem programada dura mais de 24 h nem sai depois das 28:00" sobre os dados publicados, e a catraca do motor.
- **Depende de:** nada.

### P3. Conferir se o trajeto informado é da linha informada

- **Ganho:** um ônibus não é desenhado nem previsto no trajeto de outra linha.
- **Como:** em `applyFix` (`src/engine/engine.ts:196`), quando `fix.lineId` existe e difere do `lineId` do trajeto, descartar o trajeto e deixar a inferência escolher dentro da linha informada, caminho que já existe.
  Linhas com o mesmo número público (409, 706, A07) contam como iguais.
  Contar a fração de divergências por sessão; acima de 5 %, tratar a rede como desatualizada (ver F2).
- **Custo:** S.
- **Risco:** nas 148 posições não se sabe qual campo está certo; comparar as duas leituras pela distância ao traçado antes de escolher.
- **Prova:** `scripts/eval/replay.ts` sem piora, e um replay com os ids embaralhados em que nenhum ônibus aparece em linha errada.
- **Depende de:** nada.

### P4. Gravar a frota por vários dias

- **Ganho:** nenhum direto; é o que permite calibrar e provar P5 a P10, R1 e Q1.
- **Como:** usar `scripts/eval/record.ts` com rotação por hora e gravação enxuta por `slimUpstream`, guardando também `delay`, `tripId` e `nextStop`.
  Primeira meta: uma terça, uma sexta, um sábado, um domingo e duas noites, das 16h às 24h.
  A noite responde a que horas a fonte para de informar a linha, o que hoje é desconhecido (`docs/precisao-linha-nao-informada.md`).
  Lugar: o computador do dono.
  O GitHub Actions é grátis em repositório público, com 6 h por job, mas é preciso ler os termos de uso antes de rodar um coletor contínuo nele.
  As gravações brutas ficam fora do git; entram só recortes pequenos para as catracas.
- **Custo:** S para o script, mais uma semana de espera.
- **Risco:** um pedido a cada 16 s na fonte, o mesmo ritmo de um passageiro.
- **Prova:** cobertura de pelo menos 95 % dos ciclos de cada janela.
- **Depende de:** X2, uma máquina ligada.

### P5. Perfil de ritmo por trecho e hora, entregue pronto

- **Ganho:** previsão boa desde o primeiro minuto, inclusive no pico, e menos bytes por consulta.
  Hoje cada aparelho aprende sozinho e começa pela duração mediana da tabela.
- **Como:** `scripts/pace.ts` passa as gravações por `SpeedModel` e gera `public/data/pace.json`: ritmo por trecho de 400 m e faixa (manhã, entrepico, tarde, noite, fim de semana), como razão sobre a tabela, em um byte por valor.
  A rede tem 19.504 trechos de 200 m (medido aqui), logo cerca de 49 mil valores em 5 faixas; alvo de até 40 kB comprimidos.
  Publicar só trechos com 5 passagens ou mais.
  `setPacePrior` em `src/engine` passa a aceitar ritmo por trecho.
  Baixar junto com a primeira linha ou ponto aberto, nunca na abertura do app.
- **Custo:** L.
- **Risco:** até 40 kB por versão; um perfil velho erra mais que a tabela, então leva validade e peso decrescente.
- **Prova:** `eta_*_p90_s` em dias fora do ajuste, com ganho de pelo menos 15 % a 10 min; sem isso, não publicar.
- **Depende de:** P4.

### P6. Mostrar a faixa medida, não só o nível de confiança

- **Ganho:** "6 a 9 min" diz mais que "8 min, aproximada", e o passageiro decide se corre.
- **Como:** medir no replay o erro com sinal por horizonte, idade da posição e linha informada ou inferida.
  Guardar p10 e p90 numa tabela em `src/engine/eta.ts`, expostos como campos opcionais de `Arrival` (contrato do líder em `src/core/types.ts`).
  `Eta` mostra a faixa a partir de 5 min.
  `router-live.ts` usa a mesma tabela no lugar de ±(40 s + 33 %).
- **Custo:** M.
- **Risco:** faixa larga ocupa espaço em 320 px.
- **Prova:** catraca `engine.eta_coverage_pct`: de 75 % a 85 % das chegadas dentro da faixa, em dia fora do ajuste.
- **Depende de:** P4.

### P7. Tirar previsão ao vivo de ônibus mudo

- **Ganho:** some a chegada que nunca chega.
  O motor lista ônibus com posição de até 600 s (`ARRIVAL_MAX_AGE_S`), embora pare de movê-los bem antes.
- **Como:** medir no replay o erro do ETA por idade, de 90 a 600 s.
  Se confirmar, baixar o limite para 180 s, o mesmo de `STALE_AFTER_S`, e mostrar "sem sinal há 4 min" sem minutos de chegada.
  Separar também os mudos da contagem "em operação" (`lineCounts`, `src/state/app.ts`), como o plano de 2026-12-05 previa.
- **Custo:** S.
- **Risco:** ônibus com falha curta some e volta; manter a linha da lista, só sem o número.
- **Prova:** e2e "um ônibus sem sinal há 4 min não tem minutos de chegada".
- **Depende de:** nada.

### P8. Inferência noturna além de 58,6 %

- **Ganho:** menos linhas com "nenhum ônibus localizado" quando há um na rua.
- **Como:** três passos, cada um medido sozinho em `scripts/eval/linha.ts`.
  1. **Memória que desconfia.** Guardar em `src/realtime/memoria.ts` as duas últimas linhas de cada carro e a hora de cada uma.
     Com duas linhas no dia, dividir o bônus; com duas viagens inferidas que contradizem a memória, zerá-lo.
     Ataca o carro 4016, que rodou 525B e ficou em 525.
  2. **Exclusão entre ônibus.** Dois ônibus não fazem a mesma partida.
     Atribuir partidas a ônibus em conjunto, por custo, usando atraso e posição.
     Como muitas viagens rodam de 30 a 80 min fora da tabela, o peso continua leve.
  3. **Garagem e terminal.** Aprender onde os carros ficam parados e não pontuar movimento ali.
- **Custo:** M no passo 1, L no 2, S no 3.
- **Risco:** linha errada é pior que linha nenhuma; o teto de 1,68 % de erro não sobe.
- **Prova:** `infer_night_same_line_pct` medido em noites que não serviram para ajuste.
  A meta de 70 % só volta depois de saber quanto vale 58,6 % em outra noite.
- **Depende de:** P4; X1 tornaria quase tudo isto desnecessário.

### P9. Memória de linhas que não some

- **Ganho:** à noite, quem cai num data center frio tem 29,7 % de acerto, em vez de 58,6 %.
- **Como:** hoje a tabela vive no Cache API, separada por data center e sujeita a descarte.
  Guardá-la num Durable Object com SQLite, disponível no plano gratuito, com uma gravação a cada 5 min (288 por dia, de 100.000).
  `/api/memoria` lê do objeto e mantém o Cache API na frente.
  Corrigir junto o ETag, que muda a cada segundo porque o corpo leva `t`; calculá-lo só sobre as linhas.
- **Custo:** M.
- **Risco:** outra peça no servidor; falha no objeto cai no comportamento atual.
- **Prova:** depois de publicar, `/api/memoria` de duas redes distintas traz tamanho parecido às 23h.
- **Depende de:** C1.

### P10. Consertar traçados e pontos com o rastro dos ônibus

- **Ganho:** previsão certa onde o cadastro da MTU erra: 20 trajetos suspeitos por pontos fora do traçado e mais 5 conhecidos.
- **Como:** `scripts/shapes-audit.ts` acumula posições de ônibus com linha informada e lista os trechos em que pelo menos 10 viagens passam a mais de 40 m do traçado, pelo mesmo caminho.
  As correções aprovadas vão para `scripts/network-fixes.json`, que o `pnpm network` aplica com a assinatura do traçado original, para perder efeito se a MTU corrigir.
- **Custo:** L.
- **Risco:** um desvio de obra vira traçado permanente; exigir dias diferentes e revisão humana.
- **Prova:** queda de `off_route_share_pct` e de trajetos suspeitos, sem piora nos demais.
- **Depende de:** P4.

### P11. Horário estimado melhor nos pontos do meio

- **Ganho:** o "programado" fora do primeiro ponto deixa de supor velocidade constante (`src/state/schedule.ts`).
- **Como:** primeiro, conferir se `/stops/{id}/arrivals` da MTU devolve horário por ponto para viagens sem ônibus; há amostra em `fixtures/gtfs/mapamtu/`.
  Se devolver, amostrar no build e guardar a fração de tempo por ponto de cada trajeto.
  Se não, usar as frações de P5.
- **Custo:** M.
- **Risco:** cerca de 3 mil pedidos extras por rede, meia hora no ritmo atual; continua "estimado".
- **Prova:** erro entre passagem observada e programada, por ponto, antes e depois.
- **Depende de:** P4 para medir.

### P12. Verdade de campo

- **Ganho:** saber o erro que o passageiro sente.
  O replay compara o motor com o próprio GPS atrasado, nunca com o ônibus no ponto.
- **Como:** tela `?diag=chegada`, no molde de `src/ui/location/Diag.tsx`.
  A pessoa escolhe ponto e linha e toca "chegou agora"; o aparelho guarda as previsões mostradas aos 10, 5 e 2 min e exporta um JSON.
  `scripts/eval/campo.ts` calcula o erro com sinal.
- **Custo:** S.
- **Risco:** amostra pequena; nada sai do aparelho sem a pessoa copiar.
- **Prova:** 50 chegadas, em três linhas e dois horários, registradas em `docs/EVIDENCIAS.md`.
- **Depende de:** X5.

---

## 2. Planejar viagem

Outro agente está corrigindo a opção única do trajeto do dono.
As ideias abaixo partem de uma lista que já traz várias opções.

### V1. "Sair às" e "Chegar até"

- **Ganho:** planejar a ida ao trabalho na noite anterior e saber a que horas sair para não se atrasar.
- **Como:** "Sair às" só precisa de `departAtMs`, que `planTrips` já aceita; `planOnce` passa a receber a hora e, no futuro, não usa ônibus ao vivo.
  "Chegar até" testa partidas de 10 em 10 min nas três horas anteriores e fica com a mais tardia cujo pior caso ainda chega a tempo.
  São 18 consultas de cerca de 1 ms no desktop; no celular, fatiar para não travar.
  URL: `&sair=2026-12-07T06:30` ou `&chegar=…`, em `src/state/url.ts`.
  Toda partida aparece como `Planned`, e a duração, como faixa.
- **Custo:** M.
- **Risco:** a tabela erra até 12 min por lado; "chegar até" precisa usar o fim da faixa.
- **Prova:** e2e com relógio fixo: "chegar até 08:00" só lista opções cujo fim da faixa é até 08:00.
- **Depende de:** P2; F3 para feriados.

### V2. Trajetos salvos

- **Ganho:** abrir o app e ver, sem digitar, quando sair para o trabalho.
- **Como:** "Salvar trajeto" guarda origem, destino e até três opções (`optionKey`) em `parada:trajetos`.
  Favoritos mostra um cartão com a melhor opção agora e "Saia em 6 min" ou "Saia às 06:40".
  De manhã o sentido é casa → trabalho; à tarde, o inverso, sempre com um botão para trocar.
  O cartão consulta só as linhas daquele trajeto, e só se estiver visível.
- **Custo:** M.
- **Risco:** soma linhas à consulta de Favoritos; limitar a um cartão ativo.
- **Prova:** e2e de salvar, recarregar e ver o cartão; cenário novo `data.commute`.
- **Depende de:** V1 para horário fixo.

### V3. Duas baldeações quando precisar

- **Ganho:** resposta onde hoje há "sem conexão"; 1 dos 44 pares só existe com duas.
- **Como:** repetir a busca com `maxTransfers: 2` quando não houver opção, ou quando a melhor passar de 75 min e a nova poupar 15 min ou mais.
  O roteador já aceita 2 (`MAX_RIDES`).
- **Custo:** S.
- **Risco:** cada conexão programada soma incerteza; exibir "Conexão estimada" em cada uma.
- **Prova:** `scripts/eval/plan.ts`: Terminal CPA 1 → Pai André ganha opção e os outros pares não mudam.
- **Depende de:** a correção em curso.

### V4. Escolher entre andar menos, baldear menos e chegar antes

- **Ganho:** quem não pode andar 900 m no sol escolhe sem ler a lista toda.
- **Como:** três ordens em `src/state/plan.ts`, com a preferência salva.
  "Andar menos" também muda a busca: `walkReluctance` de 2 para 5 e limite de 400 m, porque só reordenar não cria opções.
  Incluir a opção de descer antes e andar, quando poupar uma baldeação.
- **Custo:** M.
- **Risco:** mais controles na tela; manter numa linha.
- **Prova:** nos 44 pares, "andar menos" reduz a caminhada mediana sem passar de 1,5 vez o tempo.
- **Depende de:** a correção em curso.

### V5. Caminho a pé próprio, sem terceiros

- **Ganho:** distância real mesmo offline e sem enviar a posição.
  Hoje uma em quatro caminhadas é mais de 68 % maior que a reta.
- **Como:** grafo de ruas em células de 1 km², de 2 a 5 kB cada, baixadas só para o trecho aberto, com A* em `src/plan/walk.ts`.
  Numa segunda fase, gravar no build a distância real entre pontos de baldeação próximos, para o roteador não atravessar rio nem rodovia.
- **Custo:** L.
- **Risco:** 2 a 20 kB no primeiro uso; o build pede um extrato `.pbf` e uma ferramenta nova (decisão do dono).
- **Prova:** nos 40 pares medidos, erro p90 até 10 % contra o OSRM.
- **Depende de:** nada; vira urgente se o tráfego incomodar o FOSSGIS.

### V6. Risco da baldeação e plano B

- **Ganho:** saber antes de embarcar que a conexão é apertada e o que fazer se perdê-la.
- **Como:** em `router-live.ts`, comparar a faixa de chegada ao ponto de troca com a próxima partida.
  Mostrar "conexão apertada" quando as faixas se cruzam, e "se perder, o próximo é às 07:25".
  Na viagem acompanhada, recalcular do ponto de troca quando a conexão falhar.
- **Custo:** M.
- **Risco:** não dar probabilidade em porcentagem antes de P6.
- **Prova:** e2e com o segundo ônibus adiantado: o detalhe troca para o próximo.
- **Depende de:** P6 para a faixa.

### V7. Tarifa e integração

- **Ganho:** saber se a segunda passagem é paga.
- **Como:** `public/data/tarifas.json`, mantido à mão, com valor, data, fonte e regra entre Cuiabá e Várzea Grande.
  Mostrar no detalhe com "valor de <data>"; passada a validade, esconder.
- **Custo:** S no código.
- **Risco:** valor errado é pior que nenhum; não publicar sem fonte oficial.
- **Prova:** e2e com tarifa vencida: nada aparece.
- **Depende de:** X6.

### V8. Destinos difíceis

- **Ganho:** aeroporto e rodoviária funcionam na primeira tentativa.
- **Como:** `scripts/places-fixes.json` com ponto de acesso a pé e apelidos por lugar, aplicado por `scripts/places.ts`.
  Para lugares grandes, buscar até 1,5 km sem pedir um toque a mais, dizendo a distância.
- **Custo:** S.
- **Risco:** manutenção manual; limitar a uns 30 lugares.
- **Prova:** aeroporto, rodoviária, UFMT e hospitais em `scripts/eval/plan.ts` com opção direta na primeira busca.
- **Depende de:** nada.

---

## 3. Avisos e segundo plano

O que uma PWA consegue hoje:

| Capacidade | Android (Chrome) | iPhone |
| --- | --- | --- |
| Notificação com o app aberto | Só pelo service worker | Só com o app na Tela de Início |
| Web Push com o app fechado | Sim | Sim, desde o iOS 16.4, só na Tela de Início e após um toque |
| Consultar o feed em segundo plano | Não há garantia; abas escondidas são suspensas | Não |
| Sincronização periódica | App instalado; o navegador escolhe a hora, inútil para "faltam 5 min" | Não |
| Localização com a tela apagada | Não confiável | Não |
| Manter a tela acesa | Sim | Sim; a API é amplamente disponível desde março de 2025 |

### A1. Notificação que funciona no Android

- **Ganho:** "Me avise" e "Desça no próximo ponto" passam a tocar como notificação.
- **Como:** em `notify()` (`src/state/notify.ts`), usar `navigator.serviceWorker.ready` e `registration.showNotification(title, { body, tag, data: { url } })`.
  Dar um limite de 1 s para o `ready` e manter vibração e aviso na tela como reserva.
  O toque deve abrir a tela certa: um pequeno script com `notificationclick`, incluído por `workbox.importScripts`.
- **Custo:** S.
- **Risco:** `notify` vira assíncrona; conferir os três chamadores.
- **Prova:** e2e com permissão concedida e o construtor lançando erro: `registration.getNotifications()` devolve o aviso; depois, um Android real.
- **Depende de:** nada.

### A2. Tela acesa durante viagem e aviso

- **Ganho:** o aviso não morre porque a tela apagou, causa mais provável de falha com o app aberto (hipótese).
- **Como:** pedir `navigator.wakeLock` ao ligar "Acompanhar viagem" ou um aviso, e de novo no `visibilitychange`.
  Opção "Manter a tela acesa", ligada na viagem e oferecida no aviso.
  Parar o mapa enquanto isso, se ele não estiver visível.
- **Custo:** S.
- **Risco:** bateria; soltar ao chegar, ao cancelar e após 60 min.
- **Prova:** e2e com a API simulada: pede ao ligar e solta ao desligar.
- **Depende de:** nada.

### A3. Web Push com cerca virtual

- **Ganho:** aviso com o celular no bolso.
  Segundo reportagens de 2023, o Moovit cobra por alertas de chegada.
- **Como:** o servidor não roda o motor.
  O aparelho calcula onde o ônibus estará quando faltarem N min, já descontado o atraso da fonte, e envia a cerca: linha, trajeto, até 20 coordenadas do trecho e a assinatura de push.
  Um Durable Object guarda o aviso por até 60 min e, só enquanto houver avisos, acorda a cada 16 s, lê a frota do cache e testa a cerca.
  Exige duas posições seguidas avançando, com linha informada.
  O push vai sem conteúdo, o que dispensa criptografia e pede só a assinatura VAPID; o service worker mostra o texto salvo no aparelho.
  O texto diz "O 308 está perto do seu ponto", sem minutos.
- **Conta:** um objeto ativo o dia todo gasta cerca de 10.800 dos 13.000 GB-s gratuitos, e são 5.400 alarmes por dia.
- **Custo:** L.
- **Risco:** 10 ms de CPU por execução e 50 subpedidos limitam os envios por ciclo; testar com 1, 20 e 50 avisos.
  Ponto e assinatura ficam no servidor por até uma hora: decisão do dono e aviso na tela.
- **Prova:** replay da cerca, com 80 % dos disparos a até 2 min do alvo; depois, 20 avisos reais em Android e iPhone.
- **Depende de:** A1, C1, P4.

### A4. Aviso antes do último ônibus

- **Ganho:** não ficar na rua à noite.
- **Como:** no ponto e na viagem, mostrar "última partida programada às 22:42" quando faltar até uma hora, com os dados de `schedules.json`.
  Com o app aberto, oferecer um aviso 15 min antes; com A3, agendar no servidor.
- **Custo:** S sem push.
- **Risco:** a tabela erra; dizer "programada" e nunca "não há mais ônibus" enquanto houver um na rua.
- **Prova:** e2e às 22:00 de um dia útil.
- **Depende de:** P2, F3.

### A5. Dizer ao passageiro o que o aviso consegue

- **Ganho:** ninguém perde o ônibus confiando num aviso que o aparelho não entrega.
- **Como:** em `src/ui/views/stop/Alert.tsx`, texto conforme o caso: iPhone sem instalar, permissão negada, navegador sem suporte.
  Incluir "Testar aviso", que dispara um na hora.
  Ao voltar de segundo plano com um aviso vencido, dizer "O Parada ficou pausado das 07:10 às 07:22 e pode ter perdido o aviso".
- **Custo:** S.
- **Risco:** texto demais; uma frase por estado.
- **Prova:** e2e por estado.
- **Depende de:** A1.

---

## 4. Desempenho em celular fraco

Ponto de partida, com CPU 4 vezes mais lenta e 1,6 Mbit/s: painel em 693 ms, uso em 2.558 ms, ônibus no mapa em 4.786 ms.
O mapa pesa 455.865 B comprimidos, contra 34.975 B da entrada.

### D1. Mapa só quando for visto

- **Ganho:** na primeira visita em rede ruim, lista e previsão não disputam banda com 456 kB de mapa.
- **Como:** com "Economia de dados", ou com `effectiveType` 2G/3G, abrir sem mapa e com o botão "Mostrar mapa (cerca de 0,5 MB)".
  Nos demais casos, montar o mapa só depois de `parada:panel-interactive`.
  Tirar o chunk do mapa do precache em `vite.config.ts` e guardá-lo no primeiro uso; hoje todos o baixam na instalação, inclusive quem economiza.
- **Custo:** M.
- **Risco:** quem nunca abriu o mapa não o tem offline; a tela precisa dizer isso.
- **Prova:** cenário `data.cold_saver` abaixo de 350 kB; `interactive_ms` sem piora.
- **Depende de:** nada.

### D2. Desenhar no ritmo que o olho percebe

- **Ganho:** menos bateria e calor com uma linha aberta.
- **Como:** na linha e no ônibus, `frame()` refaz o GeoJSON a cada quadro (`src/map/controller.ts:898-903`).
  A 40 km/h, no zoom 15, um ônibus anda poucos pixels por segundo.
  Desenhar quando algum ônibus visível andar 0,5 px ou mais, com teto de 20 quadros por segundo e de 4 com bateria baixa.
  Durante gesto ou câmera seguindo, manter o ritmo atual.
  Não chamar `setData` quando nada mudou.
- **Custo:** M.
- **Risco:** movimento aos saltos em zoom alto; o critério em pixels evita isso.
- **Prova:** métrica nova `runtime.idle_line_cpu_ms`, CPU em 30 s com a linha aberta; meta de metade.
- **Depende de:** nada.

### D3. Salvar o modelo aprendido sem travar

- **Ganho:** sem engasgo a cada minuto.
- **Como:** `persistModel` serializa tudo e grava no `localStorage`, de forma síncrona, a cada 60 s.
  Com a rede inteira aprendida, o JSON chega a cerca de 560 kB (medido aqui; sessões curtas ficam bem abaixo).
  Passar para IndexedDB, gravar só os trajetos alterados, com horas em minutos e não em ms, e descartar trechos com mais de 7 dias.
- **Custo:** M.
- **Risco:** gravação assíncrona pode não terminar ao fechar; manter uma a cada 60 s.
- **Prova:** tempo de gravação com modelo cheio e CPU 4 vezes mais lenta, abaixo de 8 ms na thread principal.
- **Depende de:** nada.

### D4. Rede pré-calculada

- **Ganho:** uso mais cedo em celular lento; hoje cada abertura refaz a projeção dos pontos.
- **Como:** gravar `distM` de cada ponto em `network.json` no build, em vez de rodar `projectStops`.
  Decodificar os traçados sob demanda, por trajeto.
  A decodificação leva 17 ms no desktop, ou cerca de 70 ms com CPU 4 vezes mais lenta (estimativa).
- **Custo:** M.
- **Risco:** mais bytes no arquivo, talvez 10 kB; se passar de 5 kB, não compensa pela regra de dados.
- **Prova:** `interactive_ms` melhora mais que a tolerância, e `network_json_gzip_bytes` sobe até 5 kB.
- **Depende de:** nada; medir a fração real antes.

### D5. Explicar e recuperar a piora da fase 1

- **Ganho:** ônibus no mapa até 0,2 s antes.
- **Como:** gravar traços em `e62b56f` e no commit anterior, com o chrome-devtools-axi, e comparar a fila de rede.
  Os pedidos até o painel foram de 6 para 13.
  Testar juntar os chunks da primeira tela em um por aba, e `modulepreload` só para a aba que vai abrir.
- **Custo:** M.
- **Risco:** juntar demais aumenta a entrada; o orçamento de 45.000 B continua.
- **Prova:** `load.1_6mbit.vehicles_ms` até 4.600 e `requests_to_shell` até 9.
- **Depende de:** nada.

### D6. Mapa mais leve

- **Ganho:** menos trabalho de GPU e menos blocos baixados.
- **Como:** em `muteStyle` (`src/map/basemap.ts`), remover camadas que não ajudam quem espera ônibus: prédios, uso do solo fino, escudos de rodovia.
  Limitar o cache de blocos e testar `pixelRatio` 1,5 em aparelhos com até 2 GB de memória.
  Avaliar um build menor do MapLibre (hipótese: pode não haver suporte oficial).
- **Custo:** S para as camadas, L para o build próprio.
- **Risco:** perder referências como praças e rios; manter nomes de ruas e bairros.
- **Prova:** medir com blocos reais gravados, porque as catracas usam um estilo vazio.
- **Depende de:** Q3.

### D7. Planejador menor

- **Ganho:** primeira viagem planejada mais rápida em rede ruim; o chunk tem 24.061 B.
- **Como:** separar o detalhe, o acompanhamento e o seletor de endereço da lista de opções.
  O `StopFirst` fica, porque separá-lo já foi avaliado e rejeitado.
- **Custo:** S.
- **Risco:** um pedido a mais ao abrir o detalhe; buscá-lo assim que a lista aparecer.
- **Prova:** `plan_js_gzip_bytes` até 18.000, sem piora em `data.trip_warm`.
- **Depende de:** a correção em curso, que mexe no mesmo chunk.

---

## 5. Dados móveis

Uma linha aberta gasta 81.845 B em 5 min; com economia, 19.890 B.
As sondas são cerca de dois terços do feed.

### M1. Enviar só o que mudou

- **Ganho:** cerca de 40 % menos bytes de feed de dia e mais à noite (estimativa).
  A cada atualização, só 62 %, 53 % e 31 % dos ônibus têm posição nova, nas três gravações (medido aqui).
- **Como:** o cliente manda `desde=<updatedAt>`.
  Se o proxy ainda tem aquela versão, responde só as linhas alteradas e a lista de ids que saíram; senão, manda tudo.
  Guardar as 4 últimas versões na memória do isolate e no Cache API.
  Sem mudança, a resposta traz só o novo `updatedAt`, com menos de 100 B.
- **Custo:** M.
- **Risco:** estado errado no cliente; mandar a contagem total e pedir tudo se não bater.
- **Prova:** replay com perda de 10 % das respostas, em que o estado final é igual ao da resposta completa; `data.line.bytes` cai.
- **Depende de:** P1.

### M2. Sondas menores

- **Ganho:** até metade do custo das sondas.
- **Como:** uma sonda só precisa de id, posição, hora e trajeto; hoje leva também número do carro, número da linha, rumo, velocidade e sentido.
  Criar uma lista separada no formato compacto.
  Depois de P5, testar de novo sem sondas, já que o fator de frota compensa a falta de um ritmo bom.
- **Custo:** S para o formato.
- **Risco:** velocidade e rumo alimentam o motor; medir antes de tirar.
- **Prova:** `scripts/eval/subset.ts` sem piora de ETA.
- **Depende de:** nada; a remoção depende de P5.

### M3. Consultar conforme a urgência

- **Ganho:** menos dados, bateria e cota quando o ônibus está longe.
- **Como:** no ponto, se o próximo ônibus está a mais de 15 min, consultar a cada duas atualizações; abaixo de 5 min, sempre.
  Na linha e no ônibus com o mapa visível, manter o ritmo.
  Regra em `src/realtime/feed.ts`, ao lado do piso da economia.
- **Custo:** S.
- **Risco:** idade maior da posição; o ETA aos 10 min não pode piorar mais que 5 s.
- **Prova:** replay com cadência variável; `data.stop.requests` cai.
- **Depende de:** nada.

### M4. Corredor no lugar da caixa

- **Ganho:** menos ônibus sem linha por pedido, sobretudo em linhas diagonais.
- **Como:** trocar a caixa por até 6 caixas menores ao longo do traçado (`lineBox`, `src/state/interest.ts`), com a mesma margem.
  O formato `bbox` já aceita várias; conferir `MAX_BOXES` em pontos com muitas linhas.
- **Custo:** S.
- **Risco:** URL maior, que também é dado enviado; medir o saldo.
- **Prova:** `scripts/eval/subset.ts` com o mesmo falso positivo e menos ônibus por pedido.
- **Depende de:** nada.

### M5. Primeira visita abaixo de 600 kB

- **Ganho:** experimentar o app custa menos; hoje são 814.273 B.
- **Como:** somar D1; baixar a Geist Mono (23 kB) só quando a tela tiver horário, e não na primeira lista.
  Guardar as telas (cerca de 45 kB) após 30 s de uso ou na segunda visita.
  Mover a faixa de funcionamento de cada linha para `network.json`, para Linhas não baixar `schedules.json`.
- **Custo:** M.
- **Risco:** telas nunca abertas não funcionam offline após uma visita curta.
- **Prova:** `data.cold_nofav.bytes` até 600.000.
- **Depende de:** D1.

### M6. Medir e mostrar o gasto real

- **Ganho:** o passageiro vê "Hoje: 1,2 MB", e o projeto enxerga os blocos do mapa, que hoje nenhuma medida conta.
- **Como:** somar `transferSize` do `PerformanceObserver` por dia, no aparelho, e mostrar em Ajustes.
  A OpenFreeMap pode não liberar o tamanho (`Timing-Allow-Origin`, não verificado); nesse caso, dizer "sem contar o mapa".
- **Custo:** S.
- **Risco:** número parcial apresentado como total.
- **Prova:** diferença de até 5 % contra o servidor de `.perf`.
- **Depende de:** nada.

---

## 6. Offline e resiliência

### O1. Última posição conhecida ao abrir sem rede

- **Ganho:** ao perder o sinal, ver "há 4 min o 604 estava na Av. Fernando Corrêa".
- **Como:** guardar em IndexedDB o último recorte, por até 15 min, e mostrá-lo como `stale`, com idade e sem `Eta`.
- **Custo:** S.
- **Risco:** parecer ao vivo; usar só o estado mudo que já existe.
- **Prova:** e2e offline: ônibus com idade e nenhum `.eta`.
- **Depende de:** P7.

### O2. Dizer a causa da falta de posições

- **Ganho:** o passageiro sabe se espera, troca de rede ou segue a tabela.
- **Como:** `liveUnavailable` junta cota, erro do Worker e fonte fora do ar.
  O proxy passa a mandar um motivo (`fonte-fora`, `fonte-parada`), e o cliente separa isso do 429 ou erro 1027.
  Com a cota esgotada, informar que volta às 20h de Cuiabá, que é meia-noite UTC.
  Detectar também a fonte que responde, mas congelou, como a antiga em 14 de novembro.
- **Custo:** S.
- **Risco:** o erro 1027 pode chegar sem cabeçalhos legíveis; na dúvida, usar o texto atual.
- **Prova:** e2e para cada causa.
- **Depende de:** nada.

### O3. Segunda fonte de posições

- **Ganho:** o app sobrevive à queda de `mapamtu.hopto.org`, hoje ponto único de falha num DNS dinâmico.
- **Como:** isolar a fonte numa interface em `src/realtime/proxy.ts` (`fetch` → `SlimBody`), com a ordem definida por configuração.
  A segunda fonte seria o GTFS-RT oficial (X1); nenhuma outra é aceitável hoje.
- **Custo:** S para a interface, M para o GTFS-RT.
- **Risco:** ids diferentes entre fontes; a troca precisa de mapa de ids testado.
- **Prova:** proxy com a primeira fonte em erro responde pela segunda.
- **Depende de:** X1.

### O4. Proteger favoritos no iPhone

- **Ganho:** favoritos, Casa e Trabalho não somem.
  O Safari apaga dados de sites após 7 dias de uso do navegador sem visita ao site; apps na Tela de Início têm contagem própria.
- **Como:** chamar `navigator.storage.persist()` ao salvar o primeiro favorito.
  Em Ajustes, "Copiar meus favoritos" gera um link com linhas e pontos no fragmento da URL, que não vai ao servidor; Casa e Trabalho ficam de fora por padrão.
  No Safari sem instalar, explicar o motivo para instalar depois do primeiro favorito.
- **Custo:** S.
- **Risco:** link com dados pessoais, se a pessoa incluir Casa.
- **Prova:** e2e exporta, limpa, abre o link e recupera.
- **Depende de:** nada.

### O5. Reserva para o mapa de fundo

- **Ganho:** linhas e ônibus aparecem mesmo com a OpenFreeMap fora do ar.
- **Como:** hoje as camadas entram só no `style.load`; se o estilo não vier em 6 s, carregar um estilo mínimo embutido, só com fundo.
  Textos dependem das fontes do mapa, então usar só ícones e linhas, e avisar "mapa de ruas indisponível".
- **Custo:** S.
- **Risco:** trocar de estilo depois causa um salto; só na próxima abertura.
- **Prova:** e2e com o host do mapa bloqueado: `data-onibus` maior que zero.
- **Depende de:** nada.

---

## 7. Fontes de dados e manutenção

### F1. Atualização automática da rede e dos horários

- **Ganho:** horários certos sem depender de alguém rodar `pnpm network`; a validade atual termina em 2027-03-29.
- **Como:** workflow diário no GitHub Actions que lê `/api/status`; se `loadedAt` ou `feedInfo` mudou, roda `pnpm network --refresh`, `pnpm test` e abre um PR com o resumo de F2.
  Agendar fora da hora cheia.
  O GitHub desliga agendamentos de repositório público após 60 dias sem atividade; C2 vigia isso.
  Não há CI no repositório hoje; o mesmo arquivo pode rodar `pnpm check` nos PRs.
- **Custo:** M.
- **Risco:** PR automático com dado ruim; o construtor já recusa dados suspeitos, e o merge segue manual.
- **Prova:** execução manual com um `loadedAt` antigo abre o PR.
- **Depende de:** X3, autorização do dono.

### F2. Detectar mudança de rota

- **Ganho:** "A linha 604 mudou de trajeto em 10/12", em vez de surpresa na rua.
- **Como:** `scripts/network-diff.ts` compara duas versões por linha e sentido: linhas novas ou extintas, pontos, desvio do traçado acima de 100 m e partidas por dia.
  Gera o resumo do PR e `public/data/mudancas.json`, com 30 dias e poucos kB.
  A tela da linha mostra o aviso, e Favoritos destaca as linhas do passageiro.
  Entre builds, a divergência de P3 e linhas desconhecidas no feed sinalizam rede velha.
- **Custo:** M.
- **Risco:** troca de ids parecer mudança; comparar por número público, sentido e geometria.
- **Prova:** diff de duas versões com três mudanças plantadas acha só as três.
- **Depende de:** F1.

### F3. Feriados

- **Ganho:** no Natal, o app não promete a tabela de quarta-feira.
- **Como:** a API aceita qualquer data dentro da validade.
  Amostrar 25/12, 01/01, Carnaval e Sexta-feira Santa, e comparar com o tipo de dia normal.
  Se diferir, gravar a data como exceção em `schedules.json`.
  Se vier igual à de dia útil, não inventar: mostrar "Hoje é feriado: os horários podem ser outros".
  Centralizar o tipo de dia, hoje em `dayTypeOfYmd`, `dayTypeOf` e no motor.
  O primeiro feriado é em 19 dias.
- **Custo:** M; só o aviso é S.
- **Risco:** feriado municipal faltando na lista; mantê-la em arquivo com fonte.
- **Prova:** e2e com relógio em 25/12.
- **Depende de:** P2.

### F4. Sexta-feira e outros dias diferentes

- **Ganho:** horários certos em dias que não são "quarta-feira".
- **Como:** o construtor amostra só a próxima quarta; amostrar uma vez os cinco dias úteis e contar diferenças.
  Só criar tipos de dia novos se alguma linha divergir.
- **Custo:** S para medir.
- **Risco:** cerca de 550 pedidos a mais por build, se adotado.
- **Prova:** tabela de diferenças em `docs/EVIDENCIAS.md`.
- **Depende de:** nada.

### F5. Lugares atualizados sem abusar do Overpass

- **Ganho:** lugares novos aparecem na busca.
- **Como:** rodar `pnpm places` a cada três meses, à mão, com diff de contagem por tipo.
  Automatizar só com extrato `.pbf`, pois o servidor pede que uso automatizado não passe por ele.
- **Custo:** S.
- **Risco:** 71 kB por passageiro a cada versão; não atualizar por poucas mudanças.
- **Prova:** destinos de `docs/como-chegar-dados.md` continuam em primeiro.
- **Depende de:** V5 para automatizar.

---

## 8. Recursos novos para o passageiro

### R1. Pontualidade da linha

- **Ganho:** "De manhã, costuma passar de 3 min antes a 9 min depois do horário."
- **Como:** `scripts/punctuality.ts` mede, nas gravações, a saída do primeiro ponto contra a partida mais próxima, por linha, sentido e faixa.
  Não usar o `delay` da fonte: 3.240 de 13.995 valores passam de uma hora.
  Publicar só com 20 partidas em 5 dias ou mais, com período e contagem, na tela de horários.
- **Custo:** M.
- **Risco:** associar a viagem à partida errada em linhas frequentes; nelas, mostrar o intervalo observado.
- **Prova:** metade dos dias prevê a outra metade com erro mediano de até 2 min.
- **Depende de:** P4, P2.

### R2. Ônibus juntos e buracos na linha

- **Ganho:** "Dois ônibus seguidos, depois 35 min sem nenhum" ajuda a decidir não esperar o próximo.
- **Como:** no ponto, comparar os intervalos entre ônibus informados do mesmo trajeto com o intervalo da tabela.
  Avisar quando dois vêm a menos de 3 min e o seguinte a mais de 1,8 vez o intervalo.
  É fato sobre intervalo; não dizer "lotado", porque a fonte não traz lotação (`src/realtime/feed.ts:296` grava sempre nulo).
- **Custo:** S.
- **Risco:** um ônibus sem linha pode preencher o buraco; dizer "dos ônibus localizados" e não afirmar à noite.
- **Prova:** falso buraco abaixo de 10 % no replay com 1 em cada 5 ônibus oculto.
- **Depende de:** nada.

### R3. Desvio em andamento

- **Ganho:** saber que o ônibus não está passando no ponto hoje.
- **Como:** no aparelho, se dois ou mais ônibus da linha saem do traçado no mesmo trecho e voltam adiante, mostrar "2 ônibus desviaram deste trecho na última hora".
  Com C3, acumular no servidor, para quem acabou de abrir também ver.
- **Custo:** M no aparelho, L no servidor.
- **Risco:** cadastro errado parece desvio todo dia; excluir trechos listados por P10.
- **Prova:** replay com desvio plantado detectado em até 2 ônibus, e nenhum alarme nas gravações normais.
- **Depende de:** P10.

### R4. Avisos de serviço

- **Ganho:** greve, mudança de terminal e interdição dentro do app.
- **Como:** `public/data/avisos.json`, mantido à mão, com texto, linhas, início, fim e link da fonte.
  Baixado no máximo uma vez por dia e por aviso novo.
- **Custo:** S.
- **Risco:** aviso velho; a data de fim é obrigatória.
- **Prova:** e2e com aviso vencido e vigente.
- **Depende de:** alguém que mantenha; publicar dispara um build.

### R5. Compartilhar ônibus, ponto e viagem

- **Ganho:** mandar "estou neste ônibus" pelo WhatsApp.
- **Como:** botão com `navigator.share` e reserva em "Copiar link"; as URLs já existem para cada tela.
  Texto com a hora: "604, carro 4114, às 07:12".
  Para acompanhar alguém, basta o link do ônibus, sem enviar a posição da pessoa.
  Nunca compartilhar `de=` com coordenada sem mostrar antes.
- **Custo:** S.
- **Risco:** o carro troca de linha depois; após 2 h, o link avisa "este link é das 07:12".
- **Prova:** e2e do texto e da URL.
- **Depende de:** nada.

### R6. Atalhos no ícone do app

- **Ganho:** segurar o ícone e ir direto a "Perto de mim", "Favoritos" ou "Ir para casa".
- **Como:** `shortcuts` no manifesto (`vite.config.ts`), apontando para URLs que já existem.
  Aparece onde o navegador oferece; a web não permite criar widgets de tela inicial no Android nem no iPhone.
- **Custo:** S.
- **Risco:** "Ir para casa" sem casa definida; a tela já trata.
- **Prova:** e2e abre cada URL; conferência num Android.
- **Depende de:** nada.

### R7. Modo ponto: letras grandes e voz

- **Ganho:** ler de longe, no sol, ou ouvir "604 em 4 minutos".
- **Como:** uma tela do ponto só com linha, destino e minutos, sem mapa e com a tela acesa (A2).
  Botão "Ouvir" com `speechSynthesis` em pt-BR, só após um toque.
  Inferidas são lidas como "linha provável".
- **Custo:** M.
- **Risco:** conflito com o leitor de tela; não falar sozinho.
- **Prova:** e2e do texto falado; teste com uma pessoa com baixa visão.
- **Depende de:** A2.

### R8. Acessibilidade do ônibus e do ponto

- **Ganho:** quem usa cadeira de rodas sabe o que esperar.
- **Como:** a fonte não informa elevador nem piso baixo.
  Com uma lista oficial de carros adaptados, gravar um arquivo por prefixo e mostrar "cadastrado como acessível".
  Para pontos, usar `wheelchair` e `shelter` do OpenStreetMap, só se a cobertura for útil (hipótese: baixa).
- **Custo:** S com a lista.
- **Risco:** prometer um elevador quebrado; dizer "cadastrado", nunca "funciona".
- **Prova:** contagem de cobertura antes de construir.
- **Depende de:** X1 ou X6.

### R9. Relatar problema sem conta no GitHub

- **Ganho:** o passageiro avisa de ponto errado; hoje precisa de conta para escrever.
- **Como:** "Informar um problema" abre e-mail ou WhatsApp do dono com linha, ponto, carro, hora, idade da posição e versão preenchidos.
  A localização não vai.
- **Custo:** S.
- **Risco:** volume de mensagens no contato do dono.
- **Prova:** e2e do link.
- **Depende de:** X4.

### R10. "Vai dar tempo?"

- **Ganho:** no ponto, saber se dá para alcançar o ônibus.
- **Como:** com a localização já concedida, comparar a caminhada estimada com a faixa do ETA e mostrar "dá tempo", "apertado" ou "não dá".
  Usar o desvio p75 (1,68), para errar para o lado seguro.
- **Custo:** S.
- **Risco:** incentivar corrida na rua; não usar "corra".
- **Prova:** e2e com posição a 100, 400 e 900 m.
- **Depende de:** P6 para a faixa.

---

## 9. Capacidade e operação

O plano gratuito dá 100.000 pedidos por dia ao Worker, ou cerca de 440 horas de uso com ônibus na tela.
Com 10 min diários por pessoa, são perto de 2.600 pessoas por dia.

### C1. Verificar a publicação de verdade

- **Ganho:** certeza de que cache, 304 e CPU funcionam na borda.
- **Como:** `scripts/check-deploy.mjs <url>` automatiza a lista de `docs/publicacao.md`: `X-Cache` em 20 pedidos, ETag e 304, compressão, cabeçalhos e `/api/memoria`.
  A CPU sai do painel.
  Reduzir a frota custa 0,74 ms neste desktop (medido aqui), então 10 ms parecem folgados.
- **Custo:** S.
- **Risco:** a documentação garante o Cache API em domínio próprio e não afirma nada sobre `workers.dev`.
- **Prova:** saída guardada em `docs/EVIDENCIAS.md`.
- **Depende de:** o endereço publicado.

### C2. Vigia gratuito

- **Ganho:** o dono sabe da queda antes dos passageiros.
- **Como:** `/api/saude` devolve idade da última atualização, número de ônibus, fração com linha e validade da rede.
  Um workflow de 15 em 15 min consulta e abre uma issue após duas falhas; agendamentos do GitHub atrasam, então não é alarme de minuto.
  Fora do horário de serviço, poucos ônibus não é falha.
- **Custo:** S.
- **Risco:** 96 pedidos por dia, irrelevante.
- **Prova:** apontar para uma fonte morta abre a issue, e a volta a fecha.
- **Depende de:** F1, pelo CI.

### C3. Contadores anônimos

- **Ganho:** decidir com base em uso real.
- **Como:** Workers Analytics Engine, com 100.000 pontos por dia no plano gratuito.
  Gravar por pedido só tipo de tela, quantidade de linhas, resultado do cache e economia ligada.
  Amostrar 1 em 10; sem IP, id ou localização.
- **Custo:** S.
- **Risco:** privacidade; publicar o que é contado em Ajustes (decisão do dono).
- **Prova:** total estimado a até 10 % do painel.
- **Depende de:** C1.

### C4. Degradar antes de estourar a cota

- **Ganho:** às 19h de um dia cheio, posições a cada 32 s em vez de nenhuma.
- **Como:** um Durable Object soma contagens enviadas em lote pelos isolates.
  Acima de 70 % da cota proporcional à hora, a resposta traz `ritmo: 2`, e o cliente consulta a cada duas atualizações; acima de 90 %, uma por minuto, com aviso.
- **Custo:** M.
- **Risco:** contagem aproximada; errar para o lado de reduzir antes.
- **Prova:** simulação de um dia com o dobro da cota termina sem erro.
- **Depende de:** C1; só vale com mais de 30.000 pedidos por dia.

### C5. Proteger o endpoint de uso alheio

- **Ganho:** a cota fica para os passageiros.
- **Como:** hoje a API aceita qualquer origem e devolve a frota inteira sem parâmetros.
  Tirar o CORS aberto, pois o app usa a mesma origem, e recusar pedido sem recorte.
  Um pedido recusado ainda conta na cota; o bloqueio antes do Worker exige regra de firewall em domínio próprio.
- **Custo:** S.
- **Risco:** versões antigas em cache; todas as atuais já mandam recorte.
- **Prova:** `pnpm e2e` passa, e pedido sem parâmetros recebe 400.
- **Depende de:** X4 para o bloqueio na borda.

---

## 10. Qualidade e testes

### Q1. Treino e prova separados

- **Ganho:** catracas que preveem o comportamento de amanhã.
- **Como:** `fixtures/live/manifest.json` marca cada gravação como `ajuste` ou `prova`.
  Ajustes só olham `ajuste`; a catraca publica os dois.
  Incluir um dia útil de pico, chuva e noite.
  A referência noturna atual vem do feed de um concorrente; nas novas, usar ônibus com linha informada e escondida, ou o feed oficial.
- **Custo:** M.
- **Risco:** tempo do gate; amostrar 20 min por gravação.
- **Prova:** `pnpm perf --check` mostra as duas colunas.
- **Depende de:** P4.

### Q2. Aparelhos reais

- **Ganho:** achar o que o simulador não mostra; nada foi testado em Android fraco nem iPhone.
- **Como:** roteiro de 30 min em `docs/teste-aparelhos.md`: abrir em 3G, arrastar o mapa, seguir um ônibus por 10 min, aviso, viagem, instalar, offline.
  Um Android com 2 GB e um iPhone emprestado; medir com depuração USB as mesmas marcas `parada:*`.
  Anotar bateria em 30 min com uma linha aberta.
- **Custo:** S por rodada.
- **Risco:** nenhum para o produto.
- **Prova:** tabela em `docs/EVIDENCIAS.md`, comparada à CPU 4 vezes mais lenta.
- **Depende de:** X5.

### Q3. Desempenho com o mapa de verdade

- **Ganho:** as catracas passam a ver o custo dos blocos.
- **Como:** gravar uma vez estilo, blocos e fontes de três telas e servi-los de `.perf/measure/server.mjs`; criar `runtime.basemap.*` e `data.map_bytes`.
- **Custo:** M.
- **Risco:** alguns MB de arquivos; guardar fora do git e baixar sob demanda.
- **Prova:** cinco rodadas com faixa de até 10 %.
- **Depende de:** nada.

### Q4. Leitor de tela

- **Ganho:** pessoas cegas usam o app sozinhas.
- **Como:** TalkBack e VoiceOver em cinco tarefas: achar a linha, ouvir a próxima chegada, ativar aviso, planejar, acompanhar.
  Conferir se o relógio de 1 s não repete anúncios.
  Uma checagem automática com axe seria dependência nova (decisão do dono).
- **Custo:** M.
- **Risco:** nenhum.
- **Prova:** cinco tarefas concluídas sem ajuda, e um e2e por defeito achado.
- **Depende de:** X5.

### Q5. Viagem simulada de ponta a ponta

- **Ganho:** "Desça no próximo ponto" não quebra em silêncio; nenhum e2e move a localização ao longo do trajeto.
- **Como:** avançar `context.setGeolocation` pelos pontos de um trajeto das fakes; cobrir GPS ruim, túnel de 60 s e ponto perdido.
- **Custo:** S.
- **Risco:** teste instável; controlar o relógio da página.
- **Prova:** o próprio teste, 20 de 20.
- **Depende de:** A1.

---

## 11. O que só o dono pode fazer

### X1. Pedir o feed oficial

- **Ganho:** linha informada para toda a frota em serviço, inclusive à noite; é a maior melhora de precisão possível.
- **Como:** escrever à MTU (`amtu.com.br/contato`) e à Cittati pedindo as URLs do GTFS e do GTFS-RT, permissão escrita e limite de consultas.
  Citar que a Prefeitura disse negociar acesso para um desenvolvedor local (`docs/fontes.md`).
  Se não houver resposta em 15 dias, avaliar um pedido pela Lei de Acesso à Informação à Prefeitura.
  Do lado técnico, o protobuf pede um decodificador pequeno, escrito à mão ou dependência nova, dentro de 10 ms de CPU.
- **Custo:** S para pedir, M para integrar.
- **Risco:** a MTU pode notar e fechar a API atual; um pedido educado é melhor que seguir sem permissão.
- **Prova:** `infer_night_same_line_pct` deixa de importar, porque a linha vem informada.
- **Depende de:** nada; enviar já.

### X2 a X6. Outras decisões

| # | O quê | Ganho | Como | Custo | Risco | Prova | Destrava |
| --- | --- | --- | --- | --- | --- | --- | --- |
| X2 | Máquina ligada para gravar | Dados para calibrar | Deixar o gravador rodando uma semana | S | Queda de luz | 95 % dos ciclos | P4 |
| X3 | Autorizar o GitHub Actions | Rede sempre atual | Ligar Actions com permissão de abrir PR | S | PR ruim, barrado na revisão | Primeiro PR aberto | F1, C2 |
| X4 | Domínio e contato | Cache garantido, firewall, endereço fácil | Domínio tem custo anual, fora da regra de custo zero; contato é grátis | S | Trocar de endereço zera favoritos, então decidir cedo | `check-deploy` no domínio | R9, C5 |
| X5 | Aparelhos e meia hora na rua | Erro real conhecido | Android fraco, iPhone emprestado, 50 chegadas | S | Nenhum | Tabelas preenchidas | P12, Q2, Q4 |
| X6 | Licença e fontes oficiais | Regras claras de uso | Escolher a licença do código, já que não há arquivo `LICENSE`; os dados do OSM seguem a ODbL; pedir tarifa e lista de carros acessíveis | S | Publicar dado sem permissão | Arquivo no repositório | V7, R8 |

---

## Ordem recomendada

Ordenada por ganho do passageiro sobre custo, com precisão antes de desempenho, dados e interface.

### Agora

| # | Ideia | Custo | Por quê |
| --- | --- | --- | --- |
| 1 | X1. Pedir o feed oficial | S | Uma mensagem pode resolver metade dos problemas de precisão, e a resposta demora. |
| 2 | P1. Proxy no ciclo da fonte | S | Duas constantes tiram até 16 s de atraso e reduzem buscas na fonte com muito uso. |
| 3 | P2. Corrigir a tabela | S | Há horários falsos na tela hoje. |
| 4 | P3. Trajeto conferido com a linha | S | Evita ônibus na linha errada e protege de uma troca de ids. |
| 5 | A1. Notificação no Android | S | O recurso existe e falha na plataforma principal. |
| 6 | F3. Feriados, ao menos o aviso | S/M | O Natal é em 19 dias. |
| 7 | P4. Gravar a frota | S | Toda melhora de precisão depois desta depende dos dados. |
| 8 | C1. Verificar a publicação | S | Cache e CPU na borda são suposições até hoje. |
| 9 | P7. Ônibus mudo sem minutos | S | Uma chegada falsa custa mais confiança que uma ausência. |
| 10 | Q2. Aparelhos reais, primeira rodada | S | Pode mudar a ordem de tudo em desempenho. |
| 11 | A2 e A5. Tela acesa e limites do aviso | S | Fecham o que o aviso consegue sem servidor. |
| 12 | F1. Atualização automática | M | Dados velhos estragam previsão, tabela e planejador de uma vez. |

### Depois

| # | Ideia | Custo | Por quê |
| --- | --- | --- | --- |
| 1 | Q1. Treino e prova separados | M | Sem isso, P5, P6 e P8 podem só decorar a gravação. |
| 2 | P12. Verdade de campo | S | Mostra o erro que o passageiro sente. |
| 3 | P6. Faixa medida | M | Torna honesta cada previsão do app. |
| 4 | P5. Perfil de ritmo | L | Maior ganho de ETA sem feed novo, e abre caminho para tirar as sondas. |
| 5 | P8, passo 1, e P9. Memória melhor | M | Corrigem erro conhecido e data center frio. |
| 6 | V1 e V2. Hora e trajetos salvos | M | Maior lacuna diária diante do Moovit. |
| 7 | V3, V4 e V8. Baldeação, preferência e destinos | S/M | Completam o planejador a custo baixo. |
| 8 | D1 e M5. Mapa sob demanda, primeira visita leve | M | O mapa é mais da metade da primeira visita. |
| 9 | D2 e D3. Desenho e gravação | M | Bateria e engasgos, confirmados por Q2. |
| 10 | M1, M2 e M3. Feed menor | S/M | Menos dados, e M3 estica a cota. |
| 11 | O1, O2, O4 e O5. Resiliência | S | Quatro consertos pequenos para dias ruins. |
| 12 | R5, R6, R2, R9 e R10. Recursos pequenos | S | Úteis todo dia e quase sem bytes. |
| 13 | C2, C5, Q5 e F2. Vigia, proteção, viagem simulada e mudanças | S/M | Mantêm de pé o que já existe. |
| 14 | A4. Último ônibus | S | Evita a pior situação possível, e só precisa da tabela certa. |

### Mais tarde

| # | Ideia | Custo | Por quê |
| --- | --- | --- | --- |
| 1 | A3. Web Push com cerca | L | Muito valor, mas pede servidor com estado e decisão de privacidade. |
| 2 | P10 e R3. Traçados e desvios | L | Precisam de semanas de gravação. |
| 3 | R1 e P11. Pontualidade e pontos do meio | M | Precisam de muitos dias de dados. |
| 4 | P8, passos 2 e 3 | L | Só se o feed oficial não vier. |
| 5 | O3. Segunda fonte | M | Espera o feed oficial. |
| 6 | V5 e V6. Caminho próprio e plano B | M/L | Um pede ferramenta nova; o outro, a faixa de P6. |
| 7 | D4, D5, D6, D7, Q3, M4 e M6. Ajustes finos | S/M | Ganhos menores, a confirmar com medida. |
| 8 | R7, Q4 e R8. Acessibilidade | M | Q4 sobe se a primeira rodada em aparelho achar bloqueios. |
| 9 | C3 e C4. Contadores e degradação | S/M | Só com uso perto de um terço da cota. |
| 10 | V7, R4, F4 e F5. Tarifa, avisos, dias e lugares | S | Dependem de fonte ou de manutenção humana. |

## O que eu não faria

| Ideia | Motivo |
| --- | --- |
| Ler a API do concorrente | É servidor particular, sem permissão; fica como evidência de pesquisa, nunca como fonte. |
| Workers Caching para poupar cota | Acertos contam como pedidos, e os arquivos estáticos passariam a ser cobrados. |
| Consultar a fonte mais rápido | Ela atualiza a cada 15,9 s; só gastaria dados e cota. |
| Lotação estimada por horário ou intervalo | Sem contagem na fonte, é palpite com cara de medida; R2 mostra só intervalos. |
| Lotação relatada por passageiros | Pede moderação e muitos usuários; com poucos, fica vazia ou errada. |
| Motor de previsão no servidor | Pesa nos 10 ms de CPU e exige estado; a cerca de A3 resolve o aviso sem ele. |
| Enviar o rastro do passageiro para melhorar o GPS | Quebra a promessa de que a localização fica no aparelho. |
| App nativo agora | Loja, assinatura da Apple e dois códigos; push e atalhos web cobrem o principal. |
| WebSocket ou SSE | Conexão aberta gasta bateria e objeto no servidor para um dado que muda a cada 16 s. |
| Baixar o mapa inteiro para offline | Muitos MB em plano pré-pago; o cache do que foi visto basta. |
| Aprendizado de máquina pesado no ETA | Não há dados para treinar nem provar; a tabela de P5 é menor e verificável. |
| Baixar margens para chegar a 70 % à noite | O ponto de 66,9 % já custava 2,4 % de linha errada à noite e 4,1 % de dia. |

## Não verificado neste levantamento

- As páginas públicas do Moovit e do PontoOS não entregaram texto ao leitor automático; os recursos do Moovit citados vêm de resultados de busca e de `docs/design/r4/LACUNAS-PONTOOS.md`.
- Nenhum aparelho real, leitor de tela ou publicação no Cloudflare foi testado.
- O limite de CPU de Durable Objects no plano gratuito não é claro: a documentação cita 30 s numa página e os limites normais do Worker, de 10 ms, em outra.
- Os termos do GitHub Actions para um coletor contínuo não foram lidos.
- Não se sabe se a API da MTU publica tabela especial em feriados, nem se os ids de trajeto mudam a cada carga.
- A simulação de P1 usa chegadas aleatórias e um só data center.

## Fontes externas lidas em 2026-12-06

- Cloudflare: `developers.cloudflare.com/workers/platform/limits/`, `/workers/cache/`, `/workers/runtime-apis/cache/`, `/workers/platform/pricing/`, `/workers/static-assets/billing-and-limitations/`, `/durable-objects/platform/pricing/`, `/durable-objects/platform/limits/`, `/durable-objects/api/alarms/`, `/analytics/analytics-engine/pricing/`.
- MDN: construtor `Notification`, Screen Wake Lock, Periodic Background Sync, `PushManager.subscribe`, `shortcuts` do manifesto.
- WebKit: `webkit.org/blog/13878/` (push no iOS) e `webkit.org/blog/10218/` (limite de 7 dias).
- GitHub: limites do Actions, evento `schedule` e cobrança em repositórios públicos.
- Moovit, por resultado de busca: `moovit.com/pt/features-pt/accessibility/` e `mobiletime.com.br/noticias/14/09/2023/moovit-lanca-moovit-sua-nova-versao-de-assinaturas/`.
