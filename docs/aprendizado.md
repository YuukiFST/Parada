# Aprender os tempos reais dos ônibus

Plano para o Parada aprender quanto os ônibus levam de verdade, sem mostrar nada que não tenha sido medido.
Pesquisa de 2026-12-06, com protótipos em `scripts/eval/aprendizado/prototipos/`; esta pesquisa não mudou código do app.
O gravador (`docs/gravacao.md`), as observações (`docs/aprendizado-observacoes.md`) e o placar (`docs/avaliacao-previsoes.md`) entraram no projeto no mesmo dia, e este plano se apoia neles.
"Hipótese" marca o que não foi medido nem lido numa fonte.

## Resumo

1. **Coletar:** um Worker separado, acionado por cron a cada minuto, lê a fonte e grava uma linha compacta no D1.
2. **Aprender:** um script em lote monta o perfil por trecho de rua, hora e tipo de dia; ônibus sem linha entram só com a regra estrita.
3. **Provar:** o perfil só é publicado onde vence o motor atual em dias que ele não viu.
4. **Entregar:** um arquivo estático por linha, de poucas centenas de bytes, baixado uma vez por versão.
5. **Corrigir pelo agora:** o mesmo coletor publica o ritmo da última meia hora, que hoje cada celular precisa descobrir sozinho.

O maior ganho medido é para quem acabou de abrir o app.
Aprendendo no sábado e provando no domingo à noite, o erro p90 da previsão a 10 min cai de 331 s para 189 s.
Contra o motor que já está ligado há tempo, a queda é menor: de 217 s para 189 s.
São duas horas de gravação num só fim de semana: provam que vale construir, não que o número se repete num dia útil.

## Os ids de trajeto mudam sem aviso

A MTU recarregou a rede em 2026-12-06, às 18:59 de Cuiabá, e renumerou os `patternId`.
No feed lido por volta das 20:03, 32 de 41 ônibus com trajeto informado apontavam, pelo id, para outro trajeto no nosso `network.json`.
Desses, 18 caíam em outra linha e 14 na mesma linha, no outro sentido.
Num retrato do dia anterior, eram 2 de 114.

- Já corrigido no repositório: a rede foi atualizada, e `src/engine/feedTrajeto.ts` acha o trajeto por linha, sentido e letreiro.
- Nada aprendido pode usar `patternId` como chave.
  A chave é linha, sentido e assinatura da geometria, e os protótipos já remapeiam por linha e sentido.

## O que foi medido

Gravações usadas: sábado 2026-12-05, das 12:13 às 12:58 (A), das 14:44 às 15:14 (B), e 15 min às 23:11.
E domingo 2026-12-06, das 20:03 às 20:50 (D), gravado para esta pesquisa, fora do repositório.

### Quanto dado existe

| Medida | A | B |
| --- | --- | --- |
| Posições novas com trajeto informado | 9.446 de 18.881 | 4.959 de 10.179 |
| Passos aproveitáveis entre duas posições casadas | 8.320 de 8.547 | 4.134 de 4.413 |
| Passagens completas por 100 m, por hora | 19.899 | 15.891 |
| Passagens entre dois pontos seguidos, por hora | 4.314 | 3.486 |
| Parte do serviço programado que se observa | 50 % | 50 % |
| Linhas com viagem programada e nenhum ônibus com linha informada | 19 de 110 | 18 de 99 |

Passos descartados em A: 79 para trás, 75 parados no terminal, 51 com lacuna acima de 150 s e 22 saltos.
Em B: 198 no terminal, 46 para trás, 20 com lacuna, 14 saltos e 1 parada longa.

### Aprender por trecho de rua funciona

- Os 270 trajetos somam 38.590 pedaços de 100 m, que caem em 17.955 trechos de rua com sentido.
- 70 % dos pedaços ficam em rua usada por mais de uma linha.
- A variação típica do tempo num mesmo trecho é de 35 % (desvio sobre média), por isso se pedem 20 passagens por célula.

Parte do serviço coberta com 20 passagens por trecho e hora, observando metade das viagens:

| Dias gravados daquele tipo | Dia útil, só a linha | Dia útil, por rua | Sábado, por rua | Domingo, por rua |
| --- | --- | --- | --- | --- |
| 5 | 5 % | 49 % | 32 % | 23 % |
| 10 | 29 % | 72 % | 55 % | 45 % |
| 20 | 76 % | 92 % | 82 % | 79 % |

No domingo à noite só se observou 28 % do serviço, então a noite pede mais dias que a tabela.
Dez dias úteis são duas semanas, mas dez domingos são dez semanas.
Por isso sábado e domingo começam em faixas de 3 horas, e não de 1.

As observações já construídas vão de ponto a ponto, e nelas 45,9 % da quilometragem é dividida entre linhas.
Trechos fixos de 100 m chegam a 70 %, porque linhas na mesma rua param em pontos diferentes.
Começar com as observações de ponto a ponto e só trocar se o placar mostrar ganho com trechos fixos.
Separar parada de movimento também não se sustenta por ponto, porque a posição chega a cada 30 s (mediana) e muitas paradas duram menos que isso (hipótese).

### Ônibus sem linha ajudam pouco, e só com regra estrita

O protótipo aceita um passo entre duas posições quando todos os trajetos que o explicam passam pela mesma rua.

- **Teste fácil:** escondendo a linha de ônibus que a informam, a rua saiu certa em 10.601 de 10.607 passos (A, B e D).
- **Teste difícil:** em ônibus realmente sem linha, na noite de sábado, só 954 de 1.053 passos (90,6 %) caem numa rua da linha que a operadora informava.
  Parte do resto pode ser ônibus fora da própria linha, mas não dá para separar.
- **Decisão:** usar a regra de `docs/aprendizado-observacoes.md`, que exige 12 posições e 3.000 m de caminho.
  Ela acertou 99,4 % e 99,5 % de dia e 175 de 175 à noite, e soma 14 % de observações de dia.
- **Ganho na previsão:** com a regra frouxa, o p90 a 10 min caiu de 3 % a 5 % nos três testes; com a estrita, não foi medido.
- **Viés:** em movimento, o ritmo mediano deles é 1,05 (A), 1,01 (B) e 1,04 (D) vez o dos ônibus com linha, no mesmo trecho.

### Saídas do trajeto: a ideia do dono

A ideia era descartar o ônibus sempre que ele sai da rota, presumindo obra.
**Veredito: descartar o trecho pulado, sim; descartar o ônibus e presumir obra, não.**

Há 949 posições a mais de 60 m do trajeto, em 14.405 (6,6 %), agrupadas em 181 episódios:

| O que aconteceu | Episódios | Posições |
| --- | --- | --- |
| Parado fora do trajeto | 38 | 258 |
| Saiu e voltou adiante, 2 posições ou mais | 40 | 170 |
| Já estava fora quando apareceu | 16 | 139 |
| Segue outro trajeto da rede (rótulo errado) | 11 | 116 |
| Manobra no terminal | 15 | 86 |
| Voltou atrás: viagem nova | 17 | 77 |
| Saiu e não foi visto voltar | 6 | 65 |
| Uma posição só, de 60 a 120 m | 29 | 29 |
| Uma posição só, acima de 120 m | 9 | 9 |

- Só 22 % das posições fora do trajeto são saídas no meio da viagem.
- Descartar o ônibus inteiro perderia 38 % a 45 % dos dados bons; a viagem inteira, 24 % a 26 %; só o trecho pulado, menos de 1 %.
- Há 26 lugares com desvio claro (2 posições ou mais, acima de 100 m).
  Em 7, outros ônibus seguiram o trajeto normal, então foi caso isolado.
  Em 16, nenhum outro ônibus foi visto ali, e não dá para concluir nada.
  Em 3, todos os ônibus vistos desviaram, nas duas gravações: 306 volta (3 ônibus), A08 volta (2) e A02 ida (2).
- Nesses 3, o afastamento quase se repete (285, 267 e 283 m na 306), com duas horas entre as gravações.
  Pode ser traçado errado no cadastro ou desvio de longa duração; um só dia não separa os dois.

Regra adotada:

1. O trecho pulado nunca entra no perfil; o resto da viagem entra.
2. Um ônibus fora não gera aviso.
3. Desvio exige 3 ônibus seguidos da linha, com 2 posições ou mais a mais de 100 m, e nenhum pelo trajeto no meio.
4. O aviso também exige prova de que o trecho era servido: 10 passagens normais nos 7 dias anteriores.
   Sem isso, o caso vai para a lista de traçados a corrigir (P10), não para a tela.
5. Se durar 5 dias úteis, vira suspeita de rede velha e pede revisão humana.

Os números 3, 10, 7 e 5 são pontos de partida (hipótese), a calibrar com as primeiras semanas.

### A previsão melhora?

Cada teste simula alguém abrindo o app: um motor novo recebe uma única leitura da frota e prevê chegadas.
O perfil entra por `importModel`, então o motor é o atual, e todas as variantes respondem às mesmas chegadas.
Cada célula traz o erro p50 / p90, em segundos, sem ajuste de parâmetros entre as rodadas.

| Variante, erro a 10 min | A→B | B→A | Sábado→domingo (D) |
| --- | --- | --- | --- |
| Hoje, app recém-aberto | 125 / 468 | 129 / 345 | 136 / 331 |
| Hoje, motor ligado desde o início | 98 / 270 | 97 / 294 | 88 / 217 |
| Tabela × nível do dia (um número só) | 98 / 313 | 120 / 287 | 99 / 242 |
| Perfil por linha | 74 / 285 | 99 / 262 | 87 / 217 |
| Perfil por trecho de rua | 80 / 256 | 90 / 258 | 86 / 266 |
| Perfil por trecho, com ônibus sem linha | 84 / 242 | 88 / 250 | 88 / 255 |
| Esse perfil × nível do dia | 67 / 195 | 96 / 286 | 69 / 192 |
| Só a última meia hora | 83 / 274 | 97 / 292 | 84 / 256 |
| **Perfil × nível + última meia hora** | 62 / 214 | 87 / 267 | 66 / 189 |

"A→B" aprende em A e prova em B.
São 521 chegadas de 73 ônibus em A→B, 1.426 de 119 em B→A e 422 de 46 em D.
"Nível do dia" é quanto a frota inteira está mais lenta ou rápida agora do que a referência.

Mudança no p90 a 10 min da última variante, com intervalo de 95 % por ônibus:

| Comparada com | A→B | B→A | Sábado→domingo |
| --- | --- | --- | --- |
| App recém-aberto | −55 % (−66 a −39) | −23 % (−36 a −7) | −43 % (−56 a −29) |
| Motor aquecido | −27 % (−44 a −8) | −7 % (−22 a +9) | −14 % (−29 a −6) |

- **Contra o app recém-aberto, a melhora aparece nos três testes.**
- **Contra o motor aquecido, ela aparece em dois de três.**
- **O perfil sozinho não basta em outro dia.**
  No domingo, o perfil por rua sem correção ficou em 255 s, pior que o motor aquecido (217 s).
  Por isso perfil e ritmo de agora são publicados juntos.
- **Os testes de sábado foram repetidos no motor atual**, depois das correções do mesmo dia, e o p90 a 10 min mudou no máximo 4 s.
- **Juntar linhas na mesma rua ainda não provou prever melhor que o perfil por linha.**
  Ganhou nos dois testes de sábado e perdeu no domingo; o ganho certo é de cobertura.
- **A catraca atual mede o motor aquecido.**
  Quem abre o app vê um erro maior do que `eta_10min_p90_s` mostra, exceto quem já tem um modelo recente salvo no aparelho.

O que falta para concluir: dez dias úteis gravados, cinco para aprender e cinco para provar.
Um dia útil tem 7.649 viagens programadas, o que sobra para a estatística; os cinco dias de prova medem a diferença entre dias.

## Limites verificados das plataformas

Lidos em 2026-12-06 na documentação oficial; as frases estão como no original.

| Plataforma | Limite | Frase e página |
| --- | --- | --- |
| GitHub Actions, custo | Grátis em repositório público | "The use of standard GitHub-hosted runners is free: In public repositories" ([cobrança](https://docs.github.com/en/billing/concepts/product-billing/github-actions)) |
| GitHub Actions, cron | 5 min no mínimo | "The shortest interval you can run scheduled workflows is once every 5 minutes." ([eventos](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)) |
| GitHub Actions, confiança | Pode atrasar ou sumir | "If the load is sufficiently high enough, some queued jobs may be dropped." (mesma página) |
| GitHub Actions, inatividade | Desliga em 60 dias | "scheduled workflows are automatically disabled when no repository activity has occurred in 60 days" (mesma página) |
| GitHub Actions, job | 6 h | "Each job in a workflow can run for up to 6 hours of execution time." ([limites](https://docs.github.com/en/actions/reference/limits)) |
| GitHub Actions, termos | Coletor contínuo é arriscado | "don't use Actions as a content delivery network or as part of a serverless application" ([termos](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features)) |
| GitHub, arquivo | 100 MiB | "GitHub blocks files larger than 100 MiB." ([arquivos grandes](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github)) |
| GitHub, repositório | 1 GB ideal | "ideally less than 1 GB, and less than 5 GB is strongly recommended" (mesma página) |
| Workers, requisições | 100.000 por dia | "Requests: 100,000/day" ([limites](https://developers.cloudflare.com/workers/platform/limits/)) |
| Workers, CPU | 10 ms por pedido e por cron | "CPU time per Cron Trigger: 10 ms" (mesma página) |
| Workers, cron | 5 por conta; 15 min de relógio | "Cron Triggers per account: 5" (mesma página) |
| Workers, início | 1 s para o escopo global | "must parse and execute its global scope (top-level code outside of handlers) within 1 second" (mesma página) |
| Arquivos estáticos | Grátis; 20.000 por versão | "Requests to static assets are free and unlimited." ([cobrança](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)) |
| KV | 100.000 leituras, 1.000 escritas por dia, 1 GB | "Writes to different keys: 1,000 writes per day" ([limites](https://developers.cloudflare.com/kv/platform/limits/)) |
| D1 | 5 milhões de linhas lidas e 100.000 escritas por dia, 5 GB | "Rows written: 100,000 / day" ([preços](https://developers.cloudflare.com/d1/platform/pricing/)) |
| D1, banco | 500 MB; linha de até 2 MB | "Maximum database size: 10 GB (Workers Paid) / 500 MB (Free)" ([limites](https://developers.cloudflare.com/d1/platform/limits/)) |
| R2 | 10 GB; 1 milhão de escritas e 10 milhões de leituras por mês | "Complete the checkout flow to add an R2 subscription to your account." ([começar](https://developers.cloudflare.com/r2/get-started/)) |
| Durable Objects | 100.000 pedidos e 13.000 GB-s por dia; 100.000 linhas escritas | "Duration: 13,000 GB-s / day" ([preços](https://developers.cloudflare.com/durable-objects/platform/pricing/)) |
| Cache API | Local a cada data center | "the contents of the cache do not replicate outside of the originating data center" ([cache](https://developers.cloudflare.com/workers/runtime-apis/cache/)) |

Nas tabelas da documentação, o rótulo e o valor foram unidos com dois-pontos.

Pontos que a documentação deixa em aberto:

- **CPU de Durable Objects no plano grátis.**
  A página de limites diz 30 s por pedido e também que valem os mesmos limites de CPU dos Workers, que no plano grátis são 10 ms.
- **Cache API em `workers.dev`.**
  A página garante domínios próprios e Functions do Pages, e não diz se funciona em `workers.dev`.
  `/api/memoria` depende disso hoje.
- **Pontualidade do cron do Cloudflare.**
  Não achei promessa de execução exata a cada minuto.
- **Termos do GitHub.**
  Eles dizem "You may only access and use GitHub Actions to develop and test your application(s)".
  Gravar dia e noite não cabe nisso; um job curto que gera e testa um arquivo do app é discutível, então o padrão é não usar.

## Arquitetura recomendada

| Peça | Onde | Por quê |
| --- | --- | --- |
| Coletor | Worker próprio, cron de 1 min | Não depende do computador do dono nem de haver passageiro |
| Observações | D1, uma linha comprimida por minuto, 35 dias | 1.440 escritas por dia de 100.000, sem cadastro de pagamento |
| Aprendizado | `scripts/learn.ts`, no computador do dono, uma vez por semana | Pesado demais para 10 ms |
| Perfil | Arquivo estático por linha, com hash | Grátis, e guardado pelo service worker |
| Ritmo de agora | Coletor calcula, `/api/ritmo` entrega | Igual para todos, em qualquer data center |

**Um minuto basta.**
Lendo uma vez por minuto em vez de a cada 16 s, sobram 97 % das passagens nos pontos, com diferença de 2 s (p50) e 12 s (p90), nas gravações de sábado.
No domingo, com a fonte falhando, sobraram 81 %.
Treinar com esse dado ralo deu quase o mesmo: 212 s contra 214 s no p90 a 10 min.
A fonte recebe 1.440 pedidos por dia, e não 5.400.

**Cabe em 10 ms, nesta máquina.**
Ler e reduzir a resposta custa 0,6 a 1,2 ms (p99 de até 3,3 ms), e casar os ônibus com linha custa 0,3 ms.
Decodificar a rede e montar a geometria custa 70 ms, então isso roda no escopo global, que tem limite próprio de 1 s.
Por isso o coletor é um Worker separado: o início lento não pode atrasar o passageiro.
No Cloudflare o coletor pronto passou dos 10 ms, e o minuto foi para um Durable Object (`coletor/README.md`, "CPU").

**Espaço.**
Guardando só posições novas, o gasto foi de 9 a 11 MB por dia no ritmo de 16 s, então 35 dias cabem em 500 MB.

Por que as outras perdem:

| Opção | Motivo |
| --- | --- |
| Computador do dono | Para quando desliga; serve para começar hoje e como reserva |
| GitHub Actions gravando | Cron de 5 min que pode falhar, e os termos citam esse uso como abuso |
| Aproveitar a busca dos passageiros | Só grava quando alguém usa, e cada data center veria um pedaço |
| KV | 1.000 escritas por dia não cobrem 1.440 minutos |
| R2 | Pede assinatura com checkout, mesmo no uso grátis |
| Durable Object | Cabe na cota, mas a CPU no plano grátis é ambígua, e o D1 resolve sem ele |
| Cache API | Some a qualquer hora e não é compartilhado |

### Como a previsão é montada

1. Perfil do trecho na hora e no tipo de dia, com p10, p50 e p90, e peso maior para dias recentes.
2. Com menos de 20 passagens, desce a escada: hora, período do dia, todos os dias do tipo, trajeto, tabela (o método atual).
   Faixas de 15 min ficam de fora: pedem quatro vezes mais dias.
3. O ritmo da última meia hora corrige o perfil, com peso pelo número de passagens.
4. O motor atual continua por cima, com o ritmo do próprio ônibus.

### Tamanho na rede

| Codificação | Por trajeto, gzip (p50 / p90) | Rede inteira |
| --- | --- | --- |
| Direta: um byte por 200 m em 30 faixas de horário | 1.614 / 2.692 B | 479 kB |
| Base por trecho + uma de 16 curvas do dia | 155 / 241 B | 45 kB |

Adotar a segunda: cerca de 310 B por linha de dois sentidos, mais os cabeçalhos.
Os valores por hora são simulados, porque ainda não há dias suficientes; se a perda passar de 2 % no p90, usar 32 curvas.

## Ordem de construção

| # | Passo | Termina em | Catraca | Custo |
| --- | --- | --- | --- | --- |
| 0 | Rede atual e trajeto por linha e sentido (feito) | 0 ônibus em trajeto de outra linha ou sentido por id trocado | `engine.wrong_trajeto_pct` | S |
| 1 | Medir o recém-aberto na catraca (medido; falta entrar em `.perf/baselines.json`) | Dois números: aquecido e recém-aberto | `engine.eta_open_10min_p90_s` | S |
| 2 | Ligar o gravador, que já existe | 10 dias úteis | 95 % das atualizações publicadas | S |
| 3 | Coletor no Cloudflare (código pronto em `coletor/`, falta publicar) | 7 dias seguidos, CPU p99 do cron abaixo de 8 ms | `learn.coverage_pct` de 95 ou mais | M |
| 4 | `scripts/learn.ts` e prova em dias separados | Tabela por horizonte, linha e faixa | "Vence" no placar, com 5 dias de teste | M |
| 5 | Ritmo de agora (`/api/ritmo` pronto, falta o motor usar) | `/api/ritmo` em uso | `eta_open_10min_p90_s` 15 % melhor | M |
| 6 | Perfil publicado por linha, junto com o ritmo de agora | Só trechos que venceram | "Vence" no placar; `data.*` | M |
| 7 | Faixa medida na tela (P6; feita com 75 min de sábado, refazer com dias úteis) | De 75 % a 85 % das chegadas dentro da faixa | `engine.eta_coverage_pct` | M |
| 8 | Desvios e traçados (R3, P10) | Lista revisada; aviso só com as 5 regras | 0 aviso falso em 4 semanas revisadas | L |
| 9 | Costuma passar (R1, P11) | Metade dos dias prevê a outra, com erro mediano de até 2 min | `learn.habit_p50_s` | M |

O primeiro marco é o passo 4: se o perfil não vencer pela regra de `docs/avaliacao-previsoes.md`, os passos 6 a 9 esperam mais dados.
Essa regra também barra um modelo que faça mais gente perder o ônibus, coisa que os protótipos não mediram.
O passo 5 pode seguir mesmo assim, porque ataca o app recém-aberto e não depende de semanas de gravação.

**Autoavaliação.**
Cada previsão refeita no lote é comparada com a passagem real, e o erro por horizonte vira a faixa mostrada e a catraca.
Um trecho que perde do método atual em duas semanas seguidas sai do arquivo.

**Mudança.**
Se 5 dias recentes do mesmo tipo diferem mais de 20 % do perfil, os dias antigos são descartados (limiar: hipótese).
Geometria nova invalida só os trechos que mudaram, porque a chave é a rua.

### O que o dono precisa fazer

1. Publicar a correção dos trajetos, já no repositório, se ainda não estiver no ar.
2. Deixar `node gravar.mjs` ligado por duas semanas, a partir desta segunda.
   As férias escolares devem começar em dezembro (hipótese), e cada dia letivo gravado agora conta.
3. Criar o banco D1 e publicar o segundo Worker, na conta Cloudflare que já existe.
4. Rodar o aprendizado uma vez por semana; leva minutos (hipótese).
5. Pedir à MTU o feed oficial e permissão (X1), porque a coleta passa a ser diária numa fonte sem termos publicados.

## O que o passageiro vê

Aprendido nunca se parece com ao vivo nem com programado, e nunca aparece sem faixa.

| Situação | Texto | Quando |
| --- | --- | --- |
| Previsão ao vivo com faixa medida | "6 a 9 min" | Ônibus localizado e faixa com cobertura provada |
| Passagem aprendida | "Costuma passar entre 14:32 e 14:41" | 20 passagens em 5 dias ou mais, daquela viagem, no tipo de dia |
| Base da passagem | "Medido em 23 passagens, de 7 a 18 de dezembro" | Sempre junto, ao tocar |
| Linha frequente | "Costuma passar a cada 8 a 14 min neste horário" | Quando não dá para saber qual viagem é qual |
| Desvio | "Os últimos 3 ônibus localizados da linha 306 não passaram por este ponto. O último foi às 17:42." | As 5 regras de desvio |
| Pouco dado | "Ainda sem medições suficientes neste horário. Veja o horário programado." | Só onde a pessoa pediu o aprendido |
| Feriado | "Hoje é feriado: os horários podem ser outros." | Nenhum aprendido aparece |

Não dizer "obra", "desvio por obra", "não atende" nem "cancelado": a posição mostra por onde o ônibus foi, não o motivo.
Termo novo para o glossário: **costuma passar**, faixa de horário medida em dias anteriores; não é previsão nem programado.

## Áreas que o rascunho não cobria

| Área | Importa? | O que se sabe e o que fazer |
| --- | --- | --- |
| Viagem programada nunca vista | Muito | Só 59 de 206 (A) e 40 de 118 (B) partidas foram vistas saindo do primeiro ponto. Não ver não prova que não existe: com 30 % de chance por dia, 10 dias sem ver ainda dariam cerca de 216 alarmes falsos em 7.649 viagens. Nunca esconder horário só por isso; vira lista para revisão. |
| Atraso na partida | Sim | Mediana de 2 min depois do horário mais próximo, mas com 5 partidas em cada gravação a mais de 10 min. Usar `tripId`: só 1 de 469 tinha dois ônibus. |
| Terminais | Sim | Os 150 m de cada ponta ficam fora do perfil parado. A saída se aprende à parte. |
| Primeira viagem do dia | Sim | Pouco trânsito e poucos dados; usa faixa própria e, sem dado, a tabela. |
| Ônibus juntos | Pouco | 44 de 738 passagens seguidas (A) e 1 de 139 (B) com menos de 3 min. Contam como meia observação cada. |
| Viagens parciais ou expressas | Sim | Aprender por rua evita o problema no tempo; "costuma passar" é por trajeto. |
| Ponto pulado sem passageiro | Pouco | Com posição a cada 30 s não se vê; fica dentro da faixa. |
| Relógio da fonte | Pouco | Nenhuma das 102.609 posições no futuro, e idade parecida entre as empresas. Usar a hora da fonte; o relógio desta máquina está 2 min atrasado. |
| Fuso e meia-noite | Sim | Cuiabá está em UTC−4, sem horário de verão. O cron roda em UTC, e o dia de serviço vira às 3h, não à meia-noite. |
| Férias escolares | Muito | Dezembro a fevereiro não representa março. Marcar o período e não misturar. |
| Chuva | Sim | Sem fonte de clima: o ritmo de agora captura o efeito, sem dizer a causa. |
| Linha nova | Sim | Herda os trechos de rua já conhecidos; o resto usa a tabela. |
| Privacidade | Pouco | Nenhum dado de passageiro entra. O número do carro com horário pode expor um motorista, então o perfil publicado não tem carro, e o bruto não é público. |
| Feed oficial | Muito | Troca só a leitura do coletor. A linha viria informada, e trechos, perfil e prova seguem iguais. |
| Fonte fora do ar por um dia | Sim | No domingo à noite a fonte já falhava: atualizou a cada 16 s na mediana, mas com p90 de 93 s e pausas de até 144 s. O coletor grava a falha. Dia sem dado não conta como dia sem ônibus. O perfil continua, e o ritmo de agora some após 30 min. |
| Envenenamento | Pouco | Só a fonte alimenta o perfil; o app nunca envia tempos. Limites físicos e medianas seguram valores absurdos, e uma mudança geral acima de 20 % pede revisão. |

## Não verificado

- Nenhum dia útil, pico, chuva ou manhã foi gravado.
- A gravação D não está no repositório; repetir o teste de domingo pede uma gravação nova.
- A CPU e o cron no Cloudflare não foram medidos.
- O erro é medido contra o GPS interpolado, não contra alguém no ponto (P12).
- Não se sabe com que frequência a MTU renumera os trajetos.
- A fonte não tem termos publicados, então a coleta contínua depende de boa vontade até haver permissão.

## Diferenças em relação às observações do projeto

Os dois levantamentos contaram saídas do trajeto com definições diferentes e chegaram à mesma conclusão.
O detector existente aceita 2 ônibus, o que serve para investigar; para avisar o passageiro, este plano pede 3.
Num sábado, o terceiro ônibus pode levar mais de uma hora, então o aviso será raro em linhas de pouca frequência.

## Repetir as medidas

`PARADA_DADOS` aponta para uma cópia do `network.json` e do `schedules.json` de 2026-12-05 (`git show 4a2cc81:public/data/network.json`); sem ele, os scripts usam a rede atual.

| Comando, a partir de `scripts/eval/aprendizado/prototipos/` | Responde |
| --- | --- |
| `node medir.mjs <gravação>...` | Volume, trechos e dias necessários |
| `node desvios.mjs <gravação>...` | Saídas do trajeto e custo de cada descarte |
| `node semlinha.mjs <gravação>...` | Ônibus sem linha na rua certa, teste fácil |
| `node noite.mjs` | O mesmo, teste difícil |
| `node prova.mjs --treino=<a> --prova=<b> [--ralo]` | Erro da previsão por variante |
| `node extras.mjs <gravação>...` | Relógio, partidas, amostragem, CPU e bytes |
| `node cpu.mjs <gravação>` | Custo de casar a frota no coletor |
