# Gravar a frota

O gravador guarda cada atualização da frota inteira que a MTU publica, sem parar, por semanas.
É a base para aprender os tempos reais de viagem (`docs/ROTEIRO.md`, P4).
Só precisa de Node 24; não precisa de `pnpm install`.

## Usar

```sh
node gravar.mjs                          # começa; uma linha de status por minuto
node gravar.mjs --parar                  # encerra, de qualquer terminal (Ctrl+C também serve)
node scripts/gravacao-relatorio.mjs      # cobertura por dia (--dias=7 para os últimos 7)
```

- Rodar de novo com um gravador ativo não abre outro: o segundo avisa e sai.
- Na linha de status, "lacunas" são perdas nossas; "silêncios da fonte" são períodos em que a MTU respondeu sem nada novo.
- O mesmo texto fica em `gravacoes/gravador.log`.
- `node gravar.mjs 45` grava 45 minutos e sai.
- `--pasta=D:\gravacoes` muda o destino; use a mesma opção no `--parar` e no relatório.
- Com menos de 500 MB livres no disco, o gravador para com um aviso (`--minimo-livre-mb=` muda o limite).

Rode na pasta principal do projeto, não num worktree temporário: `gravacoes/` fica fora do Git, e apagar o worktree ou rodar `git clean -x` apaga as gravações.

## Começar junto com o Windows

Abra o PowerShell **como administrador**, entre na pasta do projeto e cole:

```powershell
$acao = New-ScheduledTaskAction -Execute (Get-Command node).Source -Argument 'gravar.mjs' -WorkingDirectory (Get-Location).Path
$quando = New-ScheduledTaskTrigger -AtStartup
$quem = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType S4U
$regras = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 5)
Register-ScheduledTask -TaskName 'Parada gravador' -Action $acao -Trigger $quando -Principal $quem -Settings $regras
Start-ScheduledTask -TaskName 'Parada gravador'
```

A tarefa roda sem janela, mesmo antes do login; acompanhe por `gravacoes/gravador.log`.
`ExecutionTimeLimit` zero é necessário: o padrão do Windows encerra uma tarefa depois de 3 dias.

- Parar até a próxima vez que o Windows ligar: `node gravar.mjs --parar`; se der acesso negado, `Stop-ScheduledTask -TaskName 'Parada gravador'` como administrador.
- Remover: `Unregister-ScheduledTask -TaskName 'Parada gravador'`.

Com o computador suspenso não há gravação.
Para não suspender na tomada: `powercfg /change standby-timeout-ac 0`.

## Espaço em disco

Medido em 2026-12-06 (domingo, 20h20 às 20h43, cerca de 260 ônibus por atualização): 37 atualizações, 287.612 bytes, 7,8 kB cada.

| Situação | Por dia | Por semana |
| --- | --- | --- |
| Ritmo daquela noite (fonte falhando, uma atualização a cada 36 s) | 18 MB | 126 MB |
| Mesmo tamanho, fonte no ritmo normal (15,9 s) | 42 MB | 296 MB |
| O dia inteiro com o tamanho de um sábado à tarde (12,2 kB) | 66 MB | 465 MB |

Reserve 0,5 GB por semana.
Um dia útil ainda não foi medido e pode passar um pouco disso no pico.

## O que a medição mostrou sobre a fonte

O gravador pegou as 37 atualizações publicadas, mas no ritmo normal seriam cerca de 87.
A MTU respondeu HTTP 200 a todos os 86 pedidos, e muitas vezes repetiu a atualização anterior.
Os intervalos foram de 16, 42, 67, 93 e 118 s: degraus de cerca de 25,6 s, como se o servidor da MTU esperasse uns 10 s pela Cittati, desistisse e tentasse no ciclo seguinte (hipótese).
Por isso a meta de 95 % conta o que a fonte publicou, e o relatório mostra à parte o ritmo da fonte e o tempo que ela ficou sem publicar.

## Arquivos

`gravacoes/AAAA-MM-DD/HH.ndjson.gz`, dia e hora de Cuiabá em qualquer máquina.
A hora em andamento tem o sufixo `.parcial`; ao virar a hora ou parar, o arquivo é renomeado.
Depois de uma queda, o próximo início aproveita as linhas inteiras do `.parcial` e fecha a hora.

Cada linha tem o formato de `fixtures/live/`:

```json
{"fetchedAt":1796602839000,"payload":{"updatedAt":"2026-12-07T00:20:35.436Z","error":null,"vehicles":[]}}
```

- `fetchedAt` usa o relógio do servidor da MTU; o desta máquina estava 2 minutos atrasado.
- Saem de cada ônibus `age` (é a hora da resposta menos `ts`), as cores e nomes da empresa e o nome e as cores da linha.
  Latitude e longitude ficam com 6 casas (0,1 m) e o rumo com 1.
  Campo novo que a MTU criar é guardado.

Um silêncio vira uma linha própria, antes da atualização que o encerra:

```json
{"fetchedAt":0,"payload":{},"gap":{"from":0,"to":0,"missed":3,"ours":true,"reason":"gravador parado"}}
```

- `ours: true`: podemos ter perdido atualizações (gravador parado, máquina suspensa, fonte sem resposta); `missed` é a estimativa.
- `ours: false`: a fonte respondeu e não tinha publicado nada novo.

Os replays ignoram essas linhas.
Para usar uma hora num replay, descompacte:

```sh
node -e "const fs=require('fs');fs.writeFileSync(process.argv[2],require('zlib').gunzipSync(fs.readFileSync(process.argv[1])))" gravacoes/2026-12-06/20.ndjson.gz hora.ndjson
node scripts/eval/replay.ts hora.ndjson
```

## Ritmo dos pedidos

Um pedido por ciclo da fonte (cerca de 15,9 s), nunca mais perto que isso, com os mesmos cabeçalhos do gravador anterior.
Com falhas, o intervalo cresce até 1 min; `Retry-After` é respeitado até 1 h, e um 403 ou 429 sem ele espera 10 min.
Se a fonte responde sem novidade, o ritmo se mantém por 10 min e depois cai para 1 min.

## Dá para gravar sem o seu computador?

**No GitHub Actions, não.**
Os minutos são grátis, mas os termos limitam o uso a desenvolver e testar o aplicativo, e um coletor ligado 24 h não é isso.
O risco é a suspensão da conta, então não há workflow neste repositório.
Lido em 2026-12-06:

| Assunto | O que diz | Fonte |
| --- | --- | --- |
| Uso permitido | "You may only access and use GitHub Actions to develop and test your application(s)." | [Termos](https://docs.github.com/en/site-policy/github-terms/github-terms-for-additional-products-and-features#actions) |
| Uso proibido | "any other activity unrelated to the production, testing, deployment, or publication of the software project associated with the repository" | mesma página |
| Carga | "Any activity that places a burden on our servers, where that burden is disproportionate to the benefits provided to users" | mesma página |
| Excesso | "excessive usage may result in the restriction of access to GitHub-hosted runners from your account" | mesma página |
| Punição | "or in some cases, suspension or termination of your GitHub account" | mesma página |
| Minutos | "The use of standard GitHub-hosted runners is free: In public repositories" | [Cobrança](https://docs.github.com/en/billing/concepts/product-billing/github-actions) |
| Duração | "Each job in a workflow can run for up to 6 hours of execution time." | [Limites](https://docs.github.com/en/actions/reference/limits) |
| Agenda | "The shortest interval you can run scheduled workflows is once every 5 minutes." | [Eventos](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule) |
| Atraso | "The `schedule` event can be delayed during periods of high loads [...] some queued jobs may be dropped." | mesma página |
| Desligamento | "In a public repository, scheduled workflows are automatically disabled when no repository activity has occurred in 60 days." | mesma página |

Onde as gravações poderiam ficar no GitHub:

| Lugar | O que diz | Serve? |
| --- | --- | --- |
| Artefatos | "For public repositories: you can change this retention period to anywhere between 1 day or 90 days." ([fonte](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository)) | Não: somem em até 90 dias |
| Branch de dados | "ideally less than 1 GB, and less than 5 GB is strongly recommended"; "GitHub blocks files larger than 100 MiB." ([fonte](https://docs.github.com/en/repositories/working-with-files/managing-large-files/about-large-files-on-github)) | Não: passa de 1 GB em 2 a 4 semanas |
| Releases | "Each file included in a release must be under 2 GiB. There is no limit on the total size of a release, nor bandwidth usage." ([fonte](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)) | Cabe, como cópia enviada à mão; num repositório público, qualquer um baixa |

**Caminho a investigar:** um Durable Object no Cloudflare, onde o app já roda.
O plano grátis dá "100,000 / day" pedidos, "13,000 GB-s / day" e "5 GB (total)" ([preços](https://developers.cloudflare.com/durable-objects/platform/pricing/)), com 1 GB por objeto ([limites](https://developers.cloudflare.com/durable-objects/platform/limits/)).
São cerca de 5.400 pedidos e até 66 MB por dia, então caberia no papel.
Nada foi construído nem testado, e os termos do Cloudflare não foram lidos para este uso.
