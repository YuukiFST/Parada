# Limitações conhecidas


- **Atraso da fonte.** Cada posição que a MTU publica já tem de 30 a 60 segundos quando chega.
  O app projeta o ônibus para frente, mas uma freada ou um desvio só aparece no envio seguinte.
  Nas duas gravações de 2026-12-05 (`fixtures/live/`, 45 e 30 min), em 2,0 % e 2,5 % das amostras o ônibus desenhado fica a mais de 500 m de onde estava, e mais de 90 % desses casos vêm desse atraso.
- **Sentido errado na fonte.** A MTU informa o sentido (ida ou volta) errado em cerca de 1,2 % do tempo de ônibus em circulação.
  O app não usa o sentido informado: ele confere pelo movimento e corrige, no p90 em até cerca de 19 s.
  Enquanto o sentido não se confirma, o ônibus aparece como "posição em confirmação", parado no último ponto informado.
  Esses números são travados em `pnpm perf --check` (`.perf/README.md`).
- **Ônibus sem linha.** De metade a dois terços da frota chega sem a linha.
  Quando o app reconhece a rota pelo movimento, mostra a linha como "provável" (contorno tracejado, "~" antes do número) e a previsão nunca passa de "aproximada".
  Os demais aparecem em cinza, só com o número do carro, e não entram nas previsões.
- **Pontos fora do lugar na origem.** Alguns trajetos do cadastro da MTU têm pontos longe da rua ou fora de ordem, e a previsão nesses pontos pode sair errada.
  Os casos mais visíveis: linha R01 (trajeto 182), 340 (trajeto 0), 853 (trajeto 240), A07 (trajeto 196) e A16 (trajeto 169); a correção precisa vir da MTU.
- **Horário só no primeiro ponto.** A tabela traz só a saída do ponto inicial e a duração da viagem.
  O horário "programado" nos outros pontos é uma estimativa pela distância, não um horário oficial.
- **Feriados.** São tratados como dias normais (útil, sábado ou domingo); a fonte não informa a tabela especial.
- **Fonte não documentada.** Posições, linhas e horários vêm de um endereço da MTU sem documentação pública nem garantia.
  Se ele mudar ou sair do ar, as posições ao vivo param até o app ser ajustado; linhas, pontos e horários já baixados continuam funcionando.

O service worker guarda o app, os dados da rede (por versão de conteúdo, `data/<arquivo>?v=<hash>`) e os blocos do mapa, com limite de entradas e validade.
O feed ao vivo nunca é guardado: sem internet o app abre, mostra linhas, pontos e horários programados, e avisa que as posições precisam de conexão.
