# Detalhes do produto

## O que aparece no mapa e quanto custa em dados

O app não mostra a frota inteira ao abrir.
Sem linha favorita, o mapa abre sem ônibus, o chip diz "Nenhuma linha no mapa" e Início explica como pôr ônibus nele; nenhuma posição é baixada.
Com favoritas, aparecem só os ônibus delas.
Ao abrir uma linha, um ponto, um ônibus ou Perto, o mapa troca para os ônibus daquela tela.
O app pede ao `/api/vehicles` só esse recorte, em formato compacto e com 304 quando nada mudou, e não pergunta nada com a aba escondida ou sem conexão.

Na medida de 2026-12-05, quem acompanha duas linhas favoritas gasta cerca de 1,1 MB por hora de posições (antes, 2,3 MB/h para qualquer passageiro com o app aberto).
A rede de linhas é baixada uma vez por versão.
O código que a primeira tela não usa (vistas de linha, ponto e ônibus, Como chegar, localização) só é baixado quando o passageiro chega nele.
Detalhes e números: `docs/dados-moveis.md`.

**Economia de dados** (Início → "Economia de dados", ou ligada sozinha quando o navegador pede Save-Data): posições a cada 1 min, cerca de 0,2 MB por hora numa linha, e fontes do sistema no lugar da Geist.
O app avisa enquanto o modo está ligado, e a idade de cada posição continua sendo a real.

## Como chegar

Digite um lugar ("Shopping", "UFMT") na busca, toque em "Como chegar aqui" num ponto, use "Ir para" (Casa, Trabalho, destinos recentes, "Escolher no mapa") ou segure o dedo no mapa.
A lista mostra até 3 opções (mais 3 num toque) com a linha, o ponto onde pegar, a caminhada, a duração como faixa ("32–45 min") e o próximo ônibus que dá tempo de pegar.
A partida é ao vivo só quando um ônibus com linha informada vem aí; senão, é o horário programado.
A opção aberta mostra o passo a passo e o trecho no mapa.
"Acompanhar viagem" avisa "Desça no próximo ponto" pela localização do próprio passageiro, com o app aberto.

- O planejador e os lugares só são baixados no primeiro uso (cerca de 22 kB e 4 kB de código, mais 71 kB do índice de lugares, comprimidos) e ficam guardados para usar sem internet.
- Casa e Trabalho ficam só no aparelho.
- O caminho a pé pelas ruas vem de um servidor de terceiros (FOSSGIS) só depois que o passageiro aceita; sem isso, é uma estimativa em linha reta com 36 % a mais, e a tela diz "caminho estimado".

Limites:

- **Faixas largas à noite.** O horário programado num ponto que não é o primeiro pode errar 12 min para cada lado (medido no `delay` da fonte).
  Com um ônibus a cada 80 min, a faixa chega a "11–114 min", porque perder o ônibus significa esperar o próximo.
- **Tempo dentro do ônibus.** Estimado pela velocidade aprendida pelo motor ou, sem ela, pela tabela corrigida em 15 %.
  A faixa usa o p10 e o p90 medidos (0,69 a 1,40 vez a estimativa), só num sábado à tarde.
- **Sem baldeação dupla, sem tarifa.** Até 1 baldeação por padrão; a regra de integração da tarifa não é considerada.
- **Lugares do OpenStreetMap.** Só lugares com nome, sem endereços com número.
  Alguns nomes não batem com o que se fala; a rodoviária de Cuiabá se chama "Terminal Rodoviário Engenheiro Cássio Veiga de Sá" e aparece primeiro ao buscar "rodoviária".
- **Pontos longe da porta.** O aeroporto Marechal Rondon não tem ponto a menos de 800 m; a lista oferece "Aceitar caminhar até 1,5 km".
- **Trajetos com pontos fora da rua** (como o 164 da linha 330): onde a distância pela rua fica menor que a reta entre dois pontos, o tempo usa 1,25 vez a reta, e a opção avisa que os pontos podem estar fora do lugar.

## Localização

O app só pede a localização quando o passageiro toca num controle de localização, abre Perto ou planeja uma viagem saindo de "Sua localização"; abrir o app não pede permissão.
Ele liga o GPS por no máximo 25 s por pedido, fica com a posição mais precisa e não com a última, e diz quando ela é aproximada ("Localização aproximada, ±350 m.", distâncias com "~").
O passageiro pode arrastar o ponto ou usar "Ajustar no mapa"; uma posição escolhida à mão aparece como "Local escolhido por você", também na partida de Como chegar.
A posição nunca vai para a URL nem para um servidor do Parada.
Geolocalização só funciona em HTTPS (ou em `localhost`).
Desenho, limites e o roteiro de teste no celular: `docs/localizacao.md`.

## Atualizar a rede e os horários

```sh
pnpm network            # usa o cache bruto em .cache/network/ quando existe
pnpm network --refresh  # baixa tudo de novo da API da MTU
pnpm places             # índice de lugares de Como chegar, do OpenStreetMap
```

Gera `public/data/network.json`, `public/data/schedules.json` e `public/data/places.json`.
O `network.json` também leva a duração mediana da viagem de cada trajeto em dia útil, sábado e domingo, que dá ao motor um ritmo inicial sem baixar os horários.
Faça isso quando a MTU publicar um novo GTFS (o app avisa quando a validade dos dados termina) e publique um novo build.

