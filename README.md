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

## Publicar no Cloudflare (conta gratuita)

O caminho principal é um Worker com arquivos estáticos, criado pelo painel a partir do repositório Git.
O Worker serve os arquivos de `dist/` e responde `/api/*` com as mesmas Functions de `functions/api/`, sem copiar a lógica delas.
O Pages continua funcionando com o mesmo repositório e fica descrito como alternativa, mais abaixo.

### Como o Worker está montado

- `wrangler.jsonc` (raiz): Worker `parada`, entrada `worker/index.ts`, arquivos estáticos de `dist/`.
  `assets.run_worker_first: ["/api/*"]` faz só `/api/*` passar pelo Worker antes dos arquivos.
  Qualquer outro pedido é servido direto de `dist/`, de graça e sem contar no limite de pedidos.
- `assets.not_found_handling: "single-page-application"`: um caminho desconhecido aberto no navegador recebe `index.html`, como o Pages fazia sem um `404.html`.
- `worker/index.ts` importa cada handler de `functions/api/` e o chama com o contexto que uma Function do Pages espera (`request`, `env`, `params`, `data`, `waitUntil`, `next`).
  As rotas ficam numa tabela de uma linha por endpoint (`ROUTES`).
  O import usa um template literal, então o empacotador do Wrangler (esbuild) inclui todo `functions/api/*.ts` que existir no build.
  Uma rota listada cujo arquivo ainda não existe responde 404 em vez de quebrar o build; é assim que `/api/memoria` já está na tabela antes de `functions/api/memoria.ts` existir.
  Um endpoint novo é um arquivo em `functions/api/` e uma linha em `ROUTES`.
- `.node-version` diz `24`, a versão em que o projeto é testado; a imagem de build lê esse arquivo.
- `package.json` → `packageManager: "pnpm@12.10.1"`: a imagem de build ativa essa versão do pnpm pelo Corepack (o padrão dela é o pnpm 9).
  O pnpm 12 grava essa versão também no começo do `pnpm-lock.yaml`.
- `public/_headers` vale igual no Worker: o arquivo vai para `dist/` e os arquivos estáticos respeitam a mesma sintaxe do Pages.
  Ele não vale para as respostas do Worker, que mandam os próprios cabeçalhos (`Cache-Control: no-store`, `ETag`, `X-Cache`); no Pages era igual.

### Passo a passo

1. Crie uma conta gratuita em `https://dash.cloudflare.com/sign-up` e confirme o e-mail.
2. O código fica no repositório público `https://github.com/YuukiFST/Parada`, com `pnpm-lock.yaml`, `public/data/`, `functions/`, `worker/` e `wrangler.jsonc` versionados.
3. No painel, abra **Workers & Pages**, escolha **Create application** e depois **From Git repository** (os nomes dos menus podem mudar com o tempo).
4. Autorize o Cloudflare na sua conta do GitHub e escolha o repositório `YuukiFST/Parada`.
5. Preencha o formulário:
   - **Project name / Worker name:** `parada`.
     Tem de ser igual ao `name` de `wrangler.jsonc`, ou o build falha.
   - **Build command:** `pnpm run build`;
   - **Deploy command:** `npx wrangler deploy`;
   - **Preview command:** `npx wrangler preview` (o padrão);
   - **Root directory:** deixe vazio (a raiz, onde estão `package.json` e `wrangler.jsonc`).
     Não crie variáveis de ambiente: a versão do Node vem de `.node-version` e a do pnpm de `packageManager`.
     Não defina `BASE_PATH`: o site fica na raiz do domínio.
6. Confirme e espere o build terminar (cerca de 1 minuto: instalar dependências, `vite build`, `wrangler deploy`).
7. Abra `https://parada.<seu-subdomínio>.workers.dev` (o subdomínio da conta aparece em **Workers & Pages**) e faça as verificações de "O que conferir na primeira publicação real".
8. Opcional: em **Settings > Domains & Routes**, ligue um domínio seu; o certificado HTTPS é emitido sozinho.

Cada push em `main` roda o build e publica a versão nova como a ativa.
Cada push em outra branch roda o **Preview command** e gera uma prévia com endereço próprio, sem mexer na versão publicada.

Para conferir antes de publicar, nesta máquina: `pnpm build`, depois `npx wrangler deploy --dry-run` (empacota sem publicar) e `npx wrangler dev --port 8799` (o app e `/api/*` em `http://localhost:8799`).
O Wrangler não é dependência do projeto: o `npx` baixa a versão atual para o cache do npm.
Ele grava estado local em `.wrangler/`, ignorado pelo Git; apague a pasta depois, porque o `pnpm lint` lê os arquivos temporários dela.

### Limites do plano gratuito que importam aqui

- **100.000 pedidos por dia ao Worker**, zerados à meia-noite UTC.
  Só `/api/*` conta: pedidos aos arquivos estáticos são grátis e ilimitados.
  Um passageiro com ônibus na tela pede a cada 16 s (a fonte atualiza a cada cerca de 15,8 s, `docs/dados-moveis.md`), cerca de 225 pedidos por hora, ou 60 por hora com "Economia de dados".
  O limite cobre então perto de 440 horas de uso por dia (100.000 ÷ 225), ou 1.660 horas em economia.
  O app não pede nada sem ônibus na tela, com a aba escondida ou sem conexão, então abrir o app sem favoritas não gasta pedido.
  Passando do limite, `/api/*` responde erro (429 ou a página de erro 1027, conforme a página da documentação) até a meia-noite UTC; o app continua abrindo pelos arquivos estáticos e mostra só horários programados.
- **10 ms de CPU por pedido** e 50 subpedidos.
  Só um `miss` reduz o feed inteiro da fonte; os outros filtram a cópia guardada.
- **Builds:** 3.000 minutos por mês, um por vez, no máximo 20 minutos cada.
- **Arquivos estáticos:** até 20.000 arquivos por versão e 25 MiB por arquivo; o build tem pouco mais de 50.

### Alternativa: Cloudflare Pages

Se o painel oferecer o fluxo do Pages, o mesmo repositório funciona sem mudança: o Pages publica `functions/api/*.ts` como rotas e serve `dist/`.

1. Em **Workers & Pages > Create**, aba **Pages**, **Connect to Git**, escolha `YuukiFST/Parada`.
2. Preencha **Project name** `parada` (endereço `https://parada.pages.dev`), **Production branch** `main`, **Framework preset** `None`, **Build command** `pnpm build`, **Build output directory** `dist`, **Root directory** vazio.
3. Em **Environment variables**, crie `PNPM_VERSION` = `12.10.1`: a documentação do Pages só cita essa variável para escolher o pnpm, não o campo `packageManager`.
   O Node já vem de `.node-version`, que o Pages também lê.
4. **Save and Deploy**.

O `wrangler.jsonc` da raiz não tem `pages_build_output_dir`; a documentação do Pages diz que um arquivo assim fica só para desenvolvimento local e que chaves como `main` não valem para o Pages.
O que um build do Pages pela integração com Git faz com ele não está documentado: se o build reclamar, confira o log.
No Pages, o limite gratuito de 100.000 pedidos por dia vale para a Function, com as mesmas contas acima.

### O que conferir na primeira publicação real

Nada disto pôde ser medido sem publicar; cada item diz como conferir, pelo DevTools do navegador (aba Rede) ou com `curl`.
Os exemplos usam o endereço do Worker; no Pages, troque por `https://parada.pages.dev`.

- **Cache do Worker na borda (`workers.dev`).** O handler guarda a frota reduzida no Cache API (`caches.default`), que vale por data center.
  A documentação diz que o Cache API funciona em domínios próprios e nas Functions do Pages, mas não cita `*.workers.dev`.
  Confira o cabeçalho `X-Cache` de `/api/vehicles`: em pedidos seguidos, de abas diferentes, deve aparecer `hit` na maior parte, e `miss` no máximo uma vez a cada atualização da fonte (cerca de 16 s).
  Se aparecer `miss` demais em `workers.dev`, a cópia em memória de cada isolate ainda segura a fonte, mas ligar um domínio próprio dá o Cache API garantido.
- **ETag e 304.** O Cloudflare troca um ETag forte por um fraco (`W/"…"`) quando comprime a resposta; o handler aceita os dois.
  Abra uma linha e espere duas consultas sem mudança: a segunda deve voltar `304` sem corpo.
  Com `curl`: `curl -sI "https://parada.<subdomínio>.workers.dev/api/vehicles?linhas=…"` dá o `ETag`; repita com `-H 'If-None-Match: <etag>'` e espere `304`.
- **Compressão do recorte.** Confira `Content-Encoding` na resposta de `/api/vehicles?linhas=…` (gzip, Brotli ou Zstandard, conforme o navegador) e compare o tamanho transferido com o tamanho do corpo; o recorte de uma linha deve ficar em poucos kB.
- **Cabeçalhos dos arquivos.** `sw.js`, `registerSW.js`, `manifest.webmanifest` e `/` devem vir com `Cache-Control: no-cache`; `assets/*` com `public, max-age=31536000, immutable`; `data/*` com `public, max-age=300, must-revalidate`.
  Um link direto (por exemplo `/linha/604`) recebe `index.html` com o cabeçalho padrão dos arquivos estáticos, `public, max-age=0, must-revalidate`, que também obriga a revalidar a cada visita.
- **Escopo do service worker.** Em **Application > Service workers**, o `sw.js` deve estar ativo com escopo `https://parada.<subdomínio>.workers.dev/` (ou a raiz do seu domínio).
  Depois de uma visita, recarregue sem internet: o app deve abrir e dizer "Sem conexão".
  Publique uma mudança e confira que a versão nova entra sozinha na visita seguinte.
- **Geolocalização em HTTPS.** No celular, pelo endereço `https://`, toque no botão de localização: o navegador pede permissão uma vez e o ponto aparece.
  Siga o roteiro de `docs/localizacao.md` ("Checklist no celular").
- **CPU do Worker.** Em **Workers & Pages > parada > Observability** (os logs estão ligados em `wrangler.jsonc`), confira se algum pedido passa de 10 ms de CPU, principalmente nos `miss`, que reduzem o feed inteiro.

### Verificado antes de publicar

Em 2026-12-05, nesta máquina, com Wrangler 4.171.0 baixado pelo `npx`:

- `pnpm build` gera `dist/` com `index.html`, `sw.js`, `manifest.webmanifest`, `_headers`, `assets/`, `data/`, `fonts/` e `icons/`, e nenhum `404.html`; o build do app não mudou.
- `npx wrangler deploy --dry-run` lê os arquivos de `dist/`, mostra o binding `env.ASSETS` e empacota `worker/index.ts` com `functions/api/vehicles.ts`.
- `npx wrangler dev` local, conferido com `curl`: `/` serve o app com `no-cache`; `/linha/604` serve `index.html`; `sw.js`, `registerSW.js` e `manifest.webmanifest` vêm com `no-cache`; `assets/*` com o cache longo; `/api/vehicles?linhas=…` e `?ids=…` respondem o formato compacto (`f: 2`) com `ETag`; o mesmo pedido com `If-None-Match` (forte ou `W/`) volta `304`; `/api/memoria` e outros caminhos de `/api/` sem arquivo voltam `404`; `OPTIONS /api/vehicles` volta `204`.
- Isso roda o runtime local do Wrangler (workerd), não a borda do Cloudflare: o Cache API, a compressão e os limites reais só aparecem depois de publicar.
- `functions/` continua válido para o Pages; o teste da Function fica em `src/realtime/pagesFunction.test.ts`, porque todo arquivo em `functions/` vira rota.
- `pnpm e2e` serve o mesmo build em `/sub/` e confere fontes, dados, service worker e recarga de um link direto.

### Fontes (documentação do Cloudflare lida em 2026-12-05)

- Arquivos estáticos em Workers: `https://developers.cloudflare.com/workers/static-assets/` e `https://developers.cloudflare.com/workers/static-assets/binding/` (`directory`, `binding`, `not_found_handling`, `run_worker_first`).
- Single-page application: `https://developers.cloudflare.com/workers/static-assets/routing/single-page-application/`.
- Worker junto dos arquivos: `https://developers.cloudflare.com/workers/static-assets/routing/worker-script/`.
- `_headers` em Workers e cabeçalhos padrão: `https://developers.cloudflare.com/workers/static-assets/headers/`.
- Cobrança e limites dos arquivos estáticos: `https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/`.
- Migrar do Pages: `https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/`.
- Configuração do Wrangler: `https://developers.cloudflare.com/workers/wrangler/configuration/`; data de compatibilidade: `https://developers.cloudflare.com/workers/configuration/compatibility-dates/`.
- Cache API: `https://developers.cloudflare.com/workers/runtime-apis/cache/`.
- Limites: `https://developers.cloudflare.com/workers/platform/limits/`.
- Workers Builds: `https://developers.cloudflare.com/workers/ci-cd/builds/`, `https://developers.cloudflare.com/workers/ci-cd/builds/configuration/`, `https://developers.cloudflare.com/workers/ci-cd/builds/build-image/` e `https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/`.
- Comandos do Wrangler: `https://developers.cloudflare.com/workers/wrangler/commands/workers/`.
- Pages: `https://developers.cloudflare.com/pages/functions/wrangler-configuration/` e `https://developers.cloudflare.com/pages/configuration/build-image/`.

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
