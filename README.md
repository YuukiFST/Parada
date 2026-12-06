# Parada

Quem espera ônibus em Cuiabá e Várzea Grande não sabe se o próximo vem em 2 ou em 40 minutos.
O Parada mostra os ônibus ao vivo no mapa, prevê a chegada em cada ponto e, quando nenhum ônibus está a caminho, mostra os horários programados.
É um PWA leve (Preact e MapLibre), feito para celular, na rua e em plano de dados pré-pago; toda a interface é em português.

- **Posições:** API pública "Linhas e Itinerários" da MTU (`mapamtu.hopto.org`), servida pela Function `/api/vehicles` no mesmo domínio, com cache curto.
  A fonte se atualiza a cada 16 s, em média; detalhes em `docs/fontes.md`.
- **Rede e horários:** linhas, trajetos, pontos e tabela programada em arquivos estáticos (`public/data/`), gerados por `scripts/network.ts`.
- **Previsões:** `src/engine` casa cada posição com o trajeto e usa um modelo de velocidade aprendido, guardado no navegador.

Um só estilo visual, em claro e escuro, alinhado ao design system da Vercel (`docs/DESIGN.md`).
Todo o painel segue uma grade de conteúdo com uma borda inicial e uma final, medida em `e2e/specs/alignment.spec.ts`.
O estilo "Vidro" foi retirado em 2026-12-05; uma preferência antiga guardada no aparelho é ignorada e apagada.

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

## Comandos

| Comando                | O que faz                                                                                                                                            |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install`         | instala as dependências                                                                                                                              |
| `pnpm dev`             | servidor de desenvolvimento com o feed real (`/api/vehicles` via proxy local)                                                                        |
| `pnpm dev` + `?fake=1` | só em desenvolvimento: rede e frota simuladas (`src/dev/fakes.ts`); `&frota=450` muda o tamanho da frota (padrão 40). Os dois sobrevivem à navegação |
| `pnpm build`           | build de produção em `dist/` (com service worker); `BASE_PATH=/caminho/` para publicar fora da raiz do domínio                                       |
| `pnpm preview`         | serve o `dist/` localmente, também com o proxy do feed                                                                                               |
| `pnpm check`           | typecheck, lint, formatação e testes unitários em paralelo                                                                                           |
| `pnpm e2e`             | testes de ponta a ponta (Flashwright), inclusive o build servido em `/sub/`                                                                          |
| `pnpm perf --check`    | ratchet de desempenho, bytes, precisão e dados móveis (cerca de 15 min; `.perf/README.md`)                                                           |
| `pnpm icons`           | regenera os ícones a partir de `public/icons/icon.svg`                                                                                               |

## Atualizar a rede e os horários

```sh
pnpm network            # usa o cache bruto em .cache/network/ quando existe
pnpm network --refresh  # baixa tudo de novo da API da MTU
pnpm places             # índice de lugares de Como chegar, do OpenStreetMap
```

Gera `public/data/network.json`, `public/data/schedules.json` e `public/data/places.json`.
O `network.json` também leva a duração mediana da viagem de cada trajeto em dia útil, sábado e domingo, que dá ao motor um ritmo inicial sem baixar os horários.
Faça isso quando a MTU publicar um novo GTFS (o app avisa quando a validade dos dados termina) e publique um novo build.

## Publicar no Cloudflare Pages (conta gratuita)

O Pages serve os arquivos de `dist/` e publica `functions/api/vehicles.ts` como `GET /api/vehicles`.
A Function só é publicada pela integração com Git ou pelo Wrangler: o envio por arrastar e soltar do painel não compila a pasta `functions/`.
Este guia usa a integração com Git, que não exige instalar nada.

1. Crie uma conta gratuita em `https://dash.cloudflare.com/sign-up` e confirme o e-mail.
2. O código fica no repositório público `https://github.com/YuukiFST/Parada`, com `pnpm-lock.yaml`, `public/data/` e `functions/` versionados.
3. No painel do Cloudflare, abra **Workers & Pages**, escolha **Create**, depois a aba **Pages** e **Connect to Git** (os nomes dos menus podem mudar com o tempo; o caminho é sempre criar um projeto Pages ligado a um repositório Git).
4. Autorize o Cloudflare na sua conta do GitHub e escolha o repositório `YuukiFST/Parada`.
5. Em **Set up builds and deployments**, preencha:
   - **Project name:** `parada` (vira o endereço `https://parada.pages.dev`);
   - **Production branch:** a branch principal do repositório (`main`);
   - **Framework preset:** `None`;
   - **Build command:** `pnpm build`;
   - **Build output directory:** `dist`;
   - **Root directory (advanced) > Path:** deixe vazio: o Pages procura a pasta `functions/` na raiz do projeto, ao lado de `package.json`, e publica `functions/api/vehicles.ts` como `/api/vehicles`.
6. Em **Environment variables (optional)**, crie:
   - `NODE_VERSION` = `24` (a imagem de build usa Node 22 se nada for dito; o projeto é testado no 24);
   - `PNPM_VERSION` = `12.10.1` (a imagem não descobre a versão pelo `pnpm-lock.yaml`; esta é a usada aqui).
     Não defina `BASE_PATH`: no Pages o site fica na raiz do domínio.
7. Clique em **Save and Deploy** e espere o build terminar (cerca de 1 minuto).
8. Abra `https://parada.pages.dev` e faça as verificações da seção seguinte.
9. Opcional: em **Custom domains**, ligue um domínio seu; o certificado HTTPS é emitido sozinho.

Cada push na branch de produção publica de novo; cada push em outra branch gera uma prévia com endereço próprio.
O `public/_headers` vai para `dist/` e dá cache longo aos arquivos com hash, cache curto a `data/` e nenhum cache a `sw.js` e `index.html`.
Esse arquivo não vale para as respostas da Function, que mandam os próprios cabeçalhos (`Cache-Control: no-store`, `ETag`).
Sem um `404.html` no build, o Pages responde `index.html` a qualquer caminho desconhecido, o que serve de reserva para um link antigo.

Limites do plano gratuito que importam aqui:

- **100.000 pedidos por dia à Function**, contados no plano Workers e zerados à meia-noite UTC.
  Um passageiro com ônibus na tela pede a cada 16 s, cerca de 225 pedidos por hora (60 com "Economia de dados"), então o limite cobre perto de 440 horas de uso por dia.
  Passando disso, `/api/vehicles` passa a falhar até a meia-noite UTC e o app mostra só horários programados.
- **10 ms de CPU por pedido** na Function e 50 subpedidos.
- **500 builds por mês**, um por vez, com no máximo 20 minutos cada.

### O que conferir na primeira publicação real

Nada disto pôde ser medido sem publicar; cada item diz como conferir, pelo DevTools do navegador (aba Rede) ou com `curl`.

- **Cache da Function na borda.** A Function guarda a frota reduzida no Cache API, que vale por data center e funciona também em `*.pages.dev`.
  Confira o cabeçalho `X-Cache` de `/api/vehicles`: em pedidos seguidos, de abas diferentes, deve aparecer `hit` na maior parte, e `miss` no máximo uma vez a cada atualização da fonte (cerca de 16 s).
- **ETag e 304.** O Cloudflare troca um ETag forte por um fraco (`W/"…"`) quando comprime a resposta; a Function aceita os dois.
  Abra uma linha e espere duas consultas sem mudança: a segunda deve voltar `304` sem corpo.
  Se só aparecer `200`, compare o `ETag` recebido com o `If-None-Match` enviado.
- **Compressão do recorte.** No plano gratuito o Cloudflare comprime JSON com Zstandard (ou Brotli e gzip, conforme o navegador).
  Confira `Content-Encoding` na resposta de `/api/vehicles?linhas=…` e compare o tamanho transferido com o tamanho do corpo; o recorte de uma linha deve ficar em poucos kB.
- **Escopo do service worker.** Em **Application > Service workers**, o `sw.js` deve estar ativo com escopo `https://parada.pages.dev/` (ou a raiz do seu domínio).
  Depois de uma visita, recarregue sem internet: o app deve abrir e dizer "Sem conexão".
  Publique uma mudança e confira que a versão nova entra sozinha na visita seguinte.
- **Geolocalização em HTTPS.** No celular, pelo endereço `https://`, toque no botão de localização: o navegador pede permissão uma vez e o ponto aparece.
  Siga o roteiro de `docs/localizacao.md` ("Checklist no celular").
- **CPU da Function.** Em **Workers & Pages > projeto > Functions**, confira se algum pedido passa de 10 ms de CPU (o limite gratuito), principalmente nos `miss`, que reduzem o feed inteiro.

### Verificado antes de publicar

- `pnpm build` gera `dist/` com `index.html`, `sw.js`, `manifest.webmanifest`, `_headers`, `assets/`, `data/`, `fonts/` e `icons/`, e nenhum arquivo `404.html`.
- `functions/` tem só `functions/api/vehicles.ts`, que exporta `onRequest` e importa o código comum de `src/realtime/`; o teste da Function fica em `src/realtime/pagesFunction.test.ts`, porque todo arquivo em `functions/` vira rota.
- A Function foi chamada localmente pelo Node com o feed real (`docs/design/review/r3-fechamento.md`, passo 9); o Wrangler não está instalado nesta máquina e não foi usado.
- `pnpm e2e` serve o mesmo build em `/sub/` e confere fontes, dados, service worker e recarga de um link direto.

## Limitações conhecidas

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
