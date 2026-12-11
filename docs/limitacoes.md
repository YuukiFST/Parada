# Limitações conhecidas


- **Atraso da fonte.** Cada posição que a MTU publica já tem de 30 a 60 segundos quando chega.
  O app projeta o ônibus para frente, mas uma freada ou um desvio só aparece no envio seguinte.
  Nas duas gravações de 2026-12-05 (`fixtures/live/`, 45 e 30 min), em 2,1 % e 2,6 % das amostras o ônibus desenhado fica a mais de 500 m de onde estava, e cerca de 90 % desses casos vêm desse atraso.
- **Sentido errado na fonte.** A MTU informa o sentido (ida ou volta) errado em cerca de 1,2 % do tempo de ônibus em circulação.
  O app não usa o sentido informado: ele confere pelo movimento e corrige, no p90 em até cerca de 19 s.
  Enquanto o sentido não se confirma, o ônibus aparece como "posição em confirmação", parado no último ponto informado.
  Esses números são travados em `pnpm perf --check` (`.perf/README.md`).
- **Ônibus sem linha.** De metade a dois terços da frota chega sem a linha.
  Quando o app reconhece a rota pelo movimento, mostra a linha como "provável" (contorno tracejado, "~" antes do número) e a previsão nunca passa de "aproximada".
  Os demais aparecem em cinza, só com o número do carro, e não entram nas previsões.
- **Pontos fora do lugar na origem.** Alguns trajetos do cadastro da MTU têm pontos longe do trajeto desenhado.
  Nesses pontos (mais de 150 m do trajeto, `src/data/offPath.ts`) o app não mostra previsão nem horário estimado, e diz por quê.
  Em outros, o próprio trajeto não é a rua por onde os ônibus passam: linha R01 (trajeto 182), 340 (trajeto 0), 853 (trajeto 240), A07 (trajeto 196) e A16 (trajeto 169).
  Nas gravações de 2026-12-05, a parte das posições em movimento a mais de 60 m do trajeto foi de 3 em 3 na R01, 88 % na 340, 86 % na A07, 29 % na 853 e 7 % na A16 (um ou dois ônibus por linha).
  Em trechos curtos, o mesmo acontece na A02 ida (21 %), 306 volta (11 %), A08 volta (8 %), 205 volta (4 %), 008A volta (3 %) e 605 volta (2 %).
  Enquanto está fora do trajeto, o ônibus aparece assim e sem previsão; os horários estimados continuam, marcados como estimativa.
  Os dados de 2026-12-06 não mudaram esses trajetos, e a MTU publica um só desenho de cada um: a correção precisa vir dela.
- **Trajetos renumerados.** A MTU troca os números dos trajetos a cada carga de dados.
  O app acha o trajeto pela linha, pelo sentido e pelo letreiro (`src/engine/feedTrajeto.ts`), mas só mostra um desvio ou uma tabela nova depois de `pnpm network` e de uma nova publicação; nada avisa sozinho que a MTU carregou dados novos.
- **Letreiro que diz a origem.** Em parte das linhas o letreiro da MTU diz de onde o ônibus sai ("Saída Jd. Gramado" na 604 que vai ao Liceu, "Term Cpa 3" em quem sai do CPA 3).
  O app mostra como destino o lugar onde cada sentido termina, achado pelos pontos e pelos letreiros das outras linhas (`letreiroDestinations`, `scripts/network.ts`): em 2026-12-09, 61 linhas trocam o texto.
  Uma linha sem essa prova guarda o letreiro como destino; a 023 (letreiro "Santo Antonio" na ida que sai de Santo Antônio) é uma delas.
- **Nenhum ônibus localizado.** Um ônibus pode circular sem informar a linha, então o app diz "nenhum localizado", nunca que não há ônibus.
- **Horário só no primeiro ponto.** A tabela traz só a saída do ponto inicial e a duração da viagem.
  O horário "programado" nos outros pontos é uma estimativa pela distância, não um horário oficial.
- **Feriados.** A fonte não informa a tabela especial: em feriado ela manda a do dia da semana.
  O app avisa do feriado, põe "~" nos horários e não marca a próxima saída.
  A lista (nacionais, Mato Grosso, Cuiabá e Várzea Grande) está em `src/data/holidays.ts`; pontos facultativos, como o Carnaval, não estão nela.
- **Aviso com o Parada fechado.** Ele toca quando a fonte mostra o ônibus chegando no ponto escolhido, então depende do atraso dela (30 a 60 s).
  Nas gravações de `fixtures/live/`, 98 % dos avisos ficam a até 1 min de o ônibus passar no ponto e 99 % a até 2 min; pontos a menos de 1,5 km do começo da linha não foram medidos (`pnpm eval:cerca`).
  Pontos a menos de 275 m do começo da linha só avisam com o Parada aberto.
  Um ônibus sem linha informada só dispara como "linha provável".
  Só vale por 2 horas, e no iPhone só com o Parada na Tela de Início (`docs/avisos.md`).
- **Fonte não documentada.** Posições, linhas e horários vêm de um endereço da MTU sem documentação pública nem garantia.
  Se ele mudar ou sair do ar, as posições ao vivo param até o app ser ajustado; linhas, pontos e horários já baixados continuam funcionando.

O service worker guarda o app, os dados da rede (por versão de conteúdo, `data/<arquivo>?v=<hash>`) e os blocos do mapa, com limite de entradas e validade.
O feed ao vivo nunca é guardado: sem internet o app abre, mostra linhas, pontos e horários programados, e avisa que as posições precisam de conexão.
