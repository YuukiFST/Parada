# Lacunas: Parada × Ponto.OS (r4)

Research brief for the UI, engine, plan and data engineers.
It compares, screen by screen, the competitor https://pontoos.com.br with Parada and specifies how to close every gap a rider would notice.
The owner's bar is not parity: Parada lacks the functional minimum the competitor has, and must beat it in UX/UI, features, precision and performance.
So every row a rider coming from the competitor would miss is marked "minimum" and lands in phase 1, and phase 1 leaves no screen where the competitor does more, except where an owner decision or Parada's honesty rules say no (§2).
Visual style stays as `docs/DESIGN.md` defines; the competitor's red theme, glass pills and dotted backgrounds are out of scope.

## 0. Method and limits

- Both apps were driven on 2026-12-05 between 23:10 and 23:45 local time (Saturday night), at 390 × 844, with `agent-browser` on Playwright Chromium 156, one session for both.
- Parada ran at `http://localhost:5180/` with the real feed and with `?fake=1&frota=450`.
- Saturday night matters: few buses run and most lines are past their last departure, so busy daytime states (many arrivals at one stop) were seen on Parada only through the simulated fleet, and on the competitor not at all.
- Geolocation: the competitor got "permissão negada" (the session could not grant it), so its "Ver pontos perto de mim" and "Minha localização" origin were not reached; on Parada a stubbed position near Praça Alencastro was used for Perto.
- Competitor states not reached, and what was tried:
  - "Consultados" in Pontos: the profile was fresh; after opening a stop it did not appear in the Pontos sheet during the session (only "Recentes" lines appeared, in Favoritas). Its look is taken from the owner's description.
  - The connection diagnostic dialog: the click on the status chip was intercepted by an overlay; only its label ("abrir diagnóstico") is known.
  - "Me avise" firing and trip notifications: notifications are blocked in the automated browser; the competitor itself says "Notificações bloqueadas: os avisos aparecem só com o app aberto".
  - Error states other than offline (feed down, unknown line) were not provoked on the competitor.
  - Time to usable on a slow phone was measured on neither app (§3, "Performance").
- Screenshots: `docs/design/r4/pontoos-*.png` (23 screens) and `parada-*.png` (18 screens); pairs side by side in `lado-a-lado-01-abertura.png` to `lado-a-lado-08-ajustes.png` (competitor left, Parada right).
- Competitor data figures come from `curl` against its public endpoints and assets and from resource timing; Parada's from `.perf/baselines.json` (read 2026-12-05 23:50, values move while the other engineer works) and `docs/dados-moveis.md`.

## 1. Inventory

"Toques" counts taps from a cold open with nothing selected; typing is not counted.
"Mín." is yes when a rider coming from the competitor would miss it.
"Custo" is extra mobile data per session and extra gzip bytes in the entry bundle, estimated.

| # | Capability | Ponto.OS (how, where, toques) | Parada today (how, where, toques) | Verdict | Valor | Mín. | How ours beats it | Custo (dados / entrada) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Open on a map with no fleet | Map and "Comece por aqui · Buscar linha"; first visit opens Linhas | Map, peek sheet with search, "Nenhuma linha no mapa" | equal | high | yes | Opens on Favoritos with the rider's lines and their next buses drawn: 0 taps for a returning rider, theirs 2. | 0 / 0 |
| 2 | Open a known line | Linhas → row (2), or top pill → row (2) | Field → type → row (2) | equal | high | yes | Favourite and recent lines are one tap from open (Favoritos, Linhas), theirs two. | 0 / 0 |
| 3 | Browse all lines without typing | Linhas: 134 lines A→Z, span "7h10–21h35", "FORA DO HORÁRIO", IDA/VOLTA, star (1) | absent | gap | high | yes | Favourites and recents on top, live count for favourites at no extra data, and "última saída 22:42" instead of "fora do horário" while buses still run. | 17 kB once per version / 0 (lazy ~4 kB) |
| 4 | Line view keeps the map | Top card (plate, name, "1 ônibus ao vivo · ~35 min · 11,3 km", timetable, star); IDA/VOLTA bar above the tabs | Sheet at half (full from search) covers 50–90 % of the map | gap | high | yes | Same map area, plus a pull-up with the stop timeline and bus list they do not have, and freshness kept in the card. | 0 / ~0.5 kB |
| 5 | Direction selector, destination, live count | Two segments, count, "→ destino" | Two cards, icon, word, count, "para <destino>" | equal | high | yes | Direction carries icon, word and colour (readable without colour vision); the full headsign is in the accessible name. | 0 / 0 |
| 6 | Full line timetable by day type | Clock in the card (3): "Dias úteis (26)", "Sábado (21)", time grid | Next 4 departures only, only with no live bus | gap | high | yes | Also "Domingo e feriados", next departure marked, past times dimmed, the honest note on estimated times at other stops, shareable URL. | 0 / 0 |
| 7 | Stops of a line as a list | absent (map only) | Timeline with times, links | ours better | high | no | – | – |
| 8 | Live buses of a line as a list | absent (markers only) | "Em operação", selected direction | ours better | medium | no | – | – |
| 9 | Bus details | Speed, "Percurso 2 %", next stop "agora", last stop, "Perto de", transmission age, licence plate, operator, a crowding guess | Speed, age, passengers when reported, upcoming stops with `Eta` and trust, follow, "Ver linha" | ours better, except last stop | medium | yes | Every upcoming stop with an ETA and its trust, against one "next stop"; phase 1 adds "Passou por <ponto> há 1 min". Plate and operator are not in our feed (`src/core/types.ts`), so equal is not possible without a source. | 0 / 0 |
| 10 | A bus whose line the feed did not report | Counted as live on 604: carro 4114 "604 · VOLTA", "1 ônibus ao vivo" | Carro 4114 "Sem linha informada"; 604 "nenhum ônibus em operação" | judgment §2.1 | high | yes | We show it once the engine infers the line, counted apart as "linha provável", so the rider sees the bus and knows how far to trust it. | engine / 0 |
| 11 | Stop arrivals | One row per line and direction, "8 min · AO VIVO · 6–10 min", "05:09 amanhã · PROGRAMADO", "a cada ~40 min", "encerrou hoje" | One row per bus (seven "agora" rows for one line, simulated), planned rows, lines list | gap (grouping) | high | yes | Grouped like theirs plus the next two buses of each group as `Eta`, with trust bars instead of a bare range. | 0 / 0 |
| 12 | Stop departures later | "Agora / +1 h / +2 h / +3 h / hora" | absent | gap | medium | yes | Same chips, and the shifted list says it holds only programmed times (live rows cannot be projected an hour ahead); in the URL. | 0 / 0 |
| 13 | Arrival alert | "Me avise" (BETA): line, 3/5/10 min, "Ativar aviso"; only with the app open | absent | gap | medium | yes | Fires only on a "confiável" prediction and says "pode variar" otherwise; asks for notifications only when the rider turns it on. | 0 / 0 (lazy) |
| 14 | Stops near me | Pontos → Buscar → "Ver pontos perto de mim" (3) | Perto (1) | ours better | high | yes | One tap instead of three, kept inside Pontos. | – |
| 15 | Stop or street by name | Pontos → Buscar → row (3) | Field → row (2) | ours better | high | yes | Two taps instead of three. | – |
| 16 | Lines serving a stop on every stop row | Chips "024 107 213 301 308 +8" | Only inside the stop view | gap | high | yes | Same chips everywhere a stop is listed, including Perto and favourites, from data already on the phone. | 0 / ~0.3 kB |
| 17 | Star on stop rows | Yes | Only in the stop view | gap | medium | yes | Same, with undo on removal (`conflict/favourite-undo`). | 0 / 0 |
| 18 | Recently viewed lines and stops | "Recentes" lines (Favoritas), "Consultados" stops (Pontos) | absent (only trip destinations) | gap | high | yes | Recents in the tab where the rider looks for that kind (lines in Linhas, stops in Pontos), one tap. | 0 / ~0.4 kB |
| 19 | Category chips | 7 chips typing a keyword: "Saúde" finds 5 places | absent; 4 863 places in 18 kinds unused for browsing | gap | medium | yes | Real kinds: "Saúde" lists 301 places, sorted by distance, against their 5. | 72 kB once per version, usually cached / 0 |
| 20 | Place detail with stops around it | Place → "Pontos de ônibus perto" with "141 m · 2 min a pé", chips, "Como chegar" | Place goes straight into "Como chegar" | gap | high | yes | Same list with honest straight-line distance (no invented walking time) and the stops on the map. | 0 / 0 |
| 21 | Stops on the map | Pontos paints all 2 763 stops; terminals and corridors (8+ lines) bigger, terminals at every zoom | All stops from zoom 14 (`L.stops`) | gap (terminal emphasis) | low | yes | Same emphasis from data already loaded, with no new request. | 0 / 0 |
| 22 | Trip planner entry | Rotas tab (1) | No entry of its own (search place row, "Ir para" on Início, "Como chegar aqui") | gap | high | yes | Own tab (1), and every trip step stays in the URL. | 0 / 0 |
| 23 | Trip at night past the timetable | UFMT → Pantanal Shopping 23:20: 4 options, "44 min · chega 23:58" on live buses | "Fim dos horários de hoje", next-day options "362–500 min" | gap | high | yes | Same-night options from live buses with a reported line, durations as ranges. | plan / 0 |
| 24 | Duration honesty | Bare "44 min" with "ESTIMADO" | Always a range | ours better | high | no | – | – |
| 25 | Guided trip | "Iniciar rota": "Saia em 10 min para pegar o 103", "Embarquei", notifications | Current step followed, "Desça no próximo ponto" with vibration | gap (leave time, notification) | medium | yes | "Saia em N min" only from a live bus with a reported line, else "Saia às 23:15" as `Planned`; notification when allowed. | 0 / 0 (trip chunk) |
| 26 | Favourites tab | Lines, "Recentes" | Lines and stops | equal | high | yes | Lines and stops with their next arrival, and the map shows them on open. | 0 / 0 |
| 27 | Settings | Ajustes (1): install, 7 colour themes, light/dark, sepia filter, text size, contrast, map toggles (stops, opposite direction, follow, reduce motion), data sources, contact, donation, shortcuts, version | Theme button (1); "Economia de dados" inside Início | gap | high | yes | Same functional set plus data saver, location state with fix-it steps and saved places; colour themes and the sepia filter are excluded by the owner's one-style decision. | 0 / 0 (lazy ~3 kB) |
| 28 | Data saver | absent | "Economia de dados", Save-Data | ours better | high | no | – | – |
| 29 | Feed status | "Ao vivo há 5 s" | "Ao vivo · atualizado há 36 s" | equal | high | yes | Equal is enough: both state the age in words; ours keeps it in the line card. | – |
| 30 | Shareable URL | Direction, bus, place, trip never in the URL; stale `linha=604` on a stop | Every view and trip step | ours better | medium | no | – | – |
| 31 | Offline | Works; "buscando frota…" while offline | Works; says what still works | ours better | high | yes | Already better: we name the cause and what still works. | – |
| 32 | Mobile data | Cold static: network 317 kB gz, whole fleet 14 kB gz, corrections 62 kB gz; polls a line every 10 s; raster tiles | Cold static: network 141 kB gz; subset feed; learned ~16 s period, 1 min with saver | ours better | high | no | – | – |
| 33 | Install prompt | "Instalar" in Ajustes | absent | gap | medium | yes | Shown only when the browser offers it, with the iPhone steps otherwise. | 0 / ~0.3 kB |
| 34 | Contact, problem report | Instagram link: "ônibus que sumiu, ponto errado…" | absent | gap | medium | yes | A report link that pre-fills the open line, stop or bus id. | 0 / 0 |
| 35 | Route length in the line header | "11,3 km" | absent | gap | low | yes | Per selected direction, from `Trajeto.lengthM`. | 0 / 0 |
| 36 | Stop header summary | "1 a caminho · 6 linhas" | absent | gap | medium | yes | Same, with "a caminho" counting only live, on-trajeto buses. | 0 / 0 |
| 37 | Keyboard shortcuts (desktop) | Listed in Ajustes | Keyboard works; no shortcuts | gap | low | no | Built in phase 1 anyway ("/" search, Esc back), so Ajustes is not poorer. | 0 / ~0.2 kB |
| 38 | Colour themes, sepia filter | 7 themes, filter | One style, light and dark | owner decision | low | no | Not built: the owner chose one Vercel-aligned style (`AGENTS.md`). | – |

Highest-value gaps: #4 map-first line view, #3 lines browser, #22 planner entry, #23 trips past the timetable, #6 full timetable, #18 recents, #11 grouped arrivals, #16 line chips on stop rows, #20 place detail, #27 settings.

## 2. Judgments: where we do not copy

### 2.1 A live count that cannot be proven (#10)

The competitor showed carro 4114 as "604 · VOLTA" and counted "1 ônibus ao vivo" for 604.
Our feed reported no line for that bus at the same minute ("Sem linha informada", `?veiculo=144823`), so the competitor's line comes from its own correction (`/api/correcao`, 62 kB) or inference, shown exactly like a reported line.
That breaks our invariant that inferred lines look different ("linha provável", "~", trust at most "aproximada").
Our version: when the engine infers a line for such a bus, the line view counts it apart, "1 ônibus com linha provável", its label keeps "~604", and its arrivals never rise above "aproximada".
Whether our engine should have inferred 604 here (18 km/h on the 604 trajeto near Liceu Cuiabano) is an engine question: record it as a replay case in `fixtures/live` and measure inference coverage.

### 2.2 Durations and walking times

The competitor shows bare durations ("44 min") and walking minutes from straight-line distance ("141 m · 2 min a pé").
We keep ranges or "~"; the place view shows distance only, labelled "em linha reta", and walking minutes only where the routing server traced the path.

### 2.3 Crowding guess

"Movimento: Horário tranquilo · Sábado · menor movimento" is a guess from day and hour beside measured speed.
We do not add it; the feed's passenger count ("12 a bordo"), when present, is the only crowding figure.

### 2.4 Whole fleet and fast polling

The competitor downloads the whole fleet on open and polls a line every 10 s against a source that updates about every 16 s.
Our subset feed and learned period stay; nothing here adds a request while nothing is shown, and the lines browser counts live buses only for lines already polled.

### 2.5 Timetable labels

"Horários oficiais" is correct only at the first stop; we keep "programado", and "estimado pela distância" for every later stop.

### 2.6 What the competitor teaches

One tab per job, a map that stays visible with a line open, browsing without typing, everyday tools on the stop (later departures, an alert), and settings in one place.
None of it needs more data or a stronger claim about a prediction.

## 3. Specifications

All values come from `docs/DESIGN.md` and `src/ui/styles/tokens.css`; every block sits on the content grid ("Alignment": `--pad-x` 16 px edges, `--slot` 52 px, `--text-col` 64 px).
Every row that opens a view is an `<a href>` (`rule/links-are-links`); every toggle keeps a constant label with `aria-pressed` (`rule/toggle-name`).

Taps from open, competitor against Parada after phase 1 (the measure used in each "better" paragraph):

| Rider job | Ponto.OS | Parada after phase 1 |
| --- | --- | --- |
| See my usual line's buses | 2 (Favoritas, row) | 0 (opens on Favoritos with them drawn) |
| Open any line | 2 | 2 (Linhas, row); 1 for a favourite or recent |
| That line's full timetable | 3 | 3; 2 for a favourite |
| Stops near me | 3 | 1 (Pontos, with location granted) |
| A stop by name | 3 | 2 |
| A recently viewed stop | 3 (Pontos, Buscar, row) | 2 (Pontos, row) |
| Places of a category | 3 | 2 (Pontos, chip) |
| Stops around a place | 4 | 3 |
| Start a trip | 1 | 1 |
| Settings | 1 | 1 |

Performance, measured from the shipped assets:

- JavaScript before the first screen: the competitor's `index` 140 kB + `vendor-react` 67 kB + `vendor-motion` 46 kB + `vendor-map` 44 kB = 298 kB gz, plus 26 kB gz CSS, all before anything is usable.
- Parada's entry is 44.6 kB gz (`build.entry_js_gzip_bytes`), with the panel usable before the map; the map chunk is heavier than theirs, 455 kB gz of MapLibre (`build.map_js_gzip_bytes`), against their raster tiles.
- Cold static data: theirs 393 kB gz (network, whole fleet, corrections); ours 141 kB gz (`network.json`), plus 17 kB of timetable when a line or stop opens and 71 kB of places on the first place search.
- Live polling for one open line: theirs 6 requests per minute; ours about 3.75 (learned 16 s period), 1 with "Economia de dados".
- Time to usable on a slow phone was not measured on either; phase 1's gate adds it (§4, track 1A).

### 3.a Map-first line, vehicle and stop views

#### Line view (`?linha=<routeId>[&sentido=<trajetoId>]`)

Phone (< 900 px):

- **Top card** (`MapCard`, floating): inset 8 px from the screen sides, top at the status chip's current top, `--radius-floating`, `--color-bg-surface`, `--shadow-menu`, `border: 1px solid transparent`.
  - Row 1, one centre line: back (`.edge-start`), plate (`plate-big`), the line name in `label-16` clamped to two lines (full name in the heading's text), then, ending on the trailing edge, "Horários" (clock, accessible name "Quadro de horários da linha 604") and the star.
  - Row 2, facts in `label-13` secondary: live dot only when live, "1 ônibus ao vivo" or "nenhum ônibus em operação", "1 com linha provável" when the engine inferred one, "~34 min de viagem", "11,3 km" (selected trajeto's `lengthM`), and the freshness words when old ("posições atrasadas", "na última atualização", "atualiza a cada 1 min" with the saver).
  - The status chip hides while a map card is shown, because row 2 carries its words.
- **Sheet at peek holds the direction selector**: grabber, then two equal segments on the content edges, each at least `--control` 48 px: direction icon and word in its colour, bus glyph and count at the segment's trailing edge, "para <headsign>" on one line with ellipsis (accessible name "Ida, 1 ônibus em operação neste sentido, para Liceu Cuiabano").
  Selected segment: `--color-bg-selected` and a 1 px border in the direction colour.
  A circular or single-direction line shows one full-width, non-interactive segment: "Circular · para <headsign>".
- **Pull up (half, full)**: today's content in today's order: "Em operação" (selected direction), "Próximas partidas programadas" when no bus is live, "Pontos N" timeline.
  A tap on the grabber, or the text button "Ver pontos e ônibus" under the selector, moves the sheet to half for riders who do not drag (`rule/gesture-alternative`).
- Opening a line sets the snap to `peek` from any entry; Back restores the previous snap.
  The line view's peek is shorter than today's 176 px `PEEK_PX`: grabber 24 px, selector 64 px, gap 12 px, about 100 px above the tab bar (a per-view peek height in `src/state/layout.ts`); "Ver pontos e ônibus" sits just below it, revealed at half.
- Desktop (≥ 900 px): structure unchanged; the side panel keeps header, selector and lists, and gains "Horários" and the length.

Timetable, `&horarios=uteis|sabado|domingo`:

- Sheet content at full with its own back to the line; the map keeps the selected direction.
- Title "Horários" (`heading-20`); subtitle "Saídas de <primeiro ponto> · Ida para <headsign>".
- Segmented switch (the "Economia de dados" component): "Dias úteis 26", "Sábado 21", "Domingo e feriados"; a day type with no departures stays visible, disabled, with "sem partidas"; today's type is selected.
- Grid of `Planned` times in Geist Mono, 4 columns at 390 px, 3 at 320 px, tabular; today's past times secondary; the next departure carries the dashed box with "próxima".
- Note in `copy-14`: "Horários da tabela no primeiro ponto. Nos outros pontos, o horário é estimado pela distância."
- Data: none; `schedules.json` is already loaded by the line view.

Selected-direction emphasis stays as `docs/DESIGN.md` → Map; the Ajustes switch "Mostrar o outro sentido" (on by default) hides the neutral other direction when off.

States: network loading ("Carregando linha…" in row 2), not found (card "Linha não encontrada" with a link to Linhas), offline, stale, no live bus, saver on, all worded as today's header.

Why ours is better: nearly the same map area as theirs (about 100 px of sheet against their selector box of about 72 px measured on the screenshot), but stops and buses are one pull away where they have none; the timetable adds Sundays and the honest note; an unreported bus appears as "linha provável" instead of a false "ao vivo"; 0 extra bytes.

#### Vehicle view (`?veiculo=<id>`)

- The top card shows the bus's line (plate, name, back); a bus without a line shows "Carro 4114 · sem linha informada".
- Sheet at peek: "Carro 4114" (Mono number), direction tag, position note (`positionNote`), age, speed, and the next stop with its `Eta` at the trailing edge; under it "Passou por <ponto> há 1 min" from the last stop behind the bus on its trajeto (`distM`).
- Pull up: "Próximos pontos" with `Eta` and trust, "Seguir no mapa", "Ver linha".
- The Ajustes switch "Seguir o ônibus ao abrir" (on by default) sets the toggle's initial state.

Why ours is better: every upcoming stop with an ETA and its trust, against one "próximo ponto agora"; same last-stop fact; no crowding guess.

#### Stop view (`?ponto=<id>`)

The answer is a list, so the stop keeps the sheet at half; density changes:

- Header: back, name (`heading-20`), meta line "Ponto 204402258 · 1 a caminho · 6 linhas" then the line chips (§3.d); star at the trailing edge; "Como chegar aqui" becomes a text button with a flag glyph on its own row.
- Arrivals grouped by (line, trajeto): plate in the slot, "para <headsign>" and direction tag, the soonest `Eta` at the trailing edge, meta "depois 12 min, 25 min" (each an `Eta`), "+N ônibus" beyond three; the row opens the soonest bus; soonest group first.
- Planned section ("Próximas passagens programadas"), one row per (line, trajeto), "amanhã" after midnight; a line with no timetable but live history shows nothing invented (no "a cada ~40 min" unless computed from the timetable's own gaps, then "a cada ~40 min pela tabela").
- "Mais tarde" chips: "Agora", "+1 h", "+2 h", "+3 h", "Escolher hora"; they shift only the planned section, which says "Horários programados a partir das 01:00."; URL `&a_partir=01:00`.
- **"Me avise"** (text button with a bell, under the header): a small form in the sheet: line and direction radios (groups at this stop), the trigger "Por ponto" (default, with a stop picker) or 3, 5 or 10 min, "Ativar aviso" and "Testar aviso".
  On activate: the notification permission is asked then, not before; the active alert shows as a row "Aviso: 308 para Terminal Antártica, 5 min antes · Cancelar"; it fires when the group's soonest `Eta` reaches the threshold at "confiável" trust, or says "Previsão aproximada: o 308 deve chegar em cerca de 5 min" when only "aproximada"; a bus whose line was inferred fires it worded "linha provável", only when no bus with a reported line is coming (owner's decision, 2026-12-09).
  The sentence under the form says whether this phone gets the alert with Parada closed; without notification permission, vibration and an on-screen notice.
  Stored on the device (localStorage) for 2 h; with Parada closed a server fence and an empty push deliver it (`docs/avisos.md`).
- Data: the stop's lines are already polled while the view is open, and the alert keeps that poll alive only while it is active, at the learned period. The form and the server alert add the small requests listed in `docs/dados-moveis.md`.

Why ours is better: same grouping plus the next two buses per group as live ETAs with trust; the alert says when its bus's line was only inferred; "Mais tarde" never projects live buses into the future.

### 3.b Navigation and Ajustes

Five tabs, equal width, icon above label, the selected tab filled (`docs/DESIGN.md` → Chrome):

| Tab | Label | Glyph | Replaces | URL |
| --- | --- | --- | --- | --- |
| 1 | Linhas | list | Buscar (lines, carros) | `?aba=linhas[&busca=…]` |
| 2 | Pontos | pin | Perto; Buscar (stops, streets, places) | `?aba=pontos[&busca=…][&categoria=saude][&perto=1]` |
| 3 | Ir para | flag | "Ir para" on Início; trip entry | `?aba=ir`, then today's `para`, `de`, `opcao` |
| 4 | Favoritos | star | Favoritos and Início's favourites block | `?aba=favoritos` |
| 5 | Ajustes | sliders | floating theme button; "Uso de dados" on Início | `?aba=ajustes` |

- Label widths at 320 px (tab ≈ 60 px): "Favoritos" is the longest at about 55 px in `label-12`; "Como chegar" (about 70 px) does not fit, hence "Ir para", already the section's name.
  "Rotas" is out: the glossary reserves "rota" (`references/glossary.md`: "never 'rota'; a line's path is a trajeto").
- This reverses `docs/DESIGN-COMO-CHEGAR.md` → "No fifth tab"; its worry (one search split across places) is answered by cross-links: a Linhas query with no line but with stops or places shows "Nenhuma linha com "Alencastro". Ver 6 pontos e lugares" (`?aba=pontos&busca=Alencastro`), and Pontos does the reverse for a query that matches a line number.
- Início disappears as a tab; open with no route lands on Favoritos when the rider has any favourite (the map draws those lines, as today), else on Linhas; sheet at peek.
- Buscar disappears (lines and carros in Linhas, everything else in Pontos); Perto becomes the "Perto de você" section of Pontos.
- Legacy URLs keep working (`decodeUrl`): `?aba=perto` → `?aba=pontos&perto=1`; `?busca=<q>` → Linhas when `q` starts with a digit, else Pontos; no route → the opening rule.
- A tab tap from a detail view goes to that tab's root, with `replace` between tabs as today.
- Keyboard: "/" focuses the open tab's field, Esc goes back; listed in Ajustes on desktop only.
- Desktop: the same five as the segmented row at the panel's top.

Ajustes (`src/ui/views/Settings.tsx`, lazy), sections in this order, titles `heading-16`, sentence case:

- "Aparência": "Tema" segmented "Sistema", "Claro", "Escuro" (`themePref` already has the three); "Tamanho do texto" "Normal", "Grande", "Maior" (root font size 100, 112.5, 125 %, all roles are `rem`); "Contraste" "Automático", "Alto" (alto raises secondary text and borders to primary ink, and follows `prefers-contrast: more` on Automático).
- "Mapa": switches "Pontos no mapa" (on: as today, from zoom 14, terminals always), "Mostrar o outro sentido" (on), "Seguir o ônibus ao abrir" (on), "Reduzir animações" ("Automático" follows the system; on removes camera eases and the sheet spring).
- "Uso de dados": "Economia de dados" moved from Início unchanged; with the browser's Save-Data, "Seu navegador pediu economia de dados."
- "Localização": state in words ("Permitida", "Bloqueada no navegador", "Ainda não pedida"), "Permitir localização" or today's denied-state steps (`src/ui/location/locationCopy.ts`), the line "Sua localização fica no aparelho: serve para mostrar pontos perto e calcular caminhos.", and, once the rider agreed to walking paths, "Caminhos a pé: calculados por um servidor externo" with "Parar de usar".
- "Lugares salvos": Casa and Trabalho (set, change, remove) through the chooser routes.
- "App": "Instalar na tela inicial" only after `beforeinstallprompt`; otherwise on iOS "No iPhone: Compartilhar → Adicionar à Tela de Início".
- "Sobre os dados": "Posições: sistema da MTU, com atraso de 30 a 60 s"; "Previsões: calculadas pelo Parada a partir das posições"; "Horários: tabela da MTU no primeiro ponto; nos outros, estimados pela distância"; "Rede de 05/12/2026" (`network.json` `b`); OSM attribution with copyright and fix-the-map links (`OSM_ATTRIBUTION`); map tiles credit; app version.
- "Fale com a gente": the owner's channel (open question 5); "Informar um problema" pre-fills the open line, stop or bus id.
- "Atalhos de teclado" (desktop only).

Why ours is better: every job is one tap from anywhere, as theirs, but nearby stops are 1 tap instead of 3 and a returning rider sees their lines with 0 taps; Ajustes holds the data saver and the location state they lack; text size and contrast match theirs; nothing in the shell adds a request.

### 3.c Lines browser (Linhas tab)

- Field on top: accessible name "Buscar linha ou carro", placeholder "Ex.: 604, CPA ou Coxipó…"; filters as you type with today's ranking; a digit query also lists carros under "Carros".
- Empty field, sections:
  1. "Favoritas" (when any): each with "2 ao vivo" and the live dot when live, since those lines are already polled.
  2. "Recentes" (when any): last 5 lines opened, "Limpar".
  3. "Todas as linhas 137": natural order by number (004 before 040, A02 after 9xx), `content-visibility: auto` past 50 rows.
- Row: plate centred in the slot, name `label-16` on the text column, meta `label-13`: today's span from the timetable ("05:00–22:42" in the `Planned` face) and "ida e volta" or "circular"; after the last departure "última saída 22:42" (never "fora do horário": buses still run after it); no timetable: "sem horário cadastrado".
  Star at the trailing edge, constant label "Favoritar a linha 604", `aria-pressed`.
- Duplicated numbers (409, 706, A07) show their first destination under the plate.
- No live count on other rows (§2.4).
- States: loading (8 skeleton rows, "Carregando linhas…"), offline (works; no live counts), no match (cross-link to Pontos).
- Data: `schedules.json` 17 kB gz once per content version, only on opening Linhas and only if not cached; entry 0 (lazy chunk).

Why ours is better: favourites and recents put the usual line one tap from open (theirs 2); live counts where they cost nothing; the span wording does not tell a rider at 22:50 that no bus runs while one is on its way; 137 rows render lazily, cheap on a slow phone.

### 3.d Pontos e lugares (Pontos tab, place view, recents, chips)

Pontos tab, empty field:

1. Field: accessible name "Buscar ponto, rua ou lugar", placeholder "Ex.: Alencastro, UFMT ou Rua 13 de Junho…"; results as today's search for stops, streets and places.
2. "Perto de você": with location granted, the 5 nearest stops (`StopRow`, distance at the trailing edge) and "Ver todos" (`?aba=pontos&perto=1`, today's Perto list); without, "Ver pontos perto de mim" (asks for location; denied state as today).
3. "Explorar": one horizontally scrolling row of chips, 44 px tall, `--radius-control`, 1 px `--color-border`, glyph and label; starts on the leading edge, bleeds past the trailing one.
   Today's `places.json` supports: "Saúde" (301, pharmacies included until the rebuild), "Farmácias" (after the rebuild), "Terminais" (24), "Shoppings" (45), "Mercados" (158), "Educação" (343), "Órgãos públicos" (222), "Parques e praças" (45 + 199), "Cultura e lazer" (129, covers their "Turismo"), "Bancos" (75), "Hospedagem" (63), "Igrejas" (153), "Esporte" (125).
   "Comércio" (1 724), "Serviço" (354), "Bairro" (508) and "Rua" (392) stay searchable without a chip.
   A chip opens `?aba=pontos&categoria=<kind>`: title "Saúde", sorted by distance when the location is known, else by importance; rows "Hospital São Benedito · Quilombo, Cuiabá · 1,2 km".
4. "Consultados" (when any): last 8 stops opened, "Limpar".

`StopRow` (Pontos, Perto, search, Consultados, Favoritos, place view): pin centred in the slot, name `label-16` on the text column, meta line with line chips, distance at the trailing edge when known, then the star.
Line chips: small dark plates (`label-12`, 600, tabular, `--radius-control`), sorted by number, at most 5 at 390 px and 4 at 320 px, then "+19" secondary; from `stop.trajetoIds` → line numbers, deduplicated; `translate="no"`; accessible text "Linhas 024, 107, 213, 301, 308 e mais 8".
Star: constant label "Favoritar o ponto <nome>", `aria-pressed`; removal from a list offers undo.

Place view (`?lugar=<id>`, new route; `lugar:` ids exist in `Endpoint`):

- Header: back, kind glyph in the slot, name (`heading-20`), "Saúde · Quilombo, Cuiabá"; the one filled button "Como chegar" (`?para=lugar:<id>`).
- "Pontos perto": stops within 600 m (1 000 m when none), `StopRow` with metres, one label "Distância em linha reta"; no walking minutes (§2.2).
- Map: the place's pin and those stops labelled; no bus until a stop opens.
- Search place rows open this view; their accessible suffix becomes "Ver pontos perto".
- OSM attribution under the list.

Recents (`src/state/recents.ts`): localStorage `parada:recentes`, `{ "v": 1, "linhas": [routeId…≤8], "pontos": [stopId…≤8] }`, newest first, written when a line or stop view opens, validated on read like favourites, unknown ids dropped when the network loads.

`places.json` rebuild (`scripts/places.ts`, bump `PLACES_FORMAT_VERSION`):

- "Farmácias" as kind `farmacia`: `amenity=pharmacy` maps to `saude` at importance 32 today; at least 56 places are named "Drogaria"/"Farma".
- "Pronto atendimento" (UPA, policlínicas) needs no format change: a chip filtering `saude` by the existing name rule.
- The file stays near 72 kB gz; one re-download per rider at the new version.

Why ours is better: categories over real place kinds (301 health places against their keyword's 5), sorted by distance; nearby stops 1 tap; recents 2 taps (theirs 3); honest distance; chips from data already on the phone, so 0 bytes beyond the cached places file.

### 3.e Other high-value items

1. **Trips past the timetable (#23), plan owner.**
   When no timetable departure remains today but buses are live, the router offers legs on those buses (as `src/plan/router-live.ts` does inside the timetable window), `Eta` only from a reported line; with none, the list says "Sem ônibus hoje para esse trajeto. A primeira opção amanhã sai às 05:12." and shows that departure as `Planned`, never a "362–500 min" duration that counts the night's wait.
   Why better: same-night options as theirs, with ranges, and a next-day answer that reads as a time.
2. **Leave-time and notification in the trip detail (#25).**
   Above the steps: "Saia em 6 min para pegar o 103" when the first ride leg's bus has a reported line and a live `Eta` (walk time from the routed or estimated walk), else "Saia às 23:15 para pegar o 103" with the `Planned` face; with notifications allowed, one notification at that time and one at "Desça no próximo ponto" (vibration already exists).
   Why better: their "Saia em 10 min" does not say whether it rests on a live bus; ours does.
3. **Inference coverage (#10), engine owner.**
   Replay case for carro 4114 on 2026-12-05 23:13; report the share of unreported-line buses that get a "linha provável".
4. **Terminal emphasis on the map (#21).**
   Stops with 8 or more lines drawn larger and visible from zoom 11; others from zoom 14 as today; from `network.json`, no request.

## 4. Phased plan and file ownership

Phase 1 holds every row marked "Mín." and runs as parallel tracks; when it lands, no screen does less than the competitor's except the two owner exclusions (#38 colour themes and sepia, §2 honesty choices).
Track 1A starts with a contracts commit on day one (route names, empty view files, component signatures for `MapCard`, `StopRow`, `LineChips`, the `prefs` and `notify` signals), merged before the other tracks branch, so they build in parallel without touching each other's files.
Shared CSS goes into a per-track stylesheet imported by that track's chunk; only 1A edits `src/ui/styles/app.css`, and nobody edits `src/ui/common.tsx`.

| Track | What (inventory rows) | Owns | Owner | Parallel with |
| --- | --- | --- | --- | --- |
| 1A | Shell: five tabs, opening rule, legacy URLs, snap rules, `MapCard`, `StopRow`, `LineChips`, recents store, prefs and notify signals, keyboard shortcuts, split of `Home.tsx` (#1, #2, #14, #15, #17 shared row, #18 store, #22 tab, #26 shell, #37) | `src/ui/App.tsx`, `src/ui/Panel.tsx`, `src/state/router.ts`, `src/state/url.ts`, `src/state/layout.ts`, `src/state/recents.ts`, `src/state/prefs.ts`, `src/state/notify.ts`, `src/ui/MapCard.tsx`, `src/ui/StopRow.tsx`, `src/ui/LineChips.tsx`, `src/ui/views/Home.tsx` → `Lines.tsx`, `Stops.tsx`, `Go.tsx`, `Favs.tsx`, `Settings.tsx` (stubs), `src/ui/styles/app.css`, `docs/DESIGN.md` Layout, e2e `shell`, `url`, `back`, `keyboard`, `alignment` | UI | contracts first, then all |
| 1B | Map-first line view, timetable, length, "linha provável" count, other-direction switch (#4, #5, #6, #10 UI, #35) | `src/ui/views/LineView.tsx`, `src/ui/views/line/Timetable.tsx`, `src/ui/styles/line.css`, e2e `line.spec.ts` | UI | all |
| 1C | Stop grouping, header summary, "Mais tarde", "Me avise"; vehicle at peek with last stop (#9, #11, #12, #13, #36) | `src/ui/views/StopView.tsx`, `src/ui/views/stop/Alert.tsx`, `src/ui/views/VehicleView.tsx`, `src/ui/styles/stop.css`, e2e `regression-toque-onibus.spec.ts`, new `stop.spec.ts` | UI | all |
| 1D | Lines browser (#3) | `src/ui/views/Lines.tsx`, `src/state/lineList.ts`, `src/ui/styles/lines.css`, new `lines.spec.ts`, `search.spec.ts` (line part) | UI | all |
| 1E | Pontos tab, categories, Consultados, place view, chips on rows (#16, #17, #18 UI, #19, #20) | `src/ui/views/Stops.tsx`, `src/ui/views/Place.tsx`, `src/ui/styles/stops.css`, `location.spec.ts`, new `stops.spec.ts` | UI | all |
| 1F | Ajustes, Favoritos with stops and recents, Ir para root, install, contact (#26, #27, #33, #34) | `src/ui/views/Settings.tsx`, `src/ui/views/Favs.tsx`, `src/ui/views/Go.tsx`, `src/state/theme.ts`, `src/ui/styles/settings.css`, `theme.spec.ts`, `favorites.spec.ts`, `offline.spec.ts` | UI | all |
| 1G | Map: terminal emphasis, stops switch, other-direction switch, follow default, reduced-motion override (#21; map side of #27) | `src/map/controller.ts`, `src/map/layers.ts` | UI (map) | all |
| 1H | Trip leave-time and notification (#25) | `src/ui/trip/TripDetail.tsx`, `src/ui/trip/leave.ts` | UI (trip) | all |
| 1I | Trips past the timetable; `farmacia` kind and rebuild (#23, #19 data) | `src/plan/router*.ts`, `src/plan/places-codec.ts`, `scripts/places.ts`, `public/data/places.json` | plan and data | all |
| 1J | Inference replay case and coverage figure (#10) | `src/engine`, `fixtures/live`, `scripts/eval` | engine | all |

Gates for every track: `pnpm check`, `pnpm e2e`; tracks 1A, 1B, 1D, 1G also `pnpm perf --check` (state, map padding, entry bytes); 1J also the replay eval; 1A adds a time-to-usable measurement (first contentful panel and first interactive search at 4× CPU slowdown and slow 4G) to `.perf/` for both apps' current builds, so phase 2 can ratchet it.

Phase 2, after phase 1 lands: the same comparison re-run in daytime and on a real low-end Android, screenshots at 390, 320 and 1280 in light and dark under `docs/design/r4/`, the time-to-usable ratchet, and the open items from the owner's answers.

E2E scenarios (Flashwright, as a rider):

1. Shell: five tabs equally wide at 320, 390, 1280; each one tap from a line, a stop and a trip detail; tab in the URL; `?aba=perto` and `?busca=604` land in Pontos and Linhas; with a favourite, open lands on Favoritos with its line drawn.
2. Line: 604 from Linhas leaves the sheet at peek, the map visible and the card on top; Volta changes `sentido`; "Horários" opens today's day type with "próxima" and the "estimado pela distância" note.
3. Honesty regression: offline, the card says "na última atualização" and never "ao vivo"; an inferred bus is counted as "linha provável", never in the live count; a "Me avise" fired by an inferred line says "linha provável".
4. Lines browser: no favourites → "Todas as linhas" in natural order; "60" filters; a favourite shows its live count, other rows never; the list makes no `/api/vehicles` request.
5. Pontos: denied location shows "Ver pontos perto de mim"; granted lists 5 stops with chips; "Saúde" lists places by distance; a place opens with its stops and "Como chegar"; an opened stop is in "Consultados" after reload; "Limpar" empties it.
6. Stop: with the simulated fleet, one row per line and direction with "depois …"; "+1 h" shifts only the planned section; an alert set at 5 min shows its row and cancels.
7. Trip: at a fixed 23:20 with buses past the timetable, a same-night option exists; the leave line reads "Saia em" only for a reported live line.
8. Ajustes: "Escuro" and "Grande" persist across reload; "Economia de dados" changes the card's note; "Sobre os dados" shows the network date and OSM links.
9. Alignment: `alignment.spec.ts` covers the card, the selector, chips and `StopRow`.

## 5. Open questions for the owner

1. **Five tabs "Linhas, Pontos, Ir para, Favoritos, Ajustes", reversing "No fifth tab".**
   Recommendation: yes; Início, Buscar and Perto fold into them (§3.b) with cross-links so one query still finds everything.
2. **Theme button: keep it floating on the map, or only in Ajustes?**
   Recommendation: only in Ajustes, so the map card takes the top of the screen; the system setting already switches most riders.
3. **Buses with an inferred line in a line's count.**
   Recommendation: show them, counted apart as "N com linha provável", never as "ao vivo"; never count an unreported line as live, as the competitor does.
4. **Notifications for "Me avise" and the trip leave-time.**
   Recommendation: ask permission only when the rider turns an alert on, fall back to vibration and an on-screen notice, and say it works only while the app is open (no push server).
   Superseded on 2026-12-09: the owner approved a push server for alerts with the app closed (`docs/avisos.md`).
5. **A contact channel for "Fale com a gente".**
   Recommendation: an e-mail address or form the owner controls; nothing personal from the competitor's model (donation key, personal handle) is copied.
