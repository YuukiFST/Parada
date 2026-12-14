# coletor — Worker that records the fleet every minute and computes the "ritmo de agora". Owner: realtime engineer.

Passos 3 e 5 de `docs/aprendizado.md`.
A cada minuto, um cron lê a fonte uma vez, grava as posições novas no D1 e recalcula quanto os últimos ônibus levaram em cada trecho de rua na última meia hora.
Guarda também a última linha que cada ônibus informou no dia, que o aviso com o Parada fechado usa (`docs/avisos.md`).
O app lê esse ritmo em `/api/ritmo`, no Worker principal; hoje nenhuma tela do app o pede.
O cron guarda ainda a memória de linhas, que o app lê em `/api/memoria`.

## Colocar no ar

Rode tudo na raiz do repositório, com `pnpm install` feito e a rede (`public/data/`) igual à publicada.
O Wrangler não é dependência do projeto: o `npx` baixa a versão atual.
Os comandos locais foram testados com o Wrangler 4.171.0.

1. Entrar na conta e criar o banco:

   ```
   npx wrangler login
   npx wrangler d1 create parada --location enam
   ```

   Se ele oferecer alterar a configuração, responda que não.
   Copie o `database_id` que ele mostra para `coletor/wrangler.jsonc`, no lugar de `COLE-AQUI-O-ID-DO-BANCO`.
   A lista de locais não tem América do Sul; `enam` é o leste da América do Norte.
   ([comandos do D1](https://developers.cloudflare.com/workers/wrangler/commands/d1/), [começar](https://developers.cloudflare.com/d1/get-started/))

2. Criar as tabelas ([migrações](https://developers.cloudflare.com/d1/reference/migrations/)):

   ```
   npx wrangler d1 migrations apply parada --remote -c coletor/wrangler.jsonc
   ```

3. Publicar o coletor ([deploy](https://developers.cloudflare.com/workers/wrangler/commands/workers/)):

   ```
   npx wrangler deploy -c coletor/wrangler.jsonc
   ```

   O cron pode levar até 15 minutos para começar ([cron](https://developers.cloudflare.com/workers/configuration/cron-triggers/)).

4. Conferir em `https://parada-coletor.<seu-subdomínio>.workers.dev/`:
   `minutosDesdeAUltima` deve ficar em 0 ou 1, `linhasHoje` deve subir a cada minuto e `lacunas` lista os minutos sem dados.
   Para ver cada execução: `npx wrangler tail parada-coletor`.

5. **Conferir a CPU** nas duas partes, cada uma com um limite ("CPU", abaixo):
   - O cron só chama o Durable Object: em **Workers & Pages > parada-coletor > Observability**, o p99 deve ficar abaixo de 8 ms; o limite é 10 ms ([limites](https://developers.cloudflare.com/workers/platform/limits/)).
   - O Durable Object `Coleta` faz o trabalho do minuto: dezenas de ms, com limite de 30 s por chamada ([limites](https://developers.cloudflare.com/durable-objects/platform/limits/)).

   Olhe um período que inclua a tarde, quando há mais ônibus, e a noite, quando a fonte deixa de informar linha.

6. Ligar o `/api/ritmo`: já está feito no `wrangler.jsonc` da raiz (junto do Durable Object dos avisos, `docs/avisos.md`), com o id de `coletor/wrangler.jsonc`.
   O bloco é:

   ```jsonc
   "d1_databases": [{ "binding": "BANCO", "database_name": "parada", "database_id": "<id>" }],
   ```

   Não deixe `database_id` de fora: o Wrangler criaria outro banco ([configuração](https://developers.cloudflare.com/workers/wrangler/configuration/)).
   Sem o bloco, `/api/ritmo` responde `{"ritmo":null,"motivo":"sem-banco"}` e `/api/memoria` serve só o que o próprio Worker principal viu.

**Sempre que `public/data/` mudar**, repita o passo 3.
O ritmo leva a versão dos dados, e um ritmo feito para outra versão não vale (hoje nenhuma tela lê o ritmo).

## Voltar atrás

- **Parar a coleta:** troque por `"crons": []` em `coletor/wrangler.jsonc` e repita o passo 3 (apagar a linha não desliga o cron).
  Em 5 minutos `/api/ritmo` passa a responder `atrasado`.
- **Versão anterior do código:** até a versão que criou o Durable Object, `npx wrangler rollback --name parada-coletor` ([rollback](https://developers.cloudflare.com/workers/configuration/versions-and-deployments/rollbacks/)).
  Os dados do banco não mudam.
  O Cloudflare não volta para antes de uma migração de Durable Object: para isso, publique o código antigo com a migração `{ "tag": "coleta-v2", "deleted_classes": ["Coleta"] }` no `coletor/wrangler.jsonc`.
  O objeto não guarda nada, então apagá-lo não perde dados.
- **Desligar o `/api/ritmo` e a memória do coletor:** tire o `d1_databases` da raiz e faça push.
  `/api/memoria` volta a servir só o que o Worker principal viu.
- **Guardar uma cópia antes de apagar:** `npx wrangler d1 export parada --remote --output=parada.sql`.
- **Apagar:** `npx wrangler d1 delete parada` apaga o banco, sem volta.
  Cuidado com `npx wrangler delete`: a documentação diz que apaga o Worker "and all associated Cloudflare developer platform resources", sem dizer se isso inclui o banco.

## Como funciona

- **Pedido:** um por minuto de cron, reservado no banco antes de sair; um cron entregue duas vezes não pede de novo.
  Dois pedidos podem ficar a menos de 60 s se o Cloudflare atrasar um cron.
  Depois de falhas, espera 1, 2, 4, 8 e então 10 min; com 403 ou 429, 10 min no mínimo; `Retry-After` em segundos é respeitado até 1 h.
- **`minutos`:** uma linha por minuto, JSON em colunas com deflate (`minuto.ts`): id do carro, linha, sentido, letreiro, posição, rumo e a hora da posição.
  Só entram posições mais novas que a última daquele carro.
  35 dias; cada minuto apaga até 5 linhas vencidas.
  O dia de serviço (`dia`) vira às 3h de Cuiabá, 7h UTC.
- **`lacunas`:** `coletor` (nosso cron não rodou ou não terminou), `sem-resposta` (nenhuma resposta útil, de qualquer lado) e `fonte` (respondeu sem nada novo).
- **Ritmo:** calculado no cron, minuto a minuto (`trilhas.ts`), com o estado guardado no D1.
  O encaixe no trajeto é o do motor, e os tempos e descartes são os de `scripts/eval/aprendizado/`.
  Refazer a meia hora a cada leitura custaria dezenas de ms.
- **Memória de linhas (`memoria.ts`):** a última linha que a fonte informou para cada carro, com o letreiro e a hora, por até 18 h.
  Um carro que passa a vir sem linha, no mesmo dia de serviço, é seguido no trajeto dela com o encaixe do motor: contam os metros para a frente a até 60 m do trajeto.
  Sair do trajeto, vir com outra linha ou calar por mais de 10 min zera a conta.
  `/api/memoria` junta essa tabela à do Worker principal (vale a mais nova) e só manda os metros, como 4º campo, com o sentido seguido como 5º (sem ele quando os dois sentidos empatam), se a coleta tem menos de 5 min.
  O motor do app só dá a linha na primeira posição nesse sentido; no outro, o ônibus espera o movimento.
  A tabela é uma linha de `textos` e o estado do seguimento vai junto do estado das trilhas: sem migração, e sem linhas escritas a mais além de uma por minuto.
- **Rede:** pronta no build (`scripts/coletor/rede.mjs`) e montada no escopo global.
- **CPU:** o cron só chama o Durable Object `Coleta`, que faz o minuto inteiro (próxima seção).
- **Dois Workers, um banco:** o D1 é ligado aos dois.
  Um endpoint no coletor gastaria um segundo pedido por leitura e montaria a rede para responder.

### CPU

No plano gratuito um cron tem 10 ms de CPU, e o minuto não cabe neles.
Com o trabalho no próprio cron, antes da memória de linhas, o Cloudflare mediu (10 e 11/12/2026):

| Período                                                  | Execuções | p50     | p99     |
| -------------------------------------------------------- | --------- | ------- | ------- |
| Madrugada, sem ônibus com linha (nenhuma trilha a fazer) | 283       | 6,3 ms  | 14,4 ms |
| Noite                                                    | 177       | 14,8 ms | 30,5 ms |
| Tarde                                                    | 177       | 20,4 ms | 33,5 ms |

Enxugar o cálculo das trilhas não bastaria: a madrugada passa dos 10 ms sem nenhuma.
Nenhuma de cerca de 2.700 execuções foi recusada, mas a documentação diz que o Cloudflare encerra quem passa do limite de forma constante.

Por isso o trabalho roda num Durable Object, que tem limite próprio por chamada.
As páginas do Cloudflare se contradizem sobre esse limite no plano gratuito, então ele foi testado com um Worker temporário que gastava CPU de propósito (11/12/2026).
Com a mesma carga, o cron foi encerrado com cerca de 2 s de CPU (`exceededCpu`) nas 4 tentativas, e o Durable Object terminou as dele depois de 5 a 6 s.
O cron aceitou picos de até 1,6 s: hoje o Cloudflare tolera bem mais que 10 ms, mas não promete isso.
O objeto só muda onde a conta roda: o estado continua no D1, e uma chamada repetida continua sem pedir de novo à fonte.

Publicado assim, em 3.796 execuções (11 a 14/12/2026), o cron teve CPU p50 0,5 ms e p99 1,1 ms, e o objeto p50 13 ms e p99 34 ms, sem erros.
A CPU mudou de lugar, sem diminuir.
O objeto ficava ativo 8 s a cada minuto, mesmo com a resposta em menos de 1 s, porque o prazo de 8 s do pedido à fonte seguia armado.
Isso custava 1.484 GB-s por dia da cota grátis de Durable Objects, que o objeto dos avisos também usa.
Com o prazo desarmado assim que o pedido termina, o objeto passou a ficar ativo 0,46 s por minuto na mediana, contra 8,07 s antes (14/12/2026).

### Ônibus sem linha ficam fora do ritmo

A regra estrita (12 posições, 3.000 m, nenhum caminho rival discordando) foi construída minuto a minuto e medida.
Somaria 395 observações a 2.838 na gravação **a** e 160 a 1.408 na **b** (14 % e 11 %).
Custaria de 4 a 5 ms por minuto gravado, mais que todo o resto, porque são cerca de 1.300 trajetos a testar por minuto.
**Tarde da noite, quando a fonte não informa linha, o ritmo fica vazio.**
As posições deles são gravadas, então o aprendizado em lote pode usá-las.

## Medidas

Da gravação **a** de sábado, com 310 ônibus, com outros processos rodando.
A CPU no Node e o início foram medidos num i7-9700F, com e sem a memória de linhas; o resto num Ryzen 5 5500, antes dela.
Nenhum desta tabela foi medido no Cloudflare; as leituras de lá estão em "CPU".

| Medida                                                            | Valor                                                             |
| ----------------------------------------------------------------- | ----------------------------------------------------------------- |
| CPU por execução no workerd, aquecido, antes da memória de linhas | 4,1 a 5,2 ms (média de 460 execuções, com D1 simulado em memória) |
| Execução inteira no Node, processo novo                           | p50 13 ms, p99 32 ms (sem a memória de linhas: 11 e 25)           |
| Execução inteira no Node, processo aquecido                       | p50 3,4 ms, p99 10 ms (sem a memória de linhas: 3,1 e 8)          |
| Sem linha na fonte, 150 ônibus seguidos, processo aquecido        | p50 2,7 ms, p99 4,3 ms (sem a memória de linhas: 1,4 e 3,3)       |
| Início (escopo global)                                            | cerca de 70 ms                                                    |
| Linha por minuto                                                  | 3,5 kB; 5,0 MB por dia; 176 MB em 35 dias                         |
| `/api/ritmo`, gzip                                                | 435 B para uma linha (maior 959 B); 3,0 kB para dez               |

Os p99 do Node trazem o ruído da máquina e o custo dos streams do Node; no Cloudflare a CPU foi de 3 a 4 vezes maior.
Sem linha na fonte, como à noite, o ritmo quase não tem o que fazer e o que a memória acrescenta é seguir os ônibus: cerca de 1 ms por minuto no p50.

Com a frota crescendo, a CPU no Node, processo aquecido, vai a um p50 de cerca de 6 ms com 620 ônibus e 10 ms com 930, longe dos 30 s do Durable Object.
O banco aguentaria 930 ônibus com 243 MB; essa simulação repete as mesmas posições, que comprimem melhor, então uma frota real três vezes maior ficaria perto de 530 MB e pediria menos dias.

| Limite grátis                             | Uso                                                                                                             | Folga                      |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------- |
| 10 ms de CPU por cron                     | só a chamada ao Durable Object                                                                                  | conferir no passo 5        |
| 30 s de CPU por chamada ao Durable Object | p99 de 34 ms no Cloudflare, sem a memória de linhas                                                             | centenas de vezes          |
| 13.000 GB-s por dia de Durable Objects    | cerca de 85 (0,46 s por minuto); 1.484 antes do conserto                                                        | mais de 100 vezes          |
| 1 s de início                             | até 0,2 s aqui                                                                                                  | 5 vezes                    |
| 100.000 linhas escritas por dia           | 11.520 (8 por minuto)                                                                                           | 8 vezes                    |
| 5 milhões de linhas lidas por dia         | menos de 20.000 do coletor; até 2 por pedido a `/api/ritmo`; 1 por isolate por minuto em `/api/memoria`         | 20 vezes                   |
| 500 MB por banco                          | 176 MB                                                                                                          | 2,8 vezes                  |
| 5 crons por conta                         | 1                                                                                                               | 4                          |
| 100.000 pedidos por dia                   | 1.440 execuções, se contarem (a documentação não diz), e 1.440 chamadas ao Durable Object, que têm cota própria | ver `docs/dados-moveis.md` |

## Conferir

```
node scripts/coletor/conferir.mjs            # gravação pelo código real: linhas, ritmo, lacunas e /api/ritmo
node scripts/coletor/conferir.mjs --medir    # também CPU e tamanhos
```

A conferência exige que cada linha volte às mesmas posições.
O ritmo tem de ter a mesma contagem da análise em lote e mediana a até 2 s, em 98,4 % dos trechos (hoje 1.179 de 1.196).
A diferença vem da inferência do motor, que o coletor não usa.

Uma leitura por minuto, em vez de a cada 16 s, mantém 94 % (a) e 90 % (b) das observações com linha, e a mediana por trecho muda 4 s (p50) e 16 a 17 s (p90).

Para testar o Worker localmente: `npx wrangler d1 migrations apply parada --local -c coletor/wrangler.jsonc`, depois `npx wrangler dev -c coletor/wrangler.jsonc --test-scheduled` e abra `/cdn-cgi/local/scheduled`.
Cada disparo pede à fonte real.
Apague `coletor/.wrangler/` depois, porque o `pnpm lint` lê os arquivos dela.
