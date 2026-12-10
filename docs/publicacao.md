# Publicação no Cloudflare


O caminho principal é um Worker com arquivos estáticos, criado pelo painel a partir do repositório Git.
O Worker serve os arquivos de `dist/` e responde `/api/*` com as mesmas Functions de `functions/api/`, sem copiar a lógica delas.
O Pages continua funcionando com o mesmo repositório e fica descrito como alternativa, mais abaixo.

## Como o Worker está montado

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

## Passo a passo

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

## Limites do plano gratuito que importam aqui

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

## Aviso com o Parada fechado (Durable Object e chaves VAPID)

O Worker principal tem um Durable Object (`Avisos`, migração `avisos-v1` em `wrangler.jsonc`), criado pelo próprio `wrangler deploy`.
O aviso só liga depois de guardar dois segredos, `VAPID_PUBLICA` e `VAPID_PRIVADA`; o passo a passo e como voltar atrás estão em `docs/avisos.md`.
Sem eles o app diz que o aviso só vale com o Parada aberto.
Para conferir antes de publicar, `node scripts/aviso/local.ts` roda o Worker e o Durable Object nesta máquina.

## O coletor (segundo Worker, opcional)

`coletor/` é um Worker separado, publicado à mão, que grava a frota a cada minuto e alimenta `/api/ritmo` e, com a última linha de cada ônibus, `/api/memoria`.
O app funciona sem ele.
O `wrangler.jsonc` da raiz já liga o banco D1 desta conta: para publicar em outra, troque o `database_id` nele e em `coletor/wrangler.jsonc`.
O passo a passo completo, com as fontes, a conferência e como voltar atrás, está em `coletor/README.md`; em resumo, na raiz do repositório:

```
npx wrangler login
npx wrangler d1 create parada --location enam                               # cole o id em coletor/wrangler.jsonc
npx wrangler d1 migrations apply parada --remote -c coletor/wrangler.jsonc
npx wrangler deploy -c coletor/wrangler.jsonc
```

Depois, confira o estado e a CPU do coletor.
Para parar a coleta, use `"crons": []` em `coletor/wrangler.jsonc` e publique o coletor de novo.
**Ao atualizar `public/data/`, publique também o coletor**: um ritmo calculado com outra versão dos dados não vale (hoje nenhuma tela lê o ritmo).

## Alternativa: Cloudflare Pages

Se o painel oferecer o fluxo do Pages, o mesmo repositório funciona sem mudança: o Pages publica `functions/api/*.ts` como rotas e serve `dist/`.

1. Em **Workers & Pages > Create**, aba **Pages**, **Connect to Git**, escolha `YuukiFST/Parada`.
2. Preencha **Project name** `parada` (endereço `https://parada.pages.dev`), **Production branch** `main`, **Framework preset** `None`, **Build command** `pnpm build`, **Build output directory** `dist`, **Root directory** vazio.
3. Em **Environment variables**, crie `PNPM_VERSION` = `12.10.1`: a documentação do Pages só cita essa variável para escolher o pnpm, não o campo `packageManager`.
   O Node já vem de `.node-version`, que o Pages também lê.
4. **Save and Deploy**.

O `wrangler.jsonc` da raiz não tem `pages_build_output_dir`; a documentação do Pages diz que um arquivo assim fica só para desenvolvimento local e que chaves como `main` não valem para o Pages.
O que um build do Pages pela integração com Git faz com ele não está documentado: se o build reclamar, confira o log.
No Pages, o limite gratuito de 100.000 pedidos por dia vale para a Function, com as mesmas contas acima.

## O que conferir na primeira publicação real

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

## Verificado antes de publicar

Em 2026-12-05, nesta máquina, com Wrangler 4.171.0 baixado pelo `npx`:

- `pnpm build` gera `dist/` com `index.html`, `sw.js`, `manifest.webmanifest`, `_headers`, `assets/`, `data/`, `fonts/` e `icons/`, e nenhum `404.html`; o build do app não mudou.
- `npx wrangler deploy --dry-run` lê os arquivos de `dist/`, mostra o binding `env.ASSETS` e empacota `worker/index.ts` com `functions/api/vehicles.ts`.
- `npx wrangler dev` local, conferido com `curl`: `/` serve o app com `no-cache`; `/linha/604` serve `index.html`; `sw.js`, `registerSW.js` e `manifest.webmanifest` vêm com `no-cache`; `assets/*` com o cache longo; `/api/vehicles?linhas=…` e `?ids=…` respondem o formato compacto (`f: 2`) com `ETag`; o mesmo pedido com `If-None-Match` (forte ou `W/`) volta `304`; `/api/memoria` e outros caminhos de `/api/` sem arquivo voltam `404`; `OPTIONS /api/vehicles` volta `204`.
- Isso roda o runtime local do Wrangler (workerd), não a borda do Cloudflare: o Cache API, a compressão e os limites reais só aparecem depois de publicar.
- `functions/` continua válido para o Pages; o teste da Function fica em `src/realtime/pagesFunction.test.ts`, porque todo arquivo em `functions/` vira rota.
- `pnpm e2e` serve o mesmo build em `/sub/` e confere fontes, dados, service worker e recarga de um link direto.

## Fontes (documentação do Cloudflare lida em 2026-12-05)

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

