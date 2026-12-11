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
| `pnpm eval:previsoes --abertura`                                 | app recém-aberto (0, 16, 32 e 60 s) contra aquecido; `--json` dá os números da catraca |
| `pnpm eval:previsoes B.ndjson --abertura --salvo=A.ndjson`       | o mesmo, com o modelo que um celular teria salvo em A             |
| `pnpm eval:faixas`                                               | quantas chegadas caem na faixa que a tela mostra; aceita outras gravações |
| `pnpm eval:faixas --validar`                                     | ajusta a faixa sem uma gravação e prova nela, uma por vez          |
| `pnpm eval:faixas --gravar`                                      | refaz `src/state/faixas.ts`; explique o motivo no commit           |

`--linhas` mostra a tabela por linha, e `--so-motor` deixa só o motor.
`pnpm check` roda o `--check` dos dois comandos (`scripts/eval/previsoes.test.ts` e `scripts/eval/faixas.test.ts`).

## Quando o ônibus chegou

O ônibus chegou ao ponto S na hora T quando duas posições seguidas dele ficam antes e depois de S ao longo do trajeto.
T é interpolado entre as duas, supondo velocidade constante.
As duas posições precisam ter linha informada pela fonte, estar casadas pelo motor num trajeto dessa linha e ter no máximo 60 s entre si.

A fonte se atualiza a cada 16 s, mas cada ônibus manda posição a cada 30 s (p50 de 30 s e p90 de 31 s em volta das chegadas).
Se o casamento estiver certo, T erra no máximo o intervalo entre as duas posições: cerca de 30 s, e nunca mais de 60 s.

| Gravação (sábado, 2026-12-05)  | Duração | Chegadas reais |
| ------------------------------ | ------- | -------------- |
| `vehicles-2026-12-05.ndjson`   | 45 min  | 4.122          |
| `vehicles-2026-12-05-b.ndjson` | 30 min  | 2.110          |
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

Motor de hoje, aquecido, 45.076 previsões: 75 minutos de um sábado.
A é a gravação de 45 min e B a de 30 min.

| Gravação | Horizonte | Previsões | p50 | p90 | Viés | Veio antes | 1 min ou mais antes | Cobertura |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| A | 0–2 min | 6.630 | 23 s | 82 s | −4 s | 45,2 % | 2,6 % | 94,4 % |
| A | 2–5 min | 8.024 | 47 s | 147 s | −2 s | 48,3 % | 15,3 % | 90,9 % |
| A | 5–10 min | 9.523 | 80 s | 229 s | −3 s | 48,9 % | 27,9 % | 83,1 % |
| A | 10–20 min | 8.859 | 126 s | 335 s | −4 s | 49,1 % | 36,1 % | 70,7 % |
| A | > 20 min | 1.065 | 181 s | 514 s | −14 s | 46,0 % | 36,7 % | 44,4 % |
| B | 0–2 min | 3.124 | 23 s | 72 s | −4 s | 44,0 % | 2,0 % | 92,7 % |
| B | 2–5 min | 3.345 | 48 s | 130 s | −7 s | 45,8 % | 16,1 % | 88,7 % |
| B | 5–10 min | 3.294 | 82 s | 210 s | −2 s | 49,5 % | 30,5 % | 77,8 % |
| B | 10–20 min | 1.212 | 116 s | 299 s | 50 s | 62,6 % | 47,9 % | 64,5 % |

Esses números não se comparam com `eta_*_p90_s` de `.perf/baselines.json`, que separa por antecedência real e só usa o último terço da gravação.

Só a tabela de horários, nas mesmas chegadas: p50 de 355 s e p90 de 1.558 s.

## App recém-aberto

Cada linha usa as mesmas chegadas, separadas pela antecedência real (a 10 min: de 9 a 11 min).
A e B são do sábado; D é o domingo, 2026-12-06, à noite (47 min, fora do repositório).
Cada célula traz o p90 e a parte dos ônibus que veio 1 min ou mais antes do previsto, a 10 min e sem modelo salvo.

| Gravação | Motor | Aquecido | 0 s | 16 s | 32 s | 60 s |
| --- | --- | --- | --- | --- | --- | --- |
| A e B | sem fator | 257 s, 30,5 % | 312 s, 47,1 % | 288 s, 39,3 % | 273 s, 30,8 % | 265 s, 29,2 % |
| A e B | com fator | 255 s, 29,2 % | 262 s, 21,1 % | 262 s, 24,1 % | 261 s, 25,9 % | 260 s, 27,2 % |
| D | sem fator | 230 s, 20,2 % | 353 s, 58,4 % | 285 s, 30,0 % | 252 s, 26,7 % | 256 s, 26,3 % |
| D | com fator | 220 s, 18,9 % | 245 s, 33,7 % | 245 s, 25,5 % | 245 s, 25,1 % | 245 s, 24,7 % |

- **Causa:** a tabela é mais lenta que os ônibus, e o motor leva de 16 a 32 s de dados para perceber.
- **Fator inicial (`MODEL_FLEET_START`, 0,85):** o ritmo da tabela já começa 15 % mais rápido, e os dados ao vivo o corrigem.
  Foi escolhido em A, mas os resultados de B e D já tinham sido vistos, então eles não são uma prova cega.
  A parte que veio 1 min ou mais antes caiu em todos os horizontes das três gravações.
  Um p90 piorou: em B, de 10 a 20 min, de 458 s para 494 s.
- **Modelo salvo no aparelho:** com o fator, a 10 min e 0 s, o p90 vai de 238 s para 179 s em B (modelo de A) e de 245 s para 232 s em D (modelo de B).
  Em B, porém, a parte que veio 1 min ou mais antes sobe de 20,2 % para 28,4 %; em D cai de 33,7 % para 24,7 %.
  O teste salva a frota inteira (176 a 269 kB); um celular vê menos linhas e ganha menos.
  O modelo vence em 7 dias e quando a rede muda, e nunca dá "confiável" a um ônibus com menos de 2 posições casadas.
- **Tempos da tabela por trecho:** não existem; a tabela só tem a duração da viagem inteira, e o motor já a usa.

## Faixa na tela

Até "2 min" a tela mostra um número; a partir de 3 min, a faixa medida ("6 a 9 min").
"Previsão incerta" sempre mostra faixa.
A tabela (`src/state/faixas.ts`) foi ajustada em A e B, aquecido e recém-aberto juntos, para conter de 75 % a 85 % das chegadas.

| Medida | A e B (as do ajuste) | D (fora do ajuste) |
| --- | --- | --- |
| Dentro da faixa | 80,3 % | 85,1 % |
| Antes do início da faixa | 7,7 % | 9,1 % |
| 1 min ou mais antes: do número, depois do início da faixa | 20,3 % → 2,8 % | 23,0 % → 3,9 % |
| Largura média | 6,6 min | 6,9 min |
| Dentro, de 10 a 20 min | 79,8 % | 84,1 % |
| Dentro, de 20 a 60 min | 76,7 % | 77,0 % (16 viagens; 20,8 % antes do início) |
| Dentro, recém-aberto | 77,1 % | 83,3 % |
| Dentro, incerta | 79,2 % | 79,9 % |

Ajustando só com B e provando em A, 70,1 % caem dentro, abaixo da meta; com B e D, 72,1 %.
Ajustando com A e provando em B, 82,2 % caem dentro, mas 12,9 % vêm antes do início.
A faixa muda com o dia: refaça a tabela quando houver dias úteis gravados.
O `--check` usa as gravações do ajuste; ele pega mudança no motor, não prova a faixa em outro dia.

## Hora de sair

"Como chegar" não diz a hora de sair a partir de um ônibus ao vivo, com linha informada ou provável, nem oferece aviso para ela.
O aviso saiu em 2026-12-10 e os textos "Saia em 6 min" e "Saia por volta de 23:31 · linha provável", em 2026-12-11: o dono só aceita aviso ou previsão por tempo quando as gravações provam que acertam a hora.

Medido nas duas gravações de 2026-12-05 (45.076 previsões de 380 viagens, uma amostra por minuto), só com ônibus de linha informada.
O aviso tocava quando o começo da faixa menos a caminhada ficava abaixo de 1 min; a espera é a hora em que o ônibus passou menos a hora em que o passageiro chegaria ao ponto.

| Caminhada | Avisos | Ônibus já passou | Espera de 0 a 2 min | Espera acima de 5 min | Melhor janela de 2 min |
| --------- | ------ | ---------------- | ------------------- | --------------------- | ---------------------- |
| 2 min     | 3.398  | 6 %              | 53 %                | 5 %                   | 57 %                   |
| 4 min     | 2.591  | 7 %              | 33 %                | 15 %                  | 41 %                   |
| 6 min     | 1.898  | 7 %              | 23 %                | 26 %                  | 33 %                   |
| 8 min     | 1.198  | 8 %              | 17 %                | 36 %                  | 28 %                   |
| 10 min    | 814    | 8 %              | 15 %                | 39 %                  | 26 %                   |
| 15 min    | 279    | 11 %             | 9 %                 | 53 %                  | 23 %                   |

A última coluna é o máximo que um ajuste fixo do momento alcançaria, escolhido depois de ver os dados: mudar a antecedência não resolve.
Com 6 min de caminhada, o ônibus estava entre 2,6 e 4,1 km do ponto quando o aviso tocava (80 % dos casos).
As gravações são de um dia só, o mesmo do ajuste das faixas.
Para saídas pela tabela horária, as gravações também não provam o momento.

## O que hoje pode enganar na tela

- **Ônibus mudo há mais de 3 min:** resolvido, não gera mais previsão.
  Eram 199 previsões de 19 viagens, com p50 de 357 s.
- **Faixa acima de 20 min:** no domingo, 20,8 % dos ônibus vieram antes do início dela (274 previsões, só 16 viagens).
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
