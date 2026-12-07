# Avaliação das previsões de chegada

O placar que decide se um modelo aprendido pode substituir a previsão de hoje.
Ele repassa gravações da frota, anota cada previsão que o app mostraria e compara com a hora em que o ônibus passou.

| Comando                                                          | O que faz                                                         |
| ---------------------------------------------------------------- | ----------------------------------------------------------------- |
| `pnpm eval:previsoes`                                            | pontua o motor de hoje em cada gravação de `fixtures/live/`       |
| `pnpm eval:previsoes gravacoes`                                  | o mesmo numa pasta `AAAA-MM-DD/HH.ndjson.gz`, como uma só linha do tempo |
| `pnpm eval:previsoes gravacoes --challenger ./modelo.ts`         | compara um desafiante com o motor e aplica a regra de decisão     |
| `pnpm eval:previsoes gravacoes --challenger ./modelo.ts --por=trecho` | a mesma regra por trecho de 2 km de cada trajeto             |
| `pnpm eval:previsoes --check`                                    | falha se os números de hoje saírem do valor fixado                |
| `pnpm eval:previsoes --pin`                                      | refaz o valor fixado; explique o motivo no commit                 |

`--linhas` mostra a tabela por linha, e `--so-motor` deixa só o motor.
`pnpm check` roda o `--check` (`scripts/eval/previsoes.test.ts`).

## Quando o ônibus chegou

O ônibus chegou ao ponto S na hora T quando duas posições seguidas dele ficam antes e depois de S ao longo do trajeto.
T é interpolado entre as duas, supondo velocidade constante.
As duas posições precisam ter linha informada pela fonte, estar casadas pelo motor num trajeto dessa linha e ter no máximo 60 s entre si.

A fonte se atualiza a cada 16 s, mas cada ônibus manda posição a cada 30 s (p50 de 30 s e p90 de 31 s em volta das chegadas).
Se o casamento estiver certo, T erra no máximo o intervalo entre as duas posições: cerca de 30 s, e nunca mais de 60 s.

| Gravação (sábado, 2026-12-05)  | Duração | Chegadas reais |
| ------------------------------ | ------- | -------------- |
| `vehicles-2026-12-05.ndjson`   | 45 min  | 4.096          |
| `vehicles-2026-12-05-b.ndjson` | 30 min  | 2.115          |
| `2026-12-05-noite/upstream.ndjson` | 15 min | 0: nenhum ônibus com linha informada |

## Quais previsões contam

- A cada minuto, 8 s depois de uma resposta da fonte, o placar pede ao motor as chegadas de cada ponto com ônibus a caminho (`arrivals`), como a tela do ponto faz.
- Entram só os ônibus com linha informada; linha provável fica de fora.
- O motor recebe os dados como no app: mesmo leitor da fonte, ritmo inicial da tabela e tabela como evidência de linha.
- O motor recomeça do zero a cada pausa de 10 min na gravação e às 3h.
- Uma previsão de N minutos só conta se a gravação continuar por 1,5 × N + 5 min.
  Sem isso, o fim da gravação guardaria os ônibus adiantados e perderia os atrasados.

## Medidas

- **Horizonte:** o que a tela de hoje dizia, igual para os dois lados de uma comparação.
- **p50 e p90:** erro absoluto, em segundos.
- **Viés:** mediana de previsto menos real; positivo quer dizer que o ônibus veio antes do previsto.
- **Veio antes:** parte das previsões em que o ônibus passou antes da hora prevista, por qualquer diferença.
  Uma previsão sem viés fica perto de 50 %.
- **1 min ou mais antes:** quem confiou no número perdeu o ônibus.
- **Já foi:** o ônibus tinha passado havia mais de 30 s quando o número estava na tela.
- **Cobertura:** parte das chegadas reais que teve alguma previsão naquela antecedência real.
- **Faixa:** quantas chegadas caem dentro dela, contra o que ela promete, e a largura média.
- **Não veio:** o ônibus continuou transmitindo depois da hora prevista e nunca passou a menos de 150 m do ponto.
  Na dúvida, o caso vira "inconclusiva", então o número é um piso.

## O que um desafiante recebe

A forma está em `scripts/eval/previsoes/types.ts`.
O placar lê uma resposta gravada, entrega, pede as previsões e só então lê a próxima.
Assim, nada do que o desafiante recebe pode ser posterior à hora da previsão.
A verdade nunca é entregue, e as posições chegam congeladas.
Um módulo que abrisse os arquivos de gravação por conta própria escaparia disso; a revisão do código precisa barrar esse caso.

O desafiante responde só às chegadas que o motor já mostra.
Quando ele devolve `null`, vale a previsão de hoje.

## Treino e teste

O placar decide a divisão, e o treino vem sempre antes do teste.

- **Por dias** (6 dias gravados ou mais): cada dia a partir do sexto é um teste, e o desafiante aprendeu só com os dias anteriores.
  O dia vira às 3h, e a última hora antes do teste fica fora do treino dele.
- **Por blocos** (até 5 dias): o teste é a segunda metade de cada gravação, com 5 min de intervalo.
  Treino e teste pegam o mesmo trânsito e às vezes a mesma viagem, então o resultado é provisório e não autoriza troca.

Durante o teste, o desafiante pode acompanhar as posições ao vivo daquele dia até o instante da previsão, como o motor faz.

Quanto gravar para um veredito:

- **Dias úteis:** 10 dias úteis gravados, 5 de treino e 5 de teste, ou seja, duas semanas.
- **Sábados e domingos:** 5 sábados e 5 domingos de teste, cerca de seis semanas contando o treino inicial.
- Uma semana gravada só serve para conferir se tudo funciona.

## Regra de decisão

A regra vale por linha (ou trecho) e por tipo de dia, com os dois lados medidos nas mesmas previsões de teste.

O desafiante **vence** só se tudo isto for verdade:

1. Há pelo menos 100 viagens e 5 dias de teste.
2. O p90 não piora.
3. A parte "veio antes" não sobe, nem a parte "1 min ou mais antes".
4. Toda previsão tem faixa, e a faixa contém entre 5 pontos a menos e 10 pontos a mais do que promete.
5. As chegadas antes do início da faixa passam do prometido em no máximo 5 pontos.
6. O erro médio cai, com 99 % de confiança, tratando cada dia como uma observação.

Os itens 2 a 5 valem no total e em cada horizonte com 100 viagens ou mais.
Se algum dos itens 2 a 5 falha, ele **perde**; se só o 6 falha, **empata**; se falta o 1, há **poucos dados**.
Nos três casos a previsão de hoje continua.

Por que esses números:

- Com 100 viagens, uma faixa de 80 % tem erro amostral de 4 pontos; exigir menos de 5 reprovaria faixas certas por sorteio.
- A folga é maior para cima porque uma faixa larga demais é vaga, e uma estreita demais é falsa.
- São mais de 80 linhas testadas de uma vez; com 95 % de confiança, umas 4 ganhariam por acaso.
- Previsões da mesma viagem e do mesmo dia erram juntas, por isso a conta é por dia.

Uma consequência: onde o motor de hoje prevê cedo demais, um desafiante sem viés sobe "veio antes" e perde.
Isso segue a regra do dono, que põe o ônibus perdido acima do erro médio.

## Linha de base

Motor de hoje, duas gravações somadas, 45.130 previsões de 386 viagens.

| Horizonte | Previsões | p50  | p90   | Viés | Veio antes | 1 min ou mais antes | Cobertura |
| --------- | --------- | ---- | ----- | ---- | ---------- | ------------------- | --------- |
| 0–2 min   | 9.760     | 23 s | 77 s  | −4 s | 45,1 %     | 2,5 %               | 94,7 %    |
| 2–5 min   | 11.410    | 47 s | 144 s | −4 s | 47,5 %     | 15,9 %              | 90,9 %    |
| 5–10 min  | 12.856    | 82 s | 225 s | −3 s | 49,1 %     | 29,0 %              | 82,2 %    |
| 10–20 min | 10.052    | 128 s | 338 s | 11 s | 52,3 %    | 39,1 %              | 69,7 %    |
| > 20 min  | 1.052     | 185 s | 489 s | 15 s | 52,3 %    | 43,3 %              | 45,0 %    |

Esses números não se comparam com `eta_*_p90_s` de `.perf/baselines.json`, que separa por antecedência real e só usa o último terço da gravação.

Só a tabela de horários, nas mesmas chegadas: p50 de 355 s e p90 de 1.558 s.

## O que hoje pode enganar na tela

- **Ônibus mudo há 3 a 10 min:** 199 previsões de 19 viagens, com p50 de 357 s e p90 de 536 s.
  Quando a tela dizia até 2 min (37 previsões, 7 viagens), 84 % dos ônibus vieram pelo menos 2 min depois.
- **App recém-aberto, sem modelo salvo:** de 5 a 10 min, 46,7 % dos ônibus vieram 1 min ou mais antes do previsto (10.642 previsões), contra 29,0 % com o motor aquecido.
  O ritmo da tabela é mais lento que o dos ônibus nessas gravações.
  As duas contas não usam exatamente as mesmas previsões: o motor recém-aberto responde a menos delas.
- **Minuto seco acima de 10 min:** 39,1 % vieram 1 min ou mais antes, e 25,5 % vieram 2 min ou mais depois (10.052 previsões).
  Um número sem faixa promete uma precisão que não existe.
- **"Previsão confiável" de longe:** de 10 a 20 min, 51,3 % vieram 1 min ou mais antes (152 previsões, só 20 viagens).
- **"Agora":** em 5.124 previsões, 0,8 % já tinham passado e 3,8 % vieram 2 min ou mais depois.
- **Ônibus que não veio:** pelo menos 271 previsões de 11 viagens.
  Em parte delas o motor tinha trocado o sentido informado pela fonte.

## Limites

- São 75 minutos úteis de um único sábado, das 12h às 15h: nenhum pico, nenhum dia útil, nenhuma noite.
- A verdade usa o casamento do próprio motor; um ônibus casado no trajeto errado erra na previsão e na verdade.
- T é a passagem pelo ponto: um ônibus parado logo antes do ponto conta como chegado só ao sair.
- O primeiro ponto do trajeto não tem chegada medida, e o último muitas vezes também não.
- De 11 % a 21 % das previsões, conforme o horizonte, ficam inconclusivas e fora do erro.
- O motor do placar vê a frota inteira desde o início da gravação; um celular vê só as linhas da tela (`docs/dados-moveis.md`) e costuma ter menos histórico.
- Feriados contam como o dia da semana em que caem.

## Tempo

Medido: 3,4 s para a gravação de 45 min, e 39 s para 8,2 h gravadas em `.ndjson.gz`, com pico de 505 MB.
Uma semana de 24 h por dia, no movimento de sábado ao meio-dia, levaria cerca de 13 min.
Com o dobro de ônibus num dia útil, cerca de 25 min.
A comparação lê as gravações uma vez a mais para dividir os dias e outra para treinar, além do custo do próprio desafiante.
Os arquivos são lidos em fluxo; um `.gz` ainda em gravação ou danificado rende o que for legível, e o dano aparece no fim.
