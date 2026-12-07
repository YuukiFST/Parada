# Parada: "Como chegar" (trip planning by bus)

Product and interface specification for trip planning.
Status: specified 2026-12-05 by the design sub-agent; nothing is built yet.
The builder is the UI engineer (`AGENTS.md` → "Ownership"); the planner and places index are built in parallel under `src/plan/` by the data side.
This file changes no source; where it names a file, a token or a route it says what the implementer adds there.

Read with: `AGENTS.md` (priorities and precision invariants), `docs/DESIGN.md` (default style), `docs/design/arquivo/DESIGN-TEMA-2.md` (Vidro), `.agents/skills/product-design/SKILL.md` and its references (`product-judgment.md`, `surfaces.md`, `patterns.md`, `copy.md`, `glossary.md`, `resilience.md`, `rules.md`, `conflicts.md`, `interface-quality.md`), `.agents/skills/no-ai-design-slop/PARADA-ADAPTER.md`.
Rule IDs (`rule/…`) refer to `.agents/skills/product-design/references/rules.md`.

## 1. The job and the rider

### Who, where, in what conditions

The rider knows where they want to go but not which bus takes them there.
Three situations, in order of how often we expect them (an assumption from the product's shape, not measured usage):

1. Standing somewhere in Cuiabá or Várzea Grande, about to leave, phone in one hand, in sun or at night, on prepaid mobile data that may drop: "how do I get to Shopping 3 Américas from here?"
2. At home or at work, planning a trip they rarely make, with more time and often Wi-Fi: "which bus, from which stop, and how long does it take?"
3. Already at a stop: "does this stop take me there, and where do I get off?"

They glance for a few seconds, then the phone goes back in the pocket; every screen must answer its question at the half snap of the sheet without scrolling (`product-judgment.md` → "The rider and the job").

### The one question each screen answers

| Screen | The question |
| --- | --- |
| Destination search (Buscar, and the endpoint chooser) | "Where do I want to go?" |
| Trip list (`Como chegar`) | "Which bus do I take, from which stop, and when does it leave?" |
| Trip detail (one option) | "What do I do now, and where do I get off?" |
| Perto with a destination | "Which of the stops near me takes me there?" |
| Stop view with a destination | "Does this stop take me there?" |
| Following a trip | "Is my stop next?" |

### What I keep from the owner's sketch

- The rider's location is the default origin: nobody should type where they are.
- The answer names the bus line, the stop to board at, the stop to get off at, and the walk on both ends.
- Nearby stops can be filtered to the ones that reach the destination; this "smarter" version is what Perto shows whenever a destination is set.

### What I change, and why

- **"The nearest stop" becomes "the best stop within a walk".**
  The nearest stop often serves no line to the destination, sits on the wrong side of an avenue for the right direction, or needs a transfer where a stop 300 m further has a direct bus.
  The planner ranks options by estimated arrival at the destination within a walking limit, and the list shows how far each boarding stop is.
- **Times are ranges, not promises.**
  Timetables give first-stop departures only and positions are 30 to 60 s old (`README.md` → "Limitações conhecidas"), so a trip duration is an estimate; the list shows "32–45 min", never "38 min".
- **The destination becomes a context, not a one-off query.**
  Once set, it follows the rider into Perto and into any stop view and is cleared with one tap (the destination bar, section 5).
  This is how "show only the stops that take me there" works without a separate mode.
- **Live and scheduled departures are kept apart** with the existing `Eta` and `Planned`, because about half the fleet runs without a line and a missing live bus does not mean no bus.

### What I cut from the first version, and why

| Cut | Why |
| --- | --- |
| "Sair às" / "Chegar até" (choose a departure or arrival time) | The first job is "now"; a time picker adds a control and a state every screen must honour. Later, through the same planner. |
| More than one transfer | Each transfer multiplies the uncertainty of a schedule-only connection; two transfers with first-stop-only timetables would be fiction. |
| Background notifications ("avise quando chegar") | Needs a service worker push or a background location permission, battery cost and a new permission prompt; v1 cues only while the app is open (section 4). |
| Detecting which bus the rider boarded | Needs matching the rider's GPS to a vehicle whose position is 30 to 60 s old; easy to get wrong in a way the rider cannot see. |
| Street addresses ("Rua X, 123") in search | OpenStreetMap address coverage in Cuiabá is not measured; v1 has named places, stops and "escolher no mapa" (open question 3). |
| Fares, accessibility of vehicles, step-free routing | No data source for them (`docs/fontes.md`). |
| Saving a whole itinerary as a favourite | Saving the place (Casa, Trabalho, recent destinations) covers it and the itinerary is recomputed with today's data. |
| Voice guidance, screen wake lock | Battery and scope. |

## 2. Entry points and navigation

### No fifth tab

The tab bar keeps Início, Buscar, Perto, Favoritos.
A fifth tab would shrink every label at 320 px and split one job across two places: a rider who types "Shopping" in Buscar must get there anyway.
"Como chegar" is a view reached from search, Início, a stop, Perto and the map, like a line or a stop view.

### One search field for lines, stops and places

- The field in Início and Buscar (`SearchField`, `src/ui/views/Home.tsx`) keeps its place and behaviour.
  Accessible name: "Buscar linha, ponto, lugar ou carro"; placeholder: "Ex.: 609B, Alencastro ou Shopping…" (`rule/placeholder`).
- Results keep today's ranking for lines, stops and buses (`src/state/search.ts`) and add places from `searchPlaces(query)`.
  A place whose name matches as a word prefix ranks with stop word-prefix matches (score 11), ahead of stops of the same score; a contained match ranks 13, ahead of stops of the same score.
  A query that matches a line number (scores 0 to 2) still lists that line first, so "205" never shows a place called "205" above the line.
- The places index starts loading when the field receives focus, not on app load, so by the time a rider finishes typing it is usually there.
  While it loads, results show lines and stops and a last row "Buscando lugares…" (no spinner flash under 300 ms, `resilience.md`).
- A place row: place icon, the name (`translate="no"`), and a meta line with its kind and neighbourhood when the index has them ("Shopping · Jardim Aclimação").
  Activating it opens the trip list to that place.
- A stop row opens the stop view as today; the stop view offers "Como chegar aqui".
- A line or bus row behaves as today.

### Choosing a destination

| Entry | What the rider does | Where it lands |
| --- | --- | --- |
| Typing | a place or stop name in the search field | place row → trip list; stop row → stop view |
| Saved places | "Casa" or "Trabalho" in the "Ir para" section (Início, and empty Buscar) | trip list |
| Recent destinations | up to 3 rows under Casa and Trabalho | trip list |
| Map, long-press (touch) or right-click (pointer) | press 500 ms on the map | a map card with "Ir para cá" and "Sair daqui" |
| "Escolher no mapa" | a row in the "Ir para" section and in the endpoint chooser | pick mode: a fixed crosshair, pan the map, "Confirmar este local" |
| Stop view | "Como chegar aqui" | trip list to that stop |

- The "Ir para" section sits on Início after Favoritos and before "Perto de você", and is the content of Buscar when the query is empty (under today's hint).
  It lists, in order: Casa, Trabalho, up to 3 recent destinations, "Escolher no mapa".
  An unset saved place reads "Definir casa" / "Definir trabalho" and opens the endpoint chooser to set it.
  A set saved place is a link to the trip list, with a trailing text button "Alterar" that opens the chooser to change it.
- Recent destinations: the last 5 destinations the rider opened a trip list for, newest first, deduplicated, stored on the device (`parada:destinos`, versioned schema, read through `safeLocalStorage()` with try/catch); Início and Buscar show 3.
- Saved places: `parada:lugares` with `casa` and `trabalho`, same storage rules.
  They never leave the device and never appear as coordinates in a URL (see "URL state").
- Long-press is a gesture, so it has two alternatives (`rule/gesture-alternative`): right-click on a pointer device and "Escolher no mapa", which works with the keyboard (arrow keys pan the map, as MapLibre does today, and "Confirmar este local" is a button).

### The origin

- Default: "Sua localização" when the location is known or can be asked for.
  Opening a trip list with no origin calls `requestLocation()` once, as Perto does today (`src/state/location.ts`).
- The trip list header shows two rows, "De" and "Para"; activating either opens the endpoint chooser for that end.
  A button "Inverter partida e destino" swaps them.
- The chooser's field also takes a point: "lat, lng", or a maps link that carries coordinates, offers "Usar este local" as the first row.
  It is read on the device; the link is never opened and the text never reaches the URL.
- A point chosen on the map or by coordinates is named by the street under it (from the loaded tiles) or the nearest stop, with "ponto no mapa" under the name.
- The crosshair sits on the map's centre inside the visible area (`--pick-x`, `--pick-y`, set by `src/map/controller.ts`), the exact point "Confirmar este local" takes.
- The endpoint chooser is the search view in a mode: title "Escolher partida" or "Escolher destino", results limited to places and stops, and first rows "Sua localização" (origin chooser only, and destination chooser after a swap) and "Escolher no mapa".
  Choosing returns to the trip list with the new endpoint; the chooser's history entry is consumed, so Back from the trip list goes to whatever opened it, not back into the chooser.
- Location denied or unavailable: the "De" row reads "Escolha de onde sair" and the list slot explains it (section 7), with "Buscar partida" and "Escolher no mapa" as actions.
- Accuracy worse than 200 m: the "De" row's meta line says "localização aproximada (±250 m)" (the value rounded to 50 m).
- When the rider moves more than 150 m from the origin used while the list is open, a hint appears above the options: "Você saiu do lugar usado no cálculo." with the button "Atualizar opções"; the list is never re-ranked by itself.

### URL state

Every step is in the URL (`rule/url-state`; `conflicts.md` → `conflict/url-state-scope`).
New parameters, added to `src/state/url.ts` beside `linha`, `ponto`, `veiculo`, `busca`, `aba`:

| Param | Values | Meaning |
| --- | --- | --- |
| `para` | an endpoint | the destination; alone, it opens the trip list |
| `de` | an endpoint | the origin; absent means the rider's location |
| `opcao` | an option key, or `a-pe` | the open itinerary (trip detail) |
| `caminhada` | `1500` | the raised walking limit in metres; absent means the default 800 m |
| `escolher` | `de`, `para`, `casa`, `trabalho` | the endpoint chooser mode, with `busca` holding the typed text |

Endpoints:

| Form | Example | Notes |
| --- | --- | --- |
| `aqui` | `de=aqui` | the location of whoever opens the link; the default for `de` |
| `ponto:<stopId>` | `para=ponto:5007` | a stop |
| `lugar:<placeId>` | `para=lugar:w123456` | a place from the index |
| `<lat>,<lng>` | `para=-15.60123,-56.09876` | a map pick, 5 decimals |
| `casa`, `trabalho` | `para=casa` | resolved on the device; never written as coordinates |

- The rider's own location is never written into a URL: a shared trip opens from the recipient's location, which is what a recipient asking "how do I get there" needs, and it leaks nobody's position.
- `casa` and `trabalho` stay tokens for the same reason; on a device without them the trip view says so and offers to set them.
- The option key is stable across reloads: each ride leg as `<trajetoId>~<boardStopId>~<alightStopId>`, legs joined by `+`.
  On load, the planner runs and the option with that key opens; if it is no longer among the results, the trip list opens with the hint "Esta opção não está mais disponível. Veja as opções de agora."
- `para` combines with `aba=perto` (Perto filtered) and with `ponto` (stop view with a destination); line and vehicle views drop it.
- Precedence in `decodeUrl` stays "most specific wins" (`veiculo > ponto > linha > busca > aba`), with `para` as a modifier read beside it; `para` without any of them is the trip list, with `opcao` the trip detail.
- History: opening the trip list or a detail pushes; changing an endpoint, the walking limit or "Atualizar opções" replaces; typing in the chooser replaces, as search does today.
- Router (`src/state/router.ts`) gains `{ view: 'trip'; to: Endpoint; from?: Endpoint; option?: string; walkM?: number }`, `{ view: 'choose'; end: 'de' | 'para' | 'casa' | 'trabalho' }`, and an optional `to` on `near` and `stop`.
- `document.title` (`rule/title-context`): "Como chegar a <destino> · Parada"; detail "Linha 205 até <destino> · Parada" (first ride leg's line).

## 3. The trip list

Title (`h2`): "Como chegar".
Under it the endpoint block ("De", "Para", swap button), then the options, then the footnote.

### One option at a glance

```
┌───────────────────────────────────────────────┐
│ [205]  ›  [A07]                       4 min   │  plates with direction stripe; Eta or Planned
│ Ponto Av. Fernando Corrêa, 1200               │  boarding stop, clamped to 2 lines
│ 450 m a pé · 32–45 min · 1 baldeação          │  meta, label-13
└───────────────────────────────────────────────┘
```

- **Line plates** (`LineBadge` with `sentido`) in ride order, separated by a chevron (`aria-hidden`); a probable line is never planned on, so plates are never dashed here.
- **Trailing answer:** the next catchable departure of the first ride leg at the boarding stop, through `Eta` (live, with confidence) or `Planned` (`compact`, "programado" in the meta line when compact hides it).
  Catchable means the bus reaches the stop at least 1 min after the rider's estimated walk; earlier buses are skipped.
  This is the heaviest mark in the row (`interface-quality.md` → "Hierarchy through typography first").
- **Second line:** "Ponto <name>" of the boarding stop, wrapping to 2 lines, then clamped with the full name in the accessible name.
- **Meta line:** all the walking of the trip ("450 m a pé", from the planner's estimate; metres, because the list is ordered by them), total duration as a range ("32–45 min"; "~35 min" when the range is under 3 min wide), transfers ("1 baldeação"; nothing when direct).
  Under 5 m it reads "sem caminhada".
- The whole row is one link to the detail (`RouteLink`, `rule/links-are-links`), 56 px minimum, growing with content.

### Order and count

Owner's rule, 2026-12-06 (numbers in `docs/como-chegar-roteador.md`, last section):

- Only options with the fewest buses that make the trip: no transfer is shown when a direct line gets there.
- Every such option, with no cap; 10 rows are drawn and more are added when the end of the list comes on screen.
- Least walking first in steps of 100 m (300 to 399 m are equal), then the soonest arrival. Each row shows its real metres, and none carries a marker for the least walking.
- A ride past the end point says on the row that it is not confirmed.
- The order is fixed while the view is open; values (the `Eta`, the next catchable bus) update in place.
  Changing an endpoint, the walking limit or "Atualizar opções" re-plans and re-ranks.

### Walk only

- When the walk to the destination is 2 km or less, a "A pé" option appears: walk icon instead of plates, trailing "18 min" (plain, not `Eta`: it is the rider's own walk), second line "1,4 km a pé", meta "caminho estimado" or nothing when routed.
- It is first when its duration is under the best bus option's lower bound, and last otherwise.
- Under 150 m: the list is replaced by "Você já está perto: 2 min a pé." with the walk option alone.

### Empty, loading and offline

One slot, one message (`patterns.md` → "Loading, empty, offline").

| State | Message | Ways forward |
| --- | --- | --- |
| Locating | "Procurando sua localização…" | none needed |
| Planner chunk or data loading | "Calculando opções…", skeleton of 3 rows | none |
| Location denied | "Sem permissão de localização. Escolha de onde sair pela busca ou no mapa." | "Buscar partida", "Escolher no mapa" |
| Location unavailable | "Não foi possível obter sua localização. Escolha de onde sair ou tente de novo." | "Tentar de novo", "Buscar partida" |
| No stop near the origin | "Nenhum ponto de ônibus a até 800 m da partida." | "Aceitar caminhar até 1,5 km", "Escolher outra partida" |
| No stop near the destination | "Nenhum ponto de ônibus a até 800 m de <destino>." | "Aceitar caminhar até 1,5 km", "Escolher outro destino" |
| No line within one transfer | "Nenhuma linha leva até lá com até 1 baldeação." | "Aceitar caminhar até 1,5 km", "Ver pontos perto de <destino>" |
| Outside the network area | "Este lugar fica fora da área das linhas da MTU." | "Escolher outro destino" |
| No departures left today | options listed; each trailing answer is tomorrow's first departure as `Planned`, with the hint "Fim dos horários de hoje. Os horários abaixo são de amanhã, estimados pela tabela." | the options themselves |
| Unknown endpoint id | "Este lugar não foi encontrado. Procure pelo nome." | "Buscar destino" |
| Casa or Trabalho unset on this device | "A casa não está definida neste aparelho." | "Definir casa" |
| Offline | options listed with `Planned` only; hint "Sem conexão: as opções usam os horários programados. As previsões ao vivo voltam com a internet." | the options |

- "Ver pontos perto de <destino>" opens the map framed on the destination with its nearby stops drawn; tapping a stop opens its stop view with `para` kept, where "Como chegar aqui" re-plans to that stop.
- With the limit raised, the endpoint block shows "Caminhada até 1,5 km" with a text button "Voltar para 800 m".

### Footnote

Under the options, copy-14 secondary, always present when options exist:
"Tempos estimados com as posições ao vivo e a tabela de horários. Confira a linha e o destino no letreiro do ônibus."

## 4. The trip detail

The sheet and the map show the same itinerary; the sheet is the step list, the map is the picture.
The sheet opens at the half snap (`startSheetBehavior` lifts it as for stop and line views).

### Header

- Back, then title (`h2`): "Até <destino>" (`translate="no"` on the name).
- Facts line: "32–45 min · chegada entre 14:52 e 15:07 · 1 baldeação".
  The arrival clock is an estimate: Geist Sans tabular, no dashed box, so it never looks like `Planned`.
- A toggle button "Acompanhar viagem" (`aria-pressed`, constant label, `rule/toggle-name`), shown only when the origin is the rider's location or the rider is within 1 km of the boarding stop.

### The steps

An ordered list (`<ol aria-label="Passo a passo">`), each step an `<li>` whose first line is an `h3` styled as label-16.
A rail in the 52 px leading slot joins the steps: dashed neutral for walking, solid in the direction colour for riding (the same encoding as the map and as the line view's timeline).

1. **Walk to the stop.**
   h3 "Caminhe até o ponto <nome>"; meta "450 m · 6 min a pé".
   When `walkPath` returned an estimate: the tag "caminho estimado" and the hint "Caminho em linha reta: as ruas podem fazer a caminhada ser maior."
   When the origin is on the stop: this step reads "Você está no ponto <nome>" and has no meta.
2. **Wait.**
   h3 "Pegue a linha <205> para <Centro>" with `DirTag`.
   Up to 3 next catchable departures as rows: `Eta` rows (with fleet number, confidence bars, "posição antiga", passengers as in the stop view) or `Planned` rows; each live row links to the vehicle view.
   Above them, when some buses pass before the rider can reach the stop: "1 ônibus passa antes de você chegar ao ponto."
   With no live bus: "Nenhum ônibus desta linha ao vivo agora. Parte da frota circula sem linha informada, então o horário programado é a referência."
3. **Ride.**
   h3 "Siga por 12 pontos"; meta "~18 min" (approximate by rule: times along a route are estimates).
   A disclosure button "Mostrar os 12 pontos" (`aria-expanded`) reveals the stops ridden, names only, no per-stop times; the list is collapsed by default and uses `content-visibility: auto` past 50 rows (`rule/long-list`).
4. **Get off.**
   h3 "Desça no ponto <nome>"; under it the cue "O ponto anterior é <nome>: prepare-se para descer."
   The alight stop's name links to its stop view (with `para` kept).
5. **Transfer** (only with two ride legs), between steps 4 and the second wait:
   "Caminhe até o ponto <nome>" with distance, or "Fique no mesmo ponto" when the stops are the same, then a second wait step.
   The second wait's departures are those after the estimated arrival at the transfer stop; live only when the predicted bus is at most 30 min away and after that arrival, else `Planned`.
   When every second-leg departure shown is `Planned`, the step adds: "Conexão estimada: confira o horário ao descer. Se perder, o próximo é às <hh:mm> (programado)."
6. **Walk to the destination.**
   h3 "Caminhe até <destino>"; meta "300 m · 4 min a pé"; "caminho estimado" as in step 1.
7. **Arrive.**
   "Chegada estimada entre 14:52 e 15:07."

A walk-only option has steps 1 and 7 only, with step 1 reading "Caminhe até <destino>".

### The map

| Element | Drawing | Second cue |
| --- | --- | --- |
| Ridden slice of each ride leg | the direction colour over `--map-casing`, with chevrons from zoom 12, as a selected route (`docs/DESIGN.md` → "Map") | chevrons; the rest of the route is not drawn |
| Boarding stop | white fill, thick ring in the leg's direction colour, 1.6× a route stop | map label "Pegue aqui" |
| Alight stop | ink dot with casing ring (`--map-selected`), no halo | map label "Desça aqui" |
| Stops ridden in between | route stops as today (white fill, direction ring) | none needed |
| Walking legs, routed | `--map-walk` (new token, neutral), 3 px, dashed `[2, 1.5]` | dashed, never coloured |
| Walking legs, estimated | `--map-walk`, 3 px, dotted `[0.1, 1.6]` with round caps, straight | dotted; the sheet says "caminho estimado" |
| Destination | ink flag marker | label with the destination name from zoom 14 |
| Chosen origin (not "aqui") | ink hollow ring | label "Partida" |
| Rider's location | the existing ink dot (`docs/DESIGN.md` → "Map") | unchanged |
| Buses | only buses on the itinerary's ridden trajetos, in their direction colour; stale, uncertain and off-route as today | the marker's own cues (`docs/DESIGN.md` → "Bus marker") |

- `--map-walk` is new and needs measured 3:1 against the muted basemap in both themes; the UI engineer records it in `docs/DESIGN.md` (`rule/contrast`).
- Camera: fit the bounds of origin, every leg and destination, with padding equal to the sheet's half-snap height on phones and the side panel's width plus 12 px on desktop, max zoom 16; a 600 ms ease, a jump under reduced motion (`rule/motion-reduced`).
- Activating a step in the sheet frames that step on the map (a stop, a walk, a ride slice); the list does not move.
- The map-pick card, the long-press card and the "Desça no próximo ponto" banner are opaque in both styles: they can carry text a translucent fill cannot guarantee (`docs/design/arquivo/DESIGN-TEMA-2.md` → "Opaque surfaces with a rim").

### Following a trip in progress (first version)

"Acompanhar viagem" starts `watchPosition` (foreground only, high accuracy) and stops when toggled off, when the view is left, or 2 min after the destination step is reached.

- The current step gets `aria-current="step"`, a selected-step fill and the rail filled up to it; the sheet scrolls it into view only if the rider has not scrolled in the last 10 s.
- Step detection, from the rider's position only (never from a bus):
  - within 40 m of the boarding stop: the wait step;
  - within 60 m of the ridden trajeto and past the boarding stop along it: the ride step, with "faltam 4 pontos" in its meta;
  - past the stop before the alight stop: the banner.
- The banner, pinned at the top of the sheet content (opaque, `--radius-surface`, warning-free ink): h3 "Desça no próximo ponto" and the stop's name; announced once through the polite live region, with one 200 ms vibration where `navigator.vibrate` exists.
- Within 50 m of the destination: "Você chegou perto de <destino>." in the live region, and the toggle turns off 2 min later.
- When the position's accuracy is worse than 100 m or it leaves the trajeto by more than 60 m during the ride step: no cue is given, and the step says "Acompanhamento pausado: localização imprecisa. Confira os pontos pelo nome."
- Location denied when toggling: the toggle stays off and the hint says "Sem permissão de localização: o acompanhamento precisa dela."

Left for later: notifications with the app in the background, detecting the bus the rider is on, re-planning when a connection is missed, wake lock.

## 5. Stop-first views

### The destination bar

A row shown at the top of the content, under the view header, in every view where a destination applies: Perto, stop view, trip list (as its "Para" row) and trip detail (as its title).

```
┌─────────────────────────────────────────────┐
│ ⚑  Para Shopping 3 Américas            ✕    │
└─────────────────────────────────────────────┘
```

- Surface: `--color-bg-sunken`, `--radius-surface`, 1 px `--color-border`, no shadow (it lives in the sheet, `interface-quality.md` → "Earn every surface").
- Content: flag icon (`aria-hidden`), "Para" in secondary text, the name in primary (`translate="no"`, wraps to 2 lines), a 44 px clear button "Limpar destino".
- Activating the name opens the trip list; clearing removes `para` from the URL (replace) and from the session signal, and the view shows its normal content.
- The destination is kept in a session signal so the Perto tab opened from the tab bar carries it; it is not persisted across app restarts (a restart starts clean, the destination survives as a recent).

### Perto with a destination

Title stays "Perto de você"; the destination bar under it.

- Section "Pontos que levam até lá": stops within the walking limit from which `stopsServing({near, to})` finds a direct line, ordered by walking distance, at most 8.
- Each stop is a small group, not a card: an `h3` link with the stop's name and its distance ("Av. Fernando Corrêa, 1200 · 350 m") opening the stop view with `para`, then one row per line that reaches the destination:
  plate with direction stripe, "para <headsign>" (`translate="no"`), meta "Desça em <ponto> · 12 pontos", trailing next departure (`Eta` or `Planned`).
  The row links to the trip detail for that option with the origin "aqui".
- After the section: "Outros 9 pontos perto de você não levam até lá direto." with the button "Mostrar todos os pontos", which lists them as today's rows below (no reload, no URL change).
- No serving stop: "Nenhum ponto perto de você tem linha direta até lá." with "Ver opções com baldeação" (trip list) and "Aceitar caminhar até 1,5 km".
- Location states (pending, denied, unavailable) are today's, with the destination bar kept.

### Stop view with a destination

The first section, above "Próximos ônibus", answers "does this stop take me there?":

- Yes: section title "Para <destino>", one row per direct line as in Perto (plate, "Desça em <ponto> · 9 pontos · ~15 min", trailing `Eta` or `Planned`), each linking to the trip detail with `de=ponto:<this stop>`.
- No: "Nenhuma linha deste ponto vai até lá sem baldeação." with "Como chegar daqui" (trip list from this stop) and "Como chegar de onde estou".
- The rest of the stop view is unchanged.

Without a destination the stop view gains one button after the arrivals and the timetable, "Como chegar aqui" (secondary button, not the view's filled one).

## 6. Honesty rules for this feature

These extend `AGENTS.md` → "Precision invariants" and `product-judgment.md` → "Honest evidence"; a change that breaks one is a P0 or P1.

| Figure | Kind | Treatment |
| --- | --- | --- |
| Next departure with a live bus | projection | `Eta` with confidence bars, "~" when approximate, "posição antiga" when the fix is over 90 s old |
| Next departure from the timetable | plan | `Planned`, "programado"; at a stop after the first it is an estimate by distance, never "horário oficial" |
| A live bus whose line the engine inferred | inference | never used for a departure in the planner (`enrichWithLive` drops it); it may appear on the map with its "~" label |
| Trip duration | derived estimate | a range "32–45 min" or "~35 min"; never a single number without "~" |
| Ride time | derived estimate | "~18 min"; no per-stop times |
| Arrival clock | derived estimate | "chegada entre 14:52 e 15:07" in Sans tabular; never in Mono or a dashed box |
| Walking time, routed | derived | "6 min a pé" at 1,2 m/s (Cuiabá heat; the planner's constant) |
| Walking time, estimated | derived estimate | the tag "caminho estimado" in the sheet, dotted on the map |
| A connection whose second bus is only scheduled | plan | `Planned` plus "Conexão estimada: confira o horário ao descer." |
| The "Desça no próximo ponto" cue | derived from the rider's GPS | given only with accuracy 100 m or better and on the trajeto; otherwise "Acompanhamento pausado" |

- No section in the trip views carries the "ao vivo" tag: a list mixes live and planned rows and each row carries its own kind (`rule/live-label-true`).
- Stale feed: the existing notice ("Dados ao vivo atrasados…") shows above the content; `Eta` rows already drop to "baixa" with "posição antiga".
- Offline: no `Eta` is shown anywhere in the feature; walking paths fall back to estimates and say so.
- Network data past its validity (`networkExpired`): the existing notice shows, and the footnote stays.
- What is said when the plan may be wrong: the footnote on every list ("Confira a linha e o destino no letreiro do ônibus."), the "Conexão estimada" sentence, and the empty states naming their cause.

## 7. Copy (pt-BR)

Sentence case, imperative for actions, numerals for counts, non-breaking space between number and unit, `…` for loading (`copy.md`).
`<x>` marks inserted data; names from upstream carry `translate="no"`.

### Entry points

| Where | String |
| --- | --- |
| Search field, accessible name | Buscar linha, ponto, lugar ou carro |
| Search field, placeholder | Ex.: 609B, Alencastro ou Shopping… |
| Empty query hint | Digite o número da linha, o nome do ponto, um lugar ou o número do carro |
| No results | Nenhuma linha, ponto, lugar ou carro encontrado para “<q>”. Confira o número da linha ou tente parte do nome. |
| Places loading row | Buscando lugares… |
| Place row, accessible name | <nome>, lugar, <tipo> em <bairro>. Ver como chegar. |
| Section | Ir para |
| Saved place rows | Casa · Trabalho |
| Unset saved place | Definir casa · Definir trabalho |
| Change saved place | Alterar (accessible name: Alterar casa / Alterar trabalho) |
| Pick on map row | Escolher no mapa |
| Pick mode, instruction | Mova o mapa até o local no centro |
| Pick mode, confirm | Confirmar este local |
| Pick mode, cancel | Cancelar |
| Long-press card, title | Local escolhido no mapa |
| Long-press card, actions | Ir para cá · Sair daqui |
| Long-press card, close | Fechar (accessible name) |
| Stop view button | Como chegar aqui |
| Map pin name in lists | Local no mapa |

### Endpoint chooser

| Where | String |
| --- | --- |
| Titles | Escolher partida · Escolher destino · Definir casa · Definir trabalho |
| First row | Sua localização |
| Remove saved place | Remover casa · Remover trabalho |
| Field accessible name | Buscar ponto ou lugar |
| Field placeholder | Ex.: Alencastro ou Shopping… |

### Trip list

| Where | String |
| --- | --- |
| Title | Como chegar |
| Endpoint rows | De <origem> · Para <destino> (accessible names: Partida: <origem>. Alterar partida. · Destino: <destino>. Alterar destino.) |
| Origin, default | Sua localização |
| Origin, approximate | localização aproximada (±<n> m) |
| Origin, missing | Escolha de onde sair |
| Swap button | Inverter partida e destino (accessible name) |
| Limit raised | Caminhada até 1,5 km · Voltar para 800 m |
| Moved | Você saiu do lugar usado no cálculo. · Atualizar opções |
| Option meta | <n> m a pé · sem caminhada · <a>–<b> min · ~<n> min · 1 baldeação |
| Walk-only option | A pé · <x> km a pé · caminho estimado |
| Already close | Você já está perto: <n> min a pé. |
| Past the end point, row | Passa do ponto final, não confirmado: confirme com o motorista |
| Past the end point, step | Continuação não confirmada: o ônibus chega ao ponto final e deve seguir viagem com você a bordo. Confirme com o motorista ao embarcar. |
| Point in the chooser | Usar este local · ponto no mapa |
| Footnote | Tempos estimados com as posições ao vivo e a tabela de horários. Confira a linha e o destino no letreiro do ônibus. |
| Option gone | Esta opção não está mais disponível. Veja as opções de agora. |
| Loading | Procurando sua localização… · Calculando opções… |
| Empty and error states | as in section 3, verbatim |

Option row accessible name, in the order a sighted rider scans it:
"Opção 1: linha 205 para Centro, do ponto Av. Fernando Corrêa, 1200, em 4 minutos, previsão confiável. 6 minutos a pé até o ponto. Total de 32 a 45 minutos, com 1 baldeação para a linha A07."
With a timetable departure: "…, programado para 14:30. …".
Walk only: "A pé: 18 minutos, 1,4 quilômetro, caminho estimado."

### Trip detail

| Where | String |
| --- | --- |
| Title | Até <destino> |
| Facts | <a>–<b> min · chegada entre <hh:mm> e <hh:mm> · 1 baldeação |
| Steps list name | Passo a passo |
| Walk to stop | Caminhe até o ponto <nome> · <n> m · <n> min a pé |
| At the stop | Você está no ponto <nome> |
| Estimated path | caminho estimado · Caminho em linha reta: as ruas podem fazer a caminhada ser maior. |
| Wait | Pegue a linha <n> para <headsign> |
| Missed buses | <n> ônibus passa antes de você chegar ao ponto. (plural: passam) |
| No live bus | Nenhum ônibus desta linha ao vivo agora. Parte da frota circula sem linha informada, então o horário programado é a referência. |
| Ride | Siga por <n> pontos · ~<n> min |
| Disclosure | Mostrar os <n> pontos · Esconder os pontos |
| Get off | Desça no ponto <nome> |
| Cue | O ponto anterior é <nome>: prepare-se para descer. |
| Transfer, same stop | Fique no mesmo ponto |
| Connection | Conexão estimada: confira o horário ao descer. Se perder, o próximo é às <hh:mm> (programado). |
| Walk to destination | Caminhe até <destino> |
| Arrive | Chegada estimada entre <hh:mm> e <hh:mm>. |
| Map labels | Pegue aqui · Desça aqui · Partida |
| Follow toggle | Acompanhar viagem |
| Follow, ride meta | faltam <n> pontos (1: falta 1 ponto) |
| Follow banner | Desça no próximo ponto · <nome> |
| Follow, arrived | Você chegou perto de <destino>. |
| Follow, paused | Acompanhamento pausado: localização imprecisa. Confira os pontos pelo nome. |
| Follow, denied | Sem permissão de localização: o acompanhamento precisa dela. |

### Stop-first views

| Where | String |
| --- | --- |
| Destination bar | Para <destino> · Limpar destino (accessible name of ✕) |
| Perto section | Pontos que levam até lá |
| Stop group heading | <nome> · <n> m |
| Line row meta | Desça em <ponto> · <n> pontos |
| Others | Outros <n> pontos perto de você não levam até lá direto. · Mostrar todos os pontos |
| None direct | Nenhum ponto perto de você tem linha direta até lá. · Ver opções com baldeação |
| Stop view section | Para <destino> |
| Stop view, no | Nenhuma linha deste ponto vai até lá sem baldeação. · Como chegar daqui · Como chegar de onde estou |
| Line row, accessible name | Linha <n> para <headsign>, em <n> minutos, previsão <nível>. Desça em <ponto>, depois de <n> pontos. Ver o passo a passo. |

### Glossary additions

To be added to `.agents/skills/product-design/references/glossary.md` by the UI engineer:

| Code | Rider term | Meaning, and what it must not be confused with |
| --- | --- | --- |
| trip planning | Como chegar | The feature and its list view title. |
| `to` endpoint | destino, "Para <destino>" | Where the rider wants to go. The bus's headsign is shown as "para <headsign>" and is no longer called "destino" anywhere in the interface. |
| `from` endpoint | partida, "De <partida>" | Where the trip starts; "Sua localização" by default. |
| itinerary | opção | One way to get there. Never "rota" (a line's path is a trajeto). |
| transfer | baldeação | Getting off one line and boarding another. Not "integração", which in Cuiabá names a fare rule Parada has no data for. |
| board stop | ponto onde pegar; map label "Pegue aqui" | The stop where a ride leg starts. |
| alight stop | ponto de descer; "Desça no ponto <nome>", map label "Desça aqui" | The stop where a ride leg ends. |
| walk leg | a pé, "<n> min a pé" | Walking at 1,2 m/s. |
| estimated walk | caminho estimado | A straight-line walk, not routed on streets. |
| duration | "<a>–<b> min", "~<n> min" | Always an estimate. |
| place | lugar | A named place from OpenStreetMap; not a stop. |
| saved place | Casa, Trabalho | Stored on this device only. |
| map pick | Local no mapa | A point chosen on the map. |

## 8. Accessibility and input

- **Keyboard path:** skip link → search field → place result (Enter) → trip list heading receives focus → endpoint rows → swap → options (each a link) → Enter → detail heading receives focus → "Acompanhar viagem" → steps (disclosure buttons, live rows) → Back restores focus to the option that was activated (`setFocusCapture`, `lastNav`).
  The chooser returns focus to the endpoint row it was opened from.
  Pick mode: focus moves to "Confirmar este local"; Escape cancels; arrow keys pan the map, `+`/`-` zoom (MapLibre's keyboard handler, map focused).
- **Focus on view change:** the view's `h2` (`data-view-heading`), as every view does today; the destination bar's clear moves focus to the view heading.
- **Screen-reader order of an itinerary:** title, facts, follow toggle, then the steps in order, each `h3` first, then its meta, then its rows; the map is not in the reading order (it is a picture of the same list).
- **Live region:** the existing polite `StatusRegion` announces "Opções calculadas: <n> opções" once per plan, the follow banner, arrival and pause; ticking `Eta` values are never announced (`rule/aria-live`).
- **Hit targets:** 44 px for rows, the clear button, the swap button, "Alterar", disclosure buttons; 48 px for "Confirmar este local", "Ir para cá" and the follow toggle (`rule/hit-target`).
- **Reduced motion:** camera jumps, no sheet animation, the disclosure opens without height transition, the rail fills without transition.
- **Long names:** stop names up to 87 characters and place names of unknown length wrap in the detail and the destination bar (2 lines, then clamped with the full name in the accessible name) and clamp to 2 lines in list rows; every flex child holding text has `min-width: 0` (`rule/long-content`).
  "Ponto <id>"-only stops read "Ponto sem nome cadastrado" with the id in Mono, as in the stop view.
- **320 px:** plates in an option row wrap to a second line before the trailing answer shrinks; the trailing answer never wraps; the endpoint block's swap button stays at the trailing edge at 44 px.
- **Identifiers:** line numbers, stop ids and upstream names carry `translate="no"` (`rule/translate-no`).
- **Inputs:** the chooser field is `type="search"`, `name="lugar"`, `autocomplete="off"`, 16 px (`rule/input-attrs`, `rule/input-16px`).

## 9. Data and performance budget

Runtime performance and mobile-data economy (`AGENTS.md` → "Priorities"; the owner's rule that live positions are downloaded only for the lines the rider cares about): the feature costs nothing until a rider uses it, and then only what that trip needs.

### What is downloaded, and when

| Data | When | Never |
| --- | --- | --- |
| Planner code (`src/plan/`, the trip views) | a lazy chunk, fetched when a destination is first set or a `para` URL opens | in the entry chunk |
| Places index | when the search field or the chooser receives focus | on app load, on Início |
| Network and timetables | already cached (`network.json`, `schedules.json`) | re-fetched for planning |
| Walking paths (`walkPath`) | for the opened itinerary only: at most 3 legs, after the detail opens | for the list (the list uses the planner's estimate) |
| Live positions | list: the first-leg lines of the drawn rows (at most 8 lines); detail: the itinerary's lines; Perto filtered: the listed lines (at most 8) | the whole fleet; faster than every 30 s; through the service worker cache |

- Places index and planner chunk are precached by the service worker after their first use, so planning works offline afterwards.
- The list's walk minutes are the planner's estimate and the detail may refine them from `walkPath`; the detail's number wins and the list is not re-rendered for it.

### Targets, to be measured and ratcheted in `.perf/baselines.json`

| Metric (proposed name) | Target | Note |
| --- | --- | --- |
| `build.entry_js_gzip_bytes` | grows by at most 600 B | the baseline median is 44 011 B against a 45 kB limit (2026-12-05); the entry only gets the URL params, the "Ir para" section and the lazy import |
| `build.plan_js_gzip_bytes` | ≤ 18 kB gzip | planner and trip views together |
| `build.places_json_gzip_bytes` | ≤ 80 kB gzip | if the real index is larger, split by first letter and say so in the PR |
| `data.trip_warm_bytes` | ≤ 25 kB | bytes transferred to plan one trip and open its detail on a warm cache (planner and places cached): walking paths plus the first live poll for the itinerary's lines |
| `data.trip_cold_bytes` | recorded, not gated at first | first ever trip: planner chunk, places index, the above |
| `runtime.plan_ms` | p95 ≤ 50 ms at 4× CPU slowdown | over 50 ms, the planner moves into a module worker so it never makes a long task (`runtime.longtasks_*` stay at their baselines) |
| `runtime.trip_frame_gap_p95_ms` | ≤ today's `runtime.phone.frame_gap_p95_ms` | panning the map with a two-leg itinerary drawn |

These numbers are targets set without measurement; the implementer measures them, sets the baseline from the first passing run, and records any target that could not be met in the PR with the reason.

## 10. Component inventory

All values come from tokens (`rule/token-only`); nothing in this section introduces a raw colour, radius or duration.
Vidro changes only what `docs/design/arquivo/DESIGN-TEMA-2.md` already changes through tokens (radii, the filled button's shape and press, the search field's capsule); nothing new is glass, and the sheet and every card listed here stay opaque in both styles.

| Component | New or changed | States | Notes for both styles and themes |
| --- | --- | --- | --- |
| `SearchField` | changed | as today; accessible name and placeholder | Vidro capsule as today |
| `PlaceRow` | new, in search results and chooser | rest, hover (fine pointer), active, focus | 56 px row, new `IconPlace` in the leading slot; `--radius-surface` (12 / 16) |
| `GoToSection` ("Ir para") | new, Início and empty Buscar | empty saved places, set, recents 0–3 | rows as `PlaceRow`; "Alterar" is a text button |
| `EndpointChooser` | new view (`choose`) | empty query, typing, loading places, no results, offline (places cached or not) | reuses `SearchField` markup with its own name and placeholder |
| `MapPick` | new, map overlay | idle, panning, confirming, cancelled | fixed crosshair (`--color-text-primary` with `--map-casing` outline), bottom card opaque `--color-bg-raised`, `--radius-surface`; filled button "Confirmar este local" |
| `MapPressCard` | new, map overlay | open, closed | same surface as `MapPick`'s card; "Ir para cá" filled, "Sair daqui" secondary |
| `TripView` | new view (`trip`) | locating, loading, options, walk-only, already close, each empty state, offline, stale feed, option gone | heading-20 title, endpoint block, list, footnote |
| `EndpointBlock` | new | origin default, approximate, missing; limit raised; moved | two rows with 1 px `--color-border` between them; swap icon button (`IconSwap`, existing) |
| `TripOptionRow` | new | live departure, planned, tomorrow, walk-only, transfer, long stop name | leading slot holds plates (wrapping), trailing `Eta` or `Planned` |
| `TripDetail` | new view (`trip` with `option`) | following off, following on, cue shown, paused, arrived, option gone | step list, header facts, follow toggle |
| `StepList` and steps (`WalkStep`, `WaitStep`, `RideStep`, `AlightStep`, `TransferStep`, `ArriveStep`) | new | current step (`aria-current="step"`), collapsed or expanded ride | rail: dashed `--color-border-strong` for walk, solid `--dir-c` for ride; current step takes `--color-bg-selected` |
| `NextStopBanner` | new | hidden, shown | opaque `--color-bg-surface`, 1 px `--color-border-strong`, `--radius-surface`; no warning colour (it is an instruction, not a fault) |
| `DestinationBar` | new | set, cleared | `--color-bg-sunken`, `--radius-surface`, 44 px clear button |
| `NearView` | changed | no destination (today), destination with serving stops, none serving, others shown | groups with `h3` links; no nested cards |
| `StopView` | changed | no destination (adds "Como chegar aqui"), destination served, not served | new first section only |
| Map trip layers (`src/map/`) | new | itinerary drawn, step framed | `--map-walk` new token; board and alight markers; destination flag; buses filtered to the itinerary |
| Icons (`src/ui/icons.tsx`) | new | outline only | `IconPlace`, `IconWalk`, `IconFlag`, `IconCrosshair`; 1.5 / 2 px non-scaling stroke as the set |

### Wireframes, phone, 390 px (sheet at the half snap)

Trip list:

```
┌──────────────────────────────────────┐
│ ‹                                    │
│ Como chegar                          │
│ ┌──────────────────────────────────┐ │
│ │ De   Sua localização          ⇅  │ │
│ │ ──────────────────────────────── │ │
│ │ Para Shopping 3 Américas         │ │
│ └──────────────────────────────────┘ │
│                                      │
│ [205]                       4 min    │
│ Ponto Av. Fernando Corrêa,  ▮▮▯      │
│ 1200                                 │
│ 6 min a pé · 32–45 min               │
│                                      │
│ [117] › [A07]               ┆14:30┆  │
│ Ponto Praça Alencastro               │
│ 9 min a pé · 38–55 min ·             │
│ 1 baldeação                          │
│                                      │
│ [A07]                      ~12 min   │
│ Ponto Av. Rubens de Mendonça…        │
│ 11 min a pé · 40–52 min              │
│                                      │
│ Tempos estimados com as posições ao  │
│ vivo e a tabela de horários. Confira │
│ a linha e o destino no letreiro.     │
├──────────────────────────────────────┤
│  Início   Buscar   Perto   Favoritos │
└──────────────────────────────────────┘
```

Trip detail:

```
┌──────────────────────────────────────┐
│ ‹                                    │
│ Até Shopping 3 Américas              │
│ 32–45 min · chegada entre 14:52 e    │
│ 15:07                                │
│ [ Acompanhar viagem ]                │
│                                      │
│ ┆  Caminhe até o ponto Av. Fernando  │
│ ┆  Corrêa, 1200                      │
│ ┆  450 m · 6 min a pé                │
│ ●  Pegue a linha [205] para Centro   │
│ ┃  → Ida                             │
│ ┃  [205] Carro 10317 ▮▮▯     4 min   │
│ ┃  [205] programado         ┆14:52┆  │
│ ┃  Siga por 12 pontos · ~18 min      │
│ ┃  Mostrar os 12 pontos  ⌄           │
│ ●  Desça no ponto Shopping 3         │
│ ┆  Américas                          │
│ ┆  O ponto anterior é Av. Miguel     │
│ ┆  Sutil, 300: prepare-se para       │
│ ┆  descer.                           │
│ ┆  Caminhe até Shopping 3 Américas   │
│ ┆  300 m · 4 min a pé                │
│ ⚑  Chegada estimada entre 14:52 e    │
│    15:07.                            │
├──────────────────────────────────────┤
│  Início   Buscar   Perto   Favoritos │
└──────────────────────────────────────┘
```

Perto with a destination:

```
┌──────────────────────────────────────┐
│ ‹                                    │
│ Perto de você                        │
│ ┌──────────────────────────────────┐ │
│ │ ⚑ Para Shopping 3 Américas    ✕  │ │
│ └──────────────────────────────────┘ │
│ Pontos que levam até lá              │
│                                      │
│ Av. Fernando Corrêa, 1200 · 350 m    │
│ [205] para Centro           4 min    │
│       Desça em Shopping 3   ▮▮▯      │
│       Américas · 12 pontos           │
│ [A07] para CPA III         ┆14:41┆   │
│       Desça em Av. Brasília ·        │
│       9 pontos                       │
│                                      │
│ Praça Alencastro · 620 m             │
│ [117] para Coxipó          ~9 min    │
│       Desça em Shopping 3 Américas   │
│                                      │
│ Outros 9 pontos perto de você não    │
│ levam até lá direto.                 │
│ Mostrar todos os pontos              │
├──────────────────────────────────────┤
│  Início   Buscar   Perto   Favoritos │
└──────────────────────────────────────┘
```

### Wireframes, desktop side panel, 400 px

The panel shows the full list and the detail side by side with the map; the map's camera padding takes the panel's 412 px.

```
┌─────────────────────────────────────────┐ ┌──────── map ────────────
│ Início  Buscar  Perto  Favoritos        │ │
├─────────────────────────────────────────┤ │   ⚑ Shopping
│ ‹                                       │ │    ┆
│ Até Shopping 3 Américas                 │ │    ● Desça aqui
│ 32–45 min · chegada entre 14:52 e 15:07 │ │   ┃
│ [ Acompanhar viagem ]                   │ │   ┃ (route slice, IDA blue)
│                                         │ │   ┃
│ ┆ Caminhe até o ponto Av. Fernando      │ │   ◉ Pegue aqui
│ ┆ Corrêa, 1200 · 450 m · 6 min a pé     │ │    ┆
│ ● Pegue a linha [205] para Centro → Ida │ │    • você
│ ┃ [205] Carro 10317  ▮▮▯         4 min  │ │
│ ┃ [205] programado              ┆14:52┆ │ │
│ ┃ Siga por 12 pontos · ~18 min          │ │
│ ┃ Mostrar os 12 pontos ⌄                │ │
│ ● Desça no ponto Shopping 3 Américas    │ │
│ ┆ O ponto anterior é Av. Miguel Sutil,  │ │
│ ┆ 300: prepare-se para descer.          │ │
│ ┆ Caminhe até Shopping 3 Américas       │ │
│ ┆ 300 m · 4 min a pé                    │ │
│ ⚑ Chegada estimada entre 14:52 e 15:07. │ │
└─────────────────────────────────────────┘ └─────────────────────────
```

The trip list at 400 px is the phone list with the meta lines unwrapped.

## 11. Acceptance checks

Each check is pass or fail; a reviewer runs them in order.

1. The tab bar still has exactly four tabs (Início, Buscar, Perto, Favoritos) at 320, 390 and 1280 px.
2. Typing "shopping 3 americas" (no accents) in Buscar lists the place; typing "205" lists line 205 first.
3. The places index request starts on the search field's focus, not on app load (network panel, cold cache).
4. The planner is a separate chunk; `build.entry_js_gzip_bytes` grows by 600 B or less and stays under 45 kB (`pnpm perf --check`).
5. Activating a place row opens "Como chegar" with the URL `?para=lugar:<id>`; reloading shows the same view; Back returns to the search with the query.
6. With location granted, the origin is "Sua localização" and `de` is absent from the URL; sharing the URL never contains the rider's coordinates.
7. With location denied, the list slot shows the denied message with "Buscar partida" and "Escolher no mapa", and choosing a stop as origin writes `de=ponto:<id>`.
8. `para=casa` on a device without Casa shows "A casa não está definida neste aparelho." with "Definir casa"; setting Casa never writes coordinates into any URL.
9. Each option row shows plates with direction stripes, the boarding stop, walk minutes, a duration range, transfers when present, and a trailing `Eta` or `Planned` (inspect the DOM: no other component renders the departure).
10. No departure in the feature comes from a bus whose line was inferred (unit test on `enrichWithLive` use, and a fake-fleet scenario with an inferred bus near the boarding stop).
11. A trip with no live bus of its first line shows `Planned` with "programado" and, in the detail, the "Nenhum ônibus desta linha ao vivo agora…" sentence.
12. A two-leg trip whose second departure is scheduled shows "Conexão estimada: confira o horário ao descer…" with the next departure.
13. Durations always render as "<a>–<b> min" or "~<n> min"; the arrival clock is in Geist Sans, never in a dashed box.
14. The walk-only option appears for a destination 1.4 km away and not for one 3 km away; under 150 m the "Você já está perto" state shows.
15. Each empty state in section 3 is reachable with a fixture and shows its message and its actions verbatim.
16. Offline (DevTools offline after one warm visit): planning works, no `Eta` appears, the offline hint shows, walking legs are labelled "caminho estimado".
17. Opening an option writes `opcao=<key>`; reloading restores the same option; an option key that no longer exists shows "Esta opção não está mais disponível…" over the list.
18. On the map with a detail open: only the ridden slices are drawn, board and alight stops differ in shape and label ("Pegue aqui", "Desça aqui"), walking legs are dashed (routed) or dotted (estimated) in `--map-walk`, and only buses on the itinerary's trajetos are drawn.
19. The camera fits the whole trip above the half-snap sheet on a phone and beside the side panel on desktop, and jumps without easing under reduced motion.
20. During a detail, the live feed requests only the itinerary's lines, at most every 30 s, and the service worker does not cache them (network panel).
21. "Acompanhar viagem" with a simulated location walked along the trajeto marks the current step, shows "faltam <n> pontos", shows "Desça no próximo ponto" after the stop before the alight stop, announces it once, and stops `watchPosition` when the view is left.
22. With a simulated accuracy of 150 m, no cue is given and the paused sentence shows.
23. With a destination set, Perto lists only stops with a direct line there, each line row shows "Desça em <ponto>" and a next departure, and "Mostrar todos os pontos" reveals the rest without a reload.
24. The destination bar shows in Perto and the stop view, its clear button (44 px, "Limpar destino") removes `para` from the URL and restores the normal view, and focus moves to the view heading.
25. A stop view with a destination answers first ("Para <destino>" with rows, or "Nenhuma linha deste ponto vai até lá sem baldeação." with its two actions); without one, it shows "Como chegar aqui".
26. Keyboard only: from the skip link, a rider can search a place, open the list, change the origin, open an option, toggle following, expand the stops, and go Back with focus restored to the option (`e2e/specs/keyboard.spec.ts` extended).
27. Screen reader (NVDA or VoiceOver): an option row reads as the sentence in section 7; the detail reads title, facts, toggle, then steps in order with headings.
28. At 320 px with the 87-character stop name as boarding and alight stop, nothing overflows and the trailing departure does not wrap.
29. `pnpm check`, `pnpm e2e` and `pnpm perf --check` pass; the new metrics in section 9 are in `.perf/baselines.json`.
30. `audit-ai-design-slop` finds none of: tracked uppercase labels, pills around metadata, nested cards, decorative icons, gradients or glows in the default style, glass beyond the four floating controls in Vidro.

### Screenshots to produce

Into `docs/design/como-chegar/`, fake fleet (`?fake=1&frota=450`) with a frozen clock, named `<style>-<theme>-<width>-<n>-<state>.png`:

- Phone 390 × 844, in all four combinations (Padrão claro, Padrão escuro, Vidro claro, Vidro escuro): 1 search with a place result, 2 trip list, 3 trip detail with map, 4 trip detail with following and the banner, 5 Perto with a destination, 6 stop view with a destination (served), 7 stop view with a destination (not served), 8 map pick mode, 9 location denied, 10 offline list.
- Narrow 320 × 640, Padrão claro and Vidro escuro: 2, 3 and 5, with the 87-character stop name.
- Desktop 1280 × 800, Padrão claro and Padrão escuro, Vidro claro and Vidro escuro: 2, 3 and 5.

## Decisions

| Decision | Alternative | Why this one |
| --- | --- | --- |
| No fifth tab; "Como chegar" is a view | a "Rotas" tab | four labels stay readable at 320 px, and one search field serves every way a rider names a place |
| Places in the one search field | a separate "Para onde?" field on Início | one field, one habit; a second field would compete with the first at the peek snap |
| "Ir para" after Favoritos on Início | first on Início | favourites are the most frequent job (`product-judgment.md`); the field above both is one tap away |
| Rank by upper bound of arrival, direct preferred within 10 min | rank by fastest midpoint | the upper bound punishes the uncertain schedule-only connection that strands riders |
| Order fixed while the list is open | live re-ranking | rows that jump under a thumb cause wrong taps; values still tick |
| every option with the fewest buses, least walking first | a short list ordered by arrival | owner, 2026-12-06 |
| Walking limit 800 m, raisable to 1,5 km | 500 m or a slider | Cuiabá heat argues short; a slider is a setting the default should make unnecessary (open question 1) |
| Departure in the list from live data only for non-inferred lines | include inferred lines with "~" | a planned trip built on a guessed line can send a rider to a bus that is not going there |
| Rider's location never in a URL; `casa`/`trabalho` as tokens | full coordinates in the link | privacy of the sender, and a shared trip from the recipient's location is the useful one |
| Destination kept for the session, not across restarts | persisted until cleared | a stale destination filtering Perto the next morning would hide stops without the rider knowing why |
| Following v1 in the foreground, opt-in toggle | always on, or background notifications | no new permission, no battery drain when unused (open question 2) |
| "destino" now means the rider's destination; headsign shown only as "para <X>" | another word such as "chegada" | "destino" is what riders say, and the interface never printed it for the headsign |
| "baldeação" for transfers | "integração" | "integração" names a fare rule in Cuiabá that Parada has no data for |

## Open questions for the owner

1. **Walking limit.** Default 800 m per walk, raisable to 1,5 km in one tap? Recommended: yes; it keeps walks near 11 min in the heat and the raise covers the edge cases.
2. **Following a trip.** Ship "Acompanhar viagem" in the first version, foreground only, with the "Desça no próximo ponto" cue from the rider's GPS? Recommended: yes, opt-in per trip; background notifications later.
3. **Addresses in search.** Leave street names and numbers ("Rua X, 123") out of the first version, relying on named places, stops and "Escolher no mapa"? Recommended: yes, until OpenStreetMap address coverage in Cuiabá and Várzea Grande is measured.
