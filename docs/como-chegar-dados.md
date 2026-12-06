# Como chegar: lugares e caminhada

Dados do "Como chegar" que não são da rede de ônibus: achar um destino pelo nome e traçar a caminhada entre dois pontos.
Código: `scripts/places.ts` (`pnpm places`), `src/plan/places*.ts`, `src/plan/walk.ts`.
Medidas de 2026-12-05, na máquina de `docs/EVIDENCIAS.md` (Ryzen 5 5500, Windows 11, dividida com outras sessões).

## Resumo

- Lugares: índice offline do OpenStreetMap, gerado no build com uma consulta ao Overpass, em dois arquivos: `places.json` (4 863 lugares, 70 647 B gzip) carregado ao abrir a busca, e `places-ruas.json` (9 334 ruas menores, 103 157 B gzip) baixado só quando o primeiro não tem resultado bom.
- Busca: p95 por tecla 0,27 ms no arquivo principal e 0,62 ms nos dois juntos, mediana de 5 rodadas, neste desktop.
- Busca online: Photon (komoot), só com um toque do passageiro em "Buscar online"; Nominatim não foi ligado (ver abaixo).
- Caminhada: OSRM perfil a pé do FOSSGIS quando a interface permitir; senão, ou em falha, ou depois de 2,5 s, estimativa em linha reta × 1,36.
- O que sai do aparelho: na busca online, o texto digitado; na rota a pé, duas coordenadas por trecho. Nada sai sem `online: true` vindo da interface.

## Fontes e licenças

- Dados: © colaboradores do OpenStreetMap, licença ODbL 1.0, base OSM de `2026-12-05T22:26:06Z` (campo `o` do arquivo).
- A atribuição que a interface mostra está em `OSM_ATTRIBUTION` (`src/plan/places-codec.ts`), com o link "fix the map" que o FOSSGIS pede.
- `ONLINE_SEARCH.attribution` e `WALK_ROUTING.attribution` acrescentam o nome do serviço quando ele foi usado.
- Os arquivos gerados são uma base derivada do OSM: se forem redistribuídos, a ODbL pede a mesma licença para eles.

### Overpass (build)

- Servidor: `overpass-api.de`, operado pelo FOSSGIS; os termos do FOSSGIS valem para ele ("die Overpass-Server des FOSSGIS e.V. (overpass-api.de)").
- Uso do Parada: uma consulta por build, User-Agent `parada-places-builder/1 (build-time OpenStreetMap extract for a bus tracker)`, sem dado pessoal, resposta crua guardada em `.cache/places/overpass-<hash da consulta>.json`; reconstruir sem `--refresh` não toca no servidor.
- Duas vezes nesta sessão o servidor respondeu 502 com: "This Overpass API server is currently at capacity. [...] Retry your request using exponential backoff" e "This public endpoint is intended for browser-based and human-operated tools. For automated or high-volume use, run a local Overpass API instance".
- O builder agora espera 30, 60, 120 e 240 s entre tentativas.
- Uma consulta de 40 s por atualização de dados é uso baixo, mas é automatizado; se o build passar a rodar em CI ou com frequência, o caminho compatível é ler um extrato `.osm.pbf` (Geofabrik) localmente, o que pede uma ferramenta nova (osmium ou parecida) e fica como pergunta para o dono.
- Resposta: 11 258 214 B, 34 764 elementos, 40 s.

## Lugares

### O que entra

Uma consulta (`OVERPASS_QUERY`) dentro de `MAP_BOUNDS`: elementos com nome e `amenity`, `shop`, `tourism`, `leisure`, `office`, `healthcare`, estações, aeródromos, `historic`, `landuse` de cemitério, quartel e comércio, `place`, pontes, prédios marcantes (`building=cathedral|church|university|hospital|...`) e vias (`highway` de motorway a footway); e os limites administrativos de níveis 8 (municípios), 9 e 10 (bairros) com geometria.
A Catedral Basílica do Bom Jesus só está mapeada como `building=cathedral`; a primeira versão da consulta, sem prédios, não a achava.
Ficam de fora: `place=city_block` (9 852 "Quadra NN") e `place=plot` (4 234 lotes numerados), estacionamentos, caixas eletrônicos, lixeiras, bancos de praça e pontos de ônibus (a rede já tem os pontos).

Cada elemento ganha um tipo (`PLACE_KINDS`) e uma importância 0–99: base pelo tipo (shopping com "Shopping" no nome 85, hospital 85, universidade 85, terminal 85, UPA 72, bairro 75, rua de 8 a 58 pela classe), +8 com `wikidata`/`wikipedia`, +4 com marca, +2 para área.

### Deduplicação

- Mesmo nome normalizado (sem acento, sem caixa, sem pontuação) e mesmo grupo (lugar, rua, bairro, cidade) viram um só lugar quando estão perto: lugares 300 m, trechos de rua 450 m em cadeia, bairros 3 km, cidades 60 km.
- O sobrevivente fica com a maior importância, o ponto de um nó quando há (o nó costuma estar na entrada ou no rótulo) e todos os outros nomes como nomes alternativos.
- Ruas com o mesmo nome em bairros diferentes ("Rua 1" existe em dezenas) ficam separadas, cada uma com seu bairro no detalhe.
- Bairros que só existem como polígono (a maioria dos de Cuiabá) entram com um ponto dentro do polígono; o nó `place` do mesmo nome, quando existe, ganha.
- 20 737 candidatos → 14 197 lugares.

### Detalhe (bairro, cidade)

- Bairro: o polígono de nível 10 (ou 9) que contém o ponto, por teste par-ímpar sobre os segmentos dos membros externos e internos.
- Sem polígono: o centro de bairro mais próximo até 1,2 km (aproximado).
- Cidade: o polígono de nível 8.
- Sem bairro, o `addr:street` do lugar.
- 4 dos 13 706 lugares da primeira versão ficaram sem detalhe.

### Contagem por tipo (build de 2026-12-05)

| tipo | lugares |
|---|---|
| rua | 9 726 |
| comercio | 1 724 |
| bairro | 508 |
| servico | 354 |
| educacao | 343 |
| saude | 301 |
| governo | 222 |
| praca | 199 |
| mercado | 158 |
| igreja | 153 |
| turismo | 129 |
| esporte | 125 |
| banco | 75 |
| hotel | 63 |
| shopping | 45 |
| parque | 45 |
| terminal | 24 |
| cidade | 3 |
| total | 14 197 |

### Bytes

| arquivo | lugares | cru | gzip -9 | brotli 11 | quando baixa |
|---|---|---|---|---|---|
| `places.json` | 4 863 (tudo menos ruas abaixo de terciária) | 209 726 B | 70 647 B | 58 420 B | ao abrir a busca de destino |
| `places-ruas.json` | 9 334 ruas menores | 415 006 B | 103 157 B | 82 223 B | só quando o primeiro não tem resultado com qualidade ≥ 0,85 |

O arquivo único tinha 166 560 B gzip, acima da meta de 120 kB; daí a divisão.
No `places.json`, por campo (gzip de cada coluna sozinha): nomes 78 kB, coordenadas 39 kB, nomes alternativos 31 kB antes da divisão; 52 kB dos alternativos eram de ruas ("Rua Dezesseis" / "Rua 16"), que agora estão no segundo arquivo.
Formato: colunas paralelas, coordenadas em 1e-5° com delta na ordem de Hilbert (`src/plan/places-codec.ts`).
O service worker guarda os dois com `StaleWhileRevalidate` (regra `data/*.json` do `vite.config.ts`), então a segunda abertura não baixa nada.

## Busca

`searchPlaces(query, limit)` em `src/plan/places.ts`; o núcleo puro é `src/plan/places-search.ts`.

- Normalização: NFD sem marcas, minúsculas, tokens `[a-z0-9]+`; palavras vazias (de, da, do, e...) saem da consulta.
- Dicionário de tokens distintos (5 636 no principal, 9 587 nos dois), cada um com sua lista de lugares; os tokens ficam agrupados pela primeira letra e a consulta só compara com o grupo dela (e com o da segunda letra, para "primeiras duas letras trocadas").
- Por token: igual 1; prefixo 0,9 (último token, ainda sendo digitado) ou 0,75; um erro (OSA) em tokens de 4–7 letras e dois em 8+, 0,7 / 0,6; erro dentro de um prefixo do último token 0,55.
- Sinônimos dos dois lados: números (3 ↔ tres), abreviações (av, r, dr, pca, sta, n sra, prof, gov, hosp, univ...), "shoping".
- Nomes alternativos do OSM valem 0,97 do nome; a sigla das iniciais (3+ palavras) entra como nome alternativo; palavras do tipo ("shopping", "mercado", "parque"...) valem 0,6.
- Todos os tokens precisam casar; com 3 ou mais, um pode faltar com penalidade de 0,25.
- Qualidade = média + 0,1 se o primeiro token começa o nome + 0,05 × cobertura do nome.
- Ordem: qualidade em degraus de 0,1, depois importância, depois qualidade exata, depois nome mais curto. Dentro do mesmo degrau a importância decide: "aeroporto" põe o Marechal Rondon antes do "Aeroporto Grill".
- Uma letra só não busca nada.
- `nearestPlace(lat, lng)`: marco até 60 m, senão rua até 100 m, senão centro de bairro até 2 km, senão `null`.

### Tempo

Medido com o Bun sobre os arquivos gerados: cada prefixo de 42 consultas reais, 3 passadas, 1 587 teclas; 5 rodadas.

| | mediana [mín–máx] das 5 rodadas |
|---|---|
| decodificar + indexar `places.json` | 38,5 ms [36,4–44,1] |
| decodificar + indexar `places-ruas.json` | 59,8 ms [55,9–106,1] |
| p50 por tecla, principal | 0,06 ms [0,06–0,06] |
| p95 por tecla, principal | 0,27 ms [0,25–0,28] |
| p95 por tecla, os dois juntos | 0,62 ms [0,53–0,69] |
| máximo por tecla, os dois juntos | 12,2 ms [10,3–14,1] (primeiras teclas, JIT frio) |

A primeira versão, que comparava cada token da consulta com o dicionário inteiro e alocava a cada distância, dava p95 de 1,5 a 12 ms nos dois arquivos; agrupar por letra inicial e reusar os buffers baixou para os números acima.
O teste `places-search.test.ts` exige p95 abaixo de 10 ms nos dois arquivos, no Node, frio.
Não medido num celular fraco; com CPU 4× mais lenta a conta dá ~2,5 ms de p95 e ~150 ms para indexar o principal uma vez.

### Destinos reais testados (arquivo de 2026-12-05)

| consulta | primeiro resultado |
|---|---|
| shoping 3 americas | Shopping Três Américas (nome alternativo "Shopping 3 Américas") |
| hosp geral | Hospital Geral |
| ufmt | Universidade Federal de Mato Grosso |
| rodoviaria | Terminal Rodoviário Engenheiro Cássio Veiga de Sá ("Rodoviária de Cuiabá") |
| pantanal shoping | Pantanal Shopping |
| aeroporto | Aeroporto Internacional de Cuiabá - Marechal Rondon |
| terminal andre maggi | Terminal André Maggi |
| av fernando correa | Avenida Fernando Corrêa da Costa |
| rua 13 de junho | Rua Treze de Junho (segundo arquivo) |
| morada do ouro | Morada do Ouro (bairro) |
| centro politico | Centro Político Administrativo (bairro) |
| catedral | Catedral Basílica de Nosso Senhor do Bom Jesus de Cuiabá |
| zoologico ufmt | nada: o zoológico não está no OSM; o Photon também não acha |

Resultados com o mesmo nome aparecem mais de uma vez quando são lugares diferentes (três Atacadão, trechos da Av. Fernando Corrêa da Costa em bairros diferentes); o detalhe (bairro, cidade) os separa na lista.

## Busca online (quando o índice não acha)

| serviço | política (texto do dia) | CORS | cabe no Parada? |
|---|---|---|---|
| Photon, `photon.komoot.io` | "You are welcome to use the API for your project as long as the number of requests stay in a reasonable limit. Extensive usage will be throttled or completely banned. We do not give guarantees for availability and reserve the right to implement changes without notice." (README do komoot/photon) | `Access-Control-Allow-Origin: *` | Sim, com um pedido por toque. Ligado. |
| Nominatim, `nominatim.openstreetmap.org` | "No heavy uses (an absolute maximum of 1 request per second)", "Auto-complete search [...] you must not implement such a service on the client side", "the sum of traffic by all your users should not exceed the limits", "Apps must make sure that they can switch the service at our request at any time", e "Use of the public API is only permitted where the application developer has made a deliberate, informed decision to use it" | não testado | A busca por toque cabe, mas o limite é somado entre todos os usuários e a política pede uma decisão informada do dono do app. Não ligado: fica como opção para o dono decidir. |

- `searchOnline(query)` envia só o texto (mínimo 3 caracteres), `limit` e a caixa do `MAP_BOUNDS`; nenhuma posição do passageiro.
- Resultados fora da caixa são descartados; o tipo vem de `osm_key:osm_value`; endereços com número viram nome "Rua X, 123".
- Medido: "shopping 3 americas" → 483 B, 1,08 s; "catedral" → a Catedral; "rua 13 de junho 2101" → Hospital Geral pelo endereço (o índice local não tem números de porta).
- `lang=pt` responde 400; o parâmetro não é enviado.
- `ONLINE_SEARCH.notice` é o texto que a interface mostra antes: "A busca online envia o texto digitado ao Photon (komoot), um serviço de terceiros."

## Caminhada

`walkPath(from, to, opts)` em `src/plan/walk.ts` devolve `{ distanceM, durationS, geometry: [lng, lat][], source }`.

### Opções avaliadas

| opção | política | CORS | bytes por pedido | latência daqui | observação |
|---|---|---|---|---|---|
| OSRM a pé, `routing.openstreetmap.de/routed-foot` (FOSSGIS) | termos FOSSGIS: atribuição e link "fix the map", User-Agent e Referer válidos ("Standard web browsers without modified configuration normally comply"), "Maximum one request per second", "Websites with high traffic volumes are generally not permitted to use our services", "The URLs of our services should not be hardcoded into the app" (recomendação) | `*` (GET e preflight) | 644–722 B crus, 409–479 B gzip nos 5 pares; p50 746 B / 485 B gzip em 40 pares | p50 242 ms, p90 291 ms (40 pares) | devolve a distância de encaixe de cada ponta |
| Valhalla pedestre, `valhalla1.openstreetmap.de` (FOSSGIS) | os mesmos termos FOSSGIS | `*` (preflight 204) | 764–948 B crus, 339–479 B gzip | 270–290 ms (o primeiro, 1 069 ms) | não informa a distância de encaixe |
| Grafo próprio em células, A* no cliente | sem terceiro | — | 2 158 B gzip por célula de ~1 km² residencial (VG), 5 142 B no Centro de Cuiabá (formato compacto mínimo, sem atributos de via); uma caminhada de 600 m cobre 1 a 4 células: 2–20 kB na primeira vez, 0 depois | local | o build precisaria de todas as vias com geometria (Overpass pesado ou extrato `.pbf` com ferramenta nova) |

GraphHopper e openrouteservice não foram avaliados: o pedido era sem chave de API.

### Cinco pares reais (`pnpm places --avaliar-caminhada`, `AMOSTRAS=0` para só os pares)

| par | reta | OSRM a pé | Valhalla |
|---|---|---|---|
| ponto Av. Hist. Rubens de Mendonça → Pantanal Shopping (atravessa a avenida) | 264 m | 491 m + 28 m de encaixe | 491 m |
| Museu do Rio (Porto, Cuiabá) → Léo Madeiras (Ponte Nova, VG), rio Cuiabá | 475 m | 869 m + 56 m, passa a 10 m da Ponte Júlio Müller | 841 m, passa a 10 m da ponte |
| Terminal André Maggi → ponto R. Humaitá, 98 | 194 m | 359 m + 7 m | 209 m |
| ponto Mal. Deodoro → Rodoviária | 120 m | 188 m + 11 m | 186 m |
| ponto Av. Brasília, 204 → Shopping Três Américas | 122 m | 130 m + 6 m | 130 m |

Os dois concordam em 4 de 5 pares.
No Terminal André Maggi o OSRM dá a volta (359 m) e o Valhalla atravessa o terminal (209 m); qual é o certo no chão não foi verificado.

### Decisão

OSRM a pé do FOSSGIS como fonte `rota`, com a estimativa sempre por trás.

- Precisão: os dois serviços usam o mesmo OSM e deram o mesmo caminho em 4 de 5 pares; o OSRM informa quanto cada ponta andou até a via, e o Parada desenha e soma esse trecho, então a distância vai do ponto real ao ponto real.
- Dados móveis: ~485 B gzip por trecho aberto, contra 2–20 kB de células do grafo próprio na primeira vez.
- Desempenho no celular: o cálculo fica no servidor; nada a indexar.
- Contra: depende de um terceiro voluntário que proíbe sites de tráfego alto e pode retirar o acesso.
  Se o Parada crescer, o caminho é o grafo próprio em células (sem terceiro, offline, mesma qualidade se o A* respeitar `foot`/`access`), que custa um build com extrato `.pbf`.
- O endereço é configurável no build (`VITE_WALK_ROUTER_URL`), como o FOSSGIS recomenda; o Valhalla do mesmo operador não é um reserva automático porque os mesmos termos valem para ele.

Regras do cliente:
- Só chama com `online: true`; o padrão é `false` (estimativa).
- No máximo um pedido por segundo por instância do app; a espera conta para o tempo-limite.
- Tempo-limite 2,5 s (`WALK_TIMEOUT_MS`), `navigator.onLine === false`, HTTP de erro, `NoRoute` ou falha de rede → estimativa, sem lançar erro.
- Os últimos 32 trechos ficam em memória; reabrir um trecho não pede de novo.
- Coordenadas com 5 casas (~1 m).
- `estimateWalk` (sem rede) é a função para ordenar muitos candidatos; `walkPath` é só para os trechos do itinerário que o passageiro abriu.

### Fator de desvio

40 pares ponto → lugar (sem ruas nem bairros) entre 150 e 1 200 m em linha reta, sorteados com semente fixa (20261205), rota OSRM a pé + encaixe dividida pela reta:

- p25 1,25, p50 1,36, p75 1,68, p90 2,65, máximo 4,11.
- Valores: 1,24 1,18 1,25 1,56 2,65 1,51 4,11 3,18 1,38 1,23 1,25 1,36 1,68 1,58 1,34 1,44 1,33 1,33 1,02 1,29 1,78 1,13 2,43 1,19 1,24 1,55 1,30 1,91 1,08 1,11 1,30 1,33 3,85 1,37 1,36 1,77 1,36 1,40 1,30 1,90.
- `DETOUR_FACTOR = 1,36` (a mediana).
  Uma em quatro caminhadas é mais de 68 % mais longa que a reta, e uma em dez mais que 2,65×: a estimativa é rotulada `estimativa` e a interface não deve apresentá-la como caminho.
- Saída gravada em `.cache/places/walk-eval-40.json` (fora do repositório).

### Velocidade

`WALK_SPEED_MPS = 1,2`: velocidade de referência do pedestre do Manual Brasileiro de Sinalização de Trânsito do CONTRAN, Vol. V (Sinalização Semafórica), item 4.2.3 [d]: "Considera-se a velocidade de travessia dos pedestres igual a 1,2 m/s. Dependendo das características específicas dos pedestres no local em estudo, o projetista pode ter que adotar valores inferiores." (citado na Nota Técnica 285 da CET-SP).
O texto do manual não foi lido direto: o PDF do gov.br devolveu uma página HTML.
Configurável por `speedMps`; a duração é sempre distância ÷ velocidade, também na rota (o perfil do OSRM usa outra velocidade).

## O que sai do aparelho

| ação | para onde | o que vai | quando |
|---|---|---|---|
| abrir a busca | o próprio site do Parada | pedido de `data/places.json` | sempre |
| busca sem bom resultado | o próprio site | pedido de `data/places-ruas.json` | uma vez |
| "Buscar online" | `photon.komoot.io` | o texto digitado, a caixa de cobertura do Parada, IP e cabeçalhos do navegador | só com o toque |
| abrir um trecho a pé com rota | `routing.openstreetmap.de` | origem e destino do trecho (duas coordenadas com 5 casas), IP, User-Agent e Referer do navegador | só com `online: true` |

Um trecho a pé que começa na posição do passageiro revela onde ele está ao FOSSGIS, que guarda o pedido no log ("is saved in the server log file", `routing.openstreetmap.de/about.html`).
`WALK_ROUTING.notice` é o texto para a interface pedir antes: "Para traçar o caminho a pé, o Parada envia a origem e o destino deste trecho (duas coordenadas) ao servidor de rotas do FOSSGIS. Sem isso, mostramos uma estimativa em linha reta."

## Não verificado

- Tempo de busca e de indexação num celular fraco (só desktop).
- Qual caminho está certo no Terminal André Maggi.
- Bairro por proximidade (sem polígono) perto das divisas.
- Se o volume de pedidos do Parada cabe no "high traffic" do FOSSGIS: depende do número de passageiros.
- Tamanho do grafo próprio fora das duas células medidas (o Overpass recusou a terceira, no CPA, por falta de capacidade).
