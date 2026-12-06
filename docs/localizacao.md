# Localização do passageiro

Como o Parada descobre onde o passageiro está, quanto confia nisso e como o passageiro corrige.
Código: `src/state/location.ts` (serviço), `src/state/locationPick.ts` (escolha da melhor posição), `src/ui/location/` (mapa, avisos, diagnóstico), `src/ui/styles/location.css`.
Testes: `e2e/specs/location.spec.ts` com o simulador de GPS `e2e/support/geo.ts`.

## O que o concorrente faz e por que erra

Código lido em 2026-12-05 do bundle de https://pontoos.com.br (`index.js`, minificado; nomes de variáveis são do minificador).
A chamada é esta:

```js
let c = navigator.geolocation.watchPosition(
  (r) => {
    let i = X.default.latLng(r.coords.latitude, r.coords.longitude);
    t().setUserLocation({ lat: i.lat, lng: i.lng, accuracy: r.coords.accuracy, heading: c, at: Date.now() });
    n.setLatLng(i).setRadius(Math.min(r.coords.accuracy, 800));
    a.setLatLng(i);
    // ... no primeiro fix, centraliza o mapa (zoom 16)
  },
  (e) => {
    J.getState().showToast(Ig[e.code] ?? `Não foi possível obter sua localização.`, `warn`);
    t().setLocateMode(`off`);
  },
  { enableHighAccuracy: !0, maximumAge: 5e3, timeout: 2e4 },
);
```

O que dá errado:

1. Cada posição que chega substitui a anterior (`setUserLocation` em todo callback).
   A primeira resposta do navegador costuma ser a da rede (Wi-Fi ou IP), centenas de metros a quilômetros fora; o mapa centraliza nela, e uma posição de rede que chega depois de uma de GPS também a substitui.
2. Não há nenhum limite de precisão: uma posição de ±3 km vira "Minha localização" na origem da viagem (`Vm()` devolve `{lat, lng, label: "Minha localização"}` sem a precisão).
3. O círculo é cortado em 800 m (`Math.min(r.coords.accuracy, 800)`): uma posição de ±3 km é desenhada como se fosse de ±800 m, escondendo a incerteza.
4. `maximumAge: 5e3` aceita uma posição em cache de até 5 s, e nada confere o `timestamp` de cada posição.
5. Qualquer erro desliga o acompanhamento (`setLocateMode("off")`), inclusive o tempo esgotado (código 3) de um GPS que ainda estava esquentando em lugar fechado.
6. Não há como corrigir à mão: o marcador é `interactive: false`.
7. Nada avisa que a posição está fora da região nem que, num computador, ela vem da rede.

## Como o Parada faz

### Quando pede

Só por ação do passageiro: o botão de localização do mapa, "Ver pontos perto de mim", a aba Perto, ou a partida "Sua localização" em Como chegar.
Abrir o app não pede permissão (teste "the permission prompt is not asked on load").
Exceção conhecida, herdada: abrir direto uma URL com `aba=perto` pede ao montar a aba Perto, como antes.

### Como observa

`watchPosition` com `enableHighAccuracy: true` (liga o GPS) e `maximumAge: 0` (nunca uma posição em cache).
Sem `timeout` do navegador: o Parada controla os próprios prazos.

| Constante                        | Valor           | Por quê                                                                                                                                                                       |
| -------------------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `REFINE_WINDOW_MS`               | 20 s            | Depois da primeira posição, o GPS de um celular costuma chegar em 5 a 15 s ao ar livre; 20 s cobre isso sem deixar o GPS ligado à toa.                                          |
| `GOOD_M`                         | 30 m            | GPS ao ar livre dá 3 a 15 m; 30 m é menor que a distância mediana entre um ponto e o vizinho mais próximo na rede real (44 m, 3 022 pontos), então o ponto certo fica em primeiro. |
| `GOOD_EXTRA_MS`                  | 5 s             | Com uma posição boa, mais 5 s: o GPS costuma apertar de ~25 m para ~5 m logo em seguida.                                                                                       |
| `FIRST_FIX_TIMEOUT_MS`           | 30 s            | Sem nenhuma posição em 30 s (GPS frio em lugar fechado), desiste e diz.                                                                                                        |
| `APPROX_M`                       | 100 m           | 100 m são ~85 s a pé (1,2 m/s, a velocidade de Como chegar); acima disso o "ponto mais perto" pode ser outro quarteirão. O percentil 75 da distância ao vizinho é 129 m.         |
| `MAX_ACCURACY_M`                 | 5 km            | Acima disso a posição (palpite por IP) não diz nada sobre quais pontos estão perto; é ignorada.                                                                               |
| `STALE_MS`                       | 15 s            | Uma posição cujo `timestamp` já tem mais de 15 s ao chegar é cache; a 15 m/s (ônibus) seriam 225 m de atraso.                                                                  |
| `MAX_SPEED_MS`                   | 50 m/s          | 180 km/h entre duas posições, descontados os dois círculos, é um salto que nenhum ônibus urbano faz.                                                                           |
| `JUMP_CONFIRM`                   | 3               | Três posições "impossíveis" seguidas que concordam entre si: o passageiro está mesmo lá (o celular acordou depois de uma viagem, ou a anterior é que estava errada).             |
| `DRIFT_MS`                       | 1,5 m/s         | Uma posição antiga perde confiança na velocidade de quem anda: ±10 m de 20 s atrás vale ±40 m agora.                                                                            |
| `HEADING_MIN_SPEED_MS`           | 1 m/s           | Abaixo disso o curso informado pelo aparelho é ruído.                                                                                                                         |

Depois da janela, o GPS desliga para poupar bateria.
Ele continua ligado enquanto uma tela precisa da posição ao vivo (`watchLocation()`): a aba Perto aberta, e o acompanhamento de viagem quando adotar o serviço.
Pedir de novo (botão do mapa, "Tentar de novo") abre outra janela.

### Como escolhe a melhor posição

`judge()` em `src/state/locationPick.ts`, para cada posição nova contra a melhor atual:

1. Precisão acima de 5 km: ignorada ("imprecisa demais").
2. `timestamp` mais velho que 15 s: ignorada ("antiga (cache)").
3. Sem melhor atual: aceita ("primeira").
4. Velocidade implícita acima de 50 m/s (distância menos os dois raios, dividida pelo tempo entre os `timestamp`):
   - aceita se o raio novo for 4 vezes menor que o anterior (o caso típico: rede primeiro, GPS depois, muito fora do círculo que a rede declarou);
   - aceita se for a terceira seguida concordando entre si;
   - senão ignorada ("salto impossível").
5. Raio novo menor ou igual ao raio da melhor envelhecido por `DRIFT_MS`: aceita ("mais precisa").
6. Pior, mas a posição anterior está fora do círculo novo: aceita ("você se moveu").
7. Senão ignorada ("menos precisa"): uma posição boa nunca é trocada por uma pior.

Erros: código 1 (negada) para tudo; códigos 2 e 3 depois de uma posição aceita são ignorados; sem posição, o código 2 mostra "indisponível" mas mantém a escuta até 30 s, e o código 3 encerra com "demorou demais".

### Estados e textos

| Estado (`locPhase`) | Quando                                              | O que o passageiro vê                                                                                                                         |
| ------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `idle`              | nunca pediu                                         | nada; "Ver pontos perto de mim"                                                                                                               |
| `asking`            | escutando, nenhuma posição                          | "Procurando sua localização…"                                                                                                                 |
| `refining`          | janela aberta, 30 m < raio ≤ 100 m                  | "Melhorando a localização…" e "Por enquanto, ±60 m."                                                                                         |
| `good`              | raio ≤ 30 m, ou ≤ 100 m depois da janela            | só o ponto e o círculo; distâncias normais                                                                                                    |
| `approximate`       | raio > 100 m (dito na hora, mesmo com o GPS tentando) | "Localização aproximada, ±350 m.", "Os pontos mais perto podem ser outros…", "Ajustar no mapa", "Tentar de novo"; distâncias "~400 m"           |
| `outside-area`      | posição fora de `MAP_BOUNDS`                        | "Sua localização ficou fora de Cuiabá e Várzea Grande.", sem ponto no mapa, "Ajustar no mapa", "Tentar de novo"                                 |
| `denied`            | código 1                                            | "Sem permissão de localização." e como liberar no Chrome do Android e no app instalado (ou no computador), "Ajustar no mapa", "Tentar de novo"   |
| `unavailable`       | código 2 sem posição, ou API ausente                | "Não foi possível obter sua localização." e "Ligue a localização do aparelho…", "Ajustar no mapa", "Tentar de novo"                            |
| `timeout`           | código 3 sem posição, ou 30 s sem nada              | "A localização demorou demais." e "Em lugar fechado o GPS pode não pegar…", "Ajustar no mapa", "Tentar de novo"                                |

Fonte da posição (`userPos.source`): `device` ou `manual`.
Manual: "Local escolhido por você." e "Usar localização do aparelho", que volta ao GPS.
Num computador (ponteiro fino, sem toque), os textos de aproximada e fora da área acrescentam "Em computador, a localização é estimada pela rede e pode estar longe de onde você está.".

No mapa: ponto de tinta com borda e halo (não azul: azul é IDA), círculo translúcido com o raio em metros na escala do zoom, recalculado a cada zoom.
A direção (um triângulo à frente do ponto) só aparece com o curso informado pelo aparelho, velocidade ≥ 1 m/s, raio ≤ 30 m e posição com menos de 10 s.
A bússola do aparelho não é usada: perto de ônibus e dentro de casa ela erra muito, e no iOS exige outra permissão.
Os avisos ficam num cartão sobre o mapa; na aba Perto o mesmo texto aparece acima da lista, e o cartão some.
Distâncias aos pontos a partir de uma posição com raio acima de 30 m são arredondadas para um passo não mais fino que o raio (50, 100, 200, 500 m ou 1 km) e levam "~".
O rótulo de precisão arredonda para cima (12 m vira ±15 m): nunca promete mais do que o aparelho disse.

### Correção à mão

Arrastar o ponto, ou "Ajustar no mapa": o ponto fica no centro do mapa enquanto o passageiro move o mapa, e "Usar este local" confirma (Esc ou "Cancelar" desiste).
O ajuste pelo botão é a alternativa ao gesto (teclado e leitor de tela).
A posição manual vale em todo lugar (`userPos`) até o passageiro pedir a localização do aparelho de novo.
Fica só na memória: guardada, estaria errada na próxima vez que o passageiro abrir o app em outro lugar.

### Privacidade e dados

Nenhuma chamada de rede para obter a posição; ela nunca vai para a URL (teste `expectNoPositionInUrl`).
Só sai do aparelho onde já saía, com consentimento: o pedido de caminho a pé de Como chegar.
O diagnóstico `?diag=loc` lê o serviço e não envia nada; as coordenadas só aparecem marcando "Mostrar coordenadas".

## Testes automáticos

`e2e/support/geo.ts` troca `navigator.geolocation` antes do app carregar: cada `watchPosition` reproduz um roteiro (latitude, longitude, raio, atraso, idade do `timestamp`, curso, velocidade, ou códigos de erro), e `emit()` manda mais posições sob demanda.
Cenários em `e2e/specs/location.spec.ts`, cada um conferindo o que o passageiro vê (ponto, nome acessível com a precisão, tamanho do círculo, textos, pontos listados), em celular e desktop:

- abrir o app não pede permissão; o botão de localização pede, com GPS ligado e sem cache;
- posição de rede 1,8 km fora (±300 m) e, 4 s depois, GPS de ±12 m: termina no GPS, a lista troca de "Av. do CPA, 1550" para "Av. Getúlio Vargas, 500", o círculo encolhe;
- posição boa seguida de uma pior: fica a boa;
- passageiro andando (10 posições, 1 s e 1,4 m entre elas, cruzando o meio entre dois pontos): o ponto se move, o primeiro ponto da lista troca, a direção aparece;
- salto impossível de 5 km em 1 s: ignorado;
- posição em cache de 10 min: ignorada;
- ±800 m: aproximada, distâncias com "~", "Ajustar no mapa" leva ao ajuste e vira "Local escolhido por você.";
- posição em Rondonópolis: fora da área;
- permissão negada, indisponível, tempo esgotado: cada texto com "Ajustar no mapa" e "Tentar de novo";
- arrastar o ponto: vira manual; "Usar localização do aparelho" volta; a posição nunca aparece na URL.

O trajeto a pé é sintético, sobre a rede falsa (`src/dev/fakes.ts`), não uma gravação real.

## O que foi medido nesta máquina

Em 2026-12-05, num computador com Windows 11 IoT Enterprise LTSC, sem Chrome nem Edge instalados, com o Chromium do Playwright aberto com janela e a permissão do site concedida.
O serviço de localização do Windows está desligado (`ConsentStore\location` = `Deny` em HKLM e HKCU; serviço `lfsvc` parado).
Resultado: em 2 s o navegador respondeu erro código 1, "User denied Geolocation", mesmo com o site autorizado.
Ou seja: com a localização do sistema desligada, o Chrome no Windows informa "negada", não "indisponível"; por isso o texto de permissão negada no computador manda conferir também a localização do sistema.
Não foi possível medir a precisão real nem como ela evolui em 20 s: isso exigiria ligar a localização do Windows, uma mudança no sistema que não foi feita.
Nenhum agente consegue testar um celular de verdade ao ar livre; a lista abaixo é para o dono.

## Checklist no celular (Android)

Geolocalização só funciona em contexto seguro: `localhost` ou HTTPS.
Um celular abrindo `http://<IP da rede>:5180` não recebe localização; faça estes testes depois do deploy em HTTPS.
Em cada teste, abra também `?diag=loc` e tire um print se algo não bater.

1. **Ao ar livre, parado, céu aberto.**
   Toque no botão de localização do mapa.
   Esperado: em até 20 s o círculo fica pequeno (±5 a ±15 m) e o ponto fica na calçada certa; "Melhorando a localização…" pode aparecer por alguns segundos.
   Reporte: a precisão final, quanto tempo levou, e se o ponto ficou a mais de 20 m de onde você estava.
2. **Dentro de casa ou de um prédio.**
   Esperado: "Localização aproximada, ±N m" se o raio passar de 100 m, com "Ajustar no mapa"; ou um raio de 20 a 60 m.
   Reporte: o N mostrado e a distância real até onde você estava; se o ponto ficou longe e o círculo não o cobria, mande o print do `?diag=loc`.
3. **Dentro de um ônibus em movimento, na aba Perto.**
   Esperado: o ponto acompanha o ônibus, a lista de pontos muda ao longo do caminho, o triângulo de direção aparece apontando para a frente.
   Reporte: se o ponto ficou parado ou pulou para longe, e o horário.
4. **Com a localização do aparelho desligada** (painel rápido do Android).
   Esperado: "Não foi possível obter sua localização." ou "Sem permissão de localização.", com "Ajustar no mapa" funcionando.
   Reporte: qual texto apareceu.
5. **Com "Localização precisa" desligada** no diálogo de permissão do Android (escolha "Aproximada").
   Esperado: "Localização aproximada, ±N m" com N perto de 1 a 3 km, e "Ajustar no mapa"; nunca uma posição de precisão alta.
   Reporte: o N e se o texto apareceu.
6. **Permissão negada** ("Não permitir").
   Esperado: "Sem permissão de localização." com o caminho para liberar no Chrome e no app instalado; siga o caminho e confira se ele existe com esses nomes no seu Android.
   Reporte: os nomes reais dos menus se forem diferentes.
7. **Arrastar o ponto e "Usar localização do aparelho".**
   Esperado: "Local escolhido por você." e a lista de Perto muda; ao voltar, o ponto volta ao GPS.

## Limites

- **Computador:** sem GPS; a posição vem do Wi-Fi ou do IP e pode estar em outro bairro ou outra cidade. O Parada diz isso e oferece o ajuste.
- **Navegadores:** o Chrome do Android usa o provedor combinado do Google (GPS, Wi-Fi, celular); o Firefox e outros podem entregar só posições de rede ou ignorar `maximumAge: 0`, por isso o `timestamp` é conferido.
- **iOS (Safari e app instalado):** a permissão é por site e pelo sistema (Ajustes > Privacidade > Serviços de Localização > Sites do Safari); "Localização exata" desligada dá raios de quilômetros; não foi testado aqui.
- **Raio informado:** é o do aparelho (68 % de confiança em geral); uma posição de rede errada pode declarar um raio pequeno, e é por isso que uma posição quatro vezes mais precisa sempre vence e que o passageiro pode corrigir à mão.
- **Bateria:** o GPS fica ligado no máximo 25 s por pedido, mais o tempo com a aba Perto aberta.

## Adoção pelos arquivos de viagem (para o engenheiro de Como chegar)

Não editados aqui porque estavam em mudança por outro engenheiro.
`src/state/plan.ts` não precisa de mudança: ele não lê a localização.

`src/ui/trip/TripDetail.tsx`: o acompanhamento usa o serviço em vez do próprio `watchPosition` (que aceitava cache de 5 s e qualquer posição, sem escolher a melhor).

```diff
-import { userPos } from '../../state/location';
+import { locStatus, userPos, watchLocation } from '../../state/location';
 ...
-    if (!('geolocation' in navigator)) {
-      setOn(false);
-      setDenied(true);
-      return;
-    }
+    const release = watchLocation();
     ...
-    const id = navigator.geolocation.watchPosition(
-      (p) => {
-        const next = followState(
-          { lat: p.coords.latitude, lng: p.coords.longitude, accuracyM: p.coords.accuracy },
-          rides,
-          dest,
-          prev.current,
-        );
+    const stop = effect(() => {
+      const st = locStatus.value;
+      if (st === 'denied' || st === 'unavailable') {
+        setOn(false);
+        if (st === 'denied') setDenied(true);
+        return;
+      }
+      const u = userPos.value;
+      if (!u) return;
+      {
+        const next = followState(
+          { lat: u.lat, lng: u.lng, accuracyM: u.accuracyM },
+          rides,
+          dest,
+          prev.current,
+        );
         ... (corpo igual)
-      },
-      (err) => {
-        setOn(false);
-        if (err.code === err.PERMISSION_DENIED) setDenied(true);
-      },
-      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20_000 },
-    );
+      }
+    });
     return () => {
-      navigator.geolocation.clearWatch(id);
+      stop();
+      release();
```

(`effect` vem de `@preact/signals`.)

`src/ui/trip/TripView.tsx`: a partida "Sua localização" diz quando é aproximada e oferece o ajuste.

```diff
+import { LocationNote } from '../location/LocationCard';
 ...
   // logo abaixo do bloco de partida e destino, quando a partida é a localização:
+  {from.kind === 'aqui' && fromRes.state === 'ok' && <LocationNote />}
```

`src/ui/trip/planner.ts` (`resolveNow`, caso `aqui`): o nome segue a fonte.

```diff
-          at: { lat: pos.lat, lng: pos.lng, name: 'Sua localização', accuracyM: pos.accuracyM },
+          at: {
+            lat: pos.lat,
+            lng: pos.lng,
+            name: pos.source === 'manual' ? 'Local escolhido por você' : 'Sua localização',
+            accuracyM: pos.accuracyM,
+          },
```
